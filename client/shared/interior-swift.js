// THE CORVANE SWIFT'S SEAT: a rider on Corvane's sport bike, as geometry.
//
// Built as the Hedgehog's is (interior-hedgehog.js bikeSeatProfile): no cabin, the bike drawn whole
// from the seat (cockpit.js, seatModel 'body', slid by its row's seatSlide in hover-bikes.js), and the
// rider's arms in its mesh on the grips (swift.mjs riderArms). The Swift's mesh has its own dash pod
// behind the screen (swift.mjs 'dash pod'), so this lays the display on the face of it, in Corvane's
// violet (the Merlin's light line, hover-cars.md).
//
// Pure: no clock, no camera, no DOM. `live` arrives as an argument.
import { bikeSeatProfile } from './interior-hedgehog.js';

// Metres about the eye: +x right, +y forward, +z up. A unit of the Swift's mesh is 2.6 m here (interior-hedgehog.js
// says why), and with hover-bikes.js seatSlide -0.02 and seatEye 0.08:  y = (f - 0.02) * 2.6,  z = h * 2.6 - 0.915.
// So the rider's side of the mesh's dash pod (f 0.232, h 0.17..0.22) is at y 0.551, z -0.47..-0.34, and this display
// stands on it, its face tipped up at the rider. ⚠ Move the eye and both of these move with it: they were still
// where an older eye had put them, and the keys had sunk into the tank and out of the picture.
const POD = { y: 0.535, z: -0.368, hw: 0.128, hh: 0.05, lean: 0.5, skin: 'corvane' };
const EYE_M = 1.8;   // eye over the ground at rest: a lower saddle and a tucked rider (hover-bikes.js seatEye)
const CORVANE = [168, 150, 255];

// The keys (START, HOVER, BOOST: interior-hedgehog.js keyConsole) on a console over the top clamp (h 0.176, f 0.185
// to 0.235), between the display and the tank, whose front edge is where the console's own back edge slopes down to.
const KEYS = { y: 0.447, z: -0.441, w: 0.122, up: 0.42, depth: 0.018, skin: 'corvane' };
export const swiftProfile = () => bikeSeatProfile({ label: 'Corvane Swift', pod: POD, eyeM: EYE_M, ink: CORVANE, box: false, keys: KEYS });
