/**
 * THE HOVER CAR DEALERSHIP on Marrow Street, and Adequate!'s move to make room for it
 * (docs/proposals/vtol-dealership.md).
 *
 *   node scripts/content/vtol-dealership.mjs --floor [--dry-run]            the show floor, its fittings, the pad and the front's words
 *   node scripts/content/vtol-dealership.mjs [--dry-run]                    the rooms only, staff and all
 *   node scripts/content/vtol-dealership.mjs --adequate 911,907 [--dry-run] the move, then the whole building
 *
 * ⚠ THIS WRITES CONTENT. Without `--adequate` it writes only what is the dealership's own: its
 * showroom, plant room, fittings, staff, field row and their power and light. It doesn't touch
 * 912,908 or any other tile, so it's safe to run while Adequate! still stands there.
 *
 * `--floor` is the one to run after changing DEALER_PLAN or the words below. It re-lays the showroom
 * and the Sky Pad, writes the fittings, and sets the facade's description and ambience. It leaves every
 * flag it doesn't own as it found it, and never touches the staff, the stock or the power and light.
 *
 * With `--adequate x,y` it first moves Adequate! onto that tile, then turns 912,908 into the
 * dealership's facade:
 *
 *   - Adequate!'s facade takes the new tile's id, the way Any Port and The Slip moved. Its rooms,
 *     map, door, furniture, connection files and Bettine Halm keep their ids and follow it.
 *   - The door faces the road beside the new tile. If that isn't south, the sales floor's way
 *     out, its connection file and its door turn with it.
 *   - Every other tile's exit into the new facade is removed, so the street door is the only door.
 *
 * It's idempotent: run again with the same tile and nothing changes. To move Adequate! a second
 * time, give the new tile; the tile it leaves isn't put back (restore that one file from git).
 *
 * Afterwards: `node scripts/content/mint-connections.mjs --write`, `npm run content:lint`, and
 * after an import `node scripts/snapshot-flight-world.mjs`, `npm run shapes:bake`, `npm run lite:bake`.
 *
 * The room is laid out from DEALER_PLAN (client/shared/dealer-display.js), the numbers the GLASS
 * arm builds its glass box from, so the rooms fit the model and a change to one is a change to both.
 */
import fs from 'node:fs';
import path from 'node:path';
import { authorBuilding, loadContentStore, OPPOSITE, VENDOR_GRAPH } from './halcyon/lib.mjs';
import { CONTENT_DIR, canonicalJson } from './lib.mjs';
import { DEALER_FEATURE, DEALER_PLAN, dealerBay } from '../../client/shared/dealer-display.js';

const DRY = process.argv.includes('--dry-run');
const argOf = (flag) => { const i = process.argv.indexOf(flag); return i >= 0 ? process.argv[i + 1] : null; };
const MOVE = argOf('--adequate'), FLOOR = process.argv.includes('--floor');
// --floor reads and writes the dealership's own dozen files by name; the whole tree is twenty thousand.
const byName = () => {
  const rows = new Map(), file = (t, id) => path.join(CONTENT_DIR, t, `${id}.json`), key = (t, id) => `${t}/${id}`;
  const get = (t, id) => rows.get(key(t, id))?.row || (fs.existsSync(file(t, id)) ? JSON.parse(fs.readFileSync(file(t, id), 'utf8')) : null);
  return { get, patch: (t, id, d) => rows.set(key(t, id), { f: file(t, id), row: { ...(get(t, id) || {}), ...d } }),
    flush: ({ dryRun }) => [...rows.values()].flatMap(({ f, row }) => {
      const json = canonicalJson(row);
      if (fs.existsSync(f) && fs.readFileSync(f, 'utf8') === json) return [];
      if (!dryRun) fs.writeFileSync(f, json);
      return [f];
    }) };
};
const real = FLOOR ? byName() : loadContentStore();
const tile = (x, y) => `zone_district_${x}_${y}`;

const NAME = 'Higher Purchase', TRADE = 'HOVER CARS', SLUG = 'dealer_marrow';
const X = 912, Y = 908, FACADE = tile(X, Y), STREET = tile(X, Y + 1);
const SHOWROOM = `zone_${SLUG}_showroom`, PLANT = `zone_util_${SHOWROOM}`, FIELD = `af_${SLUG}`;
const SALES = 'npc_lucian_varney', TECH = 'npc_marlowe_dax', HOME = 'zone_kestrel_7b';
const GARAGE = 'zone_seam_914_908';

// ── 1. ADEQUATE! MOVES ──────────────────────────────────────────────────────────────────────
const DIRS = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
// The street-level tile at a grid square. A tile's id needn't say where it is (zone_lot_912_913), and the
// drains under the streets share the square one level down.
const groundAt = (x, y) => real.all('zones').find((z) => z.map_id === 'map_world' && z.grid_x === x && z.grid_y === y && (z.grid_z ?? 0) === 0) || null;
if (MOVE) {
  const [tx, ty] = MOVE.split(',').map(Number);
  if (!Number.isInteger(tx) || !Number.isInteger(ty)) throw new Error('--adequate wants x,y');
  const from = real.all('zones').find((z) => z.map_id === 'map_world' && z.flags?.building_name === 'Adequate!' && z.flags?.facade);
  const to = groundAt(tx, ty);
  if (!to) throw new Error(`no street-level tile at ${tx},${ty}`);
  if (from && from.id !== to.id) {
    if (to.flags?.is_building) throw new Error(`${to.id} is already a building (${to.name})`);
    // the door faces the first road beside the new tile, south for choice
    const door = ['south', 'north', 'east', 'west'].find((d) => groundAt(tx + DIRS[d][0], ty + DIRS[d][1])?.flags?.terrain === 'road');
    if (!door) throw new Error(`${to.id} has no road beside it`);
    const street = groundAt(tx + DIRS[door][0], ty + DIRS[door][1]).id;
    const was = from.flags.entrance, entry = from.exits[OPPOSITE[was]];
    // the facade's content, on the new tile's id and place
    const flags = { ...from.flags, entrance: door, world_exit_zone: street, district: to.flags?.district && to.flags.district !== 'wasteland' ? to.flags.district : from.flags.district };
    real.put('zones', { ...from, id: to.id, grid_x: to.grid_x, grid_y: to.grid_y, grid_z: to.grid_z ?? 0,
      exits: { [door]: street, [OPPOSITE[door]]: entry }, flags });
    // its rooms follow it, and the entry room's way out turns to face the new door
    for (const z of real.all('zones')) {
      if (z.parent_zone !== from.id && z.flags?.world_exit_zone !== from.id) continue;
      if (z.id === from.id || z.map_id === 'map_world') continue;
      const exits = { ...z.exits };
      for (const [d, t] of Object.entries(exits)) if (t === from.id) { delete exits[d]; exits[z.id === entry ? door : d] = to.id; }
      real.patch('zones', z.id, { parent_zone: z.parent_zone === from.id ? to.id : z.parent_zone, exits,
        flags: { ...z.flags, ...(z.flags?.world_exit_zone === from.id ? { world_exit_zone: to.id } : {}) } });
    }
    for (const m of real.all('maps')) if (m.parent_zone_id === from.id) real.patch('maps', m.id, { parent_zone_id: to.id });
    for (const c of real.all('connections')) {
      if (c.a !== from.id && c.b !== from.id) continue;
      if (c.a !== entry && c.b !== entry) continue;          // only the link to its own sales floor
      real.patch('connections', c.id, { a: c.a === from.id ? to.id : c.a, b: c.b === from.id ? to.id : c.b,
        dir: c.a === entry ? door : OPPOSITE[door] });
    }
    for (const d of real.all('doors')) {
      if (d.zone_id === entry && d.target_zone === from.id) real.patch('doors', d.id, { target_zone: to.id, exit_dir: door });
    }
    const pz = real.get('power_zones', from.id);
    if (pz && !real.get('power_zones', to.id)) real.patch('power_zones', to.id, { ...pz, id: to.id });
    // the tile it leaves is bare ground with its street door, until the dealership is written onto it below
    real.put('zones', { ...from, name: 'Marrow Street', description: 'A cleared plot on the corner of Marrow Street and Meltwater Row.',
      ambient_events: [], marker: null, exits: { [was]: from.exits[was] },
      flags: { district: from.flags.district, region_id: from.flags.region_id } });
    // the street's link back at the door, and no other way in
    for (const z of real.all('zones')) {
      if (z.map_id !== 'map_world' || z.id === to.id) continue;
      const exits = { ...(z.exits || {}) };
      let changed = false;
      for (const [d, t] of Object.entries(exits)) if (t === to.id && z.id !== street) { delete exits[d]; changed = true; }
      if (z.id === street && exits[OPPOSITE[door]] !== to.id) { exits[OPPOSITE[door]] = to.id; changed = true; }
      if (changed) real.patch('zones', z.id, { exits });
    }
    console.log(`Adequate! moves ${from.grid_x},${from.grid_y} -> ${tx},${ty}, door ${door} onto ${real.get('zones', street).name}`);
  }
}

// ── 2. THE DEALERSHIP ───────────────────────────────────────────────────────────────────────
// Without --adequate, 912,908 is still somebody's, so only the dealership's own rows are written.
const still = real.get('zones', FACADE)?.flags?.building_name;
const WHOLE = !!MOVE && still !== 'Adequate!';
const own = (id) => id.startsWith(`zone_${SLUG}_`) || id.startsWith(`zone_util_zone_${SLUG}_`);
const store = WHOLE ? real : new Proxy(real, { get(t, k) {
  if (k !== 'patch') return typeof t[k] === 'function' ? t[k].bind(t) : t[k];
  return (table, id, data) => {
    if (table === 'zones' && !own(id)) return;
    if (table === 'connections' && (!own(data?.a || '') || !own(data?.b || ''))) return;
    return t.patch(table, id, data);
  };
} });

// The room, from the model's plan. u runs along the front wall and v back from it, in metres.
const P = DEALER_PLAN, M = P.tileM;
const W = +((P.x1 - P.x0) * M).toFixed(2), D = +((P.yFront - P.yBack) * M).toFixed(2), H = +((P.ceil - P.floor) * M).toFixed(2);
const XMID = (P.x0 + P.x1) / 2;
// ⚠ SEEN FROM INSIDE, facing the street, the party wall is on the left: the room's +u is the arm's -x.
const U = (x) => +(-(x - XMID) * M).toFixed(2), V = (y) => +((P.yFront - y) * M).toFixed(2);
const turnOf = (nose) => Math.round(Math.atan2(-nose[0], nose[1]) * 180 / Math.PI);
const display = Object.entries(P.tables).map(([bay, t]) => ({ bay, at: [U(t.at[0]), V(t.at[1])], r: +(t.r * M).toFixed(2), h: +(t.h * M).toFixed(2), turn: turnOf(t.nose) }));
const doorU = U(P.doorX), doorHalfM = P.doorHalf * M, glassSide = 'right';   // the arm's -x, the other street
const room = {
  w: W, d: D, h: H, face: 180, studio: false, balcony: false, finish: 'fine', ground: 'stone',
  // ⚠ A DOOR IS PLACED ALONG THE WORLD'S AXIS, not the room's u: east is positive on a south wall, so it's the
  //    arm's own x. The panes beside it are in u, which runs the other way.
  // and the lift's doors in the back wall, under the SKY PAD sign (zone_dealer_marrow_lift, by `in`)
  doors: { south: +((P.doorX - XMID) * M).toFixed(2), in: +((P.liftX - XMID) * M).toFixed(2) },
  street_door: { kind: 'sliding', w: +(P.doorHalf * 2 * M).toFixed(2), glass: '#9fc4d4', trim: '#2b2e34' },
  // glass either side of the street door, the whole height of the room bar the head, so the door is glass in glass
  panes: [
    { wall: 'front', a: -(W / 2 - 0.12), b: +(doorU - doorHalfM - 0.11).toFixed(2), y0: 0.05, y1: +(H - 0.35).toFixed(2) },
    { wall: 'front', a: +(doorU + doorHalfM + 0.07).toFixed(2), b: +(W / 2 - 0.15).toFixed(2), y0: 0.05, y1: +(H - 0.35).toFixed(2) },
    { wall: glassSide, a: 0.15, b: +(D - 0.3).toFixed(2), y0: 0.05, y1: +(H - 0.35).toFixed(2) },
  ],
  tone: { wall: '#4a4e56', ceiling: '#34373d', trim: '#8a9098', accent: '#e25c16' },
  display,
  // the showroom's computer beside the sales desk (room-hangar-kiosk.js), between it and the lift, with the floor
  // clear in front of its glass; the flight plugin's `aircraft_desk` stand kind answers it
  kiosk: { at: [0.4, 9.2], face: 'front', label: 'SHOWROOM', kept: 'On the roof pad' },
  // ⚠ the lift (zone_dealer_marrow_lift) and the Sky Pad on the roof (zone_dealer_marrow_pad), with their connections,
  //    power and lights, were written by hand after this script ran. `--floor` re-lays the pad and nothing else of them. A car bought or hired here
  //    is parked at this field, and the pad names it as its ramp, so `embark` works up there.
  decor: {
    rug: false,
    // a batten inside each lit octagon over the plinths, and four over the rest of the floor
    strips: [...display.map((d) => ({ along: 'u', at: d.at, len: 1.6 })), ...[[-5, 2.6], [-5, 7.6], [0.4, 7.6], [4.8, 7.4]].map((at) => ({ along: 'u', at, len: 2.4 }))],
    signs: [
      // the maker the floor is given over to (DEALER_FEATURE), its badge on the plate wall the door looks at.
      // The building's own name is on the girder outside and isn't said again in here
      { wall: 'back', along: -4.35, y: 5.0, h: 0.42, text: DEALER_FEATURE.toUpperCase(), sub: 'MOTOR WORKS', style: 'badge', shape: 'chamfer',
        emblem: DEALER_FEATURE.toLowerCase(), font: 'Black Ops One', hex: '#d6e8ff', plateHex: '#1a1d22', lit: true },
      { wall: 'back', along: -2.1, y: 2.75, h: 0.09, text: 'SKY PAD', style: 'plate', font: 'Overpass', hex: '#d6e8ff', plateHex: '#1a1d22', track: 0.1 },
      { wall: 'left', along: 8.9, y: 2.3, h: 0.1, text: 'STAFF ONLY', style: 'plate', font: 'Overpass', hex: '#f2efe4', plateHex: '#7a1e1e', track: 0.08 },
    ],
    doors: [{ wall: 'left', at: 8.9, w: 1, finish: 'steel' }],
  },
};

// What each turntable says, in the text world, by the car on it (DEALER_BAYS `car`). The cars themselves are
// docs/proposals/hover-cars.md.
const BAY_TEXT = {
  wolverine: 'A Brakk Wolverine in orange on a black steel turntable with a hazard edge: a blunt two-seater welded round four freight fans, the bolts left showing. A card on a stand gives the price and says HIRE BY THE HOUR.',
  hedgehog: 'A Brakk Hedgehog on a black steel turntable with a hazard edge: a squat olive-drab hover bike on two repulsor discs, with a saddle for one and the weld seams left showing. The card says NO DOORS, NO EXCUSES.',
};
const CAR_KIND = { wolverine: 'car,hover car', hedgehog: 'bike,hover bike' };
const CAR_NAME = (car) => car[0].toUpperCase() + car.slice(1);

const spec = {
  slug: SLUG, name: NAME, type: 'vtol_dealer', roomName: NAME,
  x: X, y: Y, entrance: 'south', floors: 2, marker: 'HP', district: 'marrow',

  facade: {
    bgColor: '#161a20', color: '#d6e8ff',
    description: 'A Brakk showroom on the corner of Marrow Street and Meltwater Row: a tall glass hall held in an orange crane gantry, with BRAKK along the girder in stencil letters. On the corner of the roof a Wolverine noses out through a steel ring. There is a landing pad behind it. The doors are <b>north</b>.',
  },

  rooms: [
    { key: 'showroom', name: 'Showroom', floor: 'stone',
      description: 'A tall steel hall with glass on two sides. An orange Wolverine and a Hedgehog bike stand on turntables by the glass, and another Wolverine hangs off the crane in grey primer. The sales desk and the showroom computer are at the back, under a freight fan. The lift, <b>in</b>, goes up to the Sky Pad. Marrow Street is <b>south</b>.',
      window: {
        name: 'the showroom glass',
        description: 'Floor-to-ceiling glass along Marrow Street and round the corner onto Meltwater Row. People slow down on the pavement to look at the cars, and the cars are angled so they can.',
        light: 0.95, visibility: 0.95,
      } },
  ],

  utility: {
    name: 'Plant Room', floor: 'concrete',
    description: 'A low concrete room under the showroom. The building\'s junction box is on one wall and the charger switchgear on the other, in grey cabinets that hum. A cable tray runs up through the ceiling to the roof pad.',
  },

  props: [
    { key: 'desk', room: 'showroom', name: 'the sales desk', objectType: 'fixture',
      description: 'A long steel desk with a dark top, a screen at one end and a tray of key cards at the other. Brakk brochures are fanned out along the front edge.',
      flags: { aliases: 'desk,sales desk,counter,brochures,key cards', interactions: ['lean'], dealer_desk: true,
        look: { arche: 'surface', form: 'reception', dims: [3, 0.8, 1.05] }, spot: { at: [U(P.desk[0]), V(P.desk[1])], turn: 0 } } },
    { key: 'drawer', room: 'showroom', name: 'the desk drawer', objectType: 'fixture',
      description: 'A locked steel drawer under the sales desk, for deposits and spare key cards.',
      flags: { aliases: 'drawer,desk drawer,cash drawer', vendor_safe: true, vendor_npc_id: SALES, hack_difficulty: 4 } },
    ...Object.keys(P.tables).map(dealerBay).map((bay) => ({ key: `bay_${bay.where}`, room: 'showroom', name: `the ${CAR_NAME(bay.car)} turntable`, objectType: 'decoration',
      description: BAY_TEXT[bay.car],
      flags: { aliases: `${bay.car},${bay.car} turntable,turntable,plinth,${CAR_KIND[bay.car]}` } })),
    { key: 'crane', room: 'showroom', name: 'the bridge crane', objectType: 'decoration',
      description: 'An orange bridge crane under the ceiling with a Brakk Wolverine hung off its hook on four chains. The car is in bare grey primer, the way it leaves the welding bay. A tag wired to the bumper says PAINT TO ORDER.',
      flags: { aliases: 'crane,bridge crane,hook,chains,primer wolverine,hanging car' } },
    { key: 'fan', room: 'showroom', name: 'the freight fan', objectType: 'decoration',
      description: 'A Brakk lift fan off a dock crane, four metres across, bolted to the back wall in its eight-sided housing. It is lit from behind and it does not turn.',
      flags: { aliases: 'fan,freight fan,lift fan,blades' } },
    { key: 'paints', room: 'showroom', name: 'the paint panels', objectType: 'decoration',
      description: 'Four sheets of door steel on the wall in the factory colours: orange, black, primer and plum. A card under them says ALL FOUR THE SAME PRICE.',
      flags: { aliases: 'paints,panels,paint panels,colours,swatches' } },
    { key: 'lift', room: 'showroom', name: 'the lift', objectType: 'decoration',
      description: 'A glass lift in the back wall with SKY PAD over it. It goes up to the roof, where the cars you buy are parked.',
      flags: { aliases: 'lift,glass lift,lift door,elevator,sky pad,pad' } },
    { key: 'chairs', room: 'showroom', name: 'the waiting chairs', objectType: 'furniture',
      description: 'Two low leather chairs and a glass table by the window, where people sit while the paperwork is done.',
      flags: { aliases: 'chairs,chair,waiting chairs,table', interactions: ['sit'] } },
  ],
};
const AMBIENCE = {
  showroom: [
    'The chains on the crane tick as the car on the hook settles.',
    'Somebody on the pavement cups their hands against the glass to look at the Wolverine.',
    'The lift behind the desk hums up to the roof and comes back down.',
  ],
  facade: [
    'The cars behind the glass catch the light as a cloud moves off.',
    'A hover car settles onto the roof pad and its fans wind down.',
    'Somebody stops on the corner to look up at the car in the ring.',
  ],
  pad: [
    'The pad lights breathe a slow pale blue.',
    'The windsock behind the lift head snaps round and goes slack.',
    'Somebody down on the corner points up at the car in the ring.',
  ],
};

// ── --floor: THE SHOW FLOOR AND THE WORDS, and nothing else ──────────────────────────────────
if (FLOOR) {
  const PAD = `zone_${SLUG}_pad`, sz = real.get('zones', SHOWROOM), fz = real.get('zones', FACADE), pz = real.get('zones', PAD), sr = spec.rooms[0];
  if (!sz || !pz || fz?.flags?.building_name !== NAME) throw new Error('--floor needs the dealership already standing');
  real.patch('zones', SHOWROOM, { description: sr.description, ambient_events: AMBIENCE.showroom, flags: { ...sz.flags, floor: 'stone', room } });
  real.patch('zones', FACADE, { description: spec.facade.description, ambient_events: AMBIENCE.facade });
  // The Sky Pad: the roof from the lift head's face to the girder, and across from the party wall's side to clear of
  // the ring on the corner (dealership.js D.RING). The landing circle is the middle of the tile, whatever the room's width.
  // ⚠ The street view stands a building's rooms 0.02 of a tile in front of the model's own glass (doorway-measure.js
  // BAY_BACK) and on the ground, not on its floor slab. So the circle is that much further back in the room, and the deck
  // is laid a centimetre over the model's roof, or the model's own H shows beside this one.
  const w = 11.4, east = 0.4226, mid = east - w / 2 / M, lift = 0.117, inset = 0.02, roof = P.ceil + 0.030;
  const front = P.yFront + inset - D / M + pz.flags.room.d / M, pad = [+(mid * M).toFixed(2), +(front * M).toFixed(2)], slab = +(roof * M + 0.03 - H).toFixed(2);
  real.patch('zones', PAD, { ambient_events: AMBIENCE.pad,
    description: 'The roof of Higher Purchase: a dark plate deck with a landing circle in the middle, ringed in lamps, and a rail round the edge. A big steel ring stands on the corner with a Wolverine halfway out of it. Cars bought downstairs are parked here. The lift down to the showroom is <b>in</b>.',
    flags: { ...pz.flags, floor: 'metal', room: { ...pz.flags.room, w, slab, ground: 'rubber', doors: { ...pz.flags.room.doors, in: +((lift - mid) * M).toFixed(2) },
      decor: { ...pz.flags.room.decor, pad: { ...pz.flags.room.decor.pad, at: pad } }, stand: { ...pz.flags.room.stand, at: pad } } } });
  for (const p of spec.props) {
    const id = `furn_${SLUG}_${p.key}`, was = real.get('furniture', id);
    real.patch('furniture', id, { id, name: p.name, object_type: p.objectType, zone_id: SHOWROOM, description: p.description, flags: { ...(was?.flags || {}), ...p.flags } });
  }
  const out = real.flush({ dryRun: DRY });
  console.log(`${DRY ? 'DRY RUN: ' : ''}${out.length} file(s) written`);
  for (const f of out) console.log('  ' + path.relative(process.cwd(), String(f.file || f.path || f)));
  process.exit(0);
}
const ids = await authorBuilding(store, spec);

// The showroom is the field's own room: it names the facade as its ramp, so the flight plugin's
// counter is dealt on the way in and `buy`, `rent`, `sell` and `hangaract` work at the desk.
const sz = real.get('zones', SHOWROOM);
real.patch('zones', SHOWROOM, { name: `${NAME} Showroom`, bg_color: '#161a20', color: '#d6e8ff',
  ambient_events: AMBIENCE.showroom,
  // no `hangar_interior`: that opens the full-screen hangar on the way in, and this is walked like any room
  flags: { ...Object.fromEntries(Object.entries(sz.flags).filter(([k]) => k !== 'hangar_interior')), hangar_ramp: FACADE, room } });
real.patch('zones', PLANT, { name: `${NAME} Plant Room` });
real.patch('furniture', `furn_light_${SHOWROOM}`, { name: 'the showroom lights',
  description: 'Rows of white light battens in the ceiling, and a spot over each turntable.' });
real.patch('airfields', FIELD, { id: FIELD, name: NAME, dealer: true, rental: true, charter: false, charter_vtol_only: false,
  vtol_only: true, fuels: ['charge'], lawless: false, residents_only: null, surface: null, theme: null });

// ── 3. THE STAFF ────────────────────────────────────────────────────────────────────────────
const HOURS = Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [{ from: 8, to: d === 'sun' ? 17 : 20 }]]));
const person = (id, o) => real.patch('npcs', id, {
  id, name: o.name, sex: o.sex, description: o.description, npc_type: 'vendor', faction: null, hp: o.hp, hp_max: o.hp,
  home_zone: HOME, work_zone_id: SHOWROOM, behaviour_graph: VENDOR_GRAPH, dialogue_tree: o.dialogue,
  chitchat: o.chitchat, banter: [], home_activities: [],
  flags: { ...(real.get('npcs', id)?.flags || {}), clothing_layers: o.clothing, personality: o.personality, ...(o.post ? { post: o.post, post_gap: 0.5 } : {}) },
  vendor_shop_name: NAME, vendor_inventory: [], vendor_schedule: HOURS, vendor_restock_rate: 0, vendor_stock_size: 0,
  studio_zone_id: null, wander_zones: [], wanders: 0,
});
person(SALES, {
  name: 'Lucian Varney', sex: 'male', hp: 22, personality: 'vendor', post: `furn_${SLUG}_desk`,
  description: 'A tall man in a grey suit with no tie and very clean shoes. He stands with his hands behind his back until you look at a car for more than a few seconds, and then he is beside you.',
  clothing: ['a grey two-button suit', 'a white open-collar shirt', 'polished black shoes', 'grey boxers'],
  chitchat: [
    '"Sit in it. It costs nothing to sit in it."',
    'wipes a fingerprint off the Wolverine\'s door with his cuff',
    '"The Hedgehog\'s the one people buy. The Wolverine\'s the one they come in to look at."',
    'straightens the brochures on the desk so the edges line up',
    '"Hire one for an hour first. Most people are back before the hour\'s up, asking about colours."',
    'watches somebody on the pavement look at the cars, and waits',
  ],
  dialogue: {
    root: {
      text: ['"Which one are you looking at?"', '"Take your time. They\'re not going anywhere."'],
      text_by_relation: {
        first: '"Lucian Varney. We sell Brakk here, only Brakk." He nods at the turntables. "Have a look round."',
        known: '"Back again." He looks pleased about it. "Same one, or have you changed your mind?"',
        familiar: '"There you are. How\'s she flying?"',
      },
      options: [
        { label: 'What have you got?', next: 'makers' },
        { label: 'How do I buy one?', next: 'buying' },
        { label: 'Can I try one first?', next: 'hire' },
        { label: 'Where do I keep it?', next: 'parking' },
        { label: 'Do you buy them back?', next: 'selling' },
        { label: 'Just looking.', next: 'bye', enabled: true, actions: [], conditions: [] },
      ],
    },
    makers: {
      text: '"Two, both Brakk. The Wolverine\'s the car. It seats two and it\'s built like a dock crane. The Hedgehog\'s the bike. It\'s half the price and you\'ll get rained on." He shrugs. "If you want another make, try the airport."',
      options: [{ label: 'How do I buy one?', next: 'buying' }, { label: 'Back up.', next: 'root' }],
    },
    buying: {
      text: '"On the screen by the desk. Or tell me: <b>buy</b> is the list and <b>buy wolverine</b> buys you one. She\'s on the roof pad by the time you\'ve signed. You\'ll need a licence to fly her off it."',
      options: [{ label: 'Where do I keep it?', next: 'parking' }, { label: 'Back up.', next: 'root' }],
    },
    hire: {
      text: '"<b>rent</b> one. You pay for the hour and bring her back to the pad. If you like her, we talk."',
      options: [{ label: 'Back up.', next: 'root' }],
    },
    parking: {
      text: '"Marrow Street Parking, next door. Land on their roof, <b>garage park</b>, and keep the ticket. It\'s free, which is why we built here."',
      actions: [{ action: 'GPS_TO', zone: GARAGE }],
      options: [{ label: 'Back up.', next: 'root' }],
    },
    selling: {
      text: '"We do. Land her on the pad, come down, and <b>sell</b> at the desk. You won\'t get what you paid."',
      options: [{ label: 'Back up.', next: 'root' }],
    },
    bye: { text: '"I\'ll be here."', options: [] },
  },
});
person(TECH, {
  name: 'Marlowe Dax', sex: 'female', hp: 24, personality: 'gruff',
  description: 'A short woman in grey overalls with a charge meter clipped to one pocket and a rag in the other. Her forearms are freckled with small burns. She looks at the cars the way other people look at a kettle that is about to boil.',
  clothing: ['grey zip-front overalls with the sleeves pushed up', 'a black vest', 'black work boots', 'grey briefs'],
  chitchat: [
    'crouches by a fan duct and turns a blade a few degrees with one finger',
    '"Don\'t lean on that one. It\'s just been polished and he\'ll blame me."',
    'reads the charge meter, taps it, and reads it again',
    '"They all take the same charge. Whatever he tells you about range, halve it in the cold."',
    'wipes her hands on the rag and puts it back in the same pocket',
  ],
  dialogue: {
    root: {
      text: ['"If it\'s about buying, that\'s him at the desk."', '"Mind the edge of the turntable. People trip on it."'],
      text_by_relation: {
        first: '"Marlowe. I keep them charged and I fix what people bring back." She looks at your hands. "You fly?"',
        known: '"You again. Anything broken?"',
        familiar: '"Bring her round to the pad if she\'s pulling. I\'ll have a look."',
      },
      options: [
        { label: 'Which one would you buy?', next: 'pick' },
        { label: 'Can you fix mine?', next: 'fix' },
        { label: 'Never mind.', next: 'bye', enabled: true, actions: [], conditions: [] },
      ],
    },
    pick: {
      text: '"The Wolverine. It\'s ugly and nothing on it is hard to get at." She nods at the Hedgehog. "That one\'s fun until it rains."',
      options: [{ label: 'Back up.', next: 'root' }],
    },
    fix: {
      text: '"Land her on the roof pad and ask at the desk. <b>repair</b> for the hull, <b>refuel</b> for charge. I do the work, he does the bill."',
      options: [{ label: 'Back up.', next: 'root' }],
    },
    bye: { text: '"Right."', options: [] },
  },
});
// They share The Flute 7B, two doors along. The row names Lucian; Marlowe shares his home_zone.
real.patch('npc_residences', HOME, { zone_id: HOME, npc_id: SALES, note: null });

// ── 4. THE FACADE, once the tile is free ─────────────────────────────────────────────────────
if (WHOLE) {
  const f = real.get('zones', FACADE);
  real.patch('zones', FACADE, {
    ambient_events: AMBIENCE.facade,
    flags: { ...f.flags, sign_trade: TRADE, airfield_id: FIELD, hangar_interior_zone: SHOWROOM, dealer_stock: 'hover_car, hover_bike', dealer_maker: 'Brakk Motor Works' },
  });
  // The garage next door named its old neighbour.
  const g = real.get('zones', GARAGE);
  if (g?.description?.includes('between Adequate! and The Flute')) {
    real.patch('zones', GARAGE, { description: g.description.replace('between Adequate! and The Flute', `between ${NAME} and The Flute`) });
  }
}

const written = real.flush({ dryRun: DRY });
if (DRY) for (const w of written) console.log('  ' + path.relative(process.cwd(), String(w.file || w.path || w)));
// `authorBuilding` writes a `conn_hf_*` file for the plant room's stair; authorUtilityRoom's own covers the pair.
const removed = [];
{
  const dir = path.join(real.baseDir, 'connections');
  const mine = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.startsWith(`conn_util_${SHOWROOM}_`)) : [];
  const dup = path.join(dir, `conn_hf_${SLUG}_showroom_down.json`);
  if (mine.length && fs.existsSync(dup)) { if (!DRY) fs.unlinkSync(dup); removed.push(path.basename(dup)); }
}
console.log(`${DRY ? 'DRY RUN: ' : ''}${written.length} file(s) written${removed.length ? `, ${removed.length} duplicate connection dropped` : ''}`);
console.log(WHOLE ? `  facade ${ids.facadeId}  map ${ids.mapId}  utility ${ids.utilityRoomId}`
  : `  rooms only: ${FACADE} is still ${still || 'open ground'}. Run again with --adequate x,y to move it and write the facade.`);
console.log('\nnext:\n  node scripts/content/mint-connections.mjs --write\n  npm run content:lint');
