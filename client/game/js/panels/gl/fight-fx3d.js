// GLASS · FIGHT FX IN THE WORLD (docs/proposals/fight-fx-3d.md). The blood, grime, smoke, sparks, flashes, rings and
// tracers a blow throws, standing in the street on its depth buffer, so a parked van between you and the fight hides
// them. What each is, when and where is planned in panels/fight-fx3d.js; this draws them at a time.
//
// Stateless, like the ballpark's spectacle (gl/spectacle.js): no vertex data at all. Each record is one instanced draw
// of six vertices a particle, and the vertex shader rolls each particle's way off a hash of its instance and the
// record's seed and works out where it is at the frame's age, so a frame drawn twice, late or on the worker is the
// same frame. A streak is stretched from where its particle was a moment ago to where it is, facing the eye; a blob is
// a disc facing the eye that grows; a ring is a disc drawn as its rim; a tracer runs from the muzzle to where it went.
// Blood and dust that come down stop on the ground and lie there flat as their streak shortens to a fleck.
//
// Matter first, blended over and darkened by the night (`amb`), then light, added and depth-tested and not written,
// with its brightness as coverage as the lightning's is (gl/bolts.js), so it shows over open sky on this canvas.
import { viewProjMatrix, eyePos } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';
import { KINDS } from '../fight-fx3d.js';
import { TILE_M } from '../../../../shared/world-scale.js';
import { linRgb } from './colour.js';

// how thin a particle may get on the screen, in pixels: a fleck across the street still reads
const MIN_PX = 1.5;
const T = 1 / TILE_M;   // metres to tiles

const VERT = `#version 300 es
precision highp float; precision highp int;
uniform mat4 uVP;
uniform vec3 uEye, uAt, uDir, uTo;
uniform int uMode, uSeed;
uniform float uTau, uV, uDrag, uG, uLife, uW, uStreak, uSpread, uGrow, uMinW, uGround, uGlow, uA, uAdd;
uniform vec3 uCol, uHot;
out vec3 vCol; out vec2 vQ; out float vA;
uint hsh(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float rnd(uint k) { return float(hsh(uint(gl_InstanceID) * 8u + k + uint(uSeed) * 2654435761u) & 0xffffffu) / 16777216.0; }
vec3 wayAt(vec3 d, float sp, float t) {
  float ex = exp(-uDrag * t);
  float along = uV * sp * (1.0 - ex) / uDrag, fall = uG * (t / uDrag - (1.0 - ex) / (uDrag * uDrag));
  vec3 p = uAt + d * along - vec3(0.0, 0.0, fall);
  p.z = max(p.z, uGround + 0.0004);
  return p;
}
void main() {
  int c = gl_VertexID;
  float along = (c == 1 || c == 4 || c == 5) ? 1.0 : 0.0, side = (c == 2 || c == 3 || c == 5) ? 1.0 : -1.0;
  // this particle's roll: a direction round uDir, its speed and its life
  float z = rnd(0u) * 2.0 - 1.0, a = rnd(1u) * 6.2831853, s = sqrt(max(0.0, 1.0 - z * z));
  vec3 rv = vec3(s * cos(a), s * sin(a), z);
  vec3 d = normalize(mix(uDir, rv, uSpread) + uDir * 1e-3);
  float sp = 0.45 + 0.75 * rnd(2u), life = uLife * (0.55 + 0.45 * rnd(3u)), tint = 0.75 + 0.5 * rnd(4u);
  if (uMode == 1 || uMode == 2) life = uLife * (uMode == 2 ? 1.0 : 0.7 + 0.3 * rnd(3u));
  float u = uTau / life;
  if (uTau < 0.0 || u > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vQ = vec2(0.0); vA = 0.0; return; }
  vec3 head, tail;
  if (uMode == 3) {
    // the tracer: its head out to the far end in the first part of its life, its tail after it
    head = mix(uAt, uTo, clamp(uTau / (uLife * 0.6), 0.0, 1.0));
    tail = mix(uAt, uTo, clamp((uTau - uStreak) / (uLife * 0.6), 0.0, 1.0));
  } else {
    head = wayAt(d, sp, uTau);
    tail = wayAt(d, sp, max(0.0, uTau - uStreak));
  }
  float fade = 1.0 - u;
  vec3 p;
  if (uMode == 0 || uMode == 3) {
    // a quad from the tail to the head, facing the eye, running a half-width past either end
    vec3 ax = head - tail; float len = length(ax);
    vec3 toEye = normalize(uEye - head), dir = len > 1e-6 ? ax / len : vec3(0.0, 0.0, 1.0);
    vec3 sv = cross(dir, toEye); float sl = length(sv);
    sv = sl > 1e-5 ? sv / sl : normalize(cross(vec3(0.0, 0.0, 1.0), toEye) + vec3(1e-4, 0.0, 0.0));
    float w = max(uW * (uAdd > 0.5 ? 0.6 + 0.4 * fade : 1.0), distance(uEye, head) * uMinW);
    p = mix(tail - dir * w * 0.5, head + dir * w * 0.5, along) + sv * side * w * 0.5;
    vQ = vec2(along, side);
  } else {
    // a disc facing the eye, wider as it goes
    vec3 toEye = normalize(uEye - head);
    vec3 rt = cross(toEye, vec3(0.0, 0.0, 1.0)); float rl = length(rt);
    rt = rl > 1e-4 ? rt / rl : vec3(1.0, 0.0, 0.0);
    vec3 up = cross(rt, toEye);
    float grow = uMode == 2 ? 0.25 + 0.75 * sqrt(u) : 1.0 + uGrow * u;
    float r = max(uW * 0.5 * grow * (0.8 + 0.4 * rnd(5u)), distance(uEye, head) * uMinW);
    vec2 q = vec2(along * 2.0 - 1.0, side);
    p = head + (rt * q.x + up * q.y) * r;
    vQ = q;
  }
  if (uAdd > 0.5) {
    vCol = mix(uHot, uCol, smoothstep(0.0, 0.35, u)) * uGlow * tint;
    vA = uMode == 1 ? fade : fade * fade;
  } else {
    vCol = uCol * tint;
    // a blob comes in over its first tenth and thins as it spreads; a fleck holds, then goes
    vA = uMode == 1 ? uA * smoothstep(0.0, 0.1, u) * fade : smoothstep(1.0, 0.7, u);
  }
  gl_Position = uVP * vec4(p, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float; precision highp int;
uniform int uMode; uniform float uAdd, uAmb;
in vec3 vCol; in vec2 vQ; in float vA; out vec4 o;
void main() {
  float a;
  if (uMode == 0 || uMode == 3) a = uAdd > 0.5 ? exp(-3.2 * vQ.y * vQ.y) * mix(0.3, 1.0, vQ.x) : smoothstep(1.0, 0.55, abs(vQ.y));
  else if (uMode == 1) { float r2 = dot(vQ, vQ); if (r2 > 1.0) discard; a = 1.0 - r2; a *= a; }
  else { float r = length(vQ); if (r > 1.0) discard; float e = (r - 0.84) / 0.09; a = exp(-e * e); }
  a *= vA;
  if (uAdd > 0.5) { vec3 c = vCol * a; o = vec4(c, min(1.0, max(c.r, max(c.g, c.b)))); }
  else o = vec4(vCol * uAmb * a, a);
}`;

const NAMES = ['uVP', 'uEye', 'uAt', 'uDir', 'uTo', 'uMode', 'uSeed', 'uTau', 'uV', 'uDrag', 'uG', 'uLife', 'uW', 'uStreak', 'uSpread',
  'uGrow', 'uMinW', 'uGround', 'uGlow', 'uA', 'uAdd', 'uCol', 'uHot', 'uAmb'];

export function createFightFxLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'fightfx');
  const U = {};
  for (const n of NAMES) U[n] = gl.getUniformLocation(prog, n);
  const vao = gl.createVertexArray();
  const colOf = new Map();   // the kinds' colours, linear or not, worked out once
  const col = (K, key, lin) => {
    const id = K[key] + (lin ? 'L' : '');
    let c = colOf.get(id);
    if (!c) { c = new Float32Array(lin ? linRgb(K[key]) : K[key]); colOf.set(id, c); }
    return c;
  };

  // `list`: the records in the camera's frame (panels/fight-fx3d.js fx3dSink). `H` the canvas height in the pixels the
  // camera's focal length is in. `o.now` epoch ms (the frame's age is read off it), `o.amb` how lit matter is (1 by
  // day), `o.lin` colours to linear, `o.gain` the tune's share of particles. Returns the particles drawn.
  function draw(cam, H, list, o = {}) {
    if (globalThis.__fightFx) globalThis.__fightFx.asked = (globalThis.__fightFx.asked || 0) + 1;
    if (!list || !list.length || !cam || !(cam.depth > 0)) return 0;
    const now = o.now ?? ((performance.timeOrigin || 0) + performance.now());
    const eye = eyePos(cam), minW = (MIN_PX * 2 * ((H / 2) / cam.depth)) / Math.max(1, H), gain = o.gain ?? 1;
    let parts = 0, set = false;
    for (let pass = 0; pass < 2; pass++) {
      for (const r of list) {
        const K = KINDS[r.k];
        if (!K || K.add !== pass) continue;
        // `age`, seconds, holds a record at one moment (a still, a test); otherwise its age is the clock's
        const tau = r.age != null ? r.age : (now - r.t) / 1000;
        if (tau < 0 || tau > K.life) continue;
        const n = Math.max(1, Math.round(K.n * (r.n ?? 1) * (K.n > 1 ? gain : 1)));
        if (!set) {
          set = true;
          gl.useProgram(prog);
          gl.uniformMatrix4fv(U.uVP, false, new Float32Array(viewProjMatrix(cam, H)));
          gl.uniform3f(U.uEye, eye[0], eye[1], eye[2]);
          gl.uniform1f(U.uMinW, minW);
          gl.uniform1f(U.uAmb, Math.max(0.08, Math.min(1, o.amb ?? 1)));
          gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND);
          gl.bindVertexArray(vao);
        }
        if (pass === 0) gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); else gl.blendFunc(gl.ONE, gl.ONE);
        const s = r.s ?? 1, d = r.d || [0, 0, 1], to = r.to || r.p;
        gl.uniform3f(U.uAt, r.p[0], r.p[1], r.p[2]);
        gl.uniform3f(U.uDir, d[0], d[1], d[2]);
        gl.uniform3f(U.uTo, to[0], to[1], to[2]);
        gl.uniform1i(U.uMode, K.mode); gl.uniform1i(U.uSeed, r.seed | 0);
        gl.uniform1f(U.uTau, tau); gl.uniform1f(U.uV, K.v * s * T); gl.uniform1f(U.uDrag, K.drag || 1); gl.uniform1f(U.uG, K.g * T);
        gl.uniform1f(U.uLife, K.life); gl.uniform1f(U.uW, K.w * s * T); gl.uniform1f(U.uStreak, K.streak || 0);
        gl.uniform1f(U.uSpread, K.spread || 0); gl.uniform1f(U.uGrow, K.grow || 0); gl.uniform1f(U.uGround, r.g ?? -1e3);
        gl.uniform1f(U.uGlow, K.glow || 1); gl.uniform1f(U.uA, K.a ?? 1); gl.uniform1f(U.uAdd, K.add);
        gl.uniform3fv(U.uCol, col(K, 'col', o.lin)); gl.uniform3fv(U.uHot, col(K, K.hot ? 'hot' : 'col', o.lin));
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
        parts += n;
      }
    }
    if (set) { gl.bindVertexArray(null); gl.depthMask(true); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }
    // a test's count (`globalThis.__fightFx = {}`): draws asked, records handed and particles drawn
    const D = globalThis.__fightFx;
    if (D) { D.calls = (D.calls || 0) + 1; D.recs = (D.recs || 0) + list.length; D.parts = (D.parts || 0) + parts; }
    return parts;
  }
  function dispose() { gl.deleteVertexArray(vao); gl.deleteProgram(prog); }
  return { draw, dispose };
}

declareProgram(VERT, FRAG);
