// plugins/yacht/spots.js: where one of a ship's crew stands to do what they're at (crew.js), and nothing else.
//
// No world and no clock, so scripts/content/echelon-crew.mjs holds every spot to the same sums the server uses.
import { facing, seatApproach, roomNearFree } from '../../client/shared/room-layout.js';

// A spot on the floor of a laid-out room: { at, face, on?, seat? }, or null when its piece isn't there
export function placeOf(s, L) {
  const r2 = (p) => p.map((x) => +x.toFixed(2)), towards = (p, q) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return r2([(q[0] - p[0]) / d, (q[1] - p[1]) / d]); };
  if (s.xy) { const at = roomNearFree(L, s.xy[0], s.xy[1], 1.2); return at && { at: r2(at), face: s.face || [0, -1] }; }
  // (`stand` is where whoever works it stands, for a piece you work from inside of: the wheel)
  if (s.stand) { const q = L.stations.find((k) => k.piece === s.stand); return q ? { at: r2([q.u, q.v]), face: towards([q.u, q.v], q.at || [q.u, q.v - 1]) } : null; }
  if (s.sit) {
    const seats = L.seats.map((q, i) => ({ q, i })).filter(({ q }) => q.piece === s.sit && !q.lie), pick = seats[s.seat || 0];
    const at = pick && seatApproach(L, pick.q, 1.8);
    return at ? { at: r2(at), on: s.sit, seat: pick.i } : null;
  }
  const p = L.placed.find((q) => q.id === s.at); if (!p) return null;
  // half a metre off its front, or its back, and `along` it
  const [fu, fv] = facing(p.turn), out = (p.d / 2 + (s.off ?? 0.42)) * (s.side === 'behind' ? -1 : 1), a = s.along || 0;
  const at = roomNearFree(L, p.u + fu * out - fv * a, p.v + fv * out + fu * a, 1.2);
  return at && { at: r2(at), face: towards(at, [p.u - fv * a, p.v + fu * a]) };
}
