// One-shot: the Coldwater Regional Tower's rooms fitted to its GLASS model, so the tower is walked in one world
// rather than opened on the Room Stage (docs/proposals/one-world-interiors.md, "The mission", step 4).
//
//   node scripts/content/tower-fit.mjs            lay out and check, write nothing
//   node scripts/content/tower-fit.mjs --write    and write
//
// The tower was one room on a model with nowhere to put it: a 2 m drum at the foot, a shaft 1.8 m across and a cab
// at 25 m. David chose to rebuild the model round a lift (2026-12-05), so this is the one place a model was changed
// to take its rooms. The `atc` arm (client/game/js/panels/glass/models/downtown.js) now draws, at 925,901 (fh 7.53 m,
// h 36.6 m), a square glass podium 12.4 m across and 4.6 m tall, a core 3.6 m across, and a cab whose glass is 12 m
// across at its floor, 25.2 m up. Measured from the tile's centre, east (the street door's side) and north positive:
//   - the lobby fills the podium east of the car, from the car's doors to the street door, 11.6 m wide;
//   - the car stands in the middle of the core, 2.2 m square, its doors east;
//   - the cab is the lift's eighth stop (LIFT_STOREY 3.6, so 25.2 m), east of the car, as wide as the round glass
//     allows at that depth. The rest of the cab's floor, west of the car, isn't a room.
// The check builds the plan the way the game does (client/shared/building-graph.js) and fails if a room misses its
// place by more than 5 cm, a corner leaves the glass, or the plan reports a problem. Nothing is written then.
import fs from 'node:fs';
import path from 'node:path';
import { canonicalJson } from './lib.mjs';
import { buildingGraph, buildingLayout, zoneSpecOf } from '../../client/shared/building-graph.js';

const C = path.resolve(process.cwd(), 'content');
const WRITE = process.argv.includes('--write');
const file = (dir, id) => path.join(C, dir, `${id}.json`);
const read = (dir, id) => JSON.parse(fs.readFileSync(file(dir, id), 'utf8'));
const LOBBY = 'zone_cw_tower', CAR_Z = 'zone_cw_tower_lift', CAB = 'zone_cw_tower_cab', STREET = 'zone_district_924_901';
// the airfield's ramp, which every room of an airport building names (plugins/flight fieldFor); the lobby's own
const RAMP = read('zones', LOBBY).flags.hangar_ramp;

const writes = new Map();
const put = (dir, obj) => writes.set(`${dir}/${obj.id}`, obj);
const zone = (id) => writes.get(`zones/${id}`) || (fs.existsSync(file('zones', id)) ? read('zones', id) : null);

// ── the model, in metres (the arm's fractions at this tile) ─────────────────────────────────────────
const POD = 6.2;          // the podium's half-width, its glass
const DOOR = 6.2;         // the street door's plane, the podium's front
const CAB_R = 5.93;       // the cab's glass at its floor, across a facet (6.0 m to a corner of 20)
const GAP = 0.28;         // building-graph.js ROOM_GAP
const CAR = 2.2, BACK = CAR / 2 + GAP;   // every room the car opens onto starts this far east of the middle
const LOBBY_W = 11.6, CAB_FRONT = 4.9, CAB_W = 6.2;

const WANT = {
  [LOBBY]: [BACK, DOOR, -LOBBY_W / 2, LOBBY_W / 2],
  [CAR_Z]: [-CAR / 2, CAR / 2, -CAR / 2, CAR / 2],
  [CAB]: [BACK, CAB_FRONT, -CAB_W / 2, CAB_W / 2],
};
const TONE = { accent: '#c8ccd0', ceiling: '#c6cacc', trim: '#23272b', wall: '#9aa0a4' };

// ── the lobby ───────────────────────────────────────────────────────────────────────────────────────
{ const z = zone(LOBBY);
  put('zones', { ...z,
    description: "The tower lobby: a square glass room at the foot of the shaft, one lift and a desk nobody sits at. The lift goes up to the cab and nowhere else. A speaker on the wall reads out wind and pressure to an empty room.",
    exits: { east: STREET, in: CAR_Z },
    flags: { ...z.flags, room: {
      w: LOBBY_W, d: +(DOOR - BACK).toFixed(2), h: 4.2, face: 90, glass: ['front', 'left', 'right'], finish: 'plain', ground: 'concrete',
      studio: false, balcony: false, doors: { east: 0, in: 0 }, street_door: { kind: 'sliding', w: 2.4 }, tone: TONE,
      decor: {
        lamps: [{ along: -3.6, hex: '#3a3d40', wall: 'back', y: 2.35 }],
        screens: [{ along: -3.6, h: 0.4, show: 'gauges', w: 0.5, wall: 'back', y: 1.75 }],
        signs: [{ along: 3.2, h: 0.07, hex: '#101010', plateHex: '#e8b818', text: 'Authorised staff only', wall: 'back', y: 2.5 }],
        rug: false,
      } } } }); }
put('furniture', { ...read('furniture', 'furn_cw_tower_desk'), flags: { ...read('furniture', 'furn_cw_tower_desk').flags, spot: { at: [-3.4, 2.0], turn: 0 } } });

// ── the car ─────────────────────────────────────────────────────────────────────────────────────────
const base = { ambient_theme: 'indoors', map_id: 'map_int_cw_tower', parent_zone: STREET };
put('zones', { ...base, ...(zone(CAR_Z) || {}), id: CAR_Z, name: 'Tower Lift',
  ambient_events: ['The lift hums to itself.', 'A voice on the speaker reads out the wind, then stops halfway through a number.'],
  bg_color: '#2a3036', color: '#e8ecef',
  description: "A plain steel car with two buttons, one for the ground and one for the cab. Somebody has scratched a small plane into the panel. Step <b>out</b> to go back to the lobby.",
  exits: { out: LOBBY, up: [CAB] },
  flags: { building_name: 'Coldwater Regional Tower', elevator: true, elevator_floors: [{ label: 'Tower Cab', n: 8, zone: CAB }],
    floor: 'metal', hangar_ramp: RAMP, hide_exits: true, is_interior: true,
    room: { w: CAR, d: CAR, h: 2.7, face: 90, finish: 'plain', studio: false, balcony: false, windowless: true,
      car: { panel: '#1c2024', metal: '#a8aeb4', metal_dark: '#262a2e', trim: '#d0d4d8', mirror: '#3a3e44', glow: '#e8f0f4' } } },
  grid_x: 2, grid_y: 0, grid_z: 0 });

// ── the cab ─────────────────────────────────────────────────────────────────────────────────────────
put('zones', { ...base, ...(zone(CAB) || {}), id: CAB, name: 'Tower Cab',
  ambient_events: ['The radio squelches, says half a call sign and gives up.', 'The radar sweeps round and finds nothing worth showing.', 'Wind leans on the glass.'],
  bg_color: '#5f6f7a', color: '#e8ecef',
  description: "The cab at the top of the tower: glass on three sides, consoles along the front and the airfield laid out below like a diagram. The radios still squelch now and then. Nobody up here answers them.",
  exits: { in: CAR_Z },
  flags: { floor: 'concrete', hangar_ramp: RAMP, is_interior: true, room: {
    w: CAB_W, d: +(CAB_FRONT - BACK).toFixed(2), h: 3.6, face: 90, glass: ['front', 'left', 'right'], finish: 'plain', ground: 'concrete',
    studio: false, balcony: false, doors: { in: 0 }, tone: TONE } },
  grid_x: 2, grid_y: 0, grid_z: 7 });
put('furniture', { ...read('furniture', 'furn_cw_tower_desk'), id: 'furn_cw_tower_consoles', zone_id: CAB, name: 'the consoles',
  description: "A long run of consoles under the front glass: radar, radios and a strip board with nothing on it. One screen still sweeps. It never finds anything.",
  flags: { aliases: 'consoles,console,radar,radio,radios,strip board', look: { arche: 'surface', dims: [4.4, 0.8, 0.9], form: 'desk' }, spot: { wall: 'front', along: 0 } } });

// ── the connections, power and lights ───────────────────────────────────────────────────────────────
put('connections', { id: 'conn_cw_tower_lift_out', a: CAR_Z, b: LOBBY, blocked: false, dir: 'out', lockable: false, one_way: false });
put('connections', { id: 'conn_cw_tower_lift_up_cab', a: CAR_Z, b: CAB, blocked: false, dir: 'up', lockable: false, one_way: true });
put('connections', { id: 'conn_cw_tower_cab_in', a: CAB, b: CAR_Z, blocked: false, dir: 'in', lockable: false, one_way: true });
for (const [id, name] of [[CAR_Z, 'Coldwater Regional Tower: lift'], [CAB, 'Coldwater Regional Tower: cab']]) {
  put('power_zones', { ...read('power_zones', LOBBY), id, name });
  put('furniture', { ...read('furniture', `furn_light_${LOBBY}`), id: `furn_light_${id}`, zone_id: id });
}

// ── the check: the plan as the game builds it ────────────────────────────────────────────────────────
const zones = new Map();
for (const f of fs.readdirSync(path.join(C, 'zones'))) if (f.endsWith('.json')) { const z = JSON.parse(fs.readFileSync(path.join(C, 'zones', f), 'utf8')); zones.set(z.id, z); }
for (const [rel, obj] of writes) if (rel.startsWith('zones/')) zones.set(obj.id, obj);
const maps = fs.readdirSync(path.join(C, 'maps')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(C, 'maps', f), 'utf8')));
const specOf = (z) => zoneSpecOf(zones, z);
const graph = [...buildingGraph({ zones, maps, specOf }).values()].find((x) => x.entry === LOBBY);
if (!graph || graph.readiness !== 'ready') { console.error(`tower-fit: the building has no ready walk (${graph?.readiness})`); process.exit(1); }
const plan = buildingLayout(graph, { zones, specOf }), R = plan.rooms, lb = R[LOBBY].box;
// plan x is east and plan z north; the lobby's east wall is the street door's plane, its middle on the tile's east-west line
const dx = DOOR - lb[1], dz = -(lb[4] + lb[5]) / 2;
const bad = [];
for (const p of plan.problems || []) bad.push(`plan: ${JSON.stringify(p)}`);
for (const [id, Q] of Object.entries(R)) {
  const got = [Q.box[0] + dx, Q.box[1] + dx, Q.box[4] + dz, Q.box[5] + dz].map((v) => +v.toFixed(2));
  const w = WANT[id];
  console.log(`${id.padEnd(20)} x ${got[0]}..${got[1]}  s ${got[2]}..${got[3]}  floor ${Q.floor} m  top ${Q.box[3]} m${w ? '' : '  (no target)'}`);
  if (w && got.some((v, i) => Math.abs(v - w[i]) > 0.05)) bad.push(`${id} is at ${got.join(', ')}, wants ${w.map((v) => +v.toFixed(2)).join(', ')}`);
  if (id === CAB) { const far = Math.hypot(Math.max(Math.abs(got[0]), Math.abs(got[1])), Math.max(Math.abs(got[2]), Math.abs(got[3]))); if (far > CAB_R) bad.push(`the cab's corner is ${far.toFixed(2)} m out, past the glass at ${CAB_R}`); }
  else if (got.some((v) => Math.abs(v) > POD + 0.01)) bad.push(`${id} leaves the podium`);
}
for (const id of Object.keys(WANT)) if (!R[id]) bad.push(`${id} isn't on the walk`);
if (R[CAB] && Math.abs(R[CAB].floor - 25.2) > 0.05) bad.push(`the cab's floor is ${R[CAB].floor} m, the model's is 25.2`);
if (bad.length) { console.error('tower-fit: the plan fails\n  ' + bad.join('\n  ')); process.exit(1); }

// ── write ─────────────────────────────────────────────────────────────────────────────────────────
let wrote = 0;
for (const [rel, obj] of writes) {
  const f = path.join(C, `${rel}.json`), json = canonicalJson(obj);
  if (fs.existsSync(f) && fs.readFileSync(f, 'utf8') === json) continue;
  if (WRITE) fs.writeFileSync(f, json);
  wrote++;
  if (!WRITE) console.log(`would write content/${rel}.json`);
}
console.log(`tower-fit: ${wrote} files ${WRITE ? 'written' : 'to write'}${WRITE ? '' : ' (dry run; pass --write)'}`);
