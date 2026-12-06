/* =====================================================================
 * SiPAX 실습 스튜디오 · 추가 기능
 *  - 01 링크 손실 예산 (FAU 결합은 트윈 계산값)      - 02 신뢰성 시험 표준 표
 *  - 05-E 2수준 완전요인 DOE (주효과·교호작용)       - 05-F 다채널 FAU 6축 정렬
 *  - 발표 모드 (단계 버튼, ← → 키) · 단축키 (1–6 탭, Space 공정 시작)
 * ===================================================================== */
(function () {
  'use strict';
  const ST = window.STUDIO; if (!ST) return;
  const { L, M2, V, $, $$, fmt, state, ALLV, varDef, modOf, MODS } = ST;
  const S = L.SPEC;
  const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN;
  const sd = a => { const m = avg(a); return Math.sqrt(avg(a.map(x => (x - m) ** 2))); };

  // ================================================================= 01 · 링크 손실 예산
  function renderBudget() {
    const r = L.runLine(state);
    const fau = r.m2.failed ? 15 : r.m2.il / 2;
    const items = [
      ['레이저 출력 (외부 레이저 1채널)', +13, 'src', '교육용 대표값'],
      ['레이저 분배 1 : 8', -9.0, 'loss', '스플리터 이론값 10·log 8 ≈ 9 dB'],
      ['레이저 광섬유 → PIC 결합', -1.5, 'loss', '대표값'],
      ['변조기 삽입 손실 (MZM)', -3.0, 'loss', '대표값'],
      ['도파로 · 분기 손실', -1.0, 'loss', '대표값'],
      ['PIC → FAU 결합 (송신, SiPAX M2)', -fau, 'sipax', '트윈 계산값'],
      ['커넥터 2개', -1.0, 'loss', '0.5 dB × 2'],
      ['광섬유 500 m', -0.1, 'loss', '0.2 dB/km'],
      ['FAU → PIC 결합 (수신, SiPAX M2)', -fau, 'sipax', '트윈 계산값'],
      ['수신 도파로 · 포토다이오드', -1.0, 'loss', '대표값'],
    ];
    const sens = -6, lo = -14, hi = 15, X = v => (v - lo) / (hi - lo) * 100;
    let lvl = 0, html = '';
    items.forEach(([n, d, k, src], i) => {
      const a = i === 0 ? lo : lvl, b = i === 0 ? d : lvl + d; lvl = i === 0 ? d : lvl + d;
      const l = Math.min(X(a), X(b)), w = Math.max(0.6, Math.abs(X(b) - X(a)));
      html += `<div class="bud ${k}"><span class="bn">${n}<small>${src}</small></span><span class="bv">${i === 0 ? '+' : ''}${fmt(d, 2)} ${i === 0 ? 'dBm' : 'dB'}</span>
        <span class="bt"><i style="left:${l}%;width:${w}%"></i><em style="left:${X(lvl)}%"></em></span><span class="bl">${fmt(lvl, 1)} dBm</span></div>`;
    });
    const margin = lvl - sens;
    html += `<div class="bud sum"><span class="bn">수신 파워 vs 수신 감도 ${sens} dBm</span><span class="bv ${margin >= 2 ? 'ok' : margin >= 0 ? 'warn' : 'ng'}">여유 ${fmt(margin, 1)} dB</span>
      <span class="bt"><i class="sens" style="left:${X(sens)}%"></i><em style="left:${X(lvl)}%"></em></span><span class="bl">${margin >= 2 ? '✓ 링크 동작' : margin >= 0 ? '△ 여유 부족' : '✕ 링크 실패'}</span></div>
      <p class="note" style="margin-top:8px">지금 레시피의 FAU 결합 한 곳: <b>${r.m2.failed ? '정렬 실패 (15 dB로 가정)' : fmt(fau, 2) + ' dB'}</b>. 정렬이 1 µm 더 틀어지면 두 곳에서 약 ${fmt(2 * 4.343 / (L.CAL.w0 ** 2), 2)} dB가 더 빠집니다 — 링크 여유 2 dB 중 상당 부분입니다.</p>`;
    $('#budget').innerHTML = html;
  }
  let budgetDirty = true;
  ST.listeners.push(() => { budgetDirty = true; if (ST.curTab === 'learn') { renderBudget(); budgetDirty = false; } });
  const prevLearn = ST.onShow.learn;
  ST.onShow.learn = () => { if (prevLearn) prevLearn(); if (budgetDirty) { renderBudget(); budgetDirty = false; } };

  // ================================================================= 02 · 신뢰성 표준
  const STD = [
    ['온도 사이클', '−40 ↔ 85 ℃, 100–500 사이클 (Telcordia GR-468)', '접착부 크리프, 솔더 피로, 광 정렬 이동 → 광파워 변화', '<span class="st ok">재현</span> 프리셋 ‘GR-468식 열 사이클’ <a href="#lab=run" data-preset="GR-468식 열 사이클 (−40↔85 ℃ × 500회)">불러오기 →</a><br><small>크리프 모델이 보수적(가정값)이라 실측 보정이 필요합니다.</small>'],
    ['고온 고습', '85 ℃ / 85 %RH, 1,000 h 이상 (GR-468, JESD22-A101)', '접착제 흡습 팽창·박리, 금속 부식', '<span class="st ng">미구현</span> 습도 모델 없음'],
    ['고온 보관', '85 ℃, 수천 시간 (GR-468)', '접착제 노화, 장기 광 이동', '<span class="st warn">부분</span> 최고 온도·사이클 수로 근사'],
    ['기계 충격 · 진동', '수백–1,500 g 충격, 20 g 진동 (GR-468, MIL-STD-883)', 'FAU 접착부 파손, 미세 이동', '<span class="st ng">미구현</span>'],
  ];
  $('#std-tbl tbody').innerHTML = STD.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
  $('#std-tbl').addEventListener('click', e => { const a = e.target.closest('[data-preset]'); if (a) ST.setRecipe(L.PRESETS[a.dataset.preset]); });

  // ================================================================= 05-E · DOE
  const DOE_DEF = [['bondTemp', 150, 210], ['bondForce', 5, 20], ['glueNl', 1, 3], ['', 0, 0]];
  const varOpts = sel => '<option value="">(사용 안 함)</option>' + ALLV.map(v => `<option value="${v.k}" ${v.k === sel ? 'selected' : ''}>${modOf(v.k)} · ${v.label} (${v.u})</option>`).join('');
  $('#doe-factors').innerHTML = DOE_DEF.map(([k, lo, hi], i) => `<div class="doe-f" data-i="${i}"><b>${'ABCD'[i]}</b><select class="df-k" aria-label="요인 ${'ABCD'[i]}">${varOpts(k)}</select>
    <label>낮음 (−1)<input class="df-lo" type="number" value="${lo}" step="any"></label><label>높음 (+1)<input class="df-hi" type="number" value="${hi}" step="any"></label></div>`).join('');
  $$('#doe-factors .df-k').forEach(sel => sel.addEventListener('change', () => {
    const v = varDef(sel.value), row = sel.closest('.doe-f'); if (!v) return;
    const span = (v.max - v.min) * 0.15, c = state[v.k];
    const q = x => +(Math.round(x / v.step) * v.step).toFixed(3);
    row.querySelector('.df-lo').value = q(Math.max(v.min, c - span)); row.querySelector('.df-hi').value = q(Math.min(v.max, c + span));
  }));
  const RESP = {
    pass: { n: '합격률', u: '%', f: rs => 100 * rs.filter(r => r.verdict.pass).length / rs.length, d: 0, up: true },
    il: { n: 'M2 광 결합 손실', u: 'dB', f: rs => avg(rs.map(r => r.m2.failed ? 10 : r.m2.il)), d: 2, up: false },
    err: { n: 'M2 최종 위치 오차', u: 'µm', f: rs => avg(rs.map(r => r.m2.failed ? 10 : r.m2.finalErr)), d: 3, up: false },
    recov: { n: 'M3 회복 안 되는 손실', u: 'dB', f: rs => avg(rs.map(r => r.m3.skipped ? 0 : r.m3.recovLoss)), d: 3, up: false },
  };
  let doeDone = false;
  function runDOE() {
    const F = $$('#doe-factors .doe-f').map((row, i) => ({ id: 'ABCD'[i], k: row.querySelector('.df-k').value, lo: +row.querySelector('.df-lo').value, hi: +row.querySelector('.df-hi').value })).filter(f => f.k);
    const uniq = [...new Set(F.map(f => f.k))];
    if (F.length < 2 || uniq.length !== F.length) { $('#doe-ins').textContent = '서로 다른 요인을 2개 이상 고르세요.'; return; }
    const R = RESP[$('#doe-resp').value], rep = +$('#doe-rep').value, k = F.length, runs = [];
    $('#doe-run').disabled = true; $('#doe-run').textContent = '계산 중…';
    setTimeout(() => {
      for (let m = 0; m < (1 << k); m++) {
        const code = F.map((f, j) => (m >> j) & 1 ? 1 : -1);
        const p = Object.assign({}, state, { procNoise: true }); F.forEach((f, j) => { p[f.k] = code[j] > 0 ? f.hi : f.lo; });
        const rs = []; for (let s = 0; s < rep; s++) rs.push(L.runLine(Object.assign({}, p, { seed: 300 + s })));
        const per = rs.map(r => R.f([r]));
        runs.push({ code, y: R.f(rs), sd: sd(per), p });
      }
      doeDone = true; $('#doe-run').disabled = false; $('#doe-run').textContent = '요인 실험 실행';
      const eff = (fn) => avg(runs.filter(r => fn(r) > 0).map(r => r.y)) - avg(runs.filter(r => fn(r) < 0).map(r => r.y));
      const mains = F.map((f, j) => ({ f, e: eff(r => r.code[j]), lo: avg(runs.filter(r => r.code[j] < 0).map(r => r.y)), hi: avg(runs.filter(r => r.code[j] > 0).map(r => r.y)) }));
      const ints = []; for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) ints.push({ a, b, e: eff(r => r.code[a] * r.code[b]),
        cell: [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) => avg(runs.filter(r => r.code[a] === x && r.code[b] === y).map(r => r.y))) });
      const label = f => `${f.id} ${varDef(f.k).label}`;
      $('#doe-unit').textContent = `${R.n} 변화 (${R.u}) · 파랑 = 늘림, 주황 = 줄임`;
      V.bars($('#c-doe-main'), { height: 230, showValues: true, yLabel: R.u, bars: [...mains.map(m => ({ label: m.f.id + ' ' + varDef(m.f.k).label.slice(0, 4), value: m.e, color: m.e >= 0 ? 'var(--s1)' : 'var(--s2)',
        tip: `<div class="tt-h">${label(m.f)}</div>${m.f.lo} → ${m.f.hi} ${varDef(m.f.k).u}<br>${R.n} ${fmt(m.lo, R.d)} → ${fmt(m.hi, R.d)} ${R.u}<br>주효과 <b>${m.e >= 0 ? '+' : ''}${fmt(m.e, R.d)} ${R.u}</b>` })),
        ...ints.map(t => ({ label: `${F[t.a].id}×${F[t.b].id}`, value: t.e, color: t.e >= 0 ? 'var(--s1)' : 'var(--s2)', tip: `<div class="tt-h">교호작용 ${F[t.a].id}×${F[t.b].id}</div><b>${t.e >= 0 ? '+' : ''}${fmt(t.e, R.d)} ${R.u}</b>` }))] });
      const PAL = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)'];
      const allY = mains.flatMap(m => [m.lo, m.hi]);
      V.line($('#c-doe-lines'), { height: 230, xLabel: '수준 (−1 낮음 · +1 높음)', xName: '수준', yUnit: R.u, xDomain: [-1.3, 1.3], xTicks: [-1, 1],
        yDomain: [Math.min(0, ...allY), Math.max(...allY) * 1.12 || 1],
        series: mains.map((m, j) => ({ name: label(m.f), color: PAL[j], dots: true, r: 5, points: [[-1, m.lo], [1, m.hi]] })) });
      const maxMain = Math.max(...mains.map(m => Math.abs(m.e))) || 1;
      $('#doe-int').innerHTML = `<div class="int-grid">${ints.map(t => {
        const strong = Math.abs(t.e) >= 0.3 * maxMain;
        return `<div class="int ${strong ? 'strong' : ''}"><div class="int-h">${F[t.a].id} × ${F[t.b].id} <span class="st ${strong ? 'warn' : 'ok'}">${strong ? '교호작용 있음' : '약함'}</span></div>
          <table><tr><th></th><th>${F[t.a].id} 낮음</th><th>${F[t.a].id} 높음</th></tr><tr><th>${F[t.b].id} 낮음</th><td>${fmt(t.cell[0], R.d)}</td><td>${fmt(t.cell[1], R.d)}</td></tr><tr><th>${F[t.b].id} 높음</th><td>${fmt(t.cell[2], R.d)}</td><td>${fmt(t.cell[3], R.d)}</td></tr></table>
          <small>효과 ${t.e >= 0 ? '+' : ''}${fmt(t.e, R.d)} ${R.u}${strong ? ' · 한 요인의 효과가 다른 요인 수준에 따라 달라짐' : ''}</small></div>`; }).join('')}</div>`;
      $('#doe-tbl thead').innerHTML = `<tr><th>실행</th>${F.map(f => `<th>${label(f)} (${varDef(f.k).u})</th>`).join('')}<th>${R.n} (${R.u})</th><th>시편 간 σ</th></tr>`;
      $('#doe-tbl tbody').innerHTML = runs.map((r, i) => `<tr><td>${i + 1}</td>${F.map((f, j) => `<td>${r.code[j] > 0 ? '+1' : '−1'} · ${r.code[j] > 0 ? f.hi : f.lo}</td>`).join('')}<td>${fmt(r.y, R.d)}</td><td>${fmt(r.sd, R.d)}</td></tr>`).join('');
      const top = mains.slice().sort((a, b) => Math.abs(b.e) - Math.abs(a.e))[0];
      const best = runs.slice().sort((a, b) => R.up ? b.y - a.y : a.y - b.y)[0];
      const topInt = ints.slice().sort((a, b) => Math.abs(b.e) - Math.abs(a.e))[0];
      $('#doe-ins').innerHTML = `${2 ** k}개 조합 × 시편 ${rep}개 = ${2 ** k * rep}회 (공정 산포 포함). 가장 큰 요인은 <b>${label(top.f)}</b> (${top.e >= 0 ? '+' : ''}${fmt(top.e, R.d)} ${R.u}). ` +
        `가장 좋은 조합: ${F.map((f, j) => `${f.id} ${best.code[j] > 0 ? f.hi : f.lo}`).join(' · ')} → ${R.n} <b>${fmt(best.y, R.d)} ${R.u}</b>.` +
        (topInt && Math.abs(topInt.e) >= 0.3 * maxMain ? ` <b>${F[topInt.a].id}×${F[topInt.b].id}</b> 교호작용이 커서, 한 번에 한 변수만 바꾸는 실험(민감도)으로는 최적점을 놓칠 수 있습니다.` : ' 교호작용이 작아 요인을 따로 최적화해도 크게 틀리지 않습니다.') +
        ` <button class="ghost sm" id="doe-apply">최적 조합을 레시피에 적용</button>`;
      $('#doe-apply').onclick = () => { F.forEach((f, j) => { state[f.k] = best.code[j] > 0 ? f.hi : f.lo; }); ST.changed(null); ST.setSub('run'); };
    }, 30);
  }
  $('#doe-run').addEventListener('click', runDOE);
  $('#doe-resp').addEventListener('change', () => { if (doeDone) runDOE(); });
  ST.subHooks.doe = () => { if (!doeDone) runDOE(); };
  ST.listeners.push(() => { doeDone = false; });

  // ================================================================= 05-F · 다채널 6축
  const PITCH = 127;
  function renderMulti() {
    const N = +$('#mc-ch').value, roll = +$('#mc-roll').value, tilt = +$('#mc-tilt').value, gap0 = +$('#mc-gap').value;
    $('#mc-ch-v').textContent = `${N}채널`; $('#mc-roll-v').textContent = `${roll} mdeg`; $('#mc-tilt-v').textContent = `${tilt.toFixed(2)}°`; $('#mc-gap-v').textContent = `${gap0} µm`;
    const w0 = L.CAL.w0, lam = 1.55;
    const core = i => 0.25 * Math.sin(i * 2.399 + 0.7);  // 광섬유 코어 위치 공차 (±0.25 µm, 결정적)
    const loss = (d, gap, tiltDeg) => {
      const walk = gap * Math.tan(tiltDeg * Math.PI / 180);   // 기울기 × 간격 → 빔이 옆으로 비껴감
      const dd = Math.hypot(d, walk);
      return -10 * Math.log10(M2.facetEta(dd, 0, Object.assign({}, M2.DEFAULTS, { w0, gap, lambda: lam }))) + L.tiltLossDb(tiltDeg, w0);
    };
    const xs = Array.from({ length: N }, (_, i) => (i - (N - 1) / 2) * PITCH);
    const th = roll / 1000 * Math.PI / 180;
    const STRAT = [
      { n: '1번 채널 기준 (Y·Z 2축)', c: 'var(--s2)', d: i => (xs[i] - xs[0]) * th + core(i) - core(0), gap: gap0, tilt },
      { n: '중앙 기준 (Y·Z 2축)', c: 'var(--s4)', d: i => xs[i] * th + core(i), gap: gap0, tilt },
      { n: '6축: 롤·기울기 보정 + 간격 축소', c: 'var(--s1)', d: i => xs[i] * th * 0.05 + core(i), gap: Math.min(gap0, 5), tilt: Math.min(tilt, 0.02) },
    ];
    const res = STRAT.map(s => { const ls = xs.map((_, i) => loss(s.d(i), s.gap, s.tilt)); return { s, ls, worst: Math.max(...ls), uni: Math.max(...ls) - Math.min(...ls), mean: avg(ls) }; });
    const U = 0.5;
    $('#multi-kpi').innerHTML = res.map(r => ST.tile(r.s.n, fmt(r.uni, 2), 'dB', `채널 균일도 (최대−최소) · 최악 ${fmt(r.worst, 2)} dB`, r.uni <= U && r.worst <= S.ilMax / 2 ? 'ok' : r.uni <= U * 2 ? 'warn' : 'ng')).join('');
    V.line($('#c-multi'), { height: 240, xLabel: '채널 번호', xName: '채널', yUnit: 'dB', xDomain: [0.5, N + 0.5], xTicks: N <= 16 ? xs.map((_, i) => i + 1) : undefined,
      yDomain: [0, Math.max(1.5, ...res.flatMap(r => r.ls)) * 1.1],
      series: res.map(r => ({ name: r.s.n, color: r.s.c, dots: true, r: 4, points: r.ls.map((l, i) => [i + 1, l]) })),
      refs: [{ y: S.ilMax / 2, label: `한 면 기준 ${S.ilMax / 2} dB`, cls: 'crit' }] });
    const gs = []; for (let g = 0; g <= 40; g += 1) gs.push(g);
    V.line($('#c-gap'), { height: 240, xLabel: '간격 X (µm)', xName: '간격', yUnit: 'dB', xDomain: [0, 40], yDomain: [0, Math.max(1, loss(0, 40, tilt)) * 1.1],
      series: [{ name: `기울기 ${tilt.toFixed(2)}° 그대로`, color: 'var(--s2)', points: gs.map(g => [g, loss(0, g, tilt)]) },
        { name: '기울기 보정 (0.02°)', color: 'var(--s1)', points: gs.map(g => [g, loss(0, g, Math.min(tilt, 0.02))]) }],
      refs: [{ x: gap0, label: '초기 간격', cls: 'warn' }, { x: 5, label: '접촉 안전 거리 5 µm', cls: 'acc' }] });
    const edge = Math.abs(xs[0]) * th;
    $('#multi-explain').innerHTML = `<p>롤 ${roll} mdeg에서 양끝 채널은 중앙보다 <b>${fmt(edge, 2)} µm</b> 어긋납니다 (= ${fmt(Math.abs(xs[0]), 0)} µm × tan θz). 1번 채널에 맞추면 반대쪽 끝은 그 두 배인 ${fmt(2 * edge, 2)} µm가 됩니다. ` +
      `채널 수를 늘릴수록 FAU 폭이 넓어져 같은 롤에도 바깥 채널 손실이 커지므로, 다채널 CPO에서는 <b>양끝 채널 파워를 같이 보면서 롤(θz)을 맞추는 6축 정렬</b>이 필수입니다.</p>
      <p>간격 X가 크면 빔이 퍼지고(간격 손실), 기울기가 있으면 빔이 옆으로 비껴갑니다(간격 × tan θ). 그래서 정렬 마지막에 접촉 직전 안전 거리까지 간격을 줄입니다. SiPAX M2(Y·Z 2축)를 다채널로 확장하려면 θz·θx·θy 스테이지와 양끝 채널 동시 측정이 필요합니다.</p>`;
  }
  ['#mc-ch', '#mc-roll', '#mc-tilt', '#mc-gap'].forEach(s => $(s).addEventListener('input', renderMulti));
  ST.subHooks.multi = renderMulti;

  // ================================================================= 발표 모드 · 단축키
  const STEPS = [
    ['learn', '1. 왜 빛인가 — AI 데이터센터와 실리콘 포토닉스', '#learn-why'],
    ['learn', '2. 가장 어려운 1 µm — 결합 손실과 링크 예산', '#learn-coupling'],
    ['industry', '3. 산업 현황 — CPO 제품·장비·신뢰성 표준', '#industry'],
    ['twin', '4. 디지털 트윈 — M1 → M2 → M3 공정과 불량 발생 (Space로 시작)', '#twin'],
    ['control', '5. 제어·인터록 — PID 튜닝과 고장 주입', '#control'],
    ['lab', '6. 공정 창 — 두 변수를 함께 바꿔 강건한 레시피 찾기', '#lab=window'],
    ['lab', '7. 요인 실험 DOE — 주효과와 교호작용', '#lab=doe'],
    ['verify', '8. 검증·개선 — 모델 근거, 보정, 중간 → 기말 성과', '#verify'],
  ];
  let pi = -1;
  function present(i) {
    pi = Math.max(0, Math.min(STEPS.length - 1, i));
    const [, t, h] = STEPS[pi];
    $('#presenter').hidden = false; document.body.classList.add('presenting');
    $('#pr-step').textContent = `${pi + 1} / ${STEPS.length}`; $('#pr-text').textContent = t;
    if (location.hash === h) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h;
  }
  function endPresent() { pi = -1; $('#presenter').hidden = true; document.body.classList.remove('presenting'); }
  $('#present-btn').addEventListener('click', () => (pi < 0 ? present(0) : endPresent()));
  $('#pr-prev').addEventListener('click', () => present(pi - 1));
  $('#pr-next').addEventListener('click', () => present(pi + 1));
  $('#pr-close').addEventListener('click', endPresent);
  addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    if (['input', 'select', 'textarea'].includes(tag) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (pi >= 0 && (e.key === 'ArrowRight' || e.key === 'PageDown')) { e.preventDefault(); present(pi + 1); }
    else if (pi >= 0 && (e.key === 'ArrowLeft' || e.key === 'PageUp')) { e.preventDefault(); present(pi - 1); }
    else if (pi >= 0 && e.key === 'Escape') endPresent();
    else if (/^[1-6]$/.test(e.key)) location.hash = ['learn', 'industry', 'twin', 'control', 'lab', 'verify'][+e.key - 1];
    else if (e.key === ' ' && ST.curTab === 'twin' && tag !== 'button') { e.preventDefault(); ST.startGame(); }
  });
})();
