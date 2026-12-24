// FACE MARKS: FRECKLES, MOLES AND MAKEUP, AS A SMALL PICTURE LAID OVER THE CLOSE-UP FACE.
//
// The face's paint is worked out in gl/figure-hd.js's fragment shader, which is as big as D3D will compile, so nothing
// more can be painted there. A portrait face (face-portrait.js) already lays a picture over the head through that
// shader: a front projection of PORTRAIT's box, mixed over the skin by its alpha. Face marks use the same few lines
// and the same texture unit, with a picture made here from a handful of numbers, and add no shader code at all.
// Somebody with a portrait keeps it; the two never show together.
//
// What a person has is on their look (gl/room-people.js lookOf, `marks`): how freckled they are, how many moles, a
// makeup by name and their skin's colour, which the picture is mixed from so its edges fade into the skin. The picture
// is 0.86 mm a texel, enough for a freckle and for anything soft; a line as fine as eyeliner is the shader's ink.
// Pure numbers into bytes: no canvas, so the street's worker and a gate can make one as the page can.
import { PORTRAIT } from './face-portrait.js';
import { FACE } from './actor-head.js';

export const MARKS = { w: 256, h: 384, kept: 32 };
// how freckled, by the names the MORPHEX sells (client/shared/morphex-catalog.js FACE.freckles): 0 to 1
export const FRECKLES = { none: 0, light: 0.35, some: 0.65, heavy: 1 };
// A makeup, by the names the MORPHEX sells (FACE.makeup): how much of the lips' colour is lipstick (the shader's own
// `makeup`, 0 to 1) and its colour if the makeup has one of its own; the eyeshadow's colour and strength; the blush's.
// sRGB 0..255. `none` is a bare face.
export const MAKEUP = {
  none: { lips: 0 },
  natural: { lips: 0.4, shadow: [150, 104, 88], shadowA: 0.28, blush: 0.22 },
  smoky: { lips: 0.6, shadow: [44, 38, 46], shadowA: 0.62, blush: 0.14 },
  bold: { lips: 1, lip: [178, 26, 42], shadow: [84, 62, 130], shadowA: 0.5, blush: 0.3 },
  glam: { lips: 1, lip: [158, 28, 74], shadow: [176, 132, 58], shadowA: 0.55, blush: 0.38 },
  goth: { lips: 1, lip: [34, 18, 28], shadow: [18, 16, 20], shadowA: 0.78, blush: 0 },
};
export const MAKEUP_NAMES = Object.keys(MAKEUP);
const BLUSH = [206, 92, 98];

const clamp01 = (v) => Math.max(0, Math.min(1, v));
// What somebody's marks are, or null with none: `freckles` 0 to 1, `moles` 0 to 3, `makeup` a MAKEUP name, `skin` their
// skin as sRGB 0..255, `seed` any number (which freckles and where the moles are; a handful of patterns, so people
// share pictures). `key` names the picture.
export function marksOf({ freckles = 0, moles = 0, makeup = '', skin = [200, 160, 130], seed = 0 } = {}) {
  const f = Math.round(clamp01(+freckles || 0) * 20) / 20, m = Math.max(0, Math.min(3, Math.round(+moles || 0)));
  const mk = MAKEUP[makeup] && (MAKEUP[makeup].shadowA || MAKEUP[makeup].blush) ? makeup : '';
  if (!f && !m && !mk) return null;
  const s = (Math.floor(+seed || 0) >>> 0) % 16, sk = skin.map((v) => Math.max(0, Math.min(255, Math.round(v / 8) * 8)));
  return { key: `${f}|${m}|${mk}|${s}|${sk.join(',')}`, freckles: f, moles: m, makeup: mk, seed: s, skin: sk };
}

// a small seeded generator (mulberry32), and a normal off it
function rng(seed) {
  let a = (seed * 2654435761 + 97) >>> 0;
  const u = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { u, n: () => Math.sqrt(-2 * Math.log(Math.max(1e-9, u()))) * Math.cos(6.2831853 * u()) };
}
// inside an eye's opening or on the mouth, where nothing's put
const onEye = (x, y) => Math.abs(Math.abs(x) - FACE.eyeX) < 0.021 && Math.abs(y - FACE.eyeY) < 0.0095;
const onMouth = (x, y) => Math.abs(x) < 0.03 && Math.abs(y - FACE.mouthY) < 0.0085;

// The picture: MARKS.w by MARKS.h RGBA bytes, straight alpha, sRGB. Row 0 is the box's bottom (y0), as GL wants a
// texture's first row, and column 0 its x0.
export function paintMarks(m) {
  const W = MARKS.w, H = MARKS.h, n = W * H, bx = (PORTRAIT.x1 - PORTRAIT.x0) / W, by = (PORTRAIT.y1 - PORTRAIT.y0) / H;
  // each layer's alpha, and one colour a layer
  const dots = new Float32Array(n), soft = new Float32Array(n), shade = new Float32Array(n);
  const skin = m.skin, dotC = [skin[0] * 0.6, skin[1] * 0.46, skin[2] * 0.38], moleC = [skin[0] * 0.3, skin[1] * 0.22, skin[2] * 0.2];
  const mole = new Float32Array(n);
  const splat = (buf, x, y, r, a) => {
    const cx = (x - PORTRAIT.x0) / bx, cy = (y - PORTRAIT.y0) / by, rx = r / bx, ry = r / by, k = Math.ceil(Math.max(rx, ry) * 2.2) + 1;
    for (let j = Math.max(0, Math.floor(cy - k)); j <= Math.min(H - 1, Math.ceil(cy + k)); j++) for (let i = Math.max(0, Math.floor(cx - k)); i <= Math.min(W - 1, Math.ceil(cx + k)); i++) {
      const dx = (i + 0.5 - cx) / rx, dy = (j + 0.5 - cy) / ry, v = a * Math.exp(-(dx * dx + dy * dy));
      if (v > 0.004) buf[j * W + i] = 1 - (1 - buf[j * W + i]) * (1 - v);
    }
  };
  if (m.freckles > 0) {
    // across the bridge of the nose and out over the cheeks, a few up on the forehead; thicker and darker the more there are
    const R = rng(m.seed * 31 + 7), count = Math.round(50 + 330 * m.freckles);
    for (let i = 0; i < count; i++) {
      const brow = R.u() < 0.12, x = R.n() * (brow ? 0.03 : 0.034), y = brow ? 1.69 + R.n() * 0.012 : 1.611 + R.n() * 0.015 - 0.25 * Math.abs(x) * (R.u() - 0.3);
      if (Math.abs(x) > 0.066 || y < 1.578 || y > 1.72 || onEye(x, y) || onMouth(x, y)) continue;
      splat(dots, x, y, 0.0006 + 0.0007 * R.u(), (0.28 + 0.4 * R.u()) * (0.55 + 0.45 * m.freckles));
    }
  }
  if (m.moles > 0) {
    // a mole or two, each on one side: a cheek, by the mouth, the jaw, over a brow
    const R = rng(m.seed * 53 + 19), SPOTS = [[0.038, 1.585], [0.026, 1.556], [0.05, 1.612], [0.03, 1.676], [0.046, 1.548], [0.018, 1.598]];
    for (let i = 0; i < m.moles; i++) {
      const sp = SPOTS[Math.floor(R.u() * SPOTS.length) % SPOTS.length], side = R.u() < 0.5 ? -1 : 1;
      splat(mole, side * (sp[0] + R.n() * 0.004), sp[1] + R.n() * 0.004, 0.0011 + 0.0005 * R.u(), 0.9);
    }
  }
  const K = MAKEUP[m.makeup] || null;
  if (K) for (let j = 0; j < H; j++) {
    const y = PORTRAIT.y0 + (j + 0.5) * by;
    for (let i = 0; i < W; i++) {
      const x = PORTRAIT.x0 + (i + 0.5) * bx, ax = Math.abs(x);
      // blush: on the cheekbone, rising a little toward the temple
      if (K.blush) { const u = (ax - 0.049) / 0.02, v = (y - (1.601 + 0.25 * (ax - 0.049))) / 0.013; soft[j * W + i] = K.blush * Math.exp(-(u * u + v * v)); }
      // eyeshadow: over the eye from the lash line to under the brow, clear of the opening and its lash line
      if (K.shadowA) {
        const u = (ax - (FACE.eyeX + 0.002)) / 0.02, lo = clamp01((y - (FACE.eyeY + 0.0068)) / 0.0022), hi = clamp01(((FACE.browY - 0.002) - y) / 0.004);
        shade[j * W + i] = K.shadowA * Math.exp(-u * u * u * u) * lo * hi;
      }
    }
  }
  const out = new Uint8Array(n * 4), sh = K?.shadow || skin;
  for (let p = 0; p < n; p++) {
    const a1 = dots[p], a2 = mole[p], a3 = soft[p], a4 = shade[p], sum = a1 + a2 + a3 + a4, o = p * 4;
    if (sum < 0.004) { out[o] = skin[0]; out[o + 1] = skin[1]; out[o + 2] = skin[2]; out[o + 3] = 0; continue; }
    for (let c = 0; c < 3; c++) out[o + c] = Math.round((dotC[c] * a1 + moleC[c] * a2 + BLUSH[c] * a3 + sh[c] * a4) / sum);
    out[o + 3] = Math.round(255 * (1 - (1 - a1) * (1 - a2) * (1 - a3) * (1 - a4)));
  }
  return out;
}
