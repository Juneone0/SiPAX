# SiPAX — Silicon Photonics Assembly & alignment eXperience

> 실리콘 포토닉스 패키징 공정을 직접 보고, 파라미터를 바꿔 보며 배우는 **교육용 패키징 장비**

- **만든 사람**: 강준원, 이연서
- **과목**: (과목명 입력)
- **단계**: 중간고사 설계안 → 기말고사 고도화 · 기술 보고서 · 시연

---

## 1. 장비 개요

### 무엇을 위한 장비인가
교육생이 모니터로 실시간 공정 데이터를 보면서 공정 파라미터를 바꾸고,
그 결과가 어떻게 달라지는지 직접 확인하도록 만든 교육용 장비입니다.

### 다루는 공정
| 모듈 | 공정 | 교육생이 바꿀 수 있는 파라미터 | 관찰하는 결과 |
|---|---|---|---|
| Module 1 | (예: 칩·광섬유 로딩 및 비전 정렬) | (예: 카메라 배율, 초기 위치) | (예: 정렬 전 오차) |
| Module 2 | (예: 능동 정렬 Active Alignment) | (예: 탐색 방식, 스텝 크기) | (예: 결합 효율 그래프) |
| Module 3 | (예: UV 에폭시 본딩·경화) | (예: UV 세기, 경화 시간) | (예: 경화 후 위치 틀어짐) |

> 중간고사 설계안의 실제 모듈 내용으로 바꿔 주세요.

---

## 2. 기말 고도화 목표 (Before → After)

| # | 중간고사 때의 한계 (Before) | 고도화 내용 (After) | 상태 |
|---|---|---|---|
| 1 | | | ⬜ 계획 |
| 2 | | | ⬜ 계획 |
| 3 | | | ⬜ 계획 |

상태 표시: ⬜ 계획 · 🟨 진행 중 · ✅ 완료

---

## 3. 시스템 아키텍처

```
[교육생]
   │ 파라미터 입력 / 결과 확인
   ▼
[GUI]  ── software/gui
   │
   ▼
[제어 로직] ── software/control
   │
   ├──▶ [시뮬레이션 모델] ── simulation   (디지털 트윈)
   └──▶ [하드웨어]        ── hardware      (실물 제작 시)
```

> 구조가 정해지면 그림(docs/images)으로 바꿔 넣으세요.

---

## 4. 폴더 구성

| 폴더 | 들어갈 것 |
|---|---|
| `hardware/cad` | 3D 모델, 기구 도면 (STEP, SLDPRT, PDF 등) |
| `hardware/wiring` | 배선도, 회로도, 미니 광정렬 리그 부품표 |
| `hardware/firmware` | 미니 광정렬 리그 Arduino 펌웨어 |
| `software/gui` | 교육생용 화면 코드 |
| `software/control` | 모터·정렬·공정 제어 코드 |
| `simulation` | 공정 시뮬레이션(디지털 트윈) 코드와 결과 |
| `docs` | 기술 보고서, 트러블슈팅 기록, 그림 |
| `media` | 시연 영상, 시뮬레이션 영상 (용량 큰 파일은 링크로) |

---

## 5. 실행 방법

- **브라우저 디지털 트윈**: `simulation/SiPAX_DigitalTwin.html`을 크롬으로 열기 ([설명](docs/M2_digital_twin.md))
- **제어 소프트웨어 (시뮬 / 미니 리그 실물)**:
  ```bash
  cd software/control
  pip install -r requirements.txt
  python run_demo.py            # 시뮬레이션으로 M2 전체 공정
  python run_demo.py --faults   # 에러 처리 시나리오
  python run_demo.py --port COM5  # 미니 리그 실물 구동
  ```
  자세한 내용은 [`software/control/README.md`](software/control/README.md)

---

## 6. 트러블슈팅

문제가 생기면 **GitHub Issue**에 먼저 기록하고, 해결되면
[`docs/troubleshooting.md`](docs/troubleshooting.md)에 한 줄 요약을 남깁니다.

---

## 7. 결과물

- 기술 보고서: `docs/` (작성 예정)
- 시뮬레이션 영상(음성 설명): `media/` 또는 링크
- 최종 시연 영상: `media/` 또는 링크

---

## 8. 팀 작업 규칙

1. `main` 브랜치에서 직접 작업하지 않습니다.
2. 기능마다 브랜치를 만듭니다. 예: `feature/gui-slider`, `feature/alignment-sim`
3. 작업이 끝나면 Pull Request를 올리고, **다른 팀원이 확인한 뒤** 합칩니다.
4. Commit 메시지는 무엇을 했는지 한 줄로 씁니다.
   - 좋은 예: `정렬 시뮬레이션에 spiral search 추가`
   - 나쁜 예: `수정`, `ㅇㅇ`, `최종`
