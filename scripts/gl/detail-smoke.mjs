// detail-smoke: the material detail's layers tile, keep their base's colour, and every GLASS family has a row
// (docs/proposals/material-detail.md). Paints each family small, in Node, with no DOM, database or port; writes nothing.
//
//   node scripts/gl/detail-smoke.mjs
//
// Fails if:
//   - a layer doesn't wrap: the step across its edge is well over the steps inside it, in either direction
//   - a layer's albedo multiplier has a mean more than 1% off neutral (it would shift a palette's tone)
//   - a decoded normal leans the wrong way against its height, or is flat everywhere (the bump did nothing)
//   - a MAT_BRDF row in windshield.js has no entry in GLASS_DETAIL (null is an entry), or an entry names no family
//   - the same for a room's painted materials: a ROOM_TEXTURES key with no ROOM_DETAIL entry (gl/room-mesh.js)
//   - a cockpit layer (cabin-families.js) breaks the first three, or a cockpit material names no layer or no kind
//   - the GLSL chunk reads its arrays with texture( rather than textureGrad(
import { readFileSync } from 'node:fs';
import { DETAIL_FAMILIES, DETAIL_METRES, GLASS_DETAIL, paintFamily } from '../../client/game/js/panels/gl/core/detail/families.js';
import { CABIN_FAMILIES, CABIN_MATS, CABIN_KINDS, paintCabin } from '../../client/game/js/panels/gl/core/detail/cabin-families.js';
import { TEX_KINDS, TEX_PLAIN } from '../../client/shared/interior-kit.js';
import { DETAIL_GLSL } from '../../client/game/js/panels/gl/core/glsl/detail.js';
import { ROOM_TEXTURES, ROOM_DETAIL } from '../../client/game/js/panels/gl/room-mesh.js';

let fails = 0;
const fail = (m) => { fails++; console.log('  ✗ ' + m); };
const N = 64;

for (const f of DETAIL_FAMILIES) {
  if (!(DETAIL_METRES[f] > 0)) fail(f + ': no DETAIL_METRES');
  const { a } = paintFamily(f, N);
  let mean = 0;
  for (let i = 0; i < N * N; i++) mean += a[i * 4];
  mean /= N * N;
  if (Math.abs(mean - 128) > 1.28) fail(f + ': albedo multiplier mean ' + mean.toFixed(1) + ', not 128');
  // the wrap: the mean step across the seam against the mean step between neighbours inside, on the height
  const h = (x, y) => a[(((y + N) % N) * N + ((x + N) % N)) * 4 + 3];
  for (const [name, step] of [['u', (x, y) => [x + 1, y]], ['v', (x, y) => [x, y + 1]]]) {
    let seam = 0, inner = 0;
    for (let k = 0; k < N; k++) {
      const [sx, sy] = name === 'u' ? [N - 1, k] : [k, N - 1];
      const [s2x, s2y] = step(sx, sy);
      seam += Math.abs(h(sx, sy) - h(s2x, s2y));
      for (let j = 0; j < N - 1; j++) {
        const [ix, iy] = name === 'u' ? [j, k] : [k, j], [i2x, i2y] = step(ix, iy);
        inner += Math.abs(h(ix, iy) - h(i2x, i2y));
      }
    }
    seam /= N; inner /= N * (N - 1);
    if (seam > inner * 2.5 + 2) fail(f + ': does not wrap along ' + name + ' (seam ' + seam.toFixed(1) + ', inner ' + inner.toFixed(1) + ')');
  }
  // the normal against the height: x should fall as height rises along u
  let agree = 0, lean = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dh = h(x + 1, y) - h(x - 1, y), nx = a[(y * N + x) * 4 + 1] - 128;
    if (dh && nx) agree += Math.sign(-dh) === Math.sign(nx) ? 1 : -1;
    lean += Math.abs(nx) + Math.abs(a[(y * N + x) * 4 + 2] - 128);
  }
  if (agree < 0) fail(f + ': its normal leans against its height');
  if (lean / (N * N) < 0.5) fail(f + ': its normal is flat everywhere');
}

// The cockpit's layers. Their alpha is gloss, not height, so the wrap is read off the colour as well and the lean isn't
// checked against it.
for (const f of CABIN_FAMILIES) {
  const M = 128, { a } = paintCabin(f, M);
  let mean = 0, lean = 0;
  for (let i = 0; i < M * M; i++) { mean += a[i * 4]; lean += Math.abs(a[i * 4 + 1] - 128) + Math.abs(a[i * 4 + 2] - 128); }
  mean /= M * M;
  if (Math.abs(mean - 128) > 1.28) fail('cockpit ' + f + ': albedo multiplier mean ' + mean.toFixed(1) + ', not 128');
  if (lean / (M * M) < 0.5) fail('cockpit ' + f + ': its normal is flat everywhere');
  for (const ch of [0, 3]) for (const along of ['u', 'v']) {
    const at = (i, k) => a[(along === 'u' ? k * M + (i % M) : (i % M) * M + k) * 4 + ch];
    let seam = 0, inner = 0;
    for (let k = 0; k < M; k++) for (let i = 0; i < M; i++) { const d = Math.abs(at(i, k) - at(i + 1, k)); if (i === M - 1) seam += d; else inner += d; }
    seam /= M; inner /= M * (M - 1);
    if (seam > inner * 2.5 + 2) fail('cockpit ' + f + ': does not wrap along ' + along + ' (seam ' + seam.toFixed(1) + ', inner ' + inner.toFixed(1) + ')');
  }
}
if (TEX_KINDS.length !== CABIN_KINDS) fail('TEX_KINDS has ' + TEX_KINDS.length + ' kinds and the cockpit shader tables ' + CABIN_KINDS);
for (const [k, M] of Object.entries(CABIN_MATS)) {
  if (!TEX_KINDS.includes(k)) fail('CABIN_MATS "' + k + '" is no TEX_KINDS name');
  if (!CABIN_FAMILIES.includes(M.layer || k)) fail('CABIN_MATS "' + k + '" names no layer: ' + (M.layer || k));
}
for (const [k, v] of Object.entries(TEX_PLAIN)) if (!TEX_KINDS.includes(k) || !TEX_KINDS.includes(v)) fail('TEX_PLAIN "' + k + '": "' + v + '" is no kind');

// every MAT_BRDF row has a detail entry
const ws = readFileSync(new URL('../../client/game/js/panels/windshield.js', import.meta.url), 'utf8');
const block = ws.slice(ws.indexOf('const MAT_BRDF = {'), ws.indexOf('\n};', ws.indexOf('const MAT_BRDF = {')));
const rows = [...block.matchAll(/^\s+'?([a-z][a-z ]*?)'?:\s*\[/gm)].map((m) => m[1]);
if (rows.length < 10) fail('found only ' + rows.length + ' MAT_BRDF rows: the parse is stale');
for (const r of rows) {
  if (!(r in GLASS_DETAIL)) fail('MAT_BRDF row "' + r + '" has no GLASS_DETAIL entry (null for none)');
  else if (GLASS_DETAIL[r] && !DETAIL_FAMILIES.includes(GLASS_DETAIL[r])) fail('GLASS_DETAIL "' + r + '" names no family: ' + GLASS_DETAIL[r]);
}
// and every room material has one too
const keys = Object.keys(ROOM_TEXTURES);
for (const k of keys) {
  if (!(k in ROOM_DETAIL)) fail('ROOM_TEXTURES key "' + k + '" has no ROOM_DETAIL entry (null for none)');
  else if (ROOM_DETAIL[k] && !DETAIL_FAMILIES.includes(ROOM_DETAIL[k])) fail('ROOM_DETAIL "' + k + '" names no family: ' + ROOM_DETAIL[k]);
}
for (const k of Object.keys(ROOM_DETAIL)) if (!(k in ROOM_TEXTURES)) fail('ROOM_DETAIL "' + k + '" is no ROOM_TEXTURES key');
if (/texture\(uDet/.test(DETAIL_GLSL)) fail('the detail chunk reads its arrays with texture(, not textureGrad(');

if (fails) { console.log('detail-smoke: ' + fails + ' failed'); process.exit(1); }
console.log('✓ detail-smoke: ' + DETAIL_FAMILIES.length + ' city and ' + CABIN_FAMILIES.length + ' cockpit layers tile and keep their mean; ' + rows.length + ' GLASS families and ' + keys.length + ' room materials mapped.');
