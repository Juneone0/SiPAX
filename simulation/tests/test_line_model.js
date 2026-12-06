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
let pass = 0; for (let s = 1; s <= 50; s++) if (L.runLine({ seed: s }).verdict.pass) pass++;
console.log(`기본 레시피 50개 시편 합격률 ${pass * 2}%`);
process.exit(bad ? 1 : 0);
