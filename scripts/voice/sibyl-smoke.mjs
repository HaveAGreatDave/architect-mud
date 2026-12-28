// SIBYL, the neural voice, from speak() to sound: `node scripts/voice/sibyl-smoke.mjs`
//
// Its failures are silent, as the worklet's are: a line it can't take has to come out of ORACLE,
// not nowhere, and a track list out of step feeds the network the wrong controls without throwing.
// The engine runs on a stub AudioContext; the network runs here, on the file the game loads.
//
// WHAT IT GUARDS:
//   - the voice file's tracks are the engine's, and every speaker has a sex, a level and a pitch
//   - off, it never loads; on, the line that wants it is ORACLE's until it's ready, and a failed or
//     slow device stays on ORACLE
//   - a robot, a line laid over itself and a caller that asks for ORACLE stay ORACLE's; Read Aloud, a whisper and the
//     login greeting don't, and the greeting is a clear woman's
//   - a whisper has its breath and not its voice
//   - a line is as long as ORACLE's, says so in `lead`, and never plays through the worklet
//   - the pieces play end to end from the line's start, late ones from where the line has got to
//   - cancel() stops the pieces playing and the ones still to come
//   - a name is always the same speaker, of its sex
//   - how hard a line is said reaches the network: a big call's, a yell's, a mood's, and none for a plain line
//   - every presenter is cast by name, no two alike, on speakers who aren't breathy, and so is an unnamed announcer
//   - a set waits for the voice to load, once, and not when it's off, failed or already there; the greeting has a wait
//     of its own, and signing in starts the voice loading
//   - the sound is finite, not silent, and near ORACLE's pitch register
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NeuralVoice } from '../../client/shared/sibyl/voice.js';
import { voiceDelivery } from '../../client/shared/delivery.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = (p) => new Function(readFileSync(join(ROOT, p), 'utf8'))();
let fails = 0;
const check = (label, ok, detail) => { if (!ok) { fails++; console.error(`  x ${label}${detail ? `\n      ${detail}` : ''}`); } };

const played = [], worklets = [];
const param = (v = 0) => new Proxy({ value: v }, { get: (o, k) => (k in o ? o[k] : () => o), set: (o, k, x) => { o[k] = x; return true; } });
const node = (extra = {}) => ({ connect: (d) => d, disconnect() {}, start() {}, stop() {}, ...extra });
let now = 0;
class Ctx {
  constructor() { this.sampleRate = 48000; this.state = 'running'; this.destination = node(); this.audioWorklet = { addModule: () => Promise.resolve() }; }
  get currentTime() { return now; }
  createGain() { return node({ gain: param(1) }); }
  createOscillator() { return node({ frequency: param(440), detune: param(0), setPeriodicWave() {} }); }
  createBiquadFilter() { return node({ frequency: param(350), Q: param(1), gain: param(0), detune: param(0) }); }
  createBufferSource() { const n = node({ buffer: null, playbackRate: param(1), detune: param(0), start: (at, off = 0) => { if (n.buffer?.rate === 24000) played.push({ at, off, len: n.buffer.length, n }); }, stop: () => { n.stopped = true; } }); return n; }
  createDelay() { return node({ delayTime: param(0) }); }
  createStereoPanner() { return node({ pan: param(0) }); }
  createDynamicsCompressor() { const n = node(); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = param(0); return n; }
  createWaveShaper() { return node({ curve: null, oversample: 'none' }); }
  createConvolver() { return node({ buffer: null }); }
  createPeriodicWave() { return {}; }
  createBuffer(ch, len, rate) { const d = Array.from({ length: ch }, () => new Float32Array(len)); return { rate, length: len, duration: len / rate, getChannelData: (i) => d[i] }; }
  resume() { return Promise.resolve(); }
}
globalThis.window = globalThis;
globalThis.AudioContext = Ctx;
globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(0), 0);
globalThis.AudioWorkletNode = class { constructor(c, name) { worklets.push(name); this.port = { postMessage() {} }; this.parameters = { get: () => param(0) }; } connect(d) { return d; } disconnect() {} };
const warn = console.warn; console.warn = () => {};      // the device it's told is too slow says so
load('client/shared/formant-cmudict.js');
load('client/shared/audio-engine.js');
const A = globalThis.AudioEngine;

const b = readFileSync(join(ROOT, 'client/shared/sibyl/voice.bin'));
const voice = await NeuralVoice.load(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
const { cast, plan, f0med, track } = voice.meta;
check('every speaker has a sex, a level and a pitch', cast.length === voice.speakers.length && cast.every((c, i) => ['male', 'female'].includes(c.sex) && c.level > 0.05 && c.level < 5 && f0med[i] > 60));

let W = null, made = 0, SPK = cast.map((c, i) => ({ id: voice.speakers[i], sex: c.sex, accent: c.accent, f0: f0med[i] }));
const worker = () => { made++; W = { posted: [], postMessage: (m) => W.posted.push(m), terminate: () => { W.gone = true; } }; return W; };
const ready = (rate = 15) => W.onmessage({ data: { type: 'ready', plan, speakers: SPK, lead: 0.09, rate } });
const on = { enabled: true, tv: true, npcVoices: true, sibyl: true };
const TEXT = "I lift with my legs. Then my legs hurt.", SAY = { seed: 'Ada Finch', sex: 'female', channel: 'npc' };
const say = (o = {}, t = TEXT) => A.speak(t, { ...SAY, fresh: true, ...o });

A._setVoiceWorkletUrl('oracle-worklet.js');
A._setSibylWorker(worker);
A.applyVolumeSettings({ ...on, sibyl: false });
say(); await A.loadVoiceWorklet();
const plain = say();
check('off, it never loads', made === 0 && plain.backend === 'worklet' && !plain.lead);
A.applyVolumeSettings(on);
check('the first line is ORACLE\'s while it loads', say().backend === 'worklet' && made === 1);
W.onmessage({ data: { type: 'failed', message: 'test' } });
check('a voice that fails to load leaves ORACLE speaking', say().backend === 'worklet' && made === 1 && W.gone);
A._setSibylWorker(worker); say(); ready(2);
check('a slow device stays on ORACLE', say().backend === 'worklet');

A._setSibylWorker(worker); say(); ready();
worklets.length = 0;
const trace = [], res = say({ trace }), job = W.posted.find(m => m.type === 'line');
check('a line goes to SIBYL', res.backend === 'sibyl' && !!job, `got ${res.backend}`);
check('and not to the worklet as well', !worklets.includes('oracle-voice'));
check('it is about as long as ORACLE\'s', Math.abs(res.duration / plain.duration - 1) < 0.06, `${res.duration.toFixed(2)} s, ORACLE ${plain.duration.toFixed(2)} s`);
check('it says how long its head start is', res.lead > 0.1 && res.lead <= res.delay + 1e-6);
check('a caller\'s trace is still filled', trace.at(-1)?.p === 'END');
check('the voice file reads the engine\'s own tracks', job.line.tracks.length === job.line.frames * track.length);
const t0 = now + 0.05 + A.sibylState().lead;
const pieces = [...voice.stream(job.line, job.mix, { pitch: job.pitch, register: job.register })];
let e = 0, n = 0, bad = 0;
for (const p of pieces) for (const x of p.audio) { if (!Number.isFinite(x)) bad++; e += x * x; n++; }
check('the sound is finite and not silent', !bad && Math.sqrt(e / n) > 0.01, `${bad} bad, rms ${Math.sqrt(e / n)}`);
played.length = 0;
for (const p of pieces) W.onmessage({ data: { type: 'piece', id: job.id, ...p } });
check('every piece plays, from the line\'s start', played.length === pieces.length && Math.abs(played[0].at - t0) < 1e-6);
check('and end to end', played.every((p, i) => !i || Math.abs(p.at - played[i - 1].at - (played[i - 1].len - 120) / 24000) < 1e-6));

played.length = 0;
say(); const j2 = W.posted.filter(m => m.type === 'line').pop(), t2 = now + 0.05 + A.sibylState().lead;
now = t2 + 0.1; W.onmessage({ data: { type: 'piece', id: j2.id, at: 0, audio: new Float32Array(12000), last: false } });
check('a late piece starts where the line has got to', played[0]?.at === 0 && Math.abs(played[0].off - 0.105) < 1e-6, JSON.stringify(played[0]?.off));
A.cancelSpeech('npc');
W.onmessage({ data: { type: 'piece', id: j2.id, at: 12000, audio: new Float32Array(12000), last: true } });
check('cancel() stops what is playing and what is to come', played.length === 1 && played[0].n.stopped && W.posted.some(m => m.type === 'cancel' && m.id === j2.id));

for (const [what, o] of [['a robot', { voice: { steps: 1 } }], ['a ring-modulated voice', { voice: { rmod: 0.5 } }], ['a line that asks for it', { seed: 'architect', sex: undefined, sibyl: false }], ['a line laid over itself', { seed: 'architect', sex: undefined, layers: [{ gain: 0.5, detune: 12 }] }]]) {
  check(`${what} stays ORACLE's`, say(o).backend === 'worklet');
}
for (const [what, o] of [['Read Aloud', { channel: 'ui', seed: 'reader', sex: undefined, announcer: true }], ['a whisper', { delivery: { whisper: 1 } }], ['the greeting', { channel: undefined, seed: 'architect', sex: undefined }]]) {
  W.posted.length = 0; const r = say(o), j = W.posted.filter(m => m.type === 'line').pop();
  check(`${what} is SIBYL's`, r.backend === 'sibyl' && !!j && (j.whisper > 0) === (what === 'a whisper'), `${r.backend}, whisper ${j?.whisper}`);
  if (what === 'the greeting' && j) check('and the greeting is one clear woman', j.mix.length === 1 && cast[j.mix[0][0]].sex === 'female' && Math.abs(j.pitch - 1) < 0.1, JSON.stringify([j.mix, j.pitch]));
}
{ // A whisper keeps the shape of the voice and loses its pitch: how well each cycle repeats the last, in the loud half.
  const repeats = (y) => { const N = 960, o = []; for (let a = 0; a + N * 2 < y.length; a += 960) { let e = 0, best = 0; for (let i = 0; i < N; i++) e += y[a + i] ** 2; for (let L = 60; L <= 343; L += 2) { let s = 0, f = 0; for (let i = 0; i < N; i += 2) { s += y[a + i] * y[a + i + L]; f += y[a + i + L] ** 2; } best = Math.max(best, 2 * s / Math.sqrt(e * 2 * f + 1e-12)); } o.push([e, best]); } o.sort((p, q) => q[0] - p[0]); const t = o.slice(0, o.length >> 1); return t.reduce((s, x) => s + x[1], 0) / t.length; };
  const sound = (whisper) => { const y = []; for (const p of voice.stream(job.line, job.mix, { pitch: job.pitch, register: job.register, whisper })) p.audio.forEach((x, k) => { y[p.at + k] = (y[p.at + k] || 0) + x; }); return Float32Array.from(y, (x) => x || 0); };
  const a = sound(0), b = sound(1), rms = (y) => Math.sqrt(y.reduce((s, x) => s + x * x, 0) / y.length);
  check('a whisper has no voice in it', repeats(a) > 0.6 && repeats(b) < 0.45, `repeats ${repeats(a).toFixed(2)} said, ${repeats(b).toFixed(2)} whispered`);
  check('and is quieter than the same line said, not silent', rms(b) < rms(a) && rms(b) > rms(a) * 0.3 && b.every(Number.isFinite), `${rms(a).toFixed(3)} said, ${rms(b).toFixed(3)} whispered`);
}
{ // the attendant's own speaker, in RP, whoever his name would have rolled
  const r = say({ seed: 'Chrome Attendant', sex: undefined }, 'Go home.'), j = W.posted.filter(m => m.type === 'line').pop();
  check('the chrome attendant is his own English speaker', r.backend === 'sibyl' && j.mix.length === 1 && voice.speakers[j.mix[0][0]] === 'p254' && j.line.trace.some(x => x.p === 'OWR'), JSON.stringify(j.mix));
  // and his machine treatment goes with the line: the same length of sound, not the same sound, and whole pieces
  const make = (o) => { const ps = [...voice.stream(j.line, j.mix, { register: j.register, ...o })], q = ps.at(-1), y = new Float32Array(q.at + q.audio.length); for (const p of ps) p.audio.forEach((x, k) => { y[p.at + k] += x; }); return y; };
  const apart = (a, b) => { let d = 0, e = 0; a.forEach((x, k) => { d += (x - b[k]) ** 2; e += x * x; }); return Math.sqrt(d / e); };
  const bent = make({ mods: j.mods });
  check('his mods reach the worker and are heard', j.mods?.length === 3 && bent.every(Number.isFinite) && apart(make({}), bent) > 0.1);
  check('a bent line in pieces is the whole line', apart(make({ mods: j.mods, first: 1e6 }), bent) < 1e-3);
  say({}, 'Go home.'); check('nobody else is bent', !W.posted.filter(m => m.type === 'line').pop().mods);
}
{ // effort (tools/voice-fit/neural/effort.py)
  const line = (o) => { say(o); return W.posted.filter(m => m.type === 'line').pop(); }, of = (o) => line(o).line.effort;
  const flat = of({}), call = of({ excite: 0.85 }), all = of({ excite: 1, delivery: voiceDelivery({ effort: 2 }) });
  check('a plain line has no effort on it, and a big call and a yell have', flat === 0 && call > 1.5 && call < 2 && of({ delivery: voiceDelivery({ effort: 2 }) }) === 2 && all <= 2.5 && of({ delivery: voiceDelivery({ mood: 'sad', i: 1 }) }) < 0, `${flat}, ${call}, ${all}`);
  if (voice.effort) {
    // 1 to 4 kHz against what's under it, on the same line told two ways
    const j = line({}), tip = (effort) => { const { T, ...inp } = voice.inputs({ ...j.line, effort }, j.mix), m = voice.acoustic({ T, ...inp }, j.mix); let hi = 0, lo = 0; for (let t = 0; t < T; t++) for (let c = 0; c < 100; c++) { const p = Math.exp(2 * m[t * 100 + c]); if (c < 31) lo += p; else if (c < 66) hi += p; } return 10 * Math.log10(hi / lo); };
    check('effort brightens the voice', tip(2) - tip(0) > 2, `${(tip(2) - tip(0)).toFixed(1)} dB`);
  }
}
const mixOf = (seed, sex) => { say({ seed, sex }); return W.posted.filter(m => m.type === 'line').pop().mix; };
const who = new Set();
for (let i = 0; i < 40; i++) for (const sex of ['male', 'female']) {
  const m = mixOf(`Person ${i}`, sex); who.add(sex + m);
  if (!m.every(([k]) => cast[k].sex === sex)) check(`Person ${i} is ${sex}`, false);
}
check('a name is always the same voice', String(mixOf('Person 7', 'male')) === String(mixOf('Person 7', 'male')));
check('and people mostly differ', who.size > 60, `${who.size} of 80`);

check('nobody but a presenter or an announcer is one of the men kept for the air', Array.from({ length: 200 }, (_, i) => mixOf(`Person ${i}`, 'male')).every(m => m.every(([k]) => voice.speakers[k][0] === 'p')));
// The people at a mic. SIBYL_CLEAR in audio-engine.js is who isn't breathy; these are the ones measured as breathy.
const BREATHY = new Set(['p316', 'p360', 'p363', 'p303', 'p305', 'p308', 'p329', 'p330', 'p341', 'p361', 'p362', 'p294', 'p306', 'p343']);
const PRESENTERS = ['Chip Vega', 'Dusty Merriman', 'Tug Brennan', 'Rennie Gault', 'John Akerson', 'Graham Mercer', 'Neil Mcmanistan', 'Brick Hardline', 'The Voice of Raptor', 'Dex Rime', 'Emory Vosk', 'Hal Dorn', 'Leland Vey', 'Bijou Pace', 'Chastity Vale', 'Marisa Okoye'];
const air = (seed, o = {}) => { const r = A.speak('Go home.', { seed, channel: 'tv', fresh: true, ...o }); return { r, ...(({ mix, pitch }) => ({ mix, pitch }))(W.posted.filter(m => m.type === 'line').pop()) }; };
const heard = new Map();
for (const p of PRESENTERS) {
  const { r, mix, pitch } = air(p), ids = mix.map(([i]) => voice.speakers[i]), same = [...heard].find(([, h]) => h.mix === String(mix) && Math.abs(h.pitch / pitch - 1) < 0.08);
  check(`${p} is on SIBYL`, r.backend === 'sibyl', r.backend);
  check(`${p} is cast by name`, !!A._voiceFor(p).sibyl && ids.every(Boolean));
  check(`${p} isn't breathy`, !ids.some(id => BREATHY.has(id)), ids.join());
  check(`${p} sounds like nobody else on air`, !same, same?.[0]);
  heard.set(p, { mix: String(mix), pitch });
}
for (let i = 0; i < 60; i++) for (const o of [{ announcer: true }, { pa: true }]) {
  const { r, mix } = air(`KSAB${i}`, o);
  if (r.backend !== 'sibyl' || mix.some(([k]) => BREATHY.has(voice.speakers[k]))) check(`an unnamed announcer (KSAB${i}) isn't breathy`, false, JSON.stringify(mix));
}
check('the men on air are the clear ones, at the pitch they were heard at', PRESENTERS.slice(0, 13).every(p => heard.get(p) && air(p).mix.every(([k]) => voice.speakers[k][0] !== 'p')) && air('Chip Vega').pitch === 1);
check('nothing to wait for once it is on', A.whenVoiceReady() === null);
{
  A._setSibylWorker(worker); const w = A.whenVoiceReady(), w2 = A.whenVoiceReady(); let done = 0; w?.then(() => { done++; });
  check('a set waits while it loads, and starts it loading', !!w && w === w2 && !!W && !W.gone);
  await new Promise(ok => setTimeout(ok, 80)); check('and goes on waiting', !done);
  const g = A.whenVoiceReady('welcome', 20000); check('and the greeting has its own wait', !!g && g !== w);
  ready(); await w; await g; check('then the first line is SIBYL\'s', air('Chip Vega').r.backend === 'sibyl' && A.whenVoiceReady() === null);
  A._setSibylWorker(worker); const f = A.whenVoiceReady(); W.onmessage({ data: { type: 'failed', message: 'test' } }); await f;
  check('a failed load stops the wait, for good', A.whenVoiceReady() === null && A.speak('Go home.', { seed: 'Chip Vega', channel: 'tv', fresh: true }).backend === 'worklet');
  A._setSibylWorker(worker); A.applyVolumeSettings({ ...on, sibyl: false }); check('switched off, nothing waits', A.whenVoiceReady() === null);
  const m0 = made; A.warmVoice(); check('or loads at sign-in', made === m0); A.applyVolumeSettings(on);
  A._setSibylWorker(worker); const m1 = made; A.warmVoice(); A.warmVoice(); check('signing in starts it loading, once', made === m1 + 1, `${made - m1}`); ready();
}

// Accents, whatever this file has: a British line goes to an English speaker, or to anybody when there are none.
const phones = () => W.posted.filter(m => m.type === 'line').pop().line.trace.map(x => x.p);
for (const some of [true, false]) {
  SPK = cast.map((c, i) => ({ sex: c.sex, accent: some && i % 2 ? 'rp' : undefined, f0: f0med[i] }));
  A._setSibylWorker(worker); say(); ready();
  for (let i = 0; i < 12; i++) for (const accent of ['rp', undefined]) {
    const r = say({ seed: `Person ${i}`, accent }, 'Go home.'), m = W.posted.filter(x => x.type === 'line').pop().mix;
    check(`accent ${accent || 'ga'}, English speakers ${some}`, r.backend === 'sibyl' && m.every(([k]) => (SPK[k].accent === 'rp') === (some && accent === 'rp')) && phones().includes('OWR') === (some && accent === 'rp'), JSON.stringify([m, phones()]));
  }
}

console.warn = warn;
console.log(fails ? `${fails} failed` : 'sibyl-smoke: ok');
process.exit(fails ? 1 : 0);
