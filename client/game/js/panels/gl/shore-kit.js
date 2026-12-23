// WHAT STANDS ON THE SHORE (RENDER_TUNE.glShoreKit; docs/reference/glass-notes.md "The shore").
//
// The floor and the sea are two flat sheets with a line between them. This puts something on the line:
//   - A QUAY gets its coping, a stone kerb whose face goes down into the water, with timber fenders on
//     it, bollards behind and a ladder here and there. Plain paving only: the piers, the crane quay and
//     the boatyards are models with edges of their own.
//   - A MARSH gets reeds and bulrushes standing in the first of the water, bent by the wind.
//   - ROCK gets boulders, half in and half out, dark where they're wet. An earth bank gets a few stones.
//
// Everything is placed by a hash of the world tile, off the same waterline the floor and the sea draw
// (coastPointJS, gl/coast-glsl.js), so nothing is authored and every client sees the same shore. A
// tile's share is worked out once and kept; the buffers are rebuilt when the map window moves.
//
// ⚠ DRAWN AFTER THE FLOOR AND BEFORE THE SEA, so the water lies over the foot of all of it.
import { viewProjMatrix, mat4f } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { coastPointJS } from './coast-glsl.js';
import { TILE_M } from '../../../../shared/world-scale.js';

const m = (metres) => metres / TILE_M;
export const KIT_R = 12;     // tiles round the window's centre that get any
const F = 12;                // floats an instance: x, y, z, yaw, sx, sy, sz, seed, r, g, b, kind

const VERT = `#version 300 es
layout(location = 0) in vec4 aP;     // the shape: xyz, and a blade's side for its width
layout(location = 1) in vec4 aQ;     // a blade's side direction, and 1 for a seed head
layout(location = 2) in vec4 iPos;   // world x, y, z, yaw
layout(location = 3) in vec4 iSize;  // scale, seed
layout(location = 4) in vec4 iCol;   // colour, kind: 0 made, 1 rock, 2 reed
uniform mat4 uViewProj;
uniform vec2 uWc;
uniform vec2 uWind;    // the way it blows, scaled by how hard
uniform float uTime;
uniform vec2 uPx;      // a pixel's half-width per tile of depth; how far reeds are drawn
out vec3 vP;
out vec3 vCol;
out vec3 vK;           // kind, height up a reed, seed
out float vDepth;
void main() {
  float c = cos(iPos.w), s = sin(iPos.w), kind = iCol.w;
  vec3 p = aP.xyz;
  if (kind == 1.0) {
    vec3 q = p + iSize.w * 9.0;
    p *= 1.0 + 0.24 * sin(dot(q, vec3(3.1, 2.3, 1.7))) + 0.16 * sin(dot(q, vec3(-2.9, 4.7, 3.7)) + 1.0);
  }
  p *= iSize.xyz;
  vec3 w = vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z) + iPos.xyz;
  w.xy -= uWc;
  if (kind == 2.0) {
    float z = aP.z, gust = 0.65 + 0.35 * sin(uTime * 1.9 + iPos.x * 5.0 + iPos.y * 3.0 + iSize.w * 2.0) + 0.12 * sin(uTime * 4.7 + iSize.w * 20.0);
    w.xy += uWind * (z * z * iSize.z * gust);
    vec4 mid = uViewProj * vec4(w, 1.0);
    // Never thinner than a pixel, or a reed bed is a crawl of dots; and shrunk away at the far edge.
    float hw = max(mix(${m(0.011).toFixed(6)} * (1.0 - z * z), ${m(0.018).toFixed(6)}, aQ.w), uPx.x * mid.w * 0.6);
    w.xy += (mat2(c, s, -s, c) * aQ.xy) * (aP.w * hw);
    w.z *= 1.0 - smoothstep(uPx.y * 0.7, uPx.y, mid.w);
  }
  vP = w; vCol = iCol.rgb; vK = vec3(kind, kind == 2.0 ? aP.z + aQ.w : 0.0, iSize.w);
  gl_Position = uViewProj * vec4(w, 1.0);
  vDepth = gl_Position.w;
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec3 vP;
in vec3 vCol;
in vec3 vK;
in float vDepth;
uniform vec3 uSun;       // the way to the light
uniform vec3 uLight;     // ambient, sun, the night's dim
uniform vec3 uFogCol;
uniform vec3 uFog;       // near, far, how much
uniform vec3 uEyeP;
out vec4 outColor;
float h2(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec3 N = normalize(cross(dFdx(vP), dFdy(vP)));
  if (dot(N, uEyeP - vP) < 0.0) N = -N;
  vec3 c = vCol;
  float lit;
  if (vK.x > 1.5) {
    // Brown at the foot where it stands in the mud, green up the blade, straw at the tip; a bulrush head.
    float z = min(vK.y, 1.0);
    c = vK.y > 1.0 ? vec3(0.24, 0.14, 0.07) : mix(mix(vec3(0.20, 0.17, 0.09), vCol, smoothstep(0.05, 0.4, z)), vec3(0.62, 0.55, 0.30), smoothstep(0.7, 1.0, z) * (0.3 + 0.7 * vK.z));
    lit = uLight.x + uLight.y * (0.35 + 0.35 * z);
  } else {
    lit = uLight.x * (0.80 + 0.20 * N.z) + uLight.y * max(0.0, dot(N, uSun));
    vec2 g = vP.xy * 90.0 + vP.z * 140.0;
    float grain = vn(g) * 0.6 + vn(g * 3.1) * 0.4 - 0.5;
    c *= 1.0 + 0.30 * grain;
    // The sea's mark: wet and dark as high as it slaps, green weed lowest, and a pale salt line over it.
    float up = vP.z / ${m(1).toFixed(6)} + 0.16 * grain;
    float wet = 1.0 - smoothstep(0.10, 0.24, up);
    c = mix(c, c * vec3(0.46, 0.52, 0.46), wet);
    c = mix(c, vec3(0.13, 0.19, 0.09), (1.0 - smoothstep(-0.05, 0.12, up)) * (vK.x > 0.5 ? 0.55 : 0.70));
  }
  c *= lit * uLight.z;
  float k = clamp((vDepth - uFog.x) / max(1e-3, uFog.y - uFog.x), 0.0, 1.0);
  outColor = vec4(mix(c, uFogCol, k * k * uFog.z), 1.0);
}`, 'outColor');

// ── THE SHAPES ───────────────────────────────────────────────────────────────
const quad = (out, a, b, c, d) => { for (const p of [a, b, c, a, c, d]) out.push(...p, 0, 0, 0, 0, 0); };
function boxShape() {
  const o = [], v = (x, y, z) => [x - 0.5, y - 0.5, z];
  quad(o, v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1));
  quad(o, v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1)); quad(o, v(1, 1, 0), v(0, 1, 0), v(0, 1, 1), v(1, 1, 1));
  quad(o, v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1)); quad(o, v(0, 1, 0), v(0, 0, 0), v(0, 0, 1), v(0, 1, 1));
  return o;
}
// A bollard: a waisted iron post with a wide cap, turned in ten sides.
function bollardShape() {
  const o = [], prof = [[0.36, 0], [0.30, 0.18], [0.27, 0.62], [0.46, 0.74], [0.50, 0.88], [0.38, 1], [0, 1.03]], n = 10;
  const at = (r, z, i) => { const a = 2 * Math.PI * i / n; return [r * Math.cos(a), r * Math.sin(a), z]; };
  for (let j = 0; j + 1 < prof.length; j++) for (let i = 0; i < n; i++) quad(o, at(...prof[j], i), at(...prof[j], i + 1), at(...prof[j + 1], i + 1), at(...prof[j + 1], i));
  return o;
}
function rockShape() {
  const t = (1 + Math.sqrt(5)) / 2, V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const T = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const nrm = (p) => { const l = Math.hypot(...p); return p.map((q) => q / l); }, mid = (a, b) => nrm([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
  const o = [];
  for (const [a, b, c] of T) {
    const A = nrm(V[a]), B = nrm(V[b]), C = nrm(V[c]), ab = mid(A, B), bc = mid(B, C), ca = mid(C, A);
    for (const tri of [[A, ab, ca], [B, bc, ab], [C, ca, bc], [ab, bc, ca]]) for (const p of tri) o.push(...p, 0, 0, 0, 0, 0);
  }
  return o;
}
// A clump: seven blades leaning out from one foot, two of them carrying a head.
function reedShape() {
  const o = [];
  for (let b = 0; b < 7; b++) {
    const a = b * 2.4 + 0.4, r = 0.12 + 0.11 * (b % 3), lean = 0.10 + 0.07 * (b % 4), top = 1 - 0.09 * (b % 5), dx = Math.cos(a), dy = Math.sin(a);
    const side = [-dy * 0.8 + 0.6 * dx, dx * 0.8 + 0.6 * dy], at = (z) => [dx * (r + lean * z * z), dy * (r + lean * z * z), z * top];
    const strip = (z0, z1, head) => { const p = at(z0), q = at(z1); for (const [v, s] of [[p, -1], [p, 1], [q, 1], [p, -1], [q, 1], [q, -1]]) o.push(...v, s, side[0], side[1], 0, head); };
    strip(0, 0.4, 0); strip(0.4, 0.75, 0); strip(0.75, 1, 0);
    if (b % 4 === 1) strip(0.80, 0.93, 1);
  }
  return o;
}
const SHAPES = { box: boxShape, bollard: bollardShape, rock: rockShape, reed: reedShape };

// ── WHERE IT ALL GOES ────────────────────────────────────────────────────────
const h32 = (a, b, c) => {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(c | 0, 0x9e3779b1);
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

// One tile's share. `g` reads the window: water(x, y) 0-1, paved(x, y), plain(x, y) for paving with
// nothing of its own on it, open(x, y) for water with nothing moored, col(x, y) the ground's colour,
// shore(x, y) the depth plane's [near paving, kind] at a point. All in window tiles, centre 0, 0.
export function kitTile(g, tx, ty, wcx, wcy, cwarp) {
  const out = { box: [], bollard: [], rock: [], reed: [], spray: [] };
  const X = tx + wcx, Y = ty + wcy;
  let k = 0;
  const rnd = () => h32(X, Y, ++k);
  const put = (list, x, y, z, yaw, sx, sy, sz, c, kind) => list.push(x + wcx, y + wcy, z, yaw, sx, sy, sz, rnd(), c[0], c[1], c[2], kind);
  // THE QUAY: a run of coping along each side of the tile that has the sea against it.
  if (g.plain(tx, ty)) {
    for (let e = 0; e < 4; e++) {
      const dx = [0, 1, 0, -1][e], dy = [-1, 0, 1, 0][e];
      if (!g.open(tx + dx, ty + dy)) continue;
      const yaw = dx ? Math.PI / 2 : 0, ax = dy ? 1 : 0, ay = dx ? 1 : 0;      // along the edge
      const at = (s, off) => [tx + dx * (0.5 + off) + ax * s, ty + dy * (0.5 + off) + ay * s];
      const stone = [0.47, 0.465, 0.445];
      // In lengths of about four metres, each a hair off the last, so it's laid stone and not a rail.
      for (let i = 0; i < 4; i++) {
        const [x, y] = at((i + 0.5) / 4 - 0.5, -m(0.22)), t = 0.93 + 0.12 * rnd();
        put(out.box, x, y, -m(2.2), yaw, 0.25 - m(0.04), m(0.8), m(2.2 + 0.30 + 0.03 * rnd()), stone.map((c) => c * t), 0);
      }
      for (let i = 0; i < 4; i++) {
        const [x, y] = at((i + 0.5) / 4 - 0.5, m(0.27));
        put(out.box, x, y, -m(2), yaw, m(0.34), m(0.26), m(2 + 0.12 + 0.08 * rnd()), [0.23, 0.17, 0.12], 0);
      }
      for (const s of [-0.27, 0.23]) { const [x, y] = at(s, -m(1.15)); put(out.bollard, x, y, 0, rnd() * 6, m(0.42), m(0.42), m(0.62), [0.11, 0.115, 0.125], 0); }
      if (rnd() < 0.45) {
        for (const o of [-1, 1]) { const [x, y] = at(0.06 + o * m(0.24), m(0.20)); put(out.box, x, y, -m(2), yaw, m(0.06), m(0.06), m(2.95), [0.55, 0.42, 0.10], 0); }
        for (let r = 0; r < 5; r++) { const [x, y] = at(0.06, m(0.20)); put(out.box, x, y, m(-0.75 + 0.3 * r), yaw, m(0.48), m(0.05), m(0.05), [0.55, 0.42, 0.10], 0); }
      }
    }
    return out;
  }
  // A NATURAL SHORE: points scattered over the tile, kept where they fall near the waterline.
  let wet = 0, dry = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (g.water(tx + i, ty + j) >= 0.5) wet++; else dry++;
  if (!wet || !dry) return out;
  const cover = (x, y) => {
    const [cx, cy] = coastPointJS(x, y, wcx, wcy, cwarp, g.paved), ix = Math.floor(cx), iy = Math.floor(cy), fx = cx - ix, fy = cy - iy;
    return (g.water(ix, iy) * (1 - fx) + g.water(ix + 1, iy) * fx) * (1 - fy) + (g.water(ix, iy + 1) * (1 - fx) + g.water(ix + 1, iy + 1) * fx) * fy;
  };
  const [pave, kind] = g.shore(tx, ty);
  if (pave > 0.6) return out;
  const reeds = kind < 0.22, rocky = kind > 0.72;
  const n = reeds ? 260 : rocky ? 150 : 34;
  for (let i = 0; i < n; i++) {
    const x = tx + rnd() - 0.5, y = ty + rnd() - 0.5, s = cover(x, y), r = rnd(), q = rnd();
    if (reeds) {
      // Beds of them with gaps between: thickest in the first of the water, a few up on the mud.
      const bed = 0.5 + 0.5 * Math.sin((x + wcx) * 5.1 + 2 * Math.sin((y + wcy) * 3.7)) * Math.sin((y + wcy) * 4.3 + 1.3);
      const like = s < 0.36 || s > 0.84 ? 0 : s < 0.5 ? (s - 0.36) / 0.14 : 1 - (s - 0.5) / 0.34;
      if (q > like * bed * bed * 1.9) continue;
      const tall = m(1.3 + 1.1 * r);
      put(out.reed, x, y, -m(0.15), q * 40, m(1.0), m(1.0), tall, [0.30 + 0.10 * rnd(), 0.40, 0.16], 2);
    } else {
      if (s < (rocky ? 0.34 : 0.28) || s > (rocky ? 0.68 : 0.56)) continue;
      // Many small and a few big, as a broken face sheds them.
      const size = rocky ? m(0.22 + 1.5 * r * r * r * r + 0.25 * q) : m(0.10 + 0.32 * r * r * r);
      const c = g.col(Math.round(x), Math.round(y)) || [0.42, 0.39, 0.35], t = 0.62 + 0.3 * rnd();
      const base = rocky ? c.map((v) => v * t) : [0.44 * t * 1.3, 0.42 * t * 1.3, 0.39 * t * 1.3];
      put(out.rock, x, y, size * (0.15 - 0.35 * q), q * 30, size * (0.8 + 0.5 * rnd()), size * (0.8 + 0.4 * rnd()), size * (0.55 + 0.3 * rnd()), base, 1);
      if (rocky && s > 0.44 && size > m(0.45) && out.spray.length < 12) out.spray.push(x + wcx, y + wcy, size);
    }
  }
  return out;
}

// The kit for one map window, its tiles kept from the last. `sig(tx, ty)` is a number that changes when
// a tile or its neighbours do.
const TILES = new Map();
export function shoreKitBuild(g, sig, wcx, wcy, cwarp, R = KIT_R) {
  const lists = { box: [], bollard: [], rock: [], reed: [], spray: [] };
  if (TILES.size > 4000) TILES.clear();
  for (let ty = -R; ty <= R; ty++) for (let tx = -R; tx <= R; tx++) {
    const s = sig(tx, ty);
    if (!s) continue;
    const key = (tx + wcx) * 65536 + (ty + wcy);
    let t = TILES.get(key);
    if (!t || t.s !== s) { t = { s, o: kitTile(g, tx, ty, wcx, wcy, cwarp) }; TILES.set(key, t); }
    for (const k in lists) if (t.o[k].length) lists[k].push(t.o[k]);
  }
  const out = { n: 0 };
  for (const k in lists) {
    const len = lists[k].reduce((a, b) => a + b.length, 0), d = new Float32Array(len);
    let o = 0;
    for (const a of lists[k]) { d.set(a, o); o += a.length; }
    out[k] = d; if (k !== 'spray') out.n += len / F;
  }
  return out;
}

export function createShoreKitLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'shorekit');
  const U = (q) => gl.getUniformLocation(prog, q);
  const loc = { vp: U('uViewProj'), wc: U('uWc'), wind: U('uWind'), time: U('uTime'), px: U('uPx'), sun: U('uSun'), light: U('uLight'), fogCol: U('uFogCol'), fog: U('uFog'), eye: U('uEyeP') };
  const parts = Object.keys(SHAPES).map((k) => {
    const data = new Float32Array(SHAPES[k]()), vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(2 + i); gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, F * 4, i * 16); gl.vertexAttribDivisor(2 + i, 1); }
    gl.bindVertexArray(null);
    return { k, vao, ib, verts: data.length / 8, n: 0 };
  });
  let tag = null;
  // d: { kit (shoreKitBuild), wcx, wcy, t, wind: [x, y], sun: [x, y, z], light: [ambient, sun, dim] }
  function draw(cam, d, cssH, opts = {}) {
    if (!d || !d.kit || !d.kit.n) return 0;
    if (tag !== d.kit) {
      tag = d.kit;
      for (const p of parts) {
        p.n = tag[p.k].length / F;
        if (p.n) { gl.bindBuffer(gl.ARRAY_BUFFER, p.ib); gl.bufferData(gl.ARRAY_BUFFER, tag[p.k], gl.STATIC_DRAW); }
      }
    }
    gl.useProgram(prog); applyLinOut(gl, prog);
    gl.uniformMatrix4fv(loc.vp, false, mat4f(viewProjMatrix(cam, cssH)));
    gl.uniform2f(loc.wc, d.wcx, d.wcy);
    gl.uniform2f(loc.wind, d.wind[0], d.wind[1]);
    gl.uniform1f(loc.time, d.t);
    gl.uniform2f(loc.px, 0.5 / Math.max(1, opts.depth || 400), KIT_R);
    gl.uniform3f(loc.sun, d.sun[0], d.sun[1], d.sun[2]);
    gl.uniform3f(loc.light, d.light[0], d.light[1], d.light[2]);
    gl.uniform3f(loc.eye, d.eye[0], d.eye[1], d.eye[2]);
    const f = opts.fog || {}, fc = f.col || [0.6, 0.62, 0.66];
    gl.uniform3f(loc.fogCol, fc[0], fc[1], fc[2]);
    gl.uniform3f(loc.fog, f.near == null ? 6 : f.near, f.far == null ? 400 : f.far, f.amt == null ? 1 : f.amt);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    let tris = 0;
    for (const p of parts) {
      if (!p.n) continue;
      gl.bindVertexArray(p.vao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, p.verts, p.n);
      tris += p.verts / 3 * p.n;
    }
    gl.bindVertexArray(null);
    return tris;
  }
  return { draw };
}
declareProgram(VERT, FRAG);
