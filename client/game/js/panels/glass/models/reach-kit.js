// THE REACH'S BUILDING KIT: what the Coyote's Rest is made of, for the rest of the town to be built from.
//
// The saloon (the `saloon` arm in the-reach.js) is the bar for the Reach (docs/reference/building-styles.md
// §2.8) and it wrote its own helpers. These are the same ones, opened up so a building can be several blocks
// under pitched roofs, and joined by the parts the plan bolts on (docs/proposals/reach-rebuild.md, "The
// future, bolted on"): tin and shake roofs, stairs, rails, dishes, aerials, panels, poles and cables, lamps.
//
// `reachKit(ctx, cam, a)` is made once per draw by an arm. Everything is in the model's own frame, in tile
// units: +y is the entrance side, a storey is 0.196 (3.5 m), about 18 m to the tile.
//
// ⚠ NO FACE EXISTS BY NIGHT ONLY. Every flat is emitted day and night and only its colour follows the hour,
//    because the night mesh pairs with the day one face for face. `glow` and `blinkLight` are lights, not faces.
// ⚠ A PITCHED ROOF IS TWO THINGS. The shape capture (collision, shadows, the distance LOD) takes a stack of
//    stepped boxes under the slopes, plus the ridge and the gutters; the mesh takes the slopes themselves, with
//    the roof's own texture. The ridge and gutters are in both, which is what holds the mesh inside the shape.
// ⚠ A DEPOT'S SHED ISN'T AN ARM (drawVehicleBay draws it, so a rig can drive in), and it takes faces rather than
//    boxes. `host` builds the same parts onto one: `host.mass` true hands every solid to `host.box` and `host.face`
//    and draws no lights, and false draws the lettering, tube, wires and lights and no solids.
import {
  DETAIL_LIFT, FACE_EPS, MESH_SINK, SHAPE_SINK, bakeSignText, clamp, draw3DBoxAt, drawFacetDrum, emitFlat,
  emitSurfaceTextAt, emitWire, faceAway, faceYaw, flatsDropped, glowPool, massDropped, rgb,
} from '../../windshield.js';

export const STOREY = 0.196, G0 = 0.022;
export const TRIM = [74, 56, 40], GLASS = [58, 66, 72], WARM = [255, 196, 122], DIM = [34, 30, 34];
export const DUST = [158, 126, 88], RUST = [128, 74, 46], TINC = [126, 108, 88], STEEL = [112, 114, 118];

const OUTS = { f: [0, 1, 0], b: [0, -1, 0], w: [-1, 0, 0], e: [1, 0, 0] };
const SGN = { f: 1, b: -1, w: -1, e: 1 };
export const cl = (c) => c.map((v) => Math.round(clamp(v, 0, 255)));
export const mixc = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

export function reachKit(ctx, cam, { seed, night, alpha, now, E, F, W3, host = null }) {
  const massOnly = !!host && host.mass, lights = !!host && !host.mass;
  const dn = night ? clamp(+night, 0, 1) : 0, dusk = 1 - 0.55 * dn, yaw = faceYaw(E);
  const O = W3(0, 0, 0);
  const dir = (d) => { const D = W3(d[0], d[1], d[2]); return [D[0] - O[0], D[1] - O[1], D[2] - O[2]]; };
  const roll = (i) => { const s = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return s - Math.floor(s); };

  // ── MASS ──
  // A box by its middle and half sizes, or (`slab`) by its edges.
  const box = (lx, ly, hx, hy, z0, z1, p, roof = true, s = 0) => {
    if (host) { if (massOnly) host.box(lx, ly, hx, hy, z0, z1, p, roof); return; }
    if (massDropped()) return;
    const [x, y] = F(lx, ly);
    draw3DBoxAt(ctx, cam, x, y, hx, z0, z1, p, seed + s, night, alpha, roof, yaw, hy);
  };
  const slab = (x0, x1, y0, y1, z0, z1, p, roof = true, s = 0) => box((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, z0, z1, p, roof, s);
  // An upright drum: a tank, a barrel, a bottle. `col` is its colour face on to the light.
  const drum = (x, y, z0, z1, r0, r1, N, col, lid = col.map((v) => v * 0.8)) => {
    if (host) {
      if (!massOnly) return;
      const at = (i, r, z) => [x + Math.cos(i / N * 6.2832) * r, y + Math.sin(i / N * 6.2832) * r, z];
      for (let i = 0; i < N; i++) host.face([at(i, r0, z0), at(i + 1, r0, z0), at(i + 1, r1, z1), at(i, r1, z1)], col, false, [Math.cos((i + 0.5) / N * 6.2832), Math.sin((i + 0.5) / N * 6.2832), 0]);
      host.face(Array.from({ length: N }, (_, i) => at(i, r1, z1)), lid, false, [0, 0, 1]);
      return;
    }
    if (massDropped()) return;
    const [wx, wy] = F(x, y);
    drawFacetDrum(ctx, cam, wx, wy, z0, z1, r0, r1, N, alpha, (f) => rgb(cl(col.map((v) => (v + f.nl * v * 0.42) * dusk))), rgb(cl(lid.map((v) => v * dusk))));
  };

  // ── FACES ──
  // A flat fill facing local `out`; `day` and `lit` are [r,g,b], `lit` the colour after dark if it holds a light.
  // `o.fam` lights it as that material family instead, and then the sun and the dark are the shader's.
  const flat = (pts, out, day, lit, a = 1, lift = 1, o = null) => {
    if (host) { if (massOnly) { const n = unit(out), e = 0.0005 * lift; host.face(pts.map((p) => [p[0] + n[0] * e, p[1] + n[1] * e, p[2] + n[2] * e]), lit ? mixc(day, lit, dn) : day, !!lit && dn > 0, n, a); } return; }
    if (SHAPE_SINK || flatsDropped()) return;
    const od = dir(out);
    let q = pts.map((p) => W3(p[0], p[1], p[2])), nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < q.length; i++) { const a2 = q[i], b2 = q[(i + 1) % q.length]; nx += (a2[1] - b2[1]) * (a2[2] + b2[2]); ny += (a2[2] - b2[2]) * (a2[0] + b2[0]); nz += (a2[0] - b2[0]) * (a2[1] + b2[1]); }
    if (nx * od[0] + ny * od[1] + nz * od[2] < 0) q = q.reverse();
    const fill = o && o.fam ? day : lit ? mixc(day, lit, dn) : day.map((v) => v * dusk);
    emitFlat(ctx, cam, q, rgb(cl(fill)), alpha * a, {
      lift: DETAIL_LIFT * lift, cullN: Math.abs(od[2]) < 0.8 ? [od[0], od[1]] : undefined,
      ...(o && o.fam ? { lit: o.fam, albedo: cl(day) } : {}), ...(o && o.pane ? { pane: o.pane } : {}),
    });
  };
  // One textured face: four corners, top left first as seen from outside, in the palette's own wall or roof texture.
  const clad = (pts, out, pal, kind = 'wall', s = 0) => {
    if (host) { if (massOnly) host.clad(pts, out, pal, kind); return; }
    if (!MESH_SINK || SHAPE_SINK) return;
    MESH_SINK.push({ kind, pal, seed: seed + s, p: pts.map((p) => W3(p[0], p[1], p[2])), n: unit(dir(out)) });
  };
  const wire = (a, b, w, css, o) => { if (!SHAPE_SINK && !massOnly) emitWire(ctx, cam, W3(...a), W3(...b), w, css, alpha, { pull: 0.02, ...(o || {}) }); };
  const dim = (c, a = 0.95) => `rgba(${cl(c.map((v) => v * dusk)).join(',')},${a})`;
  // A hoop lying on a drum. ⚠ drawRing pulls further than these drums are wide, and its far arc comes out through them.
  const hoop = (x, y, z, r, N, css) => {
    if (SHAPE_SINK || massOnly) return;
    const [wx, wy] = F(x, y);
    for (let i = 0; i < N; i++) { const a0 = i / N * 6.2832, a1 = (i + 1) / N * 6.2832; emitWire(ctx, cam, [wx + Math.cos(a0) * r, wy + Math.sin(a0) * r, z], [wx + Math.cos(a1) * r, wy + Math.sin(a1) * r, z], 1, css, alpha, { pull: 0.002 }); }
  };
  // A round bar or pipe from a to b: a leg, a stack, a tank lying on its side.
  const tube = (a, b, r, N, col, fam = 'metal', caps = false, r1 = r) => {
    if (lights || (!host && (SHAPE_SINK || flatsDropped()))) return;
    const Z = unit(sub(b, a)), X = unit(cross(Math.abs(Z[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], Z)), Y = cross(Z, X);
    const at = (p, t, k) => { const c = Math.cos(t) * k, s = Math.sin(t) * k; return [p[0] + X[0] * c + Y[0] * s, p[1] + X[1] * c + Y[1] * s, p[2] + X[2] * c + Y[2] * s]; };
    for (let i = 0; i < N; i++) {
      const t0 = i / N * 6.2832, t1 = (i + 1) / N * 6.2832, tm = (t0 + t1) / 2, n = [X[0] * Math.cos(tm) + Y[0] * Math.sin(tm), X[1] * Math.cos(tm) + Y[1] * Math.sin(tm), X[2] * Math.cos(tm) + Y[2] * Math.sin(tm)];
      flat([at(a, t0, r), at(a, t1, r), at(b, t1, r1), at(b, t0, r1)], n, col, null, 1, 1, { fam });
    }
    if (caps) for (const [p, k, n] of [[a, r, Z.map((v) => -v)], [b, r1, Z]]) flat(Array.from({ length: N }, (_, i) => at(p, i / N * 6.2832, k)), n, col.map((v) => v * 0.82), null, 1, 1, { fam });
  };
  // A line that hangs between two points.
  const cable = (a, b, sag = 0.03, n = 6, w = 1.3, css = 'rgba(20,18,18,0.9)') => {
    let prev = a;
    for (let k = 1; k <= n; k++) { const u = k / n, q = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u - Math.sin(u * Math.PI) * sag]; wire(prev, q, w, css); prev = q; }
  };
  // A light in the air after dark, at the surface it gets out of.
  const glow = (x, y, z, css, s, a, o) => { if (dn && !massOnly) { const [gx, gy] = F(x, y); glowPool(ctx, cam, gx, gy, z, css, s, alpha * a * dn, o); } };

  // ── LETTERING ──
  // Whether the eye is in front of a wall on side `side` at `d`.
  const sees = (side, d) => {
    const v = side === 'f' || side === 'b' ? [0, d] : [d, 0], [ax, ay] = F(v[0], v[1]), [bx, by] = F(v[0] + OUTS[side][0], v[1] + OUTS[side][1]);
    return !faceAway(cam, ax, ay, bx - ax, by - ay);
  };
  // A picture on a wall between u0 and u1, laid left to right as you stand in front of it.
  const decal = (side, d, u0, u1, z0, z1, tex, a = 1) => {
    if (SHAPE_SINK || massOnly || !tex || !sees(side, d)) return;
    const rev = side === 'b' || side === 'e', L = rev ? u1 : u0, R = rev ? u0 : u1;
    const P = side === 'f' || side === 'b' ? (u, z) => W3(u, d, z) : (u, z) => W3(d, u, z);
    emitSurfaceTextAt(ctx, cam, [P(L, z1), P(R, z1), P(R, z0), P(L, z0)], tex, alpha * a, DETAIL_LIFT * 2, DETAIL_LIFT * 3);
  };
  // A word on a wall: neon by default, or `solid` for paint, which stays paint after dark.
  const sign = (text, css, side, d, u0, u1, z0, z1, { font = 'western', solid = false, a = 1 } = {}) => {
    if (SHAPE_SINK || massOnly || !sees(side, d)) return;
    decal(side, d, u0, u1, z0, z1, bakeSignText(text, css, solid ? 0 : dn ? 1 : 0, false, solid, true, { font, sub: false }), a);
  };
  // Bent tube round a closed or open run of points: pale glass by day, lit after dark.
  const neon = (pts, css, glowCss, w = 2) => { for (let i = 1; i < pts.length; i++) wire(pts[i - 1], pts[i], w, dn ? css : 'rgba(214,218,222,0.85)', { glow: dn ? 6 : 0, glowCss }); };

  // ── ONE BLOCK OF A BUILDING ──
  // The four walls round x0..x1, y0..y1, and what goes on them. `u` runs along a wall (x on the front and
  // back, y on the sides), and `out` stands off it.
  let wi = 0;
  const block = (x0, x1, y0, y1) => {
    const WALL = { f: y1, b: y0, w: x0, e: x1 };
    const at = (side, k) => WALL[side] + SGN[side] * FACE_EPS * k;
    const pt = (side, d, u, z) => (side === 'f' || side === 'b' ? [u, d, z] : [d, u, z]);
    const pane = (side, d, u0, u1, z0, z1, day, lit, a, lift, o) => flat([pt(side, d, u0, z1), pt(side, d, u1, z1), pt(side, d, u1, z0), pt(side, d, u0, z0)], OUTS[side], day, lit, a, lift, o);
    const wallBox = (side, u, out, hu, ho, z0, z1, p, s) => {
      const d = WALL[side] + SGN[side] * out;
      if (side === 'f' || side === 'b') box(u, d, hu, ho, z0, z1, p, true, s); else box(d, u, ho, hu, z0, z1, p, true, s);
    };
    const off = (side, u, out, z) => pt(side, WALL[side] + SGN[side] * out, u, z);

    // A window: a surround, the glass, its bars, a sill and a head, and as asked shutters, an air
    // conditioner, a neon tube round it, or a light spilling out. `glass` is the kind of room behind the
    // glass (gl/core/glsl/pane.js: 1 a home, 2 a shop, 4 a bar, 5 empty); `curtain` hangs one of ours instead, and `bare` hangs nothing.
    const win = (side, u, z0, z1, hw, o = {}) => {
      const i = wi++, lit = o.lit ?? roll(i) < 0.62, cols = o.cols || 2, rows = o.rows || 2, trim = o.trim || TRIM;
      pane(side, at(side, 1), u - hw - 0.009, u + hw + 0.009, z0 - 0.009, z1 + 0.009, trim, null, 1, 1.1);
      pane(side, at(side, 2), u - hw, u + hw, z0, z1, o.day || GLASS, lit ? o.light || WARM : DIM, 1, 1.3, o.glass ? { pane: o.glass } : null);
      if (!o.glass && !o.bare) {
        const c = roll(i + 40), cc = c < 0.33 ? [150, 40, 46] : c < 0.66 ? [196, 176, 132] : [64, 92, 120];
        pane(side, at(side, 3), u - hw, u - hw * 0.25, z0 + 0.004, z1, cc.map((v) => v * 0.8), lit ? mixc(cc, WARM, 0.55) : cc.map((v) => v * 0.35), 1, 1.4);
      }
      for (let k = 1; k < rows; k++) { const z = z0 + (z1 - z0) * k / rows; pane(side, at(side, 4), u - hw, u + hw, z - 0.0025, z + 0.0025, trim, null, 1, 1.5); }
      for (let k = 1; k < cols; k++) { const v = u - hw + 2 * hw * k / cols; pane(side, at(side, 4), v - 0.0025, v + 0.0025, z0, z1, trim, null, 1, 1.5); }
      wallBox(side, u, 0.010, hw + 0.016, 0.010, z0 - 0.020, z0 - 0.009, o.wood || 'ty_reach_saloon_dk', 100 + i);
      wallBox(side, u, 0.008, hw + 0.018, 0.008, z1 + 0.009, z1 + 0.022, o.wood || 'ty_reach_saloon_dk', 200 + i);
      if (o.shutters) for (const s of [-1, 1]) {
        const a = u + s * (hw + 0.012), b = u + s * (hw + 0.012 + hw * 0.85), c = Array.isArray(o.shutters) ? o.shutters : [92, 104, 84];
        pane(side, at(side, 1), Math.min(a, b), Math.max(a, b), z0, z1, c, null, 1, 1.2);
        for (const k of [0.33, 0.66]) { const z = z0 + (z1 - z0) * k; pane(side, at(side, 2), Math.min(a, b), Math.max(a, b), z - 0.002, z + 0.002, c.map((v) => v * 0.65), null, 1, 1.3); }
      }
      if (o.ac) {
        wallBox(side, u + hw * 0.3, 0.018, hw * 0.55, 0.018, z0 - 0.006, z0 + 0.034, 'ty_reach_grey', 300 + i);
        pane(side, at(side, 1), u + hw * 0.15, u + hw * 0.45, z0 - 0.10, z0 - 0.022, [70, 58, 44], null, 0.5, 1.05);
      }
      if (o.neon) {
        const [css, g] = o.neon === true ? ['rgba(255,63,180,0.95)', 'rgb(255,80,190)'] : o.neon, e = 0.016;
        neon([off(side, u - hw - e, 0.006, z0 - e), off(side, u + hw + e, 0.006, z0 - e), off(side, u + hw + e, 0.006, z1 + e), off(side, u - hw - e, 0.006, z1 + e), off(side, u - hw - e, 0.006, z0 - e)], css, g);
      }
      if (lit && o.spill) { const g = off(side, u, 0.04, (z0 + z1) / 2); glow(g[0], g[1], g[2], '255,190,110', 7, 0.3); }
      return lit;
    };
    // A plank door that isn't the street door: leaf, boards, a handle, a lamp over it.
    const door = (side, u, hw, z0, z1, o = {}) => {
      const c = o.col || [84, 62, 42];
      pane(side, at(side, 1), u - hw - 0.008, u + hw + 0.008, z0, z1 + 0.008, TRIM, null, 1, 1.1);
      pane(side, at(side, 2), u - hw, u + hw, z0, z1, c, null, 1, 1.3);
      for (let k = 1; k < 4; k++) { const v = u - hw + 2 * hw * k / 4; pane(side, at(side, 3), v - 0.0012, v + 0.0012, z0, z1, c.map((q) => q * 0.6), null, 1, 1.4); }
      pane(side, at(side, 4), u + hw * 0.62, u + hw * 0.8, z0 + (z1 - z0) * 0.42, z0 + (z1 - z0) * 0.52, [200, 170, 90], null, 1, 1.5);
      if (o.lamp !== false) lamp(side, u, z1 + 0.022, o.lamp);
    };
    // A bulkhead lamp on a bracket.
    const lamp = (side, u, z, css = '255,200,130', s = 7, a = 0.45) => {
      wallBox(side, u, 0.010, 0.007, 0.010, z, z + 0.008, 'ty_reach_iron', 400);
      pane(side, WALL[side] + SGN[side] * (0.020 + FACE_EPS), u - 0.006, u + 0.006, z - 0.006, z + 0.003, [170, 150, 110], [255, 224, 170], 1, 1.4);
      const g = off(side, u, 0.026, z - 0.006); glow(g[0], g[1], g[2], css, s, a);
    };
    // A gooseneck lamp reaching out over a painted sign and down at it.
    const goose = (side, u, z, reach = 0.055, css = '255,206,140') => {
      const p = [[0, 0], [reach * 0.45, 0.028], [reach * 0.85, 0.030], [reach, 0.012]].map(([d, h]) => off(side, u, d, z + h));
      for (let k = 1; k < p.length; k++) tube(p[k - 1], p[k], 0.0022, 5, [52, 50, 48]);
      const e = off(side, u, reach, z);
      tube(off(side, u, reach, z + 0.012), off(side, u, reach - 0.004, z - 0.002), 0.004, 8, [48, 70, 62], 'pump', false, 0.013);
      flat(Array.from({ length: 8 }, (_, i) => { const a = i / 8 * 6.2832; return [e[0] + Math.cos(a) * 0.011, e[1] + Math.sin(a) * 0.011, z - 0.0015]; }), [0, 0, -1], [180, 160, 120], [255, 226, 170], 1, 1.2);
      glow(e[0], e[1], z - 0.02, css, 6, 0.42);
    };
    // Lapped or battened boards and tin don't say how old they are; a drift of dust at the foot does.
    // Windward (west) walls get them. Each stretch has its own height.
    const drift = (side, u0, u1, h = 0.03, n = 5) => {
      const hs = Array.from({ length: n + 1 }, (_, i) => (i === 0 || i === n ? 0.15 : 0.5 + 0.5 * roll(700 + i + u0 * 31)) * h);
      for (let i = 0; i < n; i++) {
        const a = u0 + (u1 - u0) * i / n, b = u0 + (u1 - u0) * (i + 1) / n;
        flat([off(side, a, 0.001, hs[i]), off(side, b, 0.001, hs[i + 1]), off(side, b, 0.01 + hs[i + 1] * 1.6, 0.001), off(side, a, 0.01 + hs[i] * 1.6, 0.001)], [OUTS[side][0] * 0.5, OUTS[side][1] * 0.5, 0.86], DUST, null, 1, 1, { fam: 'gravel' });
      }
    };
    // Corner boards and a belt course: the timber frame shows on the outside of every board building here.
    const frame = (z0, z1, belts, p = 'ty_reach_saloon_dk', s = 0) => {
      for (const [k, [x, y]] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].entries()) box(x, y, 0.011, 0.011, z0, z1, p, false, s + k);
      for (const [k, z] of belts.entries()) box((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2 + 0.006, (y1 - y0) / 2 + 0.006, z - 0.006, z + 0.004, p, false, s + 4 + k);
    };
    return { at, pt, pane, wallBox, off, win, door, lamp, goose, drift, frame, WALL };
  };

  // ── ROOFS ──
  // Rows of boards (or strips of tin) filling the triangle under a pitched roof, on the plane `u`, facing `s` along the ridge.
  const gableEnd = (P, u, s, vm, hv, z, rise, col, tin) => {
    const N = tin ? 14 : 7, out = P(s, 0, 0);
    for (let i = 0; i < N; i++) {
      const c = col.map((v) => v * (tin ? (i % 2 ? 1.05 : 0.9) : 0.92 + 0.16 * roll(500 + i + s * 9)));
      if (tin) {
        const a = -1 + 2 * i / N, b = -1 + 2 * (i + 1) / N, ha = (1 - Math.abs(a)) * rise, hb = (1 - Math.abs(b)) * rise;
        flat([P(u, vm + a * hv, z), P(u, vm + b * hv, z), P(u, vm + b * hv, z + hb), P(u, vm + a * hv, z + ha)], out, c, null, 1, 1, { fam: 'plate' });
      } else {
        const a = i / N, b = (i + 1) / N, wa = hv * (1 - a), wb = hv * (1 - b);
        flat([P(u, vm - wa, z + rise * a), P(u, vm + wa, z + rise * a), P(u, vm + wb, z + rise * b), P(u, vm - wb, z + rise * b)], out, c, null, 1, 1, { fam: 'timber' });
      }
    }
  };
  // A pitched roof over x0..x1, y0..y1: it springs at `z` and rises `rise` to a ridge along `axis`. `pal` with
  // `tin` lays ribbed sheet down the slope, without it split shakes. `end` colours the wall under each end of it.
  const gable = ({ x0, x1, y0, y1, z, rise, axis = 'x', pal, tin = false, over = 0.022, verge = 0.018, n = 2, end = TINC, endTin = tin, wood = 'ty_reach_saloon_dk', s = 0, ends = [-1, 1] }) => {
    const ax = axis === 'x', P = (u, v, h) => (ax ? [u, v, h] : [v, u, h]);
    const u0 = ax ? x0 : y0, u1 = ax ? x1 : y1, v0 = ax ? y0 : x0, v1 = ax ? y1 : x1, vm = (v0 + v1) / 2, hv = (v1 - v0) / 2;
    const um = (u0 + u1) / 2, hu = (u1 - u0) / 2, top = z + rise, k = rise / hv, ze = z - over * k, a0 = u0 - verge, a1 = u1 + verge;
    const beam = (v, hv2, h0, h1, p, i) => { const c = P(um, v, 0); box(c[0], c[1], ax ? hu + verge : hv2, ax ? hv2 : hu + verge, h0, h1, p, true, s + i); };
    if (SHAPE_SINK) for (let i = 0; i < 3; i++) { const t = (i + 1) / 4, c = P(um, vm, 0), w = hv * (1 - t); box(c[0], c[1], ax ? hu - 0.004 : w, ax ? w : hu - 0.004, z + rise * i / 4 - 0.002, z + rise * t, pal, true, s + i); }
    beam(vm, 0.007, top - 0.006, top + 0.005, tin ? pal : wood, 5);                                   // the ridge
    for (const sd of [-1, 1]) {
      const ve = vm + sd * (hv + over), out = P(0, sd * rise, hv);
      beam(ve, 0.004, ze - 0.014, ze + 0.001, wood, 6 + sd);                                          // the gutter board
      for (let j = 0; j < n; j++) {
        const a = a0 + (a1 - a0) * j / n, b = a0 + (a1 - a0) * (j + 1) / n;
        clad([P(a, vm, top), P(b, vm, top), P(b, ve, ze), P(a, ve, ze)], out, pal, tin ? 'wall' : 'roof', s + j);
      }
      flat([P(a0, vm + sd * hv, z - 0.004), P(a1, vm + sd * hv, z - 0.004), P(a1, ve, ze - 0.004), P(a0, ve, ze - 0.004)], P(0, -sd * rise, -hv), [54, 44, 36], null, 1, 1);   // the soffit
      for (const e of [-1, 1]) {                                                                      // the barge boards down each end
        const u = e < 0 ? a0 : a1;
        flat([P(u, vm, top + 0.003), P(u, ve, ze + 0.003), P(u, ve, ze - 0.012), P(u, vm, top - 0.012)], P(e, 0, 0), TRIM, null, 1, 1, { fam: 'timber' });
        flat([P(u - e * verge, vm, top - 0.010), P(u, vm, top - 0.010), P(u, ve, ze - 0.010), P(u - e * verge, ve, ze - 0.010)], P(0, -sd * rise, -hv), [54, 44, 36], null, 1, 1);
      }
    }
    for (const e of ends) gableEnd(P, e < 0 ? u0 : u1, e, vm, hv, z, rise, end, endTin);
    return { ridge: top, slope: k, on: (u, v) => P(u, v, top - Math.abs(v - vm) * k), out: (sd) => P(0, sd * rise, hv) };
  };
  // A roof falling one way, from `zHi` on one side to `zLo` on side `to`: a lean-to, a porch, a canopy.
  const lean = ({ x0, x1, y0, y1, zHi, zLo, to = 'f', pal = 'ty_reach_rust', tin = true, wood = 'ty_reach_saloon_dk', s = 0, n = 1, thick = 0.008 }) => {
    const ax = to === 'f' || to === 'b', P = (u, v, h) => (ax ? [u, v, h] : [v, u, h]), sg = SGN[to];
    const u0 = ax ? x0 : y0, u1 = ax ? x1 : y1, hiV = sg > 0 ? (ax ? y0 : x0) : (ax ? y1 : x1), loV = sg > 0 ? (ax ? y1 : x1) : (ax ? y0 : x0);
    const um = (u0 + u1) / 2, hu = (u1 - u0) / 2, run = Math.abs(loV - hiV), drop = zHi - zLo;
    const beam = (v, h0, h1, i) => { const c = P(um, v, 0); box(c[0], c[1], ax ? hu : 0.004, ax ? 0.004 : hu, h0, h1, wood, true, s + i); };
    if (SHAPE_SINK) for (let i = 0; i < 3; i++) { const a = i / 3, b = (i + 1) / 3, vm = hiV + (loV - hiV) * (a + b) / 2, c = P(um, vm, 0), h = zHi - drop * b; box(c[0], c[1], ax ? hu : run / 6, ax ? run / 6 : hu, h - thick, h, pal, true, s + i); }
    beam(hiV - sg * -0.004, zHi - 0.012, zHi + 0.001, 4);
    beam(loV, zLo - 0.014, zLo + 0.001, 5);
    const out = P(0, sg * drop, run);
    for (let j = 0; j < n; j++) { const a = u0 + (u1 - u0) * j / n, b = u0 + (u1 - u0) * (j + 1) / n; clad([P(a, hiV, zHi), P(b, hiV, zHi), P(b, loV, zLo), P(a, loV, zLo)], out, pal, tin ? 'wall' : 'roof', s + j); }
    flat([P(u0, hiV, zHi - thick), P(u1, hiV, zHi - thick), P(u1, loV, zLo - thick), P(u0, loV, zLo - thick)], out.map((v) => -v), [58, 48, 40], null, 1, 1);
    for (const e of [-1, 1]) { const u = e < 0 ? u0 : u1; flat([P(u, hiV, zHi + 0.002), P(u, loV, zLo + 0.002), P(u, loV, zLo - thick - 0.002), P(u, hiV, zHi - thick - 0.002)], P(e, 0, 0), TRIM, null, 1, 1, { fam: 'timber' }); }
    return { on: (u, v) => P(u, v, zHi - drop * Math.abs(v - hiV) / run) };
  };

  // ── CARPENTRY ──
  // A post rail along x (or y): two rails and their balusters. The balusters are flats on both faces.
  const rail = (a, b, z, { h = 0.078, n = 12, p = 'ty_reach_saloon_dk', s = 0, col = [86, 66, 46] } = {}) => {
    const alongX = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    const hx = alongX ? Math.abs(b[0] - a[0]) / 2 : 0.0045, hy = alongX ? 0.0045 : Math.abs(b[1] - a[1]) / 2;
    box(mx, my, hx, hy, z + h, z + h + 0.009, p, true, s);
    box(mx, my, hx, hy, z + h * 0.3, z + h * 0.3 + 0.006, p, true, s + 1);
    for (let k = 0; k <= n; k++) {
      const u = k / n, x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u, w = 0.0028;
      for (const e of [-1, 1]) flat(alongX ? [[x - w, y + e * 0.003, z + h], [x + w, y + e * 0.003, z + h], [x + w, y + e * 0.003, z], [x - w, y + e * 0.003, z]] : [[x + e * 0.003, y - w, z + h], [x + e * 0.003, y + w, z + h], [x + e * 0.003, y + w, z], [x + e * 0.003, y - w, z]], alongX ? [0, e, 0] : [e, 0, 0], col, null, 1, 1.2);
    }
  };
  const post = (x, y, z0, z1, p = 'ty_reach_saloon_dk', r = 0.009, s = 0) => box(x, y, r, r, z0, z1, p, true, s);
  // A straight flight from a to b (its foot and its head), `w` half as wide as it is, with a hand rail on `side`.
  const flight = (a, b, w, { n = 9, p = 'ty_reach_porch', s = 0, rails = [1] } = {}) => {
    const alongX = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]), dx = (b[0] - a[0]) / n, dy = (b[1] - a[1]) / n, dz = (b[2] - a[2]) / n;
    for (let k = 0; k < n; k++) box(a[0] + dx * (k + 0.5), a[1] + dy * (k + 0.5), alongX ? Math.abs(dx) / 2 : w, alongX ? w : Math.abs(dy) / 2, a[2] + dz * (k + 1) - 0.009, a[2] + dz * (k + 1), p, true, s + k);
    for (const e of [-1, 1]) {
      const ox = alongX ? 0 : e * w, oy = alongX ? e * w : 0, out = alongX ? [0, e, 0] : [e, 0, 0];
      flat([[a[0] + ox, a[1] + oy, a[2] + 0.006], [b[0] + ox, b[1] + oy, b[2] + 0.004], [b[0] + ox, b[1] + oy, b[2] - 0.022], [a[0] + ox, a[1] + oy, Math.max(0, a[2] - 0.018)]], out, [66, 50, 36], null, 1, 1, { fam: 'timber' });   // the string
      if (rails.includes(e)) {
        tube([a[0] + ox, a[1] + oy, a[2] + 0.062], [b[0] + ox, b[1] + oy, b[2] + 0.062], 0.003, 5, [86, 66, 46], 'timber');
        for (const u of [0.04, 0.35, 0.66, 0.97]) tube([a[0] + ox + (b[0] - a[0]) * u, a[1] + oy + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u], [a[0] + ox + (b[0] - a[0]) * u, a[1] + oy + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u + 0.062], 0.0028, 4, [70, 54, 38], 'timber');
      }
    }
  };

  // ── THE 2077 BOLTED ON ──
  // A dish on a short post, its bowl tipped toward `aim` (radians in the plan).
  const dish = (x, y, zFoot, z, r, aim, s = 0) => {
    box(x, y, 0.005, 0.005, zFoot, z, 'ty_reach_grey', true, s);
    const ax = Math.cos(aim), ay = Math.sin(aim), t = 0.55, N = 12, C = [x + ax * r * 0.1, y + ay * r * 0.1, z];
    const ring = (k, b) => Array.from({ length: N }, (_, i) => { const a = i / N * 6.2832, c = Math.cos(a) * r * k, h = Math.sin(a) * r * k; return [C[0] - ay * c + (ax * h * Math.sin(-t)) + ax * b * Math.cos(t), C[1] + ax * c + (ay * h * Math.sin(-t)) + ay * b * Math.cos(t), C[2] + h * Math.cos(t) + b * Math.sin(t)]; });
    const rim = ring(1, r * 0.22), mid = ring(0.55, r * 0.04), D = [ax * Math.cos(t), ay * Math.cos(t), Math.sin(t)];
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N, lean2 = sub(C, mid[i]).map((v) => v * 0.6);
      for (const e of [1, -1]) {
        const c = e > 0 ? [206, 208, 212] : [140, 140, 142];
        flat([mid[i], mid[j], rim[j], rim[i]], D.map((v, q) => (v * r + lean2[q]) * e), c, null, 1, 1, { fam: 'metal' });
      }
    }
    for (const e of [1, -1]) flat(mid, D.map((v) => v * e), e > 0 ? [190, 192, 196] : [130, 130, 132], null, 1, 1, { fam: 'metal' });
    const tip = [C[0] + D[0] * r * 1.15, C[1] + D[1] * r * 1.15, C[2] + D[2] * r * 1.15];
    for (const i of [1, 5, 9]) tube(rim[i], tip, r * 0.03, 4, [120, 124, 130]);
    tube([tip[0] - D[0] * r * 0.12, tip[1] - D[1] * r * 0.12, tip[2] - D[2] * r * 0.12], tip, r * 0.1, 6, [70, 72, 76], 'metal', true);
  };
  // A solar panel by its corners: A and B along the low edge, C and D over them along the high one.
  const panelQ = (A, B, C, D, o = {}) => {
    const n = unit(cross(sub(B, A), sub(D, A))), out = n[2] < 0 ? n.map((v) => -v) : n;
    const P = (u, v, h = 0) => [0, 1, 2].map((i) => (A[i] * (1 - u) + B[i] * u) * (1 - v) + (D[i] * (1 - u) + C[i] * u) * v + out[i] * h);
    const cols = o.cols || 2, rows = o.rows || 3, e = 0.03, h = 0.0012;
    flat([P(0, 0), P(1, 0), P(1, 1), P(0, 1)], out, [150, 152, 156], null, 1, 1, { fam: 'metal' });
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) flat([P((i + e) / cols, (j + e) / rows, h), P((i + 1 - e) / cols, (j + e) / rows, h), P((i + 1 - e) / cols, (j + 1 - e) / rows, h), P((i + e) / cols, (j + 1 - e) / rows, h)], out, o.col || (((i + j) & 1) ? [26, 34, 66] : [32, 42, 78]), null, 1, 1, { fam: 'tile' });
  };
  // The same with its low edge at y0 and its high edge at y1, for a slope that falls along y.
  const panel = (x0, w, y0, y1, z0, z1, o) => panelQ([x0, y0, z0], [x0 + w, y0, z0], [x0 + w, y1, z1], [x0, y1, z1], o);
  // An aerial: a stick, its cross bars, and a guy or two.
  const aerial = (x, y, z0, z1, { bars = 2, w = 0.03, s = 0, guys = [] } = {}) => {
    box(x, y, 0.004, 0.004, z0, z1, 'ty_reach_grey', true, s);
    for (let k = 0; k < bars; k++) { const z = z1 - 0.02 - k * 0.035, h = w * (1 - k * 0.18); tube([x - h, y, z], [x + h, y, z], 0.0016, 4, [150, 154, 160]); }
    for (const g of guys) wire([x, y, z1 - 0.03], g, 0.9, 'rgba(90,92,96,0.9)');
  };
  // A condenser: a sheet-metal box with a fan in its lid.
  const condenser = (x, y, z, hx = 0.034, hy = 0.028, h = 0.045, s = 0) => {
    box(x, y, hx, hy, z, z + h, 'ty_reach_skin', true, s);
    const N = 10, r = Math.min(hx, hy) * 0.8, ring = (k) => Array.from({ length: N }, (_, i) => [x + Math.cos(i / N * 6.2832) * r * k, y + Math.sin(i / N * 6.2832) * r * k, z + h + 0.0012 * (2 - k)]);
    flat(ring(1), [0, 0, 1], [40, 42, 44], null, 1, 1.1); flat(ring(0.35), [0, 0, 1], [120, 122, 124], null, 1, 1.2);
    for (let i = 0; i < 4; i++) flat([[x - hx * 0.85, y + hy + FACE_EPS, z + h * (0.2 + i * 0.18)], [x + hx * 0.85, y + hy + FACE_EPS, z + h * (0.2 + i * 0.18)], [x + hx * 0.85, y + hy + FACE_EPS, z + h * (0.27 + i * 0.18)], [x - hx * 0.85, y + hy + FACE_EPS, z + h * (0.27 + i * 0.18)]], [0, 1, 0], [70, 70, 68], null, 1, 1.2);
  };
  // A camera on a bracket, with its red dot after dark. `aim` is the way it looks in the plan.
  const camera = (x, y, z, ax = 0, ay = 1) => {
    tube([x, y, z], [x + ax * 0.018, y + ay * 0.018, z - 0.004], 0.0055, 6, [170, 172, 174], 'pump', true);
    tube([x - ax * 0.012, y - ay * 0.012, z + 0.008], [x, y, z], 0.002, 4, [70, 70, 72]);
    glow(x + ax * 0.02, y + ay * 0.02, z - 0.004, '255,40,40', 2.5, 0.8, { air: true });
  };
  // A water tank: staves and hoops on four braced legs, a low cone for a lid.
  const waterTank = (x, y, zFoot, legs, r, h, s = 0, col = [118, 92, 64]) => {
    const z = zFoot + legs;
    for (const [ox, oy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(x + ox * r * 0.72, y + oy * r * 0.72, 0.005, 0.005, zFoot, z, 'ty_reach_iron', true, s);
    if (legs > 0.03) for (const [p, q] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) { const k = r * 0.72; wire([x + p[0] * k, y + p[1] * k, zFoot + 0.01], [x + q[0] * k, y + q[1] * k, z - 0.01], 1, dim([90, 84, 78])); wire([x + q[0] * k, y + q[1] * k, zFoot + 0.01], [x + p[0] * k, y + p[1] * k, z - 0.01], 1, dim([90, 84, 78])); }
    drum(x, y, z, z + h, r, r * 0.97, 14, col);
    drum(x, y, z + h, z + h + r * 0.34, r * 1.06, r * 0.08, 14, [92, 76, 58]);
    for (const k of [0.18, 0.5, 0.82]) hoop(x, y, z + h * k, r * 1.012, 14, 'rgba(40,34,30,0.85)');
  };
  // A power pole: the stick, a crossarm with its insulators, and where the lines tie on.
  const pole = (x, y, h, { arm = 0.05, along = 'x', s = 0 } = {}) => {
    box(x, y, 0.008, 0.008, 0, h, 'ty_reach_saloon_dk', true, s);
    box(x, y, along === 'x' ? arm : 0.005, along === 'x' ? 0.005 : arm, h - 0.045, h - 0.036, 'ty_reach_saloon_dk', true, s + 1);
    const tie = [];
    for (const k of [-0.85, -0.35, 0.35, 0.85]) { const p = along === 'x' ? [x + arm * k, y, h - 0.036] : [x, y + arm * k, h - 0.036]; tube(p, [p[0], p[1], p[2] + 0.014], 0.0035, 6, [150, 176, 166], 'tile', true, 0.0028); tie.push([p[0], p[1], p[2] + 0.014]); }
    return tie;
  };

  // ── THE GROUND ──
  const barrel = (x, y, z = 0, { r = 0.019, h = 0.05, col = [108, 78, 48] } = {}) => { drum(x, y, z, z + h, r, r, 10, col); for (const k of [0.27, 0.76]) hoop(x, y, z + h * k, r * 1.025, 10, 'rgba(40,34,30,0.8)'); };
  const crate = (x, y, z, r = 0.022, s = 0) => {
    box(x, y, r, r, z, z + r * 1.7, 'ty_reach_board', true, s);
    for (const [sd, dx, dy] of [['x', 0, 1], ['x', 0, -1], ['y', 1, 0], ['y', -1, 0]]) {
      const e = r + FACE_EPS, q = (u, h) => (sd === 'x' ? [x + u, y + dy * e, z + h] : [x + dx * e, y + u, z + h]), t = r * 0.16, H = r * 1.7;
      for (const [h0, h1] of [[0, t * 1.2], [H - t * 1.2, H]]) flat([q(-r, h1), q(r, h1), q(r, h0), q(-r, h0)], [dx, dy, 0], [78, 60, 40], null, 1, 1.2);
    }
  };
  const bench = (x, y, z, w = 0.05, s = 0) => { box(x, y, w, 0.012, z + 0.024, z + 0.030, 'ty_reach_porch', true, s); for (const e of [-1, 1]) box(x + e * w * 0.88, y, 0.004, 0.010, z, z + 0.024, 'ty_reach_saloon_dk', true, s + 1); };
  // A hitching rail along x.
  const hitch = (x, y, w, s = 0) => { for (const e of [-1, 1]) box(x + e * w, y, 0.006, 0.006, 0, 0.055, 'ty_reach_saloon_dk', true, s); box(x, y, w + 0.01, 0.004, 0.046, 0.054, 'ty_reach_saloon_dk', true, s + 1); };
  // A cart wheel standing in the plane of x: rim, spokes and hub.
  const wheel = (x, y, r, col = [104, 80, 54]) => {
    const N = 12, p = (t, q) => [x + Math.cos(t) * q, y, r + Math.sin(t) * q];
    for (let i = 0; i < N; i++) tube(p(i / N * 6.2832, r * 0.93), p((i + 1) / N * 6.2832, r * 0.93), r * 0.09, 4, i % 4 ? col : col.map((v) => v * 0.8), 'timber');
    for (let i = 0; i < 8; i++) tube(p(i / 8 * 6.2832 + 0.2, r * 0.12), p(i / 8 * 6.2832 + 0.2, r * 0.9), r * 0.05, 4, col, 'timber');
    tube([x, y - r * 0.16, r], [x, y + r * 0.16, r], r * 0.17, 8, [58, 52, 48], 'metal', true);
  };
  // A hover bike, nose along x: a low body, a saddle, its two fan pods, its bars, and a glow under it after dark.
  const bike = (x, y, { col = [60, 64, 70], css = '80,220,255', s = 0 } = {}) => {
    box(x, y, 0.036, 0.009, 0.020, 0.034, 'ty_reach_iron', true, s);
    box(x - 0.006, y, 0.016, 0.007, 0.034, 0.041, 'ty_reach_saloon_dk', true, s + 1);
    for (const e of [-1, 1]) drum(x + e * 0.036, y, 0.014, 0.030, 0.013, 0.013, 10, col, [30, 32, 36]);
    tube([x + 0.022, y, 0.034], [x + 0.016, y, 0.054], 0.002, 4, [120, 124, 130]); tube([x + 0.016, y - 0.014, 0.054], [x + 0.016, y + 0.014, 0.054], 0.002, 4, [120, 124, 130]);
    glow(x, y, 0.012, css, 6, 0.45);
  };
  const charger = (x, y, s = 0) => {
    box(x, y, 0.008, 0.008, 0, 0.075, 'ty_reach_grey', true, s);
    flat([[x - 0.005, y + 0.008 + FACE_EPS, 0.068], [x + 0.005, y + 0.008 + FACE_EPS, 0.068], [x + 0.005, y + 0.008 + FACE_EPS, 0.055], [x - 0.005, y + 0.008 + FACE_EPS, 0.055]], [0, 1, 0], [40, 120, 140], [110, 240, 255], 1, 1.5);
    glow(x, y + 0.012, 0.06, '90,230,255', 5, 0.5);
  };
  // A lantern hung from a ceiling at z.
  const lantern = (x, y, z, css = '255,200,130') => {
    box(x, y, 0.010, 0.010, z - 0.034, z - 0.008, 'ty_reach_iron', true, 90);
    for (const [ax, ay] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const e = 0.010 + FACE_EPS, q = (u, h) => [x + (ax ? ax * e : u), y + (ay ? ay * e : u), h]; flat([q(-0.007, z - 0.012), q(0.007, z - 0.012), q(0.007, z - 0.030), q(-0.007, z - 0.030)], [ax, ay, 0], [140, 120, 80], [255, 214, 150], 1, 1.4); }
    glow(x, y, z - 0.022, css, 9, 0.45);
  };

  return {
    dn, dusk, yaw, roll, box, slab, drum, flat, clad, wire, dim, hoop, tube, cable, glow, sees, decal, sign, neon, block,
    gable, lean, rail, post, flight, dish, panel, panelQ, aerial, condenser, camera, waterTank, pole, barrel, crate, bench, hitch, wheel, bike, charger, lantern,
  };
}
