// THE VEIL: places that aren't on anybody's chart, and what can't be seen from where you are.
//
// The engine knows nothing about cloaks. A plugin that hides a place registers two answers here, and every reader that lists
// places or sends a view asks: the flight sim's window, contacts and nav lists, the minimap, the World Map, gps, the people
// in the street. So a hidden place is stated once, and a new view that asks `veiled` hides it with nothing else to do.
//
// ⚠ SYNC AND QUERY-FREE. These sit on the paths that send a window every second or two; back them with RAM.

const veils = [];

/**
 * @param {{ chart?: (flags: object, viewer: object|null) => boolean, sight?: (x, y, vx, vy) => boolean }} v
 *   chart: this tile, by its flags, is on no map or list (`viewer`, a live player, may be somebody who's there).
 *   sight: what stands at (x, y) can't be seen from (vx, vy), in world tiles.
 */
export function registerVeil(v) { veils.push(v); return () => { const i = veils.indexOf(v); if (i >= 0) veils.splice(i, 1); }; }

/** Is this tile (a zone or a surface cell) left off every map, list and directory `viewer` is shown? */
export function uncharted(tile, viewer = null) {
  const f = tile?.flags;
  if (!f) return false;
  for (const v of veils) if (v.chart?.(f, viewer)) return true;
  return false;
}
/** The same for a whole region, by id. */
export const unchartedRegion = (id, viewer = null) => uncharted({ flags: { region_id: id } }, viewer);

/** Is what stands at (x, y) hidden from an eye at (vx, vy)? */
export function veiled(x, y, vx, vy) {
  for (const v of veils) if (v.sight?.(x, y, vx, vy)) return true;
  return false;
}
