"""미니 광정렬 리그 백엔드 (아두이노 펌웨어 hardware/firmware/sipax_m2_rig 와 통신).

프로토콜 (115200 baud, 줄 단위 ASCII)
  H            → OK H                원점 복귀 (리밋 스위치)
  M xs ys      → OK M xs ys | ERR ..  절대 위치 이동 [step]
  P n          → P adc                ADC n회 평균
  S            → S door estop xs ys   상태 조회
  X            → OK X                 즉시 정지·드라이버 OFF
에러 응답: ERR LIMIT | ERR INTERLOCK | ERR ESTOP | ERR CMD
"""
import math
import time

from .errors import (CommTimeoutError, EStopError, InterlockError, LimitError,
                     SensorFaultError, SipaxError)
from .stage import Stage

try:
    import serial  # pyserial
except ImportError:  # 시뮬만 쓸 때는 없어도 됨
    serial = None


class SerialStage(Stage):
    unit = "um"

    def __init__(self, port, um_per_step=9.4, travel_um=12000.0,
                 dark_adc=None, ref_adc=1023.0, timeout=3.0, retries=2):
        if serial is None:
            raise SipaxError("pyserial 미설치: pip install pyserial")
        self.ser = serial.Serial(port, 115200, timeout=timeout)
        time.sleep(2.0)  # 아두이노 리셋 대기
        self.ser.reset_input_buffer()
        self.k = um_per_step
        half = travel_um / 2
        self.limits = (-half, half)
        self.center_steps = int(round(half / self.k))
        self.retries = retries
        self.ref_adc = ref_adc
        self._door, self._estop = 1, 0
        self.x = self.y = 0.0
        self.dark = dark_adc if dark_adc is not None else self._raw_adc(16)

    # --- 저수준 통신 (재시도 + 타임아웃) -------------------------------
    def _cmd(self, line, expect):
        last = None
        for attempt in range(self.retries + 1):
            self.ser.write((line + "\n").encode())
            resp = self.ser.readline().decode(errors="ignore").strip()
            while resp.startswith("#"):  # 펌웨어 안내 메시지는 건너뜀
                resp = self.ser.readline().decode(errors="ignore").strip()
            if not resp:
                last = CommTimeoutError(f"'{line}' 응답 없음 (시도 {attempt + 1})")
                continue
            if resp.startswith("ERR"):
                code = resp.split()[1] if len(resp.split()) > 1 else ""
                raise {"LIMIT": LimitError, "INTERLOCK": InterlockError,
                       "ESTOP": EStopError}.get(code, SipaxError)(resp)
            if resp.startswith(expect):
                return resp.split()
            last = SipaxError(f"예상치 못한 응답 '{resp}'")
        raise last

    def _raw_adc(self, n):
        v = float(self._cmd(f"P {n}", "P")[1])
        if v >= 1020:
            raise SensorFaultError(f"ADC {v:.0f}: 포화. TIA 이득을 낮추거나 ND 필터 사용")
        return v

    # --- Stage 인터페이스 ----------------------------------------------
    def home(self):
        self._cmd("H", "OK")
        self.move_to(0.0, 0.0)

    def move_to(self, x, y):
        lo, hi = self.limits
        if not (lo <= x <= hi and lo <= y <= hi):
            raise LimitError(f"({x:.0f}, {y:.0f}) µm 범위 밖")
        xs = self.center_steps + int(round(x / self.k))
        ys = self.center_steps + int(round(y / self.k))
        self._cmd(f"M {xs} {ys}", "OK")
        self.x, self.y = (xs - self.center_steps) * self.k, (ys - self.center_steps) * self.k

    def position(self):
        return (self.x, self.y)

    def read_power(self, n_avg=1, settle_s=0.0):
        if settle_s:
            time.sleep(settle_s)
        v = self._raw_adc(max(1, n_avg)) - self.dark
        # 상대 광파워 [dB, 기준 = ref_adc]. dBm 대신 'dB(rel)'로 표기
        return 10 * math.log10(max(v, 0.5) / self.ref_adc)

    def _status(self):
        _, door, estop, *_ = self._cmd("S", "S")
        self._door, self._estop = int(door), int(estop)

    def interlock_ok(self):
        self._status()
        return self._door == 1

    def estop(self):
        self._status()
        return self._estop == 1

    def stop(self):
        try:
            self._cmd("X", "OK")
        except SipaxError:
            pass

    def close(self):
        self.stop()
        self.ser.close()
