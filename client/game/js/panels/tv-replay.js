// WHAT GOES OVER A REPLAY on a highlight show (docs/systems-broadcast.md, "The highlight shows"): the bug that says it's
// a replay, which angle and how slow; the score as it stood; who did it, with his night's numbers coming on under his
// name the second time through; a ring and a name on him where the picture stops; and the wipe between two angles.
//
// tv-showcard.js prints the markup and this keeps it to the deck: `deckState()` of the view the play's running in
// (gameday-rink.js, gameday-grandstand.js) says which pass is on, when it cuts and where the man is. Nothing here knows a
// sport. Everything's placed with left and top: the wall set's painter (page-paint.js) draws no transforms.

import { WIPE } from './replay-deck.js';

const WAIT_MOST = 5;       // s: a play not rolled by now drops its title plate anyway

// `r` the page's `replay`, `h` the TV's helpers (tv-showcard.js showCardHtml). The live picture goes in .sc-live.
export function replayHtml(fx, h) {
  const r = fx.replay || {}, { esc } = h, club = (n) => h.colour(n, fx.sport) || fx.colour;
  const side = (t, v, other) => `<span class="rp-club${v > other ? ' up' : ''}" style="--club:${club(t?.name)}">${h.crest(t?.name, 26, 'sc-crest') || ''}<i>${esc(short(t?.name))}</i><b>${v ?? 0}</b></span>`;
  const s = r.score;
  return `<div class="sc-replay is-live" style="--club:${club(r.team)}"><div class="sc-pic"><div class="sc-live"></div></div>` +
    `<div class="rp-ring" hidden></div><div class="rp-name" hidden><b>${esc(r.player || '')}</b></div>` +
    `<div class="rp-top"><div class="rp-bug"><em>${esc(fx.show || '')}</em><b><i></i>REPLAY</b><span class="rp-angle"></span><u></u></div>` +
    (s ? `<div class="rp-sb">${side(fx.away, s[0], s[1])}${side(fx.home, s[1], s[0])}<span class="rp-when">${esc([r.section, r.clock].filter(Boolean).join(' '))}</span></div>` : '') + `</div>` +
    `<div class="rp-l3">${r.rank ? `<div class="rp-rank"><i>No.</i><b>${r.rank | 0}</b></div>` : ''}<div class="rp-who">` +
    `<div class="rp-kind"><b>${esc(r.label || 'THE PLAY')}</b>${r.tag ? `<i>${esc(r.tag)}</i>` : ''}</div>` +
    `<div class="rp-man">${h.crest(r.team, 40, 'sc-crest') || ''}<b>${esc(r.player || '')}</b><span>${esc(r.team || '')}</span></div>` +
    `${(r.chips || []).length ? `<div class="rp-chips">${r.chips.slice(0, 4).map(([k, v]) => `<span><i>${esc(k)}</i><b>${esc(v)}</b></span>`).join('')}</div>` : ''}</div></div>` +
    `<div class="rp-plate"><div class="rp-plate-in">${h.crest(r.team, 120, 'sc-crest') || ''}<div><i>${esc(fx.away?.name || '')} at ${esc(fx.home?.name || '')}</i><b>${esc(r.label || 'REPLAY')}</b><span>${esc(r.player || '')}</span></div></div></div>` +
    `<div class="rp-wipe" hidden><i></i><i></i><i></i></div></div>`;
}
// 'The Marquee Mastodons' as a bug says it
const short = (n) => { const w = String(n || '').split(/\s+/).filter(Boolean); return w.length ? w[w.length - 1] : ''; };

const pct = (v) => `${(v * 100).toFixed(2)}%`;
const SWISH = { id: 'tv_replay_wipe', category: 'tv', priority: 3, config: { duration: 0.6, layers: [
  { waveform: 'sine', noiseMix: 1, gain: 0.07, adsr: { a: 0.16, d: 0.26, s: 0, r: 0.12 }, filter: { type: 'bandpass', freq: 1500, q: 0.8 } },
  { waveform: 'sine', freq: 82, gain: 0.12, adsr: { a: 0.2, d: 0.3, s: 0, r: 0.1 }, pitchBend: { to: 48, time: 0.3 } },
] } };
export const swish = () => { try { globalThis.window?.AudioEngine?.playSfx(SWISH); } catch { /* no sound yet */ } };

// Keep `root` (a .sc-replay.is-live) to the deck. `state()` gives deckState(), `still` holds the wipes. Returns a stop.
export function followDeck(root, state, { still = false } = {}) {
  const $ = (s) => root.querySelector(s), ring = $('.rp-ring'), name = $('.rp-name'), wipe = $('.rp-wipe'), pips = $('.rp-bug u'), angle = $('.rp-angle');
  const said = name.firstElementChild, slabs = [...wipe.children], t0 = performance.now();
  let raf = 0, pass = -1, up = false, was = 0;
  const put = (el, k, v) => { if (el.style[k] !== v) el.style[k] = v; };
  function step() {
    if (!root.isConnected) return;
    raf = requestAnimationFrame(step);
    const s = state();
    // (still being rolled, the title stays up; with no roll at all, the view's drawing it some other way)
    if (!s?.ready) { if (!s && !up && performance.now() - t0 > WAIT_MOST * 1000) { up = true; root.classList.add('up'); } return; }
    if (!up) { up = true; root.classList.add('up'); }
    if (s.i !== pass) {
      pass = s.i;
      root.dataset.pass = String(pass);
      angle.textContent = s.label;
      root.classList.toggle('slow', s.rate < 1);
      if (pips.children.length !== s.n) pips.innerHTML = '<i></i>'.repeat(s.n);
      [...pips.children].forEach((p, i) => p.classList.toggle('on', i <= pass));
    }
    // the wipe: the slabs go across with the cut under the middle of them
    const k = still || !Number.isFinite(s.cut) ? -1 : (s.cut + WIPE / 2) / WIPE, on = k >= 0 && k <= 1;
    if (on && was <= 0) swish();
    was = on ? 1 : 0;
    if (wipe.hidden === on) wipe.hidden = !on;
    if (on) slabs.forEach((el, i) => put(el, 'left', pct(-1.5 + 2.9 * Math.min(1, Math.max(0, k * 1.12 - i * 0.06)))));
    // the ring round him, and his name over his head
    const at = s.spot, show = !!at && at.x > -0.05 && at.x < 1.05 && at.y > 0 && at.y < 1.15;
    if (show && at.name && said.textContent !== at.name) said.textContent = at.name;
    if (ring.hidden === show) ring.hidden = name.hidden = !show;
    if (show) {
      const tall = Math.max(0.05, Math.min(0.9, at.y - at.hy));
      put(ring, 'left', pct(at.x)); put(ring, 'top', pct(at.y));
      ring.style.setProperty('--tall', tall.toFixed(3));
      put(name, 'left', pct(Math.min(0.86, Math.max(0.14, at.hx)))); put(name, 'top', pct(Math.max(0.2, at.hy)));
    }
  }
  step();
  return () => cancelAnimationFrame(raf);
}

// THE RAIL along the foot of the picture for as long as the show's on: what this is, what's next, and the scores.
export function railHtml(fx, esc) {
  const r = fx.rail || {};
  return `<b class="rl-show">${esc(fx.show || '')}</b><span class="rl-now">${esc(r.now || '')}</span>${r.next ? `<span class="rl-next"><i>NEXT</i>${esc(r.next)}</span>` : ''}` +
    `<span class="rl-scores">${(r.scores || []).map(([a, as, h, hs]) => `<span><i class="${as > hs ? 'w' : ''}">${esc(a)} ${as | 0}</i><i class="${hs > as ? 'w' : ''}">${esc(h)} ${hs | 0}</i></span>`).join('')}</span>`;
}
