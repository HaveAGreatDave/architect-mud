// retain-reuse-check: the solids' paged arena takes new groups into the gaps the old ones left, and never moves what it keeps.
//
//   node scripts/perf/retain-reuse-check.mjs
//
// gl/solids.js `room1` (RENDER_TUNE.retainReuse). A full paged arena used to be packed tight, every kept group copied into
// pages made for it in one frame: 75 to 99 MB on Marrow, and up to a second with no frame on screen (glass-120.md,
// 2026-12-15). This drives a solids layer under a fake WebGL2 that keeps every buffer's bytes, through 400 builds of
// groups coming and going, on one buffer and on pages, and compares each build's drawn triangles. It fails on any
// difference, on a single copy with the rule on, on an arena that keeps growing, or if the old rule never copied, since
// then there was nothing here to fix. A packing layer handing over to a drawing one (the game's two workers) is driven
// the same way. The clock is pinned, so what's let go doesn't depend on the machine.
const G = new URL('../../client/game/js/panels/gl/', import.meta.url).href;
const { RETAIN_TUNE } = await import(G + 'retain.js');
const { createSolidsLayer } = await import(G + 'solids.js');
const { makePackGL } = await import(G + 'stream-tape.js');
let clock = 1000;
const real = globalThis.performance;
globalThis.performance = { now: () => clock, mark: () => {}, measure: () => {}, timeOrigin: real.timeOrigin };

function fakeGL() {
  let vao = null;
  const at = {}, vaoBuf = new Map(), bytes = new Map(), strideOf = new Map(), draws = [], N = { copies: 0, copied: 0, made: 0, live: 0 };
  const fns = {
    createBuffer: () => ({}), createVertexArray: () => ({}), createTexture: () => ({}),
    deleteBuffer: (b) => { if (bytes.delete(b)) N.live--; },
    bindVertexArray: (v) => { vao = v; },
    bindBuffer: (t, b) => { at[t] = b; if (t === 'ARRAY_BUFFER' && vao) vaoBuf.set(vao, b); },
    vertexAttribPointer: (l, n, ty, norm, stride) => { if (at.ARRAY_BUFFER) strideOf.set(at.ARRAY_BUFFER, stride / 4); },
    bufferData: (t, size) => { const b = at[t]; if (!b) return; const n = typeof size === 'number' ? size / 4 : size.length; if (!bytes.has(b)) N.live++; N.made++; const m = new Float32Array(n); if (typeof size !== 'number') m.set(size); bytes.set(b, m); },
    bufferSubData: (t, off, data, src = 0, len) => { const m = bytes.get(at[t]); if (!m) return; const n = len ?? data.length - src; m.set(data.subarray(src, src + n), off / 4); },
    copyBufferSubData: (rt, wt, ro, wo, n) => { N.copies++; N.copied += n; const r = bytes.get(at[rt]), w = bytes.get(at[wt]); if (r && w) w.set(r.slice(ro / 4, (ro + n) / 4), wo / 4); },
    drawArrays: (mode, first, n) => { const b = vaoBuf.get(vao), st = strideOf.get(b); if (b && st && bytes.get(b)) draws.push({ st, f: bytes.get(b).slice(first * st, (first + n) * st) }); },
    getProgramParameter: () => true, getShaderParameter: () => true, getExtension: () => null, isContextLost: () => false,
    getUniformLocation: () => ({}), getAttribLocation: () => 1, getParameter: () => 16, checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE', getContextAttributes: () => ({}),
  };
  const gl = new Proxy({}, { get: (o, k) => (k in fns ? fns[k] : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) });
  return { gl, draws, N };
}
// each triangle's floats, to a ten-thousandth, as one 53-bit number from two hashes: as text they were most of this gate
const tris = (draws) => {
  let n = 0, w = 0;
  for (const { st, f } of draws) n += Math.floor(f.length / (3 * st));
  const out = new Float64Array(n);
  for (const { st, f } of draws) for (let i = 0; i + 3 * st <= f.length; i += 3 * st) {
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (let j = i; j < i + 3 * st; j++) {
      const x = f[j], v = x === x ? Math.round(x * 1e4) | 0 : 0x7fffffff;
      a = Math.imul(a ^ v, 16777619); a ^= a >>> 15; b = Math.imul(b ^ v, 0x5bd1e995); b ^= b >>> 13;
    }
    out[w++] = (a >>> 0) * 2097152 + (b >>> 11);
  }
  return out.sort();
};
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const group = (r, k) => Array.from({ length: 4 + Math.floor(r() * r() * 160) }, (_, i) => {
  const x = (k % 37) - 18 + r(), y = Math.floor(k / 37) % 37 - 18 + r(), z = r();
  return { p: [[x, y, z], [x + 0.1, y, z], [x + 0.1, y + 0.1, z + 0.05], [x, y + 0.1, z + 0.05]], rgb: [r() * 255 | 0, i & 255, k & 255], a: 1 };
});

const BUILDS = 400, STEP = 200, HELD = 60, PAGE_MB = 0.0625;
function run({ page, reuse, pack }) {
  clock = 1000; RETAIN_TUNE.reuse = reuse;
  const F = fakeGL(), D = createSolidsLayer(F.gl), B = pack ? createSolidsLayer(makePackGL()) : D;
  for (const L of new Set([D, B])) L.setPage(page);
  const r = rng(7), pool = new Map(), frames = [], live = [];
  let peak = 0, held = 0;
  for (let b = 0; b < BUILDS; b++) {
    clock += STEP;
    const gs = [];
    // half stay for a while as the window slides, a few come back after they were let go, and one is written again in place
    for (let k = b * 3; k < b * 3 + HELD; k++) { let g = pool.get(k); if (!g) pool.set(k, g = group(r, k)); gs.push(g); }
    if (b % 7 === 3 && b > 60) gs.push(pool.get(b * 3 - 90));
    if (b % 11 === 5) { const g = gs[5]; g[0] = { ...g[0], p: g[0].p.map((v) => [v[0], v[1], v[2] + 0.01]) }; }
    B.upload([], null, null, null, null, gs);
    if (pack) D.take(structuredClone(B.hand()));
    F.draws.length = 0;
    D.draw({ ox: 0, oy: 0, x: 0, y: 0, z: 1, fx: 0, fy: 1, fz: 0, sinh: 0, cosh: 1, FL: 500 }, 360, {});
    frames.push(tris(F.draws));
    if (b > BUILDS / 2) peak = Math.max(peak, F.N.live); else held = Math.max(held, F.N.live);
  }
  return { frames, ...F.N, peak, held };
}
const bad = [];
let base = null, old = null, now = null;
try {
  base = run({ page: 0, reuse: 0 });
  old = run({ page: PAGE_MB, reuse: 0 });
  now = run({ page: PAGE_MB, reuse: 1 });
  const handed = run({ page: PAGE_MB, reuse: 1, pack: true });
  if (base.frames.every((f) => !f.length)) bad.push('nothing was drawn');
  for (const [name, R] of [['pages, packed tight', old], ['pages, gaps reused', now], ['handed over, gaps reused', handed]]) {
    const n = R.frames.filter((f, i) => f.length !== base.frames[i].length || f.some((t, k) => t !== base.frames[i][k])).length;
    if (n) bad.push(`${name}: ${n} of ${BUILDS} builds draw other triangles than one buffer does`);
  }
  if (now.copies || handed.copies) bad.push(`the arena moved what it keeps: ${now.copies + handed.copies} copies`);
  if (!old.copies) bad.push('the old rule never packed the arena, so this check cannot see the fault');
  if (now.peak > now.held * 1.25 + 1) bad.push(`the arena keeps growing: ${now.held} buffers by half way, ${now.peak} after`);
  if (now.peak > old.peak * 2) bad.push(`the arena holds ${now.peak} buffers where packing tight held ${old.peak}`);
} finally { RETAIN_TUNE.reuse = 1; globalThis.performance = real; }
if (bad.length) { for (const b of bad) console.error('  ✗ ' + b); process.exit(1); }
console.log(`✓ retain-reuse-check: ${BUILDS} builds drawn alike, no copies (${old.copies} packing tight, ${(old.copied / 1048576).toFixed(1)} MB), ${now.peak} buffers held against ${old.peak}`);
