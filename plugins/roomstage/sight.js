// WHICH ROOMS SOMEBODY ON THE STREET CAN SEE INTO, through a window (docs/proposals/one-world-interiors.md).
//
// GLASS draws the rooms near you, and their people come only to whoever can see them: those in the room, those a doorway
// away (index.js nextDoor), and, from here, somebody on foot outside standing in front of one of its windows. The rule
// street-actors.js keeps (no count of who is inside a building goes out) still holds for every room you can't see into.
//
// The windows are worked out as GLASS works them out (room-interiors.js: roomLayout, roomToGlass at roomOrigin,
// roomPanes), from the bundles buildingRoomsNear already keeps, and held per bundle room, so a sweep is a few dot
// products. The client moves a building's rooms by its measured doorway (doorShift), which the server can't know; a
// metre or so of slack covers it.
//
// Pure and in RAM: no query, nothing sent.
import { roomLayout } from '../../client/shared/room-layout.js';
import { roomToGlass, roomOrigin } from '../../client/game/js/panels/room-view.js';
import { roomPanes } from '../../client/game/js/panels/glass/interiors-near.js';
import { m2t } from '../../client/shared/world-scale.js';

export const SIGHT = {
  reachM: 14,     // how far from a window you can make out who's inside
  lowM: 3.2,      // a window whose bottom is higher than this over the street is an upper floor's: nobody's seen up there
  slackM: 1.2,    // the doorway shift the client applies and the server doesn't
};

const panesOf = new WeakMap();   // bundle room -> [{ a: [x, y], b: [x, y], n: [x, y] }] in tiles off the building's tile
function windows(rm) {
  let out = panesOf.get(rm);
  if (out) return out;
  out = [];
  try {
    const fr = rm.frame;
    if (fr && !fr.vessel && rm.spec) {
      const bearing = fr.face ?? 0, at = roomOrigin(fr, bearing, Number(rm.spec.d) || 0, { near: true });
      if (at) {
        const L = roomLayout(rm.spec, rm.pieces || []), M = roomToGlass(L, at, bearing, Number(fr.floor) || 0);
        for (const p of roomPanes(rm.spec, L, M)) {
          const low = Math.min(...p.quad.map((q) => q[2]));
          if (low > m2t(SIGHT.lowM)) continue;
          out.push({ a: [p.quad[3][0], p.quad[3][1]], b: [p.quad[2][0], p.quad[2][1]], n: p.n });
        }
      }
    }
  } catch { out = []; }
  panesOf.set(rm, out);
  return out;
}

export { windows as windowsOf };   // regress seam

// Whether eye (absolute tiles) is outside a window and near enough to see through it.
function through(w, tile, ex, ey) {
  const ax = tile.x + w.a[0], ay = tile.y + w.a[1], bx = tile.x + w.b[0], by = tile.y + w.b[1];
  const sx = bx - ax, sy = by - ay, l2 = sx * sx + sy * sy || 1e-9;
  const k = Math.max(0, Math.min(1, ((ex - ax) * sx + (ey - ay) * sy) / l2));
  const px = ax + sx * k, py = ay + sy * k, d = Math.hypot(ex - px, ey - py);
  if (d > m2t(SIGHT.reachM)) return false;
  // `n` points into the room: outside is the other side, past the slack
  return (ex - px) * w.n[0] + (ey - py) * w.n[1] < m2t(SIGHT.slackM);
}

// The zones (rooms) whose windows the eye at (ex, ey) is in front of, from buildingRoomsNear's bundles.
export function roomsThroughWindows(bundles, ex, ey) {
  const out = new Set();
  for (const b of bundles || []) {
    if (b.vessel || !b.tile) continue;
    for (const rm of b.rooms || []) {
      if (rm.stop || out.has(rm.zone)) continue;   // a lift car's copies: its doors aren't windows
      if (windows(rm).some((w) => through(w, b.tile, ex, ey))) out.add(rm.zone);
    }
  }
  return out;
}
