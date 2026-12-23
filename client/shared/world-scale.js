// THE WORLD SCALE: how big a tile is, how fast each mode crosses one, and how a distance or a speed
// is written on screen. docs/proposals/world-scale.md is the design; this file is the only place its
// numbers live. Pure: no DOM, no imports, so the server, the client and the gates all load it.
//
// ⚠ scale:lint (scripts/scale/lint.mjs) fails a new copy of these numbers anywhere else (17.857,
// 17.9, 3.28084, 0.3048, 0.8689, 1.688). Import them from here instead.

// ── The ruler ────────────────────────────────────────────────────────────────
// One storey is 3.5 m and 0.196 tiles, so a tile is 17.857 m. GLASS, the birds, people and trees
// already draw at this size, which is why it isn't rounded to 18: that would move every roof.
export const STOREY_M = 3.5;
export const STOREY_TILES = 0.196;
export const TILE_M = STOREY_M / STOREY_TILES;

export const m2t = (m) => m / TILE_M;
export const t2m = (t) => t * TILE_M;

// ── Conversions to SI ───────────────────────────────────────────────────────
export const FT_M = 0.3048;            // a foot in metres
export const NM_M = 1852;              // a nautical mile in metres
export const MI_M = 1609.344;          // a statute mile in metres
export const KT_MS = NM_M / 3600;      // a knot in m/s
export const MPH_MS = MI_M / 3600;     // a mile an hour in m/s
export const KMH_MS = 1000 / 3600;     // a kilometre an hour in m/s
export const MPH_KMH = MPH_MS / KMH_MS; // a mile an hour in km/h: the truck's sim is mph, its dials km/h

// ── Height ──────────────────────────────────────────────────────────────────
// The one altitude curve. The eye rises as the square root of altitude: steep near the ground, so a
// low pass reads, and flat high up, so two thousand feet still shows a map of tiles. It reaches
// CLIMB_Z at CURVE_TOP_FT. Above that it climbs again (zAbove), quickly at first and then easing off
// toward HIGH_Z, so an aircraft can get well over Mount Cinder (27.7 tiles, about 10,500 ft on the
// altimeter) and one at 40,000 ft still has a world under it. Until 2026-12-22 the eye stopped at the
// top of the square root, and no aircraft could see over the mountain at any altitude.
export const EYE_Z = 0.24;             // world z of the eye on the ground
export const CLIMB_Z = 7;              // z added across the curve
export const CURVE_TOP_FT = 3000;      // the altitude where the curve ends
export const HIGH_Z = 60;              // z the climb above that tends to, and
export const HIGH_FT = 18000;          // how many feet it takes to ease (1/300 z a foot to begin with)

// World z added above the top of the curve, for an altitude in feet.
export const zAbove = (ft) => (ft > CURVE_TOP_FT ? HIGH_Z * (1 - Math.exp(-(ft - CURVE_TOP_FT) / HIGH_FT)) : 0);
// The curve read backwards: the altitude in feet that is `z` tiles above the ground eye.
export function zToFt(z, lift = CLIMB_Z) {
  if (!(z > 0)) return 0;
  if (z <= lift) return CURVE_TOP_FT * (z / lift) ** 2;
  return CURVE_TOP_FT - HIGH_FT * Math.log(1 - Math.min(0.999, (z - lift) / HIGH_Z));
}

// World z for a height in metres. `eye` and `lift` are for the renderer's live tune.
export function heightToZ(m, eye = EYE_Z, lift = CLIMB_Z) {
  const ft = Math.max(0, m || 0) / FT_M;
  if (ft <= CURVE_TOP_FT) return eye + lift * Math.sqrt(ft / CURVE_TOP_FT);
  return eye + lift + zAbove(ft);
}

// ── Paces ───────────────────────────────────────────────────────────────────
// A pace is how many world metres a mode covers for each metre its own instruments say it went:
// the time compression that lets a truck cross Coldwater in minutes. Every number is today's
// behaviour written against the ruler, so nothing here changes a speed. The truck reads this
// through tileMph('road'), on both sides of the wire. The boats and the racer still hold their own
// tileMph, and the air its worldPace and AIR_PACE in windshield.js and cockpit.js.
//
//   road      the city: 112 mph on the truck's dial crosses one tile a second (tileMph: 112).
//   corridor  the void highway: three tiles to the mile (the old TILES_PER_MILE), so a 90-tile
//             corridor room is 30 miles of real road. The doc wants this per route one day.
//   sea       95 mph on a boat's dial crosses one tile a second (tileMph: 95).
//   air       RENDER_TUNE.worldPace (0.001 tiles a knot-second) on the ground, and AIR_PACE (2)
//             times that at cruise. Distances to a field are flown at cruise, so labels use it.
// On foot a move is a tile and no speed is shown, so foot has no pace.
export const PACE = Object.freeze({
  road: TILE_M / (112 * MPH_MS),
  corridor: TILE_M / (MI_M / 3),
  sea: TILE_M / (95 * MPH_MS),
  air: Object.freeze({
    ground: (TILE_M * 0.001) / KT_MS,
    cruise: (TILE_M * 0.001 * 2) / KT_MS,
  }),
});

// ── On foot ─────────────────────────────────────────────────────────────────
// How long one step of a tile takes on foot in each gear, the same in text and in GLASS
// (docs/proposals/foot-transit.md). A text step waits this long before it lands (plugins/pacing);
// a GLASS walker covers the tile in the same time. The street is walked at the true pace a room is
// (5.5 ft a second, Shift 2.2 times that), so a text step is as slow as the walk it stands for.
// The true walking pace a room is crossed at (room-walk.js): 5.5 ft a second.
export const FOOT_TRUE_MPS = 5.5 * FT_M;
const FOOT_WALK_MS = TILE_M * 1000 / FOOT_TRUE_MPS;
export const FOOT_STEP_MS = Object.freeze({ walk: Math.round(FOOT_WALK_MS), run: Math.round(FOOT_WALK_MS / 2.2), sprint: Math.round(FOOT_WALK_MS / 2.5) });
// How many times faster than the true pace a walker crosses the street: none.
export const FOOT_PACE = 1;
// Run over walk, as a speed multiplier.
export const FOOT_RUN_K = FOOT_STEP_MS.walk / FOOT_STEP_MS.run;

// The dial speed that crosses one tile a second in a mode: the pace, as the sims want it. Rounded
// so the road reads 112 exactly and not 112.00000000000001.
export const tileMph = (mode) => Math.round(TILE_M / PACE[mode] / MPH_MS * 1e6) / 1e6;

// The pace a distance label uses for a mode, or 1 for a mode drawn at true size.
export function paceOf(mode) {
  const p = PACE[mode];
  if (p == null) return 1;
  return typeof p === 'number' ? p : p.cruise;
}

// World tiles as the vehicle's own instruments read them: world metres divided by the pace. A
// pilot's distance to a field and a trucker's distance to the yard are both honest about the trip;
// the map is just drawn smaller than the trip.
export const tripM = (mode, tiles) => t2m(tiles) / paceOf(mode);

// ── Labels ──────────────────────────────────────────────────────────────────
// What the person in that seat would read (the Units table in world-scale.md):
//   air, sea          nm and knots
//   road, corridor    km and km/h
//   anything else     m or km, and km/h (on foot, rooms, fishing, weather)
const NAUTICAL = new Set(['air', 'sea']);
const ROAD = new Set(['road', 'corridor']);

const tenths = (v) => (Math.round(v * 10) / 10).toFixed(1);

// A distance in metres, as text with its unit. Short distances get a decimal; long ones don't.
export function fmtDistance(mode, m) {
  const d = Math.max(0, Number(m) || 0);
  if (NAUTICAL.has(mode)) {
    const nm = d / NM_M;
    return (nm < 10 ? tenths(nm) : String(Math.round(nm))) + ' nm';
  }
  if (ROAD.has(mode)) return kmOf(d) + ' km';
  if (d < 1000) return Math.round(d) + ' m';
  const km = d / 1000;
  return (km < 10 ? tenths(km) : String(Math.round(km))) + ' km';
}

// A road distance in whole kilometres, floored at 1. A board reading 0 has stopped being a board:
// anything that close is one kilometre and in sight through the windscreen.
export const kmOf = (m) => Math.max(1, Math.round((Number(m) || 0) / 1000));

// A speed in m/s, as text with its unit.
export function fmtSpeed(mode, ms) {
  const v = Math.max(0, Number(ms) || 0);
  if (NAUTICAL.has(mode)) return Math.round(v / KT_MS) + ' kt';
  return Math.round(v / KMH_MS) + ' km/h';
}
