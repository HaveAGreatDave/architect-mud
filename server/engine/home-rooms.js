// The rooms of somebody's home.
//
// `home_zone` is one room. A home with more than one says so on the others: `flags.private_to` holds
// the home's own zone id (plugins/residency gates a flat's private floors by the same flag), and the
// ones you live in are dwellings too, so a hall or a lift landing isn't one. Anything asking "are they
// at home?" asks isHomeOf, never `home_zone === zoneId`, or somebody upstairs in their own flat reads
// as out. Sync and query-free: home life, the AI tick and the move path all ask it.

import { world, getZone } from './world.js';
import { isDwellingZone } from './zone-tags.js';

/** Is this zone the NPC's home, any room of it? */
export function isHomeOf(npc, zoneId) {
  const home = npc?.home_zone;
  if (!home || !zoneId) return false;
  if (zoneId === home) return true;
  const z = getZone(zoneId);
  return z?.flags?.private_to === home && isDwellingZone(z);
}

const KEEP_MS = 5 * 60_000;   // the zones change only with content
let byHome = null, builtAt = 0;

/** Every room of the NPC's home you'd live in, their home_zone first. */
export function homeRoomsOf(npc) {
  const home = npc?.home_zone;
  if (!home || !getZone(home)) return [];
  if (!byHome || Date.now() - builtAt > KEEP_MS) {
    byHome = new Map(); builtAt = Date.now();
    for (const [id, z] of world.zones) {
      const root = z.flags?.private_to;
      if (!root || root === id || !isDwellingZone(z)) continue;
      if (!byHome.has(root)) byHome.set(root, []);
      byHome.get(root).push(id);
    }
  }
  return [home, ...(byHome.get(home) || [])];
}

export const _test = { reset: () => { byHome = null; } };
