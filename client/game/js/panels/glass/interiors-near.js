import { doorwaysOf, stairsOf, wellBoxes, wellOf } from '../../../../shared/room-layout.js';
import { messageSeenAt, roomSealed } from '../../../../shared/self-look.js';
import { balconyPane } from '../gl/room-sun.js';
// WHICH ROOMS ARE IN THE WORLD THIS FRAME, AND HOW MUCH OF EACH (docs/proposals/one-world-interiors.md).
//
// gl/interiors.js draws rooms in GLASS's own scene. This picks them: a room near the eye gets its whole mesh (lod 0),
// one a few tiles off a lit box (lod 1), and anything further nothing, since the building's own model stands for it.
// Nothing loads for a room you're nowhere near, and a room that drops out is let go by the layer a few seconds on.
//
// ⚠ PURE. No GL, no DOM: a list in, a list out, so the gate (scripts/client/interiors-smoke.mjs) can run it in node.
// ⚠ DISTANCE IS TO THE ROOM'S BOX, NOT ITS ORIGIN. A deep hall's far end is a long way from its front wall, and
// standing at that end you're in it.

export const INTERIOR_TUNE = {
  near: 0.9,     // tiles: inside this, the room's whole mesh
  mid: 3.5,      // tiles: inside this, its lit box
  max: 24,       // the most rooms drawn at all, nearest first
  maxNear: 8,    // the most whole rooms
  budget: 1,     // whole rooms built and uploaded a frame
  warm: 2.6,     // tiles: inside this a boxed room's mesh is asked of the worker ahead, so it's whole before you reach it
  warmMax: 3,    // the most rooms asked ahead a frame, nearest first
};

// WHY ONE-WORLD WON'T TAKE A ROOM YET, or null when it will (freelook-view.js oneWorldRoom, with ONE_WORLD.entry).
// Each reason is something only the Room Stage draws or works today; the conversion (one-world-interiors.md, "The
// conversion") moves them over one at a time and takes the reason out here. `inBuilding(zone)` says whether a zone is
// one of this building's drawn rooms: a front opening into another of them isn't the street door.
// scripts/client/oneworld-coverage.mjs counts every room in content/ by these reasons.
// A room at a rink is walked in GLASS only with this on (freelook-view.js owRinkTick draws the ice through its openings);
// off, it's the Stage's. On since 2026-11-23, when the Stands and Rinkside at Golden Goose Gardens were walked in GLASS
// and the ice, the boards, the crowd and the players showed through their openings.
export const RINK_IN_GLASS = { on: true };
export function oneWorldBlocker(L, inBuilding = () => false) {
  const sp = L?.spec || {}, ops = sp.openings || [];
  // the lift car itself: its doors, its panel and the ride are the Stage's (room-lift.js). A landing with lift doors
  // is walked in GLASS, and stepping into the doors sends the move that puts you in the car (phase E).
  // (a lift car isn't a reason either since phase E: it comes once for each landing, open onto it, and GLASS takes the
  // copy where the car is, its floor buttons on the card; freelook-view.js liftCopy)
  if (sp.rink && !RINK_IN_GLASS.on) return 'rink';
  // A balcony and a roof deck aren't reasons (phase E): the room's mesh draws the deck and its rail (gl/room-mesh.js
  // drawBalcony; a roof deck has no ceiling), the walk takes the deck as floor (room-layout.js rects), and what's past
  // the rail is GLASS's own city and sky, which the Stage could only paint.
  const placed = L?.placed || [];
  // A cooker or a lab isn't a reason (phase F): the kitchen opens over the street view of a room walked in GLASS as it
  // does over the Stage (kitchen-stage.js glassHost), and the bench's HUD is a floating panel.
  // A shop counter or a vending machine isn't a reason: a counter's Shop sends `shop <counter>` and commerce's panel
  // opens over GLASS as over the Stage, and a machine's flavours and plug are typed verbs on GLASS's card
  // (room-acts.js vendorActs). Its front isn't drawn pressing and sliding in GLASS yet (room-vendor.js).
  if (!ops.some((o) => o.dir && o.kind === 'front' && !inBuilding(o.to))) return 'not-entry';
  return null;
}

// Whether two rooms (room-interiors.js entries) are on one storey. ⚠ NOT `L.floor`: that's the room's own floor offset
// in its frame and is 0 for nearly every room, so comparing it took the whole building as one storey and let a step in
// the lobby land in a flat overhead. The storey is the height the matrix stands the room at (frame.floor, roomToGlass).
const STOREY_EPS = 0.01;   // tiles, about 18 cm: storeys are metres apart
const BELOW_FLOOR = 0.003;   // tiles, about 5 cm: a room whose top is no higher than this over your floor is below you (interiorsFrame)
export const sameStorey = (a, b) => !!a?.M && !!b?.M && Math.abs(a.M[14] - b.M[14]) < STOREY_EPS;

// Whether one-world takes a room when its `room_view` comes (freelook-view.js oneWorldRoom, ONE_WORLD.entry, the
// desktop default). `inside` is where you're walking in GLASS ({ gx, gy, room }) or null. An entry room with nothing
// only the Stage does is taken from the street; any other room of the building is taken only from inside it in
// GLASS, on any storey (phase E), since then there's somewhere in GLASS to stand you (freelook-view.js owArrive).
// A phone is taken like a PC (2026-12-06; `phone` stays for callers, unused). `fromLift` is the lift car the Stage has just ridden you in: a landing whose doors
// lead to it is taken too, and you're stood outside them.
// `arrive` is a room asked for in the world (`room world`: a login, or the room button), not walked to: any room of a
// building on a ready walk is taken then, and owArrive stands you just inside its way in. Before this a login in an
// upstairs flat opened the Stage, since you hadn't walked there in GLASS.
export function oneWorldTakes(room, inside, inBuilding, phone = false, { fromLift = null, arrive = false } = {}) {
  if (!room) return false;
  const why = oneWorldBlocker(room.L, inBuilding);
  if (why === 'not-entry' && arrive) return true;
  if (why === 'not-entry' && fromLift && (room.L.spec?.openings || []).some((o) => o.lift && o.to === fromLift)) return true;
  // A roof deck open to the sky (spec.open, the Solenne's Sky Pad) is taken however you got there: on the Stage its
  // sky was the six painted faces, a picture of the world, and in GLASS it's the world, as a balcony's is (2026-11-22).
  if (why === 'not-entry' && room.L.spec?.open) return true;
  // A vessel's room (the Echelon's, room-interiors.js placeOnVessel) is taken however you got there too: she has no
  // street to walk in from, so you're in her by the gangway, a helicopter or the room button, and every room of her is
  // drawn on her hull (docs/proposals/echelon-decks.md)
  if (why === 'not-entry' && room.vessel) return true;
  // A room with no shell (spec.void: the intro's In Between, Lattice, Broadcast and Collapse) is taken however you got
  // there too: it has no street, only the next cube the attendant opens, and gl/room-void.js draws it in GLASS
  if (why === 'not-entry' && room.L.spec?.void) return true;
  // any other room of the building you're walking in GLASS, on any storey: a doorway or a flight took you there, or a
  // typed `up` or `down` where the plan has no stair (the Meridian's, the Echelon's), and the view stands you in it
  if (why === 'not-entry') return !!inside && inside.gx === room.gx && inside.gy === room.gy;
  return !why;
}

// THE TUNE FOR THIS FRAME. `q` is windshield.js's frame governor (1 = the PC keeps up, down to 0 as it falls
// behind); `phone` is GL_TIER's. A weak machine spends what it has on the room you're in and its people, the point
// of being inside, not on lit boxes of the neighbours: the reach and the counts shrink with `q`, and inside a
// building (`home`, its "gx,gy") nothing else is drawn whole at all.
const INTERIOR_LOW = { mid: 1.5, max: 6, maxNear: 2 };
const HOME_NEAR = 8;   // whole rooms of the building you're inside, at the least (interiorTuneFor)
// `here`: the room you're in and the rooms a doorway or a flight joins to it (freelook-view.js interiorHere). They're
// always whole and come before the cap, so the floor up the stairs is built while you're still below it: past the cap
// it was left out (interiorsFrame) and the city showed through the stairwell and under your feet as you went up.
export function interiorTuneFor(q = 1, phone = false, home = null, here = null) {
  const t = phone ? 0 : Math.max(0, Math.min(1, q));
  const at = (k) => INTERIOR_LOW[k] + (INTERIOR_TUNE[k] - INTERIOR_LOW[k]) * t;
  if (t >= 1 && !home && !here?.size) return INTERIOR_TUNE;
  // inside, your own building's rooms stay whole however the frame is doing (HOME_NEAR): they're the doorways and the
  // stairwell you look through, and a box in their place is a lid over the stairs (interiorsFrame). Other buildings'
  // rooms are what a weak frame gives up (homeOnly).
  return { ...INTERIOR_TUNE, mid: at('mid'), max: Math.round(at('max')), maxNear: home ? Math.max(HOME_NEAR, Math.round(at('maxNear'))) : Math.round(at('maxNear')), home,
    // inside, a weak machine draws only your building's rooms
    homeOnly: !!home && t < 1, here: here?.size ? here : null };
}

// The rooms a room opens into by a doorway or a flight, by key (freelook-view.js interiorHere, windshield.js). A lift
// car comes once for each landing it stops at (plugins/roomstage, keyed car@landing), so a landing's lift door is the
// copy parked at it: keyed by the car's zone alone it matched no room, and the car outside a landing was never built ahead.
export function joinedKeys(room) {
  const out = [];
  for (const o of room?.L?.spec?.openings || []) {
    if (!o.to || (o.kind !== 'stair' && o.kind !== 'door')) continue;
    out.push(o.lift && room.zone ? o.to + '@' + room.zone : o.to);
  }
  return out;
}
// WALKING UP TO A STREET DOOR (2026-12-22): the entry room behind a door in view is wanted whole (windshield.js), and
// within `ENTRY_JOIN` tiles of it so are the rooms it opens into. Wanted only once you were in, the Solenne's gym, its
// lift car and its stairs came in a room a frame after you'd stepped into the lobby, seen through its doorways.
export const ENTRY_JOIN = 0.6;
export function entryJoined(entries, rooms, eye, reach = ENTRY_JOIN) {
  let out = null;
  for (const r of entries) {
    const b = r.box;
    if (!b) continue;
    const d = Math.hypot(Math.max(b[0] - eye[0], 0, eye[0] - b[2]), Math.max(b[1] - eye[1], 0, eye[1] - b[3]));
    if (d > reach) continue;
    for (const k of joinedKeys(r)) if (rooms.some((x) => x.key === k && x.gx === r.gx && x.gy === r.gy)) (out ||= []).push(k);
  }
  return out;
}

// `rooms`: [{ key, gx, gy, M, box: [x0, y0, x1, y1, z0, z1] (its bounds in absolute tiles), parts(lod) }].
// `eye`: [x, y, z] in absolute tiles. Returns [{ room, lod, dist }], nearest first.
// ⚠ INSIDE, YOUR OWN STOREY COMES FIRST. The rooms over and under you are nearer than the end of your own hall, and by
// distance alone they took the caps' places (Tunstall Buildings' halls, 2026-12-27).
const JUST_OVER = 0.25;   // tiles, about 4.5 m: the room at the top of the flight you're at
const offStorey = (b, z) => (z < b[4] || z > b[5] ? 1 : 0);
export function pickInteriors(rooms, eye, tune = INTERIOR_TUNE) {
  const out = [];
  for (const room of rooms || []) {
    const b = room.box;
    if (!b) continue;
    const dx = Math.max(b[0] - eye[0], 0, eye[0] - b[2]), dy = Math.max(b[1] - eye[1], 0, eye[1] - b[3]);
    const dz = Math.max(b[4] - eye[2], 0, eye[2] - b[5]);
    const dist = Math.hypot(dx, dy, dz);
    const mine = !tune.home || room.gx + ',' + room.gy === tune.home, pri = !!tune.here?.has(room.key);
    if (!mine && tune.homeOnly && !pri) continue;
    // your own building's rooms are always in reach (you can see down its hall); another's, only near
    if (dist > tune.mid && !(tune.home && mine)) continue;
    out.push({ room, dist, lod: pri || (dist <= tune.near && mine) ? 0 : 1, mine, pri, off: tune.home ? offStorey(b, eye[2]) : 0 });
  }
  // the rooms joined to yours, then yours, then nearest, so the caps fall on the neighbours
  out.sort((a, b) => (b.pri - a.pri) || (b.mine - a.mine) || a.off - b.off || a.dist - b.dist);
  let whole = 0;
  for (const p of out) if (p.lod === 0 && !p.pri && ++whole > tune.maxNear) p.lod = 1;
  // ⚠ AND INSIDE, THE CAP ON ROOMS NEVER TAKES ONE JOINED TO YOURS ON YOUR STOREY, or just over or under you up a flight.
  // On a slow frame, and on a phone, it's six rooms, which is fewer than one hall opens into: the far end of the hall went,
  // walls, doors and all (2026-12-27). There are nine on a storey at the most.
  return out.filter((p, i) => i < tune.max || (tune.home && p.pri && (!p.off || p.dist < JUST_OVER)));
}

// WHOSE DOORS ARE DRAWN (freelook-view.js owLockJobs), in the order they matter: the rooms joined to yours (`here`), your
// own storey, then the nearest. `rooms` are the ones with doors. Each comes back { room, dist, card }: `card` for the
// first `cards` of them within reach, whose holograms hang by their doors and whose leaves move, and the rest as
// their doors stand and nothing more.
// ⚠ EVERY ROOM GLASS DRAWS WHOLE IS IN IT, WHATEVER THE COUNT. Only the ten nearest had doors once, the floors over and
// under you among them, so from one end of a hall the doors at the other were empty holes until you walked up
// (2026-12-27). The gate is scripts/client/door-sight.mjs, which looks from every room of every building.
// (`held(key)`: one that has its cards already, which it keeps a little further out)
export const DOOR_CARDS = { max: 10, in: 1.6, out: 2 };
const DOOR_WHOLE = INTERIOR_TUNE.near + 0.15, DOOR_ENTRY = 2;   // tiles: a little past where a room is drawn whole; and an entry room, seen through its street door from 1.8 (glass/street-doors.js DOOR_ROOM_FAR)
export function pickDoorRooms(rooms, eye, { here = null, inside = false, held = () => false } = {}) {
  const out = [];
  for (const room of rooms || []) {
    const b = room.box;
    if (!b) continue;
    const dist = Math.hypot(Math.max(b[0] - eye[0], 0, eye[0] - b[2]), Math.max(b[1] - eye[1], 0, eye[1] - b[3]), Math.max(b[4] - eye[2], 0, eye[2] - b[5]));
    const pri = !!here?.has(room.key), near = dist < (held(room.key) ? DOOR_CARDS.out : DOOR_CARDS.in);
    const entry = !inside && dist < DOOR_ENTRY && (room.L?.spec?.openings || []).some((o) => o.kind === 'front');
    if (pri || near || entry) out.push({ room, dist, pri, near, off: offStorey(b, eye[2]), whole: pri || entry || dist < DOOR_WHOLE });
  }
  out.sort((a, b) => (b.pri - a.pri) || a.off - b.off || a.dist - b.dist);
  let n = 0;
  for (const p of out) p.card = p.near && n < DOOR_CARDS.max && !!++n;
  return out.filter((p) => p.card || p.whole);
}

// The box a room takes up in absolute tiles, from its matrix (room-view.js roomToGlass) and layout, for pickInteriors.
export function roomBounds(L, M, gx, gy) {
  const xs = [], ys = [], zs = [];
  // ⚠ THE BALCONY IS PART OF THE ROOM. Held to the walls, the box went off screen while you stood on the deck looking
  // out, the room was culled, and the deck and its rail went with it (Residence 24, 2026-12-07). Out past the front
  // wall by the deck's depth, along its run, and round the sides and back where it wraps.
  const B = L.spec?.balcony, out = B ? 0.14 + (B.d || 0) + 0.1 : 0;
  const u0 = Math.min(-L.w / 2, B ? (B.u?.[0] ?? 0) - (B.wrap ? 0 : 0.1) : 0), u1 = Math.max(L.w / 2, B ? (B.u?.[1] ?? 0) + (B.wrap ? 0 : 0.1) : 0);
  let v1 = B?.wrap ? Math.max(L.d, B.wrap + (B.sides ? 0 : B.d || 0) + 0.1) : L.d;
  // ⚠ AND SO IS THE EN-SUITE (spec.annex, room-layout.js annexFrame): it's built into this room's mesh past the back
  // wall. Held to the main room, the box went off screen while you stood in the bathroom facing away from the bedroom,
  // and the bathroom was culled with it (Solenne flat B, 2026-12-18).
  const A = L.spec?.annex;
  let U0 = u0, U1 = u1, top = L.h;
  if (A && Array.isArray(A.u)) {
    U0 = Math.min(U0, A.u[0] - 0.3); U1 = Math.max(U1, A.u[1] + 0.3);
    v1 = Math.max(v1, L.d + 0.3 + (Number(A.d) || 0) + 0.3);
    if (Number(A.h) > top) top = Number(A.h);
  }
  for (const u of [U0, U1]) for (const v of [-out, v1]) for (const y of [0, top]) {
    const p = L.world(u, v, y), x = M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12];
    const yy = M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], z = M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14];
    xs.push(x + gx); ys.push(yy + gy); zs.push(z);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), Math.min(...zs), Math.max(...zs)];
}

// What the layer is handed: each pick as { key (per lod, so the box and the mesh are held apart), M about the map
// window's centre (ox, oy absolute), parts, lamp }.
// A room near enough to be whole whose mesh isn't built yet (room-interiors.js `meshReady`, which asks for it) is its
// box until it is, so coming near a building never builds a room on the frame. ⚠ Not from inside its own building
// (`inside`): there the box is a flat grey slab standing across the room you're in or the doorway you look through,
// so the room is left out until its mesh is back, a frame or two later. The same for a room of it past the cap on whole
// rooms (pickInteriors `maxNear`, as low as 2 when the frame governor is down): its box was a lid at floor height over
// the room below, flickering against the floor and shut over the stairwell from a few metres off (Golden Goose
// Gardens' Stands over Rinkside, 2026-11-23).
// `floorZ` (GLASS tiles, the floor of the room you're in): a room wholly below it has its ceiling cut off too (`top` under it), since
// it's only ever seen from above, through a stairwell. Its ceiling sits a hair under the floor over it, and from a few
// metres off the depth buffer can't tell them apart: Rinkside's came up through the Stands' floor in patches.
// a room kept out of sight altogether till a message lets you on to it (spec.hidden_until, its type): the In Between's
// next cube isn't there at all till the attendant sends you on (plugins/prologue onward)
// and one sealed behind you once you've gone on through its doorway (self-look.js sealRoom)
const roomShown = (room) => { const u = room.L?.spec?.hidden_until; return (!u || messageSeenAt(u) != null) && !roomSealed(room.key); };
// BUILT AHEAD (one-world mission, 2026-12-05): a room's worker mesh is about 200 ms cold, and asked only at `near` the
// doorway showed its baked picture, then its box, as you walked up. A boxed room inside `warm` is asked for too, at most
// `warmMax` a frame and only while no whole room is waiting, so the ones you're in or at never queue behind it.
function warmAhead(picks) {
  if (!(INTERIOR_TUNE.warmMax > 0)) return;
  for (const p of picks) if (p.lod === 0 && p.room.meshReady && !p.room.meshReady()) return;
  let n = 0;
  for (const p of picks) {
    if (n >= INTERIOR_TUNE.warmMax) break;
    if (p.lod !== 1 || !(p.dist <= INTERIOR_TUNE.warm) || !p.room.meshReady || !roomShown(p.room)) continue;
    if (!p.room.meshReady(true)) n++;
  }
}
// ⚠ A ROOM BIGGER THAN ITS BUILDING IS NEVER DRAWN ON ITS OWN FROM OUTSIDE. From the street a room is drawn as its flat box
// and the building's model hides it, which only holds while it's inside the model. Buzzard Field's hangar bay is 26 by 24 m
// in a building one tile wide, so a plain brown block 15 m long stood in the yard beside it and came and went at `mid`
// (David, 2026-12-29); the depots' bunkrooms, the marina and the airport's halls stick out as well. Such a room is `shut`: gl/
// interiors.js draws it through its doorway and its panes only.
// `foot(gx, gy)`: the building's tiles as { x0, y0, x1, y1 (outer edges, absolute tiles), bay }, or null when the window
// hasn't got it. A depot's shed (`bay`) keeps the room behind its roller door, which you see in through.
const POKE = 0.06;   // tiles, about a metre
export function sticksOut(room, foot) {
  const b = room.box, sp = room.L?.spec;
  if (!b || !foot || room.vessel || room.place || sp?.open || sp?.balcony) return false;
  const f = foot(room.gx, room.gy);
  if (!f || (f.bay && (sp?.openings || []).some((o) => o.kind === 'front'))) return false;
  return b[5] > 0 && (b[0] < f.x0 - POKE || b[1] < f.y0 - POKE || b[2] > f.x1 + POKE || b[3] > f.y1 + POKE);
}
export function interiorsFrame(picks, ox, oy, { inside = false, floorZ = null, foot = null } = {}) {
  warmAhead(picks);
  // ⚠ SENT AHEAD, AND A BOX WHILE IT GOES UP (gl/interiors.js sync, INTERIOR_LIGHT.upMB, 2026-12-12). A whole room's
  // mesh went to the GPU in one call the frame you came within `near`, up to 10 MB, which waited on the GPU process
  // for up to 393 ms. Now the layer sends it in slices, and a whole-room entry carries `asBox`: the same room as its
  // box, which the layer draws until the last slice is in. Not inside your own building, where a box is a slab across
  // the room (the rule above), so there it's left out meanwhile, as when its mesh isn't built. A boxed room inside
  // `warm` whose mesh the worker has built carries `ahead`: its whole room's key and parts, which the layer starts sending early.
  const entryOf = (room, lod) => {
    const M = room.M.slice(); M[12] += room.gx - ox; M[13] += room.gy - oy;
    // `tile` ties a room to its building's street door (gl/interiors.js drawPortals); `still` is the picture its
    // walls are painted with seen through that door (lobby-still.js), once there is one
    // (`rid`: the room itself, whatever its mesh, for gl/interiors.js to keep its last whole copy drawn while a new one goes up)
    // (`at` and `zone`: which room it is, box or whole, and `links` the rooms its openings lead to, for roomsReached)
    return { key: room.key + (!lod && room.meshTag ? room.meshTag() : '') + (lod ? '#box' : '#mesh'), rid: lod ? null : room.key, at: room.key, zone: room.zone, links: room.links, M, lod, lamp: room.lamp || (room.dusk && !lod ? [0, 0, 0] : null), lampLevel: room.lampLevel ?? 1, dayK: room.dayK ?? 1, parts: () => room.parts(lod),
      tile: room.gx + ',' + room.gy, still: room.still ? room.still() : null,
      // its bounds about the window's centre, so the layer can skip a room wholly out of view (gl/interiors.js boxOut)
      box: room.box ? [room.box[0] - ox, room.box[1] - oy, room.box[2] - ox, room.box[3] - oy, room.box[4], room.box[5]] : null,
      // its ceiling in its own frame (metres, 5 cm over), where gl/interiors.js cuts its mesh off (uTop): a rink
      // room's arena seating is built past it and came up through the floor of the room above
      floorY: room.L?.floor || 0,   // its floor in its own frame, for the pull that beats the street's (gl/interiors.js floorPullOf)
      top: !lod && Number.isFinite(room.L?.h) ? (room.L.floor || 0) + room.L.h + (room.ceilOff ? -0.04 : inside && Number.isFinite(floorZ) && room.box && room.box[5] <= floorZ + BELOW_FLOOR ? -0.1 : 0.05) : null,   // (ceilOff: the Architect over the room, architect-head.js)
      // the picture on its set while one's on (freelook-view.js owTvTick: { canvas, ver }), whole rooms only
      screen: !lod && room.screen ? room.screen : null,
      // its lamps, where they hang, for the layer's per-lamp light (whole rooms only; a box keeps the all-round tint)
      lamps: !lod && room.lampsNow ? room.lampsNow() : null,
      // and the light baked into it (gl/room-bake.js), in place of the lamps' own
      bake: !lod && room.bakeNow ? room.bakeNow() : null,
      // and a club's hazers and the room's plan, for the haze in its air (gl/room-haze.js), whole rooms only
      haze: !lod && room.hazeNow ? room.hazeNow() : null,
      // and its windows, the day through each lighting the room as the Stage's panes do (whole rooms only)
      wins: !lod && room.winsNow ? room.winsNow() : null,
      // and its balcony's glass door, which only the sun itself comes in by (gl/room-sun.js)
      sunDoor: !lod && room.L ? (room.sunDoor === undefined ? (room.sunDoor = balconyPane(room.L)) : room.sunDoor) : null,
      // and its en-suite's lamp and box, lit apart from the room (whole rooms only)
      annex: !lod && room.annexNow ? room.annexNow() : null,
      // and its shutters or blinds as they stand this frame (freelook-view.js owShutTick), whole rooms only
      shutLive: !lod && room.shutLive ? room.shutLive : null,
      // and the paint on its walls (freelook-view.js owDecals: posters, tags), whole rooms only
      decals: !lod && room.decals && room.decals.length ? room.decals : null,
      // and a live part of it, a depot's vehicle on its stand (freelook-view.js owHoistTick), whole rooms only
      // (and a locked doorway's leaves, freelook-view.js owLockTick, and a vending machine, owVendTick)
      extra: !lod && (room.extra || room.chessMenExtra || room.lockExtra || room.vendExtra || room.cookExtra || room.beastExtra || room.morphExtra || room.morphScreen || room.arrangeExtra || room.underExtra || room.machineExtra || room.heldExtra || room.chessExtra || room.pokerExtra || room.chemExtra || room.chemGlass || room.slotExtra || room.cachetExtra || room.liftDoorExtra || room.displayExtra || room.gooExtra || room.gooGlass || room.headExtra || room.hlExtra || room.shutterExtra || room.podExtra || room.smokeExtra || room.plumbExtra || room.plumbGlass || room.fridgeExtra || room.warpExtra || room.helmExtra || room.worksExtra) ? [room.extra, room.hoistGlass, room.chessMenExtra, room.lockExtra, room.vendExtra, room.cookExtra, room.beastExtra, room.morphExtra, room.morphScreen, room.morphGlass, room.arrangeExtra, room.underExtra, room.machineExtra, room.heldExtra, room.chessExtra, room.pokerExtra, room.chemExtra, room.chemGlass, room.slotExtra, room.cachetExtra, room.cachetGlass, room.liftDoorExtra, room.displayExtra, room.gooExtra, room.gooGlass, room.headExtra, room.hlExtra, room.shutterExtra, room.podExtra, room.smokeExtra, room.plumbExtra, room.worksExtra, room.plumbGlass, room.fridgeExtra, room.warpExtra, room.helmExtra].filter(Boolean) : null,
      // whether its boards are bare, their men drawn on it (`chessMenExtra`, gl/room-chess-play.js chessMenProps)
      menOff: !lod && (room.menOff ??= !!room.L?.placed?.some((p) => p.board?.live)),
      // and the machine turning on its sales screen (freelook-view.js owHoistTick, gl/kiosk-craft.js), whole rooms only
      craftLive: !lod && room.craftLive ? room.craftLive : null,
      // and its furniture as something strong has it (freelook-view.js owWarpTick, gl/warp-glsl.js), whole rooms only
      warp: !lod && room.warpLive ? room.warpLive : null,
      // and the chairs somebody has drawn out from a table to sit down or get up (freelook-view.js owFigTick, gl/slide-glsl.js)
      slide: !lod && room.slideLive ? room.slideLive : null,
      // and a vat hall's vats, live (freelook-view.js owVatTick, gl/interiors.js vatPrep), whole rooms only
      // a room with no shell, whole: the field and the floor gl/room-void.js draws for it
      headExtra: !lod && room.headExtra ? room.headExtra : null,   // (gl/interiors.js lifts the void's ceiling occluder while the Architect hangs over the room)
      voidNow: !lod && room.voidNow ? room.voidNow : null, vkey: room.voidNow ? room.key : null, voidPrints: !lod && room.voidPrints ? room.voidPrints : null,
      vatLive: !lod && room.vatLive ? room.vatLive : null, figLive: !lod && room.figLive ? room.figLive : null, catLive: !lod && room.catLive ? room.catLive : null, glowLive: !lod && room.glowLive ? room.glowLive : null, haloLive: !lod && room.haloLive ? room.haloLive : null, vatsNow: room.vatsNow || null, gantriesNow: room.gantriesNow || null, bentNow: !lod && room.bentNow ? room.bentNow : null,
      // its panes about the window's centre, for windshield.js panePortals
      // a room drawn as its box (lod 1, or its mesh not built yet) shows its panes fogged, not the box (panePortals)
      fog: !!lod,
      panes: room.panes && room.panes.length ? room.panes.map((q) => ({ quad: q.quad.map((p) => [p[0] + room.gx - ox, p[1] + room.gy - oy, p[2]]),
        c: [q.c[0] + room.gx - ox, q.c[1] + room.gy - oy, q.c[2]], n: q.n, curtain: q.curtain, bare: q.bare, open: q.open })) : null,
      // the walls it looks out through, whole (roomOutWalls), for windshield.js apertureBlind
      outWalls: room.outWalls && room.outWalls.length ? room.outWalls.map((q) => q.map((p) => [p[0] + room.gx - ox, p[1] + room.gy - oy, p[2]])) : null,
      // and its doorways, for gl/world.js interiorCut: undefined (never worked out) or null is "can't tell"
      doorQuads: room.doorQuads ? room.doorQuads.map((q) => q.map((p) => [p[0] + room.gx - ox, p[1] + room.gy - oy, p[2]])) : room.doorQuads,
      doorTo: room.doorTo || null };   // (which room each leads to, for windshield.js apertureFrame)
  };
  let ahead = 0;
  // ⚠ NOR IS A ROOM OPEN TO THE SKY EVER A BOX (spec.open: the roof pads, the yacht's decks). The box has a ceiling, so from
  // the air a pad a street away was a black lid over its own marking and its lift. The model's roof stands for it instead.
  const noBox = (room, mine) => (inside && mine) || !!room.L?.spec?.open;
  return picks.filter(({ room, lod: want, mine }) => roomShown(room) && !(noBox(room, mine) && (want !== 0 || (room.meshReady && !room.meshReady())))).map(({ room, lod: want, mine, dist }) => {
    const lod = want === 0 && room.meshReady && !room.meshReady() ? 1 : want;
    const e = entryOf(room, lod), shut = foot && !(inside && mine) && sticksOut(room, foot);
    if (shut) e.shut = true;
    if (!lod && !noBox(room, mine)) e.asBox = () => (shut ? { ...entryOf(room, 1), shut } : entryOf(room, 1));
    if (lod && dist <= INTERIOR_TUNE.warm && ahead < INTERIOR_TUNE.warmMax && room.meshReady && room.meshReady(true)) {
      ahead++;
      e.ahead = { key: room.key + (room.meshTag ? room.meshTag() : '') + '#mesh', menOff: (room.menOff ??= !!room.L?.placed?.some((p) => p.board?.live)), parts: () => room.parts(0) };   // what the layer's build reads
    }
    return e;
  });
}

// ── THE WINDOWS IN THE SHELL (step 2) ──────────────────────────────────────────────────────────────────────────────
// A room's own panes (its spec's `windows`, or the old single `window` on the front wall) as quads about its building's
// tile centre, in tiles, each with the way into the room. From the street the model is solid, so gl/interiors.js
// drawPortals fills each pane from the room drawn behind it, as it does a street door. Rooms fit their model
// (docs/reference/building-styles.md), so a room's panes are where the model's windows are.
// Returns [{ quad: [4 points, top left first], c: [x, y, z], n: [x, y] }], `n` the unit step into the room.
// ⚠ A ROOM AT A RINK HAS NONE, and no wall that looks out: its windows are onto the ice (room-layout.js `rink`), which
// is drawn over whatever's behind them. Counted as ways out, they kept the street's passes on behind the ice, and its
// rain fell in front of the Press Box's window.
// ── THE WALLS THAT LOOK OUT (windshield.js apertureBlind) ──
// Every wall of a room with glass or a street door in it, whole, as a quad about its building's tile centre: the
// ways out the blind test counts. The whole wall, not the pane, because what the mesh glazes and where the spec says
// the pane is can differ (Screw It shows street through its front wall a pane's width from where its spec puts the
// pane), and a way out left off the list is a hole in the city. Returns [quad], each [4 points].
export function roomOutWalls(spec, L, M) {
  if (!spec || !L) return [];
  const walls = new Set();
  const ws = Array.isArray(spec.windows) && spec.windows.length ? spec.windows : Array.isArray(spec.window) ? [{ wall: 'front' }] : [];
  if (!spec.windowless && !spec.rink) for (const q of ws) walls.add(q.wall || 'front');
  for (const w of Array.isArray(spec.glass) ? spec.glass : []) walls.add(w);
  for (const o of Array.isArray(spec.openings) ? spec.openings : []) if (o && o.kind === 'front') walls.add(o.wall || 'front');
  const hu = L.w / 2, D = L.d, H = L.h;
  const at = (u, v, y) => {
    const p = L.world(u, v, y);
    return [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
  };
  const out = [];
  for (const wall of walls) {
    const [p0, p1] = wall === 'back' ? [[-hu, D], [hu, D]] : wall === 'left' ? [[-hu, 0], [-hu, D]] : wall === 'right' ? [[hu, 0], [hu, D]] : [[-hu, 0], [hu, 0]];
    out.push([at(p0[0], p0[1], H), at(p1[0], p1[1], H), at(p1[0], p1[1], 0), at(p0[0], p0[1], 0)]);
  }
  return out;
}
// ── THE DOORWAYS, WHOLE (gl/world.js interiorCut) ──
// Each doorway of the room (room-layout.js doorwaysOf, the en-suite's and the balcony's) as a quad the room's full height,
// in the same frame as roomOutWalls: the only ways another room's glass can be seen from inside this one. A stair's well
// is one too, the hole cut for it lying in the floor or the ceiling (room-layout.js wellBoxes, WELL_PAD wider all round).
// Until 2026-12-27 a stair made the whole answer null, so a room with one drew the city behind its solid walls. Null still
// for a hole in the floor or ceiling that isn't a stair with its place worked out, which the cut can't reason about.
const WELL_PAD = 0.3;   // metres
export function roomDoorQuads(spec, L, M) { const ways = roomWays(spec, L, M); return ways && ways.map((w) => w.quad); }
/** The room each of those leads to, in the same order: null for one that stays in this room (its en-suite, its balcony). */
export function roomDoorTo(spec, L, M) { const ways = roomWays(spec, L, M); return ways && ways.map((w) => w.to); }
function roomWays(spec, L, M) {
  if (!spec || !L) return null;
  const wells = stairsOf(spec);
  if (spec.stairs || (spec.openings || []).some((o) => o && (o.kind === 'stair' || o.wall === 'floor' || o.wall === 'ceiling') && !wells.includes(o))) return null;
  const hu = L.w / 2, D = L.d, H = L.h;
  const at = (u, v, y) => {
    const p = L.world(u, v, y);
    return [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
  };
  const ds = doorwaysOf(spec).map((o) => ({ wall: o.wall || 'front', a: o.a, b: o.b, to: o.to || null }));
  if (spec.annex && spec.annex.door) ds.push({ wall: 'back', a: spec.annex.door[0], b: spec.annex.door[1] });
  if (spec.balcony && spec.balcony.door) ds.push({ wall: 'front', a: spec.balcony.door[0], b: spec.balcony.door[1] });
  const out = [];
  for (const d of ds) {
    if (!Number.isFinite(d.a) || !Number.isFinite(d.b)) return null;
    const [p0, p1] = d.wall === 'back' ? [[d.a, D], [d.b, D]] : d.wall === 'left' ? [[-hu, d.a], [-hu, d.b]] : d.wall === 'right' ? [[hu, d.a], [hu, d.b]] : [[d.a, 0], [d.b, 0]];
    out.push({ to: d.to || null, quad: [at(p0[0], p0[1], H), at(p1[0], p1[1], H), at(p1[0], p1[1], 0), at(p0[0], p0[1], 0)] });
  }
  for (const o of wells) for (const b of wellBoxes(o)) {
    if (!b.every(Number.isFinite)) return null;
    const y = o.wall === 'floor' ? 0 : H, [u0, u1, v0, v1] = [b[0] - WELL_PAD, b[1] + WELL_PAD, b[2] - WELL_PAD, b[3] + WELL_PAD];
    out.push({ to: o.to || null, quad: [at(u0, v0, y), at(u1, v0, y), at(u1, v1, y), at(u0, v1, y)] });
  }
  for (const wall of ['floor', 'ceiling']) for (const [u0, u1, v0, v1] of wellOf(spec, wall)) { const y = wall === 'floor' ? 0 : H; out.push({ to: spec.well.to || null, quad: [at(u0, v0, y), at(u1, v0, y), at(u1, v1, y), at(u0, v1, y)] }); }
  return out;
}
// ── WHICH ROOMS YOU COULD SEE FROM THIS ONE ──
// The rooms of the frame (interiorsFrame's entries) that a walk through their openings reaches from `cur`, itself among
// them, or null when `cur` can't say where its openings lead. The bar next door is in the frame, and its windows were
// counted as ways out of a hall no door of which goes there (windshield.js apertureFrame, gl/world.js interiorCut).
// ⚠ BY KEY AND BY ZONE: a lift's car is in the frame once a landing under a key of its own, and a doorway names its zone.
// With `to`, only what's reached through the opening that leads there (roomDoorTo), never back through `cur`: the hall in
// front of the stands was counted down the stairs behind them.
export function roomsReached(list, cur, to = null, by = roomsBy(list)) {
  if (!cur || !cur.links) return null;
  const seen = new Set([cur]), todo = [];
  const step = (keys) => { for (const k of keys || []) for (const r of by.get(k) || []) if (!seen.has(r)) { seen.add(r); todo.push(r); } };
  step(to ? [to] : cur.links);
  while (todo.length) step(todo.pop().links);
  return seen;
}
export function roomsBy(list) {
  const by = new Map(), add = (k, r) => { if (k != null) { const a = by.get(k); if (!a) by.set(k, [r]); else if (!a.includes(r)) a.push(r); } };
  for (const r of list) { add(r.at, r); add(r.zone, r); }
  return by;
}
// The frame of a storey's cut (gl/context.js uCutA) that stops `metres` out from a room's front wall (flags.room.cut_front):
// the front wall's middle about the building's tile, the turn that puts the shader's v along the way the room faces, and
// how far along it the cut runs. Behind the front wall it takes the tile whole, as a cut without one does.
export function cutAhead(L, M, metres) {
  const at = (v) => { const p = L.world(0, v, 0); return [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]]; };
  const a = at(0), b = at(-1), fx = b[0] - a[0], fy = b[1] - a[1];
  return { x: a[0], y: a[1], rad: Math.atan2(-fx, fy), half: 4, back: Math.hypot(fx, fy) * metres };
}
export function roomPanes(spec, L, M) {
  if (!spec || spec.windowless || spec.rink) return [];
  const list = (Array.isArray(spec.windows) && spec.windows.length ? spec.windows
    : Array.isArray(spec.window) ? [{ wall: 'front', a: spec.window[0], b: spec.window[1], y0: spec.window[2], y1: spec.window[3] }] : []).slice();
  const hu = L.w / 2, D = L.d, out = [];
  // a floor-to-ceiling glass wall (spec.glass, the Solenne's curtain wall) is one pane the length of the wall: without
  // it a tower's glass was the model's own, solid, whatever room stood behind it
  for (const wall of Array.isArray(spec.glass) ? spec.glass : []) {
    if (!['front', 'left', 'right', 'back'].includes(wall) || list.some((q) => (q.wall || 'front') === wall)) continue;
    list.push(wall === 'front' || wall === 'back' ? { wall, a: -hu, b: hu, y0: 0, y1: L.h, curtain: true } : { wall, a: 0, b: D, y0: 0, y1: L.h, curtain: true });
  }
  const at = (u, v, y) => {
    const p = L.world(u, v, y);
    return [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
  };
  for (const q of list) {
    const a = Math.min(+q.a, +q.b), b = Math.max(+q.a, +q.b);
    if (!(b - a > 0.05)) continue;
    const y0 = Number.isFinite(+q.y0) ? Math.max(0, +q.y0) : 0.9, y1 = Number.isFinite(+q.y1) ? Math.min(+q.y1, L.h) : Math.min(2.1, L.h);
    if (!(y1 - y0 > 0.05)) continue;
    // each wall as (u, v) along it from `a` to `b`, and the step into the room
    const wall = q.wall || 'front';
    const uv = wall === 'back' ? (s) => [s, D] : wall === 'left' ? (s) => [-hu, s] : wall === 'right' ? (s) => [hu, s] : (s) => [s, 0];
    const inn = wall === 'back' ? [0, -1] : wall === 'left' ? [1, 0] : wall === 'right' ? [-1, 0] : [0, 1];
    const [ua, va] = uv(a), [ub, vb] = uv(b);
    const quad = [at(ua, va, y1), at(ub, vb, y1), at(ub, vb, y0), at(ua, va, y0)];
    const c = at((ua + ub) / 2, (va + vb) / 2, (y0 + y1) / 2), i = at((ua + ub) / 2 + inn[0], (va + vb) / 2 + inn[1], (y0 + y1) / 2);
    const nx = i[0] - c[0], ny = i[1] - c[1], l = Math.hypot(nx, ny) || 1;
    // a curtain window (kind 'curtain', the Solenne lobby's glass either side of its door) keeps its glass and frames
    // in the portal too, which stand out of the wall's plane (windshield.js CURTAIN_CLIP): with PANE_CLIP they were cut
    // away and the bays either side of the door showed the lobby through an empty hole
    // (`bare`: a hole the model really has, windshield.js BARE_PULL)
    out.push({ quad, c, n: [nx / l, ny / l], curtain: !!q.curtain || q.kind === 'curtain', bare: q.bare === true, open: q.kind === 'open' });
  }
  return out;
}
