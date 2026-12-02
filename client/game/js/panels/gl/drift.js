// WHAT THE WIND MOVES: tumbleweeds, dust sheets and dust devils (wildlands-relief.md, Life).
//
// All of it is a pure function of the world tile, the wall clock and the wind, the way the birds are:
// no server state, no egress, every client sees the same weed roll past the same post. How much there
// is comes from content: a halo's `drift` in content/map/wildlands.json, read through driftAt
// (client/shared/wildlands.js). The Reach is the full measure.
//
//   - A TUMBLEWEED lives on a lane in a 12-tile cell: it rolls downwind along the lane, bouncing and
//     spinning, and comes round again. On a still day it sits where it stopped.
//   - A DUST SHEET is a low, wide veil of grit dragged along the ground by the wind, one per 10-tile
//     cell at most, thicker the harder it blows.
//   - A DUST DEVIL is a twisting column on a warm, dry afternoon in a light-to-fresh wind, rare,
//     wandering slowly downwind.
//
// driftInstances() lays them out on the CPU (at most a couple of hundred, round the eye) and the GPU
// draws each as a camera-facing card, the tumbleweed's twigs and the dust's grain painted in the
// fragment shader. Every card stands on the ground's height (gl/ground-height.js).
import { viewProjMatrix, mat4f } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { GROUND_HEIGHT_GLSL, bindGroundHeight, uploadGroundHeight } from './ground-height.js';

const VERT = `#version 300 es
in vec2 aCorner;   // -1..1
in vec4 aA;        // world x, y, kind (0 weed, 1 sheet, 2 devil), seed
in vec4 aB;        // width, height, spin (radians), alpha
in float aLift;    // a weed's bounce, world z
uniform mat4 uViewProj;
uniform vec2 uWc;
uniform vec2 uCam;         // the camera's heading (sinh, cosh)
uniform float uGzOn;
uniform vec2 uGzWc;
${GROUND_HEIGHT_GLSL}
out vec2 vUv;
out vec4 vA;
out vec4 vB;
out float vDepth;
void main() {
  float g = uGzOn > 0.5 ? groundHeight(aA.xy) : 0.0;
  vec2 right = vec2(uCam.y, uCam.x);
  float w = aB.x, h = aB.y;
  // A weed is a ball: its card is centred on its middle. A sheet and a devil stand on the ground.
  float zc = aA.z < 0.5 ? g + aLift + h * 0.5 + aCorner.y * h * 0.5 : g + (aCorner.y * 0.5 + 0.5) * h;
  vec3 p = vec3(aA.xy + right * aCorner.x * w * 0.5, zc);
  vec4 clip = uViewProj * vec4(p.xy - uWc, p.z, 1.0);
  vDepth = clip.w;
  vUv = aCorner; vA = aA; vB = aB;
  gl_Position = clip;
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vA;
in vec4 vB;
in float vDepth;
uniform float uTime;
uniform float uDay;
uniform vec3 uDust;        // the ground's colour, for the dust
uniform vec2 uWind;        // the way it blows (unit), for the sheets' drag
uniform vec3 uFogCol;
uniform vec3 uFog;
out vec4 outColor;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.1 + 7.3; a *= 0.5; } return s; }
// The haze takes a devil less than the rest: it's tall and dense enough to carry past the truck's near haze.
vec3 fogged(vec3 c) {
  float k = clamp((vDepth - uFog.x) / max(1e-3, uFog.y - uFog.x), 0.0, 1.0);
  return mix(c, uFogCol, k * k * uFog.z * (vA.z > 1.5 ? 0.45 : 0.7));
}
void main() {
  float kind = vA.z, seed = vA.w, alpha = vB.w;
  if (kind < 0.5) {
    // A tumbleweed: a ball of dry twigs, see-through. Arcs of a dozen random circles inside the ball,
    // turned with its roll.
    float r = length(vUv);
    if (r > 1.0) discard;
    float s = sin(vB.z), c = cos(vB.z);
    vec2 q = mat2(c, -s, s, c) * vUv;
    float twig = 0.0;
    for (int i = 0; i < 12; i++) {
      float fi = float(i) + seed * 17.0;
      vec2 ctr = vec2(hash(vec2(fi, 1.3)), hash(vec2(fi, 7.9))) * 1.2 - 0.6;
      float rad = 0.35 + 0.5 * hash(vec2(fi, 3.1));
      float d = abs(length(q - ctr) - rad);
      twig = max(twig, smoothstep(0.075, 0.0, d) * step(hash(vec2(fi, floor(atan(q.y - ctr.y, q.x - ctr.x) * 2.0))), 0.7));
    }
    twig *= smoothstep(1.0, 0.75, r);
    if (twig < 0.05) discard;
    vec3 straw = mix(vec3(0.42, 0.32, 0.20), vec3(0.74, 0.62, 0.42), hash(q * 40.0 + seed)) * (0.45 + 0.55 * uDay);
    vec3 col = fogged(straw);
    float a = twig * alpha;
    outColor = vec4(col * a, a);
    return;
  }
  if (kind < 1.5) {
    // A dust sheet: grit dragged along the ground, densest at the foot, torn into streaks downwind.
    vec2 p = vec2(vUv.x * 3.0 - uTime * 0.9, vUv.y * 0.8) + seed * 11.0;
    float n = fbm(p * vec2(1.0, 2.5)) * fbm(p * 0.5 + 3.0);
    float foot = 1.0 - smoothstep(-1.0, 0.9, vUv.y);
    float edge = 1.0 - smoothstep(0.55, 1.0, abs(vUv.x));
    float a = clamp(n * 2.2 - 0.25, 0.0, 1.0) * foot * edge * alpha;
    vec3 col = fogged(uDust * (0.65 + 0.45 * uDay) * (0.85 + 0.3 * n));
    outColor = vec4(col * a, a);
    return;
  }
  // A dust devil: a twisting funnel, narrow at the foot, flaring and fading as it climbs.
  float y = vUv.y * 0.5 + 0.5;
  float wdt = 0.18 + 0.75 * y * y;
  float x = vUv.x / wdt;
  if (abs(x) > 1.0) discard;
  float twist = fbm(vec2(x * 2.0 + y * 6.0 - uTime * 3.5, y * 4.0 - uTime * 1.2) + seed * 9.0);
  float a = (1.0 - x * x) * smoothstep(0.0, 0.08, y) * (1.0 - smoothstep(0.55, 1.0, y)) * clamp(twist * 1.7 - 0.35, 0.0, 1.0) * alpha;
  vec3 col = fogged(uDust * (0.7 + 0.4 * uDay));
  outColor = vec4(col * a, a);
}`, 'outColor');

// ── THE LAYOUT, ON THE CPU ──────────────────────────────────────────────────────────────────────
const h32 = (a, b, c = 0) => {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};
const FLOATS = 9;   // aA4, aB4, aLift
export const DRIFT_TUNE = {
  // A tile is about 18 m (client/shared/world-scale.js): a weed is a metre across, so it's only seen
  // within a few tiles of a low eye, and that's where they're packed.
  weedCell: 0.7, weedNear: 7, weedPerCell: 0.8, weedLane: 10,
  sheetCell: 2, sheetNear: 12,
  devilCell: 30, devilNear: 70,
};

// The cards round (ex, ey) for this moment. `wind` is { dx, dy, kt } (the way it blows, unit, and
// knots); `driftAt(x, y)` the amount (0-1); `warm` 0-1 how hot and dry the afternoon is.
// Returns { data: Float32Array, n }.
export function driftInstances(ex, ey, wind, t, driftAt, warm = 0, cap = 420) {
  const T = DRIFT_TUNE, out = new Float32Array(cap * FLOATS);
  let n = 0;
  const kt = wind.kt || 0, wx = wind.dx || 0, wy = wind.dy || 0;
  const roll = Math.max(0, Math.min(1, (kt - 5) / 18));   // still below ~5 kt, flat out by ~23
  const push = (x, y, kind, seed, w, h, spin, a, lift) => {
    if (n >= cap || a <= 0.01) return;
    const o = n * FLOATS;
    out[o] = x; out[o + 1] = y; out[o + 2] = kind; out[o + 3] = seed;
    out[o + 4] = w; out[o + 5] = h; out[o + 6] = spin; out[o + 7] = a; out[o + 8] = lift;
    n++;
  };
  // Tumbleweeds.
  const C = T.weedCell, R = T.weedNear;
  for (let cy = Math.floor((ey - R) / C); cy <= Math.floor((ey + R) / C); cy++) {
    for (let cx = Math.floor((ex - R) / C); cx <= Math.floor((ex + R) / C); cx++) {
      const mx = (cx + 0.5) * C, my = (cy + 0.5) * C;
      const dw = driftAt(mx, my);
      if (dw <= 0.02) continue;
      const count = Math.floor(h32(cx, cy, 1) * T.weedPerCell * dw + h32(cx, cy, 2));
      for (let i = 0; i < count; i++) {
        const seed = h32(cx, cy, 10 + i);
        const ox = cx * C + h32(cx, cy, 20 + i) * C, oy = cy * C + h32(cx, cy, 30 + i) * C;
        const size = 0.022 + 0.014 * h32(cx, cy, 40 + i);   // half its width: 0.8 to 1.3 m across
        // Along its lane: rolling, it travels; still, it sits where its clock last left it.
        const speed = (0.7 + 0.6 * seed) * kt * 0.012;   // tiles a second: 3 to 6 m/s in a 20 kt wind
        const L = T.weedLane, s = ((seed * L + t * speed) % L + L) % L;
        const fade = Math.min(1, s / 2, (L - s) / 2);
        const along = s - L / 2;
        const side = Math.sin(s * 0.6 + seed * 20) * 0.5 * roll;
        const x = ox + wx * along - wy * side, y = oy + wy * along + wx * side;
        if (Math.hypot(x - ex, y - ey) > R) continue;
        const bounce = Math.abs(Math.sin(s * (9 + 4 * seed) + seed * 9)) * 0.06 * roll * (0.6 + 0.4 * h32(cx, cy, 50 + i));
        push(x, y, 0, seed, size * 2, size * 2, s / size * 0.5, (0.35 + 0.65 * roll) * fade * Math.min(1, dw * 1.5), bounce);
      }
    }
  }
  // Dust sheets, only when it blows.
  if (roll > 0.05) {
    const S = T.sheetCell, SR = T.sheetNear;
    for (let cy = Math.floor((ey - SR) / S); cy <= Math.floor((ey + SR) / S); cy++) {
      for (let cx = Math.floor((ex - SR) / S); cx <= Math.floor((ex + SR) / S); cx++) {
        const dw = driftAt((cx + 0.5) * S, (cy + 0.5) * S);
        if (dw <= 0.05 || h32(cx, cy, 60) > 0.55 * dw) continue;
        const seed = h32(cx, cy, 61), L = S * 2.5;
        const s = ((seed * L + t * kt * 0.02) % L + L) % L, along = s - L / 2;
        const x = (cx + 0.5) * S + wx * along, y = (cy + 0.5) * S + wy * along;
        const d = Math.hypot(x - ex, y - ey);
        if (d > SR || d < 2) continue;
        push(x, y, 1, seed, 1.2 + 3.3 * seed, 0.25 + 0.55 * roll, 0, 0.9 * roll * dw * Math.min(1, s / 3, (L - s) / 3), 0);
      }
    }
  }
  // Dust devils on a warm afternoon in a light-to-fresh wind.
  const calm = kt > 3 && kt < 20 ? 1 : 0;
  if (warm * calm > 0.1) {
    const D = T.devilCell, DR = T.devilNear;
    for (let cy = Math.floor((ey - DR) / D); cy <= Math.floor((ey + DR) / D); cy++) {
      for (let cx = Math.floor((ex - DR) / D); cx <= Math.floor((ex + DR) / D); cx++) {
        const dw = driftAt((cx + 0.5) * D, (cy + 0.5) * D);
        // A devil lives a few minutes, then another rises somewhere else in the cell.
        const epoch = Math.floor(t / 240), life = (t / 240) - epoch;
        if (dw <= 0.2 || h32(cx, cy, 70 + epoch) > 0.6 * dw * warm) continue;
        const seed = h32(cx, cy, 71 + epoch);
        const x = cx * D + h32(cx, cy, 72 + epoch) * D + wx * life * 20 + Math.sin(t * 0.3 + seed * 9) * 1.5;
        const y = cy * D + h32(cx, cy, 73 + epoch) * D + wy * life * 20 + Math.cos(t * 0.27 + seed * 7) * 1.5;
        if (Math.hypot(x - ex, y - ey) > DR) continue;
        push(x, y, 2, seed, 0.35 + 0.45 * seed, 2 + 3.5 * seed, 0, 0.7 * warm * Math.min(1, life * 8, (1 - life) * 8), 0);
      }
    }
  }
  return { data: out, n };
}

export function createDriftLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'drift', [[0, 'aCorner'], [1, 'aA'], [2, 'aB'], [3, 'aLift']]);
  const U = (q) => gl.getUniformLocation(prog, q);
  const loc = {
    vp: U('uViewProj'), wc: U('uWc'), cam: U('uCam'), time: U('uTime'), day: U('uDay'), dust: U('uDust'), wind: U('uWind'),
    fogCol: U('uFogCol'), fog: U('uFog'),
    gzOn: U('uGzOn'), gzWc: U('uGzWc'), gzTex: U('uGZTex'), gzRect: U('uGZRect'), gzK: U('uGZK'),
  };
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib);
  const F = FLOATS * 4;
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, F, 0); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, F, 16); gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, F, 32); gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);
  let gzTag = null, gzTex = null;
  // d: { data, n, wcx, wcy, t, day, dust: [r,g,b] 0-1, wind: [dx, dy] }
  function draw(cam, d, cssH, opts = {}) {
    if (!d || !d.n) return 0;
    gl.useProgram(prog); applyLinOut(gl, prog);
    gl.uniformMatrix4fv(loc.vp, false, mat4f(viewProjMatrix(cam, cssH)));
    gl.uniform2f(loc.wc, d.wcx, d.wcy);
    gl.uniform2f(loc.cam, cam.sinh || 0, cam.cosh || 1);
    gl.uniform1f(loc.time, d.t); gl.uniform1f(loc.day, d.day);
    gl.uniform3f(loc.dust, d.dust[0], d.dust[1], d.dust[2]);
    gl.uniform2f(loc.wind, d.wind[0], d.wind[1]);
    const f = opts.fog || {}, fc = f.col || [0.6, 0.62, 0.66];
    gl.uniform3f(loc.fogCol, fc[0], fc[1], fc[2]);
    gl.uniform3f(loc.fog, f.near == null ? 6 : f.near, f.far == null ? 400 : f.far, f.amt == null ? 1 : f.amt);
    const gz = opts.gz, gzT = gz && gz.height;
    gl.uniform1f(loc.gzOn, gzT ? 1 : 0);
    if (gzT && gzT !== gzTag) { gzTag = gzT; gzTex = uploadGroundHeight(gl, gzTex, gzT, 13); }
    bindGroundHeight(gl, loc, 13, gzTex, gzT, gz && gz.gzK || { gentle: 1, cliff: 1, tier: 0.42 });
    gl.uniform2f(loc.gzWc, 0, 0);   // the cards' positions are world tiles already
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, ib);
    gl.bufferData(gl.ARRAY_BUFFER, d.data.subarray(0, d.n * FLOATS), gl.STREAM_DRAW);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, d.n);
    gl.depthMask(true);
    gl.bindVertexArray(null);
    return d.n;
  }
  return { draw };
}
declareProgram(VERT, FRAG, [[0, 'aCorner'], [1, 'aA'], [2, 'aB'], [3, 'aLift']]);
