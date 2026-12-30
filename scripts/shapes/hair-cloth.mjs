// HAIR AND LONG CLOTH FOLLOWING THE BODY (gl/room-people.js bounceOf, linkOf, coatOf), held to:
//
//   - STILL IS STILL. Somebody stood doing nothing: under two centimetres, which is their breathing.
//   - WHAT THEY DO THROWS IT. A walk, a turn on the spot, a stop and a dance each move long hair, and a turn and a run move a coat's hem.
//   - A TURN LEAVES IT BEHIND. As they go round to their left it trails to their right, swings past when they stop, and is still
//     again three seconds on.
//   - NEVER YOURS. Your own body turns with the camera, so turning it on the spot moves your hair not at all.
//   - NOT TOO FAR, and never a NaN, at any frame rate; and it comes to about the same at 30 frames a second as at 120.
//
//   node scripts/shapes/hair-cloth.mjs [--report]
import { figurePeople } from '../../client/game/js/panels/gl/room-people.js';

const REPORT = process.argv.includes('--report'), fail = [];
const L = { room: {}, pieces: [], world: (u, v, h) => [u, h, v] };
const go = (d, t) => ({ clip: 'walk', walked: d, at: [0, d], yaw: 0 });
const ACTS = {
  stand: () => ({ clip: 'idle', at: [0, 0], yaw: 0 }), walk: (t) => go(1.3 * t, t), stop: (t) => (t < 2 ? go(1.3 * t, t) : { clip: 'idle', at: [0, 2.6], yaw: 0 }),
  turn: (t) => ({ clip: 'idle', at: [0, 0], yaw: Math.min(1.6, Math.max(0, (t - 2) * 3)) }), run: (t) => ({ clip: 'run', walked: 3.6 * t, at: [0, 3.6 * t], yaw: 0 }), dance: () => ({ clip: 'clubSide', at: [0, 0], yaw: 0 }),
};
let n = 0;
// an act played: every frame's hair (the tip) and hem, in the body's own frame, metres
function play(act, { hz = 60, secs = 5, id = 'hc', more = {} } = {}) {
  const out = [], who = `${id}`, t0 = 1000 * ++n;
  for (let i = 0; i <= secs * hz; i++) {
    const t = i / hz, b = ACTS[act](t), r = figurePeople(L, [{ id: who, sculpt: true, sex: 'female', pose: 'stand', turn: true, figure: { hair_style: 11 }, ...b, ...more }], t0 + t, { level: 'hd' })[0];
    const h = Math.atan2(r.rows[2], r.rows[10]), c = Math.cos(h), s = Math.sin(h), own = (v) => [v[0] * c - v[2] * s, v[1], v[0] * s + v[2] * c];
    out.push({ t, tip: r.hairJ4 ? own(r.hairJ4) : null, hem: r.coat ? own(r.coat.h.slice(0, 3)) : null });
  }
  return out;
}
const size = (f, k, a = 0, b = 99) => { const v = f.filter((x) => x.t >= a && x.t <= b && x[k]); let m = 0; for (let j = 0; j < 3; j++) m = Math.max(m, Math.max(...v.map((x) => x[k][j])) - Math.min(...v.map((x) => x[k][j]))); return m * 100; };
// somebody whose rolled clothes hang below the thigh
let coat = null;
for (let i = 0; i < 80 && !coat; i++) if (play('stand', { secs: 0, id: 'hc-' + i })[0].hem) coat = 'hc-' + i;
if (!coat) fail.push('nobody of eighty is in a long coat or a skirt');
const row = {};
for (const act of Object.keys(ACTS)) {
  const f = play(act, { id: coat || 'hc' });
  if (f.some((x) => [x.tip, x.hem].some((v) => v && v.some((q) => !Number.isFinite(q))))) fail.push(`${act}: a NaN`);
  row[act] = { tip: size(f, 'tip', 1), hem: size(f, 'hem', 1) };
  if (REPORT) console.log(act.padEnd(6), 'tip', row[act].tip.toFixed(1), 'cm  hem', row[act].hem.toFixed(1), 'cm');
  if (row[act].tip > 32 || row[act].hem > 42) fail.push(`${act}: thrown ${row[act].tip.toFixed(0)} cm at the hair and ${row[act].hem.toFixed(0)} at the hem`);
}
if (row.stand.tip > 2 || row.stand.hem > 1.5) fail.push(`stood still, the hair moves ${row.stand.tip.toFixed(1)} cm and the hem ${row.stand.hem.toFixed(1)}`);
for (const [act, least] of [['walk', 3], ['stop', 4], ['turn', 4], ['dance', 6]]) if (row[act].tip < least) fail.push(`${act}: the hair only moves ${row[act].tip.toFixed(1)} cm (${least} at least)`);
for (const [act, least] of [['turn', 6], ['run', 6]]) if (row[act].hem < least) fail.push(`${act}: the hem only moves ${row[act].hem.toFixed(1)} cm (${least} at least)`);
{
  // yaw goes up toward their left (+x), so the front of the hem is left behind to their right. (They're asked
  // to turn at 2, and their hips go round from about 2.8: the eyes and the head go first)
  const f = play('turn', { id: coat, secs: 9 }), mid = f.filter((x) => x.t > 2.6 && x.t < 3.5).map((x) => x.hem[0]), after = f.filter((x) => x.t > 3.4 && x.t < 4.6).map((x) => x.hem[0]);
  const pull = Math.min(...mid), back = Math.max(...after);
  if (REPORT) console.log('turn: the front of the hem', (pull * 100).toFixed(1), 'then', (back * 100).toFixed(1), 'cm');
  if (!(pull < -0.02 && back > 0.01)) fail.push(`a turn takes the hem ${(pull * 100).toFixed(1)} cm and it comes back to ${(back * 100).toFixed(1)}, never past`);
  const rest = size(f, 'hem', 7), tip = size(f, 'tip', 7);
  if (rest > 1.5 || tip > 2) fail.push(`three seconds after they've turned it's still swinging (${tip.toFixed(1)} and ${rest.toFixed(1)} cm)`);
}
{ const f = play('turn', { id: 'you', more: { turn: false } }), s = size(f, 'tip', 1); if (s > 1) fail.push(`your own hair moves ${s.toFixed(1)} cm when the camera turns you`); }
{ const a = size(play('turn', { id: coat, hz: 30 }), 'tip', 1), b = size(play('turn', { id: coat, hz: 120 }), 'tip', 1); if (Math.abs(a - b) > 0.3 * Math.max(a, b)) fail.push(`a turn throws the hair ${a.toFixed(1)} cm at 30 frames a second and ${b.toFixed(1)} at 120`); }

if (fail.length) { console.log(`hair-cloth: ${fail.length} problem(s)`); for (const f of fail) console.log('  ' + f); process.exit(1); }
console.log('hair-cloth: thrown by what they do, left behind by a turn, and still again after');
