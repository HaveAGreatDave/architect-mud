// measure-melody.mjs: how much the pitch moves, speaker against voice, line by line.
//
//   node tools/voice-fit/measure-melody.mjs <speaker.wav> <segs.json> <voice.json> [--t=<name>=<v> ...] [--v=<name>=<v> ...]
//
// "Monotone" can be three things, so this reads three: over each line's voiced frames
// (measure-flow.mjs's tracker, 10 ms, semitones re 100 Hz)
//   range   the 90th minus the 10th percentile, semitones (how far the line travels);
//   sd      the standard deviation, semitones;
//   flat    the share of frames inside a voiced run whose F0 moved under 0.03 semitones
//           from the frame before (pitch held dead still);
//   move    the median |change| a frame, semitones.
// Medians over the lines.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';
import { to16k } from './glottal.mjs';
import { track } from './measure-flow.mjs';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const med = v => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };
const pct = (v, p) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; };
export function melody(fr, out) {
  const st = fr.filter(f => f.st != null).map(f => f.st); if (st.length < 20) return;
  const m = st.reduce((a, b) => a + b, 0) / st.length;
  out.range.push(pct(st, 0.9) - pct(st, 0.1)); out.iqr.push(pct(st, 0.75) - pct(st, 0.25)); out.low.push(st.filter(v => v < pct(st, 0.5) - 7).length / st.length); out.sd.push(Math.sqrt(st.reduce((a, b) => a + (b - m) ** 2, 0) / st.length));
  let flat = 0, n = 0; const mv = [];
  for (let i = 1; i < fr.length; i++) if (fr[i].st != null && fr[i - 1].st != null) { const d = Math.abs(fr[i].st - fr[i - 1].st); if (d > 3) continue; n++; mv.push(d); if (d < 0.03) flat++; }
  if (n) { out.flat.push(flat / n); out.move.push(med(mv)); }
}
export const fresh = () => ({ range: [], sd: [], iqr: [], low: [], flat: [], move: [] });
export const report = o => ({ 'range st': +med(o.range).toFixed(2), 'sd st': +med(o.sd).toFixed(2), 'iqr st': +med(o.iqr).toFixed(2), 'octave-low %': +(100 * o.low.reduce((a, b) => a + b, 0) / o.low.length).toFixed(1), 'flat share': +med(o.flat).toFixed(2), 'move st/frame': +med(o.move).toFixed(3), lines: o.range.length });
if (process.argv[1] && process.argv[1].endsWith('measure-melody.mjs')) {
  const [, , WAV, SEGS, VOICE, ...rest] = process.argv;
  const segs = JSON.parse(readFileSync(SEGS, 'utf8')), rec = readWav(WAV), sp = fresh(), vo = fresh();
  for (const s of segs) melody(track(to16k(rec.x.subarray(Math.round(s.t0 * rec.sr), Math.round(s.t1 * rec.sr)), rec.sr)), sp);
  const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
  for (const r of rest.filter(r => r.startsWith('--v='))) { const [n, v] = r.slice(4).split('='); voice[n] = +v; }
  const { render, SR, A } = await setup();
  for (const r of rest.filter(r => r.startsWith('--t='))) { const [n, v] = r.slice(4).split('='); A.voiceTuning[n] = +v; }
  for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
  for (const s of segs) melody(track(to16k(render(s.text, voice), SR)), vo);
  console.table({ speaker: report(sp), voice: report(vo) });
}
