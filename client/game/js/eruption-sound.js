// An eruption heard: the ground's rumble as it builds, the blast, and the roar after it, each reaching
// you as late as thunder from that far would (thunderDelay). The times are the eruption's own
// (client/shared/eruption.js), so what you hear is what the mountain did, only later.
import { eruptionSlot, BUILD, SLIDES } from '../../shared/eruption.js';
import { thunderDelay } from '../../shared/window-sky.js';
import { fieldCall } from '../../shared/field-recordings.js';

const HEARD_TILES = 340;
const noise = (seed, colour, type, freq, q, gain, a, d, more = {}) => ({ waveform: 'noise', noiseMix: 1, noise: colour, noiseSeed: seed, gain, filter: { type, freq, q }, adsr: { a, d, s: 0, r: 0.3 }, ...more });
const drop = (from, to, time, gain, d, more = {}) => ({ waveform: 'sine', freq: from, pitchBend: { to, time }, gain, adsr: { a: 0.002, d, s: 0, r: 0.2 }, ...more });
// Each has something over 300 Hz in it, or a laptop plays nothing.
const wobble = (rate, seed, amount) => ({ mods: [{ id: 'w', type: 'rand', rate, smooth: true, seed, to: [{ param: 'amp', amount }] }] });
const CUES = {
  // the ground, before anything shows
  shake: { duration: 7, layers: [
    noise(11, 'brown', 'lowpass', 95, 0.7, 0.26, 2.4, 4.4, wobble(3.1, 5, 0.45)),
    noise(12, 'pink', 'bandpass', 330, 0.7, 0.19, 2.8, 3.8, wobble(4.3, 6, 0.6))] },
  // it goes
  blast: { duration: 9, layers: [
    fieldCall('volcano_blast', 0, -13),   // a real one, Mount Yasur's, over the synth's weight (mountain-audio.js has the roar)
    drop(120, 34, 0.35, 0.20, 1.8), noise(21, 'white', 'lowpass', 1600, 0.5, 0.20, 0.004, 0.6),
    noise(22, 'brown', 'lowpass', 170, 0.7, 0.26, 0.02, 5.8), drop(80, 30, 0.5, 0.12, 1.5, { delay: 0.8 }),
    noise(23, 'pink', 'bandpass', 520, 0.5, 0.26, 0.03, 4.2, { delay: 0.1, width: 0.7 })] },
  // and keeps going
  roar: { duration: 8, layers: [
    noise(31, 'brown', 'lowpass', 140, 0.7, 0.24, 1.6, 6.2, wobble(2.2, 9, 0.5)),
    noise(32, 'pink', 'bandpass', 560, 0.5, 0.21, 2, 5.6, { width: 0.8, ...wobble(3.4, 10, 0.4) }), drop(70, 32, 0.4, 0.09, 1.2, { delay: 2.7 })] },
  // steam, let go through a narrow place
  jet: { duration: 9, layers: [
    noise(41, 'white', 'bandpass', 1900, 0.6, 0.15, 0.25, 8, { width: 0.6, ...wobble(5.2, 12, 0.35) }),
    noise(42, 'pink', 'bandpass', 620, 0.6, 0.20, 0.4, 8, wobble(3.0, 13, 0.4)), noise(43, 'brown', 'lowpass', 130, 0.7, 0.20, 0.3, 7)] },
  // an avalanche: it comes up slowly, and it's all in the ground
  slide: { duration: 15, layers: [
    noise(51, 'brown', 'lowpass', 120, 0.7, 0.30, 5, 9, wobble(1.7, 15, 0.4)),
    noise(52, 'pink', 'bandpass', 420, 0.5, 0.20, 5.5, 8.5, { width: 0.9, ...wobble(6.1, 16, 0.5) })] },
  // lightning in the ash: short, dry and close together
  crackle: { duration: 2.4, layers: [
    noise(61, 'white', 'highpass', 900, 0.5, 0.16, 0.002, 0.09), noise(62, 'white', 'bandpass', 1500, 0.5, 0.14, 0.002, 0.14, { delay: 0.17 }),
    noise(63, 'pink', 'bandpass', 700, 0.5, 0.18, 0.004, 1.5, { delay: 0.2 }), noise(64, 'brown', 'lowpass', 180, 0.7, 0.18, 0.02, 2, { delay: 0.2 })] },
};
export const eruptionCues = CUES;
// What plays when, in the seconds of the eruption `s` (eruptionSlot). The roar overlaps itself until it dies.
export function eruptionScore(s) {
  const end = s.last, soft = (t) => (t > end * 0.55 ? 0.6 : 1);
  if (s.kind === 'steam') return [['shake', 3, 0.4], ['shake', 10, 0.5], ['jet', BUILD - 2, 0.8], ['jet', BUILD + 4, 1], ['jet', BUILD + 11, 0.9], ['jet', BUILD + 19, 0.6], ['jet', BUILD + 27, 0.35]];
  if (s.kind === 'overflow') {
    const out = [['shake', 4, 0.4], ['shake', 11, 0.5]];
    for (let t = BUILD; t < end - 12; t += 7) out.push(['roar', t, 0.4 * soft(t)]);
    return out;
  }
  if (s.kind === 'blast') {
    const out = [['shake', 1, 0.8], ['shake', 6, 1], ['shake', 11, 1], ['shake', 14.5, 1], ['blast', BUILD, 1], ['blast', BUILD + 1.1, 0.8], ['blast', BUILD + 5, 0.7]];
    for (let t = BUILD + 4; t < end - 12; t += 6.5) out.push(['roar', t, soft(t)]);
    for (let i = 0, t = BUILD + 16; t < end * 0.8; i++, t += 6 + (i * 5) % 9) out.push(['crackle', t, 0.5 + 0.1 * (i % 5)]);
    for (const t of SLIDES) out.push(['slide', BUILD + t, 0.9], ['slide', BUILD + t + 11, 0.7]);
    return out;
  }
  const out = [['shake', 1, 0.6], ['shake', 7, 0.8], ['shake', 12.5, 1], ['blast', BUILD, 1]];
  for (let t = BUILD + 4, i = 0; t < end - 12; t += 6.5, i++) out.push([i % 5 === 3 ? 'blast' : 'roar', t, (i % 5 === 3 ? 0.6 : 0.85) * soft(t)]);
  return out;
}
let last = null;   // the latest moment already listened to, on the eruption's clock and slot
// Called each frame by the view that hears from where it stands. `d` tiles from the summit, `through`
// what a room's walls let in, `spot` where it is for the panner.
export function hearEruption(spec, ms, d, through = 1, spot = null) {
  if (!spec || !(d < HEARD_TILES)) { last = null; return; }
  const at = ms - thunderDelay(d) * 1000, s = eruptionSlot(spec, Math.floor(at / 1000 / spec.every)), t = (at - s.start) / 1000;
  const from = last && last.n === s.n ? last.t : t - 0.1;
  last = { n: s.n, t };
  if (!(t > 0) || t - from > 2 || t > s.last) return;   // a view that opens late, or a tab that slept, doesn't catch up on what it missed
  const gain = through * s.size * (0.10 + 0.80 * Math.exp(-d / 95)) * (1 - Math.max(0, d - HEARD_TILES * 0.8) / (HEARD_TILES * 0.2));
  const muffle = Math.min(3, d / 110);   // the air takes the top off it
  for (const [id, when, g] of eruptionScore(s)) {
    if (when <= from || when > t) continue;
    try { window.AudioEngine?.playSfx?.({ id: 'eruption-' + id, category: 'ambient', priority: 5, config: CUES[id] }, gain * g, spot ? { position: spot, rolloff: 0, doppler: false, muffle, outside: 'loud' } : { muffle, outside: 'loud' }); } catch { /* no audio */ }
  }
}
