// One-shot: Halcyon Towers' rooms fitted to its GLASS model, so the tower is walked in one world rather than
// opened on the Room Stage (docs/proposals/one-world-interiors.md, "The mission", step 4). The model stays as it is;
// the rooms change to fit it.
//
//   node scripts/content/halcyon-fit.mjs            lay out and check, write nothing
//   node scripts/content/halcyon-fit.mjs --write    and write
//
// The model at 895,906 (the `corporate_office` type's shape at this tile's seed, shapeFor + buildingScale) is a 16.7 m
// square plinth to 4.4 m, a shaft stepping in from 14 m to 12.8 m up to 59.7 m, then a 10.3 m square shaft to 226 m
// under a drum and a mast. The lift stops at floors 50 to 54, 176 to 191 m up (LIFT_STOREY 3.6), so every upper room
// is inside the 10.3 m shaft. Measured from the tile's centre, east and north positive:
//   - the lobby runs from the street door (x -8.71, the back of the door bay proud of the plinth's west face at -8.35) to the car, 14 m wide;
//   - the car stands against the shaft's east wall (centre x 3.85), so on every floor above, the room off its doors
//     takes the whole plate west of it: 9.9 m by 7.4 m. The Arcade, Underwriting, Claims and the Executive Suite are
//     each one such room.
//   - A hall, the car and four flats round it don't fit in 10.3 m, so the Sky Hall (53) is a small landing with three
//     flats: D across the west of the plate with the corner glass, A on the north face and C on the south, each
//     beside the car. B and E move to a new landing a storey up, Sky Hall Upper (54): B across the west of the
//     plate as D is, E on the north face as A is. E was up a typed `up` from the hall, which the 2 by 2.4 m hall had
//     no room to draw as a stair. The Executive Suite goes up a stop to 55.
// B's and E's doors get connection files named for the way they now open (east and south), and the old ones go.
// Every room's front wall is on the shaft's face, and every wall of it on a face is floor-to-ceiling glass (`glass`:
// a room's right is east facing north, west facing south); the halls are windowless.
// Then the text: the hall, the upper landing, B, the lift's floor list and the lobby's.
// Its check builds the plan the way the game does (client/shared/building-graph.js walkPlans) and fails if a room
// misses its place by more than 5 cm, leaves the plate, or the plan reports a problem. Nothing is written then.
import fs from 'node:fs';
import path from 'node:path';
import { canonicalJson } from './lib.mjs';
import { buildingGraph, buildingLayout, zoneSpecOf } from '../../client/shared/building-graph.js';

const C = path.resolve(process.cwd(), 'content');
const WRITE = process.argv.includes('--write');
const file = (dir, id) => path.join(C, dir, `${id}.json`);
const read = (dir, id) => JSON.parse(fs.readFileSync(file(dir, id), 'utf8'));
const H = (s) => `zone_halcyon_${s}`;
const UPPER = H('residences_upper');

const writes = new Map();
const put = (dir, obj) => writes.set(`${dir}/${obj.id}`, obj);
const zone = (id) => writes.get(`zones/${id}`) || read('zones', id);
// (the whole spec, not merged into what's there: a key an earlier run wrote, E's `floor_m`, mustn't outlive it)
const room = (id, spec) => { const z = zone(id); put('zones', { ...z, flags: { ...z.flags, room: spec } }); };
const deletes = [];

// ── the plate ───────────────────────────────────────────────────────────────────────────────────────
const PLINTH = 8.35, SHAFT = 4.95;   // half-widths in metres, a wall's thickness inside the model's faces
// The street door's back plane as the street view measures it off the model (glass/doorway-measure.js): the door bay
// on the plinth's front (content/building_models/halcyontowers.json, the windowBay with `door`) stands 0.36 m proud of
// the plinth, and the street view stands the lobby's front wall at the back of it (freelook-view.js doorShift).
// ⚠ Move that bay and this moves: measure it again (doorway-measure.js `back`) and rerun this.
const DOOR = 8.71;
const GAP = 0.28;                    // building-graph.js ROOM_GAP
const CAR = 2.2, CAR_X = SHAFT - CAR / 2;   // the car against the shaft's east wall
const BACK = CAR_X - CAR / 2 - GAP;         // the face of every room the car opens onto
const HALL = { d: 2.0, w: 2.4 };
const HALL_X0 = BACK - HALL.d;              // the hall's west wall
// Every room 3 m tall on a lift storey of 3.6 m (LIFT_STOREY), so a 0.6 m slab stands between a ceiling and the floor
// over it. At 3.4 m the storey above drew over the ceiling from inside as a black band.
const FLAT_H = 3.0, OFFICE_H = 3.0;

// Each room's target, as [x0, x1, s0, s1] in metres from the tile's centre (x east, s north), checked below.
const WANT = {};

// the lobby: the street to the car, the full plinth less a margin
room(H('lobby'), { w: 14, d: +(BACK + DOOR).toFixed(2), h: 4.2, face: 270, glass: ['front'], finish: 'fine', studio: false, balcony: false,
  doors: { west: 0, in: 0 }, street_door: { kind: 'sliding', w: 2.4 } });
WANT[H('lobby')] = [-DOOR, BACK, -7, 7];
// the car: brushed steel and pale stone, as the lobby
room(H('elevator'), { w: CAR, d: CAR, h: 2.7, face: 270, finish: 'fine', studio: false, balcony: false, windowless: true,
  car: { panel: '#1a1d22', metal: '#b8bcc2', metal_dark: '#2a2d32', trim: '#d8dde4', mirror: '#3a3e44', glow: '#e6eef8' } });

// the office floors: the whole plate west of the car
for (const s of ['concourse', 'underwriting', 'claims', 'exec']) {
  room(H(s), { w: 2 * SHAFT, d: +(BACK + SHAFT).toFixed(2), h: OFFICE_H, face: 270, glass: ['front', 'left', 'right'], finish: 'fine', studio: false, balcony: false, doors: { in: 0 } });
  WANT[H(s)] = [-SHAFT, BACK, -SHAFT, SHAFT];
}

// the Sky Hall and the upper landing: a small windowless landing against the car
for (const id of [H('residences'), UPPER]) {
  WANT[id] = [HALL_X0, BACK, -HALL.w / 2, HALL.w / 2];
}
// D and B: across the west of the plate, the corner glass
const WEST = { w: 2 * SHAFT, d: +(HALL_X0 - GAP + SHAFT).toFixed(2), h: FLAT_H, face: 270, glass: ['front', 'left', 'right'], finish: 'fine', balcony: false };
WANT[H('apt_d')] = [-SHAFT, HALL_X0 - GAP, -SHAFT, SHAFT];
WANT[H('apt_b')] = [-SHAFT, HALL_X0 - GAP, -SHAFT, SHAFT];
// A and C: on the north and south faces beside the car, from D's east wall to the shaft's east wall
const SIDE_X0 = HALL_X0, SIDE_D = +(SHAFT - HALL.w / 2 - GAP).toFixed(2);
const SIDE = { w: +(SHAFT - SIDE_X0).toFixed(2), d: SIDE_D, h: FLAT_H, finish: 'fine', balcony: false };
WANT[H('apt_a')] = [SIDE_X0, SHAFT, HALL.w / 2 + GAP, SHAFT];
WANT[H('apt_c')] = [SIDE_X0, SHAFT, -SHAFT, -HALL.w / 2 - GAP];
// E: on the upper landing where A is on the hall
WANT[H('apt_e')] = WANT[H('apt_a')];

// Door offsets along each wall, worked out from the targets: a door on the hall's side wall at its middle, and on
// the flat's back wall wherever the hall's middle falls along it. building-graph.js offAt: metres along the wall
// from its middle.
const HALL_MID = (HALL_X0 + BACK) / 2;
const uOf = (face, x0, x1, x) => x - (x0 + x1) / 2;   // (east of the flat's middle, either way it faces: the check holds it)
const doorsA = { south: +uOf(0, SIDE_X0, SHAFT, HALL_MID).toFixed(2) };
const doorsC = { north: +uOf(180, SIDE_X0, SHAFT, HALL_MID).toFixed(2) };
room(H('apt_a'), { ...SIDE, face: 0, glass: ['front', 'right'], doors: doorsA });
room(H('apt_c'), { ...SIDE, face: 180, glass: ['front', 'left'], doors: doorsC });
room(H('apt_d'), { ...WEST, doors: { east: 0 } });
room(H('apt_b'), { ...WEST, doors: { east: 0 } });
room(H('apt_e'), { ...SIDE, face: 0, glass: ['front', 'right'], doors: doorsA });
const HALL_SPEC = { w: HALL.w, d: HALL.d, h: FLAT_H, face: 270, finish: 'fine', studio: false, balcony: false, windowless: true };
room(H('residences'), { ...HALL_SPEC, doors: { in: 0, west: 0, north: 0, south: 0 } });

// ── the upper landing, and B and E moved onto it ───────────────────────────────────────────────────
const hall = zone(H('residences'));
const hallExits = { ...hall.exits };
delete hallExits.east;
delete hallExits.up;
put('zones', { ...hall, exits: hallExits,
  description: "A hushed landing high in the tower, steel lift doors on one side and three numbered doors on the others. The concierge desk was automated years ago and its screen still says good evening at any hour. It's quiet up here, and the rent is enormous." });
const UPPER_TEXT = "A small landing one floor above the Sky Hall: the lift doors, two numbered doors, and the same carpet that soaks up every footstep. Nobody waits for the lift up here. It's always already there.";
if (!fs.existsSync(file('zones', UPPER))) put('zones', { ...hall, id: UPPER, name: 'Halcyon Residences — Sky Hall Upper', flags: { ...hall.flags } });
room(UPPER, { ...HALL_SPEC, doors: { in: 0, west: 0, north: 0 } });
// the map's grid, a square a room (content:lint projects exits from it): the upper landing, B west of it and E north
// of it on the storey over the hall, and the Executive Suite the one over that
{ const z = zone(UPPER); put('zones', { ...z, description: UPPER_TEXT, exits: { in: H('elevator'), west: H('apt_b'), north: H('apt_e') }, grid_x: hall.grid_x, grid_y: hall.grid_y, grid_z: (hall.grid_z || 0) + 1 }); }
{ const z = zone(H('exec')); put('zones', { ...z, grid_z: (hall.grid_z || 0) + 2 }); }
{ const z = zone(H('apt_b')); put('zones', { ...z, exits: { east: UPPER }, grid_x: hall.grid_x - 1, grid_y: hall.grid_y, grid_z: (hall.grid_z || 0) + 1,
  description: "A sky-apartment a floor above the Sky Hall, the whole west face to itself: a fold-away bed, a narrow galley, and a wall of glass over the bay. It shares its landing with one neighbour, which in this building counts as privacy." }); }
{ const z = zone(H('apt_e')); put('zones', { ...z, exits: { south: UPPER }, grid_x: hall.grid_x, grid_y: hall.grid_y - 1, grid_z: (hall.grid_z || 0) + 1,
  description: "A compact sky-apartment on the upper landing, the north face to itself: a fold-away bed, a slim galley, and a window that turns the basin into weather you watch from above. Quiet, and expensive." }); }
// each door's connection named for the way it opens now; the old files go (the content pipeline's deletion pass takes
// their rows once the deletion is committed)
const conn = (id, a, dir, was) => {
  put('connections', { id, a, b: UPPER, blocked: false, dir, lockable: true, one_way: false });
  if (was !== id && fs.existsSync(file('connections', was))) deletes.push(`connections/${was}`);
};
conn('conn_halcyon_apt_b_east', H('apt_b'), 'east', 'conn_halcyon_apt_b_west');
conn('conn_halcyon_apt_e_south', H('apt_e'), 'south', 'conn_halcyon_apt_e_down_6ffi');
put('doors', { ...read('doors', 'door_halcyon_apt_b'), connection_id: 'conn_halcyon_apt_b_east', exit_dir: 'east', target_zone: UPPER });
put('doors', { ...read('doors', 'door_halcyon_apt_e'), connection_id: 'conn_halcyon_apt_e_south', exit_dir: 'south', target_zone: UPPER });
put('connections', { id: 'conn_halcyon_elevator_up_upper', a: H('elevator'), b: UPPER, blocked: false, dir: 'up', lockable: false, one_way: true });
put('connections', { id: 'conn_halcyon_residences_upper_in', a: UPPER, b: H('elevator'), blocked: false, dir: 'in', lockable: false, one_way: true });
put('power_zones', { ...read('power_zones', H('residences')), id: UPPER, name: 'Halcyon Residences — Sky Hall Upper' });
put('furniture', { ...read('furniture', 'furn_light_zone_halcyon_residences'), id: `furn_light_${UPPER}`, zone_id: UPPER });
// the lift: the upper landing at 54, the Executive Suite up to 55
const car = zone(H('elevator'));
// (a stop is placed at its number's height or on top of everything already placed, whichever is higher, so each
// number leaves a 0.6 m slab over the 3 m storey under it: 54 is 190.8 m, 55 is 194.4 m)
const floors = car.flags.elevator_floors.filter((f) => f.zone !== UPPER).map((f) => (f.zone === H('exec') ? { ...f, n: 55 } : f));
floors.push({ label: 'Sky Hall Residences, upper', n: 54, zone: UPPER });
floors.sort((p, q) => p.n - q.n);
const ups = [...new Set([...(car.exits.up || []), UPPER])];
put('zones', { ...car, exits: { ...car.exits, up: ups }, flags: { ...car.flags, elevator_floors: floors } });

// ── the check: the plan as the game builds it ────────────────────────────────────────────────────────
const zones = new Map();
for (const f of fs.readdirSync(path.join(C, 'zones'))) if (f.endsWith('.json')) { const z = JSON.parse(fs.readFileSync(path.join(C, 'zones', f), 'utf8')); zones.set(z.id, z); }
for (const [rel, obj] of writes) if (rel.startsWith('zones/')) zones.set(obj.id, obj);
const maps = fs.readdirSync(path.join(C, 'maps')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(C, 'maps', f), 'utf8')));
const specOf = (z) => zoneSpecOf(zones, z);
const graph = [...buildingGraph({ zones, maps, specOf }).values()].find((x) => x.entry === H('lobby'));
if (!graph || graph.readiness !== 'ready') { console.error('halcyon-fit: the building has no ready walk'); process.exit(1); }
// (buildingLayout, not walkPlans: walkPlans drops a plan with a problem, and the check below names it)
const bld = { b: graph, plan: buildingLayout(graph, { zones, specOf }) };
const R = bld.plan.rooms, lb = R[H('lobby')].box;
// plan x is east and plan z north; the lobby's west wall is the street door's plane, its middle on the tile's east-west line
const dx = -DOOR - lb[0], dz = -(lb[4] + lb[5]) / 2;
const bad = [];
for (const p of bld.plan.problems || []) bad.push(`plan: ${JSON.stringify(p)}`);
for (const [id, Q] of Object.entries(R)) {
  const got = [Q.box[0] + dx, Q.box[1] + dx, Q.box[4] + dz, Q.box[5] + dz].map((v) => +v.toFixed(2));
  const w = WANT[id], top = Q.box[2] > 50, lim = top ? SHAFT + 0.06 : Math.max(PLINTH, DOOR) + 0.06;   // the lobby's front wall is the door bay's back
  const line = `${id.replace('zone_halcyon_', '').padEnd(18)} x ${got[0]}..${got[1]}  s ${got[2]}..${got[3]}  floor ${Q.floor} m`;
  console.log(line + (w ? '' : '  (no target)'));
  if (w && got.some((v, i) => Math.abs(v - w[i]) > 0.05)) bad.push(`${id} is at ${got.join(', ')}, wants ${w.map((v) => +v.toFixed(2)).join(', ')}`);
  if (got.some((v) => Math.abs(v) > lim)) bad.push(`${id} leaves the plate (${lim.toFixed(2)} m)`);
}
for (const id of Object.keys(WANT)) if (!R[id]) bad.push(`${id} isn't on the walk`);
// a slab between storeys: a room over another (their plans overlapping) starts at least SLAB over its ceiling
const SLAB = 0.5, ids = Object.keys(R).filter((id) => WANT[id]);
for (const p of ids) for (const q of ids) {
  const P = R[p].box, Q = R[q].box;
  const over = Math.min(P[1], Q[1]) - Math.max(P[0], Q[0]) > 0.05 && Math.min(P[5], Q[5]) - Math.max(P[4], Q[4]) > 0.05;
  if (p !== q && over && Q[2] >= P[3] - 0.01 && Q[2] - P[3] < SLAB) bad.push(`${q} starts ${(Q[2] - P[3]).toFixed(2)} m over ${p}'s ceiling`);
}
if (bad.length) { console.error('halcyon-fit: the plan fails\n  ' + bad.join('\n  ')); process.exit(1); }

// ── write ─────────────────────────────────────────────────────────────────────────────────────────
let wrote = 0;
for (const [rel, obj] of writes) {
  const f = path.join(C, `${rel}.json`), json = canonicalJson(obj);
  if (fs.existsSync(f) && fs.readFileSync(f, 'utf8') === json) continue;
  if (WRITE) fs.writeFileSync(f, json);
  wrote++;
  if (!WRITE) console.log(`would write content/${rel}.json`);
}
for (const rel of deletes) {
  if (WRITE) fs.unlinkSync(path.join(C, `${rel}.json`));
  else console.log(`would delete content/${rel}.json`);
}
console.log(`halcyon-fit: ${wrote} files ${WRITE ? 'written' : 'to write'}, ${deletes.length} ${WRITE ? 'deleted' : 'to delete'}${WRITE ? '' : ' (dry run; pass --write)'}`);
