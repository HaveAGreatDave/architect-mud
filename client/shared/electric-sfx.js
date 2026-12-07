// Electricity: the shock when a live weapon lands, and the crackle of two leads touched together.
//
// Each cue is a CC0 recording (client/shared/field-recordings.js: zap_*, spark_*) over a synth stand-in
// marked `alt`, which plays only until the recording has decoded, so a cue is never silent. Both sides
// read this file: the audio plugin sends `shockCue` when an enemy whose `flags.attack_sfx` is
// 'electric' lands a hit, and GLASS plays `sparkCue` from a Clonejacker's hands (wireSpark).
// see docs/systems-procedural-audio.md#field-recordings

import { fieldCall } from './field-recordings.js';

const alt = (layers) => layers.map((l) => ({ ...l, alt: true }));

// a crack of white noise and a buzz at mains hum's third harmonic, the stand-in for both recordings
const ZAP_SYNTH = [
  { noiseMix: 1, filter: { type: 'highpass', freq: 2400, q: 0.7 }, adsr: { a: 0.001, d: 0.06, s: 0, r: 0.08 }, gain: 0.75 },
  { waveform: 'sawtooth', freq: 150, filter: { type: 'bandpass', freq: 1800, q: 2 }, adsr: { a: 0.002, d: 0.25, s: 0.2, r: 0.2 }, gain: 0.3 },
];
const SPARK_SYNTH = [
  { noiseMix: 1, filter: { type: 'bandpass', freq: 5200, q: 1.5 }, adsr: { a: 0.001, d: 0.03, s: 0.15, r: 0.12 }, gain: 0.5 },
  { noiseMix: 1, filter: { type: 'highpass', freq: 7000, q: 0.5 }, adsr: { a: 0.001, d: 0.02, s: 0, r: 0.04 }, gain: 0.4, delay: 0.07 },
];

const ZAPS = ['zap_tesla', 'zap_shock', 'zap_short'];

// The shock of a landed hit. `intensity` 0..1 (a crit is 1) picks the bigger recordings and the level.
export function shockCue(seed = 0, intensity = 0.5) {
  const s = seed >>> 0;
  const key = intensity >= 0.8 ? ZAPS[s % 2] : ZAPS[s % 3];
  const rec = fieldCall(key, s >> 3, -18 + 6 * Math.min(1, Math.max(0, intensity)), { rate: 0.92 + ((s >> 5) % 17) / 100 });
  return {
    id: 'sfx_shock', name: 'sfx_shock', category: 'sfx', priority: 6,
    config: { duration: 2.2, layers: [...alt(ZAP_SYNTH), ...(rec ? [rec] : [])] },
  };
}

// Two leads touched: a short spit of sparks (`long` for the held touch, the arc recording).
export function sparkCue(seed = 0, long = false) {
  const s = seed >>> 0;
  const rec = long
    ? fieldCall('spark_arc', 0, -24, { rate: 0.95 + (s % 11) / 100 })
    : fieldCall('spark_weld', s, -22, { rate: 0.9 + ((s >> 3) % 21) / 100 });
  return {
    id: 'sfx_spark', name: 'sfx_spark', category: 'sfx', priority: 3,
    config: { duration: long ? 2.2 : 1, layers: [...alt(SPARK_SYNTH), ...(rec ? [rec] : [])] },
  };
}
