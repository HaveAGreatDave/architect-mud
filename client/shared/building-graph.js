// THE BUILDING STAGE'S GRAPH: which rooms make up a building and how their doors join
// (docs/proposals/building-stage.md, step 1). Pure: no DOM, no DB, so the server can build it from
// the world Maps at load and a gate can build it from the content tree.
//
// A building is one interior map: the `maps` row whose `parent_zone_id` is the facade tile on the
// world map and whose `entry_zone_id` is the room the front door opens into. Its rooms are the zones
// on that map. Interior zones all sit at grid 0,0 on their own map, so nothing here reads a
// coordinate; it's exits only.
//
// Every exit out of a room is one of:
//   door   to another room on the same map. `kind` says whether the floor plan can place it:
//          'straight' (the other side's opposite exit comes back), 'bent' (it comes back, but by
//          another direction, so the two rooms can't share one doorway), 'one_way' (nothing comes
//          back) or 'lift' (one exit with several targets, a lift car or a stairwell's list).
//   front  to a zone on the world map: the way out to the street.
//   link   to a room on another interior map: a door into the building next door. The Stage draws
//          it shut for now.
//
// A room has a Stage when it has a spec (roomSpecOf in room-layout.js: `flags.room`, or a flat). A
// room without one is a shut door. The building's `walk` is the specced rooms reached from the entry
// through specced rooms, and a building is 'ready' when its entry has a spec, 'partial' when some
// other room does, and 'none' otherwise.

import { withDoorways, roomSpecOf, withAnnex, WALL_T, flightOf, flightBox, STAIR } from './room-layout.js';
import { glassDoorOf } from './street-door.js';

export const OPPOSITE = {
  north: 'south', south: 'north', east: 'west', west: 'east',
  northeast: 'southwest', southwest: 'northeast', northwest: 'southeast', southeast: 'northwest',
  up: 'down', down: 'up', in: 'out', out: 'in',
};

// The map that holds rooms nobody can reach (stored buildings). Never a building.
export const SET_ASIDE_MAP = 'map_set_aside';

export function exitTargets(exits, dir) {
  const v = exits?.[dir];
  return typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((t) => typeof t === 'string') : [];
}

// A zone's Stage spec from the content alone, as the roomstage plugin builds it (its specOf): `flags.room`, or a
// flat's, with the en-suite behind the back wall when `in` reaches one (the zone whose `out` comes back and whose
// parent is this one). The gate and the Room Lab plan a building from this, so the plan they check has the
// en-suite the game draws. Z is a Map of id -> zone.
export function zoneSpecOf(Z, z) {
  const spec = z ? roomSpecOf(z.flags, !!z.flags?.is_apartment) : null;
  if (!spec) return null;
  const inner = Z.get(exitTargets(z.exits, 'in')[0]);
  const annex = inner && exitTargets(inner.exits, 'out')[0] === z.id && inner.parent_zone === z.id ? inner : null;
  return annex ? withAnnex(spec, annex.id, annex.name) : spec;
}

// zones: a Map of id -> zone, or an iterable of zones ({ id, name, map_id, exits, flags }).
// maps: an iterable of map rows ({ id, name, parent_zone_id, entry_zone_id }).
// specOf(zone): the room's Stage spec, or null.
// Returns a Map of map id -> building.
export function buildingGraph({ zones, maps, specOf = () => null, world = 'map_world' }) {
  const Z = zones instanceof Map ? zones : new Map([...zones].map((z) => [z.id, z]));
  const byMap = new Map();
  const hiddenRooms = [...Z.values()].filter((z) => !z.map_id && typeof z.flags?.room?.behind?.room === 'string');
  for (const z of Z.values()) {
    if (!z.map_id || z.map_id === world || z.map_id === SET_ASIDE_MAP) continue;
    if (!byMap.has(z.map_id)) byMap.set(z.map_id, []);
    byMap.get(z.map_id).push(z);
  }
  const rows = new Map([...maps].map((m) => [m.id, m]));
  const out = new Map();
  for (const [mapId, list] of byMap) {
    list.sort((a, b) => (a.id < b.id ? -1 : 1));
    const row = rows.get(mapId) || null;
    const b = {
      id: mapId,
      name: row?.name || mapId,
      facade: row?.parent_zone_id || null,
      entry: row?.entry_zone_id || null,
      rooms: [], doors: [], front: [], links: [], unreachable: [], problems: [],
    };
    const mine = new Set(list.map((z) => z.id));
    for (const z of list) b.rooms.push({ id: z.id, name: z.name, spec: !!specOf(z) });
    // a hidden room (flags.room.behind) is in its host's building though it's on no map, since a map would show it
    for (const z of hiddenRooms) if (mine.has(z.flags.room.behind.room)) b.rooms.push({ id: z.id, name: z.name, spec: !!specOf(z), hidden: true });
    for (const z of list) {
      for (const dir of Object.keys(z.exits || {})) {
        const targets = exitTargets(z.exits, dir);
        for (const to of targets) {
          const t = Z.get(to);
          if (!t) { b.problems.push({ kind: 'missing', zone: z.id, dir, to }); continue; }
          if (t.map_id === world) { b.front.push({ from: z.id, dir, to }); continue; }
          if (!mine.has(to)) { if (t.map_id !== SET_ASIDE_MAP) b.links.push({ from: z.id, dir, to, map: t.map_id }); continue; }
          b.doors.push({ from: z.id, dir, to, kind: doorKind(z, dir, t, targets.length) });
        }
      }
    }
    // reachable from the entry through doors alone
    const start = b.entry && mine.has(b.entry) ? b.entry : null;
    if (!row) b.problems.push({ kind: 'no_map_row' });
    else if (!start) b.problems.push({ kind: 'no_entry', to: b.entry });
    if (start) {
      const seen = new Set([start]), stack = [start];
      while (stack.length) {
        const id = stack.pop();
        for (const d of b.doors) if (d.from === id && !seen.has(d.to)) { seen.add(d.to); stack.push(d.to); }
      }
      b.unreachable = list.map((z) => z.id).filter((id) => !seen.has(id));
    }
    if (!b.front.length) b.problems.push({ kind: 'no_front_door' });
    // The walk: rooms with a spec, reached from a specced entry through specced rooms. A room
    // without one is a shut door.
    const specd = new Set(b.rooms.filter((r) => r.spec).map((r) => r.id));
    b.walk = [];
    if (start && specd.has(start)) {
      const seen = new Set([start]), stack = [start];
      while (stack.length) {
        const id = stack.pop();
        for (const d of b.doors) if (d.from === id && specd.has(d.to) && !seen.has(d.to)) { seen.add(d.to); stack.push(d.to); }
      }
      b.walk = [...seen].sort();
    }
    const inWalk = new Set(b.walk);
    for (const d of b.doors) if (d.kind === 'bent' && inWalk.has(d.from) && inWalk.has(d.to)) b.problems.push({ kind: 'bent', zone: d.from, dir: d.dir, to: d.to });
    // (a map with no facade isn't on a street, so there's no front door to walk to: the prologue's rooms lead on to
    // the Clone Facility, docs/proposals/the-inbetween.md)
    if (b.walk.length && b.facade && !b.front.some((f) => inWalk.has(f.from))) b.problems.push({ kind: 'walk_no_front_door' });
    // A building whose facade was set aside (docs/proposals/stored-buildings.md) is off the map
    // with its interior kept whole. Nobody can walk into it, so nothing holds it to a plan.
    b.stored = Z.get(b.facade)?.map_id === SET_ASIDE_MAP;
    b.readiness = b.stored ? 'stored' : b.walk.length ? 'ready' : specd.size ? 'partial' : 'none';
    out.set(mapId, b);
  }
  return out;
}

function doorKind(z, dir, t, fanout) {
  // several rooms one way is a lift's doors, unless the room says where on that wall each one's door is
  // (`flags.room.doors[dir]` as { <zone id>: metres }): then it's a wall with two doors in it, each walked like any other
  // (the Solenne's roof, open round both sides of its lift house)
  const own = z.flags?.room?.doors?.[dir], placed = own && typeof own === 'object' && !Array.isArray(own) && (Number.isFinite(Number(own[t.id])) || (Array.isArray(own[t.id]) && own[t.id].length === 2));   // (or two hatches in one floor, each its [u, v])
  if (fanout > 1 && !(placed && !z.flags?.elevator && !t.flags?.elevator)) return 'lift';
  const back = OPPOSITE[dir];
  if (back && exitTargets(t.exits, back).includes(z.id)) return 'straight';
  for (const d of Object.keys(t.exits || {})) {
    const ts = exitTargets(t.exits, d);
    // (a car with one stop, the Coldwater Regional Tower's, is still a lift)
    if (ts.includes(z.id)) return ts.length > 1 || z.flags?.elevator || t.flags?.elevator ? 'lift' : 'bent';
  }
  return 'one_way';
}

// A building's defects that block its Stage. Only a ready building (its entry has a spec) is held to
// them: the rest are on the way and are reported, not failed. A whole-map `unreachable` room isn't
// one; text reaches it however it does now.
export function buildingDefects(b) {
  if (b.readiness !== 'ready') return [];
  return b.problems.filter((p) => p.kind !== 'no_front_door').map((p) => ({ ...p }));
}

// ── the floor plan (step 2) ──────────────────────────────────────────────────────────────────────
// buildingLayout puts every room of a building's walk into one frame, the frame roomLayout calls the
// host's: x east, z north, y up, in metres, with a bearing measured from +z toward +x (north 0, east
// 90). The entry room's middle is the origin. Each room comes back as the `at`, `face` and `floor`
// its spec needs, so roomLayout({ ...spec, ...room }) draws it in place, and its `box`.
//
// A room's facing is the Room Stage's (bearingOf in plugins/roomstage): `flags.room.face`, else away
// from its first compass exit, else the facing of the room it was reached from. A plan only takes
// right angles; anything else is a `skew` problem.
//
// Rooms join through a door with ROOM_GAP between their floors: each room draws its own wall outside
// its floor (gl/room-mesh.js, 0.14 m), so two walls back to back make the wall between. The door is in the middle of the
// shared wall unless `flags.room.doors[dir]` moves it: metres along the wall, east on a north or
// south wall and north on an east or west wall, the same number on both sides of a wall, so the two
// rooms' offsets differ by how far their middles are apart. `up` and `down` stack a room on the one
// below, middle over middle. `in` goes through the back wall and `out` through the front, as the
// en-suite's door does.
//
// Every opening comes back in `doors`, with where it is on each room's own walls ({ wall, a, b } in
// roomLayout's u/v: `along` is u on the front and back walls and v on the side walls). A door to a
// room outside the walk is `shut`; one to the street is `front`; one to the building next door is
// `link`.
//
// Problems: `skew`, `diagonal` (a northeast door has no wall), `door_off_wall` (the offset puts the
// opening past the wall's end), `mismatch` (a room reached two ways lands in two places, so a door
// pair doesn't meet) and `overlap` (two rooms share floor space).

export const DOOR_W = 0.9;
const VOID_DOOR_W = 2.0;   // a void room's way through, the inside of the frame gl/room-void.js draws round it
export const LIFT_STOREY = 3.6;   // metres a lift stop rises per floor number
export const ROOM_GAP = 0.28;   // two room walls back to back (room-layout.js WALL_T each)
const MARGIN = 0.15, EPS = 0.01;
const BEARING = { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 };
const COMPASS = { north: [0, 1], east: [1, 0], south: [0, -1], west: [-1, 0] };
const SIDE = { 0: 'north', 90: 'east', 180: 'south', 270: 'west' };
const norm = (a) => ((Math.round(a) % 360) + 360) % 360;
const r2 = (n) => Math.round(n * 1000) / 1000;
// A room's own name without its building's: "Corbett Mansions, Fourth Floor Landing" is "Fourth Floor Landing".
export const placeName = (name) => { const s = String(name || '').split(/, | [—–-] |: /).pop().trim(); return s ? s[0].toUpperCase() + s.slice(1) : ''; };

// Which way a room's front wall faces, as the Room Stage works it out, or null when the zone doesn't say.
export function faceOf(zone) {
  const own = Number(zone?.flags?.room?.face);
  if (Number.isFinite(own)) return norm(own);
  for (const dir of Object.keys(zone?.exits || {})) if (BEARING[dir] !== undefined && exitTargets(zone.exits, dir).length) return norm(BEARING[dir] + 180);
  return null;
}

// Where a room's stairs door is on the plan's floor, [x, z], or null: for the floor-plan map's stair mark
export function stairDoorOn(plan, id) {
  const R = plan.rooms[id], q = R?.stairwell;
  if (!q) return null;
  return toPlan(R, q.wall === 'front' ? [q.at, 0] : q.wall === 'back' ? [q.at, R.d] : q.wall === 'left' ? [-R.w / 2, q.at] : [R.w / 2, q.at]);
}

// One room's openings, for its spec (roomLayout cuts and walks them): { wall, a, b, kind, dir, to }
// on the room's own walls. `dir` is the exit this room takes through it, so walking through sends
// `move <dir>`; a one-way door seen from the side it doesn't open from has none, and stays shut.
// A stair with a flight (`flags.room.stair` on the room below) is `kind: 'stair'` on both rooms, the flight in
// each one's own frame (room-layout.js stairsOf); one without a flight goes by the room's stairs door, below.
//
// A lift car (`plan.lifts`) has one doorway per stop, all on the wall the upper floors meet it by.
// Its openings depend on where the car is standing (`parked`, the stop's zone; the ground floor when
// null): that stop's doorway is open and leaves by `out`, the rest are shut, and only one of them is
// kept so the wall holds one pair of doors. A stop's landing always sees its own lift door open.
//
// A ROOM WITH A STAIRS DOOR (`flags.room.stairwell`, room-layout.js stairwellSpecOf) has its ways up and down that no flight
// draws behind it: one `kind: 'stairwell'` opening each, all on the door's own stretch of wall, with `name` the room the
// way leads to. The door is one leaf on the wall and nothing is cut, so nothing is seen or walked through it.
export function roomOpenings(b, plan, zoneId, parked = null) {
  const out = [], lift = plan.lifts?.[zoneId], sw = plan.rooms[zoneId]?.stairwell || null;
  const here = lift && parked && lift.stops.some((s) => s.zone === parked) ? parked : null;
  let rear = false;
  for (const d of plan.doors) {
    const side = d.sides[zoneId];
    if (side && d.kind === 'stairs' && d.flight) {
      // the same flight in this room's frame: standing on its floor below, falling away from it above
      const R = plan.rooms[zoneId], F = d.flight, low = side.wall === 'ceiling', other = d.from === zoneId ? d.to : d.from;
      const dir = d.from === zoneId ? d.dir : (b.doors.find((x) => x.from === zoneId && x.to === other)?.dir ?? null);
      const { foot, head, ...rest } = F;
      out.push({ kind: 'stair', wall: side.wall, dir, to: other, ...rest, foot: toRoom(R, foot), climb: toRoom(R, F.climb, true), y0: low ? 0 : -F.rise });
      continue;
    }
    if (side && sw && (side.wall === 'floor' || side.wall === 'ceiling') && d.kind !== 'lift') {
      const mine = d.from === zoneId, other = mine ? d.to || d.next || null : d.from;
      const dir = mine ? d.dir : (b.doors.find((x) => x.from === zoneId && x.to === other)?.dir ?? null);
      if (dir === 'up' || dir === 'down') out.push({ kind: 'stairwell', wall: sw.wall, a: r2(sw.at - sw.w / 2), b: r2(sw.at + sw.w / 2), dir, to: other, ...(d.names?.[other] ? { name: d.names[other] } : {}) });
      continue;
    }
    if (!side || side.wall === 'floor' || side.wall === 'ceiling') continue;
    if (d.kind === 'lift') {
      // the landing's own doors: shut until you come up to them, as the street's glass doors are (`slide`),
      // and bronze, as the car's are (`lift`)
      if (d.from === zoneId) { out.push({ wall: side.wall, a: side.a, b: side.b, kind: 'door', dir: d.dir, to: d.to, slide: true, lift: true }); continue; }
      const open = here === d.from;
      if (!open && (rear || here)) continue;
      if (!open) rear = true;
      out.push({ wall: side.wall, a: side.a, b: side.b, kind: open ? 'door' : 'shut', dir: open ? 'out' : null, to: d.from });
      continue;
    }
    // `deep`: through a flat's back wall, the doorway is at the end of a hall past its en-suite (buildingLayout)
    const deep = side.deep ? { deep: side.deep } : {};
    if (here && d.kind === 'door') { out.push({ wall: side.wall, a: side.a, b: side.b, kind: 'shut', dir: null, to: d.from === zoneId ? d.to : d.from, ...deep }); continue; }
    const mine = d.from === zoneId, other = mine ? d.to : d.from;
    const dir = mine ? d.dir : (b.doors.find((x) => x.from === zoneId && x.to === other)?.dir ?? null);
    // the ground floor's way into the car is a plain door in the plan; its landing gets the bronze doors too
    const landing = !lift && !!plan.lifts?.[other] && d.kind === 'door';
    out.push({ wall: side.wall, a: side.a, b: side.b, kind: d.kind === 'door' && !dir ? 'shut' : d.kind, dir, to: other, ...(d.next ? { next: d.next } : {}), ...deep, ...(d.slide || landing ? { slide: true } : {}), ...(d.swing ? { swing: true } : {}), ...(d.hand ? { hand: true } : {}), ...(d.dark ? { dark: true } : {}), ...(d.glass ? { glass: d.glass } : {}), ...(d.door ? { door: d.door } : {}), ...(d.keypad ? { keypad: true } : {}), ...(d.crest ? { crest: d.crest } : {}), ...(landing ? { lift: true } : {}), ...(d.whole ? { whole: true } : {}) });
  }
  return out;
}

// Where the street door is in the entry room `id`'s own frame, [u, v] (u to the right, v back from the front wall), for
// the room's `frame.door`: the client stands THE DOOR on the street edge, not the entry room's front wall. The two are
// the same place only when the door is in the middle of the front wall. The Embassy's is in its lobby's left wall,
// and the whole building stood seven metres out in the street. Null with no street door: the front wall stands there.
// A room with two ways out to the street (a boatshed's water door and its street door) stands you at the one onto the
// building's own facade.
export function streetDoorAt(plan, id) {
  const fronts = (plan.doors || []).filter((x) => x.kind === 'front' && x.from === id);
  const R = plan.rooms[id], d = fronts.find((x) => plan.facade && x.to === plan.facade) || fronts[0], s = d?.sides?.[id];
  if (!R || !s || !Number.isFinite(s.a) || !Number.isFinite(s.b)) return null;
  const c = (s.a + s.b) / 2;
  return s.wall === 'front' ? [c, 0] : s.wall === 'back' ? [c, R.d] : s.wall === 'left' ? [-R.w / 2, c] : [R.w / 2, c];
}

// Where room `toId` stands as seen from room `fromId`, as the `at`, `face` and `floor` of its spec. The
// Stage draws the room you're in at the origin facing 0, so the next room's walls, laid out by
// roomLayout with these, come out in the same frame as yours (docs/proposals/building-stage.md, step 4).
export function placeFrom(plan, fromId, toId) {
  const A = plan.rooms[fromId], B = plan.rooms[toId];
  if (!A || !B) return null;
  const f = A.face * Math.PI / 180, dx = B.at[0] - A.at[0], dz = B.at[1] - A.at[1];
  // a lift car is always at the level of the floor it's open on, whichever side you look from
  const lifted = plan.lifts?.[fromId] || plan.lifts?.[toId];
  // ⚠ THE STAGE'S FRAME IS THE PLAN'S IN A MIRROR. The plan is a map, x east and z north, bearings clockwise; the
  // Stage draws with roomLayout, whose right-hand wall is -x when it faces +z, so turned to face 0 east is -x there.
  // Turned without the mirror, every room next door was drawn on the wrong side: from the Solenne's thirtieth-floor
  // hall, 30-B (east, the text says) was through the west wall. So: turn, then mirror x, and the facing runs back.
  const x = dx * Math.cos(f) - dz * Math.sin(f), z = dx * Math.sin(f) + dz * Math.cos(f);
  return { at: [r2(-x), r2(z)], face: norm(A.face - B.face), floor: lifted ? 0 : r2(B.floor - A.floor) };
}

// A point on the plan, [x, z], in placed room R's own frame, [u, v], as onWalls measures it; with `dir`, a direction.
function toRoom(R, p, dir = false) {
  const f = R.face * Math.PI / 180, fv = [Math.sin(f), Math.cos(f)], rv = [Math.cos(f), -Math.sin(f)];
  const q = dir ? p : [p[0] - R.at[0], p[1] - R.at[1]];
  return [r2(q[0] * rv[0] + q[1] * rv[1]) + 0, r2(-(q[0] * fv[0] + q[1] * fv[1])) + 0];
}
// and back: a point (or with `dir` a direction) in room R's frame on the plan
function toPlan(R, [u, v], dir = false) {
  const f = R.face * Math.PI / 180, fv = [Math.sin(f), Math.cos(f)], rv = [Math.cos(f), -Math.sin(f)];
  const x = rv[0] * u - fv[0] * v, z = rv[1] * u - fv[1] * v;
  return dir ? [r2(x) + 0, r2(z) + 0] : [r2(R.at[0] + x), r2(R.at[1] + z)];
}

// Every ready building with more than one room to walk and a plan with no problems, keyed by each of its
// rooms: { b, plan }. A building whose plan has problems isn't joined up (the content gate fails it),
// and each of its rooms stays a Stage of its own. specOf(zone) is the room's Stage spec or null.
// A building of one room is planned too when that room places its own street door (`flags.room.street_door`
// or `flags.room.doors`), as a shop does: the plan puts the door in the wall the street is through, beside its
// window, and walking out of it is `move <dir>`. Without one, a lone room keeps a flat's door in the back corner.
const ownsDoor = (z) => !!(z?.flags?.room?.street_door || z?.flags?.room?.doors);
export function walkPlans({ zones, maps, specOf }) {
  const out = new Map(), Z = zones instanceof Map ? zones : new Map([...zones].map((z) => [z.id, z]));
  for (const b of buildingGraph({ zones: Z, maps, specOf }).values()) {
    if (b.readiness !== 'ready' || !b.walk.length || (b.walk.length < 2 && !ownsDoor(Z.get(b.entry)))) continue;
    const plan = buildingLayout(b, { zones, specOf });
    if (plan.problems.length) continue;
    const entry = { b, plan };
    for (const id of b.walk) out.set(id, entry);
  }
  return out;
}

// What a room's Stage gets from its building: its spec with its doorways (withDoorways), and the rooms one
// open doorway away, each with its own doorways and placed from this one, to be drawn as shells
// through them. The roomstage plugin's room_view and the Room Lab both build theirs here.
// specOf(zoneId) is a room's Stage spec; nameOf(zoneId) its name.
// `parked` is where a lift car stands when `zoneId` is one (roomOpenings); a car seen from one of its
// stops is open on that stop.
const FAR_THROUGH_M2 = 16;
export function buildingView(bld, zoneId, spec, { specOf, nameOf = () => '', parked = null }) {
  const own = withDoorways(spec, roomOpenings(bld.b, bld.plan, zoneId, parked)), neighbours = [];
  for (const o of own.openings) {
    // (a flight's other floor is drawn too: you see up the well, and down it)
    if ((o.kind !== 'door' && o.kind !== 'stair') || !bld.plan.rooms[o.to] || neighbours.some((n) => n.zone === o.to)) continue;
    const s = specOf(o.to), at = placeFrom(bld.plan, zoneId, o.to);
    if (!s || !at) continue;
    neighbours.push({ zone: o.to, name: nameOf(o.to), spec: { ...withDoorways(s, roomOpenings(bld.b, bld.plan, o.to, zoneId)), ...at } });
  }
  // and the room behind a window in an inside wall (room-layout.js `twoway` with `to`), as a shell: no doorway leads to it
  for (const q of own.twoway || []) {
    if (!q.to || !bld.plan.rooms[q.to] || neighbours.some((n) => n.zone === q.to)) continue;
    const s = specOf(q.to), at = placeFrom(bld.plan, zoneId, q.to);
    if (s && at) neighbours.push({ zone: q.to, name: nameOf(q.to), far: true, spec: { ...withDoorways(s, roomOpenings(bld.b, bld.plan, q.to)), ...at } });
  }
  // ⚠ THROUGH A HALL, THE ROOMS OFF IT TOO (`far`). A small room you only pass through (a flat's entry hall, 2.3 by
  // 5.4 m) showed its other doorways black until you crossed into it, and the room past it popped in at the line.
  // So the rooms one door past a small next room on the same floor come too, placed from here, and are drawn as
  // shells like any neighbour. They aren't sent ahead (aheadPayload) and no doorway of this room leads to them.
  for (const n of neighbours.slice()) {
    if (n.spec.floor || (n.spec.w || 0) * (n.spec.d || 0) > FAR_THROUGH_M2) continue;
    for (const o of n.spec.openings || []) {
      if (o.kind !== 'door' || o.to === zoneId || !bld.plan.rooms[o.to] || neighbours.some((x) => x.zone === o.to)) continue;
      const s = specOf(o.to), at = placeFrom(bld.plan, zoneId, o.to);
      if (!s || !at || at.floor) continue;
      neighbours.push({ zone: o.to, name: nameOf(o.to), far: true, spec: { ...withDoorways(s, roomOpenings(bld.b, bld.plan, o.to, n.zone)), ...at } });
    }
  }
  return { spec: own, building: { id: bld.b.id, name: bld.b.name, neighbours } };
}

export function buildingLayout(b, { zones, specOf }) {
  const Z = zones instanceof Map ? zones : new Map([...zones].map((z) => [z.id, z]));
  const rooms = {}, doors = [], problems = [], walk = new Set(b.walk || []);
  if (!walk.size) return { rooms, doors, problems };

  // a stair's place in a room's own frame, [u, v], from `flags.room.doors.up`/`down`, or null. A room with a flight
  // up (`flags.room.stair`) has it at the flight's top, so the room above stands with its `down` there
  // (`doors.down` as { <zone id>: [u, v] } where two flights come up through one floor, keyed by the room each is from)
  const stairOf = (id, dir, to) => {
    const st = dir === 'up' ? specOf(Z.get(id))?.stair : null;
    if (st) return flightOf(st, specOf(Z.get(id)).h).head;
    const q = Z.get(id)?.flags?.room?.doors?.[dir], v = q && typeof q === 'object' && !Array.isArray(q) ? q[to] : q; return Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? v : null;
  };
  // The flight between placed rooms `lower` and `upper`, on the plan: its bottom step's middle and the way it
  // climbs as [x, z], and its numbers (flightOf). Null when the room below has none. It has to stand in the room
  // below and its well in the floor of the room above, with floor past its top to step onto.
  const flightIn = (lower, upper) => {
    const st = specOf(Z.get(lower))?.stair;
    if (!st) return null;
    const A = rooms[lower], B = rooms[upper], g = flightOf(st, A.h), hw = g.w / 2 + STAIR.rail;
    const inside = (R, box) => box[0] >= -R.w / 2 - EPS && box[1] <= R.w / 2 + EPS && box[2] >= -EPS && box[3] <= R.d + EPS;
    if (!inside(A, flightBox(g, g.well0 ?? 0, g.len, -hw, hw))) problems.push({ kind: 'stair_off_room', zone: lower, to: upper });
    const fl = { ...g, foot: toPlan(A, g.foot), climb: toPlan(A, g.climb, true), head: toPlan(A, g.head), y: A.floor };
    const mine = { ...g, foot: toRoom(B, fl.foot), climb: toRoom(B, fl.climb, true) };
    if (!inside(B, flightBox(mine, (g.well0 ?? g.hole) - STAIR.rail, g.len + 0.6, -g.w / 2 - STAIR.gap, g.w / 2 + STAIR.gap))) problems.push({ kind: 'stair_off_floor', zone: upper, to: lower });
    return fl;
  };
  // a point in a placed room's own frame (u across, v back from the front wall) as [x, z] from its middle
  const fromMid = (face, d, [u, v]) => { const f = face * Math.PI / 180, fx = Math.sin(f), fz = Math.cos(f), rx = Math.cos(f), rz = -Math.sin(f); return [fx * (d / 2 - v) + rx * u, fz * (d / 2 - v) + rz * u]; };
  // `flags.room.street_door`: a glazed door in place of a plain one, of a kind in DOOR_KINDS (street-door.js):
  // 'sliding' an automatic pair, 'swing' a hinged pair that swings in as an old hotel's does, 'single' one hinged
  // leaf, 'revolving' four wings in a drum. A hinged one with `hand: true` stays shut from inside until you open it
  // (F at the doors), as a hotel's front doors do. A painted door or a grille is cut as an ordinary doorway.
  const streetDoorOf = (id) => glassDoorOf(Z.get(id)?.flags?.room?.street_door);
  // `flags.room.door_w`: { <dir>: metres }, a doorway wider than a door (a stadium's way through to its stands, up to
  // 4 m). The wider of the two rooms' says, so both sides cut the same opening
  // 'whole' there: no doorway at all, the two rooms open into each other along all the wall they share, floor to
  // ceiling, so they read as one space (a flat open to its own hall). Either room saying so is enough
  const wholeOf = (id, dir) => Z.get(id)?.flags?.room?.door_w?.[dir] === 'whole';
  // ⚠ A VOID ROOM'S DOORWAY IS DRAWN 2.4 M WIDE (gl/room-void.js DOOR_HW), its frame 2 m inside, so its walk is that
  // wide too: at the default 0.9 m the strip you could walk through was half a metre, and going on from the In
  // Between you caught on a jamb you couldn't see (David, 2026-12-05)
  const doorWOf = (id, dir) => { const f = Z.get(id)?.flags?.room, v = Number(f?.door_w?.[dir]); return Number.isFinite(v) ? Math.max(DOOR_W, Math.min(4, v)) : f?.void ? VOID_DOOR_W : DOOR_W; };
  const offOf = (id, dir) => { const v = Number(Z.get(id)?.flags?.room?.doors?.[dir]); return Number.isFinite(v) ? v : 0; };
  const ext = (R) => (R.face % 180 === 0 ? [R.w, R.d] : [R.d, R.w]);
  const mid = (R) => [(R.box[0] + R.box[1]) / 2, (R.box[4] + R.box[5]) / 2];
  // the compass side of a room a door leaves by
  const sideOf = (R, dir) => (dir === 'in' ? SIDE[norm(R.face + 180)] : dir === 'out' ? SIDE[norm(R.face)] : COMPASS[dir] ? dir : null);
  const backOf = (face) => SIDE[norm(face + 180)];
  // ⚠ A FLAT'S EN-SUITE IS BEHIND ITS BACK WALL (room-layout.js withAnnex), and the plan didn't know: a landing put
  // across that wall had the bath, the basin and the pan standing in it, and the penthouse's wrapped deck ran through
  // its lift. So a room with an en-suite is `deep` there: what's past a door in its back wall stands past the
  // en-suite, and the door opens on a short hall beside it (`deep` on the opening; room-layout.js hallOf).
  const deepOf = (id) => { const s = specOf(Z.get(id)); return s?.annex ? r2(WALL_T + s.annex.d) : 0; };
  // Where along its wall a door is, as `offOf` measures it: the authored offset, else, through the back wall of a
  // flat (a room with a studio plan or an en-suite), the flat's own front door, so a corridor meets that door and
  // not the en-suite beside it; else the middle.
  // A wall with two doors on it (two exits the same way, as a flat open to its landing and its hall) gives each its
  // own offset: 'doors[dir]' as { <zone id>: metres }, keyed by the room through it.
  const offAt = (id, face, dir, to) => {
    const v = Z.get(id)?.flags?.room?.doors?.[dir], own = Number(v && typeof v === 'object' && !Array.isArray(v) ? v[to] : v);
    if (Number.isFinite(own)) return own;
    const s = specOf(Z.get(id)), side = sideOf({ face }, dir);
    if (!s?.door || !(s.annex || s.plan) || !side || side !== backOf(face)) return 0;
    const u = (s.door[0] + s.door[1]) / 2, f = face * Math.PI / 180, r = [Math.cos(f), -Math.sin(f)];
    return r2(COMPASS[side][1] ? r[0] * u : r[1] * u);
  };
  // What a room covers past its own floor, for the overlap test: its en-suite and hall behind the back wall, and a
  // balcony in front, wrapped down the sides and (wrapped all round) the back. [x0, x1, z0, z1] in the plan.
  const footOf = (R, s) => {
    let u0 = -s.w / 2, u1 = s.w / 2, v0 = 0, v1 = s.d + R.deep;
    const B = s.balcony;
    if (B) {
      v0 = -WALL_T - B.d; u0 = Math.min(u0, B.u[0]); u1 = Math.max(u1, B.u[1]);
      if (B.wrap) v1 = Math.max(v1, B.sides ? B.wrap - WALL_T : B.wrap + B.d);
    }
    const f = R.face * Math.PI / 180, fv = [Math.sin(f), Math.cos(f)], rv = [Math.cos(f), -Math.sin(f)];
    const pts = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => [R.at[0] + rv[0] * u - fv[0] * v, R.at[1] + rv[1] * u - fv[1] * v]);
    return [Math.min(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[1]))].map(r2);
  };

  const make = (id, face, cx, cz, y) => {
    const s = specOf(Z.get(id));
    const R = { w: s.w, d: s.d, h: s.h, face, floor: r2(y) };
    const [ex, ez] = ext(R), f = face * Math.PI / 180;
    R.box = [cx - ex / 2, cx + ex / 2, y, y + s.h, cz - ez / 2, cz + ez / 2].map(r2);
    R.at = [r2(cx + Math.sin(f) * s.d / 2), r2(cz + Math.cos(f) * s.d / 2)];
    R.deep = deepOf(id);
    R.foot = footOf(R, s);
    if (s.stairwell) R.stairwell = s.stairwell;
    return R;
  };
  const faceFor = (id, from) => {
    const own = faceOf(Z.get(id));
    const face = own ?? from ?? 0;
    if (face % 90) { problems.push({ kind: 'skew', zone: id, face }); return null; }
    return face;
  };

  // where the opening is on a room's own walls: roomLayout's local(), then the wall it lies on
  const onWalls = (R, p, dw = DOOR_W) => {
    const f = R.face * Math.PI / 180, fv = [Math.sin(f), Math.cos(f)], rv = [Math.cos(f), -Math.sin(f)];
    const q = [p[0] - R.at[0], p[2] - R.at[1]], u = q[0] * rv[0] + q[1] * rv[1], v = -(q[0] * fv[0] + q[1] * fv[1]);
    const wall = Math.abs(v) < EPS ? 'front' : Math.abs(v - R.d) < EPS ? 'back' : u > 0 ? 'right' : 'left';
    const along = wall === 'front' || wall === 'back' ? u : v;
    return { wall, a: r2(along - dw / 2), b: r2(along + dw / 2) };
  };
  // the middle of an opening in room R's wall on `side`, `off` along it, and whether it fits
  const opening = (id, R, side, off, dw = DOOR_W) => {
    const [nx, nz] = COMPASS[side], [ex, ez] = ext(R), [cx, cz] = mid(R);
    const len = nz ? ex : ez;
    if (Math.abs(off) + dw / 2 > len / 2 - MARGIN + EPS) problems.push({ kind: 'door_off_wall', zone: id, side, off });
    return [r2(cx + nx * ex / 2 + (nz ? off : 0)), R.floor, r2(cz + nz * ez / 2 + (nx ? off : 0))];
  };

  // where room `to` stands when reached from placed room A by `dir`
  const across = (A, from, dir, to, face) => {
    const s = specOf(Z.get(to)), B = { w: s.w, d: s.d, h: s.h, face };
    const [ax, az] = mid(A);
    if (dir === 'up' || dir === 'down') {
      // stacked middle over middle, unless both rooms say where their stair is: then the stair's
      // head on one stands over its foot on the other
      // `flags.room.floor_m`: a room reached by a typed move (a lift the prose rides, not one the plan draws) can
      // say how high its floor is, in metres over the entry's, so it stands where its model's storey is. Only past
      // the next storey the way you went: it never pulls a room into the one it's reached from. Its
      // `doors.up`/`down` still say where the two line up across.
      const next = dir === 'up' ? A.floor + A.h : A.floor - s.h, fm = Number(Z.get(to)?.flags?.room?.floor_m);
      // the way back from a room that set its own height comes down to where the other room already stands
      const back = Number.isFinite(Number(Z.get(from)?.flags?.room?.floor_m)) && rooms[to] && (dir === 'up' ? rooms[to].floor >= next : rooms[to].floor <= next) ? rooms[to].floor : null;
      const y = back ?? (Number.isFinite(fm) && (dir === 'up' ? fm >= next : fm <= next) ? fm : next), mine = stairOf(from, dir, to), theirs = stairOf(to, OPPOSITE[dir], from);
      if (!mine && !theirs) return { cx: ax, cz: az, y };
      const [px, pz] = mine ? fromMid(A.face, A.d, mine) : [0, 0], [qx, qz] = theirs ? fromMid(face, B.d, theirs) : [0, 0];
      return { cx: r2(ax + px - qx), cz: r2(az + pz - qz), y };
    }
    const side = sideOf(A, dir);
    if (!side) return null;
    const [nx, nz] = COMPASS[side], [aex, aez] = ext(A), [bex, bez] = ext(B), shift = offAt(from, A.face, dir, to) - offAt(to, face, OPPOSITE[dir], from);
    // a door through a flat's back wall goes past its en-suite, on either side
    const gap = ROOM_GAP + (side === backOf(A.face) ? A.deep : 0) + (SIDE[norm(BEARING[side] + 180)] === backOf(face) ? deepOf(to) : 0);
    return { cx: ax + nx * ((aex + bex) / 2 + gap) + (nz ? shift : 0), cz: az + nz * ((aez + bez) / 2 + gap) + (nx ? shift : 0), y: A.floor };
  };

  const recorded = new Set();
  const record = (kind, from, dir, to, next = null) => {
    const key = [from, to].sort().join('|') + '|' + kind;
    if (to && recorded.has(key)) return;
    if (to) recorded.add(key);
    const A = rooms[from];
    if (dir === 'up' || dir === 'down') {
      const [mx, mz] = mid(A), st = stairOf(from, dir, to), [px, pz] = st ? fromMid(A.face, A.d, st) : [0, 0], cx = mx + px, cz = mz + pz;
      const at = [r2(cx), dir === 'up' ? r2(A.floor + A.h) : A.floor, r2(cz)];
      const sides = { [from]: { wall: dir === 'up' ? 'ceiling' : 'floor' } };
      if (rooms[to]) sides[to] = { wall: dir === 'up' ? 'floor' : 'ceiling' };
      const flight = kind === 'door' && rooms[to] ? (dir === 'up' ? flightIn(from, to) : flightIn(to, from)) : null;
      // (what each room is called, for the line on a stairs door's card: a room with no plan has no other way to say)
      // (into another building there's no room to stand here, so `to` is null and `next` is where it goes, as below)
      const there = to || next, names = !flight && (rooms[from]?.stairwell || rooms[to]?.stairwell) ? { [from]: placeName(Z.get(from)?.name), [there]: placeName(Z.get(there)?.name) } : null;
      doors.push({ kind: kind === 'door' ? 'stairs' : kind, from, dir, to, at, sides, ...(flight ? { flight } : {}), ...(!to && next && rooms[from]?.stairwell ? { next } : {}), ...(names ? { names } : {}) });
      return;
    }
    const side = sideOf(A, dir);
    if (!side) { problems.push({ kind: 'diagonal', zone: from, dir, to }); return; }
    // a street door can be a pair of automatic glass doors, as wide as it says (flags.room.street_door)
    const sd = kind === 'front' ? streetDoorOf(from) : null, dw = sd ? sd.w : kind === 'door' ? Math.max(doorWOf(from, dir), doorWOf(to, OPPOSITE[dir])) : kind === 'link' || (kind === 'front' && Number.isFinite(Number(Z.get(from)?.flags?.room?.door_w?.[dir]))) ? doorWOf(from, dir) : DOOR_W;   // (a street gate as wide as its room says: the impound lot's)
    const [nx, nz] = COMPASS[side], aDeep = side === backOf(A.face) ? A.deep : 0;
    if (kind === 'door' && rooms[to] && !aDeep && (wholeOf(from, dir) || wholeOf(to, OPPOSITE[dir]))) {
      // the stretch of wall the two rooms share, along the axis the wall runs
      const B = rooms[to], bSide = SIDE[norm(BEARING[side] + 180)], k = nz ? 0 : 4;
      const lo = Math.max(A.box[k], B.box[k]), hi = Math.min(A.box[k + 1], B.box[k + 1]), dw = r2(hi - lo - 0.04);
      if (dw >= DOOR_W && !(bSide === backOf(B.face) && B.deep)) {
        const w = opening(from, A, side, 0, 0), m =   // (no width: it's as wide as the wall, so there's no door to fit)
           r2((lo + hi) / 2), wallAt = nz ? [m, w[1], w[2]] : [w[0], w[1], m];
        const g = ROOM_GAP, sides = { [from]: { ...onWalls(A, wallAt, dw), whole: true }, [to]: { ...onWalls(B, [wallAt[0] + nx * g, wallAt[1], wallAt[2] + nz * g], dw), whole: true } };
        doors.push({ kind, from, dir, to, at: wallAt, sides, whole: true });
        return;
      }
    }
    // on the room's own wall, and (through a flat's back wall) out past its en-suite at the end of its hall
    const wallAt = opening(from, A, side, offAt(from, A.face, dir, to), dw), at = [r2(wallAt[0] + nx * aDeep), wallAt[1], r2(wallAt[2] + nz * aDeep)];
    const sides = { [from]: { ...onWalls(A, wallAt, dw), ...(aDeep ? { deep: aDeep } : {}) } };
    if (rooms[to] && kind === 'door') {
      // the same opening on the far room's own wall, across the gap and the far room's own hall
      const B = rooms[to], bSide = SIDE[norm(BEARING[side] + 180)], bDeep = bSide === backOf(B.face) ? B.deep : 0, g = ROOM_GAP + bDeep;
      opening(to, B, bSide, offAt(to, B.face, OPPOSITE[dir], from), dw);
      sides[to] = { ...onWalls(B, [at[0] + nx * g, at[1], at[2] + nz * g], dw), ...(bDeep ? { deep: bDeep } : {}) };
    }
    doors.push({ kind, from, dir, to, at, sides, ...(next ? { next } : {}), ...(sd ? { slide: true } : {}), ...(sd?.swing ? { swing: true } : {}), ...(sd?.hand ? { hand: true } : {}), ...(sd?.dark ? { dark: true } : {}), ...(sd?.glass ? { glass: sd.glass } : {}), ...(sd && sd.kind !== 'sliding' && sd.kind !== 'swing' ? { door: sd.kind } : {}), ...(sd?.keypad ? { keypad: true } : {}), ...(sd?.crest ? { crest: sd.crest } : {}) });
  };

  const entry = b.entry, f0 = faceFor(entry, null);
  if (f0 === null) return { rooms, doors, problems };
  rooms[entry] = make(entry, f0, 0, 0, 0);
  const byFrom = new Map();
  for (const d of b.doors) { if (!byFrom.has(d.from)) byFrom.set(d.from, []); byFrom.get(d.from).push(d); }
  for (const list of byFrom.values()) list.sort((x, y) => (x.dir < y.dir ? -1 : x.dir > y.dir ? 1 : x.to < y.to ? -1 : 1));
  const grow = (queue) => { while (queue.length) {
    const id = queue.shift(), A = rooms[id];
    for (const d of byFrom.get(id) || []) {
      if (d.kind === 'lift' || d.kind === 'bent') continue;
      if (!walk.has(d.to)) { record('shut', id, d.dir, d.to); continue; }
      const face = rooms[d.to]?.face ?? faceFor(d.to, A.face);
      if (face === null) continue;
      const p = across(A, id, d.dir, d.to, face);
      if (!p) { problems.push({ kind: 'diagonal', zone: id, dir: d.dir, to: d.to }); continue; }
      if (rooms[d.to]) {
        const B = rooms[d.to], [bx, bz] = mid(B);
        if (Math.abs(bx - p.cx) > EPS || Math.abs(bz - p.cz) > EPS || Math.abs(B.floor - p.y) > EPS) problems.push({ kind: 'mismatch', zone: id, dir: d.dir, to: d.to });
        else record('door', id, d.dir, d.to);
        continue;
      }
      rooms[d.to] = make(d.to, face, p.cx, p.cz, p.y);
      queue.push(d.to);
      record('door', id, d.dir, d.to);
    }
  } };
  grow([entry]);

  // Lift cars, built bottom to top. A car is placed once, where the ground floor's doors reach it. Each
  // of its stops (flags.elevator_floors, lowest first) whose landing comes back by a plain `in` stands
  // across the car's wall at its own height: LIFT_STOREY a floor, and never lower than the top of
  // everything already placed, so a double-height room can't run into the floor above. Then that
  // floor's own doors are walked as the ground floor's were. The landing's back wall faces the car, so
  // the landing's `face` is also the side of the car its doors open on.
  const lifts = {};
  for (const C of Object.keys(rooms).sort()) {
    const car = Z.get(C);
    if (!car?.flags?.elevator || !Array.isArray(car.flags.elevator_floors)) continue;
    const backIn = (id) => { const t = exitTargets(Z.get(id)?.exits, 'in'); return t.length === 1 && t[0] === C; };
    const stops = car.flags.elevator_floors
      .filter((f) => f && walk.has(f.zone) && !rooms[f.zone] && Number.isFinite(Number(f.n)) && backIn(f.zone))
      .map((f) => ({ n: Number(f.n), zone: f.zone, label: f.label || Z.get(f.zone)?.name || f.zone }))
      .sort((a, b) => a.n - b.n);
    if (!stops.length) continue;
    const K = rooms[C], placed = [];
    for (const st of stops) {
      // ⚠ A ROOF DECK (`flags.room.open`) STANDS ON THE ROOF, not in the plane of the ceiling under it: there its
      //    floor fought that ceiling, and the room below's slab stood up through the deck. `flags.room.slab` is how
      //    thick the roof is in the model (Higher Purchase's Sky Pad, 0.54 m); 0.2 is the slab room-mesh.js lays.
      const top = Math.max(...Object.values(rooms).map((R) => R.box[3]));
      const land = Z.get(st.zone)?.flags?.room, slab = land?.open ? (Number(land.slab) || 0.2) : 0;
      // A landing can say its own height (`flags.room.floor_m`, as a room up a typed move does): the parking garages'
      // decks are 2.2 m apart, so floor 6 by its number stood 7 m over the roof. Never into what's under it.
      const own = land?.floor_m == null ? NaN : Number(land.floor_m);
      const y = r2(Math.max(Number.isFinite(own) ? own : (st.n - 1) * LIFT_STOREY, top + slab));
      const face = faceFor(st.zone, K.face);
      if (face === null) continue;
      const side = SIDE[norm(face)], s = specOf(Z.get(st.zone));
      const [nx, nz] = COMPASS[side], [aex, aez] = ext(K), [bex, bez] = ext({ face, w: s.w, d: s.d }), [ax, az] = mid(K), off = -offOf(st.zone, 'in');
      rooms[st.zone] = make(st.zone, face, ax + nx * ((aex + bex) / 2 + ROOM_GAP) + (nz ? off : 0), az + nz * ((aez + bez) / 2 + ROOM_GAP) + (nx ? off : 0), y);
      // the car's doors at this floor, on the car's own walls and on the landing's
      const Kv = { ...K, floor: y }, at = opening(C, Kv, side, 0);
      opening(st.zone, rooms[st.zone], SIDE[norm(BEARING[side] + 180)], offOf(st.zone, 'in'));
      doors.push({ kind: 'lift', from: st.zone, dir: 'in', to: C, at: [at[0], y, at[2]], sides: { [C]: onWalls(Kv, at), [st.zone]: onWalls(rooms[st.zone], [at[0] + nx * ROOM_GAP, y, at[2] + nz * ROOM_GAP]) }, stop: st.n });
      placed.push({ ...st, y });
      grow([st.zone]);
    }
    lifts[C] = { ground: exitTargets(car.exits, 'out')[0] || null, stops: placed };
  }
  // a street door names the facade it opens onto, so the Stage can stand you in it coming back in
  // A HIDDEN ROOM (`flags.room.behind`: { room, at }): one no door reaches, standing flush against the back wall of a
  // placed room `room`, `at` metres along it from its middle (to the host's right, as its u runs), facing the way the
  // host faces, so its front wall is the host's back wall. It's reached however the text reaches it (the Echelon's
  // boudoir, by the suite's mirrored wardrobe), and no doorway is cut either side, so nothing in the host gives it
  // away. Across a host's en-suite band it stands beside the en-suite, never past it: `behind_annex` if they meet.
  for (const r of b.rooms || []) {
    const id = r.id, bh = Z.get(id)?.flags?.room?.behind, A = bh && rooms[bh.room];
    if (!A || rooms[id] || !r.spec) continue;
    const s = specOf(Z.get(id)), side = backOf(A.face), [nx, nz] = COMPASS[side], [ax, az] = mid(A);
    const [aex, aez] = ext(A), [bex, bez] = ext({ w: s.w, d: s.d, face: A.face }), f = A.face * Math.PI / 180, rv = [Math.cos(f), -Math.sin(f)];
    const off = Number(bh.at) || 0, half = (nz ? aez + bez : aex + bex) / 2 + ROOM_GAP;
    const R = make(id, A.face, r2(ax + nx * half + rv[0] * off), r2(az + nz * half + rv[1] * off), A.floor);
    R.behind = bh.room; R.foot = [R.box[0], R.box[1], R.box[4], R.box[5]];
    rooms[id] = R;
    const an = specOf(Z.get(bh.room))?.annex;
    if (an && Math.min(an.u[1], off + s.w / 2) - Math.max(an.u[0], off - s.w / 2) > -ROOM_GAP + EPS) problems.push({ kind: 'behind_annex', zone: id, to: bh.room });
    if (Math.abs(off) + s.w / 2 > A.w / 2 + EPS) problems.push({ kind: 'behind_off_wall', zone: id, to: bh.room });
  }
  for (const f of b.front) if (rooms[f.from]) record('front', f.from, f.dir, f.to || null);
  // a way into another building: nothing is drawn through it (`to` stays null), and `next` is the room it goes to, as wide
  // as either side says, so it can be walked where the room has a door on the wall for it (room-layout.js linkDoorsOf)
  for (const l of b.links) if (rooms[l.from]) record('link', l.from, l.dir, null, l.to);

  // two rooms overlap when what they cover does: the floor, and the en-suite, hall and balcony past it (footOf)
  const ids = Object.keys(rooms).sort();
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const P = rooms[ids[i]], Q = rooms[ids[j]];
    // a hidden room stands in its host's en-suite band by design; behind_annex checks it against the en-suite itself
    if (P.behind === ids[j] || Q.behind === ids[i]) continue;
    const p = P.foot || [P.box[0], P.box[1], P.box[4], P.box[5]], q = Q.foot || [Q.box[0], Q.box[1], Q.box[4], Q.box[5]];
    const o = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);
    if (o(p[0], p[1], q[0], q[1]) > EPS && o(P.box[2], P.box[3], Q.box[2], Q.box[3]) > EPS && o(p[2], p[3], q[2], q[3]) > EPS) problems.push({ kind: 'overlap', zone: ids[i], to: ids[j] });
  }
  return { rooms, doors, problems, lifts, facade: b.facade || null };
}
