// GLASS · THE HAZE IN A CLUB'S AIR. A room with hazers (gl/room-club.js stagesRig, K.fogs) fills with what they put out,
// and the rig's own lamps light it: the spots stand as beams down to the stages, the wash moves through it as a coloured
// glow, and when a strobe burst comes (gl/club-show.js) the whole room's air flashes white. When the machines fire is
// gl/club-show.js hazeAt, off the same phrase clock as the strobe, so a burst lands on fresh fog.
//
// One full-screen triangle, as gl/fog-vol.js does the street's fog: each pixel's ray is marched from the eye to the
// first thing it hits (the frame's depth, hdr.js depthCopy), but only through the room's box, in the room's own plan
// (metres: u across, y up from its floor, v back from its front wall). Every step takes away some of what's behind and
// puts back the light the air there scatters toward you. Laid over the frame as premultiplied colour.
//
// ⚠ IT MARCHES IN THE ROOM'S PLAN, NOT THE WINDOW'S TILES. The clip-to-plan matrix is the inverse of the frame's own
// view-projection times the room's matrix (gl/interiors.js lastVp, lastO and the entry's M) times the plan's axes, so
// the box, the lamps and the nozzles are in one frame and the depth lands on the walls the room drew.
// ⚠ A SHAPE ALWAYS SHOWS THROUGH (HAZE_MIN_T): the thickest haze still leaves a dancer and the room readable.
// ⚠ THE SIX LAMPS ARE THE ROOM'S OWN, AS LIT THIS FRAME (gl/interiors.js lampsLive), so the strobe in the air and on the
// walls are the same flash. A `spot` lamp is a cone straight down; the rest light all round.
import { layerProgram, declareProgram } from './programs.js';
import { invert, multiply } from './core/mat4.js';
import { hazeAt } from './club-show.js';

export const HAZE_STEPS = 28;
export const HAZE_LIGHTS = 8;
export const HAZE_FOGS = 4;
// the least of the picture that ever shows through
export const HAZE_MIN_T = 0.4;
// 'on' the pass at all; 'thick' extinction a metre in haze that's fully up; 'jet' a nozzle's plume against that;
// 'light' how much of a lamp the air throws back; 'beam' a spot's cone against its all-round glow
// (tuned in the Room Lab on the Cherry Pit, 2026-12-18: at thick 0.09 and light 0.5 the room was a flat pink veil, the dark lifted
// everywhere; the air is meant to show where the light is, so it's thin and a lamp's glow falls off within a metre or two)
export const HAZE_TUNE = { on: 1, thick: 0.05, jet: 2.2, light: 0.3, beam: 4, steps: HAZE_STEPS };
globalThis.__hazeTune = HAZE_TUNE;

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
uniform mat4 uInv;        // clip to the room's plan (metres: x across, y up from the floor, z back from the front wall)
uniform vec3 uEye;        // the eye in the plan
uniform vec3 uBox;        // the room's width, height and depth: x in -w/2..w/2, y 0..h, z 0..d
uniform vec4 uLP[${HAZE_LIGHTS}];   // xyz a lamp, w 1 for a spot (a cone down) or 0
uniform vec3 uLC[${HAZE_LIGHTS}];   // its colour times its strength this frame
uniform int uN;
uniform vec4 uFP[${HAZE_FOGS}];     // xyz a nozzle, w how hard it's blowing (0..1)
uniform vec3 uFD[${HAZE_FOGS}];     // the way it blows, a unit vector
uniform int uNF;
uniform float uHaze;      // extinction a metre in the room's settled haze
uniform float uJet;       // extinction a metre at the heart of a plume
uniform float uLight;     // how much of a lamp the air throws back
uniform float uBeam;      // a spot's cone against its glow
uniform vec3 uAmb;        // the room's own dark, the colour the haze is where no lamp reaches
uniform float uT;
uniform int uSteps;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vn(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = hash(i.xy + i.z * 17.0), b = hash(i.xy + vec2(1.0, 0.0) + i.z * 17.0);
  float c = hash(i.xy + vec2(0.0, 1.0) + i.z * 17.0), d = hash(i.xy + vec2(1.0, 1.0) + i.z * 17.0);
  float e = hash(i.xy + (i.z + 1.0) * 17.0), g = hash(i.xy + vec2(1.0, 0.0) + (i.z + 1.0) * 17.0);
  float h = hash(i.xy + vec2(0.0, 1.0) + (i.z + 1.0) * 17.0), k = hash(i.xy + vec2(1.0, 1.0) + (i.z + 1.0) * 17.0);
  return mix(mix(mix(a, b, f.x), mix(c, d, f.x), f.y), mix(mix(e, g, f.x), mix(h, k, f.x), f.y), f.z);
}
void main() {
  float d = texture(uDepth, vUv).r;
  vec4 far = uInv * vec4(vUv * 2.0 - 1.0, min(d, 0.99999) * 2.0 - 1.0, 1.0);
  vec3 ray = far.xyz / far.w - uEye;
  float L = length(ray);
  if (!(L > 1e-5)) { o = vec4(0.0); return; }
  vec3 dir = ray / L;
  // the ray through the room's box: where it goes in and comes out, and no further than what it hits
  vec3 lo = vec3(-0.5 * uBox.x, 0.0, 0.0), hi = vec3(0.5 * uBox.x, uBox.y, uBox.z);
  vec3 inv = 1.0 / vec3(abs(dir.x) > 1e-6 ? dir.x : 1e-6, abs(dir.y) > 1e-6 ? dir.y : 1e-6, abs(dir.z) > 1e-6 ? dir.z : 1e-6);
  vec3 t0 = (lo - uEye) * inv, t1 = (hi - uEye) * inv;
  vec3 tn = min(t0, t1), tf = max(t0, t1);
  float a0 = max(max(max(tn.x, tn.y), tn.z), 0.0), a1 = min(min(min(tf.x, tf.y), tf.z), L);
  if (!(a1 > a0)) { o = vec4(0.0); return; }
  float span = a1 - a0, j = hash(gl_FragCoord.xy + fract(uT * 7.31) * 31.0);
  float T = 1.0; vec3 S = vec3(0.0);
  for (int i = 0; i < 64; i++) {
    if (i >= uSteps) break;
    float dt = span / float(uSteps);
    vec3 x = uEye + dir * (a0 + (float(i) + j) * dt);
    // the settled haze: rolling slowly, a little thicker at head height than at the ceiling
    vec3 w = x * 0.55 + vec3(uT * 0.05, uT * 0.015, -uT * 0.03);
    float n = 0.65 * vn(w) + 0.35 * vn(w * 2.3 + 5.1);
    float rho = uHaze * (0.15 + 1.7 * n * n) * (1.0 - 0.45 * smoothstep(0.5, 1.0, x.y / max(uBox.y, 0.1)));
    // the plumes: each nozzle's jet, widening as it goes and torn up by the same noise
    for (int k = 0; k < ${HAZE_FOGS}; k++) {
      if (k >= uNF) break;
      float jet = uFP[k].w;
      if (jet <= 0.001) continue;
      vec3 rel = x - uFP[k].xyz;
      float s = dot(rel, uFD[k]);
      if (s <= 0.0 || s > 4.5) continue;
      vec3 perp = rel - uFD[k] * s;
      // (it sinks as it slows: the jet's line bends down past a metre and a half)
      perp.y += 0.06 * s * s;
      float r = 0.1 + 0.32 * s;
      rho += uJet * jet * exp(-dot(perp, perp) / (r * r)) * (0.5 + n) / (1.0 + 0.55 * s);
    }
    // the light the air here throws back: every lamp all round, a spot as a cone straight down as well
    vec3 lamp = uAmb;
    for (int k = 0; k < ${HAZE_LIGHTS}; k++) {
      if (k >= uN) break;
      vec3 v = x - uLP[k].xyz;
      float q = dot(v, v);
      float g = 1.0 / (1.0 + 4.0 * q);
      if (uLP[k].w > 0.5) {
        float c = -v.y / sqrt(max(q, 1e-6));
        g += uBeam * smoothstep(0.86, 0.97, c) / (1.0 + 0.25 * q);
      }
      lamp += uLC[k] * g * uLight;
    }
    float a = exp(-rho * dt);
    S += T * (1.0 - a) * lamp;
    T *= a;
  }
  float Tf = max(T, ${HAZE_MIN_T.toFixed(2)});
  S *= (1.0 - Tf) / max(1.0 - T, 1e-4);
  o = vec4(S, 1.0 - Tf);
}`;

// The plan's axes as a matrix: plan (u, y, v) to the room's mesh frame (room-layout.js world: at + r·u − f·v, floor + y)
function planMatrix(P) {
  const r = P.r, f = P.f, a = P.at;
  return new Float32Array([r[0], 0, r[2], 0, 0, 1, 0, 0, -f[0], 0, -f[2], 0, a[0], P.floor || 0, a[2], 1]);
}
const toPlan = (Pi, p) => [Pi[0] * p[0] + Pi[4] * p[1] + Pi[8] * p[2] + Pi[12], Pi[1] * p[0] + Pi[5] * p[1] + Pi[9] * p[2] + Pi[13], Pi[2] * p[0] + Pi[6] * p[1] + Pi[10] * p[2] + Pi[14]];
const dirPlan = (Pi, v) => { const x = Pi[0] * v[0] + Pi[4] * v[1] + Pi[8] * v[2], y = Pi[1] * v[0] + Pi[5] * v[1] + Pi[9] * v[2], z = Pi[2] * v[0] + Pi[6] * v[1] + Pi[10] * v[2], n = Math.hypot(x, y, z) || 1; return [x / n, y / n, z / n]; };

export function createRoomHazeLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'room haze');
  const U = (n) => gl.getUniformLocation(prog, n);
  const loc = { depth: U('uDepth'), inv: U('uInv'), eye: U('uEye'), box: U('uBox'), lp: U('uLP'), lc: U('uLC'), n: U('uN'), fp: U('uFP'), fd: U('uFD'), nf: U('uNF'),
    haze: U('uHaze'), jet: U('uJet'), light: U('uLight'), beam: U('uBeam'), amb: U('uAmb'), t: U('uT'), steps: U('uSteps') };
  const vao = gl.createVertexArray();
  const A = new Float32Array(16), Ai = new Float32Array(16), Pi = new Float32Array(16), MP = new Float32Array(16);
  const LP = new Float32Array(HAZE_LIGHTS * 4), LC = new Float32Array(HAZE_LIGHTS * 3), FP = new Float32Array(HAZE_FOGS * 4), FD = new Float32Array(HAZE_FOGS * 3);
  // `depth` the frame's depth ({ tex }); `vp` and `o` the matrix and window origin the rooms were drawn with
  // (gl/interiors.js lastVp, lastO); `room` the entry ({ M, haze: { fogs, plan } }); `lamps` its lamps as lit this frame
  // ({ p, k, c, show } in the room's mesh frame); `amb` the room's dark; `t` the show's clock in seconds. Returns 1 when it drew.
  function draw({ depth, vp, o, room, lamps, amb = [0.02, 0.008, 0.014], t = 0, unit = 17 }) {
    const H = room && room.haze;
    if (!HAZE_TUNE.on || !depth || !depth.tex || !vp || !H || !H.plan || !room.M) return 0;
    const P = planMatrix(H.plan), M = Float32Array.from(room.M);
    M[12] -= o ? o[0] : 0; M[13] -= o ? o[1] : 0;
    multiply(M, P, MP); multiply(vp, MP, A);
    if (!invert(A, Ai) || !invert(P, Pi)) return 0;
    // the eye: the one point the matrix sends to w = 0 at the screen's middle (as gl/interiors.js roomFrame finds it)
    const ew = Ai[11] || 1e-9, eye = [Ai[8] / ew, Ai[9] / ew, Ai[10] / ew];
    let n = 0;
    for (const l of lamps || []) {
      if (n >= HAZE_LIGHTS) break;
      const c = l.c || [1, 1, 1], k = l.k || 0;
      if (!(k > 0.001)) continue;
      const p = toPlan(Pi, l.p);
      LP.set([p[0], p[1], p[2], l.show === 'spot' ? 1 : 0], n * 4);
      LC.set([c[0] * k, c[1] * k, c[2] * k], n * 3);
      n++;
    }
    const { haze, jet } = hazeAt(t);
    let nf = 0;
    for (const f of H.fogs) {
      if (nf >= HAZE_FOGS) break;
      const p = toPlan(Pi, f.p), dv = dirPlan(Pi, f.dir);
      FP.set([p[0], p[1], p[2], jet], nf * 4); FD.set(dv, nf * 3);
      nf++;
    }
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, depth.tex); gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(loc.depth, unit);
    gl.uniformMatrix4fv(loc.inv, false, Ai);
    gl.uniform3f(loc.eye, eye[0], eye[1], eye[2]);
    gl.uniform3f(loc.box, H.plan.w, H.plan.h, H.plan.d);
    gl.uniform4fv(loc.lp, LP); gl.uniform3fv(loc.lc, LC); gl.uniform1i(loc.n, n);
    gl.uniform4fv(loc.fp, FP); gl.uniform3fv(loc.fd, FD); gl.uniform1i(loc.nf, nf);
    gl.uniform1f(loc.haze, HAZE_TUNE.thick * haze); gl.uniform1f(loc.jet, HAZE_TUNE.thick * HAZE_TUNE.jet * 8);
    gl.uniform1f(loc.light, HAZE_TUNE.light); gl.uniform1f(loc.beam, HAZE_TUNE.beam);
    gl.uniform3f(loc.amb, amb[0], amb[1], amb[2]); gl.uniform1f(loc.t, t % 3600);
    gl.uniform1i(loc.steps, Math.max(4, Math.min(64, HAZE_TUNE.steps | 0)));
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false); gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    return 1;
  }
  function dispose() { gl.deleteVertexArray(vao); gl.deleteProgram(prog); }
  return { draw, dispose };
}

declareProgram(VERT, FRAG);
