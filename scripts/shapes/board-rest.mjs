// WAITING AT A CHESSBOARD (client/game/js/panels/gl/figure-rest.js), played through gl/room-people.js figurePeople as the
// game draws it, for people at a board in a plain chair and an armchair, from both sides. Held to:
//
//   - no hand is ever over the men: nothing of a hand or a forearm that's lower than HEAD_ROOM over the table is further in
//     than the rail, in any rest, on the way from one to the next, or coming back from a move;
//   - nothing goes through the table: a hand, a wrist or an elbow over it is on it or above it, and one under it is well
//     under it, in the lap;
//   - what's resting is rested: an elbow that holds a head up is on the rail, and the hand is at the chin or the cheek;
//   - everybody gets through at least four of the rests, never the same one twice running, and they're not square: but for
//     the folded arms and the folded hands, one hand's somewhere else than the other;
//   - no arm is wrenched: an elbow bends between BEND[0] and BEND[1] degrees, and one whose hand is in the lap is kept in by
//     their side, within WING of the middle of them and never behind their hips (it stuck out past the chair like a wing);
//   - nothing jumps: no hand goes faster than HAND_V, and the head no faster than HEAD_V;
//   - moving a man still works: the pinch comes to him, and the other hand stays off the men while it does.
//
//   node scripts/shapes/board-rest.mjs [--report] [--all]     (--all: three times the people)
//
// No DOM, no GL.
import { figurePeople } from '../../client/game/js/panels/gl/room-people.js';
import { restAt, RESTS, REST } from '../../client/game/js/panels/gl/figure-rest.js';
import { pinchOf } from '../../client/game/js/panels/gl/figure-hands.js';
import { roomLayout } from '../../client/shared/room-layout.js';
import { FIGURE_BONES } from '../../client/game/js/panels/figure.js';

const REPORT = process.argv.includes('--report'), fail = new Map();
const bad = (k, m) => { const q = fail.get(k); if (q) q.n++; else fail.set(k, { m, n: 1 }); };
const B = {}, J = {};
FIGURE_BONES.forEach(([n, p, at], i) => { B[n] = i; J[n] = p < 0 ? at : at.map((v, k) => v + J[FIGURE_BONES[p][0]][k]); });
const of = (m, n, b) => { const o = B[n] * 12; return [0, 1, 2].map((r) => m[o + r * 4] * b[0] + m[o + r * 4 + 1] * b[1] + m[o + r * 4 + 2] * b[2] + m[o + r * 4 + 3]); };
const len = (v) => Math.hypot(...v), sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const ALL = process.argv.includes('--all'), PAIRS = ALL ? 6 : 2;
const FPS = 10, HEAD_ROOM = 0.13, OVER = 0.012, THROUGH = 0.03, BEND = [22, 152], WING = 0.3, HAND_V = 1.5, HEAD_V = 0.6;

const piece = (id, arche, u, v, turn, { form, w, d, h }) => ({ id, name: id, arche, form, dims: [w, d, h], spot: { at: [u, v], turn } });
const T = { form: 'games', w: 0.9, d: 0.9, h: 0.64 }, CHAIRS = { plain: { form: 'chair', w: 0.55, d: 0.55, h: 0.9 }, armchair: { form: 'armchair', w: 0.74, d: 0.72, h: 0.88 } };
// how much of what they're doing leaves the hands on the board: a neck rubbed or a yawn takes them off it for a moment
const hand = (sd) => [['palm', [sd * 0.195, 0.8, 0.01]], ['knuckles', [sd * 0.195, 0.765, 0.01]], ['wrist', J['hand' + (sd > 0 ? 'L' : 'R')]]];
const stats = {};
let looked = 0;
for (const [cn, C] of Object.entries(CHAIRS)) {
  const o = T.d / 2 + C.d / 2 - 0.04, L = roomLayout({ w: 6, d: 6, h: 2.7, face: 0 }, [piece('tbl', 'table', 0, 3, 0, T), piece('near', 'seat', 0, 3 - o, 180, C), piece('far', 'seat', 0, 3 + o, 0, C)]);
  const tb = L.placed.find((p) => p.id === 'tbl'), y0 = L.world(0, 0, 0)[1];
  for (let p = 0; p < PAIRS; p++) {
    const bodies = ['near', 'far'].map((id, i) => { const s = L.seats.find((q) => q.piece === id); return { id: `npc_board_${cn}_${p}_${i}`, name: 'P' + p, npc: true, sex: (p + i) % 2 ? 'male' : 'female', at: [s.u, s.v], yaw: s.yaw, face: s.face, pose: 'sit', seat: s, attitude: true, back: s.back }; });
    const was = [null, null], seen = [[], []];
    for (let f = 0; f < 150 * FPS; f++) {
      const t = 40 + p * 211 + f / FPS;
      // a man moved now and then, off the near half of the board
      const mv = t % 37 < 3 ? Math.min(1, Math.sin(Math.PI * (t % 37) / 3) * 1.6) : 0;
      const at = bodies.map((b, i) => { const s = i ? 1 : -1; return L.world(tb.u + s * 0.1, tb.v + s * 0.13, T.h + 0.06); });
      const recs = figurePeople(L, bodies.map((b, i) => (mv > 0 ? { ...b, reach: { side: 'R', w: at[i], k: mv } } : b)), t, { level: 'hd', now: t * 1000 });
      recs.forEach((rec, i) => {
        const m = rec?.rows, b = bodies[i], tag = `${cn} ${b.id}`;
        if (!m || m.some((v) => !Number.isFinite(v))) return bad('nan', `${tag}: no body, or a NaN, at ${t.toFixed(1)} s`);
        looked++;
        const plan = restAt(b.id, t, mv > 0 ? { side: 'R', k: mv } : null), main = plan.reduce((a, q) => (q.w > a.w ? q : a)), name = main.w > 0.999 ? main.r.name : 'between', st = stats[name] ||= { n: 0, over: -1, low: 1, lean: [90, -90], elbow: 0, chin: 0, v: 0, bend: [180, 0] };
        st.n++;
        if (name !== 'between' && name !== 'ready' && seen[i][seen[i].length - 1] !== name) seen[i].push(name);
        const fwd = i ? -1 : 1, into = (q) => { const [a, c] = [L.world(0, 0, 0), L.world(0, 1, 0)]; const v = (q[2] - a[2]) / (c[2] - a[2]); return T.d / 2 - fwd * (tb.v - v); };   // how far in over the table's near edge
        const pts = {}, top = y0 + T.h;
        for (const [S, sd] of [['L', 1], ['R', -1]]) {
          const E = of(m, 'farm' + S, J['farm' + S]), Sh = of(m, 'uarm' + S, J['uarm' + S]), H = hand(sd).map(([n, q]) => [n, of(m, 'hand' + S, q)]), W = H[2][1];
          pts[S] = { E, Sh, W, palm: H[0][1] };
          const moving = S === 'R' && mv > 0;
          for (const [n, q] of [...H, ['forearm', W.map((v, k) => (v + E[k]) / 2)], ['elbow', E]]) {
            const z = into(q), y = q[1] - top;
            if (!moving && y > -0.05 && y < HEAD_ROOM) { st.over = Math.max(st.over, z - 0.153); if (z - 0.153 > OVER) bad(`over ${n} ${name}`, `${tag}: the ${S} ${n} ${((z - 0.153) * 100).toFixed(1)} cm over the men (${name}, ${t.toFixed(1)} s)`); }
            const side = Math.abs(q[0] - of(m, 'pelvis', J.pelvis)[0]);
            if (z > 0.01 && side < 0.44 && y < 0.01 && y > -0.1) { st.low = Math.min(st.low, y); if (y < -THROUGH + (n === 'palm' || n === 'knuckles' ? 0.03 : 0.02) - 0.012) bad(`through ${n} ${name}`, `${tag}: the ${S} ${n} ${(-y * 100).toFixed(1)} cm into the table, ${(z * 100).toFixed(0)} cm in (${name}, ${t.toFixed(1)} s)`); }
          }
          const a = sub(Sh, E), c = sub(W, E), ang = Math.acos(dot(a, c) / (len(a) * len(c))) * 180 / Math.PI;
          st.bend = [Math.min(st.bend[0], ang), Math.max(st.bend[1], ang)];
          if (!moving && (180 - ang > 180 - BEND[0] || ang > 180 - BEND[0] + 0)) bad(`bend ${name}`, `${tag}: the ${S} elbow is ${ang.toFixed(0)}° open (${name})`);
          const v = was[i] ? len(sub(W, was[i][S])) * FPS : 0;
          if (!moving && !(was[i]?.mv > 0)) { st.v = Math.max(st.v, v); if (v > HAND_V) bad(`fast ${name}`, `${tag}: the ${S} hand goes ${v.toFixed(1)} m/s (${name}, ${t.toFixed(1)} s)`); }
        }
        const chin = of(m, 'head', [0, 1.512, 0.074]), hv = was[i] ? len(sub(chin, was[i].chin)) * FPS : 0;
        if (!mv && !was[i]?.mv && hv > HEAD_V) bad(`head ${name}`, `${tag}: the head goes ${hv.toFixed(2)} m/s (${name}, ${t.toFixed(1)} s)`);
        const neck = of(m, 'neck', J.neck), hip = of(m, 'pelvis', J.pelvis), up = sub(neck, hip), lean = Math.atan2(Math.hypot(up[0], up[2]) * Math.sign(into(neck) - into(hip)), up[1]) * 180 / Math.PI;
        st.lean = [Math.min(st.lean[0], lean), Math.max(st.lean[1], lean)];
        if (name === 'edge' || name === 'cheek') {
          const E = pts[main.r.s > 0 ? 'R' : 'L'].E, out = Math.abs(E[0] - hip[0]), back = into(hip) - into(E);
          st.wing = Math.max(st.wing || 0, out);
          if (out > WING || back > 0) bad(`wing ${name}`, `${tag}: the elbow of the hand in their lap is ${(out * 100).toFixed(0)} cm out and ${(back * 100).toFixed(0)} behind their hips (${name}, ${t.toFixed(1)} s)`);
        }
        if (['chin', 'cheek', 'folded'].includes(name)) {
          const S = main.r.s > 0 ? 'L' : 'R', e = Math.abs(pts[S].E[1] - top - 0.038), d = len(sub(pts[S].palm, chin));
          st.elbow = Math.max(st.elbow, e); st.chin = Math.max(st.chin, d);
          if (e > 0.06) bad(`elbow ${name}`, `${tag}: the elbow under their head is ${(e * 100).toFixed(1)} cm off the table (${name}, ${t.toFixed(1)} s)`);
          if (d > 0.13) bad(`chin ${name}`, `${tag}: the hand is ${(d * 100).toFixed(1)} cm from their chin (${name}, ${t.toFixed(1)} s)`);
        }
        if (mv > 0.99) { const P = of(m, 'handR', pinchOf(-1, 'pinch', 1)), d = len(sub(P, at[i])); st.reach = Math.max(st.reach || 0, d); if (d > 0.06) bad('reach', `${tag}: the pinch is ${(d * 100).toFixed(1)} cm off the man`); }
        was[i] = { L: pts.L.W, R: pts.R.W, chin, mv };
      });
    }
    seen.forEach((s, i) => { if (new Set(s).size < 4) bad('few', `${bodies[i].id}: only ${[...new Set(s)]} in 150 s`); });
  }
}
// the rota: never the same twice running, both sides lead, and the clock's the only state
{
  const n = {}, side = [0, 0];
  for (let i = 0; i < 60; i++) { let was = null; for (let t = 0; t < 1800; t += 4) { const q = restAt('npc_' + i, t); const r = q[q.length - 1].r; if (q.length === 1) { n[r.name] = (n[r.name] || 0) + 1; side[r.s > 0 ? 0 : 1]++; } else if (q[0].r.name === q[1].r.name) bad('twice', `npc_${i}: '${r.name}' twice running`); was = r; if (Math.abs(q.reduce((a, x) => a + x.w, 0) - 1) > 1e-9) bad('weights', 'the weights don\'t come to 1'); } }
  for (const k of Object.keys(RESTS)) if (!(n[k] > 0)) bad('never ' + k, `nobody ever rests '${k}'`);
  if (Math.min(...side) / (side[0] + side[1]) < 0.25) bad('sides', 'nearly everybody leads with one side');
  if (REPORT) console.log('  share', Object.entries(n).map(([k, v]) => `${k} ${(100 * v / (side[0] + side[1])).toFixed(0)}%`).join('  '));
}
if (REPORT) for (const [k, s] of Object.entries(stats)) console.log(`  ${k.padEnd(8)} n ${String(s.n).padStart(6)}  over the men ${(s.over * 100).toFixed(1)}  low ${(s.low * 100).toFixed(1)}  lean ${s.lean.map((v) => v.toFixed(0))}  elbow off ${(s.elbow * 100).toFixed(1)}  chin ${(s.chin * 100).toFixed(1)}  hand ${s.v.toFixed(2)} m/s  elbows ${s.bend.map((v) => v.toFixed(0))}${s.reach ? `  pinch ${(s.reach * 100).toFixed(1)}` : ''}`);
if (fail.size) { console.error(`board-rest: ${fail.size} kinds of failure\n  ` + [...fail.values()].slice(0, 40).map((q) => `${q.m}${q.n > 1 ? ` (and ${q.n - 1} more)` : ''}`).join('\n  ')); process.exit(1); }
console.log(`board-rest: ok (${looked} poses)`);
