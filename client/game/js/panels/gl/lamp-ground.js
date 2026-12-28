// THE NIGHT ON THE GROUND: ONE DARK, AND THE STREET LAMPS IN IT (RENDER_TUNE.lampGround; docs/reference/glass-notes.md
// "One night for the ground").
//
// Four shaders draw what you walk on: the floor (grass, soil), the blades standing on it, the road pass, and the street kit's
// lanes and walkways. Each had its own idea of the night. At midnight a lawn kept 15% of its day colour, a road 25% and a
// walkway 40% with a blue veil over it, and only the last two took any light from a lamp, off its halo's own faintness. So the
// grass was black beside a pavement that looked the same with a lamp over it or without.
//
// Now all four ask one question of one small texture over the map window: what share of its day colour does the ground keep
// here? It holds every lit lamp, laid once on the CPU, so a lamp behind you still lights the ground in front of you, and how
// built-up each place is: the city's dark is the walls' own dark, and open country away from it is nearly black.
//
//   r  the lamps' light on the ground, summed and square-rooted: 1 under one lamp head
//   g  how much of a city this is, 0 to 1
//
// ⚠ A LAMP GIVES BACK WHAT THE NIGHT TOOK, NEVER MORE. The walls' rule (gl/context.js, the lamp lift): it mixes toward the day
// colour, so a lawn under a lamp is green and tar is still black, where the old pool added the same grey to both.
//
// ⚠ BUILT FROM THE CELLS, NEVER FROM THE CAMERA, so it's remade only when the window moves or a lamp goes on or off.
import { texture2D } from './core/texture.js';
import { watchLoss } from './core/lost.js';

// `reach` is how far a lamp is laid, in tiles; `side` the most texels across; `gain` turns the lamps' light into a share and
// `top` is the most of the day colour they give back; `wide` how far out a head throws its light, in its own heights; `near` how far round a tile the city is counted, and `full` the share of
// it built up that makes a city.
export const LAMP_GROUND = { z: 0.33, reach: 2, side: 384, wide: 1.5, gain: 1.4, top: 0.85, near: 3, full: 0.2 };
export const LAMP_E_MAX = 2;

// The light a lamp `z` tiles up lands on the ground `d2` (tiles squared) from its foot: 1 right under a street lamp's head, and
// weaker by the inverse square under a higher one. ⚠ WIDER THAN A BARE BULB'S (the road's old poolLight, gl/ground.js): a
// street lamp's head throws its light out along the road, so half of it is left 7 m off where a bulb's is gone in 4.
export function lampE(d2, z = LAMP_GROUND.z) {
  const h = Math.max(0.14, z), r2 = 1 + d2 / (h * h * LAMP_GROUND.wide * LAMP_GROUND.wide);
  return Math.min(1, LAMP_GROUND.z * LAMP_GROUND.z / (h * h)) / (r2 * Math.sqrt(r2));
}

// One lamp's texels. A lamp stands in one of a few places in its tile, so there are only a few of these.
const KERNELS = new Map();
function kernel(fx, fy, z, per) {
  const key = Math.round(fx * 64) + ',' + Math.round(fy * 64) + ',' + Math.round(z * 100) + ',' + per;
  let k = KERNELS.get(key);
  if (k) return k;
  if (KERNELS.size > 200) KERNELS.clear();
  const r = Math.ceil(LAMP_GROUND.reach * per), w = 2 * r + 1, a = new Float32Array(w * w);
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
    const d2 = ((x - fx) ** 2 + (y - fy) ** 2) / (per * per), e = Math.min(1, Math.max(0, (Math.sqrt(d2) / LAMP_GROUND.reach - 0.6) / 0.4));
    a[(y + r) * w + x + r] = lampE(d2, z) * (1 - e * e * (3 - 2 * e));
  }
  KERNELS.set(key, k = { r, w, a });
  return k;
}

// How built-up it is round each tile: the share of the tiles near it that are built on, averaged twice so it has no edge.
function cityness(n, built) {
  let a = new Float32Array(n * n);
  for (let i = 0; i < a.length; i++) a[i] = built[i] ? 1 : 0;
  const q = LAMP_GROUND.near, sum = new Float32Array(n + 1);
  for (let pass = 0; pass < 4; pass++) {   // along the rows, then down them, twice
    const b = new Float32Array(n * n), dx = pass & 1 ? n : 1, dy = pass & 1 ? 1 : n;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + a[j * dy + i * dx];
      for (let i = 0; i < n; i++) b[j * dy + i * dx] = (sum[Math.min(n, i + q + 1)] - sum[Math.max(0, i - q)]) / (2 * q + 1);
    }
    a = b;
  }
  for (let i = 0; i < a.length; i++) { const t = Math.min(1, a[i] / LAMP_GROUND.full); a[i] = t * t * (3 - 2 * t); }
  return a;
}

/**
 * The map for a window `n` tiles across. `lamps` is three numbers a lit lamp: its head's place in the window's tiles (0 is the
 * middle of the middle tile) and its height. `built` is a byte a tile, 1 for a building or a street with lamps.
 * Hands back { id, n, side, per, data, city }: `data` two bytes a texel (r, g above), `city` the plain value a tile.
 */
let NEXT = Math.floor(Math.random() * 2 ** 40);   // the page and its street worker each count their own, and must never land on one number
export function lampGroundMap(n, lamps, built) {
  const per = Math.max(4, Math.min(12, Math.floor(LAMP_GROUND.side / n))), side = n * per, half = n / 2;
  const e = new Float32Array(side * side), data = new Uint8Array(side * side * 2);
  for (let i = 0; i + 2 < lamps.length; i += 3) {
    const x = (lamps[i] + half) * per - 0.5, y = (lamps[i + 1] + half) * per - 0.5, cx = Math.round(x), cy = Math.round(y);
    const k = kernel(x - cx, y - cy, lamps[i + 2], per);
    const x0 = Math.max(0, cx - k.r), x1 = Math.min(side - 1, cx + k.r), y0 = Math.max(0, cy - k.r), y1 = Math.min(side - 1, cy + k.r);
    for (let ty = y0; ty <= y1; ty++) {
      const o = ty * side, s = (ty - cy + k.r) * k.w - cx + k.r;
      for (let tx = x0; tx <= x1; tx++) e[o + tx] += k.a[s + tx];
    }
  }
  const city = cityness(n, built);
  for (let ty = 0; ty < side; ty++) {
    const v = Math.max(0, Math.min(n - 1, (ty + 0.5) / per - 0.5)), j = Math.min(n - 2, Math.floor(v)), fv = v - j;
    for (let tx = 0; tx < side; tx++) {
      const o = ty * side + tx, u = Math.max(0, Math.min(n - 1, (tx + 0.5) / per - 0.5)), i = Math.min(n - 2, Math.floor(u)), fu = u - i, q = j * n + i;
      const c = (city[q] * (1 - fu) + city[q + 1] * fu) * (1 - fv) + (city[q + n] * (1 - fu) + city[q + n + 1] * fu) * fv;
      data[o * 2] = e[o] > 0 ? Math.min(255, Math.round(Math.sqrt(e[o] / LAMP_E_MAX) * 255)) : 0;
      data[o * 2 + 1] = Math.round(c * 255);
    }
  }
  return { id: NEXT++, n, side, per, data, city };
}

/** What a draw is handed: the map, how strong the lamps are, the dark of the city and of open country (1 is day), and how much
 *  a moon shadow takes ('moon', FLOOR_STATE.sunGround), which the street kit lays for itself. */
export const lampGroundOn = (map, gain, city, wild, at = 0) => ({ map, gain, city, wild, here: wild + (city - wild) * at, moon: 0 });

/** The shader's answer in JS, for a caller with one point to ask about and for the gate. `e` is the lamps' light there. */
export const lampShare = (L, e, city) => {
  const amb = L.wild + (L.city - L.wild) * city;
  return amb + (1 - amb) * (1 - Math.exp(-e * L.gain)) * LAMP_GROUND.top;
};

// Declares nothing: each shader that takes this declares 'uLampG', 'uLampK' and 'uLampD' itself, since the shader checks can't
// see into an imported chunk. uLampK: the gain, half the window, one over its width, and 1 when it's on. uLampD: the city's
// dark, the country's, the most a lamp gives back, and what a moon shadow takes.
// A shader asks for the functions it calls and no more (lampGlsl), since a big program compiles slower for every line.
export const LAMP_GLSL = {
  e: `
float lampE(vec3 P, vec2 at) {
  vec2 rel = at - P.xy;
  float h = max(0.14, P.z), r2 = 1.0 + dot(rel, rel) / (h * h * ${(LAMP_GROUND.wide * LAMP_GROUND.wide).toFixed(4)});
  return min(1.0, ${(LAMP_GROUND.z * LAMP_GROUND.z).toFixed(5)} / (h * h)) / (r2 * sqrt(r2));
}`,
  ground: `
// The share of its day colour the ground at 'wp' (the window's tiles) keeps. 'less' is light something stands in the way of,
// and 'k' how much of the lamps' reaches this high.
float lampGround(vec2 wp, float less, float k) {
  vec2 t = textureLod(uLampG, (wp + uLampK.y) * uLampK.z, 0.0).rg;
  float amb = mix(uLampD.y, uLampD.x, t.g);
  return amb + (1.0 - amb) * (1.0 - exp(-max(0.0, t.r * t.r * ${LAMP_E_MAX.toFixed(1)} - less) * uLampK.x)) * uLampD.z * k;
}`,
  moon: `
// How much of the light at 'wp' isn't the lamps': the most a moon shadow can take there, so a lamp fills one in.
float lampMoon(vec2 wp, float share) {
  return mix(uLampD.y, uLampD.x, textureLod(uLampG, (wp + uLampK.y) * uLampK.z, 0.0).g) / max(share, 0.02);
}`,
  grey: `
// The dark loses its colour with its light, as the walls do (gl/context.js).
vec3 lampGrey(vec3 c, float share) { return mix(c, vec3(dot(c, vec3(0.299, 0.587, 0.114))), clamp((1.0 - share) * 1.1, 0.0, 0.85)); }`,
};
export const lampGlsl = (...parts) => parts.map((p) => LAMP_GLSL[p]).join('');

// ── THE TEXTURE ───────────────────────────────────────────────────────────────
// One a context, whoever asks first in a frame sends it, and only when the map is another map.
const TEX = new WeakMap();
function lampTexture(ctx, map) {
  const gl = ctx.__raw || ctx;
  // ⚠ THE BUILD WORKER'S GL IS PAPER (gl/stream-tape.js makePackGL): it answers `__raw` with a function that does nothing, so
  // `gl` is that. Without this the first texture call threw, and every night frame the worker built was lost. The drawing
  // half makes the texture on the real context. `scripts/shapes/duskbuild.mjs` has a GL that answers the same way.
  if (typeof gl.createTexture !== 'function') return null;
  let h = TEX.get(gl);
  if (!h) {
    TEX.set(gl, h = { t: null, id: 0 });
    if (gl.canvas) { const w = watchLoss(gl.canvas, { name: 'lamp-ground', onLost: () => { TEX.delete(gl); w.dispose(); } }); }
  }
  if (map && h.id !== map.id) {
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (!h.t) h.t = texture2D(gl, { w: map.side, h: map.side, format: gl.RG8, base: gl.RG, data: map.data });
    else { gl.bindTexture(gl.TEXTURE_2D, h.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, map.side, map.side, 0, gl.RG, gl.UNSIGNED_BYTE, map.data); }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    h.id = map.id;
  }
  return h.t;
}

export const LAMP_GROUND_UNIFORMS = ['uLampG', 'uLampK', 'uLampD'];
/** Bind it for this program, on or off: a uniform keeps its last value. `loc` holds the three by name. */
export function bindLampGround(gl, loc, unit, L) {
  if (!loc.uLampK) return;
  gl.activeTexture(gl.TEXTURE0 + unit);
  const t = L && L.map ? lampTexture(gl, L.map) : null;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.uniform1i(loc.uLampG, unit);
  gl.uniform4f(loc.uLampK, t ? L.gain : 0, t ? L.map.n / 2 : 0, t ? 1 / L.map.n : 1, t ? 1 : 0);
  gl.uniform4f(loc.uLampD, t ? L.city : 1, t ? L.wild : 1, LAMP_GROUND.top, t ? Math.min(0.95, Math.max(0, L.moon || 0)) : 0);
  gl.activeTexture(gl.TEXTURE0);
}
