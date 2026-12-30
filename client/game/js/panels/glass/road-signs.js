// THE VOID HIGHWAY'S BOARDS AND KILOMETRE POSTS, AS SOLID PIECES.
//
// Both were painted on the 2-D canvas, which goes on after the whole 3-D picture, so a board stood in
// front of whoever and whatever was in the way: a person at its feet, a truck, a cloud. Now the legs, the
// frame, the solar panel and the plates are faces in the depth buffer, and what the sign SAYS is one
// picture laid on the front of them (windshield.js drawSignGL, painted by drawRoadSign and drawKmPost).
//
// Pure: no DOM and no renderer imports. A sign is `{ faces, art }` in map tiles about its own tile's
// centre (a face is mark-solids.js's). `art` is where the pictures go:
// `[TL, TR, BR, BL]` as whoever stands on that side reads it, so the lettering is never mirrored.
//
// ⚠ `face` IS THE ROAD'S HEADING, AND THE FRONT IS TURNED TO MEET THE TRAFFIC. A heading is
// [sin, -cos] on the map (y grows south), so the front's normal is the reverse of that. The server authors
// a second set of rows for the back (signsFor in plugins/trucking/corridor.js), so both sides are read.

import { frameOf, box, drum, sheet, PROUD } from './mark-solids.js';

// The board's bottom and top edge, and the post's plate and route tab, in tiles off the ground.
export const SIGN_Z0 = 0.60, SIGN_Z1 = 1.18;   // a gate arch is 1.05
export const KM_Z0 = 0.22, KM_Z1 = 0.46, KM_TAB = 0.13;
export const SIGN_HALF = 1.12, KM_HALF = 0.16;     // half widths, in building footprints
export const EXIT_TAB = [0.30, 0.98, 0.26];        // the exit number's tab: across the board, and its height as a share of it

const STEEL = [112, 118, 126], HOUSING = [38, 44, 46], BACKING = [16, 40, 32], CELLS = [30, 42, 78], RIM = [128, 136, 148];
const GREEN = [22, 88, 56], WHITE = [214, 216, 208];

// A destination board: two legs, the box and its bezel, the exit tab on its top edge, the solar panel
// leaning back off the top on two props, and three lamps under it.
export function roadBoard(sgn, foot) {
  const F = frameOf(sgn && sgn.face), out = [], h = foot * SIGN_HALF, T = 0.007, B = 0.012, W = 0.013;
  for (const s of [-1, 1]) drum(out, F, h * 0.62 * s, 0, foot * 0.024, foot * 0.024, 0, SIGN_Z0, STEEL);
  // the box's two faces, behind the pictures, and the bezel standing proud of them all round
  box(out, F, -h, h, -T, T, SIGN_Z0, SIGN_Z1, BACKING, 'paint', 'u- u+ z- z+');
  for (const [a, b] of [[SIGN_Z1 - 0.002, SIGN_Z1 + W], [SIGN_Z0 - W, SIGN_Z0 + 0.002]]) box(out, F, -h - W, h + W, -B, B, a, b, HOUSING);
  for (const s of [-1, 1]) box(out, F, Math.min(s * h, s * (h + W)), Math.max(s * h, s * (h + W)), -B, B, SIGN_Z0, SIGN_Z1, HOUSING, 'paint', 'z- z+');
  // the lamps, one fitting reaching out under both sides
  const lamps = [-0.62, 0, 0.62].map((k) => k * h), zl = SIGN_Z0 - W - 0.012;
  for (const u of lamps) box(out, F, u - 0.022, u + 0.022, -0.045, 0.045, zl, SIGN_Z0 - W, HOUSING);
  // the solar panel: from the top edge back and up, thick enough to have an underside
  const pw = h * 0.86, d = h * 0.52, z0 = SIGN_Z1 + W, rise = 0.10, t = 0.008, L = Math.hypot(d, rise);
  const up = F.dir(0, rise / L, d / L), dn = up.map((c) => -c), S = (u, k, off) => F.at(u, -d * k - B + off * rise / L, z0 + rise * k + off * d / L);
  out.push({ p: [S(-pw, 1, 0), S(pw, 1, 0), S(pw, 0, 0), S(-pw, 0, 0)], n: dn, rgb: HOUSING, mat: 'paint' });
  out.push({ p: [S(-pw, 1, t), S(pw, 1, t), S(pw, 0, t), S(-pw, 0, t)], n: up, rgb: RIM, mat: 'paint' });
  for (const [a, b, n] of [[[-pw, 0], [pw, 0], F.dir(0, 1, 0)], [[pw, 1], [-pw, 1], F.dir(0, -1, 0)], [[pw, 0], [pw, 1], F.dir(1, 0, 0)], [[-pw, 1], [-pw, 0], F.dir(-1, 0, 0)]]) {
    out.push({ p: [S(a[0], a[1], t), S(b[0], b[1], t), S(b[0], b[1], 0), S(a[0], a[1], 0)], n, rgb: RIM, mat: 'paint' });
  }
  for (let i = 0; i < 6; i++) {
    const a = -pw + 2 * pw * (i + 0.05) / 6, b = -pw + 2 * pw * (i + 0.95) / 6;
    out.push({ p: [S(a, 0.95, t + 0.001), S(b, 0.95, t + 0.001), S(b, 0.05, t + 0.001), S(a, 0.05, t + 0.001)], n: up, rgb: CELLS, mat: 'paint' });
  }
  // its two props, off the back of the box to under the panel
  for (const s of [-1, 1]) {
    const u = s * pw * 0.62, a = F.at(u, -B, SIGN_Z1 - 0.10), b = S(u, 0.72, 0), w = 0.006;
    for (const k of [-1, 1]) {
      const P = (q, side) => [q[0] + F.U[0] * w * side, q[1] + F.U[1] * w * side, q[2]];
      out.push({ p: [P(b, -k), P(b, k), P(a, k), P(a, -k)], n: F.dir(0, -0.6 * k, -0.8 * k), rgb: STEEL, mat: 'paint' });
    }
  }
  const art = { front: sheet(F, 1, -h, h, T + PROUD, SIGN_Z0, SIGN_Z1), back: sheet(F, -1, -h, h, T + PROUD, SIGN_Z0, SIGN_Z1) };
  if (sgn && sgn.ex) {
    const [a, b, k] = EXIT_TAB, zt = SIGN_Z1 + W, zh = (SIGN_Z1 - SIGN_Z0) * k;
    box(out, F, h * a, h * b, -T, T, zt, zt + zh, HOUSING, 'paint', 'z-');
    art.tab = sheet(F, 1, h * a, h * b, T + PROUD, zt, zt + zh);
  }
  // where each lamp's light comes out, on either side
  art.lamps = (s) => lamps.map((u) => F.at(u, 0.045 * s, zl));
  return { faces: out, art, V: [F.V[0], F.V[1], 0] };
}

// A kilometre post: a leg, the green plate, and the route's number on a white tab over it.
export function kmPost(sgn, foot) {
  const F = frameOf(sgn && sgn.face), out = [], h = foot * KM_HALF, T = 0.004;
  const top = sgn && sgn.num != null ? KM_Z1 + KM_TAB : KM_Z1;
  drum(out, F, 0, 0, h * 0.12, h * 0.12, 0, KM_Z0, STEEL);
  box(out, F, -h, h, -T, T, KM_Z0, KM_Z1, GREEN);
  if (sgn && sgn.num != null) box(out, F, -h, h, -T, T, KM_Z1 + 0.01, top, WHITE);
  const art = { front: sheet(F, 1, -h, h, T + PROUD, KM_Z0, top), back: sheet(F, -1, -h, h, T + PROUD, KM_Z0, top), top };
  return { faces: out, art, V: [F.V[0], F.V[1], 0] };
}
