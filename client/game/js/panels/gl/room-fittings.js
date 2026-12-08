// GLASS 2 · THE ROOM STAGE'S FITTINGS. What a flat is fitted with and what stands in it beyond the
// nine archetypes room-mesh.js started with: wardrobes and wall cabinets, kitchen runs and bathroom
// ware, a set's deck, a table, the things that stand on a worktop. Pure: batches, no GL.
//
// Each form is drawn in its piece's own frame (room-kit.js `frame`): x across it, z out of its front,
// y up off the floor. `c` is the context drawPiece hands over: the frame `F`, the piece `p`, a seeded
// `r`, the palette and the small helpers. A form here must fit inside p.w × p.d × p.h, because that's
// the footprint the walker collides with and placeSpot reserves.
//
// ⚠ THE LOOK COMES FROM DATA, NEVER FROM A NAME (home-stage.md rule 3). `c.fine` is the room's finish
// and `p.form` the row's flags; nothing here knows a wardrobe is called "Polaris".

import { MAT } from './ballpark-mesh.js';
// A one-way pane's uv starts here (gl/room-renderer.js and gl/interiors.js read it): a two-way mirror, silvered from the side its
// normal faces and smoked glass from behind. Past the 100 of a pane to the weather and the 300 of a doorway's shutter.
export const ONE_WAY_UV = 400;
import { HUNG_AT, LACQUER_BODY } from '../../../../shared/room-layout.js';
import { drawLab, glassLathe, liquidLathe, fillOf } from './lab-mesh.js';
import { OFFICE_FORMS } from './room-office.js';
import { SHOP_FORMS, shopGoods } from './room-shop.js';
import { TATTOO_FORMS } from './room-tattoo.js';
import { saloonBar, saloonBackBar, SALOON_FORMS } from './room-saloon.js';
import { CLUB_FORMS, cherryBar } from './room-club.js';

const { GLOSS, METAL, LEATHER, SATIN, CLOTH, MATTE } = MAT;
// A sheet of flame: gl/room-renderer.js burns it and it's on no switch. No MAT code is 43.
const FIRE = 43;
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];

// A fire's dial, on a face that looks out along the piece's z: a black plate with a chamfered edge
// and a blue hairline, a raised collar, and the face itself, which gl/room-sky.js paints from the dial
// (FIRE, sheet 9): a ring of lit segments up to where it's set and a knurled knob whose lit pointer
// turns with it. So the knob moves the moment the setting does, with no rebuild. Its place goes on
// K.dials, in the world, which is what panels/room-stage.js reads to know a click or a scroll was on it.
// (x, y) is its middle on the face at z, and s its size, 1 for a plate 20 cm across.
export function fireDial(K, F, id, x, y, z, s = 1) {
  const { P, N, pbox } = F, pl = 0.1 * s, kr = 0.068 * s, z1 = z + 0.01, z2 = z1 + 0.022 * s;
  pbox(x - pl, x + pl, y - pl, y + pl, z, z1 - 0.003, '#141518', 1, null, METAL);
  pbox(x - pl + 0.006, x + pl - 0.006, y - pl + 0.006, y + pl - 0.006, z1 - 0.003, z1, '#1c1e22', 1, null, SATIN);
  // the hairline round the plate, lit by the fire's own colour
  for (const q of [[-1, 1, -1, -0.97], [-1, 1, 0.97, 1], [-1, -0.97, -1, 1], [0.97, 1, -1, 1]]) pbox(x + q[0] * (pl - 0.01), x + q[1] * (pl - 0.01), y + q[2] * (pl - 0.01), y + q[3] * (pl - 0.01), z1, z1 + 0.0015, '#3a8cff', 1, null, MATTE);
  // the collar: 24 sides, a step out to the bezel and up to the face
  const n = 24, at = (i, r, zz) => P(x + Math.cos(i * 2 * Math.PI / n) * r, y + Math.sin(i * 2 * Math.PI / n) * r, zz);
  for (let i = 0; i < n; i++) {
    const am = (i + 0.5) * 2 * Math.PI / n, nn = N(Math.cos(am), Math.sin(am), 0);
    K.quad(K.solid, [at(i, kr * 1.08, z1), at(i + 1, kr * 1.08, z1), at(i + 1, kr * 1.08, z2 - 0.004 * s), at(i, kr * 1.08, z2 - 0.004 * s)], nn, K.C('#1e2024', 1), METAL);
    K.quad(K.solid, [at(i, kr * 1.08, z2 - 0.004 * s), at(i + 1, kr * 1.08, z2 - 0.004 * s), at(i + 1, kr, z2), at(i, kr, z2)], N(Math.cos(am) * 0.6, Math.sin(am) * 0.6, 0.8), K.C('#3a3d43', 1), METAL);
  }
  // the face, painted by the shader
  K.quad(K.glass, [P(x - kr, y - kr, z2), P(x + kr, y - kr, z2), P(x + kr, y + kr, z2), P(x - kr, y + kr, z2)], N(0, 0, 1), [1, 1, 1], FIRE, [[18, 0], [19, 0], [19, 1], [18, 1]], true);
  (K.dials ||= []).push({ id, at: K.L.world(...P(x, y, z2)), r: pl });
}

// the stone a fine flat's worktops and bathrooms are cut from
export const STONE = { t: 'roomStone', c: '#9a9c9e' };
const BLACK = '#17181b';
// A bar of soap where it was left: a rounded slab, worn down from new by `i` (each one used a different amount), a
// thin glaze of wet on top, and a smear of scum under it. Its colour off `i`: carbolic red, plain white, cheap green.
function soapBar(c, x, y, z, i = 0) {
  const { pbox } = c.F, wear = [1, 0.8, 0.62, 0.9, 0.7, 0.55][i % 6], w = 0.09 * wear, d = 0.055 * Math.sqrt(wear), h = 0.026 * wear;
  const hex = ['#b8463a', '#e8e4d8', '#9ab08a', '#e8e4d8', '#c8bc9a', '#b8463a'][i % 6];
  pbox(x - w / 2 - 0.01, x + w / 2 + 0.01, y + 0.0005, y + 0.0015, z - d / 2 - 0.008, z + d / 2 + 0.008, '#d8d2bc', 0.85, null, SATIN);
  pbox(x - w / 2, x + w / 2, y + 0.0015, y + h * 0.75, z - d / 2, z + d / 2, hex, 0.95, null, SATIN);
  pbox(x - w / 2 + 0.006, x + w / 2 - 0.006, y + h * 0.75, y + h, z - d / 2 + 0.006, z + d / 2 - 0.006, hex, 1.05, null, GLOSS);
}
// the brass of a spa en-suite's fittings (room-layout.js ANNEX_DRESSES), the Solenne's gold
const BRASS = '#b8913e';
// A MIRROR: a face gl/room-renderer.js draws the room into, through the glass, from wherever you're standing (its mirror
// pass). No MAT code is 48. Its colour is the silvering's tint.
export const MIRROR = 48;
// A pane of mirror on a piece's front at depth z, facing out of it: one flat face, unbaked, so the renderer finds
// its plane exactly. A mirror's glass is never quite white: a touch of green and a little light lost.
export function mirrorPane(c, x0, x1, y0, y1, z) {
  const { P, N } = c.F;
  c.K.quad(c.K.solid, [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)], N(0, 0, 1), [0.86, 0.9, 0.88], MIRROR, null, true);
}
// whether a piece stands in a spa en-suite, where its metal is brass
const spaOf = (c) => !!c.p.annex && c.L?.spec?.annex?.dress === 'spa';

// A hollow in a block: four walls round a floor set down into it, so a bath or a basin has an inside.
// `top` is the rim, `floor` the bottom of the hollow, `rim` how thick the walls are.
function hollow(c, x0, x1, z0, z1, top, floor, rim, mat, inner, k = 1, surf = GLOSS) {
  const { pbox } = c.F, tex = typeof mat === 'object' ? mat : null, hex = tex ? '#ffffff' : mat;
  pbox(x0, x0 + rim, floor, top, z0, z1, hex, k, tex, surf);
  pbox(x1 - rim, x1, floor, top, z0, z1, hex, k, tex, surf);
  pbox(x0 + rim, x1 - rim, floor, top, z0, z0 + rim, hex, k, tex, surf);
  pbox(x0 + rim, x1 - rim, floor, top, z1 - rim, z1, hex, k, tex, surf);
  pbox(x0 + rim, x1 - rim, floor - 0.02, floor, z0 + rim, z1 - rim, inner, k * 0.92, null, surf);
}

// A tap: a pillar, an arched spout and a lever. `x, z` is the pillar on a surface at `y`, and it
// reaches `reach` toward the front of the piece.
function tap(c, x, y, z, reach = 0.16, hex = '#c8ccd0') {
  const { P } = c.F;
  c.lat(x, z, [[0.022, y], [0.016, y + 0.02], [0.012, y + 0.04], [0.012, y + 0.18]], hex, 1.05, 10, METAL);
  c.rod(P(x, y + 0.18, z), P(x, y + 0.26, z + reach * 0.35), 0.011, hex, 1.05);
  c.rod(P(x, y + 0.26, z + reach * 0.35), P(x, y + 0.25, z + reach * 0.75), 0.011, hex, 1.05);
  c.rod(P(x, y + 0.25, z + reach * 0.75), P(x, y + 0.19, z + reach), 0.011, hex, 1.05);
  c.rod(P(x, y + 0.09, z), P(x + 0.07, y + 0.13, z - 0.01), 0.007, hex, 1.05);
}

// How good a kitchen is, 0 to 3: a fine flat's is 3; otherwise the piece's wear, which comes from
// what it cost, sets it. 0 is a slum flat's: doors hanging off, one gone, the laminate peeling. 1 is a
// cheap let's flat doors and plastic knobs; 2 a decent one's framed doors, drawers and a wooden top.
export const kitchenGrade = (c) => c.fine ? 3 : (c.wear ?? 0.3) >= 0.6 ? 0 : (c.wear ?? 0.3) >= 0.35 ? 1 : 2;
// the ink the fittings draw their own edges in: the line round a door, under a worktop's lip, round a
// sink. A run against a wall has no silhouette for the hull ink (gl/ink.js) to find, so it draws its own.
const INK = '#0c0b0d';

// Base units along a run with a worktop: a plinth, door fronts, a slab, each the kitchen's grade.
// `doors` is how many fronts; `hole` ([x0, x1, z0, z1]) is cut out of the worktop for a sink, and the
// carcass stops short under it so the bowl can go down. Returns the top.
export function baseRun(c, y1, opts = {}) {
  const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, g = opts.grade ?? kitchenGrade(c);
  const n = opts.doors || Math.max(1, Math.round(p.w / (g === 0 ? 0.5 : 0.6)));
  const front = opts.front || c.front || (g === 3 ? '#3b3d41' : pick(r, g === 0 ? ['#cfc6a8', '#b8b098', '#d8ccb0', '#a89c80']
    : g === 1 ? ['#e2dccc', '#e8e4dc', '#c4ccc4', '#d8d0c0'] : ['#4a5a5a', '#2f4a5a', '#e8e4dc', '#5a6a4a', '#8a6a4a']));
  const hole = opts.hole, tt = [0.028, 0.03, 0.038, 0.04][g], yc = hole ? y1 - 0.22 : y1 - tt, zf = hd - 0.03;
  const chip = '#9a7a4a';
  // the carcass, and its sides up to the worktop where the sink takes its top
  pbox(-hw, hw, 0.1, yc, -hd, zf, front, 0.8, null, SATIN);
  if (hole) for (const x of [-hw, hw - 0.018]) pbox(x, x + 0.018, yc, y1 - tt, -hd, zf, front, 0.8, null, SATIN);
  // the plinth: a slum's units stand on their bare legs, half the kick board long gone
  if (g === 0) {
    for (const x of [-hw + 0.05, hw - 0.05]) for (const z of [-hd + 0.05, zf - 0.05]) c.rod(F.P(x, 0, z), F.P(x, 0.1, z), 0.014, '#3a3a3a', 0.9);
    if (r() < 0.6) pbox(-hw, r() < 0.5 ? 0 : hw, 0, 0.095, zf - 0.07, zf - 0.055, '#5a5448', 0.8, null, MATTE);
  } else pbox(-hw, hw, 0, 0.1, -hd, hd - (g === 3 ? 0.09 : 0.06), '#141414', 0.9);
  // the fronts: drawers along the top on a decent kitchen, doors under them
  const top = y1 - tt - 0.012, dr = g >= 2 ? top - 0.15 : top;
  const face = (x0, x1, ya, yb, door, i) => {
    // the ink behind every front shows in the gaps round it: its outline
    pbox(x0 - 0.005, x1 + 0.005, ya - 0.005, yb + 0.005, zf, zf + 0.012, INK, 1);
    if (g === 0) {
      // gone: the inside, a shelf and whatever's on it
      if (door && n > 1 && r() < 0.28) {
        pbox(x0, x1, ya, yb, zf - 0.005, zf + 0.001, '#2a241c', 0.6, null, MATTE);
        pbox(x0, x1, (ya + yb) / 2, (ya + yb) / 2 + 0.016, -hd + 0.02, zf + 0.002, '#b8a888', 0.7, null, MATTE);
        c.lat((x0 + x1) / 2, -0.05, [[0, ya], [0.05, ya], [0.05, ya + 0.12], [0, ya + 0.12]], pick(r, ['#3a6aa8', '#c83a2a', '#d8c84a']), 0.8, 8, GLOSS);
        return;
      }
      // hanging off its top hinge, a replacement in the wrong colour, chipped at a corner, a knob or nothing
      const sag = door && r() < 0.4 ? 0.012 + r() * 0.015 : 0, col = r() < 0.2 ? pick(r, ['#8a6a4a', '#e8e4dc', '#4a5a5a']) : front;
      pbox(x0 + sag * 0.5, x1 + sag * 0.5, ya - sag, yb - sag, zf + 0.002, zf + 0.018, col, 0.78 + r() * 0.12, null, MATTE);
      if (r() < 0.6) { const cx = r() < 0.5 ? x0 : x1 - 0.05; pbox(cx, cx + 0.05, yb - sag - 0.04, yb - sag, zf + 0.0185, zf + 0.019, chip, 0.9, null, MATTE); }
      if (r() < 0.7) { const kx = i % 2 ? x0 + 0.05 : x1 - 0.05; pbox(kx - 0.012, kx + 0.012, yb - sag - 0.1, yb - sag - 0.076, zf + 0.018, zf + 0.034, '#d8d0b8', 0.9, null, GLOSS); }
      return;
    }
    if (g === 1) {
      pbox(x0, x1, ya, yb, zf + 0.002, zf + 0.02, front, 0.92, null, SATIN);
      const kx = i % 2 ? x0 + 0.05 : x1 - 0.05, ky = door ? yb - 0.08 : (ya + yb) / 2;
      c.rod(F.P(kx, ky - 0.04, zf + 0.034), F.P(kx, ky + 0.04, zf + 0.034), 0.008, '#c8c4bc', 1, GLOSS);
      for (const y of [ky - 0.04, ky + 0.04]) c.rod(F.P(kx, y, zf + 0.02), F.P(kx, y, zf + 0.034), 0.006, '#c8c4bc', 1, GLOSS);
      return;
    }
    if (g === 2) {
      // a framed (shaker) front: stiles and rails round a sunk panel, a fine ink line where they meet
      const s = Math.min(0.055, (x1 - x0) * 0.18, (yb - ya) * 0.3);
      pbox(x0, x1, ya, yb, zf + 0.002, zf + 0.012, front, 0.88, null, SATIN);
      pbox(x0 + s - 0.003, x1 - s + 0.003, ya + s - 0.003, yb - s + 0.003, zf + 0.012, zf + 0.0135, INK, 1);
      for (const [a, b, c0, d] of [[x0, x0 + s, ya, yb], [x1 - s, x1, ya, yb], [x0 + s, x1 - s, ya, ya + s], [x0 + s, x1 - s, yb - s, yb]]) pbox(a, b, c0, d, zf + 0.012, zf + 0.022, front, 0.98, null, SATIN);
      pbox(x0 + s, x1 - s, ya + s, yb - s, zf + 0.012, zf + 0.014, front, 0.93, null, SATIN);
      const hx = door ? (i % 2 ? x0 + s / 2 + 0.01 : x1 - s / 2 - 0.01) : (x0 + x1) / 2;
      if (door) c.rod(F.P(hx, yb - 0.2, zf + 0.04), F.P(hx, yb - 0.06, zf + 0.04), 0.007, '#b8a070', 1.05);
      else c.rod(F.P(hx - 0.06, (ya + yb) / 2, zf + 0.04), F.P(hx + 0.06, (ya + yb) / 2, zf + 0.04), 0.007, '#b8a070', 1.05);
      return;
    }
    // fine: flush, handleless, a hairline gap; a dark rail under the worktop to pull them by
    pbox(x0, x1, ya, yb - 0.035, zf + 0.002, zf + 0.022, front, 0.97, null, SATIN);
    pbox(x0, x1, yb - 0.035, yb, zf - 0.01, zf + 0.004, '#1c1d20', 0.9, null, METAL);
  };
  for (let i = 0; i < n; i++) {
    const x0 = -hw + 0.005 + i * p.w / n, x1 = x0 + p.w / n - 0.01;
    face(x0, x1, 0.11, dr - (dr < top ? 0.01 : 0), true, i);
    if (dr < top) face(x0, x1, dr, top, false, i);
  }
  // ⚠ ONE TOP. `noTop`: something else lays the worktop over this run (a studio's counter slab, room-mesh.js
  // drawKitchen); drawn here too, the two tops sat in one plane with their grain crossed and flickered.
  if (!opts.noTop) {
  // the worktop: worn laminate, cleaner laminate on an aluminium edge, oiled beech, stone
  // `c.slab` is the worktop the flat's kitchen says it has (room-layout.js kitchenOf), over the grade's own
  const slab = c.slab || (g === 3 ? STONE : g === 2 ? { t: 'roomButcher', c: '#ffffff' } : { t: 'roomLaminate', c: g === 0 ? '#e0d4b8' : '#ffffff' });
  const k = g === 0 ? 0.86 : 1, surf = g === 3 ? SATIN : g === 2 ? SATIN : MATTE, zo = hd + 0.02;
  const slabBox = (a, b, z0, z1) => { if (b - a > 0.001 && z1 - z0 > 0.001) pbox(a, b, y1 - tt, y1, z0, z1, '#a8a49c', k, slab, surf); };
  if (hole) {
    const [hx0, hx1, hz0, hz1] = hole;
    slabBox(-hw, hx0, -hd, zo); slabBox(hx1, hw, -hd, zo); slabBox(hx0, hx1, -hd, hz0); slabBox(hx0, hx1, hz1, zo);
  } else slabBox(-hw, hw, -hd, zo);
  // the ink line under the lip, and the edge: chipboard where the band's peeled, aluminium, a lighter arris on stone
  pbox(-hw, hw, y1 - tt - 0.004, y1 - tt, zf, zo + 0.002, INK, 1);
  if (g === 0) { const a = -hw + r() * p.w * 0.5, b = Math.min(hw, a + 0.15 + r() * 0.35); pbox(a, b, y1 - tt + 0.002, y1 - 0.002, zo, zo + 0.002, chip, 0.95, null, MATTE); }
  else if (g === 1) pbox(-hw, hw, y1 - tt, y1, zo, zo + 0.004, '#a8acb0', 1, null, METAL);
  else if (g === 3) pbox(-hw, hw, y1 - 0.004, y1, zo - 0.004, zo + 0.001, '#c8cacc', 1, null, SATIN);
  // an upstand along the wall on a let flat's; a black line where a slum's worktop has come off the wall
  // (`noUpstand`: a run whose back isn't against a wall, like a kitchen's return to its counter)
  if (opts.noUpstand) { /* no wall behind it */ } else if (g === 1 || g === 2) pbox(-hw, hw, y1, y1 + 0.05, -hd, -hd + 0.015, '#a8a49c', k, slab, surf);
  else if (g === 0) pbox(-hw, hw, y1, y1 + 0.003, -hd, -hd + 0.01, INK, 1);
  }
  return y1;
}

// ── a kitchen sink, by how well the flat is let ───────────────────────────────────────────────────
// The tier is the flat's (room-layout.js flatTierOf, `spec.tier`), or the row's own `look.tier`; with neither, the
// units' grade. Each tier is its own bowl, drainer and tap:
//   0  chipped white enamel with a rust ring, two old pillar taps, the hot one's head gone and a pair of grips on it
//   1  a stainless bowl and ribbed drainer on a steel lip, a chrome mixer with two capped knobs and a swinging spout
//   2  a deep white fireclay bowl on a broad rim, a fluted drainer cut in the worktop, a brass bridge tap, cross heads
//   3  a black bowl under the stone, drainer grooves cut in the stone, a gunmetal pull-down tap and its soap pump
// SINK_BOWL is each bowl's [w, d]; SINK_SPAN how wide a run it needs, drainer and all.
export const SINK_BOWL = Object.freeze([[0.44, 0.34], [0.4, 0.36], [0.5, 0.38], [0.56, 0.38]]);
export const SINK_SPAN = Object.freeze([0.7, 1.0, 1.0, 1.1]);
export const sinkTier = (c) => c.p.tier ?? c.L?.spec?.tier ?? kitchenGrade(c);

// A sink let into a worktop at `y`, through the hole baseRun cut at (x, z), bw by bd, of tier s.
function sinkIn(c, s, x, z, bw, bd, y, stop = Infinity) {
  const { pbox } = c.F, x0 = x - bw / 2, x1 = x + bw / 2, z0 = z - bd / 2, z1 = z + bd / 2, depth = [0.15, 0.17, 0.22, 0.2][s];
  const body = ['#e2dccc', '#b8bcc0', '#f2f0ea', '#26282c'][s], inner = ['#a89e88', '#8e9298', '#dcdad2', '#1c1d20'][s], surf = s === 1 ? METAL : s === 3 ? SATIN : GLOSS;
  hollow(c, x0, x1, z0, z1, y, y - depth, s === 2 ? 0.03 : 0.014, body, inner, s === 0 ? 0.88 : 1, surf);
  // the drain, and a slum sink's rust ring round it and the stain down from the tap
  pbox(x - 0.03, x + 0.03, y - depth + 0.001, y - depth + 0.003, z - 0.03, z + 0.03, s === 3 ? '#8a8c8e' : '#2a2c30', 0.9, null, METAL);
  if (s === 0) {
    pbox(x - 0.06, x + 0.06, y - depth + 0.0005, y - depth + 0.0012, z - 0.06, z + 0.06, '#7a4a22', 0.7, null, MATTE);
    pbox(x - 0.012, x + 0.012, y - depth + 0.02, y - 0.01, z0 + 0.0142, z0 + 0.0146, '#8a5a2a', 0.7, null, MATTE);
    // a chip out of the enamel on the front edge, black iron showing
    pbox(x + bw * 0.18, x + bw * 0.18 + 0.03, y - 0.03, y - 0.004, z1 - 0.0146, z1 - 0.014, '#1e1c1a', 0.9, null, MATTE);
  }
  // the rim over the cut, all but the undermounted bowl: a rolled enamel edge, a steel lip, a broad fireclay rim
  const e = s === 2 ? 0.035 : s < 3 ? 0.02 : 0, rh = s === 2 ? 0.014 : 0.006;
  if (s < 3) for (const [a, b, c0, d] of [[x0 - e, x1 + e, z0 - e, z0], [x0 - e, x1 + e, z1, z1 + e], [x0 - e, x0, z0, z1], [x1, x1 + e, z0, z1]]) pbox(a, b, y, y + rh, c0, d, body, 1, null, surf);
  // the ink round it
  const o = 0.004;
  for (const [a, b, c0, d] of [[x0 - e - o, x1 + e + o, z0 - e - o, z0 - e], [x0 - e - o, x1 + e + o, z1 + e, z1 + e + o], [x0 - e - o, x0 - e, z0 - e, z1 + e], [x1 + e, x1 + e + o, z0 - e, z1 + e]]) pbox(a, b, y, y + 0.0015, c0, d, INK, 1);
  // the drainer to the right: a ribbed steel plate on the steel sink, grooves cut into the worktop on the better two
  // (`stop`: where the first thing standing on the worktop begins, so a microwave never stands on the grooves)
  const d0 = x1 + e + 0.03, d1 = Math.min(x1 + e + 0.42, c.p.w / 2 - 0.05, stop - 0.04);
  if (s === 0 || d1 - d0 < 0.15) return;
  if (s === 1) {
    pbox(x1 + e, d1, y, y + 0.005, z0 - e, z1 + e, body, 1, null, METAL);
    for (let i = 1; i < 7; i++) { const zz = z0 + i * bd / 7; pbox(d0, d1 - 0.03, y + 0.005, y + 0.0058, zz - 0.003, zz + 0.003, '#6a6e74', 0.9, null, METAL); }
    pbox(x1 + e, d1 + 0.004, y, y + 0.0015, z1 + e, z1 + e + o, INK, 1);
    return;
  }
  const n = s === 2 ? 6 : 8, groove = s === 2 ? '#4a3220' : '#3a3c40';
  for (let i = 1; i < n; i++) { const zz = z0 + i * bd / n; pbox(d0, d1, y + 0.0004, y + 0.0011, zz - 0.004, zz + 0.004, groove, 0.85, null, MATTE); }
}

// Tier 0: two pillar taps with cross heads. The hot one, on the left as you stand at it (the piece's +x), has lost
// its head, and a pair of locking grips clamped on the bare spindle turns it; the cold one drips.
function pillarTaps(c, x, y, z) {
  const { F } = c, metal = '#b8b4a8', reach = 0.1;
  for (const dx of [-0.08, 0.08]) {
    c.lat(x + dx, z, [[0.02, y], [0.016, y + 0.01], [0.012, y + 0.1], [0, y + 0.1]], metal, 0.95, 8, METAL);
    c.rod(F.P(x + dx, y + 0.08, z), F.P(x + dx, y + 0.07, z + reach), 0.009, metal, 0.95);
    if (dx < 0) {
      c.rod(F.P(x + dx - 0.03, y + 0.11, z), F.P(x + dx + 0.03, y + 0.11, z), 0.006, '#d8d4c8', 1);
      c.rod(F.P(x + dx, y + 0.11, z - 0.03), F.P(x + dx, y + 0.11, z + 0.03), 0.006, '#d8d4c8', 1);
      // the drip, hanging off the spout
      c.lat(x + dx, z + reach, [[0, y + 0.048], [0.004, y + 0.052], [0.003, y + 0.058], [0, y + 0.061]], '#cfe0e8', 1.2, 8, GLOSS);
      continue;
    }
    // the bare spindle, the grips' jaws on it, and their two handles out past the end, the lower one red-dipped
    c.rod(F.P(x + dx, y + 0.1, z), F.P(x + dx, y + 0.125, z), 0.004, '#8a8478', 0.9);
    c.F.pbox(x + dx - 0.012, x + dx + 0.012, y + 0.11, y + 0.124, z - 0.008, z + 0.008, '#5a5c60', 1, null, METAL);
    c.rod(F.P(x + dx + 0.01, y + 0.12, z), F.P(x + dx + 0.17, y + 0.16, z + 0.01), 0.006, '#6a6c70', 1);
    c.rod(F.P(x + dx + 0.01, y + 0.114, z), F.P(x + dx + 0.1, y + 0.122, z + 0.02), 0.006, '#6a6c70', 1);
    c.rod(F.P(x + dx + 0.1, y + 0.122, z + 0.02), F.P(x + dx + 0.16, y + 0.126, z + 0.03), 0.008, '#a82a1e', 1, GLOSS);
  }
}

// Tier 1: a chrome monobloc mixer. A short body on the deck, a capped knob each side (a red dot for hot, a blue
// for cold) and a low spout that swings out over the bowl.
function monoMixer(c, x, y, z, reach) {
  const { F } = c, chrome = '#d4d8dc';
  c.lat(x, z, [[0.026, y], [0.024, y + 0.012], [0.017, y + 0.03], [0.016, y + 0.085], [0.012, y + 0.095], [0, y + 0.097]], chrome, 1.08, 12, METAL);
  c.rod(F.P(x, y + 0.075, z), F.P(x, y + 0.095, z + reach * 0.4), 0.01, chrome, 1.08);
  c.rod(F.P(x, y + 0.095, z + reach * 0.4), F.P(x, y + 0.075, z + reach), 0.01, chrome, 1.08);
  c.lat(x, z + reach, [[0.012, y + 0.06], [0.012, y + 0.078], [0, y + 0.078]], chrome, 1.08, 8, METAL);
  for (const [dx, dot] of [[0.065, '#c83a2a'], [-0.065, '#2a5ad8']]) {
    c.lat(x + dx, z, [[0.016, y], [0.012, y + 0.01], [0.011, y + 0.045], [0.02, y + 0.05], [0.021, y + 0.068], [0.014, y + 0.078], [0, y + 0.08]], chrome, 1.05, 10, METAL);
    c.lat(x + dx, z, [[0.008, y + 0.0795], [0, y + 0.0815]], dot, 1, 8, GLOSS);
  }
}

// Tier 2: a brass bridge tap. Two pillars through the deck joined by a bar, a swan neck up off its middle and over
// the bowl, and a cross head on each pillar with a white button, H on the left, C on the right.
function bridgeTap(c, x, y, z, reach) {
  const { F } = c, brass = '#b08a4a', s = 0.1, top = y + 0.07;
  for (const dx of [-s, s]) {
    c.lat(x + dx, z, [[0.024, y], [0.022, y + 0.008], [0.014, y + 0.014], [0.013, top + 0.04], [0.018, top + 0.045], [0.016, top + 0.06], [0, top + 0.062]], brass, 1.05, 12, METAL);
    for (const [a, b] of [[[-0.042, 0], [0.042, 0]], [[0, -0.042], [0, 0.042]]]) c.rod(F.P(x + dx + a[0], top + 0.055, z + a[1]), F.P(x + dx + b[0], top + 0.055, z + b[1]), 0.006, brass, 1.05);
    for (const [ex, ez] of [[-0.042, 0], [0.042, 0], [0, -0.042], [0, 0.042]]) c.lat(x + dx + ex, z + ez, [[0.009, top + 0.048], [0.009, top + 0.062], [0, top + 0.064]], brass, 1.05, 8, METAL);
    c.lat(x + dx, z, [[0.011, top + 0.062], [0.009, top + 0.068], [0, top + 0.069]], '#f4f0e8', 1.05, 10, GLOSS);
  }
  c.rod(F.P(x - s, top, z), F.P(x + s, top, z), 0.011, brass, 1.05, METAL, 8);
  c.lat(x, z, [[0.016, top - 0.012], [0.018, top + 0.012], [0.012, top + 0.03], [0.012, top + 0.1], [0, top + 0.1]], brass, 1.05, 12, METAL);
  // the swan neck: a half-turn over from the stem, ending in a short drop
  const R = reach / 2, cz = z + R, cy = top + 0.1;
  let prev = F.P(x, cy, z);
  for (let i = 1; i <= 8; i++) { const t = (i / 8) * Math.PI, q = F.P(x, cy + Math.sin(t) * R, cz - Math.cos(t) * R); c.rod(prev, q, 0.0095, brass, 1.05, METAL, 8); prev = q; }
  c.rod(prev, F.P(x, cy - 0.035, z + reach), 0.0095, brass, 1.05, METAL, 8);
  c.lat(x, z + reach, [[0.013, cy - 0.05], [0.012, cy - 0.032], [0, cy - 0.03]], brass, 1.05, 10, METAL);
}

// Tier 3: a gunmetal pull-down tap. A tall column, an arc over the bowl and the spray head docked at the end of it,
// a joystick lever on the side; a soap pump in the same metal on the deck beside it.
function pullDown(c, x, y, z, reach, pump) {
  const { F } = c, gun = '#3e4044', col = y + 0.32, R = reach / 2;
  c.lat(x, z, [[0.032, y], [0.032, y + 0.007], [0.022, y + 0.012], [0.018, y + 0.02], [0.017, col], [0, col]], gun, 1.05, 14, METAL);
  let prev = F.P(x, col, z);
  for (let i = 1; i <= 10; i++) { const t = (i / 10) * Math.PI, q = F.P(x, col + Math.sin(t) * R, z + R - Math.cos(t) * R); c.rod(prev, q, 0.014, gun, 1.05, METAL, 8); prev = q; }
  // the spray head: a fat collar on the hose's end, its face a ring of nozzles
  c.lat(x, z + reach, [[0.021, col - 0.1], [0.022, col - 0.03], [0.016, col - 0.004], [0.014, col], [0, col]], gun, 1.05, 14, METAL);
  c.lat(x, z + reach, [[0.017, col - 0.1005], [0, col - 0.1005]], '#16171a', 1, 14, SATIN);
  c.rod(F.P(x + 0.017, col - 0.1, z), F.P(x + 0.065, col - 0.06, z - 0.01), 0.006, gun, 1.05);
  c.lat(x + 0.065, z - 0.01, [[0.008, col - 0.065], [0.008, col - 0.05], [0, col - 0.048]], gun, 1.05, 8, METAL);
  if (pump == null) return;
  c.lat(pump, z + 0.02, [[0.022, y], [0.022, y + 0.006], [0.017, y + 0.01], [0.017, y + 0.07], [0.008, y + 0.075], [0, y + 0.076]], gun, 1.05, 12, METAL);
  c.rod(F.P(pump, y + 0.075, z + 0.02), F.P(pump, y + 0.082, z + 0.06), 0.005, gun, 1.05);
}

// Bottles in a row on a shelf at `y`, from x0 to x1, each its own height and glass.
function bottles(c, x0, x1, y, z, n) {
  const cols = ['#5a2a1a', '#2a5a3a', '#c8a050', '#a84a2a', '#e0d8c0', '#2a3a5a', '#7a3a5a'];
  for (let i = 0; i < n; i++) {
    const x = x0 + (i + 0.5) * (x1 - x0) / n + (c.r() - 0.5) * 0.02, h = 0.2 + c.r() * 0.1, wd = 0.03 + c.r() * 0.012, col = pick(c.r, cols);
    c.lat(x, z, [[0, y], [wd, y], [wd, y + h * 0.62], [wd * 0.4, y + h * 0.78], [wd * 0.34, y + h], [0, y + h]], col, 0.95, 10, GLOSS);
  }
}

// ── A BAR'S BOTTLES (barwall) ───────────────────────────────────────────────────────────────────
// One bottle standing at (x, z) on y, `s` its scale. Six kinds, each its own shape: a wine bottle with a foil capsule,
// a square whisky with a cork, a tall gin, a squat liqueur with a wax-dipped neck, a frosted vodka and a champagne
// bottle with its foil and cage. Every one wears a paper label (the canvas texture, so it reads as paper) with a
// coloured band, so a shelf of them reads as stock and not as coloured rods. `pour` gives it a steel speed pourer,
// as the bottles a bartender reaches for do.
const LIQUOR = ['#5a2a14', '#2a4a2a', '#b8862a', '#8a2a1a', '#dfe8ec', '#1e2e4a', '#6a2a4a', '#c8a050', '#3a1a10'];
const LABEL = { t: 'roomCanvas', c: '#ece2c6' };
const BAND = ['#8a1a1a', '#1a2a4a', '#c8a050', '#1a1a1c', '#2a5a3a', '#e8e0d0'];
// what's in each kind, and the glass it comes in: the glass is drawn see-through (glassLathe's tint) and the liquor
// in it to its own level (liquidLathe), so a lit back bar reads as bottles of drink and not as coloured rods
const POUR = {
  wine: { glass: ['#2a4a2a', '#3a2a1a'], drink: ['#5a0a14', '#7a1020', '#e8d890'] },
  whisky: { glass: [null], drink: ['#c8701a', '#a0500c', '#d88a24', '#8a3a08'] },
  gin: { glass: [null, '#5aa8d8'], drink: ['#f4fbff'] },
  liqueur: { glass: ['#5a2a14', null], drink: ['#8a1028', '#d07a14', '#4a8a14', '#e8c030', '#5a2a0a'] },
  vodka: { glass: [null], drink: ['#f6fbff'] },
  champagne: { glass: ['#1e3a22'], drink: ['#e8c040'] },
};
// two hex colours mixed, `k` of the way from a to b
function mixHex(a, b, k) {
  const ch = (h, i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return '#' + [0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * k).toString(16).padStart(2, '0')).join('');
}
// the part of a profile from `y0` up: a bottle's empty glass over its drink
function aboveOf(prof, y0) {
  const out = [];
  for (let i = 0; i < prof.length; i++) {
    const [rr, yy] = prof[i];
    if (yy < y0) continue;
    const [rp, yp] = prof[i - 1] || [rr, yy];
    if (!out.length && yp < y0 && yy > y0) out.push([rp + ((rr - rp) * (y0 - yp)) / (yy - yp), y0]);
    out.push([rr, yy]);
  }
  return out;
}
function barBottle(c, x, z, y, kind, s = 1, pour = false) {
  const { pbox } = c.F, r = c.r, band = pick(r, BAND), kit = POUR[kind] || POUR.wine;
  const tint = pick(r, kit.glass), drink = pick(r, kit.drink), fill = 0.35 + r() * 0.5;
  // A back bar holds a couple of hundred of these, so each is cheap: 8 sides on a shelf, 10 on the worktop where
  // you stand over them, and one see-through layer, not two. The drink fills the body out to the glass, coloured
  // by the glass it's in, and the glass is drawn only above the drink line, where there's nothing else to see.
  const seg = pour ? 10 : 8;
  const label = (rr, y0, y1) => {
    c.lat(x, z, [[rr, y0], [rr, y1]], LABEL, 1.05, seg, SATIN);
    const ym = y0 + (y1 - y0) * (0.3 + r() * 0.4);
    c.lat(x, z, [[rr + 0.0015, ym - 0.007], [rr + 0.0015, ym + 0.007]], band, 1.05, seg, SATIN);
  };
  const glassy = (prof, body) => {
    const ly = y + 0.006 + body * fill;
    liquidLathe(c, x, z, fillOf(prof, ly, 0.985), tint ? mixHex(drink, tint, 0.45) : drink, 1, seg);
    glassLathe(c, x, z, aboveOf(prof, ly), seg, tint);
  };
  let top;
  if (kind === 'whisky') {
    // square shouldered glass (eight-sided), a short neck and a wooden-topped cork
    const a = 0.036 * s, hb = 0.17 * s;
    glassy([[0, y], [a, y], [a, y + hb], [a * 0.7, y + hb + 0.018 * s], [0.013 * s, y + hb + 0.03 * s], [0.013 * s, y + hb + 0.06 * s]], hb);
    const fz = a * 0.93;
    pbox(x - a * 0.7, x + a * 0.7, y + hb * 0.2, y + hb * 0.62, z + fz, z + fz + 0.002, '#ffffff', 1.05, LABEL, SATIN);
    pbox(x - a * 0.7, x + a * 0.7, y + hb * 0.5, y + hb * 0.56, z + fz + 0.002, z + fz + 0.003, band, 1.05, null, SATIN);
    c.lat(x, z, [[0, y + hb + 0.06 * s], [0.017 * s, y + hb + 0.06 * s], [0.017 * s, y + hb + 0.085 * s], [0, y + hb + 0.085 * s]], '#6a4a2a', 1, 8, SATIN);
    top = y + hb + 0.085 * s;
  } else if (kind === 'liqueur') {
    // a squat round body, a long neck and a dripped wax seal
    const rb = 0.042 * s;
    glassy([[0, y], [rb * 0.8, y], [rb, y + 0.04 * s], [rb, y + 0.09 * s], [rb * 0.6, y + 0.13 * s], [0.012 * s, y + 0.15 * s], [0.012 * s, y + 0.2 * s]], 0.12 * s);
    label(rb * 1.01, y + 0.045 * s, y + 0.085 * s);
    const wax = pick(r, ['#8a1a1a', '#1a1a1c', '#c8a050']);
    c.lat(x, z, [[0, y + 0.2 * s], [0.016 * s, y + 0.2 * s], [0.017 * s, y + 0.235 * s], [0, y + 0.24 * s]], wax, 1, 8, GLOSS);
    // the wax run down the neck in drips
    for (let i = 0; i < 3; i++) { const a = r() * Math.PI * 2, dy = (0.015 + r() * 0.025) * s; c.rod(c.F.P(x + Math.cos(a) * 0.014 * s, y + 0.2 * s, z + Math.sin(a) * 0.014 * s), c.F.P(x + Math.cos(a) * 0.014 * s, y + 0.2 * s - dy, z + Math.sin(a) * 0.014 * s), 0.004 * s, wax, 1, GLOSS, 5); }
    top = y + 0.24 * s;
  } else {
    // round bottles: wine, gin, vodka and champagne differ in girth, height and shoulders
    const sh = { wine: [0.036, 0.3, 0.6, 0.82], gin: [0.035, 0.29, 0.72, 0.8], vodka: [0.032, 0.32, 0.7, 0.8], champagne: [0.044, 0.32, 0.55, 0.84] }[kind] || [0.035, 0.3, 0.62, 0.8];
    const rb = sh[0] * s, h = sh[1] * s, rn = rb * (kind === 'champagne' ? 0.4 : 0.36);
    glassy([[0, y], [rb, y], [rb, y + h * sh[2]], [rn * 1.25, y + h * sh[3]], [rn, y + h * 0.9], [rn, y + h]], h * sh[2]);
    label(rb * 1.01, y + h * 0.16, y + h * (kind === 'gin' ? 0.62 : 0.48));
    // a neck label on the wine and the champagne, a small crest on the gin's shoulder
    if (kind === 'wine' || kind === 'champagne') c.lat(x, z, [[rn * 1.2, y + h * 0.84], [rn * 1.12, y + h * 0.88]], LABEL, 1.05, seg, SATIN);
    if (kind === 'gin') pbox(x - rb * 0.3, x + rb * 0.3, y + h * 0.64, y + h * 0.7, z + rb * 0.92, z + rb * 0.96, band, 1.1, null, METAL);
    if (kind === 'wine' || kind === 'champagne') {
      // the capsule: foil down the neck, and on champagne a gold cage over a fatter one
      const foil = kind === 'champagne' ? '#c8a050' : pick(r, ['#8a1a1a', '#1a1a1c', '#c8a050', '#d8d8d0']);
      c.lat(x, z, [[rn * 1.06, y + h * (kind === 'champagne' ? 0.8 : 0.86)], [rn * 1.06, y + h + 0.004]], foil, 1.1, seg, METAL);
      c.lat(x, z, [[0, y + h + 0.004], [rn * 1.06, y + h + 0.004], [0, y + h + 0.006]], foil, 1.1, seg, METAL);
      if (kind === 'champagne') for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; c.rod(c.F.P(x + Math.cos(a) * rn * 1.1, y + h * 0.9, z + Math.sin(a) * rn * 1.1), c.F.P(x, y + h + 0.01, z), 0.0012, '#d8c070', 1.2, METAL, 4); }
    } else c.lat(x, z, [[0, y + h], [rn * 1.15, y + h], [rn * 1.15, y + h + 0.02 * s], [0, y + h + 0.022 * s]], kind === 'gin' ? '#2a2a2e' : '#c8ccd0', 1.05, seg, METAL);
    top = y + h + (kind === 'wine' || kind === 'champagne' ? 0.006 : 0.022 * s);
  }
  // a speed pourer: a steel spout angled off the top
  if (pour) c.rod(c.F.P(x, top, z), c.F.P(x, top + 0.025, z + 0.02), 0.0035, '#d8dade', 1.2, METAL, 5);
}
const BOTTLE_KINDS = ['wine', 'whisky', 'gin', 'liqueur', 'vodka', 'wine', 'gin', 'whisky', 'champagne'];
// a row of them along a shelf, spaced by their size. With `kinds`, it's stocked as a back bar is: in runs of one
// kind (the whiskies together, the gins together), a gap of shelf between runs, and now and then a bottle out.
function bottleRow(c, x0, x1, y, z, s = 1, pour = false, kinds = null) {
  const step = 0.095 * s;
  if (!kinds) {
    for (let x = x0 + step / 2; x < x1 - step / 2 + 1e-6; x += step) barBottle(c, x + (c.r() - 0.5) * 0.01, z, y, pick(c.r, BOTTLE_KINDS), s * (0.9 + c.r() * 0.1), pour);
    return;
  }
  let x = x0 + step / 2;
  while (x < x1 - step / 2 + 1e-6) {
    const kind = pick(c.r, kinds), run = 3 + Math.floor(c.r() * 4);
    for (let i = 0; i < run && x < x1 - step / 2 + 1e-6; i++, x += step) if (c.r() > 0.08) barBottle(c, x + (c.r() - 0.5) * 0.01, z, y, kind, s * (0.92 + c.r() * 0.08), pour);
    x += step * (0.6 + c.r() * 0.6);
  }
}
// what each tier of a back bar holds, bottom up: the pours, the spirits, the good stuff
const TIERS = [['gin', 'vodka', 'whisky'], ['whisky', 'liqueur', 'gin', 'wine'], ['whisky', 'champagne', 'wine', 'liqueur']];
// Wine laid down in a cubby of the base: a dark recess between x0 and x1, a shelf under each row, each bottle on its
// side with its foil end out. Drawn along z, so nothing passes the front at hd.
// Each shelf is lit along its front from underneath, so the bottles under it catch the light and the bay reads as
// stock from across the room, not as a dark panel.
function wineCubby(c, x0, x1, y0, y1, hd, cab, tex, glow, brass) {
  const { pbox, P } = c.F, back = hd - 0.32, rows = 3, gy = (y1 - y0) / rows;
  pbox(x0, x1, y0, y1, back - 0.01, back, cab, 0.75, tex, SATIN);
  for (const x of [x0, x1 - 0.012]) pbox(x, x + 0.012, y0, y1, back, hd - 0.004, cab, 1, tex, SATIN);
  for (let i = 0; i <= rows; i++) {
    const y = y0 + i * gy;
    pbox(x0, x1, y - 0.008, y + 0.008, back, hd - 0.004, cab, 1, tex, SATIN);
    pbox(x0 + 0.012, x1 - 0.012, y - 0.008, y + 0.008, hd - 0.006, hd - 0.002, brass, 1.1, null, METAL);
    if (i > 0) pbox(x0 + 0.02, x1 - 0.02, y - 0.014, y - 0.008, hd - 0.05, hd - 0.03, glow, 1.5);
  }
  for (let i = 0; i < rows; i++) {
    const yc = y0 + i * gy + 0.008 + 0.04;
    for (let x = x0 + 0.06; x < x1 - 0.05; x += 0.09) {
      // a rod is an open tube, so the shoulder and the foil's end are domes over its ends
      const col = pick(c.r, ['#6a2a1a', '#2e5a34', '#7a2430', '#3a3a44']), foil = pick(c.r, ['#b82a1a', '#d8b060', '#2a2a2e', '#e8e8e0']);
      const dome = (z, r, hex, k, surf) => { const [u, v] = P(x, 0, z); c.K.ball(u, v, yc, r, hex, k, 10, surf); };
      c.rod(P(x, yc, back + 0.01), P(x, yc, hd - 0.12), 0.038, col, 1.15, GLOSS, 10);
      dome(hd - 0.12, 0.038, col, 1.15, GLOSS);
      c.rod(P(x, yc, hd - 0.12), P(x, yc, hd - 0.05), 0.016, col, 1.15, GLOSS, 8);
      c.rod(P(x, yc, hd - 0.05), P(x, yc, hd - 0.03), 0.018, foil, 1.2, METAL, 8);
      dome(hd - 0.03, 0.018, foil, 1.2, METAL);
    }
  }
}
// Stemware hung upside down from a rail under the cornice, foot up and bowl down, as a back bar keeps it.
function hangingGlasses(c, x0, x1, top, z) {
  const { pbox } = c.F;
  pbox(x0, x1, top - 0.006, top, z - 0.03, z + 0.03, '#b08a4a', 1.15, null, METAL);
  for (let x = x0 + 0.06; x < x1 - 0.05; x += 0.1) {
    const t = top - 0.008;
    c.lat(x, z, [[0, t], [0.034, t], [0.034, t - 0.004], [0.004, t - 0.01], [0.004, t - 0.085], [0.026, t - 0.1], [0.04, t - 0.135], [0.037, t - 0.18], [0.035, t - 0.182]], '#e2eaee', 1.15, 10, GLOSS);
  }
}

// ── HOW FULL A CONTAINER IS DRAWN ───────────────────────────────────────────────────────────────
// `p.fill` is the level plugins/roomstage fill.js sends with a container's piece: 0 empty, 1 a few things, 2 half
// full, 3 full. It's a level, not the contents: what's drawn is the form's own kind of thing, as many as the level.
// A piece that isn't a container is drawn as it always was (full), and a container whose level hasn't come is half.
export const stockOf = (p) => (!p.container ? 3 : Number.isInteger(p.fill) ? Math.max(0, Math.min(3, p.fill)) : 2);
// how much of a rail, a row or a heap is there at each level, as a share of a full one
export const STOCK = [0, 0.2, 0.55, 1];
// How much of shelf `i` of `n` (counted from the bottom) is stocked at a level, as a share of a full one: a few
// things go on the one shelf in the middle, half full is the lower shelves, full is every shelf.
export function shelfKeep(level, i, n) {
  if (level >= 3) return 1;
  if (level <= 0) return 0;
  const mid = Math.floor((n - 1) / 2);
  if (level === 1) return i === mid ? 0.55 : 0;
  return i <= Math.max(mid, Math.ceil(n / 2) - 1) ? 0.75 : 0.15;
}
// A carcass with its front open, for a piece whose doors swing (room-mesh.js swingParts): a back, two sides, a top
// and a floor, `t` thick, in `col` (a hex) or `tex`. Drawn only while the doors are out, when there's an inside to see.
function carcass(c, x0, x1, y0, y1, z0, z1, t, col, k, tex, surf) {
  const { pbox } = c.F;
  pbox(x0, x1, y0, y1, z0, z0 + t, col, k * 0.8, tex, surf);
  pbox(x0, x0 + t, y0, y1, z0, z1, col, k, tex, surf);
  pbox(x1 - t, x1, y0, y1, z0, z1, col, k, tex, surf);
  pbox(x0, x1, y1 - t, y1, z0, z1, col, k, tex, surf);
  pbox(x0, x1, y0, y0 + t, z0, z1, col, k * 0.9, tex, surf);
}
// ⚠ AN INSIDE HAS ITS OWN SEED. It's only drawn while the doors are out, so drawn off the piece's `r` it would move
// every pick after it (the suitcase on a wardrobe) the moment the doors opened.
function insideOf(c) {
  let a = (((c.p.seed || 7) * 41 + 9) >>> 0) || 1;
  const r = () => { a ^= a << 13; a >>>= 0; a ^= a >>> 17; a ^= a << 5; a >>>= 0; return a / 4294967296; };
  return { ...c, r };
}
// INSIDE A WARDROBE: a shelf across the top with folded things on it, a rail under it with what's hung there, and
// shoes in pairs on the floor, as much of each as its level. A wardrobe too short to hang a coat in is all shelves.
function wardrobeInside(c, x0, x1, y0, y1, z0, z1, lvl) {
  const { F, r } = c, { pbox } = F, S = STOCK[lvl], zm = (z0 + z1) / 2, shelf = y1 - 0.3;
  pbox(x0, x1, shelf - 0.018, shelf, z0, z1 - 0.02, '#2a3038', 0.8, null, METAL);
  const tall = shelf - 0.15 - 1.15 > y0 + 0.12;
  if (tall) c.rod(F.P(x0, shelf - 0.08, zm), F.P(x1, shelf - 0.08, zm), 0.011, '#c8ccd0', 1.05);
  else pbox(x0, x1, (y0 + shelf) / 2 - 0.018, (y0 + shelf) / 2, z0, z1 - 0.02, '#2a3038', 0.8, null, METAL);
  if (!lvl) return;
  const cloth = c.fine ? ['#2a2c30', '#3a3e46', '#c8c4b8', '#4a3a30'] : ['#3a4a5a', '#6a3a2a', '#4a5a3a', '#8a7a5a', '#c8c4b8'];
  if (tall) hanging(c, x0 + 0.03, x1 - 0.03, shelf - 0.09, zm, S);
  // folded things in piles on the shelf (and on the middle one of a short wardrobe)
  for (const y of tall ? [shelf] : [shelf, (y0 + shelf) / 2]) {
    for (let x = x0 + 0.03; x < x1 - 0.28; x += 0.31) {
      const k = r(), nn = 1 + Math.floor(r() * 4 * S);
      if (k > S * 0.9 + 0.05) continue;
      for (let j = 0; j < nn; j++) pbox(x, x + 0.26, y + j * 0.04, y + j * 0.04 + 0.036, z0 + 0.04, z1 - 0.08, pick(r, cloth), 0.95, null, CLOTH);
    }
  }
  // shoes on the floor, in pairs
  for (let x = x0 + 0.04; x < x1 - 0.2; x += 0.22) {
    if (r() > S * 0.8) continue;
    const col = pick(r, ['#2a1e16', '#1a1a1c', '#5a3a22', '#c8c4b8', '#7a2a2a']);
    for (const dx of [0, 0.085]) {
      pbox(x + dx, x + dx + 0.075, y0, y0 + 0.04, z1 - 0.3, z1 - 0.04, col, 0.95, null, LEATHER);
      pbox(x + dx + 0.005, x + dx + 0.07, y0 + 0.04, y0 + 0.08, z1 - 0.3, z1 - 0.18, col, 0.9, null, LEATHER);
    }
  }
}
// INSIDE A CRATE: straw on the floor and what's packed in it in layers, boxes, tins and a bottle laid down, one
// layer thin for a few things and up near the lid for a full one.
function crateInside(c, x0, x1, y0, y1, z0, z1, lvl) {
  const { F, r } = c, { pbox } = F, lh = Math.min(0.12, (y1 - y0 - 0.02) / 3);
  pbox(x0, x1, y0, y0 + 0.012, z0, z1, '#c8a85a', 0.9, null, MATTE);
  [[], [0.4], [0.9, 0.35], [1, 0.95, 0.8]][lvl].forEach((keep, j) => {
    const y = y0 + 0.012 + j * lh;
    for (let x = x0 + 0.015; x < x1 - 0.11; x += 0.13) for (let z = z0 + 0.015; z < z1 - 0.11; z += 0.13) {
      if (r() > keep && !(j === 0 && x === x0 + 0.015 && z === z0 + 0.015)) continue;
      const k = r();
      if (k < 0.4) pbox(x, x + 0.11, y, y + lh - 0.006, z, z + 0.11, pick(r, PACKS), 0.9, null, MATTE);
      else if (k < 0.75) c.lat(x + 0.055, z + 0.055, [[0, y], [0.045, y], [0.045, y + lh - 0.01], [0, y + lh - 0.01]], pick(r, TINS), 1.05, 10, METAL);
      else c.rod(F.P(x + 0.005, y + 0.034, z + 0.055), F.P(x + 0.12, y + 0.034, z + 0.055), 0.032, pick(r, ['#3a6a3a', '#5a3a1e', '#2a4a6a']), 1.05, GLOSS, 10);
    }
  });
}
const TINS = ['#c83a2a', '#3a7ad8', '#e8c02a', '#3aa84a', '#d8d4c8', '#8a3a5a'];
const PACKS = ['#d8a83a', '#c83a2a', '#3a7ad8', '#f2ead2', '#6a8a3a', '#e88a2a'];
// A shelf's kept things between x0 and x1, standing on y and no taller than `room`, from zb at the back to zf at the
// front: tins, jars, packets, mugs and a stack of plates. `keep` is the share of the shelf that's used.
function shelfGoods(c, x0, x1, y, room, zb, zf, keep) {
  const { F, r } = c, { pbox } = F, zm = (zb + zf) / 2, dz = (zf - zb) * 0.32;
  for (let x = x0 + 0.03; x < x1 - 0.07;) {
    // the first place on a shelf in use is always taken, so a few things is never nothing
    const k = r(), take = r() < keep || (keep > 0 && x === x0 + 0.03);
    let w = 0.05 + r() * 0.05;
    if (!take) { /* a gap */ } else if (k < 0.25 && room > 0.12) {
      // a tin
      c.lat(x + 0.034, zm, [[0, y], [0.034, y], [0.034, y + 0.11], [0, y + 0.11]], pick(r, TINS), 1.05, 10, METAL); w = 0.07;
    } else if (k < 0.42 && room > 0.11) {
      // a jar with a lid
      const hh = Math.min(room, 0.09 + r() * 0.04);
      c.lat(x + 0.032, zm, [[0, y], [0.032, y], [0.032, y + hh * 0.84], [0, y + hh * 0.84]], pick(r, ['#c83a2a', '#6a8a3a', '#f2ead2', '#8a5a2a']), 1.05, 10, GLOSS);
      c.lat(x + 0.032, zm, [[0, y + hh * 0.84], [0.03, y + hh * 0.84], [0.03, y + hh], [0, y + hh]], pick(r, ['#d8d8d0', '#c8a83a']), 1, 10, METAL); w = 0.066;
    } else if (k < 0.66 && room > 0.15) {
      // a packet stood on end: cereal, rice, crackers
      const hh = Math.min(room - 0.01, 0.15 + r() * 0.1), pw = 0.05 + r() * 0.03;
      pbox(x, x + pw, y, y + hh, zm - dz, zm + dz, pick(r, PACKS), 0.95, null, SATIN); w = pw;
    } else if (k < 0.82 && room > 0.1) {
      // a mug with its handle
      c.lat(x + 0.04, zm, [[0, y], [0.036, y], [0.04, y + 0.09], [0, y + 0.09]], pick(r, ['#f2efe8', '#2c4a72', '#c46a2a', '#3a3a3e']), 1, 10, GLOSS);
      c.rod(F.P(x + 0.078, y + 0.025, zm), F.P(x + 0.078, y + 0.07, zm), 0.008, '#f2efe8', 1); w = 0.09;
    } else {
      // a stack of plates
      const nn = 2 + Math.floor(r() * 5);
      c.lat(x + 0.1, zm, [[0, y], [0.1, y], [0.11, y + nn * 0.012], [0, y + nn * 0.012]], pick(r, ['#f2efe8', '#e4e0d4', '#c8d8d0']), 1.05, 16, GLOSS); w = 0.22;
    }
    x += w + 0.015;
  }
}

// Clothes on a rail between x0 and x1 at height y: hangers, then a garment as a soft block. `keep` is how much of
// the rail is used (STOCK), a full rail by default.
function hanging(c, x0, x1, y, z, keep = 1) {
  const { F, r } = c, n = Math.max(3, Math.round((x1 - x0) / 0.1));
  const cols = c.fine ? ['#2a2c30', '#3a3e46', '#6a6e74', '#c8c4b8', '#4a3a30'] : ['#3a4a5a', '#6a3a2a', '#4a5a3a', '#8a7a5a', '#2a2a2e', '#7a2a2a'];
  for (let i = 0; i < n; i++) {
    // (one in the middle of a rail in use is always hung, so a few things is never nothing)
    if (r() < 1 - 0.84 * keep && !(keep > 0 && i === n >> 1)) continue;
    const x = x0 + (i + 0.5) * (x1 - x0) / n, l = 0.75 + r() * 0.4, col = pick(r, cols);
    c.rod(F.P(x, y, z), F.P(x, y - 0.06, z), 0.003, '#c8ccd0', 1, METAL, 4);
    c.R(...F.alongX(), x - 0.03, x + 0.03, z - 0.2, z + 0.2, y - 0.06 - l, y - 0.06, 0.025, { t: 'roomWeave', c: col }, 0.95, CLOTH);
  }
}

const FORMS = {
  // a corner computer desk and its chair (gl/room-office.js)
  ...OFFICE_FORMS,
  // an old bar's run of stools and its jukebox (gl/room-saloon.js)
  ...SALOON_FORMS,
  // a shop's trade counter, pallet racking and drawer wall (gl/room-shop.js)
  ...SHOP_FORMS, ...TATTOO_FORMS,
  // a club's round stages, catwalks, leaf and knot, and its pod booths (gl/room-club.js)
  ...CLUB_FORMS,
  // ── sitting and lying ─────────────────────────────────────────────────────────────────────────
  armchair(c) {
    // a deep chair: a rounded body on short legs, a cushion, wings; a throw on a worn one
    const { F, p, r } = c, { alongX, alongZ, alongY } = F, hw = p.w / 2, hd = p.d / 2, arm = 0.14, sy = 0.42 - c.wear * 0.04;
    const mat = c.fine ? { t: 'roomWeave', c: pick(r, ['#6a6e6c', '#8a7a64', '#3c4248', '#a39a88']) } : c.fab;
    for (const [x, z] of [[-hw + 0.07, -hd + 0.07], [hw - 0.07, -hd + 0.07], [-hw + 0.07, hd - 0.08], [hw - 0.07, hd - 0.08]]) c.lat(x, z, [[0.016, 0], [0.024, 0.14]], c.fine ? '#2a2018' : '#3a2818', 0.9, 8, SATIN);
    c.R(...alongX(), -hw + 0.02, hw - 0.02, -hd + 0.05, hd - 0.02, 0.14, 0.3, 0.05, mat, c.tired(0.86), CLOTH);
    c.R(...alongX(0.2, 0.3), -hw + 0.03, hw - 0.03, -hd + 0.01, -hd + 0.18, 0.28, p.h, 0.07, mat, c.tired(0.9), CLOTH);
    c.R(...alongX(), -hw + arm, hw - arm, -hd + 0.2, hd + 0.01, 0.3, sy + 0.08, 0.05, mat, c.tired(1), CLOTH);
    c.R(...alongX(0.14, 0.4), -hw + arm + 0.02, hw - arm - 0.02, -hd + 0.17, -hd + 0.3, sy + 0.08, p.h - 0.09, 0.06, mat, c.tired(0.97), CLOTH);
    for (const s of [-1, 1]) {
      const x0 = s < 0 ? -hw : hw - arm, x1 = s < 0 ? -hw + arm : hw;
      c.R(...alongZ(), -hd + 0.04, hd - 0.01, x0 + 0.005, x1 - 0.005, 0.14, 0.6, 0.05, mat, c.tired(0.92), CLOTH);
    }
    void alongY;
  },
  platform(c) {
    // a low bed on a frame set back from the floor, so it floats on its shadow: a mattress, linen, a
    // tall headboard across the wall and a shelf either side with a lamp let into the wall over it
    const { F, p, r } = c, { pbox, alongZ, alongX } = F, hw = p.w / 2, hd = p.d / 2, mw = hw - 0.42, top = 0.5;
    const oak = { t: 'roomOak', c: c.fine ? '#b08a60' : '#8a6038' }, cloud = pick(r, ['#c9ccce', '#bfc3c6', '#d2d0ca']);
    pbox(-mw + 0.08, mw - 0.08, 0, 0.09, -hd + 0.1, hd - 0.14, '#0e0e10', 0.85);
    pbox(-mw - 0.05, mw + 0.05, 0.09, 0.26, -hd + 0.04, hd, '#7a5a3a', 1, oak, SATIN);
    c.R(...alongZ(), -hd + 0.08, hd - 0.05, -mw, mw, 0.26, top - 0.02, 0.05, { t: 'roomTicking', c: '#e8e4da' }, 1, CLOTH);
    c.R(...alongZ(), -hd + 0.75, hd + 0.0, -mw - 0.02, mw + 0.02, top - 0.07, top + 0.05, 0.05, { t: 'roomWeave', c: cloud }, 1, CLOTH);
    c.R(...alongZ(), -hd + 0.68, -hd + 0.84, -mw - 0.015, mw + 0.015, top - 0.04, top + 0.065, 0.04, { t: 'roomWeave', c: '#ece6da' }, 1, CLOTH);
    // a throw across the foot
    c.R(...alongZ(), hd - 0.62, hd - 0.14, -mw - 0.03, mw + 0.03, top + 0.03, top + 0.07, 0.02, { t: 'roomWeave', c: pick(r, ['#5a6068', '#7a6a5a', '#3a4a4a']) }, 1, CLOTH);
    for (const x of [-mw * 0.5, mw * 0.5]) c.R(...alongX(), x - mw * 0.46, x + mw * 0.46, -hd + 0.16, -hd + 0.6, top - 0.01, top + 0.12, 0.055, { t: 'roomTicking', c: '#f2efe8' }, 1, CLOTH);
    // the headboard: upholstered panels across the whole width, with a shelf and a lamp each side
    const n = 6;
    for (let i = 0; i < n; i++) { const x0 = -hw + i * p.w / n, x1 = x0 + p.w / n - 0.006; c.R(...alongX(), x0 + 0.003, x1, -hd, -hd + 0.07, 0.2, 1.12, 0.03, { t: 'roomWeave', c: '#7a7670' }, 0.92, CLOTH); }
    for (const s of [-1, 1]) {
      const x = s * (hw - 0.2);
      pbox(x - 0.19, x + 0.19, 0.42, 0.45, -hd + 0.07, -hd + 0.46, '#7a5a3a', 1, oak, SATIN);
      c.lat(x, -hd + 0.26, [[0, 0.45], [0.05, 0.45], [0.018, 0.47], [0.012, 0.56], [0, 0.56]], '#2a2c30', 0.95, 12, METAL);
      c.lat(x, -hd + 0.26, [[0.065, 0.56], [0.05, 0.68], [0, 0.68]], '#ffe6b8', 1.5, 12);
    }
  },
  mattress(c) {
    // a mattress on the floor: ticking gone grey, a pillow without a slip, a blanket kicked down
    const { F, p, r } = c, { alongZ, alongX } = F, hw = p.w / 2, hd = p.d / 2, top = 0.22;
    c.R(...alongZ(), -hd, hd, -hw, hw, 0, top, 0.05, { t: 'roomTicking', c: '#b8b4a8' }, c.tired(0.92), CLOTH);
    c.stain(-hw * 0.3, top + 0.002, hd * 0.2, 0.14); c.stain(hw * 0.3, top + 0.002, -hd * 0.3, 0.1);
    c.R(...alongX(), -hw + 0.12, hw - 0.12, -hd + 0.06, -hd + 0.42, top, top + 0.1, 0.05, { t: 'roomTicking', c: '#d8d4c8' }, 0.95, CLOTH);
    c.R(...alongZ(), hd * 0.1, hd - 0.1, -hw + 0.04, hw - 0.04, top, top + 0.06, 0.03, { t: 'roomWeave', c: pick(r, ['#6a5a4a', '#5a6a5a', '#7a4a3a']) }, 0.95, CLOTH);
  },

  // ── keeping things ────────────────────────────────────────────────────────────────────────────
  wardrobe(c) {
    // a smart closet: a lacquered carcass on a lit plinth, flush doors with a shadow gap and no knobs, a glowing
    // pull line down each door's free edge, a status light, and a light line under the cornice; on a worn one a
    // door has dropped a little and the strip's gone dim
    const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, n = p.w > 1.1 ? 3 : 2;
    const shell = '#1c2026', face = pick(r, ['#d8dde2', '#2a3038', '#c8ccd2']), glow = c.wear > 0.6 ? 1.15 : 1.7;
    pbox(-hw, hw, 0, 0.07, -hd, hd - 0.05, '#0c0e10', 0.9, null, METAL);
    pbox(-hw + 0.02, hw - 0.02, 0.012, 0.02, hd - 0.05, hd - 0.046, '#8ef0ff', glow);
    // open (its doors swinging, room-mesh.js swingParts) it's a carcass with what's kept in it; shut, a block
    if (c.K.mark) {
      const t = 0.02, x0 = -hw + 0.01, x1 = hw - 0.01, y0 = 0.07, y1 = h - 0.06, zf = hd - 0.04;
      carcass(c, x0, x1, y0, y1, -hd, zf, t, shell, 0.85, null, SATIN);
      // the inside lit cool from above
      pbox(x0 + t, x1 - t, y1 - t - 0.012, y1 - t, zf - 0.08, zf - 0.06, '#bff6ff', 1.5);
      wardrobeInside(insideOf(c), x0 + t, x1 - t, y0 + t, y1 - t, -hd + t, zf, stockOf(p));
    } else pbox(-hw + 0.01, hw - 0.01, 0.07, h - 0.06, -hd, hd - 0.04, shell, 0.85, null, SATIN);
    pbox(-hw - 0.01, hw + 0.01, h - 0.06, h, -hd, hd + 0.005, shell, 0.95, null, METAL);
    pbox(-hw + 0.02, hw - 0.02, h - 0.066, h - 0.06, hd - 0.03, hd - 0.004, '#8ef0ff', glow);
    for (let i = 0; i < n; i++) {
      const x0 = -hw + 0.015 + i * (p.w - 0.03) / n, x1 = x0 + (p.w - 0.03) / n - 0.008, sag = c.wear > 0.5 && i === 1 ? 0.012 : 0;
      // the left half of the doors hang on the left and the right half on the right, so open they fan out like a
      // book and never swing through each other; each pull line is on its door's free edge
      const left = i < n / 2, ex = left ? x1 - 0.035 : x0 + 0.035;
      c.K.mark?.('swing', { side: left ? -1 : 1 });
      pbox(x0, x1, 0.075 - sag, h - 0.07 - sag, hd - 0.04, hd - 0.012, face, 1, null, GLOSS);
      pbox(ex - 0.006, ex + 0.006, h * 0.3 - sag, h * 0.7 - sag, hd - 0.012, hd - 0.004, '#8ef0ff', glow);
      if (i === 0) pbox(ex - 0.012, ex + 0.012, h * 0.76, h * 0.76 + 0.024, hd - 0.012, hd - 0.006, c.wear > 0.6 ? '#ffb24a' : '#6aff9a', 1.8);
    }
    c.K.mark?.('body');
    // a hard case on top of a lived-in one
    if (c.wear > 0.3 && r() < 0.7) pbox(-hw * 0.5, hw * 0.3, h, h + 0.18, -hd * 0.6, hd * 0.5, '#3a4048', 0.9, null, METAL);
  },
  mirrorwall(c) {
    // a mirrored wardrobe built flush into the panelling: a walnut surround, a bronze shadow line between five tall
    // panels of smoked glass, a cove of light along its top. With any lamp in the room lit it's a mirror and nothing
    // else. In the dark the middle panel shows a thin line of warm pink round its edge, the lamp in the room behind it
    // through the gap (furniture `opens_dark`, plugins/yacht; docs/proposals/echelon-decks.md "The boudoir").
    const { F, p } = c, { pbox, P, N } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, n = 5, lit = c.K.lampOn !== false;
    const walnut = { t: 'roomOak', c: '#3b2a1e' }, bronze = '#8a6a3e', y0 = 0.07, y1 = h - 0.1;
    // ⚠ A SURROUND, NOT A CARCASS. Its glass is one-way (gl/room-renderer.js, uv from ONE_WAY_UV): silvered from the room, clear
    // from behind. Behind it is the room's wall cut away (`twoway` with `mirror`, room-layout.js), so a box of walnut
    // behind the panels would be all the room on the other side ever saw.
    for (const [a, b] of [[-hw, -hw + 0.03], [hw - 0.03, hw]]) pbox(a, b, 0, h, -hd, hd, '#ffffff', 1, walnut, SATIN);   // the stiles
    pbox(-hw, hw, 0, y0, -hd, hd, '#1a1410', 0.9, null, SATIN);                                    // the plinth
    pbox(-hw, hw, y1, h, -hd, hd + 0.01, '#ffffff', 1, walnut, SATIN);                              // the cornice
    pbox(-hw + 0.03, hw - 0.03, y1 + 0.01, y1 + 0.018, hd - 0.02, hd + 0.015, '#ffe6c4', lit ? 1.6 : 0.6);   // its cove
    const pw = (p.w - 0.06) / n, z = hd - 0.006;
    // lit, every panel's a mirror to the room; dark, the middle one's only smoked glass, the lit room behind it showing
    const pane = (x0, x1, oneWay) => c.K.quad(c.K.glass, [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)], N(0, 0, 1),
      oneWay ? [0.82, 0.84, 0.88] : [0.5, 0.36, 0.42], GLOSS, oneWay ? [[ONE_WAY_UV + x0, y0], [ONE_WAY_UV + x1, y0], [ONE_WAY_UV + x1, y1], [ONE_WAY_UV + x0, y1]] : null, true);
    for (let i = 0; i < n; i++) {
      const x0 = -hw + 0.03 + i * pw, x1 = x0 + pw - 0.01;
      pane(x0, x1, lit || !c.p.opens_dark || i !== 2);
      if (i < n - 1) pbox(x1, x1 + 0.01, y0, y1, hd - 0.02, hd - 0.004, bronze, 1, null, METAL);
    }
    if (!lit && c.p.opens_dark) {
      // the seam round the middle panel, and a breath of the same light on the floor under it
      const x0 = -hw + 0.03 + 2 * pw, x1 = x0 + pw - 0.01, pink = '#ff6fa8', e = 0.006, z = hd + 0.002;
      pbox(x0 - e, x0, 0.07, h - 0.1, z - 0.004, z, pink, 2.2);
      pbox(x1, x1 + e, 0.07, h - 0.1, z - 0.004, z, pink, 2.2);
      pbox(x0, x1, h - 0.1, h - 0.1 + e, z - 0.004, z, pink, 2.2);
      pbox(x0 + 0.05, x1 - 0.05, 0.001, 0.004, hd, hd + 0.14, '#ff6fa8', 0.9);
    }
  },
  valet(c) {
    // a fitted dressing wall: flush panels with a shadow gap and no handles, a light line along the
    // plinth, and one bay left open with a lit rail and shelves of folded things
    const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, n = Math.max(3, Math.round(p.w / 0.55));
    const panel = null, lac = c.fine ? '#d8dde2' : '#2a3038', open = 1 + Math.floor(r() * (n - 2)), bw = p.w / n;
    pbox(-hw, hw, 0, 0.06, -hd, hd - 0.05, '#101012', 0.9);
    pbox(-hw + 0.01, hw - 0.01, 0.002, 0.008, hd - 0.05, hd - 0.046, '#8ef0ff', 1.7);
    pbox(-hw, hw, h - 0.03, h, -hd, hd, '#1c2026', 1, null, METAL);
    pbox(-hw, hw, 0.06, h - 0.03, -hd, -hd + 0.03, '#26262a', 0.85, null, SATIN);
    for (let i = 0; i < n; i++) {
      const x0 = -hw + i * bw, x1 = x0 + bw;
      if (i === open) {
        // the open bay: a dark inside, a rail with a light over it, shelves below
        pbox(x0, x0 + 0.015, 0.06, h - 0.03, -hd + 0.03, hd - 0.02, '#14181c', 0.9, null, SATIN);
        pbox(x1 - 0.015, x1, 0.06, h - 0.03, -hd + 0.03, hd - 0.02, '#14181c', 0.9, null, SATIN);
        pbox(x0 + 0.02, x1 - 0.02, h - 0.05, h - 0.035, -0.02, 0.02, '#bff6ff', 1.7);
        c.rod(F.P(x0 + 0.015, h - 0.2, 0), F.P(x1 - 0.015, h - 0.2, 0), 0.012, '#9aa4ae', 1.05);
        // as much on the rail and the shelves as it holds (stockOf)
        const lvl = stockOf(p);
        hanging(c, x0 + 0.03, x1 - 0.03, h - 0.21, 0, STOCK[lvl]);
        for (const [j, y] of [0.3, 0.56].entries()) {
          pbox(x0 + 0.015, x1 - 0.015, y - 0.015, y, -hd + 0.03, hd - 0.04, '#2a3038', 0.9, null, METAL);
          for (let k = 0; k < Math.round(3 * shelfKeep(lvl, j, 2) + (lvl === 1 ? 0.4 : 0)); k++) pbox(x0 + 0.05, x1 - 0.05, y + k * 0.04, y + k * 0.04 + 0.036, -hd + 0.1, hd - 0.14, pick(r, ['#3a3e46', '#c8c4b8', '#6a6e74', '#4a3a30']), 0.95, null, CLOTH);
        }
      } else {
        pbox(x0 + 0.003, x1 - 0.003, 0.065, h - 0.035, hd - 0.05, hd - 0.012, lac, 1, panel, GLOSS);
        // a pull line of light down each panel's seam, as on the smart closet
        pbox(x1 - 0.022, x1 - 0.012, h * 0.3, h * 0.7, hd - 0.012, hd - 0.004, '#8ef0ff', 1.6);
      }
    }
  },
  cupboard(c) {
    // wall cupboards: a carcass hung on the wall, two or three doors, a light line under them
    const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, y0 = HUNG_AT, y1 = y0 + p.h, n = Math.max(2, Math.round(p.w / 0.45));
    const front = c.fine ? '#3b3d41' : pick(r, ['#d8d0c0', '#c8d0c8', '#8a6a4a']);
    // open, a carcass with a shelf across it and the kitchen's things on both; shut, a block
    if (c.K.mark) {
      const t = 0.016, zf = hd - 0.02, ci = insideOf(c), lvl = stockOf(p), mid = (y0 + y1) / 2;
      carcass(c, -hw, hw, y0, y1, -hd, zf, t, front, 0.85, null, SATIN);
      pbox(-hw + t, hw - t, y0 + t, y1 - t, -hd + t, -hd + t + 0.002, '#eeeae0', 0.9, null, MATTE);
      pbox(-hw + t, hw - t, mid - 0.014, mid, -hd + t, zf - 0.01, front, 0.92, null, SATIN);
      for (const [j, [ya, yb]] of [[y0 + t, mid - 0.014], [mid, y1 - t]].entries()) shelfGoods(ci, -hw + t, hw - t, ya, yb - ya - 0.02, -hd + t, zf, shelfKeep(lvl, j, 2) * 0.8);
    } else pbox(-hw, hw, y0, y1, -hd, hd - 0.02, front, 0.85, null, SATIN);
    for (let i = 0; i < n; i++) {
      const x0 = -hw + 0.004 + i * p.w / n, x1 = x0 + p.w / n - 0.008;
      // hung like a wardrobe's: the left half on the left, the right half on the right, the handle on the free edge
      const left = i < n / 2;
      c.K.mark?.('swing', { side: left ? -1 : 1 });
      pbox(x0, x1, y0 + 0.006, y1 - 0.006, hd - 0.02, hd - 0.002, front, 0.97, null, SATIN);
      if (!c.fine) { const x = left ? x1 - 0.04 : x0 + 0.04; c.rod(F.P(x, y0 + 0.06, hd + 0.012), F.P(x, y0 + 0.16, hd + 0.012), 0.006, '#c8ccd0', 1.05); }
    }
    c.K.mark?.('body');
    if (c.fine) pbox(-hw + 0.03, hw - 0.03, y0 - 0.006, y0, -0.04, 0.04, '#ffe9c4', 1.7);
  },
  vitrine(c) {
    // a tall cabinet with a glass front and lit shelves, standing on the floor
    const { F, p, r } = c, { pbox, N, P } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, oak = c.wood;
    pbox(-hw, hw, 0, 0.1, -hd, hd, '#3a2a1e', 0.85, oak, SATIN);
    pbox(-hw, hw, h - 0.05, h, -hd, hd, '#3a2a1e', 0.9, oak, SATIN);
    pbox(-hw, -hw + 0.03, 0.1, h - 0.05, -hd, hd, '#3a2a1e', 0.9, oak, SATIN);
    pbox(hw - 0.03, hw, 0.1, h - 0.05, -hd, hd, '#3a2a1e', 0.9, oak, SATIN);
    pbox(-hw + 0.03, hw - 0.03, 0.1, h - 0.05, -hd, -hd + 0.015, '#2a2622', 0.8, null, SATIN);
    const shelves = 4, lvl = stockOf(p);
    for (let i = 1; i <= shelves; i++) {
      const y = 0.1 + i * (h - 0.2) / (shelves + 0.6);
      pbox(-hw + 0.03, hw - 0.03, y - 0.008, y, -hd + 0.015, hd - 0.03, '#dfe6e8', 0.9, null, GLOSS);
      pbox(-hw + 0.04, hw - 0.04, y + 0.3, y + 0.303, -hd + 0.02, -hd + 0.03, '#ffe9c4', 1.6);
      // a shop's cabinet carries its trade's goods (gl/room-shop.js); anyone else's, bottles
      if (p.stock) shopGoods(c, p.stock, -hw + 0.04, hw - 0.04, y, (h - 0.2) / (shelves + 0.6) - 0.03, -hd + 0.03, hd - 0.03, shelfKeep(lvl, i - 1, shelves));
      else bottles(c, -hw + 0.08, hw - 0.08, y, 0, Math.round((3 + Math.floor(r() * 3)) * shelfKeep(lvl, i - 1, shelves)));
    }
    c.K.quad(c.K.glass, [P(-hw + 0.03, 0.1, hd - 0.012), P(hw - 0.03, 0.1, hd - 0.012), P(hw - 0.03, h - 0.05, hd - 0.012), P(-hw + 0.03, h - 0.05, hd - 0.012)], N(0, 0, 1), [0.8, 0.86, 0.9], GLOSS, null, true);
    c.rod(P(-0.04, 1.0, hd + 0.01), P(-0.04, 1.22, hd + 0.01), 0.006, '#c9a24a', 1.05);
  },
  humidor(c) {
    // a climate case: graphite frame, cedar inside, smoked glass, racks of cigars lying
    // nose-out under cool light strips, a lit hygrometer readout and a card slot by the handle
    const { F, p, r } = c, { pbox, N, P } = F, hw = p.w / 2, hd = p.d / 2, h = p.h;
    const frame = '#1e2024', cedar = '#9a5a34', slat = '#b06a3e';
    pbox(-hw, hw, 0, 0.12, -hd, hd, frame, 0.85, null, METAL);
    pbox(-hw, hw, h - 0.07, h, -hd, hd, frame, 0.9, null, METAL);
    pbox(-hw, -hw + 0.035, 0.12, h - 0.07, -hd, hd, frame, 0.9, null, METAL);
    pbox(hw - 0.035, hw, 0.12, h - 0.07, -hd, hd, frame, 0.9, null, METAL);
    pbox(-hw + 0.035, hw - 0.035, 0.12, h - 0.07, -hd, -hd + 0.02, cedar, 0.85, null, SATIN);
    pbox(-hw + 0.035, -hw + 0.05, 0.12, h - 0.07, -hd + 0.02, hd - 0.03, cedar, 0.85, null, SATIN);
    pbox(hw - 0.05, hw - 0.035, 0.12, h - 0.07, -hd + 0.02, hd - 0.03, cedar, 0.85, null, SATIN);
    const racks = 5, x0 = -hw + 0.07, x1 = hw - 0.07, lvl = stockOf(p);
    for (let i = 0; i < racks; i++) {
      const y = 0.2 + i * (h - 0.36) / racks, keep = 0.92 * shelfKeep(lvl, i, racks);
      pbox(-hw + 0.05, hw - 0.05, y - 0.012, y, -hd + 0.02, hd - 0.04, slat, 0.95, null, SATIN);
      pbox(-hw + 0.05, hw - 0.05, y + 0.17, y + 0.174, -hd + 0.03, hd - 0.05, '#cfe8ff', 1.7);
      const n = Math.max(6, Math.round((x1 - x0) / 0.032));
      for (let row = 0; row < 2; row++) {
        const cy = y + 0.012 + row * 0.022;
        for (let k = 0; k < n; k++) {
          if (r() > keep) continue;
          const x = x0 + (k + 0.5 + row * 0.5) * (x1 - x0) / (n + 0.5), col = pick(r, ['#4a2a18', '#5a3420', '#3a2014', '#6a3e22']);
          c.rod(P(x, cy, -hd + 0.06), P(x, cy, hd - 0.08), 0.0105, col, 1, MATTE, 6);
          c.rod(P(x, cy, hd - 0.14), P(x, cy, hd - 0.12), 0.0112, i % 2 ? '#c9a24a' : '#18181a', 1.05, METAL, 6);
        }
      }
    }
    c.K.quad(c.K.glass, [P(-hw + 0.035, 0.12, hd - 0.012), P(hw - 0.035, 0.12, hd - 0.012), P(hw - 0.035, h - 0.07, hd - 0.012), P(-hw + 0.035, h - 0.07, hd - 0.012)], N(0, 0, 1), [0.42, 0.46, 0.5], GLOSS, null, true);
    c.rod(P(hw - 0.08, 0.7, hd + 0.012), P(hw - 0.08, 1.12, hd + 0.012), 0.007, '#c8ccd0', 1.05, METAL);
    pbox(-hw + 0.1, -hw + 0.3, h - 0.06, h - 0.02, hd - 0.004, hd + 0.004, '#0a0c10', 1, null, GLOSS);
    pbox(-hw + 0.12, -hw + 0.22, h - 0.05, h - 0.03, hd + 0.004, hd + 0.006, '#7ad8ff', 1.9);
    pbox(hw - 0.06, hw - 0.01, 0.5, 0.62, hd - 0.004, hd + 0.01, '#101216', 1, null, METAL);
    pbox(hw - 0.05, hw - 0.02, 0.6, 0.605, hd + 0.01, hd + 0.012, '#5aff9a', 1.8);
  },
  rack(c) {
    // a wire plate rack on the wall: two rails of bars with plates stood in it
    const { F, p, r } = c, hw = p.w / 2, hd = p.d / 2, y0 = HUNG_AT, y1 = y0 + p.h;
    for (const y of [y0, y0 + 0.08, y1 - 0.06]) for (const z of [-hd + 0.02, hd - 0.03]) c.rod(F.P(-hw, y, z), F.P(hw, y, z), 0.005, '#b8bcc0', 1, METAL, 4);
    const n = Math.round(p.w / 0.05);
    for (let i = 0; i <= n; i++) { const x = -hw + i * p.w / n; c.rod(F.P(x, y0, hd - 0.03), F.P(x, y0 + 0.2, hd - 0.03), 0.003, '#b8bcc0', 1, METAL, 4); }
    for (let i = 0; i < Math.round(6 * STOCK[stockOf(p)]); i++) {
      const x = -hw + 0.1 + i * (p.w - 0.2) / 5, [u, v] = F.P(x, 0, 0);
      void u; void v;
      c.R(...F.alongX(), x - 0.008, x + 0.008, -0.12, 0.12, y0 + 0.02, y0 + 0.26, 0.006, pick(r, ['#f2efe8', '#e4e0d4', '#c8d8d0']), 1, GLOSS);
    }
  },
  shelves(c) {
    // steel shelving: four uprights, shelves, and what's been put on them
    const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, n = Math.max(3, Math.round(h / 0.45)), lvl = stockOf(p);
    for (const [x, z] of [[-hw + 0.02, -hd + 0.02], [hw - 0.02, -hd + 0.02], [-hw + 0.02, hd - 0.02], [hw - 0.02, hd - 0.02]]) pbox(x - 0.016, x + 0.016, 0, h, z - 0.016, z + 0.016, '#6a6e74', 0.95, null, METAL);
    for (let i = 0; i < n; i++) {
      const y = 0.12 + i * (h - 0.16) / (n - 1);
      pbox(-hw, hw, y - 0.02, y, -hd, hd, '#7a7e84', 0.95, null, METAL);
      if (i === n - 1) continue;
      // a shop's shelving carries its trade's goods (gl/room-shop.js) in place of plain boxes
      if (p.stock) { shopGoods(c, p.stock, -hw + 0.02, hw - 0.02, y, (h - 0.16) / (n - 1) - 0.04, -hd + 0.04, hd - 0.04, shelfKeep(lvl, i, n - 1)); continue; }
      for (let x = -hw + 0.06; x < hw - 0.14;) {
        const w = 0.1 + r() * 0.2, t = 0.1 + r() * 0.22;
        if (r() < 0.8 * shelfKeep(lvl, i, n - 1)) pbox(x, x + w, y, y + t, -hd + 0.05, hd - 0.06, pick(r, ['#8a7a5a', '#6a5a4a', '#3a4a5a', '#c8c0a8', '#5a6a5a']), 0.95, null, MATTE);
        x += w + 0.02;
      }
    }
  },
  bookcase(c) {
    // a timber bookcase: sides, a top with a moulding, a plinth, a back, and shelves of books standing and lying,
    // with the odd pot or picture frame between them
    const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, t = 0.022, n = Math.max(4, Math.round((h - 0.12) / 0.36));
    const wood = c.wood || { t: 'roomOak', c: '#8a6a4a' }, wc = wood.c, inner = '#2a1e16';
    pbox(-hw + t, hw - t, 0.1, h - t, -hd, -hd + 0.012, inner, 0.85, null, MATTE);
    for (const x of [-hw, hw - t]) pbox(x, x + t, 0, h, -hd, hd, wc, 1, wood, SATIN);
    pbox(-hw - 0.015, hw + 0.015, h - t, h + 0.012, -hd, hd + 0.02, wc, 1.05, wood, SATIN);
    pbox(-hw + t, hw - t, 0, 0.1, -hd + 0.02, hd - 0.015, wc, 0.85, wood, SATIN);
    const BOOKS = ['#7a1f1a', '#1f3346', '#2a4a2a', '#c8a46a', '#3a2a1e', '#d8cdb8', '#4a1e2e', '#1a1a1a', '#5a6a7a', '#8a4a2a'];
    const lvl = stockOf(p);
    for (let i = 0; i < n; i++) {
      const y = 0.1 + i * (h - 0.1 - t) / n, top = 0.1 + (i + 1) * (h - 0.1 - t) / n - t;
      pbox(-hw + t, hw - t, y, y + t, -hd + 0.012, hd - 0.005, wc, 0.98, wood, SATIN);
      const fy = y + t, room = top - fy - 0.015;
      // a bookcase that's a container is filled from the left as far as its level (stockOf)
      const end = -hw + t + 0.01 + (p.w - 2 * t - 0.05) * shelfKeep(lvl, i, n);
      for (let x = -hw + t + 0.01; x < end;) {
        const k = r();
        if (k < 0.08 && x < hw - t - 0.16) {
          // a turned pot
          c.lat(x + 0.06, 0, [[0, fy], [0.04, fy], [0.055, fy + room * 0.4], [0.03, fy + room * 0.75], [0, fy + room * 0.75]], pick(r, ['#c46a2a', '#e8e2d6', '#2c4a72', '#6a7a5a']), 1, 14, GLOSS);
          x += 0.13;
        } else if (k < 0.16 && x < hw - t - 0.22) {
          // a stack lying flat
          let yy = fy;
          for (let j = 0; j < 2 + Math.floor(r() * 3); j++) { const bh = 0.025 + r() * 0.02; pbox(x, x + 0.18 + r() * 0.03, yy, yy + bh, -hd + 0.04, hd - 0.04 - r() * 0.04, pick(r, BOOKS), 0.9 + r() * 0.15, null, SATIN); yy += bh; }
          x += 0.24;
        } else if (k < 0.22) x += 0.04 + r() * 0.08;
        else {
          const bw = 0.02 + r() * 0.03, bh = Math.min(room, room * (0.62 + r() * 0.36));
          pbox(x, x + bw, fy, fy + bh, -hd + 0.03 + r() * 0.03, hd - 0.03, pick(r, BOOKS), 0.85 + r() * 0.2, null, SATIN);
          x += bw + 0.002;
        }
      }
    }
  },
  locker(c) {
    // a steel locker: a door with louvres, a hasp and a number plate
    const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, paint = pick(r, ['#5a6a6a', '#6a6a5a', '#4a5a6a', '#7a7468']);
    // open, a steel shell with a shelf, a rail of what's hung and boots on the floor; shut, a block
    if (c.K.mark) {
      const t = 0.012, x0 = -hw + t, x1 = hw - t, z0 = -hd + t, zf = hd - 0.02, shelf = h - 0.36, zm = (z0 + zf) / 2;
      const ci = insideOf(c), lvl = stockOf(p), S = STOCK[lvl];
      carcass(c, -hw, hw, 0, h, -hd, zf, t, paint, 0.75, null, METAL);
      pbox(x0, x1, shelf - 0.012, shelf, z0, zf - 0.01, paint, 0.85, null, METAL);
      c.rod(F.P(x0, shelf - 0.06, zm), F.P(x1, shelf - 0.06, zm), 0.009, '#c8ccd0', 1.05);
      if (lvl) {
        shelfGoods(ci, x0, x1, shelf, h - t - shelf - 0.02, z0, zf, S * 0.8);
        hanging(ci, x0 + 0.02, x1 - 0.02, shelf - 0.07, zm, S);
        // a pair of boots in one half full, and a holdall on a full one
        if (lvl >= 2) for (const dx of [0, 0.1]) { pbox(x0 + 0.05 + dx, x0 + 0.13 + dx, t, t + 0.05, zf - 0.32, zf - 0.04, '#2a241c', 0.9, null, LEATHER); pbox(x0 + 0.055 + dx, x0 + 0.125 + dx, t + 0.05, t + 0.24, zf - 0.32, zf - 0.2, '#2a241c', 0.85, null, LEATHER); }
        if (lvl === 3) c.R(...F.alongZ(), z0 + 0.04, zf - 0.04, x1 - 0.24, x1 - 0.02, t, t + 0.22, 0.05, { t: 'roomWeave', c: pick(ci.r, ['#3a4a2a', '#2a3a5a', '#5a2a2a']) }, 0.9, CLOTH);
      }
    } else pbox(-hw, hw, 0, h, -hd, hd - 0.02, paint, 0.9, null, METAL);
    // the door on hinges at the left, the hasp at the right
    c.K.mark?.('swing', { side: -1 });
    pbox(-hw + 0.02, hw - 0.02, 0.05, h - 0.03, hd - 0.02, hd - 0.004, paint, 0.97, null, METAL);
    for (let i = 0; i < 5; i++) { const y = h - 0.2 - i * 0.05; pbox(-hw + 0.12, hw - 0.12, y, y + 0.022, hd - 0.004, hd, '#1a1a1c', 0.9, null, METAL); }
    pbox(hw - 0.09, hw - 0.05, h * 0.5, h * 0.5 + 0.12, hd - 0.004, hd + 0.012, '#c8ccd0', 1.05, null, METAL);
    pbox(-0.06, 0.06, h - 0.1, h - 0.06, hd - 0.004, hd, '#d8d4c8', 1, null, SATIN);
    c.stain(0, h * 0.35, hd, 0.06);
    c.K.mark?.('body');
  },
  crate(c) {
    // a crate: slats round a box, a lid sat on it
    const { F, p } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, n = 3;
    // open (its lid lifting, room-mesh.js swingParts), a dark inside with what's packed in it; shut, a block
    if (c.K.mark) {
      const x0 = -hw + 0.02, x1 = hw - 0.02, z0 = -hd + 0.02, z1 = hd - 0.02, y0 = 0.02, y1 = h - 0.04;
      pbox(x0, x1, y0, y0 + 0.02, z0, z1, '#3a2a1e', 0.75);
      for (const [a, b, e, f] of [[x0, x1, z0, z0 + 0.01], [x0, x1, z1 - 0.01, z1], [x0, x0 + 0.01, z0, z1], [x1 - 0.01, x1, z0, z1]]) pbox(a, b, y0, y1, e, f, '#3a2a1e', 0.7);
      crateInside(insideOf(c), x0 + 0.01, x1 - 0.01, y0 + 0.02, y1, z0 + 0.01, z1 - 0.01, stockOf(p));
    } else pbox(-hw + 0.02, hw - 0.02, 0.02, h - 0.04, -hd + 0.02, hd - 0.02, '#3a2a1e', 0.75);
    for (let i = 0; i < n; i++) {
      const y = 0.03 + i * (h - 0.08) / n, t = (h - 0.08) / n - 0.018;
      pbox(-hw, hw, y, y + t, hd - 0.02, hd, '#8a6a4a', 0.95, c.wood, SATIN);
      pbox(-hw, hw, y, y + t, -hd, -hd + 0.02, '#8a6a4a', 0.95, c.wood, SATIN);
      pbox(-hw, -hw + 0.02, y, y + t, -hd, hd, '#8a6a4a', 0.92, c.wood, SATIN);
      pbox(hw - 0.02, hw, y, y + t, -hd, hd, '#8a6a4a', 0.92, c.wood, SATIN);
    }
    // the lid, hinged along its back edge
    c.K.mark?.('swing', { lid: true });
    pbox(-hw - 0.01, hw + 0.01, h - 0.03, h, -hd - 0.01, hd + 0.01, '#8a6a4a', 1, c.wood, SATIN);
    c.K.mark?.('body');
  },
  column(c) {
    // a tall freezer to stand beside a fridge: one door, a bar handle, a lamp at the top
    const { F, p } = c, { pbox, alongY } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, zf = hd - 0.04, steel = { t: 'roomSteel', c: '#d0d4d8' };
    // hollow, the cold room inside going back to the cabinet's back wall (room-mesh.js coldShell)
    const wl = c.COLD_WALL ?? 0.04;
    if (c.coldShell) c.coldShell({ hw, hd, h, zf, c: steel, k: 0.96, surf: METAL });
    else c.R(...alongY(), 0.06, h, -hw + 0.008, hw - 0.008, -hd, zf, 0.03, steel, 0.96, METAL);
    pbox(-hw + 0.02, hw - 0.02, 0, 0.06, -hd + 0.04, zf - 0.05, '#141414', 0.9);
    c.coldInside?.(-hw + 0.01 + wl, hw - 0.01 - wl, 0.06 + wl, h - wl, zf, true, -hd + wl);
    // the door, its handle and its read-out swing together, on hinges at the left, its bins on the inside
    c.K.mark?.('swing', { side: -1 });
    c.coldDoor?.(-hw + 0.01, hw - 0.01, 0.07, h - 0.015, zf, true);
    c.R(...alongY(), 0.07, h - 0.015, -hw + 0.01, hw - 0.01, zf, zf + 0.035, 0.012, steel, 1.02, METAL);
    const hx = hw - 0.07;
    c.rod(F.P(hx, h * 0.35, zf + 0.06), F.P(hx, h * 0.8, zf + 0.06), 0.012, '#e0e4e8', 1.1);
    for (const y of [h * 0.35, h * 0.8]) c.rod(F.P(hx, y, zf + 0.035), F.P(hx, y, zf + 0.06), 0.008, '#e0e4e8', 1.1);
    pbox(-0.05, 0.05, h - 0.12, h - 0.09, zf + 0.035, zf + 0.037, '#0a1a24', 1, null, GLOSS);
    pbox(-0.04, 0.0, h - 0.113, h - 0.097, zf + 0.037, zf + 0.0385, '#7ad8ff', 1.6);
    c.K.mark?.('body');
  },

  // ── kitchen ───────────────────────────────────────────────────────────────────────────────────
  kitchen(c) {
    // a sink let into a run of base units against the wall, where the plumbing is: the bowl at one end with its tap
    // behind it, and the drainer past it (on your left as you stand at it). In a studio the units are the kitchen's own (room-mesh.js drawKitchen
    // hands over its grade and fronts), so the sink's stretch of the run matches the units either side of it.
    const { p, L } = c, hw = p.w / 2, hd = p.d / 2, s = sinkTier(c), [bw, bd] = SINK_BOWL[s];
    const studio = !!(L?.spec?.plan && !p.annex), g = studio ? (c.fine ? 3 : L.spec.kitchen?.grade ?? 2) : kitchenGrade(c);
    // the tap at the back on the wall's pipes, the bowl's back edge just past where its spout runs
    const lip = s === 2 ? 0.035 : 0.02, tz = -hd + 0.075, z = tz + 0.06 + lip + bd / 2;
    // the bowl at the -x end when there's a drainer's width beside it, else in the middle
    const x = p.w >= bw + 0.5 && s > 0 ? -hw + 0.08 + lip + bw / 2 : 0;
    const top = baseRun(c, p.h, { grade: g, hole: [x - bw / 2, x + bw / 2, z - bd / 2, z + bd / 2], ...(c.studioFront && !c.front ? { front: c.studioFront } : {}) });
    // what stands on this worktop (a kettle, a microwave: room-layout.js placeSpot `on`), from the -x end of the first
    const on = (L?.placed || []).filter((o) => o.on != null && o.on === p.id).map((o) => (Number(o.spot?.x) || 0) - (o.w || 0) / 2);
    sinkIn(c, s, x, z, bw, bd, top, on.length ? Math.min(...on) : Infinity);
    const reach = z - tz;
    if (s === 0) pillarTaps(c, x, top, tz);
    else if (s === 1) monoMixer(c, x, top, tz, reach);
    else if (s === 2) bridgeTap(c, x, top, tz, reach);
    else pullDown(c, x, top, tz, reach, x - bw / 2 - 0.06 > -hw + 0.04 ? x - bw / 2 - 0.06 : x + bw / 2 + 0.08);
    if (s < 3 && !c.fine) {
      // a bottle of washing-up liquid at the back, past the drainer, or on a slum sink at the cold end, clear of the grips
      const bx = s === 0 ? Math.max(-hw + 0.06, x - bw / 2 - 0.08) : Math.min(hw - 0.06, x + bw / 2 + 0.3);
      c.lat(bx, tz + 0.04, [[0, top], [0.03, top], [0.03, top + 0.15], [0.012, top + 0.19], [0, top + 0.19]], c.pick(['#3aa84a', '#d8a83a', '#2a6ad8']), 0.95, 10, GLOSS);
    }
  },
  trough(c) {
    // a long steel trough on legs, with two taps along its back
    const { F, p } = c, hw = p.w / 2, hd = p.d / 2, y = p.h;
    for (const [x, z] of [[-hw + 0.05, -hd + 0.05], [hw - 0.05, -hd + 0.05], [-hw + 0.05, hd - 0.05], [hw - 0.05, hd - 0.05]]) c.rod(F.P(x, 0, z), F.P(x, y - 0.2, z), 0.018, '#8a9098', 0.95);
    hollow(c, -hw, hw, -hd, hd, y, y - 0.18, 0.025, '#b8bcc0', '#8e9298', 1, METAL);
    for (const x of [-hw * 0.5, hw * 0.5]) tap(c, x, y, -hd + 0.015, 0.2);
  },
  basin(c) {
    // a bathroom basin on the wall with a mirror over it. Fine: a sculpted stone bowl on a floating
    // slab and a mirror lit from behind. Plain: a china basin on a pedestal and a bare mirror
    const { F, p } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, y = p.h, spa = spaOf(c);
    if (c.fine) {
      pbox(-hw, hw, y - 0.14, y - 0.1, -hd, hd, '#8a8c8e', 1, STONE, SATIN);
      hollow(c, -hw + 0.06, hw - 0.06, -hd + 0.1, hd - 0.04, y, y - 0.1, 0.03, STONE, '#6a6c70', 1, SATIN);
      tap(c, 0, y - 0.1, -hd + 0.05, 0.2, spa ? BRASS : '#2a2c30');
      pbox(-hw + 0.02, hw - 0.02, 1.2, 1.95, -hd, -hd + 0.012, '#1a1a1c', 1, null, SATIN);
      mirrorPane(c, -hw + 0.02, hw - 0.02, 1.2, 1.95, -hd + 0.013);
      pbox(-hw - 0.012, hw + 0.012, 1.188, 1.2, -hd, -hd + 0.004, '#ffe9c4', 1.7);
      pbox(-hw - 0.012, hw + 0.012, 1.95, 1.962, -hd, -hd + 0.004, '#ffe9c4', 1.7);
    } else {
      c.lat(0, -hd + 0.14, [[0.12, 0], [0.09, 0.03], [0.07, 0.3], [0.09, y - 0.14], [0, y - 0.14]], '#e8e4da', 0.96, 16, GLOSS);
      c.R(...F.alongX(), -hw, hw, -hd, hd, y - 0.14, y, 0.05, '#e8e4da', 0.98, GLOSS);
      pbox(-hw + 0.08, hw - 0.08, y + 0.001, y + 0.0025, -hd + 0.1, hd - 0.08, '#9aa2a8', 0.5, null, GLOSS);
      for (const x of [-0.08, 0.08]) c.lat(x, -hd + 0.05, [[0.016, y], [0.012, y + 0.06], [0.022, y + 0.07], [0, y + 0.08]], '#c8ccd0', 1.05, 8, METAL);
      // a bare mirror on four steel screw caps
      pbox(-hw + 0.04, hw - 0.04, 1.2, 1.75, -hd, -hd + 0.006, '#2a2c30', 1, null, SATIN);
      mirrorPane(c, -hw + 0.04, hw - 0.04, 1.2, 1.75, -hd + 0.007);
      for (const [x, yy] of [[-hw + 0.07, 1.23], [hw - 0.07, 1.23], [-hw + 0.07, 1.72], [hw - 0.07, 1.72]]) pbox(x - 0.008, x + 0.008, yy - 0.008, yy + 0.008, -hd + 0.007, -hd + 0.012, '#c8ccd0', 1.05, null, METAL);
    }
  },
  vanity(c) {
    // a floating vanity: a walnut cabinet off the floor with a strip of light under it, two banks of drawers
    // with a slim pull along each, a slab of stone on top with a vessel basin standing on it (two on a top
    // 1.2 m or wider) and a spout out of the wall over each, and a mirror the width of the top, stood off the
    // wall on a hidden frame and lit round its edge from behind. In a spa en-suite the metal is brass, the top
    // is marble and the mirror has a brass edge.
    const { F, p } = c, { pbox, P } = F, hw = p.w / 2, hd = p.d / 2, y = p.h, spa = spaOf(c);
    const metal = spa ? BRASS : c.fine ? '#2a2c30' : '#c8ccd0';
    const wood = { t: 'roomOak', c: c.fine ? '#6a4630' : '#9a7a5a' };
    const slab = spa ? { t: 'roomMarble', c: '#f2eee6' } : c.fine ? STONE : { t: 'roomStone', c: '#d8d4cc' };
    const b0 = 0.3, b1 = y - 0.045, front = hd - 0.025;
    // the cabinet, then the light under its front edge
    pbox(-hw + 0.015, hw - 0.015, b0, b1, -hd, front, '#ffffff', 0.86, wood, SATIN);
    pbox(-hw + 0.05, hw - 0.05, b0 - 0.008, b0, front - 0.07, front - 0.04, '#ffe2b0', 1.8);
    // the drawers: a bank under each basin, two deep, with a shadow gap round each front
    const xs = p.w >= 1.2 ? [-hw / 2, hw / 2] : [0], bw = p.w / xs.length, mid = b0 + (b1 - b0) * 0.48;
    for (const x of xs) {
      for (const [y0, y1] of [[b0 + 0.008, mid - 0.004], [mid + 0.004, b1 - 0.008]]) {
        pbox(x - bw / 2 + 0.022, x + bw / 2 - 0.022, y0, y1, front, front + 0.018, '#ffffff', 0.95, wood, SATIN);
        pbox(x - bw * 0.22, x + bw * 0.22, y1 - 0.034, y1 - 0.022, front + 0.018, front + 0.03, metal, 1.05, null, METAL);
      }
    }
    // the top: four centimetres of stone, a centimetre proud of the drawers
    pbox(-hw, hw, b1, y, -hd, hd, '#ffffff', 1, slab, spa ? GLOSS : SATIN);
    // a vessel basin on it at each bank: a turned bowl, its wall thick at the rim, and a waste in the bottom
    const bowl = spa ? '#f4f1ea' : c.fine ? '#d8d6d0' : '#eceae4', r = Math.min(0.2, bw / 2 - 0.08);
    for (const x of xs) {
      c.lat(x, 0.02, [[0, y], [r * 0.55, y], [r * 0.92, y + 0.04], [r, y + 0.12], [r * 0.93, y + 0.125], [r * 0.86, y + 0.05], [r * 0.5, y + 0.022], [0, y + 0.018]], bowl, 1, 28, GLOSS);
      c.lat(x, 0.02, [[0, y + 0.019], [0.022, y + 0.019], [0.022, y + 0.021], [0, y + 0.021]], metal, 1.05, 12, METAL);
      // the spout out of the wall over it, on a round plate, and its lever beside it
      const sy = y + 0.3, reach = 0.17 + r * 0.6;
      pbox(x - 0.032, x + 0.032, sy - 0.032, sy + 0.032, -hd, -hd + 0.008, metal, 1.05, null, METAL);
      c.rod(P(x, sy, -hd + 0.005), P(x, sy, -hd + reach), 0.011, metal, 1.08, METAL, 10);
      c.rod(P(x, sy, -hd + reach), P(x, sy - 0.03, -hd + reach + 0.01), 0.011, metal, 1.08, METAL, 10);
      c.rod(P(x + 0.09, sy + 0.01, -hd + 0.005), P(x + 0.09, sy + 0.01, -hd + 0.07), 0.009, metal, 1.08, METAL, 8);
      c.rod(P(x + 0.09, sy + 0.01, -hd + 0.07), P(x + 0.13, sy + 0.01, -hd + 0.08), 0.007, metal, 1.08, METAL, 8);
    }
    // the mirror: the top's width, from a span above the spouts up to two metres, three centimetres off the wall
    // on a dark frame, with a band of warm light round it on the wall behind
    const m0 = y + 0.42, m1 = Math.max(m0 + 0.5, Math.min(2.05, (c.L?.h || 2.6) - 0.3)), mx = hw - 0.03, mz = -hd + 0.032;
    pbox(-mx + 0.02, mx - 0.02, m0 + 0.02, m1 - 0.02, -hd, -hd + 0.004, '#ffe2b0', 1.7);
    pbox(-mx + 0.04, mx - 0.04, m0 + 0.04, m1 - 0.04, -hd + 0.004, mz - 0.002, '#141416', 1, null, SATIN);
    mirrorPane(c, -mx, mx, m0, m1, mz);
    if (spa) for (const [a, b, e, f] of [[-mx - 0.006, mx + 0.006, m0 - 0.006, m0], [-mx - 0.006, mx + 0.006, m1, m1 + 0.006], [-mx - 0.006, -mx, m0, m1], [mx, mx + 0.006, m0, m1]]) pbox(a, b, e, f, mz - 0.012, mz + 0.002, BRASS, 1.05, null, METAL);
    // what's on it: a soap pump between the bowls, and a hand towel folded at one end; in a fine room a
    // stem of white orchid in a glass at the other
    const pumpX = xs.length > 1 ? 0 : hw - 0.12;
    c.lat(pumpX, -hd + 0.12, [[0, y], [0.032, y], [0.034, y + 0.12], [0.026, y + 0.14], [0.01, y + 0.15], [0.01, y + 0.18], [0, y + 0.18]], spa ? '#2a2420' : '#e8e4da', 1, 14, GLOSS);
    c.rod(P(pumpX, y + 0.175, -hd + 0.12), P(pumpX, y + 0.175, -hd + 0.18), 0.006, metal, 1.05, METAL, 6);
    const tx = xs.length > 1 ? -hw + 0.13 : -hw + 0.12;
    for (let i = 0; i < 2; i++) pbox(tx - 0.1, tx + 0.1, y + i * 0.03, y + i * 0.03 + 0.028, -hd + 0.08, -hd + 0.3, '#ffffff', 0.97, { t: 'roomWeave', c: spa ? '#efe9de' : '#e2ddd2' }, CLOTH);
    if (c.fine) {
      const ox = xs.length > 1 ? hw - 0.1 : -hw + 0.12, oz = xs.length > 1 ? -hd + 0.12 : hd - 0.12;
      c.lat(ox, oz, [[0, y], [0.035, y], [0.035, y + 0.11], [0, y + 0.11]], '#cfe2e6', 0.8, 12, GLOSS);
      c.rod(P(ox, y + 0.05, oz), P(ox - 0.02, y + 0.36, oz + 0.01), 0.004, '#4a6a2a', 0.9, SATIN, 5);
      for (let i = 0; i < 4; i++) { const t = 0.22 + i * 0.045, px = ox - 0.02 * (t / 0.36) + (i % 2 ? 0.04 : -0.035); c.lat(px, oz + 0.01, [[0, y + t], [0.028, y + t + 0.004], [0.03, y + t + 0.012], [0, y + t + 0.016]], '#f6f2f4', 1.08, 10, SATIN); }
    }
  },
  seam(c) {
    // an induction hob let into a stone worktop: a run of base units and a black glass strip with its
    // zones marked in fine light
    const { p } = c, { pbox } = c.F, hw = p.w / 2, hd = p.d / 2, top = baseRun(c, p.h, { doors: 2 });
    pbox(-hw + 0.1, hw - 0.1, top, top + 0.003, -hd + 0.07, hd - 0.08, '#0a0b0d', 0.9, null, GLOSS);
    const n = Math.max(2, Math.round(p.w / 0.32));
    for (let i = 0; i < n; i++) { const x = -hw + 0.16 + (i + 0.5) * (p.w - 0.32) / n; c.lat(x, 0, [[0.085, top + 0.0032], [0.09, top + 0.0032], [0.09, top + 0.0036], [0.085, top + 0.0036]], '#7a2a1a', 1.3, 24); }
    pbox(-0.06, 0.06, top + 0.003, top + 0.0036, hd - 0.14, hd - 0.12, '#ff6a2a', 1.6);
  },
  kettle(c) {
    // a kettle on its base, on a worktop or wherever it was left
    const y = c.p.rise || 0, { F } = c, col = c.fine ? '#2a2c30' : c.pick(['#c8ccd0', '#d8d4c8', '#c83a2a']);
    c.lat(0, 0, [[0, y], [0.085, y], [0.088, y + 0.02], [0, y + 0.022]], '#1a1a1c', 0.9, 16, SATIN);
    c.lat(0, 0, [[0, y + 0.022], [0.08, y + 0.022], [0.088, y + 0.05], [0.07, y + 0.17], [0.055, y + 0.2], [0.03, y + 0.21], [0, y + 0.215]], col, 1, 18, c.fine ? SATIN : METAL);
    c.rod(F.P(0, y + 0.19, -0.05), F.P(0, y + 0.2, -0.13), 0.011, '#1a1a1c', 0.9, SATIN);
    c.rod(F.P(0, y + 0.2, -0.13), F.P(0, y + 0.06, -0.12), 0.011, '#1a1a1c', 0.9, SATIN);
    c.rod(F.P(0, y + 0.15, 0.06), F.P(0, y + 0.2, 0.11), 0.012, col, 1, METAL);
  },
  press(c) {
    // a machine for coffee: a square body, a bean hopper, two spouts over a drip tray, a lit panel
    const y = c.p.rise || 0, { F, p } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h;
    pbox(-hw, hw, y, y + h * 0.82, -hd, hd - 0.06, '#26282c', 0.92, null, SATIN);
    pbox(-hw, hw, y + h * 0.6, y + h * 0.82, hd - 0.06, hd, '#26282c', 0.96, null, SATIN);
    pbox(-hw + 0.02, hw - 0.02, y, y + 0.03, hd - 0.1, hd, '#c8ccd0', 1, null, METAL);
    c.lat(0, 0, [[0.05, y + h * 0.82], [0.07, y + h], [0, y + h]], '#4a3a2a', 0.8, 12, GLOSS);
    pbox(-hw + 0.03, hw - 0.03, y + h * 0.66, y + h * 0.78, hd, hd + 0.002, '#0a1a24', 1, null, GLOSS);
    pbox(-hw + 0.05, hw * 0.3, y + h * 0.7, y + h * 0.74, hd + 0.002, hd + 0.003, '#7ad8ff', 1.6);
    for (const x of [-0.03, 0.03]) c.rod(F.P(x, y + h * 0.6, hd - 0.03), F.P(x, y + h * 0.5, hd - 0.03), 0.008, '#c8ccd0', 1.05);
  },
  bar(c) {
    // a saloon's (`look.dress: 'saloon'`) is panelled mahogany under a padded rail (gl/room-saloon.js)
    if (c.p.dress === 'saloon') return saloonBar(c);
    // the Cherry Pit's: leather, bronze and black terrazzo, with cherry lamps (gl/room-club.js)
    if (c.p.dress === 'cherry') return cherryBar(c);
    // a bar you stand at: a reeded oak front under a slab that comes down both ends to the floor, a
    // brass rail for your foot, a line of light under the lip. Its front faces whoever's drinking
    // In a club (spec.club) it's chipped black laminate with red light under the lip and a chrome rail
    const { F, p, r } = c, { pbox, P } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, club = !!c.L?.spec?.club;
    const oak = club ? null : { t: 'roomOak', c: '#6a4a30' }, front = club ? '#141216' : '#4a3020', slab = club ? null : c.fine ? { t: 'roomStone', c: '#e0dcd2' } : { t: 'roomConcrete', c: '#b8b4ac' }, slabC = club ? '#1c1a1e' : '#ffffff', brass = club ? '#c8ccd0' : '#b8923e';
    pbox(-hw + 0.08, hw - 0.08, 0, 0.1, -hd + 0.04, hd - 0.14, '#101012', 0.9);
    pbox(-hw + 0.06, hw - 0.06, 0.1, h - 0.05, -hd + 0.04, hd - 0.1, front, 0.9, oak, SATIN);
    const n = Math.round((p.w - 0.12) / 0.075);
    for (let i = 0; i < n; i++) { const x0 = -hw + 0.06 + i * (p.w - 0.12) / n, x1 = x0 + (p.w - 0.12) / n - 0.012; pbox(x0, x1, 0.1, h - 0.05, hd - 0.1, hd - 0.075, front, 1, oak, club ? GLOSS : SATIN); }
    for (const x of [-hw, hw - 0.06]) pbox(x, x + 0.06, 0, h - 0.05, -hd, hd, slabC, 1, slab, SATIN);
    pbox(-hw, hw, h - 0.05, h, -hd, hd, slabC, 1, slab, club ? GLOSS : SATIN);
    pbox(-hw + 0.08, hw - 0.08, h - 0.072, h - 0.056, hd - 0.075, hd - 0.05, club ? '#ff2a4a' : '#ffd9a0', club ? 1.8 : 1.5);
    if (club) for (let i = 0; i < 5; i++) { const x = -hw + 0.2 + r() * (p.w - 0.4); pbox(x - 0.06, x + 0.06, h - 0.04, h + 0.001, hd - 0.01, hd + 0.001, '#5a5660', 0.9, null, MATTE); }
    c.rod(P(-hw + 0.1, 0.2, hd - 0.03), P(hw - 0.1, 0.2, hd - 0.03), 0.015, brass, 1.05);
    for (const x of [-hw + 0.3, 0, hw - 0.3]) c.rod(P(x, 0.2, hd - 0.03), P(x, 0.2, hd - 0.09), 0.01, brass, 1.05);
    // a decanter of something amber and two tumblers
    const dx = -hw * 0.35;
    c.lat(dx, 0.02, [[0, h], [0.075, h], [0.085, h + 0.06], [0.07, h + 0.15], [0.026, h + 0.19], [0.024, h + 0.25], [0.032, h + 0.26], [0, h + 0.27]], '#a8641a', 1, 12, GLOSS);
    c.lat(dx, 0.02, [[0, h + 0.27], [0.024, h + 0.27], [0.024, h + 0.3], [0, h + 0.31]], '#dfe6e8', 1, 8, GLOSS);
    for (const [x, z] of [[dx + 0.26, 0.1], [dx + 0.44, -0.04]]) c.lat(x, z, [[0, h], [0.04, h], [0.044, h + 0.09], [0.04, h + 0.09], [0.036, h + 0.016], [0, h + 0.016]], '#dfe6e8', 1, 12, GLOSS);
  },
  // ── a club ─────────────────────────────────────────────────────────────────────────────────────
  stage(c) {
    // a dancer's stage: a block of scuffed acrylic lit red from inside, a black lip round its top, a
    // line of light along its front foot and one chrome pole at the middle of its front half
    const { F, p } = c, { pbox, P } = F, hw = p.w / 2, hd = p.d / 2, h = p.h;
    pbox(-hw, hw, 0, h - 0.05, -hd, hd, '#7a1022', 1.25, null, GLOSS);
    pbox(-hw, hw, h - 0.05, h, -hd, hd, '#c02038', 1.35, null, GLOSS);
    pbox(-hw, hw, h - 0.02, h + 0.01, hd - 0.05, hd, '#101012', 0.9, null, GLOSS);
    pbox(-hw, hw, 0, 0.03, hd, hd + 0.01, '#ff3a5a', 1.6);
    for (let i = 0; i < 9; i++) { const x = -hw + 0.3 + c.r() * (p.w - 0.6), z = -hd + 0.2 + c.r() * (p.d - 0.4); pbox(x - 0.25, x + 0.25, h + 0.001, h + 0.003, z - 0.004, z + 0.004, '#e8c8d0', 0.8, null, MATTE); }
    c.rod(P(0, h, hd * 0.2), P(0, h + 3.1, hd * 0.2), 0.024, '#dfe2e6', 1.2, METAL, 10);
    // a flight of steps up its front at each end, in the same acrylic, each tread's nosing lit, a chrome rail on the
    // outer side. Only on a stage tall and wide enough to need them. (They stand in front of the piece's footprint)
    if (h >= 0.45 && p.w >= 3) {
      const n = Math.max(2, Math.round(h / 0.22)), rise = h / n, run = 0.3, sw = 0.9;
      for (const sx of [-1, 1]) {
        const x0 = sx < 0 ? -hw + 0.15 : hw - 0.15 - sw, x1 = x0 + sw, out = sx < 0 ? x0 : x1;
        for (let i = 0; i < n; i++) {
          const top = rise * (n - i), z0 = hd + i * run, z1 = z0 + run;
          pbox(x0, x1, 0, top - 0.04, z0, z1, '#7a1022', 1.25, null, GLOSS);
          pbox(x0, x1, top - 0.04, top, z0, z1, '#c02038', 1.35, null, GLOSS);
          pbox(x0, x1, top - 0.03, top - 0.01, z1 - 0.01, z1 + 0.003, '#ff3a5a', 1.6);
        }
        const zb = hd + n * run - 0.15;
        c.rod(P(out, rise + 0.9, zb), P(out, h + 0.9, hd + 0.1), 0.02, '#dfe2e6', 1.2, METAL, 8);
        c.rod(P(out, 0, zb), P(out, rise + 0.9, zb), 0.02, '#dfe2e6', 1.2, METAL, 8);
        c.rod(P(out, h, hd + 0.1), P(out, h + 0.9, hd + 0.1), 0.02, '#dfe2e6', 1.2, METAL, 8);
      }
    }
  },
  runway(c) {
    // the stage carried on out into the room: where the floor's under it, a block like the stage;
    // where a pit's under it, a slab on chrome legs, so whoever's down there sits under the dancer.
    // A pole at its tip
    const { F, p } = c, { pbox, P } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, S = c.L?.spec, t = 0.14;
    const below = (z) => { const [u, v] = P(0, 0, z), q = S?.pit; if (!q?.round) return 0; const d = Math.hypot(u - q.cu, v - q.cv); return d >= q.r ? 0 : d < q.r - q.step ? -q.depth : -q.depth / 2; };
    const n = Math.max(2, Math.round(p.d / 0.25));
    for (let i = 0; i < n; i++) {
      const z0 = -hd + i * p.d / n, z1 = z0 + p.d / n, y = below((z0 + z1) / 2);
      if (y === 0) pbox(-hw, hw, 0, h - t, z0, z1, '#7a1022', 1.25, null, GLOSS);
      else if (i % 3 === 0) for (const x of [-hw + 0.1, hw - 0.1]) c.rod(P(x, y, (z0 + z1) / 2), P(x, h - t, (z0 + z1) / 2), 0.035, '#dfe2e6', 1.15, METAL, 8);
    }
    pbox(-hw, hw, h - t, h, -hd, hd, '#c02038', 1.35, null, GLOSS);
    pbox(-hw - 0.01, hw + 0.01, h - t - 0.02, h - t, -hd, hd, '#ff3a5a', 1.6);
    c.rod(P(0, h, hd - 0.35), P(0, h + 3.1, hd - 0.35), 0.024, '#dfe2e6', 1.2, METAL, 10);
  },
  banquette(c) {
    // a ring of red vinyl round the wall of a round pit, its back against the riser, open at the
    // front for the way in. Drawn round the piece's middle in short straight runs
    const { F, p, r } = c, { P, N } = F, R = p.w / 2, gap = 50 * Math.PI / 180, n = 48, seatD = 0.6, sy = 0.44, back = 0.95;
    const vinyl = pick(r, ['#8a1424', '#7a1a2a']);
    for (let i = 0; i < n; i++) {
      const a0 = gap / 2 + i * (2 * Math.PI - gap) / n, a1 = gap / 2 + (i + 1) * (2 * Math.PI - gap) / n;
      const ring = (rad, y, a) => P(Math.sin(a) * rad, y, Math.cos(a) * rad);
      const am = (a0 + a1) / 2, inward = N(-Math.sin(am), 0, -Math.cos(am)), lean = N(-Math.sin(am) * 0.95, 0.3, -Math.cos(am) * 0.95);
      const ps = (r0, r1, y) => [ring(r0, y, a0), ring(r0, y, a1), ring(r1, y, a1), ring(r1, y, a0)];
      // the seat's top, its front, and the back's face toward the pit
      c.K.quad(c.K.solid, ps(R - seatD, R, sy), N(0, 1, 0), c.K.C(vinyl, c.tired(1)), LEATHER);
      c.K.quad(c.K.solid, [ring(R - seatD, 0, a0), ring(R - seatD, 0, a1), ring(R - seatD, sy, a1), ring(R - seatD, sy, a0)], inward, c.K.C('#3a0a12', 0.9), LEATHER);
      c.K.quad(c.K.solid, [ring(R - 0.18, sy, a0), ring(R - 0.18, sy, a1), ring(R - 0.18, back, a1), ring(R - 0.18, back, a0)], lean, c.K.C(vinyl, c.tired(0.92)), LEATHER);
      if (i % 6 === 3 && c.wear > 0.3) c.K.quad(c.K.solid, ps(R - 0.42, R - 0.3, sy + 0.003), N(0, 1, 0), c.K.C('#c8b890', 0.9), CLOTH);
    }
  },
  hearth(c) {
    // a fireplace: a chimney breast of honed black stone up to the height of the piece, standing on its
    // own kerb, with a firebox let into it. The flames are two sheets (FIRE) that gl/room-sky.js burns
    const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, kerb = 0.1, zf = hd - 0.2, ox = hw - 0.5, y0 = 0.42, y1 = Math.min(1.16, h - 0.3);
    const rock = { t: 'roomStone', c: c.fine ? '#62646a' : '#6a6864' }, back = -hd + 0.1;
    pbox(-hw, hw, 0, kerb, -hd, hd, '#ffffff', 1, rock, SATIN);
    pbox(-hw, -ox, kerb, y1, -hd, zf, '#ffffff', 1, rock, SATIN);
    pbox(ox, hw, kerb, y1, -hd, zf, '#ffffff', 1, rock, SATIN);
    pbox(-ox, ox, kerb, y0, -hd, zf, '#ffffff', 1, rock, SATIN);
    pbox(-hw, hw, y1, h, -hd, zf, '#ffffff', 1, rock, SATIN);
    // a gas firebox: black ribbed liner, a steel burner trough, a bed of coals with three logs on it
    pbox(-ox, ox, y0, y1, -hd, back, '#0c0c0e', 0.9, null, MATTE);
    pbox(-ox, ox, y1 - 0.02, y1, back, zf - 0.02, '#141416', 0.9, null, MATTE);
    for (let i = 1; i < 6; i++) { const y = y0 + (y1 - y0) * i / 6; pbox(-ox + 0.01, ox - 0.01, y - 0.006, y + 0.006, back, back + 0.008, '#1a1a1d', 0.9, null, SATIN); }
    pbox(-ox + 0.01, ox - 0.01, y0, y0 + 0.05, back, zf - 0.02, '#16161a', 0.9, null, METAL);
    const mid = (back + zf) / 2;
    pbox(-ox + 0.06, ox - 0.06, y0 + 0.05, y0 + 0.062, mid - 0.025, mid + 0.025, '#5a5c60', 1, null, METAL);
    // the coals: one flat sheet the renderer heats with the dial (FIRE, sheet 8), and no stones
    const { P, N } = F, bed = y0 + 0.05;
    c.K.quad(c.K.glass, [P(-ox + 0.05, bed + 0.014, mid + 0.13), P(ox - 0.05, bed + 0.014, mid + 0.13), P(ox - 0.05, bed + 0.014, mid - 0.13), P(-ox + 0.05, bed + 0.014, mid - 0.13)], N(0, 1, 0), [1, 1, 1], FIRE, [[8, 0], [9, 0], [9, 1], [8, 1]], true);
    // three charred logs, two along the burner and a shorter one across the top of them, each with
    // paler sawn ends and a split or two burnt red
    const CHAR = '#1c1410', END = '#4a3222', SPLIT = '#8a200a';
    for (const [x0, x1, ya, yb, z0, z1] of [[-ox + 0.08, ox - 0.12, bed + 0.014, bed + 0.1, mid - 0.115, mid - 0.03], [-ox + 0.13, ox - 0.07, bed + 0.014, bed + 0.09, mid + 0.04, mid + 0.115], [-ox + 0.2, ox - 0.24, bed + 0.092, bed + 0.165, mid - 0.05, mid + 0.03]]) {
      pbox(x0, x1, ya, yb, z0, z1, CHAR, 1, null, MATTE);
      pbox(x0 - 0.004, x0, ya + 0.008, yb - 0.008, z0 + 0.008, z1 - 0.008, END, 1, null, MATTE);
      pbox(x1, x1 + 0.004, ya + 0.008, yb - 0.008, z0 + 0.008, z1 - 0.008, END, 1, null, MATTE);
      for (let i = 0; i < 3; i++) { const x = x0 + (x1 - x0) * (0.15 + 0.3 * i + r() * 0.1), y = ya + (yb - ya) * (0.3 + r() * 0.4); pbox(x, x + 0.05 + r() * 0.06, y, y + 0.008, z1, z1 + 0.002, SPLIT, 1, null, MATTE); }
    }
    // a pilot hood at the left of the burner
    pbox(-ox + 0.04, -ox + 0.1, bed, bed + 0.035, mid - 0.02, mid + 0.02, '#8a8c90', 1, null, METAL);
    // the sheets of flame (FIRE), and a glow sheet on the liner behind them. Their uv is 0..1 up and
    // across plus twice the sheet: 4 is the glow; 0, 2 and 10 to 16 are flames (gl/room-sky.js). Six
    // flames at different depths, two of them crossed on the slant, so the fire has a body you can walk
    // round and the cels slide past each other as your head moves. Drawn back to front, since glass
    // writes no depth
    const base = bed + 0.01, top = y1 - 0.03, sheet = (pts, i) => c.K.quad(c.K.glass, pts, N(0, 0, 1), [1, 1, 1], FIRE, [[i, 0], [i + 1, 0], [i + 1, 1], [i, 1]], true);
    const flat = (z, i, b, xa = -ox + 0.04, xb = ox - 0.04) => sheet([P(xa, b, z), P(xb, b, z), P(xb, top, z), P(xa, top, z)], i);
    flat(back + 0.012, 4, base - 0.05);
    flat(mid - 0.1, 10, base, -ox + 0.06, ox - 0.06);
    sheet([P(-ox + 0.06, base, mid + 0.07), P(0.04, base, mid - 0.08), P(0.04, top, mid - 0.08), P(-ox + 0.06, top, mid + 0.07)], 12);
    sheet([P(-0.04, base, mid - 0.08), P(ox - 0.06, base, mid + 0.07), P(ox - 0.06, top, mid + 0.07), P(-0.04, top, mid - 0.08)], 14);
    flat(mid - 0.03, 0, base);
    flat(mid + 0.035, 2, base);
    flat(mid + 0.1, 16, base, -ox + 0.1, ox - 0.1);
    // the glass front, a faint pane in the reveal
    c.K.quad(c.K.glass, [P(-ox, y0, zf - 0.004), P(ox, y0, zf - 0.004), P(ox, y1, zf - 0.004), P(-ox, y1, zf - 0.004)], N(0, 0, 1), [0.06, 0.06, 0.07], FIRE, [[6, 0], [7, 0], [7, 1], [6, 1]], true);
    // a thin bronze reveal round the opening
    for (const q of [[-ox - 0.012, -ox, y0, y1], [ox, ox + 0.012, y0, y1], [-ox, ox, y1 - 0.012, y1], [-ox, ox, y0, y0 + 0.012]]) pbox(q[0], q[1], q[2], q[3], zf, zf + 0.006, '#8a6a3e', 1, null, METAL);
    // its dial, on the stone to the right of the opening
    fireDial(c.K, F, p.id, (ox + hw) / 2, Math.min(y1 - 0.14, 0.95), zf, Math.min(1.25, (hw - ox) / 0.24));
  },
  barwall(c) {
    // a saloon's back bar: arched mirror bays and columns over the counter (gl/room-saloon.js)
    if (c.p.dress === 'saloon') return saloonBackBar(c);
    // a bar wall, dressed to be taken for a real one: a walnut base with panelled doors and a wine cubby, a stone
    // worktop with the bar's working kit on a rubber mat, then a smoked mirror behind glass shelves of labelled
    // bottles, tiered on a deep wall, stemware hung under the cornice on a tall one, all lit from behind.
    // What it hides is nobody's business here: a concealed piece isn't in the payload until it's found.
    // In a club (spec.club) the cabinet's black, the stone's black and the shelves are lit red from behind.
    // Everything stays inside the footprint, because a Cachet's bar goes round as one box (room-stage.mjs 13).
    const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, club = !!c.L?.spec?.club, wal = club ? null : { t: 'roomOak', c: '#6a4a30' }, cab = club ? '#16141a' : '#4a3020';
    const brass = club ? '#8a1a2a' : '#b08a4a', glow = club ? '#ff3050' : '#e8b070';
    const top = { t: 'roomMarble', c: club ? '#202024' : '#3c3a3a' };
    // a Cachet's opening takes the bar apart (gl/room-mesh.js assembly): the counter, then the back bar over it
    const mark = (name) => c.K.mark?.(name);
    mark('base');
    pbox(-hw, hw, 0, 0.08, -hd, hd - 0.06, '#101012', 0.9);
    // the base's bays: panelled doors, and the middle one open as a wine cubby. The carcass is solid but for the
    // cubby's bay, which is cut back to the cubby's own back wall (wineCubby, 0.32 deep), or its bottles are buried
    const n = Math.max(2, Math.round(p.w / 0.55)), cubby = n >= 3 ? Math.floor(n / 2) : -1;
    if (cubby < 0) pbox(-hw, hw, 0.08, 0.92, -hd, hd - 0.02, cab, 0.9, wal, SATIN);
    else {
      const c0 = -hw + 0.006 + cubby * p.w / n, c1 = c0 + p.w / n - 0.012, cb = hd - 0.004 - 0.32 - 0.01;
      pbox(-hw, c0, 0.08, 0.92, -hd, hd - 0.02, cab, 0.9, wal, SATIN);
      pbox(c1, hw, 0.08, 0.92, -hd, hd - 0.02, cab, 0.9, wal, SATIN);
      pbox(c0, c1, 0.08, 0.92, -hd, cb, cab, 0.9, wal, SATIN);
      pbox(c0, c1, 0.08, 0.1, cb, hd - 0.02, cab, 0.9, wal, SATIN);
      pbox(c0, c1, 0.9, 0.92, cb, hd - 0.02, cab, 0.9, wal, SATIN);
    }
    for (let i = 0; i < n; i++) {
      const x0 = -hw + 0.006 + i * p.w / n, x1 = x0 + p.w / n - 0.012;
      if (i === cubby) { wineCubby(c, x0, x1, 0.1, 0.9, hd - 0.004, cab, wal, glow, brass); continue; }
      pbox(x0, x1, 0.09, 0.91, hd - 0.02, hd - 0.004, cab, 1, wal, SATIN);
      // a raised field in each door, inside a moulded frame
      pbox(x0 + 0.06, x1 - 0.06, 0.16, 0.74, hd - 0.004, hd + 0.002, cab, 1.06, wal, SATIN);
      for (const [a, b, y0, y1] of [[x0 + 0.05, x1 - 0.05, 0.15, 0.16], [x0 + 0.05, x1 - 0.05, 0.74, 0.75], [x0 + 0.05, x0 + 0.06, 0.15, 0.75], [x1 - 0.06, x1 - 0.05, 0.15, 0.75]]) pbox(a, b, y0, y1, hd - 0.004, hd + 0.004, brass, 1.05, null, METAL);
      const x = (x0 + x1) / 2;
      pbox(x - 0.07, x + 0.07, 0.8, 0.815, hd - 0.004, hd + 0.012, brass, 1.2, null, METAL);
    }
    pbox(-hw - 0.01, hw + 0.01, 0.92, 0.96, -hd, hd + 0.01, '#ffffff', 1, top, GLOSS);
    mark('backbar');
    // the back: a smoked mirror in a thin frame, lit by a strip down each side and a wash from the cornice,
    // so the bottles stand dark against it with a rim of light
    pbox(-hw, hw, 0.96, h, -hd, -hd + 0.03, club ? '#1a0a10' : '#2a2018', 0.9, null, SATIN);
    pbox(-hw + 0.1, hw - 0.1, 1.02, h - 0.14, -hd + 0.03, -hd + 0.036, club ? '#2a1218' : '#3a3630', 1.25, null, GLOSS);
    for (const x of [-hw + 0.06, hw - 0.08]) pbox(x, x + 0.02, 1.0, h - 0.1, -hd + 0.03, -hd + 0.04, glow, 1.6);
    pbox(-hw + 0.05, hw - 0.05, h - 0.12, h - 0.1, -hd + 0.03, -hd + 0.05, glow, 1.5);
    pbox(-hw, -hw + 0.04, 0.96, h, -hd, hd - 0.1, cab, 1, wal, SATIN);
    pbox(hw - 0.04, hw, 0.96, h, -hd, hd - 0.1, cab, 1, wal, SATIN);
    pbox(-hw, hw, h - 0.06, h, -hd, hd - 0.1, cab, 1, wal, SATIN);
    // a stepped cornice over it all
    pbox(-hw - 0.015, hw + 0.015, h - 0.02, h, -hd, hd - 0.07, cab, 1.05, wal, SATIN);
    pbox(-hw, hw, h - 0.075, h - 0.06, -hd, hd - 0.085, brass, 1.15, null, METAL);
    // the shelves: glass, lit along the front edge, a brass gallery rail; on a deep wall a lit riser at the back
    // takes a second row a step up, so the shelf reads as a back bar's tiers and not a single file
    const deep = p.d >= 0.7, zf = deep ? hd - 0.24 : -0.02, zb = -hd + 0.14;
    const shelves = [1.22, 1.56, 1.9];
    shelves.forEach((y, i) => {
      pbox(-hw + 0.04, hw - 0.04, y - 0.01, y, -hd + 0.03, hd - 0.12, '#dfe6e8', 0.85, null, GLOSS);
      pbox(-hw + 0.05, hw - 0.05, y - 0.014, y - 0.01, hd - 0.13, hd - 0.12, glow, 1.45);
      c.rod(F.P(-hw + 0.05, y + 0.06, hd - 0.13), F.P(hw - 0.05, y + 0.06, hd - 0.13), 0.006, brass, 1.15, METAL, 6);
      // the top shelf is the good stuff: bigger bottles, further apart. A shelf is 0.34 under the next, so the
      // tallest bottle (champagne, 0.32 at 1) clears it, and the riser's row a step up is drawn at 0.8
      const s = i === shelves.length - 1 ? 1.12 : 1;
      if (deep) {
        pbox(-hw + 0.06, hw - 0.06, y, y + 0.07, -hd + 0.04, zb + 0.07, cab, 1, wal, SATIN);
        pbox(-hw + 0.06, hw - 0.06, y + 0.064, y + 0.07, zb + 0.07, zb + 0.074, glow, 1.4);
        bottleRow(c, -hw + 0.1, hw - 0.1, y + 0.07, zb, s * 0.8, false, TIERS[i]);
      }
      bottleRow(c, -hw + 0.12, hw - 0.12, y, zf, s, false, TIERS[i]);
    });
    // stemware under the cornice, where there's height for it over the top shelf
    if (h - 0.08 - 0.19 > shelves[2] + 0.38) hangingGlasses(c, -hw + 0.12, hw - 0.12, h - 0.08, deep ? hd - 0.3 : 0);
    mark('base');
    // a lit toe-kick, and a brass edge to the worktop
    pbox(-hw + 0.02, hw - 0.02, 0.06, 0.07, hd - 0.065, hd - 0.055, glow, 1.4);
    pbox(-hw - 0.01, hw + 0.01, 0.92, 0.93, hd + 0.01, hd + 0.016, brass, 1.15, null, METAL);
    // THE WORKTOP. At the back a rail of the house pours with steel speed pourers; at the front a ribbed rubber
    // mat with a shaker and its mixing glass, a jigger, a strainer and two coupes on it; an ice bucket with its
    // tongs, a bowl of limes and lemons, three bitters bottles and a board with a lemon halved on it. The +x end
    // is kept clear for a keypad to stand on (room-layout.js cachetPad).
    const T = 0.96, front = hd - 0.16, back = Math.max(-hd + 0.12, hd - 0.42), keep = hw - 0.24;
    const at = (x) => Math.max(-hw + 0.12, Math.min(keep, x));
    // the well: a rail and its bottles
    const w0 = at(-hw + 0.5), w1 = Math.min(keep, w0 + 0.42);
    pbox(w0 - 0.03, w1 + 0.03, T, T + 0.05, back - 0.05, back + 0.05, '#2a2c30', 1, null, METAL);
    for (let x = w0 + 0.035; x < w1; x += 0.085) barBottle(c, x, back, T + 0.005, pick(r, ['gin', 'vodka', 'whisky', 'wine']), 0.66, true);
    // the mat, ribbed, and what's on it
    const m0 = at(-0.42), m1 = Math.min(keep, m0 + 0.62);
    pbox(m0, m1, T, T + 0.008, front - 0.11, front + 0.1, '#141416', 1, null, MATTE);
    for (let z = front - 0.09; z < front + 0.09; z += 0.03) pbox(m0 + 0.01, m1 - 0.01, T + 0.008, T + 0.011, z, z + 0.012, '#202024', 1, null, MATTE);
    const mt = T + 0.011, mx = (m0 + m1) / 2;
    // a Boston shaker: the steel tin, and the mixing glass beside it
    c.lat(m0 + 0.08, front, [[0, mt], [0.034, mt], [0.046, mt + 0.17], [0, mt + 0.17]], '#c8ccd0', 1.1, 14, METAL);
    c.lat(m0 + 0.18, front, [[0, mt], [0.035, mt], [0.042, mt + 0.15], [0.039, mt + 0.15], [0.032, mt + 0.006], [0, mt + 0.006]], '#e2eaee', 1.15, 14, GLOSS);
    c.rod(F.P(m0 + 0.19, mt + 0.02, front), F.P(m0 + 0.21, mt + 0.22, front - 0.02), 0.0035, '#d8dade', 1.2, METAL, 5);
    // a jigger, two steel cones point to point, and a hawthorne strainer flat on the mat
    c.lat(mx, front + 0.03, [[0.022, mt], [0.006, mt + 0.045], [0.022, mt + 0.075]], '#d8dade', 1.15, 12, METAL);
    c.lat(mx + 0.07, front + 0.04, [[0, mt], [0.042, mt], [0.042, mt + 0.012], [0, mt + 0.014]], '#c8ccd0', 1.1, 14, METAL);
    // two coupes, stem and saucer
    for (const dx of [0.17, 0.25]) c.lat(Math.min(m1 - 0.04, mx + dx), front - 0.04, [[0, mt], [0.03, mt], [0.006, mt + 0.012], [0.005, mt + 0.09], [0.04, mt + 0.115], [0.052, mt + 0.13], [0.05, mt + 0.132]], '#e2eaee', 1.15, 14, GLOSS);
    if (hw > 0.7) {
      // the ice bucket and its tongs, at the far end from the keypad
      const ix = -hw + 0.22;
      c.lat(ix, front, [[0, T], [0.075, T], [0.092, T + 0.18], [0.098, T + 0.19], [0, T + 0.19]], '#c8ccd0', 1.1, 16, METAL);
      c.lat(ix, front, [[0, T + 0.16], [0.085, T + 0.16], [0.07, T + 0.185], [0, T + 0.185]], '#eef6f8', 1.35, 10, GLOSS);
      c.rod(F.P(ix + 0.05, T + 0.18, front), F.P(ix + 0.12, T + 0.24, front - 0.02), 0.004, '#d8dade', 1.2, METAL, 5);
      // a shallow bowl of citrus
      const bx = at(m1 + 0.12), bz = back;
      c.lat(bx, bz, [[0, T], [0.05, T], [0.09, T + 0.045], [0.086, T + 0.048], [0.046, T + 0.006], [0, T + 0.006]], '#e8e4dc', 1.05, 16, GLOSS);
      for (const [dx, dz, col] of [[-0.03, 0, '#7ab83a'], [0.03, 0.02, '#e8c83a'], [0, -0.03, '#6aa83a'], [0.02, -0.01, '#7ab83a']]) {
        const [u, v] = F.P(bx + dx, 0, bz + dz);
        c.K.ball(u, v, T + 0.04, 0.026, col, 1.12, 10, SATIN);
      }
      // a cut-glass decanter and the bitters, short of the keypad's end
      const dx = at(keep - 0.05);
      c.lat(dx, back, [[0, T], [0.055, T], [0.07, T + 0.07], [0.055, T + 0.14], [0.015, T + 0.17], [0.015, T + 0.2], [0.026, T + 0.21], [0.026, T + 0.235], [0, T + 0.235]], club ? '#6a1a24' : '#8a4a1a', 1.1, 12, GLOSS);
      for (let i = 0; i < 3; i++) {
        const x = at(dx - 0.13 - i * 0.05);
        c.lat(x, back + 0.02, [[0, T], [0.02, T], [0.021, T + 0.07], [0.008, T + 0.085], [0.008, T + 0.1], [0, T + 0.1]], pick(r, ['#5a2a14', '#3a1a10', '#2a3a1a']), 1, 10, GLOSS);
        c.lat(x, back + 0.02, [[0.0205, T + 0.015], [0.0205, T + 0.055]], LABEL, 1.05, 10, SATIN);
        c.lat(x, back + 0.02, [[0, T + 0.1], [0.011, T + 0.1], [0.011, T + 0.115], [0, T + 0.12]], '#d8d8d0', 1.1, 8, METAL);
      }
      // a board with a lemon halved on it, by the mat
      const kx = at(m1 + 0.02);
      if (kx > m1 - 0.05 && kx + 0.2 < dx - 0.3) {
        pbox(kx, kx + 0.2, T, T + 0.015, front - 0.08, front + 0.08, '#8a6440', 1, wal, SATIN);
        for (const x of [kx + 0.06, kx + 0.13]) c.lat(x, front, [[0, T + 0.015], [0.032, T + 0.015], [0.03, T + 0.03], [0.015, T + 0.04], [0, T + 0.04]], '#e8c83a', 1.15, 10, SATIN);
      }
    }
  },

  chemwall(c) {
    // a chem lab: the back of a Cachet's turntable, or a lab standing on its own. Its grade is the
    // station's (`p.lab`); the bench, the hood and the glassware are gl/lab-mesh.js's
    drawLab(c, c.p.lab || 'standard');
  },

  // ── bathroom ──────────────────────────────────────────────────────────────────────────────────
  pan(c) {
    // a toilet: a cistern against the wall, a bowl, a seat and lid, a chrome flush lever
    const { F, p } = c, { alongZ, alongX, pbox } = F, hd = p.d / 2, hw = p.w / 2, china = c.wear > 0.6 ? '#c8c4b4' : '#e8e4da';
    const steel = p.wear > 0.85;
    const col = steel ? '#9aa0a8' : china, surf = steel ? METAL : GLOSS;
    c.R(...alongX(), -hw + 0.01, hw - 0.01, -hd, -hd + 0.18, 0.42, 0.78, 0.03, col, 0.96, surf);
    pbox(-hw + 0.005, hw - 0.005, 0.78, 0.8, -hd - 0.005, -hd + 0.185, col, 1, null, surf);
    c.lat(0, -hd + 0.42, [[0.1, 0], [0.09, 0.03], [0.11, 0.2], [0.17, 0.38], [0.18, 0.4], [0, 0.4]], col, 0.96, 18, surf);
    c.R(...alongZ(), -hd + 0.15, -hd + 0.26, -0.09, 0.09, 0.1, 0.4, 0.04, col, 0.94, surf);
    c.lat(0, -hd + 0.42, [[0.165, 0.4], [0.185, 0.405], [0.185, 0.425], [0.12, 0.425], [0.12, 0.41]], '#f2efe8', 1, 18, GLOSS);
    c.lat(0, -hd + 0.42, [[0, 0.401], [0.12, 0.401]], '#9aa8b0', 0.55, 16, GLOSS);
    // the lid, up: stood on its hinge and resting against the cistern
    c.R(...alongX(), -0.17, 0.17, -hd + 0.185, -hd + 0.21, 0.43, 0.84, 0.012, '#f2efe8', 1, GLOSS);
    c.rod(F.P(hw - 0.08, 0.7, -hd + 0.19), F.P(hw - 0.18, 0.72, -hd + 0.2), 0.008, '#c8ccd0', 1.05);
  },
  hung(c) {
    // a wall-hung pan with its cistern in the wall: a boxed panel, a flush plate, a low egg of a bowl
    // in a spa en-suite the boxing is the walls' own marble with a shelf on it, and the plate brass
    const { F, p } = c, { pbox, alongZ } = F, hd = p.d / 2, hw = p.w / 2, spa = spaOf(c), panel = spa ? { t: 'roomMarble', c: '#efe9df' } : c.fine ? STONE : '#d8d4cc';
    pbox(-hw - 0.08, hw + 0.08, 0, 1.08, -hd, -hd + 0.12, spa ? '#ffffff' : '#9a9c9e', 1, typeof panel === 'object' ? panel : null, SATIN);
    if (spa) pbox(-hw - 0.09, hw + 0.09, 1.08, 1.11, -hd, -hd + 0.13, '#ffffff', 1, { t: 'roomMarble', c: '#3a3836' }, GLOSS);
    pbox(-0.1, 0.1, 0.84, 0.98, -hd + 0.12, -hd + 0.126, spa ? BRASS : '#2a2c30', 1, null, METAL);
    pbox(-0.085, -0.005, 0.855, 0.965, -hd + 0.126, -hd + 0.13, spa ? '#d8b868' : '#c8ccd0', 1.05, null, METAL);
    pbox(0.005, 0.085, 0.855, 0.965, -hd + 0.126, -hd + 0.13, spa ? '#d8b868' : '#c8ccd0', 1.05, null, METAL);
    c.lat(0, -hd + 0.36, [[0.03, 0.16], [0.13, 0.2], [0.17, 0.3], [0.18, 0.38], [0, 0.38]], '#e8e4da', 0.97, 20, GLOSS);
    c.R(...alongZ(), -hd + 0.12, -hd + 0.26, -0.13, 0.13, 0.2, 0.38, 0.05, '#e8e4da', 0.95, GLOSS);
    c.lat(0, -hd + 0.36, [[0.16, 0.38], [0.185, 0.385], [0.185, 0.4], [0, 0.402]], '#f2efe8', 1, 20, GLOSS);
    // the lid, up against the panel
    const { alongX } = F;
    c.R(...alongX(), -0.17, 0.17, -hd + 0.12, -hd + 0.145, 0.41, 0.8, 0.012, '#f2efe8', 1, GLOSS);
  },
  stall(c) {
    // a shower: a tray, a tiled back, a glass door and screen, a riser and a head
    const { F, p } = c, { pbox, P, N } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, tile = { t: 'roomTile', c: '#d8dcd8' };
    pbox(-hw, hw, 0, 0.06, -hd, hd, '#e4e0d6', 0.96, null, GLOSS);
    pbox(-hw + 0.05, hw - 0.05, 0.06, 0.062, -hd + 0.05, hd - 0.05, '#c8ccc8', 0.85, null, GLOSS);
    c.lat(0, 0, [[0, 0.0625], [0.04, 0.0625], [0.04, 0.064], [0, 0.064]], '#8a9098', 1, 12, METAL);
    pbox(-hw, hw, 0.06, h, -hd, -hd + 0.02, '#ffffff', 0.95, tile, GLOSS);
    pbox(-hw, -hw + 0.02, 0.06, h, -hd, hd, '#ffffff', 0.93, tile, GLOSS);
    const glass = (a, b) => c.K.quad(c.K.glass, [P(a[0], 0.06, a[1]), P(b[0], 0.06, b[1]), P(b[0], h - 0.1, b[1]), P(a[0], h - 0.1, a[1])], N(b[1] - a[1], 0, a[0] - b[0]), [0.8, 0.86, 0.9], GLOSS, null, true);
    glass([-hw, hd], [hw, hd]); glass([hw, hd], [hw, -hd]);
    for (const [a, b] of [[[-hw, hd], [hw, hd]], [[hw, hd], [hw, -hd]]]) c.rod(P(a[0], h - 0.1, a[1]), P(b[0], h - 0.1, b[1]), 0.012, '#c8ccd0', 1.05);
    c.rod(P(hw, 0.06, hd), P(hw, h - 0.1, hd), 0.012, '#c8ccd0', 1.05);
    c.rod(P(0, 1.1, -hd + 0.04), P(0, 2.0, -hd + 0.04), 0.012, '#c8ccd0', 1.05);
    c.rod(P(0, 2.0, -hd + 0.04), P(0, 2.05, -hd + 0.2), 0.01, '#c8ccd0', 1.05);
    c.lat(0, -hd + 0.22, [[0.02, 2.06], [0.09, 2.03], [0.09, 2.02], [0, 2.02]], '#c8ccd0', 1.05, 16, METAL);
    pbox(-0.1, 0.1, 1.0, 1.08, -hd + 0.02, -hd + 0.07, '#c8ccd0', 1.05, null, METAL);
    // a wire soap dish on the tiles beside the mixer, and the soap in it
    pbox(0.16, 0.3, 1.0, 1.006, -hd + 0.02, -hd + 0.1, '#c8ccd0', 1.05, null, METAL);
    for (const x of [0.16, 0.3]) pbox(x - 0.003, x + 0.003, 1.0, 1.03, -hd + 0.02, -hd + 0.1, '#c8ccd0', 1.05, null, METAL);
    soapBar(c, 0.23, 1.006, -hd + 0.06, 1);
  },
  gang(c) {
    // a prison's wash: six heads on one exposed pipe along the wall, each under its own push button on the one timer,
    // a steel ledge for the soap below them, and a trench drain along the foot. Two of the heads are dead (no rose
    // left, a stub of pipe), the pipe weeps rust, and the soap is what's left of the issue bars
    const { F, p } = c, { pbox, P } = F, hw = p.w / 2, hd = p.d / 2, back = -hd, n = 6, PIPE = '#8a8e90', RUST = '#6a4632';
    const hy = Math.min(2.15, p.h - 0.08);
    c.rod(P(-hw + 0.05, hy, back + 0.07), P(hw - 0.05, hy, back + 0.07), 0.024, PIPE, 1, METAL, 12);
    c.rod(P(hw - 0.05, hy, back + 0.07), P(hw - 0.05, c.L.h || 3, back + 0.07), 0.024, PIPE, 1, METAL, 12);
    for (let i = 0; i < n; i++) {
      const x = -hw + (i + 0.5) * p.w / n, dead = i === 1 || i === 4;
      // a bracket to the wall, the arm out, and the rose (or its stub)
      pbox(x - 0.03, x + 0.03, hy - 0.04, hy + 0.04, back, back + 0.05, '#4a4e52', 1, null, METAL);
      c.rod(P(x, hy, back + 0.07), P(x, hy + 0.02, back + 0.26), 0.012, PIPE, 1, METAL, 10);
      if (dead) c.lat(x, back + 0.27, [[0.014, hy + 0.0], [0.016, hy + 0.03], [0, hy + 0.03]], RUST, 0.9, 8, SATIN);
      else c.lat(x, back + 0.28, [[0.016, hy + 0.04], [0.06, hy - 0.01], [0.06, hy - 0.02], [0, hy - 0.02]], '#a4a8ac', 1.02, 16, METAL);
      // rust weeping down the wall under each joint
      pbox(x - 0.012, x + 0.012, hy - 0.32, hy - 0.04, back + 0.0005, back + 0.001, '#8a7458', 0.75, null, MATTE);
      pbox(x - 0.006, x + 0.006, hy - 0.5, hy - 0.32, back + 0.0005, back + 0.001, '#9a8a6e', 0.75, null, MATTE);
      // the push button on its plate at shoulder height
      pbox(x - 0.05, x + 0.05, 1.38, 1.5, back, back + 0.012, '#7a7e82', 1, null, METAL);
      c.lat(x, back + 0.012, [[0.022, 1.44], [0.022, 1.44], [0, 1.44]], '#2a2c2e', 1, 10, SATIN);
      pbox(x - 0.02, x + 0.02, 1.42, 1.46, back + 0.012, back + 0.03, '#c8ccd0', 1.05, null, METAL);
    }
    // the soap ledge: a steel channel along the wall at hip height, with the soap on it
    pbox(-hw + 0.1, hw - 0.1, 0.98, 1.0, back, back + 0.11, '#9a9ea2', 1.02, null, METAL);
    pbox(-hw + 0.1, hw - 0.1, 1.0, 1.03, back + 0.1, back + 0.11, '#9a9ea2', 1.02, null, METAL);
    for (let i = 0; i < n; i++) if (i % 2 === 0 || i === 5) soapBar(c, -hw + (i + 0.5) * p.w / n + 0.12, 1.0, back + 0.055, i);
    // the trench drain along the foot of the wall, its grating, and the scum line beside it
    pbox(-hw, hw, 0.0005, 0.003, back + 0.1, back + 0.28, '#1a1b1c', 1, null, METAL);
    for (let x = -hw + 0.02; x < hw - 0.02; x += 0.05) pbox(x, x + 0.03, 0.003, 0.006, back + 0.11, back + 0.27, '#6a6e72', 1, null, METAL);
    pbox(-hw, hw, 0.0004, 0.0012, back + 0.28, back + 0.34, '#b8b098', 0.85, null, SATIN);
  },
  wetroom(c) {
    // a shower with no tray: a fall to a slot drain, one frameless pane, a head let into the ceiling
    // and a niche in the stone with a few bottles
    const { F, p } = c, { pbox, P, N } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, H = c.L.h, spa = spaOf(c);
    const trim = spa ? BRASS : BLACK, chrome = spa ? BRASS : '#c8ccd0', shelf = spa ? '#1c1c1e' : '#6a6c70';
    // in a spa en-suite the wet wall is a slab of dark veined marble to the ceiling, and the floor in the stall
    // is the same stone, laid to its fall
    if (spa) {
      pbox(-hw, hw, 0, H - 0.002, -hd, -hd + 0.014, '#ffffff', 1, { t: 'roomMarble', c: '#3a3836' }, GLOSS);
      pbox(-hw, hw - 0.01, 0.001, 0.004, -hd + 0.014, hd, '#ffffff', 1, { t: 'roomMarble', c: '#3a3836' }, SATIN);
    }
    const back = spa ? -hd + 0.014 : -hd;
    pbox(-hw + 0.1, hw - 0.1, 0.002, 0.006, back + 0.08, back + 0.13, spa ? BRASS : '#1a1b1e', 1, null, METAL);
    c.K.quad(c.K.glass, [P(hw, 0, -hd), P(hw, 0, hd), P(hw, h, hd), P(hw, h, -hd)], N(1, 0, 0), [0.8, 0.86, 0.9], GLOSS, null, true);
    pbox(hw - 0.004, hw + 0.004, 0, 0.02, -hd, hd, trim, 1, null, METAL);
    pbox(hw - 0.004, hw + 0.004, h - 0.02, h, -hd, hd, trim, 1, null, METAL);
    pbox(-0.2, 0.2, H - 0.012, H - 0.002, -0.2, 0.2, spa ? BRASS : '#2a2c30', 1, null, METAL);
    for (let i = 0; i < 25; i++) pbox(-0.16 + (i % 5) * 0.08 - 0.008, -0.16 + (i % 5) * 0.08 + 0.008, H - 0.014, H - 0.012, -0.16 + Math.floor(i / 5) * 0.08 - 0.008, -0.16 + Math.floor(i / 5) * 0.08 + 0.008, spa ? '#8a6a2e' : '#c8ccd0', 1.05, null, METAL);
    pbox(-hw + 0.12, -hw + 0.62, 1.1, 1.12, back, back + 0.11, shelf, 0.95, null, SATIN);
    pbox(-hw + 0.12, -hw + 0.62, 1.42, 1.44, back, back + 0.11, shelf, 0.95, null, SATIN);
    pbox(-hw + 0.14, -hw + 0.6, 1.438, 1.44, back + 0.03, back + 0.09, '#ffe9c4', 1.6);
    for (const [x, t] of [[-hw + 0.22, 0.2], [-hw + 0.33, 0.17], [-hw + 0.46, 0.15]]) c.lat(x, back + 0.06, [[0, 1.12], [0.03, 1.12], [0.03, 1.12 + t * 0.8], [0.012, 1.12 + t], [0, 1.12 + t]], c.pick(['#d8d4c8', '#2a2c30', '#8a7a64']), 0.97, 10, GLOSS);
    pbox(-0.1, 0.1, 1.05, 1.1, back, back + 0.03, chrome, 1.05, null, METAL);
    // a bar of soap on the lower shelf, past the bottles
    soapBar(c, -hw + 0.56, 1.12, back + 0.06, 3);
    // and a hand shower on its rail beside the mixer
    if (spa) {
      c.rod(P(0.24, 0.95, back + 0.025), P(0.24, 1.75, back + 0.025), 0.01, BRASS, 1.08, METAL, 8);
      c.rod(P(0.24, 1.5, back + 0.03), P(0.24, 1.5, back + 0.08), 0.008, BRASS, 1.08, METAL, 8);
      c.lat(0.24, back + 0.1, [[0.012, 1.36], [0.016, 1.46], [0.032, 1.5], [0.032, 1.53], [0, 1.535]], BRASS, 1.08, 12, METAL);
    }
  },
  bath(c) {
    // a roll-top bath on claw feet: enamel inside, a rolled rim, taps at the wall end, a rail and curtain
    const { F, p, r } = c, { alongZ, P } = F, hw = p.w / 2, hd = p.d / 2, y = p.h;
    for (const [x, z] of [[-hw + 0.1, -hd + 0.18], [hw - 0.1, -hd + 0.18], [-hw + 0.1, hd - 0.18], [hw - 0.1, hd - 0.18]]) c.lat(x, z, [[0.05, 0], [0.03, 0.04], [0.035, 0.12], [0, 0.13]], '#3a3a3a', 0.95, 8, METAL);
    hollow(c, -hw, hw, -hd, hd, y, 0.13, 0.055, '#ece8de', '#c8ccc8', 0.97, GLOSS);
    for (const s of [-1, 1]) c.R(...alongZ(), -hd, hd, s < 0 ? -hw - 0.012 : hw - 0.05, s < 0 ? -hw + 0.05 : hw + 0.012, y - 0.02, y + 0.022, 0.018, '#f2efe8', 1, GLOSS);
    for (const x of [-0.09, 0.09]) c.lat(x, -hd - 0.0, [[0.018, y], [0.014, y + 0.1], [0.03, y + 0.11], [0, y + 0.13]], '#c8ccd0', 1.05, 10, METAL);
    if (r() < 0.8) {
      const top = 2.0;
      for (const [a, b] of [[[hw + 0.02, -hd], [hw + 0.02, hd]], [[hw + 0.02, hd], [-hw - 0.02, hd]]]) c.rod(P(a[0], top, a[1]), P(b[0], top, b[1]), 0.012, '#c8ccd0', 1.05);
      c.rod(P(-hw - 0.02, top, hd), P(-hw - 0.02, top, -hd), 0.012, '#c8ccd0', 1.05);
      c.R(...alongZ(), -hd + 0.02, hd - 0.04, hw + 0.01, hw + 0.05, 0.3, top, 0.015, { t: 'roomCanvas', c: '#d8d0bc' }, 0.95, CLOTH);
    }
  },
  soak(c) {
    // a soaking tub cut from one block of stone: a sharp outside, a deep inside, a spout out of the
    // floor, and water standing in it
    const { F, p } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, y = p.h, rim = 0.09;
    pbox(-hw, hw, 0, 0.14, -hd, hd, '#8a8c8e', 1, STONE, SATIN);
    hollow(c, -hw, hw, -hd, hd, y, 0.14, rim, STONE, '#5a5c60', 0.92, SATIN);
    pbox(-hw + rim, hw - rim, y - 0.13, y - 0.125, -hd + rim, hd - rim, '#6a8a94', 0.55, null, GLOSS);
    const spout = spaOf(c) ? BRASS : BLACK;
    c.rod(F.P(hw + 0.12, 0, -hd + 0.5), F.P(hw + 0.12, y + 0.26, -hd + 0.5), 0.018, spout, 1);
    c.rod(F.P(hw + 0.12, y + 0.26, -hd + 0.5), F.P(hw - 0.12, y + 0.26, -hd + 0.5), 0.016, spout, 1);
  },

  // ── the set, and a table ──────────────────────────────────────────────────────────────────────
  console(c) {
    // a low cabinet under a set: sliding doors, slim legs, and the deck on top with its lit readout
    const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, y = p.h - 0.09, front = c.fine ? { t: 'roomOak', c: '#7a5a3a' } : c.wood;
    for (const [x, z] of [[-hw + 0.08, -hd + 0.06], [hw - 0.08, -hd + 0.06], [-hw + 0.08, hd - 0.06], [hw - 0.08, hd - 0.06]]) c.lat(x, z, [[0.012, 0], [0.018, 0.14]], '#2a2c30', 0.95, 8, METAL);
    pbox(-hw, hw, 0.14, y, -hd, hd - 0.012, '#3a2a1e', 0.9, front, SATIN);
    pbox(-hw + 0.01, 0, 0.15, y - 0.01, hd - 0.012, hd - 0.004, '#3a2a1e', 0.98, front, SATIN);
    pbox(0, hw - 0.01, 0.15, y - 0.01, hd - 0.02, hd - 0.012, '#3a2a1e', 0.95, front, SATIN);
    // the deck: a slab with a tape slot, a readout and a row of keys
    const dx = 0.3;
    pbox(-dx, dx, y, y + 0.09, -hd + 0.06, hd - 0.05, '#1a1b1e', 0.95, null, SATIN);
    pbox(-dx + 0.02, dx - 0.26, y + 0.03, y + 0.05, hd - 0.05, hd - 0.046, '#0a0a0c', 1, null, GLOSS);
    pbox(dx - 0.22, dx - 0.04, y + 0.045, y + 0.075, hd - 0.05, hd - 0.047, '#0a1a14', 1, null, GLOSS);
    pbox(dx - 0.2, dx - 0.09, y + 0.054, y + 0.066, hd - 0.047, hd - 0.046, '#48ff8a', 1.6);
    for (let i = 0; i < 5; i++) pbox(dx - 0.22 + i * 0.038, dx - 0.195 + i * 0.038, y + 0.016, y + 0.03, hd - 0.05, hd - 0.04, '#6a6e74', 1, null, METAL);
    // a few tapes in a stack
    for (let i = 0; i < 3; i++) pbox(hw - 0.3, hw - 0.1, y + i * 0.028, y + (i + 1) * 0.028 - 0.002, -0.08, 0.04, c.pick(['#2a2c30', '#3a3e46', '#7a2a24']), 0.95, null, SATIN);
    void r;
  },
  portable(c) {
    // a portable deck: a small case with a handle, a slot and a speaker grille
    const { F, p } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h;
    c.R(...F.alongX(), -hw, hw, -hd, hd, 0.01, h, 0.02, '#2a2c30', 0.92, SATIN);
    pbox(-hw + 0.04, -0.02, 0.05, h - 0.05, hd, hd + 0.003, '#0a0a0c', 1, null, GLOSS);
    for (let i = 0; i < 6; i++) pbox(0.04, hw - 0.04, 0.04 + i * 0.022, 0.05 + i * 0.022, hd, hd + 0.003, '#6a6e74', 0.9, null, METAL);
    c.rod(F.P(-hw + 0.06, h, 0), F.P(hw - 0.06, h + 0.05, 0), 0.008, '#c8ccd0', 1.05);
  },
  coffee(c) {
    // a low table: a top on four legs and a shelf under it; a worn one has rings on it
    const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, top = c.fine ? { t: 'roomOak', c: '#8a6a4a' } : c.wood;
    pbox(-hw, hw, h - 0.03, h, -hd, hd, '#7a5a3a', 1, top, SATIN);
    for (const [x, z] of [[-hw + 0.05, -hd + 0.05], [hw - 0.05, -hd + 0.05], [-hw + 0.05, hd - 0.05], [hw - 0.05, hd - 0.05]]) pbox(x - 0.02, x + 0.02, 0, h - 0.03, z - 0.02, z + 0.02, '#7a5a3a', 0.9, top, SATIN);
    pbox(-hw + 0.06, hw - 0.06, 0.12, 0.14, -hd + 0.06, hd - 0.06, '#7a5a3a', 0.9, top, SATIN);
    if (c.wear > 0.3) for (let i = 0; i < 3; i++) { const x = (r() - 0.5) * p.w * 0.7, z = (r() - 0.5) * p.d * 0.6; c.lat(x, z, [[0.035, h + 0.0006], [0.042, h + 0.0006]], '#2a2018', 0.7, 16, MATTE); }
    // a couple of books
    pbox(-hw * 0.5, -hw * 0.5 + 0.22, h, h + 0.03, -0.06, 0.1, c.pick(['#7a2a24', '#2a3a4a', '#c8b48a']), 0.95, null, MATTE);
  },
  lacquer(c) {
    // a lacquered stash box: a black gloss body with a brass line round its waist, grey foam inside cut
    // to four slots, and what's in them. The lid is gl/room-stash.js's, hinged at the back, so it can open.
    const y = c.p.rise || 0, { F, p } = c, { pbox, P } = F, hw = p.w / 2, hd = p.d / 2, h = p.h * LACQUER_BODY;
    const black = '#0c0b0d', wall = 0.012;
    pbox(-hw, hw, y, y + 0.006, -hd, hd, black, 1, null, GLOSS);
    pbox(-hw, hw, y + 0.006, y + h, -hd, -hd + wall, black, 1, null, GLOSS);
    pbox(-hw, hw, y + 0.006, y + h, hd - wall, hd, black, 1, null, GLOSS);
    pbox(-hw, -hw + wall, y + 0.006, y + h, -hd + wall, hd - wall, black, 1, null, GLOSS);
    pbox(hw - wall, hw, y + 0.006, y + h, -hd + wall, hd - wall, black, 1, null, GLOSS);
    pbox(-hw - 0.0008, hw + 0.0008, y + h * 0.5, y + h * 0.5 + 0.003, -hd - 0.0008, hd + 0.0008, '#b8924a', 1.05, null, METAL);
    // the foam, a little below the rim, and its four slots each with its own thing in
    const fy = y + h - 0.016;
    pbox(-hw + wall, hw - wall, y + 0.006, fy, -hd + wall, hd - wall, '#2e2f33', 0.9, null, MATTE);
    const slots = [['#e8e4f0', '#5a2a8a'], ['#d82a2a', '#2a2a2e'], ['#c8d8e0', '#2a8a9a'], ['#3a6ad8', '#e8e8f0']];
    slots.forEach(([glass, cap], i) => {
      const x = -hw + wall + (i + 0.5) * (p.w - 2 * wall) / 4;
      pbox(x - 0.03, x + 0.03, fy - 0.012, fy - 0.011, -hd + 0.03, hd - 0.03, '#141416', 1, null, MATTE);
      if (i === 3) { for (let k = 0; k < 5; k++) c.lat(x - 0.012 + (k % 2) * 0.024, -0.06 + k * 0.03, [[0, fy - 0.011], [0.008, fy - 0.011], [0.008, fy - 0.006], [0, fy - 0.005]], glass, 1.1, 10, GLOSS); return; }
      c.rod(P(x, fy - 0.004, -hd + 0.045), P(x, fy - 0.004, hd - 0.075), 0.011, glass, 1.15, GLOSS, 10);
      c.rod(P(x, fy - 0.004, hd - 0.075), P(x, fy - 0.004, hd - 0.045), 0.012, cap, 1, METAL, 10);
    });
  },
  dining(c) {
    // a table to eat at: a heavy top on two trestle ends
    const { F, p } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, top = c.fine ? { t: 'roomOak', c: '#8a6a4a' } : c.wood;
    pbox(-hw, hw, h - 0.04, h, -hd, hd, '#7a5a3a', 1, top, SATIN);
    for (const x of [-hw + 0.16, hw - 0.16]) {
      pbox(x - 0.03, x + 0.03, 0, h - 0.04, -0.05, 0.05, '#5a3a22', 0.92, top, SATIN);
      pbox(x - 0.03, x + 0.03, 0, 0.05, -hd + 0.08, hd - 0.08, '#5a3a22', 0.92, top, SATIN);
    }
    pbox(-hw + 0.16, hw - 0.16, h * 0.5, h * 0.5 + 0.06, -0.025, 0.025, '#5a3a22', 0.9, top, SATIN);
  },
};

// Draws a form this file owns, or returns false.
export function drawFitting(c) {
  const f = FORMS[c.p.form];
  if (!f) return false;
  f(c);
  return true;
}
export const FITTED_FORMS = Object.freeze(Object.keys(FORMS));
