// ── THE NIGHT SKY OVER A LIT CITY (RENDER_TUNE.nightSky) ─────────────────────────────────────
//
// One model of what the sky does after dark, read by the GPU sky (gl/sky.js), the reflection cube
// (gl/envcube.js, through SKY_DIR_GLSL), the cloud volume's base (gl/cloudvol.js) and, through the
// JS twin below, the colour the fog, the far ground and the far sea fade into (windshield.js). It
// replaces a night where the sky was one grey wash in every direction and the ground was dimmed on
// its own, which met at the horizon as a hard grey-over-black line.
//
// What it says, from measurements (docs/reference/bibliography.md, "The night sky"):
//
//   · An overcast over a lit city is BRIGHT. Clouds reflect the city's light back down: Berlin's
//     overcast zenith is 10 to 25 times its clear one (Kyba 2011, Jechow 2022), as bright as an
//     unlit street. The same deck over dark country is darker than a clear sky (Jechow 2018).
//     So the deck is lit by the city UNDER THE PART OF IT YOU ARE LOOKING AT: a ray meets the
//     cloud base at height H a horizontal distance H·|xy|/z away, and that patch is as bright as
//     the lit ground beneath it, spread by the base's own height. Overhead in town it glows; 10°
//     up it is sixty tiles off, past a city this size, and dark.
//   · Under cloud the glow is warm (2100 to 3200 K in mixed-lamp Berlin, Jechow 2022) and at these
//     levels the eye is mesopic and sees little colour (Jensen 2000), so it is a warm grey, never
//     orange or pink.
//   · Toward the horizon the air between you and the deck adds its own light (Koschmieder:
//     L = L0·e^(-βd) + Lair·(1 - e^(-βd))), and at the horizon the sky IS that airlight. The air is
//     lit by the ground under it too, so it is bright inside the city and dark over the country.
//     The fog band, the far ground and the far sea take exactly this colour (horizonAt), so the
//     ground meets the sky at the same value it does in the shader.
//   · On a clear night the city's light scatters off haze up to about a kilometre (the dome): a
//     few times the natural zenith overhead, brightest low on the horizon toward the city.
//
// ⚠ THE GLSL AND THE JS ARE ONE FUNCTION WRITTEN TWICE. Change one, change the other: the shader
// draws the sky and the JS gives the fog its colour, and a difference between them is the line at
// the horizon coming back. scripts/gl/night-sky-smoke.mjs checks the JS's shape.
// ⚠ COLOURS ARE sRGB CODES (0-255) HERE AND LINEAR LIGHT INSIDE. Every mix of two lights happens
// in linear; the result goes back to sRGB because the sky pass writes display values.

import { TILE_M } from '../../../../shared/world-scale.js';

// ── THE ANCHORS, IN sRGB CODES ──────────────────────────────────────────────────────────────────
// Ordered as the measurements order them (overcast city deck > clear city zenith > overcast country
// deck ≈ clear natural sky > dark ground) and scaled to the game's dim night: Coldwater's night is
// "really dim, neon sticks out, pitch black away from the city" (2026-12-22), so these sit lower
// than a linear exposure of the measured values would put them.
export const NIGHT_SKY = {
  // An overcast deck over a fully lit district: a warm grey (a 2800 K lamp mix, desaturated).
  deckCity: [54, 50, 45],
  // The same deck over dark country, no moon. Darker than a clear natural sky (Jechow 2018).
  deckNat: [5, 5, 6],
  // A full moon high behind an overcast, with no city under it (Kyba 2015: up to about 43 mcd/m²).
  deckMoon: [16, 16, 18],
  // The air low on the horizon seen through a lit district: what the deck tends to at grazing.
  airCityOvc: [40, 37, 33],
  // The same air under a clear sky: the city's dome, fainter (no cloud to send the light back).
  airCityClear: [30, 28, 27],
  // How much lit ground saturates the glow: lit-tile density (0..1) at which it is 1 - 1/e. Fitted to
  // Coldwater itself: at 01:00 on Marrow Street the window round you is about 12% lit (cityGlowPts sums 233
  // over 45 x 45 tiles), and the middle of town is where the deck should reach `deckCity`.
  F0: 0.12,
  // The haze layer a clear night's dome scatters in, tiles (~1 km, the aerosol scale height).
  domeH: 56,
  // The air's own light comes from the lamps near it, not from far off: its kernel height, tiles.
  airH: 5,
};

// Visibility by weather, km, as the meteorological optical range: clear-air from 25 km down,
// rain and snow from Gultepe 2010's median fits at moderate rates, fog under 1 km (WMO).
// β = 3.912 / V; a tile is world-scale.js's TILE_M (17.9 m).
const VIS_KM = { clear: 25, cloudy: 20, overcast: 12, rain: 4, storm: 2, snow: 1.5, sleet: 2, fog: 0.4, ash: 2, dust: 3, ion_storm: 6 };
const TILE_KM = TILE_M / 1000;
export function hazeBeta(wx) { return 3.912 / ((VIS_KM[wx] ?? 15) / TILE_KM); }

// ── THE LIGHT SOURCES ────────────────────────────────────────────────────────────────────────────
// The lit tiles (windshield.js cityGlowPts: { x, y, w }, relative to the eye's tile) gathered into
// at most MAX_SRC blobs on a CELL-tile grid: weight, centroid and spread. A blob of spread σ seen
// through a kernel of height H is that kernel at height sqrt(H² + σ²), so the sum stays smooth.
export const MAX_SRC = 24;
const CELL = 5;
export function glowSources(pts, ox = 0, oy = 0) {
  const out = new Float32Array(MAX_SRC * 4);
  if (!pts || !pts.length) return { src: out, n: 0, total: 0 };
  const acc = new Map();
  for (const p of pts) {
    const k = Math.floor(p.x / CELL) + ',' + Math.floor(p.y / CELL);
    let a = acc.get(k);
    if (!a) acc.set(k, a = [0, 0, 0, 0]);
    a[0] += p.w; a[1] += p.w * p.x; a[2] += p.w * p.y; a[3] += p.w * (p.x * p.x + p.y * p.y);
  }
  const blobs = [];
  let total = 0;
  for (const a of acc.values()) {
    if (a[0] <= 0) continue;
    const cx = a[1] / a[0], cy = a[2] / a[0];
    // per-axis variance, plus a tile's own (1/12): a single lit tile is not a point
    const s2 = Math.max(0, (a[3] / a[0] - cx * cx - cy * cy) / 2) + 1 / 12;
    blobs.push([cx - ox, cy - oy, a[0], s2]);
    total += a[0];
  }
  blobs.sort((a, b) => b[2] - a[2]);
  const n = Math.min(MAX_SRC, blobs.length);
  // ⚠ A BLOB PAST THE CAP IS FOLDED INTO ITS NEAREST KEPT ONE, NEVER DROPPED. A window of 44 tiles is 81
  // cells, and keeping the strongest 24 alone lost two thirds of a city's light: the deck over the middle
  // of town read a third as bright as the town under it. Folding keeps the weight and widens the spread.
  const kept = blobs.slice(0, n).map((b) => [b[2], b[2] * b[0], b[2] * b[1], b[2] * (2 * b[3] + b[0] * b[0] + b[1] * b[1])]);
  for (let i = n; i < blobs.length; i++) {
    const b = blobs[i];
    let best = 0, bd = Infinity;
    for (let j = 0; j < n; j++) { const d = (blobs[j][0] - b[0]) ** 2 + (blobs[j][1] - b[1]) ** 2; if (d < bd) { bd = d; best = j; } }
    const k = kept[best];
    k[0] += b[2]; k[1] += b[2] * b[0]; k[2] += b[2] * b[1]; k[3] += b[2] * (2 * b[3] + b[0] * b[0] + b[1] * b[1]);
  }
  for (let i = 0; i < n; i++) {
    const [w, sx, sy, sr] = kept[i], cx = sx / w, cy = sy / w;
    out.set([cx, cy, w, Math.max(1 / 12, (sr / w - cx * cx - cy * cy) / 2)], i * 4);
  }
  return { src: out, n, total };
}

// ── THE MODEL, IN JS ─────────────────────────────────────────────────────────────────────────────
const lin1 = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const srgb1 = (l) => { l = Math.max(0, l); return 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055); };
export const toLin = (c) => [lin1(c[0]), lin1(c[1]), lin1(c[2])];
export const toSrgb = (l) => [srgb1(l[0]), srgb1(l[1]), srgb1(l[2])];

// Lit-ground density under a point, seen from a height H: the sum of each blob through the kernel
// H²/(π(s²+H²)²), which is the irradiance a Lambertian sky-facing emitter puts on a plane H above it
// and integrates to 1 over the plane. So a city wider than H gives back its own lit fraction.
export function litFrac(src, n, x, y, H) {
  let f = 0;
  for (let i = 0; i < n; i++) {
    const j = i * 4, dx = x - src[j], dy = y - src[j + 1];
    const h2 = H * H + src[j + 3], q = dx * dx + dy * dy + h2;
    f += src[j + 2] * h2 / (Math.PI * q * q);
  }
  return f;
}
// ── WHAT LIGHTS A CLOUD THAT ISN'T OVER A TOWN ──────────────────────────────────────────────────
// ⚠ A CLOUD IS NEVER A BLACK SHAPE. The city's light above is all a cloud had after dark, so one out over dark
// country, or in front of a dusk sky or the aurora, was darker than everything behind it (2026-12-24). It's also lit
// by the sky over it: the dome, the stars and airglow, the moon, and the aurora. The near deck (gl/cloudvol.js), the
// card deck (windshield.js) and the far bank (gl/cloudbank.js) all take this one colour, so they can't disagree.
// Linear display light, 0 by day. `s`: { top, hor (0-255), night, moon 0..1, aurora 0..1 }.
export const CLOUD_NIGHT = { dome: 1.1, floor: [0.0055, 0.0060, 0.0085], moon: [0.0120, 0.0135, 0.0170], aurora: [0.0040, 0.0170, 0.0100] };
export function cloudSkyLight(s) {
  const t = Math.max(0, Math.min(1, ((s.night || 0) - 0.35) / 0.55)), nk = t * t * (3 - 2 * t), N = CLOUD_NIGHT;
  const top = toLin(s.top), hor = toLin(s.hor), dome = hor.map((v, i) => v + (top[i] - v) * 0.35);
  const l = 0.2126 * dome[0] + 0.7152 * dome[1] + 0.0722 * dome[2];
  return dome.map((v, i) => nk * ((v + (l - v) * 0.35) * N.dome + N.floor[i] + N.moon[i] * (s.moon || 0) + N.aurora[i] * (s.aurora || 0)));
}

const glowK = (F, F0) => 1 - Math.exp(-F / F0);

// The segments the air is summed over, as distance along the ray in tiles. Short near the eye,
// where the city is, and long past it.
export const SEG = [0, 3, 8, 16, 30, 55, 100, 180, 320];

// The uniform block both the shader and the JS read, built once a frame (windshield.js).
//   ovc        how much of the sky is deck, 0..1
//   deckH      the cloud base, tiles
//   beta       the air's extinction, per tile
//   moon       how much a moon behind the deck lights it, 0..1
//   natHor     the natural sky's horizon colour (sRGB), the air's colour with no city under it
export function nightParams({ src, n, ovc, deckH, beta, moon = 0, natHor }) {
  const N = NIGHT_SKY;
  const deckNat = toLin(N.deckNat).map((v, i) => v + (lin1(N.deckMoon[i]) - v) * moon);
  const airNat = toLin(natHor).map((v, i) => v + (deckNat[i] - v) * ovc);
  const airCity = toLin(N.airCityClear).map((v, i) => v + (lin1(N.airCityOvc[i]) - v) * ovc);
  return { src, n, ovc, deckH: Math.max(0.5, deckH), beta, deckNat, deckCity: toLin(N.deckCity), airNat, airCity };
}

// The colour of the sky along a direction (x east, y south, z up; any length), as linear light,
// over a natural sky `natLin` (the hour's gradient there, linear). z <= 0 gives the horizon.
export function skyAtLin(P, dir, natLin) {
  const N = NIGHT_SKY;
  const hl = Math.hypot(dir[0], dir[1]), len = Math.hypot(hl, dir[2]) || 1;
  const ux = hl > 1e-6 ? dir[0] / hl : 0, uy = hl > 1e-6 ? dir[1] / hl : 0;
  const ch = hl / len, sz = dir[2] / len;
  // where the path ends: the deck's base under cloud, the top of the haze in clear air
  const top = P.ovc > 0.5 ? P.deckH : N.domeH;
  const end = sz > 1e-4 ? top / sz : 1e9;
  let T = 1;
  const add = [0, 0, 0];
  for (let k = 0; k < SEG.length; k++) {
    const a = SEG[k];
    if (a >= end) break;
    const b = Math.min(k + 1 < SEG.length ? SEG[k + 1] : 1e9, end);
    const m = k + 1 < SEG.length ? (a + Math.min(b, SEG[k + 1])) / 2 : a * 1.5;
    const Tb = Math.exp(-P.beta * b), w = T - Tb;
    const g = glowK(litFrac(P.src, P.n, ux * m * ch, uy * m * ch, N.airH + m * Math.max(sz, 0) * 0.5), N.F0);
    for (let c = 0; c < 3; c++) add[c] += w * (P.airNat[c] + (P.airCity[c] - P.airNat[c]) * g);
    T = Tb;
  }
  if (end < 1e8 && T > 1e-4) {
    // the deck where the ray meets it, and the natural sky through a clear one
    const dx = ux * end * ch, dy = uy * end * ch;
    const g = glowK(litFrac(P.src, P.n, dx, dy, P.deckH), N.F0);
    for (let c = 0; c < 3; c++) {
      const deck = P.deckNat[c] + (P.deckCity[c] - P.deckNat[c]) * g;
      add[c] += T * (natLin[c] + (deck - natLin[c]) * P.ovc);
    }
  }
  return add;
}

// What the horizon looks like along a compass heading (degrees, 0 north, 90 east), sRGB codes:
// the colour distance fades into, for the fog and the far ground.
export function horizonAt(P, headingDeg) {
  const a = headingDeg * Math.PI / 180;
  return toSrgb(skyAtLin(P, [Math.sin(a), -Math.cos(a), 0], [0, 0, 0]));
}
// The zenith, sRGB codes, over a natural zenith `natTop` (sRGB).
export function zenithAt(P, natTop) {
  return toSrgb(skyAtLin(P, [0, 0, 1], toLin(natTop)));
}

// ── THE MODEL, IN GLSL ───────────────────────────────────────────────────────────────────────────
// ⚠ Every uniform here defaults to 0 in a program that never sets it, and uNightK 0 is "off": the
// reflection cube and any other includer that has not been wired draws the sky it always drew.
// The size of the sky pass's table of the night (see nsSkyLut).
export const NIGHT_LUT_W = 96, NIGHT_LUT_H = 48;
// What fills it: a texel's direction, from its centre, through nsSkyParts.
export const NIGHT_LUT_FRAG = () => `#version 300 es
precision highp float;
${NIGHT_SKY_GLSL}
out vec4 outColor;
void main() {
  float az = gl_FragCoord.x / ${NIGHT_LUT_W}.0 * 6.2831853 - 3.1415927;
  float r = (gl_FragCoord.y - 0.5) / ${NIGHT_LUT_H - 1}.0, sz = r * r, ch = sqrt(max(0.0, 1.0 - sz * sz));
  vec3 add; float tn;
  nsSkyParts(vec3(cos(az) * ch, sin(az) * ch, sz), add, tn);
  outColor = vec4(nsSrgb(add), tn);
}`;

export const NIGHT_SKY_GLSL = `
#define NS_MAX ${MAX_SRC}
uniform float uNightK;          // how much of this the frame takes, 0 off
uniform vec4  uNSrc[NS_MAX];    // the city's light: x, y (tiles from the eye, x east, y south), weight, spread²
uniform int   uNSrcN;
uniform float uNOvc;            // how much of the sky is deck
uniform float uNDeckH;          // the cloud base, tiles
uniform float uNBeta;           // the air's extinction, per tile
uniform vec3  uNDeckNat;        // linear
uniform vec3  uNDeckCity;
uniform vec3  uNAirNat;
uniform vec3  uNAirCity;
float nsLitFrac(vec2 p, float H) {
  float f = 0.0;
  for (int i = 0; i < NS_MAX; i++) {
    if (i >= uNSrcN) break;
    vec4 s = uNSrc[i];
    vec2 d = p - s.xy;
    float h2 = H * H + s.w, q = dot(d, d) + h2;
    f += s.z * h2 / (3.14159265 * q * q);
  }
  return f;
}
float nsGlow(float F) { return 1.0 - exp(-F / ${NIGHT_SKY.F0.toFixed(4)}); }
vec3 nsLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 nsSrgb(vec3 l) { l = max(l, 0.0); return mix(l * 12.92, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), l)); }
// The deck's own colour over a point, linear: the cloud volume's base reads this.
vec3 nsDeckAt(vec2 p) { return mix(uNDeckNat, uNDeckCity, nsGlow(nsLitFrac(p, uNDeckH))); }
// The night sky along dir, over the natural sky 'nat' (display values), returned as display values.
// The sky in two parts, so a table can hold it: 'add' is everything but the natural sky, 'tn' how much
// of the natural sky comes through (linear). nsSky puts them together.
void nsSkyParts(vec3 dir, out vec3 add, out float tn) {
  float hl = length(dir.xy), len = max(length(dir), 1e-6);
  vec2 u = hl > 1e-6 ? dir.xy / hl : vec2(0.0);
  float ch = hl / len, sz = dir.z / len;
  float top = uNOvc > 0.5 ? uNDeckH : ${NIGHT_SKY.domeH.toFixed(1)};
  float end = sz > 1e-4 ? top / sz : 1e9;
  float SEG[${SEG.length}] = float[](${SEG.map((s) => s.toFixed(1)).join(', ')});
  float T = 1.0;
  add = vec3(0.0); tn = 0.0;
  for (int k = 0; k < ${SEG.length}; k++) {
    float a = SEG[k];
    if (a >= end) break;
    // (clamped: an index past the array is undefined even on the branch not taken)
    float nb = k + 1 < ${SEG.length} ? SEG[min(k + 1, ${SEG.length - 1})] : 1e9;
    float b = min(nb, end);
    float m = k + 1 < ${SEG.length} ? (a + min(b, nb)) * 0.5 : a * 1.5;
    float Tb = exp(-uNBeta * b);
    float g = nsGlow(nsLitFrac(u * (m * ch), ${NIGHT_SKY.airH.toFixed(1)} + m * max(sz, 0.0) * 0.5));
    add += (T - Tb) * mix(uNAirNat, uNAirCity, g);
    T = Tb;
  }
  if (end < 1e8 && T > 1e-4) {
    add += T * uNOvc * nsDeckAt(u * (end * ch));
    tn = T * (1.0 - uNOvc);
  }
}
vec3 nsSky(vec3 dir, vec3 nat) {
  vec3 add; float tn;
  nsSkyParts(dir, add, tn);
  return nsSrgb(add + tn * nsLin(clamp(nat, 0.0, 1.0)));
}
// ⚠ THE SKY PASS READS A TABLE, NOT THE SUM. The sum above is 24 sources at ten points along a ray,
// and per pixel at 1280 by 720 it took the sky pass from 0.07 ms to about 1 ms. The night is smooth
// across the sky, so gl/sky.js works it out once a frame into NIGHT_LUT_W by NIGHT_LUT_H texels
// (azimuth round, the root of the sine of elevation up, so the rows crowd the horizon) and the pass
// reads it here. Row 0 is exactly level and the last row straight up; rgb is 'add' in sRGB, alpha 'tn'.
#ifdef NS_LUT
uniform sampler2D uNLut;
vec3 nsSkyLut(vec3 dir, vec3 nat) {
  float sz = clamp(dir.z / max(length(dir), 1e-6), 0.0, 1.0);
  vec2 uv = vec2(atan(dir.y, dir.x) / 6.2831853 + 0.5, (sqrt(sz) * ${NIGHT_LUT_H - 1}.0 + 0.5) / ${NIGHT_LUT_H}.0);
  vec4 t = texture(uNLut, uv);
  return nsSrgb(nsLin(t.rgb) + t.a * nsLin(clamp(nat, 0.0, 1.0)));
}
#endif
`;

// Hand the block to a program: `loc` from nightLocs, `P` from nightParams (null leaves it off).
export function nightLocs(gl, prog) {
  const U = (n) => gl.getUniformLocation(prog, n);
  return { k: U('uNightK'), src: U('uNSrc'), n: U('uNSrcN'), ovc: U('uNOvc'), deckH: U('uNDeckH'), beta: U('uNBeta'),
    deckNat: U('uNDeckNat'), deckCity: U('uNDeckCity'), airNat: U('uNAirNat'), airCity: U('uNAirCity') };
}
// ⚠ A PROGRAM MAY HAVE NO uNightK: the sky's table (NIGHT_LUT_FRAG) never reads it, so the compiler
// drops it, and bailing out on a null location there left the whole table black.
export function setNightUniforms(gl, L, P, k) {
  if (!L) return;
  if (!P || !(k > 0)) { if (L.k) gl.uniform1f(L.k, 0); return; }
  if (L.k) gl.uniform1f(L.k, k);
  if (P.n > 0) gl.uniform4fv(L.src, P.src);
  gl.uniform1i(L.n, P.n);
  gl.uniform1f(L.ovc, P.ovc); gl.uniform1f(L.deckH, P.deckH); gl.uniform1f(L.beta, P.beta);
  gl.uniform3fv(L.deckNat, P.deckNat); gl.uniform3fv(L.deckCity, P.deckCity);
  gl.uniform3fv(L.airNat, P.airNat); gl.uniform3fv(L.airCity, P.airCity);
}
