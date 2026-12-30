// John Akerson's penthouse, floors 28 to 31 of the Solenne (docs/proposals/solenne-plates.md "The Penthouse").
//
//   node scripts/content/solenne-penthouse.mjs
//   node scripts/content/building-stage.mjs && node scripts/content/room-check.mjs zone_solenne_penthouse_2
//
// The plates fit (solenne-plates-fit.mjs) left the flight from 29 to 30 with its foot behind the well of the flight
// from 28, shut in by the well's rail and its own, so nobody could walk onto it. It left every room the old
// penthouse's sunken pit, and 30 and 31 with nothing in them. This owns the stairs above 28, the finishes and where
// everything stands. Safe to run again: it writes the same files each time.
//
// Upstairs rooms are 13 by 7.7 m, u west (-) to east (+), v from the north glass (0) to the back wall. Both upper
// flights run along the back wall, so they leave the glass alone: 29 to 30 climbs west, 30 to 31 climbs east.
import fs from 'node:fs';
import path from 'node:path';
import { canonicalJson } from './lib.mjs';

const C = path.resolve(process.cwd(), 'content');
const file = (dir, id) => path.join(C, dir, `${id}.json`);
const read = (dir, id) => JSON.parse(fs.readFileSync(file(dir, id), 'utf8'));
const write = (dir, o) => fs.writeFileSync(file(dir, o.id), canonicalJson(o));
const P = 'zone_solenne_penthouse', P2 = `${P}_2`, P3 = `${P}_3`, P4 = `${P}_4`, E = `${P}_e`, BATH = `${P}_bath`;

// ── the rooms ───────────────────────────────────────────────────────────────────────────────────────
const GOLD = '#b8913e', WALNUT = '#4a3020', CREAM = '#efeae0';
const COVE = { kind: 'cove', band: 0.42, drop: 0.16, hex: CREAM, trim: GOLD };
const TONE = { accent: GOLD, ceiling: CREAM, trim: '#17130f', wall: '#d8d2c6' };
const walnut = (on) => ({ kind: 'walnut', hex: WALNUT, trim: GOLD, pitch: 1.1, on });
const lime = (on) => ({ kind: 'limestone', hex: '#ece6da', trim: GOLD, on });
function room(id, { description, ambient, set, drop = [], window }) {
  const z = read('zones', id);
  if (description) z.description = description;
  if (ambient) z.ambient_events = ambient;
  if (window) z.flags.window = window;
  if (set) {
    z.flags.room = { ...z.flags.room, ...set };
    if (set.doors) z.flags.room.doors = set.doors;
    // the tower is 32 storeys; these said 39 from when it was taller, which put every floor at the crown
    z.flags.room.storey = parseInt(z.marker, 10);
    for (const k of drop) delete z.flags.room[k];
  }
  write('zones', z);
}
// 28, 29 and 31 have a deck in the model (solenne-plates.js BALCONIES, WALKED), with the door in the middle of the
// front. 30 has none: it stood over the lounge's balcony like a roof
const DECK = { d: 2.4 };
const glassText = (name, description) => ({ name, description, light: 0.9, visibility: 0.9 });

room(P, {
  description: 'The penthouse\'s first floor. A black stone kitchen runs down one side, with a long table beside it and a bar at the south end. Glass runs down the west side and along the south. The hall is <b>east</b>, the bathroom is <b>in</b>, and the stair by the west glass goes <b>up</b> three more floors.',
  set: { balcony: DECK, tone: TONE, decor: { ceiling: COVE, walls: [walnut(['left', 'back'])], rug: false } },
  drop: ['pit'],
});
room(E, {
  description: 'Akerson\'s bedroom, down the whole east side of the floor. The bed is at the north end and a desk faces the south glass. In between there\'s a wall of wardrobes and a chair for reading in. The bay is under the east window. The hall is <b>west</b>.',
  ambient: ['A panel of the dressing wall slides open, finds nobody there, and slides shut.', 'A tug crosses the bay below, too far down to hear.'],
  window: glassText('the east window', 'Glass from the floor to the ceiling, with the bay under it. In the morning the sun comes straight in, and he\'s usually only just gone to bed.'),
  set: { tone: TONE, decor: { ceiling: COVE, walls: [walnut(['back', 'right'])], rug: { at: [0, 11.1], w: 4.2, d: 3.4, style: 'persian' }, mirrors: [{ wall: 'right', at: 5.2, w: 1.2, y0: 0.2, y1: 2.5 }], standards: [{ at: [-2.2, 13.55], k: 0.35 }, { at: [2.2, 13.55], k: 0.35 }, { at: [1.9, 4.3], k: 0.35 }] } },
  drop: ['pit'],
});
room(P2, {
  description: 'The lounge, with the city level with you on three sides. Two long sofas stand on a Persian rug in front of a basalt fire. A chess table stands by the west window. One stair goes <b>down</b> to the kitchen and another goes <b>up</b> along the back wall.',
  ambient: ['The gas fire burns at exactly the same height it did a minute ago.', 'A helicopter goes past at eye level. Nobody in it looks in.'],
  window: glassText('the north glass', 'Glass on three sides, floor to ceiling. The gardens are straight down and the rest of Coldwater goes off in every direction, mostly lit.'),
  set: {
    balcony: DECK, doors: { down: [-5.85, 3.41] }, stair: { at: [0.5, 7.05], climb: 'left', w: 1.1 },
    tone: TONE,
    decor: { ceiling: COVE, walls: [lime(['back', 'left', 'right'])], rug: { at: [3.2, 3.7], w: 5, d: 4.2, style: 'persian' }, plants: [[6.05, 0.5, 1.15]] },
  },
  drop: ['pit'],   // a pit here hangs through the ceiling of the bedroom under it
});
room(P3, {
  description: 'The screening room. A screen the size of a car covers the east wall, with a leather sofa in front of it. Shelves of old tapes stand beside it. On the west side is the desk from the first year of the show, with the glass and the city behind it. The stairs go <b>up</b> and <b>down</b>.',
  ambient: ['The screen shows four seconds of a monologue, stops, and goes back to the start of it.', 'Something in the tape shelves settles by a millimetre.'],
  window: glassText('the west glass', 'Glass down the west side and along the north. The east wall is solid, because the daylight was getting on the screen.'),
  set: {
    balcony: false, doors: { down: [-4.36, 7.05] }, stair: { at: [0.7, 7.05], climb: 'right', w: 1.1 }, glass: ['front', 'left'], tone: { ...TONE, wall: '#4a4038' },
    decor: { ceiling: { ...COVE, hex: '#2a2420' }, walls: [walnut(['back', 'left', 'right'])], rug: { at: [3.1, 3], w: 4, d: 4.2, style: 'wool' }, salon: [{ wall: 'back', at: -0.5, y: 1.75, w: 1.7, h: 1.5, seed: 11 }], plants: [[-6.05, 0.5, 1.1]] },
  },
  drop: ['pit'],
});
room(P4, {
  description: 'The top of the penthouse, thirty-one floors up, with the roof deck overhead and the whole Basin below. It\'s set up for a party: a long bar, a piano, sofas turned to the north glass and a telescope in the corner. There\'s hardly a mark on any of it. The stair is <b>down</b>.',
  ambient: ['Footsteps cross the sky deck over your head and stop.', 'The ice machine behind the bar drops a fresh load for nobody.'],
  window: glassText('the north glass', 'Glass on three sides at the top of the tower. You can see the bay, the Curtain and the hills past it, and on a clear night the lights of the aircraft waiting to land.'),
  set: {
    balcony: DECK, doors: { down: [5.56, 7.05] }, tone: TONE,
    decor: { ceiling: COVE, walls: [walnut(['back', 'left', 'right'])], rug: { at: [2.9, 2.9], w: 4.2, d: 3.6, style: 'persian' }, plants: [[6.05, 0.5, 1.15], [-6.05, 4.2, 1]] },
  },
  drop: ['pit'],
});
room(BATH, {
  description: 'A bathroom in grey marble, with the same slab running from the floor up the walls. A stone tub sits along one side and the shower is open to the room. The floor is warm. The fittings are bronze and none of them has ever dripped. There\'s a bolt on the door, which goes across without a sound.',
});

// ── what stands in them ─────────────────────────────────────────────────────────────────────────────
const put = (id, zone, spot, over = {}) => {
  const had = fs.existsSync(file('furniture', id)), f = had ? read('furniture', id) : { id, object_type: 'furniture', price: 0, flags: {} };
  const { flags = {}, look, ...rest } = over;
  f.zone_id = zone;
  Object.assign(f, rest);
  f.flags = { ...f.flags, ...flags };
  if (look) f.flags.look = look;
  if (spot) f.flags.spot = spot;
  write('furniture', f);
};
const sit = ['sit'], LEATHER = '#2a1c16', CHAIR = { arche: 'seat', form: 'chair', fabric: '#2a2522', wood: '#2e2119', wear: 0.04 };

// 28: some of the bar's pieces came here from other places and still said so
put('furn_solenne_penthouse_voltage_bar_78c1', P, null, { name: 'black stone bar', description: 'A bar in black stone with a strip of light let into the front, so every glass on it glows from underneath. There\'s nobody behind it. He makes his own, and he makes them strong.', flags: { aliases: ['bar', 'counter', 'ice-ribbon bar'] } });
put('furn_solenne_penthouse_hughson_stand_fridge_9e2f', P, null, { name: 'wine fridge', description: 'A tall glass-fronted fridge behind the bar. The top half is wine and the bottom half is champagne that guests have brought him. He hasn\'t opened any of the champagne.', flags: { aliases: ['fridge', 'wine fridge', 'beer fridge', 'cooler'] } });
put('furn_solenne_penthouse_mulcahy_set_8a15', P, null, { name: 'kitchen television', description: 'A television on the wall at the end of the kitchen, with the sound down. It stays on KSAB, channel 7, so he can see what they put on before him.' });
put('furn_solenne_penthouse_past_reserve_2841', P, null, { name: 'crate of fan mail', description: 'A crate of letters and parcels sent in by viewers. Somebody has sorted them into three bundles marked NICE, STRANGE and POLICE. Only the first one has been opened.', flags: { aliases: ['crate', 'fan mail', 'mail', 'letters', 'parcels'] } });
put('furn_penthouse_coffee', P, null);
put('furn_penthouse_dining_table', P, { at: [-0.25, 5.2], turn: 90 }, { name: 'dining table', price: 3600, description: 'A long table in black walnut with four chairs. One end has rings from a coffee cup and a script with most of the lines crossed out. The other three places are clean.', flags: { aliases: ['table', 'long table'], interactions: ['examine'] }, look: { arche: 'table', form: 'dining', dims: [1.9, 0.85, 0.76] } });
[[-1, -0.45, 90], [-1, 0.45, 90], [1, -0.45, -90], [1, 0.45, -90]].forEach(([s, dv, turn], i) => put(`furn_penthouse_dining_chair_${i + 1}`, P, { at: [+(-0.25 + s * 0.82).toFixed(2), +(5.2 + dv).toFixed(2)], turn }, { name: 'dining chair', price: 480, description: 'A walnut dining chair with a black leather seat, one of four round the table.', flags: { aliases: ['chair'], interactions: sit }, look: CHAIR }));

// 28, the bedroom
put('furn_solenne_bed_penthouse', E, { wall: 'back', along: 0 }, { look: { arche: 'bed', form: 'platform', dims: [3.2, 2.25, 0.62] }, description: 'An emperor bed on a low platform, its head against the walnut. The linen is so fine it barely creases. One side has been slept in. The other side has a stack of scripts on it.' });
put('furn_solenne_wardrobe_penthouse', E, { wall: 'right', along: 7.4 }, { description: 'A wall of mirrored doors with lights behind them. Touch the brass and a rail slides forward with one part of his wardrobe on it. Most of it is the same black suit. It\'s a Polaris Bespoke, and it keeps a record of what you wore.' });
put('furn_penthouse_desk', E, { at: [-0.4, 1.7], turn: 0 }, { look: { arche: 'surface', form: 'desk', dims: [1.9, 0.9, 0.76] } });
put('furn_penthouse_desk_chair', E, { at: [-0.4, 2.65], turn: 0 }, { name: 'desk chair', price: 900, description: 'A black office chair, set a little higher than it needs to be.', flags: { aliases: ['chair', 'office chair'], interactions: sit }, look: { arche: 'seat', form: 'office' } });
put('furn_penthouse_bookcase', E, { wall: 'right', along: 2.2 }, { name: 'bookcase', price: 1400, description: 'A walnut bookcase. Two shelves are books by people who have been on the show, all signed to him. The rest are about chess, and those are the ones with broken spines.', flags: { aliases: ['books', 'shelves'], interactions: ['examine'] }, look: { arche: 'store', form: 'bookcase', wood: '#5a3a26', wear: 0.04 } });
put('furn_penthouse_reading_chair', E, { at: [1.0, 4.6], turn: -90 }, { name: 'reading chair', price: 1600, description: 'A high-backed leather chair turned to the east glass, with a brass lamp beside it. There\'s a pair of reading glasses down the side of the cushion. He\'ll say they aren\'t his.', flags: { aliases: ['wingback', 'chair', 'armchair'], interactions: sit }, look: { arche: 'seat', form: 'wingback', dress: 'black', fabric: LEATHER } });

// 29, the lounge
put('furn_penthouse_lounge', P2, { at: [3.3, 2.5], turn: 180 }, { name: 'long sofa', description: 'A long sofa in undyed wool with its back to the window. It faces the fire.', look: { arche: 'sofa', form: 'sofa', dims: [3.5, 1, 0.72], fabric: '#cfc6b4' } });
{ const f = read('furniture', 'furn_penthouse_lounge'); f.flags.aliases = ['lounge', 'sofa', 'banquette', 'seating']; write('furniture', f); }
put('furn_solenne_pent_sofa', P2, { at: [1.95, 4.25], turn: 90 }, { look: { arche: 'sofa', form: 'sofa', dims: [2.1, 0.95, 0.72], fabric: '#6c6a66' } });
put('furn_solenne_pent_table', P2, { at: [3.6, 4.2], turn: 0 }, { look: { arche: 'table', form: 'coffee', dims: [1.4, 0.8, 0.36] } });
put('furn_penthouse_fireplace', P2, { wall: 'back', along: 3.4 }, { look: { arche: 'fireplace', form: 'hearth', dims: [3, 0.8, 3.6] } });
put('furn_penthouse_humidor', P2, { wall: 'right', along: 6.1 });
put('furn_penthouse_club_chair', P2, { at: [5.95, 5.0], turn: -90 }, { look: { arche: 'seat', form: 'armchair', fabric: '#8a4a22' } });
put('furn_penthouse_chess_table', P2, { at: [-3.4, 1.5], turn: -90 });
put('furn_penthouse_chess_chair_guest', P2, { at: [-4.12, 1.5], turn: 90 });
put('furn_penthouse_chess_chair_host', P2, { at: [-2.68, 1.5], turn: -90 });
put('furn_penthouse_awards', P2, { at: [-2.9, 4.6], turn: 0 }, { name: 'award case', object_type: 'decoration', description: 'A glass case with one award in it, for Best Late Programme. It was made with room for three. The lights in it are still pointed at all three places.', flags: { aliases: ['award', 'trophy', 'case', 'awards'], interactions: ['examine'] }, look: { arche: 'prop', form: 'trophy', cup: 'television', label: 'Best Late Programme', dims: [0.9, 0.9, 2] } });

// 30, the screening room
put('furn_solenne_tv_penthouse', P3, { wall: 'right', along: 3 }, { description: 'A black glass screen three and a half metres wide, flush with the wall. It cost more than most of the flats below it. It\'s paused on last night\'s show, on a shot of him.' });
put('furn_penthouse_screening_sofa', P3, { at: [2.1, 3], turn: 90 }, { name: 'chesterfield', price: 2800, description: 'A black leather chesterfield facing the screen. The middle has gone soft. Both ends are still like new.', flags: { aliases: ['sofa', 'couch'], interactions: ['sit', 'lie'] }, look: { arche: 'sofa', form: 'chesterfield', fabric: LEATHER } });
put('furn_penthouse_screening_table', P3, { at: [3.35, 3], turn: 90 }, { name: 'low table', price: 700, description: 'A black lacquer table with a brass rim. There\'s a notepad on it with a list of times, down to the second, and a word by each one. Most of the words are "slow".', flags: { aliases: ['table', 'notepad'], interactions: ['examine'] }, look: { arche: 'table', form: 'cocktail' } });
put('furn_penthouse_screening_chair', P3, { at: [3.0, 5.15], turn: 120 }, { name: 'screening chair', price: 1600, description: 'A leather wingback angled at the screen. This is where a guest would sit. It has a cushion on it so it doesn\'t look empty.', flags: { aliases: ['wingback', 'chair', 'armchair'], interactions: sit }, look: { arche: 'seat', form: 'wingback', dress: 'oxblood', fabric: '#3a1418' } });
put('furn_penthouse_tape_shelves', P3, { wall: 'right', along: 5.8 }, { name: 'tape shelves', price: 1400, description: 'Every episode of the show on tape, in order, with the date on each spine in the same handwriting. There\'s one gap, in the second year, with a blank card standing in it.', flags: { aliases: ['tapes', 'archive', 'shelves', 'bookcase'], interactions: ['examine'] }, look: { arche: 'store', form: 'bookcase', wood: '#3a2418', wear: 0.04 } });
put('furn_penthouse_first_desk', P3, { at: [-3.2, 2], turn: 0 }, { name: 'the first desk', description: 'The desk from the first year of the show. From the front it\'s walnut. The back is plywood, with gaffer tape holding one leg on and a joke written on the underside of the top. The network threw it out and he paid a man to go and get it back.', flags: { aliases: ['desk', 'first desk', 'old desk'], interactions: ['lean', 'examine'] }, look: { arche: 'surface', form: 'desk', dims: [1.9, 0.8, 0.76] } });
put('furn_penthouse_first_desk_chair', P3, { at: [-3.2, 2.95], turn: 0 }, { name: 'host\'s chair', description: 'The chair that goes with the old desk. It squeaks when you lean back, which is why they replaced it.', flags: { aliases: ['chair', 'squeaky chair'], interactions: sit }, look: { arche: 'seat', form: 'office' } });

// 31, the top
put('furn_penthouse_party_backbar', P4, { wall: 'back', along: -3.6 }, { name: 'back bar', object_type: 'decoration', description: 'Glass shelves of bottles, lit from behind. They\'re arranged by colour. The seals are still on nearly all of them.', flags: { aliases: ['bottles', 'shelves'] }, look: { arche: 'surface', form: 'barwall', dims: [3.2, 0.46, 2.3] } });
put('furn_penthouse_party_bar', P4, { at: [-3.6, 5.75], turn: 0 }, { name: 'long bar', description: 'A walnut bar long enough for two bartenders. There\'s a tray of twelve clean glasses on it, upside down, and a thin line of dust round each one.', flags: { bar_counter: true, aliases: ['bar', 'counter'], interactions: ['lean'] }, look: { arche: 'surface', form: 'bar' } });
[-4.6, -3.6, -2.6].forEach((u, i) => put(`furn_penthouse_party_stool_${i + 1}`, P4, { at: [u, 5.05], turn: 180 }, { name: 'bar stool', price: 400, description: 'A bar stool in black leather, one of three. This one still has a paper tag on the footrest.', flags: { aliases: ['stool'], interactions: sit }, look: { arche: 'seat', form: 'stool' } }));
put('furn_penthouse_piano', P4, { wall: 'back', along: 1 }, { name: 'walnut piano', price: 5200, description: 'An upright piano in walnut, tuned every month. The band leader from the show plays it when he\'s here. Akerson knows one song, and only the left hand.', flags: { aliases: ['piano'], instrument: 'piano', interactions: ['examine', 'play'] }, look: { arche: 'prop', form: 'piano', wear: 0.04 } });
put('furn_penthouse_telescope', P4, { at: [-5.3, 1.3], turn: -35 }, { name: 'brass telescope', description: 'A brass telescope on a tripod in the corner of the glass. It isn\'t pointed at the stars. It\'s pointed at the KSAB building, at the window of the office over his.', flags: { aliases: ['telescope', 'scope'], interactions: ['examine'] }, look: { arche: 'small', form: 'telescope' } });
put('furn_penthouse_party_sofa', P4, { at: [2.9, 4], turn: 0 }, { name: 'white sofa', price: 2400, description: 'A long white sofa facing the north glass. It would show a stain from across the room, and there aren\'t any.', flags: { aliases: ['sofa', 'couch'], interactions: ['sit', 'lie'] }, look: { arche: 'sofa', form: 'sofa', dims: [3, 0.95, 0.72], fabric: '#d8d2c4' } });
put('furn_penthouse_party_table', P4, { at: [2.9, 2.8], turn: 0 }, { name: 'marble table', price: 900, description: 'A low marble table with a guest book on it. It has four names in it. One of them is his.', flags: { aliases: ['table', 'guest book', 'book'], interactions: ['examine'] }, look: { arche: 'table', form: 'cocktail' } });
[[1.1, 2.2, 65], [4.7, 2.2, -65]].forEach(([u, v, turn], i) => put(`furn_penthouse_party_chair_${i + 1}`, P4, { at: [u, v], turn }, { name: 'armchair', price: 1200, description: 'A low leather armchair, one of a pair on either side of the marble table.', flags: { aliases: ['chair'], interactions: sit }, look: { arche: 'seat', form: 'armchair', fabric: LEATHER } }));

// the ceilings are 3.6 m since the refit
for (const id of [P, P2, P3, P4, E]) put(`furn_light_${id}`, id, null, { description: 'A cove of warm light runs round the edge of the ceiling, with nothing to show where it comes from.' });

// he says which floor he's on
// (a text edit, so nothing else in his file moves)
{ const f = file('npcs', 'npc_john_akerson'), t = fs.readFileSync(f, 'utf8');
  const next = t.replace("Thirty-ninth floor. You can't hear the city scream from up here. Thirty-eight floors of other people's noise", "Thirty-first floor, upstairs. You can't hear the city from up there. Thirty floors of other people's noise");
  if (next !== t) fs.writeFileSync(f, next); }
console.log('solenne-penthouse: done');
