// The hover car dealership: a maker's flagship showroom for mini VTOLs (docs/proposals/vtol-dealership.md).
//
// Every arm takes drawTypeModelArm's arguments and its prologue locals, in this order:
//   (ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis)
//
// `vtol_dealer` is a TYPE arm and carries nothing of Coldwater's and nothing of any maker's: any facade
// with `building_type: vtol_dealer` draws through it, the name on its girder is the tile's own, and the
// emblem, the lettering, the paint and the cars are client/shared/dealer-display.js's, the table the
// showroom in ROOM reads too.
//
// WHAT IT IS: a tall hall of black plate and glass held in a crane gantry. Painted steel columns carry a
// deep girder round both street sides, and the girder is the sign. On the corner of the roof a bolted
// octagon stands on edge, square to the junction, with a car going through it.
//
// Local frame: +y is the street the door is on, -x the other glazed side (a dealership wants a corner
// plot) and +x the party wall. The plan's numbers are DEALER_PLAN's, which the room in ROOM is laid out from.
//
// ⚠ IN TILE UNITS, NEVER fh AND h, the `car_park` arm's reason: a car is 4.6 m whatever the tile
//    rolled, and the showroom is built round the cars. About 18 m to the tile, and z is the same unit.
// ⚠ THE ROOF PAD IS AT THE TILE'S CENTRE, ON THE ROOF. A facade that is also a VTOL-only field is a
//    rooftop pad to the cockpit, caught at `modelTopZAt` of the tile's middle (windshield.js
//    drawRoofPadCatch). So nothing taller than the slab may stand over the middle of the tile.
// ⚠ THE CARS AND THE RING ARE ADORNMENT. They're flats, so the shape capture, the collision and the
//    shadows never see them, and the model stays the same whoever is parked on the pad.
// ⚠ NO FACE EXISTS BY NIGHT ONLY (lot-buildings.js): the night mesh pairs with the day one face
//    for face, so every flat is always emitted and only its colour follows the hour.
// ⚠ A FLAT IS ONLY LIT AFTER DARK IF ITS NIGHT COLOUR SAYS SO. The mesh shader (gl/context.js) dims a flat
//    and takes its colour out at night unless it's much brighter by night than by day, or strongly coloured
//    and bright. A car behind the glass kept its day paint and came out grey; `litPaint` is what stops that.
// ⚠ NOTHING MOVES. The fans and the crane stand still: building-styles §4.5 keeps movement rare.
import {
  DETAIL_LIFT, FACE_EPS, SHAPE_SINK, SIGN_WORD, bakeSignText, clamp, draw3DBoxAt,
  emitFlat, emitSurfaceText, emitWire, faceYaw, flatsDropped, glowPool, helideck,
  markDoorway, massDropped, nearOrMesh, reserveSignBand, rgb,
} from '../../windshield.js';
import { aircraftFaces, faceBaseRgb, liveryPalette, standFaces } from '../../aircraft3d.js';
import {
  DEALER_FEATURE, DEALER_PLAN, dealerBay, dealerCar, dealerEmblem, dealerPaints, dealerPieces, dealerPylonCar,
  dealerSet, dealerStyle, stencilWord,
} from '../../../../../shared/dealer-display.js';

const TILE_M = DEALER_PLAN.tileM;
// The plan, in tile units.
const D = {
  XW: DEALER_PLAN.x0, XE: 0.44, XI: DEALER_PLAN.x1,                    // the other glazed side, the party wall's outer and inner faces
  YF: DEALER_PLAN.yFront, YB: -0.44, YC: DEALER_PLAN.yBack,           // the front glass, the back wall, the core's showroom face
  FLOOR: DEALER_PLAN.floor, CEIL: DEALER_PLAN.ceil, ROOF: DEALER_PLAN.ceil + 0.030,
  G0: 0.366, G1: 0.506,                  // the sign girder, bottom flange to top flange
  EDGE: 0.446,                           // the girder's outer face, front and west; the slab stops short of it
  DOOR_X: DEALER_PLAN.doorX, DOOR_W: DEALER_PLAN.doorHalf, DOOR_TOP: 0.130,
  PAD_R: 0.17,
  // The ring on the corner: its middle in plan, its radius, how deep it is, and how high its middle stands.
  RING: { at: [-0.328, 0.328], r: 0.208, depth: 0.050, z: 0.640, car: 0.040, pitch: -0.15 },
  // the lift head on the roof, over the shaft the showroom's lift car runs in (the car stands behind the core's
  // face at the room's `in` door, 2.1 m east of the middle), with its doors onto the Sky Pad
  LIFT: [0.117, -0.274], LIFT_HX: 0.068, LIFT_HY: 0.064, LIFT_H: 0.160,
};
const CORE = 'ty_sdeck_black', STEEL = 'ty_hf_mirror', SLAB = 'ty_sdeck_black';
const STEEL_RGB = [176, 190, 204];

const mix = (a, b, k) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k);
const cl = (c) => c.map((v) => Math.round(clamp(v, 0, 255)));
// Newell's normal of a polygon.
export function normalOf(q) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i], b = q[(i + 1) % q.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

// ── A DISPLAY CAR ─────────────────────────────────────────────────────────────────────────────
// One car's faces in model units (f fore, g right, h up) with their paint, per car and detail.
// Fine is the body and glass with the coarse fan ducts and no feet (the fine ducts are two thirds
// of a car's faces, and neither they nor the feet can be seen through a showroom window); coarse is
// the mesh's own far level. The cars are most of this model's faces: scripts/shapes/glmesh.budget.json.
const _cars = new Map();
function carModel(car, fine) {
  const lv = car.livery || {};
  const key = `${car.cls}|${lv.variant || ''}|${lv.base || ''}|${lv.trim || ''}|${fine ? 1 : 0}${car.clean ? '|clean' : ''}|${lv.pattern || ''}|${lv.parts ? JSON.stringify(lv.parts) : ''}`;
  let mdl = _cars.get(key);
  if (mdl) return mdl;
  const variant = lv.variant && lv.variant !== 'stock' ? lv.variant : '';   // a paint scheme, or a 2076 body under any paint
  let faces;
  try {
    const coarse = aircraftFaces(car.cls, 0, false, variant) || [];
    faces = fine ? (standFaces(car.cls, false, variant) || []).filter((f) => f.role !== 'nacelle' && f.role !== 'gear' && f.role !== 'strut').concat(coarse.filter((f) => f.role === 'nacelle')) : coarse;
  } catch { faces = []; }
  const pal = liveryPalette(lv, car.cls);
  let f0 = Infinity, f1 = -Infinity, g0 = Infinity, g1 = -Infinity, h0 = Infinity;
  const out = [];
  for (const fc of faces) {
    if (!fc.p || fc.p.length < 3 || fc.role === 'rotor') continue;
    if (car.clean && (fc.role === 'gear' || fc.role === 'strut')) continue;   // wheels up: one that hangs as if it's flying
    for (const p of fc.p) { f0 = Math.min(f0, p[0]); f1 = Math.max(f1, p[0]); g0 = Math.min(g0, p[1]); g1 = Math.max(g1, p[1]); h0 = Math.min(h0, p[2]); }
    // the coarse ducts carry no paint slot, so they take the body's colour, a shade down: a Brakk's are painted
    const c = faceBaseRgb(fc, pal) || [120, 120, 120];
    out.push({ p: fc.p, c: fc.role === 'nacelle' ? c.map((v) => v * 0.86) : c });
  }
  mdl = { faces: out, cf: (f0 + f1) / 2, cg: (g0 + g1) / 2, h0, len: Math.max(1e-6, f1 - f0) };
  if (_cars.size > 24) _cars.delete(_cars.keys().next().value);
  _cars.set(key, mdl);
  return mdl;
}
// A painted face's colour after dark, standing in light: its own paint, brighter by enough that the shader takes
// it for lit (the ⚠ at the top). Black stays black: what's added goes in with the paint, in the paint's own hue.
// `k` is how hard the lamp over it is.
export const litPaint = (c, k = 1) => { const m = Math.max(c[0], c[1], c[2], 1), add = 40 * k * clamp(m / 90, 0.25, 1); return c.map((v) => v * 1.10 + add * v / m); };
// Stand `car` with its middle over local (cx, cy), its lowest point at `z`, its nose along `nose`,
// pitched nose-up by `pitch` radians. `fine` false keeps to the mesh's far level however near you are. `roll` drops its
// right side by that many radians, and `own(x, y)` says whether a face with its middle there is this tile's to draw,
// for a building on more than one.
export function displayCar(ctx, cam, W3, car, cx, cy, z, nose, pitch, alpha, dn, fine = true, roll = 0, own = null) {
  if (SHAPE_SINK || flatsDropped()) return;
  const mdl = carModel(car, fine && nearOrMesh());
  if (!mdl.faces.length) return;
  const s = (car.metres || 4.6) / TILE_M / mdl.len;
  const [nx, ny] = nose, rx = -ny, ry = nx;          // the car's right, in a frame where +y is toward the viewer's street
  const cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  for (const fc of mdl.faces) {
    const q = fc.p.map((p) => {
      const f = (p[0] - mdl.cf) * s;
      let g = (p[1] - mdl.cg) * s, hh = (p[2] - mdl.h0) * s;
      if (roll) [g, hh] = [g * cr + hh * sr, hh * cr - g * sr];
      const f2 = f * cp - hh * sp, h2 = f * sp + hh * cp;
      return [cx + f2 * nx + g * rx, cy + f2 * ny + g * ry, z + h2];
    });
    if (own && !own(q.reduce((a, p) => a + p[0], 0) / q.length, q.reduce((a, p) => a + p[1], 0) / q.length)) continue;
    const n = normalOf(q), k = clamp(0.62 + 0.30 * Math.abs(n[2]) + 0.10 * (n[1] * 0.8 - n[0] * 0.4), 0.42, 1.08), day = fc.c.map((v) => v * k);
    emitFlat(ctx, cam, q.map((p) => W3(p[0], p[1], p[2])), rgb(cl(dn ? mix(day, litPaint(day, car.lamp || 1), dn) : day)), alpha, { lift: DETAIL_LIFT });
  }
}

export const DEALERSHIP_ARMS = {
  vtol_dealer(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
    const dn = night ? clamp(+night, 0, 1) : 0, dusk = 1 - 0.55 * dn, yaw = faceYaw(E);
    const box = (lx, ly, hx, hy, z0, z1, p, roof = true, s = 0) => {
      if (massDropped()) return;
      const [x, y] = F(lx, ly);
      draw3DBoxAt(ctx, cam, x, y, hx, z0, z1, p, seed + s, night, alpha, roof, yaw, hy);
    };
    // A flat in the model's frame, facing local `out`; `day` and `lit` are [r,g,b], and `a` its own alpha.
    const O = W3(0, 0, 0);
    const flat = (pts, out, day, lit, a = 1, lift = 1) => {
      if (SHAPE_SINK || flatsDropped()) return;
      const Dw = W3(out[0], out[1], out[2]), o = [Dw[0] - O[0], Dw[1] - O[1], Dw[2] - O[2]];
      let q = pts.map((p) => W3(p[0], p[1], p[2]));
      const n = normalOf(q);
      if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0) q = q.reverse();
      emitFlat(ctx, cam, q, rgb(cl(lit ? mix(day, lit, dn) : day.map((v) => v * dusk))), alpha * a,
        { lift: DETAIL_LIFT * lift, cullN: Math.abs(o[2]) < 0.8 ? [o[0], o[1]] : undefined });
    };
    // A wall panel: on the plane `axis` = `d`, from `u0` to `u1` along the wall and `z0` to `z1` up.
    const OUTS = { f: [0, 1, 0], b: [0, -1, 0], w: [-1, 0, 0], e: [1, 0, 0] };
    const pane = (side, d, u0, u1, z0, z1, day, lit, a, lift) => {
      const P = side === 'f' || side === 'b' ? (u, z) => [u, d, z] : (u, z) => [d, u, z];
      flat([P(u0, z1), P(u1, z1), P(u1, z0), P(u0, z0)], OUTS[side], day, lit, a, lift);
    };
    const word = (side, d, u0, u1, z0, z1, label, ink, lit, font = 'condensed') => {
      if (SHAPE_SINK || !label) return;
      const tex = bakeSignText(label, ink, lit && night ? 1 : 0, false, true, true, { font, fit: (u1 - u0) / (z1 - z0), sub: false });
      if (!tex) return;
      // read left to right from outside: from the front the viewer's right is +x, from the -x side it's +y
      const P = side === 'f' ? (u, z) => [...F(u, d), z] : (u, z) => [...F(d, u), z];
      const q = [[u0, z1], [u1, z1], [u1, z0], [u0, z0]].map(([u, z]) => { const [wx, wy, wz] = P(u, z); return cam.proj(wx, wy, wz); });
      if (q.every((p) => p.f > 0.12)) emitSurfaceText(ctx, cam, q, tex, false, alpha, DETAIL_LIFT * 2, false, DETAIL_LIFT * 2.5);
    };
    const { XW, XE, XI, YF, YB, YC, FLOOR, CEIL, ROOF, G0, G1, EDGE } = D;
    const paint = dealerPaints(), style = dealerStyle(), WALL = [84, 88, 96], WALL_LIT = [128, 134, 144];
    // The shared pieces (dealer-display.js), each a flat in its paint: by day shaded by which way it faces, after
    // dark by its own lit colour. A piece of more than four points goes out as a fan.
    const pieces = (list) => {
      if (SHAPE_SINK || flatsDropped()) return;
      for (const g of list) {
        const n = g.n, s = g.glow ? 1 : 0.70 + 0.24 * n[2] + 0.14 * n[1] - 0.08 * n[0], day = g.c.map((v) => v * s), lit = g.lit ? g.lit.map((v) => v * (g.glow ? 1 : 0.5 + s * 0.5)) : null;
        for (let j = 1; j + 1 < g.p.length; j += 2) flat([g.p[0], g.p[j], g.p[j + 1], ...(g.p[j + 2] ? [g.p[j + 2]] : [])], n, day, lit, 1, 1.2);
      }
    };
    // A drawing of marks and fields (an emblem, a stencilled word) on a wall: (u, v) in its own units, `k` to the tile.
    const device = (side, d, u0, z0, k, list, mark, markLit, field) => {
      const dir = side === 'f' ? 1 : -1;
      list.forEach((piece, n) => {
        const on = piece.tone !== 'field', off = d + dir * FACE_EPS * (1 + 2 * n / list.length);
        const pts = piece.p.map(([u, v]) => (side === 'f' ? [u0 + u * k, off, z0 + v * k] : [off, u0 + u * k, z0 + v * k]));
        for (let j = 1; j + 1 < pts.length; j += 2) flat([pts[0], pts[j], pts[j + 1], ...(pts[j + 2] ? [pts[j + 2]] : [])], OUTS[side], on ? mark : field, on ? markLit : field, 1, on ? 1.8 : 1.6);
      });
    };
    const LINE = (a, b, w = 1.8, glow = 5) => {
      if (!SHAPE_SINK) emitWire(ctx, cam, W3(...a), W3(...b), w, night ? `rgba(${style.line.join(',')},0.95)` : 'rgba(150,158,168,0.55)', alpha, { pull: 0.02, glow: night ? glow : 0, glowCss: `rgb(${style.line.join(',')})` });
    };

    // 1) THE MASS. A floor slab, the black plate core across the back, the party wall, the roof slab, and the
    //    girder standing round the slab's two street edges.
    box((XW + XE) / 2, (YB + YF) / 2 + 0.01, (XE - XW) / 2 + 0.012, (YF - YB) / 2 + 0.014, 0, FLOOR, 'ty_wh_metal', true, 0);
    //    The core and the party wall stand a hair behind the hall's own wall panels (section 3), so what the shared set
    //    hangs a couple of centimetres off those walls is in front of both.
    const BK = 0.005;
    box((XW + XE) / 2, (YB + YC - BK) / 2, (XE - XW) / 2, (YC - BK - YB) / 2, FLOOR, CEIL, CORE, false, 1);
    box((XI + BK + XE) / 2, (YC + YF) / 2, (XE - XI - BK) / 2, (YF - YC) / 2, FLOOR, CEIL, CORE, false, 2);
    box(0.004, -0.004, 0.436, 0.436, CEIL, ROOF, SLAB, true, 3);
    const GT = 0.011;
    box(0, EDGE - GT, EDGE, GT, G0, G1, CORE, true, 4);
    box(-EDGE + GT, (YB + EDGE - 2 * GT) / 2, GT, (EDGE - 2 * GT - YB) / 2, G0, G1, CORE, true, 5);
    // Dark posts at the glass's corners and between its panes, floor to slab.
    const POSTS_F = [XW, -0.12, 0.155, D.DOOR_X - D.DOOR_W - 0.012, D.DOOR_X + D.DOOR_W + 0.012];
    const POSTS_W = [YC, 0.08];
    for (const [i, x] of POSTS_F.entries()) box(x, YF, 0.004, 0.004, FLOOR, CEIL, CORE, false, 10 + i);
    for (const [i, y] of POSTS_W.entries()) box(XW, y, 0.004, 0.004, FLOOR, CEIL, CORE, false, 20 + i);

    // 2) THE GANTRY, in the maker's paint: I-section columns out in front of the glass, two of them making the
    //    door's own portal, and the girder's flanges and ribs.
    { const G = dealerPieces(), zc = G0 / 2, hz = G0 / 2;
      const column = (x, y, turn) => {   // `turn`: its flanges face the west street, not the front
        const at = (a, b) => (turn ? [x + b, y + a] : [x + a, y + b]), hs = (a, b) => (turn ? [b, a] : [a, b]);
        for (const b of [-0.013, 0.013]) G.box([...at(0, b), zc], [...hs(0.017, 0.0028), hz], paint.accent, 'tu');
        G.box([...at(0, 0), zc], [...hs(0.003, 0.0102), hz], paint.accent, turn ? 'tuew' : 'tufb');
        G.box([x, y, 0.010], [0.023, 0.021, 0.010], paint.plate, 'u');
      };
      column(-0.424, 0.424, false); column(0.236, 0.424, false); column(0.386, 0.424, false);
      column(-0.424, -0.020, true); column(-0.424, YB + 0.018, true);
      for (const z of [G0, G1]) {
        G.box([0, EDGE - 0.010, z], [EDGE + 0.010, 0.020, 0.0055], paint.accent);
        G.box([-EDGE + 0.010, (YB + EDGE - 0.030) / 2, z], [0.020, (EDGE - 0.030 - YB) / 2, 0.0055], paint.accent, 'f');
      }
      for (const x of [-EDGE + 0.006, 0.026, EDGE - 0.006]) G.box([x, EDGE + 0.004, (G0 + G1) / 2], [0.005, 0.0045, (G1 - G0) / 2 - 0.0055], paint.accent, 'btu');
      for (const y of [YB + 0.006, -0.20, 0.40]) G.box([-EDGE - 0.004, y, (G0 + G1) / 2], [0.0045, 0.005, (G1 - G0) / 2 - 0.0055], paint.accent, 'etu');
      // a run of light under the girder's bottom flange on both streets, washing the pavement and the glass
      G.box([0, EDGE - 0.030, G0 - 0.0065], [EDGE - 0.03, 0.004, 0.002], paint.lamp, 'bt'); G.box([-EDGE + 0.030, -0.01, G0 - 0.0065], [0.004, 0.40, 0.002], paint.lamp, 'et');
      pieces(G.list);
    }

    // 3) THE HALL BEHIND THE GLASS: dark plate walls and ceiling and a pale floor, then the shared set and the cars.
    flat([[XW, YC, CEIL - 0.001], [XI, YC, CEIL - 0.001], [XI, YF, CEIL - 0.001], [XW, YF, CEIL - 0.001]], [0, 0, -1], [52, 55, 62], [62, 66, 74]);
    flat([[XW, YC, FLOOR + 0.0006], [XI, YC, FLOOR + 0.0006], [XI, YF, FLOOR + 0.0006], [XW, YF, FLOOR + 0.0006]], [0, 0, 1], [186, 188, 190], [226, 226, 222]);
    pane('f', YC, XW, XI, FLOOR, CEIL, WALL, WALL_LIT);
    pane('w', XI, YC, YF, FLOOR, CEIL, WALL, WALL_LIT);
    pieces(dealerSet());
    for (const y of [0.215, -0.05]) LINE([XW + 0.03, y, CEIL - 0.003], [XI - 0.03, y, CEIL - 0.003], 2, 5);
    for (const [where, t] of Object.entries(DEALER_PLAN.tables)) {
      const bay = dealerBay(where), [px, py] = F(...t.at);
      if (!bay) continue;
      displayCar(ctx, cam, W3, dealerCar(bay), t.at[0], t.at[1], FLOOR + t.h + 0.0005, t.nose, 0, alpha, dn);
      if (night) glowPool(ctx, cam, px, py, FLOOR + 0.05, '255,250,236', 14, alpha * 0.22 * dn);
    }
    { const H = DEALER_PLAN.hung; displayCar(ctx, cam, W3, dealerCar(dealerBay('hung')), H.at[0], H.at[1], H.z, H.nose, 0, alpha, dn, false); }

    // 4) THE GLASS. Thin sheets with their own alpha, so the room shows through them; a head rail
    //    under the slab and a foot rail on the floor hold them.
    const SHEET_DAY = [118, 150, 166], SHEET_LIT = [150, 176, 190], SHEET_A = 0.08, RAIL = [34, 36, 40];
    const front = [...POSTS_F.slice(0, 4)], yG = YF + FACE_EPS;
    for (let i = 0; i < front.length - 1; i++) pane('f', yG, front[i] + 0.004, front[i + 1] - 0.004, FLOOR, CEIL, SHEET_DAY, SHEET_LIT, SHEET_A, 1.2);
    pane('f', yG, POSTS_F[4] + 0.004, XI, FLOOR, CEIL, SHEET_DAY, SHEET_LIT, SHEET_A, 1.2);
    pane('f', yG, POSTS_F[3] + 0.004, POSTS_F[4] - 0.004, D.DOOR_TOP + 0.012, CEIL, SHEET_DAY, SHEET_LIT, SHEET_A, 1.2);   // over the door
    pane('w', XW - FACE_EPS, YC + 0.004, 0.08 - 0.004, FLOOR, CEIL, SHEET_DAY, SHEET_LIT, SHEET_A, 1.2);
    pane('w', XW - FACE_EPS, 0.08 + 0.004, YF - 0.004, FLOOR, CEIL, SHEET_DAY, SHEET_LIT, SHEET_A, 1.2);
    for (const z of [FLOOR, CEIL - 0.006]) {
      pane('f', yG + FACE_EPS, XW, XI, z, z + 0.006, RAIL, null, 1, 1.4);
      pane('w', XW - FACE_EPS * 2, YC, YF, z, z + 0.006, RAIL, null, 1, 1.4);
    }

    // 5) THE DOOR, a pair of clear glass leaves in the front between the portal's columns, the showroom behind them.
    //    ⚠ NO LOBBY CARD. drawEntrance backs its doorway with a flat of the lobby's colour, and the street door on
    //    foot opened onto it: a board standing in the doorway. Here the doorway is glass like the rest of the
    //    front, so with its leaves slid back there is nothing in it but the room.
    { const x0 = D.DOOR_X - D.DOOR_W, x1 = D.DOOR_X + D.DOOR_W, top = D.DOOR_TOP, yD = YF + FACE_EPS * 1.5;
      markDoorway(F, D.DOOR_X, YF, D.DOOR_W, FLOOR, top, YF + 0.008);
      pane('f', yD, x0, x1, top, top + 0.012, style.accent, style.accent.map((v) => v * 0.92), 1, 1.4);       // the head rail
      for (const [a, b] of [[x0, D.DOOR_X - 0.001], [D.DOOR_X + 0.001, x1]]) {
        pane('f', yD, a, b, FLOOR, top, [118, 150, 166], [150, 176, 190], 0.12, 1.3);              // the leaf's glass
        pane('f', yD + FACE_EPS, a, b, FLOOR, FLOOR + 0.006, RAIL, null, 1, 1.5);                  // its bottom rail
      }
      if (!SHAPE_SINK) emitWire(ctx, cam, W3(D.DOOR_X, yD + FACE_EPS, FLOOR), W3(D.DOOR_X, yD + FACE_EPS, top), 1.4, 'rgba(120,130,140,0.95)', alpha, { pull: 0.02 });
      if (night) { const [gx, gy] = F(D.DOOR_X, YF + 0.02); glowPool(ctx, cam, gx, gy, top, '236,244,255', 8, alpha * 0.35 * dn); }
    }

    // 6) THE GIRDER IS THE SIGN. The maker's emblem and name in stencilled steel letters on the left of the
    //    street front, the building's own name once on the right, and the trade round the corner.
    const FIELD = [18, 19, 22], MARK = [226, 230, 234], MARK_LIT = [244, 249, 255], gz = (G0 + G1) / 2;
    device('f', EDGE, -0.374, gz, 0.054, dealerEmblem(DEALER_FEATURE), MARK, MARK_LIT, FIELD);
    { const w = stencilWord(DEALER_FEATURE), k = 0.310 / Math.max(3, w.len); device('f', EDGE, -0.300, gz - k / 2, k, w.pieces, MARK, MARK_LIT, FIELD); }
    const SGN = 0.185, SGN_X = 0.234, sgnRoom = { floor: G0 + 0.012, wallTop: G1 - 0.010, wall: SGN };
    reserveSignBand(SGN, gz, sgnRoom);
    if (frontVis) word('f', EDGE + FACE_EPS * 3, SGN_X - SGN + 0.012, SGN_X + SGN - 0.004, G0 + 0.022, G1 - 0.022, sign || '', m.neon || '#e8f4ff', true);
    // The trade on the other street side, never the name twice (building-styles §4.1).
    device('w', -EDGE, 0.340, gz, 0.050, dealerEmblem(DEALER_FEATURE), MARK, MARK_LIT, FIELD);
    { const [ax, ay] = F(-EDGE, 0), [bx, by] = F(-EDGE - 1, 0);
      const sideVis = ((cam.ex || 0) - ax) * (bx - ax) + ((cam.ey || 0) - ay) * (by - ay) > 0;   // the eye is on the -x side of that edge
      if (sideVis) word('w', -EDGE - FACE_EPS * 3, -0.180, 0.270, G0 + 0.030, G1 - 0.030, SIGN_WORD.vtol_dealer || '', '#f0f6ff', true); }

    // 7) THE RING on the corner of the roof: the maker's octagon stood on edge, square to the junction, bolted
    //    together out of plate, its throat lit, and the car going through it over the crossing.
    { const R = D.RING, q = Math.SQRT1_2, o = [-q, q, 0], r = [q, q, 0], B = dealerPieces(), O = B.oct([R.at[0], R.at[1], R.z], r, [0, 0, 1], o), h2 = R.depth / 2, ri = R.r * 0.84;
      O.wall(R.r, -h2, h2, paint.plate); O.wall(ri, -h2, h2, paint.dark, true);
      O.ring(R.r * 0.90, R.r, h2, paint.accent); O.ring(ri, R.r * 0.90, h2, paint.plate);
      O.ring(R.r * 0.90, R.r, -h2, paint.accent, true); O.ring(ri, R.r * 0.90, -h2, paint.plate, true);
      O.wall(ri * 0.997, -h2 * 0.35, h2 * 0.35, paint.line, true);                                   // the band of light round its throat
      for (const s of [-1, 1]) for (let i = 0; i < 8; i++) {                                         // a bolt at each corner, both faces
        const c = O.pt(R.r * 0.945, i, s * h2 * 1.04), n = o.map((v) => v * s), b = 0.0055;
        B.poly([[-1, 0], [0, -1], [1, 0], [0, 1]].map(([u, v]) => [c[0] + r[0] * u * b, c[1] + r[1] * u * b, c[2] + v * b]), n, paint.dark);
      }
      const nose = [-q, q], cx = R.at[0] - q * R.car, cy = R.at[1] + q * R.car, zCar = R.z - 0.030;
      // the cradle: a post up from the ring's foot to the car's belly
      B.box([R.at[0], R.at[1], (R.z - ri * 0.92 + zCar) / 2], [0.009, 0.009, (zCar - R.z + ri * 0.92) / 2 + 0.006], paint.steel, 'tu');
      pieces(B.list);
      box(R.at[0], R.at[1], 0.020, 0.020, ROOF, R.z - R.r * 0.90, CORE, true, 40);                   // the foot it's bolted to
      displayCar(ctx, cam, W3, dealerPylonCar(), cx, cy, zCar, nose, R.pitch, alpha, dn);
      if (night) { const [gx, gy] = F(...R.at); glowPool(ctx, cam, gx, gy, R.z, style.line.join(','), 16, alpha * 0.30 * dn, { air: true }); }
    }

    // 8) THE ROOF: the Sky Pad. The pad in the middle of the tile (see the ⚠ at the top), the lift head over the
    //    showroom's lift shaft with its glass doors onto the pad, and a condenser. The Sky Pad in ROOM
    //    (zone_dealer_marrow_pad) is this roof from the lift head's face to the girder, clear of the ring.
    helideck(ctx, cam, dx, dy, ROOF + 0.001, D.PAD_R, style.line.join(','), '236,239,243', night, alpha, now, seed, yaw);
    { const [lx, ly] = D.LIFT, hx = D.LIFT_HX, hy = D.LIFT_HY, yF = ly + hy + FACE_EPS, top = ROOF + D.LIFT_H;
      box(lx, ly, hx, hy, ROOF, top, CORE, true, 30);                                            // the lift head
      pane('f', yF, lx - 0.034, lx + 0.034, ROOF + 0.002, ROOF + 0.122, [64, 80, 92], [220, 236, 248], 1, 1.2);     // its doors, facing the pad
      pane('f', yF + FACE_EPS, lx - 0.0012, lx + 0.0012, ROOF + 0.002, ROOF + 0.122, [30, 32, 36], null, 1, 1.4);   // where the leaves meet
      pane('f', yF + FACE_EPS, lx - 0.02, lx + 0.02, ROOF + 0.13, ROOF + 0.142, [30, 36, 44], style.line, 1, 1.4);   // the lit band over them
      for (const [side, d, u, w] of [['f', yF, lx, hx], ['b', ly - hy - FACE_EPS, lx, hx], ['w', lx - hx - FACE_EPS, ly, hy], ['e', lx + hx + FACE_EPS, ly, hy]]) pane(side, d, u - w, u + w, top - 0.012, top, style.accent, style.accent.map((v) => v * 0.9), 1, 1.3);
    }
    box(-0.30, -0.35, 0.05, 0.035, ROOF, ROOF + 0.03, 'ty_wh_metal', true, 31);                 // the condenser
    box(-0.02, -0.40, 0.008, 0.008, ROOF, ROOF + 0.11, STEEL, true, 32);                        // the windsock's post

    // 9) THE OTHER STREET SIDE past the glass: the workshop's roller door in the core, a freight fan over it,
    //    and a charge cabinet beside it with its lamp.
    const FANS = dealerPieces();
    { const xF = XW - FACE_EPS;
      pane('w', xF, -0.405, -0.245, FLOOR, 0.17, [92, 98, 106], null, 1, 1.2);
      pane('w', xF - FACE_EPS, -0.405, -0.245, 0.17, 0.182, style.accent, style.accent.map((v) => v * 0.92), 1, 1.3);
      if (!SHAPE_SINK && nearOrMesh()) for (let k = 1; k < 8; k++) {
        const z = FLOOR + (0.17 - FLOOR) * k / 8;
        emitWire(ctx, cam, W3(XW - 0.002, -0.405, z), W3(XW - 0.002, -0.245, z), 1, 'rgba(48,52,58,0.9)', alpha, { pull: 0.02 });
      }
      box(XW - 0.014, -0.222, 0.012, 0.014, 0, 0.085, 'ty_door', true, 50);
      pane('w', XW - 0.026 - FACE_EPS, -0.232, -0.212, 0.060, 0.066, [70, 150, 170], [120, 236, 255], 1, 1.4);
      FANS.fan([XW, -0.325, 0.274], [0, 1, 0], [-1, 0, 0], 0.074, 0.016, paint);
    }
    // 10) THE BACK: the lift shaft's service door (behind the shaft, D.LIFT), a staff door with a lamp over it,
    //     two freight fans breathing for the workshop, and the plate's weld seams.
    { const yF = YB - FACE_EPS;
      pane('b', yF, D.LIFT[0] - 0.05, D.LIFT[0] + 0.05, FLOOR, 0.15, [70, 76, 84], null, 1, 1.2);
      pane('b', yF, -0.10, -0.045, FLOOR, 0.125, [56, 62, 70], null, 1, 1.2);
      for (const x of [-0.265, 0.295]) FANS.fan([x, YB, 0.262], [1, 0, 0], [0, -1, 0], 0.092, 0.018, paint);
      for (const x of [-0.145, 0.015, 0.180]) LINE([x, YB - 0.001, 0.19], [x, YB - 0.001, CEIL], 1.4, 4);
      LINE([XW, YB - 0.001, CEIL - 0.004], [XE, YB - 0.001, CEIL - 0.004], 1.6, 4);
      if (night) { const [gx, gy] = F(-0.072, YB - 0.02); glowPool(ctx, cam, gx, gy, 0.14, '236,244,255', 8, alpha * 0.4 * dn); }
    }
    pieces(FANS.list);
    // 11) THE PARTY WALL: three slit windows over the neighbour's roofline, lit from the hall.
    for (const y of [-0.26, 0.0, 0.24]) pane('e', XE + FACE_EPS, y - 0.045, y + 0.045, 0.300, 0.325, [52, 66, 76], [226, 238, 246], 1, 1.2);
    LINE([XE + 0.001, YB, 0.268], [XE + 0.001, YF, 0.268], 1.4, 4);
  },
};
