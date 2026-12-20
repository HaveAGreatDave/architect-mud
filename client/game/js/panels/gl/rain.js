// GLASS · RAIN IN THE AIR. Every falling drop you see in GLASS, near and far, drawn in the world after it, so a building
// or an awning in front of you hides the rain behind it and a lit sign shows through the drops in front of it. There is
// no 2-D rain over or under the view (removed 2026-12-15): what's left of rain elsewhere is the beads on a windscreen
// (glass-rain.js) and the far columns under a heavy cell (windshield.js drawRainColumns).
//
// One instanced draw of stateless drops. Each instance is a seed with a place in a box of air that repeats across the
// WORLD, and the vertex shader draws the copy of it nearest the eye. So the rain stays where it is when you turn your
// head, and you walk and drive through it. Three boxes, one inside another, carry the near, middle and far rain
// (RAIN_BOXES); a box's drops fade out before its edge, where they would jump to the other side. Nothing is stepped on
// the CPU, so a held clock draws the same frame.
//
// A drop is a streak along its path past the eye: its fall, the wind, and the eye's own speed, so rain driven into
// comes at you instead of falling straight down.
//
// ⚠ LAID OVER WHAT'S BEHIND IT (premultiplied, its own colour and alpha), DEPTH-TESTED AND NOT WRITTEN. It used to be
// added as light, which is nothing against a pale sky, and that was why the 2-D rain had to stay. The colour is
// shared/precip-look.js's, with the light of the nearest lamps and signs on top. Never thinner on the screen than
// MIN_PX, so the far drops don't shimmer in and out between pixels.
import { viewProjMatrix, eyePos } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';
import { TILE_M } from '../../../../shared/world-scale.js';

const MIN_PX = 1.2;
const M = (m) => m / TILE_M;
// side: the box's, in metres (60 is a multiple of each, which the wind's wrap below relies on). share: of the drops.
// len: the streak against the near box's, because a far drop stands for the many beside it.
export const RAIN_BOXES = Object.freeze([{ side: 12, share: 0.1, len: 1 }, { side: 30, share: 0.34, len: 1.5 }, { side: 60, share: 0.56, len: 2.8 }]);
// speed: how fast a drop falls. shutter: the seconds of its path a streak shows. maxLen: the longest streak at speed.
export const RAIN_AIR = Object.freeze({ speed: M(9), shutter: 0.04, maxLen: M(1.6), size: M(0.007), near: M(0.9) });
export const MAX_DROPS = 20000;
export const RAIN_LAMPS = 8;
export const RAIN_DRY = 6;   // the most rooms the rain keeps out of at once (freelook-view.js OW_DRY_MAX)

const pick = (k) => `(b < 0.5 ? ${k(0)} : b < 1.5 ? ${k(1)} : ${k(2)})`;
const f = (x) => { const s = String(+x.toFixed(6)); return /[.e]/.test(s) ? s : s + '.0'; };
const VERT = `#version 300 es
layout(location = 0) in vec4 aSeed;
layout(location = 1) in float aBox;
uniform mat4 uVP;
uniform vec3 uEye; uniform vec3 uWorld; uniform vec3 uVel;
uniform float uT; uniform float uSize; uniform float uMinW; uniform float uAlpha;
uniform vec2 uWind; uniform vec2 uDrift; uniform vec3 uCol;
uniform vec4 uLamp[${RAIN_LAMPS}]; uniform vec3 uLampC[${RAIN_LAMPS}]; uniform int uLamps;
uniform vec4 uDryA[${RAIN_DRY}]; uniform vec4 uDryB[${RAIN_DRY}]; uniform vec2 uDryC[${RAIN_DRY}]; uniform int uDry;
out vec2 vQ; out vec4 vC;
void main() {
  int c = gl_VertexID;
  float along = (c == 1 || c == 4 || c == 5) ? 1.0 : 0.0, side = (c == 2 || c == 3 || c == 5) ? 1.0 : -1.0;
  vec4 s = aSeed; float b = aBox;
  float B = ${pick((i) => f(M(RAIN_BOXES[i].side)))}, stretch = ${pick((i) => f(RAIN_BOXES[i].len))};
  float sp = ${f(RAIN_AIR.speed)} * (0.85 + 0.3 * s.w);
  // where the drop is in its box, less where the eye is in it, wrapped to the copy nearest the eye
  vec3 at = s.xyz * B + vec3(uDrift, -uT * sp);
  vec3 rel = mod(at - uWorld + 0.5 * B, B) - 0.5 * B;
  vec3 head = uEye + rel;
  float de = max(length(rel), 1e-4);
  vec3 toEye = -rel / de;
  vec3 path = (vec3(uWind, -sp) - uVel) * ${f(RAIN_AIR.shutter)} * stretch;
  float len = max(length(path), 1e-5);
  vec3 dir = -path / len;
  len = min(len, ${f(RAIN_AIR.maxLen)} * stretch);
  float w = max(uSize, de * uMinW);
  vec3 sv = normalize(cross(dir, toEye) + vec3(1e-5, 0.0, 0.0));
  vec3 p = head + dir * len * along + sv * side * w * 0.5;
  vQ = vec2(along, side);
  // gone before the box's edge, right in front of the eye, and under the ground
  float a = uAlpha * smoothstep(${f(RAIN_AIR.near)}, ${f(RAIN_AIR.near * 2.5)}, de) * (1.0 - smoothstep(0.34 * B, 0.49 * B, de)) * step(0.0, head.z);
  a *= 0.65 + 0.35 * s.w;
  // and none inside the rooms you're in (owDryRooms): A is centre and floor to ceiling, B the axis across and into the
  // room with their half-lengths, C the second axis
  for (int i = 0; i < ${RAIN_DRY}; i++) {
    if (i >= uDry) break;
    vec2 q = head.xy - uDryA[i].xy;
    if (head.z > uDryA[i].z && head.z < uDryA[i].w && abs(dot(q, uDryB[i].xy)) < uDryB[i].z && abs(dot(q, uDryC[i])) < uDryB[i].w) a = 0.0;
  }
  vec3 lit = vec3(0.0);
  for (int i = 0; i < ${RAIN_LAMPS}; i++) {
    if (i >= uLamps) break;
    float q = max(0.0, 1.0 - distance(head, uLamp[i].xyz) / uLamp[i].w);
    lit += uLampC[i] * q * q;
  }
  vC = vec4(uCol + lit, a);
  gl_Position = a > 0.003 ? uVP * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 vQ; in vec4 vC; out vec4 o;
void main() {
  // solid at the head and down its middle, faint at the tail
  float a = vC.a * exp(-2.0 * vQ.y * vQ.y) * (1.0 - 0.85 * vQ.x);
  o = vec4(vC.rgb * a, a);
}`;

// Seeds for the most that ever fall, the same every frame and every client. The boxes are dealt through the list, so
// the first n of it is a lighter shower with the same near, middle and far in it.
export function rainSeeds(n) {
  const out = new Float32Array(n * 5);
  let a = 0x2545f491;
  const r = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 4; k++) out[i * 5 + k] = r();
    const u = r();
    out[i * 5 + 4] = u < RAIN_BOXES[0].share ? 0 : u < RAIN_BOXES[0].share + RAIN_BOXES[1].share ? 1 : 2;
  }
  return out;
}
export const rainCount = (rate) => (rate > 0.01 ? Math.round(MAX_DROPS * Math.min(1, 0.2 + 0.8 * rate)) : 0);

export function createRainLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'rain');
  const U = (n) => gl.getUniformLocation(prog, n);
  const loc = { dryA: U('uDryA'), dryB: U('uDryB'), dryC: U('uDryC'), dry: U('uDry'), vp: U('uVP'), eye: U('uEye'), world: U('uWorld'), vel: U('uVel'), t: U('uT'), size: U('uSize'), minW: U('uMinW'), alpha: U('uAlpha'),
    wind: U('uWind'), drift: U('uDrift'), col: U('uCol'), lamp: U('uLamp'), lampC: U('uLampC'), lamps: U('uLamps') };
  const vao = gl.createVertexArray(), buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, rainSeeds(MAX_DROPS), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 20, 0); gl.vertexAttribDivisor(0, 1);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 20, 16); gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);
  const LP = new Float32Array(RAIN_LAMPS * 4), LC = new Float32Array(RAIN_LAMPS * 3);
  const DA = new Float32Array(RAIN_DRY * 4), DB = new Float32Array(RAIN_DRY * 4), DC = new Float32Array(RAIN_DRY * 2);
  const WRAP = M(60), wrap = (x) => ((x % WRAP) + WRAP) % WRAP;
  // the eye's speed, from where it was last frame
  let last = null, vel = [0, 0, 0];
  // `cam` the frame's camera, `H` its height in the pixels the camera's focal length is in (CSS), `rate` how hard it's
  // raining (0-1), `now` seconds, `col` the drops' colour (linear), `alpha` how solid they are, `wind` [x, y] tiles a
  // second, `world` [x, y] the world position of the camera frame's origin, `lights` world.js's, in the camera's frame.
  // Returns the drops drawn.
  function draw(cam, H, { rate = 0, now = 0, col = [0.4, 0.5, 0.6], alpha = 0.5, wind = [0, 0], world = [0, 0], lights = null, lampGain = 0, dry = null } = {}) {
    const n = rainCount(rate);
    if (!n || !cam || !(cam.depth > 0)) { last = null; return 0; }
    const eye = eyePos(cam), tanY = (H / 2) / cam.depth, t = now % 3600;
    const abs = [world[0] + eye[0], world[1] + eye[1], eye[2]];
    const dt = last ? now - last.now : 0;
    // a second paint of the same moment keeps the speed it had; a jump (a cut, a lift, a held tab) is no speed
    if (!last || dt < 0 || dt > 0.25) vel = [0, 0, 0];
    else if (dt > 0.001) {
      const v = abs.map((x, i) => (x - last.abs[i]) / dt), cut = Math.hypot(v[0], v[1], v[2]) > M(250);
      vel = cut ? [0, 0, 0] : vel.map((x, i) => x + (v[i] - x) * Math.min(1, dt * 12));
    }
    if (!last || dt > 0.001 || dt < 0) last = { now, abs };
    let k = 0;
    if (lights && lampGain > 0) for (const L of lights) {
      if (k >= RAIN_LAMPS) break;
      const c = L.lamp || L.rgbRaw;
      if (!c || !(c[0] + c[1] + c[2] > 0.01)) continue;
      LP.set([L.p[0], L.p[1], L.p[2], Math.max(0.05, L.r || 0.3)], k * 4);
      LC.set([c[0] * lampGain, c[1] * lampGain, c[2] * lampGain], k * 3);
      k++;
    }
    gl.useProgram(prog);
    gl.uniformMatrix4fv(loc.vp, false, new Float32Array(viewProjMatrix(cam, H)));
    gl.uniform3f(loc.eye, eye[0], eye[1], eye[2]);
    gl.uniform3f(loc.world, wrap(abs[0]), wrap(abs[1]), abs[2]);
    gl.uniform3f(loc.vel, vel[0], vel[1], vel[2]);
    gl.uniform1f(loc.t, t); gl.uniform1f(loc.size, RAIN_AIR.size);
    gl.uniform1f(loc.minW, (MIN_PX * 2 * tanY) / Math.max(1, H));
    gl.uniform1f(loc.alpha, alpha);
    gl.uniform2f(loc.wind, wind[0], wind[1]); gl.uniform2f(loc.drift, wrap(wind[0] * t), wrap(wind[1] * t));
    gl.uniform3f(loc.col, col[0], col[1], col[2]);
    gl.uniform4fv(loc.lamp, LP); gl.uniform3fv(loc.lampC, LC); gl.uniform1i(loc.lamps, k);
    let nd = 0;
    if (dry) for (const b of dry) {
      if (nd >= RAIN_DRY) break;
      DA.set([b[0], b[1], b[2], b[3]], nd * 4); DB.set([b[4], b[5], b[6], b[9]], nd * 4); DC.set([b[7], b[8]], nd * 2);
      nd++;
    }
    gl.uniform4fv(loc.dryA, DA); gl.uniform4fv(loc.dryB, DB); gl.uniform2fv(loc.dryC, DC); gl.uniform1i(loc.dry, nd);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n); gl.bindVertexArray(null);
    gl.depthMask(true);
    return n;
  }
  function dispose() { gl.deleteVertexArray(vao); gl.deleteBuffer(buf); }
  return { draw, dispose };
}

declareProgram(VERT, FRAG);
