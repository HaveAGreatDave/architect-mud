// How tall and how wide a Coldwater building is — the SSOT for building mass.
//
// This used to live inside windshield.js, which was fine while the flight sim was
// the only thing that drew a building. It isn't any more: the cold open's closing
// flythrough (client/game/js/panels/intro-cinematic.js) renders the SAME skyline
// as a wireframe, and a first-login path must not import the ~8000-line flight
// renderer to find out how many storeys a hotel has. So the numbers moved here —
// a file with no side effects, whose one import (the Coliseum's plan) has none of its own — and both
// renderers read them.
//
// Change a floor count here and BOTH the flight sim's solid tower and the cold
// open's wireframe of it change together, which is the entire point. Note that
// the flight sim's collision sweep (cockpit.js) keys off the same values via
// buildingHeightZ, so raising a type's floors raises what you can fly into.

import { parkTiles } from './coliseum-plan.js';
import { worksTiles } from './works-plan.js';

// Floors by building type, when the tile carries no authored `flags.floors`.
// Nudged UP for the low-rise commercial/civic types: a 1-storey pancake in a
// dense ~50-year-future city reads wrong, so a corner shop is small-mixed-use, a
// soundstage a tall clear-span volume, a bar/club a couple of storeys.
//
// ⚠ A FORECOURT IS ONE STOREY, AND LEAVING IT OUT OF THIS TABLE IS WHAT MADE IT ENORMOUS.
// `fuel_yard` had no row, so it fell to `default: 4` and every fraction inside its model arm — the
// canopy clearance, the dispensers, the tank, the price pylon — was measured against a FOUR-STOREY
// building. The pumps came out about the height of a house and the canopy sat two storeys up, which
// is the "gas pumps are massive" report. Nothing was wrong with the model's proportions; the number
// they were proportional to was. A type whose whole mass is a roof over a truck belongs here
// explicitly, and the arm now spends multiples of `h` above 1.0 where it means to (a canopy is
// taller than a storey, a price pylon much taller) rather than fractions of a number four times
// too big.
export const TYPE_FLOORS = {
  corporate_office: 22, hotel: 6, apartment: 8, residential: 4, shop: 3, diner: 2,
  bar: 2, club: 3, studio: 4, police: 4, clinic: 4, power: 5, hangar: 1, control_tower: 10, arrivals: 4, departures: 4,
  // ⚠ CIVIC WAS 6, AND THE ⚠ ABOVE IS EXACTLY WHY THAT MATTERED. Seven of the eight buildings that
  // carry building_type 'civic' are in Terminus and the Thornwarren — a nursery, an assembly hall,
  // two checkpoints, a song house, a lookout and a birthing room — and every fraction inside their
  // model arms was being measured against a SIX-STOREY building.
  // The EIGHTH is Coldwater's own Paper Tomb, which this row would also have moved. It carries an
  // authored flags.floors instead, so it no longer depends on this default either way.
  civic: 2,
  // The three walls. `ruins` had no row, so 148 tiles of rampart, thorn and dam were four storeys
  // tall — which is the same failure the forecourt hit, on a bigger footprint.
  ruins: 2,
  // The other types that exist ONLY outside Coldwater and had no row, so every one of them was
  // being drawn against a four-storey number: a water store, a flywheel house, a vat room, a
  // cupola and a kiln. Checked before setting — no Coldwater building carries any of these.
  infra: 2, dynamo: 2, clone: 3, foundry: 3, industrial: 3,
  gun_shop: 2, casino: 3, fence: 2, chem_supply: 3, fuel_yard: 1, default: 4,
  // The Overspill's shacks are one room high; the arm's fractions are of two storeys, which makes
  // a hut about one. The Stack is three shacks high and says so with `flags.floors: 3` on its tile.
  shack: 2,
  // The Basin Jetty. A deck and a yard are both ONE storey of nothing — every fraction in their
  // arms is measured against this, and the forecourt ⚠ above is what happens when they are not.
  // The beacon is authored tall on purpose: it is the only built thing north of the shoreline and
  // it has to be the thing you steer by from the water, the road and the air.
  pier: 1, harbour_yard: 1, lighthouse: 12,
  // The Codfather's fish works, brick under two storeys of tin, and Batter Days on its front, a
  // chip shop with two floors of flats over it. Both tiles also author their own `flags.floors`.
  fish_works: 3, chip_shop: 3,
  // Grounds for Concern and its car park: one storey, and one storey of nothing. So is a plot to let.
  coffee_shop: 1, car_park: 1, staff_lot: 1, vacant_plot: 1, vtol_bridge: 1,
  // A hover car dealership: one tall showroom floor under its roof pad.
  vtol_dealer: 2, vtol_salon: 2, vtol_salon_wing: 1, vtol_coachhouse: 2,
  // A compact harbour crane stands about seven storeys to the slew house, which is what every
  // fraction in its arm — the boom height, the counterweight, the hook travel — is measured against.
  quay_crane: 7,
  // Fairweather Marina. A pontoon is ONE storey of nothing, exactly as the pier deck is, and every
  // fraction in its arm is measured against that — the floats and the deck together come to less
  // than a tenth of it, which is what "freeboard you could step over" means in these units.
  // A boathouse is 2, matching what the Conservatory's own tile authors: it is a single-volume
  // hall, but a hall with a gantry over a hull in it and a mezzanine at gantry height is two
  // storeys TALL even though it has one floor in it, and the arm's barrel roof is measured
  // against that. Both of these are the fallback for a tile carrying no `flags.floors` (see the
  // note at the top) — the Conservatory declares its own, so this row only decides the height of
  // the next one somebody drops without thinking about it.
  pontoon: 1, boathouse: 2, fuel_dock: 1,
  // Ring Fenced and the Eastern Marina. Each is one floor two storeys tall: a shed built round a mast or
  // a hull, and the barrel, the old door glass and the eaves are all measured against that. A
  // landing stage is the pontoon's one storey of nothing.
  gym: 2, boatshed: 2, landing_stage: 1,
  // A breakwater is a mound with a cap on it: one storey of nothing, like the pier deck.
  breakwater: 1, breakwater_knuckle: 1, breakwater_head_red: 1, breakwater_head_green: 1,
  // Golden Goose Gardens. The hall is five storeys to the crown of its vault and the stands either side of
  // it two; the arms draw to fixed heights so the six tiles meet, and these are what the collision
  // sweep and the skyline read. Every tile also authors its own `flags.floors`.
  ice_rink: 5, ice_rink_hall: 5, ice_rink_stand_w: 2, ice_rink_stand_e: 2, ice_rink_plant_w: 2, ice_rink_plant_e: 2,
  // The Charles B. Hughson Coliseum, 121 tiles at true size, one park (glass/models/coliseum.js): the
  // corners to the tops of their light towers, the rim to the cornice, the rest to the roof's crown
  // (coliseum-plan.js tileFloors). The arm draws to fixed heights so the tiles meet; these are what
  // collision and the skyline read.
  ...Object.fromEntries(parkTiles().map((t) => [t.type, t.floors])),
  // The Works behind the Gardens (glass/models/the-works.js, works-plan.js): fixed heights, so these
  // are what collision and the skyline read.
  ...Object.fromEntries(worksTiles().map((t) => [t.type, t.floors])),
  box_office: 1, frank_stand: 1, peanut_roaster: 1, sports_bar: 2, souvenir_shop: 1,   // the trades round the Coliseum (glass/models/parkside.js)
  palais_bowl_w: 1, palais_bowl: 1, palais_bowl_e: 1,   // the Palais Bowl's tiers; only the canopy stands up
};

// World-z height of one storey, in tile units. Vertically stretched (taller
// storeys) so buildings stand up off the deck instead of reading flat — not more
// floors, just taller ones.
export const FLOOR_Z = 0.028;

// Building footprint half-width in tile units — a building fills most of its own
// tile, with a real setback (a sidewalk) so it doesn't touch its neighbour or
// spill onto the road on the next tile.
export const BUILDING_FOOT = 0.38;

// The one floor-count rule. `flr` is the authored `flags.floors` override.
export function floorsFor(type, flr) {
  if (flr > 0) return flr;
  return TYPE_FLOORS[type] || TYPE_FLOORS.default;
}

// How a building is drawn from its floors: the footprint half-width (`fh`) and the storey stack's
// height (`h`) a model arm takes, in tile units, each with the tile's own jitter so no two are
// alike. The flight sim passes its live tuning sliders (RENDER_TUNE in windshield.js, whose
// defaults are these); anything else that draws a building at the sim's size (the broadcast's
// city, gl/cityscape.js) takes the defaults, so a tower stands as tall on TV as from a cockpit.
export const BUILDING_TUNE = Object.freeze({
  bldgH: 1.40,        // building height scale
  bldgStretch: 5.0,   // extra vertical stretch on top of bldgH: taller storeys, not more of them
  bldgFoot: 1.0,      // footprint scale: 1.0 fills most of the tile
});
// The Curtain's height in world-z (tiles), in the flight sim and round the broadcast's park alike.
export const CURTAIN_H = 0.9;

// The deterministic 0..1 scatter the sim keys its per-tile jitter on.
export const tileFrac = (n) => { const x = Math.sin((n + 1) * 12.9898) * 43758.5453; return x - Math.floor(x); };
// A tile's seed for that jitter, from its map coordinates.
export const tileSeed = (x, y) => (x + 512) * 73 + (y + 512) * 149;
export function buildingScale(floors, seed = 0, tune = BUILDING_TUNE) {
  return {
    fh: (BUILDING_FOOT + tileFrac(seed + 2) * 0.06) * (tune.bldgFoot || 1),
    h: Math.max(1, floors) * FLOOR_Z * (0.9 + tileFrac(seed) * 0.2) * tune.bldgH * (tune.bldgStretch || 1),
  };
}
