// SKY RIDERS: an NPC who rides their own bike on a sky lane (content/sky_lanes/, client/shared/sky-traffic.js).
//
// A ridden lane is one bike, flown by one person, on the wall clock: everybody's GLASS works out where it is
// with no message. While it's parked on its pad the rider is an ordinary NPC stood by it in their home zone.
// While it's out, from lift-off until it's back down on the pad, they're on it, so this takes them out of the
// world the way a charter pilot is (plugins/flight/charter.js boardPilot): no zone, frozen from the AI
// (`_aboard`, honoured by the game loop and the street feed), and puts them back in their home zone when it
// lands. `look`, SIFT, talk and the street all agree because they're genuinely not there.
//
// The rider is found by `flags.sky_rider.lane` on their NPC file. Which minute they go out is sky-traffic.js
// skyRiderOut, the same function GLASS draws the bike from, so the two can't disagree.
import { schedule } from '../../server/engine/scheduler.js';
import { world, getZone, getNpcsByFlag, moveNpcToZone } from '../../server/engine/world.js';
import { sendToZone } from '../../server/engine/messaging.js';
import { getGameHour } from '../../server/engine/environment.js';
import { SKY_LANES } from '../../client/shared/sky-lanes.js';
import { skyRiderOut } from '../../client/shared/sky-traffic.js';
import { hoverCraft } from '../../client/shared/hover-bikes.js';

const ABOARD = 'sky:';   // `_aboard` for a sky rider: the lane's id after it, never an aircraft row id

const laneOf = (npc) => SKY_LANES.find((l) => l.id === npc?.flags?.sky_rider?.lane && l.rider) || null;
const bikeName = (lane) => hoverCraft(Object.keys(lane.classes || {})[0])?.name || 'bike';

// Anything else holding them keeps them: a fight, an escort, a charter, a plugin's hold, death.
const busy = (npc) => npc._dead || npc._combatTargetId || npc._escorting || npc._charterHeld || npc._heldBy || npc.flags?.set_aside;

// What the room hears as they go and come back: the NPC's own `flags.sky_rider.off` and `.on`, with {name},
// {bike}, {his} and {he} filled in, or a plain line.
const OFF = '{name} pulls {his} helmet on, swings a leg over the {bike} and lifts off the pad.';
const ON = 'The {bike} comes down onto its pad. {name} pulls {his} helmet off.';
function line(npc, lane, which) {
  const f = npc.sex === 'female', n = npc.sex === 'male' || f;
  const t = npc.flags?.sky_rider?.[which] || (which === 'off' ? OFF : ON);
  const fill = { name: npc.name, bike: bikeName(lane), his: f ? 'her' : n ? 'his' : 'their', he: f ? 'she' : n ? 'he' : 'they' };
  return String(t).replace(/\{(name|bike|his|he)\}/g, (_, k) => fill[k]);
}

function takeOff(npc, lane) {
  const from = npc.zone_id;
  getZone(from)?.npcs.delete(npc.id);
  npc.zone_id = null;
  npc._aboard = ABOARD + lane.id;
  if (from) sendToZone(from, { type: 'zone_event', message: line(npc, lane, 'off') });
}

function land(npc, lane) {
  delete npc._aboard;
  const to = npc.home_zone;
  if (!to || !getZone(to)) return;
  moveNpcToZone(npc.id, to);
  sendToZone(to, { type: 'zone_event', message: line(npc, lane, 'on') });
}

// One pass over every rider: out if their bike is out, home if it's down. Cheap: a few riders, no queries.
function tick(now = Date.now(), hour = getGameHour()) {
  for (const npc of getNpcsByFlag('sky_rider')) {
    const lane = laneOf(npc);
    if (!lane) continue;
    const out = skyRiderOut(lane, now, hour);
    const aboard = typeof npc._aboard === 'string' && npc._aboard.startsWith(ABOARD);
    if (out && !aboard && !npc._aboard && !busy(npc)) takeOff(npc, lane);
    else if (!out && aboard) land(npc, lane);
  }
}

schedule('5s', () => tick());

// No verbs and no hooks of its own: an empty map keeps the loader from skipping it.
export const commands = {};

export const _test = { tick, laneOf, line, ABOARD, world };
