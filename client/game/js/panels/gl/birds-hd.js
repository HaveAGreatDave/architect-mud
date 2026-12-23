// THE BIRDS CLOSE TO YOU, drawn from the jointed mesh in ../bird-rig.js.
//
// One instanced mesh a species, its poses the rows of a float texture, as gl/fauna.js does it. What's new
// is that a bird carries two clips and how much of each, so it reads four rows and is blended between
// them: a goose lowers its head to graze, and a landing one shuts its wings, with nothing stepped on the
// CPU. The light, the feather edges and the markings are worked out per fragment.
//
// ⚠ A ROW IS BAKED THE FIRST TIME A BIRD NEEDS IT, a few a frame (BAKE_MS), because a species is four
// hundred of them at about a millisecond each. A bird asking for a row that isn't there yet is given the
// other end of its blend, or the resting pose, for that frame. The rest are filled in one a frame while a
// species is in sight.
//
// ⚠ THE BUILD HALF NEVER BAKES. `pack` turns records into floats and is all a packing GL does; `set` takes
// them on the drawing side and swaps out the rows that aren't ready (gl/fauna.js hand and take).
import { viewProjMatrix } from './camera.js';
import { makeVertexStream } from './stream.js';
import { birdRig, rigRows } from '../bird-rig.js';
import { declareProgram, layerProgram } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';

const STRIDE = 16;          // x y z scale | heading pitch roll alpha | A0 A1 mixA B0 | B1 mixB weight glow
const UNIT = 7;             // gl/fauna.js's unit: no other layer binds it
const TW = 1024;            // the pose texture's width; a row of the table is `lines` of these
const BAKE_MS = 2.5;

// a row of the pose texture for this vertex, and the normal packed in its w; `uLines` is how many lines a row takes
const POSE_GLSL = `
uniform highp sampler2D uPose;
uniform int uLines;
vec4 fetchRow(float row) {
  return texelFetch(uPose, ivec2(gl_VertexID & 1023, int(row + 0.5) * uLines + (gl_VertexID >> 10)), 0);
}
vec3 unpackN(float w) {
  float x = floor(w / 4096.0);
  vec2 e = vec2(x, w - x * 4096.0) / 4095.0 * 2.0 - 1.0;
  vec3 v = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (v.z < 0.0) v.xy = (1.0 - abs(v.yx)) * vec2(v.x >= 0.0 ? 1.0 : -1.0, v.y >= 0.0 ? 1.0 : -1.0);
  return normalize(v);
}`;

const VERT = `#version 300 es
in vec3 aA;
in vec3 aB;
in vec3 aU;
in vec4 aPat;
in vec2 aMask;
in vec4 iPos;
in vec4 iAng;
in vec4 iRowA;
in vec4 iRowB;
${POSE_GLSL}
uniform mat4 uViewProj;
uniform float uFogNear;
uniform float uFogFar;
uniform float uFogAmt;
out vec3 vA;
out vec3 vB;
out vec3 vU;
out vec3 vPat;
flat out float vKind;
out vec2 vMask;
out vec3 vN;
out vec3 vW;
out float vFog;
out float vAlpha;
void main() {
  vec4 a0 = fetchRow(iRowA.x), a1 = fetchRow(iRowA.y);
  vec3 p = mix(a0.xyz, a1.xyz, iRowA.z), n = mix(unpackN(a0.w), unpackN(a1.w), iRowA.z);
  if (iRowB.z > 0.001) {
    vec4 b0 = fetchRow(iRowA.w), b1 = fetchRow(iRowB.x);
    p = mix(p, mix(b0.xyz, b1.xyz, iRowB.y), iRowB.z);
    n = mix(n, mix(unpackN(b0.w), unpackN(b1.w), iRowB.y), iRowB.z);
  }
  vec3 m = p * iPos.w;
  float ch = cos(iAng.x), sh = sin(iAng.x), cp = cos(iAng.y), sp = sin(iAng.y), cr = cos(iAng.z), sr = sin(iAng.z);
  vec3 F = vec3(ch * cp, sh * cp, sp), S0 = vec3(-sh, ch, 0.0), U0 = vec3(-ch * sp, -sh * sp, cp);
  vec3 S = S0 * cr + U0 * sr, U = U0 * cr - S0 * sr;
  vec3 w = iPos.xyz + F * m.x + S * m.y + U * m.z;
  vN = F * n.x + S * n.y + U * n.z;
  vW = w;
  gl_Position = uViewProj * vec4(w, 1.0);
  vA = aA; vB = aB; vU = aU; vPat = aPat.xyz; vKind = aPat.w; vMask = aMask; vAlpha = iAng.w;
  float ff = clamp((gl_Position.w - uFogNear) / max(1e-3, uFogFar - uFogNear), 0.0, 1.0);
  vFog = ff * ff * uFogAmt;
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec3 vA;
in vec3 vB;
in vec3 vU;
in vec3 vPat;
flat in float vKind;
in vec2 vMask;
in vec3 vN;
in vec3 vW;
in float vFog;
in float vAlpha;
uniform vec3 uFog;
uniform vec3 uFringe;
uniform vec3 uEye;
uniform vec4 uSun;      // toward the sun, and how strong it is
uniform vec3 uSunCol;
uniform float uDim;
out vec4 outColor;
void main() {
  if (vAlpha <= 0.002) discard;
  vec3 V = normalize(uEye - vW), N = normalize(vN);
  bool back = dot(N, V) < 0.0;
  if (back) N = -N;
  float m = vMask.x, fm = max(fwidth(m), 1e-4) + vMask.y * 0.25;
  vec3 c = mix(vA, vB, smoothstep(-fm, fm, m));
  int kind = int(vKind + 0.5);
  float u = vPat.x, v = vPat.y, k = vPat.z, gloss = 0.06;
  if (back && kind != 4) c = mix(c, vU, 0.85);
  if (kind == 1) {
    // rows of feather tips, each one's pale edge over the shadow it throws on the next
    float fade = 1.0 - smoothstep(0.25, 0.8, max(fwidth(u), fwidth(v)));
    float r = floor(v), x = fract(u + 0.5 * mod(r, 2.0)) - 0.5, e = fract(v) + x * x * 1.9;
    float edge = smoothstep(0.62, 0.8, e) * (1.0 - smoothstep(0.93, 1.0, e));
    c = mix(c, uFringe, edge * k * 0.8 * fade);
    c *= 1.0 - k * fade * (0.30 * smoothstep(0.97, 1.05, e) + 0.12 * (1.0 - smoothstep(0.0, 0.3, fract(v))));
    c *= 1.0 - 0.10 * k * fade * (1.0 - smoothstep(0.0, 0.06, abs(x)));
  } else if (kind == 2 || kind == 3) {
    // one flight feather: the shaft, a pale edge, barbs, and on a hawk or a falcon the bars across it
    float au = abs(u), fade = 1.0 - smoothstep(0.15, 0.7, fwidth(u));
    if (kind == 3) { float b = fract(v), fb = fwidth(v); c *= 1.0 - k * 0.6 * smoothstep(0.5, 0.58 + fb, b) * (1.0 - smoothstep(0.86 - fb, 0.94, b)) * (1.0 - smoothstep(0.3, 1.0, fb)); }
    c *= 1.0 - 0.28 * fade * (1.0 - smoothstep(0.03, 0.11, au));
    c = mix(c, uFringe, 0.45 * k * fade * smoothstep(0.80, 0.95, au));
    c *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.35, 1.0 - au)) * step(u, 0.0) * fade;
    gloss = 0.14;
  } else if (kind == 4) {
    float r = length(vPat.xy);
    c = mix(vec3(0.015, 0.012, 0.012), vA, smoothstep(0.52, 0.60, r));
    c = mix(c, mix(vA * 0.35, vB, k), smoothstep(0.82, 0.9, r));
    c += vec3(0.9) * (1.0 - smoothstep(0.12, 0.2, length(vPat.xy - vec2(0.24, 0.34))));
    gloss = 0.5;
  } else if (kind == 5) {
    // the sheen on a pigeon's neck and a drake's head: green face on, violet as it turns away
    float f = 1.0 - max(0.0, dot(N, V)), h = N.z * 0.5 + f * 1.5;
    vec3 gr = vec3(0.10, 0.52, 0.34), vi = vec3(0.46, 0.20, 0.56);
    c = mix(c, mix(gr, vi, smoothstep(0.55, 1.05, h)) * (0.65 + 0.5 * dot(c, vec3(0.6))), k * 0.62);
    gloss = 0.35 * k;
  } else if (kind == 6) {
    float x = fract(u) - 0.5, y = fract(v + 0.37 * floor(u)), fade = 1.0 - smoothstep(0.3, 0.9, fwidth(v));
    c = mix(c, vA, k * 0.8 * fade * (1.0 - smoothstep(0.07, 0.2, abs(x) + abs(y - 0.5) * 0.24)));
  } else if (kind == 7) {
    float y = fract(v), fv = fwidth(v);
    c = mix(c, vA * 0.8, k * 0.75 * (1.0 - smoothstep(0.10, 0.2 + fv, abs(y - 0.5))) * (1.0 - smoothstep(0.35, 0.9, fv)));
  } else if (kind == 8) {
    // a starling: near black, glossed green and purple as it turns, with a pale spangle on each feather's tip
    float f = 1.0 - max(0.0, dot(N, V)), h = N.z * 0.4 + f * 1.3 + 0.25 * sin(v * 0.6);
    c = mix(c, mix(vec3(0.05, 0.30, 0.24), vec3(0.26, 0.10, 0.36), smoothstep(0.35, 0.95, h)), 0.5);
    float fw = max(fwidth(u), fwidth(v)), fade = 1.0 - smoothstep(0.3, 0.9, fw), r = floor(v);
    vec2 q = vec2(fract(u + 0.5 * mod(r, 2.0)) - 0.5, (fract(v) - 0.72) * 0.9);
    float spot = 1.0 - smoothstep(0.05, 0.10 + fw * 0.5, length(vec2(q.x, max(0.0, abs(q.y + abs(q.x) * 1.1) - 0.05))));
    c = mix(c, uFringe, k * mix(0.07, spot * 0.9, fade));
    gloss = 0.32;
  }
  float nl = dot(N, uSun.xyz), sky = 0.5 + 0.5 * N.z;
  float lit = smoothstep(-0.25, 0.9, nl) * uSun.w;
  // a feather with the sun behind it lets some through
  if (kind == 2 || kind == 3) lit = max(lit, 0.45 * uSun.w * smoothstep(0.0, 0.8, -nl));
  vec3 li = mix(vec3(0.50, 0.48, 0.47), vec3(0.80, 0.84, 0.90), sky) * (1.0 - 0.22 * uSun.w) + uSunCol * lit * 0.62;
  vec3 H = normalize(uSun.xyz + V);
  float sp = pow(max(0.0, dot(N, H)), kind == 4 ? 60.0 : 16.0) * gloss * uSun.w;
  c = (c * li + uSunCol * sp + vec3(0.8, 0.86, 0.95) * 0.05 * pow(1.0 - max(0.0, dot(N, V)), 3.0)) * uDim;
  c = mix(c, uFog, vFog);
  outColor = vec4(c * vAlpha, vAlpha);
}`, 'outColor');

/** Where a view-projection matrix is looking from: the point its x, y and w rows all send to nothing. */
export function eyeOf(m) {
  const r = (i) => [m[i], m[i + 4], m[i + 8], m[i + 12]], a = r(0), b = r(1), c = r(3);
  const det = (i, j, k) => a[i] * (b[j] * c[k] - b[k] * c[j]) - a[j] * (b[i] * c[k] - b[k] * c[i]) + a[k] * (b[i] * c[j] - b[j] * c[i]);
  const x = det(1, 2, 3), y = -det(0, 2, 3), z = det(0, 1, 3), w = -det(0, 1, 2);
  return Math.abs(w) > 1e-12 ? [x / w, y / w, z / w] : [0, 0, 1e6];
}

const packN = (x, y, z) => {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let a = x / s, b = y / s;
  if (z < 0) { const t = (1 - Math.abs(b)) * (a >= 0 ? 1 : -1); b = (1 - Math.abs(a)) * (b >= 0 ? 1 : -1); a = t; }
  return Math.round((a * 0.5 + 0.5) * 4095) * 4096 + Math.round((b * 0.5 + 0.5) * 4095);
};

/** This frame's close-up birds as floats, a block a species: { list: [[species, count, Float32Array]], sun, night }. */
let LAST = [];
/** The close-up birds of the last frame packed, for a bench to aim at. */
export const lastBirds = () => LAST;
export function packBirds(recs) {
  LAST = recs;
  const by = new Map();
  for (const r of recs) { let l = by.get(r.sp); if (!l) by.set(r.sp, l = []); l.push(r); }
  const out = [], q = [0, 0, 0];
  for (const [sp, list] of by) {
    const rig = birdRig(sp);
    if (!rig) continue;
    const d = new Float32Array(list.length * STRIDE);
    list.forEach((r, i) => {
      const o = i * STRIDE, h = r.hd;
      d[o] = r.x; d[o + 1] = r.y; d[o + 2] = r.z; d[o + 3] = h.scale;
      d[o + 4] = r.heading || 0; d[o + 5] = h.pitch ?? (r.pitch || 0); d[o + 6] = h.roll ?? (r.roll || 0); d[o + 7] = r.a == null ? 1 : r.a;
      rigRows(rig, h.a.clip, h.a.u, q, 0) || (q[0] = q[1] = q[2] = 0);
      d[o + 8] = q[0]; d[o + 9] = q[1]; d[o + 10] = q[2];
      const okB = h.w > 0.001 && rigRows(rig, h.b.clip, h.b.u, q, 0);
      d[o + 11] = okB ? q[0] : 0; d[o + 12] = okB ? q[1] : 0; d[o + 13] = okB ? q[2] : 0; d[o + 14] = okB ? h.w : 0;
    });
    out.push([sp, list.length, d]);
  }
  const h = recs[0]?.hd;
  return { list: out, sun: h?.sun || null, night: h?.night || 0 };
}

export function createBirdsHD(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'birds close up');
  const A = (n) => gl.getAttribLocation(prog, n), U = (n) => gl.getUniformLocation(prog, n);
  const loc = { a: A('aA'), b: A('aB'), u: A('aU'), pat: A('aPat'), mask: A('aMask'), pos: A('iPos'), ang: A('iAng'), ra: A('iRowA'), rb: A('iRowB') };
  const un = {};
  for (const n of ['uPose', 'uLines', 'uViewProj', 'uFogNear', 'uFogFar', 'uFogAmt', 'uFog', 'uFringe', 'uEye', 'uSun', 'uSunCol', 'uDim']) un[n] = U(n);
  const groups = new Map();
  let live = [], birds = 0, baked = 0, light = {};

  function groupFor(sp) {
    if (groups.has(sp)) return groups.get(sp);
    const rig = birdRig(sp);
    if (!rig) { groups.set(sp, null); return null; }
    const n = rig.verts, d = new Float32Array(n * 15);
    rig.looks.forEach((l, i) => d.set([...l.a, ...l.b, ...l.u, l.pu, l.pv, l.ps, l.pat, l.m, l.soft], i * 15));
    const vao = gl.createVertexArray(), vb = gl.createBuffer(), ib = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
    [[loc.a, 3, 0], [loc.b, 3, 3], [loc.u, 3, 6], [loc.pat, 4, 9], [loc.mask, 2, 13]].forEach(([l, c, o]) => {
      if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, c, gl.FLOAT, false, 60, o * 4); }
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, rig.index, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const stream = makeVertexStream(gl, vao, STRIDE, [[loc.pos, 4, 0], [loc.ang, 4, 16], [loc.ra, 4, 32], [loc.rb, 4, 48]], STRIDE * 16);
    gl.bindVertexArray(vao);
    for (const l of [loc.pos, loc.ang, loc.ra, loc.rb]) if (l >= 0) gl.vertexAttribDivisor(l, 1);
    gl.bindVertexArray(null);
    const lines = Math.ceil(n / TW), tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, TW, lines * rig.rows);
    for (const [k, v] of [['MIN_FILTER', 'NEAREST'], ['MAG_FILTER', 'NEAREST'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) gl.texParameteri(gl.TEXTURE_2D, gl['TEXTURE_' + k], gl[v]);
    const g = { sp, rig, vao, vb, ib, stream, tex, lines, ready: new Uint8Array(rig.rows), next: 0, n: 0, buf: new Float32Array(TW * lines * 4) };
    groups.set(sp, g);
    bake(g, 0);
    return g;
  }
  function bake(g, k) {
    if (g.ready[k]) return;
    const { pos, nrm } = g.rig.row(k), b = g.buf;
    for (let i = 0, o = 0, p = 0; i < g.rig.verts; i++, o += 4, p += 3) { b[o] = pos[p]; b[o + 1] = pos[p + 1]; b[o + 2] = pos[p + 2]; b[o + 3] = packN(nrm[p], nrm[p + 1], nrm[p + 2]); }
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    gl.bindTexture(gl.TEXTURE_2D, g.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, k * g.lines, TW, g.lines, gl.RGBA, gl.FLOAT, b);
    g.ready[k] = 1; baked++;
  }

  /** Take a frame's packed birds, baking what they need. `ms` is the most time to spend on it. */
  function set(packed, ms = BAKE_MS) {
    for (const g of live) g.n = 0;
    live = []; birds = 0;
    const t0 = performance.now(), more = () => performance.now() - t0 < ms;
    light = packed || light;
    for (const [sp, n, d] of packed?.list || []) {
      const g = groupFor(sp);
      if (!g || !n) continue;
      for (let o = 0; o < n * STRIDE; o += STRIDE) {
        for (const k of [8, 9, 11, 12]) if (!g.ready[d[o + k]] && (k < 11 || d[o + 14] > 0) && more()) bake(g, d[o + k]);
        const okA = g.ready[d[o + 8]], ok1 = g.ready[d[o + 9]];
        if (!okA || !ok1) { const r = okA ? d[o + 8] : ok1 ? d[o + 9] : -1; if (r < 0) d[o + 8] = d[o + 9] = g.ready[d[o + 11]] && d[o + 14] > 0 ? d[o + 11] : 0; else d[o + 8] = d[o + 9] = r; }
        if (d[o + 14] > 0) { const b0 = g.ready[d[o + 11]], b1 = g.ready[d[o + 12]]; if (!b0 && !b1) d[o + 14] = 0; else if (!b0) d[o + 11] = d[o + 12]; else if (!b1) d[o + 12] = d[o + 11]; }
      }
      g.stream.write(d, n * STRIDE);
      g.n = n; birds += n; live.push(g);
    }
    // the rest of a species that's in sight, one row a frame
    for (const g of live) { while (g.next < g.rig.rows && g.ready[g.next]) g.next++; if (g.next < g.rig.rows && more()) bake(g, g.next); }
    return birds;
  }

  /** `opts`: fog; birdSun { dir [x, y], elev } in place of the frame's sun, and birdVP in place of the camera's own matrix. */
  function draw(cam, cssH, opts = {}) {
    if (!birds) return 0;
    const vp = opts.birdVP || viewProjMatrix(cam, cssH, opts.near, opts.far), f = opts.fog, sun = opts.birdSun || light.sun;
    gl.useProgram(prog); applyLinOut(gl, prog);
    gl.uniformMatrix4fv(un.uViewProj, false, vp);
    lightUp(un, vp, f, sun, light.night);
    gl.uniform1i(un.uPose, UNIT);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    let tris = 0;
    for (const g of live) {
      gl.bindTexture(gl.TEXTURE_2D, g.tex);
      gl.uniform1i(un.uLines, g.lines);
      gl.uniform3fv(un.uFringe, g.rig.fringe);
      gl.bindVertexArray(g.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, g.rig.index.length, gl.UNSIGNED_SHORT, 0, g.n);
      tris += g.rig.index.length / 3 * g.n;
    }
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    return tris;
  }
  /** The fog, the eye and the light, for any program on BIRD_FRAG. */
  function lightUp(un, vp, f, sun, night) {
    gl.uniform3f(un.uFog, f ? f.col[0] : 0, f ? f.col[1] : 0, f ? f.col[2] : 0);
    gl.uniform1f(un.uFogNear, f ? f.near : 1e9); gl.uniform1f(un.uFogFar, f ? f.far : 1e9 + 1); gl.uniform1f(un.uFogAmt, f ? f.amt : 0);
    const e = eyeOf(vp), el = sun && sun.dir ? Math.max(0, Math.min(0.98, sun.elev || 0)) : 0, up = sun && sun.dir ? Math.min(1, Math.max(0, (sun.elev || 0) + 0.05) * 6) : 0;
    const flat = Math.sqrt(1 - el * el), dl = sun && sun.dir ? Math.hypot(sun.dir[0], sun.dir[1]) || 1 : 1, low = 1 - Math.min(1, el / 0.45);
    gl.uniform3f(un.uEye, e[0], e[1], e[2]);
    gl.uniform4f(un.uSun, sun && sun.dir ? sun.dir[0] / dl * flat : 0, sun && sun.dir ? sun.dir[1] / dl * flat : 0, sun && sun.dir ? el : 1, up);
    gl.uniform3f(un.uSunCol, 1, 0.95 - 0.2 * low, 0.86 - 0.4 * low);
    gl.uniform1f(un.uDim, 1 - 0.55 * Math.min(1, night || 0));
  }
  /**
   * A species' mesh for a program of somebody else's (gl/fauna.js, the swarm): its buffers on fixed attribute
   * locations 0-4 (SWARM_IN), or null until every row of `clips` is baked. ⚠ That program picks rows in its
   * shader, so nothing can swap out one that isn't there; it waits, a few rows a frame.
   */
  function swarm(sp, clips, ms = BAKE_MS) {
    const g = groupFor(sp);
    if (!g) return null;
    if (g.swarm) return g.swarm;
    const t0 = performance.now();
    for (const c of clips) {
      const { at, n } = g.rig.clips[c];
      for (let k = at; k < at + n; k++) if (!g.ready[k]) { if (performance.now() - t0 > ms) return null; bake(g, k); }
    }
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, g.vb);
    [[3, 0], [3, 3], [3, 6], [4, 9], [2, 13]].forEach(([c, o], l) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, c, gl.FLOAT, false, 60, o * 4); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ib);
    const ids = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ids);
    gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 1, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(5, 1);
    gl.bindVertexArray(null);
    g.swarm = { vao, ids, tex: g.tex, lines: g.lines, count: g.rig.index.length, fringe: g.rig.fringe,
      clips: new Float32Array(clips.flatMap((c) => [g.rig.clips[c].at, g.rig.clips[c].n])) };
    return g.swarm;
  }
  return { set, draw, swarm, lightUp, get birds() { return birds; }, get baked() { return baked; } };
}

declareProgram(VERT, FRAG);
/** The mesh's inputs on fixed locations, its pose fetch, and the fragment half, for a program that draws it itself. */
export const SWARM_IN = `
layout(location = 0) in vec3 aA;
layout(location = 1) in vec3 aB;
layout(location = 2) in vec3 aU;
layout(location = 3) in vec4 aPat;
layout(location = 4) in vec2 aMask;
layout(location = 5) in float aId;
out vec3 vA; out vec3 vB; out vec3 vU; out vec3 vPat; flat out float vKind; out vec2 vMask; out vec3 vN; out vec3 vW; out float vFog; out float vAlpha;
` + POSE_GLSL;
export const BIRD_FRAG = FRAG;
