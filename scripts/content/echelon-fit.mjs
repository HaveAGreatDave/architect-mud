// THE ECHELON'S ROOMS, FITTED TO HER HULL (docs/proposals/echelon-superyacht.md "The deck plan").
//
//   node scripts/content/echelon-fit.mjs            write the rooms' flags.room, grid and exits, and her connections
//   node scripts/content/echelon-fit.mjs --check    write nothing; fail if a file differs from what this would write
//
// Rooms fit the model (docs/reference/building-styles.md): where every room is, the taper and lean of its walls, its
// raked screen and its windows come from client/shared/yacht-hull.js, the table GLASS draws her from. What's here is
// how they join up: which way each one faces, the doors, and the stairs between decks.
// Edit a number there or here and run this, never the zone files by hand. It writes only the shape in `flags.room`
// (keeping the decor, tone and anything else a room already carries), `grid_x/y/z`, `exits`, and the connection files.
//
// Then it builds the plan the game walks (building-graph.js) and fails if any room doesn't stand where the table has it.
import fs from 'node:fs';
import path from 'node:path';
import { YACHT_ROOMS, roomSides, windowsOf, GLASS_WALL, DECK_H, YACHT_DECKZ, YACHT_PAD_OY, YACHT_GANGWAY_FZ, YACHT_SUN_HATCH, YACHT_WELL, YACHT_LOOK, M_OY, M_Z } from '../../client/shared/yacht-hull.js';
import { ROOM_GAP, OPPOSITE, buildingGraph, buildingLayout, zoneSpecOf } from '../../client/shared/building-graph.js';
import { flightOf, stairSpecOf, roomSpecOf, withAnnex, hallOf } from '../../client/shared/room-layout.js';
import { canonicalJson } from './lib.mjs';

const CHECK = process.argv.includes('--check');
const C = path.resolve(process.cwd(), 'content');
const r2 = (x) => Math.round(x * 100) / 100 + 0;
const T = YACHT_ROOMS, H = DECK_H, zone = (k) => T[k].zone;
const mid = ([a, b]) => (a + b) / 2;

// ── the way each room faces: its front wall is the one its v is measured back from ──
// Forward for most, aft for a room whose glass or whose old layout is aft, outboard for one down her side.
const FACE = { plates: 180, engine: 180, beach: 180, stern: 180, helipad: 180, dining: 180, foyer: 90, study: 90, control: 90, cabin_starboard: 90, wing_starboard: 90, dressing: 270, galley: 270, cabin_port: 270, wing_port: 270 };
// where each is on her map: column (1 is starboard), row (aft is +), storey
const GRID = {
  plates: [0, 1, -1],
  crew: [0, -2, 0], broadcast: [0, -1, 0], corridor: [0, 0, 0], cabin_port: [-1, 0, 0], cabin_starboard: [1, 0, 0], galley: [-1, 1, 0], control: [1, 1, 0], engine: [0, 1, 0], beach: [0, 2, 0],
  foredeck: [0, -3, 1], suite: [0, -2, 1], study: [0, -1, 1], dressing: [-1, -1, 1], foyer: [0, 0, 1], side_port: [-1, 0, 1], side_starboard: [1, 0, 1], stern: [0, 1, 1], helipad: [0, 2, 1],
  terrace: [0, -2, 2], saloon: [0, -1, 2], landing: [0, 0, 2], dining: [0, 1, 2],
  bridge: [0, -1, 3], wing_port: [-1, -1, 3], wing_starboard: [1, -1, 3], sky: [0, 0, 3],
  sundeck: [0, 0, 4],
};

// ── a room's own frame: u across, v back from its front wall, from fz and sx on the ship ──
const midSx = (k) => (T[k].sx ? mid(T[k].sx) : 0), midFz = (k) => mid(T[k].fz);
const faceOf = (k) => FACE[k] || 0;
const at = (k, fz, sx) => {
  const [fore, aft] = T[k].fz, [p, s] = roomSides(T[k], mid(T[k].fz)), f = faceOf(k);
  if (f === 0) return [r2(sx - midSx(k)), r2(fore - fz)];
  if (f === 180) return [r2(midSx(k) - sx), r2(fz - aft)];
  if (f === 90) return [r2(midFz(k) - fz), r2(s - sx)];
  return [r2(fz - midFz(k)), r2(sx - p)];
};
const back = (k, [u, v]) => {   // and back: [fz, sx]
  const [fore, aft] = T[k].fz, [p, s] = roomSides(T[k], mid(T[k].fz)), f = faceOf(k);
  return f === 0 ? [fore - v, midSx(k) + u] : f === 180 ? [aft + v, midSx(k) - u] : f === 90 ? [midFz(k) - u, s - v] : [midFz(k) + u, p + v];
};

// ── the doors: from, the way, to, and where: metres to starboard for one in a wall across her, metres forward for one
// in a wall along her. Every room's place follows from these, so one that's out is a room out of place ──
const SIDE_DOOR = YACHT_GANGWAY_FZ - 1.2;   // the side decks' doors, aft of the boarding door in the foyer's glass
const SUITE_DOOR = -0.3;   // the way out of the suite: the head is to port of the hall past it and the boudoir to starboard, and it's a tight fit
const DOORS = [
  ['crew', 'south', 'broadcast', 0], ['broadcast', 'south', 'corridor', 0], ['corridor', 'south', 'engine', 0], ['engine', 'south', 'beach', 0],
  // (the cabins and the galley open well forward of the ladder up, which is down the corridor's starboard side)
  ['corridor', 'west', 'cabin_port', 8.69], ['corridor', 'east', 'cabin_starboard', 8.69], ['corridor', 'west', 'galley', 4.95], ['corridor', 'east', 'control', 4.95],
  ['suite', 'south', 'study', SUITE_DOOR], ['study', 'west', 'dressing', mid(T.study.fz)], ['study', 'south', 'foyer', 2.3],
  ['foyer', 'west', 'side_port', SIDE_DOOR], ['foyer', 'east', 'side_starboard', SIDE_DOOR], ['foyer', 'south', 'stern', 0],
  ['stern', 'south', 'helipad', 0], ['side_port', 'south', 'helipad', midSx('side_port')], ['side_starboard', 'south', 'helipad', midSx('side_starboard')],
  ['terrace', 'south', 'saloon', 0], ['saloon', 'south', 'landing', 0], ['landing', 'south', 'dining', 0],
  ['bridge', 'west', 'wing_port', 6.3], ['bridge', 'east', 'wing_starboard', 6.3], ['bridge', 'south', 'sky', 0],
];
// her side decks run straight out onto the aft deck, with nothing across the end
const WHOLE = new Set(['side_port', 'side_starboard']);

// ── between decks (docs/proposals/echelon-ladders.md): one guest spiral, and ladders through hatches everywhere else ──
// Each is { from, to, stair }: `from` the room below, `at` its foot. `aft(k, headFz, sx, o)` climbs aft and comes out at
// headFz, `fwd` climbs forward: `back` in a room's own frame is aft in one that faces forward and forward in one that faces aft.
const lenOf = (o) => flightOf(stairSpecOf({ at: [0, 0], climb: 'back', ...o }), H).len;
const flight = (k, headFz, sx, way, o) => {
  const f = faceOf(k), v = (f === 0 ? -1 : 1) * way;   // way: 1 forward, -1 aft
  return { at: at(k, headFz - way * lenOf(o), sx), climb: v > 0 ? 'back' : 'front', ...o };
};
const fwd = (k, h, sx, o) => flight(k, h, sx, 1, o), aft = (k, h, sx, o) => flight(k, h, sx, -1, o);
// (its newel stands forward of the foyer's middle, which leaves a way round it aft to the port side deck's door)
const foyerMid = midFz('foyer'), SPIRAL_R = 1.02, SPIRAL_SX = -0.23, SPIRAL_FZ = foyerMid + 0.35;
const STAIRS = [
  // corridor to foyer: a companion ladder up through a panel in the foyer's floor, to starboard of the spiral
  { from: 'corridor', to: 'foyer', stair: aft('corridor', foyerMid - 0.9, 0.8, { form: 'companion', pitch: 65, w: 0.7, hatch: { lid: 'panel', coaming: 0 } }) },
  // foyer to landing: the guest spiral, a half turn round a newel, out to port
  { from: 'foyer', to: 'landing', stair: { at: at('foyer', SPIRAL_FZ + SPIRAL_R, SPIRAL_SX), climb: 'back', spiral: 'right', r: SPIRAL_R, w: 0.75, going: 0.22 } },
  // landing to sky lounge: a companion ladder up to starboard
  { from: 'landing', to: 'sky', stair: aft('landing', foyerMid - 0.5, 1.2, { form: 'companion', pitch: 70, w: 0.7, hatch: { lid: 'hinged', coaming: 0.05 } }) },
  // sky lounge to sun deck: a vertical ladder to the companionway hatch the model draws
  { from: 'sky', to: 'sundeck', stair: aft('sky', YACHT_SUN_HATCH, 0, { form: 'ladder', pitch: 80, w: 0.55, hatch: { lid: 'hinged', coaming: 0.3 } }) },
  // engine room to the aft deck: the escape trunk, to a flush hatch forward on the pad, to port and clear of its circle
  { from: 'engine', to: 'helipad', stair: fwd('engine', -5.4, -3.9, { form: 'ladder', pitch: 88, w: 0.5, hatch: { lid: 'flush', coaming: 0.1 } }) },
  // the plates to the gallery over them
  { from: 'plates', to: 'engine', stair: fwd('plates', -2.7, 2.9, { form: 'ladder', pitch: 75, w: 0.6, hatch: { lid: 'flush', coaming: 0.05 } }) },
  // the crew's own way up to the foredeck
  { from: 'crew', to: 'foredeck', stair: aft('crew', 23.55, 0, { form: 'ladder', pitch: 80, w: 0.55, hatch: { lid: 'hinged', coaming: 0.3 } }) },
  // and the guests' way from the aft deck down to the water, aft of the pad's circle
  { from: 'beach', to: 'helipad', stair: fwd('beach', -17.7, 3.3, { form: 'companion', pitch: 62, w: 0.8, hatch: { lid: 'flush', coaming: 0.05 } }) },
];

// ── what else a room is, past its shape ──
const padAt = [0, r2(-YACHT_PAD_OY * M_OY - T.helipad.fz[1])];
const SUITE_BATH = { w: 2.85, d: 2.2, finish: 'fine', dress: 'spa', at: -2.66 };   // to port, clear of the hall out to his study
const MORE = {
  suite: { ensuite: SUITE_BATH },
  helipad: {
    pad: { at: padAt, r: 4.8 },
    // the pad's screen (room-hangar-kiosk.js): against the deckhouse to starboard, clear of the circle and the bowser
    kiosk: { at: [-3.2, 16.4], face: 'front', fly: true, kept: 'On the pad', label: 'HELIPAD' },
    // what's down on the pad, stood in the middle of its circle with her nose forward, as the landing leaves her
    // (cockpit.js stepRoofLanding). `deck`: nothing under it but the engine room, so no lift. It makes this an open pad
    // (plugins/flight state.js isOpenPad): you land and you're on foot beside her
    stand: { kind: 'aircraft', at: padAt, face: 'back', len: 9.2, wid: 9.2, from: 'deck' },
  },
};

// ── each room's shape, from the table ──
const WALL_OF = { 0: { port: 'left', starboard: 'right', fore: 'front', aft: 'back' }, 180: { port: 'right', starboard: 'left', fore: 'back', aft: 'front' }, 90: { starboard: 'front', port: 'back' }, 270: { port: 'front', starboard: 'back' } };
function shapeOf(k) {
  const R = T[k], f = faceOf(k), [fore, aftFz] = R.fz, along = r2(fore - aftFz), out = { face: f, h: H };
  if (f % 180) { const [p, s] = roomSides(R, mid(R.fz)); out.w = along; out.d = r2(s - p); } else out.d = along;
  // a room down the middle of her follows her sides; one off the centreline, and any faced outboard, is a box
  if (!(f % 180) && (R.side || R.open)) {
    const n = R.side === 'hull' ? Math.max(2, Math.ceil(along / 1.6)) : 1, rows = [], c = midSx(k);
    for (let i = 0; i <= n; i++) { const v = along * i / n, fz = f ? aftFz + v : fore - v; rows.push([r2(v), r2(roomSides(R, fz, 0)[1] - c), r2(roomSides(R, fz, R.open ? 0 : 1)[1] - c)]); }
    out.hull = { sides: rows, ...(R.rake ? { rake: r2(R.rake) } : {}), ...(R.open ? { deck: true, rail: false } : {}) };
    out.w = r2(Math.max(...rows.map((r) => Math.max(r[1], r[2]))) * 2);
  } else if (!out.w) out.w = r2(R.sx[1] - R.sx[0]);
  else if (R.open) out.hull = { sides: [[0, r2(out.w / 2), r2(out.w / 2)]], deck: true, rail: false };
  if (R.open) out.open = true;
  // its windows: a wall that's all glass, or openings in it
  const wins = windowsOf(k), glass = new Set(), panes = [];
  for (const q of wins) {
    const wall = WALL_OF[f][q.wall], ends = q.wall === 'fore' || q.wall === 'aft';
    if (q.kind === 'glass' && wall !== 'back' && (ends ? wall === 'front' : out.hull)) { glass.add(wall); continue; }
    const p = ends ? [at(k, 0, q.a)[0], at(k, 0, q.b)[0]] : f % 180 ? [at(k, q.a, 0)[0], at(k, q.b, 0)[0]] : [at(k, q.a, 0)[1], at(k, q.b, 0)[1]];
    const y = q.kind === 'glass' ? [GLASS_WALL.up, GLASS_WALL.top] : [q.y0, q.y1];
    panes.push({ wall, a: r2(Math.min(...p)), b: r2(Math.max(...p)), y0: y[0], y1: y[1] });
  }
  if (glass.size) out.glass = ['front', 'left', 'right'].filter((w) => glass.has(w));
  if (panes.length) out.panes = panes;
  if (!wins.length && !R.open) out.windowless = true;
  return Object.assign(out, MORE[k]);
}
const rooms = Object.fromEntries(Object.keys(T).map((k) => [k, { ...shapeOf(k), doors: {}, exits: {} }]));

// the doors: each room's own offset along its wall, and the way through it
const ways = {};
const way = (a, dir, b) => { ((ways[a] ||= {})[dir] ||= []).push(b); };
const door = (a, dir, b, off) => { const D = rooms[a].doors; (D[dir] ||= {})[zone(b)] = r2(off); };
for (const [a, dir, b, p] of DOORS) {
  const across = dir === 'north' || dir === 'south', c = across ? midSx : midFz;
  way(a, dir, b); way(b, OPPOSITE[dir], a);
  door(a, dir, b, p - c(a)); door(b, OPPOSITE[dir], a, p - c(b));
  if (WHOLE.has(a)) rooms[a].door_w = { [dir]: 'whole' };
}
for (const { from, to, stair } of STAIRS) {
  rooms[from].stair = stair; way(from, 'up', to); way(to, 'down', from);
  const [fz, sx] = back(from, flightOf(stairSpecOf(stair), H).head);
  (rooms[to].doors.down ||= {})[zone(from)] = at(to, fz, sx);
}
// the well through the gallery's floor, and the control room's window into it: each cut in both rooms, in their own frames
const boxOf = (k, { fz, sx }) => { const p = at(k, fz[0], sx[0]), q = at(k, fz[1], sx[1]); return [Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[1], q[1])].map(r2); };
{ const W = YACHT_WELL; rooms[W.upper].well = { wall: 'floor', box: boxOf(W.upper, W), to: zone(W.lower) }; rooms[W.lower].well = { wall: 'ceiling', box: boxOf(W.lower, W), to: zone(W.upper) }; }
{ const Q = YACHT_LOOK, pane = (k, wall, to) => { const a = at(k, 0, Q.sx[0]), b = at(k, 0, Q.sx[1]), i = faceOf(k) % 180 ? 1 : 0; return [{ wall, a: Math.min(a[i], b[i]), b: Math.max(a[i], b[i]), y0: Q.y[0], y1: Q.y[1], clear: true, to: zone(to) }]; };
  rooms[Q.from].twoway = pane(Q.from, 'right', Q.to); rooms[Q.to].twoway = pane(Q.to, 'back', Q.from); }
for (const [k, R] of Object.entries(rooms)) {
  for (const [dir, list] of Object.entries(ways[k] || {})) R.exits[dir] = list.length > 1 ? list.map(zone) : zone(list[0]);
  // one way through a wall is just its number; two are keyed by the room through each
  for (const [dir, q] of Object.entries(R.doors)) { const v = Object.values(q); if (v.length === 1) { if (v[0] === 0 && k !== 'suite') delete R.doors[dir]; else R.doors[dir] = v[0]; } }
  if (!Object.keys(R.doors).length) delete R.doors;
}
rooms.foyer.exits.out = 'zone_echelon_exterior';
rooms.suite.exits.in = 'zone_echelon_suite_bath';

// ── write ──
const changed = [], written = new Map();
const read = (file) => (written.has(file) ? JSON.parse(written.get(file)) : JSON.parse(fs.readFileSync(path.join(C, file), 'utf8')));
const put = (file, obj) => {
  const p = path.join(C, file), text = canonicalJson(obj);
  const was = fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : null;
  written.set(file, text);
  if (was === text) return;
  if (!changed.includes(file)) changed.push(file);
  if (!CHECK) fs.writeFileSync(p, text);
};
const SHAPE = ['w', 'd', 'h', 'face', 'glass', 'panes', 'hull', 'doors', 'door_w', 'ensuite', 'windowless', 'open', 'stair', 'stand', 'well'];
for (const [k, R] of Object.entries(rooms)) {
  const file = `zones/${zone(k)}.json`, z = read(file), room = { ...(z.flags.room || {}) };
  for (const s of SHAPE) { delete room[s]; if (R[s] !== undefined) room[s] = R[s]; }
  if (R.twoway) room.twoway = R.twoway;
  if (R.kiosk) room.kiosk = R.kiosk;
  if (R.pad) room.decor = { ...(room.decor || {}), pad: R.pad };
  z.flags.room = room;
  [z.grid_x, z.grid_y, z.grid_z] = GRID[k];
  z.exits = R.exits;
  put(file, z);
}
// THE BOUDOIR (docs/proposals/echelon-decks.md "The boudoir"): behind the suite's back wall, in the band the head takes
// to port, to starboard of the hall between them out to the study, from that hall's wall to her side and from the suite's back wall to the study's front.
// No door reaches it: the plan stands it there by `behind` (building-graph.js), and the suite's mirrored wardrobe
// (furn_echelon_suite_wardrobe, its `spot` behind the boudoir's middle) is the way in. It's on no map, since her map's
// minimap would draw it; the plan takes it into her building by its host (building-graph.js hiddenRooms).
{
  const file = 'zones/zone_echelon_suite_boudoir.json', z = read(file);
  // the suite as written above, with its head where the game draws it
  const suiteSpec = withAnnex(roomSpecOf(read('zones/zone_echelon_suite.json').flags, false), 'zone_echelon_suite_bath', '');
  // (her side draws in toward the bow, so it's as wide as she is at the suite's back wall)
  const hall = hallOf(suiteSpec, { wall: 'back', a: SUITE_DOOR - 0.45, b: SUITE_DOOR + 0.45, deep: 1 });
  const u0 = Math.max(suiteSpec.annex.u[1], hall.b) + ROOM_GAP, u1 = roomSides(T.suite, T.suite.fz[1])[1] - 0.1, d = r2(0.14 + SUITE_BATH.d - ROOM_GAP);
  const room = { ...(z.flags.room || {}) };
  for (const k of ['w', 'd', 'h', 'face', 'behind', 'glass', 'hull', 'windowless', 'balcony', 'studio']) delete room[k];
  // THE MIRROR BETWEEN THEM: the wardrobe's glass (room-fittings.js mirrorwall, its look.dims: 2.6 wide, 2.5 high, the
  // glass from 7 cm to 10 cm under its top, 3 cm in from each side) is one-way, silvered to the suite. Behind it the
  // suite's back wall is cut (`twoway` with `mirror`, the glass is the wardrobe's), and so is the boudoir's front wall,
  // glazed in smoked glass: from in there the suite is seen through both.
  const m = r2((u0 + u1) / 2), [MW, , MH] = [2.6, 0.5, 2.5], gw = r2(MW / 2 - 0.03), gy = [0.07, r2(MH - 0.1)];
  Object.assign(room, { w: r2(u1 - u0), d, h: H, face: 0, behind: { room: 'zone_echelon_suite', at: m }, windowless: true,
    twoway: [{ wall: 'front', a: -gw, b: gw, y0: gy[0], y1: gy[1] }] });
  z.flags.room = room;
  z.map_id = null;
  put(file, z);
  const wf = 'furniture/furn_echelon_suite_wardrobe.json', w = read(wf);
  if (!w.flags.spot_staff) w.flags.spot = { wall: 'back', along: m };   // (one moved by hand in Arrange stays where it was put)
  w.flags.look = { ...(w.flags.look || {}), dims: [MW, 0.5, MH] };
  put(wf, w);
  const sf = 'zones/zone_echelon_suite.json', sz = read(sf);
  sz.flags.room.twoway = [{ wall: 'back', a: r2(m - gw), b: r2(m + gw), y0: gy[0], y1: gy[1], mirror: true }];
  put(sf, sz);
}
// her plan's middle (the foyer's) in her own frame, and her main deck over the water, for one-world to put her rooms on
// her hull (plugins/roomstage buildingRoomsNear)
{
  const file = 'zones/zone_echelon_exterior.json', z = read(file);
  z.flags.vessel_plan = { deck_m: r2(YACHT_DECKZ * M_Z), fz: r2(foyerMid) };
  z.flags.swim_ladder = zone('beach');   // out of the water at her swim platform
  put(file, z);
}
// ── her connections, one file a pair: the one a pair has keeps its id, and a pair she no longer has loses its file ──
const OWN = new Set(Object.values(T).map((R) => R.zone));
const files = fs.readdirSync(path.join(C, 'connections')).filter((f) => f.includes('echelon'));
const have = new Map();
const pair = (a, b) => [a, b].sort().join('|');
for (const f of files) { const c = JSON.parse(fs.readFileSync(path.join(C, 'connections', f), 'utf8')); if (OWN.has(c.a) && OWN.has(c.b)) have.set(pair(c.a, c.b), { f, c }); }
// (the ids that changed which rooms they join when the bridge was cut in two and the study built: rows that already exist)
const REUSE = { 'landing|sky': 'conn_echelon_landing_up_xy1p', 'sky|sundeck': 'conn_echelon_bridge_up_sun1', 'foyer|study': 'conn_echelon_foyer_north_cyd1' };
const want = new Set(), LOCK_DECK = (k) => !T[k].open || k === 'helipad';
const conn = (a, dir, b, lockable) => {
  const key = pair(zone(a), zone(b)), old = have.get(key), named = REUSE[[a, b].sort().join('|')];
  const id = named || old?.c.id || `conn_echelon_${a}_${dir}_${b}`, was = old?.c.id === id ? old.c : null;
  want.add(id);
  // a pair's file keeps the way round it was written, or its door's `exit_dir` would point the other way
  const flip = was && was.a === zone(b);
  put(`connections/${id}.json`, { a: zone(flip ? b : a), b: zone(flip ? a : b), blocked: false, dir: flip ? OPPOSITE[dir] : dir, id, lockable: lockable || !!was?.lockable, one_way: false });
};
for (const [a, dir, b] of DOORS) if (a === 'study' && b === 'foyer') conn('foyer', 'north', 'study', true); else conn(a, dir, b, !WHOLE.has(a) && LOCK_DECK(a) && LOCK_DECK(b));
for (const { from, to } of STAIRS) conn(from, 'up', to, false);
// two rooms next to each other on her map with a wall between them: blocked, or the grid gives them an exit
for (const [a, [x, y, z]] of Object.entries(GRID)) for (const [dir, dx, dy] of [['east', 1, 0], ['south', 0, 1]]) {
  const b = Object.keys(GRID).find((k) => GRID[k][0] === x + dx && GRID[k][1] === y + dy && GRID[k][2] === z);
  if (!b || Object.values(ways[a] || {}).flat().includes(b)) continue;
  const id = have.get(pair(zone(a), zone(b)))?.c.id || `conn_echelon_${a}_${dir}_${b}_wall`;
  want.add(id);
  put(`connections/${id}.json`, { a: zone(a), b: zone(b), blocked: true, dir, id, lockable: false, one_way: false });
}
for (const { f, c } of have.values()) if (!want.has(c.id)) { changed.push(`connections/${f} (deleted)`); if (!CHECK) fs.unlinkSync(path.join(C, 'connections', f)); }
{
  const file = 'doors/door_echelon_suite.json', d = read(file);
  Object.assign(d, { connection_id: REUSE['foyer|study'], zone_id: zone('foyer'), exit_dir: 'north', target_zone: zone('study') });
  put(file, d);
}

// ── the plan the game walks, from what was written: every room has to stand where the table puts it ──
const zones = new Map();
for (const f of fs.readdirSync(path.join(C, 'zones')).filter((f) => f.includes('echelon'))) { const z = read(`zones/${f}`); zones.set(z.id, z); }
const specOf = (z) => zoneSpecOf(zones, z);
const maps = [read('maps/map_echelon.json')], B = [...buildingGraph({ zones, maps, specOf }).values()].find((b) => b.entry === zone('foyer'));
const plan = B && buildingLayout(B, { zones, specOf }), wrong = [];
if (!plan) wrong.push('no building from her map');
else {
  for (const p of plan.problems) wrong.push(JSON.stringify(p));
  for (const [k, R] of Object.entries(T)) {
    const q = plan.rooms[R.zone];
    if (!q) { wrong.push(`${k} isn't in the plan`); continue; }
    const s = R.sx || (() => { const e = rooms[k].w / 2; return faceOf(k) % 180 ? roomSides(R, mid(R.fz)) : [-e, e]; })();
    const has = [q.box[0], q.box[1], q.box[4] + foyerMid, q.box[5] + foyerMid, q.floor], is = [s[0], s[1], R.fz[1], R.fz[0], H * R.deck];
    if (has.some((x, i) => Math.abs(x - is[i]) > 0.03)) wrong.push(`${k} stands at ${has.map(r2).join(' ')}, the table has ${is.map(r2).join(' ')} (port, starboard, aft, fore, floor)`);
  }
}
console.log(`echelon-fit: ${changed.length ? (CHECK ? 'would change ' : 'wrote ') + changed.length + ': ' + changed.join(', ') : 'every file already fits'}`);
console.log(`  ${Object.keys(T).length} rooms on ${new Set(Object.values(T).map((R) => R.deck)).size} decks, ${DOORS.length} doorways, ${STAIRS.length} stairs`);
// her boarding door, which GLASS draws her accommodation ladder from, is in the middle of the foyer's side
if (Math.abs(YACHT_GANGWAY_FZ - foyerMid) > 0.05) wrong.push(`YACHT_GANGWAY_FZ is ${YACHT_GANGWAY_FZ}, the foyer's middle is ${r2(foyerMid)}`);
if (wrong.length) { console.error(`echelon-fit: ${wrong.length} wrong\n  ` + wrong.join('\n  ')); process.exit(1); }
if (CHECK && changed.length) process.exit(1);
