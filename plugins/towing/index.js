// TOWED AWAY: a vehicle left in the open for an hour with its owner nowhere near goes to the city pound, and `impound` gets
// it back: collected at the pound for the tow fee, or delivered to a garage, hangar or depot for that and a small charge.
//
// This file has the clock, the money and the verb. What's parked where is the RAM index in server/engine/vehicle-access.js,
// and how a truck, a racer or an aircraft is moved belongs to its own plugin (registerVehicleTow there). A kind nobody
// registered is never towed: a boat at anchor is one, and has `tow` of its own.
//
// The clock is RAM too. A restart starts it again, which can only ever leave a vehicle standing longer.

import { getZone, getAllZones, getLivePlayer, getAllLivePlayers } from '../../server/engine/world.js';
import { sendToPlayer, sendToZone } from '../../server/engine/messaging.js';
import { adjustCredits } from '../../server/engine/economy.js';
import { schedule } from '../../server/engine/scheduler.js';
import { on } from '../../server/engine/events.js';
import { allParked, notePresent, vehicleTow, vehicleTows } from '../../server/engine/vehicle-access.js';
import { standAt } from '../../server/engine/vehicle-stand.js';
import { RUN, RUN_MS, RUN_OUT_MS } from '../../client/shared/pound-carousel.js';

export const TOW_AFTER_MS = 60 * 60_000;
export const WARN_AFTER_MS = 45 * 60_000;
/** Within this many tiles of it, its owner is with it. */
export const NEAR_TILES = 3;
/** The most one sweep takes away, so a restart's worth of them goes over a few minutes. */
const PER_SWEEP = 5;

// ── The money ────────────────────────────────────────────────────────────────
// A call-out and a rate a tile, more for a dearer machine, and never over a tenth of what it's worth new.
const TOW_CALLOUT = 150, TOW_PER_TILE = 0.5, TOW_MAX_SHARE = 0.10, TOW_LEAST = 40;
export function towFee(price, tiles) {
  const p = Math.max(0, Number(price) || 0);
  const fee = (TOW_CALLOUT + tiles * TOW_PER_TILE) * (0.6 + 0.4 * Math.min(2, p / 9000));
  return Math.max(TOW_LEAST, Math.round(Math.min(fee, p * TOW_MAX_SHARE)));
}
const SHIP_FLAT = 50, SHIP_PER_TILE = 0.25;
export const shipFee = (tiles) => Math.round(SHIP_FLAT + tiles * SHIP_PER_TILE);

// ── Where things are ─────────────────────────────────────────────────────────
/** The pound: the room content flags `impound_pound`, and the street outside its gate. Null when there isn't one. */
function pound() {
  const lot = getAllZones().find((z) => z.flags?.impound_pound);
  if (!lot) return null;
  const gate = getZone(lot.flags.world_exit_zone);
  return { lot, gate, street: getZone(gate?.flags?.world_exit_zone) || gate };
}
/** The map tile a zone is on, or the one its building stands on. */
function tileOf(zone) {
  let z = zone;
  for (let i = 0; z && i < 5; i++) {
    if (z.map_id === 'map_world' && z.grid_x != null) return z;
    z = getZone(z.flags?.world_exit_zone || z.flags?.hangar_ramp || z.parent_zone);
  }
  return null;
}
function tilesBetween(a, b) {
  const p = tileOf(a), q = tileOf(b);
  return p && q ? Math.hypot(p.grid_x - q.grid_x, p.grid_y - q.grid_y) : 40;
}
function ownerWith(v) {
  const p = getLivePlayer(v.ownerId), at = p && tileOf(getZone(p.current_zone)), z = getZone(v.zoneId);
  return !!(at && z) && Math.max(Math.abs(at.grid_x - z.grid_x), Math.abs(at.grid_y - z.grid_y)) <= NEAR_TILES;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const link = (cmd, text) => `<span class="action-link" data-action="cmd" data-cmd="${esc(cmd)}">${text}</span>`;
const say = (message) => ({ type: 'output', message });
const dim = (t) => `<span class="text-dim">${t}</span>`;

// ── The sweep ────────────────────────────────────────────────────────────────
const warned = new Map();   // 'kind:id' → the `since` it was warned about
let sweeping = false;

/** One round of the truck. RAM only until something is due; then a write or two for each one it takes. */
export async function sweep(now = Date.now(), only = null) {
  if (sweeping) return [];
  sweeping = true;
  const taken = [];
  try {
    const due = [], here = new Set();
    for (const v of allParked()) {
      if (only && !only(v)) continue;
      const def = vehicleTow(v.kind), key = v.kind + ':' + v.id;
      if (!def || !v.ownerId) continue;
      here.add(key);
      if (def.busy(v.id) || ownerWith(v)) { notePresent(v.kind, v.id, now); continue; }
      const left = now - v.since;
      if (left < WARN_AFTER_MS || def.kept(v.zoneId)) continue;
      if (left >= TOW_AFTER_MS) due.push(v);
      else if (warned.get(key) !== v.since) {
        warned.set(key, v.since);
        const mins = Math.max(1, Math.round((TOW_AFTER_MS - left) / 60_000));
        sendToPlayer(v.ownerId, { type: 'output', message: `<span class="text-amber">There's a ticket on your ${esc(v.name)} in ${esc(getZone(v.zoneId)?.name || 'the street')}. It gets towed in ${mins} minutes unless you move it or go back to it.</span>` });
      }
    }
    if (!only) for (const key of warned.keys()) if (!here.has(key)) warned.delete(key);
    const P = due.length ? pound() : null;
    if (!P) return taken;
    due.sort((a, b) => a.since - b.since);
    for (const v of due.slice(0, PER_SWEEP)) {
      const from = getZone(v.zoneId), tiles = tilesBetween(from, P.lot);
      const r = await vehicleTow(v.kind).tow(v, P.lot.id, (price) => towFee(price, tiles))
        .catch((e) => { console.error('[towing]', v.kind, v.id, e.message); return null; });
      if (!r) continue;
      warned.delete(v.kind + ':' + v.id);
      taken.push({ kind: v.kind, id: v.id, fee: r.fee });
      sendToZone(from.id, { type: 'zone_event', message: `A flatbed backs up to the ${esc(v.name)}, winches it aboard and drives off with it.`, refresh: true });
      sendToPlayer(v.ownerId, { type: 'output', message: `<span class="text-amber">Your ${esc(v.name)} has been towed from ${esc(from.name)}.</span> It's at ${esc(P.lot.name)}, and they want <b>${r.fee}₵</b> for it. ${link('impound', 'impound')}` });
    }
  } finally { sweeping = false; }
  return taken;
}
schedule('1m', () => sweep().catch((e) => console.error('[towing] sweep:', e.message)));

// ── The carousel ─────────────────────────────────────────────────────────────
// What's held is down the pit, and a hover car or a bike comes up on the loop, stops level with the yard and drives out of
// the gate. Everybody is told when it starts; the picture is glass/car-carousel.js's, off the clock both sides read
// (client/shared/pound-carousel.js). One at a time: a second waits for the loop to finish with the first.
let loopFree = 0;
const coming = new Map();   // vehicle id → { timers, finish }
const hasCarousel = (P) => P.gate?.flags?.building_type === 'vehicle_pound';
/** Bring `r` up (what a kind's `collect` answered). Answers how long till it's in the street, ms. */
function bringUp(P, id, r) {
  const now = Date.now(), wait = Math.max(0, loopFree - now), out = wait + RUN_OUT_MS, name = esc(r.name);
  loopFree = now + wait + RUN_MS;
  const push = { type: 'pound_run', id, x: P.gate.grid_x, y: P.gate.grid_y, wait, look: r.look };
  for (const pl of getAllLivePlayers()) sendToPlayer(pl.id, push);
  const tell = (message, refresh = false) => { for (const z of [P.lot, P.gate, P.street]) if (z) sendToZone(z.id, { type: 'zone_event', message, refresh }); };
  const timers = [
    setTimeout(() => tell('The carousel starts to turn, and a cradle comes up out of the pit.'), wait + 400),
    setTimeout(() => tell(`The ${name} comes up level with the yard. The chain stops, and it drives itself out of the gate.`), wait + RUN.RISE),
    setTimeout(() => finish(), out),
  ];
  for (const t of timers) t.unref?.();
  const finish = async () => {
    if (!coming.delete(id)) return;
    timers.forEach(clearTimeout);
    await r.arrive().catch((e) => console.error('[towing] arrive', id, e.message));
    sendToZone(P.street.id, { type: 'zone_event', message: `The ${name} settles at the kerb.`, refresh: true });
  };
  coming.set(id, { finish });
  return out;
}

// ── The verb ─────────────────────────────────────────────────────────────────
/** Everything of theirs in the pound, every kind, one query a kind. */
async function heldFor(playerId, lotId) {
  const all = await Promise.all(vehicleTows().map(async ([kind, def]) => (await def.held(playerId, lotId)).map((h) => ({ ...h, kind }))));
  return all.flat();
}
const byWord = (list, word) => {
  const w = String(word || '').trim().toLowerCase();
  if (!w) return null;
  const n = /^\d+$/.test(w) ? list[Number(w) - 1] : null;
  return n || list.find((x) => String(x.id).toLowerCase() === w) || list.find((x) => x.name.toLowerCase().startsWith(w))
    || list.find((x) => x.name.toLowerCase().includes(w)) || null;
};
const atPound = (player, P) => [P.lot.id, P.gate?.id, P.street?.id].includes(player.current_zone);
const short = (player, cost) => say(`That's <b>${cost}₵</b> and you have ${player.credits || 0}₵. ${dim('It isn\'t going anywhere.')}`);

function listing(P, held, here) {
  if (!held.length) {
    return say(`<span class="text-cyan">${esc(P.lot.name).toUpperCase()}</span>: nothing of yours is in the pound.\n`
      + dim('A vehicle left in the open for an hour with you nowhere near it gets towed. Garages, hangars, airfields and depots are fine.'));
  }
  const rows = held.map((h, i) => {
    const collect = !h.collect ? dim('it can\'t leave from here, so it has to be delivered')
      : here ? link(`impound collect ${h.id}`, 'collect it') : dim(`collect it at ${esc(P.lot.name)}, ${esc(P.street?.name || 'the gate')}`);
    return `${i + 1}. <b>${esc(h.name)}</b>, ${h.fee}₵ · ${collect} · ${link(`impound ship ${h.id}`, 'have it delivered')}`;
  });
  return say(`<span class="text-cyan">${esc(P.lot.name).toUpperCase()}</span>: yours, and what it costs to get it out.\n${rows.join('\n')}`);
}

/** Pay, then move it; the money goes back if it had already gone. `move` answers falsy when it couldn't. */
async function payAnd(player, cost, why, move) {
  if (cost && !(await adjustCredits(player, -cost, undefined, why))) return { short: true };
  const out = await move().catch((e) => { console.error('[towing]', e.message); return null; });
  if (!out && cost) await adjustCredits(player, cost, undefined, 'towing:refund');
  sendToPlayer(player.id, { type: 'player_update', credits: player.credits });
  return { out };
}

async function cmdImpound(args, raw, player) {
  const P = pound();
  if (!P) return say('There\'s no pound in this city.');
  const sub = String(args[0] || '').toLowerCase();
  const held = await heldFor(player.id, P.lot.id), here = atPound(player, P);
  const collecting = ['collect', 'pay', 'release'].includes(sub), shipping = ['ship', 'deliver', 'send'].includes(sub);
  if (!held.length || (!collecting && !shipping)) return listing(P, held, here);

  const h = args[1] ? byWord(held, args[1]) : held.length === 1 ? held[0] : null;
  if (!h) return say(`Which one? ${held.map((x, i) => `${i + 1}. ${link(`impound ${sub} ${x.id}`, esc(x.name))}`).join(' · ')}`);
  const def = vehicleTow(h.kind), name = esc(h.name);

  if (collecting) {
    if (!here) return say(`You collect it in person, at ${esc(P.lot.name)} on ${esc(P.street?.name || 'the street')}. Or ${link(`impound ship ${h.id}`, 'have it delivered')}.`);
    if (!h.collect) return say(`The ${name} can't get off the ground from here. ${link(`impound ship ${h.id}`, 'Have it delivered')} instead.`);
    if ((player.credits || 0) < h.fee) return short(player, h.fee);
    if (hasCarousel(P) && h.lift && standAt(P.lot.id)) return say(`There's a truck standing in the lane, and the ${name} can't get past it. It has to go back first. ${dim('You haven\'t been charged.')}`);
    const r = await payAnd(player, h.fee, 'towing:collect', () => def.collect(player, h.id, P.lot.id, P.street.id));
    if (r.short) return short(player, h.fee);
    if (!r.out) return say(`The ${name} isn't in the rows any more. ${dim('You haven\'t been charged.')}`);
    const paid = `<span class="item-grant">You pay the ${h.fee}₵ and get a stamped form back for the ${name}.</span>`;
    if (typeof r.out === 'string') return say(`${paid} ${r.out}`);
    if (!r.out.look || !hasCarousel(P)) { await r.out.arrive(); return say(`${paid} ${r.out.message}`); }
    const secs = Math.round(bringUp(P, h.id, r.out) / 1000);
    return say(`${paid} It's down in the pit. The carousel brings it up and it drives itself out to <b>${esc(P.street.name)}</b>, in about ${secs} seconds. ${r.out.embark}`);
  }

  const places = (await def.places(player, h.id)).map((p) => ({ ...p, ship: shipFee(tilesBetween(P.lot, p.zone)) }))
    .sort((a, b) => a.ship - b.ship);
  if (!places.length) return say(`There's nowhere with room for the ${name} just now.`);
  const to = byWord(places, args.slice(2).join(' '));
  if (!to) {
    return say(`Where to? Each price is the ${h.fee}₵ tow and the delivery.\n`
      + places.map((p, i) => `${i + 1}. ${link(`impound ship ${h.id} ${p.id}`, esc(p.name))}, ${h.fee + p.ship}₵`).join('\n'));
  }
  const cost = h.fee + to.ship;
  if ((player.credits || 0) < cost) return short(player, cost);
  const r = await payAnd(player, cost, 'towing:ship', () => def.deliver(player, h.id, P.lot.id, to.id));
  if (r.short) return short(player, cost);
  if (!r.out) return say(`They can't get the ${name} in there. ${dim('You haven\'t been charged.')}`);
  return say(`<span class="item-grant">You pay the ${cost}₵. The ${name} is on its way to ${esc(to.name)}.</span> ${dim('It\'ll be there before you are.')}`);
}

// Towed while they were away: said once they've come round.
on('player.login', ({ id }) => {
  setTimeout(async () => {
    const P = getLivePlayer(id) && pound();
    if (!P) return;
    const held = await heldFor(id, P.lot.id).catch(() => []);
    if (held.length) sendToPlayer(id, { type: 'output', message: `<span class="text-amber">${esc(P.lot.name)} has your ${held.map((h) => esc(h.name)).join(' and your ')}.</span> ${link('impound', 'impound')}` });
  }, 5000).unref?.();
});

export const commands = { impound: cmdImpound };
export const _test = { pound, tileOf, heldFor, warned, coming };
