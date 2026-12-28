// Where there is to go, and who likes going where.
//
// A place is a room or a park tile somebody could spend an hour in: { zone, kind, x, y }, x and y being
// its tile on the world map. Bars and lounges come from whoever runs them (the sync `npc.hangouts` hook,
// plugins/patrons); a sports venue's seats are a room carrying `flags.stands`; the rest are the entry
// rooms of buildings whose `building_type` is listed here, and the parks. Built from RAM and kept a while.

import { world, getZone, isEnterableFacade, getMapByParentZone, frontDoorOf, resolveLanding } from '../../server/engine/world.js';
import { gatherHookSync } from '../../server/engine/plugins.js';
import { isDwellingZone } from '../../server/engine/zone-tags.js';
import { hash } from '../../client/shared/npc-day.js';

// kind -> the hours it's any good (game clock; past 24 is after midnight) and how often it's picked.
// A bar's hours are plugins/patrons' evening, so there's somebody to seat them.
const KINDS = {
  bar: { hours: [19, 26], weight: 4 },
  lounge: { hours: [19, 26], weight: 1 },
  food: { hours: [7, 23], weight: 2 },
  games: { hours: [12, 26], weight: 2 },
  cinema: { hours: [12, 24], weight: 2 },
  look: { hours: [10, 18], weight: 2 },
  gym: { hours: [6, 21], weight: 1 },
  chapel: { hours: [8, 20], weight: 0.5 },
  park: { hours: [7, 21], weight: 3 },
  game: { hours: [0, 24], weight: 0 },   // only while one's on, and picked for itself (index.js)
  haunt: { hours: [0, 24], weight: 0 },  // an authored favourite
};
const MEALS = [[12, 14], [18, 20]], MEAL_WEIGHT = 5;

const TYPE_KIND = {
  coffee_shop: 'food', diner: 'food', noodle_bar: 'food', chip_shop: 'food', frank_stand: 'food', soup_kitchen: 'food',
  casino: 'games', pool_hall: 'games', amusements: 'games', bookmaker: 'games',
  cinema: 'cinema', concert_hall: 'look', museum: 'look', winter_garden: 'look', pavilion: 'look', comic_shop: 'look', dept_store: 'look',
  gym: 'gym', church: 'chapel', asc_shrine: 'chapel',
};

// What a sort of person leans towards when their favourites are drawn. Anything not named counts 1.
const TASTE = {
  preacher: { chapel: 8 }, cult_member: { chapel: 8 }, gambler: { games: 6 }, labourer: { bar: 3, food: 2 }, gruff: { bar: 3, games: 2 },
  scientist: { look: 4 }, professional: { look: 3, food: 2 }, corporate: { bar: 2, look: 2 }, quiet: { park: 4, look: 2 }, stoic: { gym: 3, park: 2 },
  chatty: { food: 3, bar: 2 }, lowlife: { bar: 3, games: 3 }, guard: { gym: 3, bar: 2 }, mercenary: { gym: 2, bar: 3 },
};

export const REACH = 18;            // tiles from home they'll go for an ordinary trip
export const FAVOURITES = 3;
const KEEP_MS = 10 * 60_000;

let built = null, builtAt = 0;
const favs = new Map();             // npcId -> { at: builtAt, list }

function build(anchorOf) {
  const out = [];
  for (const [id, z] of world.zones) {
    const f = z.flags || {};
    if (f.no_patrons || f.private_to || f.residents_only || isDwellingZone(z)) continue;
    if (f.stands) { const a = anchorOf(z); out.push({ zone: id, kind: 'game', x: a?.grid_x, y: a?.grid_y }); continue; }
    if (z.map_id !== 'map_world') continue;
    if (f.terrain === 'park' && !f.is_building) { out.push({ zone: id, kind: 'park', x: z.grid_x, y: z.grid_y }); continue; }
    const kind = TYPE_KIND[f.building_type];
    if (!kind || !isEnterableFacade(z)) continue;
    const room = getMapByParentZone(id)?.entry_zone_id, rf = getZone(room)?.flags;
    if (!rf || rf.no_patrons || rf.private_to || rf.residents_only) continue;
    out.push({ zone: room, kind, x: z.grid_x, y: z.grid_y, facade: id });
  }
  return out;
}

/** Every place there is. With `npc`, only those that would have them now (a bar that's full or has barred them isn't offered). */
export function placesFor(npc, anchorOf) {
  if (!built || Date.now() - builtAt > KEEP_MS) { built = build(anchorOf); builtAt = Date.now(); }
  const hang = gatherHookSync('npc.hangouts', { npc, anchorOf }).filter((h) => h?.zone && KINDS[h.kind]);
  const taken = new Set(hang.map((h) => h.zone));
  return [...hang, ...built.filter((p) => !taken.has(p.zone))];
}

export const inReach = (p, home, r = REACH) => Number.isFinite(p.x) && Number.isFinite(home?.grid_x)
  && Math.max(Math.abs(p.x - home.grid_x), Math.abs(p.y - home.grid_y)) <= r;

/** Open at this hour, with a front door that isn't locked. */
export function openAt(p, hour) {
  const [from, to] = KINDS[p.kind].hours;
  if (!((hour >= from && hour < to) || hour + 24 < to)) return false;
  const door = p.facade && frontDoorOf(getZone(p.facade));
  return !(door && door.hp > 0 && door.lock_state === 'locked');
}

/** Is a game being played at this venue now? */
export const gameOn = (p) => gatherHookSync('venue.lit', { x: p.x, y: p.y }).some((r) => r && r.on);

export function weightOf(p, hour) {
  if (p.kind === 'food' && MEALS.some(([a, b]) => hour >= a && hour < b)) return MEAL_WEIGHT;
  return KINDS[p.kind].weight;
}

/** One of `list` by weight, off `r` in 0..1. A kind's weight is shared out over its places, so sixty park tiles don't swamp one cinema. */
export function pickBy(list, r, weight) {
  const n = {};
  for (const p of list) n[p.kind] = (n[p.kind] || 0) + 1;
  const w = list.map((p) => weight(p) / n[p.kind]), total = w.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  let left = r * total;
  for (let i = 0; i < list.length; i++) if ((left -= w[i]) < 0) return list[i];
  return list[list.length - 1];
}

/**
 * Somebody's favourite spots: what an author gave them (`flags.haunt_zones`, `flags.haunt_zone`), or
 * FAVOURITES places near home drawn off their id, leaning to what their sort of person likes.
 */
export function favouritesOf(npc, home, anchorOf) {
  const own = Array.isArray(npc.flags?.haunt_zones) ? npc.flags.haunt_zones : npc.flags?.haunt_zone ? [npc.flags.haunt_zone] : [];
  if (own.length) return own.filter((z) => getZone(z)).map((z) => ({ zone: resolveLanding(z) || z, kind: 'haunt' }));
  const kept = favs.get(npc.id);
  if (kept && kept.at === builtAt && kept.home === npc.home_zone) return kept.list;
  const taste = TASTE[npc.flags?.personality] || {}, list = [];
  let pool = placesFor(null, anchorOf).filter((p) => KINDS[p.kind].weight > 0 && inReach(p, home));
  for (let i = 0; i < FAVOURITES && pool.length; i++) {
    const p = pickBy(pool, hash(`${npc.id}:fav:${i}`), (q) => KINDS[q.kind].weight * (taste[q.kind] || 1));
    list.push(p);
    pool = pool.filter((q) => q.zone !== p.zone && (q.kind !== p.kind || pool.every((o) => o.kind === p.kind)));
  }
  favs.set(npc.id, { at: builtAt, home: npc.home_zone, list });
  return list;
}

export const _test = { KINDS, TYPE_KIND, reset: () => { built = null; favs.clear(); } };
