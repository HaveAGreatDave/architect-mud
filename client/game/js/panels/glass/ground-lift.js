// A PAD THAT DOESN'T LOOK LIKE ONE (`flags.covert` on an airfield tile, `cv` on its map cell): Blackdamp's, on bare ash
// (docs/proposals/blackdamp.md). It goes by the same clock as the city's lift pads (client/shared/pad-lift.js), and has
// none of their furniture: no paint, no guard glass, no lamps round it. The ground parts and there's lamplight down there.
//
// ⚠ THE LEAVES' TOPS ARE NEVER DRAWN. The hole in the ground (gl/floor.js `uHole`) is cut only as wide as they've parted, so
// what's left of the ash is the ash itself, and shut there's nothing to find. What's drawn is their two edges, the shaft and
// the platform.
//
// `groundLiftFaces` is pad-lift.js liftFaces' twin: metres, x across the seam, z along it, y up, 0 the ground, each face
// { p, n, c, k, glow }. A `glow` face is lit by the lamps down there and not by the day.
import { PAD_LIFT, platformAt } from '../../../../shared/pad-lift.js';
import { TILE_M } from '../../../../shared/world-scale.js';

const LEAF = 0.24, UP = [0, 1, 0];
const PLATE = ['#26262a', '#1f1f23'], EDGE = '#17171a', IRON = '#4a4a4e', DUST = '#6f655a', TIMBER = '#7a5c3c', FLAME = '#ffbe68', BRASS = '#a87c3c';
const WARM = ['#5e4128', '#533a25'];   // the walls low down, where the lamps are
const roll = (i) => { const s = Math.sin(i * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

/** Every face of it at `P` (pad-lift.js liftAt), for an opening `R` metres either side of the seam. */
export function groundLiftFaces(P, { R = PAD_LIFT.R, depth = PAD_LIFT.DEPTH } = {}) {
  const out = [];
  if (!P.moving) return out;
  const face = (p, n, c, k = 1, glow = false) => out.push(glow ? { p, n, c, k, glow } : { p, n, c, k });
  const box = (x0, x1, y0, y1, z0, z1, c, k, glow) => {
    face([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], UP, c, k, glow);
    face([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], c, k * 0.8, glow); face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], c, k * 0.8, glow);
    face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], c, k * 0.7, glow); face([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0], c, k * 0.7, glow);
  };
  const floor = -(depth + PAD_LIFT.POST + 0.25), bands = 6;
  // the four walls, in plate at the top and going warm as they get down to the lamps, with an iron girt at each band
  const walls = [[[1, 0], [0, 1]], [[-1, 0], [0, 1]], [[0, 1], [1, 0]], [[0, -1], [1, 0]]];
  for (let b = 0; b < bands; b++) {
    const y0 = floor * b / bands, y1 = floor * (b + 1) / bands, deep = (b + 0.5) / bands;
    for (const [o, a] of walls) for (let i = 0; i < 4; i++) {
      const u0 = -R + R * i / 2, u1 = u0 + R / 2, at = (u, y, off = 0) => [o[0] * (R - off) + a[0] * u, y, o[1] * (R - off) + a[1] * u], n = [-o[0], 0, -o[1]];
      face([at(u0, y0), at(u1, y0), at(u1, y1), at(u0, y1)], n, PLATE[(i + b) % 2], 0.9 - 0.5 * deep);
      if (b > 1) face([at(u0, y0, 0.008), at(u1, y0, 0.008), at(u1, y1, 0.008), at(u0, y1, 0.008)], n, WARM[(i + b) % 2], 0.18 + 0.75 * (b - 1) / bands, true);
      if (i === 0 && b) face([at(-R, y0 + 0.05, 0.05), at(R, y0 + 0.05, 0.05), at(R, y0 - 0.05, 0.05), at(-R, y0 - 0.05, 0.05)], n, IRON, 0.9 - 0.4 * deep);
    }
  }
  face([[-R, floor, -R], [R, floor, -R], [R, floor, R], [-R, floor, R]], UP, '#2a1d13', 0.8, true);
  // a lamp on each of the long walls, half way down and near the foot
  for (const s of [-1, 1]) for (const [y, z] of [[floor * 0.46, -R * 0.55], [floor * 0.82, R * 0.55]]) {
    const x = s * (R - 0.2);
    box(x - 0.07, x + 0.07, y - 0.02, y + 0.2, z - 0.07, z + 0.07, FLAME, 1, true); box(x - 0.1, x + 0.1, y + 0.2, y + 0.26, z - 0.1, z + 0.1, BRASS, 0.7); box(x - 0.09, x + 0.09, y - 0.08, y - 0.02, z - 0.09, z + 0.09, BRASS, 0.6);
    const w = s * (R - 0.014), g = 0.85; face([[w, y + g, z - g], [w, y + g, z + g], [w, y - g, z + g], [w, y - g, z - g]], [-s, 0, 0], '#a86a34', 0.62, true);
  }
  // the platform: boards in an iron frame, off which the ash has been swept
  const y = platformAt(P, depth), k = 0.95 - 0.5 * Math.min(1, -y / depth), r = R - 0.09, N = 14;
  for (let i = 0; i < N; i++) {
    const a = -r + 2 * r * i / N, b = a + 2 * r / N - 0.03, sh = 0.8 + 0.28 * roll(i);
    face([[a, y, -r], [b, y, -r], [b, y, r], [a, y, r]], UP, TIMBER, k * sh * 0.75); face([[a, y + 0.002, -r], [b, y + 0.002, -r], [b, y + 0.002, r], [a, y + 0.002, r]], UP, '#5a3d22', 0.45 * sh * Math.min(1, -y / depth), true);
  }
  face([[-r, y - 0.02, -r], [r, y - 0.02, -r], [r, y - 0.02, r], [-r, y - 0.02, r]], UP, EDGE, k);
  for (const s of [-1, 1]) { box(s * r - 0.06, s * r + 0.06, y - 0.22, y + 0.03, -r, r, IRON, k); box(-r, r, y - 0.22, y + 0.03, s * r - 0.06, s * r + 0.06, IRON, k); }
  // the posts her feet are on, so the leaves can pass under them
  if (P.posts > 0.01) for (const s of [-1, 1]) { const h = (PAD_LIFT.POST + 0.3) * P.posts, z = s * R * 0.3; box(-0.09, 0.09, y, y + h, z - 0.09, z + 0.09, IRON, k); }
  // the leaves' two edges: black plate, bolted, with the ash they carry showing in section over it and running off
  const s0 = P.open * R;
  if (P.open > 0.001 && P.open < 0.999) for (const s of [-1, 1]) {
    const x = s * s0, n = [-s, 0, 0];
    face([[x, 0, -R], [x, 0, R], [x, -0.07, R], [x, -0.07, -R]], n, DUST, 0.8);
    face([[x, -0.07, -R], [x, -0.07, R], [x, -LEAF, R], [x, -LEAF, -R]], n, PLATE[0], 1.1);
    for (let i = 0; i < 12; i++) { const z = -R + (i + 0.5) * R / 6; face([[x - s * 0.01, -0.13, z - 0.03], [x - s * 0.01, -0.13, z + 0.03], [x - s * 0.01, -0.19, z + 0.03], [x - s * 0.01, -0.19, z - 0.03]], n, IRON, 1.4); }
    for (let i = 0; i < 16; i++) {
      const q = roll(i + (s > 0 ? 40 : 0) + Math.floor(P.open * 9) * 17); if (q < 0.4) continue;
      const z = -R + (i + roll(i + 80)) * R / 8, l = 0.3 + 1.5 * q, w = 0.012 + 0.02 * roll(i + 60);
      face([[x - s * 0.02, -0.02, z - w], [x - s * 0.02, -0.02, z + w], [x - s * 0.03, -0.02 - l, z + w * 0.4], [x - s * 0.03, -0.02 - l, z - w * 0.4]], n, DUST, 0.75);
    }
  }
  return out;
}

/** What it cuts out of the ground, in world tiles for a view's `groundHoles`, or null while it's shut. */
export function groundHole(P, R, x, y) {
  if (!(P.open > 0.001)) return null;
  const w = P.open * R / TILE_M, h = R / TILE_M;
  return [x - w, y - h, x + w, y + h];
}
