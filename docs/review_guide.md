# 리뷰어용 실행 방법 (하드웨어 없이 미리 해 보기)

PR 브랜치: `feat/control-digital-twin`

## 0. 브랜치 받기
```bash
git clone https://github.com/Juneone0/SiPAX.git   # 이미 있으면 생략
cd SiPAX
git fetch origin
git switch feat/control-digital-twin
```
(GitHub Desktop: Current Branch → `feat/control-digital-twin` 선택)

## 1. 브라우저 디지털 트윈 (설치 없음)
`simulation/SiPAX_DigitalTwin.html`을 크롬으로 열고 오른쪽 아래 **M2 디지털 트윈 (계산 모드)** 버튼.

## 2. Python 제어 소프트웨어 (시뮬레이션 모드)
Python 3.9 이상 필요.
```bash
cd software/control
pip install -r requirements.txt
python run_demo.py              # HOME → 정렬 → UV 경화 → 해제, 상태 전이와 결과 출력
python run_demo.py --faults     # 신호 없음 / 센서 고장 / 포화 / 정렬 중 도어 열림
python run_demo.py --repeat 30  # 반복 정밀도 (KPI ±1 µm)
python -m pytest -q tests       # 17 passed 가 나오면 정상
```
`logs/` 폴더에 샘플·이벤트 CSV가 생깁니다. 엑셀로 열어 정렬 궤적을 볼 수 있습니다.

확인해 볼 만한 것
- `--seed 5` 처럼 값을 바꾸면 최대점 위치가 바뀌어도 찾아가는지
- `sipax/presets.py`의 `coarse_step`, `fine_step`을 바꾸면 측정 횟수·오차가 어떻게 달라지는지

## 3. 펌웨어 (Wokwi 온라인 시뮬레이터, 설치 없음)
1. https://wokwi.com 접속 → **New Project → Arduino Uno**
2. `sketch.ino` 탭에 `hardware/firmware/sipax_m2_rig/sipax_m2_rig.ino` 내용을 붙여넣기
3. `diagram.json` 탭에 `hardware/firmware/sipax_m2_rig/diagram.json` 내용을 붙여넣기 (회로가 자동으로 그려짐)
4. ▶ 실행 → 아래 시리얼 모니터에 명령 입력

| 입력 | 기대 응답 | 확인할 것 |
|---|---|---|
| `S` | `S 1 0 0 0` | 도어 닫힘(1), E-STOP 아님(0) |
| `H` 입력 후 **바로 x 키, 이어서 y 키를 누르고 있기** | `OK H` | 리밋에 닿을 때까지 −방향 회전. 약 2초 안에 안 누르면 `ERR LIMITSW`(리밋 스위치 고장 감지)가 나오니 다시 `H` |
| `M 600 600` | `OK M 600 600` | 두 모터 회전, LASER LED 켜짐 |
| `P 8` | `P 512.00` 근처 | 포텐셔미터(포토다이오드 대용)를 돌리면 값이 변함 |
| `M 2000 0` | `ERR LIMIT` | 소프트 리밋 |
| 이동 중 **DOOR 스위치를 오른쪽으로** | `ERR INTERLOCK` | 매 스텝 인터록 확인 |
| **E-STOP 스위치를 오른쪽으로** 후 `M 100 100` | `ERR NOTHOMED` 또는 `ERR ESTOP` | 비상정지 후에는 HOME부터 다시 |
| `X` | `OK X` | 드라이버·LED OFF |

슬라이드 스위치는 **왼쪽 = 정상(닫힘)**, 오른쪽 = 열림입니다.

## 4. Arduino IDE로 컴파일만 해 보기
Arduino IDE → `hardware/firmware/sipax_m2_rig/sipax_m2_rig.ino` 열기 → 보드 **Arduino Uno** → ✔(확인). 외부 라이브러리는 쓰지 않습니다.

## 리뷰 남기는 법
PR 페이지 → **Files changed** → 줄 번호 옆 `+` 로 코멘트 → **Review changes** → Approve / Request changes.
문제를 발견하면 Issue(문제 신고 양식)로도 남겨 주세요. 트러블슈팅 기록이 됩니다.
