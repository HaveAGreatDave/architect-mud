// WHICH VIEW DRAWS A ROOM: GLASS (one-world, the room drawn inside the city) or ROOM (the Room Stage). The player's
// choice, kept in this browser. 'glass' is the default and leaves one-world's own rules in charge (freelook-view.js
// oneWorldRoom); 'room' sends every room to the Stage. The toggle sits beside Arrange in the Stage's top bar and in the
// street view's chips on foot, and a press re-asks for the room (`room`), so the other view opens on it at once.

import { loadCss } from '../../../shared/dom.js';

// the sheet loads when a toggle is first drawn, not on import: fps-meter.js reads the setting at boot
function ensureStyles() {
  if (typeof document === 'undefined' || document.getElementById('interior-view-css')) return;
  const st = document.createElement('style'); st.id = 'interior-view-css'; document.head.appendChild(st);
  loadCss(new URL('./interior-view.css', import.meta.url)).then((css) => { st.textContent = css; }).catch(() => {});
}

const KEY = 'interiorView';
let mode = 'glass';
try { if (localStorage.getItem(KEY) === 'room') mode = 'room'; } catch {}

export const interiorView = () => mode;
export function setInteriorView(m) {
  mode = m === 'room' ? 'room' : 'glass';
  try { localStorage.setItem(KEY, mode); } catch {}
  return mode;
}

// The toggle's markup: two halves, the view in use pressed. `cls` is the view's own button class.
export function interiorToggleHTML(cls) {
  ensureStyles();
  const b = (m, label, tip) => `<button type="button" data-iv="${m}" aria-pressed="${mode === m}" title="${tip}">${label}</button>`;
  return `<span class="${cls} iv-toggle" role="group" aria-label="Draw rooms in">`
    + b('glass', 'GLASS', 'Walk rooms inside the city, in GLASS')
    + b('room', 'ROOM', 'Open rooms on the Room Stage')
    + '</span>';
}

// Wire a toggle: a press on the other half switches and calls `reopen` to have the room drawn again.
export function bindInteriorToggle(el, reopen) {
  if (!el) return;
  const paint = () => el.querySelectorAll('[data-iv]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.iv === mode)));
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-iv]');
    if (!b) return;
    b.blur();
    if (b.dataset.iv === mode) return;
    setInteriorView(b.dataset.iv); paint(); reopen?.();
  });
  paint();
}
