// Fits the fisherman candidate's body to its 3-D reference (fisherman-statue.mjs reads the result).
//
//   node scripts/shapes/concepts/fisherman-fit.mjs
//
// Writes scripts/shapes/concepts/fisherman-fit.json: rings up the figure, each a centre and SECTORS
// radii, measured off tools/mesh-gen/out/<REF>/mesh.glb. The reference is a tool input only; the
// fitted numbers are what the model is built from, as the Hedgehog's hull started from its loft.
// Frame out: f = mesh z, g = mesh x, h = mesh y + 0.999 (the basin's foot at 0).
import { readFileSync, writeFileSync } from 'node:fs';

const REF = 'Gemini_Generated_Image_3quu8e3quu8e3quu';
const SECTORS = 36;
const b = readFileSync(new URL('../../../tools/mesh-gen/out/' + REF + '/mesh.glb', import.meta.url));
const jl = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + jl).toString());
const bin = b.slice(20 + jl + 8);
const acc = j.accessors[j.meshes[0].primitives[0].attributes.POSITION], bv = j.bufferViews[acc.bufferView];
const off = (bv.byteOffset || 0) + (acc.byteOffset || 0), st = bv.byteStride || 12;
const P = [];
for (let i = 0; i < acc.count; i++) { const o = off + i * st; P.push([bin.readFloatLE(o + 8), bin.readFloatLE(o), bin.readFloatLE(o + 4) + 0.999]); }

// The rod above his shoulder and the catch are modelled by hand; leave them out.
const isProp = ([f, g, h]) => g > 0.33 || (h > 1.5 && g > 0.2);

// One ring: the centre of the slab's points, then per sector the 92nd percentile of distance, so a
// stray vertex doesn't make a spike. Empty sectors take their neighbours' mean; then a light smooth.
function ring(pts, h) {
  if (pts.length < 20) return null;
  const cf = pts.reduce((s, p) => s + p[0], 0) / pts.length, cg = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const bins = Array.from({ length: SECTORS }, () => []);
  for (const [f, g] of pts) {
    const a = Math.atan2(g - cg, f - cf);
    bins[((Math.floor((a / (2 * Math.PI) + 1) * SECTORS) % SECTORS) + SECTORS) % SECTORS].push(Math.hypot(f - cf, g - cg));
  }
  let r = bins.map((d) => { if (!d.length) return null; d.sort((x, y) => x - y); return d[Math.min(d.length - 1, Math.floor(d.length * 0.92))]; });
  for (let pass = 0; pass < SECTORS && r.some((v) => v == null); pass++) r = r.map((v, k) => v ?? (() => { const n = [r[(k + 1) % SECTORS], r[(k + SECTORS - 1) % SECTORS]].filter((x) => x != null); return n.length ? n.reduce((s, x) => s + x) / n.length : null; })());
  for (let pass = 0; pass < 2; pass++) r = r.map((v, k) => 0.25 * r[(k + SECTORS - 1) % SECTORS] + 0.5 * v + 0.25 * r[(k + 1) % SECTORS]);
  return { h: +h.toFixed(3), cf: +cf.toFixed(4), cg: +cg.toFixed(4), r: r.map((v) => +v.toFixed(4)) };
}
const slab = (h0, h1, keep) => P.filter((p) => p[2] >= h0 && p[2] < h1 && !isProp(p) && keep(p));
const STEP = 0.02, HALF = 0.012;
// A cast surface is smooth, and the mesh's slices are not: relax the rings up the figure (centres
// and radii) and round each ring, a few passes, keeping the top and bottom rings where they are.
function relax(rings, passes = 3) {
  let R = rings;
  for (let n = 0; n < passes; n++) {
    R = R.map((r, i) => {
      const a = R[Math.max(0, i - 1)], b = R[Math.min(R.length - 1, i + 1)], w = i === 0 || i === R.length - 1 ? 0 : 0.5;
      const mix = (x, y, z) => (1 - w) * y + w * 0.5 * (x + z);
      const rr = r.r.map((v, k) => mix(a.r[k], v, b.r[k]));
      return { ...r, cf: mix(a.cf, r.cf, b.cf), cg: mix(a.cg, r.cg, b.cg), r: rr.map((v, k) => 0.25 * rr[(k + SECTORS - 1) % SECTORS] + 0.5 * v + 0.25 * rr[(k + 1) % SECTORS]) };
    });
  }
  return R.map((r) => ({ ...r, cf: +r.cf.toFixed(4), cg: +r.cg.toFixed(4), r: r.r.map((v) => +v.toFixed(4)) }));
}
const span = (h0, h1, keep, passes) => { const out = []; for (let h = h0; h <= h1 + 1e-9; h += STEP) { const r = ring(slab(h - HALF, h + HALF, keep), h); if (r) out.push(r); } return relax(out, passes); };

const out = {
  note: 'Written by fisherman-fit.mjs from the reference mesh. Rings: h, centre (cf, cg), radii from angle 0 (+f) toward +g.',
  sectors: SECTORS,
  // The legs from the base to the coat's hem, split down the middle.
  legR: span(0.70, 0.97, (p) => p[1] < -0.02, 2),
  legL: span(0.70, 0.97, (p) => p[1] >= -0.02, 2),
  // The coat from the hem to the collar. The arms, fists, head and hat are modelled on it, so above
  // the elbows' height the points out at the sleeves and forward of the chest are left out.
  body: span(0.91, 1.52, (p) => !(p[2] > 1.26 && (Math.abs(p[1] + 0.02) > 0.15 || p[0] > 0.12)), 5),
};
writeFileSync(new URL('./fisherman-fit.json', import.meta.url), JSON.stringify(out) + '\n');
console.log('rings:', out.legR.length, out.legL.length, out.body.length);
