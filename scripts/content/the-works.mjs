/**
 * THE WORKS: three heavy works on the old South Gate ground behind Golden Goose Gardens, the
 * streets between them, and Salvage Rites moved down from Ironside Street to sit beside them.
 *
 *   node scripts/content/the-works.mjs [--dry-run]
 *
 * The Slagworks (a deco foundry), the Frosthouse (coolant and cryo-gas) and the Press (stamping and
 * munitions) are three of the city's biggest employers: still running, long past their best
 * (docs/proposals/the-works.md). The block they stand on, x 912-919 and y 918-923, was rough grass
 * between the arena's yard and the south wall, with Old Coldwater's shacks along its east edge.
 *
 * ⚠ THE PLAN IS client/shared/works-plan.js. Tiles, types, markers and the three streets come from
 * there, and the GLASS arms read the same table. Change a building there, never here.
 *
 * ⚠ GRID COORDINATES. Every tile is looked up by grid_x and grid_y, because east of column 914 a
 * zone's id is one less than its grid x and column 914 is zone_seam_914_*.
 *
 * ⚠ SIX TILES, ONE DOOR, THREE TIMES. Each works is a 3 by 2 block: the door tile is a facade made by
 * authorBuilding, and the other five are sealed the way Golden Goose Gardens' are (slush-fund.mjs): a
 * name, the tile's `building_type` from the plan, `floors`, `entrance: north`, empty exits and no
 * `is_building`, so the map shows one code for the block. Every neighbour's exit into them goes.
 *
 * ⚠ SALVAGE RITES KEEPS ITS IDS. Its rooms, map, keeper and furniture are re-parented onto the new
 * door tile at 915,922; its old tile at 919,906 on Ironside Street becomes a vacant plot. Its model
 * is bound by name, so it follows. Run after slush-fund.mjs, which no longer writes the Yard.
 *
 * ⚠ Run `node scripts/content/mint-connections.mjs --write` afterwards. The rooms' Stage specs are
 * written here too, after authorBuilding, every run; there's no separate rooms script.
 *
 * Idempotent: every id derives from the plan or the tile, so a re-run is an upsert.
 */
import fs from 'node:fs';
import { authorBuilding, loadContentStore, VENDOR_GRAPH } from './halcyon/lib.mjs';
import { WORKS, worksTiles, STREET, LANE } from '../../client/shared/works-plan.js';
import { execSync } from 'node:child_process';
import { buildingGraph, buildingLayout, zoneSpecOf } from '../../client/shared/building-graph.js';

const DRY = process.argv.includes('--dry-run');
const store = loadContentStore();
const REGION = 'region_coldwater';
const DISTRICT = 'industrial';

// ── the grid ────────────────────────────────────────────────────────────────────────────────────
const byGrid = new Map();
for (const z of store.all('zones')) {
  if (z.map_id === 'map_world' && (z.grid_z ?? 0) === 0 && Number.isFinite(z.grid_x)) byGrid.set(`${z.grid_x},${z.grid_y}`, z.id);
}
const at = (x, y) => {
  const id = byGrid.get(`${x},${y}`);
  if (!id) throw new Error(`no world tile at ${x},${y}`);
  return id;
};
const DIRS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };

const TILES = worksTiles();
const SEALED = new Set(TILES.filter((t) => !t.door).map((t) => `${t.gx},${t.gy}`));
const DOORS = new Set(TILES.filter((t) => t.door).map((t) => `${t.gx},${t.gy}`));
const SALVAGE = [915, 922];
DOORS.add(SALVAGE.join(','));

// The site must still be open ground, or one of these belongs to somebody else's plan now.
for (const t of TILES) {
  const z = store.get('zones', at(t.gx, t.gy));
  const name = WORKS[t.key].name;
  if ((z.flags?.is_building || z.flags?.building_type) && z.flags?.building_name !== name) {
    throw new Error(`${t.gx},${t.gy} (${z.id}) is already ${z.name}; the site has been built on since this file was written`);
  }
}

// ── the ground ──────────────────────────────────────────────────────────────────────────────────
// Every walkable tile of the block: [x, y, name, terrain, description, ambient_events?, extra flags?]
// Everything that isn't a street is `dirt`: packed, oil-soaked yard ground. GLASS draws dirt as its own
// ground (the `dirt` biome) with yard clutter on it, where gravel and concrete drew desert or a slab.
const HAMMER = 'A drop hammer lands inside the Press. The ground jumps, and every tin roof along the fence rattles.';
const FOG = 'Freezing fog rolls out from under the Frosthouse dock doors and settles knee-deep in the street.';
const SODIUM = 'A sodium floodlight over the Slagworks gate buzzes, dims and comes back up.';
const ICE = 'A sheet of ice slides off a pipe on the Frosthouse wall and smashes in the road.';
const GROUND = [
  [912, 918, STREET.name, 'road',
    'The west end of Clinker Street, where it leaves Meltwater Row. Grit and cinders are ground into the paving. To the south-east the Frosthouse stands blank and grey behind its pipes, and the Slagworks stacks rise over everything further on.',
    [HAMMER, SODIUM]],
  [913, 918, STREET.name, 'road',
    'Clinker Street, along the front of the Frosthouse. The road is black ice in a strip under its pipes, gritted at the edges and nowhere else. Torn lagging hangs off the overhead mains in wet grey strips.',
    [FOG, ICE, HAMMER]],
  [914, 918, STREET.name, 'road',
    'Clinker Street outside the Frosthouse gate. A steel door in a concrete wall, a call button and a stencilled board of shift times. The condenser fans on the roof roar day and night. The street runs on east into the arena\'s yard.',
    [FOG, ICE, 'The compressors inside the Frosthouse thud, steady as a pulse.']],
  [915, 918, 'The Yard', 'dirt',
    'The yard behind the Gardens\' west stand, gravel and frozen puddles. Two lagged coolant mains on steel trestles cross it from the Frosthouse to the ice plant, low enough to duck under. Sacks of rock salt are stacked under a tarp against the wall.',
    [FOG, 'Something knocks inside the coolant mains overhead and runs off toward the arena.']],
  [916, 918, 'The Yard', 'dirt',
    'The yard under the Gardens\' south gable. The resurfacer\'s roller door opens onto it, and the scrapings are tipped in a heap against the wall that the staff call the nest egg. Ladle Lane runs south between the works.',
    [HAMMER, SODIUM]],
  [917, 918, 'The Yard', 'dirt',
    'The east end of the arena\'s yard, where team coaches back in. A square of bare concrete has the sawn-off stubs of a booth\'s anchor bolts in it. The Slagworks wall goes up on the south side, concrete and riveted steel.',
    [SODIUM, 'Steam rolls out of a vent low in the Slagworks wall and drifts across the yard.']],
  [918, 918, 'Where the Weigh Was', 'dirt',
    'Two long scars in the rockcrete where the weighbridge plates were lifted out. The Slagworks gate is on the south side: bronze doors under a stepped sunburst gone green, sodium lamps either side. The weigh-house is still standing at the top of the lay-by.',
    [SODIUM, 'A shift bell goes inside the Slagworks, and a line of people in grey overalls files in through the gate.']],
  [912, 919, 'The Cylinder Dock', 'dirt',
    'A loading dock along the Frosthouse\'s west wall, its timber edge splintered and patched with plate. Battered steel cryo-cylinders stand chained in rows waiting for trucks, frost round every valve. The dock doors leak fog onto the ground.',
    [FOG, 'A cylinder vents with a shriek and a white plume, and then stops.']],
  [912, 920, 'The Cylinder Dock', 'dirt',
    'The south end of the cylinder dock. A forklift with no forks is parked against the wall. The concrete is cracked from the cold, and black ice fills the cracks. Empty cylinders lie on their sides on a rack, waiting to go back in.',
    [FOG, ICE]],
  [912, 921, 'The Sidings', 'dirt',
    'Rail sidings behind the Frosthouse, rusted to the sleepers. The rear racks stand here unwatched: steel frames of full coolant canisters, rimed white. Somebody has cut the padlocks off one rack and left the chain on the ground.',
    [FOG, 'Someone in rags lifts a canister off the rack, swears at the cold of it, and runs.'], { scavenging_table_id: 'scav_frost_racks' }],
  [913, 921, 'The Sidings', 'dirt',
    'Old rail sidings between the works and the south wall. The rails are rusted into the gravel and a wagon with no wheels sits on blocks. A slag heap gone grey and hard leans against the buffers.',
    [HAMMER]],
  [914, 921, 'The Sidings', 'dirt',
    'The sidings behind the Frosthouse\'s south wall. A rank of rusted spherical tanks stands on legs along the wall, each one weeping brown streaks down its side. The gravel under them is white with frost.',
    [ICE, 'A tank on the Frosthouse wall pings as it cools.']],
  [915, 921, 'The Sidings', 'dirt',
    'Gravel and slag between the Frosthouse and Salvage Rites. A buffer stop marks the end of the last siding. Ladle Lane is east.',
    [HAMMER]],
  [912, 922, 'The Sidings', 'dirt',
    'The sidings near the South Lock, where the rails used to run out through the wall. The gap in the wall is bricked up now. Slag heaps stand along the old line like spoil from a dig.',
    []],
  [913, 922, 'The Sidings', 'dirt',
    'A slag heap the size of a house, grey and glassy where it cooled. Paths go over it, worn by people picking through it for iron. The south wall is close behind.',
    [HAMMER], { scavenging_table_id: 'scav_industrial_salvage' }],
  [914, 922, 'The Sidings', 'dirt',
    'Rusted sidings behind Salvage Rites. Crushed car bales are stacked against its fence two high, and a grabber crane leans over them from the yard. The south wall is close behind.',
    []],
  [912, 923, 'The Sidings', 'dirt',
    'The sidings at the foot of the south wall. The wall is high here and streaked black with soot from the stacks. Nothing grows.',
    []],
  [913, 923, 'The Sidings', 'dirt',
    'A dead end of gravel against the south wall, where the slag gets tipped. Fresh slag steams in the cold. The ground is warm through your boots.',
    ['A truck backs up and tips a load of slag. It steams and ticks.']],
  [914, 923, 'The Sidings', 'dirt',
    'Gravel along the south wall behind Salvage Rites. Bits of cars too small to bale have been thrown over the fence and left.',
    []],
  [915, 923, 'The Scrap Heap', 'dirt',
    'The heap behind Salvage Rites, where the yard dumps what it won\'t buy. Door panels, a bath, a cooker with no front. Ladle Lane is east, and the south wall is behind.',
    [HAMMER]],
  [916, 919, LANE.name, 'road',
    'The top of Ladle Lane, between the Frosthouse and the Slagworks. Heat comes off the Slagworks wall on one side and cold off the Frosthouse on the other, and the lane is wet between them. The arena\'s yard is north.',
    [FOG, SODIUM]],
  [916, 920, LANE.name, 'road',
    'Ladle Lane, between the works. The arched furnace windows down the Slagworks wing glow orange through grimy glass. A grit bin by the kerb has been empty for years.',
    [HAMMER, 'The furnace windows flare brighter for a minute as a melt is tapped.']],
  [916, 921, LANE.name, 'road',
    'Ladle Lane at the Press gate, which is east: a steel door in dark brick under a faded stencil, THE PRESS, NO VISITORS. Over the roofs a crane bridge carries glowing billets from the Slagworks across to it. The Sidings are west.',
    [HAMMER, 'The crane bridge screeches along its rails over the roofs with a billet swinging under it.']],
  [916, 922, LANE.name, 'road',
    'Ladle Lane by the gate of Salvage Rites, which is west, its chain-link gate open as always. The Press wall is east: dark brick patched with steel plate, with an old safety mural peeling off it.',
    [HAMMER]],
  [916, 923, LANE.name, 'road',
    'The bottom of Ladle Lane, against the south wall. The lane stops at the wall. The Press\'s slag ground is east and the scrap heap behind Salvage Rites is west.',
    [HAMMER, 'The whole lane shakes when the hammers land. Grit runs down the face of the wall.']],
  [917, 923, 'The Slag Ground', 'dirt',
    'Black slag and cinders under the south wall, behind the Press. Spoiled billets lie where they were tipped, rusting. The Press\'s back wall is north, its sawtooth roof patched with tarps.',
    [HAMMER]],
  [918, 923, 'The Slag Ground', 'dirt',
    'Cinders behind the Press, warm underfoot. A conveyor comes out through the Press wall and drops offcuts into a skip that nobody has emptied. The south wall is right behind.',
    [HAMMER, 'A run of offcuts clatters off the conveyor into the skip.']],
  [919, 923, 'The Slag Ground', 'dirt',
    'The corner where the Press, the south wall and the slum fence meet. The fence has been cut here and wired shut so often it is mostly wire. Spotlights from the Press sweep across it.',
    [HAMMER, 'A spotlight stops on the fence for a moment, then moves on.']],
];

for (const [x, y, name, terrain, description, ambient = [], extra = {}] of GROUND) {
  const id = at(x, y), prev = store.get('zones', id);
  const flags = { ...(prev.flags || {}) };
  // ground carries no building: an earlier plan put the Press on row 923
  for (const k of ['scavenging_table_id', 'building_name', 'building_type', 'floors', 'entrance', 'is_building', 'facade', 'world_exit_zone']) delete flags[k];
  Object.assign(flags, {
    terrain, region_id: REGION,
    district: y === 918 && x >= 915 ? (flags.district || 'ashway') : DISTRICT,
    ...(terrain === 'road' ? { street_life: true } : {}),
    ...extra,
  });
  store.patch('zones', id, { name, description, flags, ambient_theme: 'city', ambient_events: ambient });
}

// Exits: a walkable tile in the block links to every walkable neighbour in it, and toward a tile
// outside the block it keeps what it had at HEAD (an earlier run may have sealed it since), and so
// does the tile outside. Facades and sealed tiles take no link from here. The Curtain's flag on
// row 923 is kept from HEAD the same way.
const head = (id) => {
  try { return JSON.parse(execSync(`git show HEAD:content/zones/${id}.json`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString()); } catch { return null; }
};
const OPP = { north: 'south', south: 'north', east: 'west', west: 'east' };
const inBlock = (x, y) => x >= 912 && x <= 919 && y >= 918 && y <= 923;
const walkable = (x, y) => !SEALED.has(`${x},${y}`) && !DOORS.has(`${x},${y}`);
for (const [x, y] of GROUND) {
  const id = at(x, y), was = head(id) || store.get('zones', id);
  const exits = {};
  for (const [dir, [ox, oy]] of Object.entries(DIRS)) {
    const nx = x + ox, ny = y + oy;
    if (inBlock(nx, ny)) { if (walkable(nx, ny)) exits[dir] = at(nx, ny); continue; }
    const out = byGrid.get(`${nx},${ny}`);
    if (!out || was.exits?.[dir] !== out) continue;
    exits[dir] = out;
    const o = store.get('zones', out), oWas = head(out);
    if (oWas?.exits?.[OPP[dir]] === id && o.exits?.[OPP[dir]] !== id) store.patch('zones', out, { exits: { ...o.exits, [OPP[dir]]: id } });
  }
  const flags = store.get('zones', id).flags;
  store.patch('zones', id, { exits, ...(was.flags?.curtain && !flags.curtain ? { flags: { ...flags, curtain: true } } : {}) });
}

// ── the sealed tiles ────────────────────────────────────────────────────────────────────────────
const SEAL_TEXT = {
  slagworks: {
    '0,0': 'The Slagworks\' west wing: riveted steel on a concrete plinth, and a row of tall arched windows glowing orange from the furnaces.',
    '2,0': 'The Slagworks\' east wing over the slum fence. Steam rolls out of its low vents into the alleys of the shacks.',
    '0,1': 'The back of the Slagworks\' west wing on Ladle Lane, its arched furnace windows lit orange.',
    '1,1': 'The back of the Slagworks\' main block, where the crane bridge leaves the wall for the Press.',
    '2,1': 'The Slagworks\' south-east corner, rust running down the concrete from every rivet line.',
  },
  frosthouse: {
    '0,0': 'The Frosthouse\'s west end over the cylinder dock: concrete with no windows, and a wall of condenser fans roaring behind a grille.',
    '2,0': 'The Frosthouse\'s east end, where the coolant mains leave it for the arena on steel trestles.',
    '0,1': 'The back of the Frosthouse, cracked concrete with rust bleeding out of the joints.',
    '1,1': 'The Frosthouse\'s compressor hall, its roof a forest of frosted pipes.',
    '2,1': 'The Frosthouse\'s south-east corner, where a rank of rusted spherical tanks stands against the wall.',
  },
  press: {
    '1,0': 'The Press\'s hammer shop, close behind the Slagworks. The crane bridge comes over the gap between them onto its roof.',
    '2,0': 'The Press\'s east bay against the slum fence. Its scrap hoppers overflow along the fence under the spotlights.',
    '0,1': 'The Press\'s west end on Ladle Lane: dark brick patched with scrap plate, and a faded safety mural peeling off it.',
    '1,1': 'The back of the Press, under a sawtooth roof with half its skylights tarped over. The ground shakes every ten seconds.',
    '2,1': 'The Press\'s south-east corner by the fence. Offcut hoppers spill jagged steel against the chain-link.',
  },
};
let stripped = 0;
for (const t of TILES.filter((u) => !u.door)) {
  const id = at(t.gx, t.gy);
  const b = WORKS[t.key];
  const prev = store.get('zones', id);
  const flags = { ...(prev.flags || {}) };
  for (const k of ['terrain', 'scavenging_table_id', 'street_life', 'is_building', 'facade', 'world_exit_zone']) delete flags[k];
  Object.assign(flags, { district: DISTRICT, region_id: REGION, building_name: b.name, building_type: t.type, floors: t.floors ?? b.floors, entrance: t.facing || 'north' });
  const next = { ...prev, name: b.name, description: SEAL_TEXT[t.key][`${t.bc},${t.br}`], flags, exits: {}, ambient_theme: 'urban', ambient_events: [] };
  delete next.marker;
  store.put('zones', next);
  for (const z of store.all('zones')) {
    if (z.id === id) continue;
    const links = Object.entries(z.exits || {}).filter(([, to]) => to === id);
    if (!links.length) continue;
    const exits = { ...z.exits };
    for (const [dir] of links) delete exits[dir];
    store.patch('zones', z.id, { exits });
    stripped += links.length;
  }
  if (store.get('power_zones', id)) store.patch('power_zones', id, { name: b.name });
}

// ── the rooms' Stage specs ──────────────────────────────────────────────────────────────────────
const base = { balcony: false, studio: false };
const strips = (us, vs, o = {}) => us.flatMap((u) => vs.map((v) => ({ at: [u, v], len: o.len || 1.8, along: 'u', ...(o.cage ? { cage: true } : {}) })));
const spec = (w, d, h, ground, tone, decor = {}, more = {}) => ({ ...base, face: 0, w, d, h, ground, tone, decor: { rug: false, ...decor }, ...more });
const SLAG_TONE = { wall: '#6e655a', trim: '#3c6f63', ceiling: '#3a3632', accent: '#d9822b' };
const FROST_TONE = { wall: '#9aa3a6', trim: '#5b6e78', ceiling: '#7c8487', accent: '#cfe6f0' };
const PRESS_TONE = { wall: '#6b3e30', trim: '#3b3f42', ceiling: '#4a4d50', accent: '#d8b030' };
const brickDado = (hex, trim) => ({ walls: { kind: 'brick', hex, y1: 2.2, trim } });

// ── the workers ─────────────────────────────────────────────────────────────────────────────────
// Day shifts on the works' own clock. The works never stop; these are the people you'll find there.
const days = (from, to) => ({ mon: [{ from, to }], tue: [{ from, to }], wed: [{ from, to }], thu: [{ from, to }], fri: [{ from, to }], sat: [{ from, to }], sun: [] });
const worker = (n) => {
  store.patch('npcs', n.id, {
    id: n.id, name: n.name, sex: n.sex, description: n.description,
    npc_type: 'npc', faction: null, hp: 40, hp_max: 40,
    home_zone: n.home, work_zone_id: n.work,
    behaviour_graph: VENDOR_GRAPH,
    dialogue_tree: n.dialogue,
    chitchat: n.chitchat, banter: [], home_activities: [],
    flags: { clothing_layers: n.clothing },
    vendor_shop_name: null, vendor_inventory: [], vendor_schedule: n.schedule,
    vendor_restock_rate: 0, vendor_stock_size: 0,
    studio_zone_id: null, wander_zones: [], wanders: 0,
  });
};
const greet = (first, text, known, familiar, options) => ({
  text, text_by_relation: { first, known, familiar },
  options: [...options, { label: 'Never mind.', next: 'bye', enabled: true, actions: [], conditions: [] }],
});
const back = [{ label: 'Something else.', next: 'root' }];

// ── a shift (plugins/work): the five response verbs every venue shares, in the works' own words ──
const shift = (role, wage, employer, boss, clockIn, events) => ({ role, wage, employer_npc: employer, boss, clock_in_line: clockIn, events });

// authorBuilding MERGES a room's exits, so a room that moved would keep its old door. Each run
// clears them first (keeping the utility room's `down`, which authorUtilityRoom owns).
for (const z of store.all('zones')) {
  if (!/^zone_(slagworks|frosthouse|press)_/.test(z.id)) continue;
  store.patch('zones', z.id, { exits: z.exits?.down ? { down: z.exits.down } : {} });
}

// ══ THE SLAGWORKS ═══════════════════════════════════════════════════════════════════════════════
const slagDoor = TILES.find((t) => t.key === 'slagworks' && t.door);
const slag = await authorBuilding(store, {
  slug: 'slagworks', name: WORKS.slagworks.name, type: 'slagworks',
  facadeId: at(slagDoor.gx, slagDoor.gy), streetId: at(slagDoor.gx, slagDoor.gy - 1),
  entrance: 'north', floors: WORKS.slagworks.floors, marker: WORKS.slagworks.marker, district: DISTRICT,
  facade: {
    bgColor: '#2a2420', color: '#d9822b',
    description: 'A stepped deco block of poured concrete rising between riveted steel wings, with bronze sunbursts over the gate gone green and rust running down the stone. Three fluted stacks with scrubber rings vent grey haze. Tall arched windows down the wings glow orange from the furnaces.',
  },
  rooms: [
    { key: 'office', name: 'Time Office', floor: 'concrete',
      description: 'A low room inside the bronze doors with a clocking-in machine on the wall and racks of cards beside it. A counter with a hatch, a kettle on a filing cabinet, and a board of shift rotas with names crossed out. The casting floor is south.' },
    { key: 'casting', name: 'Casting Floor', floor: 'concrete', from: 'office', dir: 'south',
      description: 'A hall the height of a church, dim except for the furnaces. Ladles of white metal swing along overhead and pour into moulds in rows on the floor. The heat comes at you in waves. The furnace bays are west and the ingot line east.' },
    { key: 'bays', name: 'Furnace Bays', floor: 'concrete', from: 'casting', dir: 'west',
      description: 'Three induction hearths in brick housings, their doors glowing at the seams. A tapping platform runs along them, and the arched windows above look out onto Ladle Lane through grime. Everything is coated in black grit.' },
    { key: 'line', name: 'Ingot Line', floor: 'metal', from: 'casting', dir: 'east',
      description: 'A conveyor carries white-hot ingots out of the moulds, and jointed robot arms lift them off and stack them to cool. Half the arms are patched with welds of a different colour. A hoist on the crane rail takes the stacks out south over the alley.' },
  ],
  utility: {
    name: 'Plant Room', floor: 'concrete',
    description: 'Under the time office: the works\' junction box, a bank of transformers humming, and cable trays running off toward the furnaces. It is hot down here and smells of dust.',
  },
  lights: {
    casting: { name: 'the floodlights', description: 'Sodium floodlights high on the roof trusses, amber, half of them dead.', lumens: 9000 },
    bays: { name: 'the bay lamps', description: 'Caged lamps over the tapping platform, filmed with grit.', lumens: 3000 },
    line: { name: 'the line lights', description: 'Strip lights along the conveyor, the tubes yellow with age.', lumens: 4000 },
  },
  props: [
    { key: 'clock', room: 'office', name: 'the clocking-in machine', objectType: 'decoration',
      description: 'A steel time clock on the wall with a rack of cards either side. It stamps the time with a bang you can hear from the street.',
      flags: { aliases: ['clock', 'time clock', 'clocking-in machine', 'cards', 'rack'], look: { arche: 'prop', form: 'cabinet', dims: [0.6, 0.35, 1.6] }, spot: { wall: 'left', along: 2.5 } } },
    { key: 'rota', room: 'office', name: 'the rota board', objectType: 'decoration',
      description: 'A board of shift rotas, three shifts a day and every day of the week, names written in and crossed out in different pens.',
      flags: { aliases: ['rota', 'board', 'rotas', 'shift board'], look: { arche: 'store', form: 'shelves', dims: [2.4, 0.2, 1.6] }, spot: { wall: 'right', along: 3 } } },
    { key: 'ladle', room: 'casting', name: 'the ladle', objectType: 'decoration',
      description: 'A steel ladle the size of a car hanging off the crane, lined with brick and crusted with old slag at the lip.',
      flags: { aliases: ['ladle', 'crane', 'metal'], look: { arche: 'prop', form: 'vat', dims: [2.2, 2.2, 2.4] }, spot: { at: [0, 9], turn: 0 } } },
    { key: 'moulds', room: 'casting', name: 'the moulds', objectType: 'decoration',
      description: 'Iron moulds in rows on the floor, some still red with the metal setting in them. Don\'t touch.',
      flags: { aliases: ['moulds', 'mould', 'molds', 'ingots'], look: { arche: 'small', form: 'box', dims: [6, 1.2, 0.5] }, spot: { at: [0, 15], turn: 90 } } },
    { key: 'hearth', room: 'bays', name: 'the hearths', objectType: 'decoration',
      description: 'Three induction hearths in brick housings, the doors glowing at the seams and the cooling pipes sweating.',
      flags: { aliases: ['hearth', 'hearths', 'furnace', 'furnaces', 'doors'], look: { arche: 'prop', form: 'tank', dims: [3, 2, 3], wear: 0.9 }, spot: { wall: 'left', along: 11 } } },
    { key: 'arms', room: 'line', name: 'the robot arms', objectType: 'decoration',
      description: 'Jointed arms along the conveyor that lift the ingots off and stack them. One stops now and then, and somebody hits it with a bar.',
      flags: { aliases: ['arms', 'robot arms', 'robots', 'conveyor', 'line'], look: { arche: 'prop', form: 'manifold', dims: [1.8, 0.9, 1.9] }, spot: { wall: 'right', along: 10 } } },
  ],
});
store.patch('furniture', `furn_light_zone_slagworks_office`, { name: 'the office lights', description: 'Two strip lights over the counter, one of them flickering.' });
const S = (k) => `zone_slagworks_${k}`;
const ROOMS = {
  [S('office')]: spec(12, 8, 4, 'concrete', SLAG_TONE, { strips: strips([-3, 3], [4]) }, { street_door: { kind: 'swing', w: 2.4 } }),
  [S('casting')]: spec(26, 22, 8, 'concrete', SLAG_TONE, { strips: strips([-8, 0, 8], [6, 15], { cage: true }) }),
  [S('bays')]: spec(12, 22, 8, 'concrete', SLAG_TONE, { strips: strips([0], [6, 15], { cage: true }) }),
  [S('line')]: spec(12, 22, 7, 'concrete', SLAG_TONE, { strips: strips([0], [6, 15]) }),
};
worker({
  id: 'npc_slag_saltmarsh', name: 'Wynne Saltmarsh', sex: 'female', home: S('office'), work: S('office'), schedule: days(6, 18),
  description: 'A tall woman in her fifties in a grey works coat with a pencil behind each ear. Reading glasses on a cord, steel toecaps, a clipboard she never puts down. She keeps the time office and the rota, and she knows who\'s late.',
  clothing: ['a grey works coat', 'a heavy jumper', 'work trousers', 'steel toecap boots'],
  chitchat: ['Saltmarsh crosses a name off the rota and writes another one in.', 'She stamps a card in the clock with the heel of her hand.', 'She fills the kettle and switches it on without looking.'],
  dialogue: {
    root: greet(
      'The woman at the hatch looks up from a clipboard.\n\n"Wynne Saltmarsh. I run the time office. If you\'re after work, there\'s raking on the casting floor most days. If you\'re after anything else, I can\'t help you."',
      '"Help you?"', '"Back again. Floor\'s that way."', '"Morning. You on today?"',
      [{ label: 'What do you make here?', next: 'place' }, { label: 'Is there work?', next: 'work' }, { label: 'Is it safe?', next: 'safe' }]),
    place: { text: '"Steel. Ingots, mostly. They go across the alley to the Press, or out on trucks." She taps the wall. "This place is older than anybody working in it. It still pours every day."', options: back },
    work: { text: '"Slag raking on the casting floor. You keep the floor clear and you don\'t get in the way of the ladles. Pay\'s by the shift. Type work when you\'re in there and the foreman\'ll sort you out."', options: back },
    safe: { text: '"No." She goes back to the clipboard. "Wear the boots and don\'t stand under anything."', options: back },
    bye: { text: '"Clock in or clear off, love."', options: [] },
  },
});
worker({
  id: 'npc_slag_kettley', name: 'Odhran Kettley', sex: 'male', home: S('casting'), work: S('casting'), schedule: days(7, 19),
  description: 'A thickset man in a silvered heat coat open at the front, a visor pushed up on his head and a face red from the furnaces. His forearms are shiny with old burns. He watches the ladles and shouts over the noise.',
  clothing: ['a silvered heat coat', 'a singlet', 'leather trousers', 'heavy boots', 'a visor'],
  chitchat: ['Kettley waves a ladle along with both arms and shouts a number.', 'He wipes his face with a rag and looks up at the crane.', 'He kicks a lump of slag off the walkway into the pit.'],
  dialogue: {
    root: greet(
      'A big man in a heat coat turns and squints at you through the haze.\n\n"Kettley. Melter. You can\'t stand there, mate, that\'s where the ladle comes down."',
      '"Mind your feet."', '"You again. Stay behind the yellow line."', '"Alright? Good to have you."',
      [{ label: 'What are you pouring?', next: 'pour' }, { label: 'Where does it all go?', next: 'go' }]),
    pour: { text: '"Scrap steel, mostly. Half of it comes from Salvage Rites down the lane. Melt it, pour it, ship it."', options: back },
    go: { text: '"Over the alley to the Press. They stamp it into plate and shell cases. Don\'t ask me who for."', options: back },
    bye: { text: '"Go on, then. Mind the ladle."', options: [] },
  },
});
worker({
  id: 'npc_slag_penhallow', name: 'Yusra Penhallow', sex: 'female', home: S('line'), work: S('line'), schedule: days(14, 23),
  description: 'A wiry woman in blue overalls with a tool belt slung low and a welding mask hanging off it. Her hair is tied up in a scarf. She has a tablet in one hand and a long steel bar in the other for when the arms jam.',
  clothing: ['blue overalls', 'a headscarf', 'a tool belt', 'rubber-soled boots'],
  chitchat: ['Penhallow taps her tablet, frowns, and hits a robot arm with the bar. It starts again.', 'She tightens something on an arm\'s elbow with a long spanner.', 'She counts the stack and writes the number on her glove.'],
  dialogue: {
    root: greet(
      'The woman by the conveyor glances at you, then back at the arms.\n\n"Yusra. I keep this line running. Sort of. Don\'t touch the arms, they don\'t know you\'re there."',
      '"Yeah?"', '"Hi again. Arm three\'s playing up, so stand back."', '"Oh, hey. Come to watch me hit things?"',
      [{ label: 'How old are these arms?', next: 'arms' }]),
    arms: { text: '"Older than me. The parts don\'t exist any more, so I make them." She shows you a joint welded in three colours. "That\'s most of the job."', options: back },
    bye: { text: '"See you."', options: [] },
  },
});
{
  const z = store.get('zones', S('casting'));
  store.patch('zones', S('casting'), { flags: { ...z.flags, work_venue: shift('slag raker', 75, 'npc_slag_kettley', 'Kettley',
    '$HANDLE takes a long rake off the wall and goes out onto the casting floor.',
    [
      { id: 'rake', verb: 'serve', stat: 'brawn', difficulty: 5,
        prompt: 'Slag is piling up round the moulds. <b>serve</b> the floor: get it raked into the pit.',
        nailed: 'You rake the floor clean before the next pour. Kettley gives you a nod through the haze.',
        botched: 'You can\'t keep up. The next pour has to wait while somebody else clears it.' },
      { id: 'tally', verb: 'bill', stat: 'brains', difficulty: 5,
        prompt: 'Kettley shouts for the mould count before the trucks go. <b>bill</b> it: count the moulds.',
        nailed: 'You count the rows and get it right first time. He writes it on his arm.',
        botched: 'You count a row twice. The truck leaves short and somebody gets a phone call.' },
      { id: 'splash', verb: 'douse', stat: 'reflexes', difficulty: 6,
        prompt: '<span class="text-red">Metal has splashed over the mould and the pallet under it is burning.</span> <b>douse</b> it.',
        nailed: 'You get sand on it before it spreads. Just smoke and a bad smell.',
        botched: 'It takes the next pallet too before the sand goes on. The floor stops for ten minutes.' },
      { id: 'new_lad', verb: 'soothe', stat: 'cool', difficulty: 5,
        prompt: 'The new lad on the next rake froze when the ladle swung over. <b>soothe</b> him before he walks.',
        nailed: 'You talk to him until his hands stop shaking. He picks the rake back up.',
        botched: 'You tell him to get a grip. He leaves his rake on the floor and goes home.' },
      { id: 'gawkers', verb: 'bounce', stat: 'brawn|cool', difficulty: 6,
        prompt: 'Two kids from the shacks have got in through a vent to watch the pour. <b>bounce</b> them out before they get burnt.',
        nailed: 'You walk them back out to the lane. They\'ll be back, but not today.',
        botched: 'They run the wrong way, under the crane. Everything stops and Kettley goes purple.' },
    ]) } });
}

// ══ THE FROSTHOUSE ══════════════════════════════════════════════════════════════════════════════
const frostDoor = TILES.find((t) => t.key === 'frosthouse' && t.door);
await authorBuilding(store, {
  slug: 'frosthouse', name: WORKS.frosthouse.name, roomName: 'Frosthouse', type: 'frosthouse',
  facadeId: at(frostDoor.gx, frostDoor.gy), streetId: at(frostDoor.gx, frostDoor.gy - 1),
  entrance: 'north', floors: WORKS.frosthouse.floors, marker: WORKS.frosthouse.marker, district: DISTRICT,
  facade: {
    bgColor: '#262c30', color: '#cfe6f0',
    description: 'A windowless block of stained grey concrete wrapped in frosted silver pipes, with rusted spherical tanks along its walls and a wall of condenser fans roaring at one end. Torn insulation hangs off the pipes in strips. A steel door in the middle has a call button and a board of shift times.',
  },
  rooms: [
    { key: 'office', name: 'Gate Office', floor: 'linoleum',
      description: 'A small office inside the steel door, kept warm by a fan heater. A desk, a time clock, a cork board of safety notices and a window into the compressor hall. Your breath fogs by the door. The hall is south.' },
    { key: 'hall', name: 'Compressor Hall', floor: 'concrete', from: 'office', dir: 'south',
      description: 'A row of piston compressors the size of buses, thudding in turn. Frosted pipes run off them in every direction, and the air is cold enough to hurt. A gauge board covers the north wall. The filling dock is west.' },
    { key: 'dock', name: 'Filling Dock', floor: 'concrete', from: 'hall', dir: 'west',
      description: 'A long shed where battered steel cylinders are filled on a rickety rack of manifolds, then wheeled out onto the dock. Fog pours out under the dock doors. Every surface is slippery with frost.' },
  ],
  utility: {
    name: 'Switch Room', floor: 'concrete',
    description: 'Under the gate office: the junction box and the compressors\' starters, each in a steel cabinet with a big red handle. It hums and it is the only warm room in the building.',
  },
  lights: {
    hall: { name: 'the hall lamps', description: 'Caged lamps along the roof beams, white, with frost on the cages.', lumens: 7000 },
    dock: { name: 'the dock lights', description: 'Strip lights over the manifolds, and a floodlight over the dock doors.', lumens: 4000 },
  },
  props: [
    { key: 'desk', room: 'office', name: 'the desk', objectType: 'furniture',
      description: 'A steel desk with a fan heater under it and a logbook open on top, the last entry in pencil because the pen froze.',
      flags: { aliases: ['desk', 'logbook', 'heater', 'fan heater'], interactions: ['sit'], look: { arche: 'surface', form: 'desk', dims: [1.6, 0.7, 0.76] }, spot: { at: [2, 4], turn: 0 } } },
    { key: 'compressor', room: 'hall', name: 'the compressors', objectType: 'decoration',
      description: 'Piston compressors in a row, each with a flywheel taller than you. They thud in turn, and the floor thuds with them.',
      flags: { aliases: ['compressors', 'compressor', 'flywheel', 'pistons'], look: { arche: 'prop', form: 'tank', dims: [3, 2, 2.6], wear: 0.8 }, spot: { wall: 'left', along: 12 } } },
    { key: 'gauges', room: 'hall', name: 'the gauge board', objectType: 'decoration',
      description: 'A board of dials and lamps along the north wall. Several dials are past the red line and have tape over them.',
      flags: { aliases: ['gauges', 'gauge board', 'dials', 'board', 'lamps'], look: { arche: 'prop', form: 'manifold', dims: [4, 0.6, 2] }, spot: { wall: 'front', along: -6 } } },
    { key: 'manifold', room: 'dock', name: 'the filling manifold', objectType: 'decoration',
      description: 'A rack of valves and hoses where the cylinders are filled, white with frost. One valve leaks a steady hiss.',
      flags: { aliases: ['manifold', 'valves', 'hoses', 'rack'], look: { arche: 'prop', form: 'manifold', dims: [3, 0.9, 1.9] }, spot: { wall: 'right', along: 8 } } },
    { key: 'cylinders', room: 'dock', name: 'the cylinders', objectType: 'decoration',
      description: 'Rows of dented steel cryo-cylinders, some full and frosted, some empty and waiting. Each one has a chalk number on it.',
      flags: { aliases: ['cylinders', 'cylinder', 'tanks', 'bottles'], look: { arche: 'store', form: 'racking', dims: [4, 0.8, 2.2] }, spot: { wall: 'left', along: 10 } } },
  ],
});
const F = (k) => `zone_frosthouse_${k}`;
Object.assign(ROOMS, {
  [F('office')]: spec(10, 7, 3.4, 'concrete', FROST_TONE, { strips: strips([0], [3.5]) }, { street_door: { kind: 'swing', w: 1.6 } }),
  [F('hall')]: spec(28, 24, 8, 'concrete', FROST_TONE, { strips: strips([-9, 0, 9], [6, 16], { cage: true }) }),
  [F('dock')]: spec(14, 24, 6, 'concrete', FROST_TONE, { strips: strips([0], [6, 16]) }),
});
worker({
  id: 'npc_frost_fenn', name: 'Rosalind Fenn', sex: 'female', home: F('office'), work: F('dock'), schedule: days(6, 18),
  description: 'A short, solid woman in a padded parka with the Frosthouse stencil on the back, two pairs of gloves and a woolly hat. Her cheeks are chapped red. She walks the dock with a clipboard and a cylinder key on a chain round her neck.',
  clothing: ['a padded parka', 'two pairs of gloves', 'a woolly hat', 'thermal overalls', 'insulated boots'],
  chitchat: ['Fenn chalks a number on a cylinder and moves on to the next.', 'She bangs her gloves together and stamps her feet.', 'She shouts at somebody to shut the dock doors. Nobody does.'],
  dialogue: {
    root: greet(
      'The woman with the clipboard looks you up and down.\n\n"Ros Fenn, dock foreman. You here to load? We\'re always short on the dock. It\'s cold, but the pay\'s alright."',
      '"Yeah?"', '"Back for more frostbite?"', '"Hiya. Gloves on, come on."',
      [{ label: 'What do you fill these with?', next: 'gas' }, { label: 'Is there work?', next: 'work' }, { label: 'Who takes it all?', next: 'who' }]),
    gas: { text: '"Liquid nitrogen, freon, the heavy coolants. Don\'t open one. Don\'t lick one either. You\'d be surprised."', options: back },
    work: { text: '"Cylinder loading. Fill, check, wheel them out, chain them on the dock. Type work in here and I\'ll put you on."', options: back },
    who: { text: '"The arena\'s the big one, that\'s the mains out the front. The rest goes to anyone with a machine that runs hot. Half the city, basically."', options: back },
    bye: { text: '"Shut the door on your way out. Nobody ever does."', options: [] },
  },
});
worker({
  id: 'npc_frost_clough', name: 'Thaddeus Clough', sex: 'male', home: F('hall'), work: F('hall'), schedule: days(14, 23),
  description: 'A long, stooped man in his sixties in a quilted boilersuit and ear defenders, a torch and a stethoscope round his neck. His moustache has frost in it. He listens to the compressors one at a time with the stethoscope pressed to the casing.',
  clothing: ['a quilted boilersuit', 'ear defenders', 'a knitted balaclava rolled up', 'rubber boots'],
  chitchat: ['Clough presses the stethoscope to a compressor and shuts his eyes.', 'He taps a gauge with a fingernail, sighs, and puts a bit more tape on it.', 'He lifts one ear defender, listens to the hall, and puts it back.'],
  dialogue: {
    root: greet(
      'An old man with a stethoscope lifts one ear defender.\n\n"Sorry? Oh. Thad Clough, engineer. I keep these running. They\'re older than I am, so it\'s a full-time job."',
      '"What?"', '"Hello again. Number four\'s knocking, can you hear it?"', '"Ah, hello. Pull up a crate."',
      [{ label: 'What\'s the stethoscope for?', next: 'steth' }, { label: 'What happens if they stop?', next: 'stop' }]),
    steth: { text: '"Listening for knocks. A bearing goes, you hear it a week before it breaks. The new sensors stopped working years ago. This doesn\'t."', options: back },
    stop: { text: '"The ice at the arena goes soft in about an hour. After that a lot of machines across town start running hot. So they don\'t stop."', options: back },
    bye: { text: 'He puts the ear defender back and turns to the next compressor.', options: [] },
  },
});
{
  const z = store.get('zones', F('dock'));
  store.patch('zones', F('dock'), { flags: { ...z.flags, work_venue: shift('cylinder loader', 70, 'npc_frost_fenn', 'Fenn',
    '$HANDLE pulls on a second pair of gloves and goes to the filling rack.',
    [
      { id: 'load', verb: 'serve', stat: 'brawn', difficulty: 5,
        prompt: 'A truck is backed up to the dock and the driver\'s leaning on the horn. <b>serve</b> it: get the full cylinders loaded.',
        nailed: 'You chain the last one on and slap the tailgate. The truck pulls off on time.',
        botched: 'You fumble the chains with frozen hands. The driver loads the last two himself and tells Fenn.' },
      { id: 'tags', verb: 'bill', stat: 'brains', difficulty: 5,
        prompt: 'Fenn wants the cylinder numbers matched to the dockets. <b>bill</b> them before the truck leaves.',
        nailed: 'Every number matches its docket. Fenn ticks the sheet and doesn\'t check it.',
        botched: 'Freon goes out on a nitrogen docket. Somebody across town is going to have a bad afternoon.' },
      { id: 'leak', verb: 'douse', stat: 'reflexes', difficulty: 6,
        prompt: '<span class="text-red">A valve on the manifold has burst and it\'s spraying a white jet across the dock.</span> <b>douse</b> it: shut it off.',
        nailed: 'You get to the isolation valve and wind it shut. Your glove is stuck to it for a minute.',
        botched: 'You go for the wrong valve first. The whole rack frosts over and filling stops for twenty minutes.' },
      { id: 'cold', verb: 'soothe', stat: 'cool', difficulty: 4,
        prompt: 'The lad next to you can\'t feel his fingers and he\'s scared. <b>soothe</b> him and get him to the office heater.',
        nailed: 'You walk him to the heater and keep him talking. His fingers come back, sore and red.',
        botched: 'You tell him to man up. He goes home, and you load his rack as well as yours.' },
      { id: 'racks', verb: 'bounce', stat: 'brawn|cool', difficulty: 6,
        prompt: 'Somebody from the slums is lifting canisters off the rear racks on the Sidings. <b>bounce</b> them.',
        nailed: 'You shout and they drop it and run. The canister rolls back against the rack.',
        botched: 'They get away with two. Fenn writes it in the book next to your name.' },
    ]) } });
}

// ══ THE PRESS ═══════════════════════════════════════════════════════════════════════════════════
const pressDoor = TILES.find((t) => t.key === 'press' && t.door);
await authorBuilding(store, {
  slug: 'press', name: WORKS.press.name, type: 'press',
  facadeId: at(pressDoor.gx, pressDoor.gy), streetId: at(pressDoor.gx - 1, pressDoor.gy),
  entrance: pressDoor.facing, floors: WORKS.press.floors, marker: WORKS.press.marker, district: DISTRICT,
  facade: {
    bgColor: '#2a2220', color: '#d8b030',
    description: 'A long shed of dark brick and corrugated steel under a sawtooth roof, half its skylights broken and covered in sagging tarps. Scrap plates patch the walls. Faded safety murals and serial numbers peel off the loading doors. The ground shakes every ten seconds.',
  },
  rooms: [
    { key: 'office', name: 'Time Office', floor: 'concrete',
      description: 'A brick room off Ladle Lane with a time clock, a bench and a row of lockers with ear defenders hanging off the doors. A safety poster counts the days without an accident, and the number is a piece of card. The hammer floor is east.' },
    { key: 'floor', name: 'Hammer Floor', floor: 'concrete', from: 'office', dir: 'east',
      description: 'A long shop under riveted iron trusses and a broken sawtooth roof. Drop hammers stand in a row, each one slamming down on a glowing billet every ten seconds. You feel it in your teeth. The shell line is south, the hopper yard east.' },
    { key: 'shells', name: 'Shell Line', floor: 'concrete', from: 'floor', dir: 'south',
      description: 'Presses that draw steel cups into shell casings, one stage at a time, down a line of machines. Finished casings go into crates stencilled with numbers and no names. The air smells of hot oil.' },
    { key: 'hoppers', name: 'Hopper Yard', floor: 'concrete', from: 'floor', dir: 'east',
      description: 'An open yard against the slum fence where conveyors dump offcuts into big steel hoppers. They are always overflowing. Spotlights on poles sweep the fence, and the chain-link has been cut and wired shut many times.' },
  ],
  utility: {
    name: 'Pump Room', floor: 'concrete',
    description: 'Under the time office: the junction box and the hydraulic pumps for the hammers, thumping and leaking oil into a tray. It is loud even down here.',
  },
  lights: {
    floor: { name: 'the shop lights', description: 'Lamps hung off the trusses on chains, swinging a little every time a hammer lands.', lumens: 8000 },
    shells: { name: 'the line lights', description: 'Strip lights over the presses, one of them hanging by a single chain.', lumens: 4000 },
    hoppers: { name: 'the spotlights', description: 'Automated spotlights on poles that sweep the fence all night.', lumens: 6000 },
  },
  props: [
    { key: 'lockers', room: 'office', name: 'the lockers', objectType: 'furniture',
      description: 'A row of steel lockers, dented, with ear defenders hanging off half the doors and names on tape.',
      flags: { aliases: ['lockers', 'locker', 'ear defenders'], look: { arche: 'store', form: 'locker' }, spot: { wall: 'left', along: 2 } } },
    { key: 'poster', room: 'office', name: 'the safety poster', objectType: 'decoration',
      description: 'A safety poster counting the days without an accident. The number is a piece of card in a slot. Today it says 2.',
      flags: { aliases: ['poster', 'safety poster', 'sign', 'card'], look: { arche: 'store', form: 'shelves', dims: [1.2, 0.1, 0.9] }, spot: { wall: 'right', along: 3 } } },
    { key: 'hammers', room: 'floor', name: 'the drop hammers', objectType: 'decoration',
      description: 'Drop hammers in a row on concrete footings, each a block of steel the size of a van on two rails. They come down every ten seconds and the floor jumps.',
      flags: { aliases: ['hammers', 'hammer', 'drop hammers', 'billet', 'billets'], look: { arche: 'prop', form: 'tank', dims: [3, 2.4, 3.6], wear: 0.9 }, spot: { wall: 'left', along: 12 } } },
    { key: 'crates', room: 'shells', name: 'the shell crates', objectType: 'decoration',
      description: 'Wooden crates of finished casings, stencilled with lot numbers. None of them says who they\'re for.',
      flags: { aliases: ['crates', 'crate', 'casings', 'shells', 'shell cases'], look: { arche: 'store', form: 'crate' }, spot: { wall: 'back', along: -6 } } },
    { key: 'hopper', room: 'hoppers', name: 'the hoppers', objectType: 'decoration',
      description: 'Steel hoppers taller than you, heaped over the top with jagged offcuts and punch-outs. Bits fall off the top onto the ground every time a hammer lands.',
      flags: { aliases: ['hoppers', 'hopper', 'offcuts', 'scrap', 'punch-outs'], look: { arche: 'prop', form: 'vat', dims: [2.4, 2.4, 2.6] }, spot: { at: [0, 10], turn: 0 } } },
  ],
});
const P = (k) => `zone_press_${k}`;
Object.assign(ROOMS, {
  // the time office faces Ladle Lane (west), so its w runs north to south
  [P('office')]: spec(10, 7, 3.4, 'concrete', PRESS_TONE, { ...brickDado('#6b3e30', '#3b3f42'), strips: strips([0], [3.5]) }, { face: 270, street_door: { kind: 'swing', w: 1.6 } }),
  [P('floor')]: spec(26, 20, 8, 'concrete', PRESS_TONE, { ...brickDado('#5e3428', '#3b3f42'), strips: strips([-8, 0, 8], [5, 14], { cage: true }) }),
  [P('shells')]: spec(26, 9, 6, 'concrete', PRESS_TONE, { ...brickDado('#5e3428', '#3b3f42'), strips: strips([-8, 0, 8], [4.5]) }),
  [P('hoppers')]: spec(12, 20, 6, 'concrete', PRESS_TONE, {}, { open: true, parapet: 1.2 }),
});
worker({
  id: 'npc_press_brannigan', name: 'Nkechi Brannigan', sex: 'female', home: P('office'), work: P('hoppers'), schedule: days(6, 18),
  description: 'A broad-shouldered woman in a hi-vis tabard over a leather apron, ear defenders round her neck and a radio clipped to her chest. She has a scar through one eyebrow. She runs the hopper yard and talks loud, because everybody here is half deaf.',
  clothing: ['a hi-vis tabard', 'a leather apron', 'a fleece', 'work trousers', 'steel toecap boots'],
  chitchat: ['Brannigan shouts into her radio, waits, and shouts again.', 'She points a spotlight at the fence by hand and squints along it.', 'She kicks an offcut back into the hopper.'],
  dialogue: {
    root: greet(
      'A woman in hi-vis turns round and shouts over the hammers.\n\n"Nkechi Brannigan! I run the yard! You want work? I need sorters! Can\'t keep up with these hoppers!"',
      '"WHAT?"', '"You again! Grab some gloves!"', '"Alright! Good, I need you!"',
      [{ label: 'What\'s the job?', next: 'work' }, { label: 'What do you make here?', next: 'make' }, { label: 'Who comes through the fence?', next: 'fence' }]),
    work: { text: '"Sorting! Good steel back to the Slagworks, rubbish in the skip! Keep the fence clear! Type work in here and you\'re on!"', options: back },
    make: { text: '"Plate, girders, shell cases! Whatever comes in on the order! I don\'t read the orders!"', options: back },
    fence: { text: '"Everyone! Scavengers, kids, the Clonejackers when they want armour! They cut it, we wire it! Goes on forever!"', options: back },
    bye: { text: '"Ear defenders on next time!"', options: [] },
  },
});
worker({
  id: 'npc_press_huxtable', name: 'Sefton Huxtable', sex: 'male', home: P('floor'), work: P('floor'), schedule: days(7, 19),
  description: 'A small, wiry man in a sweat-dark vest and a leather apron, ear defenders clamped on and safety glasses taped at one arm. He works the hammer controls with a foot pedal and a lever and doesn\'t look away from the billet.',
  clothing: ['a vest', 'a leather apron', 'ear defenders', 'taped safety glasses', 'work trousers', 'steel toecap boots'],
  chitchat: ['Huxtable stamps the pedal. The hammer lands. He doesn\'t blink.', 'He turns a billet with long tongs and stamps again.', 'He holds up three fingers to somebody across the shop.'],
  dialogue: {
    root: greet(
      'The hammer man doesn\'t look round. Between strokes he says, "Sefton. Can\'t talk long. Stand back from the footing."',
      '"Yeah?"', '"Back from the footing, I said."', '"Alright. Watch this one."',
      [{ label: 'Doesn\'t the noise get to you?', next: 'noise' }]),
    noise: { text: '"What noise?" He grins. "I can\'t hear much any more. My wife says that\'s a blessing."', options: back },
    bye: { text: 'He nods and stamps the pedal.', options: [] },
  },
});
worker({
  id: 'npc_press_mewes', name: 'Lucan Mewes', sex: 'male', home: P('hoppers'), work: P('hoppers'), schedule: { ...days(18, 23), sun: [{ from: 18, to: 23 }] },
  description: 'A young man in a security jacket two sizes too big, with a torch, a radio and no weapon. He sits on a crate by the spotlight controls and watches the fence. He looks like he hasn\'t slept.',
  clothing: ['a security jacket two sizes too big', 'a hoodie', 'jeans', 'trainers'],
  chitchat: ['Mewes swings a spotlight along the fence and back.', 'He yawns, rubs his eyes, and checks the fence again.', 'His radio crackles. He ignores it.'],
  dialogue: {
    root: greet(
      'The lad on the crate jumps when you speak.\n\n"Oh! Sorry. Lucan. I do the fence at night. You\'re not from the shacks, are you?"',
      '"Hi."', '"Hey. Quiet tonight. So far."', '"Oh, good, company."',
      [{ label: 'What do you do if someone gets through?', next: 'what' }]),
    what: { text: '"Shine the light on them and shout." He shrugs. "They don\'t pay me enough to do more than that. They\'re only after offcuts anyway."', options: back },
    bye: { text: '"See you. Mind the fence, it\'s sharp."', options: [] },
  },
});
{
  const z = store.get('zones', P('hoppers'));
  store.patch('zones', P('hoppers'), { flags: { ...z.flags, work_venue: shift('hopper sorter', 70, 'npc_press_brannigan', 'Brannigan',
    '$HANDLE pulls on a pair of cut-proof gloves and climbs up beside the hoppers.',
    [
      { id: 'sort', verb: 'serve', stat: 'brawn', difficulty: 5,
        prompt: 'The conveyor\'s dumping faster than the hopper can take it. <b>serve</b> it: sort the good steel out before it spills.',
        nailed: 'You pull the plate out by the armful and keep the hopper under the lip. Brannigan gives you a thumbs up.',
        botched: 'It spills over the top and across the yard. Everybody stops to shovel.' },
      { id: 'weigh', verb: 'bill', stat: 'brains', difficulty: 5,
        prompt: 'The Slagworks wants the weight of this load before it goes back over. <b>bill</b> it: read the scale and log it.',
        nailed: 'You read it, log it, and the crane takes it. Nobody argues.',
        botched: 'You log it a ton heavy. The Slagworks rings up and shouts at Brannigan, and she shouts at you.' },
      { id: 'sparks', verb: 'douse', stat: 'reflexes', difficulty: 6,
        prompt: '<span class="text-red">A hot offcut has landed in a drum of oily rags.</span> <b>douse</b> it.',
        nailed: 'You put the lid on the drum and it goes out. Brannigan moves the drum further away.',
        botched: 'It\'s burning properly by the time you get there. The extinguisher is empty. Somebody finds another one.' },
      { id: 'cut', verb: 'soothe', stat: 'cool', difficulty: 5,
        prompt: 'A sorter has opened his hand on an offcut and he\'s staring at it. <b>soothe</b> him and get him to the first aid box.',
        nailed: 'You wrap it and walk him to the office, talking the whole way. He\'ll need stitches. He\'ll be fine.',
        botched: 'You panic as much as he does. Brannigan has to come and deal with both of you.' },
      { id: 'fence', verb: 'bounce', stat: 'brawn|cool', difficulty: 6,
        prompt: 'The spotlight\'s found somebody halfway through the fence with an armful of plate. <b>bounce</b> them back out.',
        nailed: 'You walk at them shouting and they back off through the hole. Brannigan wires it shut again.',
        botched: 'They go through you and out with the plate. Next week somebody\'s wearing it as armour.' },
    ]) } });
}

// ── the Stage specs, on the rooms authorBuilding just wrote ─────────────────────────────────────
for (const [id, room] of Object.entries(ROOMS)) {
  const z = store.get('zones', id);
  store.patch('zones', id, { flags: { ...z.flags, room } });
}
// Rooms that span a hall have doors at the middle of the shared wall; the entry rooms sit at the
// middle of the hall's north wall. The plan has to draw cleanly or the Building Stage fails it.
{
  const zs = store.all('zones'), byId = new Map(zs.map((z) => [z.id, z]));
  const maps = store.all('maps');
  for (const mapId of ['map_int_slagworks', 'map_int_frosthouse', 'map_int_press']) {
    const graph = buildingGraph({ zones: zs.filter((z) => z.map_id === mapId || z.id === maps.find((m) => m.id === mapId)?.parent_zone_id), maps, specOf: (z) => zoneSpecOf(byId, z) }).get(mapId);
    const plan = buildingLayout(graph, { zones: zs, specOf: (z) => zoneSpecOf(byId, z) });
    if (plan.problems?.length) throw new Error(`${mapId}: the plan has problems: ${JSON.stringify(plan.problems)}`);
  }
}

// ── scavenging: the Press's hoppers over the fence, the Frosthouse's rear racks ──────────────────
store.patch('items', 'item_punched_blank', {
  id: 'item_punched_blank', name: 'punched blank', type: 'misc', value: 4, weight: 900, description: null, flags: {},
  tags: { metal: true, misc: true, description: 'A disc of steel punched out of a plate at the Press, the edge still sharp from the die. People in the shacks use them for washers, armour scales and throwing.' },
});
store.patch('items', 'item_coolant_canister', {
  id: 'item_coolant_canister', name: 'coolant canister', type: 'material', value: 24, weight: 3500, description: null, flags: {},
  tags: { material: true, description: 'A dented steel canister off the Frosthouse racks, frost round the valve and DO NOT VENT stencilled down the side. It\'s full, and the cold comes through your gloves.' },
});
store.patch('scavenging_tables', 'scav_press_hoppers', {
  id: 'scav_press_hoppers', name: 'The Press Hoppers', replenish_interval_seconds: 150, flags: {},
  fishing_bait_catches: [], fishing_monsters: [],
  messages: {
    broadcast: ['reaches through a cut in the fence and starts pulling steel off the hopper.'],
    player: [
      'You reach through a cut in the chain-link and work an offcut loose from the heap.',
      'The spotlight sweeps toward you. You flatten against the fence until it passes.',
      'A hammer lands inside and the whole heap shifts. Something sharp slides down toward your hand.',
    ],
    quiet: ['Nothing on this side of the heap but slivers.', 'The good pieces are out of reach.', 'The spotlight comes back and you pull your hand out.'],
  },
});
store.patch('scavenging_tables', 'scav_frost_racks', {
  id: 'scav_frost_racks', name: 'The Frosthouse Racks', replenish_interval_seconds: 180, flags: {},
  fishing_bait_catches: [], fishing_monsters: [],
  messages: {
    broadcast: ['goes along the rear racks, testing the canisters for one that isn\'t chained.'],
    player: [
      'You go along the rack trying canisters. The cold bites straight through your gloves.',
      'You touch a valve with a bare finger and it sticks. You pull it free and it stings.',
      'A sheet of frost slides off the rack onto your boots.',
    ],
    quiet: ['Everything here is chained down.', 'The canisters on this rack are empty.', 'Your fingers are too numb to work the chain.'],
  },
});
const SCAV = [
  ['scav_press_hoppers', 'item_punched_blank', 18, 3, 2],
  ['scav_press_hoppers', 'item_scrap_metal', 20, 2, 2],
  ['scav_press_hoppers', 'item_steel_plate', 12, 4, 1],
  ['scav_press_hoppers', 'item_cut_rebar', 8, 5, 1],
  ['scav_press_hoppers', 'item_scrap_armor', 2, 9, 1],
  ['scav_frost_racks', 'item_coolant_canister', 10, 6, 1],
  ['scav_frost_racks', 'item_cold_gasket', 8, 4, 1],
  ['scav_frost_racks', 'item_hydraulic_hose', 8, 5, 1],
  ['scav_frost_racks', 'item_pressure_gauge', 6, 6, 1],
  ['scav_frost_racks', 'item_valve_assembly', 5, 7, 1],
];
for (const [table, item, weight, difficulty, max] of SCAV) {
  if (!store.get('items', item)) throw new Error(`${item} doesn't exist`);
  const id = `scav_${item.replace(/^item_/, '')}_${table}`;
  store.patch('scavenging_table_items', id, { id, table_id: table, item_id: item, weight, difficulty, max_qty: max });
}
// The hoppers are scavenged from the slum side of the fence, at Under the Wall.
{
  const id = at(920, 923), z = store.get('zones', id);
  store.patch('zones', id, { flags: { ...z.flags, scavenging_table_id: 'scav_press_hoppers' } });
}

// ── Salvage Rites, from Ironside Street to Ladle Lane ───────────────────────────────────────────
const OLD_SR = 'zone_district_918_906';           // grid 919,906 on Ironside Street
const NEW_SR = at(...SALVAGE), LANE_SR = at(SALVAGE[0] + 1, SALVAGE[1]);
{
  const old = store.get('zones', OLD_SR);
  const wasStill = old.flags?.building_name === 'Salvage Rites';
  const prev = store.get('zones', NEW_SR);
  const flags = { ...(prev.flags || {}) };
  for (const k of ['terrain', 'scavenging_table_id', 'street_life']) delete flags[k];
  Object.assign(flags, {
    building_name: 'Salvage Rites', building_type: 'junkyard', district: DISTRICT, entrance: 'east',
    facade: true, floors: 2, is_building: true, region_id: REGION, world_exit_zone: LANE_SR,
  });
  store.patch('zones', NEW_SR, {
    name: 'Salvage Rites', marker: 'SR', bg_color: '#3a3026', color: '#c9a86a', ambient_theme: 'city', ambient_events: [],
    description: 'The face of Salvage Rites. A chain-link gate on a rolling track, wired with a hand-painted board: SALVAGE RITES · WE BUY ANYTHING · WE ASK NOTHING · CASH, NOT FEELINGS. Behind the mesh, bales of crushed car stand in uneven rows under a yellow grabber crane. The gate is open. It\'s always open.',
    exits: { east: LANE_SR, west: 'zone_junkyard_shack' }, flags,
  });
  const lane = store.get('zones', LANE_SR);
  store.patch('zones', LANE_SR, { exits: { ...lane.exits, west: NEW_SR } });
  store.patch('maps', 'map_int_junkyard', { parent_zone_id: NEW_SR, name: 'Salvage Rites' });
  for (const id of ['zone_junkyard_shack', 'zone_junkyard_yard', 'zone_util_junkyard']) {
    const z = store.get('zones', id);
    const exits = { ...z.exits };
    if (id === 'zone_junkyard_shack') exits.east = NEW_SR;
    store.patch('zones', id, { parent_zone: NEW_SR, exits, flags: { ...z.flags, world_exit_zone: NEW_SR } });
  }
  store.patch('connections', 'conn_salvage_rites_west', { id: 'conn_salvage_rites_west', a: NEW_SR, b: 'zone_junkyard_shack', dir: 'west', blocked: false, lockable: false, one_way: false });

  // The old tile on Ironside Street: a vacant plot, fenced, to let. Lever Lane and Ironside both reach it.
  if (wasStill || old.flags?.building_type === 'vacant_plot') {
    const of = { ...(old.flags || {}) };
    for (const k of ['facade', 'is_building', 'world_exit_zone']) delete of[k];
    Object.assign(of, { building_name: 'Vacant Plot', building_type: 'vacant_plot', district: 'industrial', entrance: 'east', floors: 1, region_id: REGION, terrain: 'concrete', street_life: true });
    const next = {
      ...old, name: 'Vacant Plot', flags: of, ambient_theme: 'urban',
      description: 'The concrete slab where Salvage Rites stood before it moved down to Ladle Lane, fenced off with mesh panels on concrete feet. Rust stains mark where the bales were stacked, and the crane\'s footings are still bolted down. A board on two posts says the plot is to let.',
      ambient_events: ['Grit blows across the slab and collects against the crane footings.', 'Somebody stops at the letting board, reads the number, and walks on.'],
      exits: { east: 'zone_district_919_906', west: 'zone_district_917_906' },
    };
    delete next.marker; delete next.bg_color;
    store.put('zones', next);
    const lever = store.get('zones', 'zone_district_917_906');
    store.patch('zones', 'zone_district_917_906', { exits: { ...lever.exits, east: OLD_SR } });
    if (store.get('power_zones', OLD_SR)) store.patch('power_zones', OLD_SR, { name: 'Vacant Plot' });
  }
  const flat = store.get('zones', 'zone_corbett_4b');
  if (flat?.description?.includes('at Salvage Rites')) {
    store.patch('zones', 'zone_corbett_4b', { description: flat.description.replace('looks across Lever Lane at Salvage Rites', 'looks across Lever Lane at a vacant plot') });
  }
}

// MARK-4: a marker is unique across the world.
for (const m of [...Object.values(WORKS).map((b) => b.marker), 'SR']) {
  const hits = store.all('zones').filter((z) => z.marker === m);
  if (hits.length !== 1) throw new Error(`map code ${m} is on ${hits.length} tiles: ${hits.map((z) => z.id).join(', ')}`);
}

const written = store.flush({ dryRun: DRY });
const OLD_CONN = 'content/connections/conn_district_918_906_west_ph14.json';
if (!DRY && fs.existsSync(OLD_CONN)) { fs.unlinkSync(OLD_CONN); written.push(OLD_CONN); }
console.log(`${DRY ? 'DRY RUN: ' : ''}${written.length} file(s) ${DRY ? 'would be written' : 'written'}`);
console.log(`  sealed ${SEALED.size} tile(s), ${stripped} neighbour exit(s) removed; slagworks utility ${slag.utilityRoomId}`);
console.log('\nnext:\n  node scripts/content/mint-connections.mjs --write\n  npm run content:lint\n  node scripts/content/building-stage.mjs');
