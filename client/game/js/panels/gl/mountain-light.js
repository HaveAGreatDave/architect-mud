// THE LIGHT ON THE MOUNTAINS AND THE COUNTRY ROUND THEM (RENDER_TUNE.mountainLight).
//
// The solid landforms (coneAt in client/shared/wildlands.js) on one grid, worked into one texture that the mountains'
// own layer (gl/volcano.js) and the ground (gl/floor.js) both read, so a peak's shadow runs off its flank and out over
// the plain in one piece. A texel holds four things:
//   r  the sun's shade: below this height, in world z, the mountains stand between you and the sun
//   g  the fire's shade: the same for the light an eruption throws from over the crater
//   b  the ash column's shadow, laid on the plane z = 0 along the sun
//   a  how deep in a valley this is, 0 to 1: how much sky the ground there can't see
//
// ⚠ A HEIGHT AND NOT A YES OR NO, so one read answers for the plain, a flank and a pinnacle over the same spot.
//
// g and a never change, so they're worked out once. r and b follow the sun: a sweep across the grid, one row handing the
// next its shadow, which is a few reads a cell however long the shadow is. It's done again when the sun has moved
// enough to see, a slice a frame (stepMountainLight). No GL up here: the gate runs it in node.

import { texture2D } from './core/texture.js';

export const MT_STEP = 1.25;          // tiles a cell
const MARGIN = 90;                    // tiles of country kept round the mountains for their shadows to fall on
const NONE = -8;                      // no shade: under any ground there is
export const MIN_RISE = 0.15;         // the lowest sun a shadow is thrown by, height over run (gl/floor.js cliffL's)
const FIRE_UP = 10;                   // tiles over the summit the fire's light stands: the middle of a big fountain
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ss = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

// The grid. A generator, like the meshes it stands beside: coneAt is asked for every cell.
export function* buildMountainGrid(forms, coneAt, tier) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const boxes = forms.map((l) => l.box || (() => { const r = l.solidRadius || l.radius; return { x0: l.x - r, y0: l.y - r, x1: l.x + r, y1: l.y + r }; })());
  for (const b of boxes) { x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1); }
  x0 = Math.floor(x0 - MARGIN); y0 = Math.floor(y0 - MARGIN);
  const w = Math.ceil((x1 + MARGIN - x0) / MT_STEP) + 1, h = Math.ceil((y1 + MARGIN - y0) / MT_STEP) + 1, n = w * h;
  const H = new Float32Array(n), data = new Float32Array(n * 4);
  for (let j = 0; j < h; j++) {
    const y = y0 + j * MT_STEP;
    for (let i = 0; i < w; i++) {
      const x = x0 + i * MT_STEP;
      if (!boxes.some((b) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1)) continue;
      const c = coneAt(x, y);
      if (c) H[j * w + i] = c.bands * tier;
    }
    if (j % 2) yield;
  }
  // The valleys: how far a cell lies under the ground round it.
  const R = Math.round(7 / MT_STEP), blur = (a, along, across, sa, sb) => {
    const out = new Float32Array(n), d = 2 * R + 1;
    for (let q = 0; q < across; q++) {
      let s = 0;
      const at = (p) => a[q * sb + Math.max(0, Math.min(along - 1, p)) * sa];
      for (let p = -R; p <= R; p++) s += at(p);
      for (let p = 0; p < along; p++) { out[q * sb + p * sa] = s / d; s += at(p + R + 1) - at(p - R); }
    }
    return out;
  };
  const bx = blur(H, w, h, 1, w); yield;
  const by = blur(bx, h, w, w, 1); yield;
  const v = forms.find((l) => l.kind === 'volcano') || forms[0], fire = [v.x, v.y, (v.peakTiers || 1) * tier + FIRE_UP], crater = v.crater || 10;
  const g = { x0, y0, w, h, step: MT_STEP, H, data, fire, hMax: H.reduce((m, z) => Math.max(m, z), 0) };
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i, px = x0 + i * MT_STEP, py = y0 + j * MT_STEP, dx = px - fire[0], dy = py - fire[1], L = Math.hypot(dx, dy);
      data[k * 4 + 3] = H[k] > 0 ? clamp01((by[k] - H[k]) / 5) : 0;
      // Along the line from the fire, from past the crater to just short of here.
      let top = NONE;
      for (let r = crater; r < L - 2; r += 2) {
        const u = r / L, z = heightAt(g, fire[0] + dx * u, fire[1] + dy * u);
        if (z > 0) top = Math.max(top, fire[2] + (z - fire[2]) / u);
      }
      data[k * 4 + 1] = top;
    }
    if (j % 2) yield;
  }
  return g;
}
// The mountains' height off the grid, world z.
export function heightAt(g, x, y) {
  const fx = (x - g.x0) / g.step, fy = (y - g.y0) / g.step;
  if (fx < 0 || fy < 0 || fx >= g.w - 1 || fy >= g.h - 1) return 0;
  const i = fx | 0, j = fy | 0, u = fx - i, t = fy - j, k = j * g.w + i, H = g.H;
  return (H[k] * (1 - u) + H[k + 1] * u) * (1 - t) + (H[k + g.w] * (1 - u) + H[k + g.w + 1] * u) * t;
}

// The sun's shade and the column's, for a sun on the unit bearing (sx, sy) climbing `rise` a tile, into g.data.
// The row nearest the sun first: a cell is in the shade of the next one toward the sun, or of whatever shades that,
// less what the sun climbs between them.
export function* sweepSun(g, sx, sy, rise, plume) {
  const { w, h, H, step } = g, S = g.S ||= new Float32Array(w * h), wide = Math.abs(sx) >= Math.abs(sy);
  const nA = wide ? w : h, nB = wide ? h : w, sa = wide ? 1 : w, sb = wide ? w : 1, da = wide ? sx : sy, db = wide ? sy : sx;
  const dir = da >= 0 ? 1 : -1, lean = db / Math.abs(da), drop = rise * step / Math.abs(da);
  // Ground with no mountain on it throws nothing, or the plain would shade itself.
  const from = (k) => { const z = H[k]; return z > 0.05 && z > S[k] ? z : S[k]; };
  for (let c = 0; c < nA; c++) {
    const a = dir > 0 ? nA - 1 - c : c, src = a + dir;
    for (let b = 0; b < nB; b++) {
      const k = a * sa + b * sb, q = b + lean, b0 = Math.floor(q), f = q - b0;
      S[k] = c === 0 || b0 < 0 || b0 + 1 >= nB ? NONE
        : Math.max(NONE, from(src * sa + b0 * sb) * (1 - f) + from(src * sa + (b0 + 1) * sb) * f - drop);
    }
    if (c % 48 === 47) yield;
  }
  const P = new Float32Array(w * h);
  if (plume) yield* stampPlume(g, P, sx, sy, rise, plume);
  // Whole, in one go: a texture half on the old sun and half on the new would tear a shadow across.
  for (let k = 0; k < w * h; k++) { g.data[k * 4] = S[k]; g.data[k * 4 + 2] = P[k]; }
}
// The column (the puffs in gl/volcano.js VERT: where one is, and how wide, at a share `life` of the climb), each piece
// slid down the sun onto z = 0. plume: { x, y, ux, uy, z, tall, spread }. Its foot is left out, since the crater's own
// rim stands in it.
function* stampPlume(g, P, sx, sy, rise, p) {
  const N = 90;
  for (let i = 0; i < N; i++) {
    const life = 0.09 + 0.86 * i / (N - 1), hgt = life * p.tall, bend = hgt * hgt / Math.max(p.tall, 1) * 1.1, run = (p.z + hgt) / rise;
    const cx = p.x + p.ux * bend - sx * run, cy = p.y + p.uy * bend - sy * run;
    const R = 2.5 + Math.pow(life, 0.75) * p.spread * 1.9, thick = 0.30 * (1 - ss(0.5, 0.95, life));
    const i0 = Math.max(0, Math.ceil((cx - R - g.x0) / g.step)), i1 = Math.min(g.w - 1, Math.floor((cx + R - g.x0) / g.step));
    const j0 = Math.max(0, Math.ceil((cy - R - g.y0) / g.step)), j1 = Math.min(g.h - 1, Math.floor((cy + R - g.y0) / g.step));
    for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) {
      const ex = g.x0 + q * g.step - cx, ey = g.y0 + j * g.step - cy, d2 = (ex * ex + ey * ey) / (R * R);
      if (d2 < 1) { const k = j * g.w + q; P[k] = 1 - (1 - P[k]) * (1 - thick * (1 - d2)); }
    }
    if (i % 12 === 11) yield;
  }
}

// ── KEEPING IT UP WITH THE SUN ──
// `state` is the caller's, one a set of landforms. `ms` is what a frame may spend. Returns the grid once it can be read,
// with `tag` going up each time its texture has to be sent again, or null while it's still being built.
export function stepMountainLight(state, { forms, coneAt, tier, sun, plume, ms = 2, now = () => performance.now() }) {
  const t0 = now();
  const run = (job) => { let r; do r = job.next(); while (!r.done && now() - t0 < ms); return r; };
  if (!state.g) {
    state.job ||= buildMountainGrid(forms, coneAt, tier);
    const r = run(state.job);
    if (!r.done) return null;
    state.g = r.value; state.job = null; state.tag = 0; state.at = null;
  }
  if (!state.sweep && sun && (moved(state.at, sun) || state.at.tall !== plume?.tall || state.at.ux !== plume?.ux || state.at.uy !== plume?.uy)) {
    state.next = { dir: [sun.dir[0], sun.dir[1]], rise: sun.rise, tall: plume?.tall, ux: plume?.ux, uy: plume?.uy };
    state.sweep = sweepSun(state.g, sun.dir[0], sun.dir[1], sun.rise, plume);
  }
  if (state.sweep && run(state.sweep).done) { state.sweep = null; state.at = state.next; state.tag++; }
  return state.at || !sun ? { g: state.g, tag: state.tag, at: state.at } : null;
}
// Far enough that the end of a long shadow has shifted about a tile.
const moved = (a, s) => !a || a.dir[0] * s.dir[0] + a.dir[1] * s.dir[1] < 0.99997 || Math.abs(a.rise - s.rise) > 0.012 * a.rise;

// ── THE READ ──
// uMtRect is x0, y0 in world tiles and one over its size; uMtSun the bearing the sweep was made for, its rise, and how dark
// a shadow is; uMtFire where the fire is and how bright. mtIn is 0 outside the texture and eases in over its rim, so a shadow
// that runs off it ends in a blur. mtSun is how much of the sun gets to a point (world tiles), 0 to 1. mtFire is the light an
// eruption throws on a face there, before the face's own colour. The notes are out here because the ground's program is the
// biggest there is, and gl:shader-size counts them.
export const MOUNTAIN_LIGHT_GLSL = `
uniform highp sampler2D uMtTex;
uniform vec4 uMtRect;
uniform vec4 uMtSun;
uniform vec4 uMtFire;
float mtIn(vec2 uv) { vec2 e = min(uv, 1.0 - uv); return smoothstep(0.0, 0.05, min(e.x, e.y)); }
float mtSun(vec3 w) {
  if (uMtSun.w <= 0.0) return 1.0;
  vec2 uv = (w.xy - uMtRect.xy) * uMtRect.zw, uc = uv - uMtSun.xy * (max(w.z, 0.0) / uMtSun.z) * uMtRect.zw;
  float a = mtIn(uv), b = mtIn(uc), s = 0.0;
  if (a > 0.0) s = a * smoothstep(0.0, 0.8, textureLod(uMtTex, uv, 0.0).r - w.z);
  if (b > 0.0) s = max(s, b * textureLod(uMtTex, uc, 0.0).b);
  return 1.0 - uMtSun.w * s;
}
vec3 mtFire(vec3 w, vec3 n) {
  if (uMtFire.w <= 0.0) return vec3(0.0);
  vec2 uv = (w.xy - uMtRect.xy) * uMtRect.zw;
  float a = mtIn(uv);
  if (a <= 0.0) return vec3(0.0);
  vec3 d = uMtFire.xyz - w; float L = length(d);
  float hid = smoothstep(-1.0, 3.0, textureLod(uMtTex, uv, 0.0).g - w.z);
  return vec3(1.0, 0.36, 0.10) * uMtFire.w * a * (1.0 - 0.92 * hid) * max(0.0, dot(n, d / L) * 0.85 + 0.15) / (1.0 + L * L / 2400.0);
}
`;
export const MOUNTAIN_LIGHT_UNIFORMS = ['uMtTex', 'uMtRect', 'uMtSun', 'uMtFire'];

// One texture a context, sent again only when its tag has moved on.
const TEX = new WeakMap();
// Writes the read's uniforms, on or off, every draw: a uniform keeps its last value. `m` is mountainLight on the volcano's
// frame (windshield.js), or null.
export function bindMountainLight(gl, loc, unit, m) {
  const G = m && m.g;
  gl.uniform4f(loc.uMtSun, m && m.at ? m.at.dir[0] : 1, m && m.at ? m.at.dir[1] : 0, m && m.at ? m.at.rise : 1, G && m.at ? m.dark : 0);
  gl.uniform4f(loc.uMtFire, G ? G.fire[0] : 0, G ? G.fire[1] : 0, G ? G.fire[2] : 0, G ? m.fire : 0);
  gl.uniform1i(loc.uMtTex, unit);
  gl.activeTexture(gl.TEXTURE0 + unit);
  if (G) {
    let t = TEX.get(gl);
    if (!t || t.g !== G || t.tag !== m.tag) {
      // ⚠ These hold for an array too, and a flip left on by another upload would lay the shadows upside down.
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    if (!t || t.g !== G) {
      if (t) gl.deleteTexture(t.tex);
      TEX.set(gl, (t = { tex: texture2D(gl, { w: G.w, h: G.h, format: gl.RGBA16F, type: gl.FLOAT, data: G.data }), g: G, tag: m.tag }));
    }
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    if (t.tag !== m.tag) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, G.w, G.h, gl.RGBA, gl.FLOAT, G.data);
    t.tag = m.tag;
    gl.uniform4f(loc.uMtRect, G.x0 - G.step / 2, G.y0 - G.step / 2, 1 / (G.w * G.step), 1 / (G.h * G.step));
  } else gl.bindTexture(gl.TEXTURE_2D, null);
  gl.activeTexture(gl.TEXTURE0);
}
