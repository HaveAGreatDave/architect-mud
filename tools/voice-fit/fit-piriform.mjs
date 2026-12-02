// fit-piriform.mjs: the top of the tract fitted to the speaker's vowels: F4, F5 and the
// piriform zero (worklet `f4K`, `f5Hz`, `pz`, `pp`).
//
//   node tools/voice-fit/fit-piriform.mjs <speaker.wav> <align.json> <voice.json> <segs.json> [k=v ...]
//
// vowel-envelope.mjs found the voice's spectrum from 2.2 to 6.4 kHz rippling against the
// speaker's in almost every vowel: 5 dB under at 3 kHz, over at 3.8 and 4.8. The voice's F4
// sits at a median 3.56 kHz from the phone tables and its F5 at a fixed 4.8, and neither was
// ever fitted to anyone. A zero alone, the piriform fossae's (Dang & Honda 1997), made it
// worse (3.17 to 3.35 dB at 4.7 kHz). So this sweeps F4's scale and F5 first, then a zero
// on top of the best. Each line's tracks are rendered once; candidates replay them. The
// score is the mean voice-minus-speaker difference over the vowels in sixth octaves from 2.2
// to 6.4 kHz with a straight line (in log frequency) taken off, so it fits the ripple and
// leaves the brightness to fit-timbre.mjs. `k=v` pairs are laid under every candidate, and
// `oq=` sets the voice's.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { speakerAcc, accumulate, compare, EDGES } from './vowel-envelope.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [, , WAV, ALIGN, VOICE, SEGS, ...rest] = process.argv;
const fixed = {}; for (const kv of rest.filter(r => r.includes('=') && !r.startsWith('--'))) { const [a, b] = kv.split('='); fixed[a] = +b; }
const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
if (fixed.oq) { voice.oq = fixed.oq; delete fixed.oq; }
const segs = JSON.parse(readFileSync(SEGS, 'utf8')).filter((_, i) => i % 2 === 0);
const sp = speakerAcc(WAV, ALIGN);
const { render, play, SR, A } = await setup();
A._setFormantNet(JSON.parse(readFileSync(join(ROOT, 'client/shared/oracle-formant.json'), 'utf8')));
A._setSourceNet(JSON.parse(readFileSync(join(ROOT, 'client/shared/oracle-source.json'), 'utf8')));
A._setConsonantNet(JSON.parse(readFileSync(join(ROOT, 'client/shared/oracle-consonant.json'), 'utf8')));
const lines = segs.map(s => { const trace = []; render(s.text, voice, trace); return { last: render.last, phones: trace.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: trace[i + 1].at })) }; });
const sel = EDGES.slice(0, -1).map((e, i) => i).filter(i => EDGES[i] >= 2200 && EDGES[i + 1] <= 6400);
function score(k) {
  const acc = {};
  for (const l of lines) accumulate(play({ ...l.last, k: { ...l.last.k, ...fixed, ...k } }, l.last.processorOptions), SR, l.phones, acc);
  const { mean, rows } = compare(sp, { acc, sr: SR });
  const xs = sel.map(i => Math.log2(Math.sqrt(EDGES[i] * EDGES[i + 1]))), ys = sel.map(i => mean[i]);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const b = xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  const res = ys.map((y, i) => y - my - b * (xs[i] - mx));
  const W = rows.reduce((s, r) => s + r.n, 0);
  return { rms: Math.sqrt(res.reduce((a, v) => a + v * v, 0) / res.length), res, slope: b, vowel: rows.reduce((s, r) => s + r.rms * r.n, 0) / W };
}
const show = (k, s) => console.log(`  ${JSON.stringify(k)}: ripple ${s.rms.toFixed(2)} dB, per-vowel residual ${s.vowel.toFixed(2)} dB, tilt ${s.slope.toFixed(1)} dB/oct`);
const base = score({});
show({ off: true }, base);
let best = { ...base, k: {} };
console.log('F4 and F5:');
for (const f4K of [0.84, 0.88, 0.92, 0.96, 1]) for (const f5Hz of [3900, 4200, 4500, 4800]) for (const f5Bw of [300, 500]) {
  const k = { f4K, f5Hz, f5Bw }, s = score(k);
  if (s.rms < best.rms) { best = { ...s, k }; show(k, s); }
}
console.log('then a zero:');
const top = best.k;
for (const pzHz of [4000, 4400, 4800, 5200]) for (const pzBw of [200, 500]) for (const r of [1.12, 1.3]) {
  const k = { ...top, pzHz, pzBw, ppHz: Math.round(pzHz * r), ppBw: 600 }, s = score(k);
  if (s.rms < best.rms - 0.05) { best = { ...s, k }; show(k, s); }
}
console.log(`\nbest ${JSON.stringify(best.k)}: ripple ${best.rms.toFixed(2)} dB against ${base.rms.toFixed(2)}; per-vowel residual ${best.vowel.toFixed(2)} against ${base.vowel.toFixed(2)}`);
console.log('band Hz        now   best   (voice minus speaker, tilt taken off)');
sel.forEach((i, j) => console.log(`${EDGES[i].toFixed(0).padStart(6)}-${EDGES[i + 1].toFixed(0).padEnd(6)} ${base.res[j].toFixed(1).padStart(5)} ${best.res[j].toFixed(1).padStart(6)}`));
