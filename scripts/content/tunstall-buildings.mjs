// ONE-SHOT: Rest Assured, the rooming house at 917,904 on Lever Lane, becomes Tunstall Buildings, a block of cheap
// flats: the first place people go when they leave the hostel up the lane.
//
//   node scripts/content/tunstall-buildings.mjs [--write]
//
// Run after `node scripts/content/plan-rooms.mjs client/shared/tunstall-plan.js --replace`, which fits the rooms to
// the `tunstall` GLASS arm. This does the rest, in content/ only:
//   1. The name. Every room, door, map, power row and the junction box say Tunstall Buildings; the rooms become
//      flats (Room 3 and Room 4 are Flats 1.3 and 1.4), and the facade's marker is TB (LB is the Lucky Bastard's).
//      The ids keep `restassured`, as a renamed building's ids always do.
//   2. The rent: thirty to thirty-five for a bedsit, cheaper the more stairs; fifty for a ground-floor flat.
//   3. The prose, for every room the generator left blank, in the house voice (docs/reference/house-voice.md).
//   4. The furniture. A bedsit is a single bed, a wardrobe, a chair and a kitchen corner (a sink, a two-ring hob and a
//      small fridge); four have a television somebody left. A ground-floor flat has a bed, a wardrobe, a sofa, a
//      table and a kitchen. Every room gets a light and a `power_zones` row off the building's junction box, which
//      only the hall and Rooms 3 and 4 had (a room with no row reads as open air: feedback on wiring lighting).
//   5. The street door: a plain steel hololock pair (street_door kind `hololock`), with a hololock door row on the
//      facade's link left unlocked, so the building stays open to somebody coming to rent. Only staff can lock it.
//
// Idempotent: a second run writes the same files. Without --write it lists what it would change.
import fs from 'node:fs';
import path from 'node:path';
import { CONTENT_DIR, canonicalJson } from './lib.mjs';

const WRITE = process.argv.includes('--write');
const NAME = 'Tunstall Buildings', OLD = 'Rest Assured';
const FACADE = 'zone_district_900_905', HALL = 'zone_restassured_hall', GEN = 'gen_zone_util_zone_restassured_hall';
const file = (dir, id) => path.join(CONTENT_DIR, dir, `${id}.json`);
const read = (dir, id) => { try { return JSON.parse(fs.readFileSync(file(dir, id), 'utf8')); } catch { return null; } };
const out = new Map();
const put = (dir, obj) => out.set(`${dir}/${obj.id}`, obj);

// ── the rooms ─────────────────────────────────────────────────────────────────────────────────────
const ZONE_IDS = fs.readdirSync(path.join(CONTENT_DIR, 'zones')).filter((f) => f.startsWith('zone_restassured_')).map((f) => f.slice(0, -5));
const ZONES = new Map(ZONE_IDS.map((id) => [id, read('zones', id)]));
const BEDSITS = ['u1_1', 'u1_2', 'room_a', 'room_b', 'u1_5', 'u2_1', 'u2_2', 'u2_3', 'u2_4', 'u2_5', 'u3_1', 'u3_2', 'u3_3', 'u3_4', 'u3_5'];
const GROUND = ['u0_s', 'u0_n'];
const FLAT_NO = { room_a: '1.3', room_b: '1.4' };
const flatNo = (k) => FLAT_NO[k] || k.slice(1).replace('_', '.').replace('0.s', '0.1').replace('0.n', '0.2');
const RENT = { 0: 50, 1: 35, 2: 32, 3: 30 };
const storeyOf = (k) => (k.startsWith('room_') ? 1 : Number(k[1]));

const PROSE = {
  hall: "A front hall with a counter cut into what used to be a parlour wall, a bell on it, and a ledger open at today. Keys hang on a board of numbered hooks behind it, one hook a flat, and a rack of pigeonholes by the stairs holds the post nobody has collected. The lino is patterned to hide wear and does, up to a point about four feet inside the door where it gives up entirely.",
  u0_s: "A ground-floor flat running the depth of the building, one long room with windows down the side. A bed at the back, a sofa and a television in the middle, and a kitchen along the wall by the door with a cooker, a sink and a fridge. It costs more than the bedsits upstairs, and nobody has to carry shopping up three flights to it.",
  u0_n: "The other ground-floor flat, the same long room as its twin across the hall and darker for facing north. A bed, a wardrobe, a sofa that's been sat into a shape, and a kitchen along one wall. Two people share it, and a strip of tape down the middle of the fridge says how.",
  u1_1: "A bedsit: a single bed, a wardrobe, a chair, and a kitchen corner of a sink, a two-ring hob and a fridge the size of a suitcase. The last tenant left a calendar on the wall, still turned to March.",
  u1_2: "A corner bedsit with windows on two walls, which makes it the cold one. A single bed, a wardrobe, a kitchen chair, and a kitchen corner with the hob over the fridge. A television stands on the floor with a straightened coat hanger for an aerial.",
  room_a: "A single bed, a chair, and an enamel sink in the corner with a mirror above it that has lost most of its silver. A two-ring hob and a fridge stand beside the sink, put in when the rooms became flats. The wardrobe does not open all the way because of the bed, and the bed cannot be moved because of the wardrobe. Somebody has written a phone number on the wall behind the door in pencil and then crossed out the last two digits.",
  room_b: "The twin of the flat next door, reversed, so the sink is on the wrong side and everybody new bangs the same hip on the same corner for the first two nights. A two-ring hob sits beside it with the fridge under the worktop. A sign on the back of the door lists eleven rules. The eleventh is BE KIND, which sits oddly after the other ten.",
  u1_5: "A corner bedsit with two windows on the lane. The bed, the wardrobe and the kitchen corner are where the room says they go, because there's nowhere else for them. A strip of draught excluder runs along the bottom of the door.",
  u2_1: "A bedsit with the single bed against the inside wall and the window to itself. The kitchen corner is a two-ring hob, a sink and a fridge under a shelf of tins. Somebody painted one wall yellow and ran out of paint a foot short of the ceiling.",
  u2_2: "The second floor's corner bedsit, a window on each outside wall and a radiator under neither. A single bed, a wardrobe, a chair, and a kitchen corner by the door. A television on the wardrobe faces the bed.",
  u2_3: "A bedsit across the building's north end, the biggest on the floor and the same rent as the rest. A single bed, a wardrobe, a chair and a kitchen corner take up half of it. The other half is floor.",
  u2_4: "A narrow bedsit between two others, one window on the lane. The bed is against one wall and the kitchen corner against the other, and the gap between them is a little more than a person. Somebody stuck glow-in-the-dark stars on the ceiling.",
  u2_5: "A corner bedsit over the lane: two windows, a single bed, a wardrobe and a kitchen corner. The fridge has a magnet on it from a takeaway that shut years ago. A television sits on the chair, so the bed is the only seat.",
  u3_1: "A top-floor bedsit under a ceiling patched in a different white. A single bed, a wardrobe, a chair and a kitchen corner. The window sticks halfway, so it's open in summer and open in winter.",
  u3_2: "The top floor's south-west corner, the coldest flat in the building and the cheapest to keep because nobody stays. A single bed with two duvets on it, a wardrobe, a chair and a kitchen corner. An electric heater stands unplugged by the bed with a note taped to it about the meter.",
  u3_3: "The big bedsit on the top floor, over the north end. A single bed, a wardrobe, a chair, a kitchen corner, and a television on the floor facing a cushion. The window looks out over the roofs to the north.",
  u3_4: "A narrow bedsit with one window on the lane: a bed, a wardrobe, a chair and a kitchen corner. Whoever lived here last took the lampshade and left the bulb.",
  u3_5: "The top floor's corner over the lane, two windows and the best light in the building. A single bed, a wardrobe, a chair and a kitchen corner. Somebody grew basil on the sill and it's still going.",
  f1: "The first-floor landing: a strip of runner, a window at the end, and the stairs going on up. A sign on the wall says QUIET AFTER TEN in Dilys's hand, underlined twice.",
  f2: "The second-floor landing, the same as the one below except the runner is a different red. A pushchair is folded against the wall with a bike lock through its wheel.",
  f3: "The top landing, where the stairs stop. A bucket stands under a stain on the ceiling, half full, with a brick in it so nobody kicks it over.",
  f1_h1: "A corridor between the landing and the flats, a door either side and one bulb over it. A fire extinguisher hangs on its bracket, its tag last signed four years ago.",
  f2_h1: "A corridor of flat doors numbered in brass stick-on figures, one of which fell off and was replaced in marker.",
  f3_h1: "A corridor with a door either side and a smell of somebody's dinner that changes by the hour.",
  f1_h2: "The end of the corridor, a window at the end of it and a door either side. Somebody keeps a spider plant on the sill and somebody else waters it.",
  f2_h2: "The far end of the corridor, under a window. A pair of work boots stands outside one door every night and is gone by six.",
  f3_h2: "The far end of the top corridor, where the window catches the afternoon. A chair has been put here for nobody in particular, and people sit in it.",
  f1_bath: "The first floor's bathroom, shared by the five flats on it: a toilet, a basin, and a shower with a curtain on a sagging rail. A rota is pinned to the back of the door, and nobody's name on it is ticked.",
  f2_bath: "A shared bathroom in white tile gone grey along the grout. The shower runs hot for about ten minutes, which is why everybody on this floor showers at six.",
  f3_bath: "The top floor's bathroom. A bottle of shampoo stands on the shower's ledge with a name written on it in marker, and it's still full.",
};

// names: the building's, then the room's own part, and a room becomes a flat
const renamed = (k, z) => {
  if (k === 'hall') return `${NAME}, Front Hall`;
  if (BEDSITS.includes(k) || GROUND.includes(k)) return `${NAME}, Flat ${flatNo(k)}`;
  return z.name.replace(OLD, NAME);
};
for (const [id, z] of ZONES) {
  const k = id.slice('zone_restassured_'.length);
  const flags = { ...z.flags, building_name: NAME };
  if (BEDSITS.includes(k) || GROUND.includes(k)) flags.rent_cost = RENT[storeyOf(k)];
  if (k === 'hall') flags.room = { ...flags.room, street_door: { kind: 'hololock', w: 1.2 } };
  put('zones', { ...z, name: renamed(k, z), description: PROSE[k] ?? z.description, flags });
}
{ // the utility room under the hall
  const z = read('zones', 'zone_util_zone_restassured_hall');
  put('zones', { ...z, name: `${NAME}, Utility Room`, description: `A cramped below-grade utility room under ${NAME}: bare concrete, sweating pipes, and the building's junction box humming in its steel cabinet.` });
}
{ // the facade
  const f = read('zones', FACADE);
  put('zones', {
    ...f, name: NAME, marker: 'TB',
    description: `Four storeys of soot-black stock brick on Lever Lane, square as a box and about as decorated: the same sash window floor after floor, a stone band at every floor, and ${NAME.toUpperCase()} cut in a tablet over the door. The door is a steel pair with a hololock on it, and the intercom beside it has a strip of names behind its plastic with half of them crossed out. Two wheelie bins are chained to a ring in the wall, and a card on the intercom says FLATS TO LET, NO DEPOSIT, NO PETS.`,
    ambient_events: [
      'Somebody comes out, checks both ways along the lane, and goes back in.',
      'The intercom buzzes for a long five seconds and nobody answers it.',
      'A window on the first floor opens, a cigarette is smoked entirely, and the window closes.',
    ],
    flags: { ...f.flags, building_name: NAME },
  });
}
{ const u = read('power_zones', 'zone_util_zone_restassured_hall'); put('power_zones', { ...u, name: `${NAME}, Utility Room` }); }
{ const m = read('maps', 'map_int_restassured'); put('maps', { ...m, name: NAME }); }
{ const g = read('generators', GEN); put('generators', { ...g, name: `${NAME}, Utility Room Junction Box` }); }
{ const j = read('furniture', 'furn_jbox_zone_util_zone_restassured_hall'); put('furniture', { ...j, name: 'tunstall buildings junction box' }); }

// the doors: each flat's keeps its lock and takes the new name
for (const f of fs.readdirSync(path.join(CONTENT_DIR, 'doors')).filter((f) => f.startsWith('door_restassured_'))) {
  const d = read('doors', f.slice(0, -5)), k = d.id.slice('door_restassured_'.length);
  put('doors', { ...d, name: `${NAME}, Flat ${flatNo(k)} door` });
}
// the street door: a hololock on the facade's link, unlocked
put('doors', {
  connection_id: 'conn_district_900_905_north_0t3l', door_type: 'basic', exit_dir: 'west', flags: {},
  hololock_difficulty: 5, hp: 1000, hp_max: 1000, id: 'door_basic_zone_district_900_905_in', is_locked: 0, is_open: 0,
  lock_state: 'unlocked', name: `${NAME} front door`, tags: { 'lock:hololock': { canHack: true, difficulty: 5 } },
  target_zone: HALL, zone_id: FACADE,
});

// ── power and light, every room ───────────────────────────────────────────────────────────────────
for (const [id, z] of ZONES) {
  const was = read('power_zones', id);
  put('power_zones', { capacity_kw: 1200, flags: {}, generator_id: GEN, max_capacity_kw: 1200, source_type: 'junction_box', ...(was || {}), id, name: renamed(id.slice('zone_restassured_'.length), z) });
  const lid = `furn_light_${id}`;
  if (read('furniture', lid)) continue;   // the hall's pendant and Rooms 3 and 4's lamps stay as they are
  const k = id.slice('zone_restassured_'.length);
  const bath = k.endsWith('_bath'), common = /^f\d(_h\d)?$/.test(k);
  put('furniture', {
    description: bath ? 'A bulkhead light over the mirror, with the switch on a pull cord outside the door.'
      : common ? 'A bulb in a wire cage on a timer that gives you about as long as the stairs take.'
        : k === 'u3_4' ? 'A bare bulb on a ceiling rose, its shade gone with the last tenant.'
          : 'A bulb in a paper shade gone the colour of tea.',
    flags: { interactions: ['switch'] }, hp: null, hp_max: null, id: lid, light_type: 'lamp', lumen_output: bath || common ? 600 : 800,
    name: bath ? 'the bulkhead light' : common ? 'the caged bulb' : k === 'u3_4' ? 'a bare bulb' : 'the paper shade',
    object_type: 'light', power_draw_kw: null, price: 30, zone_id: id,
  });
}

// ── furniture ─────────────────────────────────────────────────────────────────────────────────────
const piece = (zone, key, row) => ({ description: '', ...row, flags: { ...row.flags }, id: `furn_restassured_${zone}_${key}`, zone_id: `zone_restassured_${zone}` });
const TV = new Set(['u1_2', 'u2_2', 'u2_5', 'u3_3', 'u0_s']);
const KIT = {
  bed: { description: "A single bed on a metal frame, the mattress newer than the frame and the blankets older than both.", name: 'the single bed', object_type: 'furniture', flags: { aliases: ['bed', 'single bed', 'mattress'], interactions: ['lie', 'sit'], look: { arche: 'bed', form: 'bed' } } },
  double: { description: "A double bed with a headboard of padded vinyl split along one seam.", name: 'the bed', object_type: 'furniture', flags: { aliases: ['bed', 'double bed', 'mattress'], interactions: ['lie', 'sit'], look: { arche: 'bed', form: 'bed' } } },
  wardrobe: { description: "A flat-pack wardrobe that has been put together at least twice, the second time with fewer screws.", name: 'the wardrobe', object_type: 'container', flags: { aliases: ['wardrobe', 'closet'], container: 70000, interactions: ['lean'], wardrobe: true } },
  chair: { description: "A wooden kitchen chair, painted, chipped, and steadier than it looks.", name: 'the kitchen chair', object_type: 'furniture', flags: { aliases: ['chair', 'kitchen chair'], interactions: ['sit'] } },
  sink: { description: "A stainless steel sink with one tap that runs cold and then, after a while, less cold.", name: 'the kitchen sink', object_type: 'sink', flags: { aliases: ['sink', 'kitchen sink', 'tap'], interactions: ['lean'], water_source: true, look: { form: 'kitchen' } } },
  hob: { description: "A two-ring electric hob on the worktop. The front ring works.", name: 'the two-ring hob', object_type: 'fixture', power_draw_kw: 0.3, flags: { aliases: ['hob', 'rings', 'stove', 'cooker'], interactions: ['lean'], stove_tier: 'low' } },
  cooker: { description: "A small electric cooker with four rings and an oven door held shut by its own weight.", name: 'the cooker', object_type: 'fixture', power_draw_kw: 0.3, flags: { aliases: ['cooker', 'hob', 'rings', 'stove', 'oven'], interactions: ['lean'], stove_tier: 'low' } },
  fridge: { description: "A fridge the size of a suitcase under the worktop, humming. The freezer box has iced shut.", name: 'the fridge', object_type: 'container', power_draw_kw: 0.1, flags: { aliases: ['fridge', 'refrigerator'], appliance_grade: 'consumer', container: 15000, interactions: ['lean'], preserves: 'refrigerated' } },
  tv: { name: 'Vidicron TV', object_type: 'furniture', power_draw_kw: 0.12, flags: { broadcast_device_type: 'tv', broadcast_receiver: true, interactions: ['watch'], item_id: 'item_furn_vidicron_tv', tv: true, tv_dial_freq: 7, tv_skin: 'crt' } },
  sofa: { name: 'busted sofa', object_type: 'furniture', flags: { interactions: ['sit', 'lie'], item_id: 'item_furn_busted_sofa' } },
  table: { description: "A small kitchen table with a folded beer mat under one leg.", name: 'the kitchen table', object_type: 'furniture', flags: { aliases: ['table', 'kitchen table'], interactions: ['lean'], look: { arche: 'table', form: 'dining' } } },
};
const has = (zone, test) => fs.readdirSync(path.join(CONTENT_DIR, 'furniture')).some((f) => {
  if (!f.startsWith('furn_')) return false;
  const r = read('furniture', f.slice(0, -5));
  return r?.zone_id === `zone_restassured_${zone}` && test(r);
});
for (const k of BEDSITS) {
  // Rooms 3 and 4 kept their enamel sinks and lamps, and Room 3 its chair; nothing doubles what's there
  const sinkThere = has(k, (r) => r.object_type === 'sink'), chairThere = has(k, (r) => r.flags?.interactions?.includes('sit') && !r.flags?.interactions?.includes('lie'));
  put('furniture', piece(k, 'bed', KIT.bed));
  put('furniture', piece(k, 'wardrobe', KIT.wardrobe));
  if (!chairThere) put('furniture', piece(k, 'chair', KIT.chair));
  if (!sinkThere) put('furniture', piece(k, 'sink', KIT.sink));
  put('furniture', piece(k, 'hob', KIT.hob));
  put('furniture', piece(k, 'fridge', KIT.fridge));
  if (TV.has(k)) put('furniture', piece(k, 'tv', KIT.tv));
}
for (const k of GROUND) {
  put('furniture', piece(k, 'bed', KIT.double));
  put('furniture', piece(k, 'wardrobe', KIT.wardrobe));
  put('furniture', piece(k, 'sink', KIT.sink));
  put('furniture', piece(k, 'hob', KIT.cooker));
  put('furniture', piece(k, 'fridge', KIT.fridge));
  put('furniture', piece(k, 'sofa', KIT.sofa));
  put('furniture', piece(k, 'table', KIT.table));
  put('furniture', piece(k, 'chair', KIT.chair));
  if (TV.has(k)) put('furniture', piece(k, 'tv', KIT.tv));
}

// ── the people who mention it ─────────────────────────────────────────────────────────────────────
{ const n = read('npcs', 'npc_dilys_trantham');
  put('npcs', { ...n, description: 'A small, upright woman behind a counter cut into a parlour wall, with a ledger open at today and a pen on a string. She has let the flats here long enough to have stopped being curious about anybody, which the people who take them correctly understand as the service being offered.' }); }
{ const n = read('npcs', 'npc_fence_kade'), s = JSON.stringify(n);
  if (s.includes(`Glitch at ${OLD}`)) put('npcs', JSON.parse(s.replace(`Glitch at ${OLD}`, `Glitch at ${NAME}`))); }

// ── write ─────────────────────────────────────────────────────────────────────────────────────────
let changed = 0;
for (const [key, obj] of out) {
  const [dir] = key.split('/'), p = file(dir, obj.id), text = canonicalJson(obj);
  const before = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
  if (before === text) continue;
  changed++;
  console.log(`${before === null ? 'add   ' : 'change'} content/${dir}/${obj.id}.json`);
  if (WRITE) fs.writeFileSync(p, text);
}
console.log(`${changed} file(s) ${WRITE ? 'written' : 'would change (run with --write)'}`);
