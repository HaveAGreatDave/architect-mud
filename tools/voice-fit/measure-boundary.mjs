// measure-boundary.mjs: the pitch of the last vowel before a break, speaker against voice.
//
//   node tools/voice-fit/measure-boundary.mjs <speaker.wav> <align.json> <voice.json> <segs.json> [--t=<name>=<v> ...]
//
// A boundary tone is most of how a listener hears which mark was written: a full stop
// falls, a yes/no question rises, a comma's continuation in English is usually a dip and
// a rise (L-H%, Pierrehumbert 1980; Beckman and Ayers' ToBI). For the last vowel before
// each written break, this reads F0 (measure-flow.mjs's tracker) at 10, 30, 50, 70 and 90%
// of the vowel and at the end of the voicing that follows it, in semitones against the
// line's median, and prints the median shape per kind of break. The speaker's vowels are
// align.py's, matched to the render's breaks line by line where the vowel counts agree.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';
import { to16k } from './glottal.mjs';
import { track } from './measure-flow.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VOW = new Set(['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OW', 'OY', 'AW']);
const KIND = { _C: 'comma', _L: 'list comma', _LA: 'before and', __: 'full stop', _Q: 'yes/no question', _QW: 'wh-question', _X: 'exclamation', _M: 'minor break' };
const P = [0.1, 0.3, 0.5, 0.7, 0.9];
const med = a => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
function shapes(fr, t0, vows, breaks, out) {
  const st = fr.filter(f => f.st != null).map(f => f.st).sort((a, b) => a - b);
  if (st.length < 20) return;
  const m = st[st.length >> 1];
  const at = (t) => { const f = fr[Math.round((t - t0) * 100)]; return f && f.st != null ? f.st - m : NaN; };
  breaks.forEach((b, k) => {
    if (!b) return;
    const v = vows[k], d = v.end - v.start; if (d < 0.05) return;
    const row = P.map(p => at(v.start + p * d));
    // the end of the voicing after the vowel (a sonorant coda carries the tone on)
    let e = NaN; for (let t = v.end; t < v.end + 0.15; t += 0.01) { const x = at(t); if (Number.isFinite(x)) e = x; else break; }
    row.push(Number.isFinite(e) ? e : row[4]);
    (out[b] ??= []).push(row);
  });
}
if (process.argv[1] && process.argv[1].endsWith('measure-boundary.mjs')) {
  const [, , WAV, ALIGN, VOICE, SEGS, ...rest] = process.argv;
  const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
  const { render, SR, A } = await setup();
  for (const r of rest.filter(r => r.startsWith('--t='))) { const [n, v] = r.slice(4).split('='); A.voiceTuning[n] = +v; }
  for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
  const rec = readWav(WAV), align = JSON.parse(readFileSync(ALIGN, 'utf8'));
  const sp = {}, vo = {};
  for (const s of JSON.parse(readFileSync(SEGS, 'utf8'))) {
    const tr = []; const x = render(s.text, voice, tr);
    const ph = tr.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: tr[i + 1].at }));
    const vv = [], br = [];
    for (const p of ph) { if (VOW.has(p.p)) { vv.push(p); br.push(null); } else if (KIND[p.p] && vv.length && br[br.length - 1] == null) br[br.length - 1] = KIND[p.p]; }
    if (vv.length && br[br.length - 1] == null) br[br.length - 1] = /\?\s*$/.test(s.text) ? 'yes/no question' : /!\s*$/.test(s.text) ? 'exclamation' : 'full stop';
    shapes(track(to16k(x, SR)), 0, vv, br, vo);
    const l = align[s.id]; if (!l) continue;
    const sv = l.phones.filter(p => VOW.has(p.p));
    if (sv.length === vv.length) shapes(track(to16k(rec.x.subarray(Math.round(s.t0 * rec.sr), Math.round(s.t1 * rec.sr)), rec.sr)), s.t0, sv, br, sp);
  }
  console.log('kind              n    10%   30%   50%   70%   90%   end   (semitones from the line median; speaker / voice)');
  for (const k of new Set([...Object.keys(sp), ...Object.keys(vo)])) {
    const a = sp[k] || [], b = vo[k] || [];
    const row = (rs) => [0, 1, 2, 3, 4, 5].map(i => med(rs.map(r => r[i])));
    const ra = row(a), rb = row(b);
    console.log(`${k.padEnd(16)} ${String(a.length).padStart(2)}/${String(b.length).padEnd(2)} ` + ra.map((x, i) => `${x.toFixed(1)}/${rb[i].toFixed(1)}`.padStart(10)).join(''));
  }
}
