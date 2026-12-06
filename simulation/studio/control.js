/* =====================================================================
 * SiPAX 실습 스튜디오 · 04 제어·인터록
 *  - PID 계단 응답: 측정값 미분 + 조건부 적분(anti-windup) + 출력 제한 (control/sipax/pid.py 와 같은 구조)
 *    플랜트 = 1차 지연 + 데드타임 (교육용 추정값, 실측 아님)
 *  - 상태 기계 + 고장 주입: 에러 코드는 control/sipax/errors.py 체계(E100…E700)를 따른다
 * ===================================================================== */
(function () {
  'use strict';
  const ST = window.STUDIO; if (!ST) return;
  const { $, $$, V, fmt, tile } = ST;

  // ================================================================= 1. PID
  const LOOPS = {
    force: {
      name: '본딩 하중', unit: 'N', T: 1.2, K: 1, tau: 0.04, delay: 0.01, umax: 50, amb: 0, band: 0.5, settleKpi: 0.2,
      sp: [1, 50, 1, 10], kp: [0, 0.1, 0.002], ki: [0, 3, 0.05], kd: [0, 0.002, 0.0001],
      dist: { t: 0.7, f: -0.2, label: '외란: 솔더가 녹는 순간 하중 20 % 급감 (0.7 s)' },
      presets: [['기본 튜닝 (Kp 0.01 · Ki 0.3)', 0.01, 0.3, 0, true], ['Kp 과다 → 진동', 0.08, 0.3, 0, true], ['적분 없음 → 정상상태 오차', 0.01, 0, 0, true]],
    },
    heater: {
      name: '히터 온도', unit: '℃', T: 10, K: 1.2, tau: 1.2, delay: 0.15, umax: 350, amb: 25, band: 2, settleKpi: 3, alarm: 420,
      sp: [50, 400, 5, 180], kp: [0, 0.06, 0.001], ki: [0, 0.03, 0.0005], kd: [0, 0.01, 0.0005],
      dist: { t: 6, f: -0.1, label: '외란: 차가운 다이에 닿아 열 손실 10 % 증가 (6 s)' },
      presets: [['기본 튜닝 (Kp 0.012 · Ki 0.008 · Kd 0.002)', 0.012, 0.008, 0.002, true], ['와인드업 방지 끔 → 큰 오버슈트', 0.012, 0.008, 0.002, false], ['Kp 과다 → 진동', 0.04, 0.005, 0.002, true], ['적분 없음 → 정상상태 오차', 0.012, 0, 0.002, true]],
    },
  };
  let loop = 'force';
  const g = {};

  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function simulate(P, o) {
    const dt = P.T / 600, nd = Math.round(P.delay / dt), rnd = mulberry(11), gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
    let y = P.amb, i = 0, prev = null; const buf = [], out = [];
    const t0 = 0.1 * P.T;
    for (let k = 0; k * dt <= P.T + 1e-9; k++) {
      const t = k * dt, sp = t < t0 ? P.amb : o.sp;
      const meas = y + (o.noise > 0 ? gauss() * o.noise / 100 * (o.sp - P.amb) : 0);
      const e = sp - meas, d = prev === null ? 0 : -(meas - prev) / dt; prev = meas;
      const uu = o.kp * e + i + o.kd * d, u = Math.min(Math.max(uu, 0), 1);
      if (!o.aw || u === uu || (uu > 1 && e < 0) || (uu < 0 && e > 0)) i += o.ki * e * dt;
      buf.push(u); const ud = buf.length > nd ? buf[buf.length - 1 - nd] : 0;
      let gain = P.K * P.umax * ud; if (o.dist && t >= P.dist.t) gain *= 1 + P.dist.f;
      y += (P.amb + gain - y) * dt / P.tau;
      out.push({ t, y, u, sp, meas });
    }
    return out;
  }
  function metrics(P, o, r) {
    const t0 = 0.1 * P.T, tEnd = o.dist ? P.dist.t : P.T, span = o.sp - P.amb;
    const seg = r.filter(p => p.t >= t0 && p.t < tEnd);
    const mx = Math.max(...seg.map(p => p.y));
    const os = Math.max(0, (mx - o.sp) / span * 100);
    const t10 = seg.find(p => p.y >= P.amb + 0.1 * span), t90 = seg.find(p => p.y >= P.amb + 0.9 * span);
    const rise = t10 && t90 ? t90.t - t10.t : NaN;
    let settle = NaN;
    for (let k = seg.length - 1; k >= 0; k--) { if (Math.abs(seg[k].y - o.sp) > P.band) { settle = k === seg.length - 1 ? NaN : seg[k + 1].t - t0; break; } if (k === 0) settle = 0; }
    const tail = seg.slice(-Math.max(5, Math.round(seg.length * 0.1)));
    const sse = Math.abs(o.sp - tail.reduce((s, p) => s + p.y, 0) / tail.length);
    const dt = r[1].t - r[0].t, iae = r.filter(p => p.t >= t0).reduce((s, p) => s + Math.abs(p.sp - p.y) * dt, 0);
    const peak = Math.max(...r.map(p => p.y));
    let dip = 0; if (o.dist) { const after = r.filter(p => p.t >= P.dist.t); dip = Math.max(...after.map(p => o.sp - p.y)); }
    return { os, rise, settle, sse, iae, peak, dip };
  }
  function setRange(id, [min, max, step], val) { const el = $(id); el.min = min; el.max = max; el.step = step; el.value = val; }
  function loadLoop(k, presetIdx = 0) {
    loop = k; const P = LOOPS[k];
    $$('#pid-loop [data-loop]').forEach(b => b.setAttribute('aria-pressed', b.dataset.loop === k));
    $('#pid-preset').innerHTML = P.presets.map((p, i) => `<option value="${i}">${p[0]}</option>`).join('') + '<option value="-1">(직접 조정)</option>';
    setRange('#pid-sp', P.sp, P.sp[3]);
    $('#pid-dist-t').textContent = P.dist.label;
    applyPreset(presetIdx);
  }
  function applyPreset(i) {
    const P = LOOPS[loop], pr = P.presets[i]; if (!pr) return;
    setRange('#pid-kp', P.kp, pr[1]); setRange('#pid-ki', P.ki, pr[2]); setRange('#pid-kd', P.kd, pr[3]);
    $('#pid-aw').checked = pr[4]; $('#pid-preset').value = String(i);
    runPID();
  }
  function runPID() {
    const P = LOOPS[loop];
    const o = { kp: +$('#pid-kp').value, ki: +$('#pid-ki').value, kd: +$('#pid-kd').value, sp: +$('#pid-sp').value, noise: +$('#pid-noise').value, aw: $('#pid-aw').checked, dist: $('#pid-dist').checked };
    $('#pid-kp-v').textContent = o.kp.toFixed(3); $('#pid-ki-v').textContent = o.ki.toFixed(loop === 'force' ? 2 : 4); $('#pid-kd-v').textContent = o.kd.toFixed(4);
    $('#pid-sp-v').textContent = `${o.sp} ${P.unit}`; $('#pid-noise-v').textContent = `σ ${o.noise.toFixed(1)} %`;
    const r = simulate(P, o), m = metrics(P, o, r);
    const lv = (v, ok, warn) => !Number.isFinite(v) ? 'ng' : v <= ok ? 'ok' : v <= warn ? 'warn' : 'ng';
    const sUnit = 's';
    $('#pid-kpi').innerHTML = [
      tile('오버슈트', fmt(m.os, 1), '%', '목표 ≤ 5 %', lv(m.os, 5, 15)),
      tile('상승 시간 (10→90 %)', Number.isFinite(m.rise) ? fmt(m.rise, loop === 'force' ? 3 : 2) : '도달 못함', Number.isFinite(m.rise) ? sUnit : '', '빠를수록 좋음'),
      tile(`정착 시간 (±${P.band} ${P.unit})`, Number.isFinite(m.settle) ? fmt(m.settle, loop === 'force' ? 3 : 2) : '정착 안 됨', Number.isFinite(m.settle) ? sUnit : '', `목표 ≤ ${P.settleKpi} s`, lv(m.settle, P.settleKpi, P.settleKpi * 2)),
      tile('정상상태 오차', fmt(m.sse, 2), P.unit, `KPI ±${P.band} ${P.unit}`, lv(m.sse, P.band, P.band * 3)),
      tile('IAE (오차 넓이)', fmt(m.iae, loop === 'force' ? 3 : 1), `${P.unit}·s`, '작을수록 좋음'),
      o.dist ? tile('외란 때 최대 처짐', fmt(m.dip, 2), P.unit, `회복 후 다시 ±${P.band} ${P.unit} 안으로`, lv(m.dip, P.band * 2, P.band * 6)) : '',
    ].join('');
    const yMax = Math.max(o.sp * 1.3, m.peak * 1.05, P.amb + 1);
    const refs = [{ y: o.sp + P.band, label: `+${P.band} ${P.unit}`, cls: 'acc' }, { y: o.sp - P.band, label: `−${P.band}`, cls: 'acc' }];
    if (P.alarm && yMax > P.alarm * 0.9) refs.push({ y: P.alarm, label: `E700 과열 차단 ${P.alarm} ℃`, cls: 'crit' });
    if (o.dist) refs.push({ x: P.dist.t, label: '외란', cls: 'warn' });
    const step = Math.max(1, Math.floor(r.length / 300));
    const pts = r.filter((_, i) => i % step === 0);
    $('#pid-pv-t').textContent = `${P.name} 계단 응답`; $('#pid-pv-u').textContent = `${P.unit} · 시간 (s)`;
    const ser = [{ name: '설정값', color: 'var(--ink2)', points: pts.map(p => [p.t, p.sp]), dash: true },
      { name: '실제값 (PV)', color: 'var(--s1)', points: pts.map(p => [p.t, p.y]) }];
    if (o.noise > 0) ser.splice(1, 0, { name: '센서 측정값', color: 'var(--s4)', points: pts.map(p => [p.t, p.meas]), dotsOnly: true, r: 1.6 });
    V.line($('#c-pid-pv'), { height: 240, xLabel: '시간 (s)', xName: '시간', yUnit: P.unit, xDomain: [0, P.T], yDomain: [Math.min(P.amb, 0), yMax], series: ser, refs });
    V.line($('#c-pid-u'), { height: 240, xLabel: '시간 (s)', xName: '시간', yUnit: '%', xDomain: [0, P.T], yDomain: [0, 105],
      series: [{ name: `출력 (${loop === 'force' ? '액추에이터' : '히터 전력'})`, color: 'var(--s2)', points: pts.map(p => [p.t, p.u * 100]) }],
      refs: [{ y: 100, label: `포화 (${P.umax} ${loop === 'force' ? 'N' : 'W'})`, cls: 'warn' }] });
    let ins;
    if (P.alarm && m.peak > P.alarm) ins = `⛔ 최고 ${fmt(m.peak, 0)} ℃로 과열 차단선(${P.alarm} ℃)을 넘었습니다. 실제 장비라면 <b>E700 과열</b>로 히터 전원이 끊깁니다. 오버슈트를 줄이세요.`;
    else if (o.ki === 0) ins = `적분(Ki)이 0이면 비례 제어만 남아, 출력을 내려면 오차가 있어야 합니다 → <b>정상상태 오차 ${fmt(m.sse, 2)} ${P.unit}</b>. 적분이 오차를 0으로 끌고 갑니다.`;
    else if (m.os > 15 && !o.aw) ins = `출력이 100 %에 붙어 있는 동안에도 적분이 계속 쌓여(와인드업) 목표를 지나친 뒤에야 풀립니다 → 오버슈트 ${fmt(m.os, 1)} %. <b>조건부 적분</b>을 켜면 포화 중에는 적분을 멈춥니다.`;
    else if (m.os > 15 || !Number.isFinite(m.settle)) ins = `게인이 너무 커서 데드타임(${P.delay * 1000} ms) 동안 출력을 과하게 냅니다 → 진동. Kp를 줄이거나 Kd로 감쇠를 주세요.`;
    else ins = `오버슈트 ${fmt(m.os, 1)} %, 정착 ${fmt(m.settle, 2)} s로 목표 안입니다.${o.dist ? ` 외란 때 ${fmt(m.dip, 2)} ${P.unit} 처졌다가 적분이 다시 끌어올립니다.` : ''}`;
    $('#pid-ins').innerHTML = ins + ` <span class="note">플랜트: 이득 ${P.K}${loop === 'force' ? '' : ' K/W'}, 시상수 ${P.tau} s, 데드타임 ${P.delay * 1000} ms (교육용 추정값).</span>`;
  }
  $$('#pid-loop [data-loop]').forEach(b => b.addEventListener('click', () => loadLoop(b.dataset.loop)));
  $('#pid-preset').addEventListener('change', e => { if (+e.target.value >= 0) applyPreset(+e.target.value); });
  ['#pid-kp', '#pid-ki', '#pid-kd'].forEach(s => $(s).addEventListener('input', () => { $('#pid-preset').value = '-1'; runPID(); }));
  ['#pid-sp', '#pid-noise'].forEach(s => $(s).addEventListener('input', runPID));
  ['#pid-aw', '#pid-dist'].forEach(s => $(s).addEventListener('change', () => { $('#pid-preset').value = '-1'; runPID(); }));
  g.pidLoaded = false;

  // ================================================================= 2. 상태 기계 + 고장 주입
  const NODES = {
    IDLE: [70, 60, '대기'], HOME: [198, 60, '원점 복귀'], LOAD: [326, 60, '캐리어 투입'], M1_BOND: [454, 60, 'M1 접합'],
    M2_ALIGN: [582, 60, 'M2 정렬'], M2_CURE: [710, 60, 'M2 UV 경화'], M3_TEST: [838, 60, 'M3 검사'],
    RETRY: [582, 175, '재탐색'], DONE: [838, 175, '배출'], ALARM: [454, 285, '알람'], SAFE_STOP: [198, 285, '안전 정지'],
  };
  const SEQ = [['HOME', 8, '전 축 원점 복귀 · 인터록 입력 확인'], ['LOAD', 8, '패스박스 외측 문 잠금 → 내측 셔터 열고 캐리어 투입'], ['M1_BOND', 16, '하중 PID 10 ms · 히터 PID · 180 ℃ 유지'],
    ['M2_ALIGN', 18, '비전 → 스파이럴 → 넓은/미세 탐색 → 힐클라이밍'], ['M2_CURE', 12, 'UV 덮개 닫힘 확인 후 365 nm 조사'], ['M3_TEST', 16, '도통·단락 프로브 → 온도 단계 광파워'], ['DONE', 6, '캐리어 배출 · 결과 기록']];
  const EDGES = [['IDLE', 'HOME'], ['HOME', 'LOAD'], ['LOAD', 'M1_BOND'], ['M1_BOND', 'M2_ALIGN'], ['M2_ALIGN', 'M2_CURE'], ['M2_CURE', 'M3_TEST'], ['M3_TEST', 'DONE'], ['M2_ALIGN', 'RETRY'], ['ALARM', 'SAFE_STOP'], ['SAFE_STOP', 'HOME']];
  const FAULTS = [
    { id: 'uv', code: 'E100', t: 'UV 덮개 열림' }, { id: 'door', code: 'E100', t: '패스박스 문·셔터 동시 열림' },
    { id: 'cell', code: 'E400', t: '로드셀 이상값 3회 연속' }, { id: 'sig', code: 'E500', t: '광 신호 없음' },
    { id: 'heat', code: 'E700', t: '히터 과열 / 열전대 단선' }, { id: 'comm', code: 'E300', t: '모션 컨트롤러 통신 끊김' },
    { id: 'estop', code: 'E101', t: '비상정지 버튼' },
  ];
  const fsm = { cur: 'IDLE', idx: -1, remain: 0, timer: null, alarm: null, resumeTo: null, sigFails: 0, ng: false, flash: new Set() };
  function drawFSM() {
    const W = 104, H = 40;
    const edge = (a, b, dash) => {
      const [x1, y1] = NODES[a], [x2, y2] = NODES[b];
      let sx = x1, sy = y1, ex = x2, ey = y2;
      if (y1 === y2) { sx += W / 2 * Math.sign(x2 - x1); ex -= W / 2 * Math.sign(x2 - x1); } else { sy += H / 2 * Math.sign(y2 - y1); ey -= H / 2 * Math.sign(y2 - y1); if (x1 !== x2) { sx = x1; ex = x2; } }
      return `<line x1="${sx}" y1="${sy}" x2="${ex}" y2="${ey}" stroke="${dash ? '#dc3c3d' : '#4a6178'}" stroke-width="1.6" ${dash ? 'stroke-dasharray="5 4"' : ''} marker-end="url(#ar${dash ? 'r' : ''})"/>`;
    };
    let s = `<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#4a6178"/></marker>
      <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#dc3c3d"/></marker></defs>`;
    EDGES.forEach(([a, b]) => { s += edge(a, b); });
    s += `<path d="M582 155 L582 82" stroke="#4a6178" stroke-width="1.6" marker-end="url(#ar)"/>`.replace('M582 155 L582 82', 'M598 155 L598 82');
    s += `<path d="M838 195 C 838 330, 70 330, 70 82" fill="none" stroke="#4a6178" stroke-width="1.4" stroke-dasharray="2 4" marker-end="url(#ar)"/><text x="640" y="322" fill="#93a4b5" font-size="12" text-anchor="middle">다음 시편 → 대기</text>`;
    s += `<path d="M454 82 L454 263" stroke="#dc3c3d" stroke-width="1.6" stroke-dasharray="5 4" marker-end="url(#arr)"/><text x="462" y="180" fill="#ff8384" font-size="12">어느 상태든 고장 → 알람</text>`;
    s += `<text x="522" y="300" fill="#93a4b5" font-size="12">복구 가능: RESET → 멈춘 단계부터 재개</text>`;
    Object.entries(NODES).forEach(([k, [x, y, ko]]) => {
      const on = fsm.cur === k, isA = k === 'ALARM' || k === 'SAFE_STOP';
      const col = on ? (isA ? '#dc3c3d' : k === 'DONE' && fsm.ng ? '#fbb315' : '#2fd3c0') : '#2d3f53';
      s += `<g><rect x="${x - W / 2}" y="${y - H / 2}" width="${W}" height="${H}" rx="9" fill="${on ? (isA ? 'rgba(220,60,61,.2)' : 'rgba(47,211,192,.16)') : '#121b26'}" stroke="${col}" stroke-width="${on ? 2.5 : 1.2}"/>
        <text x="${x}" y="${y - 3}" fill="${on ? '#f2f6f9' : '#b8c6d3'}" font-size="12" font-weight="700" text-anchor="middle">${k}</text>
        <text x="${x}" y="${y + 13}" fill="${on ? '#d7e2ea' : '#93a4b5'}" font-size="11.5" text-anchor="middle">${ko}</text></g>`;
    });
    $('#fsm-svg').innerHTML = s;
    $('#fsm-state').textContent = `상태: ${fsm.cur}${fsm.alarm ? ` · ${fsm.alarm.code}` : ''}`;
    $('#fsm-run').disabled = fsm.timer !== null || !!fsm.alarm;
  }
  const flog = (html, cls) => { const el = $('#fsm-log'), d = document.createElement('div'); if (cls) d.className = cls; d.innerHTML = html; el.appendChild(d); el.scrollTop = el.scrollHeight; };
  function go(state) { fsm.cur = state; drawFSM(); }
  function startCycle() {
    if (fsm.timer || fsm.alarm) return;
    $('#fsm-log').innerHTML = ''; fsm.sigFails = 0; fsm.ng = false;
    fsm.idx = -1; next(); fsm.timer = setInterval(tickFSM, 100); drawFSM();
  }
  function next() {
    fsm.idx++;
    if (fsm.idx >= SEQ.length) { stopTimer(); flog(fsm.ng ? '■ 사이클 종료 · 시편 NG로 배출' : '■ 사이클 종료 · 양품 배출', fsm.ng ? 'warn' : ''); setTimeout(() => { if (!fsm.timer && !fsm.alarm) go('IDLE'); }, 900); return; }
    const [st, dur, what] = SEQ[fsm.idx]; fsm.remain = dur; go(st); flog(`→ <b>${st}</b> · ${what}`);
  }
  function tickFSM() { if (fsm.alarm) return; if (--fsm.remain <= 0) next(); }
  function stopTimer() { clearInterval(fsm.timer); fsm.timer = null; }
  function raise(code, title, action, recover, mode) {
    fsm.alarm = { code, title, mode }; fsm.resumeTo = fsm.cur; stopTimer(); go('ALARM');
    if (mode === 'safe') setTimeout(() => { if (fsm.alarm) { go('SAFE_STOP'); flog('→ <b>SAFE_STOP</b> · 전 축 서보 OFF · 히터 차단 · 60 ℃ 이하로 냉각 대기', 'ng'); } }, 700);
    const box = $('#alarm'); box.hidden = false;
    box.innerHTML = `<div class="al-h">⛔ ${code} · ${title}</div><div><b>즉시 동작</b> ${action}</div><div><b>복구</b> ${recover}</div>`;
    flog(`⛔ <b>${code}</b> ${title} — ${action}`, 'ng');
  }
  function reset() {
    if (!fsm.alarm) { if (!fsm.timer) { go('IDLE'); flog('RESET · 알람 없음'); } return; }
    const a = fsm.alarm; fsm.alarm = null; $('#alarm').hidden = true;
    if (a.mode === 'resume') {
      flog(`RESET · ${a.code} 해제 확인 → <b>${fsm.resumeTo}</b>부터 재개`);
      go(fsm.resumeTo); fsm.timer = setInterval(tickFSM, 100);
    } else {
      fsm.ng = true; flog(`RESET · ${a.code} 해제 → <b>HOME</b> 원점 복귀 후 시편은 NG 처리`, 'warn');
      fsm.idx = 0; fsm.remain = SEQ[0][1]; go('HOME'); fsm.timer = setInterval(tickFSM, 100);
    }
    drawFSM();
  }
  function inject(id) {
    const running = fsm.timer !== null, c = fsm.cur;
    const f = FAULTS.find(x => x.id === id);
    $$('#faults button').forEach(b => { if (b.dataset.f === id) { b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 600); } });
    if (fsm.alarm) { flog(`(${f.code} 무시 · 이미 알람 상태)`); return; }
    if (!running && id !== 'estop' && id !== 'heat') { flog(`${f.code} ${f.t}: 장비가 멈춰 있어 기록만 남깁니다. 사이클 중에 넣어 보세요.`, 'warn'); return; }
    switch (id) {
      case 'uv':
        if (c === 'M2_CURE') raise('E100', 'UV 덮개 열림 (Interlock)', 'UV 셔터 즉시 닫힘 · 조사 중단 · 남은 경화 시간 보존', '덮개를 닫고 RESET → 남은 시간만큼 이어서 경화', 'resume');
        else flog(`△ E100 UV 덮개 열림 감지 — 지금은 UV 조사 중이 아니라 경고만. UV 단계 진입 전 덮개 닫힘을 다시 확인합니다.`, 'warn');
        break;
      case 'door': raise('E100', '패스박스 외측 문·내측 셔터 동시 열림', '이송 축 정지 · 셔터 구동 금지 (클린 구역 오염 방지)', '문을 닫고 RESET → 멈춘 단계부터 재개', 'resume'); break;
      case 'cell':
        if (c === 'M1_BOND') raise('E400', '로드셀 이상값 3회 연속 (SensorFault)', '가압 중단 · 본딩 헤드 상승 · 히터 대기 온도로', 'RESET → 원점 복귀, 시편 NG (가압 이력을 믿을 수 없음)', 'home');
        else flog('△ E400 로드셀 이상값 — 가압 중이 아니라 기록만 남기고 다음 접합 전 영점 재조정을 요구합니다.', 'warn');
        break;
      case 'sig':
        if (c !== 'M2_ALIGN') { flog('△ E500 광 신호 없음 — 정렬 단계가 아니라 무시합니다.', 'warn'); break; }
        fsm.sigFails++; stopTimer(); go('RETRY');
        if (fsm.sigFails === 1) {
          flog('⚠ <b>E500</b> 광 신호 없음 → <b>RETRY</b>: 스파이럴 범위 ×1.5 재탐색 (1/2)', 'warn');
          setTimeout(() => { flog('   재탐색 1회차: 신호 −38 dBm 확보 → 정렬 계속'); go('M2_ALIGN'); fsm.timer = setInterval(tickFSM, 100); }, 1300);
        } else {
          flog('⚠ <b>E500</b> 다시 신호 없음 → 스파이럴 ×1.5 (1/2) … 실패', 'warn');
          setTimeout(() => flog('   스파이럴 ×2.25 (2/2) … 실패 → 재시도 한도 초과', 'warn'), 700);
          setTimeout(() => { fsm.ng = true; flog('   시편 NG · 경화·검사 건너뛰고 배출 (FAU 위치·광원 점검 필요)', 'ng'); fsm.idx = SEQ.length - 2; next(); fsm.timer = setInterval(tickFSM, 100); }, 1500);
        }
        break;
      case 'heat': raise('E700', '히터 과열 / 열전대 단선 (OverTemp)', '하드웨어 온도 스위치가 히터 전원 차단 (소프트웨어와 별개)', '냉각 후 열전대 점검 → RESET → 원점 복귀, 시편 NG', 'safe'); break;
      case 'comm': {
        flog('⚠ <b>E300</b> 통신 응답 없음 → 축 정지 상태로 재연결 1/3 … 실패', 'warn'); stopTimer();
        setTimeout(() => flog('   재연결 2/3 … 실패', 'warn'), 500);
        setTimeout(() => { flog('   재연결 3/3 … 성공 → 위치 재확인 후 재개'); fsm.timer = setInterval(tickFSM, 100); drawFSM(); }, 1000);
        break;
      }
      case 'estop': raise('E101', '비상정지 (EStop)', '모든 구동부 전원 차단 · 히터·UV OFF · 브레이크 체결', '원인 제거 → 버튼 해제 → RESET → 원점 복귀, 진행 중 시편 NG', 'safe'); break;
    }
    drawFSM();
  }
  $('#faults').innerHTML = FAULTS.map(f => `<button data-f="${f.id}"><b>${f.code}</b>${f.t}</button>`).join('');
  $('#faults').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (b) inject(b.dataset.f); });
  $('#fsm-run').addEventListener('click', startCycle);
  $('#fsm-reset').addEventListener('click', reset);

  // ================================================================= 3. 인터록 매트릭스 · 4. 교육 모드
  const ILK = [
    ['UV 덮개 리밋 스위치', 'E100', 'UV 셔터 닫힘 · 조사 중단', '365 nm 자외선 눈·피부 노출', '덮개 닫힘 + RESET → 남은 시간 경화'],
    ['패스박스 외측 문 / 내측 셔터', 'E100', '둘 중 하나만 열리게 기계·전기 잠금, 동시 열림 시 이송 정지', '클린 구역 오염, 손 끼임', '문 닫힘 + RESET → 재개'],
    ['비상정지 버튼 (안전 릴레이)', 'E101', '구동부·히터·UV 전원 차단, 브레이크', '모든 기계적 위험', '해제 + RESET → 원점 복귀'],
    ['축 리밋 센서', 'E200', '해당 축 정지 · 반대 방향만 허용', '충돌 (FAU–PIC 단면 파손)', '수동 이탈 + RESET'],
    ['로드셀 (하중)', 'E400', '50 N 초과 또는 이상값 3회 → 가압 중단·헤드 상승', '다이 깨짐, 과하중 브리지', 'RESET → 원점 복귀, 시편 NG'],
    ['열전대 + 하드웨어 온도 스위치', 'E700', '420 ℃ 초과·단선 → 히터 전원 차단', '화재, 툴·홀더 손상', '냉각·점검 + RESET'],
    ['레시피 검사 (교육 모드)', 'E600', '한도(≤ 80 ℃ · ≤ 5 N) 초과 레시피 시작 금지', '시연 중 화상·파손', '레시피 수정'],
  ];
  $('#ilk-tbl tbody').innerHTML = ILK.map(r => `<tr><td>${r[0]}</td><td><span class="st ${r[1] === 'E600' ? 'warn' : 'ng'}">${r[1]}</span></td><td>${r[2]}</td><td>${r[3]}</td><td>${r[4]}</td></tr>`).join('');
  $('#edu-cards').innerHTML = [
    ['왜 80 ℃ · 5 N인가', '80 ℃는 짧게 닿아도 화상 위험이 낮은 축에 속하고 플라스틱 덮개·지그가 변형되지 않는 온도, 5 N은 손가락으로 누르는 정도라 다이가 깨지지 않는 하중입니다 (교육용 설정값).'],
    ['시연과 트윈의 역할 분담', '한도 안에서는 정렬·UV 고정·측정처럼 안전한 공정을 실물로 보여 주고, 솔더 접합(138 ℃ 이상)과 과하중 실험은 디지털 트윈에서만 합니다. 그래서 트윈의 M1 결과는 실물 시연과 숫자가 다릅니다.'],
    ['직접 켜 보기', '레시피 패널 맨 아래 <b>교육 모드 한도</b>를 켜면 한도를 넘는 값이 빨갛게 표시되고, 03 디지털 트윈에서 시작하면 E600 인터록 카드가 뜹니다. <a href="#twin">03 디지털 트윈으로 →</a>'],
  ].map(([t, s]) => `<div class="card"><h3>${t}</h3><p>${s}</p></div>`).join('');

  ST.onShow.control = () => { if (!g.pidLoaded) { g.pidLoaded = true; loadLoop('force'); } else runPID(); drawFSM(); };
})();
