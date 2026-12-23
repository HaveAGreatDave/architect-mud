// THE HOVER CAR DEALERSHIP'S DISPLAY: whose cars it sells, which one stands on which bay, and the
// pieces the show floor is built from.
//
// One table for every place a dealership shows itself: the GLASS arm (`vtol_dealer` in
// client/game/js/panels/glass/models/dealership.js) and the showroom in ROOM (`flags.room.display`,
// drawn by panels/room-display.js). The makers and their cars are docs/proposals/hover-cars.md; the
// building is docs/proposals/vtol-dealership.md.
//
// ⚠ THE FLOOR IS DRAWN TWICE FROM ONE LIST. From the street the arm draws the inside; near it and in
//    it, ROOM draws the walked room in the arm's place. `dealerSet()` is every fixed piece of the floor
//    (the fan, the crane, the plinths, the panels) as plain polygons, and both draw that list. A piece
//    moved here moves in both. Never draw one in the arm or the room alone.
//
// ⚠ ONE ENTRY PER DEALERSHIP (`DEALERSHIPS`, at the end). Each has its maker, plan, bays and set of pieces, and an
//    arm or a room asks for its own by key with `dealership(key)`: a model's registry row carries `dealer`, and a
//    room's `flags.room.display` rows carry `dealer`. No key is 'brakk', the first one built. Corvane's is
//    laid out in dealer-corvane.js and Castellan's in dealer-castellan.js. The names without a key below (DEALER_PLAN, dealerSet and the
//    rest) are Brakk's, which its arm and scripts/content/vtol-dealership.mjs read.
//
// ⚠ THE MAKER LIVES HERE AND NOWHERE ELSE. The arm and the room take the emblem, the lettering and the
//    paint from the entry, so a dealership for another maker is another row.
//
// Nothing here is a price or a stock list. What a dealership sells is worked out on the server
// (plugins/flight/state.js `acquirableTypes`). This file is only what's drawn.

import { HOVER_EMBLEMS } from './hover-car-emblems.js';
import { CORVANE, CORVANE_ROOF } from './dealer-corvane.js';
import { CASTELLAN, CASTELLAN_ROOF } from './dealer-castellan.js';

// A livery is what `liveryPalette` (panels/aircraft3d.js) takes: the row's `exterior`.
export const DEALER_CARS = {
  wolverine: { cls: 'wolverine', metres: 4.7, livery: { base: '#e25c16', trim: '#101012', finish: 'gloss', pattern: 'factory', variant: 'orange' } },
  wolverine_primer: { cls: 'wolverine', metres: 4.7, livery: { base: '#7a7e80', trim: '#161618', finish: 'matte', pattern: 'factory', variant: 'primer' } },
  hedgehog: { cls: 'hedgehog', metres: 3.0, livery: { base: '#5c623e', trim: '#4a5034', finish: 'satin', pattern: 'factory' } },
};

// The maker the building is given over to.
export const DEALER_FEATURE = 'Brakk';

// ── A MAKER'S HOUSE STYLE ───────────────────────────────────────────────────────────────────
// `accent` is the paint on the steelwork, `plate` the wall plate, `steel` the bare metal, `line` the
// maker's light line (its cabin's, hover-cars.md). `swatches` are the factory paints on the party wall.
export const DEALER_STYLE = {
  Brakk: {
    accent: [226, 92, 22], plate: [30, 31, 35], steel: [150, 156, 164], line: [214, 232, 255],
    swatches: [[226, 92, 22], [24, 24, 27], [122, 126, 128], [84, 30, 98]],
  },
};
export const dealerStyle = () => DEALER_STYLE[DEALER_FEATURE] || DEALER_STYLE.Brakk;

// THE STENCIL LETTERS, as convex pieces in a unit cell (x and y 0 to 1), back to front: a `field` piece is the
// board's own colour and cuts into the mark under it. Drawn as geometry, so a maker's name is lit after dark and
// is still there in the Lite bake. The B is the one off Brakk's badge.
const F = 'field';
const LETTERS = {
  A: [{ p: [[0, 0], [0.28, 0], [0.6, 1], [0.32, 1]] }, { p: [[1, 0], [0.72, 0], [0.4, 1], [0.68, 1]] }, { p: [[0.2, 0.18], [0.8, 0.18], [0.74, 0.36], [0.26, 0.36]] }],
  B: [{ p: [[0, 0], [0.28, 0], [0.28, 1], [0, 1]] },
    { p: [[0.28, 0.5], [0.8, 0.5], [0.94, 0.62], [0.94, 0.88], [0.8, 1], [0.28, 1]] },
    { p: [[0.28, 0], [0.86, 0], [1, 0.14], [1, 0.4], [0.86, 0.54], [0.28, 0.54]] },
    { p: [[0.28, 0.68], [0.66, 0.68], [0.66, 0.84], [0.28, 0.84]], tone: F }, { p: [[0.28, 0.16], [0.72, 0.16], [0.72, 0.36], [0.28, 0.36]], tone: F }],
  R: [{ p: [[0, 0], [0.28, 0], [0.28, 1], [0, 1]] },
    { p: [[0.28, 0.38], [0.84, 0.38], [0.98, 0.52], [0.98, 0.86], [0.84, 1], [0.28, 1]] },
    { p: [[0.28, 0.58], [0.68, 0.58], [0.68, 0.82], [0.28, 0.82]], tone: F }, { p: [[0.38, 0.4], [0.7, 0.4], [1, 0], [0.66, 0]] }],
  K: [{ p: [[0, 0], [0.28, 0], [0.28, 1], [0, 1]] }, { p: [[0.32, 0.34], [0.32, 0.66], [0.64, 1], [1, 1]] }, { p: [[0.42, 0.46], [0.64, 0.68], [1, 0], [0.66, 0]] }],
};
// `word` laid out from x 0 in letters 1 high, `w` wide and `gap` apart: [{ p, tone }] and the run's length. The
// last pieces are the stencil's cut, one line straight through the word. A letter not in LETTERS leaves a space.
export function stencilWord(word, w = 0.62, gap = 0.12) {
  const out = [];
  let x = 0;
  for (const ch of String(word || '').toUpperCase()) {
    for (const g of LETTERS[ch] || []) out.push({ p: g.p.map(([a, b]) => [x + a * w, b]), tone: g.tone || 'mark' });
    x += w + gap;
  }
  const len = Math.max(0, x - gap);
  if (len) out.push({ p: [[0, 0.44], [len, 0.44], [len, 0.49], [0, 0.49]], tone: F });
  return { pieces: out, len };
}

// THE SHOWROOM'S PLAN, in tile units (about 18 m), in the arm's own frame: +y is the street the door
// is on, +x the party wall. The arm builds its glass box from it, and scripts/content/vtol-dealership.mjs
// lays the room in ROOM out from the same numbers, so what you see from the street is what you walk
// round. `nose` is a unit vector, the way each car points.
export const DEALER_PLAN = {
  tileM: 18,
  x0: -0.40, x1: 0.40,           // the glazed side and the party wall's inner face
  yFront: 0.36, yBack: -0.20,    // the front glass and the core's face
  floor: 0.012, ceil: 0.385,     // 6.7 m of hall, tall enough to hang a car in
  doorX: 0.31, doorHalf: 0.045,
  tables: {
    a: { at: [-0.235, 0.195], nose: [-0.50, 0.866], r: 0.140, h: 0.017 },
    b: { at: [0.045, 0.235], nose: [0.42, 0.908], r: 0.098, h: 0.017 },
  },
  // the car on the crane's hook: its middle, how high its belly hangs and which way it points
  hung: { at: [0.150, 0.045], z: 0.196, nose: [0.26, 0.966] },
  desk: [-0.200, -0.1122],                         // the sales desk's middle, under the fan with room to stand behind it
  liftX: 0.1167,                                   // the lift's doors in the back wall, 2.1 m east of the middle
  fan: { at: [-0.200, 0.250], r: 0.118 },          // the freight fan on the back wall over the desk: x, z, radius
};

// Two bays by the front glass and one on the hook over the middle of the floor, so the back of the floor is
// clear for the desk, the kiosk and the lift. The one on the hook is in primer, the way it leaves the welding bay.
export const DEALER_BAYS = [
  { where: 'a', maker: 'Brakk', car: 'wolverine' },
  { where: 'b', maker: 'Brakk', car: 'hedgehog' },
  { where: 'hung', maker: 'Brakk', car: 'wolverine_primer' },
];
// The car going through the ring on the corner of the roof: whichever the dealership is showing off.
export const DEALER_PYLON = 'wolverine';

// The maker's own emblem, the drawing on its cars' noses (client/shared/hover-car-emblems.js).
export const dealerEmblem = (maker) => HOVER_EMBLEMS[String(maker || '').toLowerCase()] || [];

export const dealerBay = (where) => DEALER_BAYS.find((b) => b.where === where) || null;
export const dealerCar = (bay) => (bay && DEALER_CARS[bay.car]) || DEALER_CARS.wolverine;
export const dealerPylonCar = () => DEALER_CARS[DEALER_PYLON] || DEALER_CARS.wolverine;

// ── PIECES ──────────────────────────────────────────────────────────────────────────────────
// A builder of flat pieces in the arm's frame (x, y and z in tile units). Each is
//   { p: [[x, y, z], ...] (convex, 3 to 8 points), n: [x, y, z] (which way it faces), c, lit, m, a }
// `c` is its paint by day and `lit` the paint after dark (its own, where it's left out); `m` is what it's
// made of for ROOM: plate, steel, satin, matte or glow. A glow is a lamp: bright at any hour.
export function dealerPieces() {
  const list = [];
  const poly = (p, n, s) => { list.push({ p, n, ...s }); };
  // a box about [x, y, z] of half sizes [hx, hy, hz]; `skip` names sides not worth a face: e w f b t u (under)
  const box = ([x, y, z], [hx, hy, hz], s, skip = '') => {
    const X = [x - hx, x + hx], Y = [y - hy, y + hy], Z = [z - hz, z + hz], P = (i, j, k) => [X[i], Y[j], Z[k]];
    const side = (k, n, q) => { if (!skip.includes(k)) poly(q, n, s); };
    side('e', [1, 0, 0], [P(1, 0, 0), P(1, 1, 0), P(1, 1, 1), P(1, 0, 1)]);
    side('w', [-1, 0, 0], [P(0, 1, 0), P(0, 0, 0), P(0, 0, 1), P(0, 1, 1)]);
    side('f', [0, 1, 0], [P(1, 1, 0), P(0, 1, 0), P(0, 1, 1), P(1, 1, 1)]);
    side('b', [0, -1, 0], [P(0, 0, 0), P(1, 0, 0), P(1, 0, 1), P(0, 0, 1)]);
    side('t', [0, 0, 1], [P(0, 0, 1), P(1, 0, 1), P(1, 1, 1), P(0, 1, 1)]);
    side('u', [0, 0, -1], [P(0, 1, 0), P(1, 1, 0), P(1, 0, 0), P(0, 0, 0)]);
  };
  // An octagon stood in the plane of `r` (its right) and `t` (its up), facing `o`. `pt(rad, i, d)` is corner i at
  // radius rad, d out along `o`; a corner is half a side round from straight up, so the flats are square to the ground.
  const oct = (c, r, t, o) => {
    const pt = (rad, i, d = 0) => { const a = (i + 0.5) * Math.PI / 4, u = Math.cos(a) * rad, v = Math.sin(a) * rad; return [0, 1, 2].map((k) => c[k] + r[k] * u + t[k] * v + o[k] * d); };
    const dir = (i, s = 1) => { const a = (i + 1) * Math.PI / 4; return [0, 1, 2].map((k) => (r[k] * Math.cos(a) + t[k] * Math.sin(a)) * s); };
    return {
      pt, dir,
      ring: (r0, r1, d, s, back = false) => { for (let i = 0; i < 8; i++) poly([pt(r0, i, d), pt(r1, i, d), pt(r1, i + 1, d), pt(r0, i + 1, d)], back ? o.map((v) => -v) : o, s); },
      wall: (rad, d0, d1, s, inward = false) => { for (let i = 0; i < 8; i++) poly([pt(rad, i, d0), pt(rad, i + 1, d0), pt(rad, i + 1, d1), pt(rad, i, d1)], dir(i, inward ? -1 : 1), s); },
      disc: (rad, d, s) => poly(Array.from({ length: 8 }, (_, i) => pt(rad, i, d)), o, s),
    };
  };
  // A freight fan in its bolted housing, facing `o` out of a wall at `c`: a dark throat with the light behind the
  // blades, seven blades and a hub, `depth` proud of the wall.
  const fan = (c, r, o, R, depth, st) => {
    const t = [0, 0, 1], O = oct(c, r, t, o), at = (rad, a, d) => [0, 1, 2].map((k) => c[k] + (r[k] * Math.cos(a) + t[k] * Math.sin(a)) * rad + o[k] * d);
    O.wall(R, 0, depth, st.plate);
    O.ring(R * 0.80, R, depth, st.accent);
    O.wall(R * 0.80, depth * 0.1, depth, st.dark, true);
    O.disc(R * 0.80, depth * 0.14, st.ember);
    O.ring(R * 0.765, R * 0.80, depth * 0.96, st.line);
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * Math.PI * 2 + 0.2;
      poly([at(R * 0.16, a - 0.30, depth * 0.35), at(R * 0.745, a - 0.10, depth * 0.35), at(R * 0.745, a + 0.36, depth * 0.72), at(R * 0.16, a + 0.42, depth * 0.72)], o, st.blade);
    }
    O.wall(R * 0.2, depth * 0.3, depth * 0.9, st.plate); O.disc(R * 0.2, depth * 0.9, st.steel); O.disc(R * 0.09, depth * 0.94, st.accent);
    for (let i = 0; i < 8; i++) { const b = at(R * 0.86, (i + 0.5) * Math.PI / 4, depth * 1.03), q = R * 0.026; poly([[-1, 0], [0, -1], [1, 0], [0, 1]].map(([u, v]) => [b[0] + r[0] * u * q, b[1] + r[1] * u * q, b[2] + v * q]), o, st.dark); }
  };
  return { list, poly, box, oct, fan };
}
// The paints the pieces are made in, from the maker's house style.
export function dealerPaints(st = dealerStyle()) {
  const k = (c, m) => c.map((v) => Math.min(255, Math.round(v * m)));
  return {
    accent: { c: st.accent, lit: k(st.accent, 1.12), m: 'satin' }, plate: { c: st.plate, lit: k(st.plate, 0.9), m: 'plate' },
    steel: { c: st.steel, lit: k(st.steel, 0.8), m: 'steel' }, blade: { c: k(st.steel, 0.42), lit: k(st.steel, 0.34), m: 'steel' },
    dark: { c: [14, 14, 16], lit: [12, 12, 14], m: 'matte' }, deck: { c: [58, 60, 66], lit: [70, 72, 78], m: 'plate' },
    line: { c: k(st.line, 0.94), lit: st.line, m: 'glow', glow: true }, lamp: { c: [240, 242, 244], lit: [255, 252, 242], m: 'glow', glow: true },
    ember: { c: k(st.accent, 0.62), lit: [236, 100, 28], m: 'glow', glow: true },
  };
}

// EVERY FIXED PIECE OF THE SHOW FLOOR, bar the cars. Made once: it's the same for every dealership of the maker.
let _set = null;
export function dealerSet() {
  if (_set) return _set;
  const P = DEALER_PLAN, S = dealerPaints(), B = dealerPieces(), { x0, x1, yFront: yF, yBack: yB, floor: z0, ceil: z1 } = P;
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1], flat = [0, -1, 0];
  // The plinths: a black octagon of deck plate with a hazard edge, a line of light let into its top.
  for (const t of Object.values(P.tables)) {
    const O = B.oct([t.at[0], t.at[1], z0], X, flat, Z), top = t.h;
    O.disc(t.r * 0.86, top, S.deck); O.ring(t.r * 0.86, t.r * 0.90, top, S.line); O.ring(t.r * 0.90, t.r, top, S.dark);
    O.wall(t.r, 0, top, S.accent);
    // the hazard stripes: three black slants to a side, a hair proud of the paint
    for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) {
      const a = O.pt(t.r * 1.002, i, 0), b = O.pt(t.r * 1.002, i + 1, 0), at = (f, z) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, z0 + z];
      const f = (j + 0.12) / 3; B.poly([at(f, top * 0.02), at(f + 0.15, top * 0.02), at(f + 0.24, top * 0.98), at(f + 0.09, top * 0.98)], O.dir(i), S.dark);
    }
    // and the same octagon in light on the ceiling over it
    const C = B.oct([t.at[0], t.at[1], z1 - 0.016], X, flat, Z);
    C.ring(t.r * 0.80, t.r * 0.90, 0, S.lamp, true); C.wall(t.r * 0.90, 0, 0.016, S.plate); C.wall(t.r * 0.80, 0, 0.016, S.plate, true);
  }
  // The freight fan over the desk.
  B.fan([P.fan.at[0], yB, P.fan.at[1]], X, Y, P.fan.r, 0.026, S);
  // The bridge crane: two runways under the ceiling, the bridge across them, the trolley, the hook block and
  // four chains down to the car's corners.
  { const [cx, cy] = P.hung.at, zR = z1 - 0.012, zB = zR - 0.020, zT = zB - 0.020, belly = P.hung.z, [nx, ny] = P.hung.nose, zH = belly + 0.098;
    for (const y of [yB + 0.03, yF - 0.035]) B.box([(cx - 0.19 + x1) / 2, y, zR], [(x1 - cx + 0.19) / 2, 0.007, 0.010], S.plate, 'te');
    for (const s of [-1, 1]) B.box([cx + s * 0.013, (yB + yF) / 2, zB], [0.005, (yF - yB) / 2 - 0.022, 0.011], S.accent, 'fb');
    B.box([cx, cy, zT], [0.026, 0.020, 0.010], S.plate); B.box([cx, cy + 0.0202, zT], [0.020, 0.0004, 0.004], S.line, 'btuew');
    B.box([cx, cy, (zT + zH) / 2], [0.0014, 0.0014, (zT - zH) / 2], S.steel, 'tu');
    B.box([cx, cy, zH], [0.011, 0.009, 0.007], S.accent);
    for (const f of [-0.066, 0.066]) for (const g of [-0.040, 0.040]) {
      const a = [cx, cy, zH - 0.006], b = [cx + nx * f - ny * g, cy + ny * f + nx * g, belly + 0.048], w = 0.0012;
      B.poly([[a[0] - w, a[1], a[2]], [a[0] + w, a[1], a[2]], [b[0] + w, b[1], b[2]], [b[0] - w, b[1], b[2]]], Y, S.steel);
      B.poly([[a[0], a[1] - w, a[2]], [a[0], a[1] + w, a[2]], [b[0], b[1] + w, b[2]], [b[0], b[1] - w, b[2]]], X, S.steel);
    }
  }
  // The sales desk's front and ends in deck plate, with the maker's emblem on it (the desk itself is the room's own
  // furniture, stood behind this: vtol-dealership.mjs puts it under the fan).
  { const dx = P.desk[0], yb = P.desk[1] - 0.022, yf = P.desk[1] + 0.0335, hx = 0.0885, zt = z0 + 0.0595, k = 0.0215, zc = (z0 + zt) / 2 + 0.001;
    B.box([dx, yf - 0.005, (z0 + zt) / 2], [hx, 0.0064, (zt - z0) / 2], S.plate, 'bu');   // thick, so the desk behind never fights it from the door
    for (const s of [-1, 1]) B.box([dx + s * hx, (yb + yf) / 2, (z0 + zt) / 2], [0.0014, (yf - yb) / 2, (zt - z0) / 2], S.plate, 'u');
    B.box([dx, yf + 0.0008, zt - 0.0016], [hx + 0.0018, 0.0018, 0.0022], S.accent, 'b'); B.box([dx, yf + 0.0008, z0 + 0.004], [hx + 0.0016, 0.0010, 0.0008], S.line, 'btu');
    const art = dealerEmblem(DEALER_FEATURE);
    art.forEach((g, i) => B.poly(g.p.map(([u, v]) => [dx + u * k, yf + 0.0016 + 0.0004 * i / art.length, zc + v * k]), Y, g.tone === 'field' ? S.dark : S.steel));
  }
  // The lift's portal, in the gantry's paint like the street door's.
  { const lx = P.liftX, zt = z0 + 0.172, hy = 0.005;
    for (const s of [-1, 1]) B.box([lx + s * 0.073, yB + hy, (z0 + zt) / 2], [0.004, hy, (zt - z0) / 2], S.accent, 'bu');
    B.box([lx, yB + hy, zt + 0.004], [0.077, hy, 0.004], S.accent, 'b'); B.box([lx, yB + hy, zt - 0.0008], [0.066, hy * 0.6, 0.0008], S.line, 'btew');
  }
  // The factory paints on the party wall: a door skin in each, in a steel tray.
  const W = [-1, 0, 0];
  dealerStyle().swatches.forEach((c, i) => {
    const y = yF - 0.090 - i * 0.100, za = z0 + 0.052, zb = z0 + 0.176, hy = 0.036, cut = 0.012, d = (g, e) => [
      [x1 - e, y - hy - g + cut, za - g], [x1 - e, y + hy + g - cut, za - g], [x1 - e, y + hy + g, za - g + cut], [x1 - e, y + hy + g, zb + g - cut],
      [x1 - e, y + hy + g - cut, zb + g], [x1 - e, y - hy - g + cut, zb + g], [x1 - e, y - hy - g, zb + g - cut], [x1 - e, y - hy - g, za - g + cut]];
    B.poly(d(0.004, 0.0024), W, S.steel); B.poly(d(0, 0.0038), W, { c, lit: c.map((v) => Math.min(255, Math.round(v * 1.1 + 6))), m: 'satin' });
    B.poly([[x1 - 0.0024, y - hy + 0.006, zb + 0.012], [x1 - 0.0024, y + hy - 0.006, zb + 0.012], [x1 - 0.0024, y + hy - 0.006, zb + 0.0155], [x1 - 0.0024, y - hy + 0.006, zb + 0.0155]], W, S.line);
  });
  // The weld seams in the plate walls, drawn in light: a run along each wall and drops from it to the ceiling.
  { const zS = z0 + 0.212, w = 0.0011, e = 0.0020;
    const back = (xa, xb, za, zb) => B.poly([[xa, yB + e, za], [xb, yB + e, za], [xb, yB + e, zb], [xa, yB + e, zb]], Y, S.line);
    const party = (ya, yb, za, zb) => B.poly([[x1 - e, ya, za], [x1 - e, yb, za], [x1 - e, yb, zb], [x1 - e, ya, zb]], W, S.line);
    back(P.fan.at[0] + P.fan.r + 0.01, x1, zS - w, zS + w);
    for (const x of [-0.045, 0.235, 0.385]) back(x - w, x + w, zS, z1);
    party(yB, yF, zS - w, zS + w);
    for (const y of [-0.08, 0.12, 0.32]) party(y - w, y + w, zS, z1);
  }
  return (_set = B.list);
}

// ── THE DEALERSHIPS ─────────────────────────────────────────────────────────────────────────
// key: { maker, plan, bays, cars, style, set() }. `plan` is in tile units in the arm's frame and has tileM, x0, x1,
// yFront, floor and `tables` (the plinths a `flags.room.display` row names by `bay`). `hung` in it is what hangs
// from the roof: one, or a list, each { bay, at, z (its lowest point), nose, pitch, roll }. `set()` is every fixed
// piece of the floor, made once.
export const DEALERSHIPS = {
  brakk: { maker: DEALER_FEATURE, plan: DEALER_PLAN, bays: DEALER_BAYS, cars: DEALER_CARS, style: DEALER_STYLE.Brakk, set: dealerSet },
  corvane: { ...CORVANE, set: once(() => CORVANE.build(dealerPieces(), dealerEmblem(CORVANE.maker.split(' ')[0]))) },
  corvane_roof: { ...CORVANE_ROOF, set: once(() => CORVANE_ROOF.build(dealerPieces())) },   // its roof pad: pieces and no cars
  castellan: { ...CASTELLAN, set: once(() => CASTELLAN.build(dealerPieces(), dealerEmblem(CASTELLAN.maker.split(' ')[0]))) },
  castellan_roof: { ...CASTELLAN_ROOF, set: once(() => CASTELLAN_ROOF.build(dealerPieces())) },
};
function once(make) { let v = null; return () => v || (v = make()); }
export const dealership = (key) => DEALERSHIPS[key] || DEALERSHIPS.brakk;
export const bayOf = (D, where) => D.bays.find((b) => b.where === where) || null;
export const carOf = (D, where) => D.cars[bayOf(D, where)?.car] || Object.values(D.cars)[0];
export const hungOf = (D) => [].concat(D.plan.hung || []);
