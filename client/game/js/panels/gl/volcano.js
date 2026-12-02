// MOUNT CINDER, UP CLOSE: the volcano's own GL layer.
//
// Three things, one program, drawn after the ground:
//   - the CONE: a polar mesh off the shared shape (coneAt in client/shared/wildlands.js), basalt and
//     ash lit by the sun, gullies down the flanks, the rock beside a flow glowing with it;
//   - the LAVA: the crater's lake churning and the flows (`flows` on the landform) creeping downhill,
//     a black crust cracked open on yellow-white heat, lit by itself at any hour;
//   - the COLUMN: an eruption plume of camera-facing puffs rising from the crater and leaning with
//     the landform's `plume` bearing, orange underneath where the lake lights it;
//   - the CAMP (`camp` on the landform): the Null's listening post at the foot, under a cloak. What
//     you see is a shimmer of hex cells, a rim of refracted sky and the emitter pylons' small lights;
//     the cloak drops for a moment every so often, and fails close up, showing the black huts inside.
//
// Render only, like everything in the wildlands: the cone's shape (and so the floor the cockpit
// lands on, and which cells are lava) is coneAt's, which this only draws more finely. The camp is
// scenery; nothing on the server knows it's there.
//
// Coordinates go up in WORLD tiles and are moved into the map window's frame by uWc in the vertex
// shader, so the mesh is built once per landform and never rebuilt as the window recentres.
import { viewProjMatrix, mat4f } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { GROUND_HEIGHT_GLSL, bindGroundHeight, uploadGroundHeight } from './ground-height.js';

const VERT = `#version 300 es
in vec3 aPos;      // world tiles (x, y) and world z; for a puff, the puff's index and its corner
in vec3 aNormal;
in vec4 aMat;      // x lava, y heat (how near a flow), z gully, w part: 0 flank, 1 crater, 2 ledge, 3 camp hut, 4 pylon, 5 puff
uniform mat4 uViewProj;
uniform vec2 uWc;
uniform vec3 uTop;          // the summit: x, y world tiles, z its height
uniform vec4 uPlume;        // the plume's lean (x, y unit), its height, its spread
uniform vec2 uCam;          // the camera's heading (sinh, cosh), for the puffs to face it
uniform float uTime;
uniform float uGzOn;
uniform vec2 uGzWc;
${GROUND_HEIGHT_GLSL}
out vec3 vW;       // world position (absolute x, y)
out vec3 vN;
out vec4 vMat;
out float vDepth;
out vec2 vUv;
out float vLife;
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  vec3 p = aPos;
  vUv = vec2(0.0); vLife = 0.0;
  if (aMat.w > 4.5) {
    // A puff: aPos.x its index, aPos.yz its corner (-1..1). It rises from the crater on its own clock
    // and comes round again, widening and leaning downwind as it climbs.
    float i = aPos.x, life = fract(h1(i) + uTime * (0.018 + 0.01 * h1(i + 3.0)));
    float hgt = life * uPlume.z;
    vec2 jit = vec2(h1(i + 1.0) - 0.5, h1(i + 2.0) - 0.5) * (0.6 + life * uPlume.w);
    vec2 c = uTop.xy + uPlume.xy * hgt * hgt / max(uPlume.z, 1.0) * 1.4 + jit;
    float size = 1.6 + life * uPlume.w * 1.5;
    p = vec3(c + vec2(uCam.y, uCam.x) * aPos.y * size, uTop.z + 0.3 + hgt + aPos.z * size);
    vUv = aPos.yz; vLife = life;
  } else if (aMat.w > 2.5 && uGzOn > 0.5) {
    // The camp stands on the ground's height (the cone itself is its own ground).
    p.z += groundHeight(p.xy);
  }
  vW = p;
  vN = aNormal;
  vMat = aMat;
  vec4 clip = uViewProj * vec4(p.xy - uWc, p.z, 1.0);
  vDepth = clip.w;
  gl_Position = clip;
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec3 vW;
in vec3 vN;
in vec4 vMat;
in float vDepth;
in vec2 vUv;
in float vLife;
uniform vec3 uTop;
uniform vec3 uSun;          // toward the sun, unit
uniform float uDay;         // 1 by day, down to about 0.28 at night
uniform float uNight;
uniform float uTime;
uniform vec3 uFogCol;
uniform vec3 uFog;          // near, far, amount
uniform vec3 uSky;          // the sky at the horizon, for the cloak's rim
uniform vec3 uEye;          // the eye, world (absolute x, y; z)
uniform float uCrater;
uniform float uSolid;
out vec4 outColor;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
// Cells, for the crust: the distance to the nearest of a jittered grid of points, and to the second.
vec2 cells(vec2 p) {
  vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), o = vec2(hash(i + g), hash(i + g + 31.7));
    float d = length(g + o - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return vec2(d1, d2);
}
vec3 fogged(vec3 c) {
  float k = clamp((vDepth - uFog.x) / max(1e-3, uFog.y - uFog.x), 0.0, 1.0);
  return mix(c, uFogCol, k * k * uFog.z);
}
// Lava at a point: a crust drifting with the flow, cracked on light, hotter toward the crater.
vec3 lava(vec2 w, float heatK) {
  vec2 d = w - uTop.xy; float r = length(d); vec2 out_ = d / max(r, 1e-3);
  vec2 p;
  if (r < uCrater * 0.6) {
    // The lake turns slowly and wells up from below.
    float a = uTime * 0.03; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a));
    p = R * d * 1.3 + vec2(fbm(d * 0.4 + uTime * 0.05), fbm(d * 0.4 - uTime * 0.04)) * 1.5;
  } else {
    p = (w - out_ * uTime * 0.22) * 1.6;   // the crust creeps downhill
  }
  vec2 c = cells(p);
  float crack = 1.0 - smoothstep(0.02, 0.12, c.y - c.x);       // the seams between plates
  float plate = fbm(p * 0.7 + uTime * 0.02);
  float pulse = 0.85 + 0.15 * sin(uTime * 1.7 + fbm(p * 0.3) * 6.0);
  float hot = clamp(crack * (0.6 + 0.6 * heatK) * pulse + smoothstep(0.62, 0.85, plate) * 0.35 * heatK, 0.0, 1.0);
  vec3 crust = mix(vec3(0.05, 0.02, 0.015), vec3(0.22, 0.05, 0.02), plate * heatK);
  vec3 glow = mix(vec3(0.85, 0.16, 0.02), vec3(1.0, 0.62, 0.15), smoothstep(0.4, 0.9, hot));
  glow = mix(glow, vec3(1.0, 0.93, 0.7), smoothstep(0.85, 1.0, hot) * heatK);
  return mix(crust, glow * (1.35 + 0.9 * uNight), hot);
}
void main() {
  float part = vMat.w;
  if (part > 4.5) {
    // A puff of the column: soft, lumpy, grey ash, lit orange from below near the vent.
    float r = length(vUv);
    float n = fbm(vUv * 2.2 + vec2(vLife * 7.0, vLife * 3.0) + vMat.x * 13.0);
    float a = smoothstep(1.0, 0.3, r + (n - 0.5) * 0.7);
    a *= smoothstep(0.0, 0.06, vLife) * (1.0 - smoothstep(0.6, 1.0, vLife)) * 0.8;
    vec3 ash = mix(vec3(0.30, 0.29, 0.29), vec3(0.62, 0.60, 0.58), n) * (0.55 + 0.45 * uDay);
    ash = mix(ash, vec3(1.0, 0.42, 0.12) * (0.6 + uNight * 1.2), smoothstep(0.35, 0.0, vLife) * (0.7 + 0.3 * uNight));
    vec3 c = fogged(ash);
    outColor = vec4(c * a, a);
    return;
  }
  vec3 n = normalize(vN);
  if (part > 2.5) {
    // The camp under its cloak. 'cloak' is how hidden it is: nearly whole, dropping for a beat now
    // and again, and failing within a few tiles of the eye.
    float near = length(vW.xy - uEye.xy);
    float blink = smoothstep(0.0, 0.05, abs(fract(uTime * 0.09 + 0.31) - 0.5) - 0.47);   // a 0.6 s drop every ~11 s
    float cloak = clamp(smoothstep(2.0, 6.0, near) * (1.0 - blink * 0.8), 0.0, 1.0);
    vec3 view = normalize(uEye - vW);
    float fres = pow(1.0 - abs(dot(n, view)), 3.0);
    // Hex cells crawling over the shell.
    vec2 q = vW.xy * 3.0 + vec2(vW.z * 2.0, uTime * 0.6);
    vec2 hx = vec2(q.x + q.y * 0.577, q.y * 1.155);
    vec2 cc = cells(hx);
    float hex = 1.0 - smoothstep(0.02, 0.07, cc.y - cc.x);
    float shimmer = hex * (0.5 + 0.5 * sin(uTime * 3.0 + hash(floor(hx)) * 6.28));
    if (part > 3.5) {
      // A pylon: the cloak's emitters. Matte black steel with a cyan light at the top that the cloak
      // can't hide, which is how you find the place.
      float lit = 0.25 + 0.6 * max(0.0, dot(n, uSun));
      vec3 steel = vec3(0.07, 0.08, 0.09) * lit * uDay;
      float lamp = smoothstep(0.82, 0.95, vMat.x) * (0.6 + 0.4 * sin(uTime * 5.0 + vMat.y * 9.0));
      vec3 c = steel + vec3(0.25, 0.95, 1.0) * lamp * 1.6;
      float a = mix(1.0, 0.35, cloak) + lamp;
      c = fogged(c);
      outColor = vec4(c * min(a, 1.0), min(a, 1.0));
      return;
    }
    // A hut: black composite panels, a seam of dim cyan, seen only when the cloak is down.
    float lit = 0.3 + 0.7 * max(0.0, dot(n, uSun));
    vec3 hut = vec3(0.06, 0.065, 0.075) * lit * uDay + vec3(0.1, 0.55, 0.6) * smoothstep(0.96, 1.0, fract(vW.z * 6.0)) * 0.4;
    vec3 rim = uSky * 1.15 + vec3(0.25, 0.6, 0.7) * shimmer * 0.5;
    vec3 c = mix(hut, rim, cloak * 0.85);
    float a = mix(1.0, 0.05 + fres * 0.45 + shimmer * 0.12, cloak);
    c = fogged(c);
    outColor = vec4(c * a, a);
    return;
  }
  // The cone.
  vec2 w = vW.xy;
  float up = clamp(vW.z / max(uTop.z, 1e-3), 0.0, 1.0);
  float heatK = 1.0 - 0.55 * clamp((length(w - uTop.xy) - uCrater) / max(1.0, uSolid - uCrater), 0.0, 1.0);
  vec3 c;
  if (vMat.x > 0.5) {
    // Lava is its own light: the haze takes far less of it than of the rock, so it carries at night.
    c = lava(w, heatK);
    float k = clamp((vDepth - uFog.x) / max(1e-3, uFog.y - uFog.x), 0.0, 1.0);
    outColor = vec4(mix(c, uFogCol, k * k * uFog.z * 0.35), 1.0);
    return;
  } else {
    float g = fbm(w * 1.7), fine = vnoise(w * 9.0);
    vec3 basalt = vec3(0.17, 0.16, 0.17) * (0.7 + 0.5 * g) + fine * 0.04;
    vec3 ash = vec3(0.40, 0.37, 0.34) * (0.8 + 0.35 * g);
    vec3 base = mix(ash, basalt, smoothstep(0.12, 0.55, up + (g - 0.5) * 0.2));
    if (part > 0.5 && part < 1.5) base = mix(vec3(0.15, 0.11, 0.10), vec3(0.32, 0.27, 0.13), smoothstep(0.6, 0.8, fbm(w * 3.0)) * 0.6);   // sulphur in the crater
    if (part > 1.5) base = vec3(0.45, 0.42, 0.38) * (0.85 + 0.25 * g);   // the ledge: packed ash
    base *= 1.0 + vMat.z;   // the gullies
    float lit = clamp(0.32 + 0.8 * max(0.0, dot(n, uSun)), 0.0, 1.25) * uDay;
    c = base * lit;
    // The rock beside a flow takes its light, more by night.
    c += vec3(1.0, 0.32, 0.06) * vMat.y * vMat.y * (0.22 + 0.7 * uNight);
  }
  c = fogged(c);
  outColor = vec4(c, 1.0);
}`, 'outColor');

// ── THE MESHES ──────────────────────────────────────────────────────────────────────────────────
const STRIDE = 10;   // pos3, normal3, mat4
const NR = 64, NS = 224;

// The cone off coneAt, finer than the window's tiles: rings out from the summit, denser near the
// top where the crater's lip is. `tier` is CLIFF_TIER, coneAt's bands into world z.
export function buildCone(l, coneAt, tier) {
  const SR = l.solidRadius || l.radius, nv = (NR + 1) * NS;
  const pos = new Float32Array(nv * 3), lav = new Float32Array(nv), part = new Float32Array(nv), gul = new Float32Array(nv);
  for (let i = 0; i <= NR; i++) {
    const r = SR * Math.pow(i / NR, 0.8);
    for (let j = 0; j < NS; j++) {
      const k = i * NS + j, a = j / NS * Math.PI * 2, x = l.x + Math.cos(a) * r, y = l.y + Math.sin(a) * r;
      const c = coneAt(x, y);
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = (c ? c.bands : 0) * tier;
      lav[k] = c && c.part === 'lava' ? 1 : 0;
      part[k] = c ? (c.part === 'crater' ? 1 : c.part === 'ledge' ? 2 : 0) : 0;
      gul[k] = c && c.part === 'flank' ? (Math.sin(a * 23 + Math.sin(a * 7) * 2) * 0.5 + Math.sin(a * 61 + r * 0.3) * 0.25) * -0.18 * Math.min(1, r / 8) : 0;
    }
  }
  // Heat: how near a vertex is to a flow, spread a few steps over the grid.
  let heat = Float32Array.from(lav);
  for (let it = 0; it < 6; it++) {
    const nx = new Float32Array(nv);
    for (let i = 0; i <= NR; i++) for (let j = 0; j < NS; j++) {
      const k = i * NS + j;
      let m = heat[k];
      const nb = [i > 0 ? k - NS : k, i < NR ? k + NS : k, i * NS + (j + 1) % NS, i * NS + (j + NS - 1) % NS];
      for (const b of nb) m = Math.max(m, heat[b] * 0.78);
      nx[k] = m;
    }
    heat = nx;
  }
  const out = new Float32Array(nv * STRIDE);
  for (let i = 0; i <= NR; i++) for (let j = 0; j < NS; j++) {
    const k = i * NS + j;
    const a = (Math.max(0, i - 1)) * NS + j, b = Math.min(NR, i + 1) * NS + j, c = i * NS + (j + NS - 1) % NS, d = i * NS + (j + 1) % NS;
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const wx = pos[d * 3] - pos[c * 3], wy = pos[d * 3 + 1] - pos[c * 3 + 1], wz = pos[d * 3 + 2] - pos[c * 3 + 2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const nl = Math.hypot(nx, ny, nz) || 1;
    const o = k * STRIDE;
    out[o] = pos[k * 3]; out[o + 1] = pos[k * 3 + 1]; out[o + 2] = pos[k * 3 + 2];
    out[o + 3] = i === 0 ? 0 : nx / nl; out[o + 4] = i === 0 ? 0 : ny / nl; out[o + 5] = i === 0 ? 1 : nz / nl;
    out[o + 6] = lav[k]; out[o + 7] = lav[k] ? 0 : heat[k]; out[o + 8] = gul[k]; out[o + 9] = part[k];
  }
  const idx = new Uint16Array(NR * NS * 6);
  let n = 0;
  for (let i = 0; i < NR; i++) for (let j = 0; j < NS; j++) {
    const a = i * NS + j, b = i * NS + (j + 1) % NS, c = (i + 1) * NS + (j + 1) % NS, d = (i + 1) * NS + j;
    idx[n++] = a; idx[n++] = d; idx[n++] = b; idx[n++] = b; idx[n++] = d; idx[n++] = c;
  }
  return { verts: out, idx };
}

// The camp: three low huts with sloped roofs, a mast with a dish, and a ring of emitter pylons.
// Triangles, flat-shaded. A pylon's aMat.x runs 0 at its foot to 1 at its tip (its lamp).
export function buildCamp(l) {
  const C = l.camp;
  if (!C) return null;
  const b = C.bearing * Math.PI / 180, cx = l.x + Math.cos(b) * C.dist, cy = l.y + Math.sin(b) * C.dist;
  const out = [];
  const tri = (p, q, r, kind, mx = [0, 0, 0]) => {
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], wx = r[0] - p[0], wy = r[1] - p[1], wz = r[2] - p[2];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    for (let i = 0; i < 3; i++) { const v = [p, q, r][i]; out.push(v[0], v[1], v[2], nx, ny, nz, mx[i], 0, 0, kind); }
  };
  // A prism of `sides` faces round (x, y), from z0 to z1, its top drawn in to `top` of its radius.
  const prism = (x, y, rad, z0, z1, sides, rot, kind, top = 1, lampTip = false) => {
    for (let s = 0; s < sides; s++) {
      const a0 = rot + s / sides * Math.PI * 2, a1 = rot + (s + 1) / sides * Math.PI * 2;
      const p0 = [x + Math.cos(a0) * rad, y + Math.sin(a0) * rad, z0], p1 = [x + Math.cos(a1) * rad, y + Math.sin(a1) * rad, z0];
      const q0 = [x + Math.cos(a0) * rad * top, y + Math.sin(a0) * rad * top, z1], q1 = [x + Math.cos(a1) * rad * top, y + Math.sin(a1) * rad * top, z1];
      const m0 = lampTip ? [0, 0, 1] : [0, 0, 0], m1 = lampTip ? [0, 1, 1] : [0, 0, 0];
      tri(p0, p1, q1, kind, m0); tri(p0, q1, q0, kind, m1);
      tri(q0, q1, [x, y, z1 + (top < 1 ? rad * 0.15 : 0)], kind, lampTip ? [1, 1, 1] : [0, 0, 0]);
    }
  };
  const T = 0.42;   // about a storey, in world z
  const huts = [[0, 0, 1.1, 0.55], [2.2, -1.1, 0.8, 0.42], [-1.6, 1.7, 0.9, 0.48]];
  for (const [dx, dy, rad, h] of huts) {
    const x = cx + dx * Math.cos(b) - dy * Math.sin(b), y = cy + dx * Math.sin(b) + dy * Math.cos(b);
    prism(x, y, rad, -0.05, h * T, 6, b, 3, 0.72);
  }
  // The mast and its dish, aimed at the summit.
  prism(cx - 1.0, cy - 0.4, 0.09, -0.05, 4.2 * T, 5, 0, 3, 0.6);
  const dx = Math.cos(b + Math.PI), dy = Math.sin(b + Math.PI);
  prism(cx - 1.0 + dx * 0.1, cy - 0.4 + dy * 0.1, 0.12, 3.7 * T, 3.7 * T + 0.1, 10, 0, 3, 2.6);
  // The cloak's emitters, round the edge.
  const N = 7;
  for (let i = 0; i < N; i++) {
    const a = i / N * Math.PI * 2 + 0.3, x = cx + Math.cos(a) * C.r, y = cy + Math.sin(a) * C.r;
    prism(x, y, 0.08, -0.05, 1.6 * T, 4, a, 4, 0.3, true);
  }
  return new Float32Array(out);
}

// The column: N puffs, four corners each, as two triangles. aPos.x is the puff's index.
function buildPuffs(N) {
  const out = [];
  const corner = (i, u, v) => out.push(i, u, v, 0, 0, 1, i * 0.37, 0, 0, 5);
  for (let i = 0; i < N; i++) { corner(i, -1, -1); corner(i, 1, -1); corner(i, 1, 1); corner(i, -1, -1); corner(i, 1, 1); corner(i, -1, 1); }
  return new Float32Array(out);
}
const PUFFS = 140;

export function createVolcanoLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'volcano', [[0, 'aPos'], [1, 'aNormal'], [2, 'aMat']]);
  const U = (n) => gl.getUniformLocation(prog, n);
  const loc = {
    vp: U('uViewProj'), wc: U('uWc'), top: U('uTop'), plume: U('uPlume'), cam: U('uCam'), time: U('uTime'),
    sun: U('uSun'), day: U('uDay'), night: U('uNight'), fogCol: U('uFogCol'), fog: U('uFog'), sky: U('uSky'), eye: U('uEye'),
    crater: U('uCrater'), solid: U('uSolid'),
    gzOn: U('uGzOn'), gzWc: U('uGzWc'), gzTex: U('uGZTex'), gzRect: U('uGZRect'), gzK: U('uGZK'),
  };
  const mkVao = (data, idx) => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const F = 4 * STRIDE;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, F, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, F, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, F, 24);
    if (idx) { const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW); }
    gl.bindVertexArray(null);
    return vao;
  };
  let builtFor = null, cone = null, camp = null, puffs = null, gzTag = null, gzTex = null;
  // v: { l, cone: {verts, idx}, camp: Float32Array|null, top, wcx, wcy, sun: [x,y,z], day, night, sky, eye: [x,y,z], sinh, cosh, now }
  function draw(cam, v, cssH, opts = {}) {
    if (!v || !v.l) return 0;
    if (builtFor !== v.l) {
      builtFor = v.l;
      cone = { vao: mkVao(v.cone.verts, v.cone.idx), n: v.cone.idx.length };
      camp = v.camp ? { vao: mkVao(v.camp), n: v.camp.length / STRIDE } : null;
      if (!puffs) { const d = buildPuffs(PUFFS); puffs = { vao: mkVao(d), n: d.length / STRIDE }; }
    }
    gl.useProgram(prog); applyLinOut(gl, prog);
    gl.uniformMatrix4fv(loc.vp, false, mat4f(viewProjMatrix(cam, cssH)));
    gl.uniform2f(loc.wc, v.wcx, v.wcy);
    gl.uniform3f(loc.top, v.l.x, v.l.y, v.top);
    const pl = v.l.plume || {};
    gl.uniform4f(loc.plume, v.l.ux || 0, v.l.uy || 0, v.plumeH || 14, Math.min(6, (pl.width || 24) * 0.18));
    gl.uniform2f(loc.cam, cam.sinh || 0, cam.cosh || 1);
    gl.uniform1f(loc.time, v.now || 0);
    gl.uniform3f(loc.sun, v.sun[0], v.sun[1], v.sun[2]);
    gl.uniform1f(loc.day, v.day); gl.uniform1f(loc.night, v.night);
    const f = opts.fog || {}, fc = f.col || [0.6, 0.62, 0.66];
    gl.uniform3f(loc.fogCol, fc[0], fc[1], fc[2]);
    gl.uniform3f(loc.fog, f.near == null ? 6 : f.near, f.far == null ? 400 : f.far, f.amt == null ? 1 : f.amt);
    const sk = v.sky || fc;
    gl.uniform3f(loc.sky, sk[0], sk[1], sk[2]);
    gl.uniform3f(loc.eye, v.eye[0], v.eye[1], v.eye[2]);
    gl.uniform1f(loc.crater, v.l.crater || 10); gl.uniform1f(loc.solid, v.l.solidRadius || v.l.radius);
    const gz = opts.gz, gzT = gz && gz.height;
    gl.uniform1f(loc.gzOn, gzT ? 1 : 0);
    if (gzT && gzT !== gzTag) { gzTag = gzT; gzTex = uploadGroundHeight(gl, gzTex, gzT, 13); }
    bindGroundHeight(gl, loc, 13, gzTex, gzT, gz && gz.gzK || { gentle: 1, cliff: 1, tier: 0.42 });
    gl.uniform2f(loc.gzWc, 0, 0);   // the camp's positions are already world tiles

    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND); gl.depthMask(true);
    gl.bindVertexArray(cone.vao); gl.drawElements(gl.TRIANGLES, cone.n, gl.UNSIGNED_SHORT, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    if (camp) { gl.bindVertexArray(camp.vao); gl.drawArrays(gl.TRIANGLES, 0, camp.n); }
    gl.bindVertexArray(puffs.vao); gl.drawArrays(gl.TRIANGLES, 0, puffs.n);
    gl.depthMask(true);
    gl.bindVertexArray(null);
    return cone.n / 3 + (camp ? camp.n / 3 : 0);
  }
  return { draw };
}
declareProgram(VERT, FRAG, [[0, 'aPos'], [1, 'aNormal'], [2, 'aMat']]);
