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
//   - and its effort moves with its pitch, a call opens on its first word and not a fade in over it, and it's louder than
//     small talk: each was wrong for days with this gate green (2026-12-29)
//   - the voice's pulses are softened (SOFT in voice.js), or it buzzes
//   - a call is acted: a word said three times is short, short and long, the action word is hit, and it builds to its last word
//   - every presenter is cast by name, no two alike, on speakers of their own sex who aren't breathy, and so is an unnamed announcer
//   - a late line now and then leaves SIBYL on; four without a break, a slow device or a failed load send it off for a
//     rest, not for the session
//   - a set waits for the voice to load, once, and not when it's off, failed or already there; the greeting has a wait
//     of its own, and signing in starts the voice loading
//   - the sound is finite, not silent, and near ORACLE's pitch register
//   - the delivery (tune.bin) has the voice file's speakers in its order, re-times and re-tunes a plain line to the same
//     length to the frame, big calls too, gives the caller's trace the new times, says a line the same way twice, and
//     leaves a `learned: false` line and every line without it to ORACLE's rules
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NeuralVoice } from '../../client/shared/sibyl/voice.js';
import { Tune } from '../../client/shared/sibyl/tune.js';
import { voiceDelivery } from '../../client/shared/delivery.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = (p) => new Function(readFileSync(join(ROOT, p), 'utf8'))();
let fails = 0;
const check = (label, ok, detail) => { if (!ok) { fails++; console.error(`  x ${label}${detail ? `\n      ${detail}` : ''}`); } };

const played = [], worklets = [], gains = [], filters = [];
const param = (v = 0) => new Proxy({ value: v }, { get: (o, k) => (k in o ? o[k] : () => o), set: (o, k, x) => { o[k] = x; return true; } });
const node = (extra = {}) => ({ connect: (d) => d, disconnect() {}, start() {}, stop() {}, ...extra });
let now = 0;
class Ctx {
  constructor() { this.sampleRate = 48000; this.state = 'running'; this.destination = node(); this.audioWorklet = { addModule: () => Promise.resolve() }; }
  get currentTime() { return now; }
  createGain() { const n = node({ gain: param(1) }); gains.push(n); return n; }
  createOscillator() { return node({ frequency: param(440), detune: param(0), setPeriodicWave() {} }); }
  createBiquadFilter() { const n = node({ frequency: param(350), Q: param(1), gain: param(0), detune: param(0) }); filters.push(n); return n; }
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
const ready = (rate = 15) => W.onmessage({ data: { type: 'ready', plan, speakers: SPK, lead: 0.09, rate, effort: voice.effort } });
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
const bigCalls = () => { // a big call, as the network hears it. Run on the learned delivery, as the game says one (below)
  const V = /^(IY|IH|EH|AE|AA|AO|UH|UW|ER|AH|AX|EY|AY|OY|OW|AW)/, NM = voice.meta.mel, off = [];
  // how far the first vowel is under the line's middle one, dB. A breath comes before it, which no recording had.
  for (const [seed, text] of [['tug brennan', 'He shoots, he scores!'], ['chip vega', 'Goal! They have tied it!'], ['rennie gault', 'What a save, and we are live!'], ['bijou pace', 'Oh, what a hit!'], ['dusty merriman', 'Are you kidding me?'], ['marisa okoye', 'What a save, and we are live!']]) {
    say({ seed, sex: undefined, channel: 'tv', excite: 1 }, text);
    const j = W.posted.filter(m => m.type === 'line').pop(), i = voice.inputs(j.line, j.mix, j.pitch, j.register), m = voice.mels(i, j.mix), tr = j.line.trace;
    const lev = tr.map((t, k) => (V.test(t.p) && tr[k + 1] ? Math.round((t.at + tr[k + 1].at) * 50) : -1)).filter(n => n >= 0 && n < i.T).map(n => { let e = 0; for (let c = 3; c < 73; c++) e += Math.exp(2 * m[n * NM + c]); return 10 * Math.log10(e); });
    off.push(lev[0] - lev.slice().sort((a, b) => a - b)[lev.length >> 1]);
    if (off.length === 1) {
      check('a call opens on a breath, and the network starts on its first sound', i.lead > 10, `${i.lead} frames`);
      check('a call\'s effort moves with its pitch', Math.max(...i.effort) - Math.min(...i.effort) > 0.1 && Math.max(...i.effort) <= 2.6, `${Math.min(...i.effort)} to ${Math.max(...i.effort)}`);
    }
  }
  // each of them, not the middle one: ORACLE's own settings for a big call swallowed "Oh" by 20 dB and left "He" alone
  check('a call\'s first word is not swallowed', off.every(x => x > -6), off.map(x => x.toFixed(1)).join(', '));
  const lift = (excite) => { gains.length = 0; say({ excite }); return gains.some(n => Math.abs(20 * Math.log10(n.gain.value) - 6) < 0.3); };
  check('a big call is louder than small talk', lift(1) && !lift(0));
  const shelves = (excite) => { filters.length = 0; say({ excite }); return filters.filter(f => /shelf|peaking/.test(f.type) && Math.abs(f.gain.value) > 0.1).length; };
  check('and no brighter than the network made it', shelves(1) === shelves(0), `${shelves(0)} equalisers on small talk, ${shelves(1)} on a call`);
  const q = job.line, i = voice.inputs({ ...q, effort: 0 }, job.mix, job.pitch, job.register);
  check('a plain line is said evenly', i.effort.every(e => e === 0));
  // a vowel held longer than anybody in the recordings did: how much the last third of it sounds like the first
  say({ seed: 'brick hardline', sex: undefined, channel: 'tv', excite: 0.85 }, 'They have broken through the gate, nooo!');
  const j = W.posted.filter(m => m.type === 'line').pop(), z = voice.inputs(j.line, j.mix, j.pitch, j.register), y = [...voice.stream(j.line, j.mix, { pitch: j.pitch, register: j.register, first: 1e6 })][0].audio;
  let a = 0, b = 0; for (let s = 0, n = 1; n <= z.T; n++) if (n === z.T || z.phone[n] !== z.phone[s]) { if (n - s > b - a && s >= z.lead) [a, b] = [s, n]; s = n; }
  const same = (t) => { const P = 24000 / z.f0[t], n = Math.round(2.5 * P), o = t * 240 - (n >> 1); let best = 0; for (let k = Math.floor(P * 0.88); k <= P * 1.12; k++) { let u = 0, v = 0, w = 0; for (let i = 0; i < n; i++) { const p = y[o + i], r = y[o + i + k]; u += p * r; v += p * p; w += r * r; } best = Math.max(best, u / Math.sqrt(v * w)); } return best; };
  const clear = Array.from({ length: b - a - 20 }, (_, n) => same(a + 5 + n)), mean = clear.reduce((s, x) => s + x, 0) / clear.length;
  check('a drawn-out vowel stays a voice to its end', b - a > 30 && mean > 0.8, `${b - a} frames, each cycle ${(100 * mean).toFixed(0)}% like the last`);

  // How a call is acted (David, 2026-12-29): "two short back, back, then one emphasized BAACK", "words like shoots should be
  // emphasized", "it's in the net! should have a rising excitement to it".
  const told = (seed, text, excite = 1) => { say({ seed, sex: undefined, channel: 'tv', excite }, text); return W.posted.filter(m => m.type === 'line').pop(); };
  const vowels = (l) => l.trace.map((x, k, all) => ({ ...x, d: (all[k + 1]?.at ?? x.at) - x.at })).filter(x => V.test(x.p));
  const MIC = ['tug brennan', 'chip vega', 'rennie gault', 'bijou pace', 'marisa okoye'], middle = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const backs = (seed, text, excite) => vowels(told(seed, text, excite).line).filter(x => x.p === 'AE').map(x => x.d);
  const runs = MIC.map(m => backs(m, 'He is going back, back, back!'));
  check('"back, back, back!" is short, short and drawn out', runs.every(r => r.length === 3 && r[0] < 0.25 && r[1] < 0.25 && r[2] > 0.22 && r[2] > 1.4 * Math.max(r[0], r[1])), runs.map(r => r.map(x => x.toFixed(2)).join(' ')).join(', '));
  const [twice, calm] = [backs('chip vega', 'He is going back, back!'), backs('chip vega', 'He is going back, back, back.', 0)];
  check('said twice, or calmly, it is not', Math.max(...calm) < 0.22 && Math.max(...twice) <= 0.32, [...twice, ...calm].map(x => x.toFixed(2)).join(' '));
  // Emphasis is volume before it's length ("live" was held 0.73 s, and growled)
  const lean = MIC.map(m => { const { line } = told(m, 'They have broken through the gate, and we are live!'), v = vowels(line), i = voice.inputs(line, [[0, 1]], 1, 1), dB = (x) => i.loud[Math.round((x.at + x.d / 2) * 100)] * 8.686; return [Math.max(...v.map(x => x.d)), dB(v.at(-1)) - middle(v.slice(0, -1).map(dB))]; });
  check('a call leans on a word by being louder, and does not stretch it', lean.every(([s, dB]) => s < 0.36 && dB > 2), lean.map(([s, dB]) => `${s.toFixed(2)} s ${dB.toFixed(1)} dB`).join(', '));
  const lands = (text) => { const { line } = told('bijou pace', text), v = vowels(line); return [v.filter(x => x.held).map(x => x.p).join(), v.filter(x => x.acc === 2).map(x => x.p).join(), v]; };
  const folks = lands('You are not going to believe this, folks, but we have a winner!');
  check('it lands on the news, and not on who it is told to', folks[0] === 'IH' && !folks[2].filter(x => x.p === 'OW').at(-1).acc, folks[0]);
  const but = lands('It was over, but we have a winner!')[0];
  check('and a "but" does not take it off its main word', but === 'IH', but);
  const [game, save, show] = ['What a game!', 'What a save!', 'What a show we have tonight!'].map(lands);
  check('"WHAT a game", "what a SAVE", "what a SHOW we have tonight"', game[1] === 'AH' && !game[0] && save[0] === 'EY' && !save[1] && show[0] === 'OW', [game, save, show].map(x => `held ${x[0] || 'none'}, hit ${x[1] || 'none'}`).join('; '));
  const shoots = (excite) => vowels(told('tug brennan', 'He shoots, and it is in the net!', excite).line).find(x => x.p === 'UW')?.acc;
  check('a call hits its action word, and a plain line does not', shoots(1) === 2 && shoots(0) === 1, `${shoots(1)}, ${shoots(0)}`);
  const rise = MIC.map(m => {
    const j = told(m, 'He walks in alone, he shoots, and it is in the net!'), i = voice.inputs(j.line, j.mix, j.pitch, j.register), mel = voice.mels(i, j.mix);
    const v = vowels(j.line).filter(x => x.acc).map(x => { const a = Math.round(x.at * 100), b = Math.round((x.at + x.d) * 100), n = (a + b) >> 1; let top = -99; for (let t = a; t < b; t++) { let e = 0; for (let c = 3; c < 73; c++) e += Math.exp(2 * mel[t * NM + c]); top = Math.max(top, 10 * Math.log10(e)); } return [12 * Math.log2(i.f0[n]), i.effort[n], top]; });
    return [0, 1, 2].map(k => v.at(-1)[k] - middle(v.slice(0, -1).map(x => x[k])));
  });
  const [st, push, dB] = [0, 1, 2].map(k => middle(rise.map(r => r[k])));
  check('a call builds to the word it lands on: higher, harder and no quieter', st > 1 && push > 0.1 && dB > 0, `${st.toFixed(1)} semitones, ${push.toFixed(2)} effort, ${dB.toFixed(1)} dB`);

  // Buzz: how deep a man's loudness beats at his pitch under 1 kHz, which was 0.63 where people's is 0.46 (buzz.py)
  const beat = (soft) => {
    say({ seed: 'rennie gault', sex: undefined, channel: 'tv' }, 'That is a tired line out there, and they know it.');
    const j = W.posted.filter(m => m.type === 'line').pop(), i = voice.inputs(j.line, j.mix, j.pitch, j.register), was = voice.soft; voice.soft = soft ?? was;
    const y = [...voice.stream(j.line, j.mix, { pitch: j.pitch, register: j.register, first: 1e6 })][0].audio; voice.soft = was;
    let l = 0, h = 0, e = 0; const env = y.map(x => { h += 0.026 * (x - h); l += 0.23 * (x - h - l); return e += 0.12 * (Math.abs(l) - e); }), D = [];
    for (const v of vowels(j.line)) { const t = Math.round((v.at + v.d / 2) * 100), P = 24000 / i.f0[t], n = Math.round(2 * P), o = t * 240 - (n >> 1); let c = 0, s = 0, m = 0; for (let k = 0; k < n; k++) { const x = env[o + k]; m += x; c += x * Math.cos(2 * Math.PI * k / P); s += x * Math.sin(2 * Math.PI * k / P); } D.push(2 * Math.hypot(c, s) / m); }
    return middle(D);
  };
  const [soft, sharp] = [beat(), beat({ spread: 0, loose: 0, flutter: 0 })];
  check('his pulses are softened, or he buzzes', soft < sharp * 0.85, `${soft.toFixed(2)}, and ${sharp.toFixed(2)} as the network makes them`);
};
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
// Lombard Grid doesn't say who's a man, and the voice file has g28 down as one (cast.mjs ALSO): she was 40% of Neil until 2026-12-28.
const sexOf = (i) => (voice.speakers[i] === 'g28' ? 'female' : cast[i].sex);
const heard = new Map();
for (const p of PRESENTERS) {
  const { r, mix, pitch } = air(p), ids = mix.map(([i]) => voice.speakers[i]), same = [...heard].find(([, h]) => h.mix === String(mix) && Math.abs(h.pitch / pitch - 1) < 0.08);
  check(`${p} is on SIBYL`, r.backend === 'sibyl', r.backend);
  check(`${p} is cast by name`, !!A._voiceFor(p).sibyl && ids.every(Boolean));
  check(`${p} is made of their own sex`, mix.every(([i]) => sexOf(i) === (A._voiceFor(p).f0 < 145 ? 'male' : 'female')), ids.join());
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

{ // Late lines and rests. The long timers are held here and rung by hand.
  const held = [], real = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => (ms >= 30000 ? (held.push({ f, ms }), 0) : real(f, ms, ...a));
  A._setSibylWorker(worker); say(); ready();
  const line = (late) => { const r = say(); if (r.backend !== 'sibyl') return false; const j = W.posted.filter(m => m.type === 'line').pop(); now += 0.05 + A.sibylState().lead + (late ? 0.5 : -0.02); W.onmessage({ data: { type: 'piece', id: j.id, at: 0, audio: new Float32Array(24000), last: true } }); now += 2; return true; };
  let stayed = true; for (let i = 0; i < 12; i++) stayed = line(true) && line(false) && line(false) && stayed;
  check('a late line now and then never turns it off', stayed && A.sibylState().state === 'on' && !held.length, JSON.stringify(A.sibylState()));
  for (let i = 0; i < 4; i++) line(true);
  check('four late lines without a break do, and the worker stays', say().backend === 'worklet' && !W.gone && held.length === 1, JSON.stringify(A.sibylState()));
  const m0 = made; held.pop().f();
  check('and after a rest it is timed again, not fetched again', W.posted.at(-1)?.type === 'time' && made === m0 && say().backend === 'worklet');
  ready(2); const longer = held.pop();
  check('still slow, it rests for longer', say().backend === 'worklet' && longer?.ms > 30000);
  longer.f(); ready(); check('and a device with the time for it has SIBYL back', say().backend === 'sibyl' && A.sibylState().late === 0);
  A._setSibylWorker(worker); say(); let n = made;
  for (let i = 0; i < 8; i++) { W.onmessage({ data: { type: 'failed', message: 'test' } }); if (!held.length) break; held.pop().f(); }
  check('a load that fails is tried again, a few times', made === n + 3 && !held.length && say().backend === 'worklet', `${made - n} more`);
  A._setSibylWorker(worker); say(); W.onmessage({ data: { type: 'failed', message: 'test' } }); held.pop().f(); ready();
  check('and the second try can be the one', say().backend === 'sibyl');
  globalThis.setTimeout = real;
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

// The delivery: people's timing and tune in place of the rules'.
{
  const d = readFileSync(join(ROOT, 'client/shared/sibyl/tune.bin')), tune = await Tune.load(d.buffer.slice(d.byteOffset, d.byteOffset + d.length));
  check('the delivery has the voice file\'s speakers, in its order', tune.speakers.join() === voice.speakers.join());
  SPK = cast.map((c, i) => ({ id: voice.speakers[i], sex: c.sex, accent: c.accent, f0: f0med[i] }));
  A._setSibylTune(async () => tune); A._setSibylWorker(worker); say(); await A._sibylTuned(); ready();
  const take = (text, o = {}) => { const trace = [], r = say({ seed: 'Joan Pell', ...o, trace }, text); return { r, trace, line: W.posted.filter(x => x.type === 'line').pop().line }; };
  const same = (a, b) => a.trace.every((x, i) => Math.abs(x.at - b.trace[i].at) < 1e-6);
  for (const text of [TEXT, 'No.', 'nods again, satisfied that the point has been fully made', 'Did he say when, or where, or anything at all?', 'Well, I never knew that! Six of them, and all in one night, by the river.', 'Nooooo! Not the good chair.']) {
    const a = take(text, { learned: false }), b = take(text), T = b.trace;
    check(`"${text}" is as long, to the frame`, a.line.frames === b.line.frames && a.r.duration === b.r.duration && b.line.tracks.length === a.line.tracks.length, `${a.line.frames} frames, ${b.line.frames}`);
    check(`"${text}" has the same sounds, in order, at new times`, T.length === a.trace.length && T.every((x, i) => x.p === a.trace[i].p && (!i || x.at >= T[i - 1].at - 1e-9)) && !same(a, b), JSON.stringify(T));
    check(`"${text}" tells its caller the times SIBYL says it at`, b.line.trace.every((x, i) => Math.abs(x.at - T[i].at) < 1e-9));
    const f = Array.from({ length: b.line.frames }, (_, n) => b.line.tracks[n * track.length]);
    check(`"${text}" is in a voice's range`, b.line.tracks.every(Number.isFinite) && Math.min(...f) > 60 && Math.max(...f) < 600, `${Math.min(...f).toFixed(0)} to ${Math.max(...f).toFixed(0)} Hz`);
    check(`"${text}" is the same twice`, same(b, take(text)));
    // a big call opens on a breath in, and closes when it did
    const U = A.voiceTuning, was = { ...U }; for (const learnedHold of [0, 1]) {
      const o = take(text, { excite: 0.9, learned: false }); Object.assign(U, { learnedMax: 9, learnedHold }); const n = take(text, { excite: 0.9 }); Object.assign(U, { learnedMax: was.learnedMax, learnedHold: was.learnedHold });
      const q = o.trace.findLastIndex(x => x.p !== 'END'), z = (x) => [x.trace[0].at, x.trace.at(-1).at, ...(o.trace[q].p[0] === '_' ? [x.trace[q].at] : [])];
      check(`"${text}" sold starts and ends when it did, hold ${learnedHold}`, !same(o, n) && z(o).every((v, i) => Math.abs(v - z(n)[i]) < 0.006) && n.line.frames === o.line.frames && n.line.tracks.every(Number.isFinite), `${z(o).map(x => x.toFixed(3))}, ${z(n).map(x => x.toFixed(3))}`);
    }
    check(`"${text}" sold is the network's too`, !same(take(text, { excite: 0.8 }), take(text, { excite: 0.8, learned: false })));
    U.learnedMax = 0.15; const back = take(text, { excite: 0.8 }); U.learnedMax = was.learnedMax;
    check(`"${text}" sold can be handed back to ORACLE`, same(back, take(text, { excite: 0.8, learned: false })));
  }
  bigCalls();
  // A drawn-out word keeps ORACLE's climb and waver: on three points it was flat, or slid down
  for (const excite of [0, 1]) {
    const through = (x) => { const l = x.line, T = l.trace, i = T.findIndex((t, k) => T[k + 1] && t.p[0] !== '_' && T[k + 1].at - t.at > 0.4), at = (u) => Math.log2(l.tracks[Math.round((T[i].at + (T[i + 1].at - T[i].at) * u) / l.frame) * track.length]) * 12; return i < 0 ? null : [0.3, 0.5, 0.7].map(u => at(u) - at(0.15)); };
    const o = through(take('It is goooooone!', { excite, learned: false })), n = through(take('It is goooooone!', { excite }));
    check(`a drawn-out word moves as ORACLE has it, excite ${excite}`, o && n && o.every((v, i) => Math.abs(v - n[i]) < 0.6), `${o?.map(x => x.toFixed(1))}, ${n?.map(x => x.toFixed(1))}`);
  }
  A._setSibylTune(async () => { throw new Error('test'); }); A._setSibylWorker(worker); say(); await A._sibylTuned(); ready();
  check('with no delivery to load, SIBYL speaks on ORACLE\'s', take(TEXT).r.backend === 'sibyl' && same(take(TEXT), take(TEXT, { learned: false })));
}

console.warn = warn;
console.log(fails ? `${fails} failed` : 'sibyl-smoke: ok');
process.exit(fails ? 1 : 0);
