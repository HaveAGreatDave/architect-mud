// THE WEIGHT OVER THE FEET: nobody walks, runs or stands about to topple.
//
// Over a cycle of a steady walk or run the average centre of mass is over the average point the floor pushes at, or the
// person is falling (scripts/mocap/balance.mjs has the sums). Every captured gait is held to that ahead, back, to each side
// and at both ends of its stride, and so are the captured idles and the player's crouch. On 2026-12-24 the player's
// ordinary walk carried its weight 15 cm in front of its feet, a body 9 degrees into a fall, and nothing measured it.
//
//   node scripts/shapes/balance.mjs            # gate
//   node scripts/shapes/balance.mjs --report   # every clip's numbers
//
// `neck` is how far the neck is pitched forward of upright, for somebody standing at ease: the chin stuck out ahead of the
// chest was the other half of the same look.
import { actorSkinAt, actorClipInfo, ACTOR_ROOM_CLIPS } from '../../client/game/js/panels/actor3d.js';
import { FIGURE_BONES } from '../../client/game/js/panels/figure.js';
import { massAt, PUSH } from '../mocap/balance.mjs';

const REPORT = process.argv.includes('--report'), N = 96, MOST = 0.035, NECK = 10, fail = [];
const B = {}, REST = [];
FIGURE_BONES.forEach(([n, p, o], i) => { B[n] = i; REST[i] = p < 0 ? o.slice() : REST[p].map((v, k) => v + o[k]); });
const SIDES = ['L', 'R'];

// how far ahead of the middle of its push the body's weight averages, metres, and the neck's average pitch, degrees
function balance(name, dir, sk) {
  let mass = 0, push = 0, load = 0, neck = 0;
  const walk = !!actorClipInfo(name).walk, was = { L: [], R: [] }, foot = { L: [], R: [] };
  for (let i = 0; i < N; i++) {
    let feet = null;
    const S = actorSkinAt(name, i / N, { dir, stride: sk, post: (P) => { feet = P.feet || null; } });
    const at = (b, o) => { const m = S[B[b]], q = REST[B[b]].map((v, k) => v + o[k]); return [0, 1, 2].map((r) => m[r] * q[0] + m[4 + r] * q[1] + m[8 + r] * q[2] + m[12 + r]); };
    mass += massAt(at)[2] / N;
    neck += (Math.atan2(S[B.neck][6], S[B.neck][5]) * 180) / Math.PI / N;
    for (const s of SIDES) { was[s][i] = walk ? !!feet?.[s] : true; foot[s][i] = (z) => at((z > PUSH.to - 0.01 ? 'toe' : 'foot') + s, z > PUSH.to - 0.01 ? [0, 0, z - PUSH.to + 0.01] : [0, 0, z])[2]; }
  }
  for (const s of SIDES) {
    const d = was[s].filter(Boolean).length;
    for (let i = 0; i < N; i++) {
      if (!was[s][i]) continue;
      // `u`: how far through its stance this foot is; the push goes heel to toe, and comes on and goes off with the load
      let k = 0; while (d < N && was[s][(i - k - 1 + N) % N]) k++;
      const u = d < N ? (k + 0.5) / d : 0.5, w = d < N ? Math.sin(Math.PI * u) : 1;
      push += w * foot[s][i](d < N ? PUSH.from + u * (PUSH.to - PUSH.from) : PUSH.stand); load += w;
    }
  }
  return { ahead: mass - push / load, neck };
}

const D = Math.PI / 180, look = (name, dir = 0, sk = 1) => {
  const r = balance(name, dir * D, sk), tag = `${name}${dir ? ` at ${dir}°` : ''}${sk !== 1 ? `, stride ×${sk.toFixed(2)}` : ''}`;
  if (REPORT) console.log(tag.padEnd(40), `${(r.ahead * 100).toFixed(1).padStart(6)} cm ahead   neck ${r.neck.toFixed(1).padStart(5)}°`);
  if (!(Math.abs(r.ahead) < MOST)) fail.push(`${tag}: the weight averages ${(r.ahead * 100).toFixed(1)} cm ahead of the feet (${MOST * 100} at most)`);
  return r;
};
const mocap = ACTOR_ROOM_CLIPS.map((c) => actorClipInfo(c.name)).filter((c) => c.mocap && c.walk);
for (const c of mocap) for (const sk of new Set([Math.min(1, c.strideK[1]), ...c.strideK])) look(c.name, 0, sk);
for (const n of ['walkMocap', 'walkRunMocap']) for (const d of [45, 90, 135, 180, -90]) look(n, d);
for (const n of ['idleMocap', 'idleMocapB']) { const r = look(n); if (r.neck > NECK) fail.push(`${n}: the neck is pitched ${r.neck.toFixed(1)}° forward, standing at ease (${NECK} at most)`); }
look('crouch');
if (mocap.length < 10) fail.push(`only ${mocap.length} captured gaits to look at`);

if (fail.length) { console.log(`balance: ${fail.length} problem(s)`); for (const f of fail) console.log('  ' + f); process.exit(1); }
console.log('balance: the weight is over the feet');
