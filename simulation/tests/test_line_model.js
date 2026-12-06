// 시나리오 회귀 테스트: 각 프리셋이 의도한 불량을 내는지
const L = require('../line_model.js');
const expect = {
  '기본 레시피 (양품)': { pass: true },
  'M1 저온 → 미접합·개방': { has: ['미접합 (non-wet)', '도통 불량 (개방)'], root: 'M1' },
  'M1 과하중·고온 → 브리지·밀림': { has: ['솔더 브리지 (단락)', '단락'], root: 'M1' },
  'M1 저하중·단시간 → 보이드 → M3 드리프트': { has: ['보이드 과다', '열 드리프트 과다'], root: 'M1' },
  'M1 고온 장시간 → 휨 → M2 손실': { has: ['휨 과다', '광 결합 손실 과다'], root: 'M1' },
  'M2 접착제 과다·비대칭 → 위치 KPI 초과': { has: ['위치 KPI 초과'], root: 'M2' },
  'M2 UV 부족 → M3 비가역 손실': { has: ['UV 미경화', '비가역 손실 (회복 안 됨)'], root: 'M2' },
  'M3 고온 다사이클': { has: ['열 드리프트 과다', '비가역 손실 (회복 안 됨)'], root: 'M3' },
};
let bad = 0;
for (const [name, e] of Object.entries(expect)) {
  const r = L.runLine(L.PRESETS[name]);
  const titles = r.verdict.findings.map(f => f.title);
  const ok = e.pass ? r.verdict.pass : (!r.verdict.pass && e.has.every(t => titles.includes(t)) && r.verdict.rootCause === e.root);
  if (!ok) bad++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} → ${r.verdict.pass ? '양품' : '불량'} root=${r.verdict.rootCause} [${titles.join(', ')}]`);
}
// 추가 검사: 새 프리셋 · 공정 산포 · 물성 기반 휨
const chk = (ok, msg) => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${msg}`); };
const org = L.runLine(L.PRESETS['유기 기판 (CTE 16) → 휨 → M2 실패']);
chk(!org.verdict.pass && org.verdict.rootCause === 'M1', `유기 기판 프리셋 → 불량 root=${org.verdict.rootCause} (휨 ${org.m1.warp.toFixed(1)} µm)`);
const gr = L.runLine(L.PRESETS['GR-468식 열 사이클 (−40↔85 ℃ × 500회)']);
chk(!gr.verdict.pass && Number.isFinite(gr.m3.recovLoss), `GR-468식 프리셋 → 불량, 회복 손실 유한 (${gr.m3.recovLoss.toFixed(2)} dB)`);
const k = L.bimetalCurvPerK(0, 10, 100, 100, 0.4, 0.4), kRef = 3 * 10e-6 / (2 * 0.8);
chk(Math.abs(k - kRef) / kRef < 1e-9, 'Timoshenko 같은 층 특수해 κ = 3Δα/(2h) 일치');
chk(L.warpPerK(16) > 2 * L.warpPerK(3.46), '유기 기판 휨 > 유리 인터포저 휨 × 2');
const a = L.runLine({ seed: 3, procNoise: true }), b = L.runLine({ seed: 3, procNoise: true });
chk(a.params.bondTemp === b.params.bondTemp && a.params.bondTemp !== L.DEFAULTS.bondTemp, `공정 산포: 같은 seed는 재현, 값은 흔들림 (${a.params.bondTemp.toFixed(2)} ℃)`);
let pn = 0; for (let s = 1; s <= 100; s++) if (L.runLine({ seed: s, procNoise: true }).verdict.pass) pn++;
console.log(`기본 레시피 + 공정 산포 100개 시편 합격률 ${pn}%`);
let pass = 0; for (let s = 1; s <= 50; s++) if (L.runLine({ seed: s }).verdict.pass) pass++;
console.log(`기본 레시피 50개 시편 합격률 ${pass * 2}%`);
process.exit(bad ? 1 : 0);
