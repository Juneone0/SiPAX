"""CSV 실행 로그. 샘플(위치·광파워)과 이벤트(상태·에러)를 분리 저장."""
import csv
import os
import time


class RunLogger:
    def __init__(self, out_dir=None, tag="run"):
        self.samples, self.events = [], []
        self.t0 = time.time()
        self.out_dir, self.tag = out_dir, tag

    def _t(self):
        return round(time.time() - self.t0, 4)

    def sample(self, phase, x, y, p):
        self.samples.append((self._t(), phase, round(x, 3), round(y, 3), round(p, 3)))

    def event(self, kind, msg):
        self.events.append((self._t(), kind, msg))

    def save(self):
        if not self.out_dir:
            return None
        os.makedirs(self.out_dir, exist_ok=True)
        stamp = time.strftime("%Y%m%d_%H%M%S")
        sp = os.path.join(self.out_dir, f"{self.tag}_{stamp}_samples.csv")
        ep = os.path.join(self.out_dir, f"{self.tag}_{stamp}_events.csv")
        with open(sp, "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(["t_s", "phase", "x", "y", "power_dBm"])
            w.writerows(self.samples)
        with open(ep, "w", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            w.writerow(["t_s", "kind", "message"])
            w.writerows(self.events)
        return sp, ep
