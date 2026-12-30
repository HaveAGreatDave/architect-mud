// THE LONG HAUL — rig state and the server's half of the drive loop.
//
// The model is lifted straight from flight: the CLIENT simulates at 60fps (that is where the feel
// lives) and streams packed telemetry; the SERVER clamps rather than re-simulates. Anti-cheat is an
// envelope, not a second physics engine — see plugins/flight/state.js reconcile().
//
// What makes a truck different from an aircraft is WHICH number has to be defended. A plane's
// position is two coordinates and every one of them is visible to other players, so all of them
// matter a bit. A truck on a corridor has exactly one economically meaningful value: the ODOMETER
// `s`. Arrival, contract clocks, fuel burn and node crossings all key off it, and nothing else
// does. So `s` is clamped hard against elapsed wall-clock, and lateral `t` is merely bounded.
//
// RAM-ONLY, by design. A rig mid-haul is `rigs`, keyed by player id. Nothing here is written per
// tick — the crossing's own five `player_flags` (plugins/voidwalking) already survive a relog, and
// re-deriving `s` from the room you woke up in is both cheap and correct. The persistence-tier
// rules in docs/architecture.md are explicit that per-tick state does not go near the DB.

import { getZone, getAllZones, addPlayerToZone, removePlayerFromZone, getLivePlayer } from '../../server/engine/world.js';
import { streetActors } from '../../server/engine/street-actors.js';
import { emit } from '../../server/engine/events.js';
import { sendToPlayer, sendToZone, teachVerb } from '../../server/engine/messaging.js';
import { query } from '../../server/models/db.js';
import { mapWindow, surfaceAt, isRoadCell, skyState, farRoadsNear, FAR_ROAD_R, worldContactsNear, skylineNear, shipsKey, nearbyRegions } from '../flight/state.js';
import { getWeatherTypeAtGrid, getAshAtGrid } from '../../server/engine/environment.js';
import { ASH_WORD } from '../../client/shared/fallout.js';
// The weather words filth.js keys on, from the full WEATHER_TYPES vocabulary.
const GRIME_WX = { thunderstorm: 'storm', blizzard: 'snow', sleet: 'rain' };
import { corridorFor, corridorAt, corridorLocate, corridorPos, corridorProvider, TILES_PER_ROOM,
  nodeAt, sOfNode, roomLenOf, addWreck, wreckAhead, signsBetween, ARROW_WORDS, pavedAt,
  attachSigns, joinRoutes, reverseRoute, pairKey, composeRoad, roadKm, sliceRoute } from './corridor.js';
import { attachPlazas, passPlaza } from './plaza.js';
import { routeNumber, routeType } from '../../client/shared/wildlands.js';
import { segmentAt, typeAt } from '../../client/shared/highways.js';
import { MPH_MS, tileMph } from '../../client/shared/world-scale.js';
import { TRUCK_TYPES } from '../../client/game/js/panels/flight-model.js';
import { hitcherAt, hitcherAhead, hitcherSOf } from './hitchers.js';
import { wearFor, breakdownRoll, BREAKDOWNS, paintOf } from './rig.js';
import { applyDamage, wearSplit, damageOf, PARTS, partBand } from './damage.js';
import { accrueGrime, grimeBand } from './filth.js';
import { fitSuffix } from './fittings.js';
import { editionOf, editionSuffix } from './editions.js';
import { bodyOf, bodySuffix } from './trailer-bodies.js';
import { installedTrinkets } from '../../client/shared/cab-trinkets.js';
import { hornOf } from '../../client/shared/truck-horns.js';
import { routeOptions } from './routes.js';
// The crossing's own shape, read rather than reconstructed. ⚠ voidwalking imports nothing from
// this plugin, so this is a one-way edge and not the load-order tangle routes.js warns about.
import { crossingChain, crossingDest, crossingInfo, crossingRooms, VOIDS, currentWindow as currentVoidWindow } from '../voidwalking/index.js';
import { trailersNear, standingIn, hitchReach, posed, refreshStanding, boxColour } from './trailers.js';
// The one paint→livery conversion, shared with the cab and the depot panel — see the file's own
// note on why it is in client/shared rather than in the renderer.
import { truckLivery } from '../../client/shared/truck-livery.js';

// Fallback range in tiles for a rig with no type attached (only the legacy roadhead mount). Every
// real truck carries its own `tank`; this is the Drayman's, so a stray rig behaves like the
// middle of the fleet rather than like something with infinite diesel. The route it is sized
// against is 495 tiles one way — see the tank note in flight-model.js.
const TANK_TILES = 1050;

// The window radius pushed to the cab. Flight uses 36 because a plane at altitude sees a long way;
// a truck's eye height is a metre and a half and the fog closes at ~15 tiles, so a smaller window
// carries everything the renderer can draw and cuts the payload to about a fifth.
// How far the cab can see, as a window radius. 16 → 22 → 30, and the ceiling on it is BANDWIDTH
// rather than anything visual: this is a square, so the cost is (2r+1)² cells of JSON. MEASURED on
// a corridor window rather than guessed, because the guess is badly wrong in the interesting
// direction — almost every cell out here is a real one. The verge runs to OFFROAD_R (24 tiles), so
// a window of this size is nearly all corridor and hardly any of the cheap `{kind:'air'}`:
// 2,025 cells ≈ 109 KB at 22, 3,721 ≈ 158 KB at 30, 4,761 ≈ 183 KB at the renderer's own 34-tile
// draw limit. `pushCab` only sends on a centre-tile change or once a second, and a truck at 68 mph
// crosses a tile slightly slower than that, so this is about one payload a second either way.
//
// 30 is where it lands because 29 tiles of road is a hair under everything the renderer can draw
// (VISIBLE_FAR_F is 34 and the haze eats the last few), so the extra 25 KB buys the whole of the
// remaining view and going further buys nothing you could see.
//
// ⚠ THE RENDERER DERIVES ITS FAR LIMIT FROM THIS, so the number is free to move without anything
// popping (windshield.js — drawWorldObjects for the buildings, drawGroundSurfaces for the road
// itself). That was NOT true before: the draw limit was a constant 34 while this was 16, so every
// building crossed into view at the window's edge at full opacity, eighteen tiles inside where the
// haze fade lives. Raising this is now a view-distance decision and only that.
export const CAB_RADIUS = 30;

// Telemetry cadence guard. The client reports ~4×/s; anything faster is either a broken client or
// somebody trying to buy odometer with request volume, and either way the clamp below handles it.
const MIN_SYNC_MS = 120;

export const rigs = new Map();   // playerId -> rig

// ── The truck's ceiling ──────────────────────────────────────────────────────
// The client owns the physics; the server owns the CEILING. Both read the road's pace
// (PACE.road in world-scale.js) and the same TYPES row, so the clamp is the truck's own top speed
// plus the slack and can't drift off it. A rig with no params gets the fastest in the fleet.
const FLEET_TOP_MPH = Math.max(...TRUCK_TYPES.map(t => t.topSpeed));
const CLAMP_SLACK = 1.35;        // headroom for frame jitter and a fast client — generous on purpose

const topMph = (rig) => rig?.params?.topSpeed ?? rig?.type?.topSpeed ?? FLEET_TOP_MPH;
export function topTilesPerSec(rig) { return (topMph(rig) / tileMph('road')) * CLAMP_SLACK; }

// ── Two legs, one rig ────────────────────────────────────────────────────────
// A haul is driven in two different worlds and the rig moves between them without changing
// anything but its CELL PROVIDER:
//
//   leg 'city'     — real `map_world` tiles. `x`/`y` are world grid coords, the provider is
//                    `surfaceAt`, and each tile is a real zone you are actually standing in.
//   leg 'corridor' — the synthetic highway across the void. `x`/`y` are corridor coords, the
//                    provider is `corridorProvider(route)`, and a tile is 1/90th of a void room.
//
// That is the entire difference, and it is the payoff for the provider seam: `mapWindow` renders
// both identically, the physics model never learns which one it is on, and `groundObstructionAt`
// collides against real city buildings and roadside ruins with the same code.
// ⚠ ON THE CORRIDOR THE REAL WORLD IS UNDERNEATH, NOT REPLACED. This used to be a straight swap —
// `corridorProvider` INSTEAD of `surfaceAt` — which was the only honest thing to do while the road
// lived in a coordinate space of its own: the world's tiles were somewhere else entirely, so
// asking about them would have returned a tile from a different frame.
//
// Anchored, they are the same frame, and the swap becomes a lie by omission: a driver pulling out
// of Coldwater's south rim saw the city vanish the instant the road began, because everything
// off the corridor's own band answered `null` and `mapWindow` painted it as air. So the two are
// composed — the corridor owns the tarmac, the verge, the signs and the wrecks, and everything
// else is the world that was always there. The basin recedes in the mirrors and the Reach comes up
// out of the haze ahead, with no work done by either of them.
//
// ⚠ AND THE COMPOSITION IS PER-CLAIM, NOT ONE ORDER FOR EVERYTHING. Both of the obvious orders are
// wrong, and each was shipped and found by driving.
//
// `road(x, y) || surfaceAt(x, y)` DELETED COLDWATER. The corridor claims every tile within
// OFFROAD_R (24) of a centreline — that is what makes driving off the road driving rather than a
// stall — and the three limbs out of a void all leave from the SAME rim tile, heading south, east
// and west. A tile twenty tiles inside the basin is barely off the east limb's centreline and only
// a hair along it, so `locate` answered, and forty-eight tiles of the city's southern edge came back
// as synthesised hardpan. Driving out you never saw it; you saw it the moment you turned round.
//
// `surfaceAt(x, y) || road(x, y)` DELETED THE HIGHWAY. A region's grid is placed ground for a long
// way past anything anybody would call a town, so handing the world an unconditional veto took the
// tarmac away too — a driver came off the end of the Coldwater road into open desert with no road
// on it at all, which is worse than the bug it was fixing.
//
// So the question is asked of the CELL rather than of the provider: a road is laid ON ground that
// already exists and wins, and everything the corridor synthesises BESIDE the road is filler for
// ground the world does not place and loses. See `isCarriageway`, which lives in corridor.js so the
// two terrains that file chooses are not restated here.
//
// Nothing here is load-bearing for the DRIVE — the odometer, the node and the collision all read
// `locate` and `rig.route`, never this window (see corridorLocate) — so this decides what you SEE.
export function providerFor(rig) {
  // ── THE CITY LEG SEES THE ROAD IT IS DRIVING TOWARD ────────────────────────
  // It used to be bare `surfaceAt`, which is why the highway switched on the instant you crossed
  // the edge: on this side of the line the corridor was not consulted at all, so there was nothing
  // out past the rim but air. Now the approach composes the same road the crossing will lay (see
  // previewRoute — same seed, same anchor, same object), so the highway comes up out of the haze
  // while you are still on the map and the boundary stops being an event.
  //
  // ⚠ A rig nowhere near a void gets `null` here and this is exactly the provider it always was.
  if (rig.leg === 'city') {
    const pre = previewFor(rig);
    return pre ? composed(corridorProvider(pre)) : surfaceAt;
  }
  const road = corridorProvider(rig.route);
  if (!rig.route?.anchored) return road;   // legacy local frame — the world is genuinely elsewhere
  return composed(road);
}
// The one composition, so the approach and the crossing can never disagree about which of the two
// worlds owns a tile — see the ⚠ above providerFor for why it is per-claim rather than an order.
//
// ⚠ THE RULE MOVED TO corridor.js AND THIS IS NOW A BINDING, NOT A COPY. `roadnet.js` composes the
// whole week's network over the same world for everybody who is not driving, and the two had to be
// the same rule rather than the same four lines twice — a driver and the pilot above them looking
// at different ground is precisely the defect the network exists to close.
const composed = (road) => composeRoad(road, surfaceAt);

// A rig exists only while somebody is driving one. Mounted in the CITY — the crossing is joined
// later, by driving to the rim, which is the whole point of starting in a depot.
export function mountRig(player, { x, y, heading = 180, depot = null }) {
  const rig = {
    playerId: player.id, leg: 'city',
    x, y, heading, speed: 0,
    fromDepot: depot, cargo: null, fuel: 1,
    // THE FIFTH WHEEL. A rig mounts BOBTAIL — tractor only — because that is the honest state of a
    // truck somebody just got into, and because bobtail is a real way to drive rather than a
    // half-finished one: quick, light, nothing to jackknife. `trailer` is null or the box on the
    // back; cargo cannot exist without one, which is the whole reason `hitch` is a verb and not a
    // checkbox on the depot panel.
    trailer: null,
    lastSync: Date.now(), started: Date.now(), bogged: false, blocked: 0,
    // ⚠ YOU GOT IN. YOU DID NOT TURN THE KEY. Mounting used to start the engine, which is what
    // `drive` narrated ("the diesel catches on the second turn") — and it meant the one control on
    // the shelf that is a real, two-position, consequential switch had nothing to do on the only
    // occasion anybody would reach for it. A truck you have just climbed into is COLD; the key is
    // in the barrel and turning it is the first thing you do.
    //
    // The cab corrects this four times a second from the real sim state, so this is only the state
    // the drive BEGINS in — and the text rung, which has no ignition at all, sets it true as part
    // of pulling out (see startTextDrive's caller). A rung with no key must never be handed one.
    engineOn: false,
    // THE RADIO. It lives on the rig and nowhere else (see cb.js) — mounting puts you on the air
    // and dismounting takes you off, with no membership state anywhere to fall out of step with
    // where you actually are. 19 because that is where everybody else starts, which is the only
    // reason a channel number is ever the right default.
    cbChan: 19, cbSpeaker: false,
    // corridor half — filled in by joinCorridor when the rig leaves the map
    route: null, chain: null, instanceId: null, destKey: null, dest: null, s: 0, t: 0, node: 0,
  };
  rigs.set(player.id, rig);
  // THE ONE FLAG THE ENGINE READS. `enemyAttackPlayer` refuses a swing at a player in a cab (see
  // its ⚠), and it must not have to know this plugin exists to do it — so mounting sets a RAM flag
  // on the live player and dismounting clears it. It is written HERE rather than at the four call
  // sites for the obvious reason: a rig you can get into by a path that forgets the flag is a rig
  // that is not a safe box, and nothing downstream would ever tell you which path it was.
  player._inCab = true;
  return rig;
}

// THE CROSSING, AS THE ROAD-BUILDER NEEDS IT: every limb, with the name a sign would call it and
// the number of rooms it runs for. `corridorFor` uses it for two things it could not do from one
// destination alone — synthesise the OTHER limbs so the junction is visible from the cab, and word
// the boards on the verge.
//
// It is derived here rather than passed in by the caller because both callers of joinCorridor
// already hold an instance id and nothing else, and a third one would have to learn the same two
// calls. A limb whose chain has gone missing is dropped rather than defaulted: a sign quoting a
// distance to a road that is not there is worse than a sign that does not mention it.
function crossingPlan(instanceId) {
  const info = instanceId ? crossingInfo(instanceId) : null;
  if (!info) return null;
  return {
    origin: info.originSign || info.origin || null,
    dests: (info.dests || [])
      .map((d) => {
        // WHERE THIS LIMB ACTUALLY COMES OUT, in world tiles. `d.dest` is a real zone id — the rim
        // tile the walker arrives on — so the road now has somewhere to be aimed. A dest whose
        // zone is not loaded contributes no coordinates and its limb falls back to the legacy
        // local frame, which is degraded rather than broken.
        const z = getZone(d.dest);
        return { key: d.key, name: d.sign || d.heading || d.key,
          nodes: crossingChain(instanceId, d.key).length,
          x: z?.grid_x ?? null, y: z?.grid_y ?? null };
      })
      .filter((d) => d.nodes > 0),
  };
}

// ── WHERE A REGION'S ROAD LEAVES IT ──────────────────────────────────────────
//
// THE GATE IS A PLACE, and until now the road out of a void did not have one. A crossing is
// anchored to `leader.current_zone` — the rim tile you happened to be standing on when you struck
// out — which is right for the ROOMS (you walk into the waste from where you are) and impossible
// for the ROAD: a highway whose start is not known until you have already left cannot be drawn
// while you are driving up to it, so it switched on the instant you crossed the edge. That is the
// pop-in, and no amount of rendering work fixes it, because there is nothing to render.
//
// So the road gets a gate of its own: the tile where the region's OWN ROAD runs out of the map. Not
// an arbitrary rim tile and not a derived midpoint — the highway is the continuation of a street
// that is already there, which is what makes the join read as a road leaving town rather than as
// tarmac beginning in a field. It is found by looking at the world rather than by authoring a zone
// id anywhere, because the world already says it: a rim tile carrying road IS the way out.
//
// ⚠ THIS CHANGES THE ANCHOR AND NOTHING ELSE. The crossing's rooms still hang off the tile you
// actually walked out of, `originSign` still names the place, and a walker's void is untouched. All
// that becomes canonical is where the road's GEOMETRY starts — which is precisely the thing that
// has to be knowable before you get there.
//
// ⚠ AND IT LIVES HERE RATHER THAN IN voidwalking, which is where it reads like it belongs. That
// plugin imports nothing from flight and nothing from this one (see the note on the crossingChain
// import above — it is deliberately a one-way edge), and the road test wants flight's `isRoadCell`.
// Trucking already depends on both, so putting it here adds no edge at all.
//
// ⚠ GATES ARE PLURAL, AND THAT IS DELIBERATE FROM THE FIRST LINE. The obvious shape is one gate per
// region, it is simpler, and it would have to be torn out: the design this is heading for is a road
// NETWORK where a region has several exits and a neighbour is reached through whichever one faces
// it — worked out from the map rather than authored. A singular gate bakes the opposite assumption
// into every caller, so there is no singular gate. A region publishes its exits; a ROAD is a pair of
// them; and which pair two regions use is a question with an answer (see `gatePair`) rather than a
// constant. Today most regions publish exactly one, and everything below reads identically for that
// case — which is what makes this a step rather than a promise.
//
// Cached: the world is static between deploys and this walks every zone once.
const _gates = new Map();
export function regionGates(regionKey) {
  if (_gates.has(regionKey)) return _gates.get(regionKey);
  const cand = [];
  let scanned = 0;
  for (const z of getAllZones()) {
    scanned++;
    if (z.map_id !== 'map_world' || (z.grid_z ?? 0) !== 0) continue;
    if (z.flags?.region_id !== regionKey) continue;
    if (!isRoadCell({ flags: z.flags || {} })) continue;
    // A rim tile: the map genuinely stops on at least one side of it. `surfaceAt` indexes exactly
    // the placed surface tiles, so this is the same question voidwalking's own rim test asks — a
    // missing EXIT is a wall, a missing TILE is the edge of the world.
    const rim = [[0, -1], [0, 1], [1, 0], [-1, 0]]
      .some(([ddx, ddy]) => !surfaceAt(z.grid_x + ddx, z.grid_y + ddy));
    if (rim) cand.push({ id: z.id, x: z.grid_x, y: z.grid_y });
  }
  // ⚠ ONE MOUTH IS ONE EXIT. A road reaching the rim is two or three tiles wide by the time it gets
  // there (it has to be — see the 8-connectivity note in corridor.js), so the raw candidates come
  // out as clumps. Left unclustered, a single way out of town would publish itself as four gates
  // and the pair-chooser below would pick between four names for one place. Adjacent candidates are
  // therefore one gate, and the clump elects the member nearest its own centre.
  const by = new Map(cand.map((c) => [`${c.x},${c.y}`, c]));
  const seen = new Set(), out = [];
  for (const c of cand) {
    if (seen.has(c.id)) continue;
    const clump = [], stack = [c];
    seen.add(c.id);
    while (stack.length) {
      const cur = stack.pop(); clump.push(cur);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const nb = by.get(`${cur.x + dx},${cur.y + dy}`);
        if (nb && !seen.has(nb.id)) { seen.add(nb.id); stack.push(nb); }
      }
    }
    const mx = clump.reduce((a, p) => a + p.x, 0) / clump.length;
    const my = clump.reduce((a, p) => a + p.y, 0) / clump.length;
    // ⚠ TIES BROKEN ON THE COORDINATE, NEVER ON ITERATION ORDER. `getAllZones()` yields a Map's
    // insertion order and a content import can reshuffle it, which would silently move every road
    // in the game without a line of code changing.
    clump.sort((p, q) => ((p.x - mx) ** 2 + (p.y - my) ** 2) - ((q.x - mx) ** 2 + (q.y - my) ** 2)
      || p.x - q.x || p.y - q.y);
    out.push({ ...clump[0], width: clump.length });
  }
  out.sort((p, q) => p.x - q.x || p.y - q.y);   // stable order, for the same reason
  // ⚠ AN ANSWER DERIVED FROM AN EMPTY WORLD IS NOT AN ANSWER, AND MEMOISING IT IS PERMANENT. Ask
  // this before the zones are loaded — a boot ordering, a plugin that reaches for a gate at module
  // scope, a reload caught mid-swap — and the scan walks nothing, finds no mouths, and caches "this
  // region has no way out" for the life of the process. Nothing re-derives it: the only thing that
  // clears this map is the zone-reload hook, and a region with no gates does not produce the road
  // whose absence would make anybody call one.
  //
  // The symptom is Coldwater's south road running to the rim and simply stopping, because every
  // road in the game is anchored on a pair of these. A region that genuinely has no road mouth is a
  // real empty answer and is still cached; a scan that saw no zones at all is not.
  if (scanned) _gates.set(regionKey, out);
  return out;
}

// WHICH WAY OUT FACES WHICH NEIGHBOUR — the question the network turns on, answered from the map.
// Nearest pair of exits wins, which is what "nearby regions share a road and use different exits"
// means in arithmetic. With one exit each it degenerates to the only possible answer, so this is
// live and exercised long before any region grows a second.
//
// ⚠ NULL RATHER THAN A GUESS. A region with no road reaching its rim publishes no exits, and every
// caller falls back to the tile the driver actually left from — the behaviour that shipped.
// Which of a region's entrances is nearest a point — the one a walker stepping off the edge there,
// or a rig driving out there, is using.
export function nearestGate(regionKey, x, y) {
  let best = null, bd = Infinity;
  for (const g of regionGates(regionKey)) { const d = (g.x - x) ** 2 + (g.y - y) ** 2; if (d < bd - 1e-9) { bd = d; best = g; } }
  return best;
}
// The destinations whose road leaves from the entrance nearest (x, y). A region with one entrance
// keeps them all; so does a destination with no road (no pair), which is the old behaviour.
export function destsFromGate(regionKey, x, y, dests) {
  const gates = regionGates(regionKey);
  if (gates.length < 2) return dests;
  const g = nearestGate(regionKey, x, y);
  return (dests || []).filter((d) => { const p = d.region ? gatePair(regionKey, d.region) : null; return !p || p.from.id === g.id; });
}
export function gatePair(aKey, bKey) {
  // A destination may PIN the entrance its road uses (the 'gate' field in content/map/voids.json),
  // so two roads can leave by one entrance and share it; otherwise the closest pair of entrances wins.
  const pin = (k, other) => (VOIDS[k]?.dests || []).find((d) => d.region === other)?.gate || null;
  const pa = pin(aKey, bKey), pb = pin(bKey, aKey);
  const A = regionGates(aKey).filter((g) => !pa || g.id === pa), B = regionGates(bKey).filter((g) => !pb || g.id === pb);
  if (!A.length || !B.length) return null;
  let best = null;
  for (const a of A) for (const b of B) {
    const d2 = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    if (!best || d2 < best.d2 - 1e-9) best = { a, b, d2 };
  }
  return best ? { from: best.a, to: best.b } : null;
}
// Drop the memoised rim gates. Called by regress (which rebuilds the world between suites) AND, in
// production, off the zone-reload hook in index.js — a gate is derived from tile POSITIONS, so an
// editor moving a region moves its road mouths and this is what stops the highway anchoring itself
// to where they used to be. The leading underscore is now a misnomer kept for its callers.
//
// ⚠ IT BUMPS A GENERATION, because a second cache is built ON TOP of this one. `roadnet.js` holds
// the whole week's road network, every metre of which is anchored on a gate — so a cleared gate
// cache and a live network is a highway running to where a mouth used to be, drawn confidently
// under a pilot who has no way to know. Making that a second thing to remember to call is how it
// gets forgotten (regress already clears gates directly, in the middle of a suite), so the network
// validates against this counter instead and cannot be left behind.
let _gateGen = 0;
export const gateGeneration = () => _gateGen;
export const _clearGateCache = () => { _gates.clear(); _gateGen++; };

// ── THE INTERCHANGE ──────────────────────────────────────────────────────────
//
// A gate's own junction, out in the waste. Every road leaving that gate runs down the SAME spoke to
// it and only diverges there, which is what turns the fork from a room boundary into a place: you
// can see it, the boards can point at it, and it is the same piece of tarmac for everybody.
//
// PLACED, NOT AUTHORED. It sits `SPOKE_LEN` tiles out from the gate along the mean bearing to
// everywhere that gate can reach — so it is ahead of you as you leave, roughly on the way to all of
// your options, and it moves by itself when a destination is added. A hub, in the end, is nothing
// more than an interchange that several roads meet at; nothing here has to know which kind it is.
//
// ⚠ FAR ENOUGH OUT THAT THE ROADS HAVE ROOM TO PART. Inside the minimum turn radius the limbs
// leaving it would have to bend tighter than the geometry allows (see MIN_RADIUS and the fold
// invariant), so they would either fold through their own verge or leave as one road that slowly
// smears apart. This is comfortably outside it.
const SPOKE_LEN = 140;
// How far a destination may sit off its interchange's own heading. A road leaving an interchange
// turns by this much at most, and the bound is not taste: cells are classified by distance from the
// centreline out to OFFROAD_R, so a turn tighter than that radius folds the verge through itself and
// `locate` begins handing out two answers for one tile.
const GROUP_HALF = 34;
// ── WHICH DESTINATIONS CAN SHARE AN INTERCHANGE ──────────────────────────────
//
// ⚠ THE ONES THAT GO THE SAME WAY, AND ONLY THOSE. One interchange per gate is the tidy model and
// it does not survive contact with Coldwater: the Reach is south, Terminus east, Deadwater west, a
// fan of more than 120°, so whichever direction the junction faces at least one road has to leave
// it through a hairpin. Aiming at the mean of destination POSITIONS gave 101°; the mean of
// DIRECTIONS gave 90°; no single point does better, because the spread is the problem and placement
// cannot divide it.
//
// So a gate grows as many interchanges as it needs. Destinations are grouped by bearing, each group
// gets its own junction, and roads share a spoke exactly when they genuinely start off the same way
// — which is what a shared spoke was always supposed to MEAN. It is the same answer as "a region
// has several exits", one level down, and arrived at from the same direction: the map says how many
// there should be, so nothing authors a number.
function destGroups(regionKey, gate) {
  const dirs = [];
  for (const d of VOIDS[regionKey]?.dests || []) {
    const p = d.region ? gatePair(regionKey, d.region) : null;
    if (!p) continue;
    // ⚠ ONLY THIS ENTRANCE'S ROADS. With two mouths, a road leaving from the other side of the
    // region would otherwise pull this interchange toward a direction nothing here drives.
    if (p.from.id !== gate.id) continue;
    const vx = p.to.x - gate.x, vy = p.to.y - gate.y, len = Math.hypot(vx, vy);
    if (len < 1e-6) continue;
    dirs.push({ region: d.region, key: d.key, ux: vx / len, uy: vy / len, len,
      bearing: (Math.atan2(vx, -vy) * 180 / Math.PI + 360) % 360 });
  }
  dirs.sort((a, b) => a.bearing - b.bearing || (a.region < b.region ? -1 : 1));
  const groups = [];
  for (const d of dirs) {
    // Joins the first group whose heading it is already within — greedy, and deterministic because
    // the list is sorted by bearing and then by name rather than by whatever order the table is in.
    const g = groups.find((grp) => {
      const bx = grp.ux / grp.n, by = grp.uy / grp.n;
      const dot = (bx * d.ux + by * d.uy) / Math.max(1e-9, Math.hypot(bx, by));
      return Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI <= GROUP_HALF;
    });
    if (g) { g.ux += d.ux; g.uy += d.uy; g.n++; g.far = Math.max(g.far, d.len); g.members.push(d); }
    else groups.push({ ux: d.ux, uy: d.uy, n: 1, far: d.len, members: [d] });
  }
  return groups;
}
export function interchangeFor(regionKey, gate, destRegion = null) {
  const g = gate || regionGates(regionKey)[0];
  if (!g) return null;
  // ⚠ AN AUTHORED HUB WINS (content/map/voids.json `hub`): every road out of this gate runs down ONE
  // main highway `distance` tiles `toward` a compass direction, and only branches there. Without it
  // each road splits off at the gate on its own bearing, which reads as a fan of roads leaving town
  // rather than one road out of it.
  const hub = VOIDS[regionKey]?.hub;
  if (hub && hubDir(hub.toward) && hub.distance > 0) {
    const [ux, uy] = hubDir(hub.toward);
    return { x: g.x + ux * hub.distance, y: g.y + uy * hub.distance };
  }
  const groups = destGroups(regionKey, g);
  const grp = destRegion ? groups.find((q) => q.members.some((m) => m.region === destRegion)) : groups[0];
  if (grp) {
    const u = Math.hypot(grp.ux, grp.uy);
    if (u < 1e-6) return null;
    // Never past the halfway point — on a short hop the two interchanges would otherwise overshoot
    // each other and the middle would run BACKWARDS between them, a road doubling back on itself.
    const reach = Math.min(SPOKE_LEN, grp.far * 0.4);
    return { x: g.x + (grp.ux / u) * reach, y: g.y + (grp.uy / u) * reach };
  }
  const v = VOIDS[regionKey];
  // ⚠ THE MEAN OF DIRECTIONS, NOT OF PLACES. Averaging destination COORDINATES lets the furthest one
  // drag the answer: Terminus is three times as far away as the Reach, so it pulled the interchange
  // round behind the road to the Reach and the two segments met at 101° — a hairpin at the junction,
  // which is not merely ugly. Cells are classified by distance from the centreline out to OFFROAD_R,
  // so a turn tighter than that radius folds the verge through itself and `locate` starts handing
  // out two answers for one tile. Unit vectors weight every destination as one direction, which is
  // what "roughly on the way to all of your options" actually means.
  let ax = 0, ay = 0, n = 0, far = 0;
  for (const d of v?.dests || []) {
    const p = d.region ? gatePair(regionKey, d.region) : null;
    if (!p) continue;
    const vx = p.to.x - g.x, vy = p.to.y - g.y, len = Math.hypot(vx, vy);
    if (len < 1e-6) continue;
    ax += vx / len; ay += vy / len; n++; far = Math.max(far, len);
  }
  if (!n) return null;
  let dx = ax / n, dy = ay / n;
  const m = Math.hypot(dx, dy) * far;   // direction from the unit mean, reach from the real spread
  if (m < 1e-6) return null;
  const u = Math.hypot(dx, dy); dx /= u; dy /= u;
  // ⚠ NEVER PAST THE HALFWAY POINT. On a short hop the two interchanges would otherwise overshoot
  // each other and the middle segment would run BACKWARDS between them — a road that doubles back
  // on itself, which `locate` resolves by handing out two answers for one tile.
  const reach = Math.min(SPOKE_LEN, m * 0.4);
  return { x: g.x + dx * reach, y: g.y + dy * reach };
}

// ── THE WHOLE ROAD, GATE TO GATE ─────────────────────────────────────────────
// spoke out → the middle → spoke in, reversed. The middle is seeded on the PAIR of gates, so this
// road and the one built from the other end are the same tarmac driven in opposite directions; each
// spoke is seeded on its own gate, so it is shared by every road that leaves it.
const HUB_DIR = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
// ── A REGION WITH A HUB ──────────────────────────────────────────────────────
//
// content/map/voids.json `hub: { toward, distance }`: every road out of the gate runs down ONE trunk
// `distance` tiles `toward` a compass direction. The destination whose road carries straight on
// from the hub is the MAINLINE and continues off the end of the trunk; every other road leaves the
// trunk RAMP_BACK tiles earlier on a slip road that starts on the trunk's heading and curves away
// (corridorFor's `h0`), so nothing meets the trunk at an angle sharper than a road can hold. The
// trunk is built once per gate and CUT where a slip road leaves it, so every road using it shares
// the same tarmac to the tile.
// The route numbers on each typed piece of a road. A trunk carries every road that leaves through
// its gate (concurrent numbers: the main road out of Coldwater is 1/2/3); anything else carries its
// own road's number. Written once at build, read by the boards and the map.
function tagNumbers(route, fromKey, toKey, hubKey) {
  const own = routeNumber(fromKey, toKey);
  const trunkNums = hubKey ? [...new Set((VOIDS[hubKey]?.dests || [])
    .map((d) => (d.region ? routeNumber(hubKey, d.region) : null)).filter(Boolean))].sort((a, b) => Number(a) - Number(b)) : [];
  const merged = route.mergedInto ? routeNumber(route.mergedInto[0], route.mergedInto[1]) : null;
  const both = [...new Set([own, merged].filter(Boolean))].sort((a, b) => Number(a) - Number(b));
  for (const g of route.segments || []) {
    const onHubTrunk = String(g.seedKey || '').startsWith('trunk|');
    if (onHubTrunk && trunkNums.length) g.nums = trunkNums;
    else if (merged && g.shared) g.nums = both;        // the stretch it shares with the road it joined
    else g.nums = own ? [own] : [];
  }
}
// "Route 1/2/3 · old trunk road" for a point on a road — the line a board carries above its rows.
export function routeLabelAt(route, s) {
  const g = segmentAt(route, s);
  if (!g?.nums?.length) return null;
  return `Route ${g.nums.join('/')} · ${typeAt(route, s).label}`;
}
const RAMP_BACK = 18;   // how far before the hub a slip road leaves the trunk
const RAMP_TYPE_L = 16; // how much of a slip road is ramp before it is a branch
// A hub's direction: a compass word, or a bearing in degrees (0 = north, 90 = east).
function hubDir(toward) {
  if (HUB_DIR[toward]) return HUB_DIR[toward];
  const b = Number(toward);
  if (!Number.isFinite(b)) return null;
  const r = b * Math.PI / 180;
  return [Math.sin(r), -Math.cos(r)];
}
function hubSide(key, gate, otherKey, window, nodes) {
  const hub = VOIDS[key]?.hub, dir = hub && hubDir(hub.toward);
  if (!dir || !(hub.distance > 0)) return null;
  const end = { x: gate.x + dir[0] * hub.distance, y: gate.y + dir[1] * hub.distance };
  const trunk = corridorFor(key, 'trunk', window, nodes, 0, null,
    { x0: gate.x, y0: gate.y, x1: end.x, y1: end.y }, `trunk|${gate.id}`);
  trunk.hwType = 'trunk';
  // Which road carries straight on: the one whose far end lies nearest the trunk's own direction.
  let main = null, best = Infinity;
  for (const d of VOIDS[key]?.dests || []) {
    const p = d.region ? gatePair(key, d.region) : null;
    if (!p || p.from.id !== gate.id) continue;
    const a = Math.atan2(p.to.y - end.y, p.to.x - end.x) - Math.atan2(dir[1], dir[0]);
    const off = Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));
    if (off < best - 1e-9 || (Math.abs(off - best) < 1e-9 && d.region < main)) { best = off; main = d.region; }
  }
  // `ramps: false` is a Y: every road carries on from the end of the trunk on its own curve.
  const through = hub.ramps === false || main === otherKey;
  const cut = through ? trunk : sliceRoute(trunk, Math.max(4, trunk.L - RAMP_BACK));
  cut.hwType = 'trunk';
  const at = corridorPos(trunk, cut.L, 0);
  return { pieces: [cut], x: at.x, y: at.y, h0: at.heading, ramp: !through };
}

// ── ONE ROAD INTO AN ENTRANCE ────────────────────────────────────────────────
// A road into an entrance that a HUB road already reaches merges into that road rather than running
// its own tarmac beside it to the same place: it runs from its own gate to the point on the hub road
// it can join most gently, then shares the hub road the rest of the way. Returns { link, shared,
// withKeys } built in the direction plainKey -> farKey, or null when there is nothing to join or no
// join is gentle enough (the road is then built as a plain road).
const MERGE_STEP = 5, MERGE_MAX = 25, MERGE_KEEP = 18, MERGE_DETOUR = 1.5;   // tiles between candidates; steepest join; tiles kept clear of the entrance
// ⚠ A LINK MAY ONLY TOUCH THE ROADS IT JOINS AT ITS ENDS. Built backwards from a tangent join, a
// link can hug the road it joins (the far road curves away, the link carries on straight, and the
// two run side by side) and then have to cross it to reach its other end. That passed every angle
// test and laid Route 5 across Route 3 in an X, then six tiles beside it for forty more: two roads
// where a junction was meant. So past its first and last ten tiles a link has to open a gap to the
// roads it connects, growing to LINK_CLEAR, or it is not a candidate.
const LINK_CLEAR = 8;
function linkClear(link, roads) {
  for (let s = 0; s <= link.L; s += 2) {
    const need = Math.min(LINK_CLEAR, (Math.min(s, link.L - s) - 10) * 0.3);
    if (need <= 0) continue;
    const p = corridorPos(link, s, 0);
    for (const r of roads) {
      const hit = r && corridorLocate(r, p.x, p.y);
      if (hit && Math.abs(hit.t) < need) return false;
    }
  }
  return true;
}
function mergeInto(plainKey, plainGate, farKey, farGate, window, nodes, seed) {
  let best = null;
  for (const d of VOIDS[farKey]?.dests || []) {
    if (!d.region || d.region === plainKey || !VOIDS[d.region]?.hub) continue;
    const p = gatePair(farKey, d.region);
    if (!p || p.from.id !== farGate.id) continue;
    const hubRoad = networkRoute(d.region, farKey, window, nodes);   // built from the hub side, ends at farGate
    if (!hubRoad) continue;
    for (let s = MERGE_STEP; s < hubRoad.L - MERGE_KEEP; s += MERGE_STEP) {
      if (segOf(hubRoad, s)?.seedKey?.startsWith('trunk|')) continue;   // never onto the shared trunk
      const m = corridorPos(hubRoad, s, 0);
      if (Math.hypot(m.x - plainGate.x, m.y - plainGate.y) < 24) continue;
      // ⚠ BUILT BACKWARDS, FROM THE JOIN. Leaving the hub road on its own heading (reversed) and
      // turning in toward this road's gate makes the join TANGENT, the way a real merge is; built
      // the obvious way, from the gate toward the join, it arrives at whatever angle the gate lies
      // at, which here was 56-150°. The only free angle left is at the gate, a road's end.
      const back = corridorFor(plainKey, farKey, window, nodes, 0, null,
        { x0: m.x, y0: m.y, x1: plainGate.x, y1: plainGate.y, h0: (m.heading + 180) % 360 }, seed);
      const link = reverseRoute(back);
      let worst = Math.abs(((m.heading - link.legs[link.legs.length - 1].deg) % 360 + 540) % 360 - 180);   // measured, see cutOff
      for (let i = 1; i < link.legs.length - 1; i++) worst = Math.max(worst, Math.abs(((link.legs[i].deg - link.legs[i - 1].deg) % 360 + 540) % 360 - 180));
      if (worst > MERGE_MAX || !linkClear(link, [hubRoad])) continue;
      const score = link.L + (hubRoad.L - s);
      if (!best || score < best.score) best = { score, link, shared: sliceRoute(hubRoad, hubRoad.L, s), withKeys: [d.region, farKey] };
    }
  }
  return best;
}
// ── A CUT-OFF: SHARE A HUB ROAD AT BOTH ENDS ─────────────────────────────────
// When the road's OWN entrance is also reached by a hub road, it should leave on that road, peel off,
// cut across and join the hub road at the other end, rather than run its own tarmac beside either.
// The link is built backwards from the far join (tangent there) and kept only where it also lands
// within MERGE_MAX of the near road's heading. Returns { near, link, far, withNear, withFar } in the
// direction plainKey -> farKey, or null.
function cutOff(plainKey, plainGate, farKey, farGate, window, nodes, seed) {
  const hubNear = (VOIDS[plainKey]?.dests || []).find((d) => d.region && d.region !== farKey && VOIDS[d.region]?.hub
    && gatePair(plainKey, d.region)?.from.id === plainGate.id);
  const hubFar = (VOIDS[farKey]?.dests || []).find((d) => d.region && d.region !== plainKey && VOIDS[d.region]?.hub
    && gatePair(farKey, d.region)?.from.id === farGate.id);
  if (!hubNear || !hubFar) return null;
  const nearRoad = reverseRoute(networkRoute(hubNear.region, plainKey, window, nodes));   // starts at plainGate
  const farRoad = networkRoute(hubFar.region, farKey, window, nodes);                     // ends at farGate
  if (!nearRoad || !farRoad) return null;
  const onTrunk = (r, q) => String(segOf(r, q)?.seedKey || '').startsWith('trunk|');
  let best = null;
  for (let sa = 10; sa < nearRoad.L - 10; sa += 8) {
    if (onTrunk(nearRoad, sa)) continue;
    const A = corridorPos(nearRoad, sa, 0);
    for (let sm = 10; sm < farRoad.L - MERGE_KEEP; sm += 8) {
      if (onTrunk(farRoad, sm)) continue;
      const M = corridorPos(farRoad, sm, 0);
      if (Math.hypot(M.x - A.x, M.y - A.y) < 24) continue;
      const link = reverseRoute(corridorFor(plainKey, farKey, window, nodes, 0, null,
        { x0: M.x, y0: M.y, x1: A.x, y1: A.y, h0: (M.heading + 180) % 360 }, seed));
      const land = Math.abs(((link.legs[0].deg - A.heading) % 360 + 540) % 360 - 180);
      // ⚠ TANGENT BY INTENT IS NOT TANGENT: a link shorter than the builder's approach distance is
      // drawn as one straight leg and skips the turn-in, so the join is measured, not assumed.
      const join = Math.abs(((M.heading - link.legs[link.legs.length - 1].deg) % 360 + 540) % 360 - 180);
      let worst = Math.max(land, join);
      for (let i = 1; i < link.legs.length; i++) worst = Math.max(worst, Math.abs(((link.legs[i].deg - link.legs[i - 1].deg) % 360 + 540) % 360 - 180));
      if (worst > MERGE_MAX || !linkClear(link, [nearRoad, farRoad])) continue;
      // Favour the shortest road of its own: two routes going the same way become one road as soon
      // as they meet, rather than running side by side to a late join. The detour cap bounds the total.
      const score = sa + link.L * 4 + (farRoad.L - sm);
      if (!best || score < best.score) best = { score, sa, sm, link, nearRoad, farRoad };
    }
  }
  if (!best) return null;
  return { near: sliceRoute(best.nearRoad, best.sa, 0), link: best.link, far: sliceRoute(best.farRoad, best.farRoad.L, best.sm),
    withNear: [hubNear.region, plainKey], withFar: [hubFar.region, farKey] };
}
const segOf = (route, s) => (route.segments || []).find((g) => s >= g.s0 && s < g.s0 + g.L) || null;

export function networkRoute(fromKey, toKey, window, nodes) {
  const pair = gatePair(fromKey, toKey);
  if (!pair) return null;
  // Neither end has a hub, but one end's entrance is already reached by a hub road: merge into it.
  if (!VOIDS[fromKey]?.hub && !VOIDS[toKey]?.hub) {
    const gap = Math.hypot(pair.to.x - pair.from.x, pair.to.y - pair.from.y);
    const seedM = `merge|${pairKey(pair.from.id, pair.to.id)}`;
    // ⚠ EVERY WAY OF SHARING IS TRIED AND THE ONE WITH THE LEAST ROAD OF ITS OWN WINS. A cut-off
    // (share a hub road at both ends) and a plain merge (share one at the far end) are both
    // candidates; whichever lays the shortest stretch of its own tarmac is taken, because two routes
    // going the same way should be one road as soon as they can be — the cut-off alone made the
    // Reach -> Deadwater road ride Route 2 north and then run beside Route 3 for 90 tiles.
    const cands = [];
    // `startShared`/`endShared`: how much of the built road, in its build direction, is shared tarmac
    // at each end. The TRUNK of the finished road is the shared stretch it STARTS on (what its fork
    // board stands on, and what its sibling roads share); joinRoutes would otherwise call the whole
    // first piece the trunk and put a fork board seventy tiles out.
    const finish = (built, flip, tag, startShared, endShared) => {
      if (!built || built.L > gap * MERGE_DETOUR) return null;
      const out = flip ? reverseRoute(built) : built;
      out.voidKey = fromKey;   // the link piece's identity is not the road's
      out.nodes = nodes; out.roomLen = out.L / Math.max(1, nodes); out.anchored = true;
      out.trunkL = flip ? endShared : startShared;
      tag(out, flip);
      return out;
    };
    const own = routeNumber(fromKey, toKey);
    const both = (x) => [...new Set([own, x].filter(Boolean))].sort((p, q) => Number(p) - Number(q));
    for (const [pk, pg, fk, fg, flip] of [[fromKey, pair.from, toKey, pair.to, false], [toKey, pair.to, fromKey, pair.from, true]]) {
      const c = cutOff(pk, pg, fk, fg, window, nodes, seedM);
      if (c) {
        c.link.hwType = routeType(fromKey, toKey);
        const out = finish(joinRoutes([c.near, c.link, c.far]), flip, (o, fl) => {
          o.cutOff = true;   // its seams are junctions with other roads (joinPointsFor)
          tagNumbers(o, fromKey, toKey, null);
          // The near stretch carries the road it leaves on, the far stretch the road it joins.
          const nA = routeNumber(...c.withNear), nB = routeNumber(...c.withFar), L0 = c.near.L, L1 = c.near.L + c.link.L;
          for (const g of o.segments || []) {
            const mid = g.s0 + g.L / 2, at = fl ? o.L - mid : mid;
            if (at < L0) g.nums = both(nA); else if (at > L1) g.nums = both(nB);
          }
        }, c.near.L, c.far.L);
        if (out) cands.push({ out, own: c.link.L });
      }
      const m = mergeInto(pk, pg, fk, fg, window, nodes, seedM);
      if (m) {
        m.link.hwType = routeType(fromKey, toKey);
        for (const g of m.shared.segments || []) g.shared = true;
        const out = finish(joinRoutes([m.link, m.shared]), flip, (o) => { o.mergedInto = m.withKeys; tagNumbers(o, fromKey, toKey, null); }, 0, m.shared.L);
        if (out) cands.push({ out, own: m.link.L });
      }
    }
    if (cands.length) { cands.sort((p, q) => p.own - q.own); return cands[0].out; }
  }
  const hA = hubSide(fromKey, pair.from, toKey, window, nodes);
  const hB = hA ? null : hubSide(toKey, pair.to, fromKey, window, nodes);
  if (hA || hB) {
    // Build from the hub end, so the branch leaves the trunk on the trunk's heading; the far end
    // arrives through that region's own interchange as any road does.
    // ⚠ THE BRANCH RUNS STRAIGHT TO THE FAR ENTRANCE, NOT TO ITS INTERCHANGE. Joined to the far
    // region's spoke it would meet it at whatever angle it arrived, which on a road that has just
    // swept round off a trunk is routinely past 100°, and a mid-road seam that sharp folds the verge
    // band. A road's END is the region's edge, where a turn has always been allowed.
    const [hk, ok, hs, og] = hA ? [fromKey, toKey, hA, pair.to] : [toKey, fromKey, hB, pair.from];
    const seed = `branch|${pairKey(pair.from.id, pair.to.id)}`;
    const branch = corridorFor(hk, ok, window, nodes, 0, null, { x0: hs.x, y0: hs.y, x1: og.x, y1: og.y, h0: hs.h0 }, seed);
    branch.hwType = routeType(fromKey, toKey);
    if (hs.ramp) branch.hwSplit = [{ L: RAMP_TYPE_L, type: 'ramp' }, { L: Infinity, type: branch.hwType }];
    const fromHub = joinRoutes([...hs.pieces, branch]);
    const out = hA ? fromHub : reverseRoute(fromHub);
    if (out) { out.nodes = nodes; out.roomLen = out.L / Math.max(1, nodes); out.anchored = true; tagNumbers(out, fromKey, toKey, hk); }
    return out;
  }
  // Each end asks for the interchange that serves THIS neighbour, so two roads share a spoke
  // exactly when they leave in the same direction.
  const iA = interchangeFor(fromKey, pair.from, toKey), iB = interchangeFor(toKey, pair.to, fromKey);
  if (!iA || !iB) return null;
  const spoke = (key, gate, ic) => corridorFor(key, 'spoke', window, nodes, 0, null,
    { x0: gate.x, y0: gate.y, x1: ic.x, y1: ic.y }, `spoke|${gate.id}`);
  // ⚠ THE MIDDLE IS BUILT ONCE, CANONICALLY, AND REVERSED FOR THE OTHER DIRECTION. Building it from
  // each end with the same seed is the obvious thing and it does not work: the wander integrates a
  // heading from wherever it starts, so running it from A toward B is not the mirror of running it
  // from B toward A. Same seed, same endpoints, two different curves — nine tiles apart at worst,
  // which regress caught on the first run and which is the entire bug this phase exists to kill.
  // So the lower-sorted gate id is the road's own direction (the same sort `pairKey` uses, for the
  // same reason: something has to decide and a coin flip is not a decision), and a driver coming
  // the other way gets it turned round rather than rebuilt.
  const canon = String(pair.from.id) < String(pair.to.id);
  const [m0, m1] = canon ? [iA, iB] : [iB, iA];
  const [k0, k1] = canon ? [fromKey, toKey] : [toKey, fromKey];
  const midCanon = corridorFor(k0, k1, window, nodes, 0, null,
    { x0: m0.x, y0: m0.y, x1: m1.x, y1: m1.y }, `mid|${pairKey(pair.from.id, pair.to.id)}`);
  const mid = canon ? midCanon : reverseRoute(midCanon);
  // Every piece of a plain road is built as the road's own type (content/map/routes.json).
  const ty = routeType(fromKey, toKey), sA = spoke(fromKey, pair.from, iA), sB = spoke(toKey, pair.to, iB);
  for (const r of [sA, mid, sB]) if (r) r.hwType = ty;
  const out = joinRoutes([sA, mid, reverseRoute(sB)]);
  if (out) { out.nodes = nodes; out.roomLen = out.L / Math.max(1, nodes); out.anchored = true; tagNumbers(out, fromKey, toKey, null); }
  return out;
}

// THE ONE PLACE A DRIVEN ROAD IS BUILT. Joining the corridor and changing your mind at the fork
// both come through here, so the two can never produce roads that disagree — which they would the
// first time one of them learned about a new argument and the other did not.
//
// ⚠ IT FALLS BACK TO THE OLD BUILDER, and that is not timidity. The network needs a gate at BOTH
// ends and a region key on the destination; a crossing that cannot supply those (a void whose road
// never reaches its rim, a dest with no region) still has to be drivable, and the pre-network road
// is a perfectly good road — it is only a lonely one. Regress asserts every shipped void takes the
// network path, so this is a fallback rather than a second way of doing things.
// THE SAME ROAD, WITHOUT A RIG. A crossing's geometry is deterministic — same instance, same seed,
// same anchor — so a walker on foot out there is on the very road a truck would be on, and asking
// for it needs nothing but the crossing. Exported so the sidebar map (mmroad.js) builds its window
// from THIS builder rather than from a second one that would drift the first time a bend is tuned.
export function routeForCrossing(instanceId, destKey, nodes) {
  const info = instanceId ? crossingInfo(instanceId) : null;
  if (!info) return null;
  return routeForRig({ instanceId, voidKey: info.voidKey, window: info.window, trunk: info.trunk || 1 },
    destKey, nodes);
}
function routeForRig(rig, destKey, nodes) {
  const info = rig.instanceId ? crossingInfo(rig.instanceId) : null;
  const dests = destsFor(rig.voidKey, info);
  const region = dests.find((d) => d.key === destKey)?.region;
  const net = region && buildRoad(rig.voidKey, destKey, region, rig.window, nodes, dests);
  if (net) return net;
  return corridorFor(rig.voidKey, destKey, rig.window, nodes, rig.trunk, crossingPlan(rig.instanceId),
    anchorFor(rig.instanceId, destKey));
}

// ── THE FINISHED ROAD, AS EVERYTHING ELSE EXPECTS ONE ────────────────────────
// `networkRoute` is geometry. This is the road: identity stamped on it, boards worked out from the
// finished shape, and the other roads out of this gate hung off it so the fork is visible and
// drivable.
//
// ⚠ SIBLINGS ARE BUILT WITHOUT SIBLINGS OF THEIR OWN. It terminates the recursion, and it is the
// same rule the old builder followed for the same second reason: a sign is a thing the road you are
// ON tells you, and sixty boards facing a road nobody is driving are texture with a per-tile cost.
// ── WHERE ROADS MEET, FOR THE WEEK ───────────────────────────────────────────
// Every point where one road joins or leaves another: each hub's fork, and the seams of each road
// built by merging or cutting off. A road cannot see the second kind from its own geometry, because
// it is the OTHER road that comes in, so they are worked out once a week here and handed to the
// plazas, which keep clear of them. A fork asks for less clear road than a merge: the arms of a Y
// are apart within a few tiles, and a merge converges over thirty.
const FORK_CLEAR = 24;
let _joins = null, _joinsKey = '';
function joinPointsFor(window) {
  const key = `${window}|${gateGeneration()}`;
  if (_joins && _joinsKey === key) return _joins;
  const out = [], seen = new Set();
  for (const fromKey of Object.keys(VOIDS)) {
    if (VOIDS[fromKey]?.hub) {
      for (const d of destsFor(fromKey, null)) {
        const pair = gatePair(fromKey, d.region), hs = pair && hubSide(fromKey, pair.from, d.region, window, d.nodes);
        if (hs && !out.some((p) => Math.hypot(p.x - hs.x, p.y - hs.y) < 1)) out.push({ x: hs.x, y: hs.y, clear: FORK_CLEAR });
      }
      continue;
    }
    for (const d of destsFor(fromKey, null)) {
      if (VOIDS[d.region]?.hub) continue;
      const pair = gatePair(fromKey, d.region);
      if (!pair) continue;
      const k = pairKey(pair.from.id, pair.to.id);
      if (seen.has(k)) continue;
      seen.add(k);
      // Only a road built onto another has junctions at its seams; a plain road's seams are where
      // its own pieces meet.
      const r = networkRoute(fromKey, d.region, window, d.nodes);
      if (!r || !(r.mergedInto || r.cutOff)) continue;
      for (const b of r.bends || []) if (b.seam) { const p = corridorPos(r, b.s, 0); out.push({ x: p.x, y: p.y }); }
    }
  }
  _joins = out; _joinsKey = key;
  return out;
}

export function buildRoad(fromKey, destKey, toRegion, window, nodes, dests = null, withSiblings = true) {
  const road = networkRoute(fromKey, toRegion, window, nodes);
  if (!road) return null;
  road.destKey = destKey;
  road.origin = dests ? (VOIDS[fromKey]?.sign || VOIDS[fromKey]?.origin || null) : null;
  // The inspection plazas, worked out from the same finished geometry the boards are and gated the
  // same way — a sibling limb is built with no destinations, so it gets neither. See plaza.js.
  attachPlazas(road, dests, dests?.length ? joinPointsFor(window) : []);
  road.branches = [];
  if (withSiblings) {
    for (const d of dests || []) {
      if (d.key === destKey || !d.region) continue;
      const b = buildRoad(fromKey, d.key, d.region, window, d.nodes || nodes, null, false);
      if (b) road.branches.push({ key: d.key, name: d.name || d.key, route: b });
    }
  }
  // ⚠ THE BOARDS GO UP AFTER THE BRANCHES, or a fork board cannot name the roads leaving the fork:
  // its rows are read off road.branches, which was still empty when this ran first.
  attachSigns(road, dests);
  return road;
}

// Every destination out of a void, in the shape `buildRoad` and `signsFor` both want. Derived from
// the crossing where there is one and from the void's own table where there is not, so the approach
// preview and the live drive are looking at the same list.
//
// Exported for `roadnet.js`, which enumerates every road in the world and must ask this question
// rather than re-derive it: the `d.length`-versus-`crossingRooms` trap below is exactly the sort of
// thing a second copy gets wrong, and it did once already (a road with no segments at all).
export function destsFor(voidKey, info) {
  const src = info?.dests || VOIDS[voidKey]?.dests || [];
  return src.map((d) => ({
    key: d.key,
    name: d.sign || d.heading || d.key,
    region: d.region || null,
    // ⚠ THE DERIVATION, NOT `d.length`. A live crossing wins — those are the rooms that actually
    // exist — but a table read falls through to crossingRooms rather than to a field that is now
    // usually absent. Reading `d.length` here is what made the approach preview build a road with
    // no segments the moment the counts became derived.
    nodes: (info ? crossingChain(info.instanceId || null, d.key)?.length : 0)
      || d.nodes || crossingRooms(voidKey, d) || 0,
  })).filter((d) => d.region && d.nodes > 0);
}

// ── THE TWO REAL TILES A ROAD RUNS BETWEEN ───────────────────────────────────
// The whole point of anchoring: the crossing already knows both ends as ZONES, and both zones
// already carry `grid_x`/`grid_y`, so the road can be laid in the same coordinates the flight sim
// and a walker's own tile use. Nothing new is authored and nothing is stored — this is a lookup of
// two rows that were always there.
//
// ⚠ RETURNS NULL RATHER THAN A GUESS. A missing coordinate on either end means the legacy local
// frame, which still drives correctly; a fabricated one would put the road somewhere real and
// wrong, and every downstream consumer would believe it.
function anchorFor(instanceId, destKey) {
  const info = instanceId ? crossingInfo(instanceId) : null;
  if (!info) return null;
  // ⚠ THE GATE FIRST, THE TILE YOU LEFT FROM ONLY AS A FALLBACK. Anchoring on `originZone` — where
  // the driver happened to be standing — is what made the road unknowable until after you had left
  // it, and therefore undrawable on the approach. The gate is the region's own road running off the
  // map (see voidGateTile), so the same crossing produces the same road for everybody, every time,
  // and a preview built before you cross is the road you actually get rather than a guess at it.
  const dest = (info.dests || []).find((d) => d.key === destKey);
  // GATE TO GATE where both ends publish one, which is what makes a road a thing joining two places
  // rather than a thing leaving one. `gatePair` picks the exits that face each other, so a region
  // with several ways out uses the one pointing at this neighbour.
  const pair = dest?.region ? gatePair(info.voidKey, dest.region) : null;
  if (pair) return { x0: pair.from.x, y0: pair.from.y, x1: pair.to.x, y1: pair.to.y,
    fromGate: pair.from.id, toGate: pair.to.id };
  // Falling back a piece at a time rather than all at once: an origin gate with no gate at the far
  // end still fixes the near end, which is the half the approach preview depends on.
  const g = regionGates(info.voidKey)[0];
  const from = g || getZone(info.originZone);
  const to = getZone(dest?.dest);
  const x0 = g ? g.x : from?.grid_x, y0 = g ? g.y : from?.grid_y;
  if (x0 == null || to?.grid_x == null) return null;
  return { x0, y0, x1: to.grid_x, y1: to.grid_y, fromGate: g?.id || null, toGate: null };
}

// ── THE ROAD YOU CAN SEE BEFORE YOU ARE ON IT ────────────────────────────────
//
// The whole point of the gate. A crossing instance does not exist until you strike out, so the
// approach cannot ask one what the road looks like — but every argument `corridorFor` takes is now
// static: the void's own table gives the destinations and the room counts, `voidGateTile` gives the
// origin, and the week gives the seed. So the road over the waste is derivable from a standing
// start, and the city leg can render the same geometry the corridor leg will.
//
// ⚠ IT MUST BE THE SAME ROAD, NOT A SIMILAR ONE. Every argument here is the one `joinCorridor`
// passes, and regress asserts the two routes come out identical for a real crossing — because a
// preview that differs by so much as its seed is a road that visibly jumps at the exact moment the
// pop-in used to happen, which is the bug wearing a different hat.
//
// Cached per void+week: the road is a pure function of those, so this builds once and every rig in
// the region reads the same object.
const _preview = new Map();
let _previewGen = -1;
function previewRoute(voidKey, window, near = null) {
  // ⚠ THIS IS THE THIRD CACHE BUILT ON THE RIM GATES, AND IT WAS THE ONE NOBODY GUARDED. Every
  // metre of this road is anchored on a gate pair, so a gate that moves invalidates it exactly as
  // it invalidates the network — which is why `_clearGateCache` bumps a generation and `roadnet.js`
  // validates against the counter rather than trusting somebody to remember a second call. The
  // reload hook clears the gates and the network follows; this map was never cleared in production
  // at all, so it went on handing every driver in the region a road anchored to a mouth that had
  // moved, or — worse — the null it happened to build before the world was loaded.
  if (_previewGen !== gateGeneration()) { _preview.clear(); _previewGen = gateGeneration(); }
  const gate0 = near ? nearestGate(voidKey, near.x, near.y) : null;
  const key = `${voidKey}|${window}|${gate0?.id || ''}`;
  if (_preview.has(key)) return _preview.get(key);
  const v = VOIDS[voidKey], gate = gate0 || regionGates(voidKey)[0];
  let route = null;
  // The approach builds the SAME road the crossing will, through the same function — which is the
  // whole contract of the preview (see the ⚠ above it) and is now one call rather than a careful
  // re-assembly of the same arguments in a second place.
  const all = destsFor(voidKey, null);
  const dests = near ? destsFromGate(voidKey, near.x, near.y, all) : all;
  if (dests.length) {
    const d = dests[0];
    // ⚠ AND A NULL IS NEVER CACHED. `buildRoad` answers null when the gate pair cannot be resolved,
    // which is a statement about THIS MOMENT — the world is still loading, the reload is mid-swap —
    // and not about the road. Stored, it is permanent: the region's approach highway never appears
    // again, and the tarmac out of town ends at the last placed tile with open waste past it.
    const road = buildRoad(voidKey, d.key, d.region, window, d.nodes, dests);
    if (!road) return null;
    return _preview.set(key, road).get(key);
  }
  if (v && gate) {
    // Each destination aimed at the exit that FACES it, not at the middle of the far region — the
    // same `gatePair` the real anchor uses, so the preview and the crossing agree limb for limb.
    const dests = (v.dests || []).map((d) => {
      const pair = d.region ? gatePair(voidKey, d.region) : null;
      const z = getZone(d.dest);
      return { key: d.key, name: d.sign || d.heading || d.key, nodes: crossingRooms(voidKey, d) | 0,
        x: pair ? pair.to.x : (z?.grid_x ?? null), y: pair ? pair.to.y : (z?.grid_y ?? null) };
    }).filter((d) => d.nodes > 0 && Number.isFinite(d.x));
    const first = dests[0];
    if (first) {
      const trunk = Math.max(1, v.trunk | 0);
      const pair = v.dests?.[0]?.region ? gatePair(voidKey, v.dests[0].region) : null;
      route = corridorFor(voidKey, first.key, window, first.nodes, trunk,
        { origin: v.sign || v.origin || null, dests },
        { x0: (pair?.from || gate).x, y0: (pair?.from || gate).y, x1: first.x, y1: first.y });
    }
  }
  if (!route) return null;   // same rule as the branch above — a road we could not build yet is not a road
  _preview.set(key, route);
  return route;
}
export { previewRoute as _previewRoute };   // regress only — the suite asserts it equals the joined route

// Which void's road, if any, runs off the edge of the region this rig is standing in. A rig nowhere
// near a void gets null and the city leg is exactly what it always was.
function previewFor(rig) {
  if (rig.leg !== 'city') return null;
  const here = surfaceAt(Math.round(rig.x), Math.round(rig.y));
  const voidKey = here?.flags?.region_id;
  if (!voidKey || !VOIDS[voidKey]) return null;
  return previewRoute(voidKey, currentVoidWindow(), { x: rig.x, y: rig.y });
}

// City → corridor. Called when the rig drives off the rim into a live crossing.
//
// ⚠ VEHICLE-NEUTRAL, with the functions under it (`switchLimb`, `leaveCorridor`, `landOn`,
// `crossToNode`, `reconcileCorridor`, `providerFor`). They read and write the leg fields on the
// object they are handed and nothing a truck alone has, and the podracer (plugins/podracer/seat.js)
// drives off the Scarletwastes rim through them. A rule about trucks goes in the caller, not here.
// `speedCap` is the one such rule that was here: a truck does not leave the world at cruise, a racer
// leaves it at whatever it was doing.
export function joinCorridor(rig, { instanceId, destKey, voidKey, window, chain, dest, trunk = 1, speedCap = 25 }) {
  rig.leg = 'corridor';
  rig.instanceId = instanceId; rig.destKey = destKey; rig.voidKey = voidKey;
  rig.window = window; rig.chain = chain; rig.dest = dest; rig.trunk = Math.max(1, trunk | 0);
  rig.route = routeForRig(rig, destKey, chain.length);
  rig.s = 0; rig.t = 0; rig.node = 0; rig.sMax = 0;
  const start = corridorPos(rig.route, 0, 0);
  rig.x = start.x; rig.y = start.y; rig.heading = start.heading;
  rig.speed = Math.min(rig.speed, speedCap);
  return rig;
}

// ── Changing your mind at the fork ───────────────────────────────────────────
// The junction, as a thing you can actually take. Both limbs already exist in the same crossing
// instance (voidwalking builds every dest's rooms up front and hangs them off the last trunk
// room), and the trunk tarmac is now seeded independently of the destination — so switching is
// genuinely just a different road AHEAD, with the odometer, the fuel and the rooms behind you
// untouched. Which is why this is four lines rather than a system: the two hard parts were
// decided in `crossingInfo` and `corridorFor`.
//
// The caller owns the RULE (you must still be on the trunk); this owns the move. Nothing here
// touches `current_zone`, and that is not an oversight: while you are on the trunk you are
// standing in a room BOTH chains contain, so there is nothing to move you to.
// ⚠ `keepPose` IS FOR THE LIMB YOU TOOK WITH THE WHEEL. Taking the fork by TYPING at it happens on
// the trunk, where both limbs are the same tarmac, so re-seating the rig on the new road's (s, t)
// is a no-op and the node can be settled here. Taking it by DRIVING onto the other limb is the
// opposite case in both respects: the truck is already exactly where it is and must not be moved
// under the driver, and `rig.node` has to be left alone so the caller's own comparison fires and
// walks them into the right room through `crossToNode` — the same path an ordinary node crossing
// takes. Two callers, two genuinely different situations, one move.
export function switchLimb(rig, { destKey, chain, dest, keepPose = false }) {
  rig.destKey = destKey; rig.chain = chain; rig.dest = dest;
  rig.route = routeForRig(rig, destKey, chain.length);
  rig.s = Math.min(rig.s, rig.route.L);
  if (keepPose) return rig;
  const p = corridorPos(rig.route, rig.s, rig.t);
  rig.x = p.x; rig.y = p.y;
  rig.node = nodeAt(rig.route, rig.s, chain.length);
  return rig;
}
// Is the fork still ahead of us? The last trunk room IS the junction, so the answer is "you have
// not left it yet" rather than "you have not reached it".
export const atOrBeforeFork = (rig) => rig.leg === 'corridor' && rig.route
  && rig.s <= (rig.route.trunkL || 0) + 2;

// Corridor → city. The far side of the crossing: drop the rig onto the destination region's tiles.
export function leaveCorridor(rig, x, y, heading = 180) {
  rig.leg = 'city';
  rig.x = x; rig.y = y; rig.heading = heading;
  rig.route = null; rig.chain = null; rig.s = 0; rig.t = 0; rig.node = 0;
  return rig;
}
// The whole step off the highway onto a placed tile: the far region on arrival, the tile you left
// from on turning back, or whatever ground the wheels found. The player is moved in RAM and the row
// written once, and `zone.entered` fires on a room outside the crossing's set, which is what tells
// voidwalking to tear the instance down. The prose is the caller's; this is the move.
export async function landOn(player, rig, zone) {
  removePlayerFromZone(player.id, player.current_zone);
  addPlayerToZone(player.id, zone.id);
  player.current_zone = zone.id;
  emit('zone.entered', { actor: player, zone: zone.id });
  await query('UPDATE players SET current_zone=$1 WHERE id=$2', [zone.id, player.id]).catch(() => {});
  leaveCorridor(rig, zone.grid_x, zone.grid_y, rig.heading);
  rig.zoneId = zone.id; rig.zoneDirty = false;
  return rig;
}
export function dismountRig(playerId) {
  // Everyone out first, while the rig still exists to be got out of. Parking, a tow, a breakdown
  // recovery and the driver logging out all come through here, which is why passengers are set down
  // in one place rather than in four that each have to remember.
  setDownPassengers(rigs.get(playerId));
  rigs.get(playerId)?.playerId && rigs.delete(playerId);
  // Out of the cab, out of the box — see mountRig. Cleared unconditionally rather than only when a
  // rig was found, because the failure this guards against is a stale flag making somebody
  // permanently unattackable, and that is far worse than clearing a flag that was already false.
  const p = getLivePlayer(playerId);
  if (p) p._inCab = false;
}
export function rigOf(player) { return rigs.get(player?.id) || null; }

// ── PASSENGERS ───────────────────────────────────────────────────────────────
//
// An aircraft has carried people since charter: `live.occupants` is a Set of player ids and the
// pilot flies while everyone else rides. A truck is the simpler case of the same thing, and it was
// missing entirely — a rig was a single-occupancy object, so the only way a second person crossed
// the void with you was to walk it themselves.
//
// ⚠ `rig.passengers` IS NOT `rig.rider`. The rider is the seeded HITCHER: a pure fact about a stretch
// of road (`hitcherAt`), stored as `{ id, look, line }`, read in eleven places including the
// weighbridge, where clearing it is the whole fugitive mechanic. A passenger is a person with an
// account. Collapsing the two would have put a player through code that expects a description string
// and a weight, so they are deliberately separate fields that happen to share a bench seat.
//
// ⚠ AND THE RIG IS KEYED BY ITS DRIVER. `rigs` is a Map from the DRIVER's player id, so a passenger
// cannot be found by looking themselves up in it — hence the back-reference on the player. One field,
// set and cleared in the two functions below and nowhere else.
const CAB_SEATS = 2;            // the passenger seat and the sleeper

export function ridingRigOf(playerOrId) {
  const id = typeof playerOrId === 'string' ? playerOrId : playerOrId?.id;
  const p = typeof playerOrId === 'string' ? getLivePlayer(id) : playerOrId;
  const host = p?._ridingRig;
  if (!host) return null;
  const rig = rigs.get(host);
  // A rig that has gone (driver parked, logged out, was towed) leaves the flag behind. Clearing it
  // lazily here means no path has to remember to, which is the failure that would strand somebody
  // in a truck that no longer exists.
  if (!rig || !rig.passengers?.has(id)) { if (p) p._ridingRig = null; return null; }
  return rig;
}

// How many seats are left. The seeded hitcher takes one when they are aboard, which is what makes
// picking one up a decision rather than a freebie: the bench is the bench.
export function seatsFree(rig) {
  return CAB_SEATS - (rig.passengers?.size || 0) - (rig.rider ? 1 : 0);
}

export function boardPassenger(rig, player) {
  if (!rig || !player) return false;
  rig.passengers = rig.passengers || new Set();
  if (rig.passengers.has(player.id)) return true;
  rig.passengers.add(player.id);
  player._ridingRig = rig.playerId;
  // In the cab is in the cab: the same flag the driver carries, so everything that already knows a
  // person in a truck is not standing in the road (the hijack target list, being attackable on foot)
  // treats a passenger the same way without being told about passengers.
  player._inCab = true;
  // The rig's zone is the truth about where the truck is; a passenger who boarded from the verge
  // needs to be in it rather than beside it.
  if (rig.zoneId && player.current_zone !== rig.zoneId) {
    removePlayerFromZone(player.id, player.current_zone);
    addPlayerToZone(player.id, rig.zoneId);
    player.current_zone = rig.zoneId;
  }
  return true;
}

// Step down, wherever the truck is now. Returns the zone they were put down in, or null.
export function alightPassenger(playerOrId) {
  const id = typeof playerOrId === 'string' ? playerOrId : playerOrId?.id;
  const p = getLivePlayer(id);
  const host = p?._ridingRig;
  const rig = host ? rigs.get(host) : null;
  rig?.passengers?.delete(id);
  if (p) { p._ridingRig = null; p._inCab = false; }
  return p?.current_zone || null;
}

// ⚠ EVERY PASSENGER COMES WITH THE TRUCK, AND THIS IS THE ONE PLACE THAT HAPPENS. Both zone movers
// (`driveToZone` for city tiles, `crossToNode` for the corridor) call it, so a rider cannot be left
// standing in a street the truck drove out of an hour ago. A passenger who has logged out is dropped
// from the set rather than moved: `getLivePlayer` is the liveness test, and carrying a ghost would
// put an offline player's `current_zone` somewhere they never agreed to be.
function carryPassengers(rig, from, to) {
  if (!rig?.passengers?.size || from === to) return;
  for (const pid of [...rig.passengers]) {
    const p = getLivePlayer(pid);
    if (!p) { rig.passengers.delete(pid); continue; }
    if (p.current_zone === to) continue;
    removePlayerFromZone(pid, p.current_zone);
    addPlayerToZone(pid, to);
    p.current_zone = to;
    // ⚠ The row is NOT written here, for the reason the driver's is not: this is the hot drive path
    // and a write per tile is what the persistence tiers forbid. A passenger's durable position is
    // their driver's problem, and it lands when the truck stops (see setDownPassengers).
  }
}

// Everyone out — the truck has stopped being a truck you are in. Called from `dismountRig`, so
// parking, being towed, a breakdown recovery and the driver logging out all set riders down through
// one path rather than three that each have to remember.
export function setDownPassengers(rig) {
  if (!rig?.passengers?.size) return [];
  const out = [];
  for (const pid of [...rig.passengers]) {
    const p = getLivePlayer(pid);
    rig.passengers.delete(pid);
    if (!p) continue;
    p._ridingRig = null; p._inCab = false;
    out.push(p);
    // The durable write happens here and not on the road: one statement per passenger, once, when
    // the wheels stop.
    query('UPDATE players SET current_zone=$1 WHERE id=$2', [p.current_zone, pid]).catch(() => {});
  }
  return out;
}

// ── Reconcile: the one place a client number becomes a server fact ───────────
// `d` is the unpacked telemetry frame. Returns { moved, node, bogged } for the caller to act on.
export function reconcileTruck(rig, d, now = Date.now()) {
  // ⚠ THE IGNITION IS READ BEFORE THE THROTTLE GATE, and everything else after it. The gate exists
  // to stop a burst of packets integrating fuel and distance several times over a few milliseconds
  // — that is about MOTION, which is a rate. The ignition is a STATE BIT: dropping it because the
  // last packet was recent means the server can believe an engine is running for up to a sync
  // window after the key came out, and `park` refuses on exactly that belief. Turning the key and
  // being told the truck is still running is a bug the player cannot even diagnose.
  if (Number.isFinite(d.t)) rig.engineOn = d.t > 0.5;
  const dtMs = Math.max(1, now - rig.lastSync);
  if (dtMs < MIN_SYNC_MS) return { moved: false, node: rig.node, bogged: rig.bogged };
  rig.lastSync = now;

  const px = rig.x, py = rig.y;
  if (Number.isFinite(d.x)) rig.x = d.x;
  if (Number.isFinite(d.y)) rig.y = d.y;
  rig.heading = Number.isFinite(d.hdg) ? ((d.hdg % 360) + 360) % 360 : rig.heading;
  rig.speed = Math.max(0, Math.min(topMph(rig), Number.isFinite(d.spd) ? d.spd : 0));

  // Fuel burns on DISTANCE, never on the clock — an idling truck at a depot must not drain its
  // tank while you read a job board. Same principle as the durability system's "wear accrues on
  // use, never on the clock".
  const moved = Math.hypot(rig.x - px, rig.y - py);
  if (Number.isFinite(moved)) {
    // Range is the TRUCK's tank, not a constant — a Krell barely reaches the far side and an Orlov
    // round-trips, and that is most of what the price difference buys.
    const was = rig.fuel;
    // The TUNED tank and the TUNED thirst: a hard turbo drinks, an auxiliary tank holds more, and
    // both arrive here as one number each from rig.js rather than as a second copy of the maths.
    rig.fuel = Math.max(0, rig.fuel - (moved * (rig.burnMul || 1)) / (rig.params?.tank || rig.type?.tank || TANK_TILES));
    rig.travelled = (rig.travelled || 0) + moved;   // lifetime tiles, flushed with the fuel on park
    // WEAR ACCRUES ON USE, NEVER ON THE CLOCK, and it accrues IN RAM — this is the hot path, four
    // times a second per driver, and a condition write here would be a query per frame. It rides
    // home on `park` in the same coalesced UPDATE that already carries fuel and the odometer.
    //
    // PER COMPONENT since the damage model landed. `wearFor` still computes the TOTAL — the tune,
    // the surface and the death-spiral multiplier are unchanged and still live in rig.js — and
    // `wearSplit` decides where that total goes. The body is deliberately not in the split: miles
    // do not dent panels, only impacts do. `applyDamage` recomputes `rig.condition` from the parts,
    // so every downstream reader of the headline number (the breakdown roll two lines below,
    // resale, the repair price, the band label) is untouched by any of this.
    applyDamage(rig, wearSplit(
      wearFor(moved, { surface: surfaceUnder(rig), tune: rig.cd?.tune || {}, condition: rig.condition ?? 1 }),
      { surface: surfaceUnder(rig) }
    ));
    // THE ROAD ON THE OUTSIDE OF IT, on the same distance, in the same RAM, flushed by the same
    // coalesced write. Deliberately NOT part of the wear split above: filth is cosmetic and must
    // never reach `applyDamage`, or the headline condition starts counting dirt as damage and a
    // run through a car wash quietly makes the engine healthier. See the rules at the top of
    // filth.js.
    // The sky over the rig's own tile: rain only falls under a cell, so the day's word washed every
    // truck on the road whether or not it was raining on it. Folded onto filth.js's five words.
    const wxHere = getWeatherTypeAtGrid(Math.round(rig.x), Math.round(rig.y));
    accrueGrime(rig, moved, { surface: surfaceUnder(rig), weather: GRIME_WX[wxHere] || wxHere });
    // Ash off an eruption is ground glass going in at the air filter: the engine wears about two and a half times as fast.
    if (getAshAtGrid(Math.round(rig.x), Math.round(rig.y)) >= ASH_WORD) applyDamage(rig, { engine: 0.55 * 1.5 * wearFor(moved, { surface: surfaceUnder(rig), condition: rig.condition ?? 1 }) });
    // A GAUGE THAT NEVER BITES IS DECORATION. For a long time this counted down to zero and the
    // truck simply carried on, which made every tank number in the fleet a label rather than a
    // constraint. Running dry now stops it dead, and the low warning fires once on the way past so
    // it is a decision you got wrong rather than a thing that happened to you.
    if (was > 0 && rig.fuel <= 0) rig.dry = true;
    if (!rig.warnedLow && rig.fuel > 0 && rig.fuel < 0.15) { rig.warnedLow = true; rig.warnLow = true; }
    if (rig.fuel > 0.3) rig.warnedLow = false;

    // BREAKDOWNS ride the same distance the wear does, on the same frame, off the same number —
    // which is the point: the bar you have been ignoring is the die you are rolling. The grace
    // window a roadside fix bought is spent in tiles here too, so it is distance you were given
    // and distance you use up, never a timer that runs down while you sit still.
    if (rig.fixGrace > 0) rig.fixGrace = Math.max(0, rig.fixGrace - moved);
    if (!rig.broken && !rig.fixGrace) {
      const kind = breakdownRoll(moved, { condition: rig.condition ?? 1, surface: surfaceUnder(rig) });
      if (kind) rig.broken = { kind, attempts: 0, told: false };
    }
  }
  // Out of diesel, or broken down: no drive, whatever the client reports. The client is told and
  // clamps its own throttle, but the server does not take its word for the speed either.
  if (rig.dry || rig.broken) rig.speed = 0;

  // ── City leg ──
  // No corridor to be off, and no bogged law: buildings are SOLID here (the client's CFIT-derived
  // sweep stops you dead), so the only geometry rule left is the world's own edge. The position is
  // clamped to the same envelope the corridor gets — distance per second — and the zone you are
  // standing in is whatever tile you are over.
  if (rig.leg === 'city') {
    const cap = topTilesPerSec(rig) * (dtMs / 1000);
    if (moved > cap) {                      // rubber-band an impossible jump back toward the last fix
      const k = cap / moved;
      rig.x = px + (rig.x - px) * k; rig.y = py + (rig.y - py) * k;
    }
    const cell = surfaceAt(Math.round(rig.x), Math.round(rig.y));
    return { moved: !!cell && cell.id !== rig.zoneId, zone: cell?.id || null, node: rig.node, bogged: !cell, city: true };
  }

  // ── Corridor leg ──
  // The road's own part of the reconcile: where the reported position is along it, which limb has
  // the wheels, and whether any road has them at all. It is the same for every vehicle on the
  // highway, so it is its own function below and the podracer reads it too.
  return reconcileCorridor(rig, dtMs, topTilesPerSec(rig), d.s);
}

// ── THE CORRIDOR'S HALF OF A RECONCILE, FOR ANY VEHICLE ON IT ────────────────
//
// Takes a rig that is on the corridor leg (`route`, `chain`, `instanceId`, `s`, `t`, `node`,
// `sMax`, `x`, `y`) and the elapsed time, derives the odometer from the reported position, lets
// the wheels take a fork, and says which room that puts you in. Nothing here is about diesel,
// wear or a trailer: `reconcileTruck` does those first and hands over; the podracer's seat does its
// own envelope and hands over the same way. `tilesPerSec` is the vehicle's flat-out, with slack.
//
// Bogged: past the OFF-ROAD limit — four times the paved half-width — there is no ground left to
// synthesise, the rig stalls, and the caller puts it back on the shoulder. This used to fire at
// the edge of the tarmac, which made the verge a wall wearing a penalty's clothes. Now leaving
// the road is ordinary driving that is slow and eats tyres (see WHEEL_SURFACE in damage.js), and
// this is only the far end of that: somewhere you have to genuinely set out for.
export function reconcileCorridor(rig, dtMs, tilesPerSec, claimedS = NaN) {
  // ── TAKING THE FORK BY STEERING INTO IT ────────────────────────────────────
  //
  // The junction was a thing you could SEE and not a thing you could DRIVE. Both limbs are
  // synthesised and rendered (see branchAt) so the highway visibly splits — and `locate` only ever
  // asked the road you were nominally on, so putting your wheels on the other one changed nothing.
  // Follow it far enough and the limbs separate past OFFROAD_R, at which point you bog: stalled, on
  // what is unmistakably a road, for no reason the windscreen can explain. The only real way to
  // take a junction was to type a destination at it, which is a menu rather than a fork.
  //
  // So the wheels decide. If a sibling limb claims this position on its CARRIAGEWAY and holds it
  // closer to its own centreline than our road does, you are on that road, and the rig is moved
  // onto it. Nothing here is a distance rule and nothing here is a permission: it is the same
  // question `locate` already answers, asked of the other roads as well as of this one.
  //
  // ⚠ THE CARRIAGEWAY, NOT THE BAND. `locate` answers out to OFFROAD_R because the verge is
  // drivable, so testing "does the sibling locate me" would switch roads while you were still
  // squarely on your own tarmac — the limbs are within each other's verge for a long way past the
  // junction. Crossing has to mean crossing: your wheels on their pavement.
  //
  // ⚠ AND `rig.node` IS DELIBERATELY NOT UPDATED. The caller compares the returned node against it
  // and does the zone move through `crossToNode` — the same path an ordinary node crossing takes.
  // Setting it here would suppress that comparison and leave the driver standing in the room of the
  // road they just left, which is the sort of thing nothing notices until a teardown strands them.
  let hit = corridorLocate(rig.route, rig.x, rig.y);
  let tookFork = null;
  if (rig.route?.branches?.length) {
    const ours = hit ? Math.abs(hit.t) : Infinity;
    let best = null;
    for (const b of rig.route.branches) {
      const bh = corridorLocate(b.route, rig.x, rig.y);
      if (!bh) continue;
      if (Math.abs(bh.t) >= ours) continue;              // not nearer than the road we are on
      // ⚠ THE CARRIAGEWAY TEST ONLY APPLIES WHILE OUR OWN ROAD STILL HAS US, and leaving that out
      // is what put a FORCE on the wheel at the exit. Requiring their pavement unconditionally is
      // right for the case it was written for — you must not be handed to the other road while
      // still squarely on your own — and it is wrong for the case that actually happens when you
      // take an exit: you leave your limb, and for a moment you are in the GAP, off our band and
      // not yet on their tarmac. `bogged` is `!hit`, so the server unbogged you — which snaps you
      // to the centreline of the road you were leaving, facing down it, and the client adopts that
      // pose wholesale (cab-view.js, the `ctx.bogged` branch). You steered off, and the truck
      // steered itself back.
      //
      // Bogging means NO ROAD HAS YOU. If another one does, you are not bogged, you are on it — so
      // once ours has let go, anywhere in their band is enough.
      if (hit && Math.abs(bh.t) > pavedAt(b.route, bh.s)) continue;
      if (!best || Math.abs(bh.t) < Math.abs(best.hit.t)) best = { b, hit: bh };
    }
    if (best) {
      const chain = crossingChain(rig.instanceId, best.b.key);
      const dest = crossingDest(rig.instanceId, best.b.key);
      if (chain?.length) {
        // Re-derived from the POSITION, never carried over: `s` on the limb you left and `s` on the
        // limb you joined are two different distances along two different roads, and the wheels are
        // the only thing that knows which point on the new one you are actually standing at.
        switchLimb(rig, { destKey: best.b.key, chain, dest, keepPose: true });
        rig.s = Math.max(0, Math.min(rig.route.L, best.hit.s));
        rig.sMax = Math.max(rig.sMax || 0, rig.s);
        hit = corridorLocate(rig.route, rig.x, rig.y);
        tookFork = { key: best.b.key, name: best.b.name };
      }
    }
  }
  const bogged = !hit;

  // THE CLAMP. The odometer is DERIVED here from the reported position rather than taken from the
  // client, because the corridor is the server's geometry and a client that reports its own
  // progress along it is a client that can weave, or lie, or simply drift out of agreement. The
  // client says where it is; the server decides how far that is. `d.s` is accepted only as a
  // fallback when the position is unusable (a bog).
  //
  // However far it claims, it cannot have moved further than flat-out for the elapsed time.
  //
  // ⚠ THE ENVELOPE IS SYMMETRIC NOW, AND THE ODOMETER IS NO LONGER MONOTONIC. It used to be
  // floored at its own previous value on the reasoning that "phase 1 has no reverse, so a
  // decreasing odometer is either a bug or an attempt to re-drive road already paid for". Both
  // halves of that stopped being true: phase 2 shipped a reverse gear, and nothing is paid per
  // tile — a delivery pays a flat `job.pay` on arrival, so re-driving a stretch buys nothing.
  //
  // What the floor actually did was make the truck the only thing out here that could not turn
  // round. A walker in the same crossing has always been able to: trunk rooms carry a `north` exit
  // back the way they came, and the move gate seals only the FORWARD one, and only while an enemy
  // is standing in the room. So the same waste had two rules depending on whether you were on your
  // feet or in a cab, and the cab's was the strange one.
  //
  // The anti-cheat job survives intact, because it was never the direction that mattered — it was
  // the RATE. Clamping |Δs| against wall-clock says exactly what the old ceiling said ("you cannot
  // have covered more ground than flat-out in this interval") and says it about both directions.
  const room = tilesPerSec * (dtMs / 1000);
  const claimed = hit ? hit.s : (Number.isFinite(claimedS) ? claimedS : rig.s);
  rig.s = Math.max(0, Math.min(rig.route.L,
    Math.max(rig.s - room, Math.min(claimed, rig.s + room))));
  // THE HIGH-WATER MARK. Not the odometer — that can now go down — but the furthest out this rig
  // has ever been on this road. It is what arms the near-end exit (see the ⚠ in index.js), and it
  // deliberately never decreases: coming back to the gate is the whole thing it exists to detect.
  rig.sMax = Math.max(rig.sMax || 0, rig.s);
  // Lateral is derived too, and merely bounded — nothing economic depends on it.
  if (hit) rig.t = Math.max(-rig.route.R, Math.min(rig.route.R, hit.t));
  const node = nodeAt(rig.route, rig.s, rig.chain.length);
  return { moved: node !== rig.node, node, bogged, city: false, tookFork, hit };
}

// The breakdown announcement, shared by BOTH rungs — it lives here rather than in either of them
// so the driven cab and the text run cannot drift into telling different stories about the same
// failure. It says what let go and then what to do about it, in that order: a driver whose truck
// has just stopped in the middle of a waste needs the verb more than the prose, and `fix` is a
// verb nobody would ever guess at.
export function announceBreak(player, rig) {
  if (!rig?.broken || rig.broken.told) return false;
  rig.broken.told = true;
  const b = BREAKDOWNS[rig.broken.kind] || BREAKDOWNS.hose;
  sendToPlayer(player.id, {
    type: 'emote',
    message: `<span class="text-red">${b.broke}</span>\n`
      + `<span class="text-amber">The ${b.label} is finished, and so is the run until you deal with it.</span> `
      + `<span class="text-dim">${teachVerb('fix', 'fix')} to get under it with what you have, or ${teachVerb('park', 'park')} and walk: the road out here goes on without you either way.</span>`,
  });
  return true;
}

// ── What the road remembers ──────────────────────────────────────────────────
// A wreck out here is not scenery: it is the tile a real driver stopped on, with the model of
// truck they were in and the name of whoever it was. The corridor's seeded roadside props are the
// same eight buildings for everybody forever; these are the ones that mean something, and the
// only way one appears is that somebody's haul ended there.
export function markWreck(rig, player) {
  if (!rig?.route) return null;
  return addWreck(rig.route, { s: rig.s, what: `A dead ${rig.type?.name || 'truck'}`, who: player?.handle || null });
}

// ── Reading a sign ───────────────────────────────────────────────────────────
// THE BOARD HAS TO REACH THE LOG, and that is a contract rather than a nicety. A sign painted on
// the windscreen is a sign that does not exist for anybody on the bottom rung of the display ladder
// (docs/systems-display-mode.md: if a system's record does not reach the log, that rung is not done
// for it) — and out here the board is not decoration, it is the ONLY statement of how far anything
// is. So passing one writes the same rows out as prose.
//
// Fired off the same reconcile the breakdowns are, not off a node crossing: a node is 90 tiles and
// a sign is one, so hanging it off the crossing would announce a board a driver passed a minute ago
// or one they have not reached. `signSeen` is a per-rig Set, which is RAM like everything else
// about a drive — driving back past a board you already read does not read it out again, and a
// relog puts you at a node boundary anyway.
export { passPlaza };

export function passSign(player, rig) {
  if (!rig || rig.leg !== 'corridor' || !rig.route) return false;
  const from = Number.isFinite(rig._signAt) ? rig._signAt : rig.s;
  rig._signAt = rig.s;
  const passed = signsBetween(rig.route, from, rig.s).filter((g) => !rig.signSeen?.has(g.s));
  if (!passed.length) return false;
  rig.signSeen = rig.signSeen || new Set();
  // WHICH FACE YOU READ IS A FACT ABOUT YOU, NOT ABOUT THE BOARD. Running back toward the origin
  // you go past the far side of the post, where the same places sit at the same distances and every
  // arrow points somewhere else — so the log rung picks its rows the same way the windscreen picks
  // its face, and neither of them recomputes an arrow. Older routes carry no `back`; falling back to
  // the front is the pre-existing behaviour rather than a blank board.
  const rev = rig.s < from;
  for (const g of passed) {
    rig.signSeen.add(g.s);
    if (g.kind === 'merge') sendToPlayer(player.id, { type: 'emote', message: '<span class="text-dim">Another road comes in alongside, and the two run on as one.</span>' });
    const rows = ((rev && g.back) || g.rows).map(r => `<b>${r.n}</b> <span class="text-dim">${r.m} km, ${ARROW_WORDS[r.a] || 'straight on'}</span>`).join('\n  ');
    sendToPlayer(player.id, {
      type: 'emote',
      message: '<span class="text-dim">A board goes by on the shoulder, green under the dust, still bolted to its legs:</span>\n  '
        + ((lbl) => (lbl ? `<b>${lbl.toUpperCase()}</b>\n  ` : ''))(routeLabelAt(rig.route, g.s))
        + (g.ex && !rev ? `<b>EXIT ${g.ex}</b>\n  ` : '') + rows,
    });
  }
  return true;
}

// ── SOMEBODY IS ON THE SHOULDER, AND YOU ARE STILL A LONG WAY OFF ────────────
//
// THE PROBLEM THIS FIXES. A hitcher was announced on the node crossing and never mentioned again:
// one line, no distance in it, and then two and a half minutes of empty road before you were level
// with them. A driver who read it had no way to know whether to come off the throttle now or in a
// minute — and forty tonnes at cruise does not stop on the line where you decided to.
//
// ⚠ A DISTANCE IS THE WHOLE POINT, NOT DECORATION. "Ahead on the shoulder" is a mood; "ten
// kilometres" is a thing you can act on, because it is the number you divide into your own stopping
// distance. Every call carries one, and it is `roadKm` — the same conversion the boards on the
// verge, the `route` verb and the GPS use — because a call that said twenty while the dash counted
// down in some other unit would be worse than silence (see client/shared/road-units.js, which
// exists because exactly that happened once already).
//
// ⚠ IT IS A SWEPT RANGE, NOT "AM I NEAR ONE", for the same reason `signsBetween` is: the cab
// reconciles four times a second and a text tick covers a slab of road, so a proximity test would
// have one rung repeating the call until you were past it and the other stepping straight over it.
// What is asked is which mark the closing distance has just CROSSED, which is one question at both
// rates.
//
// ⚠ AND THE FAR CALL IS THE RADIO'S, DELIBERATELY. Thirty-two kilometres is over the horizon — nobody sees
// a person that far off, on any road — so the only honest voice for it is the CB, which already
// owns "something is up ahead" out here (see `cbLine` and its wreck report). That makes it the one
// call a driver can switch off, and that is a real consequence rather than an oversight: leaving
// the radio on is what buys you the early warning. The two nearer calls are your own eyes and are
// never gated, so a driver running silent still gets ten kilometres — about half a minute at cruise,
// which is enough truck-stopping room. The feature never depends on the radio; the LEAD does.
const HITCH_CALLS = [
  { tiles: 60, cb: true, say: (who, km) =>
    `<span class="text-dim">CB: “Anybody running this stretch, there's somebody thumbing it about ${km} kilometres ahead of me. `
    + `Been out there a while by the look of it.”</span>` },
  { tiles: 18, cb: false, say: (who, km) =>
    `<span class="text-amber">A shape resolves out of the haze on the right-hand verge, a long way off and not moving.</span>`
    + ` <span class="text-dim">About ${km} km. Come off the throttle now if you're going to stop for them.</span>` },
  { tiles: 6, cb: false, say: (who, km) =>
    `<span class="text-amber">Close enough to see now: ${who.look}. A hand comes up as you close.</span>`
    + ` <span class="text-dim">${km} km: ${teachVerb('pickup', 'pickup')} if you're stopping.</span>` },
];
// The farthest mark, which is also how far ahead the lookahead has to reach.
const HITCH_LOOK = Math.max(...HITCH_CALLS.map((c) => c.tiles));

export function passHitcher(player, rig) {
  if (!rig || rig.leg !== 'corridor' || !rig.route || rig.rider) return false;
  const nodes = rig.chain?.length || 1;
  const who = hitcherAhead(rig.route, rig.s, nodes, HITCH_LOOK);
  // Out of range, or that stretch is already spent. ⚠ FORGETTING WHERE WE WERE IS PART OF IT: the
  // marks are crossings of a CLOSING distance, so a stale reading from the last person on the road
  // would suppress the first call about the next one.
  if (!who || rig.hitchDone?.has(who.node)) { rig._hitchNode = null; rig._hitchD = null; return false; }
  const was = rig._hitchNode === who.node && Number.isFinite(rig._hitchD) ? rig._hitchD : Infinity;
  rig._hitchNode = who.node;
  rig._hitchD = who.tiles;
  // The CLOSEST mark crossed since the last reading, not the first. They are authored far-to-near,
  // and a tick that covers two of them at once has left the farther one behind — saying "thirty-two
  // kilometres" to somebody now ten off would be a call that is merely stale rather than early.
  let call = null;
  for (const c of HITCH_CALLS) if (who.tiles <= c.tiles && was > c.tiles) call = c;
  if (!call) return false;
  if (call.cb && rig.cbOff) return false;
  sendToPlayer(player.id, { type: 'emote', message: call.say(who, roadKm(who.tiles)) });
  return true;
}

// ── The CB ───────────────────────────────────────────────────────────────────
// Voices on the corridor. It is deliberately NOT a chat channel and deliberately not a tick: lines
// fire on node crossings, which is where everything else about the drive already happens, so the
// radio costs no scheduler and can never talk over a truck that is standing still.
//
// HALF OF IT IS TRUE. A radio that only said atmospheric nothings would be a screensaver, so a
// wreck ahead is reported before you reach it — by name, which is the whole reason a wreck
// remembers who left it. The flavour exists so the useful lines don't read as a UI element in a
// hat. It lives here rather than in either rung's file because both rungs call it, and a radio
// that said different things in the cab and in the text run would be two radios.
const CB_CHATTER = [
  'Somebody three hundred kilometres back is describing his divorce to nobody in particular.',
  "“…and I told him, that isn't a load, that's an insult with a tarp over it.”",
  "A woman counts something out, slowly, in a language the radio isn't helping with.",
  'Static, and under the static something that has been repeating for a long time.',
  '“Anybody running east tonight? Anybody at all.” Nobody answers her.',
  '“Watch the third node, the graders have been through and left it worse.”',
  'Two drivers argue about a diner that closed before either of them was driving.',
  'Somebody sings four bars, thinks better of it, and clicks off.',
];
export function cbLine(player, rig) {
  // A cooked set hears nothing, including the ambient voices — and especially the
  // wreck-ahead warning below, which is the one line on this channel that is
  // information rather than flavour. Losing it is most of what a dead radio costs.
  if (!rig || rig.cbOff || truckElecDead(rig) || rig.leg !== 'corridor' || !rig.route) return false;
  // A wreck ahead outranks flavour every time — it is the one thing on this channel that is about
  // where you are going rather than about who else is out here.
  const w = wreckAhead(rig.route, rig.s);
  if (w && !rig.cbSeen?.has(w.s)) {
    (rig.cbSeen = rig.cbSeen || new Set()).add(w.s);
    sendToPlayer(player.id, { type: 'emote', message:
      `<span class="text-dim">CB: “${w.who ? `${w.who}'s rig` : 'A rig'} is on the shoulder a few kilometres up. `
      + `${w.who ? 'Left there a while back.' : 'Nobody in it.'} Give it room.”</span>` });
    return true;
  }
  if (Math.random() < 0.55) return false;            // the radio is mostly quiet, which is the point
  const line = CB_CHATTER[Math.floor(Math.random() * CB_CHATTER.length)];
  sendToPlayer(player.id, { type: 'emote', message: `<span class="text-dim">CB: ${line}</span>` });
  return true;
}

// Put a bogged rig back on the pavement, facing down-corridor, stopped. The penalty is the time
// and the fuel, not the position — being teleported backwards would be worse than a wall.
export function unbog(rig) {
  const p = corridorPos(rig.route, rig.s, 0);
  rig.x = p.x; rig.y = p.y; rig.heading = p.heading; rig.speed = 0; rig.bogged = false;
  return p;
}

// ── Node crossing: the odometer's equivalent of a `move` ─────────────────────
// Walk the player one room along the crossing's spine and emit `zone.entered`, which is the same
// event an ordinary step fires — so voidwalking's encounters, ghost-traces, hard nodes and
// teardown all run untouched. This is the whole reason the drive IS the crossing rather than a
// parallel system: none of that behaviour is re-implemented here, it is merely triggered.
// Driving one tile in the CITY is a zone change — each tile is a real room, so other players must
// see you go past and arriving at a depot has to mean standing in it.
//
// THE WRITE IS DELIBERATELY NOT PERSISTED. At cruise a tile passes every ~1.3s, so a
// `UPDATE players SET current_zone` per tile would be a DB round trip on the hottest path in the
// system — precisely what the persistence tiers in docs/architecture.md forbid. The live Maps and
// `player.current_zone` move in RAM; the row is flushed once, on `park`/`arrive`/logout. That is
// the same discipline voidwalking uses for `crossing_room` ("flushed lazily on logout, not per
// step"), and the failure mode is identical and acceptable: a hard crash puts you back where you
// last stopped, which for a truck is the depot you left.
export function driveToZone(player, rig, zoneId) {
  if (!zoneId || zoneId === player.current_zone) { rig.zoneId = zoneId; return null; }
  const zone = getZone(zoneId);
  if (!zone) return null;
  const from = player.current_zone;
  removePlayerFromZone(player.id, from);
  addPlayerToZone(player.id, zoneId);
  player.current_zone = zoneId;
  rig.zoneId = zoneId;
  rig.zoneDirty = true;
  carryPassengers(rig, from, zoneId);   // anybody riding comes with the truck
  // The new tile's standing trailers, into the RAM cache the cab draws from. Fire-and-forget: this
  // is the one place a DB read touches the drive and it must never block it, so the boxes appear a
  // beat after you roll in rather than holding the move up for a round trip. (A yard you have just
  // entered at 30 mph is a yard you cannot couple in yet anyway.)
  refreshStanding(zoneId).catch(() => {});
  announcePassing(player, rig, from, zoneId);
  // `from` matters: listeners that care about what you LEFT (the depot panel closing itself when a
  // rig rolls off its apron) are dead without it, and it cost nothing to carry.
  emit('zone.entered', { actor: player, zone: zoneId, from });
  return zone;
}

// A FORTY-TONNE VEHICLE IS NOT A SECRET. This path deliberately does not go through `cmdMove`, so
// it never inherited the engine's departure/arrival lines — which meant a rig crossed a city tile
// in total silence and the people standing on it saw nothing at all. The driver simply blinked
// into and out of their "Also here" list.
//
// The lines are rig-flavoured rather than the engine's footstep prose (`X leaves north`), because
// what the room actually experiences is the vehicle, not the person inside it. Deliberately NOT
// sent when the driver is barely moving: parking, creeping into a bay, or nudging a tile at idle
// should not spam a yard.
const PASSING_MPH = 8;
function announcePassing(player, rig, fromId, toId) {
  if ((rig.speed || 0) < PASSING_MPH) return;
  const what = rig.type?.name ? `a ${rig.type.name}` : 'a truck';
  const dir = bearingWord(rig.heading);
  sendToZone(fromId, { type: 'zone_event',
    message: `<span class="text-dim">${what} pulls away${dir ? ` to the ${dir}` : ''}, ${player.handle} at the wheel.</span>` }, player.id);
  sendToZone(toId, { type: 'zone_event',
    message: `<span class="text-dim">${what} rolls in${dir ? ` from the ${OPPOSITE_WORD[dir] || 'the road'}` : ''} and keeps going.</span>` }, player.id);
}
const bearingWord = (h) => {
  const d = ((h % 360) + 360) % 360;
  if (d < 45 || d >= 315) return 'north';
  if (d < 135) return 'east';
  if (d < 225) return 'south';
  return 'west';
};
const OPPOSITE_WORD = { north: 'south', south: 'north', east: 'west', west: 'east' };

// The coalesced flush. Called from park/arrive/logout — anywhere the drive stops being hot.
export async function flushZone(player, rig) {
  if (!rig?.zoneDirty) return;
  rig.zoneDirty = false;
  await query('UPDATE players SET current_zone=$1 WHERE id=$2', [player.current_zone, player.id]).catch(() => {});
}

export async function crossToNode(player, rig, node, to = rig.chain[node]) {
  if (!to || to === player.current_zone) { rig.node = node; return null; }
  const zone = getZone(to);
  if (!zone) return null;                                   // instance torn down under us — caller aborts
  const from = player.current_zone;
  removePlayerFromZone(player.id, player.current_zone);
  addPlayerToZone(player.id, to);
  player.current_zone = to;
  rig.node = node;
  // ⚠ COALESCED, LIKE ITS SIBLING TWELVE LINES UP. `driveToZone` moves a driving player between city
  // tiles in RAM and marks the row dirty for `flushZone` to write once, on park/arrive/logout, citing
  // the persistence tiers. This did the opposite and awaited an UPDATE on every node boundary. At
  // fifteen nodes a crossing that was fifteen writes and nobody noticed; at ONE ROOM PER TILE it is
  // two hundred and eighty-two, several a second at road speed, which is exactly the per-tick write
  // docs/architecture.md forbids. The failure mode of coalescing is the one already accepted for the
  // city path and for voidwalking's own `crossing_room`: a hard crash puts you back where you last
  // stopped.
  rig.zoneDirty = true;
  carryPassengers(rig, from, to);   // anybody riding crosses the node with the truck
  // ⚠ `mounted` IS WHAT KEEPS A MOVING TRUCK OUT OF A FIGHT, AND IT SAYS SO.
  // A driver does not meet what a walker meets: hijackers work a STOPPED cab (hijack.js gates on
  // STOPPED_MPH) and getting out puts you on foot in the waste like anybody else, but rolling down
  // the road is not exposure. voidwalking's encounter roll reads this flag and skips.
  //
  // ⚠ IT USED TO DO THAT BY PRE-MARKING `_crossing.seen` BEFORE THE EMIT, WHICH WORKED AND MEANT
  // SOMETHING ELSE AS WELL. `seen` is "this room has had its one encounter roll", so marking it from
  // the cab did not just skip the roll, it SPENT it: break down forty tiles on, walk back, and the
  // ground you drove through was quiet forever. Tolerable at fifteen rooms and not at one room per
  // tile, where a lift would launder every tile it covered. The rule is explicit now and `seen`
  // means only what it says.
  //
  // Traces are deliberately NOT suppressed. You can still see what happened at a spot from the cab;
  // you simply do not walk into it.
  emit('zone.entered', { actor: player, zone: to, mounted: true });
  return zone;
}

// ── Walking the chain to where the odometer says ─────────────────────────────
//
// `crossToNode` moves you one room, and asks for the room to exist. voidwalking materialises a
// window of WINDOW_R rooms round each member by GRAPH distance and advances it on every
// zone.entered, so a report that crosses more than that in one go (a fast vehicle, a stalled tab)
// finds its room not made, and taking the fork with the wheels is the worst case of it: the two
// roads share more or less tarmac than the crossing has shared rooms, so the odometer can put you in
// the old limb's rooms while you are still on shared pavement, and the first room of the new limb
// is then nowhere near you in the graph. This walks it: back down the chain you were on until a room
// both chains hold, then forward along the new one, one room at a time, so the window keeps up.
//
// `chainBefore` is the chain the rig had before the fork was taken (null when it did not change).
// Returns the room you end in, or null when a room along the way genuinely does not exist, which
// means the instance was torn down under you.
export async function walkToNode(player, rig, node, chainBefore = null) {
  const chain = rig.chain || [];
  let at = chain.indexOf(player.current_zone);
  if (at < 0 && chainBefore) {
    // In the old limb. Back along it to the last room the new chain also holds.
    let j = chainBefore.indexOf(player.current_zone);
    while (j > 0 && chain.indexOf(chainBefore[j]) < 0) {
      j--;
      if (!getZone(chainBefore[j])) return null;
      await crossToNode(player, rig, rig.node, chainBefore[j]);
    }
    at = chain.indexOf(player.current_zone);
  }
  if (at < 0) at = rig.node;
  const dir = node > at ? 1 : -1;
  for (let n = at + dir; dir > 0 ? n <= node : n >= node; n += dir) {
    if (!getZone(chain[n])) return null;
    await crossToNode(player, rig, n);
  }
  rig.node = node;
  return getZone(chain[node]) || null;
}

// ── The push to the cab ──────────────────────────────────────────────────────
// The corridor's cells go through the SAME mapWindow the flight sim uses (see the cell-provider
// note there) — the truck ships a rendered world it did not derive.
// ── Traffic, both ways ───────────────────────────────────────────────────────
// A rig relayed to pilots, in the SAME contact shape an aircraft uses (plugins/flight/state.js
// airContact). It is answered through a gather hook rather than pushed, so flight never imports
// trucking — the same seam `aircraft.companions` uses, and the same reason.
//
// Only a MOVING rig is traffic: a truck parked in a yard is scenery and belongs in the room
// description, not in a pilot's contact list where it would sit as a permanent blip. Mirrors
// flight's own rule (`isGroundRolling` gates a taxiing aircraft into the picture at 5 kt).
const TRAFFIC_MPH = 6;
// IS THIS RIG SOMEWHERE THE REST OF THE WORLD CAN SEE?
//
// It used to be `leg === 'city'`, on the honest grounds that the corridor was not in anybody's
// world window. It is now: the road is anchored in real coordinates and the flight sim renders it
// through the cell overlay (roadnet.js), so a truck out on the highway is a truck at a tile a pilot
// is looking at, and dropping it made the one place traffic matters most the one place there was
// none of it.
//
// ⚠ ANCHORED ONLY, AND THAT IS NOT BELT AND BRACES. An unanchored route is the legacy LOCAL frame —
// origin at the gate, x and y measured from there — and those numbers are perfectly good positions
// in a coordinate system nothing else uses. Reported as world tiles they would put a truck a
// hundred tiles off the map, drawn confidently, with nothing to say it was wrong.
const inWorldFrame = (rig) =>
  rig.leg === 'city' || (rig.leg === 'corridor' && !!rig.route?.anchored);

// ── THE DASH ELECTRONICS, AND WHAT AN EMP PULSE DOES TO THEM ─────────────────
//
// One timestamp on the rig, RAM-only — a per-tick transient with a durable
// residue of exactly nothing, which is the persistence tiers' own answer. A
// restart gives you your GPS back, and that is correct: so does time.
//
// ⚠ THE ENGINE IS NEVER TOUCHED. A diesel is compression and fuel; you can pull
// every fuse in the cab and it will still pull a grade. What dies is the nav
// head and the radio — the two boxes whose whole job is to be in contact with
// something that isn't the truck. A pulse that stopped the drive would strand a
// player four hundred tiles into the void with no recourse, which is a
// different and much worse feature.
//
// ⚠ AND IT IS THE RIG'S CLOCK, NOT THE DRIVER'S. The set is bolted to the truck,
// so climbing out and back in does not reboot it, and a passenger who takes the
// wheel inherits a dead dash. `dismountRig` deliberately does not clear it.
export const truckElecDead = (rig) => Date.now() < (rig?.empUntil || 0);

// Called by the weather plugin's pulse loop, through `vehicle.crewed`.
export function knockOutTruckElec(rig, until) {
  if (!rig || until <= Date.now()) return;
  const already = truckElecDead(rig);
  rig.empUntil = Math.max(rig.empUntil || 0, until);
  const player = getLivePlayer(rig.playerId);
  if (!already && player) {
    sendToPlayer(player.id, { type: 'output', message:
      '<span class="text-red">⚡ The dash goes out in one flat crack: the nav head, the CB, the whole lit half of the cab. '
      + 'The engine never misses a beat, which somehow makes it worse.</span>' });
  }
  clearTimeout(rig._empTimer);
  rig._empTimer = setTimeout(() => {
    if (truckElecDead(rig)) return;            // a later pulse owns it now
    rig.empUntil = 0;
    const p = getLivePlayer(rig.playerId);
    if (!p) return;
    sendToPlayer(p.id, { type: 'output', message:
      '<span class="text-cyan">The nav head strikes, hunts, and finds itself. The CB comes back on a hiss. You have a dash again.</span>' });
    // ⚠ ONLY IF THEY ARE STILL IN IT. Six minutes is long enough to park, climb
    // out and walk away, and `pushCab` builds a whole cab payload — a map window,
    // a traffic scan, a route derivation — and sends it to somebody standing in a
    // bar, where the panel is not mounted to receive it.
    if (rigs.get(p.id) === rig) pushCab(rig, {});
  }, rig.empUntil - Date.now() + 250);
  rig._empTimer.unref?.();
}

// Where every crewed rig is, for anything that reaches a vehicle at a coordinate
// rather than a player in a zone. ⚠ `inWorldFrame` GATES IT, the same test the
// traffic picture uses: an unanchored legacy route's x/y are perfectly good
// numbers in a coordinate system nothing else uses, and handing them over as
// world tiles would have a pulse in Coldwater kill a dash a hundred tiles off
// the map — or, worse, land its own epicentre out there.
export function crewedRigs() {
  const out = [];
  for (const rig of rigs.values()) {
    if (!inWorldFrame(rig)) continue;
    if (rig.x == null || rig.y == null) continue;
    out.push({ mapId: 'map_world', x: rig.x, y: rig.y, knockOut: (until) => knockOutTruckElec(rig, until) });
  }
  return out;
}

// Where this player's rig is, for the aerial minimap (plugins/aerialmap `map.position`). Only in the world's
// frame, for the reason inWorldFrame gives; on the void highway the map has nothing to put it on.
export function truckPositionOf(player) {
  const rig = rigs.get(player?.id);
  if (!rig || !inWorldFrame(rig) || rig.x == null || rig.y == null) return null;
  return { x: rig.x, y: rig.y, hdg: rig.heading ?? null, kind: 'truck' };
}

// (`one`: that rig alone, however slow, as it looks where it's being left: plugins/trucking parkRig)
export function truckContactsNear(x, y, range = 26, one = null) {
  const out = [];
  for (const rig of one ? [one] : rigs.values()) {
    if (!inWorldFrame(rig)) continue;
    if (!one && (rig.speed || 0) < TRAFFIC_MPH) continue;
    if (Math.max(Math.abs(x - rig.x), Math.abs(y - rig.y)) > range) continue;
    out.push({
      id: `truck_${rig.playerId}`, cls: 'truck',
      // WHICH truck, and whether it is pulling anything — the four models have four silhouettes
      // and bobtail is a real one, so a pilot overhead can tell an Orlov with a box on it from a
      // Barrow running empty.  stays 'truck' because the whole renderer switches on it.
      // WHICH truck, and whether it is pulling anything. The four models have four silhouettes and
      // bobtail is a real one, so a pilot overhead can tell an Orlov with a box on it from a Barrow
      // running empty. `cls` stays 'truck' because the whole renderer switches on it; this is a
      // fourth, optional channel that only the truck mesh reads.
      // …AND WHAT IS BOLTED TO IT. The fitting suffix rides the SAME string (see fittings.js rule
      // 2), so a stranger's ram plate and roof cage reach your windscreen with no new field on the
      // contact and no second lookup — which is the entire wire cost of the feature.
      variant: `${rig.typeId || 'hauler'}${rig.trailer ? '+t' + bodySuffix(rig.trailer) : ''}${editionSuffix(rig.cd, rig.typeId)}${fitSuffix(rig.cd)}`,
      x: rig.x, y: rig.y, hdg: rig.heading, ias: +((rig.speed || 0) * MPH_MS).toFixed(1),   // mph on the dial -> m/s on the wire
      // WHAT THIS TRUCK'S LAMPS ARE DOING, so the rig behind sees the brake lights come on and the
      // rig ahead is a pair of headlights rather than a dark shape. Straight off the telemetry
      // packet (cmdTruckSync) — no query, no column, and the one field carries both.
      // ⚠ `?? true` on the headlights, not `|| false`: a rig whose driver is on an older client has
      // never sent the slot, and the behaviour that shipped is lamps ON.
      heads: rig.headlights ?? true, braking: !!rig.braking,
      alt: 0, band: 'ground', onGround: true, groundZ: 0, altDiff: 0,
      bank: 0, pitch: 0, vs: 0, hullPct: 100,
      reg: rig.type?.name || 'truck',
      // ⚠ AND WHAT IT IS PAINTED. Every other renderer in the game drew a rig in its owner's
      // colours — the cab, the depot floor, the walkaround — and this one, the only place ANYBODY
      // ELSE sees your truck, drew it in the factory undercoat. So a paint job was a thing you
      // bought and then were the only person alive who could see, which is the opposite of what
      // paint is for: an aircraft's livery says whose it is, and a truck's says who you are.
      // Contacts have carried a finished `livery` since flight (plugins/flight/state.js), and the
      // model painter reads `c.livery` whatever the `cls` — so this is one field, not a code path.
      // ⚠ …AND THE BOX ON THE BACK KEEPS ITS OWN COLOUR. `deck` is the tractor's opinion about what
      // colour a trailer should be, which is fine for a rig with no box on it and wrong the moment
      // there is one: the same trailer would be one colour hooked to your cab and another hooked to
      // somebody else's, and would change under you at the pin. The stamp on the ROW wins, so a box
      // is the same colour standing in a yard, towed by you, and towed by a stranger.
      // …AND THE DIRT ON IT IS PART OF THE LIVERY, for the same reason the paint is: the truck
      // that just came off the shoulder in front of you should LOOK like it did, from your cab as
      // much as from its own. One extra argument to the one conversion.
      livery: { ...truckLivery(paintOf(rig.cd, rig.typeId), rig.grime ?? 0), ...(rig.trailer ? { deck: boxColour(rig.trailer) } : {}) },
    });
  }
  return out;
}

// WHICH ZONES' STANDING BOXES THIS DRIVER CAN SEE. Where the wheels are, plus the yard this rig
// belongs to — because a depot is three tiles and you mount on the DOOR one, so the stock on the
// hardstand is in a zone you are not standing in until you have rolled a truck's length. The range
// test in `trailersNear` is what actually decides what is drawn; this only decides where to look.
const drawZones = (rig) => [...new Set([rig?.zoneId, rig?.fromDepot].filter(Boolean))];

// WHICH BOX THE FIFTH WHEEL COULD TAKE RIGHT NOW. Nearest first, so a driver reversing between two
// parked trailers gets the one they are actually under. Returns null rather than a list because the
// cab's HITCH button is one button: it is either lit, with a name on it, or it is not there.
//
// It scans the SAME zones the picture is drawn from (see `drawZones`), which is what keeps the knob
// and the box on the glass talking about the same object: a trailer you can see is a trailer the
// button can offer. The VERB still searches wider — the whole depot, `hitchZones` — so this can
// only ever be a subset of what typing `hitch` would find, never the other way round.
function hitchableFor(rig) {
  if (!rig || rig.leg !== 'city' || rig.trailer) return null;
  let best = null, bd = Infinity;
  for (const zoneId of drawZones(rig)) {
    for (const t of standingIn(zoneId)) {
      if (!hitchReach(rig, t).ok) continue;
      const d = posed(t) ? Math.hypot(rig.x - t.x, rig.y - t.y) : 99;
      if (d < bd) { bd = d; best = t; }
    }
  }
  return best ? { id: best.id, name: best.name } : null;
}

// THE SOUTH LOCK'S LAMPS ARE PER DRIVER. The cells ship green (see deriveSurfaceCell); this repaints
// the inner lock's cells with whatever the lock has said to THIS rig (lock.js sets `_lockSig`). Red
// lapses on its own clock. Read straight off the rig so this file needs no import of lock.js.
function paintLock(rig, rows) {
  const s = rig._lockSig;
  if (!s) return rows;
  if (s.until && Date.now() > s.until) { rig._lockSig = null; return rows; }
  for (const row of rows) for (const c of row) if (c.lk?.s) c.lk = { ...c.lk, st: s.st };
  return rows;
}

// The skyline and the region list, when the cab has moved far enough from where it was last sent
// them for either to be different. `rig.farAt` is that place; nothing else reads it.
const FAR_VIEW_STEP = 8;
// A mount always gets them, since the cab it opens has nothing yet. ⚠ WORLD FRAME ONLY: a rig in the
// legacy local frame has coordinates that name no tile, and towers looked up there are somebody else's.
function farView(rig, cx, cy, force) {
  if (!inWorldFrame(rig)) return {};
  const was = rig.farAt, ships = shipsKey();
  if (!force && was && was.ships === ships && Math.abs(was.x - cx) < FAR_VIEW_STEP && Math.abs(was.y - cy) < FAR_VIEW_STEP) return {};
  rig.farAt = { x: cx, y: cy, ships };
  return { skyline: skylineNear(cx, cy, CAB_RADIUS), regions: nearbyRegions(cx, cy) };
}

export function cabContext(rig, extra = {}) {
  const cx = Math.round(rig.x), cy = Math.round(rig.y);
  const city = rig.leg === 'city';
  const elecOut = truckElecDead(rig);
  return {
    type: 'truck_ctx',
    leg: rig.leg,
    map: paintLock(rig, mapWindow({ grid_x: cx, grid_y: cy }, CAB_RADIUS, providerFor(rig))),
    mapX: cx, mapY: cy,
    // The road past the edge of that window, as geometry rather than as cells — the same payload a
    // cockpit gets, and for the same reason. The cab window is 30 tiles and the ground runs to the
    // horizon; without this the highway a driver is ON visibly stops, and they are the one person
    // in the game guaranteed to be looking straight down it.
    //
    // ⚠ READ BACK THROUGH THE SEAM THIS PLUGIN REGISTERED, NOT STRAIGHT OUT OF roadnet.js.
    // `roadnet.js` imports THIS file (for buildRoad and the gates), so importing it here would close
    // a cycle — and it would be a cycle between the module that builds roads and the module that
    // decides where their mouths are, which is exactly the pair you least want evaluating in an
    // order nobody chose. index.js already hands `farRoadLines` to flight, and flight is upstream of
    // both, so asking it back costs one indirection and no new edge.
    roads: farRoadsNear(cx, cy, FAR_ROAD_R),
    // Everyone standing on the surface grid inside the same window, so the cab draws a figure
    // per person on the pavement. Absolute tile coords, paired with mapX/mapY exactly as `map`
    // is. Corridor legs are void road with no placed tiles, so this is empty out there by
    // construction — nothing has to check the leg. The driver is dropped by id, or they would
    // stand in the road underneath their own truck.
    actors: city ? streetActors(cx, cy, CAB_RADIUS, rig.playerId) : [],
    // ── AND THE ONE PERSON WHO IS OUT THERE ────────────────────────────────────
    // The line above is empty on a corridor leg by construction, and for the whole of the city it
    // is right that it is: nothing is placed out on the void road, so there is nobody to stand on
    // it. A hitcher is the exception, and it is the exception the whole feature turns on — before
    // this the only thing that ever said somebody was on the shoulder was one emote at the moment
    // you crossed a node boundary, so a driver who blinked drove past a person they never saw.
    //
    // ⚠ NOT AN ENTRY IN 'actors', AND THE DIFFERENCE IS NOT COSMETIC. That list is walked by the
    // client's own mover: it interpolates between pushes, decides a gait, and puts each figure on
    // whichever KERB its tile has. None of that is true out here — the hitcher does not move, and a
    // corridor cell has no kerb to be put on. So they ride their own field and are drawn standing
    // exactly where the road geometry says, which is also what makes them read as WAITING rather
    // than as somebody walking who happens to be stationary this frame.
    //
    // Position is derived from the corridor, never stored: half a room along the node they belong
    // to, and 't' past the paved half-width, which is the verge. '+t' is to the RIGHT of travel
    // (corridorPos' own convention), so they are standing on the side you would pull onto.
    //
    // Gone the moment they are aboard, because the seat is where they are now.
    hitcher: (() => {
      if (city || rig.rider || rig.hitchDone?.has(rig.node)) return null;
      const who = hitcherAt(rig.route, rig.node, rig.chain.length);
      if (!who) return null;
      const hs = hitcherSOf(rig.route, rig.node);
      const pos = corridorPos(rig.route, hs, pavedAt(rig.route, hs) + 0.45);
      return { t: `hh:${rig.route.key || 'road'}:${rig.node}`, kind: who.id,
        x: +pos.x.toFixed(3), y: +pos.y.toFixed(3) };
    })(),
    x: +rig.x.toFixed(3), y: +rig.y.toFixed(3),
    heading: Math.round(rig.heading), speed: Math.round(rig.speed),
    fuel: +rig.fuel.toFixed(3),
    // WHETHER IT IS RUNNING, so the cab's sim can BEGIN where the server says rather than assuming.
    // It is read at mount only (the client owns the engine from the first frame and reports it back
    // through the telemetry's `t`), which is exactly why it has to be on the wire at all: without
    // it the browser's fresh `createTruckState` is always running, whatever the server thinks.
    engineOn: !!rig.engineOn,
    // THE LATCH. On the payload rather than owned by the client, because it persists per truck and
    // the verb can change it — a cab keeping its own copy would show the wrong state to a driver
    // who typed `lock` instead of pressing the button.
    locked: rigLocked(rig),
    // WHICH TRUCK THIS IS, and what a bench did to it. The cab used to hardcode the Courier's
    // parameters, so the gearbox, the top speed, the brakes and the turn-in of a 16,500₵
    // Continental were the 3,400₵ truck's — you could buy your way up the fleet and feel nothing.
    // `params` is the client model's own `p` object, assembled once at mount by rig.js.
    typeId: rig.typeId || null,
    params: rig.params || rig.type || null,
    condition: +(rig.condition ?? 1).toFixed(3),
    // THE DAMAGE HUD's whole payload. Four numbers and a band each, assembled here rather than in
    // the client, because "how bad is this" is a fact about the truck and not a rendering choice —
    // the panel is a skin over these numbers and computes none of them (the same rule the card
    // reveal and the poker table follow). The trailer's bar is the TRAILER's row, which is why it
    // is absent when you are bobtail rather than showing a hopeful 100%.
    dmg: (() => {
      const d = rig.dmg || (rig.dmg = damageOf(rig));
      const out = {};
      for (const p of PARTS) out[p] = { v: +d[p].toFixed(3), band: partBand(d[p]).key };
      if (rig.trailer) {
        const tc = rig.trailer.condition ?? 1;
        out.trailer = { v: +tc.toFixed(3), band: partBand(tc).key };
      }
      return out;
    })(),
    // HOW DIRTY IT IS, as a number and as a word. One scalar, cosmetic everywhere: the cab tints
    // the livery with it, the depot panel prices a wash off it, and nothing else reads it at all.
    // What is bolted to it, as the suffix the mesh grammar takes. The cab assembles its own
    // variant string (it owns the trailer and stalled markers, which move mid-drive), so it is
    // handed the piece it cannot know rather than the finished key.
    fits: fitSuffix(rig.cd),
    // The body, as its id: the cab puts it in the variant itself, because a bench preview swaps it.
    edition: editionOf(rig.cd, rig.typeId) || '',
    // The time left on a hire (rental.js), in ms as of now, or null for a truck you own. The cab
    // counts it down on its own clock, so server and browser clocks never have to agree.
    hireLeft: rig.cd?.rental ? Math.max(0, Number(rig.cd.rental.until) - Date.now()) || 0 : null,
    grime: +(rig.grime ?? 0).toFixed(3),
    grimeBand: grimeBand(rig.grime ?? 0).key,
    // The cab clamps its own throttle on both of these for the feel; the server clamps the speed
    // for the truth. Same split as `dry`, which is the shape this followed deliberately.
    broken: rig.broken ? rig.broken.kind : null,
    // The radio's three switches, so the cab's knob is a VIEW of the set rather than a second copy
    // of it: every path that changes the radio (the verb, the knob, mounting a different truck)
    // ends up here, and the panel paints whatever arrives.
    cb: { on: !rig.cbOff, chan: rig.cbChan ?? 19, spk: !!rig.cbSpeaker },
    paint: paintOf(rig.cd, rig.typeId),
    // The INSIDE of the paint job — `{ mat, col }` or null for however it left the factory. The
    // renderer merges it over the tier row and can reach nothing else (see cabTrim), so a truck
    // that has never been to the bench renders exactly as it always did.
    trim: rig.cd?.trim || null,
    // And what's hanging off the header, standing on the dash and bolted to the wheel — the ids,
    // filtered against the catalogue so a retired one wears nothing rather than reaching a renderer
    // that has never heard of it. This is the ONLY time they're sent: the inside of a cab is the
    // driver's alone, so unlike `fits` there's no suffix on any contact string.
    cab: installedTrinkets(rig.cd),
    // Which horn is on the roof — null is the factory one (client/shared/truck-horns.js), so a truck
    // nobody has taken to the bench sounds exactly as it always did.
    horn: hornOf(rig.cd),
    cargo: rig.cargo ? { name: rig.cargo.name, kg: rig.cargo.kg, to: rig.cargo.toName } : null,
    // The client model owns φ and the brake temperature between frames — it simulates them at
    // 60fps and nothing here could improve on that. What the server owns is WHETHER there is a
    // trailer and what it weighs, because that is a fact about the world and not about this frame.
    // …and what colour it is, because the cab draws your own rig in the chase view and a box that
    // was one colour in the yard and another on the pin is not one box.
    trailer: rig.trailer ? { name: rig.trailer.name, kg: rig.trailer.kg, loadKg: rig.cargo?.kg || 0, colour: boxColour(rig.trailer), body: bodyOf(rig.trailer) || '' } : null,
    // The corridor half is only meaningful on that leg; in the city the cab shows the destination
    // rather than a distance-to-go, because there is no single road to be a distance along.
    s: city ? 0 : Math.round(rig.s), t: city ? 0 : +rig.t.toFixed(2),
    L: city ? 0 : rig.route.L,
    // WHERE THIS ROAD IS POINTED, for the cab's GPS screen to name. It is the route's own
    // `destKey` — the exact field the `route` verb sets — so the screen can never say one
    // destination while the tarmac runs to another. Naming only: the aiming, the fork rules and the
    // range check all stay in the verb.
    aim: city || elecOut ? null : (rig.route?.destKey || null),
    // THE FORK, AS THE VERB SEES IT. Not a second opinion: routeOptions is the one function that
    // answers where this rig can go, and `route` prints the very rows the GPS paints. Distance and
    // whether the tank reaches are the whole value of the screen — a picker that only listed names
    // would be a slower way of typing — and both move (a tune changes the tank, the fork passes
    // behind you), so a copy here would go stale in the one place staleness is dangerous.
    //
    // ⚠ AND A DEAD SCREEN SENDS NO ROWS AT ALL, rather than sending them and asking the client not
    // to draw them. A payload the panel is trusted to ignore is a payload something else will read
    // — the pop-out window, the damage app, a future surface nobody has written yet — and the
    // whole claim of this feature is that the information is GONE. Same reason `aim` goes with it.
    routes: elecOut ? null : routeOptions(rig, { zoneId: rig.zoneId, forkAhead: atOrBeforeFork(rig) }),
    // THE DASH IS DEAD, as one flag the panel skins. The road, the mirrors and the weather are
    // unaffected — those are the windscreen, not a screen.
    elecOut,
    node: city ? 0 : rig.node, nodes: city ? 0 : rig.chain.length,
    surface: surfaceUnder(rig),
    // The other half of the traffic picture: aircraft near the truck, so a driver sees a Mule come
    // over the yard at two hundred feet. `aircraftNearCoord` already builds exactly this list for
    // the yacht helm, so a driver's sky costs one call and no new channel.
    //
    // ⚠ IT USED TO SAY "CITY LEG ONLY — nothing flies over the corridor, which is off the map
    // entirely", and that stopped being true when the road was anchored. Both halves of this
    // picture now use the same test (`inWorldFrame`), so a driver and a pilot appear to each other
    // or not for one reason rather than two: on the highway they see each other, in the legacy
    // local frame neither does.
    // ⚠ AND EVERYTHING ELSE MOVING, not only what flies: boats on the basin beside a waterfront run
    // and the other rigs on the road. The driver's own truck is dropped by its contact id.
    contacts: inWorldFrame(rig) ? worldContactsNear(cx, cy, 22, 'truck_' + rig.playerId) : [],
    // The towers past the window and the region's colour grade, which the cockpit and the free
    // camera were always sent and the cab never was. Both only change as the cab moves a long way,
    // so they ride every eighth tile rather than every push; the client keeps the last it was given.
    ...farView(rig, cx, cy, !!extra.mounted),
    // THE BOXES STANDING IN THIS YARD, as world objects rather than as a list in a menu. Same
    // contact shape as the aircraft above, so the cab draws a dropped trailer with the renderer it
    // already has; served from the per-zone RAM cache (trailers.js) because this runs on the drive
    // and the drive does not get to touch the database.
    trailers: city ? trailersNear(drawZones(rig), cx, cy, 22) : [],
    // Which one, if any, the fifth wheel could take right now — the HITCH button in the cab lights
    // off this and nothing else, so the button and the verb can never disagree about whether you
    // are under it. (The verb still re-checks: a button is a hint, never an authority.)
    hitchable: hitchableFor(rig),
    // THE PUMP HANDLE ON THE DASH, and it is the same three facts the commit re-checks: is there a
    // pump here, what does a tank cost, and what can this driver actually pay. The cab needs the
    // last one because the whole point of the handle is that the running total is honest while it
    // is still running — a driver watching the credits climb must be stopped by the pump clicking
    // off, not by a refusal after the fact. (The verb re-checks all three: a button is a hint.)
    // WHAT TIME IT IS OUT THERE. The cab renders through the flight sim's own canopy, which has
    // always drawn a time-of-day sky, a moon and weather — and this context never sent it any of
    // the three, so `hour` fell through to the client's `?? 12` default and every haul in the game
    // was run at high noon under a clear sky. One call to the same `skyState` the cockpit uses, so
    // a driver and a pilot in the air above them can never disagree about the time or the weather.
    // …AND THE SPATIAL WEATHER, which this deliberately withheld until 2026-08-31 on the grounds
    // that "the cab doesn't wire it, and putting a payload on the wire that nothing reads is how a
    // push gets expensive for nothing." Sound as far as it went, and a standoff: each half was
    // waiting for the other, so a driver crossing 240 miles of void had ONE weather string for the
    // whole haul — never driving into a squall and out the far side, which is the entire reason the
    // field exists. The cab wires it now (`wxField`/`event` on its paintWindshield call), so the
    // reason has expired. `event` matters more than it looks: hero weather OUTRANKS the ordinary
    // type for everything visual, and without it an acid downpour reached the cab as ordinary rain
    // — which is why cab-view's wet-glass test had a dead `=== 'acid_rain'` arm in it, written by
    // somebody who assumed events already arrived.
    //
    // Cheap: a cab push is not a frame (see below — it fires on tile change, on a state change, or
    // once a second as a floor), and the field is a handful of cells of eight numbers each. ⚠ That
    // "handful" is now the CROP doing the work, not the world — cells became tile-sized on
    // 2026-09-10 and there are ~60 of them out there. Hence `rig.x, rig.y`: skyState() with no
    // viewer ships all of them, which at a 1s floor is the most expensive push in the game.
    // Flat rather than nested, because `ctx.hour` / `ctx.weather` are the names the cab has read
    // since it was built — it was waiting for these the whole time.
    ...(() => {
      const s = skyState(rig.x, rig.y);
      return { hour: s.hour, weather: s.weather, moon: s.moon, wind: s.wind, wxField: s.field, wxGround: s.ground, wxEvent: s.event };
    })(),
    pump: pumpAt(rig) ? { full: FUEL_FULL, credits: getLivePlayer(rig.playerId)?.credits || 0 } : null,
    ...extra,
  };
}
// A CAB PUSH IS NOT A FRAME. Everything between frames belongs to the client sim; what the server
// owns here — the surface under the wheels, the map window, the distance to go, the traffic — can
// only change when the truck changes TILE. This was called unconditionally at the end of every
// sync, so a 33×33 window was derived cell by cell (mapWindow → deriveSurfaceCell → corridorAt)
// and an aircraft scan was run, several times a second, for a rig that had not left the square it
// was already on; and the client threw away a whole map and took a new one at the same rate.
//
// So: a full push when the centre tile moves, when a caller has something to SAY (`extra` is
// always a state change — bogged, fixed, stopped), or once a second as a floor so a slow
// authoritative correction still lands. Nothing downstream is throttled by this that isn't
// derived from the tile anyway.
// ── The pump ─────────────────────────────────────────────────────────────────
// What a full tank costs. One number, because diesel is diesel — the interesting variable in this
// system is the DISTANCE between pumps, not the price at them.
export const FUEL_FULL = 380;

// IS THERE A PUMP WITHIN REACH RIGHT NOW. One definition, because there are now four readers — the
// `fuel` verb, the depot panel, the cab's hold-to-pump handle and the commit that handle sends —
// and the moment two of them disagree you get a button that lights on a tile the verb then refuses.
// A fuel yard is a pump by being one; any other depot is a pump by carrying `truck_fuel`. Out on
// the corridor the fuel stop is a roadside structure rather than a zone, so standing on one is it.
export function pumpAt(rig, fallbackZoneId) {
  if (!rig) return false;
  // ⚠ AND YOU HAVE TO HAVE STOPPED. The handle on the dash lit the moment the tile under the wheels
  // was a forecourt, which meant it came on as a driver swept THROUGH one at fifty and went out
  // again a second later — a control that appears and disappears while you are steering reads as a
  // glitch rather than as an offer. Nobody fuels a moving truck, so the reach test says so, and it
  // says it HERE because four things ask this question (the verb, the depot panel, the cab's handle
  // and the commit that handle sends) and the moment two of them disagree you get a button that
  // lights on a tile the verb then refuses. A caller with no rig in motion — the depot panel, which
  // asks about a yard rather than about a vehicle — sends no speed and is unaffected.
  if (Math.abs(rig.speed || 0) > 2) return false;
  if (rig.leg === 'corridor')
    return corridorAt(rig.route, Math.round(rig.x), Math.round(rig.y))?.flags?.building_type === 'fuel_yard';
  const z = getZone(rig.zoneId || fallbackZoneId);
  return !!(z?.flags?.truck_fuel || z?.flags?.building_type === 'fuel_yard');
}

// HOW MUCH FUEL A REQUEST ACTUALLY BUYS, as one pure function, because three things ask it and one
// of them is a client. The cab needs it to draw an honest running total under the driver's thumb;
// the commit needs it to decide what to charge; the test needs it to be checkable without a truck.
// Two ceilings — the tank, and the balance — and the balance one is a CLAMP rather than a refusal,
// which is what stops the system stranding a driver who had enough to reach the next town.
export function pumpClamp(credits, fuel, want) {
  const take = Math.max(0, Math.min(
    Number.isFinite(want) ? Math.max(0, want) : 1,
    1 - fuel,
    (credits || 0) / FUEL_FULL,
  ));
  return { take, cost: Math.round(take * FUEL_FULL) };
}

const PUSH_MS = 1000;
// ── THE DOORS ────────────────────────────────────────────────────────────────
//
// A hitcher used to arrive exactly one way: you typed `pickup`, which is a decision, made on
// purpose, with the whole system in front of you. Real doors do not work like that. Stop with the
// passenger side open beside somebody who has been stood on a verge for six hours and they will get
// in, and you will find out about it when they shut the door.
//
// So the latch is the actual control, and `pickup` becomes the INVITATION rather than the only way
// in. Two ways to end up with a passenger, and the difference between them is a thing you did or
// forgot to do a mile back — which is the same shape as everything else on this road.
//
// ⚠ IT DEFAULTS TO UNLOCKED, AND THAT IS THE FEATURE. A latch that starts down is a latch nobody
// ever meets: the first time it would matter is the first time it saves you, which is to say never,
// because nothing would ever have got in. Starting open means the mechanic teaches itself — somebody
// climbs into your cab, and from then on you know what the button is for. It persists per TRUCK (in
// `custom_data`, beside paint and trim, so no new column), so learning it only has to happen once.
//
// ⚠ AND A SELF-BOARDER ALWAYS TAKES THE SEAT, NEVER THE TRAILER. You did not open the trailer —
// nobody climbs into a sealed box off their own bat, and if they could the latch would quietly
// become a way to smuggle a person without ever deciding to. So an open door can only hand you the
// VISIBLE version of a passenger: the weighbridge is never surprised, and the scale house's cab
// check always is. The latch is the thing standing between an idle fuel stop and a harbouring
// charge.
const BOARD_MS = 3000;      // how long you have to be genuinely stopped before somebody tries a door
const STOPPED_MPH = 1;      // …and 'stopped' means stopped, not slowed for a bend

export const rigLocked = (rig) => !!rig?.cd?.locked;

// Called from the drive tick on BOTH rungs — it lives here for the same reason `afterDrive` lives
// in scale.js: a law that is two functions is two laws, and the rungs would drift.
//
// Returns the boarder, or null. Marks the stretch spent exactly as `pickup` does, so somebody who
// let themselves in and then got out does not reappear on the shoulder behind you.
export function tryDoorBoard(rig, hitcher, now = Date.now()) {
  if (!rig || rig.leg !== 'corridor' || rig.rider) return null;
  if (rigLocked(rig) || !hitcher) return null;
  // ⚠ THE DWELL IS NOT DECORATION. Without it, the speed gate alone fires on any slow crawl and a
  // driver who eased off for a bend beside a hitcher acquires a passenger they never saw coming and
  // could not have prevented. Three seconds at a genuine standstill is a STOP, and a stop beside
  // somebody with their hand out is a thing you did.
  if (Math.abs(rig.speed || 0) >= STOPPED_MPH) { rig.stoppedAt = 0; return null; }
  if (!rig.stoppedAt) { rig.stoppedAt = now; return null; }
  if (now - rig.stoppedAt < BOARD_MS) return null;
  rig.stoppedAt = 0;
  (rig.hitchDone || (rig.hitchDone = new Set())).add(rig.node);
  rig.rider = { ...hitcher, inTrailer: false, boarded: rig.node, invited: false };
  return rig.rider;
}

// The line they arrive on. Deliberately NOT the one `pickup` prints: that one opens with you pulling
// up and leaning across, and this has to read as a door you did not open. Their own authored line
// still lands, because what somebody says when they get in is the information this system gives you
// and it must not depend on how they got there.
export function doorBoardLine(who) {
  const look = who.look.charAt(0).toUpperCase() + who.look.slice(1);
  return [
    '<span class="text-amber">The passenger door opens.</span>',
    '',
    "You didn't do that. " + look + ', already up on the step with a hand on the grab rail, already sitting down.',
    '',
    who.line,
    '',
    '<span class="text-dim">The latch on your side is a button, and it wasn\'t down.</span>',
  ].join('\n');
}

// The 61×61 map window and the far road lines are most of a cab push, and the push goes out
// every second, parked or not. They now ride only when the client's copy could be wrong: the
// rig has moved MAP_STEP tiles from where they were last sent (the window is 30 each way, so
// 22 tiles still lie ahead), the leg or the South Lock's lamps changed, an event push asked
// (`extra`), or MAP_REFRESH_MS has passed, which bounds anything else in a cell that moves.
// `params`/`typeId` ride the same events: the cab calls setParams whenever either is present,
// and they only change at the bench, whose push carries `extra`. The client keeps what it has
// when a key is absent (cab-view.js cabContext). Same rule as the boat (powerboat/helm.js).
const MAP_STEP = 8;
const MAP_REFRESH_MS = 15_000;
function lockKey(rig) {
  const s = rig._lockSig;
  return s && !(s.until && Date.now() > s.until) ? String(s.st) : '';
}

export function pushCab(rig, extra) {
  const cx = Math.round(rig.x), cy = Math.round(rig.y), now = Date.now();
  if (!extra && rig.pushX === cx && rig.pushY === cy && now - (rig.pushAt || 0) < PUSH_MS) return;
  rig.pushX = cx; rig.pushY = cy; rig.pushAt = now;
  const ctx = cabContext(rig, extra);
  const was = rig.mapSent;
  const lock = lockKey(rig);
  const fresh = extra || !was || was.leg !== rig.leg || was.lock !== lock
    || Math.abs(cx - was.x) >= MAP_STEP || Math.abs(cy - was.y) >= MAP_STEP
    || now - was.at >= MAP_REFRESH_MS;
  if (fresh) rig.mapSent = { x: cx, y: cy, at: now, leg: rig.leg, lock };
  else {
    delete ctx.map; delete ctx.mapX; delete ctx.mapY; delete ctx.roads;
    delete ctx.params; delete ctx.typeId;
  }
  sendToPlayer(rig.playerId, ctx);
}

// What is under the wheels, in the vocabulary the client model's SURFACES table speaks. The world
// answers in TERRAIN (its own vocabulary, and the renderer's); this is the one place the two are
// mapped, so neither side has to know about the other.
//
// Note the CITY reading of `dirt_road`: on the corridor it's the graded shoulder you drift onto by
// mistake, but in town it's an unpaved street somebody actually uses. Same terrain, same "slower
// than asphalt" answer, entirely different fiction — which is why this mapping lives in one place
// rather than being inferred at each callsite.
export function surfaceUnder(rig) {
  const c = rig.leg === 'city'
    ? surfaceAt(Math.round(rig.x), Math.round(rig.y))
    : corridorAt(rig.route, Math.round(rig.x), Math.round(rig.y));
  const terrain = c?.flags?.terrain;
  if (!c) return 'offroad';
  if (terrain === 'road' || terrain === 'asphalt' || terrain === 'concrete' || terrain === 'weighbridge') return 'road';
  // ⚠ `dirt_road` MEANS TWO DIFFERENT THINGS AND ONLY THE LEG CAN TELL THEM APART. Out on the
  // corridor it is the graded band beside the tarmac — `corridorAt` paints the verge with it
  // precisely because it earns the renderer's packed-dirt look — and a verge has to keep a verge's
  // penalty or the whole "the edge of the road is a law, not a wall" rule stops meaning anything.
  // In a CITY it is somebody's actual road: authored, driven, and the only way to reach a good deal
  // of the map. Bucketing both as `shoulder` made a real road handle like the strip you bog on —
  // 41 seconds to thirty in a loaded rig, which is indistinguishable from a gearbox that will not
  // leave second, and is exactly what it was reported as.
  if (terrain === 'dirt_road') return rig.leg === 'city' ? 'dirt' : 'shoulder';
  // Gravel stays the verge wherever it is: it is the material a shoulder is MADE of, and the 900-odd
  // tiles of it in the world are yards and lots rather than routes.
  if (terrain === 'gravel') return 'shoulder';
  return 'offroad';
}
