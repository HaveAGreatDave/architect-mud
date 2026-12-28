// mass-step-check: the kept city buffer when a recentre changes many buildings' detail at once (gl/context.js uploadKept).
//
//   node scripts/perf/mass-step-check.mjs
//
// RENDER_TUNE.massStep spreads those changes over frames, each building's old version drawn until its new one is packed,
// and massClose closes the holes they leave by copying on the GPU. This walks a made-up city through a run of recentres on a
// WebGL2 stand-in that keeps every buffer's floats, and after every frame reads back what the draw would read:
//   - every building of the window is there exactly once, as its new version or, while it waits, its old one;
//   - its floats are the ones a fresh pack writes for that version, and everything outside the slots is zero;
//   - a building that's new, or changed in anything but detail, is there in the frame the window lands on;
//   - no frame packs more than the step (or one building, if that's bigger), and the waiting ones all land;
//   - the holes are closed without packing the city again, and the shadow maps' build number moves twice a recentre at most.
// The same walk through a packing view and a drawing one (the build worker's hands) must leave the same buffer.
// Last, the check is run against planted faults, which it has to catch.
import '../shapes/dom-stub.mjs';
import { makePackGL } from '../../client/game/js/panels/gl/stream-tape.js';
const { createGLView } = await import('../../client/game/js/panels/gl/context.js');

const STEP = 150, MOVES = 26;
let fails = 0;
const check = (ok, msg) => { if (!ok) { fails++; if (fails < 12) console.error('  ✗ ' + msg); } };

const LIM = { MAX_TEXTURE_SIZE: 8192, MAX_ARRAY_TEXTURE_LAYERS: 2048 };
function memGL(fault = null) {
  const bufs = new Map(), bound = {}; let last = null, layouts = 0, moved = 0;
  const f = {
    createBuffer: () => { const b = {}; bufs.set(b, new Float32Array(0)); return b; },
    deleteBuffer: (b) => { bufs.delete(b); },
    bindBuffer: (t, b) => { bound[t] = b; },
    bufferData: (t, d) => { const b = bound[t]; if (!b) return; bufs.set(b, typeof d === 'number' ? new Float32Array(d / 4) : Float32Array.from(new Float32Array(d.buffer, d.byteOffset, d.byteLength >> 2))); last = b; if (typeof d !== 'number') layouts++; },
    bufferSubData: (t, off, d, src = 0, len) => { const b = bound[t], m = b && bufs.get(b); if (m) m.set(d.subarray(src, src + (len || d.length - src)), off / 4); },
    copyBufferSubData: (rt, wt, ro, wo, n) => { if (ro !== wo) { moved++; if (fault === 'copy' && moved % 7 === 3) return; } bufs.get(bound[wt]).set(bufs.get(bound[rt]).subarray(ro / 4, (ro + n) / 4), wo / 4); },
    getProgramParameter: () => true, getShaderParameter: () => true, getExtension: () => null, isContextLost: () => false, getError: () => 0,
    getShaderInfoLog: () => '', getProgramInfoLog: () => '', checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE', getSupportedExtensions: () => [],
    getParameter: (k) => LIM[k] ?? 16, getAttribLocation: (p, n) => n.length, getContextAttributes: () => ({ antialias: true }),
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
  };
  const gl = new Proxy({}, { get: (o, k) => (k in f ? f[k] : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) });
  return { gl, get data() { return bufs.get(bound.ARRAY_BUFFER) || bufs.get(last); }, get layouts() { return layouts; }, get moved() { return moved; } };
}
const canvasOn = (g) => ({ width: 640, height: 360, style: {}, getContext: () => g, addEventListener() {}, removeEventListener() {} });

// A building: `lvl` 0 to 2 is its detail, `rev` what else can change about it.
let seed = 7; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const facesOf = new Map();
function faces(id, lvl, rev) {
  const k = id + '/' + lvl + '/' + rev; let F = facesOf.get(k); if (F) return F;
  const n = Math.max(1, ((id * 7919) % 24 + 4) >> lvl); F = [];
  for (let i = 0; i < n; i++) { const z = i * 0.1 + rev, w = 0.4 - lvl * 0.05;
    F.push({ p: [[-w, -w, z], [w, -w, z], [w, w, z + 0.05], [-w, w, z + 0.05]].slice(0, i % 3 ? 4 : 3), n: [0, 0, 1], rgb: [id % 255, (i * 9) % 255, lvl * 80], texKey: null, uv: null, ao: null, edge: null, mat: lvl }); }
  facesOf.set(k, F); return F;
}
const rectOf = () => null;
const vertsIn = (F) => F.reduce((s, f) => s + (f.p.length - 2) * 3, 0);
const groupOf = (x, y, lvl, rev) => ({ ox: x, oy: y, wx: x, wy: y, jit: 0, faces: faces(x * 41 + y, lvl, rev), win: null, nb: null, same: `${x},${y}:${rev}`, key: `${x},${y}:${rev}` + ['', 'D', 'DF'][lvl] });

// What a fresh pack writes for one group, from a view that has only ever held it.
const golden = new Map();
function goldenOf(g) {
  let d = golden.get(g.key); if (d) return d;
  const M = memGL(), v = createGLView(canvasOn(M.gl));
  v.uploadGroups([g], rectOf, null);
  golden.set(g.key, d = M.data.slice()); return d;
}
const hashOf = (a, i, n) => { let h = 0x811c9dc5; const u = new Uint32Array(a.buffer, a.byteOffset + i * 4, n); for (let k = 0; k < n; k++) { h ^= u[k]; h = Math.imul(h, 16777619); } return h >>> 0; };

function walk({ step, close, fault = null, hands = false, quiet = false }) {
  const M = memGL(fault), V = createGLView(canvasOn(M.gl));
  const PV = hands ? createGLView(canvasOn(makePackGL(LIM))) : null;
  const R = hands ? PV : V, get = () => (hands ? walk.mass : V.hand().mass);
  const sent = () => { if (hands) { const h = PV.hand(); walk.mass = h.mass; V.take(structuredClone({ ...h, mass: h.mass })); } };
  const ok = quiet ? (c, m) => { if (!c) walk.caught++; } : check;
  const rev = new Map(); let held = new Map(), stride = 0, frames = 0, maxWait = 0;
  seed = 7;
  for (let mv = 0; mv < MOVES; mv++) {
    // the window moves two tiles; a few buildings change in themselves; the last columns come in new. Past x 14 the city
    // thins out for a stretch, which is what leaves enough holes to close.
    const cx = mv * 2, W = [];
    for (let x = cx - 9; x <= cx + 9; x++) for (let y = -5; y <= 5; y++) {
      if ((x * 13 + y * 7) % 5 === 0 || (x > 14 && x < 36 && (x * 5 + y * 11) % 8 !== 0)) continue;
      if (rnd() < 0.01) rev.set(x + ',' + y, (rev.get(x + ',' + y) || 0) + 1);
      const d = Math.max(Math.abs(x - cx), Math.abs(y));
      W.push(groupOf(x, y, d > 6 ? 2 : d > 3 ? 1 : 0, rev.get(x + ',' + y) || 0));
    }
    W.sort((a, b) => Math.hypot(b.wx - cx, b.wy) - Math.hypot(a.wx - cx, a.wy));
    const want = new Map(W.map((g) => [g.same, g])), was = held;
    let b0 = mv ? get().meshBuild : 0, waits = 0;
    for (let fr = 0; fr < 400; fr++) {
      const L0 = M.layouts;
      if (fr === 0) R.uploadKept(W, rectOf, null, false, step, close); else if (!R.massStep(step, close)) break;
      sent(); frames++;
      const m = get(), data = M.data; if (!stride) stride = data.length && goldenOf(W[0]).length / vertsIn(W[0].faces);
      ok(!(mv && close && M.layouts !== L0), `move ${mv} frame ${fr}: the whole city was packed again`);
      // read the buffer back, slot by slot
      const byHash = new Map();
      for (const g of W) { const d = goldenOf(g); byHash.set(hashOf(d, 0, d.length) + ':' + d.length, g); }
      for (const [same, g] of was) if (want.has(same) && want.get(same).key !== g.key) { const d = goldenOf(g); byHash.set(hashOf(d, 0, d.length) + ':' + d.length, g); }
      const now = new Map(); let live = 0, waiting = 0, at = 0, packed = 0, one = 0;
      for (const r of m.ranges) {
        ok(r.at >= at, `move ${mv}: ranges out of order or overlapping`);
        for (let i = at * stride; i < r.at * stride; i++) if (data[i] !== 0) { ok(false, `move ${mv} frame ${fr}: a hole isn't zero`); break; }
        at = r.at + r.n; live += r.n;
        const g = byHash.get(hashOf(data, r.at * stride, r.n * stride) + ':' + r.n * stride);
        if (!g) { ok(false, `move ${mv} frame ${fr}: a slot holds no building of this window`); continue; }
        ok(!now.has(g.same), `move ${mv} frame ${fr}: ${g.same} is drawn twice`);
        now.set(g.same, g);
        if (want.get(g.same).key !== g.key) waiting++;
        else if (mv && (held.get(g.same) || {}).key !== g.key) { packed += r.n; one = Math.max(one, r.n); }
      }
      ok(now.size === want.size, `move ${mv} frame ${fr}: ${want.size - now.size} buildings missing`);
      if (fr > 0 && step && close) ok(packed <= Math.max(step, one), `move ${mv} frame ${fr}: ${packed} vertices packed against a step of ${step}`);
      if (!step) ok(waiting === 0, `move ${mv}: ${waiting} left waiting with the step off`);
      held = now; waits = fr;
      if (!waiting) { ok(!R.massStep(step, close), `move ${mv}: something still waits when every building has landed`); break; }
    }
    for (const [same, g] of want) ok(held.get(same) && held.get(same).key === g.key, `move ${mv}: ${same} never landed`);
    if (mv) ok(get().meshBuild - b0 <= 2, `move ${mv}: the build number moved ${get().meshBuild - b0} times`);
    maxWait = Math.max(maxWait, waits);
  }
  return { frames, maxWait, moved: M.moved, data: M.data.slice(), stride };
}
walk.caught = 0;

const on = walk({ step: STEP, close: 1 });
check(on.maxWait > 1, 'the walk never left a building waiting, so it checked nothing');
check(on.moved > 0, 'the walk never closed a hole');
walk({ step: STEP, close: 0 }); walk({ step: 0, close: 1 }); walk({ step: 0, close: 0 });
const hd = walk({ step: STEP, close: 1, hands: true });
check(hd.data.length === on.data.length && hashOf(hd.data, 0, hd.data.length) === hashOf(on.data, 0, on.data.length), 'the build worker\'s hands leave a different buffer');
walk.caught = 0; walk({ step: STEP, close: 1, fault: 'copy', quiet: true });
check(walk.caught > 0, 'a dropped copy went unnoticed');

console.log(fails ? `mass-step: ${fails} failures` : `mass-step: ${MOVES} recentres, up to ${on.maxWait} frames a change, ${on.moved} runs closed up on the GPU; every building drawn once in every frame`);
process.exit(fails ? 1 : 0);
