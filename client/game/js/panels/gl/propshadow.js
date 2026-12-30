// THE SUN, ON WHAT STANDS IN THE STREET.
// The city's sun map (gl/shadow.js) holds the building mass and nothing else, and the road never
// samples it: a building's shadow on the ground is laid over the road afterwards (gl/ground-sun.js).
// So a lamp post, a signal mast, a park bench, a depot shed or a person cast nothing at all by day.
// This is a second, small depth map that holds only those, fitted to the ground in front of the
// camera, and read by the walls (context.js) and the road (ground.js). RENDER_TUNE.glPropShadow.
// ⚠ A SECOND MAP, NOT MORE CASTERS IN THE FIRST. The mass map is drawn again only when the mesh or
// the sun moves (sunKept in context.js); a person walking would redraw the whole city every frame.
// And the road doesn't read the mass map: gl/ground-sun.js shades it, so every building would shade
// the pavement twice. This map has no buildings in it, so the road reads it without counting any.
// ⚠ AND NEAR, NOT WHOLE. The mass map spans the window: 62 texels a tile from a cab and 28 from an
// aircraft. A lamp column is 0.016 of a tile across, a quarter of a texel there, so it would cast
// a dotted line or nothing. Over the ground in front of the eye the same 2048 gives about 100 from a cab.
// ⚠ BUILT ON THE CPU FROM THE RECORDS THE FRAME ALREADY HAS: a solid's `p`, a stroke's two ends, an
// actor's foot point, in one buffer and one draw: about 160,000 triangles on a Halcyon street, nearly all
// of them the street kit's (see keptCasters). The solids and actors
// layers' own VAOs can't be borrowed: an actor is skinned from a texture in its vertex shader, and
// a stroke is expanded to a SCREEN width there, which from the sun is no width at all.
import { lightMatrix } from './camera.js';
import { compileShader } from './programs.js';
import { createArena } from './retain.js';
import { treeShade, shadeVariant } from './tree-shade.js';

export const PROP_SHADOW_SIZE = 2048;
// Tiles of slack on the depth comparison, as SHADOW_BIAS_TILES. Smaller than the mass map's,
// because a post's shadow starts at its foot and a gap there reads as the post floating.
export const PROP_BIAS_TILES = 0.012;

// What is drawn into the map, and how. `near` is the box's half-size from a seat at the ground, in
// tiles; it grows with the eye's height, as a higher eye sees more ground (`perEye`) up to `far`.
// `ahead` puts the box's centre that share of the half-size in front of the eye.
// `wMin`/`wMax` clamp a stroke's world width: its pixel width over its depth gives the true width
// for a lamp (emitWire's own sum, inverted), but a far wire is widened to a pixel on screen, and
// that would be a plank of shadow on the road.
// `actorH`/`actorW`: a person, in metres, as a slab turned to face the sun. `top` is the box's
// ceiling in tiles: anything higher clips out of the map (an aircraft overhead).
// `keep`: how the street kit's kept sets get in. 2 keeps them on the GPU (keptGroupsIn), 1 copies
// what they cast into the frame's buffer each frame (keptCasters), 0 walks them face by face.
// `shadeNear`: a tree this near the eye, in tiles, casts its crown leaf by leaf (gl/tree-shade.js), past it by the bunch.
export const PROP_SHADOW_TUNE = { near: 6, perEye: 10, far: 18, ahead: 0.55, wMin: 0.002, wMax: 0.016, actorH: 1.75, actorW: 0.5, top: 1.4, flat: 0.02, keep: 2, shadeNear: 2 };

const VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform mat4 uLightVP;
void main() { gl_Position = uLightVP * vec4(aPos, 1.0); }`;
const FRAG = `#version 300 es
precision mediump float;
void main() { }`;

// The read, for any program that wants it. 'uPropOn' is the off switch: 0 skips the taps.
// ⚠ EACH TEXEL IS WEIGHTED BY HOW MUCH OF IT LIES IN A BOX TWO TEXELS WIDE ROUND THE POINT, over the 3 by 3 the box can
// touch. It was four hard taps half a texel out, and a texel is 11 cm of ground seen from 1.8 m up: every shadow on the
// grass and the road had a staircase for an edge. The street kit had the same fault (gl/solids.js kitPcf).
// Outside the box is lit, never shadowed, for the reason sunShadow in context.js gives.
// ⚠ NO SLOPE TERM. The receivers are the road, which faces up, and walls, which take the mass map's
// slope bias already; a post's shadow climbing a wall is a few texels, and acne there is not seen.
// ⚠ THE HOST DECLARES THE UNIFORMS, NOT THIS SNIPPET: glsl-smoke reads each file's own shaders and
// can't see into an import, as with the light grid. Every host carries these five lines:
//   uniform highp sampler2D uPropMap; uniform mat4 uPropVP; uniform float uPropOn;
//   uniform float uPropTexel; uniform float uPropBias;
export const PROP_SHADOW_GLSL = `
float propShadow(vec3 wp) {
  vec4 ls = uPropVP * vec4(wp, 1.0);
  vec3 p = ls.xyz * 0.5 + 0.5;
  float inside = (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) ? 0.0 : 1.0;
  float r = clamp(p.z - uPropBias, 0.0, 1.0);
  vec2 uv = clamp(p.xy, 0.0, 1.0);
  float t = uPropTexel;
  vec2 c = uv / t - 1.0, b = floor(c), f = c - b;
  vec3 wx = vec3(1.0 - f.x, 1.0, f.x), wy = vec3(1.0 - f.y, 1.0, f.y);
  float s = 0.0;
  for (int i = 0; i < 9; i++)
    s += wx[i % 3] * wy[i / 3] * step(r, textureLod(uPropMap, (b + vec2(i % 3, i / 3) + 0.5) * t, 0.0).r);
  // Faded over the box's last tenth, so a shadow leaving the near field thins out rather than
  // stopping on a straight line across the road.
  float edge = clamp(min(min(p.x, 1.0 - p.x), min(p.y, 1.0 - p.y)) * 10.0, 0.0, 1.0);
  float k = (1.0 - s * 0.25) * inside * edge;
  return k > 0.0 ? min(k, 1.0) : 0.0;
}
`;
export const PROP_SHADOW_UNIFORMS = ['uPropMap', 'uPropVP', 'uPropOn', 'uPropTexel', 'uPropBias'];

// Writes the read's uniforms. `P` is what render() returned, or null, and null is the exact off
// switch. The sampler is bound either way, to the map or to nothing, so it is never left pointing
// at a texture another pass is drawing into.
export function bindPropShadow(gl, loc, unit, P) {
  gl.uniform1f(loc.uPropOn, P ? 1 : 0);
  if (P) {
    gl.uniformMatrix4fv(loc.uPropVP, false, P.vp32);
    gl.uniform1f(loc.uPropTexel, P.texel);
    gl.uniform1f(loc.uPropBias, P.bias);
  }
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, P ? P.tex : null);
  gl.uniform1i(loc.uPropMap, unit);
  gl.activeTexture(gl.TEXTURE0);
}

// ── THE CASTERS ───────────────────────────────────────────────────────────────
// The box, in the map window's frame: the ground in front of the eye. `eye` is eyePos of the
// shifted camera; `fwd` the ground direction it looks along.
export function propBox(eye, fwd, T = PROP_SHADOW_TUNE) {
  // In whole tiles, so the box keeps its size (and its texels their size) while the eye bobs.
  const h = Math.ceil(Math.min(T.far, T.near + Math.max(0, eye[2] || 0) * T.perEye));
  const cx = eye[0] + fwd[0] * h * T.ahead, cy = eye[1] + fwd[1] * h * T.ahead;
  return { x0: cx - h, x1: cx + h, y0: cy - h, y1: cy + h, z0: -0.02, z1: T.top };
}

const inBox = (b, x, y) => x >= b.x0 - 1 && x <= b.x1 + 1 && y >= b.y0 - 1 && y <= b.y1 + 1;

// ⚠ FILM IS SEE-THROUGH (a rotor disc), THE ROOM IS INSIDE THE NEAR PLANE, AND A BIRD, A CLOTH OR A
// MURMURATION IS AN INSTANCE RECORD WITH NO `p`. Nothing else is filtered: a translucent solid is a
// fading one, and its shadow fades with it below half.
const castable = (q) => {
  if (q.film || q.interior || q.inst || q.cloth || q.cloud) return false;
  const P = q.p;
  return !!P && P.length >= 3 && !(q.a != null && q.a < 0.5);
};
// ⚠ A FACE THAT NEVER LEAVES THE GROUND CASTS NOTHING BUT ACNE. A kerb top, a plinth, a paving slab
// lies within a hair of the road it would shade, and the bias can't separate them: it came out as
// blotches all over a crossing. Above T.flat at one corner or it is skipped.
const offGround = (P, T) => {
  let top = -1;
  for (let k = 0; k < P.length; k++) if (P[k][2] > top) top = P[k][2];
  return top >= T.flat;
};

// ── WHAT A KEPT SET CASTS ─────────────────────────────────────────────────────
// A street kit tile's faces (BAY_SINK.sets) stay one array until the tile changes, which is what the
// solids layer retains them by, so what they cast is worked out once per array. Walking them record by
// record was 10 to 13 ms of a Halcyon frame: 60,000 faces against a budget of a few thousand triangles.
// `tri` is the same floats the walk would write, in the same order. A tile wholly in the box goes in
// as one copy; only a tile across its edge asks face by face, so the buffer is the walk's to the byte.
const KEPT_CASTERS = new WeakMap();
// ⚠ A SET'S POINTS CAN MOVE IN PLACE (retainWorld): on a recentre the street kit and a replayed arm
// shift them by the change in the window's centre and keep the array. What's here stays in the window
// it was built in (`cx`, `cy`, the centre `wc` then), and `sx`, `sy` say how far that window is from
// this one: the first caster's first point must have moved by exactly the change in centre, or the
// entry is built again. With no centre (retainWorld 0) any move builds it again, as before. `exact`
// builds again on any move too, for the copy into the frame's buffer, which is the walk's to the float.
function keptCasters(L, T, wc = null, exact = false) {
  const cx = wc ? wc[0] : 0, cy = wc ? wc[1] : 0;
  let e = KEPT_CASTERS.get(L);
  if (e && e.flat === T.flat) {
    if (!e.n) return e;
    const sx = e.p0[0] - e.px[0], sy = e.p0[1] - e.py[0];
    if (!sx && !sy && (exact || (cx === e.cx && cy === e.cy))) { e.sx = 0; e.sy = 0; return e; }
    if (!exact && Math.abs(sx - (e.cx - cx)) < 1e-6 && Math.abs(sy - (e.cy - cy)) < 1e-6) { e.sx = sx; e.sy = sy; return e; }
  }
  const faces = [];
  let floats = 0;
  for (let i = 0; i < L.length; i++) {
    const q = L[i];
    if (q && castable(q) && offGround(q.p, T)) { faces.push(q.p); floats += (q.p.length - 2) * 9; }
  }
  const n = faces.length, tri = new Float32Array(floats), off = new Int32Array(n + 1);
  const px = new Float64Array(n), py = new Float64Array(n);
  let o = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const P = faces[i], p0 = P[0];
    px[i] = p0[0]; py[i] = p0[1]; off[i] = o;
    if (p0[0] < x0) x0 = p0[0];
    if (p0[0] > x1) x1 = p0[0];
    if (p0[1] < y0) y0 = p0[1];
    if (p0[1] > y1) y1 = p0[1];
    for (let k = 1; k + 1 < P.length; k++) {
      const a = P[k], b = P[k + 1];
      tri[o] = p0[0]; tri[o + 1] = p0[1]; tri[o + 2] = p0[2];
      tri[o + 3] = a[0]; tri[o + 4] = a[1]; tri[o + 5] = a[2];
      tri[o + 6] = b[0]; tri[o + 7] = b[1]; tri[o + 8] = b[2];
      o += 9;
    }
  }
  off[n] = o;
  e = { flat: T.flat, n, tri, off, px, py, x0, x1, y0, y1, p0: n ? faces[0][0] : null, cx, cy, sx: 0, sy: 0 };
  KEPT_CASTERS.set(L, e);
  return e;
}

// ── AND KEPT ON THE GPU ───────────────────────────────────────────────────────
// What a kept set casts doesn't change while its array comes back, so it needn't be copied into the
// frame's buffer and sent again: 1.5 MB a frame on a civic street from a cab, nearly all of the
// prop map's upload. `keptArena` is a position-only arena (gl/retain.js) on attribute 0, and
// `keptGroupsIn` this frame's groups for it: every set that reaches the box, whole. A set across the
// box's edge goes in whole rather than face by face, which only adds casters the light matrix clips
// or that genuinely shade into the box from just outside it. The lamp maps (gl/lampshadow.js) use both.
// On with T.keep 2; below that, buildPropCasters puts the sets in the frame's buffer as before.
//
// ⚠ AND IN WORLD TILES LESS THE ARENA'S ANCHOR, as the solids' retained groups are (retainWorld): a set
// is written about the centre it was built in less the anchor, so a recentre that moved its points in
// place keeps its range, and the draw adds the anchor less this window's centre to the light matrix
// (keptAnchor, keptMatrix). With no centre all of it is 0 and this is the old arena.
export const keptArena = (gl) => createArena(gl, 3, [[0, 3, 0]]);
const KEPT_REANCHOR = 48;
// The arena's anchor for this frame, moved (and the arena cleared) when the window is too far from it
// for float32. `A` is the caller's own { x, y }, one per arena.
export function keptAnchor(arena, A, wc) {
  const cx = wc ? wc[0] : 0, cy = wc ? wc[1] : 0;
  if (Math.max(Math.abs(cx - A.x), Math.abs(cy - A.y)) > KEPT_REANCHOR || A.cx === undefined) { A.x = cx; A.y = cy; arena.reset(); }
  A.cx = cx; A.cy = cy;
  return A;
}
// `vp` with the arena's shift in front of it: M times a translation by (A.x - A.cx, A.y - A.cy). `vp` itself when there's none.
export function keptMatrix(vp, A, out) {
  const sx = A.x - A.cx, sy = A.y - A.cy;
  if (!sx && !sy) return vp;
  for (let i = 0; i < 12; i++) out[i] = vp[i];
  for (let r = 0; r < 4; r++) out[12 + r] = vp[r] * sx + vp[4 + r] * sy + vp[12 + r];
  return out;
}
// What a group writes from: the anchor of the arena being filled, set by keptGroupsIn. Read only
// inside that arena's retain, which runs straight after; a rebuild there re-writes kept groups with it.
let KEPT_AX = 0, KEPT_AY = 0;
export function keptGroupsIn(kept, box, T = PROP_SHADOW_TUNE, wc = null, A = null) {
  KEPT_AX = A ? A.x : 0; KEPT_AY = A ? A.y : 0;
  const out = [];
  for (const L of kept || []) {
    if (!L) continue;
    const e = keptCasters(L, T, wc);
    if (!e.tri.length || e.x1 + e.sx < box.x0 - 1 || e.x0 + e.sx > box.x1 + 1 || e.y1 + e.sy < box.y0 - 1 || e.y0 + e.sy > box.y1 + 1) continue;
    out.push(e.g || (e.g = { key: e, floats: e.tri.length, write: (d, o) => {
      const t = e.tri, ox = e.cx - KEPT_AX, oy = e.cy - KEPT_AY;
      if (!ox && !oy) { d.set(t, o); return o + t.length; }
      for (let k = 0; k < t.length; k += 3) { d[o + k] = t[k] + ox; d[o + k + 1] = t[k + 1] + oy; d[o + k + 2] = t[k + 2]; }
      return o + t.length;
    } }));
  }
  return out;
}

// ── THE BAY'S RETAINED GROUPS ARE KEPT SETS TOO ────────────────────────────────
// A bayGroup array (a hoodoo tile, a park, a replayed arm's solids) comes back unchanged frame after
// frame, which is the promise the solids layer already retains it on. Walked as loose records, every
// one was tested and its triangles copied and sent again each frame. Handed over as kept sets, they're
// worked out once per array (keptCasters) and kept on the GPU with the street kit's. The loose
// records are the rest, in the list's order. Found by uploadSolids' own walk (gl/context.js), which
// checks a group still sits where it says before trusting it. Once per bay list a frame: the prop map
// and the lamp maps both ask.
const BAY_SPLIT = new WeakMap();
// How far a placed group's castable faces reach from the first one's first point, at rest: { c: [x, y, z], r }. Kept per
// records array, which never changes. Null with nothing in it that casts.
const REACH = new WeakMap();
// `len`: the floats its fans take (placedSoup's length), `asked`: how many times it's been placed, so only a group that
// comes back pays for its soup (a group made new every frame, a rider's body or a rebuilt car, is walked: placeRecs).
function placedReach(recs) {
  let e = REACH.get(recs);
  if (e === undefined) {
    e = null;
    let r2 = 0, cx = 0, cy = 0, cz = 0, len = 0;
    for (let j = 0; j < recs.length; j++) {
      const q = recs[j];
      if (!castable(q)) continue;
      const P = q.p;
      if (!e) { e = { c: P[0], r: 0, len: 0, asked: 0 }; cx = P[0][0]; cy = P[0][1]; cz = P[0][2]; }
      len += (P.length - 2) * 9;
      for (let k = 0; k < P.length; k++) { const v = P[k], dx = v[0] - cx, dy = v[1] - cy, dz = v[2] - cz, d2 = dx * dx + dy * dy + dz * dz; if (d2 > r2) r2 = d2; }
    }
    if (e) { e.r = Math.sqrt(r2); e.len = len; }
    REACH.set(recs, e);
  }
  return e;
}
// ⚠ A PLACED GROUP'S TRIANGLES, AT REST, MADE ONCE PER RECORDS ARRAY (2026-12-18). A hover car in the sky is 3,000 to
// 5,000 faces, and each was walked as an object (castable, the box, the ground test) for every map that asked, six times
// a frame from Residence 24's balcony: 1.8 million vertices a second, and 240 MB of garbage a second in the street's
// build worker, the boxed numbers of a walk V8 wouldn't keep optimised. Now the faces are this flat list, made once:
// a group wholly in the box and clear of the ground moves the lot in one loop (placeSoup), and one across the box's
// edge or near the ground is tested face by face on the same numbers (placeSoupCut). The records never change, as
// REACH says and as the solids layer keeps them on the GPU by the same identity.
// { tri, off, n }: the fans as xyz, where each face's fan starts (and one past the last), and how many faces.
const SOUP = new WeakMap();
function placedSoup(recs) {
  let s = SOUP.get(recs);
  if (s) return s;
  let len = 0, n = 0;
  for (const q of recs) if (castable(q)) { len += (q.p.length - 2) * 9; n++; }
  const tri = new Float64Array(len), off = new Int32Array(n + 1);
  let o = 0, f = 0;
  for (const q of recs) {
    if (!castable(q)) continue;
    off[f++] = o;
    const P = q.p, a = P[0];
    for (let k = 1; k + 1 < P.length; k++) {
      tri[o] = a[0]; tri[o + 1] = a[1]; tri[o + 2] = a[2];
      const b = P[k], c = P[k + 1];
      tri[o + 3] = b[0]; tri[o + 4] = b[1]; tri[o + 5] = b[2];
      tri[o + 6] = c[0]; tri[o + 7] = c[1]; tri[o + 8] = c[2];
      o += 9;
    }
  }
  off[n] = o;
  SOUP.set(recs, s = { tri, off, n });
  return s;
}
// The faces of S whose first corner lands in the box and which have a corner at `flat` or above, through M into `d` from
// `o`, as the walk did them one record at a time. Returns where it got to; CUT_N is how many faces went in.
let CUT_N = 0;
// The same off the records themselves, for a group placed once: no soup made for it.
function placeRecs(d, o, recs, M, x0, y0, x1, y1, flat) {
  const m0 = M[0], m1 = M[1], m2 = M[2], m4 = M[4], m5 = M[5], m6 = M[6], m8 = M[8], m9 = M[9], m10 = M[10], m12 = M[12], m13 = M[13], m14 = M[14];
  let n = 0;
  for (let j = 0; j < recs.length; j++) {
    const r = recs[j];
    if (!castable(r)) continue;
    const P = r.p, a = P[0], np = P.length;
    const ax = m0 * a[0] + m4 * a[1] + m8 * a[2] + m12, ay = m1 * a[0] + m5 * a[1] + m9 * a[2] + m13;
    if (!(ax >= x0 && ax <= x1 && ay >= y0 && ay <= y1)) continue;
    let up = false;
    for (let k = 0; k < np && !up; k++) { const v = P[k]; up = m2 * v[0] + m6 * v[1] + m10 * v[2] + m14 >= flat; }
    if (!up) continue;
    const az = m2 * a[0] + m6 * a[1] + m10 * a[2] + m14;
    for (let k = 1; k + 1 < np; k++) {
      d[o] = ax; d[o + 1] = ay; d[o + 2] = az; o += 3;
      for (let i = k; i <= k + 1; i++) {
        const v = P[i];
        d[o] = m0 * v[0] + m4 * v[1] + m8 * v[2] + m12;
        d[o + 1] = m1 * v[0] + m5 * v[1] + m9 * v[2] + m13;
        d[o + 2] = m2 * v[0] + m6 * v[1] + m10 * v[2] + m14;
        o += 3;
      }
    }
    n++;
  }
  CUT_N = n;
  return o;
}
function placeSoupCut(d, o, S, M, x0, y0, x1, y1, flat) {
  const tri = S.tri, off = S.off;
  const m0 = M[0], m1 = M[1], m2 = M[2], m4 = M[4], m5 = M[5], m6 = M[6], m8 = M[8], m9 = M[9], m10 = M[10], m12 = M[12], m13 = M[13], m14 = M[14];
  let n = 0;
  for (let f = 0; f < S.n; f++) {
    const a = off[f], b = off[f + 1];
    const ax = m0 * tri[a] + m4 * tri[a + 1] + m8 * tri[a + 2] + m12, ay = m1 * tri[a] + m5 * tri[a + 1] + m9 * tri[a + 2] + m13;
    if (!(ax >= x0 && ax <= x1 && ay >= y0 && ay <= y1)) continue;
    let up = false;
    for (let i = a; i < b && !up; i += 3) up = m2 * tri[i] + m6 * tri[i + 1] + m10 * tri[i + 2] + m14 >= flat;
    if (!up) continue;
    for (let i = a; i < b; i += 3) {
      const x = tri[i], y = tri[i + 1], z = tri[i + 2];
      d[o] = m0 * x + m4 * y + m8 * z + m12;
      d[o + 1] = m1 * x + m5 * y + m9 * z + m13;
      d[o + 2] = m2 * x + m6 * y + m10 * z + m14;
      o += 3;
    }
    n++;
  }
  CUT_N = n;
  return o;
}
// `tri` through M into `d` from `o`: a plain function of typed arrays, so it stays optimised whoever calls it.
function placeSoup(d, o, tri, M) {
  const m0 = M[0], m1 = M[1], m2 = M[2], m4 = M[4], m5 = M[5], m6 = M[6], m8 = M[8], m9 = M[9], m10 = M[10], m12 = M[12], m13 = M[13], m14 = M[14];
  for (let i = 0, n = tri.length; i < n; i += 3) {
    const x = tri[i], y = tri[i + 1], z = tri[i + 2];
    d[o + i] = m0 * x + m4 * y + m8 * z + m12;
    d[o + i + 1] = m1 * x + m5 * y + m9 * z + m13;
    d[o + i + 2] = m2 * x + m6 * y + m10 * z + m14;
  }
}
export function bayCasterSplit(bay) {
  const sets = (bay && bay.sets) || null;
  const G = bay && bay.groups;
  const wc = (bay && bay.wc) || null;
  if (!bay || !G || !G.length) return { loose: bay || null, kept: sets, wc };
  let s = BAY_SPLIT.get(bay);
  if (s && s.n === bay.length && s.g === G.length) return s;
  const loose = [], kept = sets ? sets.slice() : [];
  let gi = 0;
  // ⚠ A PLACED GROUP (bayGroup's xf: a lift car, a gun) IS AT REST IN ITS RECORDS and only the solids'
  // shader moves it. Kept as a caster it would cast from rest, so it goes in loose as one entry, its records
  // and its matrix, and buildPropCasters moves each face as it writes it.
  // ⚠ A GROUP UNDER HALF ALPHA CASTS NOTHING, as `castable` drops a record under half: a fading signal mast is
  // its kept set at a group alpha (windshield.js signalMeshEmit), its records at 1.
  // (and one whose records say so, `noCast`: rails, panes and lettering, moved face by face for a shadow nobody could see)
  const take = (g) => {
    if (g.recs.noCast) return;
    if (g.ka != null && g.ka < 0.5) return;
    if (g.xf) loose.push({ placed: g.recs, M: g.xf });
    else kept.push(g.recs);
  };
  // A group marked `out` has no records in the list (windshield.js bayGroup), and its `at` can be the list's length.
  for (let i = 0; i <= bay.length; i++) {
    while (gi < G.length && G[gi].at < i) gi++;
    let took = false;
    while (gi < G.length && G[gi].at === i) {
      const g = G[gi++], recs = g.recs, n = recs.length;
      if (g.out) { if (n) take(g); continue; }
      if (n && i + n <= bay.length && bay[i] === recs[0] && bay[i + n - 1] === recs[n - 1]) { take(g); i += n - 1; took = true; break; }
    }
    if (took || i === bay.length) continue;
    loose.push(bay[i]);
  }
  s = { loose, kept, wc, n: bay.length, g: G.length };
  BAY_SPLIT.set(bay, s);
  return s;
}

// Triangles for every caster in the box, as xyz floats in the map window's frame. `buf` is reused.
//   solids:  lists of solid records ({ p: [[x,y,z]...] }), map window. Film, the room, the birds and
//            the cloth are skipped: see `castable`.
//   kept:    the same, in arrays that don't change: see `keptCasters`. They carry no actors.
//   strokes: { runs: [{ list, ox, oy }], vp, FL }: the stroke list cut where a retained group
//            carries its own shift (strokeRuns), the window camera's view-projection (for each end's
//            depth) and its focal length in the stroke widths' device pixels.
//   travel:  the light's travel direction, world, unit. null for a lamp (gl/lampshadow.js): one buffer
//            serves several lamps on every side of a caster, so a slab is laid as an X of two, each
//            square to the segment, and casts near its full width from any side.
//   trees:   what createTreeCasters made, which takes the grown trees and draws them itself. Without it their triangles
//            go into `buf` with the rest, which is right but is thousands of floats a tree.
export function buildPropCasters(buf, box, { solids, kept, strokes, travel, figIds, trees }, T = PROP_SHADOW_TUNE) {
  let d = buf.data, o = 0;
  const need = (n) => {
    if (o + n <= d.length) return;
    const nd = new Float32Array(Math.max(o + n, d.length * 2));
    nd.set(d.subarray(0, o)); d = nd;
  };
  const put = (x, y, z) => { d[o] = x; d[o + 1] = y; d[o + 2] = z; o += 3; };
  // A slab from A to B, `hw` either side, turned square to the light so it casts its full width.
  const quad = (ax, ay, az, bx, by, bz, px, py, pz, hw) => {
    const pl = Math.hypot(px, py, pz);
    if (pl < 1e-9) return;
    px *= hw / pl; py *= hw / pl; pz *= hw / pl;
    need(18);
    put(ax - px, ay - py, az - pz); put(ax + px, ay + py, az + pz); put(bx + px, by + py, bz + pz);
    put(ax - px, ay - py, az - pz); put(bx + px, by + py, bz + pz); put(bx - px, by - py, bz - pz);
  };
  const slab = (ax, ay, az, bx, by, bz, hw) => {
    const ex = bx - ax, ey = by - ay, ez = bz - az;
    if (travel) {
      quad(ax, ay, az, bx, by, bz, ey * travel[2] - ez * travel[1], ez * travel[0] - ex * travel[2], ex * travel[1] - ey * travel[0], hw);
      return;
    }
    // The X: u is square to the segment and level (or along x for a vertical one), v square to both.
    let ux = ey, uy = -ex, uz = 0;
    if (Math.hypot(ux, uy) < 1e-9) { ux = 0; uy = ez; uz = -ey; }
    quad(ax, ay, az, bx, by, bz, ux, uy, uz, hw);
    quad(ax, ay, az, bx, by, bz, ey * uz - ez * uy, ez * ux - ex * uz, ex * uy - ey * ux, hw);
  };
  let nSolid = 0, nStroke = 0, nActor = 0;
  // A placed group's faces, moved as they're written. ⚠ NO ARRAY IS MADE: a moving car's matrix is a new one every build,
  // and copying every record and point of every car was 95 MB of garbage a second on Ironside Street (2026-12-16).
  const placed = (recs, M) => {
    const e = placedReach(recs);
    if (!e) return;
    const c = e.c, reach = e.r * Math.max(Math.hypot(M[0], M[1], M[2]), Math.hypot(M[4], M[5], M[6]), Math.hypot(M[8], M[9], M[10])) * 1.01;
    const gx = M[0] * c[0] + M[4] * c[1] + M[8] * c[2] + M[12], gy = M[1] * c[0] + M[5] * c[1] + M[9] * c[2] + M[13];
    if (gx + reach < box.x0 - 1 || gx - reach > box.x1 + 1 || gy + reach < box.y0 - 1 || gy - reach > box.y1 + 1) return;
    // Wholly in the box and clear of the ground: every face passes both tests below, so the kept fans go in as they are.
    // The bound is the matrix's Frobenius norm, which no stretch of it can beat (the column norm above can be beaten).
    const F = Math.sqrt(M[0] * M[0] + M[1] * M[1] + M[2] * M[2] + M[4] * M[4] + M[5] * M[5] + M[6] * M[6] + M[8] * M[8] + M[9] * M[9] + M[10] * M[10]);
    const RF = e.r * F * 1.01, gz = M[2] * c[0] + M[6] * c[1] + M[10] * c[2] + M[14];
    need(e.len);
    if (e.asked++ === 0) {
      o = placeRecs(d, o, recs, M, box.x0 - 1, box.y0 - 1, box.x1 + 1, box.y1 + 1, T.flat);
      nSolid += CUT_N;
      return;
    }
    if (gx - RF >= box.x0 - 1 && gx + RF <= box.x1 + 1 && gy - RF >= box.y0 - 1 && gy + RF <= box.y1 + 1 && gz - RF >= T.flat) {
      const S = placedSoup(recs);
      need(S.tri.length);
      placeSoup(d, o, S.tri, M);
      o += S.tri.length; nSolid += S.n;
      return;
    }
    const S = placedSoup(recs);
    need(S.tri.length);
    o = placeSoupCut(d, o, S, M, box.x0 - 1, box.y0 - 1, box.x1 + 1, box.y1 + 1, T.flat);
    nSolid += CUT_N;
  };
  // A grown tree casts its stand-in (gl/tree-shade.js), turned and sized as gl/park-trees.js draws the tree itself.
  const tree = (q) => {
    if (trees) { trees.add(q, !(q.d < T.shadeNear)); nSolid++; return; }
    const S = treeShade(shadeVariant(q), !(q.d < T.shadeNear)), n = S.length, k = q.s, c = Math.cos(q.h || 0) * k, w = Math.sin(q.h || 0) * k;
    need(n);
    for (let i = 0; i < n; i += 3) {
      const x = S[i], y = S[i + 1];
      d[o + i] = q.x + x * c - y * w; d[o + i + 1] = q.y + x * w + y * c; d[o + i + 2] = (q.z || 0) + S[i + 2] * k;
    }
    o += n; nSolid++;
  };
  const walk = (L) => {
    for (let i = 0; i < L.length; i++) {
      const q = L[i];
      if (!q) continue;
      if (q.placed) { placed(q.placed, q.M); continue; }
      if (q.actor) {
        // ⚠ `s` IS TILES PER METRE (actors.js STRIDE), so a person is T.actorH of them tall.
        if (!(q.s > 0) || !inBox(box, q.x, q.y) || (q.a != null && q.a < 0.5)) continue;
        // somebody drawn into this map with their own body (gl/figshadow.js, render's `figs`) casts no slab as well
        if (figIds && q.o && q.o.hd && figIds.has(q.o.hd.id)) continue;
        const z = q.z || 0;
        slab(q.x, q.y, z, q.x, q.y, z + T.actorH * q.s, T.actorW * 0.5 * q.s);
        nActor++;
        continue;
      }
      if (q.tree) { if (!(q.a < 0.5) && inBox(box, q.x, q.y)) tree(q); continue; }
      if (!castable(q)) continue;
      const P = q.p, p0 = P[0];
      if (!inBox(box, p0[0], p0[1]) || !offGround(P, T)) continue;
      need((P.length - 2) * 9);
      for (let k = 1; k + 1 < P.length; k++) {
        put(p0[0], p0[1], p0[2]); put(P[k][0], P[k][1], P[k][2]); put(P[k + 1][0], P[k + 1][1], P[k + 1][2]);
      }
      nSolid++;
    }
  };
  const copy = (e) => {
    if (e.x1 < box.x0 - 1 || e.x0 > box.x1 + 1 || e.y1 < box.y0 - 1 || e.y0 > box.y1 + 1) return;
    if (inBox(box, e.x0, e.y0) && inBox(box, e.x1, e.y1)) {
      need(e.tri.length);
      d.set(e.tri, o);
      o += e.tri.length; nSolid += e.n;
      return;
    }
    for (let i = 0; i < e.n; i++) {
      if (!inBox(box, e.px[i], e.py[i])) continue;
      const a = e.off[i], b = e.off[i + 1];
      need(b - a);
      for (let k = a; k < b; k++) d[o++] = e.tri[k];
      nSolid++;
    }
  };
  for (const L of solids || []) if (L) walk(L);
  for (const L of kept || []) if (L) { if (T.keep) copy(keptCasters(L, T, null, true)); else walk(L); }
  const S = strokes;
  if (S && S.runs && S.vp && S.FL > 0) {
    // `vp` is the WINDOW camera's (windowFrame in context.js), the frame every run is shifted into.
    const m = S.vp;
    const depth = (x, y, z) => m[3] * x + m[7] * y + m[11] * z + m[15];
    for (const run of S.runs) {
      const ox = run.ox || 0, oy = run.oy || 0;
      for (const st of run.list) {
        // ⚠ ONLY A PLAIN CORE CASTS. A halo (`glow`) and an additive stroke (`add`, the rainbow) are
        // light; a feathered core is a rain column; a lit neon tube is a light source.
        if (!st || !st.a || !st.b || st.add || st.glow > 0 || (st.feather > 0) || (st.alpha != null && st.alpha < 0.5)) continue;
        // The unpulled ends when the layer pulls in its shader (strokes.js putStroke).
        const A = st.pl > 0 ? st.ra : st.a, B = st.pl > 0 ? st.rb : st.b;
        // Lying on the ground, a crossing stripe or a kerb line, is paint: T.flat, as for a solid.
        if (A[2] < T.flat && B[2] < T.flat) continue;
        const ax = A[0] + ox, ay = A[1] + oy, bx = B[0] + ox, by = B[1] + oy;
        if (!inBox(box, ax, ay) && !inBox(box, bx, by)) continue;
        const f = Math.max(0.06, Math.min(depth(ax, ay, A[2]), depth(bx, by, B[2])));
        const w = Math.min(T.wMax, Math.max(T.wMin, (st.w || 1) * f / S.FL));
        slab(ax, ay, A[2], bx, by, B[2], w * 0.5);
        nStroke++;
      }
    }
  }
  buf.data = d;
  return { verts: o / 3, solids: nSolid, strokes: nStroke, actors: nActor };
}

// The stroke list as runs of one shift each: a retained group (`list.groups`) was sent in its own
// window and carries its own ox/oy, as splitGroups in context.js reads it; the rest take the frame's.
export function strokeRuns(list, ox, oy) {
  if (!list || !list.length) return [];
  const G = list.groups;
  if (!G || !G.length) return [{ list, ox, oy }];
  const runs = [], rest = [];
  let gi = 0;
  for (let i = 0; i < list.length; i++) {
    while (gi < G.length && G[gi].at < i) gi++;
    if (gi < G.length && G[gi].at === i) {
      const g = G[gi++], recs = g.recs, n = recs.length;
      if (n && i + n <= list.length && list[i] === recs[0] && list[i + n - 1] === recs[n - 1]) {
        runs.push({ list: recs, ox: g.ox == null ? ox : g.ox, oy: g.oy == null ? oy : g.oy });
        i += n - 1; continue;
      }
    }
    rest.push(list[i]);
  }
  if (rest.length) runs.push({ list: rest, ox, oy });
  return runs;
}

// ── THE TREES ─────────────────────────────────────────────────────────────────
// The grown trees' stand-ins (gl/tree-shade.js), each shape put on the GPU once and drawn an instance a tree.
// ⚠ THEY WERE COPIED INTO THE FRAME'S BUFFER, a tree at a time, turned and sized on the CPU: 3,500 to 5,700 floats for one
// near the eye. A walk on Marrow Street wrote 12% more a frame for it (scripts/perf/footwork.mjs, 2026-12-25). A tree is
// six floats now. `add` is buildPropCasters' `trees`; `begin` empties it, `send` uploads, `draw` leaves its own program bound.
const TREE_VERT = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec4 iAt;
layout(location = 2) in vec2 iTurn;
uniform mat4 uLightVP;
void main() {
  vec3 p = vec3(aPos.x * iTurn.x - aPos.y * iTurn.y, aPos.x * iTurn.y + aPos.y * iTurn.x, aPos.z) * iAt.w;
  gl_Position = uLightVP * vec4(iAt.xyz + p, 1.0);
}`;
const TREE_FLOATS = 6;
export function createTreeCasters(gl) {
  let vs, fs;
  try {
    vs = compileShader(gl, gl.VERTEX_SHADER, TREE_VERT, 'tree shadow vertex');
    fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG, 'tree shadow fragment');
  } catch { return null; }
  const prog = gl.createProgram();
  gl.attachShader(prog, vs); gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  const uVP = gl.getUniformLocation(prog, 'uLightVP');
  const inst = gl.createBuffer();
  const kinds = new Map();   // variant and lod -> { vao, verts, at: [six floats a tree], first }
  let data = new Float32Array(64 * TREE_FLOATS), cap = 0, n = 0, verts = 0;
  const kindOf = (v, far) => {
    const id = v * 2 + (far ? 1 : 0);
    let k = kinds.get(id);
    if (k) return k;
    const S = treeShade(v, far), vao = gl.createVertexArray(), vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, S, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    for (const l of [1, 2]) { gl.enableVertexAttribArray(l); gl.vertexAttribDivisor(l, 1); }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    kinds.set(id, k = { vao, verts: S.length / 3, at: [], first: 0 });
    return k;
  };
  return {
    begin() { for (const k of kinds.values()) k.at.length = 0; n = 0; verts = 0; },
    add(q, far) {
      const k = kindOf(shadeVariant(q), far), h = q.h || 0;
      k.at.push(q.x, q.y, q.z || 0, q.s, Math.cos(h), Math.sin(h));
      n++; verts += k.verts;
    },
    get verts() { return verts; },
    send() {
      if (!n) return;
      if (data.length < n * TREE_FLOATS) data = new Float32Array(n * TREE_FLOATS * 2);
      let o = 0;
      for (const k of kinds.values()) { k.first = o; for (let i = 0; i < k.at.length; i++) data[o++] = k.at[i]; }
      gl.bindBuffer(gl.ARRAY_BUFFER, inst);
      if (o * 4 > cap) { cap = data.byteLength; gl.bufferData(gl.ARRAY_BUFFER, cap, gl.DYNAMIC_DRAW); }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, o);
      // no base instance in WebGL2, so each kind points at its own stretch of the buffer
      for (const k of kinds.values()) {
        if (!k.at.length) continue;
        gl.bindVertexArray(k.vao);
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, TREE_FLOATS * 4, k.first * 4);
        gl.vertexAttribPointer(2, 2, gl.FLOAT, false, TREE_FLOATS * 4, k.first * 4 + 16);
      }
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    },
    draw(vp) {
      if (!n) return;
      gl.useProgram(prog);
      gl.uniformMatrix4fv(uVP, false, vp);
      for (const k of kinds.values()) {
        if (!k.at.length) continue;
        gl.bindVertexArray(k.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, k.verts, k.at.length / TREE_FLOATS);
      }
      gl.bindVertexArray(null);
    },
  };
}

// ── THE MAP ───────────────────────────────────────────────────────────────────
// Every exit returns null, as in shadow.js: a map that half-exists samples undefined, which is a
// shadow everywhere.
export function createPropShadowLayer(gl, size = PROP_SHADOW_SIZE) {
  const dim = Math.min(size, gl.getParameter(gl.MAX_TEXTURE_SIZE) || size);
  let vs, fs;
  try {
    vs = compileShader(gl, gl.VERTEX_SHADER, VERT, 'prop shadow vertex');
    fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG, 'prop shadow fragment');
  } catch { return null; }
  const prog = gl.createProgram();
  gl.attachShader(prog, vs); gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  const uLightVP = gl.getUniformLocation(prog, 'uLightVP');

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, dim, dim, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  // A plain depth read and NEAREST, for the ANGLE reason written in shadow.js.
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); return null; }

  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  let cap = 0;
  const buf = { data: new Float32Array(1 << 14) };
  const vp32 = new Float32Array(16);
  const arena = keptArena(gl), anchor = {}, vpK = new Float32Array(16);
  const trees = createTreeCasters(gl);   // null when it can't be made, and then they go in the frame's buffer
  let last = null;

  // Builds and draws the map. Returns what the readers need, or null when nothing in the box casts
  // (and then the readers' taps are skipped: an empty map would answer lit everywhere anyway).
  // Leaves the default framebuffer bound; the caller sets its own viewport after, as after sunPass.
  function render(sun, eye, fwd, casters) {
    const box = propBox(eye, fwd);
    // ⚠ SNAPPED TO THE MAP'S TEXELS (lightMatrix's `texels`). This box follows the eye every frame,
    // and unsnapped it slid a fraction of a texel each time: every shadow in it, a street-kit bridge's
    // roof on its own floor most of all, flashed as you moved.
    const vp = lightMatrix(sun, box, dim);
    // The light's travel direction is the matrix's third row, normalised (see lightMatrix).
    const tl = Math.hypot(vp[2], vp[6], vp[10]) || 1;
    const travel = [vp[2] / tl, vp[6] / tl, vp[10] / tl];
    // The kept sets from the arena (keptGroupsIn), the rest built and sent as before.
    const keep = PROP_SHADOW_TUNE.keep >= 2;
    // the close-up people, with their own bodies (street-hd.js shadowCasters), in place of their slabs
    const figs = casters.figs || null;
    if (trees) trees.begin();
    const n = buildPropCasters(buf, box, { ...casters, kept: keep ? null : casters.kept, travel, figIds: figs ? figs.ids : null, trees });
    const tv = trees ? trees.verts : 0;
    if (keep) keptAnchor(arena, anchor, casters.wc);
    const runs = keep ? arena.retain(keptGroupsIn(casters.kept, box, PROP_SHADOW_TUNE, casters.wc, anchor)) : null;
    const kv = runs ? arena.verts : 0;
    last = { ...n, kept: kv, trees: tv, box };
    if (!n.verts && !kv && !tv && !figs) return null;
    if (tv) trees.send();
    if (n.verts) {
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      const bytes = n.verts * 12;
      if (bytes > cap) { cap = Math.max(bytes, cap * 2, 1 << 16); gl.bufferData(gl.ARRAY_BUFFER, cap, gl.DYNAMIC_DRAW); }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf.data, 0, n.verts * 3);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, dim, dim);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);   // slabs and open solids, as shadow.js
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.0, 2.0);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uLightVP, false, vp);
    if (kv) {
      const m = keptMatrix(vp, anchor, vpK);
      if (m !== vp) gl.uniformMatrix4fv(uLightVP, false, m);
      gl.bindVertexArray(arena.vao); for (const r of runs) gl.drawArrays(gl.TRIANGLES, r[0], r[1]);
      if (m !== vp) gl.uniformMatrix4fv(uLightVP, false, vp);
    }
    if (n.verts) { gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLES, 0, n.verts); }
    gl.bindVertexArray(null);
    if (tv) trees.draw(vp);
    if (figs) { try { figs.draw(vp); } catch { /* a figure that can't draw casts nothing this frame */ } }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(0, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (let i = 0; i < 16; i++) vp32[i] = vp[i];
    // The bias in this box's depth range, as sunShadowFor converts the mass map's.
    const span = Math.max(1, Math.hypot(box.x1 - box.x0, box.y1 - box.y0, box.z1 - box.z0));
    return { tex, vp32, texel: 1 / dim, bias: PROP_BIAS_TILES / span, size: dim, tris: (n.verts + kv + tv) / 3 };
  }
  return { render, size: dim, get last() { return last; } };
}
