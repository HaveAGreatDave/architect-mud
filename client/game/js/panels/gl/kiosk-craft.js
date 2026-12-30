// THE CRAFT ON A HANGAR'S DISPLAY (panels/room-hangar-kiosk.js), turned by the GPU. The page on the glass is a still
// picture; this draws the machine over the middle of it, out of a mesh sent once (panels/hangar-kiosk-craft.js) and a
// matrix worked out from the clock.
//
// ⚠ NOTHING IS PAINTED, UPLOADED OR POSTED PER FRAME. Until 2026-12-27 the model was rastered on the CPU into the page
// and the whole page sent to the GPU again, 24 times a second: using the screen held the showroom to 15 frames a
// second. Put nothing here that changes with time but the matrix.
//
// ⚠ IT'S A RELIEF, A FEW CENTIMETRES DEEP, STANDING ON THE GLASS. The turntable has a camera of its own; what that
// camera sees is squashed along its own depth into a thin box on the glass, in the room's frame. That squash is one
// projective matrix, so flat faces stay flat, the depth buffer sorts the machine's own faces, and somebody stood in
// front of the screen covers it like anything else in the room.
import { layerProgramAsync } from './programs.js';
import { makeVertexStream } from './stream.js';
import { linearOut, applyLinOut } from './colour.js';
import { multiply } from './core/mat4.js';

// a vertex: where it is (fore, right, up), its normal, and its paint with what it's made of in the fourth byte
export const CRAFT_STRIDE = 7;
export const CRAFT_KIND = { paint: 0, metal: 85, glass: 170, light: 255 };
// added to a kind (never `light`): a layer built just under the skin, as the seams between the panels are. Thinned, it comes
// up through the skin in patches, so it's drawn this much further from the eye, as a part of the relief's depth
export const CRAFT_UNDER = 20;
const SINK = 0.025;
const ATTRS = [[0, 3, 0], [1, 3, 12], [2, 4, 24, 0x1401 /* UNSIGNED_BYTE */, true]];
// the turntable's camera: how far off it stands and how far it looks down, as the painter it replaces had them
const DIST = 3.5, ELEV = 0.26, COS_E = Math.cos(ELEV), SIN_E = Math.sin(ELEV);
// how far the relief stands off the glass and how deep it is, metres, and how long a new one takes to come up, seconds
const OFF = 0.006, DEEP = 0.05, RISE = 0.28;

const VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec4 aCol;
uniform mat4 uMVP, uBox;
uniform vec2 uTurn;
uniform float uGrow;
uniform vec4 uSink;
out vec4 vCol;   // (the same at every corner of a flat face; a smooth part's differ)
out vec3 vNor;
out vec3 vP;
out vec4 vBox;
void main() {
  vec4 p = vec4(aPos * uGrow, 1.0);
  gl_Position = uMVP * p;
  vBox = uBox * p;
  gl_Position -= uSink * (vBox.w * step(0.1, fract(aCol.a * 3.0 + 0.02)));
  // turned with the table and lit from a lamp that stands still
  vP = vec3(p.x * uTurn.x - p.y * uTurn.y, p.x * uTurn.y + p.y * uTurn.x, p.z);
  vNor = vec3(aNor.x * uTurn.x - aNor.y * uTurn.y, aNor.x * uTurn.y + aNor.y * uTurn.x, aNor.z);
  vCol = aCol;
}`;
const FS = linearOut(`#version 300 es
precision highp float;
in vec4 vCol;
in vec3 vNor;
in vec3 vP;
in vec4 vBox;
uniform vec3 uEye;
uniform vec3 uAcc;
uniform vec4 uStage;   // the part of the page it may be drawn on, in the model's own box: x0, x1, y0, y1
out vec4 outColor;
void main() {
  vec2 b = vBox.xy / vBox.w;
  if (b.x < uStage.x || b.x > uStage.y || b.y < uStage.z || b.y > uStage.w) discard;
  float kind = vCol.a * 3.0;
  if (kind > 2.5) { outColor = vec4(min(vCol.rgb * 1.12, vec3(1.0)), 1.0); return; }
  vec3 v = normalize(uEye - vP), n = normalize(vNor);
  if (dot(n, v) < 0.0) n = -n;
  const vec3 L = vec3(0.30, -0.42, 0.856);
  float key = max(dot(n, L), 0.0), up = 0.5 + 0.5 * n.z;
  vec3 c = vCol.rgb * (0.34 + 0.16 * up + 0.62 * key);
  float shine = pow(max(dot(n, normalize(L + v)), 0.0), 18.0);
  float edge = 1.0 - max(dot(n, v), 0.0); edge *= edge * edge;
  if (kind > 1.5) c = c * 0.8 + vec3(0.62, 0.74, 0.84) * (0.10 * up + 0.45 * shine + 0.30 * edge);
  else if (kind > 0.5) c = c * 0.86 + mix(vCol.rgb, vec3(1.0), 0.4) * (0.42 * shine + 0.12 * up * up);
  else c += vec3(0.24) * shine;
  c += uAcc * edge * 0.30;   // the light line of the page it stands on, round its edges
  outColor = vec4(min(c, vec3(1.0)), 1.0);
}`);

/** What turns a craft's own frame (fore, right, up) into its box on the page, then into the room: exported for the gate. */
export function craftMatrices(x, now) {
  const a = ((x.yaw || 0) + (x.spin || 0) * now) % (Math.PI * 2), c = Math.cos(a), s = Math.sin(a);
  const g = Math.max(0, Math.min(1, (now - (x.at || 0)) / RISE)), grow = 0.9 + 0.1 * (g * g * (3 - 2 * g));
  // its own camera, as rows of (fore, right, up, 1): along the page, up it, and away from the eye
  const X = [s * x.k[0], c * x.k[0], 0, 0];
  const W = [-c * COS_E, s * COS_E, -SIN_E, DIST];
  const Y = [-c * SIN_E * x.k[1], s * SIN_E * x.k[1], COS_E * x.k[1], 0].map((q, i) => q + x.k[2] * W[i]);
  // 1 at the nearest it can be and 0 at the furthest, straight in one over the distance so a flat face stays flat
  const R = Math.min(x.R, DIST - 0.2), b = 1 / (1 / (DIST - R) - 1 / (DIST + R)), a0 = -b / (DIST + R);
  const Z = W.map((q, i) => a0 * q + (i === 3 ? b : 0));
  const box = new Float32Array(16), room = new Float32Array(16);
  for (let i = 0; i < 4; i++) {
    box[i * 4] = X[i]; box[i * 4 + 1] = Y[i]; box[i * 4 + 2] = Z[i]; box[i * 4 + 3] = W[i];
    for (let j = 0; j < 3; j++) room[i * 4 + j] = x.o[j] * W[i] + x.r[j] * X[i] + x.u[j] * Y[i] + x.n[j] * (OFF * W[i] + DEEP * Z[i]);
    room[i * 4 + 3] = W[i];
  }
  return { turn: [c, s], grow, box, room };
}

export function createKioskCraft(gl) {
  let P = null, prog = null; const U = {}, vp = new Float32Array(16), mvp = new Float32Array(16);
  const held = new Map();   // room key -> { vao, st, ver, src, n, seen }
  const EYE = new Float32Array([DIST * COS_E, 0, DIST * SIN_E]);
  return {
    /** Draw `r.craftLive` through `VP` (the frame's) and the room's `M`, on frame `frame`. The caller puts its own program back. */
    draw(key, x, VP, M, frame) {
      if (!x?.batch?.n || !VP) return 0;
      if (!prog) {
        P ||= layerProgramAsync(gl, VS, FS, 'kiosk craft');   // compiled off the frame: the page shows without it till then
        if (!P.ready()) return 0;
        prog = P.p; for (const n of ['uMVP', 'uBox', 'uTurn', 'uGrow', 'uSink', 'uEye', 'uAcc', 'uStage']) U[n] = gl.getUniformLocation(prog, n);
      }
      let g = held.get(key);
      if (!g) { const vao = gl.createVertexArray(); held.set(key, (g = { vao, st: makeVertexStream(gl, vao, CRAFT_STRIDE, ATTRS), ver: null, src: null, n: 0, seen: 0 })); }
      if (g.ver !== x.ver || g.src !== x.batch) { g.st.write(x.batch.data, x.batch.n * CRAFT_STRIDE); g.ver = x.ver; g.src = x.batch; g.n = x.batch.n; }
      // ⚠ THE WALL CLOCK, not performance.now(): the page and the street's worker started at different times, and the
      // room goes from one to the other
      const m = craftMatrices(x, (performance.timeOrigin + performance.now()) / 1000);
      multiply(VP, new Float32Array(M), vp); multiply(vp, m.room, mvp);
      gl.useProgram(prog); applyLinOut(gl, prog);
      gl.uniformMatrix4fv(U.uMVP, false, mvp); gl.uniformMatrix4fv(U.uBox, false, m.box);
      const s = DEEP * SINK, n = x.n;
      gl.uniform4f(U.uSink, ...[0, 1, 2, 3].map((i) => s * (vp[i] * n[0] + vp[4 + i] * n[1] + vp[8 + i] * n[2])));
      gl.uniform2f(U.uTurn, m.turn[0], m.turn[1]); gl.uniform1f(U.uGrow, m.grow);
      gl.uniform3fv(U.uEye, EYE); gl.uniform3fv(U.uAcc, x.acc); gl.uniform4fv(U.uStage, x.stage);
      gl.bindVertexArray(g.vao);
      gl.drawArrays(gl.TRIANGLES, 0, g.n);
      gl.bindVertexArray(null);
      g.seen = frame;
      return g.n / 3;
    },
    /** Let go of the meshes of rooms not drawn for `keep` frames. */
    sweep(frame, keep) { for (const [k, g] of held) if (frame - g.seen > keep) { gl.deleteVertexArray(g.vao); gl.deleteBuffer(g.st.buf); held.delete(k); } },
    dispose() { for (const g of held.values()) { gl.deleteVertexArray(g.vao); gl.deleteBuffer(g.st.buf); } held.clear(); if (P?.p) gl.deleteProgram(P.p); P = prog = null; },
  };
}
