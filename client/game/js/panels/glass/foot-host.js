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
// ⚠ A TRANSFERRED CANVAS CAN'T COME BACK. So the worker has a canvas of its own, made once and laid over the view's
// (overlayFor, FOOT_TUNE.overlay), and a change of thread only shows or hides it, once the side taking over has drawn:
// no canvas is replaced and nothing goes black at a door. With overlay 0, each change puts a fresh <canvas> (a clone of
// the element) in the view instead, black until drawn. The worker stays warm while the page paints; the page's scene is
// kept for keepPageMs of the worker painting, then released (disposeWindshield).

import { paintWindshield, warmWindshield, disposeWindshield, RENDER_TUNE, GL_TIER, skyNowTake } from '../windshield-lazy.js';
import { veilHold, veilPainted } from '../glass-veil.js';
import { createPicHost, decalsOut, screenOut, slimBatch, underOut } from './room-carry.js';
import { createCatHost, catsOut } from './room-cats.js';
import { REMOTE_VP } from '../gl/remote-vp.js';
import { gpuFacts } from '../gl/gpu-facts.js';
import { STRIDE } from '../gl/ballpark-mesh.js';
import { setLanePeople } from '../sky-feed.js';
import { alteredNow } from '../altered-state.js';
import { DRUG_LIVE } from '../drug-live.js';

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
    CAN = gpuFacts().offscreen;
  } catch { CAN = false; }
  return CAN;
}

// Whether this frame can be the worker's. Every camera that isn't the walker's own, the chart, and your body drawn
// in first person keep the page.
// The star chart is laid on by the page from its own frame's sky, so the page paints while it's up. At a telescope the
// worker sends its frame's sky (`sky` below), so there it can go on painting.
const chartOnPage = (st) => !!st.chartOn && !st.inside?.sat?.scope;
export function footWorkerWanted(st) {
  if (!(RENDER_TUNE.footWorker > 0) || GL_TIER === 'phone' || !canWorker()) return false;
  if (!st.foot || st.warm || chartOnPage(st)) return false;
  // straight out of a seat, on the scene the seat was drawing (freelook-view.js pageFirst): the page has the city built, and
  // a worker started now would be 10 to 20 s of loading screen. It starts once you're standing there, behind the page (primes)
  if (st.pageFirst && !HOSTS.get(st.id) && !pageFirstOver(st)) return false;
  // A street opened only to walk you straight into a room (freelook_open `worldin`: a login indoors). The worker built the
  // whole street for 25 s, and then the room went up on the page, which had started nothing.
  if (st.roomNext && !st.inside && performance.now() - st.roomNext < ROOM_NEXT_MS && !(RENDER_TUNE.footWorkerInside > 0)) return false;
  // INSIDE A BUILDING the worker paints with footWorkerInside, unless a room of the building has a part only the page
  // can draw (roomPageWhy); `st.workerWhy` says which, for the fps meter
  st.workerWhy = null;
  if (st.inside) {
    if (!(RENDER_TUNE.footWorkerInside > 0)) return false;
    const I = st.inside, here = [I.room, ...(st.interiors || []).filter((r) => r && r !== I.room && r.gx === I.gx && r.gy === I.gy)];
    for (const r of here) { const why = roomPageWhy(r); if (why) { st.workerWhy = why; window.__footWhy = why; return false; } }
  }
  window.__footWhy = null;
  // the view from behind (V, freelook-view.js extView) is the walker's camera stood back, and your body is the record
  // the first-person view already sends (`self`, its look apart): the worker draws it with RENDER_TUNE.footWorkerExt.
  // Kept on the page until 2026-12-14, so third person never had the worker's split frames and ran at the page's rate.
  // The pack's view of you (st.packCam) is the same thing from the front, so it goes with it (2026-12-15): on the page it
  // was a cold start each time, seconds of street with no room and nobody in it.
  // ⚠ THE FIRST WAY OUT'S FILM (freelook-view.js owFilmTick) too, with RENDER_TUNE.footWorkerFilm: its camera, your body
  // walking out and its tune are plain data like the view from behind. On the page, the step out of the Clone Facility
  // froze the page 8 s (20 s on an empty shader cache) while the page compiled GLASS's programs and built a second city
  // beside the worker's, which had been painting the hall and the street all along (2026-12-21).
  // A hangar's sales screen (freelook-view.js owKioskStart, `plain`) is only a camera leant in on a picture that's the room's
  // already, so it stays with the worker. Until 2026-12-27 pressing F at one built the whole city again on the page, from
  // cold: seconds of stalls, with no room in the picture, and the same again on the way out.
  if (st.photoCam || st.sceneNow || ((st.film || st.filmWant) && !(RENDER_TUNE.footWorkerFilm > 0)) || st.fightShot || st.drainShot || st.sprayShot
    || ((st.extView || st.packCam) && !(RENDER_TUNE.footWorkerExt > 0)) || st.cineNow || st.owArrange || (st.owMorph && !st.owMorph.plain)) return false;
  const h = HOSTS.get(st.id);
  if (!(h && h.failed)) return true;
  const F = FAILS.get(st.id), again = !!F && F.n <= RETRY_MS.length;
  window.__footState = 'page paints: the street worker failed (' + String(h.failed).slice(0, 90) + ')' + (again ? ', trying again' : ', given up');
  return again && performance.now() >= F.at;
}
// ── A WORKER THAT FAILED IS TRIED AGAIN, a few times and later each time (paintFoot starts the fresh one) ──
// ⚠ ONE FAILED FETCH USED TO COST THE WHOLE SESSION: the page and both workers load a few hundred modules at once, one
// of them failed to arrive while the worker was starting, and the street stayed on the page at 30 to 60 fps until a
// reload, with nothing on screen to say so (2026-12-15, in the game). Failures more than FAIL_OLD apart count afresh.
const FAILS = new Map();   // view id → { n, at (when to try again), last }
const RETRY_MS = [3000, 15000, 60000], FAIL_OLD = 300000;
function failHost(id, h, why) {
  if (h.failed) return;
  h.failed = String(why);
  const now = performance.now(), F = FAILS.get(id), n = F && now - F.last < FAIL_OLD ? F.n + 1 : 1;
  FAILS.set(id, { n, at: now + (RETRY_MS[n - 1] || 0), last: now });
}

// Whether a street opened on a seat's scene has had its first moments: drawn, you're off the machine (the get-off shot),
// and FOOT_TUNE.pageFirstMs past that, so the worker's start isn't beside the shot.
function pageFirstOver(st) {
  const P = st.pageFirst;
  if (!P.done || st.rideShot) { P.clear = 0; return false; }
  const now = performance.now();
  P.clear ||= now;
  return now - P.clear > FOOT_TUNE.pageFirstMs;
}

// A fresh canvas in the old one's place, the same element as far as the page's CSS and lookups go.
function freshCanvas(id) {
  const old = document.getElementById(id);
  if (!old) return null;
  const nc = old.cloneNode(false);
  old.replaceWith(nc);
  return nc;
}

// ── THE WORKER'S OWN CANVAS, OVER THE PAGE'S (FOOT_TUNE.overlay, on; glass-120.md "No black at a door") ──
// A transferred canvas can't come back, so each change of thread used to put a fresh, empty <canvas> in the view, black
// until its new owner drew into it: a black screen at every door between a room the page paints and the street. Now
// the worker gets a canvas of its own once, laid over the page's (a clone without the id, placed on the page canvas's
// box), and neither is ever replaced. Going to the worker, the page goes on painting under it until the worker's first
// frame lands, and only then is it shown; going back, the page paints, and only then is it hidden. Hidden is
// `display: none`, which the door's snapshot (freelook-view.js) skips. Input goes to the page's canvas beneath it.
function overlayFor(st, h) {
  const cv = document.getElementById(st.id);
  if (!cv || !cv.parentNode) return null;
  if (!h.ov) {
    const ov = cv.cloneNode(false);
    ov.removeAttribute('id');
    ov.classList.add('foot-worker-canvas');
    ov.style.position = 'absolute'; ov.style.pointerEvents = 'none'; ov.style.display = 'none';
    // ⚠ NO Z-INDEX: it's after the page's canvas and positioned, so it's over that and under what comes next, the view's
    // frame (its dark edges) and its label. At 1 it covered both, and the street lost them whenever the worker painted.
    cv.after(ov);
    h.ov = ov; h.ovBox = '';
  }
  placeOverlay(cv, h);
  return h.ov;
}
function placeOverlay(cv, h) {
  if (!cv || !h.ov) return;
  if (h.ov.previousSibling !== cv) cv.after(h.ov);
  const box = cv.offsetLeft + ',' + cv.offsetTop + ',' + cv.offsetWidth + ',' + cv.offsetHeight;
  if (box === h.ovBox) return;
  h.ovBox = box;
  Object.assign(h.ov.style, { left: cv.offsetLeft + 'px', top: cv.offsetTop + 'px', width: cv.offsetWidth + 'px', height: cv.offsetHeight + 'px' });
}

function startHost(st) {
  const h = { w: null, ready: false, on: false, sent: new Map(), drop: new Set(), W: 0, H: 0, seq: 0, failed: null, ms: 0, n: 0, list: [], sentAt: new Map(), lat: [] };
  HOSTS.set(st.id, h);
  const w = new Worker(new URL('./foot-worker.js', import.meta.url), { type: 'module' });
  h.w = w;
  h.post = (m, t) => { try { w.postMessage(m, t || []); } catch { /* the worker's gone */ } };
  // (the ice may have a second picture on the way, one a frame the worker paints: RENDER_TUNE.footRinkAhead)
  h.pics = createPicHost(h.post, undefined, () => (RENDER_TUNE.footRinkAhead > 0 ? h.n : null));
  w.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'ready') { h.ready = true; forwardTools(m.tools || []); }
    else if (m.type === 'frame') {
      h.n++; h.ms += m.ms; if (h.list.length < 4096) h.list.push(m.ms);
      // the worker's pacing, for the fps meter: [k, or 0 when not pacing, the refresh in Hz]
      if (m.pace) { window.__footPace = m.pace; window.__footPaceAt = performance.now(); }
      h.worldIn = m.ready !== false;
      h.roomUp = m.roomUp || null;
      // since when it's been painting quick frames with its street in (footCalmFor)
      if (h.worldIn && m.gl && m.ms < CALM_MS) { if (!h.calmAt) h.calmAt = performance.now(); } else h.calmAt = 0;
      if (h.warming) { if (h.worldIn && m.gl) warmDone(h); return; }   // warmInside's hidden frames
      if (h.priming) { primeFrame(h, m); return; }
      // what's laid over a room on the page (names, a panel's page, a TV's buttons) is placed by the matrix of the frame
      // that's up, which is this one (gl/remote-vp.js)
      if (h.on && m.ivp) REMOTE_VP.set(st.id, m.ivp); else REMOTE_VP.delete(st.id);
      if (h.on && m.sky) skyNowTake(m.sky);   // at a telescope: where the sky is on the frame that's up (star-chart.js)
      h.foes = m.foes || null;
      if (m.hears) h.hears = m.hears;   // the murmuration and the sea, for the page to sound (foot-sound.js)
      if (h.on) setLanePeople(m.lane);   // the pedestrians on the zebra, for the street cars (sky-feed.js)
      if (m.scr && SCREENS) for (const k of m.scr) { const l = SCREENS.liveScreen(k); if (l) l.drawn = (l.drawn || 0) + 1; }
      if (m.alt) DRUG_LIVE.glAt = performance.now();   // the worker drew the drug effects, so the page's CSS ones stay off
      // the worker's canvas is shown once it has drawn into it (overlayFor), with the worker still the one painting
      if (m.gl && h.on && h.ov && h.ov.style.display === 'none') h.ov.style.display = '';
      // ⚠ THE LOADING VEIL IS ON THE PAGE, the paints are in here: paintWindshield's own veilHold/veilPainted run in the
      // worker against no veil element, so the page's veil never lifted and the street sat at 00% (2026-12-10)
      if (!veilHold(st.id)) veilPainted(st.id, m.ms);
      // INPUT LATENCY: from the page posting this view (its camera) to the worker saying it's painted. The compositor
      // shows it at its next commit after that, which this can't see.
      const at = h.sentAt.get(m.seq);
      if (at != null && h.lat.length < 4096) h.lat.push(performance.now() - at);
      for (const k of h.sentAt.keys()) { if (k > m.seq) break; h.sentAt.delete(k); }
    }
    // whether this worker can draw the close-up figure yet (freelook-view.js closeUpReady)
    else if (m.type === 'figure') window.__footFigure = m.ready;
    // the worker's costliest steps and its last error, for the fps meter (fps-meter.js workerLine)
    else if (m.type === 'top') window.__footTop = { top: m.top, phases: m.phases, tape: m.tape, people: m.people, split: m.split, errN: m.errN, err: m.err, got: performance.now() };
    // the GPU dropped the worker's context: its GL pass holds the last frame and rebuilds (foot-worker.js), so this is
    // only kept for the console, as the page's own losses are on window.__glLosses
    else if (m.type === 'lost') { (h.losses ||= []).push(m.what); console.warn('[foot-worker] lost the WebGL context; it rebuilds', m.what); }
    // its cat layer is a new one, so the cats' meshes are asked for again: another host is another renderer (footRoomCats)
    else if (m.type === 'catLost') h.cats = null;
    else if (m.type === 'picGot') h.pics.got(m.id);   // (room-carry.js `stream`)
    else if (m.type === 'grabbed') { h.grabbing = false; if (m.id === h.grabId) shown(h, m.bitmap); else m.bitmap?.close?.(); }
    else if (m.type === 'failed') { failHost(st.id, h, m.why); console.error('[foot-worker] painting failed; the page paints again:', m.why); }
  };
  w.onerror = (e) => { failHost(st.id, h, e.message || e); console.error('[foot-worker] the worker died; the page paints again:', h.failed); };
  return h;
}

// ⚠ THE PAGE'S SCENE OUTLASTS THE HAND-OVER (glass-120.md phase 5 step 1). The page's GL scene lives on a canvas
// of the GL pass's own, not on the street canvas a swap replaces, so it survives a swap unless it's disposed; it used to
// be disposed the moment the worker took over, and every walk back into a room (the page paints rooms the worker
// can't) built the city again from nothing, a hang of seconds each way (2026-12-10). Now it's kept for keepPageMs of
// the worker painting, so a step through a door and out again costs nothing, and a long spell on the worker still gives
// the GPU memory back. 0 disposes it at once, as before. The cost is two copies of the scene on the GPU meanwhile;
// a phone never runs the worker (footWorkerWanted).
const ROOM_NEXT_MS = 30000;   // the most a street waits on the room it was opened for before it's a street like any other
export const FOOT_TUNE = { keepPageMs: 30000, overlay: 1, handBackMs: 12000, underMs: 3000, primeMs: 60000, warmInsideMs: 4000, pageFirstMs: 1500, keepSeatMs: 3000 };
// ── THE PAGE KEEPS THE STREET UNTIL THE WORKER CAN DRAW IT (FOOT_TUNE.primeMs, the most it waits; 0 swaps at once) ──
// ⚠ THE FIRST WALK OUT OF A BUILDING handed the street over at once. The worker then had its modules to load, its shaders
// to compile and the city to build: the picture stood still for 18 s and came back as a street with no buildings, which
// filled in over the next minute (2026-12-15, in the game). So the page goes on painting what's seen while the worker
// is sent a view PRIME_EVERY ms apart on its hidden canvas, and it takes over once its street is in (`worldIn`) and it
// has drawn PRIME_OK frames running in under PRIME_FAST ms. A view with no page picture to keep (one that opened on the
// worker, under the loading screen) swaps at once as before.
const PRIME_EVERY = 100, PRIME_OK = 4, PRIME_FAST = 50;
// Beside a page that's slow itself (pageMs, its paints lately) it's enough to be quicker than that, twice: four under 50 ms
// in a row took seconds more at 8 fps, where the worker is sent few views and one slow frame starts the count again.
const primes = (h) => FOOT_TUNE.primeMs > 0 && !!h.ovOn && h.pageWarm === true;
function primeFrame(h, m) {
  const slow = (h.pageMs || 0) > PRIME_FAST;
  h.primeGood = h.worldIn && m.gl && m.ms < (slow ? h.pageMs : PRIME_FAST) ? (h.primeGood || 0) + 1 : 0;
  if (h.primeGood >= (slow ? 2 : PRIME_OK)) primeDone(h);
}
function primeDone(h) { h.priming = false; tellPrime(h, false); h.primeGood = 0; h.swapAt = performance.now(); h.primeTook = Math.round(h.swapAt - h.primeAt); keepPage(h); }
// The worker is told while it's priming, so it waits for the build worker's street and never builds one of its own
// beside it and the page's (foot-worker.js handFirst)
function tellPrime(h, on) { try { h.w.postMessage({ type: 'prime', on }); } catch { /* the worker's gone */ } }
const PAGE_AT = new Map();   // view id → when the page last painted it here
function keepPage(h) {
  h.pageAt = performance.now();
  h.pageKept = FOOT_TUNE.keepPageMs > 0;
}
function dropPageLate(st, h, now) {
  // ⚠ A SEAT'S CITY GOES SOONER (st.pageFirst). It's the vehicle's, handed over so getting out showed no loading screen, and
  // nobody's stepping back through a door to it: kept the full time it was 1.7 GB of the card beside the worker's own.
  if (!h.pageKept || now - h.pageAt < Math.min(FOOT_TUNE.keepPageMs, st.pageFirst ? FOOT_TUNE.keepSeatMs : Infinity)) return;
  h.pageKept = false; st.pageFirst = null;
  try { disposeWindshield(st.id); } catch { /* best effort */ }
}

// The saved settings the renderer reads off localStorage, for the worker's page (fake-page.js).
// 'figure.anatomy': the fitted body (figure.js FIGURE_TUNE), which this worker read as off without it and drew the old one
const STORE_KEYS = ['architect_gl_tier', 'architect.benchTune', 'figure.anatomy', 'roomFlame'];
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

// Hand the street to the worker, and start it on the first. With FOOT_TUNE.overlay (decided once a host) the worker draws
// on its own canvas over the page's (overlayFor); with 0, the view's canvas itself goes, a fresh one each time.
function toWorker(st) {
  let h = HOSTS.get(st.id);
  const ov = h ? h.ovOn : FOOT_TUNE.overlay !== 0;
  let cv, off = null;
  if (ov) {
    if (!h) h = startHost(st);
    h.ovOn = true;
    cv = overlayFor(st, h);
    if (!cv) { if (!h.started) { HOSTS.delete(st.id); try { h.w.terminate(); } catch { /* gone */ } } return null; }
    if (!h.started) off = cv.transferControlToOffscreen();
    cv = document.getElementById(st.id);
  } else {
    cv = freshCanvas(st.id);
    if (!cv) return null;
    off = cv.transferControlToOffscreen();
  }
  const W = cv.clientWidth || 1, H = cv.clientHeight || 1;
  // the swap: the page paints under the worker's canvas only if it was painting just before, and only for underMs
  if (h) { h.swapAt = performance.now(); h.pageWarm = h.swapAt - (PAGE_AT.get(st.id) ?? -1e9) < 1000; }
  // the page's GL scene goes once the worker has painted a while (keepPage, FOOT_TUNE), or at once with keepPageMs 0
  if (!(FOOT_TUNE.keepPageMs > 0)) { try { disposeWindshield(st.id); } catch { /* best effort */ } }
  if (!h || !h.started) {
    if (!h) h = startHost(st);
    h.started = true;
    h.tuneSent = tuneSnapshot();
    h.w.postMessage({ type: 'start', canvas: off, W, H, dpr: window.devicePixelRatio || 1, store: storeSnapshot(), tune: h.tuneSent }, [off]);
  } else {
    // with its own canvas the worker keeps it, and is only told to go on (no canvas in the message)
    if (off) h.w.postMessage({ type: 'canvas', canvas: off, W, H }, [off]);
    else h.w.postMessage({ type: 'canvas', W, H, prime: primes(h) });
    h.sent.clear();   // send the whole view again: the worker may have missed nothing, but a full frame is cheap once
    h.roomVer = null;   // and the rooms, which may have changed while the page painted
  }
  h.W = W; h.H = H; h.on = true; h.warming = false;
  h.priming = primes(h);
  h.primeGood = 0; h.primeAt = performance.now(); h.primeSent = 0; h.pageMs = 0;
  tellPrime(h, h.priming);
  keepPage(h);
  return h;
}

// ── STARTED WHILE YOU'RE STILL INSIDE (FOOT_TUNE.warmInsideMs, 0 never) ──
// ⚠ IN A ROOM THE PAGE PAINTS (your vat; cats too, then), NOTHING STARTED THE WORKER TILL YOU WERE OUTDOORS, so its modules, its
// programs and its first build all ran beside the page painting the street: 14 s at about 10 fps (2026-12-16, in the
// game). So once the page has painted a room that long and it's whole, the worker is started and sent a view every
// WARM_EVERY ms until its street is in, drawn on its hidden canvas, and then stopped. The walk out is the warm hand-over.
// ⚠ TILL THE STREET IS IN, not for one frame: the first build has no baked buildings yet (gl/lite.js fetches its index
// and then its chunks), and left at that, the fetch and the 3 to 5 s build after it still came at the door.
const WARM_EVERY = 400, WARM_MAX = 40000;
function warmDone(h) { h.warming = false; try { h.w.postMessage({ type: 'stop' }); } catch { /* gone */ } }
const INSIDE_AT = new Map();   // view id → when the page began painting the room it's in
function warmInside(st, view) {
  if (!(FOOT_TUNE.warmInsideMs > 0) || FOOT_TUNE.overlay === 0) return;
  const was = HOSTS.get(st.id);
  if (was) {
    if (!was.warming || was.failed) return;
    const t = performance.now();
    if (t - was.primeAt > WARM_MAX) warmDone(was);
    else if (t - was.primeSent >= WARM_EVERY) { was.primeSent = t; sendStreet(was, view); }
    return;
  }
  const roomOnly = st.workerWhy || !(RENDER_TUNE.footWorkerInside > 0);   // the room is why the page has it, not a film or the chart
  if (!(RENDER_TUNE.footWorker > 0) || GL_TIER === 'phone' || !canWorker() || !st.foot || st.warm || chartOnPage(st) || !st.inside || !roomOnly
    || view.interiorRooms?.some((r) => r.vessel)) { INSIDE_AT.delete(st.id); return; }
  const now = performance.now();
  let ready = true;
  try { if (st.pageReady) ready = !!st.pageReady(); } catch { /* ready */ }
  if (!ready || !INSIDE_AT.has(st.id)) { INSIDE_AT.set(st.id, now); return; }
  if (now - INSIDE_AT.get(st.id) < FOOT_TUNE.warmInsideMs) return;
  INSIDE_AT.delete(st.id);
  const h = toWorker(st);
  if (!h) return;
  h.on = false; h.priming = false; h.warming = true; h.pageKept = false;   // the page still has the view
  tellPrime(h, true);
  syncTune(h); syncFlags(h);
  h.primeSent = now;
  sendStreet(h, view);
}
// ── THE CITY OFF A BALCONY, BEFORE YOU STEP OUT (RENDER_TUNE.stepWarm) ──
// ⚠ A ROOM ON THE PAINTED FACES (`view.pano`) DRAWS NO CITY, so the step out onto its balcony was the first time the page
// drew the one out there: every sign's lettering, awning's cloth, building's recording and texture in one frame, 1.7 s of
// it and most of a second after (2026-12-23, Solenne Residence 24). So while you're in such a room the page paints that
// city from the balcony under its own frame (windshield.js warmWindshield), STEP_MS of new work a go, ahead, left and
// right, and rests STEP_REST times what the last go took. Two passes, since a building's recording is kept once two from
// different spots agree. ⚠ NEVER BY A GROWING DRAW DISTANCE: the buildings in the fading edge are recorded again each go.
// A go costs about 35 ms beside its work, so more, smaller goes is a longer judder, not a softer one.
const STEP_AFTER = 600, STEP_MS = 14, STEP_REST = 4, STEP_IDLE = 500, STEP_TURNS = [0, -65, 65], STEP_PASSES = 2, STEP_MAX = 300;
function warmBalcony(st, view) {
  const room = st.inside?.room, B = room?.L?.spec?.balcony, c = view.freeCam;
  if (!(RENDER_TUNE.stepWarm > 0) || GL_TIER === 'phone' || !view.pano || !B || !room.M || !c) { if (!st.inside) st.stepWarm = null; return; }
  const key = st.inside.zone + ' ' + st.gx + ',' + st.gy, now = performance.now();
  let W = st.stepWarm;
  if (!W || W.key !== key) W = st.stepWarm = { key, at: now + STEP_AFTER, done: false, turn: 0, pass: 0, warm: { ms: STEP_MS, did: new Set(), more: 0 }, n: 0, ms: 0 };
  if (W.done || now < W.at) return;
  // the deck, a stride out from the door, and the way it faces
  const M = room.M, L = room.L, at = (u, v) => { const p = L.world(u, v, 0); return [room.gx - st.gx + M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], room.gy - st.gy + M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]]; };
  // (a little to one side the second time round: a building's recording is kept once two from different spots agree)
  const u = (B.door[0] + B.door[1]) / 2 + W.pass * 0.6, a = at(u, 0), b = at(u, -1), out = Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI;
  const had = W.warm.did.size, took = warmWindshield(st.id, { ...view, pano: null, roofed: false, self: null, roomPeople: null, roomPeopleAll: null, roomFigs: null,
    freeCam: { ...c, x: b[0], y: b[1], yaw: out + STEP_TURNS[W.turn], pitch: 0, roll: 0 } }, W.warm);
  if (took < 0) { W.at = now + 100; return; }
  W.n++; W.ms += took;
  // (nothing taken and some left: its baked buildings are still loading, gl/lite.js)
  W.at = performance.now() + (W.warm.more && W.warm.did.size === had ? STEP_IDLE : took * STEP_REST);
  if (!W.warm.more && ++W.turn >= STEP_TURNS.length) { W.turn = 0; W.pass++; W.warm.did.clear(); }
  if (W.pass >= STEP_PASSES || W.n >= STEP_MAX) W.done = true;
}
// the street alone: the rooms and whoever's in them are the page's, and go over whole at the hand-over (toWorker)
function sendStreet(h, view) {
  sendView(h, { ...view, roomLive: null, liveScr: null, interiorRooms: null, roomPeople: null, roomPeopleAll: null, roomFigs: null, self: null, selfO: null, roomKeys: null });
}

// Back to the page: the worker stops painting and keeps warm. With its own canvas, that canvas stays up over the page's
// until the page has painted (pageUp); without, the page gets a fresh canvas it can draw on.
function toPage(st) {
  const h = HOSTS.get(st.id);
  if (!h || !h.on) return;
  h.on = false;
  REMOTE_VP.delete(st.id);   // the page's own matrix again
  try { h.w.postMessage({ type: 'stop' }); } catch { /* gone */ }
  if (!h.ovOn) freshCanvas(st.id);
}
// The page has painted the view: the worker's canvas, if it's still up over it, goes.
function pageUp(st, priming = false) {
  const h = HOSTS.get(st.id);
  if (h && (!h.on || priming) && h.ov && h.ov.style.display !== 'none') h.ov.style.display = 'none';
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
  // the page frame's own time (the refresh it began on, absolute), for the worker's pacing (foot-worker.js paceWants)
  const at = (performance.timeOrigin || 0) + (document.timeline?.currentTime ?? performance.now());
  try {
    h.w.postMessage({ type: 'frame', seq: ++h.seq, view: out, at });
    h.sentAt.set(h.seq, performance.now());
  } catch {
    for (const k in out) {
      try { structuredClone(out[k]); } catch { h.drop.add(k); delete out[k]; console.warn('[foot-worker] view key ' + k + " can't be posted; the worker paints without it"); }
    }
    h.w.postMessage({ type: 'frame', seq: ++h.seq, view: out, at });
    h.sentAt.set(h.seq, performance.now());
  }
  for (const k in out) h.sent.set(k, out[k]);
}

// RENDER_TUNE WRITES ON THE PAGE reach the worker's copy: the settings screen, __setGfx, __wsTune and the console all
// write the page's object, so every TUNE_MS the plain values are compared with what was sent and the changed ones go.
// (About 400 keys, a few microseconds; an object-valued key never goes, as at start.)
const TUNE_MS = 250;
// ⚠ AND THE SWITCHES THAT LIVE ON THE WINDOW, not in RENDER_TUNE: the Comic look (gl/house-style.js), the mature layer
// (gl/figure-hd.js), the rooms' depth of field. The worker has a window of its own, where they were never set, so a
// street and its people drawn there had no ink whatever Settings said (2026-12-15).
const WINDOW_FLAGS = ['__houseComic', '__houseRealShadow', '__figureMature', '__roomDof', '__roomChunk'];
function syncFlags(h) {
  let out = null;
  const was = h.flags || (h.flags = {});
  for (const k of WINDOW_FLAGS) { const v = window[k]; if (v !== was[k]) { was[k] = v; (out ||= {})[k] = v; } }
  if (out) h.w.postMessage({ type: 'flags', flags: out });
}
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
// ── HANDING BACK TO THE PAGE INSIDE (FOOT_TUNE.handBackMs; glass-120.md "No black at a door") ──
// Walking into a room the page has to paint (vats), the page's scene may be cold (released after keepPageMs on
// the worker), and its first frames had no walls. So the worker goes on painting the room, all but the page-only
// parts, over the page while the page builds under it, and the page is shown once it has painted a few frames with the
// rooms round you built (st.pageReady, freelook-view.js worldReady), or after handBackMs whatever it has.
// (12 s, not 4: indoors the worker paints for minutes, so the page is always cold by now, and at 4 s on a busy machine it
// was shown with the street drawn and no room in it, 2026-12-15. The worker's picture meanwhile is whole but for that part.)
function pageCaughtUp(st, h, view) {
  const now = performance.now();
  if (!h.backAt) { h.backAt = now; h.backN = 0; }
  paintWindshield(st.id, view); PAGE_AT.set(st.id, now); h.backN++;
  let ready = true;
  try { if (st.pageReady) ready = !!st.pageReady(); } catch { /* ready */ }
  return (h.backN >= 3 && ready) || now - h.backAt > FOOT_TUNE.handBackMs;
}

// Where the worker last drew the enemies on foot, or null while the page paints (then windshield.js streetFoeSpots knows)
// A WARDEN pole's alarm (warden-alarms.js wardenAlarm) to every street worker, whose own copy of the view draws the poles:
// the page's copy only gets the server's message, so without this a pole on foot never went red.
export function footWardenAlarm(msg) {
  for (const h of HOSTS.values()) { try { h.w?.postMessage({ type: 'warden', msg }); } catch { /* the worker's gone */ } }
}
// Where a ship is now (glass/ships.js takeKnot), to every street worker, which sails her on its own copy of the window
export function footShipKnot(kn, at) {
  for (const h of HOSTS.values()) { try { h.w?.postMessage({ type: 'ship', kn, at }); } catch { /* the worker's gone */ } }
}
// What the worker's paint last said is to be heard (windshield.js footHears), or null while the page is the one painting.
export function footHeard(id) { const h = HOSTS.get(id); return h?.on ? h.hears || null : null; }
export function footFoeSpots(st) { const h = HOSTS.get(st.id); return h?.on && !h.priming ? h.foes || [] : null; }
export function paintFoot(st, view) {
  window.__footState = null;
  view.altered = alteredNow();   // what you're on, worked out here for whichever thread paints (altered-state.js)
  const want = footWorkerWanted(st);
  if (want && HOSTS.get(st.id)?.failed) { toPage(st); disposeFoot(st.id); window.__footState = null; }   // its turn to try again
  if (!want) {
    const h0 = HOSTS.get(st.id);
    const canBack = h0?.on && !h0.priming && h0.ovOn && FOOT_TUNE.handBackMs > 0 && st.foot && st.inside && !chartOnPage(st) && !st.warm;
    if (canBack && !pageCaughtUp(st, h0, view)) {
      // not yet: the worker paints this frame too, over the page (below)
    } else {
      toPage(st);
      if (!canBack) { warmBalcony(st, view); paintWindshield(st.id, view); PAGE_AT.set(st.id, performance.now()); }
      if (h0) h0.backAt = 0;
      pageUp(st);
      if (!h0 || h0.warming) warmInside(st, view);
      stallPage();
      return false;
    }
  }
  // a room the worker can't make keeps the page: one on a vessel (placed on her hull each frame, owVesselTick), or one
  // with no plain source recorded
  // and so does a body in a zone's own skin (self.skin: drawn by a registry the page holds, client/shared/self-look.js)
  if (view.self?.skin || view.interiorRooms?.some((r) => r.vessel || !st.interiorSrc?.has(r.key))) {
    toPage(st);
    paintWindshield(st.id, view); PAGE_AT.set(st.id, performance.now());
    pageUp(st);
    stallPage();
    return false;
  }
  let h = HOSTS.get(st.id);
  if (!h || !h.on) h = toWorker(st);
  if (!h) { paintWindshield(st.id, view); PAGE_AT.set(st.id, performance.now()); return false; }
  if (want) h.backAt = 0;
  if (h.priming) {
    const now = performance.now();
    if (now - h.primeAt > FOOT_TUNE.primeMs) primeDone(h);
    else {
      window.__footState = 'page paints: the street worker is starting (' + Math.round((now - h.primeAt) / 1000) + ' s)';
      paintWindshield(st.id, view); PAGE_AT.set(st.id, now);
      const took = performance.now() - now;
      h.pageMs = h.pageMs ? h.pageMs * 0.7 + took * 0.3 : took;
      pageUp(st, true);
      stallPage();
      if (now - h.primeSent < PRIME_EVERY) return false;
      h.primeSent = now;
    }
  }
  const cv = document.getElementById(st.id);
  // the page goes on painting under the worker's canvas until the worker has drawn into it, so the swap shows no gap:
  // if it was painting just before (its scene is warm). A page that wasn't (a bench, a view that opened on the worker)
  // doesn't start building a city of its own beside the worker's first frame, which slowed that frame to seconds.
  if (h.ov) {
    placeOverlay(cv, h);
    const now = performance.now();
    // ⚠ ONLY FOR THE SWAP ITSELF (FOOT_TUNE.underMs from it). Each of these paints set PAGE_AT, which let the next one
    // paint, so a worker that never got its first frame up left the page painting the whole city under it as well,
    // for good: paint 215 ms and 4 fps in David's game (2026-12-15).
    if (h.ov.style.display === 'none' && h.pageWarm && now - (h.swapAt || 0) < FOOT_TUNE.underMs) { paintWindshield(st.id, view); PAGE_AT.set(st.id, now); }
  }
  const W = cv?.clientWidth || h.W, H = cv?.clientHeight || h.H;
  if (W !== h.W || H !== h.H) { h.W = W; h.H = H; h.w.postMessage({ type: 'resize', W, H }); }
  syncTune(h); syncFlags(h);
  // the fps meter wants this thread's report (fps-meter.js sets window.__footMeter): said by a message of its own, since
  // the tune key alone was seen read as off on David's worker for all but 4 of 1,300 frames (glass-120.md)
  const meter = !!window.__footMeter;
  if (meter !== h.meterSent) { h.meterSent = meter; h.w.postMessage({ type: 'meter', on: meter }); }
  dropPageLate(st, h, performance.now());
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
  // THE PEOPLE IN THE ROOMS (freelook-view.js allRoomPeople): plain records, drawn by the worker's own drawRoomPeople.
  // Sent as null until 2026-12-14, so the worker drew nobody in a room seen through its door (glass-120.md "Rooms on the worker").
  const roomLive = roomLiveOf(h, view.interiorRooms), liveScr = liveScreensOf(h);
  h.pics.sweep(performance.now());
  sendView(h, { ...view, roomLive, liveScr, interiorRooms: null, roomPeople: RENDER_TUNE.footRoomPeople > 0 ? view.roomPeople || null : null, self: me ? { ...me, o: null } : null, selfO: me?.o || null,
    roomKeys: sig === h.roomSig ? h.roomKeys : (h.roomSig = sig, h.roomKeys = roomKeys) });
  return !h.priming;
}

// ── THE ROOMS' LIVE PARTS (glass-120.md "Rooms on the worker", step 3) ──
// The page's ticks (freelook-view.js ow*Tick) hang what a room is doing this frame on the page's own room objects, and
// gl/interiors.js reads them off each room (glass/interiors-near.js entryOf). The worker has its own copies of the
// rooms, so the plain ones go to it by room key, each only when its object or its `ver` changed, and a cleared one as
// null. ROOM_PAGE are the pieces built on the page's own GL or canvases, which no message carries: a room with one keeps
// the page (roomPageWhy).
export const ROOM_LIVE = ['extra', 'hoistGlass', 'lockExtra', 'vendExtra', 'cookExtra', 'beastExtra', 'arrangeExtra', 'underExtra', 'machineExtra',
  'heldExtra', 'chessMenExtra', 'chessExtra', 'pokerExtra', 'chemExtra', 'chemGlass', 'slotExtra', 'cachetExtra', 'cachetGlass',
  'gooExtra', 'gooGlass', 'headExtra', 'hlExtra', 'shutterExtra', 'podExtra', 'smokeExtra', 'plumbExtra', 'plumbGlass',
  'fridgeExtra', 'helmExtra', 'worksExtra', 'shutLive', 'glowLive', 'haloLive', 'voidPrints', 'hideLive', 'warpLive', 'warpExtra', 'craftLive', 'slideLive'];
// (not `bentNow`, `gantriesNow` or `vatsNow`: those are the room's own methods, which the worker's rooms have, and a
// function can't be posted, which dropped the whole `roomLive` key for good. Nor `displayExtra`: it's a getter the worker's
// own rooms answer, and writing to it threw, which stopped the street's worker beside Higher Purchase. Nor `liftDoorExtra`:
// the worker makes a lift's doors from its own rooms, room-interiors.js liftDoorsOn. Sent from here they were only as
// good as the page's copy of the room, which the page often hasn't built while the worker paints)
// The renderer a room's cats are posed for while the worker paints this view (freelook-view.js owCatTick), or null while
// the page does: it makes no mesh of its own, it posts them (room-cats.js).
export function footRoomCats(id) {
  const h = HOSTS.get(id);
  if (!h || !h.on || h.priming || h.warming || h.failed || !(RENDER_TUNE.footRoomCats > 0) || !(RENDER_TUNE.footRoomLive > 0)) return null;
  return h.cats || (h.cats = createCatHost(h.post));
}
// Whether the ice's next picture (freelook-view.js owRinkTick) would be used: not while the worker still has the last one
// to take, or a page faster than the worker draws the arena for nothing. Always, with the page painting.
export function footPicFree(id, canvas) {
  const h = HOSTS.get(id);
  return !h || !h.on || h.priming || h.failed || h.pics.free(canvas);
}
const rinkGoes = () => RENDER_TUNE.footRink > 0 && RENDER_TUNE.footRoomLive > 0;
export function roomPageWhy(r) {
  if (!r) return null;
  if (r.catLive && !(RENDER_TUNE.footRoomCats > 0 && RENDER_TUNE.footRoomLive > 0)) return 'cats';
  // your own arrival in a vat: its camera, its lens and what's on your eyes are the page's (freelook-view.js owVatTick)
  // and the hall it's in while it builds under the pipe slide (vatSoon), or the page builds it again when you land
  if (r.vatCam || r.vatSoon) return 'your vat';
  if (r.voidNow) return 'void';
  // a ballpark drawn live on the page's own context (owTvTick): a texture, which can't go anywhere. Any other set's
  // picture is a canvas, and goes (room-carry.js)
  if (r.screen?.tex) return 'a ballpark on its set';
  // her rooms ride on her hull and move every frame (room-interiors.js placeOnVessel), and the worker's stay put
  if (r.vessel) return 'a ship';
  // a mesh the page built itself: arranging, the chem bench at work, a Cachet going round
  if (r.meshTag?.().startsWith('|arr')) return 'its own mesh';
  if (r.morphExtra || r.morphGlass || r.morphScreen) return 'the podium';
  if (r.figSend?.page) return r.figSend.page;
  for (const f of ROOM_LIVE) { const x = r[f]; if (f === 'underExtra' && rinkGoes()) continue; if (x && (x.under || (Array.isArray(x) && x.some((y) => y?.under)))) return 'a rink'; }
  return null;
}
function roomLiveOf(h, list) {
  if (!list || !(RENDER_TUNE.footRoomLive > 0)) return null;
  const sent = h.live || (h.live = new Map()), now = performance.now();
  let out = null;
  for (const r of list) {
    if (!r?.key) continue;
    let was = sent.get(r.key);
    // what's drawn from a canvas, its pictures by number (room-carry.js), and the vats, less their sleepers' bodies,
    // which the worker poses for itself (foot-worker.js roomFigs)
    const put = (f, v) => {
      const w = was?.get(f);
      if ((w?.v ?? null) === v) return;
      ((out ||= {})[r.key] ||= {})[f] = v;
      if (!was) sent.set(r.key, (was = new Map()));
      was.set(f, { v, ver: undefined });
    };
    put('decals', decalsOut(r.decals, h.pics, was?.get('decals')?.v, now));
    put('screen', screenOut(r.screen, h.pics, was?.get('screen')?.v, now));
    const V = r.vatLive;
    put('vatLive', V ? { scene: V.scene, levels: V.levels, gain: V.gain } : null);
    put('catLive', catsOut(r.catLive, h.cats));
    put('underExtra', rinkGoes() ? underOut(r.underExtra, h.pics, was?.get('underExtra')?.v, now) : null);
    for (const f of ROOM_LIVE) {
      if (f === 'underExtra') continue;   // (its picture is a canvas: just above)
      const v0 = r[f] ?? null, v = typeof v0 === 'function' ? null : v0, w = was?.get(f);
      if (v === null && !w) continue;
      // ⚠ THE SAME BATCH AT THE SAME `ver` IS THE SAME PART, WHATEVER IT'S WRAPPED IN. A tick that hangs a fresh
      // { batch, ver } on the room every frame with nothing changed (the vending machine's) sent its whole mesh every
      // frame, 95 MB a second to the worker and as much again to the build worker, and the tab ran out (2026-12-16)
      if (w && (w.v === v ? v === null || w.ver === v.ver : v?.batch && w.v?.batch === v.batch && v.ver !== undefined && w.ver === v.ver && w.v.under === v.under)) continue;
      ((out ||= {})[r.key] ||= {})[f] = !/(Extra|Glass)$/i.test(f) ? v : Array.isArray(v) ? v.map((x) => slimBatch(x, STRIDE)) : slimBatch(v, STRIDE);
      if (!was) sent.set(r.key, (was = new Map()));
      was.set(f, { v, ver: v?.ver });
    }
  }
  return out;
}

// A COMPUTER SOMEBODY'S AT (the city net, gl/room-screens.js setLiveScreen): its page, by number, drawn on the monitor by
// the worker. The same list comes back while nothing has changed. The module comes with GLASS, so it's only asked for here.
let SCREENS = null;
const NO_SCREENS = [];
function liveScreensOf(h) {
  if (!SCREENS) { if (SCREENS === null) { SCREENS = false; import('../gl/room-screens.js').then((m) => { SCREENS = m; }, () => {}); } return NO_SCREENS; }
  const L = SCREENS.liveScreens();
  if (!L.size) return (h.scr = NO_SCREENS);
  const now = performance.now(), out = [...L].map(([k, s]) => [k, h.pics.id(s.canvas, s.ver, now)]);
  if (h.scr && h.scr.length === out.length && out.every((o, i) => o[0] === h.scr[i][0] && o[1] === h.scr[i][1])) return h.scr;
  return (h.scr = out);
}

// The view closing: the worker goes with it.
export function disposeFoot(id) {
  REMOTE_VP.delete(id);
  const h = HOSTS.get(id);
  if (!h) return;
  HOSTS.delete(id);
  h.mirror?.remove();
  h.ov?.remove();
  try { h.w.terminate(); } catch { /* gone */ }
}

// For __footPerf and the console: the worker's paint time since the last ask, and its window.__* tools.
/** How many frames the worker's painted, for something that has to be seen to have happened (freelook-view.js goneT). */
export function footPainted(id) { return HOSTS.get(id)?.n ?? 0; }
// The street as the worker has it, for the loading veil (freelook-view.js veilReady): false while it's drawn from a hand
// built with the bake still loading, or before the first hand after a start. A view the worker doesn't paint is ready.
export function footReady(id) {
  const h = HOSTS.get(id);
  return !h || !h.on || h.priming || h.worldIn !== false;
}
// Whether the room you're in is whole on the worker's picture (its walls, and a vat hall's fluid), for the loading cover
// (freelook-view.js freelookRoomsReady).
export function footRoomUp(id, key) { const h = HOSTS.get(id); return !!h && h.on && !h.priming && h.roomUp === key; }
// How long, in ms, the street's worker has been painting with its street in and no frame of a build (CALM_MS or more):
// what's waited for before a shot that mustn't stutter starts (freelook-view.js owFilmTick). Infinity when the worker
// isn't painting. A build's frames are 0.3 to 2 s; CALM_MS is well over a slow machine's ordinary frame, so a weak
// GPU at 15 fps is calm too.
const CALM_MS = 150;
export function footCalmFor(id) {
  const h = HOSTS.get(id);
  if (!h || !h.on || h.priming) return Infinity;
  return h.calmAt ? performance.now() - h.calmAt : 0;
}
export function footWorkerStats(id) {
  const h = HOSTS.get(id);
  if (!h) return null;
  // (the median and the worst beside the mean: a city still building has a few frames of seconds that drown the rest)
  const L = h.list.slice().sort((a, b) => a - b);
  const out = { on: h.on, ready: h.ready, failed: h.failed, n: h.n, ms: h.n ? +(h.ms / h.n).toFixed(2) : 0,
    p50: L.length ? +L[L.length >> 1].toFixed(2) : 0, max: L.length ? +L[L.length - 1].toFixed(2) : 0, dropped: [...h.drop],
    // whether the page's own scene is still kept behind the worker (keepPage, FOOT_TUNE)
    pageKept: !!h.pageKept,
    // still waiting for its street before it takes over, and how long the last wait was (primeFrame)
    priming: !!h.priming, primeTook: h.primeTook ?? null,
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
