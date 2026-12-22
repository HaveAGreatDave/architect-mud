// Visemes: the mouth's timeline for a line (client/shared/lip-sync.js) off ORACLE's phonemes (docs/systems-expressions.md, "Lips").
//
//   node scripts/shapes/visemes.mjs
//
// It guards:
//   - ORACLE's phonemize() gives the same timeline for the same text every time, in order, ending in END, and the same
//     phonemes the voice says the line with (speak()'s trace), so a voiced and an unvoiced mouth say the same thing
//   - an unvoiced line's timeline lasts its reading time, and every shape in it is a mouth the figure can draw
//   - the lips shut on M, B and P and open on the vowels between them, and the jaw opens for "Mama"
//   - coarticulation: the S of "soup" is rounded by the vowel after it and the S of "seep" isn't; a word gap doesn't
//     shut the mouth between two words
//   - the mouth never snaps (no frame at 60 fps moves any number more than 0.3), comes on before the line and
//     goes off after it, and is null once it's over
//   - the mood under the words (mouthUnder): no speech is the mood's mouth, a grimace keeps its teeth while talking,
//     and the blend is continuous as a line starts and ends
//   - with no ORACLE on the page it still reads the letters
//   - the wiring, read off the files: a line's "says to ..." reaches the room, and the two look at each other
//
// Needs no browser, DB or network.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = (p) => new Function(readFileSync(join(ROOT, p), 'utf8'))();
const L = await import(pathToFileURL(join(ROOT, 'client/shared/lip-sync.js')));
const { MOUTHS, mouthTrack, textTrack, mouthAt, mouthUnder, readingTime, LIP_TUNE } = L;

let fails = 0;
const check = (label, cond, detail) => { if (!cond) { fails++; console.error(`  x ${label}${detail ? `\n      ${detail}` : ''}`); } };
const f2 = (v) => (+v).toFixed(2);

// the letters, before ORACLE is on the page
{
  const t = textTrack('Mind the bump.');
  check('with no ORACLE a line still has a mouth', t.length > 5 && mouthAt(t, 0.2), JSON.stringify(t.slice(0, 4)));
}

// ORACLE, on a stub audio context, as scripts/voice/timing-smoke.mjs runs it
const param = (v = 0) => ({ value: v, setValueAtTime() { return this; }, setTargetAtTime() { return this; },
  linearRampToValueAtTime() { return this; }, exponentialRampToValueAtTime() { return this; }, cancelScheduledValues() { return this; } });
const node = (extra = {}) => ({ connect: (d) => d, disconnect() {}, start() {}, stop() {}, ...extra });
class FakeContext {
  constructor() { this.currentTime = 0; this.sampleRate = 48000; this.state = 'running'; this.destination = node(); }
  createGain() { return node({ gain: param(1) }); }
  createOscillator() { return node({ type: 'sine', frequency: param(440), detune: param(0), setPeriodicWave() {} }); }
  createBiquadFilter() { return node({ type: 'lowpass', frequency: param(350), Q: param(1), gain: param(0), detune: param(0) }); }
  createBufferSource() { return node({ buffer: null, loop: false, playbackRate: param(1), detune: param(0) }); }
  createDelay() { return node({ delayTime: param(0) }); }
  createStereoPanner() { return node({ pan: param(0) }); }
  createDynamicsCompressor() { const n = node(); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = param(0); return n; }
  createWaveShaper() { return node({ curve: null, oversample: 'none' }); }
  createConvolver() { return node({ buffer: null }); }
  createPeriodicWave() { return {}; }
  createBuffer(ch, len) { const d = Array.from({ length: ch }, () => new Float32Array(len)); return { numberOfChannels: ch, length: len, sampleRate: 48000, getChannelData: (i) => d[i] }; }
  resume() { return Promise.resolve(); }
}
globalThis.window = globalThis;
globalThis.AudioContext = FakeContext;
globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(0), 0);
load('client/shared/formant-cmudict.js');
load('client/shared/audio-engine.js');
const A = globalThis.AudioEngine;
A.applyVolumeSettings({ enabled: true, tv: true, npcVoices: true, master: 1, tvVolume: 1 });
check('ORACLE exports phonemize', typeof A.phonemize === 'function');

const LINES = ['Mama, bring the boots.', 'Two soups, please.', 'Good evening, Coldwater.', "You're not from round here, are you?", 'Seep through the floor.'];
const codesOf = (tr) => tr.map((x) => x.p).filter((p) => p !== 'END' && !/^_/.test(p));
for (const text of LINES) {
  const a = A.phonemize(text, { seed: 'Rusty' }), b = A.phonemize(text, { seed: 'Rusty' });
  check(`"${text}": the same timeline every time`, JSON.stringify(a) === JSON.stringify(b));
  check(`"${text}": starts at 0 and ends in END`, a[0].at === 0 && a.at(-1).p === 'END', `${a[0].p}@${a[0].at} .. ${a.at(-1).p}`);
  check(`"${text}": in order`, a.every((x, i) => i === 0 || x.at >= a[i - 1].at));
  // the voice's own phonemes for it, on the npc channel as a room's line is said
  const trace = [];
  A.speak(text, { channel: 'npc', seed: 'Rusty', backend: 'graph', trace, fresh: true });
  A.cancelSpeech();
  check(`"${text}": the voice says it`, trace.length > 3 && trace.at(-1).p === 'END', `trace ${trace.length}`);
  check(`"${text}": phonemize gives the phonemes the voice says`, codesOf(a).join(' ') === codesOf(trace).join(' '), `phonemize ${codesOf(a).join(' ')}\n      voice     ${codesOf(trace).join(' ')}`);
  const voiced = mouthTrack(trace);
  check(`"${text}": every voiced shape is a mouth`, voiced.every((x) => MOUTHS[x.m] || x.m === 'gap'));
  // unvoiced, at reading pace
  const t = textTrack(text, 0.072, { seed: 'Rusty' }), want = readingTime(text, 0.072), got = t.at(-1).t - t[0].t;
  check(`"${text}": unvoiced lasts its reading time`, Math.abs(got - want) < 0.1, `${f2(got)} s against ${f2(want)} s`);
  check(`"${text}": every unvoiced shape is a mouth`, t.every((x) => MOUTHS[x.m] || x.m === 'gap'));
  // never snaps, on before it starts, off after, null once over
  const MAX_STEP = 0.3;
  let worst = 0, at = 0, prev = null;
  for (let s = t[0].t - 0.3; s < t.at(-1).t + 0.4; s += 1 / 60) {
    const m = mouthAt(t, s);
    if (m && prev) for (const k of ['open', 'wide', 'round', 'press', 'teeth']) { const d = Math.abs(m[k] - prev[k]); if (d > worst) { worst = d; at = s; } }
    prev = m || { ...MOUTHS.rest };
  }
  if (process.argv.includes('--verbose')) console.log(`"${text}": worst step ${f2(worst)} at ${f2(at)} s`);
  check(`"${text}": no frame moves the mouth more than ${MAX_STEP}`, worst <= MAX_STEP, `${f2(worst)} at ${f2(at)} s`);
  check(`"${text}": the mouth is off before and after`, mouthAt(t, t[0].t - 1) === null && mouthAt(t, t.at(-1).t + 1) === null);
  const half = mouthAt(t, (t[0].t + t.at(-1).t) / 2);
  check(`"${text}": fully on in the middle`, half && half.on === 1);
}

// Shut on the lips' sounds, open on the vowels between: "Mama" read off the voiced timeline and the unvoiced one.
const seg = (t, i) => [t[i].t, t[i + 1]?.t ?? t[i].t + 0.1];
const midOf = (t, i) => { const [a, b] = seg(t, i); return mouthAt(t, (a + b) / 2); };
for (const [kind, track] of [['unvoiced', textTrack('Mama, bring the boots.', 0.072, { seed: 'Rusty' })], ['voiced', (() => { const tr = []; A.speak('Mama, bring the boots.', { channel: 'npc', seed: 'Rusty', backend: 'graph', trace: tr, fresh: true }); A.cancelSpeech(); return mouthTrack(tr); })()]]) {
  const lips = track.map((x, i) => i).filter((i) => track[i].m === 'mbp');
  check(`${kind} "Mama, bring the boots.": four closures`, lips.length === 4, `${lips.length}`);
  // (at the closure's fullest: on a fast voice an M is 60 ms, and the lips meet for a moment of it)
  for (const i of lips) {
    const [a, b] = seg(track, i);
    let press = 0, open = 1;
    for (let s = a; s <= b; s += 0.005) { const m = mouthAt(track, s); press = Math.max(press, m.press); open = Math.min(open, m.open); }
    check(`${kind}: the lips meet for the closure at ${f2(track[i].t)} s`, press > 0.8 && open < 0.15, `press ${f2(press)}, open ${f2(open)}`);
  }
  const aa = track.findIndex((x) => x.m === 'aa'), m = midOf(track, aa);
  check(`${kind}: the jaw drops for the first vowel of "Mama"`, m.open > 0.45 && m.press < 0.5, `open ${f2(m.open)}, press ${f2(m.press)}`);
}

// Coarticulation: the S before a round vowel is round; the S before a spread one isn't.
{
  const sOf = (text, vowel) => { const t = textTrack(text, 0.072, { seed: 'Rusty' }), i = t.findIndex((x, j) => x.m === 'ss' && t[j + 1]?.m === vowel); return i < 0 ? null : midOf(t, i); };
  const soup = sOf('soup', 'oo'), seep = sOf('seep', 'ee');
  check('the S of "soup" is rounded by the vowel after it', soup && soup.round > 0.45, soup && `round ${f2(soup.round)}`);
  check('the S of "seep" is not', seep && seep.round < 0.15 && seep.wide > 0.5, seep && `round ${f2(seep.round)}, wide ${f2(seep.wide)}`);
  // a word gap is not a pause: "the boots" keeps its mouth moving
  const t = textTrack('Mama, bring the boots.', 0.072, { seed: 'Rusty' }), g = t.findIndex((x, j) => x.m === 'gap' && t[j - 1]?.m !== 'rest' && t[j + 1]?.m === 'th');
  const m = g < 0 ? null : mouthAt(t, t[g].t);
  check('a word gap leaves the mouth as it was', m && m.open > 0.15, m ? `open ${f2(m.open)}` : 'no gap before "the"');
  // with coarticulation off, the old ease from shape to shape
  LIP_TUNE.coart = 0;
  const e = midOf(t, t.findIndex((x) => x.m === 'aa'));
  check('LIP_TUNE.coart 0 eases from shape to shape', e && e.open > 0.95, e && `open ${f2(e.open)}`);
  LIP_TUNE.coart = 1;
}

// The mood under the words.
{
  const grim = { jaw: 0.14, teeth: 1, wide: 0.6 }, M = { ...MOUTHS.ah, on: 1 };
  const none = mouthUnder(null, grim), talk = mouthUnder(M, grim), edge = mouthUnder({ ...M, on: 0 }, grim);
  check('no speech is the mood\'s mouth', none.teeth === 1 && Math.abs(none.wide - 0.6) < 1e-9 && Math.abs(none.open - 0.14) < 1e-9, JSON.stringify(none));
  check('a grimace talks through its teeth', talk.teeth >= 0.7 && talk.wide > MOUTHS.ah.wide, JSON.stringify(talk));
  check('the blend is continuous as a line starts', Object.keys(none).every((k) => Math.abs(none[k] - edge[k]) < 1e-9), JSON.stringify(edge));
  const shut = mouthUnder({ ...MOUTHS.mbp, on: 1 }, { press: 0.6, smile: 0.5 }), bared = mouthUnder({ ...MOUTHS.mbp, on: 1 }, grim);
  check('an M still shuts the lips under any mood', shut.press >= 0.99 && shut.open < 0.05, JSON.stringify(shut));
  check('...and hides a grimace\'s teeth', bared.press >= 0.99 && bared.teeth < 0.05, JSON.stringify(bared));
}

// Where a room's lines come from and where they go (read off the files, since it takes a room to run): the line's
// "says to ..." reaches the room as `to`, the room keeps who's addressed, and a speaker and the one spoken to look at
// each other; an unvoiced line reads ORACLE's phonemes in the speaker's accent.
{
  const read = (p) => readFileSync(join(ROOT, p), 'utf8');
  const nb = read('client/game/js/panels/npc-bubbles.js'), ow = read('client/game/js/panels/oneworld-speech.js'), fv = read('client/game/js/panels/freelook-view.js'), rp = read('client/game/js/panels/gl/room-people.js');
  // the server's line, as npc-bubbles reads it: the name, the verb, who it's to and the words
  const said = /^(.+?) (\w+)(?: to ([^,"]+))?, "([\s\S]*)"$/;
  check('npc-bubbles reads who a line is said to', nb.includes(said.source), 'its pattern is not this one');
  const m = said.exec('Rusty O\'Toole says to Marta, "Mind the bump."');
  check('"X says to Y" gives the speaker, the one spoken to and the words', m && m[1] === "Rusty O'Toole" && m[3] === 'Marta' && m[4] === 'Mind the bump.', JSON.stringify(m));
  check('the line goes to the room with who it is to and its accent', /npc:voice', \{ detail: \{[^}]*\.\.\.\(to \? \{ to \} : \{\}\), \.\.\.\(accent \? \{ accent \} : \{\}\)/.test(nb));
  check('the room keeps who is addressed and reads an unvoiced line in the speaker\'s accent', /toOf\(name, now/.test(ow) && /speakerTo\(name, now/.test(ow) && /textTrack\(d\.text \|\| '', undefined, \{ seed: d\.name, accent: d\.accent \}\)/.test(ow));
  check('a speaker and the one spoken to look at each other', /sp\?\.toOf\(name, now\)/.test(fv) && /sp\.speakerTo\(name, now\)/.test(fv) && /\{ watch: eyeTo, watchHold: true \}/.test(fv));
  check('the figure draws the mood under the words', /mouthUnder\(M, X, cf\)/.test(rp));
}

if (fails) { console.error(`visemes: ${fails} failed`); process.exit(1); }
console.log('visemes: ok');
