// ── THE STREET KIT: COLDWATER'S LANE, WALKWAYS AND WHAT STANDS ON THEM ───────────────────────────
//
// Coldwater Streets (docs/proposals/coldwater-streets.md). One street, built from parts: a 4 m
// lane between two 5.6 m walkways raised 0.18 m, a steel kerb with a light set into
// its face, a metered strip down each walkway with a toll gate at each end of the block, bollards
// every 2.5 m, a crossing in the middle of the block, a public footbridge with a glass lift at
// each end at the end of the block, planters with benches, vents,
// a service channel along the frontage and guard rails at the corners. Every street tile is drawn
// from the same parts; only where they stand changes.
//
// ⚠ THE DRIVER'S VIEW IS THE BUDGET. Everything along the street stands below a cab's eye (about
// 2.2 m) or out at the frontage, and the small parts (panel joints, hatches, tactile studs, sensor
// eyes, comb plates) are drawn near to only. Over the lane there is the crossing's arm and the
// bridges, and nothing else: the brief's overhead cables stay out for this reason. A lit part is a
// thin line or a ring, never a lamp pointed at you. What moves stays down there too: the belts are in
// the floor, and a plume off a vent is gone by the height of a rig.
//
// ⚠ FIVE CONDITIONS, ONE SET OF PARTS. Core down to dirt are material and damage variants of these
// same parts, read from `LEVEL`, so nothing here is a one-off: a walk outward from the core loses
// money block by block. Chrome stops at the middle ring (the Long Watch rule); from Worn down the
// kit is steel plate and concrete. Bridges and the cameras on them don't decay.
//
// ⚠ NO RENDERER IMPORTS, as glass/media-lot.js has none. The renderer finds the tiles and hands this
// a face sink, a light sink, a lettering sink, an ink sink and a steam sink (drawStreetKitPass in
// windshield.js). The geometry
// goes to the depth buffer as a mark's does, unshaded with a normal and a material. Where a block's
// parts stand (`kitPlace`) is worked out here, once, so the people who walk round them
// (glass/street-kit-walk.js) and the paint agree.
//
// Scale: the ruler, a storey of 3.5 m to 0.196 tiles, so 17.857 m a tile and the whole cross-section
// (15.2 m) fits on one tile. `M(m)` is metres to tiles.
// ⚠ BORROWED FROM THE BIRDS, whose number it is, until client/shared/world-scale.js is committed;
// then import TILE_M and m2t from that.
// Frame: x east, y SOUTH, z up, in tiles, camera-relative (the frame cam.proj takes).
import { BIRD_M_PER_TILE as TILE_M } from '../../../../shared/birds.js';
import { floorsFor } from '../../../../shared/skyline-scale.js';
import { KIT_LANDS, KIT_SPANS, SPAN, drawKitSpan, kitCamera } from './street-kit-spans.js';
import { slumStuff } from './slum-kit.js';
export const M = (m) => m / TILE_M;

const TAU = Math.PI * 2;
// A repeatable 0..1 from a seed and a position, so a part keeps its shade from frame to frame.
const hash = (seed, k) => { const x = Math.sin((seed || 0) * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
const newPoint = (x, y, z) => [x, y, z], newQuad = (a, b, c, d) => [a, b, c, d];
const SIDES = Object.freeze([-1, 1]);
const STREET_TREES = false;   // the planter trees down the walkways (see THE PLANTER TREES ARE OFF below)
// Off 2026-11-22 (David): clutter on the walkways. The toll-gate posts at each end of a block, and the junk.
const STREET_GATES = false, STREET_JUNK = false;

// ── THE STREET, IN CONSTANTS ──
// Across the street from the centreline (`v`), along it from the tile centre (`u`). The brief's
// numbers in metres, so the gate (scripts/shapes/street-kit.mjs) can read them back.
export const KIT_M = Object.freeze({
  LANE: 4.0, WALK: 5.6, KERB: 0.18, CAP_W: 0.25,
  PANEL_W: 1.4, PANEL_L: 2.0, PANEL_GAP: 0.07, PANEL_H: 0.02,
  STRIP_W: 1.8, STRIP_H: 0.04, STRIP_EDGE: 0.93, CHEVRON: 2.2,
  BOLLARD_EVERY: 10, BOLLARD_H: 0.95, BOLLARD_IN: 0.5, CROSS_GAP: 2.6,
  ZEBRA_L: 3.2, ZEBRA_BAR: 0.5, ZEBRA_PITCH: 0.8,
  POLE_H: 3.4, POLE_IN: 0.45,
  PLANT_EVERY: 15, PLANT_IN: 1.05, VENT_EVERY: 17,
  GATE_IN: 1.5,
  // The footbridge: the hydrogen hauler is 4.2 m and every bridge clears it by 2.8 m.
  HAULER: 4.2, CLEAR: 2.8, DECK_T: 0.45, DECK_W: 2.6, RAIL_H: 1.1, ARCH: 1.5,
  TOWER_IN: 1.05, TOWER_W: 1.5, TOWER_L: 1.8, TOWER_UP: 2.8, BRIDGE_IN: 6.5,
  LID_W: 0.3, RAIL_RUN: 4.0,
  CAB_EYE: 2.2,
});
const K = KIT_M;
const LANE_HW = M(K.LANE / 2);                 // the kerb face, out from the centreline
const OUT = LANE_HW + M(K.WALK);               // the walkway's outer edge, where the frontage starts
const KERB_H = M(K.KERB);
const STRIP_V = LANE_HW + M(K.WALK / 2);       // the metered strip's centre line
// Paint on the lane, and the lane over the old asphalt. ⚠ ABOVE ROAD_EPS (0.002 tiles, 0.036 m). At
// 0.03 m the lane sat under the road it's drawn over, and went whatever colour the road went.
const LINE_Z = M(0.1), LANE_Z = M(0.07);
const DECK_Z0 = M(K.HAULER + K.CLEAR), DECK_Z1 = DECK_Z0 + M(K.DECK_T);
const TOWER_V = OUT - M(K.TOWER_IN);           // a lift tower's centre, out at the frontage edge
const BRIDGE_U = 0.5 - M(K.BRIDGE_IN);         // where a footbridge crosses its tile
const CROSS_U = 0;                             // where the crossing crosses its tile
const WALK_V = 0.38;                           // the line people walk, out on the free edge (VERGE)

// What the gate and the people read, in tiles.
export const KIT = Object.freeze({ LANE_HW, OUT, KERB_H, LANE_Z, STRIP_V, DECK_Z0, DECK_Z1, TOWER_V, BRIDGE_U, CROSS_U, WALK_V });
// Where the footbridge's lift tower stands on side `s` of a tile: out at the frontage, or on the seam
// down the middle of a two-wide street, where the two halves of the bridge share one tower.
export const kitTowerV = (place, s) => (place && place.inner === s ? s * 0.5 : s * TOWER_V);

// Core-level colours. Chrome is a pale metal that the shader gives a hard highlight; the lane is a
// matte near-black, so the street reads as two bright banks either side of a dark gap.
const PAL = {
  chrome: [214, 222, 230], hatch: [150, 160, 172], band: [10, 12, 16], slab: [11, 13, 18],
  cap: [178, 188, 200], lane: [13, 15, 20], drain: [5, 6, 8], guide: [111, 227, 255], edge: [42, 111, 134],
  cyan: [111, 227, 255], cyanDim: [42, 111, 134], amber: [255, 178, 29], amberDim: [74, 50, 4],
  red: [255, 59, 59], magenta: [255, 79, 163],
  strip: [18, 58, 82], skirt: [52, 60, 74], post: [42, 49, 64], head: [27, 32, 48],
  screen: [4, 16, 25], plinth: [30, 34, 42],
  planter: [42, 49, 64], trunk: [59, 48, 38], crown: [47, 138, 128], bench: [120, 128, 138],
  grate: [10, 12, 16], slat: [34, 38, 46], lid: [36, 42, 52], tactile: [214, 160, 40], stud: [240, 196, 90],
  steel: [154, 166, 181], steelDk: [42, 49, 64], glass: [120, 168, 190], cab: [216, 226, 236],
 
};

// ── WHAT A SURFACE IS (RENDER_TUNE.kitTex; gl/core/glsl/street.js) ──
//
// The lane and the walkways' panels carry a local point a corner, which is how the solids shader knows to lay tar or
// steel on them. z is the kind, and x and y say where the corner is on its own piece:
//   LANE    x metres from the junction's box (LANE_RUN on a straight tile), y metres across from the centreline
//   PANEL   x, y 0 to 1 across and along the panel; z adds 100 for each class (0 polished, 1 worn plate, 2 a patch of
//           something else) and the panel's own number, 0 to 63
//   WALK    a walkway drawn without its panels (the middle and far tiers), or a kerb's cap, with its class
// Near where the paving gives out into mud z also carries how muddy that corner is, 0 to 1: up to MUD_LANE on a lane, which
// has no class or number to spare room for, and up to MUD, which rounds away, on the rest.
// ⚠ SHARED TABLES, NEVER A LIST A FACE. A near tile has a hundred panels and three faces to most of them.
export const SURF = Object.freeze({ LANE: 1000, PANEL: 2000, WALK: 3000, CLASS: 100, IDS: 64, MUD_LANE: 900, MUD: 0.4 });
const LANE_RUN = 50, LANE_M = K.LANE / 2, ARM_M = TILE_M / 2 - LANE_M;
const surfLp = (pts, z) => Object.freeze(pts.map(([x, y]) => Object.freeze([x, y, z])));
// in flatXY's order: (x0, y0), (x1, y0), (x1, y1), (x0, y1)
const LANE_LP = Object.freeze({
  ns: surfLp([[LANE_RUN, -LANE_M], [LANE_RUN, LANE_M], [LANE_RUN, LANE_M], [LANE_RUN, -LANE_M]], SURF.LANE),
  ew: surfLp([[LANE_RUN, -LANE_M], [LANE_RUN, -LANE_M], [LANE_RUN, LANE_M], [LANE_RUN, LANE_M]], SURF.LANE),
  box: surfLp([[0, 0], [0, 0], [0, 0], [0, 0]], SURF.LANE),
  n: surfLp([[ARM_M, -LANE_M], [ARM_M, LANE_M], [0, LANE_M], [0, -LANE_M]], SURF.LANE),
  s: surfLp([[0, -LANE_M], [0, LANE_M], [ARM_M, LANE_M], [ARM_M, -LANE_M]], SURF.LANE),
  w: surfLp([[ARM_M, -LANE_M], [0, -LANE_M], [0, LANE_M], [ARM_M, LANE_M]], SURF.LANE),
  e: surfLp([[0, -LANE_M], [ARM_M, -LANE_M], [ARM_M, LANE_M], [0, LANE_M]], SURF.LANE),
});
const panelTable = (pts) => [0, 1, 2].map((cls) => Array.from({ length: SURF.IDS }, (_, id) => surfLp(pts, SURF.PANEL + cls * SURF.CLASS + id)));
const PANEL_LP = panelTable([[0, 0], [1, 0], [1, 1], [0, 1]]);
const COOL_LP = panelTable([[0.06, 1], [0.34, 1], [0.66, 0], [0.38, 0]]), GLINT_LP = panelTable([[0.55, 1], [0.6, 1], [0.91, 0], [0.86, 0]]);
const WALK_LP = [0, 1, 2].map((cls) => surfLp([[0.5, 0.5], [0.5, 0.5], [0.5, 0.5], [0.5, 0.5]], SURF.WALK + cls * SURF.CLASS));

// ── THE CONDITION LADDER ─────────────────────────────────────────────────────
//
// One street, five states, from the brief's table and the preview's colours. The server's `sc` picks
// the row and every part reads it, so switching a tile's level changes every part and adds no new
// model. ⚠ Every paved level is grey: brown is the dirt's, and the dirt is the south-east corner's.
//   top, topMat   the walkway's surface from a distance
//   panels        what the panels near to are made of; `patch` of them are `patches` instead, `gone`
//                 are missing, `door` are a door somebody laid in the gap, and `tilt` is how far a
//                 panel has lifted, in metres
//   marks         'sheen' is the chrome's two reflection bands, 'scuff' a worn plate's scratches
//   cyan, amber   every small light; a dead one is the same part in the same place, unlit
//   speed         how fast the strip runs, m/s, added to your own walk (about 1.7). Worn still runs, slowly;
//                 stopped from Unmaintained down
//   gateGone, bollardGone, bollardFlat  the share of posts missing or knocked over
//   lean          how far a pole or post has gone over, in radians
//   steam         how hard the vents go: more of it the less anybody is looking after them
const DEAD_CYAN = [16, 35, 43], DEAD_AMBER = [26, 18, 6];
export const LEVEL = Object.freeze([
  { name: 'core', top: PAL.chrome, topMat: 'metal', slab: PAL.slab, panels: [PAL.chrome], panelMat: 'metal', hatch: PAL.hatch, patch: 0, patches: null, gone: 0, door: 0, tilt: 0, marks: 'sheen',
    cap: PAL.cap, capMat: 'metal', lane: PAL.lane, guide: PAL.guide, cyan: PAL.cyan, cyanMat: 'lit', amber: PAL.amber, amberMat: 'lit', edge: true, cracks: 0,
    strip: PAL.strip, stripMat: 'lit', chevron: PAL.cyan, chevronMat: 'lit', speed: 2.6,
    gateGone: 0, bollardGone: 0, bollardFlat: 0, zebra: PAL.amber, zebraMat: 'lit', lamp: 'blink', lean: 0,
    crown: PAL.crown, crownK: 1, tree: 'lit', deck: PAL.chrome, junk: 0, weeds: 0, steam: 1 },
  { name: 'middle', top: [185, 201, 214], topMat: 'metal', slab: PAL.slab, panels: [[185, 201, 214]], panelMat: 'metal', hatch: PAL.hatch, patch: 0.2, patches: [[185, 170, 142], [159, 178, 161], [201, 193, 180], [167, 161, 179]], gone: 0, door: 0, tilt: 0, marks: 'sheen',
    cap: PAL.cap, capMat: 'metal', lane: PAL.lane, guide: PAL.guide, cyan: PAL.cyan, cyanMat: 'lit', amber: PAL.amber, amberMat: 'lit', edge: true, cracks: 0,
    strip: PAL.strip, stripMat: 'lit', chevron: PAL.cyan, chevronMat: 'lit', speed: 1.5,
    gateGone: 0, bollardGone: 0, bollardFlat: 0, zebra: PAL.amber, zebraMat: 'lit', lamp: 'blink', lean: 0,
    crown: [47, 124, 116], crownK: 1, tree: 'lit', deck: [185, 201, 214], junk: 0, weeds: 0, steam: 1.1 },
  { name: 'worn', top: [136, 140, 142], topMat: 'metal', slab: [58, 58, 56], panels: [[142, 147, 151], [128, 133, 138], [153, 152, 145]], panelMat: 'metal', hatch: [104, 108, 112], patch: 0, patches: null, gone: 0.08, door: 0.015, tilt: 0.02, marks: 'scuff',
    cap: [128, 132, 136], capMat: 'metal', lane: PAL.lane, guide: PAL.cyanDim, cyan: PAL.cyanDim, cyanMat: 'lit', amber: PAL.amberDim, amberMat: 'paint', edge: true, cracks: 0,
    strip: [12, 30, 40], stripMat: 'paint', chevron: [32, 72, 86], chevronMat: 'paint', speed: 0.9,
    gateGone: 0, bollardGone: 0.12, bollardFlat: 0, zebra: [176, 122, 16], zebraMat: 'lit', lamp: 'steady', lean: 0,
    crown: [107, 90, 52], crownK: 0.7, tree: 'wilted', deck: [142, 147, 151], junk: 0, weeds: 0, steam: 1.3 },
  { name: 'unmaintained', top: [112, 116, 120], topMat: 'metal', slab: [44, 46, 49], panels: [[118, 122, 127], [104, 108, 113], [129, 133, 137], [94, 98, 103]], panelMat: 'metal', hatch: [84, 88, 92], patch: 0, patches: null, gone: 0.3, door: 0, tilt: 0.05, marks: 'scuff',
    cap: [108, 112, 116], capMat: 'metal', lane: [24, 25, 28], guide: null, cyan: DEAD_CYAN, cyanMat: 'paint', amber: DEAD_AMBER, amberMat: 'paint', edge: false, cracks: 7,
    strip: [20, 22, 22], stripMat: 'paint', chevron: [34, 42, 44], chevronMat: 'paint', speed: 0,
    gateGone: 0.33, bollardGone: 0.3, bollardFlat: 0.25, zebra: [106, 84, 32], zebraMat: 'paint', lamp: 'dead', lean: 0.22,
    crown: null, crownK: 0, tree: 'stump', deck: [110, 111, 106], junk: 3, weeds: 20, steam: 1.6 },
  { name: 'dirt', dirt: true, deck: [110, 111, 106], junk: 6, weeds: 12, steam: 0 },
]);

// ── WHERE A BLOCK'S PARTS STAND ──────────────────────────────────────────────
//
// A kit tile: a road whose district sets a street condition, straight or a junction. Dust is dirt,
// so it only takes the kit at the dirt level, and there the kit lays no paving.
export function kitCell(c) {
  return !!c && !!LEVEL[c.sc] && !!c.road && !c.bt && !c.mark && !c.lk && c.rdeg == null && (c.ft !== 'dust' || LEVEL[c.sc].dirt === true);
}
// Whether a kit tile is a built street with a lane and walkways, or the dirt that's left. The
// people's walk, the raised kerb and the old road furniture all ask this rather than kitCell: at the
// dirt level there's no lane to keep anybody out of.
export const kitPaved = (c) => kitCell(c) && !LEVEL[c.sc].dirt;
// The other one: a street nobody paved. The floor asks it, to lay mud on the tile (earthRoad in windshield.js).
export const kitDirt = (c) => kitCell(c) && LEVEL[c.sc].dirt === true;
// The ground a slab breaks up into: a street nobody paved, a camp, or bare dirt with nothing on it. One answer, for the
// floor's broken slabs (slumEarth in windshield.js) and for the kit's own ends.
export const kitMud = (c) => !!c && !c.bt && (kitDirt(c) || c.mark === 'camp' || (!c.road && !c.wv && (c.biome === 'dirt' || c.biome === 'oldcoldwater')));
const SIDE = Object.freeze({ n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] });
// The sides of an unmaintained tile where the paving gives out: `ends`, those a dirt street carries on from, and `mud`,
// those with bare ground along the frontage. Only the bottom paved level lets go; above it somebody still lays an edge.
function frayOf(at, rx, ry, c, seam) {
  if (c.sc < 3 || LEVEL[c.sc].dirt) return NO_FRAY;
  const rd = c.rd || '';
  let ends = '', mud = '';
  for (const d of 'nesw') {
    const nb = at(rx + SIDE[d][0], ry + SIDE[d][1]);
    if (rd.includes(d)) { if (kitDirt(nb)) ends += d; } else if (!seam.includes(d) && kitMud(nb)) mud += d;
  }
  return ends || mud ? { ends, mud } : NO_FRAY;
}
const NO_FRAY = Object.freeze({ ends: '', mud: '' });
const FRAY_U = M(5);   // how far in from an end the strips, bollards and drains stop: past every slab that can have gone
// How much of its height the paving has kept at a point of a tile, 0 to 1: somebody walking off the end of a walkway comes
// down with the slabs instead of off a step.
export function kitFray(P, lx, ly) {
  let k = 1;
  const ramp = (m, a, b) => { const t = Math.min(1, Math.max(0, (m - a) / (b - a))); k = Math.min(k, t * t * (3 - 2 * t)); };
  for (const d of P.ends || '') ramp((0.5 - lx * SIDE[d][0] - ly * SIDE[d][1]) * TILE_M, 1.2, 4.2);
  for (const d of P.mud || '') ramp((OUT - lx * SIDE[d][0] - ly * SIDE[d][1]) * TILE_M, 0, 1.4);
  return k;
}
const KIT_RUN_MAX = 24;   // how far along the street a block is looked for, each way
const PLACE = new WeakMap();
// The sides of a tile with a paved kit tile beyond them that no road joins it to: the two halves of a
// two-wide street, whose walkways run on into each other. Auto-tiled neighbours are always joined, so
// this only ever finds roads authored side by side.
function seamOf(at, rx, ry, rd) {
  let out = '';
  for (const [d, ox, oy] of [['n', 0, -1], ['e', 1, 0], ['s', 0, 1], ['w', -1, 0]]) {
    if (!rd.includes(d) && kitPaved(at(rx + ox, ry + oy))) out += d;
  }
  return out;
}
// What a tile is and what stands on it, or null for no kit. `at(rx, ry)` is the cell at a window
// index, `wide(rx, ry, axis)` the road's `{ width, index }` across (blockSpan in windshield.js). A road
// two tiles wide is two kit streets side by side; a wider one takes no kit. Kept per cell object, which
// is replaced when the window is.
//   axis   'ns' or 'ew' on a straight tile, null on a junction, corner or end
//   run    { i, n }: the straight tile's place in its block of straight kit tiles
//   cross  the block's crossing is on this tile, at CROSS_U
//   bridge a footbridge crosses this tile, at BRIDGE_U: the last tile of a block of two or more,
//          unless that tile is `nfb` (flags.no_footbridge), and then the block goes without;
//          a tile that is `fb` (flags.footbridge) takes it in place of the last tile
//   span   'service', 'sky' or 'exec', an upper bridge crossing this tile (glass/street-kit-spans.js),
//          or null
//   seam   the sides whose walkway runs on to the tile edge, 'e' and so on
//   inner  which side of a straight tile is the middle of a two-wide street: -1, 1, or 0 on any other
//   ends, mud   the sides where the paving breaks up (frayOf)
export function kitPlace(at, rx, ry, wide) {
  const c = at(rx, ry);
  if (!kitCell(c)) return null;
  const was = PLACE.get(c);
  if (was !== undefined) return was;
  const rd = c.rd || '';
  const axis = rd === 'ns' || rd === 'ew' ? rd : null;
  const seam = seamOf(at, rx, ry, rd), { ends, mud } = frayOf(at, rx, ry, c, seam);
  const across = (axis && wide && wide(rx, ry, axis)) || { width: 1, index: 0 };
  // A two-wide road's west or north half has its partner on the +v side. A partner that isn't a paved
  // kit tile, a lock lane say, leaves this half with nothing to join, and no kit.
  const inner = across.width === 2 ? (across.index === 0 ? 1 : -1) : 0;
  const joined = !inner || seam.includes(axis === 'ns' ? (inner > 0 ? 'e' : 'w') : (inner > 0 ? 's' : 'n'));
  let out = null;
  if (axis && across.width <= 2 && joined) {
    const sx = axis === 'ns' ? 0 : 1, sy = axis === 'ns' ? 1 : 0;
    // A block is paved or dirt: a run of tiles doesn't take a crossing from the far side of the line.
    const paved = kitPaved(c), same = (cc) => kitCell(cc) && cc.rd === axis && kitPaved(cc) === paved;
    let lo = 0, hi = 0;
    while (lo < KIT_RUN_MAX && same(at(rx - sx * (lo + 1), ry - sy * (lo + 1)))) lo++;
    while (hi < KIT_RUN_MAX && same(at(rx + sx * (hi + 1), ry + sy * (hi + 1)))) hi++;
    const run = { i: lo, n: lo + hi + 1 };
    // A tile flagged `footbridge` (`fb`) takes the block's bridge; otherwise its last tile does.
    let pin = -1;
    for (let k = -lo; k <= hi; k++) if (at(rx + sx * k, ry + sy * k)?.fb) { pin = lo + k; break; }
    const bridgeHere = (pin >= 0 ? run.i === pin : run.i === run.n - 1) && !c.nfb;
    out = { axis, arms: rd, seam, ends, mud, inner, run, cross: paved && run.i === Math.floor((run.n - 1) / 2), bridge: paved && run.n >= 2 && bridgeHere,
      span: spanOn(at, rx, ry, axis, run, inner), level: c.sc };
  } else if (!axis && rd.length) out = { axis: null, arms: rd, seam, ends, mud, inner: 0, run: null, cross: false, bridge: false, span: null, level: c.sc };
  PLACE.set(c, out);
  return out;
}
// How many storeys a tile offers an upper bridge to land in: none unless it's a building with floors
// (KIT_LANDS). A mark is a shed or a wall with no facade to run into, so it offers none either.
const landing = (c) => (c && KIT_LANDS.has(c.bt) && !c.mark ? floorsFor(c.bt, c.flr) : 0);
// The upper bridge on one tile of a block, if any. The whole block is worked out from its first tile
// the same way from every tile in it, so the tiles agree: each class wants one place along the
// block, dearest first, and takes the nearest free tile with both flanks tall enough for it. So a
// block has one of each at most, and only where there are towers to hold them up. Over a two-wide
// street a bridge goes from the far side of one half to the far side of the other, and the west or
// north half (`inner` 1) is the one that draws it.
function spanOn(at, rx, ry, axis, run, inner = 0) {
  if (inner < 0) return null;
  const sx = axis === 'ns' ? 0 : 1, sy = axis === 'ns' ? 1 : 0, reach = inner ? 2 : 1;
  const flank = (i) => {
    const x = rx + sx * (i - run.i), y = ry + sy * (i - run.i);
    return Math.min(landing(at(x - sy, y - sx)), landing(at(x + sy * reach, y + sx * reach)));
  };
  const taken = new Map();
  for (const { kind, floors, at: want } of KIT_SPANS) {
    const aim = want * (run.n - 1);
    let best = -1;
    for (let i = 0; i < run.n; i++) {
      if (taken.has(i) || flank(i) < floors) continue;
      if (best < 0 || Math.abs(i - aim) < Math.abs(best - aim)) best = i;
    }
    if (best >= 0) taken.set(best, kind);
  }
  return taken.get(run.i) || null;
}

// Whether a tile's dynamic pass has anything to draw at that distance. The renderer asks this before
// it runs one, so it has to stay true of drawStreetKit's dynamic pass: the gate checks that a tile this
// says no to draws nothing. A junction has no belts or vents, and the dirt has only what's overhead.
const CROSS_POLES = false;   // the crossing's lamp poles; see THE CROSSING
export function kitMoves(P, near) {
  if (P.span) return true;
  return !LEVEL[P.level].dirt && !!P.axis && (near || !!P.cross || !!P.bridge);
}

// What a walker meets at a point on a kit tile, from the same numbers the build draws with: `rail`
// is true when a body of radius `body` (tiles) touches a corner guard rail, and `belt` is the
// strip's carry under the point, [vx, vy] in tiles a second, or null off a running strip. (lx, ly)
// is the point in tiles from the tile centre; `seed` is the renderer's (wx * 73 + wy * 149), so a
// rail somebody had away for scrap is the one that isn't drawn. A strip with no speed carries
// nobody, which is Unmaintained.
// `bollard` is true when the body touches a standing bollard (one knocked flat is stepped or driven over);
// that needs `s0`, the tile centre's world coordinate along the street, as the build spaces them from it.
export function kitFoot(P, lx, ly, seed, body = 0, s0 = null, soil = false) {
  const LV = P && LEVEL[P.level];
  const out = { rail: false, belt: null, bollard: false };
  if (!LV || LV.dirt) return out;
  if (P.axis) {
    const ns = P.axis === 'ns', lat = ns ? lx : ly;
    for (const s of [-1, 1]) {
      if (!(LV.speed > 0) || Math.abs(lat - s * STRIP_V) > M(K.STRIP_W / 2)) continue;
      const v = (ns ? -s : s) * M(LV.speed);
      out.belt = ns ? [0, v] : [v, 0];
    }
    const u = ns ? ly : lx;
    if (soil && ((P.ends.includes(ns ? 's' : 'e') && u > 0.5 - FRAY_U) || (P.ends.includes(ns ? 'n' : 'w') && u < FRAY_U - 0.5))) return { ...out, belt: null };
    if (s0 != null) out.bollard = kitBollardHit(P, LV, u, lat, s0, body);
    return out;
  }
  const arms = P.arms || '', RUN = M(K.RAIL_RUN), RIN = LANE_HW + M(0.3), r = M(0.05) + body;
  // A rail along one axis at `c` across it, from a0 to a1 along it.
  const near = (ax, a0, a1, c) => {
    const a = ax ? lx : ly, b = ax ? ly : lx, lo = Math.min(a0, a1) - r, hi = Math.max(a0, a1) + r;
    return a >= lo && a <= hi && Math.abs(b - c) <= r;
  };
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    if (LV.lean && hash(seed, sx * 3 + sy + 90) < 0.5) continue;
    const armX = arms.includes(sx > 0 ? 'e' : 'w'), armY = arms.includes(sy > 0 ? 's' : 'n');
    const end = (d) => Math.min(soil && P.ends.includes(d) ? 0.5 - FRAY_U : 0.5, LANE_HW + RUN);
    if (armX && near(true, sx * LANE_HW, sx * end(sx > 0 ? 'e' : 'w'), sy * RIN)) out.rail = true;
    if (armY && near(false, sy * LANE_HW, sy * end(sy > 0 ? 's' : 'n'), sx * RIN)) out.rail = true;
  }
  return out;
}

// Whether a body of radius `body` at (u along, v across) touches a standing bollard: the posts the build draws
// (BOLLARDS in drawStreetKit), from the same spacing, the same crossing gap and the same roll for which are gone.
const BOLLARD_R = M(0.12);
function kitBollardHit(P, LV, u, v, s0, body) {
  const r = BOLLARD_R + body, vb = LANE_HW + M(K.BOLLARD_IN);
  if (Math.abs(Math.abs(v) - vb) > r) return false;
  const s = v < 0 ? -1 : 1, every = K.BOLLARD_EVERY, off = 1.5;
  const k0 = Math.round(((s0 + u) * TILE_M - off) / every);
  for (let k = k0 - 1; k <= k0 + 1; k++) {
    const up = (k * every + off) / TILE_M - s0;
    if (Math.abs(up - u) > r) continue;
    if (P.cross && Math.abs(up - CROSS_U) < M(K.CROSS_GAP)) continue;
    const roll = hash(s, Math.round((s0 + up) * TILE_M * 4));
    if (roll < LV.bollardGone + LV.bollardFlat) continue;
    return true;
  }
  return false;
}

// ── THE FOOTBRIDGE LIFTS ─────────────────────────────────────────────────────
//
// Both cars of a footbridge rest at the bottom. Step into either one there and, after a beat for the doors,
// both go up together; they wait at the top for LIFT_DWELL seconds and come back down, unless somebody up
// there steps in or presses for them. A call button stands by each tower's door, at the foot and on the deck:
// the top one fetches the cars up, the bottom one sends them down. It's client side, like the ride, so each
// viewer's lifts answer to that viewer. A bridge is keyed by its tile's seed (kitLiftKey), the two halves of a
// two-wide street sharing the west or north half's, so the seam tower is one car whichever half asks.
const LIFT_T = 5, LIFT_DWELL = 8, LIFT_BOARD = 1.2;   // seconds: a trip, the wait at the top, the doors
const LIFTS = new Map();   // key -> { a: ms the rise starts, d: seconds held at the top }
export const kitLiftKey = (P, seed) => (P && P.inner < 0 ? seed - (P.axis === 'ns' ? 73 : 149) : seed);
// Where the cars are, 0 at the bottom to 1 at the top, linear in time, and which way they're going.
function liftState(key, now) {
  const L = LIFTS.get(key);
  if (!L) return { k: 0, phase: 'down' };
  const t = (now - L.a) / 1000;
  if (t <= 0) return { k: 0, phase: 'down', queued: true };
  if (t < LIFT_T) return { k: t / LIFT_T, phase: 'rising' };
  if (t < LIFT_T + L.d) return { k: 1, phase: 'up' };
  if (t < 2 * LIFT_T + L.d) return { k: 1 - (t - LIFT_T - L.d) / LIFT_T, phase: 'falling' };
  return { k: 0, phase: 'down' };
}
// Somebody asks for the cars. `at` is 'board-bottom' (stepped into a car at the foot), 'board-top' (stepped
// into one up top), 'call-top' (the deck's button: bring them up) or 'call-bottom' (the foot's: send them down).
export function kitLiftCall(key, at, now) {
  if (key == null) return;
  const S = liftState(key, now), L = LIFTS.get(key);
  const up = at === 'board-bottom' || at === 'call-top';
  if (up) {
    if (S.phase === 'down') { if (!S.queued) LIFTS.set(key, { a: now + (at === 'board-bottom' ? LIFT_BOARD * 1000 : 0), d: LIFT_DWELL }); }
    else if (S.phase === 'falling') LIFTS.set(key, { a: now - S.k * LIFT_T * 1000, d: LIFT_DWELL });   // turned round where they are
    else if (S.phase === 'up') L.d = Math.max(L.d, (now - L.a) / 1000 - LIFT_T + LIFT_DWELL);
    return;
  }
  // down: off the top after a beat for the doors, or straight away on the button
  const wait = at === 'board-top' ? LIFT_BOARD : 0.3;
  if (S.phase === 'up') L.d = Math.min(L.d, Math.max(0, (now - L.a) / 1000 - LIFT_T + wait));
  else if (S.phase === 'rising') L.d = Math.min(L.d, wait);
}
// What the lights on the buttons and over the doors show: 'idle', 'up' (going up or there) or 'down'.
export function kitLiftShow(key, now) {
  const S = liftState(key, now);
  return S.phase === 'rising' || S.phase === 'up' || S.queued ? 'up' : S.phase === 'falling' ? 'down' : 'idle';
}
// Where a footbridge's lift car is at clock `now` (ms), its floor in tiles. Both towers' cars move together.
// The dynamic pass draws the car here, and kitDeck stands a walker on it, so the car you ride is the car you see.
// Where a car's floor stands at rest, and how far above that both cars are at `now`: the 'cars' pass draws them at
// CAR_REST and a caller lifts the whole group by kitCarRise.
const CAR_REST = KERB_H + M(0.12);
export function kitCarRise(P, seed, now) { return kitCarZ(P, 1, now, kitLiftKey(P, seed)) - CAR_REST; }
export function kitCarZ(P, s, now, key) {
  const k = liftState(key, now || 0).k;
  const e = k * k * (3 - 2 * k);
  return KERB_H + M(0.12) + (DECK_Z1 - KERB_H - M(0.12)) * e;
}
// The call buttons by a tower's door, in the street frame: one on the walkway at the foot, one on the deck.
// A shared seam tower has them on the side this half draws it from.
export function kitLiftButtons(P) {
  if (!P || !P.bridge || !P.axis) return [];
  const tw = M(K.TOWER_W / 2), tl = M(K.TOWER_L / 2), out = [];
  for (const s of [-1, 1]) {
    if (s === P.inner && s < 0) continue;
    const v = kitTowerV(P, s);
    out.push({ s, u: BRIDGE_U + tl + M(0.35), v: v - s * (tw + M(0.25)), z: KERB_H, at: 'call-bottom' });
    out.push({ s, u: BRIDGE_U + tl - M(0.05), v: v - s * (tw + M(0.35)), z: DECK_Z1, at: 'call-top' });
  }
  return out;
}

// The footbridge under somebody on foot at (lx, ly) tiles from the tile centre, whose feet are at `h` tiles.
// `riding` is true when the step starts inside a lift tower. Answers `floor`, the height they stand at there,
// and `solid`, true when they can't be there: a tower whose car isn't at their feet (it's the shaft, or the car
// is coming down on them), or off the deck while up on it (the glass rails). On the ground away from the
// towers the deck is overhead and nothing changes. A tile with no footbridge answers null.
// A tower is walled on its back and sides and has its door on the lane side, facing the deck; a shared seam
// tower has a door on each side. The door stands open only while the car is at your level.
const LIFT_STEP = M(0.6), CAR_IN = M(0.15);
export function kitDeck(P, lx, ly, h, now, riding = false, body = 0, key = null) {
  if (!P || !P.bridge || !P.axis || LEVEL[P.level]?.dirt) return null;
  const ns = P.axis === 'ns', u = ns ? ly : lx, v = ns ? lx : ly;
  const tw = M(K.TOWER_W / 2), tl = M(K.TOWER_L / 2), hu = M(K.DECK_W / 2);
  for (const s of [-1, 1]) {
    const tv = kitTowerV(P, s);
    const du = Math.abs(u - BRIDGE_U), dv = v - tv;
    if (du <= tl - CAR_IN && Math.abs(dv) <= tw - CAR_IN) {
      const z = kitCarZ(P, s, now, key);
      return { floor: z, solid: !riding && Math.abs(z - h) > LIFT_STEP, lift: s, key };
    }
    // the tower's walls, a body's width thick, below its roof
    if (body > 0 && h < DECK_Z1 + M(K.TOWER_UP) && du <= tl + body && Math.abs(dv) <= tw + body) {
      const front = s * dv < 0 || s === P.inner;   // the door side (both sides of a seam tower)
      const inDoor = front && du <= tl - CAR_IN - body * 0.5;
      if (!inDoor) return { floor: h, solid: true };
      const z = kitCarZ(P, s, now, key);
      if (!riding && Math.abs(z - h) > LIFT_STEP) return { floor: h, solid: true };   // the door's shut: no car here
    }
  }
  // out of a car between floors: the shaft's wall
  if (riding && Math.abs(h - KERB_H) > LIFT_STEP && Math.abs(h - DECK_Z1) > LIFT_STEP) return { floor: h, solid: true };
  if (h < (DECK_Z0 + KERB_H) / 2) return { floor: 0, solid: false };
  const vL = kitTowerV(P, -1) + tw, vR = kitTowerV(P, 1) - tw;
  const on = Math.abs(u - BRIDGE_U) <= hu - body && v >= vL - M(0.2) && v <= vR + M(0.2);
  return { floor: DECK_Z1, solid: !on };
}

// ── THE BUILD ────────────────────────────────────────────────────────────────
//
// `o` is everything the renderer knows about this tile and this frame:
//   dx, dy        tile centre, camera-relative
//   place         kitPlace's answer for the tile
//   s0            the tile centre's world coordinate along the axis, in tiles: anything that
//                 repeats along the street (bollards, planters, vents, dashes) is spaced from it, so
//                 a run carries on across tiles and doesn't move when the map window recentres
//   part          'static', 'dynamic', or undefined for both. The renderer runs 'static' once a tile and
//                 keeps it (KIT_SETS in windshield.js), so it may not read now, night or the camera
//   near          true within arm's length: the small parts
//   seed, now, night, alpha
//   face(pts, rgb, a, n, mat, lp) one convex polygon; `n` and `mat` absent for a lit face, `lp` for one with no
//                                 surface of its own (SURF)
//   light(x, y, z, rgb, s, a)     a glow
//   text(quad, label, css, lit)   lettering on a quad wound TL, TR, BR, BL as it is read
//   line(a, b)                    an ink line between two points; absent with the ink off. The city's
//                                 outline comes off the depth buffer and can't see a step this low,
//                                 so the parts that sit on the ground are ruled by hand
//   steam(x, y, seed, gain)       a plume off a grate; near to, and only in the dynamic pass
//   still                         true with moving parts stopped (RENDER_TUNE.motion 0)
//   p3(x, y, z), l4(a, b, c, d)   a point and a quad's list, from the renderer's pool if it has one: a
//                                 pass that's drawn again next frame needn't make new arrays for them
// A face whose `mat` is 'film' is glass: see the film range in gl/solids.js.
export function drawStreetKit(o) {
  const P = o.place;
  const LV = P && LEVEL[P.level];
  if (!LV) return;
  const alpha = o.alpha == null ? 1 : o.alpha;
  const night = Math.min(1, Math.max(0, o.night || 0));
  // Three tiers by distance: `near` (the small parts), the middle, and `far`, where only what
  // still reads from a cab down the street is drawn: the walkways, the kerbs, the lane's paint, the
  // strips, the trees, and the crossings and bridges. Bollards, vents and chevrons are gone by then.
  const dx = o.dx, dy = o.dy, near = !!o.near, far = !near && !!o.far;
  const doStatic = o.part !== 'dynamic', doDynamic = o.part !== 'static';
  // The dynamic pass in two (o.dyn): 'belts' is what moves all the time (the chevrons, the steam, the cameras, a
  // span's moving parts), 'parts' what only changes state (the crossing lamps, the lift cars and their buttons), which
  // a caller can keep until o.sig says it changed. Absent, both, as before.
  const doBelts = doDynamic && o.dyn !== 'parts' && o.dyn !== 'cars', doParts = doDynamic && o.dyn !== 'belts';
  // 'cars' is the lift cars alone, drawn at rest for a caller that moves them on the GPU (kitCarRise); `o.carsApart`
  // leaves them out of 'parts' for the same caller. Absent, the cars are drawn where the clock has them, as before.
  const onlyCars = o.dyn === 'cars', withCars = !(o.carsApart && o.dyn === 'parts');
  const P3 = o.p3 || newPoint, L4 = o.l4 || newQuad;

  // `xf` is set while a damaged part is drawn: every point goes through it, so a pole leans and a
  // bollard falls over without a second copy of its geometry (see `tilted`).
  let xf = null;
  // On the GPU the shader turns the normal to the eye and shades, so the normal goes over as wound.
  const face = (pts, base, mat, a = alpha, lp) => {
    if (pts.length < 3) return;
    if (xf) pts = pts.map(xf);
    if (mat === 'lit') { o.face(pts, base, a); return; }
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const nl = Math.hypot(nx, ny, nz); if (!(nl > 1e-12)) return;
    o.face(pts, base, a, P3(nx / nl, ny / nl, nz / nl), mat || 'paint', lp);
  };
  const pane = (pts, base, a) => face(pts, base, 'film', a * alpha);
  const write = o.text ? (quad, label, css, lit) => o.text(xf ? quad.map(xf) : quad, label, css, lit) : null;
  const line = o.line ? (a, b) => o.line(xf ? xf(a) : a, xf ? xf(b) : b) : null;
  // Draws `draw` turned about the ground at (x, y) in tile-local coordinates, its top going over
  // toward (gx, gy), a unit direction, by `ang` radians. `up` lifts it clear of the ground, for a
  // part lying on its side rather than leaning.
  const tilted = (x, y, gx, gy, ang, draw, up = 0) => {
    const ox = dx + x, oy = dy + y, c = Math.cos(ang), s = Math.sin(ang);
    xf = ([px, py, pz]) => {
      const rx = px - ox, ry = py - oy, rz = pz - KERB_H, along = rx * gx + ry * gy;
      const a2 = along * c + rz * s, z2 = rz * c - along * s;
      return [ox + rx + gx * (a2 - along), oy + ry + gy * (a2 - along), KERB_H + up + z2];
    };
    try { draw(); } finally { xf = null; }
  };
  const T = (x, y, z) => P3(dx + x, dy + y, z);
  // An axis-aligned box in tile-local x, y. Five faces: nothing here is seen from underneath, except
  // what hangs over the lane, which asks for its bottom.
  const boxXY = (x0, x1, y0, y1, z0, z1, base, mat, top = base, topMat = mat, under = false, topLp) => {
    const A = T(x0, y0, z0), B = T(x1, y0, z0), C = T(x1, y1, z0), D = T(x0, y1, z0);
    const A1 = T(x0, y0, z1), B1 = T(x1, y0, z1), C1 = T(x1, y1, z1), D1 = T(x0, y1, z1);
    face(L4(A1, B1, C1, D1), top, topMat, alpha, topLp);
    face(L4(A, B, B1, A1), base, mat); face(L4(B, C, C1, B1), base, mat);
    face(L4(C, D, D1, C1), base, mat); face(L4(D, A, A1, D1), base, mat);
    if (under) face(L4(D, C, B, A), base, mat);
  };
  const flatXY = (x0, x1, y0, y1, z, base, mat, lp) => face([T(x0, y0, z), T(x1, y0, z), T(x1, y1, z), T(x0, y1, z)], base, mat, alpha, lp);
  // A tapered upright drum with a lid, in tile-local x, y.
  const drum = (x, y, r0, r1, z0, z1, n, base, mat, lid = base, lidMat = mat) => {
    const ring = (r, z) => { const out = []; for (let i = 0; i < n; i++) { const a = (i + 0.5) / n * TAU; out.push(T(x + Math.cos(a) * r, y + Math.sin(a) * r, z)); } return out; };
    const b = ring(r0, z0), t = ring(r1, z1);
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; face([b[i], b[j], t[j], t[i]], base, mat); }
    if (lid) face(t, lid, lidMat);
  };
  // A square strut between two points.
  const strut = (a, b, r, base, mat) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(d[0], d[1], d[2]);
    if (!(L > 1e-6)) return;
    const u = [d[0] / L, d[1] / L, d[2] / L];
    const s1l = Math.hypot(-u[1], u[0]);
    const s1 = s1l > 1e-6 ? [-u[1] / s1l * r, u[0] / s1l * r, 0] : [r, 0, 0];
    const s2 = [u[1] * s1[2] - u[2] * s1[1], u[2] * s1[0] - u[0] * s1[2], u[0] * s1[1] - u[1] * s1[0]];
    const at = (p, i, j) => [p[0] + s1[0] * i + s2[0] * j, p[1] + s1[1] * i + s2[1] * j, p[2] + s1[2] * i + s2[2] * j];
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let k = 0; k < 4; k++) {
      const [i0, j0] = q[k], [i1, j1] = q[(k + 1) % 4];
      face([at(a, i0, j0), at(a, i1, j1), at(b, i1, j1), at(b, i0, j0)], base, mat);
    }
  };

  // The street frame: `u` along it, `v` across it. A junction has no axis, and nothing placed in this
  // frame stands on one.
  const ns = P.axis !== 'ew';
  const U = ns ? [0, 1] : [1, 0], V = ns ? [1, 0] : [0, 1];
  const F = (u, v, z) => P3(dx + U[0] * u + V[0] * v, dy + U[1] * u + V[1] * v, z);
  const loc = (u, v) => [U[0] * u + V[0] * v, U[1] * u + V[1] * v];
  // A box in the street frame: centre (u, v), half-extents (hu along, hv across).
  const box = (u, v, hu, hv, z0, z1, base, mat, top = base, topMat = mat, under = false) => {
    const [a, b] = loc(u - hu, v - hv), [c, d] = loc(u + hu, v + hv);
    boxXY(Math.min(a, c), Math.max(a, c), Math.min(b, d), Math.max(b, d), z0, z1, base, mat, top, topMat, under);
  };
  const flat = (u, v, hu, hv, z, base, mat) => {
    const [a, b] = loc(u - hu, v - hv), [c, d] = loc(u + hu, v + hv);
    flatXY(Math.min(a, c), Math.max(a, c), Math.min(b, d), Math.max(b, d), z, base, mat);
  };
  const drumAt = (u, v, r0, r1, z0, z1, n, base, mat, lid, lidMat) => { const [x, y] = loc(u, v); drum(x, y, r0, r1, z0, z1, n, base, mat, lid, lidMat); };
  // Tilted about (u, v) with its top going over toward (du, dv), in the street frame.
  const tiltedAt = (u, v, du, dv, ang, draw, up) => { const [x, y] = loc(u, v), [gx, gy] = loc(du, dv); tilted(x, y, gx, gy, ang, draw, up); };
  // The rim of a box in the street frame, in ink. The depth-based outline gets a part that stands up
  // from the street, and misses a part this close to the ground.
  const rimAt = (u, v, hu, hv, z) => {
    if (!line) return;
    const a = F(u - hu, v - hv, z), b = F(u + hu, v - hv, z), c = F(u + hu, v + hv, z), d = F(u - hu, v + hv, z);
    line(a, b); line(b, c); line(c, d); line(d, a);
  };
  // A quad standing across the street at `u`, read by somebody facing -toward along it. `r` is
  // which way +v lies on their right. Wound TL, TR, BR, BL as read.
  const signQuad = (u, v, hw, z0, z1, toward) => {
    const r = toward * (ns ? 1 : -1);
    return [F(u, v - r * hw, z1), F(u, v + r * hw, z1), F(u, v + r * hw, z0), F(u, v - r * hw, z0)];
  };
  // What the upper bridges and the cameras draw with (glass/street-kit-spans.js).
  const tools = () => ({ box, strut, face, pane, F, line, text: write, light: o.light, signQuad, near, far, doStatic, doDynamic, now: o.now, night });
  // A bridge over a two-wide street is centred on the seam, half a tile across from this tile's
  // centre, and reaches that much further each way.
  const spanTools = () => {
    const B = tools();
    if (!P.inner) return B;
    const c = 0.5 * P.inner;
    return { ...B, land: SPAN.LAND + 0.5, F: (u, v, z) => F(u, v + c, z), box: (u, v, ...rest) => box(u, v + c, ...rest) };
  };
  const spanOver = () => drawKitSpan(P.span, spanTools());

  const arms = P.arms || '';
  const has = (d) => arms.includes(d);
  // Where the paving gives out (frayOf), when the floor has mud to lay under it: `uLo`..`uHi` is as much of a straight
  // tile as still has its strips and bollards.
  const ENDS = o.soil ? P.ends || '' : '', MUD = o.soil ? P.mud || '' : '';
  const uLo = ENDS.includes(ns ? 'n' : 'w') ? FRAY_U - 0.5 : -0.5, uHi = ENDS.includes(ns ? 's' : 'e') ? 0.5 - FRAY_U : 0.5;
  const uMid = (uLo + uHi) / 2, uHalf = (uHi - uLo) / 2;
  const sideOf = (s) => (ns ? (s > 0 ? 'e' : 'w') : s > 0 ? 's' : 'n');   // which side of the tile +v or -v is

  // What lies about on the dirt (glass/slum-kit.js), its metres put down at this tile. `o.stuff` false is the plain boxes
  // and spikes it was, for a device that can't spare the faces.
  const stuff = o.stuff !== false && LV.dirt ? slumStuff((pts, rgb, mat, lp) => face(pts.map((p) => T(M(p[0]), M(p[1]), M(p[2]))), rgb, mat, alpha, lp), { lite: !near }) : null;

  // A weed: a three-sided spike, or a clump of three together (slum-kit.js tuft). Rust and dirt grow them, near to only.
  // ⚠ A RUSTY STREET HAS HUNDREDS, one clump to every hole in its paving, so a clump is three faces. As three of the
  // slum's own weeds it was a hundred and fifty, and Marrow on foot sent 73% more faces for it (perf/footwork).
  const grown = o.stuff !== false && !LV.dirt && LV.weeds ? slumStuff((pts, rgb, mat) => face(pts.map((p) => T(M(p[0]), M(p[1]), M(p[2]))), rgb, 'paint')) : null;
  const weed = (x, y, z, h) => {
    const r = M(0.06), a0 = hash(o.seed, x * 977 + y * 613) * TAU;
    const b = [0, 1, 2].map((i) => T(x + Math.cos(a0 + i * TAU / 3) * r, y + Math.sin(a0 + i * TAU / 3) * r, z));
    const top = T(x + r * 0.8, y, z + h);
    for (let i = 0; i < 3; i++) face([b[i], b[(i + 1) % 3], top], [79, 107, 42], 'paint');
  };
  // Junk: a crate, a drum or a panel somebody prised up, by the roll `r`, standing at (x, y).
  const junkAt = (x, y, z, r) => {
    const a = M(0.3 + hash(o.seed, x * 31) * 0.5), b = M(0.3 + hash(o.seed, y * 37) * 0.6);
    if (r < 0.45) boxXY(x - a, x + a, y - b, y + b, z, z + M(0.3 + r), [74, 64, 56], 'paint');
    else if (r < 0.8) drum(x, y, M(0.3), M(0.3), z, z + M(0.9), near ? 8 : 5, r < 0.62 ? [138, 61, 30] : [79, 90, 58], 'paint', [40, 36, 32], 'paint');
    else boxXY(x - M(0.7), x + M(0.7), y - M(1), y + M(1), z, z + M(0.06), [138, 143, 147], 'paint');
  };

  // ── THE DIRT: NOTHING WAS EVER BUILT HERE ──
  // A track with two ruts, puddles standing in it, junk and weeds. No paving, no strips, no bollards,
  // no crossing, and no words: Old Coldwater carries none. The bridges still go over.
  if (LV.dirt) {
    if (doStatic) {
      const brown = [106, 80, 52], rut = [64, 46, 28], water = [34, 58, 74], Z = o.soil ? 0 : LANE_Z;
      if (!o.soil) flatXY(-0.5, 0.5, -0.5, 0.5, LANE_Z, brown, 'paint');
      const blob = (px, py, r, z, rgb, mat) => {
        const n = 8, pts = [];
        for (let k = 0; k < n; k++) pts.push(T(px + Math.cos(k / n * TAU) * r, py + Math.sin(k / n * TAU) * r * 0.6, z));
        face(pts, rgb, mat);
      };
      // Worn and churned patches, so it reads as ground and not as a brown floor.
      if (!far && !o.soil) for (let i = 0; i < 7; i++) {
        const px = (hash(o.seed, i * 3 + 21) - 0.5) * 0.8, py = (hash(o.seed, i * 3 + 22) - 0.5) * 0.8, r = M(1.2 + hash(o.seed, i * 3 + 23) * 2.2);
        blob(px, py, r, LANE_Z + M(0.005), i % 2 ? [92, 68, 44] : [120, 94, 64], 'paint');
      }
      if (!o.soil) for (const e of [-1, 1]) {
        if (!P.axis || P.axis === 'ns') flatXY(e * M(0.9) - M(0.35), e * M(0.9) + M(0.35), -0.5, 0.5, LANE_Z + M(0.01), rut, 'paint');
        if (!P.axis || P.axis === 'ew') flatXY(-0.5, 0.5, e * M(0.9) - M(0.35), e * M(0.9) + M(0.35), LANE_Z + M(0.01), rut, 'paint');
      }
      if (!far) {
        if (!o.soil) for (let i = 0; i < 3; i++) {
          blob((hash(o.seed, i * 3 + 1) - 0.5) * 0.7, (hash(o.seed, i * 3 + 2) - 0.5) * 0.7, M(0.7 + hash(o.seed, i * 3 + 3) * 1.1), LANE_Z + M(0.02), water, 'metal');
        }
        // In the verge, off the ruts, so a hauler still has a way through: `side` is which verge, `off` how far out in
        // metres and `run` where along the street. A junction has only its corners.
        const verge = (side, off, run) => { const v = side * off, u = P.axis ? run : (run < 0 ? -1 : 1) * Math.max(3.4, Math.abs(run)); return P.axis === 'ew' ? [u, v] : [v, u]; };
        if (stuff) for (let i = 0; i < LV.junk; i++) {
          const a = hash(o.seed, i * 5 + 40), b = hash(o.seed, i * 5 + 41), c = hash(o.seed, i * 5 + 42), e = hash(o.seed, i * 5 + 43), sd = o.seed + i * 17;
          // Three heaps, and then odd things on their own, down one verge and then the other.
          const [x, y] = verge(i % 2 ? 1 : -1, 3.6 + c * 3.4, ((Math.floor(i / 2) + 0.2 + b * 0.6) / Math.ceil(LV.junk / 2) - 0.5) * 16);
          if (i < 3) stuff.junk(x, y, e * TAU, sd);
          else [stuff.drum, stuff.crate, stuff.tyre, stuff.bundle, stuff.blocks, stuff.bucket, stuff.jerrycan][Math.floor(a * 7)](x, y, e * TAU, sd);
        } else for (let i = 0; i < LV.junk; i++) {
          const a = hash(o.seed, i * 5 + 40), b = hash(o.seed, i * 5 + 41);
          junkAt((a < 0.5 ? -1 : 1) * (M(2.2) + hash(o.seed, i * 5 + 42) * M(5)), (b - 0.5) * 0.85, Z, hash(o.seed, i * 5 + 43));
        }
        // A burnt-out pod on one tile in eight, nose down in the verge.
        if (stuff && hash(o.seed, 77) < 0.125) {
          const [x, y] = verge(hash(o.seed, 78) < 0.5 ? -1 : 1, 5.2, 0);
          stuff.wreck(x, y, (P.axis === 'ew' ? Math.PI / 2 : 0) + (hash(o.seed, 79) - 0.5) * 0.9, o.seed + 5);
        } else if (hash(o.seed, 77) < 0.125) {
          const px = (hash(o.seed, 78) < 0.5 ? -1 : 1) * M(4.5), n = near ? 10 : 6, rx = M(0.95), ry = M(1.9), zt = M(1.0);
          const shell = [58, 51, 48];
          for (let i = 0; i < n; i++) {
            const a = i / n * TAU, b = (i + 1) / n * TAU;
            const lo = (t) => T(px + Math.cos(t) * rx, Math.sin(t) * ry, Z), hi = (t) => T(px + Math.cos(t) * rx * 0.55, Math.sin(t) * ry * 0.6, zt);
            face([lo(a), lo(b), hi(b), hi(a)], shell, 'paint');
          }
          const lid = []; for (let i = 0; i < n; i++) { const t = i / n * TAU; lid.push(T(px + Math.cos(t) * rx * 0.55, Math.sin(t) * ry * 0.6, zt)); }
          face(lid, [24, 22, 20], 'paint');
        }
      }
      if (near) for (let i = 0; i < LV.weeds; i++) {
        const a = hash(o.seed, i * 2 + 60), b = hash(o.seed, i * 2 + 61);
        if (stuff) { const v = (a < 0.5 ? -1 : 1) * (2.6 + (a * 2 % 1) * 5.4), u = (b - 0.5) * 17; stuff.weeds(P.axis === 'ew' ? u : v, P.axis === 'ew' ? v : u, o.seed + i * 7, 0.22 + b * 0.3); } else
        weed((a < 0.5 ? -1 : 1) * (M(2.4) + (a * 2 % 1) * M(5)), (b - 0.5) * 0.95, Z, M(0.2 + b * 0.4));
      }
    }
    if (P.span) spanOver();
    return;
  }

  // ── THE GROUND: LANE, WALKWAYS, KERBS ──
  if (doStatic) {
    // A walkway is a dark slab with the panels standing on it. Far off it's the slab with a panel-
    // coloured top; near to, the slab drops by a panel's thickness and the panels sit on it with a
    // gap between each, so the joints read as dark lines and each panel carries two bands of sheen. One
    // panel in sixteen is an inspection hatch: duller, bolted at the corners, with a status pip.
    // Down the ladder a panel is patched, dented, lifted, missing or a door somebody laid in the gap.
    const surf = LV.marks === 'sheen' ? 0 : 1;   // SURF's class for this level's panels
    // ── THE PAVING GIVES OUT ──
    // On a side the mud comes up to, the panels nearest it have gone, further in on some rows than others; the ones left
    // at the edge have heaved, and what broke off lies in the mud.
    // Metres in from the edge that have gone, on side `d` at `lat` tiles across it.
    const cutM = (d, lat) => {
      const h = hash(o.seed, 900 + 'nesw'.indexOf(d) * 53 + Math.round(lat * TILE_M / 1.4));
      return ENDS.includes(d) ? 1.2 + 3 * h : h < 0.55 ? 1.0 : 0;
    };
    const goneBy = (x, y) => {
      for (const d of ENDS) if ((0.5 - x * SIDE[d][0] - y * SIDE[d][1]) * TILE_M < cutM(d, x * SIDE[d][1] + y * SIDE[d][0])) return true;
      for (const d of MUD) if ((OUT - x * SIDE[d][0] - y * SIDE[d][1]) * TILE_M < cutM(d, x * SIDE[d][1] + y * SIDE[d][0])) return true;
      return false;
    };
    // How much of the mud is carried this far in, 1 at the edge to 0 well up the street, and a surface's local points with
    // that added (SURF.MUD): the shader lays it. These are lists of their own, on the few tiles with an edge like this.
    const tracked = (x, y) => {
      let k = 0;
      for (const d of ENDS) k = Math.max(k, 1 - ((0.5 - x * SIDE[d][0] - y * SIDE[d][1]) * TILE_M - 0.6) / 9);
      for (const d of MUD) k = Math.max(k, 0.8 - (OUT - x * SIDE[d][0] - y * SIDE[d][1]) * TILE_M / 6);
      return Math.min(1, k);
    };
    const muddy = (lp, pts) => (ENDS || MUD ? lp.map((l, i) => { const k = tracked(pts[i][0], pts[i][1]); return [l[0], l[1], l[2] + (l[2] < SURF.PANEL ? SURF.MUD_LANE : SURF.MUD) * k]; }) : lp);
    const boxLp = (lp, x0, x1, y0, y1) => (ENDS || MUD ? muddy(lp, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) : lp);
    // A loose piece lying about: a box `2a` by `2b` turned by `ang` and tipped, `ta` and `tb` the rise at its ends.
    const loose = (x, y, a, b, ang, ta, tb, z, th, rgb, mat, lp) => {
      const c = Math.cos(ang), s = Math.sin(ang), at = (i, j, up) => T(x + c * i * a - s * j * b, y + s * i * a + c * j * b, z + i * ta + j * tb + up);
      const Q = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      face(Q.map(([i, j]) => at(i, j, 0)), rgb, mat, alpha, lp);
      const side = rgb.map((v) => Math.round(v * 0.55));
      for (let k = 0; k < 4; k++) { const [i, j] = Q[k], [m, n] = Q[(k + 1) % 4]; face([at(i, j, -th), at(m, n, -th), at(m, n, 0), at(i, j, 0)], side, 'paint'); }
    };
    // A broken lump, five-sided and never level.
    const lump = (x, y, r, h, rgb, k) => {
      const n = 5, a0 = hash(o.seed, k) * TAU, tip = (hash(o.seed, k + 1) - 0.5) * h, P5 = [];
      for (let i = 0; i < n; i++) { const a = a0 + (i + 0.6 * hash(o.seed, k + 2 + i)) / n * TAU, q = r * (0.7 + 0.5 * hash(o.seed, k + 9 + i)); P5.push([x + Math.cos(a) * q, y + Math.sin(a) * q, h + tip * Math.cos(a)]); }
      face(P5.map(([px, py, pz]) => T(x + (px - x) * 0.82, y + (py - y) * 0.82, pz)), rgb, 'paint');
      const side = rgb.map((v) => Math.round(v * 0.62));
      for (let i = 0; i < n; i++) { const p = P5[i], q = P5[(i + 1) % n]; face([T(p[0], p[1], 0), T(q[0], q[1], 0), T(x + (q[0] - x) * 0.82, y + (q[1] - y) * 0.82, q[2]), T(x + (p[0] - x) * 0.82, y + (p[1] - y) * 0.82, p[2])], side, 'paint'); }
    };
    // The lane over a piece of the tile. On a side the mud comes up to it stops in a broken line with a dark edge, lumps of
    // it past that.
    const lane = (x0, x1, y0, y1, lp) => {
      const e = 1e-6, d = ENDS.includes('e') && x1 > 0.5 - e ? 'e' : ENDS.includes('w') && x0 < e - 0.5 ? 'w' : ENDS.includes('s') && y1 > 0.5 - e ? 's' : ENDS.includes('n') && y0 < e - 0.5 ? 'n' : null;
      if (!d) { flatXY(x0, x1, y0, y1, LANE_Z, LV.lane, 'paint', boxLp(lp, x0, x1, y0, y1)); return; }
      const ew = d === 'e' || d === 'w', hi = d === 'e' || d === 's', n = far ? 5 : 10;
      const c0 = ew ? y0 : x0, cW = (ew ? y1 - y0 : x1 - x0), a0 = ew ? x0 : y0, a1 = ew ? x1 : y1, L = a1 - a0;
      const mixLp = (a, b) => [0, 1, 2].map((i) => (lp[0][i] * (1 - a) + lp[1][i] * a) * (1 - b) + (lp[3][i] * (1 - a) + lp[2][i] * a) * b);
      // a point `t` across (0..1) and `m` metres back from the end, or at the inner side
      const pt = (t, m) => { const a = m == null ? (hi ? a0 : a1) : hi ? a1 - M(m) : a0 + M(m), c = c0 + t * cW; return ew ? [a, c] : [c, a]; };
      const uv = ([x, y]) => mixLp((x - x0) / (x1 - x0), (y - y0) / (y1 - y0));
      const cut = []; for (let i = 0; i <= n; i++) cut.push(0.4 + (i <= 1 || i >= n - 1 ? 1.2 : 2.7) * hash(o.seed, 950 + 'nesw'.indexOf(d) * 31 + i));
      for (let i = 0; i < n; i++) {
        const A = pt(i / n), B = pt((i + 1) / n), C = pt((i + 1) / n, cut[i + 1]), D = pt(i / n, cut[i]);
        face([A, B, C, D].map(([x, y]) => T(x, y, LANE_Z)), LV.lane, 'paint', alpha, muddy([A, B, C, D].map(uv), [A, B, C, D]));
        face([T(D[0], D[1], 0), T(C[0], C[1], 0), T(C[0], C[1], LANE_Z), T(D[0], D[1], LANE_Z)], LV.lane.map((v) => v >> 1), 'paint');
      }
      if (near && L > 0) for (let i = 0; i < 11; i++) {
        const [x, y] = pt(0.05 + 0.9 * hash(o.seed, i * 7 + 1001), 2.6 * hash(o.seed, i * 7 + 1002) - 0.2), r = 0.10 + 0.30 * hash(o.seed, i * 7 + 1003) ** 2;
        lump(x, y, M(r), M(0.05 + r * 0.25), LV.lane.map((v) => v + 10), i * 17 + 1100);
      }
    };
    const walk = (x0, x1, y0, y1, alongX) => {
      const W = alongX ? y1 - y0 : x1 - x0, L = alongX ? x1 - x0 : y1 - y0;
      const cols = Math.max(1, Math.round(W / M(K.PANEL_W))), rows = Math.max(1, Math.round(L / M(K.PANEL_L)));
      const cw = W / cols, rl = L / rows, g = M(K.PANEL_GAP) / 2;
      const spot = (c, r) => (alongX ? [x0 + r * rl, y0 + c * cw] : [x0 + c * cw, y0 + r * rl]);
      let lost = null;   // the panels that have gone with the ground under them, by column and row
      if (ENDS || MUD) for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) if (goneBy(...spot(c + 0.5, r + 0.5))) (lost || (lost = new Set())).add(c * rows + r);
      const isLost = (c, r) => c >= 0 && r >= 0 && c < cols && r < rows && lost.has(c * rows + r);
      if (lost) {
        // The slab under the panels that are left, its broken corners pushed out past them by up to half a metre.
        const zt = near ? KERB_H - M(K.PANEL_H) : KERB_H, top = near ? LV.slab : LV.top, lp = WALK_LP[near ? 2 : surf];
        const node = (c, r) => {
          const p = spot(c, r);
          if (isLost(c - 1, r - 1) || isLost(c, r - 1) || isLost(c - 1, r) || isLost(c, r)) for (const d of ENDS + MUD) {
            const h = M(0.55) * hash(o.seed, 1200 + c * 13 + r * 29 + 'nesw'.indexOf(d) * 7);
            p[0] += SIDE[d][0] * h; p[1] += SIDE[d][1] * h;
          }
          return p;
        };
        for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
          if (isLost(c, r)) continue;
          const N = [node(c, r), node(c + 1, r), node(c + 1, r + 1), node(c, r + 1)];
          face(N.map(([x, y]) => T(x, y, zt)), top, near ? 'paint' : LV.topMat, alpha, muddy(lp, N));
          const by = [[c, r - 1], [c + 1, r], [c, r + 1], [c - 1, r]];
          for (let k = 0; k < 4; k++) {
            const [bc, br] = by[k];
            if (bc >= 0 && br >= 0 && bc < cols && br < rows && !isLost(bc, br)) continue;
            const a = N[k], b = N[(k + 1) % 4];
            face([T(a[0], a[1], 0), T(b[0], b[1], 0), T(b[0], b[1], zt), T(a[0], a[1], zt)], LV.slab, 'paint');
          }
        }
        if (!near && (far || !LV.gone)) return;
      } else if (!near) {
        boxXY(x0, x1, y0, y1, 0, KERB_H, LV.slab, 'paint', LV.top, LV.topMat, false, boxLp(WALK_LP[surf], x0, x1, y0, y1));
        if (far || !LV.gone) return;
      } else boxXY(x0, x1, y0, y1, 0, KERB_H - M(K.PANEL_H), LV.slab, 'paint', LV.slab, 'paint', false, boxLp(WALK_LP[2], x0, x1, y0, y1));
      for (let ci = 0; ci < cols; ci++) for (let ri = 0; ri < rows; ri++) {
        // (a, b) across and along the panel, 0..1, mapped to tile-local x, y.
        const q = (a, b, z) => {
          const w = (ci + a) * cw, l = (ri + b) * rl;
          return alongX ? T(x0 + l, y0 + w, z) : T(x0 + w, y0 + l, z);
        };
        const ga = g / cw, gb = g / rl;
        const k = Math.round((x0 + x1) * 977 + (y0 + y1) * 613) + ci * 31 + ri * 7;
        const roll = hash(o.seed, k + 501);
        if (lost && isLost(ci, ri)) {
          if (!near) continue;
          const [px, py] = spot(ci + 0.5, ri + 0.5), h = (i) => hash(o.seed, k + 1300 + i);
          if (h(0) < 0.42) {
            const own = Math.floor(h(1) * SURF.IDS), part = h(2) < 0.5 ? 1 : 0.55;
            loose(px + M(h(3) - 0.5), py + M(h(4) - 0.5), M(0.6), M(0.9 * part), h(5) * TAU, M(0.07) * (h(6) - 0.5) * 2, M(0.09) * (h(7) - 0.5) * 2, M(0.05), M(0.05),
              LV.panels[Math.floor(h(8) * LV.panels.length)], LV.panelMat, PANEL_LP[surf][own].map((l) => [l[0], l[1], l[2] + SURF.MUD * 0.8]));
          }
          for (let i = 0; i < 3; i++) if (h(10 + i) < 0.6) lump(px + M(1.5 * (h(13 + i) - 0.5)), py + M(1.8 * (h(16 + i) - 0.5)), M(0.10 + 0.22 * h(19 + i)), M(0.08 + 0.08 * h(22 + i)), LV.slab.map((v) => v + 34), k + 1400 + i * 23);
          continue;
        }
        // Never one the strip runs over, which would come up through the belt.
        const [mx, my] = spot(ci + 0.5, ri + 0.5), underBelt = !!P.axis && Math.abs(Math.abs(ns ? mx : my) - STRIP_V) < M(K.STRIP_W / 2) + cw / 2;
        const heaved = !!lost && !underBelt && (isLost(ci - 1, ri) || isLost(ci + 1, ri) || isLost(ci, ri - 1) || isLost(ci, ri + 1));
        if (roll < LV.gone) {
          // From the middle distance a missing panel is a dark hole in the surface. Near to the slab
          // shows through anyway, and half the holes have something growing out of them.
          if (!near) face([q(0, 0, KERB_H + M(0.004)), q(1, 0, KERB_H + M(0.004)), q(1, 1, KERB_H + M(0.004)), q(0, 1, KERB_H + M(0.004))], LV.slab, 'paint', alpha, WALK_LP[2]);
          else if (LV.weeds && roll < LV.gone / 2) {
            const c = q(0.5, 0.5, KERB_H - M(K.PANEL_H));
            // The grid runs under the belt, and nothing grows up through a belt.
            const off = Math.abs(P.axis === 'ew' ? c[1] - dy : c[0] - dx);
            if (P.axis && Math.abs(off - STRIP_V) < M(K.STRIP_W / 2 + 0.3)) continue;
            if (grown) { const x = c[0] - dx, y = c[1] - dy; grown.tuft(x * TILE_M, y * TILE_M, o.seed + Math.round(x * 977 + y * 613), 0.3 + 0.22 * hash(o.seed, x * 41 + y * 59), (KERB_H - M(K.PANEL_H)) * TILE_M); }
            else for (let i = 0; i < 3; i++) weed(c[0] - dx + M(i * 0.3 - 0.3), c[1] - dy + M(i * 0.2 - 0.2), KERB_H - M(K.PANEL_H), M(0.3 + i * 0.15));
          }
          continue;
        }
        if (!near) continue;
        // A lifted panel is a plane through its centre: the two slopes, and how high it sits.
        const lift = heaved ? M(0.10) : LV.tilt ? M(LV.tilt) : 0, sa = lift * (hash(o.seed, k + 503) - 0.5) * 2, sb = lift * (hash(o.seed, k + 504) - 0.5) * 2;
        const zUp = heaved ? (Math.abs(sa) + Math.abs(sb)) / 2 : 0;   // tipped up off the slab, never down into it
        const zOf = (a, b, up = 0) => KERB_H + zUp + up + sa * (a - 0.5) + sb * (b - 0.5);
        const quad = (a0, a1, b0, b1, up, rgb, mat, lp) => face([q(a0, b0, zOf(a0, b0, up)), q(a1, b0, zOf(a1, b0, up)), q(a1, b1, zOf(a1, b1, up)), q(a0, b1, zOf(a0, b1, up))], rgb, mat, alpha, lp);
        if (roll < LV.gone + LV.door) {
          // A door, brown, with its handle still on.
          quad(ga, 1 - ga, gb, 1 - gb, 0, [107, 74, 46], 'paint');
          for (const b of [0.33, 0.66]) quad(0.1, 0.9, b, b + 0.02, M(0.006), [60, 40, 24], 'paint');
          quad(0.78, 0.86, 0.46, 0.54, M(0.012), [150, 140, 110], 'metal');
          continue;
        }
        const isHatch = hash(o.seed, k) < 1 / 16;
        const patched = LV.patch && hash(o.seed, k + 505) < LV.patch;
        const rgb = isHatch ? LV.hatch : patched ? LV.patches[Math.floor(hash(o.seed, k + 506) * LV.patches.length)] : LV.panels[Math.floor(hash(o.seed, k + 507) * LV.panels.length)];
        const own = Math.floor(hash(o.seed, k + 508) * SURF.IDS);
        quad(ga, 1 - ga, gb, 1 - gb, 0, rgb, patched ? 'paint' : LV.panelMat, muddy(PANEL_LP[patched ? 2 : surf][own], [spot(ci, ri), spot(ci + 1, ri), spot(ci + 1, ri + 1), spot(ci, ri + 1)]));
        if (heaved) {
          const E = [[ga, gb], [1 - ga, gb], [1 - ga, 1 - gb], [ga, 1 - gb]], zb0 = KERB_H - M(K.PANEL_H);
          for (let i = 0; i < 4; i++) { const [a, b] = E[i], [c, d] = E[(i + 1) % 4]; face([q(a, b, zb0), q(c, d, zb0), q(c, d, zOf(c, d)), q(a, b, zOf(a, b))], LV.slab, 'paint'); }
        }
        const zb = M(0.008);
        if (isHatch) {
          // Four bolts and a status pip, and no bands: a hatch is a lid, not a mirror.
          for (const [a, b] of [[0.12, 0.1], [0.88, 0.1], [0.88, 0.9], [0.12, 0.9]]) {
            const e = M(0.05) / cw, f = M(0.05) / rl;
            quad(a - e, a + e, b - f, b + f, zb, PAL.band, 'paint');
          }
          const e = M(0.06) / cw, f = M(0.06) / rl;
          quad(0.5 - e, 0.5 + e, 0.5 - f, 0.5 + f, zb, LV.cyan, LV.cyanMat);
          continue;
        }
        if (patched) continue;
        if (LV.marks === 'sheen') {
          // Polished metal, never paint: a wide cool band of the sky in the panel and a thin bright
          // glint, leaning the same way on every panel in the city, so the shader's reflection still
          // runs through both. Black bands here read as a road marking, not a reflection. Every third
          // row has a lit seam across its end.
          const [r, gr, bl] = rgb, cool = [r * 0.74, gr * 0.81, bl * 0.9].map(Math.round), glint = [r, gr, bl].map((c) => Math.min(255, Math.round(c * 1.14)));
          face([q(0.06, 1, KERB_H + zb), q(0.34, 1, KERB_H + zb), q(0.66, 0, KERB_H + zb), q(0.38, 0, KERB_H + zb)], cool, LV.panelMat, alpha, COOL_LP[surf][own]);
          face([q(0.55, 1, KERB_H + zb), q(0.6, 1, KERB_H + zb), q(0.91, 0, KERB_H + zb), q(0.86, 0, KERB_H + zb)], glint, LV.panelMat, alpha, GLINT_LP[surf][own]);
          if (ri % 3 === 0) quad(ga, 1 - ga, gb, gb + M(0.035) / rl, M(0.012), LV.cyan, LV.cyanMat);
        } else {
          // Plate takes no reflection, only what's been done to it: a couple of scratches in ink.
          for (let i = 0; i < 2; i++) {
            const a = 0.15 + hash(o.seed, k + 510 + i) * 0.6, b = 0.1 + hash(o.seed, k + 512 + i) * 0.7, c = a + 0.2 * (hash(o.seed, k + 514 + i) - 0.5), w = 0.02;
            face([q(a, b, zOf(a, b, zb)), q(a + w, b, zOf(a + w, b, zb)), q(c + w, b + 0.2, zOf(c + w, b + 0.2, zb)), q(c, b + 0.2, zOf(c, b + 0.2, zb))], PAL.band, 'paint');
          }
        }
      }
    };
    // The kerb: a steel cap along the lane edge of a walkway, a hair proud of the panels, with a
    // cyan light set into the face the lane sees and a drain slot in the lane at its foot.
    // (x0..x1, y0..y1) is the cap's footprint; `ax` says the face runs along x (an east-west
    // kerb) and `fs` which way it faces, -1 or +1 across.
    const CAP = M(K.CAP_W), DR = M(0.2), DR_IN = M(0.1);
    const kerb = (x0, x1, y0, y1, ax, fs) => {
      // Where the walkway behind it has gone the kerb went too, or is lying in the lane.
      for (const d of ENDS) {
        if ((d === 'e' || d === 'w') !== ax) continue;
        const c = M(1.9 + 2.3 * hash(o.seed, 1500 + 'nesw'.indexOf(d) * 11 + fs)), end = 0.5 - 1e-6;
        const had = d === 'e' ? x1 > end : d === 'w' ? x0 < -end : d === 's' ? y1 > end : y0 < -end;
        if (!had) continue;
        if (d === 'e') x1 = 0.5 - c; else if (d === 'w') x0 = c - 0.5; else if (d === 's') y1 = 0.5 - c; else y0 = c - 0.5;
        const at = 0.5 - c * 0.45, across = ax ? (y0 + y1) / 2 : (x0 + x1) / 2, off = fs * M(0.5 * hash(o.seed, 1520 + fs));
        if (near) loose(SIDE[d][0] * at + (ax ? 0 : across + off), SIDE[d][1] * at + (ax ? across + off : 0), M(K.CAP_W / 2), M(0.55), (ax ? TAU / 4 : 0) + (hash(o.seed, 1530 + fs) - 0.5) * 1.3, 0, M(0.06), M(0.10), M(0.12), LV.cap, LV.capMat, WALK_LP[surf].map((l) => [l[0], l[1], l[2] + SURF.MUD * 0.8]));
      }
      if (x1 - x0 < 1e-6 || y1 - y0 < 1e-6) return;
      // ⚠ A hair proud of the slab across the street and a hair short of the tile's ends along it: flush,
      // the cap's sides shared the walkway slab's planes and z-fought it down every kerb in the city.
      const hx = ax ? -M(0.002) : M(0.002), hy = ax ? M(0.002) : -M(0.002);
      boxXY(x0 - hx, x1 + hx, y0 - hy, y1 + hy, 0, KERB_H + M(0.015), LV.cap, LV.capMat, LV.cap, LV.capMat, false, boxLp(WALK_LP[surf], x0, x1, y0, y1));
      const zl0 = M(0.09), zl1 = M(0.14), zt = KERB_H + M(0.015);
      if (line) {
        // The edge the lane sees, at the top and the foot, and near to the edge the walkway sees.
        const yl = fs < 0 ? y0 : y1, xl = fs < 0 ? x0 : x1, yb = fs < 0 ? y1 : y0, xb = fs < 0 ? x1 : x0;
        if (ax) { line(T(x0, yl, zt), T(x1, yl, zt)); if (!far) line(T(x0, yl, LANE_Z), T(x1, yl, LANE_Z)); if (near) line(T(x0, yb, zt), T(x1, yb, zt)); }
        else { line(T(xl, y0, zt), T(xl, y1, zt)); if (!far) line(T(xl, y0, LANE_Z), T(xl, y1, LANE_Z)); if (near) line(T(xb, y0, zt), T(xb, y1, zt)); }
      }
      if (ax) {
        const fy = (fs < 0 ? y0 : y1) + fs * M(0.004);
        face([T(x0, fy, zl0), T(x1, fy, zl0), T(x1, fy, zl1), T(x0, fy, zl1)], LV.cyan, LV.cyanMat);
        const d0 = fy + fs * DR_IN, d1 = d0 + fs * DR;
        flatXY(x0, x1, Math.min(d0, d1), Math.max(d0, d1), LANE_Z + M(0.004), PAL.drain, 'paint');
        if (near) for (let x = x0 + M(0.15); x < x1; x += M(0.3)) flatXY(x, x + M(0.05), Math.min(d0, d1), Math.max(d0, d1), LANE_Z + M(0.008), PAL.slat, 'metal');
      } else {
        const fx = (fs < 0 ? x0 : x1) + fs * M(0.004);
        face([T(fx, y0, zl0), T(fx, y1, zl0), T(fx, y1, zl1), T(fx, y0, zl1)], LV.cyan, LV.cyanMat);
        const d0 = fx + fs * DR_IN, d1 = d0 + fs * DR;
        flatXY(Math.min(d0, d1), Math.max(d0, d1), y0, y1, LANE_Z + M(0.004), PAL.drain, 'paint');
        if (near) for (let y = y0 + M(0.15); y < y1; y += M(0.3)) flatXY(Math.min(d0, d1), Math.max(d0, d1), y, y + M(0.05), LANE_Z + M(0.008), PAL.slat, 'metal');
      }
    };
    // A low guard rail along a kerb at a corner, which is where people would otherwise step off:
    // posts every 1.5 m, a top rail with a cyan line along it and a mid rail. 1.0 m, under a cab's eye.
    const rail = (ax, a0, a1, c) => {
      const zt = KERB_H + M(1.0), zm = KERB_H + M(0.5), rr = M(0.03);
      const P3 = (a, z) => ax ? T(a, c, z) : T(c, a, z);
      const n = Math.max(1, Math.round(Math.abs(a1 - a0) / M(1.5)));
      for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n; strut(P3(a, KERB_H), P3(a, zt), rr, PAL.steel, 'metal'); }
      strut(P3(a0, zt), P3(a1, zt), rr * 1.2, PAL.steel, 'metal');
      strut(P3(a0, zm), P3(a1, zm), rr * 0.8, PAL.steel, 'metal');
      const h = M(0.012);
      if (ax) face([T(a0, c, zt + rr * 1.3), T(a1, c, zt + rr * 1.3), T(a1, c, zt + rr * 1.3 + h), T(a0, c, zt + rr * 1.3 + h)], LV.cyan, LV.cyanMat);
      else face([T(c, a0, zt + rr * 1.3), T(c, a1, zt + rr * 1.3), T(c, a1, zt + rr * 1.3 + h), T(c, a0, zt + rr * 1.3 + h)], LV.cyan, LV.cyanMat);
    };
    // Cracks in the lane, as a few short dark runs, near to only: nobody has resurfaced it.
    const cracks = (x0, x1, y0, y1) => {
      if (!near) return;
      for (let i = 0; i < LV.cracks; i++) {
        let px = x0 + (x1 - x0) * hash(o.seed, i * 3 + 201), py = y0 + (y1 - y0) * hash(o.seed, i * 3 + 202);
        for (let j = 0; j < 4; j++) {
          const a = hash(o.seed, i * 9 + j + 203) * TAU, L = M(0.5 + hash(o.seed, i * 9 + j + 207) * 0.9);
          const nx = Math.min(x1, Math.max(x0, px + Math.cos(a) * L)), ny = Math.min(y1, Math.max(y0, py + Math.sin(a) * L)), w = M(0.025), z = LANE_Z + M(0.005);
          const l = Math.hypot(nx - px, ny - py) || 1, ox = -(ny - py) / l * w, oy = (nx - px) / l * w;
          face([T(px - ox, py - oy, z), T(px + ox, py + oy, z), T(nx + ox, ny + oy, z), T(nx - ox, ny - oy, z)], PAL.drain, 'paint');
          px = nx; py = ny;
        }
      }
    };

    if (P.axis) {
      // A straight tile: the lane the full length, one walkway each side.
      const ns = P.axis === 'ns';
      if (ns) { if (ENDS) { lane(-LANE_HW, LANE_HW, -0.5, 0, LANE_LP.ns); lane(-LANE_HW, LANE_HW, 0, 0.5, LANE_LP.ns); } else lane(-LANE_HW, LANE_HW, -0.5, 0.5, LANE_LP.ns); cracks(-LANE_HW, LANE_HW, uLo, uHi); }
      else { if (ENDS) { lane(-0.5, 0, -LANE_HW, LANE_HW, LANE_LP.ew); lane(0, 0.5, -LANE_HW, LANE_HW, LANE_LP.ew); } else lane(-0.5, 0.5, -LANE_HW, LANE_HW, LANE_LP.ew); cracks(uLo, uHi, -LANE_HW, LANE_HW); }
      for (const s of [-1, 1]) {
        const a = s * LANE_HW, b = s * (s === P.inner ? 0.5 : OUT), lo = Math.min(a, b), hi = Math.max(a, b);
        const c0 = s > 0 ? LANE_HW : -LANE_HW - CAP;
        if (ns) { walk(lo, hi, -0.5, 0.5, false); kerb(c0, c0 + CAP, -0.5, 0.5, false, -s); }
        else { walk(-0.5, 0.5, lo, hi, true); kerb(-0.5, 0.5, c0, c0 + CAP, true, -s); }
        // The walkway's outer edge, against the frontage.
        if (line && s !== P.inner && !MUD.includes(sideOf(s))) { if (ns) line(T(b, uLo, KERB_H), T(b, uHi, KERB_H)); else line(T(uLo, b, KERB_H), T(uHi, b, KERB_H)); }
      }
    } else {
      // A junction, a corner or an end: the lane down every arm and across the box, a walkway in
      // each quadrant (out to the tile edge along an arm, to the frontage otherwise), a strip of
      // walkway along every side with no arm, and a guard rail at each corner where a kerb turns.
      lane(-LANE_HW, LANE_HW, -LANE_HW, LANE_HW, LANE_LP.box);
      if (has('n')) lane(-LANE_HW, LANE_HW, -0.5, -LANE_HW, LANE_LP.n);
      if (has('s')) lane(-LANE_HW, LANE_HW, LANE_HW, 0.5, LANE_LP.s);
      if (has('w')) lane(-0.5, -LANE_HW, -LANE_HW, LANE_HW, LANE_LP.w);
      if (has('e')) lane(LANE_HW, 0.5, -LANE_HW, LANE_HW, LANE_LP.e);
      cracks(-LANE_HW, LANE_HW, -LANE_HW, LANE_HW);
      const RUN = M(K.RAIL_RUN), RIN = LANE_HW + M(0.3);
      const edge = (d) => ((P.seam || '').includes(d) ? 0.5 : OUT);   // a seam's walkway runs to the tile edge
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const armX = has(sx > 0 ? 'e' : 'w'), armY = has(sy > 0 ? 's' : 'n');
        const ex = armX ? 0.5 : edge(sx > 0 ? 'e' : 'w'), ey = armY ? 0.5 : edge(sy > 0 ? 's' : 'n');
        const x0 = Math.min(sx * LANE_HW, sx * ex), x1 = Math.max(sx * LANE_HW, sx * ex);
        const y0 = Math.min(sy * LANE_HW, sy * ey), y1 = Math.max(sy * LANE_HW, sy * ey);
        walk(x0, x1, y0, y1, ex > ey);
        // A kerb along each edge of the quadrant that faces a lane.
        if (armX) { const c0 = sy > 0 ? LANE_HW : -LANE_HW - CAP; kerb(x0, x1, c0, c0 + CAP, true, -sy); }
        if (armY) { const c0 = sx > 0 ? LANE_HW : -LANE_HW - CAP; kerb(c0, c0 + CAP, y0, y1, false, -sx); }
        // Somebody has had one rail of each pair away for scrap, once nobody was looking after them.
        if (near && !(LV.lean && hash(o.seed, sx * 3 + sy + 90) < 0.5)) {
          const end = (d) => Math.min(ENDS.includes(d) ? 0.5 - FRAY_U : 0.5, LANE_HW + RUN);
          if (armX) rail(true, sx * LANE_HW, sx * end(sx > 0 ? 'e' : 'w'), sy * RIN);
          if (armY) rail(false, sy * LANE_HW, sy * end(sy > 0 ? 's' : 'n'), sx * RIN);
        }
      }
      for (const [d, sx, sy] of [['n', 0, -1], ['s', 0, 1], ['w', -1, 0], ['e', 1, 0]]) {
        if (has(d)) continue;
        const out = edge(d);
        if (sx === 0) {
          const y0 = Math.min(sy * LANE_HW, sy * out), y1 = Math.max(sy * LANE_HW, sy * out);
          walk(-LANE_HW, LANE_HW, y0, y1, true);
          const c0 = sy > 0 ? LANE_HW : -LANE_HW - CAP; kerb(-LANE_HW, LANE_HW, c0, c0 + CAP, true, -sy);
        } else {
          const x0 = Math.min(sx * LANE_HW, sx * out), x1 = Math.max(sx * LANE_HW, sx * out);
          walk(x0, x1, -LANE_HW, LANE_HW, false);
          const c0 = sx > 0 ? LANE_HW : -LANE_HW - CAP; kerb(c0, c0 + CAP, -LANE_HW, LANE_HW, false, -sx);
        }
      }
    }
  }

  // Everything below stands on a straight tile. The block's own parts (gates, crossing, bridge)
  // are placed from `run`.
  if (!P.axis) return;
  // Studded tactile paving where people step off or wait: an amber pad, its studs near to.
  const tactile = (u, v, hu, hv) => {
    const z = KERB_H + M(0.006), fresh = LV.lamp === 'blink';
    flat(u, v, hu, hv, z, fresh ? PAL.tactile : LV.zebra, 'paint');
    if (!near) return;
    const st = M(0.06), pitch = M(0.25);
    for (let a = -hu + pitch / 2; a < hu; a += pitch) for (let b = -hv + pitch / 2; b < hv; b += pitch) flat(u + a, v + b, st, st, z + M(0.006), fresh ? PAL.stud : LV.zebra, 'paint');
  };

  const run = P.run || { i: 0, n: 1 };
  const first = run.i === 0, last = run.i === run.n - 1;
  const crossHere = !!P.cross, bridgeHere = !!P.bridge;
  const tm = TILE_M, s0 = o.s0 || 0;
  // World-spaced positions along the street inside this tile: every `every` metres, from `off`.
  const spaced = (every, off) => {
    const out = [];
    const lo = Math.ceil(((s0 - 0.5) * tm - off) / every), hi = Math.floor(((s0 + 0.5) * tm - off) / every - 1e-9);
    for (let k = lo; k <= hi; k++) { const u = ((k * every + off) / tm) - s0; if (!ENDS || (u > uLo && u < uHi)) out.push(u); }
    return out;
  };
  const nearCross = (u, m) => crossHere && Math.abs(u - CROSS_U) < M(m);
  const nearBridge = (u, m) => bridgeHere && Math.abs(u - BRIDGE_U) < M(m);
  // The chevrons on one belt, `travel` metres along the way it runs. A belt with no speed, or one
  // past arm's length, draws them once with the static parts; near to they run.
  const beltMoves = LV.speed > 0 && !o.still;
  const chevrons = (s, travel) => {
    const v = s * STRIP_V, dir = ns ? -s : s, zc = KERB_H + M(K.STRIP_H) + M(0.006), arm = M(0.55), wd = M(0.11);
    const at = spaced(K.CHEVRON, (s > 0 ? 0 : K.CHEVRON / 2) + dir * (travel % K.CHEVRON));
    for (let i = 0; i < at.length; i++) {
      const u = at[i];
      for (let j = 0; j < 2; j++) {
        // One stroke of the V: from the point (u + dir·0.3 m) back out to the side.
        const e = SIDES[j], tipU = u + dir * M(0.3), endU = u - dir * M(0.3), endV = v + e * arm;
        const nu = -(endV - v), nv = endU - tipU, nl = Math.hypot(nu, nv) || 1;
        const pu = nu / nl * wd / 2, pv = nv / nl * wd / 2;
        face(L4(F(tipU - pu, v - pv, zc), F(tipU + pu, v + pv, zc), F(endU + pu, endV + pv, zc), F(endU - pu, endV - pv, zc)), LV.chevron, LV.chevronMat);
      }
    }
  };
  // The vents down one side, as [u, v]. The paint and the steam both read this.
  const vents = (s) => spaced(K.VENT_EVERY, s > 0 ? 10 : 7).filter((u) => !nearCross(u, 3) && !nearBridge(u, 3)).map((u) => [u, s * (LANE_HW + M(K.PLANT_IN))]);
  // A crossing pole, lamp included: it goes over away from the lane once nobody is looking after it.
  const crossPole = (s, draw) => {
    if (LV.lean) tiltedAt(CROSS_U - M(2), s * (LANE_HW + M(K.POLE_IN)), 0, s, s > 0 ? LV.lean : LV.lean * 0.55, draw);
    else draw();
  };

  if (doStatic) {
    // ── THE LANE'S PAINT ──
    // A dashed cyan guide line down the middle (a 2.9 m dash in a 4.7 m pitch) and an edge line inside
    // each drain near to.
    if (LV.guide) for (const u of spaced(TILE_M / 3.8, 0)) {
      if (nearCross(u, K.ZEBRA_L / 2 + 1.45)) continue;   // no dash through the zebra
      box(u, 0, M(1.45), M(0.08), LANE_Z, LINE_Z, LV.guide, 'lit');
    }
    if (near && LV.edge) for (const s of [-1, 1]) box(uMid, s * (LANE_HW - M(0.5)), uHalf, M(0.025), LANE_Z, LINE_Z, PAL.edge, 'lit');
    // ── THE METERED STRIP ──
    // A belt down the middle of each walkway in a steel housing, chevrons pointing the way it runs,
    // amber lights along the top of the housing. The belt on your right carries you forward: facing
    // -u on a north-south street your right is +v, facing +u on an east-west one it's +v too. Near to
    // on a running belt the chevrons move, so they're drawn with what moves below.
    for (const s of [-1, 1]) {
      const v = s * STRIP_V, zt = KERB_H + M(K.STRIP_H);
      box(uMid, v, uHalf, M(K.STRIP_W / 2), KERB_H, zt, LV.strip, 'paint', LV.strip, LV.stripMat);
      for (const e of [-1, 1]) {
        const ve = v + e * (M(K.STRIP_W / 2) + M(0.04));
        if (far) { box(uMid, ve, uHalf, M(0.012), KERB_H, KERB_H + M(0.06), LV.amber, LV.amberMat); continue; }
        box(uMid, ve, uHalf, M(0.04), KERB_H, KERB_H + M(0.08), PAL.skirt, 'metal');
        box(uMid, ve, uHalf, M(0.012), KERB_H + M(0.08), KERB_H + M(0.092), LV.amber, LV.amberMat);
        if (line) { const vo = ve + e * M(0.04); line(F(uLo, vo, KERB_H + M(0.08)), F(uHi, vo, KERB_H + M(0.08))); }
      }
      if (far || (near && beltMoves)) continue;
      chevrons(s, 0);
    }

    // ── TOLL GATES ──
    // Two short posts either side of each strip at each end of the block, an amber cap on each, and
    // a comb plate across the belt in hazard stripes. No sign: David took the ride price off.
    const gate = (u) => {
      for (const s of [-1, 1]) {
        const v = s * STRIP_V;
        for (const e of [-1, 1]) {
          const r = hash(o.seed, Math.round(u * 97) + s * 5 + e);
          if (r < LV.gateGone) continue;
          const post = () => {
            box(u, v + e * M(1.0), M(0.07), M(0.07), KERB_H, KERB_H + M(1.1), PAL.post, 'metal');
            box(u, v + e * M(1.0), M(0.09), M(0.09), KERB_H + M(1.1), KERB_H + M(1.16), LV.amber, LV.amberMat);
          };
          if (LV.lean) tiltedAt(u, v + e * M(1.0), 0, 1, (r < 0.66 ? -1 : 1) * LV.lean * 1.6, post);
          else post();
        }
        if (near) {
          const zc = KERB_H + M(K.STRIP_H) + M(0.012), n = 6, w = M(K.STRIP_W) / n;
          for (let i = 0; i < n; i++) flat(u, v - M(K.STRIP_W / 2) + w * (i + 0.5), M(0.18), w / 2, zc, i % 2 ? PAL.band : LV.zebra, 'paint');
        }
      }
    };
    if (STREET_GATES && first) gate(-0.5 + M(K.GATE_IN));
    if (STREET_GATES && last) gate(0.5 - M(K.GATE_IN));

    // ── BOLLARDS ──
    // An octagonal post on a base plate every 10 m (2.5 m until 2026-11-22) inside each kerb cap, a lit ring near the top
    // and a red sensor eye on the lane side, with a 5 m gap at the crossing.
    if (!far) for (const u of spaced(K.BOLLARD_EVERY, 1.5)) {
      if (nearCross(u, K.CROSS_GAP)) continue;
      for (const s of [-1, 1]) {
        const v = s * (LANE_HW + M(K.BOLLARD_IN)), n = near ? 8 : 4, H = M(K.BOLLARD_H);
        // Which bollard this is, from where it stands in the world, so the same one stays down.
        const r = hash(s, Math.round((s0 + u) * tm * 4));
        if (r < LV.bollardGone) { if (near) box(u, v, M(0.2), M(0.2), KERB_H, KERB_H + M(0.03), PAL.post, 'metal'); continue; }
        const post = () => {
          if (near) box(u, v, M(0.2), M(0.2), KERB_H, KERB_H + M(0.03), PAL.post, 'metal');
          drumAt(u, v, M(0.14), M(0.1), KERB_H, KERB_H + H * 0.8, n, PAL.post, 'metal', null);
          drumAt(u, v, M(0.112), M(0.112), KERB_H + H * 0.8, KERB_H + H * 0.86, n, LV.cyan, LV.cyanMat, null);
          drumAt(u, v, M(0.1), M(0.07), KERB_H + H * 0.86, KERB_H + H, n, PAL.post, 'metal');
          if (near && LV.lamp !== 'dead') { const ve = v - s * M(0.106); box(u, ve, M(0.025), M(0.004), KERB_H + M(0.55), KERB_H + M(0.6), PAL.red, 'lit'); }
        };
        // Knocked flat along the walkway or just shoved over; never out into the lane.
        if (r < LV.bollardGone + LV.bollardFlat) tiltedAt(u, v, r < 0.42 ? 1 : -1, 0, 1.48, post, M(0.2));
        else if (LV.lean) tiltedAt(u, v, 0, s, (r - 0.5) * LV.lean * 2, post);
        else post();
      }
    }

    // ── PLANTERS, BENCHES AND VENTS ──
    // Between the kerb and the strip. A planter is a steel box on a dark plinth with a lit rim, a
    // trunk and a low-poly crown, and a bench along its strip side; a vent is a grate in the walkway.
    // Down the middle of a two-wide street's mall there's one more row, on the seam, with no bench,
    // and the west or north half draws it. `bench` is which way a tree's bench lies, 0 for none.
    const tree = (u, v, bench) => {
        const dead = LV.tree === 'stump', rim = LV.tree === 'lit';
        box(u, v, M(1.15), M(0.55), KERB_H, KERB_H + M(0.08), PAL.plinth, 'paint');
        box(u, v, M(1.1), M(0.5), KERB_H + M(0.08), KERB_H + M(0.55), PAL.planter, LV.capMat, rim ? LV.cyan : dead ? [34, 36, 40] : PAL.plinth, rim ? 'lit' : 'paint');
        if (!far) { rimAt(u, v, M(1.1), M(0.5), KERB_H + M(0.55)); rimAt(u, v, M(1.15), M(0.55), KERB_H + M(0.08)); }
        drumAt(u, v, M(0.12), M(0.08), KERB_H + M(0.55), KERB_H + M(dead ? 0.95 : 2.3), 6, PAL.trunk, 'paint');
        if (LV.crown) {
          // The crown: an octahedron turned by the tile's seed, so a row of them isn't one tree.
          const [cx, cy] = loc(u, v), r = M(0.95) * LV.crownK, zc = KERB_H + M(2.6);
          const a0 = hash(o.seed, Math.round(u * 1000)) * TAU;
          const eq = [0, 1, 2, 3].map((i) => T(cx + Math.cos(a0 + i * TAU / 4) * r, cy + Math.sin(a0 + i * TAU / 4) * r, zc));
          const top = T(cx, cy, zc + r * 0.9), bot = T(cx, cy, zc - r * 0.8);
          for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; face([eq[i], eq[j], top], LV.crown, 'paint'); face([eq[j], eq[i], bot], LV.crown, 'paint'); }
        }
        if (bench && near && !(dead && hash(o.seed, Math.round(u * 1000) + 3) < 0.5)) {
          const bv = v + bench * M(0.5 + 0.25);
          box(u, bv, M(0.9), M(0.2), KERB_H + M(0.42), KERB_H + M(0.47), LV.capMat === 'metal' ? PAL.bench : [92, 84, 72], LV.capMat);
          for (const e of [-1, 1]) box(u + e * M(0.75), bv, M(0.04), M(0.16), KERB_H, KERB_H + M(0.42), PAL.post, 'metal');
          rimAt(u, bv, M(0.9), M(0.2), KERB_H + M(0.47));
        }
    };
    // ⚠ THE PLANTER TREES ARE OFF (2026-11-16, David): the octahedron crown on a post read as a cyan diamond
    // on a stick, not a tree. `tree` is kept for when the street gets a proper one; STREET_TREES turns them back on.
    if (STREET_TREES && P.inner > 0) for (const u of spaced(K.PLANT_EVERY, 3)) if (!nearCross(u, 3) && !nearBridge(u, 3)) tree(u, 0.5, 0);
    for (const s of [-1, 1]) {
      const v = s * (LANE_HW + M(K.PLANT_IN + 0.15));
      if (STREET_TREES) for (const u of spaced(K.PLANT_EVERY, s > 0 ? 6 : 0)) {
        if (nearCross(u, 3) || nearBridge(u, 3) || (first && u < -0.5 + M(K.GATE_IN + 1.5)) || (last && u > 0.5 - M(K.GATE_IN + 1.5))) continue;
        tree(u, v, s);
      }
      if (!far) for (const [u, vv] of vents(s)) {
        box(u, vv, M(0.4), M(0.4), KERB_H, KERB_H + M(0.013), PAL.grate, 'paint');
        rimAt(u, vv, M(0.4), M(0.4), KERB_H + M(0.013));
        if (near) for (let k = -2; k <= 2; k++) box(u + M(k * 0.14), vv, M(0.025), M(0.34), KERB_H + M(0.012), KERB_H + M(0.018), PAL.slat, 'metal');
      }
    }

    // ── JUNK ──
    // Lying about on a street nobody clears, out of the strip and off the lane.
    if (STREET_JUNK && !far) for (let i = 0; i < LV.junk; i++) {
      const s = P.inner ? -P.inner : hash(o.seed, i * 4 + 120) < 0.5 ? -1 : 1, u = (hash(o.seed, i * 4 + 121) - 0.5) * 0.9;
      const [x, y] = loc(u, s * (OUT - M(0.8 + hash(o.seed, i * 4 + 122) * 0.5)));
      junkAt(x, y, KERB_H, hash(o.seed, i * 4 + 123));
    }

    // ── THE SERVICE CHANNEL ──
    // A run of dark steel lids along the frontage edge of each walkway, the ducts under the street,
    // with a cyan status pip every 5 m near to.
    // A two-wide street's mall has no frontage, so only its outer side has a channel.
    if (!far) for (const s of (P.inner ? [-P.inner] : [-1, 1])) {
      if (MUD.includes(sideOf(s))) continue;   // the lids went with the edge
      const v = s * (OUT - M(K.LID_W / 2));
      box(uMid, v, uHalf, M(K.LID_W / 2), KERB_H - M(0.004), KERB_H + M(0.01), PAL.lid, LV.capMat);
      if (line) { const vi = v - s * M(K.LID_W / 2); line(F(uLo, vi, KERB_H + M(0.01)), F(uHi, vi, KERB_H + M(0.01))); }
      if (near) for (const u of spaced(5, s > 0 ? 2.5 : 0)) box(u, v, M(0.05), M(0.05), KERB_H + M(0.01), KERB_H + M(0.016), LV.cyan, LV.cyanMat);
    }

    // ── THE CROSSING ──
    // An amber zebra across the lane in the middle of the block, studded pads where it meets each
    // kerb, a pole on each kerb with an arm over the lane and a lamp head on the end.
    if (crossHere) {
      const zz = LANE_Z + M(0.02);
      for (let i = 0; i < 5; i++) box(CROSS_U, M(-1.6 + i * K.ZEBRA_PITCH), M(K.ZEBRA_L / 2), M(K.ZEBRA_BAR / 2), LANE_Z, zz, LV.zebra, LV.zebraMat);
      for (const s of [-1, 1]) {
        tactile(CROSS_U, s * (LANE_HW + M(0.6)), M(K.ZEBRA_L / 2), M(0.4));
      }
      // The crossing poles (a post, an arm over the lane, a lamp head) are off, 2026-11-22 (David): leaning, they
      // read as broken street furniture. crossPole and the blink below are kept for putting them back.
      if (CROSS_POLES) for (const s of [-1, 1]) crossPole(s, () => {
        const u = CROSS_U - M(2), v = s * (LANE_HW + M(K.POLE_IN)), zt = KERB_H + M(K.POLE_H);
        box(u, v, M(0.08), M(0.08), KERB_H, zt, PAL.post, 'metal');
        box(u, v - s * M(0.6), M(0.07), M(0.7), zt - M(0.14), zt, PAL.post, 'metal', PAL.post, 'metal', true);
        box(u, v - s * M(1.2), M(0.2), M(0.25), zt - M(0.9), zt - M(0.14), PAL.head, 'metal', PAL.head, 'metal', true);
      });
    }

    // ── THE FOOTBRIDGE ──
    // The free way over, at the end of the block: a glass lift tower out at the frontage edge of
    // each walkway, a deck 7.0 m clear of the lane between them, glass rails, an arched truss over
    // each edge of the deck and a cyan line under it.
    if (bridgeHere) {
      const ub = BRIDGE_U, hu = M(K.DECK_W / 2), zr = DECK_Z1 + M(K.RAIL_H);
      const tw = M(K.TOWER_W / 2), tl = M(K.TOWER_L / 2), ztop = DECK_Z1 + M(K.TOWER_UP);
      for (const s of [-1, 1]) {
        // The tower on a two-wide street's seam is shared, and the west or north half draws it.
        if (s === P.inner && s < 0) continue;
        const v = kitTowerV(P, s), onSeam = s === P.inner;
        tactile(ub, v - s * (tw + M(0.45)), tl, M(0.35));
        if (onSeam) tactile(ub, v + s * (tw + M(0.45)), tl, M(0.35));
        box(ub, v, tl + M(0.06), tw + M(0.06), KERB_H, KERB_H + M(0.12), PAL.plinth, 'paint');
        // ⚠ AN OPEN FRAME, GLAZED ONLY AT THE BACK. The faces here are opaque, so a tower glazed
        // all round drew as a grey box that hid its own car and whoever was riding it. Four corner
        // posts with a cyan line down the two on the lane side, a ring beam every 2.5 m, glass on
        // the frontage side only, and a roof with a lit band under its edge.
        for (const a of [-1, 1]) for (const b of [-1, 1]) box(ub + a * tl, v + b * tw, M(0.07), M(0.07), KERB_H, ztop + M(0.1), PAL.steel, 'metal');   // into the roof: topped at the band, they z-fought it
        for (const a of [-1, 1]) box(ub + a * tl, v - s * (tw + M(0.075)), M(0.02), M(0.008), KERB_H + M(0.3), ztop - M(0.1), PAL.cyan, 'lit');
        // ⚠ NO BEAM ACROSS A DOOR. The ring beams on the door side (both sides of a seam tower) skip the two
        // doorways, at the foot and at the deck, so nobody steps under a bar at shin height on the way in.
        const doorFace = (b) => b === -s || onSeam;
        const inDoor = (z) => (z > KERB_H && z < KERB_H + M(2.45)) || (z > DECK_Z1 - M(0.3) && z < DECK_Z1 + M(2.45));
        for (let z = KERB_H + M(2.5); z < ztop - M(0.5); z += M(2.5)) {
          for (const b of [-1, 1]) if (!(doorFace(b) && inDoor(z))) box(ub, v + b * tw, tl, M(0.05), z, z + M(0.1), PAL.steel, 'metal');
          box(ub - tl, v, M(0.05), tw, z, z + M(0.1), PAL.steel, 'metal');
          box(ub + tl, v, M(0.05), tw, z, z + M(0.1), PAL.steel, 'metal');
        }
        // Each door: a lintel with a lit strip, an amber threshold and a canopy over the foot's. The side walls
        // are steel to rail height and open above, so the car and its riders still show.
        for (const b of [-1, 1]) {
          if (!doorFace(b)) continue;
          const vd = v + b * tw;
          for (const zf of [KERB_H + M(0.12), DECK_Z1]) {
            box(ub, vd, tl - M(0.004), M(0.06), zf + M(2.3), zf + M(2.45), PAL.steelDk, 'metal');   // short of tl: its ends shared the ring beam's
            box(ub, vd + b * M(0.065), tl - M(0.12), M(0.005), zf + M(2.33), zf + M(2.37), PAL.cyan, 'lit');
            box(ub, vd, tl - M(0.08), M(0.07), zf, zf + M(0.015), PAL.amber, 'lit');
            for (const a of [-1, 1]) box(ub + a * (tl - M(0.04)), vd, M(0.025), M(0.08), zf, zf + M(2.3), PAL.steelDk, 'metal');   // 0.025, not 0.03: at 0.03 a face lay in the corner post's
          }
          // the canopy at the foot, out over the walkway
          box(ub, vd + b * M(0.5), tl + M(0.15), M(0.5), KERB_H + M(2.62), KERB_H + M(2.7), PAL.steelDk, 'metal', PAL.steel, 'metal', true);
          if (near) box(ub, vd + b * M(0.98), tl + M(0.1), M(0.01), KERB_H + M(2.6), KERB_H + M(2.63), PAL.cyan, 'lit');
        }
        for (const a of [-1, 1]) {
          box(ub + a * tl, v, M(0.03), tw - M(0.07), KERB_H + M(0.12), KERB_H + M(1.1), PAL.steelDk, 'metal');
          box(ub + a * tl, v, M(0.04), tw - M(0.07), KERB_H + M(1.1), KERB_H + M(1.16), PAL.steel, 'metal');
        }
        // The call buttons: a post by the door at the foot and another on the deck (kitLiftButtons). The faces
        // light in the dynamic pass, by what the cars are doing.
        for (const B of kitLiftButtons(P)) {
          if (B.s !== s) continue;
          box(B.u, B.v, M(0.07), M(0.07), B.z, B.z + M(1.05), PAL.post, 'metal');
          box(B.u, B.v, M(0.1), M(0.1), B.z + M(1.05), B.z + M(1.3), PAL.head, 'metal');
        }
        const g0 = KERB_H + M(0.12), vb = v + s * (tw + M(0.003));   // a hair outside the ring beams' ends, which ended in its plane
        if (!onSeam) face([F(ub - tl, vb, g0), F(ub + tl, vb, g0), F(ub + tl, vb, ztop), F(ub - tl, vb, ztop)], PAL.glass, 'glass');
        box(ub, v, tl + M(0.12), tw + M(0.12), ztop, ztop + M(0.3), PAL.steelDk, 'metal', PAL.steelDk, 'metal', true);
        // ⚠ The band is a hair inside the roof's sides and stops short of its underside: flush, its
        // top and sides z-fought the roof and a dark patch flashed on it as the camera moved.
        box(ub, v, tl + M(0.11), tw + M(0.11), ztop - M(0.06), ztop - M(0.01), PAL.cyan, 'lit');
      }
      // The deck from tower to tower. `vc` is its middle, off the tile's centre on a two-wide street,
      // where this half's deck ends at the tower on the seam.
      const vL = kitTowerV(P, -1) + tw, vR = kitTowerV(P, 1) - tw, vc = (vL + vR) / 2, dv = (vR - vL) / 2;
      box(ub, vc, hu, dv, DECK_Z0, DECK_Z1, PAL.steelDk, 'metal', LV.deck, 'metal', true);
      // ⚠ The strip's top stops short of the deck's underside: coplanar, the two z-fought and flashed.
      box(ub, vc, M(0.1), dv, DECK_Z0 - M(0.04), DECK_Z0 - M(0.01), PAL.cyan, 'lit', PAL.cyan, 'lit', true);
      for (const e of [-1, 1]) {
        const ue = ub + e * hu;
        // A glass rail along each edge with a steel top.
        face([F(ue, vL, DECK_Z1), F(ue, vR, DECK_Z1), F(ue, vR, zr), F(ue, vL, zr)], PAL.glass, 'glass');
        box(ue, vc, M(0.04), dv, zr, zr + M(0.06), PAL.steel, 'metal');
        // The arch over this edge, in straight pieces, with a hanger down to the deck at each joint.
        const N = near ? 10 : 6, base = zr + M(0.1);
        let prev = null;
        for (let i = 0; i <= N; i++) {
          const v = vL + 2 * dv * i / N, k = (v - vc) / dv, z = base + M(K.ARCH) * (1 - k * k);
          const p = F(ue, v, z);
          if (prev) strut(prev, p, M(0.09), PAL.steel, 'metal');
          if (i > 0 && i < N) strut(F(ue, v, zr + M(0.06)), p, M(0.035), PAL.steel, 'metal');
          prev = p;
        }
      }
      // ⚠ COVERED, AND GLASS ALL ROUND, so it's dry in the rain and still a view over the street. Film walls
      // from the rail to head height on each edge, a pitched film roof to a steel ridge, rafters at every
      // other hanger. Film is tested against depth but not written to it, so the arches, the people on the
      // deck and the street beyond still show through.
      const zw = DECK_Z1 + M(2.5), zp = DECK_Z1 + M(2.85), NR = near ? 10 : 5;
      for (const e of [-1, 1]) {
        const ue = ub + e * hu;
        pane([F(ue, vL, zr + M(0.06)), F(ue, vR, zr + M(0.06)), F(ue, vR, zw), F(ue, vL, zw)], PAL.glass, 0.22);
        pane([F(ue, vL, zw), F(ue, vR, zw), F(ub, vR, zp), F(ub, vL, zp)], PAL.glass, 0.3);
        box(ue, vc, M(0.035), dv, zw - M(0.04), zw + M(0.02), PAL.steel, 'metal');
        if (!far) for (let i = 0; i <= NR; i += near ? 2 : 1) {
          const v = vL + 2 * dv * i / NR;
          strut(F(ue, v, zr + M(0.06)), F(ue, v, zw), M(0.03), PAL.steel, 'metal');
          strut(F(ue, v, zw), F(ub, v, zp), M(0.035), PAL.steel, 'metal');
        }
      }
      box(ub, vc, M(0.05), dv, zp - M(0.02), zp + M(0.05), PAL.steelDk, 'metal');
      if (near) box(ub, vc, M(0.012), dv, zp - M(0.09), zp - M(0.04), PAL.cyan, 'lit');
    }

  }

  // ── WHAT MOVES: THE BELTS, THE VENTS, THE CROSSING LAMPS, THE LIFT CARS AND THE LIGHTS ──
  // Every one is a pure function of the clock, and all of it sits on the walkway or under the cab's
  // eye: a plume is gone by the height of a rig, and the belts are in the floor.
  if (doBelts && near && beltMoves) for (let j = 0; j < 2; j++) chevrons(SIDES[j], (o.now || 0) / 1000 * LV.speed);
  if (doBelts && near && o.steam) for (const s of [-1, 1]) for (const [u, vv] of vents(s)) {
    // One vent in two is venting at any time, the same ones until somebody fixes them.
    const r = hash(s, Math.round((s0 + u) * tm));
    if (r > 0.5) continue;
    const [x, y] = loc(u, vv);
    o.steam(dx + x, dy + y, Math.round(r * 1e4), LV.steam);
  }
  // `o.sig`: an array the 'parts' pass fills with everything its faces and lights read off the clock and the hour,
  // and draws nothing. Two frames with the same entries draw the same parts.
  if (o.sig && doParts) {
    if (crossHere && CROSS_POLES) o.sig.push(LV.lamp === 'blink' ? Math.sin((o.now || 0) / 1000 * 3 + hash(o.seed, 7) * 6.2832) > 0 : LV.lamp === 'steady');
    if (bridgeHere) { const key = kitLiftKey(P, o.seed); o.sig.push(kitLiftShow(key, o.now || 0)); if (!o.carsApart) o.sig.push(liftState(key, o.now || 0).k); }
    if ((crossHere && CROSS_POLES) || bridgeHere) o.sig.push(night);
    return;
  }
  if (doParts && o.dyn !== 'cars' && crossHere && CROSS_POLES) {
    // Each crossing blinks on its own phase off its seed: off the bare clock every crossing in the
    // city went amber and dark together.
    const on = LV.lamp === 'blink' ? Math.sin((o.now || 0) / 1000 * 3 + hash(o.seed, 7) * 6.2832) > 0 : LV.lamp === 'steady';
    for (const s of [-1, 1]) {
      const u = CROSS_U - M(2), v = s * (LANE_HW + M(K.POLE_IN)) - s * M(1.2), zl = KERB_H + M(K.POLE_H) - M(0.5);
      crossPole(s, () => box(u + M(0.21), v, M(0.02), M(0.14), zl - M(0.14), zl + M(0.14), on ? (LV.lamp === 'blink' ? PAL.amber : [150, 104, 20]) : DEAD_AMBER, on ? 'lit' : 'paint'));
      if (on && LV.lamp === 'blink' && night > 0.2 && o.light) { const [x, y] = loc(u + M(0.24), v); o.light(dx + x, dy + y, zl, '255,178,29', 6, 0.5 * night); }
    }
  }
  if (doParts && bridgeHere) {
    // The cars rest at the bottom and go up together when somebody steps in (THE FOOTBRIDGE LIFTS). A car is
    // open on its door side: a floor, a roof, a waist-high back and sides with a handrail, and glass above.
    const tw = M(K.TOWER_W / 2), tl = M(K.TOWER_L / 2), key = kitLiftKey(P, o.seed), show = kitLiftShow(key, o.now || 0);
    const lamp = show === 'idle' ? PAL.cyan : PAL.amber, lampMat = 'lit';
    for (const s of [-1, 1]) {
      if (s === P.inner && s < 0) continue;   // the shared tower's car is the other half's
      const z0 = onlyCars ? CAR_REST : kitCarZ(P, s, o.now, key), v = kitTowerV(P, s), cu = tl - M(0.15), cv = tw - M(0.15), seam = s === P.inner;
      if (withCars) {
      // ⚠ The floor stands a hair proud of z0: at rest z0 is the plinth's top, and the two z-fought (the flashing lift).
      box(BRIDGE_U, v, cu, cv, z0 - M(0.08), z0 + M(0.006), PAL.steelDk, 'metal', PAL.cab, 'metal', true);
      box(BRIDGE_U, v, cu, cv, z0 + M(2.15), z0 + M(2.25), PAL.cab, 'metal', PAL.cab, 'metal', true);
      box(BRIDGE_U, v, cu - M(0.02), cv - M(0.02), z0 + M(2.12), z0 + M(2.15), PAL.cyan, 'lit');
      for (const a of [-1, 1]) {
        box(BRIDGE_U + a * cu, v, M(0.03), cv, z0 + M(0.006), z0 + M(1.0), PAL.cab, 'metal');
        box(BRIDGE_U + a * (cu - M(0.06)), v, M(0.02), cv - M(0.05), z0 + M(0.9), z0 + M(0.94), PAL.steel, 'metal');
        for (const b of [-1, 1]) box(BRIDGE_U + a * cu, v + b * cv, M(0.035), M(0.035), z0, z0 + M(2.2), PAL.steel, 'metal');   // into the roof, past the lit band's top
      }
      if (!seam) box(BRIDGE_U, v + s * cv, cu, M(0.03), z0 + M(0.006), z0 + M(1.0), PAL.cab, 'metal');
      // the door edge's lit sill, and the car's lamp over the door, the colour of the buttons
      for (const b of seam ? [-1, 1] : [-s]) box(BRIDGE_U, v + b * cv, cu - M(0.05), M(0.02), z0, z0 + M(0.02), lamp, lampMat);
      }
      if (onlyCars) continue;
      // over each door of the tower, an arrow lamp at both floors
      for (const b of seam ? [-1, 1] : [-s]) for (const zf of [KERB_H + M(0.12), DECK_Z1]) {
        box(BRIDGE_U, v + b * (tw + M(0.075)), M(0.12), M(0.01), zf + M(2.12), zf + M(2.26), lamp, lampMat);
      }
    }
    // the button faces
    if (!onlyCars) for (const B of kitLiftButtons(P)) {
      const lit = (B.at === 'call-top') === (show === 'up') || show === 'idle';
      const [bu, bv] = [B.u, B.v - B.s * M(0.101)];
      box(bu, bv, M(0.05), M(0.004), B.z + M(1.12), B.z + M(1.22), lit ? lamp : PAL.screen, lit ? lampMat : 'paint');
    }
    if (!onlyCars && night > 0.2 && o.light) { const [x, y] = loc(BRIDGE_U, (kitTowerV(P, -1) + kitTowerV(P, 1)) / 2); o.light(dx + x, dy + y, DECK_Z0, '111,227,255', 8, 0.35 * night); }
  }
  if (o.dyn === 'parts' || o.dyn === 'cars') return;
  if (bridgeHere) for (const e of [-1, 1]) kitCamera(tools(), BRIDGE_U - e * M(0.9), e * M(2.4), DECK_Z0, 1.3 + e);
  if (P.span) spanOver();
}
