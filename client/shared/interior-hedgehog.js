// THE BRAKK HEDGEHOG'S SEAT: a rider on a hover bike, as geometry.
//
// The Hedgehog (docs/proposals/hover-bikes.md) has no cabin. You sit on the bike: the bike itself is
// its own mesh, drawn whole from the seat (cockpit.js asks windshield.js for seatModel 'body', with
// the saddle slid under the eye), and the rider's arms are in that mesh too, on the grips, drawn
// only from the seat (hoverbike-lib.mjs riderArms, `when: 'rider'`). They live there and not here
// because only the mesh knows exactly where its grips are.
//
// What this file adds is what the mesh can't: the HUD pod on the bar clamp, whose readings move.
//
// Pure: no clock, no camera, no DOM. `live` arrives as an argument.
import { makeKit } from './interior-kit.js';
import { readings, driveWord } from './interior-hovercar-kit.js';
import { hudTint } from './interior-cockpit-kit.js';

// Metres about the eye: +x right, +y forward, +z up.
const POD = { y: 0.5, z: -0.5, hw: 0.12, hh: 0.075, lean: 0.5 };   // the HUD pod on the clamp
const EYE_M = 1.85;                                     // eye over the ground at rest: saddle plus a seated rider

const T = {
  pod: [30, 32, 36], bezel: [70, 74, 80], screen: [8, 12, 16], ink: [214, 232, 255], dim: [70, 90, 110],
  amber: [255, 176, 64], red: [235, 60, 48],
};

// The pod: a small dark box on the clamp, its screen leaned back toward the rider.
function pod(K, live) {
  const R = readings(live), on = R.powered;
  // Brakk's pale blue, unless the rider has picked a HUD colour (HUD_TINTS).
  const ink = !on ? T.dim : live.hudTint ? hudTint(live.hudTint) : T.ink;
  const c = Math.cos(POD.lean), sn = Math.sin(POD.lean);
  const o = [0, POD.y, POD.z];
  const Pn = K.panel(o, [1, 0, 0], [0, -sn, c], 'dash', 0.3);
  Pn.rect(-POD.hw - 0.012, -POD.hh - 0.012, POD.hw + 0.012, POD.hh + 0.012, T.pod, 0, 0);
  Pn.rect(-POD.hw - 0.004, -POD.hh - 0.004, POD.hw + 0.004, POD.hh + 0.004, T.bezel, 0.05, 0.002);
  Pn.rect(-POD.hw, -POD.hh, POD.hw, POD.hh, T.screen, on ? 0.3 : 0, 0.003);
  // The body behind it, down to the clamp.
  K.rod(add(o, [0, 0.02, -0.06]), add(o, [0, 0.03, -0.01]), 0.03, 'dash', 0.2, T.pod, 0, 8);
  if (!on) return;
  // Speed, big, in the middle; altitude and heading small either side; the word for the mode on top.
  // Every label at least 20 arcmin from the eye (cockpit-lettering.md rule 4): 0.016 m at this distance.
  Pn.digits(-0.07, -0.02, 0.048, String(Math.round(R.ias)).padStart(3, ' '), ink, false);
  Pn.text('KT', 0.085, 0.002, 0.016, ink, 1, 0.005);
  Pn.text(`${Math.round(R.alt)} FT`, -0.05, -0.054, 0.018, ink, 1, 0.005);
  Pn.text(String(Math.round(((R.hdg % 360) + 360) % 360)).padStart(3, '0'), 0.07, -0.054, 0.018, ink, 1, 0.005);
  const word = driveWord(R);
  if (word) Pn.text(word, 0, 0.05, 0.016, ink, 1, 0.005);
  // Charge and hull, two thin bars down the edges; each goes amber, then red, as it runs low.
  const tone = (f) => (f < 0.15 ? T.red : f < 0.35 ? T.amber : ink);
  for (const [x, f] of [[-POD.hw + 0.008, R.fuel], [POD.hw - 0.008, R.hull]]) {
    Pn.rect(x - 0.003, -POD.hh + 0.008, x + 0.003, POD.hh - 0.008, T.dim, 0.2, 0.004);
    Pn.rect(x - 0.003, -POD.hh + 0.008, x + 0.003, -POD.hh + 0.008 + (POD.hh * 2 - 0.016) * f, tone(f), 1, 0.005);
  }
}

function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }

function hedgehogRoom(P, live, push) {
  const K = makeKit(push);
  pod(K, live || {});
}

export function hedgehogProfile() {
  return {
    label: 'Brakk Hedgehog',
    xCentre: 0, halfW: 0.7,
    floor: -EYE_M, roof: 0.3, front: 1.2, back: -0.6,
    // Open: there is nothing overhead or round you but the weather.
    roofGlass: [-0.6, 1.2],
    dashY: POD.y, dashZ: POD.z, headerZ: 0.3, pillarW: 0,
    winY: [-0.6, 1.2], winZ: [POD.z, 0.3],
    seatZ: -0.78, seatHalf: 0.18, seatY: [-0.5, -0.05], backZ: -0.6,
    seats: 1, centrePost: 0,
    // The seat is the bike's own mesh (seatModel 'body'): the shell gate holds it to the open-air rules only.
    onModel: true,
    eyeM: EYE_M,
    normalLit: true,
    floods: [{ p: [0, 0.5, -0.45], r: 0.35 }],
    room: (P, live, push) => hedgehogRoom(P, live, push),
    hotspots() { return []; },
  };
}
