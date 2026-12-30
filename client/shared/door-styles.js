// DOOR STYLES: what a building's sliding doors are made of, by the place it stands in. One table for the street's leaves
// (client/game/js/panels/glass/street-doors.js), the pair in every doorway indoors (gl/room-lock.js) and the frame round a
// street door from inside (gl/room-mesh.js), so a building's front door and its inner doors match.
//
// ⚠ NOTHING HERE SWINGS. A leaf goes along its own plane, into the wall, the head or the floor, and it's held at the
// doorway's edge as it goes (`slid`), so it never shows past the opening it stands in, whatever is on the other side.
//
// WHICH STYLE A DOOR HAS (doorStyleFor), nearest first: `flags.door_style` on the room or on anything it stands in, then
// its region's row, `regions.doors`: { style, districts: { <district>: <style> } }. With neither it's `steel`,
// the plain hololock and the glass one, which street-doors.js and room-lock.js draw themselves. The doors with a look of
// their own (a vault, a crest, a grille, a revolving door, the clone facility's) keep it wherever they are.
//
// Pure, and no imports: the server, the page and the gates all load this.

// frame: the jambs and head round a street door from inside, and the line let into the head
export const DOOR_STYLES = Object.freeze({
  steel:    { name: 'Hololock steel', frame: { jamb: '#5d646e', head: '#5d646e', line: '#22262b' } },
  timber:   { name: 'Plank and strap iron', frame: { jamb: '#4e3725', head: '#4e3725', line: '#2a2a2d' } },
  scrap:    { name: 'Welded scrap with teeth', frame: { jamb: '#4a2c20', head: '#5a3324', line: '#8a7a22' } },
  bulkhead: { name: 'Launch bulkhead', frame: { jamb: '#8d8a83', head: '#8d8a83', line: '#9b59b6' } },
  plate:    { name: 'Bolted plate on brass', frame: { jamb: '#4a4e54', head: '#4a4e54', line: '#a8843c' } },
  deco:     { name: 'Lacquer and brass', frame: { jamb: '#2b2622', head: '#2b2622', line: '#c2a15a' } },
  shutter:  { name: 'Roller shutter', frame: { jamb: '#565b5f', head: '#6a7075', line: '#d09a22' } },
});
export const isDoorStyle = (s) => typeof s === 'string' && Object.hasOwn(DOOR_STYLES, s);
export const doorFrameOf = (style) => (DOOR_STYLES[style] || DOOR_STYLES.steel).frame;

// The style for `zone`'s doors. getZone(id) and getRegion(id) are the caller's Maps, so this never queries.
export function doorStyleFor(zone, getZone, getRegion) {
  let region = null, district = null;
  const seen = new Set();
  for (let z = zone, hop = 0; z && hop < 8 && !seen.has(z.id); hop++) {
    seen.add(z.id);
    const f = z.flags || {};
    if (isDoorStyle(f.door_style)) return f.door_style;
    region ||= f.region_id || null; district ||= f.district || null;
    z = z.parent_zone ? getZone(z.parent_zone) : null;
  }
  const d = region ? getRegion(region)?.doors : null;
  const s = (district && d?.districts?.[district]) || d?.style;
  return isDoorStyle(s) ? s : 'steel';
}

// ── THE LEAVES ──────────────────────────────────────────────────────────────────────────────────────
// A leaf is { way: [x, y], dist, parts }: the way it goes to open and how far, metres. A part is a plate on it, in the
// doorway's own frame (x across it about its middle, y up from the floor, metres), shut:
//   { x0, x1, y0, y1, d, hex, m }   a box standing `d` proud of the leaf's face (0 is the leaf itself)
//   { poly: [[x, y] x4], d, hex }   a flat four-sided piece on it, for a brace or a tooth
//   m: 'glass' see-through (street doors only), 'lock' the lock's own light, 'lamp' lit, 'metal', 'satin', 'matte'
//   fine: true  small enough to leave out from across the street
// ⚠ `d` STAYS UNDER 0.04. The leaf runs inside the wall's own thickness, and anything prouder came out through the plaster
// beside the doorway as it opened. And two parts that overlap differ in `d` by 5 mm or more, or they fight for the pixel.
const SEAM = 0.003;
const mixHex = (hex, k) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('');
const HEX = /^#[0-9a-f]{6}$/i;
// a number from 0 to 1 that's the same for the same place on the same door
const rnd = (i, j = 0) => { const x = Math.sin(i * 127.1 + j * 311.7 + 7.3) * 43758.5453; return x - Math.floor(x); };

function leaf(way, dist, draw) {
  const parts = [];
  const add = (x0, x1, y0, y1, d, hex, m = 'matte', fine = false) => { const a = Math.min(x0, x1), b = Math.max(x0, x1); if (b - a > 0.002 && y1 - y0 > 0.002) parts.push({ x0: a, x1: b, y0, y1, d, hex, m, ...(fine ? { fine } : {}) }); };
  const poly = (pts, d, hex, m = 'matte', fine = false) => parts.push({ poly: pts, d, hex, m, ...(fine ? { fine } : {}) });
  draw(add, poly);
  return { way, dist, parts };
}
// two leaves that part: `draw(add, poly, w, s)` in metres from the jamb (0) to the meeting edge (w), mirrored for the right one
const parting = (half, draw) => [-1, 1].map((s) => leaf([s, 0], half, (add, poly) => {
  const X = (t) => (s < 0 ? -half + t : half - t);
  draw((t0, t1, ...rest) => add(X(t0), X(t1), ...rest), (pts, ...rest) => poly(pts.map(([t, y]) => [X(t), y]), ...rest), half - SEAM, s);
}));

const BUILD = {
  // The Reach: planks behind strap iron, a brace, and the lock in an iron box. Glazed, six lights over a planked foot.
  timber({ half, H, glass, body }) {
    const wood = body || '#76583c', gap = '#1d150f', iron = '#2b2b2e', dark = mixHex(wood, 0.62);
    return parting(half, (add, poly, w, s) => {
      const sill = 0.92, planks = (y0, y1) => {
        add(0, w, y0, y1, 0, gap);
        const n = Math.max(2, Math.round(w / 0.155));
        for (let i = 0; i < n; i++) add(w * i / n + 0.004, w * (i + 1) / n - 0.004, y0 + 0.006, y1 - 0.004, 0.006, mixHex(wood, 0.82 + 0.34 * rnd(i, s)));
      };
      const strap = (y) => { add(0.012, w - 0.05, y, y + 0.075, 0.016, iron, 'satin'); for (let t = 0.07; t < w - 0.08; t += 0.15) add(t - 0.011, t + 0.011, y + 0.026, y + 0.048, 0.022, '#5a5650', 'metal', true); };
      if (glass) {
        planks(0, sill - 0.09); strap(0.2);
        for (const [t0, t1, y0, y1] of [[0, 0.1, sill - 0.09, H], [w - 0.1, w, sill - 0.09, H], [0.1, w - 0.1, sill - 0.09, sill], [0.1, w - 0.1, H - 0.11, H]]) add(t0, t1, y0, y1, 0, mixHex(wood, 0.9));
        add(0.1, w - 0.1, sill, H - 0.11, 0, '#a7b0a4', 'glass');
        add(w / 2 - 0.014, w / 2 + 0.014, sill, H - 0.11, 0, dark);
        const rows = Math.max(3, Math.round((H - 0.11 - sill) / 0.36));
        for (let i = 1; i < rows; i++) { const y = sill + (H - 0.11 - sill) * i / rows; add(0.1, w - 0.1, y - 0.013, y + 0.013, 0.004, dark); }
      } else {
        planks(0, H);
        for (let y = 0.24; y < H - 0.3; y += Math.max(0.7, (H - 0.66) / Math.max(1, Math.round((H - 0.66) / 1.4)))) strap(y);
        // the brace, from the foot at the jamb up to the head at the meeting edge
        poly([[0.03, 0.33], [0.17, 0.33], [w - 0.07, H - 0.45], [w - 0.21, H - 0.45]], 0.011, dark);
      }
      // the lock: an iron box on the meeting edge with a lit slot, and a bar to pull it by
      const ly = glass ? 0.95 : 0.98;
      add(w - 0.15, w - 0.012, ly, ly + 0.3, 0.028, iron, 'satin');
      add(w - 0.115, w - 0.047, ly + 0.2, ly + 0.245, 0.034, '#2ff3c0', 'lock');
      add(w - 0.095, w - 0.067, ly + 0.03, ly + 0.17, 0.038, '#77716a', 'metal');
      add(w - 0.006, w, 0, H, 0.018, gap);
    });
  },

  // The Scarletwastes: sheet cut off other things and welded together, rebar across it, and teeth down the meeting edge
  // that close into each other. Glazed, a slit behind bars.
  scrap({ half, H, glass, body }) {
    const rust = body || '#6b3a27', PAINT = ['#6e3024', '#5e3b27', '#5b5852', '#7c6126', '#454c3b', '#6a3d2b', '#4a3a33'];
    return parting(half, (add, poly, w, s) => {
      const e = s < 0 ? 0 : 5, y0 = 1.12, y1 = Math.min(H - 0.25, 1.78);
      if (glass) { add(0, w, 0, y0, 0, rust); add(0, w, y1, H, 0, rust); add(0, 0.09, y0, y1, 0, rust); add(w - 0.1, w, y0, y1, 0, rust); add(0.09, w - 0.1, y0, y1, 0, '#8f8a78', 'glass'); } else add(0, w, 0, H, 0, rust);
      // the patches: each off something else, laid over the last
      const N = Math.max(5, Math.round(H * w * 4));
      for (let i = 0; i < N; i++) {
        const pw = w * (0.34 + 0.4 * rnd(i, e)), ph = 0.26 + 0.34 * rnd(i, e + 1), t = (w - pw) * rnd(i, e + 2), y = Math.max(0.01, Math.min(H - ph - 0.01, H * (i + 0.5) / N - ph / 2));
        if (glass && y + ph > y0 - 0.02 && y < y1 + 0.02) continue;
        add(t, t + pw, y, y + ph, 0.006 + 0.005 * (i % 3), mixHex(PAINT[Math.floor(rnd(i, e + 3) * PAINT.length)], 0.8 + 0.3 * rnd(i, e + 4)));
        for (const [a, b] of [[0.03, 0.03], [pw - 0.05, 0.03], [0.03, ph - 0.05], [pw - 0.05, ph - 0.05]]) add(t + a, t + a + 0.02, y + b, y + b + 0.02, 0.022, '#3b322c', 'metal', true);
      }
      if (glass) for (let t = 0.14; t < w - 0.12; t += 0.095) add(t, t + 0.02, y0 - 0.05, y1 + 0.05, 0.024, '#3a3431', 'satin');
      for (const y of [0.55, ...(H > 1.9 ? [1.86] : [])]) add(0, w - 0.03, y, y + 0.028, 0.028, '#40352e', 'satin');   // rebar
      // the teeth, this leaf's in the gaps between the other's
      const pitch = 0.3;
      for (let y = 0.1 + (s < 0 ? 0 : pitch / 2); y + 0.2 < H; y += pitch) poly([[w - 0.05, y], [w + 0.085, y + 0.085], [w + 0.085, y + 0.1], [w - 0.05, y + 0.19]], s < 0 ? 0.033 : 0.039, mixHex('#8d877c', 0.8 + 0.3 * rnd(y * 10, e)), 'satin');
      add(w - 0.24, w - 0.1, 0.98, 1.09, 0.03, '#2a2522', 'satin');
      add(w - 0.215, w - 0.125, 1.01, 1.06, 0.036, '#2ff3c0', 'lock');   // a tail lamp off something, wired to the lock
    });
  },

  // Terminus: a launch bulkhead. It parts across the middle, the top half up into the head and the bottom down into the
  // floor, with a locking ring over the seam. Glazed, two ports a half.
  bulkhead({ half, H, glass, body }) {
    const pale = body || '#a9a69d', deep = mixHex(pale, 0.62), order = '#9b59b6', mid = Math.min(1.12, H * 0.52), W = half - 0.002;
    const R = Math.min(0.34, half * 0.62), r = R * 0.62, c = Math.cos(Math.PI / 4), ring = (k, up) => { const y = (v) => mid + up * v;
      return [[[-R, y(0)], [-R * c, y(R * c)], [-r * c, y(r * c)], [-r, y(0)]], [[-R * c, y(R * c)], [0, y(R)], [0, y(r)], [-r * c, y(r * c)]], [[0, y(R)], [R * c, y(R * c)], [r * c, y(r * c)], [0, y(r)]], [[R * c, y(R * c)], [R, y(0)], [r, y(0)], [r * c, y(r * c)]]][k]; };
    const half_ = (up, lo, hi) => leaf([0, up], hi - lo, (add, poly) => {
      const edge = up > 0 ? lo : hi, far = up > 0 ? hi : lo, port = [Math.min(edge + up * 0.42, far - up * 0.12), far - up * 0.12].sort((a, b) => a - b), ports = glass && port[1] - port[0] > 0.2;
      if (ports) {
        add(-W, W, Math.min(edge, port[up > 0 ? 0 : 1]), Math.max(edge, port[up > 0 ? 0 : 1]), 0, pale); add(-W, W, Math.min(far, port[up > 0 ? 1 : 0]), Math.max(far, port[up > 0 ? 1 : 0]), 0, pale);
        for (const [a, b] of [[-W, -W + 0.12], [-0.07, 0.07], [W - 0.12, W]]) add(a, b, port[0], port[1], 0, pale);
        for (const [a, b] of [[-W + 0.12, -0.07], [0.07, W - 0.12]]) add(a, b, port[0], port[1], 0, '#9aa6ad', 'glass');
      } else {
        add(-W, W, lo, hi, 0, pale);
        for (const [a, b] of [[-W + 0.07, -0.045], [0.045, W - 0.07]]) add(a, b, lo + 0.09, hi - 0.09, 0.007, mixHex(pale, 1.1), 'satin');
      }
      // the ribs down either side, and the order's colour in a line along the seam
      for (const x of [-W + 0.015, W - 0.045]) add(x, x + 0.03, lo + 0.02, hi - 0.02, 0.014, deep, 'satin');
      add(-W, W, ...(up > 0 ? [mid + 0.002, mid + 0.05] : [mid - 0.05, mid - 0.002]), 0.012, deep, 'satin');
      add(-W, W, ...(up > 0 ? [mid + 0.056, mid + 0.074] : [mid - 0.074, mid - 0.056]), 0.012, order, 'satin');
      for (let k = 0; k < 4; k++) poly(ring(k, up), 0.022, mixHex('#6e6c68', up > 0 ? 1.12 : 0.92), 'metal');
      poly([[-r, mid], [-r * c, mid + up * r * c], [r * c, mid + up * r * c], [r, mid]], 0.019, '#2c2b2d');
      add(-r * 0.62, r * 0.62, ...(up > 0 ? [mid + 0.012, mid + 0.05] : [mid - 0.05, mid - 0.012]), 0.03, '#2ff3c0', 'lock');
      // grab bars either side of the ring
      if (up < 0) for (const s of [-1, 1]) if (W > R + 0.14) add(s * (R + 0.05), s * (R + 0.08), mid - 0.3, mid - 0.1, 0.034, '#4a4846', 'metal');
    });
    return [half_(1, mid, H), half_(-1, 0, mid)];
  },

  // The Deadband: one sheet of plate in bolted courses on brass straps, that goes all the way across. Everything on it can be
  // read and undone from the front: a gauge, a hatch, and the days chalked up. Glazed, four panes in a brass frame.
  plate({ half, H, glass, body }) {
    const steel = body || '#5b6067', brass = '#a8843c', W = half - 0.002;
    return [leaf([-1, 0], half * 2, (add, poly) => {
      const y0 = 1.12, y1 = Math.min(H - 0.24, 1.8), gx = [-W + 0.16, W - 0.3];
      if (glass) { add(-W, W, 0, y0, 0, steel); add(-W, W, y1, H, 0, steel); add(-W, gx[0], y0, y1, 0, steel); add(gx[1], W, y0, y1, 0, steel); add(gx[0], gx[1], y0, y1, 0, '#a2a89e', 'glass'); } else add(-W, W, 0, H, 0, mixHex(steel, 0.72));
      const rows = Math.max(3, Math.round(H / 0.5));
      for (let i = 0; i < rows; i++) {
        const a = H * i / rows + 0.005, b = H * (i + 1) / rows - 0.005;
        if (glass && b > y0 - 0.02 && a < y1 + 0.02) continue;
        add(-W + 0.004, W - 0.004, a, b, 0.006, mixHex(steel, 0.92 + 0.14 * rnd(i)));
        for (let x = -W + 0.05; x < W - 0.03; x += 0.16) add(x, x + 0.022, b - 0.05, b - 0.028, 0.013, '#8d9094', 'metal', true);
      }
      for (const y of [0.3, H - 0.3]) { add(-W + 0.004, W - 0.02, y, y + 0.07, 0.018, brass, 'satin'); for (let x = -W + 0.08; x < W - 0.06; x += 0.2) add(x, x + 0.026, y + 0.022, y + 0.048, 0.024, '#d8b468', 'metal', true); }
      if (glass) {
        for (const [a, b, c, e] of [[gx[0] - 0.03, gx[1] + 0.03, y0 - 0.03, y0 + 0.012], [gx[0] - 0.03, gx[1] + 0.03, y1 - 0.012, y1 + 0.03], [gx[0] - 0.03, gx[0] + 0.012, y0, y1], [gx[1] - 0.012, gx[1] + 0.03, y0, y1], [(gx[0] + gx[1]) / 2 - 0.013, (gx[0] + gx[1]) / 2 + 0.013, y0, y1], [gx[0], gx[1], (y0 + y1) / 2 - 0.013, (y0 + y1) / 2 + 0.013]]) add(a, b, c, e, 0.014, brass, 'satin');
      } else {
        // the hatch, with its cover's four thumbscrews, and five days in chalk beside it
        const hx = -W + 0.12, hw = Math.min(0.34, W * 0.7);
        add(hx, hx + hw, 1.2, 1.62, 0.014, brass, 'satin'); add(hx + 0.03, hx + hw - 0.03, 1.23, 1.59, 0.02, mixHex(steel, 0.8));
        for (const [a, b] of [[0.045, 1.245], [hw - 0.067, 1.245], [0.045, 1.553], [hw - 0.067, 1.553]]) add(hx + a, hx + a + 0.022, b, b + 0.022, 0.028, '#d8b468', 'metal', true);
        for (let i = 0; i < 4; i++) add(hx + i * 0.045, hx + i * 0.045 + 0.011, 0.72, 0.86, 0.012, '#d9d6cc', 'matte', true);
        poly([[hx - 0.02, 0.735], [hx - 0.02, 0.75], [hx + 0.17, 0.845], [hx + 0.17, 0.83]], 0.017, '#d9d6cc', 'matte', true);
      }
      // the gauge: brass round a pale face, with its needle; the lock's lamp is let into the bottom of it
      const cx = W - 0.15, cy = 1.36, disc = (q, d, hex, m) => { const k = q * Math.SQRT1_2; poly([[cx - q, cy], [cx - k, cy + k], [cx + k, cy + k], [cx + q, cy]], d, hex, m); poly([[cx - q, cy], [cx - k, cy - k], [cx + k, cy - k], [cx + q, cy]], d, hex, m); poly([[cx - k, cy + k], [cx, cy + q], [cx, cy + q], [cx + k, cy + k]], d, hex, m); poly([[cx - k, cy - k], [cx, cy - q], [cx, cy - q], [cx + k, cy - k]], d, hex, m); };
      disc(0.088, 0.02, brass, 'satin'); disc(0.068, 0.026, '#d6d2c2', 'matte');
      poly([[cx - 0.006, cy - 0.005], [cx + 0.006, cy + 0.005], [cx - 0.034, cy + 0.052], [cx - 0.04, cy + 0.048]], 0.032, '#7a1f18', 'matte', true);
      add(cx - 0.024, cx + 0.024, cy - 0.046, cy - 0.024, 0.032, '#2ff3c0', 'lock');
      // the bar you haul it by
      add(W - 0.165, W - 0.135, 0.72, 1.18, 0.036, '#d8b468', 'metal'); for (const y of [0.74, 1.13]) add(W - 0.18, W - 0.12, y, y + 0.03, 0.03, brass, 'satin');
    })];
  },

  // Halcyon Fields and the Glasshouse: dark lacquer with brass let into it, chevrons that meet across the seam. Glazed, the
  // same chevrons over clear glass in slim stiles.
  deco({ half, H, glass, body, trim }) {
    const lac = body || '#2c2723', brass = trim || '#c2a15a', field = mixHex(lac, 1.65);
    return parting(half, (add, poly, w) => {
      const g0 = 0.3, g1 = H - 0.1, st = 0.075;
      if (glass) { add(0, st, 0, H, 0, lac, 'satin'); add(w - st, w, 0, H, 0, lac, 'satin'); add(st, w - st, 0, g0, 0, lac, 'satin'); add(st, w - st, g1, H, 0, lac, 'satin'); add(st, w - st, g0, g1, 0, '#c3c6c2', 'glass'); } else {
        add(0, w, 0, H, 0, lac, 'satin');
        add(st, w - st, g0, g1, 0.006, field, 'satin');
      }
      add(st - 0.012, st, g0, g1, 0.012, brass, 'metal'); add(w - st, w - st + 0.012, g0, g1, 0.012, brass, 'metal');
      add(st - 0.012, w - st + 0.012, g0 - 0.012, g0, 0.012, brass, 'metal'); add(st - 0.012, w - st + 0.012, g1, g1 + 0.012, 0.012, brass, 'metal');
      // the chevrons: each leaf has one arm of each, rising to the seam
      const run = w - st * 2, rise = run * 0.75, n = 4;
      for (let i = 0; i < n; i++) { const y = g0 + 0.12 + i * 0.13, th = i === 0 ? 0.045 : 0.022; if (y + rise + th < g1) poly([[st, y], [st, y + th], [st + run, y + rise + th], [st + run, y + rise]], 0.012, brass, 'metal'); }
      // the flutes over them, and a kick plate
      const f0 = g0 + 0.12 + n * 0.13 + rise + 0.05;
      if (f0 < g1 - 0.15) for (let i = 1; i < 5; i++) add(st + run * i / 5 - 0.005, st + run * i / 5 + 0.005, f0, g1 - 0.04, 0.012, brass, 'metal', true);
      add(0.03, w - 0.03, 0.04, g0 - 0.06, 0.008, mixHex(brass, 0.78), 'metal');
      // the lock's light: a slim line in the meeting stile, over a long pull
      add(w - 0.048, w - 0.028, 1.16, 1.5, 0.018, '#2ff3c0', 'lock');
      add(w - 0.058, w - 0.024, 0.78, 1.1, 0.026, brass, 'metal');
    });
  },

  // The slums, the docks and the Ashway: a roller shutter. The slats go up into the head and the weight bar comes last.
  // Glazed, the slats at eye height are clear.
  shutter({ half, H, glass, body }) {
    const tin = body || '#737a7e', W = half - 0.002;
    return [leaf([0, 1], H, (add, poly) => {
      const foot = 0.24, n = Math.max(8, Math.round((H - foot) / 0.105)), sh = (H - foot) / n, see = (y) => glass && y > 0.95 && y + sh < Math.min(H - 0.1, 1.9);
      for (let i = 0; i < n; i++) {
        const y = foot + i * sh, k = 0.86 + 0.16 * rnd(i) + (rnd(i, 9) > 0.86 ? -0.16 : 0);
        if (see(y)) { add(-W, W, y, y + sh * 0.22, 0, mixHex(tin, 0.8), 'satin'); add(-W, W, y + sh * 0.22, y + sh, 0, '#a9b2b0', 'glass'); for (const x of [-W, W - 0.05]) add(x, x + 0.05, y, y + sh, 0.006, mixHex(tin, 0.85), 'satin'); continue; }
        add(-W, W, y, y + sh, 0, mixHex(tin, 0.6));
        add(-W, W, y + sh * 0.16, y + sh, 0.009, mixHex(tin, k), 'satin');
      }
      // the weight bar along the bottom: hazard stripes, a lifting handle and the lock's light
      add(-W, W, 0, foot, 0.014, '#2a2c2e');
      const p = 0.17;
      for (let x = -W - p; x < W; x += p) { const q = (v) => Math.max(-W, Math.min(W, v)); poly([[q(x), 0.03], [q(x + p / 2), 0.03], [q(x + p / 2 + 0.09), foot - 0.05], [q(x + 0.09), foot - 0.05]], 0.02, '#d09a22'); }
      add(-0.19, 0.19, 0.075, 0.15, 0.028, '#3c4044', 'satin'); add(-0.12, 0.12, 0.1, 0.125, 0.036, '#2ff3c0', 'lock');
    })];
  },
};

/** The leaves of a door in `style`, `half` its half width and `H` its height in metres; `glass` for a street door that's glazed.
 *  Null for `steel`, which each renderer draws itself. Kept by size, so a door on screen isn't built again each frame. */
const kept = new Map();
export function doorLeaves(style, { half, H, glass = false, body = null, trim = null }) {
  const f = BUILD[style];
  if (!f) return null;
  const b = HEX.test(body || '') ? body : null, t = HEX.test(trim || '') ? trim : null, key = [style, half.toFixed(3), H.toFixed(3), glass ? 1 : 0, b, t].join('|');
  let out = kept.get(key);
  if (!out) { if (kept.size > 120) kept.clear(); out = f({ half, H, glass, body: b, trim: t }); kept.set(key, out); }
  return out;
}
/** Where a point of a leaf is with the door `open` 0..1: carried the leaf's way and held at the doorway's edge, so a leaf
 *  gathers into the jamb, the head or the floor and never shows past them. */
const EDGE = 0.012;   // what's left showing at the edge
export function slid(l, x, y, open, half, H) {
  const [wx, wy] = l.way, go = l.dist * open;
  if (!(open > 0)) return [x, y];
  if (wx) { const X = x + wx * go; return [wx < 0 ? Math.max(X, Math.min(x, -half + EDGE)) : Math.min(X, Math.max(x, half - EDGE)), y]; }
  const Y = y + wy * go;
  return [x, wy > 0 ? Math.min(Y, Math.max(y, H - EDGE)) : Math.max(Y, Math.min(y, EDGE))];
}
