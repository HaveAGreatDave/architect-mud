// measure-crest.mjs: how peaky the voice's waveform is in its vowels, speaker against voice.
//
//   node tools/voice-fit/measure-crest.mjs <speaker.wav> <align.json> <voice.json> <segs.json> [k=v ...]
//
// A buzz is partly phase: a pulse whose harmonics all peak at one instant is a spike, and
// MELP (McCree and Barnwell 1995) spread it with a fixed allpass, which leaves the spectrum
// as it is. So this reads what a spectrum can't: over the middle half of every vowel of 60 ms
// or more, 40 ms frames, the crest factor (peak over RMS, dB), with the signal first
// high-passed at 300 Hz (so the recording's bass cut and the first harmonic, which carry no
// spike, count alike) and band-limited to 5 kHz. Medians. `k=v` lays numbers over the
// worklet's line constants for the render.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';
import { to16k, highpass } from './glottal.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VOW = new Set(['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OW', 'OY', 'AW']);
const med = a => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
export function crest(x16, phones, out) {
  const L = 640, h = 160;
  for (const ph of phones) {
    if (!VOW.has(ph.p) || ph.end - ph.start < 0.06) continue;
    for (let s = Math.round((ph.start + 0.25 * (ph.end - ph.start)) * 16000); s + L <= Math.round((ph.end - 0.25 * (ph.end - ph.start)) * 16000); s += h) {
      let pk = 0, e = 0; for (let i = s; i < s + L; i++) { const v = x16[i]; pk = Math.max(pk, Math.abs(v)); e += v * v; }
      if (e > 0) out.push(20 * Math.log10(pk / Math.sqrt(e / L)));
    }
  }
}
if (process.argv[1] && process.argv[1].endsWith('measure-crest.mjs')) {
  const [, , WAV, ALIGN, VOICE, SEGS, ...rest] = process.argv;
  const k = {}; for (const kv of rest.filter(r => r.includes('='))) { const [a, b] = kv.split('='); k[a] = +b; }
  const rec = readWav(WAV); const x16 = to16k(highpass(rec.x, rec.sr, 300), rec.sr); const sp = [];
  for (const l of Object.values(JSON.parse(readFileSync(ALIGN, 'utf8')))) crest(x16, l.phones, sp);
  const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
  const { render, SR, A } = await setup({ k: Object.keys(k).length ? k : null });
  for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(join(ROOT, `client/shared/oracle-${f}.json`), 'utf8')));
  const vo = [];
  for (const s of JSON.parse(readFileSync(SEGS, 'utf8')).filter((_, i) => i % 2 === 0)) { const tr = []; const x = render(s.text, voice, tr); crest(to16k(highpass(x, SR, 300), SR), tr.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: tr[i + 1].at })), vo); }
  console.log(JSON.stringify({ speaker: +med(sp).toFixed(2), voice: +med(vo).toFixed(2), frames: [sp.length, vo.length] }));
}
