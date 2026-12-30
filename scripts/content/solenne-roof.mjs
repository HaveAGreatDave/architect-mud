// The Solenne's roof as one deck (docs/proposals/solenne-roof.md): the pad and its lounge, the terrace over Marrow
// Street and the two walks that join them round the lift, written from the ROOF plan in client/shared/solenne-plates.js.
//
//   node scripts/content/solenne-roof.mjs           lay out, check and write
//   node scripts/content/solenne-roof.mjs --dry     lay out and check, write nothing
//
// Run it again after changing the plan. The lift opens on zone_solenne_helipad; the walks are wings of
// zone_solenne_skydeck (flags.room.wing_of), so the text game has two places up here and the 3-D one floor.
// It replaced the thirty-second floor's landing (zone_solenne_hall_45), its stairs and the Lantern (zone_solenne_hall_40).
import fs from 'node:fs';
import path from 'node:path';
import { canonicalJson } from './lib.mjs';
import { roomSpecOf, withAnnex, layRows, roomLayout, seatApproach, roomPath, roomNearFree, doorwaysOf, screenView, mayFaceScreen, pieceBoxes } from '../../client/shared/room-layout.js';
import { walkPlans, buildingView, buildingGraph, buildingLayout } from '../../client/shared/building-graph.js';
import { TILE_M } from '../../client/shared/world-scale.js';
import { DECK, HOUSE, PAD, PAD_R, ROOF_M, ROOF_PIECES as RP, SLAB, BOX_MID } from '../../client/shared/solenne-plates.js';

const C = path.resolve(process.cwd(), 'content'), DRY = process.argv.includes('--dry');
const readDir = (dir) => fs.readdirSync(path.join(C, dir)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(C, dir, f), 'utf8')));
const zones = readDir('zones'), maps = readDir('maps'), furniture = readDir('furniture');
const items = new Map(readDir('items').map((i) => [i.id, i]));
const Z = new Map(zones.map((z) => [z.id, z])), FU = new Map(furniture.map((f) => [f.id, f]));
const r2 = (x) => +x.toFixed(2), S = (k) => `zone_solenne_${k}`;
const writes = new Map(), removes = [], fails = [];
const put = (dir, obj) => writes.set(`${dir}/${obj.id}.json`, obj);
const CAR = S('elevator'), PADZ = S('helipad'), DECKZ = S('skydeck'), WEST = S('skydeck_w'), EAST = S('skydeck_e');
const GAP = 0.28;   // building-graph.js ROOM_GAP: two rooms' walls between two floors

// ── the four floors, [x0, x1, n0, n1] in the tower tile's metres ─────────────────────────────────────
const RECT = {
  [PADZ]: [DECK.x0, DECK.x1, HOUSE.n1, DECK.n1],
  [DECKZ]: [DECK.x0, DECK.x1, DECK.n0, HOUSE.n0],
  [WEST]: [DECK.x0, HOUSE.x0, r2(HOUSE.n0 + GAP), r2(HOUSE.n1 - GAP)],
  [EAST]: [HOUSE.x1, DECK.x1, r2(HOUSE.n0 + GAP), r2(HOUSE.n1 - GAP)],
};
const sizeOf = (id) => { const [x0, x1, n0, n1] = RECT[id]; return { w: r2(x1 - x0), d: r2(n1 - n0) }; };
// a point of the deck in a room's own frame: u east of its middle, v south from its north edge (every room here faces north)
const at = (id, [x, n]) => { const [x0, x1, , n1] = RECT[id]; return [r2(x - (x0 + x1) / 2), r2(n1 - n)]; };
const walkX = r2((HOUSE.x1 + DECK.x1) / 2);

const LOOK = {
  balcony: false, face: 0, finish: 'fine', ground: 'stone', h: HOUSE.h, open: true, parapet: DECK.rail, studio: false, windowless: true,
  tone: { accent: '#b8913e', trim: '#1c1f23', wall: '#3a3f45' },
};
const BOTH = { [WEST]: -walkX, [EAST]: walkX };
const room = (id, extra) => ({ ...LOOK, ...sizeOf(id), ...extra });
const zone = (id, fields, flags, roomSpec) => {
  const was = Z.get(id) || {}, z = { ...was, id, map_id: 'map_int_solenne', parent_zone: 'zone_district_914_908', marker: '33', ...fields,
    flags: { ...(was.flags || {}), building_name: 'Solenne Residences', is_interior: true, open_sky: true, sanctuary: true, ...flags, room: roomSpec } };
  for (const [k, v] of Object.entries(z.flags)) if (v === undefined) delete z.flags[k];
  Z.set(id, z); put('zones', z);
};

const HOUSE_FRONT = { a: HOUSE.x0, b: HOUSE.x1 };
zone(PADZ, {
  name: 'Solenne Sky Pad', grid_x: 0, grid_y: -1, grid_z: 33,
  description: 'The north half of the roof, a hundred and fifteen metres up, all one stone deck behind a glass rail. The landing circle is on the east side with its own screen and garage terminal. On the west a deep sofa faces a fire trough, and past the rail are the gardens and the whole north of the city. The deck runs <b>south</b> round both sides of the lift to the terrace. The lift is <b>in</b>.',
  exits: { in: CAR, south: [WEST, EAST] },
  ambient_events: [
    'The marker lights round the landing circle breathe a slow red.',
    'The windsock snaps toward the bay and goes slack again.',
    'The lift doors slide open under the porch, wait for nobody, and shut.',
    'Wind comes straight across the deck and lays the fire over on its side.',
  ],
// ⚠ NOT residents_only. The deck is one floor with the terrace everybody could already use, and a gate across the open
// middle of it is a wall nobody can see. What belongs to the residents is the field: its garage, its fuel and its
// launches ask the airfield row (state.js fieldOpenTo). `no_patrons` keeps the city's evening crowd off the circle.
}, { residents_only: undefined, residents_only_deny: undefined, window: undefined, no_patrons: true, always_lit: true, is_building: true, floor: 'stone',
  hangar_interior: true, hangar_ramp: 'zone_district_914_908', world_exit_zone: 'zone_district_914_908' }, room(PADZ, {
  floor_m: ROOF_M, slab: SLAB.t,
  doors: { in: 0, south: BOTH }, door_w: { south: 'whole' },
  rises: [{ wall: 'back', ...HOUSE_FRONT, porch: HOUSE.porch }],
  decor: { downlights: false, rug: false, pad: { at: at(PADZ, PAD), r: PAD_R }, plants: [[-7.1, 7.75, 1.1], [7.1, 7.75, 1.1]] },
  stand: { at: at(PADZ, PAD), face: 'front', from: 'below', kind: 'aircraft', len: 5.8, wid: 5.2 },
  // by the north rail, its glass to the lift: seen as the doors open, and off the walk from the aircraft to them
  kiosk: { at: [0.1, 0.9], face: 'back', fly: true, kept: 'On the pad', label: 'HELIPAD' },
}));
zone(DECKZ, {
  name: 'Solenne Sky Deck', grid_x: 0, grid_y: 1, grid_z: 33,
  description: 'The south terrace, over Marrow Street. A lap pool runs along the glass rail with teak loungers behind it, the bar stands against the back of the lift under a screen, and a cream and cyan awning shades two benches and a table of cigars and cigarettes. Steel binoculars on a post look down the street. The deck runs <b>north</b> round both sides of the lift to the pad.',
  exits: { north: [WEST, EAST] },
}, { floor: 'stone', window: undefined }, room(DECKZ, {
  floor_m: ROOF_M, doors: { north: BOTH }, door_w: { north: 'whole' }, rises: [{ wall: 'front', ...HOUSE_FRONT }],
  decor: { downlights: false, rug: false, plants: [[7.1, 0.5, 1.1], [-7.1, 0.5, 1]] },
}));
for (const [id, side, word, view, gx] of [[WEST, 'right', 'west', 'the river and the hills', -1], [EAST, 'left', 'east', 'the docks and the open bay', 1]]) {
  zone(id, {
    name: `Solenne Sky Deck, the ${word} walk`, grid_x: gx, grid_y: 0, grid_z: 33,
    description: `The ${word} side of the roof, a clear stretch of stone between the lift and the glass rail, looking out over ${view}. The pad is <b>north</b> and the terrace <b>south</b>.`,
    exits: { north: PADZ, south: DECKZ }, ambient_theme: 'urban', bg_color: '#33414d', color: '#d9e6f2',
  }, { floor: 'stone' }, room(id, {
    floor_m: ROOF_M, doors: { north: 0, south: 0 }, door_w: { north: 'whole', south: 'whole' }, wing_of: DECKZ,
    rises: [{ wall: side, a: 0, b: sizeOf(id).d }],
    decor: { downlights: false, rug: false, plants: [[side === 'right' ? 2.7 : -2.7, 1.1, 1.2]] },
  }));
  if (!fs.existsSync(path.join(C, 'power_zones', `${id}.json`))) put('power_zones', { ...JSON.parse(fs.readFileSync(path.join(C, 'power_zones', `${DECKZ}.json`), 'utf8')), id, name: `Solenne Sky Deck, the ${word} walk` });
}

// ── the lift: its top stop is the deck itself ────────────────────────────────────────────────────
{
  const z = structuredClone(Z.get(CAR)), old = S('hall_45');
  z.exits.up = [...new Set(z.exits.up.map((t) => (t === old ? PADZ : t)))];
  z.flags.elevator_floors = z.flags.elevator_floors.map((f) => (f.zone === old || f.zone === PADZ ? { label: 'Roof: Sky Deck & Pad', n: 32, zone: PADZ } : f));
  Z.set(CAR, z); put('zones', z);
}
// ── the airfield's pad: where on its tile you come down, metres east and north of the tile's middle (plugins/flight/state.js padSpot) ──
{ const z = structuredClone(Z.get('zone_district_914_908')); z.flags.pad_at = { e: PAD[0], n: PAD[1] }; Z.set(z.id, z); put('zones', z); }

// ── the links between them: the five old rows, and one more ──────────────────────────────────────────
const conn = (id, a, dir, b, one_way = false) => put('connections', { a, b, blocked: false, dir, id, lockable: false, one_way });
conn('conn_solenne_elevator_up_rkne', CAR, 'up', PADZ, true);
conn('conn_solenne_helipad_in_9551', PADZ, 'in', CAR, true);
conn('conn_solenne_elevator_up_lslf', PADZ, 'south', EAST);
conn('conn_solenne_skydeck_in_onzy', PADZ, 'south', WEST);
conn('conn_solenne_skydeck_east_1n05', WEST, 'south', DECKZ);
conn('conn_solenne_skydeck_e_south_p7r2', EAST, 'south', DECKZ);
for (const rel of ['zones/zone_solenne_hall_40', 'zones/zone_solenne_hall_45', 'doors/door_room_solenne_hall_40_east', 'doors/door_room_solenne_hall_40_west',
  'furniture/furn_light_zone_solenne_hall_40', 'furniture/furn_light_zone_solenne_hall_45', 'power_zones/zone_solenne_hall_40', 'power_zones/zone_solenne_hall_45']) removes.push(`${rel}.json`);
for (const id of [S('hall_40'), S('hall_45')]) Z.delete(id);

// ── the furniture ────────────────────────────────────────────────────────────────────────────
// `stay`: the row says where it goes and the rules leave it there (`spot_staff`), for the pair of planters beside the lift,
// the awning and the bar on the back of the lift house. The strip kept clear in front of an opening runs its whole width, and here that's six metres of deck.
const piece = (id, zoneId, xn, turn, fields = {}, look = null, stay = false) => {
  const f = structuredClone(FU.get(id));
  Object.assign(f, fields); f.zone_id = zoneId;
  f.flags = { ...f.flags, spot: Array.isArray(xn) ? { at: at(zoneId, xn), turn } : xn };
  if (look) f.flags.look = { ...f.flags.look, ...look };
  if (stay) f.flags.spot_staff = true;
  FU.set(id, f); put('furniture', f);
};
// the lounge, north-west: the sofa facing the fire and the gardens over the rail
piece('furn_skydeck_sofa', PADZ, RP.sofa.at, 0, { description: 'A deep outdoor sofa in grey canvas, facing the fire and the north side of the city.' });
piece('furn_skydeck_firepit', PADZ, RP.fire.at, 180, {}, { dims: [RP.fire.w, RP.fire.d, RP.fire.h] });
piece('furn_skydeck_table', PADZ, [RP.sofa.at[0], RP.sofa.at[1] + 1.05], 0, { description: 'A low table of white stone between the sofa and the fire, with a ring on it from somebody\'s glass.' });
piece('furn_skydeck_binoculars', PADZ, [-7.05, 8.6], -45);
piece('furn_skypad_bench_n', PADZ, [-7.2, 4.9], -90);
piece('furn_skypad_bench_s', PADZ, [-1.6, 8.75], 0);
// planters either side of the walk from the lift, so the circle reads as its own side of the deck
piece('furn_skypad_planter_1', PADZ, [-3.0, 8.8], 0);
piece('furn_skypad_planter_2', PADZ, [-7.2, 6.3], 0);
piece('furn_skypad_planter_3', PADZ, [-0.95, 1.13], 0, {}, null, true);
piece('furn_skypad_planter_4', PADZ, [0.95, 1.13], 0, {}, null, true);
// the terrace, south
piece('furn_solenne_pool', DECKZ, RP.pool.at, 0, { description: 'A long ribbon of heated water along the south rail, its far edge level with the glass, so from the water there\'s nothing between you and a hundred and fifteen metres of drop but nerve.' }, { dims: [RP.pool.w, RP.pool.d, RP.pool.h] });
piece('furn_skydeck_loungers', DECKZ, [-6.45, -3.49], 180);
piece('furn_skydeck_lounger_2', DECKZ, [-4.3, -3.49], 180);
piece('furn_skydeck_lounger_3', DECKZ, [-2.15, -3.49], 180);
// (the bar form is 3.2 m wide and the lift house is 2.76: at its own size it was moved out into the middle of the deck)
piece('furn_solenne_bar', DECKZ, { wall: 'front', along: RP.bar.at[0] }, 0, {}, { dims: [RP.bar.w, RP.bar.d, RP.bar.h] }, true);
piece('furn_solenne_tv_skydeck', DECKZ, { wall: 'front', along: 0, y: 2.1 }, 0, { description: 'A weatherproofed flatscreen on the back of the lift house, over the bar, angled away from the glare off the water. It pulls a crisp signal over the bay wind.' });
piece('furn_skydeck_awning', DECKZ, RP.awning.at, 0, { description: 'A canvas awning on four bronze posts at the east end of the terrace, cream and cyan in stripes, its scalloped edge snapping in the wind. Under it the noise of the city drops away.' }, { dims: [RP.awning.w, RP.awning.d, RP.awning.h] }, true);
piece('furn_skydeck_bench_north', DECKZ, [RP.awning.at[0] - 1.45, RP.awning.at[1]], 90);
piece('furn_skydeck_bench_south', DECKZ, [RP.awning.at[0] + 1.45, RP.awning.at[1]], -90);
piece('furn_skydeck_smokes', DECKZ, RP.awning.at, 0);
piece('furn_skypad_binoculars', DECKZ, [0.9, -5.55], 180);

// ── the checks ──────────────────────────────────────────────────────────────────────────────
const annexZoneOf = (z) => {
  const inner = z?.exits?.in ? Z.get(Array.isArray(z.exits.in) ? z.exits.in[0] : z.exits.in) : null, out = inner?.exits?.out, back = Array.isArray(out) ? out[0] : out;
  return inner && back === z.id && inner.parent_zone === z.id ? inner : null;
};
const specById = (id) => {
  const z = Z.get(id), mark = parseInt(z?.marker, 10), spec = z && roomSpecOf(z.flags, !!z.flags?.is_apartment, { storey: Number.isFinite(mark) ? mark : null });
  const a = spec && annexZoneOf(z);
  return a ? withAnnex(spec, a.id, a.name) : spec;
};
const G = buildingGraph({ zones: Z, maps, specOf: (z) => specById(z.id) }).get('map_int_solenne');
const P = buildingLayout(G, { zones: Z, specOf: (z) => specById(z.id) });
if (process.argv.includes('--plan')) { console.log(JSON.stringify({ walk: G.walk.filter((x) => /sky|heli/.test(x)), doors: P.doors.filter((d) => /sky|heli/.test(d.from + d.to)), keys: Object.keys(P), left: P.unplaced || P.skipped }, null, 0)); }
if (P.problems?.length) fails.push(`layout problems: ${JSON.stringify(P.problems)}`);
{
  const front = (P.doors || []).find((d) => d.kind === 'front' && d.from === S('lobby')), dx = -front.at[0], dn = -0.47 * TILE_M - front.at[2];
  for (const [id, want] of Object.entries(RECT)) {
    const R = P.rooms[id];
    if (!R) { fails.push(`${id} is not in the plan`); continue; }
    const f = R.foot || [R.box[0], R.box[1], R.box[4], R.box[5]], got = [f[0] + dx, f[1] + dx, f[2] + dn, f[3] + dn], off = Math.max(...got.map((v, i) => Math.abs(v - want[i])));
    console.log(`${id.padEnd(24)} floor ${R.floor.toFixed(2)}  x ${got[0].toFixed(2)}..${got[1].toFixed(2)}  n ${got[2].toFixed(2)}..${got[3].toFixed(2)}`);
    if (off > 0.05) fails.push(`${id} is laid ${off.toFixed(2)} m from where the plan puts it (${want.join(', ')})`);
    if (Math.abs(R.floor - ROOF_M) > 0.02) fails.push(`${id}'s floor is at ${R.floor.toFixed(2)}, not the deck's ${ROOF_M.toFixed(2)}`);
  }
  const edge = SLAB.half - 0.14;
  if (DECK.x1 > edge + 0.01 || DECK.n1 > BOX_MID[1] + edge + 0.01 || DECK.n0 < BOX_MID[1] - edge - 0.01) fails.push('the deck runs past its slab');
}
const plans = walkPlans({ zones: Z, maps, specOf: (z) => specById(z.id) }), itemOf = (f) => (f.flags?.item_id ? items.get(f.flags.item_id) || null : null);
for (const id of [PADZ, DECKZ]) {
  const base = specById(id), spec = buildingView(plans.get(id), id, base, { specOf: specById }).spec;
  const rows = [...FU.values()].filter((f) => f.zone_id === id && f.object_type !== 'light'), main = layRows(rows, spec, { finish: spec.finish, itemOf }).pieces, L = roomLayout(spec, main);
  for (const p of main) {
    const q = L.placed.find((x) => x.id === p.id), want = FU.get(p.id)?.flags?.spot;
    if (!q) { fails.push(`${id}: no room for ${p.name} (${p.id})`); continue; }
    if (want?.at && Math.hypot(q.u - want.at[0], q.v - want.at[1]) > 0.2) fails.push(`${id}: ${p.id} was moved to ${q.u.toFixed(2)}, ${q.v.toFixed(2)} from ${want.at}`);
    if (want?.wall && (q.wall !== want.wall || Math.abs((/front|back/.test(q.wall) ? q.u : q.v) - want.along) > 0.2)) fails.push(`${id}: ${p.id} was moved off the ${want.wall} wall to ${q.u.toFixed(2)}, ${q.v.toFixed(2)}`);
  }
  for (const o of doorwaysOf(spec).filter((x) => !x.lift)) if (!o.whole) fails.push(`${id}: the way to ${o.to} is a doorway, not open deck`);
  const lift = doorwaysOf(spec).find((o) => o.lift), from = lift ? roomNearFree(L, (lift.a + lift.b) / 2, L.d - 0.6, 1.2) : roomNearFree(L, -4.5, 0.4, 1.5);
  // the circle must be clear: nothing but the pad's own things stands in it
  if (id === PADZ) for (const p of L.placed) if (Math.hypot(p.u - at(PADZ, PAD)[0], p.v - at(PADZ, PAD)[1]) < PAD_R + Math.min(p.w, p.d) / 2) fails.push(`${p.id} stands in the touchdown circle`);
  // nothing in front of the TV: it's hung over the bar (`y`), and without a height it hangs behind it
  for (const t of L.placed.filter((p) => p.arche === 'screen')) {
    const v = screenView(t), by = L.placed.find((p) => p !== t && !mayFaceScreen(p, t) && pieceBoxes(p).some((q) => q[0] < v[1] - 0.01 && q[1] > v[0] + 0.01 && q[2] < v[3] - 0.01 && q[3] > v[2] + 0.01));
    if (by) fails.push(`${id}: ${by.id} stands in front of ${t.id}`);
  }
  const stuck = L.seats.filter((s) => { const a = seatApproach(L, s, 1.8); return !(from && a && roomPath(L, from, a)); });
  if (stuck.length) fails.push(`${id}: seats not reachable: ${[...new Set(stuck.map((s) => s.piece))].join(', ')}`);
  console.log(`${id}: ${main.length} pieces, ${L.seats.length} seats`);
}

if (fails.length) { for (const f of fails) console.error(`✗ ${f}`); console.error(`\n✗ solenne-roof: ${fails.length} problem(s); nothing written`); process.exit(1); }
let wrote = 0;
for (const [rel, data] of writes) {
  const file = path.join(C, rel), json = canonicalJson(data);
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === json) continue;
  if (!DRY) fs.writeFileSync(file, json);
  wrote++;
}
let gone = 0;
for (const rel of removes) { const file = path.join(C, rel); if (fs.existsSync(file)) { if (!DRY) fs.unlinkSync(file); gone++; } }
console.log(`✓ solenne-roof: ${wrote} files ${DRY ? 'to write' : 'written'}, ${gone} ${DRY ? 'to remove' : 'removed'}`);
