/* =====================================================================
 * SiPAX 공정 시뮬레이션 게임 화면
 * ---------------------------------------------------------------------
 * line_model.js 의 계산 결과(runLine)를 받아 '공정이 진행되는 모습'으로 재생한다.
 *   - 시편이 패스박스 → M1 → M2 → M3 → 배출로 이동
 *   - 각 모듈 장비가 실제 순서대로 동작 (가압·가열, 광정렬, UV 경화, 프로브, 열 사이클)
 *   - 불량이 '생기는 순간', '생기는 모듈'에서 경고 말풍선 + 확대 단면 뷰에 형상 변화
 *   - 오퍼레이터 캐릭터가 모듈을 따라 이동하며 상황을 말해 준다
 * 계산은 전부 line_model.js 가 하고, 이 파일은 보여 주기만 한다.
 * ===================================================================== */
(function (global) {
  'use strict';

  const W = 1200, H = 640;
  const ST = {                                   // 스테이션 배치 (논리 좌표)
    PB:  { x: 20,  w: 150, name: '패스박스' },
    M1:  { x: 190, w: 300, name: 'M1 · TCB 접합', col: '#169E91' },
    M2:  { x: 510, w: 320, name: 'M2 · 광정렬·UV', col: '#3B82D6' },
    M3:  { x: 850, w: 300, name: 'M3 · 검사·열평가', col: '#8C6AE0' },
    OUT: { x: 1165, w: 30, name: '' },
  };
  const TOP = 205, BOT = 455, CONV = 440;        // 장비 위·아래, 컨베이어 높이
  const cx = k => ST[k].x + ST[k].w / 2;

  // ---------------------------------------------------------------- 타임라인
  /** 계산 결과 → 재생 대본 (구간 + 불량 이벤트) */
  function buildScript(r) {
    const seg = [];
    let t = 0;
    const add = (key, mod, dur, label) => { seg.push({ key, mod, t0: t, t1: t + dur, label }); t += dur; };
    const p = r.params;
    add('in', 'PB', 2.0, '부품 투입: 다이 키트·인터포저 기판이 패스박스로 들어옵니다');
    add('toM1', 'M1', 1.0, '캐리어 이송 → M1');
    add('place', 'M1', 1.6, 'M1 · ASIC·PIC 배치, 듀얼 비전으로 EIC 정렬');
    add('heat', 'M1', 2.2, `M1 · 본딩 헤드 하강, ${p.bondTemp} ℃까지 가열`);
    add('hold', 'M1', 2.4, `M1 · 가압 유지 ${p.bondForce} N · ${p.holdSec} s`);
    add('cool', 'M1', 1.6, 'M1 · 헤드 상승, 냉각');
    add('toM2', 'M2', 1.0, '캐리어 이송 → M2');
    const m2fail = !!r.m2.failed;
    add('align', 'M2', m2fail ? 3.0 : 4.6, 'M2 · FAU 능동 정렬: 스파이럴 → 넓은 탐색 → 미세 탐색 → 힐클라이밍');
    if (!m2fail) {
      add('glue', 'M2', 1.0, `M2 · 접착제 ${p.glueNl} nL 도포 (비대칭 ${p.asymPct} %)`);
      add('uv', 'M2', 1.6, `M2 · UV 경화 ${p.uvIntensity} mW/cm² × ${p.cureSec} s`);
      add('release', 'M2', 0.9, 'M2 · 그리퍼 해제');
    }
    add('toM3', 'M3', 1.0, '캐리어 이송 → M3');
    add('probe', 'M3', 1.8, 'M3 · 두 프로브로 도통·단락 검사');
    if (!r.m3.skipped) {
      add('therm', 'M3', 3.6, `M3 · 열 평가: 25 → ${p.tMax} ℃ × ${p.cycles}회`);
    }
    add('out', 'OUT', 1.4, '배출');
    const T = t;
    const S = k => seg.find(s => s.key === k);

    // 불량 → 발생 시점·위치
    const when = {
      '미접합 (non-wet)': ['hold', 0.95], '접합 부족': ['hold', 0.95], '보이드 과다': ['hold', 0.7],
      '솔더 브리지 (단락)': ['hold', 0.35], '접합 중 밀림': ['hold', 0.55], '휨 과다': ['cool', 0.8], '휨 주의': ['cool', 0.8],
      '정렬 실패 (신호 없음)': ['align', 0.95], '광 결합 손실 과다': ['align', 0.98], 'UV 미경화': ['uv', 0.9],
      '위치 KPI 초과': ['release', 0.8],
      '도통 불량 (개방)': ['probe', 0.7], '단락': ['probe', 0.7], '접촉 저항 과다': ['probe', 0.7],
      '열 드리프트 과다': ['therm', 0.45], '비가역 손실 (회복 안 됨)': ['therm', 0.95],
    };
    const short = {
      '휨 과다': `온도 과다 → Warpage ${r.m1.warp.toFixed(1)} µm`,
      '휨 주의': `Warpage ${r.m1.warp.toFixed(1)} µm (주의)`,
      '미접합 (non-wet)': `${p.bondTemp} ℃ < 융점 → 솔더 미용융`,
      '보이드 과다': `하중·시간 부족 → 보이드 ${r.m1.voidPct.toFixed(0)} %`,
      '솔더 브리지 (단락)': '솔더가 옆 패드로 넘침 → 브리지',
      '접합 중 밀림': `가압 중 EIC ${r.m1.slip.toFixed(2)} µm 밀림`,
      '위치 KPI 초과': `경화 후 위치 오차 ${Number(r.m2.finalErr).toFixed(2)} µm > 1 µm`,
      '광 결합 손실 과다': `광 손실 ${Number(r.m2.il).toFixed(2)} dB`,
      'UV 미경화': `경화도 ${(r.m2.cureDeg * 100).toFixed(0)} % → 덜 굳음`,
      '열 드리프트 과다': r.m3.skipped ? '' : `승온 중 광파워 −${r.m3.maxDrop.toFixed(2)} dB`,
      '비가역 손실 (회복 안 됨)': r.m3.skipped ? '' : `25 ℃ 복귀 후에도 −${r.m3.recovLoss.toFixed(2)} dB`,
    };
    const events = [];
    for (const f of r.verdict.findings) {
      const w = when[f.title]; if (!w) continue;
      const s = S(w[0]); if (!s) continue;
      events.push({ t: s.t0 + (s.t1 - s.t0) * w[1], mod: f.mod, level: f.level, title: f.title,
        short: short[f.title] || f.title, why: f.why, fix: f.fix, from: f.from });
    }
    events.sort((a, b) => a.t - b.t);
    return { seg, T, S, events };
  }

  // ---------------------------------------------------------------- 그리기 도구
  const lerp = (a, b, u) => a + (b - a) * Math.min(Math.max(u, 0), 1);
  const ease = u => u < 0 ? 0 : u > 1 ? 1 : u * u * (3 - 2 * u);
  const CS = 1.9;   // 컨베이어 위 시편 배율
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
  function heatCol(T) {   // 25 ℃ 회색 → 300 ℃ 진한 주황
    const u = Math.min(Math.max((T - 25) / 275, 0), 1);
    return `rgb(${Math.round(90 + 165 * u)},${Math.round(98 + 30 * u)},${Math.round(110 - 70 * u)})`;
  }

  class Game {
    constructor(opt) {
      this.cv = opt.canvas; this.ctx = this.cv.getContext('2d');
      this.onEvent = opt.onEvent || (() => {}); this.onFinish = opt.onFinish || (() => {});
      this.onPhase = opt.onPhase || (() => {});
      this.speed = 1; this.t = 0; this.playing = false; this.r = null; this.sc = null;
      this.fired = 0; this.say = { text: '레시피를 설정하고 ▶ 공정 시작을 누르세요', t: 0 };
      this.dark = matchMedia('(prefers-color-scheme: dark)').matches;
      this.resize(); addEventListener('resize', () => this.resize());
      this.loop = this.loop.bind(this); this.last = performance.now();
      requestAnimationFrame(this.loop);
    }
    resize() {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      this.cv.width = W * dpr; this.cv.height = H * dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    start(r) {
      this.r = r; this.sc = buildScript(r); this.t = 0; this.fired = 0; this.playing = true; this.done = false;
      this.say = { text: '레시피 확인 완료! 공정을 시작합니다', t: 0 };
      this.lastSeg = null;
    }
    skip() { if (this.sc) { this.t = this.sc.T - 0.01; } }
    loop(now) {
      const dt = Math.min((now - this.last) / 1000, 0.1); this.last = now;
      if (this.playing && this.sc) {
        this.t += dt * this.speed;
        while (this.fired < this.sc.events.length && this.sc.events[this.fired].t <= this.t) {
          const e = this.sc.events[this.fired++];
          this.say = { text: e.level === 'ng' ? `앗! ${e.mod}에서 불량 발생: ${e.title}` : `${e.mod} 주의: ${e.title}`, t: this.t };
          this.onEvent(e, this.t);
        }
        const s = this.seg();
        if (s && s !== this.lastSeg) { this.lastSeg = s; this.onPhase(s, this.t); this.phaseSay(s); }
        if (this.t >= this.sc.T) {
          this.t = this.sc.T; this.playing = false; this.done = true;
          const ok = this.r.verdict.pass;
          this.say = { text: ok ? '양품입니다! 출하 준비 완료' : '불량이 나왔어요. 원인 공정을 찾아볼까요?', t: this.t };
          this.onFinish(this.r);
        }
      }
      this.draw();
      requestAnimationFrame(this.loop);
    }
    phaseSay(s) {
      const lines = { place: 'M1 도착. 다이 배치하고 정렬합니다', heat: '본딩 헤드 가열 시작!', toM2: 'M2로 옮깁니다',
        align: '빛이 가장 센 곳을 찾는 중…', uv: 'UV 경화 중, 차광 덮개 확인', toM3: '마지막 M3 검사로!', therm: '온도를 올려서 안정성 확인' };
      if (lines[s.key] && (!this.say || this.t - this.say.t > 1.2)) this.say = { text: lines[s.key], t: this.t };
    }
    seg() { return this.sc ? (this.sc.seg.find(s => this.t >= s.t0 && this.t < s.t1) || this.sc.seg[this.sc.seg.length - 1]) : null; }
    u(key) { const s = this.sc && this.sc.S(key); return s ? (this.t - s.t0) / (s.t1 - s.t0) : -1; }
    past(key, frac = 0) { const s = this.sc && this.sc.S(key); return s ? this.t >= s.t0 + (s.t1 - s.t0) * frac : false; }

    // 캐리어 x 위치
    carrierX() {
      if (!this.sc) return cx('PB');
      const u = k => ease(this.u(k));
      if (this.t < this.sc.S('toM1').t0) return cx('PB');
      if (this.u('toM1') <= 1) return lerp(cx('PB'), cx('M1'), u('toM1'));
      if (this.t < this.sc.S('toM2').t0) return cx('M1');
      if (this.u('toM2') <= 1) return lerp(cx('M1'), cx('M2'), u('toM2'));
      if (this.t < this.sc.S('toM3').t0) return cx('M2');
      if (this.u('toM3') <= 1) return lerp(cx('M2'), cx('M3'), u('toM3'));
      if (this.t < this.sc.S('out').t0) return cx('M3');
      return lerp(cx('M3'), W + 60, u('out'));
    }
    // 현재 M1 툴 온도
    toolT() {
      const p = this.r.params;
      if (this.u('heat') >= 0 && this.u('heat') <= 1) return lerp(25, p.bondTemp, ease(this.u('heat')));
      if (this.u('hold') >= 0 && this.u('hold') <= 1) return p.bondTemp;
      if (this.u('cool') >= 0 && this.u('cool') <= 1) return lerp(p.bondTemp, 40, ease(this.u('cool')));
      return 25;
    }
    // 현재 M3 온도
    m3T() {
      const p = this.r.params, u = this.u('therm');
      if (u < 0 || u > 1) return 25;
      const n = Math.max(1, Math.min(p.cycles, 4));        // 화면에는 최대 4번만 오르내림
      const ph = (u * n) % 1;
      return 25 + (p.tMax - 25) * (ph < 0.6 ? ease(ph / 0.6) : 1 - ease((ph - 0.6) / 0.4));
    }
    // M2 정렬 중 광파워 (계산 로그 재생)
    m2P() {
      const log = this.r.m2.log.filter(e => e.P !== undefined);
      if (!log.length) return -60;
      const ua = this.u('align');
      if (ua < 0) return -60;
      if (ua <= 1) return log[Math.min(log.length - 1, Math.floor(ua * log.length * 0.85))].P;
      if (this.r.m2.failed) return -60;
      if (this.past('release', 0.5)) return this.r.m2.P_released;
      if (this.past('uv', 0.5)) return this.r.m2.P_cured;
      return this.r.m2.P_aligned;
    }

    // ---------------------------------------------------------------- 장면
    draw() {
      const c = this.ctx, dk = this.dark;
      const bg = dk ? '#1B2228' : '#E9EDF0', ink = dk ? '#E6ECEF' : '#1E2A33', mut = dk ? '#9AA7B0' : '#5E6B75';
      const panel = dk ? '#232C33' : '#F7F9FA', line = dk ? '#36424B' : '#CDD4D9';
      c.clearRect(0, 0, W, H);
      c.fillStyle = bg; c.fillRect(0, 0, W, H);
      // 바닥
      c.fillStyle = dk ? '#20292F' : '#DCE2E6'; c.fillRect(0, BOT + 10, W, H - BOT);
      c.strokeStyle = line; c.lineWidth = 1;
      for (let x = 0; x < W; x += 60) { c.beginPath(); c.moveTo(x, BOT + 10); c.lineTo(x - 40, H); c.stroke(); }

      const r = this.r, s = this.seg();
      // 상단 자막
      c.fillStyle = ink; c.font = '700 20px Pretendard, "Malgun Gothic", sans-serif';
      c.fillText(s ? s.label : 'SiPAX 공정 시뮬레이션', 20, 34);
      if (this.sc) {   // 진행 막대
        c.fillStyle = line; c.fillRect(20, 46, 820, 6);
        c.fillStyle = '#169E91'; c.fillRect(20, 46, 820 * Math.min(this.t / this.sc.T, 1), 6);
        for (const e of this.sc.events) {
          c.fillStyle = e.level === 'ng' ? '#E0524A' : '#D9953F';
          c.beginPath(); c.arc(20 + 820 * e.t / this.sc.T, 49, 5, 0, 7); c.fill();
        }
      }

      // 컨베이어
      c.fillStyle = dk ? '#3A464F' : '#9AA5AD'; c.fillRect(0, CONV, W, 8);
      c.fillStyle = dk ? '#2A343B' : '#7F8B93';
      const off = this.playing ? (this.t * 60) % 24 : 0;
      for (let x = -24 + off; x < W; x += 24) c.fillRect(x, CONV + 8, 12, 4);

      // 스테이션
      for (const k of ['PB', 'M1', 'M2', 'M3']) this.drawStation(k, s, panel, line, ink, mut);

      // 캐리어 + 시편
      if (r) this.drawCarrier(this.carrierX(), CONV - 4, CS);

      // 장비 동작 (캐리어 위에)
      if (r) { this.drawM1Tool(); this.drawM2Tool(); this.drawM3Tool(); }

      // 확대 단면 뷰
      this.drawInset(panel, line, ink, mut);

      // 불량 말풍선 (최근 3초)
      if (this.sc) {
        const recent = this.sc.events.filter(e => e.t <= this.t && (this.t - e.t < 3.2 || this.done));
        const shown = this.done ? recent.filter(e => e.level === 'ng').slice(-3) : recent.slice(-2);
        const perMod = {};
        shown.forEach(e => {
          const i = perMod[e.mod] = (perMod[e.mod] || 0) + 1;
          this.drawAlert(e, cx(e.mod), TOP - 12 - (i - 1) * 54);
        });
      }

      // 오퍼레이터
      this.drawOperator(ink, panel, line);

      // 종료 도장
      if (this.done && r) {
        const ok = r.verdict.pass;
        c.save(); c.translate(W / 2 - 40, 560); c.rotate(-0.12);
        c.strokeStyle = ok ? '#169E91' : '#E0524A'; c.fillStyle = c.strokeStyle; c.lineWidth = 5;
        rr(c, -90, -34, 180, 68, 12); c.stroke();
        c.font = '800 40px Pretendard, "Malgun Gothic", sans-serif'; c.textAlign = 'center';
        c.fillText(ok ? '양 품' : '불 량', 0, 14); c.restore(); c.textAlign = 'left';
      }
    }

    drawStation(k, s, panel, line, ink, mut) {
      const c = this.ctx, st = ST[k], active = s && s.mod === k;
      const hasNg = this.sc && this.sc.events.some(e => e.mod === k && e.level === 'ng' && e.t <= this.t);
      c.fillStyle = panel; c.strokeStyle = hasNg ? '#E0524A' : active ? (st.col || '#D9953F') : line;
      c.lineWidth = active || hasNg ? 3 : 1.5;
      rr(c, st.x, TOP, st.w, BOT - TOP, 14); c.fill(); c.stroke();
      // 유리창
      c.fillStyle = this.dark ? 'rgba(120,170,200,.08)' : 'rgba(150,200,230,.18)';
      rr(c, st.x + 10, TOP + 30, st.w - 20, CONV - TOP - 40, 8); c.fill();
      c.fillStyle = st.col || '#D9953F'; c.font = '700 14px Pretendard, "Malgun Gothic", sans-serif';
      c.fillText(st.name, st.x + 12, TOP + 21);
      // 신호탑
      const lamp = hasNg ? '#E0524A' : active ? '#3CCB6E' : '#888';
      c.fillStyle = lamp; c.beginPath(); c.arc(st.x + st.w - 18, TOP + 15, 6, 0, 7); c.fill();
      if (k === 'PB') {
        c.strokeStyle = '#D9953F'; c.lineWidth = 3; rr(c, st.x + 22, TOP + 50, st.w - 44, 150, 6); c.stroke();
        c.fillStyle = mut; c.font = '14px sans-serif'; c.fillText('이중문 인터록', st.x + 34, TOP + 220);
      }
    }

    // 시편 (s = 배율)
    drawCarrier(x, y, s, big) {
      const c = this.ctx, r = this.r;
      const m1done = this.past('place', 0.6), m2fau = this.past('align', 0.05);
      const warpOn = (r.m1.warp > 4) && this.past('cool', 0.8);
      const bend = warpOn ? Math.min(r.m1.warp / 8, 1.2) * 6 * s : 0;
      c.save(); c.translate(x, y);
      // 캐리어
      c.fillStyle = '#8D98A2'; c.fillRect(-46 * s, -8 * s, 92 * s, 8 * s);
      // 기판
      c.fillStyle = '#4C9A7A'; c.fillRect(-36 * s, -12 * s, 72 * s, 4 * s);
      // 인터포저
      c.fillStyle = '#4A5563'; c.fillRect(-32 * s, -15 * s, 64 * s, 3 * s);
      if (this.past('place', 0.2)) { c.fillStyle = '#C9CED6'; c.fillRect(6 * s, -22 * s, 18 * s, 7 * s); }   // ASIC
      // PIC (휨이면 휘어 그림)
      c.fillStyle = '#3B82D6';
      c.beginPath(); c.moveTo(-28 * s, -15 * s);
      c.quadraticCurveTo(-15 * s, -15 * s - bend * 2, -2 * s, -15 * s);
      c.lineTo(-2 * s, -21 * s); c.quadraticCurveTo(-15 * s, -21 * s - bend * 2, -28 * s, -21 * s); c.closePath(); c.fill();
      // EIC
      if (m1done || (this.u('place') > 0.3)) {
        const slipOn = r.m1.slip > 1 && this.past('hold', 0.55);
        const gap = r.m1.superheat <= 0 && this.past('hold', 0.9) ? 2 * s : 0;
        const dx = slipOn ? Math.min(r.m1.slip, 3) * 2 * s : 0;
        const drop = this.u('place') >= 0 && this.u('place') < 0.6 ? (1 - this.u('place') / 0.6) * -40 * s : 0;
        c.fillStyle = '#8C6AE0'; c.fillRect((-22 * s) + dx, -26 * s - gap + drop - bend * 1.5, 14 * s, 5 * s);
        if (big) {
          // 보이드
          if (r.m1.voidPct > 10 && this.past('hold', 0.7)) {
            c.fillStyle = '#fff'; for (let i = 0; i < 4; i++) { c.beginPath(); c.arc((-20 + i * 3.5) * s + dx, -21.3 * s - bend * 1.5, 0.9 * s, 0, 7); c.fill(); }
          }
          // 브리지
          if (r.m1.short && this.past('hold', 0.35)) {
            c.fillStyle = '#E0524A'; c.beginPath(); c.ellipse((-7 * s) + dx, -21.5 * s - bend * 1.5, 2.6 * s, 1.2 * s, 0, 0, 7); c.fill();
          }
        }
      }
      // FAU + 섬유
      if (m2fau && !r.m2.failed) {
        const ua = this.u('align');
        let fx = ua >= 0 && ua <= 1 ? lerp(-70, -36, ease(ua * 1.4)) : -36;
        let fy = -19;
        if (this.past('release', 0.8) && r.m2.finalErr > 1) fy += Math.min(r.m2.finalErr, 3) * 0.8;
        if (this.past('therm', 0.9) && !r.m3.skipped && r.m3.creepTotal > 0.5) fy += Math.min(r.m3.creepTotal, 4) * 0.8;
        c.fillStyle = '#5CD9E6'; c.fillRect(fx * s, (fy - 3) * s, 8 * s, 6 * s);
        // 접착제
        if (this.past('glue', 0.4)) {
          const cure = this.past('uv', 0.9) ? this.r.m2.cureDeg : 0;
          c.fillStyle = `rgba(240,200,80,${0.35 + 0.6 * cure})`;
          c.fillRect((fx + 2) * s, (fy + 3) * s, 4 * s, (2 + this.r.params.glueNl * 0.3) * s);
        }
        if (!big) {
          c.strokeStyle = '#F2C94C'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(fx * s, (fy - 1) * s); c.lineTo((fx - 30) * s, (fy - 40) * s); c.stroke();
          c.strokeStyle = '#7FE08A'; c.beginPath(); c.moveTo(fx * s, (fy + 1) * s); c.lineTo((fx - 26) * s, (fy - 44) * s); c.stroke();
        }
      }
      c.restore();
    }

    drawM1Tool() {
      const c = this.ctx, x = cx('M1');
      const T = this.toolT();
      let hy = TOP + 60;                                 // 헤드 아래 끝
      const target = CONV - 4 - 27 * CS;
      if (this.u('heat') >= 0 && this.u('heat') <= 1) hy = lerp(TOP + 60, target, ease(this.u('heat') * 1.5));
      else if (this.u('hold') >= 0 && this.u('hold') <= 1) hy = target;
      else if (this.u('cool') >= 0 && this.u('cool') <= 1) hy = lerp(target, TOP + 60, ease(this.u('cool')));
      // 갠트리
      c.fillStyle = '#9AA5AD'; c.fillRect(ST.M1.x + 20, TOP + 32, ST.M1.w - 40, 10);
      c.fillStyle = '#5E6B75'; c.fillRect(x - 6, TOP + 42, 12, hy - TOP - 62);
      // 헤드 (온도색)
      c.fillStyle = '#7F8B93'; c.fillRect(x - 18, hy - 22, 36, 12);
      c.fillStyle = heatCol(T); c.fillRect(x - 10, hy - 10, 20, 10);
      if (T > 60) { c.fillStyle = `rgba(255,120,40,${Math.min((T - 60) / 300, 0.5)})`; c.beginPath(); c.arc(x, hy, 26, 0, 7); c.fill(); }
      // 계기
      this.gauge(ST.M1.x + 22, TOP + 58, '툴 온도', `${T.toFixed(0)} ℃`, T > this.r.params.bondTemp - 1 && T > 220 ? '#E0524A' : null);
      const F = (this.u('hold') >= 0 && this.u('hold') <= 1) ? this.r.params.bondForce : (this.u('heat') > 0.6 && this.u('heat') <= 1 ? this.r.params.bondForce * 0.5 : 0);
      this.gauge(ST.M1.x + 22, TOP + 100, '하중', `${F.toFixed(0)} N`, F > 30 ? '#E0524A' : null);
    }
    drawM2Tool() {
      const c = this.ctx, x0 = ST.M2.x;
      // 광원·파워미터
      c.fillStyle = '#2E6FB5'; rr(c, x0 + 20, TOP + 44, 70, 28, 5); c.fill();
      c.fillStyle = '#fff'; c.font = '13px sans-serif'; c.fillText('광원', x0 + 42, TOP + 62);
      const P = this.m2P();
      this.gauge(x0 + 210, TOP + 44, '파워미터', `${P <= -59 ? '—' : P.toFixed(1)} dBm`, P < -10 && this.past('align', 0.98) ? '#E0524A' : null, 96);
      // 파워 막대
      const pw = Math.max(0, (P + 60) / 56);
      c.fillStyle = '#ccd'; c.fillRect(x0 + 210, TOP + 90, 96, 6);
      c.fillStyle = pw > 0.9 ? '#169E91' : pw > 0.4 ? '#D9953F' : '#E0524A'; c.fillRect(x0 + 210, TOP + 90, 96 * pw, 6);
      // UV 램프
      const ux = cx('M2') + 10;
      c.fillStyle = '#3A3550'; c.fillRect(ux - 14, TOP + 110, 28, 20);
      if (this.u('uv') >= 0 && this.u('uv') <= 1) {
        const a = 0.25 + 0.2 * Math.sin(this.t * 20);
        c.fillStyle = `rgba(150,90,255,${a})`;
        c.beginPath(); c.moveTo(ux - 12, TOP + 130); c.lineTo(ux + 12, TOP + 130); c.lineTo(ux + 46, CONV - 6); c.lineTo(ux - 46, CONV - 6); c.closePath(); c.fill();
        c.fillStyle = '#B794F6'; c.font = '700 14px sans-serif'; c.fillText(`UV ${this.r.params.uvIntensity} mW/cm²`, ux + 20, TOP + 124);
      }
      // 그리퍼 암
      if (this.u('align') >= 0 && !this.past('release', 0.6)) {
        c.fillStyle = '#6B7680'; c.fillRect(cx('M2') - 150, CONV - 4 - 20 * CS, 70, 6);
      }
    }
    drawM3Tool() {
      const c = this.ctx, x0 = ST.M3.x, T = this.m3T();
      // 온도 스테이지 색
      c.fillStyle = heatCol(25 + (T - 25) * 4); c.fillRect(cx('M3') - 60, CONV - 2, 120, 4);
      this.gauge(x0 + 22, TOP + 44, '스테이지 온도', `${T.toFixed(0)} ℃`, T > 70 ? '#E0524A' : null);
      // 온도계
      const th = (T - 25) / 60;
      c.fillStyle = '#ccd'; c.fillRect(x0 + 130, TOP + 44, 8, 70);
      c.fillStyle = '#E0524A'; c.fillRect(x0 + 130, TOP + 114 - 70 * Math.min(th, 1), 8, 70 * Math.min(th, 1));
      // 프로브
      const up = this.u('probe');
      const pd = up >= 0 && up <= 1 ? Math.sin(Math.PI * Math.min(up * 1.2, 1)) : 0;
      c.strokeStyle = '#6B7680'; c.lineWidth = 3;
      for (const dx of [-30, 30]) { c.beginPath(); c.moveTo(cx('M3') + dx * 2, TOP + 120); c.lineTo(cx('M3') + dx, CONV - 4 - 26 * CS - 30 + 30 * pd); c.stroke(); }
      if (up >= 0.6) {
        const m3 = this.r.m3, txt = m3.open ? '도통: 개방' : m3.short ? '단락 감지' : `R = ${m3.r.toFixed(0)} mΩ`;
        this.gauge(x0 + 170, TOP + 44, '도통 검사', txt, m3.open || m3.short || m3.r > 50 ? '#E0524A' : '#169E91', 110);
      }
      if (this.u('therm') >= 0 && !this.r.m3.skipped) {
        const st = this.r.m3.steps;
        const P = st.length ? st[Math.min(st.length - 1, Math.floor(Math.min(this.u('therm'), 0.999) * st.length))].P : -4.2;
        this.gauge(x0 + 170, TOP + 92, '광파워', `${P.toFixed(2)} dBm`, null, 110);
      }
    }
    gauge(x, y, label, val, col, w = 96) {
      const c = this.ctx;
      c.fillStyle = this.dark ? '#11181D' : '#1E2A33'; rr(c, x, y, w, 36, 6); c.fill();
      c.fillStyle = '#9AA7B0'; c.font = '12.5px sans-serif'; c.fillText(label, x + 7, y + 13);
      c.fillStyle = col || '#4CFFB0'; c.font = '700 14px ui-monospace, monospace'; c.fillText(val, x + 7, y + 30);
    }

    drawInset(panel, line, ink, mut) {
      const c = this.ctx, x = 860, y = 8, w = 330, h = 134;
      c.fillStyle = panel; c.strokeStyle = line; c.lineWidth = 1.5; rr(c, x, y, w, h, 12); c.fill(); c.stroke();
      c.fillStyle = mut; c.font = '700 14px Pretendard, "Malgun Gothic", sans-serif'; c.fillText('확대 단면 뷰 · 시편 상태', x + 12, y + 20);
      if (!this.r) { c.fillText('공정을 시작하면 시편 단면이 보입니다', x + 12, y + 96); return; }
      c.save(); c.beginPath(); c.rect(x + 2, y + 26, w - 4, h - 30); c.clip();
      this.drawCarrier(x + w / 2 + 40, y + h - 20, 2.7, true);
      c.restore();
      // 라벨
      c.font = '13px sans-serif'; c.fillStyle = mut;
      const tags = [];
      const r = this.r;
      if (r.m1.warp > 4 && this.past('cool', 0.8)) tags.push(['PIC 휨 ' + r.m1.warp.toFixed(1) + ' µm', '#E0524A']);
      if (r.m1.short && this.past('hold', 0.35)) tags.push(['솔더 브리지', '#E0524A']);
      if (r.m1.voidPct > 10 && this.past('hold', 0.7)) tags.push(['보이드 ' + r.m1.voidPct.toFixed(0) + ' %', '#E0524A']);
      if (r.m1.superheat <= 0 && this.past('hold', 0.9)) tags.push(['미접합 (틈)', '#E0524A']);
      if (r.m1.slip > 1 && this.past('hold', 0.55)) tags.push(['EIC 밀림', '#E0524A']);
      if (this.past('uv', 0.9) && r.m2.cureDeg < 0.8) tags.push(['접착제 미경화', '#D9953F']);
      if (this.past('release', 0.8) && r.m2.finalErr > 1) tags.push(['FAU 위치 이탈', '#E0524A']);
      if (!r.m3.skipped && this.past('therm', 0.9) && r.m3.creepTotal > 0.5) tags.push(['FAU 처짐 ' + r.m3.creepTotal.toFixed(1) + ' µm', '#E0524A']);
      tags.forEach((tg, i) => { c.fillStyle = tg[1]; c.font = '700 13px sans-serif'; c.fillText('● ' + tg[0], x + 12, y + 40 + i * 15); });
      c.fillStyle = mut; c.font = '12.5px sans-serif';
      c.fillText('파랑 PIC · 보라 EIC · 회색 ASIC · 하늘 FAU · 노랑 접착제', x + 12, y + h - 6);
    }

    drawAlert(e, x, y) {
      const c = this.ctx, ng = e.level === 'ng';
      const txt1 = `${ng ? '불량' : '주의'} · ${e.title}`, txt2 = e.short;
      c.font = '700 15px Pretendard, "Malgun Gothic", sans-serif';
      const w = Math.max(c.measureText(txt1).width, c.measureText(txt2).width + 4) + 26;
      const bx = Math.min(Math.max(x - w / 2, 6), W - w - 6), by = y - 48;
      const pulse = this.done ? 0 : Math.max(0, 1 - (this.t - e.t) * 2);
      c.fillStyle = ng ? '#E0524A' : '#D9953F';
      rr(c, bx - pulse * 4, by - pulse * 4, w + pulse * 8, 44 + pulse * 8, 10); c.fill();
      c.beginPath(); c.moveTo(x - 8, by + 44); c.lineTo(x + 8, by + 44); c.lineTo(x, by + 56); c.closePath(); c.fill();
      c.fillStyle = '#fff'; c.fillText('⚠ ' + txt1, bx + 10, by + 18);
      c.font = '14px Pretendard, "Malgun Gothic", sans-serif'; c.fillText(txt2, bx + 10, by + 36);
    }

    drawOperator(ink, panel, line) {
      const c = this.ctx;
      const s = this.seg();
      let target = s ? (s.mod === 'OUT' ? cx('M3') + 60 : cx(s.mod) - 70) : cx('M1') - 70;
      if (!this.opx) this.opx = target;
      const moving = Math.abs(target - this.opx) > 2;
      this.opx += (target - this.opx) * 0.06;
      const x = this.opx, y = 575;
      const step = moving ? Math.sin(performance.now() / 90) : 0;
      // 그림자
      c.fillStyle = 'rgba(0,0,0,.15)'; c.beginPath(); c.ellipse(x, y + 42, 26, 6, 0, 0, 7); c.fill();
      // 다리
      c.strokeStyle = '#DDE3E8'; c.lineWidth = 10; c.lineCap = 'round';
      c.beginPath(); c.moveTo(x - 8, y + 12); c.lineTo(x - 8 + step * 7, y + 38); c.stroke();
      c.beginPath(); c.moveTo(x + 8, y + 12); c.lineTo(x + 8 - step * 7, y + 38); c.stroke();
      // 몸 (방진복)
      c.fillStyle = '#F4F7F9'; c.strokeStyle = '#B8C2C9'; c.lineWidth = 2;
      rr(c, x - 20, y - 30, 40, 48, 14); c.fill(); c.stroke();
      c.fillStyle = '#169E91'; c.fillRect(x - 20, y - 6, 40, 5);        // 허리 띠
      // 팔 (말할 때 흔들기)
      const wave = this.done && this.r && this.r.verdict.pass ? Math.sin(performance.now() / 150) * 0.6 : 0;
      c.strokeStyle = '#F4F7F9'; c.lineWidth = 9;
      c.beginPath(); c.moveTo(x - 18, y - 20); c.lineTo(x - 28, y + 2 - step * 3); c.stroke();
      c.beginPath(); c.moveTo(x + 18, y - 20); c.lineTo(x + 30 + wave * 8, y - 2 - wave * 22); c.stroke();
      // 머리 (후드 + 고글)
      c.fillStyle = '#F4F7F9'; c.strokeStyle = '#B8C2C9'; c.lineWidth = 2;
      c.beginPath(); c.arc(x, y - 46, 19, 0, 7); c.fill(); c.stroke();
      c.fillStyle = '#1E6F86'; rr(c, x - 13, y - 52, 26, 11, 5); c.fill();
      c.fillStyle = 'rgba(255,255,255,.6)'; c.fillRect(x - 9, y - 50, 6, 3);
      // 명찰
      c.fillStyle = '#D9953F'; c.fillRect(x + 4, y - 22, 10, 6);
      // 말풍선
      if (this.say && this.say.text) {
        c.font = '600 14px Pretendard, "Malgun Gothic", sans-serif';
        const tw = c.measureText(this.say.text).width + 24;
        const bx = Math.min(Math.max(x + 26, 6), W - tw - 6), by = y - 108;
        c.fillStyle = panel; c.strokeStyle = line; c.lineWidth = 1.5;
        rr(c, bx, by, tw, 34, 10); c.fill(); c.stroke();
        c.beginPath(); c.moveTo(Math.min(bx + 14, x + 14), by + 34); c.lineTo(x + 8, by + 48); c.lineTo(Math.min(bx + 30, x + 30), by + 34); c.fill();
        c.fillStyle = ink; c.fillText(this.say.text, bx + 12, by + 22);
      }
      c.fillStyle = this.dark ? '#9AA7B0' : '#5E6B75'; c.font = '13px sans-serif'; c.fillText('오퍼레이터', x - 26, y + 58);
    }
  }

  global.SiPAX_GAME = { Game, buildScript };
})(typeof window !== 'undefined' ? window : globalThis);
