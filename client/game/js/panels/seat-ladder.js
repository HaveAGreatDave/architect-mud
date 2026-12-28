// THE SEAT LADDER: how much of the page a view in #area-pane takes.
//
// ◧ hides the sidebar, ⛶ folds the command box, ⤢ is big screen (bigscreen.js). The log and a 3-D view
// never share the column: a view up always folds the log, and the quick-say box on ` shows a small copy of it
// (quick-say.js). With the command box and without it are the body classes `seat-hidepanel` and `seat-fullscreen`,
// laid out once in styles.css; a seat's own stylesheet adds what its root does under them
// (`body.seat-fullscreen .cab-wrap`). One view is up at a time, so the classes are the page's, and
// closing the view takes them down.
//
// Every seat uses this: the flight sim and the charter cabin (cockpit.js), the cab, the boat, the
// podracer, free look and the Room Stage. A seat that draws its own buttons hands them to
// `bindSeatRungs`; one that doesn't puts `seatLadderHTML` in its bar and calls `bindSeatLadder`.

import { bindBigScreenButton, exitBigScreen, setSidebarHidden, bindSidebarButton,
  BIGSCREEN_GLYPH, BIGSCREEN_TITLE, SIDEBAR_GLYPH, SIDEBAR_TITLE } from './bigscreen.js';

export const SEAT_HIDE = 'seat-hidepanel', SEAT_FULL = 'seat-fullscreen';

// The three buttons, each with `cls` plus its own class (seat-side, seat-fs, seat-big).
export function seatLadderHTML(cls) {
  return `<button class="${cls} seat-side" type="button" title="${SIDEBAR_TITLE}">${SIDEBAR_GLYPH}</button>`
    + `<button class="${cls} seat-fs" type="button" title="fullscreen, hides the command box too">⛶</button>`
    + `<button class="${cls} seat-big" type="button" title="${BIGSCREEN_TITLE}">${BIGSCREEN_GLYPH}</button>`;
}

// ⛶ on the seat's own button (a seat may have none). Opens on `start`: 'hide' (the log folded, the
// command box kept) or 'full' (both folded). There's no rung with the log up. `stop` keeps a
// click from reaching a seat that listens on its root.
export function bindSeatRungs({ fs, start = 'hide', stop = false } = {}) {
  boundAt = performance.now();
  const set = (which) => {
    const b = document.body.classList;
    b.toggle(SEAT_HIDE, which === 'hide'); b.toggle(SEAT_FULL, which === 'full');
    fs?.classList.toggle('on', which === 'full');
  };
  fs?.addEventListener('click', (e) => { if (stop) e.stopPropagation(); set(document.body.classList.contains(SEAT_FULL) ? 'hide' : 'full'); });
  set(start);
  return set;
}

// The whole ladder from `seatLadderHTML`'s buttons under `root`, and the pane claimed (a phone
// keeps #area-pane shut until a view says it owns it).
export function bindSeatLadder(root, { start = 'hide' } = {}) {
  // one view handing the pane to the next (keepSeatRung): the page stays laid out as it was
  if (kept && performance.now() - kept.t < KEEP_MS) start = kept.which;
  kept = null;
  window.dispatchEvent(new Event('pane:claimed'));
  bindBigScreenButton(root.querySelector('.seat-big'));
  bindSidebarButton(root.querySelector('.seat-side'));
  return bindSeatRungs({ fs: root.querySelector('.seat-fs'), start });
}

// A view that's about to hand the pane to another (the Room Stage to the street outside its door, and
// back) calls this instead of releaseSeatLadder: the rung stays on the page, and the next
// bindSeatLadder within KEEP_MS opens on it. The caller releases the ladder itself if nothing comes.
const KEEP_MS = 4000;
let kept = null;
export function keepSeatRung() {
  const b = document.body.classList;
  kept = { which: b.contains(SEAT_FULL) ? 'full' : 'hide', t: performance.now() };
}

// The other half, for a view that has to close before the next one can open (a vehicle's seat, panels/board-cover.js
// leaveSeat): keepSeatRung, close it, then this, all in one task, so the log never unfolds between the two.
export function holdPane() {
  if (!kept) return;
  document.body.classList.add(kept.which === 'full' ? SEAT_FULL : SEAT_HIDE);
  window.dispatchEvent(new Event('pane:claimed'));
}

// The log and the command box back, and big screen's layout with them unless the next seat is already up; the player's big
// screen and the browser's fullscreen stay for the next seat (bigscreen.js). A seat that hides the
// sidebar uses releaseSeatLadder.
// ⚠ One seat's close can come just after the next one's open, and would put the log back beside the new
// view. So when a seat bound a moment ago, look again once things settle and fold it if a view is up.
const LATE_MS = 1500, SETTLE_MS = 400;
let boundAt = -Infinity;
export function clearSeatRungs() {
  const b = document.body.classList;
  b.remove(SEAT_HIDE, SEAT_FULL);
  if (performance.now() - boundAt < LATE_MS) setTimeout(() => {
    if (document.querySelector('#area-content :is(.ws-wrap, .ul-root)') && !b.contains(SEAT_FULL)) b.add(SEAT_HIDE);
  }, SETTLE_MS);
  exitBigScreen();
}

// Gives the whole page back and releases the pane: bindSeatLadder's undo.
export function releaseSeatLadder() {
  clearSeatRungs();
  setSidebarHidden(false);
  window.dispatchEvent(new Event('pane:released'));
}
