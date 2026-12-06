/* =====================================================================
 * SiPAX 실습 스튜디오 · 가벼운 SVG 차트 (외부 라이브러리 없이 오프라인 동작)
 * ---------------------------------------------------------------------
 * 규칙: 축은 하나(이중 축 금지), 얇은 선 2px, 마커 ≥ 8px, 막대 끝 4px 라운드,
 *       격자·축은 흐리게, 모든 마크에 hover 툴팁, 계열 ≥ 2개면 범례.
 * 색은 CSS 변수(--s1 …)로 받아 다크 테마에서 한 곳에서 관리한다.
 * ===================================================================== */
(function (global) {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  const fmt = (v, d) => {
    if (!Number.isFinite(v)) return '∞';
    if (d !== undefined) return v.toFixed(d);
    if (Math.abs(v - Math.round(v)) < 1e-9) return String(Math.round(v));
    const a = Math.abs(v);
    return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? +v.toFixed(2) + '' : +v.toFixed(3) + '';
  };
  function niceTicks(lo, hi, n = 5) {
    if (!(hi > lo)) { hi = lo + 1; }
    const span = hi - lo, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => span / s <= n) || 10 * mag;
    const t = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) t.push(+v.toFixed(10));
    return t;
  }

  // ---------------------------------------------------------------- 툴팁 (문서에 하나)
  let tip;
  function tooltip() {
    if (tip) return tip;
    tip = document.createElement('div'); tip.className = 'viz-tip'; tip.hidden = true;
    document.body.appendChild(tip); return tip;
  }
  function showTip(evt, html) {
    const t = tooltip(); t.innerHTML = html; t.hidden = false;
    const pad = 14, r = t.getBoundingClientRect();
    let x = evt.clientX + pad, y = evt.clientY + pad;
    if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - pad;
    if (y + r.height > innerHeight - 8) y = evt.clientY - r.height - pad;
    t.style.left = x + 'px'; t.style.top = y + 'px';
  }
  function hideTip() { if (tip) tip.hidden = true; }

  // ---------------------------------------------------------------- 공통 프레임
  function frame(host, o) {
    host.innerHTML = '';
    const W = o.width || host.clientWidth || 480, H = o.height || 240;
    const P = Object.assign({ l: 48, r: 16, t: 14, b: 38 }, o.pad || {});
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', class: 'viz', role: 'img', 'aria-label': o.title || '' }, host);
    const xs = o.xType === 'band' ? null : (v => P.l + (W - P.l - P.r) * (v - o.x0) / ((o.x1 - o.x0) || 1));
    const ys = v => P.t + (H - P.t - P.b) * (1 - (v - o.y0) / ((o.y1 - o.y0) || 1));
    const g = el('g', {}, svg);
    // 격자 + y 눈금
    (o.yTicks || niceTicks(o.y0, o.y1, 4)).forEach(v => {
      if (v < o.y0 - 1e-9 || v > o.y1 + 1e-9) return;
      el('line', { x1: P.l, x2: W - P.r, y1: ys(v), y2: ys(v), class: 'grid' }, g);
      el('text', { x: P.l - 6, y: ys(v) + 4, class: 'tick', 'text-anchor': 'end' }, g).textContent = o.yFmt ? o.yFmt(v) : fmt(v);
    });
    if (xs) (o.xTicks || niceTicks(o.x0, o.x1, 6)).forEach(v => {
      if (v < o.x0 - 1e-9 || v > o.x1 + 1e-9) return;
      el('text', { x: xs(v), y: H - P.b + 16, class: 'tick', 'text-anchor': 'middle' }, g).textContent = o.xFmt ? o.xFmt(v) : fmt(v);
    });
    el('line', { x1: P.l, x2: W - P.r, y1: H - P.b, y2: H - P.b, class: 'axis' }, g);
    if (o.xLabel) el('text', { x: W - P.r, y: H - 6, class: 'alabel', 'text-anchor': 'end' }, g).textContent = o.xLabel;
    if (o.yLabel) el('text', { x: P.l, y: P.t - 2 < 10 ? 10 : P.t - 2, class: 'alabel' }, g).textContent = o.yLabel;
    return { svg, g, W, H, P, xs, ys };
  }
  function refLines(f, o) {
    (o.refs || []).forEach(r => {
      if (r.y !== undefined && r.y >= o.y0 && r.y <= o.y1) {
        el('line', { x1: f.P.l, x2: f.W - f.P.r, y1: f.ys(r.y), y2: f.ys(r.y), class: 'ref ' + (r.cls || '') }, f.g);
        el('text', { x: f.W - f.P.r - 4, y: f.ys(r.y) - 5, class: 'reflabel', 'text-anchor': 'end' }, f.g).textContent = r.label || '';
      }
      if (r.x !== undefined && f.xs && r.x >= o.x0 && r.x <= o.x1) {
        el('line', { x1: f.xs(r.x), x2: f.xs(r.x), y1: f.P.t, y2: f.H - f.P.b, class: 'ref ' + (r.cls || '') }, f.g);
        el('text', { x: f.xs(r.x) + 4, y: f.P.t + 10, class: 'reflabel' }, f.g).textContent = r.label || '';
      }
    });
  }
  function legend(host, series) {
    if (series.length < 2) return;
    const d = document.createElement('div'); d.className = 'viz-legend';
    d.innerHTML = series.map(s => `<span><i style="background:${s.color}${s.dash ? ';height:2px;border-top:2px dashed ' + s.color + ';background:none' : ''}"></i>${s.name}</span>`).join('');
    host.appendChild(d);
  }
  function extent(arr, pad = 0.06) {
    let lo = Math.min(...arr), hi = Math.max(...arr);
    if (!Number.isFinite(lo)) { lo = 0; hi = 1; }
    if (hi - lo < 1e-9) { lo -= 0.5; hi += 0.5; }
    const p = (hi - lo) * pad; return [lo - p, hi + p];
  }

  // ---------------------------------------------------------------- 선 그래프 (crosshair + 툴팁)
  /** series: [{name, color, points:[[x,y],...], dash, dots}] */
  function line(host, o) {
    const all = o.series.flatMap(s => s.points);
    const [x0, x1] = o.xDomain || extent(all.map(p => p[0]), 0);
    const [y0, y1] = o.yDomain || extent(all.map(p => p[1]));
    Object.assign(o, { x0, x1, y0, y1 });
    const f = frame(host, o);
    refLines(f, o);
    o.series.forEach(s => {
      if (!s.points.length) return;
      if (!s.dotsOnly) el('path', { d: s.points.map((p, i) => (i ? 'L' : 'M') + f.xs(p[0]).toFixed(1) + ',' + f.ys(p[1]).toFixed(1)).join(''),
        class: 'ln', stroke: s.color, 'stroke-dasharray': s.dash ? '5 4' : 'none' }, f.g);
      if (s.dots || s.dotsOnly) s.points.forEach(p => el('circle', { cx: f.xs(p[0]), cy: f.ys(p[1]), r: s.r || 4, fill: p[2] || s.color, class: 'dot' }, f.g));
    });
    // crosshair
    const cross = el('line', { y1: f.P.t, y2: f.H - f.P.b, class: 'cross', visibility: 'hidden' }, f.g);
    const marks = o.series.map(s => el('circle', { r: 5, fill: s.color, class: 'hov', visibility: 'hidden' }, f.g));
    const hit = el('rect', { x: f.P.l, y: f.P.t, width: f.W - f.P.l - f.P.r, height: f.H - f.P.t - f.P.b, fill: 'transparent' }, f.g);
    hit.addEventListener('mousemove', e => {
      const r = f.svg.getBoundingClientRect(), sx = (e.clientX - r.left) * f.W / r.width;
      const xv = x0 + (sx - f.P.l) / (f.W - f.P.l - f.P.r) * (x1 - x0);
      let rows = [], xs = null;
      o.series.forEach((s, i) => {
        if (!s.points.length) { marks[i].setAttribute('visibility', 'hidden'); return; }
        let best = s.points[0];
        for (const p of s.points) if (Math.abs(p[0] - xv) < Math.abs(best[0] - xv)) best = p;
        xs = xs === null ? best[0] : xs;
        marks[i].setAttribute('cx', f.xs(best[0])); marks[i].setAttribute('cy', f.ys(best[1])); marks[i].setAttribute('visibility', 'visible');
        rows.push(`<div><i style="background:${s.color}"></i>${s.name} <b>${(o.yFmt || fmt)(best[1])}</b>${o.yUnit ? ' ' + o.yUnit : ''}</div>`);
      });
      cross.setAttribute('x1', f.xs(xs)); cross.setAttribute('x2', f.xs(xs)); cross.setAttribute('visibility', 'visible');
      showTip(e, `<div class="tt-h">${o.xName || o.xLabel || 'x'}: ${(o.xFmt || fmt)(xs)}</div>${rows.join('')}`);
    });
    hit.addEventListener('mouseleave', () => { cross.setAttribute('visibility', 'hidden'); marks.forEach(m => m.setAttribute('visibility', 'hidden')); hideTip(); });
    legend(host, o.series);
    return f;
  }

  // ---------------------------------------------------------------- 막대 (범주형 또는 수치 x)
  /** bars: [{label, value, color, tip}] */
  function bars(host, o) {
    const n = o.bars.length;
    const vmin = Math.min(0, ...o.bars.map(b => b.value)), vmax = Math.max(0, ...o.bars.map(b => b.value));
    const y0 = o.yDomain ? o.yDomain[0] : vmin < 0 ? vmin * 1.15 : 0;
    const y1 = o.yDomain ? o.yDomain[1] : vmax * 1.12 || (vmin < 0 ? Math.abs(vmin) * 0.1 : 1);
    Object.assign(o, { y0, y1, xType: 'band' });
    const f = frame(host, o);
    const bw = (f.W - f.P.l - f.P.r) / n, gap = Math.max(2, bw * (o.gap || 0.28));
    refLines(f, o);
    o.bars.forEach((b, i) => {
      const x = f.P.l + i * bw + gap / 2, w = bw - gap, neg = b.value < 0, yb = f.ys(0), yTop = f.ys(b.value);
      const h = Math.abs(yb - yTop), rr = Math.min(4, w / 2, h), s = neg ? -1 : 1;   // 데이터 끝(0에서 먼 쪽)만 둥글게
      const d = `M${x},${yb} V${yTop + s * rr} Q${x},${yTop} ${x + rr},${yTop} H${x + w - rr} Q${x + w},${yTop} ${x + w},${yTop + s * rr} V${yb} Z`;
      const p = el('path', { d, fill: b.color || 'var(--s1)', class: 'bar' + (b.cls ? ' ' + b.cls : '') }, f.g);
      if (o.showValues) el('text', { x: x + w / 2, y: neg ? yTop + 14 : yTop - 5, class: 'vlabel', 'text-anchor': 'middle' }, f.g).textContent = b.valueLabel || fmt(b.value);
      const every = Math.ceil(n / (o.maxLabels || 12));
      if (i % every === 0) el('text', { x: x + w / 2, y: f.H - f.P.b + 16, class: 'tick', 'text-anchor': 'middle' }, f.g).textContent = b.label;
      const hit = el('rect', { x: f.P.l + i * bw, y: f.P.t, width: bw, height: f.H - f.P.t - f.P.b, fill: 'transparent' }, f.g);
      hit.addEventListener('mousemove', e => { p.classList.add('on'); showTip(e, b.tip || `<div class="tt-h">${b.label}</div><b>${fmt(b.value)}</b>`); });
      hit.addEventListener('mouseleave', () => { p.classList.remove('on'); hideTip(); });
    });
    return f;
  }

  // ---------------------------------------------------------------- 히스토그램
  function histogram(host, o) {
    const v = o.values.filter(Number.isFinite);
    const lo = o.domain ? o.domain[0] : Math.min(...v), hi = o.domain ? o.domain[1] : Math.max(...v);
    const nb = o.bins || 16, w = (hi - lo) / nb || 1;
    const counts = new Array(nb).fill(0);
    v.forEach(x => { const i = Math.min(nb - 1, Math.max(0, Math.floor((x - lo) / w))); counts[i]++; });
    const items = counts.map((c, i) => {
      const a = lo + i * w, b = a + w;
      const bad = o.limit !== undefined && (o.limitDir === 'below' ? b <= o.limit + 1e-9 : a >= o.limit - 1e-9);
      return { label: fmt(a, o.dec), value: c, color: bad ? 'var(--crit)' : (o.color || 'var(--s1)'),
        tip: `<div class="tt-h">${fmt(a, o.dec)} – ${fmt(b, o.dec)} ${o.unit || ''}</div>시편 <b>${c}</b>개${bad ? ' · <span style="color:var(--crit)">기준 초과</span>' : ''}` };
    });
    const f = bars(host, Object.assign({}, o, { bars: items, gap: 0.08, maxLabels: 8 }));
    if (o.limit !== undefined && o.limit >= lo && o.limit <= hi) {
      const x = f.P.l + (f.W - f.P.l - f.P.r) * (o.limit - lo) / (hi - lo);
      el('line', { x1: x, x2: x, y1: f.P.t, y2: f.H - f.P.b, class: 'ref crit' }, f.g);
      el('text', { x: x + 4, y: f.P.t + 10, class: 'reflabel' }, f.g).textContent = o.limitLabel || '기준';
    }
    return f;
  }

  // ---------------------------------------------------------------- 히트맵 (공정 창)
  /** cells: [{i,j,value,tip}] (i: x 인덱스, j: y 인덱스), xs/ys: 축 값 배열, color(v)->css */
  function heatmap(host, o) {
    const nx = o.xVals.length, ny = o.yVals.length;
    Object.assign(o, { xType: 'band', y0: 0, y1: 1, yTicks: [] });
    const f = frame(host, Object.assign({}, o, { pad: Object.assign({ l: 56, b: 40 }, o.pad || {}) }));
    const cw = (f.W - f.P.l - f.P.r) / nx, ch = (f.H - f.P.t - f.P.b) / ny;
    o.cells.forEach(c => {
      const x = f.P.l + c.i * cw, y = f.P.t + (ny - 1 - c.j) * ch;
      const r = el('rect', { x: x + 1, y: y + 1, width: Math.max(cw - 2, 1), height: Math.max(ch - 2, 1), rx: 2, fill: o.color(c.value), class: 'cell' }, f.g);
      r.addEventListener('mousemove', e => { r.classList.add('on'); showTip(e, c.tip); });
      r.addEventListener('mouseleave', () => { r.classList.remove('on'); hideTip(); });
      if (o.onClick) { r.style.cursor = 'pointer'; r.addEventListener('click', () => o.onClick(c)); }
    });
    const ex = Math.ceil(nx / 8), ey = Math.ceil(ny / 6);
    o.xVals.forEach((v, i) => { if (i % ex === 0) el('text', { x: f.P.l + (i + 0.5) * cw, y: f.H - f.P.b + 16, class: 'tick', 'text-anchor': 'middle' }, f.g).textContent = fmt(v); });
    o.yVals.forEach((v, j) => { if (j % ey === 0) el('text', { x: f.P.l - 6, y: f.P.t + (ny - 1 - j + 0.5) * ch + 4, class: 'tick', 'text-anchor': 'end' }, f.g).textContent = fmt(v); });
    if (o.mark) {
      const mx = f.P.l + (o.mark.fi + 0.5) * cw, my = f.P.t + (ny - 1 - o.mark.fj + 0.5) * ch;
      el('circle', { cx: mx, cy: my, r: 7, class: 'mark-cur' }, f.g);
      el('text', { x: mx + 10, y: my - 8, class: 'reflabel' }, f.g).textContent = '현재 레시피';
    }
    return f;
  }

  global.Viz = { line, bars, histogram, heatmap, niceTicks, fmt, showTip, hideTip };
})(window);
