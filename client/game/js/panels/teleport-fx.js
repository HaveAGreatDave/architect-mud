// The teleport effect over whichever 3D view is up (GLASS, ROOM, a seat): the old scene tears into
// static and folds to a line of light, the move is applied, and the new scene unfolds out of the line.
//
// Engine code, no renderer imported: the view is found as the largest visible canvas on the page, and
// every view hears `thomas:teleport` (detail.phase 'out' | 'in', detail.zone) if it wants its own part.
// With no 3D view up, the move is applied at once and nothing is drawn.
import { loadCss } from '../../../shared/dom.js';

const OUT_MS = 520;
const IN_MS = 640;
let cssReady = null;

function ensureCss() {
  if (!cssReady) cssReady = loadCss(new URL('./teleport-fx.css', import.meta.url)).then((css) => {
    if (!css || document.getElementById('tpfx-css')) return;
    const s = document.createElement('style');
    s.id = 'tpfx-css';
    s.textContent = css;
    document.head.appendChild(s);
  });
  return cssReady;
}

// The 3D view on screen: the biggest canvas with a real size that isn't hidden.
function findView() {
  let best = null, area = 0;
  for (const c of document.querySelectorAll('canvas')) {
    const r = c.getBoundingClientRect();
    const a = r.width * r.height;
    if (a < 200 * 150 || r.bottom <= 0 || r.right <= 0) continue;
    const cs = getComputedStyle(c);
    if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
    if (a > area) { area = a; best = c; }
  }
  return best;
}

function play(canvas, phase, ms) {
  const r = canvas.getBoundingClientRect();
  const fx = document.createElement('div');
  fx.className = `tpfx tpfx-${phase}`;
  fx.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;--tpfx-ms:${ms}ms`;
  fx.innerHTML = '<div class="tpfx-noise"></div><div class="tpfx-line"></div>';
  document.body.appendChild(fx);
  canvas.style.setProperty('--tpfx-ms', `${ms}ms`);
  canvas.classList.remove('tpfx-canvas-out', 'tpfx-canvas-in');
  canvas.classList.add(`tpfx-canvas-${phase}`);
  return new Promise((res) => setTimeout(() => {
    fx.remove();
    if (phase === 'in') canvas.classList.remove('tpfx-canvas-in');
    res();
  }, ms));
}

let busy = false;

// Plays the jump out, calls apply() (the ordinary move handling), then plays the jump in on whatever
// view is up afterwards. apply() always runs, and runs exactly once.
export async function teleportTransition(zone, apply) {
  const before = busy ? null : findView();
  if (!before) { apply(); return; }
  busy = true;
  try {
    await ensureCss();
    window.dispatchEvent(new CustomEvent('thomas:teleport', { detail: { phase: 'out', zone } }));
    await play(before, 'out', OUT_MS);
  } catch { /* the effect is decoration; the move still happens */ }
  before.classList.remove('tpfx-canvas-out');
  apply();
  try {
    // A frame for the view to swap its scene (or for a new view's canvas to mount).
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const after = findView();
    window.dispatchEvent(new CustomEvent('thomas:teleport', { detail: { phase: 'in', zone } }));
    if (after) await play(after, 'in', IN_MS);
  } catch { /* as above */ }
  busy = false;
}
