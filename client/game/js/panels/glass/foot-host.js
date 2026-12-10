// THE STREET ON FOOT, PAINTED BY THE WORKER OR THE PAGE (docs/proposals/glass-worker.md, phase 1). freelook-view.js
// calls paintFoot where it called paintWindshield; this decides, frame by frame, which thread paints.
//
// On by default (RENDER_TUNE.footWorker 1); 0 keeps the street on the page. With it on, the worker paints only the plain street:
// on foot, outside, under the walker's own camera, with no stars chart up. Anything
// else goes back to the page, because what it needs can't be posted yet (glass-worker.md, "The blocker").
//
// ⚠ THE ROOMS THROUGH STREET DOORS are made again in the worker from plain data (see paintFoot), lit as they were
// when last made; a lift's doors are drawn shut there. Your own body goes as its record, its look sent apart (see
// paintFoot).
// ⚠ AND THE PAGE'S COPY OF THE RENDERER STOPS SEEING FRAMES, so whatever reads the last paint on the page (picking a
// person on screen, `project`, a fight's reel) reads a stale frame while the worker paints. Step 6.
//
// ⚠ A TRANSFERRED CANVAS CAN'T COME BACK. Each change of thread puts a fresh <canvas> (a clone of the element: its id,
// classes and style) in the view: the worker gets the new one by `canvas`, or the page paints on it. The worker
// stays warm while the page paints; the page's GL scene is released while the worker does (disposeWindshield), so it
// builds again, cold, the first page frame after.

import { paintWindshield, disposeWindshield, RENDER_TUNE, GL_TIER } from '../windshield-lazy.js';

const HOSTS = new Map();   // view id → { w (Worker), ready, on, sent (key → last value sent), drop (keys that can't be posted), W, H, seq, failed }

// Whether this browser can paint GLASS in a worker at all: OffscreenCanvas with WebGL2, and a canvas that can hand
// its control over. Asked once.
let CAN = null;
function canWorker() {
  if (CAN !== null) return CAN;
  CAN = false;
  try {
    if (typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function' || typeof HTMLCanvasElement === 'undefined'
      || typeof HTMLCanvasElement.prototype.transferControlToOffscreen !== 'function') return CAN;
    const g = new OffscreenCanvas(1, 1).getContext('webgl2');
    CAN = !!g;
    g?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { CAN = false; }
  return CAN;
}

// Whether this frame can be the worker's. Every camera that isn't the walker's own, the chart, and your body drawn
// in first person keep the page.
export function footWorkerWanted(st) {
  if (!(RENDER_TUNE.footWorker > 0) || GL_TIER === 'phone' || !canWorker()) return false;
  if (!st.foot || st.inside || st.warm || st.chartOn) return false;
  if (st.photoCam || st.sceneNow || st.film || st.filmWant || st.fightShot || st.drainShot || st.sprayShot || st.packCam
    || st.extView || st.cineNow || st.owArrange || st.owMorph) return false;
  const h = HOSTS.get(st.id);
  return !(h && h.failed);
}

// A fresh canvas in the old one's place, the same element as far as the page's CSS and lookups go.
function freshCanvas(id) {
  const old = document.getElementById(id);
  if (!old) return null;
  const nc = old.cloneNode(false);
  old.replaceWith(nc);
  return nc;
}

function startHost(st) {
  const h = { w: null, ready: false, on: false, sent: new Map(), drop: new Set(), W: 0, H: 0, seq: 0, failed: null, ms: 0, n: 0, list: [], sentAt: new Map(), lat: [] };
  HOSTS.set(st.id, h);
  const w = new Worker(new URL('./foot-worker.js', import.meta.url), { type: 'module' });
  h.w = w;
  w.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'ready') { h.ready = true; forwardTools(m.tools || []); }
    else if (m.type === 'frame') {
      h.n++; h.ms += m.ms; if (h.list.length < 4096) h.list.push(m.ms);
      // INPUT LATENCY: from the page posting this view (its camera) to the worker saying it's painted. The compositor
      // shows it at its next commit after that, which this can't see.
      const at = h.sentAt.get(m.seq);
      if (at != null && h.lat.length < 4096) h.lat.push(performance.now() - at);
      for (const k of h.sentAt.keys()) { if (k > m.seq) break; h.sentAt.delete(k); }
    }
    // the GPU dropped the worker's context: its GL pass holds the last frame and rebuilds (foot-worker.js), so this is
    // only kept for the console, as the page's own losses are on window.__glLosses
    else if (m.type === 'lost') { (h.losses ||= []).push(m.what); console.warn('[foot-worker] lost the WebGL context; it rebuilds', m.what); }
    else if (m.type === 'grabbed') { h.grabbing = false; if (m.id === h.grabId) shown(h, m.bitmap); else m.bitmap?.close?.(); }
    else if (m.type === 'failed') { h.failed = m.why; console.error('[foot-worker] painting failed; the page paints again:', m.why); }
  };
  w.onerror = (e) => { h.failed = String(e.message || e); console.error('[foot-worker] the worker died; the page paints again:', h.failed); };
  return h;
}

// The saved settings the renderer reads off localStorage, for the worker's page (fake-page.js).
const STORE_KEYS = ['architect_gl_tier', 'architect.benchTune'];
function storeSnapshot() {
  const out = {};
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (STORE_KEYS.includes(k) || /^ws|navmarks|cloud/i.test(k)) out[k] = localStorage.getItem(k); } } catch { /* private mode */ }
  return out;
}

// The RENDER_TUNE keys that hold plain values, for the worker's copy.
function tuneSnapshot() {
  const out = {};
  for (const [k, v] of Object.entries(RENDER_TUNE)) if (v === null || typeof v !== 'object' && typeof v !== 'function') out[k] = v;
  return out;
}

// Hand the view's canvas to the worker (a fresh one each time), and start it on the first.
function toWorker(st) {
  let h = HOSTS.get(st.id);
  const cv = freshCanvas(st.id);
  if (!cv) return null;
  const W = cv.clientWidth || 1, H = cv.clientHeight || 1;
  const off = cv.transferControlToOffscreen();
  // the page's GL scene goes: the worker holds the city's GPU memory now
  try { disposeWindshield(st.id); } catch { /* best effort */ }
  if (!h) {
    h = startHost(st);
    h.tuneSent = tuneSnapshot();
    h.w.postMessage({ type: 'start', canvas: off, W, H, dpr: window.devicePixelRatio || 1, store: storeSnapshot(), tune: h.tuneSent }, [off]);
  } else {
    h.w.postMessage({ type: 'canvas', canvas: off, W, H }, [off]);
    h.sent.clear();   // send the whole view again: the worker may have missed nothing, but a full frame is cheap once
    h.roomVer = null;   // and the rooms, which may have changed while the page painted
  }
  h.W = W; h.H = H; h.on = true;
  return h;
}

// Back to the page: the worker stops painting and keeps warm; the page gets a canvas it can draw on.
function toPage(st) {
  const h = HOSTS.get(st.id);
  if (!h || !h.on) return;
  h.on = false;
  try { h.w.postMessage({ type: 'stop' }); } catch { /* gone */ }
  freshCanvas(st.id);
}

// Send what changed since the last frame. Keys whose value is the same object as last frame (the map window, the
// crowd, the roads) aren't sent again; the camera is new every frame, so it always is. A key that can't be posted
// is dropped for good and said once.
function sendView(h, view) {
  const out = {};
  for (const k in view) {
    if (h.drop.has(k)) continue;
    const v = view[k];
    if (h.sent.has(k) && h.sent.get(k) === v) continue;
    out[k] = v;
  }
  try {
    h.w.postMessage({ type: 'frame', seq: ++h.seq, view: out });
    h.sentAt.set(h.seq, performance.now());
  } catch {
    for (const k in out) {
      try { structuredClone(out[k]); } catch { h.drop.add(k); delete out[k]; console.warn('[foot-worker] view key ' + k + " can't be posted; the worker paints without it"); }
    }
    h.w.postMessage({ type: 'frame', seq: ++h.seq, view: out });
    h.sentAt.set(h.seq, performance.now());
  }
  for (const k in out) h.sent.set(k, out[k]);
}

// RENDER_TUNE WRITES ON THE PAGE reach the worker's copy: the settings screen, __setGfx, __wsTune and the console all
// write the page's object, so every TUNE_MS the plain values are compared with what was sent and the changed ones go.
// (About 400 keys, a few microseconds; an object-valued key never goes, as at start.)
const TUNE_MS = 250;
function syncTune(h, now = performance.now()) {
  if (now - (h.tuneAt || 0) < TUNE_MS) return;
  h.tuneAt = now;
  const cur = tuneSnapshot(), last = h.tuneSent || {}, out = {};
  let any = false;
  for (const k in cur) if (cur[k] !== last[k]) { out[k] = cur[k]; any = true; }
  if (!any) return;
  h.tuneSent = cur;
  h.w.postMessage({ type: 'tune', tune: out });
}

// A test's slow paint on the page's path (RENDER_TUNE.footStall: see foot-worker.js stall)
function stallPage() { const ms = RENDER_TUNE.footStall; if (!(ms > 0)) return; const t = performance.now() + ms; while (performance.now() < t); }

// The street view's paint. Returns true when the worker took the frame.
export function paintFoot(st, view) {
  const want = footWorkerWanted(st);
  if (!want) {
    toPage(st);
    paintWindshield(st.id, view);
    stallPage();
    return false;
  }
  // a room the worker can't make keeps the page: one on a vessel (placed on her hull each frame, owVesselTick), or one
  // with no plain source recorded
  // and so does a body in a zone's own skin (self.skin: drawn by a registry the page holds, client/shared/self-look.js)
  if (view.self?.skin || view.interiorRooms?.some((r) => r.vessel || !st.interiorSrc?.has(r.key))) {
    toPage(st);
    paintWindshield(st.id, view);
    stallPage();
    return false;
  }
  let h = HOSTS.get(st.id);
  if (!h || !h.on) h = toWorker(st);
  if (!h) { paintWindshield(st.id, view); return false; }
  const cv = document.getElementById(st.id);
  const W = cv?.clientWidth || h.W, H = cv?.clientHeight || h.H;
  if (W !== h.W || H !== h.H) { h.W = W; h.H = H; h.w.postMessage({ type: 'resize', W, H }); }
  syncTune(h);
  // THE ROOMS THROUGH THE STREET DOORS go as what they were made from (freelook-view.js keepInteriors `interiorSrc`),
  // sent again only when that changes, and the worker makes them with the same interiorRoomsOf; each frame says which
  // keys are drawn. Your own body isn't in the worker yet (see the header).
  if (st.interiorSrcVer !== h.roomVer && st.interiorSrc) {
    h.roomVer = st.interiorSrcVer;
    h.w.postMessage({ type: 'rooms', list: [...st.interiorSrc.entries()].map(([key, s]) => ({ key, ...s })) });
  }
  const rooms = view.interiorRooms;
  const roomKeys = rooms?.length ? rooms.map((r) => r.key) : null;
  const sig = roomKeys ? roomKeys.join('\n') : '';
  // YOUR BODY (freelook-view.js fpSelf) is plain data but for its look `o`, whose identity keys your figure's build
  // (gl/street-hd.js): a fresh copy every frame would build you every frame. So `o` goes as its own key, sent only when
  // it's another object (sendView), and the worker puts its kept copy back on the record.
  const me = view.self || null;
  sendView(h, { ...view, interiorRooms: null, roomPeople: null, self: me ? { ...me, o: null } : null, selfO: me?.o || null,
    roomKeys: sig === h.roomSig ? h.roomKeys : (h.roomSig = sig, h.roomKeys = roomKeys) });
  return true;
}

// The view closing: the worker goes with it.
export function disposeFoot(id) {
  const h = HOSTS.get(id);
  if (!h) return;
  HOSTS.delete(id);
  h.mirror?.remove();
  try { h.w.terminate(); } catch { /* gone */ }
}

// For __footPerf and the console: the worker's paint time since the last ask, and its window.__* tools.
export function footWorkerStats(id) {
  const h = HOSTS.get(id);
  if (!h) return null;
  // (the median and the worst beside the mean: a city still building has a few frames of seconds that drown the rest)
  const L = h.list.slice().sort((a, b) => a - b);
  const out = { on: h.on, ready: h.ready, failed: h.failed, n: h.n, ms: h.n ? +(h.ms / h.n).toFixed(2) : 0,
    p50: L.length ? +L[L.length >> 1].toFixed(2) : 0, max: L.length ? +L[L.length - 1].toFixed(2) : 0, dropped: [...h.drop],
    // ms from a camera posted to its frame painted, for the frames the worker painted (the rest were overtaken)
    lat: latOf(h.lat) };
  h.n = 0; h.ms = 0; h.list = []; h.lat = [];
  return out;
}
let CALL = 0;

// THE CONSOLE'S TOOLS (window.__wsTune, __setGfx, __glPT and the rest) are hung on the window of whichever thread
// loaded windshield.js, so with the worker painting, the page's ones change a renderer that isn't drawing. Each tool
// the worker has is wrapped on the page: while the worker paints it runs on both, the page's copy so the page stays as
// it would have been, and hands back the worker's answer as a Promise (the console prints what it resolves to); with
// the page painting it's the page's own, unchanged. A tool only the worker has gets a page stand-in that asks it.
// Arguments that can't be posted (a function, a canvas) leave that call to the page's copy alone.
// ⚠ A VALUE, NOT A FUNCTION, ISN'T FORWARDED: window.__glLosses and the like read the page's. Ask the worker's with
// __glassWorker.call('__glLosses').
const PAGE_ONLY = new Set(['__glassWorker', '__footPerf']);
const workerOn = () => [...HOSTS.values()].some((x) => x.on && x.ready && !x.failed);
function forwardTools(names) {
  if (typeof window === 'undefined') return;
  for (const name of names) {
    if (PAGE_ONLY.has(name)) continue;
    const cur = window[name];
    if (cur?.footForwarded) continue;
    const own = typeof cur === 'function' ? cur : null;
    const wrap = function (...args) {
      if (!workerOn()) return own ? own.apply(this, args) : Promise.reject(new Error(name + ' runs only while the street worker paints'));
      if (own) { try { own.apply(this, args); } catch (e) { console.warn('[foot-worker] the page copy of ' + name + ':', e?.message || e); } }
      try { structuredClone(args); } catch { return own ? undefined : Promise.reject(new Error(name + "'s arguments can't be posted to the worker")); }
      return window.__glassWorker.call(name, ...args);
    };
    wrap.footForwarded = true;
    window[name] = wrap;
  }
}
function latOf(list) {
  if (!list.length) return null;
  const L = list.slice().sort((a, b) => a - b), at = (p) => +L[Math.min(L.length - 1, Math.floor(p * L.length))].toFixed(1);
  return { n: L.length, p50: at(0.5), p95: at(0.95), max: +L[L.length - 1].toFixed(1) };
}

// THE LAST FRAME, FOR THE PAGE'S READERS. A canvas handed to the worker can't be read on the page, and the one reader
// that needs pixels is a fight's comic (street-comic.js: its reel and its freeze frame read the canvas by drawImage).
// So while one wants frames the worker is asked for a copy every GRAB_MS, and each lands on a hidden canvas of the
// page's own inside the view's .ws-wrap (so street-comic finds the fight overlay beside it as before). Returns that
// canvas once it holds a frame, or null.
// ⚠ IT'S UP TO GRAB_MS PLUS A ROUND TRIP OLD: a freeze lands a frame or two after the moment. Asked for only while
// `want` holds, so a quiet street costs nothing.
const GRAB_MS = 100;
function shown(h, bm) {
  const c = h.mirror;
  if (!c || !bm) { bm?.close?.(); return; }
  if (c.width !== bm.width || c.height !== bm.height) { c.width = bm.width; c.height = bm.height; }
  c.getContext('2d').drawImage(bm, 0, 0);
  bm.close?.();
  h.mirrored = true;
}
export function footLastFrame(st, wrap, want) {
  const h = HOSTS.get(st.id);
  if (!h?.on || !wrap) return null;
  if (!h.mirror) {
    h.mirror = document.createElement('canvas');
    h.mirror.className = 'foot-last-frame';
    h.mirror.style.display = 'none';
    h.mirrored = false;
  }
  if (h.mirror.parentNode !== wrap) wrap.appendChild(h.mirror);
  if (!want) return h.mirrored ? h.mirror : null;
  const now = performance.now();
  if (!h.grabbing && now - (h.grabAt || 0) >= GRAB_MS) { h.grabbing = true; h.grabAt = now; h.grabId = ++CALL; h.w.postMessage({ type: 'grab', id: h.grabId }); }
  return h.mirrored ? h.mirror : null;
}
if (typeof window !== 'undefined') window.__glassWorker = {
  stats: () => [...HOSTS.keys()].map((id) => ({ id, ...footWorkerStats(id) })),
  // runs a window.__* tool in the worker: await __glassWorker.call('__wsTune', { glSsao: 0 })
  call: (name, ...args) => {
    const h = [...HOSTS.values()].find((x) => x.on) || [...HOSTS.values()][0];
    if (!h) return Promise.reject(new Error('no foot worker'));
    const id = ++CALL;
    return new Promise((res, rej) => {
      const on = (e) => { if (e.data.type === 'called' && e.data.id === id) { h.w.removeEventListener('message', on); if (e.data.error) rej(new Error(e.data.error)); else res(e.data.value); } };
      h.w.addEventListener('message', on);
      h.w.postMessage({ type: 'call', id, name, args });
    });
  },
  // what the worker's GL pass decided and drew last, its people's bake and your body (foot-worker.js `debug`)
  debug: () => {
    const h = [...HOSTS.values()].find((x) => x.on) || [...HOSTS.values()][0];
    if (!h) return Promise.reject(new Error('no foot worker'));
    const id = ++CALL;
    return new Promise((res) => {
      const on = (e) => { if (e.data.type === 'debug' && e.data.id === id) { h.w.removeEventListener('message', on); res(e.data); } };
      h.w.addEventListener('message', on);
      h.w.postMessage({ type: 'debug', id });
    });
  },
  // drop the worker's WebGL contexts and bring them back after `ms` (WEBGL_lose_context), to try the recovery
  lose: (ms = 500) => { const h = [...HOSTS.values()].find((x) => x.on); if (!h) return 0; h.w.postMessage({ type: 'lose', ms }); return true; },
  losses: () => [...HOSTS.values()].flatMap((h) => h.losses || []),
  // RENDER_TUNE on the page, copied to the worker (a console edit of RENDER_TUNE reaches only the page's copy)
  tune: (keys) => { for (const h of HOSTS.values()) h.w.postMessage({ type: 'tune', tune: keys || tuneSnapshot() }); },
};
