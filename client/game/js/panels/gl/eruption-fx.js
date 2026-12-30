// WHAT AN ERUPTION THROWS ABOUT, past the fountain and the column that gl/volcano.js draws:
//   - the SHOCK of the burst, a shell of squeezed air going out at the speed of sound;
//   - AVALANCHES of hot ash (SLIDES in client/shared/eruption.js), part of a blast's column falling back down the old channels;
//   - BOMBS big enough to trail smoke, and the dust where each comes down;
//   - forked LIGHTNING through an ash column;
//   - VENTS steaming on the flanks, more of them as the mountain gets restless;
//   - the ASHFALL, curtains of it coming down off the cloud along the wind.
//
// All of it is one buffer of cards and ribbons, placed in the vertex shader off the clock: nothing is stepped or uploaded.
// It's a program of its own so the rock's stays short, and it isn't asked for until there's something to draw.
//
// Render only, but the bombs and the ash are client/shared/fallout.js's, which the server hurts people from: which bombs fly,
// where each lands and when, and how thick the ash is down the wind. Never work any of it out here.
import { viewProjMatrix, mat4f } from './camera.js';
import { declareProgram, layerProgramAsync } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { BUILD, SLIDES, SLIDE_RUN } from '../../../../shared/eruption.js';
import { ashWide, BOMBS, ROUND, bombOf, bombsUp, shockOf } from '../../../../shared/fallout.js';

const STRIDE = 10;   // pos3, normal3, mat4, as volcano.js
const STEPS = 36, WIDE = 5, SMOKE = 30, DUST = 4, BOLTS = 9, VENTS = 14, VENT_PUFFS = 9, SHELL_A = 48, SHELL_E = 7;
const FALL_A = 16, FALL_W = 4, FALL_H = 3;   // the ashfall's cards: along the wind, across it, and up
export const FALL_N = 16;                    // how many places down the wind its thickness is given at
const AT = [[0, 'aPos'], [1, 'aNormal'], [2, 'aMat']];

const VERT = `#version 300 es
precision highp float;
in vec3 aPos;
in vec3 aNormal;
in vec4 aMat;      // x its number, y its corner, z how far along it is (0..1), w kind: 0 avalanche, 1 bomb, 2 shell, 3 bolt, 4 vent, 5 ashfall
uniform mat4 uViewProj;
uniform vec2 uWc;
uniform vec3 uTop;
uniform vec4 uPlume;
uniform vec2 uCam;          // the camera's heading (sinh, cosh)
uniform float uLake, uTime;
uniform vec2 uEyeXY;
uniform vec4 uFx;           // seconds since the burst (-1 before it), how much of a blast it is, the ash in the column, the vents
uniform vec3 uSlide;        // seconds since each channel's avalanche let go, or -1
uniform int uBombs;         // which bombs are flying this round, a bit each
uniform vec4 uFall;         // the ashfall: the wind's bearing (x, y unit), how far it gets, how far over the column stands
uniform float uAsh[${FALL_N}];   // ...and how thick it is along that
out vec3 vW, vN;
out vec2 vUv;
out vec4 vK;                // kind, life 0..1, seed, strength
float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
void main() {
  float c = aMat.y, s = aMat.x, kind = aMat.w;
  vec2 right = vec2(uCam.y, uCam.x);
  vUv = vec2(c == 1.0 || c == 2.0 ? 1.0 : -1.0, c > 1.5 ? 1.0 : -1.0);
  vec3 p = aPos; float life = 0.0, on = 0.0, size = 0.0;
  if (kind < 0.5) {
    // A puff lies in wait at its place down the channel until the front gets to it, then boils up and thins.
    float t = aNormal.z < 0.5 ? uSlide.x : aNormal.z < 1.5 ? uSlide.y : uSlide.z, z = aMat.z;
    float age = t - ${SLIDE_RUN.toFixed(1)} * pow(z, 0.8) - 1.5 * h1(s);
    life = age / (20.0 + 14.0 * h1(s + 3.0));
    on = t > 0.0 && life > 0.0 && life < 1.0 ? 1.0 : 0.0;
    float a = max(age, 0.0), grow = 1.0 - exp(-a / 5.0);
    size = (0.8 + 2.2 * h1(s + 1.0)) * (0.65 + 0.85 * z) * (0.45 + 2.0 * grow);
    p += vec3(aNormal.xy * 3.6 * grow + uPlume.xy * a * 0.14, size * 0.40 + a * (0.14 + 0.24 * h1(s + 2.0)));
  } else if (kind < 1.5) {
    // A bomb: aPos where it comes down, aNormal its apex, its flight in seconds and how far into a round it leaves.
    float T = aNormal.y, late = aNormal.z, t = uFx.x - late, z = aMat.z;
    t = mod(t, ${ROUND.toFixed(1)});
    vec3 from = vec3(uTop.xy, uLake + 1.0);
    on = (uBombs >> int((s - 300.0) / 1.7 + 0.5) & 1) == 1 ? 1.0 : 0.0;
    float k = z > 1.0 ? 1.0 : z, born = k * T, age = t - born;
    if (z < 0.001) { k = min(1.0, t / T); age = 0.0; on *= step(t, T); size = 0.34 + 0.2 * h1(s + 7.0); }   // the bomb itself
    else { on *= step(0.0, age); life = age / (z > 1.0 ? 7.0 : 6.5); on *= step(life, 1.0); size = (z > 1.0 ? 0.5 : 0.34) + (z > 1.0 ? 2.0 : 0.95) * (1.0 - exp(-max(age, 0.0) / 2.2)); }
    p = mix(from, aPos, k); p.z += aNormal.x * 4.0 * k * (1.0 - k);
    if (z > 1.0) p += vec3((h1(s * 9.0 + z) - 0.5) * 2.0, (h1(s * 5.0 + z) - 0.5) * 2.0, 0.4 + 0.25 * max(age, 0.0)) * min(1.0, max(age, 0.0));
    else if (z > 0.0) p += vec3(uPlume.xy * age * 0.25, age * 0.05);
  } else if (kind < 2.5) {
    // The shell: 19 tiles a second is the speed of sound here.
    life = uFx.x / 7.0; on = uFx.x > 0.0 && life < 1.0 ? uFx.y : 0.0;
    vN = vec3(cos(aPos.x) * cos(aPos.y), sin(aPos.x) * cos(aPos.y), sin(aPos.y));
    p = vec3(uTop.xy, uLake) + vN * (3.0 + 19.0 * max(uFx.x, 0.0));
    if (p.z < 0.05) p.z = 0.05;
  } else if (kind < 3.5) {
    // A bolt: aPos how far down it, its side, its width; aNormal the way it's jagged.
    float beat = uTime * 1.3 + h1(s) * 7.0, n = floor(beat), f = fract(beat);
    on = step(1.0 - 0.55 * uFx.z, h1(s * 3.7 + n * 0.71)) * exp(-f * 7.0) * (0.55 + 0.45 * sin(uTime * 70.0 + s));
    on *= step(0.02, on);
    float top = (0.16 + 0.42 * h1(s + n * 1.3)) * uPlume.z, len = uPlume.z * (0.10 + 0.13 * h1(s + n)), z = top - aPos.x * len, turn = h1(n + s * 2.0) < 0.5 ? -1.0 : 1.0;
    p = vec3(uTop.xy + uPlume.xy * z * z / max(uPlume.z, 1.0) * 1.1, uLake + z);
    p.xy += right * ((h1(s + n * 2.3) - 0.5) * (2.0 + top * 0.16) + turn * aNormal.x * len * 0.5 + aPos.y * aPos.z * (0.6 + 0.012 * uPlume.z));
    p.z += aNormal.y * len * 0.2;
  } else if (kind > 4.5) {
    // The ashfall: aPos how far down the wind, across it (-1..1) and up (0..1). It hangs from the underside of the column.
    float a = aPos.x * uFall.z, i = aPos.x * float(${FALL_N}) - 0.5, wide = ${ashWide(0).toFixed(2)} + ${(ashWide(1) - ashWide(0)).toFixed(3)} * a;
    int j = int(clamp(i, 0.0, float(${FALL_N - 1})));
    float k = mix(uAsh[j], uAsh[min(j + 1, ${FALL_N - 1})], clamp(i - float(j), 0.0, 1.0));
    float tall = min(18.0 + 0.72 * sqrt(a * uPlume.z / max(uFall.w * 1.1, 0.1)), 96.0);
    p = vec3(uTop.xy + uFall.xy * (a + (h1(s) - 0.5) * 6.0) + vec2(-uFall.y, uFall.x) * aPos.y * wide, tall * (0.16 + 0.70 * aPos.z));
    float near = distance(p.xy, uEyeXY);
    on = smoothstep(0.02, 0.3, k) * smoothstep(wide * 0.6, wide * 1.4, near) * (1.0 - 0.45 * aPos.z); life = k;
    p += vec3(right * vUv.x * wide * 0.95, vUv.y * tall * 0.32);
  } else {
    // A vent: puffs one after another off a crack in the flank.
    float i = aMat.z, T = 6.0 + 4.0 * h1(s); life = fract(uTime / T + i);
    on = uFx.w * smoothstep(0.0, 0.2, uFx.w * 1.6 - h1(s + 4.0));
    size = 0.25 + 1.5 * life * (0.5 + 1.1 * uFx.w);
    p += vec3(uPlume.xy * life * life * 3.4, 0.1 + life * (1.6 + 5.0 * uFx.w));
    p.xy += (vec2(h1(s + i * 7.0), h1(s + i * 11.0)) - 0.5) * life * 0.9;
  }
  if (size > 0.0) { p += vec3(right * vUv.x, vUv.y) * size; vN = vec3(right * vUv.x, vUv.y); }
  else if (kind > 2.5) vN = vec3(0.0, 0.0, 1.0);
  if (kind > 2.5 && kind < 3.5) vUv = vec2(aPos.y, aPos.x);
  vW = p; vK = vec4(kind, life, s + (kind > 0.5 && kind < 1.5 ? aMat.z * 40.0 : 0.0), on * (kind > 0.5 && kind < 1.5 && aMat.z < 0.001 ? 2.0 : 1.0));
  gl_Position = on > 0.004 ? uViewProj * vec4(p.xy - uWc, p.z, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec3 vW, vN;
in vec2 vUv;
in vec4 vK;
uniform vec3 uSun, uSunCol, uSky, uFogCol, uEye;
uniform float uDay, uNight, uMurk, uTime;
out vec4 outColor;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
void main() {
  float d = distance(uEye, vW), clear = exp(-max(0.0, d - 6.0) * uMurk), life = vK.y;
  if (vK.x > 2.5 && vK.x < 3.5) {
    float core = smoothstep(1.0, 0.1, abs(vUv.x)); core *= core;
    outColor = vec4(mix(vec3(0.55, 0.60, 1.0), vec3(1.0), core) * core * vK.w * (1.3 + 2.6 * uNight) * (1.0 - 0.55 * vUv.y) * clear, 0.0);
    return;
  }
  if (vK.x > 1.5 && vK.x < 2.5) {
    // squeezed air: seen edge on, and gone in a few seconds
    // (brightest a little inside its edge, or it's a glass bubble)
    float g = 1.0 - abs(dot(normalize(vN), normalize(uEye - vW))), rim = pow(g, 4.0) * (1.0 - smoothstep(0.72, 1.0, g)) * (0.55 + 0.9 * vnoise(vN.xy * 5.0 + vN.z * 3.0)), a = rim * vK.w * 0.62 * pow(1.0 - life, 1.6) * clear * smoothstep(0.0, 0.03, life);
    outColor = vec4(mix(uSky, vec3(1.0), 0.55) * (0.25 + 0.75 * uDay) * a, a);
    return;
  }
  float r = length(vUv);
  if (vK.x > 4.5) {
    // Streaks of it, falling and leaning, with nothing you could call an edge.
    float fall = fbm(vec2(vUv.x * 5.0 + vK.z * 7.0 + vUv.y * 0.7, vUv.y * 0.9 + uTime * 0.10 + vK.z)), a = smoothstep(1.0, 0.15, abs(vUv.x)) * smoothstep(1.0, 0.35, abs(vUv.y)) * smoothstep(0.18, 0.75, fall) * vK.w * 0.52;
    vec3 c = mix(vec3(0.27, 0.27, 0.28), vec3(0.46, 0.455, 0.45), fall) * mix(vec3(0.8, 0.85, 0.92), uSunCol, 0.6) * (0.10 + 0.90 * uDay);
    c = mix(mix(c, uSky * (0.55 + 0.45 * uDay), (1.0 - exp(-max(0.0, d - 30.0) / 250.0)) * 0.7), uFogCol, 1.0 - clear);
    outColor = vec4(c * a, a);
    return;
  }
  if (vK.w > 1.5) {   // the bomb, still alight
    float g = smoothstep(1.0, 0.3, r);
    outColor = vec4(mix(vec3(1.0, 0.36, 0.08), vec3(1.0, 0.80, 0.42), g) * g * (1.0 + 0.7 * uNight) * clear, g * 0.7);
    return;
  }
  bool slide = vK.x < 0.5, vent = vK.x > 3.5;
  float n = fbm(vUv * 1.7 + vec2(life * 3.0, -life * 2.0) + vK.z * 13.0);
  float a = smoothstep(1.0, 0.30, r + (n - 0.5) * 1.05) * smoothstep(0.0, slide ? 0.02 : 0.06, life) * pow(1.0 - life, slide ? 0.8 : 1.3);
  a *= vent ? (0.35 + 0.4 * vK.w) * min(1.0, vK.w * 2.0) : slide ? 0.94 : 0.62;
  vec3 V = normalize(uEye - vW), pn = normalize(vN * (0.8 + 0.6 * n) + V * sqrt(max(0.0, 1.0 - r * r)) + vec3(0.0, 0.0, (n - 0.5) * 1.3));
  float lit = 0.38 + 0.62 * smoothstep(-0.5, 0.9, dot(pn, uSun));
  vec3 col = vent ? vec3(0.95, 0.96, 0.98) : slide ? mix(vec3(0.30, 0.275, 0.26), vec3(0.74, 0.69, 0.64), smoothstep(0.25, 0.72, n)) : mix(vec3(0.16, 0.15, 0.15), vec3(0.42, 0.39, 0.37), n);
  col *= mix(vec3(0.72, 0.8, 0.92), uSunCol, lit) * lit * (0.28 + 0.82 * uDay);
  // An avalanche is hot where it's just come from under itself.
  if (slide) col += vec3(1.0, 0.30, 0.05) * (0.14 + 1.25 * uNight) * smoothstep(0.42, 0.0, life) * smoothstep(0.62, 0.25, n) * smoothstep(0.7, -0.6, vUv.y);
  col = mix(mix(col, uSky * (0.55 + 0.45 * uDay), (1.0 - exp(-max(0.0, d - 30.0) / 250.0)) * 0.7), uFogCol, 1.0 - clear);
  outColor = vec4(col * a, a);
}`, 'outColor');

const h = (n) => { const v = Math.sin(n * 47.3) * 43758.5453; return v - Math.floor(v); };
/**
 * Everything it draws, as one buffer. `flowAt` is where a run lies; the avalanches take the first three cold ones, since
 * the lava's old channels are the way down, and start above them at the rim. A generator, like the mountains' meshes.
 */
export function* buildEruptionFx(l, coneAt, tier, flowAt) {
  const out = [], SR = l.solidRadius || l.radius, span = SR - l.crater, z = (x, y) => (coneAt(x, y)?.bands || 0) * tier;
  const card = (p, q, s, k, kind) => { for (const c of [0, 1, 2, 0, 2, 3]) out.push(p[0], p[1], p[2], q[0], q[1], q[2], s, c, k, kind); };
  const channels = (l.runs || []).filter((r) => r.cold && !r.lobe).slice(0, 3);
  let seed = 1;
  for (const [ci, run] of channels.entries()) {
    const r0 = l.crater + run.from * span, head = flowAt(l, run, r0 + 0.01), b0 = Math.atan2(head.y - l.y, head.x - l.x), r1 = l.crater + run.reach * span + 7;
    let was = null;
    for (let i = 0; i < STEPS; i++) {
      const k = i / (STEPS - 1), r = l.crater * 1.05 + (r1 - l.crater * 1.05) * k, f = r > r0 ? flowAt(l, run, Math.min(r, l.crater + run.reach * span - 0.02)) : null;
      const b = f ? Math.atan2(f.y - l.y, f.x - l.x) : b0, x = l.x + Math.cos(b) * r, y = l.y + Math.sin(b) * r, w = 1.0 + 3.6 * k;
      const dx = was ? x - was[0] : Math.cos(b), dy = was ? y - was[1] : Math.sin(b), L = Math.hypot(dx, dy) || 1; was = [x, y];
      for (let j = 0; j < WIDE; j++) {
        const s = seed++, off = (h(s) - 0.5) * 2 * w, px = x - dy / L * off, py = y + dx / L * off;
        card([px, py, z(px, py)], [dx / L, dy / L, ci], s, k, 0);
      }
      if (i % 6 === 5) yield;
    }
  }
  for (let i = 0; i < BOMBS; i++) {
    const b = bombOf(l, i), s = b.s, at = [b.x, b.y, z(b.x, b.y)], fly = [b.apex, b.T, b.late];
    for (let k = 1; k < SMOKE; k++) card(at, fly, s, k / SMOKE, 1);
    for (let k = 0; k < DUST; k++) card(at, fly, s, 1.1 + k * 0.1, 1);
    card(at, fly, s, 0, 1);
  }
  yield;
  for (let e = 0; e < SHELL_E; e++) for (let a = 0; a < SHELL_A; a++) {
    const P = (i, j) => [(a + i) / SHELL_A * Math.PI * 2, (e + j) / SHELL_E * 1.45];
    for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) out.push(...P(i, j), 0, 0, 0, 1, 0, 0, 0, 2);
  }
  for (let b = 0; b < BOLTS; b++) {
    // The trunk, jagged, with two forks off it. x is sideways, both in lengths of the bolt.
    const s = 500 + b * 3.3, N = 15, trunk = [[0, 0]];
    for (let i = 1; i <= N; i++) trunk.push([i / N, trunk[i - 1][1] + (h(s + i * 0.31) - 0.5) * 0.17]);
    const forks = [4 + Math.floor(h(s) * 3), 8 + Math.floor(h(s + 0.1) * 4)].map((at, q) => { const f = [trunk[at]]; for (let i = 1; i < 7; i++) f.push([f[i - 1][0] + 0.045, f[i - 1][1] + (q ? -1 : 1) * 0.05 + (h(s + q * 9 + i) - 0.5) * 0.09]); return f; });
    for (const [line, wide] of [[trunk, 0.24], ...forks.map((f) => [f, 0.12])]) for (let i = 0; i + 1 < line.length; i++) {
      const A = line[i], B = line[i + 1], w = (k) => wide * (1 - 0.7 * k / line.length);
      for (const [q, side, k] of [[A, -1, i], [A, 1, i], [B, 1, i + 1], [A, -1, i], [B, 1, i + 1], [B, -1, i + 1]]) out.push(q[0], side, w(k), q[1], 0, 0, s, 0, 0, 3);
    }
  }
  yield;
  for (let i = 0, n = 0; n < VENTS && i < 80; i++) {
    const a = h(i + 700) * Math.PI * 2, r = l.crater * 1.25 + (SR * 0.8 - l.crater) * h(i + 710), x = l.x + Math.cos(a) * r, y = l.y + Math.sin(a) * r, c = coneAt(x, y);
    if (!c || c.id !== l.id || c.part !== 'flank' && c.part != null || Math.min(c.flow ?? 99, c.cold ?? 99) < 1) continue;
    n++; for (let k = 0; k < VENT_PUFFS; k++) card([x, y, c.bands * tier], [0, 0, 0], 700 + i, k / VENT_PUFFS, 4);
  }
  for (let a = 0; a < FALL_A; a++) for (let b = 0; b < FALL_W; b++) for (let c = 0; c < FALL_H; c++) {
    const s = 900 + a * 13 + b * 3.7 + c * 1.9;
    card([(a + h(s)) / FALL_A, ((b + 0.5) / FALL_W * 2 - 1) * 0.85 + (h(s + 0.2) - 0.5) * 0.3, (c + 0.5) / FALL_H], [0, 0, 0], s, 0, 5);
  }
  return { verts: new Float32Array(out), n: out.length / STRIDE };
}

/** What there is to draw for an eruption `e` and a mood `m`: the uniforms, or null when it's nothing. */
export function fxState(e, m) {
  const t = e && e.t >= BUILD ? e.t - BUILD : -1, blast = e && e.t >= 0 && e.kind === 'blast' ? 1 : 0;
  const shock = shockOf(e);
  const slide = SLIDES.map((s) => (blast && t > s ? t - s : -1));
  // The vents never quite stop, and stand up as it gets restless.
  const vents = Math.max(0.16, Math.min(1, (m ? m.unrest : 0) * 1.1), e ? 0.6 * e.power : 0);
  return { t, shock, slide, vents, ash: e ? e.ash : 0 };
}

const NO_FALL = { x: 1, y: 0, reach: 1, lean: 1, k: new Float32Array(FALL_N) };
export function createEruptionFx(gl) {
  const P = layerProgramAsync(gl, VERT, FRAG, 'eruption', AT);
  let U = null, vao = null, of = null, n = 0;
  /** `v` is volcanoFrame's, with `fx` the buffer above. After the column, so the bolts are over it. */
  return function draw(cam, v, cssH, fog) {
    if (!v.fx || !P.ready()) return 0;
    const prog = P.p, s = fxState(v.erupt, v.mood);
    if (!U) U = Object.fromEntries(['uViewProj', 'uWc', 'uTop', 'uPlume', 'uCam', 'uLake', 'uTime', 'uFx', 'uSlide', 'uBombs', 'uFall', 'uAsh', 'uEyeXY', 'uSun', 'uSunCol', 'uSky', 'uFogCol', 'uEye', 'uDay', 'uNight', 'uMurk'].map((k) => [k, gl.getUniformLocation(prog, k)]));
    if (of !== v.fx) {
      of = v.fx; n = of.n;
      vao ||= gl.createVertexArray(); gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, of.verts, gl.STATIC_DRAW);
      for (const [i, size, at] of [[0, 3, 0], [1, 3, 12], [2, 4, 24]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, STRIDE * 4, at); }
    }
    gl.useProgram(prog); applyLinOut(gl, prog);
    const sk = v.sky || fog, sc = v.sunCol || [1, 1, 1];
    gl.uniformMatrix4fv(U.uViewProj, false, mat4f(viewProjMatrix(cam, cssH)));
    gl.uniform2f(U.uWc, v.wcx, v.wcy); gl.uniform3f(U.uTop, v.l.x, v.l.y, v.top);
    gl.uniform4f(U.uPlume, v.lean[0], v.lean[1], v.plumeH || 14, v.plumeW || 6);
    gl.uniform2f(U.uCam, cam.sinh || 0, cam.cosh || 1);
    gl.uniform1f(U.uLake, v.lake); gl.uniform1f(U.uTime, v.now || 0);
    gl.uniform4f(U.uFx, s.t, s.shock, s.ash, s.vents); gl.uniform3f(U.uSlide, s.slide[0], s.slide[1], s.slide[2]);
    gl.uniform1i(U.uBombs, v.erupt ? bombsUp(v.l, v.erupt).reduce((m, b) => m | (1 << b.i), 0) : 0);
    const f = v.fall || NO_FALL;
    gl.uniform4f(U.uFall, f.x, f.y, f.reach, f.lean); gl.uniform1fv(U.uAsh, f.k); gl.uniform2f(U.uEyeXY, v.eye[0], v.eye[1]);
    gl.uniform3f(U.uSun, v.sun[0], v.sun[1], v.sun[2]); gl.uniform3f(U.uSunCol, sc[0], sc[1], sc[2]);
    gl.uniform3f(U.uSky, sk[0], sk[1], sk[2]); gl.uniform3f(U.uFogCol, fog[0], fog[1], fog[2]); gl.uniform3f(U.uEye, v.eye[0], v.eye[1], v.eye[2]);
    gl.uniform1f(U.uDay, v.day); gl.uniform1f(U.uNight, v.night); gl.uniform1f(U.uMurk, v.murk || 0);
    gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, n); gl.bindVertexArray(null);
    return n / 3;
  };
}
declareProgram(VERT, FRAG, AT, { late: true });
