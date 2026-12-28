/**
 * STRIKE PRICE, the Corvane Aerospace dealership on Halcyon Boulevard (docs/proposals/corvane-dealership.md).
 *
 *   node scripts/content/corvane-dealership.mjs [--dry-run]
 *
 * ⚠ THIS WRITES CONTENT: the facade on 898,909, the sealed wing on 898,908, the showroom, lift, roof pad and plant
 * room, their fittings, power and light, the field row and two staff. Run it again and nothing changes. Every tile's
 * exit into the two of them is removed but the street door's.
 *
 * Afterwards: `node scripts/content/mint-connections.mjs --write`, `npm run content:lint`.
 *
 * The rooms are laid out from CORVANE_PLAN (client/shared/dealer-corvane.js), the numbers the GLASS arm builds its
 * halls from, so change the plan and run this; never move a room by hand.
 */
import fs from 'node:fs';
import path from 'node:path';
import { authorBuilding, loadContentStore, VENDOR_GRAPH } from './halcyon/lib.mjs';
import { CORVANE_PLAN as P } from '../../client/shared/dealer-corvane.js';

const DRY = process.argv.includes('--dry-run');
const store = loadContentStore();

const NAME = 'Strike Price', TRADE = 'HOVER CARS', SLUG = 'dealer_halcyon';
const FACADE = 'zone_district_898_909', WING = 'zone_district_898_908', STREET = 'zone_district_891_908';   // (897,909: ids run behind the grid here)
const SHOWROOM = `zone_${SLUG}_showroom`, LIFT = `zone_${SLUG}_lift`, PAD = `zone_${SLUG}_pad`, PLANT = `zone_util_${SHOWROOM}`, FIELD = `af_${SLUG}`;
const SALES = 'npc_maren_lomax', TECH = 'npc_dunstan_ferrand', HOME = 'zone_filament_u1_2';
const BG = '#0e0e12', INK = '#c8c2ff';

for (const [id, x, y] of [[FACADE, 898, 909], [WING, 898, 908], [STREET, 897, 909]]) {
  const z = store.get('zones', id);
  if (!z || z.grid_x !== x || z.grid_y !== y) throw new Error(`${id} isn't at ${x},${y}`);
  if (id !== STREET && z.flags?.is_building && z.flags.building_name !== NAME) throw new Error(`${id} is already a building (${z.name})`);
}

// ── THE ROOMS, from the model's plan ────────────────────────────────────────────────────────
// u runs along the front wall and v back from it, in metres. Seen from inside, facing the boulevard, the dive hall is
// on the right and the side street on the left: +u is the arm's -x, which is north.
const M = P.tileM, r2 = (n) => +n.toFixed(2);
const W = r2((P.x1 - P.x0) * M), D = r2((P.yFront - P.yBack) * M), H = r2((P.ceil - P.floor) * M), XMID = (P.x0 + P.x1) / 2;
const U = (x) => r2(-(x - XMID) * M), V = (y) => r2((P.yFront - y) * M);
const turnOf = (n) => Math.round(Math.atan2(-n[0], n[1]) * 180 / Math.PI);
const display = Object.entries(P.tables).map(([bay, t]) => ({ dealer: 'corvane', bay, at: [U(t.at[0]), V(t.at[1])], r: r2(t.r * M), h: r2(t.h * M), turn: turnOf(t.nose) }));
const doorU = U(P.doorX), half = P.doorHalf * M, top = r2(H - 0.12), wallAt = r2(V(P.yBack + 0.105));
// ⚠ A door's offset is along the world's axis, north on a west or east wall (building-graph.js), which is +u here.
const room = {
  w: W, d: D, h: H, face: 270, studio: false, balcony: false, finish: 'fine', ground: 'marble',
  doors: { west: doorU, in: U(P.liftX) },
  street_door: { kind: 'sliding', w: r2(half * 2), glass: '#5a5e74', trim: '#101013' },
  // glass either side of the street door, round the corner onto the side street, and all but the back of the wall
  // onto the dive hall
  panes: [
    { wall: 'front', a: -(W / 2 - 0.12), b: r2(doorU - half - 0.07), y0: 0.05, y1: top },
    { wall: 'front', a: r2(doorU + half + 0.07), b: r2(W / 2 - 0.12), y0: 0.05, y1: top },
    { wall: 'left', a: 0.12, b: V(P.sideGlass), y0: 0.05, y1: top },
    { wall: 'right', a: 0.12, b: r2(wallAt - 0.1), y0: 0.05, y1: top },
  ],
  tone: { wall: '#1d1d22', ceiling: '#131316', trim: '#2c2c33', accent: '#a096ff', floor: '#2a2a32', metal: '#4a4a54' },
  display,
  // the showroom's computer, between the desk and the lift (room-hangar-kiosk.js)
  kiosk: { at: [-0.95, 9.45], face: 'front', label: 'SHOWROOM', kept: 'On the roof pad' },
  decor: {
    rug: false, downlights: false,
    signs: [
      { wall: 'back', along: U(P.liftX), y: 2.98, h: 0.09, text: 'ROOF PAD', style: 'plate', font: 'Michroma', hex: INK, plateHex: '#101013', track: 0.14 },
      { wall: 'right', along: r2(wallAt + 0.85), y: 1.75, h: 0.075, text: 'SHRIKE', sub: 'DISPLAY ONLY. NOT FOR SALE', style: 'plate', font: 'Michroma', subFont: 'Michroma', hex: INK, plateHex: '#101013', track: 0.14 },
      { wall: 'left', along: 8.9, y: 2.3, h: 0.08, text: 'STAFF', style: 'plate', font: 'Michroma', hex: '#a8a8b4', plateHex: '#101013', track: 0.14 },
    ],
    doors: [{ wall: 'left', at: 8.9, w: 1, finish: 'steel' }],
  },
};
const LIFT_ROOM = { balcony: false, studio: false, windowless: true, face: 270, finish: 'fine', w: 2.2, d: 2.2, h: 2.7,
  car: { glow: '#a096ff', metal: '#3a3a42', metal_dark: '#141417', mirror: '#1c1c21', panel: '#101013', trim: '#a096ff' },
  tone: { wall: '#17171b', trim: '#2c2c33', ceiling: '#131316', accent: '#a096ff', metal: '#4a4a54' } };   // the outside of the car's box is the lift head on the roof
// The roof pad: the deck from the lift head's doors to the blade over the boulevard. The street view stands a
// building's rooms 0.02 of a tile in front of the model's glass, so the landing circle is that much further back.
const ROOF = P.shell.roof, padX0 = -0.222, padX1 = 0.398, padD = 10.4, mid = (padX0 + padX1) / 2, inset = 0.02;
const front = P.yFront + inset - D / M + padD / M, circle = [r2(mid * M), r2(front * M)];
const padRoom = { balcony: false, studio: false, windowless: true, open: true, face: 270, finish: 'fine', ground: 'rubber',
  w: r2((padX1 - padX0) * M), d: padD, h: 3, parapet: 1.1, slab: r2(ROOF * M + 0.07 - H),
  doors: { in: r2(-(P.liftX - mid) * M) },
  display: [{ dealer: 'corvane_roof', bay: 'none', at: circle, r: 3, h: 0.04, turn: 0 }],
  decor: { rug: false, downlights: false, pad: { at: circle, r: 3, hex: '#d8d4f4', lamp: '#a096ff', line: '#a096ff' } },
  stand: { kind: 'aircraft', at: circle, face: 'front', from: 'below', len: 5.2, wid: 3 },
  tone: { trim: '#2c2c33', wall: '#17171b', accent: '#a096ff', metal: '#4a4a54' } };

const spec = {
  slug: SLUG, name: NAME, type: 'vtol_salon', roomName: NAME, facadeId: FACADE, streetId: STREET,
  x: 898, y: 909, entrance: 'west', floors: 2, marker: 'CV', district: 'filaments',
  facade: { bgColor: BG, color: INK,
    description: 'A long black building on the corner of Halcyon Boulevard. Its roof is one flat plate that starts on the pavement at the north end and climbs to a sharp point over the corner, with a thin violet light along the whole edge. A warplane hangs in a dive behind the glass at the low end. There is a landing pad on the roof. The doors are <b>east</b>.' },
  rooms: [
    { key: 'showroom', name: 'Showroom', floor: 'stone',
      description: 'A dark, quiet hall of black glass and black stone. A black Merlin and a black Swift bike, each with a violet line round it, stand on low stands with lit tops. Through the glass wall to the north a Shrike dive bomber hangs nose down over an empty floor. The sales desk and the showroom computer are at the back. The lift, <b>in</b>, goes up to the roof pad. Halcyon Boulevard is <b>west</b>.',
      window: { name: 'the front glass', description: 'One sheet of glass from the floor to the ceiling, looking onto Halcyon Boulevard. It goes round the corner with no post in it. People stop outside to look at the cars.', light: 0.7, visibility: 0.95 } },
  ],
  utility: { name: 'Plant Room', floor: 'concrete',
    description: 'A small concrete room under the showroom. The junction box is on one wall and the charger for the roof pad is on the other. Somebody has painted the floor grey and kept it clean.' },
  props: [
    { key: 'desk', room: 'showroom', name: 'the sales desk', objectType: 'fixture',
      description: 'A long black desk that leans out toward you over a line of violet light. There is one screen on it, one pen and one stack of contracts, all squared to the edge.',
      flags: { aliases: 'desk,sales desk,counter,contracts,pen', interactions: ['lean'], dealer_desk: true,
        look: { arche: 'surface', form: 'reception', tone: 'black', dims: [3, 0.7, 1.02] }, spot: { at: [U(P.desk[0]), V(P.desk[1])], turn: 0 } } },
    { key: 'drawer', room: 'showroom', name: 'the desk drawer', objectType: 'fixture',
      description: 'A locked drawer in the sales desk, for deposits and spare keys.',
      flags: { aliases: 'drawer,desk drawer,cash drawer', vendor_safe: true, vendor_npc_id: SALES, hack_difficulty: 5 } },
    { key: 'bay_a', room: 'showroom', name: 'the Merlin', objectType: 'decoration',
      description: 'A Corvane Merlin in black with violet lines, on a lit stand cut to the shape of a dart. It is a wedge with two seats and a fan in each corner where a wheel would be. The card gives the top speed first and the price last.',
      flags: { aliases: 'merlin,merlin stand,car,hover car' } },
    { key: 'bay_b', room: 'showroom', name: 'the Swift', objectType: 'decoration',
      description: 'A Corvane Swift, a hover sport bike in black and violet with a full fairing and one seat. The card says ONE RIDER in the space where the others list the luggage.',
      flags: { aliases: 'swift,swift stand,bike,hover bike' } },
    { key: 'shrike', room: 'showroom', name: 'the Shrike', objectType: 'decoration',
      description: 'A Shrike dive bomber, a real one, hung from the roof on two steel rods in the hall behind the glass. It is held nose down in a dive with its wheels up. The plate on the wall says DISPLAY ONLY. NOT FOR SALE. The bomb racks are empty.',
      flags: { aliases: 'shrike,dive bomber,bomber,warplane,plane,plate,dive hall' } },
    { key: 'lift', room: 'showroom', name: 'the lift', objectType: 'decoration',
      description: 'A lift in the back wall with ROOF PAD on a plate over the doors. The car you buy is waiting at the top.',
      flags: { aliases: 'lift,lift door,elevator,roof pad,pad' } },
  ],
};
const AMBIENCE = {
  showroom: ['Somebody stops outside, looks at the Merlin, and checks their reflection.', 'The Shrike turns a finger\'s width on its rods and turns back.', 'It is quiet enough to hear the lift arrive.'],
  facade: ['The violet line along the roof is the only light on this side of the boulevard.', 'A hover car drops onto the roof and goes out of sight behind the point.', 'A kid runs up the low end of the roof, thinks about it, and runs back down.'],
  pad: ['The lamps round the landing circle brighten and dim together.', 'The wind breaks on the point of the roof and leaves the pad alone.', 'Traffic goes by below on the boulevard.'],
};

const ids = await authorBuilding(store, spec);

// ── THE SHOWROOM, THE LIFT AND THE PAD ──────────────────────────────────────────────────────
// The showroom names the facade as its ramp, so the flight plugin's desk answers in it, and the pad does too, so
// `embark` works up there. No `hangar_interior`: that opens the full-screen hangar on the way in.
const sz = store.get('zones', SHOWROOM);
store.patch('zones', SHOWROOM, { name: `${NAME} Showroom`, bg_color: BG, color: INK, ambient_events: AMBIENCE.showroom, exits: { ...sz.exits, in: LIFT },
  flags: { ...Object.fromEntries(Object.entries(sz.flags).filter(([k]) => k !== 'hangar_interior')), hangar_ramp: FACADE, open_all_hours: true, room } });   // (its hololock stands unlocked: fit-shop-locks.mjs)
store.patch('zones', PLANT, { name: `${NAME} Plant Room` });
const inside = { map_id: ids.mapId, parent_zone: FACADE, bg_color: BG, color: INK };
store.patch('zones', LIFT, { id: LIFT, ...inside, name: `${NAME} Lift`, ambient_theme: 'indoors', grid_x: 1, grid_y: 0, grid_z: 0,
  description: 'A black lift car with one violet line round it at waist height and two buttons, G for the showroom and R for the roof pad. Step <b>out</b> when the doors open.',
  ambient_events: ['The car goes up without a sound and stops.'], exits: { out: SHOWROOM, up: [PAD] },
  flags: { building_name: NAME, elevator: true, elevator_floors: [{ label: 'Ground floor: Showroom', n: 1, zone: SHOWROOM }, { label: 'Roof: Pad', n: 2, zone: PAD }],
    floor: 'metal', hide_exits: true, is_interior: true, room: LIFT_ROOM } });
store.patch('zones', PAD, { id: PAD, ...inside, name: `${NAME} Roof Pad`, ambient_theme: 'urban', grid_x: 0, grid_y: 0, grid_z: 1,
  description: 'The roof of Strike Price, a flat black deck with a landing circle in the middle. Two walls of the roof rise on the street sides and meet at a sharp point over the corner, and they keep the wind off. Cars bought downstairs are parked here. The lift down to the showroom is <b>in</b>.',
  ambient_events: AMBIENCE.pad, exits: { in: LIFT },
  flags: { always_lit: true, building_name: NAME, floor: 'metal', hangar_ramp: FACADE, is_building: true, is_interior: true, open_sky: true, room: padRoom, world_exit_zone: FACADE } });
const conn = (key, a, b, dir, blocked = false) => store.patch('connections', `conn_${SLUG}_${key}`, { id: `conn_${SLUG}_${key}`, a, b, dir, blocked, lockable: false, one_way: !blocked });
conn('showroom_in', SHOWROOM, LIFT, 'in'); conn('lift_out', LIFT, SHOWROOM, 'out');
conn('lift_up_pad', LIFT, PAD, 'up'); conn('pad_in', PAD, LIFT, 'in');
conn('showroom_east', SHOWROOM, LIFT, 'east', true); conn('lift_west', LIFT, SHOWROOM, 'west', true);   // they share a grid edge and it isn't a doorway

// ── POWER AND LIGHT ─────────────────────────────────────────────────────────────────────────
for (const [id, name] of [[LIFT, `${NAME} Lift`], [PAD, `${NAME} Roof Pad`]]) {
  store.patch('power_zones', id, { id, name, capacity_kw: 5000, generator_id: `gen_${PLANT}`, source_type: 'junction_box' });
}
const light = (zone, name, description, lumens, kw) => store.patch('furniture', `furn_light_${zone}`, { id: `furn_light_${zone}`, zone_id: zone, name, description,
  object_type: 'light', light_type: 'overhead', lumen_output: lumens, power_draw_kw: kw, flags: {} });
store.patch('furniture', `furn_light_${SHOWROOM}`, { name: 'the showroom lights', description: 'An outline of white light on the ceiling over each stand, the same shape as the stand. The rest of the hall is left dark.' });
light(LIFT, 'the lift light', 'A thin violet line round the car at waist height.', 400, 0.01);
light(PAD, 'the pad lights', 'Violet lamps round the landing circle, and a lit line along the foot of the walls.', 1200, 0.2);
store.patch('airfields', FIELD, { id: FIELD, name: NAME, dealer: true, rental: true, charter: false, charter_vtol_only: false, vtol_only: true, fuels: ['charge'],
  lawless: false, residents_only: null, surface: null, theme: null });

// ── THE STAFF ───────────────────────────────────────────────────────────────────────────────
const HOURS = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [{ from: 9, to: d === 'sun' ? 17 : 21 }]]));
const back = { label: 'Something else.', next: 'root' }, leave = (label) => ({ label, next: 'bye', enabled: true, actions: [], conditions: [] });
const person = (id, o) => store.patch('npcs', id, {
  id, name: o.name, sex: o.sex, description: o.description, npc_type: 'vendor', faction: null, hp: o.hp, hp_max: o.hp,
  home_zone: HOME, work_zone_id: SHOWROOM, behaviour_graph: VENDOR_GRAPH, dialogue_tree: o.dialogue, chitchat: o.chitchat, banter: [], home_activities: [],
  flags: { ...(store.get('npcs', id)?.flags || {}), clothing_layers: o.clothing, personality: o.personality, ...(o.post ? { post: o.post, post_gap: 0.5 } : {}) },
  vendor_shop_name: NAME, vendor_inventory: [], vendor_schedule: HOURS, vendor_restock_rate: 0, vendor_stock_size: 0, studio_zone_id: null, wander_zones: [], wanders: 0,
});
person(SALES, {
  name: 'Maren Lomax', sex: 'female', hp: 22, personality: 'vendor', post: `furn_${SLUG}_desk`,
  description: 'A woman in a black suit with her hair cut very short and a small Corvane pin on the lapel. She lets you look round on your own for as long as you like, and she always knows which car you went to first.',
  clothing: ['a black single-breasted suit with a silver Corvane pin', 'a black high-necked top', 'flat black shoes', 'black briefs'],
  chitchat: [
    '"You can sit in it. Mind the sill, it\'s low."',
    'squares the stack of contracts against the edge of the desk',
    '"No, the plane isn\'t for sale. Everyone asks."',
    '"They come in other colours. Nobody asks for them once they\'ve seen this one."',
    'looks out at somebody looking in',
    '"Hire it for an hour. If you don\'t like it, bring it back."',
  ],
  dialogue: {
    root: {
      text: ['"Hi. Which one can I help with?"', '"Have a look round. I\'m here if you want anything."'],
      text_by_relation: {
        first: '"Hi, I\'m Maren. We\'ve got the Merlin and the Swift, and you can try either one today. The plane\'s just for show."',
        known: '"Hello again. Still thinking about it?"',
        familiar: '"Hey, good to see you. How\'s it flying?"',
      },
      options: [
        { label: 'What\'s the difference?', next: 'cars' }, { label: 'How do I buy one?', next: 'buying' }, { label: 'Can I try one first?', next: 'hire' },
        { label: 'How much is the plane?', next: 'plane' }, { label: 'Do you buy them back?', next: 'selling' }, leave('Just looking.'),
      ],
    },
    cars: { text: '"The Merlin\'s a car. Two seats, doors, a roof. The Swift\'s a bike, so it\'s just you and the weather. Both of them are quick."', options: [{ label: 'How do I buy one?', next: 'buying' }, back] },
    buying: { text: '"Right here. Say <b>buy</b> to see the list, or <b>buy merlin</b> if you\'ve made your mind up. It\'ll be on the roof when you get up there. You need a licence to fly it home."', options: [{ label: 'Can I try one first?', next: 'hire' }, back] },
    hire: { text: '"Sure. <b>rent</b> one for an hour and put it back on the roof when you\'re done."', options: [back] },
    plane: { text: '"It isn\'t for sale. That\'s a Shrike, it\'s a dive bomber. Corvane makes those too, but you\'d have to be a government."', options: [{ label: 'So why is it here?', next: 'why' }, back] },
    why: { text: '"People come in to look at it. Then they see the cars."', options: [back] },
    selling: { text: '"We do. Land it on the roof, come down here and <b>sell</b>. You won\'t get back what you paid, I\'ll be honest."', options: [back] },
    bye: { text: '"No problem."', options: [] },
  },
});
person(TECH, {
  name: 'Dunstan Ferrand', sex: 'male', hp: 26, personality: 'gruff',
  description: 'A heavy man in black overalls with a torque wrench in the leg pocket and reading glasses pushed up on his head. He used to look after Shrikes. He still looks up at the one in the hall when he walks past it.',
  clothing: ['black overalls with CORVANE across the back', 'a grey T-shirt', 'black steel-toed boots', 'grey boxers'],
  chitchat: [
    'puts his glasses on to read a gauge and pushes them back up',
    '"Don\'t touch the fan blades, please. They\'re sharper than they look."',
    '"I dust that plane every Monday. It takes all morning."',
    'crouches by the Swift and tightens something a quarter turn',
    '"Cold day today. You\'ll lose a bit of range."',
  ],
  dialogue: {
    root: {
      text: ['"You want Maren if you\'re buying."', '"Hi. Something wrong with yours?"'],
      text_by_relation: { first: '"Hi. I\'m Dunstan, I fix them. Maren sells them."', known: '"You\'re back. Did you break it?"', familiar: '"Hello, you. Is she running all right?"' },
      options: [{ label: 'Can you fix mine?', next: 'fix' }, { label: 'Is that a real Shrike?', next: 'shrike' }, { label: 'Which would you buy?', next: 'pick' }, leave('Never mind.')],
    },
    fix: { text: '"Yes. Land it on the roof and ask at the desk. <b>repair</b> fixes the body and <b>refuel</b> charges it up."', options: [back] },
    shrike: { text: '"It\'s real. The engine\'s out and there\'s nothing on the racks. I used to work on them. They were loud."', options: [{ label: 'Would it still fly?', next: 'fly' }, back] },
    fly: { text: '"Not without an engine, no."', options: [back] },
    pick: { text: '"The Merlin. I\'ve got a bad back and it\'s got a proper seat."', options: [back] },
    bye: { text: '"All right."', options: [] },
  },
});
// They share Unit 5 in Filament Buildings, across the green. The row names Maren; Dunstan shares her home_zone.
store.patch('npc_residences', HOME, { zone_id: HOME, npc_id: SALES, note: null });

// ── THE FACADE'S OWN FLAGS, AND THE WING ────────────────────────────────────────────────────
// `dealer_maker` keeps the counter to Corvane's own (plugins/flight/state.js); `dealer_stock` to cars and bikes.
{ const f = store.get('zones', FACADE);
  store.patch('zones', FACADE, { ambient_events: AMBIENCE.facade,
    flags: { ...f.flags, sign_trade: TRADE, airfield_id: FIELD, hangar_interior_zone: SHOWROOM, dealer_stock: 'hover_car, hover_bike', dealer_maker: 'Corvane Aerospace' } }); }
// The low end of the building, a sealed tile of it: no `building_name` (the model row is bound by that name) and no
// `is_building`, so no map code; `part_of` names the facade (docs/proposals/multi-tile-buildings.md).
store.patch('zones', WING, { name: NAME, ambient_theme: 'urban', ambient_events: [], exits: {},
  description: 'The low end of Strike Price, where the black roof comes down to the pavement. A Shrike dive bomber hangs behind the glass.',
  flags: { building_type: 'vtol_salon_wing', district: 'filaments', entrance: 'west', floors: 1, part_of: FACADE, region_id: 'region_coldwater' } });
for (const z of store.all('zones')) {
  if (z.id === WING || !Object.values(z.exits || {}).includes(WING)) continue;
  store.patch('zones', z.id, { exits: Object.fromEntries(Object.entries(z.exits).filter(([, t]) => t !== WING)) });
}

const written = store.flush({ dryRun: DRY });
for (const w of written) console.log('  ' + path.relative(process.cwd(), String(w.file || w.path || w)));
// `authorBuilding` writes a `conn_hf_*` file for the plant room's stair; authorUtilityRoom's own covers the pair.
{ const dir = path.join(store.baseDir, 'connections'), dup = path.join(dir, `conn_hf_${SLUG}_showroom_down.json`);
  if (!DRY && fs.existsSync(dup) && fs.readdirSync(dir).some((n) => n.startsWith(`conn_util_${SHOWROOM}_`))) { fs.unlinkSync(dup); console.log('  dropped a duplicate stair connection'); } }
console.log(`${DRY ? 'DRY RUN: ' : ''}${written.length} file(s) written\nnext: node scripts/content/mint-connections.mjs --write, then npm run content:lint`);
