// GLASS · SMOKE AND STEAM. A works stack's column, a cottage chimney, a vent in a wall: billowed puffs in the world, on
// its depth buffer, in place of the flat soft discs they were (sprites.js, which still draws them with
// RENDER_TUNE.glSmoke 0). The look is Mount Cinder's column (gl/volcano.js) at a chimney's size.
//
// A source is one record, not one a puff: windshield.js drawSmoke and drawPlume push a light that draws nothing (alpha
// 0) and carries `smoke`, so it travels through the kept arms, the Lite bake and the build worker as any light does.
// `smokeOf` takes them out of the frame's list. Everything about a puff is worked out in the vertex shader from the
// clock, so smoke moves on every frame however seldom the street is rebuilt.
//
// ⚠ THE PUFFS ARE DRAWN OLDEST FIRST, AND THAT IS THE SORT. Puff j of n is age (j + f) / n, where f is how far the clock
// is through the gap between two puffs, and its roll goes by the number of the puff that left the lip then (uK - j). So
// the order never changes as it rises, nothing swaps places, and from the street the low ones, which are the near
// ones, go over the high ones.
import { viewProjMatrix, eyePos, mat4f, zRow, NEAR } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';

const VERT = `#version 300 es
precision highp float; precision highp int;
uniform mat4 uVP;
uniform vec3 uEye, uAt;
uniform vec4 uShape;   // rise, spread, r0 (tiles), puffs
uniform vec2 uBend;    // how it bends over as it slows: 1.6 off a chimney, about 1 off something driving away from its smoke; and how
                       // much of its climb is the jet off the lip: a quarter, or hardly any for a slow fat pall, which the jet pulled apart
uniform vec4 uBlow;    // downwind, tiles over a life (x, y); how far it wanders; how far through the gap between puffs
uniform int uK, uSeed; // the number of the youngest puff; the source's own roll
out vec2 vQ; out float vAge; out float vRoll; out float vDist;
flat out vec3 vR; flat out vec3 vU; flat out vec3 vE;
uint hsh(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
void main() {
  int c = gl_VertexID, j = int(uShape.w) - 1 - gl_InstanceID;
  vec2 q = vec2((c == 1 || c == 4 || c == 5) ? 1.0 : -1.0, (c == 2 || c == 3 || c == 5) ? 1.0 : -1.0);
  float t = (float(j) + uBlow.w) / uShape.w;
  uint id = uint(uK - j) * 4u + uint(uSeed) * 2654435761u;
  float h0 = float(hsh(id) & 0xffffffu) / 16777216.0, h1 = float(hsh(id + 1u) & 0xffffffu) / 16777216.0, h2 = float(hsh(id + 2u) & 0xffffffu) / 16777216.0;
  // a jet off the lip, then a steady climb, bending over downwind as it slows
  float h = uShape.x * (uBend.y * (1.0 - exp(-8.0 * t)) / 0.99966 + (1.0 - uBend.y) * t);
  float w = uBlow.z * t;
  vec3 p = uAt + vec3(uBlow.xy * pow(t, uBend.x), h)
    + vec3(sin(h0 * 6.2832 + t * 3.0), cos(h1 * 6.2832 + t * 2.4), 0.6 * sin(h2 * 6.2832 + t * 2.0)) * w;
  float r = (uShape.z + (uShape.y - uShape.z) * pow(t, 1.15)) * (0.8 + 0.4 * h2);
  vec3 e = normalize(uEye - p), rt = cross(e, vec3(0.0, 0.0, 1.0));
  float rl = length(rt);
  rt = rl > 1e-4 ? rt / rl : vec3(1.0, 0.0, 0.0);
  vec3 up = cross(rt, e);
  gl_Position = uVP * vec4(p + (rt * q.x + up * q.y) * r, 1.0);
  vQ = q; vAge = t; vRoll = h0 * 61.0 + h1 * 17.0; vDist = gl_Position.w;
  vR = rt; vU = up; vE = e;
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec2 vQ; in float vAge; in float vRoll; in float vDist;
flat in vec3 vR; flat in vec3 vU; flat in vec3 vE;
uniform vec3 uCol, uFar, uGlow, uSun;
uniform float uA, uDay, uWisp, uRim;
uniform vec4 uFog;                  // the air's colour, and how much of it a puff takes at uFogR
uniform vec2 uFogR;
uniform highp sampler2D uDepth;     // the scene's depth, for a soft edge against what a puff runs into
uniform vec2 uAB;
uniform float uSoft;
out vec4 outColor;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float r2 = dot(vQ, vQ);
  if (r2 > 1.0) discard;
  float r = sqrt(r2);
  // Billows: three sizes of lump, turning slowly over as the puff climbs. The small ones are what make it read as smoke.
  vec2 b = vQ * 2.0 + vRoll + vec2(vAge * 3.0, -vAge * 4.0);
  float n = vnoise(b) * 0.52 + vnoise(b * 2.13 + 17.1) * 0.30 + vnoise(b * 4.4 + 31.7) * 0.18;
  float a = smoothstep(1.0, mix(0.42, 0.10, uWisp), r + (n - 0.5) * mix(0.95, 1.5, uWisp));
  a *= 1.0 - smoothstep(1.0 - max(uRim, 1e-3), 1.0, r) * step(1e-4, uRim);   // a big puff's lumps reach the disc's edge, and it showed as an arc
  a *= smoothstep(0.0, 0.05, vAge) * (1.0 - smoothstep(mix(0.45, 0.15, uWisp), 1.0, vAge)) * uA;
  a *= smoothstep(0.02, 0.22, vDist);   // a puff you walk through thins instead of filling the screen
  if (uSoft > 0.0) {
    float z = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).r * 2.0 - 1.0;
    float fs = z < 0.99999 ? uAB.y / (z - uAB.x) : 1e6;
    a *= clamp((fs - vDist) / uSoft, 0.0, 1.0);
  }
  if (a < 0.003) discard;
  // Lit as a ball with lumps on it: pale to the sun and the sky, dark underneath and in the creases.
  vec3 pn = normalize(vR * vQ.x + vU * vQ.y + vE * sqrt(1.0 - r2) + vec3(0.0, 0.0, (n - 0.5) * 1.6));
  float lit = 0.56 + 0.30 * smoothstep(-0.5, 0.9, dot(pn, uSun)) + 0.22 * pn.z;
  vec3 c = mix(uCol, uFar, pow(vAge, 0.6)) * lit * (0.62 + 0.76 * smoothstep(0.25, 0.75, n)) * uDay;
  // the furnace under a stack, up the first of the column and on the undersides
  float under = 1.0 - vAge; under *= under; under *= under;
  c += uGlow * under * (0.45 + 0.55 * smoothstep(0.4, -0.7, pn.z));
  float f = clamp((vDist - uFogR.x) / max(1e-3, uFogR.y - uFogR.x), 0.0, 1.0);
  c = mix(c, uFog.rgb, f * f * uFog.a);
  outColor = vec4(c * a, a);
}`, 'outColor');

const NAMES = ['uVP', 'uEye', 'uAt', 'uShape', 'uBend', 'uBlow', 'uK', 'uSeed', 'uCol', 'uFar', 'uGlow', 'uSun', 'uA', 'uDay', 'uWisp', 'uFog', 'uFogR', 'uDepth', 'uAB', 'uSoft', 'uRim'];

// The sources in a frame's lights, moved from the camera's frame into the map window's by (ox, oy). A kept building's
// lights are a run in the list (`groups`), in the frame they were kept in.
export function smokeOf(list, ox = 0, oy = 0) {
  const out = [], G = (list && list.groups) || [];
  if (!list) return out;
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!s.smoke) continue;
    const g = G.length ? G.find((q) => i >= q.at && i < q.at + q.recs.length) : null;
    out.push({ ...s.smoke, x: s.x + (g && g.ox != null ? g.ox : ox), y: s.y + (g && g.oy != null ? g.oy : oy), z: s.z });
  }
  return out;
}

// Where a source's clock stands at `now`, ms: the number of its youngest puff and how far it is to the next one leaving.
// In doubles, because a float has no digits left for the gap between two puffs an hour in.
export function smokeClock(now, life, n) {
  const T = (now / life) * n, k = Math.floor(T);
  return { k: ((k % 1048576) + 1048576) % 1048576, f: T - k };
}

export function createSmokeLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'smoke');
  const U = {};
  for (const n of NAMES) U[n] = gl.getUniformLocation(prog, n);
  const vao = gl.createVertexArray();

  // `list` from smokeOf, `cam` in the map window's frame, `H` the canvas height in the camera's units.
  // `o`: { now (ms), night (0..1), sun (toward it), fog ({ col, amt, near, far }), depth (a texture), cut }. `cut` takes the
  // smoke's shape out of what's in the target and lays nothing down: the clouds are made to go behind it that way.
  function draw(cam, H, list, o = {}) {
    if (!list || !list.length || !cam || !(cam.depth > 0)) return 0;
    const eye = eyePos(cam), zr = zRow(cam.near || NEAR), s = o.sun || [0.3, -0.4, 0.86], sl = Math.hypot(s[0], s[1], s[2]) || 1;
    const day = 1 - 0.72 * Math.min(1, Math.max(0, o.night || 0)), fog = o.fog;
    gl.useProgram(prog);
    applyLinOut(gl, prog);
    gl.uniformMatrix4fv(U.uVP, false, mat4f(viewProjMatrix(cam, H)));
    gl.uniform3f(U.uEye, eye[0], eye[1], eye[2]);
    gl.uniform3f(U.uSun, s[0] / sl, s[1] / sl, s[2] / sl);
    gl.uniform1f(U.uDay, day);
    gl.uniform2f(U.uAB, zr[0], zr[1]);
    // (seven tenths of the street's fog: it's full by the draw distance, and a stack is what you see over it. A source can
    // take less again, `fogK`: a pall forty tiles off is there to be seen from forty tiles off.)
    const fc = fog && fog.col ? fog.col : [0, 0, 0], fa = fog && fog.col ? 0.7 * Math.min(1, fog.amt || 0) : 0;
    gl.uniform2f(U.uFogR, fa ? fog.near || 0 : 0, fa ? fog.far || 1 : 1);
    gl.uniform1i(U.uDepth, 7);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, o.depth || null); gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(o.cut ? gl.ZERO : gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(vao);
    // the far sources first
    // ⚠ A SOURCE THAT DRIVES (`vx, vy`, tiles a ms, from `t0`): the list is the last build's, and on foot that's a few a second,
    // so it's moved on to where it is now. Two seconds at most, or a build that stopped leaves smoke running off by itself.
    const mv = (r) => (r.vx || r.vy ? Math.min(2000, Math.max(0, (o.now || 0) - (r.t0 || 0))) : 0);
    const by = list.map((r) => { const m = mv(r), x = r.x + (r.vx || 0) * m, y = r.y + (r.vy || 0) * m; return [(x - eye[0]) ** 2 + (y - eye[1]) ** 2, r, x, y]; }).sort((a, b) => b[0] - a[0]);
    let puffs = 0;
    for (const [d2, r, sx, sy] of by) {
      const d = Math.sqrt(d2);
      // fewer puffs far off, where the column is a few pixels wide: ⚠ steps with room between them, or a source at a step's
      // edge changes every puff it has as you shift your weight
      const n = Math.max(5, d > 22 && !r.whole ? r.n >> 1 : r.n), C = smokeClock(o.now || 0, r.life, n), g = (r.lamp || 0) * (r.glow ? 1 : 0);
      gl.uniform3f(U.uAt, sx, sy, r.z);
      gl.uniform2f(U.uBend, r.bend || 1.6, r.jet ?? 0.25);
      gl.uniform4f(U.uFog, fc[0], fc[1], fc[2], fa * (r.fogK ?? 1));
      gl.uniform4f(U.uShape, r.rise, r.spread, r.r0, n);
      gl.uniform4f(U.uBlow, r.wx, r.wy, r.wander, C.f);
      gl.uniform1i(U.uK, C.k); gl.uniform1i(U.uSeed, r.seed | 0);
      gl.uniform3f(U.uCol, r.col[0] / 255, r.col[1] / 255, r.col[2] / 255);
      gl.uniform3f(U.uFar, r.far[0] / 255, r.far[1] / 255, r.far[2] / 255);
      if (g > 0) gl.uniform3f(U.uGlow, r.glow[0] / 255 * g, r.glow[1] / 255 * g, r.glow[2] / 255 * g); else gl.uniform3f(U.uGlow, 0, 0, 0);
      gl.uniform1f(U.uA, r.a); gl.uniform1f(U.uWisp, r.wisp || 0); gl.uniform1f(U.uRim, r.rim || 0);
      gl.uniform1f(U.uSoft, o.depth ? Math.max(0.01, r.spread * 0.35) : 0);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
      puffs += n;
    }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
    gl.depthMask(true); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return puffs;
  }
  function dispose() { gl.deleteVertexArray(vao); gl.deleteProgram(prog); }
  return { draw, dispose };
}

declareProgram(VERT, FRAG);
