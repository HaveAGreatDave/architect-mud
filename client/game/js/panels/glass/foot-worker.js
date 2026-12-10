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
// canvas { canvas, W, H }, rooms { list }, resize { W, H }, tune { …keys }, stop, call { id, name, args }, grab { id }, stats, debug.
// (view and cam, the harness's older pair, still work.)
// Messages out: ready, frame { seq, ms, stats }, failed { why }, lost, restored, called { id, value, error },
// grabbed { id, bitmap }.

import { aPage, asElement } from './fake-page.js';

const ID = 'gl-foot-canvas';

let G = null, GL = null, canvas = null, view = {}, cam = null, seq = -1, drawn = -1, running = false;
const box = { w: 1, h: 1 };
const canvases = {};
let RI = null, roomSrc = null, rooms = new Map();   // room-interiors.js, the last `rooms` list, and the rooms made from it by key   // the fake page's elements by id (fake-page.js aPage): the street canvas, swapped on `canvas`   // the page canvas's CSS size (fake-page.js asElement); the renderer sizes the backing store
const stats = { n: 0, ms: 0, max: 0 };

async function start(m) {
  box.w = m.W; box.h = m.H;
  canvas = canvases[ID] = asElement(m.canvas, box);
  aPage(canvases, m.store || {});
  self.devicePixelRatio = m.dpr || 1;
  G = await import('../windshield.js');
  GL = await import('../gl/install.js');
  await GL.installGL?.();
  if (m.tune) Object.assign(G.RENDER_TUNE, m.tune);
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
  if (soon || !running || G?.RENDER_TUNE.footPaintNow === 0) return;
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

// Paint the newest camera, once. A frame with no new camera paints nothing: the page sends one a frame while
// the view is up, and a still page costs the worker nothing.
function loop() {
  if (!running) return;
  self.requestAnimationFrame(loop);
  paintOnce();
}
function paintOnce() {
  if (!running || !cam || seq === drawn) return;
  drawn = seq;
  const t0 = performance.now();
  try {
    const rk = view.roomKeys;
    // your body's look comes apart and only when it changes (foot-host.js paintFoot): put the kept one back on it
    // a lift's doors as the page has them this frame (freelook-view.js owLiftTick `owLiftArgs`): a number for a car's,
    // { to: k } for a landing's; null while they're all shut and stay so, as the rooms were made
    if (view.liftDoors) for (const key in view.liftDoors) rooms.get(key)?.liftDoors?.(view.liftDoors[key]);
    const me = view.self && view.selfO ? { ...view.self, o: view.selfO } : null;
    G.paintWindshield(ID, { ...view, ...cam, self: me, interiorRooms: rk ? rk.map((k) => rooms.get(k)).filter(Boolean) : null });
    stall();
  } catch (err) {
    self.postMessage({ type: 'failed', why: String(err?.stack || err) });
    running = false;
    return;
  }
  const ms = performance.now() - t0;
  stats.n++; stats.ms += ms; if (ms > stats.max) stats.max = ms;
  reportLosses();
  self.postMessage({ type: 'frame', seq: drawn, ms, gl: !!GL?.glLastFrame?.() });
}

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'start') start(m).catch((err) => self.postMessage({ type: 'failed', why: String(err?.stack || err) }));
    else if (m.type === 'view') Object.assign(view, m.view);
    else if (m.type === 'cam') { cam = m.cam; seq = m.seq; run(); }
    // the street view's frame: the keys that changed since the last (foot-host.js sendView), the camera always among them
    else if (m.type === 'frame') { Object.assign(view, m.view); cam = {}; seq = m.seq; run(); paintSoon(); }
    // a fresh page canvas after the page painted a while (foot-host.js toWorker): a transferred canvas can't come back
    else if (m.type === 'canvas') { box.w = m.W; box.h = m.H; canvas = canvases[ID] = asElement(m.canvas, box); drawn = -1; }
    else if (m.type === 'resize') { box.w = m.W; box.h = m.H; drawn = -1; }
    else if (m.type === 'tune' && G) { Object.assign(G.RENDER_TUNE, m.tune); drawn = -1; }
    else if (m.type === 'stop') running = false;
    else if (m.type === 'rooms') makeRooms(m.list);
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
    else if (m.type === 'grab' && canvas) createImageBitmap(canvas).then((bitmap) => self.postMessage({ type: 'grabbed', id: m.id, bitmap }, [bitmap]));
  } catch (err) { self.postMessage({ type: 'failed', why: String(err?.stack || err) }); }
};
