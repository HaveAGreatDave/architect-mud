// ROOM · WHERE A ROOM STANDS AT A RINK OR A BALLPARK. The sums behind room-rink.js, on their own so a check can run them
// without the TV: a room's placement as functions, its box as each arena leaves it out, whose placement a room with none
// of its own borrows, and which boxes are cut. The frames are explained at the top of room-rink.js.
import { FT_PER_M, roomLayout } from '../../../shared/room-layout.js';

const DEG = Math.PI / 180;
// how far round the room's box reaches, metres: its walls, and a little over the floor and under the ceiling
const WALL = 0.2, OVER = 0.3;

/** The placement as functions: a point in the room's own frame (u, v, y) to the sheet's feet, and a direction. */
export function rinkFrame(rink) {
  if (!rink || !Array.isArray(rink.at)) return null;
  const a = (Number(rink.look) || 0) * DEG, F = [Math.sin(a), Math.cos(a)], R = [Math.cos(a), -Math.sin(a)];
  const [X, Y] = rink.at, ice = Number(rink.ice) || 0;
  return {
    point: (u, v, y) => [X + (R[0] * u - F[0] * v) * FT_PER_M, Y + (R[1] * u - F[1] * v) * FT_PER_M, (ice + y) * FT_PER_M],
    dir: (du, dv, dy) => [R[0] * du - F[0] * dv, R[1] * du - F[1] * dv, dy],
  };
}
/** A room's box in the sheet's feet, [x0, y0, z0, x1, y1, z1], from its front wall's inner face back. `Lx` is the
 *  room's layout and `toRink` a point in the Stage's world to the sheet's feet. */
export function rinkBox(Lx, toRink) {
  const S = Lx?.spec;
  if (!S || !toRink) return null;
  const hw = (S.w || 4) / 2 + WALL, D = (S.d || 5) + WALL, H = (S.h || 2.6) + OVER;
  const ps = [[-hw, 0], [hw, 0], [-hw, D], [hw, D]].flatMap(([u, v]) => [toRink(Lx.world(u, v, -OVER)), toRink(Lx.world(u, v, H))]);
  const lo = [0, 1, 2].map((i) => Math.min(...ps.map((p) => p[i]))), hi = [0, 1, 2].map((i) => Math.max(...ps.map((p) => p[i])));
  return [...lo, ...hi].map((x) => Math.round(x * 100) / 100);
}
// THE BALLPARK'S OWN FRAME (diamond/geo.js: feet, home at the origin, x toward third, y up, z to centre) from the one a
// room is placed in (x toward first, y to centre, z up): a point or a direction, and a heading.
export const FIELD = { point: (p) => [-p[0], p[2], p[1]], yaw: (d) => Math.atan2(-d[0], d[1]), pitch: (d) => Math.atan2(d[2], Math.hypot(d[0], d[1])) };
/** A room's box as the ballpark leaves it out (gl/ballpark.js setCut): the middle of its front wall on the floor, the
 *  way that wall faces and its size, in the field's feet. */
export function fieldBox(Lx, toRink) {
  const S = Lx?.spec;
  if (!S || !toRink) return null;
  const at = toRink(Lx.world(0, 0, 0)), back = toRink(Lx.world(0, 1, 0)), r = (x) => Math.round(x * 1000) / 1000;
  return { at: FIELD.point(at).map(r), yaw: r(FIELD.yaw([at[0] - back[0], at[1] - back[1]])),
    w: r(((S.w || 4) + 2 * WALL) * FT_PER_M), d: r(((S.d || 5) + WALL) * FT_PER_M), h: r(((S.h || 2.6) + OVER) * FT_PER_M) };
}
/** The boxes left out of the stands for a room drawn from placement `f` (gl/ballpark.js takes two): its own, and the one
 *  its opening's in, or with a placement of its own the one through a level doorway. `near`: the rooms round it at the
 *  rink. ⚠ Never one joined by a stair: the Club is under the seats below the Press Box window, and with its box out too,
 *  a foot and a half further forward than the plan has it, you'd look down through the stand to the field. Neither
 *  window can be seen up or down the well, so nothing is lost. */
export function fieldCuts(room, f, near) {
  const level = (n) => (room.spec.openings || []).some((o) => o.to === n.zone && o.wall !== 'floor' && o.wall !== 'ceiling');
  const list = near.filter(f.zone ? (n) => n.zone === f.zone : level);
  return [fieldBox(room, f.toRink), ...list.map((n) => fieldBox(roomLayout(n.spec, []), f.toRink))].filter(Boolean).slice(0, 2);
}
// Where a room is at the rink: its own placement, or a neighbour's carried into it, one for each neighbour that has one
// (a passage with an opening on the field at each end is placed through whichever is in front of you). { L (the layout
// whose frame the rink is given in), T (rinkFrame), sport, toRink (a world point to the sheet's feet), door (the doorway
// to the neighbour, in this room's frame, when it's borrowed), zone }. Empty when nothing here stands at a rink.
export function placementsOf(L, neighbours) {
  const one = (ref, rink, n) => {
    const T = rinkFrame(rink);
    if (!T) return null;
    const door = n ? (L.spec.openings || []).find((o) => o.to === n.zone && o.wall !== 'floor' && o.wall !== 'ceiling') || null : null;
    return { L: ref, T, sport: rink.sport || 'hockey', toRink: (p) => { const q = ref.local(p); return T.point(q[0], q[1], q[2]); }, door, zone: n?.zone || null };
  };
  if (L?.spec?.rink) return [one(L, L.spec.rink, null)].filter(Boolean);
  const out = (neighbours || []).filter((n) => n.spec?.rink).map((n) => one(roomLayout(n.spec, []), n.spec.rink, n)).filter(Boolean);
  // one sport a room: a view of one can't turn into the other's
  const same = out.filter((f) => f.sport === out[0].sport), level = same.filter((f) => f.door);
  // ⚠ a ballpark's rooms each stand where the park says, not where the building's plan does, so only a level doorway
  // lends its view: the Concourse has the Stands through a door and the Club up a stair, which counted as always in the
  // picture, and the doorway to the Stands was drawn from the Club's place for good once it had been
  return same[0]?.sport === 'baseball' && level.length ? level : same;
}
