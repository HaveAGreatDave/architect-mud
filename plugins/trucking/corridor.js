// The Long Haul — the corridor: a highway generated across the void.
//
// The void has no placed tiles. It is a chain of transient ROOMS (plugins/voidwalking) with no
// grid coordinates at all, because walking it never needed any. Driving it does: the windshield
// renders a square window of surface cells, so a truck out there needs a world that isn't in the
// database.
//
// THE RULE THIS FILE EXISTS TO OBEY: synthesise the ZONE, never the finished render cell.
// `corridorAt` returns the same shape `surfaceAt` returns — { id, name, flags, danger } — and
// hands it to `deriveSurfaceCell` in plugins/flight/state.js, which is the ONE place that decides
// what a tile looks like. The alternative (emitting `{ kind, biome, road, rd… }` directly) forks
// that logic, and we know exactly how that ends: plugins/flight/snapshot.js kept its own copy and
// drifted twice, silently losing painted-only street tiles and then park features from the baked
// world. So: road auto-tiling, lane markings, biome, extrusion, fog, all of it comes for free, and
// stays correct when somebody improves the renderer without knowing this file exists.
//
// COORDINATE SPACE — REAL WORLD TILES. The road is laid between two actual zones: the rim tile the
// driver left and the destination zone's own `grid_x`/`grid_y`. This used to be a private frame
// ("origin at the gate, NOT world space, never overlaps it"), which was internally consistent and
// made the truck the only thing in the game using those numbers — a pilot overhead, a walker in the
// same crossing and a driver on the same road each had a different idea of where "here" was, and no
// two of them could be converted into each other. They are one frame now, which is what lets the
// windscreen show the basin receding behind you instead of blank air (see providerFor in state.js).
//
// A position is still (s, t):
//   s = distance travelled along the route, in tiles, 0 → L
//   t = lateral offset from the centreline, −R → +R
// The truck's odometer IS `s`, which is why `s` is the value the server defends hardest — though it
// is no longer monotonic, because a truck can now turn round exactly as a walker always could.
//
// ⚠ `corridorFor` STILL BUILDS THE OLD LOCAL FRAME when handed no anchor, and a good deal of the
// regress suite depends on that. Anchored and unanchored roads are the same code; only the origin,
// the initial heading and the length differ.
//
// SEEDING. Every cell is a pure function of (voidKey, destKey, window, x, y) using the same
// hashSeed/mulberry32 pair voidwalking seeds its rooms with, and the same weekly window. So
// everyone driving this route this week drives the identical road, a relog regenerates it
// byte-for-byte, and the regress suite can pin a window and get a fixed layout.
//
// NODES. `nodeAt(route, s)` maps a point on the road back to the void room the driver is standing
// in. Crossing a node boundary is the driving equivalent of a `move`, which is what lets
// encounters, detours, traces and the crossing's player_flags all work untouched — and it fires in
// EITHER direction now, which is the same thing that happens when a walker re-enters a room.
// It was `floor(s / TILES_PER_ROOM)` written out in five files; a room is a fraction of the road's
// real length now, so that division has one home. See roomLenOf below.

// WHAT A ROOM IS WORTH ON A ROAD WITH NO ANCHOR — this file's number, owned here, kept in step with
// nothing.
//
// ⚠ THIS COMMENT USED TO CLAIM A GUARD THAT DID NOT EXIST. It read "kept in step with
// plugins/voidwalking (TILES_PER_ROOM = 90)… the regress suite asserts the two agree, so a change
// there fails here loudly". Both halves were false: voidwalking DID export its copy (through
// `_test`), and no test anywhere compared them. The copy was also dead — every use over there had
// moved to `ROOM_TILES = 12` when the room count became derived from real gate-to-gate distance —
// so the answer was to delete it rather than to write the missing assertion, which would have been
// asserting agreement between a live constant and an unread one.
//
// Every ANCHORED road carries its own `roomLen` (= L / nodes) and divides by that instead. This is
// reached only by the legacy local frame: routes built with no anchor, and the hand-made ones in
// the regress suite.
export const TILES_PER_ROOM = 90;

// ── WHICH VOID ROOM AN ODOMETER READING IS IN ────────────────────────────────
// This was `Math.floor(s / TILES_PER_ROOM)` written out in five places, which was fine while the
// road's length was DEFINED as nodes × that constant — the division could not disagree with
// anything. An anchored road is as long as the real gap, so the room length is now a property of
// the route, and five copies of a division against a stale constant would put the cab, the text
// rung, the renderer and the node-crossing handler in four different rooms.
//
// ⚠ CLAMPED AT BOTH ENDS, and the low end is not paranoia — backtracking means `s` can now be
// driven to 0 and a touch below it through float error, and a negative node index reads off the
// front of the chain as `undefined`.
export function roomLenOf(route) { return route?.roomLen || TILES_PER_ROOM; }
export function nodeAt(route, s, cap = route?.nodes) {
  const n = Math.max(1, cap | 0);
  return Math.max(0, Math.min(n - 1, Math.floor(s / roomLenOf(route))));
}
// The inverse — where a room STARTS, in tiles. Used to place a resumed rig back on the road.
export function sOfNode(route, node) { return Math.max(0, node | 0) * roomLenOf(route); }

// Half-width of the PAVED corridor, in tiles. Past this you are off the road — which is a thing you
// may do (see OFFROAD_R below), not a thing that stops you. It is deliberately generous, because a
// road you keep falling off is a road nobody enjoys holding.
export const CORRIDOR_R = 6;

// ── HOW WIDE THE ROAD IS, AND WHY THAT IS A FUNCTION OF `s` ──────────────────
// It was one constant, and one constant is what made the join read wrong. A city street is one tile
// across; the highway was 2.4; and because a corridor cell either is carriageway or is not, the
// change happened between two adjacent tiles — you drove off a two-lane street and were abruptly on
// something four lanes wide, with nothing in between. Roads do not do that. They taper.
//
// So the paved half-width RAMPS: narrow where it meets the map, opening to full width over the
// first `RAMP_LEN` tiles, and closing again on the approach to the far end — because you arrive at
// a town as well as leaving one, and `d` measured from the NEARER end gets both from one expression.
// Nothing in the renderer had to learn about it: every tile has always shipped its own `road_w` and
// the markings have always been scaled off that (see `RK` in drawGroundSurfaces), so a width that
// changes down the road is a width that changes down the road.
//
// ⚠ THE NARROW END IS BOUNDED BY THE 8-CONNECTIVITY INVARIANT, NOT BY TASTE. A band one tile across
// rasterises into tiles that touch only at their corners the moment the centreline runs diagonally,
// and the highway comes apart into a dotted line of squares. `RAMP_R` is therefore as narrow as the
// ramp can be rather than as narrow as a street is; regress flood-fills the whole paved set and
// demands one 8-connected piece, at every width the taper passes through.
export const PAVED_R = 0.95;   // full half-width — 1.9 tiles. Was 1.2; "smaller" was the note.
// The graded strip beside the carriageway. Exported because the far-field renderer draws the same
// two bands from a hundred tiles up (roadnet.js farRoadLines), and a second copy of this number
// would be a road whose shoulder was a different width depending on how far away you were standing.
export const SHOULDER_W = 1.2;
const RAMP_R = 0.62;           // …where it meets the map
const RAMP_LEN = 26;           // tiles the taper runs over
// LANES ARE SHIPPED, NOT INFERRED. The renderer would otherwise need this file's two width
// constants to turn a half-width back into a lane count, which is the second copy of a number that
// the `road_t`/`road_w` note further down exists to prevent.
const LANES_FULL = 4, LANES_RAMP = 2;
// ⚠ THE WIDTH IS THE HIGHWAY TYPE'S NOW (client/shared/highways.js), eased across a change of type,
// and still tapered where the road meets the map. A route with no typed segments is a `branch`,
// which is 0.95 / four lanes / dirt — exactly the road that shipped before types — so every legacy
// and hand-made route is unchanged.
export function pavedAt(route, s) {
  const L = route?.L ?? 0;
  const d = Math.min(s, Math.max(0, L - s));            // distance from whichever end is nearer
  const k = d >= RAMP_LEN ? 1 : Math.max(0, d) / RAMP_LEN;
  const full = halfWidthAt(route, s), end = Math.min(RAMP_R, full);
  return end + (full - end) * k;
}
export function lanesAt(route, s) {
  const t = typeAt(route, s), full = t.lanes;
  if (full <= LANES_RAMP) return full;
  const k = (pavedAt(route, s) - RAMP_R) / Math.max(1e-6, t.half - RAMP_R);
  return Math.max(LANES_RAMP, Math.min(full, Math.round(LANES_RAMP + (full - LANES_RAMP) * k)));
}
// Whether the road is unsurfaced here, by its type.
export const dirtAt = (route, s) => typeAt(route, s).dirt !== false;
// Whether the surface UNDER THIS TILE is dirt: a dirt road everywhere, and a paved one where it has
// broken up past mending (conditionAt over BROKEN_TO_DIRT), so the highway runs from sound tarmac
// through patched and cracked into stretches gone back to dirt and out again. The edge is noised by
// the tile, so the tarmac ends raggedly across a few tiles instead of on one line. Look only: the
// terrain stays 'road' (see the ⚠ where the flag is written).
export const BROKEN_TO_DIRT = 0.8;
export function surfaceDirtAt(route, s, x, y) {
  if (dirtAt(route, s)) return true;
  return conditionAt(route, s) + (hnoise2(x * 0.71 + 3.1, y * 0.71 - 8.4) - 0.5) * 0.14 > BROKEN_TO_DIRT;
}

// HOW FAR GONE THE ROAD IS HERE, 0 (still good) to 1 (broken up). A slow drift along the road's own
// length, seeded on the road, so a stretch is good or bad for tens of tiles at a time the way a real
// neglected highway is — one contractor's section held, the next did not. A trunk wears a little
// better than a branch, because it was built heavier. The renderer turns it into three looks.
const COND_F = 0.028;   // ≈ one change of character every 35 tiles
// ⚠ KEYED TO THE GROUND, NOT THE JOURNEY. Worked out along each road's own length, the stretch out
// of Coldwater that Routes 1, 2 and 3 share came out in three different states depending on which
// route you were driving. The tarmac is one road; its state is a function of where it is.
export function conditionAt(route, s) {
  const p = corridorPos(route, s, 0);
  const n = hnoise2(p.x * COND_F, p.y * COND_F) * 0.75 + hnoise2(p.x * COND_F * 3.1 + 41.3, p.y * COND_F * 3.1 - 13.7) * 0.25;
  const base = typeNameAt(route, s) === 'trunk' ? -0.08 : 0;
  return Math.max(0.02, Math.min(1, (n - 0.28) * 2.1 + base));
}

// The first `sEnd` tiles of a route — where a slip road leaves a trunk, the trunk up to that point.
// The legs are the trunk's own, so the stretch the slip road shares IS the trunk's tarmac.
export function sliceRoute(route, sEnd, sStart = 0) {
  const b0 = Math.max(0, Math.min(route.L, sStart)), e = Math.max(b0, Math.min(route.L, sEnd));
  const legs = [];
  for (const l of route.legs) {
    if (l.s1 <= b0) continue;
    if (l.s0 >= e) break;
    const a = Math.max(l.s0, b0), z = Math.min(l.s1, e), cut = a - l.s0;
    legs.push({ ...l, x0: l.x0 + l.ux * cut, y0: l.y0 + l.uy * cut, len: z - a, s0: a - b0, s1: z - b0 });
  }
  const out = { ...route, legs, L: e - b0, bends: (route.bends || []).filter((q) => q.s >= b0 && q.s < e).map((q) => ({ ...q, s: q.s - b0 })),
    index: undefined, signs: [], branches: [] };
  // A slice of a road that is already typed keeps its types, clipped to the slice.
  if (route.segments?.length && route.segments[0].s0 != null) {
    out.segments = route.segments
      .filter((g) => g.s0 + g.L > b0 && g.s0 < e)
      .map((g) => { const a = Math.max(g.s0, b0), z = Math.min(g.s0 + g.L, e); return { ...g, s0: a - b0, L: z - a }; });
  }
  return out;
}
// HOW FAR OFF THE ROAD YOU CAN ACTUALLY GO, as a multiple of the paved half-width.
//
// The corridor used to end at `R`: past six tiles of centreline you were BOGGED, stalled, and put
// back on the shoulder by the engine. That was a wall wearing a penalty's clothes — the one thing
// rule 3 at the top of the plugin says the edge of the road must never be.
//
// It is a real verge now. Out to `OFFROAD_R` there is ground, and you may drive on it: slowly,
// badly, and at a cost that lands almost entirely on the tyres, which is what open country does to
// a truck. Only past THAT is there nothing at all — and there has to be an end, because the
// corridor is synthesised around a line and beyond some width there is no geometry to stand on.
// Far enough out that reaching it is a decision rather than a wobble.
export const OFFROAD_R = CORRIDOR_R * 4;
const TURN_IN_MARGIN = 1.15;   // a slip road's arc, as a multiple of the fold radius

// ── Tiles into kilometres ───────────────────────────────────────────────────
// A distance a driver reads has to be in the units a driver thinks in, and until the signs went up
// nothing out here ever had to say one out loud — the `route` verb printed TILES, which is an
// engine unit that leaked into a player-facing line because nobody had needed another. Roads read
// km since world-scale.md phase 2; they read miles before.
//
// THE CONVERSION MOVED TO client/shared/road-units.js AND IS RE-EXPORTED HERE, so every server-side
// importer of it is unchanged. It had to move because the third surface that prints it — the GPS
// strip on the dash — is drawn in the browser and could not import a server plugin, so it carried
// its own `/12` and quietly printed a quarter of the real figure. See that file for the full note.
// ⚠ IMPORTED AS WELL AS RE-EXPORTED. `export … from` forwards a binding to this module's consumers
// without putting it in this module's own scope — so `rowsAt` below, which calls `roadKm` to word
// a sign, threw ReferenceError the first time a road was built WITH a plan. Every test that passed
// no plan built no signs and never touched it.
export { roadKm } from '../../client/shared/road-units.js';
import { wildlandsAt, highGroundAt, groundTierAt, reliefGrid, wildGroundAt } from '../../client/shared/wildlands.js';
import { routeOnGrid, cumLengths, polyLength, pointAtLength, progressOn } from '../../client/shared/relief-route.js';
import { halfWidthAt, typeAt, segmentAt } from '../../client/shared/highways.js';
const typeNameAt = (route, s) => segmentAt(route, s)?.type || 'branch';
import { roadKm } from '../../client/shared/road-units.js';
import { tripM } from '../../client/shared/world-scale.js';
import { highTerrainAt, hnoise2 } from '../../client/shared/landform.js';   // the same field the floor shades off — see HIGH_OFF below
import { plazaOn, plazaCell, plazaRoadFlags } from './plaza.js';
import { hashSeed, mulberry32 } from '../../server/engine/rng.js';
// ⚠ ONE DEFINITION OF WHERE THE TRAIL RUNS. voidwalking lays its rooms at this offset and the road
// names the band it crosses, so the two would disagree the first time either was tuned if this were
// copied. The edge is one-way and already exists (trucking imports voidwalking, never the reverse).

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length) % arr.length];

// ── Route geometry ───────────────────────────────────────────────────────────
// The road is a CURVE: a heading integrated along arc length and sampled into short straight
// segments. It used to be a polyline of axis-aligned legs — long southbound runs broken by hard
// 90° jogs — on the stated grounds that the renderer's road pass could only paint lane markings
// toward connected tile EDGES, so a diagonal would come out as a staircase of hairpins. That was
// true of the icon (`rd`), and it is still true of the icon. It was never true of the PAINT: the
// marking primitives in drawGroundSurfaces (`stripeA`/`dashedA`) take an arbitrary axis vector and
// only ever got handed [1,0] or [0,1]. So the bend now lives in a heading we ship per tile
// (`flags.road_deg`), the icon stays axis-aligned as a fallback, and the road can actually turn.
//
// ⚠ THE MINIMUM TURN RADIUS IS A CORRECTNESS INVARIANT, NOT A TASTE SETTING. Every cell out here
// is classified by its DISTANCE FROM THE CENTRELINE, out to OFFROAD_R. Curve tighter than that
// radius and the verge band folds through itself: two distant parts of the same route claim the
// same tile, `locate` answers with whichever is nearer, and the odometer jumps backwards through
// the fold. So MIN_RADIUS must stay comfortably above OFFROAD_R — which is also just what a
// highway looks like. Regress asserts it.
const SEG = 4;              // tiles of arc length per sampled segment — the polyline's resolution
const MIN_RADIUS = 110;     // tiles — the tightest bend the road may ever hold (see the ⚠ above)
const STRAIGHT_MIN = 90;    // tiles — the shortest straight between two bends
const STRAIGHT_VAR = 150;   // …plus up to this much more
const ARC_MIN = 60;         // tiles — a bend shorter than this reads as a twitch, not a sweeper
const ARC_VAR = 130;
// The leash. Nodes are just buckets of `s`, so the road is free to wander anywhere it likes — but a
// route that wandered without limit would eventually double back and hand `locate` two answers for
// one tile. So the heading may never stray further than HOME_MAX from due south.
//
// ⚠ THE LEASH IS APPLIED WHEN A BEND IS CHOSEN, NEVER WHILE ONE IS DRIVEN. The first cut pulled the
// heading back toward south a little every tile, which is the obvious way to write it and quietly
// ruins the whole feature: a continuous correction means the STRAIGHTS are not straight either, so
// the wheel is never still, and the bends stop reading as events because everything is a bend. Past
// HOME_BIAS the next bend simply has to turn back, which keeps a straight perfectly straight and
// still guarantees the road comes home.
const HOME_MAX = 46;        // degrees — a bend is cut short rather than stray further than this
const HOME_BIAS = 24;       // degrees — past here the next bend must turn back toward south

const D2R = Math.PI / 180, R2D = 180 / Math.PI;

// How much longer than the straight line an anchored road is allowed to get before the builder
// gives up and lands it. A real highway across open ground runs maybe 15-25% long; this is the
// runaway cap, not the target — the leash decides the actual figure, and a road that hits this
// bound is a road whose wander never converged, which the arrival tail then rescues.
// ⚠ IT IS ALSO THE ONLY DIAL FOR "hauls are too short now". Raising it does not lengthen the road
// on its own (the leash still homes); moving the regions apart is what lengthens a haul. See the
// note on corridorFor.
const MAX_SINUOSITY = 1.6;

// Compass bearing of a vector in corridorFor's own convention (ux = sin θ, uy = −cos θ, so +y is
// due south). Hoisted deliberately: `bearingOf` further down this file is a const arrow declared
// AFTER corridorFor, so calling it from there would be a temporal-dead-zone throw at build time.
function bearingDegOf(vx, vy) { return (Math.atan2(vx, -vy) * R2D + 360) % 360; }
// Fold a degree difference into (−180, 180]. See the ⚠ in the build loop for why an anchored road
// cannot do without this and the old fixed-nominal road could.
function wrapDeg(d) { return ((d % 360) + 540) % 360 - 180; }

// Build the route for one crossing. Pure: same arguments always give the same road.
//   voidKey   region key the crossing leaves from (e.g. 'region_coldwater')
//   destKey   destination limb key from that void's `dests` (e.g. 'reach')
//   window    the weekly window (voidwalking's currentWindow())
//   nodes     how many void rooms the chain holds — the road is exactly that long
//   trunkNodes  how many of those rooms are the SHARED trunk, before the fork
//
// THE TRUNK IS ONE ROAD, NOT TWO THAT HAPPEN TO START TOGETHER. Every destination out of a void
// shares its first `trunk` rooms (plugins/voidwalking builds them once and hangs a limb per dest
// off the last one), so the tarmac over those rooms must be IDENTICAL whichever way you are
// eventually going. The first cut seeded the whole polyline on `destKey`, which meant the two
// roads out of Coldwater diverged from the gate — and that is not a cosmetic difference: changing
// your mind at the fork would have teleported the rig sideways onto a road that had been somewhere
// else the whole way. So the trunk is seeded WITHOUT the destination and the limb with it, and a
// leg is never allowed to straddle the boundary — which also puts a real bend at the junction,
// because the limb opens on a jog.
//   plan      the crossing as a whole — { origin, dests: [{ key, name, nodes }] }, every limb of it
//             including this one. See the note on `branches` below. Omitted (or null) builds a bare
//             road: no sibling limbs, no signs. The recursive call that builds each sibling passes
//             nothing, which is what stops this recursing forever.
//   anchor    { x0, y0, x1, y1 } in REAL WORLD TILES — the rim tile the road leaves from and the
//             tile it must arrive at. Omitted builds the legacy LOCAL frame: origin (0,0), heading
//             due south, length nodes × TILES_PER_ROOM.
//
// ── WHY THE ROAD IS ANCHORED, AND WHAT IT COSTS ──────────────────────────────
// The corridor used to be built in a frame of its own: start at (0,0), point due south, run for
// exactly nodes × 90 tiles. That draws a perfectly good road and it makes the game disagree with
// itself, because the truck was then the only thing in the world using those coordinates. A pilot
// over the same waste, a walker in the same crossing and a driver on the same road each had a
// different idea of where "here" was, and no two of them could be converted into each other.
//
// So the road is laid between two REAL tiles: the rim zone you drove off, and the destination
// zone's own grid coordinate. One consequence is worth stating rather than discovering: THE ROAD
// IS NOW AS LONG AS THE GAP ACTUALLY IS. Coldwater's south rim and the Reach are 95 tiles apart,
// not the 720 that `length: 8` produced, so hauls are much shorter until the regions are moved
// apart or MAX_SINUOSITY is dialled up. That is a tuning problem and is deliberately left as one —
// a road that lies about where it is cannot be tuned into honesty first.
//
// ⚠ THE LEASH IS RE-CENTRED, NOT REMOVED, AND THAT IS WHAT MAKES THE ROAD ARRIVE. In the local
// frame `off` was the heading's deviation from due south — a FIXED direction, which is precisely
// why the road needed a fixed length to stop at. Anchored, `off` is the deviation from the bearing
// to the TARGET, recomputed every segment. The existing HOME_BIAS/HOME_MAX rules then do the
// homing for free: a road that has strayed past the bias must turn back toward the target, and
// "toward the target" gets more specific the closer it gets. There is no separate convergence
// term and no blend weight — the leash was always a homing device, it was just homing on a
// compass point instead of on a place.
// ── THE WALKING TRAIL, AS ITS OWN PATH ───────────────────────────────────────
//
// The trail used to be an OFFSET: a lateral displacement of the road's own arc-length parameter. That
// is fine for saying where a walker is beside a truck and it makes one thing impossible — an offset
// follows the road round every bend by construction, so it can never be shorter than the road.
//
// It is two things now, and the split is the point:
//
//   • the SHADOW — a polyline that follows the road at a lateral offset, swinging in to touch it at
//     every camp. This is the SPINE of a crossing: the rooms a walker walks by default and the chain
//     a driver's odometer maps onto, so it stays a simple ordered line from gate to gate.
//   • the CUTS — the chord between two consecutive camps, over whatever the road went round. A cut is
//     a BRANCH off the spine that rejoins it, not a replacement for it.
//
// ⚠ BOTH EXIST AT ONCE, AND THAT IS WHAT MAKES A CUT A DECISION. It used to be one or the other,
// seeded: the week decided whether you got a shortcut. Now the week decides which shortcuts are OPEN
// and you decide whether to take one — distance on one side, risk on the other. It is also what keeps
// the promise that a refused cut is a loss and never a dead end: the long way round is always there,
// because the spine never stopped being the spine.
//
// ⚠ A CAMP IS WHERE THE ROAD IS BACK ON COURSE, AND THAT IS WHY ANY OF THIS SAVES DISTANCE. Camps used
// to sit at a fixed spacing, which puts one wherever the arc-length lands — INCLUDING IN THE MIDDLE OF
// A DETOUR. Because the trail must touch every camp it then walked round the mesa as dutifully as the
// road did, and the whole model measured a few per cent LONGER than the road. Anchoring them where the
// road's heading matches the bearing to its far gate puts them at the ENDS of detours, so the chord
// between two of them crosses what the road avoided.
const TRAIL_STEP = 4;           // how finely the trail is sampled, in tiles
const TRAIL_OFFSET = 6;         // how far off the centreline the trail runs between camps
const CAMP_OFFSET = 3;          // …and how close it comes at one: inside pulling-over range
const CAMP_WIDTH = 5;           // the length of the swing in, each side
const ON_COURSE_DEG = 10;       // how close to the bearing counts as "back on course"
const CAMP_MIN_FRAC = 0.18;     // camps no closer together than this much of the crossing
const CAMP_MIN_TILES = 30;
const CUT_OPEN_CHANCE = 0.75;   // how often a cut that EXISTS is walkable this window
const CUT_MIN_GAIN = 0.02;      // and it has to save something, or it is just a different walk

export function campsOf(route) {
  if (route._camps) return route._camps;
  const out = [0];
  const last = route.legs[route.legs.length - 1];
  const brg = route.legs.length
    ? bearingDegOf(last.x0 + last.ux - route.legs[0].x0, last.y0 + last.uy - route.legs[0].y0)
    : 180;
  const gap = Math.max(CAMP_MIN_TILES, route.L * CAMP_MIN_FRAC);
  for (const leg of route.legs) {
    if (Math.abs(wrapDeg(leg.deg - brg)) >= ON_COURSE_DEG) continue;
    if (leg.s0 - out[out.length - 1] < gap) continue;
    if (route.L - leg.s0 < gap * 0.5) continue;
    out.push(leg.s0);
  }
  out.push(route.L);
  route._camps = out;
  return out;
}

function campPhase(route, s) {
  let best = Infinity;
  for (const c of campsOf(route)) { const d = Math.abs(s - c); if (d < best) best = d; }
  return best;
}

// The trail's lateral offset at a point on the road. Smooth: a path that jumped from six tiles out to
// three between one tile and the next is a corner rather than a track.
export function trailOffsetOn(route, s) {
  const d = campPhase(route, s);
  if (d >= CAMP_WIDTH) return TRAIL_OFFSET;
  const k = 0.5 - 0.5 * Math.cos((d / CAMP_WIDTH) * Math.PI);
  return CAMP_OFFSET + (TRAIL_OFFSET - CAMP_OFFSET) * k;
}
export function isCampOn(route, s) { return campPhase(route, s) < 1.5; }

// The trail: the shadow spine, the camps on it, and every cut that branches off it.
//
// Returns { pts, L, camps: [d…], cuts: [{ fromD, toD, len, saves, open }] } where every `d` is a
// distance along the SHADOW, because that is what a room index is.
export function trailFor(route, seedKey, window) {
  if (!route?.legs?.length || !(route.L > 0)) return null;
  const onRoad = (s) => { const p = corridorPos(route, s, trailOffsetOn(route, s)); return { x: p.x, y: p.y }; };
  const anchors = campsOf(route);

  // The shadow, sampled end to end, remembering where each camp fell along it.
  const pts = [{ ...onRoad(0), s: 0, wayside: true }];
  const campD = [0];
  let L = 0, prev = pts[0];
  const push = (p, wayside) => {
    L += Math.hypot(p.x - prev.x, p.y - prev.y);
    pts.push({ ...p, wayside });
    prev = p;
    return L;
  };
  for (let a = 0; a < anchors.length - 1; a++) {
    for (let s = anchors[a] + TRAIL_STEP; s < anchors[a + 1]; s += TRAIL_STEP) push({ ...onRoad(s), s }, false);
    campD.push(push({ ...onRoad(anchors[a + 1]), s: anchors[a + 1] }, true));
  }

  // The cuts: one candidate per pair of consecutive camps, kept only where the chord genuinely saves
  // something. ⚠ Whether it is OPEN is seeded per window; whether it EXISTS is geometry. Those are
  // different questions and conflating them is what made the week, rather than the player, decide.
  const rng = mulberry32(hashSeed(`${seedKey}|${window}|cuts`));
  const cuts = [];
  for (let i = 0; i < campD.length - 1; i++) {
    const fromD = campD[i], toD = campD[i + 1];
    const a = trailPos({ pts, L }, fromD), b = trailPos({ pts, L }, toD);
    if (!a || !b) continue;
    const chord = Math.hypot(b.x - a.x, b.y - a.y);
    const arc = toD - fromD;
    const roll = rng();
    if (!(arc > 0) || chord >= arc * (1 - CUT_MIN_GAIN)) continue;
    cuts.push({ fromD, toD, len: chord, saves: arc - chord, open: roll < CUT_OPEN_CHANCE,
      a: { x: a.x, y: a.y }, b: { x: b.x, y: b.y } });
  }
  return { pts, L, camps: campD, cuts };
}

// A point a given distance along a polyline. `d` is in tiles from the origin gate.
export function trailPos(trail, d) {
  const pts = trail?.pts;
  if (!pts?.length) return null;
  if (d <= 0) return { ...pts[0] };
  let acc = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const seg = Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].y - pts[k].y);
    if (acc + seg >= d) {
      const t = seg > 0 ? (d - acc) / seg : 0;
      const near = t < 0.5 ? pts[k] : pts[k + 1];
      return {
        x: pts[k].x + (pts[k + 1].x - pts[k].x) * t,
        y: pts[k].y + (pts[k + 1].y - pts[k].y) * t,
        wayside: near.wayside === true,
      };
    }
    acc += seg;
  }
  return { ...pts[pts.length - 1] };
}
// ── THE COUNTRY THE ROAD CROSSES ─────────────────────────────────────────────
//
// An anchored road follows a line found across the carved relief before it is built
// (client/shared/relief-route.js; docs/proposals/wildlands-relief.md): down the valley floors,
// clear of the raised ground the corridor turns into massifs (`highGroundAt`, in corridorAt). The
// builder still lays arcs and straights under every invariant it always had; what changes is what
// it aims at. It used to steer round a seeded scatter of discs nobody could see while the massifs
// beside it came from a different field, so a road swerved round empty desert and then ran through
// a mesa with a slot cut in it.
//
// ⚠ THE PATH IS THE COUNTRY'S, NOT THE WEEK'S. It depends on the two gates alone, so every week's
// road runs down the same valley and only its wander inside the valley re-rolls.
//
// ⚠ AND IT ONLY EXISTS ON AN ANCHORED ROAD. An unanchored corridor is the legacy local frame with no
// real coordinates under it, and every pinned regress case is built on one, so it has no path and
// builds exactly as it always did.
const PATH_LOOK = 0.8;    // the aim point runs this many minimum radii ahead along the path
const PATH_TOL = 4;         // degrees off the aim point before the road starts a bend for it
const PATH_SLACK = 1.25;  // the length cap is at least this many times the path's own length
const paths = new Map();
export function reliefPathFor(anch) {
  if (!anch) return null;
  const k = `${anch.x0},${anch.y0},${anch.x1},${anch.y1}`;
  if (paths.has(k)) return paths.get(k);
  const G = reliefGrid();
  const pts = G ? routeOnGrid(G, [anch.x0, anch.y0], [anch.x1, anch.y1], G.roads) : null;
  const out = pts ? { pts, cum: cumLengths(pts), L: polyLength(pts), stepped: !!pts.stepped, squeezed: !!pts.squeezed } : null;
  if (paths.size > 256) paths.clear();
  paths.set(k, out);
  return out;
}

export function corridorFor(voidKey, destKey, window, nodes, trunkNodes = 0, plan = null, anchor = null, seedKey = null) {
  const dests = plan?.dests || null;
  const n = Math.max(1, nodes | 0);
  const anch = anchor && [anchor.x0, anchor.y0, anchor.x1, anchor.y1].every(Number.isFinite)
    && Math.hypot(anchor.x1 - anchor.x0, anchor.y1 - anchor.y0) >= SEG ? anchor : null;
  // Unanchored keeps the exact legacy numbers, so every caller not yet taught about real
  // coordinates — and every regress case built on the old frame — behaves as it always did.
  // Anchored, the true length is not known until the road has been built, so `L` is a CAP while
  // building and the real arc length is written back onto the route at the end.
  const straight = anch ? Math.hypot(anch.x1 - anch.x0, anch.y1 - anch.y0) : 0;
  // The valley this road follows, and the cap: a path that has to go round something is allowed
  // to be as long as the way round, or the cap would cut it off and land it through the rock.
  const path = reliefPathFor(anch);
  const L = anch ? Math.max(straight * MAX_SINUOSITY, path ? path.L * PATH_SLACK : 0) : n * TILES_PER_ROOM;
  // ── THE BENDS HAVE TO SCALE WITH THE ROAD ────────────────────────────────────
  // ARC_MIN, STRAIGHT_MIN and MIN_RADIUS are absolute tile counts chosen for a 720-tile haul, where
  // a 60-tile arc is a sweeper you barely notice. Anchored to the real gap, Coldwater→Reach is 95
  // tiles — so ONE minimum arc was two thirds of the entire journey, the road thrashed from side to
  // side, and it overran the sinuosity cap and had to be cut off and landed by the tail rather than
  // arriving under its own steam. Same numbers, different road: the constants were never absolute,
  // they were a proportion of a length that used to be fixed.
  //
  // ⚠ THE RADIUS FLOOR IS THE FOLD INVARIANT AND IS NOT NEGOTIABLE. Cells are classified by
  // distance from the centreline out to OFFROAD_R, so a bend tighter than that band folds the verge
  // through itself and `locate` hands out two answers for one tile — the odometer then jumps
  // backwards through the fold. Scaling the radius down for a short road is fine; scaling it below
  // the band is the one thing that breaks the geometry, so it is floored well clear of it.
  const bendK = anch ? Math.max(0.15, Math.min(1, straight / (8 * TILES_PER_ROOM))) : 1;
  const arcMin = ARC_MIN * bendK, arcVar = ARC_VAR * bendK;
  const straightMin = STRAIGHT_MIN * bendK, straightVar = STRAIGHT_VAR * bendK;
  const minRadius = Math.max(OFFROAD_R * 1.8, MIN_RADIUS * bendK);
  const trunkL = Math.max(0, Math.min(L, anch
    ? L * (Math.min(n, Math.max(0, trunkNodes | 0)) / n)   // the same FRACTION of the road, in real tiles
    : (trunkNodes | 0) * TILES_PER_ROOM));
  // ⚠  OVERRIDES THE IDENTITY OF THE ROAD, and null keeps the legacy strings EXACTLY.
  // A segment of the network is seeded on what it IS — a spoke on its gate, so every road leaving
  // that gate lays the same tarmac; a middle on the PAIR of gates, so both directions are one road.
  // Written as a branch rather than as a template with a default, because the old strings are what
  // every pinned road in the regress suite was built from and they have to survive character for
  // character.
  const trunkRng = mulberry32(hashSeed(seedKey ? `${seedKey}|${window}|trunk` : `${voidKey}|${window}|trunk`));
  const limbRng = mulberry32(hashSeed(seedKey ? `${seedKey}|${window}|corridor` : `${voidKey}|${destKey}|${window}|corridor`));
  let prog = 0, pathArc = false;   // how far along the path the road has got, and whether this arc is one it chose
  const legs = [];
  const bends = [];           // the s each ARC begins at — where the road changes direction (see signsFor)
  let s = 0, x = anch ? anch.x0 : 0, y = anch ? anch.y0 : 0;
  // Unanchored: due south, as it always was. Anchored: straight at the target — which is the same
  // statement ("point down the corridor") made about a real place instead of a compass bearing.
  let hdg = anch ? bearingDegOf(anch.x1 - anch.x0, anch.y1 - anch.y0) : 180;
  // ⚠ A ROAD THAT LEAVES ANOTHER ROAD STARTS ON ITS HEADING (`anchor.h0`). Started "straight at the
  // target" it would meet the road it leaves at whatever angle the target lies at, and a seam
  // sharper than the verge band can fold is the odometer jumping backwards. So it starts where the
  // road it leaves points and TURNS IN at the minimum radius until it faces its target, then builds
  // as any road does. The turn-in is one arc, the tightest the road may hold: a slip road.
  let turning = false, turnedIn = false;
  if (anch && Number.isFinite(anch.h0)) { hdg = ((anch.h0 % 360) + 360) % 360; turning = true; }
  let hold = 0, kappa = 0;    // tiles left in the current straight-or-arc, and its curvature (°/tile)
  let forkedAt = -1;          // the s the fork bend was armed at, so it is armed exactly once
  // ── ANCHORED, THE ROAD STOPS WHEN IT GETS THERE ──────────────────────────────
  // Not when a tile count runs out: `L` is only a runaway cap (see MAX_SINUOSITY), and the real
  // terminator is getting close enough that the wander has nothing left to contribute.
  //
  // ⚠ "CLOSE ENOUGH" IS THE TURN RADIUS, AND THAT IS GEOMETRY RATHER THAN TASTE. A curve cannot
  // converge on a point tighter than the circle it is able to draw. Terminating at a fixed few
  // tiles put the builder into a LIMIT CYCLE: the road homed beautifully to about eight tiles out
  // and then orbited the destination for the rest of its budget, sweeping a full 360° of heading
  // and never getting closer, because every correction it made was on a 43-tile radius around an
  // 8-tile miss. It only ever arrived because the cap ran out and the tail below dragged it in —
  // so every anchored road ended with a hard kink nothing had chosen.
  //
  // Once inside the radius the honest thing is to stop steering and run straight in, which is also
  // what a real road does on the approach to somewhere.
  const approach = Math.max(SEG, minRadius * 1.05);
  const reached = () => anch && Math.hypot(anch.x1 - x, anch.y1 - y) <= approach;
  while (s < L && !reached()) {
    const onTrunk = s < trunkL;
    const rng = onTrunk ? trunkRng : limbRng;
    // The direction the leash is measured against. Unanchored that is due south for ever, which is
    // what made the old road need a fixed length. Anchored it is the bearing to the target FROM
    // WHERE WE NOW ARE, so every segment re-aims and the same leash becomes the homing.
    let nominal = anch ? bearingDegOf(anch.x1 - x, anch.y1 - y) : 180;
    // FOLLOWING THE VALLEY: off the shared trunk and out of any turn-in, the bearing that matters is
    // the one to a point some way ahead along the path, not to the gate. Everything below (the
    // leash, the clamp, the bends) is measured against it unchanged.
    const following = !!path && !onTrunk && !turning;
    if (following) {
      prog = progressOn(path.pts, path.cum, x, y, prog);
      const [lx, ly] = pointAtLength(path.pts, path.cum, prog + minRadius * PATH_LOOK);
      if (Math.hypot(lx - x, ly - y) > 1) nominal = bearingDegOf(lx - x, ly - y);
    }
    // THE FORK IS A BEND YOU CAN SEE FROM THE CAB. Every destination out of a void shares its first
    // `trunk` rooms, so the tarmac over them must be identical whichever way you are eventually
    // going — which means the trunk is seeded WITHOUT destKey and the limb WITH it, and no piece of
    // road may straddle the boundary. The old geometry marked the junction with a forced sideways
    // jog; a curve marks it with a forced hard-as-allowed sweeper in a destination-seeded direction,
    // so the two limbs visibly peel apart at the same tile rather than a room name changing.
    // How far the road currently points off the nominal. ⚠ WRAPPED, which a fixed nominal never
    // needed: `hdg` stayed within a leash-width of 180 so a bare subtraction was safe. A nominal
    // that moves can sit either side of the 0/360 seam, and an unwrapped difference there reads as
    // ~350° off — the leash would slam the road round in the wrong direction at the seam.
    const off = wrapDeg(hdg - nominal);
    if (turning) {
      // Faced round: hold the line from here. A wander bend now would leave the final leg into the
      // entrance at whatever angle the bend had reached, which is how a 47° seam got in.
      if (Math.abs(off) <= 2) { turning = false; turnedIn = true; kappa = 0; hold = path ? SEG : 1e9; hdg = nominal; }
      // The turn-in runs nearer the real limit than a wandering bend: the fold happens at OFFROAD_R
      // (the verge band), and minRadius carries a 1.8x margin meant for bends nobody chose.
      else { kappa = -Math.sign(off) * (1 / (OFFROAD_R * TURN_IN_MARGIN)) * R2D; hold = SEG; }
    }
    if (!turning && !onTrunk && trunkL > 0 && forkedAt < 0 && (L - s) > arcMin) {
      forkedAt = s;
      // ⚠ THE FORK ARC'S LENGTH MUST BE DESTINATION-SEEDED, NOT JUST ITS DIRECTION. Seeding only the
      // direction is the obvious way to write this and it does not work: where the leash forces the
      // turn, BOTH limbs are forced the same way, and a straight preserves heading — so two limbs
      // that leave the trunk on an identical arc then run parallel, tile for tile, for as long as
      // the next straight lasts. They were still one road 200 tiles past the junction. Varying the
      // arc LENGTH per destination makes the two headings differ the moment the bend ends, so the
      // limbs part company at the fork whichever way each of them happens to turn.
      hold = arcMin + Math.floor(limbRng() * arcVar);
      // The limb peels off hard, in a destination-seeded direction — unless that would breach the
      // leash, in which case it peels the other way. ⚠ The TIGHTNESS is seeded too, and that is what
      // actually guarantees the split: where the leash forces both limbs the same way, an identical
      // curvature keeps them on the same tiles until the arc ends, so the roads ran as one for a
      // full void room past the junction. Different curvature means different headings from the
      // first segment, so the limbs splay apart at the fork itself whichever way each one turns.
      const away = Math.abs(off) > HOME_BIAS ? -Math.sign(off) : (limbRng() < 0.5 ? -1 : 1);
      kappa = away * (1 / minRadius) * R2D * (0.5 + limbRng() * 0.5);
      bends.push({ s, fork: true });
    }
    // ⚠ A LANDFORM CUTS THE STRAIGHT SHORT, AND THAT IS HOW A ROAD GOES ROUND SOMETHING.
    // Choosing the DIRECTION of a bend that was going to happen anyway only ever made the road lean
    // away from the country; it never took it round anything, so there was no corner for a walker to
    // cut and the trail could not be shorter than the road. Ending the straight early starts the bend
    // where the rock is, which is what a surveyor would have done.
    //
    // ⚠ IT CHANGES WHEN A BEND BEGINS AND NOTHING ELSE. The leash still clamps the heading, the
    // radius floor still holds, arcs and straights still alternate, and termination is untouched — so
    // the convergence proof and the fold invariant are exactly as they were. A closer look-ahead than
    // the steering one, because this is "it is in front of me now", not "it is somewhere ahead".
    // ⚠ AND THE TURN IS HELD WHILE IT IS STILL BLOCKED. Starting a bend at the rock is half of going
    // round one; the other half is not straightening out again halfway past it because the arc ran to
    // its scheduled length. Extending `hold` while the same obstruction is still ahead and the road is
    // already turning away from it is what makes the detour a detour rather than a swerve.
    // The path bends: start turning now, keep turning while it still bends that way, and stop the
    // moment the road is back on its aim (or has turned past it) rather than at the arc's
    // scheduled length. −1 is left, +1 right.
    const blk = following ? (Math.abs(off) > PATH_TOL ? -Math.sign(off) : 0) : 0;
    if (kappa === 0 && hold > 0 && blk) hold = 0;
    if (kappa !== 0 && blk && Math.sign(kappa) === blk) hold = Math.max(hold, SEG);
    if (kappa !== 0 && pathArc && Math.sign(kappa) !== blk) hold = 0;
    if (hold <= 0) {
      // Straights and bends strictly alternate. Two arcs back to back is a chicane, and nobody
      // builds one of those across a waste.
      if (kappa === 0 && following && !blk) {
        // On a path with nothing to turn for, the straight simply runs on: a bend nobody needed
        // would swing the road off the valley floor toward the rock either side.
        hold = SEG * 2;
      } else if (kappa === 0) {
        hold = arcMin + Math.floor(rng() * arcVar);
        // Curvature is capped at the minimum-radius invariant and then softened. Off a path that is
        // at random, so most bends are gentler than the tightest the road may hold; on one it is as
        // tight as the path's bend asks for.
        const tightness = following ? Math.min(1, Math.max(0.35, Math.abs(off) / 40)) : 0.35 + rng() * 0.65;
        // On a path the bend goes the way the path does. Off one, the leash decides past HOME_BIAS
        // and a coin decides inside it; the HOME_MAX clamp below is what guarantees arrival either way.
        const dir = following ? blk : (Math.abs(off) > HOME_BIAS ? -Math.sign(off) : (rng() < 0.5 ? -1 : 1));
        kappa = dir * (1 / minRadius) * R2D * tightness;
        pathArc = following;
        bends.push({ s, fork: false });
      } else {
        hold = straightMin + Math.floor(rng() * straightVar);
        kappa = 0; pathArc = false;
      }
    }
    // Never let a segment straddle the junction: the trunk's last segment ends exactly on trunkL.
    let len = Math.min(SEG, L - s, hold);
    if (onTrunk && trunkL > 0) len = Math.min(len, trunkL - s);
    if (len <= 0) break;

    const th = hdg * D2R, ux = Math.sin(th), uy = -Math.cos(th);
    legs.push({ s0: s, s1: s + len, x0: x, y0: y, ux, uy, len, trunk: onTrunk, deg: hdg });
    x += ux * len; y += uy * len; s += len; hold -= len;

    hdg += kappa * len;
    // Hard stop at the leash: the bend simply ends early rather than carrying the road round.
    // Measured against the nominal captured at the TOP of this iteration, so the clamp and the
    // decision that produced this segment are talking about the same direction.
    if (turning) {
      // the arc may overshoot by a hair: land it on the target rather than swing back
      const now = bearingDegOf(anch.x1 - x, anch.y1 - y);
      if (Math.sign(wrapDeg(hdg - now)) !== Math.sign(off)) { hdg = now; turning = false; turnedIn = true; kappa = 0; hold = 1e9; }
    } else {
      if (wrapDeg(hdg - nominal) > HOME_MAX) { hdg = nominal + HOME_MAX; hold = 0; }
      if (wrapDeg(hdg - nominal) < -HOME_MAX) { hdg = nominal - HOME_MAX; hold = 0; }
    }
  }
  // ── THE LAST LEG LANDS ON THE TILE, EXACTLY ──────────────────────────────────
  // The loop stops within a segment of the target, which is close but not the same thing. A road
  // that ends "about here" would put the arrival check, the destination sign and the tile the rig
  // is handed to `leaveCorridor` at three slightly different places. So one final straight is laid
  // from wherever the wander finished onto the target itself.
  if (anch) {
    const dx = anch.x1 - x, dy = anch.y1 - y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-6) {
      const ux = dx / len, uy = dy / len;
      legs.push({ s0: s, s1: s + len, x0: x, y0: y, ux, uy, len, trunk: s < trunkL, deg: bearingDegOf(dx, dy) });
      x = anch.x1; y = anch.y1; s += len;
    }
  }
  // ANCHORED, `L` IS WHAT THE ROAD TURNED OUT TO BE — the arc length actually laid down, not the
  // cap it was built under. Everything downstream (the odometer clamp, `legFrac`, the arrival
  // test, the mile boards) reads route.L, so this one assignment is what makes them all agree with
  // the geometry rather than with the estimate.
  const realL = anch ? s : L;
  const route = { voidKey, destKey, window, seedKey, nodes: n, L: realL, R: CORRIDOR_R, legs, trunkL, bends,
    origin: plan?.origin || null,
    // WHAT ONE VOID ROOM IS WORTH, IN TILES. It used to be the global TILES_PER_ROOM, which was
    // correct precisely because the road's length was defined as nodes × that constant. Once the
    // road is as long as the real gap, the two stop being the same number and the ROOM COUNT is
    // what has to stay fixed — the crossing's chain, its encounters and its `zone.entered` calls
    // are all indexed by node, and a road that produced a different number of nodes than the void
    // has rooms would walk a driver off the end of the chain. So a room is a FRACTION of the road.
    roomLen: realL / n,
    // The same factor the bends were scaled by, carried so the SIGN pass can reach it. A board is
    // positioned in absolute tiles (stand SIGN_LEAD back from the bend, no two closer than
    // SIGN_APART, aim the arrow SIGN_LOOK down the road) and every one of those numbers was chosen
    // against a 720-tile haul. On a 98-tile road SIGN_APART alone collapses every board into one
    // and FORK_SPREAD aims the junction arrow past the far end of the road it is describing.
    bendK,
    anchored: !!anch };
  route.index = buildIndex(route);
  // ── THE OTHER LIMBS ARE ROAD, AND THEY WERE NEVER DRAWN ──────────────────────
  // A route is a trunk plus ONE limb, because that is all a driver's odometer runs along. That is
  // right for the physics and it was wrong for the window: `corridorAt` only ever asked this one
  // road what was at a tile, so the two roads you were choosing between at the junction did not
  // exist out the windscreen. The highway came down the trunk, swung once, and ended in open
  // waste — a highway that just stops, which is the one thing a highway never does.
  //
  // So a route carries its SIBLINGS, built from the identical trunk seed (see the note above) and
  // their own limb seeds, and `corridorAt` falls through to them for any tile this road does not
  // claim. Nothing about the drive changes: `locate`, the odometer clamp, the node crossing and
  // the fuel burn all still read `rig.route` and only `rig.route`. What changes is that the fork
  // is a fork you can SEE, and each limb runs off toward its own region instead of stopping.
  //
  // ⚠ THE SIBLINGS ARE BUILT WITHOUT A `dests` TABLE OF THEIR OWN, and that is load-bearing twice
  // over: it terminates the recursion, and it leaves them with no signs. A sign is a thing the
  // road you are ON tells you; sixty signs facing a road nobody is driving are just texture with a
  // per-tile cost.
  //
  // ⚠ AND A SIBLING IS ANCHORED TO ITS OWN DESTINATION, off the SAME origin. Handing it this
  // route's anchor would build three roads to one place — the fork would visibly reconverge — and
  // handing it none would build it in the legacy local frame, dropping a second road across the
  // real world at (0,0). A dest with no coordinates of its own simply falls back to unanchored,
  // which is the same road it has always drawn.
  route.branches = (dests || [])
    .filter((d) => d.key !== destKey && (d.nodes | 0) > 0)
    .map((d) => ({ key: d.key, name: d.name || d.key,
      route: corridorFor(voidKey, d.key, window, d.nodes, trunkNodes, null,
        anch && Number.isFinite(d.x) && Number.isFinite(d.y)
          ? { x0: anch.x0, y0: anch.y0, x1: d.x, y1: d.y } : null) }));
  route.signs = dests ? signsFor(route, dests) : [];
  return route;
}

// ── The signs ────────────────────────────────────────────────────────────────
// WHAT A SIGN IS FOR, out here: not decoration, and not a tutorial. The corridor is a curve across
// a featureless waste with no map, no landmarks and a fork in the middle of it, so the two things a
// driver cannot otherwise know are HOW FAR and WHICH WAY. Everything on a board answers one of
// those and nothing answers anything else.
//
// A row is `{ n, m, a }` — name, KILOMETRES (never tiles; see roadKm), and an arrow index 0-7 measured
// from the DRIVER'S OWN HEADING at that sign, clockwise from straight ahead. So the arrow is what
// a driver sees from the seat rather than a compass bearing they would have to convert.
//
// ⚠ THE ARROW IS TAKEN FROM A LOOK-AHEAD POINT ON THE ROAD, NEVER FROM THE DESTINATION ITSELF. The
// obvious implementation — bearing from the sign to where the road ends — reads plausibly and is
// wrong at exactly the moment a sign matters: both limbs out of Coldwater are leashed within 46° of
// south, so their far endpoints sit within one arrow step of each other and the junction board
// would have pointed BOTH ways ahead. What a driver needs at a junction is which way the road goes
// from HERE, so the bearing is measured to a point LOOK tiles along that road. On a straight that
// still resolves to "ahead", which is the correct answer there.
const SIGN_LOOK = 80;        // tiles down the road the arrow is aimed at
// ⚠ AND THE JUNCTION BOARD HAS TO LOOK FURTHER THAN THAT, or it points every limb straight on. A
// board stands SIGN_LEAD short of the fork, so an 80-tile look lands barely 60 tiles into a bend
// whose radius is 110 — the two roads have separated by about ten degrees at that point, which
// rounds to the same arrow. The limbs are properly apart a couple of hundred tiles down, and THAT
// is the direction a driver at the junction is choosing between. Measured from the fork itself
// rather than from the sign, so moving the board does not silently re-aim it.
const FORK_SPREAD = 210;     // tiles past the junction the fork board's arrows are aimed at
const SIGN_LEAD = 16;        // tiles BEFORE a bend a sign stands — you read it while still straight
const SIGN_APART = 40;       // tiles — two boards closer than this are one board
// Lateral offset: clear of the shoulder (2.4) with enough margin that rounding the post onto a tile
// centre can never push it back onto the graded dirt, and inboard of the structure band (off ≥ 4).
export const SIGN_OFF = 3.4;
// How far off the centreline the country is allowed to stand up. See the ⚠ at the call site:
// this is the half-width of the open corridor the highway and the foot trail (at 6) keep for
// themselves, not a look. Raising it flattens the drive; lowering it eventually walls the road.
export const HIGH_OFF = 7;

// Compass bearing of a corridor-space vector, in degrees, matching corridorFor's heading convention
// (ux = sin θ, uy = −cos θ — so +y is due south).
const bearingOf = (vx, vy) => (Math.atan2(vx, -vy) * R2D + 360) % 360;
// Eight-point arrow, relative to the road's own heading. 0 = straight on, 2 = hard right, 4 = back
// the way you came, 6 = hard left.
function arrowFrom(hdg, vx, vy) {
  if (!vx && !vy) return 0;
  const rel = ((bearingOf(vx, vy) - hdg) % 360 + 540) % 360 - 180;
  return ((Math.round(rel / 45) % 8) + 8) % 8;
}
// The rows one board carries, at odometer `s`.
//
// PAST THE JUNCTION A SIGN STOPS NAMING THE OTHER PLACES, and that is honesty rather than
// tidiness: there is no cutting across out here (see `route`), so a board naming a town you can no
// longer reach is a board that lies. The ORIGIN is on every board, because the one route that is
// always available is the one behind you.
// ⚠ `hdg` IS A PARAMETER BECAUSE THE BOARD HAS TWO FACES. The distances on a sign are a property
// of the ROAD — how far along it a place is — and are the same whichever way you are pointing. The
// ARROWS are not: `a` is measured relative to the driver's own heading, so the identical row read
// from the other side of the board wants a different arrow. Passing the heading in is what lets one
// function author both faces without either of them being a special case of the other.
function rowsAt(route, s, dests, kind, hdg = null) {
  const here = corridorPos(route, s, 0);
  const hd = hdg == null ? here.heading : hdg;
  const rows = [];
  const aim = (r, target) => {
    const p = corridorPos(r, target, 0);
    return arrowFrom(hd, p.x - here.x, p.y - here.y);
  };
  const onTrunk = s <= route.trunkL;
  // Scaled with the road, for the same reason the bends are: a junction arrow aimed 210 tiles
  // past a fork on a road only 98 tiles long is aimed past the destination it is pointing at.
  const k = route.bendK || 1;
  const look = kind === 'fork' ? Math.max(SIGN_LOOK * k, route.trunkL - s + FORK_SPREAD * k) : SIGN_LOOK * k;
  for (const d of dests) {
    const r = d.key === route.destKey ? route : route.branches.find((b) => b.key === d.key)?.route;
    if (!r || (!onTrunk && r !== route)) continue;
    rows.push({ n: signLabel(d.name || d.key), m: roadKm(Math.max(0, r.L - s)), a: aim(r, Math.min(r.L, s + look)) });
  }
  if (s > 4) rows.push({ n: signLabel(route.origin || 'BACK'), m: roadKm(s), a: aim(route, Math.max(0, s - SIGN_LOOK)) });
  // ⚠ AND A BOARD LEADS WITH WHERE YOU ARE GOING, which is what makes the two faces different.
  //
  // The rows were built destinations-first and the origin last, and only the ARROWS were
  // re-measured for the back face — so a driver running back toward Coldwater read a board whose
  // top line was THE REACH, the place behind them, with Coldwater underneath it. Every number and
  // every arrow on it was correct; it was the READING ORDER that was wrong, and a sign is a thing
  // you take the top line off at sixty miles an hour.
  //
  // Sorted rather than branched, because 'ahead' is already answered by the arrow — which is the
  // one field on a row that is about the driver rather than about the road. Straight on and the two
  // bearings count as ahead; a hard left or right at a fork is still a road in front of you, and
  // only the three that point behind you get demoted. The sort is STABLE, so the order among the
  // destinations themselves is untouched and a forward board renders exactly as it did.
  const ahead = (a) => ((a | 0) === 3 || (a | 0) === 4 || (a | 0) === 5 ? 1 : 0);
  rows.sort((p, q) => ahead(p.a) - ahead(q.a));
  return rows;
}
// A board is a fixed-width object and a long name would render as a smear, so names are trimmed
// HERE — once, server-side — rather than in the renderer, so the `route` verb and the board can
// never disagree about what a place is called.
const SIGN_CHARS = 15;
const signLabel = (s) => String(s).toUpperCase().slice(0, SIGN_CHARS);

// Boards for a road that was ASSEMBLED rather than built in one pass. `corridorFor` sets its own at
// the end of construction, which a joined road never goes through — and `joinRoutes` deliberately
// clears them, because a segment's boards were worked out against that segment's own length and
// bends and are wrong the moment it becomes the middle of something longer. So the finished road
// gets its boards once, from the finished geometry, which is the only version of it that is true.
export function attachSigns(route, dests) {
  if (route) route.signs = dests?.length ? signsFor(route, dests) : [];
  return route;
}
function signsFor(route, dests) {
  const at = [];
  const k = route.bendK || 1;
  const apart = SIGN_APART * k, lead = SIGN_LEAD * k;
  const head = Math.max(2, 6 * k), tail = Math.max(4, 12 * k);   // clear of both ends of the road
  const push = (s, kind, exS = null) => {
    const cs = Math.round(Math.max(head, Math.min(route.L - tail, s)));
    if (cs < head || cs > route.L - tail) return;
    if (at.some((p) => Math.abs(p.s - cs) < apart)) return;
    at.push({ s: cs, kind, exS });
  };
  // The gate board comes first so the collapse below can never drop it: a road that names its
  // destinations at the very moment you join it is the difference between a highway and a track.
  push(Math.max(2, 8 * k), 'gate');
  // The junction board, on the trunk, in advance of the fork — a sign AT a junction is a sign you
  // read as you take the wrong one.
  if (route.trunkL > apart) push(route.trunkL - lead, 'fork', route.trunkL);
  // A board just past every point where another route comes in alongside (the route numbers on the
  // road change), so the driver reads the new numbers as the two roads become one. Before the bend
  // boards: a join is a seam, a seam is a bend, and the bend board would otherwise take the spot.
  const segs = route.segments || [];
  for (let i = 1; i < segs.length; i++) {
    const p = (segs[i - 1].nums || []).join('/'), q = (segs[i].nums || []).join('/');
    if (p && q && p !== q && segs[i].s0 != null) push(segs[i].s0 + 3, 'merge');
  }
  for (const bd of route.bends) push(bd.s - lead, bd.fork ? 'fork' : 'bend', bd.fork ? bd.s : null);
  return at
    .sort((a, b) => a.s - b.s)
    .map((p) => {
      // ⚠ A SIGN IS ONE TILE, RESOLVED HERE, NOT A TOLERANCE BAND RESOLVED IN corridorAt. The wreck
      // and the roadside structures match on a band because they are placed in (s, t) and have to
      // survive a curve turning that row of tiles into a diagonal — and a band is fine for a shed,
      // which is a whole tile wide anyway. A board is a post: matched on a band it comes out as
      // three or four identical boards in a row, which reads as a mistake rather than as a sign.
      // So the post is snapped to its tile ONCE, at build time, and the lookup is an equality.
      const at2 = corridorPos(route, p.s, SIGN_OFF);
      // BOTH FACES, AUTHORED HERE. A real motorway board is blank galvanised steel on the back
      // because the other carriageway has boards of its own; this road has one lane each way and one
      // post, so a driver running back toward the origin was passing a board they could not read —
      // and the renderer, mapping the same lettering onto a quad seen from behind, drew it mirrored.
      // The back is the same places at the same distances (a distance along the road does not care
      // which way you face) with the arrows re-measured against the reversed heading, which is the
      // only part of a row that is about the DRIVER rather than about the road.
      // An exit is numbered by the kilometre it leaves at, counted from the gate, the way a real
      // highway numbers its exits by milepost, so the number on the board agrees with the posts.
      const ex = p.exS != null ? roadKm(p.exS) : undefined;
      return { s: p.s, kind: p.kind, ex, x: Math.round(at2.x), y: Math.round(at2.y), deg: at2.heading,
        rows: rowsAt(route, p.s, dests, p.kind),
        back: rowsAt(route, p.s, dests, p.kind, (at2.heading + 180) % 360) };
    })
    .filter((p) => p.rows.length);
}
// ── KILOMETRE POSTS ─────────────────────────────────────────────────────────
// A small green post every MARKER_KM, counted from the start of the road, on the same verge as the
// boards. Built lazily per route object (a WeakMap, so a reversed or sliced copy of a route gets its
// own posts rather than inheriting the original's) and snapped to one tile like a board. A post
// that would land beside a board, a junction or a plaza is left out.
export const MARKER_KM = 5;
const TILES_PER_KM = 1000 / tripM('corridor', 1);
const markerCache = new WeakMap();
export function markersOf(route) {
  if (!route?.legs?.length) return [];
  let out = markerCache.get(route);
  if (out) return out;
  out = [];
  const step = MARKER_KM * TILES_PER_KM;
  const busy = [...(route.signs || []), ...(route.junctions || [])];
  for (let km = MARKER_KM, s = step; s < route.L - 4; km += MARKER_KM, s += step) {
    if (s < 4) continue;
    const p = corridorPos(route, s, SIGN_OFF);
    const x = Math.round(p.x), y = Math.round(p.y);
    if (busy.some((g) => Math.abs(g.x - x) <= 1 && Math.abs(g.y - y) <= 1)) continue;
    if (plazaOn(route, s)) continue;
    out.push({ s, km, x, y, deg: p.heading });
  }
  markerCache.set(route, out);
  return out;
}

// Every board between two odometer readings, for anything that wants to READ one rather than
// render it (the text rung has no windscreen, and a board only a 3-D client can see is a board half
// the players in the game do not have).
//
// ⚠ A SWEPT RANGE, NOT "AM I NEAR ONE". A board is one tile and the two rungs advance the odometer
// at wildly different granularities — the cab reconciles four times a second, the text run covers
// a whole slab of road per tick — so a proximity test would have the cab reading every board and
// the text rung stepping straight over most of them. Asking what was PASSED is the same question
// at both rates.
//
// ⚠ AND THE SWEEP IS UNSIGNED. It used to return nothing at all when `to < from`, which quietly
// meant a driver running back toward the origin passed every board on the road without one of them
// reaching the log — the boards existed only for traffic going one way, on a road that has always
// been drivable both. The RANGE is order-agnostic; which face was read is the caller's business
// (see passSign), because that is a fact about the driver and not about the road.
export function signsBetween(route, from, to) {
  const lo = Math.min(from, to), hi = Math.max(from, to);
  if (!(hi > lo)) return [];
  return (route?.signs || []).filter((g) => g.s > lo && g.s <= hi);
}
// The eight arrows, as words — the same order `arrowFrom` returns, shared by the text rung and by
// anything that has to say an arrow out loud.
export const ARROW_WORDS = ['straight on', 'bearing right', 'right', 'back and right',
  'back the way you came', 'back and left', 'left', 'bearing left'];

// Where is (s, t) in corridor XY? Used to place the truck and to seed the cab's start pose.
export function corridorPos(route, s, t = 0) {
  const cs = Math.max(0, Math.min(route.L, s));
  const leg = route.legs.find(l => cs >= l.s0 && cs <= l.s1) || route.legs[route.legs.length - 1];
  const d = cs - leg.s0;
  // Lateral is perpendicular to travel, and the perpendicular is now the segment's own normal
  // rather than "the other axis". Sign convention: +t is to the RIGHT of travel, matching locate.
  const px = leg.x0 + leg.ux * d + leg.uy * t;
  const py = leg.y0 + leg.uy * d - leg.ux * t;
  return { x: px, y: py, heading: ((leg.deg % 360) + 360) % 360 };
}

// The inverse, and the hot one: for a corridor XY, which segment is it on, how far along, how far
// off? Returns null when the point is on no segment — that is off-corridor, which renders as air.
const OFFROAD_MUL = OFFROAD_R / CORRIDOR_R;   // one road, one width — derived, never written twice
const EPS = 1e-6;

// ── The segment index ────────────────────────────────────────────────────────
// `locate` is called once per window cell per push — about 5,300 cells at the cab's radius — and a
// curved route is ~L/SEG segments, so a 720-tile haul is 180 of them. The old axis-aligned geometry
// had a handful of legs and a linear scan was genuinely cheaper than any index; at 180 segments the
// same scan is ~950k iterations per push, on a tick that also renders. So segments are bucketed
// into a coarse grid once at build time, and each bucket holds every segment whose ±OFFROAD_R band
// touches it. A lookup then tests two or three.
const BUCKET = 32;
const bkey = (bx, by) => `${bx},${by}`;
function buildIndex(route) {
  const m = new Map();
  const pad = route.R * OFFROAD_MUL;
  for (let i = 0; i < route.legs.length; i++) {
    const l = route.legs[i];
    const x1 = l.x0 + l.ux * l.len, y1 = l.y0 + l.uy * l.len;
    const bx0 = Math.floor((Math.min(l.x0, x1) - pad) / BUCKET), bx1 = Math.floor((Math.max(l.x0, x1) + pad) / BUCKET);
    const by0 = Math.floor((Math.min(l.y0, y1) - pad) / BUCKET), by1 = Math.floor((Math.max(l.y0, y1) + pad) / BUCKET);
    for (let bx = bx0; bx <= bx1; bx++) for (let by = by0; by <= by1; by++) {
      const k = bkey(bx, by);
      const arr = m.get(k); if (arr) arr.push(l); else m.set(k, [l]);
    }
  }
  return m;
}

// WHICH BUCKET A WORLD TILE FALLS IN, for a caller holding several routes at once.
//
// The road network (roadnet.js) has to answer "is there any road at this tile" for every cell of a
// pilot's 73×73 window, against every road in the world. Asking each route in turn is one Map get
// per route per cell, and the answer is almost always no — so it merges the routes' own indices
// into one bucket→routes map and needs this to look a tile up in it.
//
// ⚠ IT MUST BE THIS FILE'S BUCKET, not a second copy of 32 somewhere else. A caller bucketing on a
// different grid than `buildIndex` used would miss the routes whose segments sit in the bucket it
// asked for, and the highway would come and go in 32-tile squares.
export function bucketOf(x, y) { return bkey(Math.floor(x / BUCKET), Math.floor(y / BUCKET)); }

// Every bucket a route's centreline passes within `pad` tiles of. `buildIndex` above always pads by
// the full off-road band, which is what `locate` needs; a caller that only cares whether TARMAC
// could be at a tile wants a far tighter one (see the fast path in `composeRoad`). Same grid, same
// key function, so the two indices can be looked up with the same `bucketOf`.
export function routeBuckets(route, pad) {
  const out = new Set();
  for (const l of route.legs || []) {
    const x1 = l.x0 + l.ux * l.len, y1 = l.y0 + l.uy * l.len;
    const bx0 = Math.floor((Math.min(l.x0, x1) - pad) / BUCKET), bx1 = Math.floor((Math.max(l.x0, x1) + pad) / BUCKET);
    const by0 = Math.floor((Math.min(l.y0, y1) - pad) / BUCKET), by1 = Math.floor((Math.max(l.y0, y1) + pad) / BUCKET);
    for (let bx = bx0; bx <= bx1; bx++) for (let by = by0; by <= by1; by++) out.add(bkey(bx, by));
  }
  return out;
}

// ⚠ THE OUTSIDE OF A BEND IS A WEDGE, AND REJECTING ON `d` PUTS A HOLE IN IT. Two consecutive
// segments overlap on the inside of a turn and leave a gap on the outside — a point out there is
// past the end of one segment and before the start of the next, so a strict `0 ≤ d ≤ len` test
// answers null for both and the renderer paints open air in the middle of the highway. So `d` is
// CLAMPED to the segment at internal joints and the true distance to the clamped point is what
// competes. The two genuine ends of the route are NOT clamped, because there the road really does
// stop and extending it would pave the ground before the gate and past the destination.
function locate(route, x, y) {
  // A route built before the index existed (or hand-made in a test) still works — just slowly.
  const near = route.index
    ? route.index.get(bkey(Math.floor(x / BUCKET), Math.floor(y / BUCKET)))
    : route.legs;
  if (!near) return null;
  let best = null, bestDist = Infinity;
  const limit = route.R * OFFROAD_MUL;
  for (const leg of near) {
    const px = x - leg.x0, py = y - leg.y0;
    const raw = px * leg.ux + py * leg.uy;    // along the segment
    const t = px * leg.uy - py * leg.ux;      // perpendicular, +t to the right of travel
    // ⚠ The route's two real ends need an epsilon, and it is not optional. The last segment's own
    // endpoint round-trips to `d = len + 1e-15`, so a bare `d > len` test rejects the final tile of
    // every haul and hands it to the previous segment — the odometer stops one segment short of the
    // destination, which looks like a gameplay bug and is a float comparison.
    if (raw < -EPS && leg.s0 <= 0) continue;
    if (raw > leg.len + EPS && leg.s1 >= route.L) continue;
    const d = raw < 0 ? 0 : raw > leg.len ? leg.len : raw;
    // Distance to the CLAMPED point — inside the segment this is just |t|, and in a joint wedge it
    // is the distance to the joint itself, which is what makes the wedge resolve to the nearer
    // segment instead of to nothing.
    const dist = Math.hypot(raw - d, t);
    // ⚠ THE VERGE IS INSIDE THE GEOMETRY, NOT OUTSIDE IT. Locating out to the off-road limit rather
    // than to the pavement edge is what makes driving off the road DRIVING rather than a stall: the
    // odometer still derives, the node still tracks, the cells still render. What changes out here
    // is the surface under the wheels, and the surface is the punishment.
    if (dist > limit) continue;
    // Nearest centreline wins. The paved answer therefore beats the verge one wherever two
    // segments both claim a tile, so a bend is a road rather than a seam.
    if (dist < bestDist) { bestDist = dist; best = { s: leg.s0 + d, t: t < 0 ? -dist : dist, leg }; }
  }
  return best;
}
export { locate as corridorLocate };

// ── Cell content ─────────────────────────────────────────────────────────────
const VERGE_NAMES = ['The Long Nothing', 'Cracked Hardpan', 'The Rust Flats', 'Ashfall', 'Bone Country'];
// Roadside structures, sparse. Every `bt` here is a type `drawTypeModel` ALREADY has a model for
// (checked against the case list in client/game/js/panels/windshield.js) — so a fuel yard or a
// junkyard comes up out of the haze as itself, with no new art and nothing falling back to a
// generic box. `motel`/`silo`/`shack` were the obvious names and are exactly the ones with no
// model, which is the trap: pick the type off the renderer's list, not off the fiction.
// Spacing is deliberately wide. On a long haul these are EVENTS, not scenery.
const ROADSIDE = [
  { bt: 'fuel_yard', name: 'Last Chance Diesel' },
  { bt: 'diner', name: 'The Greasy Axle' },
  { bt: 'garage', name: 'Wrench In The Works' },
  { bt: 'warehouse', name: 'A Dead Depot' },
  { bt: 'junkyard', name: 'The Boneyard' },
  { bt: 'ruins', name: 'Somebody Lived Here' },
  { bt: 'layover', name: 'The Long Layover' },
  { bt: 'reefer', name: 'A Stalled Reefer' },
];
const ROADSIDE_EVERY = 40;

// ── Wrecks, from real hauls ──────────────────────────────────────────────────
// The roadside props above are seeded scenery: the same eight buildings, in the same places, for
// everybody, forever. These are the opposite — one is left behind every time a driver gives up on
// a rig out here and walks, and it stands on the verge at the exact tile they stopped on.
//
// RAM ONLY, and that is a decision rather than a shortcut. The corridor itself is transient (the
// crossing's rooms are registered and torn down per instance) and the WINDOW rolls weekly, so a
// wreck's own address stops existing on the same clock the road does; persisting it would mean
// writing rows that describe a piece of geometry that no longer exists. What it costs is that a
// restart sweeps the road clean, and what it buys is a road whose wrecks are all from hauls that
// happened this week, to people who are still around to be asked about them.
//
// Keyed by void+dest+window so one week's ghosts never haunt the next week's road, and capped —
// a corridor lined end to end with dead trucks stops reading as "somebody died here" and starts
// reading as a scrapyard.
const WRECKS = new Map();
const WRECK_CAP = 12;
// ── WHAT SEEDS A CELL, ON A ROAD MADE OF SEGMENTS ────────────────────────────
//
// Everything scattered along the road — the verge terrain, the roadside sheds, the wrecks — is
// seeded on the road's identity, and on a joined road that identity is not one thing. A cell on the
// SPOKE out of Coldwater has to roll the same whichever destination this particular driver is bound
// for, or the shared spoke is only shared geometrically and grows different buildings per road. A
// cell on the MIDDLE has to roll the same in both directions, or one road has two sets of scenery.
//
// So the seed is the SEGMENT's, picked by where on the road the cell is. `joinRoutes` records the
// pieces in order; an unjoined road has none and falls back to exactly the string it always used,
// which is what keeps every pinned road in the regress suite byte-identical.
function segSeed(route, s) {
  const segs = route?.segments;
  if (segs?.length) {
    let acc = 0;
    for (const seg of segs) { acc += seg.L; if (s < acc) return seg.seedKey; }
    return segs[segs.length - 1].seedKey;
  }
  return route?.seedKey || `${route.voidKey}|${route.destKey}`;
}
const wreckKey = (route) => `${route.voidKey}|${route.destKey}|${route.window}`;
export function addWreck(route, { s, what, who }) {
  if (!route) return null;
  const key = wreckKey(route);
  // ⚠ OLD WINDOWS GO, BUT NOT THE ONE JUST BEHIND THIS ONE. The key carries the window, so once it
  // has rolled twice an entry is unreachable — `wrecksOn` keys on the live route and can never
  // return it, and nothing else holds a reference. They were simply never dropped, so a long-lived
  // process kept one dead map per route per week that no reader could reach.
  //
  // ⚠ AND THE OBVIOUS SWEEP — "delete every key that is not mine" — IS WRONG, in a way that only
  // shows for an hour a week. A rig that set out before the roll goes on driving a route stamped
  // with the OLD window until it re-derives, so during the overlap two drivers hold live routes on
  // two different windows, and "not mine" has each of them wiping the other's ghosts on every
  // contact. Keeping window−1 costs one extra map per route and makes the rollover uneventful.
  //
  // Swept here rather than on a tick, for the reason everything else in this file is lazy: the road
  // only changes when somebody drives it. Read off the LAST segment rather than with `endsWith`, so
  // a destKey that happens to end in digits can never be mistaken for a window.
  const win = Number(route.window);
  if (Number.isFinite(win)) {
    for (const k of WRECKS.keys()) {
      const w = Number(k.slice(k.lastIndexOf('|') + 1));
      if (Number.isFinite(w) && w < win - 1) WRECKS.delete(k);
    }
  }
  const list = WRECKS.get(key) || [];
  // Side and offset are derived from the tile, not rolled, so the same wreck is in the same place
  // for every driver who comes past it — including the one who left it.
  const at = Math.round(Math.max(0, Math.min(route.L, s)));
  if (list.some(w => Math.abs(w.s - at) < 6)) return null;      // one hulk per spot; they do not stack
  const rng = mulberry32(hashSeed(`${key}|wreck|${at}`));
  list.push({ s: at, side: rng() < 0.5 ? -1 : 1, off: 3 + Math.floor(rng() * 3), what: what || 'a truck', who: who || null });
  while (list.length > WRECK_CAP) list.shift();                 // the oldest ghost fades first
  WRECKS.set(key, list);
  return list[list.length - 1];
}
export const wrecksOn = (route) => (route ? WRECKS.get(wreckKey(route)) || [] : []);
// The nearest wreck ahead of `s`, for the CB to talk about. Deliberately a LOOK-AHEAD: a warning
// about something you have already driven past is not a warning.
export function wreckAhead(route, s, within = TILES_PER_ROOM * 2) {
  let best = null;
  for (const w of wrecksOn(route)) {
    const d = w.s - s;
    if (d < 0 || d > within) continue;
    if (!best || d < best.d) best = { ...w, d };
  }
  return best;
}
// The nearest wreck you are actually STANDING AT, in either direction — which is a different
// question from `wreckAhead` and must not be confused with it. That one is a warning and looks
// forward only; this one is "can I reach that hulk from here", and a hulk twenty yards behind the
// cab is as reachable as one twenty yards in front.
export function wreckNear(route, s, within = 4) {
  let best = null;
  for (const w of wrecksOn(route)) {
    const d = Math.abs(w.s - s);
    if (d > within) continue;
    if (!best || d < best.d) best = { w, d };
  }
  return best?.w || null;
}
export const _clearWrecks = () => WRECKS.clear();   // regress only — the road is per-process state

// Terrain for a node, seeded exactly as voidwalking seeds the room's own — so the ground under the
// wheels changes room by room, and matches the terrain the walked prose describes.
const TERRAINS = ['scrub', 'ash', 'redrock', 'marsh'];
// ⚠ A TERRAIN BAND IS A DISTANCE, NOT A NODE INDEX, AND THAT DISTINCTION IS WHAT SURVIVES THE
// DENSITY FLIP. This used to key off the node, which was fine only because a node happened to be
// about nineteen tiles long (282 tiles over 15 rooms). Under one room per tile a node IS a tile, so
// keying on it would re-roll the ground every single tile and the highway would come out as noise:
// scrub, ash, redrock, marsh alternating out the windshield, tile after tile. Banding on `s` keeps
// the bands the size they look right at, whatever the room count does.
//
// 18 reproduces today's look (282 / 15 = 18.8). ⚠ The seed key changed with the scheme, so the road
// re-rolls its ground once when this ships: same character, different draw.
//
// This is also where the landform field plugs in when it lands: the country will say what the ground
// is, and this becomes a lookup rather than a roll.
const TERRAIN_BAND = 18;
// ⚠ AN ANCHORED ROAD READS THE COUNTRY (2026-11-11). It has real coordinates, so its verge is the
// ground the carved relief says is there (wildGroundAt in client/shared/wildlands.js): grass on the
// wet flats, gravel in a dry wash, red rock, hardpan. The roll stays for the legacy local-frame road,
// which has no real coordinates and which every pinned regress road is. Before this, an anchored
// verge rolled too, so every highway ran through a 48-tile stripe of scrub, ash, red rock and marsh
// that had nothing to do with the country either side of it.
function terrainAt(route, s, x, y) {
  if (route.anchored && x != null) return wildGroundAt(x, y).terrain;
  const band = Math.floor(Math.max(0, s) / TERRAIN_BAND);
  return pick(mulberry32(hashSeed(`${route.voidKey}|${route.window}|${route.destKey}b${band}`)), TERRAINS);
}

// The road piece for a tile: an EXPLICIT icon, always. It matters that this is authored rather
// than left to mapWindow's auto-tiler — the tiler ORs together every adjacent road cell, so a
// corridor whose shoulder is also `dirt_road` would come back 'nesw' on every single tile and the
// renderer would paint a crossroads for the entire length of the highway. Authoring `road_ns`
// takes the explicit-icon branch and a straight road stays straight. (Verified: an auto-tiled
// 3-wide band renders as nesw|nesw|nesw; the same band with icons renders ns|ns|ns.)
// THE ICON IS THE FALLBACK NOW, NOT THE ROAD. It is authored as the NEAREST AXIS and never as a
// bend piece: the actual direction of travel ships as `flags.road_deg` and the renderer paints lane
// markings along that vector, which is a thing the marking primitives could always do. A bend piece
// here would be wrong twice over — the curve is not a 90° elbow, and drawing one would put a second
// set of markings across the arm the road never takes.
const roadIcon = (hit) => 'road_' + (Math.abs(hit.leg.uy) >= Math.abs(hit.leg.ux) ? 'ns' : 'ew');
// The compass direction of a vector, for the roadside entrance facing.
const compassOf = (vx, vy) => Math.abs(vy) >= Math.abs(vx) ? (vy > 0 ? 'south' : 'north') : (vx > 0 ? 'east' : 'west');

// One surface cell of the corridor. THE contract: this returns the same shape `surfaceAt` does,
// or null for open air. It is called once per window cell per push (≈5300 cells at radius 36), so
// it allocates a little and queries nothing.
// ⚠ AN ANCHORED CELL OUT IN THE COUNTRY SAYS SO. `wild_verge` tells the windshield to colour its
// floor exactly as the off-map floor beside it (groundColour), and `wild_ground` is the relief's
// ground as a palette key, which `districtBiome` hands on as the cell's biome. Together they are what
// stops the corridor's band showing as a stripe. Not within a tile of placed ground: a carriageway
// running in through a region's gate is on the region's own ground there.
export function corridorAt(route, x, y) {
  const c = corridorCell(route, x, y);
  if (c && route.anchored && c.flags) {
    const g = wildGroundAt(x, y);
    if (g.out) {
      c.flags.wild_verge = 1;
      if (g.ground) c.flags.wild_ground = g.ground;
    }
  }
  return c;
}
function corridorCell(route, x, y) {
  const hit = locate(route, x, y);
  if (!hit) return branchAt(route, x, y);                 // not our road — try the ones we forked away from
  const { s, t } = hit;
  const node = nodeAt(route, s);
  const terrain = terrainAt(route, s, x, y);
  const at = Math.abs(t);
  const id = `corridor_${route.voidKey}_${route.destKey}_${x}_${y}`;
  const danger = 2;

  // The paved centreline.
  //
  // ⚠ THE BAND HAS TO BE WIDER THAN ONE TILE NOW, AND THAT IS CORRECTNESS RATHER THAN GENEROSITY.
  // The tarmac used to be |t| < 0.5 — a single tile — which is fine while the centreline runs along
  // an axis and disastrous the moment it doesn't: a one-tile band on a diagonal rasterises into
  // tiles that touch only at their CORNERS, so the highway comes apart into a dotted line of
  // squares with the verge showing between them. Regress walks the whole route asserting the paved
  // tiles stay 8-connected; that test is what this width exists to pass.
  // ⚠ A WIDE BAND MEANS EVERY TILE MUST PAINT THE SAME LINES, NOT ITS OWN. The renderer draws lane
  // markings relative to the TILE centre, which was right when the road was one tile across and is
  // wrong the moment it is three: each paved tile would lay down its own double-yellow and the
  // highway would come out with three centrelines running down it in parallel. So the tile also
  // ships its own lateral offset (`road_t`) and the renderer shifts the markings back by it — every
  // tile in the band then paints the identical world-space lines, overdrawing harmlessly, and the
  // paint sits on the real centreline rather than on whichever tile happens to be drawing it.
  // `road_w` is the paved half-width, so the marking spacing is derived here rather than being a
  // second copy of this file's numbers living in the renderer.
  //
  // ⚠ `road_wear` IS ONE AUTHORED FACT, NOT A TEXTURE. Nobody has resurfaced this road since the
  // thing that emptied the basin, and it has to LOOK like that or the void reads as a municipal
  // street somebody laid across a desert. The alternative — shipping per-tile crack/patch/drift
  // detail from here — would be authoring a texture over the wire at 3,700 cells a push, and worse,
  // it would put the appearance of the road in two places the first time anybody retunes it. So the
  // road states that it is unmaintained, ONCE, and the renderer derives the whole worn look from
  // that plus the tile's own world coordinates (windshield.js, wornAsphalt). Coldwater's streets
  // never set it and are pixel-identical.
  //
  // `road_ground` is the verge's terrain, carried on the carriageway and the shoulder. The road is
  // drawn over the floor (as a ribbon, see roadnet.js nearRibbons), and the floor under it has to be
  // the country it runs through or a band of the wrong ground shows in steps along both edges.
  const deg =((hit.leg.deg % 360) + 360) % 360;
  // The width is a function of where you are on the road now — see pavedAt.
  //
  // ⚠ THE SHOULDER IS A FIXED WIDTH, NOT A RATIO. Making it 2×PAVED (which is what the two old
  // constants were) looks tidier and is wrong twice: the graded strip is a real thing of its own and
  // does not get narrower because the road it is beside does, and — the part that bites — a band
  // thinner than a tile CANNOT BE RESOLVED BY A TILE GRID AT EVERY HEADING. At 2:1 the narrowed road
  // left a shoulder about three quarters of a tile across, and at some angles no tile centre fell
  // inside it at all: you crossed from tarmac straight to verge with nothing in between, which is
  // exactly the band that exists so that drifting off READS before it costs. 1.2 is what the
  // shoulder has always measured (2.4 − 1.2), so nothing about the verge changes here.
  const PAVED = pavedAt(route, s), SHOULDER = PAVED + SHOULDER_W;
  // THE INSPECTION PLAZA, if this stretch has one. Resolved once for the tile and read by both of
  // the branches below; see plugins/trucking/plaza.js for the shape of one.
  const pz = plazaOn(route, s);
  if (at < PAVED) {
    return { id, name: 'The Highway', danger,
      // ⚠ `terrain` STAYS 'road' AND `road_dirt` CARRIES THE LOOK. The obvious way to make this a
      // dirt road is to author `terrain: 'dirt_road'`, and it would be wrong twice: `surfaceUnder`
      // reads terrain to pick the physics surface, so the highway would silently acquire the
      // SHOULDER's grip penalty for its whole length (see its ⚠ — that exact bucketing bug has been
      // fixed here once already), and `isCarriageway` would stop being able to tell the road from
      // the band beside it. What changes is what it LOOKS like, so what is authored is what it
      // looks like: `deriveSurfaceCell` turns this into `ft: 'dust'` and the packed-dirt renderer
      // takes it from there. `road_wear` stays orthogonal and means what it always meant — nobody
      // has maintained this — which on dirt reads as scouring and drift rather than as dead paint.
      flags: { terrain: 'road', icon: roadIcon(hit), road_deg: deg, road_t: +t.toFixed(3),
        road_w: +PAVED.toFixed(3), road_lanes: lanesAt(route, s), road_dirt: surfaceDirtAt(route, s, x, y) ? 1 : 0,
        road_type: typeNameAt(route, s), road_cond: +conditionAt(route, s).toFixed(2),
        road_wear: 1, road_ground: terrain, corridor_s: s, corridor_node: node,
        // The gantry over the highway at each end of a plaza's footprint. It rides the carriageway
        // cell because it spans it: a mark on a road tile, exactly as a dust strip's drums are (see
        // `strip` in deriveSurfaceCell), and the tile goes on being road underneath it.
        ...(pz ? plazaRoadFlags(pz, x, y, deg) : null) } };
  }
  // The shoulder — graded dirt. `dirt_road` is what earns it the renderer's packed-dirt look
  // (ft:'dust'), so drifting onto it is visible before any penalty text fires.
  if (at < SHOULDER) {
    return { id, name: 'The Shoulder', danger,
      flags: { terrain: 'dirt_road', icon: roadIcon(hit), road_deg: deg, road_t: +(t - Math.sign(t) * ((PAVED + SHOULDER) / 2)).toFixed(3), road_w: +((SHOULDER - PAVED) / 2).toFixed(3),
        road_ground: terrain, corridor_s: s, corridor_node: node } };
  }
  // ── THE PLAZA OWNS ITS OWN GROUND ──────────────────────────────────────────
  // Past the shoulder and inside a station's footprint, this tile belongs to the interchange: the
  // apron, the plates, the arch, the office, or the gore island between the two roads. It answers
  // here — after the highway has had its say and before anything else places — so the carriageway
  // is untouched and no roadside shed, wreck, trail or sign post can land inside a plaza.
  if (pz) {
    const pcell = plazaCell(route, pz, s, t, x, y, {
      id, danger, terrain, node, deg, icon: roadIcon(hit),
      // The office faces the apron: the segment's own normal pointing back toward the centreline,
      // snapped to a compass point exactly as the roadside structures do it below.
      entrance: compassOf(-Math.sign(t) * hit.leg.uy, Math.sign(t) * hit.leg.ux),
    });
    if (pcell) return pcell;
  }
  // The verge. Node terrain, and very occasionally something somebody built and left.
  const rng = mulberry32(hashSeed(`${segSeed(route, s)}|${route.window}|${x},${y}`));
  const flags = { terrain, corridor_s: s, corridor_node: node };
  let name = pick(rng, VERGE_NAMES);
  // ── THE FOOT TRAIL ─────────────────────────────────────────────────────────
  // The walking route across the same gap runs parallel to this road, out past the shoulder and still
  // inside the corridor's own ground (see TRAIL_OFFSET). A driver crosses it constantly and until now
  // there was nothing to say so: the same tiles came back as anonymous verge, and the busiest thing in
  // the waste was invisible from the cab.
  //
  // ⚠ A TOLERANCE BAND, NEVER `Math.round(at) === TRAIL_OFFSET`. This is the third feature on this
  // verge to need the rule and it is the one that would have shown it worst: on a straight run the
  // tiles at a fixed lateral offset form a clean row and rounding lands on exactly one of them, but on
  // a BEND that row is a diagonal and rounding lands on none of them for stretches at a time. A path
  // is a continuous thing — one that appears for forty tiles, vanishes for twenty and comes back is
  // read as a bug rather than as a trail.
  //
  // Deliberately a NAME and nothing else. Making it look like a track from the air needs the ground
  // renderer to learn a new surface, and reaching for `terrain: 'dirt_road'` to shortcut that would
  // hand this band the shoulder's physics through `surfaceUnder` and draw a second highway running
  // parallel to the first. See docs/systems-overland-void-travel.md.
  // ⚠ AND THE OFFSET IS A FUNCTION OF `s`, NOT A CONSTANT. Two lines running exactly parallel never
  // meet, so a fixed offset would leave "where the trail meets the road" with nowhere to happen and a
  // wayside would have to be sprinkled at seeded intervals — a second answer to where the road is. The
  // path comes IN instead, and a camp is simply the place where the walking route and the driving
  // route are the same place. ⚠ WHERE that happens is a property of THIS ROAD (see `campsOf`): the
  // camps sit where it is back on course, so a fixed spacing would put one in the middle of a detour
  // and pin the trail to the very bend it exists to cut.
  const trailT = trailOffsetOn(route, s);
  if (Math.abs(at - trailT) < 1.0) name = isCampOn(route, s) ? 'A Wayside Camp' : 'The Foot Trail';
  // A wreck from a real haul, standing where its driver gave up on it. It borrows `reefer` — the
  // roadside table's own dead-truck model — rather than introducing a building type the renderer
  // has never heard of, which is the difference between a hulk on the verge and an untextured box.
  // ⚠ Placement is a TOLERANCE BAND, never `Math.round(t) === off`. On a straight run the tiles at
  // a fixed lateral offset form a clean row and rounding lands on exactly one of them; on a curve
  // that row is a diagonal and the rounding lands on none of them for stretches at a time, so an
  // equality test places the hulk intermittently or not at all.
  // A SIGN, on the right-hand verge, facing the traffic it is talking to. It sits between the
  // shoulder (2.4) and the structure band (3.4) on purpose: close enough to read at speed, far
  // enough out that a rig running wide does not have to be adjudicated against it.
  //
  // Same tolerance band as the wreck below, and for the same reason — on a curve the row of tiles
  // at a fixed lateral offset is a diagonal, so `Math.round(t) === SIGN_OFF` would stand the board
  // up on some stretches and not on others.
  // The pylons at an interchange — the thing the junction line has always said is there. Snapped at
  // build time (see joinRoutes) and tested by equality for the same reason the board is.
  if ((route.junctions || []).some((j) => j.x === x && j.y === y)) {
    flags.junction_pylons = 1;
    return { id, name: 'Dead Pylons', danger, flags };
  }
  const mk = markersOf(route).find((k) => k.x === x && k.y === y);
  if (mk) {
    flags.road_sign = { kind: 'post', km: mk.km, face: mk.deg, num: segmentAt(route, mk.s)?.nums?.[0] };
    return { id, name: 'A Kilometre Post', danger, flags };
  }
  const g = (route.signs || []).find(k => k.x === x && k.y === y);
  if (g) {
    // `face` is the road's own heading at the post; the renderer turns the panel 180° from it,
    // because the front of a sign is read by somebody coming the other way. `back` is the same
    // board seen from the far side — the renderer picks between the two off which side of the panel
    // the camera is on, and works out neither of them.
    flags.road_sign = { rows: g.rows, back: g.back, face: g.deg, kind: g.kind, ex: g.ex };
    return { id, name: 'A Roadside Sign', danger, flags };
  }
  const wreck = wrecksOn(route).find(w => Math.abs(w.s - s) < 1.6 && Math.abs(t - w.side * w.off) < 0.7);
  if (wreck) {
    flags.building_type = 'reefer';
    flags.building_name = wreck.what;
    flags.floors = 1;
    flags.wreck = true;
    return { id, name: wreck.what, danger, flags };
  }
  // A structure sits just off the verge, on ONE side, at a milepost. The roll is seeded on the
  // MILEPOST rather than on the cell, and the chosen side/offset is compared against this cell —
  // otherwise every cell in the perpendicular row rolls independently and a single milepost
  // sprouts five buildings in a line across the desert (it did: 61 structures over 720 tiles,
  // five of them stacked at s=0). One marker, one building.
  const mile = Math.round(s);
  // ⚠ NEVER AT EITHER END. Mile 0 is the region's rim, and a shed rolled there stood on the seam
  // between the map and the road, where a rig leaving town drove into it (819,984, a junkyard).
  // The rim is a line on the map, not a thing; nothing seeded may stand on it.
  const ends = mile < ROADSIDE_EVERY / 2 || mile > (route.L || Infinity) - ROADSIDE_EVERY / 2;
  if (at >= 3.4 && !ends && mile % ROADSIDE_EVERY === 0) {
    const mrng = mulberry32(hashSeed(`${segSeed(route, s)}|${route.window}|mile${mile}`));
    if (mrng() < 0.55) {
      const side = mrng() < 0.5 ? -1 : 1;
      const off = 4 + Math.floor(mrng() * (route.R - 3));   // clear of the widened shoulder
      if (Math.abs(t - side * off) < 0.7) {                 // a band, not an equality — see the wreck note
        const b = pick(mrng, ROADSIDE);
        flags.building_type = b.bt;
        flags.building_name = b.name;
        flags.floors = 1 + Math.floor(mrng() * 2);
        // Face the door at the road, so it reads as something that once served it. The facing is
        // the segment's own normal pointing back toward the centreline — which on a curve is not
        // one of two axis answers, so it is snapped to the nearest compass point here.
        const leg = hit.leg;
        flags.entrance = compassOf(-Math.sign(t) * leg.uy, Math.sign(t) * leg.ux);
        name = b.name;
      }
    }
  }
  // ── HIGH GROUND, AND THEREFORE VALLEYS ─────────────────────────────────────
  //
  // The void was flat. Not "gently rolling" — actually flat: every tile out here answered with
  // the band's terrain and nothing else, so the only things with any height in them for a
  // hundred miles were the wrecks and the sheds. The country itself is a landform field now
  // (client/shared/landform.js), the same one the floor shades its hillshade off, so the ground
  // is built where it is drawn high rather than the two being separately invented.
  //
  // ⚠ NOTHING NEW RENDERS THIS. `flags.terrain` of cliff/plateau is what `isHighCell` already
  // reads, which `deriveSurfaceCell` turns into `hi` plus `cf` — the run of sides the landform
  // continues on — and the windshield caps every high tile and walls only the open sides, so a
  // blob of them comes out as ONE massif with a continuous rim rather than a field of separate
  // blocks. Real faces, real occlusion, real collision. See drawCliffMass.
  //
  // ⚠ IT IS PLACED LAST, AFTER EVERY OTHER BRANCH HAS HAD ITS SAY, and that is what makes it
  // safe rather than tidy: reaching this line means no plaza, trail, camp, sign, wreck, pylon or
  // roadside shed claimed the tile, so high ground can only ever replace PLAIN VERGE. Put it
  // earlier and a mesa swallows the one shed on that milepost, or stands a cliff on the foot
  // trail, and the tile that vanished is invisible from here.
  //
  // ⚠ AND `HIGH_OFF` IS A CORRIDOR THE ROAD AND THE WALKER KEEP WHATEVER THE FIELD SAYS. The
  // carriageway is under 1.2, the shoulder reaches 2.4, a sign stands at 3.4 and the foot trail
  // runs at 6 — so 7 clears all of it and no more. It was 9 first and measured as a distant ridge
  // rather than as country you drive through: the difference between terrain and scenery out here is
  // whether it is close enough to have a near edge. Without the clearance at all
  // the field would eventually put a cliff across the highway, and a road you cannot drive is a
  // worse bug than a flat one. It also means a breakdown can always be walked out of: `cliff` is
  // impassable underfoot, and a rim that closed round the trail would strand somebody there.
  //
  // ⚠ The odometer fields stay. A cliff tile is still corridor ground and still knows how far
  // along the road it is — stripping them here would be the sibling-branch bug pointed inward.
  if (at >= HIGH_OFF) {
    const ht = route.anchored ? highGroundAt(x, y) : highTerrainAt(x, y);
    if (ht) {
      flags.terrain = ht;
      // Which band of the relief this is, so the windshield can stack tier 2 on tier 1. Only past
      // the first: a cell without it is tier 1, which is every massif that existed before.
      if (route.anchored) { const tier = groundTierAt(x, y); if (tier > 1) flags.tier = tier; }
      return { id, name: ht === 'plateau' ? 'High Ground' : 'A Broken Rim', danger, flags };
    }
  }
  return { id, name, danger, flags };
}

// The tile belongs to a road we are not on — the limb we did not take, or the one we did not take
// yet. Rendered in full (tarmac, shoulder, verge, its own roadside junk) because it IS a road and
// half a road out the side window is worse than none, but stamped so nothing downstream can
// mistake it for the road under the wheels.
//
// ⚠ `corridor_s` AND `corridor_node` ARE STRIPPED, and that is not tidiness. They are the two
// numbers the drive is derived from, and a cell carrying a *sibling's* odometer reading is a
// number that is wrong in a way that would look right — the one shape of bug this whole file is
// arranged to avoid. A branch cell says which branch it is and nothing about how far along it any
// of us happen to be.
function branchAt(route, x, y) {
  for (const b of route.branches || []) {
    const cell = corridorAt(b.route, x, y);
    if (!cell) continue;
    const { corridor_s, corridor_node, ...flags } = cell.flags;
    return { ...cell, flags: { ...flags, corridor_branch: b.key } };
  }
  return null;
}

// ── THE ROAD ITSELF, versus THE GROUND BESIDE IT ─────────────────────────────
// A corridor cell is one of two completely different claims, and the composite provider in state.js
// has to tell them apart:
//
//   the CARRIAGEWAY — tarmac and graded shoulder. This is the road, and a road is laid ON ground
//   that already exists. It wins over the world, or the highway is simply not there for however
//   much of its run crosses a region's placed grid.
//
//   everything else — verge terrain, the roadside sheds, the wrecks, the boards. This is FILLER for
//   ground the world does not place, and it must never overwrite ground the world does. It reaches
//   OFFROAD_R (24 tiles) either side of every limb, which is how it came to paint out the southern
//   edge of Coldwater.
//
// The predicate lives here rather than in state.js so the two terrains this file chooses are not
// restated by a caller that would then drift from them.
export const isCarriageway = (cell) =>
  cell?.flags?.terrain === 'road' || cell?.flags?.terrain === 'dirt_road';

// ── ROAD OVER WORLD, IN ONE PLACE ────────────────────────────────────────────
//
// The composition rule the paragraph above describes, as a function, because there are now TWO
// callers and there must never be two rules. `providerFor` composes one rig's own route over the
// world for the driver; `roadnet.js` composes the whole week's network over it for everybody else
// (a pilot overhead, the sidebar map). If those two ever disagreed about which of the two worlds
// owns a tile, a truck and the plane above it would be looking at different ground — which is the
// exact defect this whole seam exists to close.
//
// ⚠ THE QUESTION IS ASKED OF THE CELL, NEVER OF THE PROVIDER. `worldAt(x, y) || roadAt(x, y)` —
// world first, unconditionally — deleted the highway once already: a region's grid is placed ground
// for a long way past anything anybody would call a town, so an unconditional world veto took the
// tarmac away wherever the road crossed it. A road is laid ON ground that already exists and wins;
// everything the corridor synthesises BESIDE the road is filler for ground the world does not place
// and loses.
// `tarmacAt` is an optional FAST PATH, not a third opinion. Where the world already places ground,
// the only thing a road can do is pave over it — the filler branch below cannot be reached, because
// `worldAt` wins it. So a caller that can answer the narrower question "could there be TARMAC here"
// more cheaply than the full one gets asked that instead, and the answer is identical by
// construction. It is worth having: the full lookup pads every road by twenty-four tiles either
// side, so a pilot over Coldwater was paying for road geometry on most of a 73×73 window because
// the highway to Terminus runs along the south edge of the city. Omit it and this behaves exactly
// as it did.
export function composeRoad(roadAt, worldAt, tarmacAt = null) {
  return (x, y) => {
    const w = worldAt(x, y);
    if (w && tarmacAt) { const t = tarmacAt(x, y); return t && isCarriageway(t) ? t : w; }
    const c = roadAt(x, y);
    if (c && isCarriageway(c)) return c;
    return w || c;
  };
}

// ── A ROAD IS THE PAIR OF GATES IT JOINS ─────────────────────────────────────
//
// PHASE 1 OF MAKING THIS A NETWORK. Until now a road was identified by `voidKey|destKey` and
// anchored origin-gate → destination-tile, which means Coldwater→Reach and Reach→Coldwater were
// TWO DIFFERENT ROADS on two different pieces of ground. Each was fine on its own and the pair of
// them was a lie: there was no highway between two towns, there were two one-way-authored roads
// that happened to end near each other. Drive out and drive back and you are not retracing
// anything, which is the one thing a highway is for.
//
// So the identity is the UNORDERED PAIR. `pairKey` sorts, so both directions hash the same, and
// `corridorFor` takes it as a seed override — every seeded thing on the road (the bends, the node
// terrain, the roadside props, the wrecks) keys off it, so the two directions agree tile for tile
// rather than approximately.
export const pairKey = (a, b) => (String(a) < String(b) ? `${a}~${b}` : `${b}~${a}`);

// ── …AND IT IS DRIVEN FROM BOTH ENDS ─────────────────────────────────────────
//
// The canonical road runs from the lower-sorted gate to the higher one, because something has to
// decide and a coin flip is not a decision. A driver coming the other way needs the same tarmac
// with the odometer running the other way — `s = 0` where they joined it and `s = L` where they
// arrive — because EVERYTHING downstream is written in terms of that: the arrival test, the
// near-end retreat, `sMax`, the node index, the clamp.
//
// Reversing is exact and it is pure geometry: the legs come back in the opposite order, each one
// turned round, and every `s` becomes `L − s`. Nothing is re-seeded and nothing is re-rolled, which
// is the whole point — a reversed road is not a similar road, it is the same road read backwards.
//
// ⚠ SIGNS AND BRANCHES ARE NOT CARRIED OVER, and the caller must attach them. Both are ABOUT THE
// DRIVER rather than about the road: a board's arrows are measured from the heading you are facing
// (see rowsAt) and the limbs you can take are the ones leaving YOUR gate. Copying either across the
// reversal would be quietly wrong in a way that reads as right.
export function reverseRoute(route) {
  if (!route) return null;
  const L = route.L;
  const legs = route.legs.map((l) => ({
    x0: l.x0 + l.ux * l.len, y0: l.y0 + l.uy * l.len,
    ux: -l.ux, uy: -l.uy, len: l.len,
    s0: L - l.s1, s1: L - l.s0,
    deg: ((l.deg + 180) % 360 + 360) % 360,
  })).reverse();
  const out = { ...route, legs, trunkL: Math.max(0, L - (route.trunkL || 0)),
    bends: (route.bends || []).map((b) => ({ ...b, s: L - b.s })).reverse(),
    signs: [], branches: [], reversed: !route.reversed };
  // Typed segments run the other way too, or the trunk would sit at the wrong end of a road driven
  // backwards. A piece's own `hwSplit` is only meaningful before it is joined, so it is dropped.
  if (route.segments?.length && route.segments[0].s0 != null) {
    out.segments = route.segments.map((g) => ({ ...g, s0: L - (g.s0 + g.L) })).reverse();
  }
  delete out.hwSplit;
  out.index = buildIndex(out);
  return out;
}

// ── A ROAD MADE OF SEGMENTS ──────────────────────────────────────────────────
//
// The network's enabling primitive. A road is going to stop being "wander from a gate to a target"
// and become `gate → interchange → interchange → gate`, because that is the shape that answers all
// three things at once: every road leaving a gate SHARES its spoke (which is what today's trunk is,
// so the junction survives and gets a real place to happen), the middle is seeded on the PAIR so
// both directions are one road, and a hub is simply an interchange that more than two roads meet
// at — it falls out rather than being built.
//
// ⚠ BUILT BY CONCATENATION, NOT BY TEACHING THE WANDER ABOUT WAYPOINTS. The obvious move is to
// generalise `corridorFor`'s loop to a list of targets, and it is the wrong risk to take: that loop
// is the most invariant-dense code in the plugin (the leash, the fold-radius floor, the sinuosity
// cap, the exact landing) and its output is pinned by a dozen regress cases that would all have to
// be re-derived at once to know whether a change was faithful. Each segment is instead built by the
// SAME builder, unmodified, and the pieces are renumbered onto one odometer. Every invariant of a
// segment is a property that builder already guarantees.
//
// What this owns is only the joining: `s` runs continuously across the seam, the leg list is one
// list, and the bends keep their positions on the new numbering so the sign pass still finds them.
// Signs and branches belong to the finished road and are attached by the caller — the same rule
// `reverseRoute` follows, and for the same reason.
export function joinRoutes(parts) {
  const list = (parts || []).filter(Boolean);
  if (list.length <= 1) return list[0] || null;
  const legs = [], bends = [];
  let s = 0;
  for (const r of list) {
    for (const l of r.legs) legs.push({ ...l, s0: s + l.s0, s1: s + l.s1 });
    for (const b of r.bends || []) bends.push({ ...b, s: s + b.s });
    s += r.L;
  }
  // ⚠ THE SEAM IS A BEND, and saying so is not decoration. Segments meet at an interchange, which
  // is a place the road genuinely changes direction — and `signsFor` puts a board a fixed distance
  // BEFORE each bend. Without this the one turn a driver most needs telling about is the only one
  // with no sign on it.
  for (let i = 0, acc = 0; i < list.length - 1; i++) { acc += list[i].L; bends.push({ s: acc, seam: true }); }
  bends.sort((a, b) => a.s - b.s);
  const seams = [];
  for (let i = 0, acc = 0; i < list.length - 1; i++) { acc += list[i].L; seams.push(acc); }
  const first = list[0];
  const out = { ...first, legs, bends, L: s,
    // A room is a fraction of the WHOLE road, not of its first segment — the crossing's chain is
    // indexed by node from end to end, and a roomLen carried off one piece would walk a driver off
    // the end of the chain somewhere in the middle of the second.
    roomLen: s / Math.max(1, first.nodes),
    // The trunk is the first segment: the spoke out of the gate, shared by every road that leaves
    // it. That is what makes the fork happen AT the interchange rather than at a room boundary.
    trunkL: first.L,
    // Each piece keeps its highway type and where it starts; a piece may itself be split
    // (`hwSplit`, a slip road that becomes a branch) into typed runs of its own length.
    segments: (() => { const out = []; let acc = 0;
      for (const r of list) {
        // An already-typed piece (a slice of another road) brings its own segments with it.
        if (r.segments?.length && r.segments[0].s0 != null) {
          for (const g of r.segments) out.push({ ...g, s0: acc + g.s0 });   // keeps g.shared and g.nums
          acc += r.L; continue;
        }
        const seed = r.seedKey || `${r.voidKey}|${r.destKey}`;
        const runs = r.hwSplit || [{ L: r.L, type: r.hwType || 'branch' }];
        let used = 0;
        runs.forEach((run, i) => {
          const L = i === runs.length - 1 ? r.L - used : Math.min(run.L, r.L - used);
          if (L > 0) out.push({ seedKey: runs.length > 1 ? `${seed}#${i}` : seed, L, s0: acc + used, type: run.type });
          used += Math.max(0, L);
        });
        acc += r.L;
      }
      return out; })(),
    signs: [], branches: [] };
  out.index = buildIndex(out);
  // ── THE INTERCHANGE, AS SOMETHING YOU CAN SEE ──────────────────────────────
  // The junction has been narrated for a long time as "the graded road splits around a stand of
  // dead pylons", and there were no pylons: the line fired on a node crossing and the windscreen
  // showed the same empty verge it showed everywhere else. That gap is worse now rather than
  // better, because the fork has just stopped being a room boundary and become a PLACE — and a
  // place you cannot see is a room boundary with a better comment.
  //
  // ⚠ SNAPPED TO TILES ONCE, HERE, exactly as a sign is (see the ⚠ in signsFor). Matched on a
  // tolerance band instead, a pylon comes out as a thicket of four identical masts in a row, which
  // reads as a mistake rather than as a landmark. They stand on the verge — clear of the shoulder,
  // so the thing marking the junction is never a thing you can drive into.
  out.junctions = [];
  for (const s of seams) {
    for (const side of [-1, 1]) {
      const p = corridorPos(out, s, side * 3.4);
      out.junctions.push({ x: Math.round(p.x), y: Math.round(p.y), s });
    }
  }
  return out;
}

// Bind a route to a provider with the (x, y) signature mapWindow wants. Pass the result straight
// in as `at` — see plugins/flight/state.js mapWindow.
export function corridorProvider(route) {
  return (x, y) => corridorAt(route, x, y);
}
