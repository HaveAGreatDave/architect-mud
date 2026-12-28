// ROOM · A BRONZE. A man in a frock coat cast in bronze on a granite plinth: one arm up in a wave, his hat in the other
// hand, his weight on one leg. Any town can have one: who it is is the row's (`look.statue` picks the beard, the
// glasses and the hat, `look.inscription` what's cut in the plinth), and nothing here names anybody.
//
// He's carved, as the cat is (gl/cat-statue.js): one signed distance field, ellipsoids and tapered limbs joined by
// smooth unions with the cloth's folds, the lapels and the face cut into it, meshed once a page by surface nets
// (gl/nets.js), a fine grid for the head and a coarser one for the rest. Each vertex is coloured where it is: brown
// bronze, dark in the creases by the field's own occlusion, a little verdigris where rain would sit, and the toes of
// his shoes rubbed bright by people touching them for luck.
//
// Frame: x across (the piece frame mirrors x, so his right is +x), y up from the plinth's top, z out of his front, in
// metres for a man of 1.75; SCALE makes him bigger. Pure: batches through the room kit, no GL.

import { MAT } from './ballpark-mesh.js';
import { mkEllip, mkCone, smin, smax, smooth, fbm } from './cat-statue.js';
import { netsInto } from './nets.js';
import { legend, legendWidth } from '../../../../shared/legend-font.js';

const { METAL, GLOSS, SATIN } = MAT;
const SCALE = 1.2;
export const BRONZE_TALL = 1.78 * SCALE;
const H_BODY = 0.0082, H_HEAD = 0.0034, NECK = 1.462;

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const bump = (x, c, w) => { const t = (x - c) / w; return Math.exp(-t * t); };
// a flat disc with rounded edges, its axis along x tipped by `lean`: a hat's brim
function mkDisc(c, R, half, lean) {
  const cl = Math.cos(lean), sl = Math.sin(lean);
  return (x, y, z) => {
    const dx = x - c[0], dy = y - c[1], a = Math.abs(dx * cl + dy * sl) - half, r = Math.hypot(-dx * sl + dy * cl, (z - c[2]) * 0.88) - R;
    return Math.hypot(Math.max(a, 0), Math.max(r, 0)) + Math.min(Math.max(a, r), 0) - 0.005;
  };
}

// ── the body ─────────────────────────────────────────────────────────────────────────────────
// A surface of revolution squashed front to back: radius R(y) across, R(y) * flat deep. It reads short, never long
const skirtR = (y) => 0.166 + 0.075 * smooth(1.02, 0.56, y);
function bodyField(T) {
  const chest = mkEllip([0, 1.27, 0.004], [0.198, 0.2, 0.138]), belly = mkEllip([0, 1.08, 0.028], [0.176, 0.19, 0.15]), seat = mkEllip([0, 0.95, -0.012], [0.172, 0.13, 0.142]);
  const yoke = mkCone([-0.15, 1.41, -0.012], [0.15, 1.41, -0.012], 0.068, 0.068), neck = mkCone([0, 1.4, -0.012], [0, 1.57, 0.012], 0.066, 0.053);
  // the shirt's collar: a band round the neck, its points turned down either side of the knot
  const collar = (x, y, z) => { const r = Math.hypot(x, (z + 0.004) * 0.96); return Math.max(Math.abs(r - 0.069) - 0.0065, y - 1.496 + (z > 0 ? smooth(0.05, 0, Math.abs(x)) * 0.03 : 0), 1.42 - y); };
  const point = [-1, 1].map((s) => mkEllip([s * 0.034, 1.442, 0.084], [0.021, 0.036, 0.0095], [-0.32, s * 0.38, s * 0.3]));
  // and the coat's, standing at the back of it
  const stand = (x, y, z) => { const r = Math.hypot(x, z + 0.012); return Math.max(Math.abs(r - 0.092 - (1.47 - y) * 0.25) - 0.008, y - 1.478 + 0.07 * smooth(-0.03, 0.06, z), 1.4 - y, z - 0.075); };
  // the legs: his weight on the left (-x), the right a step forward and turned out
  const legs = [
    [mkCone([-0.085, 0.94, 0], [-0.093, 0.5, 0.012], 0.093, 0.066), mkCone([-0.093, 0.5, 0.012], [-0.095, 0.1, -0.012], 0.066, 0.064)],
    [mkCone([0.088, 0.94, 0.01], [0.128, 0.5, 0.082], 0.093, 0.066), mkCone([0.128, 0.5, 0.082], [0.152, 0.1, 0.062], 0.066, 0.064)],
  ];
  const shoes = [[-0.1, 0.035, 0], [0.16, 0.109, 0.3]].map(([x, z, yaw]) => ({ up: mkEllip([x + Math.sin(yaw) * 0.02, 0.05, z + 0.02], [0.044, 0.052, 0.12], [0, 0, yaw]), toe: mkEllip([x + Math.sin(yaw) * 0.095, 0.032, z + Math.cos(yaw) * 0.095], [0.041, 0.031, 0.06], [0, 0, yaw]), sole: mkEllip([x + Math.sin(yaw) * 0.045, 0.004, z + Math.cos(yaw) * 0.045], [0.05, 0.016, 0.135], [0, 0, yaw]) }));
  // the arms: the right thrown up in a wave, the left hanging with the hat
  const right = [mkCone([0.185, 1.4, -0.008], [0.345, 1.475, 0.055], 0.07, 0.054), mkCone([0.345, 1.475, 0.055], [0.428, 1.7, 0.115], 0.055, 0.042)];
  const left = [mkCone([-0.185, 1.4, -0.008], [-0.262, 1.14, -0.03], 0.07, 0.053), mkCone([-0.262, 1.14, -0.03], [-0.268, 0.91, 0.062], 0.054, 0.04)];
  const cuffR = mkCone([0.428, 1.7, 0.115], [0.437, 1.728, 0.122], 0.04, 0.037), cuffL = mkCone([-0.268, 0.91, 0.062], [-0.268, 0.884, 0.073], 0.039, 0.036);
  // the open hand, palm out: the palm, four fingers a little spread, a thumb
  const palm = mkEllip([0.448, 1.785, 0.134], [0.042, 0.052, 0.018], [0.12, -0.16, 0]);
  const fingers = [-1.5, -0.5, 0.5, 1.5].map((k, i) => { const a = -0.16 - k * 0.1, L = [0.066, 0.08, 0.076, 0.056][i], b = [0.452 + k * 0.0195, 1.826, 0.136]; return mkCone(b, [b[0] - Math.sin(a) * L, b[1] + Math.cos(a) * L, b[2] + 0.012], 0.0112, 0.0085); });
  const thumbR = mkCone([0.418, 1.772, 0.14], [0.378, 1.812, 0.158], 0.0135, 0.0095);
  // the closed hand, and the hat it holds by the brim, crown out from his side
  const fist = mkEllip([-0.27, 0.842, 0.086], [0.03, 0.045, 0.038]);
  const grip = [0, 1, 2, 3].map((k) => mkCone([-0.247, 0.85 - k * 0.018, 0.066 + k * 0.012], [-0.292, 0.83 - k * 0.014, 0.076 + k * 0.012], 0.0115, 0.0095));
  const hatC = [-0.288, 0.722, 0.092], brim = mkDisc(hatC, 0.138, 0.0045, 0.1), crown = mkEllip([hatC[0] - 0.05, hatC[1] + 0.004, hatC[2]], [0.088, 0.088, 0.106], [0.05, 0.1, 0]);
  const pinch = [-1, 1].map((s) => mkEllip([hatC[0] - 0.15, hatC[1] + 0.004, hatC[2] + s * 0.02], [0.034, 0.014, 0.09], [0, 0.1, 0]));
  const band = (x) => 0.0035 * smooth(0.012, 0.018, hatC[0] - x) * smooth(0.05, 0.044, hatC[0] - x);
  const buttons = [1.17, 1.08, 0.99].map((y) => [0.026, y, 0.178 - Math.abs(y - 1.08) * 0.1]);
  const knot = mkEllip([0, 1.455, 0.082], [0.02, 0.018, 0.014]), tie = mkCone([0, 1.44, 0.09], [0, 1.25, 0.142], 0.013, 0.024);

  return (x, y, z) => {
    let d = 9;
    if (y < 1.04) {
      for (const [a, b] of legs) d = Math.min(d, smin(a(x, y, z), b(x, y, z), 0.03));
      // a pressed crease down the front of each leg, and the cloth breaking over the shoe
      if (d < 0.05 && y < 0.6) d += 0.0035 * Math.sin(y * 74 + x * 20) * smooth(0.3, 0.12, y) - 0.004 * bump(Math.abs(x < 0.02 ? x + 0.094 : x - 0.142), 0, 0.012) * (z > 0 ? 1 : 0);
      for (const s of shoes) d = Math.min(d, smax(Math.min(smin(s.up(x, y, z), s.toe(x, y, z), 0.035), s.sole(x, y, z)), -y, 0.004));
      // the coat's skirts: a shell round the legs to the knee, the folds deepening to the hem, open at the front
      if (y > 0.5) {
        const fl = 0.8, r = Math.hypot(x, z / fl), a = Math.atan2(x, z), open = 0.012 + 0.1 * smooth(1.0, 0.56, y);
        const fold = (0.012 * Math.sin(a * 9 + 0.6) + 0.006 * Math.sin(a * 17 + y * 3)) * smooth(1.0, 0.62, y);
        let k = (r - skirtR(y) - fold) * fl * 0.86;
        k = Math.max(k, -(k + 0.034), 0.56 + fold * 0.4 - y, y - 1.03);
        // the front edges curve away from the buttons
        k = smax(k, (open - Math.abs(x + 0.004)) * (z > 0 ? 0.9 : -9), 0.012);
        d = smin(d, k, 0.008);
      }
    }
    let t = smin(smin(chest(x, y, z), belly(x, y, z), 0.09), smin(seat(x, y, z), yoke(x, y, z), 0.03), 0.07);
    if (z > 0 && y > 0.96 && y < 1.5) {
      // the front of the coat: the V of the waistcoat let in, the lapels standing over it, the edge down past the buttons
      const vee = (y - 1.2) * 0.42, ax = Math.abs(x), inV = smooth(vee + 0.008, vee - 0.01, ax) * smooth(1.18, 1.215, y);
      t += 0.011 * inV;
      const lapel = smooth(vee - 0.004, vee + 0.01, ax) * smooth(vee + 0.066 - 0.03 * smooth(1.35, 1.375, y), vee + 0.052 - 0.03 * smooth(1.35, 1.375, y), ax) * smooth(1.17, 1.22, y);
      t -= 0.008 * lapel;
      t -= 0.004 * smooth(0.034, 0.02, x) * smooth(-0.06, -0.03, x) * smooth(1.2, 1.18, y);
      // the pull of the cloth off the one button that's done up
      t += 0.0028 * Math.sin((y - 1.08) * 60 + ax * 34) * bump(ax, 0.07, 0.045) * bump(y, 1.09, 0.07);
      // a pocket flap either side, and a handkerchief in the breast
      t -= 0.005 * smooth(0.056, 0.045, Math.abs(ax - 0.115)) * smooth(0.022, 0.011, Math.abs(y - 1.0));
      if (x < 0) t -= 0.007 * smooth(0.03, 0.018, Math.abs(ax - 0.128)) * smooth(0.02 + 0.006 * Math.sin(ax * 190), 0.006, Math.abs(y - 1.31));
    }
    // the seam down his back
    if (z < 0) t += 0.004 * bump(x, 0, 0.006);
    if (y > 1.35) {
      t = Math.min(smin(t, neck(x, y, z), 0.012), collar(x, y, z), smin(t, stand(x, y, z), 0.014));
      if (z > 0) for (const q of point) t = Math.min(t, q(x, y, z));
    }
    for (const [arm, sg] of [[right, 1], [left, -1]]) {
      if (x * sg < 0.08) continue;
      let a = smin(arm[0](x, y, z), arm[1](x, y, z), 0.028);
      // folds across the inside of the elbow and up at the shoulder
      if (a < 0.06) { const e = sg > 0 ? [0.345, 1.475, 0.055] : [-0.262, 1.14, -0.03], r = Math.hypot(x - e[0], y - e[1], z - e[2]); a += 0.005 * Math.sin(r * 105 + z * 30) * bump(r, 0.075, 0.06); }
      t = smin(t, a, 0.035);
    }
    d = smin(d, t, 0.02);
    if (y > 1.2 && y < 1.5 && z > 0) d = Math.min(d, smin(knot(x, y, z), tie(x, y, z), 0.008));
    if (z > 0.1 && y > 0.9 && y < 1.25) for (const b of buttons) d = Math.min(d, Math.hypot(x - b[0], y - b[1], (z - b[2]) * 1.6) - 0.0125);
    if (x > 0.3 && y > 1.6) {
      d = Math.min(d, cuffR(x, y, z));
      let h = palm(x, y, z);
      for (const f of fingers) h = smin(h, f(x, y, z), 0.008);
      d = smin(d, smin(h, thumbR(x, y, z), 0.014), 0.006);
    }
    if (x < -0.13 && y < 1.0) {
      d = Math.min(d, cuffL(x, y, z));
      let h = fist(x, y, z);
      for (const g of grip) h = smin(h, g(x, y, z), 0.006);
      d = smin(d, h, 0.008);
      if (T.hat !== false) {
        let c = crown(x, y, z);
        for (const p of pinch) c = smax(c, -p(x, y, z), 0.02);
        c = Math.max(c, x - hatC[0]);
        d = Math.min(d, smin(brim(x, y, z), c - band(x), 0.012));
      }
    }
    return Math.max(d, -y) * 0.8;
  };
}

// ── the head ─────────────────────────────────────────────────────────────────────────────────
// Turned a little up to his right, after his hand
function headField(T) {
  const C = [0, 1.636, 0.02], yaw = 0.2, pitch = -0.1, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const skull = mkEllip([0, 0.034, -0.014], [0.077, 0.086, 0.097]), face = mkEllip([0, -0.028, 0.026], [0.062, 0.084, 0.066]), jaw = mkCone([-0.034, -0.082, 0.03], [0.034, -0.082, 0.03], 0.03, 0.03), chin = mkEllip([0, -0.1, 0.064], [0.026, 0.022, 0.022]);
  const brow = [-1, 1].map((s) => mkCone([s * 0.012, 0.026, 0.084], [s * 0.05, 0.028, 0.062], 0.0095, 0.007)), socket = [-1, 1].map((s) => mkEllip([s * 0.031, 0.007, 0.094], [0.021, 0.0155, 0.0195]));
  const ball = [-1, 1].map((s) => mkEllip([s * 0.031, 0.005, 0.069], [0.0155, 0.0125, 0.0135])), lid = [-1, 1].map((s) => mkCone([s * 0.017, 0.0165, 0.0795], [s * 0.046, 0.0145, 0.07], 0.0046, 0.0042)), under = [-1, 1].map((s) => mkCone([s * 0.019, -0.0065, 0.0785], [s * 0.044, -0.0055, 0.071], 0.0034, 0.003)), pupil = [-1, 1].map((s) => mkEllip([s * 0.0315, 0.005, 0.0845], [0.0052, 0.0056, 0.006]));
  const nose = mkCone([0, 0.02, 0.088], [0, -0.03, 0.108], 0.0085, 0.013), wing = [-1, 1].map((s) => mkEllip([s * 0.013, -0.034, 0.095], [0.0085, 0.008, 0.0115])), cheek = [-1, 1].map((s) => mkEllip([s * 0.04, -0.028, 0.062], [0.024, 0.02, 0.02]));
  const lipT = mkCone([-0.021, -0.0655, 0.083], [0.021, -0.0655, 0.083], 0.005, 0.005), lipB = mkCone([-0.016, -0.0755, 0.082], [0.016, -0.0755, 0.082], 0.0064, 0.0064), mouth = mkCone([-0.027, -0.0695, 0.089], [0.027, -0.0695, 0.089], 0.002, 0.002);
  const ear = [-1, 1].map((s) => mkEllip([s * 0.081, 0.0, -0.008], [0.011, 0.03, 0.019], [0, -s * 0.12, 0])), conch = [-1, 1].map((s) => mkEllip([s * 0.093, 0.002, -0.004], [0.008, 0.016, 0.009]));
  const tache = [-1, 1].map((s) => mkCone([s * 0.004, -0.0515, 0.093], [s * 0.032, -0.0585, 0.079], 0.0058, 0.0036)), goatee = mkEllip([0, -0.11, 0.073], [0.0255, 0.0225, 0.021]), link = [-1, 1].map((s) => mkCone([s * 0.0345, -0.06, 0.077], [s * 0.025, -0.1, 0.073], 0.004, 0.0085));
  const temple = [-1, 1].map((s) => mkCone([s * 0.061, 0.011, 0.085], [s * 0.086, 0.012, -0.006], 0.0028, 0.0024)), bridge = mkCone([-0.01, 0.012, 0.104], [0.01, 0.012, 0.104], 0.0026, 0.0026);
  // a rectangular rim: how far a point is from the outline of a rounded box, in the lens's own plane
  const rim = (x, y, z, s) => {
    const zc = 0.1015 - (Math.abs(x) - 0.012) * 0.2, qx = Math.abs(x - s * 0.034) - 0.0195, qy = Math.abs(y - 0.004) - 0.0115;
    const o = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 0.004;
    return Math.hypot(o, z - zc) - 0.0029;
  };
  return (wx, wy, wz) => {
    // into the head's own frame
    const dx = wx - C[0], dy = wy - C[1], dz = wz - C[2], x = dx * cy - dz * sy, z1 = dx * sy + dz * cy, y = dy * cp + z1 * sp, z = -dy * sp + z1 * cp;
    let d = smin(smin(skull(x, y, z), face(x, y, z), 0.03), smin(jaw(x, y, z), chin(x, y, z), 0.025), 0.03);
    if (z > 0.02) {
      for (let i = 0; i < 2; i++) { d = smin(d, brow[i](x, y, z), 0.012); d = smax(d, -socket[i](x, y, z), 0.012); d = smin(d, cheek[i](x, y, z), 0.022); }
      d = smin(d, nose(x, y, z), 0.014);
      for (let i = 0; i < 2; i++) { d = smin(d, wing[i](x, y, z), 0.006); d = Math.min(d, smax(ball[i](x, y, z), -pupil[i](x, y, z), 0.001)); d = smin(smin(d, lid[i](x, y, z), 0.003), under[i](x, y, z), 0.004); }
      // the mouth, its corners turned up
      const ym = y - 11 * x * x;
      d = smin(smin(d, lipT(x, ym, z), 0.006), lipB(x, ym, z), 0.006);
      d = smax(d, -mouth(x, ym, z), 0.003);
      // the lines a smile leaves: nose to mouth, and the corners of the eyes
      const ax = Math.abs(x);
      d += 0.0022 * bump(ax - 0.019 - (-0.035 - y) * 0.42, 0, 0.0035) * smooth(-0.074, -0.066, y) * smooth(-0.03, -0.038, y);
      d += 0.0012 * Math.sin(y * 900) * bump(ax, 0.056, 0.006) * bump(y, 0.006, 0.012);
      d += 0.0011 * Math.sin(y * 560) * smooth(0.04, 0.05, y) * smooth(0.082, 0.07, y) * smooth(0.05, 0.03, ax);
    }
    for (let i = 0; i < 2; i++) d = smin(d, smax(ear[i](x, y, z), -conch[i](x, y, z), 0.005), 0.006);
    // the hair: thin on top, combed back over the sides and the nape, in strands
    const side = smooth(0.036, 0.05, Math.abs(x) + Math.max(0, -z) * 0.7) * smooth(0.07, 0.03, y) * smooth(-0.07, -0.045, y) * smooth(0.05, 0.03, z), top = smooth(0.06, 0.085, y) * smooth(0.075, 0.05, z);
    if (side + top > 0.01) d -= (0.0085 * side + 0.0035 * top) * (0.8 + 0.2 * Math.sin((side > top ? y * 330 + z * 90 : x * 420 + z * 30) + fbm(x * 40, y * 40, z * 40, 2) * 3));
    if (T.beard && z > 0.02) {
      let b = goatee(x, y, z);
      for (let i = 0; i < 2; i++) b = smin(smin(b, tache[i](x, y, z), 0.006), link[i](x, y, z), 0.01);
      d = smin(d, b + 0.0014 * Math.sin(x * 620 + y * 130 + fbm(x * 60, y * 60, 0, 2) * 4), 0.004);
    }
    if (T.glasses) for (const s of [-1, 1]) { if (z > 0.04) d = Math.min(d, rim(x, y, z, s)); d = Math.min(d, temple[s < 0 ? 0 : 1](x, y, z)); }
    if (T.glasses) d = Math.min(d, bridge(x, y, z));
    return d * 0.85;
  };
}

// ── the mesh, once a page for each set of traits ─────────────────────────────────────────────────
const lin = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const BROWN = lin('#8a5c34'), DARK = lin('#24160c'), GREEN = lin('#4f8a74'), GOLD = lin('#f0c46a');
const MESHES = new Map();
export function bronzeMesh(T = {}) {
  const key = [T.beard ? 'b' : '', T.glasses ? 'g' : '', T.hat === false ? '' : 'h'].join('');
  if (MESHES.has(key)) return MESHES.get(key);
  const body = bodyField(T), head = headField(T);
  const all = (x, y, z) => (y < 1.36 || Math.abs(x) > 0.24 ? body(x, y, z) : y > 1.62 ? head(x, y, z) : smin(body(x, y, z), head(x, y, z), 0.006));
  const verts = [], quads = [];
  // the two grids share the cut under the chin, inside the collar
  const isHead = (c) => c[1] > NECK && Math.abs(c[0]) < 0.15;
  netsInto(all, [-0.5, -0.02, -0.28], [0.56, 1.99, 0.32], H_BODY, verts, quads, (c) => !isHead(c) || c[1] < NECK + H_BODY);
  netsInto(all, [-0.15, NECK - 0.02, -0.14], [0.15, 1.83, 0.18], H_HEAD, verts, quads, isHead);
  // each corner's normal, the mean of the faces round it (cheaper than asking the field four more times)
  const nrm = verts.map(() => [0, 0, 0]);
  for (const q of quads) {
    const [a, b, c, d] = q.map((i) => verts[i]), u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], w = [d[0] - b[0], d[1] - b[1], d[2] - b[2]];
    const f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const i of q) { nrm[i][0] += f[0]; nrm[i][1] += f[1]; nrm[i][2] += f[2]; }
  }
  const V = verts.map((p, i) => {
    const [x, y, z] = p, n = unit(nrm[i]);
    let ao = 1;
    for (const h of [0.012, 0.045]) ao -= Math.max(0, 0.8 - all(x + n[0] * h, y + n[1] * h, z + n[2] * h) / h) * 0.5;
    ao = Math.max(0, ao);
    // brown on the high places, dark in the creases, green where water stands, gold at the toes
    let col = mix(DARK, BROWN, 0.12 + 0.88 * ao * ao);
    const wet = smooth(0.25, 0.85, n[1]) * 0.35 + smooth(0.75, 0.35, ao) * 0.4;
    col = mix(col, GREEN, Math.max(0, Math.min(0.55, wet * (0.55 + 0.9 * fbm(x * 9, y * 9, z * 9, 3)))) * 0.75);
    const toe = Math.max(bump(Math.hypot(x + 0.1, z - 0.155), 0, 0.055), bump(Math.hypot(x - 0.193, z - 0.232), 0, 0.055)) * smooth(0.1, 0.05, y) * smooth(0.012, 0.02, y);
    if (toe > 0.02) col = mix(col, GOLD, Math.min(1, toe * 1.25));
    return { p: mul(p, SCALE), n, c: col };
  });
  const M = { quads: quads.map((q) => q.map((i) => V[i])) };
  MESHES.set(key, M);
  return M;
}

// The whole piece: two steps, a die with a cornice, what's cut in its front, and him on it.
export function drawBronze(K, F, p) {
  const { P, N, pbox } = F, hw = p.w / 2, hd = p.d / 2, ped = Math.max(0.5, p.h - BRONZE_TALL);
  const G = (c) => ({ t: 'roomMarble', c }), step = 0.13;
  pbox(-hw, hw, 0, step, -hd, hd, '#8f8b86', 1, G('#8f8b86'), SATIN);
  pbox(-hw + 0.1, hw - 0.1, step, step * 2, -hd + 0.1, hd - 0.1, '#9a9690', 1, G('#9a9690'), SATIN);
  const dw = hw - 0.2, dd = hd - 0.2, die = ped - 0.1;
  pbox(-dw, dw, step * 2, die, -dd, dd, '#6f6a68', 1, G('#6f6a68'), GLOSS);
  pbox(-dw - 0.05, dw + 0.05, step * 2, step * 2 + 0.07, -dd - 0.05, dd + 0.05, '#8f8b86', 1.02, G('#8f8b86'), SATIN);
  pbox(-dw - 0.05, dw + 0.05, die, ped, -dd - 0.05, dd + 0.05, '#8f8b86', 1.04, G('#8f8b86'), SATIN);
  // the lettering, gilt, in a bronze frame
  const cut = (Array.isArray(p.inscription) ? p.inscription : []).filter(Boolean), z = dd + 0.004;
  if (cut.length) {
    const fw = dw - 0.05, y0 = step * 2 + 0.12, y1 = die - 0.05, H = y1 - y0;
    pbox(-fw, fw, y0, y1, dd, dd + 0.003, '#4a4644', 1, null, GLOSS);
    for (const [a, b, c, d] of [[-fw, fw, y1 - 0.012, y1], [-fw, fw, y0, y0 + 0.012], [-fw, -fw + 0.012, y0, y1], [fw - 0.012, fw, y0, y1]]) pbox(a, b, c, d, dd, dd + 0.012, '#8a6236', 1.1, null, METAL);
    cut.forEach((text, i) => {
      const T = String(text).toUpperCase(), want = i ? H * 0.17 : H * 0.24, h = Math.min(want, want * (2 * fw - 0.1) / Math.max(1e-3, legendWidth(T, want)));
      legend({ plate: (ps, col) => K.quad(K.solid, ps.map(([a, b]) => P(-a, b, z)), N(0, 0, 1), col, METAL, null, true) }, T, 0, y0 + H * (cut.length > 1 ? (i ? 0.27 : 0.68) : 0.5), h, K.C('#e0b860', 1.1), 0);
    });
  }
  // the casting's own base, then him
  pbox(-0.34, 0.36, ped, ped + 0.025, -0.24, 0.32, '#5a3c22', 1, null, METAL);
  const y0 = ped + 0.025, one = K.C('#ffffff', 1), world = (q) => P(q[0], y0 + q[1], q[2]);
  for (const q of bronzeMesh(p.statue || {}).quads) {
    const nA = unit(q.reduce((s, v) => add(s, v.n), [0, 0, 0])), r = q.map((v) => world(v.p)), c0 = mul(q.reduce((s, v) => add(s, v.p), [0, 0, 0]), 0.25);
    const a = world(add(c0, nA)), b = world(c0), out = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], u = [0, 1, 2].map((k) => r[2][k] - r[0][k]), w = [0, 1, 2].map((k) => r[3][k] - r[1][k]);
    const dt = (u[1] * w[2] - u[2] * w[1]) * out[0] + (u[2] * w[0] - u[0] * w[2]) * out[1] + (u[0] * w[1] - u[1] * w[0]) * out[2];
    const o = dt < 0 ? [0, 3, 2, 1] : [0, 1, 2, 3];
    K.quad(K.solid, o.map((k) => r[k]), o.map((k) => N(q[k].n[0], q[k].n[1], q[k].n[2])), o.map((k) => one.map((v, i) => (i < 3 ? q[k].c[i] : v))), METAL, null, false, true);
  }
}
