// THE TOW TRUCK'S SIDE OF A RACER (server/engine/vehicle-access.js registerVehicleTow; plugins/towing has the clock, the
// fee and the verb). In the pound the row's `park_zone` is the pound's room and `custom_data.towed` holds the bill, which
// climbing in (seat.js mountRacer) and the yard's flatbed (lot.js recoverRacer) both ask for.

import { query } from '../../server/models/db.js';
import { getZone, getAllZones } from '../../server/engine/world.js';
import { registerVehicleTow, noteGone, towedFee } from '../../server/engine/vehicle-access.js';
import { isGarage, typeOf, myRacers } from './lot.js';
import { seated } from './index.js';

/** The bay's own name, and the street tile its door is on. */
const shedName = (z) => z.flags.truck_depot?.name || z.name;
const doorOf = (z) => getZone(z.flags.world_exit_zone || z.parent_zone) || z;

registerVehicleTow('racer', {
  // Any shed's door tile: a racer stopped there is at its garage
  kept: (zoneId) => getAllZones().some((z) => isGarage(z) && doorOf(z).id === zoneId),
  busy: (id) => [...seated.values()].includes(id),

  tow: async (v, lotId, bill) => {
    const { rows: [r] } = await query('SELECT type_id FROM podracers WHERE id = $1', [v.id]);
    if (!r) return null;
    const fee = bill(typeOf(r.type_id)?.price || 0);
    const { rowCount } = await query(
      `UPDATE podracers SET park_zone = $3, custom_data = (COALESCE(custom_data, '{}'::jsonb) - 'heading') || $4::jsonb WHERE id = $1 AND park_zone = $2`,
      [v.id, v.zoneId, lotId, JSON.stringify({ towed: { fee, at: Date.now(), from: v.zoneId } })]);
    if (!rowCount) return null;
    noteGone('racer', v.id);
    return { fee };
  },

  held: async (playerId, lotId) => (await myRacers(playerId)).filter((r) => r.park_zone === lotId && r.custom_data?.towed)
    .map((r) => ({ id: r.id, name: r.name || typeOf(r.type_id)?.name || 'racer', fee: towedFee(r.custom_data), collect: true })),

  places: async () => getAllZones().filter((z) => isGarage(z) && !z.flags.impound_pound)
    .map((z) => ({ id: z.id, name: shedName(z), zone: doorOf(z) })),

  deliver: (player, id, lotId, placeId) => release(player, id, lotId, placeId),
  // The pound is a shed like any other once the bill's off it: it drives out of the gate.
  collect: async (player, id, lotId) => (await release(player, id, lotId, lotId)
    ? `It's in the rows. <span class="action-link" data-action="cmd" data-cmd="podracer take ${id}">podracer take</span> drives it out.` : null),
});

async function release(player, id, lotId, to) {
  const { rowCount } = await query(
    `UPDATE podracers SET park_zone = $4, custom_data = custom_data - 'towed' WHERE id = $1 AND owner_id = $2 AND park_zone = $3 AND custom_data ? 'towed'`,
    [id, player.id, lotId, to]);
  return rowCount > 0;
}
