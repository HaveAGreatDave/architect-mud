// A building drawn across a block of whole tiles, one slice per tile.
//
// Each tile of a multi-tile building runs the same arm, and the arm draws the whole building in
// BLOCK COORDINATES (tiles: u east and v south of the block's north-west corner, heights in tiles)
// through the helpers this returns. Every helper draws only what belongs to its tile: a box is cut
// to the tile's square, a drum or a window is drawn by the tile its centre is on, and a wall face by
// the tile its plane runs through. So the slices meet without a seam and each tile's capture (the
// shape bake, the Lite bake, GLASS 2's per-tile mesh) holds its own share.
//
// It's the Coliseum's way (glass/models/coliseum.js) at one tile to the unit and facing north, for
// the works behind Golden Goose Gardens (client/shared/works-plan.js). Something a building puts out
// over the street past its own block (a gantry over an alley, coolant mains over a yard) is drawn
// by the tile beside it with `own: true` on the call, unclipped.
//
// ⚠ THE FRAME COMES FROM THE ROW, NOT FROM `E`. A tile's model is drawn in its own frame (local +y out
// of its entrance), and a block's tiles needn't all face one way: the Press's door opens west while
// the rest of it faces north. So block coordinates are turned into the local frame by the facing the
// row declares (`facing`), and F then turns that frame to E. The shape bake captures a type at a
// facing of its own choosing; this way the slice turns with it, and the live draw, where E is the
// row's facing, puts it back on the block. The Coliseum's ⚠ in coliseum.js is the same.
// ⚠ A BOX IS NEVER WIDER THAN 0.44 A SIDE (draw3DBoxAt's cap), so `box` cuts anything longer into
// pieces that fit. `seg` doesn't: keep a segment's own length under 0.88.
import {
  DETAIL_LIFT, SHAPE_SINK, bakeSignText, blinkLight, draw3DBoxAt, drawFacetDrum, drawPlume, drawSmoke, emitSurfaceTextAt,
  emitWire, faceAway, faceYaw, flatsDropped, glowPool, markDoorway, massDropped,
} from '../windshield.js';
import { flatOut } from './models/downtown.js';

const EPS = 1e-4;
const rgbOf = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

// The helpers for one tile of a block. `a` is the arm's own arguments; `bc` and `br` are the tile's
// column and row in the block.
export function blockKit(a, bc, br, facing = 'north', size = [3, 2]) {
  const { ctx, cam, F, E, seed, night, alpha, now } = a;
  const X0 = bc, X1 = bc + 1, Y0 = br, Y1 = br + 1, cu = bc + 0.5, cv = br + 0.5;
  const yaw = faceYaw(E);
  const D = FACING[facing] || FACING.north;
  const Lr = (du, dv) => [du * D[1] - dv * D[0], du * D[0] + dv * D[1]];   // a block direction, in the local frame
  const L = (u, v) => Lr(u - cu, v - cv);                     // block → the model's local frame
  const P = (u, v) => F(...L(u, v));                          // block → world [x, y]
  const W3L = (x, y, z) => { const [wx, wy] = F(x, y); return [wx, wy, z]; };
  const owns = (u, v) => u >= X0 && u < X1 && v >= Y0 && v < Y1;
  // Who draws a light, a puff or a wire that stands past the block: the tile nearest it. Every tile
  // runs the whole arm, so an unguarded `own` light would be drawn once per tile, stacked.
  const near = (u, v) => owns(Math.min(Math.max(u, 0), size[0] - EPS), Math.min(Math.max(v, 0), size[1] - EPS));

  // A box over u0..u1, v0..v1, cut to this tile (unless `own`) and into pieces the cap allows.
  function box(u0, u1, v0, v1, z0, z1, pal, roof = true, s = 0, own = false) {
    if (massDropped()) return;
    if (!own) { u0 = Math.max(u0, X0); u1 = Math.min(u1, X1); v0 = Math.max(v0, Y0); v1 = Math.min(v1, Y1); }
    if (u1 - u0 < EPS || v1 - v0 < EPS || z1 - z0 < EPS) return;
    const nu = Math.max(1, Math.ceil((u1 - u0) / 0.88 - 1e-9)), nv = Math.max(1, Math.ceil((v1 - v0) / 0.88 - 1e-9));
    const su = (u1 - u0) / nu, sv = (v1 - v0) / nv;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const [cx, cy] = P(u0 + su * (i + 0.5), v0 + sv * (j + 0.5));
      const [hx, hy] = Lr(su / 2, sv / 2).map(Math.abs);   // the half sizes, along the local axes
      draw3DBoxAt(ctx, cam, cx, cy, hx, z0, z1, pal, seed + s + i * 7 + j * 13, night, alpha, roof, yaw, hy);
    }
  }
  // A box along a segment in plan, `thick` across, drawn by the tile its middle is on (or `own`).
  function seg(p, q, thick, z0, z1, pal, roof = true, s = 0, own = false) {
    if (massDropped()) return;
    const mu = (p[0] + q[0]) / 2, mv = (p[1] + q[1]) / 2;
    if (!own && !owns(mu, mv)) return;
    const du = q[0] - p[0], dv = q[1] - p[1], len = Math.hypot(du, dv);
    if (len < EPS) return;
    const [cx, cy] = P(mu, mv), [lx, ly] = Lr(du, dv);
    draw3DBoxAt(ctx, cam, cx, cy, len / 2, z0, z1, pal, seed + s, night, alpha, roof, yaw + Math.atan2(ly, lx), thick / 2);
  }
  // A beam between two points at different heights, as a run of short boxes (a raking strut, a
  // robot's arm, a conveyor climbing to a hopper).
  function strut(p, q, thick, pal, s = 0, own = false, n = 4) {
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n, at = (t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
      const A = at(t0), B = at(t1), zm = (A[2] + B[2]) / 2;
      seg(A, B, thick, zm - thick / 2, zm + thick / 2, pal, true, s + k, own);
    }
  }
  // A drum (a stack, a tank, a pipe standing up), drawn by the tile its centre is on.
  function drum(u, v, z0, z1, rb, rt, n, style, cap, pal, own = false) {
    if (!own && !owns(u, v)) return;
    const [x, y] = P(u, v);
    drawFacetDrum(ctx, cam, x, y, z0, z1, rb, rt, n, alpha, style, cap, pal);
  }
  // A drum's style from one colour: lit from the upper left, and every other facet a shade darker
  // when `flute` is set, so a column reads fluted.
  function drumStyle(c, flute = 0) {
    let i = 0;
    return (f) => {
      const k = (0.48 + f.nl * 0.52) * (flute && (i++ & 1) ? 1 - flute : 1);
      return `rgb(${c[0] * k | 0},${c[1] * k | 0},${c[2] * k | 0})`;
    };
  }
  // A ball on its centre: stacked drums whose radius follows the circle. A pressure tank.
  function sphere(u, v, zc, r, c, pal, own = false, bands = 6) {
    if (!own && !owns(u, v)) return;
    const st = drumStyle(c);
    for (let k = 0; k < bands; k++) {
      const a0 = -Math.PI / 2 + Math.PI * k / bands, a1 = -Math.PI / 2 + Math.PI * (k + 1) / bands;
      drum(u, v, zc + r * Math.sin(a0), zc + r * Math.sin(a1), Math.max(r * Math.cos(a0), r * 0.08), Math.max(r * Math.cos(a1), r * 0.08), 12, st,
        k === bands - 1 ? rgbOf(c.map((x) => x * 0.9)) : null, pal, true);
    }
  }

  // ── FACES (paint on the mass: windows, reliefs, stains, fans) ─────────────────────────────────
  // A flat face, its points [u, v, z] in block coordinates, facing `out` (a block direction
  // [du, dv, dz]). It holds its colour, so a lit one glows after dark. Drawn by the tile that owns
  // its centre nudged back into the wall it's on, unless `own`.
  function face(pts, out, col, opts, own = false) {
    if (pts.length < 3 || flatsDropped() || SHAPE_SINK) return;
    if (!own) {
      const n = pts.length, mu = pts.reduce((s, p) => s + p[0], 0) / n - out[0] * 0.01, mv = pts.reduce((s, p) => s + p[1], 0) / n - out[1] * 0.01;
      if (!owns(mu, mv)) return;
    }
    flatOut(ctx, cam, W3L, pts.map(([u, v, z]) => [...L(u, v), z]), [...Lr(out[0], out[1]), out[2]], rgbOf(col), alpha, opts);
  }
  // A rectangle on a wall: the wall's plane is u = `at` (side 'w' or 'e') or v = `at` ('n' or 's'),
  // `t0..t1` along it, `z0..z1` up. Cut to the tile, so a band can run the whole wall.
  function rect(side, at, t0, t1, z0, z1, col, opts) {
    const n = WALL_N[side], ew = side === 'e' || side === 'w';
    const lo = ew ? Y0 : X0, hi = ew ? Y1 : X1;
    const owner = at - (ew ? n[0] : n[1]) * 0.01;
    if (opts && opts.own) {   // a wall standing past the block (a pedestal in the yard): the nearest tile, uncut
      if (!(ew ? near(owner, (t0 + t1) / 2) : near((t0 + t1) / 2, owner))) return;
    } else {
      if (!(ew ? owner >= X0 && owner < X1 : owner >= Y0 && owner < Y1)) return;
      t0 = Math.max(t0, lo); t1 = Math.min(t1, hi);
    }
    if (t1 - t0 < EPS) return;
    const d = at + (ew ? n[0] : n[1]) * 0.002;
    const pt = (t, z) => (ew ? [d, t, z] : [t, d, z]);
    face([pt(t0, z1), pt(t1, z1), pt(t1, z0), pt(t0, z0)], n, col, opts, true);
  }
  // A tall window with a round head on a wall, `t` its centre along the wall, `hw` its half width.
  function archWin(side, at, t, hw, z0, z1, col, opts) {
    const n = WALL_N[side], ew = side === 'e' || side === 'w';
    const owner = at - (ew ? n[0] : n[1]) * 0.01;
    if (!(ew ? owns(owner, t) : owns(t, owner))) return;
    const d = at + (ew ? n[0] : n[1]) * 0.002, pt = (tt, z) => (ew ? [d, tt, z] : [tt, d, z]);
    const sprZ = z1 - hw, pts = [pt(t - hw, z0), pt(t - hw, sprZ)];
    for (let k = 1; k < 6; k++) { const th = Math.PI * k / 6; pts.push(pt(t - hw * Math.cos(th), sprZ + hw * Math.sin(th))); }
    pts.push(pt(t + hw, sprZ), pt(t + hw, z0));
    // wound for a wall seen from outside: flatOut's facing() turns it to `out` either way
    face(pts, n, col, opts, true);
  }
  // A sunburst relief on a wall: rays fanned over a half disc, centre `t`, `z`, radius `r`.
  function sunburst(side, at, t, z, r, col, rays = 9) {
    const n = WALL_N[side], ew = side === 'e' || side === 'w';
    const owner = at - (ew ? n[0] : n[1]) * 0.01;
    if (!(ew ? owns(owner, t) : owns(t, owner))) return;
    const d = at + (ew ? n[0] : n[1]) * 0.003, pt = (tt, zz) => (ew ? [d, tt, zz] : [tt, d, zz]);
    for (let k = 0; k < rays; k++) {
      const a0 = Math.PI * (k + 0.18) / rays, a1 = Math.PI * (k + 0.82) / rays, rr = k % 2 ? r * 0.8 : r;
      face([pt(t, z), pt(t - rr * Math.cos(a0), z + rr * Math.sin(a0)), pt(t - rr * Math.cos(a1), z + rr * Math.sin(a1))], n,
        col.map((c) => c * (k % 2 ? 0.86 : 1)), undefined, true);
    }
  }
  // Words on a wall, left to right as read from outside, only when that wall faces the eye.
  // ⚠ NOT GATED ON flatsDropped: lettering is never in GLASS 2's mesh, so the adornment pass is the
  // only one that draws it (the Gardens' wallText in ashway.js is the same).
  function words(side, at, t0, t1, z0, z1, text, color, glow = 0, opts) {
    if (SHAPE_SINK) return;
    const n = WALL_N[side], ew = side === 'e' || side === 'w';
    const tm = (t0 + t1) / 2, owner = at - (ew ? n[0] : n[1]) * 0.01, who = opts && opts.own ? near : owns;
    if (!(ew ? who(owner, tm) : who(tm, owner))) return;
    const d = at + (ew ? n[0] : n[1]) * 0.004, pt = (tt, zz) => (ew ? [d, tt, zz] : [tt, d, zz]);
    const w0 = pt(tm, 0), [ax, ay] = P(w0[0], w0[1]), [bx, by] = P(w0[0] + n[0], w0[1] + n[1]);
    if (faceAway(cam, ax, ay, bx - ax, by - ay)) return;
    // Read left to right as you face the wall: on the north and east walls that's toward smaller t.
    const up = READ_UP[side], tA = up ? t0 : t1, tB = up ? t1 : t0;
    // world corners, not projected ones: with one end behind the eye the whole sign went out (ashway.js wallText)
    const q = [pt(tA, z1), pt(tB, z1), pt(tB, z0), pt(tA, z0)].map(([u, v, z]) => { const [wx, wy] = P(u, v); return [wx, wy, z]; });
    const tex = bakeSignText(text, color, glow, false, true, undefined, opts);
    if (tex) emitSurfaceTextAt(ctx, cam, q, tex, alpha, DETAIL_LIFT * 2, DETAIL_LIFT * 2.5);
  }

  // ── LIGHT, SMOKE AND WIRE ────────────────────────────────────────────────────────────────────
  // `own` here means the light may stand past the block, and the tile nearest it draws it.
  function pool(u, v, z, rgbs, sz, k, own = false) { if (!(own ? near : owns)(u, v)) return; const [x, y] = P(u, v); glowPool(ctx, cam, x, y, z, rgbs, sz, alpha * k); }
  function smoke(u, v, z, col, k, s, own = false) { if (!(own ? near : owns)(u, v)) return; const [x, y] = P(u, v); drawSmoke(ctx, cam, x, y, z, col, alpha * k, now, seed + s); }
  // A stack's column of smoke (drawPlume): `o` as drawPlume takes it, `night` filled in.
  function plume(u, v, z, o, s, own = false) { if (!(own ? near : owns)(u, v)) return; const [x, y] = P(u, v); drawPlume(ctx, cam, x, y, z, { night, ...o }, alpha, now, seed + s); }
  function blink(u, v, z, rgbs, s, sz = 1.5, own = false) { if (!(own ? near : owns)(u, v)) return; const [x, y] = P(u, v); blinkLight(ctx, cam, x, y, z, rgbs, now, seed + s, alpha, sz); }
  // `o` is emitWire's options: a cable hanging in clear air past the block wants a small `pull`, or
  // the default depth lift drags it through whatever stands next door (glneighbour).
  function wire(p, q, w, css, own = false, o) {
    if (!(own ? near : owns)((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)) return;
    const [ax, ay] = P(p[0], p[1]), [bx, by] = P(q[0], q[1]);
    emitWire(ctx, cam, [ax, ay, p[2]], [bx, by, q[2]], w, css, alpha, o);
  }
  // The street door, for ROOM's doorway (markDoorway): on the wall `side` at `at`, centre `t`.
  // ⚠ It has to be the wall the tile's entrance is on, which is the local front markDoorway expects.
  function door(side, at, t, hw, head) {
    const ew = side === 'e' || side === 'w', n = WALL_N[side];
    const u = ew ? at : t, v = ew ? t : at;
    if (!owns(u - n[0] * 0.01, v - n[1] * 0.01)) return;
    const [lx, ly] = L(u, v);
    markDoorway(F, lx, ly, hw, 0, head);
  }

  return { X0, X1, Y0, Y1, owns, near, L, Lr, P, box, seg, strut, drum, drumStyle, sphere, face, rect, archWin, sunburst, words, pool, smoke, plume, blink, wire, door, night, now, seed };
}

// A row's facing, as the coliseum's: the entrance's direction in block coordinates (v is south).
const FACING = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
// A wall's outward normal in block coordinates.
export const WALL_N = { n: [0, -1, 0], s: [0, 1, 0], e: [1, 0, 0], w: [-1, 0, 0] };
// Whether a wall's words run toward larger t (u on a north or south wall, v on an east or west one).
const READ_UP = { n: false, s: true, e: false, w: true };
