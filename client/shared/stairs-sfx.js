// GOING UP OR DOWN BEHIND A STAIRS DOOR (freelook-view.js owStairsGo): the door you push through and the one you come
// out of, as SIREN cues. The steps between them are your own footsteps (footstep-sfx.js). Pure: numbers in, a
// `{ config: { duration, layers } }` def out, played by AudioEngine.playSfx.
//
// `open`: the latch going (a push bar's clunk on a steel door, a small click on a timber one), then the leaf moving the
// air in the shaft behind it. `shut`: the closer drawing it to, and the leaf coming home in its frame with the
// stairwell's hollow note under it.

export function stairsDoor({ act = 'open', steel = true, seed = 1, gain = 1 } = {}) {
  const g = gain * 0.8, n = (k) => (seed * k) % 9973, shut = act === 'shut', at = shut ? 0.34 : 0;
  const latch = steel
    ? [{ waveform: 'sine', freq: 340, delay: at, gain: 0.2 * g, adsr: { a: 0.001, d: 0.1, s: 0, r: 0.04, curve: 'exp' }, fm: { ratio: 2.31, index: 2.4, indexEnd: 0.2, time: 0.08 }, filter: { type: 'lowpass', freq: 2600, q: 0.7 } },
      { waveform: 'noise', noise: 'white', noiseMix: 1, noiseSeed: n(31), delay: at, gain: 0.2 * g, adsr: { a: 0.001, d: 0.045, s: 0, r: 0.02, curve: 'exp' }, filter: { type: 'bandpass', freq: 1900, q: 1.6 } }]
    : [{ waveform: 'noise', noise: 'white', noiseMix: 1, noiseSeed: n(31), delay: at, gain: 0.16 * g, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.02, curve: 'exp' }, filter: { type: 'bandpass', freq: 2400, q: 2.2 } }];
  const layers = [
    ...latch,
    // the leaf moving: a breath of air through the gap, up as it opens and down as it closes
    { waveform: 'noise', noise: 'pink', noiseMix: 1, noiseSeed: n(7919), delay: shut ? 0 : 0.04, gain: 0.13 * g, adsr: { a: shut ? 0.16 : 0.08, d: 0.24, s: 0, r: 0.14 }, filter: { type: 'lowpass', freq: shut ? 520 : 760, q: 0.8 } },
  ];
  // home in its frame, and the shaft behind it
  if (shut) layers.push(
    { waveform: 'noise', noise: 'brown', noiseMix: 1, noiseSeed: n(104729), delay: at, gain: 0.42 * g, adsr: { a: 0.001, d: 0.13, s: 0, r: 0.05, curve: 'exp' }, filter: { type: 'lowpass', freq: steel ? 700 : 480, q: 0.8 } },
    { waveform: 'sine', freq: steel ? 92 : 74, delay: at + 0.01, gain: 0.2 * g, adsr: { a: 0.006, d: 0.5, s: 0, r: 0.2, curve: 'exp' }, pitchBend: { to: steel ? 80 : 66, time: 0.4 } });
  return { name: `stairs door ${act}`, category: 'environment', priority: 4, config: { duration: shut ? 1.1 : 0.55, send: 0.55, layers } };
}
