// THE ECHELON, AS NUMBERS: the one table GLASS draws her from (panels/glass/echelon.js), the helicopter lands on
// (cockpit.js), she's sailed by (ship-motion.js) and her rooms are fitted to (scripts/content/echelon-fit.mjs).
// Her lines and her deck plan are both here, so a wall, a window and the room behind it can't part.
// Pure: no DOM, no imports but the ruler, so the server, the client and the gates all load it.
//
// TWO FRAMES. The plan and the lines are in METRES: `fz` forward of her origin (the stem is +33, the transom -22.5),
// `sx` to starboard of her centreline, `z` up from still water. The older callers work in her LOCAL units: `ox`
// across the beam, `oy` fore and aft (bow -), `z` up, stretched three ways on the way to world tiles. `metres()`
// and `local()` go between them; the stretches are chosen so a metre is a metre.
import { TILE_M } from './world-scale.js';

// The whole frame's size. 0.4 made her 15 m long, too small for a helicopter on her pad (2026-11-22).
export const YACHT_SCALE = 1.5;
// Her height against her length. At SCALE 1.5 a tier of 0.046 local is 3.0 m with H 2.43.
export const YACHT_H = 2.43;
// Her beam against her length.
export const YACHT_SB = 1.72;

// Metres per local unit, each axis.
export const M_OY = YACHT_SCALE * TILE_M;
export const M_OX = YACHT_SCALE * YACHT_SB * TILE_M;
export const M_Z = YACHT_SCALE * YACHT_H * TILE_M;
export const metres = (ox, oy, z = 0) => [ox * M_OX, oy * M_OY, z * M_Z];
export const local = (mx, my, mz = 0) => [mx / M_OX, my / M_OY, mz / M_Z];

// The main deck and the helipad floor. Frozen: the pad, the deck-landing capture and every heli that
// ever landed on her key off it, so the ship grows upward from here.
export const YACHT_DECKZ = 0.085;
// The windscreen rake: the top of a raked front sits this far aft of its foot.
const YACHT_RAKE_LOCAL = 0.05;
export const YACHT_BOW = -1.24, YACHT_LEN = 2.08;

// ── HER DECKS ────────────────────────────────────────────────────────────────────────────────────
// Deck to deck is DECK_H, and deck 0 is the main deck. deckM(-1) is the lower deck, 2.5 m over the water; deckM(-2)
// the engine room's plates, half a metre under it; deckM(3) the sun deck.
export const DECK_H = 3;
export const deckM = (k) => YACHT_DECKZ * M_Z + DECK_H * k;
export const YACHT_SUNZ = deckM(3) / M_Z;

// ── HER LINES ────────────────────────────────────────────────────────────────────────────────────
// Half-breadths at five heights, each a curve from the stem to where she's full-bodied, then drawn in a little to the
// transom: [z, stem fz, how far aft of it she's full, how full the bow is, half-breadth, how much the stern draws in].
// Between heights it's linear, so she flares from the waterline to the deck.
export const TRANSOM_FZ = -(YACHT_BOW + YACHT_LEN) * M_OY;
const LINES = [
  [-1.4, 27.6, 30, 1.25, 3.3, 0.24],
  [0, 29.6, 30, 1.4, 5.0, 0.2],
  [2.53, 31.2, 30.5, 1.55, 5.42, 0.19],
  [5.53, 32.8, 30, 1.6, 5.53, 0.18],
  [8.75, 33.2, 30, 1.66, 5.42, 0.18],
];
export const STEM_FZ = LINES[3][1], KEEL_M = LINES[0][0];
// All of her, swim platform to mast head, in metres off her middle: what glass/ship-poses.js says moves with her
export const HULL_BOX = Object.freeze({ sx: Object.freeze([-7, 7]), fz: Object.freeze([TRANSOM_FZ - 3, STEM_FZ + 0.8]), z: Object.freeze([KEEL_M - 0.3, 26]) });
const TAPER_FZ = -6;
/** Where the stem is at height `z`, metres forward. */
export const stemAt = (z) => mixRow(z, (r) => r[1]);
function mixRow(z, of) {
  const L = LINES;
  let i = 0; while (i < L.length - 2 && L[i + 1][0] < z) i++;
  const a = L[i], b = L[i + 1], k = Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0])));
  return of(a) + (of(b) - of(a)) * k;
}
/** Her half-breadth in metres at `fz` and height `z`; 0 past the stem. */
export function hullHalfM(fz, z) {
  return mixRow(z, ([, stem, full, p, half, draw]) => {
    const x = (stem - fz) / full, aft = Math.max(0, (TAPER_FZ - fz) / (TAPER_FZ - TRANSOM_FZ));
    if (x <= 0) return 0;
    return half * (x >= 1 ? 1 : 1 - Math.pow(1 - x, p)) * (1 - draw * aft * aft);
  });
}
const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The top of her side at `fz`, metres over the water: a low coaming round the aft deck, a bulwark along the side
 *  decks, up over the owner's suite to the deck above, and down in one sweep to the bulwark round the foredeck. */
export function sheerM(fz) {
  const main = deckM(0), up = deckM(1) + 0.24;
  if (fz <= 3.6) return main + 0.3 + 0.75 * ease(-5.2, -4.3, fz);
  if (fz <= 12) return main + 1.05 + (up - main - 1.05) * ease(3.6, 5.6, fz);
  return up + (main + 1.1 + 0.3 * ease(24, STEM_FZ, fz) - up) * ease(20.4, 24.6, fz);
}

// ── THE DECKHOUSE ────────────────────────────────────────────────────────────────────────────────
// Each tier over its deck: its ends, its half-breadth at the foot and at the head (the glass leans in), how far the
// raked front leans back, and the plate that is its roof: [fore, aft, half].
export const RAKE_M = YACHT_RAKE_LOCAL * M_OY;
export const HOUSE = Object.freeze([
  // the main deck's: the side decks run outside it. Forward of 4.64 the hull itself is the house
  { deck: 0, fore: 4.64, aft: -4.43, half: 4.35, head: 4.2, rake: 0 },
  { deck: 1, fore: 15.14, aft: -3.62, half: 4.05, head: 3.82, rake: 0 },
  { deck: 2, fore: 10.0, aft: -2.14, half: 3.22, head: 3.22, rake: RAKE_M },
]);
// THE ENGINE ROOM IS TWO DECKS HIGH: a gallery round an open well over the plates, with her core up the middle of both.
// The well is one rectangle on the ship, [fore, aft] and [port, starboard] metres, cut in the gallery's floor and the plates'
// ceiling (room-layout.js `well`); what stands under it is placed by scripts/content/echelon-dress.mjs.
export const YACHT_WELL = Object.freeze({ upper: 'engine', lower: 'plates', fz: Object.freeze([-4.45, -10.6]), sx: Object.freeze([-2.75, 2.75]) });
export const YACHT_CORE = Object.freeze({ fz: -6.42, sx: 0, r: 0.95 });
// ...and the engine control room looks aft into it through its own bulkhead, over the board
export const YACHT_LOOK = Object.freeze({ from: 'control', to: 'engine', sx: Object.freeze([2.05, 4.45]), y: Object.freeze([1.32, 2.36]) });

// The open plates: the upper deck's walk round the house, the bridge deck's, and the sun deck
export const PLATES = Object.freeze({
  upper: { deck: 1, fore: 20.9, aft: -4.9 },              // out to her side
  bridge: { deck: 2, fore: 15.9, aft: -4.0, half: 4.5, wing: [8.95, 5.25, 4.95] },   // and a brow over the saloon's front
  sun: { deck: 3, fore: 9.4, aft: -2.62, half: 3.72 },    // and over the bridge's screen
});
const HOUSE_IN = 0.15, HULL_IN = 0.25;                     // a room's floor, inboard of the skin

// ── THE DECK PLAN ────────────────────────────────────────────────────────────────────────────────
// Every room she has. `fz` is [fore, aft]. Its sides are `hull` (her side, less the lining), a `house` tier's, or
// `sx` [port, starboard] for a room off the centreline. `open` is a deck under the sky. `ports` are windows in her
// side in metres from its floor, `strip` a long one; `glass` the walls that are all window.
// ⚠ Rooms on one deck stand GAP apart (building-graph.js ROOM_GAP), and echelon-fit.mjs fails if they don't.
const GAP = 0.28, r2 = (x) => Math.round(x * 100) / 100;
const PLAN = {
  // the plates under the engine room, half a metre below the waterline
  plates: { deck: -2, fz: [-0.5, -12], side: 'hull', lining: 0.45 },
  // the lower deck, in the hull
  crew: { deck: -1, fz: [25, 17.98], side: 'hull', lining: 0.35, ports: { n: 3, w: 0.7, y: [1.15, 1.85] } },
  broadcast: { deck: -1, fz: [17.7, 11.68], side: 'hull', lining: 0.35 },
  corridor: { deck: -1, fz: [11.4, -0.22], sx: [-1.3, 1.3] },
  cabin_port: { deck: -1, fz: [11.4, 5.98], sx: [-4.18, -1.58], ports: { n: 2, w: 1.5, y: [0.95, 1.95] } },
  cabin_starboard: { deck: -1, fz: [11.4, 5.98], sx: [1.58, 4.18], ports: { n: 2, w: 1.5, y: [0.95, 1.95] } },
  galley: { deck: -1, fz: [5.7, -0.22], sx: [-4.88, -1.58], ports: { n: 3, w: 0.8, y: [1.2, 1.9] } },
  control: { deck: -1, fz: [5.7, -0.22], sx: [1.58, 4.88], ports: { n: 2, w: 0.8, y: [1.2, 1.9] } },
  engine: { deck: -1, fz: [-0.5, -12.02], side: 'hull', lining: 0.35 },
  beach: { deck: -1, fz: [-12.3, -21.6], side: 'hull', lining: 0.35, ports: { n: 3, w: 1.6, y: [0.7, 2.1] }, aftGlass: true },
  // the main deck
  foredeck: { deck: 0, fz: [31.4, 22.4], side: 'hull', lining: 0.12, open: true },
  suite: { deck: 0, fz: [22, 12.8], side: 'hull', lining: HULL_IN, rake: RAKE_M, strip: [0.32, 2.55] },
  study: { deck: 0, fz: [10.18, 4.85], sx: [-1.4, 4.6], strip: [0.6, 2.45] },
  dressing: { deck: 0, fz: [10.18, 4.85], sx: [-4.6, -1.68], strip: [1.5, 2.45] },
  foyer: { deck: 0, fz: [4.57, 0.97], side: 'house', lining: HOUSE_IN, glass: true },
  stern: { deck: 0, fz: [0.69, -4.29], side: 'house', lining: HOUSE_IN, glass: true, aftGlass: true },
  side_port: { deck: 0, fz: [4.5, -4.29], sx: [-5.42, -4.48], open: true },
  side_starboard: { deck: 0, fz: [4.5, -4.29], sx: [4.48, 5.42], open: true },
  helipad: { deck: 0, fz: [-4.57, r2(TRANSOM_FZ + 0.45)], side: 'hull', lining: 0.1, open: true },
  // the upper deck
  terrace: { deck: 1, fz: [20.2, 15.28], side: 'hull', lining: 0.2, open: true },
  saloon: { deck: 1, fz: [15, 5.05], side: 'house', lining: HOUSE_IN, glass: true, foreGlass: true },
  landing: { deck: 1, fz: [4.77, 0.77], side: 'house', lining: HOUSE_IN, glass: true },
  dining: { deck: 1, fz: [0.49, -3.47], side: 'house', lining: HOUSE_IN, glass: true, aftGlass: true },
  // the bridge deck
  bridge: { deck: 2, fz: [10, 4.38], side: 'house', lining: HOUSE_IN, rake: RAKE_M, glass: true },
  wing_port: { deck: 2, fz: [8.6, 5.6], sx: [-4.75, -3.35], open: true },
  wing_starboard: { deck: 2, fz: [8.6, 5.6], sx: [3.35, 4.75], open: true },
  sky: { deck: 2, fz: [4.1, -1.99], side: 'house', lining: HOUSE_IN, glass: true },
  // and her roof
  sundeck: { deck: 3, fz: [6.21, -2.52], sx: [-3.57, 3.57], open: true },
};
export const YACHT_ROOMS = Object.freeze(Object.fromEntries(Object.entries(PLAN).map(([key, R]) => [key, Object.freeze({ key, zone: 'zone_echelon_' + (key === 'corridor' ? 'engineering' : key), z: deckM(R.deck), ...R })])));
export const ROOM_BY_ZONE = Object.freeze(Object.fromEntries(Object.values(YACHT_ROOMS).map((R) => [R.zone, R.key])));
/** A room's sides at `fz`, metres to port and starboard of the centreline: [port, starboard] at height `t`, 0 its
 *  floor and 1 its ceiling. */
export function roomSides(R, fz, t = 0) {
  if (R.sx) return R.sx;
  let h;
  if (R.side === 'house') { const T = HOUSE.find((q) => q.deck === R.deck); h = T.half + (T.head - T.half) * t - R.lining; }
  else h = hullHalfM(fz, R.z + DECK_H * t) - R.lining;
  return [-h, h];
}
// How a wall of glass is set: a low upstand, the glass, a head under the deck above, and a post every so often
export const GLASS_WALL = Object.freeze({ up: 0.32, top: DECK_H - 0.08, post: 1.5, screen: 0.45 });
/** A room's windows, as openings in metres: [{ wall, a, b, y0, y1, kind }]. `wall` is 'port', 'starboard', 'fore' or
 *  'aft'; `a` to `b` runs aft to fore along a side and port to starboard across an end; y0 and y1 are up from its floor.
 *  `kind` is 'glass' for a wall that's all window (GLASS_WALL), 'strip' for a long one in her side, 'port' for the rest.
 *  The model cuts her side for these and echelon-fit.mjs gives the room the same ones. */
export function windowsOf(key) {
  const R = YACHT_ROOMS[key], out = [];
  if (!R || R.open) return out;
  const [f, a] = R.fz, flanks = R.sx ? [R.sx[0] < 0 && R.sx[0] < -R.sx[1] ? 'port' : 'starboard'] : ['port', 'starboard'];
  for (const wall of flanks) {
    if (R.glass) out.push({ wall, a, b: f, y0: 0, y1: DECK_H, kind: 'glass' });
    if (R.strip) out.push({ wall, a: r2(a + 0.35), b: r2(f - 0.35 - (R.rake ? R.rake : 0)), y0: R.strip[0], y1: R.strip[1], kind: 'strip' });
    if (R.ports) {
      const { n, w, y } = R.ports, step = (f - a) / n;
      for (let i = 0; i < n; i++) { const c = a + step * (i + 0.5); out.push({ wall, a: r2(c - w / 2), b: r2(c + w / 2), y0: y[0], y1: y[1], kind: 'port' }); }
    }
  }
  const end = (wall, at) => { const [p, q] = roomSides(R, at); out.push({ wall, a: r2(p), b: r2(q), y0: 0, y1: DECK_H, kind: 'glass' }); };
  if (R.foreGlass || R.rake) end('fore', f);
  if (R.aftGlass) end('aft', a);
  return out;
}
/** The highest deck of hers under a point, metres over the water, or null off her side. */
export function deckUnder(sx, fz) {
  const a = Math.abs(sx), S = PLATES.sun, B = PLATES.bridge, U = PLATES.upper;
  if (fz > STEM_FZ || fz < TRANSOM_FZ || a > hullHalfM(fz, deckM(0))) return null;
  if (fz <= S.fore && fz >= S.aft && a <= S.half) return deckM(3);
  if (fz <= B.fore && fz >= B.aft && a <= (fz <= B.wing[0] && fz >= B.wing[1] ? B.wing[2] : B.half)) return deckM(2);
  if (fz <= U.fore && fz >= U.aft) return deckM(1);
  return deckM(0);
}

// The helipad's middle, fore and aft, and its radius in local oy (a 9.6 m circle: a light helicopter's D-value).
// It sits clear of the upper deck's aft lip (PLATES.upper). Across the beam the radius is YACHT_PAD_RX, because ox is
// stretched by SB on the way to the world and a ring drawn with one radius came out an ellipse.
export const YACHT_PAD_OY = 0.37, YACHT_PAD_R = 4.8 / M_OY, YACHT_PAD_RX = 4.8 / M_OX;
// Her boarding door, in the middle of the foyer's side, fore and aft (fz 2.77 m, the foyer's middle in
// scripts/content/echelon-fit.mjs, which fails --check if they part), and how wide the door and its ladder are.
// Docked, her accommodation ladder comes down from the gate in her bulwark there to the pier (glass/echelon.js, `gw`).
export const YACHT_GANGWAY_FZ = 2.77, YACHT_GANGWAY_OY = -YACHT_GANGWAY_FZ / M_OY, YACHT_GANGWAY_W = 1.3 / M_OY;
// The way to a pier, as a world tile step (north is -y), and the quay's deck over the water in world z (tiles).
export const GW_DIR = Object.freeze({ n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] });
export const QUAY_Z = 0.01;
// HER ACCOMMODATION LADDER, lowered on the side `gw` (n, s, e or w) with her bow at `heading` degrees: the one sum
// GLASS draws it from (glass/echelon.js) and the walker climbs (freelook-view.js ladderAt). `s` is her side
// (+1 starboard), `abeam` whether the pier is off a beam (off the bow or stern there's no ladder), `topOx`/`footOx`
// and `oy` its ends in her local frame, `topZ` the rail it leaves in local z. `top` and `foot` are its ends in world
// tiles from her middle, `half` its half-width in tiles, `zTop` the rail and QUAY_Z its foot, in world z (still
// water: the walk doesn't ride her swell).
export function yachtGangway(heading, gw) {
  const d = GW_DIR[gw];
  if (!d) return null;
  const hr = (heading || 0) * Math.PI / 180, chr = Math.cos(hr), shr = Math.sin(hr), dot = d[0] * chr + d[1] * shr;
  const s = dot >= 0 ? 1 : -1, abeam = Math.abs(dot) > 0.6, toPier = 0.5 / Math.max(0.6, Math.abs(dot)) / (YACHT_SCALE * YACHT_SB);
  const oy = YACHT_GANGWAY_OY, [hb, topZ] = yachtHullAt(oy), topOx = s * hb, footOx = s * (toPier + 0.07);
  const W = (ox, y) => { const sx = ox * YACHT_SCALE, sy = y * YACHT_SCALE; return [-sy * shr + sx * YACHT_SB * chr, sy * chr + sx * YACHT_SB * shr]; };
  return { s, abeam, toPier, oy, topOx, footOx, topZ, top: W(topOx, oy), foot: W(footOx, oy), half: YACHT_GANGWAY_W / 2 * YACHT_SCALE, zTop: topZ * YACHT_H * YACHT_SCALE, W };
}
// THE TELESCOPE on her sun deck, metres: GLASS bolts it there and the eyepiece view stands `stand` aft of it
// (windshield.js yachtScopeMount). `bearing` is off her bow in degrees, `elev` how far up it's trained.
export const YACHT_SCOPE = Object.freeze({ sx: 1.2, fz: 5.09, bearing: -34, elev: 20, stand: 1.47 });
// The companionway hatch in the sun deck, metres forward, where its ladder comes up from the sky lounge
export const YACHT_SUN_HATCH = -1.39;
// Her heading lying starboard-to a pier on side `gw`, so her boarding door (the foyer's starboard front) faces it
export const STARBOARD_TO = Object.freeze({ e: 0, s: 90, w: 180, n: 270 });

// [half-beam, deck height] of her main deck's edge at fore-aft `oy`, in local units.
export function yachtHullAt(oy) {
  return [hullHalfM(-oy * M_OY, deckM(0)) / M_OX, YACHT_DECKZ];
}
