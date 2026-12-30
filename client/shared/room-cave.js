// A ROOM CUT IN ROCK: ROOM's other shape that isn't a box, beside a ship's hull (room-layout.js hullSpecOf). It's a run of
// lava tube, or any tunnel: a rounded section that swells, drops and wanders down the room's length, with the rock's own
// lumps, the ledge the last flow left along its foot and the tide lines above that.
//
// This is the one description of the rock. The walking rules (caveRects), the mesh (gl/room-cave.js) and whatever is hung
// on the walls (caveWall) all read it, so a lamp's bracket reaches the rock you see. It's a pure function of the spec:
// no clock, no Math.random. First used for Blackdamp (docs/proposals/blackdamp.md), and it knows nothing about it.
//
// `flags.room.cave`:
//   seed    which rock this is
//   rows    [[v, half, crown, shift], ...]: at `v` metres back from the front wall, half the tube's width at the floor, its
//           height, and how far its middle stands off the room's. Eased between rows. The room's w and h have to hold it
//   rough   0 to 1.5: how lumpy (1)
//   deck    { half }: a plated walkway down the middle, its top the room's floor, with the rough floor showing past it and
//           DROP metres lower
//   pads    [[u0, u1, v0, v1], ...]: boarded platforms level with the deck, for what stands beside it
//   rail    true for a narrow-gauge track let into that deck
//   ribs    metres between the steel arches holding the roof up, or 0 for none
//   ribAt   [v, …]: or each one's own place, for a room whose walls have things on them
//   vents   [{ side, v, y, w, h, dry }]: a split in the rock with lava in it, `w` along the wall and `h` high, behind bars,
//           with somebody's washing on them if `dry`; or, if `fall`, lava coming down past an opening with nothing over it
// The front and back walls are flat bulkheads closing the tube's ends; the sides are the rock.

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const num = (x, lo, hi, d) => (Number.isFinite(+x) && x !== null ? clamp(+x, lo, hi) : d);
const ease = (t) => t * t * (3 - 2 * t);
const sstep = (a, b, x) => ease(clamp((x - a) / (b - a), 0, 1));

const hash = (x, y, s) => { let h = (Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s + 11, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
// smooth noise, -1 to 1
export function caveNoise(x, y, s = 0) {
  const i = Math.floor(x), j = Math.floor(y), a = ease(x - i), b = ease(y - j);
  const p = hash(i, j, s), q = hash(i + 1, j, s), r = hash(i, j + 1, s), t = hash(i + 1, j + 1, s);
  return ((p + (q - p) * a) * (1 - b) + (r + (t - r) * a) * b) * 2 - 1;
}

/** The clean spec, or null. `w`, `d` and `h` are the room's. */
export function caveSpecOf(raw, w, d, h) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const hu = w / 2;
  let rows = (Array.isArray(raw.rows) ? raw.rows : []).filter((r) => Array.isArray(r) && r.slice(0, 3).every((x) => Number.isFinite(+x)))
    .map((r) => { const half = num(r[1], 0.8, hu - 0.05, hu - 0.4), room = hu - 0.05 - half; return [num(r[0], 0, d, 0), half, num(r[2], 1.9, h - 0.05, h - 0.3), num(r[3], -room, room, 0)]; })
    .sort((a, b) => a[0] - b[0]);
  if (!rows.length) rows = [[0, hu - 0.5, h - 0.3, 0]];
  if (rows[0][0] > 0) rows.unshift([0, ...rows[0].slice(1)]);
  if (rows[rows.length - 1][0] < d) rows.push([d, ...rows[rows.length - 1].slice(1)]);
  const out = { seed: Math.round(num(raw.seed, 0, 99999, 1)), rows: rows.map((r) => r.map((x) => +x.toFixed(3))), rough: num(raw.rough, 0, 1.5, 1), hu, h, d };
  if (raw.deck) { out.deck = { half: num(raw.deck.half, 0.5, hu, 1.2) }; if (raw.rail === true) out.rail = true; }
  const pads = (Array.isArray(raw.pads) ? raw.pads : []).filter((q) => Array.isArray(q) && q.length === 4 && q.every(Number.isFinite) && q[1] > q[0] && q[3] > q[2]).slice(0, 8);
  if (out.deck && pads.length) out.pads = pads.map((q) => [Math.max(-hu, q[0]), Math.min(hu, q[1]), Math.max(0, q[2]), Math.min(d, q[3])]);
  const ribs = num(raw.ribs, 0, 20, 0);
  if (ribs >= 1.5) out.ribs = ribs;
  if (Array.isArray(raw.ribAt)) out.ribAt = raw.ribAt.map(Number).filter((v) => v > 0.25 && v < d - 0.25).slice(0, 24);
  const vents = (Array.isArray(raw.vents) ? raw.vents : []).filter((q) => q && (q.side === 'left' || q.side === 'right')).slice(0, 4)
    .map((q) => ({ side: q.side, v: num(q.v, 0.6, d - 0.6, d / 2), y: num(q.y, 0.3, h - 0.5, 1.1), w: num(q.w, 0.4, q.fall === true ? 7 : 5, 1.6), h: num(q.h, 0.2, q.fall === true ? 3.6 : 2, 0.6), ...(q.dry === true ? { dry: true } : {}), ...(q.fall === true ? { fall: true } : {}) }));
  if (vents.length) out.vents = vents;
  return out;
}

/** The tube at `v`: { half, crown, shift }. */
export function caveAt(C, v) {
  const S = C.rows;
  let i = 0; while (i < S.length - 2 && S[i + 1][0] < v) i++;
  const a = S[i], b = S[i + 1] || a, k = b[0] > a[0] ? ease(clamp((v - a[0]) / (b[0] - a[0]), 0, 1)) : 0, m = (q) => a[q] + (b[q] - a[q]) * k;
  return { half: m(1), crown: m(2), shift: m(3) };
}

// The section without its lumps, `inset` metres in from the rock: t runs 0 to 1 from the foot of the left wall over the
// crown to the foot of the right. Flatter in the walls and the roof than an ellipse, as a drained tube is.
export function caveArch(C, v, t, inset = 0) {
  const { half, crown, shift } = caveAt(C, v), a = Math.PI * (1 - t), c = Math.cos(a), s = Math.max(0, Math.sin(a));
  return [shift + (half - inset) * Math.sign(c) * Math.abs(c) ** 0.66, (crown - inset) * s ** 0.8];
}

// How far into a vent (u, y) at `v` is: 0 outside it, 1 at its heart. Its edge is ragged.
export function ventDepth(C, side, v, y) {
  let k = 0;
  for (const q of C.vents || []) {
    if (q.side !== side) continue;
    // (a fall's opening is broken out square, and its edge is torn finer)
    if (q.fall) { const x = Math.abs(v - q.v) / (q.w / 2), z = Math.abs(y - q.y) / (q.h / 2), r = Math.hypot(x * x, z * z) ** 0.5 * (1 + 0.1 * caveNoise(v * 2.3, y * 2.3, C.seed + 73) + 0.05 * caveNoise(v * 6.1, y * 6.1, C.seed + 74)); k = Math.max(k, 1 - sstep(0.86, 1.04, r)); continue; }
    const x = (v - q.v) / (q.w / 2), wander = 0.2 * q.h * caveNoise(v * 1.7, 3.1, C.seed + 71), z = (y - q.y - wander) / (q.h / 2);
    const r = Math.hypot(x * (1 + 0.12 * caveNoise(v * 5, y * 5, C.seed + 72)), z * (1 + 0.45 * Math.abs(x)) * (1 + 0.3 * caveNoise(v * 4.3, y * 2, C.seed + 73)));
    k = Math.max(k, 1 - sstep(0.62, 1.12, r));
  }
  return k;
}
const VENT_IN = 0.42, FALL_IN = 0.75;   // how far back its lava lies, metres, and a fall's

/** The rock itself at `v`, `t` along the section: [u, y]. */
export function cavePoint(C, v, t) {
  const [u0, y0] = caveArch(C, v, t), { half, crown, shift } = caveAt(C, v), side = u0 < shift ? -1 : 1, K = C.rough, s = C.seed;
  const run = t * (half + crown) * 1.45;
  // out from the middle of the section, the way a lump grows
  let nx = u0 - shift, ny = (y0 - crown * 0.42) * 0.9; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
  const foot = sstep(0, 0.5, y0);   // (nothing lifts the foot of the wall off the floor)
  let out = K * foot * (0.13 * caveNoise(run * 0.75, v * 0.55, s) + 0.06 * caveNoise(run * 2.1, v * 1.5, s + 1) + 0.022 * caveNoise(run * 5.4, v * 4.2, s + 2));
  // the ledge the last flow left, and the lines where it stood for a while going down
  const bench = Math.exp(-(((y0 - 0.34 - 0.07 * caveNoise(v * 0.4, side * 5, s + 3)) / 0.17) ** 2)) * (0.2 + 0.1 * caveNoise(v * 0.5, side * 9, s + 4));
  let ridge = 0;
  for (const [y, w] of [[0.86, 0.05], [1.27, 0.035], [1.62, 0.045]]) ridge += w * (0.55 + 0.45 * caveNoise(v * 0.45, y * 7 * side, s + 5)) * Math.exp(-(((y0 - y - 0.07 * caveNoise(v * 0.33, y * 3 + side, s + 6)) / 0.05) ** 2));
  out -= K * (bench + ridge);
  let u = u0 + nx * out, y = y0 + ny * out * foot;
  if (C.vents) u += side * (C.vents.some((q) => q.fall && (q.side === 'left') === side < 0 && Math.abs(v - q.v) < q.w) ? FALL_IN : VENT_IN) * ventDepth(C, side < 0 ? 'left' : 'right', v, y);
  return [clamp(u, -C.hu + 0.02, C.hu - 0.02), clamp(y, 0, C.h - 0.02)];
}

/** How far along the section the rock on one side ('left' or 'right') first stands `y` up. */
export function caveT(C, side, v, y) {
  const L = side === 'left'; let a = 0, b = 0.5;
  for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (cavePoint(C, v, L ? m : 1 - m)[1] < y) a = m; else b = m; }
  return L ? a : 1 - a;
}
/** Where the rock on one side stands at height `y`: its u. */
export const caveWall = (C, side, v, y) => cavePoint(C, v, caveT(C, side, v, y))[0];
/** The innermost the rock comes on one side between v0 and v1, over the heights `ys`: how far from the middle, metres. */
export function caveClear(C, side, v0, v1, ys = [0.45, 1.0, 1.7]) {
  const s = side === 'left' ? -1 : 1, n = Math.max(2, Math.ceil((v1 - v0) / 0.3));
  let k = 1e9;
  for (let i = 0; i <= n; i++) for (const y of ys) k = Math.min(k, s * caveWall(C, side, v0 + (v1 - v0) * i / n, y));
  return k;
}

export const DROP = 0.17;   // how far the rough floor lies under a deck's top
/** The rock floor's height at (u, v): it laps up to 0 at the foot of the walls. */
export function caveRock(C, u, v) {
  const { half, shift } = caveAt(C, v), off = half - Math.abs(u - shift), lap = 1 - sstep(0, 0.75, off);
  const lump = 0.028 * caveNoise(u * 1.3, v * 1.1, C.seed + 20) + 0.012 * caveNoise(u * 3.6, v * 3.1, C.seed + 21);
  return ((C.deck ? -DROP : -0.03) + C.rough * lump) * (1 - lap);
}
/** Whether (u, v) is on the deck, one of its pads or the way out to a side doorway. */
export function onDeck(C, u, v, doors = []) {
  if (!C.deck) return false;
  if (Math.abs(u) <= C.deck.half) return true;
  if ((C.pads || []).some((q) => u >= q[0] && u <= q[1] && v >= q[2] && v <= q[3])) return true;
  return doors.some((o) => (o.wall === 'left' ? u < 0 : o.wall === 'right' && u > 0) && v >= o.a - 0.1 && v <= o.b + 0.1);
}
/** What's under your feet at (u, v). */
export const caveFloor = (C, u, v, doors) => (onDeck(C, u, v, doors) ? 0 : caveRock(C, u, v));

// a side doorway's portal, metres: how wide its jambs are and how deep its head
export const CAVE_DOOR = Object.freeze({ jamb: 0.22, head: 0.26 });

/** Where you can stand: a strip about a metre long at a time, clear of the rock at your knees, chest and head, and the way
 * out to each side doorway. `m` is how far off a wall you're kept, `r` half your own width, `doors` the room's doorways. */
export function caveRects(C, d, m, r, doors = []) {
  const out = [], n = Math.max(1, Math.round(d - 2 * m)), step = (d - 2 * m) / n, at = [];
  for (let i = 0; i < n; i++) {
    const a = m + i * step, b = a + step, k = m * 0.7, L = Math.max(0.3, caveClear(C, 'left', a, b) - k), R = Math.max(0.3, caveClear(C, 'right', a, b) - k);
    at.push([a, b, L, R]); out.push([-L, R, a - 0.01, b + 0.01]);
  }
  for (const o of doors) {
    if (o.wall !== 'left' && o.wall !== 'right') continue;
    const near = at.filter(([a, b]) => b > o.a && a < o.b), e = Math.min(...near.map((q) => (o.wall === 'left' ? q[2] : q[3])), C.hu - m) - 0.05;
    out.push(o.wall === 'left' ? [-C.hu + m - 0.02, -e, o.a + r, o.b - r] : [e, C.hu - m + 0.02, o.a + r, o.b - r]);
  }
  return out;
}
