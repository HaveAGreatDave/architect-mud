// Where somebody out for a wander may head: the world map's tiles, filed by position.
//
// HAVE_LIFE (ai-behaviour.js) used to walk all 18,000 zones each time one NPC picked
// somewhere to go, which was a third of the AI pass (2026-12-24). The list is built once
// and kept for five minutes, since what's on it only changes with a build or a spawn edit.
//
// ⚠ WATER IS OFF IT. The road search never routes onto a tile that isn't `routable`, so an
// NPC that drew one searched the whole city, failed, and drew again on the next tick.
import { world, propsOf, exitsVersion, isEnterableFacade } from './world.js';
import { isSanctuary } from './zone-tags.js';
import { zoneDanger, DANGER_RANK } from './danger.js';

const KEEP_MS = 5 * 60_000;
const CELL = 16;   // tiles across a bucket
const key = (cx, cy) => cx * 100_003 + cy;

let pools = null;

function build() {
  const make = () => ({ all: [], cells: new Map() });
  const open = make(), safe = make();
  for (const [id, z] of world.zones) {
    if (z.map_id !== 'map_world') continue;
    if (z.flags?.is_interior || z.flags?.is_apartment) continue;
    if (!propsOf(id).routable) continue;
    // Never TARGET an enterable facade: forwarding would strand the wanderer in the
    // lobby with zoneId === patrolTarget never true (walking through one mid-path is
    // fine and self-heals).
    if (isEnterableFacade(z)) continue;
    const x = z.grid_x, y = z.grid_y;
    const cell = Number.isFinite(x) && Number.isFinite(y) ? key(Math.floor(x / CELL), Math.floor(y / CELL)) : null;
    const add = (p) => {
      p.all.push(id);
      if (cell === null) return;
      let c = p.cells.get(cell);
      if (!c) p.cells.set(cell, c = []);
      c.push({ id, x, y });
    };
    if (isSanctuary(z)) add(safe);
    if (DANGER_RANK[zoneDanger(z)] < DANGER_RANK.high) add(open);
  }
  return { open, safe, version: exitsVersion(), until: Date.now() + KEEP_MS };
}

/**
 * The ids somebody standing at `at` ({grid_x, grid_y}) may wander to: those within `radius`
 * tiles, or every tile there is when none are (docs/ai-behaviour.md "A wander has to come
 * back"). `safeOnly` keeps them to sanctuaries.
 */
export function wanderTiles(at, radius, safeOnly = false) {
  if (!pools || Date.now() > pools.until || pools.version !== exitsVersion()) pools = build();
  const pool = safeOnly ? pools.safe : pools.open;
  const ax = at?.grid_x, ay = at?.grid_y;
  if (!Number.isFinite(ax) || !Number.isFinite(ay)) return pool.all;
  const near = [];
  for (let cx = Math.floor((ax - radius) / CELL); cx <= Math.floor((ax + radius) / CELL); cx++) {
    for (let cy = Math.floor((ay - radius) / CELL); cy <= Math.floor((ay + radius) / CELL); cy++) {
      for (const t of pool.cells.get(key(cx, cy)) || []) {
        if (Math.max(Math.abs(t.x - ax), Math.abs(t.y - ay)) <= radius) near.push(t.id);
      }
    }
  }
  return near.length ? near : pool.all;
}
