// A CHAIR PULLED UP TO A TABLE (docs/proposals/animation-blending.md step 7). There's no room to sit down in one where it
// stands, so nobody does: they walk up beside its back, take hold of it and draw it out, step round into the gap, sit, and
// hitch it in under them with a hand on the table's edge. Getting up it's the same backwards, and they put the chair back.
//
// This says where they stand for each part, how far the chair comes out and how long it all takes; oneworld-people.js
// settleOf plays it, off the clock, the same for everybody watching. The chair itself is moved in the shader, never by
// building the room again (gl/slide-glsl.js), and the server knows nothing about it: the piece's own place is still the
// piece's place, and it's always back there at the end.
//
// Only a chair that would really be moved: one with a back to take hold of, stood on the floor, with something too tall
// to stand in where its sitter's feet go, and room behind it. A bench or a sofa isn't one, and a stool at a bar is room-stools.js's.
import { facing } from '../../../shared/room-layout.js';
import { FT_M } from '../../../shared/world-scale.js';
import { SEAT } from './actor-seat.js';

export const CHAIR = {
  on: true,
  pull: 0.95, put: 0.8,    // seconds to draw it out, and to put it back afterwards
  in: 1.35, out: 1.35,     // seconds to hitch it in under them, and to push back from the table before they stand
  most: 0.5, least: 0.2,   // how far it comes out, metres
  body: 0.17,              // how much room somebody stood in front of a seat takes past the spot they're stood on
  turn: 0.12,              // how far it swings round toward whoever has hold of it, radians
  lean: 0.16,              // the most they lean over it to take hold, radians
};
if (typeof globalThis !== 'undefined') globalThis.__chair = CHAIR;
const FORMS = new Set(['chair', 'armchair', 'office']);
const TALL = 0.5, BACK_MIN = 0.7;   // what can't be stood in, and the least a back can be taken hold of at, metres
const STAND_OFF = 0.13;             // oneworld-people.js's own: the backs of the legs off the front of the seat
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const perMetre = (L) => (L.spec?.unit === 'ft' ? 1 / FT_M : 1);

// a piece's half sizes across and along `dir`, and its middle off `s`, both in the seat's frame (across, ahead)
function boxAt(pc, s, n, dir) {
  const [fu, fv] = facing(pc.turn || 0), c = Math.abs(fu * dir[0] + fv * dir[1]), q = Math.abs(fu * n[0] + fv * n[1]);
  const du = pc.u - s.u, dv = pc.v - s.v;
  return { x: du * n[0] + dv * n[1], z: du * dir[0] + dv * dir[1], hx: c * pc.w / 2 + q * pc.d / 2, hz: c * pc.d / 2 + q * pc.w / 2 };
}
const PLANS = new WeakMap();   // layout -> seat -> what's worked out below, which only its furniture changes

// How the chair of seat `s` is drawn out: null when it isn't one, or there's no room to. Everything in the seat's own
// frame (`n` across, `s.dir` ahead), in the layout's units:
//   d      how far out it comes        z      metres in front of the seat's spot they stand to sit down
//   grip   { x, z, y } the corner of its back, for the side at +n (the other's is mirrored)
//   sides  the ways round it can be done from, [{ sg, stand: [x, z], round: [x, z], cost }]
//   edge   the table's edge ahead of the seat's spot, and `top` its height
function shapeOf(L, s) {
  let seats = PLANS.get(L);
  if (!seats) PLANS.set(L, (seats = new Map()));
  if (seats.has(s)) return seats.get(s);
  const make = () => {
    const k = perMetre(L), own = (L.placed || []).find((pc) => String(pc.id) === String(s.piece));
    if (!own || !s.dir || s.lie || s.lift > 0.1 || !FORMS.has(own.form) || own.on != null || own.annex || (own.y0 || 0) > 0.05 * k || !(own.h >= BACK_MIN * k)) return null;
    const dir = s.dir, n = [-dir[1], dir[0]], C = boxAt(own, s, n, dir), front = C.z + C.hz, back = C.z - C.hz;
    const others = (L.placed || []).filter((pc) => pc !== own && pc.arche !== 'rug' && (pc.y0 || 0) < 1 * k && pc.h > 0.12 * k).map((pc) => ({ pc, ...boxAt(pc, s, n, dir) }));
    // the nearest thing ahead that can't be stood in
    let edge = Infinity, table = null;
    for (const b of others) if (b.pc.h > TALL * k && Math.abs(b.x) < b.hx + 0.15 * k && b.z + b.hz > 0 && b.z - b.hz < edge) { edge = b.z - b.hz; table = b.pc; }
    const z = Math.max(SEAT.z * k, front + STAND_OFF * k);
    if (!table || edge > z + CHAIR.body * k) return null;
    const d = clamp(z + CHAIR.body * k - edge, CHAIR.least * k, CHAIR.most * k);
    const B = L.bounds, inRoom = (x, zz, m) => { if (!B) return true; const u = s.u + n[0] * x + dir[0] * zz, v = s.v + n[1] * x + dir[1] * zz; return u > B[0] - m && u < B[1] + m && v > B[2] - m && v < B[3] + m; };
    // the chair has to have somewhere to go (its bounds are a walker's, which stands further off a wall than a chair does)
    const far = back - d;
    if (!inRoom(C.x - C.hx, far, 0.2 * k) || !inRoom(C.x + C.hx, far, 0.2 * k)) return null;
    if (others.some((b) => Math.abs(b.x - C.x) < b.hx + C.hx - 0.02 * k && b.z + b.hz > far && b.z - b.hz < back)) return null;
    const hit = (x, zz, m, ok = () => false) => others.filter((b) => !ok(b.pc) && Math.abs(b.x - x) < b.hx + m && Math.abs(b.z - zz) < b.hz + m);
    const sides = [];
    for (const sg of [1, -1]) {
      const stand = [C.x + sg * (C.hx + 0.2 * k), back - d + 0.05 * k], round = [C.x + sg * (C.hx + 0.15 * k), front - d + 0.1 * k];
      if (!inRoom(stand[0], stand[1], 0.05 * k) || hit(stand[0], stand[1], 0.1 * k).length) continue;
      if (!inRoom(round[0], round[1], 0.05 * k) || hit(round[0], round[1], 0.05 * k, (pc) => pc.arche === 'seat').length) continue;
      // (past the chair beside it they have to squeeze, which they'd do for no other reason than there's no other way)
      sides.push({ sg, stand, round, cost: hit(round[0], round[1], 0.12 * k).length ? 1.5 * k : 0 });
    }
    if (!sides.length) return null;
    return { k, own, dir, n, d, z: z / k, C, front, back, edge, top: table.h + (table.y0 || 0) + (table.rise || 0), grip: { x: C.hx - 0.08 * k, z: back + 0.05 * k, y: own.h - 0.015 * k }, sides };
  };
  const out = make();
  seats.set(s, out);
  return out;
}

// The plan for somebody coming to seat `s` from `from` ([u, v]), or leaving it for there. `people`: where everybody else is.
export function chairPlan(L, s, from = null, people = []) {
  const S = CHAIR.on && SEAT.on && s ? shapeOf(L, s) : null;
  if (!S) return null;
  const { k, dir, n } = S, at = ([x, z]) => [s.u + n[0] * x + dir[0] * z, s.v + n[1] * x + dir[1] * z];
  let best = null, score = Infinity;
  for (const q of S.sides) {
    const stand = at(q.stand), round = at(q.round);
    let c = q.cost + (from ? Math.hypot(stand[0] - from[0], stand[1] - from[1]) : 0);
    for (const p of people) for (const w of [stand, round]) if (Math.hypot(p[0] - w[0], p[1] - w[1]) < 0.4 * k) c += 3 * k;
    if (c < score) { score = c; best = { sg: q.sg, stand, round }; }
  }
  const world = (u, v, y) => L.world(u, v, y), a = world(s.u, s.v, 0), ahead = world(s.u + dir[0], s.v + dir[1], 0), side = world(s.u + n[0] * best.sg, s.v + n[1] * best.sg, 0);
  // the body's left, facing the way the seat does, as gl/room-people.js placeOf has it: which hand is the chair's, and
  // which way round is "toward them"
  const fx = ahead[0] - a[0], fz = ahead[2] - a[2], left = fz * (side[0] - a[0]) - fx * (side[2] - a[2]) > 0 ? 1 : -1;
  const by = at([0, S.z * k - S.d]);
  return { S, s, id: S.own.id, sg: best.sg, d: S.d, z: S.z, stand: best.stand, round: best.round, by,
    hand: left > 0 ? 'R' : 'L', swing: left * CHAIR.turn, nL: best.sg * left,   // (`nL`: which way along `n` their own left is)
    // the seat's spot with the chair `e` of the way out
    seatAt: (e) => [s.u - dir[0] * S.d * e, s.v - dir[1] * S.d * e],
    // where the hand has hold of its back, in the host's world, with the chair `e` out
    gripAt: (e) => { const p = at([best.sg * S.grip.x + S.C.x, S.grip.z - S.d * e]); return world(p[0], p[1], S.grip.y + (L.baseAt?.(p[0], p[1]) || 0)); },
    // and where one goes on the table's edge, `sd` 1 for the hand at +n
    edgeAt: (sd) => { const p = at([sd * 0.2 * k, S.edge + 0.035 * k]); return world(p[0], p[1], S.top + (L.baseAt?.(p[0], p[1]) || 0)); },
  };
}

// ── the parts, each off its own time `p`, 0 to 1 ──
// Drawing it out: the hand goes to the back, then it comes, then the hand lets go. { e: how far out, k: the hand's hold, lean }
export function pullAt(p, back = false) {
  const e = smooth(0.24, 0.86, p), hold = smooth(0, 0.22, p) * (1 - smooth(0.86, 1, p));
  // (over it to take hold, and back off it as it comes; putting it back is the lean going in with it)
  const over = back ? hold * (0.45 + 0.55 * e) : hold * (1 - 0.85 * e);
  return { e: back ? 1 - e : e, k: hold, lean: CHAIR.lean * over };
}
// The hitch in under them, in two goes: how far the seat has come (0 to 1), and each foot, the leading one first: how far
// it's come (`f`) and how high it's lifted (`up`, 0 to 1). Coming in, the seat's drawn up to the feet and then they step on,
// each a half step a go; `back` from the table is that run backwards, the feet drawn in and then the seat pushed off them.
// The other way about, legs already out in front would have to reach further than they go, and the hips came down off the seat
const HITCH = [[0.08, 0.3], [0.5, 0.72]], STEPS = [[[0.24, 0.42], [0.66, 0.84]], [[0.36, 0.54], [0.8, 0.98]]];
export function hitch(p, back = false) {
  const q = clamp(back ? 1 - p : p), go = (v) => (back ? 1 - v : v);
  const e = 0.52 * smooth(...HITCH[0], q) + 0.48 * smooth(...HITCH[1], q);
  const foot = STEPS.map((g) => {
    const u = g.map(([a, b]) => clamp((q - a) / (b - a))), far = u.map((x) => smooth(0.14, 0.86, x));
    return { f: go(0.52 * far[0] + 0.48 * far[1]), up: Math.sin(Math.PI * u[0]) + Math.sin(Math.PI * u[1]) };
  });
  return { e: go(e), foot, heave: HITCH.reduce((n, [a, b], i) => n + (i ? 0.8 : 1) * Math.sin(Math.PI * clamp((q - a + 0.06) / (b - a + 0.12))), 0) };
}
// the hand on the table's edge that does it, 0 to 1
export const edgeHold = (p) => smooth(0, 0.14, p) * (1 - smooth(0.84, 1, p));

// The chairs that are out as rows for the shader (gl/slide-glsl.js slideRows): `out` is [{ plan, e, turn }], and `pieceNo`
// gl/room-chunk.js's, handed in since this file is in what every player loads first and that one isn't
export function chairRows(L, out, pieceNo) {
  return out.map(({ plan: { S, s }, e, turn }) => {
    const a = L.world(s.u, s.v, 0), b = L.world(s.u - S.dir[0] * S.d * e, s.v - S.dir[1] * S.d * e, 0), c = L.world(S.own.u, S.own.v, 0);
    return { no: pieceNo(L, S.own), dx: b[0] - a[0], dz: b[2] - a[2], turn, x: c[0], z: c[2] };
  });
}
