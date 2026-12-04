/* =====================================================================
 * SiPAX Module 2 디지털 트윈 · 물리 모델 + 정렬 알고리즘
 * ---------------------------------------------------------------------
 * 구조
 *   1) 광결합 모델      : 위치 오차 → 결합 효율 → 광파워(dBm)
 *   2) VirtualDevice    : '가상 장비'. 스테이지 이동, 파워미터 측정, 열 드리프트, 잡음
 *   3) ActiveAligner    : 정렬 알고리즘. 장비에는 move()/read()로만 명령한다.
 *                         → 나중에 RealDevice(실제 장비)로 바꿔 끼워도 알고리즘은 그대로
 *   4) runM2Process     : 비전 정렬 → 스파이럴 → 넓은 탐색 → 미세 탐색 → 힐클라이밍
 *                         → 접착제 도포 → UV 경화 → 그리퍼 해제 전체 공정
 *   5) runRepeatTest    : KPI 검증용 반복 실험 (보고서 표 4: 30회 반복 측정)
 *
 * 좌표 (3D 뷰어와 동일)
 *   X : 광 진행 방향 (FAU 끝면 ↔ PIC 단면 사이 간격, gap)
 *   Y : 수평 횡방향 오차,  Z : 수직 횡방향 오차   (단위 µm)
 *
 * 근거: 중간고사 설계 보고서 2.3절(광결합 식), 4.3절(능동 정렬), 4.4절(오차 예산), 5.2절(UV 경화 수축)
 * 모든 값은 '시뮬레이션 계산값'이며 실측 데이터가 아니다.
 * ===================================================================== */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------- 기본 파라미터
  const DEFAULTS = {
    // 광학
    w0: 5.2,            // 모드 반경 [µm] (1550 nm 단일모드 광섬유)
    lambda: 1.55,       // 파장 [µm]
    gap: 5,             // FAU–PIC 간격 X [µm]
    peakDbm: -4.2,      // 완전 정렬 시 루프백 광파워 [dBm] (광원 출력 – 도파로 손실 등)
    floorDbm: -60,      // 파워미터 측정 하한 [dBm]
    detectDbm: -40,     // 이 값보다 크면 '신호 검출'로 판단 [dBm]
    noisePct: 0.5,      // 파워미터 판독 잡음 [% of reading, 1σ]
    nAvg: 4,            // 한 위치에서 평균 내는 측정 횟수
    // 기구
    visionErr: 5,       // 비전 초기 정렬 후 남는 오차 범위 [±µm]
    stageSigma: 0.30,   // 스테이지 반복성 [µm, 1σ] (보고서 표 5)
    vibSigma: 0.10,     // 진동에 의한 위치 떨림 [µm, 1σ] (화강암 정반)
    driftRate: 0.02,    // 열 드리프트 속도 [µm/s] (인바 암, ±0.2 K)
    dwellMs: 50,        // 측정 1회당 대기·이동 시간 [ms]
    // 탐색 레시피
    spiralPitch: 4,     // 스파이럴 간격 [µm]
    spiralMax: 60,      // 스파이럴 최대 반경 [µm]
    wideRange: 40, wideStep: 5,   // 넓은 탐색 ±범위 / 간격 [µm]
    fineRange: 8, fineStep: 1,    // 미세 탐색 ±범위 / 간격 [µm]
    hillStart: 0.5, hillMin: 0.05, // 힐클라이밍 시작 / 종료 스텝 [µm]
    // UV 고정
    glueNl: 2,          // 접착제 도포량 [nL]
    shrinkPct: 3,       // 접착제 경화 수축률 [%]
    asymPct: 10,        // 좌우 도포 비대칭 [%]
    cureSec: 10,        // UV 경화 시간 [s]
    precomp: false,     // 경화 수축 선보정 사용 여부
    precompAcc: 70,     // 선보정 모델 정확도 [%]
    releaseSigma: 0.10, // 그리퍼 해제 시 탄성 복원 [µm, 1σ]
    kpi: 1.0,           // 정렬 KPI [±µm]
    seed: 1,
  };

  // ---------------------------------------------------------------- 난수 (같은 seed → 같은 결과)
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    const uni = () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const gauss = () => { let u = 0, v = 0; while (u === 0) u = uni(); while (v === 0) v = uni();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    return { uni, gauss };
  }

  // ---------------------------------------------------------------- 1) 광결합 모델
  /** 한 면(facet)의 결합 효율. 같은 크기 가우시안 모드 근사.
   *  횡오차 d: η = exp(-(d/w0)^2),  간격 z: η = 1 / (1 + (λz / 2πw0²)^2) */
  function facetEta(dy, dz, p) {
    const d2 = dy * dy + dz * dz;
    const lat = Math.exp(-d2 / (p.w0 * p.w0));
    const g = (p.lambda * p.gap) / (2 * Math.PI * p.w0 * p.w0);
    return lat / (1 + g * g);
  }
  /** 루프백 측정: 입력·출력 섬유가 한 FAU에 묶여 같이 움직이므로 두 면 모두 같은 오차 → η² */
  function loopbackDbm(dy, dz, p) {
    const eta = facetEta(dy, dz, p);
    return p.peakDbm + 2 * 10 * Math.log10(Math.max(eta, 1e-30));
  }
  /** 한 면 손실 [dB] ≈ 4.343·(d/w0)²  (보고서 그림 1) */
  function facetLossDb(d, p) { return -10 * Math.log10(facetEta(d, 0, p)); }
  const dbm2mw = d => Math.pow(10, d / 10);
  const mw2dbm = m => 10 * Math.log10(Math.max(m, 1e-12));

  // ---------------------------------------------------------------- 2) 가상 장비
  /** 실제 장비와 같은 명령(move, read, wait)만 받는다.
   *  내부에는 '진짜 위치'(실제로는 알 수 없는 값)가 있고, 알고리즘은 이를 직접 보지 못한다. */
  class VirtualDevice {
    constructor(p, r) {
      this.p = p; this.r = r;
      this.t = 0;                    // 경과 시간 [s]
      this.off = { y: 0, z: 0 };     // 장비 원점과 PIC 도파로 중심의 차이 (진짜 오차, 알고리즘에는 비공개)
      this.drift = { y: 0, z: 0 };   // 누적 열 드리프트
      this.dirY = r.uni() < 0.5 ? -1 : 1;
      this.cmd = { y: 0, z: 0 };     // 명령 위치
      this.err = { y: 0, z: 0 };     // 마지막 이동의 반복성 오차
      this.reads = 0;
    }
    /** 실제 FAU 위치와 도파로 중심의 차이 [µm] */
    truePos() {
      return { y: this.cmd.y + this.err.y - this.off.y + this.drift.y,
               z: this.cmd.z + this.err.z - this.off.z + this.drift.z };
    }
    wait(sec) {
      this.t += sec;
      this.drift.y += this.p.driftRate * sec * this.dirY;
      this.drift.z += this.p.driftRate * sec * 0.5;
    }
    move(y, z) {
      this.cmd = { y, z };
      this.err = { y: this.r.gauss() * this.p.stageSigma, z: this.r.gauss() * this.p.stageSigma };
    }
    shift(dy, dz) { this.off.y -= dy; this.off.z -= dz; }   // 경화 수축·해제 복원처럼 FAU 자체가 밀리는 경우
    read() {
      const p = this.p; let sum = 0;
      for (let i = 0; i < p.nAvg; i++) {
        const tp = this.truePos();
        const jy = this.r.gauss() * p.vibSigma, jz = this.r.gauss() * p.vibSigma;
        const mw = dbm2mw(loopbackDbm(tp.y + jy, tp.z + jz, p));
        sum += mw * (1 + this.r.gauss() * p.noisePct / 100) + dbm2mw(p.floorDbm) * Math.abs(this.r.gauss());
      }
      this.wait(p.dwellMs / 1000);
      this.reads++;
      return mw2dbm(sum / p.nAvg);
    }
  }

  // ---------------------------------------------------------------- 3) 정렬 알고리즘
  class ActiveAligner {
    constructor(dev, p, log) { this.dev = dev; this.p = p; this.log = log; this.best = { y: 0, z: 0, P: -Infinity }; }
    measure(y, z, phase) {
      this.dev.move(y, z);
      const P = this.dev.read();
      const tp = this.dev.truePos();
      this.log.push({ k: 'm', phase, cy: y, cz: z, ty: tp.y, tz: tp.z, P, t: this.dev.t });
      if (P > this.best.P) this.best = { y, z, P };
      return P;
    }
    /** ② 신호가 안 잡히면 아르키메데스 스파이럴로 신호 영역 찾기 */
    spiral(cy, cz) {
      const p = this.p;
      let P = this.measure(cy, cz, 'spiral');
      if (P > p.detectDbm) return true;
      // r = pitch·θ/2π. 각도 증가량을 반경에 반비례하게 잡아 측정점 간격을 약 pitch로 유지
      let th = 2 * Math.PI;
      while (true) {
        const r = p.spiralPitch * th / (2 * Math.PI);
        if (r > p.spiralMax) return false;
        P = this.measure(cy + r * Math.cos(th), cz + r * Math.sin(th), 'spiral');
        if (P > p.detectDbm) return true;
        th += p.spiralPitch / r;
      }
    }
    /** 한 축 방향 선 탐색: center±range를 step 간격으로 측정하고 최대점으로 이동 */
    lineScan(axis, range, step, phase) {
      const c = { y: this.best.y, z: this.best.z };
      let bestV = c[axis], bestP = -Infinity;
      for (let v = -range; v <= range + 1e-9; v += step) {
        const y = axis === 'y' ? c.y + v : c.y, z = axis === 'z' ? c.z + v : c.z;
        const P = this.measure(y, z, phase);
        if (P > bestP) { bestP = P; bestV = axis === 'y' ? y : z; }
      }
      this.best = axis === 'y' ? { y: bestV, z: c.z, P: bestP } : { y: c.y, z: bestV, P: bestP };
    }
    /** ③ 힐클라이밍: 4방향을 시험해 좋아지면 이동, 안 좋아지면 스텝을 절반으로 */
    hillClimb() {
      const p = this.p; let h = p.hillStart;
      let cur = { y: this.best.y, z: this.best.z, P: this.measure(this.best.y, this.best.z, 'hill') };
      let guard = 0;
      while (h >= p.hillMin && guard++ < 400) {
        let moved = false;
        for (const [dy, dz] of [[h, 0], [-h, 0], [0, h], [0, -h]]) {
          const P = this.measure(cur.y + dy, cur.z + dz, 'hill');
          if (P > cur.P + 0.002) { cur = { y: cur.y + dy, z: cur.z + dz, P }; moved = true; break; }
        }
        if (!moved) h /= 2;
      }
      this.best = cur;
      this.dev.move(cur.y, cur.z);   // 최종 위치로 이동 후 정지
      return cur;
    }
  }

  // ---------------------------------------------------------------- 4) 전체 공정
  function runM2Process(userParams) {
    const p = Object.assign({}, DEFAULTS, userParams || {});
    const r = rng(p.seed);
    const dev = new VirtualDevice(p, r);
    const log = [];
    const ev = (phase, extra) => { const tp = dev.truePos(); log.push(Object.assign({ k: 'e', phase, ty: tp.y, tz: tp.z, t: dev.t }, extra || {})); };

    // ① 비전 초기 정렬: ±visionErr 안에 남는 오차
    dev.off = { y: (r.uni() * 2 - 1) * p.visionErr, z: (r.uni() * 2 - 1) * p.visionErr };
    dev.move(0, 0); ev('vision');

    const al = new ActiveAligner(dev, p, log);
    const found = al.spiral(0, 0);
    if (!found) {
      ev('fail', { reason: '스파이럴 탐색 범위 안에서 신호를 찾지 못함' });
      return summarize(p, log, dev, { failed: true });
    }
    al.lineScan('y', p.wideRange, p.wideStep, 'wide');
    al.lineScan('z', p.wideRange, p.wideStep, 'wide');
    al.lineScan('y', p.fineRange, p.fineStep, 'fine');
    al.lineScan('z', p.fineRange, p.fineStep, 'fine');
    al.hillClimb();
    const aligned = dev.truePos();
    const P_aligned = dev.read();
    ev('aligned', { P: P_aligned });

    // ④ 접착제 도포 + UV 경화 수축
    //    대칭 수축은 FAU를 아래(-Z)로 당기고, 좌우 도포량 차이는 Y로 민다.
    const s = p.glueNl * p.shrinkPct / 100;          // 수축 부피 지표
    const cureDz = -3.3 * s;                          // 기본값(2 nL, 3%)에서 약 -0.2 µm
    const cureDy = 20 * s * (p.asymPct / 100);        // 기본값(비대칭 10%)에서 약 +0.12 µm
    if (p.precomp) {                                  // 선보정: 예상 이동만큼 반대로 미리 옮겨 둔다
      const a = p.precompAcc / 100;
      dev.move(al.best.y - cureDy * a, al.best.z - cureDz * a);
    }
    dev.wait(1.5); ev('dispense', { P: dev.read() });
    dev.shift(cureDy, cureDz);
    dev.wait(p.cureSec);
    const P_cured = dev.read();
    ev('cured', { P: P_cured, cureDy, cureDz });

    // ⑤ 그리퍼 해제: 탄성 복원으로 조금 더 밀림. 이후 스테이지는 FAU를 잡고 있지 않으므로 스테이지 오차는 고정
    const relDy = r.gauss() * p.releaseSigma, relDz = r.gauss() * p.releaseSigma;
    dev.shift(relDy, relDz);
    dev.wait(1);
    const P_released = dev.read();
    ev('released', { P: P_released });

    return summarize(p, log, dev, { aligned, P_aligned, P_cured, P_released, cureDy, cureDz, relDy, relDz });
  }

  function summarize(p, log, dev, o) {
    const fin = dev.truePos();
    const d = Math.hypot(fin.y, fin.z);
    const da = o.aligned ? Math.hypot(o.aligned.y, o.aligned.z) : NaN;
    return Object.assign({
      params: p, log,
      nMeas: log.filter(e => e.k === 'm').length,
      timeSec: dev.t,
      final: fin, finalErr: d, alignedErr: da,
      lossFacetDb: facetLossDb(d, p),
      pass: !o.failed && d <= p.kpi,
    }, o);
  }

  // ---------------------------------------------------------------- 5) 반복 검증
  function runRepeatTest(userParams, n) {
    const runs = [];
    const base = (userParams && userParams.seed) || 1;
    for (let i = 0; i < (n || 30); i++) {
      const res = runM2Process(Object.assign({}, userParams, { seed: base * 1000 + i + 1 }));
      runs.push({ alignedErr: res.alignedErr, finalErr: res.finalErr, nMeas: res.nMeas, timeSec: res.timeSec,
        dCure: res.P_aligned - res.P_cured, dRel: res.P_cured - res.P_released, pass: res.pass, failed: !!res.failed });
    }
    const ok = runs.filter(r => !r.failed);
    const mean = a => a.reduce((s, v) => s + v, 0) / Math.max(a.length, 1);
    const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) * (v - m)))); };
    const fe = ok.map(r => r.finalErr);
    return {
      runs, n: runs.length, failed: runs.length - ok.length,
      passRate: runs.filter(r => r.pass).length / runs.length,
      finalMean: mean(fe), finalSd: sd(fe), finalMax: Math.max(...fe),
      alignedMean: mean(ok.map(r => r.alignedErr)),
      nMeasMean: mean(ok.map(r => r.nMeas)), timeMean: mean(ok.map(r => r.timeSec)),
      dCureMean: mean(ok.map(r => r.dCure)), dRelMean: mean(ok.map(r => r.dRel)),
    };
  }

  const PHASE_NAMES = {
    vision: '① 비전 초기 정렬', spiral: '② 스파이럴 탐색', wide: '③ 넓은 탐색', fine: '④ 미세 탐색', hill: '⑤ 힐클라이밍',
    aligned: '정렬 완료', dispense: '⑥ 접착제 도포', cured: '⑦ UV 경화', released: '⑧ 그리퍼 해제', fail: '탐색 실패',
  };

  global.SiPAX_M2 = { DEFAULTS, PHASE_NAMES, facetEta, loopbackDbm, facetLossDb, VirtualDevice, ActiveAligner, runM2Process, runRepeatTest };
  if (typeof module !== 'undefined') module.exports = global.SiPAX_M2;
})(typeof window !== 'undefined' ? window : globalThis);
