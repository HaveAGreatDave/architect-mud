// sprite-inst: do this frame's lights, strokes and decals draw the same instanced or indexed as six vertices each?
//
//   node scripts/perf/sprite-inst.mjs
//
// docs/proposals/glass-120.md phase 2. gl/sprites.js draws the frame's own lights as instances (SPRITE_TUNE.inst):
// one 16-float record a light and a static buffer of six corners, where it wrote six vertices of 18 floats. This
// drives the real sprite layer through a fake WebGL2 that names every attribute, mirrors every buffer, honours each
// attribute's divisor and expands an instanced draw into its vertices, then compares what reaches the shader, vertex
// by vertex and attribute by attribute, in draw order and with the blend each draw was under, for random lights
// (over and additive, sized and plain, blinking and not, hard and soft) with the switch off and on. Exits 1 on any
// difference. The fakes in armkeep-check, retain-check and lite-retain don't expand instances, so they set the
// switch to 0; this is what holds the two paths equal. gl/strokes.js STROKE_TUNE.inst is checked the same way, with
// glowing, solid, additive, feathered, world-width and pulled strokes, and the depth prepass (`list.deep`); and
// gl/decals.js DECAL_TUNE.idx, four vertices a quad drawn through an index buffer, with tinted, solid, culled, lit,
// emitting and pulled quads over several textures, each draw's texture recorded too.
const { createSpriteLayer, SPRITE_TUNE } = await import(new URL('../../client/game/js/panels/gl/sprites.js', import.meta.url).href);
const { createStrokeLayer, STROKE_TUNE } = await import(new URL('../../client/game/js/panels/gl/strokes.js', import.meta.url).href);
const { createDecalLayer, DECAL_TUNE } = await import(new URL('../../client/game/js/panels/gl/decals.js', import.meta.url).href);

function fakeGL() {
  let vao = null, ab = null, blend = '', cmask = 'c1', dmask = 'd1', tex = null, texN = 0;
  const elemOf = new Map(), elems = new Map(), texId = new Map();
  const mirrors = new Map(), names = new Map(), vaos = new Map(), out = [];
  let nextLoc = 0;
  const attrsOf = (v) => { let m = vaos.get(v); if (!m) vaos.set(v, m = new Map()); return m; };
  const vertexOf = (m, v, i) => {
    const o = {};
    for (const [l, a] of [...m].sort((x, y) => x[0] - y[0])) {
      if (!a.on || !a.buf) continue;
      const src = mirrors.get(a.buf), at = (a.div ? i : v) * a.st + a.off;
      if (!src) { o[names.get(l)] = null; continue; }
      const T = a.ty === 'UNSIGNED_BYTE' ? new Uint8Array(src.buffer, at * 4, a.n) : a.ty === 'UNSIGNED_SHORT' ? new Uint16Array(src.buffer, at * 4, a.n) : src.subarray(at, at + a.n);
      o[names.get(l)] = Array.from(T);
    }
    return o;
  };
  const fns = {
    createBuffer: () => ({ buf: 1 }), createVertexArray: () => ({ vao: 1 }), createTexture: () => ({ tex: 1 }),
    createProgram: () => ({ prog: 1 }), createShader: () => ({ sh: 1 }),
    bindVertexArray: (v) => { vao = v; },
    bindBuffer: (t, b) => { if (t === 'ARRAY_BUFFER') ab = b; else if (t === 'ELEMENT_ARRAY_BUFFER' && vao) elemOf.set(vao, b); },
    createTexture: () => { const t = { tex: 1 }; texId.set(t, ++texN); return t; },
    bindTexture: (t, x) => { tex = x ? texId.get(x) : null; },
    getAttribLocation: (p, name) => { const l = nextLoc++; names.set(l, name); return l; },
    enableVertexAttribArray: (l) => { if (vao) { const a = attrsOf(vao).get(l) || {}; a.on = true; attrsOf(vao).set(l, a); } },
    vertexAttribPointer: (l, n, ty, norm, stride, off) => { if (vao) { const a = attrsOf(vao).get(l) || {}; Object.assign(a, { buf: ab, n, ty, st: stride / 4, off: (off || 0) / 4 }); attrsOf(vao).set(l, a); } },
    vertexAttribDivisor: (l, d) => { if (vao) { const a = attrsOf(vao).get(l) || {}; a.div = d; attrsOf(vao).set(l, a); } },
    bufferData: (t, x) => {
      if (t === 'ELEMENT_ARRAY_BUFFER') { const b = vao && elemOf.get(vao); if (b) elems.set(b, Uint32Array.from(x)); return; }
      if (t !== 'ARRAY_BUFFER' || !ab) return;
      // a copy of the bytes, so a buffer written through Uint32 and Uint16 views (the decals' tint and cell) keeps them
      mirrors.set(ab, typeof x === 'number' ? new Float32Array(x / 4) : new Float32Array(x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength)));
    },
    bufferSubData: (t, off, data, src = 0, len) => { if (t !== 'ARRAY_BUFFER') return; const m = mirrors.get(ab); if (!m) return; const n = len ?? data.length - src; new Uint8Array(m.buffer).set(new Uint8Array(data.buffer, data.byteOffset + src * 4, n * 4), off); },
    blendFunc: (a, b) => { blend = a + '/' + b; },
    colorMask: (r) => { cmask = r ? 'c1' : 'c0'; }, depthMask: (d) => { dmask = d ? 'd1' : 'd0'; },
    drawArrays: (mode, first, n) => { const m = attrsOf(vao); for (let v = first; v < first + n; v++) out.push([blend + cmask + dmask + 't' + tex, vertexOf(m, v, 0)]); },
    drawElements: (mode, n, type, off) => { const m = attrsOf(vao), I = elems.get(elemOf.get(vao)); for (let k = off / 4; k < off / 4 + n; k++) out.push([blend + cmask + dmask + 't' + tex, vertexOf(m, I[k], 0)]); },
    drawArraysInstanced: (mode, first, n, k) => { const m = attrsOf(vao); for (let i = 0; i < k; i++) for (let v = first; v < first + n; v++) out.push([blend + cmask + dmask + 't' + tex, vertexOf(m, v, i)]); },
    getProgramParameter: () => true, getShaderParameter: () => true, getExtension: () => null, isContextLost: () => false,
    getUniformLocation: () => ({}), getParameter: () => 0, checkFramebufferStatus: () => 'COMPLETE', getContextAttributes: () => ({}),
  };
  const gl = new Proxy({}, { get: (o, k) => (k in fns ? fns[k] : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) });
  return { gl, out };
}

// a seeded stream of lights
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
function lights(n) {
  const L = [];
  for (let i = 0; i < n; i++) {
    const s = { x: rnd() * 20 - 10, y: rnd() * 20 - 10, z: rnd() * 2, r: 1 + rnd() * 30, a: rnd(), add: rnd() < 0.45 };
    if (rnd() < 0.9) s.rgb = [rnd() * 255 | 0, rnd() * 255 | 0, rnd() * 255 | 0];
    const h = rnd(); if (h < 0.3) s.hard = true; else if (h < 0.5) s.hard = rnd();
    if (rnd() < 0.4) s.sz = [rnd(), rnd() * 4, rnd(), rnd() * 9];
    if (rnd() < 0.3) s.bl = [rnd(), rnd(), rnd()];
    L.push(s);
  }
  L.now = 123456;
  return L;
}
function strokes(n, deep) {
  const L = [];
  const pt = () => [rnd() * 20 - 10, rnd() * 20 - 10, rnd() * 3];
  for (let i = 0; i < n; i++) {
    const s = { a: pt(), b: pt(), w: rnd() * 4, alpha: rnd() < 0.2 ? undefined : rnd() };
    if (rnd() < 0.9) s.rgb = [rnd() * 255 | 0, rnd() * 255 | 0, rnd() * 255 | 0];
    const k = rnd();
    if (k < 0.2) s.glow = 1 + rnd() * 6; else if (k < 0.3) s.add = true; else if (k < 0.4) s.solid = true;
    if (rnd() < 0.3) s.feather = rnd() < 0.5 ? rnd() : undefined;
    if (rnd() < 0.2) s.wr = rnd() * 0.1;
    if (rnd() < 0.2) { s.pl = rnd() * 0.2; s.ra = pt(); s.rb = pt(); }
    L.push(s);
  }
  L.deep = deep;
  return L;
}
function decals(n) {
  const L = [], imgs = [0, 1, 2, 3, 4].map((i) => ({ width: 32 + 16 * i, height: 16 + 8 * i }));
  const pt = () => [rnd() * 20 - 10, rnd() * 20 - 10, rnd() * 3];
  for (let i = 0; i < n; i++) {
    const p = [pt(), pt(), pt(), pt()], d = { p, alpha: rnd() < 0.2 ? undefined : rnd() };
    if (rnd() < 0.25) { d.tint = (rnd() * 4294967295) >>> 0; if (rnd() < 0.5) d.tint2 = (rnd() * 4294967295) >>> 0; d.img = imgs[0]; d.key = 'tint'; }
    else { const k = rnd() * 4 | 0; d.img = imgs[k + 1]; d.key = 'art' + k; }
    if (rnd() < 0.3) d.cull = true;
    if (rnd() < 0.25) d.solid = true;
    if (rnd() < 0.2) d.smooth = true;
    const e = rnd(); if (e < 0.15) d.lit = true; else if (e < 0.35) d.emit = rnd() * 2;
    if (rnd() < 0.2) { d.pl = rnd() * 0.2; d.rp = [pt(), pt(), pt(), pt()]; }
    L.push(d);
  }
  return L;
}
const cam = { ex: 0, ey: 0, ez: 1.5, sinh: 0.3, cosh: 0.95, FL: 400, W: 640, horizon: 180, pitch: 0, near: 0.05 };

function run(inst, frames) {
  SPRITE_TUNE.inst = inst;
  const { gl, out } = fakeGL(), layer = createSpriteLayer(gl);
  const per = [];
  for (const F of frames) {
    out.length = 0;
    layer.upload(F.list, F.ox, F.oy, null);
    layer.draw(cam, 640, 360, 360, 1.4, null);
    per.push(JSON.stringify(out));
  }
  return per;
}

function runStrokes(inst, frames) {
  STROKE_TUNE.inst = inst;
  const { gl, out } = fakeGL(), layer = createStrokeLayer(gl);
  const per = [];
  for (const F of frames) {
    out.length = 0;
    layer.upload(F.list, F.ox, F.oy, null);
    layer.draw(cam, 640, 360, 360, null);
    per.push(JSON.stringify(out));
  }
  return per;
}

function runDecals(idx, frames) {
  DECAL_TUNE.idx = idx;
  const { gl, out } = fakeGL(), layer = createDecalLayer(gl);
  const per = [];
  for (const F of frames) {
    out.length = 0;
    layer.upload(F.list, F.ox, F.oy, null);
    layer.draw(cam, 360, 1.2, null, null);
    per.push(JSON.stringify(out));
  }
  return per;
}

const frames = [0, 1, 7, 300, 1600, 40, 0, 900].map((n, i) => ({ list: lights(n), ox: i * 0.37, oy: -i * 0.21, kind: 'lights' }));
const sframes = [0, 1, 9, 400, 1200, 60, 0, 700].map((n, i) => ({ list: strokes(n, i % 3 !== 1), ox: -i * 0.29, oy: i * 0.17, kind: 'strokes' }));
const dframes = [0, 1, 5, 250, 1500, 30, 0, 800].map((n, i) => ({ list: decals(n), ox: i * 0.13, oy: i * 0.41, kind: 'decals' }));
const A = run(0, frames).concat(runStrokes(0, sframes), runDecals(0, dframes)), B = run(1, frames).concat(runStrokes(1, sframes), runDecals(1, dframes));
frames.push(...sframes, ...dframes);
let bad = 0, verts = 0;
for (let i = 0; i < frames.length; i++) {
  verts += JSON.parse(A[i]).length;
  if (A[i] !== B[i]) {
    bad++;
    const a = JSON.parse(A[i]), b = JSON.parse(B[i]);
    let k = 0; while (k < a.length && JSON.stringify(a[k]) === JSON.stringify(b[k])) k++;
    console.log(`  ✗ frame ${i} (${frames[i].list.length} ${frames[i].kind}): the instanced draw differs at vertex ${k} of ${a.length} (${b.length} instanced)`);
    if (process.env.WHY) console.log('    six-vertex', JSON.stringify(a[k]), '\n    instanced ', JSON.stringify(b[k]));
  }
}
if (!verts) { console.log('  ✗ nothing was drawn: the fake recorded no vertices'); bad++; }
console.log(bad ? `sprite-inst: ${bad} of ${frames.length} frames differ` : `✓ sprite-inst: ${frames.length} frames, ${verts} vertices, the same instanced and not`);
process.exit(bad ? 1 : 0);
