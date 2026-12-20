// THE CORVANE SWIFT'S SEAT: a rider on Corvane's sport bike, as geometry.
//
// Built as the Hedgehog's is (interior-hedgehog.js bikeSeatProfile): no cabin, the bike drawn whole
// from the seat (cockpit.js, seatModel 'body', slid by its row's seatSlide in hover-bikes.js), and the
// rider's arms in its mesh on the grips (swift.mjs riderArms). The Swift's mesh has its own dash pod
// behind the screen (swift.mjs 'dash pod'), so this draws only the readings, on that pod's screen, in
// Corvane's violet (the Merlin's light line, hover-cars.md).
//
// Pure: no clock, no camera, no DOM. `live` arrives as an argument.
import { bikeSeatProfile } from './interior-hedgehog.js';

// Metres about the eye: +x right, +y forward, +z up. The dash pod's screen (swift.mjs: f 0.2315..0.2375,
// h 0.18..0.206, 0.068 units wide at 2.78 m a unit), a hair toward the rider so it draws over the mesh's
// own LCD face. `lean` is that face's tilt back from upright.
// The screen (swift.mjs 'dash pod': f 0.2305..0.2395, h 0.175..0.215, 0.068 units wide at 2.78 m a unit) from
// the eye the row puts over the tank (hover-bikes.js seatSlide 0.02, seatEye 0.09), fitted in the Modelshop's
// seat shot. Its lettering is 1.25 times the Hedgehog's for the screen's size, since it's further away.
const POD = { y: 0.71, z: -0.66, hw: 0.094, hh: 0.055, lean: 0.42, text: 1.25 };
const EYE_M = 1.8;   // eye over the ground at rest: a lower saddle and a tucked rider (hover-bikes.js seatEye)
const CORVANE = [168, 150, 255];

// The keys (START, HOVER, BOOST: interior-hedgehog.js keyConsole) moulded into the tank ahead of the filler
// cap (swift.mjs 'tank cap' at f 0.13; the tank top at f 0.15..0.18 is h 0.198..0.182), its face nearly level.
const KEYS = { y: 0.5, z: -0.68, w: 0.15, up: 0.1, depth: 0.025, skin: 'corvane' };
export const swiftProfile = () => bikeSeatProfile({ label: 'Corvane Swift', pod: POD, eyeM: EYE_M, ink: CORVANE, box: false, keys: KEYS });
