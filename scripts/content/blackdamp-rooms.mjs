// BLACKDAMP'S ROOMS (docs/proposals/blackdamp.md, phase 3): the base in the lava tube under Mount Cinder, the two buildings
// over it that have rooms in them, everything that stands in any of them, their doors, their lamps and their power.
//
//   node scripts/content/blackdamp-rooms.mjs --write   writes content/
//   node scripts/content/blackdamp-rooms.mjs --check   says what would change, writes nothing (a gate)
//   node scripts/content/blackdamp-rooms.mjs --draft   writes tools/modelshop/drafts/blackdamp.json for the Room Lab instead,
//                                                      to try a change without touching content/. Delete it after: content/
//                                                      wins over a draft, so a stale one is only confusing
//
// Every room under the ground faces north (face 0): the front wall is the north end, u runs east and v runs south from it.
// So west, the mountain's side and the only side lava is ever on, is the LEFT wall. The two buildings face south, so in
// them u runs west and v runs north.
//
//                      [Lookout]                         (its own building: the Mast House, up a ladder from the hall)
//                       ladder
//                       Check
//                       Upper ---- Workshop
//             Hangar -- Lower ---- Mess ---- Bunks
//             Steam     Hall  ---- Dark Room
//             Lava      Map Room
//
// ⚠ THE LAYOUT IS THE DOORS'. A room is where its doorway puts it (client/shared/building-graph.js), so moving a door moves
// everything past it: scripts/content/building-stage.mjs fails two rooms that end up in the same rock.
import fs from 'node:fs';
import path from 'node:path';
import { CONTENT_DIR, canonicalJson } from './lib.mjs';

const WRITE = process.argv.includes('--write'), DRAFT = process.argv.includes('--draft'), OUT = 'tools/modelshop/drafts/blackdamp.json';
const REGION = 'region_blackdamp', MAP = 'map_int_blackdamp', MAST = 'map_int_blackdamp_mast', TILE = 'zone_bd_786_1029', MTILE = 'zone_bd_788_1028', Z = (k) => 'zone_blackdamp_' + k;

// ── the look they share ──
const TONE = { wall: '#dde5f2', floor: '#dfe5ee', trim: '#5a5f66', ceiling: '#4a4648', metal: '#b08d45' };
const base = (o) => ({ balcony: false, face: 0, studio: false, windowless: true, finish: 'fine', mood: { gain: 2, fill: 1.8, bounce: 1.1, air: 0.09 }, ...o, tone: { ...TONE, ...o.tone }, decor: { rug: false, downlights: false, ...o.decor } });
// a room with four walls: plate on a frame, plate underfoot
const plated = (o) => base({ mood: { gain: 2.6, fill: 2.4, bounce: 1.2, air: 0.07 }, ground: 'chequer', ...o, cover: { wall: 'plate', ceiling: 'plate', ...o.cover }, tone: { wall: '#7b8184', ceiling: '#5d6265', floor: '#6d7376', trim: '#3c4145', metal: '#b08d45', ...o.tone } });
const bulb = (u, v, y, k) => ({ kind: 'bulb', at: [u, v], y, ...(k ? { k } : {}) }), oil = (side, v, y = 1.72, k) => ({ kind: 'oil', side, v, y, ...(k ? { k } : {}) });
const tag = (side, v, text, y = 2.56) => ({ side, v, y, text, h: 0.12 });
const cables = (side, y, n = 7, o = {}) => ({ kind: 'cable', side, y, n, every: 1.35, ...o }), knobs = (side, y, o = {}) => ({ kind: 'knob', side, y, every: 1.7, ...o }), pipe = (side, y, o = {}) => ({ kind: 'pipe', side, y, r: 0.055, ...o });
const R = {};

// ── the Lookout: the only door there is ── (faces south; its slot is the back wall)
R.lookout = plated({
  w: 7.6, d: 5.6, h: 2.35, face: 180, windowless: false, doors: { south: -0.8, down: [2.3, 1.5] }, tone: { wall: '#4d5256', ceiling: '#3d4144' },
  panes: [{ wall: 'back', a: -3, b: 3, y0: 1.12, y1: 1.7, kind: 'open' }],
  decor: { works: { frame: { step: 1.87, iron: true }, lines: [cables('left', 2.02, 4)], lamps: [oil('left', 1.2, 1.6), oil('right', 3.9, 1.6), bulb(-0.6, 1.9, 1.95)], tubes: [{ side: 'right', v: 0.75, text: 'Below' }], boxes: [{ side: 'left', v: 4.6, y: 1.5, text: 'Periscope' }] } },
});

// ── the Check: pockets ──
R.check = plated({
  w: 5, d: 6, h: 3.4, doors: { south: 0 }, stair: { at: [-1.55, 2.6], climb: 'front', form: 'ladder', pitch: 80, w: 0.6, hatch: { coaming: 0.12, lid: 'flush' } },
  decor: { works: { frame: { step: 2, skip: [['right', 2.2, 5.2]] }, lines: [cables('left', 2.7, 5), knobs('right', 2.75)], lamps: [bulb(0.3, 2.7, 2.35, 1.3), oil('left', 3.5), oil('right', 1.2)],
    boards: [{ side: 'left', v: 5.0, y: 1.62, w: 1.15, h: 0.95, title: 'In the lockers', lines: ['Tablets. Radios', 'Anything that talks', 'Watches: ask', 'Teeth: ask Dorcas'] }], tags: [] } },
});

// ── the Upper Gallery ──
R.upper = base({
  w: 6, d: 22, h: 3.9, doors: { north: 0, south: 0, east: 11 - 8 }, door_w: { south: 1.5, east: 1.4 },
  cave: { seed: 311, rough: 1, rows: [[0, 2.3, 2.9, 0], [3, 2.45, 3.2, -0.14], [8, 2.75, 3.6, 0.05], [12.5, 2.4, 3.1, 0.2], [17, 2.7, 3.55, -0.1], [22, 2.45, 3.05, 0]],
    deck: { half: 1.35 }, rail: true, ribAt: [1.2, 5.2, 10.6, 14.6, 19.2], pads: [[-2.3, -1.35, 2.2, 4.4], [-2.6, -1.35, 15.6, 18.4], [1.35, 2.5, 6.6, 9.4]] },
  decor: { works: { lines: [cables('left', 2.45, 5), knobs('right', 2.5), pipe('left', 0.78, { v0: 9, v1: 22, bare: [[12.2, 13.4]], valves: [12.8], gauges: [[13.2, 0.44]] })],
    lamps: [oil('right', 2.2), oil('left', 5.9), oil('right', 11.2), oil('left', 14.1), oil('right', 17.4), bulb(0.6, 20.4, 2.3)], tubes: [{ side: 'right', v: 5.9, text: 'Workshop' }], tags: [tag('right', 8, 'Workshop', 2.5)],
    tools: [{ side: 'left', v: 16.9, y: 1.6, w: 1.5, h: 0.8 }], boxes: [{ side: 'left', v: 7.4, y: 1.7, text: 'Lamps upper' }] } },
});

// ── the Lower Gallery ──
const D = 20, W = 7.2, H = 4.5;
const HANGAR = 13.6, MESS = 7.6;   // how far down the gallery each side door is, metres from the north end
const VENT = { side: 'left', v: 8.6, y: 1.12, w: 2.8, h: 0.92, dry: true };
R.lower = base({
  mood: { gain: 1.6, fill: 1.5, bounce: 1, air: 0.2 },
  w: W, d: D, h: H,
  doors: { west: D / 2 - HANGAR, east: D / 2 - MESS },
  door_w: { west: 2.4, north: 1.5, south: 1.5 },
  cave: {
    seed: 4107, rough: 1,
    //       v     half  crown shift
    rows: [[0, 2.45, 3.05, 0], [2.6, 2.6, 3.15, 0.16], [5.4, 2.95, 3.6, -0.02], [8.6, 3.2, 4.1, -0.12], [12, 3.2, 4.25, 0], [15.2, 2.95, 3.7, 0.16], [18, 2.6, 3.2, 0.06], [20, 2.45, 3.05, 0]],
    deck: { half: 1.35 }, rail: true, ribAt: [1.5, 5.6, 10.35, 15.55, 18.9], vents: [VENT],
    pads: [[-2.75, -1.35, 2.5, 5.5], [1.35, 2.85, 10.2, 13.6], [-2.6, -1.35, 15.9, 18.3]],
  },
  decor: {
    works: {
      lines: [
        { kind: 'cable', side: 'right', y: 2.62, n: 7, every: 1.35 },
        { kind: 'knob', side: 'left', y: 2.72, every: 1.7 },
        { kind: 'pipe', side: 'right', y: 0.78, r: 0.055, v0: 10.0, v1: 20, bare: [[14.3, 15.5]], valves: [14.9], gauges: [[14.55, 0.52], [15.25, 0.83]] },
        { kind: 'pipe', side: 'right', y: 0.78, r: 0.055, v0: 0, v1: 5.6, bare: [[3.0, 4.3]], valves: [3.6], gauges: [[4.0, 0.38]] },
      ],
      lamps: [
        { kind: 'bulb', at: [0.75, 2.4], y: 2.3 },
        { kind: 'bulb', at: [0.7, 11.6], y: 2.45, k: 1.1 },
        { kind: 'bulb', at: [-0.8, 16.9], y: 2.3 },
        { kind: 'oil', side: 'right', v: 5.7, y: 1.72 },
        { kind: 'oil', side: 'left', v: 11.6, y: 1.72 },
        { kind: 'oil', side: 'right', v: 18.4, y: 1.72 },
      ],
      boards: [{ side: 'right', v: 3.7, y: 1.68, w: 1.5, h: 1.06, title: 'Live', lines: ['Top cable', 'Second cable', 'Kettle', 'since Tuesday'] }],
      tubes: [{ side: 'right', v: 9.6, text: 'Mess' }],
      tools: [{ side: 'right', v: 11.9, y: 1.62, w: 1.75, h: 0.92 }],
      boxes: [{ side: 'left', v: 1.5, y: 1.72, text: 'Lamps north' }],
      tags: [{ side: 'left', v: HANGAR, y: 2.56, text: 'Hangar', h: 0.12 }, { side: 'right', v: MESS, y: 2.56, text: 'Mess', h: 0.12 }],
    },
  },
});

// ── the Listening Hall ── three banks up the west wall, two up the east, the pens across the south
const BANK_L = [4.2, 9.2, 14.2], BANK_R = [11.6, 16.6];
R.hall = base({
  w: 16, d: 22, h: 8, doors: { north: 0, east: 11 - 6.5, south: 5.9 }, door_w: { north: 1.5, east: 1.2, south: 1.2 }, stairwell: { wall: 'front', at: 3.2, w: 0.95, label: 'Ladder' }, mood: { gain: 2.5, fill: 2.3, bounce: 1.1, air: 0.045 },
  cave: { seed: 77, rough: 1.1, rows: [[0, 5.2, 5.6, 0], [3, 6.5, 6.9, 0.1], [8, 7.4, 7.7, 0], [14, 7.5, 7.75, -0.05], [19, 7.2, 7.2, 0], [22, 6.8, 6.6, 0]], ribAt: [1.4, 6.7, 11.7, 16.7, 20.9],
    deck: { half: 6.3 } },
  decor: { works: { lines: [cables('left', 3.9, 6, { v0: 0.6, v1: 21, every: 2.1 }), cables('right', 3.5, 6, { v0: 0.6, v1: 21, every: 2.1 }), knobs('right', 2.9, { v1: 9, every: 2.6 })],
    lamps: [bulb(-1.1, 2.6, 3.3, 1.2), bulb(0, 6.2, 3.1, 1.1), bulb(-0.9, 12.9, 2.75, 1.25), bulb(2.4, 9.6, 3.4), bulb(-4.6, 19.6, 3.2, 1.2), bulb(0.4, 19.4, 3.3, 1.2), bulb(3.6, 19.9, 3.2), oil('right', 4.6, 1.75), oil('right', 8.3, 1.75), oil('left', 1.7, 1.75)],
    tubes: [{ side: 'right', v: 9.2, text: 'Dark Room' }], tags: [tag('right', 6.5, 'Lamps out first', 2.5)] } },
});

// ── the Dark Room: a box of soldered copper ──
R.dark = base({
  w: 5, d: 5, h: 2.6, doors: { west: 0 }, ground: 'chequer', cover: { wall: 'copper', ceiling: 'copper' }, tone: { wall: '#c07a4c', ceiling: '#a96a40', floor: '#a8703f', trim: '#7d4c2c', metal: '#c08a4a' }, mood: { gain: 1.5, fill: 1.2, bounce: 1.3, air: 0.15 },
  decor: { works: { seams: { step: 0.86 }, lamps: [] } },
});

// ── the Map Room ──
R.map = plated({
  w: 7, d: 8, h: 3.2, doors: { north: 0 }, tone: { wall: '#6e6456', ceiling: '#5a5348', trim: '#4a3f30' }, cover: { wall: 'plate', ceiling: 'plate' },
  decor: { works: { frame: { step: 2 }, lines: [knobs('left', 2.62), knobs('right', 2.62)], lamps: [bulb(-0.9, 4.1, 2.45, 0.6), bulb(0.9, 4.1, 2.45, 0.6), oil('left', 1.1), oil('right', 7.1)],
    boards: [{ side: 'right', v: 3.0, y: 1.72, w: 1.7, h: 1.1, title: 'East', lines: ['53 walking', 'water every 9 tiles', 'who carries Aldous', 'ask again Friday'] }] } },
});

// ── the Hangar ── the craft's platform under its shaft, the Wraith at the south-west, vents behind it
R.hangar = base({
  w: 20, d: 18, h: 8.6, doors: { east: 9 - 11.6, south: 0.6 }, door_w: { east: 2.4, south: 1.5 }, mood: { gain: 2.7, fill: 2.5, bounce: 1.1, air: 0.05 },
  stand: { kind: 'aircraft_below', at: [3.0, 6.0], face: 'back', len: 7.2, wid: 7.2, from: 'deck' },
  cave: { seed: 1203, rough: 1.15, rows: [[0, 7.2, 6.4, 0], [3, 8.9, 7.9, 0], [9, 9.5, 8.4, 0], [14, 9.2, 8.2, 0], [18, 7.8, 7.0, 0]], deck: { half: 8.1 }, ribAt: [1.4, 16.9],
    vents: [{ side: 'left', v: 5.6, y: 1.5, w: 4.2, h: 1.0 }] },
  decor: { pad: { at: [3.0, 6.0], r: 3.9 }, works: { shafts: [{ at: [3.0, 6.0], r: 4.2, drop: 1.3 }], lines: [cables('right', 3.2, 7), pipe('right', 0.8, { v0: 0.8, v1: 9.6, bare: [[4.2, 5.6]], valves: [4.9], gauges: [[5.3, 0.6]] })],
    lamps: [bulb(-5.4, 12.2, 3.6, 1.3), bulb(-2.6, 15.2, 3.2, 1.1), bulb(-6.6, 9.0, 3.4, 1.1), bulb(5.4, 13.6, 3.0, 1.1), oil('right', 9.6), oil('right', 14.2), oil('left', 2.2)],
    tools: [{ side: 'right', v: 15.4, y: 1.62, w: 1.75, h: 0.92 }], boards: [{ side: 'right', v: 2.6, y: 1.7, w: 1.5, h: 1.05, title: 'Down here', lines: ['Yours', 'Not yours', 'The big one: no'] }], tags: [tag('right', 11.6, 'Gallery', 2.62)] } },
});

// ── the Steam Plant ──
R.steam = base({
  w: 10, d: 12, h: 6, doors: { north: 1.9, south: -1.6 }, door_w: { north: 1.5, south: 1.5 }, mood: { gain: 2.1, fill: 1.9, bounce: 1.1, air: 0.1 },
  cave: { seed: 640, rough: 1, rows: [[0, 3.9, 4.3, 0], [3, 4.6, 5.4, 0], [7, 4.75, 5.7, 0], [12, 4.0, 4.4, 0]], deck: { half: 3.95 }, ribAt: [1.3, 10.6] },
  decor: { works: { lines: [pipe('left', 2.9, { r: 0.11, bare: [[4.6, 6.6]], gauges: [[5.0, 0.7]] }), pipe('left', 3.35, { r: 0.075 }), cables('right', 3.5, 9)],
    lamps: [bulb(1.6, 2.2, 2.9, 1.1), bulb(2.2, 7.4, 3.0, 1.2), bulb(-1.6, 9.9, 2.8, 1.1), oil('right', 1.6), oil('right', 10.9)], boards: [{ side: 'left', v: 9.4, y: 1.65, w: 1.2, h: 0.95, title: 'Oil', lines: ['Mon', 'Mon', 'Mon again'] }] } },
});

// ── the Lava Window ──
R.lava = base({
  w: 6.6, d: 9, h: 4.6, doors: { north: 0.4 }, mood: { gain: 1.8, fill: 1.4, bounce: 1.2, air: 0.14 }, door_w: { north: 1.5 },
  cave: { seed: 905, rough: 1, rows: [[0, 1.95, 2.9, 0.1], [2.5, 2.2, 3.7, 0], [5, 2.35, 4.1, 0], [7.5, 2.1, 3.5, 0], [9, 1.7, 2.8, 0]], deck: { half: 1.7 }, ribAt: [1.2], vents: [{ side: 'left', v: 5.0, y: 1.8, w: 5.3, h: 3.6, fall: true }] },
  decor: { works: { lines: [pipe('right', 2.55, { r: 0.08, bare: [[3.6, 5.2]], gauges: [[4.4, 0.8]], valves: [5.0] }), pipe('right', 2.2, { r: 0.08 })], lamps: [oil('right', 1.1), oil('right', 8.0)], tags: [] } },
});

// ── the Workshop ── its door is west; the cage across the north end is where things are sold
R.workshop = base({
  w: 9, d: 11, h: 4.6, doors: { west: 0.0 }, door_w: { west: 1.4 },
  cave: { seed: 512, rough: 0.95, rows: [[0, 3.7, 3.4, 0], [3, 4.1, 4.0, 0], [7.5, 4.25, 4.3, 0], [11, 3.6, 3.4, 0]], deck: { half: 3.5 }, ribAt: [3.15, 9.9] },
  decor: { works: { lines: [cables('right', 3.0, 7), knobs('left', 2.9, { v0: 6.4 })], lamps: [bulb(-1.0, 1.75, 2.35, 1.1), bulb(-0.1, 5.5, 2.2, 1.2), bulb(-0.1, 7.2, 2.2, 1.2), bulb(-0.9, 9.8, 2.4, 1.1), oil('left', 3.9), oil('right', 8.4)],
    tools: [{ side: 'left', v: 7.7, y: 1.6, w: 1.75, h: 0.92 }], tags: [tag('left', 5.5, 'Gallery', 2.5)] } },
});

// ── the Mess ──
R.mess = base({
  w: 8, d: 9, h: 4, doors: { west: 0, east: 0 }, door_w: { west: 1.5, east: 1.3 },
  cave: { seed: 58, rough: 0.9, rows: [[0, 3.2, 3.1, 0], [3, 3.6, 3.6, 0], [6.5, 3.65, 3.7, 0], [9, 3.2, 3.1, 0]], deck: { half: 3.05 }, ribAt: [2.6, 7.9] },
  decor: { works: { lines: [knobs('right', 2.75), pipe('left', 2.65, { r: 0.05 })], lamps: [bulb(0, 3.3, 2.2, 1.15), bulb(0, 6.0, 2.2, 1.15), oil('left', 1.8), oil('right', 7.0)],
    boards: [{ side: 'left', v: 6.7, y: 1.66, w: 1.5, h: 1.15, title: 'Cooking', lines: ['Mon: Lubin', 'Tue: Lubin, why', 'Wed: not Alban', 'Thu: soup', 'Fri: see Thu'] }], tags: [tag('left', 4.5, 'Gallery', 2.5), tag('right', 4.5, 'Bunks', 2.5)] } },
});

// ── the Bunks ──
R.bunks = base({
  w: 7, d: 13, h: 3.8, doors: { west: 0 }, door_w: { west: 1.3 }, mood: { gain: 1.8, fill: 1.6, bounce: 1.1, air: 0.08 },
  cave: { seed: 229, rough: 0.85, rows: [[0, 2.9, 2.9, 0], [4, 3.2, 3.4, 0], [9, 3.2, 3.45, 0], [13, 2.9, 2.9, 0]], deck: { half: 2.95 }, ribAt: [] },
  decor: { works: { lines: [pipe('left', 2.5, { r: 0.05 }), knobs('right', 2.6)], lamps: [bulb(0, 2.6, 2.3), bulb(0, 10.6, 2.3), oil('left', 5.35, 1.8), oil('right', 8.2, 1.8)], tags: [] } },
});

// ── the Mast House: a building of its own, over the hall ── (faces south)
R.mast = plated({
  w: 8, d: 5.4, h: 2.7, face: 180, doors: { south: 0.25 }, stairwell: { wall: 'back', at: 3.29, w: 0.95, sign: 'side', label: 'Ladder' }, tone: { wall: '#4d5256', ceiling: '#3d4144' },
  decor: { works: { frame: { step: 1.8, iron: true }, lines: [cables('right', 2.2, 7), knobs('left', 2.25)], lamps: [bulb(0.4, 2.4, 2.15), oil('left', 1.1, 1.6)], boxes: [{ side: 'right', v: 1.3, y: 1.5, text: 'Posts 1 to 7' }] } },
});

// A mooded room's exposure is worked out from its own light and stops at 14 (gl/room-bake.js). These three have so few lamps
// for their size that they were past it, so their lamps burn brighter and the exposure settles where it should.
for (const [k, m] of [['hall', 1.9], ['upper', 1.36], ['steam', 1.16]]) for (const q of R[k].decor.works.lamps) q.k = +((q.k ?? 1) * m).toFixed(2);

// ── what each room is ──
const ROOMS = [
  // id, name, floor (grid_z), way in, words
  ['lookout', 'The Lookout', 'A low plate shed with a slot along the north side and a table under it to sit and watch from. The periscope goes up through the roof. There\'s a log open on the table, with the times written down the side and "nothing" written against most of them. A hatch in the floor goes down.', { south: TILE, down: 'check' }],
  ['check', 'The Check', 'A square room at the foot of the ladder, with one way on. There\'s a table to turn your pockets out on and a row of copper-lined lockers for anything that sends or listens. The slate on the wall says what goes in them. Several people have added to it.', { up: 'lookout', south: 'upper' }],
  ['upper', 'The Upper Gallery', 'A drained lava tube, wide enough for a truck, with a roof of black rock that set while it was still dripping. A trolley rail runs down the plated walk in the middle. It\'s all oil lamps at this end, and the walls are warm.', { north: 'check', east: 'workshop', south: 'lower' }],
  ['lower', 'The Lower Gallery', 'The tube drops here and opens out. Steel ribs hold the roof up, and a plated walk runs down the middle with a trolley rail let into it. On the west side the rock has split, and there is lava in the split. Somebody has put an iron grille over it, and their socks on the grille.', { north: 'upper', west: 'hangar', east: 'mess', south: 'hall' }],
  ['hall', 'The Listening Hall', 'The biggest room in the tube, and people lower their voices in it. Receivers go up both walls in tiers, wound by hand and all of them running, with reels turning on the fronts. Forty pens draw forty lines across the far wall. There\'s one desk, out in the middle, facing the pens.', { north: 'lower', east: 'dark', south: 'map', up: 'mast' }],
  ['dark', 'The Dark Room', 'Four chairs in a box of soldered copper, with one oil lamp on the floor between them. With the door shut, nothing that runs on a current runs in here. People come in, put the lamp out and sit down.', { west: 'hall' }],
  ['map', 'The Map Room', 'The whole Basin is on the table, on six old maps pasted together. The Curtain is a ring of red thread. A line of brass pins and white thread goes east from Deadband, gets about half the way to Coldwater and stops. The needle is still in it. The pigeonholes at the back are full.', { north: 'hall' }],
  ['hangar', 'The Hangar', 'A cavern with a floor of welded plate, and a round shaft in the roof where aircraft come down on their platform. The Wraith stands at the back in a gantry, six metres of black plate on one leg. The other leg is lying on a cloth beside it, with a lot of bolts in tins.', { east: 'lower', south: 'steam' }],
  ['steam', 'The Steam Plant', 'One engine, built here out of three others, turns a dynamo on a leather belt. Everything in Blackdamp runs off it: the lamps, the pens and the seven posts up top. The valves are along the east wall. The lever at the end of them is as long as your arm and painted red.', { north: 'hangar', south: 'lava' }],
  ['lava', 'The Lava Window', 'The west side of the tube has gone, and lava goes down past the hole, slowly, all the time. An iron frame stands across it with panes of smoked glass as thick as your hand in most of it. They ran out of glass. The plant\'s water comes through here in pipes and goes back as steam.', { north: 'steam' }],
  ['workshop', 'The Workshop', 'Benches down both sides, and on all of them something that used to be somebody else\'s, with the lid off. Jammers are built here one at a time, and no two are alike, so that nobody can learn to beat all of them. The finished ones are in the cage at the north end, behind a counter.', { west: 'upper' }],
  ['mess', 'The Mess', 'One long table, an iron range that hasn\'t gone out since they lit it, and a smell of onions. The cooking rota is on a slate by the door. People have argued with it in chalk.', { west: 'lower', east: 'bunks' }],
  ['bunks', 'The Bunks', 'Twelve iron beds, six a side, welded up here out of pipe. Eight of them belong to people, and you could guess a lot about who. The other four have a folded blanket each and nothing underneath.', { west: 'mess' }],
  ['mast', 'The Mast House', 'The cloak comes from this room. A rack of coils and a copper rotor as big as a cartwheel fill the back wall, and seven cables go out through the plate to the seven posts. The hair on your arms stands up. A steel door in the corner opens on a ladder, which goes a long way down.', { south: MTILE, down: 'hall' }],
];

// ── what's in them ──
const furniture = [];
const seen = new Set();
const put = (k, zone, name, description, look, spot, o = {}, type = 'fixture') => { const id = `furn_blackdamp_${k}`; if (seen.has(id)) throw new Error('two ' + id); seen.add(id); if (description.length > 300) throw new Error(`${id}: ${description.length} characters`); furniture.push({ id, name, description, zone_id: Z(zone), object_type: type, price: 0, flags: { interactions: ['examine'], look, spot, ...o } }); };
const L = (arche, form, dims, o = {}) => ({ arche, form, ...(dims ? { dims } : {}), ...o }), at = (u, v, turn = 0) => ({ at: [u, v], turn }), sit = (o = {}) => ({ interactions: ['examine', 'sit'], ...o });
const stool = (k, zone, u, v, turn, o = {}) => put(k, zone, o.name || 'a stool', o.d || 'A tractor seat on a pipe.', L('seat', 'tractorseat'), at(u, v, turn), sit({ aliases: ['stool', 'seat', 'tractor seat'] }));

put('periscope', 'lookout', 'the periscope', 'Brass, and handmade, with a rubber cup worn to the shape of somebody else\'s face. Through it there\'s a lot of ash, very close up. If you turn it south you get the mountain.', L('prop', 'periscope'), at(-0.1, 2.9, 0), { aliases: ['periscope', 'scope', 'eyepiece'] });
put('look_table', 'lookout', 'the watch table', 'A log, a pencil on a string and a mug. The last page says: "Fox. Fox again. Wind. Fox, or the same fox." The writing changes every six hours and the fox doesn\'t.', L('table', 'worktable', [2.2, 0.6, 0.78], { dress: 'log' }), at(1.0, 5.1, 0), { aliases: ['table', 'log', 'book', 'mug', 'pencil', 'watch table'] });
stool('look_stool', 'lookout', 1.0, 4.35, 180, { d: 'A tractor seat on a pipe, set at the right height for the slot. Somebody has added a cushion and somebody else has taken it away again.' });
put('look_hooks', 'lookout', 'the coat hooks', 'Four grey coats and four sets of goggles, all one size, and that size is too big for most people. The ash gets everywhere, so it stops here.', L('prop', 'coathooks'), at(3.55, 4.2, 90), { aliases: ['hooks', 'coats', 'coat', 'goggles'] });
put('look_crate', 'lookout', 'a crate', 'Flares, two of them, and a card that says they aren\'t to be used.', L('store', 'crate', [0.72, 0.5, 0.44]), at(-3.2, 4.8, 8), { aliases: ['crate', 'flares', 'card'] });

put('chk_table', 'check', 'the table', 'A plate table with a lip round it, so nothing rolls off. There\'s a tray for coins, a tray for blades and a tray that\'s only marked with a question mark.', L('table', 'worktable', [1.7, 0.85, 0.82], { dress: 'search' }), at(0.5, 2.9, 0), { aliases: ['table', 'tray', 'trays'] });
put('chk_lockers', 'check', 'the copper lockers', 'Eight lockers lined with copper sheet, soldered at the corners. A tablet goes quiet the moment the door shuts on it. Each one has a brass tag with a number, and nobody writes down whose is whose.', L('store', 'radiolockers', [2.4, 0.5, 1.9]), at(2.22, 3.7, -90), { aliases: ['lockers', 'locker', 'copper lockers', 'tags'] });
stool('chk_stool', 'check', 0.6, 3.75, 0, { d: 'A tractor seat on a pipe. It\'s on the far side of the table from the ladder, facing whoever comes down it.' });

put('truck', 'upper', 'the rail truck', 'A flat iron truck on four wheels, with a crate on it and a chain to pull it by. It weighs about what a person weighs, and it doesn\'t have a brake.', L('prop', 'railtruck'), at(0, 13.2, 90), { aliases: ['truck', 'trolley', 'cart', 'rail truck'] });
put('up_crate1', 'upper', 'a crate', 'Lamp glasses in straw. The label says they were ordered for a theatre.', L('store', 'crate', [0.8, 0.56, 0.5]), at(-1.95, 2.9, 84), { aliases: ['crate', 'glasses'] });
put('up_crate2', 'upper', 'a crate', 'Boots, all of them left. The right ones are on their way.', L('store', 'crate', [0.72, 0.5, 0.44]), at(-1.9, 3.8, 97), { aliases: ['crate', 'boots'] });
put('up_bench', 'upper', 'a plank bench', 'A plank on two lengths of rail, for waiting on. Whatever you\'re waiting for comes from the south.', L('bench', 'bench', [1.7, 0.4, 0.46]), at(-2.05, 17.0, 90), sit({ aliases: ['bench', 'plank'] }));

put('lower_covers', 'lower', 'the repeater', 'It passes what the hall hears up to the surface, and it has never had its covers on. The covers are leaning against it. One valve is dark and nobody has said so.', L('prop', 'covers', null, { label: 'Repeater' }), at(-2.2, 4.0, 90), { aliases: ['repeater', 'machine', 'covers', 'valves'] });
put('lower_bench', 'lower', "the fitter's bench", 'A receiver in pieces under a lamp, with a notebook held open beside it. The screws were in the tin. The tea is still warm, which it always is down here.', L('surface', 'fitbench'), at(2.3, 11.9, -90), { aliases: ['bench', 'vice', 'receiver', 'notebook'] });
stool('lower_stool', 'lower', 1.62, 11.6, 90);
put('lower_crate1', 'lower', 'a crate', 'Lamp oil, twelve tins, packed in ash.', L('store', 'crate', [0.8, 0.56, 0.5]), at(-2.2, 16.6, 80), { aliases: ['crate', 'lamp oil', 'tins'] });
put('lower_crate2', 'lower', 'a crate', 'Insulators. Every one is wrapped in a page of the same phone book.', L('store', 'crate', [0.72, 0.5, 0.44]), at(-2.12, 17.55, 96), { aliases: ['crate', 'insulators'] });

// THE FORTY PENS, the top row and then the bottom one: [label, what it follows, which] (plugins/blackdamp/pens.js)
const PENS = [
  ['MARROW', 'power', 'marrow'], ['MARQUEE', 'power', 'nightlife'], ['UNDER', 'power', 'sewer'], ['HAWKERS', 'power', 'commercial'], ['WASTES', 'power', 'wasteland'], ['FAR SIDE', 'power', 'wilds'], ['FILAMENTS', 'power', 'filaments'], ['HALCYON', 'power', 'halcyon_fields'], ['NINE ELMS', 'power', 'residential'], ['OLD CW', 'power', 'slum'],
  ['IRONSIDE', 'power', 'industrial'], ['YARDS', 'power', 'yards'], ['DOCKS', 'power', 'docks'], ['ASHWAY', 'power', 'ashway'], ['GLASS HSE', 'power', 'glasshouse'], ['LONGWATCH', 'power', 'longwatch'], ['REACH', 'power', 'reach'], ['TERMINUS', 'power', 'terminus'], ['SCARLET', 'power', 'scarletwastes'], ['HOME', 'power', 'deadband'],
  ['STORM N', 'storm', 'north'], ['STORM E', 'storm', 'east'], ['STORM S', 'storm', 'south'], ['STORM W', 'storm', 'west'], ['MTN', 'mountain', 'shake'], ['MTN LAKE', 'mountain', 'lake'], ['MTN FLOWS', 'mountain', 'flows'], ['ASH', 'ash', null], ['WIND HERE', 'wind', null], ['WIND CITY', 'wind', [910, 910]],
  ['WIND DAM', 'wind', [770, 975]], ['WIND EAST', 'wind', [1048, 976]], ['STATIONS', 'air', null], ['WARMTH', 'heat', null], ['THE HOUR', 'clock', null], ['ENGINE', 'own', null], ['TRAY', 'cloak', null], ['STAIRS', 'room', null], ['HER', 'power', 'water'], ['SPARE', 'none', null],
];
const BANKS = [['west', 'the west bank', 'Receivers, stacked to the roof on angle iron and wired to each other by hand. Each has a paper label with a street on it. The dials all lean a little to the right, and then they all lean back.'],
  ['west2', 'the middle bank', 'More receivers. These ones have reels on the front, turning at a walking pace. A card says how long a reel lasts and who gets up to change it.'],
  ['west3', 'the south bank', 'Receivers nobody has labelled yet. One of them is tuned to nothing at all, and it has its own chair.'],
  ['east', 'the east bank', 'These are the ones that listen to Coldwater. If you stand close, you can hear somebody reading out a list of prices. Then a door shuts, and it\'s quiet.'],
  ['east2', 'the far bank', 'The warmest bank, since it has the most valves in it. There\'s a tin of biscuits on the second tier.']];
BANK_L.forEach((v, i) => put('hall_bank_' + BANKS[i][0], 'hall', BANKS[i][1], BANKS[i][2], L('prop', 'receivers', [4.6, 1.3, 6.2]), at(-5.0, v, 90), { aliases: ['receivers', 'bank', 'reels', 'dials'] }));
BANK_R.forEach((v, i) => put('hall_bank_' + BANKS[i + 3][0], 'hall', BANKS[i + 3][1], BANKS[i + 3][2], L('prop', 'receivers', [4.6, 1.3, 6.2]), at(5.0, v, -90), { aliases: ['receivers', 'bank', 'reels', 'dials'] }));
put('hall_desk', 'hall', 'the listening desk', 'A desk on three sides of one chair. There are nine jacks and one pair of headphones, and the cushions on them have been replaced with sheepskin. The pencil has been sharpened down to about an inch.', L('surface', 'listenpost'), at(0, 13, 0), { aliases: ['desk', 'headphones', 'jacks', 'pencil', 'listening desk'] });
stool('hall_seat', 'hall', 0, 12.55, 0, { name: 'the operator\'s seat', d: 'A tractor seat with a folded coat on it. It turns, but it hasn\'t been turned much.' });
put('hall_pens', 'hall', 'the pens', 'Forty pens on forty strips of paper, all moving. Each has a small brass label. One follows the lightning, a few follow the mountain, and most follow how much power each part of Coldwater is using. You can see people put the kettle on.', L('prop', 'penboard', [9.6, 0.6, 3.2]), at(-1.5, 21.55, 0), { pens: PENS, aliases: ['pens', 'pen', 'paper', 'strips', 'recorder', 'recorders'] });
put('hall_cables', 'hall', 'the seven cables', 'Seven cables as thick as your wrist, strapped to a pole by the ladder door. They go up through the rock to the Mast House, one for each post. Six are warm. Somebody has tied a rag round the seventh.', L('prop', 'mastcables', [0.44, 0.44, 4.7]), at(4.15, 0.36), { aliases: ['cables', 'cable', 'pole', 'ladder', 'long ladder', 'shaft', 'rag'] });

const SEATS = [[-1.05, 1.55, 135], [1.05, 1.55, -135], [-1.05, 3.45, 45], [1.05, 3.45, -45]];
SEATS.forEach(([u, v, t], i) => put('dark_chair' + (i + 1), 'dark', 'a chair', ['A wooden chair with no metal in it at all, not even a nail.', 'A wooden chair. The arms are worn pale where people have held on to them.', 'A wooden chair, the same as the other three. Somebody has scratched a tally under the seat and stopped at six.', 'A wooden chair with a cushion tied to it. It\'s the one nearest the door.'][i], L('seat', 'pegchair'), at(u, v, t), sit({ aliases: ['chair'] })));
put('dark_lamp', 'dark', 'the lamp', 'An oil lamp on the floor with a box of matches beside it. You have to put it out yourself, which is most of the point.', L('prop', 'floorlamp'), at(0, 2.5, 0), { aliases: ['lamp', 'oil lamp', 'matches'] });

put('map_table', 'map', 'the map table', 'Six maps that don\'t quite agree, pasted edge to edge. The Curtain is red thread, and the chalk rings are what each camera on it can see. Where Blackdamp ought to be there\'s a small burned hole. People put their mugs down next to it.', L('table', 'maptable'), at(0, 4.1, 90), { aliases: ['table', 'map', 'pins', 'thread', 'route', 'curtain'] });
put('map_holes', 'map', 'the pigeonholes', 'Sixty boxes of rolled paper: roads, drains, who sees what from which window, and the hours the buses run. One box is labelled "Wrong", and it\'s the fullest.', L('prop', 'pigeonholes', [3.4, 0.4, 2.4]), at(-0.6, 7.72, 0), { aliases: ['pigeonholes', 'papers', 'boxes', 'rolls'] });
stool('map_stool', 'map', 1.9, 2.6, -120, { d: 'A tractor seat on a pipe, a little too high for the table. Everybody stands up in here anyway.' });

put('wraith', 'hangar', 'the Wraith', 'Six metres of black plate, standing in a gantry on its one leg. Somebody made it from drawings, and somebody else has altered the drawings. The back is open, with ladders up to it. It has never walked anywhere, and nobody says that first.', L('prop', 'wraith'), at(-5.0, 13.6, 45), { aliases: ['wraith', 'mech', 'machine', 'gantry'] });
put('wraith_leg', 'hangar', 'the other leg', 'The Wraith\'s left leg, on a clean cloth, with the knee open. The bolts are in seven tins in the order they came out. An eighth tin is labelled "Spare?"', L('prop', 'wraithleg'), at(-0.4, 14.6, 90), { aliases: ['leg', 'cloth', 'tins', 'bolts', 'other leg', 'knee'] });
put('hangar_drums', 'hangar', 'the charging rack', 'A rack of cells on trickle charge, all different makes, with their names scratched off. It ticks.', L('store', 'racking', [2.7, 0.9, 2.2]), at(8.2, 4.7, -90), { aliases: ['rack', 'cells', 'charger', 'charging rack'] });
put('hangar_bench', 'hangar', 'the Wraith bench', 'A bench with a drawing pinned to it. The drawing shows two legs. A pencil note says, "Agreed. When?"', L('surface', 'fitbench'), at(-7.9, 9.4, 90), { aliases: ['bench', 'drawing', 'note', 'drawings'] });

put('engine', 'steam', 'the engine', 'A flywheel taller than you are, a crosshead as long as your leg and a governor with two brass balls going round on top. Three different makers\' plates are still on it. It says chuff, and about a second later it says it again.', L('prop', 'steamengine'), at(-0.5, 6.1, 90), { aliases: ['engine', 'flywheel', 'governor', 'dynamo', 'belt'] });
put('drum', 'steam', 'the steam drum', 'A riveted iron drum on brick piers with two water glasses on the front. The left one is right. A tag on the right one says so.', L('prop', 'steamdrum', [3.0, 1.2, 2.5]), at(-3.35, 5.6, 90), { aliases: ['drum', 'boiler', 'water glass', 'glasses', 'steam drum'] });
put('valves', 'steam', 'the valve wall', 'Nine brass wheels, a dozen gauges and the red lever. The note on the lever says that pulling it stops the engine, that stopping the engine drops the cloak, and that dropping the cloak will be discussed with you afterwards.', L('prop', 'valvewall', [5.4, 0.5, 2.6]), at(4.05, 5.8, -90), { stop_lever: { gen: 'gen_region_' + REGION, cloak: 'blackdamp' }, aliases: ['valves', 'valve wall', 'gauges', 'lever', 'red lever', 'note', 'wheels'] });

put('glass', 'lava', 'the screen', 'Smoked glass in an iron frame, four panes and two gaps. You can look straight at the lava through a pane. Through a gap you can do it for about as long as it takes to be sorry.', L('prop', 'lavaglass', [5.4, 0.3, 3.3], { dress: 'half' }), at(-1.35, 5.0, 90), { aliases: ['screen', 'glass', 'panes', 'pane', 'frame', 'lava', 'window'] });
put('lava_bench', 'lava', 'the bench', 'A slab on two blocks, facing the glass. This is where people come to have an argument, or to stop having one.', L('bench', 'bench', [1.9, 0.42, 0.46]), at(1.45, 5.2, -90), sit({ aliases: ['bench', 'slab'] }));

put('ws_bench', 'workshop', 'the long bench', 'A field telephone in forty pieces, laid out in the order they\'ll go back. A saucer holds the one that won\'t.', L('surface', 'fitbench', [2.4, 0.76, 0.92]), at(-0.9, 10.45, 0), { aliases: ['bench', 'telephone', 'saucer', 'long bench'] });
stool('ws_stool1', 'workshop', -0.9, 9.7, 180);
put('ws_island', 'workshop', 'the big table', 'The table everything gets put down on. There\'s the front half of a camera drone on it, six different screwdrivers, a coil half wound, and a sandwich that nobody has claimed.', L('table', 'worktable', [2.8, 1.25, 0.9]), at(-0.1, 6.3, 90), { aliases: ['table', 'big table', 'drone', 'sandwich', 'screwdrivers'] });
put('ws_practice', 'workshop', 'the practice bench', 'Five old machines bolted to a plank, all of them live, for people learning to get into things. Each one has a chalk mark for how hard it is. The easiest has been solved so often that the keys are blank.', L('surface', 'practicebench'), at(3.35, 6.3, -90), { aliases: ['practice bench', 'practice', 'machines', 'plank'] });
stool('ws_stool2', 'workshop', 2.5, 6.3, 90);
put('ws_jammer', 'workshop', 'a jammer', 'Half built, about as big as a tea chest, and switched on. Your teeth itch. There\'s a drawing taped to the side with "Not this way" across it, and it\'s been built that way.', L('prop', 'jammer'), at(-3.1, 8.9, 90), { aliases: ['jammer', 'drawing', 'coils'] });
put('ws_covers', 'workshop', 'a machine with its covers off', 'An exchange out of some office, opened up and still working. If you listen to it you can hear it counting.', L('prop', 'covers', null, { label: 'Exchange' }), at(3.4, 9.2, -90), { aliases: ['exchange', 'machine', 'covers'] });
put('ws_counter', 'workshop', 'the cage counter', 'A plate counter with a grille over it and a gap at the bottom for passing things through. The price list is in pencil, and so are the prices.', L('surface', 'cagecounter', [6.4, 0.7, 2.7]), at(0.0, 2.3, 180), { aliases: ['counter', 'cage', 'grille', 'price list'] });
put('ws_rack', 'workshop', 'the finished shelf', 'Jammers, cells, black boxes and coils of wire, each with a paper tag saying what it does and what it does if you drop it.', L('store', 'boxshelves', [5.0, 0.5, 2.3]), at(0, 0.42, 180), { aliases: ['rack', 'shelf', 'shelves', 'tags', 'black boxes', 'cells'] });

put('mess_table', 'mess', 'the long table', 'A long table made from a hatch cover, with room for fourteen. People have carved their initials into it. There\'s one J that everybody eats round.', L('table', 'messtable', [3.8, 1.0, 0.77]), at(0, 4.5, 90), { aliases: ['table', 'long table', 'initials'] });
for (const [i, u, t] of [[1, -0.98, 90], [2, 0.98, -90]]) put('mess_bench' + i, 'mess', 'a bench', i === 1 ? 'A plank bench. It tips if the person at the other end gets up.' : 'A plank bench. This one has been bolted down.', L('bench', 'bench', [3.5, 0.34, 0.46]), at(u, 4.5, t), sit({ aliases: ['bench'] }));
put('mess_range', 'mess', 'the range', 'Black iron, fed off the plant\'s steam and never out. There\'s a pan of onions on it, and a kettle about the size of a bucket.', L('hob', 'ironrange'), at(0.3, 0.75, 180), { aliases: ['range', 'stove', 'kettle', 'onions', 'pan'], cooking: { station: 'stove' } });
put('mess_sink', 'mess', 'the sink', 'A steel trough with one tap. The water comes out hot, and it always has. The cold is in the bucket.', L('sink', 'trough', [1.4, 0.5, 0.86]), at(-1.9, 0.85, 180), { aliases: ['sink', 'tap', 'bucket', 'trough'] });
put('mess_shelves', 'mess', 'the stores shelf', 'Tins without labels. Somebody has scratched a guess into the lid of each one, and most of the guesses are beans.', L('store', 'shelves', [1.5, 0.42, 1.9]), at(-0.2, 8.6, 0), { aliases: ['shelves', 'shelf', 'tins', 'stores'] });

// twelve beds, six a side; the west side misses out the doorway
const BEDS = [
  ['watch', 'a bed by the door', 'The blanket\'s folded into a square you could cut yourself on. There are boots under it, side by side, and a pair of field glasses on the box.', 'left', 0],
  ['signals', 'an unmade bed', 'Nobody has slept in it for a while. There\'s a pair of headphones hung on the rail and a stack of notebooks where the pillow goes.', 'left', 1],
  ['stills', 'a bed with a chemistry problem', 'There\'s a small still on the box and something dripping in it. The blanket has three round holes in it, each with a neat hem.', 'left', 2],
  ['', 'a spare bed', 'A folded blanket and a bare tick mattress. It creaks in advance.', 'left', 3],
  ['pots', 'a bed with a tin garden', 'Five plants in five tins, under a lamp that\'s on for them and nobody else. One of them is a tomato. There\'s one tomato on it.', 'left', 4],
  ['', 'a spare bed', 'A folded blanket and a bare tick mattress. The one before you left a button.', 'right', 0],
  ['tools', 'a bed with a toolbox on it', 'The tools are on the bed and the person evidently sleeps round them. Every spanner has a dab of red paint on the end.', 'right', 1],
  ['boots', 'a bed with six pairs of boots', 'Six pairs of boots, mended, in a row, and only one pair is the right size for whoever sleeps here. The rest have other people\'s names chalked on the soles.', 'right', 2],
  ['letters', 'a bed with letters over it', 'Letters pinned to the wall above it, in one handwriting. None of them has a stamp. The bed\'s made, and the pillow is turned to the wall.', 'right', 3],
  ['ledger', 'a bed with a ledger', 'A ledger, a ruler and a candle. The last line of the ledger is a list of who has eaten today. The name at the bottom hasn\'t been ticked.', 'right', 4],
  ['', 'a spare bed', 'A folded blanket and a bare tick mattress. Somebody has written "warm side" on the wall over it, with an arrow.', 'right', 5],
  ['', 'a spare bed', 'A folded blanket and a bare tick mattress, up against the end wall, where it\'s quietest.', 'left', 5],
];
const LV = [1.05, 2.95, 4.85, 8.15, 10.05, 11.95], RV = [1.05, 3.1, 5.15, 7.2, 9.25, 11.3];
BEDS.forEach(([d, name, words, side, i], n) => put('bed' + String(n + 1).padStart(2, '0'), 'bunks', name, words, L('bed', 'ironbed', null, d ? { dress: d } : {}), side === 'left' ? at(-1.85, LV[i], 90) : at(1.85, RV[i], -90), { interactions: ['examine', 'sit', 'lie'], aliases: ['bed', 'bunk', 'blanket', ...(d ? [d] : ['spare bed', 'spare'])], ...(d ? {} : { spare_bed: true }) }));

put('cloakset', 'mast', 'the cloak set', 'Seven tall coils in glass, one for each post, and a copper rotor spinning in front of them so fast that it looks still. A slate beside it says "DON\'T LEAN", and under that, "Alban".', L('prop', 'cloakset', [3.4, 1.0, 2.15]), at(0.4, 4.7, 0), { aliases: ['cloak set', 'coils', 'rotor', 'cloak', 'rack', 'set'] });
put('mast_crate', 'mast', 'a crate', 'Spare valves for the cloak set, in sawdust. There are forty slots and nine valves.', L('store', 'crate', [0.8, 0.56, 0.5]), at(-3.3, 3.9, 90), { aliases: ['crate', 'valves'] });

// ── the lamps, the power and the doors ──
const LAMPS = {
  lookout: ['the oil lamps', 'Two oil lamps on brackets, turned right down. At night they\'re put out, so that nothing shows in the slot.', 260, 0],
  check: ['the bulb', 'One big carbon bulb over the table, where it shines in the eyes of whoever\'s on the ladder.', 520, 0.05],
  upper: ['the oil lamps', 'Oil lamps on brackets, one every few paces. Somebody comes round with a can on Mondays.', 480, 0],
  lower: ['the carbon bulbs', 'Carbon-filament bulbs on cloth flex, blown here. The light\'s the colour of tea.', 620, 0.05],
  hall: ['the carbon bulbs', 'Bulbs hung low over the desk and the pens, and nothing at all above them.', 760, 0.1],
  dark: ['the oil lamp', 'One lamp on the floor. Put it out and there aren\'t any others.', 160, 0],
  map: ['the table lamps', 'Two bulbs over the table, on flex that\'s been knotted to get them low enough.', 520, 0.05],
  hangar: ['the gantry lamps', 'Tin floodlights clamped to the gantry, all of them pointing at the Wraith.', 1100, 0.2],
  steam: ['the plant lamps', 'Bulbs in wire cages. They dip a little every time the engine takes a breath.', 700, 0.05],
  lava: ['the oil lamps', 'Two oil lamps that nobody bothers to light. You could read by the wall.', 420, 0],
  workshop: ['the bench lamps', 'Bulbs on long flex over the tables, so that people can drag them to where they want them.', 820, 0.1],
  mess: ['the table bulbs', 'Two bulbs over the long table. One has a paper shade with a burn in it.', 640, 0.05],
  bunks: ['the night lamps', 'Two bulbs and two oil lamps, all turned down. It\'s always somebody\'s night in here.', 300, 0.05],
  mast: ['the bulb', 'One bulb, a long way from the coils. The last one that wasn\'t is still in the wall.', 360, 0.05],
};
// what drifts past you down there, for a room with nothing of its own to say
const HEARD = [
  'Somewhere below you the engine says chuff, and a second later says it again.',
  'The pipes knock twice and go quiet.',
  'The rock ticks, the way a stove does when it\'s cooling. It isn\'t cooling.',
  'Somebody laughs a long way down the tube, and somebody else tells them to shut up.',
  'The lamps dip together and come back.',
  'Warm air comes up the gallery and smells of oil and onions.',
  'A bit of ash comes down through the lamplight. It must have been up there for years.',
  'A tin rolls along the plating somewhere, and boots go after it.',
  'The cables on the wall hum, and then they hum a little higher.',
  'Through the soles of your boots you feel something very big turn over.',
];
// and in the copper room, where there's nothing else to hear
const QUIET = [
  'Your own breath goes in and out. It\'s louder than you\'d have guessed.',
  'A slow thud comes up through the floor, about once a second. That\'s the engine, two rooms off.',
  'There\'s a very high note, right at the edge of hearing. It\'s in your ears and not in the room.',
  'Something ticks behind the copper. It waits long enough for you to forget about it, and ticks again.',
  'You hear your own pulse, and after that you can\'t stop.',
  'A chair creaks. You\'re fairly sure that it was yours.',
];
const POOL = {
  hall: ['Forty pens scratch at forty strips of paper.', 'A reel runs out and flaps until a hand stops it.', 'Every dial on the west side leans over together, and then lets go.', 'One of the receivers says a word, quite clearly, in somebody\'s ordinary voice.', 'A pen stops, thinks about it and goes on.'],
  steam: ['The governor\'s two brass balls swing out a little and settle.', 'Steam spits from a gland. Somebody has hung a tin under it.', 'The belt slaps as the joint in it goes over the pulley.'],
  lava: ['The lava folds over itself, very slowly, and shows its bright side.', 'A pane creaks in its frame.', 'Something the size of a car goes by behind the glass and doesn\'t make a sound.', 'Sweat runs into your eyes.'],
  mess: ['The kettle starts to talk and somebody moves it.', 'A knife goes through an onion.', 'Somebody has been at the slate again. There\'s chalk dust on the bench.'],
  bunks: ['Somebody turns over in their sleep and says a number.', 'A bed creaks and nobody owns up.', 'The still drips.'],
  hangar: ['A chain swings on the gantry and taps the plate.', 'Something in the Wraith\'s back lets go of its charge with a small, sour snap.', 'Ash ticks on the lid of the shaft overhead.'],
};
// what each room smells of and sounds like, and how strongly; `true`: only while the engine's turning (plugins/blackdamp)
const SENSES = {
  lookout: { smell: ['cold ash and lamp oil', 5], sound: ['wind in the slot', 5] },
  mast: { smell: ['hot varnish, off the coils', 6, true], sound: ['seven cables humming, not quite together', 7, true] },
  check: { smell: ['metal polish', 5], sound: ['somebody\'s watch, still going in a locker', 5] },
  upper: { smell: ['lamp oil and warm rock', 5], sound: ['the engine, a long way down', 5, true] },
  lower: { smell: ['socks, drying over lava', 7], sound: ['rock creaking where it\'s split', 6] },
  hall: { smell: ['hot valves and pencil shavings', 6, true], sound: ['forty pens, and a lot of tape going round', 7, true] },
  dark: { smell: ['solder and lamp smoke', 5], sound: ['your own blood going round', 6] },
  map: { smell: ['old paper and paste', 5], sound: ['paper settling in the pigeonholes', 5] },
  hangar: { smell: ['grease and aircraft fuel', 6], sound: ['wind, coming down the shaft', 5] },
  steam: { smell: ['hot oil and wet iron', 7], sound: ['the engine, two strokes to a turn and never late', 8, true] },
  lava: { smell: ['sulphur, and your own eyebrows', 8], sound: ['something very heavy, pouring very slowly', 7] },
  workshop: { smell: ['flux and burnt dust', 6], sound: ['a jammer that sets your teeth off', 6] },
  mess: { smell: ['onions', 7], sound: ['a kettle, thinking about it', 5] },
  bunks: { smell: ['twelve blankets and one bottle of something home-made', 6], sound: ['pipes ticking under the beds', 5] },
};
const DOOR = { south: 'north', north: 'south', east: 'west', west: 'east', up: 'down', down: 'up' };
// who the way down opens to, and what everybody else is told (plugins/blackdamp)
const NEEDS = { org: 'ideology_null', min: 200, flag: 'null_q6_done' };
const RULES = {
  lookout: { way_in: { dir: 'down', needs: NEEDS, say: 'The hatch doesn\'t move. A brass speaking tube beside it clears its throat. "Sorry, love," it says. "Not today." There\'s a click, and it\'s a pipe again.' } },
  mast: { way_in: { dir: 'down', needs: NEEDS, say: 'The door to the ladder is bolted from the other side. You can hear pens scratching, a long way under it.' } },
  hall: { works: 'pens' }, steam: { works: 'plant' }, dark: { faraday: true, ambient_pool: 'blackdamp_dark' }, hangar: { under_pad: 'zone_bd_788_1031' },
};
// the grid is the map's: two rooms beside each other on it are joined unless a wall says so
const CELL = { lookout: [0, 0], check: [0, 0], upper: [0, 1], lower: [0, 2], hall: [0, 3], map: [0, 4], workshop: [1, 1], mess: [1, 2], dark: [1, 3], bunks: [2, 2], hangar: [-1, 2], steam: [-1, 3], lava: [-1, 4], mast: [0, 0] };
const WALLS = [['workshop', 'south', 'mess'], ['mess', 'south', 'dark'], ['steam', 'east', 'hall'], ['lava', 'east', 'map']];

const zones = ROOMS.map(([k, name, description, exits]) => {
  const top = k === 'lookout' || k === 'mast', mast = k === 'mast', tile = mast ? MTILE : TILE;
  return { ambient_theme: 'indoors', ...(POOL[k] ? { ambient_events: POOL[k] } : {}), description, exits: Object.fromEntries(Object.entries(exits).map(([d, to]) => [d, to.startsWith('zone_') ? to : Z(to)])),
    flags: { ...(POOL[k] ? {} : { ambient_pool: 'blackdamp_below' }), building_name: mast ? 'The Mast House' : top ? 'The Lookout' : 'Blackdamp', emp_shadow: true, floor: 'metal', is_interior: true, lawless: true, no_spawn: true, region_id: REGION, room: R[k], senses: SENSES[k], ...(top ? { building_type: mast ? 'bd_mast_house' : 'bd_lookout', is_building: true } : {}), ...(RULES[k] || {}), world_exit_zone: tile },
    grid_x: CELL[k][0], grid_y: CELL[k][1], grid_z: top ? 0 : -1, id: Z(k), map_id: mast ? MAST : MAP, name, parent_zone: tile };
});
for (const z of zones) if (z.description.length > 420) throw new Error(`${z.id}: ${z.description.length} characters`);
const maps = [{ entry_zone_id: Z('lookout'), id: MAP, name: 'Blackdamp', parent_zone_id: TILE }, { entry_zone_id: Z('mast'), id: MAST, name: 'The Mast House', parent_zone_id: MTILE }];

const conns = [], joined = new Set();
for (const [k, , , exits] of ROOMS) for (const [dir, to] of Object.entries(exits)) {
  const tile = to.startsWith('zone_'), key = [k, to].sort().join('|');
  if (joined.has(key)) continue; joined.add(key);
  // a facade is joined from its own side, as every other building's is
  if (tile) conns.push({ a: to, b: Z(k), blocked: false, dir: DOOR[dir], id: `conn_blackdamp_${k}_street`, lockable: false, one_way: false });
  else conns.push({ a: Z(k), b: Z(to), blocked: false, dir, id: `conn_blackdamp_${k}_${dir}${dir === 'up' || dir === 'down' ? '' : '_door'}`, lockable: dir !== 'up' && dir !== 'down', one_way: false });
}
for (const [a, dir, b] of WALLS) conns.push({ a: Z(a), b: Z(b), blocked: true, dir, id: `conn_blackdamp_${a}_${dir}_wall`, lockable: false, one_way: false });

const GEN = 'gen_region_' + REGION;
const generators = [{ capacity_kw: 10000, city_generator_id: null, connection_range: 0, flags: {}, fuel_burn_rate: 0, fuel_remaining: 0, fuel_type: null, generator_type: 'city_plant', id: GEN, name: 'The Blackdamp Engine', owner_id: null, zone_id: Z('steam') }];
const power = zones.map((z) => ({ capacity_kw: 10000, flags: {}, generator_id: GEN, id: z.id, max_capacity_kw: 5000, name: `Blackdamp, ${z.name}`, source_type: 'city_grid' }));
for (const [k, [name, description, lumen_output, power_draw_kw]] of Object.entries(LAMPS)) furniture.push({ description, flags: { interactions: ['switch'] }, id: `furn_light_blackdamp_${k}`, light_type: power_draw_kw ? 'overhead' : 'oil', lumen_output, name, object_type: 'light', power_draw_kw, price: 0, zone_id: Z(k) });
const ambient = Object.entries({ below: HEARD, dark: QUIET }).flatMap(([k, list]) => list.map((message, i) => ({ enabled: 1, id: `amb_blackdamp_${k}_${String(i + 1).padStart(2, '0')}`, loudness: 1, message, theme: `blackdamp_${k}`, weight: 100 })));

if (DRAFT) {
  const tiles = [[TILE, 'The Lookout', 'bd_lookout', 786, 1029, 'lookout'], [MTILE, 'The Mast House', 'bd_mast_house', 788, 1028, 'mast']].map(([id, name, bt, x, y, k]) => ({ id, name, description: '', map_id: 'map_world', grid_x: x, grid_y: y, grid_z: 0, exits: { north: Z(k) }, flags: { building_name: name, building_type: bt, is_building: true, facade: true, entrance: 'south', region_id: REGION, floors: 1 } }));
  const cells = Object.fromEntries(tiles.map((t) => [`${t.grid_x},${t.grid_y}`, { kind: 'land', biome: 'badlands', bt: t.flags.building_type, bn: t.name, ent: 'south', flr: 1 }]));
  fs.writeFileSync(OUT, canonicalJson({ zones: [...tiles, ...zones], maps, furniture, cells }));
  console.log(`blackdamp-rooms: wrote ${OUT} (${zones.length} rooms, ${furniture.length} pieces)`);
} else {
  const out = new Map(), put2 = (t, rows) => { for (const r of rows) out.set(`${t}/${r.id}`, r); };
  put2('zones', zones); put2('maps', maps); put2('connections', conns); put2('furniture', furniture.map((f) => ({ hp: null, hp_max: null, ...f }))); put2('generators', generators); put2('power_zones', power); put2('global_ambient_events', ambient);
  let stale = 0;
  for (const [k, row] of out) {
    const p = path.join(CONTENT_DIR, `${k}.json`), text = canonicalJson(row), had = fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : null;
    if (had === text) continue;
    stale++; if (WRITE) fs.writeFileSync(p, text); else console.log(`stale: content/${k}.json`);
  }
  // a row this used to write and doesn't now
  const mine = /^(zone|furn|furn_light|conn|amb)_blackdamp_(?!camp|trail)/;
  for (const t of ['zones', 'furniture', 'connections', 'power_zones', 'global_ambient_events']) for (const f of fs.readdirSync(path.join(CONTENT_DIR, t))) {
    const id = f.replace(/\.json$/, ''); if (!mine.test(id) || out.has(`${t}/${id}`)) continue;
    stale++; if (WRITE) fs.unlinkSync(path.join(CONTENT_DIR, t, f)); else console.log(`left over: content/${t}/${f}`);
  }
  console.log(`Blackdamp's rooms: ${zones.length} rooms, ${furniture.length} pieces, ${conns.length} connections, ${out.size} files, ${stale} ${WRITE ? 'written' : 'to write'}`);
  if (!WRITE && stale) process.exit(1);
}
