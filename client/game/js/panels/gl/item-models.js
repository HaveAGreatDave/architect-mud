// ITEM MODELS: a small library of plain carried things, drawn into a ballpark-mesh batch so the Archideck studio
// (card-photo.js archiShoot, `subject.kind: 'item'`) can photograph them: the starter gear bag's reveal
// (panels/gearbag.js) shows each piece this way. A model is a generic shape (a bat, a helmet, a can), never a
// particular item: the server names the shape for an item, and an unknown shape falls back to a plain box.
//
// Metres, standing on the floor at the origin, front toward +z. Each builder returns the size the studio frames by:
// [half width, height, half depth, base].

//
// Beside the hand-written builders, a model can be a RECIPE (client/shared/item-recipe.js): the same primitive calls as
// data, written by the Item Forge from a description and baked from content/item_models/ into item-recipes.js.

import { grid, ellipsoid, cylinder, box, rod, lin, MAT } from './ballpark-mesh.js';
import { footballRing, footballRed } from '../../../../shared/football-helmet.js';
import { LEATHER_HELMET, leatherRim, leatherPoint, leatherOpen, leatherBrowTh } from '../../../../shared/leather-helmet.js';
import { RECIPE_MATS, recipeSize, validateRecipe } from '../../../../shared/item-recipe.js';
import { ITEM_RECIPES } from '../../../../shared/item-recipes.js';

const C = (h) => lin(h);
const TAU = Math.PI * 2;

// a turned shape up the y axis: `prof` [[y, r]] from the bottom
function turned(b, prof, col, mat, at = [0, 0, 0], segs = 18) {
  grid(b, prof.length, segs, (i, j) => {
    const [y, r] = prof[i], a = (j / segs) * TAU;
    return [at[0] + Math.sin(a) * r, at[1] + y, at[2] + Math.cos(a) * r];
  }, { col, mat, centre: [at[0], at[1] + prof[prof.length >> 1][0], at[2]] });
}

const MODELS = {
  // an aluminium bat stood on its knob, the barrel up
  bat(b) {
    turned(b, [[0, 0.001], [0.004, 0.026], [0.014, 0.026], [0.02, 0.014], [0.28, 0.0135]], C('#1c1c20'), MAT.MATTE);
    turned(b, [[0.28, 0.0135], [0.42, 0.016], [0.58, 0.03], [0.62, 0.0335], [0.82, 0.0335], [0.835, 0.03], [0.84, 0.001]], C('#c8ccd2'), MAT.METAL);
    // a band of paint round the barrel
    turned(b, [[0.66, 0.0338], [0.7, 0.0338]], C('#b8342a'), MAT.MATTE);
    return [0.04, 0.84, 0.04, 0];
  },
  // a football helmet: the figure's own (figure.js footballHelmet), a green shell with a red stripe over the crown
  // front to back (client/shared/football-helmet.js), open over the face, and the white cage anchored at its edge
  helmet(b) {
    const cx = 0, cy = 0.15, cz = 0, rx = 0.13, ry = 0.15, rz = 0.147, TH = Math.PI * 0.8, sm = 4, sn = 14, nv = 16;
    const at = (th, ph) => [cx + Math.sin(th) * Math.sin(ph) * rx, cy + Math.cos(th) * ry, cz + Math.sin(th) * Math.cos(ph) * rz];
    const mid = [cx, cy, cz], RED = C('#c43424'), GRN = C('#1f4a34'), BROWY = cy - 0.016 * ry / 0.14;
    const rings = []; for (let j = 0; j <= nv; j++) { const th = (j / nv) * TH; rings.push(footballRing(th, sm, sn).map((ph) => at(th, ph))); }
    const nu = 2 * sm + 2 * sn;
    // each column its own strip, red or green, less the quads over the face
    for (let k = 0; k < nu; k++) {
      const k1 = (k + 1) % nu, keep = [];
      for (let j = 0; j < nv; j++) {
        const q = [rings[j][k], rings[j][k1], rings[j + 1][k], rings[j + 1][k1]], m = [0, 1, 2].map((c) => (q[0][c] + q[1][c] + q[2][c] + q[3][c]) / 4);
        keep.push(!(m[1] < BROWY && m[2] > cz && Math.abs(Math.atan2(m[0], m[2] - cz)) < 0.62));
      }
      let j = 0;
      while (j < nv) {
        if (!keep[j]) { j++; continue; }
        let e = j; while (e < nv && keep[e]) e++;
        grid(b, e - j + 1, 2, (i, c) => rings[j + i][c ? k1 : k], { wrap: false, col: footballRed(k, sm, sn) ? RED : GRN, mat: MAT.MATTE, centre: mid });
        j = e;
      }
    }
    // the cage: posts on the shell at the opening's edge, bars swung forward round the face, three uprights
    const W = C('#e8e8ea'), PH = 0.68, FRONT = 1.22, bar = 0.006, yb = cy + Math.cos(TH) * ry + 0.008, yt = cy - 0.016 * ry / 0.14;
    const kOf = (y) => Math.sqrt(Math.max(0, 1 - ((y - cy) / ry) ** 2));
    const cage = (y, ph) => { const w = Math.cos((Math.min(1, Math.abs(ph) / PH) * Math.PI) / 2) ** 0.7, m = kOf(y) * 1.07 * (1 - w) + FRONT * w; return [cx + Math.sin(ph) * rx * m, y, cz + Math.cos(ph) * rz * m]; };
    const rod = (p, q) => {
      const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], L = Math.hypot(...d) / 2, yaw = Math.atan2(-d[2], d[0]) * 180 / Math.PI;
      const c = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
      if (Math.abs(d[1]) > Math.hypot(d[0], d[2])) box(b, c, [bar, L + bar, bar], 0, W, MAT.METAL);
      else box(b, c, [L + bar, bar, bar], yaw, W, MAT.METAL);
    };
    const line = (pts) => { for (let i = 1; i < pts.length; i++) rod(pts[i - 1], pts[i]); };
    const BARS = [yt - 0.014, yt - 0.056, yb];
    for (const y of BARS) { const p = []; for (let i = 0; i <= 10; i++) p.push(cage(y, -PH + (2 * PH * i) / 10)); line(p); }
    for (const s of [-1, 1]) { const p = []; for (let i = 0; i <= 4; i++) p.push(cage(yt + ((yb - yt) * i) / 4, s * PH)); line(p); }
    for (const ph of [-0.26, 0, 0.26]) line(BARS.map((y) => cage(y, ph)));
    return [0.15, 0.3, 0.19, 0];
  },
  // a credit chip, a card stood on its long edge and leant back
  chip(b) {
    box(b, [0, 0.03, 0], [0.043, 0.027, 0.0016], 0, C('#2a3a5a'), MAT.MATTE);
    box(b, [-0.02, 0.034, 0.0018], [0.007, 0.006, 0.0004], 0, C('#d8b040'), MAT.METAL);
    box(b, [0.008, 0.016, 0.0018], [0.028, 0.002, 0.0004], 0, C('#9ab0d0'), MAT.MATTE);
    return [0.045, 0.058, 0.01, 0];
  },
  // an old leather football helmet: the figure's own (figure.js leatherHelmet), white patchwork wedges from a button
  // on the crown (client/shared/leather-helmet.js), a padded roll round the face, dark stitching down every seam,
  // vent holes on the ear flaps and the chin strap hanging under them
  leatherhelmet(b) {
    // the shell's centre stood high enough that the chin strap hangs clear of the floor
    const cy = 0.165, H = { ...LEATHER_HELMET, c: [0, cy, 0], brow: LEATHER_HELMET.brow - LEATHER_HELMET.c[1] + cy };
    const per = 6, np = H.panels, nu = np * per, nv = 16, mid = H.c, W1 = C('#e2ddcd'), W2 = C('#cec5b0'), THREAD = C('#3a322c');
    const pt = (j, k) => { const ph = ((k % nu) / nu) * TAU; return leatherPoint((j / nv) * leatherRim(ph, H), ph, 1, H); };
    for (let k = 0; k < nu; k++) {
      const keep = [];
      for (let j = 0; j < nv; j++) { const q = [pt(j, k), pt(j, k + 1), pt(j + 1, k), pt(j + 1, k + 1)]; keep.push(!leatherOpen([0, 1, 2].map((c) => (q[0][c] + q[1][c] + q[2][c] + q[3][c]) / 4), H)); }
      const col = H.alt[Math.floor(k / per)] ? W2 : W1;
      let j = 0;
      while (j < nv) {
        if (!keep[j]) { j++; continue; }
        let e = j; while (e < nv && keep[e]) e++;
        grid(b, e - j + 1, 2, (i, c) => pt(j + i, k + c), { wrap: false, col, mat: MAT.LEATHER, centre: mid });
        j = e;
      }
    }
    ellipsoid(b, leatherPoint(0, 0, 1, H), [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0.013, 0.006, 0.013], 5, 10, W1, MAT.LEATHER);
    const line = (pts, r, col) => { for (let i = 1; i < pts.length; i++) rod(b, pts[i - 1], pts[i], r, col, MAT.LEATHER); };
    // the roll round the face and the piping round the rest of the rim
    const thB = leatherBrowTh(H), F = H.face, roll = [], pipe = [];
    for (let i = 0; i <= 4; i++) { const r = leatherRim(-F, H); roll.push(leatherPoint(r + (thB - r) * (i / 4), -F, 1.03, H)); }
    for (let i = 1; i < 12; i++) roll.push(leatherPoint(thB, -F + (2 * F * i) / 12, 1.035, H));
    for (let i = 0; i <= 4; i++) { const r = leatherRim(F, H); roll.push(leatherPoint(thB + (r - thB) * (i / 4), F, 1.03, H)); }
    line(roll, 0.008, W2);
    for (let i = 0; i <= 30; i++) { const ph = F + ((TAU - 2 * F) * i) / 30; pipe.push(leatherPoint(leatherRim(ph, H) * 0.995, ph, 1.01, H)); }
    line(pipe, 0.004, W1);
    // the stitching down every seam, broken at the face
    for (let s = 0; s < np; s++) {
      const ph = (s / np) * TAU, R = leatherRim(ph, H), run = [];
      for (let i = 1; i <= 10; i++) { const p = leatherPoint((i / 10) * R * 0.99, ph, 1.012, H); if (leatherOpen(p, H)) break; run.push(p); }
      line(run, 0.0017, THREAD);
    }
    // the vent holes, and the chin strap from the foot of each flap
    for (const sd of [-1, 1]) {
      const ph = (sd * Math.PI) / 2, R = leatherRim(ph, H);
      for (const [dt, dp] of [[-0.06, 0], [0.04, -0.1], [0.04, 0.1]]) ellipsoid(b, leatherPoint(R * 0.86 + dt, ph + sd * dp, 1.012, H), [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0.0034, 0.0034, 0.0034], 4, 6, THREAD, MAT.MATTE);
    }
    const R2 = leatherRim(Math.PI / 2, H), fx = Math.sin(R2) * H.r[0], fy = H.c[1] + Math.cos(R2) * H.r[1];
    line([[-fx, fy + 0.004, 0.004], [-0.06, fy - 0.024, 0.044], [-0.03, fy - 0.042, 0.08], [0, fy - 0.046, 0.088], [0.03, fy - 0.042, 0.08], [0.06, fy - 0.024, 0.044], [fx, fy + 0.004, 0.004]], 0.0035, C('#4a3a2e'));
    return [0.14, cy + H.r[1] + 0.01, 0.15, 0];
  },
  // vacuum rations, foil bricks in a stack
  ration(b) {
    for (let i = 0; i < 3; i++) box(b, [0.006 * (i % 2 ? 1 : -1), 0.021 + i * 0.042, 0], [0.07, 0.02, 0.045], i * 9 - 9, C(i % 2 ? '#a8acb0' : '#b8bcc0'), MAT.METAL);
    return [0.08, 0.126, 0.06, 0];
  },
  // a canteen: a flat round bottle, its cap and a strap ring
  canteen(b) {
    ellipsoid(b, [0, 0.11, 0], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0.1, 0.11, 0.045], 12, 20, C('#4a5a3a'), MAT.MATTE);
    cylinder(b, [0, 0.21, 0], 0.03, 0.018, C('#2a2a2c'), MAT.MATTE);
    turned(b, [[0.24, 0.02], [0.245, 0.001]], C('#2a2a2c'), MAT.MATTE);
    return [0.1, 0.245, 0.05, 0];
  },
  // a soft pouch with a spout
  pouch(b) {
    ellipsoid(b, [0, 0.08, 0], [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0.065, 0.08, 0.022], 10, 18, C('#e8e2d0'), MAT.MATTE);
    box(b, [0, 0.08, 0.021], [0.04, 0.03, 0.002], 0, C('#3a8a5a'), MAT.MATTE);
    cylinder(b, [0, 0.155, 0], 0.025, 0.011, C('#d84a2a'), MAT.MATTE);
    return [0.07, 0.18, 0.03, 0];
  },
  // a drinks can
  can(b) {
    turned(b, [[0, 0.028], [0.008, 0.033], [0.11, 0.033], [0.12, 0.027], [0.121, 0.001]], C('#3ac83a'), MAT.MATTE);
    turned(b, [[0.112, 0.0315], [0.118, 0.028]], C('#c8ccd0'), MAT.METAL);
    turned(b, [[0.04, 0.0333], [0.07, 0.0333]], C('#1a1a20'), MAT.MATTE);
    return [0.034, 0.121, 0.034, 0];
  },
  box(b) {
    box(b, [0, 0.06, 0], [0.08, 0.06, 0.06], 0, C('#8a7a5a'), MAT.MATTE);
    return [0.08, 0.12, 0.06, 0];
  },
};

export const ITEM_MODELS = [...Object.keys(MODELS), ...Object.keys(ITEM_RECIPES).filter((id) => !MODELS[id])];

/** Draw a recipe's parts into batch `b`; returns the size the studio frames by. */
export function buildRecipe(b, recipe) {
  for (const p of recipe.parts) {
    const col = C(p.col), mat = RECIPE_MATS[p.mat] ?? MAT.MATTE;
    if (p.op === 'turned') turned(b, p.profile, col, mat, p.at || [0, 0, 0]);
    else if (p.op === 'box') box(b, p.c, p.hs, p.yaw || 0, col, mat);
    else if (p.op === 'cylinder') cylinder(b, p.base, p.h, p.r, col, mat);
    else if (p.op === 'ellipsoid') ellipsoid(b, p.c, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], p.r, 10, 18, col, mat);
    else if (p.op === 'rod') rod(b, p.a, p.b, p.r, col, mat);
  }
  return recipeSize(recipe);
}

/**
 * Draw an item model into batch `b`: a hand-written shape by name, a baked recipe by id, or a recipe object (the
 * Item Forge's preview). Returns [half width, height, half depth, base]; anything unknown or invalid is a plain box.
 */
export function buildItemModel(b, name) {
  if (name && typeof name === 'object') return validateRecipe(name).errors.length ? MODELS.box(b) : buildRecipe(b, name);
  if (MODELS[name]) return MODELS[name](b);
  if (ITEM_RECIPES[name]) return buildRecipe(b, ITEM_RECIPES[name]);
  return MODELS.box(b);
}
