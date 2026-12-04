// What every hover bike's exterior script shares (docs/proposals/hover-bikes.md).
//
// A hover bike is a body on two repulsor discs, one under the nose and one under the tail, with a
// saddle, bars and a skid frame it settles on when it's powered down. The body is each bike's own;
// the discs, the skids, the bars and the file handling are here. The face helpers come from the hover
// cars' kit (hovercar-lib.mjs), so a part built for one class sits right on the other.
//
// Frame: f fore, g right, h up, in model units, the same as the hover cars'.
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { FINE, COARSE, poly, range, faceOut, boxAt, discAt, emblem, tube, R } from './hovercar-lib.mjs';
const { formatMesh, validateMesh, compileMesh } = await import('../../../client/shared/vehicle-mesh.js');

export { FINE, COARSE, poly, range, faceOut, boxAt, discAt, emblem, tube, R };

// An upright n-sided cylinder from h0 to h1 at (f, g): its sides, and its top and bottom if asked.
export function cylZ([f, g], r, h0, h1, n = 12, { top = true, bottom = true, sh = 0.62, ...extra } = {}) {
  const P = (k, h) => { const a = k / n * Math.PI * 2; return [f + Math.cos(a) * r, g + Math.sin(a) * r, h]; };
  const faces = [];
  for (let k = 0; k < n; k++) {
    const a = (k + 0.5) / n * Math.PI * 2;
    faces.push(faceOut([P(k, h0), P(k + 1, h0), P(k + 1, h1), P(k, h1)], [Math.cos(a), Math.sin(a), 0], { sh: sh + 0.22 * Math.cos(a - 0.6), ...extra }));
  }
  if (top) faces.push(discAt([f, g, h1], r, [0, 0, 1], n, { sh: 0.85, ...extra }));
  if (bottom) faces.push(discAt([f, g, h0], r, [0, 0, -1], n, { sh: 0.35, ...extra }));
  return faces;
}

// A plate box with its four long edges chamfered by `c`: an octagon in g-h run along f, capped at
// both ends. Armour reads as armour when the light catches a bevel, and a sharp box reads as a crate.
export function chamferBox([cf, cg, ch], [sf, sg, sh], c, extra = {}) {
  const f0 = cf - sf / 2, f1 = cf + sf / 2, g = sg / 2, h = sh / 2;
  const k = Math.min(c, g * 0.9, h * 0.9);
  const oct = [[-g + k, -h], [g - k, -h], [g, -h + k], [g, h - k], [g - k, h], [-g + k, h], [-g, h - k], [-g, -h + k]];
  const faces = [];
  for (let i = 0; i < 8; i++) {
    const [ag, ah] = oct[i], [bg, bh] = oct[(i + 1) % 8];
    const mg = (ag + bg) / 2, mh = (ah + bh) / 2, l = Math.hypot(mg, mh) || 1;
    const out = [0, mg / l, mh / l];
    faces.push(faceOut([[f0, cg + ag, ch + ah], [f1, cg + ag, ch + ah], [f1, cg + bg, ch + bh], [f0, cg + bg, ch + bh]], out,
      { sh: 0.58 + 0.28 * out[2] + 0.06 * Math.abs(out[1]), ...extra }));
  }
  const cap = (f, s) => faceOut(oct.map(([a, b]) => [f, cg + a, ch + b]), [s, 0, 0], { sh: s > 0 ? 0.72 : 0.5, ...extra });
  faces.push(cap(f1, 1), cap(f0, -1));
  return faces;
}

// A box tipped about its g axis: `pitch` radians, nose up for positive. For plates that lean.
export function tiltedBox(c, size, pitch, extra = {}) {
  const cs = Math.cos(pitch), sn = Math.sin(pitch);
  return boxAt([0, 0, 0], size, extra).map((fc) => ({
    ...fc,
    p: fc.p.map(([x, y, z]) => [c[0] + x * cs - z * sn, c[1] + y, c[2] + x * sn + z * cs]),
  }));
}

// A repulsor: a squat housing with an armoured rim, and under it the disc that lifts, lit from below.
// `at` is [f, h] of the housing's underside, on the centreline unless `g` says otherwise.
export function repulsor(name, [f, h], r, { g = 0, depth = 0.05, n = 16, rim = 'metal', body = 'hull', glow = 'glow' } = {}) {
  return [
    poly(name + ' housing', cylZ([f, g], r, h, h + depth, n, { paint: body, bottom: false })),
    poly(name + ' rim', cylZ([f, g], r * 1.06, h - 0.008, h + 0.012, n, { paint: rim, sh: 0.7 })),
    poly(name + ' disc', [discAt([f, g, h - 0.0095], r * 0.86, [0, 0, -1], n, { paint: glow, sh: 1 })]),
    poly(name + ' hub', [discAt([f, g, h - 0.011], r * 0.3, [0, 0, -1], n, { paint: rim, sh: 0.6 })], FINE),
  ];
}

// The skid frame it rests on with the discs off: two rails under the body on short posts.
export function skids(f0, f1, g, h, { r = 0.008, posts = [], paint = 'metal' } = {}) {
  const out = [];
  for (const s of [1, -1]) {
    out.push(tube('skid', [[f0, s * g, h + 0.02], [f0 - 0.03, s * g, h], [f1 + 0.03, s * g, h], [f1, s * g, h + 0.02]], r, { role: 'gear', paint, sh: 0.7, sides: 6 }));
    for (const [pf, ph] of posts) out.push(tube('skid post', [[pf, s * g, h], [pf, s * g * 0.8, ph]], r * 0.8, { role: 'gear', paint, sh: 0.6, sides: 5, ...FINE }));
  }
  return out;
}

// Bars: a riser from the head, a crossbar with a drop to each grip, and the grips.
export function bars({ f, h, rise, half, back, r = 0.007 }, { paint = 'metal', grip = 'rubber' } = {}) {
  const top = h + rise;
  return [
    tube('riser', [[f, 0, h], [f - back * 0.3, 0, top]], r * 1.3, { role: 'nacelle', paint, sh: 0.7, sides: 6 }),
    tube('crossbar', [[f - back, -half, top + 0.01], [f - back * 0.3, -half * 0.4, top], [f - back * 0.3, half * 0.4, top], [f - back, half, top + 0.01]], r, { role: 'nacelle', paint, sh: 0.75, sides: 6 }),
    ...[1, -1].map((s) => tube('grip', [[f - back, s * half, top + 0.01], [f - back * 1.25, s * half * 1.12, top + 0.012]], r * 1.5, { role: 'nacelle', paint: grip, sh: 0.5, sides: 6 })),
  ];
}

// The rider's arms on the grips, seen only from the bike's own seat: `when: 'rider'` is on only while
// the seat draws the whole model (windshield.js seatModel 'body'), so outside the bike stands empty.
// Built off the same numbers as bars(), so the gloves are always round the grips.
//   shoulder  [f, g, h] of the right shoulder; the left mirrors it
export function riderArms({ f, h, rise, half, back }, { shoulder = [-0.07, 0.075, 0.36], jacket = 'jacket', glove = 'glove' } = {}) {
  const top = h + rise, gF = f - back * 1.12, gH = top + 0.011;
  const parts = [];
  for (const s of [1, -1]) {
    const gG = s * half * 1.06;
    const sh = [shoulder[0], s * shoulder[1], shoulder[2]];
    // The elbow out and down a little, between the shoulder and the grip, the way you hold a bike.
    const el = [(sh[0] + gF) / 2 - 0.01, s * (Math.abs(gG) + 0.03), (sh[2] + gH) / 2 - 0.025];
    const wr = [gF - 0.018, gG - s * 0.004, gH + 0.012];
    const side = s > 0 ? 'right' : 'left';
    parts.push(
      tube('upper arm (' + side + ')', [sh, el], 0.019, { role: 'nacelle', paint: jacket, sh: 0.4, sides: 8 }),
      tube('forearm (' + side + ')', [el, wr], 0.016, { role: 'nacelle', paint: jacket, sh: 0.4, sides: 8 }),
      tube('cuff (' + side + ')', [wr, [wr[0] + 0.008, wr[1], wr[2] - 0.002]], 0.017, { role: 'nacelle', paint: glove, sh: 0.3, sides: 8 }),
      // The fist: a fat roll over the grip, the knuckles on top, the thumb round the inboard end.
      tube('glove (' + side + ')', [[gF + 0.006, gG - s * 0.016, gH + 0.008], [gF - 0.004, gG + s * 0.018, gH + 0.008]], 0.013, { role: 'nacelle', paint: glove, sh: 0.35, sides: 8 }),
      tube('knuckles (' + side + ')', [[gF + 0.004, gG - s * 0.014, gH + 0.018], [gF - 0.006, gG + s * 0.016, gH + 0.018]], 0.007, { role: 'nacelle', paint: glove, sh: 0.4, sides: 6 }),
      tube('thumb (' + side + ')', [[gF - 0.008, gG - s * 0.02, gH + 0.004], [gF + 0.008, gG - s * 0.024, gH - 0.004]], 0.006, { role: 'nacelle', paint: glove, sh: 0.35, sides: 6 }),
    );
  }
  return { kind: 'group', name: 'rider arms', parts, when: 'rider' };
}

// Validate, write the mesh and say how big it is. A bike whose id isn't registered yet (phase 2 of
// hover-bikes.md) goes beside its reference as draft.json, where the Modelshop's Reference page
// ghosts it; once registered, `content: true` writes content/vehicle_models/mesh_<id>.json.
export function finishBike(doc, { lengthM, content = false, ref = doc.id } = {}) {
  const v = validateMesh(doc.params, doc.id);
  if (v.errors.length) { console.log('ERRORS', v.errors.slice(0, 12)); process.exit(1); }
  if (v.warnings?.length) console.log('warnings', v.warnings.slice(0, 8));
  const near = compileMesh(doc.params, { detail: 1 }).faces, far = compileMesh(doc.params, { detail: 0 }).faces;
  let f0 = Infinity, f1 = -Infinity, g1 = 0, h0 = Infinity, h1 = -Infinity;
  for (const f of near) if (!f.when) for (const q of f.p) { f0 = Math.min(f0, q[0]); f1 = Math.max(f1, q[0]); g1 = Math.max(g1, Math.abs(q[1])); h0 = Math.min(h0, q[2]); h1 = Math.max(h1, q[2]); }
  const m = lengthM / (f1 - f0);
  let where;
  if (content) {
    where = new URL('../../../content/vehicle_models/mesh_' + doc.id + '.json', import.meta.url);
    writeFileSync(where, formatMesh(doc));
  } else {
    const dir = new URL('../../../tools/mesh-gen/out/' + ref + '/', import.meta.url);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    where = new URL('draft.json', dir);
    writeFileSync(where, JSON.stringify(doc.params, null, 1) + '\n');
  }
  console.log(where.pathname.replace(/^.*?(content|tools)\//, '$1/') + ':', near.length, 'faces near,', far.length, 'far;',
    lengthM.toFixed(2) + ' m long, ' + (2 * g1 * m).toFixed(2) + ' wide, ' + ((h1 - h0) * m).toFixed(2) + ' tall');
}
