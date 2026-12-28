// smoke-puffs: a chimney's smoke is one source the smoke layer draws (client/game/js/panels/gl/smoke.js), and a wall's
// painted word stays up when one end of it is behind you.
//
//   node scripts/client/smoke-puffs.mjs
//
// The two are here together because both were seen on one walk past the Slagworks (2026-12-27): smoke has to reach the
// layer as data a build can post to the drawing thread, and TICKETS went out whole beside the box office.
import { loadWindshield } from '../shapes/dom-stub.mjs';
import { smokeOf, smokeClock } from '../../client/game/js/panels/gl/smoke.js';
import { handPlain } from '../../client/game/js/panels/gl/stream-tape.js';

const ws = await loadWindshield();
const fails = [];
let n = 0;
const check = (name, ok, why = '') => { n++; if (!ok) fails.push(name + (why ? ' (' + why + ')' : '')); };
const { TYPE_MODEL } = await import('../../client/game/js/panels/glass/model-registry.js');
const run = (type, opts = {}) => ws.canvasResidue({ ...TYPE_MODEL[type], _bt: type }, { night: 0, seed: 3, who: false, collect: true, ...opts });

// ── the Slagworks' three stacks, over its tiles ──
const works = Object.keys(TYPE_MODEL).filter((k) => /^slagworks/.test(k));
const all = works.flatMap((k) => { const r = run(k); check(k + ' runs', !r.threw, r.threw); return r.sink ? r.sink.sprites : []; });
const src = smokeOf(all, 3, 4), stacks = src.filter((s) => !s.wisp), vents = src.filter((s) => s.wisp);
check('the works has its three stacks smoking', stacks.length === 3, stacks.length + ' found');
check('and smoke at its walls', vents.length > 0);
check('a stack is a thick column', stacks.every((s) => s.n >= 40 && s.a > 0.8 && s.spread > 0.5));
check('a source is no light', all.filter((s) => s.smoke).every((s) => s.a === 0));
check('a source moves with the window', stacks.every((s) => all.some((q) => q.smoke && Math.abs(q.x + 3 - s.x) < 1e-9 && Math.abs(q.y + 4 - s.y) < 1e-9)));
{
  const why = {}, h = handPlain({ smoke: src }, why);
  check('the build can post its smoke', !Object.keys(why).length, JSON.stringify(why));
  check('and it arrives whole', JSON.stringify(structuredClone(h && h.hand ? h.hand : h)).includes('"rise"'));
}
{
  // a kept building's run is in the frame it was kept in
  const recs = [{ x: 1, y: 1, z: 0, smoke: { n: 1 } }], list = [{ x: 0, y: 0, z: 0, smoke: { n: 1 } }, ...recs];
  list.groups = [{ at: 1, recs, ox: 10, oy: 20 }];
  const o = smokeOf(list, 1, 1);
  check('a kept building smokes where it stands', o[0].x === 1 && o[1].x === 11 && o[1].y === 21);
}
{
  ws.RENDER_TUNE.glSmoke = 0;
  const r = works.map((k) => run(k).sink.sprites).flat();
  check('off, the soft discs are back', !r.some((s) => s.smoke) && r.length > all.length);
  ws.RENDER_TUNE.glSmoke = 1;
}

// ── the clock: a puff rises steadily, and hands its number on as the next one leaves ──
{
  const life = 17000, N = 64, t0 = 1.798e12;
  let last = null, jump = 0;
  for (let i = 0; i < 2000; i++) {
    const c = smokeClock(t0 + i * 7, life, N);
    if (last) { const d = (c.k + c.f) - (last.k + last.f); if (d < 0 && d > -1048000) jump++; if (Math.abs(d - 7 * N / life) > 1e-4 && d > 0) jump++; }
    last = c;
  }
  check('no puff jumps', jump === 0, jump + ' jumps');
}

// ── TICKETS from beside the wall ──
{
  // An eye `d` out from the middle of one side of the tile, looking in at it, or along it with half of it behind.
  const eye = (sx, sy, d, along) => { const ex = sx * d, ey = sy * d, fx = along ? -sy : -sx, fy = along ? sx : -sy;
    return { ex, ey, sinh: fx, cosh: -fy, FL: 400, EH: 0.09, back: 0, proj: (x, y, z) => { const dx = x - ex, dy = y - ey, f = dx * fx + dy * fy, l = -dx * fy + dy * fx;
      return { sx: 400 + l * 400 / Math.max(0.1, f), sy: 300 - z * 400 / Math.max(0.1, f), f, l }; } }; };
  const words = (E, cam) => { const r = run('ice_rink_stand_w', { E, cam, dx: 0, dy: 0 }); return r.threw ? -1 : r.sink.decals.length; };
  const rows = [];
  for (const E of [[0, 1], [0, -1], [1, 0], [-1, 0]]) for (const [sx, sy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) rows.push([words(E, eye(sx, sy, 4, false)), words(E, eye(sx, sy, 0.62, true))]);
  const seen = rows.filter((r) => r[0] > 0);
  check('the arena has words on it', seen.length > 0, JSON.stringify(rows));
  check('and keeps them with one end behind the eye', seen.every((r) => r[1] >= r[0]), JSON.stringify(rows));
}

if (fails.length) { console.error('smoke-puffs: ' + fails.length + ' of ' + n + ' failed\n  ' + fails.join('\n  ')); process.exit(1); }
console.log('smoke-puffs: ' + n + ' checks pass');
