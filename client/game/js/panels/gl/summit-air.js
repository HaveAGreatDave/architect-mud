// THE AIR ROUND THE SUMMITS: cloud caps on the Cinder Range's highest peaks, and snow blown off its ridges
// (RENDER_TUNE.summitAir).
//
//   - A CAP is a hood of cloud, hanging lower at its edges, that stands still round a peak while the wind blows through it, with a thin
//     plate over it on a windy day. It's marched through in the fragment shader, and stops where the rock does, read off the mountains'
//     own height map, so the peak comes up through it softly instead of cutting it. The volcano has none: it has a column.
//   - SPINDRIFT is puffs coming off the crests one after another and streaming down the wind. A crest that lies across the
//     wind loses the most.
//
// Nothing is stepped or uploaded: the peaks and the crests are picked once, and the shaders place the rest off the clock.
// Render only. It needs the height map the mountains' light is worked out on (gl/mountain-light.js), so it waits for that.
import { viewProjMatrix, mat4f } from './camera.js';
import { declareProgram, layerProgramAsync } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { texture2D } from './core/texture.js';
import { bindValueNoise, VNOISE_N } from './core/valuenoise.js';

const STRIDE = 10;   // pos3, normal3, mat4, as volcano.js
const PEAKS = 7, PEAK_GAP = 14, CRESTS = 260, CREST_GAP = 2, PUFFS = 8, BOX = 36;
const SNOW_FROM = 0.46;      // how far up the range snow lies, about (the snow line in gl/volcano.js FRAG)
const HEIGHT_UNIT = 3;
const AT = [[0, 'aPos'], [1, 'aNormal'], [2, 'aMat']];
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const ss = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const h = (n) => { const v = Math.sin(n * 47.3) * 43758.5453; return v - Math.floor(v); };

const VERT = `#version 300 es
precision highp float;
in vec3 aPos;       // a cap: a corner of its box, -1..1. A puff: the crest it comes off
in vec3 aNormal;    // a cap: the face's normal. A puff: the way across the crest (x, y)
in vec4 aMat;       // x a puff's number, y its corner, z which of its crest's it is (0..1), w kind: 0 a cap, 1 a puff
uniform mat4 uViewProj;
uniform vec2 uWc;
uniform vec4 uWind;         // the way it blows (x, y unit), how hard the snow's coming off (0..1), -
uniform vec3 uEye;
uniform float uTime;
uniform vec4 uCapAt, uCapR; // this cap's middle and how thick it is; its size along the wind, across it, up and down
uniform float uInside;      // the eye's in this cap's box: its far faces are drawn, not its near ones
out vec3 vW;
out vec2 vUv;
out vec4 vK;                // kind, life, seed, strength
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  vec3 p; float on = 1.0; vUv = vec2(0.0); vK = vec4(aMat.w, 0.0, aMat.x, 0.0);
  vec2 W = uWind.xy, X = vec2(-W.y, W.x);
  if (aMat.w < 0.5) {
    vec3 n = vec3(W * aNormal.x + X * aNormal.y, aNormal.z);
    p = uCapAt.xyz + vec3(W * aPos.x * uCapR.x + X * aPos.y * uCapR.y, aPos.z * (aPos.z > 0.0 ? uCapR.z : uCapR.w));
    on = (dot(n, uEye - p) > 0.0) == (uInside < 0.5) ? 1.0 : 0.0;
  } else {
    float s = aMat.x, c = aMat.y, T = 4.5 + 2.5 * h1(s), n = uTime / T + aMat.z, life = fract(n), blow = uWind.z;
    vUv = vec2(c == 1.0 || c == 2.0 ? 1.0 : -1.0, c > 1.5 ? 1.0 : -1.0);
    // Gusts come along the range one after another.
    float g = sin(uTime * 0.42 - dot(aPos.xy, W) * 0.11 + s) * 0.5 + sin(uTime * 0.17 + aPos.x * 0.07 - aPos.y * 0.05) * 0.5;
    float reach = (3.0 + 11.0 * blow) * (0.55 + 0.9 * h1(s + 2.0));
    p = aPos + vec3(W * reach * life, 0.12 + 0.55 * blow * sin(life * 2.4) - 1.1 * life * life);
    p.xy += X * (h1(s + floor(n) * 3.1) - 0.5) * (0.8 + 1.6 * life);
    float size = 0.22 + (0.70 + 0.9 * blow) * life;
    // Drawn out along the wind, unless you're looking down it.
    vec3 vd = normalize(p - uEye), w3 = vec3(W, 0.0), q = cross(w3, vd); float l = length(q);
    vec3 side = l > 0.05 ? q / l : normalize(cross(vec3(0.0, 0.0, 1.0), vd)), ax = cross(vd, side);
    p += (ax * vUv.x * (1.0 + 2.3 * l) + side * vUv.y) * size;
    vK.y = life; vK.w = blow * (0.30 + 0.70 * abs(dot(aNormal.xy, W))) * smoothstep(-0.7, 0.6, g);
    on = step(0.01, vK.w);
  }
  vW = p;
  gl_Position = on > 0.5 ? uViewProj * vec4(p.xy - uWc, p.z, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec3 vW;
in vec2 vUv;
in vec4 vK;
uniform highp sampler2D uVNoise, uHigh;
uniform vec4 uHighRect;     // the height map: x0, y0 in world tiles and one over its size
uniform vec4 uWind, uCapAt, uCapR, uFire;
uniform vec3 uSun, uSunCol, uSky, uFogCol, uEye;
uniform float uDay, uMurk, uTime, uAsh;
out vec4 outColor;
float vn(vec2 q) { vec2 i = floor(q), f = q - i; f = f * f * (3.0 - 2.0 * f); return textureLod(uVNoise, (i + f + 0.5) / ${VNOISE_N}.0, 0.0).r; }
float ground(vec2 p) { return textureLod(uHigh, (p - uHighRect.xy) * uHighRect.zw, 0.0).r; }
void main() {
  vec3 rd = normalize(vW - uEye), col; float a, d;
  vec2 W = uWind.xy, X = vec2(-W.y, W.x);
  float toSun = max(dot(rd, uSun), 0.0);
  if (vK.x < 0.5) {
    // Into the lens's own space, where it's a ball: x along the wind, y across it.
    vec3 R = vec3(uCapR.xy, max(uCapR.z, uCapR.w)), o = uEye - uCapAt.xyz;
    o = vec3(dot(o.xy, W), dot(o.xy, X), o.z) / R;
    vec3 v = vec3(dot(rd.xy, W), dot(rd.xy, X), rd.z) / R;
    float A = dot(v, v), B = dot(o, v), D = B * B - A * (dot(o, o) - 1.0);
    if (D <= 0.0) discard;
    D = sqrt(D);
    float t0 = max((-B - D) / A, 0.0), t1 = (-B + D) / A;
    if (t1 <= t0) discard;
    float dt = (t1 - t0) / 28.0, t = t0 + dt * (0.25 + 0.5 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))));
    float T = 1.0, glow = 0.0, seen = 0.0, at = t0;
    for (int i = 0; i < 28; i++, t += dt) {
      vec3 p = uEye + rd * t, q = o + v * t;
      float over = p.z - ground(p.xy);
      if (over < -0.25 || T < 0.03) break;
      // How tall the hood is here, and how far up it this is: 0 at its foot, 1 at its top. It thins to nothing at the rim,
      // where it hangs down round the shoulders, and lower still on the lee side.
      float lee = smoothstep(-0.3, 1.0, q.x), r2 = dot(q.xy, q.xy), rim = 1.0 - r2, tall = pow(max(rim, 0.0), 1.35), foot = uCapR.z * 0.30;
      float up = (p.z - uCapAt.z + (0.3 + 0.6 * lee + 1.7 * r2) * foot) / (foot + uCapR.z * tall);
      // The wind goes through it, drawing it out in threads. The side it comes in at is clean and the lee side ragged.
      vec2 s = vec2(dot(p.xy, W) - uTime * 0.55, dot(p.xy, X));
      float n = vn(vec2(s.x * 0.22, s.y * 0.36 + p.z * 0.55) + uCapAt.xy) * 0.50 + vn(vec2(s.x * 0.60, s.y * 1.05 - p.z * 1.3)) * 0.30 + vn(vec2(s.x * 1.5 + p.z, s.y * 3.1 + p.z * 2.6)) * 0.20;
      float torn = 0.95 + 0.85 * lee;
      float k = smoothstep(0.04, 0.60, min(1.0, rim * 1.9) * smoothstep(0.0, 0.45, up) * smoothstep(1.0, 0.40, up) - torn * (0.62 - n)) * smoothstep(-0.1, 0.8, over);
      if (k > 0.003) {
        float take = 1.0 - exp(-k * uCapAt.w * 0.70 * dt);
        // Lit on top and on the sun's side, and thinner cloud lets more of it through.
        float lit = smoothstep(-0.95, 0.95, dot(normalize(vec3(W * q.x + X * q.y, up * 1.5 - 0.45) + (n - 0.5) * 0.9), uSun)) * 0.75 + 0.25 * (1.0 - k);
        if (seen == 0.0) at = t;
        glow += T * take * lit; seen += T * take; T *= 1.0 - take;
      }
    }
    a = seen; if (a < 0.004) discard;
    d = at;
    float l = glow / a;
    col = uSky * (0.42 + 0.30 * l) + uSunCol * uDay * (0.62 * l + 0.55 * pow(toSun, 10.0) * (1.0 - a));
    col = mix(col, vec3(0.95) * (0.30 + 0.72 * l) * mix(vec3(1.0), uSunCol, 0.7) * (0.12 + 0.88 * uDay), 0.55);
  } else {
    float n = vn(vec2(vUv.x * 1.2 - uTime * 0.6, vUv.y * 4.0) + vK.z * 5.0) * 0.55 + vn(vec2(vUv.x * 2.7 - uTime * 1.4, vUv.y * 11.0) + vK.z * 9.0) * 0.45;
    float life = vK.y;
    a = smoothstep(1.0, 0.0, length(vUv)) * smoothstep(0.26, 0.74, n + 0.25 * (1.0 - life)) * 2.2 * smoothstep(0.0, 0.22, life) * pow(1.0 - life, 1.2) * vK.w * 0.62;
    a *= smoothstep(-0.15, 0.55, vW.z - ground(vW.xy));
    d = distance(uEye, vW);
    // Fine snow lights up against the sun.
    col = mix(vec3(0.86, 0.90, 0.97), vec3(0.44, 0.43, 0.42), uAsh) * (mix(uSky, uSunCol, 0.55) * (0.16 + 0.84 * uDay) + uSunCol * uDay * 0.8 * pow(toSun, 6.0));
  }
  // An eruption's light, from where the mountain light has it (gl/mountain-light.js mtFire).
  vec3 f = uFire.xyz - vW; col += vec3(1.0, 0.36, 0.10) * uFire.w * 0.55 / (1.0 + dot(f, f) / 2400.0);
  float clear = exp(-max(0.0, d - 6.0) * uMurk);
  col = mix(mix(col, uSky * (0.55 + 0.45 * uDay), (1.0 - exp(-max(0.0, d - 30.0) / 250.0)) * 0.7), uFogCol, 1.0 - clear);
  outColor = vec4(col * a, a);
}`, 'outColor');

/**
 * The range's highest peaks and the crests snow comes off, picked off the mountains' height map `g` once. A generator, like
 * the mountains' meshes. { peaks: [{ x, y, z, s }], verts, n }.
 */
export function* buildSummitAir(l, coneAt, tier, g) {
  const top = l.peakTiers * tier, w = g.w, H = g.H, mine = (x, y) => { const c = coneAt(x, y); return c && c.id === l.id ? c.bands * tier : 0; };
  const high = [];
  for (let j = 4; j < g.h - 4; j++) for (let i = 4; i < w - 4; i++) if (H[j * w + i] > top * SNOW_FROM) high.push(j * w + i);
  high.sort((a, b) => H[b] - H[a]); yield;
  const peaks = [];
  for (const k of high) {
    const x = g.x0 + (k % w) * g.step, y = g.y0 + ((k / w) | 0) * g.step;
    if (peaks.some((p) => Math.hypot(p.x - x, p.y - y) < PEAK_GAP) || !mine(x, y)) continue;
    peaks.push({ x, y, z: H[k], s: peaks.length * 7.3 + 1 });
    if (peaks.length === PEAKS) break;
  }
  yield;
  // A crest falls away on both sides: how far, 4 tiles out, the way it falls the most.
  const D = 3, ways = [[1, 0], [1, 1], [0, 1], [-1, 1]], edges = [];
  for (let q = 0; q < high.length; q++) {
    const k = high[q]; let best = 0, way = null;
    for (const [a, b] of ways) {
      const e = a && b ? 2 : D, fall = H[k] - Math.max(H[k + (b * w + a) * e], H[k - (b * w + a) * e]);
      if (fall > best) { best = fall; way = [a, b]; }
    }
    if (best > 0.9) { const L = Math.hypot(...way); edges.push({ x: g.x0 + (k % w) * g.step, y: g.y0 + ((k / w) | 0) * g.step, nx: way[0] / L, ny: way[1] / L, by: best * H[k] }); }
    if (q % 2000 === 1999) yield;
  }
  edges.sort((a, b) => b.by - a.by); yield;
  const crests = [];
  for (const e of edges) {
    if (crests.some((c) => Math.abs(c.x - e.x) < CREST_GAP && Math.abs(c.y - e.y) < CREST_GAP)) continue;
    // The map's cells are over a tile, so its crest is found again on the rock.
    let z = 0, x = 0, y = 0;
    for (let o = -1.2; o <= 1.21; o += 0.4) { const m = mine(e.x + e.nx * o, e.y + e.ny * o); if (m > z) { z = m; x = e.x + e.nx * o; y = e.y + e.ny * o; } }
    if (!z) continue;
    crests.push({ x, y, z, nx: e.nx, ny: e.ny });
    if (crests.length === CRESTS) break;
    if (crests.length % 20 === 0) yield;
  }
  const out = [];
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
    const P = (u, v) => { const p = [0, 0, 0]; p[a] = s; p[(a + 1) % 3] = u; p[(a + 2) % 3] = v; return p; }, n = [0, 0, 0]; n[a] = s;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) out.push(...P(u, v), ...n, 0, 0, 0, 0);
  }
  crests.forEach((c, i) => { for (let k = 0; k < PUFFS; k++) for (const q of [0, 1, 2, 0, 2, 3]) out.push(c.x, c.y, c.z, c.nx, c.ny, 0, i * 1.7 + k * 0.13, q, k / PUFFS, 1); });
  return { peaks, crests, verts: new Float32Array(out), n: out.length / STRIDE };
}

/**
 * How much of it there is. `wind` is the day's, { dir, kph } or null; the caps come and go over an hour or two, each peak
 * in its own time, and there are more of them at the ends of the day and under cloud. Rain keeps the snow down.
 * { blow: 0..1, cap: (i) => 0..1, plate: (i) => 0..1 }.
 */
export function summitState({ ms, kph = 15, hour = 12, weather = '' }) {
  const aloft = kph * 1.7, wet = /rain|drizzle|storm/i.test(weather) && !/snow/i.test(weather), snowing = /snow|sleet|blizzard/i.test(weather);
  const blow = clamp01(ss(12, 52, aloft) * (snowing ? 1.3 : wet ? 0.1 : 1));
  const ends = Math.max(1 - Math.abs(hour - 6.5) / 2.5, 1 - Math.abs(hour - 18.5) / 2.5, 0), cloudy = /cloud|overcast/i.test(weather) ? 0.16 : 0;
  const slow = (s) => { const t = ms / 5.4e6 + h(s) * 50, i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return h(i * 1.31 + s) * (1 - u) + h((i + 1) * 1.31 + s) * u; };
  const cap = (i) => ss(0.42, 0.78, slow(i * 7.3 + 1) + 0.18 * ends + cloudy) * (0.5 + 0.5 * ss(8, 40, aloft));
  return { blow, cap, plate: (i) => ss(0.35, 0.8, cap(i)) * ss(28, 56, aloft) };
}
/** The caps as lenses, for a wind blowing (wx, wy): [x, y, z, how thick, along, across, up, down]. */
export function capsOf(peaks, S, wx, wy) {
  const out = [];
  peaks.forEach((p, i) => {
    const k = S.cap(i), a = h(p.s), b = h(p.s + 0.5), m = S.plate(i);
    if (k > 0.02) out.push([p.x + wx * (1 + a), p.y + wy * (1 + a), p.z - 2.4 - 0.8 * a, k, 8 + 3 * a, 9 + 4 * b, 4.8 + 1.0 * b, 3.6]);
    if (m > 0.02) out.push([p.x + wx * (2.5 + a), p.y + wy * (2.5 + a), p.z + 3.6 + 0.6 * b, m * 0.45, 5.5 + 2.4 * a, 7 + 3 * b, 0.8, 0.6]);
  });
  return out;
}

const HIGH = new WeakMap();
function bindHeight(gl, g) {
  let t = HIGH.get(gl);
  gl.activeTexture(gl.TEXTURE0 + HEIGHT_UNIT);
  if (!t || t.g !== g) {
    if (t) gl.deleteTexture(t.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    HIGH.set(gl, (t = { g, tex: texture2D(gl, { w: g.w, h: g.h, format: gl.R16F, base: gl.RED, type: gl.FLOAT, data: g.H }) }));
  }
  gl.bindTexture(gl.TEXTURE_2D, t.tex);
  gl.activeTexture(gl.TEXTURE0);
}

const UNIFORMS = ['uViewProj', 'uWc', 'uWind', 'uEye', 'uTime', 'uCapAt', 'uCapR', 'uInside', 'uVNoise', 'uHigh', 'uHighRect', 'uFire', 'uSun', 'uSunCol', 'uSky', 'uFogCol', 'uDay', 'uMurk', 'uAsh'];
export function createSummitAir(gl) {
  const P = layerProgramAsync(gl, VERT, FRAG, 'summit air', AT);
  let U = null, vao = null, of = null;
  /** `v` is volcanoFrame's, with `air` { mesh, S, wind: [x, y], g }. Blending's on. */
  return function draw(cam, v, cssH, fog) {
    const q = v.air, eye = v.eye;
    if (!q || !P.ready()) return 0;
    const caps = capsOf(q.mesh.peaks, q.S, q.wind[0], q.wind[1]);
    if (!caps.length && q.S.blow < 0.01) return 0;
    const prog = P.p, g = q.g;
    U ||= Object.fromEntries(UNIFORMS.map((k) => [k, gl.getUniformLocation(prog, k)]));
    if (of !== q.mesh) {
      of = q.mesh; vao ||= gl.createVertexArray(); gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, of.verts, gl.STATIC_DRAW);
      for (const [i, size, at] of [[0, 3, 0], [1, 3, 12], [2, 4, 24]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, STRIDE * 4, at); }
    }
    gl.useProgram(prog); applyLinOut(gl, prog);
    const sk = v.sky || fog, sc = v.sunCol || [1, 1, 1], L = v.light;
    gl.uniformMatrix4fv(U.uViewProj, false, mat4f(viewProjMatrix(cam, cssH)));
    gl.uniform2f(U.uWc, v.wcx, v.wcy); gl.uniform4f(U.uWind, q.wind[0], q.wind[1], q.S.blow, 0);
    gl.uniform3f(U.uEye, eye[0], eye[1], eye[2]); gl.uniform1f(U.uTime, (v.now || 0) % 3600);
    gl.uniform1i(U.uHigh, HEIGHT_UNIT); bindHeight(gl, g); bindValueNoise(gl, U.uVNoise);
    gl.uniform4f(U.uHighRect, g.x0 - g.step / 2, g.y0 - g.step / 2, 1 / (g.w * g.step), 1 / (g.h * g.step));
    gl.uniform4f(U.uFire, g.fire[0], g.fire[1], g.fire[2], L ? L.fire : 0);
    gl.uniform3f(U.uSun, v.sun[0], v.sun[1], v.sun[2]); gl.uniform3f(U.uSunCol, sc[0], sc[1], sc[2]);
    gl.uniform3f(U.uSky, sk[0], sk[1], sk[2]); gl.uniform3f(U.uFogCol, fog[0], fog[1], fog[2]);
    gl.uniform1f(U.uDay, v.day); gl.uniform1f(U.uMurk, v.murk || 0); gl.uniform1f(U.uAsh, v.mood ? v.mood.fall : 0);
    gl.bindVertexArray(vao);
    let tris = 0;
    if (q.S.blow > 0.01) { gl.uniform1f(U.uInside, 0); gl.drawArrays(gl.TRIANGLES, BOX, of.n - BOX); tris += (of.n - BOX) / 3; }
    // The furthest first, since each lies over the ones behind it.
    const far = (c) => Math.hypot(c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]);
    for (const c of caps.sort((a, b) => far(b) - far(a))) {
      const dx = eye[0] - c[0], dy = eye[1] - c[1], a = dx * q.wind[0] + dy * q.wind[1], b = dy * q.wind[0] - dx * q.wind[1], m = 0.3;
      const inside = Math.abs(a) < c[4] + m && Math.abs(b) < c[5] + m && eye[2] - c[2] < c[6] + m && c[2] - eye[2] < c[7] + m;
      gl.uniform4f(U.uCapAt, c[0], c[1], c[2], c[3]); gl.uniform4f(U.uCapR, c[4], c[5], c[6], c[7]); gl.uniform1f(U.uInside, inside ? 1 : 0);
      // In its box there's nothing to test: the far side is behind the mountain it's on, and the march stops at the rock.
      if (inside) gl.disable(gl.DEPTH_TEST);
      gl.drawArrays(gl.TRIANGLES, 0, BOX); tris += 12;
      if (inside) gl.enable(gl.DEPTH_TEST);
    }
    gl.bindVertexArray(null);
    return tris;
  };
}
declareProgram(VERT, FRAG, AT, { late: true });
