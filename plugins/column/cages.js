// THE CAGES: where the crew puts you when you lose.
//
// Going down to one of the column's own raiders doesn't kill you. You wake up in the Cages in
// the Thornwarren with everything you were carrying, and you can talk the turnkey round, pay, work the
// pin out of the gate, or wait. However you get out, you're put on the road outside the North Gate,
// because the gate itself only opens to people the warden has let in.
//
// Seams: the `player.respawnZone` hook (custody: no corpse, no vat, no fresh clothes), a move gate on
// the room, and one player flag, `column_captive`, the instant you were taken, so logging out doesn't
// get you out and a restart doesn't lose you.
import { sendToPlayer } from '../../server/engine/messaging.js';
import { getLivePlayer, getZone } from '../../server/engine/world.js';
import { getFlag, setFlagById, clearFlag } from '../../server/engine/flags.js';
import { adjustCredits } from '../../server/engine/economy.js';
import { dispatchAction, registerAction } from '../../server/engine/actions.js';
import { registerMoveGate } from '../../server/engine/movement-gates.js';
import { skillCheck, awardSkillUse } from '../../server/engine/skills.js';
import { on } from '../../server/engine/events.js';
import { clearEffect } from '../../server/engine/effects.js';
import { isCrew, carryOff } from './meet.js';
import { put } from './where.js';
import * as L from './lines.js';

export const CAGES = 'zone_thorn_cages';
export const OUTSIDE = 'zone_scw_1047_967';        // the road up to the North Gate, where the column stops
export const CAPTIVE = 'column_captive';
export const HOLD_S = 6 * 60;                      // they let you out then, whatever you've done
const PLEAD_EVERY = 60, PRY_FOR = 18, PRY_AGAIN = 75;
const RANSOM = { share: 0.15, min: 50, max: 600 };

const held = new Map();            // playerId -> { since, pleadAt, pry, pryAt, beats }
const passes = new Set();          // who the turnkey has said can ride, and it's good for one ride
export const isHeld = (player) => held.has(player?.id);
export const hasPass = (playerId) => passes.has(playerId);
export const usePass = (playerId) => passes.delete(playerId);
const out = (message, type = 'output') => ({ type, message });
const say = (id, message) => sendToPlayer(id, { type: 'output', message });
const left = (h, nowMs = Date.now()) => Math.max(0, HOLD_S - (nowMs - h.since) / 1000);
export const ransomFor = (player) => Math.max(RANSOM.min, Math.min(RANSOM.max, Math.round((player.credits || 0) * RANSOM.share / 10) * 10));
const card = (player, state = 'held') => {
  const h = held.get(player.id);
  sendToPlayer(player.id, { type: 'column_alert', state, price: ransomFor(player), secs: h ? Math.round(left(h)) : 0, prying: !!h?.pry });
};

// ── Going in ──
export async function onRespawnZone(player, killer) {
  if (!player?.id) return undefined;
  if (held.has(player.id)) { held.delete(player.id); clearFlag('player', CAPTIVE, player).catch(() => {}); return undefined; }   // died in the cage: the vats have you
  if (!isCrew(killer) || !getZone(CAGES)) return undefined;
  await carryOff(player.id);
  lockUp(player);
  return { zone: CAGES, headline: L.TAKEN, message: `${L.WAKE}\n${L.dim(L.HELD_HELP(L.act))}`, custody: true, skipOutfit: true };
}
export function lockUp(player, since = Date.now()) {
  held.set(player.id, { since, pleadAt: 0, pry: 0, pryAt: 0, beats: 0 });
  // Acid rain keeps burning till you wash, and nobody in here can: they rinse you off at the door.
  clearEffect(player, 'corroding');
  setFlagById(player.id, CAPTIVE, String(since)).catch((e) => console.error('[column] captive flag:', e.message));
}
on('player.respawn', ({ player }) => { if (player && held.has(player.id)) card(player); });

// ── Getting out ──
export async function release(player, how, vars = {}) {
  if (!held.delete(player.id)) return null;
  await clearFlag('player', CAPTIVE, player).catch(() => {});
  if (how !== 'pried') passes.add(player.id);
  say(player.id, L.FREED[how].replace(/\$price/g, vars.price || '') + (how === 'pried' ? '' : `\n${L.dim(L.LIFT)}`));
  sendToPlayer(player.id, { type: 'column_alert', state: 'over', why: 'freed' });
  if (player.current_zone === CAGES) await put(player, OUTSIDE);
  if (how === 'pried') dispatchAction({ type: 'ADJUST_REPUTATION', actor: player, params: { ideology_id: 'ideology_wildblood', delta: -5, reason: 'got out of the Cages' } }).catch(() => {});
  return how;
}
export async function plead(player, nowMs = Date.now()) {
  const h = held.get(player.id);
  if (!h) return undefined;
  if (nowMs - h.pleadAt < PLEAD_EVERY * 1000) return out(L.PLEAD_WAIT);
  h.pleadAt = nowMs;
  const r = await skillCheck(player, 'persuasion', Math.max(1, 7 - Math.floor((nowMs - h.since) / 60_000)));
  if (!r.success) return out(L.pick(L.PLEAD_NO));
  await awardSkillUse(player.id, 'persuasion', r.margin);
  await release(player, 'plead');
  return { type: 'noop' };
}
export async function ransom(player) {
  if (!held.has(player.id)) return undefined;
  const n = ransomFor(player), price = `${n}₵`;
  if ((player.credits || 0) < n || !(await adjustCredits(player, -n, undefined, 'column:ransom'))) return out(L.NO_RANSOM.replace(/\$price/g, price));
  sendToPlayer(player.id, { type: 'player_update', credits: player.credits });
  await release(player, 'ransom', { price });
  return { type: 'noop' };
}
export async function pry(player, nowMs = Date.now()) {
  const h = held.get(player.id);
  if (!h) return undefined;
  if (h.pry) return out('You\'re already at it.');
  if (nowMs < h.pryAt) return out(L.PRY_WAIT);
  h.pry = nowMs + PRY_FOR * 1000;
  card(player);
  return out(L.PRY_START);
}

export async function tickCages(nowMs = Date.now()) {
  for (const [id, h] of held) {
    const player = getLivePlayer(id);
    if (!player) { held.delete(id); continue; }          // the flag has them; they're picked up again at login
    if (left(h, nowMs) <= 0) { await release(player, 'served'); continue; }
    if (h.pry) {
      if (nowMs < h.pry) { if (!h.pryTold && h.pry - nowMs < PRY_FOR * 500) { h.pryTold = true; say(id, L.pick(L.PRY_GOING)); } continue; }
      h.pry = 0; h.pryTold = false;
      const r = await skillCheck(player, 'security', 6);
      if (r.success) { await awardSkillUse(id, 'security', r.margin); await release(player, 'pried'); continue; }
      h.pryAt = nowMs + PRY_AGAIN * 1000;
      say(id, L.PRY_NO); card(player);
      continue;
    }
    const third = Math.floor(3 * (nowMs - h.since) / 1000 / HOLD_S);
    if (third > h.beats && third <= L.HELD_BEATS.length) { h.beats = third; say(id, L.amb(L.HELD_BEATS[third - 1])); }
  }
}

registerMoveGate(({ player, from }) => (from?.id === CAGES && held.has(player?.id) ? { block: true, message: L.HELD } : undefined), 'column');

on('player.login', async ({ id }) => {
  const player = getLivePlayer(id);
  const since = Number(player && await getFlag('player', CAPTIVE, player).catch(() => 0)) || 0;
  if (!since) return;
  if (player.current_zone !== CAGES) { clearFlag('player', CAPTIVE, player).catch(() => {}); return; }
  held.set(id, { since, pleadAt: 0, pry: 0, pryAt: 0, beats: 2 });
  say(id, L.dim(L.HELD_HELP(L.act))); card(player);
});
on('player.logout', ({ id }) => { held.delete(id); });

// The turnkey's dialogue does what the words do.
registerAction({ type: 'COLUMN_PLEAD', handler: async ({ actor }) => (await plead(actor)) || out(L.NO_TOLL) });
registerAction({ type: 'COLUMN_RANSOM', handler: async ({ actor }) => (await ransom(actor)) || out(L.NO_TOLL) });
export const _cages = { held, passes, left };
