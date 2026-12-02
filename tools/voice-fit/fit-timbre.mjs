// fit-timbre.mjs: the source and the top of the tract fitted together, by three measures.
//
//   node tools/voice-fit/fit-timbre.mjs <speaker.wav> <align.json> <voice.json> <segs.json> [--lines=20]
//
// Earlier fits moved one thing against one measure: `oq` against H1-H2 put the source at
// its most pressed, and the shelf (`hpcDb`) against VCTK's men bought the brightness back.
// Inverse filtering (glottal.mjs) then found the speaker's pulse far laxer (Rd 1.45 against
// the voice's 0.45), with a return phase about 2 ms long where the voice's lasts a sample.
// So this scores each candidate, rendered once, on all three of:
//   shape  the mean glottal pulse from IAIF, RMS against the speaker's over 40 points;
//   ltas   the vowels' long-term spectrum in third octaves from 250 Hz to 8 kHz, levelled,
//          RMS against the speaker's in dB (250 Hz up, so the recording's bass cut, which
//          reaches about 100 Hz, doesn't count);
//   hnr    the band periodicity of measure-bands.mjs, RMS against the speaker's below 4 kHz;
// and prints them per candidate over a grid of `oq` (the voice) and `hpcDb` (the shelf over
// 2.8 kHz). The ranking is by the sum of the three, each over its value for the voice as it
// stands. `--hp=<Hz>` puts the speaker's bass cut on the render for the pulse score only.
//
// First run (2026-11-28, 16 lines): `oq` 0.55 with `hpcDb` 16 won, 2.45 against 3.00, on
// the spectrum and periodicity. The pulse score never came near the speaker (0.3 to 0.5 at
// every setting, with or without the bass cut), so the inverse-filtered pulse is too tangled
// with the recording chain to steer a fit: read it, don't fit to it. A return phase towards
// Fant's (a `taFant` blend, since removed) was worse on everything but that score.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav, measure as bandMeasure, summary as bandSummary, BANDS } from './measure-bands.mjs';
import { to16k, analyse, highpass } from './glottal.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [, , WAV, ALIGN, VOICE, SEGS, ...rest] = process.argv;
const HP = +((rest.find(r => r.startsWith('--hp=')) || '--hp=0').slice(5));   // the speaker's chain on the render, for the pulse only
const GRID = rest.includes('--shape-grid');
const nLines = +((rest.find(r => r.startsWith('--lines=')) || '--lines=20').slice(8));
const VOW = new Set(['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OW', 'OY', 'AW']);
const EDGES = Array.from({ length: 16 }, (_, i) => 250 * 2 ** (i / 3));

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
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
// The vowels' long-term spectrum, third octaves, levelled to their own total.
function vowelLtas(x, sr, phones, S) {
  const N = 2048, h = Math.round(0.01 * sr);
  for (const ph of phones) {
    if (!VOW.has(ph.p) || ph.end - ph.start < 0.06) continue;
    for (let s = Math.round((ph.start + 0.25 * (ph.end - ph.start)) * sr) - N / 2; s + N / 2 <= Math.round((ph.end - 0.25 * (ph.end - ph.start)) * sr); s += h) {
      if (s < 0 || s + N > x.length) continue;
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = x[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
      fft(re, im);
      for (let b = 0; b + 1 < EDGES.length; b++) for (let k = Math.ceil(EDGES[b] * N / sr); k < EDGES[b + 1] * N / sr; k++) S[b] += re[k] * re[k] + im[k] * im[k];
    }
  }
}
const db = (S) => { const v = [...S].map(s => 10 * Math.log10(s + 1e-30)), t = 10 * Math.log10(S.reduce((a, b) => a + b, 0)); return v.map(x => x - t); };
const rms = (a, b) => { const d = a.map((v, i) => v - b[i]), m = d.reduce((p, q) => p + q, 0) / d.length; return Math.sqrt(d.reduce((p, q) => p + (q - m) ** 2, 0) / d.length); };
const fresh = () => ({ naq: [], clq: [], h12: [], slope: [], shape: new Float64Array(40), np: 0 });

// the speaker
const rec = readWav(WAV), x16 = to16k(rec.x, rec.sr);
const align = Object.values(JSON.parse(readFileSync(ALIGN, 'utf8')));
const spG = fresh(), spL = new Float64Array(EDGES.length - 1), spB = BANDS.map(() => []);
for (const line of align) { analyse(x16, line.phones, spG); vowelLtas(rec.x, rec.sr, line.phones, spL); bandMeasure(rec.x, rec.sr, line.phones, spB); }
const spShape = [...spG.shape].map(v => v / spG.np), spLt = db(spL), spHnr = Object.values(bandSummary(spB)).slice(0, 3);

// the voice
const base = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
const segs = JSON.parse(readFileSync(SEGS, 'utf8')).filter((_, i) => i % Math.max(1, Math.floor(65 / nLines)) === 0).slice(0, nLines);
const { render, play, SR, A } = await setup();
A._setFormantNet(JSON.parse(readFileSync(join(ROOT, 'client/shared/oracle-formant.json'), 'utf8')));
A._setSourceNet(JSON.parse(readFileSync(join(ROOT, 'client/shared/oracle-source.json'), 'utf8')));
A._setConsonantNet(JSON.parse(readFileSync(join(ROOT, 'client/shared/oracle-consonant.json'), 'utf8')));
function score(oq, k) {
  const g = fresh(), L = new Float64Array(EDGES.length - 1), B = BANDS.map(() => []);
  for (const s of segs) {
    const trace = [];
    render(s.text, { ...base, oq }, trace);
    const last = render.last, x = play({ ...last, k: { ...last.k, ...k } }, last.processorOptions);
    const phones = trace.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: trace[i + 1].at }));
    analyse(to16k(HP > 0 ? highpass(x, SR, HP) : x, SR), phones, g); vowelLtas(x, SR, phones, L); bandMeasure(x, SR, phones, B);
  }
  const shape = [...g.shape].map(v => v / g.np);
  const sh = Math.sqrt(shape.reduce((a, v, i) => a + (v - spShape[i]) ** 2, 0) / 40);
  const hn = Object.values(bandSummary(B)).slice(0, 3);
  return { shape: sh, ltas: rms(db(L), spLt), hnr: Math.sqrt(hn.reduce((a, v, i) => a + (v - spHnr[i]) ** 2, 0) / 3), rd: [...g.naq].sort((a, b) => a - b)[g.naq.length >> 1] / 0.11, lt: db(L) };
}
const now = score(base.oq, {});
console.log(`now: oq ${base.oq}  shape ${now.shape.toFixed(3)}  ltas ${now.ltas.toFixed(2)} dB  hnr ${now.hnr.toFixed(2)} dB  Rd ${now.rd.toFixed(2)}`);
const rows = [];
for (const oq of [0.4, 0.5, 0.55, 0.65, 0.75]) for (const hpcDb of (GRID ? [16] : [12, 16, 20])) {
  const r = score(oq, { hpcDb });
  r.total = r.shape / now.shape + r.ltas / now.ltas + r.hnr / now.hnr;
  rows.push({ oq, hpcDb, ...r });
  console.log(`oq ${oq} hpcDb ${hpcDb}: shape ${r.shape.toFixed(3)} ltas ${r.ltas.toFixed(2)} hnr ${r.hnr.toFixed(2)} Rd ${r.rd.toFixed(2)} total ${r.total.toFixed(2)}`);
}
rows.sort((a, b) => a.total - b.total);
const best = rows[0];
console.log(`\nbest: oq ${best.oq} hpcDb ${best.hpcDb} (total ${best.total.toFixed(2)}, now 3.00)`);
console.log('third octave   now-speaker  best-speaker (dB, levelled)');
const nm = now.lt.map((v, i) => v - spLt[i]), bm = best.lt.map((v, i) => v - spLt[i]);
const mn = nm.reduce((a, b) => a + b, 0) / nm.length, mb = bm.reduce((a, b) => a + b, 0) / bm.length;
for (let i = 0; i < nm.length; i++) console.log(`${EDGES[i].toFixed(0).padStart(5)}-${EDGES[i + 1].toFixed(0).padEnd(6)} ${(nm[i] - mn).toFixed(1).padStart(8)} ${(bm[i] - mb).toFixed(1).padStart(11)}`);
