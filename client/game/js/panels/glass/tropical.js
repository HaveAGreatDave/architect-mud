// Tropical planting for GLASS: palms, tree ferns, banana plants, canopy trees, leaf masses, ground
// cover, lianas and blooms.
//
// Everything is built from flat faces handed to the caller's emitter, so the kit knows nothing of
// the renderer and draws in any frame: an arm's model frame, a park tile, a room. The first user is
// the `palm_house` conservatory (models/conservatory.js), whose jungle is seen through its glass.
//
//   q(pts, day, lit)   pts are [x, y, z] points in the caller's frame, z up, walked in any order
//                      (a leaf is seen from both sides, and the GL pass doesn't cull). `day` is the
//                      face's colour in daylight and `lit` its colour under grow lamps after dark,
//                      both [r, g, b] with the face's own shading already in them.
//
// No renderer imports, no clock and no randomness that isn't the seed's, so a plant is the same
// every time it's captured. No face exists only by night: night is a colour.
// Sizes are the caller's units; every plant is scaled by the one length it's given.
//
// THERE ARE NO TEXTURES, so the surface is in the colours: a leaf darkens toward its base and
// yellows toward its tip, a frond's leaflets alternate, a leaf with the light behind it glows
// yellow-green, a crown is sunlit on top and shaded under, bark streaks. And one slow drift of hue
// runs over the whole bed by position (`drift`), so neighbouring plants share their light and a bed
// reads as one place, whichever tile or plant a face belongs to.

// The light the shading fakes: high and from the south-west, the same side the drums are lit from.
const KEY = (() => { const v = [-0.42, -0.42, 0.80], l = Math.hypot(...v); return v.map((c) => c / l); })();

// A hash of (seed, i) to [0, 1), with murmur3's finaliser so neighbouring seeds don't cluster.
export function rnd(seed, i) {
  let h = (Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(i | 0, 0xc2b2ae35)) | 0;
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const lerp = (a, b, t) => a + (b - a) * t;
const mixc = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const clampc = (c) => c.map((v) => Math.max(0, Math.min(255, Math.round(v))));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Newell's normal, so a face's shading follows the face however its points were walked.
function normalOf(q) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i], b = q[(i + 1) % q.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return unit([nx, ny, nz]);
}

// One slow drift of hue over the bed, by position: warm lime where the light pools, cool blue-green
// in the deep shade between, a few plants across. Continuous, so it runs on across plants and tiles.
const SUNNY = [150, 186, 70], SHADY = [30, 84, 82];
export function drift(x, y, z) {
  return Math.sin(x * 7.3 + y * 2.1) * 0.5 + Math.sin(y * 6.1 - x * 3.7 + 1.3) * 0.35 + Math.sin((x + y) * 13 + z * 9) * 0.15;
}

// The grow lamps are full-spectrum and warm-white, hung high, so after dark a leaf is lit from above
// and a little brighter and more saturated than it is by day: a lit room seen from a dark street.
const LAMP = [255, 244, 214];
function growLit(c, up) {
  const k = 0.86 + 0.34 * up;
  const g = (c[0] + c[1] + c[2]) / 3;
  const sat = [g + (c[0] - g) * 1.45, g + (c[1] - g) * 1.45, g + (c[2] - g) * 1.45];
  return clampc([sat[0] * k * LAMP[0] / 255 * 1.2, sat[1] * k * LAMP[1] / 255 * 1.2, sat[2] * k * LAMP[2] / 255 * 1.2]);
}

// One face, shaded. `two` is a leaf, lit on whichever side faces the key and glowing yellow-green
// where the light comes through it from behind; a trunk or stem (`two` false) isn't. `o.drift`
// takes the bed's hue drift (leaves do, stone and bark less); `o.ao` darkens it by depth in a crown.
const GLOW = [176, 214, 84];
function face(q, pts, base, two = true, o = {}) {
  const n = normalOf(pts);
  const d = n[0] * KEY[0] + n[1] * KEY[1] + n[2] * KEY[2];
  let c = base;
  const dw = o.drift == null ? (two ? 0.22 : 0.06) : o.drift;
  if (dw) {
    let mx = 0, my = 0, mz = 0;
    for (const p of pts) { mx += p[0]; my += p[1]; mz += p[2]; }
    const k = drift(mx / pts.length, my / pts.length, mz / pts.length);
    c = mixc(c, k > 0 ? SUNNY : SHADY, Math.abs(k) * dw);
  }
  let k;
  if (two) {
    k = 0.60 + 0.46 * Math.abs(d);
    // A leaf turned from the light, but high enough to have sky behind it, is backlit: the light
    // comes through it, which in a glasshouse is most of what you see from below.
    if (d < 0 && n[2] > -0.9) c = mixc(c, GLOW, 0.22 * Math.min(1, -d * 1.6));
  } else k = 0.52 + 0.48 * Math.max(0, d);
  if (o.ao) k *= 1 - o.ao;
  q(pts, clampc(mul(c, k)), growLit(c, Math.abs(n[2]) * (1 - (o.ao || 0))));
}

// ── PALETTES ─────────────────────────────────────────────────────────────────────────────────
// Greens kept apart in hue as well as value, which is what makes a mass of foliage read as several
// plants and not one green blanket.
export const GREENS = {
  palm: [[66, 128, 58], [82, 142, 60], [52, 112, 62], [96, 150, 64]],
  young: [138, 182, 80],
  dead: [164, 128, 76],
  fern: [[52, 124, 70], [70, 140, 72], [42, 108, 66]],
  banana: [[100, 168, 74], [118, 176, 80]],
  mass: [[50, 110, 56], [66, 130, 60], [40, 96, 64], [82, 142, 64], [58, 118, 82], [104, 150, 70]],
  trunk: [126, 106, 84], ring: [92, 78, 64], stem: [100, 130, 66],
};
// A few leaves that aren't green: burgundy cordyline, variegated croton, a silver-blue calathea.
export const ACCENTS = [[124, 44, 62], [196, 150, 52], [120, 148, 140], [150, 70, 54]];
// Blooms: heliconia orange, ginger red, orchid pink, plumeria cream.
export const BLOOMS = [[240, 118, 48], [214, 46, 58], [232, 108, 176], [248, 232, 200]];

// A curved strip down a midrib, folded into a V either side of it: the frond, the leaf and the
// fern share it. `path` is the midrib, `widthAt(t)` its half-width, `fold` how far the edges drop
// below the rib (as a share of the width). The colour runs from `colour` darkened at the base to
// yellowed at the tip. `comb` cuts each segment's outer edge back at its start, so the strip reads
// as a row of leaflets (a palm frond, a fern) rather than one blade (a banana, a strap).
function vStrip(q, path, sides, widthAt, fold, colour, colour2, comb = 0) {
  const last = path.length - 1;
  for (let i = 0; i < last; i++) {
    const t0 = i / last, t1 = (i + 1) / last;
    const w0 = widthAt(t0), w1 = widthAt(t1);
    const dn0 = [0, 0, -w0 * fold], dn1 = [0, 0, -w1 * fold];
    const tone = (c) => mixc(mul(c, 0.78 + 0.22 * t1), [168, 196, 86], 0.16 * t1 * t1);
    for (const s of [1, -1]) {
      const e0 = add(add(path[i], mul(sides[i], s * w0 * (1 - comb))), mul(dn0, 1 - comb)), e1 = add(add(path[i + 1], mul(sides[i + 1], s * w1)), dn1);
      const c = s > 0 ? colour : (colour2 || colour);
      face(q, [path[i], path[i + 1], e1, e0], tone(i % 2 && comb ? mul(c, 0.9) : c));
    }
  }
}

// A rib that leaves `from` along azimuth `az` at elevation `el`, `len` long in `n` steps, bending
// down by `droop` radians a step. Returns the points and the horizontal direction across it.
function arc(from, az, el, len, n, droop) {
  const pts = [from], sides = [];
  let p = from, e = el;
  const across = [-Math.sin(az), Math.cos(az), 0];
  for (let i = 0; i < n; i++) {
    const d = [Math.cos(az) * Math.cos(e), Math.sin(az) * Math.cos(e), Math.sin(e)];
    p = add(p, mul(d, len / n));
    pts.push(p);
    e -= droop;
  }
  for (let i = 0; i < pts.length; i++) sides.push(across);
  return { pts, sides };
}

// A tapered prism up a curve: a trunk, a stem or a liana. `sides` faces round, `rAt(t)` its radius,
// `colourAt(i, k)` the colour of segment i's face k, so bark can streak and rings can band.
function tube(q, spine, rAt, sides, colourAt, o) {
  for (let i = 0; i < spine.length - 1; i++) {
    const a = spine[i], b = spine[i + 1];
    const ax = unit(sub(b, a));
    const u = unit(cross(ax, Math.abs(ax[2]) > 0.95 ? [1, 0, 0] : [0, 0, 1])), v = cross(ax, u);
    const r0 = rAt(i / (spine.length - 1)), r1 = rAt((i + 1) / (spine.length - 1));
    for (let k = 0; k < sides; k++) {
      const a0 = k / sides * 6.2832, a1 = (k + 1) / sides * 6.2832;
      const o0 = add(mul(u, Math.cos(a0)), mul(v, Math.sin(a0))), o1 = add(mul(u, Math.cos(a1)), mul(v, Math.sin(a1)));
      face(q, [add(a, mul(o0, r0)), add(a, mul(o1, r0)), add(b, mul(o1, r1)), add(b, mul(o0, r1))], colourAt(i, k), false, o);
    }
  }
}
// Bark: a base colour streaked face by face, mossier toward the foot.
const bark = (base, seed, moss = 0.3) => (i, k) => mixc(mul(base, 0.84 + 0.3 * rnd(seed, 1000 + i * 8 + k)), [70, 104, 58], moss / (1 + i));

// ── A PALM ───────────────────────────────────────────────────────────────────────────────────
// A ringed trunk that leans and curves as it climbs, and a crown of arching fronds: the young ones
// standing up in the middle, the old ones hanging, and one or two dead ones folded against the trunk.
// `H` is the crown's height over the base. o.fronds sets the crown (default 11), o.width how broad
// a frond is for its length (default 0.15), o.girth the trunk.
export function palm(q, x, y, z, H, seed, o = {}) {
  const lean = (0.08 + rnd(seed, 1) * 0.16) * H, la = rnd(seed, 2) * 6.2832;
  const SEG = 6;
  const spine = [];
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG;
    spine.push([x + Math.cos(la) * lean * t * t, y + Math.sin(la) * lean * t * t, z + H * t]);
  }
  const r = H * (o.girth || 0.026);
  tube(q, spine, (t) => r * (1.35 - 0.5 * t), 6, (i, k) => mul(i % 2 ? GREENS.ring : GREENS.trunk, 0.9 + 0.18 * rnd(seed, 60 + i * 6 + k)));
  const top = spine[SEG];
  // The crown shaft: a short green collar the fronds spring from.
  tube(q, [top, add(top, [0, 0, H * 0.05])], () => r * 0.95, 6, () => GREENS.stem);
  const crown = add(top, [0, 0, H * 0.045]);
  const n = o.fronds || 11;
  for (let j = 0; j < n; j++) {
    const az = (j / n) * 6.2832 + rnd(seed, 10 + j) * 0.5;
    const age = rnd(seed, 30 + j);                   // 0 young and upright, 1 old and hanging
    const el = lerp(0.95, -0.05, age);
    const len = H * (0.30 + rnd(seed, 50 + j) * 0.12);
    const { pts, sides } = arc(crown, az, el, len, 5, lerp(0.18, 0.34, age));
    const col = age < 0.18 ? GREENS.young : GREENS.palm[(j + seed) % GREENS.palm.length];
    const col2 = mixc(col, [30, 60, 30], 0.18);
    vStrip(q, pts, sides, (t) => len * (o.width || 0.15) * Math.sin(Math.PI * (0.12 + t * 0.88)), 0.55, col, col2, 0.55);
  }
  // A dead frond or two, hanging straight down the trunk.
  for (let j = 0; j < (o.dead == null ? 1 + (rnd(seed, 90) > 0.5 ? 1 : 0) : o.dead); j++) {
    const az = rnd(seed, 91 + j) * 6.2832, len = H * 0.22;
    const { pts, sides } = arc(crown, az, -1.25, len, 3, 0.05);
    vStrip(q, pts, sides, (t) => len * 0.08 * (1 - t * 0.6), 0.2, GREENS.dead);
  }
  return crown;
}

// ── A TREE FERN ──────────────────────────────────────────────────────────────────────────────
// A short shaggy trunk and a shuttlecock of fronds, finer and darker than a palm's. `H` is the
// trunk; the fronds reach about as far again. With H 0, a ground fern.
export function treeFern(q, x, y, z, H, R, seed) {
  let crown = [x, y, z];
  if (H > 0) {
    const spine = [[x, y, z], [x + R * 0.04, y, z + H * 0.5], [x + R * 0.06, y + R * 0.03, z + H]];
    tube(q, spine, (t) => R * (0.08 - 0.025 * t), 5, bark([92, 70, 54], seed, 0.4));
    crown = spine[2];
  }
  const n = H > 0 ? 8 : 6;
  for (let j = 0; j < n; j++) {
    const az = (j / n) * 6.2832 + rnd(seed, 200 + j) * 0.6;
    const { pts, sides } = arc(crown, az, 0.85, R, H > 0 ? 4 : 3, H > 0 ? 0.38 : 0.5);
    const col = GREENS.fern[(j + seed) % GREENS.fern.length];
    vStrip(q, pts, sides, (t) => R * 0.14 * Math.sin(Math.PI * (0.1 + t * 0.9)), 0.35, col, mixc(col, [24, 50, 30], 0.2), 0.6);
  }
}

// ── A BANANA PLANT ───────────────────────────────────────────────────────────────────────────
// A green pseudostem and five broad paddle leaves, the one big flat leaf a glasshouse is known by,
// one or two of them torn along the veins.
export function banana(q, x, y, z, H, seed) {
  const top = [x, y, z + H * 0.55];
  tube(q, [[x, y, z], top], (t) => H * (0.05 - 0.015 * t), 5, (i, k) => mixc(GREENS.stem, [140, 120, 80], 0.2 * rnd(seed, 320 + k)));
  for (let j = 0; j < 5; j++) {
    const az = (j / 5) * 6.2832 + rnd(seed, 300 + j) * 0.7;
    const len = H * (0.5 + rnd(seed, 310 + j) * 0.15);
    const { pts, sides } = arc(add(top, [0, 0, -H * 0.06 * j / 5]), az, 0.9 - j * 0.08, len, 4, 0.32);
    const col = GREENS.banana[j % 2];
    vStrip(q, pts, sides, (t) => len * 0.22 * Math.sin(Math.PI * (0.06 + t * 0.9)), 0.12, col, mixc(col, [40, 70, 34], 0.15), j === 2 ? 0.35 : 0);
  }
}

// ── A LEAF MASS ──────────────────────────────────────────────────────────────────────────────
// A crown or a clump: a lumpy sphere of foliage, `rx` across and `rz` high, sunlit and yellower on
// top, darker and bluer underneath, its faces in neighbouring greens so it reads as many leaves and
// not a ball. o.detail 1 subdivides the sphere once (80 faces, for a crown seen close), 0 keeps 20.
const ICO = (() => {
  const t = (1 + Math.sqrt(5)) / 2;
  const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(unit);
  const f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
    [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  // Once subdivided: each face into four, the new points pushed out onto the sphere.
  const v2 = v.slice(), f2 = [], mid = new Map();
  const m = (a, b) => {
    const key = a < b ? a * 64 + b : b * 64 + a;
    if (!mid.has(key)) { mid.set(key, v2.length); v2.push(unit(add(v[a], v[b]))); }
    return mid.get(key);
  };
  for (const [a, b, c] of f) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); f2.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]); }
  return [{ v, f }, { v: v2, f: f2 }];
})();
export function leafMass(q, cx, cy, cz, rx, rz, seed, o = {}) {
  const pal = o.greens || GREENS.mass, S = ICO[o.detail ? 1 : 0], stone = !!o.stone;
  const v = S.v.map((p, i) => {
    const k = 0.80 + rnd(seed, 400 + i) * (stone ? 0.32 : 0.42);
    return [cx + p[0] * rx * k, cy + p[1] * rx * k, cz + Math.max(p[2], -0.35) * rz * k];
  });
  for (const [i, [a, b, c]] of S.f.entries()) {
    const up = (S.v[a][2] + S.v[b][2] + S.v[c][2]) / 3;
    if (up < -0.5) continue;   // the underside, on the soil
    let col = pal[(i * 7 + seed) % pal.length];
    if (o.accent != null && rnd(seed, 450 + i) < 0.22) col = ACCENTS[o.accent % ACCENTS.length];
    if (!stone) col = mixc(col, up > 0 ? [150, 190, 76] : [24, 66, 70], Math.abs(up) * (up > 0 ? 0.3 : 0.35));
    face(q, [v[a], v[b], v[c]], col, !stone, { drift: stone ? 0.04 : 0.24, ao: stone ? 0 : Math.max(0, -up) * 0.3 });
  }
  // Blooms on the sunny side: a few small bright stars standing proud of the clump.
  const blooms = o.blooms == null ? 0 : o.blooms;
  for (let j = 0; j < blooms; j++) {
    const a = rnd(seed, 500 + j) * 6.2832, up = 0.2 + rnd(seed, 520 + j) * 0.7;
    const p = [cx + Math.cos(a) * rx * 1.04 * Math.cos(up), cy + Math.sin(a) * rx * 1.04 * Math.cos(up), cz + rz * Math.sin(up)];
    const s = rx * 0.17, col = BLOOMS[(seed + j) % BLOOMS.length];
    q([[p[0] - s, p[1], p[2]], [p[0] + s, p[1], p[2]], [p[0], p[1] + s * 0.4, p[2] + s * 1.3]], col, clampc(mul(col, 1.08)));
    q([[p[0], p[1] - s, p[2] + s * 0.2], [p[0], p[1] + s, p[2] + s * 0.2], [p[0] + s * 0.4, p[1], p[2] + s * 1.2]], mul(col, 0.88), clampc(mul(col, 1.0)));
  }
}

// ── GROUND COVER ─────────────────────────────────────────────────────────────────────────────
// A tuft: four blades fanned up off the soil, `R` long. Thousands of them are what turn a bed of
// separate plants into a floor of green, so each is as few faces as a leaf can be.
export function tuft(q, x, y, z, R, seed) {
  const pal = GREENS.mass, a0 = rnd(seed, 1200) * 6.2832;
  for (let j = 0; j < 4; j++) {
    const a = a0 + j * 1.5708 + rnd(seed, 1210 + j) * 0.6, el = 0.5 + rnd(seed, 1220 + j) * 0.5;
    const tip = [x + Math.cos(a) * R * Math.cos(el), y + Math.sin(a) * R * Math.cos(el), z + R * Math.sin(el) * 0.8];
    // One triangle, a blade from a broad foot: as few faces as a leaf can be, and not a quad, so the
    // bevel's census (glbevel) doesn't count thousands of leaves as rectangles it couldn't find.
    const w = R * 0.22, sx = -Math.sin(a) * w, sy = Math.cos(a) * w;
    face(q, [[x + sx, y + sy, z], tip, [x - sx, y - sy, z]], pal[(j + seed) % pal.length], true, { drift: 0.3 });
  }
}

// ── A HANGING VINE ───────────────────────────────────────────────────────────────────────────
// A curtain of aerial roots or a philodendron's trail: a thin strip from a hook down `len`,
// swaying a little, its leaves the strip's own zigzag.
export function vine(q, x, y, z, len, w, seed) {
  const n = 5, a = rnd(seed, 600) * 6.2832;
  let p = [x, y, z];
  for (let i = 0; i < n; i++) {
    const sw = (rnd(seed, 610 + i) - 0.5) * w * 1.6;
    const nx = [p[0] + Math.cos(a) * sw, p[1] + Math.sin(a) * sw, p[2] - len / n];
    const across = [-Math.sin(a) * w * (1 + (i % 2) * 0.6), Math.cos(a) * w * (1 + (i % 2) * 0.6), 0];
    face(q, [add(p, across), sub(p, across), sub(nx, mul(across, 0.7)), add(nx, mul(across, 0.7))], mixc(GREENS.mass[(i + seed) % GREENS.mass.length], [150, 190, 76], i / n * 0.3));
    p = nx;
  }
}

// ── A LIANA ──────────────────────────────────────────────────────────────────────────────────
// A woody climber slung from one tree to the next, sagging between them, with a few leaves along
// it: what ties the canopy into one wood.
export function liana(q, a, b, sag, r, seed) {
  const N = 6, spine = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, s = 4 * t * (1 - t);
    spine.push([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t) - sag * s]);
  }
  tube(q, spine, () => r, 3, bark([96, 82, 62], seed, 0));
  for (let i = 1; i < N; i += 2) {
    const p = spine[i], az = rnd(seed, 1300 + i) * 6.2832;
    const { pts, sides } = arc(p, az, -0.3, r * 9, 2, 0.4);
    vStrip(q, pts, sides, (t) => r * 3.4 * Math.sin(Math.PI * (0.1 + t * 0.9)), 0.15, GREENS.mass[(i + seed) % GREENS.mass.length]);
  }
}

// ── A BROADLEAF TREE ─────────────────────────────────────────────────────────────────────────
// The rainforest's canopy tree: a slim streaked trunk on buttress roots that forks into three or
// four limbs, each ending in a crown of leaf, with one crown on top, a bromeliad in the fork and
// moss hanging off the limbs. Bluer than the palms, so the two canopies read apart. `H` is the top
// of the crown. Returns the fork, where a liana can hang from.
const CANOPY = [[44, 98, 62], [56, 114, 64], [38, 88, 72], [70, 124, 62], [88, 136, 66]];
export function broadleafTree(q, x, y, z, H, seed) {
  const la = rnd(seed, 700) * 6.2832, lean = H * 0.06;
  const fork = [x + Math.cos(la) * lean, y + Math.sin(la) * lean, z + H * 0.58];
  const trunk = [118, 104, 88];
  tube(q, [[x, y, z], [x + Math.cos(la) * lean * 0.4, y + Math.sin(la) * lean * 0.4, z + H * 0.3], fork], (t) => H * (0.036 - 0.013 * t), 6, bark(trunk, seed, 0.45));
  // Buttress roots: thin fins flaring from the foot of the trunk.
  for (let i = 0; i < 4; i++) {
    const a = la + i * 1.5708 + rnd(seed, 760 + i) * 0.5, R = H * (0.07 + rnd(seed, 765 + i) * 0.04);
    face(q, [[x, y, z + H * 0.13], [x, y, z], [x + Math.cos(a) * R, y + Math.sin(a) * R, z]], mixc(trunk, [74, 100, 60], 0.3), true, { drift: 0.05 });
  }
  const limbs = 3 + (rnd(seed, 701) > 0.5 ? 1 : 0);
  for (let i = 0; i < limbs; i++) {
    const a = la + (i / limbs) * 6.2832 + rnd(seed, 710 + i) * 0.6, reach = H * (0.20 + rnd(seed, 720 + i) * 0.10);
    const end = [fork[0] + Math.cos(a) * reach, fork[1] + Math.sin(a) * reach, fork[2] + H * (0.14 + rnd(seed, 730 + i) * 0.12)];
    tube(q, [fork, end], (t) => H * (0.019 - 0.009 * t), 4, bark([108, 94, 80], seed + i, 0.2));
    leafMass(q, end[0], end[1], end[2], H * (0.15 + rnd(seed, 740 + i) * 0.05), H * 0.11, seed * 3 + i, { greens: CANOPY, detail: 1, blooms: i === 0 && rnd(seed, 750) > 0.6 ? 2 : 0 });
    // Moss hanging off the limb: a strand or two from half way along it.
    const mid = mixc(fork, end, 0.55);
    vine(q, mid[0], mid[1], mid[2], H * (0.10 + rnd(seed, 770 + i) * 0.08), H * 0.012, seed * 11 + i);
  }
  leafMass(q, fork[0], fork[1], z + H * 0.86, H * 0.18, H * 0.13, seed * 5 + 9, { greens: CANOPY, detail: 1 });
  bromeliad(q, fork[0], fork[1], fork[2], H * 0.06, seed * 13);
  return fork;
}

// ── A BROMELIAD ──────────────────────────────────────────────────────────────────────────────
// A rosette of stiff strap leaves round a bright bract: the flash of red low in a glasshouse bed,
// and what grows in the crotches of trees and on rock ledges. `R` is the spread.
export function bromeliad(q, x, y, z, R, seed) {
  const n = 7, base = [x, y, z];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.2832 + rnd(seed, 800 + i) * 0.4;
    const { pts, sides } = arc(base, a, 0.95, R, 2, 0.55);
    vStrip(q, pts, sides, (t) => R * 0.12 * (1 - t * 0.7), 0.25, i % 2 ? [70, 122, 62] : [98, 134, 58]);
  }
  const col = BLOOMS[(seed >>> 0) % 2], s = R * 0.18;
  q([[x - s, y, z + R * 0.1], [x + s, y, z + R * 0.1], [x, y + s * 0.3, z + R * 0.75]], col, clampc(mul(col, 1.1)));
  q([[x, y - s, z + R * 0.1], [x, y + s, z + R * 0.1], [x + s * 0.3, y, z + R * 0.7]], col, clampc(mul(col, 1.1)));
}

// ── A ROCK ───────────────────────────────────────────────────────────────────────────────────
// A faceted boulder or an outcrop, `r` across and `rz` high: the leaf mass's shape in stone, with
// moss on whichever faces look up.
export function rock(q, cx, cy, cz, r, rz, seed, col = [112, 106, 96]) {
  leafMass(q, cx, cy, cz, r, rz, seed, { stone: true, detail: 1, greens: [col, mul(col, 0.86), mul(col, 1.08), mixc(col, [76, 112, 60], 0.6), mixc(col, [64, 104, 58], 0.75)] });
}
