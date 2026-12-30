// GLASS · THE AIR IN A ROOM (docs/proposals/room-mood.md). A room with a `mood` has a little smoke and dust in it, and the
// light baked into the room (gl/room-bake.js) hangs there: a glow round each lamp, a pool under a card-room shade, a
// soft edge where the stair stands in the way, and by day the window's light reaching into the room.
//
// One full-screen triangle over the finished room, as a club's haze is (gl/room-haze.js), marched through the room you're
// in and no further than the first thing each ray meets. ⚠ IT READS THE BAKED GRID AND NEVER LOOPS OVER LAMPS, so forty
// fittings cost what one does, and the air is dark wherever the bake says a lamp doesn't reach.
// Everything's in the room's plan off its front left corner: x across, y back from the front wall, z up (the grid's own).
// Where the sun comes in at a window it hangs in the air too (gl/room-sun.js, the same maps the floor's patch is off): a
// shaft from each pane with the bars' and the furniture's dark in it, brighter looked at toward the sun, as dust is.
// ⚠ NOT IN THE MARCH. In or out of the sun is one or nothing, and a march's steps landing either side of a beam's edge
// came out as a grain of dots over it (24 steps, 2026-12-29). Each pane's beam is a straight prism, so where a ray goes
// in and out of it is exact, and the samples all lie between the two, with only the bars left for them to find.
import { SUN_HEAD_GLSL, SUN_PANE_GLSL, SUN_MAPS_GLSL, SUN_LIVE_UNITS, SUN_PANES } from './room-sun.js';
import { layerProgram, declareProgram } from './programs.js';
import { invert, multiply } from './core/mat4.js';

// 'on' the pass; 'thick' how much a metre of air takes away at a room's `air` of 1; 'glow' how much of the light there it
// throws back; 'day' the same of what comes through the panes; 'amb' of the room's own dark, low or the air's grey; 'least' how much of the room always shows through
export const AIR_TUNE = { on: 1, thick: 0.022, glow: 1.3, day: 0.35, amb: 0.3, steps: 12, least: 0.55 };
globalThis.__airTune = (o = {}) => ({ ...Object.assign(AIR_TUNE, o) });   // await __glassWorker.call('__airTune', { thick: 0.1 })
const PANES = 3;

const VERT = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;
const FRAG = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform highp sampler2D uDepth;
uniform highp sampler3D uLight, uWay;
uniform mat4 uInv;        // clip to the plan
uniform vec3 uEye, uBox;  // the eye in the plan; the room's width, depth and height
uniform float uK;         // the bake's light at the dimmer (gl/interiors.js bakeK)
uniform float uThick, uGlow, uDay, uT;
uniform vec3 uAmb;
uniform vec4 uPaneP[${PANES}];   // a pane's middle in the plan, w its strength
uniform vec3 uPaneN[${PANES}], uPaneC;
uniform int uPanes, uSteps;
uniform mat4 uSunAt;      // the plan to the room's own frame, where the sun is worked out
${SUN_HEAD_GLSL}${SUN_PANE_GLSL}${SUN_MAPS_GLSL}
const float SUN_DEEP = 1.1;
// the stretch of a ray, x to y, where a value going 'v.x + v.y * t' along it is between lo and hi
vec2 within(vec2 r, vec2 v, float lo, float hi) {
  float k = abs(v.y) < 1e-6 ? 1e-6 : v.y, a = (lo - v.x) / k, b = (hi - v.x) / k;
  return vec2(max(r.x, min(a, b)), min(r.y, max(a, b)));
}
float hash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float drift(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
void main() {
  float d = texture(uDepth, vUv).r;
  vec4 far = uInv * vec4(vUv * 2.0 - 1.0, min(d, 0.99999) * 2.0 - 1.0, 1.0);
  vec3 ray = far.xyz / far.w - uEye;
  float L = length(ray);
  if (!(L > 1e-5)) { o = vec4(0.0); return; }
  vec3 dir = ray / L, inv = 1.0 / (sign(dir) * max(abs(dir), vec3(1e-6)) + vec3(equal(dir, vec3(0.0))) * 1e-6);
  vec3 t0 = -uEye * inv, t1 = (uBox - uEye) * inv, tn = min(t0, t1), tf = max(t0, t1);
  float a0 = max(max(max(tn.x, tn.y), tn.z), 0.0), a1 = min(min(min(tf.x, tf.y), tf.z), L);
  if (!(a1 > a0)) { o = vec4(0.0); return; }
  // (interleaved gradient noise, so what's left of the steps is a fine even grain the frame's own filter takes out)
  float dt = (a1 - a0) / float(uSteps), j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float T = 1.0; vec3 S = vec3(0.0);
  for (int i = 0; i < 32; i++) {
    if (i >= uSteps) break;
    vec3 x = uEye + dir * (a0 + (float(i) + j) * dt), q = x / uBox;
    vec3 lit = uAmb + textureLod(uLight, q, 0.0).rgb * uK * uGlow;
    if (uPanes > 0) {
      float see = textureLod(uWay, q, 0.0).a, w = 0.0;
      for (int k = 0; k < ${PANES}; k++) {
        if (k >= uPanes) break;
        vec3 v = x - uPaneP[k].xyz; float q2 = dot(v, v);
        w += uPaneP[k].w * smoothstep(0.0, 0.7, dot(v, uPaneN[k]) / sqrt(max(q2, 1e-4))) / (1.0 + 0.5 * q2);
      }
      lit += uPaneC * (w * see * uDay);
    }
    float rho = uThick * (0.55 + 0.9 * drift(x * 0.8 + vec3(uT * 0.03, -uT * 0.02, uT * 0.012)));
    float a = exp(-rho * dt);
    S += T * (1.0 - a) * lit;
    T *= a;
  }
  if (uSunTo.w > 0.5) {
    vec3 e = (uSunAt * vec4(uEye, 1.0)).xyz, rd = mat3(uSunAt) * dir, s = uSunTo.xyz;
    float glow = 0.0;
    for (int i = 0; i < ${SUN_PANES}; i++) {
      if (float(i) >= uSunTo.w) break;
      vec3 N = uSunPN[i].xyz, to = uSunPP[i] - e;
      float sn = min(dot(s, N), -1e-4);
      vec2 way = vec2(dot(to, N), -dot(rd, N)) / sn;   // the metres to the glass, as it goes along the ray
      vec3 q0 = s * way.x - to, q1 = rd + s * way.y;
      vec2 r = within(vec2(a0, a1), way, 0.0, 1e4);
      r = within(r, vec2(dot(q0, uSunPA[i].xyz), dot(q1, uSunPA[i].xyz)), -uSunPA[i].w, uSunPA[i].w);
      r = within(r, vec2(dot(q0, uSunPB[i].xyz), dot(q1, uSunPB[i].xyz)), -uSunPB[i].w, min(uSunPB[i].w, uSunBlind.x - 0.5));
      float len = r.y - r.x;
      if (len <= 0.0) continue;
      float mid = 0.5 * (r.x + r.y), sum = 0.0;
      for (int k = 0; k < 10; k++) {
        float t = r.x + (float(k) + j) * 0.1 * len;
        vec3 p = e + rd * t, m = (uSunVP * vec4(p, 1.0)).xyz * 0.5 + 0.5;
        float on = step(m.z - uSunK.w, textureLod(uSunMap, m.xy, 0.0).r);
        if (uSunCityK.x > 0.5) {   // (at every one: asked once a ray, a building's shadow cut the shaft off in a hard line)
          vec3 c = (uSunCityVP * vec4(p + s * (way.x + way.y * t + uSunCityK.w), 1.0)).xyz * 0.5 + 0.5;
          if (all(greaterThan(c, vec3(0.001))) && all(lessThan(c, vec3(0.999)))) on *= step(c.z - uSunCityK.z, textureLod(uSunCity, c.xy, 0.0).r);
        }
        sum += on;
      }
      glow += uSunPN[i].w * sum * 0.1 * len * (0.55 + 0.9 * drift((uEye + dir * mid) * 0.8 + vec3(uT * 0.03, -uT * 0.02, uT * 0.012)));
    }
    // It levels off at SUN_DEEP metres of lit air: a beam from a sash is under one deep and keeps its strength, but a room
    // with glass down one side is lit air right across, and added up plainly it was a white sheet over the far end.
    glow = SUN_DEEP * (1.0 - exp(-glow / SUN_DEEP));
    // (blinds let by what they don't cover: a slat's own stripe is finer than the air shows)
    S += uSunC * (glow * uThick * (1.0 - uSunBlind.y) * (0.45 + 1.8 * pow(max(dot(rd, s), 0.0), 4.0)));
  }
  o = vec4(S, min(1.0 - T, 1.0 - ${AIR_TUNE.least.toFixed(2)}));
}`;
declareProgram(VERT, FRAG);

export function createRoomAirLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'room air'), loc = {}, u = (n) => (n in loc ? loc[n] : (loc[n] = gl.getUniformLocation(prog, n)));
  const vao = gl.createVertexArray(), MP = new Float32Array(16), A = new Float32Array(16), Ai = new Float32Array(16), PP = new Float32Array(PANES * 4), PN = new Float32Array(PANES * 3);
  // The plan's axes as a matrix: plan (u from the left wall, v, y) to the room's mesh frame
  const planOf = (P) => { const h = P.w / 2; return new Float32Array([P.r[0], 0, P.r[2], 0, -P.f[0], 0, -P.f[2], 0, 0, 1, 0, 0, P.at[0] - P.r[0] * h, P.floor || 0, P.at[2] - P.r[2] * h, 1]); };
  const toPlan = (P, p) => { const x = p[0] - P.at[0], z = p[2] - P.at[2]; return [x * P.r[0] + z * P.r[2] + P.w / 2, -(x * P.f[0] + z * P.f[2]), p[1] - (P.floor || 0)]; };
  // The eye in a room's plan, for finding the room you're in: null if its matrix won't invert
  function frame(room, vp, o0) {
    const M = Float32Array.from(room.M);
    M[12] -= o0 ? o0[0] : 0; M[13] -= o0 ? o0[1] : 0;
    multiply(M, planOf(room.bake.plan), MP); multiply(vp, MP, A);
    if (!invert(A, Ai)) return null;
    const w = Ai[11] || 1e-9;
    return [Ai[8] / w, Ai[9] / w, Ai[10] / w];
  }
  // `depth` the frame's depth texture; `vp` and `o` as the rooms were drawn with; `rooms` the ready entries' rows with a
  // `bake`; `volOf(r)` its textures and strength ({ c, d, k, amb, wins }, gl/interiors.js airOf); `t` seconds. 1 when it drew.
  function draw({ depth, vp, o: o0, rooms, volOf, t = 0, unit = 17 }) {
    if (!AIR_TUNE.on || !depth) return 0;
    for (const r of rooms) {
      const P = r.bake.plan, eye = frame(r, vp, o0);
      if (!eye || eye[0] < -0.2 || eye[1] < -0.2 || eye[2] < -0.2 || eye[0] > P.w + 0.2 || eye[1] > P.d + 0.2 || eye[2] > P.h + 0.2) continue;
      const V = volOf(r);
      if (!V || !(V.air > 0)) return 0;
      gl.useProgram(prog);
      gl.uniformMatrix4fv(u('uInv'), false, Ai); gl.uniform3fv(u('uEye'), eye); gl.uniform3f(u('uBox'), P.w, P.d, P.h);
      gl.uniform1f(u('uK'), V.k); gl.uniform1f(u('uThick'), AIR_TUNE.thick * V.air); gl.uniform1f(u('uGlow'), AIR_TUNE.glow); gl.uniform1f(u('uDay'), AIR_TUNE.day);
      gl.uniform1f(u('uT'), t % 3600); gl.uniform3f(u('uAmb'), V.amb[0] * AIR_TUNE.amb, V.amb[1] * AIR_TUNE.amb, V.amb[2] * AIR_TUNE.amb); 
      gl.uniform1i(u('uSunMap'), SUN_LIVE_UNITS[0]); gl.uniform1i(u('uSunCity'), SUN_LIVE_UNITS[1]); gl.uniform4f(u('uSunTo'), 0, 0, 0, 0);
      const sunny = !!(V.sun && V.sun(u));
      if (sunny) gl.uniformMatrix4fv(u('uSunAt'), false, planOf(P));
      gl.uniform1i(u('uSteps'), AIR_TUNE.steps);
      const ws = (V.wins || []).slice(0, PANES);
      ws.forEach((w, i) => { const p = toPlan(P, w.p), n = w.n; PP.set([p[0], p[1], p[2], w.k ?? 1], i * 4); PN.set([n[0] * P.r[0] + n[2] * P.r[2], -(n[0] * P.f[0] + n[2] * P.f[2]), n[1]], i * 3); });
      gl.uniform1i(u('uPanes'), ws.length);
      if (ws.length) { gl.uniform4fv(u('uPaneP'), PP); gl.uniform3fv(u('uPaneN'), PN); gl.uniform3fv(u('uPaneC'), V.day); }
      const tex = (n, k, kind, x) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(kind, x); gl.uniform1i(u(n), k); };
      tex('uDepth', unit, gl.TEXTURE_2D, depth); tex('uLight', unit + 1, gl.TEXTURE_3D, V.c); tex('uWay', unit + 2, gl.TEXTURE_3D, V.d);
      const was = gl.isEnabled(gl.DEPTH_TEST);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
      gl.disable(gl.BLEND); gl.depthMask(true); if (was) gl.enable(gl.DEPTH_TEST);
      for (const [k, kind] of [[unit + 2, gl.TEXTURE_3D], [unit + 1, gl.TEXTURE_3D], [unit, gl.TEXTURE_2D]]) { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(kind, null); }
      gl.activeTexture(gl.TEXTURE0);
      if (sunny) V.sunOff();
      return 1;
    }
    return 0;
  }
  return { draw, dispose() { gl.deleteProgram(prog); gl.deleteVertexArray(vao); } };
}
