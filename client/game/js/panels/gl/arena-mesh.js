// GLASS 2 · THE ARENA'S GEOMETRY, AS TRIANGLES.
//
// The 2-D rink (rink/figure.js) draws each man as shaded paths, a few hundred gradient
// fills a body, and a second time for his reflection. That is what dropped frames on a
// big hit. Here the same body is built as a few hundred lit triangles from the same 21
// joints, with the same proportions, and the GPU draws it twice (once mirrored in the ice)
// for next to nothing.
//
// ⚠ NOTHING HERE TOUCHES WEBGL. It fills Float32Arrays, so it runs in node and the smoke
// gate can build every body, ragdoll and severed limb and check the numbers are finite.
//
// Vertex layout, 13 floats: position (3), normal (3), colour RGBA (4), uv (2), texture
// weight (1). A zero normal means UNLIT (the crowd, the ads, a beacon): the shader takes
// the colour as it is. Texture weight 1 multiplies the colour by the batch's texture.

import { V, clamp, lerp, rotZ, footFrame } from '../rink/util.js';
import { rinkFace } from '../rink/faces.js';
import { headMesh, hairMesh, weightedFace, SCULPT_HEADS, HEAD_FEAT } from '../actor-head.js';
import { maskColours, OFFICIAL_KIT, MEDIC_KIT, CREW_KIT } from '../rink/hud.js';
import { FLANK, cupColour, kenWave, LIVERY_W, LIVERY_H } from '../rink/livery.js';
import { CUP_DESIGNS } from '../../../../shared/cup-design.js';
import { GOOSE_PARTS, GOOSE_T, GOOSE_H } from '../../../../shared/goose-emblem.js';
import { buildStick, stickLook } from './arena-stick.js';

export const STRIDE = 13;

// ── THE HEAD, FROM THE STREET FIGURES' GENERATOR ──────────────────────────────────────────────
// When the renderer hands over `o.heads`, a body's head is a record for gl/arena-heads.js to draw
// (actor-head.js's skull, ears and hair, with a face from the atlas in actor-faces.js) instead of
// the primitives below, which stay for the smoke gate and anything else that asks for no records.
// The helmet, the cage and the visor are still built here, round the head.
// HEAD_S takes the generator's metres to the rink's feet, a little over life size so the head
// fills the helmet the old one was made for; HEAD_A is the point of the bind-space head that sits
// on the rig's head joint (the middle of the skull, between chin and crown).
export const HEAD_S = 3.2808 * 1.15;
// How far a sculpted face below the nose is lifted, in the head's metres: the face in thirds, as gl/figure-hd.js faceLift.
export const FACE_UP = 0.012;
const HEAD_A = [0, 1.635, -0.006];
// Where HEAD_A goes, forward and up of the head joint, in feet.
export const HEAD_AT = [0.02, -0.03];
// The helmet round it: the shell's middle (forward, up of the head joint), the front opening
// (the shell's quads facing further forward than HELM_OPEN and lower than the brow are left out)
// and the brim's height, which the cage and the visor hang from. ⚠ The arena smoke measures every
// haircut against this shell: move one number and run it.
export const HELM_C = [-0.02, 0.08], HELM_OPEN = 0.45, HELM_BROW = 0.15, BRIM_U = 0.12;
// The stick's shaft where the hands go round a kitted figure, its radius in feet: a pro shaft is about an inch by
// three quarters. rink/figure-rig.js closes the figure's fist round it (rinkGripHold).
export const STICK_R = 0.037;
// How far in front of the head joint the cage and the visor stand at height `u`: off the face,
// pulled in toward the chin, and in to the shell at the brim.
export function faceRad(R, u) {
  // (0.03 ft is the sculpted nose's clearance)
  return 0.03 + (u > -0.05 ? R * (1.12 - 0.5 * (u + 0.05)) : R * 1.12 * (1 - Math.max(0, -u - 0.2) * 0.35));
}
// actor-head.js's hair styles are numbered: cropped, neat and parted, tousled, long, a quiff.
const TOUSLED = 2, LONG = 3, QUIFF = 4;
// The record: `M` takes a bind-space point (metres, Y up, facing +Z, left hand on +X) to the rink
// (feet, Z up), column-major for GL; `lv` is the level, `face` the player's pick (rink/faces.js),
// `hs` the hair mesh to draw. Under a helmet a quiff is cropped, since it stands out of the shell,
// and under a keeper's mask long hair is tucked in, since the backplate sits close.
// Fh, Sd and Uh are the head's forward, left and up, so the map has no mirror in it.
export function headRecord(C, Fh, Sd, Uh, o, lv = 1, blood = 0, helmet = false) {
  const s = HEAD_S, X = V.mul(Sd, s), Y = V.mul(Uh, s), Z = V.mul(Fh, s);
  const face = rinkFace(o);
  // a sculpted face's lower half rides up (HEAD_VS uFaceUp), so the head sinks by as much and the chin stays where the strap is
  const T = V.sub(C, V.add(V.add(V.mul(X, HEAD_A[0]), V.mul(Y, HEAD_A[1] + (face.paint ? FACE_UP : 0))), V.mul(Z, HEAD_A[2])));
  return {
    M: new Float32Array([X[0], X[1], X[2], 0, Y[0], Y[1], Y[2], 0, Z[0], Z[1], Z[2], 0, T[0], T[1], T[2], 1]),
    // his face, moving (rink/faces.js rinkExpr), for gl/arena-heads.js's paint
    ex: o.expr || null,
    lv, face, blood, hs: helmet && face.style === QUIFF ? 0 : helmet && o.goalie && face.style === LONG ? TOUSLED : face.style,
  };
}

const _rgb = new Map();
export function rgb(hex) {
  let v = _rgb.get(hex);
  if (v) return v;
  const s = String(hex || '#808080');
  let r = 0.5, g = 0.5, b = 0.5, a = 1;
  const m = s.match(/^rgba?\(([^)]+)\)/);
  if (m) { const p = m[1].split(',').map(Number); r = p[0] / 255; g = p[1] / 255; b = p[2] / 255; a = p.length > 3 ? p[3] : 1; }
  else { const n = parseInt(s.slice(1, 7), 16); r = ((n >> 16) & 255) / 255; g = ((n >> 8) & 255) / 255; b = (n & 255) / 255; }
  v = [r, g, b, a]; _rgb.set(hex, v);
  return v;
}
export const mix = (c, k) => (k >= 0 ? [c[0] + (1 - c[0]) * k, c[1] + (1 - c[1]) * k, c[2] + (1 - c[2]) * k, c[3]] : [c[0] * (1 + k), c[1] * (1 + k), c[2] * (1 + k), c[3]]);

// ── a growable batch ─────────────────────────────────────────────────────────
export function createBatch(cap = 1 << 15) {
  return { data: new Float32Array(cap * STRIDE), n: 0, uv: null };
}
export const reset = (b) => { b.n = 0; b.uv = null; return b; };
// What's thinner than the line goes without it (gl/ink.js): every vertex in `b` from `from` on is
// marked in the slot that says textured, and only the ink pass reads below zero.
function noInk(b, from) { for (let i = from; i < b.n; i++) b.data[i * STRIDE + 12] = -1; }
function grow(b, more) {
  const need = (b.n + more) * STRIDE;
  if (need <= b.data.length) return;
  const d = new Float32Array(Math.max(need, b.data.length * 2));
  d.set(b.data.subarray(0, b.n * STRIDE)); b.data = d;
}
function vert(b, p, n, c, u = 0, v = 0, t = 0) {
  const o = b.n * STRIDE, d = b.data;
  d[o] = p[0]; d[o + 1] = p[1]; d[o + 2] = p[2];
  d[o + 3] = n[0]; d[o + 4] = n[1]; d[o + 5] = n[2];
  d[o + 6] = c[0]; d[o + 7] = c[1]; d[o + 8] = c[2]; d[o + 9] = c[3];
  d[o + 10] = u; d[o + 11] = v; d[o + 12] = t;
  b.n++;
}
const N0 = [0, 0, 0];

export function tri(b, p0, p1, p2, n0, n1, n2, c) { grow(b, 3); vert(b, p0, n0, c); vert(b, p1, n1, c); vert(b, p2, n2, c); }
// A flat quad, p0→p1→p2→p3 round its edge. `uv` is [u0, v0, u1, v1] across it for a textured
// batch; `n` null leaves it unlit.
export function quad(b, p0, p1, p2, p3, c, uv, n) {
  grow(b, 6);
  const nn = n === undefined ? V.norm(V.cross(V.sub(p1, p0), V.sub(p3, p0))) : n || N0;
  const t = uv ? 1 : 0, [u0, v0, u1, v1] = uv || [0, 0, 0, 0];
  vert(b, p0, nn, c, u0, v1, t); vert(b, p1, nn, c, u1, v1, t); vert(b, p2, nn, c, u1, v0, t);
  vert(b, p0, nn, c, u0, v1, t); vert(b, p2, nn, c, u1, v0, t); vert(b, p3, nn, c, u0, v0, t);
}

// An orthonormal pair perpendicular to `u`.
export function perp(u) {
  let p1 = V.cross(u, [0, 0, 1]);
  if (V.len(p1) < 0.2) p1 = V.cross(u, [1, 0, 0]);
  p1 = V.norm(p1);
  return [p1, V.cross(u, p1)];
}

// Unit circles and spheres, tabulated once per resolution: the builders run every frame for
// every man, so nothing in their inner loops calls sin/cos or allocates an array.
const _circ = new Map(), _sph = new Map();
function circ(seg) {
  let t = _circ.get(seg);
  if (!t) { t = new Float32Array((seg + 1) * 2); for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; t[i * 2] = Math.cos(a); t[i * 2 + 1] = Math.sin(a); } _circ.set(seg, t); }
  return t;
}
function sph(seg, rings) {
  const k = seg * 64 + rings;
  let t = _sph.get(k);
  if (!t) {
    t = new Float32Array((seg + 1) * (rings + 1) * 3);
    for (let j = 0; j <= rings; j++) for (let i = 0; i <= seg; i++) {
      const th = (j / rings) * Math.PI, ph = (i / seg) * Math.PI * 2, o = (j * (seg + 1) + i) * 3;
      t[o] = Math.sin(th) * Math.cos(ph); t[o + 1] = Math.sin(th) * Math.sin(ph); t[o + 2] = Math.cos(th);
    }
    _sph.set(k, t);
  }
  return t;
}
// One vertex from scalars, for the inner loops.
function vs(b, px, py, pz, nx, ny, nz, c, u = 0, v = 0, t = 0) {
  const o = b.n * STRIDE, d = b.data;
  d[o] = px; d[o + 1] = py; d[o + 2] = pz; d[o + 3] = nx; d[o + 4] = ny; d[o + 5] = nz;
  d[o + 6] = c[0]; d[o + 7] = c[1]; d[o + 8] = c[2]; d[o + 9] = c[3];
  d[o + 10] = u; d[o + 11] = v; d[o + 12] = t;
  b.n++;
}

// A tapered tube from A to B, smooth-shaded, open at the ends (joints are covered by the
// neighbouring part or a ball). `seg` sides.
export function tube(b, A, B, ra, rb, c, seg = 8) {
  const ux0 = B[0] - A[0], uy0 = B[1] - A[1], uz0 = B[2] - A[2], L = Math.hypot(ux0, uy0, uz0);
  if (!(L > 1e-4)) return;
  const ux = ux0 / L, uy = uy0 / L, uz = uz0 / L;
  // p1 = u × z (or u × x when u is near vertical), p2 = u × p1
  let ax = uy, ay = -ux, az = 0;
  if (ax * ax + ay * ay < 0.04) { ax = 0; ay = uz; az = -uy; }
  const al = Math.hypot(ax, ay, az); ax /= al; ay /= al; az /= al;
  const bx = uy * az - uz * ay, by = uz * ax - ux * az, bz = ux * ay - uy * ax;
  const sl = (ra - rb) / L, T = circ(seg);
  grow(b, seg * 6);
  for (let i = 0; i < seg; i++) {
    const c0 = T[i * 2], s0 = T[i * 2 + 1], c1 = T[i * 2 + 2], s1 = T[i * 2 + 3];
    const r0x = ax * c0 + bx * s0, r0y = ay * c0 + by * s0, r0z = az * c0 + bz * s0;
    const r1x = ax * c1 + bx * s1, r1y = ay * c1 + by * s1, r1z = az * c1 + bz * s1;
    let n0x = r0x + ux * sl, n0y = r0y + uy * sl, n0z = r0z + uz * sl; const l0 = Math.hypot(n0x, n0y, n0z); n0x /= l0; n0y /= l0; n0z /= l0;
    let n1x = r1x + ux * sl, n1y = r1y + uy * sl, n1z = r1z + uz * sl; const l1 = Math.hypot(n1x, n1y, n1z); n1x /= l1; n1y /= l1; n1z /= l1;
    const a0x = A[0] + r0x * ra, a0y = A[1] + r0y * ra, a0z = A[2] + r0z * ra, a1x = A[0] + r1x * ra, a1y = A[1] + r1y * ra, a1z = A[2] + r1z * ra;
    const b0x = B[0] + r0x * rb, b0y = B[1] + r0y * rb, b0z = B[2] + r0z * rb, b1x = B[0] + r1x * rb, b1y = B[1] + r1y * rb, b1z = B[2] + r1z * rb;
    vs(b, a0x, a0y, a0z, n0x, n0y, n0z, c); vs(b, b0x, b0y, b0z, n0x, n0y, n0z, c); vs(b, b1x, b1y, b1z, n1x, n1y, n1z, c);
    vs(b, a0x, a0y, a0z, n0x, n0y, n0z, c); vs(b, b1x, b1y, b1z, n1x, n1y, n1z, c); vs(b, a1x, a1y, a1z, n1x, n1y, n1z, c);
  }
}
// A band of colour round a tube at fraction t, `w` feet wide.
export function band(b, A, B, ra, rb, t, w, c, seg = 8) {
  const L = V.len(V.sub(B, A)) || 1, h = w / L / 2;
  const t0 = clamp(t - h, 0, 1), t1 = clamp(t + h, 0, 1);
  tube(b, V.lerp(A, B, t0), V.lerp(A, B, t1), lerp(ra, rb, t0) * 1.04, lerp(ra, rb, t1) * 1.04, c, seg);
}
// The grid of a closed surface is worked out once per vertex into scratch, then emitted as
// triangles by copying: each grid point is shared by six triangles.
let _g = new Float32Array(6 * 256);
function gridBuf(n) { if (_g.length < n * 6) _g = new Float32Array(n * 6 * 2); return _g; }
function emitGrid(b, g, S, rows, c, uv, vrow, skip = null) {
  const d = b.data;
  const put = (k, ri, ci) => {
    const o = b.n * STRIDE, q = k * 6;
    d[o] = g[q]; d[o + 1] = g[q + 1]; d[o + 2] = g[q + 2]; d[o + 3] = g[q + 3]; d[o + 4] = g[q + 4]; d[o + 5] = g[q + 5];
    d[o + 6] = c[0]; d[o + 7] = c[1]; d[o + 8] = c[2]; d[o + 9] = c[3];
    if (uv) { d[o + 10] = uv[0] + (uv[2] - uv[0]) * (ci / (S - 1)); d[o + 11] = uv[3] - (uv[3] - uv[1]) * (vrow ? vrow[ri] : ri / rows); d[o + 12] = 1; }
    else { d[o + 10] = 0; d[o + 11] = 0; d[o + 12] = 0; }
    b.n++;
  };
  for (let j = 0; j < rows; j++) for (let i = 0; i < S - 1; i++) {
    const k00 = j * S + i, k10 = k00 + 1, k01 = k00 + S, k11 = k01 + 1;
    if (skip && skip(k00, k11)) continue;
    put(k00, j, i); put(k01, j + 1, i); put(k11, j + 1, i + 1);
    put(k00, j, i); put(k11, j + 1, i + 1); put(k10, j, i + 1);
  }
}

// An ellipsoid in the frame (ax, ay, az) with radii r.
export function ellipsoid(b, C, ax, ay, az, r, c, seg = 10, rings = 7) {
  grow(b, seg * rings * 6);
  const T = sph(seg, rings), S = seg + 1, N = S * (rings + 1), g = gridBuf(N);
  const r0 = r[0], r1 = r[1], r2 = r[2];
  const xa = ax[0] * r0, xb = ax[1] * r0, xc = ax[2] * r0, ya = ay[0] * r1, yb = ay[1] * r1, yc = ay[2] * r1, za = az[0] * r2, zb = az[1] * r2, zc = az[2] * r2;
  const nxa = ax[0] / r0, nxb = ax[1] / r0, nxc = ax[2] / r0, nya = ay[0] / r1, nyb = ay[1] / r1, nyc = ay[2] / r1, nza = az[0] / r2, nzb = az[1] / r2, nzc = az[2] / r2;
  for (let k = 0; k < N; k++) {
    const x = T[k * 3], y = T[k * 3 + 1], z = T[k * 3 + 2], q = k * 6;
    g[q] = C[0] + xa * x + ya * y + za * z; g[q + 1] = C[1] + xb * x + yb * y + zb * z; g[q + 2] = C[2] + xc * x + yc * y + zc * z;
    const nx = nxa * x + nya * y + nza * z, ny = nxb * x + nyb * y + nzb * z, nz = nxc * x + nyc * y + nzc * z, l = Math.hypot(nx, ny, nz) || 1;
    g[q + 3] = nx / l; g[q + 4] = ny / l; g[q + 5] = nz / l;
  }
  emitGrid(b, g, S, rings, c, null);
}
export const sphere = (b, C, r, c, seg = 10, rings = 7) => ellipsoid(b, C, [1, 0, 0], [0, 1, 0], [0, 0, 1], [r, r, r], c, seg, rings);

// A helmet shell: the ellipsoid in the head's frame (forward, side, up) with the face open below
// the brow and the bottom open where the head comes in. `open` is how far forward the opening
// starts (0 is the sides, 1 straight ahead) and `brow` how high it reaches, both on the unit
// sphere. The generator's head goes inside it, so the face shows through the cage.
function helmetShell(b, C, ax, ay, az, r, c, seg = 14, rings = 9, open = 0.45, brow = 0.15) {
  grow(b, seg * rings * 6);
  const T = sph(seg, rings), S = seg + 1, N = S * (rings + 1), g = gridBuf(N);
  for (let k = 0; k < N; k++) {
    const x = T[k * 3], y = T[k * 3 + 1], z = T[k * 3 + 2], q = k * 6;
    const p = V.frame(C, ax, x * r[0], ay, y * r[1], az, z * r[2]);
    const n = V.norm(V.add(V.add(V.mul(ax, x / r[0]), V.mul(ay, y / r[1])), V.mul(az, z / r[2])));
    g[q] = p[0]; g[q + 1] = p[1]; g[q + 2] = p[2]; g[q + 3] = n[0]; g[q + 4] = n[1]; g[q + 5] = n[2];
  }
  emitGrid(b, g, S, rings, c, null, null, (k00, k11) => {
    const x = (T[k00 * 3] + T[k11 * 3]) / 2, z = (T[k00 * 3 + 2] + T[k11 * 3 + 2]) / 2;
    return z < -0.6 || (x > open && z < brow);
  });
}
// ── THE GOALIE'S MASK ─────────────────────────────────────────────────────────────────────────
// A keeper wears a mask, not a helmet: a shell moulded round his face and skull, open in a
// cat-eye over the eyes, nose and mouth with a cage across it, a cup under the chin and a
// backplate behind, painted with his club's art (gl/arena.js paints it into a cell of the
// masks' texture). It's moulded to the generator's head itself: the head's reach in every
// direction from MASK_O, out by the padding and smoothed, so it fits the way a moulded mask
// does. Everything is worked out once a level in the head's frame (forward, left, up, in feet
// from the head joint) and only placed each frame.
//
// ⚠ THE OPENING HAS CLEAN EDGES BECAUSE THE GRID IS BENT TO IT. Rows run from the crown down
// and columns round from the back; the columns across the face are spaced along the opening's
// top and bottom edges and the rows across it along its sides, so the opening is whole quads.
// A grid cut across would leave a stepped edge.
export const MASK_O = [0.03, 0, -0.04];
export const MASK_EL_MIN = -1.25;
const MP_AZ = 36, MP_EL = 19, TAU2 = Math.PI * 2, HALF_PI = Math.PI / 2;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// bind space to the head's frame, as headRecord places it
const toHead = (P, i) => [HEAD_AT[0] + HEAD_S * (P[i * 3 + 2] - HEAD_A[2]), HEAD_S * (P[i * 3] - HEAD_A[0]), HEAD_AT[1] + HEAD_S * (P[i * 3 + 1] - HEAD_A[1])];
// The padding: the shell stands further off the chin, which a cup sits well clear of.
const maskPad = (az, el) => 0.076 + 0.05 * sstep(-0.6, -1.0, el) * (1 - sstep(0.5, 1.0, Math.abs(az)));
let _mp = null;
// The head's reach from MASK_O (skull, ears and the three haircuts that can be under a mask),
// in bins of 10° each way, and the shell's radius over it.
function maskProfile() {
  if (_mp) return _mp;
  const reach = new Float32Array(MP_AZ * MP_EL).fill(-1);
  const take = (src, keep, sink = 0) => {
    for (let i = 0; i < src.P.length / 3; i++) {
      if (!keep(src, i)) continue;
      const p = toHead(src.P, i), f = p[0] - MASK_O[0], s = p[1] - MASK_O[1], u = p[2] - sink - MASK_O[2];
      const h = Math.hypot(f, s), az = Math.atan2(s, f), el = Math.atan2(u, h), d = Math.hypot(h, u);
      const ia = ((Math.floor((az + Math.PI) / TAU2 * MP_AZ) % MP_AZ) + MP_AZ) % MP_AZ;
      const k = clamp(Math.round((el + HALF_PI) / Math.PI * (MP_EL - 1)), 0, MP_EL - 1) * MP_AZ + ia;
      if (d > reach[k]) reach[k] = d;
    }
  };
  take(headMesh(0, 'comic'), (m, i) => m.F[i] !== HEAD_FEAT.neck);
  // and the sculpted heads a keeper can have, at their heaviest
  for (let h = 0; h < 3; h++) take(headMesh(0, weightedFace(SCULPT_HEADS[h], 0.7)), (m, i) => m.F[i] !== HEAD_FEAT.neck, FACE_UP * HEAD_S);
  // the cuts a mask goes over: a quiff is cropped and long hair tucked in (headRecord)
  for (let st = 0; st < 3; st++) take(hairMesh(st, 0), () => true);
  const at = (A, ia, ie) => A[clamp(ie, 0, MP_EL - 1) * MP_AZ + (((ia % MP_AZ) + MP_AZ) % MP_AZ)];
  // a bin no vertex fell in takes its neighbours' reach
  for (let pass = 0, empty = true; empty && pass < 40; pass++) {
    empty = false;
    const next = reach.slice();
    for (let ie = 0; ie < MP_EL; ie++) for (let ia = 0; ia < MP_AZ; ia++) {
      const k = ie * MP_AZ + ia;
      if (reach[k] >= 0) continue;
      let m = -1;
      for (let de = -1; de <= 1; de++) for (let da = -1; da <= 1; da++) m = Math.max(m, at(reach, ia + da, ie + de));
      next[k] = m; if (m < 0) empty = true;
    }
    reach.set(next);
  }
  const azOf = (ia) => -Math.PI + (ia + 0.5) * TAU2 / MP_AZ, elOf = (ie) => -HALF_PI + ie * Math.PI / (MP_EL - 1);
  let shell = new Float32Array(reach.length);
  for (let ie = 0; ie < MP_EL; ie++) for (let ia = 0; ia < MP_AZ; ia++) shell[ie * MP_AZ + ia] = reach[ie * MP_AZ + ia] + maskPad(azOf(ia), elOf(ie));
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(shell.length);
    for (let ie = 0; ie < MP_EL; ie++) for (let ia = 0; ia < MP_AZ; ia++) {
      let s = 0;
      for (let de = -1; de <= 1; de++) for (let da = -1; da <= 1; da++) s += at(shell, ia + da, ie + de);
      next[ie * MP_AZ + ia] = s / 9;
    }
    shell = next;
  }
  // smoothing mustn't pull it into the head anywhere
  for (let k = 0; k < shell.length; k++) shell[k] = Math.max(shell[k], reach[k] + 0.04);
  _mp = { reach, shell };
  return _mp;
}
// The shell's radius from MASK_O in a direction (azimuth from forward toward his left, elevation).
function maskRadius(az, el) {
  const { shell } = maskProfile();
  const fa = (az + Math.PI) / TAU2 * MP_AZ - 0.5, fe = clamp((el + HALF_PI) / Math.PI * (MP_EL - 1), 0, MP_EL - 1);
  const a0 = Math.floor(fa), e0 = Math.min(MP_EL - 2, Math.floor(fe)), ta = fa - a0, te = fe - e0;
  const g = (ia, ie) => shell[ie * MP_AZ + (((ia % MP_AZ) + MP_AZ) % MP_AZ)];
  return lerp(lerp(g(a0, e0), g(a0 + 1, e0), ta), lerp(g(a0, e0 + 1), g(a0 + 1, e0 + 1), ta), te);
}
const maskPoint = (az, el) => {
  const r = maskRadius(az, el), ce = Math.cos(el);
  return [MASK_O[0] + r * ce * Math.cos(az), MASK_O[1] + r * ce * Math.sin(az), MASK_O[2] + r * Math.sin(el)];
};
// The opening, drawn on the face (side, up) and turned into directions from MASK_O: its top
// edge rises over each eye and dips at the bridge of the nose (the cat-eye), its bottom edge
// runs under the lower lip, and its sides follow the cheekbones down.
const maskDepth = (side) => 0.42 - 1.2 * side * side;
const maskTop = (sp) => [sp * 0.235, 0.06 + 0.04 * Math.sin(Math.PI * Math.abs(sp)) - 0.03 * Math.abs(sp) ** 3];
const maskBot = (sp) => [sp * 0.12, -0.35];
function faceDir(side, up) {
  const f = maskDepth(side) - MASK_O[0], s = side - MASK_O[1], u = up - MASK_O[2];
  return [Math.atan2(s, f), Math.atan2(u, Math.hypot(f, s))];
}
// how low the shell comes: under the chin at the front, the jaw at the sides, the nape behind
const maskEdge = (az) => -1.2 + 0.7 * (Math.abs(az) / Math.PI) ** 1.3;
// The mask's outline as directions [az, el], for whoever paints it (scripts/content/
// build-cphl-clubs.mjs authors each club's art in maskUV's flattening): the opening once
// round (its top edge from his right to his left, down his left side, back along the bottom,
// up his right side) and the shell's bottom edge from behind his right ear round to behind
// his left.
export function maskOutline(n = 16) {
  const at = (sp, t) => { const p = maskTop(sp), q = maskBot(sp); return faceDir(lerp(p[0], q[0], t), lerp(p[1], q[1], t)); };
  const opening = [];
  for (let i = 0; i <= n; i++) opening.push(at(-1 + (2 * i) / n, 0));
  for (let i = 1; i <= n; i++) opening.push(at(1, i / n));
  for (let i = n - 1; i >= 0; i--) opening.push(at(-1 + (2 * i) / n, 1));
  for (let i = n - 1; i > 0; i--) opening.push(at(-1, i / n));
  const edge = [];
  for (let i = 0; i <= 4 * n; i++) { const az = -Math.PI + (TAU2 * i) / (4 * n); edge.push([az, maskEdge(az)]); }
  return { opening, edge };
}
// The texture's flattening: x once round from the back of his right side, through the face
// (half way) and his left side, to the back again; y from the crown down to MASK_EL_MIN.
export const maskUV = (az, el) => [(az + Math.PI) / TAU2, (HALF_PI - el) / (HALF_PI - MASK_EL_MIN)];
// Two levels: columns round (NA), the opening's half-width in columns (io), and its top and
// bottom rows (jT, jB) of NE rows from the crown to the edge.
const MASK_LV = [{ NA: 20, io: 3, jT: 3, jB: 6, NE: 8 }, { NA: 40, io: 5, jT: 6, jB: 12, NE: 15 }];
function maskDir(L, i, j) {
  const c = i - L.NA / 2;
  const col = (sp) => {
    if (j <= L.jT) { const T = faceDir(...maskTop(sp)); return [T[0], lerp(HALF_PI, T[1], j / L.jT)]; }
    if (j <= L.jB) { const t = (j - L.jT) / (L.jB - L.jT), p = maskTop(sp), q = maskBot(sp); return faceDir(lerp(p[0], q[0], t), lerp(p[1], q[1], t)); }
    const B = faceDir(...maskBot(sp));
    return [B[0], lerp(B[1], maskEdge(B[0]), (j - L.jB) / (L.NE - L.jB))];
  };
  if (Math.abs(c) <= L.io) return col(c / L.io);
  // round the sides and the back: spread from the opening's edge column to the seam behind
  const sg = Math.sign(c), w = (Math.abs(c) - L.io) / (L.NA / 2 - L.io), E = col(sg);
  return [sg * (Math.abs(E[0]) + w * (Math.PI - Math.abs(E[0]))), lerp(E[1], lerp(HALF_PI, maskEdge(Math.PI), j / L.NE), w)];
}
const _mt = [];
// The template for a level: the shell's grid (positions, normals and texture coordinates, a
// column more than NA so the seam behind can take u = 0 and u = 1), which quads are the
// opening, the rim round the opening, the cage's bars and the throat guard's top edge.
export function maskTemplate(lv = 1) {
  if (_mt[lv]) return _mt[lv];
  const L = MASK_LV[lv], S = L.NA + 1, Rn = L.NE + 1, N = S * Rn;
  const pos = new Float32Array(N * 3), nrm = new Float32Array(N * 3), uv = new Float32Array(N * 2);
  const dirs = [];
  for (let j = 0; j < Rn; j++) for (let i = 0; i < S; i++) {
    const [az, el] = maskDir(L, i, j), k = j * S + i, p = maskPoint(az, el), t = maskUV(az, el);
    pos.set(p, k * 3); uv.set(t, k * 2); dirs.push([az, el]);
  }
  const P = (i, j) => { const k = (clamp(j, 0, L.NE) * S + i) * 3; return [pos[k], pos[k + 1], pos[k + 2]]; };
  for (let j = 0; j < Rn; j++) for (let i = 0; i < S; i++) {
    const k = j * S + i;
    if (j === 0) { nrm.set([0, 0, 1], k * 3); continue; }
    const il = i === 0 ? L.NA - 1 : i - 1, ir = i === L.NA ? 1 : i + 1;
    const di = V.sub(P(ir, j), P(il, j)), dj = V.sub(P(i, j + 1), P(i, j - 1));
    let n = V.norm(V.cross(di, dj));
    if (!Number.isFinite(n[0]) || V.len(n) < 0.5) n = V.norm(V.sub(P(i, j), MASK_O));
    if (V.dot(n, V.sub(P(i, j), MASK_O)) < 0) n = V.mul(n, -1);
    nrm.set(n, k * 3);
  }
  const c0 = L.NA / 2 - L.io, c1 = L.NA / 2 + L.io;
  const open = (i, j) => i >= c0 && i < c1 && j >= L.jT && j < L.jB;
  // the rim, once round the opening along the grid's own edge
  const rim = [];
  for (let i = c0; i <= c1; i++) rim.push(P(i, L.jT));
  for (let j = L.jT + 1; j <= L.jB; j++) rim.push(P(c1, j));
  for (let i = c1 - 1; i >= c0; i--) rim.push(P(i, L.jB));
  for (let j = L.jB - 1; j > L.jT; j--) rim.push(P(c0, j));
  // The cage spans the opening (a Coons patch on its four edges) and bulges forward over the
  // nose. Bars: one up the middle between the eyes, and below the eyes a grid; the eyes have
  // the cat-eye's open frames.
  const edgeAt = (sp, t) => { const p = maskTop(sp), q = maskBot(sp); return maskPoint(...faceDir(lerp(p[0], q[0], t), lerp(p[1], q[1], t))); };
  const T0 = edgeAt(-1, 0), T1 = edgeAt(1, 0), B0 = edgeAt(-1, 1), B1 = edgeAt(1, 1);
  const cage = (sp, t) => {
    const u = (sp + 1) / 2, top = edgeAt(sp, 0), bot = edgeAt(sp, 1), lft = edgeAt(-1, t), rgt = edgeAt(1, t);
    const p = [0, 1, 2].map((k) => (1 - t) * top[k] + t * bot[k] + (1 - u) * lft[k] + u * rgt[k]
      - ((1 - u) * (1 - t) * T0[k] + u * (1 - t) * T1[k] + (1 - u) * t * B0[k] + u * t * B1[k]));
    p[0] += 0.11 * (1 - sp * sp) ** 0.6 * Math.sin(Math.PI * t) ** 0.7;
    return p;
  };
  const line = (f, a, b, n) => Array.from({ length: n + 1 }, (_, k) => f(lerp(a, b, k / n)));
  const EYE_T = 0.38, bars = [line((t) => cage(0, t), 0, 1, lv ? 8 : 4)];
  for (const sp of lv ? [-0.7, -0.36, 0.36, 0.7] : [-0.5, 0.5]) bars.push(line((t) => cage(sp, t), EYE_T, 1, lv ? 5 : 2));
  for (const t of lv ? [EYE_T, 0.62, 0.84] : [EYE_T, 0.7]) bars.push(line((sp) => cage(sp, t), -1, 1, lv ? 10 : 4));
  // the throat guard hangs off the front of the chin cup
  const dangler = [];
  for (let i = c0 + 1; i <= c1 - 1; i++) dangler.push(P(i, L.NE));
  _mt[lv] = { L, S, rows: L.NE, pos, nrm, uv, dirs, open, rim, bars, dangler };
  return _mt[lv];
}
// The mask, placed on a keeper's head: the shell (painted, into `o.maskBatch` or `bt`, when the
// renderer gave him a cell of its mask texture, else plain into `b`), the rim and the cage into
// `b`. The throat guard is see-through, so it's left for buildVisor on `o._dangler`.
export function buildMask(b, bt, Hc, Fh, Sd, Uh, o, det) {
  const T = maskTemplate(det ? 1 : 0), slot = o.maskSlot, tb = slot ? o.maskBatch || bt : b;
  const col = slot ? [1, 1, 1, 1] : rgb(maskColours(o.kit).base), tw = slot ? 1 : 0;
  const [su0, sv0, su1, sv1] = slot || [0, 0, 0, 0];
  const S = T.S, pos = T.pos, nrm = T.nrm, uv = T.uv;
  const put = (k) => {
    const f = pos[k * 3], s = pos[k * 3 + 1], u = pos[k * 3 + 2], nf = nrm[k * 3], ns = nrm[k * 3 + 1], nu = nrm[k * 3 + 2];
    vs(tb, Hc[0] + Fh[0] * f + Sd[0] * s + Uh[0] * u, Hc[1] + Fh[1] * f + Sd[1] * s + Uh[1] * u, Hc[2] + Fh[2] * f + Sd[2] * s + Uh[2] * u,
      Fh[0] * nf + Sd[0] * ns + Uh[0] * nu, Fh[1] * nf + Sd[1] * ns + Uh[1] * nu, Fh[2] * nf + Sd[2] * ns + Uh[2] * nu,
      col, su0 + uv[k * 2] * (su1 - su0), sv0 + uv[k * 2 + 1] * (sv1 - sv0), tw);
  };
  grow(tb, (S - 1) * T.rows * 6);
  for (let j = 0; j < T.rows; j++) for (let i = 0; i < S - 1; i++) {
    if (T.open(i, j)) continue;
    const k00 = j * S + i, k10 = k00 + 1, k01 = k00 + S, k11 = k01 + 1;
    put(k00); put(k01); put(k11); put(k00); put(k11); put(k10);
  }
  const at = (p) => [Hc[0] + Fh[0] * p[0] + Sd[0] * p[1] + Uh[0] * p[2], Hc[1] + Fh[1] * p[0] + Sd[1] * p[1] + Uh[1] * p[2], Hc[2] + Fh[2] * p[0] + Sd[2] * p[1] + Uh[2] * p[2]];
  // (each piece runs a radius past its ends, so the joints close)
  const piece = (A, B, r, c, n) => { const d = V.sub(B, A), L = V.len(d) || 1, e = V.mul(d, r / L); tube(b, V.sub(A, e), V.add(B, e), r, r, c, n); };
  const rim = T.rim.map(at);
  for (let k = 0; k < rim.length; k++) piece(rim[k], rim[(k + 1) % rim.length], 0.024, MASK_RIM, det ? 5 : 3);
  for (const bar of T.bars) { const pts = bar.map(at); for (let k = 0; k + 1 < pts.length; k++) piece(pts[k], pts[k + 1], 0.016, CAGE_GK, det ? 4 : 3); }
  o._dangler = det ? { top: T.dangler.map(at), Fh, Uh } : null;
}

// An oriented box: centre, three unit axes, three half-sizes.
function boxAxes(b, C, ax, ay, az, hx, hy, hz, c) {
  const P = (x, y, z) => V.frame(C, ax, x * hx, ay, y * hy, az, z * hz);
  const f = (n, a, bb, cc, d) => quad(b, a, bb, cc, d, c, null, n);
  f(az, P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1));
  f(V.mul(az, -1), P(-1, 1, -1), P(1, 1, -1), P(1, -1, -1), P(-1, -1, -1));
  f(ax, P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1));
  f(V.mul(ax, -1), P(-1, 1, -1), P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1));
  f(ay, P(1, 1, -1), P(-1, 1, -1), P(-1, 1, 1), P(1, 1, 1));
  f(V.mul(ay, -1), P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1));
}
// A box from A to B with a half-width and half-height across it.
export function box(b, A, B, hw, hh, c, up) {
  const ax = V.sub(B, A), L = V.len(ax) || 1e-4, u = V.mul(ax, 1 / L);
  let p1, p2;
  if (up) { p2 = V.norm(V.sub(up, V.mul(u, V.dot(up, u)))); p1 = V.cross(p2, u); } else [p1, p2] = perp(u);
  boxAxes(b, V.lerp(A, B, 0.5), u, p1, p2, L / 2, hw, hh, c);
}
// A flat disc facing `n`.
export function disc(b, C, n, r, c, seg = 14, thick = 0.08) {
  const [p1, p2] = perp(n);
  const top = V.add(C, V.mul(n, thick / 2)), bot = V.sub(C, V.mul(n, thick / 2));
  grow(b, seg * 12);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const r0 = V.add(V.mul(p1, Math.cos(a0)), V.mul(p2, Math.sin(a0))), r1 = V.add(V.mul(p1, Math.cos(a1)), V.mul(p2, Math.sin(a1)));
    vert(b, top, n, c); vert(b, V.add(top, V.mul(r0, r)), n, c); vert(b, V.add(top, V.mul(r1, r)), n, c);
    const nb = V.mul(n, -1);
    vert(b, bot, nb, c); vert(b, V.add(bot, V.mul(r1, r)), nb, c); vert(b, V.add(bot, V.mul(r0, r)), nb, c);
  }
  tube(b, bot, top, r, r, c, seg);
}

// ── the body ─────────────────────────────────────────────────────────────────
// Torso cross-sections: [fraction pelvis→neck, half-width, half-depth, forward offset]. A
// skater's is a hockey sweater over shoulder pads: boxy, its hem hanging loose over the top of
// the pants, broad and round across the pads, in to the collar. (figure.js keeps the old, slimmer
// table for the 2-D picture.) The collar is always the last ring.
const SK_RINGS = [[-0.22, 0.88, 0.57, 0.02], [-0.08, 0.83, 0.54, 0.03], [0.3, 0.72, 0.5, 0.05], [0.6, 0.78, 0.53, 0.05], [0.77, 0.9, 0.56, -0.02], [0.9, 0.95, 0.5, -0.03], [0.98, 0.74, 0.42, -0.02], [1.04, 0.42, 0.32, -0.02]];
const GK_RINGS = [[-0.14, 0.72, 0.52, 0.04], [0.3, 0.72, 0.56, 0.08], [0.64, 0.86, 0.62, 0.1], [0.78, 0.98, 0.62, -0.02], [0.9, 1.08, 0.56, 0.02], [1.04, 0.52, 0.4, 0]];
const BOOT = rgb('#16171b'), HOLDER = rgb('#e7eaed'), STEEL = rgb('#cfd6dd'), STICK = rgb('#24262d'), TAPE = rgb('#f1f0ea'), RAW = rgb('#7a0a10'), BONE = rgb('#e9e1cf');
const CAGE = rgb('#c6ccd2'), CAGE_GK = rgb('#1b1e23'), PAD = rgb('#eef0f2'), EYE = rgb('#1b1012'), LINER = rgb('#141518'), MASK_RIM = rgb('#202226');

// The torso as a loft of elliptical rings, UV-mapped so the batch's texture (the jersey
// atlas) puts the number on the back and the crest on the chest. `slot` is the atlas
// rectangle [u0, v0, u1, v1] for this man.
// `pw` above 2 squares the section toward a rounded box (a sweater over shoulder pads, close up).
function loft(b, rings, c, slot, seg = 16, pw = 2) {
  const last = rings.length - 1, S = seg + 1, g = gridBuf(S * rings.length), T = circ(seg);
  grow(b, last * seg * 6);
  const sq = pw !== 2, e = 2 / pw, ge = 2 * (pw - 1) / pw;
  for (let k = 0; k <= last; k++) {
    const r = rings[k], Sx = r.S, F = r.F, rs = r.rs, rf = r.rf;
    for (let i = 0; i < S; i++) {
      const c0 = T[i * 2], s0 = T[i * 2 + 1], q = (k * S + i) * 6;
      const ca = sq ? Math.sign(c0) * Math.abs(c0) ** e : c0, sa = sq ? Math.sign(s0) * Math.abs(s0) ** e : s0;
      // the section's normal: the superellipse's gradient (the ellipse's when pw is 2)
      const gc = sq ? Math.sign(c0) * Math.abs(c0) ** ge : c0, gs = sq ? Math.sign(s0) * Math.abs(s0) ** ge : s0;
      g[q] = r.c[0] + Sx[0] * ca * rs + F[0] * sa * rf; g[q + 1] = r.c[1] + Sx[1] * ca * rs + F[1] * sa * rf; g[q + 2] = r.c[2] + Sx[2] * ca * rs + F[2] * sa * rf;
      const nx = Sx[0] * gc / rs + F[0] * gs / rf, ny = Sx[1] * gc / rs + F[1] * gs / rf, nz = Sx[2] * gc / rs + F[2] * gs / rf, l = Math.hypot(nx, ny, nz) || 1;
      g[q + 3] = nx / l; g[q + 4] = ny / l; g[q + 5] = nz / l;
    }
  }
  // v follows each ring's height up the torso, so the number keeps its shape on the jersey
  const f0 = rings[0].f ?? 0, f1 = rings[last].f ?? last, vrow = rings.map((r, k) => ((r.f ?? k) - f0) / ((f1 - f0) || 1));
  emitGrid(b, g, S, last, c, slot || null, vrow);
}

// A LIMB AS ONE SURFACE. Rings swept down the joints it runs through (hip, knee and ankle, or
// shoulder, elbow and wrist), so a knee bends one surface instead of two tubes meeting in a seam,
// and the pads under the kit (the pants' hip and thigh, the shin guard's knee cup, the elbow) are
// the profile's shape rather than a ball stuck on. A station is [u, half-width, half-depth,
// forward offset]: u runs 0 to 1 down the first bone and 1 to 2 down the second, and past either
// end it carries on straight. The width lies along `side` squared to the limb, the depth on
// `fwd`'s side of it; `k` swells it (a band of colour is the same limb a little proud of it).
function limbRings(P, side, fwd, prof, k = 1) {
  const at = (u) => { const i = clamp(Math.floor(u), 0, P.length - 2); return V.lerp(P[i], P[i + 1], u - i); };
  const out = [];
  for (const [u, rs, rf, off] of prof) {
    const T = V.norm(V.sub(at(u + 0.06), at(u - 0.06)));
    let S = V.sub(side, V.mul(T, V.dot(side, T)));
    S = V.len(S) < 0.15 ? perp(T)[0] : V.norm(S);
    let Fr = V.cross(S, T);
    if (V.dot(Fr, fwd) < 0) { S = V.mul(S, -1); Fr = V.mul(Fr, -1); }
    out.push({ c: V.add(at(u), V.mul(Fr, off)), S, F: Fr, rs: rs * k, rf: rf * k });
  }
  return out;
}
// a profile read between its stations, and the stretch of it from u0 to u1
function profAt(prof, u) {
  let i = 0;
  while (i < prof.length - 2 && prof[i + 1][0] < u) i++;
  const a = prof[i], b = prof[i + 1], f = clamp((u - a[0]) / ((b[0] - a[0]) || 1), 0, 1);
  return [u, lerp(a[1], b[1], f), lerp(a[2], b[2], f), lerp(a[3], b[3], f)];
}
const profSpan = (prof, u0, u1) => [profAt(prof, u0), profAt(prof, (u0 + u1) / 2), profAt(prof, u1)];
// A profile with two stations between each pair it has, on a Catmull-Rom curve through them, so a
// close-up limb or sweater turns smoothly instead of in straight runs from station to station.
function refine(prof) {
  const out = [], n = prof.length, at = (i) => prof[Math.max(0, Math.min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    out.push(p1);
    for (const t of [1 / 3, 2 / 3]) {
      const t2 = t * t, t3 = t2 * t;
      out.push(p1.map((_, k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  out.push(prof[n - 1]);
  return out;
}
// Hockey pants: wide over the hip pads and the thigh, to a hem just above the knee.
const PANTS = [[-0.06, 0.48, 0.47, 0.02], [0.12, 0.53, 0.52, 0.03], [0.45, 0.53, 0.52, 0.04], [0.72, 0.51, 0.5, 0.04], [0.88, 0.5, 0.48, 0.04]];
// The sock over the shin guard: up under the hem, out over the knee cup, down into the boot.
const SOCK = [[0.8, 0.42, 0.42, 0.02], [0.96, 0.35, 0.39, 0.08], [1.06, 0.33, 0.37, 0.07], [1.25, 0.31, 0.33, 0.04], [1.55, 0.29, 0.3, 0.02], [1.82, 0.27, 0.28, 0.01], [1.97, 0.25, 0.26, 0]];
// An official's, a medic's or the ice crew's trousers, hip to skate.
const TROUSERS = [[-0.06, 0.46, 0.44, 0.02], [0.15, 0.5, 0.47, 0.03], [0.6, 0.45, 0.42, 0.03], [1.0, 0.36, 0.36, 0.03], [1.5, 0.3, 0.31, 0.02], [1.95, 0.27, 0.27, 0]];
// A sleeve over the shoulder and elbow pads, loose at the cuff over the glove.
// The elbow pad shows through it as a cap round the point of the elbow, behind the joint.
const SLEEVE = [[-0.05, 0.33, 0.32, 0], [0.35, 0.3, 0.29, 0], [0.85, 0.28, 0.28, -0.01], [1.0, 0.31, 0.31, -0.035], [1.15, 0.29, 0.28, -0.015], [1.3, 0.27, 0.26, 0], [1.8, 0.26, 0.25, 0], [2.0, 0.29, 0.28, 0]];

// The frame of a glove closed round the stick, or null when the hand isn't on it: p1 runs
// along the knuckles (the shaft, squared to the forearm), p2 out of the back of the hand.
function gripFrame(J, H, dir) {
  if (!J[18] || !J[19]) return null;
  const s = V.norm(V.sub(J[19], J[18])), w = V.sub(H, J[18]), off = V.sub(w, V.mul(s, V.dot(w, s)));
  if (V.len(off) > 0.25) return null;
  let p1 = V.sub(s, V.mul(dir, V.dot(s, dir)));
  if (V.len(p1) < 0.15) return null;
  p1 = V.norm(p1);
  let p2 = V.cross(dir, p1);
  if (V.dot(p2, V.sub(H, J[1])) < 0) { p2 = V.mul(p2, -1); p1 = V.mul(p1, -1); }
  return [p1, p2];
}

// The comic look's hatching on a man (gl/arena.js LIT_FS): every untextured vertex of his in `b`
// from `from` on gets its place in his own frame in its uv, in feet from his hips: across him
// (shoulder to shoulder) and up him. His body is rebuilt every frame in the rink's own space, so
// without this the strokes would hold still in the rink while he skated through them. A limb that
// swings moves through them a little; his skating and his turning don't. Nothing else reads an
// untextured vertex's uv.
export function hatchBody(b, from, J) {
  if (!J[0] || !J[2] || !J[4] || !J[7]) return;
  const U = V.norm(V.sub(J[2], J[0])), s = V.sub(J[4], J[7]), S = V.norm(V.sub(s, V.mul(U, V.dot(s, U))));
  const d = b.data, h = J[0];
  for (let i = from; i < b.n; i++) {
    const o = i * STRIDE;
    if (d[o + 12] > 0.5) continue;
    const x = d[o] - h[0], y = d[o + 1] - h[1], z = d[o + 2] - h[2];
    d[o + 10] = x * S[0] + y * S[1] + z * S[2];
    d[o + 11] = x * U[0] + y * U[1] + z * U[2];
  }
}

// One skater, goalie, official or medic. `b` takes everything but the jersey; `bt` (the
// textured batch) takes the torso. `o` is the same options object figure.js reads, plus
// `slot` (the atlas rectangle) and `detail` (0 far, 1 near) for the small things.
export function buildBody(b, bt, J, o) {
  for (let i = 0; i < 18; i++) if (!J[i] || !Number.isFinite(J[i][0])) return;
  // detail 0 far, 1 near, 2 close up (a fight, the winner's head and shoulders): 2 has everything
  // 1 has, with more sides and rings, profiles refined between their stations and a squarer sweater
  const K = o.kit, gk = !!o.goalie, missing = o.missing || {}, det = o.detail ?? 1, hi = det > 1;
  const seg = hi ? 16 : det ? 10 : 6, fine = (prof) => (hi ? refine(prof) : prof);
  const jersey = rgb(K.jersey), trim = rgb(K.trim), pants = rgb(K.pants), sock = rgb(K.sock), glove = rgb(K.glove), helmet = rgb(gk ? maskColours(K).base : K.helmet), skin = rgb(o.skin || '#e0b08c');
  const U = V.norm(V.sub(J[2], J[0]));
  const ortho = (v) => V.norm(V.sub(v, V.mul(U, V.dot(v, U))));
  const Ss = ortho(V.sub(J[4], J[7])), Sh = ortho(V.sub(J[10], J[13]));
  const F = V.cross(Ss, U);
  const tl = V.len(V.sub(J[2], J[0]));
  const stump = (C, n, r) => { disc(b, C, n, r, RAW, 10, 0.06); if (det) disc(b, V.add(C, V.mul(n, 0.035)), n, r * 0.35, BONE, 8, 0.02); };
  const lseg = hi ? 18 : det ? 10 : 6, plain = K === OFFICIAL_KIT || K === MEDIC_KIT || K === CREW_KIT;
  // `o.figure`: his body, arms, legs and head are the close-up figure (gl/arena-figures.js), so only the gear round
  // it is built here: the skates, the gloves, the helmet with its cage or visor, and the stick. A skater only.
  const fig = !!o.figure && !gk;
  // `o.figure` 'kit': the figure wears its own skates, gloves and helmet shell too (figure-kits.js), so only the cage or
  // visor and the stick are built here
  const kitFig = fig && o.figure === 'kit';

  // legs
  for (const [hip, kn, an, toe, side] of [[10, 11, 12, 16, 1], [13, 14, 15, 17, -1]]) {
    const A = J[an], T = J[toe];
    if (missing[side > 0 ? 'legL' : 'legR'] && !gk) {
      const thighEnd = V.lerp(J[hip], J[kn], 0.9);
      tube(b, J[hip], thighEnd, 0.5, 0.44, pants, seg); tube(b, thighEnd, J[kn], 0.3, 0.28, sock, seg);
      stump(J[kn], V.norm(V.sub(J[kn], J[hip])), 0.24);
      continue;
    }
    if (kitFig) continue;
    // the skate in the foot's own frame (rink/util.js): lifted with the foot, rolled onto its
    // edge with the shin. Standing, these are the old fixed heights.
    const fr = footFrame(A, T, J[kn]), at = fr.at;
    const heel = at(-0.24, 0, -0.25), toeC = at(0.76, 0, -0.36);
    tube(b, heel, toeC, 0.16, 0.12, BOOT, seg);
    tube(b, at(0, 0, 0.05), at(0.12, 0, -0.21), 0.19, 0.16, BOOT, seg);
    const steel0 = b.n;
    box(b, at(-0.24, 0, -0.45), at(0.76, 0, -0.46), 0.035, 0.07, HOLDER, fr.Z);
    box(b, at(-0.32, 0, -0.525), at(0.9, 0, -0.525), 0.012, 0.025, STEEL, fr.Z);
    noInk(b, steel0);
    if (det) {
      // the tongue up the front of the boot, and the tendon guard at the back
      box(b, at(0.14, 0, -0.31), at(0.2, 0, -0.03), 0.1, 0.03, mix(BOOT, 0.25), fr.X);
      box(b, at(-0.28, 0, -0.23), at(-0.31, 0, 0.07), 0.06, 0.025, mix(BOOT, 0.15), fr.X);
    }
    if (fig) continue;
    if (gk) {
      // THE PADS ARE BOARDS, NOT TUBES: flat-faced, about eleven inches wide, from the skate to
      // above the knee, with the knee stack on top and the club's colour in bars across the face.
      const top = V.add(J[kn], [0, 0, 0.42]), bot = V.add(A, [0, 0, -0.22]);
      const ay = V.norm(V.sub(top, bot)), hl = V.len(V.sub(top, bot)) / 2;
      let ax = V.sub(Sh, V.mul(ay, V.dot(Sh, ay)));
      ax = V.len(ax) < 0.15 ? perp(ay)[0] : V.norm(ax);
      let az = V.cross(ax, ay);
      if (V.dot(az, F) < 0) az = V.mul(az, -1);
      const C = V.add(V.lerp(top, bot, 0.5), V.mul(az, 0.1));
      boxAxes(b, C, ax, ay, az, 0.47, hl, 0.24, PAD);
      boxAxes(b, V.add(V.add(C, V.mul(ay, hl - 0.28)), V.mul(az, 0.2)), ax, ay, az, 0.38, 0.2, 0.12, mix(PAD, -0.05));
      for (const [f, w, col] of [[0.16, 0.13, jersey], [0.3, 0.08, jersey], [0.62, 0.05, trim]]) boxAxes(b, V.add(V.add(C, V.mul(ay, hl - 2 * hl * f)), V.mul(az, 0.245)), ax, ay, az, 0.475, w, 0.012, col);
      tube(b, J[hip], J[kn], 0.48, 0.44, rgb('#e3e6e9'), seg);
    } else if (plain) {
      loft(b, limbRings([J[hip], J[kn], A], Sh, F, fine(TROUSERS)), pants, null, lseg);
    } else {
      const P = [J[hip], J[kn], A], shin = V.len(V.sub(A, J[kn])) || 1;
      loft(b, limbRings(P, Sh, F, fine(SOCK)), sock, null, lseg);
      const stripe = (at, w, col) => loft(b, limbRings(P, Sh, F, profSpan(SOCK, 1 + at - w / shin / 2, 1 + at + w / shin / 2), 1.035), col, null, lseg);
      if (K.socks) for (const sb of K.socks) stripe(sb.at, sb.w, rgb(sb.col));
      else { stripe(0.3, 0.11, trim); stripe(0.45, 0.11, trim); }
      loft(b, limbRings(P, Sh, F, fine(PANTS)), pants, null, lseg);
      // the hem, dark where it rolls, and the stripe down the outside of the thigh
      loft(b, limbRings(P, Sh, F, profSpan(PANTS, 0.82, 0.88), 1.03), mix(pants, -0.45), null, lseg);
      if (det) {
        const out = V.mul(ortho(V.sub(J[hip], V.lerp(J[10], J[13], 0.5))), 0.55), thighEnd = V.lerp(J[hip], J[kn], 0.84);
        box(b, V.add(V.lerp(J[hip], J[kn], 0.1), out), V.add(thighEnd, V.mul(out, 0.94)), 0.06, 0.02, trim, out);
      }
    }
  }
  if (!fig) tube(b, J[10], J[13], gk ? 0.6 : plain ? 0.5 : 0.56, gk ? 0.6 : plain ? 0.5 : 0.56, pants, seg);
  if (!gk && !fig) tube(b, V.add(V.lerp(J[10], J[13], 0.5), V.add(V.mul(F, -0.2), [0, 0, 0.02])), V.add(V.lerp(J[10], J[13], 0.5), V.add(V.mul(F, -0.17), [0, 0, -0.38])), plain ? 0.33 : 0.4, plain ? 0.3 : 0.36, pants, seg);

  // torso
  const ju = o.jerseyUp || 0;
  const rings = fine(gk ? GK_RINGS : SK_RINGS).map(([f, rs, rf, off]) => {
    const S = V.norm(V.lerp(Sh, Ss, clamp(f, 0, 1))), Fr = V.cross(S, U);
    return { c: V.add(V.add(J[0], V.mul(U, f * tl)), V.mul(Fr, off)), S, F: Fr, rs, rf, f };
  });
  if (ju > 0.3) {
    const k = clamp((ju - 0.3) / 0.7, 0, 1);
    const ci = rings.length - 1;
    rings[ci] = { ...rings[ci], rs: lerp(0.5, 0.62, k), rf: lerp(0.34, 0.5, k) };
    rings.push({ c: V.add(J[3], [0, 0, 0.25 * k]), S: Ss, F, rs: 0.55 * k + 0.1, rf: 0.5 * k + 0.1, f: 1.25 });
  }
  if (!fig) loft(bt, rings, [1, 1, 1, 1], o.slot || null, hi ? 30 : det ? 16 : 12, hi ? 2.4 : 2);
  // a hockey sweater's laced neck: the V cut down the front of the collar, and close up the lace
  // across it, on the sweater's surface (SK_RINGS through the top of the chest)
  if (det && !gk && !plain && !fig && ju <= 0.3) {
    const out = hi ? 0.03 : 0.015, top = V.add(V.add(J[0], V.mul(U, 1.0 * tl)), V.mul(F, 0.38 + out)), bot = V.add(V.add(J[0], V.mul(U, 0.85 * tl)), V.mul(F, 0.51 + out));
    for (const sd of [1, -1]) box(b, V.add(top, V.mul(Ss, sd * 0.13)), bot, 0.024, 0.012, mix(jersey, -0.55), F);
    if (hi) for (const k of [0.25, 0.5, 0.75]) { const p = V.add(V.lerp(top, bot, k), V.mul(F, 0.01)), w = 0.13 * (1 - k); box(b, V.add(p, V.mul(Ss, w)), V.sub(p, V.mul(Ss, w)), 0.016, 0.012, trim, F); }
  }

  // arms
  const ar = gk ? 1.3 : 1;
  for (const [sh, el, hd, side] of [[4, 5, 6, 1], [7, 8, 9, -1]]) {
    const S = J[sh], E = J[el], H = J[hd];
    const dir = V.norm(V.sub(H, E));
    const wrist = V.sub(H, V.mul(dir, gk ? 0.15 : 0.2));
    // the shoulder pad under the sweater: a cap over the joint, tucked in under the sweater's
    // own shoulder so it rounds it off rather than standing out of it as a ball
    if (!fig) {
      ellipsoid(b, V.add(V.add(S, V.mul(U, 0.02)), V.mul(Ss, -side * 0.04)), Ss, F, U, [0.37 * ar, 0.36 * ar, 0.3 * ar], jersey, hi ? 16 : det ? 10 : 8, hi ? 10 : det ? 6 : 5);
      const AP = [V.add(S, V.mul(U, 0.04)), E, wrist], slv = fine(SLEEVE).map(([u, rs, rf, off]) => [u, rs * ar, rf * ar, off]);
      if (missing[side > 0 ? 'armL' : 'armR'] && !gk) { loft(b, limbRings(AP, Ss, F, slv.filter((q) => q[0] <= 1)), jersey, null, lseg); stump(V.add(E, V.mul(dir, 0.15)), dir, 0.2); continue; }
      loft(b, limbRings(AP, Ss, F, slv), jersey, null, lseg);
      const fore = V.len(V.sub(wrist, E)) || 1, cuffBand = (at, w, col) => loft(b, limbRings(AP, Ss, F, profSpan(slv, 1 + at - w / fore / 2, 1 + at + w / fore / 2), 1.04), col, null, lseg);
      if (K.sleeve) { for (const sb of K.sleeve) cuffBand(sb.at, sb.w, rgb(sb.col)); }
      else if (!K.stripes) { cuffBand(0.3, 0.1, trim); cuffBand(0.48, 0.06, trim); }
    }
    if (gk && side > 0 && o.gloves !== false) {
      // the trapper: the cuff, the round pocket, the deep mitt
      const tc = V.add(H, V.mul(dir, 0.15));
      tube(b, V.sub(wrist, V.mul(dir, 0.2)), wrist, 0.32, 0.3, mix(trim, -0.05), seg);
      disc(b, tc, F, 0.62, mix(trim, -0.05), 18, 0.12);
      ellipsoid(b, V.add(tc, V.mul(F, 0.08)), V.cross(F, dir), dir, F, [0.42, 0.5, 0.16], mix(trim, 0.15), 10, 5);
    } else if (gk && o.gloves !== false) {
      const up = V.norm(V.sub(U, V.mul(F, V.dot(U, F))));
      boxAxes(b, V.add(H, V.mul(F, 0.12)), V.cross(F, up), up, F, 0.38, 0.58, 0.06, rgb('#eceef1'));
    } else if (o.gloves !== false && !kitFig) {
      // a hockey glove: the gauntlet flaring open toward the elbow, a trim band round it,
      // the padded back of the hand with its finger rolls, and the thumb
      const cuff0 = V.sub(wrist, V.mul(dir, 0.36)), palm = V.add(H, V.mul(dir, 0.15));
      tube(b, cuff0, wrist, 0.34, 0.26, glove, seg);
      band(b, cuff0, wrist, 0.34, 0.26, 0.3, 0.07, trim, seg);
      // a glove gripping the stick: the knuckles run along the shaft and the back of the hand
      // faces out of the plane of forearm and shaft, so the fist closes round the stick
      const grip = gripFrame(J, H, dir);
      if (!det) box(b, wrist, palm, 0.23, 0.18, mix(glove, 0.05), grip ? grip[1] : undefined);
      else {
        // near, the hand is padded leather, not a brick: a rounded back over the knuckles, the
        // padded rolls across the fingers, the thumb along the side, and close up the fingers
        // curled under into a fist (round the shaft when he's holding the stick)
        const [p1, p2] = grip || perp(dir), hl = V.len(V.sub(palm, wrist)) / 2, mid = V.lerp(wrist, palm, 0.5);
        ellipsoid(b, V.add(mid, V.mul(p2, 0.02)), p1, p2, dir, [0.23, 0.17, hl * 1.08], mix(glove, 0.05), hi ? 14 : 8, hi ? 8 : 5);
        for (let f = 0; f < 3; f++) { const at2 = V.add(V.lerp(wrist, palm, 0.38 + f * 0.23), V.mul(p2, 0.15)); tube(b, V.sub(at2, V.mul(p1, 0.19)), V.add(at2, V.mul(p1, 0.19)), 0.055, 0.055, mix(glove, -0.16), hi ? 8 : 6); }
        tube(b, V.add(V.lerp(wrist, palm, 0.3), V.mul(p1, 0.2)), V.add(V.lerp(wrist, palm, 0.75), V.mul(p1, 0.26)), 0.07, 0.065, mix(glove, -0.08), 6);
        if (hi) {
          tube(b, V.add(V.add(palm, V.mul(p2, -0.08)), V.mul(p1, -0.18)), V.add(V.add(palm, V.mul(p2, -0.08)), V.mul(p1, 0.18)), 0.085, 0.085, mix(glove, -0.1), 10);
          // the palm's worn leather, lighter, where it shows between the fingers and the cuff
          ellipsoid(b, V.add(V.lerp(wrist, palm, 0.45), V.mul(p2, -0.1)), p1, p2, dir, [0.19, 0.06, hl * 0.8], mix(glove, 0.35), 10, 4);
        }
      }
    } else if (!fig) {
      tube(b, wrist, H, 0.15, 0.14, skin, seg);
      box(b, V.sub(H, V.mul(dir, 0.05)), V.add(H, V.mul(dir, 0.22)), 0.15, 0.13, skin);
    }
  }

  // head
  const Hc = J[3];
  if (missing.head) stump(J[2], U, 0.24);
  else if (ju <= 0.3) {
    if (!fig) tube(b, J[2], V.add(Hc, V.mul(U, -0.28)), 0.2, 0.19, o.helmet === false ? skin : rgb('#202228'), seg);
    const look = J.meta && J.meta.look ? V.norm(J.meta.look) : V.norm([F[0], F[1], F[2] * 0.4 - 0.05]);
    const Fh = look, Sd = V.norm(V.cross([0, 0, 1], Fh)), Uh = V.cross(Fh, Sd);
    // (the figure's own shell is fitted close to his skull, figure.js FIGURE_HATS shell, so the cage or visor hung from
    // it is drawn round a smaller head)
    const R = gk ? 0.52 : kitFig ? 0.41 : 0.46;
    // The shell's middle. It sits forward and up of the head joint so the generator's brow and
    // crown and four of its five haircuts clear it (a quiff is drawn cropped, headRecord), and
    // the cage and the visor hang from its brim.
    const C0 = V.frame(Hc, Fh, HELM_C[0], Uh, HELM_C[1]);
    // a bloody nose and mouth when he's been hit, or is bleeding
    const bloody = (o.react || 0) > 0.15 || (o.blood || 0) > 0.25;
    // the generator's head as a record, or the old face poking forward of the shell (the figure has its own)
    if (fig) { /* the figure's head is in the shell */ } else if (o.heads) o.heads.push(headRecord(V.frame(Hc, Fh, HEAD_AT[0], Uh, HEAD_AT[1]), Fh, Sd, Uh, o, o.headLv ?? 1, bloody ? Math.min(1, 0.55 + (o.blood || 0)) : 0, o.helmet !== false));
    else ellipsoid(b, V.frame(Hc, Fh, 0.16, Uh, -0.2), Fh, Sd, Uh, [0.3, 0.3, 0.36], skin, det ? 10 : 7, det ? 7 : 5);
    if (o.helmet === false) {
      if (!o.heads && !fig) {
        sphere(b, Hc, R * 0.86, skin, det ? 10 : 7, det ? 7 : 5);
        ellipsoid(b, V.frame(Hc, Fh, -0.08, Uh, 0.1), Fh, Sd, Uh, [R * 0.88, R * 0.9, R * 0.74], rgb(o.hair || '#2a1c14'), det ? 10 : 7, 5);
      }
    } else if (o.heads && gk) {
      buildMask(b, bt, Hc, Fh, Sd, Uh, o, det);
    } else if (kitFig) {
      // the figure's own shell (figure.js shellHelmet)
    } else if (o.heads || fig) {
      // open at the face, the generator's head inside it, the dark liner showing round the
      // opening
      helmetShell(b, C0, Fh, Sd, Uh, [R, R, R * 0.92], helmet, hi ? 24 : det ? 16 : 10, hi ? 14 : det ? 10 : 6, HELM_OPEN, HELM_BROW);
      if (det) helmetShell(b, C0, Fh, Sd, Uh, [R * 0.95, R * 0.95, R * 0.87], LINER, hi ? 18 : 12, hi ? 11 : 8, HELM_OPEN, HELM_BROW);
    } else {
      ellipsoid(b, C0, Fh, Sd, Uh, [R, R, R * 0.92], helmet, det ? 14 : 8, det ? 9 : 5);
    }
    if (o.helmet !== false) {
      if (det && !gk && !kitFig) {
        // the ridge over the crown, the ear guards over the ears, the strap under the chin
        ellipsoid(b, V.frame(C0, Fh, -0.02, Uh, R * 0.86), Fh, Sd, Uh, [R * 0.8, R * 0.22, R * 0.12], mix(helmet, 0.1), 10, 4);
        for (const sd of [1, -1]) disc(b, V.frame(Hc, Fh, -0.01, Sd, sd * R * 0.93, Uh, -0.09), V.mul(Sd, sd), 0.17, mix(helmet, -0.15), 10, 0.06);
        for (const sd of [1, -1]) tube(b, V.frame(Hc, Fh, 0, Sd, sd * R * 0.9, Uh, -0.24), V.frame(Hc, Fh, 0.2, Uh, -0.49), 0.02, 0.02, rgb('#16171b'), 4);
      }
    }
    if (det) {
      if (!o.heads && !fig) {
        for (const sd of [0.13, -0.13]) sphere(b, V.frame(Hc, Fh, 0.43, Sd, sd, Uh, -0.16), 0.04, EYE, 6, 4);
        sphere(b, V.frame(Hc, Fh, 0.47, Uh, -0.3), 0.07, mix(skin, -0.12), 6, 4);
        if (bloody) box(b, V.frame(Hc, Fh, 0.46, Uh, -0.34), V.frame(Hc, Fh, 0.42, Uh, -0.62), 0.03, 0.02, rgb('#96080e'));
      }
      if (o.helmet !== false && o.face !== 'visor' && o.face !== 'bare' && !(gk && o.heads)) {
        // the cage: bars over the face, in the head's frame, clipped to the brim at the top
        const col = gk ? CAGE_GK : CAGE;
        const pt = (ang, u) => { const rad = faceRad(R, u); return V.frame(Hc, Fh, Math.cos(ang) * rad, Sd, Math.sin(ang) * rad, Uh, u); };
        for (const a of [-0.95, -0.55, -0.18, 0.18, 0.55, 0.95]) for (let i = 0; i < 5; i++) tube(b, pt(a, BRIM_U - i * 0.155), pt(a, BRIM_U - (i + 1) * 0.155), 0.018, 0.018, col, 4);
        for (const u of [BRIM_U, -0.1, -0.3, -0.5, -0.64]) for (let a = -1.05; a < 1.04; a += 0.3) tube(b, pt(a, u), pt(a + 0.3, u), 0.018, 0.018, col, 4);
      }
    }
    o._visor = o.helmet !== false && o.face === 'visor' ? { Hc, Fh, Sd, Uh, R } : null;
  }

  // stick
  if (J[18] && J[19] && J[20]) {
    // round a kitted figure the stick is the figure's, its butt swung out to his reach (rink/figure-rig.js figureButt,
    // which his figure's rows set on J this frame)
    const BT = kitFig && J.figStick ? J.figStick.butt : J[18];
    const stick0 = b.n, bend = !BT || BT === J[18] ? J.meta && J.meta.bend : null;
    // a figure carries a real stick (gl/arena-stick.js), its shaft the one his fist closes round: a composite shaft
    // tapering into a cupped, taped blade that stands on the heel-to-toe line, his own curve the right way for his
    // shot; the comic line only close up. The old body keeps the old stick, which its mitts were made for.
    if (fig && buildStick(b, BT, J[19], J[20], stickLook(o), det, { r: STICK_R, bend, ink: hi })) { /* built */ } else {
    // round a kitted figure the shaft is a pro's (rink/figure-rig.js STICK_R), which his fist closes round; the old
    // body's mitts wanted it thicker
    const r0 = kitFig ? STICK_R : 0.07, r1 = kitFig ? STICK_R * 0.93 : 0.065, rH = gk ? 0.09 : kitFig ? STICK_R * 0.9 : 0.06;
    if (bend) { tube(b, BT, bend, r0, r1, STICK, 6); tube(b, bend, J[19], r1, rH, STICK, 6); }
    else tube(b, BT, J[19], r0, rH, STICK, 6);
    // the knob's tape, a little proud of the shaft
    tube(b, BT, V.lerp(BT, J[19], 0.06), kitFig ? STICK_R * 1.25 : 0.08, kitFig ? STICK_R * 1.08 : 0.077, TAPE, 6);
    // the blade, curved: straight from the heel, then bending toward the toe. It lies in the
    // shaft's plane (blade and shaft are one piece), so it tips with the stick instead of
    // standing bolt upright whatever the stick is doing.
    const mid = V.lerp(J[19], J[20], 0.55), bl = V.sub(J[20], J[19]), nrm = V.norm([-bl[1], bl[0], 0]);
    const toe = V.add(J[20], V.mul(nrm, 0.12));
    const blU = V.norm(bl), shU = V.norm(V.sub(BT, J[19])), upR = V.sub(shU, V.mul(blU, V.dot(shU, blU)));
    const bu = V.len(upR) > 0.2 ? V.norm(upR) : [0, 0, 1], o13 = V.mul(bu, 0.13), o12 = V.mul(bu, 0.12), o125 = V.mul(bu, 0.125);
    box(b, V.add(J[19], o13), V.add(mid, o13), 0.03, 0.13, STICK, bu);
    box(b, V.add(mid, o13), V.add(toe, o12), 0.03, 0.12, STICK, bu);
    if (det) { box(b, V.add(V.lerp(J[19], J[20], 0.15), o13), V.add(mid, o13), 0.034, 0.12, TAPE, bu); box(b, V.add(mid, o13), V.add(V.lerp(mid, toe, 0.7), o125), 0.034, 0.115, TAPE, bu); }
    noInk(b, stick0);
    }
  }
  if (J.meta && J.meta.bottle) tube(b, J.meta.bottle, V.add(J.meta.bottle, [0, 0, -0.75]), 0.12, 0.13, rgb('#468cdc'), 8);
}

// THE GATES: the pair of doors in each end wall where the Zamboni and the ice crew come and go
// (rink/zamboni.js GATE_Y, GATE_HALF), boards below with the kick plate and the cap, glass above,
// as the wall they're cut from, hung on posts at the doorway's ends and swinging out away from
// the ice to about a hundred degrees as `open` ([left, right], 0 to 1) goes to 1. The glass goes
// in `bt`, the see-through batch.
export function buildDoors(b, bt, open, gy, half, rl, boardH, glassH) {
  const white = rgb('#e8ecf0'), kick = rgb('#d9b032'), cap = rgb('#c3c9cf'), post = rgb('#8d969f');
  const glass = [190 / 255, 222 / 255, 242 / 255, 0.09], rail = [220 / 255, 235 / 255, 245 / 255, 0.45];
  for (const [i, gx, out] of [[0, 0, -1], [1, rl, 1]]) {
    const th = clamp((open && open[i]) || 0, 0, 1) * 1.75;
    for (const s of [-1, 1]) {
      const hy = gy + s * half, dx = out * Math.sin(th), dy = -s * Math.cos(th);
      const H = (z) => [gx, hy, z], E = (z) => [gx + dx * half, hy + dy * half, z], n = [-dy, dx, 0];
      box(b, H(boardH / 2), E(boardH / 2), 0.14, boardH / 2, white, [0, 0, 1]);
      box(b, H(0.28), E(0.28), 0.15, 0.28, kick, [0, 0, 1]);
      box(b, H(boardH), E(boardH), 0.16, 0.05, cap, [0, 0, 1]);
      quad(bt, H(boardH), E(boardH), E(glassH), H(glassH), glass, null, n);
      quad(bt, H(glassH - 0.12), E(glassH - 0.12), E(glassH), H(glassH), rail, null, null);
      // the post it hangs on
      box(b, [gx, hy, 0], [gx, hy, glassH], 0.09, 0.09, post, [1, 0, 0]);
    }
  }
}

// A visor is see-through, so it goes in the transparent batch after the body is built, and so
// does a keeper's throat guard, hung off the front of his chin cup.
export function buildVisor(b, o) {
  const g = o._dangler;
  if (g) {
    const c = [0.8, 0.86, 0.92, 0.26], drop = (p, k) => V.frame(p, g.Fh, 0.06 * k, g.Uh, -0.24 * k);
    for (let i = 0; i + 1 < g.top.length; i++) {
      const a = g.top[i], d = g.top[i + 1];
      quad(b, drop(a, 0.5), drop(d, 0.5), d, a, c, null, null);
      quad(b, drop(a, 1), drop(d, 1), drop(d, 0.5), drop(a, 0.5), c, null, null);
    }
  }
  const v = o._visor; if (!v) return;
  const { Hc, Fh, Sd, Uh, R } = v, c = [0.75, 0.88, 0.98, 0.22];
  const pt = (a, u) => { const rad = faceRad(R, u); return V.frame(Hc, Fh, Math.cos(a) * rad, Sd, Math.sin(a) * rad, Uh, u); };
  // from the brim to the tip of the nose, curving in at the top to meet the shell
  for (let i = 0; i < 8; i++) {
    const a0 = -1.15 + (i / 8) * 2.3, a1 = -1.15 + ((i + 1) / 8) * 2.3;
    quad(b, pt(a0, -0.05), pt(a1, -0.05), pt(a1, BRIM_U), pt(a0, BRIM_U), c, null, null);
    quad(b, pt(a0, -0.26), pt(a1, -0.26), pt(a1, -0.05), pt(a0, -0.05), c, null, null);
  }
}

// A limb that came off: a chain of verlet points from sim.js.
export function buildSevered(b, l, o, bt = b) {
  const K = o.kit, skin = rgb(o.skin || '#e0b08c'), pts = l.pts.map((p) => [p.x, p.y, p.z]);
  if (pts.some((p) => !Number.isFinite(p[0]))) return;
  if (l.part === 'head') {
    const c = pts[0];
    const f = [Math.cos(l.rot || 0), Math.sin(l.rot || 0), 0], sd = V.norm(V.cross([0, 0, 1], f)), up = [0, 0, 1];
    if (o.heads) {
      // the generator's head, bloodied, in his helmet as it sat on him, so the face shows
      const helm = o.helmet !== false;
      o.heads.push(headRecord(V.frame(c, f, HEAD_AT[0], up, HEAD_AT[1]), f, sd, up, o, 1, 1, helm));
      if (helm && o.goalie) buildMask(b, bt, c, f, sd, up, o, 0);
      else if (helm) helmetShell(b, V.frame(c, f, HELM_C[0], up, HELM_C[1]), f, sd, up, [0.46, 0.46, 0.42], rgb(K.helmet), 10, 6, HELM_OPEN, HELM_BROW);
    } else {
      sphere(b, c, 0.47, o.helmet === false ? skin : rgb(K.helmet), 10, 7);
      ellipsoid(b, V.add(c, V.mul(f, 0.2)), f, sd, up, [0.28, 0.3, 0.34], skin, 8, 6);
    }
    disc(b, V.add(c, [0, 0, -0.42]), [0, 0, -1], 0.2, RAW, 10, 0.05);
    return;
  }
  if (l.part === 'armL' || l.part === 'armR') {
    const [e, h] = pts;
    tube(b, e, h, 0.28, 0.3, rgb(K.jersey), 8);
    if (o.gloves !== false) sphere(b, h, 0.3, rgb(K.glove), 8, 6); else sphere(b, h, 0.19, skin, 8, 6);
    disc(b, e, V.norm(V.sub(e, h)), 0.22, RAW, 10, 0.05);
    return;
  }
  const [k, a, t] = pts;
  tube(b, k, a, 0.3, 0.19, rgb(K.sock), 8);
  tube(b, a, t, 0.22, 0.15, BOOT, 8);
  disc(b, k, V.norm(V.sub(k, a)), 0.25, RAW, 10, 0.05);
}

// A flat ribbon through `pts`, turned to face `eye`, tapering from `w0` at the first point
// to `w1` at the last and fading from `c0` to `c1`. Unlit; for the tail a shot leaves.
export function ribbon(b, pts, eye, w0, w1, c0, c1) {
  const n = pts.length;
  if (n < 2) return;
  grow(b, (n - 1) * 6);
  const side = (i) => {
    const a = pts[Math.max(0, i - 1)], c = pts[Math.min(n - 1, i + 1)], p = pts[i];
    const d = V.norm(V.sub(c, a)), e = V.norm(V.sub(eye, p)), s = V.cross(d, e), l = V.len(s);
    return l > 1e-4 ? V.mul(s, 1 / l) : [0, 0, 1];
  };
  let pa = null, pb = null, ca = null;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), w = lerp(w0, w1, t) / 2, sd = side(i);
    const qa = V.add(pts[i], V.mul(sd, w)), qb = V.sub(pts[i], V.mul(sd, w));
    const cc = [lerp(c0[0], c1[0], t), lerp(c0[1], c1[1], t), lerp(c0[2], c1[2], t), lerp(c0[3], c1[3], t)];
    if (pa) {
      vert(b, pa, N0, ca); vert(b, pb, N0, ca); vert(b, qb, N0, cc);
      vert(b, pa, N0, ca); vert(b, qb, N0, cc); vert(b, qa, N0, cc);
    }
    pa = qa; pb = qb; ca = cc;
  }
}

// ── the arena's furniture ────────────────────────────────────────────────────
// The puck, turned the way it's flying (rink/puck.js): `tilt` off flat about the level axis at
// `ax`, and `rot` round itself. Its painted bar shows it turning, and spun fast it's a blur, a
// lighter ring, since a bar turning ten times a second strobes against the frame rate.
export function buildPuck(b, pk) {
  const n0 = b.n, tl = pk.tilt || 0, ax = pk.ax || 0, st = Math.sin(tl), n = [Math.sin(ax) * st, -Math.cos(ax) * st, Math.cos(tl)];
  // (on its edge it stands on its rim, not half in the ice)
  const c = [pk.x, pk.y, pk.z + 0.06 + 0.15 * Math.abs(st)], up = (k) => V.add(c, V.mul(n, k));
  disc(b, c, n, 0.21, rgb('#0b0c0f'), 14, 0.11);
  const [e1, e2] = perp(n), r = pk.rot || 0, u = V.add(V.mul(e1, Math.cos(r)), V.mul(e2, Math.sin(r))), w = V.add(V.mul(e1, -Math.sin(r)), V.mul(e2, Math.cos(r)));
  const blur = Math.min(1, Math.abs(pk.spin || 0) / 40), g = (0.62 - 0.34 * blur), face = rgb('#2c2f36');
  for (const s of st ? [1, -1] : [1]) {
    disc(b, up(0.058 * s), n, 0.17, face, 14, 0.005);
    if (blur > 0.6) disc(b, up(0.063 * s), n, 0.11, [0.27, 0.285, 0.31, 1], 10, 0.004);
    const at = (x, y) => V.add(up(0.067 * s), V.add(V.mul(u, x), V.mul(w, y * s)));
    quad(b, at(-0.12, -0.035), at(0.12, -0.035), at(0.12, 0.035), at(-0.12, 0.035), [g, g * 1.02, g * 1.06, 1], null, V.mul(n, s));
  }
  noInk(b, n0);
}
export function buildDebris(b, d, K) {
  if (d.kind === 'stick') {
    const dx = Math.cos(d.rot) * 2.3, dy = Math.sin(d.rot) * 2.3;
    tube(b, [d.x - dx, d.y - dy, d.z], [d.x + dx, d.y + dy, d.z], 0.06, 0.06, STICK, 5);
    box(b, [d.x + dx, d.y + dy, d.z + 0.06], [d.x + dx + Math.cos(d.rot + 1.5) * 0.9, d.y + dy + Math.sin(d.rot + 1.5) * 0.9, d.z + 0.06], 0.13, 0.03, STICK);
  } else if (d.kind === 'glove') {
    const f = [Math.cos(d.rot * 0.3), Math.sin(d.rot * 0.3), 0];
    boxAxes(b, [d.x, d.y, d.z], f, V.norm(V.cross([0, 0, 1], f)), [0, 0, 1], 0.38, 0.25, 0.14, rgb(K.glove));
  } else if (d.kind === 'helmet') {
    ellipsoid(b, [d.x, d.y, d.z + 0.05], [1, 0, 0], [0, 1, 0], [0, 0, 1], [0.44, 0.4, 0.3], rgb(K.helmet), 10, 5);
  }
}
// THE COLDWATER CUP, stood on its base at s (x, y, z), about three feet tall: the hockey Cup's design
// (shared/cup-design.js), the one in its case in the Gardens' Cup room, in chrome with every edge in gold
// and the gilt goose on a plinth in the bowl (rink/director.js stageCrown). The engraving is the case's
// alone: at the broadcast's distance a band is a band.
const CUP_COL = { chrome: '#e4e9ee', gold: '#e3b74c' }, CUP_FT = 3.2808;
// `s.k` scales it (the Zamboni's replica on Cup final night is two-thirds size).
export function buildCup(b, s) {
  const k = (s.k || 1) * CUP_FT, at = (z) => [s.x, s.y, s.z + z * k], up = [0, 0, 1], D = CUP_DESIGNS.hockey;
  for (const { metal, prof } of D.parts) {
    const c = rgb(CUP_COL[metal]);
    for (let i = 0; i + 1 < prof.length; i++) {
      const [r0, z0] = prof[i], [r1, z1] = prof[i + 1];
      // a step across is a thin disc; anything that rises or falls is a tube (the bowl's inside, falling, too)
      if (Math.abs(z1 - z0) > 1e-4) tube(b, at(z0), at(z1), r0 * k, r1 * k, c, r0 + r1 > 0.2 ? 18 : 12);
      else if (Math.max(r0, r1) > 1e-4) disc(b, at(z0), up, Math.max(r0, r1) * k, c, 18, 0.003 * k);
    }
  }
  // the goose, gold plate facing the broadcast's side of the ice (−y), its −u to your left
  const E = D.emblem, S = (E.h / GOOSE_H) * k, gold = rgb(CUP_COL.gold), T = GOOSE_T * S, z0 = s.z + E.y * k;
  const P = (u, v, py) => [s.x + u * S, s.y - py * S, z0 + v * S];
  for (const { y: py, pts } of GOOSE_PARTS) {
    const cu = pts.reduce((a, p) => a + p[0], 0) / pts.length, cv = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    const fc = P(cu, cv, py), bc = [fc[0], fc[1] + T, fc[2]], nf = [0, -1, 0], nb = [0, 1, 0];
    for (let i = 0; i < pts.length; i++) {
      const [u0, v0] = pts[i], [u1, v1] = pts[(i + 1) % pts.length], a = P(u0, v0, py), c = P(u1, v1, py);
      tri(b, fc, a, c, nf, nf, nf, gold);
      tri(b, bc, [c[0], c[1] + T, c[2]], [a[0], a[1] + T, a[2]], nb, nb, nb, gold);
    }
  }
}
export function buildStretcher(b, s) {
  const ch = Math.cos(s.h), sn = Math.sin(s.h), ax = [ch, sn, 0], ay = [-sn, ch, 0];
  boxAxes(b, [s.x, s.y, 1.6], ax, ay, [0, 0, 1], 3.2, 0.9, 0.05, rgb('#e9e5d8'));
  for (const sv of [-1, 1]) tube(b, V.frame([s.x, s.y, 1.6], ax, -3.9, ay, sv * 0.95), V.frame([s.x, s.y, 1.6], ax, 3.9, ay, sv * 0.95), 0.05, 0.05, rgb('#7a7466'), 5);
}

// The ice resurfacer: the same footprint render.js draws in 2-D, built here as bevelled panels in
// the comic manner (a raked nose, a chamfered tank, a roll hoop with a light bar, a hazard-striped
// conditioner). No two faces share a plane: a stripe stands off its panel, so nothing z-fights.
// With `cup` (every night now) it's in Ken Raven's colours with his piece on the tank (rink/livery.js).
// The lettering texture: ICE CREW in a strip at the top, the piece under it.
// (two pieces under it: the everyday one, then Cup final night's)
export const ZAMBONI_LABEL = { w: LIVERY_W, crew: 128, piece: LIVERY_H, h: 128 + 2 * LIVERY_H };
// the everyday colours cupColour swaps (rink/livery.js RECOLOUR), and the fixed ones
const ZC = { hull: '#eceff2', tank: '#f4f6f8', band: '#1f4fbf', trim: '#c9ced3', steel: '#5d646c', dark: '#2a2e34', tyre: '#16181c', hazard: '#f2c230', hazardK: '#141217' };
// side views (u forward, w up) of the panels, each convex and anticlockwise
const Z_HULL = [[-4.75, 0.6], [4.3, 0.6], [4.85, 1.15], [4.85, 2.3], [4.5, 2.7], [-4.75, 2.7]];
const Z_TANK = [[0.15, 2.65], [4.72, 2.65], [4.72, 5.55], [4.4, 5.95], [0.6, 5.95], [0.15, 5.5]];
const Z_COND = [[-6.15, 0.14], [-4.6, 0.14], [-4.6, 1.4], [-5.0, 1.75], [-5.85, 1.75], [-6.15, 1.45]];
const Z_DASH = [[-0.55, 2.65], [0.15, 2.65], [0.15, 4.0], [-0.2, 4.0]];
// the far driver's seat and wheel column (buildKen); the close-up Ken brings his own
const Z_SEAT = [[-4.05, -1.6, 0.2, 2.8, 2.7, 3.2], [-4.25, -3.85, 0.4, 2.6, 3.2, 4.9], [-1.0, -0.65, 1.25, 1.55, 2.7, 4.4]];
// A panel: the side view `prof` pushed across from v0 to v1, its edges bevelled by `bev` all round.
function zSlab(b, W3, prof, v0, v1, bev, c) {
  const n = prof.length;
  const inset = prof.map((p, i) => {
    const a = prof[(i + n - 1) % n], q = prof[(i + 1) % n];
    const e0 = V.norm([p[0] - a[0], p[1] - a[1], 0]), e1 = V.norm([q[0] - p[0], q[1] - p[1], 0]);
    const n0 = [-e0[1], e0[0]], n1 = [-e1[1], e1[0]], k = bev / Math.max(0.3, 1 + n0[0] * n1[0] + n0[1] * n1[1]);
    return [p[0] + (n0[0] + n1[0]) * k, p[1] + (n0[1] + n1[1]) * k];
  });
  const rings = [[inset, v0], [prof, v0 + bev], [prof, v1 - bev], [inset, v1]];
  for (let r = 0; r < 3; r++) {
    const [A, va] = rings[r], [B, vb] = rings[r + 1];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      quad(b, W3(A[i][0], va, A[i][1]), W3(A[j][0], va, A[j][1]), W3(B[j][0], vb, B[j][1]), W3(B[i][0], vb, B[i][1]), c);
    }
  }
  for (const v of [v0, v1]) {
    const P = inset.map(([u, w]) => W3(u, v, w)), nn = V.norm(V.cross(V.sub(P[1], P[0]), V.sub(P[2], P[0])));
    for (let i = 1; i < n - 1; i++) tri(b, P[0], P[i], P[i + 1], nn, nn, nn, c);
  }
}
// Ken Raven at the wheel, drawn from the man himself: brown hair swept up into a short
// quiff, a dark beard going grey at the chin, black rectangular glasses and a wide grin,
// in the navy crew parka and the Highlanders tartan scarf. Now and then (3 s in every 39)
// he lets go with his outside hand and waves to the crowd.
// Machine frame: u forward, v left, w up; he sits at u -3.2, v 1.5, facing +u.
const KEN = { skin: '#e2ad8e', skinDk: '#c98d6e', hair: '#5b3b25', hairLt: '#7a5236', beard: '#4a3122', grey: '#8e8274',
  parka: '#24324a', parkaDk: '#1a2436', trouser: '#2a2f38', boot: '#16181c', tartan: '#2f5d3a', tartanB: '#1c2a4a', frame: '#111214' };
function buildKen(b, W3, ax, ay, az, t, z = null) {
  const P = (u, v, w) => W3(u, v, w), V0 = 1.5;
  const el = (u, v, w, r, col, seg = 8, rings = 6) => ellipsoid(b, P(u, v, w), ax, ay, az, r, rgb(col), seg, rings);
  const tb = (a, c, ra, rb, col, seg = 7) => tube(b, P(...a), P(...c), ra, rb, rgb(col), seg);
  const bxk = (u, v, w, hx, hy, hz, col) => boxAxes(b, P(u, v, w), ax, ay, az, hx, hy, hz, rgb(col));
  // legs: thighs along the seat, shins down to the floor plate, boots
  for (const s of [-1, 1]) {
    const v = V0 + s * 0.27;
    tb([-3.35, v, 3.45], [-2.05, v, 3.55], 0.27, 0.22, KEN.trouser);
    tb([-2.05, v, 3.55], [-1.85, v, 2.85], 0.2, 0.16, KEN.trouser);
    bxk(-1.65, v, 2.8, 0.3, 0.14, 0.1, KEN.boot);
  }
  // the parka: body, a hem, the zip, the tartan scarf at the collar with a tail hanging
  el(-3.25, V0, 4.25, [0.46, 0.6, 0.85], KEN.parka, 10, 7);
  el(-3.25, V0, 3.6, [0.5, 0.64, 0.25], KEN.parkaDk, 10, 4);
  bxk(-2.8, V0, 4.3, 0.02, 0.025, 0.6, '#8a9099');
  el(-3.2, V0, 5.1, [0.36, 0.42, 0.15], KEN.tartan, 10, 4);
  el(-3.18, V0, 5.12, [0.37, 0.43, 0.05], KEN.tartanB, 10, 3);
  bxk(-2.85, V0 - 0.2, 4.8, 0.05, 0.08, 0.3, KEN.tartan);
  // the wheel: a rim on the column, tipped toward him
  const hub = [-0.82, 1.4, 4.5], r1 = V.norm([0.6, 0, 0.8]), r2 = [0, 1, 0];
  const rim = (a) => [0, 1, 2].map((i) => hub[i] + (Math.cos(a) * r1[i] + Math.sin(a) * r2[i]) * 0.42);
  for (let i = 0; i < 12; i++) tb(rim(i / 12 * Math.PI * 2), rim((i + 1) / 12 * Math.PI * 2), 0.045, 0.045, '#1c1e22', 5);
  // arms: the inside hand stays on the wheel; the outside one waves when kenWave says so
  const wv = kenWave(t, z), sway = Math.sin(t * 8) * 0.28 * wv;
  for (const s of [-1, 1]) {
    const sh = [-3.15, V0 + s * 0.55, 4.9], onWheel = [-0.95, 1.4 + s * 0.36, 4.55];
    let el1 = [-2.15, V0 + s * 0.68, 4.25], hand = onWheel;
    if (s > 0 && wv > 0) {
      const up = [-3.0, V0 + 1.15 + sway, 6.15];
      el1 = [lerp(-2.15, -3.05, wv), V0 + lerp(0.68, 1.05, wv), lerp(4.25, 5.15, wv)];
      hand = [0, 1, 2].map((i) => lerp(onWheel[i], up[i], wv));
    }
    tb(sh, el1, 0.19, 0.16, KEN.parka);
    tb(el1, hand, 0.16, 0.12, KEN.parka);
    if (s > 0 && wv > 0.3) {
      // an open palm to the stands, fingers up, thumb out
      el(hand[0], hand[1], hand[2] + 0.12, [0.05, 0.13, 0.17], KEN.skin, 7, 5);
      for (let f = 0; f < 4; f++) tb([hand[0], hand[1] - 0.09 + f * 0.06, hand[2] + 0.22], [hand[0], hand[1] - 0.11 + f * 0.075, hand[2] + 0.38 - Math.abs(f - 1.5) * 0.04], 0.025, 0.02, KEN.skin, 4);
      tb([hand[0], hand[1] - 0.13, hand[2] + 0.1], [hand[0] + 0.03, hand[1] - 0.24, hand[2] + 0.2], 0.03, 0.025, KEN.skin, 4);
    } else el(hand[0], hand[1], hand[2], [0.12, 0.1, 0.1], KEN.skin, 6, 5);
  }
  // neck and head: a broad, round face
  tb([-3.2, V0, 5.05], [-3.15, V0, 5.45], 0.15, 0.15, KEN.skin);
  const hu = -3.12, hw = 5.78;
  el(hu, V0, hw, [0.37, 0.35, 0.45], KEN.skin, 12, 9);
  for (const s of [-1, 1]) el(hu - 0.05, V0 + s * 0.35, hw - 0.02, [0.06, 0.05, 0.11], KEN.skinDk, 6, 4);
  // hair: short at the back and sides, swept up into a quiff, lighter on top
  el(hu - 0.08, V0, hw + 0.1, [0.36, 0.37, 0.42], KEN.hair, 12, 8);
  el(hu + 0.08, V0, hw + 0.36, [0.3, 0.3, 0.14], KEN.hairLt, 10, 5);
  for (let k = 0; k < 5; k++) {
    const vv = V0 + (k - 2) * 0.11, a = Math.abs(k - 2);
    tb([hu + 0.24, vv, hw + 0.36], [hu + 0.02 - a * 0.03, vv + (k - 2) * 0.02, hw + 0.52 - a * 0.04], 0.1, 0.03, k % 2 ? KEN.hair : KEN.hairLt, 6);
  }
  // brows: thick and dark
  for (const s of [-1, 1]) bxk(hu + 0.35, V0 + s * 0.14, hw + 0.13, 0.03, 0.09, 0.025, KEN.hair);
  // eyes behind black rectangular frames, a bridge, arms back to the ears
  for (const s of [-1, 1]) {
    const v = V0 + s * 0.14, u = hu + 0.38, w = hw + 0.04;
    el(u - 0.04, v, w, [0.02, 0.045, 0.03], '#3a5560', 5, 4);
    bxk(u, v, w + 0.065, 0.015, 0.1, 0.018, KEN.frame);
    bxk(u, v, w - 0.06, 0.015, 0.1, 0.012, KEN.frame);
    bxk(u, v - 0.095, w, 0.015, 0.012, 0.07, KEN.frame);
    bxk(u, v + 0.095, w, 0.015, 0.012, 0.07, KEN.frame);
    tb([u, V0 + s * 0.24, w + 0.05], [hu - 0.05, V0 + s * 0.35, w + 0.02], 0.014, 0.014, KEN.frame, 4);
  }
  bxk(hu + 0.385, V0, hw + 0.05, 0.015, 0.04, 0.012, KEN.frame);
  // nose, then the beard: full along the jaw, a moustache, grey at the chin
  el(hu + 0.38, V0, hw - 0.06, [0.06, 0.05, 0.08], KEN.skinDk, 6, 5);
  el(hu + 0.1, V0, hw - 0.22, [0.3, 0.37, 0.3], KEN.beard, 10, 7);
  el(hu + 0.33, V0, hw - 0.3, [0.08, 0.15, 0.13], KEN.beard, 7, 5);
  el(hu + 0.36, V0, hw - 0.38, [0.05, 0.07, 0.06], KEN.grey, 6, 4);
  el(hu + 0.37, V0, hw - 0.13, [0.04, 0.15, 0.03], KEN.beard, 7, 4);
  // the grin: a dark mouth and a row of teeth
  bxk(hu + 0.405, V0, hw - 0.2, 0.012, 0.14, 0.04, '#5a2a24');
  bxk(hu + 0.415, V0, hw - 0.18, 0.01, 0.12, 0.02, '#f2ecdc');
}
// `rig` ({ hub, seat }, gl/arena-ken.js kenRig) is there when the close-up Ken drives: the seat is
// raised to his hips and the wheel put between his hands, and buildKen, the far driver, is left out.
// `final` is Cup final night ({ flags: [the two finalists' colours] }): the machine in its Cup
// colours, the gold piece, a replica of the Cup on the tank's lid and a pennant for each club
// flying off the roll hoop (rink/livery.js CUP_NIGHT).
export function buildZamboni(b, bt, z, t, cup = false, rig = null, final = null) {
  const ch = Math.cos(z.h), sn = Math.sin(z.h), ax = [ch, sn, 0], ay = [-sn, ch, 0], az = [0, 0, 1];
  const W3 = (u, v, w) => [z.x + u * ch - v * sn, z.y + u * sn + v * ch, w];
  const bx = (u0, u1, v0, v1, z0, z1, col) => boxAxes(b, W3((u0 + u1) / 2, (v0 + v1) / 2, (z0 + z1) / 2), ax, ay, az, (u1 - u0) / 2, (v1 - v0) / 2, (z1 - z0) / 2, rgb(col));
  const col = (k) => rgb(cupColour(ZC[k], cup, !!final));
  const flat = (sv, v, pts, c) => { const P = pts.map(([u, w]) => W3(u, sv * v, w)); quad(b, P[0], P[1], P[2], P[3], c); };
  // the hull, the tank on its nose, the conditioner behind, and the console at the driver's knees
  zSlab(b, W3, Z_HULL, -3.45, 3.45, 0.28, col('hull'));
  zSlab(b, W3, Z_TANK, -3.35, 3.35, 0.16, col('tank'));
  zSlab(b, W3, Z_COND, -3.75, 3.75, 0.14, col('steel'));
  zSlab(b, W3, Z_DASH, 0.5, 2.5, 0.08, col('dark'));
  // the squeegee's rubber under the conditioner
  bx(-6.2, -5.95, -3.6, 3.6, 0.02, 0.13, ZC.tyre);
  // a raised lid on the tank, a battery pod on the deck's right, a low wall on its left
  zSlab(b, W3, [[0.8, 5.9], [4.0, 5.9], [3.85, 6.12], [0.95, 6.12]], -2.55, 2.55, 0.06, col('band'));
  zSlab(b, W3, [[-4.35, 2.65], [-1.25, 2.65], [-1.25, 3.4], [-1.55, 3.65], [-4.35, 3.65]], -3.3, -0.45, 0.12, col('hull'));
  zSlab(b, W3, [[-4.6, 2.65], [-0.2, 2.65], [-0.2, 3.1], [-0.5, 3.35], [-4.6, 3.35]], 2.95, 3.4, 0.08, col('hull'));
  for (const sv of [-1, 1]) {
    // the shoulder stripe along the hull, raked at the nose, and the gold pinstripe under the tank's lid
    flat(sv, 3.5, [[-4.4, 1.95], [4.1, 1.95], [4.45, 2.3], [-4.4, 2.3]], col('band'));
    flat(sv, 3.37, [[0.45, 5.58], [4.5, 5.58], [4.42, 5.7], [0.5, 5.7]], col('trim'));
    // a chevron on the pod and the wall, pointing forward
    flat(sv, sv > 0 ? 3.45 : 3.35, [[-3.4, 2.9], [-2.6, 2.9], [-2.2, 3.15], [-3.0, 3.15]], col('trim'));
  }
  // hazard stripes across the conditioner's back
  {
    const u = -6.19, h0 = 0.4, h1 = 1.3, s = 0.42, lim = 3.4;
    quad(b, W3(u, -lim, h0), W3(u, lim, h0), W3(u, lim, h1), W3(u, -lim, h1), rgb(ZC.hazardK));
    for (let v = -lim - 0.9; v < lim; v += s * 2) {
      const c0 = Math.max(-lim, v), c1 = Math.min(lim, v + s), d0 = Math.max(-lim, v + 0.9), d1 = Math.min(lim, v + 0.9 + s);
      if (c1 <= c0 && d1 <= d0) continue;
      quad(b, W3(u - 0.04, c0, h0), W3(u - 0.04, Math.max(c0, c1), h0), W3(u - 0.04, Math.max(d0, d1), h1), W3(u - 0.04, d0, h1), rgb(ZC.hazard));
    }
  }
  // the nose: a dark grille between two headlamps, the lamps lit from inside
  quad(b, W3(4.9, -1.5, 1.3), W3(4.9, 1.5, 1.3), W3(4.9, 1.5, 2.0), W3(4.9, -1.5, 2.0), rgb(ZC.dark));
  for (let k = 0; k < 4; k++) { const w = 1.42 + k * 0.16; quad(b, W3(4.95, -1.35, w), W3(4.95, 1.35, w), W3(4.95, 1.35, w + 0.05), W3(4.95, -1.35, w + 0.05), rgb('#4a5058')); }
  for (const sv of [-1, 1]) quad(b, W3(4.92, sv * 1.95, 1.45), W3(4.92, sv * 2.85, 1.45), W3(4.92, sv * 2.85, 1.95), W3(4.92, sv * 1.95, 1.95), [1, 0.96, 0.82, 1], null, null);
  // the roll hoop behind the seat, braced back to the conditioner, with the light bar on top
  const cage = rgb(ZC.dark);
  for (const v of [0.15, 2.95]) {
    tube(b, W3(-4.5, v, 2.7), W3(-4.5, v, 6.25), 0.09, 0.09, cage, 6);
    tube(b, W3(-4.5, v, 5.0), W3(-5.7, v, 1.75), 0.07, 0.07, cage, 6);
  }
  tube(b, W3(-4.5, 0.15, 6.25), W3(-4.5, 2.95, 6.25), 0.09, 0.09, cage, 6);
  bx(-4.68, -4.32, 0.35, 2.75, 6.34, 6.56, ZC.dark);
  if (!rig) for (const [u0, u1, v0, v1, z0, z1] of Z_SEAT) bx(u0, u1, v0, v1, z0, z1, '#30343b');
  // the lettering on both flanks of the tank, from the label texture
  const L = ZAMBONI_LABEL;
  if (bt) for (const sv of [-1, 1]) {
    const v = sv * 3.37;
    if (cup) {
      // (the everyday piece is the first under ICE CREW, the Cup night's the second)
      const u0 = sv > 0 ? FLANK.u[1] : FLANK.u[0], u1 = sv > 0 ? FLANK.u[0] : FLANK.u[1], [z0, z1] = FLANK.z;
      const p0 = (L.crew + (final ? L.piece : 0)) / L.h, p1 = (L.crew + (final ? 2 : 1) * L.piece) / L.h;
      quad(bt, W3(u0, v, z0), W3(u1, v, z0), W3(u1, v, z1), W3(u0, v, z1), [1, 1, 1, 1], [0, p0, 1, p1], V.mul(ay, sv));
      continue;
    }
    const u0 = sv > 0 ? 4.45 : 0.5, u1 = sv > 0 ? 0.5 : 4.45;
    quad(bt, W3(u0, v, 3.6), W3(u1, v, 3.6), W3(u1, v, 4.6), W3(u0, v, 4.6), [1, 1, 1, 1], [0, 0, 1, L.crew / L.h], V.mul(ay, sv));
  }
  for (const sv of [-1, 1]) for (const wu of [-3.0, 2.8]) {
    disc(b, W3(wu, sv * 3.3, 0.95), V.mul(ay, sv), 0.95, rgb(ZC.tyre), 16, 0.55);
    disc(b, W3(wu, sv * 3.3, 0.95), V.mul(ay, sv), 0.46, col('trim'), 10, 0.62);
  }
  if (!rig) buildKen(b, W3, ax, ay, az, t, z);
  else {
    // a pedestal seat with a cushion and a tall back, and the column up to a three-spoke wheel
    const st = rig.seat, [hu, hv, hw] = rig.hub, dark = '#30343b', ink = rgb('#1c1e22');
    bx(-4.05, -2.45, 0.4, 2.6, 2.7, st - 0.25, dark);
    bx(-4.1, -2.4, 0.35, 2.65, st - 0.25, st, '#3b4049');
    bx(-4.3, -3.9, 0.45, 2.55, st, st + 1.9, dark);
    tube(b, W3(hu + 0.75, hv, 2.7), W3(hu + 0.05, hv, hw - 0.05), 0.13, 0.11, rgb('#22262c'), 7);
    const tip = V.norm([0.55, 0, 0.83]), R = 0.62;
    const rim = (a) => W3(hu + Math.cos(a) * tip[0] * R, hv + Math.sin(a) * R, hw + Math.cos(a) * tip[2] * R);
    for (let i = 0; i < 16; i++) tube(b, rim(i / 16 * Math.PI * 2), rim((i + 1) / 16 * Math.PI * 2), 0.06, 0.06, ink, 5);
    for (const a of [Math.PI / 2, -Math.PI / 2, Math.PI]) tube(b, W3(hu, hv, hw), rim(a), 0.035, 0.035, ink, 4);
  }
  if (final) {
    // the Cup's replica, bolted to the middle of the tank's lid, two-thirds size
    const lid = W3(2.4, 0, 6.12);
    buildCup(b, { x: lid[0], y: lid[1], z: lid[2], k: 0.66 });
    // a pennant for each finalist off the roll hoop's top corners: a whip up, and a long flag on it
    // streaming back, rippling as it goes (its own clock, so it never sits still)
    const flags = final.flags || [];
    [0.15, 2.95].forEach((v, i) => {
      const c = rgb(flags[i] || (i ? '#e2b33a' : '#6a2bb8')), pole = rgb('#c9ced3');
      tube(b, W3(-4.5, v, 6.25), W3(-4.6, v, 9.6), 0.035, 0.025, pole, 5);
      const N = 5, len = 2.4, top = 9.5, drop = 0.75;
      for (let s = 0; s < N; s++) {
        const k0 = s / N, k1 = (s + 1) / N;
        const wav = (k) => Math.sin(t * 9 + i * 1.7 - k * 5) * 0.28 * k;
        // tapering to a point: the hoist is `drop` deep, the tip a sliver
        const at = (k, down) => W3(-4.6 - k * len, v + wav(k), top - down * drop * (1 - k * 0.9));
        quad(b, at(k0, 0), at(k1, 0), at(k1, 1), at(k0, 1), c);
      }
    });
  }
  // the light bar's two beacons, flashing in turn, lit from inside: an unlit vertex colour
  const on = Math.sin(t * 7) > 0, hot = [1, 0.75, 0.25, 1], cold = [0.55, 0.36, 0.1, 1];
  const c0 = b.n;
  boxAxes(b, W3(-4.5, 0.6, 6.68), ax, ay, az, 0.16, 0.22, 0.13, on ? hot : cold);
  boxAxes(b, W3(-4.5, 2.5, 6.68), ax, ay, az, 0.16, 0.22, 0.13, on ? cold : hot);
  for (let i = c0; i < b.n; i++) { const o = i * STRIDE; b.data[o + 3] = b.data[o + 4] = b.data[o + 5] = 0; }
}

// A net: red posts and crossbar, white base frame, and the mesh in the transparent batch
// (textured with the net pattern, so it reads as mesh rather than sheet). `dent` is where a puck
// last hit the twine (sim.js `netDent`): the mesh is thrown out round it, and swings back.
export function buildNet(b, bt, gx, dir, midY, half, depth, height, bulge, dent = null, t = 0) {
  const red = rgb('#d42e28'), white = rgb('#f2f4f6');
  const a = [gx, midY - half, 0], c = [gx, midY + half, 0];
  tube(b, a, [gx, midY - half, height], 0.12, 0.12, red, 8);
  tube(b, c, [gx, midY + half, height], 0.12, 0.12, red, 8);
  tube(b, [gx, midY - half, height], [gx, midY + half, height], 0.12, 0.12, red, 8);
  const base = (k, bk, z) => [[gx, midY - half], [gx + dir * 1.6 * k, midY - half - 0.6], [gx + dir * (depth + bk) * k, midY - half + 1.4], [gx + dir * (depth + bk) * k, midY + half - 1.4], [gx + dir * 1.6 * k, midY + half + 0.6], [gx, midY + half]].map(([x, y]) => [x, y, z]);
  const lo = base(1, bulge, 0.05), hi = base(0.45, bulge * 0.5, height);
  for (let i = 0; i < 5; i++) tube(b, lo[i], lo[i + 1], 0.05, 0.05, white, 5);
  for (let i = 1; i < 5; i++) tube(b, hi[i], hi[i + 1], 0.04, 0.04, white, 5);
  if (!bt) return;
  const m = [1, 1, 1, 0.55];
  // one panel of twine: flat, or in small squares where it's been hit
  const live = dent && dent.k > 0.03, age = live ? Math.max(0, t - (dent.t || 0)) : 0;
  const push = live ? 1.25 * dent.k * dent.s * Math.min(1, 0.35 + age / 0.05) * (0.55 + 0.45 * Math.cos(age * 13)) : 0;
  const panel = (p0, p1, p2, p3, uw, vh) => {
    const mid = V.mul(V.add(V.add(p0, p1), V.add(p2, p3)), 0.25), hit = live ? [dent.x + gx - (dent.gx ?? gx), midY + dent.y, dent.z] : null;
    if (!live || V.len(V.sub(hit, mid)) > 5.5) { quad(bt, p0, p1, p2, p3, m, [0, 0, uw, vh]); return; }
    // (outward: away from the middle of the net)
    let n = V.norm(V.cross(V.sub(p1, p0), V.sub(p3, p0)));
    if (V.dot(n, V.sub(mid, [gx + dir * 1.2, midY, height * 0.4])) < 0) n = V.mul(n, -1);
    const NU = 7, NV = 5, g = [];
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const p = V.lerp(V.lerp(p0, p1, i / NU), V.lerp(p3, p2, i / NU), j / NV), d = V.sub(p, hit), q = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      // laced to the frame at its edges, so those stay put
      const pin = Math.min(1, 3 * Math.min(i / NU, 1 - i / NU) + 0.25) * Math.min(1, 4 * Math.min(j / NV, 1 - j / NV));
      g.push(V.add(p, V.mul(n, push * pin * Math.exp(-q / 2.6))));
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) {
      const a0 = j * (NU + 1) + i, c0 = a0 + NU + 1;
      quad(bt, g[a0], g[a0 + 1], g[c0 + 1], g[c0], m, [uw * i / NU, vh * (1 - (j + 1) / NV), uw * (i + 1) / NU, vh * (1 - j / NV)]);
    }
  };
  for (let i = 0; i < 5; i++) {
    const w = Math.hypot(lo[i + 1][0] - lo[i][0], lo[i + 1][1] - lo[i][1]);
    panel(lo[i], lo[i + 1], hi[i + 1], hi[i], w * 2, height * 2);
  }
  panel(hi[1], hi[2], hi[3], hi[4], 4, 6);
}
