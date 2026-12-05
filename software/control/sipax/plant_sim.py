"""디지털 트윈용 물리 시뮬레이터.

광결합: 가우시안 모드 겹침 eta = exp(-(d/w0)^2)  (중간 보고서 2.3절과 동일)
  - w0 = 5.2 µm (1550 nm SMF)
  - 루프백 측정(입력·출력 섬유가 한 FAU에 묶여 같이 어긋남) → 손실 2배.
    simulation/m2_model.js 의 loopbackDbm 과 같은 식, 같은 기본값(-4.2 dBm).
  - 최대점 위치는 미지(랜덤 오프셋)이며 열 드리프트로 천천히 이동
  - 측정 잡음, 검출 하한(-45 dBm) 포함
UV 경화 수축 / 그리퍼 해제 시 위치 이동도 모사해 M2 실습 시나리오를 재현한다.
"""
import math
import random

from .errors import LimitError, SensorFaultError
from .stage import Stage


class SimStage(Stage):
    unit = "um"

    def __init__(self, w0=5.2, p_max_dbm=-4.2, loopback=True, offset=None, noise_db=0.02,
                 drift_um_per_s=0.0, floor_dbm=-45.0, seed=None,
                 limits=(-200.0, 200.0), fault=None):
        self.rng = random.Random(seed)
        self.w0 = w0
        self.facets = 2 if loopback else 1
        self.p_max = p_max_dbm
        self.noise_db = noise_db
        self.floor = floor_dbm
        self.drift = drift_um_per_s
        self.limits = limits
        self.fault = fault  # None | "saturate" | "dead"
        if offset is None:
            offset = (self.rng.uniform(-60, 60), self.rng.uniform(-60, 60))
        self.peak = list(offset)
        self.x = self.y = 0.0
        self.t = 0.0          # 시뮬 시간 [s]
        self.n_reads = 0
        self.n_moves = 0

    # --- 물리 모델 -----------------------------------------------------
    def _advance(self, dt):
        self.t += dt
        if self.drift:
            ang = self.rng.uniform(0, 2 * math.pi)
            self.peak[0] += self.drift * dt * math.cos(ang)
            self.peak[1] += self.drift * dt * math.sin(ang)

    def true_power_dbm(self, x=None, y=None):
        x = self.x if x is None else x
        y = self.y if y is None else y
        d2 = (x - self.peak[0]) ** 2 + (y - self.peak[1]) ** 2
        loss_db = self.facets * 4.343 * d2 / self.w0 ** 2
        return max(self.p_max - loss_db, self.floor)

    # --- Stage 인터페이스 ----------------------------------------------
    def move_to(self, x, y):
        lo, hi = self.limits
        if not (lo <= x <= hi and lo <= y <= hi):
            raise LimitError(f"목표 ({x:.1f}, {y:.1f}) µm 가 범위 {self.limits} 밖")
        dist = math.hypot(x - self.x, y - self.y)
        self._advance(0.005 + dist / 2000.0)  # 2 mm/s 이송 + 5 ms 정착
        self.x, self.y = x, y
        self.n_moves += 1

    def position(self):
        return (self.x, self.y)

    def read_power(self, n_avg=1, settle_s=0.0):
        if self.fault == "dead":
            raise SensorFaultError("파워미터 응답 없음")
        self._advance(settle_s + 0.002 * n_avg)
        vals = [self.true_power_dbm() + self.rng.gauss(0, self.noise_db)
                for _ in range(n_avg)]
        self.n_reads += n_avg
        p = sum(vals) / len(vals)
        if self.fault == "saturate":
            p = 3.0
        return max(p, self.floor)

    def home(self):
        self.move_to(0.0, 0.0)

    # --- M2 고정 공정 모사 ---------------------------------------------
    def uv_cure(self, glue_ul=0.2, symmetric=True):
        """경화 수축으로 FAU가 밀리는 양 [µm]. 비대칭 도포일수록 크다."""
        shrink = 0.6 * glue_ul / 0.2 * (0.5 if symmetric else 1.5)
        ang = self.rng.uniform(0, 2 * math.pi)
        self.x += shrink * math.cos(ang)
        self.y += shrink * math.sin(ang)
        return shrink

    def release_gripper(self, recoil_um=0.25):
        ang = self.rng.uniform(0, 2 * math.pi)
        self.x += recoil_um * math.cos(ang)
        self.y += recoil_um * math.sin(ang)
