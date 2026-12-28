// THE HOVER BIKES: one rider on two repulsor discs (docs/proposals/hover-bikes.md).
//
// A hover bike flies on the hover cars' machinery: the same keys, and HOVER, LOCK, BOOST and PIT
// (client/game/js/panels/merlin-modes.js) on its own pair of flight rows. What it hasn't got is the
// cars' cabin: no doors, no yaw jets, no pusher. Its class is its id, and so is its craft type.
//
// Code that should treat a bike as a car does asks `isHoverCraft(cls)` and reads the row with
// `hoverCraft(cls)`; code about the cars' doors, jets, pusher or cabin keeps asking `isHoverCar`.
// A new bike is a row here plus its own files (mesh_<id>.json, ac_<id>.json).
//
// Pure data: no imports but the cars' list, so the server, the gates and the browser all read it.
//
//   air, road   the heli row and the road row in flight-model.js TYPES
//   lengthM     nose to tail, metres
//   nozzle      null: a bike has no pusher
//   nozzles     where a bike with a thruster pack throws its boost flame (windshield.js drawMerlinBoost):
//               each mouth [f, g, h] in the mesh's units and its `bore`, off the concept's BARRELS and
//               NOZ.f1. `blur` puts the heat blur behind that one. Unset: no flame, as the Hedgehog.
//   boostLook   how hard the boost shows: `flame` scales the flame's length and width, `fov` is the
//               seat's field at full boost (under 1 widens it, cockpit.js), `shake` a rumble in pixels.
//   washM       the discs' footprint over water, metres
//   acc, rgb    the 2-D panel's accent: the maker's light line
//   doors       null: there are none
//   rider       where the rider sits, in the mesh's units: the saddle's station `f` and the top of its
//               cushion `top`, and the mesh's metres per unit. The chase view seats the boats' driver
//               figure there (glass/rod-rig.js), so a bike from outside has somebody on it.
//   grips       the middle of the right grip in the same units (the left mirrors it), where that figure's
//               hands close: hoverbike-lib.mjs riderArms' fist, off the concept's BARS
//               (f - back * 1.12, half * 1.06, h + rise + 0.011). Change BARS, change this.
//   pegs        the middle of the right footpeg's tread (the left mirrors it): the concept's PEGS. The rider's
//               feet go there (glass/rod-rig.js bikeRidePose). Change PEGS, change this.
//   tail        the highest the bodywork gets half a metre to a metre behind the rider, over the saddle: what the
//               foot has to clear, getting on (panels/actor-rides.js; scripts/shapes/ride-seats.mjs measures it).
//   seatSlide   how far forward the bike is slid under the eye in the seat, in the mesh's units: about the
//               saddle's station, so the eye is over the saddle (cockpit.js). The rider figure slides with it.
//   seatEye     the eye over the ground in the seat, in tiles (cockpit.js); unset is the Hedgehog's 0.11.
//               Both put the eye in the rider's head (glass/rod-rig.js draws you there, cut at the neck): the
//               two bikes' were measured off the figure's head on 2026-12-18. Move the grips or pegs, measure again.
import { HOVER_CARS, HOVER_UNIT_M } from './hover-cars.js';
import { TILE_M } from './world-scale.js';

export const HOVER_BIKES = {
  hedgehog: { id: 'hedgehog', name: 'Hedgehog', maker: 'brakk', air: 'hedgehog', road: 'hedgehog_road', lengthM: 3.0,
    nozzle: null, bore: 0, washM: 3.2, acc: '#d6e8ff', rgb: [214, 232, 255], doors: null, bike: true,
    tiles: 0.13, rider: { f: -0.13, top: 0.12, feet: 0.205, mPerUnit: 2.78, grips: { f: 0.064, g: 0.18, h: 0.281 }, pegs: { f: -0.03, g: 0.175, h: -0.03 }, tail: 0.076 }, seatSlide: 0.01, seatEye: 0.087 },
  // Corvane's sport bike: a lower saddle, the bars forward and low, the rearsets high (swift.mjs BARS, PEGS).
  swift: { id: 'swift', name: 'Swift', maker: 'corvane', air: 'swift', road: 'swift_road', lengthM: 2.7,
    nozzle: null, bore: 0, washM: 2.8, acc: '#a896ff', rgb: [168, 150, 255], doors: null, bike: true,
    tiles: 0.12, rider: { f: -0.12, top: 0.126, feet: 0.209, mPerUnit: 2.78, grips: { f: 0.176, g: 0.12, h: 0.179 }, pegs: { f: -0.13, g: 0.125, h: -0.035 }, tail: 0.061 }, seatSlide: -0.02, seatEye: 0.08,
    // The tail pack's four nozzles (swift.mjs BARRELS, NOZ.f1), the upper pair carrying the heat blur.
    nozzles: [
      { at: [-0.458, 0.1, -0.035], bore: 0.036, blur: true }, { at: [-0.458, -0.1, -0.035], bore: 0.036, blur: true },
      { at: [-0.458, 0.098, -0.125], bore: 0.029 }, { at: [-0.458, -0.098, -0.125], bore: 0.029 },
    ],
    boostLook: { flame: 2.6, fov: 0.8, shake: 2.2 } },
  // Castellan's tourer: upright on a sprung saddle, swept bars, the pegs forward (courser.mjs GRIP, PEG).
  courser: { id: 'courser', name: 'Courser', maker: 'castellan', air: 'courser', road: 'courser_road', lengthM: 2.9,
    nozzle: null, bore: 0, washM: 3.0, acc: '#54e2d0', rgb: [84, 226, 208], doors: null, bike: true,
    tiles: 0.12, rider: { f: -0.082, top: 0.086, feet: 0.21, mPerUnit: 2.78, grips: { f: 0.145, g: 0.114, h: 0.178 }, pegs: { f: 0.011, g: 0.098, h: -0.077 }, tail: -0.04 }, seatSlide: -0.031, seatEye: 0.076,
    // A short flame out of each fishtail (courser.mjs pipes).
    nozzles: [{ at: [-0.446, 0.085, -0.145], bore: 0.018, blur: true }, { at: [-0.446, -0.085, -0.145], bore: 0.018, blur: true }],
    boostLook: { flame: 0.8, fov: 0.92, shake: 0.8 } },
};

// The rider's seat as the boats' rig reads a hull (boat-house.js boatGeom): the helm and the thwart's top.
export function bikeRiderGeom(cls) {
  const r = hoverBike(cls)?.rider;
  return r ? { helm: { f: r.f, g: 0, z: r.top, mPerUnit: r.mPerUnit }, thwartTop: () => r.top, grips: r.grips || null, pegs: r.pegs || null } : null;
}
export const isHoverBike = (cls) => Object.prototype.hasOwnProperty.call(HOVER_BIKES, cls);
export const hoverBike = (cls) => (isHoverBike(cls) ? HOVER_BIKES[cls] : null);

// Either class: what the bikes share with the cars.
export const isHoverCraft = (cls) => isHoverBike(cls) || Object.prototype.hasOwnProperty.call(HOVER_CARS, cls);
export const hoverCraft = (cls) => hoverBike(cls) || (Object.prototype.hasOwnProperty.call(HOVER_CARS, cls) ? HOVER_CARS[cls] : null);
// A craft in the air is drawn a sixth to a quarter under its size. From the pavement, with somebody stood beside it to
// compare, it's drawn at the size it's stated to be (world-feed.js `trueSize`), as a rig is from the road.
export const hoverStreetMul = (cls) => { const c = hoverCraft(cls); return c?.tiles ? HOVER_UNIT_M / (c.tiles * TILE_M) : 1; };
