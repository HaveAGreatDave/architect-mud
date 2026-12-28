// excite.mjs: a blind test of big calls and calm lines, the voice in the game against a new one.
//
//   node tools/voice-fit/neural/web/excite.mjs <new voice.bin> <out dir> [--old <voice.bin>] [--measure]
//   node tools/voice-fit/ddsp/listen.mjs <out dir>               then --score
//
// --gain scales the effort. --lift <speaker>:<weight> adds a second candidate, 'lift': as a man's line gets more excited, that much
// of a naturally higher speaker is blended in, so the call goes up without asking anybody for a pitch they never spoke at.
// --big asks the calls at 0.85 and over only.
//
// The lines go through the game's own speak(), as the presenters below, so the plan, casting, pitch and effort are the
// game's. A voice with no effort input gets sibylEffort's equaliser, as it does in the game. --measure writes nothing
// and prints, for each line, how far the voice's balance and pitch rise from its calm lines to its big ones.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NeuralVoice } from '../../../../client/shared/sibyl/voice.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..'), SR = 24000;
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i < 0 ? d : a.splice(i, 2)[1]; };
const gain = +opt('--gain', 1), lift = opt('--lift', ''), big = a.includes('--big') && !!a.splice(a.indexOf('--big'), 1);
const oldFile = opt('--old', join(ROOT, 'client/shared/sibyl/voice.bin')), measure = a.includes('--measure'), [newFile, out] = a.filter(x => x !== '--measure');
if (!newFile || (!out && !measure)) { console.error('usage: excite.mjs <new voice.bin> <out dir> [--old voice.bin] | --measure'); process.exit(2); }

const LINES = [
  ['chip vega', 'That ball is gone! A home run to deep left!', 1], ['chip vega', 'Swung on, a high fly ball, and he is going back, back, back!', 0.6], ['chip vega', 'Two on, one out, and the count is two and one.', 0],
  ['tug brennan', 'He shoots, he scores! They have tied the game!', 1], ['tug brennan', 'Across the line, he drops it back, and here is the shot!', 0.6], ['tug brennan', 'Loose puck in the corner, and the home side comes away with it.', 0],
  ['dusty merriman', 'Are you kidding me? Nobody makes that catch!', 0.85], ['dusty merriman', 'He has not seen a good pitch since Tuesday.', 0],
  ['rennie gault', 'What a save! He had no business getting to that one!', 0.85], ['rennie gault', 'That is a tired line out there, and they know it.', 0],
  ['brick hardline', 'We have breaking news tonight, and it is not good!', 0.6], ['bijou pace', 'You are not going to believe this, folks, but we have a winner!', 0.85], ['bijou pace', 'Good morning, Coldwater. It is raining again.', 0],
  ['marisa okoye', 'Ten thousand credits! He has done it!', 1],
  ['chip vega', 'Strike three! He got him looking, and this place is on its feet!', 0.85], ['tug brennan', 'Oh, what a hit! They felt that one up in the cheap seats!', 0.85], ['brick hardline', 'They have broken through the gate, and we are live!', 0.85],
  ['john akerson', 'Please welcome my next guest! You are going to love this one!', 0.6], ['neil mcmanistan', 'Look at that! That is a perfect crust!', 0.6],
];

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

async function speaker(file, lift) {
  const b = readFileSync(file), v = await NeuralVoice.load(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), { cast, plan, f0med } = v.meta;
  let W = null; A._setVoiceWorkletUrl('x.js');
  A._setSibylWorker(() => (W = { posted: [], postMessage(m) { this.posted.push(m); }, terminate() {} }));
  A.applyVolumeSettings({ enabled: true, tv: true, npcVoices: true, sibyl: true });
  A.speak('x', { seed: 'a' }); await A.loadVoiceWorklet(); A.speak('x', { seed: 'a' });
  W.onmessage({ data: { type: 'ready', plan, speakers: cast.map((c, i) => ({ id: v.speakers[i], sex: c.sex, accent: c.accent, f0: f0med[i] })), lead: 0.09, rate: 15, effort: v.effort } });
  return (seed, text, excite) => {
    if (A.speak(text, { seed, channel: 'tv', excite, fresh: true })?.backend !== 'sibyl') throw new Error(`${seed} isn't SIBYL's`);
    const j = W.posted.filter(m => m.type === 'line').pop();
    j.line.effort = (j.line.effort || 0) * gain;
    if (lift && excite > 0 && cast[j.mix[0][0]].sex[0] === 'm') {
      const [who, w] = lift.split(':'), q = w * excite, all = j.mix.reduce((t, x) => t + x[1], 0);
      j.mix = [...j.mix.map(([i, k]) => [i, k / all * (1 - q)]), [v.speakers.indexOf(who), q]];
    }
    const ps = [...v.stream(j.line, j.mix, { pitch: j.pitch, register: j.register, first: 1e6 })], q = ps.at(-1), y = new Float32Array(q.at + q.audio.length);
    for (const p of ps) p.audio.forEach((x, k) => { y[p.at + k] += x; });
    return { y: sold(y, excite, v.effort), f0: v.inputs(j.line, j.mix, j.pitch, j.register).f0 };
  };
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
const sold = (x, e, told) => !(e > 0.05) ? x : told ? biquad(x, 'high', 3000, 0.7, 5 * e)
  : biquad(biquad(biquad(x, 'low', 240, 0.7, -3 * e), 'peak', 950, 0.8, 2.5 * e), 'high', 2000, 0.7, 5.5 * e);

// dB of 1 to 4 kHz over what's under it
function balance(x) {
  const N = 1024; let hi = 0, lo = 0;
  for (let at = 0; at + N < x.length; at += 1024) for (let k = 4; k < 171; k += 2) { let re = 0, im = 0; for (let n = 0; n < N; n++) { const w = (0.5 - 0.5 * Math.cos(2 * Math.PI * n / N)) * x[at + n], p = 2 * Math.PI * k * n / N; re += w * Math.cos(p); im += w * Math.sin(p); } (k < 43 ? lo += re * re + im * im : hi += re * re + im * im); }
  return 10 * Math.log10(hi / lo);
}
function wav(file, x) {
  let s = 0, m = 0, top = 0; for (const v of x) top = Math.max(top, Math.abs(v)); for (const v of x) if (Math.abs(v) > top * 0.05) { s += v * v; m++; }
  let g = 0.12 / Math.sqrt(s / m); g = Math.min(g, 0.95 / top);              // both of a pair as loud as each other
  const b = Buffer.alloc(44 + x.length * 2); b.write('RIFF'); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(v * g * 32767), 44 + i * 2)); writeFileSync(file, b);
}

const said = {};
const KEYS = ['before', 'neural', ...(lift ? ['lift'] : [])];
for (const [k, f] of [['before', oldFile], ['neural', newFile], ['lift', newFile]].slice(0, KEYS.length)) { const say = await speaker(f, k === 'lift' && lift); said[k] = LINES.map(([who, t, e]) => say(who, t, e)); }
if (measure) {
  for (const [i, [who, t, e]] of LINES.entries()) console.log(`${who.padEnd(15)} ${String(e).padEnd(5)}`, KEYS.map(k => { const { y, f0 } = said[k][i], s = f0.slice().sort(); return `${k} ${balance(y).toFixed(1).padStart(6)} dB ${s[s.length >> 1].toFixed(0).padStart(4)} Hz`; }).join('   '), t.slice(0, 40));
  process.exit(0);
}
mkdirSync(join(out, 'wav'), { recursive: true });
const pairs = LINES.flatMap((l, i) => (big && l[2] < 0.85 ? [] : KEYS.slice(1)).filter(c => c !== 'lift' || (l[2] > 0 && !/bijou|marisa/.test(l[0]))).map(c => [...l, i, c])).map(([who, t, e, i, c]) => {
  const name = { before: randomBytes(6).toString('hex'), [c]: randomBytes(6).toString('hex') };
  for (const k in name) { wav(join(out, 'wav', name[k] + '.wav'), said[k][i].y); }
  const [x, y] = Math.random() < 0.5 ? ['before', c] : [c, 'before'];
  return [{ text: t, ask: `${who.replace(/\b\w/g, x => x.toUpperCase())}: ${e ? 'which is the better excited call?' : 'which is the better calm line?'}`, a: `wav/${name[x]}.wav`, b: `wav/${name[y]}.wav` }, { a: x, b: y, who, excite: e }];
}).map(p => [Math.random(), p]).sort((p, q) => p[0] - q[0]).map(p => p[1]);
writeFileSync(join(out, 'pairs.json'), JSON.stringify(pairs.map(([p], i) => ({ n: i + 1, ...p })), null, 1));
writeFileSync(join(out, 'key.json'), JSON.stringify(Object.fromEntries(pairs.map(([, k], i) => [i + 1, k])), null, 1));
writeFileSync(join(out, 'meta.json'), JSON.stringify({ base: 'before', candidates: KEYS.slice(1) }));
console.log(`${pairs.length} pairs in ${out}`);
process.exit(0);
