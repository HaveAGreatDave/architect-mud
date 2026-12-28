// Batter Days' dining room, over the shop (docs/proposals/batter-days.md "The dining room").
//
// WRITES CONTENT. Run it from the repo root, then `npm run content:import`:
//
//   node scripts/content/batter-days-upstairs.mjs [--dry-run]
//
// The shop is walked in GLASS from here on, and a stair up its west wall goes to a dining room on the floor above,
// with the shop's logo (client/game/assets/logos/batter-days.webp) painted on the back wall. Run it after
// scripts/content/fish-works.mjs, which builds the shop itself and writes the old text back.
//
// ⚠ THE ROOMS ARE THE MODEL'S SIZE (the `chippy` arm, glass/models/twin-pass.js, at 903,906's own seed): 12.1 m wide,
// 14.5 m deep, storeys of 3.44 m. Both rooms are the front 8.6 m; the prep room and the flats have the rest. The
// windows are where the arm draws them, in the numbers below, so move them there first. A tile move re-rolls all of it.
import { loadContentStore } from './halcyon/lib.mjs';

const DRY = process.argv.includes('--dry-run');
const store = loadContentStore();

const STREET = 'zone_district_903_906', SHOP = 'zone_batter_shop', DINING = 'zone_batter_dining';
const BUILDING = 'Batter Days Fish & Chips', GIL = 'npc_batter_fryer';
const W = 12.1, D = 8.6, H = 3.44;
const CREAM = '#ece4d0', NAVY = '#18304f', BLUE = '#2e609c', ORANGE = '#ec8028';

// face 180: the street is south. v is back from the street wall and u is across the room.
// ⚠ LEFT AND RIGHT ARE AS YOU FACE THE STREET FROM INSIDE, so `left` (u negative) is EAST here and `right` is WEST. A
// door's number in `doors` is metres from the middle of its wall, and along the front and back walls it runs the other way from u.

// The stair: 19 risers, 4.86 m of flight up the west wall from v 2.4 to 7.26, landing at the back of the room above.
const STAIR = { at: [5.4, 2.4], climb: 'back', w: 0.95 }, LANDING = [5.4, 7.26];
const room = (o) => ({ w: W, d: D, h: H, face: 180, studio: false, balcony: false, finish: 'plain', ground: 'tile', ...o });
const sash = (wall, at, hw, y0, y1) => ({ wall, a: +(at - hw).toFixed(2), b: +(at + hw).toFixed(2), y0, y1, kind: 'sash' });
const TILE = { kind: 'tile', hex: '#dfe6ea', trim: BLUE, y1: 1.5 };

// ── the shop ────────────────────────────────────────────────────────────────
{
  const z = store.get('zones', SHOP);
  store.patch('zones', SHOP, {
    description: 'A blue-and-white tiled room with a steel counter across the back and a hot cabinet at the end of it, the battered fish lined up gold under its lamps. Three fryers sit under a hood behind it, below the menu board. Stairs climb the west wall to the dining room. The tables are out east, under the awnings, and the prep room is through the back.',
    exits: { ...z.exits, up: DINING },
    flags: { ...z.flags, room: room({
      doors: { south: 0, north: 4.7, east: -2.7 }, street_door: { kind: 'single', glass: '#6e7f8a', trim: CREAM, w: 1.05 },
      stair: STAIR, stairwell: { wall: 'back', at: 5.44 },   // the cellar's door, under the top of the stair (fit-stair-doors.mjs)
      // the shopfront's two panes, either side of the door
      panes: [{ wall: 'front', a: -4.6, b: -0.75, y0: 0.38, y1: 2.2 }, { wall: 'front', a: 0.75, b: 4.6, y0: 0.38, y1: 2.2 }],
      tone: { wall: CREAM, trim: NAVY, ceiling: '#e8e6de', floor: '#c9d2d8', accent: ORANGE },
      decor: { rug: false, walls: [TILE],
        strips: [{ along: 'u', at: [-1.6, 3], len: 1.5 }, { along: 'u', at: [2.2, 3], len: 1.5 }, { along: 'u', at: [-1.6, 6.6], len: 1.5 }, { along: 'u', at: [2.2, 6.6], len: 1.5 }],
        signs: [{ wall: 'back', along: -4.7, y: 2.45, h: 0.1, text: 'Staff only', style: 'enamel', hex: CREAM, plateHex: NAVY },
          { wall: 'right', along: 1.5, y: 1.95, h: 0.13, text: 'Tables upstairs', style: 'enamel', hex: CREAM, plateHex: '#b8560e', icon: 'arrow-up' }],
        marks: [{ kind: 'enamel', wall: 'back', at: -0.4, y: 2.62, w: 3.3, h: 0.5, text: 'Fish  Chips  Sausage  Peas', tint: ORANGE, font: 'Staatliches' }] },
    }) },
  });
}

// ── the prep room ─ behind the shop, 5.66 m to the plot line, where the works' own wall is ──────────────
{
  const z = store.get('zones', 'zone_batter_prep');
  store.patch('zones', 'zone_batter_prep', { flags: { ...z.flags, room: room({ d: 5.66, windowless: true, doors: { south: 4.7, north: 0 },
    tone: { wall: '#dcdcd2', trim: NAVY, ceiling: '#dedcd4', floor: '#aab0b2', accent: ORANGE },
    decor: { rug: false, walls: [{ ...TILE, y1: 1.6 }], strips: [{ along: 'u', at: [-3, 2.8], len: 1.5 }, { along: 'u', at: [2.4, 2.8], len: 1.5 }], grates: [[0.4, 2.8, 0.8, 0.4]],
      doors: [{ wall: 'back', at: 0, w: 1, finish: 'steel' }],   // over the link to the cutting floor: the way through (linkDoorsOf)
      signs: [{ wall: 'back', along: 0, y: 2.45, h: 0.1, text: 'Fish works', style: 'enamel', hex: CREAM, plateHex: NAVY }] } }) } });
}

// ── the dining room ─────────────────────────────────────────────────────────
store.patch('zones', DINING, {
  id: DINING, name: `${BUILDING}: The Dining Room`, map_id: 'map_int_batter', parent_zone: STREET,
  grid_x: 0, grid_y: 0, grid_z: 1, ambient_theme: 'indoors',
  description: 'The room over the shop, with windows on three sides and the floor warm from the fryers underneath. There are two booths by the east windows, a table in the bay over the front door and two more in the middle. The shop\'s logo is painted across the back wall, a battered fish in a sailor\'s hat who isn\'t pleased to see you. The dumb waiter beside it brings the food up.',
  ambient_events: [
    'A bell rings, and the dumb waiter comes up with two suppers on it.',
    'A gull lands on the window sill, looks at every plate in the room, and leaves.',
    'The fryers hiss downstairs and the smell of chips comes up through the floor.',
    'Somebody bangs the bottom of a brown sauce bottle, and then bangs it harder.',
  ],
  exits: { down: SHOP },
  flags: { building_name: BUILDING, building_type: 'chip_shop', floor: 'boards', is_building: true, is_interior: true, world_exit_zone: STREET,
    window: { name: 'the bay window', light: 0.8, visibility: 0.9,
      description: 'Three tall windows in a bay over the front door. Greenside Row is below, past the tops of the orange awnings.' },
    room: { ...room({
      doors: { down: LANDING },
      panes: [...[-1.3, 0, 1.3].map((u) => sash('front', u, 0.45, 1.03, 2.75)), ...[-4.17, 4.17].map((u) => sash('front', u, 0.61, 0.89, 2.75)),
        ...[2.3, 5.75].map((v) => sash('left', v, 0.61, 0.89, 2.75)), ...[3.45, 7.77].map((v) => sash('right', v, 0.61, 0.89, 2.75))],
      tone: { wall: CREAM, trim: NAVY, ceiling: '#efe9da', floor: '#a47c52', accent: ORANGE },
      decor: { rug: false, walls: [{ kind: 'paint', hex: BLUE, line: ORANGE, trim: NAVY, y1: 1.0 }],
        pendants: [[2.3, 3.9], [-1.2, 4.4], [0, 1.4], [-4.9, 2.3], [-4.9, 5.75]].map((at) => ({ at, kind: 'school', y: 2.35, k: 0.7, tint: [1.1, 0.98, 0.82] })),
        doors: [{ wall: 'back', at: -4.9, w: 0.9, finish: 'paint' }],
        signs: [{ wall: 'back', along: -4.9, y: 2.4, h: 0.09, text: 'Private', style: 'enamel', hex: CREAM, plateHex: NAVY }],
        marks: [{ kind: 'mural', wall: 'back', at: 0, y: 2.22, w: 2.46, h: 2.1, img: 'logos/batter-days.webp' }] },
    }), ground: undefined } },
});
{ const z = store.get('zones', DINING); delete z.flags.room.ground; store.put('zones', z); }   // boards, not the shop's tile

store.patch('connections', 'conn_hf_batter_shop_up', { id: 'conn_hf_batter_shop_up', a: SHOP, b: DINING, dir: 'up', blocked: false, lockable: false, one_way: false });

store.patch('zones', STREET, {
  description: 'A chip shop painted harbour blue, with orange awnings over a wide lit window and BATTER DAYS in orange across the front. Its dining room is on the floor above, behind the bay window over the door, and there\'s a floor of flats over that. Picnic tables stand under the awnings. A steel flue up the back breathes steam, and behind it the fish works carries straight on.',
});

// ── power and light ─────────────────────────────────────────────────────────
// ⚠ A room with no power_zones row is scored as open air. The light lands off; seed-runtime's lightAuthoredFixtures lights it.
store.patch('power_zones', DINING, { ...store.get('power_zones', SHOP), id: DINING, name: `${BUILDING}: The Dining Room` });
store.patch('furniture', 'furn_light_' + DINING, { id: 'furn_light_' + DINING, zone_id: DINING, name: 'the globe lamps', object_type: 'light', light_type: 'overhead', lumen_output: 2400, power_draw_kw: 0.05, flags: {},
  description: 'Five glass globes on brass rods, one over each table, a little yellow from years of frying.' });

// ── furniture ───────────────────────────────────────────────────────────────
const place = (id, look, spot, extra = {}) => { const f = store.get('furniture', id); store.patch('furniture', id, { flags: { ...f.flags, look, spot, ...extra } }); };
const piece = (key, zone_id, name, description, look, spot, flags = {}, object_type = 'furniture') => store.patch('furniture', `furn_batter_${key}`,
  { id: `furn_batter_${key}`, zone_id, name, description, object_type, flags: { look, spot, ...flags } });

// the shop's own pieces, given a shape and a place
piece('counter', SHOP, 'the counter', 'A steel counter across the back of the shop, wiped down so often that the edge has gone bright. Paper is stacked at one end and the salt and vinegar stand at the other.',
  { arche: 'surface', form: 'counter', dims: [4.6, 0.75, 1.0] }, { at: [-0.7, 5.4], turn: 0 }, { aliases: ['counter', 'steel counter'], interactions: ['lean'], serves: GIL }, 'fixture');
place('furn_batter_cabinet', { arche: 'cabinet', form: 'vitrine', dims: [1.2, 0.7, 1.35] }, { at: [2.3, 5.4], turn: 0 }, { aliases: ['cabinet', 'hot cabinet', 'glass', 'lamps'] });
store.patch('furniture', 'furn_batter_cabinet', { description: 'A glass cabinet at the end of the counter with heat lamps in its roof. Battered fish, sausages and a tray of loose scraps sit on the racks, all of it the same gold.' });
place('furn_batter_range', { arche: 'hob', form: 'range', dims: [2.7, 0.75, 0.95] }, { wall: 'back', along: -0.4 });
place('furn_batter_bench', { arche: 'bench', form: 'bench', dims: [1.8, 0.5, 0.85] }, { wall: 'left', along: 4.6 });

// the prep room's
place('furn_batter_sink', { arche: 'sink', form: 'trough', dims: [1.5, 0.6, 0.9] }, { wall: 'right', along: 1.5 });
place('furn_batter_table', { arche: 'surface', form: 'counter', dims: [2.0, 0.8, 0.9] }, { at: [3.0, 2.9], turn: 0 });
place('furn_batter_peeler', { arche: 'cabinet', form: 'cupboard', dims: [0.7, 0.7, 1.2] }, { wall: 'right', along: 3.9 });
place('furn_smoker_drum', { arche: 'cabinet', form: 'cupboard', dims: [0.8, 0.7, 1.3] }, { wall: 'back', along: -4.6 });
place('furn_charcoal_grill', { arche: 'hob', form: 'range', dims: [1.1, 0.65, 0.92] }, { wall: 'back', along: -3.1 });

// upstairs: two booths by the east windows, a table in the bay, two in the middle, and the dumb waiter
const AL = (...a) => ({ aliases: a });
for (const [n, v, where] of [[1, 2.3, 'front'], [2, 5.75, 'back']]) {
  piece(`booth_${n}a`, DINING, `the ${where} booth`, 'A high-backed booth by the window with the vinyl split along one seam and taped. Two people fit on it, or one and a wet coat.',
    { arche: 'bench', form: 'booth', fabric: BLUE, dims: [1.4, 0.7, 1.15] }, { at: [-5.2, +(v - 0.98).toFixed(2)], turn: 180 }, { ...AL('booth', `${where} booth`, 'seat'), interactions: ['sit'] });
  piece(`booth_${n}b`, DINING, `the ${where} booth, far side`, 'The other half of the booth. Somebody has written the Saturday scores on the back of it in biro.',
    { arche: 'bench', form: 'booth', fabric: BLUE, dims: [1.4, 0.7, 1.15] }, { at: [-5.2, +(v + 0.98).toFixed(2)], turn: 0 }, { ...AL('far side', `${where} booth far side`), interactions: ['sit'] });
  piece(`table_${n}`, DINING, `the ${where} booth table`, 'A blue formica table with a steel edge, bolted to the floor. Salt, malt vinegar and brown sauce stand against the window.',
    { arche: 'table', form: 'dining', dims: [1.3, 0.7, 0.76] }, { at: [-5.2, v], turn: 0 }, { ...AL(`${where} booth table`, 'salt', 'vinegar', 'brown sauce'), interactions: ['examine'] });
}
for (const [key, name, at, words, chairs] of [
  ['bay', 'the bay table', [0, 1.55], 'The table everybody wants, in the bay over the front door. You can see Greenside Row both ways and who\'s about to come in.', [[-1.05, 0, -90], [1.05, 0, 90]]],
  ['middle', 'the long table', [2.3, 3.9], 'A scrubbed timber table with six initials and one fish carved into it.', [[0, -0.78, 180], [0, 0.78, 0]]],
  ['back', 'the back table', [-1.2, 4.4], 'A timber table under the logo, with a folded beer mat under one leg.', [[0, -0.78, 180], [0, 0.78, 0]]],
]) {
  piece(`dining_${key}`, DINING, name, words, { arche: 'table', form: 'dining', dims: [1.3, 0.8, 0.76] }, { at, turn: 0 }, { ...AL(name.replace('the ', ''), 'table'), interactions: ['examine'] });
  chairs.forEach(([du, dv, turn], i) => piece(`chair_${key}_${i + 1}`, DINING, `a chair at ${name}`, 'A blue-painted wooden chair, chipped back to the timber on the top rail.',
    { arche: 'seat', form: 'chair', fabric: BLUE }, { at: [+(at[0] + du).toFixed(2), +(at[1] + dv).toFixed(2)], turn }, { ...AL('chair', `${key} chair`), interactions: ['sit'] }));
}
piece('dumbwaiter', DINING, 'the dumb waiter', 'A hatch in the back wall with a steel box on a rope behind it, and a brass bell on the frame. The food comes up from the fryers in it and the plates go down.',
  { arche: 'cabinet', form: 'cupboard', dims: [0.8, 0.4, 1.5] }, { wall: 'back', along: 2.6 }, { ...AL('dumb waiter', 'dumbwaiter', 'hatch', 'bell', 'rope'), interactions: ['examine'] }, 'fixture');
piece('mural', DINING, 'the logo on the wall', 'The shop\'s name in fat gold letters on a navy and orange badge, with "Est. 1924" over the top and "Coldwater Basin" underneath. In the middle a scowling battered fish in a white sailor\'s hat jumps out of the fat.',
  undefined, undefined, AL('logo', 'mural', 'fish', 'sign', 'painting', 'badge'), 'decoration');
{ const f = store.get('furniture', 'furn_batter_mural'); delete f.flags.look; delete f.flags.spot; store.put('furniture', f); }   // the picture is the room's mark

// ── Gil ─────────────────────────────────────────────────────────────────────
{
  const n = store.get('npcs', GIL), t = structuredClone(n.dialogue_tree);
  if (!t.root.options.some((o) => o.next === 'upstairs')) t.root.options.splice(4, 0, { label: 'What\'s upstairs?', next: 'upstairs' });
  t.upstairs = { text: '"Tables." He points the tongs at the stairs. "Take your supper up, it\'s warmer than out there. Keep the windows shut or you\'ll be sharing it with a gull."', options: [{ label: 'Back up.', next: 'root' }] };
  store.patch('npcs', GIL, { dialogue_tree: t, flags: { ...n.flags, post: 'furn_batter_counter', post_gap: 0.45 } });
}

const out = store.flush({ dryRun: DRY });
console.log(DRY ? 'would write' : 'wrote', JSON.stringify(out, null, 1).slice(0, 2500));
