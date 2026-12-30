import { getAllZones, getZone, resolveLanding, propsOf, isSetAside } from '../../server/engine/world.js';
import { findPath } from '../../server/engine/pathfinding.js';
import { allExits } from '../../server/engine/exits.js';
import { resolve as siftResolve, createSelectionState, formatSelectionPage } from '../../server/engine/sift.js';
import { registerAction, dispatchAction } from '../../server/engine/actions.js';
import { impairmentOf } from '../../server/engine/impairment.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { floorFor } from '../elevator/floors.js';
import { homeZoneOf } from '../../server/engine/guest.js';
import { uncharted } from '../../server/engine/veil.js';

// The exact direction to step at each hop: dirs[k] is the exit direction from
// path[k] to path[k+1]. The client auto-walker follows these directly instead of
// re-deriving the direction from its minimap node — which only carries the FIRST
// target per direction (primaryExits), so it can't walk a second same-direction
// exit on its own. Handing it the server's authoritative direction fixes that.
//
// One hop isn't a direction at all. An elevator car's floors are all wired as `up`
// for graph connectivity, but the car REFUSES `up` — the timed ride is the only way
// between floors. So a car→floor hop is emitted as the literal `floor <n>` button
// press, and the walker rides it out (see the elevator step in minimap.js): press,
// wait for the `elevator_doors` signal, then `out`. Without this the walker sent
// `up`, got "the car only moves to a floor you choose", made no progress twice, and
// gave up standing in the lift.
function routeDirs(path) {
  const dirs = [];
  for (let k = 0; k < path.length - 1; k++) {
    const z = getZone(path[k]);
    const floor = floorFor(z, path[k + 1]);
    if (floor) { dirs.push(`floor ${floor.n}`); continue; }
    dirs.push(allExits(z).find(e => e.target === path[k + 1])?.dir || null);
  }
  return dirs;
}

// Shared by the direct match and the SIFT-disambiguation replay (gps.navigate).
// opts.avoid — a Set of zone ids to route around (auto-walk hit a blocked entrance).
// opts.resume — this is an in-progress auto-walk reroute, not a fresh manual plot:
// don't prompt the player and don't spam a "GPS locked" line; just quietly re-arm.
function plotRoute(player, destZone, { avoid = null, resume = false, go = false } = {}) {
  // Open water isn't a place you can stand — you can't route to it, and it's hidden
  // from name resolution below so it never even surfaces as a candidate.
  if (!propsOf(destZone.id).routable) {
    return { type: 'error', message: 'Must be on Land.' };
  }
  // A building occupies a single non-standable facade tile; stepping onto it forwards you
  // into the interior entry zone. Route to that entry zone, not the facade — otherwise you
  // never "arrive" (you land one tile inside the target) and auto-walk oscillates in/out.
  // resolveLanding is a no-op for every non-facade tile. Keep destZone for the name/message.
  const targetId = resolveLanding(destZone.id);
  if (targetId === player.current_zone) {
    return { type: 'output', message: `You're already at ${destZone.name}.` };
  }
  // Road-preferring route: hug the street grid, leaving it only for the start/end building.
  // maxDistance is generous because sticking to roads adds hops vs. a straight cut-through.
  let path = findPath(player.current_zone, targetId, { roads: true, maxDistance: 200, avoid });
  // Fallback to a plain shortest-hop BFS when the road search can't reach it — road
  // preference inflates hop count (a far tile can exceed the cap the road way while a
  // straight cut is well within it), and some tiles are only reachable off-road. A
  // reachable destination shouldn't dead-end just because the pretty route is too long.
  if (!path || path.length < 2) {
    path = findPath(player.current_zone, targetId, { roads: false, maxDistance: 300, avoid });
  }
  if (!path || path.length < 2) {
    return { type: 'error', message: `Can't find a path to ${destZone.name} from here.` };
  }
  const hops = path.length - 1;
  // type: 'gps_route' carries the zone-id path down to the client, which feeds it
  // straight into the existing route-trace overlay (client/game/js/panels/minimap.js)
  // shared by the sidebar minimap and the full map popup.
  return {
    type: 'gps_route',
    message: resume ? '' : `GPS locked: ${destZone.name} (${hops} stop${hops === 1 ? '' : 's'} away). Route plotted on the map.`,
    path,
    dirs: routeDirs(path),
    // If the player is already auto-walking (armed), a fresh plot continues the walk
    // on the new corridor — this is what lets an off-course auto-walker re-plot from
    // its new position and get back on track. Harmless when not armed (the client
    // only resumes an armed walk).
    resumeAuto: true,
    // Manual `gps` plots (this path only — quest/tablet routes build their own
    // gps_route without this flag, and in-progress reroutes pass resume) ask the
    // player whether to auto-walk there now. The client appends the y/n question
    // and arms a one-shot prompt.
    // `!go` (see cmdGps) skips the question entirely and just starts walking —
    // for a caller that has ALREADY asked, like the clone-vat advert's "walk me
    // there" link. Without it that flow asks twice for one decision.
    promptAutoWalk: !resume && !go,
    ...(go ? { autostart: true } : {}),
    // A plain `gps` destination is a single, final target: arriving turns auto-walk
    // fully off. Only fresh plots declare this — a reroute (resume) omits it so an
    // in-progress quest walk keeps its "continuing" intent across the re-plot.
    ...(resume ? {} : { continueOnArrival: false }),
  };
}

// Straight-line grid distance² between two tiles (no sqrt — we only compare).
// Infinity when either lacks grid coords, so those sort last.
function gridDist(a, b) {
  if (!a || !b || a.grid_x == null || b.grid_x == null) return Infinity;
  const dx = a.grid_x - b.grid_x, dy = a.grid_y - b.grid_y;
  return dx * dx + dy * dy;
}

// Option D — many tiles legitimately share one name: filler terrain ("Grasslands"),
// or a street that spans a dozen tiles ("Halcyon Boulevard"). Any one of them is as
// good a destination as another, so route to the NEAREST reachable one instead of
// popping an unusable N-row picker (or, worse, tie-break-routing to a far tile).
function routeToNearest(player, candidates, opts) {
  const here = getZone(player.current_zone);
  const sorted = candidates
    .filter(z => z.id !== player.current_zone)
    .sort((a, b) => gridDist(here, a) - gridDist(here, b));
  // plotRoute runs the real road-preferring pathfind; grid distance only orders the
  // attempts. Try the closest few so an unreachable nearest tile falls through to the
  // next — bounded so a name matching hundreds of tiles never fans out hundreds of BFS.
  for (const z of sorted.slice(0, 8)) {
    const res = plotRoute(player, z, opts);
    if (res.type === 'gps_route') return res;
  }
  return sorted.length
    ? plotRoute(player, sorted[0], opts) // surface its concrete error (e.g. can't find a path)
    : { type: 'error', message: 'No reachable tile of that name.' };
}

// Option A (backup) — a direct handle to one exact tile, bypassing name matching:
// a full zone id, or "x,y" / "x y" grid coordinates on the player's current map+level.
// The map popup shows these coords, so this is the power-user way to hit a precise tile.
function resolveDirect(query, player) {
  const byId = getZone(query) || getZone(query.toLowerCase());
  if (byId) return byId;
  const m = query.match(/^(-?\d+)\s*[ ,]\s*(-?\d+)$/);
  if (m) {
    const here = getZone(player.current_zone);
    const gx = +m[1], gy = +m[2];
    return getAllZones().find(z =>
      z.grid_x === gx && z.grid_y === gy &&
      z.map_id === here?.map_id && (z.grid_z ?? 0) === (here?.grid_z ?? 0)) || null;
  }
  return null;
}

function cmdGps(args, raw, player) {
  let query = (args || []).join(' ').trim();

  // Internal reroute flags the client appends to a silent re-plot during auto-walk
  // (never typed by a human). `!avoid a,b` routes around blocked tiles; `!resume`
  // marks this as an in-progress reroute (no prompt, no chat line). Strip them off
  // the query before it hits name/coordinate resolution.
  let avoid = null, resume = false;
  const avoidM = query.match(/\s*!avoid\s+(\S+)/);
  if (avoidM) { avoid = new Set(avoidM[1].split(',').filter(Boolean)); query = query.replace(avoidM[0], '').trim(); }
  if (/\s*!resume\b/.test(query)) { resume = true; query = query.replace(/\s*!resume\b/, '').trim(); }
  // `!go` — plot AND set off, no "auto-walk there now?" question. Same internal
  // idiom as the two above (never typed by a human); used by a caller that has
  // already put the question to the player itself.
  let go = false;
  if (/\s*!go\b/.test(query)) { go = true; query = query.replace(/\s*!go\b/, '').trim(); }
  const routeOpts = { avoid, resume, go };

  if (!query) return { type: 'error', message: 'GPS to where? Try: gps <part of a location name>' };

  // `$home` / `$home_id` — the client macro tokens, but also honoured typed raw in the
  // command box (where nothing interpolates them). Plot a route to the player's bound
  // home apartment straight from its zone id, bypassing name matching entirely.
  if (/^\$home(_id)?$/i.test(query)) {
    const homeId = homeZoneOf(player);
    if (!homeId)
      return { type: 'error', message: "You've no home set. Rent somewhere and it becomes your home." };
    const dest = getZone(homeId);
    if (!dest) return { type: 'error', message: "Your bound home no longer exists." };
    return plotRoute(player, dest, routeOpts);
  }

  // Standing in a tile whose exact name you typed? You're already there. Resolve self
  // first so identically-named tiles (many "Grasslands" etc.) don't route you to a
  // same-named neighbour instead of recognising the one you're on.
  const hereZone = getZone(player.current_zone);
  if (hereZone && String(hereZone.name || '').trim().toLowerCase() === query.toLowerCase())
    return { type: 'output', message: `You're already at ${hereZone.name}.` };

  // Option A: an exact zone id or grid coordinate resolves straight to one tile.
  // This is also the reroute path — the client re-plots by raw zone id — so pass the
  // avoid/resume opts through here.
  // (a tile off the chart is found by its id only on a re-plot: that route was already given, by somebody who knew)
  let direct = resolveDirect(query, player);
  if (direct && !resume && uncharted(direct, player)) direct = null;
  if (direct) {
    // A doorless tile of a bigger building (a click on the Coliseum's field) means
    // the building: go to its nearest door.
    const bn = direct.flags?.building_name;
    if (bn && !direct.flags.facade && direct.map_id === 'map_world') {
      const doors = getAllZones().filter(z => z.flags?.facade && z.flags.building_name === bn && z.map_id === 'map_world');
      if (doors.length) return routeToNearest(player, doors, routeOpts);
    }
    return plotRoute(player, direct, routeOpts);
  }

  // Option A½ — YOUR QUEST'S ACTUAL TILE.
  //
  // Coldwater's street names repeat by design: 19 tiles are called "Kessler
  // Street", 366 are "Grasslands". So a quest objective's `desc` is not a routable
  // name, and the generic resolution below routes to the NEAREST tile of that name
  // — which is almost never the objective's. The player arrives somewhere that
  // looks right, the quest doesn't move, and nothing explains why.
  //
  // So before name matching, ask the quests plugin what this player is actually
  // being sent to and check the typed string against those. An objective's zone id
  // is unambiguous, which the name never is. Async, hence the promise return —
  // this is a typed command, not a hot path.
  return resolveViaObjective(query, player, routeOpts);
}

// Does the typed string plausibly mean this objective? Matched against BOTH the
// objective's own desc (what the quest log showed the player) and the target
// tile's real name, since those can differ — and when they do, the desc is what
// the player read and will type.
function objectiveMatches(query, obj, zone) {
  const q = query.toLowerCase().trim();
  const fields = [obj.desc, zone?.name].filter(Boolean).map(s => String(s).toLowerCase());
  return fields.some(f => f === q || f.includes(q) || q.includes(f));
}

async function resolveViaObjective(query, player, routeOpts) {
  let objectives = [];
  try {
    const res = await dispatchAction({ type: 'QUEST_OBJECTIVE_ZONES', actor: player });
    objectives = Array.isArray(res?.zones) ? res.zones : [];
  } catch { objectives = []; }   // quests plugin absent or erroring — fall through to names

  for (const obj of objectives) {
    const zone = getZone(obj.zone);
    if (!zone || zone.id === player.current_zone) continue;
    if (!objectiveMatches(query, obj, zone)) continue;
    const res = plotRoute(player, zone, routeOpts);
    if (res.type !== 'gps_route') continue;   // unreachable — let name matching try
    // Say WHICH stop this is. The tile's real name is often nothing like the desc
    // the quest printed, and silently routing somewhere differently-named reads as
    // the GPS having misheard.
    if (res.message) res.message = `${res.message.replace(/\.$/, '')}. ${obj.questName}: ${obj.desc || zone.name}.`;
    return res;
  }
  return resolveByName(query, player, routeOpts);
}

function resolveByName(query, player, routeOpts) {

  // Water tiles are invisible to GPS — they can't be a destination (Coldwater Basin and
  // its ilk would otherwise clutter every name match), so drop them before resolving.
  // A set-aside building keeps its name on the holding map, and no route reaches it.
  // A building over several tiles is reached through its doors: its doorless tiles
  // (the Coliseum's field, the Palais's middle) have no way in, so they are not
  // destinations, and naming the building routes to whichever door is nearest.
  const all = getAllZones();
  const hasDoor = new Set(all.filter(z => z.flags?.facade && z.flags?.building_name).map(z => z.flags.building_name));
  const landZones = all.filter(z => propsOf(z.id).routable && !isSetAside(z) && !uncharted(z, player)   // it isn't on the chart
    && !(z.flags?.building_name && !z.flags.facade && z.map_id === 'map_world' && hasDoor.has(z.flags.building_name)));

  // Option D: the typed name is an exact match for several tiles (terrain / a long
  // street). Route to the nearest rather than SIFT's tie-break pick or a dead picker.
  const q = query.toLowerCase();
  const sameName = landZones.filter(z => String(z.name || '').trim().toLowerCase() === q);
  if (sameName.length > 1) return routeToNearest(player, sameName, routeOpts);

  const r = siftResolve(query, landZones);
  if (r.type === 'none') return { type: 'error', message: `No location matching "${query.replace(/^["']|["']$/g, '')}".` };
  if (r.type === 'ambiguous') {
    // A building's rooms are reached through its doors, so where a building's door is
    // among the matches its rooms fold into it, and what's left is a choice of buildings.
    const doors = new Map();   // building_name -> its doors among the matches
    for (const z of r.candidates) {
      const bn = z.flags?.facade && z.flags.building_name;
      if (bn) doors.set(bn, [...(doors.get(bn) || []), z]);
    }
    // A room folds when it's on an interior map one of those buildings' rooms are on,
    // which takes in the plant rooms that carry no building_name of their own.
    const inside = new Set(all.filter(z => z.map_id !== 'map_world' && doors.has(z.flags?.building_name)).map(z => z.map_id));
    const rest = r.candidates.filter(z => !(doors.has(z.flags?.building_name) || inside.has(z.map_id)));
    if (doors.size && !rest.length) {
      // One building, or one whose name ends in the word typed: "Coliseum" is the
      // Coliseum, not the Coliseum Box Office.
      const last = q.trim().split(/\s+/).pop();
      const named = [...doors.keys()].filter(bn => bn.toLowerCase().split(/\s+/).pop() === last);
      const pick = doors.size === 1 ? [...doors.keys()][0] : named.length === 1 ? named[0] : null;
      if (pick) return routeToNearest(player, doors.get(pick), routeOpts);
    }
    const choices = doors.size ? [...[...doors.values()].map(ds => ds[0]), ...rest] : r.candidates;
    createSelectionState(player.id, choices, { dispatchType: 'gps.navigate', dispatchParam: 'destination' });
    return { type: 'output', message: formatSelectionPage({ allCandidates: choices, visibleIndex: 0, pageSize: 5 }) };
  }
  return plotRoute(player, r.candidate, routeOpts);
}

registerAction({
  type: 'gps.navigate',
  handler: ({ actor, params }) => plotRoute(actor, params.destination),
});

// GPS_TO — a dialogue action so an NPC (e.g. an archivist giving directions) can plot a
// route to a fixed destination straight onto the player's map. Takes a zone id in
// `params.zone`. Pushes the gps_route to the player the same way quests do (sendToPlayer),
// so it draws independently of the dialogue text; returns a benign result the dialogue
// loop ignores. No auto-walk prompt — a route handed to you mid-conversation shouldn't
// hijack you into walking; you decide to follow it (or `gps` it again to arm auto-walk).
registerAction({
  type: 'GPS_TO',
  handler: ({ actor, params }) => {
    const noop = { type: 'gps_pointed' };   // unhandled by the dialogue loop → no text append
    if (!actor?.current_zone || !params?.zone) return noop;
    const dest = getZone(params.zone);
    if (!dest || dest.id === actor.current_zone) return noop;
    const res = plotRoute(actor, dest);
    if (res.type === 'gps_route') { delete res.promptAutoWalk; sendToPlayer(actor.id, res); }
    return noop;
  },
});

// Run mode: a runtime-only flag on the live player (never a DB column — it's
// transient movement state, resets to walk on relog). movement.js reads it to
// charge the per-step stamina toll; the client mirrors `running` onto the minimap
// Run button and paces GPS auto-walk off it. Bare `run` toggles; `run on|off` and
// the `walk` alias set it explicitly.
function setRunning(player, running) {
  // Something can refuse the run outright — a ruined leg is the first thing that
  // does. Asked through the impairment substrate so this never learns why.
  const blocked = running ? impairmentOf(player).runBlocked : null;
  if (blocked) {
    player.running = false;
    return { type: 'run_state', running: false, message: blocked };
  }
  player.running = running;
  return {
    type: 'run_state',
    running,
    message: running
      ? 'You break into a run: faster, but it burns stamina.'
      : 'You slow to a walk.',
  };
}
function cmdRun(args, raw, player) {
  const arg = (args || [])[0]?.toLowerCase();
  const running = arg === 'on' || arg === 'start' ? true
    : arg === 'off' || arg === 'stop' ? false
    : !player.running;
  return setRunning(player, running);
}
function cmdWalk(args, raw, player) { return setRunning(player, false); }

// GOHOME — the dpad's ⌂ button. `gps $home` with the question already answered:
// plot the route and start walking.
function cmdGohome(args, raw, player) {
  return cmdGps(['$home', '!go'], raw, player);
}

export const commands = { gps: cmdGps, run: cmdRun, walk: cmdWalk, gohome: cmdGohome };
