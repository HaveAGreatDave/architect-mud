import { world, propsOf, exitsVersion } from './world.js';
import { neighborZoneIds } from './exits.js';

// Can a route cross this tile? The resolved `routable` property answers it — terrain
// water presets it false, and a tile overrides it either way (a frozen bay is water
// you CAN walk). Asking the capability instead of the paint is the point:
// docs/proposals/terrain-property-presets.md.
//
// This used to test a `flags.water` boolean that had been migrated away and sat on no
// row, so both checks below were silently no-ops and routes crossed a 945-tile basin.
function isBlocked(zone) { return !!zone && !propsOf(zone.id).routable; }

// A walkable street tile: an actual road/runway surface, or a tagged artery. These are
// the tiles a route should hug. Building facades, interiors, plazas and lots are not.
function isRoadZone(zone) {
  const f = zone?.flags || {};
  return /^(road_|runway_)/.test(f.icon || '') || !!f.artery;
}
// Cost to ENTER a zone in the road-preferring search. Roads are cheap so the route sticks
// to the street grid; buildings/interiors are dear so the path only touches them at the
// unavoidable origin and destination. Returns Infinity for tiles a walker can't stand on
// (open water) so they're never routed through.
function stepCost(zone) {
  if (!zone) return 8;
  const f = zone.flags || {};
  if (isBlocked(zone)) return Infinity;
  if (isRoadZone(zone)) return 1;
  if (f.street_life) return 2;          // outdoor street tile that isn't a marked road
  if (f.facade || f.is_building) return 60;   // a building face — endpoints only
  return 10;                            // interiors, plazas, lots, misc
}

// Path over the zone.exits adjacency graph, returning zone IDs from startId → targetId
// (inclusive), or null if unreachable. Crosses map boundaries freely — interior↔exterior
// traversal works because exits already encode those links.
//
// `roads: true` runs a road-preferring least-cost search (Dijkstra over stepCost) instead
// of plain BFS, so GPS routes stay on the street grid, leaving it only for the start/end
// building. `maxDistance` bounds the route in HOPS in both modes.
//
// `avoid` (a Set of zone ids) removes tiles from the search entirely — used by GPS
// auto-walk to route AROUND a tile whose entrance turned out to be blocked (a locked
// door, a gated apartment) instead of dead-ending at it. The target is never avoided,
// so "route to a tile behind a locked door" still resolves (and legitimately fails
// only when there's no other way in).
//
// Results without `avoid` are cached (see ROUTE_CACHE below): NPC AI asked for the
// same routes every 15 s tick and the searches were half the server's idle CPU.
export function findPath(startId, targetId, { maxDistance = 60, roads = false, avoid = null } = {}) {
  if (startId === targetId) return [startId];
  if (avoid?.size) return search(startId, targetId, maxDistance, roads, avoid);
  const key = `${roads ? 'r' : 'b'}${maxDistance}|${targetId}|`;
  const hit = cachedRoute(key, startId);
  if (hit !== undefined) return hit;
  const path = search(startId, targetId, maxDistance, roads, null);
  storeRoute(key, startId, path);
  return path ? path.slice() : null;
}

// ── Route cache ──────────────────────────────────────────────────────────────
// Exits are edited in place from many sites, so there's no "graph changed" event to
// key on. Entries expire instead, and a hit is reused only if its first step is
// still an exit of the start tile. A found route also caches each of its tails
// (every tail of a least-cost route is least-cost from that tile), so an NPC
// walking a route hits the cache on every step. Failures are cached longer: an
// NPC with no way to work used to rerun a 150-room search every tick.
const ROUTE_TTL_MS = 2 * 60_000;
const FAIL_TTL_MS = 5 * 60_000;
const ROUTE_CACHE_MAX = 20_000;
const routeCache = new Map();   // key + startId → { path, i, until } | { path: null, until }

function cachedRoute(key, startId) {
  const e = routeCache.get(key + startId);
  if (!e) return undefined;
  if (Date.now() > e.until) { routeCache.delete(key + startId); return undefined; }
  if (!e.path) return null;
  const next = e.path[e.i + 1];
  if (next !== undefined && !neighborZoneIds(world.zones.get(startId)).includes(next)) {
    routeCache.delete(key + startId);
    return undefined;
  }
  return e.path.slice(e.i);
}

function storeRoute(key, startId, path) {
  if (routeCache.size > ROUTE_CACHE_MAX) routeCache.clear();
  const now = Date.now();
  if (!path) { routeCache.set(key + startId, { path: null, until: now + FAIL_TTL_MS }); return; }
  const until = now + ROUTE_TTL_MS;
  for (let i = 0; i < path.length - 1; i++) routeCache.set(key + path[i], { path, i, until });
}

// Drop every cached route and the search graph. For anything that rewires the map wholesale (a content
// reload); a single exit edit is caught by the first-step check or the expiry.
export function clearRouteCache() { routeCache.clear(); graphVersion = -1; }

// ── The search graph ─────────────────────────────────────────────────────────
// A search used to look every tile up by its string id and sort its exits again at each
// step, which was most of what the NPC AI pass cost (2026-12-24). Each tile now has one
// record holding its neighbours' records and its step cost, made the first time a search
// reaches it, and a search keeps its working numbers on the records under its own `run`.
//
// The records are dropped when an authored exit or a zone is changed (exitsVersion), and
// every GRAPH_TTL_MS for the edits nothing announces (a flag, an icon). ⚠ A transient
// room's exits are rewired in place as the void walks grow, and an id with no zone yet may
// get one, so those two are `live`: read again by every search that reaches them.
const GRAPH_TTL_MS = 60_000;
let graph = new Map(), graphVersion = -1, graphUntil = 0, run = 0;

function readNode(n) {
  const zone = world.zones.get(n.id);
  n.live = !zone || world.transientZones.has(n.id);
  n.blocked = isBlocked(zone);
  n.step = stepCost(zone);
  n.next = zone ? neighborZoneIds(zone).map(nodeOf) : [];
}
// The record of a tile, unread until a search visits it (`next` null).
function nodeOf(id) {
  let n = graph.get(id);
  if (!n) graph.set(id, n = { id, live: true, blocked: false, step: 0, next: null, run: 0, cost: Infinity, hops: 0, from: null });
  return n;
}
// First touch in this search: read the tile if it needs it, and clear the last search's numbers.
function touch(n) {
  n.run = run;
  if (n.live) readNode(n);
  n.cost = Infinity; n.hops = 0; n.from = null;
}
function startSearch(startId) {
  const now = Date.now(), v = exitsVersion();
  if (v !== graphVersion || now > graphUntil) { graph = new Map(); graphVersion = v; graphUntil = now + GRAPH_TTL_MS; }
  run++;
  const s = nodeOf(startId);
  touch(s);
  s.cost = 0;
  return s;
}
function pathTo(node) {
  const path = [];
  for (let n = node; n; n = n.from) path.push(n.id);
  return path.reverse();
}

function search(startId, targetId, maxDistance, roads, avoid) {
  if (roads) return findRoadPath(startId, targetId, maxDistance, avoid);

  const queue = [startSearch(startId)];
  for (let i = 0; i < queue.length; i++) {
    const n = queue[i];
    if (n.id === targetId) return pathTo(n);
    if (n.hops >= maxDistance) continue;

    for (const m of n.next) {
      if (m.run === run && m.cost !== Infinity) continue;   // already queued
      if (avoid && m.id !== targetId && avoid.has(m.id)) continue;
      if (m.run !== run) touch(m);
      // Open water isn't standable — skip it even in the plain-BFS fallback so the
      // initial GPS line routes around the basin instead of cutting straight across
      // it (the target itself is exempt, matching the road search / avoid handling).
      if (m.id !== targetId && m.blocked) continue;
      m.cost = 1; m.hops = n.hops + 1; m.from = n;
      queue.push(m);
    }
  }
  return null;
}

// A tiny binary min-heap of [cost, record] pairs — the priority frontier for the road search.
// Keeps findRoadPath at O(E log V) so it's cheap enough for NPC AI to path every tick, not
// just an on-demand player GPS lookup. Lazy deletion: a node can be pushed more than once as
// cheaper routes to it are found; the pop loop skips entries whose cost is already stale.
class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(cost, node) {
    const a = this.a; a.push([cost, node]); let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; const t = a[p]; a[p] = a[i]; a[i] = t; i = p; }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last; const n = a.length; let i = 0;
      for (;;) { let s = i; const l = 2 * i + 1, r = l + 1;
        if (l < n && a[l][0] < a[s][0]) s = l;
        if (r < n && a[r][0] < a[s][0]) s = r;
        if (s === i) break; const t = a[s]; a[s] = a[i]; a[i] = t; i = s;
      }
    }
    return top;
  }
}

// Least-cost search that hugs the road grid (see stepCost), Dijkstra over a binary heap.
// `hops` tracks path length so `maxDistance` still bounds the route the same way BFS does.
// `avoid` (Set of zone ids, target exempt) prunes tiles from the frontier — see findPath.
function findRoadPath(startId, targetId, maxDistance, avoid = null) {
  const heap = new MinHeap(); heap.push(0, startSearch(startId));

  while (heap.size) {
    const [d, n] = heap.pop();
    if (n.id === targetId) return pathTo(n);
    if (d > n.cost) continue;   // stale heap entry — a cheaper one already settled this node
    if (n.hops >= maxDistance) continue;

    for (const m of n.next) {
      if (avoid && m.id !== targetId && avoid.has(m.id)) continue;
      if (m.run !== run) touch(m);
      const nd = d + m.step;                         // Infinity for water, so never cheaper
      if (nd < m.cost) {
        m.cost = nd; m.hops = n.hops + 1; m.from = n;
        heap.push(nd, m);
      }
    }
  }
  return null;
}

// BFS outward from origin, returning a Map<zoneId, distance> up to maxHops.
export function getZonesInRadius(originId, maxHops) {
  const reach = new Map([[originId, 0]]);
  const queue = [[originId, 0]];
  while (queue.length) {
    const [zoneId, dist] = queue.shift();
    if (dist >= maxHops) continue;
    const zone = world.zones.get(zoneId);
    if (!zone) continue;
    for (const neighborId of neighborZoneIds(zone)) {
      if (!reach.has(neighborId)) {
        reach.set(neighborId, dist + 1);
        queue.push([neighborId, dist + 1]);
      }
    }
  }
  return reach;
}
