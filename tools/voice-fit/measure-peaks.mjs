// measure-peaks.mjs: where an accent's pitch peak lands, speaker against voice.
//
//   node tools/voice-fit/measure-peaks.mjs <speaker.wav> <align.json> <voice.json> <segs.json> [--t=<name>=<v> ...] [--v=<name>=<v> ...]
//
// English prenuclear peaks land late: at the end of the accented vowel or in the syllable
// after it, later the longer the syllable and earlier when the next accent is close
// (Silverman and Pierrehumbert 1990; Ladd et al. 1999). For each accented vowel that isn't a
// phrase's last (a nuclear accent falls, so its peak is early by design) this finds the F0
// maximum (measure-flow.mjs's tracker) from the vowel's start to the end of the next vowel,
// and gives its time after the vowel's start, in ms and as a share of the vowel. Stress is
// carried to the speaker's alignment from the render line by line where the vowel counts agree.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';
import { to16k } from './glottal.mjs';
import { track } from './measure-flow.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VOW = new Set(['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OW', 'OY', 'AW']);
const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
function peaks(fr, t0, vows, flags, out) {
  for (let k = 0; k + 1 < vows.length; k++) {
    if (!flags[k].acc || flags[k].nuc || flags[k].last) continue;
    const v = vows[k], n = vows[k + 1], d = v.end - v.start;
    if (d < 0.04) continue;
    let best = -Infinity, at = null;
    for (let f = Math.round((v.start - t0) * 100); f <= Math.round((n.end - t0) * 100); f++) { const x = fr[f]; if (x && x.st != null && x.st > best) { best = x.st; at = f / 100 + t0; } }
    if (at == null) continue;
    out.ms.push(1000 * (at - v.start)); out.rel.push((at - v.start) / d);
  }
}
const fresh = () => ({ ms: [], rel: [] });
const report = o => ({ peaks: o.ms.length, 'ms after vowel start': Math.round(med(o.ms)), 'share of the vowel': +med(o.rel).toFixed(2), 'past the vowel %': Math.round(100 * o.rel.filter(r => r > 1).length / o.rel.length) });

if (process.argv[1] && process.argv[1].endsWith('measure-peaks.mjs')) {
  const [, , WAV, ALIGN, VOICE, SEGS, ...rest] = process.argv;
  const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
  for (const r of rest.filter(r => r.startsWith('--v='))) { const [n, v] = r.slice(4).split('='); voice[n] = +v; }
  const { render, SR, A } = await setup();
  for (const r of rest.filter(r => r.startsWith('--t='))) { const [n, v] = r.slice(4).split('='); A.voiceTuning[n] = +v; }
  for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
  const rec = readWav(WAV), align = JSON.parse(readFileSync(ALIGN, 'utf8'));
  const sp = fresh(), vo = fresh();
  for (const s of JSON.parse(readFileSync(SEGS, 'utf8'))) {
    const tr = []; const x = render(s.text, voice, tr);
    const ph = tr.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: tr[i + 1].at, acc: !!t.acc, nuc: !!t.nuc }));
    const vv = ph.filter(p => VOW.has(p.p));
    // the last vowel before each break is a phrase's last
    const flags = vv.map(v => ({ acc: v.acc, nuc: v.nuc, last: false }));
    { let vi = -1; for (const p of ph) { if (VOW.has(p.p)) vi++; else if (p.p.startsWith('_') && p.p !== '_' && vi >= 0) flags[vi].last = true; } if (vi >= 0) flags[vi].last = true; }
    peaks(track(to16k(x, SR)), 0, vv, flags, vo);
    const l = align[s.id]; if (!l) continue;
    const sv = l.phones.filter(p => VOW.has(p.p));
    if (sv.length === vv.length) peaks(track(to16k(rec.x.subarray(Math.round(s.t0 * rec.sr), Math.round(s.t1 * rec.sr)), rec.sr)), s.t0, sv, flags, sp);
  }
  console.table({ speaker: report(sp), voice: report(vo) });
}
