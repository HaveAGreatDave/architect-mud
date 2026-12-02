// THE CINEMATIC INTRO's page (docs/systems-codex.md): from the cold open to the moment you first do something in the
// In Between, the page is a film, not the game's interface. The cold open's gate offers full screen (the whole page,
// so it's still full screen when the In Between is drawn under the white); `body.cine-intro` then hides the header,
// the sidebar and the log, and full screen also the command box, leaving the 3-D view to fill it. It ends once the
// player closes the view themselves (freelook-view.js closeFreelook byPlayer); being printed at the podium no longer
// ends it, so the whole of the In Between and the Lattice stays a film (David, 2026-11-30). A phone and the log rung
// never start it, and nothing stays hidden past CINE_MAX_MS.
//
// It's a page mode beside bigscreen.js's, not that one: bigscreen belongs to a seat and is cleared when a seat closes.
// The rules are `body.cine-intro` in styles.css.

const ON = 'cine-intro', FULL = 'cine-intro-full', BAR = 'cine-intro-bar';
const CINE_MAX_MS = 15 * 60 * 1000;
let wantFull = false, started = false, timer = 0;

const doc = () => document;
const fsEl = () => doc().fullscreenElement || doc().webkitFullscreenElement || null;
export const canFullscreen = () => !!(doc().fullscreenEnabled || doc().webkitFullscreenEnabled) && !document.body.classList.contains('compact');
export const isFullscreen = () => !!fsEl();

// the gate's button (a user gesture, which full screen needs): the whole page, so the In Between comes in full screen
export function toggleIntroFullscreen() {
  const el = doc().documentElement;
  if (fsEl()) { wantFull = false; (doc().exitFullscreen || doc().webkitExitFullscreen)?.call(doc())?.catch?.(() => {}); return false; }
  wantFull = true;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  try { req?.call(el)?.catch?.(() => { wantFull = false; }); } catch { wantFull = false; }
  return true;
}

function paintFull() {
  document.body.classList.toggle(FULL, started && isFullscreen());
}
// left full screen (Escape does that): the header comes back, so log out is in reach
function onFullChange() { paintFull(); if (started && !isFullscreen()) document.body.classList.add(BAR); }
// Escape during the film brings the header back too (David, 2026-11-30)
function onKey(e) { if (started && e.key === 'Escape') document.body.classList.add(BAR); }

// the film starts (playIntroCinematic): the page's chrome goes now, under the cold open, so it never flashes back
export function startCineIntro() {
  if (started || document.body.classList.contains('compact')) return;
  started = true;
  document.body.classList.add(ON);
  paintFull();
  doc().addEventListener('fullscreenchange', onFullChange);
  window.addEventListener('keydown', onKey, true);
  timer = setTimeout(endCineIntro, CINE_MAX_MS);
  // a way out of the film from the header (shown once the header is back): the sidebar and log return at once
  const fb = document.getElementById('feedback-btn');
  if (fb && !document.getElementById('cine-side-btn')) {
    const b = Object.assign(document.createElement('button'), { id: 'cine-side-btn', type: 'button', textContent: '◧', title: 'Show the sidebar' });
    b.setAttribute('aria-label', 'Show the sidebar');
    b.addEventListener('click', (e) => { e.preventDefault(); endCineIntro(); });
    fb.before(b);
  }
  // the page's views measure their box on resize: tell them it changed
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}


// over: the interface comes back (in full screen still, if you chose it)
export function endCineIntro() {
  if (!started) return;
  started = false;
  clearTimeout(timer);
  doc().removeEventListener('fullscreenchange', onFullChange);
  window.removeEventListener('keydown', onKey, true);
  document.body.classList.remove(ON, FULL, BAR);
  document.getElementById('cine-side-btn')?.remove();
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}

// the film never reaches the In Between in 3-D (the log rung, the text rung): it ends with the cold open
export function cineIntroWanted() { return wantFull; }
