// The Thornwarren built up (docs/proposals/scarletwastes-rebuild.md, Part 1): the wall at four storeys, its
// towers, the airliner, the shanties, the Cages, and the wrecks out along the road.
//
//   node scripts/content/thornwarren-rebuild.mjs [--write]
//
// It runs after scripts/build-scarletwastes.mjs, which lays the bare region, and can be run again: it writes the
// same files each time. Every id stays; a tile takes a new role.
//
// A shanty, a tower, the airliner and a wreck are SEALED tiles: a `building_type` with no `is_building`, so none
// claims a map code (the reason is on the wall in build-scarletwastes.mjs), and a blocked connection on every
// side somebody would step in from. Which form a shanty takes is a roll off its tile, so its line of prose is
// picked by the same roll and says what's drawn.
//
// ⚠ WHAT STAYS OPEN IS WORKED OUT, NOT LISTED. Any tile a quest, person, spawn, door, generator or script names
// is left alone, as is a building's own step, and at the end every open tile in the town has to be reachable
// from the North Gate or nothing is written.

import fs from 'node:fs';
import path from 'node:path';
import { CONTENT_DIR, REPO_ROOT, canonicalJson } from './lib.mjs';
import { assignBuildingMarkers, edgesToExits, projectEdges } from './derive.mjs';

const WRITE = process.argv.includes('--write');
const REGION = 'region_scarletwastes', GRID = 'gen_region_region_scarletwastes';
const X0 = 1038, X1 = 1054, Y0 = 968, Y1 = 984, GX = 1046;       // the wall's box, and the column both gates stand on
const idOf = (x, y) => `zone_scw_${x}_${y}`;
const dirOf = (t) => path.join(CONTENT_DIR, t);
const load = (t) => new Map(fs.readdirSync(dirOf(t)).filter((f) => f.endsWith('.json')).map((f) => [f.slice(0, -5), JSON.parse(fs.readFileSync(path.join(dirOf(t), f), 'utf8'))]));

const zones = load('zones'), conns = load('connections'), out = new Map();     // out: 'table/id' -> row
const before = new Map([...zones].map(([k, z]) => [k, canonicalJson(z)])), prose = new Map([...zones].map(([k, z]) => [k, z.description]));
const at = (x, y) => zones.get(idOf(x, y));
const put = (t, row) => { out.set(`${t}/${row.id}`, row); return row; };

// ── What has to stay open ──
const LANE = (x, y) => x === GX || x === X1 - 1 || x === X0 + 1 || y === 976 || y === Y0 + 1 || y === Y1 - 1;
const PLACES = new Set(['1048,974', '1048,976', '1044,976', '1044,978', '1045,976', '1047,976', '1048,978', '1045,977',
  '1044,977', '1048,975', '1048,977']);        // the last three are the only way into a yard behind them
const named = new Map();
{
  const SKIP = new Set(['zones', 'connections', 'power_zones', 'building_models']);
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p); } else if (/\.(js|mjs|json)$/.test(e.name)) files.push(p); } };
  for (const e of fs.readdirSync(CONTENT_DIR, { withFileTypes: true })) if (e.isDirectory() && !SKIP.has(e.name)) walk(path.join(CONTENT_DIR, e.name));
  for (const d of ['plugins', 'server', 'client/shared']) walk(path.join(REPO_ROOT, d));
  files.push(path.join(REPO_ROOT, 'scripts/build-thornwarren-people.mjs'));
  for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/zone_scw_\d+_\d+/g)) if (!named.has(m[0])) named.set(m[0], path.relative(REPO_ROOT, f).replace(/\\/g, '/'));
}
const steps = new Set();
for (const z of zones.values()) if (z.flags?.facade && z.flags.region_id === REGION) for (const n of Object.values(z.exits || {}).flat()) steps.add(n);

// ── The prose ──
const WALL = [
  ['Wreckage stacked four storeys high: lorries on buses on bales of crushed cars, with thorn as thick as your leg grown through all of it and over the top. Old cuts in the thorn have closed over, knotted and shut.', /broad and twice his height/],
  ['A wall of wrecks, and the thorn that holds them up. You could take a lorry out and the thorn would keep the shape of it. The wrecks were piled here. The thorn was grown, on purpose, for years.', /^Trained thorn, dense/],
  ['Buses and freight boxes piled higher than a house and laced together with living thorn. In one place somebody cut a way in, and it has grown back closed and ugly.', /^Thick thorn, twice head/],
  ['Half an airliner\'s hull laid along the top of a row of crushed cars, with grey thorn grown in at one window and out at the next. Skulls hang off the front of it, facing out.', /^Grey thorn twice a man/],
  ['Stacked lorries with their grilles outward, like teeth. Thorn comes up between them in stems as thick as a man\'s arm, with spines as long as your hand.', /^A wall of thorn woven/],
  ['Wrecks and girders to four times your height, bristling with sharpened rail. The thorn has grown right through it, and the thorn bristles too.', /^A hedge of thorn/],
  ['The wall is wreckage here, and the thorn in it is alive. Something hit it hard once and left a hole, and the thorn has filled the hole.', /^The thorn here has been grown/],
];
const TOWER = 'A watchtower of freight boxes stood on end, bound round with scaffold and thorn, with a ring of plate at the top and a fire burning in it. Skulls look out over the red. Somebody up there coughs, and pours something hot.';
const GATE_TOWER = 'Boxes, plate and thorn, stacked up to a watch fire. Half of a great iron face leans out from it over the road, with a burning eye as wide as a cartwheel, and meets its other half in the middle.';
// by form, in the order of SHACKS in glass/models/thornwarren.js
const SHANTY = [
  'Freight boxes stacked on freight boxes, none of them square to the one below, and a family in each. The spikes on the roof have washing on them.',
  'A bus stood on its nose in the red ground, with a ladder up the aisle and a room at every third row of seats. There are curtains in the top windows, and somebody has hemmed them.',
  'Crushed cars stacked ten deep with a room dug out of the middle. A skull hangs over the way in, and a pair of very small boots stands under it.',
  'A road tanker on the ground with a stovepipe through the top. Somebody has cut a window in the side of it and put beans to soak on the sill.',
  'Half an aircraft, set down at an angle and shored up with cars. There\'s hide laced across the open end, and a lamp behind the hide.',
  'A flatbed trailer that won\'t roll again, roofed in hide stretched over a ridge pole. The hide is patched with smaller hide, very neatly.',
  'A tower of poles and salvaged planking over a freight box, lashed with cable. It creaks all day. Somebody up there is singing to a baby and doesn\'t mind who hears.',
  'Drainpipes big enough to stand in, two down and one across the top, with hide over the ends. A string of small bones knocks in the wind.',
];
const COUNTRY = {
  'Bone Hall': [3, 'Ribs as high as a house, standing in a row in the red ground with a skull at the end of them. Nobody killed it and nobody built it. Somebody does sweep it.'],
  'Road Gibbets': [3, 'Two iron posts by the road with a cage swinging from each, and old bones in the cages. They\'re cattle bones. You have to get close to see that.'],
  'Buried Lorry': [2, 'A lorry that went into the sand nose first, trailer and all, and got no further. The cab is full to the windscreen. Somebody has had the wheels, the wiring and the seats.'],
  'Skull Totem': [2, 'Three skulls up the front of a post of engine blocks, one over another, with a fire burning on top. The fire has never been seen to go out, and there\'s a stack of cut wood behind the post.'],
  'Standing Wing': [4, 'An aircraft\'s wing stood on its end in the red rock, taller than a house, with cars leant against the foot of it. The wind gets a low note out of it that carries for miles.'],
};
const DRESSING = [
  [1045, 966, 'Skull Totem', 'east'], [1047, 966, 'Road Gibbets', 'west'], [1048, 966, 'Buried Lorry', 'south'], [1050, 966, 'Bone Hall', 'south'], [1045, 964, 'Buried Lorry', 'east'],
  [1052, 964, 'Bone Hall', 'east'], [1054, 962, 'Skull Totem', 'west'], [1052, 960, 'Buried Lorry', 'east'], [1054, 959, 'Standing Wing', 'west'], [1058, 964, 'Bone Hall', 'west'],
  [1050, 958, 'Road Gibbets', 'north'], [1044, 958, 'Bone Hall', 'north'], [1036, 958, 'Skull Totem', 'north'], [1040, 956, 'Standing Wing', 'south'], [1042, 962, 'Standing Wing', 'east'],
  [1045, 987, 'Skull Totem', 'north'], [1047, 987, 'Road Gibbets', 'north'], [1050, 988, 'Standing Wing', 'north'], [1041, 988, 'Bone Hall', 'north'],
];

// ── 1. The wall, its corners and the gates' flanks ──
// `entrance` on a wall tile is the way out, which is how the model knows which side to bristle on.
const outward = (x, y) => (y === Y0 ? 'north' : y === Y1 ? 'south' : x === X0 ? 'west' : 'east');
let wall = 0, towers = 0;
for (let x = X0; x <= X1; x++) for (let y = Y0; y <= Y1; y++) {
  if (!((x === X0 || x === X1 || y === Y0 || y === Y1)) || (x === GX && (y === Y0 || y === Y1))) continue;
  const z = at(x, y), corner = (x === X0 || x === X1) && (y === Y0 || y === Y1), flank = Math.abs(x - GX) === 1 && (y === Y0 || y === Y1);
  if (z?.flags?.building_type !== 'ruins') throw new Error(`${x},${y} isn't a wall tile: ${z?.name}`);
  const name = corner ? 'Thorn Tower' : flank ? `${y === Y0 ? 'North' : 'Sally'} Gate ${x < GX ? 'West' : 'East'} Tower` : 'The Thorn Wall';
  z.name = name;
  Object.assign(z.flags, { building_name: name, floors: corner || flank ? 6 : 4, entrance: outward(x, y) });
  if (corner || flank) { z.description = corner ? TOWER : GATE_TOWER; towers++; } else {
    const hit = WALL.find(([, was]) => was.test(z.description));
    if (hit) z.description = hit[0]; else if (!WALL.some(([now]) => now === z.description)) z.description = WALL[(x * 5 + y * 3) % WALL.length][0];
    wall++;
  }
}

// ── 2. The sealed tiles ──
const { rollOf } = await (async () => { const { loadWindshield } = await import('../shapes/dom-stub.mjs'); await loadWindshield(); return import('../../client/game/js/panels/glass/scrap-kit.js'); })();
const seedOf = (x, y) => (x + 512) * 73 + (y + 512) * 149;        // the sweep's own (windshield.js)
const sealed = new Set();
function seal(x, y, name, entrance, floors, description) {
  const z = at(x, y), was = z.flags;
  z.name = name; z.description = description; z.ambient_events = [];
  z.flags = { building_name: name, building_type: 'ruins', entrance, floors, no_spawn: true, radiation: was.radiation, region_id: REGION, terrain: was.terrain, ...(was.lawless ? { lawless: true } : {}) };
  delete z.marker;
  sealed.add(z.id);
}
const PLANE = [1045, 974], CAGES = [1047, 970];
const isOurs = (z) => ['Scrap Shanty', 'The Fallen Airliner', 'The Cages'].includes(z.flags.building_name);
const kept = [], shanties = [], yards = [];
for (let x = X0 + 1; x < X1; x++) for (let y = Y0 + 1; y < Y1; y++) {
  const z = at(x, y), k = `${x},${y}`;
  if (z.flags.facade && !isOurs(z)) continue;
  if (k === `${CAGES}` || k === `${PLANE}`) continue;
  const why = LANE(x, y) ? 'lane' : PLACES.has(k) ? 'a named place' : steps.has(z.id) && !isOurs(z) ? 'a door\'s step' : named.has(z.id) ? named.get(z.id) : null;
  if (why) { if (why !== 'lane') kept.push(`${k} (${why})`); if (sealed.has(z.id)) throw new Error(k); continue; }
  shanties.push([x, y]);
}
// Not solid: YARDS of them stay open ground, so there's somewhere to step off a lane into. Picked by a roll on the
// tile, and only beside ground that's already open, so none is a hole nobody can reach.
const YARDS = 34, hash = (x, y) => rollOf(seedOf(x, y) + 7)(3);
const sealedAt = (x, y) => !(x > X0 && x < X1 && y > Y0 && y < Y1) || at(x, y).flags.facade || shanties.some(([a, b]) => a === x && b === y) || (x === PLANE[0] && y === PLANE[1]) || (x === CAGES[0] && y === CAGES[1]);
for (const [x, y] of [...shanties].sort((a, b) => hash(...a) - hash(...b))) {
  if (yards.length >= YARDS) break;
  const n = Object.values({ a: [0, -1], b: [1, 0], c: [0, 1], d: [-1, 0] }).filter(([dx, dy]) => !sealedAt(x + dx, y + dy)).length;
  if (n < 1 || n > 2) continue;
  shanties.splice(shanties.findIndex(([a, b]) => a === x && b === y), 1); yards.push([x, y]);
}
// the nearest way that isn't built on, so a shanty's front is toward somebody
const isOpen = (x, y) => x > X0 && x < X1 && y > Y0 && y < Y1 && !at(x, y).flags.facade && !shanties.some(([a, b]) => a === x && b === y) && !(x === PLANE[0] && y === PLANE[1]) && !(x === CAGES[0] && y === CAGES[1]);
const DIRS = { north: [0, -1], east: [1, 0], south: [0, 1], west: [-1, 0] };
const frontOf = (x, y) => { let best = null; for (const [d, [dx, dy]] of Object.entries(DIRS)) for (let n = 1; n < 9; n++) if (isOpen(x + dx * n, y + dy * n)) { if (!best || n < best[1]) best = [d, n]; break; } return best ? best[0] : 'south'; };
const fronts = shanties.map(([x, y]) => frontOf(x, y));
shanties.forEach(([x, y], i) => seal(x, y, 'Scrap Shanty', fronts[i], 2, SHANTY[Math.floor(rollOf(seedOf(x, y))(1) * 8)]));
if (named.has(idOf(...PLANE)) || LANE(...PLANE)) throw new Error('the airliner\'s tile is wanted');
seal(...PLANE, 'The Fallen Airliner', 'east', 10, 'An airliner came down here nose first and was never moved. It still stands on its nose, forty metres up to a crown of fire in the tail, with cages hung off the wings. The town is tied to it with cable. Or it\'s tied to the town.');
for (const [x, y, name, ent] of DRESSING) {
  const z = at(x, y);
  if (named.has(z.id) || steps.has(z.id)) throw new Error(`${x},${y} is wanted by ${named.get(z.id) || 'a door'}`);
  if (/road|water|lava/.test(z.flags.terrain || '') || (z.flags.building_type && z.flags.building_name !== name) || z.flags.landform === 'cliff') throw new Error(`${x},${y} can't take a wreck: ${z.flags.terrain} ${z.flags.building_name || ''}`);
  seal(x, y, name, ent, ...COUNTRY[name]);
}

// ── 3. The Cages ──
const ROOM = 'zone_thorn_cages', UTIL = `zone_util_${ROOM}`, MAP = 'map_int_thorn_cages', NAME = 'The Cages', FACADE = idOf(...CAGES), STREET = idOf(GX, CAGES[1]);
{
  const f = at(...CAGES);
  f.name = NAME;
  f.description = 'Seven iron cages on a crane, hung at seven heights over a lock-up made of freight boxes. They turn a little in the wind. A broom leans by the door, and somebody has swept the ground under every one of them.';
  f.ambient_events = ['A cage turns on its chain, all the way round one way and then all the way back.', 'A cup on a long pole goes up to a cage and comes down empty.', 'Somebody greases a winch, and tries it, and greases it again.'];
  f.flags = { building_name: NAME, building_type: 'cages', entrance: 'west', facade: true, floors: 5, is_building: true, no_spawn: true, radiation: 12, region_id: REGION, world_exit_zone: STREET };
  const room = { ambient_theme: 'indoors', map_id: MAP, parent_zone: FACADE, grid_x: 0, grid_y: 0 };
  zones.set(ROOM, { ...room, id: ROOM, grid_z: 0, name: NAME,
    description: 'Iron cages hang on chains from the roof, each the height of a man, with a winch to let them down. There\'s fresh straw in every one and a clean blanket folded on the straw. The bars are filed smooth at shoulder height, where people lean. Soup comes round twice a day, and it\'s the soup everybody gets.',
    ambient_events: ['A cage turns a little on its chain, and turns back.', 'A tin cup goes up on a long pole and comes down empty.', 'The winch is greased. It didn\'t need it.', 'Straw is forked out of an empty cage and fresh straw is forked in.'],
    flags: { building_name: NAME, building_type: 'cages', floor: 'metal', is_building: true, is_interior: true, region_id: REGION, room: { w: 10.4, d: 5.4, h: 3.2, face: 270, doors: { west: 0 }, street_door: { kind: 'grille', w: 1.3 }, stairwell: { wall: 'right', at: 1.4 }, finish: 'plain', ground: 'concrete', studio: false, balcony: false, tone: { wall: '#5a3c2a', ceiling: '#2c231d', trim: '#2a1e16' },
      decor: { rug: false, downlights: [], walls: [{ kind: 'sheet', hex: '#6a4632', rib: '#7a5238', trim: '#2a1e16' }], lamps: [-3.2, 0, 3.2].map((along) => ({ along, hex: '#ff9a3c', wall: 'back', y: 2.1, k: 0.75, tint: [1.3, 0.78, 0.4] })) } }, world_exit_zone: FACADE } });
  zones.set(UTIL, { ...room, id: UTIL, grid_z: -1, name: `${NAME} — Utility Room`, ambient_events: [],
    description: zones.get('zone_util_zone_thorn_physic').description, flags: { floor: 'dirt', is_interior: true, region_id: REGION, world_exit_zone: FACADE } });
  put('maps', { entry_zone_id: ROOM, id: MAP, name: NAME, parent_zone_id: FACADE });
  const link = (id, a, b, dir, o) => { const c = { a, b, blocked: false, dir, id, lockable: false, one_way: false, ...o }; conns.set(id, c); put('connections', c); };
  link('conn_thorn_cages_in', FACADE, ROOM, 'east', { lockable: true });
  link('conn_thorn_cages_down', ROOM, UTIL, 'down', { one_way: true }); link('conn_thorn_cages_up', UTIL, ROOM, 'up', { one_way: true });
  const JB = `gen_${UTIL}`;
  put('generators', { capacity_kw: 5000, city_generator_id: GRID, connection_range: 0, flags: {}, fuel_burn_rate: 0, fuel_remaining: 0, fuel_type: null, generator_type: 'junction_box', id: JB, name: `${NAME} — Utility Room Junction Box`, owner_id: null, zone_id: UTIL });
  for (const [id, name] of [[ROOM, NAME], [UTIL, `${NAME} — Utility Room`]]) put('power_zones', { capacity_kw: 1000, flags: {}, generator_id: JB, id, max_capacity_kw: 1000, name, source_type: 'junction_box' });
  put('power_zones', { capacity_kw: 10000, flags: {}, generator_id: GRID, id: FACADE, max_capacity_kw: 1000, name: NAME, source_type: 'city_grid' });
  const furn = (id, zone_id, name, description, o = {}) => put('furniture', { description, flags: {}, hp: null, hp_max: null, id, light_type: null, lumen_output: null, name, object_type: 'furniture', power_draw_kw: null, price: 0, zone_id, ...o });
  furn(`furn_jbox_${UTIL}`, UTIL, 'junction box', 'A junction box in a steel cabinet, wired shut. The feed comes off the Bank. Somebody has hung a spare blanket over it to air.', { flags: { destructible: true, generator_id: JB }, hp: 1200, hp_max: 1200, light_type: 'lamp', object_type: 'junction_box', power_draw_kw: 0 });
  furn(`furn_light_${ROOM}`, ROOM, 'a row of oil lamps', 'Oil lamps along one wall, turned low. They\'re left lit all night, since it\'s worse waking up in one of these in the dark.', { light_type: 'oil', lumen_output: 1100, object_type: 'light', power_draw_kw: 0 });
  const cage = (n, x, name, d) => furn(`furn_thorn_cage_${n}`, ROOM, name, d, { flags: { aliases: 'cage,cages,bars', look: { arche: 'prop', form: 'cage', wear: 0.8 }, spot: { at: [x, 3.9], turn: 0 } } });
  cage(1, -4.1, 'the end cage', 'Welded rail and a floor of plate, hung off the roof on a truck chain. The straw is fresh. The door is held with a pin as long as your hand, on the outside.');
  cage(2, -2.3, 'a hanging cage', 'Room to stand up in, and just about to lie down in if you bend your knees. Somebody has scratched a noughts and crosses game into the floor plate, and somebody else has finished it.');
  cage(3, 2.3, 'the low cage', 'This one hangs lower than the rest, and has a step cut from a tyre in front of it. It\'s for people who can\'t manage the climb.');
  cage(4, 4.1, 'an empty cage', 'Empty, and swept out. The blanket is folded square on the straw with a cup upside down on top of it.');
  furn('furn_thorn_cages_crate', ROOM, 'the property crate', 'A slatted crate with a lid, for what people had on them when they came in. Everything in it is tied up in bundles, and each bundle has a tag with a drawing of its owner on it.', { flags: { aliases: 'crate,property,bundles,box', look: { arche: 'store', form: 'crate', wear: 0.7, wood: '#6b4a30' }, spot: { at: [0.9, 4.7], turn: 0 } } });
  furn('furn_thorn_cages_stool', ROOM, 'a bench with a cushion', 'A short bench by the winch, with a cushion on it. The cushion has been re-covered at least twice.', { flags: { aliases: 'bench,cushion', interactions: ['sit'], look: { arche: 'bench', dims: [1.1, 0.42, 0.46], form: 'bench' }, spot: { at: [-0.9, 4.2], turn: 0 } } });
}

// ── 4. The walls round what's sealed, then every exit off the projected graph ──
const pairKey = (a, b) => [a, b].sort().join('~');
const inBox = (z) => z.map_id === 'map_world' && (z.grid_z ?? 0) === 0 && z.grid_x >= 1030 && z.grid_x <= 1062 && z.grid_y >= 950 && z.grid_y <= 992;
const byPair = new Map([...conns.values()].map((c) => [pairKey(c.a, c.b), c]));
const all = () => [...zones.values()];
let walls = 0;
for (const e of projectEdges(all(), [...conns.values()]).edges) {
  if (e.kind !== 'grid' || !(sealed.has(e.from_zone) || sealed.has(e.to_zone))) continue;
  if (byPair.has(pairKey(e.from_zone, e.to_zone))) continue;
  const a = zones.get(e.from_zone), b = zones.get(e.to_zone), first = a.grid_x < b.grid_x || a.grid_y < b.grid_y ? a : b, second = first === a ? b : a, dir = first.grid_x === second.grid_x ? 'south' : 'east';
  const c = { a: first.id, b: second.id, blocked: true, dir, id: `conn_${first.id.replace(/^zone_/, '')}_${dir}`, lockable: false, one_way: false };
  if (conns.has(c.id)) throw new Error(`${c.id} already exists and joins something else`);
  conns.set(c.id, c); byPair.set(pairKey(c.a, c.b), c); put('connections', c); walls++;
}
const g = projectEdges(all(), [...conns.values()]);
const ours = new Set([...conns.values()].filter((c) => /^conn_scw_\d+_\d+_(east|south)$/.test(c.id)).map((c) => c.id)), idle = g.unusedBlocks.filter((id) => ours.has(id));
for (const id of idle) conns.delete(id);                           // a facade blocks its own sides, so a file there walls nothing
const exits = edgesToExits(projectEdges(all(), [...conns.values()]).edges);
for (const z of zones.values()) if (inBox(z) || z.id === ROOM || z.id === UTIL) z.exits = exits.get(z.id) || {};
const { markers, collisions } = assignBuildingMarkers(all());
if (collisions.length) throw new Error(`map codes clash: ${JSON.stringify(collisions.slice(0, 3))}`);
at(...CAGES).marker = markers.get(FACADE);

// ── 5. Can you still get everywhere? ──
const start = idOf(GX, Y0 + 1), seen = new Set([start]), queue = [start];
while (queue.length) for (const n of Object.values(zones.get(queue.shift())?.exits || {}).flat()) { const z = zones.get(n); if (z && inBox(z) && z.grid_x > X0 && z.grid_x < X1 && z.grid_y > Y0 && z.grid_y < Y1 && !seen.has(n)) { seen.add(n); queue.push(n); } }
const lost = [], open = [];
for (let x = X0 + 1; x < X1; x++) for (let y = Y0 + 1; y < Y1; y++) if (!sealed.has(idOf(x, y))) { open.push(idOf(x, y)); if (!seen.has(idOf(x, y))) lost.push(`${x},${y} ${at(x, y).name}`); }
if (lost.length) throw new Error(`cut off: ${lost.join('; ')}`);
for (const [x, y] of DRESSING) for (const [dx, dy] of Object.values(DIRS)) { const n = at(x + dx, y + dy); if (n && !sealed.has(n.id) && !n.flags.building_type && n.flags.landform !== 'cliff' && !Object.keys(n.exits).length) throw new Error(`${n.id} is walled in`); }
for (const id of sealed) if (Object.keys(zones.get(id).exits).length) throw new Error(`${id} still has a way in`);

// ── 6. Write ──
for (const z of zones.values()) { const s = canonicalJson(z); if (before.get(z.id) !== s) { if (prose.get(z.id) !== z.description && (/—/.test(z.description) || z.description.length > 300)) throw new Error(`${z.id}: check the prose (${z.description.length})`); out.set(`zones/${z.id}`, z); } }
const forms = [0, 0, 0, 0, 0, 0, 0, 0]; for (const [x, y] of shanties) forms[Math.floor(rollOf(seedOf(x, y))(1) * 8)]++;
console.log(`${wall} wall, ${towers} towers, ${shanties.length} shanties (${yards.length} tiles left as yards; by form: ${forms.join(' ')}), ${DRESSING.length} wrecks outside, ${NAME} at ${CAGES} (map code ${at(...CAGES).marker}); ${walls} new walls, ${idle.length} idle ones dropped`);
console.log(`left open for a reason: ${kept.join('; ')}`);
console.log(`${open.length} open or enterable town tiles, all reachable from the North Gate; ${out.size} file(s) to write`);
if (!WRITE) { console.log('(dry run; pass --write)'); process.exit(0); }
for (const [k, row] of out) fs.writeFileSync(path.join(CONTENT_DIR, `${k}.json`), canonicalJson(row), 'utf8');
for (const id of idle) { const p = path.join(dirOf('connections'), `${id}.json`); if (fs.existsSync(p)) fs.unlinkSync(p); }
console.log('written');
process.exit(0);
