// measure-joins.mjs: how deep the voice dips at a word boundary, speaker against voice.
//
//   node tools/voice-fit/measure-joins.mjs <speaker.wav> <align.json> <voice.json> <segs.json> [k=v ...] [--t=<name>=<v>]
//
// At a word boundary between two voiced sounds (vowel, nasal, liquid, glide on both sides),
// fluent speech usually doesn't dip at all: the words run on. ORACLE puts a 40 ms juncture
// segment there (`_` in PH) that relaxes the voice to 0.45. This takes the level (RMS over
// 20 ms) at the boundary against the mean of the levels at the middles of the sound before
// and after, in dB, and the gap the juncture adds (the time between the two sounds). The
// speaker's boundaries are align.py's, carried from a render by DTW, so their placement is
// approximate; the dip is read over 20 ms either side of the mark and the deepest taken.
// `--t=name=v` sets TUNING.name for the render (A.voiceTuning), `k=v` a worklet constant.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SON = new Set(['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OW', 'OY', 'AW', 'M', 'N', 'NG', 'L', 'R', 'W', 'Y']);
const rmsAt = (x, sr, t, w = 0.02) => { const a = Math.max(0, Math.round((t - w / 2) * sr)), b = Math.min(x.length, Math.round((t + w / 2) * sr)); let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; return 10 * Math.log10(e / Math.max(1, b - a) + 1e-20); };
export function joins(x, sr, phones, out) {
  for (let i = 1; i + 1 < phones.length; i++) {
    if (phones[i].p !== '_') continue;
    const a = phones[i - 1], b = phones[i + 1];
    if (!SON.has(a.p) || !SON.has(b.p)) continue;
    const mid = (a.end + b.start) / 2;
    let lo = Infinity; for (let d = -0.02; d <= 0.02; d += 0.005) lo = Math.min(lo, rmsAt(x, sr, mid + d));
    const ref = (rmsAt(x, sr, (a.start + a.end) / 2, 0.03) + rmsAt(x, sr, (b.start + b.end) / 2, 0.03)) / 2;
    out.dip.push(ref - lo); out.gap.push((b.start - a.end) * 1000);
  }
}
const med = v => { const s = [...v].sort((p, q) => p - q); return s[s.length >> 1]; };
const q = (v, p) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; };
export const report = (o) => ({ joins: o.dip.length, 'dip dB median': +med(o.dip).toFixed(1), 'dip IQR': `${q(o.dip, 0.25).toFixed(1)}..${q(o.dip, 0.75).toFixed(1)}`, 'gap ms median': +med(o.gap).toFixed(0) });

if (process.argv[1] && process.argv[1].endsWith('measure-joins.mjs')) {
  const [, , WAV, ALIGN, VOICE, SEGS, ...rest] = process.argv;
  const k = {}; for (const kv of rest.filter(r => r.includes('=') && !r.startsWith('--'))) { const [a, b] = kv.split('='); k[a] = +b; }
  const sp = { dip: [], gap: [] }, vo = { dip: [], gap: [] };
  const rec = readWav(WAV);
  for (const line of Object.values(JSON.parse(readFileSync(ALIGN, 'utf8')))) joins(rec.x, rec.sr, line.phones, sp);
  const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
  const { render, SR, A } = await setup({ k: Object.keys(k).length ? k : null });
  for (const r of rest.filter(r => r.startsWith('--t='))) { const [n, v] = r.slice(4).split('='); A.voiceTuning[n] = +v; }
  for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
  for (const s of JSON.parse(readFileSync(SEGS, 'utf8'))) {
    const trace = [];
    const x = render(s.text, voice, trace);
    joins(x, SR, trace.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: trace[i + 1].at })), vo);
  }
  console.table({ speaker: report(sp), voice: report(vo) });
}
