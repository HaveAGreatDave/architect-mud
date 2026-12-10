// A SCAVENGED FIND, DEALT LIKE A PACK CARD. There's no scanner or HUD: scavenging is the one
// verb (`scavenge`, F in the 3-D view), the body plays the hand or shovel clip, and the text log
// carries the rest, as in the text game. When the server says you found something
// (`scavenge_state { result: 'found', found, dug }`, plugins/scavenging), a face-down card slides
// in over the picture, flips to the item and goes after a few seconds or a click, in the manner of
// cardpack.js's reveal. It decides nothing.
//
// It's inside the fullscreen element when there is one, or the browser wouldn't draw it;
// 'hud-keep' keeps it in big screen.
import { loadCss } from '../../../shared/dom.js';
import { sfx, esc } from './minigame-common.js';

await loadCss(new URL('./scavenge-panel.css', import.meta.url));

const HOLD_MS = 3800;
let el = null, timers = [];


function place() {
  if (!el) return;
  const fs = document.fullscreenElement || document.webkitFullscreenElement;
  const home = fs && fs !== document.documentElement ? fs : document.body;
  if (el.parentNode !== home) home.appendChild(el);
}
document.addEventListener('fullscreenchange', place);
document.addEventListener('webkitfullscreenchange', place);

function clear() { timers.forEach(clearTimeout); timers = []; }
function later(fn, ms) { timers.push(setTimeout(fn, ms)); }

function dismiss() {
  if (!el) return;
  clear();
  el.classList.add('out');
  const gone = el;
  setTimeout(() => { gone.remove(); if (el === gone) el = null; }, 380);
}

function reveal(name, dug) {
  if (el) { clear(); el.remove(); }
  el = document.createElement('div');
  el.id = 'scav-find';
  el.className = `hud-keep${dug ? ' dug' : ''}`;
  el.innerHTML = `<div class="sf-flash"></div><div class="sf-ring"></div>
    <div class="sf-card"><div class="sf-side sf-back"><span>${dug ? '⛏' : '✋'}</span></div>
      <div class="sf-side sf-front"><i class="sf-kind">${dug ? 'DUG UP' : 'TURNED UP'}</i><b class="sf-name">${esc(name)}</b><span class="sf-shine"></span></div></div>`;
  el.addEventListener('pointerdown', (e) => { e.stopPropagation(); dismiss(); });
  place();
  sfx('cards-slide');
  requestAnimationFrame(() => el?.classList.add('in'));
  later(() => {
    if (!el) return;
    el.classList.add('flipped');
    sfx(dug ? 'cards-flip-uncommon' : 'cards-flip-common');
  }, 520);
  later(dismiss, 520 + HOLD_MS);
}

/** The `scavenge_state` message: only a find shows anything. */
export function onScavengeState(m) {
  if (m.result === 'found' && m.found) reveal(m.found, !!m.dug);
}
