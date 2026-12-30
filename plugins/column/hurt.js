// HURTING IT: health, wrecks, what's in a wreck, and what it costs you with the Wildblood.
//
// Every vehicle has its own health and there are four ways to take it off: a gun on foot (`shoot`),
// your truck, an aircraft (the `vehicle.struck` hook) and nothing else. A wreck stays burning where
// it stopped until the column is next in the yard, and what's gone is gone until then. Lose the Howl
// and the rest run for home.
import { sendToPlayer } from '../../server/engine/messaging.js';
import { getLivePlayer } from '../../server/engine/world.js';
import { dispatchAction } from '../../server/engine/actions.js';
import { adjustCredits } from '../../server/engine/economy.js';
import { giveItemById } from '../../server/engine/inventory.js';
import { emit } from '../../server/engine/events.js';
import { rigs } from '../trucking/state.js';
import { C, alive, howl, advance } from './convoy.js';
import { everybody } from './where.js';
import * as L from './lines.js';

export const WILDBLOOD = 'ideology_wildblood';
const FIRST_BLOOD = -5;                                  // for opening up on it at all, once a trip
const WRECK_REP = { howl: -120, cart: -40, drum: -35, hunter: -25, pole: -25, runner: -15, bike: -15 };
const ARMOUR = { howl: 0.7, cart: 0.9, drum: 0.9 };      // the share of a hit that gets through
const HELPED = 0.08;                                     // the share of its health that makes you one of the people who did it
const HEARD = 9;                                         // tiles

// What's in one: credits, and each item with its chance.
const LOOT = {
  howl: { credits: [900, 1500], items: [['item_howl_skull', 1, 1], ['item_scrap_metal', 1, 6], ['item_cracked_circuit', 0.6, 2]] },
  cart: { credits: [220, 420], items: [['item_scrap_metal', 1, 4], ['item_water_bottle', 1, 3]] },
  drum: { credits: [160, 320], items: [['item_scrap_metal', 1, 3], ['item_duct_tape', 0.5, 1]] },
  hunter: { credits: [90, 200], items: [['item_scrap_metal', 1, 3], ['item_duct_tape', 0.4, 1]] },
  pole: { credits: [90, 200], items: [['item_scrap_metal', 1, 2], ['item_rusty_pipe', 0.6, 1]] },
  runner: { credits: [40, 110], items: [['item_scrap_metal', 1, 2]] },
  bike: { credits: [40, 110], items: [['item_scrap_metal', 1, 1]] },
};
const between = ([a, b]) => a + Math.floor(Math.random() * (b - a + 1));

const angry = new Set();          // who has opened up on it since it was last home
export const forgetHurt = () => angry.clear();
export const shotAtUs = (playerId) => angry.has(playerId);
const rep = (playerId, delta, reason) => {
  const actor = getLivePlayer(playerId);
  if (actor) dispatchAction({ type: 'ADJUST_REPUTATION', actor, params: { ideology_id: WILDBLOOD, delta, reason } }).catch(() => {});
};
/** Everybody near a point, told something. */
export function sayNear(x, y, message, range = HEARD, not = null) {
  for (const { p, w } of everybody()) if (p.id !== not && Math.hypot(w.x - x, w.y - y) <= range) sendToPlayer(p.id, { type: 'output', message });
}
/** Every truck with its radio on hears it. */
export function onTheAir(text, not = null) {
  let n = 0;
  for (const rig of rigs.values()) if (!rig.cbOff && rig.playerId !== not) { sendToPlayer(rig.playerId, { type: 'emote', message: L.cb(text) }); n++; }
  return n;
}
let roadName = () => 'road';
export const nameRoads = (fn) => { roadName = fn; };

/**
 * `dmg` off a vehicle, by a player. Returns `{ name, wrecked, pct, first }`, or null when there was
 * nothing there to hurt.
 */
export function strike(v, dmg, player, nowMs = Date.now()) {
  if (!v || !alive(v) || !(dmg > 0)) return null;
  const real = dmg * (ARMOUR[v.def.variant] ?? 1);
  const was = v.hp;
  v.hp = Math.max(0, v.hp - real);
  let first = false;
  if (player?.id) {
    v.hitBy.set(player.id, (v.hitBy.get(player.id) || 0) + (was - v.hp));
    if (!angry.has(player.id)) { angry.add(player.id); first = true; rep(player.id, FIRST_BLOOD, 'fired on the column'); }
  }
  const wrecked = v.hp <= 0;
  if (wrecked) wreck(v, nowMs);
  emit('column.struck', { actor: player || null, vehicle: v.id, dmg: was - v.hp, wrecked });
  return { name: v.def.name, wrecked, pct: Math.max(1, Math.round(100 * v.hp / v.def.hp)), first };
}
function wreck(v, nowMs) {
  v.mode = 'wreck'; v.mph = 0; v.target = null; v.wreckAt = nowMs;
  sayNear(v.x, v.y, L.amber(L.WRECKED[v.def.variant]));
  const did = [...v.hitBy].filter(([, d]) => d >= v.def.hp * HELPED).map(([id]) => id);
  v.did = new Set(did);
  for (const id of did) {
    rep(id, WRECK_REP[v.def.variant] || -15, 'wrecked one of the column');
    sendToPlayer(id, { type: 'output', message: L.dim(`${L.act('column', 'strip')} goes through what's left of it, if you can get close.`) });
  }
  if (v.id === 'column_howl') {
    C.rout = true; C.hold = 0; if (C.stop) C.stopLeft = Math.min(C.stopLeft, 4);
    sayNear(v.x, v.y, L.ROUT);
    onTheAir(L.CB_ROUT);
  } else onTheAir(L.CB_WRECK.replace('$road', roadName()));
  emit('column.wrecked', { vehicle: v.id, by: did });
}

/** The `vehicle.struck` hook: a gun pass, a missile or a bomb on a point. */
export function struckFromAir({ x, y, r = 1, dmg, player, all = false } = {}, nowMs = Date.now()) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !C.tour) return undefined;
  advance(nowMs);
  const near = [...C.vehicles.values()].filter(alive).map((v) => ({ v, d: Math.hypot(v.x - x, v.y - y) })).filter((e) => e.d <= r).sort((a, b) => a.d - b.d);
  const out = [];
  for (const { v, d } of all ? near : near.slice(0, 1)) {
    const hit = strike(v, between(dmg) * (all ? 1 - 0.5 * d / r : 1), player, nowMs);
    if (hit) out.push(hit);
  }
  return out.length ? out : undefined;
}

/** `column strip`: what's in a wreck, once for each person who helped make it one. */
export async function strip(player, at) {
  const here = [...C.vehicles.values()].filter((v) => !alive(v)).map((v) => ({ v, d: at ? Math.hypot(v.x - at.x, v.y - at.y) : Infinity })).sort((a, b) => a.d - b.d);
  const near = here.filter((e) => e.d <= 2.2);
  if (!near.length) return { type: 'output', message: here.length && at ? `The nearest wreck is a way off. Get closer.` : 'There\'s no wreck of theirs here.' };
  if (at.kind !== 'foot' && at.mph > 4) return { type: 'output', message: 'Stop first.' };
  const open = near.find(({ v }) => v.did?.has(player.id) && !v.stripped.has(player.id));
  if (!open) {
    return { type: 'output', message: near.some(({ v }) => v.stripped.has(player.id)) ? 'You\'ve had what there was out of it.' : 'It\'s somebody else\'s kill. They\'re watching you look at it.' };
  }
  const { v } = open, def = LOOT[v.def.variant];
  v.stripped.add(player.id);
  const money = between(def.credits), got = [`${money}₵`];
  await adjustCredits(player, money, undefined, 'column:wreck');
  sendToPlayer(player.id, { type: 'player_update', credits: player.credits });
  for (const [id, chance, qty] of def.items) {
    if (Math.random() >= chance) continue;
    const r = await giveItemById(player.id, id, qty).catch(() => null);
    if (r) got.push(`${qty > 1 ? qty + ' × ' : ''}${r.name || NAMES[id] || 'something'}`);
  }
  emit('inventory.changed', { actor: player });
  return { type: 'output', took: got.length, message: `<span class="item-grant">${L.STRIP.replace('$who', v.def.name).replace('$what', got.join(', '))}</span>` };
}
const NAMES = { item_howl_skull: 'a skull off the Howl\'s chain', item_scrap_metal: 'scrap metal', item_cracked_circuit: 'cracked circuits', item_water_bottle: 'bottle of water', item_duct_tape: 'duct tape', item_rusty_pipe: 'rusty pipe' };
export const LOOT_ITEMS = [...new Set(Object.values(LOOT).flatMap((l) => l.items.map((i) => i[0])))];
