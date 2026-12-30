// THE TOW TRUCK'S SIDE OF AN AIRCRAFT (server/engine/vehicle-access.js registerVehicleTow; plugins/towing has the clock,
// the fee and the verb). Hover cars, hover bikes and anything else with a tail number, left somewhere that isn't a field.
//
// In the pound her row says `parked_zone_id` = the pound's room and `custom_data.towed` = { fee, at, from }. Every service
// a field sells matches on the field's own id, so none of them reach her there; boarding and selling ask for `towed`.

import { randomUUID } from 'crypto';
import { query } from '../../server/models/db.js';
import { getZone, getZoneFurniture } from '../../server/engine/world.js';
import { registerVehicleTow, towedFee } from '../../server/engine/vehicle-access.js';
import { listAirfields, airfieldOf, fieldOpenTo, liveAircraft, persist } from './state.js';
import { indexAircraft, unindexAircraft } from './access.js';
import { fitsGarage, lookOf, SLOTS_PER_LEVEL } from './hangars.js';
import { isHoverCraft } from '../../client/shared/hover-bikes.js';

const FOREVER = 4102444800;   // a garage's row is never due
const rowOf = async (id, ownerId) => (await query(
  `SELECT a.id, a.name, a.custom_data, t.name tname, t.class tclass, t.takeoff_mode
     FROM aircraft a JOIN aircraft_types t ON t.id = a.type_id WHERE a.id = $1 AND a.owner_id = $2`, [id, ownerId])).rows[0] || null;

/** The garage terminal on a field's pad, or null. */
const garageOf = (field) => getZoneFurniture(field.flags?.hangar_interior_zone || field.id).find((fu) => fu.flags?.sky_garage)?.flags || null;

/** What's kept in the garages of these fields, and whose row each is under. One query. */
async function garageRows(fieldIds) {
  if (!fieldIds.length) return [];
  return (await query(
    `SELECT h.id, h.field_zone, h.owner_id, a.id craft, (a.custom_data->>'garage_slot')::int slot
       FROM hangars h LEFT JOIN aircraft a ON a.hangar_id = h.id WHERE h.field_zone = ANY($1)`, [fieldIds])).rows;
}
/** The first free slot in a garage, or 0 when it's full. A private one has no numbers, only a count a resident. */
function freeSlot(g, rows, playerId) {
  if (!g.public) return rows.filter((r) => r.craft && r.owner_id === playerId).length < (Number(g.sky_garage) || 4) ? 1 : 0;
  const levels = Array.isArray(g.levels) ? g.levels.length : 0;
  const cap = Math.min(Number(g.sky_garage) || 0, levels * SLOTS_PER_LEVEL || Infinity);
  const taken = new Set(rows.filter((r) => r.craft).map((r) => r.slot));
  for (let n = 1; n <= cap; n++) if (!taken.has(n)) return n;
  return 0;
}

registerVehicleTow('aircraft', {
  kept: (zoneId) => !!getZone(zoneId)?.flags?.airfield_id,
  busy: (id) => !!liveAircraft.get(id)?.occupants?.size,

  tow: async (v, lotId, bill) => {
    const live = liveAircraft.get(v.id);
    if (live) { if (live.occupants.size || live.row.airborne) return null; await persist(live); }
    const { rows: [t] } = await query('SELECT t.price_buy FROM aircraft a JOIN aircraft_types t ON t.id = a.type_id WHERE a.id = $1', [v.id]);
    if (!t || live?.occupants.size) return null;
    const fee = bill(t.price_buy);
    const { rows: [r] } = await query(
      `UPDATE aircraft SET parked_zone_id = $3, engine_on = 0, throttle = 0, custom_data = COALESCE(custom_data, '{}'::jsonb) || $4::jsonb
        WHERE id = $1 AND parked_zone_id = $2 AND airborne = 0 AND is_wreck = 0 AND hangar_id IS NULL RETURNING parked_zone_id, custom_data`,
      [v.id, v.zoneId, lotId, JSON.stringify({ towed: { fee, at: Date.now(), from: v.zoneId } })]);
    if (!r) return null;
    if (live) Object.assign(live.row, { ...r, engine_on: 0, throttle: 0 });
    unindexAircraft(v.id);
    return { fee };
  },

  held: async (playerId, lotId) => (await query(
    `SELECT a.id, a.name, a.custom_data, t.name tname, t.class tclass, t.takeoff_mode FROM aircraft a JOIN aircraft_types t ON t.id = a.type_id
      WHERE a.owner_id = $1 AND a.parked_zone_id = $2 AND a.is_wreck = 0 AND a.custom_data ? 'towed' ORDER BY a.created_at, a.id`, [playerId, lotId])).rows
    .map((r) => ({ id: r.id, name: r.name || r.tname, fee: towedFee(r.custom_data), collect: r.takeoff_mode === 'vtol', lift: isHoverCraft(r.tclass) })),

  // The car parks and your own building's garage, if she fits the lift and there's room; a hangar you rent; then every open
  // field she can get off again. Not a ship's pad, which moves, nor a dealer's roof, which is for what they've sold.
  places: async (player, id) => {
    const row = await rowOf(id, player.id);
    if (!row) return [];
    const vtol = row.takeoff_mode === 'vtol';
    const fields = listAirfields({ needsRunway: !vtol }).map((f) => ({ ...f, z: getZone(f.id) }))
      .filter((f) => f.z && !f.z.flags.vessel && fieldOpenTo(f.z, player));
    const garages = listAirfields().map((f) => ({ ...f, z: getZone(f.id) })).map((f) => ({ ...f, g: f.z && garageOf(f.z) }))
      .filter((f) => f.g && fieldOpenTo(f.z, player));
    const [inside, { rows: bays }] = await Promise.all([
      fitsGarage(row.tclass) ? garageRows(garages.map((f) => f.id)) : [],
      query('SELECT id, field_zone, name FROM hangars WHERE owner_id = $1 AND rent_per_period > 0 AND rent_paid_until > $2', [player.id, Math.floor(Date.now() / 1000)]),
    ]);
    const out = [];
    if (fitsGarage(row.tclass)) for (const f of garages) {
      if (freeSlot(f.g, inside.filter((r) => r.field_zone === f.id), player.id)) out.push({ id: `garage:${f.id}`, name: `${f.name}, in the garage`, zone: f.z });
    }
    for (const b of bays) {
      const z = getZone(b.field_zone), f = z && airfieldOf(z);
      if (f && (vtol || !f.vtol_only)) out.push({ id: `bay:${b.id}`, name: `${f.name}, your hangar (${b.name})`, zone: z });
    }
    for (const f of fields) {
      if (!garageOf(f.z) && !(airfieldOf(f.z)?.dealer && airfieldOf(f.z)?.vtol_only)) out.push({ id: `field:${f.id}`, name: f.name, zone: f.z });
    }
    return out;
  },

  deliver: async (player, id, lotId, placeId) => {
    const [kind, ref] = String(placeId).split(/:(.*)/s);
    let fieldId = ref, hangarId = null, slot = 0;
    if (kind === 'bay') {
      const { rows: [b] } = await query('SELECT id, field_zone FROM hangars WHERE id = $1 AND owner_id = $2', [ref, player.id]);
      if (!b) return false;
      hangarId = b.id; fieldId = b.field_zone;
    }
    const field = getZone(fieldId);
    if (!field) return false;
    if (kind === 'garage') {
      const g = garageOf(field), rows = await garageRows([fieldId]);
      const n = g && freeSlot(g, rows, player.id);
      if (!n) return false;
      if (g.public) slot = n;
      hangarId = rows.find((r) => r.owner_id === player.id)?.id;
      if (!hangarId) {
        hangarId = randomUUID();
        await query('INSERT INTO hangars (id,field_zone,name,owner_id,rent_paid_until,rent_per_period) VALUES ($1,$2,$3,$4,$5,0)',
          [hangarId, fieldId, g.public ? 'Stacked Deck' : 'Sky garage', player.id, FOREVER]);
      }
    }
    return put(player, id, lotId, field, hangarId, slot);
  },

  collect: async (player, id, lotId, streetId) => {
    const street = getZone(streetId);
    const r = street && await put(player, id, lotId, street, null, 0, true);
    if (!r) return null;
    const embark = `<span class="action-link" data-action="cmd" data-cmd="embark ${id}">embark</span> beside it.`;
    // Its row is on the street from here on, so nothing's lost if the server stops. `arrive` is when it's there to be seen: at
    // once, or when the carousel has brought it up (a hover car or a bike; nothing else fits a cradle).
    return {
      message: `Somebody walks it out to <b>${street.name}</b> and leaves it at the kerb. ${embark}`,
      look: isHoverCraft(r.tclass) ? lookOf({ class: r.tclass, custom_data: r.custom_data }) : null, name: r.name || r.tname, embark,
      arrive: async () => {
        if (liveAircraft.get(id)?.occupants.size) return;
        const { rows: [now] } = await query('SELECT a.*, t.name tname, t.class tclass FROM aircraft a JOIN aircraft_types t ON t.id = a.type_id WHERE a.id = $1 AND a.parked_zone_id = $2', [id, street.id]);
        if (now) indexAircraft(now);
      },
    };
  },
});

/** Out of the pound and on to `zone`, in `hangarId` there if it's given one. The bill comes off the row. `later`: whoever asked puts it in the street's index. */
async function put(player, id, lotId, zone, hangarId, slot, later = false) {
  // nose the way it was driven: out from the lot
  const lot = later && getZone(getZone(lotId)?.flags?.world_exit_zone), out = lot && (Math.round(Math.atan2(zone.grid_x - lot.grid_x, lot.grid_y - zone.grid_y) * 180 / Math.PI) + 360) % 360;
  const { rows: [r] } = await query(
    `UPDATE aircraft SET parked_zone_id = $4, hangar_id = $5, grid_x = $6, grid_y = $7, heading = COALESCE($9, heading),
            custom_data = (COALESCE(custom_data, '{}'::jsonb) - 'towed' - 'garage_slot') || $8::jsonb
      WHERE id = $1 AND owner_id = $2 AND parked_zone_id = $3 AND is_wreck = 0 AND custom_data ? 'towed'
      RETURNING id, name, owner_id, rental, parked_zone_id, hangar_id, is_wreck, airborne, grid_x, grid_y, heading, custom_data,
        (SELECT t.name FROM aircraft_types t WHERE t.id = type_id) tname, (SELECT t.class FROM aircraft_types t WHERE t.id = type_id) tclass`,
    [id, player.id, lotId, zone.id, hangarId, zone.grid_x, zone.grid_y, JSON.stringify(slot ? { garage_slot: slot } : {}), Number.isFinite(out) ? out : null]);
  if (!r) return false;
  const live = liveAircraft.get(id);
  if (live) {
    const { parked_zone_id, hangar_id, grid_x, grid_y, heading, custom_data } = r;
    Object.assign(live.row, { parked_zone_id, hangar_id, grid_x, grid_y, heading, custom_data });
    live.fx = grid_x; live.fy = grid_y;
  }
  if (!later) indexAircraft(r);
  return r;
}
