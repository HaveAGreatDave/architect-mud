// Where a player is, as the column sees them: in a truck, in a racer or on their feet, in world tiles.
//
// `open` is whether they're out on the void highway, which is the only place the column bothers
// anybody. A tile of a region is somebody's town, the Scarletwastes' own included, and there it leaves
// people alone.
import { getZone, getAllLivePlayers, getLivePlayer, getMinimapData } from '../../server/engine/world.js';
import { dispatchAction } from '../../server/engine/actions.js';
import { emit } from '../../server/engine/events.js';
import { opensStreet } from '../../server/engine/vehicle-access.js';
import { getBroadcast, sendToPlayer } from '../../server/engine/messaging.js';
import { describeZone } from '../../server/engine/commands/describe.js';
import { rigOf, ridingRigOf, truckPositionOf } from '../trucking/state.js';
import { rigs as racers } from '../podracer/index.js';

export const DECK = 'zone_column_deck';

/** Put somebody in a room, and show it to them: a teleport alone leaves their map where they were. Out of doors they're
 *  stood in the 3-D street as they are getting out of any other vehicle, unless they play without it. */
export async function put(player, zoneId) {
  await dispatchAction({ type: 'TELEPORT', actor: player, params: { zone_id: zoneId }, context: { broadcast: getBroadcast() } });
  const z = getZone(zoneId);
  if (!z || player.current_zone !== zoneId) return;
  sendToPlayer(player.id, { type: 'move', message: await describeZone(z, player), zone: zoneId, minimap: getMinimapData(zoneId, 8, player) });
  if (opensStreet(player, zoneId)) emit('roomstage.onfoot', { player, zone: zoneId, open: true });
}

export function whereIs(player) {
  if (typeof player === 'string') player = getLivePlayer(player);
  if (!player?.current_zone || player.current_zone === DECK) return null;
  const rig = rigOf(player);
  if (rig) {
    const at = truckPositionOf(player);
    return at ? { x: at.x, y: at.y, hdg: at.hdg || 0, mph: Math.abs(rig.speed || 0), kind: 'truck', open: rig.leg === 'corridor', rig } : null;
  }
  const pod = racers.get(player.id);
  if (pod) {
    return Number.isFinite(pod.x) ? { x: pod.x, y: pod.y, hdg: pod.heading || 0, mph: Math.abs(pod.speed || 0), kind: 'racer', open: pod.leg === 'corridor', rig: pod } : null;
  }
  // A passenger is the driver's business, and somebody flying or on the water is out of reach.
  if (player.aircraftId || player._inCab || ridingRigOf(player)) return null;
  const z = getZone(player.current_zone);
  if (z?.grid_x == null || z.grid_y == null || (z.grid_z ?? 0) !== 0) return null;
  if (!z.flags?.void_crossing && z.map_id !== 'map_world') return null;
  return { x: z.grid_x, y: z.grid_y, hdg: 0, mph: 0, kind: 'foot', open: !!z.flags?.void_crossing, zone: z };
}
/** Everybody online the column could see, with where they are. */
export function everybody() {
  const out = [];
  for (const p of getAllLivePlayers()) { const w = p && whereIs(p); if (w) out.push({ p, w }); }
  return out;
}
