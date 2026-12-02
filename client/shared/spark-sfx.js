// SPARKS OF LIGHT, HEARD (docs/proposals/the-inbetween.md, the arrival's sound): SIREN cues for a world being built out
// of sparks. Pure: numbers in, a `{ config: { duration, layers } }` def out, played by AudioEngine.playSfx. Nothing here
// knows a place; gl/room-void.js plays the strikes, room-podium.js the print, freelook-view.js the attendant's arrival (ghostPrint).
//
//   sparkPass    a spark going by: a glittering whoosh, higher as it comes and dropping as it passes (Doppler, pushed
//                well past real so it reads), from the side it comes from to the side it goes
//   sparkSplash  a spark striking a surface and the lines catching: a burst of glass pings and a fizz
//   sparkShimmer something being built while you watch: a bed of fizz and a run of glints over `dur` seconds, rising
//                (`rise` 1) or falling (-1), as a print sweeps up or down
//   ghostPrint   the attendant printed into a room ahead of you: theremin voices, a drone, a breath and a thud

// a seeded draw, so a strike sounds the same every arrival
function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// the glints' pitches: the strikes' scale, the In scale on A (A Bb D E F), high up, so the scattered pings sit inside
// the tune instead of fighting it
const GLINT = [1760, 1865, 2349, 2637, 2794, 3520, 3729, 4699, 5274, 5588];
const glintAt = (k) => GLINT[clamp(Math.round(k), 0, GLINT.length - 1)];

// A spark going past. `lead` seconds from now to its nearest (when the pitch drops), `close` 0 to 1 how near it comes
// (near is louder, and the drop sharper), `doppler` how far the pitch shifts either side (0.2 is about a fifth over
// the pass), `pan0`/`pan1` where it comes from and goes, `seed`.
export function sparkPass({ lead = 0.35, close = 0.5, doppler = 0.2, pan0 = 0, pan1 = 0, seed = 1 } = {}) {
  const R = rng(seed), f0 = glintAt(2 + R() * 4), up = 1 + doppler, down = Math.max(0.4, 1 - doppler);
  const drop = 0.05 + 0.14 * (1 - close), tail = 0.35 + 0.25 * R(), g = 0.1 + 0.16 * close;
  const twinkle = { rate: 22 + 16 * R(), depth: 0.75 };
  // (the FM thinned on a high carrier, or its sidebands fold back off the top: sfx-lint's alias)
  const fmI = 0.8 * Math.min(1, 3200 / (f0 * up));
  const layers = [
    // coming: the glitter rising out of nothing, high
    { waveform: 'sine', freq: f0 * up, gain: g, pan: pan0, adsr: { a: lead * 0.9, d: 0.05, s: 0.8, r: 0.06 }, tremolo: twinkle,
      fm: { ratio: 2, index: fmI }, filter: { type: 'highpass', freq: 1500, q: 0.7 } },
    // going: at the pass it drops, and fades off the other way
    { waveform: 'sine', freq: f0 * up, delay: lead, gain: g * 0.9, pan: pan1, adsr: { a: 0.01, d: tail, s: 0, r: 0.08, curve: 'exp' }, tremolo: twinkle,
      fm: { ratio: 2, index: fmI, indexEnd: 0.15, time: tail }, pitchBend: { to: f0 * down, time: drop }, filter: { type: 'highpass', freq: 1200, q: 0.7 } },
    // the air it moves: a breath of noise swelling to the pass and falling away, its band bright as it comes, dull as it goes
    { waveform: 'noise', noise: 'pink', noiseMix: 1, noiseSeed: (seed * 7919) % 9973, gain: 0.32 * g / 0.26, pan: pan0, width: 0.4,
      adsr: { a: lead, d: 0.02, s: 0.9, r: 0.05 }, filter: { type: 'bandpass', freq: 5200 * up, q: 1.6 } },
    { waveform: 'noise', noise: 'pink', noiseMix: 1, noiseSeed: (seed * 104729) % 9973, delay: lead, gain: 0.3 * g / 0.26, pan: pan1, width: 0.4,
      adsr: { a: 0.01, d: tail * 0.8, s: 0, r: 0.05, curve: 'exp' }, filter: { type: 'bandpass', freq: 3400 * down, q: 1.4 } },
  ];
  return { name: 'spark pass', category: 'environment', priority: 3, config: { duration: lead + tail * 0.25, send: 0.6, layers } };
}

// THE STRIKES' TUNE: one note a strike, so the room being built plays a melody. The In scale on A (A Bb D E F): the
// half steps over A and over E (Bb, F) make it hang, dreamy and a little haunted, and there's no third to say major
// or minor. As semitones over A5: a slow drift up, a turn, a long fall that keeps landing on the Bb over A without
// resolving, looped. The resolution waits for the last strike (toneFinal), which lands on A.
export const TONE_ROOT = 880;
export const TONE_TUNE = Object.freeze([
  0, 5, 1, 7, 5, 8, 7, 12,
  8, 13, 12, 8, 7, 5, 7, 1,
  12, 17, 13, 12, 8, 12, 7, 8,
  5, 7, 1, 5, 0, 1, 5, 1,
]);
export const toneNote = (i) => TONE_ROOT * Math.pow(2, TONE_TUNE[((i % TONE_TUNE.length) + TONE_TUNE.length) % TONE_TUNE.length] / 12);

// A spark striking a surface: a handful of glass pings scattered a few milliseconds apart and either side of `pan`, a
// fizz under them, and the line catching light with a quick bright rise. `size` 0 to 1 (how many and how loud: a strike
// that stands for a few at once is bigger). With `note` (Hz) the strike plays it: a bell on the note that rings, an
// octave over it quieter, and the scattered pings fewer and softer under them, so the tune is what you hear.
// With `final` it's the melody's last note: the Bb leaning into A (a Phrygian close), then A rung long with A an
// octave down under it and a fifth over, so the tune stops on home rather than trailing off.
export function sparkSplash({ size = 0.5, pan = 0, seed = 1, note = 0, final = false } = {}) {
  const R = rng(seed), n = (note ? 1 : 3) + Math.round(size * (note ? 2 : 3)), g = (0.07 + 0.09 * size) * (note ? 0.45 : 1), layers = [];
  if (final) {
    const A = TONE_ROOT, lean = 0.34;
    layers.push({ waveform: 'sine', freq: A * Math.pow(2, 1 / 12), gain: 0.14, pan, adsr: { a: 0.003, d: 0.5, s: 0, r: 0.08, curve: 'exp' }, fm: { ratio: 3.5, index: 1, indexEnd: 0.1, time: 0.4 } });
    layers.push({ waveform: 'sine', freq: A, delay: lean, gain: 0.22, pan, adsr: { a: 0.004, d: 3.2, s: 0, r: 0.3, curve: 'exp' }, fm: { ratio: 3.5, index: 1.1, indexEnd: 0.05, time: 1.6 } });
    layers.push({ waveform: 'sine', freq: A / 2, delay: lean, gain: 0.12, pan: 0, width: 0.8, adsr: { a: 0.05, d: 3.6, s: 0, r: 0.4, curve: 'exp' }, vibrato: { rate: 0.7, depth: 4 } });
    layers.push({ waveform: 'triangle', freq: A * 1.5, delay: lean + 0.06, gain: 0.04, pan: clamp(-pan, -1, 1), adsr: { a: 0.3, d: 2.4, s: 0, r: 0.3, curve: 'exp' } });
    layers.push({ waveform: 'noise', noise: 'pink', noiseMix: 1, noiseSeed: (seed * 53) % 9973, delay: lean, gain: 0.05, pan, width: 0.9,
      adsr: { a: 0.2, d: 1.6, s: 0, r: 0.3, curve: 'exp' }, filter: { type: 'bandpass', freq: 3500, q: 2, to: 1200, time: 1.6 } });
    return { name: 'spark splash final', category: 'environment', priority: 2, config: { duration: lean + 0.2, send: 0.9, layers } };
  }
  if (note) {
    layers.push({ waveform: 'sine', freq: note, gain: 0.2, pan, adsr: { a: 0.003, d: 0.9, s: 0, r: 0.08, curve: 'exp' }, fm: { ratio: 3.5, index: 1.2, indexEnd: 0.15, time: 0.5 } });
    layers.push({ waveform: 'triangle', freq: note * 2, gain: 0.06, pan: clamp(pan * 0.7, -1, 1), adsr: { a: 0.002, d: 0.45, s: 0, r: 0.06, curve: 'exp' } });
  }
  for (let i = 0; i < n; i++) {
    const f = glintAt(R() * GLINT.length), d = 0.18 + 0.4 * R();
    layers.push({ waveform: 'sine', freq: f, delay: i ? 0.008 + R() * 0.11 : 0, gain: g * (1 - i * 0.08), pan: clamp(pan + (R() - 0.5) * 0.6, -1, 1),
      adsr: { a: 0.002, d, s: 0, r: 0.05, curve: 'exp' }, fm: { ratio: 2.76, index: 1.4, indexEnd: 0, time: d * 0.6 } });
  }
  // the fizz: bright noise, gone in a tenth of a second
  layers.push({ waveform: 'noise', noiseMix: 1, noiseSeed: (seed * 31) % 9973, gain: 0.12 * (0.5 + size), pan, width: 0.7,
    adsr: { a: 0.001, d: 0.09 + 0.05 * size, s: 0, r: 0.04, curve: 'exp' }, filter: { type: 'highpass', freq: 6500, q: 0.7 } });
  // the line catching: a soft swept tone up, the light running out along it
  const fl = 900 + 500 * R();
  layers.push({ waveform: 'triangle', freq: fl, gain: 0.05 + 0.05 * size, pan, adsr: { a: 0.004, d: 0.22, s: 0, r: 0.05, curve: 'exp' }, pitchBend: { to: fl * 2.4, time: 0.18 } });
  return { name: 'spark splash', category: 'environment', priority: 3, config: { duration: 0.12, send: 0.7, layers } };
}

// Something built while you watch, for `dur` seconds: a bed of fizz under a run of glints that climbs (`rise` 1, built
// from the feet up) or falls (-1, swept from the head down), thickest in the middle. `gain` scales the lot.
export function sparkShimmer({ dur = 6, rise = 1, gain = 1, pan = 0, seed = 1 } = {}) {
  const R = rng(seed), layers = [];
  // the bed: two bands of fizz trembling fast, swelling in and out over the build
  for (const [f, w] of [[7400, 0.5], [4300, 0.35]]) {
    layers.push({ waveform: 'noise', noiseMix: 1, noiseSeed: (seed * f) % 9973, gain: 0.07 * w * gain, pan, width: 0.9,
      adsr: { a: dur * 0.3, d: dur * 0.5, s: 0.5, r: dur * 0.25 }, tremolo: { rate: 17 + 9 * R(), depth: 0.6 }, filter: { type: 'bandpass', freq: f, q: 2.2 } });
  }
  // the glints: a sixteenth of a second apart at the busiest, each a little bell, the run moving through the scale
  const N = Math.round(clamp(dur * 2.2, 6, 18));
  for (let i = 0; i < N; i++) {
    const u = (i + R() * 0.7) / N, k = rise >= 0 ? u : 1 - u, d = 0.25 + 0.35 * R();
    layers.push({ waveform: 'sine', freq: glintAt(k * (GLINT.length - 1) + (R() - 0.5) * 2), delay: u * dur * 0.92, gain: 0.05 * gain * (0.5 + Math.sin(Math.PI * u)),
      pan: clamp(pan + (R() - 0.5) * 0.9, -1, 1), adsr: { a: 0.003, d, s: 0, r: 0.05, curve: 'exp' }, fm: { ratio: 3.01, index: 1, indexEnd: 0, time: d } });
  }
  return { name: 'spark shimmer', category: 'environment', priority: 4, config: { duration: dur * 0.75, send: 0.8, layers } };
}

// A laser building something up a body, for `dur` seconds, on the glints' tune: a soft rush of air that brightens as
// the beam climbs, and the beam itself, a buzzing saw through a resonant filter that steps up the glints' whole-tone
// scale on A (A B C# D# F G) note by note rather than gliding, with a thin whine an octave and a fifth over each step. At
// the top it lands on A with a small bell, and everything is gone by `dur` (it ends before anyone speaks after it).
// Under sparkShimmer, whose glints are the sparks the beam throws. `rise` 1 climbs (the feet up), -1 falls.
const WHOLE = [0, 2, 4, 6, 8, 10];
export function laserSweep({ dur = 4, rise = 1, gain = 1, pan = 0, seed = 1 } = {}) {
  const R = rng(seed), up = rise >= 0, lo = up ? 1 : 2.4, hi = up ? 2.4 : 1, layers = [], end = dur * 0.9;
  // the whoosh: pink noise in a band that sweeps up with the beam, wavering as the beam scans across, kept low
  layers.push({ waveform: 'noise', noise: 'pink', noiseMix: 1, noiseSeed: (seed * 613) % 9973, gain: 0.12 * gain, pan, width: 0.8,
    adsr: { a: end * 0.35, d: end * 0.45, s: 0.5, r: 0.25 }, filter: { type: 'bandpass', freq: 700 * lo, q: 1.3, to: 5200 * hi / 2.4, time: end },
    mods: [{ id: 'scan', type: 'lfo', wave: 'sine', rate: 3.2 + R(), to: [{ param: 'filter.cutoff', amount: 380 }] }] });
  // the beam: two octaves of the whole-tone scale from A2, one step each, each step a short note with a little overlap
  const steps = [];
  for (let o = 0; o < 2; o++) for (const k of WHOLE) steps.push(o * 12 + k);
  steps.push(24);
  if (!up) steps.reverse();
  const n = steps.length, slot = (end - 0.35) / n;
  steps.forEach((semi, i) => {
    const f = 110 * Math.pow(2, semi / 12), u = i / (n - 1), last = i === n - 1;
    layers.push({ waveform: 'sawtooth', freq: f, delay: i * slot, gain: 0.04 * gain * (0.7 + 0.3 * u), pan,
      adsr: { a: 0.02, d: last ? 0.3 : slot * 0.6, s: last ? 0 : 0.6, r: last ? 0.05 : slot * 0.5, curve: 'exp' }, vibrato: { rate: 6.5, depth: 8 },
      filter: { type: 'lowpass', freq: 600 + 3000 * u, q: 5 } });
    layers.push({ waveform: 'sine', freq: f * 6, delay: i * slot, gain: 0.012 * gain, pan, adsr: { a: 0.01, d: slot, s: 0, r: 0.05, curve: 'exp' }, fm: { ratio: 1.5, index: 0.4 } });
  });
  // the landing: a small bell on A at the top, as a glint is, and a breath with it
  const at = (n - 1) * slot;
  layers.push({ waveform: 'sine', freq: 1760, delay: at, gain: 0.06 * gain, pan, adsr: { a: 0.003, d: 0.3, s: 0, r: 0.05, curve: 'exp' }, fm: { ratio: 3.01, index: 1, indexEnd: 0, time: 0.3 } });
  layers.push({ waveform: 'noise', noiseMix: 1, noiseSeed: (seed * 97) % 9973, delay: at, gain: 0.04 * gain, pan, width: 0.6,
    adsr: { a: 0.01, d: 0.25, s: 0, r: 0.05, curve: 'exp' }, filter: { type: 'bandpass', freq: 5200, q: 1.2, to: 900, time: 0.25 } });
  return { name: 'laser sweep', category: 'environment', priority: 4, config: { duration: end, send: 0.65, layers } };
}

// Where a world point is to the ear, off the camera's view-projection matrix (column-major): `pan` -1 left to 1 right,
// `dist` metres from the eye, and whether it's behind. For a cue that has no seat position to hand to SIREN.
export function earOf(vp, eye, p) {
  const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
  const dist = Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]);
  // (behind you, the side it's on still counts, pressed toward the middle)
  const pan = w > 0.05 ? clamp(x / w, -1, 1) : clamp(Math.sign(x) * 0.6, -1, 1);
  return { pan: pan * 0.85, dist, behind: w <= 0.05 };
}

// Somebody printed into being who isn't quite somebody (the attendant arriving in a room ahead of you): synths only,
// no glitter. Two theremin voices a semitone apart, each with its own slow vibrato so they beat against each other,
// sliding up together over `dur`; a low detuned drone under them whose filter opens as he's made; a breath of noise
// swelling through a narrow band, as if the room inhaled; and a soft low thud as he's finished. `seed` nudges the
// pitches so two arrivals aren't identical.
export function ghostPrint({ dur = 2.4, seed = 1 } = {}) {
  const R = rng(seed), f = 600 + 60 * R(), up = 1.33, tail = 1.6;
  const layers = [
    // the two voices: the upper one leads, the lower one a semitone under with a slower, wider wobble
    { waveform: 'sine', freq: f, gain: 0.11, pan: 0.25, adsr: { a: dur * 0.45, d: 0.2, s: 0.85, r: tail },
      pitchBend: { to: f * up, time: dur }, vibrato: { rate: 5.6, depth: 22 } },
    { waveform: 'sine', freq: f * 0.944, delay: 0.25, gain: 0.08, pan: -0.25, adsr: { a: dur * 0.5, d: 0.2, s: 0.8, r: tail * 1.1 },
      pitchBend: { to: f * 0.944 * up, time: dur }, vibrato: { rate: 4.3, depth: 34 } },
    // the drone: two saws a few cents apart, dark at first and opening up as he's made
    { waveform: 'sawtooth', freq: 55, gain: 0.07, adsr: { a: dur * 0.6, d: 0.3, s: 0.7, r: tail }, detune: -7,
      filter: { type: 'lowpass', freq: 220, q: 2, to: 1100, time: dur } },
    { waveform: 'sawtooth', freq: 55, gain: 0.06, adsr: { a: dur * 0.6, d: 0.3, s: 0.7, r: tail }, detune: 8,
      filter: { type: 'lowpass', freq: 200, q: 2, to: 900, time: dur } },
    // the breath: pink noise through a narrow band that climbs, swelling and falling away
    { waveform: 'noise', noise: 'pink', noiseMix: 1, noiseSeed: (seed * 7919) % 9973, gain: 0.09, width: 0.8,
      adsr: { a: dur * 0.7, d: 0.6, s: 0, r: 0.4 }, filter: { type: 'bandpass', freq: 700, q: 5, to: 2600, time: dur }, tremolo: { rate: 3.1, depth: 0.35 } },
    // the thud as he's finished: a low sine dropping away
    { waveform: 'sine', freq: 78, delay: dur, gain: 0.2, adsr: { a: 0.006, d: 0.7, s: 0, r: 0.2, curve: 'exp' }, pitchBend: { to: 42, time: 0.5 } },
  ];
  return { name: 'ghost print', category: 'environment', priority: 4, config: { duration: dur, send: 0.85, layers } };
}
