// THE HOVER CARS: the class the Corvane Merlin started (docs/proposals/hover-cars.md).
//
// A hover car is a two-seat mini VTOL built like a car: four ducted fans where the wheels would be,
// a pusher in the tail, three feet with mag-lock pucks, and HOVER, LOCK, BOOST and PIT on the wheel
// (client/game/js/panels/merlin-modes.js). Its class is its id, and so is its craft type.
//
// This is the one list of them. Code that used to ask "is this the Merlin" asks `isHoverCar(cls)`,
// and reads what differs from car to car off the row: which flight-model rows it flies and drives on,
// where its pusher's nozzle is for the boost flame, how long it is. A new car is a row here plus its
// own files (cabin-<id>.js, interior-<id>.js, mesh_<id>.json, ac_<id>.json).
//
// Pure data: no imports, so the server, the gates and the browser all read it.
//
//   air, road   the heli row and the road row in flight-model.js TYPES
//   lengthM     nose to tail, metres
//   nozzle      the pusher's mouth in model units [f, g, h], and `bore` its radius: the boost flame
//   washM       the four fans' footprint over water, metres
//   acc, rgb    the 2-D panel's accent: the maker's light line
//   doors       what the DOORS button says they are
//   fanGlow     the light under a car whose fans are inside its wings, till the owner picks an underglow
//   tiles       tiles a model unit is drawn at as a contact: the mesh's own classFacts.contactSize
//   inside      for somebody seen getting in (actor-rides.js), metres at true size: your eye ahead of the car's middle
//               and out from it; then over the ground the tub's floor, your eye, the top edge of the open doorway
//               (`rail`, and how far out from the middle it is) and the roof's lining over the middle (`top`); and
//               `hold`, where a hand takes the front of the doorway, out from the middle, up, and ahead of your eye.
//               From cabin-<id>.js and the mesh; scripts/shapes/ride-seats.mjs holds them to those
export const HOVER_CARS = {
  merlin: { id: 'merlin', name: 'Merlin', maker: 'corvane', air: 'merlin', road: 'merlin_road', lengthM: 4.6,
    nozzle: [-0.835, 0, 0.035], bore: 0.05, washM: 5, acc: '#a896ff', rgb: [168, 150, 255], doors: 'gull wing',
    tiles: 0.13, inside: { f: -0.11, g: 0.27, floor: 0.51, eye: 1.31, rail: 1.38, railG: 0.46, top: 1.47, hold: [0.46, 1.26, 0.5] } },
  regent: { id: 'regent', name: 'Regent', maker: 'castellan', air: 'regent', road: 'regent_road', lengthM: 4.9,
    nozzle: [-0.895, 0, 0.006], bore: 0.034, washM: 5, acc: '#54e2d0', rgb: [84, 226, 208], doors: 'front-hinged', fanGlow: [84, 226, 208],
    tiles: 0.13, inside: { f: -0.67, g: 0.28, floor: 0.48, eye: 1.21, rail: 1.38, railG: 0.41, top: 1.41, hold: [0.63, 1.12, 0.5] } },
  wolverine: { id: 'wolverine', name: 'Wolverine', maker: 'brakk', air: 'wolverine', road: 'wolverine_road', lengthM: 4.7,
    nozzle: [-0.855, 0, 0.035], bore: 0.055, washM: 5.6, acc: '#d6e8ff', rgb: [214, 232, 255], doors: 'scissor',
    tiles: 0.13, inside: { f: -0.61, g: 0.31, floor: 0.51, eye: 1.31, rail: 1.41, railG: 0.47, top: 1.43, hold: [0.66, 1.22, 0.5] } },
  hornet: { id: 'hornet', name: 'Hornet', maker: 'vex', air: 'hornet', road: 'hornet_road', lengthM: 4,
    nozzle: [-0.735, 0, -0.005], bore: 0.042, washM: 4.4, acc: '#ff6ed6', rgb: [255, 110, 214], doors: 'coach',
    tiles: 0.13, inside: { f: -0.06, g: 0.29, floor: 0.46, eye: 1.48, rail: 1.4, railG: 0.61, top: 1.68, hold: [0.61, 1.34, 0.5] } },
};

// Metres a model unit stands for, on every hover craft (their lengthM over their mesh's own length).
export const HOVER_UNIT_M = 2.78;
export const HOVER_CAR_IDS = Object.keys(HOVER_CARS);
export const isHoverCar = (cls) => Object.prototype.hasOwnProperty.call(HOVER_CARS, cls);
