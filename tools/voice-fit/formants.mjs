// formants.mjs: F1 to F4 and their bandwidths per vowel, speaker against voice, one method.
//
//   node tools/voice-fit/formants.mjs <speaker.wav> <align.json> <voice.json> <segs.json> [--nets] [k=v ...]
//
// vowel-envelope.mjs says where a vowel's spectrum differs; this says which formant does it.
// At 16 kHz, over the middle half of every vowel of 60 ms or more, 25 ms Hann frames every
// 10 ms, pre-emphasised (0.97), an order-18 autocorrelation LPC. Its envelope is read on a
// 5 Hz grid; each peak is a formant, its bandwidth the width 3 dB down (where the peak has a
// shoulder on one side only, twice the half width on the other). Peaks are assigned F1 to F4
// in order above 200 Hz. The same for a render of the same lines (synth.mjs), on its trace.
// Prints per vowel the medians, the speaker's and the voice's, and the peak levels of F2 to
// F4 against F1 in dB, which is where a cascade's formant levels show.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';
import { to16k } from './glottal.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VOW = ['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'EY', 'AY', 'OW', 'AW'];
const FS = 16000, ORDER = 18;

function lpc(x, p) {
  const n = x.length, r = new Float64Array(p + 1);
  for (let k = 0; k <= p; k++) { let s = 0; for (let i = k; i < n; i++) s += x[i] * x[i - k]; r[k] = s; }
  r[0] *= 1 + 1e-9; if (!(r[0] > 0)) return null;
  let a = new Float64Array(p + 1); a[0] = 1; let e = r[0];
  for (let i = 1; i <= p; i++) {
    let acc = r[i]; for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const k = -acc / e, b = a.slice();
    for (let j = 1; j < i; j++) b[j] = a[j] + k * a[i - j];
    b[i] = k; a = b; e *= 1 - k * k;
  }
  return a;
}
const GRID = Array.from({ length: Math.floor(5000 / 5) }, (_, i) => 50 + i * 5);
const COS = GRID.map(f => Array.from({ length: ORDER + 1 }, (_, k) => Math.cos(2 * Math.PI * f * k / FS)));
const SIN = GRID.map(f => Array.from({ length: ORDER + 1 }, (_, k) => Math.sin(2 * Math.PI * f * k / FS)));
function frameFormants(fr) {
  const n = fr.length, x = new Float64Array(n);
  for (let i = 0; i < n; i++) x[i] = (fr[i] - 0.97 * (i ? fr[i - 1] : 0)) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
  const a = lpc(x, ORDER); if (!a) return null;
  const env = GRID.map((f, g) => { let re = 0, im = 0; for (let k = 0; k <= ORDER; k++) { re += a[k] * COS[g][k]; im -= a[k] * SIN[g][k]; } return -10 * Math.log10(re * re + im * im); });
  const out = [];
  for (let g = 1; g + 1 < GRID.length && out.length < 4; g++) {
    if (GRID[g] < 200 || !(env[g] > env[g - 1] && env[g] >= env[g + 1])) continue;
    let l = g, r = g;
    while (l > 0 && env[l] > env[g] - 3 && env[l - 1] <= env[l]) l--;
    while (r + 1 < GRID.length && env[r] > env[g] - 3 && env[r + 1] <= env[r]) r++;
    const lok = env[l] <= env[g] - 3, rok = env[r] <= env[g] - 3;
    const bw = lok && rok ? GRID[r] - GRID[l] : lok ? 2 * (GRID[g] - GRID[l]) : rok ? 2 * (GRID[r] - GRID[g]) : NaN;
    out.push({ f: GRID[g], bw, lv: env[g] });
  }
  return out.length >= 3 ? out : null;
}
export function measure(x16, phones, acc) {
  const L = Math.round(0.025 * FS), h = Math.round(0.01 * FS);
  for (const ph of phones) {
    if (!VOW.includes(ph.p) || ph.end - ph.start < 0.06) continue;
    const v = acc[ph.p] ??= Array.from({ length: 4 }, () => ({ f: [], bw: [], lv: [] }));
    for (let s = Math.round((ph.start + 0.25 * (ph.end - ph.start)) * FS); s + L <= Math.round((ph.end - 0.25 * (ph.end - ph.start)) * FS); s += h) {
      const fm = frameFormants(x16.subarray(s, s + L)); if (!fm) continue;
      fm.forEach((p, i) => { v[i].f.push(p.f); if (Number.isFinite(p.bw)) v[i].bw.push(p.bw); v[i].lv.push(p.lv - fm[0].lv); });
    }
  }
}
const med = (v) => { if (!v.length) return NaN; const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };

if (process.argv[1] && process.argv[1].endsWith('formants.mjs')) {
  const [, , WAV, ALIGN, VOICE, SEGS, ...rest] = process.argv;
  const k = {}; for (const kv of rest.filter(r => r.includes('=') && !r.startsWith('--'))) { const [a, b] = kv.split('='); k[a] = +b; }
  const sp = {}, vo = {};
  const rec = readWav(WAV), x16 = to16k(rec.x, rec.sr);
  for (const line of Object.values(JSON.parse(readFileSync(ALIGN, 'utf8')))) measure(x16, line.phones, sp);
  const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
  const { render, SR, A } = await setup({ k: Object.keys(k).length ? k : null });
  if (rest.includes('--nets')) for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
  for (const s of JSON.parse(readFileSync(SEGS, 'utf8'))) {
    const trace = [];
    const y = to16k(render(s.text, voice, trace), SR);
    measure(y, trace.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: trace[i + 1].at })), vo);
  }
  console.log('vowel  n(sp/vo)   F1  F2  F3  F4 (Hz, speaker / voice)              B1  B2  B3 (Hz)               L2  L3  L4 (dB re F1)');
  for (const p of VOW) {
    if (!sp[p] || !vo[p] || sp[p][0].f.length < 10 || vo[p][0].f.length < 10) continue;
    const F = (o, i, key) => med(o[p][i][key]);
    const cell = (i, key, w) => `${F(sp, i, key).toFixed(0)}/${F(vo, i, key).toFixed(0)}`.padStart(w);
    console.log(`${p.padEnd(5)} ${(sp[p][0].f.length + '/' + vo[p][0].f.length).padStart(8)} ${[0, 1, 2, 3].map(i => cell(i, 'f', 10)).join('')}  ${[0, 1, 2].map(i => cell(i, 'bw', 9)).join('')}  ${[1, 2, 3].map(i => cell(i, 'lv', 8)).join('')}`);
  }
}
