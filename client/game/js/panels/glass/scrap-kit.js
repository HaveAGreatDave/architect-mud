// THE SCRAP KIT: buildings made out of wrecks, for the Thornwarren (glass/models/thornwarren.js,
// docs/proposals/scarletwastes-rebuild.md).
//
// The mass primitives (draw3DBoxAt, drawFacetDrum) stand upright on a square footprint, and a heap of buses
// doesn't. Here a piece is built in metres inside a FRAME, an origin and three axes, so a bus on its nose, a
// tanker on its side and a girder at any angle are the same builder with another frame:
//
//   const K = scrapKit(args);                 args: the arm's { ctx, cam, F, E, seed, night, alpha, now, dx, dy }
//   K.fires([[x, y, z, size], ...]);          FIRST, because every face after it bakes their light
//   const A = K.at(x, y, z, rot);             a frame standing on the model's floor
//   K.bus(K.tip(A, 'X', 0.1), 3);             a wreck in it
//   K.done();                                 LAST: draws the live flames
//
// Model coordinates are metres from the tile's middle, x along the front, y out of it, z up. A tile is 17.9 m.
//
// ⚠ EVERYTHING IS IN CONSTANTS, never `fh` and `h`: those are rolled per tile, and a wall whose sections were
// sized by them would step at every joint. The tile's `flags.floors` is what the skyline reads.
// ⚠ TWO KINDS OF FACE. A MASS piece (`solid`) goes into the shape as one box (collision, shadow, the far view)
// and into the mesh as wall faces that box holds, which `gl:mesh` checks. Everything else is dressing: kind
// 'flat', in the mesh only, and never more than half a tile past the mass.
// ⚠ NO Math.random AND NO CLOCK IN THE GEOMETRY. The mesh is captured twice, day and night, and paired face
// for face. `night` may change a colour, never what is built.
// ⚠ THE FIRELIGHT IS IN THE NIGHT COLOUR. The mesh shader takes a face whose night colour is brighter than its
// day colour (by about 0.12 in luminance) as lit, so a face near a fire is baked warm for the night capture and
// comes up after dark with no lamp anywhere.
import { MESH_SINK, SHAPE_SINK, armLivePart, drawPlume, facePt, faceYaw, glowPool, markDoorway, materialIdOf } from '../windshield.js';
import { TILE_M } from '../../../../shared/world-scale.js';
import { JAW_FACES, POSES, SKULL_FACES, SKULL_FORMS, SOCKET_RIM } from '../../../../shared/bones-form.js';

export const TILE = TILE_M;
const M = 1 / TILE, TAU = Math.PI * 2, CAP = 0.44 * TILE;   // draw3DBoxAt's cap on a half side, in metres

const mix32 = (h) => { h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); return (h ^ (h >>> 16)) >>> 0; };
/** A repeatable 0..1 off a seed and a key. */
export const rollOf = (seed) => { const s = mix32((Math.round((seed || 0) * 16) + 0x51ed) | 0); return (k) => mix32(s + Math.imul(Math.round(k * 16) + 1, 0x9e3779b1)) / 4294967296; };

// ── WHAT A PIECE IS MADE OF ──────────────────────────────────────────────────────────────────────────────────
// { c, fam }: a colour lit as that material family. { pal }: a textured palette of windshield.js's (corrugated
// sheet, riveted plate, crushed bales). { c, glow }: a colour that holds, for embers.
const m = (c, fam = 'plate') => ({ c, fam });
export const MAT = {
  rust: m([126, 66, 36]), deep: m([82, 44, 30]), iron: m([62, 56, 54], 'struct'), black: m([34, 28, 27], 'struct'),
  ochre: m([158, 108, 46]), oxide: m([134, 46, 32]), blue: m([66, 84, 96]), olive: m([88, 86, 56]), cream: m([168, 148, 114]),
  skin: m([142, 136, 128], 'metal'), skinDk: m([96, 88, 82], 'metal'), chrome: m([150, 142, 132], 'chrome'),
  bone: m([206, 188, 150], 'stone'), boneDk: m([148, 126, 94], 'stone'), socket: m([20, 14, 13], 'plain'),
  skull: m([198, 184, 152], 'stone'), stain: m([158, 134, 98], 'stone'), pit: m([58, 42, 33], 'plain'), tooth: m([206, 186, 138], 'stone'),
  horn: m([104, 82, 58], 'timber'), hornTip: m([42, 34, 29], 'timber'),
  hide: m([116, 82, 56], 'bale'), hideDk: m([78, 54, 40], 'bale'), rag: m([110, 34, 28], 'bale'), rope: m([92, 74, 52], 'bale'),
  thorn: m([44, 38, 30], 'timber'), thornTip: m([128, 48, 34], 'timber'), wood: m([92, 68, 46], 'timber'), char: m([38, 32, 30], 'timber'),
  rubber: m([32, 29, 29], 'plain'), glass: m([30, 32, 34], 'tile'), brick: m([124, 70, 46], 'brick'), earth: m([92, 52, 36], 'gravel'),
  ember: { c: [214, 84, 22], n: [255, 142, 40], glow: 1 }, coal: { c: [146, 46, 18], n: [230, 84, 22], glow: 1 }, slag: { c: [236, 130, 40], n: [255, 190, 84], glow: 1 },
  crush: { pal: 'ty_sw_crush' }, boxR: { pal: 'ty_sw_box_r' }, boxB: { pal: 'ty_sw_box_b' }, boxY: { pal: 'ty_sw_box_y' }, boxG: { pal: 'ty_sw_box_g' },
  hull: { pal: 'ty_sw_hull' }, tank: { pal: 'ty_sw_tank' }, scorch: { pal: 'ty_sw_scorch' },
};
export const PAINTS = [MAT.ochre, MAT.oxide, MAT.blue, MAT.cream, MAT.olive, MAT.rust, MAT.deep];
const BOXES = [MAT.boxR, MAT.boxB, MAT.boxY, MAT.boxG, MAT.boxR];

const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const mid = (pts) => { const c = [0, 0, 0]; for (const p of pts) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; } return c.map((v) => v / pts.length); };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ── THE LIVE HALF: FLAMES ────────────────────────────────────────────────────────────────────────────────────
// One live part for every fire on a building, drawn each frame while the rest of it is kept. `rows` is
// [x, y, z, size, jet] in metres; a jet is a burner that roars for two seconds in nine and idles between.
// ⚠ Every place is worked out from dx, dy, which is all a replay moves.
const HALO = [[1.5, 0.13, 120], [2.8, 0.04, 200], [5, 0.01, 300]];          // [times the flame's radius, strength, widest in px]
const SPILL = [[1.2, 1.5, 0.045], [2.2, 2.7, 0.015], [3.4, 4.4, 0.005]];       // [times its size toward the eye, radius, strength]: no two rims together, or they add up to an edge
function scrapFlames(ctx, cam, dx, dy, E, night, alpha, now, rows, seed) {
  const FL = cam.FL || 400, t0 = (now || 0) * 0.001;
  for (let j = 0; j < rows.length; j++) {
    const [x, y, z, size, jet] = rows[j], [wx, wy] = facePt(dx, dy, x * M, y * M, E);
    let k = 1, tall = 2.1;
    if (jet) { const u = ((t0 + (seed % 97) * 0.37 + j * 3.1) % 9) / 9; const roar = u < 0.24 ? Math.sin(Math.PI * u / 0.24) : 0; k = 0.42 + roar * 0.95; tall = 2.2 + roar * 3.4; }
    const s = size * k, n = jet ? 12 : 8, r0 = s * M * FL;
    for (let i = 0; i < n; i++) {
      const ph = ((seed + i * 53 + j * 17) % 89) / 89, u = (t0 * (jet ? 1.5 : 1.05) + ph + i / n) % 1;
      const sway = Math.sin(t0 * 5.1 + i * 2.4 + j) * s * 0.28 * u * M, sway2 = Math.cos(t0 * 4.3 + i * 1.7) * s * 0.28 * u * M;
      const col = u < 0.28 ? '255,206,112' : u < 0.62 ? '255,128,36' : '196,48,14';
      glowPool(ctx, cam, wx + sway, wy + sway2, (z + s * tall * u) * M, col, r0 * (0.62 * (1 - u) + 0.12), alpha * (0.62 - 0.44 * u) * (night ? 1 : 0.8), { add: true, max: 150, air: true });
    }
    const fl = 0.8 + 0.2 * Math.sin(t0 * 9.7 + j * 2.1) * Math.sin(t0 * 6.1 + j);
    if (!night) continue;
    // The light round it, in three widths, each much fainter than the last. One wide halo at one strength reads as a flat
    // disc with an edge on a wall this dark: its rim is nothing in linear light and plain to see once it's on a screen.
    for (const [r, a, max] of HALO) glowPool(ctx, cam, wx, wy, (z + s * 0.6) * M, '255,112,34', r0 * r, alpha * a * fl * k, { add: true, max, air: true });
    // A fire standing on the ground lights the ground this side of it too. A halo faces the eye, so the ground cuts it off
    // in a line at the drum's foot; these step out from there toward the eye, fainter each time, and the line goes.
    const far = Math.hypot(wx, wy);
    if (z < 1.7 && far > 0.12 && far < 5) for (const [out, r, a] of SPILL) {
      const q = 1 - Math.min(0.8, out * s * M / far);
      glowPool(ctx, cam, wx * q, wy * q, 0.12 * M, '255,104,32', r0 * r, alpha * a * fl * k, { add: true, max: 160, air: true });
    }
  }
}

export function scrapKit(a) {
  const { ctx, cam, F, E, seed, night, alpha, now, dx, dy } = a;
  const drawing = !!SHAPE_SINK || !!MESH_SINK;      // neither sink: only what moves is drawn
  const mesh = !!MESH_SINK && !SHAPE_SINK, R = rollOf(seed), yawE = faceYaw(E);
  let FIRES = [], tick = 0;
  const W = (p) => { const [x, y] = F(p[0] * M, p[1] * M); return [x, y, Math.max(0, p[2]) * M]; };
  const O2 = F(0, 0), nWorld = (n) => { const [x, y] = F(n[0], n[1]); return [x - O2[0], y - O2[1], n[2]]; };

  // ── FRAMES ──
  const at = (x, y, z = 0, rot = 0) => { const c = Math.cos(rot), s = Math.sin(rot); return { o: [x, y, z], X: [c, s, 0], Y: [-s, c, 0], Z: [0, 0, 1] }; };
  const P = (Fr, u, v, w) => [Fr.o[0] + Fr.X[0] * u + Fr.Y[0] * v + Fr.Z[0] * w, Fr.o[1] + Fr.X[1] * u + Fr.Y[1] * v + Fr.Z[1] * w, Fr.o[2] + Fr.X[2] * u + Fr.Y[2] * v + Fr.Z[2] * w];
  const by = (Fr, u, v, w = 0) => ({ ...Fr, o: P(Fr, u, v, w) });
  // Turn a frame about one of its own axes: 'X' rolls it toward +y, 'Y' noses it up or down, 'Z' yaws it.
  const tip = (Fr, axis, ang) => {
    const c = Math.cos(ang), s = Math.sin(ang), [p, q] = axis === 'X' ? ['Y', 'Z'] : axis === 'Y' ? ['Z', 'X'] : ['X', 'Y'];
    return { ...Fr, [p]: Fr[p].map((v, i) => v * c + Fr[q][i] * s), [q]: Fr[q].map((v, i) => v * c - Fr[p][i] * s) };
  };
  // A frame whose z runs from p toward q.
  const along = (p, q) => {
    const Z = unit(sub(q, p)), X = unit(Math.abs(Z[2]) > 0.95 ? cross([0, 1, 0], Z) : cross([0, 0, 1], Z));
    return { o: p, X, Y: cross(Z, X), Z, len: Math.hypot(...sub(q, p)) };
  };

  // ── ONE FACE ──
  // Shade by the ground (soot banks low), by an underside, and by `dark`, how deep in the heap it is. Then the fires.
  const aoOf = (p, nz, dark) => Math.max(0.16, (0.56 + 0.44 * Math.min(1, Math.max(0, p[2]) / 2.6)) * (nz < -0.4 ? 0.5 : 1) * dark);
  const fireOn = (c, n) => {
    let k = 0;
    for (const f of FIRES) {
      const d = [f[0] - c[0], f[1] - c[1], f[2] + f[3] * 0.8 - c[2]], l = Math.hypot(d[0], d[1], d[2]) || 0.01, s = f[3] * (f[4] ? 1.1 : 1);
      const w = Math.max(0, dot(n, d) / l * 0.75 + 0.25); k += w * s * s * 5.5 / (l * l + s * s * 1.6);
    }
    return Math.min(1, k);
  };
  function face(pts, mat, o = {}) {
    if (!mesh || pts.length < 3) return;
    tick++;
    const c = mid(pts), n = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    let out = o.n || n;
    if (!o.n && o.from && dot(n, sub(c, o.from)) < 0) out = n.map((v) => -v);
    const dark = o.dark == null ? 1 : o.dark, w = pts.map(W), wn = nWorld(out), ao = pts.map((p, i) => aoOf(p, out[2], dark * (o.shade ? o.shade[i] : 1)));
    const kind = o.mass ? (Math.abs(out[2]) > 0.9 ? 'roof' : 'wall') : 'flat';
    if (mat.pal && o.mass) { MESH_SINK.push({ kind, pal: mat.pal, seed: seed + (tick & 7), p: w, n: wn, ownAO: ao }); return; }
    if (mat.glow) { MESH_SINK.push({ kind, seed: 0, flat: true, rgbOverride: night ? mat.n : mat.c, alpha: 1, p: w, n: wn, ownAO: pts.map(() => 1) }); return; }
    const base = mat.c || [92, 60, 44], j = o.vn ? 1 : o.even ? 0.96 + 0.08 * R(tick * 1.7 + 900) : 0.86 + 0.28 * R(tick * 1.7 + 900), day = base.map((v) => Math.min(255, v * j));
    let rgb = day;
    if (night && FIRES.length) { const k = fireOn(c, out); if (k > 0.05) rgb = [Math.min(255, day[0] + 215 * k * (0.35 + day[0] / 300)), Math.min(255, day[1] + 118 * k * (0.30 + day[1] / 300)), Math.min(255, day[2] + 40 * k * (0.25 + day[2] / 300))]; }
    MESH_SINK.push({ kind, seed: 0, flat: 2, matId: materialIdOf(mat.fam || 'plate'), rgbOverride: rgb, alpha: 1, p: w, n: wn, ownAO: ao, ...(o.vn && { vn: o.vn.map(nWorld) }) });   // o.vn: a normal a corner, for a curved surface
  }

  // ── MASS ──
  // The box of the shape that holds points `pts`, squared to frame Fr's yaw. Anything longer than the cap is cut.
  function shapeOf(Fr, pts, pal = 'ty_sw_scorch') {
    if (!SHAPE_SINK) return;
    let X = Fr.X, l = Math.hypot(X[0], X[1]);
    if (l < 0.3) { X = Fr.Y; l = Math.hypot(X[0], X[1]); }
    const c = X[0] / l, s = X[1] / l; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const p of pts) {
      const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c, z = Math.max(0, p[2]);
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    if (z1 - z0 < 0.01) return;
    const nu = Math.max(1, Math.ceil((u1 - u0) / 2 / CAP - 1e-6)), nv = Math.max(1, Math.ceil((v1 - v0) / 2 / CAP - 1e-6)), yaw = yawE + Math.atan2(s, c);
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const u = u0 + (u1 - u0) * (i + 0.5) / nu, v = v0 + (v1 - v0) * (j + 0.5) / nv, [x, y] = F((u * c - v * s) * M, (u * s + v * c) * M);
      SHAPE_SINK.push({ kind: 'box', dx: x, dy: y, hwRaw: (u1 - u0) / 2 / nu * M, fdRaw: (v1 - v0) / 2 / nv * M, wz0: z0 * M, wz1: z1 * M, pal, roof: true, yaw, seed });
    }
  }
  const SIDES = ['b', 't', 'y', 'Y', 'x', 'X'];
  // A box with its corners given (0..3 the low ring, 4..7 the ring over it). `mats` is one material or one a side:
  // { b, t, y, Y, x, X, _ } with _ the rest. `mass` puts it in the shape.
  function hex(Fr, C, mats, o = {}) {
    if (!drawing) return;
    const Q = C.map((p) => P(Fr, p[0], p[1], p[2]));
    if (SHAPE_SINK) { if (o.mass) shapeOf(Fr, Q, o.pal || (mats.pal ? mats.pal : undefined)); return; }
    const from = mid(Q), pick = (k) => (mats[k] || mats._ || mats), S = o.skip || '';
    // each side from its top left as seen from outside, the order a textured wall is laid in
    const quads = { b: [0, 3, 2, 1], t: [4, 5, 6, 7], y: [4, 5, 1, 0], Y: [6, 7, 3, 2], x: [7, 4, 0, 3], X: [5, 6, 2, 1] };
    for (const k of SIDES) if (!S.includes(k)) face(quads[k].map((i) => Q[i]), pick(k), { mass: o.mass, from, dark: o.dark });
  }
  const boxC = (u0, u1, v0, v1, w0, w1) => [[u0, v0, w0], [u1, v0, w0], [u1, v1, w0], [u0, v1, w0], [u0, v0, w1], [u1, v0, w1], [u1, v1, w1], [u0, v1, w1]];
  const box = (Fr, u0, u1, v0, v1, w0, w1, mats, o) => hex(Fr, boxC(u0, u1, v0, v1, w0, w1), mats, o);
  const solid = (Fr, u0, u1, v0, v1, w0, w1, mats, o = {}) => hex(Fr, boxC(u0, u1, v0, v1, w0, w1), mats, { ...o, mass: true });

  // A turned solid up the frame's z: rings of [r, z], `n` sides, `mats` one or a list a band. `cap` the lid's material.
  function lathe(Fr, prof, n, mats, o = {}) {
    if (!drawing) return;
    const ph = o.ph || 0, sq = o.sq || 1, ring = prof.map(([r, z]) => Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n * TAU + ph; return P(Fr, Math.cos(t) * r, Math.sin(t) * r * sq, z); }));
    if (SHAPE_SINK) { if (o.mass) shapeOf(Fr, ring.flat(), o.pal); return; }
    const pick = (j, i) => { const q = Array.isArray(mats) ? mats[j % mats.length] : mats; return typeof q === 'function' ? q(j, i) : q; };
    for (let j = 0; j + 1 < ring.length; j++) {
      const ax = P(Fr, 0, 0, (prof[j][1] + prof[j + 1][1]) / 2);
      for (let i = 0; i < n; i++) {
        const k = (i + 1) % n; if (o.only && !o.only(i, n)) continue;
        const q = prof[j + 1][0] < 1e-3 ? [ring[j][i], ring[j][k], ring[j + 1][k]] : prof[j][0] < 1e-3 ? [ring[j][i], ring[j + 1][k], ring[j + 1][i]] : [ring[j + 1][i], ring[j + 1][k], ring[j][k], ring[j][i]];
        face(q, pick(j, i), { mass: o.mass, from: ax, dark: o.dark });
      }
    }
    if (o.cap && prof[prof.length - 1][0] > 1e-3) face(ring[ring.length - 1], o.cap, { n: Fr.Z, mass: o.mass, dark: o.dark });
    if (o.foot && prof[0][0] > 1e-3) face(ring[0], o.foot, { n: Fr.Z.map((v) => -v), mass: o.mass, dark: o.dark });
  }
  // A bar from p to q in model metres, `r` half its thickness, tapering to `r1`.
  function bar(p, q, r, mat, n = 4, r1 = r) { if (mesh) lathe(along(p, q), [[r, 0], [r1, Math.hypot(...sub(q, p))]], n, mat); }
  const spike = (p, dir, len, r, mat = MAT.iron, n = 4) => { if (mesh) lathe(along(p, add(p, dir)), [[r, 0], [0, len]], n, mat); };
  // A strip of flat stock seen from both sides, `w` wide, for a bar too thin to be worth four faces.
  function strip(p, q, w, mat, up = [0, 0, 1]) {
    if (!mesh) return;
    const d = unit(sub(q, p)), s = unit(Math.abs(dot(d, up)) > 0.95 ? cross(d, [1, 0, 0]) : cross(d, up)).map((v) => v * w / 2);
    face([add(p, s), add(q, s), add(q, s, -1), add(p, s, -1)], mat);
  }
  const quad = (Fr, pts, mat, o) => face(pts.map((p) => P(Fr, p[0], p[1], p[2])), mat, o);

  // ── STEEL ──
  // An open lattice girder: two chords and a zigzag. `up` is the way its web faces.
  function girder(p, q, d, mat = MAT.iron, bays = 0, up = [0, 0, 1]) {
    if (!mesh) return;
    const L = Math.hypot(...sub(q, p)), ax = unit(sub(q, p)), s = unit(Math.abs(dot(ax, up)) > 0.9 ? cross(ax, [1, 0, 0]) : cross(ax, cross(up, ax))).map((v) => v * d / 2), n = bays || Math.max(2, Math.round(L / d / 1.1)), t = d * 0.13;
    bar(add(p, s), add(q, s), t, mat, 4); bar(add(p, s, -1), add(q, s, -1), t, mat, 4);
    for (let i = 0; i < n; i++) { const a0 = lerp(p, q, i / n), b0 = lerp(p, q, (i + 1) / n), k = i % 2 ? 1 : -1; strip(add(a0, s, k), add(b0, s, -k), d * 0.2, mat, s); }
  }
  // A hanging chain, `sag` metres of belly, in links turned a quarter each.
  function chain(p, q, sag = 0, mat = MAT.black, link = 0.62) {
    if (!mesh) return;
    const L = Math.hypot(...sub(q, p)), n = Math.max(3, Math.min(16, Math.round(L / link))), on = (t) => add(lerp(p, q, t), [0, 0, -4 * sag * t * (1 - t)]);
    for (let i = 0; i < n; i++) strip(on((i + 0.04) / n), on((i + 0.96) / n), 0.2, mat, i % 2 ? [1, 0.2, 0.1] : [0.1, 1, 0.3]);
  }
  // Thorn: a stem bent smoothly through `pts`, thick at the root, with a spine or more at every joint.
  function thorn(pts, r0, r1, spines = 1, s = 0) {
    if (!mesh) return;
    const at4 = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))], S = [], sub2 = 2, N = (pts.length - 1) * sub2;
    for (let i = 0; i <= N; i++) { const k = Math.min(pts.length - 2, Math.floor(i / sub2)), t = i / sub2 - k, [a0, b0, c0, d0] = [at4(k - 1), at4(k), at4(k + 1), at4(k + 2)], w = 0.16 * (i % 2 ? 1 : -1); S.push([0, 1, 2].map((q) => 0.5 * (2 * b0[q] + (c0[q] - a0[q]) * t + (2 * a0[q] - 5 * b0[q] + 4 * c0[q] - d0[q]) * t * t + (3 * b0[q] - a0[q] - 3 * c0[q] + d0[q]) * t * t * t) + (q < 2 ? w * (R(s + i * 3 + q) - 0.2) : 0))); }
    const ring = S.map((p, i) => { const d = unit(sub(S[Math.min(N, i + 1)], S[Math.max(0, i - 1)])), u = unit(cross(d, [0.42, 0.86, 0.29])), v = cross(d, u), r = r0 + (r1 - r0) * i / N; return { p, d, u, v, r, q: [0, 1, 2].map((k) => { const w = k / 3 * TAU + i * 0.2; return add(add(p, u, Math.cos(w) * r), v, Math.sin(w) * r); }) }; });
    for (let i = 0; i < N; i++) {
      const a0 = ring[i], b0 = ring[i + 1]; for (let k = 0; k < 3; k++) face([b0.q[k], b0.q[(k + 1) % 3], a0.q[(k + 1) % 3], a0.q[k]], MAT.thorn, { from: a0.p });
      for (let k = 0; k < spines; k++) { const w = R(s + i * 11 + k * 5 + 40) * TAU, o = add(add([0, 0, 0], a0.u, Math.cos(w)), a0.v, Math.sin(w)), l = 0.7 + a0.r * 3, m0 = lerp(a0.p, b0.p, 0.3 + k * 0.3), g = Math.max(0.12, a0.r * 0.6); face([add(add(m0, a0.d, -g), o, a0.r * 0.6), add(add(m0, o, a0.r + l), a0.d, l * 0.45), add(add(m0, a0.d, g), o, a0.r * 0.6)], (i + k) % 3 ? MAT.thornTip : MAT.boneDk); }
    }
  }
  const tyre = (Fr, r = 0.55, w = 0.32) => lathe(by(Fr, 0, 0, -w / 2), [[r * 0.86, 0], [r, w * 0.2], [r, w * 0.8], [r * 0.86, w]], 8, MAT.rubber, { cap: MAT.black });
  function tyres(x, y, n, s = 0, z = 0) { for (let i = 0; i < n; i++) lathe(at(x + (R(s + i) - 0.5) * 0.24, y + (R(s + i + 20) - 0.5) * 0.24, z + i * 0.3, i), [[0.5, 0], [0.56, 0.06], [0.56, 0.24], [0.5, 0.3]], 8, MAT.rubber, { cap: i === n - 1 ? MAT.socket : null }); }

  // ── BONE ──
  // A bent tube through `pts`, `rs` its radius at each, `n` sides. `mat` may be a function of the length along it.
  function tube(pts, rs, n, mat, o = {}) {
    if (!mesh) return;
    const N = pts.length - 1, ring = pts.map((p, i) => {
      const d = unit(sub(pts[Math.min(N, i + 1)], pts[Math.max(0, i - 1)])), u = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(d, u);
      return Array.from({ length: n }, (_, k) => { const t = k / n * TAU; return add(add(p, u, Math.cos(t) * rs[i]), v, Math.sin(t) * rs[i]); });
    });
    for (let i = 0; i < N; i++) for (let k = 0; k < n; k++) { const q = (k + 1) % n; face([ring[i + 1][k], ring[i + 1][q], ring[i][q], ring[i][k]], typeof mat === 'function' ? mat(i / N) : mat, { from: lerp(pts[i], pts[i + 1], 0.5), even: 1, ...o }); }
  }
  // A skull `s` metres across, looking along the frame's +y with its jaw hanging. `horns` 0 none, 1 steer, 2 tusks up,
  // 3 the form's own. `eye` is what's at the back of the sockets. `o.form` is one of SKULL_FORMS.
  // `o.jaw: 0` leaves the lower jaw off, for one a door goes in under.
  const TONE = { bone: MAT.skull, stain: MAT.stain, dark: MAT.pit };
  function skull(Fr, s, horns = 0, eye = MAT.socket, o = {}) {
    if (!mesh) return;
    const form = SKULL_FORMS[o.form || 'person'], S = form.pts, jaw = o.jaw !== 0;
    const h = s / 2, big = s >= 1.4, small = s < 0.5, key = 300 + Math.round((Fr.o[0] * 7 + Fr.o[1] * 13 + Fr.o[2] * 5) * 4);
    const at3 = (q, k = 1) => P(Fr, q[0] * h * k, q[1] * h, q[2] * h), core = P(Fr, 0, 0, h * 0.6);
    for (const k of [-1, 1]) {
      const f = (names, mat, x = {}) => { const Q = names.map((a) => S[a]); face(Q.map((q) => at3(q, k)), mat, { from: core, even: 1, shade: Q.map((q) => q[3]), ...x }); };
      for (const [tone, ...names] of SKULL_FACES) f(names, TONE[tone]);
      if (jaw) { for (const [tone, ...names] of JAW_FACES) f(names, tone === 'dark' ? MAT.socket : TONE[tone]); if (!small) f(['jt', 'jn', 'jd'], MAT.pit, { n: Fr.Z }); }
      // the socket: a pit with walls, never a patch of black on the front
      const rim = SOCKET_RIM.map((a) => S[a]), c = mid(rim), deep = rim.map((q) => [c[0] + (q[0] - c[0]) * 0.6, c[1] + (q[1] - c[1]) * 0.4 - form.pit, c[2] + (q[2] - c[2]) * 0.6 + 0.02]);
      if (small) face(rim.map((q) => at3([q[0], q[1] - 0.06, q[2]], k)), MAT.socket, { n: Fr.Y });
      else {
        for (let i = 0; i < 6; i++) { const q = (i + 1) % 6, W4 = [rim[i], rim[q], deep[q], deep[i]].map((v) => at3(v, k)), m0 = mid(W4); face(W4, MAT.pit, { from: add(m0, sub(m0, at3(c, k))), even: 1, shade: [0.8, 0.8, 0.22, 0.22] }); }
        face(deep.map((q) => at3(q, k)), MAT.socket, { n: Fr.Y, dark: 0.4 });
        // a coal at the back of it, no bigger than a coal: filled to the rim it's a cartoon's eye
        if (eye.glow) { const e = mid(deep); face(deep.map((q, i) => at3([e[0] - 0.02 + (q[0] - e[0]) * (i % 2 ? 0.3 : 0.42), e[1] + 0.03, e[2] + (q[2] - e[2]) * (i % 2 ? 0.42 : 0.3)], k)), eye, { n: Fr.Y }); }
      }
      // the nose: a hole up into it
      if (small) f(['nc', 'nt', 'no', 'nb'], MAT.socket, { n: Fr.Y });
      else for (const [a, b] of [['nc', 'nt'], ['nt', 'no'], ['no', 'nb']]) face([at3(S[a], k), at3(S[b], k), at3(form.nose, k)], MAT.socket, { n: Fr.Y, dark: 0.5 });
      // teeth, long and no two alike, one in seven gone
      const tooth = (u, v, w, len, wide, i) => {
        if (R(key + i + k * 31) < 0.14 && len < form.fang) return;
        const L = len * (0.75 + 0.5 * R(key + i * 3 + k * 17)), a = (R(key + i * 5 + k) - 0.5) * 0.08;
        if (big) { const p = at3([u, v, w], k), q = at3([u + a, v + 0.05, w - L], k); lathe(along(p, q), [[wide * h * 0.6, 0], [wide * h * 0.5, Math.abs(L) * h * 0.55], [wide * h * 0.1, Math.abs(L) * h]], 3, MAT.tooth); } else face([[u - wide / 2, v + 0.02, w], [u + wide / 2, v + 0.01, w], [u + a + wide * 0.16, v + 0.05, w - L], [u + a - wide * 0.16, v + 0.05, w - L]].map((q) => at3(q, k)), MAT.tooth, { n: Fr.Y, even: 1 });
      };
      const fang = horns ? form.fang * 1.5 : form.fang, last = form.lower[form.lower.length - 1][1], front = form.lower[0][1];
      form.upper.forEach(([u, v, l, w], i) => { if (!small || i < 3) tooth(u, v, form.gumUp, l === 'F' ? fang : l, w, i); });
      if (jaw) form.lower.forEach(([u, v, l, w], i) => { if (!small || i < 2) tooth(u, v, form.gumLow + (form.lowRise || 0) * (front - v) / (front - last), -(l === 'F' ? fang * 0.7 : l), w, i + 9); });
    }
    // nothing behind the teeth but the dark
    const [tw, ty, tz, tw1, tz1] = form.throat;
    if (jaw) quad(Fr, [[-tw, ty, tz], [tw, ty, tz], [tw1, ty, tz1], [-tw1, ty, tz1]].map((q) => q.map((v) => v * h)), MAT.socket, { n: Fr.Y, dark: 0.5 });
    if (!small) {
      // it was hit, once: a crack back over the dome, and on some a hole in the temple
      const k = R(key + 60) < 0.5 ? -1 : 1, on = (a, b, t) => lerp(S[a], S[b], t), C = [on('fc', 'fs', 0.62), lerp(on('fc', 'fs', 0.3), on('cr', 'cs', 0.3), 0.45), on('cr', 'cs', 0.62), lerp(on('cr', 'cs', 0.3), on('bk', 'bs', 0.3), 0.4), on('bk', 'bs', 0.55)].map((q) => [q[0], q[1], q[2] + 0.035]);
      for (let i = 0; i < 4; i++) { const w = 0.05 - i * 0.009; face([[C[i][0] - w, C[i][1], C[i][2]], [C[i][0] + w, C[i][1], C[i][2]], [C[i + 1][0] + w * 0.7, C[i + 1][1], C[i + 1][2]], [C[i + 1][0] - w * 0.7, C[i + 1][1], C[i + 1][2]]].map((q) => at3(q, k)), MAT.socket, { from: core }); }
      if (!o.form && R(key + 61) < 0.45) face([[0.62, 0.42, 1.3], [0.76, 0.3, 1.16], [0.8, 0.02, 1.14], [0.7, -0.08, 1.3], [0.56, 0.12, 1.44]].map((q) => at3([q[0] * 1.03, q[1], q[2] * 1.015], -k)), MAT.socket, { from: core });
    }
    if (!horns) return;
    const [A, B, C, D] = horns === 3 ? form.horns : horns === 1 ? [[0.46, -0.12, 1.12], [1.7, -0.25, 0.92], [2.7, 0.15, 1.5], [2.5, 0.6, 3]] : [[0.42, 0, 1.16], [1.35, 0.35, 1.6], [1.75, 1.35, 2.3], [1.1, 1.25, 3.6]], N = big ? 8 : 5;
    for (const k of [-1, 1]) {
      const len = 0.86 + 0.24 * R(key + 70 + k), pts = [], rs = [];
      for (let i = 0; i <= N; i++) { const t = i / N * len, q = 1 - t; pts.push(at3([0, 1, 2].map((a) => q * q * q * A[a] + 3 * q * q * t * B[a] + 3 * q * t * t * C[a] + t * t * t * D[a]), k)); rs.push(h * (0.29 * (1 - i / N) + 0.012) * (i % 2 ? 0.88 : 1.06)); }
      tube(pts, rs, big ? 6 : 4, (t) => (t > 0.6 ? MAT.hornTip : MAT.horn));
    }
  }
  // What's left of somebody in a cage `r` across the corners and `h` high, sitting how they stopped. Bones and nothing
  // else. `k` is their size, `which` one of POSES, `b(side, z)` a bar beside them, for a hand that's still round it.
  function skeleton(Fr, r, h, k, which, key) {
    if (!mesh) return;
    const flip = R(key + 1) < 0.5 ? -1 : 1, Q = POSES[which]({ bar: (side, z) => [side * r / 2 / k, r * 0.866 / k, z], front: r * 0.866 / k - 0.476, top: h / k });
    const at3 = (q) => P(Fr, q[0] * k * flip, q[1] * k, q[2] * k), J = Object.fromEntries(Object.entries(Q).filter(([, v]) => Array.isArray(v)).map(([n, v]) => [n, at3(v)]));
    const mat = (i) => (R(key + 20 + i) < 0.4 ? MAT.stain : MAT.bone), long = (a, b, w, i) => tube([a, lerp(a, b, 0.5), b], [w * 2.3, w * 1.3, w * 2].map((v) => v * k), 3, mat(i));
    // the back, the hips and the shoulders
    tube([J.pel, J.sp, J.ch, J.nk], [0.05, 0.042, 0.046, 0.036].map((v) => v * k), 4, MAT.stain);
    const ax = unit(sub(J.nk, J.sp)), right = unit(sub(J.shR, J.shL)), fwd = unit(cross(ax, right).map((v) => v * flip)), side = unit(sub(right, ax.map((v) => v * dot(right, ax))));
    const hL = add(J.pel, side, -0.1 * k), hR = add(J.pel, side, 0.1 * k);
    for (const q of [hL, hR]) { const o = q === hL ? -1 : 1; face([J.pel, add(add(q, ax, 0.12 * k), side, 0.05 * k * o), add(q, side, 0.04 * k * o), add(q, ax, -0.07 * k)], MAT.bone); face([J.pel, add(q, ax, -0.07 * k), add(add(J.pel, fwd, 0.1 * k), ax, -0.05 * k)], MAT.stain); }
    strip(J.shL, J.ch, 0.065 * k, MAT.bone, fwd); strip(J.shR, J.ch, 0.065 * k, MAT.bone, fwd);
    // ribs: out from the back, round, and in to the breastbone, with one or two let go
    const ribAt = (t, o, w, d, drop) => add(add(add(lerp(J.sp, J.nk, t), side, o * w * k), fwd, d * k), ax, -drop * k);
    for (let i = 0; i < 6; i++) for (const o of [-1, 1]) {
      const t = 0.12 + i * 0.145, w = 0.15 - Math.abs(i - 2) * 0.012, broke = R(key + 40 + i * 2 + o) < 0.16;
      strip(ribAt(t, 0, 0, 0, 0), ribAt(t, o, w * 0.86, 0.015, 0.015), 0.042 * k, MAT.bone, ax); strip(ribAt(t, o, w * 0.86, 0.015, 0.015), ribAt(t, o, w, 0.1, 0.05), 0.042 * k, MAT.bone, ax);
      if (!broke) strip(ribAt(t, o, w, 0.1, 0.05), ribAt(t, o, 0.03, 0.185, 0.09), 0.038 * k, MAT.stain, ax);
    }
    strip(ribAt(0.2, 0, 0, 0.19, 0.09), ribAt(0.86, 0, 0, 0.18, 0.09), 0.05 * k, MAT.bone, side);
    // arms and legs, and the hands and feet as what's left of the fingers
    const claw = (a, b, n, len, i) => { const d = unit(sub(b, a)), u = unit(cross(d, Math.abs(d[2]) > 0.8 ? [0, 1, 0] : [0, 0, 1])), v = cross(d, u); for (let q = 0; q < n; q++) { const w = (q - (n - 1) / 2) * 0.32, e = add(add(add(b, d, len * 0.6 * k), u, w * len * k), v, -0.2 * len * k); strip(b, e, 0.03 * k, MAT.bone, v); strip(e, add(add(e, d, len * 0.36 * k), v, -0.34 * len * k), 0.022 * k, mat(i + q), v); } };
    long(J.shL, J.eL, 0.02, 1); long(J.eL, J.wL, 0.017, 2); long(J.shR, J.eR, 0.02, 3); long(J.eR, J.wR, 0.017, 4); claw(J.eL, J.wL, 3, 0.15, 60); claw(J.eR, J.wR, 3, 0.15, 65);
    long(hL, J.kL, 0.026, 5); long(J.kL, J.aL, 0.022, 6); long(hR, J.kR, 0.026, 7); long(J.kR, J.aR, 0.022, 8);
    const toes = Q.toes ? unit(sub(at3(Q.toes), at3([0, 0, 0]))) : fwd; for (const b of [J.aL, J.aR]) strip(b, add(b, toes, 0.15 * k), 0.06 * k, MAT.stain);
    // the head, turned how it fell
    const [yaw, nod, roll] = Q.head; let H = by(Fr, 0, 0, 0); H = { ...H, o: J.sk }; H = tip(H, 'Z', yaw * flip); H = tip(H, 'X', nod); H = tip(H, 'Y', roll * flip); skull(H, 0.34 * k);
    // a rag still on some of them, and the irons on whoever was hung up
    if (R(key + 3) < 0.6) rag(ribAt(0.02, -1, 0.16, 0.05, 0), ribAt(0.02, 1, 0.16, 0.05, 0), 0.26 * k, key + 5, R(key + 4) < 0.7 ? MAT.hideDk : MAT.rag, 3);
    if (Q.irons) for (const w of [J.wL, J.wR]) { chain(w, add(w, [0, 0, 0.2 * k]), 0, MAT.black, 0.07); lathe(at(w[0], w[1], w[2] - 0.03 * k), [[0.045 * k, 0], [0.045 * k, 0.05 * k]], 5, MAT.iron); }
  }
  // A row of ribs standing out of the ground or a hull, curving over: `n` pairs, `h` high, `w` between the feet.
  function ribs(Fr, n, gap, w, h, r = 0.16, mat = MAT.bone) {
    if (!mesh) return;
    for (let i = 0; i < n; i++) for (const k of [-1, 1]) {
      const g = 1 - 0.3 * Math.abs(i / Math.max(1, n - 1) - 0.5) * 2, Q = [[k * w / 2, 0, 0], [k * w * 0.62, 0, h * 0.42 * g], [k * w * 0.46, 0, h * 0.8 * g], [k * w * 0.1, 0, h * g]].map((q) => P(Fr, q[0], i * gap, q[2]));
      for (let j = 0; j < 3; j++) bar(Q[j], Q[j + 1], r * (1 - j * 0.22), mat, 4, r * (0.8 - j * 0.24));
    }
  }

  // ── WRECKS ── each in its own frame: x its length, y its width, z up, standing on w = 0.
  // `face: 1` or `-1` is one built into a wall: only that flank shows, so the other and its wheels aren't drawn.
  const flank = (o) => (o.face ? [o.face] : [-1, 1]), nearHalf = (o) => (o.face ? (i, n) => Math.cos((i + 0.5) / n * TAU) * o.face > -0.35 : null);
  // A bus. Windows gone, some plated over.
  function bus(Fr, s = 0, o = {}) {
    const L = (o.len || 11.2) / 2, H = 3, V = 1.25, paint = o.paint || PAINTS[Math.floor(R(s) * PAINTS.length)], roof = R(s + 1) < 0.5 ? MAT.deep : paint;
    solid(Fr, -L, L, -V, V, 0.45, H, { y: MAT.deep, Y: MAT.deep, t: roof, b: MAT.black, x: paint, X: paint }, { dark: o.dark, skip: o.face ? (o.face > 0 ? 'y' : 'Y') : '' });
    if (!mesh) return;
    const e = 0.03;
    for (const k of flank(o)) {
      const v = k * (V + e), n = { n: Fr.Y.map((q) => q * k) };
      quad(Fr, [[-L, v, 1.42], [L, v, 1.42], [L, v, 0.72], [-L, v, 0.72]], paint, n);
      quad(Fr, [[-L, v, H], [L, v, H], [L, v, 2.46], [-L, v, 2.46]], paint, n);
      for (let i = 0; i < 6; i++) { const u0 = -L + 0.4 + i * (2 * L - 0.8) / 6, u1 = u0 + (2 * L - 0.8) / 6 - 0.26, q = R(s + 10 + i + k * 7); quad(Fr, [[u0, v, 2.4], [u1, v, 2.4], [u1, v, 1.5], [u0, v, 1.5]], q < 0.55 ? MAT.socket : q < 0.8 ? MAT.rust : MAT.iron, n); }
      for (const u of [-L * 0.62, L * 0.58]) quad(Fr, [[u - 0.6, v * 1.01, 1.05], [u + 0.6, v * 1.01, 1.05], [u + 0.7, v * 1.01, 0.45], [u - 0.7, v * 1.01, 0.45]], MAT.socket, n);
    }
    if (!o.face) for (const v of [-0.55, 0.55]) quad(Fr, [[-L, v - 0.12, 0.42], [L, v - 0.12, 0.42], [L, v + 0.12, 0.42], [-L, v + 0.12, 0.42]], MAT.rust, { n: Fr.Z.map((q) => -q) });
    if (!o.face) for (const u of [-L * 0.62, L * 0.58]) for (const v of [-0.95, 0.95]) lathe({ o: P(Fr, u, v, 0.45), X: Fr.X, Y: Fr.Z, Z: Fr.Y }, [[0.5, -0.14], [0.5, 0.14]], 6, MAT.rubber, { cap: MAT.iron });
    const f = { n: Fr.X };
    quad(Fr, [[L + e, -1.05, 2.6], [L + e, 1.05, 2.6], [L + e, 1.1, 1.55], [L + e, -1.1, 1.55]], MAT.socket, f);
    for (const k of [-1, 1]) quad(Fr, [[L + e, k * 0.62, 1.2], [L + e, k * 1.02, 1.2], [L + e, k * 1.02, 0.85], [L + e, k * 0.62, 0.85]], o.eyes || MAT.black, f);
    quad(Fr, [[L + e, -0.5, 1.15], [L + e, 0.5, 1.15], [L + e, 0.4, 0.7], [L + e, -0.4, 0.7]], MAT.iron, f);
  }
  // A freight container, corrugated, one end hanging open when `open`.
  function container(Fr, s = 0, o = {}) {
    const L = (o.len || 6.06) / 2, V = 1.22, H = 2.59, skin = o.skin || BOXES[Math.floor(R(s) * BOXES.length)];
    solid(Fr, -L, L, -V, V, 0, H, { _: skin, t: skin, b: MAT.black }, { dark: o.dark, skip: o.face ? (o.face > 0 ? 'y' : 'Y') : '' });
    if (!mesh) return;
    const e = 0.03;
    for (const k of flank(o)) { for (const w of [0, H - 0.16]) quad(Fr, [[-L, k * (V + e), w + 0.16], [L, k * (V + e), w + 0.16], [L, k * (V + e), w], [-L, k * (V + e), w]], MAT.deep, { n: Fr.Y.map((q) => q * k) });
      if (R(s + 3 + k) < 0.6) { const u = (R(s + 5 + k) - 0.5) * L; quad(Fr, [[u - 0.7, k * (V + e), 1.9], [u + 0.8, k * (V + e), 2.05], [u + 0.7, k * (V + e), 0.7], [u - 0.8, k * (V + e), 0.6]], R(s + 6 + k) < 0.5 ? MAT.iron : MAT.rust, { n: Fr.Y.map((q) => q * k) }); } }
    if (o.open) {
      quad(Fr, [[L + e, -V + 0.1, H - 0.1], [L + e, V - 0.1, H - 0.1], [L + e, V - 0.1, 0.1], [L + e, -V + 0.1, 0.1]], MAT.socket, { n: Fr.X });
      for (const k of [-1, 1]) quad(Fr, [[L, k * V, H], [L + 1.0, k * (V + 0.7), H], [L + 1.0, k * (V + 0.7), 0], [L, k * V, 0]], MAT.rust);
    } else for (const v of [-0.7, -0.25, 0.25, 0.7]) quad(Fr, [[L + e, v - 0.04, H - 0.1], [L + e, v + 0.04, H - 0.1], [L + e, v + 0.04, 0.1], [L + e, v - 0.04, 0.1]], MAT.iron, { n: Fr.X });
  }
  // A car. `flat` is how far it's been crushed, 1 whole.
  function car(Fr, s = 0, o = {}) {
    const f = o.flat || 1, paint = o.paint || PAINTS[Math.floor(R(s) * PAINTS.length)], L = 2.15, V = 0.86, w0 = 0.32 * f, w1 = 0.95 * f, w2 = 1.46 * f;
    solid(Fr, -L, L, -V, V, w0, w1, { _: paint, b: MAT.black, t: paint }, { dark: o.dark });
    if (!mesh) return;
    hex(Fr, [[-1.35, -V * 0.96, w1], [0.75, -V * 0.96, w1], [0.75, V * 0.96, w1], [-1.35, V * 0.96, w1], [-0.95, -V * 0.72, w2], [0.2, -V * 0.72, w2], [0.2, V * 0.72, w2], [-0.95, V * 0.72, w2]], { _: MAT.socket, t: paint }, { skip: 'b', dark: o.dark });
    for (const k of [-1, 1]) {
      for (const u of [-1.35, 1.32]) quad(Fr, [[u - 0.36, k * (V + 0.02), w0 + 0.42 * f], [u + 0.36, k * (V + 0.02), w0 + 0.42 * f], [u + 0.42, k * (V + 0.02), w0 - 0.1], [u - 0.42, k * (V + 0.02), w0 - 0.1]], MAT.socket, { n: Fr.Y.map((q) => q * k) });
      quad(Fr, [[L + 0.02, k * 0.42, w1 - 0.1 * f], [L + 0.02, k * 0.78, w1 - 0.1 * f], [L + 0.02, k * 0.78, w1 - 0.32 * f], [L + 0.02, k * 0.42, w1 - 0.32 * f]], MAT.socket, { n: Fr.X });
    }
  }
  // A crushed car: a slab with its colours squeezed out of it.
  function slab(Fr, s = 0, o = {}) {
    const L = (o.len || 4.1) / 2, V = 0.95, H = o.h || 0.72;
    solid(Fr, -L, L, -V, V, 0, H, { _: MAT.crush, t: MAT.crush, b: MAT.black }, { dark: o.dark });
    if (mesh) for (const k of [-1, 1]) quad(Fr, [[-L * 0.9, k * (V + 0.03), H * 0.78], [L * (R(s) - 0.2), k * (V + 0.03), H * 0.72], [L * (R(s) - 0.1), k * (V + 0.03), H * 0.32], [-L * 0.95, k * (V + 0.03), H * 0.26]], PAINTS[Math.floor(R(s + 1) * PAINTS.length)], { n: Fr.Y.map((q) => q * k) });
  }
  const slabs = (x, y, rot, n, s = 0, z = 0) => { for (let i = 0; i < n; i++) slab(at(x + (R(s + i) - 0.5) * 0.5, y + (R(s + i + 30) - 0.5) * 0.5, z + i * 0.74, rot + (R(s + i + 60) - 0.5) * 0.34), s + i * 5); return z + n * 0.74; };
  // A lorry's cab, nose along +x, its lamps for eyes and its grille for teeth.
  function cab(Fr, s = 0, o = {}) {
    const paint = o.paint || PAINTS[Math.floor(R(s) * PAINTS.length)], eye = o.eyes || MAT.socket;
    solid(Fr, -1.5, 0.6, -1.2, 1.2, 0.5, 3.1, { _: paint, b: MAT.black, t: MAT.deep }, { dark: o.dark });
    solid(Fr, 0.6, 2.7, -0.92, 0.92, 0.5, 1.95, { _: paint, b: MAT.black }, { dark: o.dark });
    if (!mesh) return;
    const X = { n: Fr.X };
    for (const k of [-1, 1]) {
      // a cab built into something keeps its face and loses its wheels
      quad(Fr, [[0.63, k * 0.08, 2.85], [0.63, k * 1.05, 2.85], [0.63, k * 1.08, 2.08], [0.63, k * 0.08, 2.08]], MAT.socket, X);
      quad(Fr, [[2.73, k * 0.46, 1.62], [2.73, k * 0.86, 1.78], [2.73, k * 0.86, 1.3], [2.73, k * 0.46, 1.3]], eye, X);
      quad(Fr, [[-0.9, k * 1.23, 2.75], [0.3, k * 1.23, 2.75], [0.3, k * 1.23, 1.95], [-0.9, k * 1.23, 1.95]], MAT.socket, { n: Fr.Y.map((q) => q * k) });
      if (o.lite) continue;
      lathe(by(Fr, -1.62, k * 1.05, 0.9), [[0.11, 0], [0.11, 2.7], [0.18, 2.9]], 6, MAT.chrome, { cap: MAT.socket });
      lathe(tip(by(Fr, 1.75, k * 1.06, 0.5), 'X', Math.PI / 2), [[0.52, -0.16], [0.52, 0.16]], 8, MAT.rubber, { cap: MAT.iron, foot: MAT.iron });
    }
    quad(Fr, [[2.72, -0.42, 1.8], [2.72, 0.42, 1.8], [2.72, 0.42, 0.78], [2.72, -0.42, 0.78]], MAT.socket, X);
    for (let i = -2; i <= 2; i++) quad(Fr, [[2.76, i * 0.17 - 0.05, 1.78], [2.76, i * 0.17 + 0.05, 1.78], [2.78, i * 0.17 + 0.02, 0.9], [2.78, i * 0.17 - 0.02, 0.9]], MAT.bone, X);
    box(Fr, 2.7, 2.95, -1.2, 1.2, 0.42, 0.74, MAT.iron);
    if (!o.lite) for (let i = -2; i <= 2; i++) spike(P(Fr, 2.95, i * 0.5, 0.58), add(Fr.X, Fr.Z, 0.35), 0.75, 0.12, MAT.iron);
  }
  // A tank barrel lying along x, `r` its radius, saddled in rusted hoops.
  function tanker(Fr, L = 9, r = 1.25, s = 0, o = {}) {
    const lie = { o: P(Fr, -L / 2, 0, r + (o.up || 0)), X: Fr.Y, Y: Fr.Z, Z: Fr.X }, skin = o.skin || MAT.cream;
    lathe(lie, [[r * 0.66, 0], [r, 0.45], [r, L - 0.45], [r * 0.66, L]], 10, (j, i) => (R(s + j * 3 + i) < 0.28 ? MAT.rust : i > 1 && i < 4 ? MAT.deep : skin), { mass: true, cap: MAT.deep, foot: MAT.deep, pal: 'ty_sw_tank', only: nearHalf(o) });
    if (mesh) for (const t of [0.26, 0.74]) lathe({ ...lie, o: P(lie, 0, 0, L * t - 0.16) }, [[r + 0.06, 0], [r + 0.06, 0.32]], 10, MAT.iron, { only: nearHalf(o) });
  }
  // An airliner's barrel along x, `n` sides, windows down both flanks and the skin torn off in sheets.
  function fuselage(Fr, L, r, s = 0, o = {}) {
    const n = o.n || 12, segs = o.segs || Math.max(2, Math.round(L / 4.5)), lie = { o: P(Fr, -L / 2, 0, o.up == null ? r : o.up), X: Fr.Y, Y: Fr.Z, Z: Fr.X };
    const r1 = o.r1 == null ? r : o.r1, prof = Array.from({ length: segs + 1 }, (_, i) => [r + (r1 - r) * Math.max(0, i / segs - (o.keep || 0)) / (1 - (o.keep || 0)), L * i / segs]);
    lathe(lie, prof, n, (j, i) => { const q = R(s + j * 13 + i); return q < 0.1 ? MAT.socket : q < 0.3 ? MAT.rust : q < 0.42 ? MAT.skinDk : i === 0 || i === n / 2 - 1 ? (o.band || MAT.oxide) : MAT.skin; }, { mass: o.mass !== false, cap: MAT.socket, foot: MAT.socket, pal: 'ty_sw_hull', only: nearHalf(o) });
    if (!mesh) return;
    for (const k of flank(o)) for (let i = 0; i < Math.floor(L / 1.5); i++) { const t = (i + 0.6) * 1.5, u = Math.min(1, t / L), rr = (r + (r1 - r) * Math.max(0, u - (o.keep || 0)) / (1 - (o.keep || 0))) * 1.005; if (R(s + 200 + i + k) < 0.75) quad(lie, [[k * rr, -0.02 * r, t - 0.2], [k * rr, 0.24 * r, t - 0.2], [k * rr, 0.24 * r, t + 0.2], [k * rr, -0.02 * r, t + 0.2]], MAT.socket, { n: lie.X.map((v) => v * k) }); }
    if (o.torn !== 0) for (let i = 0; i < n; i++) { const a0 = i / n * TAU, a1 = (i + 1) / n * TAU, am = (a0 + a1) / 2, d = 0.5 + R(s + 300 + i) * 1.3; face([P(lie, Math.cos(a0) * r1, Math.sin(a0) * r1, L), P(lie, Math.cos(a1) * r1, Math.sin(a1) * r1, L), P(lie, Math.cos(am) * r1 * 1.12, Math.sin(am) * r1 * 1.12, L + d)], MAT.skinDk); }
  }
  // An aerofoil from its root to its tip along x: chords c0 and c1 along y, thickness t. A wing, a fin, a blade.
  function wing(Fr, span, c0, c1, t, mats = MAT.skin, sweep = 0, o = {}) {
    hex(Fr, [[0, -c0 / 2, -t / 2], [span, sweep - c1 / 2, -t / 5], [span, sweep + c1 / 2, -t / 5], [0, c0 / 2, -t / 2], [0, -c0 / 2, t / 2], [span, sweep - c1 / 2, t / 5], [span, sweep + c1 / 2, t / 5], [0, c0 / 2, t / 2]], mats, o);
    if (mesh) for (const k of [-1, 1]) quad(Fr, [[span * 0.12, c0 * 0.16, k * (t / 2 + 0.03)], [span * 0.8, sweep * 0.8 + c1 * 0.2, k * (t / 4 + 0.05)], [span * 0.8, sweep * 0.8 + c1 * 0.42, k * (t / 4 + 0.05)], [span * 0.12, c0 * 0.36, k * (t / 2 + 0.03)]], MAT.rust, { n: Fr.Z.map((v) => v * k) });
  }
  // A jet engine up its frame's z: the lip, the fan and the spinner. `lit` puts fire down it.
  function engine(Fr, r = 1.2, L = 3.4, o = {}) {
    lathe(Fr, [[r * 0.72, 0], [r * 0.98, L * 0.3], [r * 1.06, L * 0.82], [r, L]], 12, (j, i) => (R(500 + j * 5 + i) < 0.3 ? MAT.rust : MAT.skinDk), { mass: o.mass !== false, pal: 'ty_sw_hull', foot: MAT.black });
    if (!mesh) return;
    lathe(Fr, [[r * 0.98, L * 0.98], [r * 0.9, L * 0.9]], 12, MAT.chrome); lathe(by(Fr, 0, 0, L * 0.86), [[r * 0.9, 0], [r * 0.9, 0.02]], 12, MAT.socket, { cap: o.lit ? MAT.ember : MAT.socket });
    for (let i = 0; i < 9; i++) { const w = i / 9 * TAU, v = w + 0.34; quad(by(Fr, 0, 0, L * 0.9), [[Math.cos(w) * r * 0.2, Math.sin(w) * r * 0.2, 0], [Math.cos(w) * r * 0.88, Math.sin(w) * r * 0.88, 0.05], [Math.cos(v) * r * 0.88, Math.sin(v) * r * 0.88, 0.16], [Math.cos(v) * r * 0.2, Math.sin(v) * r * 0.2, 0.05]], MAT.iron); }
    lathe(by(Fr, 0, 0, L * 0.88), [[r * 0.24, 0], [r * 0.16, r * 0.3], [0, r * 0.5]], 6, MAT.chrome);
  }
  // A cage big enough for a man, hung or stood, its floor on w = 0. There's a skeleton in it unless
  // `bones` is 0: `pose` is how it sits and `turn` which of the six sides it faces, both off its place if they're not
  // given, so no two near each other match. One too small for a man has a skull in it.
  function cage(Fr, w = 1.1, h = 2.1, o = {}) {
    if (!mesh) return;
    const n = 6, r = w / 2, mat = o.mat || MAT.black, p = (i, z, k = 1) => { const t = i / n * TAU; return P(Fr, Math.cos(t) * r * k, Math.sin(t) * r * k, z); };
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n * TAU, out = add(add([0, 0, 0], Fr.X, Math.cos(t)), Fr.Y, Math.sin(t));
      strip(p(i, 0), p(i, h), 0.075, mat, out); strip(p(i, h), P(Fr, 0, 0, h + r * 0.7), 0.075, mat, out);
      for (const z of [h * 0.62, h]) strip(p(i, z), p(i + 1, z), 0.1, mat, out);   // clear of whoever's sat on the floor and of a face at the bars
    }
    lathe(Fr, [[r, -0.1], [r, 0.06]], n, MAT.rust, { cap: MAT.deep, ph: -Math.PI / n });
    if (o.bones ?? 1) { const key = 700 + Math.round(Math.abs(Fr.o[0] * 17 + Fr.o[1] * 29 + Fr.o[2] * 11) * 3); if (w < 1) return skull(tip(by(Fr, 0, 0, 0.32), 'Z', (R(key) - 0.5) * 1.6), 0.34); skeleton(tip(by(Fr, 0, 0, 0.06), 'Z', (o.turn ?? Math.floor(R(key) * n)) / n * TAU), r, h, Math.min(1.25, h / 2, w / 1.05), o.pose == null ? Math.floor(R(key + 2) * POSES.length) : o.pose, key); }
  }
  // A cage on a chain from `p`, `d` metres down.
  const hung = (p, d, w, h, o) => { chain(p, add(p, [0, 0, -d + h + w * 0.35]), 0, MAT.black, 0.5); cage(at(p[0], p[1], p[2] - d, o && o.rot || 0), w, h, o); };
  // A drum with a fire in it. The fire is `fires`' business; this is what it stands in.
  const brazier = (x, y, z = 0, r = 0.42, h = 0.95) => { lathe(at(x, y, z), [[r, 0], [r * 1.02, h * 0.5], [r, h]], 6, (j, i) => ((i + j) % 3 === 0 ? MAT.coal : MAT.deep), { cap: MAT.ember }); };
  // Rags on a line, or a hide laced over a frame: a ragged-edged sheet seen from both sides.
  function rag(p, q, drop, s = 0, mat = MAT.rag, n = 4) {
    if (!mesh) return;
    for (let i = 0; i < n; i++) { const a0 = lerp(p, q, (i + 0.08) / n), b0 = lerp(p, q, (i + 0.92) / n), d = drop * (0.55 + R(s + i) * 0.45), e = drop * (0.55 + R(s + i + 9) * 0.45), w = (R(s + i + 18) - 0.5) * 0.3; face([a0, b0, add(b0, [w, w, -e]), add(lerp(a0, b0, 0.5), [w, -w, -d * 1.15]), add(a0, [w, w, -d])], mat); }
  }
  const hide = (Fr, pts, mat = MAT.hide) => { if (mesh) { quad(Fr, pts, mat); } };
  // Spikes along a line, leaning `dir`, each its own length.
  const spikes = (p, q, n, dir, len, r = 0.12, s = 0, mat = MAT.iron) => { if (mesh) for (let i = 0; i < n; i++) spike(lerp(p, q, (i + 0.5) / n), add(dir, [(R(s + i) - 0.5) * 0.5, (R(s + i + 9) - 0.5) * 0.4, (R(s + i + 19) - 0.5) * 0.4]), len * (0.7 + R(s + i + 29) * 0.6), r * 1.25, mat, 3); };
  // Sheets of whatever, bolted flat on a wall in the plane y = `y`: `n` of them over x0..x1, z0..z1, none square.
  const patch = (Fr, x0, x1, y, z0, z1, n, s = 0) => { if (mesh) for (let i = 0; i < n; i++) { const u = x0 + (x1 - x0) * (i + 0.5) / n + (R(s + i) - 0.5) * 1.4, w = z0 + (z1 - z0) * R(s + i + 20), a = 0.9 + R(s + i + 40) * 1.3, b = 0.7 + R(s + i + 60) * 1.1, k = (R(s + i + 80) - 0.5) * 0.7, v = y + 0.05 + R(s + i + 90) * 0.3; quad(Fr, [[u - a, v, w + b + k], [u + a * 0.9, v + 0.1, w + b - k], [u + a, v, w - b - k * 0.6], [u - a * 0.8, v + 0.16, w - b + k]], PAINTS[Math.floor(R(s + i + 100) * PAINTS.length)], { n: Fr.Y.map((q) => q * Math.sign(y || 1)) }); } };
  // A ladder up a face.
  const ladder = (p, q, w = 0.5, mat = MAT.wood) => { if (!mesh) return; const d = unit(sub(q, p)), s = unit(cross(d, Math.abs(d[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1])).map((v) => v * w / 2), L = Math.hypot(...sub(q, p)), nn = Math.round(L / 0.6); for (const k of [-1, 1]) strip(add(p, s, k), add(q, s, k), 0.1, mat, [0, 1, 0]); for (let i = 1; i < nn; i++) strip(add(lerp(p, q, i / nn), s), add(lerp(p, q, i / nn), s, -1), 0.09, mat, [0, 1, 0.2]); };
  // A plank deck with a rail of whatever was to hand.
  function deck(Fr, u0, u1, v0, v1, o = {}) {
    if (!mesh) return;
    const n = Math.max(3, Math.round((v1 - v0) / 0.5)), t = 0.1;
    for (let i = 0; i < n; i++) { const a0 = v0 + (v1 - v0) * i / n, b0 = v0 + (v1 - v0) * (i + 1) / n - 0.05, x = (R(i + 800) - 0.5) * 0.5; quad(Fr, [[u0 + x, a0, t], [u1 + x, a0, t], [u1 + x, b0, t], [u0 + x, b0, t]], i % 3 ? MAT.wood : MAT.char, { n: Fr.Z }); }
    quad(Fr, [[u0, v0, -0.1], [u1, v0, -0.1], [u1, v1, -0.1], [u0, v1, -0.1]], MAT.char, { n: Fr.Z.map((v) => -v), dark: 0.6 });
    for (const v of [v0, v1]) quad(Fr, [[u0, v, t], [u1, v, t], [u1, v, -0.12], [u0, v, -0.12]], MAT.wood);
    if (o.rail) for (const v of o.rail === 2 ? [v0, v1] : [v1]) { for (let i = 0; i <= 3; i++) { const u = u0 + (u1 - u0) * i / 3; strip(P(Fr, u, v, 0), P(Fr, u, v, 1.1), 0.1, MAT.iron, Fr.Y); } strip(P(Fr, u0, v, 1.05), P(Fr, u1, v, 1.05), 0.1, MAT.iron, Fr.Z); strip(P(Fr, u0, v, 0.55), P(Fr, u1, v, 0.6), 0.22, MAT.rust, Fr.Y); }
  }
  // The street door's opening on the front wall at y, for ROOM's own leaves (markDoorway): lined, dark, and always filled.
  function door(x, y, w = 1.5, h = 2.4, o = {}) {
    const A = at(x, y, 0, 0), k = w / 2, e = 0.04;
    quad(A, [[-k, e, h], [k, e, h], [k, e, 0], [-k, e, 0]], MAT.socket, { n: [0, 1, 0] });
    for (const s of [-1, 1]) box(A, s * (k + 0.16) - 0.16, s * (k + 0.16) + 0.16, 0, 0.42, 0, h + 0.1, o.jamb || MAT.iron, { skip: 'b' });
    box(A, -k - 0.5, k + 0.5, 0, 0.5, h + 0.05, h + 0.45, o.jamb || MAT.rust);
    markDoorway(F, x * M, (y + e) * M, k * M, 0, h * M);
  }

  function fires(rows) { FIRES = rows; for (const f of rows) if (f[5] !== 0 && !f[4]) brazier(f[0], f[1], f[2] - 0.95, Math.max(0.34, f[3] * 0.46), 0.95); }
  // Black smoke off a big fire.
  const smoke = (x, y, z, o = {}, s = 0) => { if (!drawing) { const [wx, wy] = F(x * M, y * M); drawPlume(ctx, cam, wx, wy, z * M, { col: [26, 22, 21], far: [74, 62, 56], n: 14, rise: 1.5, spread: 0.24, r0: 0.03, life: 11000, a: 0.5, glow: [255, 110, 34], night, ...o }, alpha, now, seed + s); } };
  function done() { if (!drawing && FIRES.length) armLivePart(scrapFlames, 7, [ctx, cam, dx, dy, E, night, alpha, now, FIRES, seed]); }

  return { R, at, P, by, tip, along, face, quad, hex, box, solid, lathe, bar, spike, strip, girder, chain, thorn, tyre, tyres, tube, skull, skeleton, ribs, bus, container, car, slab, slabs, cab, tanker, fuselage, wing, engine, cage, hung, brazier, rag, hide, spikes, ladder, patch, deck, door, fires, smoke, done, mesh, drawing, night };
}
