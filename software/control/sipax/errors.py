"""장비 에러 정의. 모든 에러는 코드와 복구 방법을 가진다."""


class SipaxError(Exception):
    code = "E000"
    recovery = "운영자 확인 필요"

    def __init__(self, msg=""):
        super().__init__(f"[{self.code}] {msg}")


class InterlockError(SipaxError):
    code = "E100"
    recovery = "도어/덮개를 닫고 RESET"


class EStopError(SipaxError):
    code = "E101"
    recovery = "비상정지 해제 후 HOME부터 다시 시작"


class LimitError(SipaxError):
    code = "E200"
    recovery = "이동 범위를 줄이거나 HOME 후 재시도"


class CommTimeoutError(SipaxError):
    code = "E300"
    recovery = "케이블/포트 확인 후 재연결"


class SensorFaultError(SipaxError):
    code = "E400"
    recovery = "센서 배선·포화 여부 확인"


class NoSignalError(SipaxError):
    code = "E500"
    recovery = "광원 ON 여부와 초기 위치 확인, 스파이럴 범위 확대"


class RecipeError(SipaxError):
    code = "E600"
    recovery = "허용 범위 안의 값으로 레시피 수정"


class OverTempError(SipaxError):
    code = "E700"
    recovery = "히터 차단됨. 냉각 확인 후 RESET"
