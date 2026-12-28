/**
 * THE CARRIAGE HOUSE, the Castellan Coachbuilders dealership on the corner of Marrow Street and Meltwater Row
 * (docs/proposals/carriage-house.md).
 *
 *   node scripts/content/carriage-house.mjs [--dry-run]
 *
 * ⚠ THIS WRITES CONTENT: the facade on 912,908, the showroom, lift, roof pad and plant room, their fittings, power and
 * light, the field row and two staff. Run it again and nothing changes. The plot was Higher Purchase's until
 * 2026-12-22, so run vtol-dealership.mjs first where that's still standing here.
 *
 * Afterwards: `node scripts/content/mint-connections.mjs --write`, `npm run content:lint`.
 *
 * The rooms are laid out from CASTELLAN_PLAN (client/shared/dealer-castellan.js), the numbers the GLASS arm builds its
 * hall from, so change the plan and run this; never move a room by hand.
 */
import fs from 'node:fs';
import path from 'node:path';
import { authorBuilding, loadContentStore, VENDOR_GRAPH } from './halcyon/lib.mjs';
import { CASTELLAN_PLAN as P, CASTELLAN_ROOF_AT as R } from '../../client/shared/dealer-castellan.js';

const DRY = process.argv.includes('--dry-run');
const store = loadContentStore();

const NAME = 'The Carriage House', TRADE = 'HOVER CARS', SLUG = 'dealer_carriage', MAKER = 'Castellan Coachbuilders';
const FACADE = 'zone_district_912_908', STREET = 'zone_district_912_909';
const SHOWROOM = `zone_${SLUG}_showroom`, LIFT = `zone_${SLUG}_lift`, PAD = `zone_${SLUG}_pad`, PLANT = `zone_util_${SHOWROOM}`, FIELD = `af_${SLUG}`;
const SALES = 'npc_beatrix_garrod', TECH = 'npc_leonard_thackray', HOME = 'zone_corbett_u3_4';
const BG = '#141c18', INK = '#ecd9a4';

{ const z = store.get('zones', FACADE);
  if (!z || z.grid_x !== 912 || z.grid_y !== 908) throw new Error(`${FACADE} isn't at 912,908`);
  if (z.flags?.is_building && z.flags.building_name !== NAME) throw new Error(`${FACADE} is already a building (${z.name})`); }

// ── THE ROOMS, from the model's plan ────────────────────────────────────────────────────────
// u runs along the front wall and v back from it, in metres. Seen from inside, facing Marrow Street, Meltwater Row is
// on the right and the party wall on the left: +u is the arm's -x, which is west.
const M = P.tileM, r2 = (n) => +n.toFixed(2);
const W = r2((P.x1 - P.x0) * M), D = r2((P.yFront - P.yBack) * M), H = r2((P.ceil - P.floor) * M), XMID = (P.x0 + P.x1) / 2;
const U = (x) => r2(-(x - XMID) * M), V = (y) => r2((P.yFront - y) * M);
const turnOf = (n) => Math.round(Math.atan2(-n[0], n[1]) * 180 / Math.PI);
const display = Object.entries(P.tables).map(([bay, t]) => ({ dealer: 'castellan', bay, at: [U(t.at[0]), V(t.at[1])], r: r2(t.r * M), h: r2(t.h * M), turn: turnOf(t.nose) }));
const doorU = U(P.doorX), half = P.doorHalf * M, top = r2((P.arches.f[0].crown - P.floor) * M + 0.02);
// A window in each arch, square-headed: the hall's own pieces fill its corners in to the curve (dealer-castellan.js).
const panes = [
  ...P.arches.f.filter((a) => !a.door).map((a) => ({ wall: 'front', a: U(a.c + a.h), b: U(a.c - a.h), y0: 0.05, y1: top, bare: true })),
  ...P.arches.w.map((a) => ({ wall: 'right', a: V(a.c + a.h), b: V(a.c - a.h), y0: 0.05, y1: top, bare: true })),
];
// ⚠ A door's offset is along the world's axis, east on a north or south wall (building-graph.js), which is -u here.
const room = {
  w: W, d: D, h: H, face: 180, studio: false, balcony: false, finish: 'fine', ground: 'stone',
  doors: { south: r2((P.doorX - XMID) * M), in: r2((P.liftX - XMID) * M) },
  street_door: { kind: 'glasslock', w: r2(half * 2), leaf: '#1c4633', trim: '#c49c52' },
  panes,
  tone: { wall: '#d9ceb2', ceiling: '#cfc3a6', trim: '#70492a', metal: '#c49c52' },
  display,
  // the showroom's computer, between the desk and the lift (room-hangar-kiosk.js)
  kiosk: { at: [U(0.182), 9.2], face: 'front', label: 'SHOWROOM', kept: 'On the roof pad' },
  decor: {
    rug: false, downlights: false,
    signs: [
      { wall: 'back', along: U(P.liftX), y: 4.05, h: 0.13, text: 'ROOF PAD', style: 'plate', font: 'Playfair Display SC', hex: INK, plateHex: '#1a4230', rimHex: '#c49c52', track: 0.08 },
      { wall: 'back', along: U(0.122), y: 4.3, h: 0.34, text: 'CASTELLAN', sub: 'COACHBUILDERS', style: 'cut', font: 'Playfair Display SC', subFont: 'Playfair Display SC', hex: '#c49c52', track: 0.1 },
      { wall: 'left', along: 8.9, y: 2.3, h: 0.08, text: 'WORKSHOP', style: 'plate', font: 'Playfair Display SC', hex: INK, plateHex: '#1a4230', rimHex: '#c49c52', track: 0.1 },
    ],
    doors: [{ wall: 'left', at: 8.9, w: 1, finish: 'wood' }],
  },
};
const LIFT_ROOM = { balcony: false, studio: false, windowless: true, face: 180, finish: 'fine', w: 2.2, d: 2.2, h: 2.7,
  car: { glow: '#ffe2ae', metal: '#c49c52', metal_dark: '#4e321d', mirror: '#2a3a32', panel: '#1a4230', trim: '#c49c52' },
  tone: { wall: '#9c8b71', trim: '#c49c52', ceiling: '#cfc3a6', accent: '#c49c52', metal: '#c49c52' } };   // the outside of the car's box is the lift head on the roof
// The roof pad: the deck from the lift head's doors to the parapet over Marrow Street, clear of the keep. The street
// view stands a building's rooms 0.02 of a tile in front of the model's glass, so the landing circle is that much further back.
const padD = 10.2, mid = (R.x0 + R.x1) / 2, front = P.yFront + 0.02 - D / M + padD / M, circle = [r2(mid * M), r2(front * M)];
const padRoom = { balcony: false, studio: false, windowless: true, open: true, face: 180, finish: 'fine', ground: 'rubber',
  w: r2((R.x1 - R.x0) * M), d: padD, h: 3, parapet: 1.0, slab: r2(R.floor * M - H),
  doors: { in: r2((P.liftX - mid) * M) },
  display: [{ dealer: 'castellan_roof', bay: 'none', at: circle, r: 3, h: 0.04, turn: 0 }],
  decor: { rug: false, downlights: false, pad: { at: circle, r: 3, hex: '#ece2cc', lamp: '#e8bc78', line: '#e8bc78' } },
  stand: { kind: 'aircraft', at: circle, face: 'front', from: 'below', len: 5.2, wid: 3 },
  tone: { trim: '#cec8ba', wall: '#9c8b71', accent: '#e8bc78', metal: '#c49c52' } };

const spec = {
  slug: SLUG, name: NAME, type: 'vtol_coachhouse', roomName: NAME, facadeId: FACADE, streetId: STREET,
  x: 912, y: 908, entrance: 'south', floors: 2, marker: 'CH', district: 'marrow',
  facade: { bgColor: BG, color: INK,
    description: 'A stone carriage house on the corner of Marrow Street and Meltwater Row, with tall round arches along both streets and green doors with brass on them. A square tower with battlements stands on the corner, and the Castellan shield is on it in brass. There is a landing pad on the roof. The doors are <b>north</b>.' },
  rooms: [
    { key: 'showroom', name: 'Showroom', floor: 'stone',
      description: 'A warm, high room with green panelling, oak beams and brass lamps. A dark green Castellan coupe stands on a round wooden turntable by the arches, and a Courser bike in the same green stands on a smaller one. Two armchairs face the fire on the back wall. The sales desk and the showroom computer are beside it. The lift, <b>in</b>, goes up to the roof pad. Marrow Street is <b>south</b>.',
      window: { name: 'the arched windows', description: 'Four tall arches, two on Marrow Street and two on Meltwater Row, where the carriages used to come in. The glass goes nearly to the floor. People walking past slow down to look at the car.', light: 0.9, visibility: 0.9 } },
  ],
  utility: { name: 'Plant Room', floor: 'concrete',
    description: 'A brick cellar under the showroom. The junction box is on one wall and the charger for the roof pad is on the other. There is a rack along the back with nothing in it, where wine used to be kept.' },
  props: [
    { key: 'desk', room: 'showroom', name: 'the sales desk', objectType: 'fixture',
      description: 'An oak desk with a panelled front and a brass rail along the foot of it. There is an order book on it, a pen in a stand and a dish of mints.',
      flags: { aliases: 'desk,sales desk,counter,order book,pen,mints', interactions: ['lean'], dealer_desk: true,
        look: { arche: 'surface', form: 'reception', tone: 'wood', dims: [3, 0.7, 1.02] }, spot: { at: [U(P.desk[0]), V(P.desk[1])], turn: 0 } } },
    { key: 'drawer', room: 'showroom', name: 'the desk drawer', objectType: 'fixture',
      description: 'A drawer in the sales desk with a brass lock, for deposits and spare keys.',
      flags: { aliases: 'drawer,desk drawer,cash drawer', vendor_safe: true, vendor_npc_id: SALES, hack_difficulty: 5 } },
    { key: 'bay_a', room: 'showroom', name: 'the coupe', objectType: 'decoration',
      description: 'A Castellan coupe in racing green with cream lines, on an oak turntable with a brass rim. It has two seats in tan hide and a wooden dash. The card gives the price and says to allow a year for any colour not shown.',
      flags: { aliases: 'coupe,car,hover car,castellan,turntable,racing green' } },
    { key: 'bay_b', room: 'showroom', name: 'the Courser', objectType: 'decoration',
      description: 'A Castellan Courser, a hover bike in Castellan green with a tan hide saddle and brass round the lamp. It sits low and looks comfortable. The card says the saddle is cut to fit you.',
      flags: { aliases: 'courser,bike,hover bike,saddle' } },
    { key: 'hearth', room: 'showroom', name: 'the fireplace', objectType: 'decoration',
      description: 'A stone fireplace with a fire burning in it and the Castellan shield over it in brass. The logs are real. There is a framed letter at one end of the mantelpiece.',
      flags: { aliases: 'fireplace,fire,hearth,chimney,mantelpiece,mantel,logs,shield' } },
    { key: 'letter', room: 'showroom', name: 'the framed letter', objectType: 'decoration',
      description: 'A typed letter in an oak frame. "Dear Miss Garrod, Yes, you may have the building. Please keep the arches. R. Castellan." The signature is in blue ink.',
      flags: { aliases: 'letter,framed letter,frame,signature' } },
    { key: 'samples', room: 'showroom', name: 'the sample boards', objectType: 'decoration',
      description: 'Three oak frames on the wall. One has the four paints in it, racing green, claret, ivory and midnight. The other two have squares of hide and strips of veneer you can touch. The corners of the hides are dark from people touching them.',
      flags: { aliases: 'samples,sample boards,boards,paints,hides,leather,veneers,colours' } },
    { key: 'chair_a', room: 'showroom', name: 'a green armchair', objectType: 'furniture',
      description: 'A high-backed armchair in green velvet, pulled up to the fire. The seat has been sat in a lot.',
      flags: { aliases: 'armchair,chair,green armchair,wing chair', interactions: ['sit'], look: { arche: 'seat', form: 'wingback', tone: 'emerald' }, spot: { at: [U(P.hearth - 0.062), V(-0.082)], turn: 205 } } },
    { key: 'chair_b', room: 'showroom', name: 'the other armchair', objectType: 'furniture',
      description: 'The other armchair by the fire, the same as the first. People waiting for their car end up asleep in this one.',
      flags: { aliases: 'other armchair,second armchair,armchairs,chairs', interactions: ['sit'], look: { arche: 'seat', form: 'wingback', tone: 'emerald' }, spot: { at: [U(P.hearth + 0.062), V(-0.082)], turn: 155 } } },
    { key: 'lift', room: 'showroom', name: 'the lift', objectType: 'decoration',
      description: 'A lift in the back wall with an oak surround and ROOF PAD on a green plate over it. The car you buy is waiting at the top.',
      flags: { aliases: 'lift,lift door,elevator,roof pad,pad' } },
  ],
};
const AMBIENCE = {
  showroom: ['A log settles in the fire.', 'Somebody on the pavement stops at an arch, looks at the car, and looks at the price.', 'The lift goes up with a hum, and a minute later comes back empty.'],
  facade: ['The brass on the doors has just been polished, and somebody has already touched it.', 'A green car lifts off the roof behind the tower and turns away over the rooftops.', 'Woodsmoke comes down off the roof and hangs about the corner.'],
  pad: ['The lamps round the landing circle brighten and dim together.', 'Smoke from the chimney blows across the pad and clears.', 'Pigeons walk along the top of the tower.'],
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
store.patch('zones', LIFT, { id: LIFT, ...inside, name: `${NAME} Lift`, ambient_theme: 'indoors', grid_x: 0, grid_y: -1, grid_z: 0,
  description: 'A small lift panelled in green with a brass rail round it and two brass buttons, G for the showroom and R for the roof pad. Step <b>out</b> when the doors open.',
  ambient_events: ['The lift gives a small jolt and goes up.'], exits: { out: SHOWROOM, up: [PAD] },
  flags: { building_name: NAME, elevator: true, elevator_floors: [{ label: 'Ground floor: Showroom', n: 1, zone: SHOWROOM }, { label: 'Roof: Pad', n: 2, zone: PAD }],
    floor: 'metal', hide_exits: true, is_interior: true, room: LIFT_ROOM } });
store.patch('zones', PAD, { id: PAD, ...inside, name: `${NAME} Roof Pad`, ambient_theme: 'urban', grid_x: 0, grid_y: 0, grid_z: 1,
  description: 'The flat roof of The Carriage House, with a landing circle in the middle of it and a stone wall round the edge. The tower stands on the corner, two storeys higher than the roof. Cars bought downstairs are parked here. The lift down to the showroom is <b>in</b>.',
  ambient_events: AMBIENCE.pad, exits: { in: LIFT },
  flags: { always_lit: true, building_name: NAME, floor: 'metal', hangar_ramp: FACADE, is_building: true, is_interior: true, open_sky: true, room: padRoom, world_exit_zone: FACADE } });
const conn = (key, a, b, dir, blocked = false) => store.patch('connections', `conn_${SLUG}_${key}`, { id: `conn_${SLUG}_${key}`, a, b, dir, blocked, lockable: false, one_way: !blocked });
conn('showroom_in', SHOWROOM, LIFT, 'in'); conn('lift_out', LIFT, SHOWROOM, 'out');
conn('lift_up_pad', LIFT, PAD, 'up'); conn('pad_in', PAD, LIFT, 'in');
conn('showroom_north', SHOWROOM, LIFT, 'north', true); conn('lift_south', LIFT, SHOWROOM, 'south', true);   // they share a grid edge and it isn't a doorway

// ── POWER AND LIGHT ─────────────────────────────────────────────────────────────────────────
for (const [id, name] of [[LIFT, `${NAME} Lift`], [PAD, `${NAME} Roof Pad`]]) {
  store.patch('power_zones', id, { id, name, capacity_kw: 5000, generator_id: `gen_${PLANT}`, source_type: 'junction_box' });
}
const light = (zone, name, description, lumens, kw) => store.patch('furniture', `furn_light_${zone}`, { id: `furn_light_${zone}`, zone_id: zone, name, description,
  object_type: 'light', light_type: 'overhead', lumen_output: lumens, power_draw_kw: kw, flags: {} });
store.patch('furniture', `furn_light_${SHOWROOM}`, { name: 'the showroom lights', description: 'Eight brass lamps with green shades, hung off the oak beams on thin rods.' });
light(LIFT, 'the lift light', 'A brass lamp in the ceiling with a frosted shade.', 400, 0.01);
light(PAD, 'the pad lights', 'Pale green lamps round the landing circle, and one over the lift.', 1200, 0.2);
store.patch('power_zones', FACADE, { name: NAME });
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
  name: 'Beatrix Garrod', sex: 'female', hp: 22, personality: 'vendor', post: `furn_${SLUG}_desk`,
  description: 'A tall woman of about sixty in a tweed jacket and driving gloves. Her grey hair is pinned up, and there is a pencil in it that she has forgotten about. She drives an old Castellan to work and parks it on the roof.',
  clothing: ['a brown tweed jacket with a small brass Castellan shield on the lapel', 'a cream silk shirt', 'dark green wool trousers', 'brown leather boots', 'tan driving gloves', 'plain white underwear'],
  chitchat: [
    '"Do sit in it. You can\'t tell anything from out here."',
    'pokes the fire and puts another log on',
    '"No, I\'ve never met Mr Castellan. I\'ve had letters."',
    'looks for her pencil',
    '"The green\'s the one people buy. The claret\'s the one they talk about."',
    '"Help yourself to a mint."',
  ],
  dialogue: {
    root: {
      text: ['"Good morning. Or is it afternoon? Come in, anyway."', '"Hello. Are you looking, or are you buying?"'],
      text_by_relation: {
        first: '"Hello, I\'m Beatrix. We only do Castellans here. There\'s the coupe and there\'s the Courser, and you\'re welcome to sit on either."',
        known: '"Oh, hello again. Did you want another look at it?"',
        familiar: '"There you are. Sit down, I\'ll be with you in a minute."',
      },
      options: [
        { label: 'Tell me about the cars.', next: 'cars' }, { label: 'How do I buy one?', next: 'buying' }, { label: 'Can I try one first?', next: 'hire' },
        { label: 'Who is Castellan?', next: 'maker' }, { label: 'Do you buy them back?', next: 'selling' }, leave('Just getting warm.'),
      ],
    },
    cars: { text: '"The coupe\'s for going a long way in comfort. It isn\'t the fastest thing up there and it doesn\'t need to be. The Courser\'s a bike, but you sit in it like a chair."', options: [{ label: 'How do I buy one?', next: 'buying' }, back] },
    buying: { text: '"Say <b>buy</b> and I\'ll show you the list. It\'ll be up on the roof by the time you get there. You\'ll need a licence before you fly it home, I\'m afraid."', options: [{ label: 'Can I try one first?', next: 'hire' }, back] },
    hire: { text: '"Of course. <b>rent</b> one for an hour and bring it back to the roof. Please don\'t eat in it."', options: [back] },
    maker: { text: '"He owns the works. We post him the orders and they come back signed, in blue ink. I couldn\'t tell you what he looks like."', options: [{ label: 'Does he exist?', next: 'exist' }, back] },
    exist: { text: '"Somebody signs them. That\'s his letter on the mantelpiece."', options: [back] },
    selling: { text: '"We do, gladly. Land it on the roof, come down here and <b>sell</b>. It won\'t be what you paid."', options: [back] },
    bye: { text: '"Mind the step."', options: [] },
  },
});
person(TECH, {
  name: 'Leonard Thackray', sex: 'male', hp: 26, personality: 'gruff',
  description: 'A small man with a leather apron over his shirt and sawdust on his sleeves. He does the wood and the hides, and he fixes the fans as well because nobody else will. He has a plaster on one thumb.',
  clothing: ['a long brown leather apron', 'a blue work shirt with the sleeves rolled up', 'grey canvas trousers', 'old brown work boots', 'grey boxers'],
  chitchat: [
    'runs a thumb along the edge of the turntable, checking for dents',
    '"That dash is one piece of walnut. Took me nine days."',
    '"If it squeaks, bring it in. It shouldn\'t squeak."',
    'wipes a fingerprint off the coupe with his sleeve',
    '"I\'m only out here because it\'s warm."',
  ],
  dialogue: {
    root: {
      text: ['"Beatrix does the selling."', '"Hello. What\'s it doing?"'],
      text_by_relation: { first: '"I\'m Leonard, I\'m in the workshop. You want Beatrix if you\'re buying."', known: '"Hello again. Is it running all right?"', familiar: '"All right? Bring it in, I\'ll have a look."' },
      options: [{ label: 'Can you fix mine?', next: 'fix' }, { label: 'What do you make here?', next: 'work' }, { label: 'What happened to your thumb?', next: 'thumb' }, leave('Nothing, thanks.')],
    },
    fix: { text: '"Should do. Land it on the roof and ask at the desk. <b>repair</b> does the body and <b>refuel</b> charges it."', options: [back] },
    work: { text: '"Seats and dashboards, mostly. The rest comes from the works. I cut the saddles for the bikes too, so I have to measure people. I don\'t enjoy it and neither do they."', options: [back] },
    thumb: { text: '"Chisel."', options: [back] },
    bye: { text: '"Right you are."', options: [] },
  },
});
// They share Unit 4D in Corbett Mansions. The row names Beatrix; Leonard shares her home_zone.
store.patch('npc_residences', HOME, { zone_id: HOME, npc_id: SALES, note: null });

// ── THE FACADE'S OWN FLAGS ────────────────────────────────────────────────────
// `dealer_maker` keeps the counter to Castellan's own (plugins/flight/state.js); `dealer_stock` to cars and bikes.
{ const f = store.get('zones', FACADE);
  store.patch('zones', FACADE, { ambient_events: AMBIENCE.facade,
    flags: { ...f.flags, sign_trade: TRADE, airfield_id: FIELD, hangar_interior_zone: SHOWROOM, dealer_stock: 'hover_car, hover_bike', dealer_maker: MAKER } }); }
const written = store.flush({ dryRun: DRY });
for (const w of written) console.log('  ' + path.relative(process.cwd(), String(w.file || w.path || w)));
// `authorBuilding` writes a `conn_hf_*` file for the plant room's stair; authorUtilityRoom's own covers the pair.
{ const dir = path.join(store.baseDir, 'connections'), dup = path.join(dir, `conn_hf_${SLUG}_showroom_down.json`);
  if (!DRY && fs.existsSync(dup) && fs.readdirSync(dir).some((n) => n.startsWith(`conn_util_${SHOWROOM}_`))) { fs.unlinkSync(dup); console.log('  dropped a duplicate stair connection'); } }
console.log(`${DRY ? 'DRY RUN: ' : ''}${written.length} file(s) written\nnext: node scripts/content/mint-connections.mjs --write, then npm run content:lint`);
