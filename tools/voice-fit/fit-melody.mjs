// fit-melody.mjs: the shape of the voice's pitch over a line, fitted to the speaker's.
//
//   node tools/voice-fit/fit-melody.mjs <speaker.wav> <segs.json> <voice.json> [--write]
//
// Pooled over Part 3, each line's pitch relative to its own median: David's middle half and
// the voice's matched, but his top 5% reached +4.6 semitones to the voice's +3.3, and the
// voice's bottom 5% fell to -4.9 to his -3.2. He speaks upward, accents rising off a floor
// (Pierrehumbert 1980's baseline); the voice spoke downward, small accents and deep falls,
// which is heard as monotone. This sweeps the voice's `lilt` (accent size) and `decl` (the
// fall over a phrase) and TUNING's `nucFall` (the fall after the last accent) and
// `downstep`, renders every other line, and scores the RMS difference of the percentiles
// 2, 5, 10, 25, 75, 90, 95 and 98, in semitones. `pitchFlow` and the voice's `jitter`
// are held at the values set with it (80, 0.028). `--write` keeps the best in the voice.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';
import { to16k } from './glottal.mjs';
import { track } from './measure-flow.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [, , WAV, SEGS, VOICE, ...rest] = process.argv;
const PS = [2, 5, 10, 25, 75, 90, 95, 98];
const pool = (fr, out) => { const st = fr.filter(f => f.st != null).map(f => f.st).sort((a, b) => a - b); if (st.length < 20) return; const m = st[st.length >> 1]; for (const v of st) out.push(v - m); };
const pct = (v) => { const s = [...v].sort((a, b) => a - b); return PS.map(p => s[Math.floor(p / 100 * (s.length - 1))]); };
const segs = JSON.parse(readFileSync(SEGS, 'utf8'));
const rec = readWav(WAV), sp = [];
for (const s of segs) pool(track(to16k(rec.x.subarray(Math.round(s.t0 * rec.sr), Math.round(s.t1 * rec.sr)), rec.sr)), sp);
const SP = pct(sp);
const file = JSON.parse(readFileSync(VOICE, 'utf8'));
const base = { ...file.voice, jitter: file.voice.jitter ?? 0.028 };
const { render, SR, A } = await setup();
A.voiceTuning.pitchFlow = base.pitchFlow ?? 80;
for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
const lines = segs.filter((_, i) => i % 2 === 0);
const T0 = { nucFall: A.voiceTuning.nucFall, downstep: A.voiceTuning.downstep };
function score(lk, dk, nf, ds) {
  A.voiceTuning.nucFall = T0.nucFall * nf; A.voiceTuning.downstep = T0.downstep * ds;
  const v = { ...base, lilt: base.lilt * lk, decl: base.decl * dk }, vo = [];
  for (const s of lines) pool(track(to16k(render(s.text, v), SR)), vo);
  const VO = pct(vo);
  return { rms: Math.sqrt(VO.reduce((a, x, i) => a + (x - SP[i]) ** 2, 0) / PS.length), VO };
}
console.log('speaker   ' + SP.map(x => x.toFixed(2).padStart(7)).join(''));
const now = score(1, 1, 1, 1);
console.log(`now       ${now.VO.map(x => x.toFixed(2).padStart(7)).join('')}   rms ${now.rms.toFixed(2)}`);
let best = { ...now, lk: 1, dk: 1, nf: 1, ds: 1 };
for (const lk of [1, 1.2, 1.4]) for (const dk of [0.6, 0.8, 1]) for (const nf of [0.5, 1]) for (const ds of [0.5, 1]) {
  if (lk === 1 && dk === 1 && nf === 1 && ds === 1) continue;
  const r = score(lk, dk, nf, ds);
  if (r.rms < best.rms) { best = { ...r, lk, dk, nf, ds }; console.log(`lilt x${lk} decl x${dk} nucFall x${nf} downstep x${ds}: ${r.VO.map(x => x.toFixed(2).padStart(7)).join('')}   rms ${r.rms.toFixed(2)}`); }
}
console.log(`\nbest lilt x${best.lk} decl x${best.dk} nucFall x${best.nf} downstep x${best.ds}: rms ${best.rms.toFixed(2)} against ${now.rms.toFixed(2)}`);
if (rest.includes('--write') && best.rms < now.rms) {
  // nucFall and downstep are TUNING (every voice); the voice carries them as its own D-scale fields
  file.voice = { ...file.voice, jitter: base.jitter, pitchFlow: A.voiceTuning.pitchFlow, lilt: +(base.lilt * best.lk).toFixed(4), decl: +(base.decl * best.dk).toFixed(4), nucFallK: best.nf, downstepK: best.ds };
  file.timbre = { ...(file.timbre || {}), melody: { by: 'tools/voice-fit/fit-melody.mjs', rms: { before: +now.rms.toFixed(2), after: +best.rms.toFixed(2) } } };
  writeFileSync(VOICE, JSON.stringify(file, null, 1) + '\n');
  console.log('written to', VOICE);
}
