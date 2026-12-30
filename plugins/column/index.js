// THE COLUMN: the Wildblood war party on the road.
//
// Nine vehicles leave the Deadleg yard, fill up at the Slake and drive every void highway there is,
// stopping outside each city, and come home twice a tour to mend. It takes about an hour. They toll
// people, they chase people who won't pay, and they can be shot to pieces.
//
//   tour.js     this week's roads, end to end, as one closed line with the stops on it
//   convoy.js   where all nine are, in RAM, and the contacts every view draws
//   where.js    where a player is, as the column sees them
//   meet.js     the hail, the toll, the chase and coming aboard
//   cages.js    being taken prisoner, and getting out
//   hurt.js     damage, wrecks, loot, and what it costs with the Wildblood
//   ride.js     riding along
//   lines.js    everything it says
//
// ⚠ EVERYTHING HERE IS RAM. The place comes back from the clock after a restart and the damage
// doesn't. The one row it owns is a player flag, `column_captive`.
//
// ⚠ A PRICE NEVER DEPENDS ON THE COLUMN UNTIL THE TICK HAS RUN. The market and freight hooks answer
// only once `rolling`, so the regress, which runs no ticks, sees the plain day's prices.
//
// Design: docs/proposals/scarletwastes-rebuild.md. Lore: docs/lore-wildblood.md.
import { schedule } from '../../server/engine/scheduler.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { getEquippedWeapon, patchInventoryCustomData } from '../../server/engine/inventory.js';
import { tagValue } from '../../server/engine/tags.js';
import { skillCheck, awardSkillUse } from '../../server/engine/skills.js';
import { wear } from '../../server/engine/durability.js';
import { on as onEvent } from '../../server/engine/events.js';
import { REGIONS } from '../trucking/market.js';
import { roadKm } from '../trucking/corridor.js';
import { rigs } from '../trucking/state.js';
import { C, on, ensure, advance, contactsNear, nearest, roadNow, howl, alive, comingTo } from './convoy.js';
import { REGION_NAMES, HOME } from './tour.js';
import { mphToTiles, CRUISE_MPH } from '../../client/shared/column-route.js';
import { everybody, whereIs, DECK } from './where.js';
import { cmdToll, tickMeet, forgetMeetings, provoke, dropMeeting, standing, busyWith, boardedAt } from './meet.js';
import { tickCages, onRespawnZone, plead, ransom, pry } from './cages.js';
import { strike, strip, struckFromAir, onTheAir, nameRoads, forgetHurt } from './hurt.js';
import { cmdRide, cmdOff, atStop, pulledAway, thrownOff } from './ride.js';
import * as L from './lines.js';

const bare = (region) => (REGION_NAMES[region] || region || '').replace(/^the /, '');
export const roadName = (r = roadNow()) => (r ? `${bare(r.a)} to ${bare(r.b)} road` : 'home road');
nameRoads(roadName);
const out = (message, type = 'output') => ({ type, message });

// ── What the road hears ──
const warned = new Set();           // drivers who've been told what's in front of them this trip
on.road = (road, quiet) => { warned.clear(); if (!quiet) onTheAir(L.pick(L.ROAD_WORD).replace('$road', roadName(road))); };
on.home = (quiet) => { forgetHurt(); forgetMeetings(); warned.clear(); if (!quiet && rolling) onTheAir(L.pick(L.ROAD_CLEAR)); };
on.stop = (stop, quiet) => { if (!quiet) atStop(stop); };
on.depart = (stop, quiet) => { if (!quiet) pulledAway(); };
on.whereIs = (id) => boardedAt(id) || whereIs(id);
onEvent('column.wrecked', ({ vehicle }) => { if (vehicle === 'column_howl') thrownOff(); });
onEvent('player.logout', ({ id }) => { if (id) { seen.delete(id); warned.delete(id); dropMeeting(id, { left: true }).catch(() => {}); } });
onEvent('player.death', ({ player }) => { if (player?.id) dropMeeting(player.id).catch(() => {}); });

const WARN_FROM = 14, WARN_TO = 45;
function warnDrivers() {
  const h = howl(), road = roadNow();
  if (!road || C.rout) return;
  for (const rig of rigs.values()) {
    if (rig.leg !== 'corridor' || rig.cbOff || warned.has(rig.playerId) || !Number.isFinite(rig.x)) continue;
    const dx = h.x - rig.x, dy = h.y - rig.y, d = Math.hypot(dx, dy);
    if (d < WARN_FROM || d > WARN_TO) continue;
    const a = (rig.heading || 0) * Math.PI / 180;
    if ((dx * Math.sin(a) - dy * Math.cos(a)) / d < 0.5) continue;         // it isn't in front of them
    warned.add(rig.playerId);
    sendToPlayer(rig.playerId, { type: 'emote', message: L.cb(L.pick(L.AHEAD).replace('$km', String(Math.max(1, Math.round(roadKm(d)))))) });
  }
}

// ── What somebody standing by the road notices ──
//
// One line as it comes, one as it passes and one when it's gone, however many vehicles there are.
const seen = new Map();             // playerId -> how far through that they are
function noticed() {
  const h = howl();
  if (!alive(h)) return;
  for (const { p, w } of everybody()) {
    const d = Math.hypot(h.x - w.x, h.y - w.y), was = seen.get(p.id);
    if (d > 22) { if (was) seen.delete(p.id); continue; }
    const tell = (step, line) => { seen.set(p.id, step); if (line && !busyWith(p.id)) sendToPlayer(p.id, { type: 'ambient', message: L.amb(line) }); };
    if (C.stop && d <= 3 && was !== 'standing') tell('standing', L.STANDING[C.stop.kind]);
    else if (!C.stop && d <= 2.2 && was !== 'passing' && was !== 'gone') tell('passing', w.kind === 'foot' ? L.pick(L.PASSING) : null);
    else if (!C.stop && d > 7 && (was === 'passing' || was === 'standing')) tell('gone', w.kind === 'foot' ? L.pick(L.PASSED) : null);
    else if (!was && !C.stop && d <= 18) tell('coming', L.pick(L.COMING));
  }
}

let rolling = false;
export async function columnTick(nowMs = Date.now()) {
  rolling = true;
  advance(nowMs);
  noticed();
  warnDrivers();
  await tickMeet(nowMs);
  await tickCages(nowMs);
}
schedule('1s', () => columnTick().catch((e) => console.error('[column] tick:', e.message)));

// ── The words ──
async function cmdColumn(args, raw, player) {
  const sub = (args[0] || '').toLowerCase();
  if (sub === 'ride' || sub === 'join') return cmdRide(player);
  if (sub === 'off' || sub === 'leave') return cmdOff(player);
  if (sub === 'strip' || sub === 'loot') { advance(); return strip(player, whereIs(player)); }
  advance();
  const road = roadNow(), next = comingTo(), aboard = player.current_zone === DECK;
  const down = [...C.vehicles.values()].filter((v) => !alive(v)).length;
  let line;
  if (C.rout) line = 'Word is somebody burned the Howl, and what\'s left of the column is running for home.';
  else if (C.stop) line = `Word is the column's stopped ${C.stop.kind === 'gate' ? 'outside' : 'at'} ${C.stop.name}.`;
  else line = road ? `Word is the column's on the ${roadName(road)}, heading for ${REGION_NAMES[road.b]}.` : 'Word is the column\'s at home, in the Scarletwastes.';
  if (down && !C.rout) line += ` It's ${down === 1 ? 'one vehicle' : `${down} vehicles`} short.`;
  if (next && (aboard || await standing(player) === 'friend')) {
    const min = Math.max(1, Math.round((C.stop ? C.stopLeft : next.d / mphToTiles(CRUISE_MPH)) / 60));
    line += ' ' + L.dim(C.stop ? `It pulls out in about ${min} minute${min === 1 ? '' : 's'}. ${L.act('column', aboard ? 'off' : 'ride')}` : `${next.stop.name} in about ${min} minute${min === 1 ? '' : 's'}.`);
  }
  return out(line);
}

// A gun on foot. Not `attack`: a truck isn't in the room with you, it's going past.
const SHOT_R = 3.2, SHOT_MS = 1800, VEHICLE_MUL = 2.2;
export async function cmdShoot(args, raw, player, broadcast, nowMs = Date.now()) {
  if (!C.tour) return undefined;
  advance(nowMs);
  const w = whereIs(player), want = args.join(' ').toLowerCase().replace(/^(at )?(the )?/, '');
  if (!w) return undefined;
  const near = [...C.vehicles.values()].filter(alive).map((v) => ({ v, d: Math.hypot(v.x - w.x, v.y - w.y) })).filter((e) => e.d <= 14).sort((a, b) => a.d - b.d);
  if (!near.length) return undefined;
  if (w.kind !== 'foot') return out('Not from the driving seat. You could always hit it with what you\'re driving.');
  const pickd = want ? near.find((e) => e.v.def.words.some((x) => x === want) || e.v.def.name.includes(want)) : near[0];
  if (!pickd) return out('None of them answers to that.');
  const { v, d } = pickd;
  if (d > SHOT_R) return out(`${v.def.name[0].toUpperCase()}${v.def.name.slice(1)} is too far off.`);
  const gun = await getEquippedWeapon(player), dmg = gun && tagValue(gun, 'damage', {});
  if (!gun || tagValue(gun, 'weapon_skill') !== 'firearms' || !dmg?.max) return out('You\'d need a gun in your hand for that.');
  if (nowMs - (player._columnShot || 0) < SHOT_MS) return out('Not yet.');
  const cap = Number(tagValue(gun, 'ammo_capacity')) || 0, had = cap ? Math.min(cap, Math.max(0, Math.floor(Number(gun.custom_data?.ammo ?? cap)))) : 0;
  if (cap && had < 1) return out(`The ${gun.name} is empty.`, 'error');
  player._columnShot = nowMs;
  if (cap) {
    gun.custom_data = { ...(gun.custom_data || {}), ammo: had - 1 };        // the cached row is the one the next shot reads
    await patchInventoryCustomData([[gun.inv_id, { ammo: had - 1 }]]);
  }
  wear(player, gun, 1, 'shot');
  const r = await skillCheck(player, 'firearms', v.mph > 6 ? 6 : 3);
  await awardSkillUse(player.id, 'firearms', Math.abs(r.margin));
  provoke(player, nowMs);
  const rounds = cap ? ` ${L.dim(`${had - 1}/${cap}`)}` : '';
  if (!r.success) return out(`You miss ${v.def.name}.${rounds}`);
  const hit = strike(v, (dmg.min + Math.random() * (dmg.max - dmg.min)) * VEHICLE_MUL, player, nowMs);
  return out(!hit || hit.wrecked ? rounds.trim() : L.pick(L.HIT).replace('$who', v.def.name).replace('$pct', hit.pct).replace(/^the/, 'The') + rounds);
}

export const commands = {
  column: cmdColumn,
  toll: cmdToll,
  shoot: cmdShoot,
  plead: (args, raw, player) => plead(player),
  ransom: (args, raw, player) => ransom(player),
  pry: (args, raw, player) => pry(player),
};

// ── What a held road does to trade ──
//
// While it's on a road, what's made at one end is dear at the other, and a contract across that road
// pays danger money (trucking applies both, on the quote only).
const SCARCE = 1.25, DANGER = 1.25;
const held = () => (rolling && C.tour && !C.rout ? roadNow() : null);
const across = (region) => { const r = region && held(); return !r ? null : r.a === region ? r.b : r.b === region ? r.a : null; };
export function marketPressure(region, key) {
  const other = across(region);
  if (!other) return undefined;
  return (REGIONS[other]?.[key] ?? 1) < 0.9 && !((REGIONS[region]?.[key] ?? 1) < 0.9) ? SCARCE : undefined;
}
export const freightHazard = (from, to) => (across(from) === to ? DANGER : undefined);
export function freightNote(region) {
  const other = across(region);
  return other ? `The Wildblood column is on the ${roadName()}. Goods from ${REGION_NAMES[other]} are short, and runs there pay danger money.` : undefined;
}

export const hooks = {
  'vehicle.contacts': (x, y, range) => contactsNear(x, y, range),
  'vehicle.struck': (hit) => struckHook(hit),
  'player.respawnZone': onRespawnZone,
  'market.pressure': marketPressure,
  'freight.hazard': freightHazard,
  'freight.note': freightNote,
};
function struckHook(hit) {
  const r = struckFromAir(hit);
  if (r && hit.player) provoke(hit.player);
  return r;
}

export { contactsNear as columnContactsNear };
export const _test = { C, ensure, advance, HOME, nearest, seen, warned, setRolling: (v) => { rolling = v; }, noticed, warnDrivers };
console.log('[column] Plugin loaded.');
