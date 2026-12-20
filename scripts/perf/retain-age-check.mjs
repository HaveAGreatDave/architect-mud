// retain-age-check: the kept groups' stores forget a group by the clock, not only by frames.
//
//   node scripts/perf/retain-age-check.mjs
//
// A store's frame is a build. At 60 a second the old rule (seen in the last 120 frames) was two seconds; on the build
// worker, at 3 to 5 a second, it was half a minute: the solids' arena reached 750 MB on a bench walk and one clean-up
// froze the street worker for 541 ms (glass-120.md, 2026-12-15). Here both stores (gl/solids.js retain and gl/retain.js
// createArena) get 60 s of builds at 5 a second, one group that stays and one new one each build, on a pinned clock. The
// floats in use must stay near what the last RETAIN_TUNE.ms put there, and must climb far past it with the rule off, or
// this check couldn't see the fault. The group that stays must never leave.
const G = new URL('../../client/game/js/panels/gl/', import.meta.url).href;
const { createArena, RETAIN_TUNE } = await import(G + 'retain.js');
const { createSolidsLayer } = await import(G + 'solids.js');
const { makePackGL } = await import(G + 'stream-tape.js');

let clock = 1000;
const real = globalThis.performance;
globalThis.performance = { now: () => clock, mark: () => {}, measure: () => {}, timeOrigin: real.timeOrigin };
const STEP = 200, BUILDS = 300, QUADS = 200;
const quads = (k) => Array.from({ length: QUADS }, (_, i) => ({ p: [[k, i, 0], [k + 1, i, 0], [k + 1, i, 1], [k, i, 1]], rgb: [9, 9, 9], a: 1 }));

function solids() {
  const L = createSolidsLayer(makePackGL()), stay = quads(0);
  let top = 0, kept = true;
  for (let b = 1; b <= BUILDS; b++) {
    clock += STEP;
    L.upload([], null, null, null, null, [stay, quads(b)]);
    const R = L.hand().desc.ret;
    for (const s of R.spans) top = Math.max(top, s.at + s.n);
    if (R.n !== QUADS * 2 * 6) kept = false;
  }
  return { top, one: QUADS * 6, kept };
}
function arena() {
  const A = createArena(makePackGL(), 4, [[0, 4, 0]], 64), one = 1200;
  const group = () => ({ key: {}, floats: one * 4, write: (d, o) => { d.fill(1, o, o + one * 4); return o + one * 4; } });
  const stay = group();
  let top = 0, kept = true;
  for (let b = 1; b <= BUILDS; b++) {
    clock += STEP;
    A.retain([stay, group()]);
    for (const s of A.spans) top = Math.max(top, s.at + s.n);
    if (A.verts !== one * 2) kept = false;
  }
  return { top, one, kept };
}

const bad = [], ms = RETAIN_TUNE.ms;
for (const [name, run] of [['solids', solids], ['arena', arena]]) {
  RETAIN_TUNE.ms = ms;
  const on = run();
  RETAIN_TUNE.ms = 0;
  const off = run();
  // a clean-up leaves the last `ms` of groups and the store fills to twice that before the next; a doubling of room on top
  const most = (ms / STEP + 2) * 4;
  if (!on.kept || !off.kept) bad.push(`${name}: a build didn't draw both its groups`);
  if (on.top / on.one > most) bad.push(`${name}: ${Math.round(on.top / on.one)} groups' room in use, over ${most}`);
  if (off.top / off.one < most * 1.5) bad.push(`${name}: with the rule off the store only reached ${Math.round(off.top / off.one)} groups, so this check can't see the leak`);
  console.log(`  ${name}: ${Math.round(on.top / on.one)} groups' room at most, ${Math.round(off.top / off.one)} with the rule off`);
}
RETAIN_TUNE.ms = ms; globalThis.performance = real;
if (bad.length) { for (const b of bad) console.error('  ✗ ' + b); process.exit(1); }
console.log('✓ retain-age-check: the kept groups are let go by the clock');
