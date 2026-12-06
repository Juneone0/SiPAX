/* =====================================================================
 * SiPAX 통합 공정 디지털 트윈 · M1 → M2 → M3 연결 모델 + 불량 판정
 * ---------------------------------------------------------------------
 * 한 시편이 세 모듈을 차례로 지나며, 앞 모듈의 결과가 뒤 모듈의 조건이 된다.
 *
 *   M1 (TCB 접합)        온도·하중·유지시간·평탄도
 *     → 접합률, 보이드, 접합 중 밀림, 솔더 브리지, 휨(warpage), 접촉 저항
 *        │ 휨 → PIC 단면 높이 불확실성↑(M2 초기 오차) + 단면 기울기(각도 손실)
 *        │ 보이드 → 열저항↑ (M3에서 PIC 온도 상승↑)
 *        │ 휨 → 잔류응력 (M3 크리프↑)
 *   M2 (FAU 광정렬·UV 고정)   m2_model.js 의 정렬 알고리즘을 그대로 실행
 *     → 최종 위치 오차, 광파워, UV 경화도
 *        │ 경화도 부족 → M3 열 사이클에서 크리프(비가역 이동)↑
 *        │ 접착제 양·비대칭 → M3 열팽창 이동↑
 *   M3 (검사·열 평가)      최고 온도·사이클 수
 *     → 도통/단락, 온도별 광파워, 냉각 후 회복 손실
 *
 * 모든 계수는 중간 보고서의 설계값(표 4·5, 2.3절, 5.2–5.4절)을 기준점으로 맞춘
 * 교육용 1차 모델이며, 값은 '시뮬레이션 계산값'이다. 실측 데이터가 아니다.
 * ===================================================================== */
(function (global) {
  'use strict';
  const M2 = global.SiPAX_M2 || (typeof require !== 'undefined' ? require('./m2_model.js') : null);

  // ---------------------------------------------------------------- 입력 변수 (UI 슬라이더 정의와 공유)
  const VARS = {
    M1: [
      { k: 'bondTemp',  label: '접합 온도',     u: '℃',  min: 100, max: 300, step: 5,   def: 180 },
      { k: 'bondForce', label: '본딩 하중',     u: 'N',  min: 1,   max: 50,  step: 1,   def: 10 },
      { k: 'holdSec',   label: '유지 시간',     u: 's',  min: 1,   max: 30,  step: 1,   def: 10 },
      { k: 'planarity', label: '툴 평행도 오차', u: 'µm', min: 0,   max: 8,   step: 0.5, def: 1 },
      { k: 'subCte',    label: '인터포저 열팽창계수', u: 'ppm/K', min: 2.6, max: 17, step: 0.1, def: 3.46 },
    ],
    M2: [
      { k: 'visionErr',  label: '비전 초기 오차', u: '±µm', min: 1,  max: 30,  step: 1,    def: 5 },
      { k: 'fineStep',   label: '미세 탐색 간격', u: 'µm',  min: 0.25, max: 4, step: 0.25, def: 1 },
      { k: 'glueNl',     label: '접착제 도포량', u: 'nL',  min: 0.5, max: 6,   step: 0.5,  def: 2 },
      { k: 'asymPct',    label: '좌우 도포 비대칭', u: '%', min: 0,  max: 60,  step: 5,    def: 10 },
      { k: 'uvIntensity', label: 'UV 세기',     u: 'mW/cm²', min: 5, max: 200, step: 5,  def: 50 },
      { k: 'cureSec',    label: 'UV 경화 시간',  u: 's',   min: 1,  max: 60,  step: 1,    def: 10 },
    ],
    M3: [
      { k: 'tMax',   label: '최고 온도',   u: '℃', min: 30, max: 85, step: 5, def: 40 },
      { k: 'tMin',   label: '최저 온도',   u: '℃', min: -40, max: 25, step: 5, def: 25 },
      { k: 'cycles', label: '열 사이클 수', u: '회', min: 1,  max: 500, step: 1, def: 1 },
    ],
  };
  const DEFAULTS = {};
  Object.values(VARS).flat().forEach(v => { DEFAULTS[v.k] = v.def; });
  Object.assign(DEFAULTS, { precomp: false, seed: 7, procNoise: false });

  // ---------------------------------------------------------------- 재료·형상 (휨 모델 입력) · 보정 계수
  // 다이: 실리콘 PIC (E 130 GPa, CTE 2.6 ppm/K, 두께 0.3 mm, 길이 10 mm = 본딩 툴 팁 10×10)
  // 기판: 유리 인터포저 기본 (E 73 GPa, 두께 0.5 mm, CTE는 변수 subCte)
  const MAT = { dieE: 130, dieCte: 2.6, dieT: 0.3, subE: 73, subT: 0.5, L: 10 };
  // 실측 데이터로 맞추는 보정 계수 (06 검증 탭에서 피팅 후 적용). 1 = 이론값 그대로
  const CAL = { warpScale: 1, w0: 5.2 };
  /** Timoshenko(1925) 2층 바이메탈 곡률 [1/mm] per K. a: CTE[ppm/K], E: GPa, t: mm */
  function bimetalCurvPerK(a1, a2, E1, E2, t1, t2) {
    const m = t1 / t2, n = E1 / E2, h = t1 + t2;
    return 6 * (a2 - a1) * 1e-6 * (1 + m) * (1 + m) / (h * (3 * (1 + m) * (1 + m) + (1 + m * n) * (m * m + 1 / (m * n))));
  }
  /** 길이 L 다이의 중앙 처짐(휨) [µm] per K: δ = κL²/8 */
  function warpPerK(subCte) {
    const k = bimetalCurvPerK(MAT.dieCte, subCte, MAT.dieE, MAT.subE, MAT.dieT, MAT.subT);
    return Math.abs(k) * MAT.L * MAT.L / 8 * 1000 * CAL.warpScale;
  }
  // 공정 산포 (1σ). procNoise가 켜지면 시편마다 실제 조건이 이만큼 흔들린다 (장비 사양·문헌 범위의 교육용 값)
  const NOISE = { bondTemp: [2, 'abs'], bondForce: [0.03, 'rel'], holdSec: [0.2, 'abs'], planarity: [0.3, 'abs'],
    glueNl: [0.08, 'rel'], asymPct: [4, 'abs'], uvIntensity: [0.05, 'rel'], cureSec: [0.1, 'abs'], tMax: [0.5, 'abs'] };
  function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function perturb(p) {
    const r = mulberry(p.seed * 7919 + 13), g = () => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());
    const q = Object.assign({}, p);
    for (const [k, [s, kind]] of Object.entries(NOISE)) {
      const v = varOf(k); q[k] = kind === 'rel' ? p[k] * (1 + s * g()) : p[k] + s * g();
      if (v) q[k] = Math.max(Math.min(q[k], v.max * 1.05), Math.max(0, v.min * 0.95));
    }
    return q;
  }
  const varOf = k => Object.values(VARS).flat().find(v => v.k === k);

  // ---------------------------------------------------------------- 판정 기준 (보고서 KPI + 교육용 기준)
  const SPEC = {
    bondDegMin: 0.90,   // 접합률
    voidMax: 10,        // 보이드 [%]
    slipMax: 1.0,       // 접합 중 밀림 [µm] (정렬 KPI ±1 µm)
    bridgeMax: 1.0,     // 솔더 브리지 지수 (1 이상이면 단락)
    warpWarn: 4, warpMax: 6,   // 휨 [µm]
    rMax: 50,           // 접촉 저항 [mΩ]
    kpi: 1.0,           // M2 최종 위치 오차 [µm]
    ilMax: 1.5,         // 이상적 광파워 대비 손실 [dB]
    cureMin: 0.80,      // UV 경화도
    driftMax: 0.5,      // M3 온도 상승 중 최대 광파워 감소 [dB]
    recovMax: 0.2,      // M3 냉각 후 회복 안 되는 손실 [dB]
  };
  const SOLDER_TM = 138;   // Sn58Bi 저온 솔더 융점 [℃] (발표자료 DoE 예시와 동일)
  const IDEAL_DBM = -4.2;  // 완전 정렬 루프백 광파워 (m2_model.js)

  // ---------------------------------------------------------------- M1: TCB 접합
  function runM1(p) {
    const sh = p.bondTemp - SOLDER_TM;                       // 과열도 (융점 위 몇 ℃)
    const k = sh > 0 ? 0.25 * Math.exp(sh / 60) : 0;          // 젖음·확산 속도 [1/s] (아레니우스형)
    const contact = Math.exp(-Math.pow(p.planarity / (3 + p.bondForce / 5), 2)); // 평행도 오차를 하중이 메움
    const bondDeg = (1 - Math.exp(-k * p.holdSec)) * contact;
    const voidPct = 30 * Math.exp(-p.bondForce / 8) * Math.exp(-p.holdSec / 8) + 25 * (1 - bondDeg) + 2;
    const slip = 0.25 * Math.pow(p.bondForce / 10, 0.8) * (1 + Math.max(sh, 0) / 80) * (1 + p.planarity / 3);
    const bridge = (p.bondForce / 30) * (1 + Math.max(sh, 0) / 100) * bondDeg;
    // 휨: Timoshenko 바이메탈 (다이·기판 CTE 차) × 유효 온도차. (1 + t/60)은 유지 시간 동안 잠기는 응력 증가 (교육용 가정)
    const warp = warpPerK(p.subCte) * (p.bondTemp - 25) * (1 + p.holdSec / 60);
    const tiltDeg = 0.2 * warp;
    const open = bondDeg < 0.5, short = bridge >= SPEC.bridgeMax;
    const rContact = open ? Infinity : 20 / bondDeg * (1 + 3 * voidPct / 100) + 5 * slip;
    // 하류로 넘기는 값
    const thermalFactor = 1 + 0.03 * voidPct;   // 보이드가 많을수록 PIC까지 열이 잘 안 빠짐 → 온도 상승↑
    const stress = Math.max(warp / 3.6, 0.3);   // 기본 조건(휨 3.6 µm)을 1로 둔 잔류응력 지표
    return { bondDeg, voidPct, slip, bridge, warp, tiltDeg, open, short, rContact, thermalFactor, stress, superheat: sh };
  }

  /** 각도 오차에 의한 한 면 결합 손실 [dB]: η = exp(-(π n w0 θ / λ)²) */
  function tiltLossDb(tiltDeg, w0 = 5.2, lambda = 1.55, n = 1.45) {
    const th = tiltDeg * Math.PI / 180;
    const a = Math.PI * n * w0 * th / lambda;
    return 4.343 * a * a;
  }

  // ---------------------------------------------------------------- M2: 광정렬 + UV 고정 (m2_model.js 재사용)
  function runM2(p, m1) {
    const cureDeg = 1 - Math.exp(-(p.uvIntensity * p.cureSec) / 200);     // 선량 200 mJ/cm²에서 63 %
    const tiltLoss = tiltLossDb(m1.tiltDeg, CAL.w0);
    const m2p = {
      seed: p.seed, w0: CAL.w0,
      visionErr: p.visionErr + 2 * m1.warp,          // 휨 → PIC 단면 높이 불확실성
      peakDbm: IDEAL_DBM - 2 * tiltLoss,             // 단면 기울기 → 위치로 보정 불가능한 손실 (루프백 두 면)
      fineStep: p.fineStep,
      glueNl: p.glueNl, asymPct: p.asymPct,
      shrinkPct: 3 * cureDeg,                        // 덜 굳으면 당장은 덜 수축하지만 M3에서 크리프
      cureSec: p.cureSec, precomp: !!p.precomp,
    };
    const r = M2.runM2Process(m2p);
    return Object.assign(r, { cureDeg, tiltLoss, m2p,
      il: r.failed ? Infinity : IDEAL_DBM - r.P_released });
  }

  // ---------------------------------------------------------------- M3: 검사 + 열 평가
  function runM3(p, m1, m2) {
    const out = { steps: [], cycles: [] };
    out.open = m1.open; out.short = m1.short; out.r = m1.rContact;
    if (m2.failed) return Object.assign(out, { skipped: true });
    const mp = Object.assign({}, M2.DEFAULTS, m2.m2p);
    const base = { y: m2.final.y, z: m2.final.z };
    const tMin = Math.min(p.tMin === undefined ? 25 : p.tMin, 25);
    const dT = (p.tMax - 25) * m1.thermalFactor;                          // PIC 실제 온도 상승
    const span = (p.tMax - tMin) * m1.thermalFactor;                       // 한 사이클 온도 폭 (최저 25 ℃면 dT와 같음)
    const creepPerCycle = 0.015 * (1 + 10 * (1 - m2.cureDeg)) * (Math.max(span, 0) / 15)
                          * m1.stress * (p.glueNl / 2);
    // 크리프 누적: 1차(감속) 크리프로 포화. total(n) = rate·N0·(1 − e^(−n/N0)), N0 = 40 사이클 (교육용 가정)
    // 계수는 40 ℃ 단계 시험 기준점이라 −40↔85 ℃ 같은 넓은 범위에서는 보수적(과대)일 수 있다 → 06 검증 탭에서 실측으로 보정
    const N0 = 40, creepAt = n => creepPerCycle * N0 * (1 - Math.exp(-n / N0));
    const power = (pos, dTnow) => Math.max(M2.loopbackDbm(pos.y, pos.z, mp) - 0.003 * dTnow, mp.floorDbm);   // 열광학 효과 소량, 파워미터 하한
    const thermal = dTnow => ({ dy: 0.0008 * p.glueNl * (p.asymPct / 10) * dTnow, dz: -0.006 * p.glueNl * dTnow });
    const P0 = power(base, 0);
    // 한 사이클 온도 경로: 25 → 최고 → (최저) → 25, 5 ℃ 간격
    const path = [];
    const nUp = Math.max(1, Math.round((p.tMax - 25) / 5));
    for (let i = 0; i <= nUp; i++) path.push(25 + (p.tMax - 25) * i / nUp);
    if (tMin < 25) {
      const nDn = Math.max(1, Math.round((p.tMax - tMin) / 5));
      for (let i = 1; i <= nDn; i++) path.push(p.tMax - (p.tMax - tMin) * i / nDn);
      const nBk = Math.max(1, Math.round((25 - tMin) / 5));
      for (let i = 1; i <= nBk; i++) path.push(tMin + (25 - tMin) * i / nBk);
    }
    const dirOf = n => ({ y: 0.5 * creepAt(n), z: -creepAt(n) });   // 접착부가 아래로 처짐
    for (let c = 1; c <= p.cycles; c++) {
      if (c === 1 || c === p.cycles) {
        const creep = dirOf(c - 1);
        for (const T of path) {
          const dTn = (T - 25) * m1.thermalFactor, th = thermal(dTn);
          const pos = { y: base.y + creep.y + th.dy, z: base.z + creep.z + th.dz };
          out.steps.push({ cycle: c, T, P: power(pos, dTn), dy: pos.y, dz: pos.z });
        }
      }
      const cr = dirOf(c);
      out.cycles.push({ cycle: c, P25: power({ y: base.y + cr.y, z: base.z + cr.z }, 0), creep: Math.hypot(cr.y, cr.z) });
    }
    const minP = Math.min(...out.steps.map(s => s.P));
    return Object.assign(out, { P0, dT, creepPerCycle,
      maxDrop: P0 - minP,
      recovLoss: P0 - out.cycles[out.cycles.length - 1].P25,
      creepTotal: out.cycles[out.cycles.length - 1].creep });
  }

  // ---------------------------------------------------------------- 불량 판정: 결과 + 이유 + 원인 모듈
  function judge(p, m1, m2, m3) {
    const F = [];
    const add = (mod, level, title, why, fix, from) => F.push({ mod, level, title, why, fix, from: from || mod });
    const f1 = (v, d = 1) => Number.isFinite(v) ? v.toFixed(d) : '∞';

    // M1
    if (m1.superheat <= 0)
      add('M1', 'ng', '미접합 (non-wet)', `접합 온도 ${p.bondTemp} ℃가 솔더 융점 ${SOLDER_TM} ℃보다 낮아 솔더가 녹지 않음 → 접합률 ${f1(m1.bondDeg * 100, 0)} %`, `접합 온도를 ${SOLDER_TM + 30} ℃ 이상으로`);
    else if (m1.bondDeg < SPEC.bondDegMin)
      add('M1', 'ng', '접합 부족', `접합률 ${f1(m1.bondDeg * 100, 0)} % (기준 ${SPEC.bondDegMin * 100} %). 과열도 ${f1(m1.superheat, 0)} ℃·유지 ${p.holdSec} s로는 젖음이 덜 진행됐거나, 평행도 오차 ${p.planarity} µm를 하중 ${p.bondForce} N이 메우지 못함`, '온도·유지시간을 늘리거나 하중을 올리기');
    if (m1.voidPct > SPEC.voidMax)
      add('M1', 'ng', '보이드 과다', `보이드 ${f1(m1.voidPct)} % (기준 ${SPEC.voidMax} %). 하중 ${p.bondForce} N·유지 ${p.holdSec} s가 부족해 기포가 빠지지 못함 → 열저항 ×${f1(m1.thermalFactor, 2)}`, '하중·유지시간 증가');
    if (m1.short)
      add('M1', 'ng', '솔더 브리지 (단락)', `하중 ${p.bondForce} N과 과열도 ${f1(m1.superheat, 0)} ℃가 커서 녹은 솔더가 옆 패드로 밀려남 (브리지 지수 ${f1(m1.bridge, 2)} ≥ 1)`, '하중을 낮추거나 온도를 낮추기');
    if (m1.slip > SPEC.slipMax)
      add('M1', 'ng', '접합 중 밀림', `가압 중 EIC가 ${f1(m1.slip, 2)} µm 밀림 (KPI ±${SPEC.slipMax} µm). 하중이 크고 솔더가 너무 물러진 상태`, '하중·온도 낮추기, 평행도 개선');
    if (m1.warp > SPEC.warpMax)
      add('M1', 'ng', '휨 과다', `고온 접합으로 열팽창 차이가 커져 ${f1(m1.warp)} µm 휨 → PIC 단면 기울기 ${f1(m1.tiltDeg, 2)}°`, '접합 온도·유지시간 낮추기');
    else if (m1.warp > SPEC.warpWarn)
      add('M1', 'warn', '휨 주의', `휨 ${f1(m1.warp)} µm. M2에서 단면 기울기 손실 ${f1(2 * m2.tiltLoss, 2)} dB와 초기 오차 증가로 이어짐`, '접합 온도를 낮추면 개선');

    // M2
    if (m2.failed) {
      add('M2', 'ng', '정렬 실패 (신호 없음)', `초기 오차가 ±${f1(m2.m2p.visionErr, 0)} µm로 커서 스파이럴 탐색 범위 안에서 빛을 찾지 못함` +
        (m1.warp > SPEC.warpWarn ? ` ← M1 휨 ${f1(m1.warp)} µm가 PIC 단면 높이를 바꿈` : ''), '비전 정밀도 개선 또는 M1 휨 줄이기', m1.warp > SPEC.warpWarn ? 'M1' : 'M2');
    } else {
      const cureShift = Math.hypot(m2.cureDy, m2.cureDz);
      if (m2.finalErr > SPEC.kpi) {
        const parts = [`정렬 직후 ${f1(m2.alignedErr, 2)} µm`, `경화 수축 ${f1(cureShift, 2)} µm`, `해제 복원 ${f1(Math.hypot(m2.relDy, m2.relDz), 2)} µm`];
        const main = cureShift > m2.alignedErr ? '경화 수축이 주원인: 접착제 양·비대칭을 줄이거나 선보정 사용' : '정렬 자체 오차가 주원인: 미세 탐색 간격을 줄이기';
        add('M2', 'ng', '위치 KPI 초과', `최종 위치 오차 ${f1(m2.finalErr, 2)} µm > ±${SPEC.kpi} µm (${parts.join(', ')})`, main);
      }
      if (m2.il > SPEC.ilMax)
        add('M2', 'ng', '광 결합 손실 과다', `이상적 광파워 대비 ${f1(m2.il, 2)} dB 손실 (기준 ${SPEC.ilMax} dB)` +
          (m2.tiltLoss * 2 > 0.5 ? `. 이 중 ${f1(2 * m2.tiltLoss, 2)} dB는 M1 휨으로 생긴 단면 기울기라 정렬로 보정 불가` : ''), '위치 오차와 M1 휨을 함께 줄이기', m2.tiltLoss * 2 > 0.5 ? 'M1' : 'M2');
      if (m2.cureDeg < SPEC.cureMin)
        add('M2', 'warn', 'UV 미경화', `경화도 ${f1(m2.cureDeg * 100, 0)} % (UV ${p.uvIntensity} mW/cm² × ${p.cureSec} s = ${p.uvIntensity * p.cureSec} mJ/cm²). 당장은 수축이 작아 보여도 M3 열 사이클에서 접착부가 처짐`, 'UV 선량을 400 mJ/cm² 이상으로');
    }

    // M3
    if (m3.open) add('M3', 'ng', '도통 불량 (개방)', '패드 A–B 사이가 연결되지 않음 ← M1 접합률 부족', 'M1 접합 조건 수정', 'M1');
    else if (m3.short) add('M3', 'ng', '단락', '패드 A–C 사이가 붙음 ← M1 솔더 브리지', 'M1 하중·온도 낮추기', 'M1');
    else if (m3.r > SPEC.rMax) add('M3', 'ng', '접촉 저항 과다', `${f1(m3.r, 0)} mΩ > ${SPEC.rMax} mΩ ← M1 보이드 ${f1(m1.voidPct)} %·접합률 ${f1(m1.bondDeg * 100, 0)} %`, 'M1 하중·유지시간 증가', 'M1');
    if (!m3.skipped) {
      if (m3.maxDrop > SPEC.driftMax) {
        const src = m1.thermalFactor > 1.3 ? 'M1' : (m2.cureDeg < SPEC.cureMin || p.glueNl > 3 || p.asymPct > 30 ? 'M2' : 'M3');
        add('M3', 'ng', '열 드리프트 과다', `${p.tMax} ℃까지 올리는 동안 광파워가 최대 ${f1(m3.maxDrop, 2)} dB 감소 (기준 ${SPEC.driftMax} dB). PIC 실제 온도 상승 ${f1(m3.dT)} K` +
          (src === 'M1' ? ` ← M1 보이드로 열저항 ×${f1(m1.thermalFactor, 2)}` : src === 'M2' ? (m2.cureDeg < SPEC.cureMin ? ` ← M2 UV 경화도 ${f1(m2.cureDeg * 100, 0)} %로 접착부가 열에 처짐` : ` ← M2 접착제 ${p.glueNl} nL·비대칭 ${p.asymPct} %의 열팽창`) : ` (최고 온도 ${p.tMax} ℃가 높음)`),
          src === 'M1' ? 'M1 보이드 줄이기' : src === 'M2' ? (m2.cureDeg < SPEC.cureMin ? 'UV 선량 늘리기 (400 mJ/cm² 이상)' : '접착제 양을 줄이거나 대칭 도포') : '최고 온도를 낮추기', src);
      }
      if (m3.recovLoss > SPEC.recovMax) {
        const src = m2.cureDeg < SPEC.cureMin ? 'M2' : (m1.stress > 1.4 ? 'M1' : 'M3');
        const why = src === 'M2' ? `M2 UV 경화도 ${f1(m2.cureDeg * 100, 0)} %로 접착부가 덜 굳어 사이클마다 처짐`
                  : src === 'M1' ? `M1 고온 접합의 잔류응력(휨 ${f1(m1.warp)} µm)이 사이클마다 풀림` : `최고 온도 ${p.tMax} ℃·${p.cycles}회 사이클로 접착부 크리프 누적`;
        add('M3', 'ng', '비가역 손실 (회복 안 됨)', `25 ℃로 돌아와도 ${f1(m3.recovLoss, 2)} dB가 회복되지 않음 (기준 ${SPEC.recovMax} dB). 누적 이동 ${f1(m3.creepTotal, 2)} µm. 원인: ${why}`,
          src === 'M2' ? 'UV 선량 늘리기' : src === 'M1' ? 'M1 접합 온도 낮추기' : '최고 온도·사이클 수를 사양 안으로', src);
      }
    }
    const ng = F.filter(f => f.level === 'ng');
    return { findings: F, pass: ng.length === 0,
      rootCause: ng.length ? ng.map(f => f.from).sort((a, b) => a.localeCompare(b))[0] : null };
  }

  // ---------------------------------------------------------------- 전체 라인
  function runLine(userParams) {
    const nominal = Object.assign({}, DEFAULTS, userParams || {});
    const p = nominal.procNoise ? perturb(nominal) : nominal;   // 공정 산포: 실제로 걸린 조건
    const m1 = runM1(p);
    const m2 = runM2(p, m1);
    const m3 = runM3(p, m1, m2);
    const verdict = judge(p, m1, m2, m3);
    return { params: p, nominal, m1, m2, m3, verdict };
  }

  /** 한 변수를 바꿔 가며 N개 시편을 돌려 합격률과 주요 지표 변화를 본다 (민감도) */
  function sweep(userParams, key, values, nSeeds = 5) {
    return values.map(v => {
      const rs = [];
      for (let s = 0; s < nSeeds; s++) rs.push(runLine(Object.assign({}, userParams, { [key]: v, seed: 100 + s })));
      const mean = f => rs.reduce((a, r) => a + f(r), 0) / rs.length;
      return { v, passRate: mean(r => r.verdict.pass ? 1 : 0),
        il: mean(r => Number.isFinite(r.m2.il) ? r.m2.il : 10),
        finalErr: mean(r => r.m2.failed ? 10 : r.m2.finalErr),
        recov: mean(r => r.m3.skipped ? 0 : r.m3.recovLoss) };
    });
  }

  const PRESETS = {
    '기본 레시피 (양품)': {},
    'M1 저온 → 미접합·개방': { bondTemp: 130 },
    'M1 과하중·고온 → 브리지·밀림': { bondTemp: 250, bondForce: 40 },
    'M1 저하중·단시간 → 보이드 → M3 드리프트': { bondForce: 2, holdSec: 2, tMax: 85 },
    'M1 고온 장시간 → 휨 → M2 손실': { bondTemp: 300, holdSec: 30 },
    'M2 접착제 과다·비대칭 → 위치 KPI 초과': { glueNl: 6, asymPct: 50 },
    'M2 UV 부족 → M3 비가역 손실': { uvIntensity: 10, cureSec: 5, cycles: 10, tMax: 70 },
    'M3 고온 다사이클': { tMax: 85, cycles: 20 },
    '유기 기판 (CTE 16) → 휨 → M2 실패': { subCte: 16 },
    'GR-468식 열 사이클 (−40↔85 ℃ × 500회)': { tMax: 85, tMin: -40, cycles: 500 },
  };

  const api = { VARS, DEFAULTS, SPEC, PRESETS, SOLDER_TM, MAT, CAL, NOISE, runM1, runM2, runM3, judge, runLine, sweep, tiltLossDb, bimetalCurvPerK, warpPerK };
  global.SiPAX_LINE = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
