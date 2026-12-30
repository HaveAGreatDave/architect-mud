// THE ROOM STAGE'S LAYOUT: one room, described once, for every 3-D interior you walk round in first
// person (docs/proposals/room-stage.md). Pure: no DOM, no GL, so the server stamps a placed piece's
// spot with the same rules the client lays the room out by, and a gate runs it in Node.
//
// A room is a SPEC and its PIECES.
//
//   spec    { w, d, h, unit, at, face, floor, door, window, windows, finish, annex }. `unit` is 'm'
//           (a flat, the default) or 'ft' (the Platinum Box suite, in the ballpark's feet). `at` is
//           the middle of the front wall on the ground in the host's own frame and `face` the way the
//           front wall looks (degrees from +z toward +x); a standalone room leaves both out and sits
//           at the origin. `door` is [u0, u1] along the back wall; `window` is [u0, u1, y0, y1] in
//           the front wall, and `windows` every pane in the room, each { wall, a, b, y0, y1, kind },
//           with `kind` 'sash' (a timber window) or 'curtain' (floor-to-ceiling glass on a black
//           frame). `annex` is an en-suite behind the back wall (annexFrame). `plan` is the studio
//           the floor is divided into (studioPlan). `balcony` is { door: [u0, u1], u: [u0, u1], d }:
//           the door in the front wall and the deck past it, which is in front of v = 0. With `wrap`
//           the deck runs right round the building, and `wrap` is the v of the building's back face,
//           behind any en-suite (onBalcony says which side of the walls a spot is).
//   pieces  what stands in it. A furnished piece is { id, name, arche, spot, dims?, verbs? }, its
//           shape from its archetype; a fitted one (the suite's bar, its club chairs) carries its own
//           `seats`, `stations`, `solid` and `climb` in the room's frame instead.
//
// The room's frame is the suite's: u across (right as you face the front wall), v back from the
// front wall, y up off the floor. The front wall is the glass in the suite and the window in a flat;
// the door is in the back wall in both.
//
// A spot is { wall, along, turn } for a piece against a wall ('left', 'right', 'front', 'back';
// `along` is its u on the front and back walls, its v on the side walls), or { at: [u, v], turn } for
// one standing in the room. `turn` is degrees: 0 faces the front wall, 90 the right-hand wall.
//
// ⚠ THE LOOK COMES FROM DATA, NEVER FROM A NAME (home-stage.md rule 3). `archetypeOf` reads the
// item's flags and its weight; nothing here knows a sofa is called "busted".

import { RESURFACER } from './stadium.js';
import { DEPOT_SHED } from './depot-shed.js';
import { CLUB_STAGES, RAIL_STOOL, railStools, stageBoxes, stepTreads, stageReach, podSeats, podBoxes, podOf, POD } from './club-stage.js';
import { FT_M } from './world-scale.js';
import { furnitureModel } from './furniture-models.js';
import { isHomeSpec, homeSpot, layHome } from './room-home.js';
import { CONSOLES, isHelm, consoleOf, helmBoxes } from './helm-console.js';
import { caveSpecOf, caveRects, caveFloor } from './room-cave.js';

export const FT_PER_M = 3.2808;
// forms that stand at the room's floor level wherever they are, a pit under them or not
const RAISED = new Set(['stage', 'runway', ...CLUB_STAGES]);

// A flat with no `flags.room`: eight metres across, ten deep, 2.7 high, the window in the front wall
// and the door at the back by the right-hand corner. That's what a studio needs to keep its kitchen,
// its bed and its lounge apart with room to walk between them.
export const FLAT_ROOM = Object.freeze({ w: 8, d: 10, h: 2.7 });

// ── the studio ──────────────────────────────────────────────────────────────────────────────────
// A flat is one room, so the plan does what walls would. You come in at the back right, into a clear
// lobby. Ahead of you the kitchen runs down the right-hand wall, shut off from the rest by an L of
// counter: a long side facing the lounge, and a return at the front end back to the wall, so the only
// way in is from the lobby. The bed takes the back left, by the en-suite. The lounge has the front of
// the room and the windows.
//
//   counter, ret, run   what's built in, [u0, u1, v0, v1]: the counter's long side, its return, and
//                       the fitted units along the wall. A walker can't stand in them
//   kitchen             the whole block, counter and aisle and units. Only a kitchen's pieces go here
//   lobby               the way in. Nothing goes here
//   living, sleep       where the lounge's pieces and the bedroom's go
//
// A room too small for it (under 6.5 × 7.5, or `flags.room.studio: false`) has no plan and is
// furnished wall by wall.
//
// With `island` (flags.room.kitchen.island) the long side stands free: no return, a way round its front
// end ISLAND_GAP wide into the aisle, and the units along the wall run the kitchen's whole length. `ret`
// is then null.
const STUDIO = Object.freeze({ lobby: 2.2, kitchen: 2.75, counter: 0.95, run: 0.7, sleep: 4.4, top: 0.92 });
export const COUNTER_H = STUDIO.top;
export const ISLAND_GAP = 1.0;
export function studioPlan(w, d, door, { island = false } = {}) {
  if (w < 6.5 || d < 7.5) return null;
  const hu = w / 2, v1 = d - STUDIO.lobby, v0 = Math.max(2.6, v1 - Math.min(6.5, Math.max(4, d * 0.48)));
  const u0 = hu - STUDIO.kitchen, u1 = u0 + STUDIO.counter, sv = d - Math.min(STUDIO.sleep, d * 0.42), lu = door[0] - 0.6;
  const r = (q) => q.map((x) => +x.toFixed(2));
  const room = { kitchen: r([u0, hu, v0, v1]), lobby: r([lu, hu, v1, d]), living: r([-hu, u0, 0, sv]), sleep: r([-hu, lu, sv, d]) };
  if (island) return { counter: r([u0, u1, v0 + ISLAND_GAP, v1]), ret: null, run: r([hu - STUDIO.run, hu, v0, v1]), island: true, ...room };
  return { counter: r([u0, u1, v0, v1]), ret: r([u1, hu, v0, v0 + STUDIO.run]), run: r([hu - STUDIO.run, hu, v0 + STUDIO.run, v1]), ...room };
}

// How a studio's kitchen is fitted out, from `flags.room.kitchen` (every key optional; gl/room-mesh.js
// drawKitchen builds it). The counter is units of a module each, so a flat says which modules, not a shape:
//   island   true: the long side stands free (studioPlan)
//   grade    0..3, the units' make (room-fittings.js kitchenGrade); a fine flat's is always 3
//   front    '#rrggbb', the unit fronts
//   top      the worktop: 'butcher', 'stone', 'marble', 'terrazzo' or 'laminate'
//   uppers   over the wall's units: 'cabinets' (glazed wall cupboards) or 'shelves' (open oak shelves)
//   face     the counter's side to the lounge: 'panel' (the default), 'shelves' (open cubbies) or 'fluted'
//   pendants the lights over the counter: 'dome' (the default) or 'globe' (opal globes on brass)
export const KITCHEN_TOPS = Object.freeze(['butcher', 'stone', 'marble', 'terrazzo', 'laminate']);
export function kitchenOf(k) {
  if (!k || typeof k !== 'object' || Array.isArray(k)) return null;
  const out = {};
  if (k.island === true) out.island = true;
  if (Number.isInteger(k.grade) && k.grade >= 0 && k.grade <= 3) out.grade = k.grade;
  if (/^#[0-9a-f]{6}$/i.test(k.front || '')) out.front = k.front;
  if (KITCHEN_TOPS.includes(k.top)) out.top = k.top;
  if (k.uppers === 'cabinets' || k.uppers === 'shelves') out.uppers = k.uppers;
  if (k.face === 'shelves' || k.face === 'fluted') out.face = k.face;
  if (k.pendants === 'globe') out.pendants = 'globe';
  return Object.keys(out).length ? out : null;
}

// ── archetypes ──────────────────────────────────────────────────────────────────────────────────
// What a piece is drawn as and what a body can do with it. `dims` is [w, d, h] in metres at the
// reference weight `ref` (grams); a piece scales by the cube root of its weight against it, held to
// SIZE_RANGE so a featherweight ghost screen is still a screen. `wall` pieces stand with their back
// to a wall; the rest stand in the room. `verb` is the gesture F or a click sends.
export const ARCHETYPES = Object.freeze({
  seat:    { dims: [0.55, 0.55, 0.9],  ref: 6000,   wall: false, verb: 'sit' },
  wardrobe:{ dims: [1.5, 0.62, 2.15],  ref: 90000,  wall: true,  verb: 'open' },
  cabinet: { dims: [1.2, 0.34, 0.72],  ref: 25000,  wall: true,  verb: 'open' },
  store:   { dims: [0.9, 0.5, 1.1],    ref: 30000,  wall: true,  verb: 'open' },
  sink:    { dims: [1.6, 0.62, 0.92],  ref: 40000,  wall: true,  verb: 'examine' },
  toilet:  { dims: [0.42, 0.7, 0.8],   ref: 30000,  wall: true,  verb: 'examine' },
  shower:  { dims: [1.0, 1.0, 2.15],   ref: 80000,  wall: true,  verb: 'examine' },
  deck:    { dims: [1.2, 0.42, 0.46],  ref: 12000,  wall: true,  verb: 'examine' },
  table:   { dims: [1.1, 0.6, 0.42],   ref: 15000,  wall: false, verb: 'examine' },
  top:     { dims: [0.24, 0.2, 0.26],  ref: 1500,   wall: false, verb: 'examine' },
  bench:   { dims: [1.4, 0.55, 0.85],  ref: 15000,  wall: true,  verb: 'sit' },
  sofa:    { dims: [2.0, 0.9, 0.85],   ref: 25000,  wall: true,  verb: 'sit' },
  bed:     { dims: [1.0, 2.05, 0.7],   ref: 60000,  wall: true,  verb: 'lie' },
  screen:  { dims: [1.1, 0.12, 0.66],  ref: 12000,  wall: true,  verb: 'watch' },
  cold:    { dims: [0.7, 0.68, 2.0],  ref: 50000,  wall: true,  verb: 'open' },
  hob:     { dims: [0.6, 0.62, 0.92],  ref: 25000,  wall: true,  verb: 'examine' },
  surface: { dims: [1.4, 0.62, 0.92],  ref: 40000,  wall: true,  verb: 'examine' },
  small:   { dims: [0.36, 0.26, 0.5],  ref: 5000,   wall: false, verb: 'examine' },
  prop:    { dims: [0.6, 0.45, 1.7],   ref: 18000,  wall: true,  verb: 'examine' },
  fireplace:{ dims: [1.8, 0.6, 1.7],  ref: 400000, wall: true,  verb: 'examine' },
  // a stadium's restrooms (gl/room-stadium.js): a urinal on the wall or a trough, and a cubicle round a pan
  urinal:  { dims: [0.42, 0.36, 0.62], ref: 20000,  wall: true,  verb: 'examine' },
  stall:   { dims: [0.95, 1.55, 2.0],  ref: 60000,  wall: true,  verb: 'examine' },
});
const SIZE_RANGE = [0.82, 1.22];

// The archetype an item's flags and weight make it. `flags.look.arche` overrides, the way
// `tags.matter` overrides `food_profile`. `type` is the furniture row's `object_type`, which is all a
// toilet or a shower has to say what it is.
export function archetypeOf(flags = {}, grams = 0, type = '') {
  const ix = Array.isArray(flags.interactions) ? flags.interactions : [];
  if (flags.look?.arche && ARCHETYPES[flags.look.arche]) return flags.look.arche;
  if (type === 'toilet' || flags.toilet) return 'toilet';
  if (type === 'shower') return 'shower';
  if (type === 'sink' || flags.water_source) return 'sink';
  if (type === 'media_deck' || flags.media_deck || flags.beta_player) return 'deck';
  // a card pack machine (plugins/cards) is a lit cabinet, wherever it stands
  if (flags.vends_packs) return 'prop';
  // a chem lab is a bench and its hood, though its row is a container (it's the lab's vault)
  if (flags.crafting_station === 'chem_lab') return 'surface';
  if (type === 'bed' || flags.bed) return 'bed';
  if (flags.tv || ix.includes('watch')) return 'screen';
  if (flags.wardrobe) return 'wardrobe';
  if (flags.dish_cabinet) return 'cabinet';
  if (flags.preserves) return 'cold';
  if (Number(flags.container) > 0 || type === 'container') return 'store';
  if (flags.brew_tier) return 'top';
  if (flags.stove_tier || flags.microwave) return 'hob';
  if (ix.includes('sit') && ix.includes('lie')) return 'sofa';
  if (ix.includes('lie')) return 'bed';
  if (ix.includes('sit')) return grams > 10000 ? 'bench' : 'seat';
  if (ix.includes('lift')) return 'small';
  if (ix.includes('lean')) return 'surface';
  return 'prop';
}

// The shape within an archetype, from the same flags and weight: a deep-freeze is a chest, a heavy
// lie-only piece is a pod, a light sit-and-lie piece is a cot. `flags.look.form` overrides.
// A sink that's for washing, not for working at: nothing stands on it and nobody cooks at it
export const WASH_FORMS = Object.freeze(['basin', 'vanity']);
export const FORMS = Object.freeze({
  seat: ['stool', 'chair', 'armchair', 'office', 'stools', 'wingback', 'artiststool', 'gridseats', 'helmchair', 'tractorseat', 'pegchair'], bench: ['bench', 'booth', 'banquette', 'slab', 'podbooth', 'gridseats'], sofa: ['sofa', 'cot', 'lounger', 'chesterfield', 'tattoochair', 'sunpad', 'jacuzzi'], bed: ['bed', 'pod', 'platform', 'mattress', 'pressbench', 'bunk', 'ironbed'],
  screen: ['flat', 'crt', 'slab'], cold: ['fridge', 'double', 'chest', 'column'], hob: ['cooktop', 'range', 'microwave', 'seam', 'induction', 'ironrange'],
  surface: ['counter', 'module', 'corner', 'desk', 'rail', 'barwall', 'chemwall', 'bar', 'stage', 'runway', 'roundstage', 'catwalk', 'leafstage', 'knot', 'stagesteps', 'reception', 'console', 'shiphelm', 'helmwing', 'engineboard', 'fitbench', 'listenpost', 'practicebench', 'cagecounter', 'treadmill', 'pool', 'pcdesk', 'tradecounter', 'boxoffice', 'grill', 'cashcage', 'sportsbook', 'dutydesk', 'deskbank', 'commentary', 'servery', 'charttable', 'captains', 'island', 'wetbar'], small: ['heater', 'box', 'plinth', 'telescope', 'lacquer', 'boombox', 'smoketable', 'hookah', 'petbowl', 'littertray'], prop: ['cabinet', 'piano', 'fountain', 'catstatue', 'lantern', 'rug', 'bonsai', 'vat', 'tank', 'morphex', 'holosign', 'gearpod', 'pipe_mouth', 'vatrack', 'manifold', 'gantry', 'jukebox', 'easel', 'packs', 'trophy', 'champion', 'seatdoor', 'resurfacer', 'turnstile', 'balustrade', 'towelrail', 'pigeonholes', 'trolley', 'pullup', 'cage', 'banner', 'smokebooth', 'vendor', 'awning', 'slots', 'inkstation', 'celldoor', 'slate', 'mopbucket', 'draingrate', 'corkboard', 'teamphoto', 'heightchart', 'bookingcam', 'slipperbox', 'cellwall', 'ropeline', 'releasehatch', 'batrack', 'organ', 'bronze', 'plaque', 'scoreboard', 'cooler', 'shipmodel', 'tender', 'waterrack', 'liferaft', 'turbine', 'shaftline', 'genset', 'pumpset', 'switchgear', 'covers', 'receivers', 'penboard', 'periscope', 'jammer', 'cloakset', 'mastcables', 'steamengine', 'steamdrum', 'valvewall', 'lavaglass', 'coathooks', 'railtruck', 'floorlamp', 'wraith', 'wraithleg'], fireplace: ['hearth', 'firetrough'],
  urinal: ['urinal', 'urinaltrough'], stall: ['cubicle'],
  wardrobe: ['wardrobe', 'valet', 'mirrorwall'], cabinet: ['cupboard', 'vitrine', 'humidor', 'rack'], store: ['shelves', 'locker', 'crate', 'weights', 'bookcase', 'racking', 'drawers', 'dumbwaiter', 'radiolockers', 'boxshelves'],
  sink: ['kitchen', 'basin', 'trough', 'vanity'], toilet: ['pan', 'hung', 'combi'], shower: ['stall', 'wetroom', 'bath', 'soak', 'gang'],
  deck: ['console', 'portable'], table: ['coffee', 'dining', 'games', 'poker', 'cocktail', 'laid', 'maptable', 'messtable', 'worktable'], top: ['kettle', 'press'],
});
export function formOf(arche, flags = {}, grams = 0, { annex = false } = {}) {
  if (flags.look?.form && FORMS[arche]?.includes(flags.look.form)) return flags.look.form;
  switch (arche) {
    case 'seat': return grams && grams < 4500 ? 'stool' : 'chair';
    case 'bench': return grams >= 18000 ? 'booth' : 'bench';
    case 'sofa': return grams && grams < 8000 ? 'cot' : 'sofa';
    case 'bed': return grams >= 40000 ? 'pod' : 'bed';
    case 'screen': return flags.tv_skin === 'crt' ? 'crt' : grams && grams <= 4000 ? 'slab' : 'flat';
    // a freezer that pairs with a fridge stands beside it as a tall column; alone it's a chest
    case 'cold': return flags.preserves === 'frozen' ? (flags.paired_container ? 'column' : 'chest') : Number(flags.container) >= 100000 ? 'double' : 'fridge';
    case 'hob': return flags.microwave ? 'microwave' : flags.induction ? 'induction' : flags.stove_tier === 'mid' || flags.stove_tier === 'high' ? 'range' : 'cooktop';
    case 'surface': return flags.crafting_station === 'chem_lab' ? 'chemwall' : flags.conceal_brand ? 'barwall' : grams && grams < 8000 ? 'rail' : grams && grams < 30000 ? 'desk' : 'counter';
    case 'wardrobe': return Number(flags.container) >= 100000 ? 'valet' : 'wardrobe';
    case 'cabinet': return 'cupboard';
    case 'store': return Number(flags.container) >= 60000 ? 'shelves' : Number(flags.container) >= 15000 ? 'locker' : 'crate';
    // a bathroom's basin hangs on the wall; a flat's sink is a run of base units
    case 'sink': return annex ? 'basin' : 'kitchen';
    case 'toilet': return 'pan';
    case 'shower': return 'stall';
    case 'deck': return flags.portable || (flags.mini_deck && !flags.deck_style) ? 'portable' : 'console';
    case 'table': return 'coffee';
    case 'top': return 'kettle';
    case 'small': return flags.pet_bowls ? 'petbowl' : flags.pet_tray ? 'littertray' : flags.heater_target_c || flags.heater_battery_min ? 'heater' : 'box';
    case 'fireplace': return 'hearth';
    case 'urinal': return 'urinal';
    case 'stall': return 'cubicle';
    case 'prop': return flags.vends_packs ? 'packs' : 'cabinet';
    default: return 'cabinet';
  }
}
// A lock-up's bunk (gl/room-cells.js): the top of each mattress off the floor, in metres.
export const BUNK = Object.freeze({ low: 0.46, high: 1.46 });
// A cell's door on its track (cellsOf, and the 'celldoor' piece): how far its leaf hangs out from the bars, and the
// gap it leaves past the doorway when it's slid back.
export const CELL_DOOR = Object.freeze({ off: 0.07, slide: 0.03 });
// How much of a lacquered box's height is its body; the rest is the lid (gl/room-stash.js).
export const LACQUER_BODY = 0.72;
// The Broadcast's starter-gear pod (gl/room-decor.js 'gearpod', its lid panels/gear-pod.js): where its cradle sits off
// the floor, and the cradle's width, depth and height, in metres.
export const GEARPOD = Object.freeze({ stand: 0.95, w: 0.5, d: 0.38, h: 0.16 });
// what a form's footprint is when it isn't its archetype's, [w, d, h] at the reference weight
const FORM_DIMS = { chest: [1.3, 0.72, 0.88], double: [1.3, 0.75, 2.0], range: [0.76, 0.66, 0.92], cooktop: [0.6, 0.52, 0.86],
  // a glass induction range over a convection oven, its clock on a raised panel at the back; a kitchen's corner base unit
  induction: [0.76, 0.66, 0.92], corner: [0.92, 0.92, 0.92],
  // a kitchen module (docs/proposals/kitchen-modules.md): 0.6 deep, worktop at 0.92; its width is `look.dims`
  module: [0.6, 0.6, 0.92],
  desk: [1.2, 0.6, 0.76], rail: [1.2, 0.12, 1.0], towelrail: [0.6, 0.16, 1.05], cot: [1.9, 0.75, 0.5], pod: [1.1, 2.15, 1.1], stool: [0.42, 0.42, 0.74], booth: [1.5, 0.7, 1.15],
  column: [0.62, 0.68, 2.0], seam: [1.2, 0.62, 0.92], barwall: [2.2, 0.46, 2.3], chemwall: [2.4, 0.72, 2.3], armchair: [0.82, 0.84, 0.92], office: [0.68, 0.68, 1.24], pcdesk: [1.9, 1.9, 0.75], platform: [2.6, 2.25, 0.62], mattress: [1.0, 2.0, 0.26],
  gearpod: [0.6, 0.6, 1.25],
  // a tattoo parlour's (gl/room-tattoo.js): the client's chair laid along its depth, the artist's stool, the trolley
  tattoochair: [0.62, 1.95, 0.95], artiststool: [0.42, 0.42, 0.6], inkstation: [0.5, 0.4, 0.86],
  valet: [2.2, 0.64, 2.3], vitrine: [1.0, 0.36, 1.9], humidor: [0.8, 0.48, 1.45], rack: [0.7, 0.3, 0.5], shelves: [1.2, 0.42, 1.9], locker: [0.6, 0.52, 1.8], crate: [0.72, 0.5, 0.44],
  basin: [0.62, 0.46, 0.88], vanity: [1.5, 0.52, 0.86], trough: [1.4, 0.5, 0.86], hung: [0.38, 0.56, 0.82], wetroom: [1.3, 1.1, 2.2], gang: [4.6, 0.5, 2.3], bath: [0.8, 1.75, 0.6], soak: [1.0, 2.0, 0.66],
  portable: [0.5, 0.36, 0.2], dining: [1.6, 0.86, 0.76], press: [0.3, 0.36, 0.4], bar: [3.2, 0.8, 1.12],
  reception: [3.4, 0.85, 1.1], console: [1.3, 0.38, 0.82], plinth: [0.4, 0.4, 1.1], slab: [1.6, 0.5, 0.45],
  // an old hotel's (gl/room-hotel.js)
  wingback: [0.86, 0.86, 1.15], chesterfield: [2.1, 0.92, 0.76], cocktail: [1.1, 0.6, 0.45], pigeonholes: [2.4, 0.4, 2.3], trolley: [1.15, 0.62, 1.85],
  // a lacquered stash box on a bar top (gl/room-fittings.js; its lid is gl/room-stash.js's)
  lacquer: [0.36, 0.24, 0.12],
  // a balcony's (gl/room-decor.js): a boombox that opens the AMP player, and a drum table of smokes
  boombox: [0.66, 0.2, 0.36], smoketable: [0.56, 0.56, 0.5],
  // a club's hookah, stood on a low table (gl/room-decor.js)
  hookah: [0.34, 0.34, 0.78],
  // a striped canvas awning on four bronze posts over a terrace (gl/room-decor.js): things go under it, nothing is blocked by it
  awning: [3.2, 2.4, 2.6],
  // a pet's feeding station (gl/room-decor.js): a rubber mat with its food dish and its water bowl (plugins/pets)
  petbowl: [0.5, 0.3, 0.07],
  // and its litter tray: a plastic tray with a high back (gl/room-decor.js littertray)
  littertray: [0.56, 0.42, 0.15],
  // a club's, a gym's and a roof deck's (gl/room-decor.js): a sun lounger, a bench press, a treadmill, a raised pool,
  // a telescope on its tripod, an upright piano, a dumbbell rack, a chess table and a fire trough
  lounger: [1.95, 0.72, 0.75], pressbench: [1.3, 1.75, 1.2], treadmill: [0.85, 1.9, 1.4], pool: [3, 2, 0.5], telescope: [0.6, 0.6, 1.55],
  // a casino's (gl/room-casino.js): a slot machine, a cashier's cage, a sports book's counter
  slots: [0.76, 0.72, 2.12], cashcage: [3.0, 0.9, 2.8], sportsbook: [3.6, 0.95, 1.15],
  // a lock-up's: a steel bunk bed, a toilet with a basin in its top (gl/room-cells.js), and a cell's door on its track
  bunk: [0.8, 2.0, 1.8], combi: [0.42, 0.68, 0.98], celldoor: [0.9, 0.08, 2.1],
  slate: [1.7, 0.06, 1.05], mopbucket: [0.42, 0.42, 1.36], draingrate: [0.8, 0.12, 0.66],
  // and the station's over it (gl/room-station.js): the duty desk behind its glass, four desks shoved together, and what
  // hangs on the walls: a corkboard, a team's photograph, a height chart to be booked against, a cell's scratched wall
  dutydesk: [1.8, 0.7, 2.4], deskbank: [2.8, 1.6, 0.76], bookingcam: [0.6, 0.6, 1.62], slipperbox: [0.52, 0.38, 0.34],
  corkboard: [1.6, 0.05, 1.0], teamphoto: [1.15, 0.05, 0.86], heightchart: [0.7, 0.02, 1.3], cellwall: [1.9, 0.02, 0.86],
  piano: [1.5, 0.65, 1.25], weights: [1.6, 0.6, 0.95], games: [0.8, 0.8, 0.64], poker: [2.5, 1.45, 0.78], firetrough: [2, 0.6, 0.45],
  // a calm flat's (gl/room-decor.js): a slate wall fountain, a paper floor lantern, a bonsai on its stand
  fountain: [0.8, 0.36, 1.15], catstatue: [0.62, 0.5, 1.25], lantern: [0.42, 0.42, 1.4], bonsai: [0.62, 0.42, 0.95],
  // a painter's (gl/room-decor.js): a studio easel with a canvas on its ledge; a timber bookcase (gl/room-fittings.js)
  easel: [0.8, 0.7, 1.9], bookcase: [1.0, 0.36, 2.0],
  // a clone facility's (gl/room-decor.js): a print vat with somebody in it, a squat dogged tank, and the MORPHEX pod
  // and an iron cage hung off the roof on a chain, its floor a step up (the Thornwarren's lock-up)
  cage: [1.3, 1.3, 3.1],
  pullup: [1.3, 1.1, 2.4], vat: [1.1, 1.1, 2.4], tank: [1.2, 1.2, 1.3], morphex: [1.5, 1.4, 2.55], vatrack: [0.9, 0.62, 2.3], manifold: [1.8, 0.9, 1.9], gantry: [2.4, 2.4, 3.6],
  // an old bar's (gl/room-saloon.js): a run of stools along it, a seat every STOOL_PITCH, and a jukebox
  stools: [3.2, 0.45, 0.76], jukebox: [0.95, 0.62, 1.55],
  // a shop's (gl/room-shop.js): the trade counter you're served over, pallet racking and a wall of small drawers
  tradecounter: [3.0, 0.8, 1.05], racking: [2.7, 1.1, 3.0], drawers: [2.4, 0.45, 2.2],
  // a stadium's (gl/room-stadium.js): a box office window, a card pack machine, the Cup in its case, the last champion's
  // board, a door into the seats, the resurfacer in its bay (shared/stadium.js RESURFACER), a turnstile, and the restrooms'
  boxoffice: [2.4, 0.8, 2.5], packs: [0.86, 0.72, 1.85], trophy: [1.1, 1.1, 2.2], champion: [1.8, 0.16, 2.2], seatdoor: [2.0, 1.4, 2.8],
  resurfacer: [2.3, 3.4, 1.85], turnstile: [0.34, 0.95, 1.02], balustrade: [6, 0.1, 1.05], urinaltrough: [2.4, 0.42, 1.1], cubicle: [0.95, 1.55, 2.0],
  // and its concourse's: a club's banner hung on the wall, a concession grill served over, and a tobacco booth
  banner: [1.1, 0.1, 4.2], grill: [3.6, 0.9, 1.05], smokebooth: [2.2, 1.5, 2.6],
  // a ballpark's: a row of folding seats, a rope across a closed section, a dugout's bat rack, its organ, the
  // commentary desk and a box's buffet
  gridseats: [3.72, 0.62, 0.9], ropeline: [4, 0.24, 1.0], releasehatch: [1.3, 0.3, 2.3], batrack: [2.2, 0.42, 1.5], organ: [1.9, 0.8, 1.35], commentary: [3.4, 0.85, 1.05], servery: [3.6, 0.8, 1.7],
  // a bronze on its plinth (gl/bronze-statue.js); its height is the plinth's and his
  bronze: [1.5, 1.4, 3.3], plaque: [1.2, 0.05, 0.9], scoreboard: [6, 0.3, 3.4], cooler: [0.5, 0.5, 1.2],
  // a vending machine you can pull out from the wall to reach its plug (panels/room-vendor.js draws it, and moves it)
  vendor: [1.0, 0.8, 1.95],
  // a ship's helm (client/shared/helm-console.js has every measurement of it) and the pilot's chair beside it
  shiphelm: [...CONSOLES.shiphelm.dims], helmwing: [...CONSOLES.helmwing.dims], engineboard: [...CONSOLES.engineboard.dims], helmchair: [0.7, 0.72, 1.34],
  // a ship's machinery (gl/room-engine.js): an engine with its shaft end out of the front, a run of shaft, a generating set, a pair of pumps and a switchboard
  // a hand-built works' (gl/room-works.js): a machine with its covers off, and the bench it's being mended on
  covers: [1.5, 0.62, 1.95], fitbench: [2.0, 0.76, 0.92], tractorseat: [0.46, 0.42, 0.6],
  // ...its listening gear (gl/room-wireless.js), its steam plant (gl/room-steam.js), where its people live (gl/room-quarters.js) and its machine (gl/room-wraith.js)
  receivers: [4.6, 1.3, 4.3], penboard: [5.2, 0.6, 3.2], listenpost: [2.6, 1.7, 1.45], maptable: [4.4, 2.1, 0.9], periscope: [0.4, 0.4, 2.3], radiolockers: [2.2, 0.5, 1.9], jammer: [1.4, 0.8, 1.7], practicebench: [2.8, 0.8, 1.75],
  cloakset: [2.8, 1.0, 2.1], mastcables: [0.44, 0.44, 4.7], steamengine: [6.4, 1.9, 2.4], steamdrum: [3.0, 1.2, 2.5], valvewall: [5.4, 0.5, 2.6], lavaglass: [4.4, 0.3, 2.7], ironbed: [0.92, 2.05, 1.0], messtable: [3.4, 1.0, 0.77], ironrange: [1.8, 0.8, 2.4],
  coathooks: [2.0, 0.4, 2.1], railtruck: [1.9, 0.9, 0.9], floorlamp: [0.24, 0.24, 0.36], pegchair: [0.48, 0.5, 0.96], worktable: [2.8, 1.25, 0.9], cagecounter: [4.6, 0.7, 2.7], boxshelves: [3.4, 0.5, 2.3], wraith: [5.4, 4.0, 7.4], wraithleg: [3.9, 1.6, 0.8],
  turbine: [1.25, 3.0, 1.55], shaftline: [0.5, 3.6, 0.72], genset: [1.9, 1.05, 1.35], pumpset: [1.5, 0.9, 1.3], switchgear: [2.0, 0.55, 2.1],
  // a good ship's furniture (gl/room-yacht.js): a table laid for as many as it's long, a chart table, a captain's desk, a
  // glass-topped dressing island, a model in its case, a service lift, a wet bar, a tender on her cradle (nose out of the
  // front), a rack of boards and dive cylinders, and a life raft in its canister
  laid: [3.3, 1.15, 0.76], charttable: [1.6, 1.0, 0.94], captains: [2.0, 0.95, 0.77], island: [1.8, 0.5, 0.95], shipmodel: [1.2, 0.42, 1.55],
  dumbwaiter: [0.8, 0.5, 2.2], wetbar: [2.6, 0.75, 1.1], tender: [1.75, 3.9, 1.3], waterrack: [2.4, 0.42, 2.35], liferaft: [1.3, 0.72, 0.78], sunpad: [3.4, 1.7, 0.62], jacuzzi: [2.3, 2.3, 0.62] };
// What a shop's shelving, racking, counter or cabinet can carry (`look.stock`; gl/room-shop.js draws each)
export const SHOP_STOCKS = Object.freeze(['hardware', 'chem', 'safety', 'surplus']);
// How far apart the stools in a run stand, and how many a run of width w (metres) has (gl/room-saloon.js draws them)
export const STOOL_PITCH = 0.8;
export const stoolsAlong = (w) => Math.max(1, Math.round(w / STOOL_PITCH));

// A piece's [w, d, h] in metres: its form's or archetype's, scaled by its weight, or `flags.look.dims`.
export function dimsOf(arche, grams = 0, flags = {}, ctx = {}) {
  const A = ARCHETYPES[arche] || ARCHETYPES.prop;
  const own = flags.look?.dims;
  if (Array.isArray(own) && own.length === 3 && own.every((x) => Number.isFinite(x) && x > 0)) return own.slice();
  // a model from Blender (`look.model`, client/shared/furniture-model.js) is its own size; `look.dims` over it stretches it
  const model = furnitureModel(flags.look?.model);
  if (model) return model.dims.slice();
  // a microwave is a hob's footprint at a third of its height, on the stand it's set down on
  if (arche === 'hob' && flags.microwave) return [0.5, 0.4, 0.86];
  const form = formOf(arche, flags, grams, ctx);
  // upright fridges and freezers all stand one height, so two side by side line up; weight goes into the footprint
  if (arche === 'cold' && form !== 'chest') {
    const k = Math.max(0.85, Math.min(1.25, grams > 0 ? Math.sqrt(grams / A.ref) : 1)), b = FORM_DIMS[form] || A.dims;
    return [b[0] * k, b[1], 2.0];
  }
  const fd = FORM_DIMS[form];
  if (fd) return fd.map((x) => x * Math.max(0.9, Math.min(1.1, grams > 0 ? Math.cbrt(grams / A.ref) : 1)));
  let s = grams > 0 ? Math.cbrt(grams / A.ref) : 1;
  s = Math.max(SIZE_RANGE[0], Math.min(SIZE_RANGE[1], s));
  // a bench or sofa grows along its length, not deeper; a bed keeps a body's length
  if (arche === 'bench' || arche === 'sofa') return [A.dims[0] * s, A.dims[1] * Math.sqrt(s), A.dims[2]];
  if (arche === 'bed') return [A.dims[0] * s, A.dims[1], A.dims[2] * s];
  return A.dims.map((x) => x * s);
}

// ── the frame ───────────────────────────────────────────────────────────────────────────────────
const DEG = Math.PI / 180;
// how many of the spec's units are a metre, and a foot
const unitsPerM = (spec) => (spec.unit === 'ft' ? FT_PER_M : 1);
const unitsPerFt = (spec) => unitsPerM(spec) / FT_PER_M;

// The way a turn faces, as [du, dv]: 0 the front wall, 90 the right-hand wall.
export function facing(turn) { const a = (turn || 0) * DEG; return [Math.sin(a), -Math.cos(a)]; }
const WALL_TURN = { left: 90, right: -90, front: 180, back: 0 };
// A cabinet's underside off the floor: over a worktop with half a metre of air under it.
export const HUNG_AT = 1.45;
// what hangs flat on a wall and is looked at from in front of it: nobody walks into it
const WALL_PAPERS = new Set(['slate', 'corkboard', 'teamphoto', 'heightchart', 'cellwall', 'plaque']);
export const hungOf = (arche, form) => (arche === 'cabinet' && form !== 'vitrine' && form !== 'humidor') || WALL_PAPERS.has(form);
export const WALL_T = 0.14;   // how thick the wall between a room and its en-suite is, in metres

// A height on a spot, in metres: a number, or a share of the wall's height as a string ("40%"). NaN if neither.
// `wallH` is the room's height in metres. Kept to the centimetre.
export function spotHeight(v, wallH = 2.6) {
  const pc = typeof v === 'string' && /^\s*-?[\d.]+\s*%\s*$/.test(v) ? parseFloat(v) / 100 * wallH : null;
  const m = pc ?? (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN);
  return Number.isFinite(m) ? Math.round(m * 100) / 100 : NaN;
}
// The vertical fields a spot may carry, whatever kind it is:
//   y     a wall piece hung with its middle that high (a set over a reception desk); unset, its own height
//   lift  the piece raised (or, negative, lowered) that far from where it would stand: a shelf put up high, a
//         cabinet hung lower, a lamp stood up on a ledge. Drawn, seated and collided through `y0`.
// Both take metres or a percentage of the wall's height ("75%"), to the centimetre. The piece is held inside the wall.
function spotLift(spec, spot, h, k) {
  const H = (spec.h || 2.6) / k;
  const lift = spotHeight(spot?.lift, H);
  return Number.isFinite(lift) ? Math.max(-H, Math.min(H - h / k, lift)) * k : 0;
}

// Where a furnished piece stands: { u, v, turn, w, d, h } in the spec's units.
export function resolveSpot(spec, spot, dims) {
  const k = unitsPerM(spec), hu = spec.w / 2, D = spec.d;
  const [w, d, h] = dims.map((x) => x * k);
  const lift = spotLift(spec, spot, h, k), up = lift ? { lift } : {};
  // how high its middle hangs, kept so the whole piece is on the wall; null when the spot doesn't say
  const H = (spec.h || 2.6) / k, y = spotHeight(spot?.y, H);
  const mount = Number.isFinite(y) ? Math.max(h / k / 2, Math.min(H - h / k / 2, y)) * k : null;
  // a spot is in metres whatever the room's unit
  if (spot?.wall && WALL_TURN[spot.wall] !== undefined) {
    const turn = WALL_TURN[spot.wall] + (spot.turn || 0), a = (Number(spot.along) || 0) * k, off = d / 2 + 0.02 * k;
    const at = spot.wall === 'left' ? [-hu + off, a] : spot.wall === 'right' ? [hu - off, a] : spot.wall === 'front' ? [a, off] : [a, D - off];
    return { u: at[0], v: at[1], turn, w, d, h, wall: spot.wall, ...(mount != null ? { mount } : {}), ...up };
  }
  const at = Array.isArray(spot?.at) ? [spot.at[0] * k, spot.at[1] * k] : [0, D / 2];
  return { u: at[0], v: at[1], turn: spot?.turn || 0, w, d, h, wall: null, ...(mount != null ? { mount } : {}), ...up };
}

// A piece's footprint, [u0, u1, v0, v1]: its rectangle turned to the nearest quarter (pieces stand
// square to the walls or near enough; a few degrees off still collides as square).
export function footprint(p) {
  const q = Math.round(((p.turn % 360) + 360) % 360 / 90) % 2, hw = (q ? p.d : p.w) / 2, hd = (q ? p.w : p.d) / 2;
  return [p.u - hw, p.u + hw, p.v - hd, p.v + hd];
}

// A corner desk's two runs in its own frame, [x0, x1, z0, z1]: one along its back, one down its +x
// side, each `PCDESK_RUN` deep. Shared with the drawing (gl/room-office.js), so the walker meets what's drawn.
export const PCDESK_RUN = 0.7;
export function pcdeskRuns(p, k = 1) {
  const hw = p.w / 2, hd = p.d / 2, D = PCDESK_RUN * k;
  return [[-hw, hw, -hd, -hd + D], [hw - D, hw, -hd + D, hd]];
}
// What a placed piece takes up on the floor, as [u0, u1, v0, v1] boxes: its footprint, or a corner
// desk's two runs (so the chair in the square they hold stands clear of it).
export function pieceBoxes(p, k = 1) {
  const helm = isHelm(p.form), H = consoleOf(p.form);
  // the listening desk is three sides of a square (gl/room-wireless.js listenpost), and the seat's inside it
  if (p.form === 'listenpost') {
    const [fu, fv] = facing(p.turn), hw = p.w / 2, hd = p.d / 2, pt = (x, z) => [p.u - fv * x + fu * z, p.v + fu * x + fv * z];
    return [[-hw, hw, -hd, -hd + 0.72 * k], [-hw, -hw + 0.5 * k, -hd, hd], [hw - 0.5 * k, hw, -hd, hd]].map((q) => { const a = pt(q[0], q[2]), b = pt(q[1], q[3]); return [Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])]; });
  }
  if (p.form !== 'pcdesk' && !helm) return [footprint(p)];
  const [fu, fv] = facing(p.turn), su = -fv, sv = fu, pt = (x, z) => [p.u + su * x + fu * z, p.v + sv * x + fv * z];
  // (a helm wraps round whoever's at the wheel, and the floor they stand on is free)
  return (helm ? helmBoxes(H).map(([a0, a1, c0, c1]) => [-a1 * k, -a0 * k, (c0 + H.z0) * k, (c1 + H.z0) * k]) : pcdeskRuns(p, k)).map((q) => { const a = pt(q[0], q[2]), b = pt(q[1], q[3]); return [Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])]; });
}

// The floor kept clear in front of a screen, as [u0, u1, v0, v1]: as wide as the set and SCREEN_CLEAR
// metres out from its face. Nothing stands in it but the set's own deck (and what's set down on that),
// so the seats that watch it are back past it. placeSpot keeps it, and the room-stage gate holds an
// authored room to it.
export const SCREEN_CLEAR = 1.2;
export const screenView = (p, k = 1) => floorBefore(p, SCREEN_CLEAR * k);
// The floor `deep` in front of any piece, as wide as it is, as [u0, u1, v0, v1]
export function floorBefore(p, deep) {
  const [fu, fv] = facing(p.turn), su = -fv, sv = fu, hw = p.w / 2, z0 = p.d / 2, z1 = z0 + deep;
  // (a home's search asks this many thousand times, so it makes nothing but the box)
  const w = Math.abs(su) * hw, l = Math.abs(sv) * hw, a = p.u + fu * z0, b = p.u + fu * z1, c = p.v + fv * z0, e = p.v + fv * z1;
  return [Math.min(a, b) - w, Math.max(a, b) + w, Math.min(c, e) - l, Math.max(c, e) + l];
}
// What may stand in screen `s`'s clear floor: its deck, anything sat on another piece, and under a set
// hung high on purpose (a `y` on its spot: over a bar, over a reception desk) whatever doesn't reach it.
// A low table against the wall a set hangs on stands under it (a coffee table as a TV stand): it's below the
// picture and no deeper than a stand, so it blocks nobody's view. `k` is the room's units per metre.
export const mayFaceScreen = (p, s = null, k = 1) => p.arche === 'deck' || p.form === 'rug' || p.form === 'awning' || !!p.flat || !!p.spot?.on || !!p.on || (s?.mount > 0 && p.h < s.mount - s.h / 2)
  || (p.arche === 'table' && !!p.wall && p.wall === s?.wall && p.h <= 0.6 * k);

// ── what each archetype gives the room ──────────────────────────────────────────────────────────
// Seats with their eyes, stations with a reach, and what a walker can't stand in or climbs over.
// `x` across the piece (the sitter's right as they face out of it) and `z` out of its front.
function contribute(spec, p) {
  const k = unitsPerM(spec), [fu, fv] = facing(p.turn), su = -fv, sv = fu;
  const pt = (x, z) => [p.u + su * x + fu * z, p.v + sv * x + fv * z];
  const out = { seats: [], stations: [], solid: [], climb: [] };
  const fp = footprint(p), seatY = 0.46 * k, eye = 1.18 * k;
  const seat = (kind, x, z, o = {}) => {
    const [u, v] = pt(x, z);
    out.seats.push({ kind, u, v, y: o.y ?? eye, dir: o.dir || [fu, fv], pitch: o.pitch ?? -0.08, piece: p.id, verb: o.verb || 'sit', ...(o.lie ? { lie: true, head: o.head, top: o.top } : {}), ...(o.back != null ? { back: o.back } : {}), ...(o.lift ? { lift: o.lift } : {}) });
  };
  // How far out of a deep piece a sitter's hips come. The sit clip's knees are a thigh (0.43 m) ahead
  // of them and its shins drop straight down, so the knees have to clear the front or the shins go
  // through it. A shallow chair's own spot is already clear.
  const clearKnees = (z) => Math.max(z, p.d / 2 - 0.35 * k);
  const station = (y, reach = 0.95) => { const [u, v] = pt(0, p.d / 2 + 0.05 * k); out.stations.push({ target: p.name, piece: p.id, verb: p.verb, u, v, y: y * k, reach: reach * k, at: [p.u, p.v] }); };
  // a hot tub (gl/room-yacht.js): its surround is in the way, and you sit in the water, two a side, facing the middle with
  // the bench under you well below a chair's
  if (p.form === 'jacuzzi') {
    out.solid.push(fp);
    const r = Math.min(p.w, p.d) / 2 - 0.46 * k, low = -0.2;
    for (let i = 0; i < 6; i++) { const a = (i + 0.5) / 6 * 2 * Math.PI, x = Math.sin(a) * r, z = Math.cos(a) * r, [u, v] = pt(x, z), l = Math.hypot(u - p.u, v - p.v) || 1; seat('chair', x, z, { lift: low, y: eye + low * k, dir: [(p.u - u) / l, (p.v - v) / l] }); }
    station(0.6, 1.1);
    return out;
  }
  // a stadium's (gl/room-stadium.js)
  // the resurfacer: solid, and the driver's seat up on it (the ice crew sit there to drive it, plugins/stands crew.js),
  // its nose the piece's front; the station is at the driver's side, where you climb on
  if (p.form === 'resurfacer') {
    out.solid.push(fp);
    const s = RESURFACER.seat, lift = Math.max(0, s.h - 0.46);
    seat('chair', s.side * k, s.fwd * k, { lift, y: eye + lift * k });
    const [u, v] = pt(Math.sign(s.side || -1) * (p.w / 2 + 0.25 * k), s.fwd * k);
    out.stations.push({ target: p.name, piece: p.id, verb: p.verb, u, v, y: 1.0 * k, reach: 1.4 * k, at: [p.u, p.v] });
    return out;
  }
  // a cubicle: its two side panels are solid and the pan at its back; you sit on the pan, inside, facing out
  if (p.arche === 'stall') {
    const t = 0.04 * k, side = (x0, x1) => { const a = pt(x0, -p.d / 2), b = pt(x1, p.d / 2 - 0.05 * k); out.solid.push([Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])]); };
    side(-p.w / 2, -p.w / 2 + t); side(p.w / 2 - t, p.w / 2);
    const pan = [pt(-0.22 * k, -p.d / 2), pt(0.22 * k, -p.d / 2 + 0.66 * k)];
    out.solid.push([Math.min(pan[0][0], pan[1][0]), Math.max(pan[0][0], pan[1][0]), Math.min(pan[0][1], pan[1][1]), Math.max(pan[0][1], pan[1][1])]);
    const [u, v] = pt(0, -p.d / 2 + 0.95 * k);
    out.stations.push({ target: p.name, piece: p.id, verb: p.verb, u, v, y: 0.6 * k, reach: 0.9 * k, at: [p.u, p.v] });
    seat('toilet', 0, -p.d / 2 + 0.36 * k + 0.35 * k, { verb: 'poop', y: eye - 0.04 * k });
    return out;
  }
  // a seat door is the stairwell's block, solid, worked from in front of its mouth; a champions board hangs on the wall
  // the dressing gantry hangs from the trunk on its boom, well over head height when parked: only a mark on the floor,
  // so you walk under it
  // a rug lies flat on the floor: you walk on it and things stand on it
  // and a decor object (plugins/roomstage/decor-pieces.js) on a wall is out of reach, one on the floor flat or underfoot
  if (p.form === 'gantry' || p.form === 'rug' || p.form === 'awning' || p.flat || p.form === 'walldecor') return out;
  // the Collapse's pipe mouth (gl/room-decor.js pipe_mouth): the whole tube is solid, its flange to its far end 2.4 m
  // back, hanging or not, so you can't walk under, round or into it; it's worked from in front of its mouth, where F
  // climbs you in (freelook-view.js owPipeEnter)
  if (p.form === 'pipe_mouth') {
    const hw = Math.max(p.w / 2, 0.72 * k), a = pt(-hw, 0.1 * k), b = pt(hw, -2.48 * k);
    out.solid.push([Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])]);
    const [u, v] = pt(0, 0.35 * k);
    out.stations.push({ target: p.name, piece: p.id, verb: p.verb, u, v, y: 1.2 * k, reach: 1.8 * k, at: [p.u, p.v] });
    return out;
  }
  if (p.form === 'seatdoor' || p.form === 'champion' || p.form === 'banner') { if (p.form === 'seatdoor') out.solid.push(fp); station(1.3, 1.6); return out; }
  // a club's stages (client/shared/club-stage.js): the shape itself is solid, a few boxes round a curve or a circle, and a
  // round stage has its rail stools round it, a seat on each, raised as a stool is and looking up at whoever's on it.
  // A pod booth: its curved back and its table are solid, and its seats are round the table, climbed onto.
  const local = (q) => { const a = pt(q[0] * k, q[2] * k), b = pt(q[1] * k, q[3] * k); return [Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])]; };
  if (CLUB_STAGES.includes(p.form)) {
    const m = { ...p, w: p.w / k, d: p.d / k, h: p.h / k }, lift = RAIL_STOOL.seat - 0.46;
    // its steps are treads, climbed one by one from the front (club-stage.js stepTreads)
    if (p.form === 'stagesteps') { for (const t of stepTreads(m)) out.climb.push([...local(t), t[4] * k]); station(0.6, 1.2); return out; }
    // its top is somewhere to stand, but it's solid to anyone below its steps' top tread (stageReach), so the
    // way up is the steps: from the floor or a rail stool it's a wall, from the top tread you walk on
    // (the top is felt a little past each box, inside the margin its solid keeps a body off by)
    const rr = 0.25 * FT_M * k;
    // and, to someone already up there, a body's width past it, so the walk from the knot onto a stem or a cherry
    // doesn't drop to the floor in the seam between their boxes (`from`: groundAt counts it only from that height)
    const wide = 0.9 * FT_M * k;
    for (const q of stageBoxes(m)) {
      const b = local(q); b.y = [0, stageReach(m.h) * k]; out.solid.push(b); out.climb.push([b[0] - rr, b[1] + rr, b[2] - rr, b[3] + rr, p.h]);
      const w = [b[0] - wide, b[1] + wide, b[2] - wide, b[3] + wide, p.h]; w.from = b.y[1]; out.climb.push(w);
    }
    for (const s of p.form === 'roundstage' ? railStools(m) : []) {
      const [u, v] = pt(s.x * k, s.z * k), len = Math.hypot(u - p.u, v - p.v) || 1, r = RAIL_STOOL.r * k;
      out.seats.push({ kind: 'chair', u, v, y: eye + lift * k, dir: [(p.u - u) / len, (p.v - v) / len], pitch: 0.16, piece: p.id, verb: 'sit', lift });
      out.climb.push([u - r, u + r, v - r, v + r, RAIL_STOOL.seat * k]);
    }
    station(Math.min(p.h / k, 1.1) * 0.9, 1.2);
    return out;
  }
  if (p.form === 'podbooth') {
    const m = { ...p, w: p.w / k, d: p.d / k, h: p.h / k }, bx = podBoxes(m), [tu, tv] = pt(0, podOf(m).cz * k);
    for (const q of bx.solid) out.solid.push(local(q));
    for (const q of bx.seat) out.climb.push([...local(q), POD.seat * k]);
    for (const s of podSeats(m)) {
      const [u, v] = pt(s.x * k, s.z * k), len = Math.hypot(tu - u, tv - v) || 1;
      out.seats.push({ kind: 'bench', u, v, y: eye, dir: [(tu - u) / len, (tv - v) / len], pitch: -0.06, piece: p.id, verb: 'sit' });
    }
    return out;
  }
  switch (p.arche) {
    case 'seat':
      // a stool's top is well over a chair's, so the sitter is raised by the difference (metres, the body's lift)
      // a pilot's chair: the cushion's as high as a stool's, with a ring for the feet (gl/room-helm.js)
      if (p.form === 'helmchair') { const lift = 0.16; seat('chair', 0, 0.06 * k, { lift, y: eye + lift * k }); out.climb.push([...fp, 0.62 * k]); break; }
      if (p.form === 'stool' || p.form === 'artiststool' || p.form === 'tractorseat') { const lift = Math.max(0, p.h / k - 0.46); seat('chair', 0, 0, { lift, y: eye + lift * k }); out.climb.push([...fp, p.h]); break; }
      // a run of stools: a raised seat on each, along the piece
      if (p.form === 'stools') {
        const lift = Math.max(0, p.h / k - 0.46), n = stoolsAlong(p.w / k);
        for (let i = 0; i < n; i++) seat('chair', (i - (n - 1) / 2) * p.w / n, 0, { lift, y: eye + lift * k });
        out.climb.push([...fp, p.h]); break;
      }
      seat('chair', 0, clearKnees(-0.04 * k)); out.climb.push([...fp, seatY]); break;
    case 'bench': {
      if (p.form === 'banquette') {
        // a ring of seat round a round pit, every one facing in and looking up at whatever's over
        // the middle; `gap` is the way in, degrees off the piece's front. It climbs nothing and
        // blocks nothing, so you walk round inside it
        const R = p.w / 2 - 0.35 * k, gap = (Number(p.gap) || 50) * DEG, n = Math.max(6, Math.round((2 * Math.PI * R - gap * R) / (0.7 * k)));
        for (let i = 0; i < n; i++) {
          const a = gap / 2 + (i + 0.5) * (2 * Math.PI - gap) / n, x = Math.sin(a) * R, z = Math.cos(a) * R, [u, v] = pt(x, z), len = Math.hypot(u - p.u, v - p.v) || 1;
          out.seats.push({ kind: 'banquette', u, v, y: eye, dir: [(p.u - u) / len, (p.v - v) / len], pitch: Number(p.lookUp) || 0.5, piece: p.id, verb: 'sit' });
        }
        break;
      }
      const n = Math.max(2, Math.round(p.w / (0.62 * k)));
      for (let i = 0; i < n; i++) seat('bench', (i - (n - 1) / 2) * p.w / n, clearKnees(0));
      out.climb.push([...fp, seatY]); break;
    }
    case 'sofa': {
      // a sun lounger is for lying on: no seats across it, just the one along it, the head up the raised back
      // a tattoo chair: sat on at the middle of its couch, facing out, or lain along it with the head at the back rest
      if (p.form === 'tattoochair') {
        seat('chair', 0, 0, { lift: Math.max(0, p.h * 0.66 / k - 0.46), y: eye + Math.max(0, p.h * 0.66 / k - 0.46) * k });
        seat('lie', 0, -p.d / 2 + 0.4 * k, { y: (p.h * 0.66 / k + 0.3) * k, lie: true, verb: 'lie', pitch: 0.15, head: [-fu, -fv], top: (p.h * 0.66 / k + 0.09) * k });
        // the chair that sells (`look.tattoo`): standing at its side you try designs on (panels/room-tattoo.js)
        if (p.tattoo) { const [u, v] = pt(p.w / 2 + 0.45 * k, 0); out.stations.push({ target: p.name, piece: p.id, verb: 'use', u, v, y: 1.0 * k, reach: 1.2 * k, at: [p.u, p.v] }); }
        out.solid.push(fp); break;
      }
      if (p.form === 'lounger') {
        seat('lie', -p.w / 2 + 0.4 * k, 0, { y: 0.62 * k, lie: true, verb: 'lie', pitch: 0.1, head: [fv, -fu], top: 0.4 * k });
        out.climb.push([...fp, 0.4 * k]); break;
      }
      const n = Math.max(2, Math.min(3, Math.round(p.w / (0.62 * k))));
      // `back`: metres from the seat spot back to the back cushions' face (gl/room-mesh.js sofa: -hd + 0.33),
      // so a sitter who leans back rests on them rather than through them (gl/room-people.js)
      const sz = clearKnees(-0.06 * k), back = (sz + p.d / 2) / k - 0.33;
      for (let i = 0; i < n; i++) seat('sofa', (i - (n - 1) / 2) * (p.w - 0.4 * k) / n, sz, { back });
      // lying along it: the head at the left arm, looking across the room; `head` is the way from
      // the feet to the head, `top` what the body lies on
      seat('lie', -p.w / 2 + 0.4 * k, 0, { y: 0.78 * k, lie: true, verb: 'lie', pitch: 0.05, head: [fv, -fu], top: 0.44 * k });
      out.climb.push([...fp, 0.44 * k]); break;
    }
    case 'bed':
      // a press bench: lying on the pad with the eyes under the racked bar (gl/room-decor.js pressbench), and nobody
      // walks over it
      if (p.form === 'pressbench') {
        seat('lie', 0, -p.d / 2 + 0.42 * k, { y: 0.56 * k, lie: true, verb: 'lie', pitch: 0, head: [-fu, -fv], top: 0.45 * k });
        out.solid.push(fp); break;
      }
      // a steel bunk (gl/room-cells.js): two beds, one over the other, and two places to sit on the edge of the lower,
      // looking out of its right side. Its posts and the top bed are in the way of anybody walking over it.
      if (p.form === 'bunk') {
        const x = p.w / 2 - 0.34 * k;
        for (const z of [0.2, -0.45]) seat('bunk', x, z * k, { dir: [su, sv], back: (x + p.w / 2) / k - 0.04 });
        for (const y of [BUNK.low, BUNK.high]) seat('lie', 0, -p.d / 2 + 0.35 * k, { y: (y + 0.32) * k, lie: true, verb: 'lie', pitch: 0.12, head: [-fu, -fv], top: (y + 0.02) * k });
        out.solid.push(fp); break;
      }
      // the head against the wall, the eye on the pillow looking down the bed
      seat('lie', 0, -p.d / 2 + 0.35 * k, { y: (p.form === 'mattress' ? 0.58 : p.form === 'platform' ? 0.88 : 0.75) * k, lie: true, verb: 'lie', pitch: 0.12, head: [-fu, -fv], top: (p.form === 'pod' ? 0.42 : p.form === 'mattress' ? 0.22 : p.form === 'platform' ? 0.5 : p.form === 'ironbed' ? 0.48 : 0.38) * k });
      out.climb.push([...fp, (p.form === 'mattress' ? 0.24 : 0.55) * k]); break;
    case 'screen': {
      // a set on a stand stands on the floor; a flat one hangs on the wall and blocks nothing
      if (p.crt) out.solid.push(fp);
      station(p.crt ? 0.8 : p.mount ? p.mount / k : 1.25, 2.2); break;
    }
    case 'small': out.solid.push(fp); station(0.3, 0.9); break;
    // a shower stall or a wet room is somewhere you walk into: only its tiled back is solid, and its station is
    // where you stand under the head (gl/room-plumbing.js draws the water there). A bath stays a thing you walk round.
    case 'shower': {
      if (p.form === 'bath' || p.form === 'soak') { out.solid.push(fp); station(Math.min(p.h / k, 1.1) * 0.9, 1.1); break; }
      const [a, b2] = [pt(-p.w / 2, -p.d / 2), pt(p.w / 2, -p.d / 2 + 0.06 * k)];
      out.solid.push([Math.min(a[0], b2[0]), Math.max(a[0], b2[0]), Math.min(a[1], b2[1]), Math.max(a[1], b2[1])]);
      const [u, v] = pt(0, 0);
      out.stations.push({ target: p.name, piece: p.id, verb: p.verb, u, v, y: 1.1 * k, reach: 0.9 * k, at: [p.u, p.v] });
      break;
    }
    // a toilet: solid, a station for pee and flush, and a seat over the bowl, which is where `poop` puts
    // you (the server sits you on it by name). Hips just ahead of the cistern; the knees clear the front
    case 'toilet':
      out.solid.push(fp); station(0.5, 1.0);
      seat('toilet', 0, clearKnees(-p.d / 2 + (p.form === 'hung' ? 0.3 : 0.36) * k), { verb: 'poop', y: eye - 0.04 * k });
      break;
    // a thing on a worktop stands in its base's footprint; a hung cabinet has the floor free under it
    case 'top': station(((p.rise || 0) / k) + 0.12, 1.3); if (!p.rise) out.solid.push(fp); break;
    case 'cabinet': if (hungOf(p.arche, p.form)) station(HUNG_AT + 0.3, 1.5); else { out.solid.push(fp); station(1.1, 1.1); } break;
    case 'hob': case 'surface':
      // a corner desk is an L round the corner it stands in (gl/room-office.js): its two runs are solid
      // and the square they hold is free, for the chair; you work at it from that square
      if (p.form === 'pcdesk') {
        out.solid.push(...pieceBoxes(p, k));
        const [u, v] = pt(-0.05 * k, 0.05 * k);
        out.stations.push({ target: p.name, piece: p.id, verb: p.verb, u, v, y: 0.9 * k, reach: 1.3 * k, at: [p.u, p.v] });
        break;
      }
      // a ship's helm: solid all the way round you, and you take it from where the wheel is
      if (isHelm(p.form)) {
        out.solid.push(...pieceBoxes(p, k));
        const [u, v] = pt(0, (consoleOf(p.form).z0 + 0.1) * k);
        out.stations.push({ target: p.name, piece: p.id, verb: p.verb, u, v, y: 1.05 * k, reach: 1.5 * k, at: [p.u, p.v] });
        break;
      }
      // a Cachet: its keypad, and once it's turned the bench, with the keypad at its end to shut it
      if (p.keypad) {
        out.solid.push(fp);
        // on the pad itself (cachetPad), so the hover and the click land on what's drawn
        const pad = cachetPad(p, k), [ku, kv] = pt(pad.x, pad.z + 0.02 * k), keypad = { target: p.name, piece: p.id, verb: 'keypad', u: ku, v: kv, y: pad.y, reach: 1.8 * k, at: [p.u, p.v], pad: true };
        if (p.turned) { const [wu, wv] = pt(-0.3 * k, p.d / 2 + 0.05 * k); out.stations.push({ target: p.turned, piece: p.id, verb: 'workspace', u: wu, v: wv, y: 1.0 * k, reach: 1.3 * k, at: [p.u, p.v] }); }
        out.stations.push(keypad);
        break;
      }
      // a chem lab standing on its own: its bench opens the workspace, as a turned Cachet's does
      if (p.lab) {
        out.solid.push(fp);
        const [wu, wv] = pt(-0.3 * k, p.d / 2 + 0.05 * k);
        out.stations.push({ target: p.name, piece: p.id, verb: 'workspace', u: wu, v: wv, y: 1.0 * k, reach: 1.3 * k, at: [p.u, p.v] });
        break;
      }
      if (p.rise) { station((p.rise / k) + 0.15, 1.3); break; }
      out.solid.push(fp); station(Math.min(p.h / k, 1.1) * 0.9, 1.0); break;
    case 'prop':
      // a cell's door hung as a piece (cellsOf `hung`): across the doorway when it's shut; stood open, only the leaf
      // slid along its track is in the way. ⚠ `ajar` (somebody being put in, plugins/jail) is only drawn: it stays
      // solid, or a walker could step in and be shut in with them.
      if (p.form === 'celldoor') {
        const s = p.state === 'open' ? (p.tip === 'left' ? -1 : 1) * (p.w + CELL_DOOR.slide * k) : 0;
        const [a, b] = [pt(s - p.w / 2, p.state === 'open' ? CELL_DOOR.off * k - 0.03 * k : -0.04 * k), pt(s + p.w / 2, CELL_DOOR.off * k + 0.03 * k)];
        out.solid.push([Math.min(a[0], b[0]), Math.max(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[1], b[1])]);
        break;
      }
      // a slate on the wall is read from in front of it, and nobody walks into it (nor the rest of WALL_PAPERS)
      if (WALL_PAPERS.has(p.form)) { station((p.mount ?? (HUNG_AT * k + p.h / 2)) / k, 1.7); break; }
      // (falls through: any other prop is solid where it stands)
    default: out.solid.push(fp); station(Math.min(p.h / k, 1.1) * 0.9, 1.1);
  }
  // down in a pit, everything a body does with it is that much lower
  if (p.y0) {
    for (const s of out.seats) { s.y += p.y0; if (s.top !== undefined) s.top += p.y0; }
    for (const s of out.stations) s.y += p.y0;
    for (const c of out.climb) c[4] += p.y0;
  }
  return out;
}

// ── a sunken floor ──────────────────────────────────────────────────────────────────────────────
// `spec.pit` is { u0, u1, v0, v1, depth, step }, in metres: a rectangle let into the floor, with a ledge
// (or, with `round`, a circle { cu, cv, r } whose u0..v1 is its bounding square)
// `step` wide all round it at half the depth, so you walk down into it anywhere. How far below the
// room's floor (u, v) is: 0 on the floor, a negative height in the pit. A piece whose middle is on
// the pit's floor stands on it (`y0`); roomLayout lowers its seats and gl/room-mesh.js draws it there.
export function pitFloorAt(S, u, v) {
  const q = S.pit;
  if (q?.round) {
    // a round pit (the Cherry Pit's): the ledge is a ring `step` wide inside the rim
    const dist = Math.hypot(u - q.cu, v - q.cv);
    return dist >= q.r ? 0 : dist < q.r - q.step ? -q.depth : -q.depth / 2;
  }
  if (!q || u <= q.u0 || u >= q.u1 || v <= q.v0 || v >= q.v1) return 0;
  return u > q.u0 + q.step && u < q.u1 - q.step && v > q.v0 + q.step && v < q.v1 - q.step ? -q.depth : -q.depth / 2;
}

// ── a stair between two floors ──────────────────────────────────────────────────────────────────
// docs/proposals/building-stage.md "Stairs". A flight is authored on the room it goes up from, as
// `flags.room.stair` { at: [u, v], climb, w }: `at` is the middle of its bottom step in that room's frame,
// `climb` the wall you face going up ('left', 'right', 'front' or 'back') and `w` its width in metres. It rises
// the room's own height, to the floor of the room the `up` exit reaches, which building-graph.js stacks on it.
// Both rooms get it as an opening (roomOpenings), `kind: 'stair'`, in their own frame: the room below with
// `wall: 'ceiling'` and the flight standing on its floor, the room above with `wall: 'floor'` and the flight
// falling away from its floor through a well (`y0` is where the bottom step is, -rise up there).
//
// On the flight `s` is metres along it from the bottom step and `x` metres across it. The bottom step is
// s 0..going; the last riser is at `len` and the floor above is the top step. `hole` is where the floor above is
// cut from, so nobody climbing hits their head; `cross` is where you go from one room to the other, as your eye
// passes through the floor above.
export const STAIR = Object.freeze({ riser: 0.19, going: 0.27, w: 1.1, rail: 0.05, headroom: 2.05, eye: 1.65, gap: 0.1 });
const CLIMB = Object.freeze({ right: [1, 0], left: [-1, 0], back: [0, 1], front: [0, -1] });
const r3 = (n) => Math.round(n * 1000) / 1000;
// A SPIRAL: `spiral: 'left'` or `'right'` (the side its newel is on as you climb, in the frame's x: 'left' is +x)
// and `r`, the radius of the line walked up it from the newel's centre. Then `s` is metres round that line and `x`
// metres off it, as on a straight flight, so everything below that works in [s, x] works on both. Past either end
// the line runs on straight along its tangent, so the step off the top (or onto the bottom) is a straight one.
// It must turn less than once (len < 2πr), or one spot would be two places on it.
// A SHIP'S LADDER: `form: 'companion'` (a steep stair of open treads, 50 to 75 degrees) or `'ladder'` (rungs, 70 to 88)
// and `pitch` in degrees. Its rise per step is LADDER[form].riser and its going follows from the pitch, so a ladder up
// 3 m runs 0.5 m along the floor. Its well is a hatch: cut from `well0`, behind the foot, where the climber's body is,
// to the top, so you climb through it and don't hit your head on its edge. `hatch` is { lid, coaming }: the lid
// ('hinged', 'flush' or 'panel', a piece of the floor's own finish) and the coaming's height over the floor above.
// docs/proposals/echelon-ladders.md
export const LADDER = Object.freeze({
  companion: { riser: 0.24, pitch: [50, 75, 65], w: [0.5, 1.2, 0.7], back: 0.55 },
  ladder: { riser: 0.3, pitch: [70, 88, 80], w: [0.45, 0.9, 0.55], back: 0.65 },
  climb: 0.6,   // metres a second up or down a steep one, whatever the walk's pace
});
const LIDS = new Set(['hinged', 'flush', 'panel']);
export function stairSpecOf(v) {
  if (!v || typeof v !== 'object' || !Array.isArray(v.at) || v.at.length !== 2 || !v.at.every(Number.isFinite) || !CLIMB[v.climb]) return null;
  const Lf = LADDER[v.form];
  if (Lf && v.form !== 'climb') {
    const pitch = clampN(v.pitch, Lf.pitch[0], Lf.pitch[1], Lf.pitch[2]);
    const out = { at: [v.at[0], v.at[1]], climb: v.climb, form: v.form, pitch, w: clampN(v.w, Lf.w[0], Lf.w[1], Lf.w[2]), going: r3(Lf.riser / Math.tan(pitch * DEG)) };
    const h = v.hatch && typeof v.hatch === 'object' ? v.hatch : {};
    out.hatch = { lid: LIDS.has(h.lid) ? h.lid : 'hinged', coaming: clampN(h.coaming, 0, 0.4, 0.1) };
    return out;
  }
  const out = { at: [v.at[0], v.at[1]], climb: v.climb, w: clampN(v.w, 0.7, 3, STAIR.w), going: clampN(v.going, 0.22, 0.35, STAIR.going) };
  if (v.spiral === 'left' || v.spiral === 'right') { out.spiral = v.spiral === 'left' ? 1 : -1; out.r = clampN(v.r, 0.6, 3, 1); }
  // `headroom`: clear height over the last tread under the floor above, so the well opens sooner (up to 3 m)
  if (Number.isFinite(v.headroom)) out.headroom = clampN(v.headroom, STAIR.headroom, 3, STAIR.headroom);
  return out;
}
// A flight's numbers for a rise: as many risers as keep each under STAIR.riser
export function flightOf(st, rise) {
  if (LADDER[st.form]) return ladderOf(st, rise);
  const n = Math.max(2, Math.ceil(rise / STAIR.riser - 1e-6)), going = st.going || STAIR.going, len = r3((n - 1) * going), [du, dv] = CLIMB[st.climb];
  const hole = r3(Math.max(0, Math.min(len - 1, (Math.ceil((rise - (st.headroom || STAIR.headroom)) / (rise / n)) - 1) * going)));
  const cross = r3(Math.min(len - 0.4, Math.max(hole + 0.6, len * (rise - STAIR.eye) / rise)));
  const f = { foot: [st.at[0], st.at[1]], climb: [du, dv], w: st.w, rise: r3(rise), n, going, len, hole, cross };
  if (st.spiral) { f.spiral = st.spiral; f.r = st.r; }
  const h = flightAt(f, len, 0);
  return { ...f, head: [r3(h[0]), r3(h[1])] };
}
// A ladder's numbers: its rungs (or treads) at LADDER[form].riser, the floor above its last. `hole` is 0, so the
// walk takes the whole of it in both rooms; `well0` is where the hatch is cut from, back behind the foot.
function ladderOf(st0, rise) {
  const st = Number.isFinite(st0.going) && st0.w ? st0 : stairSpecOf(st0) || st0, Lf = LADDER[st.form], n = Math.max(2, Math.ceil(rise / Lf.riser - 1e-6)), going = st.going, len = r3((n - 1) * going), [du, dv] = CLIMB[st.climb];
  const cross = r3(len * Math.max(0.2, Math.min(0.8, (rise - STAIR.eye) / rise)));
  const f = { foot: [st.at[0], st.at[1]], climb: [du, dv], w: st.w, rise: r3(rise), n, going, len, hole: 0, cross, form: st.form, pitch: st.pitch, well0: r3(-Lf.back), hatch: st.hatch };
  return { ...f, head: [r3(st.at[0] + du * len), r3(st.at[1] + dv * len)] };
}
// How fast a walker goes along the floor at [u, v]: 1 off a ladder, and on one (form) as slow as keeps the climb
// to LADDER.climb a second at `walk` metres a second along the floor (room-walk.js)
export function climbPace(L, u, v, walk) {
  for (const o of stairsOf(L.spec)) {
    if (!o.form) continue;
    const [s, x] = flightLocal(o, u, v);
    if (Math.abs(x) <= o.w / 2 + 0.05 && s >= -0.02 && s <= o.len + 0.05) return Math.min(1, LADDER.climb * o.len / (o.rise * walk));
  }
  return 1;
}
// a room's stairs: its building's stair openings (roomOpenings)
export const stairsOf = (S) => (S?.openings || []).filter((o) => o.kind === 'stair' && Array.isArray(o.foot) && Array.isArray(o.climb));
// AN OPEN WELL (`flags.room.well`): { wall: 'floor'|'ceiling', box: [u0, u1, v0, v1], to } a hole through to the room below
// or above, with a rail round it up top, for a space two decks high: an engine room's gallery over its plates. Both rooms
// carry it, each in its own frame, so the one rectangle is cut twice. The way between them is a ladder or a stair of its own.
export const wellOf = (S, wall) => (S?.well && S.well.wall === wall ? [S.well.box] : []);
// a spiral's newel centre and turn: the centre is r off the bottom step along +x ('left') or -x ('right')
const rotV = ([a, b], t) => [a * Math.cos(t) - b * Math.sin(t), a * Math.sin(t) + b * Math.cos(t)];
function spiralOf(o) {
  const [cu, cv] = o.climb, k = o.spiral, R = o.r, n = [-cv, cu];
  return { k, R, c: [o.foot[0] + n[0] * k * R, o.foot[1] + n[1] * k * R], a0: [-n[0] * k, -n[1] * k], sweep: o.len / R };
}
// The way the flight goes at `s`, as [du, dv]: its climb on a straight one; round a spiral, its tangent there
export function flightDir(o, s) {
  if (!o.spiral) return [o.climb[0], o.climb[1]];
  const { k, sweep } = spiralOf(o);
  return rotV(o.climb, k * Math.max(0, Math.min(sweep, s / o.r)));
}
// The point [u, v] at `s` along flight `o` and `x` across it (the inverse of flightLocal)
export function flightAt(o, s, x = 0) {
  const [cu, cv] = o.climb;
  if (!o.spiral || s <= 0) return [o.foot[0] + cu * s - cv * x, o.foot[1] + cv * s + cu * x];
  const { k, R, c, a0, sweep } = spiralOf(o);
  if (s >= o.len) {
    const e = flightAt(o, o.len - 1e-9, x), [tu, tv] = rotV(o.climb, k * sweep), d = s - o.len;
    return [e[0] + tu * d, e[1] + tv * d];
  }
  const rad = R - k * x, a = rotV(a0, k * s / R);
  return [c[0] + a[0] * rad, c[1] + a[1] * rad];
}
// [s, x] of a point [u, v] on flight `o`; x runs as the room kit's frame() turns it (gl/room-kit.js)
export function flightLocal(o, u, v) {
  const straight = (f, cl, s0) => { const du = u - f[0], dv = v - f[1], [cu, cv] = cl; return [s0 + du * cu + dv * cv, -du * cv + dv * cu]; };
  if (!o.spiral) return straight(o.foot, o.climb, 0);
  const { k, R, c, a0, sweep } = spiralOf(o), du = u - c[0], dv = v - c[1], rad = Math.hypot(du, dv);
  // how far round from the bottom step, in the way it turns, with the open sector split between the two ends
  let t = k * Math.atan2(a0[0] * dv - a0[1] * du, a0[0] * du + a0[1] * dv);
  const gap = Math.max(0, 2 * Math.PI - sweep);
  if (t < -gap / 2) t += 2 * Math.PI;
  if (t < 0) return straight(o.foot, o.climb, 0);
  if (t > sweep) return straight(flightAt(o, o.len, 0), rotV(o.climb, k * sweep), o.len);
  return [t * R, k * (R - rad)];
}
// [u0, u1, v0, v1] covering s0..s1 along the flight and x0..x1 across it (round a spiral, the box round that piece of it)
export function flightBox(o, s0, s1, x0, x1) {
  const ps = [];
  const steps = o.spiral ? Math.max(1, Math.ceil(Math.abs(s1 - s0) / (o.r * 0.1))) : 1;
  for (let i = 0; i <= steps; i++) { const s = s0 + (s1 - s0) * i / steps; ps.push(flightAt(o, s, x0), flightAt(o, s, x1)); }
  return [Math.min(...ps.map((p) => p[0])), Math.max(...ps.map((p) => p[0])), Math.min(...ps.map((p) => p[1])), Math.max(...ps.map((p) => p[1]))].map(r3);
}
// the well cut in the floor above: over the flight from `hole` to the top, and STAIR.gap past its sides
export const wellBox = (o) => flightBox(o, o.well0 ?? o.hole, o.len, -o.w / 2 - STAIR.gap, o.w / 2 + STAIR.gap);
// the well as rectangles to cut: one on a straight flight, a ring of short pieces round a spiral
export function wellBoxes(o) {
  if (!o.spiral) return [wellBox(o)];
  const g = o.w / 2 + STAIR.gap, n = Math.max(2, Math.ceil((o.len - o.hole) / (o.r * 0.3))), out = [];
  for (let i = 0; i < n; i++) out.push(flightBox(o, o.hole + (o.len - o.hole) * i / n, o.hole + (o.len - o.hole) * (i + 1) / n, -g, g));
  return out;
}
// A SPIRAL'S WELL AS A TRUE ARC. The rectangles of wellBoxes overlap the ring at every corner, so a floor cut by
// them is ragged and shows the room below past the treads. Here the square round the newel is taken out of `rect`
// (`box`) and filled again as a fan of quads round the newel, cut from hole to len between the ring's two radii,
// so the hole is the ring and nothing else. Each quad is [u, v] x4 wound as `lay` winds a floor (counter-clockwise).
export function spiralCut(o, rect) {
  const { k, R, c, a0 } = spiralOf(o), g = o.w / 2 + STAIR.gap, r0 = R - g, r1 = R + g, m = r1 + 0.05, TAU = 2 * Math.PI;
  const box = [Math.max(rect[0], c[0] - m), Math.min(rect[1], c[0] + m), Math.max(rect[2], c[1] - m), Math.min(rect[3], c[1] + m)];
  const base = Math.atan2(a0[1], a0[0]), t0 = o.hole / R, t1 = Math.min(o.len / R, TAU);
  const tOf = (th) => ((k * (th - base)) % TAU + TAU) % TAU;
  const stops = new Set([t0, t1]);
  for (let i = 0; i <= 72; i++) stops.add(TAU * i / 72);
  for (const u of [box[0], box[1]]) for (const v of [box[2], box[3]]) stops.add(tOf(Math.atan2(v - c[1], u - c[0])));
  const ts = [...stops].sort((a, b) => a - b);
  const edge = (th) => {
    const dx = Math.cos(th), dy = Math.sin(th);
    const tx = dx > 1e-9 ? (box[1] - c[0]) / dx : dx < -1e-9 ? (box[0] - c[0]) / dx : Infinity;
    const ty = dy > 1e-9 ? (box[3] - c[1]) / dy : dy < -1e-9 ? (box[2] - c[1]) / dy : Infinity;
    return Math.max(0, Math.min(tx, ty));
  };
  const P = (th, r) => { const e = edge(th), q = r === null ? e : Math.min(r, e); return [r3(c[0] + Math.cos(th) * q), r3(c[1] + Math.sin(th) * q)]; };
  const quads = [];
  for (let i = 0; i < ts.length - 1; i++) {
    const ta = ts[i], tb = ts[i + 1];
    if (tb - ta < 1e-6) continue;
    const tm = (ta + tb) / 2, well = tm > t0 && tm < t1;
    let lo = base + k * ta, hi = base + k * tb;
    if (lo > hi) [lo, hi] = [hi, lo];
    for (const [ra, rb] of well ? [[0, r0], [r1, null]] : [[0, null]]) {
      if (rb !== null && ra >= rb) continue;
      if (ra > 0 && ra >= Math.min(edge(lo), edge(hi))) continue;
      quads.push([P(lo, ra), P(lo, rb), P(hi, rb), P(hi, ra)]);
    }
  }
  return { box: box.map(r3), quads };
}
// [u0, u1, v0, v1] less each hole in it, as rectangles: the strips either side of a hole, then the pieces before
// and after it between them. A floor and a ceiling are laid this way round a stair's well.
export function cutRects(r, holes) {
  let out = [r];
  for (const h of holes) {
    const next = [];
    for (const q of out) {
      if (h[0] >= q[1] || h[1] <= q[0] || h[2] >= q[3] || h[3] <= q[2]) { next.push(q); continue; }
      const a = Math.max(q[0], h[0]), b = Math.min(q[1], h[1]);
      if (a > q[0]) next.push([q[0], a, q[2], q[3]]);
      if (b < q[1]) next.push([b, q[1], q[2], q[3]]);
      if (h[2] > q[2]) next.push([a, b, q[2], h[2]]);
      if (h[3] < q[3]) next.push([a, b, h[3], q[3]]);
    }
    out = next;
  }
  return out.filter((q) => q[1] - q[0] > 1e-3 && q[3] - q[2] > 1e-3);
}
// A spiral's rails as solid posts: the newel round its middle and a post every so often down the outer edge
function spiralSolids(o, a, b) {
  const { k, R, c } = spiralOf(o), hw = o.w / 2, out = [], nw = 0.18;   // the drawn newel's collar (room-mesh.js drawSpiral), not the open core round it
  out.push([c[0] - nw, c[0] + nw, c[1] - nw, c[1] + nw].map(r3));
  // below, the outer edge; above, both edges of the ring cut in the floor
  // above, the well has no balustrade (only the flight's own handrail comes up), so nothing stands round it
  const xs = o.wall === 'floor' ? [] : [-k * (hw + STAIR.rail / 2)], q = 0.07;
  for (const xo of xs) for (let s = a; s <= b + 1e-6; s += 0.22) {
    const p = flightAt(o, s, xo), box = [p[0] - q, p[0] + q, p[1] - q, p[1] + q].map(r3);
    // below, a baluster stands on its tread, not the floor: up where the treads are over your head you walk under it
    if (o.wall === 'ceiling') { const ty = flightY(o, s, true) - (o.y0 || 0); box.y = [ty - 0.15, ty + 1.0]; }
    out.push(box);
  }
  return out;
}
// The height of the flight's going at `s`, in its room's frame: each step's tread (`stepped`), or the line up
// their noses that an eye walks, so climbing doesn't jolt. Null off the flight.
export function flightY(o, s, stepped = false) {
  if (s < -1e-3 || s > o.len + 1e-3) return null;
  const riser = o.rise / o.n;
  const y = stepped ? (s >= o.len ? o.rise : (Math.floor(s / o.going) + 1) * riser) : o.rise * Math.max(0, Math.min(1, s / o.len));
  return o.y0 + y;
}
// how much of the flight is walked in this room: from the bottom step below, from the foot of the well above
const flightSpan = (o) => (o.wall === 'ceiling' ? [0, o.len] : [o.hole, o.len]);
// The ground on a flight under [u, v], or null when it's not on one
// `y`, when given, is the height the walker stands at now: a flight well over it is overhead, not underfoot.
const STEP_UP = 0.6;
const overhead = (o, s, y) => Number.isFinite(y) && o.wall === 'ceiling' && flightY(o, s) - (o.y0 || 0) > y + STEP_UP;
// ⚠ IN A STAIRWELL THE FLIGHT DOWN LIES RIGHT UNDER THE FLIGHT UP (the Yards' tenement, Tunstall Buildings), so a spot
// can be on both. The one you're on is the one nearest your height. Until 2026-12-28 it was the first in the list, and
// walking up one of those took you for being on the flight below and sent you down it.
// With no height to go by it's still the first.
function stairGround(S, u, v, stepped, y) {
  let g = null, off = Infinity;
  for (const o of stairsOf(S)) {
    const [s, x] = flightLocal(o, u, v), [a, b] = flightSpan(o);
    if (Math.abs(x) <= o.w / 2 && s >= a - 1e-3 && s <= b + 1e-3 && !overhead(o, s, y)) {
      const h = flightY(o, s), d = Number.isFinite(y) ? Math.abs(h - y) : 0;
      if (d < off) { off = d; g = stepped ? flightY(o, s, true) : h; }
    }
  }
  return g;
}

// Whether the end of a straight flight, at `s` along it, has another flight the other way over it or under it
function stackedAt(S, o, s) {
  const p = flightAt(o, s, 0);
  return stairsOf(S).some((q) => {
    if (q === o || !q.dir || q.wall === o.wall || q.form || q.spiral) return false;
    const [t, x] = flightLocal(q, p[0], p[1]), [a, b] = flightSpan(q);
    return Math.abs(x) < q.w / 2 && t > a - 0.05 && t < b + 0.05;
  });
}

// ── the layout ──────────────────────────────────────────────────────────────────────────────────
// Where a body can stand and sit, and what's in the way. Returns what booth-mesh.js's boothLayout
// always has: seats (each with its eye in the host's frame, a yaw and a pitch), stations, `solid`
// [u0, u1, v0, v1] and `climb` [u0, u1, v0, v1, y] boxes, world()/local(), the walkable bounds, a
// body's radius and groundAt; plus `placed`, the furnished pieces where they stand.
export function roomLayout(spec, pieces = []) {
  const w = spec.w || 4, d = spec.d || 5, h = spec.h || 2.6, floor = spec.floor || 0;
  const yaw = (spec.face || 0) * DEG, f = [Math.sin(yaw), 0, Math.cos(yaw)], r = [-Math.cos(yaw), 0, Math.sin(yaw)];
  const at = [spec.at?.[0] || 0, floor, spec.at?.[1] || 0];
  const world = (u, v, y) => [at[0] + r[0] * u - f[0] * v, floor + y, at[2] + r[2] * u - f[2] * v];
  const local = (p) => { const q = [p[0] - at[0], p[2] - at[2]]; return [q[0] * r[0] + q[1] * r[2], -(q[0] * f[0] + q[1] * f[2]), p[1] - floor]; };
  const S = { ...spec, w, d, h };
  const seats = [], stations = [], solid = [], climb = [], placed = [];
  const A = annexFrame(S);
  // a partition is a wall standing in the room, and a stairwell is a hole nobody walks into
  for (const q of S.walls || []) solid.push(q.slice(0, 4));
  for (const q of S.yard?.solids || []) solid.push(q.slice(0, 4));   // what the building's model stands in its yard
  for (const st of S.stairs || []) solid.push(st.box);
  for (const b of wellOf(S, 'floor')) solid.push(b.slice());
  // A flight to the next floor (stairsOf): a rail down each side and the end you can't step off, the top below
  // and the foot of the well above, so the flight is a lane you walk into from one end. One you can't take
  // (a one-way stair seen from the end it doesn't go from) is solid.
  for (const o of stairsOf(S)) {
    const hw = o.w / 2, rt = STAIR.rail, [a, b] = flightSpan(o);
    // a ladder's hatch runs back behind its foot, where the climber's body goes: above, that strip is open to the deck below
    if (o.form && o.wall === 'floor') solid.push(flightBox(o, o.well0, -0.22, -hw - STAIR.gap, hw + STAIR.gap));   // short of the foot by a body's radius, since the walk puts you on the rungs' line
    if (!o.dir) { if (o.spiral) solid.push(...wellBoxes(o)); else solid.push(flightBox(o, a, b, -hw - rt, hw + rt)); continue; }
    if (o.spiral) solid.push(...spiralSolids(o, a, b));
    else solid.push(flightBox(o, a, b, hw, hw + rt), flightBox(o, a, b, -hw - rt, -hw));
    // ⚠ Round a spiral the cap's chord runs at an angle, and one axis-aligned box over it is a w-by-w square: an
    // invisible wall round the Embassy's spiral. So a spiral's cap is a row of small posts along the chord.
    if (o.spiral && o.wall === 'floor') continue;   // an open well: nothing drawn round it, so nothing to bump into
    if (o.spiral) {
      const sc = o.wall === 'ceiling' ? b + rt / 2 : a - rt / 2, q = rt / 2 + 0.02;
      for (let x = -hw - rt / 2; x <= hw + rt / 2 + 1e-6; x += 0.12) {
        const p = flightAt(o, sc, x), box = [p[0] - q, p[0] + q, p[1] - q, p[1] + q].map(r3);
        if (o.wall === 'ceiling') box.y = [o.rise - 0.2, o.rise + 1.0];   // the top's rail, up at the floor above
        solid.push(box);
      }
    } else if (!o.form) {
      const box = o.wall === 'ceiling' ? flightBox(o, b, b + rt, -hw - rt, hw + rt) : flightBox(o, a - rt, a, -hw - rt, hw + rt);
      // ⚠ In a stairwell, where one flight lies over the other (stairGround), each one's end rail stood across the other
      // at every height: you stuck 2 m up the flight up, and couldn't step off the landing onto the flight down. There,
      // the rail over the well's foot is under the floor, and the one at the top of the flight up is at the floor above.
      if (stackedAt(S, o, o.wall === 'ceiling' ? b : a)) box.y = o.wall === 'ceiling' ? [o.rise - 0.2, o.rise + 1.0] : [-o.rise, 0];
      solid.push(box);
    }
    // (a ladder has no end rail: its run is too short to keep a body's radius off one and still reach the crossing line.
    // Above, its hatch box stops you behind the foot; below, you're through the hatch before you reach the top)
  }
  // a column or a planter the room's finish stands on the floor (gl/room-decor.js)
  for (const q of decorSolids(S)) solid.push(q);
  // what's built in: nobody walks through the kitchen's units
  if (S.plan) for (const q of [S.plan.counter, S.plan.ret, S.plan.run]) if (q) solid.push(q);
  // what stands on the floor first, so a kettle has its worktop to go on
  for (const pc of [...pieces].sort((a, b) => (a.spot?.on ? 1 : 0) - (b.spot?.on ? 1 : 0))) {
    if (pc.seats || pc.stations || pc.solid || pc.climb) {
      // a fitted piece: its own boxes and seats, already in the room's frame
      for (const s of pc.seats || []) seats.push({ ...s, piece: s.piece ?? pc.id });
      for (const st of pc.stations || []) stations.push({ ...st, piece: st.piece ?? pc.id });
      solid.push(...(pc.solid || [])); climb.push(...(pc.climb || []));
      continue;
    }
    const arche = ARCHETYPES[pc.arche] ? pc.arche : 'prop';
    let where;
    const base = pc.spot?.on === 'counter' ? counterBase(S) : pc.spot?.on ? placed.find((q) => q.id === pc.spot.on) : null;
    if (base) {
      // on a worktop: `x` along its base, set back to the base's middle, standing on its top
      const k = unitsPerM(S), [fu, fv] = facing(base.turn), su = -fv, sv = fu, x = (Number(pc.spot.x) || 0) * k, [w, d, h] = (pc.dims || dimsOf(arche)).map((n) => n * k);
      where = { u: base.u + su * x, v: base.v + sv * x, turn: base.turn + (pc.spot.turn || 0), w, d, h, wall: null, rise: base.h, on: base.id, ...(spotLift(S, pc.spot, h, k) ? { lift: spotLift(S, pc.spot, h, k) } : {}) };
    } else if (pc.annex && A) {
      where = resolveSpot(A.spec, pc.spot, pc.dims || dimsOf(arche));
      where.u += A.cu; where.v += A.v0;
    } else where = resolveSpot(S, pc.spot, pc.dims || dimsOf(arche));
    // a hob, sink or counter stood in the kitchen run is built to the run's depth, so its front lines up with the units
    const RP = S.plan?.run;
    if (RP && !base && !pc.annex && where.wall === 'right' && pc.form !== 'microwave' && (arche === 'hob' || arche === 'sink' || (arche === 'surface' && pc.form === 'counter'))
      && where.v > RP[2] - 0.05 && where.v < RP[3] + 0.05) {
      // it stands 2 cm off the wall (resolveSpot), so it takes the run's depth less that
      const D = RP[1] - RP[0] - 0.02 * unitsPerM(S);
      if (D > where.d) { where.u -= (D - where.d) / 2; where.d = D; }
    }
    // a stage or a runway stands at the floor's level even where it runs out over a pit
    const y0 = (base ? base.y0 || 0 : RAISED.has(pc.form) ? 0 : pitFloorAt(S, where.u, where.v)) + (where.lift || 0);
    const p = { ...pc, arche, ...where, verb: pc.verb || ARCHETYPES[arche].verb, crt: !!pc.crt, ...(y0 ? { y0 } : {}) };
    placed.push(p);
    const c = contribute(S, p);
    // a stage's solids are marked, so a dancer's way (dancersWay) can cross them where nobody else's does
    if (CLUB_STAGES.includes(p.form) || p.form === 'stage' || p.form === 'runway') for (const q of c.solid) q.stage = true;
    seats.push(...c.seats); stations.push(...c.stations); solid.push(...c.solid); climb.push(...c.climb);
  }
  joinRuns(placed);
  // the seats numbered within their kind, as the suite's always were
  const nth = {};
  for (const s of seats) s.i = s.i ?? (nth[s.kind] = (nth[s.kind] ?? -1) + 1);
  const yawTo = (dir) => Math.atan2(dir[0], dir[2]);
  for (const s of seats) {
    s.eye = world(s.u, s.v, s.y);
    if (s.look) { const t = world(s.look[0], s.look[1], s.y); s.yaw = Math.atan2(t[0] - s.eye[0], t[2] - s.eye[2]); }
    else if (s.dir) s.yaw = yawTo([r[0] * s.dir[0] - f[0] * s.dir[1], 0, r[2] * s.dir[0] - f[2] * s.dir[1]]);
  }
  // the floor under a walker: the top of whatever they've climbed onto, felt a little past its edge,
  // and otherwise the room's floor or the pit let into it (`baseAt`, where a figure's feet go)
  const ft = unitsPerFt(S), edge = 0.3 * ft;
  // (on a stair, the tread under a figure's feet, and the line up the treads under a walker's eye)
  // (in a room cut in rock, off its deck, the rock: room-cave.js)
  const flat = S.cave ? (u, v) => caveFloor(S.cave, u, v, caveDoors) : (u, v) => pitFloorAt(S, u, v), caveDoors = S.cave ? doorwaysOf(S) : null;
  const baseAt = (u, v, at) => stairGround(S, u, v, true, at) ?? flat(u, v);
  const groundAt = (u, v, at) => {
    let y = stairGround(S, u, v, false, at) ?? flat(u, v);
    for (const q of climb) { if (q.from != null && !(at >= q.from)) continue; const [a, b, c, e, t] = q; if (u > a - edge && u < b + edge && v > c - edge && v < e + edge) y = Math.max(y, t); }
    return y;
  };
  const m = 0.9 * ft, radius = 0.6 * ft, bounds = [-w / 2 + m, w / 2 - m, m, d - m];
  // an en-suite is a second rectangle to walk in, joined to the room by the strip through its door,
  // and so is a balcony
  const rects = S.hull ? hullRects(S, ft) : S.cave ? caveRects(S.cave, d, m, radius, doorwaysOf(S)) : [bounds];
  if (S.balcony) {
    const [a, b] = S.balcony.door, [u0, u1] = S.balcony.u, rail = 0.25;
    rects.push([a + radius, b - radius, -WALL_T - rail, m + 0.02], [u0 + rail, u1 - rail, -WALL_T - S.balcony.d + rail, -WALL_T - 0.02]);
    if (S.balcony.wrap) {
      // round three sides (`sides`) the deck stops where the building's back face is; round all four it goes behind
      const vO = -WALL_T - S.balcony.d + rail, vB = S.balcony.sides ? S.balcony.wrap - rail : S.balcony.wrap + S.balcony.d - rail, side = w / 2 + WALL_T + 0.02;
      rects.push([side, u1 - rail, vO, vB], [u0 + rail, -side, vO, vB]);
      if (!S.balcony.sides) rects.push([u0 + rail, u1 - rail, S.balcony.wrap + 0.02, vB]);
    }
  }
  if (A) {
    const [a, b] = S.annex.door, e = 0.02;
    rects.push([a + radius, b - radius, d - m - e, A.v0 + m + e], [A.u0 + m, A.u1 - m, A.v0 + m, A.v0 + S.annex.d - m]);
  }
  // a building's open doorways (docs/proposals/building-stage.md): a strip through the wall and a step
  // past it, far enough that openingCrossed sees you go through; through a flat's back wall, the hall
  // beside its en-suite first (hallOf)
  for (const o of doorwaysOf(S)) {
    const hall = hallOf(S, o);
    if (hall) rects.push([hall.a + m, hall.b - m, d - m - 0.02, hall.v1 - m + 0.02]);
    rects.push(openingStrip(S, o, m, radius));
  }
  // a flight's lane, walkable to the room's wall where it stands against one, and on to the floor past its open end
  for (const o of stairsOf(S)) if (o.dir) { const [a, b] = flightSpan(o), e = 0.02; rects.push(flightBox(o, a - (o.wall === 'ceiling' ? e : 0), b + (o.wall === 'floor' ? e : 0), -o.w / 2, o.w / 2)); }
  // a wing's floor, in this room's frame (room-stage.js wingRects): the room goes on into it through the whole wall
  for (const q of S.wingRects || []) rects.push([q[0] + radius, q[1] - radius, q[2] + radius, q[3] - radius]);
  for (const q of S.wingStrips || []) rects.push(q);   // and the way through each of its own doorways
  // (a lift car's buttons aren't stations: they're on the hologram off its panel, room-lift.js)
  const outer = rects.reduce((o, q) => [Math.min(o[0], q[0]), Math.max(o[1], q[1]), Math.min(o[2], q[2]), Math.max(o[3], q[3])], bounds);
  return { spec: S, w, d, h, floor, f, r, at, yaw, world, local, seats, stations, solid, climb, placed,
    bounds, rects, outer, annex: A, radius, unit: S.unit === 'ft' ? 'ft' : 'm', ft, groundAt, baseAt };
}
// ── kitchen runs (docs/proposals/kitchen-modules.md) ───────────────────────────────────────────────
// Kitchen modules on one line, facing one way, whose sides touch are a run: one worktop over them all. Each module
// is told which of its sides has a neighbour (`run.l`, `run.r`, looking at its front) and the run's worktop, the first
// unit's (`run.top`), so gl/room-mesh.js draws the top without a lip between units and the carcass's end only where
// the run ends. Nothing about a run is stored: it's found again every time the room is laid.
export function joinRuns(placed) {
  const mods = placed.filter((p) => p.arche === 'surface' && p.form === 'module' && !p.on);
  if (!mods.length) return;
  const tol = 0.04;
  const turnOf = (p) => ((Math.round(p.turn || 0) % 360) + 360) % 360;
  // which side of p that o touches: 1 its right, -1 its left, 0 not at all
  const touch = (p, o) => {
    if (o === p || turnOf(o) !== turnOf(p)) return 0;
    const [fu, fv] = facing(p.turn), du = o.u - p.u, dv = o.v - p.v;
    const back = du * fu + dv * fv, side = du * -fv + dv * fu;
    if (Math.abs(back + (p.d - o.d) / 2) > tol || Math.abs(Math.abs(side) - (p.w + o.w) / 2) > tol) return 0;
    return side > 0 ? 1 : -1;
  };
  for (const p of mods) p.run = { l: false, r: false, top: p.worktop || null };
  for (const p of mods) for (const o of mods) { const t = touch(p, o); if (t > 0) p.run.r = true; else if (t < 0) p.run.l = true; }
  // the run's worktop: from each run's left end, every unit takes the first top a unit in it names
  for (const p of mods) {
    if (p.run.l) continue;
    const seen = [];
    for (let cur = p; cur && !seen.includes(cur); cur = mods.find((o) => touch(cur, o) > 0)) seen.push(cur);
    const top = seen.find((m) => m.run.top)?.run.top || null;
    for (const m of seen) m.run.top = top;
  }
}

// The studio's counter as a worktop, for `{ on: 'counter', x }`: `x` along it from its middle, and
// whatever stands on it faces the kitchen.
function counterBase(S) {
  const c = S.plan?.counter;
  return c ? { id: 'counter', u: (c[0] + c[1]) / 2, v: (c[2] + c[3]) / 2, turn: 90, w: c[3] - c[2], h: STUDIO.top } : null;
}

// ── a building's doorways ───────────────────────────────────────────────────────────────────────
// `spec.openings` is [{ wall, a, b, kind, dir, to }] from roomOpenings (client/shared/building-graph.js):
// `a` and `b` are u on the front and back walls and v on the side walls. Only an open door (`kind`
// 'door' with a `dir`) is walked through; the rest are wall for now.
export const OPENING_STEP = 0.6;   // how far past the wall the strip runs, metres
// A room's spec with its building's openings on it. A doorway wins over a window: the middle room of a
// chain has a door in its window wall, and a pane it would cut into goes. A room left with no pane is
// `windowless`, so the mesh doesn't put its default one back.
const PANE_GAP = 0.08;   // the mullion between a glass wall and a door cut into it
export function withDoorways(S, openings) {
  const open = openings.filter((o) => (o.kind === 'door' || o.kind === 'front') && o.dir);
  const clash = (q) => open.some((o) => o.wall === q.wall && o.a < q.b && o.b > q.a);
  const panes = S.windows?.length ? S.windows : S.window ? [{ wall: 'front', a: S.window[0], b: S.window[1], y0: S.window[2], y1: S.window[3], kind: 'sash' }] : [];
  // a sash window a door runs into goes, but a glass wall is cut round the door: the pieces either side stay,
  // as the balcony door's do, so a lobby's street door stands in its glass front instead of taking it all
  const keep = [];
  for (const q of panes) {
    if (!clash(q)) { keep.push(q); continue; }
    if (q.kind !== 'curtain' && q.kind !== 'open') continue;
    let parts = [[q.a, q.b]];
    for (const o of open) if (o.wall === q.wall) parts = parts.flatMap(([a, b]) => (o.a < b && o.b > a ? [[a, o.a - PANE_GAP], [o.b + PANE_GAP, b]] : [[a, b]]));
    for (const [a, b] of parts) if (b - a >= 0.3) keep.push({ ...q, a: +a.toFixed(3), b: +b.toFixed(3) });
  }
  const out = { ...S, openings, windows: keep };
  if (!keep.length) out.windowless = true;
  // a real flight down from this floor takes the place of the dark well `doors.down` draws on its own
  if (out.stairs && openings.some((o) => o.kind === 'stair' && o.wall === 'floor')) delete out.stairs;
  if (out.stairs) {
    out.stairs = out.stairs.map((st) => wellClear(out, st, open)).filter(Boolean);
    if (!out.stairs.length) delete out.stairs;
  }
  return out;
}
// THE DARK WELL NEVER STANDS IN A DOORWAY. `doors.down` lines two floors up across as well as saying where the well is
// drawn, so eight landings had theirs over the front door and you couldn't walk through it (2026-12-25). One that leaves
// a doorway less than its whole width a step in slides back from the front wall till it's clear, and one with nowhere to
// go isn't drawn.
const WELL_CLEAR = 0.65;   // the floor kept clear inside a doorway, metres
function wellClear(S, st, open) {
  const hu = S.w / 2, n = Math.floor((S.d - (st.box[3] - st.box[2])) / 0.05);
  const strips = open.map((o) => (o.wall === 'front' ? [o.a, o.b, 0, WELL_CLEAR] : o.wall === 'back' ? [o.a, o.b, S.d - WELL_CLEAR, S.d]
    : o.wall === 'left' ? [-hu, WELL_CLEAR - hu, o.a, o.b] : [hu - WELL_CLEAR, hu, o.a, o.b]));
  // nor on a flight up from this floor, or across the lane beside it
  for (const o of stairsOf(S)) { const [a, b] = flightSpan(o), k = o.w / 2 + STAIR.rail + 0.4; strips.push(flightBox(o, a - 0.4, b + 0.4, -k, k)); }
  const clear = (b) => strips.every((q) => q[1] <= b[0] || q[0] >= b[1] || q[3] <= b[2] || q[2] >= b[3]);
  if (clear(st.box)) return st;
  for (let i = 0; i <= n; i++) {
    const dv = i * 0.05 - st.box[2], box = [st.box[0], st.box[1], +(st.box[2] + dv).toFixed(3), +(st.box[3] + dv).toFixed(3)];
    // back from where it is first, then anywhere
    if (dv > 0 && clear(box)) return { ...st, v: +(st.v + dv).toFixed(3), box };
  }
  return null;
}
// The doorways the room really has: open doors that don't run into a window, the en-suite's door,
// the balcony's or each other. One that would is left as wall, by the mesh and the walker alike.
export function doorwaysOf(S) {
  const panes = S.windowless ? [] : S.windows?.length ? S.windows : S.window ? [{ wall: 'front', a: S.window[0], b: S.window[1] }] : [];
  const busy = panes.map((q) => ({ wall: q.wall, a: q.a, b: q.b }));
  if (S.annex) busy.push({ wall: 'back', a: S.annex.door[0], b: S.annex.door[1] });
  if (S.balcony) busy.push({ wall: 'front', a: S.balcony.door[0], b: S.balcony.door[1] });
  const out = [];
  for (const o of S.openings || []) {
    // a street door is a doorway too: through it is the street (building-stage.md step 5)
    if ((o.kind !== 'door' && o.kind !== 'front') || !o.dir) continue;
    if ([...busy, ...out].some((q) => q.wall === o.wall && o.a < q.b && o.b > q.a)) continue;
    out.push(o);
  }
  return out;
}
// THE DOORS INTO ANOTHER BUILDING (building-graph.js `link`: Gate C and the bleachers, an airport's two halls). The far
// room is on its own tile, so the doorway is never cut and nothing is seen through it: the room draws a shut door on its
// wall (`decor.doors`) and walking into it is the way through. A link with no door drawn on it stays typed.
export function linkDoorsOf(S) {
  const drawn = Array.isArray(S?.decor?.doors) ? S.decor.doors : [];
  if (!drawn.length) return [];
  return (S.openings || []).filter((o) => o.kind === 'link' && o.dir && o.next && drawn.some((d) => {
    const at = Number(d.at) || 0, w = Number(d.w) || DOOR_W;
    return (d.wall || 'back') === o.wall && at + w / 2 > o.a && at - w / 2 < o.b;
  }));
}
// THE STAIRS DOOR (`flags.room.stairwell`: { wall, at, w, finish, label, sign }): one leaf on a wall, for the ways up and down a
// room has with no flight of steps to draw them (a tower's fire stair, a cellar door behind a bar). F on it goes up or
// down (panels/freelook-view.js owStairsGo). building-graph.js roomOpenings puts a `stairwell` opening on the door's
// stretch of wall for each way. It's never a doorway (doorwaysOf): the wall isn't cut and nobody walks through it.
export const STAIRWELL_W = 0.95;
export const STAIRWELL_FINISH = Object.freeze(['steel', 'bronze', 'walnut', 'paint']);
export function stairwellSpecOf(q, w, d) {
  if (!q || typeof q !== 'object' || !['front', 'back', 'left', 'right'].includes(q.wall) || !Number.isFinite(q.at)) return null;
  const dw = clampN(q.w, 0.75, 1.4, STAIRWELL_W), side = q.wall === 'left' || q.wall === 'right', e = dw / 2 + 0.08;
  const at = side ? clampN(q.at, e, d - e, d / 2) : clampN(q.at, -w / 2 + e, w / 2 - e, 0);
  const label = typeof q.label === 'string' && q.label.trim() ? q.label.trim().toUpperCase().slice(0, 14) : 'STAIRS';
  return { wall: q.wall, at: +at.toFixed(3), w: dw, ...(q.sign === 'side' ? { sign: 'side' } : {}), finish: STAIRWELL_FINISH.includes(q.finish) ? q.finish : 'steel', label };
}
// a room's stairs door's ways that go somewhere, up first
export const stairwellWaysOf = (S) => (S?.openings || []).filter((o) => o.kind === 'stairwell' && o.dir).sort((x, y) => (x.dir === y.dir ? 0 : x.dir === 'up' ? -1 : 1));
export function openingStrip(S, o, m, radius) {
  const hu = S.w / 2, far = WALL_T + OPENING_STEP, e = 0.02, deep = o.wall === 'back' ? o.deep || 0 : 0;
  if (o.wall === 'front') return [o.a + radius, o.b - radius, -far, m + e];
  if (o.wall === 'back') return [o.a + radius, o.b - radius, S.d + deep - m - e, S.d + deep + far];
  if (o.wall === 'left') return [-hu - far, -hu + m + e, o.a + radius, o.b - radius];
  return [hu - m - e, hu + far, o.a + radius, o.b - radius];
}
// A FLAT'S FRONT DOOR ON A CORRIDOR (docs/proposals/building-stage.md, "Flats on a corridor"). Its en-suite stands
// behind the back wall, so a building puts the corridor past it (building-graph.js `deep`), and the doorway in the
// back wall opens on a short hall beside the en-suite, out to the corridor: { a, b } across, from v0 (the back
// wall) to v1 (the hall's far wall, where the door to the corridor is). Null for any other doorway.
export const HALL_W = 1.5;
// The en-suite's doorway as a lock's doorway (gl/room-lock.js): in the flat's back wall, seen from the flat, or
// in the en-suite's front wall, seen from inside it (`inside`). `to` is the room past it. Null with no en-suite.
export function annexWay(S, inside = false, to = null) {
  if (!S?.annex) return null;
  const [a, b] = S.annex.door;
  return { kind: 'door', annex: true, inside: !!inside, wall: inside ? 'annex' : 'back', a, b, dir: inside ? 'out' : 'in', to: to || S.annex.zone };
}

// Where a locked doorway's reader goes along its wall (gl/room-lock.js), its wall running lo..hi: { c, pad }.
// The right of the door as you face it from the room first. The full card wants 0.54 m of clear wall past the
// jamb; where that isn't there, or something tall stands in front of it (`busy(a0, a1)`), a wall keypad (`pad`)
// wants 0.23 m. Only with neither on the right does it go left. Here so the furniture can keep clear of it
// (keepClear), which can't import the renderer.
export const READER = Object.freeze({ off: 0.3, half: 0.24, padOff: 0.14, padHalf: 0.09 });
// which way `along` runs on each wall, seen from the room: +1 when it runs to your right
export const WALL_RIGHT = Object.freeze({ front: 1, back: -1, left: -1, right: 1, annex: 1 });
export function readerSpot(o, lo, hi, busy = () => false) {
  const R = READER, e = 1e-6, sd = WALL_RIGHT[o.wall] ?? 1;
  const at = (side, off, half) => {
    const c = side > 0 ? o.b + off : o.a - off;
    return c - half >= lo - e && c + half <= hi + e && !busy(c - half, c + half) ? c : null;
  };
  for (const side of [sd, -sd]) {
    const c = at(side, R.off, R.half);
    if (c !== null) return { c, pad: false };
    const p = at(side, R.padOff, R.padHalf);
    if (p !== null) return { c: p, pad: true };
  }
  return { c: sd > 0 ? o.b + R.padOff : o.a - R.padOff, pad: true };
}

export function hallOf(S, o) {
  if (!o?.deep || o.wall !== 'back') return null;
  const hu = S.w / 2, c = (o.a + o.b) / 2;
  let a = c - HALL_W / 2, b = c + HALL_W / 2;
  const A = S.annex;
  if (A) { if (c > A.u[1]) a = Math.max(a, A.u[1] + WALL_T + 0.02); else b = Math.min(b, A.u[0] - WALL_T - 0.02); }
  return { a: +Math.max(a, -hu).toFixed(3), b: +Math.min(b, hu).toFixed(3), v0: S.d, v1: +(S.d + o.deep).toFixed(3) };
}
// The open doorway a spot [u, v] has gone through, past its wall's face, or null.
export function openingCrossed(L, at, y) {
  const S = L.spec, hu = S.w / 2, past = WALL_T / 2;
  for (const o of doorwaysOf(S)) {
    const along = o.wall === 'front' || o.wall === 'back' ? at[0] : at[1];
    if (along < o.a || along > o.b) continue;
    if ((o.wall === 'front' && at[1] < -past) || (o.wall === 'back' && at[1] > S.d + (o.deep || 0) + past)
      || (o.wall === 'left' && at[0] < -hu - past) || (o.wall === 'right' && at[0] > hu + past)) return o;
  }
  // a stair: on its flight, past the line where your eye goes through the floor above (up) or below it (down)
  // (the one nearest your height, where two lie one over the other: stairGround)
  let on = null, off = Infinity;
  for (const o of stairsOf(S)) {
    if (!o.dir) continue;
    const [s, x] = flightLocal(o, at[0], at[1]), [a, b] = flightSpan(o);
    if (Math.abs(x) > o.w / 2 || s < a - 0.3 || s > b + 0.3) continue;
    // ⚠ A SPIRAL'S TOP RUNS ON PAST ITS LAST STEP as a straight line (flightLocal), out over the floor below. Walking
    // past the open side of the Embassy's spiral on the ground floor counted as up the stairs and pulled you back.
    if (o.spiral && s > o.len) continue;
    const c = Math.max(0, Math.min(o.len, s));
    if (overhead(o, c, y)) continue;   // walking under its high side on the floor below
    const past = o.wall === 'ceiling' ? s > o.cross : s < crossLine(o);
    if (!Number.isFinite(y)) { if (past) return o; continue; }
    const d = Math.abs(flightY(o, c) - y);
    if (d < off) { off = d; on = past ? o : null; }
  }
  return on;
}
// ⚠ UP AND DOWN ARE TWO LINES, NOT ONE. With the same line both ways you arrived upstairs a step's drift from going
// back down, and down a drift from going back up: the Embassy's stairs bounced you between the floors. Coming down,
// the line is STAIR_BAND lower on the flight, so a crossing lands you that far from the way back.
const STAIR_BAND = 0.3;
// ⚠ A LADDER'S FLIGHT IS SHORT ALONG THE FLOOR (half a metre at 80 degrees, ten centimetres at 88), so a 0.3 m band put
// the line down behind its foot, where the hatch is, and you climbed halfway down the Echelon's ladders and stuck. On
// one the band is a share of the flight; the climb's slow pace (climbPace) still makes it a second or two of S.
const crossLine = (o) => (o.wall === 'ceiling' ? o.cross : o.cross - (o.form ? Math.min(STAIR_BAND, o.len * 0.35) : STAIR_BAND));
// How far past the line that takes you through an opening a spot is, toward the room beyond: past a doorway's
// wall face, or along a flight past `cross`. Negative short of it.
export function openingPast(L, o, at) {
  if (o.kind === 'stair') { const s = flightLocal(o, at[0], at[1])[0]; return o.wall === 'ceiling' ? s - crossLine(o) : crossLine(o) - s; }
  const S = L.spec;
  return o.wall === 'front' ? -at[1] : o.wall === 'back' ? at[1] - S.d - (o.deep || 0) : o.wall === 'left' ? -S.w / 2 - at[0] : at[0] - S.w / 2;
}
// Where you stand just inside a doorway, and the yaw that faces into the room from it: where you
// arrive through it, and where a door that didn't let you through puts you back. A flat's front door on
// a corridor is at the end of its hall, so that's where you stand.
export function openingInside(L, o) {
  if (o.kind === 'stair') {
    // come down it, you're stood off its bottom step facing away from it; come up it, off its top, facing on
    const low = o.wall === 'ceiling', s = low ? -0.5 : o.len + 0.5, k = low ? -1 : 1, want = flightAt(o, s, 0), dir = flightDir(o, s);
    const at = roomFree(L, want[0], want[1]) ? want : roomNearFree(L, want[0], want[1], 1.5) || want;
    const p = L.world(at[0], at[1], 0), q = L.world(at[0] + dir[0] * k, at[1] + dir[1] * k, 0);
    return { at, yaw: Math.atan2(q[0] - p[0], q[2] - p[2]) };
  }
  const [u0, u1, v0, v1] = L.bounds, c = (o.a + o.b) / 2, k = 0.3, hall = hallOf(L.spec, o);
  const at = hall ? [c, hall.v1 - (L.spec.d - v1) - 0.05] : o.wall === 'front' ? [c, v0 + k] : o.wall === 'back' ? [c, v1 - k] : o.wall === 'left' ? [u0 + k, c] : [u1 - k, c];
  const step = o.wall === 'front' ? [0, 1] : o.wall === 'back' ? [0, -1] : o.wall === 'left' ? [1, 0] : [-1, 0];
  const p = L.world(at[0], at[1], 0), q = L.world(at[0] + step[0], at[1] + step[1], 0);
  return { at, yaw: Math.atan2(q[0] - p[0], q[2] - p[2]) };
}

// Whether a point in the room's frame is through the door of the en-suite.
// ⚠ A WRAPPED BALCONY GOES BEHIND THE EN-SUITE TOO, so a walker's spot has to pass its `u` or the deck counts
// as the bathroom. A seat or a station is never out there and can leave it off.
// ⚠ AND A FLAT ON A CORRIDOR HAS A HALL BESIDE IT (hallOf), past the same wall: with `u`, only the en-suite's own
// width counts.
export const inAnnex = (L, v, u) => !!L.annex && v > L.annex.v0 - WALL_T / 2 && !(u !== undefined && (onBalcony(L.spec, [u, v]) || u < L.annex.u0 - WALL_T || u > L.annex.u1 + WALL_T));
// Whether a spot [u, v] is out on the balcony: past the front wall, or past any wall where it wraps.
// The balcony's decks a piece may stand on, as [u0, u1, v0, v1] floor boxes inside the rail: the deck past the front
// wall and, where it wraps, the decks down the sides and across the back. None without a balcony. Arranging by hand
// (placeSpot's byHand, room-arrange.js) lets any floor piece stand wholly on one of these as well as in the room.
export function balconyDecks(S) {
  const B = S?.balcony;
  if (!B) return [];
  const [u0, u1] = B.u, rail = 0.1, vO = -WALL_T - B.d + rail, out = [[u0 + rail, u1 - rail, vO, -WALL_T]];
  if (B.wrap) {
    const vB = B.sides ? B.wrap - rail : B.wrap + B.d - rail, side = S.w / 2 + WALL_T;
    out.push([side, u1 - rail, vO, vB], [u0 + rail, -side, vO, vB]);
    if (!B.sides) out.push([u0 + rail, u1 - rail, B.wrap, vB]);
  }
  return out.filter((r) => r[1] > r[0] && r[3] > r[2]);
}
export const onBalcony =(S, at) => !!S?.balcony && !!at && (at[1] < 0 || (!!S.balcony.wrap && (Math.abs(at[0]) > S.w / 2 || at[1] > S.balcony.wrap)));

// Whether somebody at `b` is in sight from `a`, both [u, v] in the room's frame: no wall between them on
// the plan. A partition hides, the room's own walls hide what's past them except through a doorway or
// glass, and the en-suite shows through its door. Furniture hides nobody, and nor does a wall of the room
// next door: this is for a name over a head (room-stage.js), which the picture's depth can't hide.
// `veiled`: shutters or blinds shut over the glass, so a pane or glass wall hides what's past it; an open
// doorway still sees through.
// `sealed`: you're in a lift car with its doors shut, so nothing past the room's own walls is seen at all.
export function roomSees(L, a, b, { veiled = false, sealed = false } = {}) {
  const S = L.spec, hu = S.w / 2, d = S.d;
  const du = b[0] - a[0], dv = b[1] - a[1];
  for (const [u0, u1, v0, v1] of S.walls || []) {
    // the line clipped to the box: anything left of it is inside the wall
    let t0 = 0, t1 = 1;
    for (const [p, dp, lo, hi] of [[a[0], du, u0, u1], [a[1], dv, v0, v1]]) {
      if (Math.abs(dp) < 1e-9) { if (p < lo || p > hi) t0 = 2; continue; }
      const k0 = (lo - p) / dp, k1 = (hi - p) / dp;
      t0 = Math.max(t0, Math.min(k0, k1)); t1 = Math.min(t1, Math.max(k0, k1));
    }
    if (t0 < t1) return false;
  }
  const where = (p) => (inAnnex(L, p[1], p[0]) ? 'annex' : Math.abs(p[0]) <= hu && p[1] >= 0 && p[1] <= d + WALL_T / 2 ? 'room' : 'out');
  const za = where(a), zb = where(b);
  if (za === zb) return true;
  const [p, q] = za === 'room' ? [a, b] : [b, a], pu = q[0] - p[0], pv = q[1] - p[1];
  if (za === 'out' || zb === 'out') {
    if (za === 'annex' || zb === 'annex' || sealed) return false;
    // where the line leaves the room, and by which wall
    let t = Infinity, wall = '';
    const leave = (k, w) => { k = Math.max(k, 0); if (k < t) { t = k; wall = w; } };
    if (pu > 0) leave((hu - p[0]) / pu, 'right'); else if (pu < 0) leave((-hu - p[0]) / pu, 'left');
    if (pv > 0) leave((d - p[1]) / pv, 'back'); else if (pv < 0) leave(-p[1] / pv, 'front');
    if (!wall) return true;
    const x = wall === 'front' || wall === 'back' ? p[0] + pu * t : p[1] + pv * t;
    if (veiled) return doorwaysOf(S).some((o) => (o.wall || 'front') === wall && x >= o.a && x <= o.b);
    const panes = S.windowless ? [] : S.windows?.length ? S.windows : S.window ? [{ wall: 'front', a: S.window[0], b: S.window[1] }] : [];
    return (S.glass || []).includes(wall) || (wall === 'front' && !!S.balcony && x >= S.balcony.door[0] && x <= S.balcony.door[1])
      || [...doorwaysOf(S), ...panes].some((o) => (o.wall || 'front') === wall && x >= o.a && x <= o.b);
  }
  // one of them in the en-suite: through its door in the back wall
  const x = Math.abs(pv) < 1e-9 ? p[0] : p[0] + pu * Math.max(0, (d - p[1]) / pv);
  return !!S.annex && x >= S.annex.door[0] && x <= S.annex.door[1];
}

// The en-suite behind the back wall: `spec` is the room its pieces are placed in, its own frame (u
// across its middle, v back from its door wall), with the door in that FRONT wall; `cu` and `v0` put
// that frame in the flat's. Null with no en-suite.
export function annexFrame(S) {
  const a = S.annex;
  if (!a) return null;
  const cu = (a.u[0] + a.u[1]) / 2, v0 = (S.d || FLAT_ROOM.d) + WALL_T;
  return { cu, v0, u0: a.u[0], u1: a.u[1], spec: { w: a.u[1] - a.u[0], d: a.d, h: a.h, unit: 'm', door: [a.door[0] - cu, a.door[1] - cu], doorWall: 'front', windows: a.windows || [] } };
}

// The piece you're facing and within reach of, standing at `at` ([u, v]) and looking along [fu, fv] (a unit vector in
// the room's own u and v): the nearest station or seat ahead of you, nearer and squarer winning. What the Room Stage's
// card talks about (room-walk.js aim) and what GLASS's does on foot inside a building (oneworld-card.js), one sum.
// `aimable(pieceId)` leaves a piece out.
export function roomAim(L, at, fu, fv, aimable = null) {
  const ft = L.ft || 1;
  let best = null, score = Infinity;
  for (const t of [...(L.stations || []), ...(L.seats || [])]) {
    if (aimable && !aimable(t.piece)) continue;
    const du = t.u - at[0], dv = t.v - at[1], dist = Math.hypot(du, dv), facing = dist ? (du * fu + dv * fv) / dist : 1;
    if (dist > (t.reach ? t.reach + 4 * ft : 8 * ft) || facing < 0.55) continue;
    const s = dist * (2 - facing);
    if (s < score) { score = s; best = t.piece; }
  }
  return best;
}

// ── walking ─────────────────────────────────────────────────────────────────────────────────────
// Whether a body can stand at (u, v), and a walker's next spot: the move tried whole, then each axis
// on its own, so you slide along what you meet. `p` and the answer are [u, v].
// `y`, when given, is the walker's height: a solid with a `y` span [lo, hi] (a baluster up on its tread) only
// holds a body standing within reach of it, BODY_H tall. Without it every solid holds, as before.
const BODY_H = 1.9;
export function roomFree(L, u, v, y) {
  return (L.rects || [L.bounds]).some(([a, b, c, e]) => u >= a && u <= b && v >= c && v <= e)
    && !L.solid.some((q) => u > q[0] - L.radius && u < q[1] + L.radius && v > q[2] - L.radius && v < q[3] + L.radius
      && !(q.y && Number.isFinite(y) && (y + BODY_H <= q.y[0] || y >= q.y[1])));
}
export function roomStep(L, p, du, dv, y) {
  const ok = (u, v) => roomFree(L, u, v, y);
  // somewhere you shouldn't be (a seat's own spot): any move goes, so you can always walk out
  if (!ok(p[0], p[1])) { const [a, b, c, e] = L.outer || L.bounds; return [Math.max(a, Math.min(b, p[0] + du)), Math.max(c, Math.min(e, p[1] + dv))]; }
  if (ok(p[0] + du, p[1] + dv)) return [p[0] + du, p[1] + dv];
  if (ok(p[0] + du, p[1])) return [p[0] + du, p[1]];
  if (ok(p[0], p[1] + dv)) return [p[0], p[1] + dv];
  return p;
}
// The seat nearest a point in the room's frame, within `reach` feet, or null.
export function roomSeatNear(L, u, v, reach = 3) {
  let best = null, bd = reach * L.ft;
  for (const s of L.seats) { const dd = Math.hypot(s.u - u, s.v - v); if (dd < bd) { bd = dd; best = s; } }
  return best;
}

// ── finding the way ─────────────────────────────────────────────────────────────────────────────
// How somebody other than you crosses the room (plugins/roomstage/npc-life.js walks them), over the
// same rects and boxes the walker and the gate use.
//
// ⚠ SOMEBODY ELSE DOESN'T CLIMB THE FURNITURE. A chair, a sofa or a bed is a `climb` box, not a `solid` one, so
// you can step up on it; but an NPC routed or stood by roomFree walked through the chairs and stood in them.
// Everything below plans on `onFoot(L)`, where what you'd climb is in the way too.
const footed = new WeakMap();
// ⚠ NOR DOES SOMEBODY ELSE WANDER UP A FLIGHT. A resident is drawn where the server says, never across a room's
// floors, so one routed up a stair stood in the air over the well. A flight's lane is in the way here too.
// The room as a dancer walks it: on foot, but over the stages (their solids marked in roomLayout), so she can go from
// the floor up onto the knot, along a catwalk and out to her pole.
const danced = new WeakMap();
export function dancersWay(L) {
  let D = danced.get(L);
  if (!D) { D = { ...L, solid: L.solid.filter((q) => !q.stage), climb: L.climb }; danced.set(L, D); }
  return D;
}
export function onFoot(L) {
  const lanes = stairsOf(L.spec).map((o) => { const [a, b] = flightSpan(o); return flightBox(o, a, b, -o.w / 2, o.w / 2); });
  if (!L.climb?.length && !lanes.length) return L;
  let F = footed.get(L);
  if (!F) { F = { ...L, solid: [...L.solid, ...(L.climb || []).map((c) => c.slice(0, 4)), ...lanes] }; footed.set(L, F); }
  return F;
}
// The nearest place a body can stand to (u, v), out to `reach`, kept inside `within` when it's given:
// a seat's spot is inside its piece, so this is where you walk to before you sit, and the far side of
// the wall behind it can be closer than the near side.
export function roomNearFree(L, u, v, reach = 1.8, within = null) {
  const F = onFoot(L);
  const ok = (a, b) => roomFree(F, a, b) && (!within || (a >= within[0] && a <= within[1] && b >= within[2] && b <= within[3]));
  if (ok(u, v)) return [u, v];
  for (let r = 0.1; r <= reach; r += 0.1) for (let i = 0; i < 16; i++) {
    const a = i / 8 * Math.PI, p = [u + Math.cos(a) * r, v + Math.sin(a) * r];
    if (ok(p[0], p[1])) return p;
  }
  // the middle of a bed bigger than `reach` across (the Solenne penthouse's) has no floor that near: get on it
  // as before onFoot, as roomPath crosses a room the furniture shuts off
  if (F !== L) {
    const onIt = (a, b) => roomFree(L, a, b) && (!within || (a >= within[0] && a <= within[1] && b >= within[2] && b <= within[3]));
    if (onIt(u, v)) return [u, v];
  }
  return null;
}
// Where somebody stands to sit in seat `s`: in front of it, or beside it where a table is in front, never
// behind it, so a walker going to a chair doesn't come through its back. The nearest free spot when there's
// nothing on the front half.
export function seatApproach(L, s, reach = 1.8, within = null) {
  if (s.lie || !s.dir) return roomNearFree(L, s.u, s.v, reach, within);
  const F = onFoot(L);
  const ok = (a, b) => roomFree(F, a, b) && (!within || (a >= within[0] && a <= within[1] && b >= within[2] && b <= within[3]));
  const [fu, fv] = s.dir;
  for (let r = 0.45; r <= reach; r += 0.1) for (const a of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4]) {
    const c = Math.cos(a), sn = Math.sin(a), du = fu * c - fv * sn, dv = fv * c + fu * sn;
    if (ok(s.u + du * r, s.v + dv * r)) return [s.u + du * r, s.v + dv * r];
  }
  return roomNearFree(L, s.u, s.v, reach, within);
}
// A way from `a` to `b`, each [u, v]: a breadth-first search over a grid `step` across, pulled tight
// into a few straight legs. Null when there's no way through. It keeps further off the furniture than
// a walker has to wherever the room allows it, since a body's shoulders are wider than its radius, and
// round the chairs and beds (onFoot). Only a room the furniture shuts off entirely is crossed over it.
export function roomPath(L, a, b, step = 0.2) {
  const F = onFoot(L);
  // ⚠ The wide pass snaps its ends with the wider body, which can't stand where a body can: the cell it found
  // can be the far side of a side table from the end. It's taken only when every leg between free ends is clear.
  const wide = pathOver({ ...F, radius: F.radius + 0.08 }, a, b, step, L);
  if (wide && wide.every((q, i) => !i || !roomFree(F, ...wide[i - 1]) || !roomFree(F, ...q) || lineFree(F, wide[i - 1], q, 0.02))) return wide;
  // a lane beside a stair can be narrower than the grid is wide (a tenement landing's leaves a body 20 cm), so a way it
  // didn't find is looked for once more at half the step
  return pathOver(F, a, b, step, L) || (F !== L ? pathOver(L, a, b, step) || pathOver(F, a, b, step / 2, L) : null);
}
// The floor is sampled every `by`; the furniture is met exactly, since sampling missed a leg that clipped a
// table's corner by a centimetre. A box either end is already in (a seat's spot is inside its piece) is left
// to the samples.
const lineFree = (L, p, q, by = 0.08) => {
  const du = q[0] - p[0], dv = q[1] - p[1], r = L.radius;
  for (const [a, b, c, e] of L.solid) {
    const A = a - r, B = b + r, C = c - r, E = e + r, inside = (x) => x[0] > A && x[0] < B && x[1] > C && x[1] < E;
    if (inside(p) || inside(q)) continue;
    let t0 = 0, t1 = 1;
    for (const [o, d, lo, hi] of [[p[0], du, A, B], [p[1], dv, C, E]]) {
      if (Math.abs(d) < 1e-12) { if (o <= lo || o >= hi) { t0 = 1; break; } continue; }
      const ta = (lo - o) / d, tb = (hi - o) / d;
      t0 = Math.max(t0, Math.min(ta, tb)); t1 = Math.min(t1, Math.max(ta, tb));
    }
    if (t0 < t1) return false;
  }
  const n = Math.ceil(Math.hypot(du, dv) / by);
  for (let i = 1; i < n; i++) if (!roomFree(L, p[0] + du * i / n, p[1] + dv * i / n)) return false;
  return true;
};
// `base` is the room before onFoot, where a body can be on the furniture
function pathOver(L, a, b, step, base = L) {
  const [u0, u1, v0, v1] = L.outer, W = Math.ceil((u1 - u0) / step) + 1, H = Math.ceil((v1 - v0) / step) + 1;
  const spot = (i) => [u0 + (i % W) * step, v0 + Math.floor(i / W) * step];
  const clear = (p, q) => lineFree(L, p, q);
  // The open cell nearest a point. The cell must see the point, or the last leg cuts through what's between
  // them: across the floor when a body stands there, across the furniture when the point is on it (a bed's
  // middle), and there's no cell when nothing near does (never one through the wall behind the bed). A point
  // inside something solid (a station in its counter) takes the nearest cell.
  const snap = (pt) => {
    const [u, v] = pt, x = Math.round((u - u0) / step), y = Math.round((v - v0) / step), near = [];
    const sees = roomFree(L, u, v) ? L : roomFree(base, u, v) ? base : null;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      if (x + dx < 0 || y + dy < 0 || x + dx >= W || y + dy >= H) continue;
      const i = (y + dy) * W + x + dx, p = spot(i);
      if (roomFree(L, p[0], p[1])) near.push([Math.hypot(p[0] - u, p[1] - v), i, p]);
    }
    near.sort((m, n) => m[0] - n[0]);
    const pick = sees ? near.find((m) => lineFree(sees, m[2], pt, 0.02)) : near[0];
    return pick ? pick[1] : -1;
  };
  const s = snap(a), e = snap(b);
  if (s < 0 || e < 0) return null;
  // -1 not seen, -2 a wall or a piece, otherwise the cell it was reached from
  const from = new Int32Array(W * H).fill(-1), queue = [s];
  from[s] = s;
  for (let h = 0; h < queue.length && from[e] === -1; h++) {
    const i = queue[h], x = i % W;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
      if (j < 0 || j >= W * H || from[j] !== -1) continue;
      const p = spot(j);
      if (roomFree(L, p[0], p[1])) { from[j] = i; queue.push(j); } else from[j] = -2;
    }
  }
  if (from[e] < 0) return null;
  const pts = [b];
  for (let i = e; i !== s; i = from[i]) pts.push(spot(i));
  pts.push(spot(s), a);
  pts.reverse();
  const out = [pts[0]];
  for (let i = 0; i < pts.length - 1;) {
    let j = pts.length - 1;
    while (j > i + 1 && !clear(pts[i], pts[j])) j--;
    out.push(pts[j]);
    i = j;
  }
  return out;
}
// How long a path is, and where `s` metres along it puts a body, with the way it's heading.
// Two seats that can't both be used: a body lying along a piece covers every seat on it.
export const seatsClash = (a, b) => !!a && !!b && (a === b || (a.piece === b.piece && !!(a.lie || b.lie)));
export const pathLength = (path) => path.reduce((n, p, i) => (i ? n + Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) : 0), 0);
export function pathAt(path, s) {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], du = b[0] - a[0], dv = b[1] - a[1], l = Math.hypot(du, dv);
    if (l < 1e-6) continue;
    if (s <= l || i === path.length - 1) { const k = Math.min(1, s / l); return { at: [a[0] + du * k, a[1] + dv * k], du, dv, leg: i }; }
    s -= l;
  }
  return { at: path[path.length - 1], du: 0, dv: 1, leg: path.length - 1 };
}
// The yaw of a body heading (du, dv) across the room's frame.
export const roomYaw = (L, du, dv) => Math.atan2(L.r[0] * du - L.f[0] * dv, L.r[2] * du - L.f[2] * dv);

// ── a crowd ─────────────────────────────────────────────────────────────────────────────────────
// Where somebody stands when nothing has said where (room-stage.js placeOf): spread over the room's open floor,
// a comfortable distance from everyone else, or in line at a counter. A room of twenty used to stand them in a
// block by the door 45 cm apart.
//
// The floor they may stand on: the main room only (no en-suite, balcony or doorway strip), off the furniture, and
// out of what keepClear holds open: the way in, the doorways, the stairs. A grid 35 cm across, once a layout.
const crowdCells = new WeakMap();
export function crowdFloor(L) {
  let cells = crowdCells.get(L);
  if (cells) return cells;
  const F = onFoot(L), k = unitsPerM(L.spec), step = 0.35 * k, [u0, u1, v0, v1] = L.bounds;
  const clear = [...keepClear(L.spec).filter((r) => !r[4]), ...(L.spec.staff || [])];
  // nobody stands in a booth, a sofa, a bed or a run of seats: their footprints are out, including a booth's open
  // middle between its seats and its table, which is floor to the walker but not somewhere a person stands
  for (const p of L.placed || []) if (['bench', 'sofa', 'bed', 'seat'].includes(p.arche) && !p.annex) clear.push(footprint(p));
  cells = [];
  for (let u = u0 + step / 2; u < u1; u += step) for (let v = v0 + step / 2; v < v1; v += step) {
    if (!roomFree(F, u, v) || inAnnex(L, v, u) || clear.some(([a, b, c, e]) => u > a && u < b && v > c && v < e)) continue;
    cells.push([u, v]);
  }
  crowdCells.set(L, cells);
  return cells;
}
// A seed for somebody's choices, from their id: FNV-1a with murmur3's finaliser, so ids a digit apart don't
// choose alike.
export function crowdSeed(s) {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
const cellRoll = (seed, i) => crowdSeed(`${seed}:${i}`) / 4294967296;
// The cell for somebody with `seed`, `taken` the spots [u, v] already stood on. Anywhere `ideal` metres clear of
// everyone is as good as anywhere else, and the seed picks among them, so a crowd is scattered rather than pushed
// into the corners; a room too full for that gives the cell furthest from anybody. Null with no floor.
export function crowdSpot(L, taken, seed, { ideal = 1.5 } = {}) {
  const cells = crowdFloor(L), k = unitsPerM(L.spec), want = ideal * k;
  let best = null, top = -Infinity;
  cells.forEach((c, i) => {
    let m = Infinity;
    for (const t of taken) { const d = Math.hypot(c[0] - t[0], c[1] - t[1]); if (d < m) m = d; }
    const score = Math.min(m, want) + cellRoll(seed, i) * 0.4 * k;
    if (score > top) { top = score; best = c; }
  });
  return best && [...best];
}
// What people queue at: a box office, a trade counter, a reception desk. The line forms in front of it, where a
// clerk posted to it faces (index.js deskPostOf stands them behind).
export const LINE_FORMS = Object.freeze(['boxoffice', 'tradecounter', 'reception', 'grill', 'cashcage', 'sportsbook', 'dutydesk']);
export const linePoints = (L) => L.placed.filter((p) => LINE_FORMS.includes(p.form) && !p.annex && !inAnnex(L, p.v, p.u));
// The places in a line at piece `p`, front first, up to `n`: one behind another 80 cm apart, turning along a wall or
// round whatever it meets rather than stopping, each facing the one in front. [{ at, yaw }]
export function lineSpots(L, p, n = 6) {
  const k = unitsPerM(L.spec), F = onFoot(L), gap = 0.8 * k;
  let [fu, fv] = facing(p.turn);
  const ok = (a, b) => roomFree(F, a, b) && a >= L.bounds[0] && a <= L.bounds[1] && b >= L.bounds[2] && b <= L.bounds[3];
  const first = roomNearFree(L, p.u + fu * (p.d / 2 + 0.5 * k), p.v + fv * (p.d / 2 + 0.5 * k), 0.4 * k, L.bounds);
  if (!first) return [];
  const out = [{ at: first, yaw: roomYaw(L, -fu, -fv) }];
  const mid = [(L.bounds[0] + L.bounds[1]) / 2, (L.bounds[2] + L.bounds[3]) / 2];
  // never back onto the line itself
  const fresh = (q) => out.every((o) => Math.hypot(o.at[0] - q[0], o.at[1] - q[1]) > gap * 0.9);
  while (out.length < n) {
    const at = out[out.length - 1].at;
    // the way the line turns when it has to: toward the room's middle first, so it doesn't run along a wall
    const side = (mid[0] - at[0]) * -fv + (mid[1] - at[1]) * fu >= 0 ? 1 : -1;
    let next = null;
    for (const [du, dv] of [[fu, fv], [-fv * side, fu * side], [fv * side, -fu * side]]) {
      const q = [at[0] + du * gap, at[1] + dv * gap];
      if (ok(q[0], q[1]) && fresh(q)) { next = q; [fu, fv] = [du, dv]; break; }
    }
    if (!next) break;
    out.push({ at: next, yaw: roomYaw(L, at[0] - next[0], at[1] - next[1]) });
  }
  return out;
}

// ── placing ─────────────────────────────────────────────────────────────────────────────────────
// A free spot for a new piece (home-stage.md "Placing"), by what kind of thing it is. In a studio
// (studioPlan) that's its own part of the room: what cooks and keeps food goes along the kitchen's
// wall behind the counter, a bed and a wardrobe in the back left, and the lounge's pieces out front,
// seats facing whatever screen is in the room. Without a plan it's wall by wall. Either way nothing
// goes in the way in, nothing tall in front of the window, and nothing in front of a screen
// (screenView); a screen hangs where a sofa or chair already looks, when one does.
// `pieces` are the room's furnished pieces with their spots (and `crt` on a set that stands on the
// floor). Spots are in metres. Returns a spot, or null when the room is full.
//
// `wall` ('left', 'right', 'front', 'back') keeps only the candidates against that wall, in the
// order the archetype tries them; one with no run there (a screen on the back wall, a bed on the
// front) takes the wall's plain run. `arrange` uses it, passing the room without the piece it moves,
// so the same keep-clear zones and overlap test decide. Null means that wall is full.
//
// `form` tells a hung cabinet from a standing one; `bases` (true for an authored piece) lets a kettle
// or a microwave take `{ on, x }`, a place on a worktop already in the room. A player's piece never
// does, since the worktop can be taken away from under it.
// `test` is a spot to check rather than one to find: placeSpot hands it back if it fits by the same rules, else
// null (spotFits). The arrange mode's preview and the server's `arrange layout` both ask it.
// A seat pulled up to a table: the pair placeSpot lets stand touching, the seat tucked under the edge up to TUCK metres
export const TUCK = 0.3;
const isSeat = (a, f) => a === 'seat' || a === 'bench' || f === 'stool' || f === 'stools';
const isTable = (a, f) => a === 'table' || f === 'dining' || f === 'poker';
const RUN = new Set(['cold', 'sink', 'hob', 'cabinet', 'store']);
const isRun = (a, f) => RUN.has(a) || (a === 'surface' && (f === 'counter' || f === 'module'));
export function seatAtTable(a1, f1, a2, f2) { return (isSeat(a1, f1) && isTable(a2, f2)) || (isTable(a1, f1) && isSeat(a2, f2)); }
// ── THE WAYS THROUGH A ROOM'S WALLS, AND WHAT HANGS OVER ONE ────────────────────────────────────
// Every doorway in its walls, { wall, a, b, to, o }: a building's doorways, the en-suite's and the balcony's, and the
// door a room with no doorway of its own has in its corner (`spec.door`). `o` is the opening a lock's reader hangs
// beside, where it can have one.
export function waysIn(S) {
  const real = doorwaysOf(S), out = real.map((o) => ({ wall: o.wall, a: o.a, b: o.b, to: o.to || o.dir, main: true, ...(o.lift || o.whole || o.deep ? {} : { o }) }));
  if (!real.length && S.door && !S.openings?.length) out.push({ wall: S.doorWall === 'front' ? 'front' : 'back', a: S.door[0], b: S.door[1], to: 'the door', main: true });
  if (S.annex) out.push({ wall: 'back', a: S.annex.door[0], b: S.annex.door[1], to: S.annex.zone || 'the en-suite', o: { wall: 'back', a: S.annex.door[0], b: S.annex.door[1], annex: true } });
  if (S.balcony) out.push({ wall: 'front', a: S.balcony.door[0], b: S.balcony.door[1], to: 'the balcony' });
  return out;
}
// The wall a placed piece has its back to: its spot's, or the one it stands within a hand of facing out from
export function wallBehind(S, q) {
  if (q.wall) return q.wall;
  const fp = footprint(q), [fu, fv] = facing(q.turn), e = 0.12 * unitsPerM(S), hu = S.w / 2;
  return fu > 0.7 && fp[0] + hu < e ? 'left' : fu < -0.7 && hu - fp[1] < e ? 'right' : fv > 0.7 && fp[2] < e ? 'front' : fv < -0.7 && S.d - fp[3] < e ? 'back' : null;
}
export const onSide = (wall) => wall === 'left' || wall === 'right';
// a placed piece's stretch of `wall`, and how high it hangs off the floor (a set's middle, a cabinet's underside)
export const stretchOf = (wall, q) => { const fp = footprint(q); return onSide(wall) ? [fp[2], fp[3]] : [fp[0], fp[1]]; };
export function hungSpan(p, k = 1) {
  const mid = (p.mount ?? (p.arche === 'screen' ? 1.25 * k : HUNG_AT * k + p.h / 2)) + (p.lift || 0);
  return [mid - p.h / 2, mid + p.h / 2];
}
// Whether a hung piece (a laid piece, or a spot resolved with its `arche`) runs over a doorway in its wall
const DOOR_HEAD = 2.1, DOOR_FRAME = 0.1;   // metres
export function overDoorway(S, q) {
  const wall = wallBehind(S, q), k = unitsPerM(S);
  if (!wall || hungSpan(q, k)[0] >= DOOR_HEAD * k) return null;
  const [a, b] = stretchOf(wall, q), f = DOOR_FRAME * k;
  return waysIn(S).find((w) => w.wall === wall && a < w.b + f - 0.01 && b > w.a - f + 0.01) || null;
}
// ...or over the lock reader's card beside one (readerSpot, gl/room-lock.js): the card is a page over the picture, so it
// shows through whatever hangs there. `busy` is what stands in the reader's way already
const READER_Y = [1.05, 1.7];
export const hungAtReader = (p, k = 1) => { const [y0, y1] = hungSpan(p, k); return y0 < READER_Y[1] * k && y1 > READER_Y[0] * k; };
export function overReader(S, q, busy = () => false) {
  const wall = wallBehind(S, q), k = unitsPerM(S);
  if (!wall || k !== 1 || !hungAtReader(q, k)) return null;
  const [a, b] = stretchOf(wall, q), side = onSide(wall);
  return waysIn(S).find((w) => {
    if (w.wall !== wall || !w.o) return false;
    const r = readerSpot(w.o, side ? 0 : -S.w / 2, side ? S.d : S.w / 2, busy), h = r.pad ? READER.padHalf : READER.half;
    return a < r.c + h && b > r.c - h;
  }) || null;
}

export function placeSpot(spec, pieces, arche, dims, { crt = false, wall = null, form = null, bases = false, test = null, byHand = false, group = null, note = undefined } = {}) {
  const S = { w: FLAT_ROOM.w, d: FLAT_ROOM.d, h: FLAT_ROOM.h, ...spec };
  const k = unitsPerM(S), hu = S.w / 2 / k, D = S.d / k, P = S.plan || null;
  const cooks = arche === 'cold' || arche === 'hob' || arche === 'sink' || arche === 'cabinet' || (arche === 'surface' && (form === 'counter' || form === 'corner'));
  const have = pieces.map((p) => { const a = ARCHETYPES[p.arche] ? p.arche : 'prop'; return { ...p, ...resolveSpot(S, p.spot, p.dims || dimsOf(a)), arche: a }; });
  // (the same for every piece of a home being laid out, room-home.js)
  const keep = group?.memo?.get('keep') || keepClear(S);
  group?.memo?.set('keep', keep);
  // a flat screen or a wall cabinet hangs over whatever's below it, so it only meets other hung things
  const hung = (a, c, f) => (a === 'screen' && !c) || hungOf(a, f);
  // each piece's boxes, worked out once for all the spots tried (a full room tries hundreds)
  const boxes = new Map(), boxesOf = (o) => { let b = boxes.get(o); if (!b) boxes.set(o, b = pieceBoxes(o, k)); return b; };
  const fitsAs = (spot, arche, dims, form, crt) => {
    // a dining table keeps room round it for its chairs, so it never butts up against the set or a console
    const q = resolveSpot(S, spot, dims), fp = footprint(q), gap = (form === 'dining' || form === 'poker' ? 0.6 : 0.05) * k;
    const tall = q.h > 1.0 * k;
    // what it takes up against the other pieces: a corner desk only its L
    const mine = pieceBoxes({ ...q, form }, k);
    // a hung screen clears the floor, but not the doorway on the back wall or the glass on the front
    const hangs = hung(arche, crt, form);
    const inRoom = !(fp[0] < -S.w / 2 - 1e-6 || fp[1] > S.w / 2 + 1e-6 || fp[2] < -1e-6 || fp[3] > S.d + 1e-6);
    // by hand, a floor piece may stand out on the balcony instead, whole on one deck (balconyDecks)
    const onDeck = byHand && !hangs && !inRoom && !q.wall && balconyDecks(S).some((r) => fp[0] >= r[0] - 1e-6 && fp[1] <= r[1] + 1e-6 && fp[2] >= r[2] - 1e-6 && fp[3] <= r[3] + 1e-6);
    if (!inRoom && !onDeck) return false;
    // ⚠ PLACED BY HAND (the arrange mode), ONLY THE ROOM'S WALLS, THE OTHER PIECES AND THE WAYS THROUGH STOP IT: no
    // kitchen-only floor, no gaps, no screen's view. Those are rules for laying a room out, not for a player's hand.
    // A way through (a doorway, the stairs) does stop it, because layRows moves a kept spot that blocks one: a piece
    // the hand could put there would be saved, then laid somewhere else the next time the room opens.
    // a rug goes anywhere on the floor, under the bed or the table included, and nothing minds it
    // a rug lies under things, and an awning stands over them on posts at its corners
    if (form === 'rug' || form === 'awning') return true;
    if (byHand) {
      if (hangs ? overDoorway(S, { ...q, arche, form }) : keep.some(([a, b, c, e, , tag]) => tag === 'way' && fp[0] < b - 0.01 && fp[1] > a + 0.01 && fp[2] < e - 0.01 && fp[3] > c + 0.01)) return false;
      return !have.some((o) => {
        if (o.spot?.on || o.form === 'rug' || o.form === 'awning' || o.flat || hung(o.arche, o.crt, o.form) !== hung(arche, crt, form)) return false;
        return mine.some((f) => boxesOf(o).some((g) => f[0] < g[1] - 1e-6 && f[1] > g[0] + 1e-6 && f[2] < g[3] - 1e-6 && f[3] > g[2] + 1e-6));
      });
    }
    if (P) {
      const hits = (r) => fp[0] < r[1] && fp[1] > r[0] && fp[2] < r[3] && fp[3] > r[2];
      // nothing stands in the counter, and only the kitchen's own pieces stand in the kitchen: along
      // its wall, so its aisle stays clear, and a cabinet hung over them
      if (!hangs && (hits(P.counter) || (P.ret && hits(P.ret)))) return false;
      // (a pet's bowls are the one floor piece a kitchen takes: on its floor, clear of the counter and the run)
      if (hits(P.kitchen) && form === 'petbowl') { if (hits(P.run)) return false; } else if (hits(P.kitchen)) {
        if (!cooks) return false;
        // against a wall, any of the kitchen's, the corners included, so its aisle stays clear
        if (!hangs && !q.wall) return false;
      }
    }
    // ⚠ A HUNG PIECE KEEPS OFF A DOORWAY ON ANY WALL. Only the back wall's was tested until 2026-12-28, and seven of the
    // Solenne's flats had the set hung across their front door, which is in a side wall. Its lock's reader too.
    if (hangs && (overDoorway(S, { ...q, arche, form }) || overReader(S, { ...q, arche, form }))) return false;
    for (const [a, b, c, e, onlyTall, tag] of keep) {
      if (tag === 'bar' && form === 'stool') continue;
      const applies = hangs ? (q.wall === 'back' && !onlyTall) || onlyTall : !onlyTall || tall;
      if (applies && fp[0] < b && fp[1] > a && fp[2] < e && fp[3] > c) return false;
    }
    for (const o of have) {
      if (o.spot?.on || o.form === 'rug' || o.form === 'awning' || o.flat) continue;
      // a hung thing and a floor piece only meet if the floor piece is tall enough to reach it, or a bed:
      // nothing hangs over a headboard
      if (hung(o.arche, o.crt, o.form) !== hung(arche, crt, form) && (hangs ? o.h : q.h) <= 1.0 * k && !(hangs && o.arche === 'bed')) continue;
      // a corner desk meets the others only with its L (pieceBoxes): the square it holds is free for its chair
      const clash = (fp, g) => {
        // a chair or stool and the table it's pulled up to: no gap between them, and the seat may tuck under the
        // table's edge (TUCK deep), so a table and its chairs stand together and either moves up to the other
        if (seatAtTable(arche, form, o.arche, o.form)) {
          const ox = Math.min(fp[1], g[1]) - Math.max(fp[0], g[0]), oy = Math.min(fp[3], g[3]) - Math.max(fp[2], g[2]);
          return ox > 0 && oy > 0 && Math.min(ox, oy) > TUCK * k;
        }
        // chairs round a table stand shoulder to shoulder: no gap between two seats, only no overlap
        // …and so do kitchen units in a run: a fridge stands flush against the freezer, the sink, the counter
        if ((isSeat(arche, form) && isSeat(o.arche, o.form)) || (isRun(arche, form) && isRun(o.arche, o.form))) return fp[0] < g[1] - 1e-6 && fp[1] > g[0] + 1e-6 && fp[2] < g[3] - 1e-6 && fp[3] > g[2] + 1e-6;
        return fp[0] < g[1] + gap && fp[1] > g[0] - gap && fp[2] < g[3] + gap && fp[3] > g[2] - gap;
      };
      const theirs = boxesOf(o);
      if (mine.some((f) => theirs.some((g) => clash(f, g)))) return false;
    }
    // nothing stands in front of a screen, and a screen only goes where the floor in front of it is clear
    const meets = (a, r) => a[0] < r[1] - 0.01 && a[1] > r[0] + 0.01 && a[2] < r[3] - 0.01 && a[3] > r[2] + 0.01;
    if (have.some((o) => o.arche === 'screen' && !mayFaceScreen({ ...q, arche }, o, k) && meets(fp, screenView(o, k)))) return false;
    if (arche === 'screen') { const r = screenView(q, k); if (have.some((o) => !mayFaceScreen(o, q, k) && meets(footprint(o), r)) || decorSolids(S).some((b) => meets(b, r))) return false; }
    return true;
  };
  const fits = (spot) => fitsAs(spot, arche, dims, form, crt);
  if (test) return fits(test) ? test : null;
  const along = (wall, from, to, step = 0.1) => { const out = []; for (let a = from; from <= to ? a <= to + 1e-6 : a >= to - 1e-6; a += from <= to ? step : -step) out.push({ wall, along: +a.toFixed(2) }); return out; };
  // a side wall from the back toward the window; the front and back walls from left to right
  const wallRun = (wall) => (wall === 'left' || wall === 'right' ? along(wall, D - 0.4, 0.4) : along(wall, -hu + 0.4, hu - 0.4));
  const scr = have.find((p) => p.arche === 'screen');
  // the wall the kitchen runs along: the right, unless that's glass; then what's left, the glass last
  const glazed = (w) => (S.windows || []).some((q) => q.wall === w && q.kind === 'curtain');
  const walls = ['right', 'back', 'left', 'front'].sort((a, b) => glazed(a) - glazed(b));
  // a worktop and where it has room: the sink's run, a counter, or the studio's own, with what already
  // stands on it
  if (bases && (arche === 'top' || (arche === 'hob' && form === 'microwave'))) {
    for (const b of [...have, ...(P ? [counterBase(S)] : [])]) {
      if (b.spot?.on || (b.id !== 'counter' && !(b.arche === 'sink' && !WASH_FORMS.includes(b.form)) && !(b.arche === 'surface' && (b.form === 'counter' || b.form === 'module')))) continue;
      const room = (b.w / k) / 2 - dims[0] / 2 - 0.04, busy = have.filter((o) => o.spot?.on === b.id).map((o) => [Number(o.spot.x) || 0, (o.dims?.[0] || 0.3) / 2]);
      // the basin takes the left of a sink's run, so what stands on it starts from the right
      for (let x = room; x >= (b.arche === 'sink' ? 0.02 : -room); x -= 0.05) {
        if (busy.every(([bx, bw]) => Math.abs(bx - x) > bw + dims[0] / 2 + 0.03)) return { on: b.id, x: +x.toFixed(2) };
      }
    }
  }
  // a flat with no studio plan is laid out by what goes with what (room-home.js)
  if (isHomeSpec(S) && !wall) {
    const at = homeSpot(S, have, { arche, form, dims, crt, group, fitsAs, note });
    if (at) return at;
  }
  let cands = [];
  // a grid of places in part of the room, nearest its middle first, facing `turn`
  const gridIn = ([a, b, c, e], turn = 0, pad = 0.5) => {
    const out = [], mu = (a + b) / 2, mv = (c + e) / 2;
    for (let v = c + pad; v <= e - pad; v += 0.3) for (let u = a + pad; u <= b - pad; u += 0.3) out.push({ at: [+u.toFixed(2), +v.toFixed(2)], turn });
    return out.sort((p, q) => Math.hypot(p.at[0] - mu, p.at[1] - mv) - Math.hypot(q.at[0] - mu, q.at[1] - mv));
  };
  // the studio's rooms within the room, where it has one
  if (P && (arche === 'cold' || arche === 'hob' || arche === 'sink' || (arche === 'surface' && form === 'counter'))) {
    cands = along('right', P.run[3] - dims[0] / 2 - 0.02, P.run[2] + dims[0] / 2 + 0.02, 0.05);
  } else if (P && (arche === 'bed' || arche === 'wardrobe' || (arche === 'store' && form !== 'crate'))) {
    cands = [...along('back', -hu + dims[0] / 2 + 0.05, P.sleep[1] - dims[0] / 2), ...(glazed('left') ? [] : along('left', D - dims[0] / 2 - 0.05, P.sleep[2]))];
  } else if (P && arche === 'screen') {
    const left = glazed('left') ? [] : along('left', P.living[3] * 0.5, P.living[3] * 0.85), right = glazed('right') ? [] : along('right', P.counter[2] / 2, 0.6);
    cands = [...left, ...right, ...along('back', P.sleep[1] - dims[0] / 2, 0)];
  } else if (P && arche === 'seat' && form === 'stool') {
    // a stool's place is at the counter, on the lounge's side of it
    for (let v = P.counter[3] - 0.4; v > P.counter[2] + 0.3; v -= 0.6) cands.push({ at: [+(P.counter[0] - 0.22).toFixed(2), +v.toFixed(2)], turn: 90 });
  } else if (P && arche === 'table') {
    const seat = have.find((p) => p.arche === 'sofa' || p.arche === 'bench') || have.find((p) => p.arche === 'seat');
    if (seat) { const [fu, fv] = facing(seat.turn), reach = seat.d / k / 2 + dims[1] / 2 + 0.45; cands.push({ at: [+(seat.u / k + fu * reach).toFixed(2), +(seat.v / k + fv * reach).toFixed(2)], turn: seat.turn }); }
    cands.push(...gridIn(P.living));
  } else if (P && (arche === 'small' || arche === 'prop' || arche === 'surface' || arche === 'store')) {
    // what's left stands against the lounge's walls: the left, the back beside the wardrobe, the
    // right in front of the counter
    cands = [...(glazed('left') ? [] : along('left', P.living[3] - 0.5, 0.5)), ...along('back', -hu + 0.4, hu - 0.4), ...(glazed('right') ? [] : along('right', P.counter[2] - dims[0] / 2 - 0.1, 0.5))];
  } else if (arche === 'screen') {
    const side = glazed('left') ? 'right' : 'left';
    cands = [...along(side, D * 0.45, D * 0.8), ...along(side, D * 0.45, 0.6), ...walls.flatMap(wallRun)];
  }
  // a wall cabinet goes over the worktop, a tall cupboard on the kitchen's wall
  else if (arche === 'cabinet') {
    const over = have.filter((p) => (p.arche === 'sink' || p.arche === 'hob' || p.arche === 'surface') && p.wall).map((p) => ({ wall: p.wall, along: +((p.wall === 'left' || p.wall === 'right' ? p.v : p.u) / k).toFixed(2) }));
    cands = [...over, ...walls.flatMap(wallRun)];
  }
  // a set's deck stands under its screen
  else if (arche === 'deck') {
    cands = scr?.wall ? [{ wall: scr.wall, along: +((scr.wall === 'left' || scr.wall === 'right' ? scr.v : scr.u) / k).toFixed(2) }] : [];
    cands.push(...[...walls].reverse().flatMap(wallRun));
  }
  else if (arche === 'wardrobe' || arche === 'store') cands = [...['left', 'back', 'right'].filter((w) => !glazed(w)).flatMap(wallRun), ...walls.flatMap(wallRun)];
  // in a bathroom the shower takes the far wall and the pan a side wall, clear of the door
  else if (arche === 'shower') cands = [...wallRun('back'), ...wallRun('left'), ...wallRun('right')];
  else if (arche === 'toilet') cands = [...wallRun('right'), ...wallRun('left'), ...wallRun('back')];
  // a bed's head goes against the back wall in the far corner from the door, then along a side wall
  else if (arche === 'bed') cands = [...along('back', -hu + dims[0] / 2 + 0.05, hu - dims[0] / 2 - 0.05), ...along('left', D - dims[0] / 2 - 0.05, 0.4)];
  else if (arche === 'cold' || arche === 'hob' || arche === 'surface' || arche === 'sink') cands = walls.flatMap(wallRun);
  else if (arche === 'seat' || arche === 'bench' || arche === 'sofa') {
    if (scr) {
      // on the screen's line out into the room, a couple of metres back, then either side of it
      const [fu, fv] = facing(scr.turn), su = -fv, sv = fu, back = arche === 'seat' ? [1.9, 2.3, 1.6, 2.7] : [2.3, 2.7, 2.0, 3.0];
      const turn = ((scr.turn + 180 + 540) % 360) - 180;
      for (const b of back) for (const x of [0, 0.75, -0.75, 1.4, -1.4]) {
        const u = scr.u / k + fu * (b + dims[1] / 2) + su * x, v = scr.v / k + fv * (b + dims[1] / 2) + sv * x;
        // a seat belongs to the lounge, even when the set is hung somewhere else
        if (!P || v < P.living[3] - 0.4) cands.push({ at: [+u.toFixed(2), +v.toFixed(2)], turn });
      }
    }
    // no screen to face: out in the lounge, looking at the window
    if (P) cands.push(...gridIn(P.living));
    cands.push(...wallRun('right'), ...wallRun('front'), ...wallRun('left'), ...wallRun('back'));
  } else cands = [...wallRun('back'), ...wallRun('right'), ...wallRun('left'), ...wallRun('front')];
  // whatever a piece's own place couldn't hold, it tries the rest of the room
  if (P && !wall) cands.push(...walls.flatMap(wallRun));
  if (wall && WALL_TURN[wall] !== undefined) {
    const own = cands.filter((c) => c.wall === wall);
    cands = own.length ? own : wallRun(wall);
  } else if (!hung(arche, crt, form)) {
    // every wall full: the open floor, in rows from the back. A piece that has to go somewhere goes
    // here rather than standing in the one behind it
    for (let v = D - 0.8; v > 0.6; v -= 0.4) for (let u = 0; u < hu; u += 0.4) for (const s of u ? [-1, 1] : [1]) cands.push({ at: [+(s * u).toFixed(2), +v.toFixed(2)], turn: 0 });
  }
  // a set hangs where a sofa or a chair in the room already looks, a few metres off, the sofa first
  const watch = arche === 'screen' ? have.filter((o) => o.arche === 'sofa' || o.arche === 'bench' || (o.arche === 'seat' && o.form !== 'stool')) : [];
  if (watch.length) {
    const score = (c) => {
      const q = resolveSpot(S, c, dims), [fu, fv] = facing(q.turn);
      return watch.reduce((n, o) => {
        const du = q.u - o.u, dv = q.v - o.v, r = Math.hypot(du, dv), [gu, gv] = facing(o.turn);
        const looks = r > 0 && (gu * du + gv * dv) / r > 0.85 && -(fu * du + fv * dv) / r > 0.7 && r / k >= 1.6 && r / k <= 5;
        return n + (looks ? (o.arche === 'seat' ? 1 : 2) : 0);
      }, 0);
    };
    const ranked = cands.map((c, i) => ({ c, i, s: score(c) }));
    cands = ranked.sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.c);
  }
  return cands.find(fits) || null;
}

// What the room's finish stands on its floor (spec.decor, drawn by gl/room-decor.js): a column `[u, v, r]` and
// a planter `[u, v, s]` (s its size, 1 a 0.32 m pot), each as a box a walker can't stand in.
export function decorSolids(S) {
  const out = [], ok = (q) => Array.isArray(q) && q.length >= 2 && q.slice(0, 3).every((x) => x === undefined || Number.isFinite(x));
  for (const c of S?.decor?.columns || []) if (ok(c)) { const r = c[2] || 0.3; out.push([c[0] - r, c[0] + r, c[1] - r, c[1] + r]); }
  for (const c of S?.decor?.plants || []) if (ok(c)) { const r = 0.34 * (c[2] || 1); out.push([c[0] - r, c[0] + r, c[1] - r, c[1] + r]); }
  // a hologram's projector plinth and a reactor core (gl/room-future.js; 0.08 is its FUTURE_PLINTH, 0.22 a core's foot)
  for (const c of [].concat(S?.decor?.holos || [])) if (ok(c?.at) && c.plinth !== false) { const r = Math.max(0.15, Math.min(2, +c.r || 0.45)) + 0.08; out.push([c.at[0] - r, c.at[0] + r, c.at[1] - r, c.at[1] + r]); }
  for (const c of [].concat(S?.decor?.cores || [])) if (ok(c?.at)) { const r = Math.max(0.2, Math.min(1.5, +c.r || 0.5)) + 0.22; out.push([c.at[0] - r, c.at[0] + r, c.at[1] - r, c.at[1] + r]); }
  // a bucket or a pan set under a leak (gl/room-squat.js LEAK_CATCH), with a hand's room round it
  for (const c of S?.decor?.leaks || []) if (ok(c?.at) && c.catch !== 'none') { const r = (c.catch === 'pan' ? 0.2 : 0.15) + 0.03; out.push([c.at[0] - r, c.at[0] + r, c.at[1] - r, c.at[1] + r]); }
  // a truck shed's own fittings (bayOf): the office, the bench, the racks, the drums, the bollards round the lift
  if (bayOf(S)) for (const q of DEPOT_SHED.solids) out.push(q.slice());
  // a cell's barred sides (cellsOf): nobody gets between the bars
  for (const c of cellsOf(S)) out.push(...c.solids);
  const bd = balconyDressOf(S);
  if (bd) {
    out.push(...bd.troughs);
    if (bd.bench) out.push(bd.bench);
    if (bd.urn) { const r = 0.34 * bd.urn[2]; out.push([bd.urn[0] - r, bd.urn[0] + r, bd.urn[1] - r, bd.urn[1] + r]); }
  }
  return out;
}

// A CELL'S BARS (`decor.cells`): [{ u: [u0, u1], v: [v0, v1], sides: ['front', 'left', ...], door: { side, at, w } }],
// a cage in the room's frame, barred on the sides it names (the others are the room's own walls). Each upright is a
// solid round bar CELL_BAR.r across, no more than CELL_BAR.gap apart, so nobody squeezes between them; a door is the
// same bars on a frame, shut. Comes back as each cell's bars ([u, v] per upright), its rails (the flat bands across
// them, [[u, v], [u, v]] per side) and its solids, the boxes the walk keeps out of. gl/room-cells.js draws it from this.
// `door.open` slides the leaf back along the outside of the bars and leaves the doorway clear (`slide: -1` slides it
// the other way); `door.hung` leaves the doorway for a door that's a piece of its own (form 'celldoor'), for a cell
// whose door moves while you watch. The leaf hangs on the outside of the cage, off the side it's in.
export const CELL_BAR = Object.freeze({ r: 0.019, gap: 0.1, band: [0.08, 1.1, 2.05] });
export function cellsOf(S) {
  const out = [], list = Array.isArray(S?.decor?.cells) ? S.decor.cells : [];
  for (const c of list) {
    if (!Array.isArray(c?.u) || !Array.isArray(c?.v) || ![...c.u, ...c.v].every(Number.isFinite)) continue;
    const [u0, u1] = [Math.min(...c.u), Math.max(...c.u)], [v0, v1] = [Math.min(...c.v), Math.max(...c.v)];
    const ends = { front: [[u0, v0], [u1, v0]], back: [[u0, v1], [u1, v1]], left: [[u0, v0], [u0, v1]], right: [[u1, v0], [u1, v1]] };
    const bars = [], rails = [], solids = [], t = CELL_BAR.r + 0.02;
    let door = null;
    for (const side of Array.isArray(c.sides) ? c.sides : []) {
      const e = ends[side];
      if (!e) continue;
      const alongU = side === 'front' || side === 'back', fix = alongU ? e[0][1] : e[0][0], [a0, a1] = alongU ? [u0, u1] : [v0, v1];
      const on = (a) => (alongU ? [+a.toFixed(3), fix] : [fix, +a.toFixed(3)]);
      let runs = [[a0, a1]];
      if (c.door?.side === side) {
        const hw = (c.door.w || 0.8) / 2, at = Number.isFinite(c.door.at) ? c.door.at : (a0 + a1) / 2;
        door = { ...c.door, at, w: hw * 2, alongU, fix, out: side === 'front' || side === 'left' ? -1 : 1 };
        if (c.door.open || c.door.hung) runs = [[a0, at - hw], [at + hw, a1]].filter(([x, y]) => y - x > 0.02);
        if (c.door.open) {
          const m = at + (c.door.slide === -1 ? -1 : 1) * (hw * 2 + CELL_DOOR.slide), o = fix + door.out * CELL_DOOR.off;
          door.leaf = +m.toFixed(3);
          solids.push(alongU ? [m - hw, m + hw, o - 0.03, o + 0.03] : [o - 0.03, o + 0.03, m - hw, m + hw]);
        }
      }
      for (const [r0, r1] of runs) {
        const n = Math.max(1, Math.ceil((r1 - r0) / (CELL_BAR.gap + 2 * CELL_BAR.r)));
        for (let i = 0; i <= n; i++) bars.push(on(r0 + (r1 - r0) * i / n));
        rails.push([on(r0), on(r1)]);
        solids.push(alongU ? [r0 - t, r1 + t, fix - t, fix + t] : [fix - t, fix + t, r0 - t, r1 + t]);
      }
    }
    out.push({ bars, rails, solids, door });
  }
  return out;
}

// A tower flat's balcony, dressed (gl/room-decor.js drawBalconyDress): a long planter of grasses against the
// rail at each end of the front deck, and on the wider side of the door a bench against the building with a
// potted tree past it. Each is [u0, u1, v0, v1] in the room's frame; the urn is [u, v, s]. Null for a plain
// balcony, or none.
export function balconyDressOf(S) {
  const B = S?.balcony;
  if (!B || S.finish !== 'fine' || !Array.isArray(B.u) || !Array.isArray(B.door)) return null;
  const r = (x) => +x.toFixed(2), [u0, u1] = B.u, [d0, d1] = B.door, vO = -WALL_T - B.d, vI = -WALL_T;
  const len = Math.min(1.6, (u1 - u0) * 0.2);
  const troughs = [[r(u0 + 0.12), r(u0 + 0.12 + len), r(vO + 0.08), r(vO + 0.46)], [r(u1 - 0.12 - len), r(u1 - 0.12), r(vO + 0.08), r(vO + 0.46)]];
  const left = d0 - u0, right = u1 - d1, side = right >= left ? 1 : -1, room = Math.max(left, right);
  let bench = null, urn = null;
  if (room >= 2.6) {
    const bl = Math.min(1.8, room - 1.3), a = side > 0 ? d1 + 0.5 : d0 - 0.5 - bl;
    bench = [r(a), r(a + bl), r(vI - 0.5), r(vI - 0.08)];
    const uu = side > 0 ? a + bl + 0.45 : a - 0.45;
    if (uu > u0 + 0.4 && uu < u1 - 0.4) urn = [r(uu), r(vI - 0.5), 0.95];
  }
  return { troughs, bench, urn };
}

// What a new piece may not stand in: the way in from the door, and (for anything over a metre) the
// window. [u0, u1, v0, v1, onlyTall]
function keepClear(S) {
  const k = unitsPerM(S), hu = S.w / 2, D = S.d;
  const door = S.door || [hu - 1.3 * k, hu - 0.4 * k], win = S.window || [-0.8 * k, 0.8 * k];
  // (`way` marks the ways through, a door or a stair: what wayBlocked holds even an authored piece out of)
  // ⚠ ON A BUILDING'S WALK THE FLAT'S OWN DOOR MAY BE NOWHERE: roomSpecOf gives every flat a door in the back right
  // corner, and a room whose real way in is one of its building's doorways somewhere else draws nothing there. Its
  // strip is then only kept clear by the rules for a new piece, not a way through, or it held a hand-placed fridge
  // out of an empty corner with nothing on screen to say why (Solenne B).
  const doorWall = S.doorWall === 'front' ? 'front' : 'back', real = doorwaysOf(S);
  const nowhere = real.length > 0 && !real.some((o) => o.wall === doorWall && o.a < door[1] && o.b > door[0]);
  // (an en-suite is 1.8 m deep: a metre inside its door left no wall long enough for a shower, and all sixteen small ones
  // had it stood in the middle of the floor in front of the door instead)
  const deep = (doorWall === 'front' && D < 2.4 * k ? WELL_CLEAR : 1.0) * k;
  const out = nowhere && isHomeSpec(S) ? [] : [[door[0] - 0.1 * k, door[1] + 0.1 * k, ...(doorWall === 'front' ? [0, deep] : [D - deep, D]), false, ...(nowhere ? [] : ['way'])]];
  if (S.annex) {
    out.push([S.annex.door[0] - 0.1 * k, S.annex.door[1] + 0.1 * k, D - 1.0 * k, D, false, 'way']);
    // the wall the en-suite door's reader hangs on: nothing tall in front of it, or its card cut through a
    // wardrobe (the card is a page over the picture, so nothing hides it)
    const [a, b] = S.annex.door, r = readerSpot({ a, b, wall: 'back' }, -hu, hu), half = r.pad ? READER.padHalf : READER.half;
    out.push([r.c - half - 0.05, r.c + half + 0.05, D - 0.6 * k, D, true]);
  }
  if (S.balcony) out.push([S.balcony.door[0] - 0.3, S.balcony.door[1] + 0.3, 0, 1.6, false, 'way']);
  // nothing is set down in a pit by the rules: what's in one was put there on purpose
  if (S.pit) out.push([S.pit.u0, S.pit.u1, S.pit.v0, S.pit.v1, false]);
  // a depot's stand, where a called-up vehicle comes out onto the floor, with room to walk round it
  if (S.stand) { const b = S.stand.box; out.push([b[0] - 0.6, b[1] + 0.6, b[2] - 0.6, b[3] + 0.6, false]); }
  // a showroom's display cars on their plinths, with room to walk round each
  for (const c of S.display || []) out.push([c.box[0] - 0.5, c.box[1] + 0.5, c.box[2] - 0.5, c.box[3] + 0.5, false]);
  for (const q of S.walls || []) out.push([q[0] - 0.3, q[1] + 0.3, q[2] - 0.3, q[3] + 0.3, false]);
  for (const q of S.yard?.solids || []) out.push([...q, false]);
  for (const st of S.stairs || []) out.push([st.box[0] - 0.4, st.box[1] + 0.4, st.box[2] - 0.4, st.box[3] + 0.4, false]);
  for (const b of wellOf(S, 'floor')) out.push([b[0] - 0.7, b[1] + 0.7, b[2] - 0.7, b[3] + 0.7, false]);
  // a flight and its well, and a clear landing off the end you step on from (the bottom below, the top above)
  for (const o of stairsOf(S)) {
    const hw = o.w / 2 + 0.3, [a, b] = flightSpan(o);
    out.push([...flightBox(o, a - 0.3, b + 0.3, -hw, hw), false, 'way']);
    out.push([...(o.wall === 'ceiling' ? flightBox(o, -1.3 * k, 0, -hw, hw) : flightBox(o, o.len, o.len + 1.3 * k, -hw, hw)), false, 'way']);
  }
  for (const q of decorSolids(S)) out.push([q[0] - 0.2, q[1] + 0.2, q[2] - 0.2, q[3] + 0.2, false]);
  // a building's doorways (docs/proposals/building-stage.md): the way through each, a metre into the room
  for (const o of doorwaysOf(S)) {
    const a = o.a - 0.3, b = o.b + 0.3, m = 1.2 * k;
    out.push(o.wall === 'front' ? [a, b, 0, m, false, 'way'] : o.wall === 'back' ? [a, b, D - m, D, false, 'way'] : o.wall === 'left' ? [-hu, -hu + m, a, b, false, 'way'] : [hu - m, hu, a, b, false, 'way']);
  }
  // and the floor in front of the stairs door
  const sw = stairwellWaysOf(S)[0];
  if (sw) {
    const a = sw.a - 0.15, b = sw.b + 0.15, m = 1.0 * k;
    out.push(sw.wall === 'front' ? [a, b, 0, m, false, 'way'] : sw.wall === 'back' ? [a, b, D - m, D, false, 'way'] : sw.wall === 'left' ? [-hu, -hu + m, a, b, false, 'way'] : [hu - m, hu, a, b, false, 'way']);
  }
  if (S.plan) {
    // the way in, and the ways on from it: a clear walk along the counter to the lounge, and across the
    // back of the room to the en-suite, in front of what stands against that wall
    const { lobby, counter, living } = S.plan;
    out.push([...lobby, false]);
    out.push([counter[0] - 1.0, counter[0], Math.min(counter[2], living[3]), lobby[2] + 0.5, false, 'bar']);
    // round an island's front end into the aisle, and the floor in front of that
    if (S.plan.island) out.push([counter[0] - 0.3, S.plan.run[0], Math.max(0, S.plan.kitchen[2] - 0.8), counter[2], false]);
    if (S.annex) {
      out.push([S.annex.door[0] - 0.3, S.annex.door[1] + 0.3, D - 1.6, D, false]);
      out.push([S.annex.door[0] - 0.3, lobby[0], D - 1.7, D - 0.8, false]);
    }
  }
  if (S.windows?.length) {
    for (const q of S.windows) {
      if (q.wall === 'front') out.push([q.a, q.b, 0, 0.7 * k, true, 'glass']);
      else if (q.wall === 'back') out.push([q.a, q.b, D - 0.7 * k, D, true, 'glass']);
      else if (q.wall === 'left') out.push([-hu, -hu + 0.7 * k, q.a, q.b, true, 'glass']);
      else out.push([hu - 0.7 * k, hu, q.a, q.b, true, 'glass']);
    }
  } else if (S.doorWall !== 'front') out.push([win[0], win[1], 0, 0.7 * k, true, 'glass']);
  return out;
}

// The spec a zone's room is drawn from: its own `flags.room` ({ w, d, h } in metres, or [w, d, h]),
// or, for a flat, FLAT_ROOM. Null when the room has no Stage. As an object it may also carry:
//   glass    the walls that are floor-to-ceiling glass instead of a window: any of 'front', 'left',
//            'right'. With none the room has the one sash window in its front wall.
//   blinds   true for Venetian blinds in that sash window, which a control panel runs (plugins/envcontrol)
//   sash     the sash window made a period one (sashOf): { w, at, y0, y1, transom, lights, head, drapes, pole }
//   finish   what the room is built from ('plain' by default, 'fine' for a tower flat)
//   tier     0..3, how well a flat is let when it has no `rent_cost` to say (flatTierOf); the spec always carries one for a flat
//   ensuite  { w, d, finish, dress, at }, the size of an en-suite when the flat has one. `at` is its middle along the
//            back wall, for a room whose way out isn't the flat's door in the corner: clear of it, or the hall past
//            that wall has no room (hallOf). `dress: 'spa'` clads it
//            in marble with a heated floor, a cove light and a brass towel rail (gl/room-mesh.js buildAnnex)
//   studio   false for a room with no studio plan (studioPlan)
//   balcony  false for a studio with no balcony. `storey` 1, the ground floor, has none either.
//            { wrap: 'all' } carries a tower flat's deck right round the building, { wrap: 'sides' } round
//            the front and both sides, stopping where a penthouse's landing and lift are behind it.
//            A room with no studio plan has one only when it says `true` (or an object), its door in the middle of
//            the front, as the Solenne's duplex rooms do where its model draws their decks (solenne-plates.js BALCONIES)
//   decor    the room's finish: cladding, ceiling, floor inlay, runner, chandeliers, sconces, columns,
//            plants, pictures, shut doors, plaques (gl/room-decor.js; docs/proposals/building-stage.md)
//   pit      { at: [u0, u1, v0, v1], depth, step }, a sunken floor (pitFloorAt), or
//            { round: [u, v, r], depth, step } for a round one
//   walls    [[u0, u1, v0, v1], ...], partitions standing full height in the room
//   doors    `up`/`down` as [u, v]: where the stair is, in the room's own frame. A `down` stair
//            is a well 1 m across running `run` metres (default 2.2) toward the left-hand wall
//            from its head at [u, v]; building-graph.js stacks the room below so its `up` meets it.
//            With a real flight up to it (`stair` on the room below), `down` is where its top lands
//   stair    { at: [u, v], climb, w }: a flight up to the floor above, from its bottom step at [u, v],
//            climbing toward the `climb` wall (stairSpecOf; docs/proposals/building-stage.md "Stairs")
//   ground   'stone' for a stone floor instead of the finish's boards; also 'marble', 'terrazzo', 'tile', 'concrete', 'rubber', 'teak', a yacht's laid deck,
//            'chequer', steel chequer plate, and 'carpet' or 'linoleum', fitted wall to wall, all three tinted by `tone.floor`
//   windowless  true for a room with no window
//   rink     { sport, at: [x, y], look, ice, open }: the room stands at a rink (panels/room-rink.js): the live game is
//            drawn under it, and `open` ([{ wall, a, b, y0, y1, glass? }]) are its openings onto the ice
//   club     true for a club: dark paint, bills on the walls, a truss of moving lights and strobes
//   hull     a room that isn't a box (hullSpecOf): side walls that follow a plan and lean in, a raked front, or
//            an open deck behind a rail. The Echelon's rooms are fitted to her hull this way
// A lift car's panel (docs/proposals/building-stage.md): `spec.lift` is { floors: [{ n, label }], at },
// the floors it really stops at, lowest first. The panel is a reader on the right-hand wall by the front
// doors (liftPanelAt) with a hologram hung off it (room-lift.js) that carries the buttons; the button for
// the ground floor reads L and the penthouse's PH. `u`, `v` and `y` are where the old steel buttons were,
// and still say how much of the wall the panel takes.
// where the reader is on the right-hand wall, { u, v, y }, or null in a room with no lift
export function liftPanelAt(S) {
  const bs = liftButtons(S);
  return bs.length ? { u: bs[0].u, v: +(bs[0].v + 0.065).toFixed(3), y: 1.38 } : null;
}
// A LIFT'S CALL BUTTON, on its landing: a plate beside the doors at hand height, on the right as you face them, or on the
// left where the wall runs out, another doorway is there or something tall stands in front of it, or with neither on the
// doors' own surround. { wall, a, y, hw, hh, d }: its middle along the wall and up it, half its size, and how far its face
// stands off the wall. The one place for it: the plate (gl/room-decor.js liftPortal), its lit ring (panels/room-lift.js),
// what F and a click reach (oneworld-card.js facedLift) and where somebody stands to press it (plugins/roomstage).
const LIFT_CALL = { off: 0.3, hw: 0.065, hh: 0.16, y: 1.14, d: 0.045 };
export function liftCallAt(L, o) {
  const C = LIFT_CALL, flat = o.wall === 'front' || o.wall === 'back', lo = flat ? -L.w / 2 : 0, hi = flat ? L.w / 2 : L.d, s = o.wall === 'back' || o.wall === 'left' ? -1 : 1;
  const off = (p) => (o.wall === 'front' ? p.v : o.wall === 'back' ? L.d - p.v : o.wall === 'left' ? p.u + L.w / 2 : L.w / 2 - p.u);
  const clear = (a) => a - C.hw - 0.04 > lo && a + C.hw + 0.04 < hi
    && !(L.spec?.openings || []).some((q) => q !== o && q.wall === o.wall && Number.isFinite(q.a) && a + C.hw > q.a - 0.14 && a - C.hw < q.b + 0.14)
    && !(L.placed || []).some((p) => { const r = Math.max(p.w || 0, p.d || 0) / 2; return (p.y0 || 0) + (p.h || 0) > C.y - C.hh && (p.y0 || 0) < C.y + C.hh && off(p) < r + 0.35 && Math.abs((flat ? p.u : p.v) - a) < r + C.hw; });
  const side = [s, -s].find((k) => clear((k > 0 ? o.b : o.a) + k * C.off));
  if (side) return { wall: o.wall, a: (side > 0 ? o.b : o.a) + side * C.off, y: C.y, hw: C.hw, hh: C.hh, d: C.d };
  return { wall: o.wall, a: (s > 0 ? o.b : o.a) + s * 0.0825, y: C.y, hw: C.hw, hh: C.hh, d: 0.06 + C.d };
}
export function liftButtons(S) {
  const fl = Array.isArray(S?.lift?.floors) ? S.lift.floors : [];
  if (!fl.length) return [];
  const rows = Math.ceil(fl.length / 2), u = (S.w || 2) / 2 - 0.005, v0 = Math.min(0.75, (S.d || 2) * 0.3);
  return fl.map((f, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const tag = f.n === 1 ? 'L' : /penthouse/i.test(f.label || '') ? 'PH' : String(f.n);
    return { n: f.n, label: f.label, tag, lit: f.n === S.lift.at, u, v: +(v0 + col * 0.13).toFixed(3), y: +(0.95 + row * 0.13).toFixed(3), rows };
  });
}

// HOW WELL A FLAT IS LET, 0 to 3, which is what its plumbing is (gl/room-fittings.js `kitchen`): 0 a slum room's
// chipped enamel and pillar taps, 1 a cheap let's steel sink and drainer, 2 a decent flat's fireclay and bridge tap,
// 3 a tower flat's black bowl under the stone and a pull-down tap. A fine finish is 3; otherwise the rent says,
// and `flags.room.tier` when a flat has no rent to go by. With neither, the kitchen's own grade, or 2.
export const RENT_TIERS = Object.freeze([40, 150, 400]);
export function flatTierOf(flags = {}) {
  const R = flags.room && typeof flags.room === 'object' && !Array.isArray(flags.room) ? flags.room : {};
  if (R.finish === 'fine') return 3;
  if (Number.isInteger(R.tier) && R.tier >= 0 && R.tier <= 3) return R.tier;
  const rent = Number(flags.rent_cost);
  if (rent > 0) return RENT_TIERS.filter((t) => rent >= t).length;
  return kitchenOf(R.kitchen)?.grade ?? 2;
}

export function roomSpecOf(flags, isFlat, { storey = null } = {}) {
  const own = flags?.room;
  let base = Array.isArray(own) ? { w: own[0], d: own[1], h: own[2] } : own && typeof own === 'object' ? own : isFlat ? FLAT_ROOM : null;
  if (!base) return null;
  if (base.bay === 'truck') base = { ...base, ...bayBase() };
  // (a ship's side deck is under a metre wide, and still somewhere you walk)
  const lo = base.hull && typeof base.hull === 'object' ? 0.9 : 2;
  const w = clampN(base.w, lo, 30, FLAT_ROOM.w), d = clampN(base.d, lo, 30, FLAT_ROOM.d), h = clampN(base.h, 2, 8, FLAT_ROOM.h);
  const hu = w / 2, window = [-Math.min(0.9, w / 4), Math.min(0.9, w / 4), 0.9, Math.min(h - 0.35, 2.2)];
  const out = { w, d, h, unit: 'm', door: [hu - 1.3, hu - 0.4].map((x) => Math.max(-hu + 0.2, x)), window, finish: FINISHES.includes(base.finish) ? base.finish : 'plain' };
  const glass = (Array.isArray(base.glass) ? base.glass : []).filter((x) => ['front', 'left', 'right'].includes(x));
  const kitchen = kitchenOf(base.kitchen);
  if (isFlat) out.tier = flatTierOf(flags);
  // somewhere people live, furnished as a home is (room-home.js): a flat, and the other rooms of one
  if (isFlat || typeof flags?.private_to === 'string') out.home = true;
  const plan = base.studio === false ? null : studioPlan(w, d, out.door, { island: !!kitchen?.island });
  if (plan && kitchen) out.kitchen = kitchen;
  // a roof deck (`open`): no ceiling, so the sky is over it, and its glass is a screen right round to the back wall
  const open = (base.open === true || !!base.yard) && !plan;
  if (open) out.open = true;
  // A YARD (`yard`, the impound lot's): a room out of doors that its building's own model already draws, fence, slab and
  // all. So the room builds no shell (gl/room-mesh.js), nothing is cut out of the model while you're in it (freelook-view.js
  // insideCut), and what the model stands in it is told here: `solids`, [u0, u1, v0, v1] each, `floor`, how far the
  // model's slab is off the ground, and `lamps`, [u, v, y, k] each, what the model's lights throw on people and pieces.
  if (open && base.yard && typeof base.yard === 'object') {
    const rows = (list, n, max) => (Array.isArray(list) ? list : []).filter((q) => Array.isArray(q) && q.length === n && q.every(Number.isFinite)).slice(0, max).map((q) => q.slice());
    out.yard = { solids: rows(base.yard.solids, 4, 40), lamps: rows(base.yard.lamps, 4, 6) };
    out.floor = clampN(base.yard.floor, 0, 0.5, 0);
    out.windowless = true; out.windows = [];
  }
  // and its fence (gl/room-mesh.js): the walls stop at this height, metres, with glass and a handrail along the top
  if (open && Number(base.parapet) > 0) out.parapet = Math.min(1.4, Math.max(0.9, Number(base.parapet)));
  // and what stands up past that fence: stretches of its walls that go to the room's full height, solid, which is the
  // side of a lift house or a stair head on the roof. { wall, a, b } in metres along the wall as a door's are (u on the
  // front and back, v on the sides), and `porch`, how far a canopy with a lamp in it reaches out over the deck there.
  // The building's own model of the lift house is cut away while you're on this floor (freelook-view.js insideCut), so
  // without one the lift's doors stood alone in the open.
  if (out.parapet && Array.isArray(base.rises)) {
    const rises = base.rises.filter((q) => q && ['front', 'back', 'left', 'right'].includes(q.wall)).slice(0, 6).map((q) => {
      const side = q.wall === 'left' || q.wall === 'right', lo = side ? 0 : -hu, hi = side ? d : hu;
      const a = clampN(Math.min(q.a, q.b), lo, hi, lo), b = clampN(Math.max(q.a, q.b), lo, hi, hi), porch = clampN(q.porch, 0, 2.5, 0);
      return { wall: q.wall, a, b, ...(porch >= 0.3 ? { porch } : {}) };
    }).filter((q) => q.b - q.a >= 0.3);
    if (rises.length) out.rises = rises;
  }
  // `cut_front`: how far out from its front wall, in metres, this room's storey is taken out of the building's model while
  // you're in it (freelook-view.js insideCut). Without it the whole tile goes, which is right for a room behind a facade
  // and wrong for one that looks onto its own building's yard: the pool and the fence went with the storey.
  if (Number.isFinite(base.cut_front) && base.cut_front >= 0) out.cut_front = base.cut_front;
  if (plan) out.plan = plan;
  // floor-to-ceiling glass stops short of a corner by its frame, of the room's back quarter on the
  // left, where the bed goes, and of the kitchen on the right
  const pane = (wall) => ({ wall, a: wall === 'front' ? -hu + 0.12 : 0.12, b: wall === 'front' ? hu - 0.12 : wall === 'right' && plan ? plan.kitchen[2] - 0.15 : open ? d - 0.12 : d * 0.72, y0: 0.05, y1: open ? h - 0.04 : h - 0.1, kind: 'curtain' });
  // a period window in place of the flat's (sashOf): taller, under a transom, perhaps with drapes
  const sash = glass.length ? null : sashOf(base.sash, w, h);
  if (sash) out.window = [sash.a, sash.b, sash.y0, sash.y1];
  out.windows = glass.length ? glass.map(pane) : [sash ? { wall: 'front', ...sash, kind: 'sash' } : { wall: 'front', a: window[0], b: window[1], y0: window[2], y1: window[3], kind: 'sash' }];
  if (glass.includes('front')) out.window = [-hu + 0.12, hu - 0.12, 0.05, h - 0.1];
  // A shopfront's glass: panes of black-framed glass set into a wall where the room says, each { wall, a, b, y0, y1 }
  // in metres (`a` to `b` along the wall, `y0` the sill, `y1` the head), so a shop can have a display window beside
  // its door and plain wall past it, where `glass` would glaze the whole wall. Ignored beside `glass`.
  // (a ship's room takes the ones in its sides beside its glass: a suite with a raked screen and a long window each side)
  const inHull = !!glass.length && !!base.hull && typeof base.hull === 'object';
  const shop = (glass.length && !inHull) || !Array.isArray(base.panes) ? [] : base.panes.filter((q) => q && (inHull ? ['left', 'right'] : ['front', 'back', 'left', 'right']).includes(q.wall)).map((q) => {
    const lo = q.wall === 'front' || q.wall === 'back' ? -hu + 0.12 : 0.12, hi = q.wall === 'front' || q.wall === 'back' ? hu - 0.12 : d - 0.12;
    const a = clampN(Math.min(q.a, q.b), lo, hi, lo), b = clampN(Math.max(q.a, q.b), a + 0.3, hi, hi), hole = q.kind === 'open', y0 = clampN(q.y0, hole ? 0 : 0.05, h - 0.6, hole ? 0 : 0.6);
    // `kind: 'open'` is no glass and no frame, from the floor if it says so: the open side of a covered walk (the
    // Layover's, scripts/content/layover-rooms.mjs). The wall still holds you; what's past it is GLASS's own model.
    // `kind: 'sash'` is a timber sash in place of the black-framed glass, for a building whose model draws
    // sash windows where its room's panes are (the Coyote's Rest, scripts/content/coyotes-rest-rooms.mjs).
    // `bare` is the glass with no frame, where the room's `display` pieces draw the window (the Carriage House's arches)
    return { wall: q.wall, a, b, y0, y1: clampN(q.y1, y0 + 0.3, h - 0.1, h - 0.4), kind: q.kind === 'sash' || hole ? q.kind : 'curtain', ...(q.bare === true ? { bare: true } : {}) };
  }).filter((q) => q.b - q.a >= 0.3);
  if (inHull) out.windows.push(...shop);
  else if (shop.length) { out.windows = shop; out.window = [shop[0].a, shop[0].b, shop[0].y0, shop[0].y1]; }
  // Venetian blinds in a sash window, run from the room's control panel (plugins/envcontrol): the mesh hangs a
  // headrail in place of the roller blind, and the shutter shader draws the slats
  if (base.blinds === true && !glass.length && !base.windowless) out.blinds = true;
  // Curtains are the default: a sash window with no blinds hangs drapes on a pole (plugins/envcontrol offers
  // `curtains` on the same test). Shop panes keep their bare glass
  if (!out.blinds && !shop.length && !glass.length && !base.windowless) for (const q of out.windows) if (q.kind === 'sash' && !q.drapes) q.drapes = DEFAULT_DRAPES;
  if (base.ensuite && typeof base.ensuite === 'object') out.ensuite = base.ensuite;
  // a wing: part of another room, walked as that room's floor (building-stage.md "Wings")
  if (typeof base.wing_of === 'string' && base.wing_of) out.wing_of = base.wing_of;
  // `tile` is a clinic's white tile, `concrete` a plant room's slab, `terrazzo` an old lobby's chips in cream (gl/room-mesh.js)
  if (['stone', 'marble', 'terrazzo', 'rubber', 'tile', 'concrete', 'plant', 'chequer', 'teak', 'noir', 'carpet', 'linoleum', 'lino'].includes(base.ground)) out.ground = base.ground;
  // what the walls and ceiling are covered in past plaster (gl/room-mesh.js): tufted leather, panels of cloth or brushed steel in the wall's own colour, coffered black
  if (base.cover && typeof base.cover === 'object') {
    const cv = {};
    if (['tufted', 'cloth', 'steel', 'plate', 'copper'].includes(base.cover.wall)) cv.wall = base.cover.wall;
    if (['coffer', 'plate', 'copper'].includes(base.cover.ceiling)) cv.ceiling = base.cover.ceiling;
    if (Object.keys(cv).length) out.cover = cv;
  }
  // a club's neon colours (gl/room-club.js): `high` under the ceiling, `low` near the floor, `fins` down the
  // walls in turn, `wash` the sweeping lamp
  if (base.neon && typeof base.neon === 'object') {
    const hx = (x) => /^#[0-9a-f]{6}$/i.test(x || ''), n = {};
    for (const k of ['high', 'low', 'wash']) if (hx(base.neon[k])) n[k] = base.neon[k];
    if (Array.isArray(base.neon.fins)) { const f = base.neon.fins.filter(hx).slice(0, 3); if (f.length) n.fins = f; }
    if (Object.keys(n).length) out.neon = n;
  }
  // `twoway`: [{ wall, a, b, y0, y1, mirror, to, clear }], a two-way mirror in an inside wall (gl/room-mesh.js drawPane 'twoway'):
  // the wall is cut and glazed in smoked glass, or with `mirror` left to the mirror piece standing in it to glaze. `to` is the
  // room behind it, which is then drawn through it (building-graph.js), and `clear` is plain glass in a steel frame
  if (Array.isArray(base.twoway)) {
    const tw = base.twoway.filter((q) => q && WALL_TURN[q.wall] !== undefined && [q.a, q.b, q.y0, q.y1].every(Number.isFinite) && q.b > q.a && q.y1 > q.y0)
      .map((q) => ({ wall: q.wall, a: q.a, b: q.b, y0: q.y0, y1: q.y1, ...(q.mirror ? { mirror: true } : {}), ...(q.clear ? { clear: true } : {}), ...(typeof q.to === 'string' ? { to: q.to } : {}) }));
    if (tw.length) out.twoway = tw;
  }
  const wl = base.well;
  if (wl && (wl.wall === 'floor' || wl.wall === 'ceiling') && Array.isArray(wl.box) && wl.box.length === 4 && wl.box.every(Number.isFinite) && wl.box[1] - wl.box[0] > 0.5 && wl.box[3] - wl.box[2] > 0.5) out.well = { wall: wl.wall, box: wl.box.slice(), ...(typeof wl.to === 'string' ? { to: wl.to } : {}) };
  // `dim` (0.1 to 1): the room's own lamps turned down, so what glows in it (a clone hall's vats) lights it instead
  if (Number.isFinite(base.dim)) out.dim = Math.max(0.1, Math.min(1, base.dim));
  // `mood`: the room's light baked, every fitting in it with its shadows and a bounce (gl/room-bake.js), in place of six
  // lamps that shine through everything. `gain` how strong, `fill` the all-round light left under it, `bounce` what comes
  // back off the walls (each 1 as tuned), `air` 0 to 1 how much of the light hangs in the air (gl/room-air.js)
  if (base.mood === true || (base.mood && typeof base.mood === 'object')) {
    const q = base.mood === true ? {} : base.mood, k = (v, d, hi) => (Number.isFinite(v) ? Math.max(0, Math.min(hi, v)) : d);
    out.mood = { gain: k(q.gain, 1, 4), fill: k(q.fill, 1, 4), bounce: k(q.bounce, 1, 3), air: k(q.air, 0.25, 1) };
  }
  // `wet`: a floor that's always wet (a wash block, a shower room): its tile or concrete dark with water and glossy,
  // and the puddles `decor.puddles` lays on it (gl/room-mesh.js, gl/room-decor.js)
  if (base.wet === true) out.wet = true;
  // `staff`: floor only the staff stand on, [[u0, u1, v0, v1]] (behind a duty desk's glass): the room's crowd keeps off it
  if (Array.isArray(base.staff)) { const st = base.staff.filter((q) => Array.isArray(q) && q.length === 4 && q.every(Number.isFinite)); if (st.length) out.staff = st.map((q) => [...q]); }
  // `unlit`: no lamp and no fitting at all, lit only by what comes in at its windows (a cell, a cellar)
  if (base.unlit === true) out.unlit = true;
  // `daylight` (0 to 1): how much of the day gets in at its windows, for a room whose windows are too small for the
  // daylight a room usually takes (a cell's slots at pavement level). Both renderers scale their day by it
  if (Number.isFinite(base.daylight)) out.daylight = Math.max(0, Math.min(1, base.daylight));
  // a lift car: clad as one (gl/room-mesh.js drawCar), whether you're in it or seeing it from a landing
  // or { panel, metal, metal_dark, trim, mirror, glow }, each a hex, to clad it in other colours than walnut and bronze
  if (base.car === true) out.car = true;
  else if (base.car && typeof base.car === 'object') {
    const c = {};
    for (const k of ['panel', 'metal', 'metal_dark', 'trim', 'mirror', 'glow']) if (/^#[0-9a-f]{6}$/i.test(base.car[k] || '')) c[k] = base.car[k];
    out.car = Object.keys(c).length ? c : true;
  }
  // lettering on a wall, as a hotel puts its name behind the desk: { text, sub, wall, y, size, at }.
  // `sub` is a small second line under it (RESIDENCES); `|` is the texture key's separator
  if (base.sign && typeof base.sign.text === 'string' && base.sign.text.replace(/\|/g, '').trim()) {
    const s = base.sign, line = (t, n) => t.replace(/\|/g, '').trim().slice(0, n);
    out.sign = { text: line(s.text, 24), wall: ['back', 'left', 'right', 'front'].includes(s.wall) ? s.wall : 'back', y: clampN(s.y, 0.5, h - 0.2, Math.min(h - 0.6, 2.6)), size: clampN(s.size, 0.08, 1.2, 0.32), at: Number.isFinite(s.at) ? s.at : 0 };
    if (typeof s.sub === 'string' && line(s.sub, 32)) out.sign.sub = line(s.sub, 32);
  }
  // its own colours: { wall, trim, ceiling, accent, metal }, each a hex: accent a metal run round the room, metal what a
  // lift's surround and doors and an open deck's handrail are made of, bronze when unset
  if (base.tone && typeof base.tone === 'object') {
    const t = {};
    for (const k of ['wall', 'trim', 'ceiling', 'accent', 'floor', 'metal']) if (/^#[0-9a-f]{6}$/i.test(base.tone[k] || '')) t[k] = base.tone[k];
    if (Object.keys(t).length) out.tone = t;
  }
  // how it's finished past the plain walls (gl/room-decor.js): cladding, a ceiling, lights, a runner, plants,
  // pictures and the doors that don't lead anywhere you can go. Only data: the mesh reads what it knows
  if (base.decor && typeof base.decor === 'object' && !Array.isArray(base.decor)) out.decor = JSON.parse(JSON.stringify(base.decor));
  // a stadium's house style (gl/room-stadium.js, panels/stadium-signs.js): its sign faces, its colours and the signs on
  // its walls. Each venue sets its own, so the kit's pieces look like the building they're in
  if (base.stadium && typeof base.stadium === 'object' && !Array.isArray(base.stadium)) out.stadium = JSON.parse(JSON.stringify(base.stadium));
  // a room at a rink's side (panels/room-rink.js): where the room stands on the sheet, { sport, at: [x, y] the middle of
  // the front wall in the sheet's feet, look (the heading you face looking at the front wall), ice (the floor's height
  // over the ice, metres), open }. The live game is drawn under the room, and `open` is the way onto it: openings in
  // its walls in place of its windows, each { wall, a, b, y0, y1 } as a window is (`a` to `b` along the wall, the sill
  // and the head, from the floor if it says so), with no glass and no frame (`kind: 'open'`) unless `glass` says
  const rk = base.rink;
  if (rk && typeof rk === 'object' && Array.isArray(rk.at) && rk.at.length === 2 && rk.at.every(Number.isFinite)) {
    out.rink = { sport: typeof rk.sport === 'string' ? rk.sport : 'hockey', at: [+rk.at[0], +rk.at[1]], look: Number(rk.look) || 0, ice: Number(rk.ice) || 0 };
    const open = (Array.isArray(rk.open) ? rk.open : []).filter((q) => q && ['front', 'back', 'left', 'right'].includes(q.wall)).map((q) => {
      const lo = q.wall === 'front' || q.wall === 'back' ? -hu + 0.12 : 0.12, hi = q.wall === 'front' || q.wall === 'back' ? hu - 0.12 : d - 0.12;
      const a = clampN(Math.min(q.a, q.b), lo, hi, lo), b = clampN(Math.max(q.a, q.b), a + 0.3, hi, hi), y0 = clampN(q.y0, 0, h - 0.6, 0);
      return { wall: q.wall, a, b, y0, y1: clampN(q.y1, y0 + 0.3, h - 0.02, h - 0.05), kind: q.glass ? 'curtain' : 'open' };
    }).filter((q) => q.b - q.a >= 0.3);
    if (open.length) { out.windows = open; out.window = [open[0].a, open[0].b, open[0].y0, open[0].y1]; }
  }
  // a club or a back room with no window at all
  // a room that isn't a box: a ship's saloon in her hull (hullSpecOf, gl/room-hull.js)
  const hl = hullSpecOf(base.hull, w, d, h, glass);
  if (hl) out.hull = hl;
  // or a room cut in rock, a run of lava tube (room-cave.js, gl/room-cave.js)
  const cv = hl ? null : caveSpecOf(base.cave, w, d, h);
  if (cv) out.cave = cv;
  // its front glass is as wide as the hull is there, not as the room is at its widest
  if (hl && !hl.rake && !hl.deck) for (const q of out.windows) if (q.wall === 'front' && q.kind === 'curtain') { const e = Math.min(hullHalf(hl, 0, 0), hullHalf(hl, 0, 1)) - 0.12; q.a = Math.max(q.a, -e); q.b = Math.min(q.b, e); }
  if (base.windowless) { out.windowless = true; out.windows = []; }
  // a room with no shell (`void`): no walls, floor or ceiling are built (gl/room-mesh.js), and gl/room-void.js draws the
  // field round it and a floor only where something stands. 'white' is the In Between (docs/proposals/the-inbetween.md)
  // The kinds are gl/room-void.js KIND_LOOK's: the In Between's white, the Lattice's blue, the Broadcast's black, the Collapse.
  if (['white', 'lattice', 'black', 'collapse'].includes(base.void)) { out.void = base.void; out.windowless = true; out.windows = []; }
  // how you're drawn to yourself in the room (client/shared/self-look.js: 'outline', the In Between's figure of light),
  // and the message that ends it (`self_look_until`, 'morphex_close')
  // a locked camera shot played the first time you're drawn in the room (client/game/js/panels/cine-cam.js CINE_SHOTS)
  if (typeof base.cine === 'string') out.cine = base.cine;
  // a film played the first time you walk out of the room onto the street (client/game/js/panels/first-out.js)
  if (typeof base.exit_film === 'string') out.exit_film = base.exit_film;
  if (typeof base.self_look === 'string') { out.self_look = base.self_look; if (typeof base.self_look_until === 'string') out.self_look_until = base.self_look_until; }
  // a void room's way north shut, drawn as wall, until a message comes (`door_until`: 'morphex_close', the In Between's
  // door opening once you've been printed; gl/room-void.js draws it opening)
  if (out.void && typeof base.door_until === 'string') out.door_until = base.door_until;
  // and, in ms, how long a beam from the room's gear pod takes to cut that door out first (`door_carve`, gear-pod.js)
  if (out.void && Number.isFinite(base.door_carve) && base.door_carve > 0) out.door_carve = Math.min(10000, base.door_carve);
  // and a void room kept out of sight altogether till a message lets you on to it (`hidden_until`, gl/interiors.js):
  // the In Between's next cube isn't there till the attendant sends you on
  if (out.void && typeof base.hidden_until === 'string') out.hidden_until = base.hidden_until;
  // a club: painted dark, bills on the walls, and a rig of moving lights and strobes (gl/room-mesh.js clubRig)
  if (base.club === true) out.club = true;
  // a newer one: lines of light down the walls where the bills were (gl/room-club.js drawFins), and a rig for its stages
  else if (base.club === 'neo') out.club = 'neo';
  // a club's VIP room: dark, velvet and slow, with a pole and lamps of its own (gl/room-mesh.js vipRig)
  else if (base.club === 'vip') out.club = 'vip';
  const rp = Array.isArray(base.pit?.round) && base.pit.round.length === 3 && base.pit.round.every(Number.isFinite) ? base.pit.round : null;
  if (rp) out.pit = { round: true, cu: rp[0], cv: rp[1], r: rp[2], u0: rp[0] - rp[2], u1: rp[0] + rp[2], v0: rp[1] - rp[2], v1: rp[1] + rp[2], depth: clampN(base.pit.depth, 0.1, 1.5, 0.42), step: clampN(base.pit.step, 0.25, 1, 0.42) };
  if (Array.isArray(base.walls)) { const ws = base.walls.filter((q) => Array.isArray(q) && q.length === 4 && q.every(Number.isFinite)); if (ws.length) out.walls = ws.map((q) => q.slice()); }
  // the stairs door: with one the way down is through it, so no dark well is let into the floor for `doors.down`, which
  // still says where the floors line up
  const swell = stairwellSpecOf(base.stairwell, w, d);
  if (swell) out.stairwell = swell;
  const dn = swell ? null : base.doors?.down;
  if (Array.isArray(dn) && dn.length === 2 && dn.every(Number.isFinite)) {
    const run = clampN(base.doors.run, 1, 5, 2.2);
    out.stairs = [{ dir: 'down', u: dn[0], v: dn[1], run, box: [dn[0] - run, dn[0] + 0.1, dn[1] - 0.5, dn[1] + 0.5] }];
  }
  // a flight up to the floor above (stairSpecOf): building-graph.js plans it, and both rooms get it as an opening
  const stair = stairSpecOf(base.stair);
  if (stair) out.stair = stair;
  const pit = !rp && Array.isArray(base.pit?.at) && base.pit.at.length === 4 && base.pit.at.every(Number.isFinite) ? base.pit : null;
  if (pit) out.pit = { u0: pit.at[0], u1: pit.at[1], v0: pit.at[2], v1: pit.at[3], depth: clampN(pit.depth, 0.1, 1, 0.42), step: clampN(pit.step, 0.25, 1, 0.42) };
  if ((plan ? base.balcony !== false : !!base.balcony) && (Number(base.storey) || storey) !== 1) {
    const front = glass.includes('front');
    out.balcony = balconyOf(out, plan, front, base.balcony?.wrap === 'all' || base.balcony?.wrap === 'sides' ? base.balcony.wrap : null);
    // a deck the building's model draws sets its own depth (and run along the front), so the room's rail is the model's
    if (Number.isFinite(base.balcony?.d)) out.balcony.d = clampN(base.balcony.d, 0.8, 4, out.balcony.d);
    if (Array.isArray(base.balcony?.u) && base.balcony.u.length === 2 && base.balcony.u.every(Number.isFinite) && !out.balcony.wrap) out.balcony.u = base.balcony.u.map(Number);
    // the door goes in the glass, so the front's one pane is two with the door between them
    if (front) {
      const [a, b] = out.balcony.door, pane0 = out.windows.find((q) => q.wall === 'front');
      out.windows = [...out.windows.filter((q) => q !== pane0), { ...pane0, b: a }, { ...pane0, a: b }];
    }
  }
  if (Number(base.storeys) && (Number(base.storey) || storey) >= Number(base.storeys) - 1) out.crown = true;
  const stand = standSpecOf(base.stand, w, d);
  if (stand) out.stand = stand;
  const kiosk = kioskSpecOf(base.kiosk, w, d);
  if (kiosk) out.kiosk = kiosk;
  const podium = podiumSpecOf(base.podium, w, d);
  if (podium) out.podium = podium;
  const display = displaysOf(base.display, w, d);
  if (display.length) out.display = display;
  if (base.bay === 'truck') out.bay = 'truck';
  return out;
}
// A showroom's display cars, from `flags.room.display`: a list of `{ bay, at: [u, v], turn, r, h, dealer }`. `bay` names a
// bay of client/shared/dealer-display.js (which car that is lives there, never here), `dealer` whose floor it is there
// (none is Brakk's), `at` the plinth's middle on
// the floor, `turn` the car's nose in degrees clockwise from the front wall, `r` the plinth's radius (2.2 m) and
// `h` its height (0.14 m). Kept inside the room. The Stage draws them (panels/room-hoist.js `displays`).
export function displaysOf(list, w, d) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const s of list.slice(0, 8)) {
    if (!s || typeof s !== 'object' || typeof s.bay !== 'string') continue;
    const r = clampN(s.r, 1.2, 3.2, 2.2), h = clampN(s.h, 0.04, 0.5, 0.14);
    const at = Array.isArray(s.at) && s.at.length === 2 && s.at.every(Number.isFinite) ? s.at : [0, d / 2];
    const u = clampN(at[0], -w / 2 + r, w / 2 - r, 0), v = clampN(at[1], r, Math.max(r, d - r), d / 2);
    out.push({ bay: s.bay, ...(typeof s.dealer === 'string' ? { dealer: s.dealer } : {}), at: [u, v], turn: clampN(s.turn, -360, 360, 0), r, h, box: [u - r, u + r, v - r, v + r] });
  }
  return out;
}
// THE TRUCK SHED. A depot's shed on foot is the shed a truck drives into on the street (windshield.js
// drawVehicleBay), baked into client/shared/depot-shed.js and drawn by gl/room-depot.js. Its size, its eaves and
// its lift are the bake's, whatever else `flags.room` says, so the room and the model can't come apart. The stand
// is the lift's platform, the truck nose to the roller door, coming up from `below`.
export const bayOf = (S) => (S?.bay === 'truck' ? DEPOT_SHED : null);
function bayBase() {
  const B = DEPOT_SHED, L = B.lift;
  return { w: B.w, d: B.d, h: B.eaves, windowless: true, studio: false, glass: [], open: false,
    stand: { kind: 'truck', at: L.at.slice(), face: 'front', len: L.l, wid: L.w, from: 'below' } };
}
// Where a depot room's called-up vehicle stands (server/engine/vehicle-stand.js, client room-hoist.js), from
// `flags.room.stand`; null for none. `at` is its middle on the floor [u, v], `face` the wall its nose points at,
// `len` and `wid` the clear box it's scaled into, `from` the wall it comes in through (or `below`, a lift, or `deck`,
// an open pad with nothing under it, where it stands as it was put down), and
// `water` a slip the walker can't step into. Kept inside the room.
const STAND_WALLS = ['front', 'back', 'left', 'right'];
export function standSpecOf(s, w, d) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  const len = clampN(s.len, 2, Math.max(2, Math.max(w, d) - 0.4), 10), wid = clampN(s.wid, 1, Math.max(1, Math.max(w, d) - 0.4), 4);
  const face = STAND_WALLS.includes(s.face) ? s.face : 'front';
  // the box on the floor plan: its length runs along v for a front or back nose, along u for a side one
  const across = face === 'left' || face === 'right';
  const hu = (across ? len : wid) / 2, hv = (across ? wid : len) / 2;
  const at = Array.isArray(s.at) && s.at.length === 2 && s.at.every(Number.isFinite) ? s.at : [0, d * 0.52];
  const u = clampN(at[0], -w / 2 + hu, w / 2 - hu, 0), v = clampN(at[1], hv, Math.max(hv, d - hv), d / 2);
  const from = s.from === 'below' || s.from === 'deck' || STAND_WALLS.includes(s.from) ? s.from : 'back';
  const out = { kind: typeof s.kind === 'string' ? s.kind : null, at: [u, v], face, len, wid, from, box: [u - hu, u + hu, v - hv, v + hv] };
  if (s.water === true) out.water = true;
  // the display you buy one from or call yours up on (room-hoist.js kiosk): a pedestal at `at`, its glass facing `face`
  const k = kioskSpecOf(s.kiosk, w, d);
  if (k) out.kiosk = k;
  return out;
}
// A MORPHEX podium's spot (room-podium.js, the In Between's computer): its foot at `at` [u, v], the pad you stand on
// to be printed at `pad` [u, v], and `face` [u, v] the way you face on it, toward where the camera stands to watch.
// It rises out of the floor when the room's arrival shot lets go, and `use` on the room's MORPHEX opens it.
export function podiumSpecOf(p, w, d) {
  const pt = (a) => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite);
  if (!p || !pt(p.at)) return null;
  const at = [clampN(p.at[0], -w / 2 + 0.5, w / 2 - 0.5, 0), clampN(p.at[1], 0.5, d - 0.5, d / 2)];
  const pad = pt(p.pad) ? [clampN(p.pad[0], -w / 2 + 0.4, w / 2 - 0.4, 0), clampN(p.pad[1], 0.4, d - 0.4, d / 2)] : [at[0] - 1.2, at[1] - 1];
  const f = pt(p.face) && Math.hypot(p.face[0], p.face[1]) > 1e-6 ? p.face : [0, 1], fl = Math.hypot(f[0], f[1]);
  const out = { at, pad, face: [f[0] / fl, f[1] / fl] };
  // a compass painted on the floor and lit, pointing north ([u, v, radius]; room-podium.js compassRose)
  if (Array.isArray(p.compass) && p.compass.length >= 2 && p.compass.every(Number.isFinite)) {
    out.compass = [clampN(p.compass[0], -w / 2 + 0.3, w / 2 - 0.3, 0), clampN(p.compass[1], 0.3, d - 0.3, d / 2), clampN(p.compass[2] ?? 0.9, 0.3, 3, 0.9)];
  }
  return out;
}
// A hangar display's spot (room-hangar-kiosk.js): a pedestal at `at` [u, v], its glass facing `face`. On a stand
// (`stand.kiosk`) in a hangar, or on the room itself (`flags.room.kiosk`) in a terminal with no floor lift.
export function kioskSpecOf(k, w, d) {
  if (!k || !Array.isArray(k.at) || k.at.length !== 2 || !k.at.every(Number.isFinite)) return null;
  const out = { at: [clampN(k.at[0], -w / 2 + 0.5, w / 2 - 0.5, 0), clampN(k.at[1], 0.5, d - 0.5, 1)], face: STAND_WALLS.includes(k.face) ? k.face : 'back' };
  // the word over its page (HANGAR, TERMINAL, SHOWROOM) and where yours are kept, for a room that isn't a hangar
  if (typeof k.label === 'string' && k.label.trim()) out.label = k.label.trim().slice(0, 16).toUpperCase();
  if (typeof k.kept === 'string' && k.kept.trim()) out.kept = k.kept.trim().slice(0, 40);
  // the pad itself, with no floor to bring one out onto: yours are got into from the screen (`hangaract launch`)
  if (k.fly === true) out.fly = true;
  return out;
}
// A period sash window, as an old hotel or a mansion block has, from `flags.room.sash`; null for none.
// Every key is optional: { sash: {} } is a tall pair of sashes in the middle of the front wall.
//   w        its width, metres (1.8)            at      its middle along the wall (0)
//   y0, y1   the sill and the head (0.7, and 0.55 under the ceiling, room for a cornice and a pole)
//   transom  the fixed light over the sashes, metres tall; under 0.2 is none
//   lights   sashes side by side, 1 to 3 (2)    head    true for a moulded cornice over the architrave
//   drapes   a hex: curtains in that colour, tied back either side, on a pole
//   pole     the pole's metal, a hex (the room's accent)
// the drapes a sash window hangs when the room names none and has no blinds
export const DEFAULT_DRAPES = '#6b4a2e';
function sashOf(s, w, h) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
  const half = clampN(s.w, 0.8, Math.max(0.8, Math.min(4, w - 1.6)), 1.8) / 2, room = Math.max(0, w / 2 - half - 0.3);
  const at = clampN(s.at, -room, room, 0), y0 = clampN(s.y0, 0.3, 1.2, 0.7), y1 = clampN(s.y1, y0 + 0.9, h - 0.25, Math.max(y0 + 0.9, h - 0.55));
  const out = { a: +(at - half).toFixed(3), b: +(at + half).toFixed(3), y0, y1, lights: Math.round(clampN(s.lights, 1, 3, 2)) };
  const tr = clampN(s.transom, 0, (y1 - y0) * 0.4, 0);
  if (tr >= 0.2) out.transom = tr;
  if (s.head === true) out.head = true;
  for (const k of ['drapes', 'pole']) if (/^#[0-9a-f]{6}$/i.test(s[k] || '')) out[k] = s[k];
  return out;
}
// A studio's balcony: a door out of the lounge, and a deck past it. A tower flat's runs the width of
// the room; a plain one is a slab with a rail, either side of its door. A wrapped deck goes past each
// side wall by its own depth and round the back, and withAnnex moves `wrap` back past an en-suite.
// A window with drapes wants room for them, so its door stands further off.
function balconyOf(S, P, glazed, wrap) {
  const drapes = S.windows?.some((q) => q.wall === 'front' && q.drapes);
  const hu = S.w / 2, fine = S.finish === 'fine', c = !P ? 0 : glazed ? (P.living[0] + P.living[1]) / 2 : S.window[0] - (drapes ? 1.05 : 0.9), half = glazed ? 0.75 : 0.5;
  const r = (x) => +x.toFixed(2);
  const d = fine ? 2.4 : 1.5, u = fine ? [r(-hu + 0.1), r(hu - 0.1)] : [r(Math.max(-hu + 0.1, c - 2.4)), r(Math.min(hu - 0.1, c + 2.4))];
  const out = { door: [r(c - half), r(c + half)], u, d };
  if (wrap) { u[0] = r(-hu - WALL_T - d); u[1] = r(hu + WALL_T + d); out.wrap = r(S.d + WALL_T); }
  // round three sides: the lift and the landing are behind a penthouse, so its deck stops at the back
  if (wrap === 'sides') out.sides = true;
  return out;
}
export const FINISHES = Object.freeze(['plain', 'fine']);

// A flat's spec with its en-suite added: behind the back wall at the end away from the way in.
// `zone` and `name` are the en-suite's own, and the door is in the wall between the two.
export function withAnnex(spec, zone, name) {
  const own = spec.ensuite || {};
  const span = spec.door[0] + spec.w / 2 - 0.3;
  const w = clampN(own.w, 1.6, Math.max(1.6, span), Math.min(2.6, span)), d = clampN(own.d, 1.6, 8, 2.8);
  const u0 = Number.isFinite(own.at) ? clampN(own.at - w / 2, -spec.w / 2 + 0.1, spec.w / 2 - w - 0.1, 0) : -spec.w / 2 + Math.max(0.1, (span - w) * 0.4), u1 = u0 + w, c = (u0 + u1) / 2;
  const ring = spec.balcony?.wrap ? { balcony: { ...spec.balcony, wrap: +(spec.d + 2 * WALL_T + d).toFixed(2) } } : null;
  const dress = ANNEX_DRESSES.includes(own.dress) ? { dress: own.dress } : null;
  return { ...spec, ...ring, annex: { zone, name, u: [+u0.toFixed(2), +u1.toFixed(2)], d, h: spec.h, door: [+(c - 0.45).toFixed(2), +(c + 0.45).toFixed(2)], finish: FINISHES.includes(own.finish) ? own.finish : spec.finish, ...dress, windows: [] } };
}
// How an en-suite can be dressed past its finish (`ensuite.dress`): 'spa' is marble, brass and a cove of light.
export const ANNEX_DRESSES = Object.freeze(['spa']);

// ── what a furniture row is drawn as ────────────────────────────────────────────────────────────
// Which rows stand in a room. A compartment is a shelf of the cabinet it's part of, a concealed piece
// isn't there until it's found, a dead drop is hidden on purpose, and a fixture with nothing to say
// what it is (a poster, a pipe) has no shape here unless `flags.look` gives it one.
const DRAWN_TYPES = new Set(['furniture', 'container', 'bed', 'tv', 'chair', 'table', 'sink', 'toilet', 'shower', 'media_deck']);
// A dead drop's cover: the plain name it's drawn under (`flags.look.cover`), so the bench a cache is hidden in is
// still a bench. Drawn under it, the piece carries no container, verbs or actions, and nothing says it's a cache.
export function coverOf(f) {
  const fl = f?.flags || {}, c = fl.look?.cover;
  return fl.dead_drop && !fl.dead_drop_placed && typeof c === 'string' && c.trim() ? c.trim().slice(0, 40) : null;
}
export function rowDrawn(f) {
  const fl = f.flags || {};
  // what a Cachet hides is on the back of its turntable, so it's never a piece of its own
  // an authored dead drop stands as the ordinary thing it's hidden in (`look.cover`, coverOf); a placed one never does
  if (coverOf(f)) return true;
  // a piece the text keeps quiet about but that stands in plain sight (`look.drawn: true`: the Echelon's mirrored wardrobe, which
  // the room's prose never lists because what it does is the secret, not what it is) is drawn all the same
  if (fl.concealed && fl.look?.drawn === true && !fl.dead_drop && !fl.hidden) return true;
  if (fl.dead_drop || fl.hidden || fl.concealed || fl.compartment_of || fl.conceal_hidden_by) return false;
  // a row whose look says it isn't drawn (`look.drawn: false`: the In Between's MORPHEX, whose podium stands for it in 3D)
  if (fl.look?.drawn === false) return false;
  if (fl.look?.arche) return true;
  if (DRAWN_TYPES.has(f.object_type)) return true;
  return (f.object_type === 'fixture' || f.object_type === 'appliance') && !!(fl.stove_tier || fl.microwave || fl.brew_tier || fl.water_source || fl.vends_packs);
}

// How a row looks: its archetype and form from its own flags (a placed piece carries its item's) and
// the weight of the item it came from, and a wear from what it cost unless `flags.look.wear` says.
export function rowLook(f, item = null, { annex = false, finish = 'plain' } = {}) {
  const flags = f.flags || {}, grams = Number(item?.weight) || 0, arche = archetypeOf(flags, grams, f.object_type);
  const price = Number(f.price ?? item?.value) || 0;
  // a fine flat's fittings came with it, so what they cost says nothing about how they've been kept
  const wear = Number.isFinite(flags.look?.wear) ? flags.look.wear : finish === 'fine' && !item ? 0 : price <= 60 ? 0.7 : price <= 200 ? 0.4 : price <= 600 ? 0.15 : 0;
  // `look.dress` is what stands on a console or a plinth (gl/room-decor.js): lilies, apples, thistle, an orchid
  const dress = typeof flags.look?.dress === 'string' ? { dress: flags.look.dress } : {};
  // `look.screen` is what a computer's monitor shows (gl/room-office.js, gl/room-mesh.js paintDesktop)
  if (typeof flags.look?.screen === 'string') dress.screen = flags.look.screen;
  // `look.stand` is how tall a cathode set's cabinet is, in metres (gl/room-mesh.js crt; 0.5 when unset)
  if (Number(flags.look?.stand) > 0) dress.stand = Math.min(1.4, Number(flags.look.stand));
  // `look.style` 'pearl' draws a cathode set as the In Between's pearl-and-chrome one on a stem (gl/room-mesh.js crt)
  if (flags.look?.style === 'pearl') dress.style = 'pearl';
  // `look.boot` is the wordmark a set shows as it comes on (panels/room-tv.js paintBoot)
  if (typeof flags.look?.boot === 'string' && flags.look.boot.trim()) dress.boot = flags.look.boot.trim().slice(0, 24);
  // `look.tag` letters a piece's own plate (a vat's number), `look.state` a state it's drawn in (a vat 'drained')
  if (flags.look?.tone === 'black' || flags.look?.tone === 'metal') dress.tone = flags.look.tone;
  // `look.model`: a piece modelled in Blender (content/furniture_models/, docs/proposals/blender-furniture.md), drawn in
  // place of its form; an id that isn't baked is passed over, and the form draws as ever
  if (furnitureModel(flags.look?.model)) dress.model = flags.look.model;
  // `look.fabric` and `look.wood` ('#rrggbb') are what it's upholstered in and made of, over the seed's pick
  for (const k of ['fabric', 'wood']) if (/^#[0-9a-f]{6}$/i.test(flags.look?.[k] || '')) dress[k] = flags.look[k];
  if (typeof flags.look?.tag === 'string') dress.tag = flags.look.tag.slice(0, 12);
  // a club's stages (client/shared/club-stage.js): `look.bend` how far a catwalk bows (metres to its right), `look.poles`
  // how many poles a leaf has, `look.stools` the stools round a round stage's rail and `look.gap` the degrees off its
  // front left open where a catwalk comes in, `look.tip` which end a leaf's point is ('left'), `look.glow` its light
  const lk = flags.look || {};
  if (Number.isFinite(lk.bend)) dress.bend = Math.max(-2, Math.min(2, lk.bend));
  if (Number.isInteger(lk.poles) && lk.poles >= 0 && lk.poles <= 3) dress.poles = lk.poles;
  if (Number.isInteger(lk.stools) && lk.stools >= 0 && lk.stools <= 16) dress.stools = lk.stools;
  if (Number.isFinite(lk.gap)) dress.gap = Math.max(-180, Math.min(180, lk.gap));
  if (lk.tip === 'left' || lk.tip === 'right') dress.tip = lk.tip;
  if (/^#[0-9a-f]{6}$/i.test(lk.glow || '')) dress.glow = lk.glow;
  // a round stage's body over the red acrylic (`look.body`, '#rrggbb'), and gold in place of chrome (`look.metal`)
  if (/^#[0-9a-f]{6}$/i.test(lk.body || '')) dress.body = lk.body;
  if (lk.metal === 'gold') dress.metal = 'gold';
  // a kitchen module's worktop and fronts (docs/proposals/kitchen-modules.md); a run takes its first unit's top
  if (KITCHEN_TOPS.includes(flags.look?.top)) dress.worktop = flags.look.top;
  if (/^#[0-9a-f]{6}$/i.test(flags.look?.front || '')) dress.front = flags.look.front;
  if (typeof flags.look?.state === 'string') dress.state = flags.look.state.slice(0, 16);
  // a clone vat's (gl/room-vat.js): `look.fluid` its colour ('#rrggbb'), `look.level` how full (0 to 1), and
  // `look.sleeper: false` for one standing empty
  if (/^#[0-9a-f]{6}$/i.test(flags.look?.fluid || '')) dress.fluid = flags.look.fluid;
  if (Number.isFinite(+flags.look?.level) && flags.look.level !== '' && flags.look.level !== null) dress.level = Math.max(0, Math.min(1, +flags.look.level));
  if (flags.look?.sleeper === false) dress.sleeper = false;
  // `look.trade` is the trade a back bar letters on its frieze (gl/room-saloon.js); never the building's name
  if (typeof flags.look?.trade === 'string') dress.trade = flags.look.trade.slice(0, 24);
  // `look.stock` is what a shop's shelving, racking, counter or cabinet carries (SHOP_STOCKS; gl/room-shop.js)
  if (SHOP_STOCKS.includes(flags.look?.stock)) dress.stock = flags.look.stock;
  // `look.tier` (0..3): a sink plumbed better or worse than its flat (flatTierOf), when its own description says so
  if (Number.isInteger(flags.look?.tier) && flags.look.tier >= 0 && flags.look.tier <= 3) dress.tier = flags.look.tier;
  // a stadium's (gl/room-stadium.js): `look.label` lettered over a seat door or a box office, `look.cup` the league whose
  // Cup stands in a trophy case ('hockey', 'baseball') or an award's name ('television'; none, and the case is empty), `look.tile` the colour a restroom's fittings are set in
  // `look.notice`: what's typed on the sheet taped to it, its heading first (panels/room-papers.js; a duty desk's glass)
  if (Array.isArray(flags.look?.notice)) dress.notice = flags.look.notice.filter((s) => typeof s === 'string').slice(0, 10).map((s) => s.slice(0, 40));
  // a pen board's own pens (plugins/blackdamp, gl/room-wireless.js): what's on each one's brass plate
  if (Array.isArray(flags.pens)) dress.pens = flags.pens.slice(0, 48).map((q) => String(q?.[0] ?? '').slice(0, 10));
  if (typeof flags.look?.label === 'string') dress.label = flags.look.label.slice(0, 28);
  if (typeof flags.look?.cup === 'string') dress.cup = flags.look.cup.slice(0, 16);
  // `look.seat`: the paint on a row of stadium seats; `look.statue`: { beard, glasses, hat } on a bronze (gl/bronze-statue.js)
  if (/^#[0-9a-f]{6}$/i.test(flags.look?.seat || '')) dress.seat = flags.look.seat;
  if (flags.look?.statue && typeof flags.look.statue === 'object') dress.statue = { beard: !!flags.look.statue.beard, glasses: !!flags.look.statue.glasses, hat: flags.look.statue.hat !== false };
  // `look.inscription`: up to two lines cut round the Cup's bowl, front then back (gl/room-cup.js)
  // `look.holo`: a holosign's floating panels, up to eight { text, sub, font, hex } (panels/room-holosign.js)
  if (Array.isArray(flags.look?.holo)) dress.holo = flags.look.holo.filter((x) => x && typeof x.text === 'string').slice(0, 8).map((x) => ({ text: x.text.slice(0, 24), sub: typeof x.sub === 'string' ? x.sub.slice(0, 48) : '', font: typeof x.font === 'string' ? x.font : null, subFont: typeof x.subFont === 'string' ? x.subFont : null, hex: /^#[0-9a-f]{6}$/i.test(x.hex || '') ? x.hex : null }));
  // `look.holo3d`: { depth, slices, glitch, spin }, the holosign's words as volumes of light (holoVolume clamps it)
  if (flags.look?.holo3d && typeof flags.look.holo3d === 'object') dress.holo3d = { ...flags.look.holo3d };
  if (Array.isArray(flags.look?.inscription)) dress.inscription = flags.look.inscription.filter((s) => typeof s === 'string').slice(0, 2).map((s) => s.slice(0, 32));
  // a venue's set (`flags.tv_public`): on whenever its room is open, every one of them showing the same picture
  if (flags.tv_public === true) dress.public = true;
  // a seat door's sections, so the Stage can put your tickets for them on its card
  if (flags.seat_door && typeof flags.seat_door === 'object') dress.door = { stands: flags.seat_door.stands, sections: Array.isArray(flags.seat_door.sections) ? flags.seat_door.sections : null };
  // `stove`: a hob the cooking plugin heats (`stove_tier`), not one that's only drawn as one; the
  // Kitchen Stage stands you at a real one first (room-stage.js cookFrame)
  const stove = flags.stove_tier ? { stove: true } : {};
  const lab = flags.crafting_station === 'chem_lab' ? { lab: labGrade(flags) } : {};
  // `look.open`: how wide a Cachet's turntable is, when it stands in a false wall wider than the default (cachetWing)
  const open = Number(flags.look?.open) > 0 ? { open: Number(flags.look.open) } : {};
  // `look.pod`: a MORPHEX pod you step into on the Stage (panels/room-morphex.js); without it the pod is only looked at
  if (flags.look?.pod && flags.cosmetic_machine) open.pod = true;
  // `look.tattoo`: a tattoo chair you sit in to try designs on (panels/room-tattoo.js); the chair's `cosmetic_machine` sells them
  if (flags.look?.tattoo && flags.cosmetic_machine) open.tattoo = true;
  // `opens_dark` (plugins/yacht): a mirror that shows the light behind it only with the room's lamps off
  if (flags.opens_dark === true) open.opens_dark = true;
  return { arche, form: formOf(arche, flags, grams, { annex }), dims: dimsOf(arche, grams, flags, { annex }), crt: flags.tv_skin === 'crt', wear, seed: rowSeed(flags.item_id || f.name || f.id), ...dress, ...stove, ...lab, ...open };
}
// A CACHET IN A FALSE WALL. The turntable (the cabinet one side, what it hides the other) is CACHET_OPEN wide, or
// `look.open` (the piece's `open`).
// A disguise piece authored wider than that (flags.look.dims) stands in a false wall: plaster wings either side
// of the opening, a header to the ceiling, and a dark alcove as deep as the piece behind, which is where what
// it hides waits until the turntable brings it round (gl/room-mesh.js cachetFrame).
export const CACHET_OPEN = 2.2;
export const cachetWing = (p) => (p.keypad ? Math.max(0, (p.w - (p.open || CACHET_OPEN)) / 2) : 0);
// The turntable's own piece: the opening's width, the same place, depth and height.
export const cachetInner = (p) => (cachetWing(p) > 0 ? { ...p, w: p.w - 2 * cachetWing(p) } : p);
// WHERE A CACHET'S KEYPAD IS, in the piece's own frame (x across, y up, z out to its face): a plate on the false
// wall's +x wing at switch height, or, with no wing to take it, a small pad standing on the +x end of the worktop.
// +x is the piece's own right, so it's the left end to somebody facing it. The keypad's station is put here (roomLayout) and gl/room-mesh.js cachetPad draws it here, so the
// click and the thing you can see are one place. `wall` says which.
export function cachetPad(p, k = 1) {
  const wing = cachetWing(p);
  if (wing >= 0.14 * k) return { x: p.w / 2 - wing / 2, y: 1.2 * k, z: p.d / 2, wall: true };
  return { x: p.w / 2 - 0.13 * k, y: 1.07 * k, z: p.d / 2 - 0.07 * k, wall: false };
}

// A chem lab's grade, from its station's quality (plugins/synthesis reads the same key for its
// bonus): what gl/lab-mesh.js draws it as.
export const LAB_GRADES = Object.freeze(['standard', 'refined', 'pristine']);
export const labGrade = (flags = {}) => (LAB_GRADES.includes(flags.station_quality) ? flags.station_quality : 'standard');
function rowSeed(s) { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }

// A room's rows laid out: what each is drawn as and where it stands. Authored rows first, by what
// needs a wall (placeRank) and then by id, each at its own `flags.spot` when it was given one, else
// worked out fresh every time; then player rows at the spot they were stamped with, or one worked out
// now, listed in `stamps` for the caller to write. `itemOf` is the item a row came from.
// Whether a floor piece at `spot` stands in a way through the room (keepClear's `way` rects): a doorway, the
// room's own door, the en-suite's or balcony's, a flight of stairs or its landing. A hung piece blocks a doorway it
// hangs across; one stood on another never does.
export function wayBlocked(spec, look, spot) {
  if (!spot || spot.on) return false;
  const S = { w: FLAT_ROOM.w, d: FLAT_ROOM.d, h: FLAT_ROOM.h, ...spec }, q = resolveSpot(S, spot, look.dims || dimsOf(look.arche));
  if (pieceHangs(look)) return !!overDoorway(S, { ...q, arche: look.arche, form: look.form });
  const fp = footprint(q);
  return keepClear(S).some(([a, b, c, e, , tag]) => tag === 'way' && fp[0] < b - 0.01 && fp[1] > a + 0.01 && fp[2] < e - 0.01 && fp[3] > c + 0.01);
}
export function layRows(rows, spec, { annex = false, finish = 'plain', itemOf = () => null } = {}) {
  const look = (f) => rowLook(f, itemOf(f), { annex, finish });
  const drawn = rows.filter(rowDrawn);
  const authored = drawn.filter((f) => f.origin !== 'player').map((f) => ({ f, L: look(f) }))
    .sort((a, b) => placeRank(a.L) - placeRank(b.L) || String(a.f.id).localeCompare(String(b.f.id)));
  const player = drawn.filter((f) => f.origin === 'player').sort((a, b) => String(a.created_at || a.id).localeCompare(String(b.created_at || b.id)));
  const pieces = [], stamps = [];
  // A turned Cachet shows what it hid. Sealed, the payload says nothing about what's behind it.
  const turned = (f) => { const h = f.flags?.conceal_hides && rows.find((x) => x.id === f.flags.conceal_hides); return h && !h.flags?.concealed ? { form: 'chemwall', turned: h.name, lab: labGrade(h.flags) } : {}; };
  const add = (f, spot) => {
    const cover = coverOf(f);
    if (cover) return pieces.push({ id: f.id, name: cover, ...look(f), spot, verbs: [], container: false, ...(annex ? { annex: true } : {}) });
    pieces.push({ id: f.id, name: f.name, ...look(f), ...turned(f), ...(f.flags?.conceal_hides ? { keypad: true } : {}), spot, verbs: Array.isArray(f.flags?.interactions) ? f.flags.interactions : [], container: f.object_type === 'container', ...(annex ? { annex: true } : {}) });
  };
  // what a player put somewhere stays there: a piece of the flat's own that the rules would now stand in it goes
  // somewhere else, if there's anywhere
  const theirs = player.filter((f) => f.flags?.spot && !f.flags.spot.on).map((f) => ({ id: f.id, ...look(f), spot: f.flags.spot })).filter((p) => !p.flat && p.form !== 'rug' && p.form !== 'awning');
  const inTheirs = (L, spot) => {
    if (!theirs.length || !spot || spot.on || L.form === 'rug' || L.form === 'awning') return false;
    const box = pieceBoxes({ ...resolveSpot(spec, spot, L.dims), form: L.form });
    return theirs.some((p) => pieceHangs(p) === pieceHangs(L) && pieceBoxes({ ...resolveSpot(spec, p.spot, p.dims), form: p.form }).some((g) => box.some((b) => b[0] < g[1] - 0.01 && b[1] > g[0] + 0.01 && b[2] < g[3] - 0.01 && b[3] > g[2] + 0.01)));
  };
  const fresh = (f, bases) => {
    const L = look(f), at = (ps) => placeSpot(spec, ps, L.arche, L.dims, { crt: L.crt, form: L.form, bases });
    const spot = at(pieces) || { at: [0, +(spec.d / 2).toFixed(2)], turn: 0 };
    return (f.origin !== 'player' && inTheirs(L, spot) && at([...pieces, ...theirs])) || spot;
  };
  // ⚠ NOTHING STANDS IN A WAY THROUGH. A spot written before its room was on a building's walk (or before a stair
  // went in) could put a chair in a doorway: the Embassy's waiting chairs stood in the door you'd walk through.
  // A kept spot that blocks a door or a stair is worked out again by the rules; only if nothing fits does it stay.
  // `spot_staff`: staff put it there by hand in the arrange mode (plugins/roomstage arrangeLayout), in the way or not,
  // as a hallway needs; it stays where they put it.
  const kept = (f, bases) => {
    const L = look(f), spot = f.flags.spot;
    // (a player's own set or cabinet stays on the wall they hung it on, over a doorway or not)
    if (f.flags.spot_staff || (f.origin === 'player' && pieceHangs(L)) || !wayBlocked(spec, L, spot)) return spot;
    return placeSpot(spec, pieces, L.arche, L.dims, { crt: L.crt, form: L.form, bases }) || spot;
  };
  // every kept spot that stands clear goes down first, so one moved out of a way is placed round all of them (moved
  // first, a fridge out of the doorway landed on the sink run laid after it)
  const blocks = (f) => !f.flags.spot_staff && wayBlocked(spec, look(f), f.flags.spot);
  for (const { f } of authored.filter((x) => x.f.flags?.spot && !blocks(x.f))) add(f, f.flags.spot);
  for (const { f } of authored.filter((x) => x.f.flags?.spot && blocks(x.f))) add(f, kept(f, true));
  const free = authored.filter((x) => !x.f.flags?.spot);
  // a home is laid out as a whole (room-home.js), round what's already down
  const plan = isHomeSpec(spec) && free.length ? layHome(spec, pieces, free.map(({ f, L }) => ({ id: f.id, ...L })), { clear: Object.assign((p, spot) => !inTheirs(p, spot), { pieces: theirs }) }) : null;
  for (const { f } of plan ? plan.map((q) => free.find((x) => x.f.id === q.id)) : free) add(f, plan?.find((q) => q.id === f.id)?.spot || fresh(f, true));
  for (const f of player.filter((x) => x.flags?.spot)) add(f, kept(f, false));
  for (const f of player.filter((x) => !x.flags?.spot)) { const spot = fresh(f, false); add(f, spot); stamps.push({ row: f, spot }); }
  return { pieces, stamps };
}

// ── arranging by hand (plugins/roomstage `arrange layout`, panels/room-arrange.js) ──────────────────
// Whether a laid-out piece (one of layRows' pieces: arche, dims, form, crt) may stand at `spot` among `others`,
// by placeSpot's own rules: in the room, out of the way in, the window, the kitchen's aisle and the screen's view,
// and clear of every other piece. A hung piece (a flat screen, a wall cabinet) only ever hangs on a wall.
export const pieceHangs = (p) => (p.arche === 'screen' && !p.crt) || hungOf(p.arche, p.form);
export function spotFits(spec, others, p, spot, { byHand = false } = {}) {
  if (spot?.on) return stackFits(spec, others, p, spot);
  if (!spot || (pieceHangs(p) && !spot.wall)) return false;
  const arche = ARCHETYPES[p.arche] ? p.arche : 'prop';
  return !!placeSpot(spec, others, arche, p.dims || dimsOf(arche), { crt: !!p.crt, form: p.flat ? 'rug' : p.form || null, test: spot, byHand });
}
// ── stacking in the arrange mode: a small piece stood on a table, a desk or a dresser ───────────────
// A stacked spot is { on: <base id>, x, turn? }: `x` metres along the base's width from its middle, `turn` a quarter
// turn on top of the base's own. roomLayout already stands such a piece on its base's top; these say what may go
// where, for the client's drag and the server's check alike.
const STACK_NOT = new Set(['treadmill', 'pool', 'stage', 'runway', ...CLUB_STAGES, 'podbooth', 'rail', 'grill', 'barwall', 'chemwall', 'console', 'boxoffice', 'cashcage', 'sportsbook', 'dutydesk', 'deskbank']);
export const stackBase = (p) => !!p && !p.spot?.on && !pieceHangs(p) && !p.flat && !STACK_NOT.has(p.form)
  && (p.arche === 'table' || p.arche === 'surface' || p.arche === 'store' || p.arche === 'cabinet');
export const stackable = (p) => !!p && !pieceHangs(p) && !p.flat && p.form !== 'rug' && p.form !== 'awning'
  && (p.arche === 'top' || p.arche === 'small' || p.arche === 'prop' || p.arche === 'deck' || (p.arche === 'screen' && !!p.crt));
const stackDims = (p) => p.dims || dimsOf(ARCHETYPES[p.arche] ? p.arche : 'prop');
// the base laid where its spot puts it, in the room's units
const baseAt = (spec, b) => resolveSpot(spec, b.spot, stackDims(b));
// how much of the base's width a piece stood on it at quarter turn `t` takes, and its depth across, in metres
const across = (dims, t) => (quarter90(t) ? [dims[1], dims[0]] : [dims[0], dims[1]]);
const quarter90 = (t) => ((Math.round((Number(t) || 0) / 90) % 2) + 2) % 2;
// Whether `p` may stand at the stacked `spot` among `others`: on a base that takes it, inside its top, clear of what
// else stands there.
export function stackFits(spec, others, p, spot) {
  const b = others.find((o) => o.id === spot?.on);
  if (!b || !stackBase(b) || !stackable(p)) return false;
  const k = unitsPerM(spec), B = baseAt(spec, b), bw = B.w / k, bd = B.d / k, [w, d] = across(stackDims(p), spot.turn), x = Number(spot.x) || 0;
  if (w > bw + 1e-6 || d > bd + 1e-6 || Math.abs(x) + w / 2 > bw / 2 + 1e-6) return false;
  return others.every((o) => o.id === p.id || o.spot?.on !== b.id || Math.abs((Number(o.spot.x) || 0) - x) >= (across(stackDims(o), o.spot.turn)[0] + w) / 2 - 0.005);
}
// The stacked spot for `p` dropped at (u, v) (room units) facing `turn`, on whichever base is under that point and
// has room near it; null when there's none, and it goes on the floor.
export function stackSpotAt(spec, others, p, u, v, turn = 0) {
  if (!stackable(p)) return null;
  const k = unitsPerM(spec);
  for (const b of others) {
    if (!stackBase(b)) continue;
    const B = baseAt(spec, b), [fu, fv] = facing(B.turn), su = -fv, sv = fu, du = u - B.u, dv = v - B.v;
    const along = (du * su + dv * sv) / k, out = (du * fu + dv * fv) / k;
    if (Math.abs(along) > B.w / k / 2 || Math.abs(out) > B.d / k / 2) continue;
    const rel = ((Math.round(((Number(turn) || 0) - B.turn) / 90) * 90) % 360 + 360) % 360, w = across(stackDims(p), rel)[0], half = B.w / k / 2 - w / 2;
    if (half < -1e-6) continue;
    // nearest the drop first, then outward a few cm at a time
    const x0 = Math.max(-half, Math.min(half, along));
    for (let s = 0; s <= 2 * half + 0.05; s += 0.05) for (const x of s ? [x0 + s, x0 - s] : [x0]) {
      if (x < -half - 1e-6 || x > half + 1e-6) continue;
      const spot = { on: b.id, x: Math.round(x * 100) / 100, ...(rel ? { turn: rel } : {}) };
      if (stackFits(spec, others, p, spot)) return spot;
    }
  }
  return null;
}
// Where a stacked piece stands, as resolveSpot says for one on the floor (with `rise`, the base's top), or null.
export function stackPlace(spec, others, spot, dims) {
  const b = others.find((o) => o.id === spot?.on);
  if (!b) return null;
  const k = unitsPerM(spec), B = baseAt(spec, b), [fu, fv] = facing(B.turn), x = (Number(spot.x) || 0) * k, [w, d, h] = dims.map((n) => n * k);
  const lift = spotLift(spec, spot, h, k);
  return { u: B.u - fv * x, v: B.v + fu * x, turn: B.turn + (spot.turn || 0), w, d, h, wall: null, rise: B.h, on: b.id, ...(lift ? { lift } : {}) };
}

// A hand-placed spot as the server keeps it: { wall, along } with its back to a wall, or { at: [u, v], turn } out
// in the room, turned a quarter at a time. Null for anything else.
export function cleanSpot(s) {
  const r2 = (x) => Math.round(x * 100) / 100;
  if (!s || typeof s !== 'object') return null;
  // a lift to the centimetre, within 4 m either way; a percentage stays one, so it follows the wall
  const lf = typeof s.lift === 'string' && s.lift.trim().endsWith('%') ? (Number.isFinite(spotHeight(s.lift, 1)) ? `${r2(Math.max(-100, Math.min(100, parseFloat(s.lift))))}%` : null)
    : Number.isFinite(Number(s.lift)) && Number(s.lift) ? r2(Math.max(-4, Math.min(4, Number(s.lift)))) : null;
  const up = lf && lf !== '0%' ? { lift: lf } : {};
  if (s.on) {
    const t = ((Math.round((Number(s.turn) || 0) / 90) * 90) % 360 + 360) % 360;
    return typeof s.on === 'string' && Number.isFinite(Number(s.x)) ? { on: s.on, x: r2(Number(s.x)), ...(t ? { turn: t } : {}), ...up } : null;
  }
  if (s.wall) return WALL_TURN[s.wall] !== undefined && Number.isFinite(Number(s.along)) ? { wall: s.wall, along: r2(Number(s.along)), ...up } : null;
  if (!Array.isArray(s.at) || s.at.length !== 2 || !s.at.every((x) => Number.isFinite(Number(x)))) return null;
  const turn = ((Math.round((Number(s.turn) || 0) / 90) * 90) % 360 + 360) % 360;
  return { at: [r2(Number(s.at[0])), r2(Number(s.at[1]))], turn, ...up };
}
// The words of an arrange mode Save (`arrange layout ...` less its two verbs), as the game (plugins/roomstage) and the
// Room Lab (tools/modelshop) both read them: `<id>@<spot>` moves a piece, `+<item>@<spot>` adds one, `-<id>` takes one
// out. A spot is `<wall>:<along>` or `<u>,<v>,<turn>`. Null if any word doesn't read; at most `max` words.
export function parseLayout(words, max = 80) {
  const out = [];
  for (const w of words.slice(0, max)) {
    if (w.startsWith('-') && w.length > 1) { out.push({ id: w.slice(1), remove: true }); continue; }
    const at = w.lastIndexOf('@');
    if (at < 1) return null;
    const add = w.startsWith('+'), id = w.slice(add ? 1 : 0, at);
    // any spot may end `^<lift>`: raised that many metres (or `^40%` of the wall's height), to the centimetre
    const up = /\^(-?[\d.]+%?)$/.exec(w.slice(at + 1)), s = up ? w.slice(at + 1, -up[0].length) : w.slice(at + 1), lift = up ? (up[1].endsWith('%') ? up[1] : Number(up[1])) : undefined;
    // `on:<base id>:<x>:<turn>` stands it on another piece (stackFits)
    const on = /^on:(.+):(-?[\d.]+):(-?\d+)$/.exec(s);
    if (on) { const spot = cleanSpot({ on: on[1], x: on[2], turn: on[3], lift }); if (!id || !spot) return null; out.push(add ? { item: id, spot, add: true } : { id, spot }); continue; }
    const wall = /^(left|right|front|back):(-?[\d.]+)$/.exec(s), free =/^(-?[\d.]+),(-?[\d.]+),(-?\d+)$/.exec(s);
    const spot = cleanSpot(wall ? { wall: wall[1], along: wall[2], lift } : free ? { at: [free[1], free[2]], turn: free[3], lift } : null);
    if (!id || !spot) return null;
    out.push(add ? { item: id, spot, add: true } : { id, spot });
  }
  return out;
}

// The order authored pieces are placed in: what needs a wall first, what goes on or under it after.
const PLACE_ORDER = ['bed', 'shower', 'wardrobe', 'cold', 'sink', 'hob', 'surface', 'toilet', 'store', 'cabinet', 'fireplace', 'screen', 'deck', 'sofa', 'bench', 'seat', 'table', 'top', 'small', 'prop'];
export const placeRank = (p) => { const i = PLACE_ORDER.indexOf(p.arche); return (i < 0 ? PLACE_ORDER.length : i) + (p.form === 'microwave' ? 12 : 0); };
const clampN = (x, lo, hi, dflt) => (Number.isFinite(Number(x)) ? Math.max(lo, Math.min(hi, Number(x))) : dflt);

// ── A ROOM THAT ISN'T A BOX ───────────────────────────────────────────────────────────────────────
// `flags.room.hull`, for a room inside a ship's hull or deckhouse (the Echelon's; scripts/content/echelon-fit.mjs):
//   sides  [[v, floor, head], ...]: the half-width of the room at `v` metres back from the front wall, at the floor
//          and at the ceiling (a deckhouse's glass leans in, a hull's side flares out). Linear between rows. The
//          room's `w` is the widest of them doubled; the side walls follow the rows instead of standing at ±w/2.
//   rake   metres the front wall's head stands back from its foot: a raked windscreen
//   deck   true for an open deck: no walls, a rail along the sides and ends (and the room is `open`)
//   rail   the rail's height, metres (1.05), or false where the ship's own model draws one
// The front and back walls are as wide as the sides are where they meet them. A door goes in either, or in a side that
// stands straight up at the room's full width (a wheelhouse's, onto its wing). `flags.room.panes` on its left or right
// are windows cut in its side, with its `glass` or without.
// Returns the clean spec or null.
export function hullSpecOf(raw, w, d, h, glass = []) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const hu = w / 2;
  let sides = (Array.isArray(raw.sides) ? raw.sides : []).filter((r) => Array.isArray(r) && Number.isFinite(+r[0]) && Number.isFinite(+r[1]))
    .map((r) => { const a = clampN(r[1], 0.3, hu, hu); return [clampN(r[0], 0, d, 0), a, clampN(r[2] ?? a, 0.3, hu, a)]; })
    .sort((a, b) => a[0] - b[0]);
  if (!sides.length) sides = [[0, hu, hu], [d, hu, hu]];
  if (sides[0][0] > 0) sides.unshift([0, sides[0][1], sides[0][2]]);
  if (sides[sides.length - 1][0] < d) { const l = sides[sides.length - 1]; sides.push([d, l[1], l[2]]); }
  const out = { sides: sides.map((r) => r.map((x) => +(+x).toFixed(3))) };
  const rake = clampN(raw.rake, 0, d / 2, 0);
  if (rake > 0.01) out.rake = +rake.toFixed(3);
  if (raw.deck === true) { out.deck = true; out.rail = raw.rail === false ? 0 : clampN(raw.rail, 0.6, 1.6, 1.05); }
  // which of the walls it draws are glass (the room's `glass`)
  const gl = glass.filter((x) => x === 'left' || x === 'right' || (x === 'front' && out.rake));
  if (gl.length) out.glass = gl;
  return out;
}
// The half-width of a hull room at `v`, at height fraction `t` (0 the floor, 1 the ceiling).
export function hullHalf(hull, v, t = 0) {
  const S = hull.sides;
  let i = 0; while (i < S.length - 2 && S[i + 1][0] < v) i++;
  const a = S[i], b = S[i + 1] || a, k = b[0] > a[0] ? Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0]))) : 0;
  const f = a[1] + (b[1] - a[1]) * k, c = a[2] + (b[2] - a[2]) * k;
  return f + (c - f) * t;
}
// The v stations a hull room's walls are drawn between: its rows, and where the rake meets the sides.
export function hullStations(hull, d) {
  const vs = new Set(hull.sides.map((r) => r[0]));
  if (hull.rake) vs.add(hull.rake);
  return [...vs].filter((v) => v >= 0 && v <= d).sort((a, b) => a - b);
}
// Where you can stand in a hull room: a strip for each pair of stations, as wide as the narrower end, off the walls
// by the body's margin (and clear of the foot of a raked screen).
function hullRects(S, ft) {
  const H = S.hull, m = (H.deck ? 0.45 : 0.9) * ft, vs = hullStations(H, S.d), out = [], v0 = m + (H.rake ? H.rake * 0.45 : 0);
  for (let i = 0; i < vs.length - 1; i++) {
    const a = Math.max(vs[i], v0), b = Math.min(vs[i + 1], S.d - m);
    if (b - a < 0.05) continue;
    const half = Math.min(hullHalf(H, vs[i]), hullHalf(H, vs[i + 1])) - m;
    if (half > 0.1) out.push([-half, half, a, b]);
  }
  return out.length ? out : [[-S.w / 2 + m, S.w / 2 - m, m, S.d - m]];
}

// THE HOLOSIGN'S PODIUM AND GLOBE: where they stand, read by gl/room-decor.js (the mesh) and panels/room-holosign.js, which hangs the panels round
// the globe and lays the hand panel on the reader jutting from the podium's front. ph is the podium's height.
export function holoPodium(p) {
  const R = Math.min(p.w * 0.4, 0.36), ph = 0.98, pw = 0.42, pd = Math.min(0.42, Math.max(0.3, p.d));
  // the reader on its front: rw wide, jutting `reach` out, its top falling rDrop from rTop toward you
  return { R, ph, pw, pd, rw: 0.34, reach: 0.17, rTop: ph - 0.04, rDrop: 0.1, cy: Math.max(ph + 0.6, p.h - R + 0.02) };
}
