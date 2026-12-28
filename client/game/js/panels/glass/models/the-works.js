// The Works: the Slagworks, the Frosthouse and the Press, on the old South Gate ground behind
// Golden Goose Gardens (docs/proposals/the-works.md, client/shared/works-plan.js).
//
// Every arm takes drawTypeModelArm's arguments and its prologue locals, in this order:
//   (ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis)
// How a tile becomes a building is in docs/reference/world-rendering.md.
//
// Three works, still running and long past their best. Each is a block of 3 by 2 tiles, and each
// arm draws its whole building in block coordinates through glass/block-kit.js, which keeps to the
// slice on the tile being drawn: u east and v south of the block's north-west corner, in tiles, and
// heights in tiles. The registry rows say which column and row a tile is (`bc`, `br`).
//
// ⚠ THE WHOLE BLOCK IS IN CONSTANTS, NOT fh AND h, which are rolled per tile and would step at
// every joint (the Gardens' ⚠ in ashway.js). The rows' `floors` (skyline-scale.js) are what the
// skyline reads.
// ⚠ EVERY MODEL IS AUTHORED FACING NORTH. The Press's door tile faces west, and its row says so
// (`facing`), so the kit turns block coordinates into that tile's frame. Move or turn a works and
// its arm has to change with it.
// ⚠ NOTHING ON ROW 923, where the Curtain stands; the Press stops at row 922 (works-plan.js).
// ⚠ NO KIT on any of them (the rows carry `noKit`): the kit's shopfronts and blades on a foundry.
// ⚠ NOTHING HERE MOVES. GLASS 2 keeps a tile's mesh, so the crane, the hammers and the fans stand
// still; what moves is smoke, steam and light, which are drawn every frame.
import { blockKit } from '../block-kit.js';
import { sculpture } from '../sculpture.js';
import { HEPHAESTUS_FACE, HEPHAESTUS_NORMAL, HEPHAESTUS_PAINTS, HEPHAESTUS_POS, HEPHAESTUS_SKY } from '../../../../../shared/hephaestus-statue.js';
import { armLivePart, facePt } from '../../windshield.js';
import { GANTRY, MAINS, WORKS } from '../../../../../shared/works-plan.js';

// ── PALETTES (windshield.js holds the colours and says which wall texture each takes) ───────
const SW_CONC = 'ty_sw_conc', SW_DK = 'ty_sw_conc_dk', SW_STEEL = 'ty_sw_steel', COPPER = 'ty_verdigris';
const FH_CONC = 'ty_fh_conc', FH_TANK = 'ty_fh_tank', FH_FROST = 'ty_fh_frost';
const PX_BRICK = 'ty_px_brick', PX_TIN = 'ty_px_tin', PX_PATCH = 'ty_px_patch';
const LATTICE = 'ty_wk_lattice', STEEL = 'ty_fab_steel';

// Lit colours. A furnace glows by day too; after dark it's the brightest thing in the quarter.
// ⚠ THE NIGHT COLOUR HAS TO BE BRIGHTER THAN THE DAY'S, by about 0.12 in luminance: that's how
// GLASS's shader tells a lit face from a dark one (vLitN in gl/context.js). Darker at night and it's
// dimmed and greyed like a wall.
const FURNACE_DAY = [150, 62, 22], FURNACE_NIGHT = [244, 104, 16];
const SODIUM = '255,176,84', SODIUM_RGB = [255, 196, 120];
const BRONZE = [104, 74, 44], BRONZE_DK = [62, 44, 28], VERD = [86, 140, 120];
const RUST = [96, 58, 36], STAIN = [64, 58, 52], COPPER_RGB = [70, 118, 100];
// Hephaestus: bronze sooted by the stacks and going green, a granite rock, an
// iron anvil and sledge, and brass where a century of hands have rubbed for luck (the anvil's face, his toes).
const SMITH = { POS: HEPHAESTUS_POS, NORMAL: HEPHAESTUS_NORMAL, SKY: HEPHAESTUS_SKY, FACE: HEPHAESTUS_FACE, PAINTS: HEPHAESTUS_PAINTS };
const SMITH_PAINT = {
  bronze: { c: [104, 78, 48], fam: 'brass' }, rock: { c: [112, 106, 98], fam: 'plain' },
  dark: { c: [58, 56, 54], fam: 'struct' }, iron: { c: [76, 74, 72], fam: 'struct' },
  haft: { c: [84, 60, 38], fam: 'plain' }, brass: { c: [206, 164, 92], fam: 'brass' },
};
// What holds him, for the shape: rock, legs and stump, anvil and tongs, trunk, shoulders, head and arm, hammer.
const SMITH_HULL = [
  [-0.52, 0.525, -0.51, 0.395, 0, 0.12], [-0.45, 0.505, -0.505, 0.345, 0.12, 0.5], [-0.305, 0.4, -0.54, 0.545, 0.5, 0.88],
  [-0.275, 0.37, -0.255, 0.5, 0.88, 1.2], [-0.25, 0.345, -0.32, 0.345, 1.2, 1.45], [-0.12, 0.39, -0.56, 0.24, 1.45, 1.68], [0.12, 0.29, -0.545, -0.05, 1.68, 2.014],
];
// `night` is the arm's dusk-to-dark fraction (0 by day, 1 at night), so a lit face mixes by it.
const lit = (k, day, night, dn) => day.map((c, i) => (c + (night[i] - c) * Math.max(0, Math.min(1, +dn || 0))) * k);

// ── THE SIGNS ─────────────────────────────────────────────────────────────────────────────────
// A cast name plate in the deco manner, as a 1930s works put its company's name up: a dark field in
// a gilt frame, the ends stepped like the building, a pinstripe inside the frame, a diamond stud each
// end, and the letters in the deco face, gilt. `sub` is a second, smaller line under the name.
// ⚠ THE NAME ON THE WALL IS THE COMPANY'S. "The Frosthouse" and "the Press" are what the city calls
// them, and nobody letters a nickname in bronze; the Slagworks is the one that carries its own.
const OUT = { n: -1, s: 1, e: 1, w: -1 };
const GILT = [178, 140, 74], GILT_CSS = 'rgb(226,190,112)', FIELD = [30, 26, 22];
function plaque(K, side, at, t0, t1, z0, z1, text, o = {}) {
  const { rect, words, face, night } = K;
  const pr = (d) => at + OUT[side] * d, h = z1 - z0, fw = h * 0.07;
  const field = o.field || FIELD, frame = o.frame || GILT, ink = o.ink || GILT_CSS;
  // the field and the stepped ends, three steps a side
  rect(side, pr(0.001), t0, t1, z0, z1, field);
  for (let k = 0; k < 3; k++) {
    const w = h * 0.09, ins = h * 0.17 * (k + 1);
    rect(side, pr(0.001), t0 - w * (k + 1), t0 - w * k, z0 + ins, z1 - ins, frame.map((c) => c * (1 - k * 0.1)));
    rect(side, pr(0.001), t1 + w * k, t1 + w * (k + 1), z0 + ins, z1 - ins, frame.map((c) => c * (1 - k * 0.1)));
  }
  // the frame, and the pinstripe inside it
  rect(side, pr(0.002), t0, t1, z1 - fw, z1, frame);
  rect(side, pr(0.002), t0, t1, z0, z0 + fw, frame.map((c) => c * 0.8));
  rect(side, pr(0.002), t0, t0 + fw, z0, z1, frame.map((c) => c * 0.9));
  rect(side, pr(0.002), t1 - fw, t1, z0, z1, frame.map((c) => c * 0.9));
  const pin = fw * 2.2;
  rect(side, pr(0.002), t0 + pin, t1 - pin, z1 - pin - fw * 0.3, z1 - pin, frame.map((c) => c * 0.85));
  rect(side, pr(0.002), t0 + pin, t1 - pin, z0 + pin, z0 + pin + fw * 0.3, frame.map((c) => c * 0.85));
  // a diamond stud at each end, between the pinstripes
  const ew = side === 'e' || side === 'w', d = pr(0.0035), zc = (z0 + z1) / 2, r = h * 0.16;
  const pt = (t, z) => (ew ? [d, t, z] : [t, d, z]);
  const n = ew ? [OUT[side], 0, 0] : [0, OUT[side], 0];
  for (const tc of [t0 + pin + r * 1.4, t1 - pin - r * 1.4]) face([pt(tc, zc + r), pt(tc + r * 0.7, zc), pt(tc, zc - r), pt(tc - r * 0.7, zc)], n, frame);   // ⚠ not `own`: every tile of the block drew it
  // the letters, lit by the floods after dark
  const m = pin + r * 3.2, glow = night ? 0.35 : 0;
  if (o.sub) {
    words(side, pr(0.002), t0 + m, t1 - m, zc - h * 0.12, z1 - pin - fw * 0.6, text, ink, glow, { font: 'deco' });
    words(side, pr(0.002), t0 + m * 1.6, t1 - m * 1.6, z0 + pin + fw * 0.6, zc - h * 0.16, o.sub, ink, glow, { font: 'deco' });
  } else {
    words(side, pr(0.002), t0 + m, t1 - m, z0 + pin + fw * 0.9, z1 - pin - fw * 0.9, text, ink, glow, { font: 'deco' });
  }
}

// The carved stone's face, a shade off the sooted concrete round it, and the dirt in its cuts.
const CUT_STONE = [124, 114, 100], CUT = [58, 51, 44];
// Letters cut into stone, as a works of the 1930s put its name up in the masonry: a dressed panel
// standing a hair proud of the wall in a stepped stone frame (real mass, so it throws a shadow), and
// each line cut as a V by `cutLetters`, below. The gilt went long ago. The panel is the building's own
// stone with its weather on it: soot banked under the top edge, and streaks run down it, green where
// they come off the copper. North-facing walls only, which is every wall it's on. `own` for a stone standing past the block (the statue's pedestal).
function engrave(K, at, t0, t1, z0, z1, lines, o = {}) {
  const { box, rect, words } = K, own = !!o.own, pal = o.pal || SW_CONC;
  const stone = o.stone || CUT_STONE, h = z1 - z0, shade = (k) => stone.map((c) => c * k);
  // the frame: two steps of stone, the outer one deeper
  box(t0 - 0.02, t1 + 0.02, at - 0.008, at + 0.004, z0 - 0.016, z1 + 0.016, pal, true, 400, own);
  box(t0 - 0.01, t1 + 0.01, at - 0.014, at - 0.006, z0 - 0.008, z1 + 0.008, pal, true, 401, own);
  const F = at - 0.014;
  rect('n', F, t0, t1, z0, z1, stone, { own });
  // the weather: soot banked under the top edge, damp along the foot, and streaks of uneven length
  for (const [a, b, k] of [[0.8, 1, 0.9], [0.88, 1, 0.8], [0.95, 1, 0.68], [0, 0.07, 0.8]]) rect('n', F - 0.0002, t0, t1, z0 + h * a, z0 + h * b, shade(k), { own });
  const runs = Math.max(7, Math.round((t1 - t0) / h * 5));
  for (let k = 0; k < runs; k++) {
    const r = (j) => { const x = Math.sin((k + 1) * 12.9898 + j * 78.233 + (t1 - t0) * 37.7) * 43758.5453; return x - Math.floor(x); };
    const t = t0 + (t1 - t0) * (k + 0.15 + r(1) * 0.7) / runs, w = h * (0.012 + r(2) * 0.04), len = h * (0.3 + r(3) * 0.65);
    rect('n', F - 0.0003, t, Math.min(t1, t + w), z1 - len, z1, k % 5 === 2 ? VERD.map((c) => c * 0.62) : shade(0.72 + r(4) * 0.16), { own });
  }
  // a fine cut line inside the frame, and a stepped deco end each side
  rect('n', F - 0.0005, t0 + h * 0.05, t1 - h * 0.05, z1 - h * 0.08, z1 - h * 0.06, CUT, { own });
  rect('n', F - 0.0005, t0 + h * 0.05, t1 - h * 0.05, z0 + h * 0.06, z0 + h * 0.08, CUT, { own });
  for (const [e, dir] of [[t0, 1], [t1, -1]]) for (let k = 0; k < 3; k++) {
    const a = e + dir * h * (0.1 + k * 0.05), b = a + dir * h * 0.025, zz = h * (0.16 + k * 0.1);
    rect('n', F - 0.0005, Math.min(a, b), Math.max(a, b), z0 + zz, z1 - zz, CUT, { own });
  }
  // the lines, top to bottom, each its share of the panel
  const pad = h * 0.14, m = h * 0.32, n = lines.length, lh = (h - pad * 2) / n;
  lines.forEach((text, i) => {
    const zt = z1 - pad - i * lh, zb = zt - lh * 0.86;
    const ins = (o.indent && o.indent[i]) || 0;
    cutLetters(words, F, t0 + m + ins, t1 - m - ins, zb, zt, text, own);
  });
}

// One line cut into stone as a V, lit from above, and sooted, back to front on a north wall:
//  1. soot ground into the stone round the letters, smudged a little each way and run down below them
//     (each a faint copy of the line, so it follows the letters instead of sitting in a box);
//  2. the lower wall of the cut, which faces the sky and is the palest stone on the panel;
//  3. the upper wall and the floor, in shadow and black with what the stacks put down, set a hair
//     up so the lit wall shows only as a sliver along the foot of each stroke.
// All at night 0 and with no keyline (`noInk`): cut stone has no outline and doesn't glow.
const SOOT_SMUDGE = 'rgba(28,23,19,0.3)', SOOT_RUN = 'rgba(28,23,19,0.2)';
const CUT_LIT = 'rgb(186,176,158)', CUT_DARK = 'rgb(24,20,17)';
function cutLetters(words, F, t0, t1, z0, z1, text, own) {
  const lh = z1 - z0, s = lh * 0.07, d = lh * 0.08, op = { font: 'deco', own, noInk: true };
  for (const [dt, dz] of [[-s, 0], [s, 0], [0, s], [0, -s]]) words('n', F - 0.0004, t0 + dt, t1 + dt, z0 + dz, z1 + dz, text, SOOT_SMUDGE, 0, op);
  for (const k of [1, 2, 3.2]) words('n', F - 0.0005, t0, t1, z0 - s * k, z1 - s * k, text, SOOT_RUN, 0, op);
  words('n', F - 0.0007, t0, t1, z0, z1, text, CUT_LIT, 0, op);
  words('n', F - 0.0009, t0, t1, z0 + d, z1 + d, text, CUT_DARK, 0, op);
}

// A slice's helpers, or null when the row has no place in its block.
function kitFor(m, args) {
  if (m.bc == null || m.br == null) return null;
  const b = WORKS[m.type] || WORKS.slagworks;
  return blockKit(args, m.bc, m.br, m.facing, [b.w, b.d]);
}

// ── THE LIGHT THAT MOVES, AS A LIVE PART (sixty-fps.md, 2026-12-07) ─────────────────────────────────────
// A furnace's wavering spill, the hammer house's flash and the yard's swept spotlights read the clock, and drawn
// inline they made the whole works an arm that can't be kept: the Slagworks and the Press ran live every frame
// they were in view. Each arm collects them as rows and hands them here, so the building is kept and only these
// are drawn again. Every place is worked out from dx, dy (a replay moves only those), never a closure.
//   ['spill', u, v, z, rgbs, sz, k, own, id]   k times the furnace's flicker for bay `id`
//   ['beat',  u, v, z, rgbs, sz, k]            k times the drop hammer's ten-second thoom (no pool between)
//   ['sweep', u, v0, dv, z, rgbs, sz, k, s]    a pool swept along v by spotlight `s`
//   ['puff',  u, v, z, rgbs, k, id]            the hammer's shove of steam, k times the thoom
const flicker = (now, id) => 0.72 + 0.28 * Math.sin((now || 0) * 0.0031 + id * 1.7) * Math.sin((now || 0) * 0.0013 + id * 0.9);
const thoomAt = (now) => { const beat = ((now || 0) % 10000) / 10000; return beat < 0.04 ? 1 - beat / 0.04 : 0; };
function worksLight(ctx, cam, dx, dy, E, m, seed, night, alpha, now, rows) {
  const K = kitFor(m, { ctx, cam, F: (lx, ly) => facePt(dx, dy, lx, ly, E), E, seed, night, alpha, now });
  if (!K) return;
  for (const r of rows) {
    if (r[0] === 'spill') K.pool(r[1], r[2], r[3], r[4], r[5], r[6] * flicker(now, r[8]), r[7]);
    else if (r[0] === 'beat') { const t = thoomAt(now); if (t > 0) K.pool(r[1], r[2], r[3], r[4], r[5], r[6] * t); }
    else if (r[0] === 'puff') { const t = thoomAt(now); if (t > 0) K.smoke(r[1], r[2], r[3], r[4], r[5] * t, r[6]); }
    else if (r[0] === 'sweep') { const sw = 0.5 + 0.45 * Math.sin((now || 0) * 0.0006 + r[8] * 2.1); K.pool(r[1], r[2] + sw * r[3], r[4], r[5], r[6], r[7], true); }
  }
}

export const WORKS_ARMS = {
  // ══ THE SLAGWORKS ══════════════════════════════════════════════════════════════════════════
  // The Hephaestus Forge & Foundry Company, on its own stone; the Slagworks to everybody else.
  // A deco foundry. A stepped central block of poured concrete, fluted pilasters, a bronze
  // sunburst over the door and copper copings gone to verdigris, between two riveted steel wings
  // whose tall arched windows glow from the hearths. Three fluted stacks behind, each with two
  // scrubber rings and a damper, venting grey haze. A crane gantry runs south over Gantry Alley to
  // the Press, a billet hanging off its hoist, and a conveyor under it carries ingots across.
  slagworks(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
    const K = kitFor(m, { ctx, cam, F, E, seed, night, alpha, now });
    if (!K) return;
    const { box, seg, strut, drum, drumStyle, sphere, rect, archWin, sunburst, words, pool, smoke, plume, blink, wire, door, face } = K;
    const S = SLAG;
    const glow = lit(1, FURNACE_DAY, FURNACE_NIGHT, night);
    const light = [];   // the clock-lit pools, drawn by worksLight as a live part
    // A furnace bay: an arched window onto the hearths, and the thing to look at in the whole quarter.
    // Every pane is its own: heat graded from white-hot at the sill (the hearths are on the floor) to
    // a deep red under the head, a few sooted over, the odd one broken and dark. Some bays have the
    // works' own shapes hung against the glow (a ladle on its chain, the crane's bridge and hook).
    // Iron glazing bars a hair proud of the glass, and a spill of light that wavers on the clock.
    // ⚠ EVERY LIT PANE IS BRIGHTER BY NIGHT THAN BY DAY by over 0.12 in luminance, or GLASS greys it
    // (see FURNACE_NIGHT). The sooted one is kept just over the line; the broken one is meant dark.
    // ⚠ THE PANES ROLL OFF THE BAY'S PLACE, NEVER `night`, so the day and night captures match face
    // for face (gl/world.js drops a night mesh whose count differs).
    const OUTN = { n: -1, s: 1, e: 1, w: -1 };
    const hsh = (a) => { const x = Math.sin(a * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); };
    const heat = (f, k) => lit(k, [196 - 76 * f, 120 - 76 * f, 48 - 30 * f], [255, 178 - 118 * f, 78 - 66 * f], night);
    const SOOT_D = [60, 30, 14], SOOT_N = [150, 52, 12], DARK = [24, 20, 18], SIL = [30, 20, 14];
    let bayN = 0;
    const furnace = (side, at, t, hw, z0, z1, sil = '') => {
      const id = bayN++, sprZ = z1 - hw, rowH = 0.05, rows = Math.max(2, Math.round((sprZ - z0) / rowH)), rh = (sprZ - z0) / rows;
      for (let r = 0; r < rows; r++) for (const c of [0, 1]) {
        const h1 = hsh(id * 31.7 + r * 3.1 + c * 7.9 + seed * 0.013), f = (r + 0.5) / (rows + 1);
        const col = h1 < 0.07 ? DARK : h1 < 0.2 ? lit(1, SOOT_D, SOOT_N, night) : heat(f, 0.86 + 0.22 * hsh(h1 * 91));
        rect(side, at, c ? t : t - hw, c ? t + hw : t, z0 + r * rh, z0 + (r + 1) * rh, col);
      }
      archWin(side, at, t, hw, sprZ - 0.002, z1, heat(1, 0.9));
      // what hangs in the glow: drawn on the glass, under the bars
      const sd = at + OUTN[side] * 0.001, ew = side === 'e' || side === 'w';
      if (sil === 'ladle') {
        rect(side, sd, t - 0.003, t + 0.003, z0 + (sprZ - z0) * 0.45, sprZ + hw * 0.6, SIL);                       // the chain
        rect(side, sd, t - hw * 0.62, t + hw * 0.62, z0 + (sprZ - z0) * 0.36, z0 + (sprZ - z0) * 0.45, SIL);      // the bail
        rect(side, sd, t - hw * 0.5, t + hw * 0.5, z0 + (sprZ - z0) * 0.18, z0 + (sprZ - z0) * 0.36, SIL);        // the ladle
        rect(side, sd, t - hw * 0.56, t + hw * 0.56, z0 + (sprZ - z0) * 0.34, z0 + (sprZ - z0) * 0.37, heat(0, 1)); // its white lip
      } else if (sil === 'crane') {
        rect(side, sd, t - hw, t + hw, z0 + (sprZ - z0) * 0.78, z0 + (sprZ - z0) * 0.86, SIL);                     // the bridge
        rect(side, sd, t + hw * 0.1, t + hw * 0.18, z0 + (sprZ - z0) * 0.5, z0 + (sprZ - z0) * 0.78, SIL);         // the hoist rope
        rect(side, sd, t - hw * 0.05, t + hw * 0.32, z0 + (sprZ - z0) * 0.45, z0 + (sprZ - z0) * 0.52, SIL);       // the hook block
      } else if (sil === 'men') {
        for (const [o, hgt] of [[-0.55, 0.3], [0.45, 0.27]]) {
          const tt = t + o * hw, top = z0 + (sprZ - z0) * hgt;
          rect(side, sd, tt - hw * 0.1, tt + hw * 0.1, z0, top - hw * 0.15, SIL);                                    // a man at the hearth
          rect(side, sd, tt - hw * 0.07, tt + hw * 0.07, top - hw * 0.15, top, SIL);                                 // his head
        }
      }
      const bar = at + OUTN[side] * 0.002, iron = [34, 30, 28];
      rect(side, bar, t - 0.004, t + 0.004, z0, z1 - 0.01, iron);
      for (let r = 1; r < rows; r++) rect(side, bar, t - hw, t + hw, z0 + r * rh - 0.003, z0 + r * rh + 0.003, iron);
      // the spill: light out of the bay onto the yard, wavering as the hearths are worked
      const off = 0.05 * OUTN[side];
      light.push(['spill', ew ? at + off : t, ew ? t : at + off, (z0 + z1) / 2, '255,150,60', 10 + hw * 120, night ? 0.5 : 0.14, true, id]);
    };

    // the plinth everything stands on
    box(S.W0 - 0.02, S.W1 + 0.02, S.N0 - 0.02, S.S1 + 0.02, 0, S.PLINTH, SW_DK, true, 1);

    // ── the wings: riveted steel sheds with a raised monitor down the ridge ──
    for (const [u0, u1, sd] of [[S.W0, S.C0, 'w'], [S.C1, S.W1, 'e']]) {
      box(u0, u1, S.WN, S.S1, S.PLINTH, S.WING, SW_STEEL, true, sd === 'w' ? 10 : 20);
      const um = (u0 + u1) / 2;
      box(um - 0.16, um + 0.16, S.WN + 0.08, S.S1 - 0.08, S.WING, S.WING + 0.07, SW_STEEL, true, sd === 'w' ? 11 : 21);
      box(um - 0.18, um + 0.18, S.WN + 0.06, S.S1 - 0.06, S.WING + 0.07, S.WING + 0.08, SW_DK, true, sd === 'w' ? 12 : 22);
      // the monitor's louvres, glowing a little
      for (const side of ['w', 'e']) rect(side, side === 'w' ? um - 0.16 : um + 0.16, S.WN + 0.12, S.S1 - 0.12, S.WING + 0.015, S.WING + 0.055, lit(0.55, FURNACE_DAY, FURNACE_NIGHT, night));
      // a copper coping along the wing's eaves
      box(u0 - 0.005, u1 + 0.005, S.WN - 0.005, S.WN + 0.02, S.WING - 0.012, S.WING + 0.004, COPPER, true, sd === 'w' ? 13 : 23);
      // the furnace bays: tall arched windows down the outer wall and two on the front
      const outer = sd === 'w' ? u0 : u1;
      for (let k = 0; k < 6; k++) {
        const t = S.WN + 0.18 + k * 0.29;
        if (Math.abs(t - S.LV) < 0.16 || t + 0.075 > S.S1) continue;   // the ladle bay's there, or the wall has ended
        furnace(sd, outer, t, 0.055, S.PLINTH + 0.06, S.WING - 0.09, ['', 'ladle', '', 'men', 'crane', ''][k]);
        rect(sd, outer, t - 0.075, t + 0.075, S.WING - 0.07, S.WING - 0.03, STAIN);    // the soot over each one
      }
      for (const [t, sil] of [[um - 0.2, 'crane'], [um + 0.2, sd === 'w' ? 'men' : 'ladle']]) furnace('n', S.WN, t, 0.06, S.PLINTH + 0.06, S.WING - 0.1, sil);
      // rust bleeding from every rivet line
      for (let k = 0; k < 5; k++) { const t = u0 + 0.1 + k * 0.17; rect('n', S.WN, t, t + 0.012, S.PLINTH, S.WING - 0.02, RUST.map((c) => c * (0.9 + (k % 2) * 0.15))); }
      // the buttresses between the bays, riveted plate stood off the wall, each with a copper cap
      for (let k = 0; k <= 6; k++) {
        const t = S.WN + 0.035 + k * 0.29, o = sd === 'w' ? -1 : 1;
        if (Math.abs(t - S.LV) < 0.13 || t + 0.02 > S.S1) continue;
        box(Math.min(outer, outer + o * 0.035), Math.max(outer, outer + o * 0.035), t - 0.016, t + 0.016, S.PLINTH, S.WING + 0.03, SW_STEEL, true, 14 + k);
        box(Math.min(outer, outer + o * 0.042), Math.max(outer, outer + o * 0.042), t - 0.02, t + 0.02, S.WING + 0.02, S.WING + 0.035, COPPER, true, 15 + k);
      }
      // the hearths' heat coming up through the monitor at night
      if (night) pool(um, (S.WN + S.S1) / 2, S.WING + 0.12, '255,120,40', 20, 0.3);
      // a flood mast on the wing's front corner
      const MU = sd === 'w' ? u0 + 0.06 : u1 - 0.06;
      box(MU - 0.008, MU + 0.008, S.WN + 0.05, S.WN + 0.066, S.WING, S.WING + 0.3, STEEL, true, 16);
      box(MU - 0.04, MU + 0.04, S.WN + 0.03, S.WN + 0.06, S.WING + 0.3, S.WING + 0.33, STEEL, true, 17);
      blink(MU, S.WN + 0.025, S.WING + 0.31, SODIUM, 18 + (sd === 'w' ? 0 : 1), 1.5);
      if (night) pool(MU + (sd === 'w' ? 0.2 : -0.2), S.WN - 0.35, 0.01, SODIUM, 26, 0.4, true);
      // the loading bay at the wing's front: a roller door under a sodium lamp
      rect('n', S.WN, um - 0.1, um + 0.1, S.PLINTH, 0.2, [58, 54, 50]);
      if (night) pool(um, S.WN - 0.08, 0.22, SODIUM, 9, 0.5, true);
      blink(um, S.WN - 0.01, 0.23, SODIUM, 40 + (sd === 'w' ? 0 : 1), 1.2, true);
    }

    // ── the core: a tall poured tower between two pylons, stepped at the crown like a ziggurat ──
    const P0 = S.C0 + S.PY, P1 = S.C1 - S.PY;
    box(P0, P1, S.N0, S.CS, S.PLINTH, S.K0, SW_CONC, true, 30);
    box(P0 + 0.06, P1 - 0.06, S.N0 + 0.06, S.CS - 0.08, S.K0, S.K1, SW_CONC, true, 31);
    box(P0 + 0.14, P1 - 0.14, S.N0 + 0.14, S.CS - 0.2, S.K1, S.K2, SW_CONC, true, 32);
    box(P0 + 0.24, P1 - 0.24, S.N0 + 0.24, S.CS - 0.36, S.K2, S.K3, SW_CONC, true, 33);
    for (const [i, z, ins] of [[0, S.K0, 0], [1, S.K1, 0.06], [2, S.K2, 0.14], [3, S.K3, 0.24]]) {
      box(P0 + ins - 0.012, P1 - ins + 0.012, S.N0 + ins - 0.012, S.N0 + ins + 0.025, z - 0.014, z + 0.006, COPPER, true, 34 + i);
    }
    // the mast on the crown, and the beacon the aircraft keep off
    box(S.MID - 0.014, S.MID + 0.014, S.N0 + 0.36, S.N0 + 0.388, S.K3, S.K3 + 0.26, STEEL, true, 38);
    for (const z of [S.K3 + 0.08, S.K3 + 0.17]) box(S.MID - 0.03, S.MID + 0.03, S.N0 + 0.344, S.N0 + 0.404, z, z + 0.01, STEEL, true, 39);
    blink(S.MID, S.N0 + 0.374, S.K3 + 0.27, '255,60,50', 39, 1.8);
    // the step fronts, a sunburst on each, in bronze gone brown
    sunburst('n', S.N0 + 0.14, S.MID, S.K1 + 0.008, 0.1, BRONZE_DK, 9);
    sunburst('n', S.N0 + 0.24, S.MID, S.K2 + 0.006, 0.08, BRONZE, 9);
    // three furnace lights the height of the tower, between concrete fins, the glass barred in iron
    const iron = [34, 30, 28];
    for (const [t, sil] of [[S.MID - 0.2, 'men'], [S.MID, 'crane'], [S.MID + 0.2, 'ladle']]) {
      furnace('n', S.N0, t, 0.05, 0.49, S.K0 - 0.1, sil);
      for (const e of [-1, 1]) rect('n', S.N0 - 0.001, t + e * 0.05 - 0.008, t + e * 0.05 + 0.008, 0.485, S.K0 - 0.1, STAIN);   // the sooted reveals
      rect('n', S.N0 - 0.002, t - 0.012, t + 0.012, S.K0 - 0.1, S.K0 - 0.07, COPPER_RGB);                                      // the keystone
    }
    for (const t of [S.MID - 0.3, S.MID - 0.1, S.MID + 0.1, S.MID + 0.3]) {
      box(t - 0.016, t + 0.016, S.N0 - 0.035, S.N0 + 0.01, 0.475, S.K0 - 0.02, SW_CONC, true, 46 + Math.round(t * 10));
      box(t - 0.02, t + 0.02, S.N0 - 0.04, S.N0 + 0.01, S.K0 - 0.03, S.K0 - 0.01, COPPER, true, 47 + Math.round(t * 10));
    }
    // soot and rust run down from every coping, and acid rain has cut the copper's green into it
    for (let k = 0; k < 11; k++) {
      const t = P0 + 0.03 + k * 0.068, w = 0.01 + (k % 3) * 0.008;
      const glass = [S.MID - 0.2, S.MID, S.MID + 0.2].some((g) => Math.abs(t + w / 2 - g) < 0.065);
      const len = glass ? 0.07 : 0.18 + ((k * 37) % 11) * 0.035;
      const col = k % 4 === 0 ? VERD.map((c) => c * 0.7) : k % 3 === 0 ? RUST : STAIN;
      rect('n', S.N0, t, t + w, S.K0 - len, S.K0 - 0.014, col);
    }
    for (const sd of ['w', 'e']) for (let k = 0; k < 6; k++) {
      const t = S.N0 + 0.6 + k * 0.13, at = sd === 'w' ? P0 : P1;
      rect(sd, at, t, t + 0.02, S.K0 - 0.24 - (k % 3) * 0.1, S.K0 - 0.014, k % 2 ? RUST : STAIN);
    }
    // ── the pylons either side: fluted, stepped twice, a slot of furnace light up each and a fan
    // of bronze at the head ──
    for (const [u0, u1, i] of [[S.C0, P0, 0], [P1, S.C1, 1]]) {
      const um = (u0 + u1) / 2, F0 = S.N0 - 0.06;
      box(u0, u1, F0, S.CS - 0.06, S.PLINTH, S.PYL, SW_CONC, true, 60 + i);
      box(u0 + 0.025, u1 - 0.025, F0 + 0.025, S.CS - 0.1, S.PYL, S.PYL + 0.06, SW_CONC, true, 62 + i);
      box(u0 + 0.05, u1 - 0.05, F0 + 0.05, S.CS - 0.16, S.PYL + 0.06, S.PYL + 0.1, SW_CONC, true, 64 + i);
      box(u0 - 0.008, u1 + 0.008, F0 - 0.008, F0 + 0.03, S.PYL - 0.014, S.PYL + 0.006, COPPER, true, 66 + i);
      box(u0 + 0.045, u1 - 0.045, F0 + 0.045, F0 + 0.08, S.PYL + 0.096, S.PYL + 0.112, COPPER, true, 68 + i);
      for (const f of [-0.06, -0.035, 0.035, 0.06]) rect('n', F0, um + f - 0.005, um + f + 0.005, S.PLINTH + 0.04, S.PYL - 0.03, STAIN);   // the flutes
      rect('n', F0, um - 0.016, um + 0.016, 0.3, S.PYL - 0.2, glow);
      for (let z = 0.34; z < S.PYL - 0.2; z += 0.06) rect('n', F0 - 0.001, um - 0.016, um + 0.016, z, z + 0.006, iron);
      sunburst('n', F0, um, S.PYL - 0.16, 0.065, BRONZE, 9);
      // the carved roundel: the smith's anvil and two crossed hammers, cut in and black with soot
      const rz = 0.2, rr = 0.05, ring = (r, d) => { const pts = []; for (let j = 0; j < 20; j++) { const a = j * Math.PI / 10; pts.push([um + Math.cos(a) * r, F0 - d, rz + Math.sin(a) * r]); } return pts; };
      face(ring(rr + 0.008, 0.0015), [0, -1, 0], CUT);
      face(ring(rr, 0.0025), [0, -1, 0], CUT_STONE);
      const cut = CUT, dd = F0 - 0.0035, P = (t, z) => [um + t, dd, rz + z];
      face([P(-0.026, 0.004), P(0.03, 0.004), P(0.022, -0.006), P(0.008, -0.008), P(0.01, -0.02), P(0.018, -0.026), P(-0.018, -0.026), P(-0.01, -0.02), P(-0.008, -0.008), P(-0.03, 0.0)], [0, -1, 0], cut);   // the anvil
      for (const sg of [-1, 1]) {
        const ux = sg * 0.024;
        face([P(-ux - 0.002, 0.008), P(-ux + 0.002, 0.008), P(ux * 0.5 + 0.002, 0.04), P(ux * 0.5 - 0.002, 0.04)], [0, -1, 0], cut);   // the haft
        face([P(ux * 0.5 - 0.01, 0.038), P(ux * 0.5 + 0.01, 0.038), P(ux * 0.5 + 0.01, 0.046), P(ux * 0.5 - 0.01, 0.046)], [0, -1, 0], cut);   // the head
      }
      for (const f of [-0.05, 0.03]) rect('n', F0, um + f, um + f + 0.008, S.PYL - 0.36, S.PYL - 0.014, VERD.map((c) => c * 0.75));
      // a sodium flood on the pylon's head, raking the yard
      blink(um, F0 - 0.02, S.PYL - 0.04, SODIUM, 70 + i, 1.4);
      if (night) pool(um, F0 - 0.5, 0.01, SODIUM, 22, 0.35, true);
    }
    // ── the stepped bronze entrance ──
    const ED = S.N0 - 0.06;
    box(S.MID - 0.16, S.MID + 0.16, ED, S.N0 + 0.01, S.PLINTH, 0.26, SW_CONC, true, 50);
    box(S.MID - 0.12, S.MID + 0.12, ED - 0.01, ED + 0.02, 0.26, 0.3, SW_CONC, true, 51);
    box(S.MID - 0.08, S.MID + 0.08, ED - 0.01, ED + 0.02, 0.3, 0.33, COPPER, true, 52);
    rect('n', ED, S.MID - 0.075, S.MID + 0.075, S.PLINTH, 0.2, BRONZE_DK);
    rect('n', ED, S.MID - 0.003, S.MID + 0.003, S.PLINTH, 0.2, [140, 104, 60]);
    sunburst('n', ED, S.MID, 0.2, 0.075, lit(1, [150, 116, 70], [210, 160, 96], night), 9);   // the fanlight
    for (let k = 0; k < 3; k++) box(S.MID - 0.2 + k * 0.03, S.MID + 0.2 - k * 0.03, ED - 0.09 + k * 0.03, ED, S.PLINTH, S.PLINTH + 0.012 * (k + 1), SW_DK, true, 55 + k, true);
    door('n', ED, S.MID, 0.06, 0.2);
    // ── the stonework: the company's name cut over the door, HEPHAESTUS across the tower's first
    // step, a chevron course under the frieze, and a carved roundel on each pylon. The city calls
    // it the Slagworks; the stone says what the company called itself. ──
    engrave(K, S.N0, P0 + 0.05, P1 - 0.05, 0.345, 0.46, ['THE HEPHAESTUS FORGE', '& FOUNDRY COMPANY'], { indent: [0, 0.06] });
    engrave(K, S.N0 + 0.06, P0 + 0.1, P1 - 0.1, S.K0 + 0.022, S.K1 - 0.03, ['HEPHAESTUS']);
    // the chevron course: a row of cut zigzags in darker stone, picked out in copper
    for (let k = 0; k < 22; k++) {
      const a = P0 + 0.01 + k * (P1 - P0 - 0.02) / 22, b = a + (P1 - P0 - 0.02) / 22, c = (a + b) / 2;
      face([[a, S.N0 - 0.0025, 0.322], [b, S.N0 - 0.0025, 0.322], [c, S.N0 - 0.0025, 0.302]], [0, -1, 0], k % 2 ? [104, 96, 84] : COPPER_RGB);
    }
    rect('n', S.N0 - 0.001, P0, P1, 0.322, 0.328, [96, 88, 78]);
    rect('n', S.N0 - 0.001, P0, P1, 0.296, 0.302, [96, 88, 78]);
    if (night) { pool(S.MID, ED - 0.12, 0.3, SODIUM, 12, 0.55, true); pool(S.MID, ED - 0.1, 0.02, SODIUM, 18, 0.28, true); }

    // ── HEPHAESTUS in the forecourt: the smith in bronze gone green, on a stepped granite pedestal,
    // facing up the yard at whoever's coming in, his hammer up and the work held to the anvil in his
    // tongs. The figure is a bake (glass/sculpture.js), reduced from the Modelshop's reference by
    // tools/mesh-gen/statues/hephaestus.py. Drawn by the door tile (the Slagworks row keeps its reach). ──
    if (m.bc === 1 && m.br === 0) {
      const SU = S.MID, SV = S.STATUE_V, Z = 0.2;
      box(SU - 0.215, SU + 0.215, SV - 0.215, SV + 0.215, 0, 0.012, SW_DK, true, 300, true);           // the paving round it
      box(SU - 0.19, SU + 0.19, SV - 0.19, SV + 0.19, 0.012, 0.035, SW_DK, true, 301, true);
      box(SU - 0.165, SU + 0.165, SV - 0.165, SV + 0.165, 0.035, 0.165, SW_CONC, true, 302, true);      // the die
      box(SU - 0.178, SU + 0.178, SV - 0.178, SV + 0.178, 0.165, 0.18, SW_DK, true, 303, true);         // the cornice
      box(SU - 0.168, SU + 0.168, SV - 0.168, SV + 0.168, 0.18, Z, SW_CONC, true, 304, true);
      box(SU - 0.179, SU + 0.179, SV - 0.179, SV + 0.179, 0.155, 0.162, COPPER, true, 305, true);       // a copper band under it
      engrave(K, SV - 0.165, SU - 0.125, SU + 0.125, 0.06, 0.142, ['HEPHAESTUS', 'SMITH OF THE GODS'], { own: true, indent: [0.02, 0.035], ink: 'rgb(238,204,128)' });
      sculpture(K, SMITH, { u: SU - 0.017, v: SV, z: Z - 0.002, k: 0.3 }, SMITH_PAINT, SMITH_HULL, E);
      // the green the rain has run down him, and the floods on him after dark
      for (const o2 of [-0.152, 0.146, 0.156]) rect('n', SV - 0.165, SU + o2, SU + o2 + 0.006, 0.04, 0.155, VERD.map((c) => c * 0.8), { own: true });
      for (const [lu, lv] of [[SU - 0.2, SV - 0.25], [SU + 0.2, SV - 0.25]]) {
        box(lu - 0.012, lu + 0.012, lv - 0.012, lv + 0.012, 0, 0.025, STEEL, true, 330, true);
        blink(lu, lv, 0.03, '255,220,170', 331 + (lu > SU ? 1 : 0), 1.1, true);
      }
      if (night) { pool(SU, SV - 0.08, Z + 0.25, '255,214,160', 24, 0.55, true); pool(SU, SV, 0.01, SODIUM, 22, 0.35, true); }
    }

    // ── the stacks: fluted concrete with two scrubber rings and a damper, venting grey ──
    S.STACKS.forEach(([u, v, top], i) => {
      // the shaft, and the top third blacked by a century of its own smoke
      const SOOT = top - 0.42, rAt = (z) => 0.095 - 0.02 * (z - S.WING) / (top - S.WING);
      drum(u, v, S.WING, SOOT, 0.095, rAt(SOOT), 18, drumStyle([126, 118, 106], 0.12), null, SW_CONC);
      drum(u, v, SOOT, SOOT + 0.1, rAt(SOOT), rAt(SOOT + 0.1), 18, drumStyle([88, 80, 72], 0.12), null, SW_CONC);
      drum(u, v, SOOT + 0.1, top, rAt(SOOT + 0.1), 0.075, 18, drumStyle([50, 46, 42], 0.1), 'rgb(30,27,25)', SW_DK);
      // the foot: a square plinth where it comes through the roof, and the flue's glow at its door
      box(u - 0.12, u + 0.12, v - 0.12, v + 0.12, 0.3, S.WING + 0.08, SW_CONC, true, 56 + i);
      box(u - 0.13, u + 0.13, v - 0.13, v + 0.13, S.WING + 0.07, S.WING + 0.085, COPPER, true, 57 + i);
      // the ladder up the north face and its cage
      rect('n', v - 0.09, u - 0.012, u - 0.008, S.WING + 0.1, top - 0.04, [36, 32, 30]);
      rect('n', v - 0.09, u + 0.008, u + 0.012, S.WING + 0.1, top - 0.04, [36, 32, 30]);
      for (const z of [top - 0.5, top - 0.12]) {
        drum(u, v, z, z + 0.035, 0.13, 0.13, 16, drumStyle([92, 86, 80]), 'rgb(70,66,62)', STEEL);
        for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; seg([u, v], [u + Math.cos(a) * 0.15, v + Math.sin(a) * 0.15], 0.012, z + 0.01, z + 0.025, STEEL, true, 60 + i * 8 + k); }
      }
      drum(u, v, top, top + 0.025, 0.085, 0.085, 16, drumStyle([70, 64, 60]), 'rgb(24,22,20)', SW_DK);
      // the damper: an arm and a flap off the rim
      seg([u + 0.07, v], [u + 0.16, v - 0.03], 0.014, top - 0.03, top, STEEL, true, 70 + i);
      seg([u + 0.15, v - 0.06], [u + 0.17, v + 0.01], 0.02, top - 0.07, top + 0.01, STEEL, true, 74 + i);
      // the plume: dark at the lip, greying as it climbs and leans downwind
      plume(u, v, top + 0.03, { col: [64, 60, 56], far: [150, 148, 144], n: 64, rise: 2.9, spread: 0.66, r0: 0.085, a: 0.95, life: 17000, glow: [255, 132, 60] }, 80 + i);
      if (night) pool(u, v, top + 0.05, '255,120,50', 10, 0.35);   // the flue's glow on the smoke
      blink(u, v, top + 0.04, '255,70,60', 90 + i, 1.4);
      for (let k = 0; k < 3; k++) rect('s', v + 0.095, u - 0.02 + k * 0.02, u - 0.012 + k * 0.02, S.WING + 0.4, top - 0.6, RUST.map((c) => c * 0.8));
    });

    // ── the back: a casting yard under the stacks, ladles and a slag tip ──
    box(S.C0 + 0.05, S.C1 - 0.05, S.CS, S.S1, S.PLINTH, 0.32, SW_STEEL, true, 100);
    for (let k = 0; k < 3; k++) furnace('s', S.S1, S.C0 + 0.25 + k * 0.3, 0.06, S.PLINTH + 0.03, 0.27);
    // the steam the lower vents put out into the shacks' alleys on the east side
    for (let k = 0; k < 3; k++) smoke(S.W1 + 0.04, 0.4 + k * 0.5, 0.05, '206,204,198', 0.55, 110 + k, true);
    for (let k = 0; k < 3; k++) rect('e', S.W1, 0.3 + k * 0.5, 0.38 + k * 0.5, S.PLINTH + 0.01, 0.07, [36, 34, 32]);

    // ── the ladle cranes: a runway cantilevered off each wing's outer wall, over Ladle Lane on the
    // west and the shacks on the east, a trolley on it and a ladle of white metal on the hook ──
    for (const [sd, bcol] of [['w', 0], ['e', 2]]) {
      if (m.bc !== bcol || m.br !== 0) continue;
      const o = sd === 'w' ? -1 : 1, wall = sd === 'w' ? S.W0 : S.W1, tip = wall + o * S.REACH;
      const ua = Math.min(wall, tip), ub = Math.max(wall, tip), RZ = S.WING - 0.08;
      for (const v of [S.LV - 0.07, S.LV + 0.07]) {
        box(ua, ub, v - 0.018, v + 0.018, RZ, RZ + 0.045, SW_STEEL, true, 190, true);
        // the knee brace from low on the wall to the runway's end
        strut([wall, v, RZ - 0.26], [tip - o * 0.04, v, RZ], 0.02, SW_STEEL, 192, true, 8);
      }
      box(tip - 0.02, tip + 0.02, S.LV - 0.09, S.LV + 0.09, RZ - 0.02, RZ + 0.06, SW_DK, true, 196, true);   // the end stop
      for (let k = 0; k < 3; k++) rect('n', S.LV - 0.088, ua + 0.04 + k * 0.12, ua + 0.1 + k * 0.12, RZ + 0.005, RZ + 0.04, [198, 160, 40]);
      // the trolley and the ladle hanging off it
      const tu = wall + o * S.REACH * 0.62, LZ = 0.2;
      box(tu - 0.05, tu + 0.05, S.LV - 0.09, S.LV + 0.09, RZ + 0.045, RZ + 0.1, STEEL, true, 197, true);
      for (const dv of [-0.05, 0.05]) wire([tu, S.LV + dv, RZ + 0.045], [tu, S.LV + dv * 0.8, LZ + 0.12], 1.3, 'rgba(36,34,32,0.95)', true, { pull: 0.02 });
      box(tu - 0.07, tu + 0.07, S.LV - 0.006, S.LV + 0.006, LZ + 0.11, LZ + 0.13, SW_DK, true, 198, true);    // the bail
      drum(tu, S.LV, LZ - 0.06, LZ + 0.08, 0.05, 0.065, 14, drumStyle([70, 58, 48]), null, SW_DK, true);
      // the metal in it, white at the middle, and the lip it's tipping over
      const melt = lit(1, [240, 170, 90], [255, 236, 190], night);
      const disc = [];
      for (let j = 0; j < 12; j++) { const a = j * Math.PI / 6; disc.push([tu + Math.cos(a) * 0.058, S.LV + Math.sin(a) * 0.058, LZ + 0.075]); }
      face(disc, [0, 0, 1], melt, undefined, true);
      // the pour: a thread of white metal down into the mould on the bracket under the wall
      const pu = tu - o * 0.065, mz = 0.07;
      face([[pu - 0.008, S.LV, LZ + 0.06], [pu + 0.008, S.LV, LZ + 0.06], [pu + 0.005, S.LV, mz], [pu - 0.005, S.LV, mz]], [0, -1, 0], melt, undefined, true);
      face([[pu - 0.008, S.LV, LZ + 0.06], [pu + 0.008, S.LV, LZ + 0.06], [pu + 0.005, S.LV, mz], [pu - 0.005, S.LV, mz]], [0, 1, 0], melt, undefined, true);
      box(pu - 0.06, pu + 0.06, S.LV - 0.06, S.LV + 0.06, mz - 0.03, mz, SW_DK, true, 199, true);
      face([[pu - 0.05, S.LV - 0.05, mz + 0.001], [pu + 0.05, S.LV - 0.05, mz + 0.001], [pu + 0.05, S.LV + 0.05, mz + 0.001], [pu - 0.05, S.LV + 0.05, mz + 0.001]], [0, 0, 1],
        lit(1, [200, 96, 40], [255, 170, 80], night), undefined, true);
      strut([wall, S.LV, mz - 0.12], [pu, S.LV, mz - 0.03], 0.018, SW_STEEL, 200, true, 5);
      // light off it all: the lane goes orange under the pour, and the sparks fly
      pool(tu, S.LV, LZ + 0.1, '255,190,110', 12, night ? 0.8 : 0.4, true);
      pool(pu, S.LV, 0.01, '255,130,50', 28, night ? 0.55 : 0.2, true);
      blink(pu, S.LV, mz + 0.02, '255,250,220', 202, 2.4, true);
      blink(pu + o * 0.03, S.LV + 0.03, mz + 0.05, '255,220,150', 203, 1.6, true);
      smoke(tu, S.LV, LZ + 0.12, '210,200,190', 0.5, 204, true);
      // the door the ladle comes out of: a tall bay in the wing wall, burning inside
      rect(sd, wall, S.LV - 0.1, S.LV + 0.1, S.PLINTH, RZ - 0.04, lit(0.85, FURNACE_DAY, FURNACE_NIGHT, night));
      for (let k = 0; k < 4; k++) rect(sd, wall + o * 0.001, S.LV - 0.1 + k * 0.066, S.LV - 0.094 + k * 0.066, S.PLINTH, RZ - 0.04, [30, 28, 26]);
    }

    // ── the gantry over Gantry Alley, south to the Press, and the ingot line under it ──
    const G = GANTRY, gu = (x) => x - WORKS.slagworks.x, gv = (y) => y - WORKS.slagworks.y;
    const U0 = gu(G.x0), U1 = gu(G.x1), V0 = gv(G.y0) - 0.08, V1 = gv(G.y1) + 0.08, Z = G.z;
    if (m.br === 1) {
      const mine = (u) => u >= m.bc && u < m.bc + 1;
      // two runway girders along the alley, each on lattice legs at the alley's edges
      for (const u of [U0, U1]) if (mine(u)) {
        box(u - 0.025, u + 0.025, V0, V1, Z, Z + 0.05, SW_STEEL, true, 120, true);
        for (const v of [V0 + 0.13, V1 - 0.13]) box(u - 0.03, u + 0.03, v - 0.03, v + 0.03, 0, Z, LATTICE, true, 122, true);
      }
      // the bridge across, the trolley on it and the billet on the hoist (the middle column draws them)
      const BV = (V0 + V1) / 2;
      if (mine(S.MID)) {
        box(U0, U1, BV - 0.04, BV + 0.04, Z + 0.05, Z + 0.1, SW_STEEL, true, 130, true);
        box(U0, U1, BV - 0.045, BV + 0.045, Z + 0.1, Z + 0.108, SW_DK, true, 131, true);
        for (let k = 0; k < 6; k++) rect('n', BV - 0.04, U0 + 0.1 + k * 0.28, U0 + 0.26 + k * 0.28, Z + 0.06, Z + 0.09, [198, 160, 40]);   // hazard paint, worn
        const tu = S.MID - 0.25;
        box(tu - 0.06, tu + 0.06, BV - 0.06, BV + 0.06, Z + 0.1, Z + 0.17, STEEL, true, 132, true);
        const hookZ = 0.26;
        for (const o of [-0.02, 0.02]) wire([tu + o, BV, Z + 0.1], [tu + o, BV, hookZ + 0.05], 1.2, 'rgba(40,38,36,0.95)', true, { pull: 0.02 });
        box(tu - 0.05, tu + 0.05, BV - 0.012, BV + 0.012, hookZ + 0.03, hookZ + 0.05, SW_STEEL, true, 133, true);   // the magnet bar
        box(tu - 0.04, tu + 0.04, BV - 0.03, BV + 0.03, hookZ - 0.02, hookZ + 0.03, SW_DK, true, 134, true);
        const hot = lit(1, [236, 150, 70], [255, 214, 150], night);
        for (const sd of ['n', 's']) rect(sd, BV + (sd === 'n' ? -0.03 : 0.03), tu - 0.04, tu + 0.04, hookZ - 0.02, hookZ + 0.03, hot);
        pool(tu, BV, hookZ, '255,170,90', 7, night ? 0.7 : 0.35, true);
        blink(S.MID, BV, Z + 0.11, '255,180,60', 135, 1.2, true);
        if (night) pool(S.MID, BV, Z, SODIUM, 16, 0.3, true);
      }
      // the ingot line: a roller conveyor out of the west wing, across the alley to the Press
      const CU = S.W0 + 0.42;
      if (mine(CU)) {
        box(CU - 0.045, CU + 0.045, S.S1 - 0.04, V1 + 0.04, 0.07, 0.1, SW_STEEL, true, 140, true);
        for (let k = 0; k < 2; k++) box(CU - 0.04, CU + 0.04, S.S1 + 0.15 + k * 0.25, S.S1 + 0.18 + k * 0.25, 0, 0.07, LATTICE, true, 141 + k, true);
        for (let k = 0; k < 3; k++) {
          const v = S.S1 + 0.05 + k * 0.17, hotK = 1 - k * 0.2;
          box(CU - 0.025, CU + 0.025, v, v + 0.06, 0.1, 0.12, SW_DK, true, 150 + k, true);
          face([[CU - 0.025, v, 0.1205], [CU + 0.025, v, 0.1205], [CU + 0.025, v + 0.06, 0.1205], [CU - 0.025, v + 0.06, 0.1205]], [0, 0, 1],
            lit(hotK, [240, 150, 70], [255, 220, 160], night), undefined, true);
        }
        pool(CU, S.S1 + 0.28, 0.13, '255,160,80', 8, night ? 0.6 : 0.3, true);
        // the robot arms that stack the cooling stock, one each side of the line
        for (const [o, s] of [[-0.12, 0], [0.12, 1]]) {
          const b = [CU + o, S.S1 + 0.14 + s * 0.24, 0.02];
          box(b[0] - 0.025, b[0] + 0.025, b[1] - 0.025, b[1] + 0.025, 0, 0.05, STEEL, true, 160 + s, true);
          strut([b[0], b[1], 0.05], [b[0], b[1] + 0.02, 0.2], 0.022, 'ty_junk_crane', 162 + s * 4, true, 3);
          strut([b[0], b[1] + 0.02, 0.2], [CU - o * 0.15, b[1] - 0.06, 0.15], 0.018, 'ty_junk_crane', 170 + s * 4, true, 3);
        }
      }
      // white sparks off the line
      if (mine(CU)) blink(CU, S.S1 + 0.3, 0.14, '255,250,230', 180, 2.2, true);
    }
    if (light.length) armLivePart(worksLight, 9, [ctx, cam, dx, dy, E, m, seed, night, alpha, now, light]);
  },

  // ══ THE FROSTHOUSE ═════════════════════════════════════════════════════════════════════════
  // The coolant works. A windowless block of white-grey concrete gone brown down every joint,
  // wrapped in frosted silver mains with the lagging hanging off them in strips. A wall of
  // condenser fans along the east side on Ladle Lane; rusted spherical tanks on the roof and along
  // the back; a rickety cylinder dock on the west. Its two mains cross the yard on trestles into
  // the back of the rink's west stand. Fog rolls out under the dock doors.
  frosthouse(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
    const K = kitFor(m, { ctx, cam, F, E, seed, night, alpha, now });
    if (!K) return;
    const { box, seg, drum, drumStyle, sphere, rect, words, pool, smoke, plume, blink, wire, door, face } = K;
    const R = FROST;
    const frost = [196, 208, 212], dirtyIce = [150, 160, 162], cracked = [52, 50, 48];

    box(R.W0 - 0.02, R.E1 + 0.02, R.N0 - 0.02, R.S1 + 0.02, 0, 0.03, FH_CONC, true, 1);
    // the block, in two pours, the upper set back a little
    box(R.W0, R.E1, R.N0, R.S0, 0.03, R.TOP - 0.12, FH_CONC, true, 2);
    box(R.W0 + 0.04, R.E1 - 0.04, R.N0 + 0.04, R.S0 - 0.04, R.TOP - 0.12, R.TOP, FH_CONC, true, 3);
    box(R.W0 + 0.035, R.E1 - 0.035, R.N0 + 0.035, R.S0 - 0.035, R.TOP, R.TOP + 0.02, FH_CONC, true, 4);   // the parapet
    // cracks from the heat and the cold, and the rust bleeding out of the rebar under them
    const CR = [[0.3, 0.35], [0.85, 0.5], [1.6, 0.42], [2.2, 0.3], [2.7, 0.55]];
    for (const [t, z] of CR) {
      for (const [sd, at] of [['n', R.N0], ['s', R.S0]]) {
        rect(sd, at, t, t + 0.006, z - 0.16, z, cracked);
        rect(sd, at, t - 0.004, t + 0.01, z - 0.3, z - 0.16, RUST.map((c) => c * 0.85));
      }
    }
    for (let k = 0; k < 6; k++) { const t = 0.2 + k * 0.48; rect('n', R.N0, t, t + 0.05, R.TOP - 0.13, R.TOP - 0.12, STAIN); }   // the pour line, weeping

    // ── the condenser wall: three rows of fans down the whole east side ──
    box(R.E1, R.E1 + 0.06, R.N0 + 0.08, R.S0 - 0.08, 0.06, R.TOP - 0.06, STEEL, true, 10);
    const FE = R.E1 + 0.06;
    for (let row = 0; row < 3; row++) for (let k = 0; k < 7; k++) {
      const t = R.N0 + 0.17 + k * 0.215, z = 0.15 + row * 0.18, r = 0.075;
      rect('e', FE, t - 0.095, t + 0.095, z - 0.085, z + 0.085, [44, 48, 50]);
      const ring = [];
      for (let j = 0; j < 10; j++) { const a = j * Math.PI / 5; ring.push([FE + 0.004, t + Math.cos(a) * r, z + Math.sin(a) * r]); }
      face(ring, [1, 0, 0], [86, 92, 96]);
      for (let b = 0; b < 3; b++) {   // the blades, stopped, as a mesh keeps them
        const a = b * 2.094 + k * 0.7 + row;
        face([[FE + 0.006, t, z], [FE + 0.006, t + Math.cos(a) * r * 0.92, z + Math.sin(a) * r * 0.92], [FE + 0.006, t + Math.cos(a + 0.5) * r * 0.85, z + Math.sin(a + 0.5) * r * 0.85]], [1, 0, 0], [58, 62, 66]);
      }
    }
    for (let k = 0; k < 4; k++) smoke(FE + 0.12, R.N0 + 0.3 + k * 0.4, 0.3, '190,196,198', 0.25, 20 + k, true);   // the warm air off it, shimmering

    // ── the mains: lagged pipes along the front, frosted, the lagging torn ──
    for (const [z, s] of [[0.42, 0], [0.5, 1]]) {
      box(R.W0 + 0.05, R.E1 - 0.05, R.N0 - 0.05 - s * 0.012, R.N0 - 0.015 - s * 0.012, z, z + 0.035, FH_FROST, true, 30 + s);
      for (let k = 0; k < 9; k++) {
        const t = R.W0 + 0.2 + k * 0.31 + s * 0.11;
        if ((k + s) % 3 === 0) box(t, t + 0.03, R.N0 - 0.05 - s * 0.012, R.N0 - 0.04 - s * 0.012, z - 0.07 - (k % 2) * 0.03, z, 'ty_oc_canvas', true, 40 + k + s * 9);   // a strip of lagging hanging off
        else rect('n', R.N0 - 0.05 - s * 0.012, t, t + 0.09, z, z + 0.035, dirtyIce);                                                      // the coils under it, iced over
      }
    }
    // icicles under the mains where the lagging's gone, and the frost creeping down the wall below
    for (const [z, s2] of [[0.42, 0], [0.5, 1]]) {
      const at = R.N0 - 0.052 - s2 * 0.012;
      for (let k = 0; k < 22; k++) {
        const t = R.W0 + 0.11 + k * 0.122 + s2 * 0.05, len = 0.02 + ((k * 7 + s2 * 3) % 5) * 0.011;
        const tt = Math.floor(t), rel = t - tt;
        if (rel < 0.01 || rel > 0.99) continue;
        face([[t - 0.008, at, z], [t + 0.008, at, z], [t, at, z - len]], [0, -1, 0], [206, 222, 232]);
      }
    }
    for (let k = 0; k < 30; k++) {
      const t = R.W0 + 0.08 + k * 0.088 + (k % 3) * 0.013, len = 0.02 + ((k * 11) % 7) * 0.008;
      rect('n', R.N0, t, t + 0.02 + (k % 3) * 0.012, 0.41 - len, 0.41, [150, 160, 164]);
    }
    // black ice and hoarfrost on the apron, where the fog settles and freezes
    for (let k = 0; k < 6; k++) {
      const u = R.W0 + 0.2 + k * 0.45, v = 0.03 + (k % 2) * 0.03, w = 0.16 + (k % 3) * 0.06;
      const col = k % 2 ? [38, 46, 54] : [178, 192, 200];
      face([[u, v, 0.032], [u + w, v + 0.01, 0.032], [u + w - 0.03, v + 0.07, 0.032], [u + 0.02, v + 0.06, 0.032]], [0, 0, 1], col);
    }
    for (let k = 0; k < 5; k++) smoke(R.W0 + 0.3 + k * 0.55, R.N0 - 0.04, 0.02, '228,236,240', 0.4, 170 + k);   // fog down the front
    // the risers up the face
    for (const t of [0.55, 0.78, 2.4]) box(t - 0.02, t + 0.02, R.N0 - 0.045, R.N0 - 0.005, 0.03, R.TOP + 0.04, FH_FROST, true, 50 + t * 10);
    // the coolant mains to the Gardens: up the wall, then north over the yard on trestles
    const MU = MAINS.x - WORKS.frosthouse.x, MV1 = MAINS.y1 - WORKS.frosthouse.y - 0.05, MZ = MAINS.z;
    if (m.bc === Math.floor(MU) && m.br === 0) {
      for (const o of [-0.04, 0.04]) {
        box(MU + o - 0.022, MU + o + 0.022, MV1, R.N0, MZ, MZ + 0.045, FH_FROST, true, 60, true);
        for (let k = 0; k < 4; k++) rect('n', R.N0 - 0.3 - k * 0.2, MU + o - 0.022, MU + o + 0.022, MZ, MZ + 0.045, dirtyIce);
      }
      for (const v of [R.N0 - 0.35, MV1 + 0.25]) {
        box(MU - 0.09, MU + 0.09, v - 0.015, v + 0.015, MZ - 0.02, MZ, STEEL, true, 62, true);
        for (const o of [-0.08, 0.08]) box(MU + o - 0.012, MU + o + 0.012, v - 0.012, v + 0.012, 0, MZ - 0.02, LATTICE, true, 63, true);
      }
      box(MU - 0.08, MU + 0.08, MV1 - 0.04, MV1 + 0.02, MZ - 0.03, MZ + 0.07, FH_TANK, true, 64, true);   // where they go into the stand
      for (let k = 0; k < 3; k++) smoke(MU, R.N0 - 0.2 - k * 0.3, 0.02, '226,232,236', 0.35, 66 + k, true);   // ice off the pipes, steaming
    }

    // ── the tanks: two big spheres on saddles on the roof, a row along the back ──
    for (const [u, v, r, s] of R.ROOF_TANKS) {
      box(u - r * 0.6, u + r * 0.6, v - 0.04, v + 0.04, R.TOP, R.TOP + r * 0.5, STEEL, true, 70 + s);
      sphere(u, v, R.TOP + r * 0.95, r, [128, 98, 78], FH_TANK);
      // the catwalk round its waist, a rail over it, and the ladder up from the roof
      drum(u, v, R.TOP + r * 0.93, R.TOP + r * 0.97, r * 1.12, r * 1.12, 16, drumStyle([70, 72, 72]), 'rgb(60,62,62)', STEEL);
      drum(u, v, R.TOP + r * 1.2, R.TOP + r * 1.22, r * 1.1, r * 1.1, 16, drumStyle([88, 90, 90]), null, STEEL);
      rect('n', v - r * 1.1, u - 0.012, u + 0.012, R.TOP, R.TOP + r * 0.95, [52, 54, 56]);
      blink(u, v, R.TOP + r * 1.98, '255,80,70', 74 + s, 1.0);
      for (let k = 0; k < 3; k++) rect('n', v - r * 0.2, u - r * 0.5 + k * r * 0.4, u - r * 0.45 + k * r * 0.4, R.TOP + r * 0.4, R.TOP + r * 1.2, RUST);
    }
    for (const [u, v, r, s] of R.BACK_TANKS) {
      for (const o of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(u + o[0] * r * 0.55 - 0.01, u + o[0] * r * 0.55 + 0.01, v + o[1] * r * 0.55 - 0.01, v + o[1] * r * 0.55 + 0.01, 0.03, r * 0.9, LATTICE, true, 80 + s);
      sphere(u, v, r * 1.6, r, [122, 92, 72], FH_TANK);
      seg([u, v - r], [u, R.S0], 0.03, r * 1.5, r * 1.5 + 0.03, FH_FROST, true, 90 + s);
    }
    // the compressor house on the roof: louvres, and the exhaust that thuds
    box(R.W0 + 0.25, R.W0 + 0.9, R.S0 - 0.55, R.S0 - 0.12, R.TOP, R.TOP + 0.14, FH_CONC, true, 100);
    for (const sd of ['n', 'w']) for (let k = 0; k < 3; k++) {
      const at = sd === 'n' ? R.S0 - 0.55 : R.W0 + 0.25;
      if (sd === 'n') rect('n', at, R.W0 + 0.3 + k * 0.2, R.W0 + 0.44 + k * 0.2, R.TOP + 0.03, R.TOP + 0.11, [60, 62, 62]);
      else rect('w', at, R.S0 - 0.5 + k * 0.13, R.S0 - 0.4 + k * 0.13, R.TOP + 0.03, R.TOP + 0.11, [60, 62, 62]);
    }
    for (const [u, s] of [[R.W0 + 0.4, 0], [R.W0 + 0.7, 1]]) {
      drum(u, R.S0 - 0.3, R.TOP + 0.14, R.TOP + 0.34, 0.03, 0.03, 10, drumStyle([92, 90, 86]), 'rgb(30,30,30)', STEEL);
      plume(u, R.S0 - 0.3, R.TOP + 0.36, { col: [226, 232, 236], far: [210, 214, 218], n: 12, rise: 0.45, spread: 0.22, r0: 0.035, a: 0.7, life: 5000 }, 110 + s);
    }
    blink(R.E1 - 0.2, R.N0 + 0.2, R.TOP + 0.03, '255,80,70', 115, 1.3);

    // ── the front: the gate office door, a stencilled name, hazard diamonds ──
    rect('n', R.N0, R.MID - 0.07, R.MID + 0.07, 0.03, 0.18, [70, 76, 78]);
    box(R.MID - 0.11, R.MID + 0.11, R.N0 - 0.06, R.N0, 0.2, 0.215, STEEL, true, 120);   // a steel canopy
    door('n', R.N0, R.MID, 0.05, 0.17);
    plaque(K, 'n', R.N0, R.MID - 0.62, R.MID + 0.62, R.TOP - 0.115, R.TOP - 0.025, 'COLDWATER REFRIGERATION & GAS CO.',
      { sub: 'LIQUID GASES  ·  COOLANTS  ·  CRYOGENICS', frame: [150, 158, 160], field: [28, 34, 40], ink: 'rgb(206,220,226)' });
    for (const t of [R.MID - 0.24, R.MID + 0.24]) {
      const z = 0.12, r = 0.04;
      face([[t, R.N0 - 0.003, z + r], [t + r, R.N0 - 0.003, z], [t, R.N0 - 0.003, z - r], [t - r, R.N0 - 0.003, z]], [0, -1, 0], [214, 176, 40]);
    }
    if (night) pool(R.MID, R.N0 - 0.1, 0.22, '230,236,255', 10, 0.45, true);
    blink(R.MID, R.N0 - 0.06, 0.22, '200,220,255', 121, 1.1);

    // ── the cylinder dock: a rickety platform on the west, racks of cylinders, fog under the doors ──
    if (m.bc === 0) {
      const D0 = R.W0 - 0.42;
      box(D0, R.W0, R.DOCK0, R.DOCK1, 0, 0.085, 'ty_oc_board', true, 130, true);
      for (let k = 0; k < 5; k++) box(D0 + 0.01, D0 + 0.03, R.DOCK0 + 0.04 + k * 0.26, R.DOCK0 + 0.06 + k * 0.26, 0.085, 0.3, LATTICE, true, 131 + k, true);
      // the canopy, sagging toward the yard
      for (let k = 0; k < 3; k++) box(D0 - 0.02, R.W0, R.DOCK0 + k * (R.DOCK1 - R.DOCK0) / 3, R.DOCK0 + (k + 1) * (R.DOCK1 - R.DOCK0) / 3, 0.3 - k * 0.006, 0.31 - k * 0.006, PX_TIN, true, 140 + k, true);
      // the cylinders, in racks of a dozen, battered
      for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) {
        const u = D0 + 0.08 + i * 0.075, v = R.DOCK0 + 0.08 + j * 0.16;
        const c = (i + j) % 3 === 0 ? [62, 104, 112] : (i + j) % 3 === 1 ? [118, 122, 120] : [92, 80, 70];
        drum(u, v, 0.085, 0.2, 0.022, 0.022, 8, drumStyle(c), `rgb(${c[0] * 0.7 | 0},${c[1] * 0.7 | 0},${c[2] * 0.7 | 0})`, STEEL, true);
      }
      for (let k = 0; k < 3; k++) rect('w', R.W0, R.DOCK0 + 0.1 + k * 0.32, R.DOCK0 + 0.3 + k * 0.32, 0.085, 0.27, [72, 74, 76]);   // the bay doors
      for (let k = 0; k < 3; k++) smoke(R.W0 - 0.1, R.DOCK0 + 0.2 + k * 0.32, 0.02, '232,238,242', 0.6, 150 + k, true);   // the freezing fog
      if (night) for (let k = 0; k < 2; k++) pool(D0 + 0.1, R.DOCK0 + 0.3 + k * 0.5, 0.28, SODIUM, 10, 0.45, true);
    }
    // the rear racks on the Sidings, which nobody watches
    for (let k = 0; k < 6; k++) {
      const u = R.W0 + 0.2 + k * 0.12, v = R.S0 + 0.12;
      drum(u, v, 0.03, 0.15, 0.025, 0.025, 8, drumStyle([104, 112, 114]), 'rgb(70,76,78)', STEEL);
    }
    box(R.W0 + 0.12, R.W0 + 0.92, R.S0 + 0.06, R.S0 + 0.08, 0.03, 0.17, LATTICE, true, 160);
  },

  // ══ THE PRESS ══════════════════════════════════════════════════════════════════════════════
  // The old munitions and heavy stamping plant. A long shed of dark brick with a band of
  // corrugated steel above it, patched with whatever plate came to hand, under a sawtooth roof of
  // north lights, half of them broken and tarped. A hammer house rises through the middle of the
  // roof, one tall brick stack at the back, and along the slum fence on the east the scrap
  // hoppers, a conveyor tipping offcuts into them and the spotlights over them.
  press(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {
    const K = kitFor(m, { ctx, cam, F, E, seed, night, alpha, now });
    if (!K) return;
    const { box, seg, strut, drum, drumStyle, rect, words, pool, smoke, plume, blink, wire, door, face, owns } = K;
    const Q = PRESS;
    const light = [];   // the clock-lit pools, drawn by worksLight as a live part
    const inside = lit(1, [56, 66, 74], [255, 204, 140], night);
    const tarp = [104, 118, 128].map((x) => x * (night ? 0.5 : 1));

    box(Q.W0 - 0.02, Q.E1 + 0.02, Q.N0 - 0.02, Q.S1 + 0.02, 0, 0.025, PX_BRICK, true, 1);
    box(Q.W0, Q.E1, Q.N0, Q.S1, 0.025, Q.BRICK, PX_BRICK, true, 2);
    box(Q.W0 + 0.005, Q.E1 - 0.005, Q.N0 + 0.005, Q.S1 - 0.005, Q.BRICK, Q.EAVE, PX_TIN, true, 3);
    // the patches: plates of other steel, proud of the sheet, a different rust each
    for (let k = 0; k < 9; k++) {
      const t = Q.W0 + 0.15 + k * 0.27, z0 = Q.BRICK + 0.01 + (k % 3) * 0.02, w = 0.08 + (k % 2) * 0.05;
      if (k % 4 === 1) continue;
      box(t, t + w, Q.N0 - 0.006, Q.N0 + 0.004, z0, z0 + 0.07, PX_PATCH, true, 10 + k);
      box(t + 0.03, t + w + 0.03, Q.S1 - 0.004, Q.S1 + 0.006, z0, z0 + 0.06, PX_PATCH, true, 20 + k);
    }
    // ── the sawtooth: north lights, every third one smashed and tarped ──
    const T = Q.TEETH, tooth = (Q.S1 - Q.N0) / T;
    for (let i = 0; i < T; i++) {
      const v0 = Q.N0 + i * tooth, v1 = v0 + tooth;
      for (let c = 0; c < 3; c++) {
        const u0 = Math.max(Q.W0, c), u1 = Math.min(Q.E1, c + 1);
        if (!owns((u0 + u1) / 2, v0 + 0.01)) continue;
        // the glazing, facing north, in three panes a tile; the tarped ones sag pale
        for (let p = 0; p < 3; p++) {
          const a = u0 + (u1 - u0) * p / 3, b = a + (u1 - u0) / 3, broken = (i * 3 + c * 2 + p) % 3 === 0;
          face([[a, v0, Q.EAVE + Q.RISE], [b, v0, Q.EAVE + Q.RISE], [b, v0, Q.EAVE], [a, v0, Q.EAVE]], [0, -1, 0],
            broken ? tarp : inside, undefined, true);
          face([[a, v0 - 0.001, Q.EAVE + Q.RISE], [a + 0.004, v0 - 0.001, Q.EAVE + Q.RISE], [a + 0.004, v0 - 0.001, Q.EAVE], [a, v0 - 0.001, Q.EAVE]], [0, -1, 0], [40, 38, 36], undefined, true);
        }
        // the roof pitch, from the top of the glass down to the next tooth's foot
        face([[u0, v0, Q.EAVE + Q.RISE], [u1, v0, Q.EAVE + Q.RISE], [u1, v1, Q.EAVE], [u0, v1, Q.EAVE]], [0, Q.RISE, tooth],
          [86, 82, 78].map((x) => x * (night ? 0.5 : 1)), undefined, true);
        // the gable ends: a triangle of sheet at each end of the shed
        for (const [sd, uu] of [['w', Q.W0], ['e', Q.E1]]) if (Math.abs(uu - u0) < 1e-6 || Math.abs(uu - u1) < 1e-6) {
          face([[uu, v0, Q.EAVE], [uu, v0, Q.EAVE + Q.RISE], [uu, v1, Q.EAVE]], sd === 'w' ? [-1, 0, 0] : [1, 0, 0], [96, 90, 84], undefined, true);
        }
      }
    }
    // the roof cowls: ventilators on the pitches, rusted, one still turning out the forge's breath
    for (const [u, i, s2] of [[0.35, 1, 0], [0.75, 3, 1], [2.2, 1, 2], [2.4, 3, 3], [1.15, 4, 4]]) {
      const v = Q.N0 + (i + 0.6) * tooth, z = Q.EAVE + Q.RISE * 0.4;
      drum(u, v, z - 0.03, z + 0.07, 0.035, 0.03, 10, drumStyle([104, 88, 74]), 'rgb(60,52,46)', PX_PATCH);
      drum(u, v, z + 0.07, z + 0.09, 0.045, 0.02, 10, drumStyle([80, 70, 62]), 'rgb(50,44,40)', PX_PATCH);
      if (s2 % 2 === 0) smoke(u, v, z + 0.1, '170,166,160', 0.45, 140 + s2);
    }
    // the drop hammers: every ten seconds a flash out of the hammer house and a shove of steam
    light.push(['beat', Q.MID, 1.1, Q.HAMMER - 0.05, '255,170,90', 26, night ? 0.9 : 0.4]);
    for (let k = 0; k < 3; k++) light.push(['puff', Q.MID - 0.2 + k * 0.2, 1.1, Q.HAMMER + 0.02, '230,226,220', 0.8, 150 + k]);
    // the riveted trusses showing through the broken lights
    if (night) pool(Q.MID, 1, Q.EAVE + 0.05, '255,200,140', 30, 0.2);
    // ── the hammer house, up through the middle of the roof ──
    box(Q.MID - 0.3, Q.MID + 0.3, 0.82, 1.38, Q.EAVE, Q.HAMMER, PX_TIN, true, 40);
    box(Q.MID - 0.32, Q.MID + 0.32, 0.8, 1.4, Q.HAMMER, Q.HAMMER + 0.015, PX_PATCH, true, 41);
    for (let k = 0; k < 4; k++) rect('n', 0.82, Q.MID - 0.26 + k * 0.14, Q.MID - 0.16 + k * 0.14, Q.HAMMER - 0.12, Q.HAMMER - 0.04, inside.map((c) => c * 0.8));
    smoke(Q.MID + 0.15, 1.1, Q.HAMMER + 0.02, '214,212,206', 0.55, 42);
    smoke(Q.MID - 0.12, 1.0, Q.HAMMER + 0.1, '200,198,194', 0.4, 43);
    // the hammer house's louvres, red from the forges under them
    for (const sd of ['w', 'e']) for (let k = 0; k < 3; k++) {
      const at = sd === 'w' ? Q.MID - 0.3 : Q.MID + 0.3;
      rect(sd, at, 0.88 + k * 0.17, 0.99 + k * 0.17, Q.HAMMER - 0.13, Q.HAMMER - 0.04, lit(0.9, FURNACE_DAY, FURNACE_NIGHT, night));
    }
    // ── the stack ──
    box(Q.STACK[0] - 0.08, Q.STACK[0] + 0.08, Q.STACK[1] - 0.08, Q.STACK[1] + 0.08, Q.EAVE, Q.STACK[2] * 0.6, PX_BRICK, true, 50);
    box(Q.STACK[0] - 0.065, Q.STACK[0] + 0.065, Q.STACK[1] - 0.065, Q.STACK[1] + 0.065, Q.STACK[2] * 0.6, Q.STACK[2], PX_BRICK, true, 51);
    box(Q.STACK[0] - 0.075, Q.STACK[0] + 0.075, Q.STACK[1] - 0.075, Q.STACK[1] + 0.075, Q.STACK[2], Q.STACK[2] + 0.03, PX_BRICK, true, 52);
    plume(Q.STACK[0], Q.STACK[1], Q.STACK[2] + 0.04, { col: [58, 54, 52], far: [138, 136, 134], n: 30, rise: 1.1, spread: 0.42, r0: 0.06, a: 0.5, life: 12000, glow: [255, 140, 70] }, 53);
    blink(Q.STACK[0], Q.STACK[1], Q.STACK[2] + 0.04, '255,70,60', 54, 1.3);

    // ── the west end on Ladle Lane: the time office door, a loading bay, the old paint ──
    rect('w', Q.W0, Q.DOOR - 0.05, Q.DOOR + 0.05, 0.025, 0.15, [52, 46, 42]);
    box(Q.W0 - 0.06, Q.W0, Q.DOOR - 0.09, Q.DOOR + 0.09, 0.17, 0.185, STEEL, true, 30);   // a tin hood over it
    door('w', Q.W0, Q.DOOR, 0.045, 0.14);
    if (night) pool(Q.W0 - 0.08, Q.DOOR, 0.17, SODIUM, 8, 0.5, true);
    const bay = (side, at, t, no, s) => {
      rect(side, at, t - 0.17, t + 0.17, 0.025, 0.24, [92, 78, 62]);
      for (let k = 0; k < 7; k++) rect(side, at - 0.001 * (side === 'w' ? 1 : -1), t - 0.17, t + 0.17, 0.04 + k * 0.03, 0.043 + k * 0.03, [70, 60, 50]);
      for (let k = 0; k < 4; k++) rect(side, at - 0.002 * (side === 'w' ? 1 : -1), t - 0.17 + k * 0.09, t - 0.13 + k * 0.09, 0.22, 0.24, k % 2 ? [40, 36, 32] : [176, 146, 52]);   // the chevrons, worn
      words(side, at - 0.003 * (side === 'w' ? 1 : -1), t - 0.08, t + 0.08, 0.17, 0.205, no, 'rgb(208,200,180)', 0, { font: 'stencil' });
      if (night) pool(side === 'w' ? at - 0.1 : t, side === 'w' ? t : at - 0.1, 0.26, SODIUM, 9, 0.4, true);
    };
    bay('w', Q.W0, 1.45, 'C-114');
    bay('n', Q.N0, 2.2, 'C-117');   // onto the service gap, where the ingot line comes in
    plaque(K, 'w', Q.W0, Q.N0 + 0.16, Q.S1 - 0.16, Q.EAVE - 0.115, Q.EAVE - 0.025, 'COLDWATER MUNITIONS & HEAVY STAMPING CO.',
      { sub: 'DROP FORGINGS  ·  PRESSINGS  ·  ORDNANCE' });
    for (let k = 0; k < 8; k++) rect('n', Q.N0 - 0.002, Q.W0 + 0.12 + k * 0.33, Q.W0 + 0.14 + k * 0.33, Q.BRICK - 0.25, Q.BRICK, STAIN);   // the downpipes' stains
    for (let k = 0; k < 5; k++) rect('w', Q.W0 - 0.002, Q.N0 + 0.15 + k * 0.33, Q.N0 + 0.17 + k * 0.33, Q.BRICK - 0.25, Q.BRICK, STAIN);
    // the safety board on the west end, painted over so many times the number has worn through
    rect('w', Q.W0 - 0.001, 1.0, 1.24, 0.09, 0.2, [168, 140, 58]);
    rect('w', Q.W0 - 0.0015, 1.01, 1.23, 0.1, 0.19, [44, 40, 36]);
    words('w', Q.W0 - 0.004, 1.02, 1.22, 0.15, 0.18, 'DAYS SINCE LAST INCIDENT', 'rgb(200,176,90)', 0, { font: 'stencil' });
    words('w', Q.W0 - 0.004, 1.09, 1.15, 0.105, 0.145, '0', 'rgb(214,92,64)', 0, { font: 'stencil' });

    // ── the hopper yard on the slum fence ──
    if (m.bc === 2) {
      const HU = Q.E1 + 0.1, FU = 2.98;
      for (let k = 0; k < 3; k++) {
        const v = 0.35 + k * 0.55;
        for (const o of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(HU + o[0] * 0.04 - 0.008, HU + o[0] * 0.04 + 0.008, v + o[1] * 0.12 - 0.008, v + o[1] * 0.12 + 0.008, 0, 0.1, LATTICE, true, 60 + k, true);
        box(HU - 0.07, HU + 0.07, v - 0.16, v + 0.16, 0.1, 0.2, PX_PATCH, true, 63 + k, true);
        // the offcuts heaped over the rim, catching the light
        for (let j = 0; j < 5; j++) {
          const pu = HU - 0.05 + (j % 3) * 0.05, pv = v - 0.12 + j * 0.06;
          seg([pu - 0.025, pv - 0.01], [pu + 0.025, pv + 0.012], 0.03, 0.2, 0.215 + (j % 2) * 0.012, 'ty_junk', true, 66 + j + k * 5, true);
        }
        blink(HU, v, 0.23, '220,226,232', 80 + k, 0.8, true);
      }
      // the conveyor that tips into them, out of the east wall
      strut([Q.E1, 1.0, 0.3], [HU, 0.9, 0.24], 0.04, PX_TIN, 90, true, 3);
      // the fence, chain-link on posts, cut through in two places
      for (let k = 0; k <= 8; k++) box(FU - 0.006, FU + 0.006, 0.08 + k * 0.23, 0.092 + k * 0.23, 0, 0.16, LATTICE, true, 100 + k, true);
      for (let k = 0; k < 8; k++) if (k !== 2 && k !== 5) box(FU - 0.002, FU + 0.002, 0.086 + k * 0.23, 0.086 + (k + 1) * 0.23, 0.01, 0.15, 'ty_bond_fence', true, 110 + k, true);
      // the spotlights on their poles, swept by the clock
      for (const [v, s] of [[0.2, 0], [1.8, 1]]) {
        box(FU - 0.05 - 0.01, FU - 0.05 + 0.01, v - 0.01, v + 0.01, 0, 0.42, STEEL, true, 120 + s, true);
        box(FU - 0.07, FU - 0.03, v - 0.02, v + 0.02, 0.42, 0.45, STEEL, true, 122 + s, true);
        light.push(['sweep', FU - 0.2, 0.2, 1.6, 0.01, '235,240,255', 9, night ? 0.6 : 0.15, s]);
        blink(FU - 0.05, v, 0.45, '240,244,255', 124 + s, 1.6, true);
      }
    }
    if (light.length) armLivePart(worksLight, 9, [ctx, cam, dx, dy, E, m, seed, night, alpha, now, light]);
  },
};

// ── THE BLOCKS, IN BLOCK COORDINATES ──────────────────────────────────────────────────────────
// The Slagworks (3 by 2): the wings either side, the stepped block in the middle, the stacks
// behind it. N0 is the central block's front, set into the tile from the yard; WN the wings'.
const SLAG = {
  W0: 0.05, W1: 2.95, C0: 0.96, C1: 2.04, MID: 1.5,
  N0: 0.1, WN: 0.2, CS: 1.45, S1: GANTRY.y0 - WORKS.slagworks.y,   // the back wall stands on the gantry's line
  PLINTH: 0.03, WING: 0.58,
  STATUE_V: -0.42,                       // Hephaestus, out in the forecourt on Where the Weigh Was
  REACH: 0.42, LV: 0.62,                 // the ladle cranes: how far out over the lanes, and where along the wing
  PY: 0.17, PYL: 1.1,                    // the pylons' width and height
  K0: 1.04, K1: 1.18, K2: 1.3, K3: 1.4,  // the tower's steps
  STACKS: [[0.62, 1.56, 2.2], [1.5, 1.68, 2.45], [2.38, 1.56, 2.2]],
};
// The Frosthouse (3 by 2): the block, the fans on the east, the dock on the west past column 912.
const FROST = {
  W0: 0.12, E1: 2.8, N0: 0.12, S0: 1.62, S1: 1.95, MID: 1.5, TOP: 0.7,
  DOCK0: 0.25, DOCK1: 1.45,
  ROOF_TANKS: [[0.75, 0.75, 0.2, 0], [1.4, 0.8, 0.2, 1], [2.1, 0.8, 0.16, 2]],
  BACK_TANKS: [[1.5, 1.79, 0.12, 0], [2.05, 1.79, 0.12, 1], [2.55, 1.79, 0.12, 2]],
};
// The Press (3 by 2): the shed, the hopper yard along the slum fence past E1.
// Its north wall stands on the gantry's line, across the service gap from the Slagworks' back.
const PRESS = {
  W0: 0.06, E1: 2.7, N0: GANTRY.y1 - WORKS.press.y, S1: 1.94, MID: 1.5, DOOR: 0.8,
  BRICK: 0.3, EAVE: 0.44, RISE: 0.14, TEETH: 5, HAMMER: 0.76,
  STACK: [0.45, 1.62, 1.45],
};
