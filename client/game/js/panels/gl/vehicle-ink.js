// GLASS 2 · THE VEHICLE INK: the comic look's lines on the vehicle you're in (V2 of
// docs/proposals/vehicle-comic.md).
//
// A figure gets its line from an inverted hull (gl/ink.js): the body drawn again in ink, pushed out
// along its normals. That needs normals shared across a smooth surface, and a vehicle is a
// flat-shaded face soup whose faces each carry their own, so a hull pushed out along them splits
// open at every crease. So a vehicle's line is drawn from its EDGES instead, the classic GPU
// silhouette-edge method:
//
//   · Once per mesh, every edge is found with the two faces either side of it, and filed as a
//     crease (the faces meet at more than about 39°), a part line (two parts meet: a wing on the
//     body, a door in a cab, authored `part` ids or else the role), a seam (one face only: a hinge
//     line, a panel's open edge) or smooth.
//   · Each frame the vertex shader draws an edge if it's a silhouette (one face toward the eye and
//     one away), at the house outline width, up to HOUSE.weigh times as wide on the side away from
//     the sun; or, at half that width, if it's a crease, a part line or a seam.
//   · Each edge is a quad widened in screen pixels, pulled a little toward the eye along its own
//     ray so it wins against its own faces and loses to anything nearer.
//
// ⚠ ONLY THE OWN SHIP, IN ITS OWN FRAME, and the room you sit in. A ship's records carry local
// points (`mp`) and the mesh face they came from (`src`, windshield.js), and one matrix places them.
// Only the edges of faces that moved are rewritten. The edge list itself is rebuilt only when the SET
// of faces changes (the gear stowing, another class), never because a face moved: a deflected aileron
// keeps the topology its rest pose had, and its hinge, filed then as two faces' shared edge, is drawn
// on the wing's side.
//
// ⚠ OFF IS OFF. Nothing is uploaded or drawn unless the comic look is on (gl/house-style.js
// vehicleInkOf) and the toon switch with it; the mirror and the film draws never get it.
//
// ⚠ THIN PARTS GET THEIR SILHOUETTE ONLY: gear, struts, guns and two-sided sheets. A crease line on
// each side of a strut a few pixels wide fills it in black (the city's balcony rails, glass-notes.md).
// Glass never takes a crease inside itself, only its frame. The cabin (`interior`) takes none.

import { viewProjMatrix, eyePos } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { vehicleInkOf, cabinInkOf } from './house-style.js';

export const VINK = {
  crease: 0.78,    // cos of the angle past which two faces' edge is a crease (about 39°)
  flat: 0.9995,    // two faces this close to one plane, of one part, share no line and can't be a silhouette
  q: 1e4,          // a local point is matched to another at 1/q of a model unit (the model is two units long)
  pull: 0.004,     // how far an edge is pulled toward the eye, as a share of its distance
  minLen: 4,       // a panel line shorter on screen than this many of its own widths isn't drawn
};
export const EDGE = { smooth: 0, crease: 1, part: 2, seam: 4 };
const THIN_ROLE = new Set(['gear', 'strut', 'gun', 'rotor']);
const GLASS_ROLE = new Set(['glass', 'window']);
const SKIP_ROLE = new Set(['interior']);

const partOf = (s) => (s && (s.part ?? s.role)) || '';
const roleOf = (s) => (s && s.role) || '';

/**
 * A record's local normal, turned away from its face's `cen` as windshield.js turns it, so the
 * silhouette test agrees with the shading. `mp` is the record's local points.
 */
export function faceNormal(mp, cen) {
  const p0 = mp[0], p1 = mp[1], p2 = mp[2];
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2], bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
  let x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
  const l = Math.hypot(x, y, z) || 1; x /= l; y /= l; z /= l;
  const c = cen || [0, 0, 0];
  const qx = (p0[0] + p1[0] + p2[0]) / 3 - c[0], qy = (p0[1] + p1[1] + p2[1]) / 3 - c[1], qz = (p0[2] + p1[2] + p2[2]) / 3 - c[2];
  return x * qx + y * qy + z * qz < 0 ? [-x, -y, -z] : [x, y, z];
}

// Two open-addressed tables for buildEdges, kept between calls and grown to fit: `PT` finds a point by its three
// rounded coordinates, `ET` an edge by its two points. Strings did this, and spelling about 20,000 of them for a
// cockpit was most of the 10 to 30 ms a build took.
let PT = new Int32Array(0), ET = new Int32Array(0), PX = PT, PY = PT, PZ = PT, EA = PT, EB = PT;
const mix = (h) => { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };
function tables(corners) {
  let n = 1024;
  while (n < corners * 2 + 2) n *= 2;
  if (PT.length < n) { PT = new Int32Array(n); ET = new Int32Array(n); PX = new Int32Array(n); PY = new Int32Array(n); PZ = new Int32Array(n); EA = new Int32Array(n); EB = new Int32Array(n); }
  else { PT.fill(0); ET.fill(0); }
  return PT.length - 1;
}

/**
 * The edge list for a list of records ({ mp, src }), pure. Each edge is { fa, j, fb, kind, thin }:
 * its owner face `fa` draws it from its own points j and j+1, `fb` is the face across it or -1.
 * Edges come grouped by owner, so a moved face's edges are one run.
 */
export function buildEdges(recs) {
  let corners = 0;
  for (let f = 0; f < recs.length; f++) corners += recs[f].mp.length;
  const mask = tables(corners), Q = VINK.q, ids = [];
  const N = recs.map((r) => faceNormal(r.mp, r.src && r.src.cen));
  const list = [];
  let nP = 0;
  const idOf = (p) => {
    const x = Math.round(p[0] * Q) | 0, y = Math.round(p[1] * Q) | 0, z = Math.round(p[2] * Q) | 0;
    let h = mix(Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
    for (;;) {
      const i = PT[h];
      if (i === 0) { PX[nP] = x; PY[nP] = y; PZ[nP] = z; PT[h] = ++nP; return nP; }
      if (PX[i - 1] === x && PY[i - 1] === y && PZ[i - 1] === z) return i;
      h = (h + 1) & mask;
    }
  };
  for (let f = 0; f < recs.length; f++) {
    const r = recs[f];
    if (SKIP_ROLE.has(roleOf(r.src))) continue;
    const P = r.mp, n = P.length;
    for (let j = 0; j < n; j++) ids[j] = idOf(P[j]);
    for (let j = 0; j < n; j++) {
      const p = ids[j], q = ids[j + 1 < n ? j + 1 : 0];
      if (p === q) continue;
      const lo = p < q ? p : q, hi = p < q ? q : p;
      let h = mix(Math.imul(lo, 0x9e3779b1) ^ hi) & mask, i;
      while ((i = ET[h]) !== 0 && (EA[i - 1] !== lo || EB[i - 1] !== hi)) h = (h + 1) & mask;
      if (i === 0) { EA[list.length] = lo; EB[list.length] = hi; list.push({ fa: f, j, fb: -1, more: null }); ET[h] = list.length; continue; }
      const e = list[i - 1];
      if (e.fb < 0 && e.fa !== f) e.fb = f;
      else if (e.fa !== f && e.fb !== f) (e.more || (e.more = [])).push(f);
    }
  }
  // An edge is filed at the first face that has it, so the list is already grouped by owner.
  const edges = [];
  for (const e of list) {
    // Past two faces on one edge, the one turned furthest from the owner is the one that decides.
    if (e.more) for (const f of e.more) {
      const d = N[e.fa][0] * N[f][0] + N[e.fa][1] * N[f][1] + N[e.fa][2] * N[f][2];
      const d0 = N[e.fa][0] * N[e.fb][0] + N[e.fa][1] * N[e.fb][1] + N[e.fa][2] * N[e.fb][2];
      if (d < d0) e.fb = f;
    }
    const A = recs[e.fa].src, B = e.fb >= 0 ? recs[e.fb].src : null;
    const thin = THIN_ROLE.has(roleOf(A)) || (A && A.two) || (B && (THIN_ROLE.has(roleOf(B)) || B.two)) ? 1 : 0;
    let kind;
    if (e.fb < 0) kind = EDGE.seam;
    else {
      const na = N[e.fa], nb = N[e.fb], d = na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2];
      const glass = GLASS_ROLE.has(roleOf(A)) && GLASS_ROLE.has(roleOf(B));
      if (d < VINK.crease) kind = glass ? EDGE.smooth : EDGE.crease;
      else if (partOf(A) !== partOf(B)) kind = EDGE.part;
      else if (d > VINK.flat) continue;
      else kind = EDGE.smooth;
    }
    edges.push({ fa: e.fa, j: e.j, fb: e.fb, kind, thin });
  }
  return edges;
}

// ── THE LAYER ─────────────────────────────────────────────────────────────────────────────────────
// Four vertices an edge: its two ends, both faces' normals, its kind and flags, and which corner.
const STRIDE = 16;   // A3 B3 N1 3 N2 3 E2 (kind, flags: 1 thin, 2 open; -1 kind hides it) Q2 (end, side)
const CORNER = [[0, -1], [0, 1], [1, 1], [1, -1]];

const VERT = `#version 300 es
layout(location = 0) in vec3 aA;
layout(location = 1) in vec3 aB;
layout(location = 2) in vec3 aN1;
layout(location = 3) in vec3 aN2;
layout(location = 4) in vec2 aE;
layout(location = 5) in vec2 aQ;
uniform mat4 uViewProj;
uniform mat4 uModel;
uniform vec3 uEyeL;      // the eye in the ship's own frame
uniform vec3 uSunL;      // the way to the sun in the ship's own frame
uniform vec2 uRes;       // the target, in device pixels
uniform vec3 uW;         // outline width, detail width, the weight on the side away from the sun
uniform float uFogNear;
uniform float uFogFar;
uniform float uFogAmt;
// The cockpit's attitude (solids.js seatAtt, the same function): its points are cab-local, the eye at
// the origin, and the seat's look, roll and shear are applied before the model matrix.
uniform vec4 uAttA; uniform vec4 uAttB; uniform float uAttOn;
vec3 seatAtt(vec3 q) {
  if (uAttOn < 0.5) return q;
  float cy = uAttA.x, sy = uAttA.y, cb = uAttA.z, sb = uAttA.w;
  float f = q.y * cy + q.x * sy, r = q.x * cy - q.y * sy, u = q.z;
  float r2 = r * cb + uAttB.x * u * sb, u2 = u * cb - uAttB.y * r * sb;
  if (f > 0.0) { r2 += uAttB.z * f; u2 -= uAttB.w * f; }
  return vec3(r2 * cy + f * sy, f * cy - r2 * sy, u2);
}
out float vFog;
const vec4 GONE = vec4(2.0, 2.0, 2.0, 1.0);
void main() {
  vFog = 0.0;
  int kind = int(aE.x + 0.5);
  if (aE.x < -0.5) { gl_Position = GONE; return; }
  float flags = aE.y;
  bool thin = mod(flags, 2.0) > 0.5, open = flags > 1.5;
  vec3 mid = 0.5 * (aA + aB), V = uEyeL - mid;
  float f1 = dot(aN1, V), f2 = dot(aN2, V);
  bool sil = !open && ((f1 > 0.0) != (f2 > 0.0));
  bool front = f1 > 0.0 || (!open && f2 > 0.0);
  float w = 0.0;
  if (front) {
    if (sil) w = uW.x * mix(uW.z, 1.0, smoothstep(-0.5, 0.7, dot(normalize(aN1 + aN2 + vec3(1e-5)), uSunL)));
    else if (!thin && (kind == 1 || kind == 2 || kind == 4)) w = uW.y;
  }
  if (w <= 0.0) { gl_Position = GONE; return; }
  vec4 pa = uViewProj * (uModel * vec4(seatAtt(mix(aA, uEyeL, ${VINK.pull})), 1.0));
  vec4 pb = uViewProj * (uModel * vec4(seatAtt(mix(aB, uEyeL, ${VINK.pull})), 1.0));
  const float E = 0.002;
  if (pa.w < E && pb.w < E) { gl_Position = GONE; return; }
  if (pa.w < E) pa = mix(pa, pb, (E - pa.w) / (pb.w - pa.w));
  if (pb.w < E) pb = mix(pb, pa, (E - pb.w) / (pa.w - pb.w));
  vec2 sa = pa.xy / pa.w * uRes * 0.5, sb = pb.xy / pb.w * uRes * 0.5;
  vec2 dir = sb - sa;
  float L = length(dir);
  // A panel line shorter on screen than a few of its own widths is dropped: far off, every edge is
  // that short and the lines pile into a black blob (the Drake's ruff at range). The outline keeps
  // every edge, short or not, or a curve's silhouette would break up.
  if (!sil && L < ${VINK.minLen.toFixed(1)} * w) { gl_Position = GONE; return; }
  dir = L > 1e-4 ? dir / L : vec2(1.0, 0.0);
  vec2 nr = vec2(-dir.y, dir.x);
  bool atA = aQ.x < 0.5;
  vec4 p = atA ? pa : pb;
  vec2 s = (atA ? sa : sb) + nr * aQ.y * w * 0.5 + dir * (atA ? -0.5 : 0.5) * w;
  gl_Position = vec4(s / (uRes * 0.5) * p.w, p.z, p.w);
  float ff = clamp((p.w - uFogNear) / max(1e-3, uFogFar - uFogNear), 0.0, 1.0);
  vFog = ff * ff * uFogAmt;
}`;
const FRAG = linearOut(`#version 300 es
precision highp float;
in float vFog;
uniform vec3 uInkCol;
uniform vec3 uFog;
out vec4 outColor;
void main() { outColor = vec4(mix(uInkCol, uFog, vFog), 1.0); }`, 'outColor');
declareProgram(VERT, FRAG);

// `cabin`: the cockpit's lines (V5). Its records are cab-local (`mp`) with no mesh face; a face
// with no material (lettering, a gauge face, a lamp) and glass take no line, its own colour stands in
// for a part, and every normal is turned toward the eye at the origin, so only creases, part lines
// and open edges draw, all at the thin cabin width (cabinInkOf).
export function createVehicleInkLayer(gl, { cabin = false } = {}) {
  let prog = null, loc = null, vao = null, vbo = null, ibo = null;
  let edges = [], data = null, cap = 0, model = null, ship = null, att = null;
  // ── WHAT THE LAYER HOLDS, FACE BY FACE ────────────────────────────────────────────────────────────
  // ⚠ A FACE IS THE SAME FACE BY ITS SHAPE, NEVER BY ITS OBJECT (2026-12-28). The list was held by the identity of its
  // records, and a cockpit's readouts, tapes and gauges are new objects every frame, so in most seats every frame
  // filed every edge of the room again: 9 to 33 ms of a frame in flight. And a part posed in place (a control wheel,
  // interior-memo.js memoPosed) is the same object with its points moved, so its lines stayed where it first stood.
  // Now a face keeps its place in the list while its material and its corners' number hold, and one whose points
  // moved has its own edges, and those of the faces across them, written again. The filing itself (which edges are
  // creases) is done again only when the set of faces changes, as it always was for a hinged surface.
  let nF = 0, seq = -1;
  let rec = [], src = [], mv = [];                    // each face's record, its mesh face or material, its `mv` as written
  let at = new Int32Array(0);                         // cabin: a place in the caller's list → the face, or -1
  let ptAt = new Int32Array(0), pt = new Float64Array(0);   // where each face's points start, and the points as written
  let nrm = new Float64Array(0), shown = new Uint8Array(0);
  let adjAt = new Int32Array(0), adj = new Int32Array(0);   // each face's edges
  let hit = new Uint8Array(0);                        // the blocks of edges written this frame
  const moved = [];
  const BLOCK = 64;                                   // edges a block
  const inked = (r) => (cabin ? !!r.mp && r.tex > 0 && r.tex !== 10 && !r.film && r.mp.length >= 3 : !!(r.mp && r.src));
  // ⚠ The MATERIAL is a cockpit face's part, never its colour: the Drake's veneer is bands of walnut tones laid as
  // strips (interior-drake.js woodGrain), and keyed on colour every band took an ink line, so the grain came out as
  // black scribble. Wood on plastic is a line; two tones of wood aren't.
  const srcOf = (r) => (cabin ? r.tex : r.src);
  // A cockpit face has no mesh face, so its normal is turned toward the eye at the origin.
  const CEN = [0, 0, 0];
  function cenOf(r) {
    if (!cabin) return r.src && r.src.cen;
    const P = r.mp, n = P.length;
    let x = 0, y = 0, z = 0;
    for (let i = 0; i < n; i++) { x += P[i][0]; y += P[i][1]; z += P[i][2]; }
    CEN[0] = 2 * x / n; CEN[1] = 2 * y / n; CEN[2] = 2 * z / n;
    return CEN;
  }
  const showsOf = (r) => (r.a == null || r.a >= 0.5 ? 1 : 0);
  // Face k's points, normal and fade, off its record.
  function hold(k, r) {
    const P = r.mp, n = faceNormal(P, cenOf(r));
    for (let i = 0, o = ptAt[k]; i < P.length; i++) { const p = P[i]; pt[o++] = p[0]; pt[o++] = p[1]; pt[o++] = p[2]; }
    nrm[3 * k] = n[0]; nrm[3 * k + 1] = n[1]; nrm[3 * k + 2] = n[2];
    shown[k] = showsOf(r); rec[k] = r; src[k] = srcOf(r); mv[k] = r.mv;
  }
  // Is `r` still face k? False when it's another shape or material, so the edges have to be filed again; a face that
  // moved or faded goes on `moved`.
  function look(k, r) {
    if (rec[k] === r && mv[k] === r.mv) return true;
    const P = r.mp, n = P.length;
    let o = ptAt[k];
    if (src[k] !== srcOf(r) || ptAt[k + 1] - o !== 3 * n) return false;
    let same = shown[k] === showsOf(r);
    for (let i = 0; same && i < n; i++, o += 3) { const p = P[i]; same = pt[o] === p[0] && pt[o + 1] === p[1] && pt[o + 2] === p[2]; }
    if (same) { rec[k] = r; mv[k] = r.mv; } else { hold(k, r); moved.push(k); }
    return true;
  }

  function build() {
    prog = layerProgram(gl, VERT, FRAG, 'vehicle ink');
    const u = (n) => gl.getUniformLocation(prog, n);
    loc = { attA: u('uAttA'), attB: u('uAttB'), attOn: u('uAttOn'), vp: u('uViewProj'), model: u('uModel'), eye: u('uEyeL'), sun: u('uSunL'), res: u('uRes'), w: u('uW'),
      fogNear: u('uFogNear'), fogFar: u('uFogFar'), fogAmt: u('uFogAmt'), ink: u('uInkCol'), fog: u('uFog') };
    vao = gl.createVertexArray();
    vbo = gl.createBuffer(); ibo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 3, 36], [4, 2, 48], [5, 2, 56]].forEach(([i, n, o]) => {
      gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, STRIDE * 4, o);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bindVertexArray(null);
  }

  // One edge's four vertices into `data`, off what's held.
  function writeEdge(k) {
    const e = edges[k], fa = e.fa, fb = e.fb >= 0 ? e.fb : fa, p0 = ptAt[fa], p1 = ptAt[fa + 1];
    const a = p0 + 3 * e.j, b = a + 3 < p1 ? a + 3 : p0, na = 3 * fa, nb = 3 * fb;
    // ⚠ A ROOM'S LINE IS FILED AGAIN AS IT'S WRITTEN. Its normals are turned toward the eye, so the outline of a turning
    // rod goes from one of its edges to the next: kept from the pose it was built in, it stayed on the old one.
    if (cabin && e.fb >= 0) {
      const d = nrm[na] * nrm[nb] + nrm[na + 1] * nrm[nb + 1] + nrm[na + 2] * nrm[nb + 2];
      e.kind = d < VINK.crease ? EDGE.crease : src[fa] !== src[fb] ? EDGE.part : EDGE.smooth;
    }
    const kind = shown[fa] ? e.kind : -1, flags = e.thin + (e.fb < 0 ? 2 : 0);
    let o = k * 4 * STRIDE;
    for (let c = 0; c < 4; c++) {
      data[o] = pt[a]; data[o + 1] = pt[a + 1]; data[o + 2] = pt[a + 2];
      data[o + 3] = pt[b]; data[o + 4] = pt[b + 1]; data[o + 5] = pt[b + 2];
      data[o + 6] = nrm[na]; data[o + 7] = nrm[na + 1]; data[o + 8] = nrm[na + 2];
      data[o + 9] = nrm[nb]; data[o + 10] = nrm[nb + 1]; data[o + 11] = nrm[nb + 2];
      data[o + 12] = kind; data[o + 13] = flags; data[o + 14] = CORNER[c][0]; data[o + 15] = CORNER[c][1];
      o += STRIDE;
    }
  }

  // Every face held and every edge filed and sent: a new seat or ship, or another set of faces.
  function fileAll(list) {
    if (!prog) build();
    if (at.length < list.length) at = new Int32Array(list.length);
    const recs = [];
    let np = 0;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (!inked(r)) { at[i] = -1; continue; }
      at[i] = recs.length; np += r.mp.length;
      recs.push(cabin ? { mp: r.mp, src: { part: 't' + r.tex, role: '', cen: cenOf(r).slice() } } : r);
    }
    nF = recs.length;
    rec.length = src.length = mv.length = nF;
    if (ptAt.length < nF + 1) { ptAt = new Int32Array(nF + 1); nrm = new Float64Array(3 * nF); shown = new Uint8Array(nF); }
    if (pt.length < 3 * np) pt = new Float64Array(3 * np);
    for (let i = 0, k = 0, o = 0; i < list.length; i++) if (at[i] >= 0) { ptAt[k] = o; o += 3 * list[i].mp.length; ptAt[k + 1] = o; hold(k++, list[i]); }
    if (!nF) { edges = []; return 0; }
    edges = buildEdges(recs);
    // A cockpit lays trim on its panels as flat strips (the Drake's slats), every one of them all
    // open edges, so in the cabin an open edge draws nothing: only folds and changes of material.
    if (cabin) edges = edges.filter((e) => e.kind !== EDGE.seam);
    // Each face's edges, its own and those it's across from.
    const n = edges.length;
    if (adjAt.length < nF + 2) adjAt = new Int32Array(nF + 2);
    adjAt.fill(0);
    for (const e of edges) { adjAt[e.fa + 2]++; if (e.fb >= 0) adjAt[e.fb + 2]++; }
    for (let k = 2; k <= nF + 1; k++) adjAt[k] += adjAt[k - 1];
    if (adj.length < adjAt[nF + 1]) adj = new Int32Array(adjAt[nF + 1]);
    for (let k = 0; k < n; k++) { const e = edges[k]; adj[adjAt[e.fa + 1]++] = k; if (e.fb >= 0) adj[adjAt[e.fb + 1]++] = k; }
    if (n * 4 * STRIDE > cap) { cap = n * 4 * STRIDE; data = new Float32Array(cap); }
    hit = new Uint8Array(Math.ceil(n / BLOCK));
    const idx = new Uint32Array(n * 6);
    for (let k = 0, o = 0, v = 0; k < n; k++, v += 4) { idx[o++] = v; idx[o++] = v + 1; idx[o++] = v + 2; idx[o++] = v; idx[o++] = v + 2; idx[o++] = v + 3; }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    for (let k = 0; k < n; k++) writeEdge(k);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * 4 * STRIDE), gl.DYNAMIC_DRAW);
    return n;
  }

  // The moved faces' edges, written again and sent: whole blocks of them, near ones joined until few enough to send.
  function rewrite() {
    for (let i = 0; i < moved.length; i++) for (let a = adjAt[moved[i]], z = adjAt[moved[i] + 1]; a < z; a++) hit[(adj[a] / BLOCK) | 0] = 1;
    const spans = [];
    for (let b = 0; b < hit.length; b++) {
      if (!hit[b]) continue;
      hit[b] = 0;
      for (let k = b * BLOCK, z = Math.min(edges.length, k + BLOCK); k < z; k++) writeEdge(k);
      const last = spans.length ? spans[spans.length - 1] : null;
      if (last && b - last[1] <= 1) last[1] = b + 1; else spans.push([b, b + 1]);
    }
    if (!spans.length) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    const E = 4 * STRIDE;
    for (const [a, b] of spans.length > 48 ? [[spans[0][0], spans[spans.length - 1][1]]] : spans)
      gl.bufferSubData(gl.ARRAY_BUFFER, a * BLOCK * E * 4, data, a * BLOCK * E, (Math.min(edges.length, b * BLOCK) - a * BLOCK) * E);
  }

  // `list` is the own ship's GL records (those with `mp`) or the room's, `M` its model matrix, `S` its shipState.
  // Returns the edges it holds. `list.room` (windshield.js cabRoomPush) names the places in the room that changed since
  // the frame before, which is all that's looked at when this layer took that frame's too.
  function upload(list, M, S, A) {
    model = M; ship = S; att = A || null;
    const H = cabin && list && M ? list.room || null : null;
    const only = H && H.changed && nF && H.seq === seq + 1 ? H.changed : null;
    seq = H ? H.seq : -1;
    if (!list || !M || !list.length) { edges = []; nF = 0; return 0; }
    moved.length = 0;
    let ok = nF > 0;
    if (only) {
      for (let c = 0; ok && c < only.length; c++) {
        const i = only[c], r = list[i], k = at[i];
        ok = inked(r) === (k >= 0) && (k < 0 || look(k, r));
      }
    } else if (ok) {
      if (at.length < list.length) at = new Int32Array(list.length);
      let k = 0;
      for (let i = 0; ok && i < list.length; i++) {
        const r = list[i];
        if (!inked(r)) { at[i] = -1; continue; }
        ok = k < nF && look(k, r);
        at[i] = k++;
      }
      ok = ok && k === nF;
    }
    if (!ok) return fileAll(list);
    if (moved.length) rewrite();
    return edges.length;
  }

  function draw(cam, cssH, opts = {}) {
    const K = cabin ? cabinInkOf(gl.drawingBufferWidth) : vehicleInkOf(gl.drawingBufferWidth);
    if (!K || !edges.length || !model || (!cabin && (!ship || !ship.nmat))) return 0;
    gl.useProgram(prog); applyLinOut(gl, prog);
    gl.uniform1f(loc.attOn, cabin && att ? 1 : 0);
    if (cabin && att) { gl.uniform4f(loc.attA, att.cy, att.sy, att.cb, att.sb); gl.uniform4f(loc.attB, att.kr, att.ku, att.hr, att.hu); }
    gl.uniformMatrix4fv(loc.vp, false, opts.vp || viewProjMatrix(cam, cssH, opts.near, opts.far));
    gl.uniformMatrix4fv(loc.model, false, model);
    // The eye and the sun in the ship's frame: nmat is the inverse-transpose of the model's 3x3, so
    // its transpose is the inverse, and n·d is the same number in both frames.
    if (cabin) { gl.uniform3f(loc.eye, 0, 0, 0); gl.uniform3f(loc.sun, 0, 0, 1); }
    else {
      const N = ship.nmat, e = eyePos(cam), d = [e[0] - model[12], e[1] - model[13], e[2] - model[14]];
      const tr = (v) => [N[0] * v[0] + N[1] * v[1] + N[2] * v[2], N[3] * v[0] + N[4] * v[1] + N[5] * v[2], N[6] * v[0] + N[7] * v[1] + N[8] * v[2]];
      const el = tr(d);
      gl.uniform3f(loc.eye, el[0], el[1], el[2]);
      const sw = ship.sun || [0, 0, 1], sl = tr(sw), slen = Math.hypot(sl[0], sl[1], sl[2]) || 1;
      gl.uniform3f(loc.sun, sl[0] / slen, sl[1] / slen, sl[2] / slen);
    }
    gl.uniform2f(loc.res, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform3f(loc.w, K.sil, K.detail, K.weigh);
    gl.uniform3f(loc.ink, K.col[0], K.col[1], K.col[2]);
    const f = opts.fog;
    gl.uniform3f(loc.fog, f ? f.col[0] : 0, f ? f.col[1] : 0, f ? f.col[2] : 0);
    gl.uniform1f(loc.fogNear, f ? f.near : 1e9);
    gl.uniform1f(loc.fogFar, f ? f.far : 1e9 + 1);
    gl.uniform1f(loc.fogAmt, f ? f.amt : 0);
    // Opaque ink, and it WRITES DEPTH like the solid it is: the floor and the sea are drawn after the
    // solids (world.js), so a line that wrote none was painted over wherever it stood off the hull,
    // which is the whole outside half of every silhouette.
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, edges.length * 6, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
    return edges.length;
  }

  // `peek`: the edges held and their floats, for the gate (scripts/shapes/cabin-room.mjs).
  return { upload, draw, edges: () => edges.length, peek: () => ({ n: edges.length, data }) };
}
