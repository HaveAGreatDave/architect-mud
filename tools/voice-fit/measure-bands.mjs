// measure-bands.mjs: how periodic a voice is, band by band, on its vowels.
//
//   node tools/voice-fit/measure-bands.mjs <speaker.wav> <align.json>
//   node tools/voice-fit/measure-bands.mjs --voice <voice.json> <segs.json> [<k>=<v> ...]
//
// The buzz in a formant voice is periodicity where a person has air: above about 3 kHz
// a real vowel is part noise, and its harmonics wander from period to period. This takes
// the harmonics-to-noise ratio in five bands (0-1, 1-2, 2-4, 4-6, 6-8 kHz) over the
// middle half of every vowel of 60 ms or more, in 40 ms frames: the frame masked to the
// band in the spectrum, then each period against the next (the best lag within 3% of the
// period, so F0 moving over the frame isn't read as noise), the mean correlation r over
// the pairs as 10 log10(r / (1 - r)) (after Boersma 1993). Prints the medians as one
// JSON line.
//
// The first form measures a recording against align.py's phone boundaries; the second
// renders each line of a segs file through the real worklet (synth.mjs) in the voice,
// with any `k=v` pairs laid over it (numbers), and measures it on ORACLE's own trace.
// Python's measure-quality.py measures the rest of the voice quality.

import { readFileSync } from 'node:fs';
import { setup } from './synth.mjs';

const VOW = new Set(['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OW', 'OY', 'AW']);
export const BANDS = [[60, 1000], [1000, 2000], [2000, 4000], [4000, 6000], [6000, 8000]];

export function readWav(p) {
  const b = readFileSync(p); let o = 12, sr = 0, ch = 1, bits = 16, data = null;
  while (o < b.length - 8) {
    const id = b.toString('ascii', o, o + 4), sz = b.readUInt32LE(o + 4);
    if (id === 'fmt ') { ch = b.readUInt16LE(o + 10); sr = b.readUInt32LE(o + 12); bits = b.readUInt16LE(o + 22); }
    if (id === 'data') data = b.subarray(o + 8, o + 8 + sz);
    o += 8 + sz + (sz & 1);
  }
  if (bits !== 16) throw new Error('16-bit WAV only');
  const n = data.length / 2 / ch, x = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let c = 0; c < ch; c++) s += data.readInt16LE((i * ch + c) * 2); x[i] = s / ch / 32768; }
  return { x, sr };
}
function fft(re, im, inv = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (inv ? 2 : -2) * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k], ui = im[i + k], vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr; im[i + k] = ui + vi; re[i + k + len / 2] = ur - vr; im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
// Normalised autocorrelation of x at lag, over the overlap.
function rAt(x, n, lag) {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i + lag < n; i++) { const a = x[i], b = x[i + lag]; ab += a * b; aa += a * a; bb += b * b; }
  return ab / (Math.sqrt(aa * bb) + 1e-20);
}
function rSeg(x, j, len, lag) {
  let ab = 0, aa = 0, bb = 0;
  for (let i = j; i < j + len; i++) { const a = x[i], b = x[i + lag]; ab += a * b; aa += a * a; bb += b * b; }
  return ab / (Math.sqrt(aa * bb) + 1e-20);
}
function frameBands(fr, sr) {
  const n = fr.length;
  let m = 0; for (const v of fr) m += v; m /= n;
  const x = Float64Array.from(fr, v => v - m);
  // the period, from the full band, 55 to 300 Hz
  let best = -1, T = 0;
  for (let lag = Math.floor(sr / 300); lag <= Math.ceil(sr / 55); lag++) { const r = rAt(x, n, lag); if (r > best) { best = r; T = lag; } }
  if (best < 0.5) return null;
  const N = 1 << Math.ceil(Math.log2(n)), re0 = new Float64Array(N), im0 = new Float64Array(N);
  re0.set(x); fft(re0, im0);
  return BANDS.map(([lo, hi]) => {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let k = 0; k < N; k++) {
      const f = (k <= N / 2 ? k : N - k) * sr / N;
      if (f >= lo && f < hi) { re[k] = re0[k]; im[k] = im0[k]; }
    }
    fft(re, im, true);
    // each period against the next, one pair at a time, so a glide over the frame isn't
    // read as noise in the top bands; the mean r over the pairs
    let sum = 0, cnt = 0;
    for (let j = 0; j + 2.1 * T < n; j += T) {
      let r = -1;
      for (let lag = Math.floor(T * 0.97); lag <= Math.ceil(T * 1.03); lag++) r = Math.max(r, rSeg(re, j, T, lag));
      sum += r; cnt++;
    }
    const r = Math.min(cnt ? sum / cnt : 0, 0.9999);
    return r > 0 ? 10 * Math.log10(r / (1 - r)) : -20;
  });
}
export function measure(x, sr, phones, rows) {
  const n = Math.round(0.04 * sr), h = Math.round(0.01 * sr);
  for (const ph of phones) {
    if (!VOW.has(ph.p) || ph.end - ph.start < 0.06) continue;
    const a = ph.start + 0.25 * (ph.end - ph.start), b = ph.end - 0.25 * (ph.end - ph.start);
    for (let s = Math.round(a * sr); s + n <= Math.round(b * sr); s += h) {
      const r = frameBands(x.subarray(s, s + n), sr);
      if (r) r.forEach((v, i) => rows[i].push(v));
    }
  }
}
export function summary(rows) {
  const med = (v) => { const s = [...v].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : NaN; };
  return Object.fromEntries([...BANDS.map(([lo], i) => [`hnr_${Math.round(lo / 1000)}k`, +med(rows[i]).toFixed(2)]), ['frames', rows[0].length]]);
}

if (process.argv[1] && process.argv[1].endsWith('measure-bands.mjs')) {
  const rows = BANDS.map(() => []);
  if (process.argv[2] === '--voice') {
    const voice = { ...JSON.parse(readFileSync(process.argv[3], 'utf8')).voice };
    const segs = JSON.parse(readFileSync(process.argv[4], 'utf8'));
    const over = {};
    for (const kv of process.argv.slice(5)) { const [k, v] = kv.split('='); over[k] = +v; }
    const { render, SR } = await setup({ k: over });
    for (const s of segs) {
      const trace = [];
      const x = render(s.text, voice, trace);
      measure(x, SR, trace.slice(0, -1).map((t, k) => ({ p: t.p, start: t.at, end: trace[k + 1].at })), rows);
    }
  } else {
    const { x, sr } = readWav(process.argv[2]);
    for (const line of Object.values(JSON.parse(readFileSync(process.argv[3], 'utf8')))) measure(x, sr, line.phones, rows);
  }
  console.log(JSON.stringify(summary(rows)));
}
