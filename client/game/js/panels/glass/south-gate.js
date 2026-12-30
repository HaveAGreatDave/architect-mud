// THE SOUTH GATE, AS SOLID PIECES: the station that makes the Curtain.
//
// It was painted on the 2-D canvas over the finished picture, so its rail and gallery showed through the
// roof of the lock's tube, and the whole of it stood in front of people, trucks and clouds. Now the two
// pylons, the rail, the gallery and the blast doors are faces in the depth buffer, and the fields and
// lamps are lights the depth buffer hides (windshield.js drawSouthGateGL). drawSouthGate is still the
// canvas's own drawing, for a frame with no GL.
//
// Pure: no DOM and no renderer imports. Everything is in map tiles about the gate's tile. `u` runs along
// the wall and `v` across it, out along the road.
//
// ⚠ IT STANDS INSIDE THE LOCK'S TUBE, whose roof is LCK_ROOF_Z over it. The gallery stops under that roof
// and only the cowls, turrets and masts come through it.
import { frame, box, drum, pane } from './mark-solids.js';

export const GATE_H = 1.05;            // the head of a pylon, in tiles
export const GATE_PO = 0.34;           // a pylon's middle, along the wall
// Paler than steel and stone are in the open: it all stands in the shade of the tube's roof.
const STONE = [152, 154, 156], STONE_DK = [100, 106, 114], PLATE = [158, 170, 184], COIL = [96, 108, 124], DARK = [56, 63, 72], HAZARD = [214, 172, 56];
const LAMP = [126, 206, 236], ALARM = [255, 52, 40];

// `ew`: the wall runs east and west. `foot`: a building's half-width. `down`: the gate is in lockdown.
// `wallH`: the Curtain's height. Returns faces, `lit` (quads of light laid on them), `glows`, `lamps`
// (blinking), `masts` and `fields` (panels of the Curtain's own light, foot and head).
export function southGate(ew, foot, down, wallH) {
  const F = ew ? frame([1, 0], [0, 1]) : frame([0, 1], [1, 0]);
  const W = foot * 0.15, Z = (t) => GATE_H * t, po = GATE_PO;
  const faces = [], lit = [], glows = [], lamps = [], masts = [], fields = [];
  const B = (u, hu, hv, z0, z1, rgb, mat, skip) => box(faces, F, u - hu, u + hu, -hv, hv, z0, z1, rgb, mat, skip);
  const lampRgb = down ? [196, 40, 32] : LAMP;
  // a quad of light on both road faces of something `v` deep
  const glare = (u0, u1, v, z0, z1, rgb, day, night, swell = false) => { for (const s of [-1, 1]) lit.push({ q: pane(F, u0, u1, (v + 0.0015) * s, z0, z1), rgb: down ? ALARM : rgb, day, night, swell }); };
  const glow = (u, v, z, rgb, size, day, night) => glows.push({ at: F.at(u, v, z), rgb: down ? '255,52,40' : rgb, size, day, night });

  for (const s of [-1, 1]) {
    const u = po * s;
    // The plinth, its cap, and the plated shaft with its laps.
    B(u, W * 1.34, W * 1.34, 0, Z(0.10), STONE, 'stone', 'z-');
    B(u, W * 1.12, W * 1.12, Z(0.10), Z(0.16), STONE_DK, 'stone', 'z-');
    B(u, W * 0.92, W * 0.92, Z(0.16), Z(0.60), PLATE, 'metal', 'z-');
    for (const t of [0.265, 0.375, 0.485]) B(u, W * 0.955, W * 0.955, Z(t), Z(t + 0.012), COIL, 'metal');
    // The feed up both road faces, from the plinth to the drums.
    B(u, W * 0.13, W * 0.975, Z(0.19), Z(0.60), lampRgb, 'lit', 'z- z+');
    glare(u - W * 0.13, u + W * 0.13, W * 0.975, Z(0.19), Z(0.60), [96, 188, 232], 0.10, 0.34);
    // The accelerator: three drums on a lit core, so the gap between each pair glows.
    drum(faces, F, u, 0, W * 0.62, W * 0.62, Z(0.60), Z(0.80), lampRgb, { n: 12, mat: 'lit' });
    for (let k = 0; k < 3; k++) {
      const z0 = Z(0.60 + k * 0.070), r = W * (1.08 - k * 0.11);
      drum(faces, F, u, 0, r, r * 0.96, z0, z0 + Z(0.050), COIL, { n: 12, mat: 'metal', ends: 'z- z+' });
      glow(u, 0, z0 + Z(0.060), '140,224,255', 4.5, 0.22, 0.42);
    }
    // The yoke, finned, with the lit mouth running round it and out past both ends.
    B(u, W * 1.55, W * 0.70, Z(0.80), Z(0.93), COIL, 'metal');
    B(u, W * 1.60, W * 0.74, Z(0.844), Z(0.882), lampRgb, 'lit');
    B(u, W * 1.72, W * 0.44, Z(0.840), Z(0.886), lampRgb, 'lit');
    for (const k of [-1.2, -0.6, 0, 0.6, 1.2]) box(faces, F, u + W * (k - 0.07), u + W * (k + 0.07), -W * 0.80, W * 0.80, Z(0.815), Z(0.915), DARK, 'metal');
    glare(u - W * 1.60, u + W * 1.60, W * 0.74, Z(0.844), Z(0.882), [150, 236, 255], 0.20, 0.42);
    for (const e of [-1, 1]) glow(u + e * W * 1.76, 0, Z(0.863), '150,232,255', 7, 0.42, 0.42);
    // The cowl, and the turret on it: a round housing and two barrels laid out over the waste.
    B(u, W * 0.80, W * 0.80, Z(0.93), Z(1.00), STONE_DK, 'metal', 'z-');
    drum(faces, F, u, 0, W * 0.52, W * 0.44, Z(1.00), Z(1.12), PLATE, { n: 10, mat: 'metal', ends: 'z+' });
    for (const k of [-0.17, 0.17]) box(faces, F, u + W * (k - 0.055), u + W * (k + 0.055), W * 0.30, W * 2.3, Z(1.052), Z(1.064), DARK, 'metal');
    box(faces, F, u - W * 0.30, u + W * 0.30, W * 0.30, W * 0.72, Z(1.035), Z(1.081), COIL, 'metal');
    lamps.push({ at: F.at(u, 0, Z(1.135)), rgb: '255,80,72', seed: s, r: down ? 2.8 : 1.5 });
    masts.push({ at: F.at(u, 0, 0), z0: Z(1.12), z1: Z(1.5), seed: s });
    glow(u, 0, 0.02, '255,210,150', 10, down ? 0.4 : 0, 0.4);
    // The field root, from the outboard end of the yoke to the tile's edge at the wall's own height.
    // ⚠ It closes a real hole: the walls next door stop at the shared edge and the pylon stands inside it.
    const a = F.at((po + W * 1.72) * s, 0, 0), b = F.at(0.5 * s, 0, 0);
    fields.push({ a, b, z0: 0, z1: wallH, bands: 6, rain: 0, hot: 0, gain: 1 });
  }

  // The aperture: the field across the road from a lorry's clearance to the rail, or to the road when shut.
  const inr = po - W * 0.90, az0 = down ? 0 : Z(0.34), az1 = Z(0.80);
  fields.push({ a: F.at(-inr, 0, 0), b: F.at(inr, 0, 0), z0: az0, z1: az1, bands: down ? 12 : 8, rain: 3, hot: null, gain: 1.15 });
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
    const z = az0 + (az1 - az0) * (0.10 + k * 0.27), u = (po - W * 1.20) * s;
    B(u, W * 0.32, W * 0.34, z - Z(0.013), z + Z(0.013), DARK, 'metal');
    glow(u - W * 0.40 * s, 0, z, '150,230,255', 4, 0.34, 0.40);
  }

  // The bridge: the rail between the yokes, and the gallery on it, under the tube's roof.
  B(0, po - W * 1.55, W * 0.52, Z(0.80), Z(0.87), COIL, 'metal', 'u- u+');
  B(0, W * 2.20, W * 0.95, Z(0.87), Z(0.955), PLATE, 'metal');
  B(0, W * 2.24, W * 0.99, Z(0.893), Z(0.930), down ? lampRgb : [198, 232, 250], 'lit');
  for (let k = -3; k <= 3; k++) box(faces, F, W * (k * 0.74 - 0.05), W * (k * 0.74 + 0.05), -W * 1.02, W * 1.02, Z(0.888), Z(0.935), DARK, 'metal');
  B(0, W * 2.32, W * 1.05, Z(0.955), Z(0.965), STONE_DK, 'metal');
  glare(-W * 2.24, W * 2.24, W * 0.99, Z(0.893), Z(0.930), [198, 236, 255], 0.12, 0.36);
  // The gate beacon, one over each approach, under the gallery's windows.
  for (const e of [-1, 1]) lamps.push({ at: F.at(0, W * 1.10 * e, Z(0.880)), rgb: down ? '255,52,40' : '255,190,90', seed: 3, r: down ? 3 : 1.8 });
  // The wash on the threshold, both sides.
  for (const e of [-1, 1]) glow(0, 0.28 * e, 0.02, '150,225,255', 14, 0.22, 0.18);

  // The blast doors, down only in lockdown: two leaves meeting in a finger joint of six courses.
  if (down) {
    const DZ = Z(0.66), T = W * 0.55, HD = W * 0.42, N = 6;
    for (const s of [-1, 1]) B(s * (inr + T) / 2, (inr - T) / 2, HD, 0, DZ, s < 0 ? PLATE : COIL, 'metal', 'z-');
    for (let k = 0; k < N; k++) {
      const z0 = DZ * k / N, z1 = DZ * (k + 1) / N, s = k % 2 ? 1 : -1;
      B(0, T, HD * 0.96, z0, z1, s < 0 ? PLATE : COIL, 'metal', 'z-');
      B(0, inr, HD * 1.02, z0 + DZ * 0.01, z0 + DZ * 0.03, HAZARD, 'paint', 'u- u+');
      for (const e of [-1, 1]) glow(-s * T * 0.9, HD * 1.1 * e, (z0 + z1) / 2, '255,52,40', 3.5, 0.8, 0);
    }
    glare(-W * 0.06, W * 0.06, HD * 1.03, 0, DZ, ALARM, 0.8, 0, true);
    for (const s of [-1, 1]) lamps.push({ at: F.at(s * inr * 0.5, 0, DZ + Z(0.03)), rgb: '255,52,40', seed: 80 + s, r: 2.6 });
  }
  return { faces, lit, glows, lamps, masts, fields };
}
