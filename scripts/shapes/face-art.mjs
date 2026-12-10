// The drawn faces (client/game/js/panels/face-art.js), from the drawing to the masks the shader reads.
//
//   node scripts/shapes/face-art.mjs            # check client/game/assets/face-art.png is the drawing's masks
//   node scripts/shapes/face-art.mjs --write    # bake it from tools/modelshop/face-art/drawn-faces.png
//   node scripts/shapes/face-art.mjs --report   # and say how each face was fitted
//
// The drawing is seven faces of FACE_ATLAS.cellW x cellH side by side, drawn over the painter's sheet but not
// quite on it (about 10 px low and 3% long from eyes to mouth). Each is fitted to where the painter puts the
// eyes and the lips, the head's own (the shader draws the iris at a fixed place), by a scale and a shift on each
// axis from its measured eye openings and lips; then split into the four masks (actor-faces.js):
//   - eye: near-white inside the eye band, as 1 - eye in alpha
//   - lip: the lips' own red (red over green, green about blue), with the lip's shading kept in the shade
//   - hair: dark in the brows' band and, on a face with facial hair, below the nose; the strands' colour is the
//     person's, so it keeps only a little shade
//   - shade: everything else, the colour's brightness over the face's skin, so ink lines and shadows stay

import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';
import { FACE_ATLAS } from '../../client/game/js/panels/actor-faces.js';
import { FACE_ART, decodePng } from '../../client/game/js/panels/face-art.js';
import { paintFaceMasks } from '../../client/game/js/panels/face-masks.js';
import { FACE_LAYOUTS } from '../../client/game/js/panels/actor-faces.js';

const WRITE = process.argv.includes('--write'), REPORT = process.argv.includes('--report');
const problems = [];
const SRC = new URL('../../tools/modelshop/face-art/drawn-faces.png', import.meta.url);
const OUT = new URL('../../client/game/' + FACE_ART.src, import.meta.url);
const CW = FACE_ATLAS.cellW, CH = FACE_ATLAS.cellH, N = FACE_ART.cells.length;
// faces with hair below the nose
const BEARDED = new Set(['full', 'moustache', 'goatee', 'trimmed', 'stubble']);

const clamp01 = (x) => Math.max(0, Math.min(1, x));
const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;

// Where the painter puts the eye openings and the lips (pixels in a cell), the fit's target.
function target() {
  const m = paintFaceMasks(FACE_LAYOUTS[3]);
  const c = (pred, x0, x1) => { let n = 0, sx = 0, sy = 0; for (let y = 0; y < CH; y++) for (let x = x0; x < x1; x++) if (pred((y * CW + x) * 4, y)) { n++; sx += x; sy += y; } return [sx / n, sy / n]; };
  return { eL: c((i) => m[i + 3] < 128, 0, CW / 2), eR: c((i) => m[i + 3] < 128, CW / 2, CW), lip: c((i) => m[i + 2] > 140, 0, CW) };
}

export function convert(src) {
  const { w, h, px } = src;
  if (w !== CW * N || h !== CH) throw new Error(`the drawing is ${w}x${h}, not ${CW * N}x${CH}`);
  const T = target(), out = new Uint8Array(CW * N * CH * 4), fits = [];
  const at = (x, y) => (y * w + x) * 4;
  for (let j = 0; j < N; j++) {
    const x0 = j * CW, rgb = (x, y) => [px[at(x0 + x, y)], px[at(x0 + x, y) + 1], px[at(x0 + x, y) + 2]];
    // measure the drawing: the eye openings inside the eye band, the lips below the nose
    const cen = (pred, xa, xb, ya, yb) => { let n = 0, sx = 0, sy = 0; for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) if (pred(...rgb(x, y))) { n++; sx += x; sy += y; } return n ? [sx / n, sy / n] : null; };
    const white = (r, g, b) => r > 225 && g > 225 && b > 220, red = (r, g, b) => r - g > 50 && g - b < 15 && r > 90;
    const eL = cen(white, 20, CW / 2, 120, 210), eR = cen(white, CW / 2, CW - 20, 120, 210), lip = cen(red, 70, CW - 70, 225, CH);
    if (!eL || !eR || !lip) { problems.push(`drawn face ${j} (${FACE_ART.cells[j]}): can't find its eyes or lips`); continue; }
    const ax = (T.eR[0] - T.eL[0]) / (eR[0] - eL[0]), cxd = (eL[0] + eR[0]) / 2, cxt = (T.eL[0] + T.eR[0]) / 2;
    const eyd = (eL[1] + eR[1]) / 2, eyt = (T.eL[1] + T.eR[1]) / 2, ay = (T.lip[1] - eyt) / (lip[1] - eyd);
    fits.push({ face: FACE_ART.cells[j], scale: [+ax.toFixed(3), +ay.toFixed(3)], shift: [+(cxt - cxd).toFixed(1), +(eyt - eyd).toFixed(1)] });
    if (Math.abs(ax - 1) > 0.08 || Math.abs(ay - 1) > 0.08) problems.push(`drawn face ${j} needs a ${ax.toFixed(2)} x ${ay.toFixed(2)} stretch to fit: redraw it over the sheet`);
    // the face's skin: the median brightness of its forehead
    const fl = [];
    for (let y = 40; y < 110; y += 2) for (let x = 60; x < CW - 60; x += 2) fl.push(lum(...rgb(x, y)));
    fl.sort((a, b) => a - b);
    const Ls = fl[fl.length >> 1], beard = BEARDED.has(FACE_ART.cells[j]);
    // the lips' brightness, so their shading carries over at the lip's own level
    const ll = [];
    for (let y = 225; y < CH; y++) for (let x = 70; x < CW - 70; x++) { const c = rgb(x, y); if (red(...c)) ll.push(lum(...c)); }
    ll.sort((a, b) => a - b);
    const Ll = ll[ll.length >> 1] || 90;
    for (let Y = 0; Y < CH; Y++) {
      for (let X = 0; X < CW; X++) {
        // where this texel is in the drawing, then its colour by bilinear
        // past the drawing's foot (the fit lifts it) the rows are mirrored back, so a beard runs on rather than smearing
        let sy = eyd + (Y - eyt) / ay;
        const past = Math.max(0, sy - (CH - 1.001));
        if (past) sy = 2 * (CH - 1.001) - sy;
        const sx = Math.max(0, Math.min(CW - 1.001, cxd + (X - cxt) / ax));
        sy = Math.max(4, Math.min(CH - 1.001, sy));
        const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy, c = [0, 0, 0];
        for (let k = 0; k < 3; k++) {
          const p = (x, y) => px[at(x0 + x, y) + k];
          c[k] = (p(ix, iy) * (1 - fx) + p(ix + 1, iy) * fx) * (1 - fy) + (p(ix, iy + 1) * (1 - fx) + p(ix + 1, iy + 1) * fx) * fy;
        }
        const [r, g, b] = c, L = lum(r, g, b), dx = Math.abs(X - cxt);
        const eye = Y > eyt - 22 && Y < eyt + 22 && dx > 12 && dx < 75 ? clamp01((Math.min(r, g, b) - 190) / 40) : 0;
        const inMouth = Y > T.lip[1] - 30 && Y < T.lip[1] + 30 && dx < 50;
        const lipK = inMouth ? clamp01((r - g - 45) / 25) * clamp01((16 - (g - b)) / 10) * (L > 35 ? 1 : 0) : 0;
        const browBand = Y > eyt - 32 && Y < eyt - 6 && dx > 8 && dx < 75;
        // below the nose, and the sideburns up the sides to the eyes
        const beardZone = beard && (Y > eyt + 40 || (dx > 62 && Y > eyt - 8)) && !(dx < 24 && Y < T.lip[1] - 16) && !(lipK > 0.05);
        const dark = clamp01((0.95 - L / Ls) / 0.5);
        // and faded there, so a goatee doesn't show again under the chin
        const hair = ((browBand || beardZone) && r - g < 40 ? dark : 0) * (1 - 0.8 * clamp01(past / 10));
        let shade = L / Ls;
        if (hair > 0.02) shade = shade + (0.92 - shade) * Math.sqrt(hair);
        if (lipK > 0) shade = shade + (L / Ll - shade) * lipK;
        if (eye > 0) shade = shade + (1 - shade) * eye;
        const o = (Y * CW * N + x0 + X) * 4;
        out[o] = Math.round(255 * clamp01(shade / 1.5));
        out[o + 1] = Math.round(255 * hair);
        out[o + 2] = Math.round(255 * lipK);
        out[o + 3] = Math.round(255 * (1 - eye));
      }
    }
  }
  return { out, fits };
}

function encodePng(px, w, h) {
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b) => { let c = ~0; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 0xff] ^ (c >>> 8); return ~c >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(px.buffer, px.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const { out, fits } = convert(decodePng(new Uint8Array(readFileSync(SRC)), (z) => new Uint8Array(inflateSync(z))));
if (REPORT) for (const f of fits) console.log(`${f.face}: scale ${f.scale.join(' x ')}, shift ${f.shift.join(', ')} px`);
if (WRITE) { const png = encodePng(out, CW * N, CH); writeFileSync(OUT, png); console.log(`wrote ${FACE_ART.src} (${(png.length / 1024).toFixed(0)} KB)`); }
else {
  let have = null;
  try { have = decodePng(new Uint8Array(readFileSync(OUT)), (z) => new Uint8Array(inflateSync(z))); } catch (e) { problems.push(`${FACE_ART.src} won't read (${e.message}); run node scripts/shapes/face-art.mjs --write`); }
  if (have) { let off = 0; for (let i = 0; i < out.length; i++) if (have.px[i] !== out[i]) off++; if (off) problems.push(`${FACE_ART.src} isn't the drawing's masks (${off} bytes differ); run node scripts/shapes/face-art.mjs --write`); }
}
if (problems.length) {
  console.error('face-art: FAIL');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
