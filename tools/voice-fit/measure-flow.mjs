// measure-flow.mjs: how smoothly pitch and loudness run through a line, speaker against voice.
//
//   node tools/voice-fit/measure-flow.mjs <speaker.wav> <segs.json> <voice.json> [k=v ...] [--t=<name>=<v>]
//
// "Each word sounds cut together" can be the pitch as much as the sound: ORACLE reaches each
// pitch target with setTargetAtTime, a first-order approach that turns at full speed at every
// new target, where a larynx (which has mass) turns smoothly. Over each line, 10 ms frames,
// F0 by autocorrelation on voiced frames (55 to 300 Hz, r over 0.6), in semitones:
//   kinks/s   frames inside a voiced run of 6 or more where F0's second difference passes
//             0.6 semitones per frame squared, per second of voicing (a sharp turn);
//   slope     the median of |F0's first difference|, semitones a frame (how much it moves);
//   env       the median of |the level's first difference| in dB a frame inside voiced runs
//             (how bumpy the loudness is);
//   runs      the median length of a voiced run, ms (how often voicing stops).
// The speaker's lines are cut from the wav by segs.json's t0..t1.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';
import { to16k } from './glottal.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FS = 16000, H = 160, W = 640;
export function track(x16) {
  const fr = [];
  for (let s = 0; s + W <= x16.length; s += H) {
    let e = 0; for (let i = 0; i < W; i++) e += x16[s + i] ** 2;
    let best = -1, T = 0;
    const rs = new Float64Array(Math.ceil(FS / 55) + 2);
    for (let lag = Math.floor(FS / 300); lag <= Math.ceil(FS / 55); lag++) {
      let ab = 0, aa = 0, bb = 0;
      for (let i = 0; i + lag < W; i += 2) { const a = x16[s + i], b = x16[s + i + lag]; ab += a * b; aa += a * a; bb += b * b; }
      const r = ab / (Math.sqrt(aa * bb) + 1e-20); rs[lag] = r; if (r > best) { best = r; T = lag; }
    }
    // the peak between lags, by a parabola through it and its neighbours: a whole lag at
    // 16 kHz is 0.09 semitones at 84 Hz, coarser than the movement this file measures
    const a = rs[T - 1], c = rs[T + 1], den = a - 2 * best + c;
    const Tf = T > Math.floor(FS / 300) && den < 0 ? T + 0.5 * (a - c) / den : T;
    fr.push({ db: 10 * Math.log10(e / W + 1e-20), st: best > 0.6 ? 12 * Math.log2(FS / Tf / 100) : null });
  }
  // voiced only if loud enough: within 30 dB of the line's loudest frame
  const top = Math.max(...fr.map(f => f.db));
  for (const f of fr) if (f.db < top - 30) f.st = null;
  return fr;
}
export function flow(fr, out) {
  let run = [];
  const close = () => {
    if (run.length >= 6) {
      out.runs.push(run.length * 10);
      // octave slips aren't turns
      for (let i = 1; i < run.length; i++) { const d = run[i].st - run[i - 1].st; if (Math.abs(d) < 4) { out.slope.push(Math.abs(d)); out.env.push(Math.abs(run[i].db - run[i - 1].db)); } }
      for (let i = 1; i + 1 < run.length; i++) { const d2 = run[i + 1].st - 2 * run[i].st + run[i - 1].st; if (Math.abs(d2) < 4) out.d2.push(Math.abs(d2)); }
      out.voiced += run.length * 0.01;
    }
    run = [];
  };
  for (const f of fr) { if (f.st == null) close(); else run.push(f); }
  close();
}
const med = v => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };
export const fresh = () => ({ d2: [], slope: [], env: [], runs: [], voiced: 0 });
export const report = (o) => ({ 'kinks/s': +(o.d2.filter(v => v > 0.6).length / o.voiced).toFixed(2), 'slope st/frame': +med(o.slope).toFixed(3), 'env dB/frame': +med(o.env).toFixed(2), 'voiced run ms': med(o.runs), 'voiced s': +o.voiced.toFixed(1) });

if (process.argv[1] && process.argv[1].endsWith('measure-flow.mjs')) {
  const [, , WAV, SEGS, VOICE, ...rest] = process.argv;
  const k = {}; for (const kv of rest.filter(r => r.includes('=') && !r.startsWith('--'))) { const [a, b] = kv.split('='); k[a] = +b; }
  const segs = JSON.parse(readFileSync(SEGS, 'utf8'));
  const rec = readWav(WAV), sp = fresh(), vo = fresh();
  for (const s of segs) flow(track(to16k(rec.x.subarray(Math.round(s.t0 * rec.sr), Math.round(s.t1 * rec.sr)), rec.sr)), sp);
  const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
  const { render, SR, A } = await setup({ k: Object.keys(k).length ? k : null });
  for (const r of rest.filter(r => r.startsWith('--t='))) { const [n, v] = r.slice(4).split('='); A.voiceTuning[n] = +v; }
  for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
  for (const s of segs) flow(track(to16k(render(s.text, voice), SR)), vo);
  console.table({ speaker: report(sp), voice: report(vo) });
}
