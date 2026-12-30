// SAT IN A CHAIR WITH ARMS (client/game/js/panels/gl/figure-rest.js armTrunk and onArm, gl/room-touch.js `arms`), played
// through gl/room-people.js figurePeople in every form that has arms, at every width in the game and past it. A hand laid
// on an armrest from the hand alone left the elbow under the body or behind it and the forearm stuck out sideways (note
// 88, Penny Arkwright's armchair), so it's the elbow that's held here:
//
//   - an arm that's on an armrest has its elbow out to its own side (OUT), no further behind the shoulder than BACK, the
//     hand in front of the elbow (AHEAD) and the forearm running up the armrest, within ANGLE of straight ahead;
//   - the elbow's over the armrest, and near it: within HOVER of resting on it;
//   - no elbow is folded or straightened past BEND;
//   - somebody in an ordinary armchair does rest on it, a good part of the time, one arm more than both;
//   - an armrest too far to one side is left alone: in the widest seats the arms are exactly where they'd be with none;
//   - nothing jumps as they change from one to the next: no hand more than HAND_V faster than what they're doing anyway takes it.
//
//   node scripts/shapes/arm-rest.mjs [--report]
//
// No DOM, no GL.
import { figurePeople } from '../../client/game/js/panels/gl/room-people.js';
import { TOUCH } from '../../client/game/js/panels/gl/room-touch.js';
import { roomLayout } from '../../client/shared/room-layout.js';
import { FIGURE_BONES } from '../../client/game/js/panels/figure.js';

const REPORT = process.argv.includes('--report'), fail = new Map();
const bad = (k, m) => { const q = fail.get(k); if (q) q.n++; else fail.set(k, { m, n: 1 }); };
const B = {}, J = {};
FIGURE_BONES.forEach(([n, p, at], i) => { B[n] = i; J[n] = p < 0 ? at : at.map((v, k) => v + J[FIGURE_BONES[p][0]][k]); });
const of = (m, n, b) => { const o = B[n] * 12; return [0, 1, 2].map((r) => m[o + r * 4] * b[0] + m[o + r * 4 + 1] * b[1] + m[o + r * 4 + 2] * b[2] + m[o + r * 4 + 3]); };
const len = (v) => Math.hypot(...v), sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], DEG = Math.PI / 180;
const OUT = 0.02, BACK = 0.14, AHEAD = 0.14, ANGLE = 42, HOVER = 0.06, BEND = [40, 140], HAND_V = 2.2;

// [form, width, depth, height, whether anybody should ever be resting on it]
const SEATS = [
  ['armchair', 0.7, 0.72, 0.88, 1], ['armchair', 0.82, 0.84, 0.92, 1], ['armchair', 0.95, 0.85, 0.92, 1], ['armchair', 1.35, 0.9, 0.92, 0],
  ['wingback', 0.86, 0.86, 1.1, 1], ['sofa', 1.8, 0.85, 0.82, 1], ['sofa', 2.0, 0.9, 0.85, 1], ['sofa', 2.4, 0.95, 0.82, 1], ['sofa', 3.4, 0.95, 0.82, 0],
  ['chesterfield', 1.0, 0.9, 0.78, 1], ['chesterfield', 2.1, 0.95, 0.78, 1],
];
const WIDE = { armchair: 0.14, wingback: 0.14, sofa: 0.2, chesterfield: 0.25 };
const TOP = { armchair: 0.6, wingback: 0.67, sofa: 0.64 };
let looked = 0;
for (const [form, w, d, h, want] of SEATS) {
  const L = roomLayout({ w: 7, d: 6, h: 2.7, face: 0 }, [{ id: 's', name: 's', arche: /sofa|chest/.test(form) ? 'sofa' : 'seat', form, dims: [w, d, h], verbs: ['sit'], spot: { at: [0, 3], turn: 180 } }]);
  const own = L.placed.find((q) => q.id === 's'), mid = L.world(own.u, own.v, 0), name = `${form} ${w}`, seats = L.seats.filter((s) => s.piece === 's' && !s.lie), st = { n: 0, one: 0, both: 0, out: [9, -9], fwd: [9, -9], ang: 0, hover: -9, bend: [180, 0], v: 0 };
  for (const s of seats) for (const sex of ['male', 'female']) for (let p = 0; p < 4; p++) {
    const id = `npc_arm_${form}_${p}_${sex}`, b = { id, npc: true, sex, at: [s.u, s.v], yaw: s.yaw, face: s.face, pose: 'sit', seat: s, back: s.back, attitude: true };
    let was = null;
    // (a stretch at 10 a second, to see the changes, then a look every few seconds)
    for (let k = 0; k < 90; k++) {
      const t = 30 + p * 97 + (k < 60 ? k / 10 : 6 + (k - 60) * 9), on = figurePeople(L, [b], t, { level: 'hd', now: t * 1000 })[0]?.rows;
      if (!on || on.some((v) => !Number.isFinite(v))) { bad('nan', `${name}: no body, or a NaN`); continue; }
      TOUCH.on = 0; const off = figurePeople(L, [b], t, { level: 'hd', now: t * 1000 })[0].rows; TOUCH.on = 1;
      const hands = {}; for (const S of ['L', 'R']) { hands[S] = of(on, 'hand' + S, J['hand' + S]); hands[S + 0] = of(off, 'hand' + S, J['hand' + S]); }
      if (was && k < 60) for (const S of ['L', 'R']) { const v = (len(sub(hands[S], was[S])) - len(sub(hands[S + 0], was[S + 0]))) * 10; st.v = Math.max(st.v, v); if (v > HAND_V) bad('fast ' + name, `${name}: a hand goes ${v.toFixed(1)} m/s faster for the armrest (${id}, ${t.toFixed(1)} s)`); }
      was = hands;
      if (k < 60 && k % 12) continue;
      looked++; st.n++;
      let n = 0;
      // (their own ways: ahead off the seat's, out to each side of it)
      const o1 = L.world(s.u, s.v, 0), o2 = L.world(s.u + s.dir[0], s.v + s.dir[1], 0), f = sub(o2, o1).map((v) => v / len(sub(o2, o1)));
      for (const [S, sd] of [['L', 1], ['R', -1]]) {
        const W = hands[S], Sh = of(on, 'uarm' + S, J['uarm' + S]), E = of(on, 'farm' + S, J['farm' + S]), W0 = hands[S + 0], x = [f[2] * sd, 0, -f[0] * sd];
        const moved = len(sub(W, W0));
        if (!want && moved > 0.06) bad('far ' + name, `${name}: an arm reaches for an armrest it can't (the hand ${(moved * 100).toFixed(0)} cm from where it'd be)`);
        const top = o1[1] + (TOP[form] ?? h - 0.03), palm = of(on, 'hand' + S, [sd * 0.195, 0.8, 0.01]);
        if (moved < 0.06 || Math.abs(palm[1] - top) > 0.05 || dot(sub(W, E), f) < 0 || Math.abs(Math.abs(dot(sub(palm, mid), x)) - (own.w / 2 - WIDE[form] / 2)) > WIDE[form] / 2 + 0.02) continue;   // not on it, or on the way
        n++;
        const out = dot(sub(E, Sh), x), fwd = dot(sub(E, Sh), f), ah = dot(sub(W, E), f), ang = Math.abs(Math.atan2(dot(sub(W, E), x), ah)) / DEG, hov = E[1] - top - 0.038, a = sub(Sh, E), c = sub(W, E), bend = Math.acos(dot(a, c) / (len(a) * len(c))) / DEG;
        st.out = [Math.min(st.out[0], out), Math.max(st.out[1], out)]; st.fwd = [Math.min(st.fwd[0], fwd), Math.max(st.fwd[1], fwd)]; st.ang = Math.max(st.ang, ang); st.hover = Math.max(st.hover, hov); st.bend = [Math.min(st.bend[0], bend), Math.max(st.bend[1], bend)];
        const tag = `${name}, ${id} ${S} at ${t.toFixed(1)} s`;
        if (out < OUT) bad('out ' + name, `${tag}: the elbow is ${(out * 100).toFixed(1)} cm out from the shoulder`);
        if (fwd < -BACK) bad('back ' + name, `${tag}: the elbow is ${(-fwd * 100).toFixed(1)} cm behind the shoulder`);
        if (ah < AHEAD) bad('ahead ' + name, `${tag}: the hand is only ${(ah * 100).toFixed(1)} cm in front of the elbow`);
        if (ang > ANGLE) bad('angle ' + name, `${tag}: the forearm runs ${ang.toFixed(0)}° off straight ahead`);
        if (hov > HOVER) bad('hover ' + name, `${tag}: the elbow is ${(hov * 100).toFixed(1)} cm over the armrest`);
        if (bend < BEND[0] || bend > BEND[1]) bad('bend ' + name, `${tag}: the elbow is ${bend.toFixed(0)}° open`);
      }
      if (n === 1) st.one++; else if (n) st.both++;
    }
  }
  if (want && st.one + st.both < (seats.length > 1 ? 0.08 : 0.15) * st.n) bad('never ' + name, `${name}: only ${st.one + st.both} looks in ${st.n} had anybody resting on it`);
  if (REPORT) console.log(`  ${name.padEnd(18)} one ${(100 * st.one / st.n).toFixed(0)}%  both ${(100 * st.both / st.n).toFixed(0)}%  elbow out ${st.out.map((v) => (v * 100).toFixed(0))}  fwd ${st.fwd.map((v) => (v * 100).toFixed(0))}  angle ${st.ang.toFixed(0)}  hover ${(st.hover * 100).toFixed(1)}  bend ${st.bend.map((v) => v.toFixed(0))}  hand ${st.v.toFixed(2)} m/s`);
}
if (fail.size) { console.error(`arm-rest: ${fail.size} kinds of failure\n  ` + [...fail.values()].slice(0, 40).map((q) => `${q.m}${q.n > 1 ? ` (and ${q.n - 1} more)` : ''}`).join('\n  ')); process.exit(1); }
console.log(`arm-rest: ok (${looked} poses)`);
