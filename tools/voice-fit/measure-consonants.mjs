// measure-consonants.mjs: each fricative's and stop release's noise, speaker against voice.
//
//   node tools/voice-fit/measure-consonants.mjs <speaker.wav> <align.json> <voice.json> <segs.json> [k=v ...]
//
// Two numbers a listener uses to tell consonants apart and hear them as a person's: where
// the noise sits (the spectral centre of gravity, 500 Hz to 11 kHz, Forrest et al. 1988) and
// how loud it is against the vowel beside it (dB, RMS of the consonant's middle half over
// the RMS of the nearest vowel's middle half). Fricatives are read over their middle half;
// stops over the 20 ms after the closure ends (the release and burst), as Stevens and
// Blumstein's spectra are. Medians per phone, with the count. The speaker's boundaries are
// align.py's; the voice's its own trace.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VOW = new Set(['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OW', 'OY', 'AW']);
const FRIC = new Set(['S', 'Z', 'SH', 'ZH', 'F', 'V', 'TH', 'DH', 'HH']);
const STOP = new Set(['P', 'T', 'K', 'B', 'D', 'G']);
const med = a => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a); for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr; re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
}
function cog(x, sr, a, b) {
  const n = Math.max(1, b - a), N = 1 << Math.ceil(Math.log2(Math.max(256, n)));
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0; i < n && a + i < x.length; i++) re[i] = (x[a + i] || 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / Math.max(1, n - 1)));
  fft(re, im);
  let s = 0, w = 0; for (let k = 0; k <= N / 2; k++) { const f = k * sr / N; if (f < 500 || f > 11000) continue; const p = re[k] * re[k] + im[k] * im[k]; s += p * f; w += p; }
  return w > 0 ? s / w : NaN;
}
const rms = (x, a, b) => { let e = 0; for (let i = a; i < b; i++) e += (x[i] || 0) ** 2; return Math.sqrt(e / Math.max(1, b - a)); };
export function consonants(x, sr, phones, out) {
  const vowelRms = (k) => { for (let d = 1; d < 4; d++) for (const j of [k + d, k - d]) { const v = phones[j]; if (v && VOW.has(v.p)) { const a = Math.round((v.start + 0.25 * (v.end - v.start)) * sr), b = Math.round((v.end - 0.25 * (v.end - v.start)) * sr); return rms(x, a, b); } } return NaN; };
  phones.forEach((ph, k) => {
    let a, b;
    if (FRIC.has(ph.p)) { if (ph.end - ph.start < 0.04) return; a = Math.round((ph.start + 0.25 * (ph.end - ph.start)) * sr); b = Math.round((ph.end - 0.25 * (ph.end - ph.start)) * sr); }
    else if (STOP.has(ph.p)) { const nx = phones[k + 1]; if (!nx || !VOW.has(nx.p)) return; a = Math.round((nx.start - 0.004) * sr); b = a + Math.round(0.02 * sr); }
    else return;
    const vr = vowelRms(k); if (!(vr > 0)) return;
    const o = out[ph.p] ??= { cog: [], lv: [] };
    o.cog.push(cog(x, sr, a, b)); o.lv.push(20 * Math.log10(rms(x, a, b) / vr));
  });
}
if (process.argv[1] && process.argv[1].endsWith('measure-consonants.mjs')) {
  const [, , WAV, ALIGN, VOICE, SEGS, ...rest] = process.argv;
  const k = {}; for (const kv of rest.filter(r => r.includes('='))) { const [p, v] = kv.split('='); k[p] = +v; }
  const rec = readWav(WAV), sp = {};
  for (const l of Object.values(JSON.parse(readFileSync(ALIGN, 'utf8')))) consonants(rec.x, rec.sr, l.phones, sp);
  const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
  const { render, SR, A } = await setup({ k: Object.keys(k).length ? k : null });
  for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
  const vo = {};
  for (const s of JSON.parse(readFileSync(SEGS, 'utf8'))) { const tr = []; const x = render(s.text, voice, tr); consonants(x, SR, tr.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: tr[i + 1].at })), vo); }
  console.log('phone   n sp/vo    centre of gravity Hz      level dB re vowel');
  for (const p of [...FRIC, ...STOP]) {
    const a = sp[p], b = vo[p]; if (!a || !b || a.cog.length < 5 || b.cog.length < 5) continue;
    console.log(`${p.padEnd(4)} ${String(a.cog.length).padStart(4)}/${String(b.cog.length).padEnd(4)} ${med(a.cog).toFixed(0).padStart(7)} / ${med(b.cog).toFixed(0).padEnd(7)} ${(med(b.cog) / med(a.cog)).toFixed(2)}x   ${med(a.lv).toFixed(1).padStart(6)} / ${med(b.lv).toFixed(1).padEnd(6)} ${(med(b.lv) - med(a.lv) >= 0 ? '+' : '') + (med(b.lv) - med(a.lv)).toFixed(1)}`);
  }
}
