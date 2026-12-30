// THE CASTELLAN REGENT'S BODY, GLASS AND DOORS, STATED ONCE.
//
// Two things are built off this: the exterior (scripts/shapes/concepts/regent.mjs writes
// mesh_regent.json from it) and the cockpit (interior-regent.js derives the room from it), as the
// Merlin's are built off cabin-merlin.js. The arithmetic is cabin-hovercar.js.
//
// The Regent is Castellan Coachbuilders' two-seat grand tourer (docs/proposals/hover-cars.md): a coupe with
// a long bonnet between two wings, the cab two thirds of the way back, and a roof that falls in one curve to a
// small tail. The fans are inside the wings and the haunches, which `wings` states: one line that rises over
// the front fan, dips at the door and swells over the back one.
import { makeCabin } from './cabin-hovercar.js';

export const REGENT = makeCabin({
  id: 'regent',
  // Nose to tail. A small oval mouth, a bonnet that climbs to the cowl at 0.14, a raked screen up to the roof at
  // -0.13, the peak over the seats at -0.24 (1.58 m off the ground on its feet), then one curve down to the tail.
  // It was 17 cm lower until 2026-12-29, and David found it too low to get into. The bonnet and the wings came up
  // about half as far as the roof, so it's still one long-nosed shape: raise the roof alone and it's a box on a boat.
  // The body is narrow ahead of the cab: the wings are the car's width there.
  stations: [
    [0.87, 0.078, 0.036, 0.030, -0.040, 0.1],
    [0.84, 0.112, 0.052, 0.044, -0.038, 0.15],
    [0.78, 0.146, 0.070, 0.060, -0.034, 0.2],
    [0.68, 0.172, 0.091, 0.074, -0.030, 0.25],
    [0.54, 0.190, 0.108, 0.087, -0.024, 0.28],
    [0.4, 0.214, 0.120, 0.098, -0.018, 0.32],
    [0.26, 0.236, 0.129, 0.107, -0.014, 0.38],
    [0.14, 0.256, 0.134, 0.115, -0.010, 0.42],
    [0.05, 0.265, 0.193, 0.119, -0.006, 0.42],
    [-0.04, 0.268, 0.248, 0.123, -0.002, 0.42],
    [-0.13, 0.268, 0.288, 0.127, 0.002, 0.42],
    [-0.24, 0.268, 0.304, 0.131, 0.006, 0.42],
    [-0.36, 0.264, 0.290, 0.132, 0.009, 0.42],
    [-0.48, 0.250, 0.248, 0.125, 0.011, 0.38],
    [-0.6, 0.226, 0.191, 0.110, 0.012, 0.34],
    [-0.72, 0.190, 0.130, 0.092, 0.012, 0.3],
    [-0.81, 0.146, 0.085, 0.070, 0.010, 0.25],
    [-0.86, 0.100, 0.060, 0.052, 0.008, 0.2],
  ],
  // ⚠ The screen and the rear window are whole faces of the loft (6 degrees a face), so changing this moves them.
  sides: 60,
  glass: {
    // The screen: the crown's faces from the cowl up to the roof's leading edge, an A-pillar's
    // width (one face) in from the side glass.
    windscreen: { f: [-0.13, 0.14], a: [48, 132] },
    // The side glass is one teardrop, as on an E-Type: from a point at the foot of the screen, up along the pillar and
    // close under the roof, then behind the door a quarter window that runs out to a tip. It was a plain rectangle until
    // 2026-12-29, cut off square at the back under a third of a metre of roof, and it looked wrong (David).
    side: { f: [-0.356, 0.10], a: [9, 46.5], outline: [[-0.356, 9.5], [-0.13, 9.5], [0.05, 15], [0.10, 19], [0.095, 24], [0.05, 29], [-0.04, 35.5], [-0.13, 41], [-0.19, 44.5], [-0.27, 46.5], [-0.35, 45.8], [-0.356, 44]] },
    // The fastback's rear window, behind the firewall: seen from outside only.
    rear: { f: [-0.60, -0.36], a: [54, 126] },
  },
  // The quarter window, seen from outside only: it's behind the firewall. Its foot carries on from the door
  // glass's, then sweeps up to a tip. The same kind of outline.
  quarter: [[-0.386, 45], [-0.46, 43.5], [-0.53, 40], [-0.56, 37.5], [-0.565, 36], [-0.55, 32], [-0.50, 22], [-0.44, 14], [-0.386, 10.5]],
  // The roof over each seat goes with its door, so nobody has to duck under a rail.
  door: { f: [-0.375, 0.12], aLo: -40, aHi: 43, hinge: 'front', swing: 62, roof: { f: [-0.36, -0.13], a: 66 } },
  inside: { floorH: -0.098, bulkheadF: -0.42, seatG: 0.10, eyeF: -0.24, eyeM: 0.835 },
  // The front pair well forward, the rear pair under the haunches, all four inside the wings.
  ducts: { at: [[0.56, 0.250], [-0.60, 0.250]], rOut: 0.112, rIn: 0.097, h0: -0.128, h1: -0.030, fanH: -0.078, fanR: 0.089 },
  // The wings (the right-hand pair), nose to tail: [f, crown g, crown h, outer g, lower edge h]. Each section runs
  // from the bonnet over the crown and down the outside to the lower edge. ⚠ Neither pair may cross the door.
  wings: {
    front: [
      [0.892, 0.205, -0.006, 0.240, -0.062], [0.868, 0.216, 0.026, 0.282, -0.082], [0.800, 0.234, 0.060, 0.334, -0.102], [0.700, 0.246, 0.082, 0.366, -0.112],
      [0.560, 0.250, 0.092, 0.378, -0.114], [0.440, 0.246, 0.089, 0.370, -0.114], [0.320, 0.236, 0.077, 0.344, -0.114], [0.210, 0.222, 0.058, 0.306, -0.114], [0.128, 0.208, 0.036, 0.276, -0.114],
    ],
    rear: [
      [-0.382, 0.206, 0.042, 0.273, -0.114], [-0.440, 0.216, 0.066, 0.296, -0.114], [-0.510, 0.232, 0.094, 0.340, -0.114], [-0.590, 0.244, 0.112, 0.372, -0.114],
      [-0.680, 0.242, 0.110, 0.372, -0.112], [-0.770, 0.228, 0.088, 0.328, -0.104], [-0.835, 0.208, 0.054, 0.268, -0.086], [-0.866, 0.196, 0.022, 0.234, -0.064],
    ],
  },
  groundH: -0.270, legs: 0.105,
  feet: [[0.66, 0], [-0.44, 0.13], [-0.44, -0.13]],
  pusher: { f: -0.86, h: 0.006, r: 0.034 },
  lengthM: 4.9,
});
