// fit-reduction.mjs: the fitted voice's vowel targets refitted to the speaker's running speech.
//
//   node tools/voice-fit/fit-reduction.mjs <speaker.wav> <align.json> <voice.json> <segs.json> [--write]
//
// The vowel targets were fitted to citation words ("Say heed aloud", Part 1). In Part 3's
// sentences formants.mjs measured the voice's front F2 100-250 Hz over David's and its open
// F1 80-95 over. A first version pulled every vowel toward /ə/ by a share (Lindblom 1990) and
// gained almost nothing (25.9 to 25.1): it raised the close vowels' F1 while the open vowels'
// stayed high, because the differences are vowel by vowel, not a shrinking. So this measures
// each vowel's F1 and F2 medians on the speaker and on a render (LPC per frame, formants.mjs),
// moves the voice's target (and a diphthong's end) 80% of the way in log ratio, and does it
// twice, since moving one vowel changes what the controllers do round it. /ɝ/ also takes his
// F3. With `--write` the voice file gets the result. The score is the squared log2 ratio of
// F1 and of F2, weighted by frames, over vowels with 20 frames or more on both sides.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';
import { to16k } from './glottal.mjs';
import { measure } from './formants.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [, , WAV, ALIGN, VOICE, SEGS, ...rest] = process.argv;
const file = JSON.parse(readFileSync(VOICE, 'utf8'));
const voice = file.voice;
const segs = JSON.parse(readFileSync(SEGS, 'utf8')).filter((_, i) => i % 2 === 0);
const med = (v) => { if (!v.length) return NaN; const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };
const sum = (acc) => Object.fromEntries(Object.entries(acc).map(([p, v]) => [p, { n: v[0].f.length, f1: med(v[0].f), f2: med(v[1].f), f3: med(v[2].f) }]));
const rec = readWav(WAV), sp = {};
const x16 = to16k(rec.x, rec.sr);
for (const line of Object.values(JSON.parse(readFileSync(ALIGN, 'utf8')))) measure(x16, line.phones, sp);
const S = sum(sp);
const { render, SR, A } = await setup();
for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
const base = (p) => A._phTable ? (A._phTable()[p] || {}) : {};
function score(v) {
  const acc = {};
  for (const s of segs) { const tr = []; const x = render(s.text, v, tr); measure(to16k(x, SR), tr.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: tr[i + 1].at })), acc); }
  const V = sum(acc);
  let tot = 0, w = 0;
  for (const p of Object.keys(V)) { const s = S[p], q = V[p]; if (!s || s.n < 20 || q.n < 20) continue; const n = Math.min(s.n, q.n); tot += (Math.log2(q.f1 / s.f1) ** 2 + Math.log2(q.f2 / s.f2) ** 2) * n; w += n; }
  return { score: tot / w, V };
}
const v = JSON.parse(JSON.stringify(voice));
v.vowels = v.vowels || {};
const first = score(v);
console.log(`before: ${(1000 * first.score).toFixed(2)}`);
let cur = first;
for (let round = 1; round <= 2; round++) {
  for (const p of Object.keys(cur.V)) {
    const s = S[p], q = cur.V[p]; if (!s || s.n < 20 || q.n < 20) continue;
    const e = v.vowels[p] || { f: (base(p).f || []).slice(0, 2) };
    if (!e.f || e.f.length < 2) continue;
    const k1 = (s.f1 / q.f1) ** 0.8, k2 = (s.f2 / q.f2) ** 0.8;
    e.f = e.f.map((x, i) => (i === 0 ? Math.round(x * k1) : i === 1 ? Math.round(x * k2) : x));
    if (e.to) e.to = e.to.map((x, i) => (i === 0 ? Math.round(x * k1) : i === 1 ? Math.round(x * k2) : x));
    v.vowels[p] = e;
  }
  // /ɝ/'s F2 and F3 merged into one peak (180 Hz apart, his 425): take his F3
  if (v.vowels.ER && Number.isFinite(S.ER?.f3)) v.vowels.ER.f = [v.vowels.ER.f[0], v.vowels.ER.f[1], Math.round(S.ER.f3)];
  cur = score(v);
  console.log(`round ${round}: ${(1000 * cur.score).toFixed(2)}`);
}
console.log('vowel    F1 speaker/before/after     F2 speaker/before/after');
for (const p of Object.keys(S)) { const s = S[p], a = first.V[p], b = cur.V[p]; if (!a || !b || s.n < 20) continue; console.log(`${p.padEnd(5)} ${`${s.f1.toFixed(0)}/${a.f1.toFixed(0)}/${b.f1.toFixed(0)}`.padStart(20)} ${`${s.f2.toFixed(0)}/${a.f2.toFixed(0)}/${b.f2.toFixed(0)}`.padStart(22)}`); }
if (rest.includes('--write') && cur.score < first.score) {
  file.voice = v;
  file.timbre = { ...(file.timbre || {}), vowelsP3: { by: 'tools/voice-fit/fit-reduction.mjs, Part 3 running speech', score: { before: +(1000 * first.score).toFixed(2), after: +(1000 * cur.score).toFixed(2) } } };
  writeFileSync(VOICE, JSON.stringify(file, null, 1) + '\n');
  console.log('written to', VOICE);
}
