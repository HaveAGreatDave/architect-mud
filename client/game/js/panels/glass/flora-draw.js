// FLORA DRAWERS: one painter per growth form, for the wildlands plants (client/shared/flora.js).
//
// A species is content (content/map/flora.json): a name, a growth form, two colours and a size. This
// file knows how to draw each FORM, and nothing about which species use it, so a creosote and a
// sagebrush are the same drawer in two colours, and a new species is a content row.
//
// Every painter draws on a 2-D context at a ground point (x, by), sized in metres through `S`
// (pixels per metre at the plant's depth), lit from the upper left like the rest of the scatter. It
// is called twice over: into a billboard texture once per species, variant and lighting (GLASS 2,
// through windshield.js `drawPlantBB`), and straight onto the canvas on the 2-D path. So it must
// take everything from its arguments: `col(rgb, k)` returns the CSS colour of `rgb` scaled by `k`,
// dimmed for night and fogged for distance by the caller, and `rnd(i)` is the plant's own die.
//
// ⚠ NO BACKTICKS IN COMMENTS HERE EITHER: client:smoke parses this as a module, and the habit of
// quoting identifiers with them is how a template literal elsewhere once ended early.

import { paintDesert, DESERT_FORMS } from '../gl/cactus-kit.js';

// Height of each form in metres at scale 1, for sizing the billboard it is baked into.
export const FLORA_FORM_H = {
  shrub: 1.3, columnar: 7.5, paddle: 1.5, cholla: 1.7, barrel: 1.1, rosette: 1.2, yucca: 3.6, joshua: 6.2,
  ocotillo: 4.6, juniper: 4.6, broadtree: 7.2, feathery: 3.8, grass: 0.8, flowers: 0.5, snag: 5.2, thorn: 3.2,
  weeping: 6.4, organpipe: 4.2, hedgehog: 0.45, sotol: 4.2, ribs: 4.4, paloverde: 5.4,
};
// How much snow each form keeps (see SNOW_HOLD in windshield.js): a flat crown catches it, canes
// and stems hardly any.
export const FLORA_FORM_SNOW = {
  shrub: 0.5, columnar: 0.55, paddle: 0.6, cholla: 0.35, barrel: 0.7, rosette: 0.3, yucca: 0.4, joshua: 0.45,
  ocotillo: 0.12, juniper: 0.7, broadtree: 0.8, feathery: 0.35, grass: 0.25, flowers: 0.2, snag: 0.25, thorn: 0.3,
  weeping: 0.4, organpipe: 0.5, hedgehog: 0.7, sotol: 0.3, ribs: 0.15, paloverde: 0.4,
};
// How far each form bends in the wind (gl/billboards.js uSway, a share of the card's height). Grass
// and reed move most, a willow's curtains next, a broad crown a little; a cactus, a rosette and a
// dead snag not at all, because they don't.
export const FLORA_FORM_SWAY = {
  shrub: 0.2, columnar: 0, paddle: 0, cholla: 0, barrel: 0, rosette: 0, yucca: 0.08, joshua: 0.04,
  ocotillo: 0.25, juniper: 0.14, broadtree: 0.26, feathery: 0.45, grass: 0.75, flowers: 0.5, snag: 0, thorn: 0.12,
  weeping: 0.5, organpipe: 0, hedgehog: 0, sotol: 0.12, ribs: 0, paloverde: 0.3,
};

// A blob, as an ellipse: the unit most crowns are made of.
const blob = (g, x, y, rx, ry, css) => { g.fillStyle = css; g.beginPath(); g.ellipse(x, y, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, 7); g.fill(); };
const line = (g, pts, w, css, cap = 'round') => {
  g.strokeStyle = css; g.lineWidth = Math.max(0.6, w); g.lineCap = cap; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.stroke();
};
// A BUNCH OF LEAVES: `m` small pointed dabs turned every way through an ellipse of half-sizes rx by ry, dark at the bottom
// and the right, lit at the top and the left, over a dark middle that fills it. Its edge is leaves, so there's no disc to
// see. `tone(k)` is the leaf's colour scaled by k and `rnd(i)` a die. Nothing of it reaches past rx or ry.
// Each tone is one path and one fill, so a crown is about sixty fills however many leaves it has.
export function leafBunch(g, x, y, rx, ry, m, tone, rnd, k0, core = 0.62) {
  const d = Math.max(0.8, (rx + ry) * 0.13), ix = Math.max(0.3, rx - d), iy = Math.max(0.3, ry - d);
  if (core > 0) { g.fillStyle = tone(0.56); g.beginPath(); g.ellipse(x, y + iy * 0.08, ix * core, iy * core, 0, 0, 7); g.fill(); }
  // how lit, how many, how far out they go, and how far up and left the lit ones sit
  for (const [k, n, r, off] of [[0.5, 0.34, 1, 0], [0.68, 0.26, 0.98, 0.02], [0.88, 0.2, 0.8, 0.16], [1.06, 0.13, 0.62, 0.3], [1.24, 0.07, 0.42, 0.44]]) {
    g.fillStyle = tone(k); g.beginPath();
    for (let i = 0, c = Math.max(2, Math.round(m * n)); i < c; i++, k0++) {
      const a = (i * 0.618034 + rnd(k0) * 0.3) * Math.PI * 2, q = Math.sqrt((i + 0.4 + rnd(k0 + 511) * 0.5) / c) * r;
      const px = x + (Math.cos(a) * q - off * 0.8) * ix, py = y + (Math.sin(a) * q - off) * iy;
      const t = rnd(k0 + 977) * 6.283, L = d * (0.7 + rnd(k0 + 1409) * 0.3), W = L * 0.5, ux = Math.cos(t), uy = Math.sin(t);
      g.moveTo(px + ux * L, py + uy * L); g.lineTo(px - uy * W, py + ux * W); g.lineTo(px - ux * L, py - uy * L); g.lineTo(px + uy * W, py - ux * W); g.closePath();
    }
    g.fill();
  }
}
// A crown: `n` bunches of leaves over an ellipse of half-width w and half-height h centred at (cx, cy), the lower in front of
// the higher, so each lit top stands against the dark foot of the one behind. `airy` is how much sky shows between them, 0 to 1.
// ⚠ IT STAYS INSIDE ITS ELLIPSE. It used to reach 1.15 times h and more past its middle, so a cottonwood stood a third taller than
// its species says and its card, which had an eighth to spare, cut its top off flat.
function crown(g, cx, cy, w, h, n, rgb, col, rnd, k0, airy = 0) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + rnd(k0 + i) * 0.8, r = Math.sqrt((i + 0.35) / n), s = (0.36 + rnd(k0 + 80 + i) * 0.14) * (1 - airy * 0.3);
    pts.push([cx + Math.cos(a) * w * (1 - s) * r, cy + Math.sin(a) * h * (1 - s) * r, s, 0.88 + rnd(k0 + 40 + i) * 0.24]);
  }
  pts.sort((p, q) => p[1] - q[1]);
  const m = Math.max(14, Math.min(90, w * 2)) * (1 - airy * 0.35);
  pts.forEach(([x, y, s, k], i) => leafBunch(g, x, y, w * s, h * s, m, (t) => col(rgb, t * k * (1.06 - 0.16 * (y - cy) / h)), rnd, k0 + 200 + i * 131, airy > 0.3 ? 0.42 : 0.66));
}
const FORMS = {
  // A rounded bush. Creosote, bursage, sagebrush, rabbitbrush, saltbush: the colour does the rest.
  shrub(g, x, by, S, p, col, rnd) {
    const h = FLORA_FORM_H.shrub * p.scale * S, w = h * 0.85;
    g.lineCap = 'round';
    line(g, [[x - w * 0.15, by], [x - w * 0.3, by - h * 0.45]], S * 0.05, col([70, 58, 44], 0.8));
    line(g, [[x + w * 0.1, by], [x + w * 0.28, by - h * 0.4]], S * 0.05, col([70, 58, 44], 0.8));
    crown(g, x, by - h * 0.52, w * 0.92, h * 0.48, 11 + Math.floor(rnd(1) * 4), p.rgb, col, rnd, 10, 0.2);
    if (p.accent && rnd(2) < 0.7) for (let i = 0; i < 7; i++) {
      const a = Math.PI * (1.05 + rnd(30 + i) * 0.9), r = 0.4 + rnd(40 + i) * 0.5;
      blob(g, x + Math.cos(a) * w * 0.7 * r, by - h * 0.5 + Math.sin(a) * h * 0.6 * r, S * 0.07, S * 0.06, col(p.accent, 1));
    }
  },
  // A juniper: a short twisted trunk under a lopsided dense crown, and often a dead silver limb.
  juniper(g, x, by, S, p, col, rnd) {
    const H = FLORA_FORM_H.juniper * p.scale * S, lean = (rnd(1) - 0.5) * H * 0.12, bark = p.accent || [100, 82, 62];
    line(g, [[x, by], [x + lean * 0.4, by - H * 0.18], [x + lean * 0.2, by - H * 0.32], [x + lean, by - H * 0.45]], S * 0.22, col(bark, 0.85));
    if (rnd(2) < 0.55) { const s = rnd(3) < 0.5 ? -1 : 1; line(g, [[x + lean * 0.3, by - H * 0.3], [x + s * H * 0.3, by - H * 0.62], [x + s * H * 0.36, by - H * 0.8]], S * 0.07, col([176, 168, 156], 1)); }
    // The crown, then its skirt: a juniper is leafy nearly to the ground, so no length of bare trunk shows.
    crown(g, x + lean * 0.6, by - H * 0.56, H * 0.47, H * 0.44, 14 + Math.floor(rnd(4) * 5), p.rgb, col, rnd, 20, 0);
    crown(g, x + lean * 0.2, by - H * 0.24, H * 0.44, H * 0.21, 7, p.rgb, (c, t) => col(c, t * 0.86), rnd, 60, 0);
  },
  // A broad tree: mesquite low and wide, cottonwood tall and round. The scale tells them apart.
  broadtree(g, x, by, S, p, col, rnd) {
    const H = FLORA_FORM_H.broadtree * p.scale * S, bark = p.accent || [86, 70, 54], low = p.scale < 1;
    // A tapered trunk with a flare at the root, then limbs that fork up into the crown, lit down
    // the left. A mesquite forks low into several stems; a cottonwood carries one trunk high.
    const tw = S * (low ? 0.22 : 0.4), th = H * (low ? 0.2 : 0.42);
    g.fillStyle = col(bark, 0.8); g.beginPath();
    g.moveTo(x - tw * 1.3, by); g.quadraticCurveTo(x - tw * 0.55, by - tw * 0.6, x - tw * 0.45, by - th);
    g.lineTo(x + tw * 0.45, by - th); g.quadraticCurveTo(x + tw * 0.55, by - tw * 0.6, x + tw * 1.3, by); g.closePath(); g.fill();
    line(g, [[x - tw * 0.25, by - tw * 0.2], [x - tw * 0.22, by - th]], tw * 0.25, col(bark, 1.15));
    const forks = low ? 3 : 3;
    for (let i = 0; i < forks; i++) {
      const a = (i - (forks - 1) / 2) * (low ? 0.6 : 0.45) + (rnd(10 + i) - 0.5) * 0.25;
      const ex = x + Math.sin(a) * H * (low ? 0.42 : 0.3), ey = by - H * (low ? 0.48 : 0.66);
      line(g, [[x, by - th], [(x + ex) / 2, (by - th + ey) / 2 - S * 0.1], [ex, ey]], tw * (low ? 0.7 : 0.45), col(bark, 0.85));
    }
    crown(g, x, by - H * 0.64, H * (low ? 0.66 : 0.52), H * 0.36, low ? 14 : 16, p.rgb, col, rnd, 30, low ? 0.4 : 0.1);
  },
  // A tamarisk: arching feathery stems with soft pink plumes.
  feathery(g, x, by, S, p, col, rnd) {
    const H = FLORA_FORM_H.feathery * p.scale * S, n = 7 + Math.floor(rnd(1) * 5);
    for (let i = 0; i < n; i++) {
      const a = (i / (n - 1) - 0.5) * 1.5, l = H * (0.65 + rnd(10 + i) * 0.4);
      const mx = x + Math.sin(a) * l * 0.55, my = by - Math.cos(a * 0.6) * l * 0.7, ex = x + Math.sin(a) * l * 0.95, ey = by - Math.cos(a) * l * 0.8;
      line(g, [[x, by], [mx, my], [ex, ey]], S * 0.05, col([110, 92, 76], 1));
      leafBunch(g, (mx + ex) / 2, (my + ey) / 2, S * 0.38, S * 0.6, 34, (k) => col(p.rgb, k), rnd, 200 + i * 131, 0.5);
      if (p.accent && rnd(20 + i) < 0.65) blob(g, ex, ey + S * 0.1, S * 0.2, S * 0.3, col(p.accent, 1));
    }
  },
  // A weeping willow, as gl/tree-kit.js grows it: a short stout trunk that forks low, limbs climbing into a broad dome, and
  // tresses of fine strands falling from the dome nearly to the ground, the back ones dark, the front ones in the light.
  weeping(g, x, by, S, p, col, rnd) {
    const H = FLORA_FORM_H.weeping * p.scale * S, R = H * 0.55, bark = p.accent || [112, 100, 82], lean = (rnd(1) - 0.5) * H * 0.05;
    const dome = (u) => H * (0.48 + 0.48 * Math.sqrt(Math.max(0, 1 - u * u))), small = H < 70;
    // Tresses scattered over the dome from the top down, so a lower one falls in front of the one above it. z0 to z1 is
    // how high up the dome they start, k their light.
    const tresses = (n, z0, z1, k, k0) => {
      for (let i = 0; i < n; i++) {
        const u = (((i * 0.618 + rnd(k0 + i) * 0.25) % 1) * 2 - 1) * 0.92, sx = x + lean + u * R, top = dome(u) * (z0 + (z1 - z0) * (i + rnd(k0 + 40 + i)) / n);
        const tone = k * (1 - u * 0.2) * (0.86 + rnd(k0 + 80 + i) * 0.28), hem = H * (rnd(k0 + 120 + i) < 0.2 ? 0.26 : 0.06 + rnd(k0 + 160 + i) * 0.09), m = small ? 5 : 15;
        for (let j = 0; j < m; j++) {
          const q = k0 + 200 + i * 37 + j * 5, v = (j + 0.5) / m * 2 - 1, go = (v + u * 0.4) * R * 0.17, y0 = top - v * v * H * 0.03 - rnd(q) * H * 0.045;
          const y1 = Math.min(y0 - H * 0.1, hem + rnd(q + 1) * H * 0.12 + (rnd(q + 2) < 0.22 ? (y0 - hem) * 0.4 : 0)), ex = sx + go + u * H * 0.015 + (rnd(q + 3) - 0.5) * H * 0.02;
          const c = tone * (0.8 + rnd(q + 4) * 0.4) * (1 - Math.abs(v) * 0.18);
          const at = (t) => [sx + go * (1 - 0.45 * Math.exp(-6 * t)) + (ex - sx - go) * t, by - (y0 + H * 0.025 * Math.sin(Math.min(1, t / 0.16) * Math.PI) - (y0 - y1) * Math.pow(t, 1.12))];
          const pts = []; for (const t of [0, 0.06, 0.14, 0.32, 0.6, 1]) pts.push(at(t));
          line(g, pts, H * (small ? 0.022 : 0.006), col(p.rgb, c * 0.85));
          if (small) continue;
          // the leaves: lances off either side of the strand, falling, paler and yellower toward its end
          for (let l = 0, L = Math.round((y0 - y1) / H * 34); l < L; l++) {
            const t = (l + 0.5) / L, a = at(t), sd = l & 1 ? 1 : -1, len = H * (0.022 + ((l * 7 + j * 3) % 5) * 0.002), kk = c * (0.88 + ((l * 5 + i) % 4) * 0.09) * (1 + 0.12 * (1 - t));
            line(g, [a, [a[0] + sd * len * 0.34, a[1] + len]], H * 0.0058, col([p.rgb[0] * (1 + 0.14 * t), p.rgb[1] * (1 + 0.05 * t), p.rgb[2] * (1 - 0.15 * t)], kk), 'butt');
          }
        }
      }
    };
    // the far side of the crown, in its own shade
    tresses(small ? 9 : 14, 0.97, 0.8, 0.4, 300);
    // the trunk, flared at the foot, and the limbs out of its fork
    const f = by - H * 0.2, w = H * 0.042;
    for (const [e, z, lw] of [[-0.62, 0.72, 0.03], [-0.26, 0.84, 0.034], [0.1, 0.88, 0.036], [0.42, 0.8, 0.032], [0.7, 0.68, 0.027]])
      line(g, [[x + lean, f + H * 0.02], [x + lean + e * R * 0.42, f - H * (z - 0.2) * 0.42], [x + lean + e * R * 0.72, by - H * z * 0.94]], H * lw, col(bark, e < 0.2 ? 0.74 : 0.56));
    g.fillStyle = col(bark, 0.72); g.beginPath(); g.moveTo(x - w * 1.7, by); g.quadraticCurveTo(x - w * 0.95, by - H * 0.05, x + lean - w, f);
    g.lineTo(x + lean + w, f); g.quadraticCurveTo(x + w * 0.95, by - H * 0.05, x + w * 1.7, by); g.closePath(); g.fill();
    if (!small) for (const [o, k] of [[-0.62, 1.12], [-0.2, 0.5], [0.12, 0.95], [0.5, 0.42], [0.8, 0.5]])
      line(g, [[x + o * w * 1.5, by - H * 0.004], [x + o * w * 0.95, by - H * 0.07], [x + lean + o * w * 0.9, f]], H * 0.007, col(bark, k));
    // the near side: over the top of the dome, then the tresses that fall in front, parted over the trunk
    tresses(small ? 8 : 15, 1, 0.86, 0.62, 1100);
    tresses(small ? 6 : 13, 0.86, 0.6, 0.84, 1900);
  },
  // Bunchgrass: three or four tufts of fine blades, pale at the tips.
  grass(g, x, by, S, p, col, rnd) {
    const tufts = 3 + Math.floor(rnd(1) * 2), h = FLORA_FORM_H.grass * p.scale * S;
    for (let t = 0; t < tufts; t++) {
      const tx = x + (t - (tufts - 1) / 2) * h * 0.6 + (rnd(5 + t) - 0.5) * h * 0.3, th = h * (0.7 + rnd(10 + t) * 0.5), n = 11;
      for (let i = 0; i < n; i++) {
        const a = (i / (n - 1) - 0.5) * 1.3 + (rnd(20 + t * 13 + i) - 0.5) * 0.2, l = th * (0.6 + rnd(40 + t * 13 + i) * 0.45);
        const ex = tx + Math.sin(a) * l, ey = by - Math.cos(a) * l;
        line(g, [[tx, by], [tx + Math.sin(a) * l * 0.5, by - Math.cos(a * 0.7) * l * 0.55], [ex, ey]], Math.max(0.6, S * 0.025), col(p.rgb, i % 3 === 0 ? 1.18 : 0.82), 'butt');
      }
    }
  },
  // A patch of wildflowers: low leaves and two colours of bloom over a couple of metres.
  flowers(g, x, by, S, p, col, rnd) {
    const w = FLORA_FORM_H.flowers * p.scale * S * 3.4, h = FLORA_FORM_H.flowers * p.scale * S;
    const b2 = [p.accent ? p.accent[2] : 150, 90, p.accent ? p.accent[0] : 200];
    for (let i = 0; i < 14; i++) blob(g, x + (rnd(10 + i) - 0.5) * w * 1.8, by - h * 0.25 - rnd(30 + i) * h * 0.3, S * 0.12, S * 0.08, col(p.rgb, rnd(50 + i) < 0.5 ? 0.75 : 1));
    for (let i = 0; i < 18; i++) {
      const fx = x + (rnd(70 + i) - 0.5) * w * 1.8, fy = by - h * (0.45 + rnd(90 + i) * 0.55);
      line(g, [[fx, by - h * 0.1], [fx, fy]], Math.max(0.5, S * 0.02), col(p.rgb, 0.7));
      blob(g, fx, fy, S * 0.07, S * 0.06, col(rnd(110 + i) < 0.6 ? (p.accent || [230, 170, 60]) : b2, 1.05));
    }
  },
  // A dead tree: a bare grey trunk and a few broken limbs.
  snag(g, x, by, S, p, col, rnd) {
    const H = FLORA_FORM_H.snag * p.scale * S, lean = (rnd(1) - 0.5) * H * 0.25;
    line(g, [[x, by], [x + lean * 0.5, by - H * 0.5], [x + lean, by - H]], S * 0.24, col(p.rgb, 0.8));
    line(g, [[x - S * 0.05, by], [x + lean * 0.5 - S * 0.05, by - H * 0.5]], S * 0.08, col(p.rgb, 1.3));
    const n = 2 + Math.floor(rnd(2) * 3);
    for (let i = 0; i < n; i++) {
      const t = 0.4 + rnd(10 + i) * 0.5, sx = x + lean * t, sy = by - H * t, d = i % 2 ? 1 : -1, l = H * (0.18 + rnd(20 + i) * 0.2);
      line(g, [[sx, sy], [sx + d * l * 0.7, sy - l * 0.5], [sx + d * l, sy - l * 0.95]], S * 0.09, col(p.rgb, 0.85));
    }
  },
  // Wildthorn: a head-high tangle of crooked dark stems, red-tipped where it is still growing.
  thorn(g, x, by, S, p, col, rnd) {
    const H = FLORA_FORM_H.thorn * p.scale * S, n = 22;
    // The dense heart of the tangle, as a few dark masses low down rather than one disc.
    for (let i = 0; i < 3; i++) blob(g, x + (rnd(70 + i) - 0.5) * H * 0.45, by - H * (0.12 + rnd(75 + i) * 0.14), H * 0.13, H * 0.1, col(p.rgb, 0.62));
    for (let i = 0; i < n; i++) {
      let px = x + (rnd(10 + i) - 0.5) * H * 0.55, py = by, a = (rnd(20 + i) - 0.5) * 0.9;
      const pts = [[px, py]], segs = 4 + Math.floor(rnd(30 + i) * 3), sl = H / segs * (0.75 + rnd(40 + i) * 0.4);
      for (let k = 0; k < segs; k++) {
        a += (rnd(50 + i * 7 + k) - 0.5) * 1.2; a = a < -0.95 ? -0.95 : a > 0.95 ? 0.95 : a;   // crooked, but it grows UP
        px += Math.sin(a) * sl; py -= Math.cos(a) * sl; pts.push([px, py]);
        if (k > 0 && rnd(80 + i * 5 + k) < 0.5) { const d = rnd(85 + i + k) < 0.5 ? -1 : 1; line(g, [[px, py], [px + d * sl * 0.35, py - sl * 0.12]], S * 0.03, col(p.rgb, 1)); }   // a thorn
      }
      line(g, pts, S * 0.07, col(p.rgb, i % 3 === 0 ? 1.25 : 0.9));
      if (p.accent && rnd(60 + i) < 0.5) blob(g, px, py, S * 0.08, S * 0.08, col(p.accent, 1));
    }
  },
};

// THE DESERT'S OWN are painted off the plant itself: the coarse level of the mesh the GPU draws near the eye (gl/cactus-kit.js
// paintDesert), so what you walk up to is what you saw. A species' `v` (windshield.js floraCard) picks which of the form's it is.
for (const form of DESERT_FORMS) FORMS[form] = (g, x, by, S, p, col) => paintDesert(g, x, by, S, p, col);

// Paint one plant. `p` is { form, rgb, accent, scale, seed }; returns false on a form with no
// drawer, so the caller can say so once rather than draw nothing in silence.
export function paintPlant(g, x, by, S, p, col) {
  const f = FORMS[p.form];
  if (!f) return false;
  const seed = p.seed >>> 0;
  const rnd = (i) => { let h = Math.imul(seed ^ Math.imul(i + 1, 0x9e3779b1), 0x85ebca6b) >>> 0; h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  f(g, x, by, S, p, col, rnd);
  return true;
}
export const FLORA_DRAWN_FORMS = Object.keys(FORMS);

// HOW FAR A PLANT REACHES as it's painted: { up, side }, metres from the foot of it, so its card is as big as its picture. It
// runs the plant's own painter on a context that keeps only the furthest point. The cards used to be sized by a table of
// widths and heights, and eight of the seventeen forms were cut off by theirs.
export function plantReach(p) {
  const S = 40;
  let m = [1, 0, 0, 1, 0, 0], lw = 1, up = 0, side = 0;
  const stack = [];
  const at = (x, y, r = 0) => { const px = m[0] * x + m[2] * y + m[4], py = m[1] * x + m[3] * y + m[5]; up = Math.max(up, r - py); side = Math.max(side, Math.abs(px) + r); };
  const mul = (a, b, c, d, e, f) => { m = [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]]; };
  const no = () => {}, w = () => lw / 2;
  const g = { set lineWidth(v) { lw = v; }, set fillStyle(v) {}, set strokeStyle(v) {}, set lineCap(v) {}, set lineJoin(v) {}, set globalAlpha(v) {},
    save() { stack.push(m); }, restore() { m = stack.pop() || m; }, translate(x, y) { mul(1, 0, 0, 1, x, y); }, scale(x, y) { mul(x, 0, 0, y, 0, 0); },
    rotate(a) { const c = Math.cos(a), s = Math.sin(a); mul(c, s, -s, c, 0, 0); }, beginPath: no, closePath: no, fill: no, stroke: no,
    moveTo(x, y) { at(x, y, w()); }, lineTo(x, y) { at(x, y, w()); }, quadraticCurveTo(a, b, x, y) { at((a + x) / 2, (b + y) / 2, w()); at(x, y, w()); },
    arc(x, y, r) { at(x, y, r); }, ellipse(x, y, rx, ry) { at(x - rx, y); at(x + rx, y); at(x, y - ry); }, fillRect(x, y, a, b) { at(x, y); at(x + a, y + b); } };
  paintPlant(g, 0, 0, S, p, () => '');
  return { up: up / S, side: side / S };
}
