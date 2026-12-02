// O'Toole's upstairs and the NPC cats (docs/proposals/pets.md "Cats with people").
//
// WRITES CONTENT. Run it once from the repo root, then `npm run content:import`:
//
//   node scripts/content/otoole-upstairs.mjs
//
// O'Toole's Surplus is three storeys: the shop, then Rusty's flat and the shop's stockroom, then his bedroom. The stair
// climbs the shop's right wall to the stockroom at the back; the flat is the front of that floor and its stair climbs
// its left wall to the bedroom, which is the whole top floor. Every room is the model's 14 by 11.6 m or a slice of it, face 270
// (the street door is west), with its frame on the shop's, so the plan stacks them square on the model. The floor
// lines are the model's: 3.6 m and 6.4 m, the roof at 9.1 m.
//
// It also gives four NPCs a cat: Rusty's Copper, who follows him between the shop and the floors above
// (`flags.follows`, `flags.roams`), and three that stay at home.
import fs from 'node:fs';
import path from 'node:path';
import { canonicalJson } from './lib.mjs';

const C = path.resolve(process.cwd(), 'content');
const file = (dir, id) => path.join(C, dir, id + '.json');
const read = (dir, id) => JSON.parse(fs.readFileSync(file(dir, id), 'utf8'));
// an edited file keeps its own key order, so its diff is the edit; a new one is canonical
const keep = (dir, obj) => { fs.writeFileSync(file(dir, obj.id), JSON.stringify(obj, null, 2) + '\n'); console.log('edited', dir + '/' + obj.id); };
const write = (dir, obj) => { fs.writeFileSync(file(dir, obj.id || obj.zone_id), canonicalJson(obj)); console.log('wrote', dir + '/' + (obj.id || obj.zone_id)); };

const STREET = 'zone_district_920_903', MAP = 'map_interior_zone_otoole_interior', GEN = 'gen_zone_util_zone_otoole_interior_1783840662093';
const SHOP = 'zone_otoole_interior', FLAT = 'zone_otoole_flat', STOCK = 'zone_otoole_stockroom', BED = 'zone_otoole_bedroom';
const BUILDING = "O'Toole's Surplus";

// ── the shop: its stair, and the pieces moved off the right wall for it ──────────────────────────────
{
  const z = read('zones', SHOP);
  z.exits = { ...z.exits, up: STOCK };
  const r = z.flags.room;
  // 3.6 m: 19 risers, 4.86 m of flight from v 5.4 to 10.26, the well from 7.56 (all over the stockroom)
  r.w = 14; r.d = 11.6;
  r.stair = { at: [6.35, 5.4], climb: 'back', w: 0.95 };
  // the two bay windows either side of the door, where the model draws them
  r.panes = [{ wall: 'front', a: -6.2, b: -2.8, y0: 0.6, y1: 2.4 }, { wall: 'front', a: 2.8, b: 6.2, y0: 0.6, y1: 2.4 }];
  r.decor.salon = r.decor.salon.filter((s) => s.wall !== 'right');
  r.decor.doors = [{ wall: 'back', at: 1.5, w: 0.9 }];
  keep('zones', z);
  const move = (id, spot) => { const f = read('furniture', id); f.flags.spot = spot; keep('furniture', f); };
  move('furn_otoole_shelves_right', { wall: 'right', along: 2.6 });
  move('furn_otoole_shelves_back', { wall: 'back', along: -0.9 });
  move('furn_otoole_counter', { at: [0.6, 7.4], turn: 0 });
}

// the three sash windows of an upper floor, as the model draws them
const SASH = [-4.5, 0, 4.5].map((u) => ({ wall: 'front', a: u - 1, b: u + 1, y0: 0.74, y1: 2.12 }));
const TONE = { wall: '#d8ccb0', trim: '#24473a', ceiling: '#e4dac2', floor: '#9a7a54' };
const zone = (id, name, gz, exits, room, description, ambient, extra = {}) => ({
  id, name, map_id: MAP, parent_zone: STREET, grid_x: gz[0], grid_y: 0, grid_z: gz[1], exits,
  ambient_theme: 'indoors', bg_color: '#2a2620', color: '#d8c8a0', description, ambient_events: ambient,
  flags: { building_name: BUILDING, floor: 'boards', is_building: true, is_interior: true, world_exit_zone: STREET, ...extra,
    room: { face: 270, studio: false, balcony: false, finish: 'plain', tone: TONE, ...room } },
});

write('zones', zone(STOCK, "O'Toole's Stockroom", [0, 1], { down: SHOP, west: FLAT },
  // the shop's flight comes up at [6.35, 3.26] in this frame (the shop's v 10.26)
  { w: 14, d: 4.6, h: 2.8, doors: { down: [6.35, 3.26], west: 0 },
    decor: { rug: false, walls: [{ kind: 'brick', hex: '#8a4a34', on: ['left', 'right', 'back'] }] } },
  "The back half of the first floor, stacked to the ceiling with what the shop hasn't got room for: crates of boots by size, rolled tarps, coils of copper wire on broom handles. The stairs from the shop come up through the floor, and a door at the front goes through to Rusty's flat.",
  ['A coil of wire slides off its broom handle and lands with a soft thump.', 'The stair creaks as the building settles.']));

write('zones', zone(FLAT, "Rusty's Flat", [-1, 1], { east: STOCK, up: BED },
  // 2.8 m: 15 risers, 3.78 m from v 6.0 to 2.22 up the left wall, the well from 4.92; 6.72 deep, as the plan puts a 0.28 m wall
  // between it and the stockroom and the two together are the shop's 11.6 m
  { w: 14, d: 6.72, h: 2.8, doors: { east: 0 }, stair: { at: [-6.4, 6.0], climb: 'front', w: 0.9 }, panes: SASH,
    decor: { rug: true, walls: [{ kind: 'brick', hex: '#8a4a34', on: ['back'] }] } },
  "A front room over the shop, three sash windows onto the street. A cooker and a deep sink, a sagging armchair by the radiator, and a table with a valve radio in pieces on newspaper. Everything in here has been mended at least once. Stairs climb the left wall to the bedroom; the stockroom is at the back.",
  ['The radiator knocks twice and goes quiet.', 'Somebody laughs on the street below.', 'The kettle ticks as it cools.'],
  { is_dwelling: true, window: { name: 'the sash windows', description: 'Three tall sashes onto the street, the paint on the frames thick enough to hold them shut.', light: 0.7, visibility: 0.8 } }));

write('zones', zone(BED, "Rusty's Bedroom", [-1, 2], { down: FLAT },
  { w: 14, d: 11.6, h: 2.7, doors: { down: [-6.4, 2.22] }, panes: SASH,
    decor: { rug: true, walls: [{ kind: 'brick', hex: '#8a4a34', on: ['left', 'right', 'back'] }] } },
  "The top floor, one long room under a low ceiling. An iron bed made up with army blankets, a wardrobe, and a workbench under the front windows with a soldering iron in its stand and three valves laid out on a cloth. The stair comes up through the floor by the left wall.",
  ['The soldering iron ticks in its stand.', 'Rain finds the skylight and taps on it.'],
  { is_dwelling: true, window: { name: 'the front windows', description: "Three sashes over the street, high enough to see across the roofs to the water.", light: 0.7, visibility: 0.9 } }));

// connections
const conn = (id, a, b, dir) => write('connections', { id, a, b, dir, blocked: false, lockable: false, one_way: false });
conn('conn_otoole_interior_up_st01', SHOP, STOCK, 'up');
conn('conn_otoole_stockroom_west_st02', STOCK, FLAT, 'west');
conn('conn_otoole_flat_up_st03', FLAT, BED, 'up');

// power and lights (the lights land off; see scripts/content/seed-runtime.mjs lightAuthoredFixtures)
for (const [id, name, light, desc, lm] of [
  [STOCK, "O'Toole's Stockroom", 'a bare bulb on a flex', 'One bare bulb on a flex, hung from a nail so it reaches the back shelves.', 1600],
  [FLAT, "Rusty's Flat", 'a brass ceiling lamp', 'A brass ceiling lamp with three arms and a glass shade on each, one shade a different glass from the others.', 2400],
  [BED, "Rusty's Bedroom", 'a bench lamp', 'An angled lamp clamped to the workbench, and a bulb in a paper shade over the bed.', 2000],
]) {
  write('power_zones', { id, name, generator_id: GEN, capacity_kw: 1000, max_capacity_kw: 1000, source_type: 'junction_box', flags: {} });
  write('furniture', { id: 'furn_light_' + id, zone_id: id, name: light, description: desc, object_type: 'light', light_type: 'lamp',
    lumen_output: lm, power_draw_kw: 0.01, price: 40, hp: null, hp_max: null, flags: { interactions: ['switch'] } });
}

const piece = (id, zone_id, name, description, look, spot, extra = {}, object_type = 'furniture') =>
  write('furniture', { id, zone_id, name, description, object_type, light_type: null, lumen_output: null, power_draw_kw: null, price: 0, hp: null, hp_max: null,
    flags: { look, spot, ...extra } });

piece('furn_otoole_flat_sink', FLAT, 'deep sink', 'A deep stone sink with one brass tap that drips until you lean on it. A cooker beside it, its enamel chipped back to black at the knobs.',
  { arche: 'sink', form: 'kitchen', wear: 0.5 }, { wall: 'right', along: 3.6 }, { aliases: ['sink', 'cooker', 'tap', 'kitchen'], interactions: ['lean'], water_source: true }, 'fixture');
piece('furn_otoole_flat_armchair', FLAT, 'sagging armchair', 'A green armchair gone flat in the seat and patched on one arm with a square of canvas from the shop.',
  { arche: 'seat', form: 'armchair' }, { at: [-0.6, 1.4], turn: 0 }, { aliases: 'armchair,chair', interactions: ['sit'] });
piece('furn_otoole_flat_table', FLAT, 'kitchen table', 'A scrubbed table with a valve radio in pieces on newspaper, every screw in a saucer.',
  { arche: 'table', form: 'dining', dims: [1.2, 0.8, 0.76] }, { at: [0.9, 4.1], turn: 90 }, { aliases: 'table,radio,kitchen table', interactions: ['examine'] });
piece('furn_otoole_stock_racking', STOCK, 'stock racking', 'Steel racking bolted to the brick, loaded with boot boxes, canteens, tarps and coils of wire, each shelf labelled in grease pencil.',
  { arche: 'store', form: 'racking', dims: [4, 0.8, 2.6], stock: 'surplus' }, { wall: 'back', along: -0.9 }, { aliases: 'racking,shelves,stock' }, 'fixture');
piece('furn_otoole_stock_crates', STOCK, 'crates of boots', 'Wooden crates stencilled with sizes, the lids nailed down on the ones Rusty is saving.',
  { arche: 'store', form: 'crate', wear: 0.6, wood: '#6a5032' }, { wall: 'left', along: 1.4 }, { aliases: 'crates,crate,boots', interactions: ['sit'] });
piece('furn_otoole_bed', BED, 'iron bed', 'An iron bedstead painted cream, made up tight with two army blankets and a pillow in a flannel case.',
  { arche: 'bed', form: 'bed', fabric: '#6a6a4a', wear: 0.3 }, { wall: 'back', along: 0.6 }, { aliases: ['bed'], interactions: ['sit', 'lie'] });
piece('furn_otoole_wardrobe', BED, 'wardrobe', 'A plain oak wardrobe with a spotted mirror in the door. Flannel shirts inside, all red.',
  { arche: 'wardrobe', form: 'wardrobe', wood: '#6a4a2a', wear: 0.3 }, { wall: 'right', along: 6.5 }, { interactions: ['lean'] }, 'fixture');
piece('furn_otoole_workbench', BED, 'workbench', 'A workbench under the front windows: a soldering iron in its stand, a reel of solder, and three valves laid out on a cloth like a surgeon\'s tray.',
  { arche: 'surface', form: 'desk', wood: '#5a3a26', wear: 0.5 }, { wall: 'front', along: 1.2 }, { aliases: 'workbench,bench,valves,soldering iron', interactions: ['examine'] });

// Rusty lives over the shop now
{
  const n = read('npcs', 'npc_rusty_otoole');
  n.home_zone = FLAT;
  keep('npcs', n);
  write('npc_residences', { zone_id: FLAT, npc_id: 'npc_rusty_otoole', note: 'over his shop' });
}

// ── the cats ─────────────────────────────────────────────────────────────────────────────────────────
const cat = ({ id, name, sex, home, description, chitchat, look, personality, flags = {}, bowls, tray }) => {
  const npc = `npc_pet_${id}`, pet = `pet_${id}`;
  write('npcs', { id: npc, name, sex, home_zone: home, description, chitchat, npc_type: 'npc', faction: null, hp: 10, hp_max: 10,
    banter: [], behaviour_graph: {}, dialogue_tree: {}, home_activities: [], studio_zone_id: null, vendor_inventory: [], vendor_restock_rate: 1,
    vendor_schedule: {}, vendor_shop_name: null, vendor_stock_size: 10, wander_zones: [], wanders: 0, work_zone_id: null,
    flags: { animal: true, no_banter: true, pet, posted: true, ...flags } });
  write('pets', { id: pet, npc_id: npc, species: 'cat', look, personality });
  if (bowls) write('furniture', { id: `furn_${id}_cat_bowls`, zone_id: bowls.zone, name: 'cat bowls', description: bowls.text, object_type: 'furniture',
    light_type: null, lumen_output: null, power_draw_kw: null, price: 25, hp: null, hp_max: null,
    flags: { aliases: 'bowls,cat bowls,bowl,dish,cat dish,food dish,food bowl,water bowl,water,biscuits,feeding station', interactions: ['examine'],
      look: { arche: 'small', form: 'petbowl' }, pet_bowls: pet, spot: bowls.spot, spot_staff: true } });
  if (tray) write('furniture', { id: `furn_${id}_litter_tray`, zone_id: tray.zone, name: 'litter tray', description: tray.text, object_type: 'furniture',
    light_type: null, lumen_output: null, power_draw_kw: null, price: 18, hp: null, hp_max: null,
    flags: { aliases: 'tray,litter tray,litter box,litter,cat tray,box,scoop', interactions: ['examine'],
      look: { arche: 'small', form: 'littertray' }, pet_tray: pet, spot: tray.spot } });
};

// Copper: a big long-haired ginger classic tabby, Rusty's, who goes where Rusty goes
cat({ id: 'copper', name: 'Copper', sex: 'male', home: FLAT,
  description: 'A big long-haired ginger tom, striped darker down his back, with a white bib, a ruff like a lion and a tail like a bottle brush. He follows Rusty about the building and sleeps wherever Rusty is working.',
  chitchat: ['winds round your ankles and leaves ginger hair on your boots.', 'sits on the counter as though he is going to serve you.', 'watches the door with his tail curled round his feet.', 'yawns, showing every tooth.', 'blinks at you, slowly.'],
  look: { breed: 'maine_coon', scale: 0.76,
    build: { belly: 1.15, ruff: 1, bodyFluff: 0.6, tailFluff: 1, legFluff: 0.9, jowls: 1.1, cheeks: 1.05 },
    coat: { base: '#cc7434', white: 0.12, whiteCol: '#f2e6d0', seed: 3, tabby: { kind: 'classic', col: '#8a3c14', freq: 1.2 }, nose: '#d0806a', pads: '#c88070', earInner: '#e0a898' },
    eyes: { iris: '#d8a030', size: 1.06, open: 1.05 },
    fur: { body: 0.016, ruff: 0.02, belly: 0.02, tail: 0.018, legs: 0.011, face: 0.0032 } },
  personality: { outgoing: 0.75, friendly: 0.8, skittish: 0.1, dominant: 0.5, impulsive: 0.3 },
  flags: { follows: 'npc_rusty_otoole', roams: [SHOP, STOCK, FLAT, BED] },
  bowls: { zone: FLAT, spot: { wall: 'right', along: 5.6 }, text: 'Two enamel bowls on a folded sack by the sink, one with biscuits and one with water. COPPER is painted on the food bowl in the shop\'s green.' },
  tray: { zone: STOCK, spot: { wall: 'left', along: 3.3 }, text: 'A litter tray in the corner of the stockroom, behind a crate so the customers can\'t see it from the stairs.' } });

// Turnip: the grocer's grey tabby
cat({ id: 'turnip', name: 'Turnip', sex: 'female', home: 'zone_meridian_unit_201',
  description: "A small grey tabby with a white chin and one ear folded at the tip. She is Tomasz Kessel's, and as old as some of his customers' tabs.",
  chitchat: ['sniffs your bag for anything from the shop.', 'stretches out in a square of light.', 'chirps at you and walks off.', 'blinks at you, slowly.'],
  look: { breed: 'domestic', scale: 0.56, build: { length: 0.94, belly: 1.05, head: 0.98 },
    coat: { base: '#7a7672', white: 0.12, seed: 8, tabby: { kind: 'mackerel', col: '#2e2c2a' }, nose: '#b07a78' }, eyes: { iris: '#b8b040', size: 1.02 } },
  personality: { outgoing: 0.4, friendly: 0.7, skittish: 0.3, dominant: 0.3, impulsive: 0.2 },
  bowls: { zone: 'zone_meridian_unit_201', spot: { wall: 'right', along: 1.5 }, text: 'A saucer and a cracked teacup on a sheet of newspaper, the saucer for biscuits and the cup for water.' },
  tray: { zone: 'zone_meridian_unit_201', spot: { wall: 'left', along: 4.8 }, text: 'A litter tray made from a produce crate lined with a bin bag.' } });

// Bailiff: the hostel's black tom, who came with the building
cat({ id: 'bailiff', name: 'Bailiff', sex: 'male', home: 'zone_hostel_dorm',
  description: "A big scruffy black tom with a torn ear and a white spot on his chest. Mina Pennock says he came with the building and nobody's managed to evict him.",
  chitchat: ['checks your bag as if you owe him rent.', 'sits in the middle of the floor where everybody has to step round him.', 'eats something off the floor before you can see what.', 'blinks at you, slowly.'],
  look: { breed: 'domestic', scale: 0.64, build: { length: 1.04, belly: 1.1, head: 1.06, jowls: 1.15 },
    coat: { base: '#1c1a1f', pattern: 'locket', seed: 11, nose: '#2e2628', pads: '#2e2628' }, eyes: { iris: '#c8a838' } },
  personality: { outgoing: 0.65, friendly: 0.45, skittish: 0.2, dominant: 0.75, impulsive: 0.55 },
  bowls: { zone: 'zone_hostel_dorm', spot: { wall: 'front', along: 3.4 }, text: 'A dented mess tin of biscuits and a bowl of water on the floor, under a note in capitals that says the cat has been fed and nobody is to feed the cat.' },
  tray: { zone: 'zone_hostel_dorm', spot: { wall: 'right', along: 1.2 }, text: 'A litter tray in the corner. Nobody admits to cleaning it.' } });

// Duchess: Berenice Gowdy's tortoiseshell
cat({ id: 'duchess', name: 'Duchess', sex: 'female', home: 'zone_filament_unit_1',
  description: "A fat tortoiseshell with orange and black patches and very small feet. She belongs to Berenice Gowdy and goes out to sit on the front step with her in good weather.",
  chitchat: ['looks at you as if you are late.', 'turns round three times on the cushion and settles.', 'purrs like a small engine.', 'blinks at you, slowly.'],
  look: { breed: 'british_shorthair', coat: { colour: 'tortie', seed: 5 }, build: { belly: 1.3 } },
  personality: { outgoing: 0.3, friendly: 0.6, skittish: 0.35, dominant: 0.55, impulsive: 0.1 },
  bowls: { zone: 'zone_filament_unit_1', spot: { wall: 'left', along: 1 }, text: 'A china dish with roses round the rim, for the cat, and a pudding bowl of water beside it.' },
  tray: { zone: 'zone_filament_unit_1', spot: { wall: 'back', along: 1 }, text: 'A litter tray behind a chair, with a crocheted cover over it that does not help.' } });
