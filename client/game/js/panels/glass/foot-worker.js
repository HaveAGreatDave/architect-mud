// THE STREET ON FOOT, PAINTED ON ITS OWN THREAD (docs/proposals/glass-worker.md, phase 1). Behind
// RENDER_TUNE.footWorker (on by default); at 0, the street view paints on the page as before.
//
// The page hands this worker its 2-D canvas (transferControlToOffscreen), so a paint goes straight to the
// screen with no bitmap posted back, and the worker paints from its own requestAnimationFrame: the newest
// camera it has, never a backlog. The page keeps its own windshield.js for the walk's height and collision
// questions; it only stops calling paintWindshield.
//
// ⚠ A WORKER DOESN'T MAKE THE PAINT CHEAPER. The same milliseconds run here; what the page gains is that its
// socket, text and input keep running while they do.
// ⚠ ONLY WHAT CAN BE POSTED ARRIVES. Rooms drawn through street doors and a close-up figure carry methods, so
// they don't come yet (phase 1 steps 4 and 5); until then the page keeps the paint whenever it needs them.
//
// Messages in: start { canvas, W, H (the canvas's CSS size), dpr, store, tune }, frame { seq, view (the keys that changed) },
// canvas { canvas, W, H }, prime { on }, rooms { list }, resize { W, H }, tune { …keys }, stop, call { id, name, args }, grab { id }, stats, debug.
// (view and cam, the harness's older pair, still work.)
// Messages out: ready, frame { seq, ms, stats }, failed { why }, lost, restored, called { id, value, error },
// grabbed { id, bitmap }.

import { startProgram, warmScenes } from '../gl/core/program.js';
import { texture2D } from '../gl/core/texture.js';
import { aPage, asElement } from './fake-page.js';
import { createPicStore } from './room-carry.js';
import { createCatStore } from './room-cats.js';
import { DRUG_LIVE } from '../drug-live.js';

const ID = 'gl-foot-canvas';

let G = null, GL = null, canvas = null, view = {}, cam = null, seq = -1, drawn = -1, running = false;
const box = { w: 1, h: 1 };
const canvases = {};
let RI = null, roomSrc = null, rooms = new Map();   // room-interiors.js, the last `rooms` list, and the rooms made from it by key   // the fake page's elements by id (fake-page.js aPage): the street canvas, swapped on `canvas`   // the page canvas's CSS size (fake-page.js asElement); the renderer sizes the backing store
const stats = { n: 0, ms: 0, max: 0 };
// The GPU's side of each frame painted, for a harness started with the tune key `gpuProbe` (glass-120.md, what holds the
// render worker): every GL pass timed with gl/core/timer.js's queries, a frame at a time, and read when the GPU answers.
// 'rest' is what the world's context did outside any named pass. Passes on another context than the world's are in
// their own names; anything on another context outside a pass isn't counted.
let TM = null, gpuRest = null, gpuCtx = null, CC = null;
const GPU = { frames: 0, disjoint: 0, lost: 0, sum: {}, cnt: {}, totals: [], at: [], rows: [], hand: [], up: [], calls: [] };
function gpuFrame(paint) {
  if (!TM) return paint();
  const c = GL?.glLastFrame?.()?.canvas || null, gl = c && c.getContext('webgl2');
  if (gl && gl !== gpuCtx) { gpuCtx = gl; gpuRest = TM.timerFor(gl); }
  TM.passTimer(true);
  const t0 = performance.now(), took0 = G?.handRemote?.takes || 0;
  const TS = globalThis.__tapeStat || (globalThis.__tapeStat = {}), ts0 = { ...TS };
  if (CC) CC.glCallCount(true);
  try { return gpuRest ? gpuRest('rest', paint) : paint(); }
  finally {
    const calls = CC ? CC.glCallCount(false) : null;
    const t = TM.passTimer(false), hand = (G?.handRemote?.takes || 0) > took0;
    const up = {}; for (const k in TS) if (TS[k] !== (ts0[k] || 0)) up[k] = TS[k] - (ts0[k] || 0);
    TM.passTimes(t).then((o) => {
      if (!o) { GPU.disjoint++; return; }
      let tot = 0;
      for (const k in o) { GPU.sum[k] = (GPU.sum[k] || 0) + o[k]; GPU.cnt[k] = (GPU.cnt[k] || 0) + 1; tot += o[k]; }
      GPU.frames++; GPU.totals.push(tot); GPU.at.push(t0); if (GPU.rows.length < 20000) { GPU.rows.push(o); GPU.hand.push(hand); GPU.up.push(up); GPU.calls.push(calls); }
    }, () => { GPU.lost++; });
  }
}
self.__footGpuRead = () => {
  const n = GPU.frames || 1, q = (a, p) => { const b = a.slice().sort((x, y) => x - y); return b.length ? +b[Math.min(b.length - 1, Math.floor(p * b.length))].toFixed(2) : null; };
  // the GPU's frames over the same wall time: how much of each second it was busy
  const span = GPU.at.length > 1 ? (GPU.at[GPU.at.length - 1] - GPU.at[0]) : 0, busy = GPU.totals.reduce((a, b) => a + b, 0);
  return { frames: GPU.frames, disjoint: GPU.disjoint, lost: GPU.lost, p50: q(GPU.totals, 0.5), p95: q(GPU.totals, 0.95), p99: q(GPU.totals, 0.99),
    busyShare: span > 0 ? +(busy / span).toFixed(3) : null,
    // [name, ms a frame painted, frames it ran in, ms each time it ran]
    perFrame: Object.entries(GPU.sum).map(([k, v]) => [k, +(v / n).toFixed(3), GPU.cnt[k], +(v / GPU.cnt[k]).toFixed(3)]).sort((a, b) => b[1] - a[1]).slice(0, 40),
    // the slow frames against the typical: each pass's ms a frame in the frames at or over p90, and in those under p50
    tail: tailOf() };
};
function tailOf() {
  const R = GPU.rows, T = GPU.totals.slice(0, R.length);
  if (R.length < 20) return null;
  const s = T.slice().sort((a, b) => a - b), p90 = s[Math.floor(0.9 * s.length)], p50 = s[Math.floor(0.5 * s.length)];
  const slow = {}, fast = {}; let ns = 0, nf = 0;
  for (let i = 0; i < R.length; i++) {
    const into = T[i] >= p90 ? (ns++, slow) : T[i] < p50 ? (nf++, fast) : null;
    if (into) for (const k in R[i]) into[k] = (into[k] || 0) + R[i][k];
  }
  const keys = new Set([...Object.keys(slow), ...Object.keys(fast)]);
  // how the slow frames and the rest split by kind: a hand taken, the mirror drawn
  const kind = (i) => (GPU.hand[i] ? 'hand' : 'redraw') + (R[i]['mirror:mass'] != null || R[i]['mirror:solids'] != null ? '+mirror' : '');
  const kinds = {};
  for (let i = 0; i < R.length; i++) {
    const k = kind(i), e = kinds[k] || (kinds[k] = { n: 0, slow: 0, ms: 0, up: {} }); e.n++; e.ms += T[i]; if (T[i] >= p90) e.slow++;
    const u = GPU.up[i] || {}; for (const q in u) e.up[q] = (e.up[q] || 0) + u[q];
  }
  for (const k in kinds) { const e = kinds[k]; e.ms = +(e.ms / e.n).toFixed(2); for (const q in e.up) e.up[q] = +(e.up[q] / e.n).toFixed(1); }
  // hand frames by what they played: the GPU ms against the floats written
  const hb = [];
  for (let i = 0; i < R.length; i++) if (GPU.hand[i]) { const u = GPU.up[i] || {}; hb.push([T[i], (u.w || 0) + (u.a || 0), u.c || 0, (u['v#'] || 0) + (u.grow || 0)]); }
  hb.sort((a, b) => a[1] - b[1]);
  const third = (j) => { const a = hb.slice(Math.floor(j * hb.length / 3), Math.floor((j + 1) * hb.length / 3)); return a.length ? [+(a.reduce((x, y) => x + y[0], 0) / a.length).toFixed(2), Math.round(a.reduce((x, y) => x + y[1], 0) / a.length), Math.round(a.reduce((x, y) => x + y[2], 0) / a.length), +(a.reduce((x, y) => x + y[3], 0) / a.length).toFixed(2)] : null; };
  kinds.handByFloats = [third(0), third(1), third(2)];
  // plain hand frames (no mirror) by what their tapes did: reallocated a buffer ('v', or a write past capacity),
  // compacted a kept arena on the GPU ('c'), wrote into one ('a'), or only streamed ('w'): [frames, GPU ms, solids ms]
  const byOp = {};
  for (let i = 0; i < R.length; i++) if (GPU.hand[i] && kind(i) === 'hand') {
    const u = GPU.up[i] || {}, k = (u['v#'] || u.grow) ? 'realloc' : u['c#'] ? 'compact' : u['a#'] ? 'arena' : 'stream';
    const e = byOp[k] || (byOp[k] = [0, 0, 0]); e[0]++; e[1] += T[i]; e[2] += (R[i] && R[i].solids) || 0;
  }
  kinds.handByOp = Object.fromEntries(Object.entries(byOp).map(([k, e]) => [k, [e[0], +(e[1] / e[0]).toFixed(2), +(e[2] / e[0]).toFixed(2)]]));
  // each plain hand frame against the plain redraw just before it, which saw nearly the same view: what the hand
  // itself costs, with the walk's own changes of view taken out. [pairs, GPU ms more, and each pass's ms more (top 8)]
  // and, with `callProbe`, the mass's and solids' vertices more a pair
  { const d = {}; let n = 0, dt = 0, mv = 0, sv = 0;
    for (let i = 1; i < R.length; i++) {
      if (!(GPU.hand[i] && kind(i) === 'hand' && !GPU.hand[i - 1] && kind(i - 1) === 'redraw')) continue;
      n++; dt += T[i] - T[i - 1];
      for (const q of new Set([...Object.keys(R[i]), ...Object.keys(R[i - 1])])) d[q] = (d[q] || 0) + (R[i][q] || 0) - (R[i - 1][q] || 0);
      const a = GPU.calls[i], b = GPU.calls[i - 1];
      if (a && b) { mv += ((a.mass || [])[1] || 0) - ((b.mass || [])[1] || 0); sv += ((a.solids || [])[1] || 0) - ((b.solids || [])[1] || 0); }
    }
    kinds.handPair = [n, +(dt / (n || 1)).toFixed(2), Object.entries(d).map(([q, v]) => [q, +(v / (n || 1)).toFixed(3)]).sort((x, y) => y[1] - x[1]).slice(0, 8),
      Math.round(mv / (n || 1)), Math.round(sv / (n || 1))]; }
  // plain hand frames by what they did to the mass: laid it out again, wrote ranges into it, or left it: [frames, GPU ms, mass ms]
  const byMass = {};
  for (let i = 0; i < R.length; i++) if (GPU.hand[i] && kind(i) === 'hand') {
    const u = GPU.up[i] || {}, k = u['mL#'] ? 'layout' : u['mS#'] ? 'ranges' : 'none';
    const e = byMass[k] || (byMass[k] = [0, 0, 0, 0]); e[0]++; e[1] += T[i]; e[2] += (R[i] && R[i].mass) || 0; e[3] += u.mS || 0;
  }
  kinds.handByMass = Object.fromEntries(Object.entries(byMass).map(([k, e]) => [k, [e[0], +(e[1] / e[0]).toFixed(2), +(e[2] / e[0]).toFixed(2), Math.round(e[3] * 4 / e[0] / 1024) + ' KB']]));
  // each pass's ms a frame in hand frames against plain redraws (neither drew the mirror): where a hand's cost goes
  const avgOf = (want) => { const a = {}; let n = 0; for (let i = 0; i < R.length; i++) if (kind(i) === want) { n++; for (const q in R[i]) a[q] = (a[q] || 0) + R[i][q]; } for (const q in a) a[q] /= n || 1; return a; };
  const H = avgOf('hand'), D = avgOf('redraw');
  // a plain redraw's GPU by pass, every pass, costliest first: what the median frame is made of
  kinds.redrawPasses = Object.entries(D).map(([q, v]) => [q, +v.toFixed(3)]).filter((x) => x[1] >= 0.02).sort((a, b) => b[1] - a[1]);
  // with `callProbe`: each pass's GL work a frame in hand frames and plain redraws, [draws, verts, bytes up, texture bytes]
  if (GPU.calls.some(Boolean)) {
    const callsOf = (want) => { const a = {}; let n = 0; for (let i = 0; i < R.length; i++) if (kind(i) === want && GPU.calls[i]) { n++; for (const [q, r] of Object.entries(GPU.calls[i])) { const e = a[q] || (a[q] = [0, 0, 0, 0]); e[0] += r.draws; e[1] += r.verts; e[2] += r.upB; e[3] += r.texB; } } for (const q in a) a[q] = a[q].map((v) => Math.round(v / (n || 1))); return a; };
    kinds.callsHand = callsOf('hand'); kinds.callsRedraw = callsOf('redraw');
  }
  kinds.handVsRedraw = [...new Set([...Object.keys(H), ...Object.keys(D)])].map((q) => [q, +(H[q] || 0).toFixed(3), +(D[q] || 0).toFixed(3), +((H[q] || 0) - (D[q] || 0)).toFixed(3)]).sort((a, b) => b[3] - a[3]).slice(0, 14);   // [GPU ms, floats written, floats compacted, reallocations] by thirds
  return { p50: +p50.toFixed(2), p90: +p90.toFixed(2), slowFrames: ns, kinds,
    // [name, ms a slow frame, ms a fast frame, the difference]
    passes: [...keys].map((k) => { const a = (slow[k] || 0) / (ns || 1), b = (fast[k] || 0) / (nf || 1); return [k, +a.toFixed(3), +b.toFixed(3), +(a - b).toFixed(3)]; })
      .sort((x, y) => y[3] - x[3]).slice(0, 20) };
}

async function start(m) {
  START = { W: m.W, H: m.H, dpr: m.dpr, store: m.store };
  box.w = m.W; box.h = m.H;
  canvas = canvases[ID] = asElement(m.canvas, box);
  aPage(canvases, m.store || {});
  self.devicePixelRatio = m.dpr || 1;
  // one GL draws the crowd here, so each body's baked frames go once they're on it (actor3d.js ACTOR_BAKE)
  (await import('../actor3d.js')).ACTOR_BAKE.release = true;
  G = await import('../windshield.js');
  GL = await import('../gl/install.js');
  await GL.installGL?.();
  GW = await import('../gl/world.js');   // (for the matrix the rooms were drawn with, and whether the close-up figures can draw)
  if (m.tune) Object.assign(G.RENDER_TUNE, m.tune);
  if (m.tune?.passCpuProbe) { globalThis.__passCpu = {}; globalThis.__mirrorWhy = {}; }
  if (m.tune?.hitchLog) { HITCH.on = true; globalThis.__passCpu = globalThis.__passCpu || {}; }   // a harness's: __footPassRead below
  applySplit();
  if (m.tune?.gpuProbe) TM = await import('../gl/core/timer.js');
  if (m.tune?.callProbe) CC = await import('../gl/core/callcount.js');   // a harness's: each frame's GL calls by pass, in __footGpuRead().calls                         // a harness's: __footGpuRead below                         // a harness's: __footGpuRead below
  buildWorker();
  RI = await import('../room-interiors.js');
  if (roomSrc) makeRooms(roomSrc);
  ready = true;
  // the console's tools windshield.js and the GL modules hung on this thread's window (foot-host.js forwards the page's)
  self.postMessage({ type: 'ready', tools: Object.keys(self).filter((k) => k.startsWith('__') && typeof self[k] === 'function') });
  run();
}
// ⚠ NOT BEFORE start HAS FINISHED: a frame arriving while the GL modules load once started a paint with none.
let ready = false;

// LOSING THE CONTEXT. gl/context.js watches its canvas for webglcontextlost and restored (core/lost.js), and an
// OffscreenCanvas fires both in a worker as a page canvas does, so the GL pass's own recovery runs here unchanged:
// glHold keeps the last frame on the street canvas, and world.js builds a fresh scene once it's back. What the page
// needs is to hear of it, so every new entry on __glLosses goes back as `lost`. The WebGL2 contexts made here are
// kept (weakly) so the `lose` message can drop them all and bring them back, for the harness and the console.
const GLS = [];
{
  const get = OffscreenCanvas.prototype.getContext;
  OffscreenCanvas.prototype.getContext = function (kind, ...a) {
    const c = get.call(this, kind, ...a);
    if (c && kind === 'webgl2' && !GLS.some((r) => r.deref() === c)) GLS.push(new WeakRef(c));
    return c;
  };
}
// A TEST'S SLOW PAINT (RENDER_TUNE.footStall, ms, 0 by default): a busy wait after each paint, so a trial can compare
// the page and the worker behind a paint that slow (glass-worker.md, phase 1 step 11). foot-host.js does the same on
// the page's path.
function stall() { const ms = G?.RENDER_TUNE.footStall; if (!(ms > 0)) return; const t = performance.now() + ms; while (performance.now() < t); }
let lossesSeen = 0;
// an answer that can't be cloned (a class, a canvas inside) goes back as its plain JSON shape, or its text
const plainOf = (v) => { try { return JSON.parse(JSON.stringify(v)); } catch { return String(v); } };
function reportLosses() {
  const L = self.__glLosses;
  if (!Array.isArray(L) || L.length <= lossesSeen) return;
  for (const x of L.slice(lossesSeen)) self.postMessage({ type: 'lost', what: plainLoss(x) });
  lossesSeen = L.length;
}
const plainLoss = (x) => { try { return JSON.parse(JSON.stringify(x)); } catch { return String(x?.name || x); } };
function run() { if (running || !ready) return; running = true; self.requestAnimationFrame(loop); }
// PAINT ON RECEIPT (on unless RENDER_TUNE.footPaintNow is 0): a camera that arrives while the worker's idle is painted in the next
// task instead of at the next animation frame, which can be up to a frame away. The rAF loop still runs, and paints
// whatever's newer when it comes; `seq === drawn` keeps the two from painting one view twice. On Marrow it took
// the median from camera to painted frame from 37.7 to 32-33 ms (glass-worker.md, phase 2); the 95th percentile didn't move.
let soon = false;
function paintSoon() {
  if (soon || !running) return;
  // paced, a camera is painted on receipt when it falls on a paint slot (paceWants), whatever footPaintNow says
  if (PACE.on) { if (!PACE.want) return; } else if (G?.RENDER_TUNE.footPaintNow === 0) return;
  PACE.want = false;
  soon = true;
  setTimeout(() => { soon = false; paintOnce(); }, 0);
}

// THE ROOMS THROUGH STREET DOORS, made here from what the page made them from (foot-host.js; freelook-view.js
// keepInteriors `interiorSrc`): each building's rooms together, so a room knows the rooms it joins, with its door
// shift and its lamps as the page had them. `was` keeps a room drawn with its old mesh while the new one builds.
function makeRooms(list) {
  roomSrc = list;
  if (!RI) return;
  const byB = new Map();
  for (const e of list) {
    const k = e.tile.x + ',' + e.tile.y + '|' + (e.shift ? e.shift.join(',') : '') + (e.place ? '|place' : '');
    if (!byB.has(k)) byB.set(k, { tile: e.tile, place: e.place, shift: e.shift, rooms: [], lit: new Map() });
    const b = byB.get(k);
    b.rooms.push({ ...e.room, key: e.key });
    b.lit.set(e.room.zone, e);
  }
  const was = rooms, next = new Map();
  for (const b of byB.values()) {
    const L = (z) => b.lit.get(z);
    for (const r of RI.interiorRoomsOf({ tile: b.tile, place: b.place, rooms: b.rooms }, { shift: b.shift, lampOn: (z) => !!L(z)?.on, lampLevel: (z) => L(z)?.level ?? 1, drawn: (z) => !!L(z)?.drawn, was })) next.set(r.key, r);
  }
  rooms = next;
  drawn = -1;
}

// ⚠ A STREET THAT GOES BLACK SAYS SO (glass-120.md phase 5 step 1). On 2026-12-10 the worker's first-person street
// came up black on David's PC with "Feedback loop formed between Framebuffer and active Texture" in the console, and
// nothing on the page knew: the worker kept painting and posting frames. A feedback loop is a refused draw, and a
// refused draw leaves GL_INVALID_OPERATION behind, so once every ERR_MS each of this thread's contexts is asked for its
// error. Three asks in a row that find GL_INVALID_OPERATION and the next frame is painted under the feedback watch
// (gl/core/callcount.js glFeedbackWatch), which names the pass and the sampler, and the worker reports `failed` with
// that: the page takes the street back (foot-host.js), as it does when the worker dies. getError clears the flag, so a
// check of the page's own never saw these.
// ⚠ ONLY ERR_CHECKS OF THEM AFTER A START. A getError is a round trip that waits behind the frame just sent, on every
// context: at 1080p on Marrow a check took 77 ms on average and 198 at worst (2026-12-12), a hitch a second while it ran
// every second. The black street showed from the first frame in first person, so ERR_CHECKS checks, ERR_MS apart, run
// after the first frame that drew the GL scene, after a fresh canvas and after each change into or out of first person,
// and then no more. ⚠ COUNTED, NOT TIMED: the worker paints little while the city first builds, and a six-second window
// opened at its first frame had shut, with no check made, by the time it painted steadily.
const ERR_MS = 1500, ERR_RUNS = 3, ERR_CHECKS = 4;
let errAt = 0, errRun = 0, errLeft = -1, errFp = null;
// for the console and a harness: what the check has seen (__glassWorker.call('__footErrors'))
// what the checks cost: getError is a round trip to the GPU process, so each check waits behind the frame just sent
const ERR_COST = { n: 0, ms: 0, max: 0 };
self.__footErrors = () => ({ contexts: GLS.filter((r) => r.deref()).length, run: errRun, at: errAt, left: errLeft, fp: errFp, loopTest: !!LOOP, tune: G?.RENDER_TUNE.footLoopTest ?? null,
  checks: ERR_COST.n, meanMs: ERR_COST.n ? +(ERR_COST.ms / ERR_COST.n).toFixed(2) : 0, maxMs: +ERR_COST.max.toFixed(2) });
function glErrored() {
  let bad = false;
  for (const r of GLS) {
    const c = r.deref();
    if (!c || c.isContextLost()) continue;
    for (let i = 0, e; i < 8 && (e = c.getError()) !== c.NO_ERROR; i++) if (e === c.INVALID_OPERATION) bad = true;
  }
  return bad;
}
function checkErrors(now, drewGl) {
  if (!drewGl) return false;
  const fp = !!view.self?.fp;
  if (errLeft < 0 || fp !== errFp) { errLeft = ERR_CHECKS; errFp = fp; errRun = 0; errAt = now; return false; }
  if (errLeft === 0 || now - errAt < ERR_MS) return false;
  errLeft--;
  errAt = now;
  const t = performance.now(), bad = glErrored(), d = performance.now() - t;
  ERR_COST.n++; ERR_COST.ms += d; if (d > ERR_COST.max) ERR_COST.max = d;
  errRun = bad ? errRun + 1 : 0;
  return errRun >= ERR_RUNS;
}

// A TEST'S FEEDBACK LOOP (RENDER_TUNE.footLoopTest, 0 by default): one draw a frame on this thread's first context that
// samples the texture its framebuffer has attached, so a harness can see the check above hand the street back.
let LOOP = null;
function loopTest() {
  if (!(G?.RENDER_TUNE.footLoopTest > 0)) return;
  const gl = GLS.map((r) => r.deref()).find((c) => c && !c.isContextLost());
  if (!gl) return;
  if (!LOOP || LOOP.gl !== gl) {
    const p = startProgram(gl, '#version 300 es\nvoid main(){gl_Position=vec4(0,0,0,1);gl_PointSize=1.0;}',
      '#version 300 es\nprecision mediump float;uniform sampler2D uLoopTest;out vec4 o;void main(){o=texture(uLoopTest,vec2(0.5));}');
    // complete (no mip levels asked for): an incomplete texture samples black and isn't a feedback loop
    const t = texture2D(gl, { w: 4, h: 4, filter: gl.NEAREST });
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    LOOP = { gl, p, t, fb };
  }
  const was = { fb: gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), p: gl.getParameter(gl.CURRENT_PROGRAM), unit: gl.getParameter(gl.ACTIVE_TEXTURE) };
  gl.activeTexture(gl.TEXTURE0);
  const tex = gl.getParameter(gl.TEXTURE_BINDING_2D);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, LOOP.fb); gl.useProgram(LOOP.p); gl.bindTexture(gl.TEXTURE_2D, LOOP.t);
  gl.drawArrays(gl.POINTS, 0, 1);
  gl.bindTexture(gl.TEXTURE_2D, tex); gl.useProgram(was.p); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, was.fb); gl.activeTexture(was.unit);
}

// THE BUILD ON A THIRD THREAD (RENDER_TUNE.splitHand 5, glass-120.md phase 5 step 5): a worker of this worker's
// (foot-build-worker.js) builds the street from the same view, on a packing GL, and posts each build's hand; this
// thread draws every frame from the last hand it has, with its own newest camera (windshield.js remoteRedraw). It's
// asked for the next build as soon as one comes back and the view has moved on, so builds run as fast as it makes them.
let START = null, BW = null, bwReady = false, bwBusy = false, bwSeq = -1, bwEpoch = 0;
let LS = null; import('../gl/lite.js').then((m) => { LS = m; });
const BWS = { hands: 0, none: 0, ms: 0, max: 0, failed: null, why: {}, asks: 0, notes: [] };
self.__footBuild = () => ({ on: !!BW, ready: bwReady, ...BWS, msMean: BWS.hands ? +(BWS.ms / BWS.hands).toFixed(2) : 0, remote: G?.handRemote ? { ...G.handRemote } : null, lite: LS ? (({ chunks, tiles, faceHits, faceMisses, failed, index }) => ({ chunks, tiles, faceHits, faceMisses, failed, index }))(LS.liteStats()) : null, split: globalThis.__split ? { ...globalThis.__split } : null });
// a log of the hands' redraws past their guard (windshield handRemote.log): on with true, read and off with false
self.__footHandLog = (on) => { const R = G?.handRemote; if (!R) return null; const out = R.log || null; R.log = on ? [] : null; return out; };
// THE SPLIT, ON THIS THREAD ONLY (RENDER_TUNE.footSplit, glass-120.md phase 5): redraw-only frames (splitFrame 1) drawn
// from a build worker's hands (splitHand 5). Only while the page has set neither itself, so a bench or the console that
// sets them still decides. The page never sees it: a phone, a room and anything else the page paints stay as they were.
let FOOT_SPLIT = false;
function applySplit() {
  const T = G.RENDER_TUNE;
  if (T.footSplit > 0 && !FOOT_SPLIT && !(T.splitFrame > 0) && !(T.splitHand > 0)) { T.splitFrame = 1; T.splitHand = 5; FOOT_SPLIT = true; }
  else if (FOOT_SPLIT && !(T.footSplit > 0)) { T.splitFrame = 0; T.splitHand = 0; FOOT_SPLIT = false; }
}
// A build worker that failed: this thread builds meanwhile, and a fresh one is started a few times, later each time (one
// failed module fetch as it starts is enough to fail it; foot-host.js failHost is the same for this worker)
const BUILD_RETRY = [3000, 15000, 60000];
function buildFailed(why) {
  BWS.failed = String(why); BWS.fails = (BWS.fails || 0) + 1;
  const again = BUILD_RETRY[BWS.fails - 1];
  console.warn('[foot-worker] the build worker failed; this thread builds' + (again ? ' and tries again in ' + again / 1000 + ' s:' : ' from here:'), BWS.failed);
  BW?.terminate(); BW = null; bwReady = false; bwBusy = false;
  G?.handIn?.(null);
  if (again) setTimeout(() => { if (!BW) buildWorker(); }, again);
}
function buildWorker() {
  const want = G?.RENDER_TUNE.splitHand === 5;
  if (want === !!BW) return;
  if (!want) { BW.terminate(); BW = null; bwReady = false; bwBusy = false; G?.handIn?.(null); return; }
  if (!START) return;
  BW = new Worker(new URL('./foot-build-worker.js', import.meta.url), { type: 'module' });
  bwReady = false; bwBusy = false; bwSeq = -1;
  BWS.dpr = 0;   // a new build worker is told the pixel ratio again (paintOnce)
  BW.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'ready') { bwReady = true; askBuild(); }
    else if (m.type === 'note') { BWS.notes.push(m.at + ' ' + m.what); if (BWS.notes.length > 12) BWS.notes.splice(0, BWS.notes.length - 12); }
    else if (m.type === 'hand') {
      bwBusy = false;
      if (m.epoch !== bwEpoch) { BWS.stale = (BWS.stale || 0) + 1; askBuild(); return; }
      if (m.hand) {
        BWS.spots = m.spots || null; BWS.spotsAt = performance.now();
        BWS.lane = m.lane || null; BWS.hears = m.hears || null;
        BWS.hands++; BWS.ms += m.ms; if (m.ms > BWS.max) BWS.max = m.ms;
        BWS.busy = !!m.busy; BWS.handsSince = (BWS.handsSince || 0) + 1;
        // a hand that can't be drawn from (no frame `L`) is still taken in (windshield.js handIn); counted as empty, with why
        if (!m.L) { BWS.none++; BWS.why[m.why || '?'] = (BWS.why[m.why || '?'] || 0) + 1; }
        const tIn = performance.now();
        // `__footDropHand()` (a test's): this one hand is lost, as a bug would lose one; the next ones must recover
        if (BWS.dropNext) { BWS.dropNext = false; BWS.dropped = (BWS.dropped || 0) + 1; askBuild(); return; }
        G.handIn(m);
        if (m.L) handSeq = m.seq;
        if (m.first) (BWS.first || (BWS.first = [])).push({ ...m.first, landed: Math.round(tIn), take: Math.round(performance.now() - tIn) });
        // how many frames behind the page the hand's camera is as it lands (`__footBuild().lag`: the last 200)
        (BWS.lag || (BWS.lag = [])).push(seq - m.seq); if (BWS.lag.length > 200) BWS.lag.shift();
      }
      else { BWS.none++; BWS.why[m.why || '?'] = (BWS.why[m.why || '?'] || 0) + 1; }
      askBuild();
    }
    else if (m.type === 'failed') buildFailed(m.why);
  };
  BW.onerror = (e) => buildFailed(e.message || e);
  BW.postMessage({ type: 'start', W: START.W, H: START.H, dpr: START.dpr, store: START.store, tune: { ...G.RENDER_TUNE } });
  BW.postMessage({ type: 'flags', flags: FLAGS });
  BW.postMessage({ type: 'view', view: forBuild(view) });
}
// For a harness, the last view painted again now and read back as a JPEG data URL: as drawn from the build worker's
// hand (`__footShotNow`), and built here instead (`__footLocalShot`, which turns splitHand off on this thread)
async function shotNow() {
  drawn = -1; paintOnce();
  const bm = await createImageBitmap(canvas);
  const c = new OffscreenCanvas(bm.width, bm.height); c.getContext('2d').drawImage(bm, 0, 0);
  const b = await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
  return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });
}
self.__footShotNow = shotNow;
// the last frame's numbers from the world pass (gl/install.js glLastFrame), twice under two names for a harness's `ask`
const frameNums = () => { const f = GL?.glLastFrame?.() || {}; const o = {}; for (const k in f) { const v = f[k]; if (typeof v === 'number' || typeof v === 'boolean') o[k] = v; else if (v && typeof v === 'object' && !Array.isArray(v)) for (const j in v) if (typeof v[j] === 'number') o[k + '.' + j] = v[j]; } return o; };
self.__footStatsA = frameNums; self.__footStatsB = frameNums;
// for a harness started with the tune key `passCpuProbe`: this thread's CPU by GL pass, per frame painted (gl/core/timer.js __passCpu)
self.__footPassRead = () => { const C = globalThis.__passCpu || {}; const n = stats.n || 1; return { frames: n, mirrorWhy: globalThis.__mirrorWhy, perFrame: Object.entries(C).map(([k, v]) => [k, +(v.ms / n).toFixed(3), v.n]).sort((a, b) => b[1] - a[1]).slice(0, 40) }; };
// A harness's turn (glass-120.md "Inside a room, worker against page"): `frames` paints back to back from the
// camera as it stands, turned `step` degrees a frame, each timed on its own (cpu) and to a 1-pixel read (sync, which
// waits for the GPU to finish it). It yields between paints so the build worker's hands still land. The page's
// cadence (its rAF) never comes into it, so it holds wherever the pane is throttled.
self.__footBenchTurn = async ({ frames = 240, step = 0.375 } = {}) => {
  const fc = cam?.freeCam || view.freeCam;
  if (!cam || !fc) return { err: 'no camera yet' };
  const c0 = cam, cpu = [], sync = [], px = new Uint8Array(4);
  const gl = GL?.glLastFrame?.()?.canvas?.getContext?.('webgl2') || null;
  for (let i = 0; i < frames; i++) {
    cam = { ...c0, freeCam: { ...fc, yaw: (fc.yaw || 0) + i * step } };
    seq++; drawn = -1;
    const t0 = performance.now();
    paintOnce();
    const t1 = performance.now();
    if (gl) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    cpu.push(t1 - t0); sync.push(performance.now() - t0);
    await new Promise((r) => setTimeout(r, 0));
  }
  cam = c0; seq++; drawn = -1;
  const q = (a, p) => { const x = [...a].sort((m, n) => m - n); return +x[Math.min(x.length - 1, Math.floor(p * x.length))].toFixed(2); };
  const S = (a) => ({ p50: q(a, 0.5), p95: q(a, 0.95), p99: q(a, 0.99), max: q(a, 1), under83: +(a.filter((x) => x < 8.33).length / a.length).toFixed(2) });
  return { frames, W: box.w, H: box.h, gl: !!gl, cpu: S(cpu), sync: S(sync) };
};
self.__footLocalShot = async () => { G.RENDER_TUNE.splitHand = 0; G.handIn(null); drawn = -1; paintOnce(); drawn = -1; paintOnce(); return shotNow(); };
// BUILDING LESS WHILE THE EYE IS STILL (RENDER_TUNE.footStillMs). With the eye where it was at the last build's ask
// (EYE_STILL: within a hundredth of a tile and a tenth of a degree, in the same map window), the next build waits till
// footStillMs after the last one began. A moving eye, a Lite bake still loading or a fresh start asks at once, and so does
// a roof pad's lift on the move (glass/pad-lifts.js): its leaves and its platform are in the build, and went in steps.
// A vehicle pound's carousel is the same (glass/car-carousel.js).
const EYE_STILL = { at: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, wx: 0, wy: 0, timer: 0 };
function eyeStill(fc, wc) {
  const e = EYE_STILL;
  return !!fc && Math.abs(fc.x - e.x) < 0.01 && Math.abs(fc.y - e.y) < 0.01 && Math.abs((fc.z || 0) - e.z) < 0.01
    && Math.abs((fc.yaw || 0) - e.yaw) < 0.1 && Math.abs((fc.pitch || 0) - e.pitch) < 0.1 && (wc?.x ?? 0) === e.wx && (wc?.y ?? 0) === e.wy;
}
function askBuild() {
  if (!BW || !bwReady || bwBusy || seq === bwSeq || seq < 0) return;
  // one build while the programs compile (warmFirst): every hand's writes are kept till it's drawn, so more would only pile up
  if (warmTook == null && BWS.asks) return;
  const fc = (cam && cam.freeCam) || view.freeCam, wc = view.mapCenter, gap = G?.RENDER_TUNE.footStillMs || 0, now = performance.now();
  const lifting = gap > 0 && (!!view.padLifts?.some((e) => e && !e.own && Date.now() - e.t0 < e.ms) || !!G?.carouselTurning?.(view));
  if (gap > 0 && !BWS.busy && BWS.handsSince > 0 && eyeStill(fc, wc) && now - EYE_STILL.at < gap && !lifting) {
    // (paints ask again each frame; the timer is for a page that stops sending frames meanwhile)
    if (!EYE_STILL.timer) EYE_STILL.timer = setTimeout(() => { EYE_STILL.timer = 0; askBuild(); }, gap - (now - EYE_STILL.at) + 1);
    BWS.held = (BWS.held || 0) + 1;
    return;
  }
  if (fc) Object.assign(EYE_STILL, { x: fc.x, y: fc.y, z: fc.z || 0, yaw: fc.yaw || 0, pitch: fc.pitch || 0 });
  EYE_STILL.at = now; EYE_STILL.wx = wc?.x ?? 0; EYE_STILL.wy = wc?.y ?? 0;
  bwBusy = true; bwSeq = seq; BWS.asks++;
  // ⚠ WITH THE CAMERA. The page sends the eye in `cam` messages, apart from the view, and the build culls to it: a build
  // made from the view's eye alone culled to wherever the eye last was in a `frame`, and the brick block in front of you
  // on Marrow was left out of every hand (2026-12-13)
  // ⚠ AND WITH THE ROOM'S CROWD AS THIS THREAD DRAWS IT (roomPeopleNow), never the page's list. The page's went over with
  // every frame and was put right only at the next paint, so a build asked for in between (a hand landing) stood the
  // crowd's body beside somebody drawn close up, and the Cherry Pit's dancers flashed double (2026-12-16)
  BW.postMessage({ type: 'view', view: { roomPeople: roomPeopleNow() || null } });
  BW.postMessage({ type: 'build', seq, cam });
}
// a view on its way to the build worker, less the room's crowd, which goes with each build instead (askBuild), and less
// the rooms' live parts and the computers' pages: the build draws no rooms, and those are the heaviest things in a view
const NOT_BUILT = ['roomPeople', 'roomPeopleAll', 'roomFigs', 'roomLive', 'liveScr'];
function forBuild(v) {
  if (!NOT_BUILT.some((k) => k in v)) return v;
  const rest = { ...v };
  for (const k of NOT_BUILT) delete rest[k];
  return rest;
}

// Paint the newest camera, once. A frame with no new camera paints nothing: the page sends one a frame while
// the view is up, and a still page costs the worker nothing.
function loop(t) {
  if (!running) return;
  self.requestAnimationFrame(loop);
  paceTick(t);
  // paced, a frame is painted as its camera arrives on a slot (paintSoon), never at this thread's own refresh. But a view
  // put off (the programs, the first hand) is tried again here: the host may have sent only the one (warmInside)
  if (PACE.on && !putOff) return;
  paintOnce();
}

// ── EVEN FRAME PACING (RENDER_TUNE.footPace, glass-120.md "Even frame pacing") ──
// ⚠ AT ABOUT 60 PAINTS A SECOND ON A 120 TO 165 Hz SCREEN, FRAMES DON'T LAST THE SAME TIME. Painted as each camera arrived,
// a frame went up on whichever refresh it was ready for: at 144 Hz they alternated two and three refreshes (14 and 21 ms),
// and a steady turn juddered with the counter at 60. Paced, the worker paints the camera of every k-th refresh only, k the
// fewest refreshes its paints fit in, so every frame is on screen for the same k refreshes and a turn moves in equal steps.
// The refresh is this thread's own animation frames (`R`, the display's); a camera's slot is its page frame's time
// (`at`, foot-host.js sendView) in refreshes. Pacing holds only where it gives at least `footPaceFloor` frames a second
// (55): a paint too slow for an even 60 on this screen paints as before, as fast as it can. `footPaceK` fixes k (a test).
const PACE = { on: false, k: 1, R: 0, d: [], last: 0, lastAt: 0, want: false, over: [], under: 0, ms: [], reason: 'off' };
function paceTick(t) {
  const now = (self.performance.timeOrigin || 0) + (t ?? self.performance.now());
  if (PACE.last) { const d = now - PACE.last; if (d > 2 && d < 60) { PACE.d.push(d); if (PACE.d.length > 90) PACE.d.shift(); } }
  PACE.last = now;
  if (PACE.d.length < 20) return;
  const s = PACE.d.slice().sort((a, b) => a - b);
  // the 30th percentile: a refresh's length with the late frames left out
  PACE.R = s[Math.floor(s.length * 0.3)];
  paceChoose();
}
function paceChoose() {
  const T = G?.RENDER_TUNE;
  if (!T || !(T.footPace > 0) || !(PACE.R > 0)) { PACE.on = false; PACE.reason = 'off'; return; }
  const R = PACE.R, floor = T.footPaceFloor > 0 ? T.footPaceFloor : 55, max = T.footPaceMax > 0 ? T.footPaceMax : 4;
  let k = PACE.k;
  if (T.footPaceK > 0) k = T.footPaceK;
  else if (PACE.ms.length >= 8) {
    // the fewest refreshes five paints in six fit in, with 1.5 ms over for the GPU's hand-off: a lone slow paint (a build
    // taken, a room coming in) is late by a frame, and isn't worth halving every frame's rate for
    const s = PACE.ms.slice().sort((a, b) => a - b), p83 = s[Math.floor(s.length * 0.83)];
    let want = 1; while (want < max && want * R < p83 + 1.5) want++;
    if (want > k) k = want;
    // down only after a run of paints that would all have fitted (`under`), so k doesn't flicker
    else if (want < k) { if (++PACE.under > 90) { k = want; PACE.under = 0; } }
    else PACE.under = 0;
  }
  PACE.k = k;
  const fps = 1000 / (k * R);
  PACE.on = fps >= floor - 0.5;
  PACE.reason = PACE.on ? 'even' : 'too slow for an even ' + Math.round(floor);
}
// whether the camera of the page frame at `at` (absolute ms) is to be painted: k refreshes or more after the last painted
// one, counted from that one alone (a count from a fixed start drifts with any error in R). A camera late past its slot
// (the page missed a refresh) is painted, and the count starts again from it.
function paceWants(at) {
  if (!(at > 0)) return true;
  if (!PACE.on || !PACE.lastAt) { PACE.lastAt = at; return true; }
  const n = Math.round((at - PACE.lastAt) / PACE.R);
  if (n >= PACE.k || n < 0) { PACE.lastAt = at; return true; }
  return false;
}
self.__footPace = () => ({ on: PACE.on, k: PACE.k, hz: PACE.R ? +(1000 / PACE.R).toFixed(1) : 0, fps: PACE.R ? +(1000 / (PACE.k * PACE.R)).toFixed(1) : 0, reason: PACE.reason,
  paintP90: PACE.ms.length ? +PACE.ms.slice().sort((a, b) => a - b)[Math.floor(PACE.ms.length * 0.9)].toFixed(1) : 0 });
// ── THE HITCH LOG (tune key `hitchLog`, read with `__footHitch()`) ──
// Every frame this thread paints: the gap since the last paint began, its CPU, whether it took build hands and how
// many, whether it drew past the guard, how far the eye turned since the frame before (degrees), and its three
// costliest CPU passes (gl/core/timer.js `__passCpu`, which the log turns on). The summary is the gaps' spread and the
// worst frames with their causes: what a hitch was, from the frame that made it.
const HITCH = { on: false, rows: [], last: 0, head: null, C0: null };
function hitchBefore() {
  if (!HITCH.on) return;
  const C = globalThis.__passCpu || (globalThis.__passCpu = {});
  HITCH.C0 = {};
  for (const k in C) HITCH.C0[k] = C[k].ms;
  const R = G?.handRemote;
  HITCH.r0 = R ? [R.takes, R.past, R.local] : [0, 0, 0];
}
function hitchAfter(t0, ms) {
  if (!HITCH.on) return;
  const C = globalThis.__passCpu || {}, d = [];
  for (const k in C) { const v = C[k].ms - (HITCH.C0[k] || 0); if (v > 0.3) d.push([k, +v.toFixed(1)]); }
  d.sort((a, b) => b[1] - a[1]);
  const R = G?.handRemote, r1 = R ? [R.takes, R.past, R.local] : [0, 0, 0];
  let turn = 0;
  if (R && R.head != null) { if (HITCH.head != null) { let a = R.head - HITCH.head; a = Math.atan2(Math.sin(a), Math.cos(a)); turn = +(a * 180 / Math.PI).toFixed(2); } HITCH.head = R.head; }
  const gap = HITCH.last ? t0 - HITCH.last : 0;
  HITCH.last = t0;
  if (HITCH.rows.length < 20000) HITCH.rows.push([+gap.toFixed(1), +ms.toFixed(1), r1[0] - HITCH.r0[0], r1[1] - HITCH.r0[1], r1[2] - HITCH.r0[2], turn, d.slice(0, 4)]);
}
self.__footHitch = (opts = {}) => {
  // a bench's `ask` passes nothing: the tune's `hitchLast` stands in for opts.last
  if (opts.last == null && G?.RENDER_TUNE.hitchLast > 0) opts = { ...opts, last: G.RENDER_TUNE.hitchLast };
  const R = HITCH.rows.slice(opts.last > 0 ? -opts.last : 1), n = R.length;
  if (!n) return { frames: 0 };
  const g = R.map((r) => r[0]).sort((a, b) => a - b), c = R.map((r) => r[1]).sort((a, b) => a - b), q = (s, p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  const over = (t) => R.filter((r) => r[0] > t).length;
  // the slow frames' share that took a hand, drew past the guard, or were turning (over 1 degree a frame)
  const slow = R.filter((r) => r[0] > 25), share = (f) => slow.length ? +(slow.filter(f).length / slow.length).toFixed(2) : 0;
  const all = (f) => +(R.filter(f).length / n).toFixed(2);
  // how even the frames were: the gaps' spread about their median (ms), the judder a steady turn shows
  const med = q(g, 0.5), dev = Math.sqrt(R.reduce((a, r) => a + (r[0] - med) * (r[0] - med), 0) / n);
  const out = { frames: n, gap: { p5: q(g, 0.05), p50: med, p95: q(g, 0.95), p99: q(g, 0.99), max: g[n - 1], dev: +dev.toFixed(2), over20: over(20), over25: over(25), over33: over(33) },
    cpu: { p50: q(c, 0.5), p95: q(c, 0.95), p99: q(c, 0.99), max: c[n - 1] },
    slow: { n: slow.length, took: share((r) => r[2] > 0), past: share((r) => r[3] > 0), turning: share((r) => Math.abs(r[5]) > 1), local: share((r) => r[4] > 0) },
    all: { took: all((r) => r[2] > 0), past: all((r) => r[3] > 0), turning: all((r) => Math.abs(r[5]) > 1) },
    // [gap, cpu, hands taken, past, local, turn degrees, top CPU passes]
    worst: R.slice().sort((a, b) => b[0] - a[0]).slice(0, opts.worst || 25) };
  if (opts.clear) { HITCH.rows.length = 0; HITCH.last = 0; HITCH.head = null; }
  return out;
};
// ── THE METER'S LINE (tune key `workerTop`, set while the page's fps meter is up; fps-meter.js workerLine) ──
// About once a second: this thread's five costliest steps a frame since the last report (gl/core/timer.js `__passCpu`,
// which it turns on), its paint's own mean, and the count and last of the errors it has logged.
let figSaid = null;
const TOP = { at: 0, C0: {}, n: 0, ms: 0, ws: 0, errN: 0, err: '' };
{
  const ce = console.error.bind(console);
  console.error = (...a) => { TOP.errN++; try { TOP.err = a.map((x) => (x && x.message) || String(x)).join(' ').slice(0, 200); } catch { /* unprintable */ } ce(...a); };
  self.addEventListener('error', (e) => { TOP.errN++; TOP.err = String(e.message || e).slice(0, 200); });
  self.addEventListener('unhandledrejection', (e) => { TOP.errN++; TOP.err = String(e.reason?.message || e.reason).slice(0, 200); });
}
// The report's own state, for a console with no meter line: await __glassWorker.call('__footTopState')
// windshield's phase profile as it stands, every key (the meter's line shows the top ten): await __glassWorker.call('__footPerf')
// each build's solids as they were taken in (gl/solids.js take): `__footTakes(true)` starts the log, `__footTakes()` reads it
self.__footTakes = (on) => { if (on) { globalThis.__takeLog = []; return 'on'; } return globalThis.__takeLog || null; };
self.__footPerf = () => TOP.all || null;
self.__footDropHand = () => { BWS.dropNext = true; return true; };
self.__footTopState = () => ({ workerTop: G?.RENDER_TUNE.workerTop ?? null, want: !!TOP.want, at: Math.round(TOP.at), n: TOP.n, errN: TOP.errN, err: TOP.err,
  running, seq, drawn, now: Math.round(performance.now()), split: [G?.RENDER_TUNE.splitFrame ?? null, G?.RENDER_TUNE.splitHand ?? null, G?.RENDER_TUNE.footSplit ?? null],
  bw: BW ? (bwReady ? 'ready' : 'starting') : (BWS.failed ? 'failed: ' + String(BWS.failed).slice(0, 80) : 'none'), hands: BWS.hands, none: BWS.none, noneWhy: BWS.why });
function topReport(ms) {
  // asked for by the meter's own message (`meter`, foot-host.js), which no tune write can undo, or by the tune key
  if (!TOP.want && !(G?.RENDER_TUNE.workerTop > 0)) return;
  const C = globalThis.__passCpu || (globalThis.__passCpu = {});
  // what the tapes played since the last report (gl/stream-tape.js playTape): range writes (count, MB), whole writes, compactions
  const TS = globalThis.__tapeStat || (globalThis.__tapeStat = {});
  TOP.n++; TOP.ms += ms;
  const now = performance.now();
  if (!TOP.at) { TOP.at = now; for (const k in C) TOP.C0[k] = C[k].ms; TOP.n = 0; TOP.ms = 0; return; }
  if (now - TOP.at < 1000 || !TOP.n) return;
  const d = [];
  for (const k in C) { const v = (C[k].ms - (TOP.C0[k] || 0)) / TOP.n; if (v >= 0.1) d.push([k, +v.toFixed(1)]); TOP.C0[k] = C[k].ms; }
  d.sort((a, b) => b[1] - a[1]);
  const T0 = TOP.TS0 || {}, dt = (k) => (TS[k] || 0) - (T0[k] || 0);
  const tape = { 'a#': dt('a#'), aMB: +(dt('a') * 4 / 1048576).toFixed(1), 'w#': dt('w#'), wMB: +(dt('w') * 4 / 1048576).toFixed(1), 'c#': dt('c#') };
  TOP.TS0 = { ...TS };
  // the people this thread last drew (gl/street-hd.js streetHdStats: every actor record, and how many close up)
  const P = globalThis.__streetHD?.stats, people = P ? { all: P.people ?? 0, close: P.cand ?? 0, ready: !!P.ready, roomPosed: FIGS.posed, roomWaiting: FIGS.waiting } : null;
  // and how this thread's frames were made since the last report: redrawn from a hand, or built here and why
  // (windshield.js handRemote, __split; the build worker's BWS), so a slow paint on the meter says whether the split ran
  let split = null;
  try {
    const HR = G?.handRemote || {}, SP = globalThis.__split || { why: {} }, S0 = TOP.S0 || { hr: {}, sp: { why: {} }, bw: {} };
    // (`why`: why a frame was built here, windshield.js splitWhy; `past`: redraws drawn past their hand's guard anyway)
    const whyD = {};
    for (const k in SP.why || {}) { const v = SP.why[k] - ((S0.sp.why || {})[k] || 0); if (v > 0) whyD[k] = v; }
    const hand = (G?.RENDER_TUNE.splitHand || 0) === 5;
    split = { on: [G?.RENDER_TUNE.splitFrame || 0, G?.RENDER_TUNE.splitHand || 0], frames: TOP.n,
      redraws: hand ? (HR.redraws || 0) - (S0.hr.redraws || 0) : (SP.redraws || 0) - (S0.sp.redraws || 0),
      past: (HR.past || 0) - (S0.hr.past || 0),
      why: Object.entries(whyD).sort((a, b) => b[1] - a[1]).slice(0, 2),
      bw: BW ? (bwReady ? 'ready' : 'starting') : (BWS.failed ? 'failed: ' + String(BWS.failed).slice(0, 40) : 'none'),
      hands: BWS.hands - (S0.bw.hands || 0), none: BWS.none - (S0.bw.none || 0),
      // why the build worker's builds came back with no hand (foot-build-worker.js: its own splitKeep reasons)
      noneWhy: Object.entries(BWS.why || {}).sort((a, b) => b[1] - a[1]).slice(0, 2) };
    TOP.S0 = { hr: { ...HR, why: { ...(HR.why || {}) } }, sp: { ...SP, why: { ...(SP.why || {}) } }, bw: { hands: BWS.hands, none: BWS.none } };
  } catch (e) { split = { err: String(e && e.message || e).slice(0, 80) }; }
  // the paint by windshield's phases (inclusive, so a parent holds its children), and what came before windshield's paint
  let phases = null;
  try {
    if (G?.perfEnabled?.()) {
      const S = G.perfSnapshot();
      TOP.all = Object.entries(S.t).map(([k, v]) => [k, +(v / TOP.n).toFixed(2)]).sort((a, b) => b[1] - a[1]);
      phases = Object.entries(S.t).filter(([k]) => k !== 'frame').map(([k, v]) => [k, +(v / TOP.n).toFixed(1)]).filter((x) => x[1] >= 0.3).sort((a, b) => b[1] - a[1]).slice(0, 10);
      phases.unshift(['outside windshield', +((TOP.ms - TOP.ws) / TOP.n).toFixed(1)]);
      G.setWindshieldProfiler(true);
    } else if (TOP.want) G?.setWindshieldProfiler?.(true);
  } catch { phases = null; }
  self.postMessage({ type: 'top', top: [['paint', +(TOP.ms / TOP.n).toFixed(1)], ...d.slice(0, 5)], phases, tape, people, split, errN: TOP.errN, err: TOP.err });
  TOP.at = now; TOP.n = 0; TOP.ms = 0; TOP.ws = 0;
}
// ── THE ROOMS' LIVE PARTS (glass-120.md "Rooms on the worker", step 3) ──
// What the page's ticks hang on its rooms this frame (foot-host.js ROOM_LIVE), as it changes, by room key: kept here and
// written onto this thread's rooms before each paint, so a room made again (makeRooms) has them back at once.
const LIVE = new Map();   // room key -> { field: value or null }
let FLAGS = {};   // the page window's switches as last sent, for a build worker started later
const CATS = createCatStore(() => self.postMessage({ type: 'catLost' }));   // the cats' meshes, posed on the page (room-cats.js)
const PICS = createPicStore();   // the page's canvases as bitmaps (room-carry.js): walls' paint, a set's picture, a monitor
// what a room carries that isn't simply a field of it: its walls' paint and its set get their pictures put on them, and
// a mesh with pieces left out of it (freelook-view.js: a cup in your hand, a fridge's doors) is asked of the room itself
function putLive(r, k, v) {
  if (k === 'decals') { r.decals = PICS.decals(v); return; }
  if (k === 'screen') { r.screen = PICS.screen(v); return; }
  if (k === 'underExtra') { r.underExtra = PICS.under(v); return; }
  if (k === 'catLive') { r.catLive = v && GW ? CATS.live(v, GW.glRoomCats(ID)) : null; return; }
  if (k === 'hideLive') { if (r.hidNow !== v) { r.hidNow = v; r.hideMesh?.(v?.ids || null, v?.busy ?? null, v?.swinging ?? null); } return; }
  if (r[k] !== v) r[k] = v;
}
function liveMerge(d) {
  for (const key in d) {
    const cur = LIVE.get(key) || {};
    Object.assign(cur, d[key]);
    const r = rooms.get(key);
    if (r) for (const k in d[key]) putLive(r, k, d[key][k]);
    if (Object.values(cur).every((v) => v == null)) LIVE.delete(key); else LIVE.set(key, cur);
  }
}
function liveOnRooms() { for (const [key, f] of LIVE) { const r = rooms.get(key); if (r) for (const k in f) putLive(r, k, f[k]); } }
// the computers somebody's at (foot-host.js liveScreensOf), each page as its bitmap once that's in
let SCR = null;
function liveScreensIn(list) {
  if (!SCR) { if (SCR === null && list?.length) { SCR = false; import('../gl/room-screens.js').then((m) => { SCR = m; }, () => {}); } return; }
  SCR.takeLiveScreens((list || []).map(([k, id]) => { const p = PICS.get(id); return p ? [k, { canvas: p.bmp, ver: p.ver }] : null; }).filter(Boolean));
}
const screensDrawn = () => { if (!SCR) return null; const out = []; for (const [k, s] of SCR.liveScreens()) if (s.drawn) out.push(k); return out.length ? out : null; };

// ── THE ROOM'S CLOSE-UP PEOPLE (glass-120.md "Rooms on the worker", step 2) ──
// The page sends who's drawn close up in the room you're in as data (freelook-view.js owFigTick `figSend`, the view's
// `roomFigs`): their bodies, the time and the light. Here they're posed on this thread's own copy of the room, as the
// page poses them (gl/room-people.js roomFigRecs), and hung on it as `figLive` for gl/interiors.js. Only whoever's figure
// this thread has built is drawn; the rest are asked for (figure-ahead.js, its own builders) and come in as they land.
let RP = null, FA = null, PT = null, SLEEP = null, GW = null, figRoom = null;
let VATS = null;   // the vat hall's sleepers as the fluid lights them, put back on its 'vatLive' after the page's (paintOnce)
const FIGTOK = new Set();   // the crowd's tokens this thread draws close up, taken out of the room's crowd (roomPeopleNow)
const FIGS = { posed: 0, waiting: 0 };
function roomFigs(F) {
  VATS = null;
  if (!F || !(G?.RENDER_TUNE.footRoomFigs > 0)) { if (figRoom) { figRoom.figLive = null; figRoom = null; } FIGS.posed = FIGS.waiting = 0; FIGTOK.clear(); return; }
  if (!RP) { RP = 'loading'; Promise.all([import('../gl/room-people.js'), import('../figure-ahead.js'), import('../../../../shared/person-token.js'), import('../room-vat-sleepers.js')]).then(([a, b, c, d]) => { RP = a; FA = b; PT = c.token; SLEEP = d; }, () => { RP = null; }); }
  if (RP === 'loading') return;
  const r = rooms.get(F.key);
  if (figRoom && figRoom !== r) figRoom.figLive = null;
  figRoom = r || null;
  if (!r?.L) return;
  const ready = F.shown.filter((b) => RP.figureLooks(b).every((k) => FA.figureAhead(k)));
  FIGTOK.clear();
  // ⚠ TILL THE LAYER'S PROGRAMS ARE IN, only whoever the crowd has no body for is drawn (a vat's sleeper, you, NIGEL), by
  // the figure's stand-in, as the page has it (freelook-view.js owFigTick `lit`)
  const lit = !GW || GW.glRoomFiguresReady(ID);
  for (const b of RP.drawnClose(ready, lit)) if (b.id != null) FIGTOK.add(PT(b.id));   // (one body each: oneworld-people.js)
  const all = RP.roomFigRecs(r.L, ready, F.t, F.by);
  if (ready.some((b) => b.vat != null)) VATS = { r, bodies: all.map((q, i) => (q && ready[i].vat != null ? { id: ready[i].vat, ...SLEEP.sleeperCapsules(q.rows) } : null)).filter(Boolean) };
  const recs = lit ? all : all.filter((q, i) => q && !ready[i].crowd);
  FIGS.posed = recs.length; FIGS.waiting = F.shown.length - ready.length;
  r.figLive = recs.length ? { recs, lamps: F.lamps, amb: F.amb, chrome: null } : null;
}
self.__footRoomFigs = () => ({ ...FIGS, room: figRoom?.key || null });
// The room's crowd as this thread draws it: with the room's people posed here, everybody but whoever this thread draws
// close up (the page's own list leaves out whoever the page draws close up, who may not be built here yet)
const roomPeopleNow = () => (view.roomFigs && Array.isArray(view.roomPeopleAll) && RP && RP !== 'loading' ? view.roomPeopleAll.filter((q) => !FIGTOK.has(q.t)) : view.roomPeople);

// Is the street in, for the loading veil (foot-host.js footReady): drawn from a hand the build worker made with its bake
// all in, or, building here, with this thread's own bake all in. Until then the veil holds (to its 25 s cap).
function worldIn() {
  if (G?.RENDER_TUNE.splitHand === 5 && BW) return (BWS.handsSince || 0) > 0 && !BWS.busy;
  return !(LS && LS.liteBusy && LS.liteBusy());
}
const DPR_HOLD = 1500;   // ms a new pixel ratio holds here before the build worker is told it
// ── NO PAINT TILL THE PROGRAMS HAVE COMPILED (gl/core/program.js warmScenes) ──
// ⚠ ONE GPU PROCESS DRAWS EVERY PAGE, AND IT STOPS FOR WHOEVER WAITS. The first hand taken made the solids' layer, which asked
// for its program with a cold shader cache: the whole browser stood still for 34 s, this thread, the page painting the
// street meanwhile and the compositor with it. So the street's programs compile in a throwaway context first, polled,
// and the paint that follows finds them in the browser's cache. The build worker is asked for its first hand meanwhile.
const WARM_MAX_MS = 90000;
let warmT0 = 0, warmTook = null;
function warmFirst() {
  if (warmTook != null) return true;
  if (!warmT0) warmT0 = performance.now();
  if (!warmScenes(['glass']).ready() && performance.now() - warmT0 < WARM_MAX_MS) return false;
  warmTook = BWS.warmTook = Math.round(performance.now() - warmT0);
  return true;
}
// ── THE LAST WINDOW'S HAND, DRAWN ON (RENDER_TUNE.splitCarry, glass-120.md "Moving between hands") ──
// The server sends the map a window at a time, and walking far enough brings the next one, round a new middle. A hand is
// of the window it was built in, so the frame a new one arrived had no hand to draw, and this thread built the whole
// city itself: a stop of 190 ms and more. So the window before is kept, and till the first hand of the new one lands the
// frame is the old window's, with the eye (which the page gives off the middle of its window) moved to match.
let WIN = null, WIN_WAS = null;   // { map, mapCenter, skyline, acX, acY } of the window now, and the one before
function windowOf(v) {
  const c = v.mapCenter;
  if (!c) return;
  if (WIN && WIN.mapCenter.x === c.x && WIN.mapCenter.y === c.y) { WIN.map = v.map; WIN.skyline = v.skyline; return; }
  WIN_WAS = WIN;
  WIN = { map: v.map, mapCenter: { x: c.x, y: c.y }, skyline: v.skyline, acX: v.acX, acY: v.acY };
}
function oldWindow(eye) {
  if (!(G.RENDER_TUNE.splitCarry > 0) || !WIN_WAS || G.RENDER_TUNE.splitHand !== 5) return null;
  const h = G.handWindow?.(), c = view.mapCenter;
  if (!h || !c || (h.x === c.x && h.y === c.y) || h.x !== WIN_WAS.mapCenter.x || h.y !== WIN_WAS.mapCenter.y || !eye) return null;
  const dx = c.x - h.x, dy = c.y - h.y;
  // an eye well away from where that hand was built is a jump somewhere else, and the old street isn't what's there
  if (Math.hypot(eye.x + dx - h.ex, eye.y + dy - h.ey) > 2) return null;
  BWS.carried = (BWS.carried || 0) + 1;
  // (the vehicles come off the middle of the new window too)
  const contacts = view.contacts && view.contacts.map((q) => ({ ...q, dx: q.dx + dx, dy: q.dy + dy }));
  return { ...WIN_WAS, contacts, freeCam: { ...eye, x: eye.x + dx, y: eye.y + dy } };
}
// ── NO STREET BUILT HERE WHILE THE PAGE STILL HAS ONE UP (foot-host.js tellPrime) ──
// ⚠ THREE THREADS BUILT THE SAME CITY AT ONCE. Walking out of a room the page paints, the hand this thread held was
// dropped (the eye has moved), so its first frames built the whole street here, 694 and 2,691 ms, beside the build worker
// doing the same and the page painting it: 5 to 15 s at 5 to 20 fps before the worker took over (2026-12-16, in the game).
// So while it's priming, this thread only asks for the build and paints once its hand is in. A build worker that failed
// is gone (BW null) and this thread builds as before, as it does after PRIME_WAIT_MS with no hand.
const PRIME_WAIT_MS = 20000;
let putOff = false;   // the last view wasn't painted, only waited on
let priming = false, waitAt = 0;   // the host is priming; when this thread began to wait (after the programs, which can take longer than the cap)
function handFirst() {
  if (!(priming || firstHand()) || !BW || G.RENDER_TUNE.splitHand !== 5) return true;
  if (!waitAt) waitAt = performance.now();
  return (G.handDpr?.() > 0 && (afterSeq < 0 || handSeq > afterSeq)) || performance.now() - waitAt > PRIME_WAIT_MS;
}
// ⚠ THE BUILD WORKER'S SCENE GOES ON FROM WHERE IT WAS when the street comes back to it while the page still has it up. It
// was told to start afresh each time, so its first hand was the whole city again: 3 s beside the page's own painting, at
// every door out of a room the page paints (2026-12-16). Nothing had been lost: every hand it made is here, drawn or
// queued. So with the same size and a hand in hand, it's only asked for the next, and this thread waits for one built
// from a view sent since (`afterSeq`), never drawing the street from where you stood before. Anything else resets.
let afterSeq = -1, handSeq = -1;
// ⚠ NOR AT A LOGIN, WHERE THERE'S NO PAGE PICTURE BUT A LOADING SCREEN OVER IT ALL. Till the first hand this thread built
// its own street as the bake came in, 1.8 and then 6.8 s in one frame each, with the build worker's finished one queued
// behind them, so the screen stayed up 16 to 20 s in place of 7 to 9 (2026-12-17). `firstHand` waits for it likewise.
const firstHand = () => !BWS.hands;
const keepsChain = (m) => !!(m.prime && BW && bwReady && G?.RENDER_TUNE.splitHand === 5 && G.handDpr?.() > 0 && m.W === box.w && m.H === box.h && !m.canvas);
function paintOnce() {
  if (!running || !cam || seq === drawn) return;
  if (!warmFirst() || !handFirst()) { putOff = true; askBuild(); return; }
  putOff = false;
  drawn = seq;
  const t0 = performance.now();
  hitchBefore();
  try {
    const rk = view.roomKeys;
    // your body's look comes apart and only when it changes (foot-host.js paintFoot): put the kept one back on it
    // a lift's doors, on every room that has them, as the page has them this frame (freelook-view.js owLiftDoorTick
    // `owLiftArgs`), and shut when it says nothing (room-interiors.js liftDoorsOn)
    RI?.liftDoorsOn(rooms.values(), view.liftDoors);
    roomFigs(view.roomFigs);
    liveOnRooms();
    if (VATS?.r.vatLive) VATS.r.vatLive.bodies = VATS.bodies;
    liveScreensIn(view.liveScr);
    const me = view.self && view.selfO ? { ...view.self, o: view.selfO } : null;
    const rpNow = roomPeopleNow();   // (the build worker is told it with each build, askBuild)
    // a hand is drawn at the ratio it was built at (windshield.js handDpr), never refused for its size
    const hd = G.RENDER_TUNE.splitHand === 5 ? G.handDpr?.() : 0;
    const tWs = performance.now();
    gpuFrame(() => G.paintWindshield(ID, { ...view, ...cam, ...oldWindow((cam && cam.freeCam) || view.freeCam), self: me, roomPeople: rpNow, interiorRooms: rk ? rk.map((k) => rooms.get(k)).filter(Boolean) : null, forceDpr: hd || undefined }));
    TOP.ws += performance.now() - tWs;
    loopTest();
    stall();
    if (BW && G.handReset?.()) { bwEpoch++; BWS.resets = (BWS.resets || 0) + 1; BW.postMessage({ type: 'reset', epoch: bwEpoch }); }
    askBuild();
  } catch (err) {
    self.postMessage({ type: 'failed', why: String(err?.stack || err) });
    running = false;
    return;
  }
  const ms = performance.now() - t0;
  // the build worker builds at this thread's governor's ratio, told once it has held DPR_HOLD ms (windshield.js forceDpr)
  const want = G.lastWantDpr?.(), nowD = performance.now();
  if (BW && want > 0 && want !== BWS.dpr) {
    if (!BWS.dpr || (BWS.dprAt && nowD - BWS.dprAt > DPR_HOLD)) { BWS.dpr = want; BWS.dprAt = 0; BW.postMessage({ type: 'view', view: { forceDpr: want } }); }
    else if (!BWS.dprAt) BWS.dprAt = nowD;
  } else BWS.dprAt = 0;
  hitchAfter(t0, ms);
  // whether the close-up figure's programs are linked, and your own look built if you're in the view, said when it
  // changes: the shots of yourself wait on it
  // (freelook-view.js closeUpReady). Not on the meter's line, which is only sent while the meter's up.
  // `figWant` has it loaded with nobody near: asking is what starts it.
  const hs = globalThis.__streetHD?.stats;
  if (view.figWant && !hs?.ready) GW?.glRoomFiguresReady(ID);
  const fig = !!hs?.ready && hs.self !== false;
  if (fig !== figSaid) { figSaid = fig; self.postMessage({ type: 'figure', ready: fig }); }
  // a report that throws still reaches the meter, as its error, and never stops the frame
  try { topReport(ms); } catch (e) { try { TOP.errN++; TOP.err = 'meter report: ' + String(e && e.message || e).slice(0, 160); self.postMessage({ type: 'top', top: [['paint', +ms.toFixed(1)]], errN: TOP.errN, err: TOP.err }); } catch { /* nothing more to say */ } }
  PACE.ms.push(ms); if (PACE.ms.length > 30) PACE.ms.shift();
  stats.n++; stats.ms += ms; if (ms > stats.max) stats.max = ms;
  // this thread's first paints: when, how long, and whether a hand was there to draw (`__footBuild().own`)
  if (stats.n <= 12) (BWS.own || (BWS.own = [])).push([Math.round(t0), Math.round(ms), BWS.hands]);
  reportLosses();
  const drewGl = !!GL?.glLastFrame?.();
  if (checkErrors(t0, drewGl)) {
    errRun = 0;
    const watch = self.__glFeedback;
    let found = null;
    if (typeof watch === 'function') {
      watch(true);
      try { drawn = -1; const me = view.self && view.selfO ? { ...view.self, o: view.selfO } : null; G.paintWindshield(ID, { ...view, ...cam, self: me, interiorRooms: null }); loopTest(); } catch { /* reported below */ }
      found = watch(false);
    }
    const where = found?.length ? found.slice(0, 4).map((f) => f.pass + ' samples ' + f.uniform + ' from its own ' + f.attach + ' (' + f.n + 'x)').join('; ') : 'no feedback loop found; another refused call';
    self.postMessage({ type: 'failed', why: 'GL_INVALID_OPERATION on ' + ERR_RUNS + ' checks in a row: ' + where, feedback: found || [] });
    running = false;
    return;
  }
  // the matrix the rooms were drawn with, for what the page lays over them (gl/remote-vp.js)
  const at = view.roomKeys && GW ? GW.glInteriorVP(ID) : null;
  self.postMessage({ type: 'frame', ivp: at ? { vp: Array.from(at.vp), o: [at.o[0], at.o[1]] } : null, scr: screensDrawn(), foes: foeSpotsNow(), lane: laneNow(), hears: hearsNow(), sky: view.scopeLens ? G.skyNowOut() : null, seq: drawn, ms, gl: drewGl, alt: DRUG_LIVE.glAt >= t0 ? 1 : 0, ready: worldIn(), roomUp: view.insideKey && GW && GW.glInteriorUp(ID, view.insideKey) ? view.insideKey : null, pace: PACE.R ? [PACE.on ? PACE.k : 0, +(1000 / PACE.R).toFixed(0)] : null });
}

// The pedestrians out on a zebra where they were last drawn (windshield.js streetLanePeople), for the page's street
// cars to stop for: the build worker's, while it's the one drawing them, else this thread's own.
function laneNow() {
  return BW && BWS.spotsAt && performance.now() - BWS.spotsAt < 1500 ? BWS.lane || null : G.streetLanePeople();
}

// What only the paint knows of what's to be heard (windshield.js footHears), for the page to sound (foot-sound.js): the
// build worker's or this thread's, as above, and only when there's something new.
let hearsAt = 0;
function hearsNow() {
  const h = BW && BWS.spotsAt && performance.now() - BWS.spotsAt < 1500 ? BWS.hears : G.footHears();
  if (!h || h.at === hearsAt) return undefined;
  hearsAt = h.at;
  return h;
}

// Where the enemies were last drawn (windshield.js streetFoeSpots), for the page's tags and the fight overlay: the build
// worker's, while it's the one drawing them, else this thread's own.
function foeSpotsNow() {
  if (!view.foes?.length) return null;
  return BW && BWS.spots && performance.now() - BWS.spotsAt < 1500 ? BWS.spots : G.streetFoeSpots();
}

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'start') start(m).catch((err) => self.postMessage({ type: 'failed', why: String(err?.stack || err) }));
    else if (m.type === 'view') Object.assign(view, m.view);
    else if (m.type === 'cam') { cam = m.cam; seq = m.seq; run(); }
    // the street view's frame: the keys that changed since the last (foot-host.js sendView), the camera always among them
    else if (m.type === 'frame') { if (m.view.roomLive) { liveMerge(m.view.roomLive); delete m.view.roomLive; } Object.assign(view, m.view); windowOf(view); cam = {}; seq = m.seq; PACE.want = paceWants(m.at); if (BW) BW.postMessage({ type: 'view', view: forBuild(m.view) }); run(); paintSoon(); }
    // a fresh page canvas after the page painted a while (foot-host.js toWorker): a transferred canvas can't come back
    // (no canvas in it: the host's own-canvas mode, foot-host.js overlayFor, where this thread keeps the one it has)
    else if (m.type === 'canvas') { const kept = keepsChain(m); box.w = m.W; box.h = m.H; if (m.canvas) canvas = canvases[ID] = asElement(m.canvas, box); drawn = -1; errLeft = -1;
      if (START) { START.W = m.W; START.H = m.H; }
      // back from the page (a building, a cutscene): the build worker kept its scene through the stop, so it's told the
      // new size and a fresh epoch, and the hand it held is dropped, since the eye may have moved anywhere meanwhile.
      // Started here if it isn't running (it was never told to come back before 2026-12-15: every street after the
      // first building you walked out of was built on this thread every frame, 45 ms, "build worker none" on the meter)
      // (the chain of hands kept whole, it goes on from where it was: keepsChain)
      afterSeq = kept ? seq : -1;
      if (BW && !kept) { BW.postMessage({ type: 'resize', W: m.W, H: m.H }); bwEpoch++; BW.postMessage({ type: 'reset', epoch: bwEpoch }); bwBusy = false; }
      if (!kept) { G?.handIn?.(null); BWS.handsSince = 0; }
      buildWorker();
    }
    else if (m.type === 'resize') { box.w = m.W; box.h = m.H; drawn = -1; if (START) { START.W = m.W; START.H = m.H; } if (BW) BW.postMessage({ type: 'resize', W: m.W, H: m.H }); }
    else if (m.type === 'tune' && G) { if (m.tune && 'hitchLog' in m.tune) { HITCH.on = !!m.tune.hitchLog; if (HITCH.on) globalThis.__passCpu = globalThis.__passCpu || {}; HITCH.rows.length = 0; HITCH.last = 0; HITCH.head = null; }
      Object.assign(G.RENDER_TUNE, m.tune); applySplit(); drawn = -1; if (BW) BW.postMessage({ type: 'tune', tune: m.tune }); buildWorker(); }
    // the page takes the view back: this thread stops painting, but its build worker is kept (RENDER_TUNE.keepBuild; 0 ends it, as before),
    // idle, so walking back out isn't another first build of seconds while this thread builds every frame itself
    // the meter also turns on windshield's own phase profiler here (silent: this thread never runs its perfTick table),
    // so its report can say where a paint goes beyond the GL steps (`phases`)
    else if (m.type === 'meter') { TOP.want = !!m.on; try { G?.setWindshieldProfiler?.(TOP.want); } catch { /* not loaded yet */ } }
    else if (m.type === 'stop') { running = false; if (BW && !(G?.RENDER_TUNE.keepBuild !== 0)) { BW.terminate(); BW = null; bwReady = false; bwBusy = false; } }
    else if (m.type === 'prime') { priming = !!m.on; waitAt = 0; }
    else if (m.type === 'rooms') makeRooms(m.list);
    else if (m.type === 'pic') { PICS.take(m); if (m.ack) self.postMessage({ type: 'picGot', id: m.id }); }
    // the page window's own switches (foot-host.js WINDOW_FLAGS), here and in the build worker
    else if (m.type === 'flags') { FLAGS = { ...FLAGS, ...m.flags }; Object.assign(self, m.flags); drawn = -1; if (BW) BW.postMessage({ type: 'flags', flags: m.flags }); }
    else if (m.type === 'picDrop') PICS.drop(m.ids);
    else if (m.type === 'cat') CATS.take(m.id, m.m);
    else if (m.type === 'catDrop') CATS.drop(m.id);
    // a WARDEN pole's alarm (foot-host.js footWardenAlarm): drawn here, heard on the page
    // (with the build on a third thread, RENDER_TUNE.splitHand 5, that thread poses the poles, so it's told too)
    else if (m.type === 'warden') { if (BW) BW.postMessage(m); import('../warden-alarms.js').then((W) => { W.wardenAlarm(m.msg, { sound: false }); drawn = -1; }).catch(() => {}); }
    // a ship's new orders (foot-host.js footShipKnot), to this thread's own ships.js and the build worker's
    else if (m.type === 'ship') { if (BW) BW.postMessage(m); import('./ships.js').then((S) => { S.takeKnot(m.kn, m.at); drawn = -1; }).catch(() => {}); }
    // what the GL pass decided and drew on its last frame (windshield.js glDecision, gl/install.js glLastFrame)
    else if (m.type === 'debug') {
      const lf = GL?.glLastFrame?.() || null;
      const plain = (o) => { try { return JSON.parse(JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) && v.constructor && v.constructor !== Object ? undefined : v))); } catch { return String(o); } };
      import('../actor3d.js').then((A) => self.postMessage({ type: 'debug', id: m.id, decision: plain(G?.glDecision?.()), last: plain(lf), tune: { gl: G?.RENDER_TUNE.gl, glassLite: G?.RENDER_TUNE.glassLite, glTransfer: G?.RENDER_TUNE.glTransfer, actorMesh: G?.RENDER_TUNE.actorMesh }, W: canvas?.width, H: canvas?.height,
        actorBake: !!A.actorBakeReady(), self: !!(view.self && view.selfO), selfFp: view.self?.fp ?? null, liftLeaves: [...rooms.values()].filter((r) => r.liftDoorExtra).length, rooms: rooms.size, worker: typeof Worker, image: typeof Image }));
    }
    // for __footPerf: the paint's time here, summed since the last ask
    else if (m.type === 'lose') {
      const ext = GLS.map((r) => r.deref()).filter((c) => c && !c.isContextLost()).map((c) => c.getExtension('WEBGL_lose_context')).filter(Boolean);
      for (const x of ext) x.loseContext();
      setTimeout(() => { for (const x of ext) try { x.restoreContext(); } catch { /* already back */ } }, m.ms ?? 500);
      self.postMessage({ type: 'losing', id: m.id, n: ext.length });
    }
    else if (m.type === 'stats') { self.postMessage({ type: 'stats', id: m.id, n: stats.n, ms: stats.n ? stats.ms / stats.n : 0, max: stats.max }); Object.assign(stats, { n: 0, ms: 0, max: 0 }); }
    // the console's window.__* tools, which live on this thread's `self` (glass-worker.md, "The tools")
    else if (m.type === 'call') {
      Promise.resolve().then(() => { const f = self[m.name]; return typeof f === 'function' ? f(...(m.args || [])) : f; })
        .then((value) => { try { self.postMessage({ type: 'called', id: m.id, value }); } catch { self.postMessage({ type: 'called', id: m.id, value: plainOf(value) }); } })
        .catch((err) => self.postMessage({ type: 'called', id: m.id, error: String(err?.message || err) }));
    }
    // what was last painted, for a reader that needs the pixels (a fight's freeze frame, a harness)
    // (a copy that can't be made, a canvas of no size between swaps, is answered with none, so the page asks again)
    else if (m.type === 'grab' && canvas) createImageBitmap(canvas).then((bitmap) => self.postMessage({ type: 'grabbed', id: m.id, bitmap }, [bitmap]), () => self.postMessage({ type: 'grabbed', id: m.id, bitmap: null }));
  } catch (err) { self.postMessage({ type: 'failed', why: String(err?.stack || err) }); }
};
