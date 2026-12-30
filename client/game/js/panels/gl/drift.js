// WHAT THE WIND MOVES: tumbleweeds, dust devils and the dust a roof sheds (wildlands-relief.md, Life). The dust that
// blows along the ground is a pass of its own (gl/dust.js).
//
// Where each one is comes from the world tile, the wall clock and how far the wind has run (`wind.run`): no server
// state and no egress. ⚠ NEVER THE CLOCK TIMES THE WIND (client/shared/wind-gust.js windRun). How much there is comes
// from content: a halo's `drift` in content/map/wildlands.json, read through driftAt
// (client/shared/wildlands.js). The Reach is the full measure.
//
//   - A TUMBLEWEED lives on a lane in a 12-tile cell: it rolls downwind along the lane, bouncing and
//     spinning, and comes round again. On a still day it sits where it stopped.
//   - A PLUME is the thin dust a gust takes off the lee edge of a roof: a ribbon lying along the wind, never a card
//     facing you, off the ledges the birds stand on (windshield.js dustEdges).
//   - A DUST DEVIL is a twisting column on a warm, dry afternoon in a light wind: one or two in all the country you
//     can see, never near, wandering slowly downwind.
//
// driftInstances() lays them out on the CPU (at most a couple of hundred, round the eye) and the GPU
// draws each as a card, the tumbleweed's twigs and the dust's grain painted in the
// fragment shader. Every card stands on the ground's height (gl/ground-height.js).
import { viewProjMatrix, eyePos, mat4f } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { GROUND_HEIGHT_GLSL, bindGroundHeight, uploadGroundHeight } from './ground-height.js';
import { TILE_M } from '../../../../shared/world-scale.js';

const VERT = `#version 300 es
in vec2 aCorner;   // -1..1
in vec4 aA;        // world x, y, kind (0 weed, 1 plume, 2 devil), seed
in vec4 aB;        // width, height, spin (radians; a plume's foot above the ground), alpha
in float aLift;    // a weed's bounce, world z
uniform mat4 uViewProj;
uniform vec2 uWc;
uniform vec2 uCam;         // the camera's heading (sinh, cosh)
uniform vec3 uEyeP;        // the eye, in world tiles
uniform vec2 uWind;        // the way it blows, unit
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
  // A weed is a ball: its card is centred on its middle. A devil stands on the ground.
  float zc = aA.z < 0.5 ? g + aLift + h * 0.5 + aCorner.y * h * 0.5 : g + (aCorner.y * 0.5 + 0.5) * h;
  vec3 p = vec3(aA.xy + right * aCorner.x * w * 0.5, zc);
  vB = aB;
  if (aA.z > 0.5 && aA.z < 1.5) {
    // A plume runs off the edge along the wind, spreading, lifted a little and then sinking, turned about its own
    // length toward the eye. It's gone close to, and looked at from one end.
    float u = aCorner.x * 0.5 + 0.5;
    vec3 c = vec3(aA.xy + uWind * u * w, g + aB.z + h * 0.3 * u - w * 0.16 * u * u), ax = vec3(uWind, 0.0), to = c - uEyeP;
    float far = length(to);
    vec3 side = cross(ax, to / max(far, 1e-4));
    float across = length(side);
    p = c + side / max(across, 1e-3) * aCorner.y * h * (0.16 + 0.84 * u);
    vB.w = aB.w * smoothstep(0.12, 0.45, across) * smoothstep(0.12, 0.45, far);
  }
  vec4 clip = uViewProj * vec4(p.xy - uWc, p.z, 1.0);
  vDepth = clip.w;
  vUv = aCorner; vA = aA;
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
uniform float uRun;        // metres of wind gone by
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
    vec3 straw = mix(vec3(0.42, 0.32, 0.20), vec3(0.74, 0.62, 0.42), vnoise(q * 30.0 + seed * 31.0)) * (0.45 + 0.55 * uDay);
    vec3 col = fogged(straw);
    float a = twig * alpha;
    outColor = vec4(col * a, a);
    return;
  }
  if (kind < 1.5) {
    // A plume off a roof's edge: streaked along the wind, torn at its sides, gone by its end.
    float u = vUv.x * 0.5 + 0.5;
    float n = fbm(vec2(u * vB.x * 26.0 - uRun * 0.7, vUv.y * 2.6 * (0.3 + u)) + seed * 11.0);
    float body = 1.0 - smoothstep(0.15, 1.0, abs(vUv.y) + (n - 0.5) * 0.7);
    float a = smoothstep(0.30, 0.68, n) * body * smoothstep(0.0, 0.10, u) * (1.0 - u) * (1.0 - u) * alpha;
    vec3 col = fogged(uDust * (0.65 + 0.45 * uDay));
    outColor = vec4(col * a, a);
    return;
  }
  // A dust devil: a twisting funnel, narrow just over the skirt it kicks up at its foot, flaring and fading as it climbs.
  float y = vUv.y * 0.5 + 0.5, skirt = exp(-y * 26.0);
  float wdt = 0.20 + 0.60 * y * y + 0.60 * skirt;
  float x = vUv.x / wdt;
  if (abs(x) > 1.0) discard;
  float twist = fbm(vec2(x * 2.0 + y * 6.0 - uTime * 3.5, y * 4.0 - uTime * 1.2) + seed * 9.0);
  float a = (1.0 - x * x) * (1.0 - x * x * 0.6) * smoothstep(0.0, 0.03, y) * (1.0 - smoothstep(0.35, 1.0, y)) * clamp(twist * 2.0 - 0.32, 0.0, 1.0) * alpha;
  vec3 col = fogged(uDust * vec3(0.90, 0.78, 0.66) * (0.7 + 0.4 * uDay));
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
  // A devil a cell at most, up for `devilLife` seconds, never inside `devilFrom` tiles (180 m) of you. The odds put one
  // or two in sight on the hottest afternoon and none on most.
  devilCell: 50, devilNear: 75, devilFrom: 10, devilOdds: 0.15, devilLife: 210,
};

// The cards round (ex, ey) for this moment. `wind` is { dx, dy, way, kt, run } (the way it blows now and its mean, unit;
// knots; metres of wind gone by since the page opened, less what was too light to move a weed); `driftAt(x, y)` the amount (0-1); `warm`
// 0-1 how hot and dry the afternoon is; `edges` the roof edges a gust takes dust off, { x, y, z, seed } in world tiles.
// Returns { data: Float32Array, n }.
export function driftInstances(ex, ey, wind, t, driftAt, warm = 0, cap = 420, edges = null) {
  const T = DRIFT_TUNE, out = new Float32Array(cap * FLOATS);
  let n = 0;
  // `way` is the wind's mean direction. Laid along the live one, a weed or a devil swings sideways on every gust's veer.
  const kt = wind.kt || 0, [wx, wy] = wind.way || [wind.dx || 0, wind.dy || 0], run = (wind.run || 0) / TILE_M;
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
        const share = 0.29 + 0.25 * seed;   // of the wind's own speed: 3 to 6 m/s in a 20 kt wind
        const L = T.weedLane, s = ((seed * L + run * share) % L + L) % L;
        const fade = Math.min(1, s / 2, (L - s) / 2);
        const along = s - L / 2;
        const side = Math.sin(s * 0.6 + seed * 20) * 0.5 * roll;
        const x = ox + wx * along - wy * side, y = oy + wy * along + wx * side;
        const d = Math.hypot(x - ex, y - ey);
        if (d > R) continue;
        const bounce = Math.abs(Math.sin(s * (9 + 4 * seed) + seed * 9)) * 0.06 * roll * (0.6 + 0.4 * h32(cx, cy, 50 + i));
        push(x, y, 0, seed, size * 2, size * 2, s / size * 0.5, (0.35 + 0.65 * roll) * fade * Math.min(1, dw * 1.5, Math.max(0, d - 0.10) / 0.10), bounce);   // gone by the time it'd be in your face, 2 m off
      }
    }
  }
  // Dust off the roof edges, each when a gust gets to it.
  if (edges && kt > 9) {
    const k = Math.min(1, (kt - 9) / 16);
    for (const e of edges) {
      const at = run * 0.22 + e.seed * 31, b = Math.floor(at), f = at - b, g = h32(b, e.seed * 9973, 80) * (1 - f) + h32(b + 1, e.seed * 9973, 80) * f;
      const up = Math.max(0, Math.min(1, (g - 0.62 + 0.3 * k) / 0.3));
      push(e.x, e.y, 1, e.seed, (2.2 + 3.4 * k + 1.5 * e.seed) / TILE_M, (0.35 + 0.35 * k) / TILE_M, e.z, 0.62 * up * (0.4 + 0.6 * k), 0);
    }
  }
  // Dust devils on a warm afternoon in a light wind.
  const calm = Math.max(0, Math.min(1, (kt - 2) / 2, (15 - kt) / 4));
  if (warm * calm > 0.1) {
    const D = T.devilCell, DR = T.devilNear;
    for (let cy = Math.floor((ey - DR) / D); cy <= Math.floor((ey + DR) / D); cy++) {
      for (let cx = Math.floor((ex - DR) / D); cx <= Math.floor((ex + DR) / D); cx++) {
        const dw = driftAt((cx + 0.5) * D, (cy + 0.5) * D);
        // It lives a few minutes, then another may rise somewhere else in the cell. Each cell keeps its own time.
        const own = t / T.devilLife + h32(cx, cy, 69), epoch = Math.floor(own), life = own - epoch;
        if (dw <= 0.2 || h32(cx, cy, 70 + epoch) > T.devilOdds * dw * warm) continue;
        const seed = h32(cx, cy, 71 + epoch), went = life * T.devilLife * 2.2 / TILE_M;   // it goes at a walk to a jog, 2.2 m/s
        const x = cx * D + h32(cx, cy, 72 + epoch) * D + wx * went + Math.sin(t * 0.11 + seed * 9) * 0.9;
        const y = cy * D + h32(cx, cy, 73 + epoch) * D + wy * went + Math.cos(t * 0.09 + seed * 7) * 0.9;
        const far = Math.hypot(x - ex, y - ey);
        if (far > DR || far < T.devilFrom) continue;
        push(x, y, 2, seed, 0.8 + 0.6 * seed, 2.4 + 2.8 * seed, 0, 0.95 * warm * calm * Math.min(1, life * 8, (1 - life) * 6, (far - T.devilFrom) / 5, (DR - far) / 8), 0);
      }
    }
  }
  return { data: out, n };
}

export function createDriftLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'drift', [[0, 'aCorner'], [1, 'aA'], [2, 'aB'], [3, 'aLift']]);
  const U = (q) => gl.getUniformLocation(prog, q);
  const loc = {
    vp: U('uViewProj'), wc: U('uWc'), cam: U('uCam'), time: U('uTime'), day: U('uDay'), dust: U('uDust'), wind: U('uWind'), run: U('uRun'), eyeP: U('uEyeP'),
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
  // d: { data, n, wcx, wcy, t, day, dust: [r,g,b] 0-1, wind: [dx, dy], run (metres of wind gone by) }
  function draw(cam, d, cssH, opts = {}) {
    if (!d || !d.n) return 0;
    gl.useProgram(prog); applyLinOut(gl, prog);
    gl.uniformMatrix4fv(loc.vp, false, mat4f(viewProjMatrix(cam, cssH)));
    gl.uniform2f(loc.wc, d.wcx, d.wcy);
    gl.uniform2f(loc.cam, cam.sinh || 0, cam.cosh || 1);
    gl.uniform1f(loc.time, d.t % 900); gl.uniform1f(loc.day, d.day);
    gl.uniform3f(loc.dust, d.dust[0], d.dust[1], d.dust[2]);
    gl.uniform2f(loc.wind, d.wind[0], d.wind[1]); gl.uniform1f(loc.run, (d.run || 0) % 4096);
    const e = eyePos(cam); gl.uniform3f(loc.eyeP, e[0] + d.wcx, e[1] + d.wcy, e[2]);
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
