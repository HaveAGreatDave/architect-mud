// TUNSTALL BUILDINGS: the plan of the four-storey block of cheap flats at 917,904 on Lever Lane, in the Yards. One
// table for the two things that have to agree: the GLASS arm that draws it (glass/models/yards.js `tunstall`) puts a
// window in every bay here, and the room generator (scripts/content/plan-rooms.mjs) gives each room a pane in the
// bays on its walls. A pane with no window in front of it is a hole in the wall from the street, so change a number
// here and re-run the generator, never one side alone:
//
//   node scripts/content/plan-rooms.mjs client/shared/tunstall-plan.js --replace
//
// In metres from the middle of the tile, x east and z north (client/shared/building-plan.js has the frame). The ids
// still say `restassured`, the building's name until 2026-12-08: a rename keeps its rooms' ids.
//
// ⚠ ONE MASS, 7.46 m EACH WAY. GLASS never draws a box past 0.44 tiles (7.86 m, windshield.js segFit), and until
// 2026-12-08 the plan had a 8.55 m ground storey off the old apartment arm's podium, which GLASS had cut back to 7.86:
// the lobby and both ground flats stood 0.4 m out through the front, and their panes opened holes in a blank wall.
//
// No imports: the plan, the generator and the browser all load this.

export const TUNSTALL_STOREY = 3.44;   // a storey, metres: four make the block's 13.76
export const TUNSTALL_HALF = 7.46;     // the walls' half-width, metres, every storey

// The bays on the street face's ground storey, as [a, b] north of the middle: the rhythm above it (1.7 m pitch,
// 0.9 m windows), less the two either side of the door, which stands between them at 0.
const GROUND_FRONT = [[-6.4, -5.5], [-4.7, -3.8], [-3, -2.1], [2.1, 3], [3.8, 4.7], [5.5, 6.4]];
const SASH = { kind: 'sash', y0: 0.9, y1: 2.3 };

export const PLAN = Object.freeze({
  note: 'Tunstall Buildings, a block of bedsits with a bathroom to a landing. Drawn by the `tunstall` arm (glass/models/yards.js) from this table.',
  slug: 'restassured',
  facade: 'zone_district_900_905',
  tile: [917, 904],
  building_type: 'residential',
  layout: 'rooming',
  storey_h: TUNSTALL_STOREY,
  masses: [{ rect: [-TUNSTALL_HALF, TUNSTALL_HALF, -TUNSTALL_HALF, TUNSTALL_HALF], storeys: [0, 4] }],
  door: { side: 'east', at: 0 },
  bays: [
    ...GROUND_FRONT.map((at) => ({ side: 'east', storeys: [0, 1], at, ...SASH })),
    { side: 'east', storeys: [1, 4], pitch: 1.7, w: 0.9, ...SASH },
    { side: 'west', storeys: [0, 4], pitch: 1.7, w: 0.9, ...SASH },
    { side: 'north', storeys: [0, 4], pitch: 1.7, w: 0.9, ...SASH },
    { side: 'south', storeys: [0, 4], pitch: 1.7, w: 0.9, ...SASH },
  ],
  shared: [],
  roof: {},
  ids: { lobby: 'hall', u1_3: 'room_a', u1_4: 'room_b' },
  bracket: 'poor',
  finish: 'worn',
});
export default PLAN;
