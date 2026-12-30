// THE INSPECTION PLAZA'S FOUR PIECES, AS SOLID PIECES: the signal gantry over the lane, the ramp's studs,
// the weighbridge plates and the scanner arch over them.
//
// They were painted on the 2-D canvas over the finished picture (windshield.js drawPlazaPart, which is
// still the canvas's own drawing), so a gantry you were driving at stood in front of the truck ahead of
// you. windshield.js drawPlazaGL puts these in the depth buffer and draws what moves.
//
// Pure: no DOM and no renderer imports. Map tiles about the piece's own tile, `v` along the road the way
// the plaza is set out and `u` to the right of that, which is the side the ramp is on.
// ⚠ NOTHING HERE MOVES. A part whose place reads the clock is light, never a face.
import { frame, box, drum, pane, patch, PROUD } from './mark-solids.js';

export const PLZ_BEAM_Z = 1.42, PLZ_ARCH_Z = 1.16;   // the gantry's crossbeam, and the arch, lower
const STEEL = [142, 150, 160], HOUSING = [30, 35, 41], DECK = [118, 122, 128], JOINT = [26, 28, 32];
export const PLZ_RGB = { amber: [255, 176, 64], green: [110, 240, 150], cyan: [120, 244, 255], white: [226, 240, 255] };

export function plazaFrame(deg) {
  const th = (Number(deg) || 0) * Math.PI / 180;
  return frame([Math.cos(th), Math.sin(th)], [Math.sin(th), -Math.cos(th)]);   // y grows south
}
// `{ faces, F, ... }` for one piece. The rest is where its lights and its words go.
export function weighPiece(plz, foot) {
  const F = plazaFrame(plz && plz.deg), faces = [], k = plz && plz.k, open = !!(plz && plz.open);
  if (k === 'signal') {
    const half = foot * 2.15, zb = PLZ_BEAM_Z, r = foot * 0.05, pw = foot * 1.22, z0 = 0.94, z1 = zb - 0.20, T = 0.012;
    for (const s of [-1, 1]) {
      drum(faces, F, half * s, 0, r, r, 0, zb + 0.03, STEEL, { ends: 'z+' });
      box(faces, F, half * s - r * 2, half * s + r * 2, -r * 2, r * 2, 0, 0.02, STEEL, 'paint', 'z-');
    }
    // the truss: two chords and the web between them
    for (const z of [zb, zb - 0.11]) box(faces, F, -half, half, -0.009, 0.009, z - 0.007, z + 0.007, STEEL);
    const web = Array.from({ length: 8 }, (_, i) => {
      const a = -half + 2 * half * i / 8, b = -half + 2 * half * (i + 1) / 8;
      return [F.at(a, 0, i % 2 ? zb : zb - 0.11), F.at(b, 0, i % 2 ? zb - 0.11 : zb)];
    });
    // the bar of light across the whole span, in the colour of the answer
    box(faces, F, -half, half, -0.010, 0.010, zb - 0.155, zb - 0.125, open ? PLZ_RGB.amber : PLZ_RGB.green, 'lit');
    // the panel and its two hangers
    box(faces, F, -pw, pw, -T, T, z0, z1, HOUSING);
    for (const s of [-1, 1]) box(faces, F, s * pw * 0.7 - 0.006, s * pw * 0.7 + 0.006, -0.006, 0.006, z1, zb - 0.155, STEEL, 'paint', 'z- z+');
    // ⚠ BOTH SIDES SAY IT. The road runs both ways and there's a gantry at each end, so one read from
    // behind was the words backwards. The ramp is on the same side of the world whoever is reading.
    // (this frame's `u` is to the right of somebody going along it, who sees the face at -v: not sheet's way round)
    const face = (s) => [[-pw, z1], [pw, z1], [pw, z0], [-pw, z0]].map(([u, z]) => F.at(u * s, -(T + PROUD) * s, z));
    const art = { front: face(1), back: face(-1) };
    // the chevrons, two bars of light each, pointing at the ramp, on both sides
    const chev = [0, 1, 2].map((i) => {
      const u = pw * (0.50 + i * 0.16), w = pw * 0.055, d = pw * 0.075, m = (z0 + z1) / 2, h = (z1 - z0) * 0.30, q = [];
      for (const s of [-1, 1]) for (const e of [-1, 1]) {
        const v = (T + PROUD * 1.6) * s;
        q.push([F.at(u, v, m + h * e), F.at(u + w, v, m + h * e), F.at(u + w + d, v, m), F.at(u + d, v, m)]);
      }
      return q;
    });
    return { k, F, open, faces, web, art, chev, half, zb, pw, H: z1 - z0 };
  }
  if (k === 'lead') {
    if (open) { box(faces, F, -0.012, 0.012, -0.012, 0.012, 0, 0.006, STEEL, 'paint', 'z-'); box(faces, F, -0.008, 0.008, -0.008, 0.008, 0.006, 0.009, PLZ_RGB.amber, 'lit', 'z-'); }
    return { k, F, open, faces };
  }
  if (k === 'deck') {
    const hw = foot * 0.92, hl = foot * 0.98, jt = foot * 0.09, z = 0.004, um = hw + foot * 0.55, h = 1.06, r = foot * 0.035;
    box(faces, F, -hw, hw, -hl, hl, 0, z, DECK, 'metal', 'z-');
    // the expansion joint at each end
    for (const v of [-hl, hl - jt]) faces.push({ p: patch(F, -hw, hw, v, v + jt, z + 0.0006), n: [0, 0, 1], rgb: JOINT, mat: 'paint' });
    for (const s of [-1, 1]) {
      drum(faces, F, um * s, 0, r, r * 0.8, 0, h, STEEL);
      box(faces, F, um * s - 0.03, um * s + 0.03, -0.016, 0.016, h, h + 0.022, HOUSING);
      if (open) box(faces, F, um * s - 0.026, um * s + 0.026, -0.012, 0.012, h - 0.003, h, PLZ_RGB.white, 'lit', 'z+');
    }
    const y = z + 0.0012;
    return { k, F, open, faces, um, h, hw, edges: [-hw + foot * 0.05, hw - foot * 0.05].map((u) => patch(F, u - foot * 0.05, u + foot * 0.05, -hl, hl, y)),
      stop: patch(F, -hw * 0.72, hw * 0.72, -foot * 0.09, foot * 0.09, y) };
  }
  if (k === 'arch') {
    const half = foot * 1.62, z = PLZ_ARCH_Z, r = foot * 0.07, over = foot * 0.08;
    for (const s of [-1, 1]) {
      box(faces, F, half * s - r, half * s + r, -r, r, 0, z, STEEL, 'metal', 'z- z+');
      box(faces, F, half * s - r * 1.6, half * s + r * 1.6, -r * 1.6, r * 1.6, 0, 0.03, HOUSING, 'paint', 'z-');
      // the scanner's strip up the inside of each leg
      if (open) { const u = (half - r) * s; box(faces, F, Math.min(u, u - 0.004 * s), Math.max(u, u - 0.004 * s), -r * 0.4, r * 0.4, 0.04, z, PLZ_RGB.cyan, 'lit', 'z- z+'); }
    }
    box(faces, F, -half - over, half + over, -r, r, z, z + foot * 0.20, STEEL, 'metal');
    return { k, F, open, faces, half: half - r, z };
  }
  return { k, F, open, faces };
}
// The light standing in the arch between two heights: windshield.js drawPlazaGL moves it.
export const archField = (b, z0, z1, v = 0) => pane(b.F, -b.half, b.half, v, z0, z1);
