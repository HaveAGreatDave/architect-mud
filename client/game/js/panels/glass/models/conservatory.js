// The glasshouses on Yarrow Lane: a square hall of glass and chrome on a block of 2 by 2 tiles, its
// walls rising into a cushion of curved glass, with a planted rock, a waterfall and a jungle inside.
//
// Every arm takes drawTypeModelArm's arguments and its prologue locals, in this order:
//   (ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis)
//
// ⚠ ONE ARM, FOUR SLICES A HOUSE. Each tile of a block runs this arm, and the arm draws the whole
//    house in BLOCK COORDINATES (here x east and y south of the house's centre, in tiles, and heights
//    in tiles), keeping only what belongs to its own tile: a face is drawn by the tile its middle is
//    on, a box is cut to the tile. So the slices meet without a seam and each tile's capture holds its
//    own share. The registry rows say which column and row a tile is (`bc`, `br`), which way it faces
//    and which house it belongs to (`variant`): client/shared/glasshouse-plan.js.
// ⚠ IN CONSTANTS, NEVER fh AND h, which are rolled per tile and would step at every joint.
// ⚠ THE FRAME COMES FROM THE ROW, NOT FROM `E`, as in coliseum.js: block coordinates are turned into
//    the local frame by the row's facing, and F turns that to E.
// ⚠ THE PLANTING IS THE HOUSE'S, NOT THE TILE'S. It's placed from the variant, never the tile seed,
//    or each slice would grow a different jungle and they wouldn't meet.
//
// The mass, the ground and the planting (glass/tropical.js, every point held inside the glass by
// `inside`) and the chrome over the glass are mesh. The glass itself is film on the live pass
// (emitPane), drawn after the world, so it's there near to and gone from the mesh and from Lite: far
// off the house is a chrome frame over a jungle.
// ⚠ THE GLASS IS NO MASS. Collision and shadows see the house as the boxes pushed under SHAPE_SINK.
//    Each slice keeps chrome mass up near its roof (a corner pier, a strut to the halo), or gl:mesh
//    finds the diagrid standing off the building.
// ⚠ NO FACE EXISTS BY NIGHT ONLY: the night mesh pairs with the day one face for face.
// ⚠ NOTHING MOVES. A moving waterfall would make the house animated for Lite.
import {
  DECO_PULL, DETAIL_LIFT, SHAPE_SINK, clamp, draw3DBoxAt, drawFacetDrum, emitFlat, emitLightRunner, emitPane,
  faceYaw, flatsDropped, glowPool, hfChrome, massDropped, rgb,
} from '../../windshield.js';
import { banana, bromeliad, broadleafTree, drift, leafMass, liana, palm, rnd, rock, treeFern, tuft, vine } from '../tropical.js';

const add3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const mix = (a, b, k) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k);
const cl = (c) => c.map((v) => Math.round(clamp(v, 0, 255)));
const FACING = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };

// ── THE HOUSE, IN TILES ─────────────────────────────────────────────────────────────────────
// A superellipse in plan (a square with soft corners), `A` from the centre to a side. The walls are
// glass from the plinth to ZW; the roof rises from there to ZC as a quarter ellipse, so it leaves the
// wall vertically and the two read as one smooth surface. A chrome halo floats over the crown.
const C = 1, A = 0.84, SQ = 5;
const ZB = 0.035, ZW = 0.46, ZC = 1.0, HALO_S = 0.45, HALO_Z = 1.08;
const N = 64;                               // points round the plan
const WALL_BANDS = 4, ROOF_BANDS = 9;
const WALK_R = 0.80, WALK_Z = 0.30;         // the raised walkway round the inside
// The plan's point at angle th, `s` of the full size, as [x, y] from the centre.
const sgnPow = (v, p) => Math.sign(v) * Math.pow(Math.abs(v), p);
const planAt = (th, s = 1) => [A * s * sgnPow(Math.cos(th), 2 / SQ), A * s * sgnPow(Math.sin(th), 2 / SQ)];
// How far out a point is, as a share of the plan (1 on the wall).
const rho = (x, y) => Math.pow(Math.pow(Math.abs(x) / A, SQ) + Math.pow(Math.abs(y) / A, SQ), 1 / SQ);
// The roof: its size at height z, as a share of the plan, and its height over a ring of size s.
const roofS = (z) => (z <= ZW ? 1 : Math.sqrt(Math.max(0, 1 - Math.pow((z - ZW) / (ZC - ZW), 2))));
const roofZ = (s) => ZW + (ZC - ZW) * Math.sqrt(Math.max(0, 1 - s * s));

// The glass. Clear panes take the jungle's green; misted ones are near white and much less clear.
const PANE = [150, 196, 188], MIST = [222, 236, 232];
const CHROME = [196, 208, 220], CHROME_LIT = [128, 146, 164];
const STRUTS = [0.785, 2.356, 3.927, 5.498];   // the diagonals: a corner pier and a halo strut over each tile

// Where everything inside stands, worked out once per house and kept: every slice of a house draws
// from the same list. Positions are [x, y, i] from the house's centre, in tiles.
const _layouts = new Map();
function layoutOf(variant) {
  let L = _layouts.get(variant);
  if (L) return L;
  const s0 = variant === 'fern_house' ? 23 : 11, ferny = variant === 'fern_house';
  const ROCK = [-0.16, -0.10], ROCK_R = 0.27, POOL = [0.18, 0.02], POOL_R = 0.17, PATH = 0.64;
  // The path winds: its distance out swings either side of PATH as it goes round, so it reads as a
  // way through the planting and not a ring dividing it.
  const pathR = (th) => PATH + 0.06 * Math.sin(3 * th + s0) + 0.025 * Math.sin(7 * th + s0 * 2);
  const offPath = (x, y) => rho(x, y) - pathR(Math.atan2(y, x));
  const free = (x, y, pad) => Math.hypot(x - ROCK[0], y - ROCK[1]) > ROCK_R + pad
    && Math.hypot(x - POOL[0], y - POOL[1]) > POOL_R + pad * 0.6
    && Math.abs(offPath(x, y)) > 0.05 && rho(x, y) < 0.9 && !(x > 0.45 && Math.abs(y) < 0.12);
  // Scatter up to `n` things over the beds between rho r0 and r1, `pad` apart and clear of the rock and pool.
  const scatter = (n, r0, r1, pad, k) => {
    const out = [];
    for (let i = 0; out.length < n && i < n * 30; i++) {
      const th = rnd(s0 + k, i * 2) * 6.2832, r = r0 + (r1 - r0) * Math.sqrt(rnd(s0 + k, i * 2 + 1));
      const [x, y] = planAt(th, r);
      if (free(x, y, pad) && out.every(([px, py]) => Math.hypot(px - x, py - y) > pad * 0.9)) out.push([x, y, i]);
    }
    return out;
  };
  // Ground cover on a jittered grid over every bed, right up to the rock, the pool and the path, so
  // no soil shows between the plants: the floor is one green.
  const cover = [];
  for (let gx = -0.96; gx <= 0.96; gx += 0.072) for (let gy = -0.96; gy <= 0.96; gy += 0.072) {
    const i = cover.length + Math.round((gx + 1) * 1000) * 7 + Math.round((gy + 1) * 1000);
    const x = gx + (rnd(s0, 3000 + i) - 0.5) * 0.06, y = gy + (rnd(s0, 4000 + i) - 0.5) * 0.06;
    if (rho(x, y) > 0.97 || Math.abs(offPath(x, y)) < 0.04 || Math.hypot(x - POOL[0], y - POOL[1]) < POOL_R * 1.05) continue;
    if (Math.hypot(x - ROCK[0], y - ROCK[1]) < ROCK_R * 0.8 || (x > 0.5 && Math.abs(y) < 0.1)) continue;
    cover.push([x, y, i]);
  }
  const trees = scatter(ferny ? 6 : 5, 0.30, 0.85, 0.13, 2), palms = scatter(ferny ? 6 : 11, 0.25, 0.85, 0.11, 1);
  // Lianas: each canopy tree slung to its nearest neighbour among the trees and palms, if it's near.
  const tops = [...trees.map((t) => ['tree', t]), ...palms.map((p) => ['palm', p])];
  const lianas = [];
  for (const [ti, t] of trees.entries()) {
    let best = null, bd = 0.62;
    for (const [kind, o] of tops) {
      if (o === t) continue;
      const d = Math.hypot(o[0] - t[0], o[1] - t[1]);
      if (d < bd && d > 0.12) { bd = d; best = [kind, o]; }
    }
    if (best) lianas.push([ti, best[0], best[1]]);
  }
  L = {
    ROCK, ROCK_R, POOL, POOL_R, PATH, pathR, seed: s0, cover, lianas, trees, palms,
    treeFerns: scatter(ferny ? 14 : 7, 0.25, 0.88, 0.08, 3),
    bananas: scatter(ferny ? 4 : 8, 0.30, 0.86, 0.08, 4),
    masses: scatter(40, 0.15, 0.92, 0.06, 5),
    ferns: scatter(ferny ? 30 : 18, 0.15, 0.92, 0.045, 6),
    bromeliads: scatter(16, 0.15, 0.92, 0.04, 7),
    vines: Array.from({ length: 24 }, (_, i) => { const th = (i / 24) * 6.2832 + rnd(s0, 900 + i) * 0.2; return [...planAt(th, 0.93), i]; }),
  };
  _layouts.set(variant, L);
  return L;
}

export const CONSERVATORY_ARMS = {
  palm_house(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
    const dn = night ? clamp(+night, 0, 1) : 0, dusk = 1 - 0.55 * dn;
    const bc = m.bc ?? 0, br = m.br ?? 0, variant = m.variant || 'palm_house';
    const X0 = bc, X1 = bc + 1, Y0 = br, Y1 = br + 1, cu = bc + 0.5, cv = br + 0.5;
    const D = FACING[m.facing] || FACING.east, yaw = faceYaw(E);
    const Lr = (du, dv) => [du * D[1] - dv * D[0], du * D[0] + dv * D[1]];
    const P = (u, v) => F(...Lr(u - cu, v - cv));
    const owns = (u, v) => u >= X0 && u < X1 && v >= Y0 && v < Y1;
    const flats = !SHAPE_SINK && !flatsDropped();

    // A face in house coordinates ([x, y, z] from the centre), drawn only by the tile its middle is on.
    const put = (pts, day, lit, a = 1, lift = 1) => {
      let mx = 0, my = 0;
      for (const p of pts) { mx += p[0]; my += p[1]; }
      if (!owns(C + mx / pts.length, C + my / pts.length)) return;
      emitFlat(ctx, cam, pts.map((p) => { const [wx, wy] = P(C + p[0], C + p[1]); return [wx, wy, p[2]]; }),
        rgb(cl(lit ? mix(day, lit, dn) : day.map((v) => v * dusk))), alpha * a, { lift: DETAIL_LIFT * lift });
    };
    // A box over house x0..x1, y0..y1, cut to this tile.
    const box = (x0, x1, y0, y1, z0, z1, p, roof = true, s = 0) => {
      if (massDropped()) return;
      const u0 = Math.max(C + x0, X0), u1 = Math.min(C + x1, X1), v0 = Math.max(C + y0, Y0), v1 = Math.min(C + y1, Y1);
      if (u1 - u0 < 1e-4 || v1 - v0 < 1e-4) return;
      const [cx, cy] = P((u0 + u1) / 2, (v0 + v1) / 2), [hx, hy] = Lr((u1 - u0) / 2, (v1 - v0) / 2).map(Math.abs);
      draw3DBoxAt(ctx, cam, cx, cy, Math.min(hx, 0.44), z0, z1, p, L.seed * 97 + s, night, alpha, roof, yaw, Math.min(hy, 0.44));
    };
    // A drum at house x, y, drawn by the tile it stands in.
    const drum = (x, y, z0, z1, rb, rt, n, style, cap, p) => {
      if (massDropped() || !owns(C + x, C + y)) return;
      const [wx, wy] = P(C + x, C + y);
      drawFacetDrum(ctx, cam, wx, wy, z0, z1, rb, rt, n, alpha, style, cap, p);
    };
    const chromeStyle = hfChrome([108, 124, 140], [236, 244, 250], 1.9);
    const L = layoutOf(variant);

    // ── 1. THE MASS ──────────────────────────────────────────────────────────────────────────
    // The plinth under the whole block, a chrome pier at each soft corner, the halo's four struts
    // and the posts under the walkway. In the shape: the house's envelope as stepped boxes.
    box(-0.94, 0.94, -0.94, 0.94, 0, ZB, 'ty_hf_deck', true, 1);
    for (const th of STRUTS) {
      const [px, py] = planAt(th, 1.01);
      drum(px, py, 0, ZW + 0.02, 0.026, 0.022, 10, chromeStyle, null, 'ty_hf_chrome');
      const [sx, sy] = planAt(th, HALO_S);
      drum(sx, sy, roofZ(HALO_S) - 0.01, HALO_Z, 0.016, 0.012, 8, chromeStyle, null, 'ty_hf_chrome');
    }
    for (let i = 0; i < 8; i++) {
      const [px, py] = planAt((i + 0.5) / 8 * 6.2832, WALK_R);
      drum(px, py, ZB, WALK_Z, 0.010, 0.010, 6, chromeStyle, null, 'ty_hf_chrome');
    }
    if (SHAPE_SINK) {
      for (const [s, z0, z1] of [[1, ZB, ZW], [0.94, ZW, ZW + 0.18], [0.75, ZW + 0.18, ZW + 0.36], [0.44, ZW + 0.36, ZC]]) {
        box(-A * s, A * s, -A * s, A * s, z0, z1, 'ty_hf_ice', true, 2);
      }
      return;
    }
    // ── THE GLASS ────────────────────────────────────────────────────────────────────────────
    // Film on GLASS's live pass (emitPane), drawn after the whole world and writing no depth, so the
    // jungle shows through it from any side and the pane carries the sky, a Fresnel edge and a ripple.
    // ⚠ NEVER A FLAT IN THE MESH. A see-through flat writes depth, so one tile's glass hid the planting
    //    of every tile drawn after it: the roof read as a green lid and the house as four sectors.
    // Misted by how warm and wet the air behind it is: thick low on the walls, patchy pane to pane,
    // thinning up the roof to clear.
    const mist = (z, k) => clamp(0.70 - 1.6 * (z / ZC) + 0.20 * Math.sin(k * 0.9 + L.seed) + 0.14 * Math.sin(k * 2.3 + z * 11 + L.seed), 0, 1);
    const rings = [];
    for (let i = 0; i <= WALL_BANDS; i++) rings.push([ZB + (ZW - ZB) * i / WALL_BANDS, 1]);
    for (let i = 1; i <= ROOF_BANDS; i++) { const t = (i / ROOF_BANDS) * 0.985; rings.push([ZW + (ZC - ZW) * t, Math.sqrt(1 - t * t)]); }
    const pane = (pts, tint, a) => {
      let mx = 0, my = 0;
      for (const p of pts) { mx += p[0]; my += p[1]; }
      if (!owns(C + mx / pts.length, C + my / pts.length)) return;
      emitPane(cam, pts.map((p) => { const [wx, wy] = P(C + p[0], C + p[1]); return [wx, wy, p[2]]; }), tint, a * alpha);
    };
    if (!SHAPE_SINK) {
      for (let i = 0; i < rings.length - 1; i++) {
        const [z0, s0] = rings[i], [z1, s1] = rings[i + 1];
        for (let k = 0; k < N; k++) {
          const a0 = (k / N) * 6.2832, a1 = ((k + 1) / N) * 6.2832;
          const f = Math.pow(mist((z0 + z1) / 2, k), 1.3);
          pane([[...planAt(a0, s0), z0], [...planAt(a1, s0), z0], [...planAt(a1, s1), z1], [...planAt(a0, s1), z1]], mix(PANE, MIST, f), 0.06 + 0.42 * f);
        }
      }
      const [z, s] = rings[rings.length - 1];
      for (let k = 0; k < 16; k++) pane([[0, 0, ZC], [...planAt(k / 16 * 6.2832, s), z], [...planAt((k + 1) / 16 * 6.2832, s), z]], PANE, 0.06);
    }
    if (!flats) return lights();

    // ── 2. THE GROUND ────────────────────────────────────────────────────────────────────────
    // The floor in small squares, its corners held inside the glass, coloured from dark loam to moss
    // by the bed's own drift so it runs on under the plants with no join. A pale stone path winds
    // through it, the pool lies under the waterfall, and outside the glass a ring of water on the plinth.
    const fz = ZB + 0.002, G = 0.12;
    const onPlan = (x, y) => { const r = rho(x, y); return r > 1 ? [x / r, y / r] : [x, y]; };
    for (let gx = -A; gx < A - 1e-6; gx += G) for (let gy = -A; gy < A - 1e-6; gy += G) {
      if (rho(gx + G / 2, gy + G / 2) > 1.08) continue;
      const k = drift(gx + G / 2, gy + G / 2, 0), n = rnd(L.seed, 5000 + Math.round((gx + 1) * 100) * 300 + Math.round((gy + 1) * 100));
      const c = mix(mix([58, 48, 36], [52, 82, 44], clamp(0.5 + k * 0.6, 0, 1)), [40, 34, 28], n * 0.3);
      // Two triangles, not a square: a square cell cut by the tile edge comes out a hair off square in
      // float, which glbevel reads as a rectangle that isn't one.
      const c00 = [...onPlan(gx, gy), fz], c10 = [...onPlan(gx + G, gy), fz], c11 = [...onPlan(gx + G, gy + G), fz], c01 = [...onPlan(gx, gy + G), fz];
      put([c00, c10, c11], c, mix(c, [120, 150, 90], 0.35));
      put([c00, c11, c01], c, mix(c, [120, 150, 90], 0.35));
    }
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * 6.2832, a1 = ((k + 1) / N) * 6.2832;
      const at = (s, a, z) => [...planAt(a, s), z];
      const r0 = L.pathR(a0), r1 = L.pathR(a1), pz = fz + 0.001, sh = 0.9 + 0.12 * rnd(L.seed, 6000 + k);
      put([at(r0 - 0.032, a0, pz), at(r0 + 0.032, a0, pz), at(r1 + 0.032, a1, pz), at(r1 - 0.032, a1, pz)], [198 * sh, 188 * sh, 168 * sh], [214, 200, 170]);
      put([at(1.04, a0, ZB + 0.001), at(1.12, a0, ZB + 0.001), at(1.12, a1, ZB + 0.001), at(1.04, a1, ZB + 0.001)], [42, 64, 74], [56, 100, 116]);
    }
    for (let k = 0; k < 16; k++) {
      const a0 = (k / 16) * 6.2832, a1 = ((k + 1) / 16) * 6.2832;
      const p = (a, r) => [L.POOL[0] + Math.cos(a) * r * 1.1, L.POOL[1] + Math.sin(a) * r * 0.9, fz + 0.002];
      put([p(0, 0), p(a0, L.POOL_R), p(a1, L.POOL_R)], [30, 70, 78], [70, 190, 200]);
    }

    // The planting goes through `q`, which holds every point inside the glass: a frond that would
    // poke through is pressed against the pane, as a glasshouse's palms are.
    const inside = (p) => {
      const lim = roofS(p[2]) * 0.95, r = rho(p[0], p[1]);
      const z = Math.min(p[2], ZC - 0.03);
      return r <= lim || r === 0 ? [p[0], p[1], z] : [p[0] * lim / r, p[1] * lim / r, z];
    };
    const q = (pts, day, lit) => put(pts.map(inside), day, lit);

    // The rock: a planted outcrop of three stacked boulders behind the pool, the waterfall coming
    // off its lip, ferns and bromeliads on its ledges.
    const [rx, ry] = L.ROCK, RS = L.seed;
    rock(q, rx, ry, fz, L.ROCK_R, 0.20, RS + 1);
    rock(q, rx - 0.04, ry - 0.02, fz + 0.14, L.ROCK_R * 0.70, 0.17, RS + 2, [112, 104, 94]);
    rock(q, rx - 0.02, ry - 0.05, fz + 0.27, L.ROCK_R * 0.42, 0.13, RS + 3, [96, 92, 86]);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.2832 + rnd(RS, 40 + i), lvl = i % 3, r = L.ROCK_R * [0.86, 0.62, 0.38][lvl];
      const z = fz + [0.10, 0.24, 0.36][lvl], x = rx + Math.cos(a) * r, y = ry + Math.sin(a) * r;
      if (i % 2) treeFern(q, x, y, z, 0, 0.07, RS * 7 + i); else bromeliad(q, x, y, z, 0.035, RS * 9 + i);
    }
    leafMass(q, rx - 0.02, ry - 0.05, fz + 0.40, 0.08, 0.05, RS + 77, { blooms: 3 });
    // The waterfall, from the rock's lip to the pool: a wide ribbon, whiter where it breaks.
    {
      const top = [rx + L.ROCK_R * 0.40, ry + 0.01, fz + 0.36], foot = [L.POOL[0] - 0.02, L.POOL[1], fz + 0.004], w = 0.035;
      const mid = [(top[0] + foot[0]) / 2 + 0.02, (top[1] + foot[1]) / 2, fz + 0.14];
      for (const [a, b, k] of [[top, mid, 0.5], [mid, foot, 0.7]]) {
        put([[a[0], a[1] - w, a[2]], [a[0], a[1] + w, a[2]], [b[0], b[1] + w * 1.4, b[2]], [b[0], b[1] - w * 1.4, b[2]]], [232, 242, 244], [214, 246, 255], k);
      }
    }
    // The beds: canopy trees and palms tied together by lianas, the ground cover, then tree ferns and
    // bananas, the understorey of leaf, ferns and bromeliads, and vines hanging off the ring beam.
    // A tree is held under the glass by its own size, never pressed against it: crowns squashed onto
    // the roof read from outside as a green lid. `room` is the headroom over a spot, allowing for the
    // crown's spread toward the wall.
    const room = (x, y, spread) => (roofZ(Math.min(1, rho(x, y) + spread)) - fz) * 0.86;
    const forks = L.trees.map(([x, y, i]) => broadleafTree(q, x, y, fz, Math.min(0.42 + rnd(RS, 100 + i) * 0.22, room(x, y, 0.2)), RS * 31 + i));
    const crowns = new Map(L.palms.map((p) => [p, palm(q, p[0], p[1], fz, Math.min(0.30 + rnd(RS, 200 + p[2]) * 0.26, room(p[0], p[1], 0.16) / 1.25), RS * 37 + p[2], { fronds: 9, width: 0.12 })]));
    // Lianas slung from each canopy tree to its neighbour, and the floor covered between everything.
    for (const [ti, kind, o] of L.lianas) {
      const a = forks[ti], b = kind === 'palm' ? crowns.get(o) : forks[L.trees.indexOf(o)];
      if (a && b) liana(q, add3(a, [0, 0, 0.04]), add3(b, [0, 0, -0.03]), 0.07 + rnd(RS, 1500 + ti) * 0.05, 0.0035, RS * 67 + ti);
    }
    for (const [x, y, i] of L.cover) tuft(q, x, y, fz, 0.026 + rnd(RS, 1600 + i) * 0.03, RS * 71 + i);
    for (const [x, y, i] of L.treeFerns) treeFern(q, x, y, fz, 0.06 + rnd(RS, 300 + i) * 0.10, 0.10 + rnd(RS, 310 + i) * 0.05, RS * 41 + i);
    for (const [x, y, i] of L.bananas) banana(q, x, y, fz, 0.16 + rnd(RS, 400 + i) * 0.08, RS * 43 + i);
    for (const [x, y, i] of L.masses) leafMass(q, x, y, fz, 0.05 + rnd(RS, 500 + i) * 0.04, 0.03 + rnd(RS, 510 + i) * 0.04, RS * 47 + i, { blooms: i % 3 === 0 ? 2 : 0, accent: i % 4 === 1 ? i : undefined, detail: i % 2 });
    for (const [x, y, i] of L.ferns) treeFern(q, x, y, fz, 0, 0.035 + rnd(RS, 600 + i) * 0.03, RS * 53 + i);
    for (const [x, y, i] of L.bromeliads) bromeliad(q, x, y, fz, 0.025 + rnd(RS, 700 + i) * 0.015, RS * 59 + i);
    for (const [x, y, i] of L.vines) vine(q, x, y, ZW + 0.08, 0.14 + rnd(RS, 800 + i) * 0.16, 0.012, RS * 61 + i);

    // The walkway: a white deck round the house at about a third of its height, among the palm crowns.
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * 6.2832, a1 = ((k + 1) / N) * 6.2832;
      const at = (s, a) => [...planAt(a, s), WALK_Z];
      put([at(WALK_R - 0.03, a0), at(WALK_R + 0.03, a0), at(WALK_R + 0.03, a1), at(WALK_R - 0.03, a1)], [226, 230, 232], [236, 240, 238]);
    }

    // ── 4. ON THE GLASS ──────────────────────────────────────────────────────────────────────
    // Condensation runs down the misted lower walls, catching the light.
    for (let j = 0; j < 60; j++) {
      const a = rnd(L.seed, 2000 + j) * 6.2832, zt = ZB + 0.06 + rnd(L.seed, 2100 + j) * 0.24, len = 0.03 + rnd(L.seed, 2200 + j) * 0.07;
      const w = 0.0025 + rnd(L.seed, 2300 + j) * 0.002, [x, y] = planAt(a, 1.003), n = Math.hypot(x, y) || 1, tx = -y / n * w, ty = x / n * w;
      put([[x - tx, y - ty, zt], [x + tx, y + ty, zt], [x + tx * 0.6, y + ty * 0.6, zt - len], [x - tx * 0.6, y - ty * 0.6, zt - len]], [238, 246, 248], [226, 255, 238], 0.55, 1.3);
    }
    // The chrome: mullions up the walls, transoms at the foot and half way, a ring beam where the
    // roof springs, and a diagrid over the roof, two families of ribs crossing in diamonds that
    // shrink toward the crown.
    const strip = (a, b, w, out = 1.006) => {
      const ux = (a[0] + b[0]) / 2, uy = (a[1] + b[1]) / 2, l = Math.hypot(ux, uy) || 1;
      const tx = -uy / l * w, ty = ux / l * w;
      const shade = 0.5 + 0.62 * Math.max(0, -0.7 * ux / l - 0.7 * uy / l) + 0.18 * (a[2] / ZC);
      put([[a[0] * out - tx, a[1] * out - ty, a[2]], [a[0] * out + tx, a[1] * out + ty, a[2]], [b[0] * out + tx, b[1] * out + ty, b[2]], [b[0] * out - tx, b[1] * out - ty, b[2]]],
        CHROME.map((v) => v * shade), CHROME_LIT.map((v) => v * shade), 1, 1.5);
    };
    for (let k = 0; k < N; k += 2) { const [x, y] = planAt(k / N * 6.2832); strip([x, y, ZB], [x, y, ZW], 0.005); }
    for (const z of [ZB + 0.01, ZB + (ZW - ZB) * 0.5, ZW]) {
      const w = z === ZW ? 0.008 : 0.004, o = 1.007;
      for (let k = 0; k < N; k++) {
        const [x0, y0] = planAt(k / N * 6.2832), [x1, y1] = planAt((k + 1) / N * 6.2832);
        put([[x0 * o, y0 * o, z - w], [x1 * o, y1 * o, z - w], [x1 * o, y1 * o, z + w], [x0 * o, y0 * o, z + w]], CHROME, CHROME_LIT, 1, 1.5);
      }
    }
    const RIBS = 16, TW = 0.9;
    for (const sg of [1, -1]) for (let r = 0; r < RIBS; r++) {
      const a0 = (r / RIBS) * 6.2832 + (sg > 0 ? 0 : Math.PI / RIBS);
      for (let i = WALL_BANDS; i < rings.length - 1; i++) {
        const [z0, s0] = rings[i], [z1, s1] = rings[i + 1];
        const t0 = (z0 - ZW) / (ZC - ZW), t1 = (z1 - ZW) / (ZC - ZW);
        strip([...planAt(a0 + sg * TW * t0, s0), z0], [...planAt(a0 + sg * TW * t1, s1), z1], 0.0055, 1.008);
      }
    }
    // The halo over the crown: a flat chrome ring standing on its four struts, lit after dark.
    for (let k = 0; k < 48; k++) {
      const a0 = (k / 48) * 6.2832, a1 = ((k + 1) / 48) * 6.2832, i0 = HALO_S - 0.05, o0 = HALO_S + 0.05;
      const at = (s, a, z) => [...planAt(a, s), z];
      put([at(i0, a0, HALO_Z), at(o0, a0, HALO_Z), at(o0, a1, HALO_Z), at(i0, a1, HALO_Z)], [214, 224, 232], [150, 168, 186], 1, 1.4);
      put([at(o0, a0, HALO_Z), at(o0, a1, HALO_Z), at(o0, a1, HALO_Z - 0.018), at(o0, a0, HALO_Z - 0.018)], [236, 242, 246], [196, 236, 252], 1, 1.5);
    }

    // ── 5. THE WAY IN ────────────────────────────────────────────────────────────────────────
    // On Yarrow Lane: a white bridge over the water ring to a doorway in the east wall, under a
    // chrome visor cantilevered out over it.
    {
      const xd = A, zt = ZB + 0.15, hw = 0.11, xo = 0.97;
      put([[xd - 0.02, -hw * 0.7, ZB + 0.002], [xo, -hw * 0.7, ZB + 0.002], [xo, hw * 0.7, ZB + 0.002], [xd - 0.02, hw * 0.7, ZB + 0.002]], [224, 228, 230], [236, 240, 238]);
      const V = 10, vis = [];
      for (let i = 0; i <= V; i++) { const a = Math.PI * i / V - Math.PI / 2; vis.push([xd + Math.cos(a) * (xo - xd + 0.02), Math.sin(a) * hw * 1.3, zt + 0.012 * Math.cos(a)]); }
      for (let i = 0; i < V; i++) {
        put([[xd, 0, zt], vis[i], vis[i + 1]], [132, 146, 160], [112, 128, 144], 1, 1.4);
        const a = vis[i], b = vis[i + 1];
        put([a, b, [b[0], b[1], b[2] - 0.014], [a[0], a[1], a[2] - 0.014]], [228, 236, 242], [196, 232, 252], 1, 1.5);
      }
      const xg = xd + 0.012, dw = hw * 0.6, dt = zt - 0.012, jw = 0.008;
      put([[xg, -dw, ZB], [xg, dw, ZB], [xg, dw, dt], [xg, -dw, dt]], [150, 176, 172], [250, 240, 206], 0.55, 1.2);
      for (const sy of [-1, 1]) put([[xg + 0.002, sy * dw - jw, ZB], [xg + 0.002, sy * dw + jw, ZB], [xg + 0.002, sy * dw + jw, dt], [xg + 0.002, sy * dw - jw, dt]], CHROME, CHROME_LIT, 1, 1.5);
      put([[xg + 0.002, -dw - jw, dt - jw], [xg + 0.002, dw + jw, dt - jw], [xg + 0.002, dw + jw, dt + jw], [xg + 0.002, -dw - jw, dt + jw]], CHROME, CHROME_LIT, 1, 1.5);
    }
    lights();

    // ── NIGHT ────────────────────────────────────────────────────────────────────────────────
    // The planting's night colours already light the room. Here: the glow that spills out of it,
    // warm uplights under the trees, and lines of cyan on the halo, the walkway and the water ring,
    // each drawn by the tile it stands over.
    function lights() {
      if (!night) return;
      const at = (x, y) => P(C + x, C + y);
      const mine = (x, y) => owns(C + x, C + y);
      const pool = (x, y, z, c, s, k) => { if (mine(x, y)) { const [gx, gy] = at(x, y); glowPool(ctx, cam, gx, gy, z, c, s, alpha * k * dn); } };
      for (const th of STRUTS) {
        const [x, y] = planAt(th, 0.5);
        pool(x, y, ZW * 0.7, '196,255,214', 16, 0.26);
        const [hx, hy] = planAt(th, HALO_S);
        pool(hx, hy, HALO_Z, '170,236,255', 7, 0.3);
      }
      pool(L.POOL[0], L.POOL[1], ZB + 0.03, '170,240,255', 9, 0.34);
      for (const [x, y] of L.trees) pool(x, y, ZB + 0.03, '255,214,150', 6, 0.3);
      if (SHAPE_SINK) return;
      // Each tile traces its own quarter of each ring.
      const ringPts = (s, z, k0, k1) => {
        const pts = [];
        for (let k = k0; k <= k1; k++) { const [x, y] = planAt(k / N * 6.2832, s); const [wx, wy] = at(x, y); pts.push([wx, wy, z]); }
        return pts;
      };
      for (let qd = 0; qd < 4; qd++) {
        const k0 = qd * N / 4, k1 = (qd + 1) * N / 4, [mx, my] = planAt((qd + 0.5) / 4 * 6.2832, 0.8);
        if (!mine(mx, my)) continue;
        emitLightRunner(ctx, cam, ringPts(HALO_S + 0.05, HALO_Z - 0.01, k0, k1), 'rgba(150,226,255,0.9)', alpha * 0.9, night, '150,226,255', undefined, DECO_PULL);
        emitLightRunner(ctx, cam, ringPts(WALK_R + 0.03, WALK_Z + 0.003, k0, k1), 'rgba(150,226,255,0.9)', alpha * 0.85, night, '150,226,255', undefined, DECO_PULL);
        emitLightRunner(ctx, cam, ringPts(1.13, ZB + 0.008, k0, k1), 'rgba(150,226,255,0.9)', alpha * 0.8, night, '150,226,255', undefined, DECO_PULL);
      }
    }
  },
};
