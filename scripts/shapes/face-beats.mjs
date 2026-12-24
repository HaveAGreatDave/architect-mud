// The face on the words (client/shared/lip-sync.js beatTrack, beatsAt, beatFace) and the mood a show's line goes out
// in (docs/proposals/face-performance.md, phases 1 and 2).
//
//   node scripts/shapes/face-beats.mjs
//
// It guards:
//   - a line has the same beats voiced and unvoiced, in the same order, whoever says it
//   - every phrase's main accent has one, a question lifts and a statement settles, capitals are the biggest
//   - no beat moves the brows or the head faster than a person can, or further than its limit, and nothing's left
//     on the face when the line is over
//   - switched off, the face is exactly what the mood and the mouth made it
//   - an angry brow knits on a stress and doesn't lift
//   - every mood has a voice, and a mood with no strength is the same one for the voice and the face
//
// Needs no browser, DB or network.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = (p) => new Function(readFileSync(join(ROOT, p), 'utf8'))();
const imp = (p) => import(pathToFileURL(join(ROOT, p)));
const { mouthTrack, textTrack, mouthAt, beatTrack, beatsAt, beatFace, BEAT_MAX, LIP_TUNE } = await imp('client/shared/lip-sync.js');
const { MOODS, moodSpec, expressionOf } = await imp('client/shared/expressions.js');
const { VOICE_MOODS, voiceDelivery, MOOD_I } = await imp('client/shared/delivery.js');

let fails = 0;
const check = (label, cond, detail) => { if (!cond) { fails++; console.error(`  x ${label}${detail ? `\n      ${detail}` : ''}`); } };

// ORACLE on a stub audio context, as visemes.mjs runs it
const param = (v = 0) => ({ value: v, setValueAtTime() { return this; }, setTargetAtTime() { return this; },
  linearRampToValueAtTime() { return this; }, exponentialRampToValueAtTime() { return this; }, cancelScheduledValues() { return this; } });
const node = (extra = {}) => ({ connect: (d) => d, disconnect() {}, start() {}, stop() {}, ...extra });
class FakeContext {
  constructor() { this.currentTime = 0; this.sampleRate = 48000; this.state = 'running'; this.destination = node(); }
  createGain() { return node({ gain: param(1) }); }
  createOscillator() { return node({ type: 'sine', frequency: param(440), detune: param(0), setPeriodicWave() {} }); }
  createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0), detune: param(0) }); }
  createBufferSource() { return node({ buffer: null, loop: false, playbackRate: param(1), detune: param(0) }); }
  createWaveShaper() { return node({ curve: null, oversample: 'none' }); }
  createDynamicsCompressor() { return node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }); }
  createConvolver() { return node({ buffer: null }); }
  createDelay() { return node({ delayTime: param() }); }
  createStereoPanner() { return node({ pan: param() }); }
  createPeriodicWave() { return {}; }
  createBuffer(c, n, r) { return { length: n, sampleRate: r, duration: n / r, getChannelData: () => new Float32Array(n) }; }
  resume() { return Promise.resolve(); }
}
globalThis.window = globalThis;
globalThis.AudioContext = FakeContext;
globalThis.AudioWorkletNode = undefined;
load('client/shared/formant-cmudict.js');
load('client/shared/audio-engine.js');
const A = globalThis.AudioEngine;
if (!A?.speak || !A?.phonemize) { console.error('  x no ORACLE on the stub'); process.exit(1); }
try { A.setSettings?.({ enabled: true, speech: true }); A.resume?.(); } catch { /* the stub has no gesture to wait for */ }

const LINES = ['The ferry leaves at nine tomorrow, and it does not wait for anybody.', 'Did you see who signed for the crates?', 'I told you NOT to sign for anything.',
  'Because the man had a very large dog, and the dog had already read the contract.', 'Oh. You already opened them.', 'Hello.', 'It is four hundred tins of the same soup.'];
// (`fresh`: a word said in the last few seconds loses its stress, and each of these is said twice)
const traceOf = (text, seed) => { const tr = []; A.speak(text, { channel: 'npc', seed, trace: tr, fresh: true }); return tr; };
const shape = (beats) => beats.map((b) => b.k).join(' ');
for (const text of LINES) for (const seed of ['Rusty', 'Dot Haddow']) {
  const tr = traceOf(text, seed), quiet = textTrack(text, 0.072, { seed });
  check(`"${text}" (${seed}): the voice gave a timeline`, tr.length > 3, `${tr.length} phonemes`);
  check(`"${text}" (${seed}): the same beats voiced and not`, shape(beatTrack(tr)) === shape(quiet.beats), `voiced   ${shape(beatTrack(tr))}\n      unvoiced ${shape(quiet.beats)}`);
  const nucs = tr.filter((x) => x.nuc || x.acc === 2).length, marks = beatTrack(tr).filter((b) => ['main', 'emph', 'ask'].includes(b.k)).length;
  check(`"${text}" (${seed}): every main accent has one`, nucs > 0 && nucs === marks, `${nucs} accents, ${marks} beats`);
  // over the line at 60 fps, from the mouth, as the figure reads it
  const track = mouthTrack(tr), end = track.at(-1).t;
  let was = { brow: 0, nod: 0, lid: 0 }, brow = 0, nod = 0, big = 0;
  for (let t = -0.5; t < end + 0.6; t += 1 / 60) {
    const b = mouthAt(track, t)?.beat || { brow: 0, nod: 0, lid: 0 };
    brow = Math.max(brow, Math.abs(b.brow - was.brow)); nod = Math.max(nod, Math.abs(b.nod - was.nod)); big = Math.max(big, Math.abs(b.nod));
    was = b;
  }
  check(`"${text}" (${seed}): the brows ease`, brow < 0.16, `${brow.toFixed(3)} in a frame`);
  check(`"${text}" (${seed}): the head eases`, nod < 0.025 && big <= BEAT_MAX.nod, `${nod.toFixed(4)} rad in a frame, ${big.toFixed(3)} at most`);
  check(`"${text}" (${seed}): nothing's left after the line`, !was.brow && !was.nod && !was.lid);
}
const kinds = (text) => textTrack(text, 0.072, { seed: 'Rusty' }).beats.map((b) => b.k);
check('a question lifts', kinds('Did you see who signed for the crates?').includes('ask'));
check('a statement settles', kinds('It is on the hook.').includes('settle') && !kinds('It is on the hook.').includes('ask'));
check('capitals are marked', kinds('I told you NOT to sign.').includes('emph'));
const peak = (k) => { let m = 0; for (let t = -0.3; t < 1; t += 0.01) m = Math.max(m, beatsAt([{ k, t: 0, ...(k === 'ask' ? { e: 0.4 } : {}) }], t).brow); return m; };
check('an emphasised word is the biggest', peak('emph') > peak('ask') && peak('ask') > peak('main') && peak('main') > 0 && peak('word') === 0);

// off, and at no size, the face is untouched
{
  const track = textTrack(LINES[0], 0.072, { seed: 'Rusty' }), X = expressionOf('happy', 1), b = beatsAt(track.beats, track.beats[0].t);
  LIP_TUNE.beats = 0;
  check('LIP_TUNE.beats 0 has none', [...Array(200)].every((_, i) => !mouthAt(track, i / 50)?.beat));
  LIP_TUNE.beats = 1;
  check('no size is no change', beatFace(X, b, 0).X === X && beatFace(X, null).X === X && beatFace(X, b, 0).nod === 0);
  const F = beatFace(expressionOf('neutral'), { brow: 0.7, lid: 0.3, nod: -0.07, blink: 0 }).X, N = beatFace(expressionOf('angry', 1), { brow: 0.7, lid: 0.3, nod: -0.07, blink: 0 }).X, a = expressionOf('angry', 1);
  check('an angry brow knits and hardly lifts', N.browIn > a.browIn && N.browL - a.browL < 0.3 * F.browL, JSON.stringify({ plain: F.browL, angry: N.browL }));
}

// one mood for the voice and the face
for (const m of MOODS) if (m !== 'neutral') check(`the voice knows ${m}`, !!VOICE_MOODS[m] && !!voiceDelivery({ mood: m, i: MOOD_I }));
for (const m of Object.keys(VOICE_MOODS)) check(`the face knows ${m}`, MOODS.includes(m));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
check('a mood by name is at the usual strength', same(moodSpec('angry'), { m: 'angry', i: MOOD_I }) && same(moodSpec({ m: 'angry' }), { m: 'angry', i: MOOD_I }));
check('a strength is kept, between 0 and 1', same(moodSpec({ m: 'angry', i: 0.4 }), { m: 'angry', i: 0.4 }) && moodSpec({ m: 'angry', i: 4 }).i === 1 && moodSpec({ m: 'angry', i: 0 }).i === 0);
check('no mood, neutral and a word that isn\'t one are none', [null, '', 'neutral', 'purple', {}].every((v) => moodSpec(v) === null));

if (fails) { console.error(`face-beats: ${fails} failed`); process.exit(1); }
console.log('face-beats: ok');
