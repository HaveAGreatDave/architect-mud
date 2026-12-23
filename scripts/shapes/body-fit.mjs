// THE BODY FIT: the figure's torso, arms and legs measured off a reference body mesh, one table per body:
// the man's client/game/js/panels/figure-body-ref.js, the woman's figure-body-ref-woman.js (docs/proposals/
// hd-figure.md, "The fitted body").
//
//   node scripts/shapes/body-fit.mjs [--body man|woman]            measure and write the table (both bodies bare)
//   node scripts/shapes/body-fit.mjs [--body man|woman] --check    measure and compare with the written table; no write
//
// A reference is a shape-only mesh (tools/mesh-gen, Hunyuan3D) of a person in an A-pose, y up, facing +z,
// their left hand on +x. It's sliced: the torso level by level, each arm across its own axis, each leg level
// by level. Each slice is a ring of radii at REF_K angles round its own centre, the left and the mirrored
// right averaged so the body is symmetric. Then every station is put on our skeleton: the soles, the
// crotch and the shoulder joint go where figure.js has them, and the arm's straight axis (A-pose) becomes
// our hanging arm, shoulder to wrist. Widths take the stature's scale.

import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { parseGLB } from '../../client/shared/glb.js';
import { bucketed, slice, flat, ray2, pieceAt, span, middle } from './body-slice.mjs';

const K = 64;
const CHECK = process.argv.includes('--check');
const bi = process.argv.indexOf('--body'), BODY_NAME = bi > 0 ? process.argv[bi + 1] : null;
// with no --body, both, one after the other
if (!BODY_NAME) {
  let bad = 0;
  for (const b of ['man', 'woman']) bad |= spawnSync(process.execPath, [process.argv[1], '--body', b, ...(CHECK ? ['--check'] : [])], { stdio: 'inherit' }).status;
  process.exit(bad ? 1 : 0);
}

// ── each reference's landmarks, in its own units ───────────────────────────────────────────────────
//   floor   under the soles: anything below is the generator's base slab, not the body
//   midX    the body's midline
//   crotch  where the reference's torso meets the legs: matched to O.crotch. The man's is 8.5 cm over where his
//           legs part; the woman's is placed so her torso and legs take the same stretch onto ours as his
//   armpit  where the arms part from the body
//   joint   the left shoulder joint, from the midline, on the upper arm's line
//   neck    the trapezius meets the neck
//   crown   the top of the head
//   tilt    the upper arm's axis off vertical, radians (armAxisDeg in the report)
const BODIES = {
  man: {
    src: 'tools/mesh-gen/out/image_2026-12-13_205033819/mesh.glb', out: 'client/game/js/panels/figure-body-ref.js',
    R: { floor: -0.985, midX: 0.044, sole: -0.985, crotch: -0.10, armpit: 0.39, joint: [0.182, 0.585], neck: 0.705, crown: 0.992 },
    tilt: 0.4416,
    hold: [1.19, 1.21, 1.3],   // under the armpit (ours, 1.225): the row the slivers are held to, then the hold let go
    shoulder: [1.3, 1.37],     // our heights over which the shoulder goes from the arm's rings to the torso's
    // His ribcage is a barrel: 30 cm front to back at our stature, where the average man (ANSUR II, NATICK/TR-15/007)
    // is 25.4. So its depth is taken in over these heights (off, full, full, off), the front more than the back. The
    // width stays, since the shoulders and the arms are set to it.
    ribcage: { y: [1.02, 1.19, 1.33, 1.44], front: 0.79, back: 0.87 },
  },
  woman: {
    src: 'tools/mesh-gen/out/image_2026-12-13_213011382/mesh.glb', out: 'client/game/js/panels/figure-body-ref-woman.js',
    R: { floor: -1.02, midX: -0.004, sole: -1.0, crotch: -0.11, armpit: 0.45, joint: [0.17, 0.575], neck: 0.70, crown: 0.991 },
    tilt: 0.5329,
    hold: [1.249, 1.269, 1.359], // her armpit is 6 cm higher on ours (1.285)
    shoulder: [1.36, 1.43],
    // Her breasts come off: the build's bust (figure.js bustDome) puts them back at the size each woman has. Each
    // angle's radius over the band is held to the line from the row under the bust to the row over it, bowed out a
    // little for the ribs, on the angles either side of the breastbone, which keeps its own.
    flatten: { y: [1.2, 1.44], bow: 0.012, at: 58, width: 30 },
  },
};
const BODY = BODIES[BODY_NAME];
if (!BODY) { console.error(`body-fit: no body '${BODY_NAME}' (man, woman)`); process.exit(1); }
const { src: SRC, out: OUT, R } = BODY;
// ── ours (figure.js FIGURE_BONES, bind space, metres) ─────────────────────────────────────────────
const O = { crotch: 0.812, joint: [0.195, 1.39], jointZ: -0.01, elbow: 1.1, wrist: 0.85, hip: [0.095, 0.92], ankle: 0.08, sole: 0.0 };
// the stature's scale, our crown over the reference's, sole to crown: the man's is 0.8875, and the woman's puts her
// crown where his is (her own stature is a scale on the whole figure, figure.js `stature`)
const S_H = BODY_NAME === 'man' ? 0.8875 : (0.8875 * (0.992 + 0.985)) / (R.crown - R.sole);
const ARM_HAND_Z = -0.004; // figure.js ARM's centre depth at the wrist, where the hand is built
const SHOULDER_HAND = BODY.shoulder; // our heights over which the shoulder goes from the arm's to the torso's

const glb = readFileSync(SRC);
const all = parseGLB(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length));
const tris = [];
for (let i = 0; i < all.length; i += 3) {
  const a = all[i], b = all[i + 1], c = all[i + 2];
  if (Math.min(a[1], b[1], c[1]) > R.floor) for (const p of [a, b, c]) tris.push([p[0] - R.midX, p[1], p[2]]);
}
const MY = bucketed(tris, 1, 2048);

// The reference with its arms let down: each turned about its shoulder joint to hang straight, as ours does in
// bind, by a weight that goes from the torso to the arm across the joint. Only the top of the shoulder is
// measured on it (a level slice through a raised deltoid comes out pointed); the arm's own rings are measured
// on the A-pose, where the arm is clear of the body.
const ARM_TILT = BODY.tilt;
function letDown(p) {
  const side = p[0] >= 0 ? 1 : -1, J = [side * R.joint[0], R.joint[1]];
  // (by how far out it is: the deltoid's top is over the joint, not past it along the arm)
  const w = smooth(R.joint[0] - 0.06, R.joint[0] + 0.03, side * p[0]);
  if (w <= 0) return p;
  const ph = -side * ARM_TILT * w, c = Math.cos(ph), s = Math.sin(ph), x = p[0] - J[0], y = p[1] - J[1];
  return [J[0] + x * c - y * s, J[1] + x * s + y * c, p[2]];
}
const DOWN = tris.map(letDown), MYD = bucketed(DOWN, 1, 2048);
if (process.env.FIT_DUMP) writeFileSync(process.env.FIT_DUMP, JSON.stringify(DOWN.map((p) => p.map((v) => Math.round(v * 1e4) / 1e4))));

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a) => { const l = Math.hypot(...a) || 1; return mul(a, 1 / l); };
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Rays out from a centre in a slice's plane; returns radii at K angles, angle 0 along u, π/2 along v.
// `cap(θ, r)` may shorten a ray (the torso stops at the shoulder joint; a limb stops at the midline).
function ring(segs2, c, cap) {
  const r = new Array(K), moved = segs2.map(([a, b]) => [[a[0] - c[0], a[1] - c[1]], [b[0] - c[0], b[1] - c[1]]]);
  for (let k = 0; k < K; k++) {
    const th = (k / K) * Math.PI * 2, dx = Math.cos(th), dy = Math.sin(th);
    let t = ray2(moved, dx, dy, 1e-5);
    if (cap) t = cap(th, t);
    r[k] = t;
  }
  return r;
}
// Fill rays that found nothing (or ran off past `max`) from their neighbours round the ring.
function mend(r, max) {
  const ok = r.map((t) => Number.isFinite(t) && t < max);
  if (!ok.some(Boolean)) return null;
  return r.map((t, k) => {
    if (ok[k]) return t;
    let a = k, b = k, da = 0, db = 0;
    do { a = (a - 1 + K) % K; da++; } while (!ok[a]);
    do { b = (b + 1) % K; db++; } while (!ok[b]);
    return (r[a] * db + r[b] * da) / (da + db);
  });
}
const centroid = (r, c) => {
  let x = 0, y = 0;
  for (let k = 0; k < K; k++) { const th = (k / K) * Math.PI * 2; x += r[k] * Math.cos(th); y += r[k] * Math.sin(th); }
  return [c[0] + x / K, c[1] + y / K];
};
// A ring re-centred on its own middle, a couple of passes.
function settle(segs2, c, cap, max) {
  let r = null;
  for (let i = 0; i < 3; i++) {
    r = mend(ring(segs2, c, cap ? (th, t) => cap(th, t, c) : null), max);
    if (!r) return null;
    const n = centroid(r, c);
    if (Math.hypot(n[0] - c[0], n[1] - c[1]) < 1e-4) break;
    c = n;
  }
  return { c, r };
}
// The left ring and the mirror of the right one, averaged: angle θ on the right is π − θ on the left.
const mirror = (r) => r.map((_, k) => r[(K + K / 2 - k) % K]);
const avg = (a, b) => a.map((v, k) => (v + b[k]) / 2);

// ── the torso: level by level, round the sagittal line ─────────────────────────────────────────────
// Our torso runs crotch to the neck; the reference's levels map onto ours in two pieces, the crotch to the
// shoulder joint, then at the stature's scale above it.
const tY = (ry) => (ry <= R.joint[1] ? O.crotch + ((ry - R.crotch) * (O.joint[1] - O.crotch)) / (R.joint[1] - R.crotch) : O.joint[1] + (ry - R.joint[1]) * S_H);
const tRy = (y) => (y <= O.joint[1] ? R.crotch + ((y - O.crotch) * (R.joint[1] - R.crotch)) / (O.joint[1] - O.crotch) : R.joint[1] + (y - O.joint[1]) / S_H);
const TORSO_TOP = tY(R.neck);
// (above the armpit, the arms let down: the torso's ring is the whole round of the shoulder, one surface from the
// neck over the deltoid, and the arm's own top sits inside it. The two are crossed over 5 cm: switched at one row,
// the ring jumped 3 cm in at the front and back of the side there, a groove under each armpit, David 2026-12-14.)
function torsoRow(y) {
  const t = smooth(SHOULDER_HAND[0] - 0.015, SHOULDER_HAND[0] + 0.035, y);
  if (t <= 0) return torsoRowOf(y, MY);
  if (t >= 1) return torsoRowOf(y, MYD);
  const a = torsoRowOf(y, MY), b = torsoRowOf(y, MYD);
  if (!a || !b) return b || a;
  return a.map((v, i) => (i === 0 ? v : v + (b[i] - v) * t));
}
function torsoRowOf(y, mesh) {
  const ry = tRy(y);
  const segs = flat(slice(mesh, [0, ry, 0], [0, 1, 0]), [0, ry, 0], [1, 0, 0], [0, 0, 1]);
  // the sagittal line's front and back give the ring's centre
  const f = ray2(segs, 0, 1, 1e-5), bk = ray2(segs, 0, -1, 1e-5);
  const cz = Number.isFinite(f) && Number.isFinite(bk) ? (f - bk) / 2 : 0;
  // Nothing is cut here: above the armpit the ring takes in the arm's top where the slice joins them, and figure.js
  // stops the torso at the shoulder joint's plane with a rounded edge (SHOULDER_PLANE), where the old arm's deltoid
  // caps it. A hard cut here left a corner that couldn't be rounded after.
  const shoulder = 0;
  const cap = (th, t) => {
    const cx = Math.cos(th);
    if (shoulder > 0 && Math.abs(cx) > 1e-3) { const lim = (R.joint[0] + 0.004) / Math.abs(cx); return Math.min(t, t + (lim - t) * shoulder * (t > lim ? 1 : 0)); }
    return t;
  };
  const g = pieceAt(segs, [0, cz]) || segs;
  const r0 = mend(ring(g, [0, cz], cap), 0.5);
  if (!r0) return null;
  const r = avg(r0, mirror(r0));
  return [y, cz * S_H, ...r.map((t) => t * S_H)];
}
function smooth(e0, e1, x) { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); }

// ── an arm: across its own axis, shoulder joint to wrist ──────────────────────────────────────────
// The axis is the line through the upper arm's middles (taken level by level where the arm hangs free)
// from the joint; the slices are square to it. Ours hangs straight down from O.joint to O.wrist.
function armAxis(side) {
  const pts = [];
  for (let y = 0.1; y <= 0.36; y += 0.02) {
    const segs = flat(slice(MY, [0, y, 0], [0, 1, 0]), [0, y, 0], [1, 0, 0], [0, 0, 1]);
    // the arm's run: the outermost interval along x through the slice's middle depth
    const xs = [];
    for (const [a, b] of segs) for (const p of [a, b]) if (side * p[0] > 0.2) xs.push(side * p[0]);
    if (!xs.length) continue;
    const lo = Math.min(...xs), hi = Math.max(...xs);
    pts.push([(lo + hi) / 2, y]);
  }
  // least squares x = m·y + q
  const n = pts.length, sy = pts.reduce((s, p) => s + p[1], 0), sx = pts.reduce((s, p) => s + p[0], 0);
  const syy = pts.reduce((s, p) => s + p[1] * p[1], 0), sxy = pts.reduce((s, p) => s + p[0] * p[1], 0);
  const m = (n * sxy - sx * sy) / (n * syy - sy * sy);
  const J = [side * R.joint[0], R.joint[1], 0];
  return { J, a: norm([side * -m, -1, 0]), m };
}
// One slice of a limb: the outline holding `seed` (the arm or leg's own, once it hangs free of the torso), and
// its ring from that outline's middle. Where the outline is the torso's too (`fused`: at the shoulder, or the
// top of the thigh) the ring stays on the seed and `cap` stops the rays that would run into the body.
function limbSlice(segs, seed, cap) {
  const g = pieceAt(segs, seed);
  if (!g) return null;
  const fused = span(g) > 0.24;
  const s = fused ? settleOn(g, seed, cap) : settle(g, middle(g), null, 0.15);
  return s && { ...s, fused };
}
function settleOn(g, c, cap) {
  const r = mend(ring(g, c, cap ? (th, t) => cap(th, t, c) : null), 0.2);
  return r && { c, r };
}
function armRows(side, rows) {
  const { J, a } = armAxis(side);
  // out: square to the axis in the xy plane, away from the body; forward is +z
  const o0 = side > 0 ? norm([-a[1], a[0], 0]) : norm([a[1], -a[0], 0]);
  const frame = (n) => { const o = norm(sub(o0, mul(n, dot3(o0, n)))); let f = cross3(n, o); if (f[2] < 0) f = mul(f, -1); return { o, f }; };
  const cutAt = (p, n) => { const { o, f } = frame(n); return { segs: flat(slice(tris, p, n), p, o, f), o, f }; };
  // first, follow the arm down the straight axis for its middles
  const mids = [];
  let seed = [0, 0];
  for (let t = 0; t <= 0.7; t += 0.01) {
    const p = add(J, mul(a, t)), { segs, o, f } = cutAt(p, a), g = pieceAt(segs, seed);
    if (!g || span(g) > 0.24) continue;
    const c = middle(g); seed = c;
    mids.push({ t, P: add(p, add(mul(o, c[0]), mul(f, c[1]))) });
  }
  // the upper arm's line and the forearm's, through those middles; the elbow where they meet
  const line = (lo, hi) => { const m = mids.filter((q) => q.t >= lo && q.t <= hi), c = m.reduce((acc, q) => add(acc, q.P), [0, 0, 0]).map((v) => v / m.length); return { c, d: norm(sub(m[m.length - 1].P, m[0].P)) }; };
  const UP = line(0.2, 0.31), FO = line(0.43, 0.56);
  const onUp = (P) => add(UP.c, mul(UP.d, dot3(sub(P, UP.c), UP.d)));
  // the elbow: the middle of the two lines' closest approach
  const w0 = sub(UP.c, FO.c), b = dot3(UP.d, FO.d), d1 = dot3(UP.d, w0), e1 = dot3(FO.d, w0), den = 1 - b * b || 1e-9;
  const E = mul(add(add(UP.c, mul(UP.d, (b * e1 - d1) / den)), add(FO.c, mul(FO.d, (e1 - b * d1) / den))), 0.5);
  const S0 = onUp(J), LU = Math.hypot(...sub(E, S0));
  // a point along the bent arm, `s` reference units from the joint, and the slicing plane's normal there
  // (turned from the upper arm's to the forearm's over a few centimetres round the elbow)
  const along = (sArc) => {
    const P = sArc <= LU ? add(S0, mul(norm(sub(E, S0)), sArc)) : add(E, mul(FO.d, sArc - LU));
    const w = smooth(LU - 0.03, LU + 0.03, sArc), n = norm(add(mul(UP.d, 1 - w), mul(FO.d, w)));
    return { P, n };
  };
  const ringAt = (sArc, seed, limit) => {
    const { P, n } = along(sArc), { segs } = cutAt(P, n), g = pieceAt(segs, seed);
    if (!g) return null;
    if (span(g) > 0.24) {
      // the shoulder: the slice is the torso's too, so each ray is held to the free arm's own ring at most
      const r = mend(ring(g, seed, (th, t) => Math.min(t, limit ? limit(th) : 0.07)), 0.2);
      return r && { c: seed, r, fused: true };
    }
    const st = settle(g, middle(g), null, 0.15);
    return st && { ...st, fused: false };
  };
  // the wrist: the thinnest slice along the forearm before the hand
  let wS = LU + 0.25, best = Infinity;
  seed = [0, 0];
  for (let sArc = LU; sArc <= LU + 0.34; sArc += 0.004) {
    const st = ringAt(sArc, seed);
    if (!st || st.fused) continue;
    seed = st.c;
    const A = st.r.reduce((q, r) => q + r * r, 0);
    if (process.env.ARMDBG && side > 0) console.log('s', sArc.toFixed(3), 'A', A.toFixed(4));
    if (A < best) { best = A; wS = sArc; }
    else if (A > 1.12 * best) break; // past the wrist: the heel of the hand, then the fingers
  }
  // our arm in two pieces, so the elbow's crease is on our elbow: joint to elbow, then elbow to wrist
  const sOf = (y) => (y >= O.elbow ? ((O.joint[1] - y) * LU) / (O.joint[1] - O.elbow) : LU + ((O.elbow - y) * (wS - LU)) / (O.elbow - O.wrist));
  // the free arm's first ring, the most the shoulder's rings may reach at each angle
  let free = null;
  seed = [0, 0];
  for (let sArc = 0; sArc < LU && !free; sArc += 0.005) { const st = ringAt(sArc, seed); if (st && !st.fused) free = st; }
  const limit = free ? (th) => (Math.cos(th) > 0.35 ? 1.6 : 1.0) * free.r[Math.round((th / (Math.PI * 2)) * K) % K] + Math.hypot(...free.c) : null;
  const out2 = [];
  seed = free ? free.c : [0, 0];
  for (const y of rows) {
    const sArc = sOf(y), st = ringAt(sArc, seed, limit);
    if (!st) { out2.push(null); continue; }
    if (!st.fused) seed = st.c;
    out2.push({ y, c: st.c, r: st.r });
  }
  return { rows: out2, wT: wS, axis: UP.d, z: S0[2], LU };
}

// ── a leg: level by level, round its own middle ───────────────────────────────────────────────────
// The reference's sole to crotch goes to ours; the leg's line (hip to ankle, through the middles) is
// straightened onto our hanging leg, with what's left of each middle kept as the ring's offset.
const lY = (ry) => O.sole + ((ry - R.sole) * (O.crotch - O.sole)) / (R.crotch - R.sole);
// (above the crotch a leg's ring is the hip and the seat, so it's sampled where the torso's ring at that height is)
const lRy = (y) => (y > O.crotch ? tRy(y) : R.sole + ((y - O.sole) * (R.crotch - R.sole)) / (O.crotch - O.sole));
function legRows(side, rows) {
  // a ray in across the midline would find the other leg, or the torso above the crotch: stop it there
  // (above the crotch the torso is the body's middle: a leg's inner side stops 2 cm short of the midline, or
  // its flat edge stands out of the groin and the cleft)
  const at = (y, seed) => { const ry = lRy(y), m = y > O.crotch ? 0.022 : 0;
    const cap = (th, t, c) => { const dx = Math.cos(th) * side; return dx < -1e-3 ? Math.min(t, Math.max(0.005, Math.abs(c[0]) - m) / -dx) : t; }; return limbSlice(flat(slice(MY, [0, ry, 0], [0, 1, 0]), [0, ry, 0], [1, 0, 0], [0, 0, 1]), seed, cap); };
  // start at the knee, where the leg is surely its own, and follow it up and down
  const knee = rows.reduce((m, y) => (Math.abs(y - 0.5) < Math.abs(m - 0.5) ? y : m));
  const got = new Map();
  for (const dir of [1, -1]) {
    let seed = [side * 0.13, 0];
    const ys = rows.filter((y) => (dir > 0 ? y >= knee : y <= knee)).sort((p, q) => dir * (p - q));
    for (const y of ys) {
      const s = at(y, seed);
      if (!s) continue;
      if (!s.fused) seed = s.c;
      got.set(y, { y, c: s.c, r: side > 0 ? s.r : mirror(s.r) });
    }
  }
  return rows.map((y) => got.get(y) || null);
}

// ── measure ──────────────────────────────────────────────────────────────────────────────────────
const report0 = {};
const round = (v) => Math.round(v * 10000) / 10000;

const ARM_TOP = 1.418, ARM_BOT = O.wrist - 0.005;
const armYs = [];
for (let y = ARM_TOP; y >= ARM_BOT - 1e-9; y -= 0.006) armYs.push(y);
const AL = armRows(1, armYs), AR = armRows(-1, armYs);

const LEG_TOP = 0.975, LEG_BOT = 0.068;
const legYs = [];
for (let y = LEG_TOP; y >= LEG_BOT - 1e-9; y -= 0.006) legYs.push(y);
const LL = legRows(1, legYs), LR = legRows(-1, legYs);
// the leg's line: a least-squares fit to the middles from the crotch to the ankle, both legs
const mids = [];
for (let i = 0; i < legYs.length; i++) if (LL[i] && LR[i] && legYs[i] < O.crotch - 0.03) mids.push([legYs[i], (LL[i].c[0] - LR[i].c[0]) / 2, (LL[i].c[1] + LR[i].c[1]) / 2]);
const fit = (col) => { const n = mids.length, sy = mids.reduce((s, p) => s + p[0], 0), sv = mids.reduce((s, p) => s + p[col], 0), syy = mids.reduce((s, p) => s + p[0] * p[0], 0), syv = mids.reduce((s, p) => s + p[0] * p[col], 0); const m = (n * syv - sy * sv) / (n * syy - sy * sy); return { m, q: (sv - m * sy) / n }; };
const lineX = fit(1), lineZ = fit(2);

// The body's depth goes on ours at two places: the legs' line at our hip joint is z = 0, and the arms' line at
// our shoulder joint is O.jointZ, so each limb turns about its own middle. Between them the torso is sheared
// from one to the other: its stance is our skeleton's.
const Z0 = (lineZ.m * O.hip[1] + lineZ.q) * S_H, ZS = ((AL.z + AR.z) / 2) * S_H - O.jointZ;
const zShift = (y) => Z0 + (ZS - Z0) * smooth(O.hip[1], O.joint[1], y);

const torso = [];
for (let y = O.crotch; y <= TORSO_TOP + 1e-9; y += 0.005) { const r = torsoRow(y); if (r) { r[1] -= zShift(y); torso.push(r.map(round)); } }

// Under the armpit the slices take in slivers of the arm where it meets the lats: each angle's radius there is held
// to the row's just below it, the hold let go up to the shoulder, where figure.js stops the torso at the joint's plane.
{
  const [h0, h1, h2] = BODY.hold, base = torso.reduce((m, r) => (Math.abs(r[0] - h0) < Math.abs(m[0] - h0) ? r : m));
  for (const r of torso) {
    if (r[0] <= base[0] || r[0] >= h2) continue;
    const t = smooth(h1, h2, r[0]);
    for (let k = 2; k < r.length; k++) r[k] = round(r[k] * t + Math.min(r[k], base[k] * 1.03) * (1 - t));
  }
}

// The ribcage's depth: each point of a row drawn in toward z = 0, the front and the back by their own amounts (eased
// into each other round the sides), and the ring read again at its K angles round its own moved centre.
if (BODY.ribcage) {
  const { y: [y0, y1, y2, y3], front, back } = BODY.ribcage;
  for (const r of torso) {
    const w = smooth(y0, y1, r[0]) * (1 - smooth(y2, y3, r[0]));
    if (w <= 0) continue;
    const at = (sn) => 1 + (back + (front - back) * smooth(-0.8, 0.8, sn) - 1) * w, cz = r[1] * at(0), pts = [];
    for (let k = 0; k < K; k++) { const a = (k / K) * Math.PI * 2, sn = Math.sin(a); pts.push([r[2 + k] * Math.cos(a), (r[1] + r[2 + k] * sn) * at(sn)]); }
    const seen = mend(ring(pts.map((p, k) => [p, pts[(k + 1) % K]]), [0, cz]), 0.5);
    r[1] = round(cz);
    for (let k = 0; k < K; k++) r[2 + k] = round(seen[k]);
  }
}

if (BODY.flatten) {
  const { y: [y0, y1], bow, at, width } = BODY.flatten, rowAt = (y) => torso.reduce((m, r) => (Math.abs(r[0] - y) < Math.abs(m[0] - y) ? r : m));
  const lo = rowAt(y0), hi = rowAt(y1);
  for (const r of torso) {
    if (r[0] <= lo[0] || r[0] >= hi[0]) continue;
    const t = (r[0] - lo[0]) / (hi[0] - lo[0]);
    for (let k = 0; k < K; k++) {
      const deg = (k / K) * 360, off = Math.min(Math.abs(deg - at), Math.abs(deg - (180 - at)));
      if (deg > 180) continue;
      const w = Math.exp(-((off / width) ** 2));
      // the wall in the row's own frame: each row's radius is from its own centre, so the line runs between points
      const a = (k / K) * Math.PI * 2, wall = (p) => { const x = p[2 + k] * Math.cos(a), z = p[1] + p[2 + k] * Math.sin(a); return [x, z]; };
      const P = wall(lo), Q = wall(hi), x = P[0] + (Q[0] - P[0]) * t, z = P[1] + (Q[1] - P[1]) * t;
      const rw = Math.hypot(x, z - r[1]) + bow * Math.sin(Math.PI * t);
      if (r[2 + k] > rw) r[2 + k] = round(r[2 + k] + (rw - r[2 + k]) * w);
    }
  }
}

const arm = [];
for (let i = 0; i < armYs.length; i++) {
  const l = AL.rows[i], r = AR.rows[i];
  if (!l || !r) continue;
  // the ring's offset off the arm's own (straightened) line: out, away from the body, and forward. The line is
  // on our joint at the shoulder and comes onto our hand's depth at the wrist; the joint's own offset (ours
  // sits wider than the reference's) is taken up over the upper arm
  const y = armYs[i], toHand = smooth(1.05, O.wrist, y);
  const cOut = ((l.c[0] + r.c[0]) / 2) * S_H, cZ = ((l.c[1] + r.c[1]) / 2) * S_H + O.jointZ * (1 - toHand) + ARM_HAND_Z * toHand;
  const shift = (R.joint[0] * S_H - O.joint[0]) * smooth(1.2, 1.39, y);
  const inK = 1 - 0.04 * smooth(SHOULDER_HAND[0], SHOULDER_HAND[1], y);
  arm.push([round(y), round(cOut + shift), round(cZ), ...avg(l.r, mirror(r.r)).map((t) => round(t * S_H * inK))]);
}

// (The arm's top isn't grown to meet the torso's round: it closes inside it as a dome (figure.js DELT), and a
// grown top stood the upper arm out past the deltoid.)

const leg = [];
for (let i = 0; i < legYs.length; i++) {
  const l = LL[i], r = LR[i];
  if (!l || !r) continue;
  // Below the knee the leg is straightened onto ours (the reference stands with its feet apart); from the thigh
  // up it's where the reference has it against the torso, or its top, the hip and the seat, would stand off it.
  const y = legYs[i], cx = (l.c[0] - r.c[0]) / 2, cz = (l.c[1] + r.c[1]) / 2, w = smooth(0.6, O.crotch, y);
  const out = (cx - (lineX.m * y + lineX.q)) * S_H * (1 - w) + (cx * S_H - O.hip[0]) * w;
  const fwd = (cz - (lineZ.m * y + lineZ.q)) * S_H * (1 - w) + (cz * S_H - zShift(y)) * w;
  // (above the crotch the torso draws the same surface: the leg sits 2% inside it, or the two fight)
  const inK = 1 - 0.02 * smooth(O.crotch, O.crotch + 0.03, y);
  leg.push([round(y), round(out), round(fwd), ...avg(l.r, r.r).map((t) => round(t * S_H * inK))]);
}

const report = { ...report0,
  torso: torso.length, arm: arm.length, leg: leg.length, torsoTop: round(TORSO_TOP), zHip: round(Z0), zShoulder: round(ZS),
  armAxisDeg: round((Math.atan2(Math.abs(AL.axis[0]), -AL.axis[1]) * 180) / Math.PI), wrist: round(AL.wT), elbow: round(AL.LU), legLine: { x: lineX, z: lineZ },
};
console.log(JSON.stringify(report));

const body = `// GENERATED by scripts/shapes/body-fit.mjs --body ${BODY_NAME} from ${SRC}: do not edit by hand.
// The fitted ${BODY_NAME === 'man' ? 'male' : 'female'} body (docs/proposals/hd-figure.md, "The fitted body"): rings of REF_K radii round each
// station's centre, angle 0 out to the side (for a limb, away from the body), π/2 forward. Bind space, metres.
//   REF_TORSO rows: [y, cz, ...radii] round (0, cz)
//   REF_ARM rows:   [y, out, forward, ...radii], the left arm, its centre off the shoulder joint's line
//   REF_LEG rows:   [y, out, forward, ...radii], the left leg, its centre off the hip joint's line
export const REF_K = ${K};
export const REF_TORSO = ${JSON.stringify(torso)};
export const REF_ARM = ${JSON.stringify(arm)};
export const REF_LEG = ${JSON.stringify(leg)};
`;
if (CHECK) {
  let old = '';
  try { old = readFileSync(OUT, 'utf8'); } catch { /* none yet */ }
  if (old !== body) { console.error(`${OUT} is out of date: run node scripts/shapes/body-fit.mjs`); process.exit(1); }
  console.log('body-fit: the table matches the reference');
} else {
  writeFileSync(OUT, body);
  console.log('wrote ' + OUT);
}
