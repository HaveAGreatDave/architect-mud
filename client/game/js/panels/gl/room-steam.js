// A STEAM PLANT somebody built by hand (docs/proposals/blackdamp.md): one mill engine with its dynamo on the end of a belt,
// the drum its steam comes out of, the wall of valves that decides where it goes, and the thick glass in front of what heats
// it. Furniture forms, drawn by room-works.js drawWorksForm. Pure: batches, no GL.
//
// ⚠ The engine's spokes, crank, rods and governor aren't here: they turn, so gl/works-live.js draws them each frame off
// ENGINE below. The rim, the bed and the cylinder are, so an engine that nobody's animating still looks like one.
import { MAT } from './ballpark-mesh.js';
import { STEEL, BRASS, COPPER, RUBBER, RED, IRON, CANVAS, GREEN, WARM, hash, plateTex, dial, plateOf, spool, wheel, bolts, disc, sag, tin } from './works-kit.js';

const { METAL, SATIN, MATTE, GLOSS, CLOTH } = MAT, TAU = Math.PI * 2, W0 = '#ffffff';
/** The engine's own geometry, in the piece's frame: the crank's middle and throw, the flywheel, the guides, the governor, the dynamo. */
export const ENGINE = Object.freeze({ crank: [0.55, 1.02], throw: 0.3, rod: 1.05, fly: { r: 1.0, z0: -0.5, z1: -0.24, x: 0.55 }, slide: 0.12, cyl: [-2.45, -1.45], gov: [-1.0, 1.62, 0.1], dyn: { x: 2.45, y: 0.82, r: 0.3 } });

function steamengine(c) {
  const { p, pbox, lat, rod, tube, hw, hd, K, on, fit } = c, E = ENGINE, [cx, cy] = E.crank, B = '#4a5a50', zc = 0.12;
  // a masonry bed, a cast frame on it, and the drip trays
  pbox(-hw, hw, 0, 0.3, -hd + 0.1, hd - 0.1, W0, 0.72, { t: 'roomBasalt', c: '#8d8a86' }, MATTE); pbox(-hw, hw, 0.3, 0.33, -hd + 0.1, hd - 0.1, '#5b6063', 1, null, METAL);
  pbox(-2.6, 0.2, 0.33, 0.62, zc - 0.22, zc + 0.22, B, 1, null, SATIN); pbox(-1.4, 0.95, 0.62, 0.72, zc - 0.17, zc + 0.17, B, 1.1, null, SATIN); for (let i = 0; i < 5; i++) { const x = -2.4 + i * 0.6; pbox(x - 0.02, x + 0.02, 0.33, 0.62, zc - 0.25, zc + 0.25, B, 1.15, null, SATIN); }
  bolts(c, [-2.5, 0.345, zc + 0.28], [0.1, 0.345, zc + 0.28], 9, [0, 1, 0], 0.02);
  // the cylinder, lagged in mahogany strip and banded in brass, its chest on top and its drain cocks underneath
  spool(c, 'x', zc, cy, [[E.cyl[0], 0], [E.cyl[0], 0.31], [E.cyl[0] + 0.08, 0.31], [E.cyl[0] + 0.08, 0.27]], B, { n: 26, surf: SATIN }); spool(c, 'x', zc, cy, [[E.cyl[0] + 0.08, 0.275], [E.cyl[1] - 0.08, 0.275]], ['#5e3522', '#6b3e28', '#573020'], { n: 27, surf: SATIN }); spool(c, 'x', zc, cy, [[E.cyl[1] - 0.08, 0.27], [E.cyl[1] - 0.08, 0.31], [E.cyl[1], 0.31], [E.cyl[1], 0.1], [E.cyl[1] + 0.12, 0.1], [E.cyl[1] + 0.12, 0]], B, { n: 26, surf: SATIN });
  for (const x of [E.cyl[0] + 0.2, (E.cyl[0] + E.cyl[1]) / 2, E.cyl[1] - 0.2]) spool(c, 'x', zc, cy, [[x - 0.022, 0.28], [x - 0.02, 0.288], [x + 0.02, 0.288], [x + 0.022, 0.28]], BRASS, { n: 26 });
  for (const s of [E.cyl[0], E.cyl[1]]) for (let i = 0; i < 12; i++) { const g = i / 12 * TAU, d = s < -2 ? -1 : 1; rod([s, cy + Math.sin(g) * 0.285, zc + Math.cos(g) * 0.285], [s + d * 0.02, cy + Math.sin(g) * 0.285, zc + Math.cos(g) * 0.285], 0.014, STEEL, 1.2, METAL, 6); }
  pbox(E.cyl[0] + 0.12, E.cyl[1] - 0.12, 0.5, cy - 0.26, zc - 0.14, zc + 0.14, B, 0.95, null, SATIN); pbox(E.cyl[0] + 0.2, E.cyl[1] - 0.2, cy + 0.22, cy + 0.44, zc - 0.16, zc + 0.16, B, 1.05, null, SATIN); bolts(c, [E.cyl[0] + 0.24, cy + 0.44, zc + 0.12], [E.cyl[1] - 0.24, cy + 0.44, zc + 0.12], 6, [0, 1, 0], 0.014, BRASS);
  { const x = (E.cyl[0] + E.cyl[1]) / 2; lat(x, zc, [[0.09, cy + 0.44], [0.09, cy + 0.62], [0.12, cy + 0.64], [0.12, cy + 0.68], [0.085, cy + 0.7], [0.085, p.h]], CANVAS, 1, 16, CLOTH); rod([x, cy + 0.56, zc + 0.08], [x, cy + 0.56, zc + 0.3], 0.018, STEEL); wheel(c, [x, cy + 0.56, zc + 0.32], 'z', 0.16, RED, 5); }
  for (const x of [E.cyl[0] + 0.25, E.cyl[1] - 0.25]) { rod([x, cy - 0.27, zc + 0.1], [x, cy - 0.36, zc + 0.24], 0.012, COPPER); rod([x, 0.68, zc + 0.24], [x, 0.4, zc + 0.3], 0.01, COPPER); }
  // the guides the crosshead runs in, the bearings, and the oil going to every one of them by its own little pipe
  for (const y of [cy - 0.13, cy + 0.13]) pbox(E.cyl[1] + 0.1, -0.35, y - 0.025, y + 0.025, zc - 0.08, zc + 0.08, STEEL, 1.15, null, METAL); for (const x of [E.cyl[1] + 0.12, -0.38]) pbox(x - 0.03, x + 0.03, 0.62, cy + 0.17, zc - 0.11, zc + 0.11, B, 1, null, SATIN);
  for (const z of [zc - 0.24, zc + 0.3]) { pbox(cx - 0.17, cx + 0.17, 0.33, cy - 0.1, z - 0.07, z + 0.07, B, 1, null, SATIN); pbox(cx - 0.13, cx + 0.13, cy - 0.1, cy + 0.12, z - 0.075, z + 0.075, BRASS, 0.95, null, METAL); lat(cx, z, [[0.02, cy + 0.12], [0.02, cy + 0.16], [0.045, cy + 0.17], [0.045, cy + 0.27], [0, cy + 0.28]], BRASS, 1.1, 12); tube([[cx, cy + 0.2, z + 0.04], [cx - 0.3, cy + 0.42, z + 0.06], [-0.9, cy + 0.42, z + 0.06]], 0.006, COPPER, 1.2, METAL, 5); }
  rod([cx, cy, E.fly.z0 - 0.12], [cx, cy, zc + 0.42], 0.062, STEEL, 1.1, METAL, 14);
  // the rim, in its pit, and the rail to keep you out of it
  { const F = E.fly; spool(c, 'z', cx, cy, [[F.z0, F.r - 0.12], [F.z0, F.r], [F.z1, F.r], [F.z1, F.r - 0.12], [F.z0, F.r - 0.12]], '#3b4640', { n: 44, surf: SATIN, k: 1.05 }); }
  for (const x of [cx - 1.18, cx, cx + 1.18]) { rod([x, 0.33, hd - 0.12], [x, 1.02, hd - 0.12], 0.02, BRASS); K.ball(...c.P(x, 0, hd - 0.12).slice(0, 2), 1.04, 0.032, BRASS, 1.15, 10, METAL); } for (const y of [0.66, 0.98]) rod([cx - 1.18, y, hd - 0.12], [cx + 1.18, y, hd - 0.12], 0.014, BRASS, 1.1);
  // the governor's pillar (its arms and balls are live)
  { const [x, y, z] = E.gov; lat(x, z, [[0.08, 0.72], [0.05, 0.8], [0.04, y - 0.3], [0.055, y - 0.28], [0, y - 0.28]], B, 1.1, 14, SATIN); }
  // the dynamo, open at the ends the way they were before anybody was sued: field coils, commutator, brushes, terminals
  { const D = E.dyn, x = D.x, y = D.y; pbox(x - 0.62, x + 0.62, 0.33, 0.44, -0.62, 0.62, '#2f3437', 1.1, null, SATIN); for (const e of [-1, 1]) { pbox(x + e * 0.52 - 0.09, x + e * 0.52 + 0.09, 0.44, y + 0.46, -0.3, 0.3, '#2f3437', 1, null, SATIN); pbox(x + e * 0.36 - 0.1, x + e * 0.36 + 0.1, y - 0.2, y + 0.2, -0.34, 0.34, COPPER, 0.7, null, SATIN); for (let i = 0; i < 6; i++) pbox(x + e * 0.36 - 0.104, x + e * 0.36 + 0.104, y - 0.2 + i * 0.07, y - 0.17 + i * 0.07, -0.346, 0.346, COPPER, 1.05, null, METAL); }
    pbox(x - 0.62, x + 0.62, y + 0.4, y + 0.52, -0.3, 0.3, '#2f3437', 1.1, null, SATIN); spool(c, 'z', x, y, [[-0.4, 0.05], [-0.38, D.r - 0.05], [0.36, D.r - 0.05], [0.38, 0.12], [0.38, 0.14], [0.56, 0.14], [0.57, 0.05]], ['#54402c', '#8a5a34'], { n: 32 }); for (const e of [-1, 1]) { pbox(x + e * 0.17 - 0.03, x + e * 0.17 + 0.03, y - 0.05, y + 0.05, 0.42, 0.52, BRASS, 1.1, null, METAL); sag(c, [x + e * 0.17, y + 0.05, 0.47], [x + e * 0.4, y + 0.56, 0.24], 0.03, 0.012, '#7c3a30', 6); }
    spool(c, 'z', x, y, [[E.fly.z0 - 0.02, 0.05], [E.fly.z0 - 0.02, 0.24], [E.fly.z1 + 0.02, 0.24], [E.fly.z1 + 0.02, 0.05]], '#6b4a30', { n: 26, surf: SATIN }); rod([x, y, -0.62], [x, y, 0.64], 0.045, STEEL, 1.1); for (const z of [-0.58, 0.6]) pbox(x - 0.09, x + 0.09, 0.44, y + 0.06, z - 0.05, z + 0.05, '#2f3437', 1.1, null, SATIN);
    pbox(x - 0.3, x + 0.3, y + 0.52, y + 0.56, -0.2, 0.26, '#1b1c1d', 1, null, GLOSS); for (const e of [-0.2, 0.2]) { lat(x + e, 0.06, [[0.025, y + 0.56], [0.025, y + 0.62], [0, y + 0.62]], BRASS, 1.1, 10); tube([[x + e, y + 0.6, 0.06], [x + e, y + 0.9, -0.1], [x + e, p.h + 0.3, -hd]], 0.024, RUBBER, 1, SATIN, 7); }
    if (on) { lat(x, 0.2, [[0, y + 0.56], [0.03, y + 0.57], [0.034, y + 0.6], [0.014, y + 0.65], [0, y + 0.66]], '#ffb45a', 2, 10, 40); fit(x, y + 0.64, 0.24, { k: 0.4, r: 0.5, shape: 'globe', tint: WARM }); } }
  // the belt between them
  { const F = E.fly, D = E.dyn, z0 = F.z0 + 0.05, z1 = F.z1 - 0.05, dx = D.x - cx, dy = D.y - cy, L = Math.hypot(dx, dy), a0 = Math.atan2(dy, dx), b = Math.acos((F.r - 0.24) / L), at = (x, y, r, g) => [x + Math.cos(g) * r, y + Math.sin(g) * r];
    for (const s of [-1, 1]) { const g = a0 + s * b, a = at(cx, cy, F.r + 0.008, g), e = at(D.x, D.y, 0.248, g); c.face([[...a, z0], [...a, z1], [...e, z1], [...e, z0]], [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2 - s * 3, 0], '#4c3524', 1.05, SATIN); c.face([[...a, z0], [...a, z1], [...e, z1], [...e, z0]].map(([x, y, z]) => [x, y - s * 0.008, z]), [(a[0] + e[0]) / 2, (a[1] + e[1]) / 2 + s * 3, 0], '#4c3524', 0.8, SATIN); }
    const wrap = (x, y, r, g0, g1, n) => { for (let i = 0; i < n; i++) { const q = at(x, y, r, g0 + (g1 - g0) * i / n), w = at(x, y, r, g0 + (g1 - g0) * (i + 1) / n); c.face([[...q, z0], [...q, z1], [...w, z1], [...w, z0]], [x, y, (z0 + z1) / 2], '#4c3524', 1, SATIN); } }; wrap(cx, cy, F.r + 0.008, a0 + b, a0 + TAU - b, 30); wrap(D.x, D.y, 0.248, a0 - b, a0 + b, 12); }
  tin(c, -2.8, 0.33, hd - 0.3, 0.07, 0.16, '#6a5a3c'); lat(-2.62, hd - 0.28, [[0.055, 0.33], [0.05, 0.43], [0.012, 0.5], [0.008, 0.56], [0, 0.56]], BRASS, 1, 14); tube([[-2.62, 0.55, hd - 0.28], [-2.5, 0.64, hd - 0.26]], 0.007, BRASS, 1.1, METAL, 5);
  if (p.label) plateOf(c, p.label, (E.cyl[0] + E.cyl[1]) / 2, cy + 0.33, zc + 0.168, 0.05);
}
function steamdrum(c) {
  const { p, pbox, lat, rod, tube, hw, hd, h } = c, y = h * 0.62, r = Math.min(0.5, hd - 0.08);
  for (const x of [-hw + 0.3, hw - 0.3]) { pbox(x - 0.12, x + 0.12, 0, y - r * 0.6, -r * 0.8, r * 0.8, W0, 0.7, { t: 'roomBasalt', c: '#8d8a86' }, MATTE); pbox(x - 0.1, x + 0.1, y - r * 0.72, y - r * 0.5, -r * 0.7, r * 0.7, IRON, 1, null, METAL); }
  spool(c, 'x', 0, y, [[-hw, 0], [-hw + 0.02, r * 0.6], [-hw + 0.12, r * 0.94], [-hw + 0.2, r], [hw - 0.2, r], [hw - 0.12, r * 0.94], [hw - 0.02, r * 0.6], [hw, 0]], W0, { n: 30, tex: plateTex('#6f767a') });
  for (const x of [-hw + 0.22, -hw * 0.33, hw * 0.33, hw - 0.22]) { spool(c, 'x', 0, y, [[x - 0.05, r + 0.001], [x - 0.05, r + 0.012], [x + 0.05, r + 0.012], [x + 0.05, r + 0.001]], '#565d61', { n: 30 }); for (let i = 0; i < 16; i++) for (const q of [-0.03, 0.03]) { const g = (i / 16) * TAU; K3(c, x + q, y + Math.sin(g) * (r + 0.012), Math.cos(g) * (r + 0.012), g); } }
  // two safety valves with their weights, the gauge glass, the main out of the top and the rock's heat in at the back
  for (const x of [-0.35, 0.35]) { lat(x, 0, [[0.07, y + r - 0.02], [0.07, y + r + 0.12], [0.04, y + r + 0.14], [0.05, y + r + 0.24], [0, y + r + 0.26]], BRASS, 1, 14); rod([x - 0.02, y + r + 0.2, 0.04], [x + 0.36 * Math.sign(x), y + r + 0.2, 0.04], 0.012, STEEL); lat(x + 0.33 * Math.sign(x), 0.04, [[0, y + r + 0.05], [0.06, y + r + 0.05], [0.06, y + r + 0.16], [0, y + r + 0.16]], IRON, 1, 14, SATIN); }
  lat(0, 0, [[0.13, y + r - 0.02], [0.13, y + r + 0.06], [0.1, y + r + 0.08], [0.1, h + 0.6]], CANVAS, 1, 16, CLOTH);
  { const x = hw * 0.62, z = r + 0.05; for (const q of [-0.2, 0.2]) pbox(x - 0.03, x + 0.03, y + q - 0.03, y + q + 0.03, r * 0.8, z + 0.03, BRASS, 1, null, METAL); c.glass(x, z, [[0.012, y - 0.18], [0.012, y + 0.18]], 8); lat(x, z, [[0.007, y - 0.18], [0.007, y + 0.04], [0, y + 0.04]], '#9fc4d0', 1.1, 8, GLOSS); }
  dial(c.K, null, c, -hw * 0.6, y + 0.06, r + 0.04, 0.12, 0.66); dial(c.K, null, c, 0, y + 0.06, r + 0.04, 0.09, 0.5); for (const x of [-hw * 0.6, 0]) pbox(x - 0.03, x + 0.03, y + 0.03, y + 0.09, r * 0.9, r + 0.02, BRASS, 0.8, null, METAL);
  for (let i = 0; i < 6; i++) { const x = -hw + 0.5 + i * (p.w - 1) / 5; tube([[x, y - r * 0.86, -0.1], [x, 0.36, -0.14], [x, 0.24, -hd * 0.6], [x, 0.24, -hd - 0.4]], 0.045, COPPER, 0.95, METAL, 9); }
  if (p.label) plateOf(c, p.label, -hw * 0.0, y - 0.2, r * 0.98 + 0.02, 0.05); void hash;
}
const K3 = (c, x, y, z, g) => c.rod([x, y, z], [x, y + Math.sin(g) * 0.012, z + Math.cos(g) * 0.012], 0.012, '#7d8488', 1.2, METAL, 5);
/** Where the big stop lever's hub is on a valve wall, for the one that's thrown (gl/works-live.js). */
export const STOP = Object.freeze({ x: 0, y: 1.28, z: 0.2, l: 0.62 });
const TAGS = ['TRAY', 'LAMPS', 'HALL', 'PENS', 'HEAT', 'BATH', 'MESS', 'LIFT', 'TOOLS', 'POST 1', 'POST 2', 'POST 3', 'POST 4', 'POST 5', 'POST 6', 'POST 7', 'DRAIN', 'BLOW', 'MAST', 'SPARE'];
function valvewall(c) {
  const { p, pbox, rod, tube, hw, hd, h, K, fit, on, letters } = c, n = Math.max(3, Math.round((p.w - 1.7) / 0.46)) & ~1, z = 0.02, back = -hd + 0.05;
  for (const x of [-hw + 0.05, -0.62, 0.62, hw - 0.05]) pbox(x - 0.035, x + 0.035, 0, h, back - 0.03, back + 0.03, IRON, 1, null, METAL); for (const y of [0.35, h - 0.06]) pbox(-hw, hw, y - 0.03, y + 0.03, back - 0.01, back + 0.05, IRON, 1.05, null, METAL);
  // three mains along the wall, and off them every branch in the place, each with its wheel and its name in brass
  for (const [y, r] of [[0.62, 0.075], [h - 0.28, 0.095]]) { spool(c, 'x', back + 0.12, y, [[-hw - 0.2, r], [hw + 0.2, r]], CANVAS, { n: 14, surf: CLOTH }); for (let i = 0; i <= 5; i++) { const x = -hw + 0.1 + i * (p.w - 0.2) / 5; spool(c, 'x', back + 0.12, y, [[x - 0.03, r + 0.002], [x - 0.03, r + 0.03], [x + 0.03, r + 0.03], [x + 0.03, r + 0.002]], STEEL, { n: 14 }); } }
  let k = 0;
  for (let i = 0; i < n; i++) {
    const side = i < n / 2 ? -1 : 1, j = i % (n / 2), x = side * (0.86 + j * (hw - 1.0) / Math.max(1, n / 2 - 1)), r = 0.028 + 0.016 * hash(i, 1), lag = hash(i, 5) > 0.6;
    tube([[x, h - 0.28, back + 0.12], [x, h - 0.4, z], [x, 0.8, z], [x, 0.62, back + 0.12]], r, lag ? CANVAS : i % 3 ? COPPER : STEEL, 1, lag ? CLOTH : METAL, 10);
    for (const y of i % 2 ? [1.02, 1.62] : [1.3, 1.92]) { if (y > h - 0.5) continue; spool2(c, x, y, z, r); rod([x, y, z], [x, y, z + 0.15], 0.012, STEEL, 1.1); wheel(c, [x, y, z + 0.16], 'z', 0.075 + 0.02 * hash(i, y), k % 7 === 3 ? BRASS : k % 5 === 1 ? GREEN : RED, 5); plateOf(c, TAGS[k % TAGS.length], x, y - 0.16, z + 0.05, 0.017); k++; }
  }
  // the stop: one big lever on a quadrant, in the middle, where anybody could reach it in the dark
  pbox(-0.52, 0.52, 0.62, h - 0.1, back + 0.05, z + 0.08, W0, 0.9, plateTex('#6d7478'), METAL); bolts(c, [-0.47, 0.7, z + 0.08], [-0.47, h - 0.18, z + 0.08], 9, [0, 0, 1], 0.014); bolts(c, [0.47, 0.7, z + 0.08], [0.47, h - 0.18, z + 0.08], 9, [0, 0, 1], 0.014);
  { const S = STOP; for (let i = 0; i < 18; i++) { const g0 = -0.35 + i * 0.13, a = (g, r) => [Math.cos(g) * r, S.y + Math.sin(g) * r, z + 0.092]; c.K.quad(K.solid, [a(g0, 0.42), a(g0 + 0.13, 0.42), a(g0 + 0.13, 0.48), a(g0, 0.48)].map((q) => c.P(...q)), c.N(0, 0, 1), K.C(i % 2 ? '#c9a13a' : '#1c1c1c', 1), SATIN, null, false, true); } spool(c, 'z', 0, S.y, [[z + 0.08, 0.1], [z + 0.14, 0.1], [z + 0.15, 0.06], [z + 0.151, 0]], IRON, { n: 18 }); }
  dial(K, null, c, -0.27, h - 0.36, z + 0.11, 0.13, 0.68); dial(K, null, c, 0.27, h - 0.36, z + 0.11, 0.13, 0.57); letters('steam', -0.27, h - 0.55, z + 0.082, 0.028, '#d8cfb6'); letters('tray', 0.27, h - 0.55, z + 0.082, 0.028, '#d8cfb6');
  letters(p.label || 'stop', 0, 0.78, z + 0.083, 0.06, '#c9a13a'); void on; void fit; void SATIN; void COPPER;
}
const spool2 = (c, x, y, z, r) => { c.lat(x, z, [[r * 1.7, y - 0.06], [r * 1.7, y - 0.045], [r * 1.35, y - 0.04], [r * 1.5, y], [r * 1.35, y + 0.04], [r * 1.7, y + 0.045], [r * 1.7, y + 0.06], [r, y + 0.06]], BRASS, 0.95, 12, METAL); };

// ── the glass in front of it ──
// An iron frame against the rock with panes a hand thick in part of it: `look.dress` 'half' leaves the near end open.
function lavaglass(c) {
  const { p, pbox, hw, hd, h, K, rod } = c, n = Math.max(2, Math.round(p.w / 0.95)), W = p.w / n, open = p.dress === 'half' ? 2 : 0, z = 0;
  for (let i = 0; i <= n; i++) { const x = -hw + i * W; pbox(x - 0.045, x + 0.045, 0, h, z - hd, z + hd, W0, 0.9, plateTex('#6d6560'), METAL); bolts(c, [x, 0.2, z + hd], [x, h - 0.2, z + hd], 9, [0, 0, 1], 0.016); }
  for (const [y0, y1] of [[0, 0.46], [h - 0.14, h]]) { pbox(-hw - 0.05, hw + 0.05, y0, y1, z - hd * 0.8, z + hd * 0.8, W0, 0.85, plateTex('#6d6560'), METAL); }
  for (let i = 0; i < n; i++) {
    const x0 = -hw + i * W + 0.045, x1 = x0 + W - 0.09; if (i < open) { for (const y of [0.78, 1.08]) rod([x0, y, z], [x1, y, z], 0.022, STEEL, 1); continue; }
    for (const q of [z - 0.035, z + 0.035]) K.quad(K.glass, [[x0, 0.46, q], [x1, 0.46, q], [x1, h - 0.14, q], [x0, h - 0.14, q]].map((s) => c.P(...s)), c.N(0, 0, 1), [0.62, 0.4, 0.26], GLOSS, null, true);
    for (const [a, b] of [[x0, x0 + 0.03], [x1 - 0.03, x1]]) pbox(a, b, 0.46, h - 0.14, z - 0.05, z + 0.05, BRASS, 0.7, null, METAL); for (const y of [0.46, h - 0.17]) pbox(x0, x1, y, y + 0.03, z - 0.05, z + 0.05, BRASS, 0.7, null, METAL);
  }
  rod([-hw, 1.0, z + hd + 0.22], [hw, 1.0, z + hd + 0.22], 0.024, BRASS, 1, METAL, 10); for (const x of [-hw + 0.06, 0, hw - 0.06]) { rod([x, 1.0, z + hd + 0.22], [x, 0.94, z + hd], 0.014, BRASS); rod([x, 0, z + hd + 0.22], [x, 1.0, z + hd + 0.22], 0.018, BRASS); }
  dial(K, null, c, hw - 0.0, 1.7, z + hd + 0.03, 0.09, 0.8); if (p.label) plateOf(c, p.label, -hw + W * open + W * 0.5, 0.27, z + hd * 0.8 + 0.006, 0.045); void disc;
}

export const STEAM_FORMS = Object.freeze({ steamengine, steamdrum, valvewall, lavaglass });
