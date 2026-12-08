// retain-copy-check: does the solids arena's GPU-side rebuild draw what a rebuild from the records draws?
//
//   node scripts/perf/retain-copy-check.mjs
//
// gl/solids.js `retain`: when the arena fills, the groups it keeps are moved on the GPU (copyBufferSubData into a
// scratch buffer and back) instead of packed again from their records (`__retainCopy`, on unless set false). This
// drives a solids layer under a fake WebGL2 that mirrors every buffer, copies included, through a few hundred
// frames of groups coming and going, enough to fill and rebuild the arena several times, once with the copy and once
// without, and compares every frame's drawn triangles. Exits 1 on any difference, or if no rebuild happened.
const { createGLView } = await import(new URL('../../client/game/js/panels/gl/context.js', import.meta.url).href);

function fakeView() {
  let vao = null, ab = null;
  const copyAt = {}, vaoBuf = new Map(), mirrors = new Map(), strideOf = new Map(), draws = [];
  let copies = 0;
  const fns = {
    createBuffer: () => ({ buf: 1 }), createVertexArray: () => ({ vao: 1 }), createTexture: () => ({ tex: 1 }),
    bindVertexArray: (v) => { vao = v; },
    bindBuffer: (t, b) => { if (t === 'ARRAY_BUFFER') { ab = b; if (vao) vaoBuf.set(vao, b); } else copyAt[t] = b; },
    vertexAttribPointer: (l, n, ty, norm, stride) => { if (ab) strideOf.set(ab, stride / 4); },
    bufferData: (t, size) => { const b = t === 'ARRAY_BUFFER' ? ab : copyAt[t]; if (b && typeof size === 'number') mirrors.set(b, new Float32Array(size / 4)); },
    bufferSubData: (t, off, data, src = 0, len) => { if (t !== 'ARRAY_BUFFER') return; const m = mirrors.get(ab); if (!m) return; const n = len ?? data.length - src; m.set(data.subarray(src, src + n), off / 4); },
    copyBufferSubData: (rt, wt, ro, wo, n) => { copies++; const r = mirrors.get(copyAt[rt]), w = mirrors.get(copyAt[wt]); if (r && w) w.set(r.slice(ro / 4, (ro + n) / 4), wo / 4); },
    drawArrays: (mode, first, n) => { const b = vao && vaoBuf.get(vao); const st = strideOf.get(b); if (b && st && mirrors.get(b)) draws.push({ st, f: mirrors.get(b).slice(first * st, (first + n) * st) }); },
    getProgramParameter: () => true, getShaderParameter: () => true, getExtension: () => null, isContextLost: () => false,
    getUniformLocation: () => ({}), getAttribLocation: () => 1, getParameter: () => 0, checkFramebufferStatus: () => 'COMPLETE',
    getContextAttributes: () => ({}),
  };
  const gl = new Proxy({}, { get: (o, k) => (k in fns ? fns[k] : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) });
  return { view: createGLView({ width: 640, height: 360, getContext: () => gl, addEventListener() {} }, {}), draws, copies: () => copies };
}
const tris = (draws) => {
  const out = [];
  for (const { st, f } of draws) for (let i = 0; i + 3 * st <= f.length; i += 3 * st) out.push(st + ':' + Array.from(f.slice(i, i + 3 * st)).map((x) => Math.round(x * 1e5)).join(','));
  return out.sort();
};
// A seeded generator, so both runs see the same groups.
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
function groupsFor(r, k) {
  const out = [], n = 4 + Math.floor(r() * 40);
  for (let i = 0; i < n; i++) {
    const x = (k % 37) - 18 + r(), y = Math.floor(k / 37) % 37 - 18 + r(), z = r();
    out.push({ p: [[x, y, z], [x + 0.1, y, z], [x + 0.1, y + 0.1, z + 0.05], [x, y + 0.1, z + 0.05]], rgb: [r() * 255 | 0, r() * 255 | 0, r() * 255 | 0], a: 1, n: [0, 0, 1], amb: true, tex: -5 });
  }
  return out;
}
const cam = { ox: 0, oy: 0, x: 0, y: 0, z: 1.6, h: 0, sinh: 0, cosh: 1, FL: 500, fx: 0, fy: 0, fz: 1.6, yaw: 0, pitch: 0, roll: 0, fov: 1, near: 0.01, far: 60, W: 640, H: 360 };
function run(copy) {
  globalThis.__retainCopy = copy;
  const G = fakeView(), r = rng(7), pool = new Map(), frames = [];
  for (let f = 0; f < 300; f++) {
    // a window of 60 group slots sliding through 1,400: groups stay a while, go, and new ones arrive
    const list = [], groups = [];
    for (let k = f * 4; k < f * 4 + 60; k++) {
      let recs = pool.get(k);
      if (!recs) { recs = groupsFor(r, k); pool.set(k, recs); }
      groups.push({ recs, at: list.length }); for (const q of recs) list.push(q);
    }
    list.groups = groups;
    list.wc = [0, 0];
    G.draws.length = 0;
    G.view.uploadSolids([null, list, null]);
    G.view.drawSolids(cam, 360, {});
    frames.push(tris(G.draws));
  }
  return { frames, copies: G.copies() };
}
const A = run(false), B = run(true);
delete globalThis.__retainCopy;
let bad = 0, empty = 0; const shown = [];
for (let i = 0; i < A.frames.length; i++) {
  const a = A.frames[i], b = B.frames[i];
  if (!a.length) empty++;
  if (a.length !== b.length || a.some((t, k) => t !== b[k])) { bad++; if (shown.length < 4) shown.push(`frame ${i}: ${a.length} triangles without the copy, ${b.length} with`); }
}
for (const s of shown) console.error('  ✗ ' + s);
if (!B.copies) { console.error('✗ retain-copy-check: the arena never rebuilt with a copy, so nothing was tested'); process.exit(1); }
if (empty === A.frames.length) { console.error('✗ retain-copy-check: nothing was drawn'); process.exit(1); }
if (bad) { console.error(`✗ retain-copy-check: ${bad} of ${A.frames.length} frames differ`); process.exit(1); }
console.log(`✓ retain-copy-check: ${A.frames.length} frames identical, ${B.copies} GPU copies over the arena's rebuilds`);
