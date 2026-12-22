// Portrait faces (client/game/js/panels/face-portrait.js), from a traced picture to the texture the head wears.
//
//   node scripts/shapes/portrait.mjs                  # check every portrait's PNG is its picture's bake
//   node scripts/shapes/portrait.mjs --write          # bake them
//   node scripts/shapes/portrait.mjs --report         # and say where each picture's landmarks were found
//   node scripts/shapes/portrait.mjs --preview <dir>  # also write <name>-check.png: the bake over a grey head, the
//                                                     #   landmarks marked, to check the fit by eye
//
// A source is tools/modelshop/face-art/portraits/<name>.svg, an image tracer's output with its layers named for the
// parts of the body (Head, Neck, Beard, Mouth, Eyes, Eyebrows; Torso is read only to cut the collar away), and an
// optional <name>.json beside it that overrides anything measured: { "chin": <svg y>, "delight": 0..1, "delightMM": 16, "marks": {...} }.
//
// The fit. The picture is turned so the pupils are level and scaled so they're FACE.irisX either side of the middle;
// then each landmark's height is moved onto the head's own, piecewise between them: the crown, the brows, the eyes,
// the nostrils, the mouth's line and the chin. A photograph looks up or down a little, and this undoes most of it (a
// face seen from below has a short nose and a long upper lip). Paths are moved point by point and drawn after, so
// the lines stay as sharp as the source.
//
// The delight. The picture has its own light in it, and the figure is lit again by the room. Its skin's broad
// brightness (blurred over about 16 mm, `delightMM`, the skin layers alone so the beard and brows don't count) is divided out by
// `delight` (0.55 by default), leaving the features, the lines and a little of the modelling. A photograph lit from
// one side has a whole cheek in shadow, broader than that blur, so each side is also evened toward its mirror (`even`).
//
// The mask. Alpha is the head's own layers, drawn in a little from their outer edge so the tracer's outline round
// the head doesn't come with it, less the collar, less each eye's opening (the whites and the lash line, grown a
// little), where the head's real eye shows. Under alpha 0 the colour is bled out from the skin, so filtering at
// the edge never pulls in black.

import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';
import { parseSvg, rasterise } from './svg-raster.mjs';
import { PORTRAIT, PORTRAIT_MARKS } from '../../client/game/js/panels/face-portrait.js';
import { decodePng } from '../../client/game/js/panels/face-art.js';

const ROOT = new URL('../../', import.meta.url);
const argv = process.argv.slice(2);
const WRITE = argv.includes('--write'), REPORT = argv.includes('--report');
const PREVIEW = argv.includes('--preview') ? argv[argv.indexOf('--preview') + 1] : null;
const problems = [];
const W = PORTRAIT.w, H = PORTRAIT.h;
const MX = (PORTRAIT.x1 - PORTRAIT.x0) / W, MY = (PORTRAIT.y1 - PORTRAIT.y0) / H;   // metres a texel
const lum = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const s2l = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const l2s = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function bboxOf(paths) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of paths) for (const s of p.subs) for (const [x, y] of s.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
}
const filled = (g) => g.paths.filter((p) => p.fill && p.fillOp > 0);

// ── landmarks, in the picture's own units ──────────────────────────────────────────────────────────────────────────
function landmarks(G, spec) {
  const need = (k) => { if (!G[k]) throw new Error(`no ${k} layer`); return G[k]; };
  const eyes = filled(need('eyes')), eb = bboxOf(eyes);
  // each side's pupil is its darkest small fill
  const pupil = (side) => {
    const c = eyes.filter((p) => { const b = bboxOf([p]); return (side < 0 ? b.cx < eb.cx : b.cx > eb.cx) && b.w < eb.w * 0.2; });
    c.sort((a, b) => lum(a.fill) - lum(b.fill));
    if (!c.length) throw new Error('no pupil found on one side');
    const b = bboxOf([c[0]]);
    return [b.cx, b.cy];
  };
  const pL = pupil(-1), pR = pupil(1);
  const brows = filled(need('eyebrows')).sort((a, b) => bboxOf([b]).w - bboxOf([a]).w).slice(0, 2);
  const browY = brows.length ? brows.reduce((s, p) => s + bboxOf([p]).cy, 0) / brows.length : null;
  // the mouth's line: the darkest fill in the mouth layer
  const mouthP = filled(need('mouth')).sort((a, b) => lum(a.fill) - lum(b.fill))[0];
  const mouth = bboxOf([mouthP]);
  // the nostrils: the head layer's darkest fills between the eyes and the mouth, within the eyes' span
  const eyeY = (pL[1] + pR[1]) / 2, head = need('head');
  const nos = filled(head).filter((p) => { const b = bboxOf([p]); return lum(p.fill) < 0.2 && b.cy > eyeY + 5 && b.cy < mouth.cy - 3 && b.cx > pL[0] && b.cx < pR[0] && b.w < (pR[0] - pL[0]) * 0.4; });
  const noseY = nos.length ? nos.reduce((s, p) => s + bboxOf([p]).cy, 0) / nos.length : null;
  const crown = bboxOf(head.paths).y0;
  const m = {
    pL, pR, crown, brow: browY, eye: eyeY, nose: noseY, mouth: mouth.cy, mouthW: mouth.w,
    chin: null, nostrils: nos.length,
  };
  m.chin = spec.chin ?? (m.nose != null ? m.mouth + 1.75 * (m.mouth - m.nose) : m.mouth + 0.6 * (m.mouth - m.eye));
  Object.assign(m, spec.marks || {});
  return m;
}

// ── the fit: picture units -> texels ────────────────────────────────────────────────────────────────────────────────
function fitOf(m) {
  const dx = m.pR[0] - m.pL[0], dy = m.pR[1] - m.pL[1], d = Math.hypot(dx, dy);
  const cx = (m.pL[0] + m.pR[0]) / 2, cy = (m.pL[1] + m.pR[1]) / 2, ca = dx / d, sa = dy / d;
  const s = (2 * PORTRAIT_MARKS.irisX) / d;   // metres a picture unit across
  // levelled, about the eyes' middle: x right, y down, in picture units
  const level = (x, y) => { const u = x - cx, v = y - cy; return [u * ca + v * sa, -u * sa + v * ca]; };
  const lv = (y) => level(cx, y)[1];   // a landmark's height, measured down the middle
  // (bind Y, levelled picture y) pairs, top to bottom
  const pairs = [['crown', m.crown], ['brow', m.brow], ['eye', m.eye], ['nose', m.nose], ['mouth', m.mouth], ['chin', m.chin]]
    .filter(([, y]) => y != null).map(([k, y]) => [PORTRAIT_MARKS[k], k === 'eye' ? 0 : lv(y)]);
  for (let i = 1; i < pairs.length; i++) if (!(pairs[i][1] > pairs[i - 1][1])) throw new Error(`the landmarks are out of order at ${i}`);
  // levelled picture y -> bind Y, piecewise, carried on past the ends at the end pieces' slopes
  const toY = (v) => {
    let i = 1;
    while (i < pairs.length - 1 && v > pairs[i][1]) i++;
    const [Ya, va] = pairs[i - 1], [Yb, vb] = pairs[i];
    return Ya + ((v - va) / (vb - va)) * (Yb - Ya);
  };
  const stretch = pairs.slice(1).map(([Y, v], i) => ((pairs[i][0] - Y) / s / (v - pairs[i][1])));
  // to texels: x from the left of the box, y from its top
  const tex = (x, y) => { const [u, v] = level(x, y); return [(u * s - PORTRAIT.x0) / MX, (PORTRAIT.y1 - toY(v)) / MY]; };
  return { tex, s, angle: Math.atan2(dy, dx), stretch, pairs };
}

const moved = (paths, tex, kx) => paths.map((p) => ({ ...p, width: p.width * kx, subs: p.subs.map((sb) => ({ ...sb, pts: sb.pts.map(([x, y]) => tex(x, y)) })) }));

// separable box blur of a single-channel image, run `passes` times (three is close to a Gaussian)
function boxBlur(src, w, h, r, passes = 1) {
  let a = Float32Array.from(src), b = new Float32Array(w * h);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let x = -r; x <= r; x++) s += a[o + Math.max(0, Math.min(w - 1, x))]; for (let x = 0; x < w; x++) { b[o + x] = s / (2 * r + 1); s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y <= r; y++) s += b[Math.max(0, Math.min(h - 1, y)) * w + x]; for (let y = 0; y < h; y++) { a[y * w + x] = s / (2 * r + 1); s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; } }
  }
  return a;
}

export function bake(text, spec = {}) {
  const svg = parseSvg(text), G = {};
  for (const g of svg.groups) {
    const k = g.id.toLowerCase();
    if (G[k]) G[k] = { id: k, paths: [...G[k].paths, ...g.paths] }; else G[k] = g;
  }
  const m = landmarks(G, spec), F = fitOf(m), kx = F.s / MX;   // texels a picture unit
  const draw = (keys, opt = {}) => rasterise(keys.flatMap((k) => (G[k] ? moved(opt.fillOnly ? filled(G[k]) : opt.pick ? G[k].paths.filter(opt.pick) : G[k].paths, F.tex, kx) : [])), { x0: 0, y0: 0, x1: W, y1: H, w: W, h: H, ss: opt.ss || 3 });
  const HEADS = ['neck', 'head', 'beard', 'mouth', 'eyes', 'eyebrows'];
  const col = draw(HEADS);
  // the masks: the head's own fills (no strokes, so the outline round it isn't in), the collar, the eye openings
  const solid = draw(['neck', 'head', 'beard', 'mouth', 'eyes', 'eyebrows'], { fillOnly: true, ss: 2 });
  const collar = draw(['torso'], { fillOnly: true, ss: 2 });
  const eyesB = bboxOf(filled(G.eyes));
  // an opening is the eye's whites and its lash line: its brightest fills and its darkest wide one
  const eyeFills = filled(G.eyes), wideD = eyeFills.filter((p) => bboxOf([p]).w > eyesB.w * 0.3).sort((a, b) => lum(a.fill) - lum(b.fill));
  const lashL = new Set(), whites = new Set();
  for (const side of [-1, 1]) {
    const mine = (p) => (side < 0 ? bboxOf([p]).cx < eyesB.cx : bboxOf([p]).cx > eyesB.cx);
    const w0 = wideD.filter(mine);
    if (w0[0]) lashL.add(w0[0]);
    const wh = eyeFills.filter((p) => mine(p) && bboxOf([p]).w > eyesB.w * 0.3).sort((a, b) => lum(b.fill) - lum(a.fill));
    if (wh[0]) whites.add(wh[0]);
  }
  const hole = rasterise(moved([...lashL, ...whites], F.tex, kx), { x0: 0, y0: 0, x1: W, y1: H, w: W, h: H, ss: 2 });
  const N = W * H, A = new Float32Array(N), Hc = new Float32Array(N), Cc = new Float32Array(N);
  for (let i = 0; i < N; i++) { A[i] = solid[i * 4 + 3]; Hc[i] = hole[i * 4 + 3]; Cc[i] = collar[i * 4 + 3]; }
  // in from the edge by about 1.3 mm, and the collar's edge feathered
  const ein = Math.max(1, Math.round(0.0013 / MX));
  const Ab = boxBlur(A, W, H, ein, 2), Cb = boxBlur(Cc, W, H, Math.round(0.6 * ein), 2);
  // each opening grown by about 0.5 mm and feathered over as much again
  const Hb = boxBlur(Hc, W, H, Math.max(1, Math.round(0.0005 / MX)), 2);
  const alpha = new Float32Array(N);
  for (let i = 0; i < N; i++) alpha[i] = smooth(0.62, 0.97, Ab[i]) * (1 - smooth(0.05, 0.6, Cb[i])) * (1 - smooth(0.02, 0.3, Hb[i]));

  // the delight, in linear light: the skin layers' brightness blurred, on an eighth-size grid
  const D = spec.delight ?? 0.55, q = 8, w8 = Math.ceil(W / q), h8 = Math.ceil(H / q);
  const skin = rasterise(['neck', 'head'].flatMap((k) => moved(filled(G[k] || { paths: [] }), F.tex, kx)), { x0: 0, y0: 0, x1: W, y1: H, w: w8, h: h8, ss: 3 });
  const Ls = new Float32Array(w8 * h8), Ws = new Float32Array(w8 * h8);
  for (let i = 0; i < w8 * h8; i++) { const a = skin[i * 4 + 3]; Ws[i] = a; Ls[i] = a * lum([s2l(skin[i * 4]), s2l(skin[i * 4 + 1]), s2l(skin[i * 4 + 2])]); }
  const rr = Math.max(1, Math.round((spec.delightMM ?? 16) / 1000 / MX / q / 1.7));
  const Lb = boxBlur(Ls, w8, h8, rr, 3), Wb = boxBlur(Ws, w8, h8, rr, 3);
  const field = new Float32Array(w8 * h8), seen = [];
  for (let i = 0; i < w8 * h8; i++) { field[i] = Wb[i] > 0.05 ? Lb[i] / Wb[i] : 0; if (Ws[i] > 0.9) seen.push(field[i]); }
  seen.sort((a, b) => a - b);
  const med = seen[seen.length >> 1] || 0.3;
  // and the light from one side: a face is nearly the same either side, so a side broadly darker than its mirror is
  // in shadow. Over a wider blur (`evenMM`, 30 mm), each side is moved toward its mirror by `even` (0.4).
  const re = Math.max(1, Math.round((spec.evenMM ?? 30) / 1000 / MX / q / 1.7)), E = spec.even ?? 0.4;
  const Le = boxBlur(Ls, w8, h8, re, 3), We = boxBlur(Ws, w8, h8, re, 3);
  const wide = Float32Array.from(Le, (v, i) => (We[i] > 0.05 ? v / We[i] : 0));
  const sample = (fd, x, y) => {
    const fx = Math.max(0, Math.min(w8 - 1.001, x / q - 0.5)), fy = Math.max(0, Math.min(h8 - 1.001, y / q - 0.5)), ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy;
    const g = (xx, yy) => fd[yy * w8 + xx];
    const v = (g(ix, iy) * (1 - ax) + g(ix + 1, iy) * ax) * (1 - ay) + (g(ix, iy + 1) * (1 - ax) + g(ix + 1, iy + 1) * ax) * ay;
    return v > 0.001 ? v : med;
  };
  const fieldAt = (x, y) => sample(field, x, y);
  // (the box is centred on the head's middle, so a texel's mirror is at W - x)
  const evenAt = (x, y) => (sample(wide, W - x, y) / sample(wide, x, y)) ** (E / 2);
  // the picture's colour, delit, in linear light
  const lin = new Float32Array(N * 3), skinSamples = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, a = col[i * 4 + 3];
    if (a <= 0.001) continue;
    const k = Math.min(2.2, Math.max(0.45, (med / fieldAt(x + 0.5, y + 0.5)) ** D * evenAt(x + 0.5, y + 0.5)));
    for (let c = 0; c < 3; c++) lin[i * 3 + c] = s2l(col[i * 4 + c]) * k;
    if (alpha[i] > 0.98 && Ws[Math.min(h8 - 1, (y / q) | 0) * w8 + Math.min(w8 - 1, (x / q) | 0)] > 0.95) skinSamples.push(i);
  }
  // the skin's own colour, for the look's `skin` (the median of the skin layers' texels by brightness)
  skinSamples.sort((a, b) => lum(lin.subarray(a * 3, a * 3 + 3)) - lum(lin.subarray(b * 3, b * 3 + 3)));
  const sm = skinSamples[skinSamples.length >> 1], skinLin = sm != null ? [...lin.subarray(sm * 3, sm * 3 + 3)] : [0.4, 0.25, 0.2];
  // bleed the colour out under alpha 0: weighted blurs at growing radii, nearest first
  const out = new Uint8Array(N * 4), filledRGB = new Float32Array(N * 3), have = new Float32Array(N);
  for (let i = 0; i < N; i++) if (alpha[i] > 0.02) { have[i] = alpha[i]; for (let c = 0; c < 3; c++) filledRGB[i * 3 + c] = lin[i * 3 + c] * alpha[i]; }
  const chan = (c) => Float32Array.from({ length: N }, (_, i) => filledRGB[i * 3 + c]);
  const ch = [chan(0), chan(1), chan(2)];
  const done = Float32Array.from(have, (v) => (v > 0.5 ? 1 : 0));
  for (const r of [3, 10, 30, 90]) {
    const wb = boxBlur(have, W, H, r, 2), cb = ch.map((c) => boxBlur(c, W, H, r, 2));
    for (let i = 0; i < N; i++) if (!done[i] && wb[i] > 0.02) { for (let c = 0; c < 3; c++) lin[i * 3 + c] = cb[c][i] / wb[i]; done[i] = 1; }
  }
  for (let i = 0; i < N; i++) {
    if (!done[i]) for (let c = 0; c < 3; c++) lin[i * 3 + c] = skinLin[c];
    for (let c = 0; c < 3; c++) out[i * 4 + c] = Math.round(255 * clamp01(l2s(lin[i * 3 + c])));
    out[i * 4 + 3] = Math.round(255 * clamp01(alpha[i]));
  }
  const toTex = (X, Yb) => [(X - PORTRAIT.x0) / MX, (PORTRAIT.y1 - Yb) / MY];
  return { px: out, m, fit: F, skin: skinLin.map((v) => Math.round(255 * l2s(v))), toTex };
}

export function encodePng(px, w, h) {
  const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (b) => { let c = ~0; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 0xff] ^ (c >>> 8); return ~c >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(px.buffer, px.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// the bake over a grey head, with the head's landmarks as lines: green the eyes, blue the nostrils, red the mouth
function preview(r) {
  const px = new Uint8Array(r.px.length);
  for (let i = 0; i < W * H; i++) {
    const a = r.px[i * 4 + 3] / 255;
    for (let c = 0; c < 3; c++) px[i * 4 + c] = Math.round(r.px[i * 4 + c] * a + 96 * (1 - a));
    px[i * 4 + 3] = 255;
  }
  const line = (Yb, rgb) => { const y = Math.round(r.toTex(0, Yb)[1]); if (y < 0 || y >= H) return; for (let x = 0; x < W; x += 3) px.set(rgb, (y * W + x) * 4); };
  line(PORTRAIT_MARKS.eye, [0, 255, 0, 255]); line(PORTRAIT_MARKS.nose, [0, 128, 255, 255]); line(PORTRAIT_MARKS.mouth, [255, 0, 0, 255]);
  line(PORTRAIT_MARKS.brow, [255, 255, 0, 255]); line(PORTRAIT_MARKS.chin, [255, 0, 255, 255]); line(PORTRAIT_MARKS.crown, [255, 255, 255, 255]);
  for (const s of [-1, 1]) { const [x, y] = r.toTex(s * PORTRAIT_MARKS.irisX, PORTRAIT_MARKS.eye); for (let k = -12; k <= 12; k++) { px.set([0, 255, 0, 255], (Math.round(y) * W + Math.round(x + k)) * 4); px.set([0, 255, 0, 255], (Math.round(y + k) * W + Math.round(x)) * 4); } }
  return encodePng(px, W, H);
}

const isMain = import.meta.url === new URL(process.argv[1], 'file:').href || process.argv[1]?.endsWith('portrait.mjs');
if (isMain) {
  const srcDir = new URL(PORTRAIT.src, ROOT), outDir = new URL('client/game/' + PORTRAIT.dir, ROOT);
  const names = existsSync(srcDir) ? readdirSync(srcDir).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)) : [];
  if (WRITE && !existsSync(outDir)) mkdirSync(outDir, { recursive: true });
  if (PREVIEW && !existsSync(PREVIEW)) mkdirSync(PREVIEW, { recursive: true });
  for (const name of names) {
    const specF = new URL(name + '.json', srcDir);
    const spec = existsSync(specF) ? JSON.parse(readFileSync(specF, 'utf8')) : {};
    let r;
    try { r = bake(readFileSync(new URL(name + '.svg', srcDir), 'utf8'), spec); } catch (e) { problems.push(`${name}: ${e.message}`); continue; }
    if (REPORT) {
      const f = (v) => (v == null ? '-' : v.toFixed(1));
      console.log(`${name}: pupils ${r.m.pL.map(f)} / ${r.m.pR.map(f)}, turned ${(r.fit.angle * 180 / Math.PI).toFixed(1)} deg, ${(r.fit.s * 1000).toFixed(3)} mm a unit`);
      console.log(`  crown ${f(r.m.crown)} brow ${f(r.m.brow)} eye ${f(r.m.eye)} nose ${f(r.m.nose)} (${r.m.nostrils} nostrils) mouth ${f(r.m.mouth)} (${f(r.m.mouthW * r.fit.s * 1000)} mm wide) chin ${f(r.m.chin)}`);
      console.log(`  stretch between them: ${r.fit.stretch.map((v) => v.toFixed(2)).join(' ')}; skin [${r.skin.join(', ')}]`);
    }
    const out = new URL(name + '.png', outDir);
    if (PREVIEW) writeFileSync(PREVIEW + '/' + name + '-check.png', preview(r));
    if (WRITE) { const png = encodePng(r.px, W, H); writeFileSync(out, png); console.log(`wrote ${PORTRAIT.dir}${name}.png (${(png.length / 1024).toFixed(0)} KB)`); continue; }
    // the check: the bake within a couple of steps of what's committed (the float maths can round differently by Node version)
    let have = null;
    try { have = decodePng(new Uint8Array(readFileSync(out)), (z) => new Uint8Array(inflateSync(z))); } catch (e) { problems.push(`${PORTRAIT.dir}${name}.png won't read (${e.message}); run node scripts/shapes/portrait.mjs --write`); continue; }
    if (have.w !== W || have.h !== H) { problems.push(`${PORTRAIT.dir}${name}.png is ${have.w}x${have.h}, not ${W}x${H}; run node scripts/shapes/portrait.mjs --write`); continue; }
    let off = 0;
    for (let i = 0; i < r.px.length; i++) if (Math.abs(have.px[i] - r.px[i]) > 2) off++;
    if (off > r.px.length * 0.0005) problems.push(`${PORTRAIT.dir}${name}.png isn't its picture's bake (${off} bytes differ); run node scripts/shapes/portrait.mjs --write`);
  }
  if (problems.length) {
    console.error('portrait: FAIL');
    for (const p of problems) console.error('  - ' + p);
    process.exit(1);
  }
}
