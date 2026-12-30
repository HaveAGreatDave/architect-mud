// check.mjs: the browser runtime against PyTorch, on the lines pack.py left beside the voice.
//
//   node tools/voice-fit/neural/web/check.mjs <pack dir>
//
// Prints the worst input and mel difference and the sound's signal to error ratio for each size of
// the voice, and how much faster than real time one thread is. Fails if f16 strays from PyTorch.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NeuralVoice } from '../../../../client/shared/sibyl/voice.js';

const dir = process.argv[2], idx = JSON.parse(readFileSync(join(dir, 'parity.json'), 'utf8'));
const buf = (p) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const bin = buf(join(dir, 'parity.bin')), arr = ([at, n]) => new Float32Array(bin, at, n);
const worst = (a, b) => { let m = 0; for (let i = 0; i < b.length; i++) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
let bad = 0;
for (const size of ['f16', 'int8']) {
  const v = await NeuralVoice.load(buf(join(dir, `voice-${size}.bin`))); v.soft = { spread: 0, loose: 0, flutter: 0 };      // PyTorch has the voice as it was trained
  let inW = 0, melW = 0, melSum = 0, melN = 0, sig = 0, err = 0, ms = 0, secs = 0, pieces = 0;
  for (const l of idx) {
    const line = { ...l.line, tracks: arr(l.tracks) }, inp = v.inputs(line, l.speaker);
    if (inp.T !== l.T) { console.error(`frames ${inp.T}, PyTorch ${l.T}`); bad++; }
    inW = Math.max(inW, worst(inp.cond, arr(l.cond)), worst(inp.f0, arr(l.f0)) / 100);
    inp.effort.fill(l.line.effort || 0); inp.loud.fill(0);                             // PyTorch had it flat; inputs() moves it with the pitch
    const mel = v.acoustic(inp, l.speaker), m = arr(l.melOut);
    melW = Math.max(melW, worst(mel, m)); for (let i = 0; i < m.length; i++) melSum += Math.abs(mel[i] - m[i]); melN += m.length;
    const y = v.vocoder(m, arr(l.f0), l.T), x = arr(l.audio);
    if (y.length !== x.length) { console.error(`samples ${y.length}, PyTorch ${x.length}`); bad++; }
    for (let i = 0; i < x.length; i++) { sig += x[i] ** 2; err += (x[i] - y[i]) ** 2; }
    const whole = v.speak(line, l.speaker), joined = new Float32Array(whole.length);
    for (const p of v.stream(line, l.speaker)) p.audio.forEach((x, i) => { joined[p.at + i] += x; });
    pieces = Math.max(pieces, worst(joined, whole));
    const t = performance.now(); v.speak(line, l.speaker); ms += performance.now() - t; secs += y.length / v.sr;
  }
  const snr = 10 * Math.log10(sig / err);
  console.log(`${size.padEnd(5)} inputs ${inW.toExponential(1)}  mel worst ${melW.toFixed(4)} mean ${(melSum / melN).toFixed(4)}  sound ${snr.toFixed(1)} dB over its error  ${(secs * 1000 / ms).toFixed(1)}x real time (${(ms / secs).toFixed(0)} ms a second)  in pieces, worst ${pieces.toExponential(1)}`);
  if (inW > 1e-2 || pieces > 1e-4 || (size === 'f16' && (melW > 0.1 || snr < 30))) bad++;
}
process.exit(bad ? 1 : 0);
