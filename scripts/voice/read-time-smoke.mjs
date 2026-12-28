// Holds client/shared/read-time.js to the voice it estimates.
//
// The broadcast server holds a spoken line for about as long as it takes to say and works that out from the
// text, with no voice to ask. When the voice's timing moves and the estimate doesn't, every show on the TV
// goes back to either a silence after each line or a queue of them building up behind the voice. So this runs
// AudioEngine.speak() on lines out of the shows, on a stub context, and compares.
//
// Red after a change to the voice: refit FIT (and NAMED_PACE if a named voice was retuned) in read-time.js.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSeconds, paceOf, NAMED_PACE } from '../../client/shared/read-time.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// ── an audio context that makes no sound, enough for speak() to schedule a line on ──
const param = (value = 0) => new Proxy({ value }, { get: (o, k) => (k in o ? o[k] : () => o), set: (o, k, v) => { o[k] = v; return true; } });
const node = (extra = {}) => ({ connect: (d) => d, disconnect() {}, start() {}, stop() {}, setPeriodicWave() {}, ...extra });
class StubContext {
  constructor() { this.sampleRate = 48000; this.state = 'running'; this.destination = node(); this.audioWorklet = { addModule: () => Promise.resolve() }; }
  get currentTime() { return 0; }
  createGain() { return node({ gain: param(1) }); }
  createOscillator() { return node({ frequency: param(440), detune: param(0) }); }
  createBiquadFilter() { return node({ frequency: param(1000), Q: param(1), gain: param(0), detune: param(0) }); }
  createDynamicsCompressor() { return node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), reduction: 0 }); }
  createBuffer(ch, len, rate) { const d = Array.from({ length: ch }, () => new Float32Array(len)); return { numberOfChannels: ch, length: len, sampleRate: rate, duration: len / rate, getChannelData: (i) => d[i], copyToChannel() {} }; }
  createBufferSource() { return node({ buffer: null, playbackRate: param(1), detune: param(0) }); }
  createWaveShaper() { return node(); }
  createConvolver() { return node(); }
  createDelay() { return node({ delayTime: param(0) }); }
  createStereoPanner() { return node({ pan: param(0) }); }
  createPanner() { return node({ positionX: param(), positionY: param(), positionZ: param() }); }
  createConstantSource() { return node({ offset: param(1) }); }
  createAnalyser() { return node({ frequencyBinCount: 1024, getByteFrequencyData() {}, getFloatTimeDomainData() {} }); }
  createChannelSplitter() { return node(); }
  createChannelMerger() { return node(); }
  createPeriodicWave() { return {}; }
  resume() { return Promise.resolve(); }
}
globalThis.window = globalThis;
globalThis.AudioContext = StubContext;
globalThis.requestAnimationFrame = () => 0;
globalThis.AudioWorkletNode = class { constructor() { this.port = { postMessage() {} }; this.parameters = { get: () => param(0) }; } connect(d) { return d; } disconnect() {} };
const load = (p) => new Function(read(p))();
load('client/shared/formant-cmudict.js');
load('client/shared/audio-engine.js');
const engine = globalThis.AudioEngine;
engine.applySettings?.({ enabled: true, tv: true });

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) { failed++; console.error(`✗ ${name}${detail ? `: ${detail}` : ''}`); } };

// ── the speakers' paces ──
const cast = ['Dana Voss', 'Rita Calder', 'Hollis Crane', 'Gil Haddow', 'PRODUCER', 'Frank', 'Ada Quill', 'Moe'];
for (const who of cast) {
  const speed = engine._voiceFor(who).speed;
  check(`${who} talks at the pace the estimate rolls for them`, Math.abs(paceOf(who) - speed) < 0.005, `${paceOf(who).toFixed(3)} against ${speed.toFixed(3)}`);
}

// ── lines out of the shows, spread over all of them ──
const all = new Set(), dir = path.join(ROOT, 'content/media_broadcasts');
for (const f of fs.readdirSync(dir)) {
  const nodes = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).broadcast_graph?.nodes;
  for (const n of Object.values(nodes || {})) if (n.type === 'say' && typeof n.text === 'string' && n.text.length > 3 && n.text.length <= 220 && !/[{<[]/.test(n.text)) all.add(n.text);
}
const lines = [...all], step = Math.max(1, Math.floor(lines.length / 110)), errs = [];
let spoken = 0;
lines.filter((_, i) => i % step === 0).forEach((text, i) => {
  const who = cast[i % cast.length], d = engine.speak(text, { seed: who, vary: 1 })?.duration;
  if (!(d > 0)) return;
  spoken += d;
  errs.push(readSeconds(text, who) - d);
});
check('the voice timed the lines', errs.length > 80, `${errs.length}`);
const sorted = errs.map(Math.abs).sort((a, b) => a - b), at = (q) => sorted[Math.floor((sorted.length - 1) * q)] ?? 9;
const bias = errs.reduce((a, b) => a + b, 0) / (errs.length || 1);
// Long is a silence after every line; short is a queue. Neither may add up over a show.
check('the estimate runs neither long nor short', Math.abs(bias) < 0.2, `${bias.toFixed(2)} s a line`);
check('a line is close to its estimate', at(0.5) < 0.4 && at(0.9) < 1, `median ${at(0.5).toFixed(2)} s, 90th ${at(0.9).toFixed(2)} s`);

// ── the named voices ──
const said = ['I have been sitting in this chair since before you were born, and it was comfortable then.', 'Nobody told me the kitchen was closed. The sign says open, the light is on, and the soup is hot.'];
for (const who of ['neil mcmanistan', 'john akerson', 'graham mercer', 'leland vey', 'cyd']) {
  check(`${who} has a pace of their own`, NAMED_PACE[who] > 0);
  const off = said.reduce((sum, t) => sum + readSeconds(t, who) - (engine.speak(t, { seed: who, vary: 1 })?.duration || 0), 0) / said.length;
  check(`${who}'s lines are close to their estimate`, Math.abs(off) < 0.8, `${off.toFixed(2)} s a line`);
}
check('nothing to say takes no time', readSeconds('') === 0 && readSeconds('[b][/b]') === 0);

if (failed) { console.error(`read-time: ${failed} failed`); process.exit(1); }
console.log(`read-time: ${errs.length} lines, mean ${(spoken / errs.length).toFixed(2)} s, bias ${bias.toFixed(2)}, median error ${at(0.5).toFixed(2)}, 90th ${at(0.9).toFixed(2)}`);
process.exit(0);
