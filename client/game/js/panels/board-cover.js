// GETTING IN WITHOUT A LOADING SCREEN. A seat that opens over the street on foot (the cockpit of a hover car or a
// bike, typed `embark` or F beside it) used to drop the street and show the seat's loading veil while its first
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

const CSS = await loadCss(new URL('./board-cover.css', import.meta.url));

const MIN_MS = 520;      // held at least this long, so a warm seat still reads as a move, not a cut
const MAX_MS = 20000;    // and lifted regardless after this
const FADE_MS = 480;     // the fade onto the seat (board-cover.css .bc-out)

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

// A copy of `src` on a 2-D canvas, or null when it won't copy or came out empty (a canvas handed to a worker, a
// lost context). Sampled small to tell: an all-clear copy would be a black window, which is the thing being fixed.
function still(src) {
  try {
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    const x = c.getContext('2d');
    if (!x) return null;
    x.drawImage(src, 0, 0);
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
// (its veil is `<id>-veil`): the cover lifts when that veil does, or at once if the seat never puts one up. `alive`
// says the seat is still open; when it stops, the cover goes. Returns true if a cover went up.
export function coverBoarding(veilId, { alive = () => true } = {}) {
  if (typeof document === 'undefined') return false;
  let src = null, pic = null;
  for (const c of streetCanvases()) { pic = still(c); if (pic) { src = c; break; } }
  if (!pic) return false;
  const pane = document.getElementById('area-content');
  const r = (pane || src).getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return false;
  dropCover(true);
  ensureCss();
  const wrap = document.createElement('div');
  wrap.className = 'board-cover'; wrap.setAttribute('aria-hidden', 'true');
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
  const step = (now) => {
    if (_live !== me) return;
    if (!alive()) { dropCover(true); return; }
    if (now - t0 > MAX_MS) { dropCover(false); return; }
    // ⚠ THE SEAT CAN BE OUT OF THE PAGE FOR A FRAME. The street, closing, empties the pane it was mounted in
    // (freelook-view.js closeFreelook) after the seat has written it, and the seat's frame loop puts its root back.
    // Read in that gap, the veil is "gone" and the cover lifted onto a loading screen.
    const seat = document.getElementById(veilId);
    if (seat && seat.isConnected) {
      const v = document.getElementById(veilId + '-veil');
      const up = v && v.isConnected && !v.classList.contains('ws-veil-out');
      if (!up && now - t0 >= MIN_MS) { dropCover(false); return; }
    }
    me.raf = requestAnimationFrame(step);
  };
  me.raf = requestAnimationFrame(step);
  return true;
}

// The cover off: faded onto the seat, or gone at once (`now`).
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
