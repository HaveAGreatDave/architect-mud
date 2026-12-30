// THE ECHELON'S ROOMS, DRESSED AND LIT (docs/proposals/echelon-superyacht.md phase 4): each room's finish, where its light
// comes from, what stands in it and its words. `echelon-fit.mjs` writes the shapes of the rooms and this writes what's in them;
// neither touches the other's keys.
//
//   node scripts/content/echelon-dress.mjs            lay every room out, check it, and write what changed
//   node scripts/content/echelon-dress.mjs --dry      lay out and check, write nothing
//   node scripts/content/echelon-dress.mjs --check    the gate: what's in content/ now, laid out and checked
//
// A room is { decor, tone, ground, mood, text, pieces, was }. `decor` and `tone` are laid over what's there, key by key (null
// takes a key out). (`echelon-rooms.mjs` is the old one, for the 23 m ship she was: don't run it.) `pieces` are her rows, whole; `was` patches a row that was there already, and leaves one staff put somewhere
// by hand (`flags.spot_staff`) where they put it.
//
// The check, on every room: each piece stands where it was put, nothing hangs over a doorway or the glass or stands in the
// way in (room-pieces-lib.mjs), every seat and everything you use can be walked to from a doorway, and a lift has its other end.
import fs from 'node:fs';
import path from 'node:path';
import { canonicalJson } from './lib.mjs';
import { roomLayout, layRows, withDoorways, doorwaysOf, seatApproach, roomPath, roomNearFree, pieceBoxes, pieceHangs, wayBlocked } from '../../client/shared/room-layout.js';
import { buildingGraph, buildingLayout, roomOpenings, zoneSpecOf } from '../../client/shared/building-graph.js';
import { YACHT_CORE, YACHT_ROOMS } from '../../client/shared/yacht-hull.js';
import { roomFaults } from './room-pieces-lib.mjs';

const C = path.resolve(process.cwd(), 'content'), CHECK = process.argv.includes('--check'), DRY = CHECK || process.argv.includes('--dry');
const Z = (k) => `zone_echelon_${k}`;

// ── the finishes she's dressed in ────────────────────────────────────────────────────────────────────────
const BLACK = '#17171a', CREAM = '#e6ddcb', EBONY = '#2b1b13', WALNUT = '#4a3020', TEAK = '#b98a58', WINE = '#4a1420', SAND = '#cfc0a2', TEAL = '#2f6f7c', TAN = '#8a5530', SLATE = '#75838f';
// Her ceilings are pale panels over dark wood: under a black one a baked room has nothing to bounce its light off, and reads as a cave
const CEILING = { saloon: '#e2d8c6', dining: '#ddcfbb', stern: '#dccfb9', sky: '#c3c4c4', landing: '#e2d8c6', foyer: '#dad7cf', study: '#d8cab1', dressing: '#e0d5c2', suite: '#ddd3c6', cabin_starboard: '#e0d3bf', cabin_port: '#e9e2d6', beach: '#f0ece2' };
// ...and the walnut on her walls, light enough that the figure in it shows by lamplight
const WALLS = { cabin_port: '#f4e6cc', saloon: '#6e4c34', dining: '#7c4c36', stern: '#6e4c34', sky: '#5f4634', landing: '#6e4c34', study: '#6a4832', dressing: '#66482f', suite: '#6e4c34', cabin_starboard: '#76523a' };
// ...and a carpet you can see: the picture it's painted from is dark already, so a dark dye on it is black
const FLOORS = { sky: '#8d98a3', study: '#8a6a55', dressing: '#b3a591', cabin_port: '#7c8a97', cabin_starboard: '#94605a' };
// her fine rooms' own walls are padded cloth: plaster's grain, lit along by a cove, looks like a cave's
const CLOTH = new Set(['stern', 'study', 'dressing', 'suite', 'cabin_port', 'cabin_starboard', 'beach', 'landing']);
const sit = (o = {}) => ({ interactions: ['sit'], ...o });
// a piece: what it is and where it stands. `f` is the rest of its flags, `t` its object type
const P = (key, name, description, arche, form, spot, { look = {}, t = 'furniture', kw = null, ...f } = {}) => ({ key, name, description, t, kw, flags: { interactions: ['examine'], ...f, look: { arche, form, wear: 0.04, ...look }, spot } });
const at = (u, v, turn = 0) => ({ at: [u, v], turn }), on = (wall, along, o = {}) => ({ wall, along, ...o });

// where the power plant stands, down the middle of both of its rooms, each measured from its own aft end
const CORE_V = Object.fromEntries(['engine', 'plates'].map((k) => [k, Math.round((YACHT_CORE.fz - YACHT_ROOMS[k].fz[1]) * 100) / 100]));

// Who may be where on an open day (plugins/yacht/house.js): a visitor has these and the deck, and no others. 'room' is one
// worth telling them about and 'way' is how you get to it.
const OPEN_HOUSE = { saloon: 'room', dining: 'room', stern: 'room', terrace: 'room', sky: 'room', sundeck: 'room', foyer: 'way', landing: 'way', side_port: 'way', side_starboard: 'way', helipad: 'way' };

const ROOMS = {
  exterior: { text: 'A black superyacht, 55 metres from her bow to the swim platform, with smoked glass all the way round the upper decks. White running lights pick out the length of her. The teak is scrubbed pale and there isn\'t a mark on the rails: somebody aboard works hard at it. A gangway hatch leads IN to the boarding foyer.' },
  // ── the main saloon: two long sofas round one table under the chandelier, the bar and the fire at the aft end ──
  saloon: {
    mood: { gain: 1.55, fill: 1.26, bounce: 1.2, air: 0.2 },
    tone: { wall: '#2f2620' },
    decor: {
      edgelight: { hex: '#ffcf8a', k: 1.3 }, rug: { at: [0, 3.3], w: 5.2, d: 4.4, hex: '#d8cbb2' },
      lights: [{ at: [0, 3.3], r: 0.7, tiers: 2, drop: 0.55, k: 1.5 }],
      downlights: [[0, 6.3, 0.5], [-3.1, 8.05, 0.55], [-2.15, 8.05, 0.55], [-1.2, 8.05, 0.55], [2.2, 8.9, 0.6], [0, 9.2, 0.5], [0, 0.6, 0.4]],
      standards: [{ at: [-3.3, 1.5], h: 1.6, k: 0.5 }, { at: [3.3, 1.5], h: 1.6, k: 0.5 }, { at: [-3.3, 5.15], h: 1.6, k: 0.5 }, { at: [3.3, 5.15], h: 1.6, k: 0.5 }],
      plants: [[-3.25, 0.5, 1], [3.25, 0.5, 1]],
      art: [{ wall: 'back', at: 2.2, w: 1.5, h: 0.8, y: 1.86, seed: 41, lamp: true }],
    },
    text: 'The main saloon, the biggest room aboard. Two long cream sofas face each other across a black table, with a chandelier hung over it. The bar is at the aft end on the port side and a fire opposite. The rest is glass. The fore terrace is FORWARD (NORTH). The stair landing is AFT (SOUTH).',
    pieces: [
      P('sofa_port', 'the port sofa', 'A long sofa in cream wool, deep enough to pull your feet up on. It faces another one just like it across the table.', 'sofa', 'sofa', at(-2.35, 3.3, 90), { ...sit({ interactions: ['sit', 'lie'] }), aliases: ['sofa', 'couch', 'port sofa'], look: { dims: [2.7, 0.98, 0.78], fabric: CREAM } }),
      P('sofa_starboard', 'the starboard sofa', 'A long sofa in cream wool with a grey throw folded over one arm. One cushion has a red wine stain, turned to face the back.', 'sofa', 'sofa', at(2.35, 3.3, -90), { ...sit({ interactions: ['sit', 'lie'] }), aliases: ['sofa', 'couch', 'starboard sofa'], look: { dims: [2.7, 0.98, 0.78], fabric: CREAM } }),
      P('table', 'the low table', 'A low black table with a brass edge. Three art books are stacked on it, and a bowl of matches from every hotel in Coldwater.', 'table', 'cocktail', at(0, 3.3, 90), { aliases: ['table', 'books', 'matches', 'coffee table'], look: { dims: [1.7, 1.0, 0.4], wood: EBONY } }),
      P('chair_1', 'a club chair', 'A round-backed club chair in tan leather, broken in properly.', 'seat', 'armchair', at(-1.55, 1.25, 150), sit({ aliases: ['club chair', 'chair', 'armchair'], look: { dress: 'club', fabric: TAN } })),
      P('chair_2', 'a club chair', 'A round-backed club chair in tan leather. It swivels, so you can turn it round to the windows.', 'seat', 'armchair', at(1.55, 1.25, -150), sit({ aliases: ['club chair', 'chair', 'armchair'], look: { dress: 'club', fabric: TAN } })),
      P('bar', 'the saloon bar', 'A black bar with a brass rail and a top of dark stone. The ice bucket is full. Behind it, everything a barman needs is where a barman would put it.', 'surface', 'bar', at(-2.15, 8.05, 0), { t: 'fixture', bar_counter: true, interactions: ['lean'], aliases: ['bar', 'counter'], look: { dims: [2.7, 0.72, 1.1], wood: EBONY } }),
      P('backbar', 'the back bar', 'Lit glass shelves with a rail along the front of each so the bottles stay put in a sea. Most of the labels are older than the Collapse.', 'surface', 'barwall', on('back', -2.15), { aliases: ['back bar', 'bottles', 'shelves'], look: { dims: [2.7, 0.44, 2.4], wood: EBONY } }),
      P('stools', 'the bar stools', 'Three stools in black leather, bolted to the deck through brass feet.', 'seat', 'stools', at(-2.15, 7.3, 180), sit({ aliases: ['stools', 'stool', 'bar stool'], look: { dims: [2.5, 0.45, 0.78], fabric: BLACK } })),
      P('fire', 'the saloon fire', 'A gas fire behind glass, set into dark stone. A plate by the switch says it shuts itself off past ten degrees of heel.', 'fireplace', 'hearth', on('back', 2.2), { t: 'fixture', interactions: ['lean', 'examine'], aliases: ['fire', 'fireplace', 'hearth'], look: { dims: [2.0, 0.5, 1.3] } }),
      P('wing_1', 'a wing chair', 'A tall wing chair in wine-red velvet, pulled up to the fire.', 'seat', 'wingback', at(1.35, 7.45, 158), sit({ aliases: ['wing chair', 'wingback', 'chair'], look: { dress: 'claret' } })),
      P('wing_2', 'a wing chair', 'A tall wing chair in wine-red velvet. Somebody has left reading glasses down the side of the cushion.', 'seat', 'wingback', at(3.0, 7.45, -158), sit({ aliases: ['wing chair', 'wingback', 'chair', 'glasses'], look: { dress: 'claret' } })),
    ],
  },

  // ── the dining room: laid for ten, every night, whether anybody's coming or not ──
  dining: {
    mood: { gain: 1.62, fill: 1.15, bounce: 1.2, air: 0.2 },
    decor: {
      edgelight: { hex: '#ffbe88', k: 1.1 }, rug: { at: [0, 1.65], w: 4.9, d: 2.7, hex: '#9c4a38' },
      lights: [{ at: [0, 1.65], r: 0.62, tiers: 2, drop: 0.5, k: 1.3 }],
      downlights: [[-1.15, 1.65, 0.45], [1.15, 1.65, 0.45], [-2.7, 3.2, 0.5], [2.35, 3.2, 0.5], [0, 3.4, 0.4]],
      art: [{ wall: 'back', at: 2.2, w: 1.3, h: 0.85, y: 1.45, seed: 77, lamp: true }],
    },
    text: 'The dining room, aft on the upper deck, with glass on three sides. An ebony table is laid for ten: brass chargers, black bowls of white flowers, candles already lit. A service lift comes up from the galley beside the door, and a sideboard stands on the other side of it. The stair landing is FORWARD (NORTH).',
    pieces: [
      P('table', 'the dining table', 'Black ebony with a brass line let in round the edge, laid for ten. The cutlery is heavy and the napkins are ironed.', 'table', 'laid', at(0, 1.65, 0), { aliases: ['table', 'dining table', 'candles', 'flowers', 'plates', 'cutlery'], look: { dims: [3.4, 1.15, 0.76] } }),
      ...[-1.1625, -0.3875, 0.3875, 1.1625].flatMap((u, i) => [
        P(`chair_f${i + 1}`, 'a dining chair', 'A dining chair in dark red leather with a brass handle on its back.', 'seat', 'chair', at(u, 0.83, 180), sit({ aliases: ['dining chair', 'chair'], look: { dress: 'dining', fabric: '#9a5a36', wood: EBONY } })),
        P(`chair_b${i + 1}`, 'a dining chair', 'A dining chair in dark red leather with a brass handle on its back.', 'seat', 'chair', at(u, 2.47, 0), sit({ aliases: ['dining chair', 'chair'], look: { dress: 'dining', fabric: '#9a5a36', wood: EBONY } })),
      ]),
      P('chair_head', 'the head chair', 'The chair at the head of the table, with arms and a taller back than the rest. It has the best view of the door.', 'seat', 'chair', at(-1.95, 1.65, 90), sit({ aliases: ['head chair', 'chair'], look: { dress: 'dining', fabric: '#9a5a36', wood: EBONY } })),
      P('chair_foot', 'the foot chair', 'The chair at the far end of the table. Guests who sit here get the sunset, and the draught.', 'seat', 'chair', at(1.95, 1.65, -90), sit({ aliases: ['foot chair', 'chair'], look: { dress: 'dining', fabric: '#9a5a36', wood: EBONY } })),
      P('lift', 'the service lift', 'A small lift in a walnut case, its hatch at waist height, with a cloche waiting in it. It runs down to the galley. OPEN it to load it, and SEND it when you have.', 'store', 'dumbwaiter', on('back', -2.7), { t: 'container', container: 30000, hoist_to: 'furn_echelon_galley_lift', interactions: ['open'], aliases: ['lift', 'dumbwaiter', 'hatch', 'cloche'], look: { dims: [0.8, 0.48, 2.2], dress: 'walnut', label: 'Galley' } }),
      P('sideboard', 'the sideboard', 'A long walnut sideboard with the spare glasses and a warm plate on top. The bottom drawer holds board games.', 'surface', 'console', on('back', 2.2), { interactions: ['examine', 'lean'], aliases: ['sideboard', 'drawer', 'drawers'], look: { dims: [1.8, 0.42, 0.88], wood: WALNUT } }),
    ],
  },

  // ── the stern lounge: leather by the glass, round the piano and the cigars ──
  stern: {
    mood: { gain: 1.55, fill: 1.15, bounce: 1.1, air: 0.3 },
    decor: {
      edgelight: { hex: '#ffb060', k: 1.3 }, rug: { at: [0, 1.75], w: 6.9, d: 2.7, style: 'persian' },
      downlights: [[-2.2, 1.75, 0.5], [2.2, 1.75, 0.5], [-1.5, 4.3, 0.5], [2.4, 4.2, 0.55], [0, 2.4, 0.35]],
      standards: [{ at: [-3.75, 0.45], h: 1.55, k: 0.5 }, { at: [3.75, 0.45], h: 1.55, k: 0.5 }],
    },
    text: 'The stern lounge, at the aft end of the main deck. Low white chesterfields face each other by the glass, an electric piano stands against the back wall, and there\'s a humidor by the door. Heaters glow amber under the sills. You can LOOK SOUTH, EAST, or WEST across the water. The foyer is FORWARD (NORTH); the helipad, AFT (SOUTH).',
    was: { furn_echelon_rhodes: { look: { arche: 'prop', form: 'piano', dims: [1.5, 0.62, 0.95], wear: 0.1 }, spot: on('back', 2.4) } },
    pieces: [
      P('sofa_port', 'the port chesterfield', 'A low chesterfield in white leather with its back to the glass. The arms have been signed on, more than once.', 'sofa', 'chesterfield', at(-3.45, 1.75, 90), sit({ interactions: ['sit', 'lie'], aliases: ['chesterfield', 'sofa', 'couch'], look: { dims: [2.2, 0.92, 0.74], dress: 'white' } })),
      P('sofa_starboard', 'the starboard chesterfield', 'A low chesterfield in white leather with its back to the glass.', 'sofa', 'chesterfield', at(3.45, 1.75, -90), sit({ interactions: ['sit', 'lie'], aliases: ['chesterfield', 'sofa', 'couch'], look: { dims: [2.2, 0.92, 0.74], dress: 'white' } })),
      P('table_port', 'a cocktail table', 'A small round-cornered table with a heavy glass ashtray on it, wiped clean.', 'table', 'cocktail', at(-2.35, 1.75, 90), { aliases: ['cocktail table', 'table', 'ashtray'], look: { dims: [1.1, 0.6, 0.42], wood: EBONY } }),
      P('table_starboard', 'a cocktail table', 'A small round-cornered table. Two rings on the varnish where somebody never used a coaster.', 'table', 'cocktail', at(2.35, 1.75, 90), { aliases: ['cocktail table', 'table'], look: { dims: [1.1, 0.6, 0.42], wood: EBONY } }),
      P('chair_port', 'a leather club chair', 'A club chair in cognac leather, facing the sofa across the table.', 'seat', 'armchair', at(-1.3, 1.75, -90), sit({ aliases: ['club chair', 'chair', 'armchair'], look: { dress: 'club', fabric: TAN } })),
      P('chair_starboard', 'a leather club chair', 'A club chair in cognac leather, facing the sofa across the table.', 'seat', 'armchair', at(1.3, 1.75, 90), sit({ aliases: ['club chair', 'chair', 'armchair'], look: { dress: 'club', fabric: TAN } })),
      P('humidor', 'the humidor', 'A cedar humidor with a glass door and a brass dial reading 69 percent. The top tray is real leaf. The one under it is not.', 'cabinet', 'humidor', on('back', -1.3), { aliases: ['humidor', 'cigars', 'cigar'], look: { dims: [0.8, 0.44, 1.4], wood: WALNUT } }),
    ],
  },

  // ── the sky lounge: the chart table with the Basin over it, and somewhere to sit and watch the bridge work ──
  sky: {
    mood: { gain: 2.4, fill: 1.5, bounce: 1.2, air: 0.3 },
    decor: {
      edgelight: { hex: '#7fd0ff', k: 1.1 }, holos: [{ at: [-1.75, 1.55], show: 'chart', r: 0.46, y: 1.62, plinth: false, from: 0.96 }],
      rug: { at: [-1.6, 4.0], w: 2.9, d: 2.2, hex: '#a9b4be' },
      downlights: [[-1.75, 1.55, 0.45], [-1.6, 3.9, 1], [2.2, 3.9, 1], [0.2, 1.2, 0.8], [0.3, 4.4, 0.8], [-1.7, 5.6, 0.9], [1.9, 5.6, 0.9]],
    },
    text: 'The sky lounge, behind the bridge. A chart table stands to port with the Basin hanging over it in blue light, and low sofas run along the smoked glass on both sides. Ladders go DOWN to the landing and UP to the sun deck. The bridge is FORWARD (NORTH).',
    pieces: [
      P('chart', 'the chart table', 'A walnut chart table with a lit glass top. The Basin is on it in soundings, with tomorrow\'s course in orange and a pair of brass dividers on the second leg.', 'surface', 'charttable', at(-1.75, 1.55, 180), { t: 'fixture', interactions: ['examine', 'lean'], aliases: ['chart table', 'chart', 'dividers', 'table'], look: { dims: [1.6, 1.0, 0.94] } }),
      P('sofa_port', 'the long sofa', 'A low sofa in slate wool along the port glass. You can see the bridge screens from this end.', 'sofa', 'sofa', at(-2.5, 4.0, 90), sit({ interactions: ['sit', 'lie'], aliases: ['sofa', 'couch', 'long sofa'], look: { dims: [2.2, 0.92, 0.76], fabric: SLATE } })),
      P('table', 'a round-cornered table', 'A low table with a rail round it. A mug, a pencil, and a tide table for the wrong month.', 'table', 'cocktail', at(-1.35, 4.0, 90), { aliases: ['table', 'mug', 'tide table', 'pencil'], look: { dims: [1.1, 0.6, 0.42], wood: EBONY } }),
      P('chair_1', 'a reading chair', 'A deep chair in blue wool, turned to the starboard glass.', 'seat', 'armchair', at(2.35, 3.2, -165), sit({ aliases: ['reading chair', 'chair', 'armchair'], look: { dress: 'club', fabric: TEAL } })),
      P('chair_2', 'a reading chair', 'A deep chair in blue wool with a blanket over the back.', 'seat', 'armchair', at(2.35, 4.75, -15), sit({ aliases: ['reading chair', 'chair', 'armchair', 'blanket'], look: { dress: 'club', fabric: TEAL } })),
      P('books', 'the pilot books', 'A shelf of pilot books and almanacs, every spine cracked. A brass bar across the front keeps them in.', 'store', 'bookcase', on('back', -1.75), { aliases: ['pilot books', 'books', 'bookcase', 'almanacs'], look: { dims: [1.6, 0.34, 2.0], wood: WALNUT } }),
      P('locker', 'the signal locker', 'A walnut cabinet of rolled signal flags, each in its own numbered hole. Q has been put back in the hole for R.', 'cabinet', 'humidor', on('back', 1.9), { aliases: ['signal locker', 'flags', 'locker'], look: { dims: [1.1, 0.4, 1.2], wood: WALNUT } }),
    ],
  },

  // ── the stair landing ──
  landing: {
    mood: { gain: 1.55, fill: 1.26, bounce: 1.2, air: 0.2 },
    decor: {
      edgelight: { hex: '#cfe6ff', k: 1.3 }, downlights: [[0, 3.4, 0.45], [0, 0.55, 0.4], [2.6, 0.6, 0.5], [-2.7, 3.2, 0.5], [2.6, 3.2, 0.5]],
      art: [{ wall: 'back', at: -2.2, w: 1.5, h: 0.9, y: 1.4, seed: 12, lamp: true }, { wall: 'front', at: 2.62, w: 1.2, h: 0.8, y: 1.5, seed: 58, lamp: true }],
    },
    was: {},
    pieces: [
      P('console', 'the hall table', 'A narrow walnut table with a vase of white lilies and a dish for keys. The dish has four sets in it, none of them for a car.', 'surface', 'console', on('front', 2.62), { interactions: ['examine', 'lean'], aliases: ['hall table', 'table', 'lilies', 'keys', 'dish'], look: { dims: [1.4, 0.38, 0.84], dress: 'lilies', wood: WALNUT } }),
      P('bench', 'the landing bench', 'A bench in grey velvet by the starboard glass. It\'s where guests wait to be called in.', 'bench', 'bench', on('back', 2.3), sit({ aliases: ['bench'], look: { dims: [1.5, 0.52, 0.46], fabric: '#6a7078' } })),
    ],
  },

  // ── the boarding foyer: the chandelier was always the room; somewhere to sit and leave a coat ──
  foyer: {
    mood: { gain: 1.62, fill: 1.15, bounce: 1.3, air: 0.2 },
    decor: { art: [{ wall: 'right', at: 6.45, w: 1.3, h: 0.9, y: 1.4, seed: 23, lamp: true }], piclights: [] },
    was: {},
    pieces: [
      P('console', 'the marble console', 'A black marble table with a guest book on it. The last eleven pages are blank, and before those they\'ve been cut out.', 'surface', 'console', on('right', 6.45), { interactions: ['examine', 'lean'], aliases: ['console', 'table', 'guest book', 'book'], look: { dims: [1.4, 0.36, 0.86], wood: '#1c1c1f' } }),
    ],
  },

  // ── the owner's study ──
  study: {
    mood: { gain: 2.2, fill: 1.4, bounce: 1.2, air: 0.22 }, tone: { wall: '#4c3a2c' },
    decor: {
      edgelight: { hex: '#ffcf8a', k: 1.1 }, rug: { at: [0, 3.0], w: 3.2, d: 2.3, style: 'persian' },
      downlights: [[0, 3.2, 0.8], [-2.1, 2.2, 0.7], [2.1, 4.6, 0.7], [1.5, 5.4, 0.7], [-1.6, 5.4, 0.7], [0, 1.6, 0.6]],
      standards: [{ at: [-2.2, 0.45], h: 1.55, k: 0.45 }],
      art: [{ wall: 'back', at: -1.62, w: 1.1, h: 0.75, y: 1.55, seed: 90, lamp: true }],
    },
    text: 'Cyd\'s study, walnut-panelled, with a long window behind the desk. Bookcases run up both sides, and a model schooner stands in a case by the door. His stateroom is FORWARD (NORTH), the dressing room is WEST, and the hatch to the foyer is AFT (SOUTH).',
    pieces: [
      P('desk', 'the captain\'s desk', 'A walnut pedestal desk with a green leather top and a banker\'s lamp. There\'s a letter on the blotter. It gets as far as "Dear" and stops.', 'surface', 'captains', at(0, 1.72, 180), { interactions: ['examine', 'lean'], aliases: ['desk', 'letter', 'lamp', 'decanter', 'captain\'s desk'], look: { dims: [2.0, 0.92, 0.77], dress: 'green' } }),
      P('desk_chair', 'the desk chair', 'A high-backed leather chair on brass casters, with a lock on them for bad weather.', 'seat', 'office', at(0, 0.72, 180), sit({ aliases: ['desk chair', 'chair'], look: { fabric: '#2a1712' } })),
      P('chair_1', 'a visitor\'s chair', 'A wing chair in green leather. It\'s a little lower than the one behind the desk.', 'seat', 'wingback', at(-0.75, 3.35, 12), sit({ aliases: ['visitor\'s chair', 'chair', 'wing chair'], look: { dress: 'green' } })),
      P('chair_2', 'a visitor\'s chair', 'A wing chair in green leather. The one people pick if they get the choice.', 'seat', 'wingback', at(0.75, 3.35, -12), sit({ aliases: ['visitor\'s chair', 'chair', 'wing chair'], look: { dress: 'green' } })),
      P('books_1', 'the law books', 'Four shelves of maritime law, bound in red. The volume on salvage has been read a lot.', 'store', 'bookcase', on('left', 1.05), { aliases: ['law books', 'books', 'bookcase'], look: { dims: [1.5, 0.34, 2.2], wood: WALNUT } }),
      P('books_2', 'the music books', 'Sheet music, tour diaries and a long run of his own records in paper sleeves.', 'store', 'bookcase', on('left', 2.75), { aliases: ['music books', 'records', 'books', 'bookcase'], look: { dims: [1.5, 0.34, 2.2], wood: WALNUT } }),
      P('books_3', 'the paperbacks', 'Two shelves of swollen paperbacks with the covers coming off. Thrillers, mostly.', 'store', 'bookcase', on('right', 4.1), { aliases: ['paperbacks', 'thrillers', 'books', 'bookcase'], look: { dims: [1.5, 0.34, 2.2], wood: WALNUT } }),
      P('model', 'the model schooner', 'A two-masted schooner under full sail in a glass case. The brass plate gives her name and the year she was lost.', 'prop', 'shipmodel', on('back', 1.6), { aliases: ['model', 'schooner', 'case', 'ship', 'plate'], look: { dims: [1.2, 0.42, 1.55], label: 'Second Wind 1931' } }),
    ],
  },

  // ── the dressing room: rails both sides, an island of watches under the window ──
  dressing: {
    mood: { gain: 1.9, fill: 1.45, bounce: 1.3, air: 0.15 }, tone: { wall: '#6a5442' },
    decor: {
      edgelight: { hex: '#ffe0b8', k: 1.3 }, downlights: [[0, 1.3, 0.55], [-1.75, 1.45, 0.55], [1.75, 1.45, 0.55], [0, 2.5, 0.35], [-1.6, 2.4, 0.4]],
    },
    text: 'Cyd\'s dressing room, panelled in dark oak. Suits hang down one side and the other is all mirror. A glass-topped island in the middle holds his watches. The one narrow window is set high so nobody on the quay can see in. The study is EAST.',
    pieces: [
      P('rail', 'the suit rail', 'Two rails of suits and stage coats in order of colour, black to black. OPEN it to hang something up.', 'wardrobe', 'valet', on('left', 1.46), { t: 'container', container: 100000, interactions: ['open'], aliases: ['suit rail', 'suits', 'coats', 'rail', 'wardrobe'], look: { dims: [2.4, 0.62, 2.3], wood: EBONY } }),
      P('mirror', 'the mirrored closet', 'Four tall mirrored doors. Shirts behind the first two, boots behind the third, and a safe behind the last one with its door open and nothing in it.', 'wardrobe', 'mirrorwall', on('right', 1.46), { interactions: ['examine'], aliases: ['mirror', 'closet', 'mirrored closet', 'safe', 'shirts', 'boots'], look: { dims: [2.4, 0.5, 2.4], wood: EBONY } }),
      P('island', 'the watch island', 'A waist-high island of drawers with a lit glass top. Under the glass, watches in rows on black velvet. Two of them agree on the time.', 'surface', 'island', at(0, 1.32, 180), { interactions: ['examine', 'lean'], aliases: ['island', 'watches', 'drawers', 'watch'], look: { dims: [1.7, 0.52, 0.95] } }),
      P('shoes', 'the shoe shelves', 'Shelves of boots and shoes, trees in all of them. One pair of deck shoes has been worn to death.', 'store', 'shelves', on('back', -1.4), { aliases: ['shoes', 'boots', 'shelves', 'deck shoes'], look: { dims: [1.2, 0.34, 1.9], wood: EBONY } }),
    ],
  },

  // ── the owner's suite ──
  suite: {
    mood: { gain: 1.62, fill: 1.26, bounce: 1.2, air: 0.25 },
    decor: {
      edgelight: { hex: '#ffcf8a', k: 1.1 }, rug: { at: [0, 4.0], w: 4.6, d: 3.4, hex: '#b7aa94' },
      downlights: [[0, 2.2, 0.4], [-3.1, 7.4, 0.5], [2.5, 8.2, 0.45], [-0.3, 8.3, 0.4], [-1.5, 7.4, 0.35], [2.85, 5.6, 0.4]],
      standards: [{ at: [-1.55, 5.35], h: 1.45, k: 0.55 }, { at: [1.55, 5.35], h: 1.45, k: 0.55 }],
    },
    text: 'Cyd\'s stateroom, right across the bow end of the main deck. A low black-silk bed faces the raked glass over the foredeck. Behind it are the bar, a chaise in front of a wall of screen, and a mirrored wardrobe. Two chairs stand by the starboard window. The head is IN; the way out is AFT (SOUTH), through his study.',
    was: {
      furn_echelon_suite_bed: { look: { arche: 'bed', form: 'platform', dims: [2.2, 2.25, 0.6], fabric: '#141416', wood: EBONY, wear: 0.02 }, spot: at(0, 4.3, 0) },
      furn_echelon_suite_chaise: { look: { arche: 'sofa', form: 'chesterfield', dims: [1.9, 0.85, 0.72], dress: 'oxblood', wear: 0.04 }, spot: at(-1.5, 6.9, 180) },
      furn_echelon_suite_tv: { look: { arche: 'screen', form: 'flat', dims: [1.2, 0.08, 0.7] } },
    },
    pieces: [
      P('chair_1', 'a window chair', 'A low chair in grey wool by the starboard window.', 'seat', 'armchair', at(2.75, 4.65, 180), sit({ aliases: ['window chair', 'chair', 'armchair'], look: { dress: 'club', fabric: '#7c7468' } })),
      P('chair_2', 'a window chair', 'A low chair in grey wool by the starboard window. A shirt is hung over the back.', 'seat', 'armchair', at(2.75, 6.75, 0), sit({ aliases: ['window chair', 'chair', 'armchair', 'shirt'], look: { dress: 'club', fabric: '#7c7468' } })),
      P('table', 'the breakfast table', 'A small round-cornered table with a coffee cup on it and a notebook of half-finished lyrics.', 'table', 'cocktail', at(2.75, 5.7, 0), { aliases: ['breakfast table', 'table', 'notebook', 'lyrics', 'cup'], look: { dims: [0.75, 0.6, 0.5], wood: EBONY } }),
    ],
  },
  suite_bath: { mood: { gain: 1.62, fill: 1.38, bounce: 1.4, air: 0.45 }, decor: { walls: { kind: 'stone', hex: '#1b1b1e', on: ['left', 'right', 'back', 'front'] } }, was: {}, pieces: [] },

  // ── the guest cabins: one double in pale oak, one with two singles in walnut ──
  cabin_port: {
    mood: { gain: 1.62, fill: 1.38, bounce: 1.3, air: 0.2 },
    decor: {
      edgelight: { hex: '#ffd9a0', k: 1.1 }, downlights: [[-0.3, 1.5, 0.9], [1.3, 1.5, 0.8], [-1.6, 0.5, 0.5]],
      sconces: { points: [['left', 0.24], ['left', 2.36]], y: 1.2 },
    },
    text: 'A guest cabin on the port side, panelled in pale oak. There\'s a double bed made up in white, a desk under one of the two windows and a wardrobe by the door. The windows are low enough to look straight out along the water. The engineering corridor is EAST.',
    pieces: [
      P('bed', 'the double bed', 'A double bed made up in white cotton with a blue wool blanket across the foot. The corners are tight enough to bounce a coin.', 'bed', 'platform', on('left', 1.3), { interactions: ['lie', 'sit', 'sleep'], aliases: ['bed', 'double bed', 'blanket'], look: { dress: 'berth', dims: [1.6, 1.86, 0.6], fabric: '#3f6080', wood: '#a5835c' } }),
      P('desk', 'the cabin desk', 'A small oak desk with a card of the ship\'s phone numbers taped to it. The number for the owner has been scratched out.', 'surface', 'desk', on('front', 1.35), { interactions: ['examine', 'lean'], aliases: ['desk', 'card', 'phone numbers'], look: { dims: [1.2, 0.5, 0.76], wood: '#a5835c' } }),
      P('chair', 'the cabin chair', 'An oak chair with a blue seat, tucked under the desk.', 'seat', 'chair', at(1.35, 0.92, 0), sit({ aliases: ['chair', 'cabin chair'], look: { dress: 'dining', fabric: '#3c566e', wood: '#a5835c' } })),
      P('wardrobe', 'the oak wardrobe', 'A narrow wardrobe with six hangers and two life jackets on the shelf. OPEN it to use it.', 'wardrobe', 'wardrobe', on('back', 1.65), { t: 'container', container: 40000, interactions: ['open'], aliases: ['wardrobe', 'life jackets', 'life jacket'], look: { dims: [1.4, 0.55, 2.1], wood: '#a5835c' } }),
    ],
  },
  cabin_starboard: {
    mood: { gain: 1.9, fill: 1.4, bounce: 1.3, air: 0.2 }, tone: { wall: '#6a5040' },
    decor: {
      edgelight: { hex: '#ffcf8a', k: 1.2 }, downlights: [[-0.3, 1.5, 0.9], [1.3, 1.5, 0.8], [-1.7, 1.3, 0.6]],
      sconces: { points: [['left', 1.3]], y: 1.2 },
    },
    text: 'A guest cabin on the starboard side, panelled in dark walnut, with two single beds, a desk and a wardrobe. Two windows look out along the water, and at the quay when she\'s alongside. The engineering corridor is WEST.',
    pieces: [
      P('bed_1', 'the forward bed', 'A single bed with a red blanket, made up tight.', 'bed', 'platform', on('left', 0.6), { interactions: ['lie', 'sit', 'sleep'], aliases: ['bed', 'forward bed', 'single bed'], look: { dress: 'berth', dims: [0.9, 1.86, 0.56], fabric: '#8a332e', wood: WALNUT } }),
      P('bed_2', 'the aft bed', 'A single bed with a red blanket. A paperback is face down on the pillow.', 'bed', 'platform', on('left', 2.0), { interactions: ['lie', 'sit', 'sleep'], aliases: ['bed', 'aft bed', 'single bed', 'paperback'], look: { dress: 'berth', dims: [0.9, 1.86, 0.56], fabric: '#8a332e', wood: WALNUT } }),
      P('desk', 'the cabin desk', 'A small walnut desk. The drawer has a torch, a sewing kit and a menu for a restaurant that closed.', 'surface', 'desk', on('front', 1.35), { interactions: ['examine', 'lean'], aliases: ['desk', 'drawer', 'menu'], look: { dims: [1.2, 0.5, 0.76], wood: WALNUT } }),
      P('chair', 'the cabin chair', 'A walnut chair with a red seat.', 'seat', 'chair', at(1.35, 0.92, 0), sit({ aliases: ['chair', 'cabin chair'], look: { dress: 'dining', fabric: '#8a332e', wood: WALNUT } })),
      P('wardrobe', 'the walnut wardrobe', 'A narrow wardrobe with six hangers and two life jackets on the shelf. OPEN it to use it.', 'wardrobe', 'wardrobe', on('back', 1.65), { t: 'container', container: 40000, interactions: ['open'], aliases: ['wardrobe', 'life jackets', 'life jacket'], look: { dims: [1.4, 0.55, 2.1], wood: WALNUT } }),
    ],
  },

  // ── the galley: a real one, on the cooking system, and the lift up to the dining room ──
  galley: {
    mood: { gain: 1.7, fill: 1.49, bounce: 1.4, air: 0.1 }, cover: { wall: 'steel' }, tone: { wall: '#cfd6da', trim: '#8d979c' },
    decor: { downlights: null, strips: [{ at: [-1.45, 1.65], len: 1.9, along: 'u' }, { at: [1.35, 1.65], len: 1.9, along: 'u' }], edgelight: null, ceiling: { kind: 'panels', hex: '#eef1f2', trim: '#9aa6ad', band: 0.25, drop: 0.1 } },
    text: 'The ship\'s galley, to port on the lower deck: steel counters, an induction range and a double fridge, all with rails so nothing slides. Three small windows look over the sink. The service lift by the door goes up to the dining room. The engineering corridor is EAST.',
    pieces: [
      P('range', 'the galley range', 'A wide induction range with a steel rail round the top and clamps to hold a pan in a sea.', 'hob', 'induction', on('back', -1.1), { interactions: ['lean'], induction: true, stove_tier: 'high', aliases: ['range', 'stove', 'hob', 'cooker', 'oven', 'clamps'], kw: 0.4, look: { dress: 'galley', dims: [0.95, 0.64, 0.92] } }),
      P('sink', 'the galley sink', 'A deep steel sink under the middle window, with a hose tap over it.', 'sink', 'kitchen', on('front', 0), { t: 'sink', interactions: ['lean'], water_source: true, aliases: ['sink', 'tap', 'galley sink'], look: { dress: 'galley', dims: [1.6, 0.6, 0.92] } }),
      P('counter_1', 'the prep counter', 'A steel counter with a chopping board on it and a block of knives. All of the knives are sharp.', 'surface', 'counter', on('front', -1.47), { interactions: ['lean', 'examine'], aliases: ['counter', 'prep counter', 'knives', 'chopping board'], look: { dims: [1.3, 0.6, 0.92], dress: 'prep' } }),
      P('counter_2', 'the coffee counter', 'A steel counter given over to coffee.', 'surface', 'counter', on('front', 1.62), { interactions: ['lean', 'examine'], aliases: ['counter', 'coffee counter'], look: { dims: [1.55, 0.6, 0.92], dress: 'coffee' } }),
      P('counter_3', 'the pass', 'A steel counter between the range and the lift, with a heat lamp over it. Plates wait here.', 'surface', 'counter', on('back', 0), { interactions: ['lean', 'examine'], aliases: ['pass', 'counter', 'heat lamp', 'plates'], look: { dims: [1.1, 0.6, 0.92], dress: 'pass' } }),
      P('counter_4', 'the pastry counter', 'A steel counter with a slab of cold marble let into it.', 'surface', 'counter', on('back', -2.2), { interactions: ['lean', 'examine'], aliases: ['pastry counter', 'counter', 'marble'], look: { dims: [1.1, 0.6, 0.92], dress: 'pastry' } }),
      P('coffee', 'the galley coffee machine', 'A chrome espresso machine strapped down with webbing, with a sleeve of paper cups beside it.', 'top', 'press', { on: 'furn_echelon_galley_counter_2', x: 0.2 }, { t: 'appliance', interactions: ['examine'], brew_tier: 'barista', vend_drink: 'black_coffee', vends: 'item_paper_cup', vend_line: 'The machine grinds, hisses, and fills a paper cup to a finger below the rim.', aliases: ['coffee machine', 'espresso', 'coffee', 'cups', 'cup'] }),
      P('fridge', 'the galley fridge', 'A steel double fridge with a latch on each door. The shelves have labels: OWNER, GUESTS, CREW. The crew shelf is the full one.', 'cold', 'double', on('left', 0.87), { t: 'container', container: 100000, preserves: 'refrigerated', appliance_grade: 'commercial', interactions: ['open'], aliases: ['fridge', 'refrigerator', 'labels'], kw: 0.2, look: { dims: [1.3, 0.72, 2.0], tone: 'metal' } }),
      P('stores', 'the dry stores', 'Steel shelves of flour, rice, tins and oil, with a net across the front.', 'store', 'shelves', on('right', 1.35), { t: 'container', container: 80000, interactions: ['open'], aliases: ['dry stores', 'shelves', 'stores', 'pantry', 'tins', 'flour'], look: { dims: [1.4, 0.4, 2.0], tone: 'metal' } }),
      P('lift', 'the galley lift', 'A steel service lift with its hatch at worktop height. It runs up to the dining room. OPEN it to load it, and SEND it when you have.', 'store', 'dumbwaiter', on('back', 1.0), { t: 'container', container: 30000, hoist_to: 'furn_echelon_dining_lift', interactions: ['open'], aliases: ['lift', 'dumbwaiter', 'hatch', 'service lift'], look: { dims: [0.8, 0.5, 2.2], label: 'Dining' } }),
    ],
  },

  // ── the crew's quarters: six berths, their lockers, and a hand of cards on the mess table ──
  crew: {
    mood: { gain: 1.6, fill: 1.49, bounce: 1.3, air: 0.1 }, cover: { wall: 'cloth' }, ground: 'carpet', tone: { wall: '#e9e4d8', trim: '#a8865c', floor: '#8397a6' },
    decor: { ceiling: { kind: 'panels', hex: '#efece4', trim: '#a8865c', band: 0.25, drop: 0.1 }, downlights: [[0, 2.3, 0.6], [0, 4.2, 0.6], [1.5, 5.3, 0.6], [-0.6, 6.1, 0.5]], edgelight: { hex: '#ffe3b8', k: 0.9 } },
    text: 'The crew\'s end of the ship, right forward, where the hull closes in on both sides. Three steel bunks sleep six, and a card game has been left on the mess table. Lockers stand along the back wall. A ladder goes UP to the foredeck. The broadcast complex is AFT (SOUTH).',
    pieces: [
      P('bunk_1', 'the forward port bunk', 'A steel bunk, two berths, with a grey blanket on each and a canvas pocket for a phone and a book.', 'bed', 'bunk', at(-1.3, 2.95, 180), { interactions: ['lie', 'sit', 'sleep'], aliases: ['bunk', 'bunks', 'bed'], look: { dims: [0.8, 2.0, 1.75], fabric: '#5a6670' } }),
      P('bunk_2', 'the aft port bunk', 'A steel bunk, two berths. The top one has a photograph of a dog taped to the hull by the pillow.', 'bed', 'bunk', at(-1.75, 4.98, 180), { interactions: ['lie', 'sit', 'sleep'], aliases: ['bunk', 'bunks', 'bed', 'photograph', 'dog'], look: { dims: [0.8, 2.0, 1.75], fabric: '#5a6670' } }),
      P('bunk_3', 'the starboard bunk', 'A steel bunk, two berths. A pair of earplugs hangs off the rail of the lower one on a string.', 'bed', 'bunk', at(1.3, 2.95, 180), { interactions: ['lie', 'sit', 'sleep'], aliases: ['bunk', 'bunks', 'bed', 'earplugs'], look: { dims: [0.8, 2.0, 1.75], fabric: '#5a6670' } }),
      P('table', 'the mess table', 'A laminate table bolted to the deck with a lip round it. Four hands of cards are dealt and one has been left face up. It\'s a bad hand.', 'table', 'laid', at(1.72, 5.2, -90), { aliases: ['mess table', 'table', 'cards', 'mugs', 'sauce'], look: { dims: [1.3, 0.74, 0.76], dress: 'mess' } }),
      P('chair_1', 'a mess chair', 'A steel chair with a clip on one leg that hooks it to the deck.', 'seat', 'chair', at(1.14, 4.9, 90), sit({ aliases: ['mess chair', 'chair'], look: { fabric: '#3f5a6c', tone: 'metal' } })),
      P('chair_3', 'a mess chair', 'A steel chair with a jacket on the back of it and a clip that hooks it to the deck.', 'seat', 'chair', at(1.72, 4.35, 180), sit({ aliases: ['mess chair', 'chair', 'jacket'], look: { fabric: '#3f5a6c', tone: 'metal' } })),
      P('chair_4', 'a mess chair', 'A steel chair with a clip on one leg that hooks it to the deck.', 'seat', 'chair', at(1.72, 6.05, 0), sit({ aliases: ['mess chair', 'chair'], look: { fabric: '#3f5a6c', tone: 'metal' } })),
      P('chair_2', 'a mess chair', 'A steel chair with a clip on one leg that hooks it to the deck. The clip is bent.', 'seat', 'chair', at(1.14, 5.5, 90), sit({ aliases: ['mess chair', 'chair'], look: { fabric: '#3f5a6c', tone: 'metal' } })),
      ...[-2.3, -1.68, -1.06].map((u, i) => P(`locker_${i + 1}`, `the ${['first', 'second', 'third'][i]} crew locker`, ['A steel locker with a name on tape across the door, gone over twice in different pens.', 'A steel locker, dented at knee height. A pair of deck boots stands on top.', 'A steel locker with no name on it and a new padlock hanging open on the hasp.'][i], 'store', 'locker', on('back', u), { t: 'container', container: 15000, interactions: ['open'], aliases: ['locker', 'lockers', `${['first', 'second', 'third'][i]} locker`], look: { dims: [0.6, 0.48, 1.8] } })),
      P('counter', 'the mess counter', 'A short counter with a rack of mugs over it. Every mug is clean and every mug is stained.', 'surface', 'counter', on('back', 1.22), { interactions: ['lean', 'examine'], aliases: ['counter', 'mugs', 'mess counter'], look: { dims: [0.86, 0.48, 0.92] } }),
      P('kettle', 'the crew kettle', 'A dented steel kettle in a bracket, with a jar of instant beside it.', 'top', 'kettle', { on: 'furn_echelon_crew_counter', x: -0.2 }, { t: 'appliance', brew_tier: 'kettle', aliases: ['kettle', 'jar', 'instant'] }),
    ],
  },

  // ── the engine room, two decks high: the gallery round the well, and the machinery on the plates under it ──
  engine: {
    flags: { echelon_engines: true },
    ground: 'chequer', mood: { gain: 1.7, fill: 1.3, bounce: 1.2, air: 0.2 }, tone: { wall: '#8b959a', ceiling: '#a5adb0', floor: '#8a9296', trim: '#262b2e', accent: '#c9a227' },
    decor: {
      cores: [{ at: [0, CORE_V.engine], r: YACHT_CORE.r, cut: 'foot', kind: 'finned' }], lightfloor: null, fins: null,
      strips: [-3.85, 3.85].flatMap((u) => [2.4, 6.4].map((v) => ({ at: [u, v], along: 'v', len: 3 }))).concat([{ at: [0, 9.6], along: 'u', len: 3 }]),
      downlights: [[-1.6, 0.75, 0.6], [1.6, 0.75, 0.6], [-3.6, 9.9, 0.55], [3.6, 9.9, 0.55]],
    },
    text: 'The upper gallery of the engine room: a steel walkway round an open well, the engines down in it. A black cylinder ringed in cooling fins comes up the middle and powers everything aboard. A ladder goes DOWN to the plates and an escape trunk UP to the aft deck. The corridor is FORWARD (NORTH); the beach club, AFT (SOUTH).',
    was: {
      furn_echelon_main_engine: { name: 'The Power Plant', aliases: ['power plant', 'plant', 'cylinder', 'core', 'reactor', 'main engine', 'column'], description: 'A seamless black cylinder six metres tall, standing on the plates and coming up through the gallery. The cooling fins are warm. Four steam pipes come off it below, one to each turbine. It has no hatch, no gauges and no maker\'s plate.' },
      furn_jbox_zone_echelon_engine: { look: { arche: 'prop', form: 'switchgear', dims: [0.95, 0.4, 1.7], label: 'JUNCTION BOX' }, spot: on('right', 9.4) },
      furn_pgen_zone_echelon_engine: { description: 'A squat portable generator in a cage frame, with a cable to the junction box. It\'s here for the day both of the big ones are down. The tank is a third full.', look: { arche: 'prop', form: 'genset', dims: [1.05, 0.62, 0.95], label: 'PORTABLE' }, spot: on('back', 2.6) },
    },
  },
  plates: {
    flags: { echelon_engines: true },
    ground: 'chequer', mood: { gain: 1.8, fill: 1.35, bounce: 1.25, air: 0.25 }, tone: { wall: '#838d92', ceiling: '#a0a8ab', floor: '#7d868a', trim: '#262b2e', accent: '#c9a227' },
    decor: {
      cores: [{ at: [0, CORE_V.plates], r: YACHT_CORE.r, cut: 'top', kind: 'finned', taps: [[2.4, 5.46, 1.45], [-2.4, 5.46, 1.45], [0.15, 10.97, 1.3], [2.1, 10.97, 1.3]] }],
      strips: [-3.7, 3.7].flatMap((u) => [3, 6.2].map((v) => ({ at: [u, v], along: 'v', len: 2.6 }))).concat([{ at: [-1.6, 9.3], along: 'u', len: 2.4 }, { at: [1.9, 9.3], along: 'u', len: 2.4 }]),
      downlights: [[-1.2, 0.7, 0.55], [1.2, 0.7, 0.55]],
    },
    text: 'The bottom of the engine room, half a metre under the waterline. A turbine stands on each side of the black cylinder, and each turns a shaft that runs aft and out through the hull. The generators and the switchboard are against the forward bulkhead. Type ENGINE to see what\'s running. A ladder goes UP to the gallery.',
    pieces: [
      ...[['port', 1, 'port', 'The steam pipe to it is lagged in white, and there\'s a red wheel on the valve.'], ['stbd', -1, 'starboard', 'Somebody keeps it cleaner than the other one. The brass bands have been polished.']].flatMap(([m, s, n, tail]) => [
        P(`engine_${m}`, `the ${n} engine`, `A steam turbine as long as a car, bolted to a gearbox the size of a wardrobe. ${tail}`, 'prop', 'turbine', at(s * 2.4, 5.2, 0), { t: 'fixture', ship_engine: m, aliases: ['engine', `${n} engine`, 'turbine', `${n} turbine`, 'gearbox'], look: { dress: m } }),
        P(`shaft_${m}`, `the ${n} shaft`, `The ${n} propeller shaft, polished steel as thick as a thigh, running aft through its bearings and out of the hull. The white stripe is there so you can see it turn.`, 'prop', 'shaftline', at(s * 2.4, 1.87, 0), { t: 'fixture', aliases: ['shaft', `${n} shaft`, 'propeller shaft'], look: { dress: m } }),
      ]),
      P('gen_one', 'number one generator', 'A small turbine and an alternator on one steel bed. Either of the pair can carry the whole ship, so the other one\'s a spare.', 'prop', 'genset', on('back', 0.65), { t: 'fixture', ship_engine: 'one', aliases: ['generator', 'number one', 'number one generator', 'generator one', 'generator 1'], look: { dress: 'one' } }),
      P('gen_two', 'number two generator', 'The twin of number one. A tag on the panel says which of them was started last, in a very neat hand.', 'prop', 'genset', on('back', 2.6), { t: 'fixture', ship_engine: 'two', aliases: ['generator', 'number two', 'number two generator', 'generator two', 'generator 2', 'tag'], look: { dress: 'two' } }),
      P('switchboard', 'the switchboard', 'Four grey cabinets of breakers and gauges. It takes what the generators make and sends it round the ship. A rubber mat in front of it says 440 VOLTS.', 'prop', 'switchgear', on('back', -1.65), { t: 'fixture', aliases: ['switchboard', 'breakers', 'gauges', 'cabinets', 'mat'] }),
      P('pumps_bilge', 'the bilge pumps', 'Two green pumps on one manifold. They run by themselves when the water under the plates gets high enough, which is most days.', 'prop', 'pumpset', on('front', 0), { t: 'fixture', aliases: ['bilge pumps', 'pumps', 'pump', 'manifold'], look: { dress: 'sea', label: 'BILGE' } }),
      P('pumps_fire', 'the fire pumps', 'Two red pumps for the sprinklers and the deck hoses. The valves are wired open, with a lead seal on the wire.', 'prop', 'pumpset', at(3.2, 8.25, -90), { t: 'fixture', aliases: ['fire pumps', 'pumps', 'pump', 'valves', 'seal'], look: { dress: 'fire', label: 'FIRE' } }),
    ],
  },
  // ── the engine control room: the board under its window into the engine room ──
  control: {
    flags: { echelon_engines: true },
    text: 'The engine control room, to starboard on the lower deck. The control board stands along the aft wall under a long window onto the power plant and the gallery round it. Two smaller windows look out at the water. Type ENGINE to read the board. The engineering corridor is WEST.',
    mood: { gain: 1.5, fill: 1.4, bounce: 1.2, air: 0.1 }, cover: { wall: 'steel' }, ground: 'carpet', tone: { wall: '#aeb8bd', trim: '#3a4247', floor: '#6f7b83' },
    decor: { downlights: [[-1.9, 1.0, 0.7], [0, 1.0, 0.7], [1.9, 1.0, 0.7], [-1.9, 2.4, 0.6], [0, 2.4, 0.6], [1.9, 2.4, 0.6]], edgelight: { hex: '#ffd48a', k: 0.7 }, ceiling: { kind: 'panels', hex: '#dfe3e4', trim: '#d9a441', band: 0.25, drop: 0.1 } },
    pieces: [
      P('board', 'the engine control board', 'A grey steel board with three displays and four sets of keys, one for each engine and generator: START, STOP, TRIP and RESET. The TRIP keys are red, and worn less than you\'d hope.', 'surface', 'engineboard', on('right', 1.63), { t: 'fixture', kw: 1, aliases: ['board', 'control board', 'engine board', 'engine control board', 'panel', 'keys', 'displays'], look: { wear: 0.06 } }),
      P('desk', 'the watch desk', 'A grey steel desk under the windows with the engine log open on it. Each entry is a time, a temperature and a pair of initials.', 'surface', 'desk', on('front', 0), { interactions: ['examine', 'lean'], aliases: ['watch desk', 'desk', 'log', 'engine log'], look: { dims: [1.8, 0.6, 0.76], dress: 'ship' } }),
      P('chair', 'the watch chair', 'A high-backed chair on a rail, with a belt.', 'seat', 'office', at(0, 1.15, 0), sit({ aliases: ['watch chair', 'chair'], look: { fabric: '#22282c' } })),
      P('locker', 'the tool locker', 'A steel locker of spanners in foam cut to the shape of each one. Two of the shapes are empty.', 'store', 'locker', on('left', 1.6), { t: 'container', container: 25000, interactions: ['open'], aliases: ['tool locker', 'locker', 'spanners', 'tools'], look: { dims: [0.9, 0.5, 1.8] } }),
    ],
  },

  // ── the beach club: the tender on her cradle, boards and bottles, a bar, and the water ──
  beach: {
    mood: { gain: 2.1, fill: 1.5, bounce: 1.3, air: 0.15 },
    decor: {
      edgelight: { hex: '#7fe4ea', k: 1.2 }, downlights: [[2.75, 2.4, 0.6], [2.75, 4.2, 0.5], [2.75, 7.0, 0.55], [1.9, 7.0, 0.5], [-2.6, 5.6, 0.55], [-2.9, 8.6, 0.6], [0, 7.6, 0.45], [0, 4.6, 0.45], [-0.9, 1.4, 0.45]],
      rug: { at: [-2.55, 5.6], w: 2.9, d: 2.3, hex: '#c9bfa6' }, plants: [[3.95, 8.7, 1], [-0.95, 8.75, 0.9]],
    },
    text: 'The beach club, right aft and just over the waterline. The tender sits on her cradle to starboard with a bar behind her, and dive gear is racked along the back wall. The swim platform is past the glass, and you can SWIM from here. A stair goes UP to the aft deck. The engine room is FORWARD (NORTH).',
    pieces: [
      P('tender', 'the tender', 'A small black jet tender with grey tubes and a teak floor, strapped down on a launching cradle. There\'s sand in the footwell.', 'prop', 'tender', at(2.75, 2.75, 0), { aliases: ['tender', 'boat', 'dinghy', 'cradle'], look: { dims: [1.75, 3.9, 1.3] } }),
      P('lounger_1', 'a teak lounger', 'A teak lounger with a thick cream cushion, facing the water.', 'sofa', 'sunpad', at(-1.75, 1.35, 0), { interactions: ['lie', 'sit'], aliases: ['lounger', 'sunbed'], look: { dims: [1.0, 1.95, 0.6], fabric: CREAM } }),
      P('lounger_2', 'a teak lounger', 'A teak lounger with a thick cream cushion. The towel on it is damp.', 'sofa', 'sunpad', at(-0.35, 1.35, 0), { interactions: ['lie', 'sit'], aliases: ['lounger', 'sunbed', 'towel'], look: { dims: [1.0, 1.95, 0.6], fabric: CREAM } }),
      P('sofa', 'the beach sofa', 'A canvas sofa on a teak frame. The cushions unzip and everything washes.', 'sofa', 'sofa', at(-3.75, 5.6, 90), sit({ interactions: ['sit', 'lie'], aliases: ['sofa', 'couch', 'beach sofa'], look: { dims: [2.1, 0.92, 0.76], fabric: SAND, wood: TEAK } })),
      P('table', 'a slatted table', 'A low teak table. A deck of waterproof cards, a snorkel and a bottle of sunscreen.', 'table', 'coffee', at(-2.6, 5.6, 90), { aliases: ['table', 'snorkel', 'sunscreen', 'cards'], look: { dims: [1.2, 0.62, 0.42], wood: TEAK } }),
      P('chair', 'a canvas chair', 'A canvas armchair on a teak frame.', 'seat', 'armchair', at(-1.45, 5.6, -90), sit({ aliases: ['canvas chair', 'chair', 'armchair'], look: { fabric: SAND, wood: TEAK } })),
      P('bar', 'the beach bar', 'A teak bar with a pale stone top and a well of ice with the necks of five bottles sticking out of it.', 'surface', 'wetbar', at(2.4, 7.3, 0), { t: 'fixture', bar_counter: true, interactions: ['lean'], aliases: ['bar', 'beach bar', 'ice', 'bottles'], look: { dims: [2.4, 0.75, 1.1] } }),
      P('stools', 'the beach stools', 'Three stools in white canvas at the bar.', 'seat', 'stools', at(2.4, 6.5, 180), sit({ aliases: ['stools', 'stool'], look: { dims: [2.0, 0.45, 0.76], fabric: '#e8e4d8' } })),
      P('rack', 'the water rack', 'Two paddle boards strapped upright on a slatted rack, with four dive cylinders, two masks and a coil of yellow hose. The cylinders were filled this month.', 'prop', 'waterrack', on('back', -2.75), { aliases: ['rack', 'paddle boards', 'boards', 'cylinders', 'masks', 'fins', 'dive gear', 'water rack'], look: { dims: [2.5, 0.42, 2.35] } }),
      P('towels', 'the towel rail', 'A heated rail of thick white towels.', 'prop', 'towelrail', on('left', 6.25), { aliases: ['towel rail', 'towels', 'towel'], look: { dims: [0.7, 0.16, 1.05] } }),
    ],
  },

  // ── the open decks ──
  terrace: {
    text: 'The fore terrace, on the suite\'s roof and open to the sky, with the whole bow laid out below the rail. Two canvas sofas face each other across a long trough of fire. The main saloon is AFT (SOUTH).',
    pieces: [
      P('fire', 'the fire trough', 'A long bronze trough with a line of gas flame behind low glass. The wind lays it flat when she\'s moving.', 'fireplace', 'firetrough', at(0, 2.1, 90), { t: 'fixture', interactions: ['lean', 'examine'], aliases: ['fire', 'fire trough', 'trough'], look: { dims: [1.8, 0.55, 0.45] } }),
      P('sofa_port', 'the port deck sofa', 'A deep canvas sofa on a teak frame, lashed to a ring in the deck.', 'sofa', 'sofa', at(-1.95, 2.1, 90), sit({ interactions: ['sit', 'lie'], aliases: ['deck sofa', 'sofa', 'couch'], look: { dims: [2.2, 0.95, 0.74], fabric: SAND, wood: TEAK } })),
      P('sofa_starboard', 'the starboard deck sofa', 'A deep canvas sofa on a teak frame, lashed to a ring in the deck.', 'sofa', 'sofa', at(1.95, 2.1, -90), sit({ interactions: ['sit', 'lie'], aliases: ['deck sofa', 'sofa', 'couch'], look: { dims: [2.2, 0.95, 0.74], fabric: SAND, wood: TEAK } })),
    ],
  },
  foredeck: {
    pieces: [
      P('raft', 'the life raft', 'A white canister in a steel cradle, with a lanyard and a hydrostatic release. A tag says it holds twelve and was last inspected on time.', 'prop', 'liferaft', at(1.62, 7.3, -90), { t: 'fixture', aliases: ['life raft', 'raft', 'canister', 'tag', 'lanyard'], look: { dims: [1.3, 0.7, 0.78], label: 'Life Raft 12' } }),
      P('locker', 'the rope locker', 'A teak locker of mooring lines, coiled and dry. The lid is the best seat on the foredeck.', 'store', 'crate', at(-1.7, 7.3, 90), { t: 'container', container: 30000, interactions: ['open'], aliases: ['rope locker', 'locker', 'lines', 'rope'], look: { dims: [1.2, 0.55, 0.5], wood: TEAK } }),
    ],
  },
  sundeck: {
    decor: { plants: [[-3.2, 8.3, 0.9], [3.2, 8.3, 0.9]] },
    text: 'The top of the ship, open to the sky on the bridge roof. A raised jacuzzi glows turquoise in the middle of the teak, with loungers to port and a bar to starboard. A brass telescope stands at the forward rail. A companionway goes DOWN to the sky lounge. You can LOOK EAST or WEST across the water.',
    was: {
      furn_echelon_sundeck_jacuzzi: { description: 'A raised jacuzzi in a teak surround, its water lit turquoise from beneath and steaming. Wide enough for six, with a pale stone lip to perch on.', look: { arche: 'sofa', form: 'jacuzzi', dims: [2.3, 2.3, 0.62], wear: 0.02 }, spot: at(0, 4.4, 180) },
      furn_echelon_sundeck_loungers: { description: 'A long run of deep, cushioned sun loungers in cream canvas along the port rail. A folded stack of white towels waits at one end.', look: { arche: 'sofa', form: 'sunpad', dims: [3.4, 1.6, 0.6], wear: 0.02 }, spot: at(-2.65, 4.4, 90) },
      furn_echelon_sundeck_telescope: { look: { arche: 'small', form: 'telescope' }, spot: at(-1.3, 0.75, 0) },
    },
    pieces: [
      P('bar', 'the sun deck bar', 'A teak bar with a pale stone top, an ice well and a bowl of limes. The bottles are held in by their necks.', 'surface', 'wetbar', at(2.55, 4.4, -90), { t: 'fixture', bar_counter: true, interactions: ['lean'], aliases: ['bar', 'sun deck bar', 'limes', 'ice', 'bottles'], look: { dims: [2.6, 0.75, 1.1] } }),
      P('stools', 'the deck stools', 'Three stools in white canvas, on spikes that drop into holes in the teak.', 'seat', 'stools', at(1.78, 4.4, 90), sit({ aliases: ['deck stools', 'stools', 'stool'], look: { dims: [2.1, 0.42, 0.76], fabric: '#e8e4d8' } })),
      P('raft', 'the life raft', 'A white canister in a steel cradle, with a lanyard and a hydrostatic release. Somebody has left a cocktail umbrella in the lashing.', 'prop', 'liferaft', at(2.2, 0.9, 180), { t: 'fixture', aliases: ['life raft', 'raft', 'canister', 'umbrella', 'lanyard'], look: { dims: [1.3, 0.7, 0.78], label: 'Life Raft 12' } }),
    ],
  },
};

// ── content ──────────────────────────────────────────────────────────────────────────────────────────────
const read = (dir, f) => JSON.parse(fs.readFileSync(path.join(C, dir, f), 'utf8'));
const mine = (dir) => fs.readdirSync(path.join(C, dir)).filter((f) => f.includes('echelon') && f.endsWith('.json'));
const zones = new Map(mine('zones').map((f) => { const z = read('zones', f); return [z.id, z]; }));
const rows = new Map(mine('furniture').map((f) => { const r = read('furniture', f); return [r.id, r]; }));
const before = new Map([...zones, ...rows].map(([id, r]) => [id, canonicalJson(r)]));
const over = (a, b) => { const o = { ...(a || {}) }; for (const [k, v] of Object.entries(b || {})) if (v === null) delete o[k]; else o[k] = v; return o; };

if (!CHECK) for (const [key, R] of Object.entries(ROOMS)) {
  const z = zones.get(Z(key));
  if (!z) throw new Error(`no room ${Z(key)}`);
  const room = z.flags.room;
  if (R.decor) room.decor = over(room.decor, R.decor);
  if (R.tone) room.tone = over(room.tone, R.tone);
  if (CEILING[key]) { room.tone = { ...room.tone, ceiling: CEILING[key] }; if (room.decor?.ceiling) room.decor = { ...room.decor, ceiling: { ...room.decor.ceiling, hex: CEILING[key], kind: 'panels' } }; }
  if (WALLS[key] && room.decor?.walls) room.decor = { ...room.decor, walls: { ...room.decor.walls, hex: WALLS[key] } };
  if (FLOORS[key]) room.tone = { ...room.tone, floor: FLOORS[key] };
  if (R.ground) room.ground = R.ground;
  if (R.cover || CLOTH.has(key)) room.cover = { ...room.cover, ...(R.cover || { wall: 'cloth' }) };
  if (R.mood) room.mood = R.mood;
  if (R.text) z.description = R.text;
  if (R.flags) z.flags = { ...z.flags, ...R.flags };
  for (const [id, w] of Object.entries(R.was || {})) {
    const r = rows.get(id);
    if (!r) throw new Error(`no row ${id}`);
    if (w.description) r.description = w.description;
    if (w.name) r.name = w.name;
    if (w.aliases) r.flags = { ...r.flags, aliases: w.aliases };
    if (w.look) r.flags = { ...r.flags, look: w.look };
    if (w.spot && !r.flags.spot_staff) r.flags = { ...r.flags, spot: w.spot };
  }
  for (const p of R.pieces || []) {
    const id = `furn_echelon_${key}_${p.key}`, r = rows.get(id);
    const flags = r?.flags?.spot_staff ? { ...p.flags, spot: r.flags.spot, spot_staff: true } : p.flags;
    rows.set(id, { description: p.description, flags, hp: null, hp_max: null, id, light_type: null, lumen_output: null, name: p.name, object_type: p.t, power_draw_kw: p.kw, price: null, zone_id: z.id });
  }
}

if (!CHECK) for (const [id, z] of zones) { const o = OPEN_HOUSE[id.replace('zone_echelon_', '')]; if ((z.flags.open_house ?? null) !== (o ?? null)) z.flags = over(z.flags, { open_house: o ?? null }); }

// Her rooms are lit by her own generators, so with both down they're as dark as anybody's
if (!CHECK) for (const z of zones.values()) if (z.flags.always_lit) z.flags = { ...z.flags, needs_power: true };

// ── the check ────────────────────────────────────────────────────────────────────────────────────────────
const specOf = (z) => zoneSpecOf(zones, z, (i) => zones.get(i));
const ship = [...buildingGraph({ zones, maps: [read('maps', 'map_echelon.json')], specOf }).values()].find((b) => b.entry === Z('foyer'));
// (an en-suite is laid out with the room it's off, and the hidden boudoir isn't in the plan)
const APART = new Set([Z('suite_bath'), Z('suite_boudoir'), Z('exterior')]);
const plan = buildingLayout(ship, { zones, specOf }), bad = [], say = (z, s) => bad.push(`${z.replace('zone_echelon_', '')}: ${s}`);
for (const [id, z] of zones) if (z.flags.always_lit && !z.flags.needs_power) say(id, 'stays lit with no power aboard (needs_power)');
let laid = 0, reached = 0;
for (const [id, z] of zones) {
  const s = specOf(z);
  if (!s || APART.has(id)) continue;
  const here = [...rows.values()].filter((r) => r.zone_id === id && r.object_type !== 'light');
  const S = withDoorways(s, roomOpenings(ship, plan, id)), L = roomLayout(S, layRows(here, S, {}).pieces);
  for (const f of roomFaults(L.spec, L)) say(id, `${f.name || f.piece || ''} ${f.kind || f.why || JSON.stringify(f)}`);
  for (const r of here) {
    if (!r.flags?.look || !r.flags.spot) continue;
    const p = L.placed.find((q) => q.id === r.id), w = r.flags.spot;
    if (!p) { say(id, `${r.name} isn't in the room`); continue; }
    laid++;
    if (w.on) continue;
    const [du, dv] = w.at ? [p.u - w.at[0], p.v - w.at[1]] : w.wall === 'left' || w.wall === 'right' ? [0, p.v - w.along] : [p.u - w.along, 0];
    if (Math.hypot(du, dv) > 0.06 || (!r.flags.spot_staff && wayBlocked(S, { arche: p.arche, form: p.form, dims: r.flags.look.dims || [p.w, p.d, p.h] }, w))) {
      // in a way through, so the room moved it: say how far off it would have to go
      const slide = [], look = { arche: p.arche, form: p.form, dims: r.flags.look.dims || [p.w, p.d, p.h] };
      for (let o = 0.05; o <= 0.8 && slide.length < 2; o += 0.05) for (const s of [-1, 1]) for (const ax of w.at ? [0, 1] : [2]) { const t = ax === 2 ? { ...w, along: w.along + s * o } : { ...w, at: w.at.map((x, i) => x + (i === ax ? s * o : 0)) }; if (!wayBlocked(S, look, t)) slide.push(ax === 2 ? `along ${t.along.toFixed(2)}` : `at ${t.at.map((x) => x.toFixed(2))}`); }
      say(id, `${r.name} is in the way at ${JSON.stringify(w.at || w.along)}; clear at ${slide.join(' or ') || 'nowhere near'}`);
    }
  }
  // no two pieces in one place (a seat may tuck a little way under its table)
  const floor = L.placed.filter((p) => !p.on && !p.annex && !pieceHangs(p) && p.form !== 'rug'), seaty = (p) => ['seat', 'bench'].includes(p.arche);
  floor.forEach((p, i) => floor.slice(i + 1).forEach((q) => {
    const tuck = (seaty(p) && q.arche === 'table') || (seaty(q) && p.arche === 'table') ? 0.3 : 0.02;
    for (const a of pieceBoxes(p)) for (const g of pieceBoxes(q)) { const x = Math.min(a[1], g[1]) - Math.max(a[0], g[0]), y = Math.min(a[3], g[3]) - Math.max(a[2], g[2]); if (x > 0.02 && y > 0.02 && Math.min(x, y) > tuck) say(id, `${p.name} and ${q.name} are in the same place by ${Math.min(x, y).toFixed(2)} m`); }
  }));
  // from a doorway or the foot of a stair, everything you sit on or use
  const doors = doorwaysOf(S), way = doors[0] || null, c = way ? (way.a + way.b) / 2 : 0;
  const from = !way ? roomNearFree(L, 0, L.d - 0.6) : roomNearFree(L, ...(way.wall === 'front' ? [c, 0.5] : way.wall === 'back' ? [c, L.d - 0.5] : way.wall === 'left' ? [-L.w / 2 + 0.6, c] : [L.w / 2 - 0.6, c]));
  if (!from) { say(id, 'nowhere to stand by the way in'); continue; }
  for (const st of L.seats) { const to = seatApproach(L, st), ok = to && roomPath(L, from, to); if (!ok) say(id, `can't walk to a seat on ${L.placed.find((p) => p.id === st.piece)?.name}`); else reached++; }
  for (const st of L.stations) {
    const n = roomNearFree(L, st.u, st.v), ok = n && Math.hypot(n[0] - st.u, n[1] - st.v) < (st.reach || 1) && roomPath(L, from, n);
    if (!ok) say(id, `can't get to ${st.target}`); else reached++;
  }
}
for (const r of rows.values()) {
  const t = r.flags?.hoist_to;
  if (t && rows.get(t)?.flags?.hoist_to !== r.id) say(r.zone_id, `${r.name} has no other end`);
  if ((r.description || '').length > 300) say(r.zone_id, `${r.name}: ${r.description.length} characters`);
}
for (const [key, R] of Object.entries(ROOMS)) { const n = (R.text || '').split(/\s+/).filter(Boolean).length; if (n > 60) say(Z(key), `${n} words`); }

if (laid < 40) bad.push(`only ${laid} pieces were laid out, so nothing was checked`);
if (bad.length) { console.error(`echelon-dress: ${bad.length} fault(s)\n  ${bad.join('\n  ')}`); process.exit(1); }
console.log(`echelon-dress: ${laid} pieces stand where they were put, and all ${reached} seats and stations can be walked to`);
if (!DRY) {
  let n = 0;
  for (const [dir, m] of [['zones', zones], ['furniture', rows]]) for (const [id, r] of m) { const s = canonicalJson(r); if (s !== before.get(id)) { fs.writeFileSync(path.join(C, dir, `${id}.json`), s); n++; } }
  console.log(`echelon-dress: ${n} file(s) written`);
}
