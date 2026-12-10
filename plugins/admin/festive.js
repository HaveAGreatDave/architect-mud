// The festive dressing: lights strung across the city's streets, a big tree in the central park and
// snowmen in the parks, switched on and off by staff with `sysop festive on|off` (or the Admin app).
// The client draws all of it (client/shared/festive.js says where); the server only keeps whether it's
// on, as the `festive` world flag so it survives a restart, and tells every client when it changes
// and each player as they log in. One message, `{ type: 'festive', on }`; nothing per tick.
import { on } from '../../server/engine/events.js';
import { getFlag, setFlag } from '../../server/engine/flags.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { getAllLivePlayers, getAllRegions, getLivePlayer, getZone, regionForZone } from '../../server/engine/world.js';
import { logActivity } from '../../server/models/db.js';

let active = false;
// read once at boot; a failure (no DB in a test) leaves it off
getFlag('world', 'festive').then((v) => { active = v === 'true'; }).catch(() => {});

on('player.login', ({ id } = {}) => { if (id && active) sendToPlayer(id, { type: 'festive', on: true }); });

// Photo mode's greeting card (client/game/js/photo-mode.js) takes its words from the region's
// `photo_card` content: the player's own region, or the first region that has one. Interiors
// carry no region, hence the fallback. RAM only, once per login.
on('player.login', ({ id } = {}) => {
  if (!id) return;
  const own = regionForZone(getZone(getLivePlayer(id)?.current_zone))?.photo_card;
  const card = own || getAllRegions().find((r) => r.photo_card)?.photo_card;
  if (card) sendToPlayer(id, { type: 'photo_card', card });
});

export function festiveView() { return { active }; }

export async function setFestive(player, want) {
  if (want === active) return { ok: true, message: want ? 'The city is already lit for the holidays.' : 'The festive lights are already down.' };
  active = want;
  try { await setFlag('world', 'festive', want ? 'true' : 'false'); } catch (e) { console.error('[admin] festive flag:', e.message); }
  for (const p of getAllLivePlayers()) if (p?.id) sendToPlayer(p.id, { type: 'festive', on: want });
  logActivity('admin_cmd', player.handle, null, `festive ${want ? 'on' : 'off'}`);
  return { ok: true, message: want
    ? 'Festive on. Lights go up over the streets, the tree in the park is lit and the snowmen are out.'
    : 'Festive off. The lights come down and the snowmen are cleared away.' };
}

export function festiveText() { return `<b>Festive:</b> ${active ? 'on' : 'off'}`; }
