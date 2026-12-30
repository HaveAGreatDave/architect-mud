// STANDING AT A CONSOLE IN A ROOM (client/shared/helm-console.js CONSOLES): what a ship's helm (panels/room-helm.js) and her
// engine control board (panels/room-engines.js) both need. The strip of keys along the top of the picture, and which
// control is under a point of it. Neither knows what any control does: `act(what, by)` is the panel's own.
import { loadCss } from '../../../shared/dom.js';

const CSS = await loadCss(new URL('./room-helm.css', import.meta.url));

/** The strip. `down` is the panel's Map of what's held (key or button -> its hand). */
export function consoleStrip({ host, act, down }) {
  if (CSS && !document.getElementById('room-helm-css')) { const s = document.createElement('style'); s.id = 'room-helm-css'; s.textContent = CSS; document.head.appendChild(s); }
  let strip = null, tip = null;
  return {
    show(C) {
      if (strip || !host) return;
      strip = document.createElement('div'); strip.className = 'rh-strip';
      tip = document.createElement('p'); tip.className = 'rh-tip'; strip.appendChild(tip);
      const row = document.createElement('div'); row.className = 'rh-row'; strip.appendChild(row);
      for (const [keys, words] of C.hints) {
        // two keys are two buttons round one word, and one key's the whole of it
        const ks = keys.split(' '), cell = document.createElement('span'); cell.className = 'rh-cell';
        for (const key of ks) {
          const h = C.hands[key === 'SPACE' ? ' ' : key.toLowerCase()], b = document.createElement('button');
          b.type = 'button'; b.tabIndex = -1; b.textContent = key; b.title = words;
          // (never the focus: Space would press whichever was clicked last)
          b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (!h) return; if (h.hold) { down.set('b:' + key, h); b.setPointerCapture?.(e.pointerId); } else act(h.act, h.by); });
          for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => down.delete('b:' + key));
          cell.appendChild(b);
        }
        const w = document.createElement('i'); w.textContent = words; cell.appendChild(w); row.appendChild(cell);
      }
      host.appendChild(strip);
    },
    hide() { strip?.remove(); strip = tip = null; },
    say(t) { if (tip && tip.textContent !== t) tip.textContent = t; },
  };
}

/** The control under a point of the picture (0..1, w by h pixels), by where the table says each one is, or null. */
export function controlAt(controls, project, x, y, w, h) {
  let best = null;
  const px = (q) => { const m = project(q); return m && [m.x * w, m.y * h]; };
  for (const c of controls) {
    const m = px(c.at); if (!m) continue;
    const e = px([c.at[0] + (c.w ? c.w / 2 : c.r), c.at[1], c.at[2]]), u = px([c.at[0], c.at[1] + c.r, c.at[2]]);
    if (!e || !u) continue;
    const rx = Math.max(7, Math.hypot(e[0] - m[0], e[1] - m[1])), ry = Math.max(7, Math.hypot(u[0] - m[0], u[1] - m[1])), d = Math.hypot((x * w - m[0]) / rx, (y * h - m[1]) / ry);
    if (d <= (c.w ? 1.05 : 1.2) && (!best || d < best.d)) best = { d, c };
  }
  return best?.c || null;
}
