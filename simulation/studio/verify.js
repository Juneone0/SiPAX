/* =====================================================================
 * SiPAX 실습 스튜디오 · 06 검증·개선
 *  1 모델 근거표  2 해석해·설계값 대조(실시간 계산)  3 실측 CSV 보정(w0, 휨 배율)
 *  4 중간 → 기말 개선 비교(공정 산포 포함 N=100)  5 트러블슈팅 기록(숫자는 모델로 재계산)
 * ===================================================================== */
(function () {
  'use strict';
  const ST = window.STUDIO; if (!ST) return;
  const { L, M2, V, $, fmt } = ST;
  const S = L.SPEC;
  const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN;
  const sd = a => { const m = avg(a); return Math.sqrt(avg(a.map(x => (x - m) ** 2))); };

  // 시편 N개 통계
  function stats(params, N = 60, opt = {}) {
    const rs = [];
    let time = 0, retried = 0;
    for (let s = 1; s <= N; s++) {
      let r = L.runLine(Object.assign({}, L.DEFAULTS, params, { seed: s + (opt.seedOff || 0), procNoise: opt.noise !== false }));
      time += r.m2.timeSec || 0;
      if (opt.retry && r.m2.failed) { retried++; r = L.runLine(Object.assign({}, L.DEFAULTS, params, { seed: s + 1000, procNoise: opt.noise !== false })); time += r.m2.timeSec || 0; }
      rs.push(r);
    }
    const ok = rs.filter(r => !r.m2.failed), errs = ok.map(r => r.m2.finalErr), ils = ok.map(r => r.m2.il);
    const cpk = errs.length > 1 && sd(errs) > 0 ? (S.kpi - avg(errs)) / (3 * sd(errs)) : NaN;
    return { rs, N, yield: rs.filter(r => r.verdict.pass).length / N, err: avg(errs), errSd: sd(errs), il: avg(ils), cpk,
      recov: avg(rs.filter(r => !r.m3.skipped).map(r => Math.max(0, r.m3.recovLoss))), aligned: avg(ok.map(r => r.m2.alignedErr)),
      warp: avg(rs.map(r => r.m1.warp)), fail: N - ok.length, time: time / N, retried, cure: avg(ok.map(r => Math.hypot(r.m2.cureDy, r.m2.cureDz))) };
  }

  // ================================================================= 1. 모델 근거
  const LV = { law: ['ok', '물리 법칙'], lit: ['warn', '문헌 근사'], edu: ['ng', '교육용 가정'] };
  const BASIS = [
    ['M2 횡방향 결합', 'η = exp(−d²/w₀²), 한 면 손실 ≈ 4.343·(d/w₀)²', '두 모드가 같은 크기의 가우시안, w₀ = 5.2 µm', 'Marcuse, BSTJ 56 (1977) 가우시안 모드 겹침', 'law'],
    ['M2 간격(축방향) 손실', 'η = 1 / (1 + (λz / 2πw₀²)²)', '단면 반사·굴절률 정합 무시', '가우시안 빔 전파 (Kogelnik & Li 1966)', 'law'],
    ['M2 각도 손실', '손실 ≈ 4.343·(π n w₀ θ / λ)²', '작은 각, n = 1.45, λ = 1.55 µm', 'Marcuse 1977 기울기 결합식', 'law'],
    ['M1 휨 (바이메탈)', 'κ = 6Δα·ΔT(1+m)² / [h(3(1+m)² + (1+mn)(m²+1/(mn)))], δ = κL²/8', 'Si 다이 E 130 GPa·2.6 ppm/K·0.3 mm, 유리 인터포저 E 73 GPa·0.5 mm, 길이 10 mm, 접합층 무시', 'Timoshenko, JOSA 11 (1925) · Si·유리 물성은 제조사 대표값', 'lit'],
    ['M1 접합 (젖음)', '과열도 = T − 138 ℃, 접합률 = 1 − e^(−과열도·시간/τ), 평행도는 하중으로 보상', 'Sn58Bi 저온 솔더 융점 138 ℃, 반응 속도 상수는 가정값', 'Sn–Bi 상태도 (융점) · 속도 상수는 가정', 'edu'],
    ['M1 보이드 · 브리지 · 밀림', '하중·시간·과열도의 지수/선형 경향식', '경향만 맞춤 (높은 하중 → 브리지, 낮은 하중 → 보이드)', '중간 보고서 6장 위험 분석', 'edu'],
    ['M2 정렬 알고리즘', '스파이럴 → 넓은/미세 탐색 → 힐클라이밍 (m2_model.js)', '파워미터 잡음 0.02 dB, 스테이지 반복도 0.1 µm', '중간 보고서 5.2절 정렬 시퀀스', 'lit'],
    ['M2 UV 경화', '경화도 = 1 − e^(−선량/200 mJ·cm⁻²), 수축 = 도포량 × 3 %', '1차 반응, 수축은 Z(대칭)·Y(비대칭)로 분해', '광경화 접착제 데이터시트 경향 (대표값)', 'lit'],
    ['M3 열 사이클 크리프', '크리프(n) = 속도 × N₀(1 − e^(−n/N₀)), N₀ = 40, 속도 ∝ 온도 폭·덜 굳은 정도·잔류응력', '포화형 누적, 회복 손실은 결합식으로 환산', '가정값 · GR-468 시험 조건만 문헌', 'edu'],
    ['공정 산포', '온도 ±2 ℃, 하중 ±3 %, 접착제 ±8 %, UV ±5 % … (1σ 정규분포)', '변수끼리 독립', '장비 사양 범위의 교육용 값', 'edu'],
  ];
  $('#basis-tbl tbody').innerHTML = BASIS.map(r => `<tr><td>${r[0]}</td><td class="eq-cell">${r[1]}</td><td>${r[2]}</td><td>${r[3]}</td><td><span class="st ${LV[r[4]][0]}">${LV[r[4]][1]}</span></td></tr>`).join('');

  // ================================================================= 2. 대조 검증
  function renderChecks() {
    const rows = [];
    const judge = (rel, tol) => Math.abs(rel) <= tol ? '<span class="st ok">✓ 일치</span>' : Math.abs(rel) <= tol * 3 ? '<span class="st warn">△ 근접</span>' : '<span class="st ng">✕ 차이 큼</span>';
    // ① 1 µm → 0.16 dB
    const w0 = L.CAL.w0, ana = 4.343 * (1 / 5.2) ** 2;
    const mod = -10 * Math.log10(M2.facetEta(1, 0, Object.assign({}, M2.DEFAULTS, { w0, gap: 0 })));
    rows.push(['1 µm 횡방향 오차 → 한 면 손실', `${fmt(ana, 4)} dB`, '해석해 4.343·(1/5.2)² (보고서 그림 1)', `${fmt(mod, 4)} dB${w0 !== 5.2 ? ` (보정 w₀ ${fmt(w0, 2)} µm)` : ''}`, `${fmt(100 * (mod - ana) / ana, 1)} %`, judge((mod - ana) / ana, 0.01)]);
    // ② Timoshenko 특수해: 두 층이 같은 두께·탄성률 → κ = 3Δα/(2h)
    const t = 0.4, dA = 10, kSpec = 3 * dA * 1e-6 / (2 * 2 * t), kMod = L.bimetalCurvPerK(0, dA, 100, 100, t, t);
    rows.push(['바이메탈 곡률 (같은 두께·E 특수해)', `${(kSpec * 1e6).toFixed(3)} ×10⁻⁶ /mm·K`, 'Timoshenko 특수해 κ = 3Δα / (2h)', `${(kMod * 1e6).toFixed(3)} ×10⁻⁶ /mm·K`, `${fmt(100 * (kMod - kSpec) / kSpec, 2)} %`, judge((kMod - kSpec) / kSpec, 0.001)]);
    // ③ 설계 RSS 대비 몬테카를로
    const st = stats({}, 100, { noise: false });
    rows.push(['M2 최종 위치 오차 (기본 레시피)', '0.53 µm (RSS)', '중간 보고서 정렬 오차 예산 (M2 항목 RSS)', `평균 ${fmt(st.err)} µm · 95 %ile ${fmt(pct(st.rs.filter(r => !r.m2.failed).map(r => r.m2.finalErr), 0.95))} µm`, `${fmt(100 * (st.err - 0.53) / 0.53, 0)} %`, judge((st.err - 0.53) / 0.53, 0.15)]);
    // ④ 경화 수축
    rows.push(['UV 경화 수축 이동 (기본 레시피)', '≈ 0.2 µm', '보고서 5.2절 가정 (2 nL × 수축 3 %)', `${fmt(st.cure)} µm`, `${fmt(100 * (st.cure - 0.2) / 0.2, 0)} %`, judge((st.cure - 0.2) / 0.2, 0.1)]);
    // ⑤ 융점 아래 미접합
    const r130 = L.runLine(Object.assign({}, L.DEFAULTS, { bondTemp: 130 }));
    rows.push(['융점(138 ℃) 아래에서 접합', '접합 안 됨', 'Sn58Bi 상태도: 138 ℃ 아래는 고체', `130 ℃ → 접합률 ${fmt(r130.m1.bondDeg * 100, 0)} % ${r130.m1.open ? '(개방)' : ''}`, '-', r130.m1.bondDeg < 0.5 ? '<span class="st ok">✓ 일치</span>' : '<span class="st ng">✕</span>']);
    // ⑥ 휨: 유리 vs 유기 기판 경향
    const wG = L.warpPerK(3.46) * 155, wO = L.warpPerK(16) * 155;
    rows.push(['기판 CTE에 따른 휨 (ΔT 155 K)', '유기 기판이 수 배 큼', '문헌 경향: 유리 인터포저가 휨에 유리', `유리 ${fmt(wG, 1)} µm · 유기 ${fmt(wO, 1)} µm (×${fmt(wO / wG, 1)})`, '-', wO > 2 * wG ? '<span class="st ok">✓ 경향 일치</span>' : '<span class="st warn">△</span>']);
    $('#check-tbl tbody').innerHTML = rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
  }
  const pct = (a, q) => { if (!a.length) return NaN; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

  // ================================================================= 3. 실측 보정
  const DEMO = (() => {   // 가상 데이터: 실제 w0 = 4.7 µm, 휨 배율 1.3 이라고 가정하고 잡음을 섞어 만든 것
    let a = 99; const rnd = () => { a = (a * 16807) % 2147483647; return a / 2147483647 - 0.5; };
    const lines = ['kind,x,y', '# 가상 예시 데이터 (실측 아님): w0 4.7 µm, 휨 배율 1.3 가정'];
    for (let d = 0; d <= 4.01; d += 0.5) lines.push(`loss,${d.toFixed(1)},${(0.25 + 4.343 * (d / 4.7) ** 2 + rnd() * 0.08).toFixed(3)}`);
    for (let T = 150; T <= 280; T += 20) lines.push(`warp,${T},${(1.3 * L.warpPerK(3.46) / L.CAL.warpScale * (T - 25) * (1 + 10 / 60) + rnd() * 0.3).toFixed(2)}`);
    return lines.join('\n');
  })();
  let fit = null;
  function parse(txt) {
    const loss = [], warp = [];
    txt.split(/\r?\n/).forEach(line => {
      if (!line.trim() || line.trim().startsWith('#')) return;
      const c = line.split(/[,;\t]/).map(s => s.trim());
      const x = parseFloat(c[1]), y = parseFloat(c[2]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (/^loss/i.test(c[0])) loss.push([x, y]); else if (/^warp/i.test(c[0])) warp.push([x, y]);
    });
    return { loss, warp };
  }
  function linreg(pts) {
    const n = pts.length, mx = avg(pts.map(p => p[0])), my = avg(pts.map(p => p[1]));
    const sxy = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0), sxx = pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
    const b = sxx ? sxy / sxx : 0, a = my - b * mx;
    const ssr = pts.reduce((s, p) => s + (p[1] - a - b * p[0]) ** 2, 0), sst = pts.reduce((s, p) => s + (p[1] - my) ** 2, 0);
    return { a, b, r2: sst ? 1 - ssr / sst : 1, n };
  }
  const holdFactor = () => 1 + ST.state.holdSec / 60;
  const baseWarpPerK = () => L.warpPerK(ST.state.subCte) / L.CAL.warpScale;
  function doFit() {
    const d = parse($('#cal-text').value);
    fit = { d };
    if (d.loss.length >= 3) {   // 손실 = a + b·d²  →  w0 = √(4.343 / b)
      const r = linreg(d.loss.map(([x, y]) => [x * x, y]));
      fit.w0 = r.b > 0 ? Math.sqrt(4.343 / r.b) : NaN; fit.base = r.a; fit.r2w = r.r2;
    }
    if (d.warp.length >= 2) {   // 휨 = s · (기본 휨/K) · (T − 25) · 유지시간 계수, 원점 통과 회귀
      const xs = d.warp.map(([T]) => baseWarpPerK() * (T - 25) * holdFactor());
      const sxy = xs.reduce((s, x, i) => s + x * d.warp[i][1], 0), sxx = xs.reduce((s, x) => s + x * x, 0);
      fit.scale = sxx ? sxy / sxx : NaN;
      const my = avg(d.warp.map(p => p[1])), ssr = d.warp.reduce((s, p, i) => s + (p[1] - fit.scale * xs[i]) ** 2, 0), sst = d.warp.reduce((s, p) => s + (p[1] - my) ** 2, 0);
      fit.r2s = sst ? 1 - ssr / sst : 1;
    }
    renderCal();
  }
  function renderCal() {
    const d = fit ? fit.d : parse($('#cal-text').value);
    const tile = ST.tile;
    $('#cal-kpi').innerHTML = [
      tile('모드 반경 w₀', fit && Number.isFinite(fit.w0) ? fmt(fit.w0, 2) : '-', 'µm', `현재 모델 ${fmt(L.CAL.w0, 2)} µm${fit && fit.r2w !== undefined ? ` · R² ${fmt(fit.r2w, 3)}` : ''}`),
      tile('휨 배율', fit && Number.isFinite(fit.scale) ? fmt(fit.scale, 2) : '-', '×', `현재 모델 ×${fmt(L.CAL.warpScale, 2)}${fit && fit.r2s !== undefined ? ` · R² ${fmt(fit.r2s, 3)}` : ''}`),
      tile('데이터 점', String(d.loss.length + d.warp.length), '개', `손실 ${d.loss.length} · 휨 ${d.warp.length}`),
    ].join('');
    $('#cal-apply').disabled = !(fit && (Number.isFinite(fit.w0) || Number.isFinite(fit.scale)));
    const xs = []; for (let x = 0; x <= 5.001; x += 0.1) xs.push(x);
    const p = w => Object.assign({}, M2.DEFAULTS, { w0: w, gap: 0 });
    const ser = [{ name: `현재 모델 (w₀ ${fmt(L.CAL.w0, 2)} µm)`, color: 'var(--s1)', points: xs.map(x => [x, -10 * Math.log10(M2.facetEta(x, 0, p(L.CAL.w0)))]) }];
    if (fit && Number.isFinite(fit.w0)) ser.push({ name: `맞춘 모델 (w₀ ${fmt(fit.w0, 2)} µm, 기저 ${fmt(fit.base, 2)} dB)`, color: 'var(--s2)', dash: true, points: xs.map(x => [x, fit.base + 4.343 * (x / fit.w0) ** 2]) });
    if (d.loss.length) ser.push({ name: '데이터', color: 'var(--s4)', dotsOnly: true, r: 5, points: d.loss });
    V.line($('#c-cal-w0'), { height: 220, xLabel: '횡방향 오차 d (µm)', xName: 'd', yUnit: 'dB', xDomain: [0, 5], yDomain: [0, Math.max(3, ...d.loss.map(q => q[1])) * 1.1], series: ser });
    const Ts = []; for (let T = 140; T <= 300; T += 5) Ts.push(T);
    const wser = [{ name: `현재 모델 (×${fmt(L.CAL.warpScale, 2)})`, color: 'var(--s1)', points: Ts.map(T => [T, L.warpPerK(ST.state.subCte) * (T - 25) * holdFactor()]) }];
    if (fit && Number.isFinite(fit.scale)) wser.push({ name: `맞춘 모델 (×${fmt(fit.scale, 2)})`, color: 'var(--s2)', dash: true, points: Ts.map(T => [T, fit.scale * baseWarpPerK() * (T - 25) * holdFactor()]) });
    if (d.warp.length) wser.push({ name: '데이터', color: 'var(--s4)', dotsOnly: true, r: 5, points: d.warp });
    V.line($('#c-cal-warp'), { height: 220, xLabel: '접합 온도 (℃)', xName: '온도', yUnit: 'µm', xDomain: [140, 300], yDomain: [0, Math.max(6, ...d.warp.map(q => q[1]), ...wser[0].points.map(q => q[1])) * 1.1], series: wser,
      refs: [{ y: S.warpWarn, label: `주의 ${S.warpWarn} µm`, cls: 'warn' }] });
    $('#cal-note').innerHTML = /가상/.test($('#cal-text').value) ? '⚠ 지금 데이터는 <b>가상 예시</b>입니다 (실측 아님). 보정 흐름을 보여 주기 위한 값이며, 실제 장비 측정값으로 바꿔 넣어야 의미가 있습니다.'
      : '휨 회귀는 현재 레시피의 기판 CTE·유지 시간을 기준으로 배율만 맞춥니다.';
  }
  $('#cal-demo').addEventListener('click', () => { $('#cal-text').value = DEMO; fit = null; doFit(); });
  $('#cal-fit').addEventListener('click', doFit);
  $('#cal-text').addEventListener('input', () => { fit = null; renderCal(); });
  $('#cal-file').addEventListener('change', e => { const f = e.target.files[0]; if (!f) return; f.text().then(t => { $('#cal-text').value = t; fit = null; doFit(); }); });
  $('#cal-apply').addEventListener('click', () => {
    if (!fit) return;
    if (Number.isFinite(fit.w0)) L.CAL.w0 = +fit.w0.toFixed(3);
    if (Number.isFinite(fit.scale)) L.CAL.warpScale = +fit.scale.toFixed(3);
    afterCal('보정값을 적용했습니다. 05 조건 실험·분석과 03 트윈이 모두 이 값으로 다시 계산됩니다.');
  });
  $('#cal-reset').addEventListener('click', () => { L.CAL.w0 = 5.2; L.CAL.warpScale = 1; afterCal('모델을 기본값(w₀ 5.2 µm, 휨 ×1)으로 되돌렸습니다.'); });
  function afterCal(msg) {
    ST.invalidate(); ST.changed(null); renderCal(); renderChecks(); impDone = tsDone = false; renderImp(); renderTS();
    $('#cal-note').innerHTML = msg;
  }

  // ================================================================= 4. 중간 → 기말
  const MID = { fineStep: 1, precomp: false, glueNl: 2, asymPct: 10, uvIntensity: 50, cureSec: 10 };
  const FIN = { fineStep: 0.5, precomp: true, glueNl: 1.5, asymPct: 5, uvIntensity: 60, cureSec: 10 };
  const CHANGES = [
    ['미세 탐색 간격', '1 µm', '0.5 µm', 'T4: 최적점을 지나치는 양자화 오차 절반'],
    ['경화 수축 선보정', '없음', '예상 이동의 반대로 미리 이동', 'T1: 수축 0.2 µm를 상쇄'],
    ['접착제 도포량 · 비대칭', '2 nL · 10 %', '1.5 nL · 5 %', 'T1: 수축·열팽창 이동 감소'],
    ['UV 선량', '50 mW/cm² × 10 s = 500 mJ/cm²', '60 × 10 = 600 mJ/cm²', 'T2: 경화도 92 → 95 %, 크리프 감소'],
    ['정렬 실패 처리', '실패 시 NG', '스파이럴 범위 넓혀 1회 재시도', '②의 E500 복구 경로'],
  ];
  $('#imp-tbl tbody').innerHTML = CHANGES.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
  let impDone = false;
  function renderImp() {
    if (impDone) return; impDone = true;
    const a = stats(MID, 100), b = stats(FIN, 100, { retry: true });
    const rows = [
      ['수율', a.yield * 100, b.yield * 100, '%', 1, true],
      ['위치 오차 평균', a.err, b.err, 'µm', 3, false],
      ['위치 오차 Cpk', a.cpk, b.cpk, '', 2, true],
      ['광 결합 손실 평균', a.il, b.il, 'dB', 2, false],
      ['회복 안 되는 손실', a.recov, b.recov, 'dB', 3, false],
      ['M2 공정 시간 (시편당)', a.time, b.time, 's', 1, false],
    ];
    $('#imp-rows').innerHTML = rows.map(([n, x, y, u, d, up]) => {
      const mx = Math.max(Math.abs(x), Math.abs(y)) || 1, better = up ? y > x : y < x;
      const ch = Number.isFinite(x) && x !== 0 ? (y - x) / Math.abs(x) * 100 : NaN;
      return `<div class="imp"><div class="imp-n">${n}<span class="${better ? 'up' : 'down'}">${better ? '개선' : '악화'} ${Number.isFinite(ch) ? (ch > 0 ? '+' : '') + ch.toFixed(0) + ' %' : ''}</span></div>
        <div class="imp-b"><i style="width:${Math.max(2, 100 * Math.abs(x) / mx)}%;background:var(--s2)"></i><span>중간 ${fmt(x, d)} ${u}</span></div>
        <div class="imp-b"><i style="width:${Math.max(2, 100 * Math.abs(y) / mx)}%;background:var(--s1)"></i><span>기말 ${fmt(y, d)} ${u}</span></div></div>`;
    }).join('');
    $('#imp-note').innerHTML = `공정 산포 포함 시편 100개씩. 정렬 실패 재시도 ${b.retried}회. 미세 탐색 간격을 줄여 정확도를 얻은 대신 측정 횟수가 늘어 M2 시간이 ${fmt(b.time - a.time, 1)} s 바뀌었습니다 — 정밀도와 처리량의 맞바꿈입니다.`;
  }

  // ================================================================= 5. 트러블슈팅
  let tsDone = false;
  function renderTS() {
    if (tsDone) return; tsDone = true;
    const N = 50;
    const t1a = stats({ glueNl: 3, asymPct: 30 }, N), t1b = stats({ glueNl: 1.5, asymPct: 5, precomp: true }, N);
    const t2a = stats({ uvIntensity: 20, cureSec: 10, tMax: 60, cycles: 5 }, N), t2b = stats({ uvIntensity: 50, cureSec: 10, tMax: 60, cycles: 5 }, N);
    const t3a = stats({ subCte: 16 }, N), t3b = stats({ subCte: 3.46 }, N);
    const t4a = stats({ fineStep: 2 }, N), t4b = stats({ fineStep: 0.5 }, N);
    const C = [
      ['T1', '정렬 직후엔 좋은데 경화 후 위치 KPI 초과', '접착제 3 nL·좌우 비대칭 30 % → 수축이 한쪽으로 쏠려 FAU를 끌고 감', '도포량 1.5 nL·비대칭 5 % + 예상 이동만큼 선보정',
        `위치 오차 ${fmt(t1a.err)} → <b>${fmt(t1b.err)} µm</b>, 수율 ${fmt(t1a.yield * 100, 0)} → <b>${fmt(t1b.yield * 100, 0)} %</b>`, { glueNl: 1.5, asymPct: 5, precomp: true }],
      ['T2', '60 ℃ 열 사이클 후 광파워가 돌아오지 않음', 'UV 200 mJ/cm² → 경화도 63 %, 덜 굳은 접착부가 사이클마다 처짐 (근본 원인은 M3가 아니라 M2)', 'UV 선량 500 mJ/cm² 이상 (세기 50 mW/cm² × 10 s)',
        `회복 손실 ${fmt(t2a.recov, 2)} → <b>${fmt(t2b.recov, 2)} dB</b> (60 ℃ × 5회, 기준 ${S.recovMax} dB)`, { uvIntensity: 50, tMax: 60, cycles: 5 }],
      ['T3', '유기 기판으로 바꾸자 M2 정렬 실패·손실 증가', '기판 CTE 16 ppm/K ↔ Si 2.6 ppm/K → 접합 후 휨이 커져 PIC 단면 높이·기울기가 바뀜', 'CTE가 실리콘에 가까운 유리 인터포저(3.46 ppm/K)',
        `휨 ${fmt(t3a.warp, 1)} → <b>${fmt(t3b.warp, 1)} µm</b>, 수율 ${fmt(t3a.yield * 100, 0)} → <b>${fmt(t3b.yield * 100, 0)} %</b>`, { subCte: 3.46 }],
      ['T4', '정렬 위치가 시편마다 들쭉날쭉', '미세 탐색 간격 2 µm → 최적점 사이를 건너뛰어 양자화 오차', '간격 0.5 µm + 힐클라이밍 마무리 (대신 측정 횟수 증가)',
        `정렬 직후 오차 ${fmt(t4a.aligned)} → <b>${fmt(t4b.aligned)} µm</b>, 시간 ${fmt(t4a.time, 0)} → ${fmt(t4b.time, 0)} s`, { fineStep: 0.5 }],
      ['T5', '히터 승온 때 목표를 크게 넘김', '출력이 100 %에 붙어 있는 동안 적분이 계속 쌓임 (와인드업)', '조건부 적분: 포화 중 적분 정지',
        '오버슈트 6.5 → <b>0.5 %</b>, 정착 4.2 → <b>1.5 s</b> (04 제어 탭 PID 시뮬레이션)', null],
    ];
    $('#ts').innerHTML = C.map(([id, prob, cause, act, res, recipe], i) => `<div class="ts-card"><div class="ts-id">${id}</div>
      <dl><dt>문제</dt><dd>${prob}</dd><dt>원인</dt><dd>${cause}</dd><dt>조치</dt><dd>${act}</dd><dt>결과</dt><dd class="res">${res}</dd></dl>
      <button class="ghost" data-ts="${i}">${recipe ? '05 분석에서 재현 →' : '04 제어 탭에서 재현 →'}</button></div>`).join('');
    $('#ts').onclick = e => {
      const b = e.target.closest('[data-ts]'); if (!b) return;
      const rc = C[+b.dataset.ts][5];
      if (rc) { ST.setRecipe(rc); location.hash = 'lab=run'; } else location.hash = 'control';
    };
  }

  let checked = false;
  ST.onShow.verify = () => {
    if (!$('#cal-text').value) { $('#cal-text').value = DEMO; doFit(); }
    if (!checked) { checked = true; setTimeout(() => { renderChecks(); renderImp(); renderTS(); }, 30); }
  };
})();
