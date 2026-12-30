// The Layover's rooms fitted to its GLASS model (glass/models/reach-layover.js, rebuilt 2026-12-29;
// docs/proposals/reach-rebuild.md). The model doesn't move to fit the rooms: every size here is worked out from
// client/shared/layover-plan.js, the table both read. Idempotent: a file is only written when it would change.
//
//   node scripts/content/layover-rooms.mjs          (writes; then fit-room-doors.mjs --write, then npm run content:import)
//   node scripts/content/layover-rooms.mjs --check  (says what would change, writes nothing)
//
// THE ROOMS, every one facing south onto Main Street (face 180: the front wall is the street's side, `u` runs west
// and `v` runs back, north, from the front wall):
//   lobby         the Front Office, the tower's ground floor. Amos's Room is behind it, the walk is off its east side
//                 and the utility cellar is under a hatch behind the desk.
//   walk1, walk2  the covered walk and the gallery over it, each open along the front onto the court. The court (the
//                 pool, the fence, the sign) is the model's own: `cut_front` stops the storey's cut at the rail.
//   cabins        1 and 2 off the walk (cass, marla), 3, 4 and 5 off the gallery (bram, doc, del). Each window onto
//                 the walk is a pane in the cabin and a hole (`twoway`, clear) in the walk's back wall.
import fs from 'node:fs';
import { canonicalJson } from './lib.mjs';
import { flightOf, stairSpecOf, WALL_T } from '../../client/shared/room-layout.js';
import { LAYOVER } from '../../client/shared/layover-plan.js';
import { TILE_M } from '../../client/shared/world-scale.js';

const CHECK = process.argv.includes('--check');
const Z = 'content/zones/', CN = 'content/connections/', FU = 'content/furniture/';
const staged = new Map(), put = (file, obj) => staged.set(file, obj);
const read = (f) => (staged.has(f) ? JSON.parse(JSON.stringify(staged.get(f))) : JSON.parse(fs.readFileSync(f, 'utf8')));

const P = 'zone_bld_900_1171_', FACADE = 'zone_the_reach_873_1954', UTIL = 'zone_util_zone_bld_900_1171_lobby';
const LOBBY = P + 'lobby', BED = P + 'bed', WALK = P + 'walk1', UPPER = P + 'walk2';
const CASS = P + 'cabin_cass', C2 = P + 'cabin_marla', BRAM = P + 'cabin_bram', C4 = P + 'cabin_doc', C5 = P + 'cabin_del';

// ── THE NUMBERS ─────────────────────────────────────────────────────────────────────────────────────
const M = TILE_M, { T, W, F2, RAIL, DOOR, FRONT, SIDE, BAY, CABIN, STAIR } = LAYOVER, r2 = (x) => +x.toFixed(2);
const wt = WALL_T / M;
// each room's inside as [west x, east x, front y, back y], tiles: a wall's thickness in from the model's walls, and
// half the double wall either side of the line between two rooms
const IN = {
  office: [T.x0 + wt, T.x1 - wt, FRONT, T.y0 + wt],
  bed: [T.x0 + wt, T.x1 - wt, T.y0 - wt, W.y0 + wt],
  walk: [T.x1 + wt, W.x1 - wt, RAIL - 0.0012 - wt, W.y1 + wt],
};
for (const [k, c] of BAY.entries()) IN['c' + k] = [c - 0.095 + wt, c + 0.095 - wt, W.y1 - wt, W.y0 + wt];
const size = (b) => ({ w: r2((b[1] - b[0]) * M), d: r2((b[2] - b[3]) * M) });
const uAt = (b, x) => ((b[0] + b[1]) / 2 - x) * M, vAt = (b, y) => (b[2] - y) * M;   // a model's place in a room's own metres
const across = (b, x) => r2(-uAt(b, x)), along = (b, y) => r2(vAt(b, y) - (b[2] - b[3]) * M / 2);   // a door's: east, or north, of its wall's middle
const G = 0.022;   // the model's plinth, which its ground-floor windows are measured from
const pane = (b, wall, at, half, z0, z1, floor = 0) => {
  const c = wall === 'front' || wall === 'back' ? uAt(b, at) : vAt(b, at), h = half * M - 0.03;
  return { wall, a: r2(c - h), b: r2(c + h), y0: r2((z0 - floor) * M), y1: r2((z1 - floor) * M), kind: 'sash' };
};

const H1 = r2(F2 * M), H2 = 2.6;   // the walk is as high as the model's gallery floor; the gallery stops under its tin roof
const stair = { at: [r2(uAt(IN.walk, STAIR.x0)), r2(vAt(IN.walk, STAIR.y))], climb: 'left', w: 1.0, going: 0.25, headroom: 2.8 };
const HEAD = flightOf(stairSpecOf(stair), H1).head;
const hatch = { at: [0.2, 1.1], climb: 'back', form: 'ladder', pitch: 80, w: 0.6, hatch: { lid: 'flush', coaming: 0.02 } }, HU = 2.8;   // under 2.6 or so a ladder's way-down line falls past its foot (room-layout.js crossLine) and the hatch never takes you
const HATCH_AT = [1.95, 6.6];   // where the cellar's ladder comes up: behind the desk, in the back corner

const room = (o) => ({ balcony: false, face: 180, studio: false, ...o });
const bayOf = (k, floor) => {
  const b = IN['c' + k], z = floor || G;
  return {
    ...size(b), h: 3,
    panes: [
      pane(b, 'front', BAY[k] + CABIN.win, CABIN.winHalf, z + 0.052, z + 0.128, floor),
      ...(floor || k < 2 ? [pane(b, 'back', BAY[k] + CABIN.back, CABIN.backHalf, floor ? z + 0.056 : z + 0.060, floor ? z + 0.136 : 0.156, floor)] : []),
    ],
    doors: { south: across(b, BAY[k] + CABIN.door) },
    cut_front: r2(((RAIL - 0.0008) * M - b[2] * M) * 1) ,
  };
};
// the same window from the walk's side: a clear hole in its back wall, onto the cabin behind it
const holes = (list, floor) => list.map(([k, to]) => { const z = floor || G, q = pane(IN.walk, 'back', BAY[k] + CABIN.win, CABIN.winHalf, z + 0.052, z + 0.128, floor); delete q.kind; return { ...q, clear: true, to }; });
const open = (h) => { const { w, d } = size(IN.walk); return [
  { wall: 'front', kind: 'open', a: r2(-w / 2 + 0.12), b: r2(w / 2 - 0.12), y0: 0, y1: h },
  { wall: 'left', kind: 'open', a: 0.25, b: r2(d - 0.25), y0: 1.0, y1: h },
]; };
const cabins = (list) => Object.fromEntries(list.map(([k, to]) => [to, across(IN.walk, BAY[k] + CABIN.door)]));
const walkCut = r2((RAIL - 0.0008 - IN.walk[2]) * M);
const DOWN = [[0, CASS], [1, C2]], UPST = [[0, BRAM], [1, C4], [2, C5]];

// ── HOW EACH ROOM IS FINISHED ───────────────────────────────────────────────────────────────────────
const CYAN = '#38e4ff', MAGENTA = '#ff50be', AMBER = '#ff9526';
const boards = (hex, h = 1.05) => ({ kind: 'walnut', hex, rail: 0.95, y1: h, trim: '#2e2216' });
const TEAL = { wall: '#86988c', trim: '#3a2a1c', ceiling: '#5c5648' };
const PLAIN = { wall: '#9a8c74', trim: '#4a3624', ceiling: '#6e6250' };
const GREY = { wall: '#6e6254', trim: '#3a2a1c', ceiling: '#463a2e' };
// the outside wall of the cabins, planked to the top, as the model draws it
const PLANKS = (h) => ({ kind: 'walnut', hex: '#8c7c62', rail: 0.95, y1: h, pitch: 1.3, trim: '#3a2c1e', over: true });
const number = (b, k, n, lit, floor) => ({ wall: 'back', along: r2(uAt(b, BAY[k] + CABIN.door)), y: r2(((floor || G) + 0.149 - floor) * M), text: String(n), style: 'neon', hex: CYAN, h: 0.3, lit });
const SPECS = {
  [LOBBY]: room({
    ...size(IN.office), h: 3.5, ground: 'boards', tone: TEAL,
    street_door: { kind: 'glasslock', w: 1.2, trim: '#5a3a22', glass: '#a08a5a' },
    panes: [
      pane(IN.office, 'front', DOOR - 0.093, 0.036, G + 0.040, 0.162), pane(IN.office, 'front', DOOR + 0.093, 0.036, G + 0.040, 0.162),
      pane(IN.office, 'right', 0.100, 0.034, G + 0.050, 0.160),
    ],
    doors: { east: along(IN.office, SIDE), down: HATCH_AT },
    decor: {
      walls: boards('#46605a'),
      signs: [
        { wall: 'right', along: 5.15, y: 2.62, text: 'ROOMS', sub: 'BY THE WEEK. NO NAMES TAKEN.', style: 'paint', hex: '#e8dcc0', h: 0.2 },
        { wall: 'left', along: r2(vAt(IN.office, SIDE)), y: 2.5, text: 'CABINS', style: 'neon', hex: AMBER, h: 0.17, lit: true },
      ],
      payphone: [{ wall: 'back', at: -1.5, y: 1.45, note: true }],
      fans: [[-0.4, 3.0, 0.65]],
      pendants: [{ at: [1.0, 4.6], y: 2.3, kind: 'school', k: 0.4, tint: [1.15, 0.92, 0.7] }, { at: [1.0, 5.7], y: 2.3, kind: 'school', k: 0.4, tint: [1.15, 0.92, 0.7] }],
    },
  }),
  [BED]: room({
    ...size(IN.bed), h: 3.2, ground: 'boards', tone: PLAIN, decor: { walls: boards('#6a4c32') },
    panes: [pane(IN.bed, 'right', -0.275, 0.032, G + 0.056, 0.156), pane(IN.bed, 'back', (T.x0 + T.x1) / 2 + CABIN.back, CABIN.backHalf, G + 0.060, 0.156)],
  }),
  [WALK]: room({
    ...size(IN.walk), h: H1, ground: 'boards', tone: GREY, stair, cut_front: walkCut, panes: open(3.0), twoway: holes(DOWN, 0),
    doors: { west: along(IN.walk, SIDE), north: cabins(DOWN) },
    decor: {
      rug: false, walls: PLANKS(H1),
      signs: [
        number(IN.walk, 0, 1, true, 0), number(IN.walk, 1, 2, false, 0),
        { wall: 'back', along: r2(uAt(IN.walk, BAY[2] - 0.048)), y: 2.55, text: 'ICE', style: 'neon', hex: CYAN, h: 0.26, lit: true },
        { wall: 'right', along: r2(vAt(IN.walk, SIDE)), y: 2.55, text: 'OFFICE', style: 'neon', hex: AMBER, h: 0.17, lit: true },
      ],
    },
  }),
  [UPPER]: room({
    ...size(IN.walk), h: H2, ground: 'boards', tone: GREY, cut_front: walkCut, panes: open(2.4), twoway: holes(UPST, F2),
    doors: { north: cabins(UPST), down: HEAD },
    decor: { rug: false, walls: PLANKS(H2), signs: [number(IN.walk, 0, 3, true, F2), number(IN.walk, 1, 4, false, F2), number(IN.walk, 2, 5, false, F2)].map((s) => ({ ...s, y: 2.33, h: 0.24 })) },
  }),
  [CASS]: room({ ...bayOf(0, 0), ground: 'boards', tone: PLAIN, decor: { walls: boards('#5e4a34') } }),
  [C2]: room({ ...bayOf(1, 0), ground: 'boards', tone: PLAIN, decor: { walls: boards('#6a4c32') } }),
  [BRAM]: room({ ...bayOf(0, F2), ground: 'boards', tone: PLAIN, decor: { walls: boards('#5e432c') } }),
  [C4]: room({ ...bayOf(1, F2), ground: 'boards', tone: PLAIN, decor: { walls: boards('#6a4c32') } }),
  [C5]: room({ ...bayOf(2, F2), ground: 'boards', tone: PLAIN, decor: { walls: boards('#46605a') } }),
  [UTIL]: room({ w: 2.8, d: 2.8, h: HU, windowless: true, ground: 'concrete', stair: hatch, decor: { rug: false, strips: [{ at: [-0.8, 1.4], cage: true }] }, tone: { wall: '#8a8a84', trim: '#3a3a36', ceiling: '#7a7a74' } }),
};

// ── THE TEXT ────────────────────────────────────────────────────────────────────────────────────────
const TEXT = {
  [FACADE]: "A tall office in chalky turquoise board with two storeys of cabins running off the side of it, and out by the road a red neon arrow big enough to land by. The cabins open onto a walk and a gallery over it, and those look out on a pool nobody's allowed in. The C in VACANCY has been dead for years. This is Amos Dune's place. If you've got a key here, Amos has decided you're staying.",
  [LOBBY]: "A front office in turquoise board, warm with lamplight: a check-in desk, a wall of pigeonholes with the keys in them, and a couch that gave up years ago. People come here to ask Amos for a room, a name or a way in, and mostly to find out whether he'll give them one. The side door goes out to the cabins.",
  [BED]: "The keeper's room, behind the office so Amos hears every door. A narrow bed, a footlocker, and a gun-belt looped over the bedpost, oiled and within reach. The window looks at the side of the Coyote's Rest, which tells him most of what he needs to know about the evening.",
  [WALK]: "The covered walk along the front of the cabins, open down one side to the pool. The pool's full, lit, and shut, with a chain across to say so. Two numbered doors, a couple of tin chairs, an ice machine and a drinks machine that both work if you hit them. The stairs go up to the gallery.",
  [UPPER]: "The gallery over the walk, under a tin roof that ticks when the sun goes off it. Three more doors, somebody's towels on the rail, and the whole of the pool below with the big red arrow coming round over it. Past that it's just desert.",
  [CASS]: "A cramped room kept flight-deck tidy: sectional charts pinned over the bed, a footlocker padlocked twice, and the whole place smelling faintly of avgas and machine oil.",
  [C2]: "A motel cabin: a sagging bed, one chair, a basin, and a window onto the walk with magenta light round the edge of it. Nobody lives in it right now, and it shows.",
  [BRAM]: "More workshop than bedroom: a bench of scavenged parts, a half-built something lying open, and solder burns freckling the windowsill. The bed is clearly an afterthought.",
  [C4]: "A motel cabin on the gallery: a sagging bed, one chair, a basin, and a window with a view of the pool you can't swim in. Nobody lives in it right now, and it shows.",
  [C5]: "The end cabin, as far from the office as you can get and still owe rent. A sagging bed, one chair, a basin, and a back window onto nothing at all. Nobody lives in it right now, and it shows.",
};
const NAMES = { [WALK]: 'The Walkway', [UPPER]: 'The Upper Walkway' };

// ── THE ROOMS ON THE MAP ────────────────────────────────────────────────────────────────────────────
const GRID = {
  [LOBBY]: [0, 0, 0], [UTIL]: [0, 0, -1], [BED]: [0, -1, 0], [WALK]: [1, 0, 0], [CASS]: [1, -1, 0], [C2]: [2, -1, 0],
  [UPPER]: [1, 0, 1], [BRAM]: [1, -1, 1], [C4]: [2, -1, 1], [C5]: [3, -1, 1],
};
const EXITS = {
  [LOBBY]: { south: FACADE, north: BED, east: WALK, down: UTIL }, [UTIL]: { up: LOBBY }, [BED]: { south: LOBBY },
  [WALK]: { west: LOBBY, north: DOWN.map((q) => q[1]), up: UPPER }, [CASS]: { south: WALK }, [C2]: { south: WALK },
  [UPPER]: { down: WALK, north: UPST.map((q) => q[1]) }, [BRAM]: { south: UPPER }, [C4]: { south: UPPER }, [C5]: { south: UPPER },
};
for (const id of Object.keys(GRID)) {
  const f = Z + id + '.json', old = read(f), [grid_x, grid_y, grid_z] = GRID[id];
  put(f, { ...old, grid_x, grid_y, grid_z, exits: EXITS[id], ...(NAMES[id] ? { name: NAMES[id] } : {}), ...(TEXT[id] ? { description: TEXT[id] } : {}),
    flags: { ...old.flags, room: SPECS[id], ...(id === UTIL ? {} : { floor: 'boards' }) } });
}
{ const f = Z + FACADE + '.json', z = read(f); put(f, { ...z, description: TEXT[FACADE], flags: { ...z.flags, map_icon: 'bldg_motel' } }); }   // its own footprint on the map, the L and the pool
{ const f = 'content/quests/quest_reach_word.json', q = read(f); q.objectives = q.objectives.map((o) => (o.zone === UPPER ? { ...o, desc: NAMES[UPPER] } : o)); put(f, q); }

// One row an edge, the reverse implied. The last three are walls: cabins side by side on the grid with no way through.
for (const [id, a, b, dir, blocked = false] of [
  ['lobby_east_ly01', LOBBY, WALK, 'east'], ['lobby_north_ly02', LOBBY, BED, 'north'], ['walk1_up_ly03', WALK, UPPER, 'up'],
  ['walk1_north_ly04', WALK, CASS, 'north'], ['walk1_north_ly05', WALK, C2, 'north'],
  ['walk2_north_ly06', UPPER, BRAM, 'north'], ['walk2_north_ly07', UPPER, C4, 'north'], ['walk2_north_ly08', UPPER, C5, 'north'],
  ['cabin_cass_east_ly09', CASS, C2, 'east', true], ['cabin_bram_west_usfg', C4, BRAM, 'west', true], ['cabin_doc_west_nd2x', C5, C4, 'west', true],
]) { const full = 'conn_bld_900_1171_' + id, f = CN + full + '.json', old = fs.existsSync(f) ? read(f) : {}; put(f, { lockable: false, ...old, a, b, blocked, dir, id: full, one_way: false }); }

// ── THE FURNITURE ───────────────────────────────────────────────────────────────────────────────────
const piece = (id, zone, name, description, arche, form, extra = {}, look = {}) => put(FU + id + '.json', {
  description, flags: { look: { arche, form, ...look }, ...extra }, hp: null, hp_max: null, id, light_type: null, lumen_output: null,
  name, object_type: 'furniture', power_draw_kw: extra.vends ? 0.3 : null, price: 0, zone_id: zone,
});
const sit = { interactions: ['sit'] };
piece('furn_layover_keys', LOBBY, 'the key wall', "Pigeonholes up the wall behind the desk, a numbered key in each and a letter or two in some. Five of the numbers are cabins. Amos has never said what the others open.", 'prop', 'pigeonholes', { aliases: 'pigeonholes,keys,key board,letters', spot: { wall: 'right', along: 5.15 } }, { dims: [1.8, 0.3, 2.1] });
piece('furn_layover_coffee_table', LOBBY, 'a low table', 'A cable drum on its side with a sheet of glass on it, a full ashtray, and a magazine about boats.', 'table', 'coffee', { spot: { at: [-1.05, 2.4], turn: 90 } }, { dims: [0.9, 0.5, 0.42] });
piece('furn_layover_footlocker', BED, 'a footlocker', "A plank footlocker with a stencilled name painted out, and a padlock that's worth more than the box.", 'store', 'crate', { spot: { wall: 'left', along: 3.2 } });
piece('furn_layover_keeper_chair', BED, 'a chair', 'A kitchen chair, set where it can see the office door through the gap.', 'seat', 'chair', { ...sit, spot: { at: [-1.2, 1.1], turn: 0 } });
piece('furn_layover_ice', WALK, 'an ice machine', "A white chest that rattles all night. The ice comes out grey and tastes of the pipe, and there's a scoop on a chain because the last three scoops went home with people.", 'cold', 'chest', { aliases: 'ice machine,ice,scoop,chest', spot: { wall: 'back', along: r2(uAt(IN.walk, BAY[2] - 0.048)) } }, { dims: [0.95, 0.65, 0.95] });
piece('furn_layover_vendor', WALK, 'a drinks machine', "Half its rows are sold out and the rest are the ones nobody wants. A strip of tape says HIT HERE, with an arrow, and there's a dent at the end of the arrow.", 'prop', 'vendor', { aliases: 'vending machine,drinks machine,machine', spot: { wall: 'back', along: r2(uAt(IN.walk, BAY[2] + 0.012)) },
  interactions: ['vend'], plugged_in: true, vends: 'item_arcline_cola', vend_price: 6, vend_cooldown_s: 10, vend_line: 'You hit it where the arrow says. Something inside gives up, and a can drops into the tray.',
  vend_menu: [['item_arcline_cola', 'Cola', 6, '#7a1c1c'], ['item_cream_soda', 'Cream Soda', 7, '#e6d3a0'], ['item_energy_drink', 'GRID', 9, '#38c06a'], ['item_barley_water', 'Barley', 5, '#b89a5a']].map(([item, label, price, tint]) => ({ item, label, price, tint })),
}, { dims: [1, 0.8, 1.95], label: 'Cold Drinks', sub: 'Hit Here', tint: '#6a2450' });
piece('furn_layover_walk_chair_1', WALK, 'a tin chair', 'A pressed-tin motel chair, red once. It bounces a little when you sit back.', 'seat', 'chair', { ...sit, spot: { at: [r2(uAt(IN.walk, BAY[0] + 0.075)), 2.55], turn: 0 } });
piece('furn_layover_walk_chair_2', UPPER, 'a tin chair', "A pressed-tin motel chair with its back to the wall and its front to the desert. Somebody's left a boot under it, only the one.", 'seat', 'chair', { ...sit, spot: { at: [r2(uAt(IN.walk, BAY[0] + 0.075)), 2.55], turn: 0 } });
const BED_AT = { spot: { wall: 'back', along: 0.72 } }, BASIN = { spot: { wall: 'left', along: 1.1 } }, CHAIR = { ...sit, spot: { at: [-0.95, 2.35], turn: 90 } };
for (const [k, zone] of [['marla', C2], ['doc', C4], ['del', C5]]) {
  piece(`furn_layover_basin_${k}`, zone, 'a basin', 'A china basin with a crack mended in gold paint. The hot tap works most days.', 'sink', 'basin', BASIN);
  piece(`furn_layover_chair_${k}`, zone, 'a chair', 'A bentwood chair with a lamp-shaped ring on the seat and no lamp.', 'seat', 'chair', CHAIR);
}
piece('furn_layover_cass_locker', CASS, 'a footlocker', "A flight crew's locker, padlocked twice. The second padlock is newer than the first.", 'store', 'crate', { spot: { wall: 'left', along: 2.4 } });
piece('furn_layover_cass_charts', CASS, 'the charts', 'Sectionals pinned edge to edge, every one of them out of date and corrected by hand. Three routes are inked over so often the paper has gone through.', 'prop', 'corkboard', { aliases: 'charts,sectionals,maps,map', spot: { wall: 'right', along: 3.0 } }, { dims: [1.5, 0.05, 1.0] });
piece('furn_layover_bram_bench', BRAM, 'the workbench', "A door on two crates, covered in relays, coils and a kettle in pieces. Whatever he's building is under a cloth, and it's warm.", 'surface', 'desk', { aliases: 'bench,desk,parts,kettle,cloth', spot: { wall: 'left', along: 2.2 } });
piece('furn_layover_bram_stool', BRAM, 'a stool', 'A stool with a burn the exact shape of a soldering iron.', 'seat', 'stool', { ...sit, spot: { at: [-0.45, 2.2], turn: 90 } });

const PLACE = {
  furn_layover_desk: { look: { arche: 'surface', form: 'reception', dims: [2.1, 0.7, 1.05], dress: 'hotel' }, spot: { at: [1.0, 5.15], turn: -90 }, interactions: ['lean', 'examine'] },
  furn_bld_900_1171_a_worn_couch: { look: { arche: 'sofa', form: 'sofa', wear: 0.8 }, spot: { wall: 'left', along: 2.4 } },
  furn_bld_900_1171_a_bed: { look: { arche: 'bed', form: 'bed' }, spot: { wall: 'back', along: 1.3 } },
  furn_layover_bed_cass: BED_AT, furn_layover_bed_marla: BED_AT, furn_layover_bed_bram: BED_AT, furn_layover_bed_doc: BED_AT, furn_layover_bed_del: BED_AT,
};
for (const [id, add] of Object.entries(PLACE)) {
  const f = FU + id + '.json', row = read(f);
  put(f, { ...row, flags: { ...(row.flags || {}), ...add, ...(add.look ? { look: { ...(row.flags?.look || {}), ...add.look } } : {}) } });
}

const writes = [];
for (const [file, obj] of staged) {
  const text = canonicalJson(obj);
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) continue;
  writes.push(file);
  if (!CHECK) fs.writeFileSync(file, text, 'utf8');
}
console.log(`layover-rooms: ${writes.length} file(s) ${CHECK ? 'would change' : 'written'}`);
for (const f of writes) console.log('  ' + f);
