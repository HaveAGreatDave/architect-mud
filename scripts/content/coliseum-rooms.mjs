// Authoring pass for the inside of the Charles B. Hughson Coliseum in ROOM (docs/proposals/hughson-coliseum.md, "The
// rooms"): every room of the ballpark as somewhere you walk, the ones that look at the field looking at the live game.
// It writes each room's `flags.room` and text, seven new zones with their connections, power and lights, every row's
// `flags.look` and `flags.spot`, and the rows the rooms need. Idempotent: a file is only written when it would change.
// It takes over the rooms from hughson-coliseum.mjs, which is out of date; run this one after any change here.
//
//   node scripts/content/coliseum-rooms.mjs
//
// THE ROOMS STAND AT THE REAL PARK. A room with a `flags.room.rink` (panels/room-rink.js) has the live game drawn under
// it, and its openings (`rink.open`) are holes in the room's picture, so what's past the rail is the game. Each stands
// where the park has the thing it is (the numbers are the park's own, client/game/js/panels/diamond/ and gl/ballpark.js):
//
//   the Stands      row 10 of the lower bowl behind home, the terrace's edge at that row's front
//   Club, Press Box stacked over the concourse behind it, the Club over the bowl's top row, the Press Box under the deck
//   Box Seats       the Platinum Box, where the seat's own view has always put it, up the first-base line
//   Section Nine    the edge of the crater in the third-base stands
//   the Dugout      the home one, first base: the front of the room is behind where the players stand
//   the Bleachers   eight rows up in left-centre, looking home
//
// The Stands, the Club and the Press Box are one piece of the plan and take one placement from it, so what you see down
// a stairwell agrees. The rest are each their own, and no doorway joins two placements directly: there's always a room
// with no opening of its own between them (the two passages, the Clubhouse, the Platinum lounge).
//
// The park's frame here: feet, x toward first base, y to centre field, z up, home plate at 0,0. The plan's is x east,
// z north, metres, and north is centre field, so first base is east. `look` is degrees from +y toward +x.
//
// A room's frame (client/shared/room-layout.js): u across (right as you face the front wall), v back from the front
// wall. A spot's `at` is [u, v]; `turn` 0 faces the front wall, 90 the right-hand wall, 180 stands against the front
// wall. A door offset in `flags.room.doors` is the plan's (x on a north or south wall, z on an east or west one).
import fs from 'fs';
import { canonicalJson } from './lib.mjs';
import { buildingGraph, buildingLayout, zoneSpecOf } from '../../client/shared/building-graph.js';
import { flightOf, FT_PER_M } from '../../client/shared/room-layout.js';

const ZONES = 'content/zones/', FURN = 'content/furniture/', CONN = 'content/connections/', POWER = 'content/power_zones/', NPCS = 'content/npcs/';
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const FT = FT_PER_M;
const MAP = 'map_int_hughson', FACADE = 'zone_ballpark_896_920', GEN = 'gen_zone_util_zone_hughson_concourse';
const Z = (s) => `zone_hughson_${s}`;
const ROT = Z('rotunda'), CON = Z('concourse'), STANDS = Z('stands'), CLUB = Z('club'), PRESS = Z('pressbox'), LOUNGE = Z('platinum'), BOX = Z('platinum_box'), NINE = Z('nine'), TIX = Z('tickets');
const HALL = Z('hall'), THIRD = Z('third'), FIRST = Z('first'), MENS = Z('mens'), WOMENS = Z('womens'), CLUBHOUSE = Z('clubhouse'), DUGOUT = Z('dugout');
const BL = 'zone_hughsonbl_bleachers', GC = 'zone_hughsongc_hall', GD = 'zone_hughsongd_hall';

// ── the house style ────────────────────────────────────────────────────────────────────────────────
// Deco, in bronze, cream and black: what the rotunda and the concourse already had, said once
const GOLD = '#c49a52', INK = '#3a2c1e', BLACK = '#1e1c1a', BRICK = '#8a5a3c', CREAM = '#e8dfcc', GREEN = '#2f5a3c';
const STYLE = { font: 'Limelight', sub: 'Italiana', ink: INK, plate: '#f3ead6', accent: GOLD, frame: INK, portal: 'brick', brick: BRICK };
const style = (signs) => ({ ...STYLE, signs });
const sign = (wall, at, y, w, h, kind, text, sub = '', o = {}) => ({ wall, at, y, w, h, kind, text, ...(sub ? { sub } : {}), ...o });
const TONE = { wall: '#d9cfba', trim: INK, ceiling: '#e6dcc8', accent: GOLD };
const CONCRETE = { wall: '#bdb6a6', trim: INK, ceiling: '#8f8b82', accent: GOLD };
const strips = (us, vs, o = {}) => us.flatMap((u) => vs.map((v) => ({ at: [u, v], len: o.len || 1.5, along: o.along || 'u', ...(o.cage ? { cage: true } : {}) })));
const brick = (y1 = 1.6) => ({ kind: 'brick', hex: BRICK, y1, trim: BLACK });
const frieze = (y, h = 0.24) => ({ h, hex: BLACK, line: GOLD, y });
const base = { balcony: false, studio: false, rug: false, windowless: true };
// a passage under the stands: brick to the shoulder, caged lights, the frieze
const passage = (signs, doors, o = {}) => ({ ...base, face: 0, w: 14, d: 5, h: 3.6, ground: 'concrete', tone: { ...TONE, wall: '#cfc5b0' }, doors, ...o,
  decor: { rug: false, downlights: false, walls: brick(1.6), frieze: frieze(3.1, 0.2), strips: strips([-4.6, 0, 4.6], [2.5], { cage: true }), ...(o.decor || {}) }, stadium: style(signs) });
const restroom = (hex, trim, line, y, signs, o = {}) => ({ ...base, w: 6, d: 7, h: 3.2, ground: 'tile', ...o,
  decor: { rug: false, walls: { kind: 'tile', hex, y1: 2.2, trim }, frieze: { h: 0.14, hex: trim, line, y } }, stadium: style(signs) });

// ── the rooms ──────────────────────────────────────────────────────────────────────────────────────
// `flags.room` for the zones that were here already; `patch` keeps the rest of a room this pass only adds to.
const con = read(`${ZONES}${CON}.json`).flags.room, rot = read(`${ZONES}${ROT}.json`).flags.room;
const ROOM = {
  // The rotunda gains the Hall's door in the left wall, where its sconce was
  [ROT]: { ...rot, door_w: { ...rot.door_w, west: 2.4 },
    decor: { ...rot.decor, sconces: { ...rot.decor.sconces, points: rot.decor.sconces.points.filter(([w, a]) => !(w === 'left' && a === 7)) } },
    // (the front wall has the concourse's door, so the way to it hangs there, under the name; the back wall is the street's)
    stadium: { ...rot.stadium, signs: [sign('front', 0, 4.9, 4.2, 0.5, 'gilt', 'Charles B. Hughson', 'He would not sell'),
      sign('front', 0, 4.2, 4, 0.62, 'gilt', 'To the Grandstand', 'Concourse and Stands'), sign('back', 0, 4.2, 4, 0.5, 'gilt', 'Grandstand Plaza'),
      sign('right', 7, 3.4, 1.8, 0.45, 'gilt', 'Tickets'), sign('left', 7, 3.4, 2.8, 0.45, 'gilt', 'Trophy Hall', 'The Champions')] } },
  // The concourse gains the flight up to the Club along its back wall, and two doors into the seats between the banners
  [CON]: { ...con, stair: { at: [-12.6, 9.2], climb: 'right', w: 1.3 },
    decor: { ...con.decor,
      pilasters: { ...con.decor.pilasters, points: [['front', -3.8], ['front', 3.8], ['back', -3.4], ['back', 3.4], ['back', 11], ['left', 2], ['left', 8]] },
      sconces: { ...con.decor.sconces, points: [['front', -13.5], ['front', 13.5], ['back', 8.5], ['right', 1.6], ['right', 8.4]] } },
    stadium: style([
      sign('front', 0, 4.75, 4.4, 0.62, 'gilt', 'To the Stands', 'All sections · Mind the ramp'),
      sign('back', 0, 4.6, 3.6, 0.5, 'gilt', 'Rotunda', 'Box office · Way out'),
      sign('left', 5, 3.4, 3.2, 0.5, 'neon', 'Concessions', 'Franks · Burgers · Beer', { tint: '#ff5a3a' }),
      sign('back', -11.8, 2.9, 2.6, 0.42, 'enamel', 'Club Level', 'Up the stairs'),
      sign('back', 11, 4.6, 2.6, 0.4, 'enamel', 'No Re-entry', 'Keep your stub'),
    ]) },
  // A terrace in the lower bowl behind home, its front the edge of row ten. Three rows of seats either side of the aisle
  [STANDS]: { ...base, windowless: false, face: 0, w: 22, d: 9, h: 5.4, ground: 'concrete', tone: CONCRETE, doors: { west: -2, east: -2 }, door_w: { south: 4, west: 1.8, east: 1.8 },
    decor: { rug: false, downlights: false, walls: brick(1.4), frieze: frieze(4.7), strips: strips([-7.8, -2.6, 2.6, 7.8], [3.4, 7.4]),
      sconces: { kind: 'fan', y: 2.9, points: [['back', -4.4], ['back', 4.4], ['left', 4.4], ['right', 4.4]] },
      paint: [{ kind: 'line', rect: [-1.45, -1.37, 0.4, 6.0], hex: '#d8b45a' }, { kind: 'line', rect: [1.37, 1.45, 0.4, 6.0], hex: '#d8b45a' }] },
    stadium: style([
      sign('back', 0, 4.0, 3.2, 0.5, 'gilt', 'Concourse', 'Franks · Tobacco · Way out'),
      sign('left', 6.5, 3.2, 2.6, 0.5, 'gilt', 'Third Base', 'Bleachers · Section 9'),
      sign('right', 6.5, 3.2, 2.6, 0.5, 'gilt', 'First Base', 'Restrooms · Clubhouse'),
      sign('back', 7.6, 3.4, 3.0, 0.42, 'enamel', 'Behind the Plate', 'Watch for foul balls', { tint: '#a8201e' }),
    ]) },
  // The Club: glass along the front over the whole field, a long bar behind you
  [CLUB]: { ...base, windowless: false, face: 0, w: 17, d: 9, h: 3.4, ground: 'boards', finish: 'fine', tone: { wall: '#5a3e2a', trim: '#2a1c12', ceiling: '#d8ccb4', accent: GOLD }, stair: { at: [7.6, 8.3], climb: 'left', w: 1.1 }, doors: { east: 1 },
    decor: { rug: false, downlights: false, walls: { kind: 'walnut', hex: '#5a3a24', y1: 2.5, rail: 1.0 }, frieze: frieze(2.95, 0.22), plants: [[-8.0, 8.4, 1.1], [8.0, 5.0, 1.0]], carpets: [{ rect: [-8.1, 8.1, 0.5, 5.7], border: '#140d08' }],
      lights: [{ at: [-4.6, 3.6], kind: 'tiers', r: 0.5, tiers: 3, drop: 0.55, k: 1.2 }, { at: [0.6, 3.6], kind: 'tiers', r: 0.5, tiers: 3, drop: 0.55, k: 1.2 }, { at: [5.4, 3.6], kind: 'tiers', r: 0.5, tiers: 3, drop: 0.55, k: 1.2 }],
      sconces: { kind: 'fan', y: 2.1, points: [['left', 1.4], ['left', 5.4], ['right', 1.2], ['right', 6.4], ['back', -7.4]] } },
    stadium: style([
      sign('right', 3.5, 2.72, 2.4, 0.36, 'gilt', 'Platinum Box', 'Ticket holders'),
      sign('back', 5.6, 2.55, 1.8, 0.34, 'enamel', 'Press Box', 'Staff only'),
    ]) },
  // The Press Box: the glass is its whole front, the desk along it
  [PRESS]: { ...base, windowless: false, face: 0, w: 13, d: 7, h: 2.8, ground: 'linoleum', tone: { wall: '#6a6a62', trim: '#2a2a28', ceiling: '#4c4c48', accent: GOLD, floor: '#8c8570' },
    decor: { rug: false, downlights: false, strips: strips([-3.6, 3.6], [3.6], { len: 1.2 }) },
    stadium: style([sign('back', -1.4, 2.2, 1.6, 0.36, 'neon', 'On Air', '', { tint: '#ff3030' }), sign('left', 5.4, 2.1, 1.8, 0.34, 'enamel', 'Quiet Please')]) },
  // The Platinum lounge: white leather, pale wood, a platinum stripe round the walls
  [LOUNGE]: { ...base, face: 0, w: 10, d: 8, h: 3.4, ground: 'carpet', finish: 'fine', tone: { wall: '#ece8e0', trim: '#a8acb2', ceiling: '#f4f2ec', accent: '#c8ccd4', floor: '#a9a7ad' }, doors: { west: -2.4, north: -3.2 }, door_w: { north: 1.8 },
    decor: { rug: false, downlights: true, walls: { kind: 'walnut', hex: '#cdb592', y1: 1.1, rail: 1.1 }, frieze: { h: 0.16, hex: '#c8ccd4', line: '#ffffff', y: 2.95 }, art: [{ at: 1.2, h: 1.0, seed: 211, w: 1.3, wall: 'left', y: 1.85 }, { at: 6.6, h: 1.0, seed: 224, w: 1.3, wall: 'left', y: 1.85 }, { at: -3.2, h: 0.9, seed: 237, w: 1.1, wall: 'back', y: 1.85 }], plants: [[-4.4, 7.4, 1.2], [4.4, 7.4, 1.1]], lights: [{ at: [0.4, 4], kind: 'tiers', r: 0.7, tiers: 4, drop: 0.7, k: 1.3 }] },
    stadium: { ...style([sign('front', -3.2, 2.62, 1.9, 0.34, 'gilt', 'Your Seats')]), accent: '#c8ccd4', frame: '#a8acb2', ink: '#3a3e44', plate: '#f4f2ec' } },
  // and its seats behind one sheet of glass
  [BOX]: { ...base, windowless: false, face: 0, w: 9.1, d: 4, h: 3, ground: 'carpet', finish: 'fine', tone: { wall: '#d8d4ca', trim: '#a8acb2', ceiling: '#c4beb0', accent: '#c8ccd4', floor: '#74747f' }, doors: { south: -3.2 },
    decor: { rug: false, downlights: true, walls: { kind: 'walnut', hex: '#cdb592', y1: 1.0, rail: 1.0 }, frieze: { h: 0.14, hex: '#c8ccd4', line: '#ffffff', y: 2.6 } } },
  // Section Nine: a landing on the edge of the crater, a rope across it
  [NINE]: { ...base, windowless: false, face: 0, w: 10, d: 5, h: 3.4, ground: 'concrete', tone: { ...CONCRETE, wall: '#a8a294' }, doors: { east: -1.2 },
    decor: { rug: false, downlights: false, walls: { kind: 'brick', hex: '#7a5038', y1: 1.6, trim: BLACK }, strips: strips([2.6], [3.4], { cage: true }) },
    stadium: style([sign('back', -1, 2.6, 2.4, 0.5, 'enamel', 'Section 9', 'Closed until further notice', { tint: '#a8201e' })]) },
};
const TEXT = {
  [ROT]: "A round hall inside the main gate, floored in terrazzo with a brass sunburst laid in it. A bronze of Sir Charles stands in the middle, waving at whoever comes in. Two ticket windows are lit on the east wall, with the ticket office behind them. The Trophy Hall is west and the concourse north.",
  [CON]: "A long concourse under the stands, terrazzo underfoot and brick to shoulder height under a black and gold frieze. The eight clubs' banners hang along the north wall either side of the ramp to the stands, with a door straight into the seats between them on each side. A tobacco booth stands on the east wall, and the concession stand is west. Televisions carry the game. Stairs climb to the club level.",
  [STANDS]: 'Green wooden seats in rows behind home plate, on a terrace partway up the lower bowl. Past the rail are the backstop, the diamond and the outfield, and the roof\'s copper shells arch over the far end on their rails. One seat in the front row has a brass plate on it. Third base and the bleachers are through the west door, first base and the restrooms through the east.',
  [CLUB]: "A lounge above the concourse, glass along the whole of its north side and the field below it. Chesterfields and wing chairs face the glass, and a long bar runs along the wall behind them. The carpet is worn through from the stairs to the bar. The door east, PLATINUM, only opens for a ticket.",
  [PRESS]: 'A narrow box under the upper deck, glazed along the front. A desk runs along the glass with a monitor and a microphone at each place and a scorebook open between them. A cushion is tied to one of the chairs, and the name stencilled on the back of that chair is VEGA. At the right-hand end an electric organ sits on a rubber mat, its cable taped down across the floor to a socket by the door.',
  [LOUNGE]: 'A private box off the club level, done in white leather and pale wood with a platinum stripe round the walls. A buffet runs along the north wall and a bar along the south, both full, and a television as wide as the sofa hangs opposite it. Your seats are through the door north.',
  [BOX]: 'Two rows of cream armchairs on a thick carpet behind one sheet of glass, up the first-base line. Each chair has a cup holder in its arm and a brass number on its back. First base is right below, and you can hear the crowd through the glass. The lounge is south.',
  [NINE]: "The top of the third-base stands, and then no stands. The concrete ends at a rope, and past it is a hole three rows across with bent rebar round its edge. The seats either side are still numbered. The field is beyond it, and nobody has a clearer view of third. The way back is east.",
  [BL]: "Plank benches climb behind the wall in left-centre, splintered at the edges. You look back over the outfield at home plate, a long way off. An old scoreboard stands behind the top row. The bleacher gate is north, Gate C is east and Gate D is west. South is the long way round to the third-base side.",
  [GC]: 'A tiled hall inside GATE C, with two turnstiles, a ticket window that takes your money and a run of coat hooks nobody uses. A ramp climbs west to the bleachers.',
  [GD]: 'A tiled hall inside GATE D, with two turnstiles, a ticket window and a bench under a faded fixture list. A ramp climbs east to the bleachers. The West Gardens are through the doors behind you.',
};

const zoneRow = (id, name, floor, description, exits, room) => ({
  ambient_theme: 'indoors', description, exits,
  flags: { building_name: 'Charles B. Hughson Coliseum', building_type: 'ballpark', floor, is_building: true, is_interior: true, open_all_hours: true, room, world_exit_zone: FACADE },
  grid_x: 0, grid_y: 0, grid_z: 0, id, map_id: MAP, name: `The Coliseum — ${name}`, parent_zone: FACADE,
});
const NEWZ = [
  zoneRow(HALL, 'Trophy Hall', 'tile', "A quiet room off the rotunda, walnut to the shoulder and lit low. The Deadball cup stands in a glass case in the middle. A lit board on the far wall is for whoever won it last. Along the north wall are the things Sir Charles kept: a photograph, and three envelopes in a frame. The Rotunda is east.", { east: ROT },
    { ...base, face: 0, w: 9, d: 8, h: 4.4, ground: 'terrazzo', finish: 'fine', tone: { wall: '#2c2620', trim: GOLD, ceiling: '#1e1a16', accent: GOLD },
      decor: { rug: false, downlights: false, walls: { kind: 'walnut', hex: '#4e3220', y1: 2.6, rail: 1.0 }, frieze: frieze(3.6, 0.28),
        floor: { border: BLACK, field: '#c8b898', inset: 0.4, line: GOLD, w: 0.24, medallion: [0, 4, 1.7], ray: '#a87c40', rays: 24, star: 'sunburst' },
        pilasters: { hex: '#3a2a1c', trim: GOLD, w: 0.32, y1: 3.5, points: [['front', -1.5], ['front', 1.5], ['back', -1.5], ['back', 1.5], ['left', 1.4], ['left', 6.6]] },
        sconces: { kind: 'fan', y: 2.5, points: [['front', -4], ['front', 4], ['back', -3.6], ['back', 3.6], ['right', 1.4], ['right', 6.6]] }, lights: [{ at: [0, 4], kind: 'tiers', r: 0.55, tiers: 4, drop: 0.9, k: 1.2 }] },
      stadium: style([sign('left', 4, 3.95, 3.4, 0.5, 'gilt', 'Hall of Champions', 'Won here'), sign('right', 4, 3.0, 2.2, 0.42, 'gilt', 'Rotunda')]) }),
  zoneRow(THIRD, 'Third Base', 'concrete', "A brick passage under the third-base stands, wide enough for a crowd and lit by caged lamps. Doors go up into the seats, and each one says which. The Stands are east. West, a chain with a sign on it hangs unhooked, and past it is Section Nine. A door north goes round the outfield to the bleachers.", {},
    passage([
      sign('right', 2.5, 2.75, 1.9, 0.4, 'gilt', 'The Stands'),
      sign('front', -1, 2.72, 2.4, 0.42, 'enamel', 'Bleachers', 'Round the outfield'),
      sign('left', 2.2, 2.75, 1.9, 0.42, 'enamel', 'Section 9', 'At your own risk', { tint: '#a8201e' }),
    ], { east: 0, west: 1.2, north: -1 }, { door_w: { east: 1.8, west: 1, north: 1.8 }, decor: { doors: [{ wall: 'front', at: -1, w: 1.8, label: 'Bleachers', finish: 'bronze' }] } })),
  zoneRow(FIRST, 'First Base', 'concrete', "A brick passage under the first-base stands, wide enough for a crowd and lit by caged lamps. Doors go up into the seats, and each one says which. The men's room is south and the women's north. Steps go down to the clubhouse, past a sign nobody has obeyed in years. The Stands are west.", {},
    passage([
      sign('left', 2.5, 2.75, 1.9, 0.4, 'gilt', 'The Stands'),
      sign('back', 1.2, 2.72, 1.3, 0.36, 'enamel', 'Gentlemen'),
      sign('front', 1.2, 2.72, 1.3, 0.36, 'enamel', 'Ladies'),
      sign('front', 5.2, 2.5, 2.4, 0.46, 'enamel', 'Clubhouse', 'Players only', { tint: '#1f3a2c' }),
    ], { west: 0, south: 1.2, north: 1.2, down: [3.4, 0.95] }, { door_w: { west: 1.8 } })),
  zoneRow(MENS, "Men's Room", 'tile', "Cream tiles to head height, green ones round the edge. Three urinals and a steel trough, three cubicles along the back, and two basins under a mirror somebody has scratched a score into. The set over the basins is on, so nobody misses anything. First Base is north.", {},
    restroom('#ebe5d4', '#2f5a3c', '#ebe5d4', 2.5, [sign('front', 1.9, 2.72, 1.3, 0.3, 'enamel', 'Way Out')], { face: 0, tone: { wall: '#dcd8cc', trim: '#2f5a3c', ceiling: '#e6e4dc', accent: GOLD }, doors: { north: 1.9 } })),
  zoneRow(WOMENS, "Women's Room", 'tile', "Cream tiles to head height, dark red ones round the edge. Four cubicles along the north wall, two basins under a long mirror, and a set on the wall that carries the game. The hand dryer has been out of order for three seasons and says so. First Base is south.", {},
    restroom('#efe3d8', '#7a2e2e', '#efe3d8', 2.5, [sign('front', 1.9, 2.72, 1.3, 0.3, 'enamel', 'Way Out')], { face: 180, tone: { wall: '#e2d8ce', trim: '#7a2e2e', ceiling: '#eae6de', accent: GOLD }, doors: { south: -1.9 } })),
  zoneRow(CLUBHOUSE, 'Clubhouse', 'concrete', "The home clubhouse, under the first-base stands: green steel lockers round three sides, benches between them, and a smell of liniment and wet leather. Every club in the league has used it, and each one left something behind. The steps go up to First Base. The door north is the dugout.", {},
    { ...base, face: 0, w: 11, d: 7, h: 3.4, ground: 'rubber', tone: { wall: '#c8c2b0', trim: GREEN, ceiling: '#b8b4a8', accent: GOLD }, stair: { at: [4.6, 6.2], climb: 'left', w: 1.2 }, doors: { north: -2 }, door_w: { north: 1.4 },
      decor: { rug: false, downlights: false, walls: { kind: 'tile', hex: '#dcd6c4', y1: 1.6, trim: GREEN }, frieze: { h: 0.14, hex: GREEN, line: '#dcd6c4', y: 2.6 }, strips: strips([-3, 1.6], [2.2, 4.6]) },
      stadium: style([sign('front', -2, 2.55, 1.8, 0.4, 'enamel', 'Dugout'), sign('front', 2.4, 2.9, 3.4, 0.34, 'stencil', 'Touch the Bag. Every Bag.', '', { tint: '#1f3a2c' })]) }),
  zoneRow(DUGOUT, 'Dugout', 'concrete', "The home dugout, on the first-base line. There's a long bench along the back wall, a bat rack, a water cooler, and sunflower shells all over the floor. The field starts at the rail, and on a game night the players stand right in front of you and talk about you. The clubhouse is south.", {},
    { ...base, windowless: false, face: 0, w: 16, d: 4, h: 2.6, ground: 'concrete', tone: { ...CONCRETE, wall: '#3e5a48', ceiling: '#6a6a62' }, door_w: { south: 1.4 },
      decor: { rug: false, downlights: false, strips: strips([-4.5, 4.5], [2.6], { cage: true }) },
      stadium: style([sign('back', 0, 2.33, 1.8, 0.28, 'stencil', 'Clubhouse', '', { tint: '#e8e4d8' }), sign('back', -5.4, 2.1, 2.6, 0.36, 'enamel', 'Players Only', 'This means you', { tint: '#a8201e' })]) }),
];

// ── the exits and their connections ─────────────────────────────────────────────────────────────────
const EXITS = {
  [ROT]: { west: HALL }, [STANDS]: { west: THIRD, east: FIRST }, [NINE]: { east: THIRD }, [BL]: { south: THIRD }, [HALL]: { east: ROT },
  [THIRD]: { east: STANDS, west: NINE, north: BL }, [FIRST]: { west: STANDS, south: MENS, north: WOMENS, down: CLUBHOUSE },
  [MENS]: { north: FIRST }, [WOMENS]: { south: FIRST }, [CLUBHOUSE]: { up: FIRST, north: DUGOUT }, [DUGOUT]: { south: CLUBHOUSE },
};
// the bleachers were off the Stands' north side, which is the field
const DROP = { [STANDS]: ['north'] };
const conn = (id, a, dir, b) => ({ a, b, blocked: false, dir, id: `conn_hf_${id}_${dir}`, lockable: false, one_way: false });
const CONNS = [
  conn('hughsonbl_bleachers', BL, 'south', THIRD), conn('hughson_stands', STANDS, 'west', THIRD), conn('hughson_stands', STANDS, 'east', FIRST),
  conn('hughson_third', THIRD, 'west', NINE), conn('hughson_rotunda', ROT, 'west', HALL), conn('hughson_first', FIRST, 'south', MENS),
  conn('hughson_first', FIRST, 'north', WOMENS), conn('hughson_first', FIRST, 'down', CLUBHOUSE), conn('hughson_clubhouse', CLUBHOUSE, 'north', DUGOUT),
];
const power = (id, name) => ({ capacity_kw: 5000, generator_id: GEN, id, name, source_type: 'junction_box' });
const light = (zone, name, description, lumen, light_type = 'overhead') => ({ description, flags: {}, id: `furn_light_${zone}`, light_type, lumen_output: lumen, name, object_type: 'light', power_draw_kw: 0.02, zone_id: zone });
const LIGHTS = [
  light(HALL, 'the hall lights', 'Brass fans on the walls turned low, and a spot in the lid of the case.', 1900),
  light(THIRD, 'the passage lamps', 'Caged bulkhead lamps down the middle of the ceiling. One of them ticks.', 2200),
  light(FIRST, 'the passage lamps', 'Caged bulkhead lamps down the middle of the ceiling.', 2200),
  light(MENS, "the men's room light", 'Two fluorescent tubes behind a wire guard.', 2200),
  light(WOMENS, "the women's room light", 'Two fluorescent tubes behind a frosted panel.', 2400),
  light(CLUBHOUSE, 'the clubhouse lights', 'Four strip lights over the benches, bright enough to find a cap by.', 2600),
  light(DUGOUT, 'the dugout lamps', 'Two caged lamps on the ceiling, padded round with foam where heads have found them.', 1200),
];

// ── what's in them ─────────────────────────────────────────────────────────────────────────────────
const L = (arche, form, dims, o = {}) => ({ arche, form, ...(dims ? { dims } : {}), ...o });
const at = (u, v, turn = 0, o = {}) => ({ at: [u, v], turn, ...o });
const PLACE = {
  furn_hughson_statue: { look: L('prop', 'bronze', [1.5, 1.4, 3.35], { statue: { beard: true, glasses: true, hat: true }, inscription: ['Sir Charles B. Hughson', 'He would not sell'] }), spot: at(0, 7, 180) },
  furn_hughson_plaque: { look: L('prop', 'plaque', [1.5, 0.05, 1.1], { tag: 'plate', inscription: ['The Charles B. Hughson Coliseum', 'He kept the gates open'] }), spot: at(4.15, 0.04, 180, { y: 1.75 }) },
  furn_hughson_plan: { look: L('prop', 'corkboard', [1.5, 0.05, 1.0]), spot: { wall: 'left', along: 5.6 } },
  // the concourse: the banners stand closer, so there's a door into the seats between each side's four
  furn_hughson_banner_marquee_mastodons: { spot: at(-5.0, 0.06, 180) }, furn_hughson_banner_rustpile_red_sox: { spot: at(-6.35, 0.06, 180) },
  furn_hughson_banner_coldwater_crows: { spot: at(-10.45, 0.06, 180) }, furn_hughson_banner_basin_blue_birds: { spot: at(-11.8, 0.06, 180) },
  furn_hughson_banner_yards_yellowjackets: { spot: at(5.0, 0.06, 180) }, furn_hughson_banner_westside_white_sox: { spot: at(6.35, 0.06, 180) },
  furn_hughson_banner_docks_district_dolphins: { spot: at(10.45, 0.06, 180) }, furn_hughson_banner_boomtown_bombers: { spot: at(11.8, 0.06, 180) },
  furn_hughson_rail_west: { spot: at(8.4, 9.82) },
  furn_hughson_tv_west: { spot: at(-2.5, 9.93, 0, { y: 3.6 }) },
  // the Stands
  furn_hughson_charlesseat: { look: L('seat', 'gridseats', [0.64, 0.62, 0.9], { seat: GREEN }), spot: at(1.9, 1.15) },
  furn_hughson_seats: { look: L('bench', 'gridseats', [6.2, 0.62, 0.9], { seat: GREEN }), spot: at(-4.8, 1.15) },
  furn_hughson_organ: { look: L('prop', 'organ', [1.9, 0.8, 1.35]), spot: at(-8.4, 6.4, 180) },
  furn_hughson_ticket_machine: { look: L('prop', 'packs', [0.86, 0.72, 1.85], { label: 'Tickets' }), spot: at(4.4, 8.6) },
  // Section Nine: the rope along the edge, over the hole itself
  furn_hughson_crater: { look: L('prop', 'ropeline', [9.4, 0.24, 1.0], { label: 'Keep back' }), spot: at(0, 0.42, 180) },
  // the Club
  furn_hughson_bar: { look: L('surface', 'bar', [5.4, 0.8, 1.12]), spot: at(-0.7, 7.55) },
  // the Press Box
  furn_hughson_desk: { look: L('surface', 'commentary', [6.4, 0.85, 1.05]), spot: at(-1.2, 0.62, 180) },
  furn_ob_deck_hughson: { look: L('surface', 'console', [1.6, 0.6, 1.1]), spot: at(-5.9, 3.2, 90) },
  // the Platinum Box
  furn_hughson_platinum_bar: { look: L('surface', 'bar', [4.2, 0.75, 1.12]), spot: at(1.6, 6.9) },
  furn_hughson_platinum_buffet: { look: L('surface', 'servery', [4.6, 0.8, 1.7]), spot: at(1.9, 0.45, 180) },
  furn_hughson_platinum_sofa: { look: L('sofa', 'chesterfield', [2.6, 0.95, 0.78], { dress: 'white' }), spot: at(0.9, 3.9, 90) },
  furn_hughson_platinum_tv: { look: L('screen', 'flat', [3.2, 0.08, 1.8]), spot: at(4.94, 3.9, -90, { y: 1.75 }) },
  furn_hughson_platinum_chairs: { look: L('seat', 'armchair', [0.9, 0.88, 0.95], { fabric: '#f2efe8' }), spot: at(-1.75, 1.15) },
  furn_hughson_platinum_smokes: { look: L('small', 'smoketable'), spot: at(0, 1.1) },
  // the bleachers
  furn_hughsonbl_benches: { look: L('bench', 'bench', [6.6, 0.5, 0.5]), spot: at(-5.4, 1.5) },
  furn_hughsonbl_scoreboard: { look: L('prop', 'scoreboard', [6.2, 0.3, 4.4]), spot: at(-6.2, 7.7) },
};
const RETEXT = {
  furn_hughson_statue: { description: 'A bronze of Sir Charles B. Hughson on a granite plinth, hat in one hand and the other up in a wave to whoever comes through the gates. The toes of his shoes are rubbed bright gold by people touching them for luck on the way in.' },
  furn_hughson_plan: { description: 'A board with a plan of the park pinned to it, every section numbered. Section nine is crossed out in red, and somebody has drawn a small circle beside it.' },
  furn_hughson_crater: { name: 'the crater', description: 'A round hole in the stands three rows across, its edges ragged concrete and bent rebar, with a rope tied across on this side. Rainwater stands in the bottom of it with a seat cushion floating in it.' },
  furn_hughson_ticket_machine: { description: "A green enamel kiosk behind the seats, the Coliseum crest on its hood. Its screen shows the park from above with every section priced. A handwritten card taped beside it says it's quicker than the window." },
};

const row = (id, zone_id, name, object_type, description, flags) => ({ description, flags, hp: null, hp_max: null, id: `furn_hughson_${id}`, light_type: null, lumen_output: null, name, object_type, power_draw_kw: null, price: 0, zone_id });
const seatDoor = (id, zone, spot, label, sections, words) => row(id, zone, `the ${label.toLowerCase()} door`, 'decoration',
  `A concrete opening onto a short flight of steps, lit at the top where the park is. A sign over it says ${label.toUpperCase()}. An usher checks stubs at the bottom step, and sells you one if you haven't got one.`,
  { aliases: [`${label.toLowerCase()} door`, label.toLowerCase(), ...words], interactions: ['buyticket'], seat_door: { stands: STANDS, sections }, look: L('prop', 'seatdoor', [2.0, 1.4, 2.8], { label }), spot });
const ticketWindow = (id, zone, name, label, description, spot, words = []) => row(id, zone, name, 'fixture', description,
  { aliases: ['ticket window', 'window', 'tickets', 'slot', 'grille', ...words], interactions: ['buyticket'], ticket_window: { stands: STANDS }, look: L('surface', 'boxoffice', [2.2, 0.8, 2.5], { label }), spot });
const venueSet = (id, zone, name, description, words, spot) => ({ ...row(id, zone, name, 'tv', description, {
  aliases: ['tv', 'television', 'set', 'screen', ...words], tv: true, tv_public: true, broadcast_receiver: true, broadcast_device_type: 'tv',
  channel_default: 7, tuned_channel: 7, tv_dial_freq: 7, interactions: ['watch'], look: L('screen', 'flat'), spot }), power_draw_kw: 0.1 });
const seats = (id, name, description, u, v, words = []) => row(id, STANDS, name, 'furniture', description,
  { aliases: ['seat', 'seats', 'row', ...words], interactions: ['sit'], look: L('bench', 'gridseats', [6.2, 0.62, 0.9], { seat: GREEN }), spot: at(u, v) });
const turnstile = (id, zone, spot) => row(id, zone, 'a turnstile', 'furniture', 'A waist-high steel turnstile with three arms, worn to bright metal where hips have pushed it. The arms turn either way.',
  { aliases: ['turnstile', 'turnstiles', 'arms'], look: L('prop', 'turnstile', [0.34, 0.95, 1.02]), spot });
const NUM = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'];
const NEW = [
  // the Trophy Hall
  row('cup_case', HALL, 'the cup case', 'decoration', 'The Deadball cup in a glass case on a stone plinth, lit from the lid: a deep gold bowl on a stepped foot, a ring handle either side. The clubs play for it every month, and it comes back here between owners.',
    { aliases: ['cup', 'case', 'trophy', 'plinth', 'glass case'], look: L('prop', 'trophy', [1.1, 1.1, 2.2], { cup: 'baseball', label: 'The Deadball Cup' }), spot: at(0, 4) }),
  row('champions', HALL, 'the champions board', 'decoration', "A deep frame on the wall in black and gold, lit when there's a champion to show: the club's crest and colours, and the season they won it.",
    { aliases: ['board', 'champions board', 'champions', 'crest', 'frame'], champion_display: 'baseball', look: L('prop', 'champion', [1.8, 0.16, 2.2]), spot: at(-4.4, 4, 90) }),
  row('hall_photo', HALL, 'the Blue Birds photograph', 'decoration', 'The Blue Birds, the first season the park was open, in two rows with their arms folded. Sir Charles is at the end of the back row in a coat and a club cap. He is the only one smiling.',
    { aliases: ['photograph', 'photo', 'blue birds', 'team photo', 'picture'], club_banner: { club: 'Basin Blue Birds', sport: 'baseball' }, look: L('prop', 'teamphoto', [1.5, 0.05, 1.15]), spot: { wall: 'front', along: -2.75 } }),
  row('hall_letters', HALL, 'the three envelopes', 'decoration', 'Three envelopes from Halcyon Fields Estates behind one sheet of glass, each slit open along the top. The card under them reads: "Three cheques, returned with thanks and two tickets each."',
    { aliases: ['envelopes', 'envelope', 'letters', 'cheques', 'frame', 'card'], examine_detail: 'Somebody has pencilled on the mount, small: they used the tickets.', look: L('prop', 'plaque', [1.5, 0.05, 0.9], { inscription: ['Three cheques returned', 'With two tickets each'] }), spot: at(2.75, 0.04, 180, { y: 1.75 }) }),
  row('hall_case', HALL, 'the display case', 'decoration', "A tall glass cabinet of things from the park's first years: a ball gone brown, a split bat, a brass gate key and a scorecard filled in with a very neat hand.",
    { aliases: ['cabinet', 'display', 'ball', 'bat', 'key', 'scorecard'], look: L('cabinet', 'vitrine', [2.0, 0.4, 2.0]), spot: at(0, 7.7) }),
  row('hall_bench', HALL, 'the leather bench', 'furniture', 'A long buttoned leather bench facing the case, for people who need a minute.', { aliases: ['bench', 'seat'], interactions: ['sit'], look: L('sofa', 'chesterfield', [2.1, 0.85, 0.72], { dress: 'tan' }), spot: at(2.9, 6.4, -45) }),

  // the concourse's two doors into the seats
  seatDoor('door_field', CON, at(-8.4, 0.72, 180), 'Field Level', ['diamond', 'plate'], ['field door', 'diamond club door']),
  seatDoor('door_upper', CON, at(8.4, 0.72, 180), 'Upper Deck', ['upper', 'upperfirst', 'upperthird'], ['upper door', 'deck door']),

  // the Stands
  row('stands_rail', STANDS, 'the rail', 'decoration', 'A glass rail along the front of the terrace, with a bronze handrail along the top worn bright where people lean on it. Below it the rows go down to the backstop.',
    { aliases: ['rail', 'glass', 'handrail', 'railing', 'edge'], interactions: ['lean'], look: L('prop', 'balustrade', [21.6, 0.1, 1.0]), spot: at(0, 0.08) }),
  seats('seats_front_first', 'the front row', "The first-base half of the front row, from the seat next to Sir Charles's out to the wall. People leave the one beside his empty unless he asks.", 5.5, 1.15, ['front row']),
  seats('seats_mid_third', 'the middle row', 'The second row, on the third-base side. The arms are cast iron, and one has a cup holder made from a tin can.', -4.8, 2.6, ['middle row', 'second row']),
  seats('seats_mid_first', 'the scorers\' row', 'The second row, on the first-base side. The regulars who keep score sit here, and there are pencil stubs under the seats.', 5.2, 2.6, ["scorers' row", 'scorers row']),
  seats('seats_back_third', 'the back row', 'The third row back, under the lip of the club level. It stays dry whatever the roof is doing.', -4.8, 4.05, ['back row', 'third row']),
  seats('seats_back_first', 'the row by the aisle', 'The third row back, nearest the way out. Whoever has to be up early sits here.', 5.2, 4.05, ['aisle row']),
  row('stands_bin', STANDS, 'the program stand', 'decoration', 'A wooden stand of programs with a slot for money in the top. The programs are for the whole season and the season has moved on, but the pictures are good.', { aliases: ['programs', 'program', 'programme', 'stand'], look: L('surface', 'desk', [1.1, 0.55, 0.95]), spot: at(-4.4, 8.6) }),

  // third base
  seatDoor('door_third', THIRD, at(4.7, 4.28), 'Third Base', ['third'], ['third-base door', 'third base box']),
  seatDoor('door_third_upper', THIRD, at(-1.0, 4.28), 'Upper Deck', ['upperthird'], ['upper door']),
  seatDoor('door_left', THIRD, at(-4.9, 4.28), 'Left Field', ['leftline', 'bleachers'], ['left-field door', 'left line door']),
  venueSet('tv_third', THIRD, 'the set by the seats', 'A television in a steel cage between two of the doors, for anybody caught in the passage when something happens. It carries the game.', ['passage set'], at(4.4, 0.07, 180, { y: 2.4 })),

  // first base
  seatDoor('door_first', FIRST, at(-4.8, 4.28), 'First Base', ['first'], ['first-base door', 'first base box']),
  seatDoor('door_right', FIRST, at(4.7, 4.28), 'Right Field', ['rightline', 'rightbleachers'], ['right-field door', 'right line door']),
  seatDoor('door_first_upper', FIRST, at(-3.4, 0.72, 180), 'Upper Deck', ['upperfirst'], ['upper door']),
  venueSet('tv_first', FIRST, 'the set at the end', 'A television in a steel cage on the end wall, where the queue for the restrooms can see it. It carries the game.', ['queue set', 'end set'], at(6.93, 3.4, -90, { y: 2.4 })),

  // the restrooms, a set in each
  ...[-2.35, -1.35, -0.35].map((u, i) => row(`mens_urinal_${NUM[i]}`, MENS, 'a urinal', 'toilet', 'A porcelain urinal with a chrome flush pipe and a marble panel either side. There is a painted fly in it, to aim at.', { aliases: ['urinal', 'urinals'], look: L('urinal', 'urinal'), spot: at(u, 0.2, 180) })),
  row('mens_trough', MENS, 'the trough', 'toilet', 'A steel trough along the wall under a tiled splashback, for the seventh-inning stretch.', { aliases: ['trough', 'urinal'], look: L('urinal', 'urinaltrough'), spot: at(-2.78, 3.1, 90) }),
  ...[-2.45, -1.45, -0.45].map((u, i) => row(`mens_stall_${NUM[i]}`, MENS, 'a cubicle', 'toilet', 'A cubicle with a green door. Somebody has kept a whole box score on the inside of it, in biro.', { aliases: ['cubicle', 'stall', 'toilet'], look: L('stall', 'cubicle'), spot: at(u, 6.22) })),
  ...[2.6, 3.8].map((v, i) => row(`mens_basin_${NUM[i]}`, MENS, 'a basin', 'sink', 'A basin with two taps, both of them cold.', { aliases: ['basin', 'sink', 'tap'], water_source: true, look: L('sink', 'basin'), spot: at(2.68, v, -90) })),
  venueSet('tv_mens', MENS, 'the set over the basins', "A small television bolted high on the wall and turned toward the urinals. The cage over it is dented at about the height of a thrown shoe.", ['basin set'], at(2.93, 5.2, -90, { y: 2.1 })),
  ...[-2.45, -1.45, -0.45, 0.55].map((u, i) => row(`womens_stall_${NUM[i]}`, WOMENS, 'a cubicle', 'toilet', 'A cubicle with a dark red door, a hook on the back of it and a shelf for a drink.', { aliases: ['cubicle', 'stall', 'toilet'], look: L('stall', 'cubicle'), spot: at(u, 0.78, 180) })),
  ...[3.4, 4.6].map((v, i) => row(`womens_basin_${NUM[i]}`, WOMENS, 'a basin', 'sink', 'A basin under the long mirror, a dish of soap beside it.', { aliases: ['basin', 'sink', 'tap'], water_source: true, look: L('sink', 'basin'), spot: at(-2.68, v, 90) })),
  venueSet('tv_womens', WOMENS, 'the set by the mirror', 'A small television on a bracket where the queue can see it. Somebody has put a Blue Birds sticker over the maker\'s name.', ['mirror set'], at(2.93, 3.4, -90, { y: 2.0 })),

  // the clubhouse and the dugout
  ...[[-5.2, 1.5, 90], [-5.2, 3.6, 90], [-5.2, 5.7, 90], [1.2, 0.3, 180], [3.4, 0.3, 180]].map(([u, v, turn], i) => row(`lockers_${NUM[i]}`, CLUBHOUSE, 'a run of lockers', 'furniture', 'Tall green steel lockers with the numbers stencilled on and off again as the clubs came through. A pair of cleats hangs off one handle by the laces.', { aliases: ['locker', 'lockers', 'cleats'], look: L('store', 'locker', [1.9, 0.55, 2.0]), spot: at(u, v, turn) })),
  row('clubhouse_bench_one', CLUBHOUSE, 'the long bench', 'furniture', 'A plank bench down the middle of the room, polished by eight clubs\' worth of trousers.', { aliases: ['bench', 'benches', 'seat'], interactions: ['sit'], look: L('bench', 'bench', [3.2, 0.5, 0.5]), spot: at(-2.4, 3.6, 90) }),
  row('clubhouse_bench_two', CLUBHOUSE, 'the short bench', 'furniture', 'A plank bench in front of the lockers. A roll of tape and a deck of cards have been left on the end of it.', { aliases: ['bench', 'tape', 'cards'], interactions: ['sit'], look: L('bench', 'bench', [2.6, 0.5, 0.5]), spot: at(2.3, 2.3) }),
  row('clubhouse_board', CLUBHOUSE, 'the scouting board', 'decoration', 'A corkboard of faces, clippings and arrows. Every pitcher in the league is on it, with what he throws when he\'s tired.', { aliases: ['board', 'corkboard', 'scouting', 'clippings'], look: L('prop', 'corkboard', [1.8, 0.05, 1.1]), spot: { wall: 'right', along: 3.0 } }),
  venueSet('tv_clubhouse', CLUBHOUSE, 'the clubhouse set', 'A television on a bracket in the corner, for whoever has been taken out of the game to watch the rest of it.', ['corner set'], at(5.43, 4.9, -90, { y: 2.3 })),
  ...[[-4.4, 'one'], [4.4, 'two']].map(([u, n]) => row(`dugout_bench_${n}`, DUGOUT, n === 'one' ? 'the dugout bench' : 'the far end of the bench', 'furniture', n === 'one' ? 'A long wooden bench against the back wall, its edge chewed by cleats. A glove has been left on it with somebody\'s name inked out.' : 'The far end of the bench, where the pitcher sits by himself and nobody talks to him.', { aliases: ['bench', 'seat', ...(n === 'one' ? ['glove'] : ['far end'])], interactions: ['sit'], look: L('bench', 'bench', [6.2, 0.5, 0.85]), spot: at(u, 3.66) })),
  row('dugout_bats', DUGOUT, 'the bat rack', 'decoration', 'A timber rack with a bat in nearly every slot, knob up, a shelf of helmets over them and a bucket of balls at the end. One slot is empty and has a strip of tape across it.', { aliases: ['bats', 'bat', 'rack', 'helmets', 'helmet', 'bucket', 'balls'], look: L('prop', 'batrack', [2.3, 0.42, 1.5]), spot: at(-7.72, 1.7, 90) }),
  row('dugout_cooler', DUGOUT, 'the water cooler', 'decoration', 'An orange drum of water on a stand, with a stack of paper cups beside it. It has been kicked on every side, and it has been knocked right over at least once this season.', { aliases: ['cooler', 'water', 'cups', 'drum'], water_source: true, look: L('prop', 'cooler', [0.5, 0.5, 1.2]), spot: at(7.6, 1.6, -90) }),
  row('dugout_rail', DUGOUT, 'the dugout rail', 'decoration', 'A padded rail along the front, at the height of a folded arm. Past it is the grass.', { aliases: ['rail', 'padding', 'railing'], interactions: ['lean'], look: L('surface', 'rail', [15.4, 0.14, 1.02]), spot: at(0, 0.14, 0) }),

  // Section Nine's seats either side of the hole
  row('nine_seats_a', NINE, 'the numbered seats', 'furniture', 'What is left of a row, still bolted down and still numbered. 9-1 to 9-5 are here. 9-6 is not.', { aliases: ['seat', 'seats', 'row', 'numbers'], interactions: ['sit'], look: L('bench', 'gridseats', [3.1, 0.62, 0.9], { seat: '#4a5c48' }), spot: at(-3.1, 2.2) }),
  row('nine_seats_b', NINE, 'the seats across the gap', 'furniture', 'Five more seats, numbered on from where the hole leaves off. One of the backs is bent the way the blast went.', { aliases: ['seat', 'seats', 'row', 'gap'], interactions: ['sit'], look: L('bench', 'gridseats', [3.1, 0.62, 0.9], { seat: '#4a5c48' }), spot: at(2.6, 2.2) }),

  // the Club
  row('club_stools', CLUB, 'the bar stools', 'furniture', 'A line of stools along the brass rail, the leather gone soft. They turn, so you can look at the bottles or the game.', { aliases: ['stool', 'stools', 'bar stools'], interactions: ['sit'], look: L('seat', 'stools', [5.2, 0.45, 0.76]), spot: at(-0.7, 6.55) }),
  ...[[-6.1, 'one', 'the west chesterfield', 'A deep green leather chesterfield turned to the glass. The buttons on the left arm have been twisted off, one a season.'], [1.2, 'two', 'the middle chesterfield', 'A deep green leather chesterfield square behind home plate, with the best view in the park that has a cushion on it.']].map(([u, n, name, d]) =>
    row(`club_sofa_${n}`, CLUB, name, 'furniture', d, { aliases: ['chesterfield', 'sofa', 'couch'], interactions: ['sit', 'lie'], look: L('sofa', 'chesterfield', [2.3, 0.92, 0.76], { dress: 'green' }), spot: at(u, 2.2) })),
  ...[[-3.6, 'one'], [-1.7, 'two'], [3.8, 'three'], [5.7, 'four']].map(([u, n]) => row(`club_chair_${n}`, CLUB, 'a wing chair', 'furniture', 'A high-backed wing chair in worn gold velvet, turned to the glass, with a brass ashtray let into one arm.', { aliases: ['chair', 'wing chair', 'armchair', 'ashtray'], interactions: ['sit'], look: L('seat', 'wingback', [0.86, 0.86, 1.15], { dress: 'gold' }), spot: at(u, 2.1) })),
  ...[[-2.65, 'one'], [4.75, 'two']].map(([u, n]) => row(`club_table_${n}`, CLUB, 'a cocktail table', 'furniture', 'A low glass table on a brass frame, a scorecard and a pencil on it for anybody who wants to keep up.', { aliases: ['table', 'cocktail table', 'scorecard', 'pencil'], look: L('table', 'cocktail', [0.9, 0.55, 0.45]), spot: at(u, 1.2) })),
  venueSet('tv_club_west', CLUB, 'the set on the west wall', 'A television in a walnut surround. The game is out of the window as well, but the window doesn\'t do replays.', ['west set'], at(-8.43, 3.4, 90, { y: 2.05 })),
  venueSet('tv_club_bar', CLUB, 'the set by the stairs', 'A television in a walnut surround at the end of the bar, turned so the barman can see it too.', ['stairs set', 'bar set'], at(-5.6, 8.93, 0, { y: 2.1 })),

  // the Press Box
  ...[[-3.33, 'one', "Vega's chair", 'A swivel chair with a cushion tied to the seat and VEGA stencilled on the back.', ['vega', 'cushion']], [-1.2, 'two', 'the colour chair', 'A swivel chair at the middle place, its arms worn to the metal. Whoever does the colour sits here.', ['colour']], [0.93, 'three', "the scorer's chair", 'A swivel chair at the end place, wound up as high as it goes, with a coat over the back.', ['scorer', 'coat']]].map(([u, n, name, d, w]) =>
    row(`press_chair_${n}`, PRESS, name, 'furniture', d, { aliases: ['chair', 'seat', ...w], interactions: ['sit'], look: L('seat', 'office'), spot: at(u, 1.55) })),
  row('press_organ', PRESS, "the ballpark's organ", 'furniture', "The electric organ everybody hears, a walnut console with two rows of keys on a rubber mat. It's wired to the light towers. A lamp is clipped over the music desk, and there's one sheet on it.",
    { aliases: ['organ', 'press box organ', 'keys', 'console', 'sheet'], instrument: 'organ', interactions: ['examine', 'play'], look: L('prop', 'organ', [1.9, 0.8, 1.35]), spot: at(5.1, 1.0, 180) }),
  venueSet('tv_press_west', PRESS, 'the west monitor', "KSAB's monitor: a flat screen on the west wall showing the broadcast as it goes out, a few seconds behind the glass.", ['monitor', 'west monitor'], at(-6.43, 1.4, 90, { y: 1.95 })),
  venueSet('tv_press_east', PRESS, 'the east monitor', 'A second monitor, the same picture as the other one, with a strip of tape across the bottom asking you not to touch it.', ['monitor', 'east monitor'], at(6.43, 3.0, -90, { y: 1.95 })),

  // the box's own chairs, in two rows of four
  row('platinum_table', LOUNGE, 'a glass table', 'furniture', 'A low glass table in front of the sofa, a fan of old programmes on it and an ice bucket sweating onto the glass.', { aliases: ['table', 'programmes', 'ice bucket'], look: L('table', 'cocktail', [1.0, 0.6, 0.42]), spot: at(2.35, 3.9, 90) }),
  ...[[2.35, 2.2, 180, 'one'], [2.35, 5.4, 0, 'two']].map(([u, v, t, n]) => row(`lounge_chair_${n}`, LOUNGE, 'a cream armchair', 'furniture', 'A cream armchair, turned half to the television and half to whoever is buying.', { aliases: ['chair', 'armchair', 'seat'], interactions: ['sit'], look: L('seat', 'armchair', [0.9, 0.88, 0.95], { fabric: '#f2efe8' }), spot: at(u, v, t) })),
  ...[[-3.5, 1.15], [1.75, 1.15], [3.5, 1.15], [-3.5, 2.75], [-1.75, 2.75], [1.75, 2.75], [3.5, 2.75]].map(([u, v], i) => row(`box_chair_${NUM[i]}`, BOX, 'an armchair', 'furniture', 'A cream armchair with a cup holder in the arm and a brass number on its back. Sit in it and the game is in front of you.', { aliases: ['chair', 'armchair', 'seat'], interactions: ['sit'], stands_section: 'platinum', look: L('seat', 'armchair', [0.9, 0.88, 0.95], { fabric: '#f2efe8' }), spot: at(u, v) })),

  // the bleachers
  ...[[1.6, 1.5, 'b'], [-5.4, 2.8, 'c'], [1.6, 2.8, 'd'], [-5.4, 4.1, 'e'], [1.6, 4.1, 'f']].map(([u, v, n]) => row(`bleacher_bench_${n}`, BL, 'a plank bench', 'furniture', 'A plank bench on a steel frame, silver with weather and carved with the initials of about four generations.', { aliases: ['bench', 'benches', 'plank', 'initials'], interactions: ['sit', 'lie'], look: L('bench', 'bench', [6.6, 0.5, 0.5]), spot: at(u, v) })),
  row('bleacher_rail', BL, 'the wall rail', 'decoration', 'A steel rail along the front of the tier over the outfield wall. The paint is gone from it wherever a glove could reach.', { aliases: ['rail', 'railing', 'edge', 'wall'], interactions: ['lean'], look: L('prop', 'balustrade', [17, 0.1, 1.0]), spot: at(-1.3, 0.08) }),

  // the two bleacher gates
  ticketWindow('gatec_window', GC, 'the ticket window', 'Tickets', 'A window in a bronze frame with a grille over the glass and a slot under it. It was shut for years, and then it opened one game night with the light on. Nobody has been seen behind it.', at(-2.1, 0.42, 180)),
  turnstile('gatec_turnstile_one', GC, at(1.6, 2.2, -90)), turnstile('gatec_turnstile_two', GC, at(1.6, 3.8, -90)),
  row('gatec_hooks', GC, 'the coat hooks', 'decoration', 'A long brass rail of coat hooks, numbered to forty. One child\'s glove hangs on number nine.', { aliases: ['hooks', 'hook', 'coat hooks', 'glove'], look: L('prop', 'towelrail', [2.4, 0.16, 1.3]), spot: at(1.6, 5.88) }),
  ticketWindow('gated_window', GD, 'the ticket window', 'Tickets', 'A window in a bronze frame with a grille over the glass and a slot under it. A card propped inside says BLEACHERS ₵6, and under it, "exact money, please".', at(2.1, 0.42, 180)),
  turnstile('gated_turnstile_one', GD, at(-1.6, 2.2, 90)), turnstile('gated_turnstile_two', GD, at(-1.6, 3.8, 90)),
  row('gated_bench', GD, 'the bench', 'furniture', 'A slatted bench with iron ends, under the fixture list. People wait here for people who are late.', { aliases: ['bench', 'seat'], interactions: ['sit'], look: L('bench', 'bench', [2.4, 0.55, 0.85]), spot: at(0.4, 5.62) }),
  row('gated_fixtures', GD, 'the fixture list', 'decoration', 'A fixture list under glass, so faded that every game on it is between the same two clubs.', { aliases: ['fixtures', 'fixture list', 'list'], look: L('prop', 'corkboard', [1.6, 0.05, 1.0]), spot: { wall: 'back', along: 0.4 } }),
];
// Gilbert Haskins plays the one in the press box
const NPC_FLAGS = { npc_hughson_organist: { post: 'furn_hughson_press_organ', post_gap: 0.35 } };

// ── the zones as they'll be written ────────────────────────────────────────────────────────────────
const zones = new Map();
for (const [id, room] of Object.entries(ROOM)) { const z = read(`${ZONES}${id}.json`); z.flags = { ...z.flags, room }; if (room.rink !== undefined || [STANDS, CLUB, PRESS, BOX].includes(id)) delete z.flags.window; zones.set(id, z); }
for (const z of NEWZ) zones.set(z.id, z);
// the bleachers and the gates are buildings of their own, joined to this one by a door you walk through
{
  const z = read(`${ZONES}${BL}.json`);
  delete z.flags.window;
  z.flags.room = { ...base, windowless: false, face: 180, w: 20, d: 8, h: 5.2, ground: 'boards', tone: { ...CONCRETE, wall: '#b4ac9a', ceiling: '#7a766c' }, doors: { south: -8.7 }, door_w: { south: 1.4, east: 2.2, west: 2.2 },
    street_door: { kind: 'swing', w: 2.4, trim: '#5a4430', glass: '#8a9aa0' },
    decor: { rug: false, downlights: false, walls: brick(1.4), strips: strips([-6, 0, 6], [3, 6.4]),
      doors: [{ wall: 'left', at: 4, w: 2.2, label: 'Gate C', finish: 'bronze' }, { wall: 'right', at: 4, w: 2.2, label: 'Gate D', finish: 'bronze' }, { wall: 'front', at: 8.7, w: 1.4, label: 'Third Base', finish: 'bronze' }] },
    stadium: style([
      sign('left', 4, 2.75, 2.2, 0.4, 'gilt', 'Gate C', 'East Gardens'), sign('right', 4, 2.75, 2.2, 0.4, 'gilt', 'Gate D', 'West Gardens'),
      sign('front', 8.7, 2.75, 1.9, 0.4, 'enamel', 'To the Stands', 'Third-base side'),
      sign('back', 5.4, 3.4, 4.6, 0.6, 'stencil', 'Left-Field Bleachers', 'No ball in play is a souvenir', { tint: '#3a2c1e' }),
    ]) };
  zones.set(BL, z);
  for (const [id, wall] of [[GC, 'left'], [GD, 'right']]) {
    const g = read(`${ZONES}${id}.json`), R = g.flags.room;
    R.windowless = true; R.rug = false;
    R.decor = { ...R.decor, rug: false, doors: [{ wall, at: 3, w: 2.2, label: 'Bleachers', finish: 'bronze' }], sconces: { ...R.decor.sconces, points: wall === 'left' ? [['front', 0.9], ['front', 3.4], ['back', -2.6]] : [['front', -0.9], ['front', -3.4], ['back', -2.6], ['back', 3.2]] } };
    R.stadium = style([sign(wall, 3, 2.85, 2.8, 0.5, 'gilt', 'To the Bleachers', 'Up the ramp'), sign('back', wall === 'left' ? -2 : -2, 3.0, 1.6, 0.4, 'gilt', wall === 'left' ? 'Gate C' : 'Gate D')]);
    zones.set(id, g);
  }
}
for (const [id, z] of zones) {
  if (TEXT[id]) z.description = TEXT[id];
  if (EXITS[id]) z.exits = { ...z.exits, ...EXITS[id] };
  for (const k of DROP[id] || []) delete z.exits[k];
}

// ── the stairs: each upper room's `down` is at the top of the flight from the one below ───────────────────
// `v` is where that lands in the upper room, back from its own front wall, so it says how far the rooms are set back
const downAt = (lower, upper, v, u = null) => {
  const room = zones.get(lower).flags.room, head = flightOf(room.stair, room.h).head, up = zones.get(upper).flags.room;
  up.doors = { ...(up.doors || {}), down: [u ?? +head[0].toFixed(3), v] };
};
downAt(CON, CLUB, 6.6);
downAt(CLUB, PRESS, 5.9);

// ── the plan, and the park in it ───────────────────────────────────────────────────────────────────
const files = fs.readdirSync(ZONES).filter((f) => f.endsWith('.json')).map((f) => read(`${ZONES}${f}`));
const planOf = (map) => {
  const own = files.filter((z) => (z.map_id === map || z.id === FACADE) && !zones.has(z.id)), all = [...own, ...[...zones.values()].filter((z) => z.map_id === map)];
  const far = files.filter((z) => !zones.has(z.id) && !own.includes(z)), byId = new Map([...far, ...zones.values(), ...own].map((z) => [z.id, z]));
  const specOf = (z) => zoneSpecOf(byId, z), graph = buildingGraph({ zones: [...byId.values()], maps: [read(`content/maps/${map}.json`)], specOf }).get(map);
  return { plan: buildingLayout(graph, { zones: byId, specOf }), all };
};
const { plan } = planOf(MAP);
const R = (id) => { const r = plan.rooms[id]; if (!r) throw new Error(`${id} is not on the plan`); return r; };
const spec = (id) => zones.get(id).flags.room;
const front = (id, y0, y1, o = {}) => ({ wall: 'front', a: o.a ?? -(spec(id).w / 2 - 0.12), b: o.b ?? spec(id).w / 2 - 0.12, y0, y1: y1 ?? spec(id).h - 0.05, ...(o.glass ? { glass: true } : {}) });
// The lower bowl's rows (diamond/geo.js): 24 of them, 2.7 ft deep and 1.3 ft up each, the first 44 ft back and 4.5 ft up
const ROW = 10, ROW_FRONT = 44 + 2.7 * ROW, ROW_Y = 4.5 + 1.3 * ROW;
const S0 = R(STANDS);
const stacked = (id) => ({ sport: 'baseball', at: [+((R(id).at[0] - S0.at[0]) * FT).toFixed(2), +(-ROW_FRONT + (R(id).at[1] - S0.at[1]) * FT).toFixed(2)], look: 0, ice: +(ROW_Y / FT + R(id).floor - S0.floor).toFixed(3) });
const RINK = {
  [STANDS]: { ...stacked(STANDS), open: [front(STANDS, 0)] },
  // half a metre in front of where it stacks up, or the wall behind the lower bowl's last row stands in front of its glass
  // (ballpark-smoke's sight lines)
  [CLUB]: { ...stacked(CLUB), at: [0, -108.4], open: [front(CLUB, 0.35, 3.12, { glass: true })] },
  [PRESS]: { ...stacked(PRESS), open: [front(PRESS, 0.85, 2.66, { glass: true })] },
  [BOX]: { sport: 'baseball', at: [138.59, 16.97], look: 315, ice: 11.73, open: [front(BOX, 0.02, 2.92, { glass: true })] },
  [NINE]: { sport: 'baseball', at: [-187.4, 60.1], look: 45, ice: 8.11, open: [front(NINE, 0)] },
  [DUGOUT]: { sport: 'baseball', at: [105.0, 33.6], look: 315, ice: 0, open: [front(DUGOUT, 0, 2.4)] },
  [BL]: { sport: 'baseball', at: [-166.1, 355.8], look: 155, ice: 7.13, open: [front(BL, 0, null, { b: 7.4 })] },
};
for (const [id, rink] of Object.entries(RINK)) spec(id).rink = rink;
// the plans again with the openings in, and they must be clean: no room on another, every flight in its rooms
for (const m of [MAP, 'map_int_hughsonbl', 'map_int_hughsongc', 'map_int_hughsongd']) {
  const { plan: p } = planOf(m);
  if (p.problems.length) throw new Error(`${m} has problems: ${JSON.stringify(p.problems)}`);
  const want = [...zones.values()].filter((z) => z.map_id === m && !p.rooms[z.id]).map((z) => z.id);
  if (want.length) throw new Error(`${m}: not on the plan: ${want.join(', ')}`);
}

// ── write ──────────────────────────────────────────────────────────────────────────────────────────
let wrote = 0;
const save = (file, data) => {
  const text = canonicalJson(data);
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') === text) return;
  fs.writeFileSync(file, text, 'utf8'); wrote++;
};
for (const z of zones.values()) {
  if (z.description.length > 600) throw new Error(`${z.id}: description is ${z.description.length} characters`);
  save(`${ZONES}${z.id}.json`, z);
}
for (const z of NEWZ) save(`${POWER}${z.id}.json`, power(z.id, z.name));
for (const c of CONNS) save(`${CONN}${c.id}.json`, c);
for (const l of LIGHTS) save(`${FURN}${l.id}.json`, l);
for (const id of new Set([...Object.keys(PLACE), ...Object.keys(RETEXT)])) {
  const r = read(`${FURN}${id}.json`), { look, spot } = PLACE[id] || {}, { flags, ...rest } = RETEXT[id] || {};
  r.flags = { ...(r.flags || {}), ...(look ? { look } : {}), ...(spot ? { spot } : {}), ...(flags || {}) };
  Object.assign(r, rest);
  save(`${FURN}${id}.json`, r);
}
for (const r of NEW) {
  if (r.description.length > 300) throw new Error(`${r.id}: description is ${r.description.length} characters`);
  save(`${FURN}${r.id}.json`, r);
}
for (const [id, flags] of Object.entries(NPC_FLAGS)) { const n = read(`${NPCS}${id}.json`); n.flags = { ...n.flags, ...flags }; save(`${NPCS}${id}.json`, n); }
// THE PARK'S OTHER 24 TILES SAY WHOSE THEY ARE (`flags.part_of`, docs/proposals/multi-tile-buildings.md), so the storey
// you're on is cut out of the whole building and not only the rotunda's tile: its deck stood across every other floor.
const MAIN_TILE = 'zone_ballpark_896_920', PARK = 'Charles B. Hughson Coliseum';
let parts = 0;
for (const f of fs.readdirSync(ZONES)) {
  if (!f.startsWith('zone_ballpark_')) continue;
  const z = read(ZONES + f);
  if (z.id === MAIN_TILE || z.map_id !== 'map_world' || z.flags?.building_name !== PARK) continue;
  parts++;
  if (z.flags.part_of !== MAIN_TILE) { z.flags.part_of = MAIN_TILE; save(ZONES + f, z); }
}
if (parts !== 24) throw new Error(`the park is ${parts + 1} tiles, not 25`);
console.log(`${wrote} files written`);
for (const [id, k] of Object.entries(RINK)) console.log(id.padEnd(28), `at ${k.at.join(', ')} ft, look ${k.look}, ${(k.ice * FT).toFixed(1)} ft up`);
void TIX;
