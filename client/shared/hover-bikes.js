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
//   nozzle      null: a bike has no pusher, so no boost flame
//   washM       the discs' footprint over water, metres
//   acc, rgb    the 2-D panel's accent: the maker's light line
//   doors       null: there are none
//   rider       where the rider sits, in the mesh's units: the saddle's station `f` and the top of its
//               cushion `top`, and the mesh's metres per unit. The chase view seats the boats' driver
//               figure there (glass/rod-rig.js), so a bike from outside has somebody on it.
//   grips       the middle of the right grip in the same units (the left mirrors it), where that figure's
//               hands close: hoverbike-lib.mjs riderArms' fist, off the concept's BARS
//               (f - back * 1.12, half * 1.06, h + rise + 0.011). Change BARS, change this.
import { HOVER_CARS } from './hover-cars.js';

export const HOVER_BIKES = {
  hedgehog: { id: 'hedgehog', name: 'Hedgehog', maker: 'brakk', air: 'hedgehog', road: 'hedgehog_road', lengthM: 3.0,
    nozzle: null, bore: 0, washM: 3.2, acc: '#d6e8ff', rgb: [214, 232, 255], doors: null, bike: true,
    rider: { f: -0.13, top: 0.12, mPerUnit: 2.78, grips: { f: 0.064, g: 0.18, h: 0.281 } } },
};

export const HOVER_BIKE_IDS = Object.keys(HOVER_BIKES);
// The rider's seat as the boats' rig reads a hull (boat-house.js boatGeom): the helm and the thwart's top.
export function bikeRiderGeom(cls) {
  const r = hoverBike(cls)?.rider;
  return r ? { helm: { f: r.f, g: 0, z: r.top, mPerUnit: r.mPerUnit }, thwartTop: () => r.top, grips: r.grips || null } : null;
}
export const isHoverBike = (cls) => Object.prototype.hasOwnProperty.call(HOVER_BIKES, cls);
export const hoverBike = (cls) => (isHoverBike(cls) ? HOVER_BIKES[cls] : null);

// Either class: what the bikes share with the cars.
export const isHoverCraft = (cls) => isHoverBike(cls) || Object.prototype.hasOwnProperty.call(HOVER_CARS, cls);
export const hoverCraft = (cls) => hoverBike(cls) || (Object.prototype.hasOwnProperty.call(HOVER_CARS, cls) ? HOVER_CARS[cls] : null);
