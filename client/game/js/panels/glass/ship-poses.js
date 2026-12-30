// A SHIP UNDER WAY, FOR THE TEMPORAL RESOLVE (gl/taa.js carMotion). Aboard her, your eye and her rooms go along together
// and the map doesn't, so taken back with the city every pixel of the room you were stood in came from the wrong place:
// its history was thrown away each frame, and the whole room went soft and jagged the moment she moved (2026-12-29). She's
// rigid, as a car is, so she goes in with the cars: her box, and where she was drawn.
//
// She's read off one of her rooms, because a room's matrix is where she's really drawn: her swell and her roll are in it
// (freelook-view.js owLean). ⚠ ALWAYS THE SAME ROOM, the first by name, or walking from one to the next would leave a
// frame with nothing to be taken back to.
//
// Pure: no GL, no clock.
import { HULL_BOX } from '../../../../shared/yacht-hull.js';

// Her own box in one room's frame (metres), off where that room stands in her (`vessel`, room-interiors.js placeOnVessel)
const boxes = new WeakMap();
function hullBox(r) {
  const V = r.vessel, L = r.L, had = boxes.get(V); if (had && had.L === L) return had.b;
  const a = (V.face || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), up = (Number(V.deck) || 0) + (V.floor || 0), b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  for (const sx of HULL_BOX.sx) for (const fz of HULL_BOX.fz) for (const z of HULL_BOX.z) {
    const S = sx - V.sx, A = V.fz - fz;   // to starboard and aft of the room's own place, then across it and back from its front wall
    L.world(c * S + s * A, c * A - s * S, z - up).forEach((x, i) => { b[i] = Math.min(b[i], x); b[3 + i] = Math.max(b[3 + i], x); });
  }
  boxes.set(V, { L, b });
  return b;
}
/** `into` (the cars' poses) with each ship whose rooms are in the view added or put right: { id, A, p, box }. `wc` is the map window's middle. */
export function shipPoses(into, rooms, wc) {
  if (!rooms || !wc) return into;
  const pick = new Map();
  for (const r of rooms) if (r.vessel && r.ship && !r.place && r.M && r.L && !(pick.get(r.ship)?.key <= r.key)) pick.set(r.ship, r);
  for (const [ship, r] of pick) {
    const M = r.M, id = `ship:${ship}:${r.key}`, q = { id, A: [M[0], M[1], M[2], M[4], M[5], M[6], M[8], M[9], M[10]], p: [M[12] + r.gx - wc.x, M[13] + r.gy - wc.y, M[14]], box: hullBox(r) }, i = into.findIndex((x) => x.id === id);
    if (i < 0) into.push(q); else into[i] = q;
  }
  return into;
}
