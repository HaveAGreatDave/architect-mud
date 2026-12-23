// THE SPEAKING RING (docs/proposals/proximity-voice.md, phase 2): a ring of light on the ground round whoever's talking on
// voice, walking in GLASS, in a room or on the street. HTML over the picture, like the names over heads (street-tags.js,
// oneworld-speech.js). Who's talking is voice-scene.js voiceSpeaking, read off each voice as it arrives; where they stand and
// where that lands on the picture are freelook-view.js's (voiceRingsTick). Nothing here decides anything.
import { loadCss } from '../../../shared/dom.js';

const CSS = await loadCss(new URL('./voice-rings.css', import.meta.url));

// `root` the view's root. draw([{ x, y, rx, ry, k }]): each ring's middle and radii in px, `k` how loud (0..1).
export function createVoiceRings(root) {
  if (CSS && !document.getElementById('voice-rings-css')) {
    const st = document.createElement('style'); st.id = 'voice-rings-css'; st.textContent = CSS; document.head.appendChild(st);
  }
  const layer = document.createElement('div');
  layer.className = 'vr-layer';
  layer.setAttribute('aria-hidden', 'true');
  root.appendChild(layer);
  const els = [];
  const hide = (from) => { for (let i = from; i < els.length; i++) els[i].style.display = 'none'; };
  return {
    draw(rings) {
      if (layer.parentNode !== root) root.appendChild(layer);
      while (els.length < rings.length) { const el = document.createElement('div'); el.className = 'vr-ring'; layer.appendChild(el); els.push(el); }
      rings.forEach((q, i) => {
        const el = els[i];
        el.style.display = '';
        el.style.width = `${(2 * q.rx).toFixed(1)}px`;
        el.style.height = `${(2 * q.ry).toFixed(1)}px`;
        el.style.transform = `translate(${(q.x - q.rx).toFixed(1)}px, ${(q.y - q.ry).toFixed(1)}px)`;
        el.style.setProperty('--k', q.k.toFixed(2));
      });
      hide(rings.length);
    },
    clear() { hide(0); },
    dispose() { layer.remove(); },
  };
}
