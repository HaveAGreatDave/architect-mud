// signal-fade-check: does a fading signal mast drawn at a group alpha look as the faded copy did?
//
//   node scripts/perf/signal-fade-check.mjs [--frames N] [--tune k=v,...]
//
// With RENDER_TUNE.signalFadeKa a mast in the fade band is its kept set handed over with a group alpha
// (`ka`, windshield.js signalMeshEmit), where it used to be a copy of the set with every record's alpha at
// the step. The solids shader multiplies the group's alpha into the record's (uKitFade.w), and the prop
// shadows skip a group under half as they skip a record (gl/propshadow.js bayCasterSplit). Get either wrong
// and a faded mast draws solid, or casts a shadow it didn't.
//
// This turns in place on Marrow on foot (the masts sweep through the band as the head turns) under the real
// installer's sink (`bayOut`), and each frame hands the bay list to two gl/context.js views under a fake
// WebGL2: one as it is, one with every group of alpha under 1 put into the stream as the copy the old path
// made (records at the group's alpha). Each draw's alpha is multiplied by the uKitFade it was drawn with, as
// the shader does, and the triangles, alpha included, have to match. The prop casters are compared too.
// Exits 1 on any difference, and when no group with an alpha under 1 was seen, because then it proved nothing.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openScene, PLACES } from './scene.mjs';
import { FPS_EYE, FOOT_NEAR, FOOT_TUNE } from '../../client/game/js/panels/foot-tune.js';

globalThis.fetch = async (u) => {
  try {
    const b = readFileSync(fileURLToPath(String(u)));
    return { ok: true, status: 200, json: async () => JSON.parse(b.toString('utf8')), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  } catch { return { ok: false, status: 404 }; }
};
const { createGLView } = await import(new URL('../../client/game/js/panels/gl/context.js', import.meta.url).href);
const { liteView, liteStats } = await import(new URL('../../client/game/js/panels/gl/lite.js', import.meta.url).href);
const { buildPropCasters, bayCasterSplit, PROP_SHADOW_TUNE } = await import(new URL('../../client/game/js/panels/gl/propshadow.js', import.meta.url).href);

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const FRAMES = Number(opt('--frames', 400));

function fakeView() {
  let vao = null, ab = null, shift = [0, 0], fade = [0, 0, 1e9, 1];
  const copyAt = {};
  const vaoBuf = new Map(), mirrors = new Map(), strideOf = new Map();
  let draws = [];
  const fns = {
    createBuffer: () => ({ buf: 1 }), createVertexArray: () => ({ vao: 1 }), createTexture: () => ({ tex: 1 }),
    bindVertexArray: (v) => { vao = v; },
    bindBuffer: (t, b) => { if (t === 'ARRAY_BUFFER') { ab = b; if (vao) vaoBuf.set(vao, b); } else copyAt[t] = b; },
    vertexAttribPointer: (l, n, ty, norm, stride) => { if (ab) strideOf.set(ab, stride / 4); },
    bufferData: (t, size) => { const b = t === 'ARRAY_BUFFER' ? ab : copyAt[t]; if (b && typeof size === 'number') mirrors.set(b, new Float32Array(size / 4)); },
    copyBufferSubData: (rt, wt, ro, wo, n) => { const r = mirrors.get(copyAt[rt]), w = mirrors.get(copyAt[wt]); if (r && w) w.set(r.slice(ro / 4, (ro + n) / 4), wo / 4); },
    bufferSubData: (t, off, data, src = 0, len) => { if (t !== 'ARRAY_BUFFER') return; const m = mirrors.get(ab); if (!m) return; const n = len ?? data.length - src; m.set(data.subarray(src, src + n), off / 4); },
    getUniformLocation: (p, name) => ({ name }),
    uniform2f: (loc, x, y) => { if (loc && loc.name === 'uRetShift') shift = [Math.fround(x), Math.fround(y)]; },
    uniform4f: (loc, x, y, z, w) => { if (loc && loc.name === 'uKitFade') fade = [x, y, z, w]; },
    uniform4fv: (loc, v) => { if (loc && loc.name === 'uKitFade') fade = [v[0], v[1], v[2], v[3]]; },
    drawArrays: (mode, first, n) => {
      const b = vao && vaoBuf.get(vao), st = strideOf.get(b);
      if (b && st && mirrors.get(b)) draws.push({ st, f: mirrors.get(b).slice(first * st, (first + n) * st), sx: shift[0], sy: shift[1], fade: fade.slice() });
    },
    getProgramParameter: () => true, getShaderParameter: () => true, getExtension: () => null, isContextLost: () => false,
    getAttribLocation: () => 1, getParameter: () => 0, checkFramebufferStatus: () => 'COMPLETE',
    getContextAttributes: () => ({}),
  };
  const gl = new Proxy({}, { get: (o, k) => (k in fns ? fns[k] : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) });
  const view = createGLView({ width: 640, height: 360, getContext: () => gl, addEventListener() {} }, {});
  return { view, take: () => { const d = draws; draws = []; return d; } };
}
// Each triangle as its points, moved by its draw's shift, and the rest of its floats rounded to 1e-6 as a key,
// the alpha (float 6) first multiplied by the uKitFade it was drawn with: the shader's
// aAlpha * clamp((z - dot(wp.xy, xy)) / 5, 0, 1) * w.
function tris(draws) {
  const out = [];
  for (const { st, f, sx, sy, fade } of draws) for (let i = 0; i + 3 * st <= f.length; i += 3 * st) {
    const P = [], rest = [];
    for (let v = 0; v < 3; v++) {
      const o = i + v * st, x = Math.fround(f[o] + sx), y = Math.fround(f[o + 1] + sy);
      P.push(x, y, f[o + 2]);
      const band = fade[2] >= 1e8 ? 1 : Math.min(1, Math.max(0, (fade[2] - (x * fade[0] + y * fade[1])) / 5));
      for (let k = 3; k < st; k++) rest.push(Math.round((k === 6 ? Math.fround(f[o + k] * band * fade[3]) : f[o + k]) * 1e6) || 0);
    }
    out.push({ P, key: rest.join(','), cx: (P[0] + P[3] + P[6]) / 3 });
  }
  return out.sort((a, b) => a.cx - b.cx);
}
const TOL = 1e-4;
function sameTris(A, B) {
  if (A.length !== B.length) return `${A.length} triangles as copies, ${B.length} at a group alpha`;
  const used = new Uint8Array(A.length);
  let lo = 0;
  for (const b of B) {
    while (lo < A.length && A[lo].cx < b.cx - TOL) lo++;
    let hit = -1;
    for (let j = lo; j < A.length && A[j].cx <= b.cx + TOL; j++) {
      if (used[j] || A[j].key !== b.key) continue;
      let ok = true;
      for (let k = 0; k < 9 && ok; k++) ok = Math.abs(A[j].P[k] - b.P[k]) <= TOL;
      if (ok) { hit = j; break; }
    }
    if (hit < 0) return `a triangle at ${b.P.slice(0, 3).map((x) => x.toFixed(4)).join(',')} has no twin among the copies`;
    used[hit] = 1;
  }
  return null;
}
// The bay list with every group of alpha under 1 put into the stream as the old path's copy: its records at the
// group's alpha, in a fresh array, so the copy is a loose record list. The rest stands as it was, groups and all.
let faded = 0;
function copiesOf(bay) {
  const p = [], G = bay.groups || [], g2 = [];
  for (const k of Object.keys(bay)) if (!/^\d+$/.test(k) && k !== 'groups' && k !== 'out' && k !== 'outN') p[k] = bay[k];
  const copy = (g) => { faded++; for (const s of g.recs) p.push({ ...s, a: (s.a == null ? 1 : s.a) * g.ka }); };
  const keep = (g, inline) => { g2.push({ ...g, at: p.length, out: !inline }); if (inline) for (const s of g.recs) p.push(s); };
  let gi = 0;
  for (let i = 0; i <= bay.length; i++) {
    let took = false;
    while (gi < G.length && G[gi].at === i) {
      const g = G[gi++], n = g.recs.length, soft = g.ka != null && g.ka !== 1 && !g.xf;
      if (g.out) { if (soft) copy(g); else keep(g, false); continue; }
      if (n && i + n <= bay.length && bay[i] === g.recs[0] && bay[i + n - 1] === g.recs[n - 1]) {
        if (soft) copy(g); else keep(g, true);
        i += n - 1; took = true; break;
      }
    }
    if (took || i === bay.length) continue;
    p.push(bay[i]);
  }
  p.groups = g2;
  if (g2.some((g) => g.out)) p.out = true;
  return p;
}
// The prop casters both ways, over a box that holds everything, as triangles sorted to a string.
function casters(bay) {
  const s = bayCasterSplit(bay), buf = { data: new Float32Array(1024) };
  const box = { x0: -1e9, x1: 1e9, y0: -1e9, y1: 1e9 };
  const b = buildPropCasters(buf, box, { solids: s.loose ? [s.loose] : [], kept: s.kept || [] }, { ...PROP_SHADOW_TUNE, keep: 0 });
  const T = [];
  for (let j = 0; j < b.verts * 3; j += 9) T.push(Array.from(buf.data.subarray(j, j + 9), (v) => Math.round(v * 1e4)).join(','));
  return T.sort().join('|');
}

console.log = console.warn = console.info = (() => { const l = console.log; return (...a) => { if (String(a[0]).startsWith('signal-fade-check')) l(...a); }; })();
const scene = await openScene({ record: false });
const ws = scene.ws;
ws.RENDER_TUNE.glassLite = 1;
ws.installGLLite(liteView);
for (const kv of (opt('--tune', '') || '').split(',').filter(Boolean)) { const [k, v] = kv.split('='); ws.RENDER_TUNE[k] = Number(v); }
let hook = null;
// the real installer's sink: kept groups out of line (bayOut), which signalMeshEmit's group alpha needs
ws.installGLWorld((cells, cam, o) => { hook = { cam, o }; return { canvas: { width: 640, height: 360 }, faces: 0 }; }, { bayOut: true });

const clock = globalThis.performance;
let tNow = 1e6;
globalThis.performance = { ...clock, now: () => tNow };
const [X0, Y0] = PLACES.marrow;
const v0 = scene.view('marrow', 'foot', { hour: 13, heading: 0, external: true, hideOwnShip: true, deckOverhead: true, airport: 'default',
  tune: { ...FOOT_TUNE }, nearMax: FOOT_NEAR, freeCam: { x: 0.3, y: 0, z: FPS_EYE, yaw: 0, pitch: 0, roll: 0, fov: 1 } });
const frameView = (yaw) => ({ ...v0, mapCenter: { x: X0, y: Y0 }, heading: yaw, mapOffset: { x: 0, y: 0 }, freeCam: { ...v0.freeCam, yaw } });
for (let k = 0; k < 40 && !(liteStats().faceHits > 0); k++) { ws.paintWindshield('__perf', frameView(0)); await new Promise((r) => setTimeout(r, 20)); }

const A = fakeView(), B = fakeView();
let bad = 0, casterBad = 0, frames = 0;
const shown = [];
for (let i = 0; i < FRAMES; i++) {
  tNow = 1e6 + i * 16;
  ws.paintWindshield('__perf', frameView(i));
  const { cam, o } = hook, bay = o.bay;
  if (!bay) continue;
  frames++;
  const f0 = faded, flat = copiesOf(bay);
  A.view.uploadSolids([flat]);
  B.view.uploadSolids([bay]);
  for (const film of [false, true]) {
    A.view.drawSolids(cam, 360, { film }); B.view.drawSolids(cam, 360, { film });
    const why = sameTris(tris(A.take()), tris(B.take()));
    if (why) { bad++; if (shown.length < 6) shown.push(`frame ${i}${film ? ' film' : ''}: ${why}`); }
  }
  if (faded > f0 && casters(flat) !== casters(bay)) { casterBad++; if (shown.length < 6) shown.push(`frame ${i}: the prop casters differ`); }
}
globalThis.performance = clock;
scene.close();
for (const s of shown) console.log('signal-fade-check   ' + s);
console.log(`signal-fade-check: ${frames} frames turning on Marrow on foot, ${faded} groups drawn at an alpha under 1, ${bad} solid draws differ, ${casterBad} caster sets differ`);
if (bad || casterBad || !faded) { if (!faded) console.log('signal-fade-check: no group at an alpha under 1 was seen, so the run proved nothing'); process.exit(1); }
