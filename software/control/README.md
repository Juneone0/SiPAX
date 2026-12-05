# software/control: M2 능동 광정렬 제어 소프트웨어

`simulation/m2_model.js`(브라우저 디지털 트윈)와 같은 알고리즘을 **실물 미니 리그까지 구동할 수 있도록** Python으로 옮긴 제어 스택입니다.
같은 제어 코드가 백엔드만 바꿔 시뮬레이션(`SimStage`)과 실물(`SerialStage` → `hardware/firmware/sipax_m2_rig`)에서 동작합니다.

```
recipe.validate ──▶ M2Machine (상태머신 + 인터록 + 에러 처리) ──▶ RunLogger (CSV)
                           │
                           ▼
                    ActiveAligner (spiral → coarse → fine → climb)
                           │  Stage 인터페이스: move_to / read_power / interlock_ok / estop
              ┌────────────┴─────────────┐
              ▼                          ▼
       SimStage (물리 모델)          SerialStage ──USB──▶ Arduino 펌웨어
       루프백 가우시안 결합·드리프트·잡음          스테퍼 2축 · 포토다이오드
       UV 수축·그리퍼 해제 모사                    도어·E-STOP·리밋 (매 스텝 확인)
```

## 실행
하드웨어 없이 미리 해 보는 방법(브라우저 트윈, Python 시뮬, Wokwi 펌웨어 시뮬)은 [`docs/review_guide.md`](../../docs/review_guide.md)를 보세요.

```bash
cd software/control
pip install -r requirements.txt
python run_demo.py              # 시뮬레이션으로 전체 M2 공정 (HOME → 정렬 → UV 경화 → 해제)
python run_demo.py --faults     # 에러 시나리오 4종 (신호 없음 / 센서 고장 / 포화 / 정렬 중 도어 열림)
python run_demo.py --repeat 30  # 정렬 반복 정밀도
python run_demo.py --port COM5  # 미니 리그 실물 구동 (macOS/Linux는 /dev/ttyUSB0 등)
python -m pytest -q tests       # 테스트 17개
```
30회 반복 결과(시뮬레이션 계산값): **정렬 직후** 위치 오차 평균 0.12 µm, 최대 0.26 µm.
`docs/M2_digital_twin.md`의 0.66 µm는 경화 수축·해제 복원까지 더한 **최종** 오차라서 기준이 다릅니다.

## 파일
| 파일 | 역할 |
|---|---|
| `sipax/machine.py` | 상태머신 `IDLE → HOMING → READY → ALIGNING → ALIGNED → CURING → RELEASED → DONE`, 허용되지 않은 전이 거부, 에러 시 UV·모터·광원 OFF 후 `ERROR`/`ESTOP` |
| `sipax/alignment.py` | 능동 정렬: 스파이럴 → ±40/5 µm → ±8/1 µm(3점 포물선 보간) → 힐클라이밍 0.5→0.05 µm |
| `sipax/plant_sim.py` | 시뮬레이션 플랜트 (m2_model.js 와 같은 루프백 식, peak −4.2 dBm) |
| `sipax/hw_serial.py` | 미니 리그 시리얼 백엔드 (2회 재시도, 타임아웃, ADC 포화 감지) |
| `sipax/presets.py` | 시뮬(µm 스케일) / 리그(mm 스케일 빔) 파라미터 |
| `sipax/pid.py` | M1 하중·온도용 PID (안티와인드업, 미분 킥 방지) |
| `sipax/recipe.py` | 레시피 범위 검증 (교육 모드 ≤ 80 ℃·5 N / HW 모드 400 ℃·50 N) |
| `sipax/errors.py` | 에러 코드와 복구 방법 |

## 에러 코드
| 코드 | 의미 | 복구 |
|---|---|---|
| E100 | 인터록 (도어/덮개 열림) | 닫고 RESET |
| E101 | 비상정지 | 해제 후 HOME부터 |
| E200 | 이동 범위 초과 | 범위 축소 또는 HOME |
| E300 | 통신 타임아웃 (2회 재시도 후) | 케이블/포트 확인 |
| E400 | 센서 고장·포화 | 배선, TIA 이득 확인 |
| E500 | 신호 없음 | 광원·초기 위치 확인, 스파이럴 확대 |
| E600 | 레시피 범위 위반 | 허용 범위로 수정 |
| E700 | 과열 | 냉각 후 RESET |

## 미니 리그
부품표·핀 배치·보정 순서는 [`hardware/wiring/mini_rig_BOM_wiring.md`](../../hardware/wiring/mini_rig_BOM_wiring.md), 펌웨어는 [`hardware/firmware/sipax_m2_rig`](../../hardware/firmware/sipax_m2_rig).
펌웨어는 아직 실제 보드에 올려 검증하지 않았습니다.
