// ROOM · AN ACTION SCENE'S PARTICLES. Muzzle flashes, tracers, blood, breaking glass, blasts, flames and smoke on a set
// (client/shared/stage-action.js FX_KINDS says what each kind is), standing in the room on its depth buffer, so a desk
// between the camera and a fire hides the foot of it.
//
// Stateless, as the street's fight effects are (gl/fight-fx3d.js): no vertex data at all. A record is one instanced draw
// of six vertices a particle. The vertex shader rolls each particle off a hash of its instance and the record's seed
// and works out where it is at the record's age, so the Studio's scrub bar, a thumbnail and the TV all draw one picture.
//
// The look is the house's: a puff is a lump with an ink line round it and two flat tones, never an airbrushed cloud. A
// fireball goes through its colours in bands as it cools. The room's shader tone-maps as it writes, so this does too.
//
// Records come in a set's own metres [u, v, y] and are drawn in the room's [x, y, z] = [u, y, v] (set-mesh.js SET_FRAME).
import { declareProgram, layerProgram } from './programs.js';
import { ACES_GLSL } from './core/glsl/tone.js';
import { FX_KINDS } from '../../../../shared/stage-action.js';

const VERT = `#version 300 es
precision highp float; precision highp int;
uniform mat4 uVP;
uniform vec3 uEye, uAt, uDir, uTo;
uniform int uLook, uSeed;
uniform float uTau, uV, uDrag, uG, uLife, uW, uStreak, uSpread, uGrow, uMinW, uGround, uBase, uLoop, uLies, uFlat;
out vec2 vQ; out float vU; out float vTint; out float vRnd; flat out vec3 vN; out vec3 vWay;
uint hsh(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
uint gCyc;
float rnd(uint k) { return float(hsh(uint(gl_InstanceID) * 16u + k + uint(uSeed) * 2654435761u + gCyc * 40503u) & 0xffffffu) / 16777216.0; }
vec3 wayAt(vec3 o, vec3 d, float sp, float t) {
  float ex = exp(-uDrag * t);
  float along = uV * sp * (1.0 - ex) / uDrag, fall = uG * (t / uDrag - (1.0 - ex) / (uDrag * uDrag));
  return o + d * along - vec3(0.0, fall, 0.0);
}
vec3 turn(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }
void main() {
  int c = gl_VertexID;
  float along = (c == 1 || c == 4 || c == 5) ? 1.0 : 0.0, side = (c == 2 || c == 3 || c == 5) ? 1.0 : -1.0;
  gCyc = 0u;
  vN = vec3(0.0, 1.0, 0.0); vWay = vec3(0.0); vTint = 1.0; vRnd = rnd(7u);
  float tau = uTau, life = uLife * (uLook == 2 || uLook == 3 || uLook == 6 ? 1.0 : 0.6 + 0.4 * rnd(3u)), born = 1.0;
  if (uLoop > 0.5 && uLook != 6) {
    // it comes round again as long as the fire does, somewhere else and another size each time
    float t = uTau / life + rnd(6u);
    born = uTau - fract(t) * life;   // before 0 it hadn't been lit yet
    gCyc = uint(max(0.0, floor(t))); tau = fract(t) * life; vRnd = rnd(7u);
  }
  float u = tau / life;
  bool flown = uTau < 0.0 || (uLoop > 0.5 ? (born < 0.0 && uLook != 6) : (u > 1.0 && uLies < 0.5));
  if (flown) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = vec2(0.0); vU = 1.0; return; }
  float z = rnd(0u) * 2.0 - 1.0, a = rnd(1u) * 6.2831853, s = sqrt(max(0.0, 1.0 - z * z));
  vec3 rv = vec3(s * cos(a), z, s * sin(a));
  vec3 d = normalize(mix(uDir, rv, uSpread) + uDir * 1e-3);
  float sp = 0.45 + 0.75 * rnd(2u);
  vTint = 0.82 + 0.36 * rnd(4u);
  vec3 o = uAt + (uBase > 0.0 ? vec3(cos(rnd(8u) * 6.2831853), uLoop > 0.5 ? 0.06 : (rnd(9u) - 0.5) * 1.2, sin(rnd(8u) * 6.2831853)) * uBase * sqrt(rnd(10u)) : vec3(0.0));
  vec3 p; vec2 q = vec2(along * 2.0 - 1.0, side);
  vU = clamp(u, 0.0, 1.0);
  if (uLook == 3) {
    vec3 head = mix(uAt, uTo, clamp(uTau / (uLife * 0.6), 0.0, 1.0)), tail = mix(uAt, uTo, clamp((uTau - uStreak) / (uLife * 0.6), 0.0, 1.0));
    vec3 ax = head - tail; float len = length(ax);
    vec3 toEye = normalize(uEye - head), dir = len > 1e-6 ? ax / len : vec3(0.0, 1.0, 0.0), sv = normalize(cross(dir, toEye) + vec3(1e-5, 0.0, 0.0));
    float w = max(uW, distance(uEye, head) * uMinW);
    p = mix(tail, head, along) + sv * side * w * 0.5; vQ = vec2(along, side);
  } else if (uLook == 6) {
    // a pool on the floor, creeping outward
    float r = uW * (1.0 - exp(-uTau / (uLife * 0.35))) * 0.5;
    p = vec3(uAt.x, uGround + 0.006, uAt.z) + vec3(q.x, 0.0, q.y) * r; vQ = q;
  } else {
    vec3 head = wayAt(o, d, sp, tau), tail = wayAt(o, d, sp, max(0.0, tau - uStreak));
    // what falls stays where it fell
    float down = 0.0;
    if (uG > 0.5) { float g = uGround + 0.004 + 0.003 * vRnd; if (head.y < g) { down = 1.0; head.y = g; } tail.y = max(tail.y, g); }
    if (uLook == 0) {
      vec3 ax = head - tail; float len = length(ax);
      vec3 toEye = normalize(uEye - head), dir = len > 1e-5 ? ax / len : normalize(vec3(cos(a), 0.0, sin(a)));
      vec3 sv = cross(dir, toEye); float sl = length(sv); sv = sl > 1e-4 ? sv / sl : vec3(1.0, 0.0, 0.0);
      float w = max(uW * (0.6 + 0.8 * rnd(5u)), distance(uEye, head) * uMinW), run = 0.5;
      // a drop on the floor is a flat splash
      if (down > 0.5) { dir = normalize(vec3(cos(a), 0.0, sin(a))); sv = vec3(-dir.z, 0.0, dir.x); w *= 1.5; run = 0.9; tail = head; }
      p = mix(tail - dir * w * run, head + dir * w * run, along) + sv * side * w * 0.5; vQ = vec2(along, side);
    } else if (uLook == 4) {
      // a shard: a flat chip turning over, a different shape each, lying down where it lands
      vec3 k = normalize(vec3(rnd(11u) - 0.5, rnd(12u) - 0.5, rnd(13u) - 0.5) + 1e-3), e1 = normalize(cross(k, vec3(0.31, 0.77, 0.55))), e2 = cross(k, e1);
      float w = uW * (0.35 + 1.0 * rnd(5u) * rnd(5u)), ang = (3.0 + 11.0 * rnd(14u)) * tau * (uFlat > 0.5 ? 0.35 : 1.0);
      vec3 ax = normalize(vec3(rnd(12u) - 0.5, rnd(13u) - 0.5, rnd(11u) - 0.5) + 1e-3);
      if (down > 0.5) { e1 = vec3(cos(a), 0.0, sin(a)); e2 = vec3(-sin(a), 0.0, cos(a)); } else { e1 = turn(e1, ax, ang); e2 = turn(e2, ax, ang); }
      vec2 j = uFlat > 0.5 ? q * vec2(1.0, 0.7) : q * vec2(0.45 + 0.55 * rnd(uint(c == 4 ? 1 : c == 3 ? 2 : c) + 20u), 0.45 + 0.55 * rnd(uint(c == 4 ? 1 : c == 3 ? 2 : c) + 26u));
      if (uFlat < 0.5 && q.x < 0.0 && q.y > 0.0 && vRnd < 0.6) j = vec2(-0.2, -0.1);   // most are three-cornered
      p = head + (e1 * j.x + e2 * j.y) * w; vN = normalize(cross(e1, e2)); vQ = q;
    } else {
      vec3 toEye = normalize(uEye - head), rt = normalize(cross(vec3(0.0, 1.0, 0.0), toEye) + vec3(1e-4, 0.0, 0.0)), up = cross(toEye, rt);
      if (uLook == 5) {
        // a tongue of flame, standing up off its foot and narrowing as it goes
        float w = uW * (0.6 + 0.8 * rnd(5u)) * (0.35 + 0.65 * smoothstep(0.0, 0.18, u)) * (1.0 + uGrow * u);
        p = head + rt * q.x * w * 0.5 + vec3(0.0, 1.0, 0.0) * (q.y * 0.5 + 0.35) * w * 1.7; vQ = q;
      } else {
        float grow = uLook == 2 ? 0.25 + 0.75 * sqrt(u) : 1.0 + uGrow * (1.0 - exp(-2.2 * u));
        float r = max(uW * 0.5 * grow * (uLook == 2 ? 1.0 : 0.7 + 0.6 * rnd(5u)), distance(uEye, head) * uMinW);
        // round the way it's lit, not the way it's facing: the shading turns with the camera, the light doesn't
        p = head + (rt * q.x + up * q.y) * r; vQ = q; vN = up; vWay = rt;
      }
    }
  }
  gl_Position = uVP * vec4(p, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float; precision highp int;
uniform int uLook;
uniform float uAdd, uA, uGlow, uFiery, uSoft, uLate, uGlassy, uTau, uLife, uFade;
uniform vec3 uCol, uHot, uAmb;
in vec2 vQ; in float vU; in float vTint; in float vRnd; flat in vec3 vN; in vec3 vWay; out vec4 o;
float h2(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
// as the room's own shader finishes a colour
${ACES_GLSL}
vec3 fin(vec3 c) { return pow(aces(max(c, 0.0)), vec3(1.0 / 2.2)); }
vec3 heat(float h) {
  return h > 0.82 ? vec3(6.0, 5.2, 3.2) : h > 0.62 ? vec3(4.4, 2.6, 0.5) : h > 0.42 ? vec3(2.6, 0.85, 0.07) : h > 0.27 ? vec3(0.75, 0.13, 0.02) : vec3(-1.0);
}
void main() {
  if (uAdd > 0.5) {
    float a;
    if (uLook == 2) { float r = length(vQ); if (r > 1.0) discard; float e = (r - 0.86) / 0.07; a = exp(-e * e) * (1.0 - vU) * (1.0 - vU); }
    else a = exp(-3.0 * vQ.y * vQ.y) * mix(0.35, 1.0, vQ.x) * (uLook == 3 ? 1.0 - vU : (1.0 - vU) * (1.0 - vU));
    vec3 c = mix(uHot, uCol, smoothstep(0.0, 0.4, vU)) * uGlow * vTint;
    o = vec4(fin(c) * a * uFade, 1.0); return;
  }
  vec3 c; float a = 1.0;
  if (uLook == 1) {
    // a lump: an outline of three waves, a line round it, a lit side and a shaded one
    float r = length(vQ), an = atan(vQ.y, vQ.x), k = vRnd * 6.2831853;
    float edge = 0.86 + 0.07 * sin(an * 3.0 + k) + 0.05 * sin(an * 5.0 + k * 2.3) + 0.03 * sin(an * 8.0 - k * 1.7);
    if (r > edge) discard;
    float nz = sqrt(max(0.0, 1.0 - r * r)), lit = dot(vec3(vQ, nz), normalize(vec3(-0.42, 0.74, 0.52)));
    float lump = vn(vQ * 2.6 + vRnd * 37.0), eat = smoothstep(uFiery > 0.5 ? 0.62 : 0.45, 1.0, vU);
    // it goes by being eaten away, not by fading
    if (uSoft < 0.5 && lump * 0.75 + nz * 0.25 < eat) discard;
    float tone = lit + (lump - 0.5) * 0.7 > 0.3 ? 1.0 : 0.6;
    float w = clamp(fwidth(r) * 2.2, 0.03, 0.12);
    bool ink = uSoft < 0.5 && (r > edge - w || lump * 0.75 + nz * 0.25 < eat + 0.045 * step(0.001, eat));
    c = uCol * vTint * tone * uAmb;
    if (uFiery > 0.5) {
      vec3 f = heat(1.06 - vU * 1.35 + (tone - 0.8) * 0.42 + (lump - 0.5) * 0.3);
      if (f.x > 0.0) c = f; else c += vec3(0.05, 0.016, 0.004) * (1.0 - vU);
    }
    if (ink) c *= 0.12;
    if (uSoft > 0.5) a = uA * smoothstep(0.0, 0.12, vU) * (1.0 - smoothstep(0.45, 1.0, vU)) * smoothstep(edge, edge - 0.35, r) * (0.7 + 0.5 * lump);
    else if (uLate > 0.0) a = smoothstep(0.0, 0.08, vU);
  } else if (uLook == 4) {
    float lit = abs(dot(vN, normalize(vec3(-0.35, 0.8, 0.45))));
    c = uCol * vTint * (lit > 0.55 ? 1.0 : 0.55) * uAmb;
    if (uGlassy > 0.5) { c = lit > 0.86 ? vec3(1.5) * max(uAmb, vec3(0.35)) : c; a = lit > 0.86 ? 0.95 : 0.62; }
    if (max(abs(vQ.x), abs(vQ.y)) > 0.86 && uGlassy < 0.5) c *= 0.3;
  } else if (uLook == 5) {
    // the tongue: a teardrop that licks to one side, three flat colours from its heart out
    float y = vQ.y * 0.5 + 0.5, sway = 0.34 * sin(y * 4.2 + vRnd * 40.0 + uTau * 6.0) * y, x = (vQ.x - sway) / (0.92 * pow(max(0.0, 1.0 - y), 0.62) * smoothstep(-0.06, 0.2, y) + 1e-3);
    float ax = abs(x) + 0.28 * (vn(vec2(vQ.x * 3.0, y * 3.5 - uTau * 2.6) + vRnd * 19.0) - 0.5);
    if (ax > 1.0 || vU > 0.96) discard;
    float h = (1.0 - ax) * 0.75 + (1.0 - y) * 0.5 - vU * 0.55;
    c = h > 0.56 ? vec3(4.6, 3.3, 1.0) : h > 0.24 ? vec3(3.4, 1.35, 0.1) : vec3(1.7, 0.3, 0.02);
  } else if (uLook == 6) {
    float an = atan(vQ.y, vQ.x), k = vRnd * 6.2831853, r = length(vQ), edge = 0.84 + 0.08 * sin(an * 3.0 + k) + 0.05 * sin(an * 7.0 + k * 3.1);
    if (r > edge) discard;
    c = uCol * uAmb * (r > edge - 0.08 ? 0.55 : 1.0) + vec3(0.10) * uAmb * step(0.972, vn(vQ * 4.0 + 3.0)); a = 0.94;
  } else {
    if (abs(vQ.y) > 0.95) discard;
    c = uCol * vTint * max(uAmb, vec3(0.16)); a = smoothstep(1.0, 0.55, abs(vQ.y));
    c *= abs(vQ.y) > 0.62 ? 0.6 : 1.0;
  }
  a *= uFade;
  o = vec4(fin(c) * a, a);
}`;
const NAMES = ['uVP', 'uEye', 'uAt', 'uDir', 'uTo', 'uLook', 'uSeed', 'uTau', 'uV', 'uDrag', 'uG', 'uLife', 'uW', 'uStreak', 'uSpread', 'uGrow', 'uMinW', 'uGround',
  'uBase', 'uLoop', 'uLies', 'uFlat', 'uAdd', 'uA', 'uGlow', 'uFiery', 'uSoft', 'uLate', 'uGlassy', 'uCol', 'uHot', 'uAmb', 'uFade'];
const MIN_PX = 1.4;   // a fleck never gets thinner than this on the screen
// how long a chip, a shard or a spot of blood lies there after it's landed, before the beat's over
export const LIES_FOR = 30;

export function createStageFx(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'stagefx'), U = {};
  for (const n of NAMES) U[n] = gl.getUniformLocation(prog, n);
  const vao = gl.createVertexArray();
  // `list`: records { k, p, d, to, n, s, g, seed, age }, `age` in seconds. `amb` [r, g, b] is how lit the room is.
  // `fovY` in degrees and `h` in pixels size the smallest fleck. Returns the particles drawn.
  function draw(vp, eye, h, list, { amb = [1, 1, 1], fov = 40, gain = 1 } = {}) {
    if (!list?.length) return 0;
    const minW = (MIN_PX * 2 * Math.tan(fov * Math.PI / 360)) / Math.max(1, h), far = (r) => (r.p[0] - eye[0]) ** 2 + (r.p[2] - eye[1]) ** 2 + (r.p[1] - eye[2]) ** 2;
    const sorted = list.map((r) => [far(r), r]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
    let parts = 0, set = false;
    for (const pass of [0, 1, 2]) for (const r of sorted) {
      const K = FX_KINDS[r.k];
      if (!K) continue;
      // the solid lumps first, so they hide each other properly, then what's see-through, then light
      const solid = !K.add && !K.soft && !K.glassy && K.look !== 6, at = K.add ? 2 : solid ? 0 : 1;
      if (at !== pass || r.age < 0 || (!K.loop && r.age > (K.lies ? LIES_FOR : K.life))) continue;
      const n = Math.max(1, Math.round(K.n * (r.n ?? 1) * (K.n > 1 ? gain : 1)));
      if (!set) {
        set = true;
        gl.useProgram(prog); gl.bindVertexArray(vao);
        gl.uniformMatrix4fv(U.uVP, false, vp); gl.uniform3f(U.uEye, eye[0], eye[1], eye[2]); gl.uniform1f(U.uMinW, minW); gl.uniform3f(U.uAmb, amb[0], amb[1], amb[2]);
        gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND);
      }
      gl.depthMask(pass === 0);
      if (pass === 2) gl.blendFunc(gl.ONE, gl.ONE); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const s = r.s ?? 1, d = r.d || [0, 0, 1], to = r.to || r.p;
      gl.uniform3f(U.uAt, r.p[0], r.p[2], r.p[1]); gl.uniform3f(U.uDir, d[0], d[2], d[1]); gl.uniform3f(U.uTo, to[0], to[2], to[1]);
      gl.uniform1i(U.uLook, K.look); gl.uniform1i(U.uSeed, r.seed | 0); gl.uniform1f(U.uTau, r.age);
      gl.uniform1f(U.uV, K.v * Math.sqrt(s)); gl.uniform1f(U.uDrag, K.drag || 1); gl.uniform1f(U.uG, K.g || 0); gl.uniform1f(U.uLife, K.life); gl.uniform1f(U.uW, K.w * s);
      gl.uniform1f(U.uStreak, K.streak || 0); gl.uniform1f(U.uSpread, K.spread || 0); gl.uniform1f(U.uGrow, K.grow || 0); gl.uniform1f(U.uGround, r.g ?? 0);
      gl.uniform1f(U.uBase, (K.base || 0) * s); gl.uniform1f(U.uLoop, K.loop ? 1 : 0); gl.uniform1f(U.uLies, K.lies ? 1 : 0); gl.uniform1f(U.uFlat, K.flat ? 1 : 0);
      gl.uniform1f(U.uAdd, K.add); gl.uniform1f(U.uA, K.a ?? 1); gl.uniform1f(U.uGlow, K.glow || 1); gl.uniform1f(U.uFiery, K.fiery ? 1 : 0); gl.uniform1f(U.uSoft, K.soft ? 1 : 0);
      gl.uniform1f(U.uLate, K.late || 0); gl.uniform1f(U.uGlassy, K.glassy ? 1 : 0); gl.uniform1f(U.uFade, r.fade ?? 1);
      gl.uniform3f(U.uCol, K.col[0], K.col[1], K.col[2]); const H = K.hot || K.col; gl.uniform3f(U.uHot, H[0], H[1], H[2]);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
      parts += n;
    }
    if (set) { gl.bindVertexArray(null); gl.depthMask(false); }
    return parts;
  }
  return { draw, dispose() { gl.deleteVertexArray(vao); gl.deleteProgram(prog); } };
}

// linked the first time a sequence throws something, never with a room (programs.js)
declareProgram(VERT, FRAG);
