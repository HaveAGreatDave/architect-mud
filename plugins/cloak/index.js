// The cloak over Blackdamp (docs/proposals/blackdamp.md). The sums are client/shared/cloak.js, shared with the page; this is
// what the server does with them: it registers the camp with the engine's veil (server/engine/veil.js), so no map, list,
// radar or view from outside the ring is sent anything in it, and it says in words what the 3-D view shows.
//
// RAM only. Nothing here is a clock of its own: the tear is the mountain's eruption, which everybody works out alike, so the
// tick does nothing but notice that one has begun or ended and tell whoever is near.
import { getZone, world, registerMinimapNodeFilter } from '../../server/engine/world.js';
import { registerVeil, uncharted } from '../../server/engine/veil.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { schedule } from '../../server/engine/scheduler.js';
import { on } from '../../server/engine/events.js';
import { CLOAKS, cloakHides, cloakOpen, inRing, setDown, isDown } from '../../client/shared/cloak.js';

const BY_REGION = new Map(CLOAKS.map((c) => [c.region, c]));
const NEAR = 14;      // tiles from the middle a tear is worth a line in text
const AHEAD = 4;      // and how far outside the posts you can tell something's there

registerVeil({
  chart: (flags, viewer) => BY_REGION.has(flags.region_id) && getZone(viewer?.current_zone)?.flags?.region_id !== flags.region_id,
  sight: (x, y, vx, vy) => { for (const c of CLOAKS) if (cloakHides(c, x, y, vx, vy, Date.now())) return true; return false; },
});
registerMinimapNodeFilter((zone, viewer) => !uncharted(zone, viewer));

// ── In words ──
export const SAYS = {
  ahead: 'The air ahead shivers like the air over a stove. There\'s nothing behind it but more ash.',
  torn: 'The shivering air ahead has torn open. Three black buildings and a mast stand where there was nothing.',
  inside: 'Outside the ring of posts the country swims a little, as if you were looking at it through running water.',
  insideTorn: 'The shimmer round the ring is in rags. Anybody out on the flats could see you.',
};
const TEARS = {
  out: ['The mountain goes up with a crack you feel in your chest. Ahead of you the air tears like wet paper, and there are black buildings behind it.', 'The tear in the air closes over. There\'s nothing there but ash.'],
  in: ['The mountain goes up. Every post in the ring howls at once and the shimmer comes apart in rags.', 'The howling drops back to a hum and the shimmer closes over the camp.'],
};

// ...and when it's been switched off, or on again, with no mountain in it
const OFF = {
  out: ['The air ahead goes slack, like a sail with the wind gone out of it. There are black buildings behind it, and nothing is hiding them.', TEARS.out[1]],
  in: ['The posts stop humming, one after another round the ring. The shimmer slides down off the camp and is gone.', 'The posts pick up their hum, one after another, and the shimmer climbs back over the camp.'],
};
const cut = new Map();   // cloak id -> { at, back }, as this server switched it
/** What the page needs to draw one that's been switched: how long ago, since its clock isn't ours. */
const cutMsg = (c, now = Date.now()) => { const d = cut.get(c.id); return d && { type: 'cloak_state', id: c.id, ago: now - d.at, back: d.back == null ? null : now - d.back }; };
/** Switch a cloak off, or back on (plugins/blackdamp, when the plant stops). Every page is told, and the tick says it in words. */
export function dropCloak(id, down, now = Date.now()) {
  const c = CLOAKS.find((k) => k.id === id); if (!c || isDown(id) === !!down) return false;
  const d = down ? { at: now, back: null } : { at: cut.get(id)?.at ?? now, back: now };
  cut.set(id, d); setDown(id, d.at, d.back);
  for (const [pid] of world.players) sendToPlayer(pid, cutMsg(c, now));
  return true;
}
on('player.login', ({ id }) => { for (const c of CLOAKS) if (isDown(c.id)) sendToPlayer(id, cutMsg(c)); });

/** What somebody on this tile is told about a cloak, or null. */
export function cloakLine(zone, now = Date.now()) {
  const c = BY_REGION.get(zone?.flags?.region_id);
  if (!c || zone.map_id !== 'map_world' || zone.grid_x == null) return null;
  const open = cloakOpen(c, now);
  if (inRing(c, zone.grid_x, zone.grid_y)) return open ? SAYS.insideTorn : SAYS.inside;
  return Math.hypot(zone.grid_x - c.x, zone.grid_y - c.y) <= c.r + AHEAD ? (open ? SAYS.torn : SAYS.ahead) : null;
}
export const hooks = { 'zone.describeRoom': (zone) => cloakLine(zone) };

const was = new Map();   // cloak id -> whether it was open at the last tick
export function tick(now = Date.now(), send = sendToPlayer) {
  for (const c of CLOAKS) {
    const open = cloakOpen(c, now), prev = was.get(c.id);
    was.set(c.id, open);
    if (prev === undefined || prev === open) continue;
    for (const [pid, p] of world.players) {
      const z = getZone(p?.current_zone);
      if (z?.map_id !== 'map_world' || z.grid_x == null || Math.hypot(z.grid_x - c.x, z.grid_y - c.y) > NEAR) continue;
      send(pid, { type: 'output', message: (cut.has(c.id) && now - Math.max(cut.get(c.id).at, cut.get(c.id).back || 0) < 6000 ? OFF : TEARS)[inRing(c, z.grid_x, z.grid_y) ? 'in' : 'out'][open ? 0 : 1] });
    }
  }
}
schedule('1s', () => tick());
