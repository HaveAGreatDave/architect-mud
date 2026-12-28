// THE DOORWAYS BETWEEN A BUILDING'S ROOMS, and which of them have a door. Shared by fit-room-doors.mjs, which gives the
// bare ones a door, and scripts/client/door-sight.mjs, which fails on one that's left. Pure: rows in, no file or DB read.
//
// A doorway with no door row can still have a door of its own, and isn't bare:
//   an open wall (`whole`), and the way into a room's own wing, which are one room cut in two
//   a lift, whose doors are the car's
//   a box with a ticket on it (`flags.ticketed`, plugins/stands): its door sells you the way in
//   a room in the void (the intro's): its way on is cut out of the dark when it's time, and isn't there till then

export const pairOf = (a, b) => [a, b].sort().join('|');

// A door row on every link that has one: pair -> the row
export const doorRows = (doors) => new Map(doors.filter((d) => d.target_zone).map((d) => [pairOf(d.zone_id, d.target_zone), d]));

// Whether doorway `d` of `plan` (building-graph.js buildingLayout) is one that never takes a door row.
export function ownDoor(d, plan, byId, specOf) {
  const A = byId.get(d.from), B = byId.get(d.to), ra = A?.flags?.room, rb = B?.flags?.room;
  if (d.whole || d.sides[d.from]?.whole || ra?.wing_of === d.to || rb?.wing_of === d.from) return 'one room';
  if (plan.lifts?.[d.from] || plan.lifts?.[d.to]) return 'a lift';
  if ((A?.flags?.ticketed || null) !== (B?.flags?.ticketed || null)) return 'a ticket door';
  if (specOf(A)?.void && specOf(B)?.void) return 'the void';
  return null;
}

// The doorways of a building with nothing in them: [{ from, dir, to, w }], `w` metres wide
export function bareDoorways(plan, rows, byId, specOf) {
  return plan.doors.filter((d) => d.kind === 'door' && plan.rooms[d.from] && plan.rooms[d.to] && !rows.has(pairOf(d.from, d.to)) && !ownDoor(d, plan, byId, specOf))
    .map((d) => ({ from: d.from, dir: d.dir, to: d.to, w: +(d.sides[d.from].b - d.sides[d.from].a).toFixed(2) }));
}
