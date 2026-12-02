// vowel-envelope.mjs: the voice's vowel spectra against the speaker's, vowel by vowel.
//
//   node tools/voice-fit/vowel-envelope.mjs <speaker.wav> <align.json> <voice.json> <segs.json> [--nets] [k=v ...]
//
// Where the voice's timbre differs from the speaker's. Over the middle half of every vowel
// of 60 ms or more, 2048-sample frames every 10 ms, the power spectra are summed per vowel,
// which blurs the harmonics into the envelope (F0 moves from frame to frame), then put in
// sixth-octave bands from 125 Hz to 11 kHz and levelled to the vowel's own total. The same
// for a render of the same lines in the voice through the worklet (synth.mjs), on ORACLE's
// trace. `--nets` loads the three controllers as the game plays them; `k=v` lays numbers
// over the worklet's line constants, as measure-bands.mjs does.
//
// Prints, per band: the mean difference (voice minus speaker) over the vowels, weighted by
// frames. A smooth tilt in it is the source or the microphone; anything a vowel has of its
// own (the residual after the mean, per vowel) is the tract: formants, bandwidths, valleys.
// Also each vowel's residual RMS and the depth of the valleys either side of its F2 band.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VOW = ['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OW', 'OY', 'AW'];
export const EDGES = Array.from({ length: 6 * 6.5 + 1 }, (_, i) => 125 * 2 ** (i / 6)).filter(f => f < 11500);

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
const N = 2048;
const HANN = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
export function accumulate(x, sr, phones, acc) {
  const h = Math.round(0.01 * sr);
  for (const ph of phones) {
    if (!VOW.includes(ph.p) || ph.end - ph.start < 0.06) continue;
    const a = ph.start + 0.25 * (ph.end - ph.start), b = ph.end - 0.25 * (ph.end - ph.start);
    const v = acc[ph.p] ??= { S: new Float64Array(N / 2 + 1), n: 0 };
    for (let c = Math.round(((a + b) / 2) * sr) - N / 2, s = Math.round(a * sr) - N / 2; s + N <= Math.round(b * sr) + N / 2 || s === c; s += h) {
      if (s < 0 || s + N > x.length) break;
      const re = new Float64Array(N), im = new Float64Array(N);
      for (let i = 0; i < N; i++) re[i] = x[s + i] * HANN[i];
      fft(re, im);
      for (let k = 0; k <= N / 2; k++) v.S[k] += re[k] * re[k] + im[k] * im[k];
      v.n++;
    }
  }
}
export function bands(S, sr) {
  const out = [];
  for (let b = 0; b + 1 < EDGES.length; b++) {
    let s = 0;
    for (let k = Math.ceil(EDGES[b] * N / sr); k < EDGES[b + 1] * N / sr && k <= N / 2; k++) s += S[k];
    out.push(10 * Math.log10(s + 1e-30));
  }
  const tot = 10 * Math.log10(out.reduce((a, v) => a + 10 ** (v / 10), 0));
  return out.map(v => v - tot);
}

export async function renderAcc(voiceFile, segsFile, { nets = false, k = null } = {}) {
  const voice = JSON.parse(readFileSync(voiceFile, 'utf8')).voice;
  const segs = JSON.parse(readFileSync(segsFile, 'utf8'));
  const { render, SR, A } = await setup({ k });
  if (nets) {
    A._setFormantNet(JSON.parse(readFileSync(join(ROOT, 'client/shared/oracle-formant.json'), 'utf8')));
    A._setSourceNet(JSON.parse(readFileSync(join(ROOT, 'client/shared/oracle-source.json'), 'utf8')));
    A._setConsonantNet(JSON.parse(readFileSync(join(ROOT, 'client/shared/oracle-consonant.json'), 'utf8')));
  }
  const acc = {};
  for (const s of segs) {
    const trace = [];
    const x = render(s.text, voice, trace);
    accumulate(x, SR, trace.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: trace[i + 1].at })), acc);
  }
  return { acc, sr: SR };
}
export function speakerAcc(wav, alignFile) {
  const { x, sr } = readWav(wav);
  const acc = {};
  for (const line of Object.values(JSON.parse(readFileSync(alignFile, 'utf8')))) accumulate(x, sr, line.phones, acc);
  return { acc, sr };
}
export function compare(sp, vo) {
  const rows = [];
  for (const p of VOW) {
    if (!sp.acc[p] || !vo.acc[p] || sp.acc[p].n < 3 || vo.acc[p].n < 3) continue;
    const a = bands(sp.acc[p].S, sp.sr), b = bands(vo.acc[p].S, vo.sr);
    rows.push({ p, n: Math.min(sp.acc[p].n, vo.acc[p].n), sp: a, vo: b, d: b.map((v, i) => v - a[i]) });
  }
  const W = rows.reduce((s, r) => s + r.n, 0);
  const mean = rows[0].d.map((_, i) => rows.reduce((s, r) => s + r.d[i] * r.n, 0) / W);
  for (const r of rows) {
    r.res = r.d.map((v, i) => v - mean[i]);
    r.rms = Math.sqrt(r.res.reduce((s, v) => s + v * v, 0) / r.res.length);
  }
  return { rows, mean };
}

if (process.argv[1] && process.argv[1].endsWith('vowel-envelope.mjs')) {
  const [, , WAV, ALIGN, VOICE, SEGS, ...rest] = process.argv;
  const nets = rest.includes('--nets');
  const k = {}; for (const kv of rest.filter(r => r.includes('='))) { const [a, b] = kv.split('='); k[a] = +b; }
  const sp = speakerAcc(WAV, ALIGN);
  const vo = await renderAcc(VOICE, SEGS, { nets, k: Object.keys(k).length ? k : null });
  const { rows, mean } = compare(sp, vo);
  console.log('band Hz        voice-speaker dB   (mean over vowels)');
  for (let i = 0; i < mean.length; i++) console.log(`${EDGES[i].toFixed(0).padStart(6)}-${EDGES[i + 1].toFixed(0).padEnd(6)} ${mean[i].toFixed(1).padStart(6)}`);
  console.log('\nvowel  frames  residual RMS dB   largest residuals (band: dB)');
  for (const r of rows) {
    const big = r.res.map((v, i) => [v, i]).sort((x, y) => Math.abs(y[0]) - Math.abs(x[0])).slice(0, 4).map(([v, i]) => `${Math.round(Math.sqrt(EDGES[i] * EDGES[i + 1]))}:${v > 0 ? '+' : ''}${v.toFixed(1)}`);
    console.log(`${r.p.padEnd(5)} ${String(r.n).padStart(6)} ${r.rms.toFixed(2).padStart(10)}       ${big.join('  ')}`);
  }
  const W = rows.reduce((s, r) => s + r.n, 0);
  console.log(`\nweighted residual RMS ${(rows.reduce((s, r) => s + r.rms * r.n, 0) / W).toFixed(2)} dB; tilt RMS ${Math.sqrt(mean.reduce((s, v) => s + v * v, 0) / mean.length).toFixed(2)} dB`);
}
