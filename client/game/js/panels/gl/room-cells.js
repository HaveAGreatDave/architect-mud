// A LOCK-UP'S FITTINGS: the barred cages of `decor.cells`, a cell's door on its track, a steel bunk bed and a
// toilet with a basin in its top. Precinct 9's cell block (zone_mq_precinct_block) is the first room drawn with them.
//
// The shapes come from client/shared/room-layout.js (cellsOf, CELL_DOOR, BUNK), which is also what the walk keeps out
// of, so a bar can't be drawn where you can walk or the other way round.
//
//   decor.cells  a cage in the room's frame. Its door is shut and part of the bars, or stands open (`door.open`), or is
//                left out for a piece to fill (`door.hung`)
//   celldoor     that piece: the leaf, shut across the doorway. `look.state: 'open'` stands it open for good; `ajar`
//                (live, off the server) draws it slid back while somebody is put in or let out
//   bunk         two beds on four posts, the head at the piece's back, a ladder at the foot
//   combi        a steel column with a basin in the top and the bowl in front
//   slate        a big slate in a steel frame on the wall, with a ledge of chalk. What's written on it is a decal laid
//                over it (panels/room-roll.js), since it changes by the minute
//   mopbucket    a wringer bucket on castors with the mop stood in it
//   draingrate   a steel grate screwed over a drain at the foot of a wall, and the drain behind it. Live (`p.grate`, off
//                the server): how many of its screws are loose, and whether it's off and lying on the floor
import { MAT } from './ballpark-mesh.js';
import { cellsOf, CELL_BAR, CELL_DOOR, BUNK, HUNG_AT, facing } from '../../../../shared/room-layout.js';
// (room-decor.js draws these through drawCellForm: a cycle, and safe, since neither reads the other as it loads)
import { rod } from './room-decor.js';

const { GLOSS, METAL, SATIN, MATTE, CLOTH } = MAT;
const PAINT = '#353d46', RAW = '#6a6f74', RUST = '#3a2a20', LOCK = '#2a2e33', KEY = '#b89a4a';
const DOOR_H = 2.1;   // the head of the doorway; fixed bars run on from it to the ceiling
const STEEL = { t: 'roomSteel', c: '#b4b9bd' };

// A box on a line of bars: a0..a1 along it, d0..d1 across it, y0..y1 up.
function lineBox(K, alongU, a0, a1, d0, d1, y0, y1, hex, k = 1, surf = SATIN) {
  const [a, b] = [Math.min(a0, a1), Math.max(a0, a1)], [c, d] = [Math.min(d0, d1), Math.max(d0, d1)];
  if (alongU) K.box(a, b, c, d, y0, y1, hex, k, null, surf); else K.box(c, d, a, b, y0, y1, hex, k, null, surf);
}

// One upright, floor to `top`: grime at the foot, paint, and the bare steel that hands have worn at waist height.
function bar(K, u, v, top) {
  const r = CELL_BAR.r;
  K.lathe(u, v, [[0, 0], [r + 0.006, 0], [r + 0.006, 0.05], [r, 0.06], [r, 0.3]], RUST, 0.85, 10, SATIN);
  K.lathe(u, v, [[r, 0.3], [r, 1.02]], PAINT, 0.9, 10, SATIN);
  K.lathe(u, v, [[r, 1.02], [r * 0.96, 1.08], [r * 0.96, 1.28], [r, 1.34]], RAW, 0.95, 10, METAL);
  K.lathe(u, v, [[r, 1.34], [r, top - 0.06], [r + 0.008, top - 0.04], [r + 0.008, top], [0, top]], PAINT, 0.95, 10, SATIN);
}

// A door's leaf, its middle at `mid` along the bars: a frame of flat bar, uprights, a food hatch, and the lock box on
// the edge that meets the post. It hangs CELL_DOOR.off out from the bars by two straps on rollers.
function leaf(K, { alongU, fix, out }, mid, w, lockAt) {
  const o = fix + out * CELL_DOOR.off, hw = w / 2, at = (a) => (alongU ? [a, o] : [o, a]);
  const flat = (a0, a1, y0, y1, hex = PAINT, k = 0.95, t = 0.014, surf = SATIN) => lineBox(K, alongU, mid + a0, mid + a1, o - t, o + t, y0, y1, hex, k, surf);
  flat(-hw, -hw + 0.045, 0.03, DOOR_H); flat(hw - 0.045, hw, 0.03, DOOR_H);
  for (const y of [0.03, 0.98, DOOR_H - 0.06]) flat(-hw, hw, y, y + 0.06, PAINT, 1, 0.016);
  // the rail at waist height, worn to the metal
  flat(-hw + 0.06, hw - 0.06, 1.0, 1.024, RAW, 1, 0.0185, METAL);
  const n = Math.max(2, Math.ceil((w - 0.09) / (CELL_BAR.gap + 2 * CELL_BAR.r)));
  for (let i = 1; i < n; i++) { const [u, v] = at(mid - hw + 0.045 + (w - 0.09) * i / n); bar(K, u, v, DOOR_H - 0.03); }
  // the hatch: a steel flap over a shelf, at the height you'd hand a tray through
  flat(-0.19, 0.19, 1.12, 1.3, '#4a5158', 1, 0.024, METAL);
  flat(-0.17, 0.17, 1.14, 1.28, '#2c3238', 1, 0.027, SATIN);
  lineBox(K, alongU, mid - 0.2, mid + 0.2, o + out * 0.02, o + out * 0.12, 1.09, 1.11, '#5a6168', 1, METAL);
  // the lock box, with a brass keyhole on the side the officer stands
  const l = lockAt * (hw - 0.075);
  flat(l - 0.075, l + 0.075, 0.9, 1.2, LOCK, 1, 0.045, METAL);
  lineBox(K, alongU, mid + l - 0.016, mid + l + 0.016, o + out * 0.045, o + out * 0.052, 1.02, 1.09, KEY, 1.1, METAL);
  // the straps up to the track, and their rollers
  for (const s of [-hw + 0.16, hw - 0.16]) {
    flat(s - 0.025, s + 0.025, DOOR_H - 0.02, DOOR_H + 0.13, '#4a5158', 1, 0.008, METAL);
    flat(s - 0.045, s + 0.045, DOOR_H + 0.085, DOOR_H + 0.15, '#7d848a', 1, 0.012, METAL);
  }
}

// The doorway a leaf closes: a post either side, a header, fixed bars from it to the ceiling, and the track the leaf
// runs along, as far as it slides.
function doorway(K, d, top, slide) {
  const { alongU, fix, out, at, w } = d, hw = w / 2, o = fix + out * CELL_DOOR.off;
  const put = (a0, a1, y0, y1, hex, k = 0.9) => lineBox(K, alongU, a0, a1, fix - 0.032, fix + 0.032, y0, y1, hex, k);
  for (const s of [-1, 1]) put(at + s * hw - 0.03, at + s * hw + 0.03, 0, top, PAINT, 0.85);
  put(at - hw, at + hw, DOOR_H, DOOR_H + 0.07, PAINT, 1);
  const n = Math.max(2, Math.ceil(w / (CELL_BAR.gap + 2 * CELL_BAR.r)));
  for (let i = 1; i < n; i++) {
    const a = at - hw + w * i / n, [u, v] = alongU ? [a, fix] : [fix, a];
    K.lathe(u, v, [[CELL_BAR.r, DOOR_H + 0.07], [CELL_BAR.r, top]], PAINT, 0.95, 10, SATIN);
  }
  const far = at + slide * (w + CELL_DOOR.slide + hw);
  lineBox(K, alongU, at - slide * hw, far, o - 0.02, o + 0.02, DOOR_H + 0.15, DOOR_H + 0.2, '#4a5158', 1, METAL);
  // the track's brackets, back to the bars
  for (const a of [at - slide * (hw - 0.05), at + slide * (hw + 0.1), far - slide * 0.06]) lineBox(K, alongU, a - 0.02, a + 0.02, fix, o, DOOR_H + 0.16, DOOR_H + 0.19, '#4a5158', 0.9, METAL);
}

// The cages (`decor.cells`), each from cellsOf: its bars, the flat bands across them, and its door.
export function drawCells(K, L, { H }) {
  const top = H - 0.01;
  for (const c of cellsOf(L.spec)) {
    for (const [u, v] of c.bars) bar(K, u, v, top);
    for (const [p0, p1] of c.rails) {
      const alongU = Math.abs(p1[0] - p0[0]) > Math.abs(p1[1] - p0[1]), w = CELL_BAR.r + 0.012;
      const [a0, a1, fix] = alongU ? [p0[0], p1[0], p0[1]] : [p0[1], p1[1], p0[0]];
      for (const y of CELL_BAR.band) lineBox(K, alongU, a0, a1, fix - w, fix + w, y, y + 0.05, PAINT, 0.9);
      // the floor's filth banked against the foot of the bars
      lineBox(K, alongU, a0, a1, fix - 0.09, fix + 0.09, 0, 0.006, '#2a241c', 0.7, MATTE);
    }
    const d = c.door;
    if (!d) continue;
    if (d.open || d.hung) {
      const slide = d.slide === -1 ? -1 : 1;
      doorway(K, d, top, slide);
      if (d.open) leaf(K, d, d.leaf, d.w, -slide);
      continue;
    }
    // a shut door that's part of the bars: its posts, and the lock box
    const hw = d.w / 2, w = 0.03;
    for (const s of [-hw, hw]) lineBox(K, d.alongU, d.at + s - w, d.at + s + w, d.fix - w, d.fix + w, 0, top, PAINT, 0.85);
    const l = d.at + hw - 0.09;
    lineBox(K, d.alongU, l - 0.07, l + 0.07, d.fix - 0.05, d.fix + 0.05, 0.95, 1.2, LOCK, 1, METAL);
    lineBox(K, d.alongU, l - 0.012, l + 0.012, d.fix - 0.055, d.fix + 0.055, 1.04, 1.1, KEY, 1.1, METAL);
  }
}

// A slate's writing face in its piece's own frame: half its width, its foot and its head, and how far out it is.
export function slateFace(p) {
  const mid = p.mount ?? HUNG_AT + p.h / 2;
  return { x: p.w / 2 - 0.05, y0: mid - p.h / 2 + 0.06, y1: mid + p.h / 2 - 0.05, z: -p.d / 2 + 0.031 };
}

const FORMS = {
  slate(K, F, p) {
    const { pbox } = F, f = slateFace(p), hw = p.w / 2, back = -p.d / 2, y0 = f.y0 - 0.06, y1 = f.y1 + 0.05, FR = '#5b636b';
    // the slate itself, grey with old chalk, let into an angle-iron frame bolted through at its corners
    pbox(-hw + 0.02, hw - 0.02, y0 + 0.03, y1 - 0.02, back, back + 0.024, '#2c3134', 1, null, MATTE);
    for (const s of [-1, 1]) pbox(Math.min(s * hw, s * (hw - 0.045)), Math.max(s * hw, s * (hw - 0.045)), y0, y1, back, back + 0.04, FR, 0.95, null, SATIN);
    pbox(-hw, hw, y1 - 0.045, y1, back, back + 0.041, FR, 1, null, SATIN);
    pbox(-hw, hw, y0, y0 + 0.05, back, back + 0.041, FR, 0.9, null, SATIN);
    for (const x of [-hw + 0.0225, hw - 0.0225]) for (const y of [y0 + 0.025, y1 - 0.0225]) pbox(x - 0.009, x + 0.009, y - 0.009, y + 0.009, back + 0.041, back + 0.049, '#8a9197', 1, null, METAL);
    // the ledge along its foot, with three stubs of chalk and a rag on it
    pbox(-hw + 0.06, hw - 0.06, y0 + 0.02, y0 + 0.032, back + 0.04, back + 0.1, FR, 1.05, null, SATIN);
    pbox(-hw + 0.06, hw - 0.06, y0 + 0.032, y0 + 0.046, back + 0.092, back + 0.1, FR, 1.05, null, SATIN);
    for (const [x, l, c] of [[hw * 0.42, 0.055, '#e8e8e0'], [hw * 0.5, 0.032, '#e4e4da'], [hw * 0.34, 0.024, '#d8c8b0']]) pbox(x - l / 2, x + l / 2, y0 + 0.032, y0 + 0.043, back + 0.058, back + 0.069, c, 1, null, MATTE);
    K.rounded(...F.alongX(), -hw * 0.62, -hw * 0.62 + 0.15, back + 0.045, back + 0.09, y0 + 0.03, y0 + 0.058, 0.012, { t: 'roomWeave', c: '#8d8a80' }, 0.9, CLOTH);
  },
  mopbucket(K, F, p) {
    const { pbox, P } = F, hw = p.w / 2, hd = p.d / 2, W = (x, y, z) => { const q = P(x, 0, z); return [q[0], q[1], y]; }, TIN = '#8b939a';
    const lat = (x, z, prof, hex, k = 1, n = 20, surf = METAL) => { const [u, v] = P(x, 0, z); K.lathe(u, v, prof, hex, k, n, surf); };
    const z0 = -hd * 0.1, r = Math.min(hw, hd) * 0.82;
    // four castors, and the bucket: a tapered tin with two pressed ribs and a rolled rim, grey water a hand below it
    for (const a of [0.8, 2.35, 3.95, 5.5]) lat(Math.cos(a) * r * 0.78, z0 + Math.sin(a) * r * 0.78, [[0, 0], [0.022, 0.004], [0.026, 0.024], [0.022, 0.046], [0.01, 0.06], [0, 0.062]], '#22262a', 1, 10, SATIN);
    lat(0, z0, [[0, 0.06], [r * 0.8, 0.06], [r * 0.86, 0.14], [r * 0.885, 0.147], [r * 0.875, 0.16], [r * 0.95, 0.27], [r * 0.975, 0.277], [r * 0.965, 0.29], [r, 0.345], [r + 0.012, 0.352], [r + 0.01, 0.366], [r - 0.012, 0.362], [r * 0.93, 0.26], [0, 0.258]], TIN, 1, 26);
    lat(0, z0, [[0, 0.2635], [r * 0.92, 0.264]], '#4a4a40', 0.9, 24, GLOSS);
    // the wringer over the back of the rim: a slotted plate on two hooks
    pbox(-r * 0.62, r * 0.62, 0.3, 0.42, z0 - r * 0.72, z0 - r * 0.66, '#6b747b', 1, null, METAL);
    for (const x of [-0.42, -0.14, 0.14, 0.42]) pbox(x * r - 0.008, x * r + 0.008, 0.318, 0.4, z0 - r * 0.662, z0 - r * 0.655, '#24282c', 1, null, SATIN);
    // the mop: its head spread in the water, strings over the rim, and the handle leaning back on the wall
    const foot = W(0.03, 0.27, z0 + r * 0.12), top = W(-0.1, p.h, -hd + 0.03);
    lat(0.03, z0 + r * 0.12, [[0, 0.262], [r * 0.5, 0.268], [r * 0.42, 0.31], [r * 0.2, 0.36], [0.02, 0.39], [0, 0.392]], '#a09c8c', 0.95, 14, CLOTH);
    for (const [a, l] of [[0.35, 0.16], [0.75, 0.21], [1.1, 0.13], [1.55, 0.18]]) {
      const x = Math.cos(a), z = Math.sin(a), rim = W(x * r * 1.0, 0.372, z0 + z * r * 1.0);
      rod(K, W(0.03 + x * r * 0.35, 0.33, z0 + r * 0.12 + z * r * 0.3), rim, 0.011, '#b0ac9b', 1, CLOTH);
      rod(K, rim, W(x * (r + 0.02), 0.372 - l, z0 + z * (r + 0.02)), 0.01, '#a5a190', 0.95, CLOTH);
    }
    rod(K, foot, top, 0.0125, '#9c7b4e', 1, SATIN);
    const at = (t) => foot.map((c, i) => c + (top[i] - c) * t);
    rod(K, at(0.1), at(0.17), 0.019, '#6b747b', 1, METAL);
    rod(K, at(0.93), at(1), 0.0145, '#b5302a', 1, SATIN);
  },
  draingrate(K, F, p) {
    const { pbox } = F, hw = p.w / 2, back = -p.d / 2, y0 = 0.045, y1 = p.h, { off = false, out = 0, busy = false } = p.grate || {}, IRON = '#5c6468', EDGE = '#737c81';
    // the hole: a course of old brick round it, and the pipe going back into the dark, each length of it darker
    for (let i = 0; i < 9; i++) { const x0 = -hw - 0.02 + i * (p.w + 0.04) / 9; pbox(x0 + 0.004, x0 + (p.w + 0.04) / 9 - 0.004, y1 - 0.005, y1 + 0.055, back, back + 0.012, ['#6e4a3c', '#634236', '#775344'][(i * 5) % 3], 0.85, null, MATTE); }
    for (const [i, hex] of ['#3a3630', '#2a2723', '#1b1917', '#0e0d0c', '#050505'].entries()) {
      const s = i * 0.052;
      pbox(-hw + 0.05 + s, hw - 0.05 - s, y0 + 0.02 + s * 0.35, y1 - 0.05 - s, back + 0.001 + i * 0.0012, back + 0.0018 + i * 0.0012, hex, 0.9, null, MATTE);
    }
    // the trench drain running in under it, and a wet streak down the lip
    pbox(-hw - 0.2, hw + 0.2, 0.0005, 0.003, back + 0.1, back + 0.28, '#1a1b1c', 1, null, METAL);
    for (let x = -hw - 0.18; x < hw + 0.17; x += 0.05) pbox(x, x + 0.03, 0.003, 0.006, back + 0.11, back + 0.27, '#6a6e72', 1, null, METAL);
    pbox(-0.12, 0.09, 0, y0 + 0.02, back, back + 0.004, '#4a4436', 0.8, null, GLOSS);
    // the grate, on the wall or flat on the floor in front of it: (x, up the grate, out from it) either way
    const zf = back + 0.36, plate = (a, b, u0, u1, o0, o1, hex, k = 1, surf = SATIN) => (off
      ? pbox(a + 0.05, b + 0.05, 0.007 + o0, 0.007 + o1, zf + (y1 - u1), zf + (y1 - u0), hex, k, null, surf)
      : pbox(a, b, u0, u1, back + 0.02 + o0, back + 0.02 + o1, hex, k, null, surf));
    const fr = 0.062;
    plate(-hw, hw, y1 - fr, y1, 0, 0.02, IRON); plate(-hw, hw, y0, y0 + fr, 0, 0.02, IRON, 0.92);
    plate(-hw, -hw + fr, y0 + fr, y1 - fr, 0, 0.02, IRON, 0.97); plate(hw - fr, hw, y0 + fr, y1 - fr, 0, 0.02, IRON, 0.97);
    plate(-hw + fr, hw - fr, y1 - fr - 0.004, y1 - fr, 0.004, 0.022, EDGE, 1.05, METAL);
    const n = 9, step = (p.w - fr * 2) / n;
    for (let i = 0; i < n; i++) { const x = -hw + fr + (i + 0.5) * step; plate(x - 0.011, x + 0.011, y0 + fr, y1 - fr, 0.002, 0.018, i === 3 || i === 6 ? RUST : IRON, 1, METAL); }
    for (const y of [0.36, 0.7]) { const m = y0 + (y1 - y0) * y; plate(-hw + fr, hw - fr, m - 0.012, m + 0.012, 0, 0.014, IRON, 0.9, METAL); }
    // four screws, a slot across each: seated, stood proud where they've only been pushed back in, or out with somebody at it
    const at = [[-1, 1], [1, 1], [-1, 0], [1, 0]];
    for (const [i, [sx, up]] of at.entries()) {
      const x = sx * (hw - fr / 2), y = up ? y1 - fr / 2 : y0 + fr / 2, loose = i < out;
      if (off || (loose && busy)) { plate(x - 0.009, x + 0.009, y - 0.009, y + 0.009, 0.0202, 0.021, '#0c0c0c', 1, MATTE); continue; }
      const h = loose ? 0.034 : 0.026;
      plate(x - 0.015, x + 0.015, y - 0.015, y + 0.015, 0.02, h, loose ? '#b9bfc2' : '#8b9296', 1.05, METAL);
      plate(x - 0.013, x + 0.013, y - 0.0025, y + 0.0025, h, h + 0.0006, '#17191a', 1, MATTE);
    }
    // and the ones that are out, on the floor
    const down = off ? 4 : busy ? out : 0;
    for (let i = 0; i < down; i++) { const x = hw + 0.02 + (i % 2) * 0.035, z = back + 0.4 + i * 0.045; pbox(x, x + 0.03, 0.001, 0.009, z, z + 0.009, '#b9bfc2', 1.05, null, METAL); }
  },
  // the leaf of a door that's a piece of its own. The cage it closes draws the posts and the track (`door.hung`)
  celldoor(K, F, p) {
    const [fu, fv] = facing(p.turn || 0), alongU = Math.abs(fv) > Math.abs(fu), out = Math.sign(alongU ? fv : fu) || 1;
    // the piece's own x along the line of the bars, and the way it slides
    const x = alongU ? -fv : fu, slide = (p.tip === 'left' ? -1 : 1) * Math.sign(x || 1), back = p.state === 'open' || p.ajar;
    const [at, fix] = alongU ? [p.u, p.v] : [p.v, p.u];
    leaf(K, { alongU, fix, out }, at + (back ? slide * (p.w + CELL_DOOR.slide) : 0), p.w, -slide);
  },
  bunk(K, F, p) {
    const { pbox, alongX, alongZ } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, FR = '#4d555c', seed = p.seed || 1;
    // four posts on bolted plates, capped
    for (const x of [-hw + 0.025, hw - 0.025]) for (const z of [-hd + 0.025, hd - 0.025]) {
      pbox(x - 0.025, x + 0.025, 0, h, z - 0.025, z + 0.025, FR, 1, null, SATIN);
      pbox(x - 0.055, x + 0.055, 0, 0.01, z - 0.055, z + 0.055, '#3a4046', 1, null, METAL);
    }
    for (const [i, y] of [BUNK.low, BUNK.high].entries()) {
      // a pressed steel tray with a lip, and the mattress in it: a slab of ticking no thicker than it has to be
      pbox(-hw + 0.02, hw - 0.02, y - 0.13, y - 0.08, -hd + 0.02, hd - 0.02, '#5a6269', 0.95, null, SATIN);
      for (const s of [-1, 1]) pbox(s * hw - 0.02 * (s > 0 ? 1 : 0), s * hw + 0.02 * (s < 0 ? 1 : 0), y - 0.14, y - 0.035, -hd + 0.05, hd - 0.05, '#6a727a', 1, null, METAL);
      K.rounded(...alongZ(), -hd + 0.05, hd - 0.05, -hw + 0.03, hw - 0.03, y - 0.08, y, 0.025, { t: 'roomTicking', c: '#b9b6a8' }, 0.92, CLOTH);
      K.rounded(...alongX(), -hw + 0.12, hw - 0.12, -hd + 0.08, -hd + 0.36, y - 0.01, y + 0.055, 0.03, { t: 'roomTicking', c: '#c9c6ba' }, 0.95, CLOTH);
      // the blanket: folded at the foot, or left as whoever was last in it left it
      const wool = { t: 'roomWeave', c: (seed >> (3 + i)) & 1 ? '#5a5f58' : '#6a5a50' };
      if ((seed >> i) & 1) K.rounded(...alongX(), -hw + 0.08, hw - 0.08, hd - 0.42, hd - 0.1, y - 0.005, y + 0.07, 0.025, wool, 0.95, CLOTH);
      else {
        K.rounded(...alongZ(), -hd + 0.62, hd - 0.06, -hw + 0.02, hw - 0.02, y - 0.02, y + 0.025, 0.02, wool, 0.95, CLOTH);
        K.rounded(...alongX(), -hw + 0.03, hw - 0.1, -hd + 0.56, -hd + 0.74, y, y + 0.05, 0.025, wool, 1, CLOTH);
      }
    }
    // the ladder at the foot, a rail at the head, and a guard rail on the top bed's open side
    for (const y of [0.74, 0.98, 1.22]) pbox(-hw + 0.05, hw - 0.05, y - 0.012, y + 0.012, hd - 0.037, hd - 0.013, '#8a9197', 1, null, METAL);
    pbox(-hw + 0.05, hw - 0.05, h - 0.05, h - 0.02, -hd + 0.01, -hd + 0.04, FR, 1, null, SATIN);
    pbox(hw - 0.036, hw - 0.012, BUNK.high + 0.17, BUNK.high + 0.2, -hd + 0.05, 0.1, FR, 1.05, null, SATIN);
    pbox(hw - 0.036, hw - 0.012, BUNK.high - 0.05, BUNK.high + 0.2, 0.07, 0.1, FR, 1.05, null, SATIN);
    return true;
  },
  combi(K, F, p) {
    const { pbox, P } = F, hw = p.w / 2, hd = p.d / 2, back = -hd + 0.27, col = '#aab0b5';
    const lat = (x, z, prof, hex, k = 1, n = 20, surf = METAL) => { const [u, v] = P(x, 0, z); K.lathe(u, v, prof, hex, k, n, surf); };
    // the column, its access panel with a screw at each corner, and the splash back up the wall
    pbox(-hw, hw, 0, 0.84, -hd, back, '#ffffff', 0.98, STEEL, METAL);
    pbox(-hw + 0.05, hw - 0.05, 0.44, 0.78, back, back + 0.006, '#ffffff', 1.06, STEEL, METAL);
    for (const x of [-hw + 0.075, hw - 0.075]) for (const y of [0.465, 0.755]) pbox(x - 0.008, x + 0.008, y - 0.008, y + 0.008, back + 0.006, back + 0.01, '#5a6066', 1, null, METAL);
    pbox(-hw - 0.012, hw + 0.012, 0.84, 0.875, -hd, back + 0.03, '#ffffff', 1.05, STEEL, METAL);
    pbox(-hw - 0.012, hw + 0.012, 0.875, 1.02, -hd, -hd + 0.03, '#ffffff', 1.02, STEEL, METAL);
    // the basin: a shallow dish with a rolled rim, wet at the bottom, and its one push-button spout
    lat(0, -hd + 0.16, [[0, 0.879], [0.05, 0.88], [0.1, 0.892], [0.115, 0.906], [0.128, 0.906], [0.132, 0.876]], '#8f969c', 1);
    lat(0, -hd + 0.16, [[0, 0.8835], [0.045, 0.884]], '#39454d', 1, 16, GLOSS);
    pbox(-0.014, 0.014, 0.945, 0.965, -hd + 0.03, -hd + 0.1, '#c4c9cd', 1.05, null, METAL);
    pbox(0.09, 0.125, 0.94, 0.975, -hd + 0.03, -hd + 0.042, '#d2d6d9', 1.1, null, METAL);
    // the bowl on its foot, no seat, only a rolled rim, scuffed where people sit
    lat(0, -hd + 0.42, [[0.11, 0], [0.1, 0.03], [0.12, 0.2], [0.17, 0.36], [0.185, 0.385], [0.188, 0.4], [0.178, 0.41], [0.15, 0.405], [0.135, 0.38], [0.1, 0.3], [0, 0.29]], col, 1, 24);
    pbox(-0.11, 0.11, 0.1, 0.38, back - 0.01, -hd + 0.36, '#ffffff', 0.96, STEEL, METAL);
    // the flush, a push button beside the panel
    pbox(-0.02, 0.02, 0.395, 0.425, back, back + 0.012, '#d2d6d9', 1.1, null, METAL);
  },
};
// True when `p` is one of these and has been drawn.
export function drawCellForm(K, F, p) {
  const f = FORMS[p.form];
  if (!f) return false;
  f(K, F, p);
  return true;
}
