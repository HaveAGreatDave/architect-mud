// WHERE A ROOM'S FURNITURE STANDS, judged against its ways through, its glass, its locks and itself. Shared by
// room-pieces.mjs, the gate and the sweep, and room-check.mjs, which looks at one room. Pure: a laid-out room in
// (roomLayout over layRows, in its building's view), a list of what's wrong out, each { kind, id, note }.
//
// Broken, in any room (`roomFaults`):
//   across    hung on a wall over a doorway in it (the TV in Solenne 6-A hung across the flat's front door)
//   blocks    stood on the floor in a doorway, WAY metres deep: you'd walk into it as you came in
//   glass     hung over the glass in a wall
//   reader    hung or tall over the lock reader beside a doorway
//   overlap   two pieces on the same stretch of wall (the floor is the room-stage gate's)
// Badly arranged, in a home (`homeFaults`):
//   unwatched  a set that nobody sitting or lying in the room is turned toward
//   away       the only set in the room, and none of its sofas turned to it
//   kitchen    the fridge, the sink and the cooker aren't together
//   chairless  a dining table with nothing to sit on at it, and a chair or a stool stood somewhere else
//   doorbed    a bed just inside the front door
//   adrift     a wardrobe, a fridge, a sink, a cooker, a cabinet or shelves stood out on the floor with nothing behind them
//   stray      a coffee table nobody sits near
//   infront    something stood in front of the set
//   shut       a seat or a doorway you can't walk to from the front door
import { facing, pieceBoxes, pieceHangs, hungSpan, waysIn, wallBehind, overDoorway, overReader, screenView, mayFaceScreen, WASH_FORMS } from '../../client/shared/room-layout.js';
import { watches, walkable } from '../../client/shared/room-home.js';

export const WAY = 0.65;         // how far into the room a doorway is kept clear, metres (room-layout.js WELL_CLEAR is the same)
const KITCHEN_REACH = 3.2;       // the furthest a fridge, a sink and a cooker stand from the next of them, middle to middle
const DOORBED = 1.2;             // how near the front door a bed may come

const over = (a, b, c, d, e = 0.01) => a < d - e && b > c + e;
const meets = (p, q, e = 0.01) => over(p[0], p[1], q[0], q[1], e) && over(p[2], p[3], q[2], q[3], e);

const grown = (b, g) => [b[0] - g, b[1] + g, b[2] - g, b[3] + g];
const flat = (p) => p.form === 'rug' || p.form === 'awning' || p.flat;
const near = (wall, S, a, b, deep) => (wall === 'front' ? [a, b, -0.5, deep] : wall === 'back' ? [a, b, S.d - deep, S.d + 0.5] : wall === 'left' ? [-S.w / 2 - 0.5, -S.w / 2 + deep, a, b] : [S.w / 2 - deep, S.w / 2 + 0.5, a, b]);

// how high it runs, off the floor
const heightOf = (p) => { if (pieceHangs(p)) return hungSpan(p); const y = (p.y0 || 0) + (p.rise || 0); return [y, y + p.h]; };
const sideways = (wall) => wall === 'left' || wall === 'right';
export function roomFaults(S, L) {
  const out = [], put = (kind, p, note) => out.push({ kind, id: p.id, name: p.name, note });
  const mine = L.placed.filter((p) => !p.annex && !p.on && !flat(p)), ways = waysIn(S), H = S.h || 2.6;
  // (gl/room-lock.js busyOn: anything tall within 0.7 m of the wall, or hung at the reader's height, and it goes elsewhere)
  const tall = mine.filter((p) => p.h > 1.2 && !pieceHangs(p));
  for (const p of mine) {
    if (pieceHangs(p)) {
      const wall = wallBehind(S, p), [y0, y1] = heightOf(p);
      if (!wall) continue;
      const q = pieceBoxes({ ...p, form: null })[0], [a, b] = sideways(wall) ? [q[2], q[3]] : [q[0], q[1]], w = overDoorway(S, p);
      if (w) put('across', p, `the doorway to ${w.to} on the ${wall} wall`);
      if (!S.windowless) for (const g of S.windows || []) if (g.wall === wall && over(a, b, g.a, g.b, 0.03) && over(y0, y1, g.y0 ?? 0, g.y1 ?? H, 0.03)) put('glass', p, `the ${g.kind} on the ${wall} wall`);
      const others = mine.filter((o) => o !== p && pieceHangs(o) && wallBehind(S, o) === wall);
      const busy = (c, d) => [...tall, ...others].some((o) => pieceBoxes(o).some((x) => meets(x, near(wall, S, c - 0.05, d + 0.05, 0.7), 0)));
      const r = w ? null : overReader(S, p, busy) && overReader(S, p, (c, d) => busy(c, d) || over(a, b, c - 0.05, d + 0.05, 0));
      if (r) put('reader', p, `the lock reader for ${r.to}`);
    } else {
      const box = pieceBoxes(p);
      for (const w of ways) if (box.some((q) => meets(q, near(w.wall, S, w.a, w.b, WAY)))) put('blocks', p, `the doorway to ${w.to} on the ${w.wall} wall`);
    }
  }
  // two things on one stretch of wall: both hung, or one hung and one tall enough to reach it
  mine.forEach((p, i) => {
    if (!pieceHangs(p)) return;
    const wall = wallBehind(S, p), P = pieceBoxes(p)[0], [y0, y1] = heightOf(p);
    mine.forEach((q, j) => {
      if (q === p || (pieceHangs(q) && (j <= i || wallBehind(S, q) !== wall))) return;
      const [z0, z1] = heightOf(q);
      if (over(y0, y1, z0, z1, 0.02) && pieceBoxes(q).some((b) => meets(P, b, 0.02))) put('overlap', p, `${q.id}`);
    });
  });
  return out;
}

export function homeFaults(S, L) {
  const out = [], put = (kind, p, note) => out.push({ kind, id: p.id, name: p.name, note });
  const mine = L.placed.filter((p) => !p.annex && !flat(p));
  const sets = mine.filter((p) => p.arche === 'screen'), rest = mine.filter((p) => p.arche === 'sofa' || p.arche === 'bench' || p.arche === 'bed' || (p.arche === 'seat' && p.form !== 'stool'));
  for (const t of sets) if (rest.length && !rest.some((s) => watches(s, t))) put('unwatched', t, `${rest.length} to sit or lie on, none turned to it`);
  const sofas = mine.filter((p) => p.arche === 'sofa');
  if (sets.length === 1 && sofas.length && !sofas.some((s) => watches(s, sets[0]))) put('away', sofas[0], `${sets[0].id}`);
  const cook = [mine.filter((p) => p.arche === 'cold'), mine.filter((p) => p.arche === 'sink' && !WASH_FORMS.includes(p.form)), mine.filter((p) => p.arche === 'hob')].flat();
  if (cook.length > 1) {
    // one group, each within reach of another
    const seen = new Set([cook[0]]);
    for (let grew = true; grew;) { grew = false; for (const p of cook) if (!seen.has(p) && [...seen].some((q) => Math.hypot(p.u - q.u, p.v - q.v) < KITCHEN_REACH)) { seen.add(p); grew = true; } }
    for (const p of cook) if (!seen.has(p)) put('kitchen', p, `away from ${cook[0].id}`);
  }
  const seats = mine.filter((p) => ['seat', 'bench', 'sofa'].includes(p.arche));
  for (const t of mine.filter((p) => p.arche === 'table' && p.form === 'dining')) {
    const at = seats.filter((s) => meets(pieceBoxes(s)[0], grown(pieceBoxes(t)[0], 0.45)));
    if (!at.length && seats.some((s) => s.arche === 'seat' && ['chair', 'stool'].includes(s.form) && !mine.some((o) => (o.arche === 'table' || o.arche === 'surface') && meets(pieceBoxes(s)[0], grown(pieceBoxes(o)[0], 0.45))))) put('chairless', t, 'a chair in the room, and none at it');
  }
  // against a wall, a partition or something else's back; a studio's own kitchen has the counter for a wall
  const hu = S.w / 2, back = (p) => { const [fu, fv] = facing(p.turn), u = p.u - fu * (p.d / 2 + 0.15), v = p.v - fv * (p.d / 2 + 0.15); return u < -hu || u > hu || v < 0 || v > S.d || (S.walls || []).some((q) => u > q[0] && u < q[1] && v > q[2] && v < q[3]) || mine.some((o) => o !== p && pieceBoxes(o).some((q) => u > q[0] && u < q[1] && v > q[2] && v < q[3])); };
  for (const p of mine) if ((['wardrobe', 'cold', 'sink', 'hob', 'store'].includes(p.arche) || p.form === 'vitrine') && !p.on && p.form !== 'crate' && !back(p)) put('adrift', p, `at ${p.u.toFixed(1)}, ${p.v.toFixed(1)}`);
  for (const t of mine.filter((p) => p.arche === 'table' && p.form === 'coffee')) if (seats.length && !seats.some((s) => meets(pieceBoxes(s)[0], grown(pieceBoxes(t)[0], 0.9)))) put('stray', t, 'nothing to sit on within 0.9 m of it');
  for (const t of sets) { const o = mine.find((p) => p !== t && !mayFaceScreen(p, t) && pieceBoxes(p).some((b) => meets(b, screenView(t)))); if (o) put('infront', o, t.id); }
  if (!walkable(L)) put('shut', { id: S.id || '-', name: 'the room' }, "somewhere in it can't be walked to from the front door");
  const door = waysIn(S).filter((w) => w.main);
  for (const b of mine.filter((p) => p.arche === 'bed')) for (const w of door) if (pieceBoxes(b).some((q) => meets(q, near(w.wall, S, w.a, w.b, DOORBED)))) { put('doorbed', b, `the door to ${w.to}`); break; }
  return out;
}
