// The Charles B. Hughson Coliseum: Deadball's ballpark, 25 tiles, one model.
//
// Every arm takes drawTypeModelArm's arguments and its prologue locals, in this order:
//   (ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis)
// How a tile becomes a building is in docs/reference/world-rendering.md, and the park's content in
// scripts/content/hughson-coliseum.mjs and docs/proposals/hughson-coliseum.md.
//
// An art deco ballpark from the Meridian's decade, kept up, under a retractable roof added long after
// it opened. Pale limestone on a granite plinth, ranked with fins between tall concourse windows, a
// frieze and a glazed clerestory under a copper-flashed cornice, and a stepped light tower at each
// corner. The park's name is cut into a stone band along the wall on Sorrel Way and again on Halcyon
// Boulevard, one line each. The main gate on Sorrel Way is a stepped frontispiece between two
// Guardians in the manner of Cleveland's bridge, GRANDSTAND in raised gilt on its bronze plate; the
// bleacher gate on the boulevard is its smaller twin. The roof is the Hughson Dome, a clamshell in
// the SkyDome's manner: three stepped barrel vaults of copper gone dark brown on bronze girders, each
// with a glazing strip along its crown and bronze ribs across it, and a glazed lantern with a gilt sun
// on the first. That one is fixed over the grandstand, behind home plate; the other two ride the
// rails south and nest under it, so the roof opens from the boulevard and the view from home to the
// outfield and the skyline past it is clear (FIXED_END in coliseum-plan.js).
//
// ⚠ ONE ARM, 25 SLICES. The park stands on x 891-895, y 914-918 in Halcyon Fields, and
// every tile is its own building type (`ballpark`, `ballpark_bleachers`, `ballpark_gate_c`,
// `ballpark_gate_d` and `ballpark_<bc>_<br>`) whose registry row says which column (`bc`) and row
// (`br`) of the block it is and which way it was authored facing (`facing`). The whole park is drawn
// in PARK UNITS (client/shared/coliseum-plan.js): u east and v south of the block's centre, the bowl's outer
// face at 1.47, one unit SH tiles across and SV tiles up. The broadcast draws the same park at true size.
// Each tile draws only what falls in its own square: flats and faces are clipped to it, boxes are cut
// at its edges, and an arc is split where it crosses a tile line, so the slices meet without a seam.
// ⚠ SIZES PASS THROUGH THE SAME SCALE. A box's or a drum's width, a pool's size and a flag's are
// given in park units like everything else and scaled where they reach a primitive (`box`, `seg`,
// `drum`, `pool`), and anything drawn round in a vertical plane is squashed by SH / ZK so it stays round.
//
// ⚠ THE FRAME COMES FROM THE ROW, NOT FROM `E`. Two of the tiles are doors and face opposite ways
// (the main gate south onto Sorrel Way, the bleacher gate north onto Halcyon Boulevard), and the
// shape bake captures each type at a facing of its own choosing. Block coordinates are turned into
// the model's local frame with the facing the row declares; F then turns that frame to `E`. So a
// capture at another facing turns the whole slice with it, and the live draw (where E is the row's
// facing) puts it back on the block. GATE C faces east and GATE D west; every other slice is south.
//
// ⚠ THE WHOLE PARK IS IN CONSTANTS, NOT fh AND h, which are rolled per tile and would step at every
// joint (the Slush Fund's ⚠ in ashway.js). The rows' `floors` (skyline-scale.js) are what collision
// and the skyline read.
//
// ⚠ THE ROOF IS STATE, AND A MOVING ROOF IS NEVER MESH. The broadcast plugin shuts it for the weather
// (`venue.roof`), the cell says how it stood when the window was sent (`vr`), and a `venue_roof` push
// starts it moving (world-feed.js). GLASS 2 caches this model's mesh per state (`venueKey` in
// gl/world.js), so a roof at rest is drawn into the mesh where it rests, and while the shells travel
// the mesh has neither of the two and the arm lays them down as depth-writing decals where they've
// got to: the crane's route (glass-notes.md, Moving parts). GLASS 1 draws them every frame as flats.
// The shape is the shut roof in every state (see `shapeBox`), so collision is the roof. The girders,
// the lantern and the fixed shell never move, so they're mesh in every state.
//
// ⚠ THE LIGHTS. A working light every night, and the full blaze while Deadball is on air (`vl`). Open,
// the light poles on the decks' roofs light the field. Shut, the light comes out through the clerestory,
// the fans and the shells' glazing strips. The lantern glows every night, and from dusk so do the
// sconces on the fins and the light behind the name band. The mesh holds colour by day and by
// night, so every lit face is emitted at every hour and only its colour follows the hour.
import {
  DETAIL_LIFT, FLAT_OFF, MESH_SINK, SHAPE_SINK, _place, bakeSignText, blinkLight, clamp,
  draw3DBoxAt, drawFacetDrum, dutyPhase, emitDecoFill, emitFlat, emitSurfaceTextAt, emitWire,
  emitPane, facePals, faceYaw, flatsDropped, glowPool, markDoorwayAt, massDropped, materialIdOf, nearOrMesh, rgb, windFlag,
  parkFigures, PARK_CLIP,
} from '../../windshield.js';
import { flatOut } from './downtown.js';
import { WIN, WIN_OPEN, sunburst, headPanels, wallRects } from '../coliseum-window.js';
import {
  BACK, BAND, BGATE, BLOCK, DECK, DOME, FIELD, FIN_AT, GATE, GIRDER, GUARD, HALF, HP, LANTERN, OUT, POLES, SH, SHELLS, SIDE_GATES, SV,
  TOWER, Z, FIXED_END, isFan, rail, shellArch, shellAt, sillZ, springZ,
} from '../../../../../shared/coliseum-plan.js';
import { venueLive, venueRoof, venuePlay } from '../../world-feed.js';
import { clubColour } from '../../diamond/hud.js';

// ── THE FIELD, IN BLOCK COORDINATES ──────────────────────────────────────────────────────────
// Home plate near the south-east corner, the foul lines running west and north along the tile
// grid, centre field to the north-west (the venue's bearing of 315 degrees). The field is the
// broadcast's, in its feet (coliseum-plan.js FIELD): ninety feet to first.
const WALL_R = FIELD.wall;         // the outfield wall, from home
const TRACK = FIELD.track;         // the warning track inside it
const DIRT_R = FIELD.dirt;         // the infield skirt
const BASE = FIELD.base;           // home to first
const MOUND = [HP[0] - FIELD.mound, HP[1] - FIELD.mound];
const STAND = HP[0] + FIELD.foul;  // where the grandstand starts, along both lines
const LOW = -0.6;                  // past this the stands step down toward the corners
const SCOREBOARD = { u: -1.22, v: -1.22, w: 0.32, z0: 0.31, z1: 0.44 };   // over the top row in centre
// The outfield stands: rows round home from the back of the wall out to the bowl, rising to the
// wall's top course, so the front row leans over the padding.
const OSTAND = { r0: WALL_R + 0.03, row: 0.09, z0: 0.03, rise: 0.025 };

// ── THE BOWL ─────────────────────────────────────────────────────────────────────────────────
// One wall round all four sides, its outer face at OUT and its inner at BACK, in five courses up.
// ⚠ EVERY HEIGHT IN THIS FILE IS DRAWN ZK TIMES TALLER, and every width SH times wider. The arm's
// primitives scale once, so the numbers keep the proportions they were drawn and measured at (the
// shells' nesting gaps).
const ZK = SV;
// The bowl's numbers (BACK, Z, DECK, FIN_AT, TOWER, GUARD, BAND), the dome's and the gates (GATE on
// Sorrel Way across from home, BGATE on the boulevard, SIDE_GATES on the east and west faces) are the
// plan's (client/shared/coliseum-plan.js), which the broadcast reads too. The name band runs from its
// face's gate to the corner tower on the longer side.
const TW = TOWER.at - TOWER.r0;    // a corner tower's inner side, along a face
// The sun in each window's head, round though the arm draws heights ZK times taller and widths SH.
const SUNBURST = sunburst(SH / ZK), SUNBURST_OPEN = sunburst(SH / ZK, WIN_OPEN);
const bandRun = (g) => {
  const a = [-TW, g.u - g.hw - 0.03], b = [g.u + g.hw + 0.03, TW];
  return a[1] - a[0] >= b[1] - b[0] ? a : b;
};
// The sconces: a bronze lantern with an opal shade on the front of every fin that isn't behind a
// gate, its glass from `z0` to `z1`, lit every night. `plate` and `glass` are how far out from the
// bowl's face its back plate and the shade's front stand. The fins stand 0.022 proud and the tile
// ends at 0.03, so a lantern has under 0.007 in front of its fin. `hw` is the shade's half-width at
// the plate and `fw` at its front, along the face.
const SCONCE = { plate: 0.0224, glass: 0.0282, hw: 0.012, fw: 0.0065, z0: 0.060, z1: 0.092 };
const OPAL_DAY = [196, 190, 172], OPAL_LIT = [255, 230, 184];
// The light behind the name band, and the rim it throws round each letter as eight copies of the
// word nudged out this far (a share of the letters' height): the letters stand dark on it.
// ⚠ EIGHT AT EVERY RANGE. `signrange` counts a name's lettering near and far, and a rim that thinned
// with distance read as the name being lost.
const HALO = 'rgb(255,214,150)', HALO_RIM = 0.07;
const RIM8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.71, 0.71], [-0.71, 0.71], [0.71, -0.71], [-0.71, -0.71]];

// ── THE DOME ─────────────────────────────────────────────────────────────────────────────────
// The Hughson Dome's numbers are the plan's (DOME, SHELLS, GIRDER, LANTERN in coliseum-plan.js), which
// the broadcast builds its roof from too. Each shell is its level's arch (shellArch) along its length.
// ARCHES holds each level's points as [u, z, nu, nz, su, sz]: a point, the arch's outward normal there
// (a unit, averaged from the bands either side, for lifting a rib), and the band from it to the next.
const ARCHES = [0, 1, 2].map((k) => {
  const A = shellArch(k), seg = A.slice(0, -1).map((a, j) => { const b = A[j + 1], du = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(du, dz) || 1; return [-dz / l, du / l]; });
  return A.map((p, j) => {
    const x = seg[Math.max(0, j - 1)], y = seg[Math.min(seg.length - 1, j)], m = Math.hypot(x[0] + y[0], x[1] + y[1]) || 1;
    return [p[0], p[1], (x[0] + y[0]) / m, (x[1] + y[1]) / m, y[0], y[1]];
  });
});
// The shell whose glass fan stands just behind the main gate (the fixed one, since the roof parks
// behind home plate), where that fan stands, and how high the sill under it springs.
const S_FAN = SHELLS.reduce((a, b) => (b.shut + b.len > a.shut + a.len ? b : a)), SPR = sillZ(1);
// The middle of each bay, and each cut face's wall as the pieces round its openings, kept by face.
const BAYS = FIN_AT.slice(1).map((t, j) => (FIN_AT[j] + t) / 2);
const WALL_PIECES = [];
// The frieze's panels, down each girder and across the boulevard's sill.
const FRIEZE_N = 16;

// ── PALETTES AND COLOURS ─────────────────────────────────────────────────────────────────────
// The Palais's limestone (a deco hall somebody kept up, as this is), the archive's paler trim, the
// Meridian's bronze and copper, and marble-pale fins so the verticals carry in daylight.
const STONE = 'ty_palais_stone', TRIM = 'ty_archive_col', FINC = 'ty_marble_col', BRONZE = 'ty_meridian_bronze';
// The park's own concrete, granite and column stone (windshield.js). It used `ty_precast` and
// `ty_precast_dk`, a facade's palettes, which painted flat apartment windows on every stand,
// column and plinth.
const COPPER = 'ty_verdigris', GRANITE = 'ty_hc_granite', CONC = 'ty_hc_conc', STEEL = 'ty_fab_steel', COLUMN = 'ty_hc_column';
const PANE_TINT = [120, 146, 158];   // the concourse glass, faintly green-grey as plate glass is
const GRASS_DAY = [62, 112, 58], GRASS_LIT = [88, 154, 76], GRASS_DARK = [24, 40, 26];
const DIRT_DAY = [150, 104, 70], DIRT_LIT = [184, 132, 92], DIRT_DARK = [52, 38, 30];
const TRACK_DAY = [122, 92, 68], SEAT = [44, 92, 62];
const LAMP_OFF = [70, 74, 78], LAMP_ON = [255, 246, 224];
const SHELL = [72, 48, 34], GILT = [222, 178, 96], BRONZE_RGB = [92, 66, 40];
const GLASS_DAY = [58, 76, 88], GLASS_DARK = [22, 28, 34], GLOW = [255, 232, 194], WARM = [255, 212, 156];
const mixRgb = (a, b, k) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k);
const arcPts = (c, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const t = a0 + (a1 - a0) * i / n; return [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]; });
const FAIR = [Math.PI, 1.5 * Math.PI];   // west round to north, through the outfield
// The tile lines across the block, and a point just inside its edge, in park units.
const TILE_LINES = Array.from({ length: 2 * HALF + 1 }, (_, k) => (k - HALF) / SH);
const EDGE_IN = HALF / SH - 0.01;
const SIDES = [[0, 1], [0, -1], [1, 0], [-1, 0]];   // the bowl's four faces: Sorrel Way, the boulevard, east, west

// Sutherland-Hodgman against an axis-aligned square, in the plane.
function clipPoly(pts, x0, x1, y0, y1) {
  const edges = [[(p) => p[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]]];
  let out = pts;
  for (const [inside, cut] of edges) {
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i], b = src[(i + 1) % src.length], ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) out.push(cut(a, b));
    }
    if (!out.length) break;
  }
  return out;
}
// The same in three dimensions: a polygon of [u, v, z] cut by u and v bounds, z carried along. A
// plane polygon stays planar, so a shell's panel comes out of it whole.
function clip3(pts, x0, x1, y0, y1) {
  let out = pts;
  for (const [ax, val, s] of [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]]) {
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i], b = src[(i + 1) % src.length], da = s * (a[ax] - val), db = s * (b[ax] - val);
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
    }
    if (!out.length) break;
  }
  return out;
}
// A quad turned so its Newell normal agrees with `want`: emitFlat lights a face off its winding.
function wind(q, want) {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i], b = q[(i + 1) % q.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return nx * want[0] + ny * want[1] + nz * want[2] < 0 ? q.slice().reverse() : q;
}
const cl255 = (c) => c.map((v) => clamp(v, 0, 255));

// ── THE PEOPLE, FROM THE AIR ─────────────────────────────────────────────────────────────────
// On a game night, fans in the seats and the two teams on the field, drawn by windshield.js
// parkFigures as the GPU's pavement people (their clips baked into a texture). Every figure is
// [u, v, z, clip, seed] in block coordinates; `who` says which list. The seats are the stands' own
// numbers below (the three grandstand tiers and the outfield rows), a fan every FAN_GAP, and a seed
// over FILL leaves the seat empty, except on a final night, when every seat's taken (the venue
// push's `final`). The players stand where the defence does with nobody on: the live play is a
// follow-up (docs/proposals/hughson-coliseum.md).
const FAN_GAP = 0.055, FILL = 0.82, FIG_K = 0.8;
const figHash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const PARK_PEOPLE = [null, null];
function parkPeople(full = false) {
  if (PARK_PEOPLE[+full]) return PARK_PEOPLE[+full];
  const fans = [], players = [], fill = full ? 1 : FILL;
  const seat = (u, v, z) => { const h = figHash(u, v); if (h < fill) fans.push([u, v, z, h / fill]); };
  // the grandstand: two rows a tier along Sorrel Way (v) and the east side (u)
  const tiers = [[STAND, 1.20, 0.055], [1.20, 1.31, 0.11], [1.31, BACK, 0.17]];
  for (const [t0, t1, z] of tiers) for (const r of [0.3, 0.75]) {
    const t = t0 + (t1 - t0) * r;
    for (let a = -BACK + 0.04; a < STAND; a += FAN_GAP) {
      const zt = (a < LOW ? z * 0.62 : z) + 0.004;
      seat(a, t, zt); seat(t, a, zt);
    }
  }
  // the outfield rows round home, inside the bowl
  const lim = BACK - 0.02;
  for (let k = 0; ; k++) {
    const rm = OSTAND.r0 + (k + 0.5) * OSTAND.row;
    if (rm > Math.hypot(HP[0] + lim, HP[1] + lim)) break;
    const z = OSTAND.z0 + k * OSTAND.rise + 0.004;
    const n = Math.ceil(Math.PI / 2 * rm / FAN_GAP);
    for (let q = 0; q < n; q++) {
      const th = Math.PI + (Math.PI / 2) * (q + 0.5) / n, u = HP[0] + rm * Math.cos(th), v = HP[1] + rm * Math.sin(th);
      if (u > -lim && v > -lim) seat(u, v, z);
    }
  }
  // The defence at r tiles from home and `deg` round from the third-base line (west, -u) to the
  // first-base line (north, -v): pitcher, catcher, third, short, second, first, left, centre, right.
  const at = (r, deg) => [HP[0] - r * Math.cos(deg * Math.PI / 180), HP[1] - r * Math.sin(deg * Math.PI / 180)];
  for (const [r, deg, clip] of [[0.355, 45, 'idle'], [-0.04, 45, 'wait'], [0.50, 10, 'wait'], [0.66, 30, 'wait'], [0.66, 60, 'wait'],
    [0.50, 80, 'wait'], [1.45, 15, 'wait'], [1.6, 45, 'wait'], [1.45, 75, 'wait']]) players.push([...at(r, deg), 0.004, clip, figHash(r, deg)]);
  PARK_PEOPLE[+full] = { fans, players, ump: [...at(-0.08, 45), 0.004, 'idle', 0.71] };
  return PARK_PEOPLE[+full];
}
// Where the batting side stands: the batter beside the plate, and a runner a step off each base
// toward the next (first, second, third).
const BATTER = [HP[0] - 0.035, HP[1] + 0.02];
const RUNNER = [[HP[0] - 0.03, HP[1] - BASE + 0.03], [HP[0] - BASE + 0.03, HP[1] - BASE - 0.03], [HP[0] - BASE + 0.03, HP[1] + 0.03]];
// A club's jersey colour, linear-free sRGB [r, g, b] off diamond/hud.js clubColour's first colour.
const KIT_RGB = new Map();
function kitOf(team) {
  if (!team) return null;
  if (!KIT_RGB.has(team)) { const h = clubColour(team)[0]; KIT_RGB.set(team, [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))); }
  return KIT_RGB.get(team);
}

// ── THE PARK'S STATE ─────────────────────────────────────────────────────────────────────────
// The working light, on a night with no game, against the game night's 1.
const WORK = 0.42;
// What this frame draws: the hour, the game, how shut the roof is (`p`, 0 open, 1 shut) and whether
// it is moving. ⚠ A MESH CAPTURE DRAWS THE STATE ITS KEY NAMES, from the place gl/world.js hands it
// (`vl`, `vr`, `vrm`), never a live push: the cache entry is filed under that key. A moving roof's
// capture (`meshRoof` null) has no travelling shells at all. A live frame reads the push first and
// the cell after it. A static picture with no cell (a bake, the Modelshop) shows the dome shut.
// A bench's game night (the Modelshop has no venue cell, so it always sees the park shut and empty):
// `game` true draws a game on with the roof open, in the mesh too (re-capture after setting it).
export const PARK_PREVIEW = { game: false };
function parkState(now, night) {
  const pl = _place || null, dn = night ? clamp(+night, 0, 1) : 0;
  let game, p, moving = false, meshRoof = null;
  if (MESH_SINK) {
    game = pl && pl.vl ? 1 : 0;
    meshRoof = pl && pl.vrm ? null : (pl && pl.vr != null ? +pl.vr : 1);
    p = meshRoof == null ? 0.5 : meshRoof;
  } else {
    const lit = pl ? venueLive(pl.wx, pl.wy) : undefined;
    game = lit !== undefined ? (lit ? 1 : 0) : (pl && pl.vl ? 1 : 0);
    // ⚠ The wall clock, never the arm's `now`: that is performance.now(), and the push is stamped
    // with Date.now(), so on the frame clock the move never started and the shells never left.
    const r = pl ? venueRoof(pl.wx, pl.wy) : undefined;
    if (r) { p = r.p; moving = r.moving; } else p = pl && pl.vr != null ? +pl.vr : 1;
  }
  if (PARK_PREVIEW.game) { game = 1; p = 0; moving = false; if (MESH_SINK) meshRoof = 0; }
  const lightK = game ? 1 : WORK * clamp((dn - 0.05) / 0.3, 0, 1);
  return { dn, game, p, moving, meshRoof, lightK, towerK: lightK * (1 - p), domeK: lightK * p };
}

// ── WHICH SLICES HAVE ANYTHING TO DRAW LIVE ──────────────────────────────────────────────────
// On GLASS 2's live pass the mesh has the whole park at rest, and what's left is lights, lettering,
// people and the shells while they travel. Inside the rim (the wall, the gates, the towers, the name and
// the light out of the clerestory) that's only the lantern's tile, the scoreboard's on a game night,
// the deck lamps' after dark with the towers lit, and any tile while the shells move or a game is on
// under an open roof. The rest return before the arm builds its closures: 81 slices doing that every
// frame was most of what the park allocated (perf/alloc).
const MID = Math.floor(HALF);   // a row with no bc or br is the block's middle tile
const tileOfPark = (u, v) => Math.floor(u * SH + HALF) + ',' + Math.floor(v * SH + HALF);
const LANTERN_TILE = tileOfPark(0, LANTERN.v), SCORE_TILE = tileOfPark(SCOREBOARD.u, SCOREBOARD.v);
const DECK_TILES = new Set([1, -1].flatMap((su) => Array.from({ length: 7 }, (_, j) => tileOfPark(su * (DECK - 0.01), -1.26 + j * 0.42))));
function quietSlice(m, now, night) {
  const bc = m.bc ?? MID, br = m.br ?? MID, last = BLOCK - 1;
  if (bc === 0 || br === 0 || bc === last || br === last) return false;
  const k = bc + ',' + br;
  if (k === LANTERN_TILE) return false;
  const st = parkState(now, night);
  if (st.moving || (st.game && st.p < 0.98)) return false;
  if (k === SCORE_TILE && st.game) return false;
  return !(DECK_TILES.has(k) && st.towerK > 0.01 && st.dn > 0.05);
}

// Raised lettering: the text baked twice, a dark copy dropped down and right under the gilt face, so
// the letters cast a shadow onto their own plate (the Meridian's `embossText`). `quad(ox, oz)` returns
// the four projected corners with that offset.
export function embossText(ctx, cam, quad, text, face, shadow, night, alpha, opts) {
  const sh = bakeSignText(text, shadow, 0, false, true, undefined, opts);
  const fc = bakeSignText(text, face, night ? 1 : 0, false, true, undefined, opts);
  const S = quad(1, -1), Fq = quad(0, 0);
  if (sh) emitSurfaceTextAt(ctx, cam, S, sh, alpha * 0.85);
  if (fc) emitSurfaceTextAt(ctx, cam, Fq, fc, alpha);
}

export const COLISEUM_ARMS = {
  ballpark(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {   // THE HUGHSON COLISEUM, every tile
    if (FLAT_OFF && !MESH_SINK && !SHAPE_SINK && quietSlice(m, now, night)) return;   // see quietSlice
    const D ={ north: [0, -1], east: [1, 0], west: [-1, 0] }[m.facing] || [0, 1];
    // this tile's centre, in tiles from the block's; its square, in park units
    const cu = (m.bc ?? MID) - HALF + 0.5, cv = (m.br ?? MID) - HALF + 0.5;
    let X0 = (cu - 0.5) / SH, X1 = (cu + 0.5) / SH;
    const Y0 = (cv - 0.5) / SH, Y1 = (cv + 0.5) / SH;
    const inTile = (u, v) => u >= X0 && u < X1 && v >= Y0 && v < Y1;
    const inRow = (v) => v >= Y0 && v < Y1, inCol = (u) => u >= X0 && u < X1;
    // block → the model's local frame (see the ⚠ on the frame above)
    const Lr = (du, dv) => [du * D[1] - dv * D[0], du * D[0] + dv * D[1]];   // a direction, turned
    const L = (u, v) => Lr(u * SH - cu, v * SH - cv);                         // a park point, in tiles
    const Ld = (du, dv) => Lr(du * SH, dv * SH);                               // a park length, in tiles
    const P = (u, v) => F(...L(u, v));
    const B3 = (u, v, z) => { const [wx, wy] = P(u, v); return [wx, wy, z * ZK]; };   // a block point, in the world
    const W3L = (a, b, z) => { const [wx, wy] = F(a, b); return [wx, wy, z]; };   // a local point, in the world
    const yaw0 = faceYaw(E), NEAR = nearOrMesh();
    // the imported draws that take a height, scaled as the primitives below are (see ZK)
    const drum = (c, k, x, y, z0, z1, rb, rt, ...r) => drawFacetDrum(c, k, x, y, z0 * ZK, z1 * ZK, rb * SH, rt * SH, ...r);
    const pool = (c, k, x, y, z, rgbs, s0, ...r) => glowPool(c, k, x, y, z * ZK, rgbs, s0 * SH, ...r);
    const blink = (c, k, x, y, z, ...r) => blinkLight(c, k, x, y, z * ZK, ...r);
    const st = parkState(now, night), dn = st.dn, dusk = 1 - 0.6 * dn;
    const ledge = facePals(E, { side: TRIM, roof: COPPER });   // a course flashed in copper on top
    // A park normal (u, v, z) as a world direction, for the painter's key and the GPU's normal: a
    // normal scales by the inverse of the stretch, so a shell's facet still faces the way it slopes.
    const worldDir = (o) => { const lo = Lr(o[0] / SH, o[1] / SH), [ax, ay] = F(0, 0), [bx, by] = F(lo[0], lo[1]); return [bx - ax, by - ay, o[2] / ZK]; };

    // ── PRIMITIVES, ALL IN BLOCK COORDINATES ─────────────────────────────────────────────────
    // ⚠ ON GLASS 2 MOST OF THEM BUILD NOTHING THAT IS KEPT: the mesh has the boxes and the plain flats,
    // and the adornment pass drops them (MASS_OFF, FLAT_OFF). So each asks first (massDropped,
    // flatsDropped) instead of cutting nine tiles' worth of geometry to the tile to throw it away.
    // A box over block u0..u1, v0..v1, cut to this tile and into pieces the 0.44 cap allows.
    const box = (u0, u1, v0, v1, z0, z1, p, roof, s = 0) => {
      if (massDropped()) return;
      u0 = Math.max(u0, X0); u1 = Math.min(u1, X1); v0 = Math.max(v0, Y0); v1 = Math.min(v1, Y1);
      if (u1 - u0 < 1e-4 || v1 - v0 < 1e-4) return;
      const nu = Math.max(1, Math.ceil((u1 - u0) * SH / 0.88 - 1e-9)), nv = Math.max(1, Math.ceil((v1 - v0) * SH / 0.88 - 1e-9));
      const su = (u1 - u0) / nu, sv = (v1 - v0) / nv;
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const [cx, cy] = P(u0 + su * (i + 0.5), v0 + sv * (j + 0.5));
        const [hu, hv] = Lr(su * SH / 2, sv * SH / 2).map(Math.abs);   // the box's half sizes, in the model's frame
        draw3DBoxAt(ctx, cam, cx, cy, hu, z0 * ZK, z1 * ZK, p, seed + s + i * 7 + j * 13, night, alpha, roof, yaw0, hv);
      }
    };
    // A box along a segment, drawn by the tile its middle is on.
    const seg = (a, b, thick, z0, z1, p, roof, s = 0) => {
      if (massDropped()) return;
      const mu = (a[0] + b[0]) / 2, mv = (a[1] + b[1]) / 2;
      if (!inTile(mu, mv)) return;
      const [lx, ly] = Ld(b[0] - a[0], b[1] - a[1]), len = Math.hypot(lx, ly);
      if (len < 1e-4) return;
      const [cx, cy] = P(mu, mv);
      draw3DBoxAt(ctx, cam, cx, cy, len / 2, z0 * ZK, z1 * ZK, p, seed + s, night, alpha, roof, yaw0 + Math.atan2(ly, lx), thick * SH / 2);
    };
    // A segment cut wherever it crosses a tile line, so each piece is drawn whole by one tile.
    const segCut = (a, b, ...rest) => {
      if (massDropped()) return;
      const ts = [0, 1];
      for (const k of TILE_LINES) for (const i of [0, 1]) {
        const d = b[i] - a[i];
        if (Math.abs(d) > 1e-9) { const t = (k - a[i]) / d; if (t > 1e-6 && t < 1 - 1e-6) ts.push(t); }
      }
      ts.sort((p, q) => p - q);
      const at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      for (let i = 0; i < ts.length - 1; i++) seg(at(ts[i]), at(ts[i + 1]), ...rest);
    };
    // An arc of boxes round home, in chords about 0.08 of a tile long.
    const arc = (r, a0, a1, thick, z0, z1, p, roof, s = 0) => {
      if (massDropped()) return;
      const n =Math.max(1, Math.ceil((a1 - a0) * r / 0.08));
      for (let k = 0; k < n; k++) {
        const p0 = a0 + (a1 - a0) * k / n, p1 = a0 + (a1 - a0) * (k + 1) / n;
        segCut([HP[0] + r * Math.cos(p0), HP[1] + r * Math.sin(p0)], [HP[0] + r * Math.cos(p1), HP[1] + r * Math.sin(p1)], thick, z0, z1, p, roof, s + k);
      }
    };
    // A flat on the ground (or any level), clipped to this tile.
    const flat = (poly, z, col, opts) => {
      if (flatsDropped()) return;
      const c = clipPoly(poly, X0, X1, Y0, Y1);
      if (c.length < 3) return;
      flatOut(ctx, cam, W3L, c.map(([u, v]) => [...L(u, v), z * ZK]), [0, 0, 1], rgb(cl255(col)), alpha, opts);
    };
    // A flat laid on the top of a box: a hair above it, and a lift so the painter puts it after the
    // box's own roof, whose centre is its centre.
    const ON_TOP = { lift: 0.03 };
    // A face of any shape, its points in block coordinates, turned to face `out`. Unlit: it holds its
    // colour, so after dark a lit one glows. The caller has already clipped it to the tile.
    const face = (pts, out, col, opts) => {
      if (pts.length < 3 || flatsDropped()) return;
      flatOut(ctx, cam, W3L, pts.map(([u, v, z]) => [...L(u, v), z * ZK]), [...Lr(out[0], out[1]), out[2]], rgb(cl255(col)), alpha, opts);
    };
    // A face the GPU lights as the material family `fam` from the albedo `alb`, and the canvas paints
    // with the painter's fixed key. ⚠ A PALE FACE CARRIES ITS OWN DUSK: the mass shader dims at night
    // only what is darker than about 0.55 luminance (the clone facility's dome, tcFlat in twin-pass.js).
    const litFace = (pts, out, alb, fam, opts = {}) => {
      if (pts.length < 3 || SHAPE_SINK || flatsDropped()) return;
      const [ox, oy, oz] = worldDir(out), ol = Math.hypot(ox, oy, oz) || 1;
      const lum =(0.299 * alb[0] + 0.587 * alb[1] + 0.114 * alb[2]) / 255;
      const d = lum > 0.42 ? 1 - 0.55 * dn : 1, a = alb.map((c) => c * d);
      const k = clamp(0.64 + 0.28 * oz / ol - 0.14 * (ox + oy) / ol, 0.32, 1.12) * (1 - 0.55 * dn);
      emitFlat(ctx, cam, wind(pts.map(([u, v, z]) => B3(u, v, z)), [ox, oy, oz]), rgb(cl255(a.map((c) => c * k))), alpha,
        { lit: fam, albedo: cl255(a), lift: DETAIL_LIFT, cullN: Math.abs(oz / ol) < 0.8 ? [ox, oy] : undefined, ...opts });
    };
    // A moving face: a depth-writing decal, shaded by the same key and quantised, because a decal's
    // key is its colour and a shade sliding with the roof would mint a texture a frame.
    const decFace = (pts, out, col) => {
      if (pts.length < 3) return;
      const [ox, oy, oz] = worldDir(out), ol = Math.hypot(ox, oy, oz) || 1;
      const k = clamp(0.64 + 0.28 * oz / ol - 0.14 * (ox + oy) / ol, 0.32, 1.12) * (1 - 0.5 * dn);
      const q = (c) => Math.min(252, Math.round(clamp(c * k, 0, 255) / 6) * 6);
      emitDecoFill(ctx, cam, pts.map(([u, v, z]) => B3(u, v, z)), `rgb(${q(col[0])},${q(col[1])},${q(col[2])})`, alpha, 0, 'moving', true);
    };
    // A vertical face, drawn by the tile its plane runs through and cut along its run.
    const vface = (pts, out, col, lit, opts) => {
      if (flatsDropped()) return;
      const c =out[1] ? (inRow(pts[0][1]) ? clip3(pts, X0, X1, -9, 9) : null) : (inCol(pts[0][0]) ? clip3(pts, -9, 9, Y0, Y1) : null);
      if (!c || c.length < 3) return;
      if (lit) litFace(c, out, col, lit, opts); else face(c, out, col, opts);
    };
    // The bowl's faces, by the face's outward normal `n`: `t` runs along the face, `d` outward from
    // its plane at OUT (negative is into the wall).
    const SPT = (n, t, d, z) => (n[1] ? [t, n[1] * (OUT + d), z] : [n[0] * (OUT + d), t, z]);
    const sideBox = (n, t0, t1, d0, d1, z0, z1, p, roof, s) => {
      const a = n[1] || n[0], w0 = a * (OUT + d0), w1 = a * (OUT + d1), lo = Math.min(w0, w1), hi = Math.max(w0, w1);
      if (n[1]) box(t0, t1, lo, hi, z0, z1, p, roof, s); else box(lo, hi, t0, t1, z0, z1, p, roof, s);
    };
    // ⚠ ASKED BEFORE THE POINTS ARE BUILT. All 25 tiles run every face of every side, and building
    // four points to throw them away was most of what the park allocated a frame (perf/alloc).
    const onFace = (n, d) => (n[1] ? inRow(n[1] * (OUT + d)) : inCol(n[0] * (OUT + d)));
    const sideFace = (n, t0, t1, d, z0, z1, col, lit, opts) => !flatsDropped() && onFace(n, d) &&
      vface([SPT(n, t0, d, z1), SPT(n, t1, d, z1), SPT(n, t1, d, z0), SPT(n, t0, d, z0)], [n[0], n[1], 0], col, lit, opts);
    const facing = (nu, nv, pu, pv) => {
      const [ax, ay] = P(pu, pv), [bx, by] = P(pu + nu, pv + nv);
      return (bx - ax) * ((cam.ex || 0) - ax) + (by - ay) * ((cam.ey || 0) - ay) > 0;
    };

    // 1) THE GROUND: the infield's dirt, the grass, the warning track to the wall, and the foul ground
    //    out to the stands. Lit and open to the sky, the field is the brightest ground in the estate.
    // ⚠ ONE LAYER, AND NOTHING IN IT OVERLAPS. The 2-D painter orders flats by their mean depth, so a
    // flat laid over another one is drawn under it whenever its centre is the further of the two: a
    // concrete apron under the whole park came out as a dark tile across the outfield. So the field
    // is cut into pieces that meet edge to edge, each at the same height, and what sits on it (the
    // bags, home plate, the mound and the foul lines) is low mass, which both renderers sort by depth.
    // ⚠ AND EVERY FLAT IS CONVEX. The painter fans a polygon out from its first point, and a clipped
    // L or fan isn't star-shaped from wherever the clip leaves that point, so the field is laid as
    // wedges and rings from home plate, and rectangles, each clipped to the tile.
    const glow = st.towerK * dn;
    const grass = mixRgb(mixRgb(GRASS_DAY, GRASS_DARK, dn), GRASS_LIT, glow);
    const dirt = mixRgb(mixRgb(DIRT_DAY, DIRT_DARK, dn), DIRT_LIT, glow);
    const track = mixRgb(mixRgb(TRACK_DAY, DIRT_DARK, dn), DIRT_LIT, glow * 0.8);
    const GZ = 0.002, RG = WALL_R - TRACK, EDGE = STAND - 0.06;
    const rect = (u0, u1, v0, v1, z, col, opts) => flat([[u0, v0], [u1, v0], [u1, v1], [u0, v1]], z, col, opts);
    const fan = (c, r, a0, a1, z, col, n, opts) => {
      if (flatsDropped()) return;
      const pts = arcPts(c, r, a0, a1, n);
      for (let i = 0; i < n; i++) flat([c, pts[i], pts[i + 1]], z, col, opts);
    };
    const ring = (r0, r1, n, col) => {
      if (flatsDropped()) return;
      const a =arcPts(HP, r0, FAIR[0], FAIR[1], n), b = arcPts(HP, r1, FAIR[0], FAIR[1], n);
      for (let i = 0; i < n; i++) flat([a[i], b[i], b[i + 1], a[i + 1]], GZ, col);
    };
    fan(HP, DIRT_R, FAIR[0], FAIR[1], GZ, dirt, 12);
    ring(DIRT_R, RG, 24, grass);
    ring(RG, WALL_R, 24, track);
    // foul ground up the first-base line (east of it) and down the third (south of it)
    rect(HP[0], EDGE, HP[1] - RG, HP[1], GZ, grass);
    rect(HP[0], EDGE, HP[1] - WALL_R, HP[1] - RG, GZ, track);
    rect(EDGE, STAND, HP[1] - WALL_R, HP[1], GZ, track);
    rect(HP[0] - RG, HP[0], HP[1], EDGE, GZ, grass);
    rect(HP[0] - WALL_R, HP[0] - RG, HP[1], EDGE, GZ, track);
    rect(HP[0] - WALL_R, HP[0], EDGE, STAND, GZ, track);
    rect(HP[0], STAND, HP[1], STAND, GZ, dirt);
    // The bags and the plate are real, if low: the field tile's only mass is second base, and a tile
    // that captures no mass at all is a building with no building to shapes:smoke.
    for (const b of [[HP[0], HP[1] - BASE], [HP[0] - BASE, HP[1] - BASE], [HP[0] - BASE, HP[1]], HP]) box(b[0] - 0.016, b[0] + 0.016, b[1] - 0.016, b[1] + 0.016, 0, 0.012, CONC, true, 5);
    if (inTile(...MOUND)) {
      const [mx, my] = P(...MOUND), mud = rgb(cl255(dirt));
      drum(ctx, cam, mx, my, 0, 0.012, 0.055, 0.035, 10, alpha, () => mud, mud, GRANITE);
    }
    box(HP[0] - WALL_R, HP[0], HP[1] - 0.004, HP[1] + 0.004, 0, 0.006, CONC, true, 6);
    box(HP[0] - 0.004, HP[0] + 0.004, HP[1] - WALL_R, HP[1], 0, 0.006, CONC, true, 7);

    // 2) THE OUTFIELD WALL and the two foul poles.
    arc(WALL_R + 0.012, FAIR[0], FAIR[1], 0.024, 0, 0.055, GRANITE, true, 100);
    for (const p of [[HP[0] - WALL_R - 0.01, HP[1]], [HP[0], HP[1] - WALL_R - 0.01]]) {
      if (!inTile(...p)) continue;
      const [px, py] = P(...p);
      drum(ctx, cam, px, py, 0, 0.28, 0.006, 0.006, 6, alpha, () => rgb([214 * dusk, 186 * dusk, 40 * dusk]), 'rgb(120,104,24)', STEEL);
    }

    // 3) THE GRANDSTAND: an L along Sorrel Way and the east side, raked in three tiers to the bowl
    //    wall, stepping down toward both corners. Inside the wall now, so it has no back of its own.
    const tiers = [[STAND, 1.20, 0.055], [1.20, 1.31, 0.11], [1.31, BACK, 0.17]];
    box(STAND, BACK, STAND, BACK, 0, 0.17, CONC, true, 34);   // the corner behind home, under the gate
    for (const [sd, a0, a1] of [['s', -BACK, STAND], ['e', -BACK, STAND]]) {
      for (const [lo, hi, low] of [[a0, LOW, true], [LOW, a1, false]]) {
        const k = low ? 0.62 : 1;
        tiers.forEach(([t0, t1, z], i) => {
          if (sd === 's') box(lo, hi, t0, t1, 0, z * k, CONC, true, 10 + i);
          else box(t0, t1, lo, hi, 0, z * k, CONC, true, 20 + i);
          const zt = z * k + 0.004, seat = SEAT.map((c) => c * dusk);
          if (sd === 's') flat([[lo, t0 + 0.01], [hi, t0 + 0.01], [hi, t1 - 0.012], [lo, t1 - 0.012]], zt, seat, ON_TOP);
          else flat([[t0 + 0.01, lo], [t1 - 0.012, lo], [t1 - 0.012, hi], [t0 + 0.01, hi]], zt, seat, ON_TOP);
        });
      }
    }
    // Section nine: a crater in the third-base seats, rope round it.
    fan([0.05, 1.27], 0.06, 0, 2 * Math.PI, 0.114, [26, 24, 22], 10, ON_TOP);

    // 4) THE OUTFIELD STANDS: rows round home from the back of the wall out to the bowl, each a step
    //    higher, each run cut where its row meets the bowl wall, in chords about 0.16 long with a seat
    //    flat on each.
    {
      const seat = SEAT.map((c) => c * dusk), lim = BACK - 0.005;
      const at = (r, t) => [HP[0] + r * Math.cos(t), HP[1] + r * Math.sin(t)];
      for (let k = 0; ; k++) {
        const r0 = OSTAND.r0 + k * OSTAND.row, r1 = r0 + OSTAND.row, rm = (r0 + r1) / 2;
        if (rm > Math.hypot(HP[0] + lim, HP[1] + lim)) break;
        const z = OSTAND.z0 + k * OSTAND.rise;
        // the row's run inside the bowl: u and v both >= -lim at its middle radius
        const off = Math.acos(Math.min(1, (HP[0] + lim) / rm)), a0 = Math.PI + off, a1 = 1.5 * Math.PI - off;
        if (a1 <= a0) continue;
        const n = Math.max(1, Math.ceil((a1 - a0) * rm / 0.16));
        for (let q = 0; q < n; q++) {
          const p0 = a0 + (a1 - a0) * q / n, p1 = a0 + (a1 - a0) * (q + 1) / n;
          segCut(at(rm, p0), at(rm, p1), OSTAND.row, 0, z, CONC, true, 50 + k);
          flat([at(r0 + 0.008, p0), at(r1 - 0.01, p0), at(r1 - 0.01, p1), at(r0 + 0.008, p1)], z + 0.004, seat, ON_TOP);
        }
      }
    }

    // 5) THE SCOREBOARD past centre field, on two legs, square to home plate.
    {
      const s = SCOREBOARD, a = Math.atan2(HP[1] - s.v, HP[0] - s.u) + Math.PI / 2;
      const ea = [s.u - Math.cos(a) * s.w / 2, s.v - Math.sin(a) * s.w / 2], eb = [s.u + Math.cos(a) * s.w / 2, s.v + Math.sin(a) * s.w / 2];
      seg(ea, eb, 0.03, s.z0, s.z1, GRANITE, true, 60);
      if (inTile(s.u, s.v)) {
        for (const t of [-0.32, 0.32]) {
          const [lx, ly] = P(s.u + Math.cos(a) * s.w * t, s.v + Math.sin(a) * s.w * t);
          drum(ctx, cam, lx, ly, 0, s.z0, 0.01, 0.01, 6, alpha, () => rgb([70 * dusk, 74 * dusk, 78 * dusk]), 'rgb(40,42,44)', STEEL);
        }
        // its face toward the field: the line score's lamps, lit on a game night
        const nu = Math.cos(a - Math.PI / 2), nv = Math.sin(a - Math.PI / 2), off = 0.017;
        const pts = [[ea[0] + nu * off, ea[1] + nv * off, s.z1 - 0.012], [eb[0] + nu * off, eb[1] + nv * off, s.z1 - 0.012], [eb[0] + nu * off, eb[1] + nv * off, s.z0 + 0.012], [ea[0] + nu * off, ea[1] + nv * off, s.z0 + 0.012]];
        face(pts, [nu, nv, 0], st.game ? mixRgb([30, 34, 30], [250, 214, 120], 0.35 + 0.4 * dn) : [24, 26, 26]);
        if (st.game && dn > 0.05) pool(ctx, cam, ...P(s.u + nu * 0.06, s.v + nv * 0.06), (s.z0 + s.z1) / 2, '250,214,120', 14, alpha * 0.35 * dn);
      }
    }

    // 6) THE BOWL WALL, all four sides: a granite plinth, the limestone wall, a frieze course, the
    //    clerestory glass set back behind the fins, and the cornice flashed in copper. The north and
    //    south faces run to the corners and the east and west ones stop inside them, so no two faces
    //    lie in one plane.
    const winK = dn * (0.5 + 0.3 * st.game);   // the concourse is lit every night
    const winCol = mixRgb(mixRgb([46, 56, 64], [24, 28, 34], dn), WARM, winK);
    const clerCol = mixRgb(mixRgb([52, 64, 74], GLASS_DARK, dn), GLOW, dn * (0.3 + 0.7 * st.domeK));
    const frameCol = BRONZE_RGB.map((c) => c * dusk), giltCol = GILT.map((c) => c * (1 - 0.35 * dn));
    // the sconces come on from dusk and are full by the time the concourse is
    const lampK = clamp((dn - 0.05) / 0.25, 0, 1), opal = mixRgb(OPAL_DAY.map((c) => c * dusk), OPAL_LIT, lampK);
    const nameText = ((name || '').trim() || 'Charles B. Hughson Coliseum').toUpperCase();
    // Cut letters, the reverse of `embossText`: the V in shadow, its upper wall darker still and its
    // lower lip catching the light, drawn as three copies, the dark one up and left of the letter,
    // the pale one down and right, and the cut over both. Each word is baked cropped to its ink and
    // the line laid out from the bakes' widths, so every word is drawn whole by the tile its middle
    // is on and the line still reads as one.
    // ⚠ THE BAKE DECIDES THE LAYOUT. A word's width is its canvas's aspect at the line's height, so
    // the line moves once when Limelight loads and the cache is cleared, and never after.
    const cutK = Math.round((1 - 0.6 * dn) * 8) / 8;
    const cutCol = rgb([92, 80, 63].map((c) => c * cutK)), lipCol = rgb([232, 222, 200].map((c) => c * cutK));
    const deepCol = rgb([40, 34, 27].map((c) => c * cutK));
    const inscribe = (n, t0, t1) => {
      const words = nameText.split(/\s+/), bake = (w, col, lit = 0) => bakeSignText(w, col, lit, false, true, true, { font: 'deco' });
      const cuts = words.map((w) => bake(w, cutCol));
      if (cuts.some((c) => !c || !(c.width > 0) || !(c.height > 0))) return;
      const asp = cuts.map((c) => c.width / c.height), A = asp.reduce((a, b) => a + b, 0);
      const hz = Math.min((BAND.z1 - BAND.z0) * 1.15, (t1 - t0) * SH / A / ZK);   // the line's height, in z
      const za = (BAND.z0 + BAND.z1 - hz) / 2, zb = za + hz, r = n[1];      // r: east is the reader's right on Sorrel Way, left from the boulevard
      const tc = (t0 + t1) / 2;
      let at = -hz * ZK * A / 2 / SH;   // along the face, in park units
      words.forEach((w, i) => {
        const wl = hz * ZK * asp[i] / SH, ta = tc + r * at, tb = tc + r * (at + wl);
        at += wl;
        if (!inTile((ta + tb) / 2, n[1] * (OUT - 0.01))) return;
        const quad = (ox, oz, dd, g = 0, gz = g) => [[ta - r * g, zb + gz], [tb + r * g, zb + gz], [tb + r * g, za - gz], [ta - r * g, za - gz]]
          .map(([t, z]) => B3(...SPT(n, t + r * ox, BAND.d + dd, z + oz)));
        const lay = (tex, q, a) => { if (tex) emitSurfaceTextAt(ctx, cam, q, tex, a); };
        // BACKLIT AFTER DARK, as halo-lit letters are: a warm light on the band behind the name, so
        // each letter stands dark on a glow and its edges catch it. The word lit (baked at night 1,
        // so it's one texture and the bloom finds it) is laid wide and faint for the spill, then
        // eight times nudged out round itself for the rim, all under the cut. By day nothing here
        // draws, and the band is as it was.
        // ⚠ THE RIM IS COPIES, NOT ONE COPY GROWN. Grown, the word only spread at its two ends and
        // at its top and bottom, so the first wash lit the line and not the letters.
        // ⚠ `_lit` IS THE POWER. A park with its feed off bakes the word as paint (powerNight), and
        // a dark building has no light behind its band.
        if (dn > 0.05) {
          const halo = bake(w, HALO, 1);
          if (halo && halo._lit) {
            const rz = hz * HALO_RIM, rt = rz * ZK / SH;   // the same width along the face as up it
            lay(halo, quad(0, 0, 0.0003, rt * 2.5, rz * 0.8), alpha * 0.16 * dn);
            for (const [a, b] of RIM8) lay(halo, quad(a * rt, b * rz, 0.0005), alpha * 0.5 * dn);
          }
          const [pu, pv] = SPT(n, (ta + tb) / 2, BAND.d + 0.006, 0);
          pool(ctx, cam, ...P(pu, pv), (za + zb) / 2, '255,206,140', clamp(wl * 40, 8, 22), alpha * 0.18 * dn, { add: true });
        }
        // The cut's shadow up and left fades out after dark, or it would eat the rim on that side.
        lay(bake(w, deepCol), quad(-0.0011, 0.0010, 0.0008), alpha * 0.9 * (1 - 0.8 * dn));
        lay(bake(w, lipCol), quad(0.0014, -0.0013, 0.0014), alpha * 0.85 * (1 - 0.6 * dn));
        lay(cuts[i], quad(0, 0, 0.0022), alpha);
      });
    };
    SIDES.forEach((n, k) => {
      // a tile the face doesn't reach draws none of it: everything below stands within this of the face
      if (!onFace(n, -0.07) && !onFace(n, 0) && !onFace(n, 0.03)) return;
      const ns = !!n[1], run = ns ? OUT + 0.01 : BACK;   // north and south take the corners
      const s = 200 + k * 10;
      sideBox(n, -run, run, -0.07, 0.008, 0, Z.plinth, GRANITE, true, s);
      sideBox(n, -run, run, -0.07, 0.006, Z.wall, Z.frieze, TRIM, true, s + 2);   // ⚠ LIDDED: it stands proud of the clerestory set in over it (lidless)
      sideBox(n, -run, run, -0.07, -0.018, Z.frieze, Z.cler, STONE, false, s + 3);
      sideBox(n, -run, run, -0.07, 0.01, Z.cler, Z.corn, ledge, true, s + 4);
      // ⚠ NOT ACROSS A GATE. Each gate's frontispiece stands in front of this face, and a fin, a
      // window or the clerestory behind it would show through it in the 2-D painter.
      const sg = n[0] ? SIDE_GATES.find((g) => g.side === n[0]) : null;
      const gate = (t) => (n[1] === 1 && t > GATE.u - GATE.hw - 0.04 && t < GATE.u + GATE.hw + 0.04)
        || (n[1] === -1 && t > BGATE.u - BGATE.hw - 0.04 && t < BGATE.u + BGATE.hw + 0.04)
        || (!!sg && t > sg.v - sg.hw - 0.04 && t < sg.v + sg.hw + 0.04);
      const gs = n[1] === 1 ? GATE : n[1] === -1 ? BGATE : null;
      const span = gs ? [gs.u - gs.hw, gs.u + gs.hw] : sg ? [sg.v - sg.hw, sg.v + sg.hw] : null;
      const clerRuns = span ? [[-run + 0.01, span[0]], [span[1], run - 0.01]] : [[-run + 0.01, run - 0.01]];
      for (const [t0, t1] of clerRuns) sideFace(n, t0, t1, -0.016, Z.frieze + 0.004, Z.cler - 0.004, clerCol);
      // The name band on Sorrel Way and the boulevard: the longest clear run of the face, between its
      // gate and the far corner tower (bandRun). The fins stop under it and carry on over it.
      const bnd = gs ? bandRun(gs) : null;
      const inBand = (t) => !!bnd && t > bnd[0] && t < bnd[1];
      if (bnd) sideBox(n, bnd[0], bnd[1], -0.01, BAND.d, BAND.z0, BAND.z1, TRIM, true, s + 5);
      // The wall. On the outfield faces, the boulevard and the west, every bay's window is an opening
      // through it, as on TV, so the city shows through from the field; the pieces round them are
      // kept per face, because all 25 tiles run this every frame (perf/alloc). A course under the
      // sills is lidded: its top is the sill, and it shows through the opening.
      const W = n[1] === -1 || n[0] === -1 ? WIN_OPEN : WIN, sun = W === WIN ? SUNBURST : SUNBURST_OPEN, cut = W === WIN_OPEN;
      if (!cut) sideBox(n, -run, run, -0.07, 0, Z.plinth, Z.wall, STONE, false, s + 1);
      else if (!massDropped()) {
        const pieces = WALL_PIECES[k] ??= wallRects(run, BAYS.filter((tc) => !gate(tc)).map((tc) => [tc - W.hw, tc + W.hw, W.z0, inBand(tc) ? W.band : W.z1]), Z.plinth, Z.wall);
        pieces.forEach(([a, b, za, zb], i) => sideBox(n, a, b, -0.07, 0, za, zb, STONE, zb <= W.z0 + 1e-9, s + 100 + i));
      }
      // A face on the wall's inside, turned to the field. Each window has its bars on both sides.
      const INNER = -0.0745;
      const inFace = (t0, t1, z0, z1, col) => !flatsDropped() && onFace(n, INNER) &&
        vface([SPT(n, t0, INNER, z1), SPT(n, t1, INNER, z1), SPT(n, t1, INNER, z0), SPT(n, t0, INNER, z0)], [-n[0], -n[1], 0], col);
      // The fins: marble-pale, standing through the frieze and the clerestory to break the cornice,
      // each with a stepped cap. The deco vertical, and the frame the windows sit in.
      FIN_AT.forEach((t, j) => {
        if (gate(t)) return;
        if (inBand(t)) {
          sideBox(n, t - 0.011, t + 0.011, -0.01, 0.022, Z.plinth, BAND.z0, FINC, true, s + 20 + j);
          sideBox(n, t - 0.011, t + 0.011, -0.01, 0.022, BAND.z1, 0.49, FINC, true, s + 60 + j);
        } else sideBox(n, t - 0.011, t + 0.011, -0.01, 0.022, Z.plinth, 0.49, FINC, true, s + 20 + j);
        sideBox(n, t - 0.007, t + 0.007, -0.01, 0.017, 0.49, 0.512, TRIM, true, s + 40 + j);
      });
      // THE SCONCES, one on the front of each fin clear of a gate, just over the plinth: a bronze
      // plate stepped up in gilt at its head, a bracket under the lantern with a gilt drop, and an
      // opal shade in three panes under a bronze cap. Drawn by the tile the fin is on.
      // ⚠ EVERY FACE AT EVERY HOUR: the night mesh is paired to the day one face for face, so the
      // shade is opal glass by day and lit after dark, and only the glows come and go. NEAR is true
      // in a mesh capture, so the mesh always has them; GLASS 1 drops them past the near tier, where
      // a lantern is under a pixel.
      if (onFace(n, SCONCE.glass)) {
        const S = SCONCE, P0 = S.plate, own = (t) => (n[1] ? inCol(t) : inRow(t));
        const dir = (vt, vd, vz = 0) => (n[1] ? [vt, n[1] * vd, vz] : [n[0] * vd, vt, vz]);
        FIN_AT.forEach((tf) => {
          if (gate(tf) || !own(tf)) return;
          const at = (t, d, z) => SPT(n, tf + t, d, z);
          if (NEAR && !flatsDropped()) {
            const rectF = (t0, t1, d, z0, z1, col) => face([at(t0, d, z1), at(t1, d, z1), at(t1, d, z0), at(t0, d, z0)], dir(0, 1), col);
            const deck = (z, d1, out) => face([at(-S.hw - 0.0005, P0, z), at(S.hw + 0.0005, P0, z), at(S.fw + 0.0004, d1, z), at(-S.fw - 0.0004, d1, z)], [0, 0, out], frameCol);
            rectF(-0.0095, 0.0095, P0, 0.050, 0.100, frameCol);                     // the plate
            rectF(-0.0065, 0.0065, P0, 0.100, 0.104, giltCol);                      // its stepped head
            rectF(-0.003, 0.003, P0, 0.104, 0.108, giltCol);
            for (const sg of [-1, 1]) {                                               // the shade's two side panes
              const a = sg * S.hw, b = sg * S.fw;
              face([at(a, P0 + 0.0002, S.z1), at(b, S.glass, S.z1), at(b, S.glass, S.z0), at(a, P0 + 0.0002, S.z0)], dir(sg * (S.glass - P0), S.hw - S.fw), opal);
            }
            rectF(-S.fw, S.fw, S.glass, S.z0, S.z1, opal);                            // and its front
            deck(S.z1 + 0.005, S.glass + 0.0004, 1);                                  // the cap
            rectF(-S.fw - 0.0004, S.fw + 0.0004, S.glass + 0.0004, S.z1, S.z1 + 0.005, frameCol);
            deck(S.z0 - 0.004, S.glass + 0.0004, -1);                                 // the bracket
            rectF(-S.fw - 0.0004, S.fw + 0.0004, S.glass + 0.0004, S.z0 - 0.004, S.z0, frameCol);
            rectF(-0.0022, 0.0022, P0 + 0.0036, S.z0 - 0.011, S.z0 - 0.004, giltCol); // the drop
          }
          // After dark: the lantern's own glow, and near to, the light it throws up and down its fin
          // and across the windows either side.
          if (lampK > 0) {
            const g = at(0, S.glass + 0.003, 0), w = at(0, P0 + 0.0012, 0);
            pool(ctx, cam, ...P(g[0], g[1]), (S.z0 + S.z1) / 2, '255,220,160', 6, alpha * 0.7 * lampK);
            if (NEAR) pool(ctx, cam, ...P(w[0], w[1]), S.z1 - 0.004, '255,206,140', 12, alpha * 0.3 * lampK);
          }
        });
      }
      // Between each pair of fins a tall window onto the concourse in a bronze frame (glass/
      // coliseum-window.js): the middle light the tallest under a gilt sun, the lights outside it
      // stepping down toward the frame at bronze panels, and transoms across. On Sorrel Way and the
      // east it's three lights under a bronze spandrel with a gilt chevron; on the outfield faces,
      // the boulevard and the west, it's the bigger window, five lights from a lower sill up through
      // where the spandrel would be. Under the band a window stops short of it, square-headed, with
      // no sun and no spandrel. The broadcast cuts the outfield faces' windows through the wall; on
      // the map the outfield stands are banked against its inside.
      for (let j = 0; j + 1 < FIN_AT.length; j++) {
        const tc = (FIN_AT[j] + FIN_AT[j + 1]) / 2;
        if (gate(tc)) {
          // a gate stands in front of this bay and hides it from the street, and the field still sees it
          inFace(tc - W.frame, tc + W.frame, W.frameZ[0], W.frameZ[1], frameCol);
          inFace(tc - W.hw, tc + W.hw, W.z0, W.z1, winCol);
          continue;
        }
        // ⚠ A FEW THOUSANDTHS PROUD, NOT A HAIR. These are mesh on GLASS 2, depth-tested against the
        // wall they're on, and a frame a thousandth off its wall shimmers through it at range.
        const banded = inBand(tc), top = banded ? W.band : W.z1, fz = banded ? W.bandFrame : W.frameZ[1];
        // the frame: whole behind solid glass, and round the opening on a cut face, on both sides
        for (const put of cut ? [(a, b, c, d) => sideFace(n, a, b, 0.003, c, d, frameCol), (a, b, c, d) => inFace(a, b, c, d, frameCol)] : [(a, b, c, d) => sideFace(n, a, b, 0.003, c, d, frameCol)]) {
          if (!cut) { put(tc - W.frame, tc + W.frame, W.frameZ[0], fz); continue; }
          put(tc - W.frame, tc - W.hw, W.frameZ[0], fz); put(tc + W.hw, tc + W.frame, W.frameZ[0], fz);
          put(tc - W.hw, tc + W.hw, W.frameZ[0], W.z0); put(tc - W.hw, tc + W.hw, top, fz);
        }
        if (!cut) {
          sideFace(n, tc - W.hw, tc + W.hw, 0.0042, W.z0, top, winCol);
          inFace(tc - W.frame, tc + W.frame, W.frameZ[0], fz, frameCol);
          inFace(tc - W.hw, tc + W.hw, W.z0, top, winCol);
          // plate glass over the dark concourse, on both sides of the wall: film on GLASS 2's live
          // pass, so it carries the sky, the city and the sun (gl/solids.js, a pane). The backing
          // behind it is the concourse, and the pane is what makes it read as a window.
          for (const d of [0.0047, INNER - 0.0007]) if (onFace(n, d)) {
            const pane = clip3([SPT(n, tc - W.hw, d, top), SPT(n, tc + W.hw, d, top), SPT(n, tc + W.hw, d, W.z0), SPT(n, tc - W.hw, d, W.z0)], X0, X1, Y0, Y1);
            if (pane && pane.length >= 3) emitPane(cam, pane.map(([u, v, z]) => B3(u, v, z)), PANE_TINT, 0.22);
          }
        }
        // the lamp strip in the opening's head, what lights the concourse behind it after dark
        else if (!flatsDropped() && onFace(n, -0.03)) face(clip3([SPT(n, tc - W.hw, -0.07, top - 0.001), SPT(n, tc + W.hw, -0.07, top - 0.001), SPT(n, tc + W.hw, 0, top - 0.001), SPT(n, tc - W.hw, 0, top - 0.001)], X0, X1, Y0, Y1), [0, 0, -1], winCol);
        // the glass in a cut opening: film on GLASS 2's live pass (emitPane), so the city still shows
        // through it and the pane carries the sky, a Fresnel edge and a ripple. Without it the opening
        // read as a hole in the wall. Nothing on GLASS 1 or in the mesh.
        if (cut && onFace(n, -0.002)) {
          const pane = clip3([SPT(n, tc - W.hw, -0.002, top), SPT(n, tc + W.hw, -0.002, top), SPT(n, tc + W.hw, -0.002, W.z0), SPT(n, tc - W.hw, -0.002, W.z0)], X0, X1, Y0, Y1);
          if (pane && pane.length >= 3) emitPane(cam, pane.map(([u, v, z]) => B3(u, v, z)), PANE_TINT, 0.16);
        }
        for (const m of W.mulls) for (const sg of [-1, 1]) { sideFace(n, tc + sg * m - W.bar, tc + sg * m + W.bar, 0.0054, W.z0, top, frameCol); inFace(tc + sg * m - W.bar, tc + sg * m + W.bar, W.z0, top, frameCol); }
        for (const z of W.transoms) { sideFace(n, tc - W.hw, tc + W.hw, 0.0054, z - W.bar, z + W.bar, frameCol); inFace(tc - W.hw, tc + W.hw, z - W.bar, z + W.bar, frameCol); }
        if (banded) continue;
        for (const [t0, t1, z0, z1] of headPanels(W)) for (const sg of [-1, 1]) {
          sideFace(n, tc + Math.min(sg * t0, sg * t1), tc + Math.max(sg * t0, sg * t1), 0.0054, z0, z1, frameCol);
          inFace(tc + Math.min(sg * t0, sg * t1), tc + Math.max(sg * t0, sg * t1), z0, z1, frameCol);
        }
        for (const poly of sun) {
          vface(poly.map(([t, z]) => SPT(n, tc + t, 0.006, z)), [n[0], n[1], 0], giltCol);
          if (onFace(n, -0.0755)) vface(poly.map(([t, z]) => SPT(n, tc + t, -0.0755, z)), [-n[0], -n[1], 0], giltCol);
        }
        if (!W.spandrel) continue;
        sideFace(n, tc - 0.074, tc + 0.074, 0.0042, 0.296, 0.328, frameCol);
        for (const sg of [-1, 1]) {
          const a = SPT(n, tc + sg * 0.034, 0.0054, 0.300), b = SPT(n, tc, 0.0054, 0.319);
          const a2 = SPT(n, tc + sg * 0.034, 0.0054, 0.306), b2 = SPT(n, tc, 0.0054, 0.325);
          vface([b2, a2, a, b], [n[0], n[1], 0], giltCol);
        }
      }
      // THE NAME, CUT INTO THE BAND in one line, read from the street the face is on.
      if (bnd && facing(0, n[1], (bnd[0] + bnd[1]) / 2, n[1] * OUT)) inscribe(n, bnd[0] + 0.05, bnd[1] - 0.05);
    });
    // The decks over the east and west concourse, roofed in copper, under the dome's girders, with
    // columns under their inner edge.
    for (const su of [1, -1]) {
      const lo = (a, b) => (su > 0 ? [a, b] : [-b, -a]);
      box(...lo(DECK, BACK), -BACK, BACK, Z.cler, Z.corn, ledge, true, 260 + su);
      for (let j = 0; j < 7; j++) {
        // ⚠ AT 1.18, NOT AT THE DECK'S EDGE. On the west side a column at the edge stood on the
        // warning track by the left-field pole; here every one is behind the outfield wall or in the
        // first-base stands.
        const v = -1.26 + j * 0.42, u = su * 1.18;
        box(u - 0.009, u + 0.009, v - 0.009, v + 0.009, 0.0, Z.cler, COLUMN, false, 270 + j);
        // a floodlamp under the deck's edge, turned to the field
        vface([[su * (DECK - 0.002), v - 0.03, 0.425], [su * (DECK - 0.002), v + 0.03, 0.425], [su * (DECK - 0.002), v + 0.03, 0.405], [su * (DECK - 0.002), v - 0.03, 0.405]],
          [-su, 0, 0], mixRgb(LAMP_OFF, LAMP_ON, st.towerK > 0.01 ? 0.35 + 0.65 * st.towerK : 0));
      }
    }
    // 7) THE FOUR TOWERS, one at each corner: pylons rising past the girders, a fluted limestone shaft,
    //    two setbacks, a bronze lamp house, a stepped crown, a finial and a flag. With the dome shut
    //    they're the four points it sits between. The field's light is on the poles (7b), not here.
    for (const [su, sv] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const tu = su * TOWER.at, tv = sv * TOWER.at, T = TOWER;
      if (!inTile(tu, tv)) continue;
      const sq = (r, z0, z1, p, roof, s) => box(tu - r, tu + r, tv - r, tv + r, z0, z1, p, roof, 300 + s);
      sq(T.r0 + 0.006, 0, Z.plinth, GRANITE, true, 0);
      sq(T.r0, Z.plinth, T.z0, STONE, false, 1);
      sq(T.r0 + 0.006, T.z0, T.z0 + 0.016, ledge, true, 2);
      sq(T.r1, T.z0 + 0.016, T.z1, STONE, false, 3);
      sq(T.r1 + 0.005, T.z1, T.z1 + 0.012, ledge, true, 4);
      sq(T.r2, T.z1 + 0.012, T.z2, BRONZE, false, 5);
      sq(T.r2 + 0.004, T.z2, T.z2 + 0.014, ledge, true, 6);
      sq(T.r3, T.z2 + 0.014, T.z3, TRIM, true, 7);
      // Three fins on each outer face, the middle one carried up the first setback, and between them
      // a lit slit and a gilt chevron near the top of the shaft.
      for (const [nu, nv] of [[su, 0], [0, sv]]) {
        const fu = (o) => (nu ? tu + nu * T.r0 : tu + o), fv = (o) => (nv ? tv + nv * T.r0 : tv + o);
        [-0.055, 0, 0.055].forEach((o, j) => {
          const hu = nu ? 0.012 : 0.008, hv = nv ? 0.012 : 0.008, top = o ? T.z0 : T.z1 - 0.02;
          box(fu(o) - hu, fu(o) + hu, fv(o) - hv, fv(o) + hv, Z.plinth + 0.02, top, FINC, true, 320 + j + (nu ? 0 : 3));
        });
        for (const o of [-0.0275, 0.0275]) {
          const u = fu(o) + nu * 0.004, v = fv(o) + nv * 0.004, w = 0.0065;
          const at = (a, z) => (nu ? [u, v + a, z] : [u + a, v, z]);
          vface([at(-w, 0.52), at(w, 0.52), at(w, 0.20), at(-w, 0.20)], [nu, nv, 0], winCol);
          for (const sg of [-1, 1]) vface([at(0, 0.585), at(sg * 0.018, 0.565), at(sg * 0.018, 0.557), at(0, 0.577)], [nu, nv, 0], giltCol);   // a gilt chevron over it
        }
      }
      const [tx, ty] = P(tu, tv);
      drum(ctx, cam, tx, ty, T.z3, T.z3 + 0.07, 0.014, 0.004, 8, alpha, () => rgb(BRONZE_RGB.map((c) => c * dusk)), rgb(BRONZE_RGB.map((c) => c * dusk)), BRONZE);
      if (dn > 0.3) blink(ctx, cam, tx, ty, T.z3 + 0.08, '255,60,40', now, seed + su * 3 + sv, alpha, 1.6);
      // A flag on the crown's outer corner, clear of the finial. ⚠ windFlag TAKES WORLD HEIGHTS, so
      // its z is scaled here: the main gate's flag was passed block heights and stood inside the setback.
      { const [fx, fy] = P(tu + su * 0.03, tv + sv * 0.03); windFlag(ctx, cam, fx, fy, T.z3 * ZK, (T.z3 + 0.15) * ZK, 0.07 * SH, STEEL, alpha, night, now, seed + 11 + su * 3 + sv); }
    }
    // 7b) THE LIGHT POLES, a ballpark's own: a steel mast on each deck's roof behind the girder, a
    //     catwalk at its head and a bank of floods over it turned to the field, burning with the roof
    //     open. ⚠ THE GLOW SITS ON THE BANK'S FACE. A pool out over the field, or one under the deck
    //     behind the wall, was drawn over the bowl from the street: lights hanging in the air.
    {
      const K = POLES.bank, r = POLES.r;
      const lampCol = mixRgb(LAMP_OFF, LAMP_ON, st.towerK > 0.01 ? 0.35 + 0.65 * st.towerK : 0);
      for (const su of [1, -1]) POLES.vs.forEach((pv, j) => {
        const pu = su * POLES.u;
        if (!inTile(pu, pv)) return;
        const f = pu - su * (r + K.d);   // the lamps' face, the field side of the mast
        const span = (a, b) => [Math.min(a, b), Math.max(a, b)];
        box(pu - r, pu + r, pv - r, pv + r, Z.corn, K.z0, STEEL, false, 340 + j);
        // the bank's frame, from the lamps back past the mast, and the catwalk under its front
        box(...span(f, pu + su * r), pv - K.hw, pv + K.hw, K.z0, K.z1, STEEL, true, 350 + j);
        box(...span(f - su * 0.012, pu), pv - K.hw - 0.004, pv + K.hw + 0.004, K.z0 - 0.007, K.z0 - 0.003, STEEL, true, 360 + j);
        // the lamps, row on row, each a lens standing a hair off the frame
        const lu = f - su * 0.0015, cw = 2 * K.hw / K.cols, rh = (K.z1 - K.z0) / K.rows;
        for (let a = 0; a < K.rows; a++) for (let b = 0; b < K.cols; b++) {
          const v0 = pv - K.hw + b * cw + 0.002, v1 = v0 + cw - 0.004, z0 = K.z0 + a * rh + 0.002, z1 = z0 + rh - 0.004;
          vface([[lu, v0, z1], [lu, v1, z1], [lu, v1, z0], [lu, v0, z0]], [-su, 0, 0], lampCol);
        }
        if (st.towerK > 0.01) pool(ctx, cam, ...P(lu - su * 0.004, pv), (K.z0 + K.z1) / 2, '255,246,224', 14, alpha * (0.2 + 0.4 * st.towerK) * (0.4 + 0.6 * dn), { max: 60 });
      });
    }

    // ⚠ A GATE IS WIDER THAN ITS TILE. At true size each frontispiece spans three tiles, so the tile
    // its middle is on draws all of it: its clip is widened across the gate while (8) and (9) run, and
    // put back after. The tiles either side keep their wall behind it and leave the gate's span bare.
    const ownX = [X0, X1];
    const widen = (g) => { X0 = Math.min(ownX[0], g.u - g.hw - 0.12); X1 = Math.max(ownX[1], g.u + g.hw + 0.12); };
    if (inTile(GATE.u, OUT - 0.01)) widen(GATE);

    // 8) THE MAIN GATE on Sorrel Way: a stepped frontispiece between two Guardian pylons, a portal in
    //    three receding orders round bronze doors and a sunburst fanlight, a narrow grille gate
    //    either side, and over it GRANDSTAND in raised gilt on a bronze plate with a double gilt
    //    fillet, backlit after dark. A gilt sun rises from the setback over it, a baseball for its
    //    disc, under a stepped crown. The park's name is cut into the wall beside it (6).
    if (inTile(GATE.u, OUT - 0.01)) {
      const G = GATE, gu = G.u, gf = G.face, u0 = gu - G.hw, u1 = gu + G.hw;
      // ⚠ ABOVE THE ROOF'S SPRING, NOTHING STANDS BEHIND THE FAN. The fixed shell ends in its glass fan
      // just behind this face, over the whole gate, and comes down to SPR on the sill. Below SPR the
      // gate runs back to the bowl wall; above it every box starts in front of the fan (FV). Run back
      // to BACK, the setback and the crown stood inside the vault and showed through the glass.
      const FV = S_FAN.shut + S_FAN.len + 0.004;
      box(u0, u1, BACK, gf, Z.plinth, SPR, STONE, false, 400);
      box(u0, u1, FV, gf, SPR, G.top, STONE, false, 400);
      box(u0 - 0.005, u1 + 0.005, BACK, gf + 0.006, 0, Z.plinth, GRANITE, true, 401);
      box(u0, u1, FV, gf + 0.004, G.top, G.top + 0.012, ledge, true, 402);
      // the setback, between the pylons' inner faces
      const sb = G.hw - 2 * GUARD.hw;
      box(gu - sb, gu + sb, FV, gf - 0.002, G.top + 0.012, 0.60, STONE, false, 403);
      box(gu - sb, gu + sb, FV, gf + 0.001, 0.60, 0.61, ledge, true, 404);
      // its crown, stepped in three times like the Guardians' caps
      box(gu - 0.10, gu + 0.10, FV, gf - 0.002, 0.61, 0.628, ledge, true, 405);
      box(gu - 0.07, gu + 0.07, FV, gf - 0.002, 0.628, 0.644, ledge, true, 406);
      box(gu - 0.04, gu + 0.04, FV, gf - 0.002, 0.644, 0.656, ledge, true, 407);
      // THE GUARDIANS, after the Hope Memorial Bridge's in Cleveland: a pylon either side of the gate,
      // fluted below, and standing on a corbel halfway up it a helmeted figure in relief, robed to
      // the feet, square-shouldered, holding the game before him. The west one cradles a ball, the
      // east one rests on a bat held point-down like a sword. Stone, the ball and the bat gilt.
      // ⚠ THE RELIEF IS 0.013 DEEP AT MOST. The pylon's face is 0.006 off the frontispiece and the
      // tile ends 0.02 off it, at the edge of Sorrel Way, where `box` cuts everything off.
      const fluteCol = [96 * dusk, 84 * dusk, 66 * dusk], FIGC = [200, 184, 154];
      for (const [sg, pu] of [[-1, u0 + GUARD.hw], [1, u1 - GUARD.hw]]) {
        const ph = GUARD.hw, yF = gf + 0.006;
        box(pu - ph - 0.006, pu + ph + 0.006, BACK, gf + 0.010, 0, Z.plinth, GRANITE, true, 410);
        box(pu - ph, pu + ph, BACK, yF, Z.plinth, SPR, STONE, false, 411);
        box(pu - ph, pu + ph, FV, yF, SPR, GUARD.top, STONE, false, 411);
        box(pu - ph + 0.006, pu + ph - 0.006, FV, yF - 0.002, GUARD.top, GUARD.top + 0.012, ledge, true, 412);
        box(pu - ph + 0.017, pu + ph - 0.017, FV, yF - 0.006, GUARD.top + 0.012, GUARD.top + 0.026, ledge, true, 413);
        box(pu - ph + 0.029, pu + ph - 0.029, FV, yF - 0.010, GUARD.top + 0.026, GUARD.top + 0.038, ledge, true, 414);
        for (const o of [-0.03, 0, 0.03]) face([[pu + o - 0.002, yF + 0.0006, 0.25], [pu + o + 0.002, yF + 0.0006, 0.25], [pu + o + 0.002, yF + 0.0006, 0.06], [pu + o - 0.002, yF + 0.0006, 0.06]], [0, 1, 0], fluteCol);
        // the corbel, stepped
        box(pu - 0.032, pu + 0.032, yF, yF + 0.008, 0.256, 0.272, TRIM, true, 415);
        box(pu - 0.044, pu + 0.044, yF, yF + 0.012, 0.272, 0.286, TRIM, true, 416);
        // The figure, carved: each piece a convex outline [u, z] on the pylon's face, its front `d`
        // proud and its sides back to the face. ⚠ DRESSED STONE, NOT BOXES. A box wears its
        // palette's block joints, and the first figure, built of boxes, read as stacked masonry.
        const carve = (sil, d, alb = FIGC) => {
          const cu = sil.reduce((t, p) => t + p[0], 0) / sil.length, cz = sil.reduce((t, p) => t + p[1], 0) / sil.length;
          litFace(sil.map(([a, z]) => [pu + a, yF + d, z]), [0, 1, 0], alb, 'stone');
          sil.forEach((p, i) => {
            const q = sil[(i + 1) % sil.length], mu = ((p[0] + q[0]) / 2 - cu) * SH, mz = ((p[1] + q[1]) / 2 - cz) * ZK;
            let nu = (q[1] - p[1]) * ZK / SH, nz = -(q[0] - p[0]) * SH / ZK;
            if (nu * mu + nz * mz < 0) { nu = -nu; nz = -nz; }
            litFace([[pu + p[0], yF, p[1]], [pu + q[0], yF, q[1]], [pu + q[0], yF + d, q[1]], [pu + p[0], yF + d, p[1]]], [nu, 0, nz], alb, 'stone');
          });
        };
        carve([[-0.030, 0.286], [0.030, 0.286], [0.025, 0.432], [-0.025, 0.432]], 0.009);   // the robe, to the feet
        carve([[-0.025, 0.432], [0.025, 0.432], [0.036, 0.490], [-0.036, 0.490]], 0.011);   // the chest
        carve([[-0.038, 0.488], [0.038, 0.488], [0.038, 0.498], [0.031, 0.505], [-0.031, 0.505], [-0.038, 0.498]], 0.010);   // the shoulders, squared
        for (const sa of [-1, 1]) carve([[sa * 0.038, 0.492], [sa * 0.030, 0.492], [sa * 0.026, 0.446], [sa * 0.034, 0.446]], 0.012);   // the upper arms
        carve([[-0.007, 0.503], [0.007, 0.503], [0.007, 0.513], [-0.007, 0.513]], 0.008);   // the neck
        carve([[-0.0125, 0.519], [-0.008, 0.513], [0.008, 0.513], [0.0125, 0.519], [0.0125, 0.535], [0.008, 0.541], [-0.008, 0.541], [-0.0125, 0.535]], 0.012);   // the head
        carve([[-0.0155, 0.531], [0.0155, 0.531], [0.0145, 0.546], [0.008, 0.555], [-0.008, 0.555], [-0.0145, 0.546]], 0.013);   // the helmet
        carve([[-0.004, 0.553], [0.004, 0.553], [0.003, 0.565], [-0.003, 0.565]], 0.012);   // its crest
        const fold = [150 * dusk, 136 * dusk, 112 * dusk];
        for (const o of [-0.014, 0, 0.014]) face([[pu + o - 0.0012, yF + 0.0093, 0.425], [pu + o + 0.0012, yF + 0.0093, 0.425], [pu + o + 0.0012, yF + 0.0093, 0.292], [pu + o - 0.0012, yF + 0.0093, 0.292]], [0, 1, 0], fold);   // the robe's folds
        face([[pu - 0.0125, yF + 0.0122, 0.531], [pu + 0.0125, yF + 0.0122, 0.531], [pu + 0.0125, yF + 0.0122, 0.526], [pu - 0.0125, yF + 0.0122, 0.526]], [0, 1, 0], fold);   // the brim's shadow over the eyes
        // the forearms across the body, and what the hands hold
        if (sg < 0) {
          carve([[-0.033, 0.437], [0.033, 0.437], [0.033, 0.452], [-0.033, 0.452]], 0.0125);
          const yb = yF + 0.0133, zc = 0.452 + 0.017 * SH / ZK, rr = 0.017, disc = [];
          for (let k = 0; k < 16; k++) { const a = 2 * Math.PI * k / 16; disc.push([pu + Math.cos(a) * rr, yb, zc + Math.sin(a) * rr * SH / ZK]); }
          face(disc, [0, 1, 0], giltCol);
          for (const ss of [-1, 1]) {   // its stitches, two arcs bowed in toward the middle
            const pts = [];
            for (let k = 0; k <= 4; k++) { const a = -1.2 + 2.4 * k / 4; pts.push([pu + ss * rr * (0.8 - 0.35 * Math.cos(a)), zc + Math.sin(a) * rr * 0.8 * SH / ZK]); }
            for (let k = 0; k < 4; k++) face([[pts[k][0] - 0.001, yb + 0.0004, pts[k][1]], [pts[k + 1][0] - 0.001, yb + 0.0004, pts[k + 1][1]], [pts[k + 1][0] + 0.001, yb + 0.0004, pts[k + 1][1]], [pts[k][0] + 0.001, yb + 0.0004, pts[k][1]]], [0, 1, 0], [170 * dusk, 40 * dusk, 34 * dusk]);
          }
        } else {
          const yb = yF + 0.0115;   // the bat stands on the robe, under the hands
          face([[pu - 0.0028, yb, 0.47], [pu + 0.0028, yb, 0.47], [pu + 0.0085, yb, 0.30], [pu - 0.0085, yb, 0.30]], [0, 1, 0], giltCol);
          face([[pu - 0.006, yb, 0.476], [pu + 0.006, yb, 0.476], [pu + 0.006, yb, 0.469], [pu - 0.006, yb, 0.469]], [0, 1, 0], giltCol);   // the knob
          carve([[-0.033, 0.446], [0.033, 0.446], [0.033, 0.46], [-0.033, 0.46]], 0.0125);
          carve([[-0.009, 0.443], [0.009, 0.443], [0.009, 0.468], [-0.009, 0.468]], 0.0132);   // the hands, one over the other on the handle
        }
        // floodlit from the pavement after dark
        if (dn > 0.05) pool(ctx, cam, ...P(pu, gf + 0.012), 0.42, '255,222,170', 13, alpha * 0.35 * dn);
      }
      // The portal: three orders, the inner one least proud, each stepping out and up.
      const ow = 0.075, zO = 0.27, dz = 0.022;
      for (let i = 0; i < 3; i++) {
        const d = 0.006 * (i + 1), jx = ow + 0.016 * (i + 0.5);
        for (const sg of [-1, 1]) box(gu + sg * jx - 0.008, gu + sg * jx + 0.008, gf - 0.01, gf + d, 0, zO + dz * i, TRIM, true, 420 + i * 2 + (sg > 0));
        box(gu - jx - 0.008, gu + jx + 0.008, gf - 0.01, gf + d, zO + dz * i, zO + dz * (i + 1), TRIM, true, 426 + i);
      }
      // ⚠ THE DOORS STAND ON THE BODY'S FACE, A HAIR PROUD OF IT, not back in a recess: a flat at the
      // bottom of a tunnel between the jambs is pulled through them at any oblique angle (the
      // Meridian's ⚠). The inner order stands 0.006 off them, which is the reveal.
      const yd = gf + 0.0015, lobby = mixRgb([64, 78, 88], [255, 206, 140], dn);
      face([[gu - ow, yd - 0.0006, zO], [gu + ow, yd - 0.0006, zO], [gu + ow, yd - 0.0006, 0], [gu - ow, yd - 0.0006, 0]], [0, 1, 0], frameCol);
      for (const sg of [-1, 1]) {
        const a = gu + sg * 0.004, b = gu + sg * (ow - 0.006);
        face([[Math.min(a, b), yd, 0.165], [Math.max(a, b), yd, 0.165], [Math.max(a, b), yd, 0.006], [Math.min(a, b), yd, 0.006]], [0, 1, 0], lobby);
        face([[gu + sg * 0.010 - 0.002, yd + 0.0004, 0.10], [gu + sg * 0.010 + 0.002, yd + 0.0004, 0.10], [gu + sg * 0.010 + 0.002, yd + 0.0004, 0.06], [gu + sg * 0.010 - 0.002, yd + 0.0004, 0.06]], [0, 1, 0], giltCol);
      }
      face([[gu - ow, yd, 0.173], [gu + ow, yd, 0.173], [gu + ow, yd, 0.165], [gu - ow, yd, 0.165]], [0, 1, 0], giltCol);
      // their doorway, for the street door that moves in it (windshield.js doorBayAt): the doors and not the fanlight over
      // them. ⚠ UNRECORDED, IT STOOD AT THE TILE'S MIDDLE, 1.9 m along from the portal and half its size, in front of these.
      markDoorwayAt(B3(gu - ow, gf, 0), B3(gu + ow, gf, 0), B3(gu, gf + 0.006, 0), 0, 0.165 * ZK);
      {   // the sunburst fanlight over the doors: a half-disc of glass and seven bronze rays
        const r = ow - 0.006, zb = 0.173, fanPts = [[gu, yd, zb]];
        for (let k = 0; k <= 16; k++) { const t = Math.PI * k / 16; fanPts.push([gu + Math.cos(t) * r, yd, zb + Math.sin(t) * r]); }
        face(fanPts, [0, 1, 0], lobby);
        for (let k = 1; k < 8; k++) {
          const t = Math.PI * k / 8, c = Math.cos(t), s = Math.sin(t), w = 0.0022;
          face([[gu - s * w, yd + 0.0004, zb + c * w], [gu + s * w, yd + 0.0004, zb - c * w], [gu + c * r + s * w, yd + 0.0004, zb + s * r - c * w], [gu + c * r - s * w, yd + 0.0004, zb + s * r + c * w]], [0, 1, 0], frameCol);
        }
      }
      // The grille gates either side, narrow between a Guardian and the portal: dark openings under
      // lit transoms, iron bars when you're close.
      for (const bu of [gu - 0.1535, gu + 0.1535]) {
        face([[bu - 0.022, yd, 0.16], [bu + 0.022, yd, 0.16], [bu + 0.022, yd, 0], [bu - 0.022, yd, 0]], [0, 1, 0], mixRgb([30, 26, 22], [140, 104, 64], dn * 0.6));
        face([[bu - 0.022, yd, 0.19], [bu + 0.022, yd, 0.19], [bu + 0.022, yd, 0.166], [bu - 0.022, yd, 0.166]], [0, 1, 0], lobby);
        box(bu - 0.028, bu + 0.028, gf - 0.01, gf + 0.008, 0.19, 0.204, TRIM, true, 430);
        for (const sg of [-1, 1]) box(bu + sg * 0.025 - 0.003, bu + sg * 0.025 + 0.003, gf - 0.01, gf + 0.008, 0, 0.19, TRIM, true, 432);
        if (NEAR) for (let k = -2; k <= 2; k++) emitWire(ctx, cam, B3(bu + k * 0.008, yd + 0.002, 0.005), B3(bu + k * 0.008, yd + 0.002, 0.158), 1.2, 'rgba(30,32,34,0.92)', alpha, { pull: 0.004 });
        // a bronze lantern over it, on the body's face, lit from dusk
        const [lx, ly] = P(bu, gf + 0.0095);
        drum(ctx, cam, lx, ly, 0.214, 0.262, 0.0085, 0.0085, 8, alpha, () => rgb(dn > 0.05 ? [255, 214, 150] : BRONZE_RGB), rgb(BRONZE_RGB), BRONZE);
        if (dn > 0.05) pool(ctx, cam, lx, ly, 0.238, '255,206,140', 7, alpha * 0.6 * dn);
      }
      // THE PLATE. Flat, not a box (a box wears its palette's window skin over the lettering),
      // standing 0.016 off the stone so the backlight has somewhere to come out of. Narrow enough
      // to stand clear of the Guardians.
      const pz0 = 0.385, pz1 = 0.475, phw = 0.165, yp = gf + 0.016, yg = yp + 0.0015;
      const PQ = (y, x0, x1, za, zb, col) => face([[x0, y, zb], [x1, y, zb], [x1, y, za], [x0, y, za]], [0, 1, 0], col);
      // the halo: a rim of light round the plate on the plane just behind it after dark, its shadow by day
      const rim = dn > 0.05 ? mixRgb([30, 22, 14], [255, 206, 130], Math.min(1, dn * 1.4)) : [30, 22, 14];
      const t = 0.007, yr = yp - 0.004;
      PQ(yr, gu - phw - t, gu + phw + t, pz1, pz1 + t, rim); PQ(yr, gu - phw - t, gu + phw + t, pz0 - t, pz0, rim);
      PQ(yr, gu - phw - t, gu - phw, pz0, pz1, rim); PQ(yr, gu + phw, gu + phw + t, pz0, pz1, rim);
      PQ(yp, gu - phw, gu + phw, pz0, pz1, [30, 22, 16]);
      // the double fillet: a gilt border and a fine gilt line inside it
      const ft = 0.0055, inn = 0.012, lt = 0.0024;
      PQ(yg, gu - phw, gu + phw, pz1 - ft, pz1, giltCol); PQ(yg, gu - phw, gu + phw, pz0, pz0 + ft, giltCol);
      PQ(yg, gu - phw, gu - phw + ft, pz0, pz1, giltCol); PQ(yg, gu + phw - ft, gu + phw, pz0, pz1, giltCol);
      PQ(yg, gu - phw + inn, gu + phw - inn, pz1 - inn, pz1 - inn + lt, giltCol); PQ(yg, gu - phw + inn, gu + phw - inn, pz0 + inn - lt, pz0 + inn, giltCol);
      PQ(yg, gu - phw + inn - lt, gu - phw + inn, pz0 + inn - lt, pz1 - inn + lt, giltCol); PQ(yg, gu + phw - inn, gu + phw - inn + lt, pz0 + inn - lt, pz1 - inn + lt, giltCol);
      // GRANDSTAND, where this gate lets you in, as its twin's says BLEACHERS: raised gilt, each
      // letter casting its shadow down and right onto the bronze. Surface text, never billboarded.
      if (facing(0, 1, gu, yp)) {
        const hw = phw - 0.024, za = pz0 + inn + 0.004, zb = pz1 - inn - 0.004;
        const quad = (ox, oz) => { const y = yg + (ox ? 0.001 : 0.002), sx = ox * 0.0016, sz = oz * 0.0016;
          return [B3(gu - hw + sx, y, zb + sz), B3(gu + hw + sx, y, zb + sz), B3(gu + hw + sx, y, za + sz), B3(gu - hw + sx, y, za + sz)]; };
        embossText(ctx, cam, quad, 'GRANDSTAND', '#ecc97e', '#120c06', night, alpha, { font: 'deco', fit: (2 * hw * SH) / ((zb - za) * ZK) });
      }
      // floodlit from below after dark, and backlit
      if (dn > 0.05) {
        pool(ctx, cam, ...P(gu, gf + 0.05), pz0 - 0.03, '255,214,150', 16, alpha * 0.4 * dn);
        pool(ctx, cam, ...P(gu, yp - 0.006), (pz0 + pz1) / 2, '255,200,120', 18, alpha * 0.3 * dn, { add: true });
        pool(ctx, cam, ...P(gu, gf + 0.06), 0.09, '255,206,150', 14, alpha * 0.4 * dn);   // the lobby through the doors
      }
      // The rising sun on the setback's face: a gilt baseball for its disc, red stitching, nine rays.
      {
        const ys = gf - 0.002 + 0.0015, zs = G.top + 0.012, rd = 0.019;
        const disc = [[gu, ys, zs]];
        for (let k = 0; k <= 12; k++) { const a = Math.PI * k / 12; disc.push([gu + Math.cos(a) * rd, ys, zs + Math.sin(a) * rd]); }
        face(disc, [0, 1, 0], giltCol);
        for (const sg of [-1, 1]) {   // the stitches: two arcs of red, curving in toward the top
          const pts = [];
          for (let k = 0; k <= 4; k++) { const a = Math.PI * (0.18 + 0.32 * k / 4); pts.push([gu + sg * Math.cos(a) * rd * 0.62 + sg * 0.004, ys + 0.0004, zs + Math.sin(a) * rd * 0.8]); }
          for (let k = 0; k < 4; k++) face([[pts[k][0] - 0.0012, ys + 0.0004, pts[k][2]], [pts[k + 1][0] - 0.0012, ys + 0.0004, pts[k + 1][2]], [pts[k + 1][0] + 0.0012, ys + 0.0004, pts[k + 1][2]], [pts[k][0] + 0.0012, ys + 0.0004, pts[k][2]]], [0, 1, 0], [170 * dusk, 40 * dusk, 34 * dusk]);
        }
        for (let k = 1; k < 10; k++) {
          const a = Math.PI * k / 10, c = Math.cos(a), s = Math.sin(a), w = 0.0022, r0 = rd + 0.006, r1 = rd + 0.03 + (k % 2) * 0.008;
          face([[gu + c * r0 - s * w, ys, zs + s * r0 + c * w], [gu + c * r0 + s * w, ys, zs + s * r0 - c * w], [gu + c * r1 + s * w, ys, zs + s * r1 - c * w], [gu + c * r1 - s * w, ys, zs + s * r1 + c * w]], [0, 1, 0], giltCol);
        }
      }
    }

    [X0, X1] = ownX;
    if (inTile(BGATE.u, -OUT + 0.01)) widen(BGATE);

    // 9) THE BLEACHER GATE on Halcyon Boulevard: the main gate's smaller twin, two grille gates
    //    between pylons and BLEACHERS in gilt on bronze over them.
    if (inTile(BGATE.u, -OUT + 0.01)) {
      const G = BGATE, gu = G.u, gf = G.face, u0 = gu - G.hw, u1 = gu + G.hw, yd = gf - 0.0015;
      box(u0, u1, gf, -BACK, Z.plinth, G.top, STONE, false, 450);
      box(u0 - 0.005, u1 + 0.005, gf - 0.006, -BACK, 0, Z.plinth, GRANITE, true, 451);
      box(u0, u1, gf - 0.004, -BACK, G.top, G.top + 0.012, ledge, true, 452);
      box(gu - 0.16, gu + 0.16, gf + 0.004, -BACK, G.top + 0.012, 0.50, STONE, false, 453);
      box(gu - 0.16, gu + 0.16, gf + 0.001, -BACK, 0.50, 0.51, ledge, true, 454);
      for (const pu of [u0 + 0.025, u1 - 0.025]) {
        box(pu - 0.025, pu + 0.025, gf - 0.015, -BACK, 0, 0.47, STONE, false, 455);
        box(pu - 0.019, pu + 0.019, gf - 0.012, -BACK, 0.47, 0.484, ledge, true, 456);
        for (const o of [-0.012, 0.012]) face([[pu + o - 0.0018, gf - 0.0175, 0.44], [pu + o + 0.0018, gf - 0.0175, 0.44], [pu + o + 0.0018, gf - 0.0175, 0.06], [pu + o - 0.0018, gf - 0.0175, 0.06]], [0, -1, 0], [96 * dusk, 84 * dusk, 66 * dusk]);
      }
      for (const bu of [gu - 0.07, gu + 0.07]) {
        face([[bu + 0.045, yd, 0.19], [bu - 0.045, yd, 0.19], [bu - 0.045, yd, 0], [bu + 0.045, yd, 0]], [0, -1, 0], mixRgb([30, 26, 22], [140, 104, 64], dn * 0.6));
        // its doorway, for the street door that moves in it (windshield.js doorBayAt). ⚠ BOTH OF THE PAIR RECORD, and the
        // street door is the one whose middle is on the door's tile: the other stands over the next one and stays a shut gate.
        markDoorwayAt(B3(bu + 0.045, gf, 0), B3(bu - 0.045, gf, 0), B3(bu, gf - 0.008, 0), 0, 0.19 * ZK);
        box(bu - 0.054, bu + 0.054, gf - 0.008, gf + 0.01, 0.19, 0.205, TRIM, true, 460);
        for (const sg of [-1, 1]) box(bu + sg * 0.05 - 0.005, bu + sg * 0.05 + 0.005, gf - 0.008, gf + 0.01, 0, 0.19, TRIM, true, 462);
        if (NEAR) for (let k = -3; k <= 3; k++) emitWire(ctx, cam, B3(bu + k * 0.012, yd - 0.002, 0.005), B3(bu + k * 0.012, yd - 0.002, 0.185), 1.2, 'rgba(30,32,34,0.92)', alpha, { pull: 0.004 });
        const [lx, ly] = P(bu, gf - 0.0095);
        drum(ctx, cam, lx, ly, 0.215, 0.26, 0.008, 0.008, 8, alpha, () => rgb(dn > 0.05 ? [255, 214, 150] : BRONZE_RGB), rgb(BRONZE_RGB), BRONZE);
        if (dn > 0.05) pool(ctx, cam, lx, ly, 0.238, '255,206,140', 7, alpha * 0.6 * dn);
      }
      const pz0 = 0.26, pz1 = 0.345, phw = 0.15, yp = gf - 0.014, yg = yp - 0.0015;
      const PQ = (y, x0, x1, za, zb, col) => face([[x1, y, zb], [x0, y, zb], [x0, y, za], [x1, y, za]], [0, -1, 0], col);
      PQ(yp, gu - phw, gu + phw, pz0, pz1, [30, 22, 16]);
      const ft = 0.005;
      PQ(yg, gu - phw, gu + phw, pz1 - ft, pz1, giltCol); PQ(yg, gu - phw, gu + phw, pz0, pz0 + ft, giltCol);
      PQ(yg, gu - phw, gu - phw + ft, pz0, pz1, giltCol); PQ(yg, gu + phw - ft, gu + phw, pz0, pz1, giltCol);
      if (facing(0, -1, gu, yp)) {
        // ⚠ READ FROM THE BOULEVARD, so the left edge is the east one: the quad runs +u to −u.
        const hw = 0.125, za = pz0 + 0.016, zb = pz1 - 0.016;
        const quad = (ox, oz) => { const y = yg - (ox ? 0.001 : 0.002), sx = -ox * 0.0016, sz = oz * 0.0016;
          return [B3(gu + hw + sx, y, zb + sz), B3(gu - hw + sx, y, zb + sz), B3(gu - hw + sx, y, za + sz), B3(gu + hw + sx, y, za + sz)]; };
        embossText(ctx, cam, quad, 'BLEACHERS', '#ecc97e', '#120c06', night, alpha, { font: 'deco', fit: (2 * hw * SH) / ((zb - za) * ZK) });
      }
      if (dn > 0.05) pool(ctx, cam, ...P(gu, gf - 0.05), pz0 - 0.03, '255,214,150', 14, alpha * 0.4 * dn);
    }

    [X0, X1] = ownX;

    // 9b) GATE C AND GATE D, on the east face at the Cart Yard and the west face on the river road: a
    //     plain stepped frontispiece in the main gate's stone, bronze doors under a lit fanlight between
    //     two marble pilasters, and the gate's letter in raised gilt on a bronze plate. A wall 196 m long
    //     with two doors is a wall people walk round.
    for (const g of SIDE_GATES) {
      const n = [g.side, 0], t0 = g.v - g.hw, t1 = g.v + g.hw, s = g.side > 0 ? 470 : 490;
      sideBox(n, t0 - 0.005, t1 + 0.005, -0.07, 0.016, 0, Z.plinth, GRANITE, true, s);
      // the doors' step: a concrete landing out from the plinth, level with their sill, and a step
      // down from it to the pavement, so the doors don't stand over a bare wall of granite
      sideBox(n, g.v - 0.075, g.v + 0.075, 0.016, 0.03, 0, Z.plinth, CONC, true, s + 7);
      sideBox(n, g.v - 0.085, g.v + 0.085, 0.03, 0.042, 0, Z.plinth * 0.5, CONC, true, s + 8);
      sideBox(n, t0, t1, -0.07, 0.012, Z.plinth, g.top, STONE, false, s + 1);
      sideBox(n, t0 - 0.004, t1 + 0.004, -0.07, 0.016, g.top, g.top + 0.012, ledge, true, s + 2);
      sideBox(n, t0 + 0.04, t1 - 0.04, -0.07, 0.008, g.top + 0.012, g.top + 0.05, STONE, false, s + 3);
      sideBox(n, t0 + 0.07, t1 - 0.07, -0.07, 0.008, g.top + 0.05, g.top + 0.064, ledge, true, s + 4);
      for (const o of [-1, 1]) sideBox(n, g.v + o * 0.10 - 0.012, g.v + o * 0.10 + 0.012, 0.012, 0.022, Z.plinth, g.top - 0.01, FINC, true, s + 5 + (o > 0 ? 1 : 0));
      sideFace(n, g.v - 0.06, g.v + 0.06, 0.0125, Z.plinth, 0.22, frameCol);    // the doors
      // their doorway, for the street door that moves in it (windshield.js doorBayAt): on the frontispiece's face
      markDoorwayAt(B3(...SPT(n, g.v - 0.06, 0.012, 0)), B3(...SPT(n, g.v + 0.06, 0.012, 0)), B3(...SPT(n, g.v, 0.016, 0)), Z.plinth * ZK, 0.22 * ZK);
      sideFace(n, g.v - 0.003, g.v + 0.003, 0.0132, Z.plinth, 0.22, giltCol);    // where they meet
      sideFace(n, g.v - 0.05, g.v + 0.05, 0.0130, 0.235, 0.29, winCol);          // the fanlight
      for (const sgn of [-1, 1]) sideFace(n, g.v + sgn * 0.016 - 0.002, g.v + sgn * 0.016 + 0.002, 0.0136, 0.235, 0.29, frameCol);
      // the plate, drawn whole by the tile its middle is on, read from the street
      const za = 0.315, zb = 0.37, hw = 0.07, d = 0.0145;
      if (inTile(g.side * (OUT + 0.005), g.v)) {
        sideFace(n, g.v - hw, g.v + hw, d, za, zb, [30, 22, 16]);
        for (const [a, b, c0, c1] of [[-hw, hw, zb - 0.005, zb], [-hw, hw, za, za + 0.005], [-hw, -hw + 0.005, za, zb], [hw - 0.005, hw, za, zb]]) sideFace(n, g.v + a, g.v + b, d + 0.0012, c0, c1, giltCol);
        if (facing(n[0], 0, g.side * (OUT + d), g.v)) {
          // the reader's left: north is on your right facing west, south facing east
          const r = -g.side, lw = hw - 0.016, ya = za + 0.009, yb = zb - 0.009;
          const quad = (ox, oz) => { const dd = d + (ox ? 0.0018 : 0.0026), sx = ox * 0.0016, sz = oz * 0.0016;
            return [[-lw, yb], [lw, yb], [lw, ya], [-lw, ya]].map(([t, z]) => B3(...SPT(n, g.v + r * (t + sx), dd, z + sz))); };
          embossText(ctx, cam, quad, g.label, '#ecc97e', '#120c06', night, alpha, { font: 'deco', fit: (2 * lw * SH) / ((yb - ya) * ZK) });
        }
        if (dn > 0.05) {
          const [lx, ly] = P(...SPT(n, g.v, 0.06, 0).slice(0, 2));
          pool(ctx, cam, lx, ly, 0.12, '255,214,150', 14, alpha * 0.4 * dn);
        }
      }
    }

    // 10) THE DOME. The bronze girders along the decks with their gilt chevron frieze and the rails
    //     stepping in under them, the sills across the two ends, the three shells and the lantern.
    //     `how` is how this frame lays a shell's face down: as mesh (lit metal, unlit glass) or, for
    //     a shell on the move, as a decal.
    const glassK = dn * st.domeK * 0.85;
    const shellGlass = mixRgb(mixRgb(GLASS_DAY, GLASS_DARK, dn), GLOW, glassK);
    const fanGlass = mixRgb(mixRgb([66, 84, 96], GLASS_DARK, dn), GLOW, glassK);
    const lanternGlass = mixRgb(mixRgb(GLASS_DAY, GLASS_DARK, dn), GLOW, dn * (0.5 + 0.4 * st.domeK));
    const asMesh = (pts, out, col, fam) => (fam ? litFace(pts, out, col, fam, { lift: 0 }) : face(pts, out, col, { lift: 0 }));
    const asDecal = (pts, out, col) => decFace(pts, out, col);
    // ⚠ THE SHELLS' SKIN IS MASS IN THE MESH, NOT TRIM. As flats it stood 0.6 over the field tiles'
    // only mass (the bases), which is what `gl:mesh` takes for trim that has come off its building. So
    // the panels, the glazing and the ends go in as roof faces, lit as their family or holding their
    // glow, and the shape below carries them. The ribs and the frieze stay trim on the skin. Off a
    // capture this is `asMesh`. A shell's skin is curved over the shape's stepped boxes and so sits
    // inside them: it takes no AO (gl/world.js bakeFaceAO).
    const asMass = (pts, out, col, fam, curved = false) => {
      if (!MESH_SINK) return asMesh(pts, out, col, fam);
      if (pts.length < 3) return;
      const W = wind(pts.map(([u, v, z]) => B3(u, v, z)), worldDir(out));
      let nx = 0, ny = 0, nz = 0;
      for (let i = 0; i < W.length; i++) { const a = W[i], b = W[(i + 1) % W.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
      const nl = Math.hypot(nx, ny, nz) || 1, lum = (0.299 * col[0] + 0.587 * col[1] + 0.114 * col[2]) / 255;
      const c = cl255(fam && lum > 0.42 ? col.map((v) => v * (1 - 0.55 * dn)) : col);
      MESH_SINK.push({ kind: 'roof', seed: 0, rgbOverride: c, alpha: 1, ...(fam ? { flat: 2, matId: materialIdOf(fam) } : { flat: true }), ...(curved ? { noAO: true } : {}), p: W, n: [nx / nl, ny / nl, nz / nl] });
    };
    const asSkin = (pts, out, col, fam) => asMass(pts, out, col, fam, true);
    // ⚠ THE SHAPE IS THE SHUT ROOF, WHATEVER IT IS DOING. The shape is per model, not per state, and
    // collision, the occluders and the distance LOD read it, so it can only be one pose: shut. A pilot
    // who drops into the open bowl meets the roof, which is rarer and less wrong than flying through
    // one that looks solid.
    const shapeBox = (u0, u1, v0, v1, z0, z1) => {
      u0 = Math.max(u0, X0); u1 = Math.min(u1, X1); v0 = Math.max(v0, Y0); v1 = Math.min(v1, Y1);
      if (u1 - u0 < 1e-4 || v1 - v0 < 1e-4) return;
      const nu = Math.max(1, Math.ceil((u1 - u0) * SH / 0.88 - 1e-9)), nv = Math.max(1, Math.ceil((v1 - v0) * SH / 0.88 - 1e-9));
      const su = (u1 - u0) / nu, sv = (v1 - v0) / nv;
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const [cx, cy] = P(u0 + su * (i + 0.5), v0 + sv * (j + 0.5));
        const [hu, hv] = Lr(su * SH / 2, sv * SH / 2).map(Math.abs);
        SHAPE_SINK.push({ kind: 'box', dx: cx, dy: cy, hwRaw: hu, fdRaw: hv, wz0: z0 * ZK, wz1: z1 * ZK, pal: BRONZE, roof: true, yaw: yaw0 });
      }
    };
    // Under SHAPE_SINK the shells' mass faces go into ENV instead of the mesh: the tile is cut three by
    // two, and each cell keeps the lowest and highest point of what falls in it and becomes one box.
    // So the shape's top and base are the mesh's own (gl:mesh), and a tile holding nothing but roof
    // starts where the roof does, not at the rails. ⚠ NOT SQUARE: the kit rings a square box with a
    // roof in coping (derived-kit.js `deck`), and on quarter tiles that drew a grid over the roof.
    const ENV = SHAPE_SINK ? new Map() : null;
    const ENV_U = [0, 1 / 3, 2 / 3, 1], ENV_V = [0, 0.5, 1];
    const asShape = (pts) => {
      if (pts.length < 3) return;
      for (let i = 0; i + 1 < ENV_U.length; i++) for (let j = 0; j + 1 < ENV_V.length; j++) {
        const a0 = X0 + (X1 - X0) * ENV_U[i], a1 = X0 + (X1 - X0) * ENV_U[i + 1], b0 = Y0 + (Y1 - Y0) * ENV_V[j], b1 = Y0 + (Y1 - Y0) * ENV_V[j + 1];
        const c = clip3(pts, a0, a1, b0, b1);
        if (c.length < 3) continue;
        const k = a0 + ',' + b0, e = ENV.get(k) || { u0: a0, u1: a1, v0: b0, v1: b1, z0: Infinity, z1: -Infinity };
        for (const p of c) { e.z0 = Math.min(e.z0, p[2]); e.z1 = Math.max(e.z1, p[2]); }
        ENV.set(k, e);
      }
    };
    const glLive = FLAT_OFF && !MESH_SINK;            // GLASS 2's adornment pass: the mesh has the resting roof
    const clipT = (pts) => clip3(pts, X0, X1, Y0, Y1), clipU = (pts) => clip3(pts, X0, X1, -9, 9);

    // The girders: a bronze band along each deck for the top shell to stand on, and inside each the
    // rails, a step down and in for each level under it, from the clerestory up. The sills across the
    // ends carry the two glass fans: the fixed shell's (Sorrel Way) the band's own height, and the
    // boulevard's as low as the last shell springs.
    for (const su of [1, -1]) {
      const lo = (a, b) => (su > 0 ? [a, b] : [-b, -a]);
      box(...lo(GIRDER.u0, GIRDER.u1), -OUT, OUT, GIRDER.z0, GIRDER.z1, BRONZE, true, 500 + su);
      for (let k = 1; k < SHELLS.length; k++) { const [ro, ri, top] = rail(k); box(...lo(ri, ro), -BACK, BACK, Z.cler, top, BRONZE, true, 510 + su + k * 3); }
    }
    box(-GIRDER.u0, GIRDER.u0, -OUT, -BACK, GIRDER.z0, sillZ(-1), BRONZE, true, 520);
    box(-GIRDER.u0, GIRDER.u0, BACK, OUT, GIRDER.z0, sillZ(1), BRONZE, true, 521);
    // The frieze: a gilt fillet along the top and the foot and a chevron in every panel between them, a
    // hair proud of the band, down both girders and across the fixed shell's sill. Each panel is drawn
    // by the tile its middle is on.
    if (!SHAPE_SINK && !flatsDropped()) {
      const [f0, f1] = GIRDER.frieze, fl = 0.004;
      const panel = (c, t, n, L) => {
        if (!inTile(c[0], c[1])) return;
        const Fp = (s, z) => [c[0] + t[0] * s, c[1] + t[1] * s, z];
        face([Fp(-L, f1), Fp(L, f1), Fp(L, f1 - fl), Fp(-L, f1 - fl)], n, giltCol);
        face([Fp(-L, f0 + fl), Fp(L, f0 + fl), Fp(L, f0), Fp(-L, f0)], n, giltCol);
        const cw = L * 0.8, top = f1 - 0.010, ch = f1 - f0 - 0.024, th = 0.007;
        for (const sg of [-1, 1]) face([Fp(0, top), Fp(sg * cw, top - ch), Fp(sg * cw, top - ch - th), Fp(0, top - th)], n, giltCol);
      };
      const L = OUT / FRIEZE_N, Ln = GIRDER.u1 / FRIEZE_N;
      for (let i = 0; i < FRIEZE_N; i++) {
        const t = -OUT + (2 * i + 1) * L;
        for (const su of [1, -1]) panel([su * (GIRDER.u1 + 0.002), t], [0, 1], [su, 0, 0], L);
        panel([-GIRDER.u1 + (2 * i + 1) * Ln, FIXED_END * (OUT + 0.002)], [1, 0], [0, FIXED_END, 0], Ln);
      }
      // The other sill is too low for a frieze: a gilt fillet along its top (either side of the main
      // gate, if that's the end it's on)
      const lowEnd = -FIXED_END, zl = sillZ(lowEnd);
      const runs = lowEnd > 0 ? [[-GIRDER.u0, GATE.u - GATE.hw], [GATE.u + GATE.hw, GIRDER.u0]] : [[-GIRDER.u0, GIRDER.u0]];
      for (const [a, b] of runs) sideFace([0, lowEnd], a, b, 0.002, zl - 0.008, zl - 0.002, giltCol);
    }

    // A shell with its north end at `v0`: each band of its level's arch along its length, those along
    // the crown glazed; the bronze ribs across it, DOME.rib proud and DOME.ribW wide, so they follow
    // the steps up: the ziggurat; and its two ends, fanned from the middle of the spring because the
    // stepped outline isn't convex. The outer end of the first shell and of the last is a glass fan,
    // bronze rays on it, a bronze frame round the arch and a gilt hub on the sill.
    const shell = (S, i, v0, how) => {
      const v1 = v0 + S.len;
      if (v1 < Y0 - 0.02 || v0 > Y1 + 0.02) return;
      const skin = how === asMesh ? asSkin : how, trim = how === asShape ? null : how, A = ARCHES[S.k], zs = springZ(S.k);
      const near = (a, b) => Math.max(a[0], b[0]) >= X0 - 0.02 && Math.min(a[0], b[0]) <= X1 + 0.02;
      for (let j = 0; j + 1 < A.length; j++) {
        const a = A[j], b = A[j + 1];
        if (!near(a, b)) continue;
        const glass = Math.abs(a[0] + b[0]) / 2 < DOME.glaze - S.k * DOME.dr;
        skin(clipT([[a[0], v0, a[1]], [b[0], v0, b[1]], [b[0], v1, b[1]], [a[0], v1, a[1]]]), [a[4], 0, a[5]], glass ? shellGlass : SHELL, glass ? null : 'plain');
        if (!trim) continue;
        const h = DOME.rib, w = DOME.ribW / 2, ea = [a[0] + a[2] * h, a[1] + a[3] * h], eb = [b[0] + b[2] * h, b[1] + b[3] * h];
        for (const f of DOME.ribs) {
          const vr = v0 + S.len * f;
          if (vr < Y0 - w || vr > Y1 + w) continue;
          trim(clipT([[ea[0], vr - w, ea[1]], [eb[0], vr - w, eb[1]], [eb[0], vr + w, eb[1]], [ea[0], vr + w, ea[1]]]), [a[4], 0, a[5]], BRONZE_RGB, 'brass');
          if (how === asDecal) continue;
          for (const sg of [-1, 1]) { const v = vr + sg * w; trim(clipT([[a[0], v, a[1]], [b[0], v, b[1]], [eb[0], v, eb[1]], [ea[0], v, ea[1]]]), [0, sg, 0], BRONZE_RGB, 'brass'); }
        }
      }
      for (const [ve, sg] of [[v0, -1], [v1, 1]]) {
        if (!inRow(ve)) continue;
        const fan = isFan(i, sg), hub = [0, ve, zs];
        for (let j = 0; j + 1 < A.length; j++) {
          const a = A[j], b = A[j + 1];
          if (near(a, b) || near(a, hub) || near(b, hub)) skin(clipU([hub, [a[0], ve, a[1]], [b[0], ve, b[1]]]), [0, sg, 0], fan ? fanGlass : SHELL, fan ? null : 'plain');
        }
        if (!fan || !trim) continue;
        const vo = ve + sg * 0.003, hr = 0.07, F3 = (u, z) => [u, vo, z];
        for (let j = 3; j + 3 < A.length; j += 3) {   // the rays, from the hub to every third point of the arch
          const a = A[j], du = a[0], dz = a[1] - zs, dl = Math.hypot(du, dz) || 1, pu = -dz / dl * 0.0055, pz = du / dl * 0.0055, s0 = [du / dl * hr, zs + dz / dl * hr];
          how(clipU([F3(s0[0] + pu, s0[1] + pz), F3(a[0] + pu, a[1] + pz), F3(a[0] - pu, a[1] - pz), F3(s0[0] - pu, s0[1] - pz)]), [0, sg, 0], BRONZE_RGB, 'brass');
        }
        for (let j = 0; j + 1 < A.length; j++) {   // the frame round the arch, a band in from it
          const a = A[j], b = A[j + 1], ins = (p) => [p[0] * 0.955, zs + (p[1] - zs) * 0.955], ia = ins(a), ib = ins(b);
          how(clipU([F3(a[0], a[1]), F3(b[0], b[1]), F3(ib[0], ib[1]), F3(ia[0], ia[1])]), [0, sg, 0], BRONZE_RGB, 'brass');
        }
        how(clipU(Array.from({ length: 9 }, (_, k) => { const t = Math.PI * k / 8; return F3(Math.cos(t) * hr, zs + Math.sin(t) * hr); })), [0, sg, 0], GILT, 'brass');
      }
    };
    // Which shells this frame lays down, and how. See the ⚠ on the roof at the top of the file.
    if (st.moving && !MESH_SINK && !SHAPE_SINK) dutyPhase(now, 0, 1000, 1);   // a moving roof keeps this arm live (armRecord)
    if (SHAPE_SINK) SHELLS.forEach((S, i) => shell(S, i, S.shut, asShape));
    else SHELLS.forEach((S, i) => {
      const fixed = S.open === S.shut;
      if (MESH_SINK) {
        const at = fixed ? 1 : st.meshRoof;
        if (at != null) shell(S, i, shellAt(i, at), asMesh);
      } else if (glLive) {
        if (!fixed && st.moving) shell(S, i, shellAt(i, st.p), asDecal);
      } else shell(S, i, shellAt(i, st.p), asMesh);
    });
    if (ENV) for (const e of ENV.values()) shapeBox(e.u0, e.u1, e.v0, e.v1, e.z0, e.z1);

    // The lantern on the fixed shell's crown, drawn whole by the tile it stands on: a bronze foot astride
    // the ridge, two drums of glass in bronze mullions stepping in, each under a bronze ledge, a fluted
    // gilt cap, and on its stem the finial, the main gate's sun with a baseball for its disc, facing
    // all four streets, and the red beacon over it after dark.
    if (inTile(0, LANTERN.v)) {
      const Lt = LANTERN, Lv = Lt.v, [lx, ly] = P(0, Lv), brz = rgb(BRONZE_RGB.map((c) => c * dusk)), gilt = rgb(cl255(giltCol)), lg = rgb(cl255(lanternGlass));
      drum(ctx, cam, lx, ly, Lt.foot.z0, Lt.foot.z1, Lt.foot.r, Lt.foot.r, 24, alpha, () => brz, brz, BRONZE);
      Lt.glass.forEach((G) => {
        drum(ctx, cam, lx, ly, G.z0, G.z1, G.r, G.r, 24, alpha, () => lg, lg, BRONZE);
        drum(ctx, cam, lx, ly, G.z1, G.z1 + Lt.ledge, G.r + 0.012, G.r + 0.012, 24, alpha, () => brz, brz, BRONZE);
        for (let m = 0; m < Lt.mullions; m++) {
          const a = 2 * Math.PI * (m + 0.5) / Lt.mullions, r = G.r * Math.cos(Math.PI / 24) + 0.002, c = Math.cos(a), s = Math.sin(a), w = 0.004;
          face([[r * c - s * w, Lv + r * s + c * w, G.z1], [r * c + s * w, Lv + r * s - c * w, G.z1], [r * c + s * w, Lv + r * s - c * w, G.z0], [r * c - s * w, Lv + r * s + c * w, G.z0]], [c, s, 0], BRONZE_RGB.map((v) => v * dusk));
        }
      });
      drum(ctx, cam, lx, ly, Lt.cap.z0, Lt.cap.z1, Lt.cap.r0, Lt.cap.r1, Lt.cap.flutes, alpha, () => gilt, gilt, BRONZE);
      drum(ctx, cam, lx, ly, Lt.cap.z1, Lt.stem.z1, Lt.stem.r, Lt.stem.r, 8, alpha, () => gilt, gilt, BRONZE);
      // The sun: the disc a gilt baseball with its red stitches, and its rays, round in the plane
      // though heights are drawn ZK times taller (SH / ZK).
      const S = Lt.sun, zr = SH / ZK, red = [170 * dusk, 40 * dusk, 34 * dusk];
      for (const n of SIDES) {
        const at = (s, z) => (n[1] ? [s, Lv + n[1] * 0.004, z] : [n[0] * 0.004, Lv + s, z]), out = [n[0], n[1], 0];
        face(Array.from({ length: 16 }, (_, k) => { const a = 2 * Math.PI * k / 16; return at(Math.cos(a) * S.r, S.z + Math.sin(a) * S.r * zr); }), out, giltCol);
        for (const sg of [-1, 1]) {
          const pts = [];
          for (let k = 0; k <= 4; k++) { const a = -0.9 + 1.8 * k / 4; pts.push([sg * S.r * (1 - 0.45 * Math.cos(a)), S.z + Math.sin(a) * S.r * 0.8 * zr]); }
          for (let k = 0; k < 4; k++) face([at(pts[k][0] - 0.0012, pts[k][1]), at(pts[k + 1][0] - 0.0012, pts[k + 1][1]), at(pts[k + 1][0] + 0.0012, pts[k + 1][1]), at(pts[k][0] + 0.0012, pts[k][1])].map((p) => [p[0] + n[0] * 0.0004, p[1] + n[1] * 0.0004, p[2]]), out, red);
        }
        for (let k = 0; k < S.rays; k++) {
          const a = 2 * Math.PI * (k + 0.5) / S.rays, c = Math.cos(a), s = Math.sin(a), w = 0.0025, r0 = S.r + 0.004, r1 = S.r + S.ray * (k % 2 ? 0.7 : 1);
          face([at(c * r0 - s * w, S.z + (s * r0 + c * w) * zr), at(c * r0 + s * w, S.z + (s * r0 - c * w) * zr), at(c * r1 + s * w, S.z + (s * r1 - c * w) * zr), at(c * r1 - s * w, S.z + (s * r1 + c * w) * zr)], out, giltCol);
        }
      }
      if (dn > 0.3) blink(ctx, cam, lx, ly, Lt.beacon, '255,60,40', now, seed + 77, alpha, 1.6);
      if (dn > 0.05) pool(ctx, cam, lx, ly, (Lt.glass[0].z0 + Lt.glass[1].z1) / 2, '255,226,180', 34, alpha * 0.3 * dn, { air: true, max: 120 });
    }

    // 10b) THE PEOPLE, on a game night with the roof not shut over them: this tile's share of the
    //     fans and players, as offsets from its centre (the live part's x and y), facing home.
    if (st.game && st.p < 0.98 && !MESH_SINK && !SHAPE_SINK) {
      // ⚠ A FUNCTION, NOT A LIST. parkFigures is a live part, and a kept building replays the live
      // part's arguments as they were recorded, so a list would hold the play it was recorded at. The
      // function reads the play when it's called, and its offsets are from the tile's centre, so a
      // replay's shift of x and y leaves them right. Rebuilt only when the play changes.
      const [cx, cy] = P(cu / SH, cv / SH), [hx, hy] = P(...HP), pl = _place || null;
      let memo = null, memoOf = null;
      const build = () => {
        const g = pl ? venuePlay(pl.wx, pl.wy) : null;
        if (memo && memoOf === g) return memo;
        const { fans, players, ump } = parkPeople(!!(g && g.final)), figs = [];
        const add = (u, v, z, clip, seed, kit = 0) => {
          if (!inTile(u, v)) return;
          const [wx, wy] = P(u, v);
          figs.push(wx - cx, wy - cy, z * ZK, Math.atan2(hy - wy, hx - wx), clip, seed, kit);
        };
        for (const [u, v, z, s] of fans) add(u, v, z, PARK_CLIP.fan, s);
        // The game as the last `venue_play` push has it (world-feed.js): the fielding side out in
        // its positions, the batting side at the plate and on its bases. Kit 1 is the home club's,
        // 2 the visitors'. With no push yet, the home side fields and nobody's on.
        const top = g ? g.top : 1, field = top ? 1 : 2, bat = top ? 2 : 1;
        for (const [u, v, z, clip, s] of players) add(u, v, z, PARK_CLIP[clip], s, field);
        add(...BATTER, 0.004, PARK_CLIP.idle, 0.37, bat);
        if (g) g.bases.forEach((on, i) => { if (on) add(...RUNNER[i], 0.004, PARK_CLIP.wait, 0.5 + i * 0.1, bat); });
        add(...ump, PARK_CLIP[ump[3]], ump[4], 3);
        const kits = [kitOf(g && g.home), kitOf(g && g.away)].map((c, i) => c || (i ? [200, 60, 50] : [236, 234, 226]));
        memoOf = g; memo = { figs, kits };
        return memo;
      };
      parkFigures(ctx, cam, cx, cy, build, FIG_K, alpha, now, dn > 0.5 ? 1 : 0, Z.corn * ZK);
    }

    // 11) THE LIGHT THAT GETS OUT. With the dome shut after dark, the field's floods show through the
    //     clerestory all round and the fans and the shells' glazing strips; with it open, through the gap.
    if (dn > 0.05 && st.domeK > 0.01) {
      for (const [u, v] of [[0, 1.5], [0, -1.5], [1.5, 0], [-1.5, 0], [-0.9, 1.5], [0.9, -1.5], [1.5, -0.9], [-1.5, 0.9]]) {
        if (!inTile(clamp(u, -EDGE_IN, EDGE_IN), clamp(v, -EDGE_IN, EDGE_IN))) continue;
        pool(ctx, cam, ...P(u, v), (Z.frieze + Z.cler) / 2, '255,232,194', 22, alpha * 0.26 * dn * st.domeK, { air: true });
      }
      if (inTile(0, 0)) pool(ctx, cam, ...P(0, 0), 0.80, '255,236,206', 60, alpha * 0.1 * dn * st.domeK, { air: true, max: 150 });
    }
    if (dn > 0.05) for (const [u, v] of [[0, 1.52], [-0.9, 1.52], [1.52, 0], [1.52, -0.9], [-1.52, 0.3], [0.3, -1.52]]) {
      if (!inTile(clamp(u, -EDGE_IN, EDGE_IN), clamp(v, -EDGE_IN, EDGE_IN))) continue;
      pool(ctx, cam, ...P(u, v), 0.08, '255,210,150', 16, alpha * 0.3 * dn);   // the concourse windows on the pavement
    }
  },
};
