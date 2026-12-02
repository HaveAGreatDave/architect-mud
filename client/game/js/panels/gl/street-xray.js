// THE KILL, SEEN THROUGH: the rink's X-ray (gl/arena-xray.js) on the street. As a blow kills an enemy the picture goes
// dark and blue and you see through it, its flesh a faint shell and its skeleton lit inside, and the bone the blow
// landed on breaks. A critical killing blow to an arm, a leg or the head takes it off: the body is drawn without it
// and the piece flies, bone out of the end of it, and lands.
//
// The rink's X-ray is a pure function of its 21 joints (rink/rig.js), in feet, z up. The close-up figure (gl/street-hd.js)
// gives each bone a 3x4 row from bind space to the room frame (metres, y up), so the joints are its bones' rest points
// through those rows, taken to the rink's frame here. Its 'world' is a stand-in with one body.
//
// ⚠ HANDEDNESS. GLASS's tiles are x east, y south, z up, which is left-handed, and the rink works its body frame out with
// a cross product (forward = left × up), so a skull built straight in tiles faces backwards. The rink frame here is the
// tiles' with y turned over, and the model matrix turns it back.
//
// GORE is the rink's own setting (gameday-rink.js, localStorage 'rinkXrayGore'): full (organs, blood), bones, or off
// (no X-ray and no limbs off).
import { buildXray } from './arena-xray.js';
import * as AM from './arena-mesh.js';
export { AM };
import { FIGURE_BONES } from '../figure.js';
import { linearOut, applyLinOut } from './colour.js';
import { layerProgram } from './programs.js';

const FT = 3.2808;
// The figure's bones, by name, for the rink's 21 joints: [bone, lift in metres up its own length (the head's middle)]
const B = Object.fromEntries(FIGURE_BONES.map(([n], i) => [n, i]));
const JOINTS = ['pelvis', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'toeL', 'toeR'];
// each bone's rest point, bind space (FIGURE_BONES: [name, parent, offset from the parent])
const REST = [];
FIGURE_BONES.forEach(([, p, o], i) => { REST[i] = p < 0 ? o.slice() : [REST[p][0] + o[0], REST[p][1] + o[1], REST[p][2] + o[2]]; });
const HEAD_UP = 0.1;   // metres from the head bone's root to the skull's middle

// The bones each part takes off with it, and the bone it's cut from
const SEVER = {
  head: { bones: ['head'], at: 'head' },
  left_arm: { bones: ['uarmL', 'farmL', 'handL'], at: 'uarmL', rink: 'armL' },
  right_arm: { bones: ['uarmR', 'farmR', 'handR'], at: 'uarmR', rink: 'armR' },
  left_leg: { bones: ['thighL', 'shinL', 'footL', 'toeL'], at: 'thighL', rink: 'legL' },
  right_leg: { bones: ['thighR', 'shinR', 'footR', 'toeR'], at: 'thighR', rink: 'legR' },
};
// the bone the X-ray breaks, by the part the blow landed on
const BONE_OF = { head: 'skull', torso: 'ribs', left_arm: 'humerusL', right_arm: 'humerusR', left_leg: 'femurL', right_leg: 'femurR' };

export function xrayGore() {
  try { const v = globalThis.localStorage?.getItem('rinkXrayGore'); return ['full', 'bones', 'off'].includes(v) ? v : 'full'; } catch { return 'full'; }
}
export const severable = (part) => !!SEVER[part];

const ap = (rows, b, p) => { const o = b * 12; return [rows[o] * p[0] + rows[o + 1] * p[1] + rows[o + 2] * p[2] + rows[o + 3], rows[o + 4] * p[0] + rows[o + 5] * p[1] + rows[o + 6] * p[2] + rows[o + 7], rows[o + 8] * p[0] + rows[o + 9] * p[1] + rows[o + 10] * p[2] + rows[o + 11]]; };
// room metres (X, Y up, Z) to the rink frame (feet, z up, y turned over): see the header
const toRink = (q) => [q[0] * FT, -q[2] * FT, q[1] * FT];

// The 21 joints, in the rink frame, from a posed figure's rows. The stick's three are put at the right hand.
export function jointsOf(rows) {
  const J = JOINTS.map((n) => {
    const b = B[n], p = REST[b];
    return toRink(ap(rows, b, n === 'head' ? [p[0], p[1] + HEAD_UP, p[2]] : p));
  });
  J.push(J[9].slice(), J[9].slice(), J[9].slice());
  return J;
}

// Takes `part` off a posed figure: each of its bones is shrunk to nothing at the point it's cut from, so what's left
// of the body closes over the stump. In place on the rows. Returns the piece's joints (rink frame) before the cut, for
// the piece that flies.
export function sever(rows, part) {
  const S = SEVER[part];
  if (!S) return null;
  const piece = S.bones.map((n) => toRink(ap(rows, B[n], REST[B[n]])));
  if (part !== 'head') { const end = S.bones[S.bones.length - 1]; piece.push(toRink(ap(rows, B[end], REST[B[end]].map((v, k) => v + (k === 1 ? -0.08 : 0))))); }
  else piece.push(toRink(ap(rows, B.head, [REST[B.head][0], REST[B.head][1] + 0.2, REST[B.head][2]])));
  const cut = ap(rows, B[S.at], REST[B[S.at]]);
  for (const n of S.bones) {
    const o = B[n] * 12, k = 0.002;
    const r = rows.slice(o, o + 12);
    for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) rows[o + i] = r[i] * k;
    const p = REST[B[n]];
    for (let row = 0; row < 3; row++) rows[o + row * 4 + 3] = cut[row] - k * (r[row * 4] * p[0] + r[row * 4 + 1] * p[1] + r[row * 4 + 2] * p[2]);
  }
  return piece;
}

// One frame of X-ray for a body: { solid, glow } batches in the rink frame. `x` { seed, part, d (seconds from the
// blow), missing (rink part names) }.
export function xrayBatches(J, x, gore, out) {
  AM.reset(out.solid); AM.reset(out.glow);
  const body = { seed: x.seed, side: 0, missing: x.missing || {} };
  const W = { bodies: () => [body], rigOf: () => J, limbs: x.limbs || [] };
  buildXray(out, W, { seed: x.seed, side: 0, bone: BONE_OF[x.part] || 'ribs', d: x.d }, gore);
  return out;
}

// A piece that came off: its joints (rink frame) thrown out from the body and turned over, falling to the ground (z 0
// in the rink frame is the street) and lying there. Returns the piece's joints this moment.
export function limbAt(L, t) {
  const g = 32;   // feet a second a second
  const tl = Math.max(0, t), land = L.land ?? (L.land = solveLand(L));
  const tt = Math.min(tl, land);
  const spin = L.spin * tt;
  const c = Math.cos(spin), s = Math.sin(spin);
  return L.pts.map((p) => {
    const q = [p[0] - L.mid[0], p[1] - L.mid[1], p[2] - L.mid[2]];
    // turned about the axis across its throw
    const r = [q[0] * c - q[2] * s * L.ax[0], q[1] * c - q[2] * s * L.ax[1], q[2] * c + (q[0] * L.ax[0] + q[1] * L.ax[1]) * s];
    return [L.mid[0] + L.v[0] * tt + r[0], L.mid[1] + L.v[1] * tt + r[1], Math.max(0.15, L.mid[2] + L.v[2] * tt - 0.5 * g * tt * tt + r[2])];
  });
  function solveLand(Q) { const a = 0.5 * g, b = Q.v[2], cc = Q.mid[2] - 0.2; return (b + Math.sqrt(b * b + 4 * a * cc)) / (2 * a); }
}
export function throwLimb(pts, from, seed) {
  const mid = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length, a[2] + p[2] / pts.length], [0, 0, 0]);
  let dx = mid[0] - from[0], dy = mid[1] - from[1];
  const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
  const r = (k) => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  const sp = 7 + 6 * r(1);
  return { pts, mid, v: [dx * sp, dy * sp, 9 + 6 * r(2)], spin: 8 + 10 * r(3), ax: [-dy, dx] };
}
// The piece as a mesh: the sleeve or the trouser leg, the hand or the boot, and the stump's end red with bone in it.
export function limbBatch(b, P, part, gore, cloth = [0.24, 0.22, 0.2, 1]) {
  const SKIN = [0.78, 0.58, 0.48, 1], RED = [0.55, 0.03, 0.03, 1], BONE = [0.88, 0.9, 0.86, 1];
  if (part === 'head') {
    AM.sphere(b, P[1], 0.38, SKIN, 10, 7);
    if (gore !== 'off') AM.sphere(b, P[0], 0.17, gore === 'full' ? RED : BONE, 8, 5);
    return b;
  }
  const leg = /leg/.test(part);
  for (let i = 1; i < P.length; i++) AM.tube(b, P[i - 1], P[i], (leg ? 0.26 : 0.18) * (1 - 0.15 * i), (leg ? 0.22 : 0.15) * (1 - 0.15 * i), i === P.length - 1 && !leg ? SKIN : cloth, 8);
  AM.sphere(b, P[P.length - 1], leg ? 0.2 : 0.14, leg ? [0.1, 0.09, 0.08, 1] : SKIN, 8, 5);
  if (gore !== 'off') { AM.sphere(b, P[0], leg ? 0.24 : 0.17, gore === 'full' ? RED : BONE, 8, 5); AM.sphere(b, P[0], 0.07, BONE, 6, 4); }
  return b;
}

// ── drawing ────────────────────────────────────────────────────────────────────────────────────────────────────────
// arena-mesh.js's vertex: position 3, normal 3, colour 4 (display), uv 2, a textured flag 1.
const VS = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec4 aCol;
uniform mat4 uVP; uniform mat4 uModel;
out vec3 vNor; out vec4 vCol;
void main() { vNor = mat3(uModel) * aNor; vCol = aCol; gl_Position = uVP * uModel * vec4(aPos, 1.0); }`;
const FS = linearOut(`#version 300 es
precision highp float;
in vec3 vNor; in vec4 vCol;
uniform float uLit; uniform float uA;
out vec4 outColor;
void main() {
  vec3 c = vCol.rgb;
  if (uLit > 0.5) { vec3 n = normalize(vNor + vec3(1e-5)); float d = max(dot(n, normalize(vec3(0.3, 0.4, 0.86))), 0.0); c *= 0.55 + 0.6 * d; }
  outColor = vec4(c * uA, uA * vCol.a);
}`);
// the veil: two triangles over the whole screen in clip space, a dark blue (premultiplied at uA)
const VEIL = (() => {
  const d = new Float32Array(6 * AM.STRIDE);
  [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(([x, y], i) => d.set([x, y, 0, 0, 0, 1, 0.01, 0.03, 0.09, 1, 0, 0, 0], i * AM.STRIDE));
  return d;
})();
const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function createStreetXray(gl) {
  let prog = null, dead = false, vao = null, buf = null, cap = 0;
  const u = {};
  function program() {
    if (prog || dead) return prog;
    try {
      prog = layerProgram(gl, VS, FS, 'street-xray', [[0, 'aPos'], [1, 'aNor'], [2, 'aCol']]);
      for (const k of ['uVP', 'uModel', 'uLit', 'uA']) u[k] = gl.getUniformLocation(prog, k);
      vao = gl.createVertexArray(); buf = gl.createBuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      const F = 4 * AM.STRIDE;
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, F, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, F, 12);
      gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, F, 24);
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    } catch (e) { dead = true; prog = null; console.warn('street-xray:', e); }
    return prog;
  }
  function put(data, n) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const bytes = n * AM.STRIDE * 4;
    if (bytes > cap) { cap = bytes * 2; gl.bufferData(gl.ARRAY_BUFFER, cap, gl.DYNAMIC_DRAW); }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data.subarray(0, n * AM.STRIDE));
  }
  return {
    // `items` [{ solid, glow, k (the X-ray's strength, 0..1), M (rink frame to tiles) }] and the pieces [{ batch, M }].
    // The picture darkens and goes blue by the strongest X-ray's k first, then the shells add over it with no depth,
    // then the bones, lit, over everything.
    draw(items, pieces, VP) {
      if ((!items.length && !pieces.length) || !program()) return 0;
      gl.useProgram(prog); applyLinOut(gl, prog);
      gl.bindVertexArray(vao);
      const k = items.reduce((a, x) => Math.max(a, x.k || 0), 0);
      if (k > 0.01) {
        put(VEIL, 6);
        gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.uniformMatrix4fv(u.uVP, false, I4); gl.uniformMatrix4fv(u.uModel, false, I4);
        gl.uniform1f(u.uLit, 0); gl.uniform1f(u.uA, 1);
        gl.uniform1f(u.uA, 0.78 * k);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }
      gl.uniformMatrix4fv(u.uVP, false, new Float32Array(VP));
      for (const x of items) {
        gl.uniformMatrix4fv(u.uModel, false, new Float32Array(x.M));
        if (x.glow.n) {
          gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
          gl.uniform1f(u.uLit, 0); gl.uniform1f(u.uA, x.k);
          put(x.glow.data, x.glow.n); gl.drawArrays(gl.TRIANGLES, 0, x.glow.n);
        }
        // the bones over everything, the body's own included: that's the seeing through (no depth clear, which the
        // passes after this one need)
        if (x.solid.n) {
          gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
          gl.uniform1f(u.uLit, 1); gl.uniform1f(u.uA, 1);
          put(x.solid.data, x.solid.n); gl.drawArrays(gl.TRIANGLES, 0, x.solid.n);
        }
      }
      // the pieces that came off, in the world like anything else
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND);
      gl.uniform1f(u.uLit, 1); gl.uniform1f(u.uA, 1);
      for (const p of pieces) {
        if (!p.batch.n) continue;
        gl.uniformMatrix4fv(u.uModel, false, new Float32Array(p.M));
        put(p.batch.data, p.batch.n); gl.drawArrays(gl.TRIANGLES, 0, p.batch.n);
      }
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      return items.length + pieces.length;
    },
  };
}
// The rink frame to the window's tiles, about the anchor `A` (tiles) with `s` tiles a metre (gl/street-hd.js env)
export function rinkToTiles(A, s) { const k = s / FT; return [k, 0, 0, 0, 0, -k, 0, 0, 0, 0, k, 0, A[0], A[1], A[2], 1]; }
