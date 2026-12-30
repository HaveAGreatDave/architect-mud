// SHIPS UNDER WAY, IN A VIEW (docs/proposals/echelon-superyacht.md "How she moves").
//
// The server sends a ship's KNOT: where she was, how she was moving and what she'd been told to do, at one moment. This
// runs client/shared/ship-motion.js on from it and writes where she is NOW on her cell of the map window: `sub` (tiles
// off that cell), `heading`, `wake` and `gw`. Everything that draws her or stands on her reads those already, so the
// hull, her rooms, the pad, the wake and the far skyline can't come apart.
//
// A knot comes on the cell (`kn`, in any window the server sends) or by itself (`ship_knot`, when her orders change), and
// the later of the two is the one that counts. The page and the renderer's worker each hold their own copy and each run
// the sums, so nothing is posted between them while she moves.
//
// ⚠ A KNOT IS ON THE SERVER'S CLOCK. `sn` is that clock as it was sent, so our clock less that is how far apart the two
// are plus the time it took to get here. The least of the last few is the nearest to the truth, and that one is used: with
// each knot's own, a message 50 ms late moved her a foot, and the whole city jumped past whoever stood on her deck.
//
// ⚠ ONE TIME A FRAME (shipNow). Her rooms are put on her before the paint and her hull is drawn in it. Asked twice, the
// clock had moved on between, and at 13 knots a room slid 5 cm about inside its own hull.
import { followKnot, knotSpeed, knotAfter } from '../../../../shared/ship-motion.js';
import { TILE_M } from '../../../../shared/world-scale.js';

const KNOTS = new Map();   // ship id -> { kn, at (our clock), follow }
const LAGS = [], LAGS_KEPT = 12;   // our clock less the server's, the last few knots
const RESYNC_MS = 250;
let base = NaN;
export function shipNow() {
  const real = Date.now(), tl = typeof document !== 'undefined' ? document.timeline?.currentTime : null;
  if (!Number.isFinite(tl)) return real;
  // the frame's own time, smoother than Date.now's whole milliseconds; put right if it has stopped (a hidden tab) or slept
  if (!(Math.abs(base + tl - real) < RESYNC_MS)) base = real - tl;
  return base + tl;
}

export function takeKnot(kn, now = shipNow()) {
  if (!kn?.id || !kn.s || !Number.isFinite(kn.t)) return null;
  const had = KNOTS.get(kn.id);
  // (the same knot again, sent for its gangway or for her lights: the ship hasn't moved)
  if (had && !knotAfter(kn, had.kn)) { if (!knotAfter(had.kn, kn)) { for (const k of ['gw', 'dk']) if (kn[k]) had.kn[k] = kn[k]; else delete had.kn[k]; } return had; }
  if (Number.isFinite(kn.sn)) { LAGS.push(now - kn.sn); if (LAGS.length > LAGS_KEPT) LAGS.shift(); }
  const at = kn.t + (Number.isFinite(kn.sn) ? Math.min(...LAGS) : 0);
  const k = { kn, at, follow: followKnot({ ...kn, t: at }) };
  KNOTS.set(kn.id, k);
  return k;
}
export const shipPose = (id, now = shipNow()) => KNOTS.get(id)?.follow.poseAt(now) || null;
export const shipKnot = (id) => KNOTS.get(id)?.kn || null;   // what she's been told (`o`), and her gangway (`gw`)
export const shipUnderway = (id) => !!KNOTS.get(id) && !KNOTS.get(id).kn.still;
export const forgetShips = () => KNOTS.clear();

// ⚠ A WINDOW'S KNOT IS READ ONCE. It's as old as the window, and read again each frame it put back her gangway and her
// lights as they were when it was sent, over the message that had just changed them.
const READ = new WeakSet();
// Bring one ship's cell up to now. `X`, `Y` are the tile the cell stands for: the one she was on when that window was
// sent. She may be a long way off it by now, and `sub` carries her there.
// ⚠ A SHIP AT REST ISN'T WRITTEN TO. The next window is compared with this one cell by cell (map-intern.js), and one key
// more than the server sent, or a heading rounded some other way, makes a new window of it for every seat, every push.
export function sailCell(c, X, Y, now = shipNow()) {
  if (!c?.kn) return false;
  const k = (READ.has(c.kn) && KNOTS.get(c.kn.id)) || takeKnot(c.kn, now); if (!k) return false;
  READ.add(c.kn);
  const p = k.follow.poseAt(now), sx = p.x - X, sy = p.y - Y, gw = k.kn.gw, still = k.kn.still;
  if (!still || Math.abs(sx - (c.sub?.x || 0)) > 1e-4 || Math.abs(sy - (c.sub?.y || 0)) > 1e-4) {
    if (Math.abs(sx) < 1e-4 && Math.abs(sy) < 1e-4) { if (c.sub) delete c.sub; } else if (c.sub) { c.sub.x = sx; c.sub.y = sy; } else c.sub = { x: sx, y: sy };
  }
  if (!still || Math.abs(p.hdg - (c.heading || 0)) > 0.006) c.heading = p.hdg;
  if (gw) { if (c.gw !== gw) c.gw = gw; } else if ('gw' in c) delete c.gw;
  if (k.kn.dk) { if (!c.dk) c.dk = 1; } else if ('dk' in c) delete c.dk;   // no power aboard: nothing of hers is lit
  const spd = knotSpeed(p), turn = p.r * 180 / Math.PI;
  if (spd > 0.02) { if (c.wake) { c.wake.spd = spd; c.wake.turn = turn; } else c.wake = { spd, turn }; } else if ('wake' in c) delete c.wake;
  WAY = Math.abs(p.u) / TILE_M;
  return true;
}
let WAY = 0;   // the last ship's speed through the water, tiles a second: what her roll is worked out with (setYachtWay)
export const shipWay = () => WAY;

// Every ship in a map window (`map[row][col]`, its middle the tile gx, gy). Where they are in it is found once a map.
const FOUND = new WeakMap();
function cellsIn(map) {
  let at = FOUND.get(map);
  if (!at) { at = []; for (let j = 0; j < map.length; j++) { const row = map[j]; if (row) for (let i = 0; i < row.length; i++) if (row[i]?.mark === 'yacht') at.push([i, j]); } FOUND.set(map, at); }
  return at;
}
export function sailShips(map, gx, gy, now = shipNow()) {
  if (!map?.length) return 0;
  const r = (map.length - 1) / 2; let n = 0;
  for (const [i, j] of cellsIn(map)) if (sailCell(map[j][i], gx + i - r, gy + j - r, now)) n++;
  return n;
}
// THE SHIP WHOSE TILE THAT IS NOW, whichever cell of the window she's still written on: { c, x, y, sub }, `x`, `y` exactly
// where she is and `sub` that much off the tile asked about. ⚠ Anything on foot asks this, never the cell at the tile:
// she's sailed off that one, or in from another, since the window was sent.
export function shipAt(map, gx, gy, wx, wy) {
  if (!map?.length) return null;
  const r = (map.length - 1) / 2;
  for (const [i, j] of cellsIn(map)) {
    const c = map[j][i], x = gx + i - r + (c.sub?.x || 0), y = gy + j - r + (c.sub?.y || 0);
    if (Math.round(x) === wx && Math.round(y) === wy) return { c, x, y, sub: { x: x - wx, y: y - wy } };
  }
  return null;
}
// The ships within `r` tiles of a point: [{ c, x, y, gx, gy }], `gx`, `gy` the tile she's on
export function shipsNear(map, gx, gy, ax, ay, r = 1.5) {
  const out = [];
  if (!map?.length) return out;
  const R = (map.length - 1) / 2;
  for (const [i, j] of cellsIn(map)) {
    const c = map[j][i], x = gx + i - R + (c.sub?.x || 0), y = gy + j - R + (c.sub?.y || 0);
    if (Math.max(Math.abs(x - ax), Math.abs(y - ay)) <= r) out.push({ c, x, y, gx: Math.round(x), gy: Math.round(y) });
  }
  return out;
}
// The one a room belongs to (its bundle's `ship`, the vessel's own zone id)
export function shipOf(map, gx, gy, id) {
  if (!map?.length) return null;
  const r = (map.length - 1) / 2;
  for (const [i, j] of cellsIn(map)) { const c = map[j][i]; if (!id || !c.kn || c.kn.id === id) return { c, x: gx + i - r + (c.sub?.x || 0), y: gy + j - r + (c.sub?.y || 0) }; }
  return null;
}
// And the ones on the far list, as windshield.js farShips makes them cells: [{ x, y, c }]
export function sailFar(list, now = shipNow()) {
  for (const t of list) if (t.c.kn) sailCell(t.c, t.x, t.y, now);
}
