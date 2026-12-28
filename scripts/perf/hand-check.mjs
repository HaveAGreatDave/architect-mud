// The hand-over is exact (glass-120.md phase 5 step 5, the build on its own thread).
//
// A layer made on a packing GL (gl/stream-tape.js makePackGL) uploads as the build's half: its streams record, and
// `hand()` gives the recorded writes with what its draw reads. A layer handed that (`take(h)`) is the render
// thread's half. This walks Marrow on foot through the real GL pass on a fake WebGL2 (movecost --gl --lite) with
// every layer recording its own calls (`globalThis.__handCapture`), then plays each layer instance's calls again:
//   - into a layer that uploads and draws straight;
//   - into a packing layer, through a structured clone (what a postMessage is), into a drawing layer that takes
//     each hand and draws.
// Each of the two is on a fake WebGL2 that hashes every call it takes (the call, its numbers, the bits of any typed
// array, and objects by the order they were first seen). After every upload and every draw the two hashes must
// match: the drawing layer sends the GPU what the straight one does, and draws what it draws. The packing layer
// must call nothing that sends. And the solids through a tape on one thread (`__solidsTape`) must match straight.
// A walk's whole frame can't be compared twice this way: its time budgets decide some of what's sent. One walk's
// calls, played twice, can. Exit 1 on a failure.
import { fileURLToPath } from 'node:url';
import { serialize, deserialize } from 'node:v8';

const FRAMES = 90;
const DEBUG = process.argv.includes('--debug');
globalThis.__handCapture = { on: true, list: [] };
const argv0 = process.argv;
process.argv = [argv0[0], fileURLToPath(new URL('./movecost.mjs', import.meta.url)), 'marrow', 'foot', '--gl', '--lite', '--frames', String(FRAMES), '--turn', '2', '--speed', '0.08'];
const log = console.log;
console.log = () => {};
try {
  await import('./movecost.mjs');
  // then a short walk in the next window over, so the kept mass is recentred and written range by range
  process.argv = [argv0[0], fileURLToPath(new URL('./movecost.mjs', import.meta.url)), '917,910', 'foot', '--gl', '--lite', '--frames', '60'];
  await import('./movecost.mjs?recentre');
} finally { console.log = log; process.argv = argv0; }
const C = globalThis.__handCapture;
C.on = false;
// one clock for the replay: a draw's time uniforms are the same in both layers' calls
const NOW = performance.now(), DNOW = Date.now();
performance.now = () => NOW; Date.now = () => DNOW;
const { makePackGL } = await import('../../client/game/js/panels/gl/stream-tape.js');
const { RETAIN_TUNE } = await import('../../client/game/js/panels/gl/retain.js');
const MAKE = {
  solids: (await import('../../client/game/js/panels/gl/solids.js')).createSolidsLayer,
  sprites: (await import('../../client/game/js/panels/gl/sprites.js')).createSpriteLayer,
  strokes: (await import('../../client/game/js/panels/gl/strokes.js')).createStrokeLayer,
  ground: (await import('../../client/game/js/panels/gl/ground.js')).createGroundLayer,
  curtain: (await import('../../client/game/js/panels/gl/curtain.js')).createCurtainLayer,
  decals: (await import('../../client/game/js/panels/gl/decals.js')).createDecalLayer,
  billboards: (await import('../../client/game/js/panels/gl/billboards.js')).createBillboardLayer,
  cloth: (await import('../../client/game/js/panels/gl/cloth.js')).createClothLayer,
  trees: (await import('../../client/game/js/panels/gl/park-trees.js')).createParkTreeLayer,
  fauna: (await import('../../client/game/js/panels/gl/fauna.js')).createFaunaLayer,
};

// A WebGL2 stand-in that hashes every call. While `split` is set (an upload) texture work hashes apart from the
// rest: the drawing half plays a hand's texture work before its buffer writes, and the straight layer may interleave
// them; both orders send the same. Inside each, and in a draw, the order is the order. Objects a create call made
// are numbered by kind, so the two orders number them alike.
const TEXC = new Set(['createTexture', 'deleteTexture', 'bindTexture', 'activeTexture', 'pixelStorei', 'texImage2D', 'texSubImage2D',
  'texImage3D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'texParameteri', 'texParameterf', 'generateMipmap']);
// A real card's sizes, not 16: at 16 the fauna's pose bakes are all too big and every bird is skipped, so the check
// would pass a broken fauna hand without drawing one
const LIM = { MAX_TEXTURE_SIZE: 16384, MAX_ARRAY_TEXTURE_LAYERS: 2048, MAX_3D_TEXTURE_SIZE: 2048, MAX_RENDERBUFFER_SIZE: 16384, MAX_SAMPLES: 4 };
function hashGL() {
  let hB = 0x811c9dc5 >>> 0, hT = 0x811c9dc5 >>> 0, inT = false, calls = 0, sends = 0;
  const log = [];
  const ids = new WeakMap(), nk = {};
  let nid = 0;
  const mix = (x) => { if (inT) hT = Math.imul(hT ^ (x >>> 0), 16777619) >>> 0; else hB = Math.imul(hB ^ (x >>> 0), 16777619) >>> 0; };
  const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
  const val = (v) => {
    if (v == null) { mix(0); return; }
    if (typeof v === 'number') { f64[0] = v; mix(u32[0]); mix(u32[1]); return; }
    if (typeof v === 'boolean') { mix(v ? 3 : 2); return; }
    if (typeof v === 'string') { for (let i = 0; i < v.length; i++) mix(v.charCodeAt(i)); return; }
    if (ArrayBuffer.isView(v)) { // a word at a time, then the odd bytes: one byte different is a different hash either way
      const n = v.byteLength, w = n >> 2, W = v.byteOffset % 4 ? new Uint32Array(v.buffer.slice(v.byteOffset, v.byteOffset + w * 4)) : new Uint32Array(v.buffer, v.byteOffset, w);
      mix(n);
      let h = inT ? hT : hB;
      for (let i = 0; i < w; i++) h = Math.imul(h ^ W[i], 16777619) >>> 0;
      if (inT) hT = h; else hB = h;
      const u = new Uint8Array(v.buffer, v.byteOffset, n);
      for (let i = w * 4; i < n; i++) mix(u[i]);
      return;
    }
    if (Array.isArray(v)) { mix(v.length); for (const x of v) val(x); return; }
    if (typeof v === 'object') { let i = ids.get(v); if (i == null) ids.set(v, i = ++nid); if (typeof i === 'string') val(i); else mix(1e6 + i); }
  };
  const SEND = new Set(['bufferData', 'bufferSubData', 'copyBufferSubData', 'texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'texStorage2D', 'texStorage3D']);
  const make = (k) => { const o = {}; nk[k] = (nk[k] || 0) + 1; ids.set(o, 'k' + k + nk[k]); return o; };
  const ret = {
    getProgramParameter: () => true, getShaderParameter: () => true, getExtension: () => null, isContextLost: () => false,
    getShaderInfoLog: () => '', getProgramInfoLog: () => '', checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
    getParameter: (k) => (LIM[k] ?? 16), getSupportedExtensions: () => [], getError: () => 0, getUniformBlockIndex: () => 0,
    getAttribLocation: (p, name) => { let x = 0; for (let i = 0; i < name.length; i++) x = (x * 31 + name.charCodeAt(i)) >>> 0; return x % 13; },
  };
  const gl = new Proxy({}, { get: (o, k) => {
    if (typeof k !== 'string') return undefined;
    if (/^[A-Z_0-9]+$/.test(k)) return k;
    return (...args) => {
      calls++; if (SEND.has(k)) sends++;
      inT = G.split && TEXC.has(k);
      if (DEBUG) log.push(k + '(' + args.map((a) => a == null ? a : typeof a === 'object' ? (ArrayBuffer.isView(a) ? a.constructor.name + '[' + a.length + ']' : '#' + (ids.get(a) || '?')) : String(a).slice(0, 24)).join(',') + ')');
      val(k);
      // what's sent, not the array it's sent from: a range of a staging array and an exact copy of it are one write
      if (k === 'bufferSubData' && ArrayBuffer.isView(args[2])) {
        const [t, off, d, src = 0, len] = args, n = len ?? d.length - src;
        val(t); val(off); val(d.subarray(src, src + n));
      } else for (const a of args) val(a);
      if (k in ret) return ret[k](...args);
      if (k.startsWith('create') || k === 'getUniformLocation') return make(k);
      return undefined;
    };
  } });
  const G = { gl, log, split: false, get hash() { return hB + ':' + hT; }, get calls() { return calls; }, get sends() { return sends; } };
  return G;
}

// A hand through a structured clone, as a postMessage sends it; a layer's recorded images (`tx.imgs`, a canvas
// here, an ImageBitmap in the transfer list in a worker) go beside it, as they would.
let texOps = 0, texImgs = 0;
function viaClone(h) {
  const pulled = [];
  const pull = (o, k) => { if (o && o.tx && o.tx.imgs) { texOps += o.tx.ops.length; texImgs += o.tx.imgs.length; pulled.push([k, o.tx.imgs]); o.tx.imgs = null; } };
  pull(h, null);
  for (const k of Object.keys(h)) if (h[k] && typeof h[k] === 'object' && !ArrayBuffer.isView(h[k])) pull(h[k], k);
  const c = deserialize(serialize(h));
  for (const [k, imgs] of pulled) (k == null ? c : c[k]).tx.imgs = imgs;
  return c;
}

let fails = 0;
const check = (ok, what) => { if (!ok) { fails++; console.error('  ✗ ' + what); } };
const byInst = new Map();
for (const [kind, id, fn, args] of C.list) { if (!byInst.has(id)) byInst.set(id, { kind, calls: [] }); byInst.get(id).calls.push([fn, args]); }
const kinds = {};
for (const [id, { kind, calls }] of byInst) {
  if (!MAKE[kind]) continue;
  const S = hashGL(), D = hashGL(), straight = MAKE[kind](S.gl), drawer = MAKE[kind](D.gl), packer = MAKE[kind](makePackGL(LIM));
  const K = (kinds[kind] ||= { layers: 0, uploads: 0, full: 0, draws: 0, sends: 0, handMB: [], first: null });
  K.layers++;
  for (let i = 0; i < calls.length; i++) {
    const [fn, args] = calls[i];
    if (fn === 'upload') {
      S.split = D.split = true;
      const r0 = straight.upload(...args), r1 = packer.upload(...args);
      drawer.take(viaClone(packer.hand()));
      S.split = D.split = false;
      K.uploads++;
      if (args[0] && args[0].length) K.full++;
      if (r0 !== r1 && !(Number.isNaN(r0) && Number.isNaN(r1)) && K.first == null) K.first = `layer ${id} upload ${i}: returned ${r0} straight, ${r1} packing`;
    } else {
      straight[fn](...args); drawer[fn](...args);
      K.draws++;
    }
    if (S.hash !== D.hash && K.first == null) {
      K.first = `layer ${id} ${fn} ${i}: the drawing layer's GL calls differ from the straight layer's`;
      if (DEBUG) { const j = S.log.findIndex((x, q) => x !== D.log[q]); console.error(K.first, '\n  straight:', S.log.slice(Math.max(0, j - 3), j + 6).join(' '), '\n  drawer:  ', D.log.slice(Math.max(0, j - 3), j + 6).join(' ')); }
    }
  }
  K.sends += S.sends;
}
for (const [kind, K] of Object.entries(kinds)) {
  check(K.first == null, `${kind}: ${K.first}`);
  check(K.uploads > 0 && K.draws > 0, `${kind}: the walk uploaded (${K.uploads}) and drew (${K.draws})`);
}
for (const kind of Object.keys(MAKE)) check(kinds[kind], `${kind}: the walk made a layer`);
check(texOps > 0 && texImgs > 0, `the textured layers handed texture work over (${texOps} calls, ${texImgs} images)`);

// The mass, through whole views: the walk's mass calls (uploadGroups, uploadKept, setVertPack) played into a straight
// view and into a packing view whose hands a drawing view takes. After every call the drawing view has sent what the
// straight one sent, and holds the same ranges, count, bounds and build number.
const { createGLView } = await import('../../client/game/js/panels/gl/context.js');
const canvasOn = (g) => ({ width: 640, height: 360, style: {}, getContext: () => g, addEventListener() {}, removeEventListener() {} });
let massCalls = 0, massLayouts = 0, massSubs = 0, massFirst = null;
for (const [id, { kind, calls }] of byInst) {
  if (kind !== 'view') continue;
  const S = hashGL(), D = hashGL();
  const vS = createGLView(canvasOn(S.gl)), vD = createGLView(canvasOn(D.gl)), vP = createGLView(canvasOn(makePackGL(LIM)));
  check(S.hash === D.hash, 'two views made alike call GL alike');
  for (let i = 0; i < calls.length; i++) {
    const [fn, args] = calls[i];
    vS[fn](...args); vP[fn](...args);
    if (fn === 'setVertPack') vD.setVertPack(...args);
    const h = viaClone(vP.hand());
    massLayouts += h.mass.ops.filter((o) => o[0] === 'L').length; massSubs += h.mass.ops.filter((o) => o[0] === 'S').length;
    vD.take(h);
    massCalls++;
    const a = vS.hand().mass, b = vD.hand().mass;
    const same = JSON.stringify([a.ranges, a.count, a.bounds, a.meshBuild]) === JSON.stringify([b.ranges, b.count, b.bounds, b.meshBuild]);
    if (massFirst == null && (S.hash !== D.hash || !same)) {
      massFirst = `view ${id} ${fn} ${i}: ${S.hash !== D.hash ? 'the GL calls differ' : 'the ranges, count, bounds or build differ'}`;
      if (DEBUG) { const j = S.log.findIndex((x, q) => x !== D.log[q]); console.error(massFirst, '\n  straight:', S.log.slice(Math.max(0, j - 3), j + 6).join(' '), '\n  drawer:  ', D.log.slice(Math.max(0, j - 3), j + 6).join(' ')); }
    }
  }
}
check(massCalls > 0 && massLayouts > 0, `the walk uploaded the mass (${massCalls} calls, ${massLayouts} layouts)`);
check(massFirst == null, `mass: ${massFirst}`);

// The solids through a tape on one thread, against straight
{
  const sol = [...byInst.values()].filter((x) => x.kind === 'solids');
  const play = (tape) => {
    globalThis.__solidsTape = tape;
    const G = hashGL(), per = [];
    for (const { calls } of sol) { const L = MAKE.solids(G.gl); for (const [fn, args] of calls) if (fn === 'upload') { L.upload(...args); per.push(G.hash); } }
    globalThis.__solidsTape = false;
    return per;
  };
  const A = play(false), B = play(true);
  const at = A.findIndex((x, i) => x !== B[i]);
  check(A.length > 0 && at < 0, `the solids through a tape differ from straight at upload ${at}`);
}

// The solids' kept groups in pages (gl/stream.js makePagedStream, RENDER_TUNE.glArenaPage) draw what one buffer draws.
// A WebGL2 stand-in that keeps every buffer's contents and, at each draw, takes the floats the draw reads from the
// bound VAO's buffer: the floats drawn, in order, must be the same with one buffer and with pages small enough that
// nearly every group crosses a page's edge. Page edges cut one draw into several, so the floats are compared as one
// sequence a layer draw, not draw by draw.
// `order` the floats' hash in order, `sum` the triangles' in any: a play asks for what it's compared by.
// ⚠ A CORNER'S PLACE IS SUMMED, NEVER ROUNDED AND HASHED. Two arenas with different anchors hold the same corner a ten-millionth
// of a tile apart, and rounded to a thousandth the few that sit on an edge went two ways: three triangles in 54,000 failed a
// walk that drew the same (2026-12-27). So everything else a triangle carries is hashed exactly, and its place goes into a
// sum weighted by that hash and by the corner, which two plays have to agree on within PLACE_TOL.
const PLACE_TOL = 0.002;   // tiles, summed over a whole draw: rounding is 0.0003, and one corner 4 cm out is over it
function memGL(order = true, sum = true) {
  const bufs = new Map(), vaoBuf = new Map(), bound = {};
  let vao = null, h = 0x811c9dc5 >>> 0, verts = 0, copies = 0, pagesMade = 0, tri = 0, place = 0, shift = [0, 0];
  const make = () => ({});
  const ret = {
    getProgramParameter: () => true, getShaderParameter: () => true, getExtension: () => null, isContextLost: () => false,
    getShaderInfoLog: () => '', getProgramInfoLog: () => '', checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
    getParameter: (k) => (LIM[k] ?? 16), getSupportedExtensions: () => [], getError: () => 0, getUniformBlockIndex: () => 0,
    getAttribLocation: (p, name) => { let x = 0; for (let i = 0; i < name.length; i++) x = (x * 31 + name.charCodeAt(i)) >>> 0; return x % 13; },
    createBuffer: () => { const b = {}; bufs.set(b, new Float32Array(0)); return b; },
    createVertexArray: () => { pagesMade++; return {}; },
    bindBuffer: (t, b) => { bound[t] = b; },
    bindVertexArray: (v) => { vao = v; },
    bufferData: (t, d) => { const b = bound[t]; if (!b) return; bufs.set(b, typeof d === 'number' ? new Float32Array(d / 4) : new Float32Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength))); },
    bufferSubData: (t, off, d, src = 0, len) => { const b = bound[t]; if (!b) return; const n = len ?? d.length - src; bufs.get(b).set(d.subarray(src, src + n), off / 4); },
    copyBufferSubData: (rt, wt, ro, wo, size) => { copies++; const r = bufs.get(bound[rt]), w = bufs.get(bound[wt]); w.set(r.subarray(ro / 4, (ro + size) / 4), wo / 4); },
    getUniformLocation: (p, name) => ({ name }),
    uniform2f: (l, x, y) => { if (l && l.name === 'uRetShift') shift = [x, y]; },
    vertexAttribPointer: (l, n, type, norm, stride) => { if (vao && !vaoBuf.has(vao)) vaoBuf.set(vao, { b: bound.ARRAY_BUFFER, st: stride / 4 }); },
    drawArrays: (mode, first, count) => {
      const e = vao && vaoBuf.get(vao); if (!e) return;
      const f = bufs.get(e.b);
      // the floats' own bits (-0 as 0), with no write through a Float32Array for each
      const W = new Uint32Array(f.buffer, f.byteOffset, f.length);
      if (order) for (let i = first * e.st, end = (first + count) * e.st; i < end; i++) { const b = W[i]; h = Math.imul(h ^ (b === 0x80000000 ? 0 : b), 16777619) >>> 0; }
      verts += count;
      // and the same triangles whatever order they come in: each hashed alone, the hashes summed. The arena's points are
      // less its anchor, and two arenas that rebuilt at different times have different ones, so a corner is taken where
      // the shader puts it, with uRetShift added back
      if (sum) for (let i = first * e.st, end = (first + count) * e.st, st = e.st, T = 3 * st; i + T <= end; i += T) {
        let q = 0x811c9dc5;
        for (let v = i; v < i + T; v += st) for (let j = v + 2; j < v + st; j++) { const b = W[j]; q = Math.imul(q ^ (b === 0x80000000 ? 0 : b), 16777619); }
        tri = (tri + (q >>> 0)) >>> 0;
        for (let v = i, c = q; v < i + T; v += st) {
          c = Math.imul(c ^ (c >>> 15), 0x2c1b3c6d); place += (1 + (c >>> 0) / 4294967296) * (f[v] + shift[0]);
          c = Math.imul(c ^ (c >>> 13), 0x297a2d39); place += (1 + (c >>> 0) / 4294967296) * (f[v + 1] + shift[1]);
        }
      }
    },
  };
  const gl = new Proxy({}, { get: (o, k) => {
    if (typeof k !== 'string') return undefined;
    if (/^[A-Z_0-9]+$/.test(k)) return k;
    if (k in ret) return ret[k];
    return (...args) => (k.startsWith('create') || k === 'getUniformLocation' ? make() : undefined);
  } });
  return { gl, get hash() { return h + ':' + verts; }, get tris() { const t = { is: tri + ':' + verts, place }; place = 0; return t; }, get copies() { return copies; }, get vaos() { return pagesMade; } };
}
let pageDraws = 0, pageCopies = 0, pageVaos = 0;
{
  const sol = [...byInst.values()].filter((x) => x.kind === 'solids');
  const play = (mb, reuse = 0, order = true, sum = true) => {
    RETAIN_TUNE.reuse = reuse;
    const M = memGL(order, sum), per = [], tri = [];
    for (const { calls } of sol) {
      const L = MAKE.solids(M.gl);
      L.setPage(mb);
      for (const [fn, args] of calls) { if (fn === 'upload') L.upload(...args); else if (fn === 'draw') { L.draw(...args); per.push(M.hash); tri.push(M.tris); } }
    }
    RETAIN_TUNE.reuse = 1;
    return { per, tri, copies: M.copies, vaos: M.vaos };
  };
  // 0.02 MB: a page of 349 vertices, so nearly every kept group crosses an edge
  const A = play(0), B = play(0.02, 0, true, false);
  const at = A.per.findIndex((x, i) => x !== B.per[i]);
  pageDraws = A.per.length; pageCopies = B.copies; pageVaos = B.vaos - A.vaos;
  check(A.per.length > 0 && A.per.length === B.per.length && at < 0, `the solids' kept groups in pages draw other floats than in one buffer, at draw ${at} of ${A.per.length}`);
  // with the gaps used again (RENDER_TUNE.retainReuse) the groups lie in another order, so the same triangles, not the same order
  const R = play(0.02, 1, false, true), rt = A.tri.findIndex((x, i) => x.is !== R.tri[i]?.is || !(Math.abs(x.place - R.tri[i].place) < PLACE_TOL));
  check(R.tri.length === A.tri.length && rt < 0, `the solids' kept groups in reused gaps draw other triangles than in one buffer, at draw ${rt} of ${A.tri.length}`);
  check(!R.copies, `the paged arena moved what it keeps with its gaps reused: ${R.copies} copies`);
}

if (fails) { console.error(`✗ hand-check: ${fails} failure(s)`); process.exit(1); }
console.log(`✓ hand-check: the solids' arena paged draws what one buffer draws (${pageDraws} draws, ${pageVaos} pages, ${pageCopies} GPU copies); ${FRAMES} frames of Marrow on foot; the mass (${massCalls} uploads: ${massLayouts} layouts, ${massSubs} range writes), texture work (${texOps} calls, ${texImgs} images), ` + Object.entries(kinds).map(([k, K]) => `${k} (${K.layers} layer${K.layers > 1 ? 's' : ''}, ${K.uploads} uploads, ${K.full} with records, ${K.draws} draws)`).join(', ') + ': the drawing layer fed by a packing one through a clone calls GL as the straight layer does, after every call');
