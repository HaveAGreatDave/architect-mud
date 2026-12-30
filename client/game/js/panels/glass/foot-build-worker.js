// THE STREET'S BUILD ON A THREAD OF ITS OWN (docs/proposals/glass-120.md phase 5 step 5). Started by the foot worker
// (foot-worker.js) when RENDER_TUNE.splitHand is 5, and fed what it's fed: the page's view, its tune and the canvas's
// size. Asked for a build, it paints one frame here with splitHand 4, which runs the GL world pass on a packing GL only
// (gl/world.js glWorldPass) and keeps its hand, and posts that hand and the build's frame (windshield.js handOut) back.
// The foot worker draws every frame from the last hand it has, with its own newest camera.
//
// ⚠ THE 2-D FRAME IS STILL PAINTED HERE, on a canvas nobody sees: the build is windshield's whole paint, and only its
// GL world pass is made into a hand. What that costs is the build's to pay, off the drawing thread.
// ⚠ THE HAND IS COPIED, NOT TRANSFERRED. Its typed arrays are often ones the build keeps (a stream's drain, the flocks'
// height map), and a transferred buffer is gone from this side. Its images go as ImageBitmaps, which are transferred.
//
// Messages in: start { W, H, dpr, store, tune }, view { …keys }, resize { W, H }, tune { …keys }, build { seq, cam },
// reset { epoch }, stop.
// Messages out: ready, hand { seq, hand, L, images, ms }, failed { why }.

import { aPage, asElement } from './fake-page.js';

const ID = 'gl-foot-canvas';
let G = null, view = {}, cam = {}, ready = false, busy = false, want = -1, builds = 0, epoch = 0;
const box = { w: 1, h: 1, dpr: 1 };
const canvases = {};
// where it's got to, for the foot worker's __footBuild
const note = (what) => self.postMessage({ type: 'note', what, at: Math.round(performance.now()) });

function sized() {
  const c = canvases[ID];
  const w = Math.max(1, Math.round(box.w * box.dpr)), h = Math.max(1, Math.round(box.h * box.dpr));
  if (c && (c.width !== w || c.height !== h)) { c.width = w; c.height = h; }
}
async function start(m) {
  box.w = m.W; box.h = m.H; box.dpr = m.dpr || 1;
  self.devicePixelRatio = box.dpr;
  canvases[ID] = asElement(new OffscreenCanvas(Math.max(1, Math.round(m.W * box.dpr)), Math.max(1, Math.round(m.H * box.dpr))), box);
  aPage(canvases, m.store || {});
  note('importing');
  self.__packThread = true;   // nothing here reaches a GPU: gl/park-trees.js keeps its trees' counts and not their vertices
  // ⚠ NO BIRDS TILL THE FIRST WHOLE CITY HAS GONE OVER. A bird of prey's perch is picked from the shape of every building
  // round it, 1.3 s of the 5 s build the loading screen waits on (2026-12-17). They come with the next build.
  self.__coldBuild = true;
  // this thread never draws anybody, so its crowd's bake is their heights and clips alone (actor3d.js ACTOR_BAKE)
  (await import('../actor3d.js')).ACTOR_BAKE.light = true;
  G = await import('../windshield.js');
  const GL = await import('../gl/install.js');
  await GL.installGL?.();
  if (m.tune) Object.assign(G.RENDER_TUNE, m.tune);
  // a build every frame, made into a hand and never drawn here
  Object.assign(G.RENDER_TUNE, { splitFrame: 1, splitHand: 4 });
  ready = true;
  note('ready');
  self.postMessage({ type: 'ready' });
  if (want >= 0) build();
}

async function build() {
  if (!ready || busy || want < 0) return;
  const seq = want, ep = epoch;
  want = -1;
  busy = true;
  const t0 = performance.now();
  try {
    const me = view.self && view.selfO ? { ...view.self, o: view.selfO } : null;
    note('painting ' + seq);
    // the first builds' stages and profile (`__footBuild().first`): what a cold build spends its time on
    const prof = builds < 3 && typeof G.setWindshieldProfiler === 'function';
    if (prof) { G.setWindshieldProfiler(true, { arms: true }); globalThis.__passCpu = {}; }
    G.paintWindshield(ID, { ...view, ...cam, self: me, interiorRooms: null });
    const tPaint = performance.now();
    let first = null;
    if (prof) {
      const S = G.perfSnapshot(), top = (o, f, n) => Object.entries(o).map(([k, v]) => [k, +f(v).toFixed(1)]).sort((a, b) => b[1] - a[1]).slice(0, n);
      first = { at: Math.round(t0), paint: Math.round(tPaint - t0), t: top(S.t, (v) => v, 30), arm: top(S.arm, (v) => v.ms, 20), n: S.n,
        // and the GL pass by its steps (gl/core/timer.js __passCpu: each pass's own CPU)
        gl: top(globalThis.__passCpu || {}, (v) => (typeof v === 'number' ? v : v?.ms ?? v?.t ?? 0), 16) };
      globalThis.__passCpu = null;
      try { const LS = await import('../gl/lite.js'); const st = LS.liteStats(); first.lite = { chunks: st.chunks, tiles: st.tiles, faceHits: st.faceHits, faceMisses: st.faceMisses, failed: st.failed, index: st.index, missKeys: st.missKeys.slice(0, 3) }; } catch (e) { first.lite = String(e); }
      G.setWindshieldProfiler(false);
    }
    const out = G.handOut();
    if (first) first.hand = Math.round(performance.now() - tPaint);
    const HS = (await import('../gl/world.js')).handStats;
    // where this build drew the enemies: it's the only thread that does (foot-worker.js passes them to the page)
    const spots = view.foes?.length ? G.streetFoeSpots() : null;
    // and the pedestrians it drew out on a zebra, for the street cars to stop for (sky-feed.js setLanePeople)
    const lane = G.streetLanePeople(), hears = G.footHears();
    note('painted ' + seq + (out ? ' with a hand' : ' with no hand') + ' in ' + Math.round(performance.now() - t0) + ' ms (world ' + Math.round(HS.buildMs || 0) + ', plain ' + Math.round(HS.plainMs || 0) + ')');
    builds++;
    // `busy`: this thread's Lite was still fetching when it built, so the hand may hold buildings back (foot-host footReady)
    let busy = false; try { busy = (await import('../gl/lite.js')).liteBusy(); } catch { /* no bake */ }
    if (!out) { self.postMessage({ type: 'hand', seq, epoch: ep, busy, hand: null, why: Object.keys(globalThis.__split?.why || {}).join(', ') || 'no hand', ms: performance.now() - t0 }); return; }
    // the images go as bitmaps, in the transfer list, and so do the arrays the hand gives away (gl/stream-tape.js handGives)
    const tImg = performance.now();
    const images = await Promise.all(out.imgs.map((im) => (typeof ImageBitmap === 'function' && im instanceof ImageBitmap ? im : createImageBitmap(im))));
    if (first) { first.images = out.imgs.length; first.img = Math.round(performance.now() - tImg); }
    // RENDER_TUNE.handTestNoL N (a test's): every Nth hand goes as one that can't be drawn from, as an unkept build's does
    if (G.RENDER_TUNE.handTestNoL > 0 && builds % G.RENDER_TUNE.handTestNoL === 0) out.L = null;
    if (!busy) self.__coldBuild = false;
    self.postMessage({ type: 'hand', seq, epoch: ep, busy, hand: out.plain, L: out.L, why: out.L ? undefined : Object.keys(globalThis.__split?.why || {}).join(', ') || 'no frame', images, stay: out.stay, spots, lane, hears, ms: performance.now() - t0, first }, [...images, ...(G.RENDER_TUNE.handMove === 0 ? [] : out.bufs || [])]);
  } catch (err) {
    self.postMessage({ type: 'failed', why: String(err?.stack || err) });
  } finally {
    busy = false;
    if (want >= 0) setTimeout(build, 0);
  }
}

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'start') start(m).catch((err) => self.postMessage({ type: 'failed', why: String(err?.stack || err) }));
    else if (m.type === 'view') Object.assign(view, m.view);
    else if (m.type === 'resize') { box.w = m.W; box.h = m.H; if (m.dpr) box.dpr = m.dpr; sized(); }
    // (a view's keys arrive as the page changes them; a build reads them all)
    else if (m.type === 'tune' && G) { Object.assign(G.RENDER_TUNE, m.tune, { splitFrame: 1, splitHand: 4 }); }
    else if (m.type === 'flags') Object.assign(self, m.flags);   // the page window's switches (foot-host.js WINDOW_FLAGS)
    else if (m.type === 'build') { want = m.seq; cam = m.cam || {}; build(); }
    // a fresh start: the next hand is a whole one (gl/world.js handResetScenes), stamped with the new epoch
    else if (m.type === 'reset') { epoch = m.epoch; import('../gl/world.js').then((W) => W.handResetScenes()); }
    else if (m.type === 'stop') ready = false;
    // a WARDEN pole's alarm (foot-host.js footWardenAlarm, through the foot worker): the build poses the poles
    else if (m.type === 'ship') import('./ships.js').then((S) => S.takeKnot(m.kn, m.at)).catch(() => {});   // a ship's new orders (foot-worker.js)
    else if (m.type === 'warden') import('../warden-alarms.js').then((W) => W.wardenAlarm(m.msg, { sound: false })).catch(() => {});
  } catch (err) { self.postMessage({ type: 'failed', why: String(err?.stack || err) }); }
};
