"""M2 장비 상태머신 + 인터록 + 에러 처리.

IDLE → HOMING → READY → ALIGNING → ALIGNED → CURING → RELEASED → DONE
            ↘ 어느 상태에서든 에러 → ERROR (안전 동작 후 RESET 필요)
            ↘ 비상정지 → ESTOP (HOME부터 재시작)
"""
import time
from enum import Enum

from .alignment import ActiveAligner, AlignParams
from .errors import (EStopError, InterlockError, SipaxError)
from .logger import RunLogger


class State(str, Enum):
    IDLE = "IDLE"
    HOMING = "HOMING"
    READY = "READY"
    ALIGNING = "ALIGNING"
    ALIGNED = "ALIGNED"
    CURING = "CURING"
    RELEASED = "RELEASED"
    DONE = "DONE"
    ERROR = "ERROR"
    ESTOP = "ESTOP"


ALLOWED = {
    State.IDLE: {State.HOMING},
    State.HOMING: {State.READY},
    State.READY: {State.ALIGNING, State.HOMING},
    State.ALIGNING: {State.ALIGNED, State.READY},
    State.ALIGNED: {State.CURING, State.ALIGNING},
    State.CURING: {State.RELEASED},
    State.RELEASED: {State.DONE},
    State.DONE: {State.HOMING, State.IDLE},
    State.ERROR: {State.IDLE},
    State.ESTOP: {State.IDLE},
}


class M2Machine:
    def __init__(self, stage, params=None, logger=None, on_event=None):
        self.stage = stage
        self.params = params or AlignParams()
        self.state = State.IDLE
        self.log = logger or RunLogger()
        self.on_event = on_event or (lambda *a: None)
        self.last_error = None
        self.result = None
        self.powers = {}
        self._stop = False

    # --- 상태 전이 --------------------------------------------------
    def _go(self, new):
        if new not in ALLOWED[self.state] and new not in (State.ERROR, State.ESTOP):
            raise SipaxError(f"허용되지 않은 전이 {self.state} → {new}")
        self.log.event("state", f"{self.state.value}->{new.value}")
        self.on_event("state", self.state.value, new.value)
        self.state = new

    def _check_safety(self):
        if self.stage.estop():
            raise EStopError("비상정지 입력")
        if not self.stage.interlock_ok():
            raise InterlockError("도어 또는 차광 덮개 열림")

    def _guard(self, fn, *a, **kw):
        """모든 동작은 이 래퍼를 거친다: 안전 확인 → 실행 → 에러 시 안전 상태."""
        try:
            self._check_safety()
            return fn(*a, **kw)
        except EStopError as e:
            self._fail(e, State.ESTOP)
        except (SipaxError, InterruptedError) as e:
            self._fail(e, State.ERROR)

    def _fail(self, e, st):
        self.last_error = e
        rec = getattr(e, "recovery", "")
        self.log.event("error", f"{e} | 복구: {rec}")
        self.on_event("error", str(e), rec)
        self._safe_outputs()
        self.state = st

    def _safe_outputs(self):
        for name in ("uv_off", "stop"):
            f = getattr(self.stage, name, None)
            if f:
                try:
                    f()
                except Exception:
                    pass

    # --- 공정 단계 --------------------------------------------------
    def home(self):
        def _do():
            self._go(State.HOMING)
            self.stage.home()
            self._go(State.READY)
        self._guard(_do)

    def align(self):
        def _do():
            self._go(State.ALIGNING)
            self._stop = False
            al = ActiveAligner(self.stage, self.params,
                               on_sample=self._sample,
                               should_stop=self._should_stop)
            self.result = al.run()
            self.powers["aligned"] = self.result.power_dbm
            self.log.event("align", f"x={self.result.x:.2f} y={self.result.y:.2f} "
                                    f"P={self.result.power_dbm:.2f}dBm reads={self.result.reads}")
            self._go(State.ALIGNED)
        self._guard(_do)

    def _sample(self, phase, x, y, p):
        self.log.sample(phase, x, y, p)
        self.on_event("sample", phase, x, y, p)

    def _should_stop(self):
        if self.stage.estop():
            raise EStopError("정렬 중 비상정지")
        if not self.stage.interlock_ok():
            raise InterlockError("정렬 중 도어 열림")
        return self._stop

    def request_stop(self):
        self._stop = True

    def cure_and_release(self, glue_ul=0.2, symmetric=True):
        def _do():
            self._go(State.CURING)
            cure = getattr(self.stage, "uv_cure", None)
            if cure:
                cure(glue_ul, symmetric)
            self.powers["cured"] = self.stage.read_power(self.params.n_avg)
            rel = getattr(self.stage, "release_gripper", None)
            if rel:
                rel()
            self.powers["released"] = self.stage.read_power(self.params.n_avg)
            self._go(State.RELEASED)
            d1 = self.powers["cured"] - self.powers["aligned"]
            d2 = self.powers["released"] - self.powers["aligned"]
            self.log.event("fix", f"경화 후 {d1:+.2f} dB, 해제 후 {d2:+.2f} dB")
            self._go(State.DONE)
        self._guard(_do)

    def reset(self):
        self.log.event("reset", f"from {self.state.value}")
        self.state = State.IDLE
        self.last_error = None
