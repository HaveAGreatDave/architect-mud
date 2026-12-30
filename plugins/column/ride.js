// RIDING ALONG: a friend, or somebody the turnkey has just let out, can go anywhere the column goes.
//
// You get on where it's standing and off at any later stop. In between you're in one room, the
// Howl's deck, which has no exits: the way off is `column off`.
import { sendToPlayer } from '../../server/engine/messaging.js';
import { getZone, getZonePlayers } from '../../server/engine/world.js';
import { C, howl, advance, comingTo } from './convoy.js';
import { DECK, whereIs, put } from './where.js';
import { standing } from './meet.js';
import { hasPass, usePass, OUTSIDE } from './cages.js';
import * as L from './lines.js';

const REACH = 3.2;                 // tiles from the Howl you can climb up from
const SETDOWN = { yard: 'zone_scw_1024_957', water: 'zone_scw_1029_974', north: OUTSIDE };
export const setDown = (stop) => { const id = SETDOWN[stop?.kind] || stop?.zone; return getZone(id) ? id : null; };
const out = (message, type = 'output') => ({ type, message });
export const aboard = () => getZonePlayers(DECK).filter(Boolean);
const tell = (message) => { for (const p of aboard()) sendToPlayer(p.id, { type: 'output', message }); };

export async function cmdRide(player, nowMs = Date.now()) {
  advance(nowMs);
  if (player.current_zone === DECK) return out('You\'re already on it.');
  const w = whereIs(player), h = howl();
  if (C.rout) return out(L.RIDE_NO.rout);
  if (w && w.kind !== 'foot') return out(L.RIDE_NO.seat);
  // At a city it stands a little way down the road, and you can walk out to it from the gate.
  const atGate = C.stop?.kind === 'gate' && player.current_zone === C.stop.zone;
  if (!C.stop || !(atGate || (w && Math.hypot(w.x - h.x, w.y - h.y) <= REACH))) return out(L.RIDE_NO.far);
  if (!hasPass(player.id) && await standing(player) !== 'friend') return out(L.RIDE_NO.stranger);
  if (!getZone(DECK)) return out(L.RIDE_NO.far);
  usePass(player.id);
  await put(player, DECK);
  return out(L.RIDE_UP);
}
export async function cmdOff(player, nowMs = Date.now()) {
  if (player.current_zone !== DECK) return out('You aren\'t on it.');
  advance(nowMs);
  if (!C.stop) { const n = comingTo(); return out(L.RIDE_MOVING + (n ? ` ${L.dim(`Next stop: ${n.stop.name}.`)}` : '')); }
  const to = setDown(C.stop);
  if (!to) return out('There\'s nowhere to get down here.');
  await put(player, to);
  return out(L.RIDE_OFF);
}
export function atStop(stop) { tell(L.amb(L.RIDE_STOP.replace('$where', stop.name)) + L.dim(`${L.act('column', 'off')} to get down.`)); }
export function pulledAway() { tell(L.amb(L.RIDE_GO)); }
export function thrownOff() { tell(L.red(L.RIDE_WRECK)); }
