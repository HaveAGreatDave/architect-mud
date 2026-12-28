// The thunder for a strike no view heard from its own position: the text screen, a menu, any view
// with no ear of its own. Heard from the body, `d` tiles off, the time after the flash its distance
// says. See the THUNDER note in client/shared/strike-feed.js.
import { thunderClaimed, THUNDER_HEARD_TILES, THUNDER_NEAR, THUNDER_FAR, THUNDER_NEAR_TILES } from '../../shared/strike-feed.js';
import { thunderDelay } from '../../shared/window-sky.js';

const pick = (a) => a[(Math.random() * a.length) | 0];

export function thunderFor(strike) {
  const d = strike?.d;
  if (d == null || !(d < THUNDER_HEARD_TILES)) return;
  setTimeout(() => {
    // a view that came up in the meantime heard it already
    if (thunderClaimed()) return;
    playThunderAt(d);
  }, thunderDelay(d) * 1000);
}

// One clap `d` tiles away. `opts` passes through to playSample (a position, say).
export function playThunderAt(d, opts = {}, through = 1) {
  const ae = window.AudioEngine; if (!ae?.playSample) return;
  const key = pick(d < THUNDER_NEAR_TILES ? THUNDER_NEAR : THUNDER_FAR);
  const gain = through * (0.25 + 0.6 * Math.exp(-d / 22));
  try { ae.playSample({ id: 'smp_field_' + key, snes_bits: 0, category: 'ambient', priority: 4, config: { gain: 1 } }, { gain, outside: 'loud', ...opts }); } catch { /* no audio */ }
}
