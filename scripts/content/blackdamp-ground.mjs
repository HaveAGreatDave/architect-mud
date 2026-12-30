// BLACKDAMP ABOVE GROUND (docs/proposals/blackdamp.md, phase 2): its region, the camp's 5 by 5 tiles under the cloak, the
// trail from Deadband's south edge, the pad's field and its switch box, and what you hear on the way.
//
//   node scripts/content/blackdamp-ground.mjs [--write | --check]
//
//   x    784 785 786 787 788
//  1027   .   .   .   .   .        L the Lookout, its blind side to the trail and its door to the south
//  1028   .   .   .   .   M        M the Mast House
//  1029   .   .   L   .   .        P the pad: bare ash till it opens
//  1030   .   .   .   .   .        S the Vent, where the plant's steam gets out
//  1031   S   .   .   .   P
//
// Two of the buildings are doors: the Lookout and the Mast House, whose rooms are scripts/content/blackdamp-rooms.mjs. The
// Vent is a SEALED tile, a `building_type` with no `facade` and a blocked connection on every side.
// The trail is one tile wide on purpose and
// nothing beside it is placed, so what's either side of you is the wildlands' own ground.
//
// ⚠ THE REGION HAS NO ENTRY IN content/map/voids.json AND NO ROAD ON IT, and neither may be added: a void crossing would put
// it on every fork's sign, and a road tile would have the trucking plugin lay a highway to it.
// ⚠ AND ITS TILES AREN'T LAND TO THE WILDLANDS' BAKE (scripts/content/bake-wildlands.mjs `camp.region`), or the mountain
// comes down to nothing for ten tiles round each. Run `npm run wildlands:bake` after this.
import fs from 'node:fs';
import path from 'node:path';
import { CONTENT_DIR, canonicalJson } from './lib.mjs';
import { projectEdges } from './derive.mjs';
import { TRAIL as DRAWN } from '../../client/shared/blackdamp-trail.js';

const WRITE = process.argv.includes('--write'), CHECK = process.argv.includes('--check');
const REGION = 'region_blackdamp', idOf = (x, y) => `zone_bd_${x}_${y}`, EDGE = 'zone_dw_786_1001';

// ── The trail: 33 tiles, each step to a tile that touches it on one side ──
const TRAIL = [
  [786, 1002, 'The clinker stops here and loose ash takes over, running south toward Mount Cinder. Somebody has walked out this way often enough to leave a line of boot prints. They go both ways.'],
  [786, 1003, 'Grey ash, ankle deep. The prints keep to the firmer ground in the middle, and whoever makes them steps in the same places each time.'],
  [786, 1004, 'The prints turn east here to get round a soft patch. One set goes two steps into it and then comes back.'],
  [787, 1004, 'Loose ash with a crust on it. It breaks underfoot like old snow, and the dust that comes up is warm.'],
  [787, 1005, 'The prints run south in single file. Nobody who walks this way drops anything, not so much as a bottle top.'],
  [787, 1006, 'Open ash on every side. Deadband is a grey line to the north, and to the south there is only the mountain.'],
  [787, 1007, 'The wind has filled the prints in along here. A flat stone stands on edge every twenty paces or so to show you where they were.'],
  [787, 1008, 'The trail swings east round the end of a ridge of cinders. Somebody has cut two steps into it with a shovel and given up on the rest.'],
  [788, 1008, 'Cinders the size of fists, sharp enough to go through a thin sole. The way through has been raked.'],
  [788, 1009, 'Ash again, packed by feet into a path about as wide as a door. A handcart has been down it with something heavy on.'],
  [788, 1010, 'The path dips and the wind drops. It\'s quiet enough here to hear the ash settling.'],
  [788, 1011, 'A cairn of black stones stands at the side of the path, as high as your waist. The top stone is worn smooth from people touching it. The trail turns west here.'],
  [787, 1011, 'The trail runs west along the foot of a low bank. Past the end of the bank you can see the whole of Mount Cinder, smoking.'],
  [786, 1011, 'Bare ash with the prints going straight across it. Somebody with a long stride walks beside somebody with a bad left leg.'],
  [785, 1011, 'The trail turns south again, toward the mountain. The ash is darker on this side, and warm to the hand.'],
  [785, 1012, 'The ash thins out and black rock comes up through it in ropes. The prints stop where the rock starts.'],
  [785, 1013, 'Old lava, cracked into slabs that rock when you stand on them. A steel cable is pinned along one side at hand height, and somebody keeps it greased.', 'basalt'],
  [785, 1014, 'The slabs have gaps between them here, and warm air comes up out of the gaps. The cable runs on from pin to pin, with a rag tied to it wherever there\'s a long step.', 'basalt'],
  [785, 1015, 'Black rock with a skin on it like glass. One of the pins that hold the cable is half a truck\'s axle.', 'basalt'],
  [785, 1016, 'The cable ends at a ring bolt. There\'s ash over the rock again, and the prints start where the rock stops, heading east.'],
  [786, 1016, 'Deep, soft ash. The prints are widely spaced, the way they are when people hurry.'],
  [786, 1017, 'Plain grey ash, very level. Every so often the ground ticks, like an engine cooling.'],
  [786, 1018, 'The prints are fresh along here. Somebody has been over the older ones with a broom.'],
  [786, 1019, 'Ash over rock. The mountain takes up the whole of the south-west, and you can smell it.'],
  [787, 1019, 'The trail steps a little to the east here, for no reason you can see.'],
  [787, 1020, 'Level ash, and no sound on it but your own feet.'],
  [787, 1021, 'Level ash. The hair on your arms stands up, and then it lies down again.'],
  [787, 1022, 'The ash has drifted into a low bank across the trail, curving away on both sides as if it had blown up against a wall.'],
  [786, 1022, 'There\'s a gap in the bank here, worn by feet. On the far side the prints spread out and go off in four directions.'],
  [786, 1023, 'A black steel post stands by the trail, higher than a house. The cyan lamp at the top of it hums, and you feel the hum in your teeth. Six more posts stand in a ring with this one.'],
  [786, 1024, 'Trodden ash inside the ring of posts. A dead straight line runs through it from the nearest post to a building with a mast, where a cable has been buried.'],
  [786, 1025, 'The ground has been swept. A black shed lies low ahead of you, with a slot along the front of it and something glinting in the slot.'],
  [786, 1026, 'You\'re in front of the Lookout, on the side it watches. There\'s a brass glass in the slot, and it\'s pointing at you.'],
];

if (JSON.stringify(TRAIL.map(([x, y]) => [x, y])) !== JSON.stringify(DRAWN)) throw new Error('the trail here and in client/shared/blackdamp-trail.js differ, so the prints would lead somewhere else');

// ── The camp ──
const CAMP = [
  [784, 1027, 'Blackdamp, North-West Corner', 'The north-west corner of the camp. The posts stand out in the ash on two sides of you, each with its lamp.'],
  [785, 1027, 'Blackdamp, North Side', 'Swept ash with the broom marks still in it. Whoever does it works backward from here to the door, so they never leave a print.'],
  [786, 1027, 'Under the Lookout', 'Right under the Lookout\'s slot. The black plates above you are lapped like slates, and up close you can see the hammer marks and the soot worked into the paint.'],
  [787, 1027, 'Blackdamp, North Side', 'Between the Lookout and the Mast House. A trench has been cut here, had a cable put in it and been filled in again, and you can still see the edges.'],
  [788, 1027, 'Behind the Mast House', 'The back of the Mast House. The mast goes up from the end of it on wire stays, and when the wind is in the north they all hum a different note.'],
  [784, 1028, 'Blackdamp, West Side', 'Open ground on the west side of the camp, with Mount Cinder filling the sky behind it. On the nights it goes off people stand here to watch, and their heels have worn a line in the ash.'],
  [785, 1028, 'Blackdamp, West Side', 'The west end of the Lookout, where the side of it folds down to a point. A wire as thick as your thumb ties the roof to a stake in the rock.'],
  [787, 1028, 'Blackdamp, East Side', 'A worn path between the Lookout and the Mast House. The hum is louder on this side, and it comes up through your boots.'],
  [784, 1029, 'Blackdamp, West Side', 'Bare ash west of the Lookout. The ground is warm, and nothing that lands on it stays damp for long.'],
  [785, 1029, 'Beside the Lookout', 'The side of the Lookout. From here it\'s a heap of black plate lying on the ground, and from the air it\'s meant to be nothing at all.'],
  [787, 1029, 'Beside the Lookout', 'The east side of the Lookout. There\'s a strip of ash along the foot of the wall that nobody walks on, and it has a boot print in it.'],
  [788, 1029, 'Outside the Mast House', 'In front of the Mast House. The door is a sheet of plate on a rail, with an iron weight to pull it shut. Something heavy is spinning on the other side of it.'],
  [784, 1030, 'Blackdamp, West Side', 'Black rock shows through the ash here and steam comes up through the cracks in it. It smells of hot pennies.'],
  [785, 1030, 'Blackdamp Yard', 'The yard behind the Lookout. Somebody\'s tools are laid out here in order of size, and there\'s a gap in the order where one has been borrowed.'],
  [786, 1030, 'The Lookout\'s Door', 'In front of the Lookout\'s door, a sheet of plate on a rail with a weight on a chain. There\'s a brass speaking tube beside it with its cap on. The door isn\'t locked, which doesn\'t mean nobody\'s watching it.'],
  [787, 1030, 'Blackdamp Yard', 'Open ash in the middle of the camp. Every set of prints crosses here, and none of them stop.'],
  [788, 1030, 'Blackdamp, East Side', 'Level ash. The prints that come this way all stop at the same line and go round. Past the line the ground is perfectly smooth.'],
  [785, 1031, 'Beside the Vent', 'Steam drifts over you from the heap of rock next to you, wet and warm. The rock underneath it is running with water.'],
  [786, 1031, 'Blackdamp, South Side', 'The south side of the camp. The ground starts to climb toward the mountain just past the posts.'],
  [787, 1031, 'Blackdamp, South Side', 'Ash at the edge of the smooth ground. A flat stone lies by itself, with a dent worn in the ash beside it the size of a knee.'],
];
const PAD = [788, 1031, 'The Pad', 'Bare, level ash, ten paces across, with nothing on it at all. It\'s too smooth. When you stamp on it, it rings.'];
const DOORS = [
  [786, 1029, 'The Lookout', 'bd_lookout', 'south', 'A low black wedge of plate with a slot along the front, a periscope and no windows. From a hundred paces it\'s a rock. The door is round the back.'],
  [788, 1028, 'The Mast House', 'bd_mast_house', 'south', 'A black shed with a steel mast standing against the end of it and a dish at the top. The dish points east, a hand\'s breadth over the horizon. Seven cables come out of the wall and go into the ground.'],
];
const INSIDE = { bd_lookout: 'zone_blackdamp_lookout', bd_mast_house: 'zone_blackdamp_mast' };
const SEALED = [
  [784, 1031, 'The Vent', 'bd_vent', 'east', 'A heap of black rock with steam coming out of the top, like a dozen others on the mountain. This one breathes about once a second, and some of the rocks are riveted.'],
];

const HEARD = {
  blackdamp_trail: [
    'Ash slides somewhere with a sound like poured sugar.',
    'The wind lifts a little ash, carries it a few feet and puts it down.',
    'The ground ticks twice under your boots.',
    'A warm draught comes from the south and smells of struck matches.',
    'Something rolls down the mountain, a long way off, and takes its time about it.',
    'Your own prints have started to fill in behind you.',
  ],
  blackdamp_camp: [
    'The posts hum, stop, and hum again half a tone lower.',
    'A door slides on its rail inside one of the buildings and the weight knocks home.',
    'Steam coughs out of the Vent.',
    'The flats outside the ring shake a little, like something seen over a fire.',
    'The mast\'s stays pick up a note and hold it.',
    'The periscope on the Lookout turns a few degrees and stops.',
    'Under your feet, very faintly, somebody is hammering.',
  ],
};

const flagsOf = (terrain, pool) => ({ ambient_pool: pool, emp_shadow: true, lawless: true, no_spawn: true, region_id: REGION, terrain });
const zone = (x, y, name, description, flags) => ({ ambient_theme: 'wasteland', description, exits: {}, flags, grid_x: x, grid_y: y, grid_z: 0, id: idOf(x, y), map_id: 'map_world', ...(name ? { name } : {}), parent_zone: null });

const zones = [], out = new Map();
for (const [x, y, d, terrain = 'ash'] of TRAIL) zones.push(zone(x, y, null, d, flagsOf(terrain, y > 1022 ? 'blackdamp_camp' : 'blackdamp_trail')));
for (const [x, y, name, d] of CAMP) zones.push(zone(x, y, name, d, flagsOf('ash', 'blackdamp_camp')));
zones.push(zone(PAD[0], PAD[1], PAD[2], PAD[3], { ...flagsOf('ash', 'blackdamp_camp'), airfield_id: 'af_blackdamp', covert: true }));
// a building tile is no ground, so it says none
const { terrain: _t, ...doorFlags } = flagsOf('ash', 'blackdamp_camp');
for (const [x, y, name, type, entrance, d] of DOORS) zones.push(Object.assign(zone(x, y, name, d, { ...doorFlags, building_name: name, building_type: type, entrance, facade: true, floors: 1, icon: `bldg_${type}`, is_building: true, world_exit_zone: idOf(x, y + 1) }), { marker: { bd_lookout: 'L3', bd_mast_house: 'M2' }[type] }));   // (its code on the minimap of somebody stood there)
for (const [x, y, name, type, entrance, d] of SEALED) zones.push(zone(x, y, name, d, { ...flagsOf('ash', 'blackdamp_camp'), building_name: name, building_type: type, entrance, floors: 1, icon: `bldg_${type}` }));

// ── The walls round the one that's shut ── (a facade is only open on its entrance side as it is)
const at = new Map(zones.map((z) => [`${z.grid_x},${z.grid_y}`, z])), conns = [];
const shut = new Set(SEALED.map(([x, y]) => `${x},${y}`));
for (const z of zones) for (const [dir, dx, dy] of [['east', 1, 0], ['south', 0, 1]]) {
  const a = `${z.grid_x},${z.grid_y}`, b = `${z.grid_x + dx},${z.grid_y + dy}`;
  if (at.has(b) && (shut.has(a) || shut.has(b))) conns.push({ a: z.id, b: at.get(b).id, blocked: true, dir, id: `conn_bd_${z.grid_x}_${z.grid_y}_${dir}`, lockable: false, one_way: false });
}

// ── Deadband's edge, which the trail leaves by ──
const read = (t, id) => JSON.parse(fs.readFileSync(path.join(CONTENT_DIR, t, `${id}.json`), 'utf8'));
const edge = read('zones', EDGE), SIGN = ' A line of boot prints goes off to the south across the ash.';
if (!edge.description.endsWith(SIGN)) edge.description += SIGN;
const inner = Object.values(INSIDE).map((id) => read('zones', id)), doors = DOORS.map(([x, y, , type]) => read('connections', `conn_blackdamp_${INSIDE[type].slice(15)}_street`));
const beside = ['zone_dw_785_1001', 'zone_dw_787_1001', 'zone_dw_786_1000'].map((id) => read('zones', id));
{
  const g = projectEdges([...zones, edge, ...beside, ...inner], [...conns, ...doors]);
  if (g.undeclaredOneWays.length || g.unusedBlocks.length) throw new Error(`the graph: ${JSON.stringify([g.undeclaredOneWays, g.unusedBlocks]).slice(0, 400)}`);
  for (const z of [...zones, edge]) { z.exits = {}; for (const e of g.edges) if (e.from_zone === z.id) z.exits[e.direction] = e.to_zone; }
  // everybody open can be walked to from Deadband, and nobody shut
  const seen = new Set([EDGE]), q = [EDGE], by = new Map([...zones, edge].map((z) => [z.id, z]));
  while (q.length) for (const n of Object.values(by.get(q.pop())?.exits || {})) if (!seen.has(n)) { seen.add(n); q.push(n); }
  for (const z of zones) if (seen.has(z.id) === shut.has(`${z.grid_x},${z.grid_y}`)) throw new Error(`${z.id}: ${shut.has(`${z.grid_x},${z.grid_y}`) ? 'shut, and you can walk in' : 'nobody can walk to it'}`);
}
for (const z of zones) if (z.description.length > 300) throw new Error(`${z.id}: ${z.description.length} characters`);

const put = (t, row) => out.set(`${t}/${row.id}`, row);
put('regions', { base_terrain: 'ash', climate_bias: { dryness: 0.5, temp: 6 }, defaults: {}, doors: { style: 'plate' }, grid_z: 0, id: REGION, name: 'Blackdamp' });
// What the header calls the ground out here, for a tile with no name of its own: the trail mustn't say where it goes
put('districts', { blurb: 'Ash and old lava at the foot of Mount Cinder, with nothing on it.', color: '#8d8782', id: 'cinder_flats', landmark: null, name: 'the Cinder Flats', prefixes: [], regions: [REGION],
  signature: ['Warm air comes up out of a crack in the ground and stops again.', 'The ash smells of struck matches.', 'The mountain grumbles, and a little ash runs down off everything.', 'There\'s grit in your teeth, and you can\'t remember opening your mouth.'],
  skyline: null, sort: 230, wealth: 'poor' });
put('airfields', { charter: false, charter_vtol_only: false, dealer: false, fuels: ['charge'], id: 'af_blackdamp', lawless: true, name: 'Blackdamp', rental: false, residents_only: null, surface: null, theme: 'wastes', vtol_only: true });
put('furniture', { description: 'An iron box let into the ground under a flat stone at the edge of the pad. There are two brass switches in it, one for down and one for up, and one of them is worn bright. Neither does anything for a stranger.',
  flags: { click_cmd: 'garage', needs: { flag: 'null_q6_done', min: 200, org: 'ideology_null' }, sky_garage: 3, garage_say: {
    store: 'You kneel and press the down switch. The ash splits along a line you couldn\'t see and two black leaves slide apart under "{name}". She goes down into lamplight, and the leaves close over her and leave bare ground.',
    pull: 'You kneel and press the up switch. The ash splits, two black leaves slide apart, and "{name}" comes up out of the lamplight on the platform. The leaves close under her. She\'s ready to fly.',
    reach: 'The switches are in the ground, out of reach from the seat. <b>disembark</b> first.',
    title: 'THE PAD', terms: 'There\'s nothing to pay.', no: 'You press the worn switch, then the other one. Neither of them does anything. A brass eye in the lid of the box has turned to look at you.' } },
  hp: null, hp_max: null, id: 'furn_bd_pad_switches', name: 'switch box', object_type: 'terminal', price: 0, zone_id: idOf(PAD[0], PAD[1]) });
for (const [theme, lines] of Object.entries(HEARD)) lines.forEach((message, i) => put('global_ambient_events', { enabled: 1, id: `amb_${theme}_${String(i + 1).padStart(2, '0')}`, loudness: 1, message, theme, weight: 100 }));
for (const z of [...zones, edge]) put('zones', z);
for (const c of conns) put('connections', c);

let stale = 0;
for (const [k, row] of out) {
  const p = path.join(CONTENT_DIR, `${k}.json`), text = canonicalJson(row), had = fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : null;
  if (had === text) continue;
  stale++;
  if (WRITE) fs.writeFileSync(p, text); else if (CHECK) console.log(`stale: content/${k}.json`);
}
console.log(`Blackdamp above ground: ${TRAIL.length} tiles of trail, ${CAMP.length + 1} open tiles, ${DOORS.length} doors and ${SEALED.length} shut in the camp, ${conns.length} walls, ${out.size} files, ${stale} ${WRITE ? 'written' : 'to write'}`);
if (CHECK && stale) process.exit(1);
