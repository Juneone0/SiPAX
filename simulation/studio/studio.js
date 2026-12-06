/* =====================================================================
 * SiPAX 실습 스튜디오 · 앱 로직
 * ---------------------------------------------------------------------
 *  01 기본 개념     : 전반사·결합 손실 계산기(m2_model.js 식 그대로)·구조 진화·퀴즈
 *  02 장비·산업     : content.js 데이터를 그림
 *  03 디지털 트윈   : 3D 장비 트윈(SiPAX_DigitalTwin.html?embed, postMessage로 조종)
 *                    + 2D 라인 게임(line_game.js) 을 한 화면에서 동기 재생
 *  04 제어·인터록   : studio/control.js
 *  05 조건 실험·분석 : 단일 실행 · 민감도 · 공정 창 · 몬테카를로 · (DOE·다채널: extras.js) · 실험 기록
 *  06 검증·개선     : studio/verify.js
 * 다른 파일은 window.STUDIO 로 이 파일의 상태·함수를 씁니다.
 * 공정 계산은 전부 line_model.js(runLine) 하나로 한다 → 트윈과 분석 결과가 항상 같다.
 * ===================================================================== */
(function () {
  'use strict';
  const L = window.SiPAX_LINE, M2 = window.SiPAX_M2, C = window.STUDIO_CONTENT, V = window.Viz;
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const fmt = (v, d = 2) => Number.isFinite(v) ? (Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v).toFixed(d) : '∞';
  const MODS = { M1: 'M1 · TCB 접합', M2: 'M2 · 광정렬·UV 고정', M3: 'M3 · 검사·열 평가' };
  const MCOL = { M1: 'var(--m1)', M2: 'var(--m2)', M3: 'var(--m3)' };
  const ALLV = Object.values(L.VARS).flat();
  const varDef = k => ALLV.find(v => v.k === k);
  const modOf = k => Object.keys(L.VARS).find(m => L.VARS[m].some(v => v.k === k));
  const S = L.SPEC;
  const EDU = { temp: 80, force: 5 };
  const eduOver = () => state.edu && (state.bondTemp > EDU.temp || state.bondForce > EDU.force);

  // ================================================================= 탭 전환 · 주소
  const TABS = ['learn', 'industry', 'twin', 'control', 'lab', 'verify'];
  let curTab = null;
  const onShow = {};
  function showTab(k) {
    if (!TABS.includes(k)) k = 'learn';
    if (curTab === k) return;
    curTab = k;
    $$('.tabs [data-tab]').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === k));
    TABS.forEach(t => { $('#tab-' + t).hidden = t !== k; });
    document.body.dataset.tab = k;
    if (onShow[k]) onShow[k]();
  }
  $$('.tabs [data-tab]').forEach(b => b.addEventListener('click', () => { location.hash = b.dataset.tab; }));
  function route() {
    const h = location.hash.replace('#', '');
    const [k, arg] = h.split(/[=&]/);
    if (TABS.includes(k)) {
      showTab(k); window.scrollTo(0, 0);
      if (k === 'lab' && arg) setSub(arg);
      if (k === 'twin' && /auto/.test(h)) setTimeout(() => { setSpeed(4); startGame(); }, 600);
      return;
    }
    const target = h && document.getElementById(h);
    if (target) { const tab = target.closest('.tab'); if (tab) showTab(tab.id.replace('tab-', '')); requestAnimationFrame(() => target.scrollIntoView()); return; }
    showTab('learn');
  }
  addEventListener('hashchange', route);

  // ================================================================= 공용 레시피 상태 + 패널
  const state = Object.assign({}, L.DEFAULTS);
  const recipes = [];
  const listeners = [];
  let notifyTimer = null;
  function changed(src) {
    recipes.forEach(r => r !== src && r.sync());
    if (src) src.sync(true);
    clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => listeners.forEach(f => f()), 90);
  }
  function setRecipe(obj, keepSeed = true) {
    const seed = state.seed;
    Object.assign(state, L.DEFAULTS, obj);
    if (keepSeed) state.seed = seed;
    changed(null);
  }
  function makeRecipe(host) {
    const pnames = Object.keys(L.PRESETS);
    host.innerHTML = `<div class="top"><label>레시피 불러오기<select class="preset"><option value="">(직접 조정)</option>${pnames.map((n, i) => `<option value="${i}">${n}</option>`).join('')}</select></label></div>` +
      Object.entries(L.VARS).map(([m, list]) => `<fieldset data-mod="${m}" style="--c:${MCOL[m]}"><legend>${MODS[m]}</legend>${list.map(v =>
        `<div class="sl"><span>${v.label}</span><output data-o="${v.k}"></output><input type="range" min="${v.min}" max="${v.max}" step="${v.step}" data-k="${v.k}" aria-label="${v.label}"></div>`).join('')}
        ${m === 'M2' ? '<label class="row"><input type="checkbox" class="precomp">경화 수축 선보정 (예상 이동만큼 미리 반대로)</label>' : ''}</fieldset>`).join('') +
      `<fieldset data-mod="seed" style="--c:var(--muted)"><legend>시편</legend><div class="sl"><span>시편 번호 (난수 seed)</span><output data-o="seed"></output><input type="range" min="1" max="50" step="1" data-k="seed" aria-label="시편 번호"></div>
        <p class="note" style="margin-top:6px">같은 레시피라도 시편마다 비전 초기 오차·잡음이 달라집니다 (실제 공정 산포).</p>
        <label class="row"><input type="checkbox" class="edu">교육 모드 한도 (≤ ${EDU.temp} ℃ · ≤ ${EDU.force} N)</label><p class="edu-warn" hidden></p></fieldset>
       <button class="ghost reset" type="button">기본 레시피로 되돌리기</button>`;
    const sel = host.querySelector('.preset');
    const api = {
      host,
      sync(fromSelf) {
        host.querySelectorAll('input[data-k]').forEach(i => {
          const k = i.dataset.k; if (!fromSelf || document.activeElement !== i) i.value = state[k];
          const o = host.querySelector(`[data-o="${k}"]`); const v = varDef(k);
          o.textContent = `${state[k]}${v ? ' ' + v.u : ''}`;
          o.classList.toggle('chg', k !== 'seed' && state[k] !== L.DEFAULTS[k]);
        });
        host.querySelector('.precomp').checked = !!state.precomp;
        host.querySelector('.edu').checked = !!state.edu;
        ['bondTemp', 'bondForce'].forEach(k => host.querySelector(`[data-o="${k}"]`).classList.toggle('over', !!state.edu && state[k] > (k === 'bondTemp' ? EDU.temp : EDU.force)));
        const ew = host.querySelector('.edu-warn'); ew.hidden = !eduOver();
        ew.textContent = '⚠ 교육 모드 한도 초과: 실물 장비라면 E600 레시피 인터록으로 시작이 막힙니다. 트윈에서는 확인 후 진행할 수 있습니다.';
        const idx = pnames.findIndex(n => { const p = Object.assign({}, L.DEFAULTS, L.PRESETS[n]); return ALLV.every(v => p[v.k] === state[v.k]) && !!p.precomp === !!state.precomp; });
        sel.value = idx >= 0 ? String(idx) : '';
      },
      lock(on) { host.classList.toggle('locked', on); },
    };
    host.addEventListener('input', e => {
      const k = e.target.dataset.k; if (!k) return;
      state[k] = +e.target.value; changed(api);
    });
    host.querySelector('.precomp').addEventListener('change', e => { state.precomp = e.target.checked; changed(api); });
    host.querySelector('.edu').addEventListener('change', e => { state.edu = e.target.checked; changed(null); });
    sel.addEventListener('change', () => { if (sel.value !== '') setRecipe(L.PRESETS[pnames[+sel.value]]); });
    host.querySelector('.reset').addEventListener('click', () => setRecipe({}));
    recipes.push(api); api.sync();
    return api;
  }
  $$('[data-recipe]').forEach(makeRecipe);
  const lockRecipes = on => recipes.forEach(r => r.lock(on));

  // ================================================================= 01 · 기본 개념
  // ---- 히어로: 칩 위 도파로를 달리는 빛
  const hero = (() => {
    const cv = $('#hero-cv'), ctx = cv.getContext('2d');
    let W = 0, H = 0, paths = [], pulses = [], running = false, last = 0;
    function build() {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      W = cv.clientWidth; H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paths = [];
      const rows = 9;
      for (let i = 0; i < rows; i++) {
        const y = H * (0.12 + 0.76 * i / (rows - 1)), pts = [];
        const bendAt = W * (0.45 + 0.4 * ((i * 37) % 10) / 10), dy = (i % 2 ? 1 : -1) * H * 0.045;
        for (let x = W * 0.3; x <= W + 20; x += 8) {
          const s = 1 / (1 + Math.exp(-(x - bendAt) / 26));
          pts.push([x, y + dy * s]);
        }
        paths.push({ pts, col: i % 3 === 0 ? [47, 211, 192] : i % 3 === 1 ? [90, 168, 255] : [180, 156, 255] });
      }
      pulses = paths.map((p, i) => ({ p, s: Math.random(), v: 0.08 + 0.05 * ((i * 7) % 5) / 5 }));
    }
    function at(p, s) { const n = p.pts.length - 1, f = s * n, i = Math.min(n - 1, Math.floor(f)), t = f - i; const a = p.pts[i], b = p.pts[i + 1]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
    function frame(now) {
      if (!running) return;
      const dt = Math.min((now - last) / 1000, 0.05); last = now;
      ctx.clearRect(0, 0, W, H);
      // 칩 격자
      ctx.strokeStyle = 'rgba(120,150,180,.06)'; ctx.lineWidth = 1;
      for (let x = W * 0.28; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(W * 0.28, y); ctx.lineTo(W, y); ctx.stroke(); }
      // 링 공진기
      const rx = W * 0.72, ry = H * 0.5;
      ctx.strokeStyle = 'rgba(180,156,255,.35)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(rx, ry, 34, 0, 7); ctx.stroke();
      // 도파로
      paths.forEach(p => { ctx.strokeStyle = `rgba(${p.col},.16)`; ctx.lineWidth = 2; ctx.beginPath(); p.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); });
      // 빛 펄스 (꼬리)
      ctx.globalCompositeOperation = 'lighter';
      pulses.forEach(q => {
        q.s += q.v * dt; if (q.s > 1) q.s -= 1;
        for (let k = 0; k < 14; k++) {
          const s = q.s - k * 0.006; if (s < 0) continue;
          const [x, y] = at(q.p, s), a = (1 - k / 14);
          const g = ctx.createRadialGradient(x, y, 0, x, y, 12 * a + 2);
          g.addColorStop(0, `rgba(${q.p.col},${0.55 * a})`); g.addColorStop(1, `rgba(${q.p.col},0)`);
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 12 * a + 2, 0, 7); ctx.fill();
        }
      });
      ctx.globalCompositeOperation = 'source-over';
      requestAnimationFrame(frame);
    }
    addEventListener('resize', () => { if (running) build(); });
    return {
      start() { if (running || matchMedia('(prefers-reduced-motion: reduce)').matches) { build(); return; } running = true; build(); last = performance.now(); requestAnimationFrame(frame); },
      stop() { running = false; },
    };
  })();

  // ---- 전반사
  function drawTIR() {
    const n1 = +$('#tir-core').value, n2 = 1.444, th = +$('#tir-ang').value;
    $('#tir-ang-v').textContent = th + '°';
    const thc = Math.asin(n2 / n1) * 180 / Math.PI, guided = th > thc;
    const svg = $('#tir-svg'); const y0 = 95, y1 = 155, W = 560;
    let s = `<rect x="0" y="0" width="${W}" height="${y0}" fill="#0f1a26"/><rect x="0" y="${y1}" width="${W}" height="${250 - y1}" fill="#0f1a26"/>
      <rect x="0" y="${y0}" width="${W}" height="${y1 - y0}" fill="rgba(90,168,255,.16)" stroke="rgba(90,168,255,.5)"/>
      <text x="10" y="20" fill="#7d8fa1" font-size="12">클래딩 SiO₂ n = ${n2}</text><text x="10" y="${y0 + 18}" fill="#a9b8c6" font-size="12">코어 n = ${n1}</text>`;
    // 광선
    const rad = th * Math.PI / 180, dx = (y1 - y0) * Math.tan(rad);
    let x = 20, y = (y0 + y1) / 2, dir = -1, pts = [[x, y]], k = 0;
    const firstDx = dx / 2; x += firstDx; y = y0; pts.push([x, y]);
    if (guided) {
      while (x < W && k < 60) { x += dx; y = y === y0 ? y1 : y0; pts.push([Math.min(x, W), y]); k++; }
      s += `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="#2fd3c0" stroke-width="2.5" style="filter:drop-shadow(0 0 4px #2fd3c0)"/>`;
    } else {
      const tr = Math.asin(Math.min(1, n1 * Math.sin(rad) / n2));
      const ex = x + 90 * Math.tan(tr), ey = y - 90;
      s += `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="#2fd3c0" stroke-width="2.5"/>
        <line x1="${x}" y1="${y}" x2="${ex}" y2="${ey}" stroke="#f18a59" stroke-width="2.5" stroke-dasharray="6 4"/>
        <line x1="${x}" y1="${y}" x2="${x + dx}" y2="${y1}" stroke="#2fd3c0" stroke-width="1.5" opacity=".35"/>
        <text x="${Math.min(ex + 6, W - 150)}" y="${Math.max(ey + 14, 14)}" fill="#f18a59" font-size="12">새어 나감 (굴절)</text>`;
    }
    // 법선과 각도 표시
    const fx = 20 + firstDx;
    s += `<line x1="${fx}" y1="${y0 - 40}" x2="${fx}" y2="${y0 + 40}" stroke="#7d8fa1" stroke-dasharray="3 3"/>
      <text x="${fx + 6}" y="${y0 + 36}" fill="#eaf1f6" font-size="12">θ = ${th}°</text>
      <text x="${W - 10}" y="${250 - 12}" fill="${guided ? '#4fe06a' : '#ff8384'}" font-size="13" font-weight="700" text-anchor="end">${guided ? '✓ 전반사 · 빛이 갇힘' : '✕ 임계각보다 작음 · 손실'}</text>`;
    svg.innerHTML = s;
    $('#tir-out').innerHTML = `<dt>임계각 θc</dt><dd>${thc.toFixed(1)}°</dd><dt>굴절률 차 Δn</dt><dd>${(n1 - n2).toFixed(3)}</dd>
      <dt>개구수 NA = √(n₁²−n₂²)</dt><dd>${Math.sqrt(Math.max(n1 * n1 - n2 * n2, 0)).toFixed(2)}</dd>
      <dt>현재 입사각</dt><dd>${th}° ${guided ? '<span class="badge-ok">✓ 갇힘</span>' : '<span class="badge-ng">✕ 새어 나감</span>'}</dd>`;
  }
  $('#tir-core').addEventListener('change', drawTIR); $('#tir-ang').addEventListener('input', drawTIR);

  // ---- 소자 카드
  $('#comp-cards').innerHTML = C.components.map(c => `<div class="card" tabindex="0" role="button" aria-expanded="false"><span class="more">SiPAX 연결 ▾</span>
    <div class="feat"><div class="ico">${c.ico}</div></div><h3>${c.name}<span class="en">${c.en}</span></h3><p>${c.what}</p><p class="how">${c.how}</p><div class="link"><b>SiPAX에서는 →</b> ${c.sipax}</div></div>`).join('');
  $$('#comp-cards .card').forEach(el => {
    const tog = () => { el.classList.toggle('open'); el.setAttribute('aria-expanded', el.classList.contains('open')); };
    el.addEventListener('click', tog); el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tog(); } });
  });

  // ---- 결합 손실 계산기 (m2_model.js facetEta + line_model.js tiltLossDb)
  function drawCoupling() {
    const d = +$('#cpl-d').value, w0 = +$('#cpl-w').value, z = +$('#cpl-z').value, th = +$('#cpl-t').value;
    $('#cpl-d-v').textContent = d.toFixed(1) + ' µm'; $('#cpl-w-v').textContent = w0.toFixed(1) + ' µm';
    $('#cpl-z-v').textContent = z + ' µm'; $('#cpl-t-v').textContent = th.toFixed(2) + '°';
    const p = Object.assign({}, M2.DEFAULTS, { w0, gap: z });
    const latLoss = d => -10 * Math.log10(M2.facetEta(d, 0, p));
    const facet = latLoss(d) + L.tiltLossDb(th, w0);
    const eta = Math.pow(10, -facet / 10);
    $('#cpl-kpi').innerHTML = `<div class="kpi"><span class="k-l">결합 효율 (한 면)</span><b>${(eta * 100).toFixed(1)} <small>%</small></b></div>
      <div class="kpi ${facet > 0.5 ? 'ng' : facet > 0.16 ? 'warn' : 'ok'}"><span class="k-l">한 면 손실</span><b>${facet.toFixed(2)} <small>dB</small></b></div>
      <div class="kpi"><span class="k-l">루프백 (두 면)</span><b>${(2 * facet).toFixed(2)} <small>dB</small></b></div>`;
    // 모드 겹침 그림
    const cv = $('#cpl-cv'), c = cv.getContext('2d'), Wc = cv.width, Hc = cv.height, sc = 11, cx = Wc / 2, cy = Hc / 2;
    c.clearRect(0, 0, Wc, Hc);
    c.globalCompositeOperation = 'lighter';
    const spot = (x, y, col) => { const g = c.createRadialGradient(x, y, 0, x, y, w0 * sc * 1.6); g.addColorStop(0, `rgba(${col},.85)`); g.addColorStop(0.62, `rgba(${col},.2)`); g.addColorStop(1, `rgba(${col},0)`); c.fillStyle = g; c.beginPath(); c.arc(x, y, w0 * sc * 1.6, 0, 7); c.fill(); };
    spot(cx - d * sc / 2, cy, '47,211,192'); spot(cx + d * sc / 2, cy, '231,102,36');
    c.globalCompositeOperation = 'source-over';
    c.strokeStyle = 'rgba(234,241,246,.5)'; c.setLineDash([3, 3]);
    [cx - d * sc / 2, cx + d * sc / 2].forEach(x => { c.beginPath(); c.arc(x, cy, w0 * sc, 0, 7); c.stroke(); });
    c.setLineDash([]); c.fillStyle = '#a9b8c6'; c.font = '12px Pretendard, sans-serif';
    c.fillText('● PIC 단면 모드', 12, 20); c.fillStyle = '#e76624'; c.fillText('● FAU 광섬유 모드', 12, 38);
    c.fillStyle = '#7d8fa1'; c.fillRect(Wc - 12 - 5 * sc, Hc - 18, 5 * sc, 2); c.fillText('5 µm', Wc - 12 - 5 * sc, Hc - 24);
    c.fillStyle = '#eaf1f6'; c.fillText(`어긋남 d = ${d.toFixed(1)} µm · 점선 원 = 모드 반경 w₀`, 12, Hc - 12);
    // 손실 곡선
    const xsP = []; for (let x = 0; x <= 6.001; x += 0.1) xsP.push(+x.toFixed(2));
    V.line($('#cpl-chart'), {
      height: 200, xLabel: '횡방향 오차 d (µm)', yLabel: '한 면 손실 (dB)', xName: '오차', yUnit: 'dB', xDomain: [0, 6],
      series: [
        { name: `횡방향만 (w₀ ${w0.toFixed(1)} µm)`, color: 'var(--s1)', points: xsP.map(x => [x, latLoss(x)]) },
        { name: '간격·각도 포함', color: 'var(--s2)', points: xsP.map(x => [x, latLoss(x) + L.tiltLossDb(th, w0)]), dash: true },
        { name: '현재', color: 'var(--warn)', points: [[d, facet]], dotsOnly: true, r: 6 },
      ],
      refs: [{ x: 1, label: 'SiPAX KPI ±1 µm', cls: 'acc' }],
    });
  }
  ['#cpl-d', '#cpl-w', '#cpl-z', '#cpl-t'].forEach(s => $(s).addEventListener('input', drawCoupling));

  // ---- 플러거블 → NPO → CPO
  function drawEvo(i) {
    $$('[data-evo]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.evo === i));
    const e = C.evo[i];
    const optX = [770, 470, 360][i], optW = [90, 70, 46][i];
    const pkg = i === 2;
    let s = `<style>@keyframes flow{to{stroke-dashoffset:-20}} .el{animation:flow .6s linear infinite}.op{animation:flow .35s linear infinite}</style>
      <rect x="20" y="40" width="840" height="170" rx="12" fill="#0f1a26" stroke="#2d3f53"/><text x="34" y="62" fill="#7d8fa1" font-size="12">스위치 보드 (PCB)</text>
      <rect x="860" y="30" width="20" height="190" fill="#17222f" stroke="#2d3f53"/><text x="870" y="24" fill="#7d8fa1" font-size="11" text-anchor="middle">전면 패널</text>
      <rect x="${pkg ? 170 : 200}" y="${pkg ? 80 : 95}" width="${pkg ? 250 : 140}" height="${pkg ? 100 : 70}" rx="8" fill="${pkg ? 'rgba(47,211,192,.08)' : 'none'}" stroke="${pkg ? '#2fd3c0' : 'none'}" stroke-dasharray="4 3"/>
      ${pkg ? '<text x="178" y="76" fill="#2fd3c0" font-size="11">한 패키지 기판</text>' : ''}
      <rect x="215" y="105" width="110" height="50" rx="6" fill="#2a3a52" stroke="#5aa8ff"/><text x="270" y="135" fill="#eaf1f6" font-size="13" font-weight="700" text-anchor="middle">스위치 ASIC</text>
      <line x1="325" y1="130" x2="${optX}" y2="130" stroke="#e76624" stroke-width="4" stroke-dasharray="6 4" class="el"/>
      <rect x="${optX}" y="${130 - 22}" width="${optW}" height="44" rx="6" fill="#123a36" stroke="#2fd3c0"/><text x="${optX + optW / 2}" y="134" fill="#eaf1f6" font-size="11" font-weight="700" text-anchor="middle">광 엔진</text>
      <path d="M${optX + optW} 130 C ${optX + optW + 60} 130, 820 ${i === 0 ? 130 : 190}, 870 ${i === 0 ? 130 : 190} L 900 ${i === 0 ? 130 : 190}" fill="none" stroke="#2fd3c0" stroke-width="3" stroke-dasharray="3 3" class="op"/>
      <text x="${(325 + optX) / 2}" y="120" fill="#e76624" font-size="12" font-weight="700" text-anchor="middle">전기 ${['수십 cm', '수 cm', '수 mm'][i]}</text>
      <text x="${Math.min(optX + optW + 70, 820)}" y="${i === 0 ? 120 : 182}" fill="#2fd3c0" font-size="12" text-anchor="middle">광섬유</text>
      ${pkg ? '<rect x="560" y="60" width="80" height="34" rx="6" fill="#2b1f12" stroke="#d28e05"/><text x="600" y="81" fill="#eaf1f6" font-size="11" text-anchor="middle">외부 레이저</text><path d="M600 94 C 600 110, 420 110, 406 116" fill="none" stroke="#d28e05" stroke-width="2" stroke-dasharray="3 3" class="op"/>' : ''}`;
    $('#evo-svg').innerHTML = s;
    $('#evo-txt').innerHTML = `<ul>${e.points.map(p => `<li>${p}</li>`).join('')}</ul><div class="vd">${e.verdict}</div>`;
  }
  $$('[data-evo]').forEach(b => b.addEventListener('click', () => drawEvo(+b.dataset.evo)));

  // ---- 퀴즈
  (function quiz() {
    const box = $('#quiz'); let right = 0, done = 0;
    box.innerHTML = C.quiz.map((q, i) => `<div class="card qz" data-q="${i}"><h3>Q${i + 1}. ${q.q}</h3><div class="opts">${q.a.map((a, j) => `<button data-a="${j}">${a}</button>`).join('')}</div><div class="exp" hidden></div></div>`).join('') + '<p class="qz-score" id="qz-score"></p>';
    box.addEventListener('click', e => {
      const b = e.target.closest('button[data-a]'); if (!b) return;
      const card = b.closest('.qz'), q = C.quiz[+card.dataset.q], ok = +b.dataset.a === q.c;
      card.querySelectorAll('button').forEach(x => { x.disabled = true; if (+x.dataset.a === q.c) x.classList.add('right'); });
      if (!ok) b.classList.add('wrong');
      const ex = card.querySelector('.exp'); ex.hidden = false; ex.innerHTML = `${ok ? '<b style="color:#4fe06a">✓ 정답</b>' : '<b style="color:#ff8384">✕ 오답</b>'} — ${q.e}`;
      done++; if (ok) right++;
      if (done === C.quiz.length) $('#qz-score').innerHTML = `${C.quiz.length}문제 중 <b>${right}</b>개 정답. <a href="#industry">02 산업 현황</a>으로 넘어가 보세요.`;
    });
  })();

  // 개념 → 트윈 바로가기 (모듈 시점)
  $$('[data-goto]').forEach(a => a.addEventListener('click', () => { pendingCam = a.dataset.goto; }));

  onShow.learn = () => { hero.start(); };

  // ================================================================= 02 · 산업 현황
  (function industry() {
    $('#timeline').innerHTML = C.timeline.map(t => `<div class="tl"><div class="d">${t.d}</div><div><b>${t.t}<span class="tg">${t.tag}</span></b><span>${t.s}</span></div></div>`).join('');
    $('#prod-tbl tbody').innerHTML = C.products.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
    $('#equip').innerHTML = C.equipment.map(e => `<div class="card" style="--c:${MCOL[e.mod]}"><span class="mods">SiPAX ${e.mod} 에 해당</span><h3>${e.title}</h3>
      <ul>${e.items.map(([a, b]) => `<li><b>${a}</b>${b}</li>`).join('')}</ul><div class="sp"><b>SiPAX ${e.mod}</b> · ${e.sipax}</div></div>`).join('');
    $('#chal-tbl tbody').innerHTML = C.challenges.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
    $('#korea').innerHTML = C.korea.map(k => `<div class="card"><h3>${k.t}</h3><p>${k.s}</p></div>`).join('');
    $('#src-list').innerHTML = C.sources.map(([t, u]) => `<li>${u ? `<a href="${u}" target="_blank" rel="noopener">${t}</a>` : t}</li>`).join('');
  })();
  onShow.industry = () => hero.stop();

  // ================================================================= 03 · 디지털 트윈
  const iframe = $('#twin3d');
  let tReady = false, tQueue = [], pendingCam = null;
  function t3(msg) { msg.sipax = 1; if (tReady) iframe.contentWindow.postMessage(msg, '*'); else tQueue.push(msg); }
  addEventListener('message', e => {
    if (e.data && e.data.sipax && e.data.cmd === 'ready' && e.source === iframe.contentWindow) {
      tReady = true; $('#vp-load').hidden = true;
      tQueue.forEach(m => iframe.contentWindow.postMessage(m, '*')); tQueue = [];
      pushHmi();
    }
    if (e.data && e.data.sipax && e.data.cmd === 'hmi' && e.source === iframe.contentWindow) openHmi(e.data.mod);
  });
  function ensure3D() { if (!iframe.getAttribute('src')) iframe.setAttribute('src', 'SiPAX_DigitalTwin.html?embed'); }

  $$('[data-mode]').forEach(b => b.addEventListener('click', () => {
    $('#stage-box').dataset.mode = b.dataset.mode;
    $$('.stage-bar [data-mode]').forEach(x => x.setAttribute('aria-pressed', x === b));
    if (b.dataset.mode !== '2d') ensure3D();
  }));
  $$('[data-cam]').forEach(b => b.addEventListener('click', () => t3({ cmd: 'view', name: b.dataset.cam })));
  $('#m2detail').addEventListener('click', () => { if ($('#stage-box').dataset.mode === '2d') $('[data-mode="3d"]').click(); else if ($('#stage-box').dataset.mode === 'both') $('[data-mode="3d"]').click(); t3({ cmd: 'm2twin' }); });

  const G = window.SiPAX_GAME;
  const game = new G.Game({ canvas: $('#game-cv'), onEvent: gEvent, onFinish: gFinish, onPhase: gPhase });
  game.dark = true;
  const STAGES = [
    { name: '자유 생산', text: '레시피를 직접 정해서 양품 3개를 만들어 보세요. 시편마다 비전 오차·잡음이 달라 같은 레시피도 결과가 조금씩 다릅니다.', preset: null },
    { name: '미션 1 · 고객 클레임: 전기가 안 통해요', text: '이 레시피로 만든 시편이 도통 검사에서 계속 떨어집니다. 공정을 돌려 보고 원인을 찾아 레시피를 고치세요.', preset: 'M1 저온 → 미접합·개방' },
    { name: '미션 2 · 단락 불량이 터졌다', text: '생산성을 높이려고 하중과 온도를 올렸더니 단락이 납니다. 적정 공정 창을 찾으세요.', preset: 'M1 과하중·고온 → 브리지·밀림' },
    { name: '미션 3 · 광 손실이 너무 커요', text: '정렬은 잘 되는데 광 손실이 기준을 넘습니다. 앞 공정에서 무슨 일이 있었는지 찾아보세요.', preset: 'M1 고온 장시간 → 휨 → M2 손실' },
    { name: '미션 4 · 정렬했는데 위치가 틀어져요', text: '정렬 직후엔 좋은데 최종 검사에서 위치가 벗어납니다.', preset: 'M2 접착제 과다·비대칭 → 위치 KPI 초과' },
    { name: '미션 5 · 열 시험 후 회복이 안 돼요', text: 'M3 열 사이클 뒤 광파워가 돌아오지 않습니다. 진짜 원인은 M3가 아닐 수도 있어요.', preset: 'M2 UV 부족 → M3 비가역 손실' },
    { name: '미션 6 · 열 평가에서 드리프트', text: '고온에서 광파워가 크게 떨어집니다. 원인을 찾아 고치세요.', preset: 'M1 저하중·단시간 → 보이드 → M3 드리프트' },
  ];
  const score = { pts: 0, good: 0, bad: 0, goal: 3 };
  let stage = 0, solved = false;
  $('#stage').innerHTML = STAGES.map((s, i) => `<option value="${i}">${s.name}</option>`).join('');
  $('#stage').addEventListener('change', e => setStage(+e.target.value));
  function setStage(i) {
    stage = i; solved = false;
    const s = STAGES[i];
    $('#m-kicker').textContent = s.name; $('#m-text').textContent = s.text;
    if (s.preset) setRecipe(L.PRESETS[s.preset]);
    score.goal = s.preset ? 1 : 3; hud(); $('#handle').hidden = true;
  }
  function hud() { $('#h-score').textContent = score.pts; $('#h-good').textContent = score.good; $('#h-bad').textContent = score.bad; $('#h-goal').textContent = score.goal; }

  function setSpeed(sp) { game.speed = sp; $$('[data-sp]').forEach(x => x.setAttribute('aria-pressed', +x.dataset.sp === sp)); }
  $$('[data-sp]').forEach(b => b.addEventListener('click', () => setSpeed(+b.dataset.sp)));
  $('#g-skip').addEventListener('click', () => { if (game.playing) { game.skip(); t3({ cmd: 'stop' }); } });

  const logEl = $('#glog');
  const t2s = t => t.toFixed(1).padStart(4, ' ') + 's';
  function log(html, cls) { const d = document.createElement('div'); if (cls) d.className = cls; d.innerHTML = html; logEl.appendChild(d); logEl.scrollTop = logEl.scrollHeight; }

  let cur = null, curMod = null, doneMods = new Set();
  const modLevel = (r, mod) => { const fs = r.verdict.findings.filter(f => f.mod === mod); return fs.some(f => f.level === 'ng') ? 'ng' : fs.length ? 'warn' : 'ok'; };
  function stepSet(st, cls, text) {
    const li = $(`#stepper [data-st="${st}"]`); if (!li) return;
    li.classList.remove('active', 'ok', 'warn', 'ng'); if (cls) li.classList.add(cls);
    if (text !== undefined && $('#st-' + st)) $('#st-' + st).textContent = text;
  }
  const modSummary = (r, mod) => {
    const { m1, m2, m3 } = r;
    if (mod === 'M1') return `접합률 ${fmt(m1.bondDeg * 100, 0)} % · 보이드 ${fmt(m1.voidPct, 1)} % · 휨 ${fmt(m1.warp, 1)} µm`;
    if (mod === 'M2') return m2.failed ? '신호를 찾지 못함' : `위치 오차 ${fmt(m2.finalErr)} µm · 손실 ${fmt(m2.il)} dB`;
    if (mod === 'M3') return m3.skipped ? '열 평가 생략 (M2 실패)' : `${m3.open ? '개방' : m3.short ? '단락' : '도통 정상'} · 회복 손실 ${fmt(m3.recovLoss)} dB`;
    return '';
  };
  const LV = { ok: '✓ ', warn: '△ ', ng: '✕ ' };
  function finishMod(mod) {
    if (!cur || !MODS[mod] || doneMods.has(mod)) return;
    doneMods.add(mod);
    const lv = modLevel(cur, mod);
    stepSet(mod, lv, LV[lv] + modSummary(cur, mod));
    t3({ cmd: 'flag', mod, level: lv });
  }
  function gPhase(seg, t) {
    log(`${t2s(t)} · ${seg.label}`);
    if (seg.mod !== curMod) {
      if (curMod && curMod !== 'PB') finishMod(curMod); else if (curMod === 'PB') stepSet('PB', 'ok');
      curMod = seg.mod;
      stepSet(seg.mod, 'active');
      if ($('#follow').checked && ['PB', 'M1', 'M2', 'M3'].includes(seg.mod)) t3({ cmd: 'run', key: seg.mod });
    }
  }
  function gEvent(e, t) {
    log(`${t2s(t)} · ⚠ <b>${e.mod} ${e.level === 'ng' ? '불량' : '주의'}: ${e.title}</b> — ${e.short}`, e.level);
    t3({ cmd: 'flag', mod: e.mod, level: e.level });
  }
  function startGame(force) {
    if (game.playing) return;
    if (eduOver() && force !== true) {
      if (curTab !== 'twin') location.hash = 'twin';
      const h = $('#handle'); h.hidden = false; h.className = 'handle';
      h.innerHTML = `<h3>⛔ E600 레시피 인터록 · 교육 모드 한도 초과</h3><p>접합 온도 ${state.bondTemp} ℃ / 하중 ${state.bondForce} N — 교육 모드 한도는 ≤ ${EDU.temp} ℃ · ≤ ${EDU.force} N입니다. 실물 장비라면 여기서 시작이 막힙니다.</p>
        <div class="opts"><button class="big" id="edu-go">트윈 전용으로 계속</button><button id="edu-fit">한도 안으로 낮추기</button></div>`;
      $('#edu-go').onclick = () => startGame(true);
      $('#edu-fit').onclick = () => { state.bondTemp = Math.min(state.bondTemp, EDU.temp); state.bondForce = Math.min(state.bondForce, EDU.force); changed(null); h.innerHTML += '<p>한도 안으로 낮췄습니다. 이 온도에서는 솔더가 녹지 않아 M1 미접합이 납니다 — 시연은 원리 확인용, 접합 실험은 트윈에서 하는 이유입니다.</p>'; };
      return;
    }
    if (curTab !== 'twin') location.hash = 'twin';
    logEl.innerHTML = ''; $('#handle').hidden = true;
    state.seed = 1 + Math.floor(Math.random() * 50); changed(null);
    cur = L.runLine(state); curMod = null; doneMods = new Set();
    ['PB', 'M1', 'M2', 'M3', 'OUT'].forEach(k => stepSet(k, null, k === 'PB' ? undefined : '-'));
    t3({ cmd: 'clear' });
    lockRecipes(true); $('#run').disabled = true; $('#run').textContent = '공정 진행 중…';
    log(`레시피: M1 ${state.bondTemp} ℃ · ${state.bondForce} N · ${state.holdSec} s / M2 접착제 ${state.glueNl} nL · UV ${state.uvIntensity}×${state.cureSec} / M3 ${state.tMax} ℃ × ${state.cycles}회 · 시편 #${state.seed}`);
    game.start(cur); tick();
  }
  $('#run').addEventListener('click', () => startGame());
  function tick() {
    if (game.sc) { $('#g-prog').style.width = (100 * Math.min(game.t / game.sc.T, 1)).toFixed(1) + '%'; $('#t-clock').textContent = `${game.t.toFixed(1)} / ${game.sc.T.toFixed(1)} s`; }
    if (game.playing) requestAnimationFrame(tick);
  }
  function gFinish(r) {
    stepSet('PB', 'ok'); ['M1', 'M2', 'M3'].forEach(finishMod);
    lockRecipes(false); $('#run').disabled = false; $('#run').textContent = '▶ 공정 시작';
    stepSet('OUT', r.verdict.pass ? 'ok' : 'ng', r.verdict.pass ? '✓ 양품 · 출하' : `✕ 불량 · 근본 원인 ${r.verdict.rootCause}`);
    if ($('#follow').checked) t3({ cmd: 'view', name: 'all' });
    addRecord(r, '트윈');
    const h = $('#handle'); h.hidden = false;
    if (r.verdict.pass) {
      score.good++; score.pts += 100; h.className = 'handle ok';
      let extra = '';
      if (STAGES[stage].preset && !solved) { solved = true; score.pts += 200; extra = '<p><b>미션 성공! +200</b> 원인을 찾아 레시피를 고쳤어요.</p>'; }
      h.innerHTML = `<h3>판정: 양품 · 출하 (+100)</h3>${extra}<p>광 손실 ${fmt(r.m2.il)} dB · 위치 오차 ${fmt(r.m2.finalErr)} µm · 회복 손실 ${r.m3.skipped ? '-' : fmt(r.m3.recovLoss)} dB</p>
        ${score.good >= score.goal ? '<p><b>생산 목표 달성!</b> 다른 미션에 도전해 보세요.</p>' : ''}
        <div class="opts"><button class="big" id="h-next">다음 시편 투입</button><button id="h-ana">04 분석에서 자세히</button></div>`;
      $('#h-next').onclick = () => startGame(); $('#h-ana').onclick = () => { location.hash = 'lab=run'; }; hud(); return;
    }
    score.bad++; score.pts -= 30; hud(); h.className = 'handle';
    const ng = r.verdict.findings.filter(f => f.level === 'ng');
    h.innerHTML = `<h3>판정: 불량 (−30) · 불량 처리</h3><p>검출: <b>${ng.map(f => `${f.mod} ${f.title}`).join(', ')}</b></p>
      <p><b>1단계.</b> 이 불량의 <b>근본 원인 공정</b>은? (맞히면 +50)</p>
      <div class="opts">${['M1', 'M2', 'M3'].map(m => `<button data-ans="${m}">${MODS[m]}</button>`).join('')}</div><div id="h-step2"></div>`;
    h.querySelectorAll('[data-ans]').forEach(b => b.onclick = () => answer(b.dataset.ans, r));
  }
  function answer(a, r) {
    const ok = a === r.verdict.rootCause;
    score.pts += ok ? 50 : -10; hud();
    $$('#handle [data-ans]').forEach(b => { b.disabled = true; if (b.dataset.ans === r.verdict.rootCause) b.style.borderColor = 'var(--good)'; if (b.dataset.ans === a && !ok) b.style.borderColor = 'var(--crit)'; });
    const ng = r.verdict.findings.filter(f => f.level === 'ng');
    $('#h-step2').innerHTML = `<p>${ok ? '<b style="color:#4fe06a">정답! +50</b>' : `<b style="color:#ff8384">아쉬워요 (−10)</b> 근본 원인은 <b>${MODS[r.verdict.rootCause]}</b>`}</p>
      ${ng.map(f => `<div class="f"><div class="t"><i style="background:${MCOL[f.mod]}">${f.mod}</i>${f.title}${f.from !== f.mod ? ` <small style="color:#ff8384">(원인: ${f.from})</small>` : ''}</div><div class="w">${f.why}</div><div class="x">개선: ${f.fix}</div></div>`).join('')}
      <p><b>2단계.</b> 불량 시편 처리</p>
      <div class="opts"><button class="big" id="h-fix">레시피 고치러 가기</button><button id="h-again">같은 레시피로 한 번 더</button><button id="h-ana">04 분석에서 원인 보기</button></div>`;
    $('#h-fix').onclick = () => flash(r.verdict.rootCause);
    $('#h-again').onclick = () => startGame();
    $('#h-ana').onclick = () => { location.hash = 'lab=run'; };
  }
  function flash(mod) {
    const host = $('#twin-side'); const fs = [...host.querySelectorAll('fieldset')][['M1', 'M2', 'M3'].indexOf(mod)];
    if (!fs) return; fs.scrollIntoView({ behavior: 'smooth', block: 'center' });
    fs.animate([{ boxShadow: '0 0 0 0 rgba(220,60,61,0)' }, { boxShadow: '0 0 0 5px rgba(220,60,61,.65)' }, { boxShadow: '0 0 0 0 rgba(220,60,61,0)' }], { duration: 900, iterations: 3 });
  }
  onShow.twin = () => {
    hero.stop();
    if ($('#stage-box').dataset.mode !== '2d') ensure3D();
    if (pendingCam) { t3({ cmd: 'view', name: pendingCam }); pendingCam = null; }
  };
  setStage(0);

  // ---- 전체화면 + HMI 공정 변수 패널
  // 3D 모듈 앞 HMI 모니터(또는 2D 라인의 모듈)를 누르면 그 모듈의 변수만 담은 레시피 패널이 시뮬레이션 화면 위에 뜬다.
  const stageBox = $('#stage-box'), hmiPop = $('#hmi-pop'), hmiRecipe = recipes.find(r => r.host.id === 'hmi-recipe');
  const HMI_SUB = { M1: '접합 온도·하중·시간·평행도·기판', M2: '비전·탐색·접착제·UV', M3: '열 평가 온도·사이클', ALL: '라인 HMI · 전체 레시피' };
  let hmiMod = null;
  function openHmi(mod) {
    if (!MODS[mod] && mod !== 'ALL') return;
    hmiMod = mod;
    hmiRecipe.host.querySelectorAll('fieldset').forEach(f => { f.hidden = mod !== 'ALL' && f.dataset.mod !== mod; });
    hmiRecipe.host.querySelector('.top').hidden = mod !== 'ALL';
    hmiRecipe.host.querySelector('.reset').hidden = mod !== 'ALL';
    $('#hmi-title').textContent = mod === 'ALL' ? '라인 HMI · 전체 레시피' : `${MODS[mod]} · HMI`;
    $('#hmi-title').style.color = MCOL[mod] || 'var(--accent)';
    $('#hmi-sub').textContent = HMI_SUB[mod];
    hmiPop.hidden = false; hmiResult();
    if (mod !== 'ALL') t3({ cmd: 'view', name: mod });
  }
  function closeHmi() { hmiPop.hidden = true; hmiMod = null; }
  function hmiResult() {
    if (hmiPop.hidden) return;
    const r = L.runLine(state), mod = hmiMod === 'ALL' ? null : hmiMod;
    const lv = mod ? modLevel(r, mod) : (r.verdict.pass ? 'ok' : 'ng');
    $('#hmi-res').innerHTML = `예상 (시편 #${state.seed}): <b class="lv-${lv}">${LV[lv]}${mod ? modSummary(r, mod) : r.verdict.pass ? '양품' : '불량 · 근본 원인 ' + r.verdict.rootCause}</b>`;
  }
  $('#hmi-close').addEventListener('click', closeHmi);
  $('#hmi-run').addEventListener('click', () => { closeHmi(); startGame(); });
  function pushHmi() {
    if (!tReady) return;
    const r = L.runLine(state), v = k => `${state[k]} ${varDef(k).u}`;
    const L3 = {
      M1: [`온도 ${v('bondTemp')} · 하중 ${v('bondForce')}`, `유지 ${v('holdSec')} · 평행도 ${v('planarity')}`, `기판 CTE ${v('subCte')}`],
      M2: [`비전 ${v('visionErr')} · 탐색 ${v('fineStep')}`, `접착제 ${v('glueNl')} · 비대칭 ${v('asymPct')}`, `UV ${state.uvIntensity} × ${state.cureSec} s${state.precomp ? ' · 선보정' : ''}`],
      M3: [`온도 ${state.tMin} ↔ ${state.tMax} ℃`, `열 사이클 ${v('cycles')}`, ''],
    };
    ['M1', 'M2', 'M3'].forEach(m => { const lv = modLevel(r, m); L3[m][3] = `예상: ${LV[lv]}${lv === 'ok' ? '양호' : lv === 'warn' ? '주의' : '불량'}`; t3({ cmd: 'hmi', mod: m, lines: L3[m], level: lv }); });
  }
  let hmiTimer = null;
  listeners.push(() => { hmiResult(); clearTimeout(hmiTimer); hmiTimer = setTimeout(pushHmi, 150); });
  // 2D 라인 캔버스에서 모듈 누르기 (line_game.js 의 장비 배치: M1 x190·w300, M2 x510·w320, M3 x850·w300, 위 205–아래 455, 캔버스 1200×640)
  $('#game-cv').addEventListener('click', e => {
    const cv = e.currentTarget, rc = cv.getBoundingClientRect(), sc = Math.min(rc.width / 1200, rc.height / 640);
    const x = (e.clientX - rc.left - (rc.width - 1200 * sc) / 2) / sc, y = (e.clientY - rc.top - (rc.height - 640 * sc) / 2) / sc;
    if (y < 205 || y > 455) return;
    const hit = [['M1', 190, 300], ['M2', 510, 320], ['M3', 850, 300]].find(([, x0, w]) => x >= x0 && x <= x0 + w);
    if (hit) openHmi(hit[0]);
  });
  // 전체화면: 브라우저 전체화면을 시도하고, 막혀 있으면(임베드 등) 화면을 꽉 채우는 모드로
  const handleEl = $('#handle'), handleHome = handleEl.parentNode;
  function setMax(on) {
    stageBox.classList.toggle('max', on); document.body.classList.toggle('stage-max', on);
    $('#fs-btn').textContent = on ? '✕ 전체화면 끝내기' : '⛶ 전체화면';
    if (on) stageBox.appendChild(handleEl); else handleHome.appendChild(handleEl);
    handleEl.classList.toggle('floating', on);
    if (on && stageBox.dataset.mode !== '2d') ensure3D();
    setTimeout(() => dispatchEvent(new Event('resize')), 60);
  }
  $('#fs-btn').addEventListener('click', () => {
    const on = !stageBox.classList.contains('max');
    if (on) { setMax(true); if (stageBox.requestFullscreen) stageBox.requestFullscreen().catch(() => {}); }
    else { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); setMax(false); }
  });
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && stageBox.classList.contains('max')) setMax(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape') { if (!hmiPop.hidden) closeHmi(); else if (stageBox.classList.contains('max') && !document.fullscreenElement) setMax(false); } });

  // ================================================================= 04 · 조건 실험·분석
  let sub = 'run';
  function setSub(k) {
    if (!['run', 'sweep', 'window', 'mc', 'doe', 'multi', 'log'].includes(k)) k = 'run';
    sub = k;
    $$('.subtabs [data-sub]').forEach(b => b.setAttribute('aria-selected', b.dataset.sub === k));
    $$('.sub').forEach(s => { s.hidden = s.id !== 'sub-' + k; });
    refreshLab();
  }
  $$('.subtabs [data-sub]').forEach(b => b.addEventListener('click', () => setSub(b.dataset.sub)));

  function refreshLab() {
    if (curTab !== 'lab') return;
    if (sub === 'run') renderRun(L.runLine(state));
    if (sub === 'sweep' && !swDone) runSweep();
    if (sub === 'window' && !pwDone) runWindow();
    if (sub === 'mc' && !mcDone) runMC();
    if (sub === 'log') renderRecords();
    if (subHooks[sub]) subHooks[sub]();
  }
  const subHooks = {};
  let swDone = false, pwDone = false, mcDone = false;
  listeners.push(() => {
    swDone = pwDone = mcDone = false;
    if (curTab === 'lab') {
      if (sub === 'run') renderRun(L.runLine(state));
      else if (sub === 'window') markWindow();
    }
  });
  onShow.lab = () => { hero.stop(); refreshLab(); };

  // ---- A. 단일 실행
  function tile(label, val, unit, spec, lv) {
    const t = { ok: '✓ 양호', warn: '△ 주의', ng: '✕ 불량' }[lv] || '';
    return `<div class="kpi ${lv || ''}"><span class="k-l">${label}</span><b>${val} <small>${unit}</small></b><span class="k-s">${spec}</span>${t ? `<span class="k-st">${t}</span>` : ''}</div>`;
  }
  const lvl = (bad, warn) => bad ? 'ng' : warn ? 'warn' : 'ok';
  function renderRun(r) {
    const { m1, m2, m3, verdict: v } = r;
    const vEl = $('#verdict'); vEl.classList.toggle('ng', !v.pass);
    $('#v-big').textContent = v.pass ? '✓ 양품' : '✕ 불량';
    const ng = v.findings.filter(f => f.level === 'ng');
    $('#v-sub').innerHTML = v.pass ? `모든 판정 기준 통과${v.findings.length ? ` · 주의 ${v.findings.length}건` : ''}. 시편 #${r.params.seed} · 광 결합 손실 ${fmt(m2.il)} dB · 최종 위치 오차 ${fmt(m2.finalErr)} µm`
      : `불량 ${ng.length}건 · <b>근본 원인 공정: ${MODS[v.rootCause]}</b><br>${ng.map(f => f.title).join(' · ')}`;
    $('#kpi-tiles').innerHTML = [
      tile('M1 접합률', fmt(m1.bondDeg * 100, 0), '%', `기준 ≥ ${S.bondDegMin * 100} %`, lvl(m1.bondDeg < S.bondDegMin)),
      tile('M1 보이드', fmt(m1.voidPct, 1), '%', `기준 ≤ ${S.voidMax} %`, lvl(m1.voidPct > S.voidMax)),
      tile('M1 휨', fmt(m1.warp, 1), 'µm', `주의 > ${S.warpWarn} · 불량 > ${S.warpMax}`, lvl(m1.warp > S.warpMax, m1.warp > S.warpWarn)),
      tile('M1 접촉 저항', m1.open ? '개방' : fmt(m1.rContact, 0), m1.open ? '' : 'mΩ', `기준 ≤ ${S.rMax} mΩ`, lvl(m1.open || m1.short || m1.rContact > S.rMax)),
      tile('M2 최종 위치 오차', m2.failed ? '실패' : fmt(m2.finalErr), m2.failed ? '' : 'µm', `KPI ≤ ±${S.kpi} µm`, lvl(m2.failed || m2.finalErr > S.kpi)),
      tile('M2 광 결합 손실', m2.failed ? '-' : fmt(m2.il), 'dB', `기준 ≤ ${S.ilMax} dB`, lvl(m2.failed || m2.il > S.ilMax)),
      tile('M2 UV 경화도', fmt(m2.cureDeg * 100, 0), '%', `주의 < ${S.cureMin * 100} %`, lvl(false, m2.cureDeg < S.cureMin)),
      tile('M3 승온 최대 감소', m3.skipped ? '-' : fmt(m3.maxDrop), 'dB', `기준 ≤ ${S.driftMax} dB`, m3.skipped ? 'ng' : lvl(m3.maxDrop > S.driftMax)),
      tile('M3 회복 안 되는 손실', m3.skipped ? '-' : fmt(m3.recovLoss), 'dB', `기준 ≤ ${S.recovMax} dB`, m3.skipped ? 'ng' : lvl(m3.recovLoss > S.recovMax)),
    ].join('');
    renderFlow(r); renderFindings(r); drawRunCharts(r);
  }
  function row(label, val, level) { return `<dt>${label}</dt><dd class="${level && level !== 'ok' ? level : ''}">${val}</dd>`; }
  function renderFlow(r) {
    const { m1, m2, m3 } = r;
    const head = mod => { const st = modLevel(r, mod); return `<div class="mod ${st === 'ok' ? '' : st}" style="--c:${MCOL[mod]}"><h3>${MODS[mod]}<span class="st ${st}">${{ ok: '✓ 양호', warn: '△ 주의', ng: '✕ 불량' }[st]}</span></h3><dl>`; };
    const hot = (t, on) => `<span class="${on ? 'hot' : ''}">${t}</span>`;
    $('#flow').innerHTML =
      head('M1') + row('접합률', fmt(m1.bondDeg * 100, 0) + ' %', lvl(m1.bondDeg < S.bondDegMin)) + row('보이드', fmt(m1.voidPct, 1) + ' %', lvl(m1.voidPct > S.voidMax)) +
        row('접합 중 밀림', fmt(m1.slip) + ' µm', lvl(m1.slip > S.slipMax)) + row('솔더 브리지 지수', fmt(m1.bridge), lvl(m1.short)) +
        row('휨', fmt(m1.warp, 1) + ' µm', lvl(m1.warp > S.warpMax, m1.warp > S.warpWarn)) + '</dl></div>' +
      `<div class="arrow"><b>→</b>${hot(`휨 ${fmt(m1.warp, 1)} µm → 초기 오차 ±${fmt(m2.m2p.visionErr, 0)} µm`, m1.warp > S.warpWarn)}${hot(`단면 기울기 ${fmt(m1.tiltDeg, 2)}° → 보정 불가 ${fmt(2 * m2.tiltLoss)} dB`, 2 * m2.tiltLoss > 0.5)}</div>` +
      head('M2') + (m2.failed ? row('정렬', '신호 못 찾음', 'ng') :
        row('정렬 직후 오차', fmt(m2.alignedErr) + ' µm') + row('경화 수축 이동', fmt(Math.hypot(m2.cureDy, m2.cureDz)) + ' µm') +
        row('최종 위치 오차', fmt(m2.finalErr) + ' µm', lvl(m2.finalErr > S.kpi)) + row('광 결합 손실', fmt(m2.il) + ' dB', lvl(m2.il > S.ilMax)) +
        row('측정 · 시간', `${m2.nMeas}회 · ${fmt(m2.timeSec, 1)} s`)) + '</dl></div>' +
      `<div class="arrow"><b>→</b>${hot(`경화도 ${fmt(m2.cureDeg * 100, 0)} % → 크리프 ${m3.skipped ? '-' : fmt(m3.creepPerCycle, 3)} µm/회`, m2.cureDeg < S.cureMin)}${hot(`접착제 ${r.params.glueNl} nL · 비대칭 ${r.params.asymPct} % → 열팽창 이동`, r.params.glueNl > 3 || r.params.asymPct > 30)}</div>` +
      head('M3') + row('도통 (A–B)', m3.open ? '개방' : '정상', lvl(m3.open)) + row('단락 (A–C)', m3.short ? '단락' : '없음', lvl(m3.short)) +
        (m3.skipped ? row('열 평가', '생략 (M2 실패)', 'ng') : row('PIC 온도 상승', fmt(m3.dT, 1) + ' K') + row('승온 중 최대 감소', fmt(m3.maxDrop) + ' dB', lvl(m3.maxDrop > S.driftMax)) +
          row('냉각 후 회복 손실', fmt(m3.recovLoss) + ' dB', lvl(m3.recovLoss > S.recovMax)) + row('누적 크리프', fmt(m3.creepTotal) + ' µm')) + '</dl></div>' +
      `<p class="flow-note">M1 → M3 직접 영향: 보이드 ${fmt(m1.voidPct, 1)} % → 열저항 ×${fmt(m1.thermalFactor)} (PIC가 더 뜨거워짐) · 휨 잔류응력 ×${fmt(m1.stress)} → 열 사이클 크리프 · 접합 상태 → 도통·단락</p>`;
  }
  function renderFindings(r) {
    const F = r.verdict.findings;
    $('#findings').innerHTML = F.length ? F.map(f => `<div class="f ${f.level}"><div class="t"><i style="background:${MCOL[f.mod]}">${f.mod}</i>${f.level === 'ng' ? '✕ 불량' : '△ 주의'} · ${f.title}${f.from !== f.mod ? ` <small style="color:#ff8384">(원인 공정: ${f.from})</small>` : ''}</div><div class="w">${f.why}</div><div class="x">개선: ${f.fix}</div></div>`).join('')
      : '<p class="note">판정 기준을 벗어난 항목이 없습니다.</p>';
  }
  function drawRunCharts(r) {
    const p = r.params;
    // M1 프로파일 (line_model 의 접합 조건으로 그린 개략 프로파일)
    const tRamp = 3 + (p.bondTemp - 25) / 60, tEnd = tRamp + p.holdSec + 6;
    const temp = t => t < tRamp ? 25 + (p.bondTemp - 25) * (t / tRamp) : t < tRamp + p.holdSec ? p.bondTemp : 25 + (p.bondTemp - 25) * Math.exp(-(t - tRamp - p.holdSec) / 1.8);
    const force = t => t < 1 ? 0 : t < 2 ? p.bondForce * (t - 1) : t < tRamp + p.holdSec ? p.bondForce : Math.max(0, p.bondForce * (1 - (t - tRamp - p.holdSec) / 0.5));
    const ts = []; for (let i = 0; i <= 160; i++) ts.push(tEnd * i / 160);
    V.line($('#c-m1t'), { height: 200, xLabel: '시간 (s)', xName: '시간', yUnit: '℃', yDomain: [0, Math.max(320, p.bondTemp + 20)],
      series: [{ name: '툴 온도', color: 'var(--s2)', points: ts.map(t => [t, temp(t)]) }],
      refs: [{ y: L.SOLDER_TM, label: `솔더 융점 ${L.SOLDER_TM} ℃`, cls: 'warn' }] });
    V.line($('#c-m1f'), { height: 200, xLabel: '시간 (s)', xName: '시간', yUnit: 'N', yDomain: [0, 52],
      series: [{ name: '본딩 하중', color: 'var(--s1)', points: ts.map(t => [t, force(t)]) }] });
    // M2 파워 판독 (단계별)
    const PH = [['spiral', '스파이럴', 'var(--s2)'], ['wide', '넓은 탐색', 'var(--s1)'], ['fine', '미세 탐색', 'var(--s3)'], ['hill', '힐클라이밍', 'var(--s4)']];
    const pts = r.m2.log.filter(e => e.P !== undefined);
    const idx = new Map(pts.map((e, i) => [e, i]));
    V.line($('#c-m2'), { height: 200, xLabel: '측정 순서', xName: '측정', yUnit: 'dBm', yDomain: [-60, 0],
      series: PH.map(([k, n, c]) => ({ name: n, color: c, dotsOnly: true, r: 3, points: pts.filter(e => e.phase === k).map(e => [idx.get(e), Math.max(e.P, -60)]) })),
      refs: r.m2.failed ? [] : [{ y: r.m2.P_released, label: `해제 후 ${fmt(r.m2.P_released)} dBm`, cls: 'acc' }] });
    // M3
    if (r.m3.skipped) { $('#c-m3').innerHTML = '<p class="note">M2 정렬 실패로 열 평가를 하지 않았습니다.</p>'; return; }
    const first = r.m3.steps.filter(s => s.cycle === 1), last = r.m3.steps.filter(s => s.cycle === p.cycles);
    const ser = [{ name: '1회차 (승온→냉각)', color: 'var(--s1)', points: first.map(s => [s.T, s.P]), dots: true, r: 3 }];
    if (p.cycles > 1) ser.push({ name: `${p.cycles}회차`, color: 'var(--s2)', points: last.map(s => [s.T, s.P]), dots: true, r: 3 });
    const allP = r.m3.steps.map(s => s.P); let y1 = Math.max(...allP) + 0.1, y0 = Math.min(...allP) - 0.1; if (y1 - y0 < 0.6) y0 = y1 - 0.6;
    V.line($('#c-m3'), { height: 200, xLabel: '온도 (℃)', xName: '온도', yUnit: 'dBm', yDomain: [y0, y1], xDomain: [Math.min(25, p.tMin ?? 25), p.tMax], series: ser,
      refs: [{ y: r.m3.P0 - S.driftMax, label: `기준: 시작 대비 −${S.driftMax} dB`, cls: 'crit' }] });
  }

  // ---- B. 민감도
  const EXPLAIN = {
    bondTemp: '온도가 솔더 융점(138 ℃)보다 충분히 높아야 젖음이 진행됩니다. 너무 높으면 열팽창 차이로 휨이 커져 M2에서 단면 기울기 손실이 생기고, 솔더가 물러져 브리지·밀림이 늘어납니다. → 합격률이 산 모양이면 그 사이가 공정 창입니다.',
    bondForce: '하중은 평행도 오차를 메우고 보이드를 짜냅니다. 지나치면 녹은 솔더가 옆 패드로 밀려 단락(브리지)과 밀림이 납니다.',
    holdSec: '유지 시간이 짧으면 접합이 덜 되고 보이드가 남습니다. 길면 휨이 조금씩 커집니다.',
    planarity: '툴 평행도 오차가 크면 접촉 면적이 줄어 접합률이 떨어집니다. 하중으로 일부 보상할 수 있습니다.',
    visionErr: '비전 초기 오차가 크면 스파이럴 탐색이 길어지고, 너무 크면 탐색 범위 밖이라 신호를 못 찾습니다 (정렬 실패).',
    fineStep: '미세 탐색 간격이 크면 최적점을 지나쳐 정렬 직후 오차가 커집니다. 작으면 정확하지만 측정 횟수가 늘어 시간이 깁니다.',
    glueNl: '접착제가 많을수록 경화 수축 이동과 열팽창 이동이 커집니다. 너무 적으면 고정력이 부족합니다.',
    asymPct: '좌우 도포가 비대칭이면 수축이 한쪽으로 쏠려 FAU가 옆으로 끌려갑니다.',
    uvIntensity: 'UV 선량(세기 × 시간)이 부족하면 덜 굳어 M3 열 사이클에서 접착부가 처집니다 (비가역 손실).',
    cureSec: 'UV 경화 시간도 선량을 결정합니다. 200 mJ/cm²에서 경화도 63 %, 400 mJ/cm² 이상이면 86 % 이상.',
    tMax: 'M3 최고 온도가 높을수록 열팽창·크리프가 커져 드리프트와 회복 손실이 늘어납니다.',
    subCte: '인터포저(기판) 열팽창계수가 실리콘 다이(2.6 ppm/K)와 멀수록 접합 후 냉각 때 휨이 커집니다 (Timoshenko 바이메탈 식). 유리 인터포저 3.46 ppm/K는 휨이 작고, 유기 기판(15–17 ppm/K)은 휨이 커서 M2 단면 기울기 손실·정렬 실패로 이어집니다.',
    tMin: '최저 온도를 낮추면 한 사이클의 온도 폭이 커져 접착부 크리프가 빨라집니다. GR-468식 −40↔85 ℃는 125 K 폭입니다.',
    cycles: '열 사이클이 반복될수록 크리프가 누적되어 냉각 후에도 회복되지 않는 손실이 늘어납니다.',
  };
  const keyOpts = ALLV.map(v => `<option value="${v.k}">${modOf(v.k)} · ${v.label} (${v.u})</option>`).join('');
  $('#sw-key').innerHTML = keyOpts; $('#pw-x').innerHTML = keyOpts; $('#pw-y').innerHTML = keyOpts;
  $('#pw-x').value = 'bondTemp'; $('#pw-y').value = 'bondForce';
  $('#sw-run').addEventListener('click', runSweep);
  ['#sw-key', '#sw-n', '#sw-s'].forEach(s => $(s).addEventListener('change', runSweep));
  function linspace(v, n) { const a = []; for (let i = 0; i < n; i++) { let x = v.min + (v.max - v.min) * i / (n - 1); x = Math.round(x / v.step) * v.step; a.push(+x.toFixed(3)); } return [...new Set(a)]; }
  function runSweep() {
    const k = $('#sw-key').value, v = varDef(k), vals = linspace(v, +$('#sw-n').value), ns = +$('#sw-s').value;
    $('#sw-run').disabled = true; $('#sw-run').textContent = '계산 중…';
    setTimeout(() => {
      const res = L.sweep(state, k, vals, ns);
      swDone = true; $('#sw-run').disabled = false; $('#sw-run').textContent = '민감도 분석 실행';
      V.bars($('#c-sw-pass'), { height: 210, yDomain: [0, 100], yLabel: '%', xLabel: `${v.label} (${v.u})`,
        bars: res.map(r => ({ label: String(r.v), value: r.passRate * 100, color: r.v === state[k] ? 'var(--s4)' : 'var(--s1)',
          tip: `<div class="tt-h">${v.label} ${r.v} ${v.u}${r.v === state[k] ? ' (현재)' : ''}</div>합격률 <b>${fmt(r.passRate * 100, 0)} %</b><br>광 손실 ${fmt(r.il)} dB · 위치 오차 ${fmt(r.finalErr)} µm` })) });
      V.line($('#c-sw-db'), { height: 210, xLabel: `${v.label} (${v.u})`, xName: v.label, yUnit: 'dB', yDomain: [0, Math.max(2, ...res.map(r => Math.min(r.il, 10)), ...res.map(r => r.recov)) * 1.1],
        series: [{ name: 'M2 광 결합 손실', color: 'var(--s1)', points: res.map(r => [r.v, Math.min(r.il, 10)]), dots: true },
                 { name: 'M3 회복 안 되는 손실', color: 'var(--s2)', points: res.map(r => [r.v, r.recov]), dots: true }],
        refs: [{ y: S.ilMax, label: `손실 기준 ${S.ilMax} dB`, cls: 'crit' }, { y: S.recovMax, label: `회복 기준 ${S.recovMax} dB`, cls: 'warn' }, { x: state[k], label: '현재', cls: 'acc' }] });
      V.line($('#c-sw-err'), { height: 210, xLabel: `${v.label} (${v.u})`, xName: v.label, yUnit: 'µm', yDomain: [0, Math.max(2, ...res.map(r => Math.min(r.finalErr, 10))) * 1.1],
        series: [{ name: '최종 위치 오차', color: 'var(--s3)', points: res.map(r => [r.v, Math.min(r.finalErr, 10)]), dots: true }],
        refs: [{ y: S.kpi, label: `KPI ±${S.kpi} µm`, cls: 'crit' }, { x: state[k], label: '현재', cls: 'acc' }] });
      const best = Math.max(...res.map(r => r.passRate));
      const good = res.filter(r => r.passRate >= best - 1e-9).map(r => r.v);
      const ok80 = res.filter(r => r.passRate >= 0.8).map(r => r.v);
      $('#sw-ins').innerHTML = `<b>${modOf(k)} · ${v.label}</b>: 합격률 최고 ${fmt(best * 100, 0)} % (구간 ${good[0]}${good.length > 1 ? '–' + good[good.length - 1] : ''} ${v.u}). ` +
        (ok80.length ? `합격률 80 % 이상 구간 <b>${ok80[0]} – ${ok80[ok80.length - 1]} ${v.u}</b>.` : '이 조건에서는 합격률 80 %를 넘는 구간이 없습니다 — 다른 변수도 함께 고쳐야 합니다.') +
        ` 현재 값 ${state[k]} ${v.u}. 나머지 변수는 왼쪽 실험 조건으로 고정, 구간마다 시편 ${ns}개.`;
      $('#sw-explain').innerHTML = `<p><b>${v.label}</b> — ${EXPLAIN[k] || ''}</p><p class="note">정렬 실패 시편은 광 손실 10 dB, 위치 오차 10 µm로 넣어 평균했습니다. 막대의 노란색은 현재 값 구간입니다.</p>`;
    }, 30);
  }

  // ---- C. 공정 창
  const ramp = (stops) => v => {
    v = Math.max(0, Math.min(1, v)); const n = stops.length - 1, i = Math.min(n - 1, Math.floor(v * n)), t = v * n - i;
    const a = stops[i], b = stops[i + 1], h = x => parseInt(x, 16);
    const c = [1, 3, 5].map(j => Math.round(h(a.substr(j, 2)) + (h(b.substr(j, 2)) - h(a.substr(j, 2))) * t));
    return `rgb(${c.join(',')})`;
  };
  const BLUE = ramp(['#0e3d7e', '#1757ac', '#2370cd', '#338ced', '#6aabf1', '#b6d5f8']);
  const ORANGE = ramp(['#4a1e08', '#7a3210', '#b04a17', '#e76624', '#f39a63', '#fbd2b4']);
  const METRIC = {
    pass: { label: '합격률', unit: '%', get: rs => 100 * rs.filter(r => r.verdict.pass).length / rs.length, dom: [0, 100], col: BLUE, good: v => v >= 80, goodTxt: '합격률 ≥ 80 %' },
    il: { label: 'M2 광 결합 손실', unit: 'dB', get: rs => avg(rs.map(r => Number.isFinite(r.m2.il) ? r.m2.il : 10)), dom: [0, 6], col: ORANGE, good: v => v <= S.ilMax, goodTxt: `손실 ≤ ${S.ilMax} dB` },
    err: { label: 'M2 최종 위치 오차', unit: 'µm', get: rs => avg(rs.map(r => r.m2.failed ? 10 : r.m2.finalErr)), dom: [0, 4], col: ORANGE, good: v => v <= S.kpi, goodTxt: `오차 ≤ ${S.kpi} µm` },
    recov: { label: 'M3 회복 안 되는 손실', unit: 'dB', get: rs => avg(rs.map(r => r.m3.skipped ? 0 : r.m3.recovLoss)), dom: [0, 1.5], col: ORANGE, good: v => v <= S.recovMax, goodTxt: `회복 손실 ≤ ${S.recovMax} dB` },
  };
  const avg = a => a.reduce((s, x) => s + x, 0) / a.length;
  let pw = null;
  $('#pw-run').addEventListener('click', runWindow);
  ['#pw-x', '#pw-y', '#pw-m', '#pw-n'].forEach(s => $(s).addEventListener('change', runWindow));
  function runWindow() {
    const xk = $('#pw-x').value, yk = $('#pw-y').value, mk = $('#pw-m').value, n = +$('#pw-n').value;
    if (xk === yk) { $('#pw-ins').textContent = '가로축과 세로축에 서로 다른 변수를 고르세요.'; return; }
    const xv = varDef(xk), yv = varDef(yk);
    const xs = linspace(xv, n), ys = linspace(yv, n), seeds = mk === 'pass' ? 4 : 3;
    $('#pw-run').disabled = true; $('#pw-run').textContent = '계산 중… 0 %';
    const cells = []; let j = 0;
    const step = () => {
      const t0 = performance.now();
      while (j < ys.length && performance.now() - t0 < 30) {
        xs.forEach((x, i) => {
          const rs = []; for (let s = 0; s < seeds; s++) rs.push(L.runLine(Object.assign({}, state, { [xk]: x, [yk]: ys[j], seed: 200 + s })));
          const val = METRIC[mk].get(rs);
          const pr = 100 * rs.filter(r => r.verdict.pass).length / rs.length;
          const ngs = {}; rs.forEach(r => r.verdict.findings.filter(f => f.level === 'ng').forEach(f => { ngs[f.title] = (ngs[f.title] || 0) + 1; }));
          const top = Object.entries(ngs).sort((a, b) => b[1] - a[1])[0];
          cells.push({ i, j, x, y: ys[j], value: val, tip: `<div class="tt-h">${xv.label} ${x} ${xv.u} · ${yv.label} ${ys[j]} ${yv.u}</div>${METRIC[mk].label} <b>${fmt(val, mk === 'pass' ? 0 : 2)} ${METRIC[mk].unit}</b><br>합격률 ${fmt(pr, 0)} % (시편 ${seeds}개)${top ? `<br>주요 불량: ${top[0]}` : ''}<br><small>누르면 이 조건 적용</small>` });
        });
        j++;
      }
      $('#pw-run').textContent = `계산 중… ${Math.round(100 * j / ys.length)} %`;
      if (j < ys.length) return setTimeout(step, 0);
      pw = { xk, yk, mk, xs, ys, cells, seeds }; pwDone = true;
      $('#pw-run').disabled = false; $('#pw-run').textContent = '공정 창 계산';
      drawWindow();
    };
    step();
  }
  const nearest = (arr, v) => arr.reduce((b, x, i) => Math.abs(x - v) < Math.abs(arr[b] - v) ? i : b, 0);
  function drawWindow() {
    if (!pw) return;
    const m = METRIC[pw.mk], xv = varDef(pw.xk), yv = varDef(pw.yk);
    const norm = v => (v - m.dom[0]) / (m.dom[1] - m.dom[0]);
    V.heatmap($('#c-pw'), { height: 420, xLabel: `${xv.label} (${xv.u}) →`, yLabel: `↑ ${yv.label} (${yv.u})`, xVals: pw.xs, yVals: pw.ys,
      cells: pw.cells, color: v => m.col(norm(v)), mark: { fi: nearest(pw.xs, state[pw.xk]), fj: nearest(pw.ys, state[pw.yk]) },
      onClick: c => { state[pw.xk] = c.x; state[pw.yk] = c.y; changed(null); pwDone = true; setTimeout(drawWindow, 120); } });
    $('#pw-title').textContent = `공정 창 · ${m.label} (${modOf(pw.xk)} ${xv.label} × ${modOf(pw.yk)} ${yv.label})`;
    $('#pw-ramp').innerHTML = `<span>${m.dom[0]}${m.unit}</span><i style="background:linear-gradient(90deg,${[0, .2, .4, .6, .8, 1].map(t => m.col(t)).join(',')})"></i><span>${m.dom[1]}${m.unit}${pw.mk === 'pass' ? '' : ' 이상'}</span><span style="margin-left:auto">◯ 현재 레시피 · 칸마다 시편 ${pw.seeds}개 평균</span>`;
    const goodN = pw.cells.filter(c => m.good(c.value)).length;
    const curC = pw.cells.find(c => c.i === nearest(pw.xs, state[pw.xk]) && c.j === nearest(pw.ys, state[pw.yk]));
    $('#pw-ins').innerHTML = `${m.goodTxt}인 영역: 전체의 <b>${fmt(100 * goodN / pw.cells.length, 0)} %</b>. 현재 레시피 근처 칸: ${m.label} <b>${curC ? fmt(curC.value, pw.mk === 'pass' ? 0 : 2) : '-'} ${m.unit}</b>. ` +
      `넓고 밝은${pw.mk === 'pass' ? '' : '(손실 지표는 어두운)'} 영역의 가운데를 고르면 산포가 있어도 안정적인 '강건한' 레시피가 됩니다. 나머지 변수는 왼쪽 조건으로 고정.`;
  }
  function markWindow() { if (pw && sub === 'window') drawWindow(); }

  // ---- D. 몬테카를로
  $('#mc-run').addEventListener('click', runMC);
  $('#mc-n').addEventListener('change', runMC);
  $('#mc-noise').addEventListener('change', runMC);
  function runMC() {
    const N = +$('#mc-n').value;
    $('#mc-run').disabled = true; $('#mc-run').textContent = '계산 중…';
    setTimeout(() => {
      const rs = []; const noise = $('#mc-noise').checked;
      for (let s = 1; s <= N; s++) rs.push(L.runLine(Object.assign({}, state, { seed: s, procNoise: noise })));
      mcDone = true; $('#mc-run').disabled = false; $('#mc-run').textContent = '수율 시뮬레이션 실행';
      const ok = rs.filter(r => !r.m2.failed);
      const errs = ok.map(r => r.m2.finalErr), ils = ok.map(r => r.m2.il);
      const sd = a => { const m = avg(a); return Math.sqrt(avg(a.map(x => (x - m) ** 2))); };
      const cpk = (a, usl) => a.length > 1 && sd(a) > 0 ? (usl - avg(a)) / (3 * sd(a)) : NaN;
      const y = rs.filter(r => r.verdict.pass).length / N;
      const ce = cpk(errs, S.kpi), ci = cpk(ils, S.ilMax);
      const cl = v => !Number.isFinite(v) ? '' : v >= 1.33 ? 'ok' : v >= 1 ? 'warn' : 'ng';
      $('#mc-kpi').innerHTML = [
        tile('수율 (양품률)', fmt(y * 100, 1), '%', `${N}개 중 양품 ${Math.round(y * N)}개`, y >= 0.9 ? 'ok' : y >= 0.7 ? 'warn' : 'ng'),
        tile('위치 오차 평균 ± σ', ok.length ? `${fmt(avg(errs))} ± ${fmt(sd(errs))}` : '-', 'µm', `KPI ±${S.kpi} µm`),
        tile('위치 오차 Cpk', fmt(ce), '', 'Cpk = (USL − 평균) / 3σ · ≥ 1.33 양호', cl(ce)),
        tile('광 손실 평균 ± σ', ok.length ? `${fmt(avg(ils))} ± ${fmt(sd(ils))}` : '-', 'dB', `기준 ${S.ilMax} dB`),
        tile('광 손실 Cpk', fmt(ci), '', '≥ 1.33 양호 · 1.0–1.33 주의', cl(ci)),
        tile('정렬 실패', String(N - ok.length), '개', '신호를 찾지 못한 시편', N - ok.length ? 'ng' : 'ok'),
      ].join('');
      V.histogram($('#c-mc-err'), { height: 220, values: errs, bins: 18, domain: [0, Math.max(2, ...errs) * 1.02], limit: S.kpi, limitLabel: `KPI ${S.kpi} µm`, unit: 'µm', dec: 2, color: 'var(--s1)', yLabel: '시편 수' });
      V.histogram($('#c-mc-il'), { height: 220, values: ils, bins: 18, domain: [0, Math.max(2.5, ...ils) * 1.02], limit: S.ilMax, limitLabel: `기준 ${S.ilMax} dB`, unit: 'dB', dec: 2, color: 'var(--s3)', yLabel: '시편 수' });
      const cnt = {}; rs.forEach(r => r.verdict.findings.filter(f => f.level === 'ng').forEach(f => { const k = `${f.mod} ${f.title}`; cnt[k] = (cnt[k] || 0) + 1; }));
      const par = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 8);
      if (par.length) V.bars($('#c-mc-par'), { height: 220, showValues: true, yLabel: '건', pad: { b: 58 }, maxLabels: 8,
        bars: par.map(([k, c]) => ({ label: k.length > 9 ? k.slice(0, 9) + '…' : k, value: c, color: MCOL[k.slice(0, 2)], tip: `<div class="tt-h">${k}</div><b>${c}</b>건 (${fmt(100 * c / N, 0)} % 시편)` })) });
      else $('#c-mc-par').innerHTML = '<p class="note">불량이 하나도 없습니다.</p>';
      const root = { M1: 0, M2: 0, M3: 0 }; rs.forEach(r => { if (!r.verdict.pass) root[r.verdict.rootCause]++; });
      V.bars($('#c-mc-root'), { height: 220, showValues: true, yLabel: '시편', yDomain: [0, Math.max(1, ...Object.values(root)) * 1.2],
        bars: Object.entries(root).map(([m, c]) => ({ label: MODS[m], value: c, color: MCOL[m], tip: `<div class="tt-h">${MODS[m]}</div>근본 원인인 불량 시편 <b>${c}</b>개` })) });
    }, 30);
  }

  // ---- E. 실험 기록
  const RKEY = 'sipax-studio-records-v1';
  let recs = []; try { recs = JSON.parse(localStorage.getItem(RKEY) || '[]'); } catch (e) { recs = []; }
  const diffOf = p => ALLV.filter(v => p[v.k] !== L.DEFAULTS[v.k]).map(v => `${v.label} ${p[v.k]}${v.u}`).concat(p.precomp ? ['선보정'] : []).join(', ') || '기본 레시피';
  function addRecord(r, src) {
    recs.push({ id: (recs.length ? recs[recs.length - 1].id : 0) + 1, time: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }), src,
      params: Object.assign({}, r.params), pass: r.verdict.pass, root: r.verdict.rootCause, il: Number.isFinite(r.m2.il) ? +r.m2.il.toFixed(3) : null,
      err: r.m2.failed ? null : +r.m2.finalErr.toFixed(3), recov: r.m3.skipped ? null : +r.m3.recovLoss.toFixed(3),
      ng: r.verdict.findings.filter(f => f.level === 'ng').map(f => f.title).join(' · ') });
    if (recs.length > 200) recs.shift();
    try { localStorage.setItem(RKEY, JSON.stringify(recs)); } catch (e) { /* 저장 공간 없음: 화면 기록만 유지 */ }
    $('#rec-cnt').textContent = recs.length;
    if (curTab === 'lab' && sub === 'log') renderRecords();
  }
  $('#rec-cnt').textContent = recs.length;
  $('#rec-save').addEventListener('click', () => { addRecord(L.runLine(state), '실험실'); const b = $('#rec-save'); b.textContent = '✓ 저장됨'; setTimeout(() => { b.textContent = '＋ 이 조건을 실험 기록에 저장'; }, 1200); });
  function renderRecords() {
    const tb = $('#rec-tbl tbody');
    tb.innerHTML = recs.length ? recs.slice().reverse().map(r => `<tr data-id="${r.id}"><td>${r.id}</td><td>${r.time}</td><td>${r.src}</td><td>${diffOf(r.params)} · 시편 #${r.params.seed}</td>
      <td>${r.pass ? '<span class="st ok">✓ 양품</span>' : `<span class="st ng" title="${r.ng}">✕ 불량</span>`}</td><td>${r.root || '-'}</td><td>${r.il ?? '실패'}</td><td>${r.err ?? '-'}</td><td>${r.recov ?? '-'}</td></tr>`).join('')
      : '<tr><td colspan="9" style="text-align:center;color:var(--muted)">아직 기록이 없습니다. 왼쪽 ‘저장’을 누르거나 03 디지털 트윈에서 공정을 돌려 보세요.</td></tr>';
    const pts = recs.filter(r => r.il !== null);
    if (pts.length) V.line($('#c-rec'), { height: 200, xLabel: '실험 번호', xName: '실험', yUnit: 'dB', xDomain: [Math.min(...pts.map(r => r.id)) - 0.5, Math.max(...pts.map(r => r.id)) + 0.5],
      yDomain: [0, Math.max(2, ...pts.map(r => r.il)) * 1.1], xTicks: pts.length <= 20 ? pts.map(r => r.id) : undefined,
      series: [{ name: '광 결합 손실', color: 'var(--s1)', points: pts.map(r => [r.id, r.il, r.pass ? 'var(--good)' : 'var(--crit)']), dotsOnly: true, r: 5 }],
      refs: [{ y: S.ilMax, label: `기준 ${S.ilMax} dB`, cls: 'crit' }] });
    else $('#c-rec').innerHTML = '<p class="note">기록된 실험이 없습니다.</p>';
  }
  $('#rec-tbl tbody').addEventListener('click', e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr) return;
    const r = recs.find(x => x.id === +tr.dataset.id); if (!r) return;
    Object.assign(state, r.params); changed(null); setSub('run');
  });
  $('#rec-clear').addEventListener('click', () => { recs = []; localStorage.removeItem(RKEY); $('#rec-cnt').textContent = 0; renderRecords(); });
  $('#rec-csv').addEventListener('click', () => {
    const head = ['id', 'time', 'source', ...ALLV.map(v => `${v.k}(${v.u})`), 'precomp', 'seed', 'pass', 'root_cause', 'il_dB', 'final_err_um', 'recov_dB', 'defects'];
    const rows = recs.map(r => [r.id, r.time, r.src, ...ALLV.map(v => r.params[v.k]), r.params.precomp ? 1 : 0, r.params.seed, r.pass ? 1 : 0, r.root || '', r.il ?? '', r.err ?? '', r.recov ?? '', `"${(r.ng || '').replace(/"/g, '""')}"`]);
    const csv = '﻿' + [head, ...rows].map(x => x.join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'SiPAX_실험기록.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // ================================================================= 시작
  drawTIR(); drawCoupling(); drawEvo(2);
  let rsz = null;
  addEventListener('resize', () => { clearTimeout(rsz); rsz = setTimeout(() => { drawCoupling(); if (curTab === 'lab') { swDone = mcDone = false; refreshLab(); if (sub === 'window') drawWindow(); } }, 200); });
  window.STUDIO = { L, M2, C, V, $, $$, fmt, state, changed, setRecipe, listeners, onShow, subHooks, setSub, showTab, addRecord, tile, lvl, MODS, MCOL, ALLV, varDef, modOf, EDU,
    t3, startGame, setSpeed, get curTab() { return curTab; }, get sub() { return sub; }, invalidate() { swDone = pwDone = mcDone = false; } };
  // 다른 스크립트(control/verify/extras)가 onShow·subHooks 를 등록한 뒤 첫 화면을 띄운다
  document.addEventListener('DOMContentLoaded', route);
})();
