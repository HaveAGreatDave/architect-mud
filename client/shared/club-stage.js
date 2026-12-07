// A CLUB'S STAGES: the shapes a dancer works on past the plain rectangular stage and runway. A round
// stage with stools at its rail, a catwalk that bows as it runs, a stage cut like a leaf, the knot a
// catwalk starts from, and a curved booth to watch them from (docs/proposals/cherry-pit-interior.md).
//
// One set of numbers, read three ways: the walker and the seats (room-layout.js contribute), where a
// dancer stands at her pole (plugins/roomstage polePostsOf) and the drawing (gl/room-club.js). So she
// stands where her pole's drawn, and nobody walks through a stage's lip.
//
// Everything here is in the piece's own frame, in metres: x across it (its right as you face out of
// it), z out of its front, y up. `p` is a placed piece ({ w, d, h, ... } and the look keys rowLook
// passes on: `bend`, `poles`, `stools`, `gap`, `tip`).

export const CLUB_STAGES = Object.freeze(['roundstage', 'catwalk', 'leafstage', 'knot', 'stagesteps']);
// The stools round a round stage: how far out past its lip they stand, how tall a stool is, and how
// many degrees of the ring are left open where a catwalk comes in (`gap`, degrees off the front).
export const RAIL_STOOL = Object.freeze({ out: 0.5, seat: 0.76, r: 0.2, open: 54 });
// A pole's own place in front of the dancer at it (actor-pole.js POLE.z): she stands this far behind it.
export const POLE_BACK = 0.25;

// ── a round stage ───────────────────────────────────────────────────────────────────────────────
// Its stools as [{ x, z, a }]: `a` is the angle round from the front (z+), turning toward +x. The ring
// leaves `open` degrees free round `gap` when the piece has one, where a catwalk meets it.
export function railStools(p) {
  const R = p.w / 2 + RAIL_STOOL.out, n = Math.max(0, Math.min(16, Math.round(Number(p.stools) || 0)));
  if (!n) return [];
  const gap = Number.isFinite(p.gap) ? p.gap * Math.PI / 180 : null, open = gap === null ? 0 : RAIL_STOOL.open * Math.PI / 180;
  const span = 2 * Math.PI - open, start = gap === null ? 0 : gap + open / 2, out = [];
  for (let i = 0; i < n; i++) {
    const a = start + (gap === null ? i / n : (i + 0.5) / n) * span;
    out.push({ x: Math.sin(a) * R, z: Math.cos(a) * R, a });
  }
  return out;
}

// ── a catwalk ───────────────────────────────────────────────────────────────────────────────────
// Its middle line at t (0 at its back end, 1 at its front), bowed `bend` metres to its right at the
// middle: { x, z } and the way it runs there, { tx, tz }.
export function catwalkAt(p, t) {
  const b = Number(p.bend) || 0, z = -p.d / 2 + t * p.d, x = b * 4 * t * (1 - t);
  const dx = b * 4 * (1 - 2 * t), l = Math.hypot(dx, p.d) || 1;
  return { x, z, tx: dx / l, tz: p.d / l };
}

// ── a leaf ──────────────────────────────────────────────────────────────────────────────────────
// It lies along x, its stalk at one end and its point at the other (`tip`: 'left' puts the point at
// -x, else +x), its front edge facing z+. `s` runs 0 at the stalk to 1 at the point. The midrib bows a
// little toward the front, and the leaf is widest a little before halfway, as a real one is.
const tipSign = (p) => (p.tip === 'left' ? -1 : 1);
export function leafAt(p, s) {
  const sg = tipSign(p), x = sg * (-p.w / 2 + s * p.w), mid = 0.07 * p.d * Math.sin(Math.PI * s);
  const half = (p.d / 2) * Math.pow(Math.sin(Math.PI * Math.pow(Math.max(0, Math.min(1, s)), 0.85)), 0.8);
  return { x, z: mid, half };
}
// Its outline, front edge from stalk to point and back edge from point to stalk: [[x, z], ...]
export function leafOutline(p, n = 24) {
  const front = [], back = [];
  for (let i = 0; i <= n; i++) { const q = leafAt(p, i / n); front.push([q.x, q.z + q.half]); back.push([q.x, q.z - q.half]); }
  return [...front, ...back.reverse()];
}

// ── where the poles are ─────────────────────────────────────────────────────────────────────────
// [{ x, z }] in the piece's frame. A round stage has one at its middle; a leaf two along its midrib
// (`poles` 1 to 3 changes it); the rectangular stage one in its front half and the runway one at its tip.
// A catwalk and a knot have none: they're for walking on.
export function polesOf(p) {
  if (p.form === 'roundstage') return [{ x: 0, z: 0 }];
  if (p.form === 'leafstage') {
    const n = Math.max(1, Math.min(3, Math.round(Number(p.poles) || 2)));
    return Array.from({ length: n }, (_, i) => { const q = leafAt(p, n === 1 ? 0.5 : 0.3 + (0.4 * i) / (n - 1)); return { x: q.x, z: q.z }; });
  }
  if (p.form === 'stage') return [{ x: 0, z: (p.d / 2) * 0.2 }];
  if (p.form === 'runway') return [{ x: 0, z: p.d / 2 - 0.35 }];
  return [];
}
// Which a dancer is put on first: a round stage is a headline spot, then a leaf, a runway, a stage.
export const POLE_RANK = Object.freeze({ roundstage: 0, leafstage: 1, runway: 2, stage: 3 });

// ── what a walker can't pass ────────────────────────────────────────────────────────────────────
// The piece as boxes in its own frame, [x0, x1, z0, z1], for the caller to turn into the room. A round
// thing is three boxes (a cross and a square), a curve a run of short ones; close enough for a walker
// who keeps a body's width off them anyway.
export function stageBoxes(p) {
  const out = [];
  if (p.form === 'roundstage' || p.form === 'knot') {
    const R = p.w / 2;
    for (const [a, b] of [[R * 0.62, R], [R, R * 0.62], [R * 0.84, R * 0.84]]) out.push([-a, a, -b, b]);
    return out;
  }
  if (p.form === 'catwalk') {
    const n = Math.max(2, Math.ceil(p.d / 0.4)), hw = p.w / 2;
    for (let i = 0; i < n; i++) {
      const q = catwalkAt(p, (i + 0.5) / n), half = p.d / n / 2 + 0.05;
      // a short box along the line here: across it hw, along it half
      const ax = q.tz, az = -q.tx, ex = Math.abs(ax) * hw + Math.abs(q.tx) * half, ez = Math.abs(az) * hw + Math.abs(q.tz) * half;
      out.push([q.x - ex, q.x + ex, q.z - ez, q.z + ez]);
    }
    return out;
  }
  if (p.form === 'stagesteps') return [[-p.w / 2, p.w / 2, -p.d / 2, p.d / 2]];
  if (p.form === 'leafstage') {
    const n = Math.max(4, Math.ceil(p.w / 0.3));
    for (let i = 0; i < n; i++) {
      const a = leafAt(p, i / n), b = leafAt(p, (i + 1) / n), half = Math.max(a.half, b.half) * 0.9;
      if (half < 0.08) continue;
      out.push([Math.min(a.x, b.x), Math.max(a.x, b.x), (a.z + b.z) / 2 - half, (a.z + b.z) / 2 + half]);
    }
    return out;
  }
  return out;
}

// ── the way up ──────────────────────────────────────────────────────────────────────────────────
// A stage's top is somewhere you can stand, but only from its steps (`stagesteps`): a short flight whose
// top is the stage's own height, its foot at its front (z+) and its top tread at its back (z-), against
// the stage. Its treads are STAGE_STEP.risers - 1 boxes of rising height; the stage itself is the last.
// A stage is solid to anyone standing lower than `stageReach` (room-layout.js gives its solids that `y`),
// which is just under the top tread and over a rail stool's seat, so you get up from the steps and not
// off a stool or the floor.
export const STAGE_STEP = Object.freeze({ risers: 5 });
export const stageReach = (h) => h * (STAGE_STEP.risers - 1) / STAGE_STEP.risers - 0.02;
// the treads as [x0, x1, z0, z1, y], the lowest at the front
export function stepTreads(p) {
  const n = STAGE_STEP.risers - 1, g = p.d / n, out = [];
  for (let i = 0; i < n; i++) out.push([-p.w / 2, p.w / 2, p.d / 2 - (i + 1) * g, p.d / 2 - i * g, (p.h * (i + 1)) / STAGE_STEP.risers]);
  return out;
}

// ── a curved booth ──────────────────────────────────────────────────────────────────────────────
// A pod booth: a bench round the back of a round table, open to the front (z+). The bench's arc is
// centred on the table and runs `POD.arc` degrees either side of straight back. At 112 its ends curled round past the table and shut the way in; at 76 they stop behind the table's middle, so the front is open
export const POD = Object.freeze({ arc: 76, seatD: 0.55, back: 0.16, seat: 0.46, table: 0.5, tableH: 0.72 });
export function podOf(p) {
  // the table's middle, and the bench's outer radius, to fit the piece's width and depth
  const R = Math.min(p.w / 2, p.d - 0.05), cz = p.d / 2 - R;
  return { R, cz, rSeat: R - POD.back - POD.seatD / 2, a: POD.arc * Math.PI / 180 };
}
// where people sit in it: [{ x, z }] round the arc, facing the table
export function podSeats(p) {
  const { R, cz, rSeat, a } = podOf(p), n = Math.max(3, Math.min(6, Math.round((2 * a * rSeat) / 0.62)));
  return Array.from({ length: n }, (_, i) => { const t = -a + (2 * a * (i + 0.5)) / n; return { x: Math.sin(t) * rSeat, z: cz - Math.cos(t) * rSeat, t }; }).map((q) => ({ ...q, R }));
}
// its back and table as boxes, [x0, x1, z0, z1], and its seat ring as boxes at the seat's height
export function podBoxes(p) {
  const { R, cz, a } = podOf(p), solid = [], seat = [], n = 9;
  for (let i = 0; i < n; i++) {
    const t0 = -a + (2 * a * i) / n, t1 = -a + (2 * a * (i + 1)) / n;
    const ring = (r) => [[Math.sin(t0) * r, cz - Math.cos(t0) * r], [Math.sin(t1) * r, cz - Math.cos(t1) * r]];
    const box = (pts) => [Math.min(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[1]))];
    solid.push(box([...ring(R), ...ring(R - POD.back)]));
    seat.push(box([...ring(R - POD.back), ...ring(R - POD.back - POD.seatD)]));
  }
  solid.push([-POD.table, POD.table, cz - POD.table, cz + POD.table]);
  return { solid, seat };
}
