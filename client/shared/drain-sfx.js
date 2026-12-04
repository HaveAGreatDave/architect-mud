// A DRAIN LID PUSHED ASIDE: the SIREN cue for somebody on foot shoving a manhole cover off its shaft to go down into
// the Under (freelook-view.js footDrain). Pure: numbers in, a `{ config: { duration, layers } }` def out, played by
// AudioEngine.playSfx.
//
// Three parts, in the order a lid makes them: the clink of it lifting out of its seat, the grind of cast iron
// dragged across the frame and the road (noise in a band that judders as the lid catches and frees), and the
// clank as it drops flat on the tarmac beside the hole, with a dull hollow note out of the shaft under it.

export function drainLid({ dur = 1.1, gain = 1, seed = 1 } = {}) {
  const g = 0.9 * gain, grind = Math.max(0.4, dur - 0.2), drop = 0.12 + grind;
  const layers = [
    // the clink out of its seat: a short, dull iron ping, inharmonic so it's a casting and not a bell
    { waveform: 'sine', freq: 620, gain: 0.22 * g, adsr: { a: 0.002, d: 0.18, s: 0, r: 0.05, curve: 'exp' },
      fm: { ratio: 2.76, index: 2.2, indexEnd: 0.3, time: 0.15 }, filter: { type: 'lowpass', freq: 3200, q: 0.7 } },
    { waveform: 'noise', noise: 'white', noiseMix: 1, noiseSeed: (seed * 31) % 9973, gain: 0.16 * g,
      adsr: { a: 0.001, d: 0.04, s: 0, r: 0.02, curve: 'exp' }, filter: { type: 'bandpass', freq: 2600, q: 2 } },
    // the grind: grit under iron, juddering as it catches and frees (tremolo), dropping in pitch as it slows
    { waveform: 'noise', noise: 'pink', noiseMix: 1, noiseSeed: (seed * 7919) % 9973, delay: 0.1, gain: 0.5 * g, width: 0.3,
      adsr: { a: 0.06, d: grind * 0.5, s: 0.55, r: 0.12 }, tremolo: { rate: 17, depth: 0.6 },
      filter: { type: 'bandpass', freq: 1500, q: 2.4 }, drive: 0.4 },
    { waveform: 'sawtooth', freq: 74, delay: 0.1, gain: 0.12 * g, adsr: { a: 0.05, d: grind, s: 0.3, r: 0.1 },
      pitchBend: { to: 52, time: grind }, tremolo: { rate: 11, depth: 0.7 }, filter: { type: 'lowpass', freq: 600, q: 1.2 } },
    // the drop: a heavy clank on the road and the shaft's hollow note under it
    { waveform: 'sine', freq: 410, delay: drop, gain: 0.3 * g, adsr: { a: 0.001, d: 0.35, s: 0, r: 0.1, curve: 'exp' },
      fm: { ratio: 1.41, index: 3, indexEnd: 0.2, time: 0.25 }, filter: { type: 'lowpass', freq: 2400, q: 0.7 } },
    { waveform: 'noise', noise: 'brown', noiseMix: 1, noiseSeed: (seed * 104729) % 9973, delay: drop, gain: 0.45 * g,
      adsr: { a: 0.001, d: 0.12, s: 0, r: 0.05, curve: 'exp' }, filter: { type: 'lowpass', freq: 900, q: 0.8 } },
    { waveform: 'sine', freq: 96, delay: drop + 0.02, gain: 0.26 * g, adsr: { a: 0.01, d: 0.7, s: 0, r: 0.2, curve: 'exp' },
      pitchBend: { to: 82, time: 0.5 } },
  ];
  return { name: 'drain lid', category: 'environment', priority: 4, config: { duration: drop + 0.8, send: 0.5, layers } };
}
