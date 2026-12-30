// GETTING IN WITHOUT A LOADING SCREEN. A seat that opens over the street on foot (the cockpit of a hover car or a
// bike, typed `embark` or H beside it) used to drop the street and show the seat's loading veil while its first
// frames built. This keeps the street's last frame up instead, fixed over the pane, leans the camera in a little as
// if you were ducking into the seat, and fades it off onto the seat once the seat is drawing.
//
// The lean, the shade and the bar are CSS transform and opacity animations, which the compositor runs, so they keep
// moving while the main thread is held up building the seat (the same reason glass-veil.js is built that way).
//
// It hides the wait; it doesn't shorten it. What made boarding slow was the cockpit compiling GLASS's programs on the
// page, which freelook-view.js warmSeatPrograms now does ahead of time.
//
// Engine code: it knows a canvas, a rect and a veil id, nothing about vehicles. With no street canvas to copy (a
// text room, a canvas that copies blank, a headless gate) it does nothing and the seat's own veil shows.
import { loadCss } from '../../../shared/dom.js';
import { keepWindshield, isLoaded as windshieldLoaded } from './windshield-lazy.js';
import { keepSeatRung, holdPane, releaseSeatLadder } from './seat-ladder.js';

const CSS = await loadCss(new URL('./board-cover.css', import.meta.url));

const MIN_MS = 520;      // held at least this long, so a warm seat still reads as a move, not a cut
const MAX_MS = 20000;    // and lifted regardless after this
const FADE_MS = 480;     // the fade onto the seat (board-cover.css .bc-out)
const LEAVE_MIN_MS = 60;     // getting out: up only for what the new view takes to draw
const NO_VIEW_MS = 2500;     // and no longer than this if no view's coming after all

let _live = null;

function ensureCss() {
  if (!CSS || document.getElementById('board-cover-css')) return;
  const s = document.createElement('style');
  s.id = 'board-cover-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

// The canvases showing the street on foot, top one first, or [] when the street isn't what's in the pane.
// ⚠ ON DESKTOP THE WORKER PAINTS THE STREET (glass/foot-host.js) on a canvas of its own laid over the view's, and the
// view's own `ws-canvas` under it is an unpainted 300 by 150. A placeholder canvas copies fine (drawImage draws its
// last frame), so the worker's goes first and the view's is the fallback.
function streetCanvases() {
  if (typeof document === 'undefined') return [];
  const v = document.querySelector('#area-content .fl-view');
  if (!v) return [];
  const shown = (c) => { const s = getComputedStyle(c); return s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0; };
  return [...v.querySelectorAll('canvas.foot-worker-canvas'), ...v.querySelectorAll('canvas.ws-canvas:not(.foot-worker-canvas)')]
    .filter((c) => c.isConnected && c.width > 0 && c.height > 0 && shown(c));
}

// The canvas a seat is drawing its view on: the biggest one showing that isn't the street's own (a cab has a mirror's).
function seatCanvas() {
  let best = null, area = 0;
  for (const c of document.querySelectorAll('canvas.ws-canvas')) {
    if (!c.width || !c.height || c.closest('.fl-root, .board-cover')) continue;
    const r = c.getBoundingClientRect(), a = r.width * r.height;
    if (a > area) { best = c; area = a; }
  }
  return best;
}

// A copy of `src` on a 2-D canvas, or null when it won't copy or came out empty (a canvas handed to a worker, a
// lost context). Sampled small to tell: an all-clear copy would be a black window, which is the thing being fixed.
// A cab paints its dials on a canvas of their own over the view (`ws-dash`), so that goes on top.
function still(src) {
  try {
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    const x = c.getContext('2d');
    if (!x) return null;
    x.drawImage(src, 0, 0);
    const dash = src.parentElement?.querySelector('canvas.ws-dash');
    if (dash?.width) x.drawImage(dash, 0, 0, c.width, c.height);
    const p = document.createElement('canvas'); p.width = 8; p.height = 8;
    const px = p.getContext('2d', { willReadFrequently: true });
    px.drawImage(c, 0, 0, 8, 8);
    const d = px.getImageData(0, 0, 8, 8).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i] + d[i + 1] + d[i + 2] > 6) lit++;
    return lit >= 4 ? c : null;
  } catch { return null; }
}

// Put the street's last frame up over the pane before the seat replaces it. `veilId` is the seat's windshield id
// (its veil is `<id>-veil`): the cover lifts when that veil does, or at once if the seat never puts one up. Call it before
// anything of the old view's comes down: it's laid where the pane is when it's called, and a close can move the pane. `alive`
// says the seat is still open; when it stops, the cover goes. Returns true if a cover went up.
export function coverBoarding(veilId, { alive = () => true } = {}) {
  // ⚠ THE SEAT CAN BE OUT OF THE PAGE FOR A FRAME. The street, closing, empties the pane it was mounted in
  // (freelook-view.js closeFreelook) after the seat has written it, and the seat's frame loop puts its root back.
  // Read in that gap, the veil is "gone" and the cover lifted onto a loading screen.
  return cover(streetCanvases, () => {
    const seat = document.getElementById(veilId);
    if (!seat || !seat.isConnected) return false;
    const v = document.getElementById(veilId + '-veil');
    return !(v && v.isConnected && !v.classList.contains('ws-veil-out'));
  }, { alive });
}
// And the other way: the seat's last frame up over the pane till the next view's drawn (`ready`), and the seat's scene put
// by for that view to go on with (windshield.js keepWindshield). Call it before the seat closes.
export function coverLeaving(ready) {
  const cv = seatCanvas();
  if (!cv) return false;
  const up = cover(() => [cv], ready, { lean: false });
  if (windshieldLoaded()) keepWindshield(cv.id);
  return up;
}
/**
 * GETTING OUT OF ANY VEHICLE into a 3-D view the server is about to open (`view` on the seat's close, dispatch.js).
 * `close` shuts the seat. `up` says the new view is drawn and `coming` that it's still on its way; if none comes, the
 * page is given back. `paint` is the seat's own way of putting the cover up (the cockpit draws one more frame first).
 */
export function leaveSeat(close, { up, coming = () => false, paint = coverLeaving }) {
  const t0 = performance.now();
  let ended = false;
  const here = () => {
    if (ended || up()) return (ended = true);
    if (performance.now() - t0 < NO_VIEW_MS || coming()) return false;
    releaseSeatLadder();
    return (ended = true);
  };
  keepSeatRung();
  const covered = paint(here);
  close();
  holdPane();
  // (no frame to hold up, from a seat that hadn't painted: the page still has to be given back if nothing comes)
  if (!covered) { const wait = () => { if (!here() && performance.now() - t0 < MAX_MS) setTimeout(wait, 250); }; wait(); }
}
function cover(canvases, ready, { alive = () => true, lean = true } = {}) {
  if (typeof document === 'undefined') return false;
  let src = null, pic = null;
  for (const c of canvases()) { pic = still(c); if (pic) { src = c; break; } }
  if (!pic) return false;
  const pane = document.getElementById('area-content');
  const r = (pane || src).getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return false;
  dropCover(true);
  ensureCss();
  const wrap = document.createElement('div');
  wrap.className = lean ? 'board-cover' : 'board-cover bc-leave'; wrap.setAttribute('aria-hidden', 'true');
  Object.assign(wrap.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  // the street sat where its own canvas did; the copy goes back there, inside the pane's box
  const sr = src.getBoundingClientRect();
  pic.className = 'bc-still';
  Object.assign(pic.style, { left: (sr.left - r.left) + 'px', top: (sr.top - r.top) + 'px', width: sr.width + 'px', height: sr.height + 'px' });
  wrap.appendChild(pic);
  wrap.insertAdjacentHTML('beforeend', '<div class="bc-shade"></div><div class="bc-bar"><i></i></div>');
  document.body.appendChild(wrap);
  const t0 = performance.now();
  const me = _live = { wrap, raf: 0 };
  // The pane can change size under it (a window resized, big screen coming back with the seat): the still goes with it,
  // grown evenly to fill it, never squashed.
  let at = r;
  const refit = () => {
    const n = pane?.getBoundingClientRect();
    if (!n || !(n.width > 0 && n.height > 0) || (n.left === at.left && n.top === at.top && n.width === at.width && n.height === at.height)) return;
    at = n;
    const k = Math.max(n.width / r.width, n.height / r.height), px = (v) => v + 'px';
    Object.assign(wrap.style, { left: px(n.left), top: px(n.top), width: px(n.width), height: px(n.height) });
    Object.assign(pic.style, { left: px((n.width - r.width * k) / 2 + (sr.left - r.left) * k), top: px((n.height - r.height * k) / 2 + (sr.top - r.top) * k), width: px(sr.width * k), height: px(sr.height * k) });
  };
  const step = (now) => {
    if (_live !== me) return;
    if (!alive()) { dropCover(true); return; }
    refit();
    if (now - t0 > MAX_MS) { dropCover(false); return; }
    if (now - t0 >= (lean ? MIN_MS : LEAVE_MIN_MS) && ready()) { dropCover(false); return; }
    me.raf = requestAnimationFrame(step);
  };
  me.raf = requestAnimationFrame(step);
  return true;
}

// The cover off: faded onto what's under it, or gone at once (`now`).
export function dropCover(now = false) {
  const me = _live;
  if (!me) return;
  _live = null;
  cancelAnimationFrame(me.raf);
  const w = me.wrap;
  if (now) { w.remove(); return; }
  w.classList.add('bc-out');
  setTimeout(() => w.remove(), FADE_MS + 60);
}
