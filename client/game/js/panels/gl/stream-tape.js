// A tape of a vertex stream's writes (glass-120.md phase 5 step 5, the build on its own thread).
//
// It has the stream's write operations (gl/stream.js: write, writeRange, reserve, writeAt, compact) and keeps the
// stream's allocation rule on the CPU, so it refuses what the stream would refuse and says what it would say, but it
// touches no GL: each write is recorded with a copy of the floats it sends. `playTape` sends a tape's writes to a
// real stream in order. The GL calls that come out are the ones the stream would have made, byte for byte.
//
// What it's for: a build on another thread writes its layers' streams into tapes, and hands the tapes' float arrays
// over as transferables (free), where handing over the records themselves cost more than building them
// (scripts/perf/build-weight.mjs: 24 ms to send and 35 ms to read one Marrow build as objects). The render thread
// plays them. On one thread, `globalThis.__solidsTape = true` sends the solids through a tape and plays it at once,
// which `scripts/perf/hand-check.mjs` checks is exact. A layer made on `makePackGL` is the build's half (see below).

// ⚠ WHAT A HAND GIVES AWAY (2026-12-25). An array marked here is a copy made for the hand and kept by nobody, so the
// build worker can put it in the message's transfer list. Cloned instead, one new layout of the city was 76 MB four
// times over: the builder's, a message Chrome grew to 153 MB, and the drawing thread's copy, all waiting for a
// collection. An array the build still reads must never be marked: a transfer empties it.
const GIVEN = new WeakSet();
export function handGives(a) { if (ArrayBuffer.isView(a) && a.byteLength === a.buffer.byteLength) GIVEN.add(a); return a; }

/**
 * @param {number} cap    the stream's capacity in floats now (`stream.capacity`), so the tape refuses as it would
 * @param {number} floor  the stream's floor (`stream.floor`), for its growth rule
 * @param {boolean} keep  false records nothing and copies nothing, for a layer nobody drains (`__packQuiet`)
 */
export function makeStreamTape(cap, floor, keep = true) {
  const ops = [];
  // the floats this tape copied, for the bench
  let floats = 0;
  const copy = (data, src, n) => { floats += n; return handGives(data.slice(src, src + n)); };
  return {
    tape: true,
    ops,
    get floats() { return floats; },
    get capacity() { return cap; },
    get floor() { return floor; },
    write(data, n) {
      if (n > cap) cap = Math.max(n, cap * 2, floor);
      if (keep) ops.push(['w', n > 0 ? copy(data, 0, n) : null, n]);
    },
    writeRange(data, at, n) {
      if (!(n > 0) || at + n > cap) return;
      if (keep) ops.push(['a', copy(data, at, n), at, n]);
    },
    reserve(n) {
      if (n <= cap) return;
      cap = Math.max(n, floor);
      if (keep) ops.push(['v', n]);
    },
    writeAt(data, src, dst, n) {
      if (!(n > 0) || dst + n > cap) return false;
      if (keep) ops.push(['a', copy(data, src, n), dst, n]);
      return true;
    },
    compact(pairs, total, room) {
      if (keep) ops.push(['c', pairs.map((p) => p.slice()), total, room]);
      if (room > cap) cap = Math.max(room, floor);
    },
    /** The writes recorded since the last drain, handed over; the tape keeps its capacity and goes on. */
    drain() { return ops.splice(0); },
  };
}

/**
 * The stream a layer made on a packing GL gets (gl/stream.js makeVertexStream): a tape that lasts, starting empty as
 * a new stream does, so its capacity follows the drawing half's stream write for write. A drawing half that plays
 * every drain, in order, has a stream in the state this one's tape says.
 */
export function makePackStream(floor, keep = true) {
  const t = makeStreamTape(0, floor, keep);
  return Object.assign(t, { buf: null, pack: true, canCopy: true, grows: 0, play() {} });
}

/**
 * A WebGL2 stand-in for the build's half of a layer (glass-120.md phase 5 step 5): a layer constructed on it compiles
 * nothing and sends nothing, and its streams record (`makePackStream`). Objects are plain tokens, queries answer as a
 * working context would, and every other call does nothing.
 */
export function makePackGL(limits = null) {
  let quiet = false;
  let ids = 0, rec = 0, tops = [], imgs = [], imgAt = new Map();
  // A layer's texture work while it uploads (`__packRec(1)` .. `__packRec(0)`) is recorded for the drawing half to
  // play (`playTex`): textures as `{ t: id }`, images (a canvas, an ImageBitmap) as `{ i: k }` into `imgs`, which
  // go beside the hand, never through the clone (a worker sends them as ImageBitmaps in the transfer list).
  const arg = (a) => {
    if (a == null || typeof a !== 'object' || ArrayBuffer.isView(a)) return a;
    if (a.__tok) return { t: a.id };
    let k = imgAt.get(a); if (k == null) { imgAt.set(a, k = imgs.length); imgs.push(a); }
    return { i: k };
  };
  const recd = (name, f) => (...a) => { const r = f(...a); if (rec) tops.push(name === 'createTexture' ? [name, r.id] : [name, ...a.map(arg)]); return r; };
  const nop = () => null;
  const fns = {
    __packer: true,
    // ⚠ A LAYER THAT ISN'T IN THE HAND RECORDS NOTHING (gl/context.js `unhanded`). The clouds and the prop shadows are
    // uploaded by the drawing half itself, so nobody drained their tapes here: every build added a copy of the cloud
    // deck, over 1 MB a second with the player stood still, till the tab ran out of memory (2026-12-17).
    __packQuiet: (on) => { quiet = !!on; },
    __packStream: (floor) => makePackStream(floor, !quiet),
    __packRec: (on) => { rec = on ? 1 : 0; },
    __texDrain: () => { if (!tops.length) return null; const h = { ops: tops, imgs }; tops = []; imgs = []; imgAt = new Map(); return h; },
    createBuffer: () => ({ id: ++ids }), createVertexArray: () => ({ id: ++ids }), createTexture: recd('createTexture', () => ({ id: ++ids, __tok: 1 })),
    createFramebuffer: () => ({ id: ++ids }), createRenderbuffer: () => ({ id: ++ids }), createProgram: () => ({ id: ++ids }),
    createShader: () => ({ id: ++ids }), createQuery: () => ({ id: ++ids }),
    getProgramParameter: () => true, getShaderParameter: () => true, getExtension: () => null, isContextLost: () => false,
    getUniformLocation: () => ({}), getAttribLocation: () => -1, getUniformBlockIndex: () => 0, getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE', getSupportedExtensions: () => [], getError: () => 0,
    // the drawing half's limits (`glLimits`), so a layer sizes its atlas pages as the drawing half will
    getParameter: (k) => (limits && limits[k] != null ? limits[k] : 16),
    copyBufferSubData: () => {},
  };
  for (const k of TEX_CALLS) if (k !== 'createTexture') fns[k] = recd(k, nop);
  return new Proxy({}, { get: (o, k) => (k in fns ? fns[k] : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? k : () => null) });
}

const TEX_CALLS = ['createTexture', 'deleteTexture', 'bindTexture', 'activeTexture', 'pixelStorei', 'texImage2D', 'texSubImage2D',
  'texImage3D', 'texSubImage3D', 'texStorage2D', 'texStorage3D', 'texParameteri', 'texParameterf', 'generateMipmap'];

/** The limits a packing GL answers with (`makePackGL(glLimits(gl))`), read off the drawing half's real context. */
export function glLimits(gl) {
  const o = {};
  for (const k of ['MAX_TEXTURE_SIZE', 'MAX_ARRAY_TEXTURE_LAYERS', 'MAX_3D_TEXTURE_SIZE', 'MAX_TEXTURE_IMAGE_UNITS', 'MAX_COMBINED_TEXTURE_IMAGE_UNITS',
    'MAX_VERTEX_UNIFORM_VECTORS', 'MAX_FRAGMENT_UNIFORM_VECTORS', 'MAX_SAMPLES', 'MAX_RENDERBUFFER_SIZE']) o[k] = gl.getParameter(gl[k]);
  return o;
}

/**
 * Play a packing GL's texture work (`__texDrain`) on a real one, in order. A texture is the drawing half's own,
 * found by the build's id (`texOf`).
 */
const TEXES = new WeakMap();
export function playTex(gl, tx) {
  if (!tx) return;
  let M = TEXES.get(gl); if (!M) TEXES.set(gl, M = new Map());
  const val = (a) => {
    if (typeof a === 'string' && /^[A-Z_0-9]+$/.test(a)) return gl[a];
    if (a && typeof a === 'object' && !ArrayBuffer.isView(a)) {
      if (a.t != null) { const t = M.get(a.t); if (!t) throw new Error('playTex: no texture ' + a.t); return t; }
      if (a.i != null) return tx.imgs[a.i];
    }
    return a;
  };
  for (const op of tx.ops) {
    const fn = op[0];
    // a build worker's fresh start numbers its textures from 1 again: the one this id named before is let go
    if (fn === 'createTexture') { const old = M.get(op[1]); if (old) gl.deleteTexture(old); M.set(op[1], gl.createTexture()); continue; }
    const args = op.slice(1).map(val);
    gl[fn](...args);
    if (fn === 'deleteTexture') M.delete(op[1] && op[1].t);
  }
}
/** The drawing half's texture for the build's id. */
export function texOf(gl, id) {
  if (id == null) return null;
  const M = TEXES.get(gl), t = M && M.get(id);
  if (!t) throw new Error('texOf: no texture ' + id);
  return t;
}

/** Send a tape's writes to `stream` (gl/stream.js), in order. */
export function playTape(ops, stream) {
  // `globalThis.__tapeStat = {}` (a harness's): what the tapes played, as floats written whole ('w'), in ranges ('a'),
  // copied on the GPU by a compaction ('c'), and how many reallocations ('v', and a 'w' past capacity)
  const TS = globalThis.__tapeStat;
  if (TS) for (const op of ops) {
    const k = op[0], n = k === 'w' ? op[2] : k === 'a' ? op[3] : k === 'c' ? op[2] : 1;
    TS[k] = (TS[k] || 0) + (n || 0); TS[k + '#'] = (TS[k + '#'] || 0) + 1;
    if (k === 'w' && stream.capacity != null && op[2] > stream.capacity) TS.grow = (TS.grow || 0) + 1;
  }
  for (const op of ops) {
    switch (op[0]) {
      case 'w': stream.write(op[1] || EMPTY, op[2]); break;
      case 'a': stream.writeAt(op[1], 0, op[2], op[3]); break;
      case 'v': stream.reserve(op[1]); break;
      case 'c': stream.compact(op[1], op[2], op[3]); break;
    }
  }
}
const EMPTY = new Float32Array(0);

/**
 * The hand-over's check (scripts/perf/hand-check.mjs): with `globalThis.__handCapture = { on: true, list: [] }` every
 * layer made after it records its uploads and draws, by the layer instance, so the walk's calls can be played again
 * into a layer that uploads straight and into a packing layer handing over to a drawing one. A layer made on a
 * packing GL records nothing. `handCaptureId(kind, gl)` at construction, `handCapture(id, fn, args)` in each method.
 */
let HAND_IDS = 0;
export function handCaptureId(kind, gl) {
  const C = globalThis.__handCapture;
  return C && C.on && !(gl && gl.__packer === true) ? { kind, id: ++HAND_IDS } : null;
}
export function handCapture(id, fn, args) {
  const C = globalThis.__handCapture;
  if (id && C && C.on) C.list.push([id.kind, id.id, fn, Array.from(args)]);
}

/**
 * A hand as a worker would post it (glass-120.md phase 5 step 5): images (a canvas, an ImageBitmap, ImageData) taken
 * out to a list beside it, the rest through a structured clone, then the images put back. `handClone(h, why)` fills
 * `why` (path -> count) with what wouldn't clone, a function or a class instance, and hands back null in that case.
 */
const isImg = (v) => (typeof ImageBitmap === 'function' && v instanceof ImageBitmap) || (typeof ImageData === 'function' && v instanceof ImageData)
  || (typeof OffscreenCanvas === 'function' && v instanceof OffscreenCanvas) || (v && typeof v.getContext === 'function' && 'width' in v && 'height' in v);
export function handClone(h, why = null) {
  const P = handPlain(h, why);
  if (!P) return null;
  if (typeof globalThis.__handBytes === 'function') globalThis.__handBytes(P.plain);
  const c = structuredClone(P.plain);
  handStatsClone.imgs = P.imgs.length;
  return handBack(c, P.imgs);
}
// The hand made plain for a postMessage: `{ plain, imgs, bufs, stay }`, the images out by place (`{ __img: k }`), or null
// with `why` filled when something in it won't go (a function or a class instance). `bufs` are the arrays it gives away
// (handGives), for the transfer list. `stay` numbers the images found anywhere but in an upload: the rest are finished
// with once the hand is taken, and handSpent closes them.
// ⚠ THE PATH IS A STACK OF STEPS, MADE INTO A STRING ONLY FOR A NOTE (2026-12-18). It was a new string at every value
// (`p + '[]'`, `p + '.' + k`), and an array's elements were walked by Object.keys, a string for every index: with the
// copy itself, 15 MB of garbage a second in the street's build worker. The notes read as they did.
export function handPlain(h, why = null) {
  const imgs = [], at = new Map(), seen = new Map(), path = [], bufs = new Set(), stay = new Set();
  let bad = false;
  // a view's own calls (hand.view.calls), or a layer's recorded texture work (hand.view.decals.tx.imgs): sent to GL as taken
  const uploaded = () => path[3] === 'calls' || (path[5] === 'tx' && path[7] === 'imgs');
  const note = (what) => { bad = true; if (why) { const p = 'hand' + path.join('') + what; why[p] = (why[p] || 0) + 1; } };
  const out = (v) => {
    if (v == null || typeof v !== 'object') { if (typeof v === 'function') note(' (a function)'); return v; }
    if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) { if (GIVEN.has(v)) bufs.add(v.buffer); return v; }
    if (isImg(v)) { let k = at.get(v); if (k == null) { at.set(v, k = imgs.length); imgs.push(v); } if (!uploaded()) stay.add(k); return { __img: k }; }
    if (seen.has(v)) return seen.get(v);
    if (v instanceof Map) { const m = new Map(); seen.set(v, m); path.push('{}'); for (const [k, x] of v) m.set(k, out(x)); path.pop(); return m; }
    if (v instanceof Set) { const m = new Set(); seen.set(v, m); path.push('{}'); for (const x of v) m.add(out(x)); path.pop(); return m; }
    const pr = Object.getPrototypeOf(v);
    if (pr !== Object.prototype && pr !== Array.prototype && pr !== null) { note(' (a ' + (v.constructor && v.constructor.name) + ')'); return null; }
    if (Array.isArray(v)) {
      const n = v.length, o = new Array(n);
      seen.set(v, o);
      path.push('[]');
      for (let i = 0; i < n; i++) if (i in v) o[i] = out(v[i]);
      path.pop();
      // ⚠ AND WHOSE MATRIX IT IS (windshield.js `xf.car`), the one named property an array in a hand carries. Walked by
      // index alone it was left behind, so no redraw could find a car to move and every hover car stepped at the build's
      // rate, about ten a second, with its lamps running on ahead of it (2026-12-18 to 2026-12-23).
      if (v.car !== undefined) o.car = out(v.car);
      return o;
    }
    const o = {};
    seen.set(v, o);
    for (const k in v) { if (!Object.prototype.hasOwnProperty.call(v, k)) continue; path.push('.', k); o[k] = out(v[k]); path.length -= 2; }
    return o;
  };
  const plain = out(h);
  return bad ? null : { plain, imgs, bufs: [...bufs], stay: [...stay] };
}
// A posted hand that's been taken: its uploads are on the GPU, so its pictures are closed and its big arrays freed here
// and now. Left for a collection they piled up, twenty 8 MB wall pages at a time and 76 MB for each layout of the city.
// ⚠ ONLY FOR A HAND THAT CAME IN A MESSAGE. On one thread the images are the build's own canvases and the arrays its own.
const SPENT_BYTES = 1 << 18;
const letGo = (a) => { if (ArrayBuffer.isView(a) && a.buffer.byteLength >= SPENT_BYTES) { try { a.buffer.transfer?.(0); } catch { /* somebody else's to free */ } } };
export function handSpent(h, images, stay = []) {
  const keep = new Set(stay);
  images?.forEach((im, k) => { if (!keep.has(k)) im?.close?.(); });
  const V = h?.view;
  if (!V) return;
  for (const op of V.mass?.ops || []) if (op[0] === 'L') letGo(op[1]); else if (op[0] === 'S') letGo(op[2]);
  for (const L of [V.solids, V.vehicles]) for (const ops of [L?.tapes?.ret, L?.tapes?.main]) for (const op of ops || []) if (op[0] === 'w' || op[0] === 'a') letGo(op[1]);
}
// A posted hand with its images put back (`imgs[k]` for each `{ __img: k }`), in place.
export function handBack(c, imgs) {
  const done = new Set();
  const back = (v) => {
    if (v == null || typeof v !== 'object' || ArrayBuffer.isView(v)) return v;
    if (v.__img != null && Object.keys(v).length === 1) return imgs[v.__img];
    if (done.has(v)) return v;
    done.add(v);
    if (v instanceof Map) { for (const [k, x] of v) v.set(k, back(x)); return v; }
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = back(v[i]); return v; }
    for (const k of Object.keys(v)) v[k] = back(v[k]);
    return v;
  };
  return back(c);
}
export const handStatsClone = { imgs: 0 };
