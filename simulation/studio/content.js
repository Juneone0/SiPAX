/* =====================================================================
 * SiPAX 실습 스튜디오 · 학습 콘텐츠와 산업 현황 데이터 (2026-12-06 기준)
 * 산업 수치는 아래 SOURCES의 공개 발표를 옮긴 것이다. 갱신할 때는 이 파일만 고치면 된다.
 * ===================================================================== */
window.STUDIO_CONTENT = {
  components: [
    { ico: '〰️', name: '광도파로', en: 'Waveguide', what: '빛이 지나가는 길. 보통 폭 약 500 nm × 두께 220 nm 실리콘 선을 실리카로 감쌉니다.',
      how: '굴절률 차(3.48 vs 1.44)로 전반사. 곡률 반경 수 µm까지 꺾을 수 있습니다.', sipax: 'PIC 단면(에지)에서 빛이 나옵니다. M2는 이 출구를 찾아 FAU를 맞춥니다.' },
    { ico: '🔀', name: '광 커플러', en: 'Grating / Edge coupler', what: '칩과 광섬유 사이 출입구. 위로 빼는 그레이팅 커플러와 옆으로 빼는 에지 커플러가 있습니다.',
      how: '그레이팅: 웨이퍼 상태로 검사 가능, 파장·편광에 민감. 에지: 손실이 작고 광대역이지만 단면 가공과 정밀 정렬이 필요.', sipax: 'SiPAX는 에지 결합을 가정합니다 (모드 반경 w₀ = 5.2 µm, 정렬 KPI ±1 µm).' },
    { ico: '📶', name: '광 변조기', en: 'MZM · Micro-ring', what: '전기 신호(0·1)를 빛의 세기·위상에 싣는 소자.',
      how: '캐리어 공핍으로 실리콘 굴절률을 바꿉니다. 마하-젠더(MZM)는 넓은 대역, 마이크로링은 작고 파장 선택적이지만 온도 제어가 필요.', sipax: 'M3 열 평가에서 온도가 오르면 광파워가 변하는 이유 중 하나(열광학 효과)입니다.' },
    { ico: '🎯', name: '광검출기', en: 'Ge photodetector', what: '빛을 다시 전류로 바꿉니다.',
      how: '실리콘은 1.1 µm 이상 파장을 흡수하지 못해 게르마늄(Ge)을 에피 성장해 씁니다.', sipax: 'M2의 파워미터 판독값이 이 역할을 합니다. 정렬 알고리즘은 판독값만 보고 움직입니다.' },
    { ico: '🔦', name: '레이저 광원', en: 'External laser source', what: '빛의 출발점.',
      how: '실리콘은 간접 밴드갭이라 빛을 잘 내지 못합니다. III-V 레이저를 붙이거나(이종 집적), 교체 가능한 외부 레이저 모듈(ELS)로 공급합니다.', sipax: '루프백 측정의 기준 광파워 −4.2 dBm(완전 정렬)이 광원·도파로 손실을 합친 값입니다.' },
    { ico: '🧩', name: 'EIC–PIC 적층', en: '3D stacking', what: '드라이버·TIA 같은 전자 칩(EIC)을 광 칩(PIC) 위에 쌓아 배선을 최소화.',
      how: '마이크로 범프 열압착(TCB) 또는 Cu–Cu 하이브리드 본딩. TSMC COUPE, 삼성 광 엔진이 이 방식입니다.', sipax: 'M1이 펄스 히터 TCB로 EIC를 PIC 위에 접합합니다. 이때 생긴 휨이 M2 정렬을 방해합니다.' },
  ],

  evo: [
    { title: '플러거블 트랜시버', points: ['스위치 칩 → 기판 배선 수십 cm → 전면 패널의 광 모듈', '긴 전기 경로를 복원하려고 모듈마다 DSP·리타이머 사용', '고장 나면 모듈만 뽑아 교체 (수리 쉬움)'],
      verdict: '현재 데이터센터의 주류. 하지만 200G/레인 이상에서 전력이 급증합니다.', trace: 300 },
    { title: 'NPO (Near-Packaged Optics)', points: ['광 엔진을 같은 보드 위, 칩 가까이에 배치', '전기 경로가 수 cm로 줄어듦', 'CPO로 가는 중간 단계, 교체성 일부 유지'],
      verdict: '전력과 수리성 사이의 절충안입니다.', trace: 90 },
    { title: 'CPO (Co-Packaged Optics)', points: ['광 엔진을 스위치 칩과 같은 패키지 기판 위에 실장', '전기 경로 수 mm, DSP 없이 구동 가능', '레이저는 열 때문에 밖으로 빼서 교체형(ELS)으로 공급', '광섬유를 패키지에 직접 붙여야 함 → 정렬·고정이 핵심 공정'],
      verdict: 'Broadcom·NVIDIA가 2025–2026년 출하. SiPAX가 다루는 공정이 바로 여기입니다.', trace: 18 },
  ],

  timeline: [
    { d: '2024', t: 'Broadcom TH5-Bailly', s: '51.2 Tb/s CPO 이더넷 스위치 출하 시작 — CPO 상용화의 출발점', tag: '제품' },
    { d: '2025-03', t: 'NVIDIA Spectrum-X · Quantum-X Photonics 발표', s: 'GTC 2025. 실리콘 포토닉스 CPO 스위치, 전력 효율 3.5×·복원력 10× 주장', tag: '발표' },
    { d: '2025-10', t: 'Broadcom TH6-Davisson 출하', s: '102.4 Tb/s, 6.4 Tb/s 광 엔진 16개 (TSMC COUPE 기반), 교체형 레이저 모듈', tag: '제품' },
    { d: '2026 상반기', t: 'NVIDIA Quantum-X Photonics', s: 'InfiniBand 115 Tb/s, 800G 포트 144개 — 2026년 초 공급 계획', tag: '제품' },
    { d: '2026-01', t: 'Aerotech·Santec·SENKO PICAlign', s: '다채널 6축 능동 정렬, 1초 이내에 최적점 대비 ~0.2 dB', tag: '장비' },
    { d: '2026-03', t: 'OFC 2026 · 삼성 CPO 로드맵', s: 'TC 본딩 광 엔진 2027 → 하이브리드 Cu 본딩 2028 → 턴키 CPO 2029', tag: '로드맵' },
    { d: '2026', t: 'TSMC COUPE 양산', s: 'SoIC-X로 EIC를 PIC 위에 적층하는 광 엔진 플랫폼, 2026년 양산 목표', tag: '공정' },
    { d: '2026 하반기', t: 'NVIDIA Spectrum-X Photonics', s: '이더넷 102.4 Tb/s(128×800G) · 409.6 Tb/s(512×800G), 수랭', tag: '제품' },
    { d: '2026-12', t: '삼성 4 nm EIC 광 엔진 (IEDM 2026)', s: '224 Gb/s, 3.85 pJ/bit, 4 nm EIC + 300 mm SiPh PIC 열압착 접합', tag: '연구' },
  ],

  products: [
    ['Broadcom', 'Tomahawk 6 – Davisson (BCM78919)', '102.4 Tb/s · 1.6TbE × 64', '<span class="st ok">출하 중</span>', '6.4 Tb/s 광 엔진 16개, TSMC COUPE, 교체형 레이저(FRU). 광학부 전력 ~70 % 절감 발표'],
    ['Broadcom', 'Tomahawk 5 – Bailly', '51.2 Tb/s', '<span class="st ok">출하 (2024~)</span>', '1세대 상용 CPO 이더넷 스위치'],
    ['NVIDIA', 'Quantum-X Photonics (InfiniBand)', '115 Tb/s · 800G × 144', '<span class="st ok">2026 초 공급 계획</span>', '전력 효율 3.5×, 복원력 10× (부품 수 감소)'],
    ['NVIDIA', 'Spectrum-X Photonics SN6810 / SN6800', '102.4 / 409.6 Tb/s', '<span class="st warn">2026 하반기 계획</span>', 'Spectrum-6 ASIC, 수랭'],
    ['TSMC', 'COUPE (광 엔진 플랫폼)', 'EIC-on-PIC 적층', '<span class="st ok">2026 양산</span>', 'SoIC-X 적층. 과제로 웨이퍼 레벨 검사·FAU 통합·고속 광 조립을 꼽음'],
    ['삼성전자', '4 nm EIC + SiPh PIC 광 엔진', '224 Gb/s · 3.85 pJ/bit', '<span class="st warn">연구 발표 (IEDM 2026)</span>', '열압착 접합. 2027 TC 본딩 OE → 2029 턴키 CPO'],
  ],

  equipment: [
    { mod: 'M1', title: '다이 본딩 · 적층 (EIC–PIC, 칩–기판)', items: [
      ['ASMPT AMICRA NANO', '배치 정확도 ±0.2 µm, 다이·플립칩 본딩 (OFC 2026)'],
      ['ASMPT AMICRA NOVA', '±1 µm, 파이버 레이저 AuSn 공정 접합, 화강암 방진 베이스'],
      ['TCB · 하이브리드 본더', 'ASMPT, Besi, 한미반도체, 한화 등 — 마이크로 범프 열압착·Cu–Cu 직접 접합'],
    ], sipax: 'M1 펄스 히터 TCB (최대 400 ℃, 1–50 N, 하중 PID 10 ms). 온도·하중·유지시간·평행도를 바꿔 접합률·보이드·휨을 봅니다.' },
    { mod: 'M2', title: '능동 광정렬 · 광섬유 부착', items: [
      ['Aerotech·Santec·SENKO PICAlign', '6축 다채널 능동 정렬, <1 s에 최적점 대비 ~0.2 dB (2026-01)'],
      ['ficonTEC', '광 조립·능동 정렬·테스트 자동화 장비 (HTSI와 대만 CPO 테스트 협력)'],
      ['착탈형 광섬유 커넥터', 'Teramount, SENKO, Intel, ICON Photonics 등 — 아직 표준 없음 (Yole)'],
    ], sipax: 'M2 화강암 정반 + PZT 플렉셔 그리퍼, 비전 ±5 µm → 스파이럴 → ±40/5 µm → ±8/1 µm → 힐클라이밍 → UV 고정.' },
    { mod: 'M3', title: '검사 · 신뢰성 평가', items: [
      ['광·전기 동시 프로빙', '웨이퍼·광 엔진 단계에서 KGD(양품 다이) 선별 — Advantest 등 테스트 업체가 SiPh 솔루션 개발'],
      ['ficonTEC × HTSI', 'CPO 테스트 솔루션 공동 확대 (대만)'],
      ['열 사이클 · 드리프트 평가', '온도 변화에 따른 결합 손실, 접착부 크리프 확인'],
    ], sipax: 'M3 두 프로브 도통·단락 + 25→40 ℃ 온도 단계 광파워(±0.5 ℃, 30 s 안정 후 기록).' },
  ],

  challenges: [
    ['광섬유 부착 · 정렬', '모드 반경이 µm 단위라 1 µm 오차가 0.16 dB. 채널이 수백 개로 늘면 시간·수율이 병목', 'M2 미세 탐색 간격·비전 오차를 바꿔 보고 <b>D. 수율</b>에서 위치 오차 분포 확인'],
    ['UV 접착 고정 후 틀어짐', '경화 수축·비대칭 도포로 정렬 직후 좋던 위치가 이동', '미션 4 · 접착제 양·비대칭·선보정 (공정 창 C: 접착제 × 비대칭)'],
    ['EIC–PIC 적층의 휨', '고온 접합의 열팽창 차이 → 단면 기울기, 정렬로 보정 불가한 손실', '미션 3 · M1 온도·유지시간 → M2 손실 (민감도 B: 접합 온도)'],
    ['열 · 신뢰성', '스위치 칩 옆이라 뜨겁고, 온도 사이클에서 접착부 크리프', '미션 5·6 · UV 선량, 보이드 → M3 회복 손실'],
    ['테스트 · KGD', '패키지 후 불량이면 고가 스위치 칩까지 버려야 함', '트윈의 불량 판정·근본 원인 퀴즈로 앞 공정에서 걸러야 하는 이유 체험'],
  ],

  korea: [
    { t: '삼성전자 · 삼성 종합기술원', s: 'OFC 2026에서 CPO 로드맵 공개: 2027 TC 본딩 광 엔진, 2028 하이브리드 Cu 본딩, 2029 턴키 CPO. IEDM 2026(12월 14일)에 4 nm EIC + 300 mm SiPh PIC 광 엔진(224 Gb/s, 3.85 pJ/bit) 발표 예정. HBM·파운드리·패키징·SiPh를 한 곳에서 제공하는 것을 강점으로 내세움.' },
    { t: '기판 · 부품 업계', s: '삼성전기와 LG이노텍이 CPO용 기판 부품 샘플을 시험 중이라는 보도(2026-04). 광 엔진을 패키지 기판 위에 올리는 CPO에서 기판 평탄도와 휨 관리가 중요해지는 흐름입니다 — SiPAX M1의 휨 판정과 같은 문제입니다.' },
  ],

  sources: [
    ['Broadcom Tomahawk 6 Davisson 102.4T switch with CPO shipping — ServeTheHome (2025-10)', 'https://www.servethehome.com/broadcom-tomahawk-6-davisson-102-4t-switch-with-co-packaged-optics-shipping/'],
    ['Broadcom announces Tomahawk 6 – Davisson — Broadcom', 'https://news.broadcom.com/releases/broadcom-announces-tomahawk-6-davisson-the-industrys-first-102-4-tbps-ethernet-switch-with-co-packaged-optics'],
    ['Scaling AI Factories with Co-Packaged Optics — NVIDIA Technical Blog', 'https://developer.nvidia.com/blog/scaling-ai-factories-with-co-packaged-optics-for-better-power-efficiency/'],
    ['NVIDIA Announces Spectrum-X Photonics — NVIDIA Newsroom (2025-03)', 'https://nvidianews.nvidia.com/news/nvidia-spectrum-x-co-packaged-optics-networking-switches-ai-factories'],
    ['Silicon photonics race intensifies as TSMC targets 2026 COUPE production, Samsung eyes 2029 CPO turnkey — TrendForce (2026-04-01)', 'https://www.trendforce.com/news/2026/04/01/news-silicon-photonics-race-intensifies-as-tsmc-targets-2026-coupe-production-samsung-eyes-2029-cpo-turnkey/'],
    ['Samsung develops 4nm optical engine for AI data centers — SamMobile (2026-12)', 'https://sammobile.com/news/samsung-develops-4nm-optical-engine-ai-data-centers-faster-efficient'],
    ['Photonics packaging heads toward a $14.4 billion market by 2031 — Yole Group (2026-03)', 'https://anysilicon.com/news/photonics-packaging-heads-toward-a-14-4-billion-market-by-2031/'],
    ['ASMPT at OFC 2026: enabling scalable co-packaged optics — ASMPT (2026-03)', 'https://semi.asmpt.com/en/news-center/press-releases/asmpt-at-ofc-2026-los-angeles-enabling-scalable-co-packaged-optics-and-photonic-integration/'],
    ['Aerotech, Santec and SENKO collaboration transforms multichannel active alignment for CPO — Aerotech (2026-01)', 'https://www.aerotech.com/press_releases/aerotech-santec-and-senko-collaboration-transforms-multichannel-active-alignment-for-co-packaged-optics-cpo-production/'],
    ['ficonTEC and HTSI announce strategic cooperation to scale CPO test solutions in Taiwan — optics.org', 'https://www.optics.org/press-releases/ficontec-and-htsi-announce-strategic-cooperation-to-scale-advanced-cpo-test-solutions-in-taiwan'],
    ['Samsung Electro-Mechanics and LG Innotek step up CPO push — TrendForce (2026-04-20)', 'https://www.trendforce.com/news/2026/04/20/news-samsung-electro-mechanics-and-lg-innotek-step-up-cpo-push-reportedly-testing-substrate-component-samples/'],
    ['SiPAX 중간 설계 보고서 (강준원·이연서, 2026-11) — 광결합 식 2.3절, 오차 예산 4.4절, UV 경화 5.2절', null],
  ],

  quiz: [
    { q: '실리콘 도파로가 아주 작게(폭 ~0.5 µm) 만들어질 수 있는 가장 큰 이유는?', a: ['실리콘이 금속이라서', '코어(3.48)와 클래딩(1.44)의 굴절률 차가 커서', '레이저가 칩 안에 있어서'], c: 1,
      e: '굴절률 차가 크면 임계각이 작아져 빛이 강하게 갇힙니다. 대신 모드가 작아 광섬유와 결합이 어려워집니다.' },
    { q: 'SiPAX 설계값(w₀ = 5.2 µm)에서 횡방향으로 1 µm 어긋나면 한 면 결합 손실은 약 얼마일까?', a: ['0.016 dB', '0.16 dB', '1.6 dB'], c: 1,
      e: '4.343 × (1/5.2)² ≈ 0.16 dB. 루프백(두 면)이면 약 0.32 dB입니다.' },
    { q: 'CPO에서 레이저를 패키지 밖 교체형 모듈(ELS)로 두는 주된 이유는?', a: ['레이저가 열에 약하고 고장 시 교체하기 위해', '레이저가 너무 커서', '광섬유가 필요 없어서'], c: 0,
      e: '스위치 칩 옆은 뜨겁고, 레이저는 수명 부품입니다. Broadcom TH6-Davisson도 교체형 레이저 모듈을 씁니다.' },
    { q: 'M1 접합 온도를 너무 높이면 M2에서 정렬로 보정할 수 없는 손실이 생기는 이유는?', a: ['솔더가 굳지 않아서', '휨으로 PIC 단면이 기울어 각도 손실이 생겨서', 'UV가 약해져서'], c: 1,
      e: '휨 → 단면 기울기 → 각도 오차 손실. 위치(Y·Z)를 아무리 맞춰도 각도는 남습니다. 미션 3에서 확인해 보세요.' },
  ],
};
