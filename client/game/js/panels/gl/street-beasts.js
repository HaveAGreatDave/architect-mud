// BEASTS AND MACHINES IN THE STREET: an enemy whose bestiary recipe is a beast-kit build (gl/bestiary.js `build`: four
// legs, crawlers, long things, heaps, fliers, machines), drawn in GLASS on foot (windshield.js drawStreetFoes,
// plugins/streetfoes). People and what used to be people are the close-up figure's, not this.
//
// Each kind is built once, standing, in metres (beast-kit.js beastMesh, the recipe's build at t = 0, as the Room Stage's
// beasts and the bestiary page build it) and uploaded once. What it's doing is all in where it's put: the record says
// how far it has lunged, reared, rolled and sunk, and its matrix does the rest, so a beast costs one draw and no
// rebuild a frame. Lit with the house's flat bands, so it sits with the comic figures round it.
//
// A record (windshield.js pushes it into the fauna sink with `beast` set; gl/context.js splits it out):
//   { beast: 1, tp, x, y, z (tiles, the window's frame), hd (radians, the way it faces, as atan2(dy, dx)), k (size),
//     a (alpha), lum, lx, ly (the sun's way), p: { lunge, rear, roll, sink, jolt, side } (metres and radians),
//     bones (a rigged kind only) }
//
// A RIGGED KIND (a recipe with `rig`, as the K9's in gl/k9-rig.js) is built once standing with each piece tagged by its
// bone (`build(M, 0, { bind: true })`), the bone's index carried in the vertex's first uv. Its record carries `bones`,
// one 4×4 a bone (bind to posed, column-major, at most RIG_MAX), and the vertex shader poses it, so its legs walk and
// its jaw opens at the cost of one uniform upload. What its rig decides is windshield.js rigPose's.
import { createBatch, STRIDE } from './ballpark-mesh.js';
import { viewProjMatrix, multiply } from './camera.js';
import { linearOut, applyLinOut, LIN, linRgb } from './colour.js';
import { layerProgram } from './programs.js';
import { m2t } from '../../../../shared/world-scale.js';
import { HOUSE, turnInkOf } from './house-style.js';
// the X-ray (gl/street-xray.js, with the rink's mesh code), loaded the first time a beast dies or loses a limb
let XR = null, _xrP = null;
const xrNow = () => { if (!XR && !_xrP) _xrP = import('./street-xray.js').then((m) => { XR = m; }).catch(() => { _xrP = null; }); return XR; };

// The bestiary and the kit, loaded the first time an enemy needs them: the GL core imports this file, and most frames
// have no enemy in them. Null until they're in.
let KIT = null, _kitP = null;
export function streetKit() {
  // the WARDEN pole's pieces (warden-model.js) are built and drawn the same way as a bestiary entry
  if (!KIT && !_kitP) _kitP = Promise.all([import('./bestiary.js'), import('./beast-kit.js'), import('./warden-model.js')])
    .then(([b, k, w]) => { KIT = { BESTIARY: { ...w.WARDEN_PROPS, ...b.BESTIARY }, stretchRows: b.stretchRows, beastMesh: k.beastMesh, toBatch: k.toBatch, toBatchRows: k.toBatchRows, placeAt: k.placeAt, extentOf: k.extentOf, boneXf: k.boneXf }; })
    .catch((e) => { console.warn('street-beasts: kit', e); KIT = null; });
  return KIT;
}

export const RIG_MAX = 32;
// THE INK (2026-12-17): the line round a beast, as round the close-up figure beside it (gl/street-hd.js: the house ink,
// uInk.x metres of push held between HOUSE.px pixels of a 900-high picture). The same mesh drawn first with uInkOn: each
// vertex pushed out along its normal on the screen, and set uBackT tiles further along the eye's ray, so the body covers
// it and the line shows round its edge. Clip z is uZ.x · w + uZ.y for a perspective camera (clipZOf); with any other,
// uZ.x is −1e9 and the push is uInk.w of the depth. A fur shell gets no line (ink.js says why).
const VS = `#version 300 es
in vec3 aPos; in vec3 aNor; in vec3 aCol; in float aMat; in float aBone;
uniform mat4 uVP; uniform mat4 uModel;
uniform int uRig; uniform mat4 uBones[${RIG_MAX}];
uniform highp int uInkOn; uniform vec4 uInk; uniform vec2 uRes; uniform vec2 uZ; uniform float uBackT;
out vec3 vNor; out vec3 vCol; flat out float vMat; out vec3 vLocal;
void main() {
  vec4 p = vec4(aPos, 1.0); vec3 n = aNor;
  if (uRig == 1) { mat4 B = uBones[clamp(int(aBone + 0.5), 0, ${RIG_MAX - 1})]; p = B * p; n = mat3(B) * n; }
  vNor = mat3(uModel) * n; vCol = aCol; vMat = aMat; vLocal = aPos;
  vec4 c = uVP * uModel * p;
  if (uInkOn == 1) {
    if (aMat > 49.5 && aMat < 65.5) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
    float nl = dot(n, n);
    if (nl > 0.01 && c.w > 0.0) {
      vec4 cn = uVP * uModel * vec4(p.xyz + n * inversesqrt(nl) * uInk.x, 1.0);
      vec2 d = (cn.xy / max(cn.w, 1e-3) - c.xy / c.w) * uRes * 0.5;
      float L = length(d);
      if (L > 1e-4) c.xy += d / L * clamp(L, uInk.y, uInk.z) / (uRes * 0.5) * c.w;
    }
    // never pushed across the near plane (ink.js says why)
    if (c.w > 0.0 && c.z + c.w >= 0.0) c.z = uZ.x > -1e8 ? (uZ.x + uZ.y / (c.w + uBackT)) * c.w : c.z + uInk.w * c.w;
  }
  gl_Position = c;
}`;
// clip z as a function of clip w for this view-projection (column-major): [a, b] with z = a·w + b, or [−1e9, 0] when the
// camera isn't a plain perspective one (an ortho camera, or a mirror's slanted near plane)
function clipZOf(m) {
  const w = [m[3], m[7], m[11]], i = [0, 1, 2].reduce((b, k) => (Math.abs(w[k]) > Math.abs(w[b]) ? k : b), 0);
  if (Math.abs(w[i]) < 1e-9) return [-1e9, 0];
  const a = [m[2], m[6], m[10]][i] / w[i];
  const off = Math.abs(m[2] - a * m[3]) + Math.abs(m[6] - a * m[7]) + Math.abs(m[10] - a * m[11]);
  if (off > 1e-5 * (Math.abs(m[2]) + Math.abs(m[6]) + Math.abs(m[10]) + 1e-9)) return [-1e9, 0];
  return [a, m[14] - a * m[15]];
}
const INK_BACK_M = 0.04;   // how far behind itself the line is set, metres
const FS = linearOut(`#version 300 es
precision highp float;
in vec3 vNor; in vec3 vCol; flat in float vMat; in vec3 vLocal;
uniform vec3 uSun; uniform float uLum; uniform float uA;
// cuts (a limb off, CUT below): up to four boxes in the beast's own metres. uKeep 0 drops what's in them (the body),
// 1 keeps only what's in the first (the piece that came off). uGhost: the X-ray's shell, a flat blue added on.
uniform int uCutN; uniform vec3 uLo[4]; uniform vec3 uHi[4]; uniform int uKeep; uniform float uGhost;
// highp: the vertex shader reads uInkOn too, and an int is highp there and mediump here by default, which won't link
uniform highp int uInkOn; uniform vec3 uInkCol;
out vec4 outColor;
bool inBox(int i) { return all(greaterThanEqual(vLocal, uLo[i])) && all(lessThanEqual(vLocal, uHi[i])); }
vec3 toSrgb(vec3 c) { c = max(c, vec3(0.0)); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
void main() {
  if (uKeep == 1) { if (!inBox(0)) discard; }
  else for (int i = 0; i < 4; i++) { if (i < uCutN && inBox(i)) discard; }
  // the ink is the house's, as the figure's (street-hd.js uCol), and the cuts above take it with the body
  if (uInkOn == 1) { outColor = vec4(uInkCol, 1.0); return; }
  if (uGhost > 0.0) { outColor = vec4(vec3(0.2, 0.62, 0.78) * 0.22 * uGhost, 0.0); return; }
  vec3 n = normalize(vNor);
  // the house's bands: a lit side, a mid and a shadow, with a little of the sky in the shadow
  float d = dot(n, uSun);
  float band = d > 0.45 ? 1.0 : d > 0.0 ? 0.72 : 0.46;
  vec3 c = vCol * band * uLum;
  // GLOW and PULSE (beast-kit.js) light themselves
  if (vMat > 39.5 && vMat < 47.5 && abs(vMat - 45.0) > 0.5 && abs(vMat - 46.0) > 0.5) c = vCol * 1.6;
  outColor = vec4(toSrgb(c) * uA, uA);
}`);

// ── LIMBS OFF A BEAST ────────────────────────────────────────────────────────────────────────────────────────────────
// A beast's mesh is one piece, built whole, so a part comes off it as a box in its own metres (X its left, Y up, Z ahead,
// from its extents): the front for a head or a maw, the back for a tail, low at a corner for a leg (a four-legged
// beast's "arms" are its forelegs), low down one side for a crawler's side of legs, out along one side for a wing.
const CUT_LOW = 0.48;   // how far up its height a leg's box reaches
export function cutBox(K, part) {
  if (!K || !part) return null;
  const [lo, hi] = [K.lo, K.hi], L = K.len, midZ = (lo[2] + hi[2]) / 2, legTop = lo[1] + (hi[1] - lo[1]) * CUT_LOW, big = 99;
  const air = K.group === 'air';
  switch (part) {
    case 'head': case 'maw': case 'horns': return K.group === 'heap' ? null : [[-big, -big, hi[2] - 0.26 * L], [big, big, big]];
    case 'tail': return [[-big, -big, -big], [big, big, lo[2] + 0.2 * L]];
    case 'left_arm': return air ? [[K.wide * 0.18, -big, -big], [big, big, big]] : [[0.02, -big, midZ], [big, legTop, big]];
    case 'right_arm': return air ? [[-big, -big, -big], [-K.wide * 0.18, big, big]] : [[-big, -big, midZ], [-0.02, legTop, big]];
    case 'left_leg': return [[0.02, -big, -big], [big, legTop, midZ]];
    case 'right_leg': return [[-big, -big, -big], [-0.02, legTop, midZ]];
    case 'left_legs': return [[0.02, -big, -big], [big, legTop, big]];
    case 'right_legs': return [[-big, -big, -big], [-0.02, legTop, big]];
    default: return null;
  }
}

// ── A BEAST SEEN THROUGH ─────────────────────────────────────────────────────────────────────────────────────────────
// The rink's X-ray is a person's skeleton; a beast gets one for its kind, in its own metres off its extents, in the
// rink's colours (arena-mesh.js batch): a spine with a skull on the front, ribs, and legs for the four-legged (four) and
// the crawlers (six, chitin rather than bone); a long thing is a spine and ribs its whole length; a flier, wing bones; a
// heap has no bones, only its insides; a machine, its chassis lit amber. The part the blow landed on breaks: split and
// pushed apart by `d` (seconds from the blow, slowed), with chips off it, and a flash.
const XRAY_MS = 1300;
const BONE = [0.84, 0.92, 1, 1], CHITIN = [0.7, 0.86, 0.78, 1], GUT = [0.62, 0.12, 0.12, 1], WIRE = [1, 0.72, 0.25, 1];
function beastSkeleton(AM, b, K, part, d, gore, id) {
  const [lo, hi] = [K.lo, K.hi], L = K.len, H = hi[1] - lo[1], W = K.wide, g = K.group;
  const sy = lo[1] + H * (g === 'long' ? 0.5 : 0.62), z0 = lo[2] + 0.12 * L, z1 = hi[2] - 0.16 * L, midZ = (lo[2] + hi[2]) / 2;
  const crack = Math.max(0, Math.min(1, d / 0.12)), gap = 0.06 * crack;
  // a bone, broken at its middle if it's the one: the halves pushed apart along it
  const bone = (A, Bp, r, col, broken) => {
    if (!broken || crack <= 0) { AM.tube(b, A, Bp, r, r * 0.85, col, 6); return; }
    const m = A.map((v, i) => (v + Bp[i]) / 2), dir = Bp.map((v, i) => v - A[i]), dl = Math.hypot(...dir) || 1, u = dir.map((v) => v / dl * gap);
    AM.tube(b, A, m.map((v, i) => v - u[i]), r, r, col, 6); AM.tube(b, m.map((v, i) => v + u[i]), Bp, r, r * 0.85, col, 6);
    for (let i = 0; i < 5; i++) AM.sphere(b, m.map((v, k) => v + Math.sin(i * 7.1 + k * 3.3 + id.length) * 0.08 * crack), 0.012 + 0.01 * (i % 2), col, 5, 4);
  };
  const hit = (p) => part === p;
  if (g === 'machine') {
    // the chassis, lit: a frame of struts round its middle and a core
    const y0 = lo[1] + H * 0.25, y1 = hi[1] - H * 0.2, x = W * 0.35;
    for (const [a, c] of [[[-x, y0, z0], [x, y0, z0]], [[-x, y0, z1], [x, y0, z1]], [[-x, y0, z0], [-x, y0, z1]], [[x, y0, z0], [x, y0, z1]], [[0, y0, midZ], [0, y1, midZ]]])
      bone(a, c, 0.015, WIRE, hit('torso'));
    AM.sphere(b, [0, (y0 + y1) / 2, midZ], Math.min(W, H) * 0.18, WIRE, 8, 6);
    return b;
  }
  if (g === 'heap') {
    if (gore === 'full') for (let i = 0; i < 6; i++) AM.sphere(b, [Math.sin(i * 2.1) * W * 0.2, lo[1] + H * (0.3 + 0.08 * (i % 3)), midZ + Math.cos(i * 1.7) * L * 0.2], Math.min(W, H) * 0.12, GUT, 7, 5);
    return b;
  }
  const col = g === 'crawl' ? CHITIN : BONE;
  // the spine, and the skull on its front
  const wave = g === 'long' ? (z) => Math.sin((z - lo[2]) / L * Math.PI * 3) * W * 0.25 : () => 0;
  const N = g === 'long' ? 10 : 4;
  for (let i = 0; i < N; i++) {
    const za = z0 + (z1 - z0) * i / N, zb = z0 + (z1 - z0) * (i + 1) / N;
    bone([wave(za), sy, za], [wave(zb), sy, zb], Math.max(0.01, H * 0.035), col, hit('torso') && i === Math.floor(N / 2));
  }
  AM.sphere(b, [wave(z1), sy + H * 0.04, z1 + 0.06 * L], Math.max(0.02, Math.min(W, H) * 0.16), col, 9, 7);
  if (hit('head') || hit('maw')) bone([0, sy, z1], [0, sy + H * 0.05, z1 + 0.12 * L], Math.max(0.012, H * 0.05), col, true);
  // ribs, hooped down from the spine
  const ribZ0 = g === 'long' ? z0 : z0 + (z1 - z0) * 0.35, ribZ1 = g === 'long' ? z1 : z0 + (z1 - z0) * 0.8, rn = g === 'long' ? 12 : 5;
  for (let i = 0; i <= rn; i++) {
    const z = ribZ0 + (ribZ1 - ribZ0) * i / rn, w = W * (g === 'long' ? 0.3 : 0.42), dy = H * (g === 'long' ? 0.25 : 0.32);
    for (const sd of [1, -1]) bone([wave(z), sy, z], [wave(z) + sd * w, sy - dy, z], Math.max(0.006, H * 0.018), col, hit('torso') && i === 2 && sd === 1);
  }
  // legs: down from the spine to the ground, a knee in each
  const legs = g === 'four' || g === 'thorn' ? [['left_arm', 1, z1 - 0.1 * L], ['right_arm', -1, z1 - 0.1 * L], ['left_leg', 1, z0 + 0.1 * L], ['right_leg', -1, z0 + 0.1 * L]]
    : g === 'crawl' ? [0, 1, 2].flatMap((k) => [['left_legs', 1, z0 + (z1 - z0) * (0.2 + 0.3 * k)], ['right_legs', -1, z0 + (z1 - z0) * (0.2 + 0.3 * k)]]) : [];
  for (const [p, sd, z] of legs) {
    const hip = [sd * W * 0.25, sy - H * 0.05, z], knee = [sd * W * (g === 'crawl' ? 0.6 : 0.3), lo[1] + H * 0.35, z + 0.03 * L], foot = [sd * W * (g === 'crawl' ? 0.7 : 0.28), lo[1], z];
    bone(hip, knee, Math.max(0.008, H * 0.03), col, hit(p)); bone(knee, foot, Math.max(0.007, H * 0.025), col, false);
  }
  if (g === 'air') for (const [p, sd] of [['left_arm', 1], ['right_arm', -1]]) bone([0, sy, midZ], [sd * W * 0.48, sy + H * 0.1, midZ - 0.1 * L], Math.max(0.006, H * 0.03), col, hit(p));
  if (gore === 'full') AM.sphere(b, [0, sy - H * 0.12, midZ], Math.min(W, H) * 0.14, GUT, 7, 5);
  return b;
}

export function createStreetBeasts(gl) {
  let prog = null, dead = false;
  const u = {};
  const kinds = new Map();   // tp -> { vao, buf, n, hc, len } or null (not a build, or it failed)
  let dyn = null;            // drawBatches' streamed buffer
  // the vertex layout (ballpark-mesh.js vtx: position, normal, uv, colour, material) on a VAO and its buffer
  function setup(vao, buf) {
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    const F = 4 * STRIDE;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, F, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, F, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, F, 32);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, F, 44);
    gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 1, gl.FLOAT, false, F, 24);   // a rigged kind's bone (its uv)
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  function program() {
    if (prog || dead) return prog;
    try {
      const p = layerProgram(gl, VS, FS, 'street-beasts', [[0, 'aPos'], [1, 'aNor'], [2, 'aCol'], [3, 'aMat'], [4, 'aBone']]);
      for (const k of ['uVP', 'uModel', 'uSun', 'uLum', 'uA', 'uCutN', 'uKeep', 'uGhost', 'uRig', 'uInkOn', 'uInk', 'uRes', 'uZ', 'uBackT', 'uInkCol']) u[k] = gl.getUniformLocation(p, k);
      u.uBones = gl.getUniformLocation(p, 'uBones');
      u.uLo = gl.getUniformLocation(p, 'uLo'); u.uHi = gl.getUniformLocation(p, 'uHi');
      prog = p;
    } catch (e) { dead = true; console.warn('street-beasts: shader', e); }
    return prog;
  }

  // One kind, built and uploaded the first time it's asked for.
  function kind(tp) {
    if (kinds.has(tp)) return kinds.get(tp);
    const X = streetKit();
    if (!X) return null;
    const { BESTIARY, beastMesh, toBatch, placeAt, extentOf } = X;
    let K = null;
    try {
      const rcp = BESTIARY[tp];
      if (rcp && rcp.build) {
        const M = beastMesh(), rig = rcp.rig && rcp.rig.n <= RIG_MAX ? rcp.rig : null;
        rcp.build(M, 0, rig ? { bind: true } : undefined);
        const b = createBatch(8192);
        toBatch(b, M, placeAt([0, 0, 0], [0, 0, 1]));
        // a rigged kind's bones into the uv slot (this shader reads no uv); untagged pieces ride the first bone
        if (rig) for (let i = 0; i < b.n; i++) b.data[i * STRIDE + 6] = Math.max(0, M.B[i]);
        const [lo, hi] = extentOf(M);
        const vao = gl.createVertexArray(), buf = gl.createBuffer();
        setup(vao, buf);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, b.data.subarray(0, b.n * STRIDE), gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        K = { vao, buf, n: b.n, lo, hi, group: rcp.group || '', rig: rig ? rig.n : 0, hc: Math.max(0.05, (hi[1] + lo[1]) / 2), len: Math.max(0.2, hi[2] - lo[2]), wide: Math.max(0.1, hi[0] - lo[0]) };
      }
    } catch (e) { console.warn('street-beasts:', tp, e); K = null; }
    kinds.set(tp, K);
    return K;
  }

  const flying = new Map();   // 'id|part' -> a piece in the air or on the ground
  const xrayOut = [];
  let xl = null;
  // the cut boxes into the shader: [lo, hi] each, at most four
  // a record's bones on (a rigged kind with them), or off
  function setRig(K, bones) {
    const on = !!(K && K.rig && bones && bones.length >= K.rig * 16);
    gl.uniform1i(u.uRig, on ? 1 : 0);
    if (on) gl.uniformMatrix4fv(u.uBones, false, bones.length > RIG_MAX * 16 ? bones.subarray(0, RIG_MAX * 16) : bones);
  }
  // the ink's uniforms for this frame's camera and picture; inked() draws the bound mesh's line, then turns it off
  function inkSetup(VP) {
    const H = gl.drawingBufferHeight, k = H / 900, z = clipZOf(VP);
    gl.uniform2f(u.uRes, gl.drawingBufferWidth, H);
    gl.uniform4f(u.uInk, 0.01, HOUSE.px[0] * k, HOUSE.px[1] * k, 0.0004);
    gl.uniform2f(u.uZ, z[0], z[1]);
    gl.uniform1f(u.uBackT, m2t(INK_BACK_M));
    gl.uniform3fv(u.uInkCol, LIN.out ? linRgb(HOUSE.ink) : HOUSE.ink);
    gl.uniform1i(u.uInkOn, 0);
    inkNow = HOUSE.ink;
  }
  function inked(n) {
    gl.uniform1i(u.uInkOn, 1);
    gl.drawArrays(gl.TRIANGLES, 0, n);
    gl.uniform1i(u.uInkOn, 0);
  }
  // whose turn it is in a fight (house-style.js turnInkOf): the record's line colour, the house ink otherwise. The
  // width stays the house's: a beast's line is pushed out along its normals, not widened per pixel.
  let inkNow = null;
  function inkFor(r) {
    const T = turnInkOf(r.turn), c = T ? T.col : HOUSE.ink;
    if (c === inkNow) return;
    inkNow = c;
    gl.uniform3fv(u.uInkCol, LIN.out ? linRgb(c) : c);
  }
  function setCuts(boxes, keep) {
    const b = boxes.filter(Boolean).slice(0, 4), lo = new Float32Array(12), hi = new Float32Array(12);
    b.forEach(([l, h], i) => { lo.set(l, i * 3); hi.set(h, i * 3); });
    gl.uniform1i(u.uCutN, b.length); gl.uniform1i(u.uKeep, keep);
    gl.uniform3fv(u.uLo, lo); gl.uniform3fv(u.uHi, hi);
  }
  // A piece's place: where its beast stood when it came off (absolute tiles, back into the window's frame by wx, wy),
  // thrown out the way the part faces and up, turning end over end, falling and lying where it lands.
  function pieceModel(F, K, wx, wy, now) {
    const t = Math.max(0, (now - F.t0) / 1000), [lo, hi] = F.box, c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    const out = [Math.sign(c[0]) || 0, 0, Math.sign(c[2] - (K.lo[2] + K.hi[2]) / 2) || 0], ol = Math.hypot(out[0], out[2]) || 1;
    const sp = 2.2 + (F.seed % 7) * 0.2, up = 2.6, g = 9.8, land = (up + Math.sqrt(up * up + 2 * g * c[1])) / g, tt = Math.min(t, land);
    const pos = [out[0] / ol * sp * tt, up * tt - 0.5 * g * tt * tt, out[2] / ol * sp * tt];
    const spin = (5 + (F.seed % 5)) * tt, cs = Math.cos(spin), sn = Math.sin(spin);
    // T(c + pos) · Rx(spin) · T(-c), with the piece's lowest point kept off the ground once it's down
    const L = [1, 0, 0, 0, 0, cs, sn, 0, 0, -sn, cs, 0, 0, 0, 0, 1];
    const T1 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, c[0] + pos[0], Math.max((hi[1] - lo[1]) * 0.3, c[1] + pos[1]), c[2] + pos[2], 1];
    const T0 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -c[0], -c[1], -c[2], 1];
    const base = modelOf({ x: F.base.ax - wx, y: F.base.ay - wy, z: F.base.z, hd: F.base.hd, k: F.base.k, p: {} }, K);
    return multiply(base, multiply(T1, multiply(L, T0)));
  }

  // The placement: room metres (X across, Y up, Z ahead) into the window's tiles, turned to face `hd`, with the pose
  // laid on in the beast's own frame first: pushed ahead (lunge), tipped up at the front (rear), rolled onto its side
  // about its middle (roll), sunk and jolted back.
  function modelOf(r, K) {
    const s = m2t(1) * (r.k || 1), th = (r.hd || 0) - Math.PI / 2, c = Math.cos(th), sn = Math.sin(th);
    const p = r.p || {};
    const roll = p.roll || 0, rear = p.rear || 0, cr = Math.cos(roll), sr = Math.sin(roll), ce = Math.cos(rear), se = Math.sin(rear);
    // local: T(0, hc - sink + lift, lunge - jolt) · Rz(roll) · Rx(-rear) · T(0, -hc, 0)
    const hc = K.hc, lift = Math.abs(sr) * (K.wide / 2 - hc) * 0.9;
    // Rz·Rx as a 3x3, columns
    // (Rz(roll)·Rx(-rear), columns: rearing takes the nose, +Z, up toward +Y)
    const R = [cr, sr, 0, -sr * ce, cr * ce, -se, -sr * se, cr * se, ce];
    const tL = [(p.side || 0) - R[3] * hc, hc - (p.sink || 0) + lift - R[4] * hc, (p.lunge || 0) - (p.jolt || 0) - R[5] * hc];
    const L = [R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, tL[0], tL[1], tL[2], 1];
    // metres (X, Y, Z) into tiles: x = s(c·X − sn·Z), y = s(sn·X + c·Z), z = s·Y, about the record's place
    const W = [s * c, s * sn, 0, 0, 0, 0, s, 0, -s * sn, s * c, 0, 0, r.x, r.y, r.z || 0, 1];
    return multiply(W, L);
  }

  return {
    // Draws the records; how many it drew.
    draw(recs, cam, cssH, opts = {}) {
      if (!recs.length || !program()) return 0;
      const VP = opts.vp || viewProjMatrix(cam, cssH, opts.near, opts.far);
      gl.useProgram(prog); applyLinOut(gl, prog);
      gl.uniformMatrix4fv(u.uVP, false, new Float32Array(VP));
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.CULL_FACE);
      inkSetup(VP);
      let n = 0;
      const now = performance.now(), X = recs.some((r) => r.lost || r.death) ? xrNow() : null, gore = X ? X.xrayGore() : 'off';
      const xrays = [], ghosts = [], pieces = [];
      const seen = new Set();
      for (const r of recs) {
        const K = kind(r.tp);
        if (!K) continue;
        const a = r.a == null ? 1 : r.a;
        if (a < 1) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); } else gl.disable(gl.BLEND);
        const lx = r.lx ?? -0.707, ly = r.ly ?? -0.707, ll = Math.hypot(lx, ly, 0.9) || 1;
        gl.uniform3f(u.uSun, -lx / ll, -ly / ll, 0.9 / ll);
        gl.uniform1f(u.uLum, r.lum == null ? 1 : r.lum);
        gl.uniform1f(u.uA, a);
        const M = modelOf(r, K);
        inkFor(r);
        // what's off it: lost in the fight, and a critical killing blow's (CUT); each piece thrown once
        const cuts = gore === 'off' ? [] : (r.lost || []).filter(([p, at]) => now >= at && cutBox(K, p)).map(([p, at]) => ({ part: p, at }));
        if (gore !== 'off' && r.death && r.death.crit && cutBox(K, r.death.part) && !cuts.some((c) => c.part === r.death.part)) cuts.push({ part: r.death.part, at: r.death.at });
        setCuts(cuts.map((c) => cutBox(K, c.part)), 0);
        for (const c of cuts) {
          const key = r.id + '|' + c.part;
          seen.add(key);
          if (!flying.has(key)) flying.set(key, { tp: r.tp, part: c.part, t0: c.at, box: cutBox(K, c.part), base: { ax: r.x + (r.wx || 0), ay: r.y + (r.wy || 0), z: r.z || 0, hd: r.hd, k: r.k }, seed: key.length * 7 + c.part.charCodeAt(0) });
          pieces.push({ F: flying.get(key), wx: r.wx || 0, wy: r.wy || 0, lum: r.lum, sun: [-lx / ll, -ly / ll, 0.9 / ll] });
        }
        // a kill seen through (street-xray.js): for XRAY_MS from the fall, the shell and a skeleton for its kind
        const since = r.death ? now - r.death.at : -1;
        if (gore !== 'off' && since >= 0 && since < XRAY_MS) {
          const q = since / XRAY_MS, k = Math.min(1, q / 0.12) * Math.min(1, (1 - q) / 0.2);
          const out = xrayOut[xrays.length] || (xrayOut[xrays.length] = { solid: XR.AM.createBatch(1 << 13), glow: XR.AM.createBatch(64) });
          beastSkeleton(XR.AM, XR.AM.reset(out.solid), K, r.death.part, (since - 220) / 1000 * 0.35, gore, r.id || r.tp);
          XR.AM.reset(out.glow);
          xrays.push({ solid: out.solid, glow: out.glow, k, M });
          ghosts.push({ K, M, k, cuts, bones: r.bones });
          continue;
        }
        gl.uniformMatrix4fv(u.uModel, false, new Float32Array(M));
        setRig(K, r.bones);
        gl.bindVertexArray(K.vao);
        // a fading beast keeps no line: drawn under a see-through body it would show as a dark shape
        if (a >= 0.98) inked(K.n);
        gl.drawArrays(gl.TRIANGLES, 0, K.n);
        n++;
      }
      for (const key of flying.keys()) if (!seen.has(key)) flying.delete(key);
      // the pieces: the same mesh, only what's inside its box, flying from where it came off
      if (pieces.length) {
        gl.disable(gl.BLEND); gl.uniform1f(u.uA, 1); gl.uniform1i(u.uKeep, 1); setRig(null);
        inkFor({});   // a piece off a body is out of the fight: the house line
        for (const P of pieces) {
          const K = kind(P.F.tp);
          if (!K) continue;
          setCuts([P.F.box], 1);
          gl.uniform3f(u.uSun, P.sun[0], P.sun[1], P.sun[2]); gl.uniform1f(u.uLum, P.lum == null ? 1 : P.lum);
          gl.uniformMatrix4fv(u.uModel, false, new Float32Array(pieceModel(P.F, K, P.wx, P.wy, now)));
          gl.bindVertexArray(K.vao);
          inked(K.n);
          gl.drawArrays(gl.TRIANGLES, 0, K.n);
        }
        gl.uniform1i(u.uKeep, 0);
      }
      setCuts([], 0);
      // the X-rays: the veil and the bones (street-xray.js), then each body's shell added over them
      if (xrays.length) {
        (xl || (xl = XR.createStreetXray(gl))).draw(xrays, [], VP);
        gl.useProgram(prog); applyLinOut(gl, prog);
        gl.uniformMatrix4fv(u.uVP, false, new Float32Array(VP));
        gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
        for (const G of ghosts) {
          setCuts(G.cuts.map((c) => cutBox(G.K, c.part)), 0);
          gl.uniform1f(u.uGhost, G.k); setRig(G.K, G.bones);
          gl.uniformMatrix4fv(u.uModel, false, new Float32Array(G.M));
          gl.bindVertexArray(G.K.vao);
          gl.drawArrays(gl.TRIANGLES, 0, G.K.n);
        }
        gl.uniform1f(u.uGhost, 0); setCuts([], 0); setRig(null);
        gl.enable(gl.DEPTH_TEST);
      }
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
      return n;
    },
    // The same bodies as depth alone, through any matrix: their shadows (gl/propshadow.js, gl/lampshadow.js). In the pose
    // they're drawn in, less whatever has come off them. No ink, or the shadow would be fatter than the beast.
    drawDepth(VP, recs) {
      if (!recs.length || !program()) return 0;
      gl.useProgram(prog); applyLinOut(gl, prog);
      gl.uniformMatrix4fv(u.uVP, false, new Float32Array(VP));
      gl.uniform1i(u.uInkOn, 0); gl.uniform1f(u.uGhost, 0); gl.uniform1f(u.uA, 1);
      const now = performance.now(), gore = XR ? XR.xrayGore() : 'off';
      let n = 0;
      for (const r of recs) {
        const K = (r.a == null || r.a >= 0.5) && kind(r.tp);
        if (!K) continue;
        setCuts(gore === 'off' ? [] : (r.lost || []).filter(([, at]) => now >= at).map(([p]) => cutBox(K, p)), 0);
        gl.uniformMatrix4fv(u.uModel, false, new Float32Array(modelOf(r, K)));
        setRig(K, r.bones);
        gl.bindVertexArray(K.vao);
        gl.drawArrays(gl.TRIANGLES, 0, K.n);
        n++;
      }
      setCuts([], 0); setRig(null);
      gl.bindVertexArray(null);
      return n;
    },
    // Batches made this frame (a figure's gear, skinned off its pose: gl/street-hd.js), each through its own model
    // matrix: [{ batch, M, lum, sun }]. Streamed into one buffer, drawn, and forgotten.
    drawBatches(list, VP) {
      if (!list.length || !program()) return 0;
      if (!dyn) { dyn = { vao: gl.createVertexArray(), buf: gl.createBuffer(), cap: 0 }; setup(dyn.vao, dyn.buf); }
      gl.useProgram(prog); applyLinOut(gl, prog);
      gl.uniformMatrix4fv(u.uVP, false, new Float32Array(VP));
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
      gl.uniform1f(u.uA, 1); setRig(null);
      gl.bindVertexArray(dyn.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, dyn.buf);
      let n = 0;
      for (const x of list) {
        const B = x.batch;
        if (!B || !B.n) continue;
        const bytes = B.n * STRIDE * 4;
        if (bytes > dyn.cap) { gl.bufferData(gl.ARRAY_BUFFER, bytes * 2, gl.DYNAMIC_DRAW); dyn.cap = bytes * 2; }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, B.data.subarray(0, B.n * STRIDE));
        const sun = x.sun || [0, 1, 0];
        gl.uniform3f(u.uSun, sun[0], sun[1], sun[2]);
        gl.uniform1f(u.uLum, x.lum == null ? 1 : x.lum);
        gl.uniformMatrix4fv(u.uModel, false, new Float32Array(x.M));
        gl.drawArrays(gl.TRIANGLES, 0, B.n);
        n++;
      }
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      return n;
    },
    dispose() {
      for (const K of kinds.values()) if (K) { gl.deleteVertexArray(K.vao); gl.deleteBuffer(K.buf); }
      if (dyn) { gl.deleteVertexArray(dyn.vao); gl.deleteBuffer(dyn.buf); dyn = null; }
      kinds.clear();
      if (prog) gl.deleteProgram(prog);
      prog = null;
    },
  };
}
