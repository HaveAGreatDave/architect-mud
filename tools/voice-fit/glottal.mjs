// glottal.mjs: the speaker's glottal pulse against the voice's, by inverse filtering.
//
//   node tools/voice-fit/glottal.mjs <speaker.wav> <align.json> <voice.json> <segs.json> [--nets] [--hp=<Hz>] [k=v ...]
//
// The timbre the formants don't explain is the source: how each pulse opens, closes and
// returns. This estimates it from the sound the way phoneticians do, with IAIF (Alku 1992):
// at 16 kHz, over 40 ms frames in the middle half of every vowel of 80 ms or more, a
// first-order LPC takes the tilt off, an order-18 LPC the tract, an order-4 LPC the source's
// own tilt from the flow so left, and a second order-18 LPC the tract again from what's
// left of that. The second tract's inverse filter on the frame is the flow derivative (the
// lips' radiation is a derivative). The same for a render of the same lines.
//
// Per glottal period, from closure (the derivative's negative peak) to the next:
//   NAQ   the flow's peak-to-peak over the closing peak times the period (Alku, Bäckström
//         and Vilkman 2002); Rd is NAQ / 0.11 (Fant 1995), the number ORACLE's source runs on.
//   ClQ   the closed share of the period: the flow within 10% of its minimum.
//   the mean pulse, each period resampled to 40 points from one closure to the next and
//   scaled to its closing peak, so the shapes can be read side by side.
// And of the frames: H1-H2 of the flow, dB (the source's own breathiness, before the
// tract), and the flow derivative's spectral slope from 1 to 4 kHz, dB per octave.
//
// `--hp=<Hz>` puts a second-order Butterworth high-pass on the render first, for a recording
// whose chain cuts the bass: Part 3's silences fall 8 dB at 60-80 Hz and 21 dB at 20-40,
// which takes the first harmonic of an 84 Hz voice down and reads as a pressed source.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VOW = new Set(['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'EY', 'AY', 'OW', 'OY', 'AW']);
const FS = 16000;

// Down to 16 kHz: a windowed-sinc lowpass at 7 kHz, then the sample at each 16 kHz time.
export function to16k(x, sr) {
  const fc = 7000 / sr, M = 64, h = new Float64Array(2 * M + 1);
  for (let i = -M; i <= M; i++) h[i + M] = (i === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * i) / (Math.PI * i)) * (0.42 + 0.5 * Math.cos(Math.PI * i / M) + 0.08 * Math.cos(2 * Math.PI * i / M));
  const n = Math.floor(x.length * FS / sr), y = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const t = j * sr / FS, c = Math.floor(t), u = t - c;
    let a = 0, b = 0;
    for (let i = -M; i <= M; i++) { const v = x[c + i] || 0; a += v * h[i + M]; b += (x[c + 1 + i] || 0) * h[i + M]; }
    y[j] = a * (1 - u) + b * u;
  }
  return y;
}
function lpc(x, p) {
  const n = x.length, r = new Float64Array(p + 1);
  for (let k = 0; k <= p; k++) { let s = 0; for (let i = k; i < n; i++) s += x[i] * x[i - k]; r[k] = s; }
  r[0] *= 1 + 1e-9; if (r[0] <= 0) return Float64Array.from({ length: p + 1 }, (_, i) => (i ? 0 : 1));
  let a = new Float64Array(p + 1); a[0] = 1; let e = r[0];
  for (let i = 1; i <= p; i++) {
    let acc = r[i]; for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const k = -acc / e, b = a.slice();
    for (let j = 1; j < i; j++) b[j] = a[j] + k * a[i - j];
    b[i] = k; a = b; e *= 1 - k * k;
  }
  return a;
}
const hann = (x) => Float64Array.from(x, (v, i) => v * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (x.length - 1))));
const fir = (a, x) => Float64Array.from(x, (_, n) => { let s = 0; for (let k = 0; k < a.length; k++) s += a[k] * (x[n - k] || 0); return s; });
const integ = (x) => { const y = new Float64Array(x.length); let s = 0; for (let i = 0; i < x.length; i++) { s = 0.99 * s + x[i]; y[i] = s; } return y; };

// IAIF on one frame (with a margin each side so the filters settle): the flow derivative.
function iaif(fr) {
  const w = hann(fr);
  const g1 = lpc(w, 1);
  const vt1 = lpc(hann(fir(g1, fr)), 18);
  const gl1 = integ(fir(vt1, fr));
  const g2 = lpc(hann(gl1), 4);
  const vt2 = lpc(hann(integ(fir(g2, fr))), 18);
  return fir(vt2, fr);
}
function f0Of(x) {
  let best = -1, T = 0;
  for (let lag = Math.floor(FS / 300); lag <= Math.ceil(FS / 55); lag++) {
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i + lag < x.length; i++) { ab += x[i] * x[i + lag]; aa += x[i] * x[i]; bb += x[i + lag] * x[i + lag]; }
    const r = ab / (Math.sqrt(aa * bb) + 1e-20);
    if (r > best) { best = r; T = lag; }
  }
  return { T, r: best };
}
function dft(x, f) { let re = 0, im = 0; for (let i = 0; i < x.length; i++) { re += x[i] * Math.cos(2 * Math.PI * f * i / FS); im -= x[i] * Math.sin(2 * Math.PI * f * i / FS); } return Math.hypot(re, im); }

export function highpass(x, sr, fc) {
  const w = Math.tan(Math.PI * fc / sr), q = Math.SQRT1_2, n = 1 / (1 + w / q + w * w);
  const b0 = n, b1 = -2 * n, b2 = n, a1 = 2 * (w * w - 1) * n, a2 = (1 - w / q + w * w) * n;
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
  return y;
}
export function analyse(x16, phones, out) {
  const L = Math.round(0.04 * FS), pad = Math.round(0.01 * FS), hop = Math.round(0.02 * FS);
  for (const ph of phones) {
    if (!VOW.has(ph.p) || ph.end - ph.start < 0.08) continue;
    const a = Math.round((ph.start + 0.25 * (ph.end - ph.start)) * FS), b = Math.round((ph.end - 0.25 * (ph.end - ph.start)) * FS);
    for (let s = a; s + L <= b; s += hop) {
      if (s - pad < 0 || s + L + pad > x16.length) continue;
      const fr = x16.subarray(s - pad, s + L + pad);
      const { T, r } = f0Of(x16.subarray(s, s + L));
      if (r < 0.6) continue;
      const d = iaif(fr).subarray(pad, pad + L);
      // flow: integrate and take the drift off
      const g = new Float64Array(L); let acc = 0; for (let i = 0; i < L; i++) { acc += d[i]; g[i] = acc; }
      const sl = (g[L - 1] - g[0]) / (L - 1); for (let i = 0; i < L; i++) g[i] -= g[0] + sl * i;
      // H1-H2 of the flow, and the derivative's slope from 1 to 4 kHz
      const f0 = FS / T, w = hann(g);
      out.h12.push(20 * Math.log10(dft(w, f0) / (dft(w, 2 * f0) + 1e-20)));
      const wd = hann(d), lo = [], hi = [];
      for (let k = 1; k * f0 < 4000; k++) { const f = k * f0, m = 20 * Math.log10(dft(wd, f) + 1e-20); if (f >= 1000 && f < 2000) lo.push(m); else if (f >= 2000) hi.push(m); }
      if (lo.length && hi.length) out.slope.push((hi.reduce((p, q) => p + q, 0) / hi.length - lo.reduce((p, q) => p + q, 0) / lo.length) / Math.log2(2828 / 1414));
      // closures: the derivative's most negative point in each period
      const cl = [];
      for (let i = 0; i + T <= L; ) {
        let m = i; for (let j = i; j < Math.min(L, i + T); j++) if (d[j] < d[m]) m = j;
        if (!cl.length || m - cl[cl.length - 1] > 0.7 * T) cl.push(m);
        i = m + Math.round(0.6 * T);
      }
      for (let c = 0; c + 1 < cl.length; c++) {
        const p0 = cl[c], p1 = cl[c + 1], n = p1 - p0;
        if (n < 0.8 * T || n > 1.25 * T) continue;
        let mn = Infinity, mx = -Infinity; for (let i = p0; i < p1; i++) { mn = Math.min(mn, g[i]); mx = Math.max(mx, g[i]); }
        const dpk = -d[p0];
        if (!(dpk > 0) || !(mx > mn)) continue;
        out.naq.push((mx - mn) / (dpk * n));
        let closed = 0; for (let i = p0; i < p1; i++) if (g[i] - mn < 0.1 * (mx - mn)) closed++;
        out.clq.push(closed / n);
        for (let q = 0; q < 40; q++) { const t = p0 + q * n / 40, i = Math.floor(t), u = t - i; out.shape[q] += (d[i] * (1 - u) + (d[i + 1] ?? d[i]) * u) / dpk; }
        out.np++;
      }
    }
  }
}
const fresh = () => ({ naq: [], clq: [], h12: [], slope: [], shape: new Float64Array(40), np: 0 });
const med = (v) => { const s = [...v].sort((a, b) => a - b); return s[s.length >> 1]; };
const q = (v, p) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))]; };
export function summary(o) {
  return { periods: o.np, NAQ: +med(o.naq).toFixed(3), Rd: +(med(o.naq) / 0.11).toFixed(2), 'Rd IQR': `${(q(o.naq, 0.25) / 0.11).toFixed(2)}-${(q(o.naq, 0.75) / 0.11).toFixed(2)}`, ClQ: +med(o.clq).toFixed(2), 'flow H1-H2': +med(o.h12).toFixed(1), 'slope 1-4k dB/oct': +med(o.slope).toFixed(1) };
}

if (process.argv[1] && process.argv[1].endsWith('glottal.mjs')) {
  const [, , WAV, ALIGN, VOICE, SEGS, ...rest] = process.argv;
  const k = {}; for (const kv of rest.filter(r => r.includes('=') && !r.startsWith('--'))) { const [a, b] = kv.split('='); k[a] = +b; }
  const sp = fresh(), vo = fresh();
  const rec = readWav(WAV), x16 = to16k(rec.x, rec.sr);
  for (const line of Object.values(JSON.parse(readFileSync(ALIGN, 'utf8')))) analyse(x16, line.phones, sp);
  const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
  const { render, SR, A } = await setup({ k: Object.keys(k).length ? k : null });
  if (rest.includes('--nets')) {
    A._setFormantNet(JSON.parse(readFileSync(join(ROOT, 'client/shared/oracle-formant.json'), 'utf8')));
    A._setSourceNet(JSON.parse(readFileSync(join(ROOT, 'client/shared/oracle-source.json'), 'utf8')));
    A._setConsonantNet(JSON.parse(readFileSync(join(ROOT, 'client/shared/oracle-consonant.json'), 'utf8')));
  }
  for (const s of JSON.parse(readFileSync(SEGS, 'utf8'))) {
    const trace = [];
    const hp = +(rest.find(r => r.startsWith('--hp=')) || '').slice(5);
    const raw = render(s.text, voice, trace);
    const y = to16k(hp > 0 ? highpass(raw, SR, hp) : raw, SR);
    analyse(y, trace.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: trace[i + 1].at })), vo);
  }
  console.table({ speaker: summary(sp), voice: summary(vo) });
  console.log('mean pulse (flow derivative over one period, closure to closure, scaled to the closing peak):');
  console.log(' phase  speaker  voice');
  for (let i = 0; i < 40; i += 2) console.log(`${(i / 40).toFixed(2).padStart(6)} ${(sp.shape[i] / sp.np).toFixed(2).padStart(8)} ${(vo.shape[i] / vo.np).toFixed(2).padStart(6)}`);
}
