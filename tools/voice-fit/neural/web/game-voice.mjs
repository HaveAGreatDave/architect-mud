// game-voice.mjs: the game's own speak() on a stub audio context, and SIBYL saying what it plans. For the listening tests.
//
//   const g = await gameVoice('client/shared/sibyl/voice.bin');
//   const j = g.plan('chip vega', 'That ball is gone!', { excite: 1 });     the line as the game posts it to its worker
//   const y = g.say(j);                                                     samples at 24 kHz
//
// gameVoice(file, tune) also gives it a delivery, tune.bin's path; without one a line is on ORACLE's timing and tune.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NeuralVoice } from '../../../../client/shared/sibyl/voice.js';
import { Tune } from '../../../../client/shared/sibyl/tune.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..'), SR = 24000;

// ── the game's engine on a stub context ──
const load = (p) => new Function(readFileSync(join(ROOT, p), 'utf8'))();
const param = (v = 0) => new Proxy({ value: v }, { get: (o, k) => (k in o ? o[k] : () => o), set: (o, k, x) => { o[k] = x; return true; } });
const node = (e = {}) => ({ connect: (d) => d, disconnect() {}, start() {}, stop() {}, ...e });
class Ctx {
  sampleRate = 48000; state = 'running'; destination = node(); currentTime = 0; audioWorklet = { addModule: () => Promise.resolve() };
  createGain() { return node({ gain: param(1) }); }
  createOscillator() { return node({ frequency: param(440), detune: param(0), setPeriodicWave() {} }); }
  createBiquadFilter() { return node({ frequency: param(350), Q: param(1), gain: param(0), detune: param(0) }); }
  createBufferSource() { return node({ buffer: null, playbackRate: param(1), detune: param(0) }); }
  createDelay() { return node({ delayTime: param(0) }); }
  createStereoPanner() { return node({ pan: param(0) }); }
  createDynamicsCompressor() { return node(Object.fromEntries(['threshold', 'knee', 'ratio', 'attack', 'release'].map(k => [k, param(0)]))); }
  createWaveShaper() { return node({}); }
  createConvolver() { return node({}); }
  createPeriodicWave() { return {}; }
  createBuffer(ch, len, rate) { const d = Array.from({ length: ch }, () => new Float32Array(len)); return { length: len, duration: len / rate, getChannelData: (i) => d[i] }; }
  resume() { return Promise.resolve(); }
}
Object.assign(globalThis, { window: globalThis, AudioContext: Ctx, requestAnimationFrame: (f) => setTimeout(f, 0),
  AudioWorkletNode: class { port = { postMessage() {} }; parameters = { get: () => param(0) }; connect(d) { return d; } disconnect() {} } });
load('client/shared/formant-cmudict.js'); load('client/shared/oracle-lts.js'); load('client/shared/audio-engine.js');
const A = globalThis.AudioEngine;

const bytes = (file) => { const b = readFileSync(file); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
export async function gameVoice(file, tune) {
  const v = await NeuralVoice.load(bytes(file)), { cast, plan, f0med } = v.meta;
  A._setSibylTune(async () => (tune ? Tune.load(bytes(tune)) : null));
  let W = null; A._setVoiceWorkletUrl('x.js');
  A._setSibylWorker(() => (W = { posted: [], postMessage(m) { this.posted.push(m); }, terminate() {} }));
  A.applyVolumeSettings({ enabled: true, tv: true, npcVoices: true, sibyl: true });
  A.speak('x', { seed: 'a' }); await A.loadVoiceWorklet(); A.speak('x', { seed: 'a' });
  W.onmessage({ data: { type: 'ready', plan, speakers: cast.map((c, i) => ({ id: v.speakers[i], sex: c.sex, accent: c.accent, f0: f0med[i] })), lead: 0.09, rate: 15, effort: v.effort } });
  await A._sibylTuned();
  return {
    v, cast, A,
    plan(seed, text, opt = {}) {
      if (A.speak(text, { seed, channel: 'tv', fresh: true, ...opt })?.backend !== 'sibyl') throw new Error(`${seed} isn't SIBYL's`);
      return W.posted.filter(m => m.type === 'line').pop();
    },
    say(j) {
      const ps = [...v.stream(j.line, j.mix, { pitch: j.pitch, register: j.register, first: 1e6 })], q = ps.at(-1), y = new Float32Array(q.at + q.audio.length);
      for (const p of ps) p.audio.forEach((x, k) => { y[p.at + k] += x; });
      return y;
    },
  };
}

// `g` is the gain; without one, the loudness is set so any two clips match
export function wav(file, x, g) {
  let s = 0, m = 0, top = 0; for (const v of x) top = Math.max(top, Math.abs(v)); for (const v of x) if (Math.abs(v) > top * 0.05) { s += v * v; m++; }
  g ??= Math.min(0.12 / Math.sqrt(s / m), 0.95 / top);              // both of a pair as loud as each other
  const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF'); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(v * g * 32767), 44 + i * 2)); writeFileSync(file, b);
}

// the first and last 10 ms within 35 dB of the loudest, then 0.12 s before and 0.25 s after, faded
export function trim(x) {
  const w = SR / 100, e = []; for (let i = 0; i + w <= x.length; i += w) { let s = 0; for (let k = i; k < i + w; k++) s += x[k] * x[k]; e.push(s); }
  const top = Math.max(...e) * 10 ** -3.5, from = e.findIndex(s => s > top) * w - 0.12 * SR, to = (e.findLastIndex(s => s > top) + 1) * w + 0.25 * SR;
  const y = Float32Array.from({ length: to - from }, (_, i) => x[from + i] || 0), f = SR * 0.02;
  for (let i = 0; i < f; i++) { y[i] *= i / f; y[y.length - 1 - i] *= i / f; }
  return y;
}
// loudness of the talking, by ITU-R BS.1770's weighting, which is nearer to the ear than a plain level
export function loud(x) {
  const bq = (x, b0, b1, b2, a1, a2) => { const y = new Float64Array(x.length); let p = 0, q = 0, r = 0, s = 0; for (let i = 0; i < x.length; i++) { const t = b0 * x[i] + b1 * p + b2 * q - a1 * r - a2 * s; q = p; p = x[i]; s = r; r = t; y[i] = t; } return y; };
  const shelf = () => { const K = Math.tan(Math.PI * 1681.97 / SR), Vh = 10 ** (3.99984 / 20), Vb = Vh ** 0.49967, Q = 0.70718, d = 1 + K / Q + K * K; return [(Vh + Vb * K / Q + K * K) / d, 2 * (K * K - Vh) / d, (Vh - Vb * K / Q + K * K) / d, 2 * (K * K - 1) / d, (1 - K / Q + K * K) / d]; };
  const high = () => { const K = Math.tan(Math.PI * 38.1355 / SR), Q = 0.50033, d = 1 + K / Q + K * K; return [1, -2, 1, 2 * (K * K - 1) / d, (1 - K / Q + K * K) / d]; };
  const y = bq(bq(x, ...shelf()), ...high()), w = SR * 0.4, e = [];
  for (let i = 0; i + w <= y.length; i += w / 4) { let s = 0; for (let k = i; k < i + w; k++) s += y[k] * y[k]; e.push(s / w); }
  const m = e.reduce((s, q) => s + q, 0) / e.length, on = e.filter(q => q > m / 10);
  return Math.sqrt(on.reduce((s, q) => s + q, 0) / on.length);
}

// sibylEffort (audio-engine.js), less its trace of clipping
function biquad(x, type, f, q, db) {
  const A = 10 ** (db / 40), w = 2 * Math.PI * f / SR, c = Math.cos(w), s = Math.sin(w), al = type === 'peak' ? s / (2 * q) : s / 2 * Math.SQRT2, r = 2 * Math.sqrt(A) * al, g = type === 'high' ? -1 : 1;
  const [b0, b1, b2, a0, a1, a2] = type === 'peak' ? [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A]
    : [A * (A + 1 - g * (A - 1) * c + r), g * 2 * A * (A - 1 - g * (A + 1) * c), A * (A + 1 - g * (A - 1) * c - r), A + 1 + g * (A - 1) * c + r, -g * 2 * (A - 1 + g * (A + 1) * c), A + 1 + g * (A - 1) * c - r];
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
export const sold = (x, e, told) => !(e > 0.05) || told ? x
  : biquad(biquad(biquad(x, 'low', 240, 0.7, -3 * e), 'peak', 950, 0.8, 2.5 * e), 'high', 2000, 0.7, 5.5 * e);
