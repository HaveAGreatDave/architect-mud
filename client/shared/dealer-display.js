// THE HOVER CAR DEALERSHIP'S DISPLAY: which car stands on which bay.
//
// One table for every place a dealership shows its cars: the GLASS arm (`vtol_dealer` in
// client/game/js/panels/glass/models/dealership.js: two turntables behind the glass and the car
// on the pylon) and the showroom in ROOM (`flags.room.display`, drawn by panels/room-display.js). The makers
// and their cars are docs/proposals/hover-cars.md; the building is docs/proposals/vtol-dealership.md.
//
// Nothing here is a price or a stock list. What a dealership sells is every `aircraft_types` row
// marked as a hover car, read on the server (plugins/flight/state.js `acquirableTypes`). This file
// is only what's drawn.
//
// ── TO PUT A FINISHED CAR ON ITS BAY ─────────────────────────────────────────────────────────
// Change that car's row in DEALER_CARS: its own `cls` and `metres`, a livery of its own, and drop
// `standIn`. One line. A bay whose car has `standIn` holds a Merlin in the maker's colour.

import { HOVER_EMBLEMS } from './hover-car-emblems.js';

// A livery is what `liveryPalette` (panels/aircraft3d.js) takes: the row's `exterior`.
export const DEALER_CARS = {
  merlin:  { cls: 'merlin', metres: 4.6, livery: { base: '#b2162a', trim: '#ece8e0', finish: 'gloss', pattern: 'factory', variant: 'rosso' } },
  wraith:  { cls: 'wraith', metres: 4.9, livery: { base: '#163e2c', trim: '#ece2cc', finish: 'gloss', pattern: 'factory', variant: 'racing' } },
  wolverine: { cls: 'wolverine', metres: 4.7, livery: { base: '#e25c16', trim: '#101012', finish: 'gloss', pattern: 'factory', variant: 'orange' } },
  hedgehog: { cls: 'hedgehog', metres: 3.0, livery: { base: '#5c623e', trim: '#4a5034', finish: 'satin', pattern: 'factory' } },
  hornet:   { cls: 'hornet', metres: 4.0, livery: { base: '#96d6ba', trim: '#f0ece0', finish: 'gloss', pattern: 'factory', variant: 'mint' } },
};

// Two bays by the front glass, one car and one bike, so the back of the floor is clear for the
// kiosk and the lift. `line` is the maker's light line (its cabin's, hover-cars.md), which is the
// colour of its badge and of the ring round its turntable. Both are Brakk's this season: the
// Wolverine and the Hedgehog, under one Brakk badge on the wall behind them (DEALER_FEATURE).
export const DEALER_BAYS = [
  { where: 'a', maker: 'Brakk', mark: 'B', line: [214, 232, 255], car: 'wolverine' },
  { where: 'b', maker: 'Brakk', mark: 'B', line: [214, 232, 255], car: 'hedgehog' },
];
// The car on the pylon outside: whichever the dealership is showing off.
export const DEALER_PYLON = 'wolverine';
// The maker the floor is given over to: its badge goes up large on the wall behind the bays, in the
// GLASS arm and in ROOM (the showroom's `decor.signs`), and its name under it.
export const DEALER_FEATURE = 'Brakk';
// Every maker the dealership sells, in the order the sign band shows their badges.
export const DEALER_MAKERS = ['Corvane', 'Castellan', 'Brakk', 'Vex'];

// THE SHOWROOM'S PLAN, in tile units (about 18 m), in the arm's own frame: +y is the street the door
// is on, +x the party wall. The arm builds its glass box from it, and scripts/content/vtol-dealership.mjs
// lays the room in ROOM out from the same numbers, so the turntables you see from the street are
// the plinths you walk round. `nose` is a unit vector, the way each car points.
export const DEALER_PLAN = {
  tileM: 18,
  x0: -0.40, x1: 0.40,           // the glazed side and the party wall's inner face
  yFront: 0.36, yBack: -0.20,    // the front glass and the core's face
  floor: 0.012, ceil: 0.290,
  doorX: 0.31, doorHalf: 0.045,
  tableR: 0.12,
  tables: {
    a: { at: [-0.255, 0.215], nose: [-0.50, 0.866] },
    b: { at: [0.020, 0.215], nose: [0.42, 0.908] },
  },
};

// ── THE MAKERS' EMBLEMS ─────────────────────────────────────────────────────────────────────
// All four are the cars' own (client/shared/hover-car-emblems.js, the drawing on each car's nose and
// wheel): Corvane's wings round a kite, Castellan's tower on a shield, Brakk's block B in a bolted
// octagon, Vex's V in a studded ring.
export const DEALER_EMBLEMS = {
  Corvane: HOVER_EMBLEMS.corvane,
  Castellan: HOVER_EMBLEMS.castellan,
  Brakk: HOVER_EMBLEMS.brakk,
  Vex: HOVER_EMBLEMS.vex,
};
export const dealerEmblem = (maker) => DEALER_EMBLEMS[maker] || [];

export const dealerBay = (where) => DEALER_BAYS.find((b) => b.where === where) || null;
export const dealerCar = (bay) => (bay && DEALER_CARS[bay.car]) || DEALER_CARS.merlin;
export const dealerPylonCar = () => DEALER_CARS[DEALER_PYLON] || DEALER_CARS.merlin;
// The makers whose bay still holds a stand-in, for the note in the doc and the gate.
export const dealerStandIns = () => DEALER_BAYS.filter((b) => dealerCar(b).standIn).map((b) => b.maker);
