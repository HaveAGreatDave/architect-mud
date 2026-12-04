// A football helmet's stripe: green shell, one red stripe of half-width `W` (as a share of the shell's half-width)
// over the crown from the brow to the nape. The worn helmet (figure.js footballHelmet) and the item card's
// (gl/item-models.js helmet) both lay their shells from it, so the two look alike.
//
// footballRing(th, m, n) gives a ring's 2m+2n angles round from the front at latitude `th`, laid so the stripe's two
// edges (x = +-W) fall on ring points: m quads across the stripe in front, n down the right side, m across it behind,
// n down the left. Quad k is red when footballRed(k, m, n). Near the crown the stripe takes the whole ring and the
// sides close to nothing.
export const FOOTBALL_STRIPE = { W: 0.27 };
export function footballRing(th, m, n) {
  const s = Math.sin(th), p0 = s <= FOOTBALL_STRIPE.W ? Math.PI / 2 : Math.asin(FOOTBALL_STRIPE.W / s), out = [];
  for (let k = 0; k < m; k++) out.push(-p0 + (2 * p0 * k) / m);
  for (let k = 0; k < n; k++) out.push(p0 + ((Math.PI - 2 * p0) * k) / n);
  for (let k = 0; k < m; k++) out.push(Math.PI - p0 + (2 * p0 * k) / m);
  for (let k = 0; k < n; k++) out.push(Math.PI + p0 + ((Math.PI - 2 * p0) * k) / n);
  return out;
}
export const footballRed = (k, m, n) => k < m || (k >= m + n && k < 2 * m + n);
