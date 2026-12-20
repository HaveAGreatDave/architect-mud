// An old leather football helmet: a soft white shell close over the skull, sewn from `panels` wedges that meet at a
// button on the crown, its rim down to the nape behind and down over each ear as a flap to the jaw, open over the
// face below the brow. Some wedges are a second white (`alt`), so it reads as the vat suit's patchwork. The worn
// helmet (figure.js leatherHelmet) and the item card's (gl/item-models.js leatherhelmet) both lay their shells
// from here, so the two look alike.
//
// `c` and `r` are the shell's centre and radii in the head's rest space (actor-head.js FACE); the card moves `c`.
// The rim's polar angle round from the front `ph` is leatherRim(ph): `back` x pi behind and in front, deepening by
// `flap` x pi over the ears in a lobe as sin(ph)^flapPow.
export const LEATHER_HELMET = {
  c: [0, 1.668, -0.012], r: [0.116, 0.134, 0.132],
  panels: 8, alt: [false, true, false, false, true, false, true, false],
  back: 0.7, flap: 0.11, flapPow: 4, brow: 1.656, face: 0.8,
};
export const leatherRim = (ph, H = LEATHER_HELMET) => Math.PI * (H.back + H.flap * Math.abs(Math.sin(ph)) ** H.flapPow);
export function leatherPoint(th, ph, k = 1, H = LEATHER_HELMET) {
  const [cx, cy, cz] = H.c, [rx, ry, rz] = H.r;
  return [cx + Math.sin(th) * Math.sin(ph) * rx * k, cy + Math.cos(th) * ry * k, cz + Math.sin(th) * Math.cos(ph) * rz * k];
}
// a point on the face side of the opening: below the brow, in front, within `face` radians of straight ahead
export const leatherOpen = (p, H = LEATHER_HELMET) => p[1] < H.brow && p[2] > H.c[2] && Math.abs(Math.atan2(p[0], p[2] - H.c[2])) < H.face;
// the polar angle of the brow's height on the shell
export const leatherBrowTh = (H = LEATHER_HELMET) => Math.acos(Math.max(-1, Math.min(1, (H.brow - H.c[1]) / H.r[1])));
