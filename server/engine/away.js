// server/engine/away.js
//
// SOMEBODY WHOSE MIND ISN'T IN THE ROOM THEIR BODY IS IN. A dissociative (plugins/trip) or an episode of dissociation
// (plugins/sanity) moves `current_zone` into rooms only they're in and leaves the body behind in `_bodyZone`. Three rules
// follow from that, whoever put them there, so they're here and not in either plugin:
//
//   - the body is still in the world. It's fought, robbed and killed where it lies (`isIn`), and it doesn't fight back.
//   - nothing about it reaches them until they're back (`awayMessage`): no blow, no name, no drop in their health. They
//     find out when they come round (David, 2026-12-26: "nothing until after").
//   - killed, they die where the body is (`returnToBody`), or the corpse is left in a room that's about to be deleted.
//
// AT THE WHEEL they go under in the seat. The vehicle's own code moves `current_zone` as it drives, so there's nowhere to
// put the mind that wouldn't be overwritten on the next tile. `_under` says it instead: they stay where the vehicle is,
// their commands are refused, their client shuts its eyes and takes its hands off (panels/away-view.js), and the vehicle
// carries on until it stops or hits something (David, the same day: "you go under anyway").
//
// Until 2026-12-26 a fight with one ended "Your opponent has left" on the next beat and `lootall` refused, so taking a
// dissociative in front of somebody made you safe from them.
import { world, addPlayerToZone, removePlayerFromZone } from './world.js';
import { endDissociation } from './dreamscape.js';
import { emit } from './events.js';

/** Under, whichever way. Not a sleeper, who has rules of their own (`player.sleeping`). */
export const isAway = (player) => !!player && (!!player._under || (!!player._bodyZone && player._bodyZone !== player.current_zone));
/** Whether somebody can be reached in `zoneId`: where the body is for whoever's away, or where they are. */
export const isIn = (player, zoneId) => !!player && !!zoneId && (isAway(player) && player._bodyZone || player.current_zone) === zoneId;

// What says something is happening to the body: a blow, and the fight's own tape.
const BODY_NEWS = new Set(['combat_incoming', 'combat_miss', 'fight_beat']);
// and what an update carries that would give it away
const BODY_STATE = ['hp', 'credits'];

/**
 * What somebody away is let have of `message`: the message itself, a copy with the body's news taken out, or null for
 * nothing at all. Anybody else gets it untouched.
 */
export function awayMessage(player, message) {
  if (!message || !isAway(player)) return message;
  // `body: true` is a sender saying so: a wound (plugins/injury), a jacket giving out under a blow (durability.js)
  if (message.body || BODY_NEWS.has(message.type)) return null;
  const strip = (o) => (o && BODY_STATE.some((k) => k in o) ? Object.fromEntries(Object.entries(o).filter(([k]) => !BODY_STATE.includes(k))) : o);
  if (message.type === 'player_update') {
    const m = strip(message);
    return Object.keys(m).length > 1 ? m : null;
  }
  // the minute tick's own lines are hunger, cold and what's wrong with you: all the body's
  if (message.type === 'resource_tick' && message.messages?.length) message = { ...message, messages: [] };
  if (message.player_update) {
    const u = strip(message.player_update);
    if (u !== message.player_update) return { ...message, player_update: u };
  }
  return message;
}

/**
 * Back into the body, wherever it is: killed there, or taken away by the police. Returns the room, or null for somebody
 * who wasn't away. Whatever sent them hears `body.returned`, with `why`, and takes its own rooms down.
 */
export function returnToBody(player, why = 'death') {
  if (!isAway(player)) return null;
  if (player._bodyZone) {
    const to = world.zones.has(player._bodyZone) ? player._bodyZone : player.anchor_zone || 'zone_start';
    removePlayerFromZone(player.id, player.current_zone);
    player.current_zone = to;
    addPlayerToZone(player.id, to);
    delete player._bodyZone;
  }
  delete player._under;
  if (player._dissociating) endDissociation(player, { reason: 'silent' });
  emit('body.returned', { player, zone: player.current_zone, why });
  return player.current_zone;
}
