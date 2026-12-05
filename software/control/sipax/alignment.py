"""M2 능동 광정렬 알고리즘 (중간 보고서 4.3절을 실제 코드로 구현).

단계
  1) spiral   : 신호가 검출 하한 근처일 때 사각 스파이럴로 '빛이 보이는 곳' 찾기
  2) coarse   : ±40 µm / 5 µm 간격 X·Y 교대 라인 스캔
  3) fine     : ±8 µm / 1 µm 간격 X·Y 교대 라인 스캔 + 3점 포물선 보간
  4) climb    : 스텝을 절반씩 줄이는 4방향 힐클라이밍 (min_step 까지)

각 단계는 이력(history)을 남겨 HMI 그래프·CSV 로그·보고서에 그대로 쓴다.
"""
import math
from dataclasses import dataclass, field

from .errors import NoSignalError, SensorFaultError


@dataclass
class AlignParams:
    detect_dbm: float = -40.0      # 이 값보다 크면 '신호 있음'
    spiral_step: float = 8.0       # w0 보다 약간 큰 간격
    spiral_max_r: float = 120.0
    coarse_range: float = 40.0
    coarse_step: float = 5.0
    fine_range: float = 8.0
    fine_step: float = 1.0
    climb_start: float = 0.5
    min_step: float = 0.05
    n_avg: int = 4
    settle_s: float = 0.01
    sat_dbm: float = 0.0           # 이 이상이면 센서 포화로 판단
    passes: int = 2


@dataclass
class AlignResult:
    x: float
    y: float
    power_dbm: float
    reads: int
    sim_time_s: float
    history: list = field(default_factory=list)  # (phase, x, y, p)


class ActiveAligner:
    def __init__(self, stage, params=None, on_sample=None, should_stop=None):
        self.s = stage
        self.p = params or AlignParams()
        self.on_sample = on_sample          # HMI 콜백 (phase, x, y, p)
        self.should_stop = should_stop or (lambda: False)
        self.history = []

    # ---------------------------------------------------------------
    def _measure(self, phase, x, y):
        if self.should_stop():
            raise InterruptedError("운영자 정지")
        self.s.move_to(x, y)
        p = self.s.read_power(self.p.n_avg, self.p.settle_s)
        if p >= self.p.sat_dbm:
            raise SensorFaultError(f"광파워 {p:.1f} dBm: 검출기 포화 의심")
        rec = (phase, x, y, p)
        self.history.append(rec)
        if self.on_sample:
            self.on_sample(*rec)
        return p

    def spiral(self):
        x0, y0 = self.s.position()
        p = self._measure("spiral", x0, y0)
        if p > self.p.detect_dbm:
            return x0, y0, p
        st = self.p.spiral_step
        x, y = x0, y0
        dirs = [(1, 0), (0, 1), (-1, 0), (0, -1)]
        leg, d = 1, 0
        while True:
            for _ in range(2):
                dx, dy = dirs[d % 4]
                for _ in range(leg):
                    x += dx * st
                    y += dy * st
                    if math.hypot(x - x0, y - y0) > self.p.spiral_max_r:
                        raise NoSignalError(
                            f"반경 {self.p.spiral_max_r} µm 안에서 신호 없음")
                    lo, hi = self.s.limits
                    if not (lo <= x <= hi and lo <= y <= hi):
                        continue
                    p = self._measure("spiral", x, y)
                    if p > self.p.detect_dbm:
                        return x, y, p
                d += 1
            leg += 1

    def _line_scan(self, phase, cx, cy, axis, rng, step):
        n = int(round(rng / step))
        best = (-1e9, cx, cy)
        samples = []
        for i in range(-n, n + 1):
            x = cx + (i * step if axis == 0 else 0)
            y = cy + (i * step if axis == 1 else 0)
            lo, hi = self.s.limits
            if not (lo <= x <= hi and lo <= y <= hi):
                continue
            p = self._measure(phase, x, y)
            samples.append((i * step, p))
            if p > best[0]:
                best = (p, x, y)
        # 최대점 주변 3점 포물선 보간 (dB 스케일에서 가우시안 = 포물선)
        k = max(range(len(samples)), key=lambda j: samples[j][1])
        if 0 < k < len(samples) - 1:
            (u0, p0), (u1, p1), (u2, p2) = samples[k - 1:k + 2]
            den = p0 - 2 * p1 + p2
            if den < 0:
                du = 0.5 * step * (p0 - p2) / den
                bx = cx + ((u1 + du) if axis == 0 else 0)
                by = cy + ((u1 + du) if axis == 1 else 0)
                return bx, by
        return best[1], best[2]

    def scan(self, phase, x, y, rng, step):
        for _ in range(self.p.passes):
            x, y = self._line_scan(phase, x, y, 0, rng, step)
            x, y = self._line_scan(phase, x, y, 1, rng, step)
        return x, y

    def climb(self, x, y):
        best = self._measure("climb", x, y)
        st = self.p.climb_start
        while st >= self.p.min_step:
            moved = False
            for dx, dy in ((st, 0), (-st, 0), (0, st), (0, -st)):
                p = self._measure("climb", x + dx, y + dy)
                if p > best:
                    best, x, y, moved = p, x + dx, y + dy, True
                    break
            if not moved:
                st /= 2
        return x, y, best

    def run(self):
        t0 = getattr(self.s, "t", 0.0)
        x, y, _ = self.spiral()
        x, y = self.scan("coarse", x, y, self.p.coarse_range, self.p.coarse_step)
        x, y = self.scan("fine", x, y, self.p.fine_range, self.p.fine_step)
        x, y, p = self.climb(x, y)
        self.s.move_to(x, y)
        return AlignResult(x, y, p, len(self.history),
                           getattr(self.s, "t", 0.0) - t0, list(self.history))
