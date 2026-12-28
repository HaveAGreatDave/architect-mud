// Guest characters: a `players` row with role 'guest', made without a username,
// password or email (server/index.js `auth_guest`). They play the same game, but
// can't move value to another player or leave public text that outlives them,
// because a guest costs nothing to make and an unclaimed one is deleted
// GUEST_TTL_DAYS after it was last seen (plugins/guest). `register` turns one into a
// full account and lifts all of this.
//
// The verb gate is read at dispatch (commands/index.js), so a plugin verb is
// covered without touching the plugin. A verb shared with harmless uses (a
// gametable `join`) is gated in its own handler with isGuest() instead.

import { world } from './world.js';

export const GUEST_ROLE = 'guest';
export const GUEST_TTL_DAYS = 7;

export function isGuest(player) {
  return player?.role === GUEST_ROLE;
}

// Where a guest lives: the zone content flags `guest_home` (the clone hostel's
// dorm today). Read off the flag so the engine never names a room. A guest gets it
// as home_zone at creation; a guest made before the flag existed still resolves
// here, through homeZoneOf.
export function guestHomeZoneId() {
  for (const z of world.zones.values()) if (z.flags?.guest_home) return z.id;
  return null;
}

// A player's home: the bound home_zone, or for a guest with none, the hostel.
export function homeZoneOf(player) {
  if (player?.home_zone && world.zones.has(player.home_zone)) return player.home_zone;
  return isGuest(player) ? guestHomeZoneId() : null;
}

// Verb -> what the refusal names. Value out of the account, or text that stays
// up after the guest has gone.
export const GUEST_DENIED_VERBS = new Map([
  ['give', 'hand things over'],
  ['pay', 'pay anyone'],
  ['acceptpay', 'take payment'],
  ['trade', 'trade'], ['tradeoffer', 'trade'], ['tradeready', 'trade'],
  ['peddle', 'deal to other players'], ['acceptdeal', 'buy from other players'],
  ['corp', 'join a corp'], ['org', 'join a corp'], ['shakedown', 'run a racket'],
  ['buyshop', 'own a shop'], ['stock', 'sell from a shop'], ['buyware', 'buy from a player shop'],
  ['buyorder', 'post buy orders'], ['supply', 'fill buy orders'],
  ['bounty', 'post bounties'], ['redeem', 'collect bounties'],
  ['wager', 'bet against players'], ['takewager', 'bet against players'],
  ['rent', 'rent a room'],
  ['tag', 'tag walls'], ['spraycan', 'tag walls'], ['sprayapply', 'tag walls'],
  ['scratch', 'scratch the walls'],
  ['spread', 'spread rumours'], ['rumor', 'spread rumours'],
  ['mint', 'mint cards'], ['mintquote', 'mint cards'],
  ['pirate', 'hijack a broadcast'],
]);

export function guestRefusal(what) {
  return {
    type: 'error',
    message: `Guests can't ${what}. Type <b>register</b> to make this character permanent.`,
  };
}

// The dispatch check: a refusal for a guest typing a denied verb, else null.
export function guestVerbGate(player, cmd) {
  if (!isGuest(player)) return null;
  const what = GUEST_DENIED_VERBS.get(cmd);
  return what ? guestRefusal(what) : null;
}

// A new account's first hour: the verbs that move credits or goods to another
// player wait. A farm makes characters to funnel their starting value into a
// main; an hour per character is cheap for a person and slow for a farm.
// Staff roles are exempt, and so is a player with no created_at (a test double).
export const NEW_ACCOUNT_HOLD_MS = 60 * 60 * 1000;
const HELD_VERBS = new Set([
  'give', 'pay', 'acceptpay', 'trade', 'tradeoffer', 'tradeready', 'peddle', 'acceptdeal',
  'buyware', 'supply', 'wager', 'takewager', 'redeem',
]);

export function newAccountVerbGate(player, cmd, now = Date.now()) {
  if (!HELD_VERBS.has(cmd) || player?.role !== 'player') return null;
  const born = Number(player.created_at) * 1000;   // BIGINT epoch seconds
  if (!Number.isFinite(born) || born <= 0) return null;
  const left = born + NEW_ACCOUNT_HOLD_MS - now;
  if (left <= 0) return null;
  const mins = Math.max(1, Math.ceil(left / 60000));
  return {
    type: 'error',
    message: `New characters can't hand over credits or goods for their first hour. ${mins} minute${mins === 1 ? '' : 's'} to go.`,
  };
}
