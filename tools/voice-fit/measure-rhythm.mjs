// measure-rhythm.mjs: the rhythm of a line, speaker against voice.
//
//   node tools/voice-fit/measure-rhythm.mjs <align.json> <voice.json> <segs.json> [--t=<name>=<v> ...] [--v=<name>=<v> ...]
//
// Synthetic speech is often too even. English is stress-timed: long stressed vowels beside
// short reduced ones. From phone boundaries (the speaker's from align.py, the voice's from
// its own trace), with word gaps transparent and any written break ending a stretch:
//   %V      the share of speaking time that's vowel (Ramus, Nespor and Mehler 1999);
//   ΔC      the standard deviation of consonant intervals, ms (the same);
//   VarcoV  the vowel intervals' standard deviation over their mean, x100 (Dellwo 2006);
//   nPVI-V  the mean difference of successive vowel intervals over their mean, x100
//           (Grabe and Low 2002): how much one syllable's vowel differs from the next;
//   rate    vowels a second of speaking time. (Pauses aren't compared: the speaker's
//           alignment barely marks a line's end, and the voice's includes the full stop.)
// The speaker's boundaries are DTW from a render, so short phones are noisy; read the
// pattern, not the decimals.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VOW = new Set(['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OW', 'OY', 'AW', 'HA', 'HE']);
export function rhythm(phones, out) {
  let cur = null; const iv = [];   // [{v: bool, d}]
  const close = () => { if (cur) iv.push(cur); cur = null; };
  const flush = () => {
    close();
    const V = iv.filter(x => x.v).map(x => x.d), C = iv.filter(x => !x.v).map(x => x.d);
    out.V.push(...V); out.C.push(...C);
    for (let k = 0; k + 1 < V.length; k++) if (V[k] + V[k + 1] > 0.02) out.pvi.push(Math.abs(V[k] - V[k + 1]) / ((V[k] + V[k + 1]) / 2));
    iv.length = 0;
  };
  for (const ph of phones) {
    const d = ph.end - ph.start;
    if (ph.p === '_') continue;
    if (ph.p.startsWith('_') || ph.p === 'END') { if (ph.p !== 'END') out.pause.push(d * 1000); flush(); continue; }
    const v = VOW.has(ph.p);
    if (cur && cur.v === v) cur.d += d; else { close(); cur = { v, d }; }
    out.speak += d; if (v) out.syl++;
  }
  flush();
}
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const sd = a => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / a.length); };
const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
export const fresh = () => ({ V: [], C: [], pvi: [], pause: [], speak: 0, syl: 0 });
export const report = o => ({ '%V': +(100 * o.V.reduce((s, x) => s + x, 0) / (o.V.reduce((s, x) => s + x, 0) + o.C.reduce((s, x) => s + x, 0))).toFixed(1), 'ΔC ms': +(1000 * sd(o.C)).toFixed(1), VarcoV: +(100 * sd(o.V) / mean(o.V)).toFixed(1), 'nPVI-V': +(100 * mean(o.pvi)).toFixed(1), 'vowels/s': +(o.syl / o.speak).toFixed(2), 'zero-length V %': +(100 * o.V.filter(x => x < 0.012).length / o.V.length).toFixed(1), 'mean V ms': Math.round(1000 * mean(o.V)) });

if (process.argv[1] && process.argv[1].endsWith('measure-rhythm.mjs')) {
  const [, , ALIGN, VOICE, SEGS, ...rest] = process.argv;
  const align = JSON.parse(readFileSync(ALIGN, 'utf8')), segs = JSON.parse(readFileSync(SEGS, 'utf8'));
  const sp = fresh(), vo = fresh();
  for (const s of segs) if (align[s.id]) rhythm(align[s.id].phones, sp);
  const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
  for (const r of rest.filter(r => r.startsWith('--v='))) { const [n, v] = r.slice(4).split('='); voice[n] = +v; }
  const { render, A } = await setup();
  for (const r of rest.filter(r => r.startsWith('--t='))) { const [n, v] = r.slice(4).split('='); A.voiceTuning[n] = +v; }
  for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
  for (const s of segs) { const tr = []; render(s.text, voice, tr); rhythm(tr.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: tr[i + 1].at })), vo); }
  console.table({ speaker: report(sp), voice: report(vo) });
}
