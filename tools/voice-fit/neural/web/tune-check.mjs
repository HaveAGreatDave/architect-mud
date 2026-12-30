// tune-check.mjs: tune.js against PyTorch, and how long a line takes it.
//
//   node tools/voice-fit/neural/web/tune-check.mjs <tune.bin> <parity.json>      both from tunesmall.py pack
import { readFileSync } from 'node:fs';
import { Tune } from '../../../../client/shared/sibyl/tune.js';

const [, , BIN, PAR] = process.argv, b = readFileSync(BIN), t = await Tune.load(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
let worst = 0;
for (const { x, z, who, pace, y } of JSON.parse(readFileSync(PAR, 'utf8'))) {
  const o = t.net(x, Float32Array.from(z), [[who, 1]], pace); let e = 0; o.forEach((v, i) => { e = Math.max(e, Math.abs(v - y[i])); }); worst = Math.max(worst, e);
  let ms = Infinity; for (let i = 0; i < 40; i++) { const a = performance.now(); t.net(x, Float32Array.from(z), [[who, 1]], pace); ms = Math.min(ms, performance.now() - a); }
  console.log(`${String(x.length).padStart(4)} sounds: off by ${e.toFixed(4)} at worst, ${ms.toFixed(1)} ms`);
}
console.log(worst < 0.1 ? 'tune-check: ok' : 'tune-check: the two differ'); process.exit(worst < 0.1 ? 0 : 1);      // int8 rounding alone is up to 0.05
