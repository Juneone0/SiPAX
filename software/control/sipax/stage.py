"""스테이지 백엔드 공통 인터페이스.

좌표 단위는 µm(시뮬) 또는 스텝(실물)을 'unit'으로 통일해 다룬다.
"""
from abc import ABC, abstractmethod


class Stage(ABC):
    unit = "um"
    limits = (-200.0, 200.0)  # 축별 소프트 리밋

    @abstractmethod
    def move_to(self, x, y): ...

    @abstractmethod
    def position(self): ...

    @abstractmethod
    def read_power(self, n_avg=1, settle_s=0.0):
        """광파워 (dBm 또는 ADC 값을 dBm으로 환산한 값)"""

    @abstractmethod
    def home(self): ...

    def interlock_ok(self):
        return True

    def estop(self):
        return False

    def close(self):
        pass
