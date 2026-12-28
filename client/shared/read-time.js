// read-time.js: how long the voice takes to say a line, without making the sound.
//
// The broadcast server holds each spoken line for about as long as it takes to say, for every set at
// once, and it can't run ORACLE to find out: speak() costs about 80 ms a line and wants an audio
// context. So this is a fit: a few counts off the text over the speaker's own pace. Against speak()'s
// scheduled length for 902 lines out of the shows (2026-12-27) it's out by 0.18 s in the middle and
// 0.55 s at the 90th percentile, with no bias. The rule it replaced, 64 ms a character and 450, ran
// 1.4 s long on the average line, and that was the silence after every line on the TV.
//
// scripts/voice/read-time-smoke.mjs holds it to speak(). When a change to the voice's timing turns
// that red, refit the numbers here rather than widening the gate.
// No imports: the server reads it too.

// Seconds at a pace of 1: a constant, then a character, a word, a run of vowels, a comma or the like,
// a full stop or the like, a digit, a letter in capitals.
const FIT = [0.4881, 0.0743, -0.0602, 0.0236, 0.2344, 0.204, -0.0754, 0.0261];

// The named voices' own pace (audio-engine.js NAMED_VOICES), measured, their pauses and holds included.
export const NAMED_PACE = {
  architect: 1.27, 'chip vega': 1.81, 'dusty merriman': 1.52, 'tug brennan': 1.9, 'rennie gault': 1.54,
  'john akerson': 1.63, 'graham mercer': 1.46, 'neil mcmanistan': 1.15, 'bijou pace': 1.59, 'brick hardline': 1.55,
  'chastity vale': 1.63, 'the voice of raptor': 1.42, 'dex rime': 1.74, 'marisa okoye': 1.56, 'emory vosk': 1.66,
  'hal dorn': 1.55, 'leland vey': 1.37, 'the control voice': 1.37, control: 1.37, 'the dressing gantry': 1.37,
  'chrome attendant': 1.47, cyd: 1.49,
};
const MIDDLE_PACE = 1.6;

// Everybody else's is rolled off their name, the fourth draw of voiceFromName: the same hash and the
// same generator, or a speaker's lines run short or long all night.
function rolledPace(name) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < name.length; i++) { h ^= name.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0, v = 0;
  for (let i = 0; i < 4; i++) {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    v = ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  return 1.45 + v * 0.30;
}
const paces = new Map();
export function paceOf(name) {
  const k = String(name || '').toLowerCase().trim();
  if (!k) return MIDDLE_PACE;
  let p = paces.get(k);
  if (p == null) {
    p = NAMED_PACE[k] ?? rolledPace(k);
    if (paces.size > 2000) paces.clear();
    paces.set(k, p);
  }
  return p;
}

const count = (s, re) => (s.match(re) || []).length;
// The TV says a long line in pieces of this many characters (tv.js MAX_UTTERANCE), each with a start of its own.
const PIECE = 220, PIECE_S = 0.38;

// Seconds `who` takes to say `text`, markup and bug tags left out. 0 for nothing to say.
export function readSeconds(text, who = '') {
  const s = String(text || '').replace(/<[^>]*>/g, '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  if (!s) return 0;
  const x = [1, s.length, count(s, /\S+/g), count(s.toLowerCase(), /[aeiouy]+/g), count(s, /[,;:—]/g), count(s, /[.!?…]+(?=\s|"|$)/g), count(s, /\d/g),
    (s.match(/\b[A-Z]{2,}\b/g) || []).join('').length];
  let t = 0;
  for (let i = 0; i < x.length; i++) t += x[i] * FIT[i];
  return Math.max(0.3, t / paceOf(who)) + (Math.ceil(s.length / PIECE) - 1) * PIECE_S;
}
