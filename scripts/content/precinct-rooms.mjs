// The rooms of Precinct 9 (923,911), laid out for the one world: each room's
// `flags.room`, a `flags.look` on every row that stands in one, and the rows the rooms' text promises. GLASS
// draws them inside the building (docs/proposals/one-world-interiors.md), from the same specs the Stage reads.
//
//   node scripts/content/precinct-rooms.mjs
//   npm run content:lint
//   node scripts/content/building-stage.mjs map_int_mq_precinct
//
// Idempotent: every id is fixed and a file is only written when it would change. Edit this and run it again,
// not the JSON.
//
// ⚠ THE ROOMS FIT THE MODEL (glass/models/downtown.js `police`). At 923,911 (skyline-scale.js buildingScale) the
// precinct's walls are 15.1 m square and 14.4 m to the attic's top: four storeys, the ground floor 3.3 m high.
// If the tile moves, its size moves and these numbers with it. The street door is under the portico in the
// middle of the east face, so the lobby is on the east front with its door 1.8 m north of its own middle.
//
// The frame: every room faces east (face 90), so the front wall is east, right is south, left is north and back
// is west. A spot's `at` is [u, v]: u south of the room's middle, v west of its east wall. In the building's own
// metres (x east, y north, the middle of the plate 0,0) the rooms are:
//   lobby     x 2 to 7.2, y -4.6 to 1        the duty desk behind glass in the south-west corner, the bench, the card machine
//   bullpen   x -3 to 7.2, y 1 to 5          north of the lobby, the desks shoved together
//   util      x 3 to 7.2, y 5 to 7.2         off the bullpen's north wall
//   holding   x -1 to 4.6, y -6 to 1         the basement, under the lobby; its stair climbs north into the lobby
//   gym       x -7.2 to -1, y -6 to 1        west of holding
//   showers   x 4.6 to 7.2, y -6 to 1        east of holding
//   block     x -7.2 to 7.2, y 1.3 to 7.2    the cell block, north of all three (docs/proposals/precinct-9.md)
//
// ⚠ THE BLOCK CAN'T BE WIDER THAN 5.9 m: at 6.2 its north wall comes 20 cm out through the building's.
//
// (The Yards Tenement's lobby was laid out here once. scripts/content/yards-fit.mjs has it now, on a different plan.)
import fs from 'node:fs';
import path from 'node:path';
import { CONTENT_DIR, canonicalJson } from './lib.mjs';

const file = (dir, id) => path.join(CONTENT_DIR, dir, `${id}.json`);
const read = (dir, id) => JSON.parse(fs.readFileSync(file(dir, id), 'utf8'));
let wrote = 0;
const save = (dir, row) => {
  const f = file(dir, row.id), text = canonicalJson(row);
  if (fs.existsSync(f) && fs.readFileSync(f, 'utf8') === text) return;
  fs.writeFileSync(f, text, 'utf8');
  wrote++;
};

const P = 'zone_mq_precinct_';
const east = { balcony: false, studio: false, face: 90 };
// institutional grey over a blue dado, the trim the force's navy
const GREY = { accent: '#36446a', ceiling: '#b4b8bc', trim: '#26304a', wall: '#9a9ea2' };
const SLAB = { accent: '#4a4e52', ceiling: '#6a6c6e', trim: '#2e3032', wall: '#7c7e80' };   // the basement's bare concrete
const WET = { accent: '#5a6a6a', ceiling: '#a8aa9e', trim: '#3a4040', wall: '#b4ae90' };    // tiles gone the colour of a bad tooth

// Holding's concrete, darker with what's soaked into it
const FILTH = { accent: '#2e2f2c', ceiling: '#3a3934', trim: '#1c1d1a', wall: '#4a473e' };

// ── THE CELL BLOCK ──────────────────────────────────────────────────────────────────────────────────
// Six cells down the north wall, numbered from the east (the front wall, v 0), and a gangway along the south of them.
// Cell n is v (n-1) x 2.4 to n x 2.4. In each: the bunk along its east side with the head to the outside wall, the
// toilet in the far corner, the door opposite the floor between them, sliding east across the foot of the bunk.
//   1 to 3  shut. Their doors are pieces (`hung`), because they slide back when somebody is put in (plugins/jail)
//   4 to 6  stood open for good, and the only ones a player can walk into
const CELL_W = 2.4, BARS = -0.35, CELL_BACK = -2.95, SHUT = [1, 2, 3], CELLS = [1, 2, 3, 4, 5, 6];
const cellV = (n, v) => +((n - 1) * CELL_W + v).toFixed(2);
const BLOCK_DOOR = 1.45;   // a cell door's middle, along its cell
const BONE = { accent: '#26304a', ceiling: '#8e8c82', trim: '#1c2030', wall: '#aca692' };

// The duty desk's middle in the lobby, and how far behind it the officer on duty stands (his `flags.stand`, below)
const DESK = [1.9, 3.95], BEHIND = 0.78;

const ROOMS = {
  // The Block: bone gloss over police navy, a yellow line to stand behind, the pipes along the ceiling, and the vat at
  // the west end looking down the whole length of it.
  [`${P}block`]: {
    ...east, w: 5.9, d: 14.4, h: 3.2, ground: 'concrete', dim: 0.8, daylight: 0.4,
    panes: CELLS.map((n) => ({ wall: 'left', a: cellV(n, 1.0), b: cellV(n, 1.8), y0: 2.66, y1: 2.98 })),
    doors: { south: 0.5 },
    tone: BONE,
    walls: CELLS.slice(0, 5).map((n) => [CELL_BACK, BARS, cellV(n + 1, -0.06), cellV(n + 1, 0.06)]),
    decor: {
      rug: false,
      walls: { kind: 'paint', y1: 1.35, hex: '#2a3754', line: '#c9a227', trim: '#14161c', under: '#6f7f78', seed: 9 },
      cells: CELLS.map((n) => ({ u: [CELL_BACK, BARS], v: [cellV(n, 0), cellV(n, CELL_W)], sides: ['right'],
        door: { side: 'right', at: cellV(n, BLOCK_DOOR), w: 0.9, slide: -1, ...(SHUT.includes(n) ? { hung: true } : { open: true }) } })),
      // (the first eight strips each light the room: the two over the gangway, then a caged lamp a cell)
      strips: [{ at: [1.3, 4.0], along: 'v', len: 1.5 }, { at: [1.3, 10.2], along: 'v', len: 1.5 }, ...CELLS.map((n) => ({ at: [-1.55, cellV(n, 1.35)], cage: true }))],
      pipes: [{ from: [2.62, 0.05, 2.98], to: [2.62, 14.35, 2.98], r: 0.07 }, { from: [2.38, 0.05, 3.03], to: [2.38, 14.35, 3.03], r: 0.04 }],
      paint: [{ kind: 'line', from: [0.5, 0.3], to: [0.5, 12.2] }],
      grates: [[1.4, 2.6, 0.3, 0.3], [1.4, 7.2, 0.3, 0.3], [1.4, 11.4, 0.3, 0.3]],
      lamps: [{ wall: 'right', along: 5.6, y: 2.45, hex: '#ff4a3a' }],
      signs: [
        ...CELLS.map((n) => ({ wall: 'left', along: cellV(n, 1.4), y: 2.05, text: String(n), h: 0.4, style: 'paint', font: 'Saira Stencil One', hex: '#2a3754' })),
        { wall: 'right', along: 3.2, y: 2.0, text: 'STAND BEHIND THE YELLOW LINE', h: 0.13, style: 'paint', font: 'Saira Stencil One', hex: '#2a3754' },
        { wall: 'right', along: 11, y: 2.0, text: 'NO TALKING AFTER 22:00', h: 0.13, style: 'paint', font: 'Saira Stencil One', hex: '#2a3754' },
      ],
      puddles: [{ at: [1.9, 12.3], r: [0.5, 0.35], seed: 23 }, { at: [1.42, 7.2], r: [0.42, 0.34], seed: 24 }],
      damp: [{ at: [-2.6, 13.9], r: 0.5 }, { at: [2.6, 9.0], r: 0.5 }, { at: [2.7, 0.6], r: 0.4 }],
    },
  },
  // The lobby: the duty desk behind its glass, stood out from the back wall beside the stair so the officer can stand behind
  // it, a line to wait at, the bench on the front wall and the screen of WANTED faces on the south one. The floor behind
  // the desk and the stair is the staff's (`staff`: nobody in the lobby's crowd stands on it).
  // ⚠ The desk can't come any further north: the stair's rail ends at u 0.66 and its landing has to stay clear.
  [`${P}lobby`]: {
    ...east, w: 5.6, d: 5.2, h: 3.3, ground: 'terrazzo', glass: [], windowless: true,
    doors: { east: 1.8, north: 0, down: [-2.09, 3.6] },
    street_door: { kind: 'single', w: 1.2, trim: '#26304a', glass: '#6f8494' },
    tone: GREY,
    staff: [[-2.8, 2.8, 4.05, 5.2]],
    decor: {
      rug: false,
      strips: [{ at: [0, 1.6], along: 'u', len: 1.2 }, { at: [0, 3.8], along: 'u', len: 1.2 }],
      screens: [{ wall: 'right', along: 2.45, y: 1.9, w: 1.6, h: 0.9, show: 'ad', text: 'WANTED' }],
      signs: [
        { wall: 'back', along: -0.7, y: 2.5, text: 'PRECINCT 9', h: 0.22, style: 'cut' },
        { wall: 'back', along: DESK[0], y: 2.82, text: 'CITY CHARTER', sub: 'Coldwater', h: 0.055, style: 'badge', shape: 'shield', icon: 'star', plateHex: '#26304a', hex: '#d9c27a' },
        { wall: 'left', along: 4.62, y: 1.75, text: 'STAFF ONLY', h: 0.09, style: 'plate' },
      ],
      paint: [{ kind: 'line', from: [0.75, 2.55], to: [2.7, 2.55] }, { kind: 'line', from: [-2.75, 4.12], to: [-2.12, 4.12] }],
    },
  },
  // The bullpen: four desks shoved together under half-dead lights, the board of red string on the wall by them, and the
  // far end given over to the District 9 Goons, who mostly work here.
  [`${P}bullpen`]: {
    ...east, w: 4, d: 10.2, h: 3.3, ground: 'rubber', windowless: true,
    doors: { south: 2.5, north: 2.5 },
    tone: GREY,
    dim: 0.7,
    decor: {
      rug: false,
      strips: [{ at: [0, 2.5], along: 'v', len: 1.2 }, { at: [0, 5.2], along: 'v', len: 1.2 }, { at: [0, 7.9], along: 'v', len: 1.2 }],
      mags: [{ at: [0.35, 8.5], n: 6, seed: 21 }],
    },
  },
  // The electrical room: the breaker panel and the junction box, nothing else.
  [`${P}util`]: {
    ...east, w: 2.2, d: 4.2, h: 3.3, ground: 'concrete', windowless: true,
    doors: { south: -0.5 },
    tone: SLAB,
    decor: {
      rug: false,
      strips: [{ at: [0, 2.1], along: 'v', len: 1.2, cage: true }],
      drops: [{ wall: 'left', along: 1.2, n: 4 }, { wall: 'left', along: 3.0, n: 3 }],
      signs: [{ wall: 'back', along: 0, y: 2.2, text: 'DANGER 400V', h: 0.1, style: 'plate' }],
    },
  },
  // Holding: the foot of the stair, the way through to the Block in its north wall, and one cage in the south corner
  // for people nobody has booked yet, its door stood open. One caged lamp turned low, and two little barred windows at the
  // top of the south wall, at pavement level. (It had no lamp till 2026-12-25. Everybody in the Block walks out through
  // here, and at night you couldn't see the stair.) The cage is a `cells`: round bars no more than 10 cm apart, solid to the walk.
  [`${P}holding`]: {
    ...east, w: 7, d: 5.6, h: 3.2, ground: 'concrete', dim: 0.4, daylight: 0.22,
    panes: [
      { wall: 'right', a: 3.1, b: 3.7, y0: 2.78, y1: 3.06 }, { wall: 'right', a: 4.6, b: 5.2, y0: 2.78, y1: 3.06 },
    ],
    doors: { west: 0, east: 0, north: -1.2 },
    stair: { at: [1.8, 1.18], climb: 'left', w: 0.8 },
    tone: FILTH,
    decor: {
      rug: false,
      // the cage (u 0.9 to 3.5), barred on its gangway side and its front
      cells: [{ u: [0.9, 3.5], v: [2.4, 5.6], sides: ['front', 'left'], door: { side: 'front', at: 2.2, w: 0.9, open: true, slide: -1 } }],
      strips: [{ at: [-1.0, 3.0], cage: true }],
      grates: [[0, 3.6, 0.4, 0.4], [-2.2, 4.6, 0.3, 0.3], [2.2, 4.6, 0.3, 0.3]],
      // the water that never drains off, and what's left in the corners
      puddles: [{ at: [0.1, 3.7], r: [0.6, 0.45], seed: 3 }, { at: [-2.4, 4.9], r: [0.35, 0.25], seed: 5 }, { at: [2.0, 4.4], r: [0.4, 0.3], seed: 8 }],
      rubbish: [{ at: [-3.0, 5.2], r: [0.4, 0.3], n: 9, seed: 41 }, { at: [3.1, 5.1], r: [0.35, 0.4], n: 8, seed: 42 }, { at: [0, 4.9], r: [0.5, 0.4], n: 6, seed: 43 }],
      damp: [{ at: [-3.2, 3.0], r: 0.7 }, { at: [3.2, 4.0], r: 0.8 }, { at: [-1.6, 5.4], r: 0.6 }, { at: [1.6, 5.3], r: 0.7 }, { at: [0, 0.4], r: 0.5 }],
    },
  },
  // The pit: a concrete box, one caged lamp, the bench bolted through the slab, the tally on the far wall.
  [`${P}gym`]: {
    ...east, w: 7, d: 6.2, h: 3.2, ground: 'concrete', windowless: true,
    doors: { east: 0 },
    tone: SLAB,
    decor: {
      rug: false,
      strips: [{ at: [0, 3.1], cage: true }],
      signs: [{ wall: 'back', along: 0, y: 1.7, text: 'IIII IIII IIII IIII IIII IIII', h: 0.3, style: 'paint' }],
    },
  },
  // The wash block: six heads on one pipe (the gang shower on its front wall), a trench drain, no doors on anything.
  // The tiles have gone the colour of a bad tooth and the floor is never dry (`wet`, `puddles`).
  [`${P}showers`]: {
    ...east, w: 7, d: 2.6, h: 3.2, ground: 'tile', windowless: true, wet: true,
    doors: { west: 0 },
    tone: WET,
    decor: {
      rug: false,
      walls: { kind: 'tile', hex: '#c8bc98', y1: 2.1 },
      strips: [{ at: [0, 1.3], along: 'u', len: 1.2, cage: true }],
      puddles: [{ at: [-2.2, 0.9], r: [0.7, 0.4], seed: 11 }, { at: [0.6, 1.0], r: [0.9, 0.45], seed: 12 }, { at: [2.4, 1.6], r: [0.5, 0.35], seed: 13 }, { at: [-0.6, 1.9], r: [0.4, 0.3], seed: 14 }],
      damp: [{ at: [-2.6, 2.2], r: 0.5 }, { at: [2.8, 2.2], r: 0.4 }],
    },
  },
};

// ── THE ROWS THAT EXIST ─────────────────────────────────────────────────────────────────────────────
const PLACE = {
  furn_dd_precinct_bench: { spot: { wall: 'front', along: 0.75 } },
  furn_cardmach_precinct: { spot: { wall: 'right', along: 0.85 } },
  furn_dd_yards_mailbox: { spot: { wall: 'left', along: 2.2 } },
  furn_cardmach_tenement: { spot: { wall: 'right', along: 1.4 } },
  furn_cell_cot: { look: { arche: 'bench', form: 'slab', wear: 0.9 }, spot: { wall: 'back', along: 2.0 } },
  // the vat at the west end of the Block, its front to the cells
  furn_precinct_clone_vat: { zone: `${P}block`, look: { arche: 'prop', form: 'vat', state: 'release', dims: [1.2, 1.2, 2.6], tag: 'P9' }, spot: { at: [1.45, 13.3], turn: 0 } },
  // (not drawn yet: it's clipped to the bars, and comes with the officer who brings it)
  furn_cell_charge_sheet: { zone: `${P}block` },
  // the concrete plates (gl/room-decor.js pressbench `look.dress`)
  furn_cell_weightbench: { look: { arche: 'bed', form: 'pressbench', dress: 'concrete', wear: 0.9 }, spot: { at: [0, 3.0], turn: 0 } },
  furn_cell_showers: { look: { arche: 'shower', form: 'gang', wear: 0.9 }, spot: { wall: 'front', along: 0 } },
  furn_cell_sink: { look: { arche: 'sink', form: 'trough', wear: 0.9 }, spot: { wall: 'right', along: 1.3 } },
  furn_cell_toilet: { look: { arche: 'toilet', form: 'pan', wear: 0.9 }, spot: { wall: 'back', along: 2.6 } },
};

// ── THE ROWS THE TEXT PROMISES ──────────────────────────────────────────────────────────────────────
const row = (id, zone, name, description, flags, price = 0, object_type = 'furniture') => ({
  description, flags, hp: null, hp_max: null, id, light_type: null, lumen_output: null, name, object_type, power_draw_kw: null, price, zone_id: zone,
});
// What was scratched in the open cells before any player got there, and the days somebody counted off
const SCRATCHED = {
  4: { old: ['Clive was here', 'and still is', 'dont eat the eggs'], days: 23 },
  5: { old: ['Kohl snores', 'Jodie owes me 2 smokes', 'it was like that when I found it'], days: 9 },
  6: { old: ['mum if you see this im fine', 'top bunk has the good blanket', 'BRENDA + NOBODY'], days: 31 },
};
// What stands in a cell. A shut cell's things are scenery (`mundane`, no verbs, never a toilet somebody could use through
// the bars): you see them past the door and can't get to them.
const inCell = (n) => {
  const shut = SHUT.includes(n), t = (a) => a + (shut ? '' : `,${a} ${n}`), Z = `${P}block`;
  // the partition past the bunk, which people scratch on (plugins/jail/scratches.js; drawn by panels/room-papers.js): the
  // floor that counts as being in this cell, and what was on the wall already
  const wall = shut ? [] : [row(`furn_block_wall_${n}`, Z, `cell ${n} wall`, 'The side wall of the cell, painted navy to chest height. People have scratched through it to the pale coat underneath.',
    { aliases: `wall ${n},scratches ${n}`, interactions: ['read'], cell_wall: { cell: n, box: [CELL_BACK, BARS, cellV(n, 0), cellV(n, CELL_W)], bunk: `furn_block_bunk_${n}`, ...SCRATCHED[n] },
      // (a partition isn't one of the room's walls, so it's hung by `lift`: its middle 0.87 m up, inside the navy)
      look: { arche: 'prop', form: 'cellwall', dims: [1.75, 0.02, 0.88] }, spot: { at: [-1.34, cellV(n, CELL_W - 0.07)], turn: 0, lift: -1.02 } }, 0, 'decoration')];
  return [
    ...wall,
    row(`furn_block_bunk_${n}`, Z, `cell ${n} bunk`, shut ? 'A steel bunk with two beds, seen through the bars.' : 'A steel bunk with two beds, bolted to the floor and the wall. Two thin mattresses, two grey blankets, and names scratched in the paint of the top rail.',
      { ...(shut ? { mundane: true } : { aliases: `bunk,bed,bunk ${n}`, interactions: ['sit', 'lie'] }), look: { arche: 'bed', form: 'bunk', wear: 0.8 }, spot: { at: [CELL_BACK + 1.02, cellV(n, 0.48)], turn: 90 } }),
    row(`furn_block_toilet_${n}`, Z, `cell ${n} toilet`, shut ? 'A steel toilet with a basin in the top of it, seen through the bars.' : 'A steel toilet with a basin set in the top. The tap and the flush are both push buttons, and the tap runs cold.',
      { ...(shut ? { mundane: true } : { aliases: `toilet,basin,sink,tap,toilet ${n}`, water_source: true }), look: { arche: 'toilet', form: 'combi', wear: 0.9 }, spot: { wall: 'left', along: cellV(n, 1.98) } }, 0, shut ? 'decoration' : 'toilet'),
    ...(shut ? [row(`furn_block_door_${n}`, Z, `cell ${n} door`, 'A barred door on an overhead track, shut and locked. There is a hatch in it to pass a tray through.',
      { mundane: true, look: { arche: 'prop', form: 'celldoor', tip: 'left', wear: 0.8 }, spot: { at: [BARS, cellV(n, BLOCK_DOOR)], turn: 90 } }, 0, 'decoration')] : []),
  ];
};
const ROLL = 'furn_block_slate';
const GOONS = { sport: 'hockey', club: 'District 9 Goons' };
const ADD = [
  ...CELLS.flatMap(inCell),
  row('furn_block_chair', `${P}block`, "officer's chair", 'A steel chair with a cushion somebody brought from home. It faces the cells.',
    { aliases: 'chair', interactions: ['sit'], look: { arche: 'seat', form: 'chair', tone: 'metal', wear: 0.8 }, spot: { at: [2.55, 5.1], turn: -90 } }),
  // the roll: what's chalked on it is live (plugins/jail lockup.js `roll`, through room.boards), laid on as a decal by
  // panels/room-roll.js
  row(ROLL, `${P}block`, 'slate', "A big slate in a steel frame, screwed to the wall beside the way in. Everybody in the cells is chalked up on it: name, charge and how long they've got left.",
    { aliases: 'slate,roll,board,chalkboard,list', interactions: ['read'], prison_roll: true, look: { arche: 'prop', form: 'slate', dims: [1.7, 0.06, 1.05] }, spot: { wall: 'right', along: 8.45, y: 1.55 } }),
  row('furn_block_mop', `${P}block`, 'mop and bucket', 'A string mop stood in a steel bucket on castors, with PRECINCT 9 painted down the handle. The water was hot this morning.',
    { aliases: 'mop,bucket,mop bucket', interactions: ['clean'], cleaning_tool: true, look: { arche: 'prop', form: 'mopbucket', wear: 0.8 }, spot: { at: [2.6, 4.2], turn: -90 } }),
  { ...row(`furn_light_zone_mq_precinct_block`, `${P}block`, 'strip lights', 'Two strip lights over the gangway and a caged lamp in each cell. One of the strips flickers. The switch is upstairs.', { interactions: ['switch'] }, 40, 'light'), light_type: 'overhead', lumen_output: 1300 },
  row('furn_precinct_duty_desk', `${P}lobby`, 'duty desk', "The duty officer's desk, behind scratched bulletproof glass with a steel tray under it you slide things through. A fees list is taped to the glass at eye level. Reporting a crime costs ₵5. Making a complaint costs ₵25.",
    { aliases: 'desk,duty desk,glass,counter,fees,fees list,list', look: { arche: 'surface', form: 'dutydesk', wear: 0.6,
      notice: ['SERVICES & FEES', 'Report a crime | ₵5', 'Copy of your report | ₵12', 'Phone call, local | ₵2', 'Fingerprints, a hand | ₵6', 'Lost property, looking | ₵3', 'Lost property, finding | ₵20', 'Complaints | ₵25'] }, spot: { at: DESK, turn: 0 } }),
  row('furn_precinct_desks', `${P}bullpen`, 'shoved-together desks', 'Four desks from four different decades pushed into one block, each buried in case files. Nobody has seen the wood of the middle two in years.',
    { aliases: 'desks,desk,files,case files', look: { arche: 'surface', form: 'deskbank', wear: 0.8 }, spot: { at: [-0.25, 5.0], turn: 90 } }),
  row('furn_precinct_desk_chairs', `${P}bullpen`, 'office chairs', 'Office chairs with the springs gone, each one tipped back at the angle its owner gave up at.',
    { aliases: 'chair,chairs,office chair', interactions: ['sit'], look: { arche: 'seat', form: 'office', wear: 0.85 }, spot: { at: [-1.4, 4.3], turn: 90 } }),
  row('furn_precinct_desk_chair_2', `${P}bullpen`, 'taped office chair', 'An office chair with a split seat mended in yellow evidence tape.',
    { aliases: 'taped chair,second chair', interactions: ['sit'], look: { arche: 'seat', form: 'office', wear: 0.9 }, spot: { at: [0.95, 5.7], turn: -90 } }),
  row('furn_precinct_corkboard', `${P}bullpen`, 'corkboard', "A corkboard mapping the district's gangs in pins and red string. The string has been added to so often it no longer matches the gangs.",
    { aliases: 'corkboard,board,string,map', look: { arche: 'prop', form: 'corkboard', wear: 0.7 }, spot: { wall: 'left', along: 5.2, y: 1.6 } }),
  row('furn_precinct_filing', `${P}bullpen`, 'filing cabinets', 'A row of grey filing cabinets. The top drawer of every one is jammed, and the labels are in a filing system nobody here was trained in.',
    { aliases: 'filing,cabinets,filing cabinets,drawers', look: { arche: 'store', form: 'drawers', dims: [1.8, 0.6, 1.3], wear: 0.8 }, spot: { wall: 'back', along: -0.95 } }),
  // the Goons' end: the hockey club is mostly officers out of this building
  row('furn_precinct_goons_photo', `${P}bullpen`, 'team photo', 'The District 9 Goons lined up on the ice in purple, with Sergeant Kozak in the middle and the C on his chest. Most of them work in this room. A used stick hangs under the frame on two hooks.',
    { aliases: 'photo,photograph,team,goons,picture,stick', club_banner: GOONS, look: { arche: 'prop', form: 'teamphoto' }, spot: { wall: 'back', along: -0.95, y: 1.98 } }, 0, 'decoration'),
  row('furn_precinct_goons_banner', `${P}bullpen`, 'Goons banner', 'A District 9 Goons banner in purple and bone, hung from a brass rod, with the crest stitched in the middle. It used to hang at the rink.',
    { aliases: 'banner,pennant,flag', club_banner: GOONS, look: { arche: 'prop', form: 'banner', dims: [0.8, 0.1, 2.95] }, spot: { wall: 'back', along: 1.35 } }, 0, 'decoration'),
  { ...row('furn_precinct_goons_tv', `${P}bullpen`, 'bullpen television', 'A television on a wall bracket, kept on KSAB for the hockey. The volume button has been worn off.',
    { aliases: ['tv', 'television', 'set', 'screen'], broadcast_device_type: 'tv', broadcast_receiver: true, channel_default: 7, interactions: ['watch'], look: { arche: 'screen', form: 'flat' }, spot: { wall: 'left', along: 8.6, y: 1.55 }, tuned_channel: 7, tv: true, tv_dial_freq: 7, tv_public: true }, 0, 'tv'), power_draw_kw: 0.1 },
  row('furn_precinct_sofa', `${P}bullpen`, 'bullpen sofa', 'A brown sofa with both arms worn through, facing the television. There is a folded blanket down one end of it.',
    { aliases: 'sofa,couch', interactions: ['sit', 'lie'], look: { arche: 'sofa', form: 'sofa', dims: [1.9, 0.85, 0.8], fabric: '#5a4434', wear: 0.9 }, spot: { wall: 'right', along: 8.6 } }),
  // where you're booked: stood against the wall, with your picture taken
  row('furn_precinct_height_chart', `${P}holding`, 'height chart', "A height chart painted on the wall, marked off in centimetres. The paint is worn away in the middle by other people's shoulders.",
    { aliases: 'chart,height,lines', look: { arche: 'prop', form: 'heightchart' }, spot: { wall: 'left', along: 2.5, y: 1.6 } }, 0, 'decoration'),
  row('furn_precinct_booking_camera', `${P}holding`, 'booking camera', 'A boxy camera on a steel pole with a ring of light round the lens, pointed at the height chart. It takes the picture for your file.',
    { aliases: 'camera,pole', look: { arche: 'prop', form: 'bookingcam' }, spot: { at: [-1.9, 2.5], turn: -90 } }, 0, 'decoration'),
  row('furn_precinct_slippers', `${P}holding`, 'box of paper slippers', 'An open cardboard box of pale blue paper slippers. They come in one size.',
    { aliases: 'slippers,paper slippers,box', look: { arche: 'prop', form: 'slipperbox' }, spot: { wall: 'front', along: -1.45 } }, 0, 'decoration'),
  // The way out (plugins/jail/grate.js): the same grate from both sides, in the wash block and in the sewer behind it. The
  // inside one says where an officer comes in, stops, and stands to look at it, and where somebody kneels at it
  row('furn_wash_grate', `${P}showers`, 'steel grate', 'A steel grate at the end of the trench drain, about the size of an oven door, held on by four old screws. Cold air comes through it.',
    { aliases: 'grate,drain,screws,screw,hole', drain_grate: { to: 'zone_under_923_911', door: [0, 2.45], stop: [-0.6, 1.5], near: [-1.95, 1.05], by: [-2.86, 0.75] },
      look: { arche: 'prop', form: 'draingrate', wear: 0.9 }, spot: { wall: 'front', along: -2.86 } }, 0, 'fixture'),
  row('furn_drain_grate', 'zone_under_923_911', 'steel grate', 'A steel grate low in the west wall, with light behind it and the sound of a shower dripping. The ends of four screws stick out of the frame on this side.',
    { aliases: 'grate,drain,screws,screw,hole', drain_grate: { to: `${P}showers` } }, 0, 'fixture'),
  row('furn_precinct_breakers', `${P}util`, 'breaker panel', 'A grey breaker panel plastered with faded safety notices, and one evidence tag nobody ever filed.',
    { aliases: 'breakers,breaker panel,panel', look: { arche: 'prop', form: 'cabinet', dims: [0.9, 0.2, 1.2], wear: 0.6 }, spot: { wall: 'back', along: 0, y: 0.6 } }),
  row('furn_precinct_pullup', `${P}gym`, 'pull-up frame', 'A frame of welded square tube bolted through the floor: a bar across the top for pull-ups and two taped handles out front for dips. The bar is worn bright where the hands go.',
    { aliases: 'pull-up bar,pullup bar,dip bars,frame,bar', look: { arche: 'prop', form: 'pullup', wear: 0.9 }, spot: { wall: 'left', along: 3.0 } }),
  row('furn_precinct_cell_bench', `${P}holding`, 'cell bench', 'A steel bench bolted along the cage wall, worn shiny where people sat waiting.',
    { aliases: 'bench,cell bench', interactions: ['sit'], look: { arche: 'bench', form: 'slab', wear: 0.9 }, spot: { wall: 'right', along: 4.0 } }),
];

// ── THE BLOCK'S OWN ROWS ────────────────────────────────────────────────────────────────────────────
const parent = 'zone_district_922_911', map = 'map_int_mq_precinct';
// The three who are always in (lockup.js `seatRegulars`), a cell each. `why` finishes "in for", `charge` and `left` are what's
// chalked up beside them, since nobody's counting any of the three down.
const REGULARS = {
  1: { npc: 'npc_block_clive_hadley', why: 'an unpaid water bill', charge: 'file lost', left: '?' },
  2: { npc: 'npc_block_brenda_farrell', why: 'a broken shop window', charge: 'broken window', left: 'till warm' },
  3: { npc: 'npc_block_jodie_nowak', why: 'selling without a licence', charge: 'no licence', left: '2 weeks' },
};
// The officer's round: where he stops, which way he looks and which cell it's for. The last stop is the slate.
const ROUND = CELLS
  .map((n) => ({ cell: n, at: [1.5, cellV(n, 1.5)], face: [-1, 0] }));
const BLOCK = {
  id: `${P}block`, name: 'The Block', map_id: map, parent_zone: parent, grid_x: 0, grid_y: -1, grid_z: -1, ambient_theme: 'indoors', bg_color: '#3a5a8a',
  description: "Six barred cells run down one side of a long concrete room, each with a steel bunk and a toilet. Cells 1 to 3 are locked. The doors of 4, 5 and 6 are slid back. A worn yellow line follows the gangway to a clone vat at the far end. It smells of bleach. Holding is <b>south</b>.",
  ambient_events: ['A strip light flickers, goes out, and comes back on.', 'Somebody\'s boots go past the cell windows, up on the pavement.', 'A toilet flushes and the pipes knock along the ceiling.', 'A voice upstairs calls out a name. Nobody down here answers.', 'The vat at the end of the row gurgles and settles.'],
  exits: { south: `${P}holding` },
  flags: { allow_sleep: true, cell_block: true, floor: 'concrete', is_interior: true,
    // where plugins/jail puts somebody it locks up (lockup.js): the way in from Holding, and for each cell the door it
    // slides back, the bunk, and spots on the floor: in front of the door, where the officer stands, just inside, at the
    // bars and beside the bunk
    // (`vat`: a new prisoner's own arrival, plugins/jail/arrival.js: where they're stood once they're out of it, where the
    // officer stands to talk to them, and where he steps up to with the charge sheet)
    lockup: { from: `${P}holding`, slate: ROLL, round: [...ROUND, { slate: true, at: [2.2, 8.45], face: [1, 0] }], way: [[3.3, 6.7], [2.4, 6.7]], vat: { out: [1.45, 12.3], post: [1.25, 10.5], give: [1.4, 11.25] }, cells: SHUT.map((n) => ({ cell: n, door: `furn_block_door_${n}`, bunk: `furn_block_bunk_${n}`,
      out: [0.35, cellV(n, BLOCK_DOOR)], post: [0.55, cellV(n, 2.25)], in: [-1.0, cellV(n, BLOCK_DOOR)], bars: [-0.72, cellV(n, 2.12)], front: [-1.73, cellV(n, 1.2)], face: [1, 0], regular: REGULARS[n] })) } },
};
const TEXT = {
  [`${P}lobby`]: "The lobby of Precinct 9. The duty officer works behind scratched bulletproof glass, with a steel tray under it and a list of fees taped to the front. There's a yellow line to wait at, and a bench by the door that faces a screen of WANTED faces. It's warm, and nobody gets murdered in here.",
  [`${P}bullpen`]: "A long office with four mismatched desks shoved together in the middle, all of them buried in case files and old coffee cups. A corkboard on the wall maps the district's gangs in red string. Half the lights are dead. The far end belongs to the District 9 Goons: a sofa, a television, a purple banner and a team photo.",
  [`${P}showers`]: "One open room with no doors on anything. Six shower heads hang off one pipe, four of them working. The tiles have gone the colour of a bad tooth. A trench drain runs along under the showers and out through a steel grate at the end of the wall. Polished steel stands in for a mirror. Holding is back <b>west</b>.",
};
const HOLDING = {
  description: "A concrete basement that smells of disinfectant. There's an open cage in the corner for people nobody has booked yet, with a height chart, a camera on a pole and a box of paper slippers opposite. The cells are <b>north</b>, the wash block is <b>east</b> and the exercise room is <b>west</b>. The stair goes <b>up</b> to a locked door.",
};

// ── WRITE ───────────────────────────────────────────────────────────────────────────────────────────
for (const [id, room] of Object.entries(ROOMS)) {
  const z = id === BLOCK.id ? BLOCK : read('zones', id);
  if (id === `${P}holding`) { Object.assign(z, HOLDING); z.exits = { ...z.exits, north: BLOCK.id }; z.flags.cell_block = true; }
  if (TEXT[id]) z.description = TEXT[id];
  save('zones', { ...z, flags: { ...z.flags, room } });
}
save('connections', { id: 'conn_mq_precinct_holding_north_block', a: `${P}holding`, b: BLOCK.id, dir: 'north', blocked: false, lockable: false, one_way: false });
save('power_zones', { ...read('power_zones', `${P}holding`), id: BLOCK.id, name: 'Precinct 9, The Block' });
for (const [id, { look, spot, zone, description }] of Object.entries(PLACE)) {
  const f = read('furniture', id);
  const flags = { ...f.flags, ...(spot ? { spot } : {}) };
  if (look) flags.look = { ...(f.flags?.look || {}), ...look };
  save('furniture', { ...f, flags, ...(zone ? { zone_id: zone } : {}), ...(description ? { description } : {}) });
}
for (const r of ADD) save('furniture', r);
// whoever's on duty stands behind the glass (plugins/jail puts them in the lobby at the start of their shift)
for (const id of ['npc_precinct_guard', 'npc_precinct_officer_2', 'npc_precinct_officer_3']) {
  const n = read('npcs', id);
  save('npcs', { ...n, flags: { ...n.flags, stand: { zone: `${P}lobby`, at: [DESK[0], +(DESK[1] + BEHIND).toFixed(2)], face: [0, -1] } } });
}
console.log(`precinct-rooms: ${wrote} files written`);
