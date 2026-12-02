// fit-bandwidths.mjs: the formant bandwidths and the shelf fitted to the speaker's vowels,
// frame by frame.
//
//   node tools/voice-fit/fit-bandwidths.mjs <speaker.wav> <align.json> <voice.json> <segs.json>
//
// formants.mjs measured the fitted voice's F2 about 1.5 times as wide as David's and its F3
// about 1.8 times, with F1 the same or narrower: WK's `bwF` (0.75, 1, 1.5, 1) was fitted to
// VCTK's men, not him. And the shelf over 2.8 kHz (`hpcDb`) lifts front vowels' F3 6 to 7 dB
// over his. Narrower bands raise every peak, so the two are fitted together.
//
// Scored per frame, with formants.mjs's LPC, not on averaged spectra: a first version scored
// each vowel's long-term spectrum and found bandwidths made no difference (3.67 to 3.48 dB,
// all of it the shelf). An average over many words is smeared by how much a speaker's
// formants move from word to word, and a voice whose formants move less looks right there
// with peaks too wide. Per vowel with 30 frames or more on both sides, the score adds the
// squared log2 ratio of B2 and of B3 to his, and the squared difference of L2, L3 and L4 (each
// peak against F1) in units of 6 dB, weighted by frames. Each line's tracks are rendered once
// with the controllers on; candidates replay them.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';
import { to16k } from './glottal.mjs';
import { measure } from './formants.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [, , WAV, ALIGN, VOICE, SEGS] = process.argv;
const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
const segs = JSON.parse(readFileSync(SEGS, 'utf8')).filter((_, i) => i % 2 === 0);
const med = (v) => { if (!v.length) return NaN; const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };
const sum = (acc) => Object.fromEntries(Object.entries(acc).map(([p, v]) => [p, { n: v[0].f.length, b2: med(v[1].bw), b3: med(v[2].bw), l2: med(v[1].lv), l3: med(v[2].lv), l4: med(v[3].lv) }]));

const rec = readWav(WAV), sp = {};
const x16 = to16k(rec.x, rec.sr);
for (const line of Object.values(JSON.parse(readFileSync(ALIGN, 'utf8')))) measure(x16, line.phones, sp);
const S = sum(sp);
const { render, play, SR, A } = await setup();
for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
const lines = segs.map(s => { const trace = []; render(s.text, voice, trace); return { last: render.last, phones: trace.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: trace[i + 1].at })) }; });
function score(k) {
  const acc = {};
  for (const l of lines) measure(to16k(play({ ...l.last, k: { ...l.last.k, ...k } }, l.last.processorOptions), SR), l.phones, acc);
  const V = sum(acc);
  let tot = 0, w = 0; const part = { bw: 0, lv: 0 };
  for (const p of Object.keys(V)) {
    const s = S[p], v = V[p]; if (!s || s.n < 30 || v.n < 30) continue;
    const bw = Math.log2(v.b2 / s.b2) ** 2 + Math.log2(v.b3 / s.b3) ** 2;
    const lv = ((v.l2 - s.l2) / 6) ** 2 + ((v.l3 - s.l3) / 6) ** 2 + ((v.l4 - s.l4) / 6) ** 2;
    const n = Math.min(s.n, v.n);
    tot += (bw + lv) * n; part.bw += bw * n; part.lv += lv * n; w += n;
  }
  return { score: tot / w, bw: part.bw / w, lv: part.lv / w, V };
}
const show = (k, s) => console.log(`  ${JSON.stringify(k)}: ${s.score.toFixed(3)} (bandwidths ${s.bw.toFixed(3)}, levels ${s.lv.toFixed(3)})`);
const now = score({});
show({ now: lines[0].last.k.bwF, hpcDb: lines[0].last.k.hpcDb }, now);
let best = { ...now, k: {} };
// `--b1`: skip the first grid (its best on 2026-11-28 is the start) and fit B1 from F1.
if (!process.argv.includes('--b1')) {
  for (const b1 of [0.75, 1]) for (const b2 of [0.5, 0.65, 0.8, 1]) for (const b3 of [0.5, 0.7, 0.9, 1.2, 1.5]) for (const hpcDb of [8, 12, 16]) {
    const k = { bwF: [b1, b2, b3, 1], hpcDb }, s = score(k);
    if (s.score < best.score) { best = { ...s, k }; show(k, s); }
  }
} else {
  const start = { bwF: [0.75, 0.8, 1.2, 1], hpcDb: 12 };
  best = { ...score(start), k: start }; show(start, best);
}
// `--b2`: start from the voice as it stands and fit B2 rising with F2 (worklet `b2A`, `b2B`),
// the shelf re-tried (narrower back-vowel F2 and wider front-vowel F2 move the levels both
// ways at once, so the shelf the old widths needed may change)
if (process.argv.includes('--b2')) {
  best = { ...now, k: {} };
  const h0 = lines[0].last.k.hpcDb;
  for (const b2A of [70, 85, 100]) for (const b2B of [0.03, 0.06, 0.1]) for (const hpcDb of [h0 - 2, h0, h0 + 2]) {
    const k = { b2A, b2B, hpcDb }, s = score(k);
    if (s.score < best.score) { best = { ...s, k }; show(k, s); }
  }
} else {
// B1 rising with F1 (worklet `b1A`, `b1B`), on top of the best so far, the shelf re-tried
const base = best.k;
for (const b1A of [35, 45, 55, 65]) for (const b1B of [0.1, 0.2, 0.3, 0.4]) for (const hpcDb of [base.hpcDb - 2, base.hpcDb, base.hpcDb + 2]) {
  const k = { ...base, b1A, b1B, hpcDb }, s = score(k);
  if (s.score < best.score) { best = { ...s, k }; show(k, s); }
}
}
console.log(`\nbest ${JSON.stringify(best.k)}`);
console.log('vowel   B2 sp/now/best   B3 sp/now/best   L2 sp/now/best   L3 sp/now/best   L4 sp/now/best');
for (const p of Object.keys(S)) {
  const s = S[p], a = now.V[p], b = best.V[p]; if (!a || !b || s.n < 30) continue;
  const c = (key, dp = 0) => `${s[key].toFixed(dp)}/${a[key].toFixed(dp)}/${b[key].toFixed(dp)}`.padStart(17);
  console.log(`${p.padEnd(5)} ${c('b2')}${c('b3')}${c('l2')}${c('l3')}${c('l4')}`);
}
