// THE EYE ARMS, HEARD (the In Between's attendant, gl/room-people.js stalkBones): SIREN cues for small machines. Pure:
// numbers in, a `{ config: { duration, layers } }` def out, played by AudioEngine.playSfx. Nothing here knows who has
// eye arms or when they move; stalkBones decides that.
//
//   servoWhirr    an arm starting a move: a little geared motor spinning up and down, its pitch with the move's speed
//   shutterClick  an iris blinking: a dry tick as the leaves shut and a softer one as they open again

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// A servo: `speed` 0 to 1 (how fast the arm is going: higher and a little louder), `dur` seconds, `big` for the long
// back arms (lower, heavier), `pan`, `seed`. Quiet on purpose: twelve of these share a room.
export function servoWhirr({ speed = 0.5, dur = 0.35, big = false, pan = 0, seed = 1 } = {}) {
  const R = rng(seed), k = clamp(speed, 0, 1), f0 = (big ? 150 : 210) * (1 + 0.15 * R()) * (0.85 + 0.4 * k), g = (0.036 + 0.04 * k) * (big ? 1.2 : 1);
  const d = clamp(dur, 0.12, 0.8);
  const layers = [
    // the motor: a buzz through a narrow band, rising as it spins up and sinking as it stops, its gears a fast flutter
    { waveform: 'sawtooth', freq: f0 * 0.8, gain: g, pan, adsr: { a: d * 0.25, d: d * 0.5, s: 0.5, r: d * 0.25 },
      pitchBend: { to: f0 * 1.15, time: d * 0.5 }, tremolo: { rate: 38 + 20 * k, depth: 0.45 },
      filter: { type: 'bandpass', freq: 1700 + 900 * k, q: 3.5 } },
    // the gearbox's hiss
    { waveform: 'noise', noiseMix: 1, noiseSeed: (seed * 131) % 9973, gain: g * 0.6, pan, width: 0.2,
      adsr: { a: d * 0.2, d: d * 0.6, s: 0.4, r: d * 0.2 }, filter: { type: 'bandpass', freq: 3800 + 1200 * k, q: 2 } },
    // and the stop: a tiny knock as it settles
    { waveform: 'sine', freq: big ? 420 : 560, delay: d * 0.92, gain: g * 0.7, pan, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.02, curve: 'exp' },
      fm: { ratio: 2.76, index: 0.8, indexEnd: 0, time: 0.03 } },
  ];
  return { name: 'eye servo', category: 'sfx', priority: 2, config: { duration: d + 0.05, send: 0.25, layers } };
}

// An iris blink: the leaves snapping shut, and after `hold` seconds a softer tick as they open. `pan`, `seed`.
export function shutterClick({ hold = 0.2, pan = 0, seed = 1 } = {}) {
  // a mechanical "shhk", not a ping: no tones at all, only noise. The leaves sweeping (a short breathy swish), then
  // the dull knock of them landing, low and damped like a camera's mechanism inside a housing
  const R = rng(seed), g = 0.04, f =1 + 0.12 * (R() - 0.5);   // very light: six eyes blink on their own clocks
  const tick = (at, k, s) => [
    // the swish: band-limited noise rising into the stop
    { waveform: 'noise', noiseMix: 1, noiseSeed: s % 9973, delay: at, gain: g * k, pan, width: 0.15,
      adsr: { a: 0.018, d: 0.02, s: 0, r: 0.012 }, filter: { type: 'bandpass', freq: 3200 * f, q: 1.1 } },
    // the stop: a short dark thud of noise, lowpassed
    { waveform: 'noise', noiseMix: 1, noiseSeed: (s * 3 + 1) % 9973, delay: at + 0.018, gain: g * 1.6 * k, pan,
      adsr: { a: 0.0008, d: 0.022, s: 0, r: 0.015, curve: 'exp' }, filter: { type: 'lowpass', freq: 1400 * f, q: 1.4 } },
    // and the grit of metal on metal in that same instant
    { waveform: 'noise', noiseMix: 1, noiseSeed: (s * 5 + 2) % 9973, delay: at + 0.018, gain: g * 0.6 * k, pan,
      adsr: { a: 0.0005, d: 0.008, s: 0, r: 0.006, curve: 'exp' }, filter: { type: 'bandpass', freq: 5200 * f, q: 2 } },
  ];
  return { name: 'eye shutter', category: 'sfx', priority: 2, config: { duration: hold + 0.06, send: 0.2, layers: [...tick(0, 1, seed * 7), ...tick(hold, 0.55, seed * 13)] } };
}
