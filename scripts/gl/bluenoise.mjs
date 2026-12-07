// Bakes GLASS's blue-noise texture (client/game/js/panels/gl/core/bluenoise.js) into bluenoise-data.js beside it:
// 64x64 void-and-cluster, one byte a pixel, as base64. Deterministic, so a re-run writes the same file.
//   node scripts/gl/bluenoise.mjs           write it
//   node scripts/gl/bluenoise.mjs --check   fail if the file isn't what the generator makes
import { writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { voidAndCluster, BLUE_N } from '../../client/game/js/panels/gl/core/bluenoise.js';

const out = fileURLToPath(new URL('../../client/game/js/panels/gl/core/bluenoise-data.js', import.meta.url));
const t0 = Date.now();
const bytes = voidAndCluster(BLUE_N, { seed: 1 });
const b64 = Buffer.from(bytes).toString('base64');
const text = `// Written by scripts/gl/bluenoise.mjs; don't edit. ${BLUE_N}x${BLUE_N} void-and-cluster blue noise, one byte a pixel.\n`
  + `export const BLUE_NOISE_B64 = '${b64}';\n`;
// every value 0..255 should appear 16 times (4096 pixels / 256)
const hist = new Uint16Array(256);
for (const v of bytes) hist[v]++;
const flat = hist.every((h) => h === (BLUE_N * BLUE_N) / 256);
if (process.argv.includes('--check')) {
  if (readFileSync(out, 'utf8') !== text) { console.error('bluenoise-data.js is stale: run node scripts/gl/bluenoise.mjs'); process.exit(1); }
  console.log('bluenoise-data.js matches the generator');
} else {
  writeFileSync(out, text);
  console.log(`wrote ${out} in ${Date.now() - t0} ms; histogram flat: ${flat}`);
}
if (!flat) process.exit(1);
