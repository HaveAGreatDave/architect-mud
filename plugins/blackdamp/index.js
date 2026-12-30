// WHAT WORKS IN BLACKDAMP (docs/proposals/blackdamp.md, README.md). Its rooms are scripts/content/blackdamp-rooms.mjs and the
// cloak over it is plugins/cloak; this is the way down, the red lever, the pens and the copper room. Each of them is a flag on
// the content, so nothing here names a room.
//
// ⚠ THE PLANT IS THE POWER GRID'S OWN GENERATOR and there's no second copy of whether it's running. Pulling the lever gives its
// row a `recover_after`, exactly as a storm or a pulse does, so the lamps go out by the same code and it comes back by itself,
// through a restart as well. Anything else that takes the power out stops the engine and drops the cloak the same way.
import { getZone, getZoneFurniture, getZoneDoors, getAllZones, getLivePlayer, getZonePlayers, getDoorForEdge, hasActivePlayers, world } from '../../server/engine/world.js';
import { sendToPlayer, sendToZone } from '../../server/engine/messaging.js';
import { on } from '../../server/engine/events.js';
import { schedule } from '../../server/engine/scheduler.js';
import { markNoisy } from '../../server/engine/sounds.js';
import { registerMoveGate } from '../../server/engine/movement-gates.js';
import { patchGenerator, recomputePower, isZonePowered } from '../../server/engine/environment.js';
import { recomputeEquipped } from '../../server/engine/commands/inventory.js';
import { switchesAnswer } from '../flight/hangars.js';
import { dropCloak } from '../cloak/index.js';
import { readBoard, boardWords, strike } from './pens.js';

const DOWN_MIN = 6;                 // minutes the plant stays stopped if nobody starts it again
const REST_MS = 12 * 60_000;        // and how long the lever is chained up for after that
const PENS_MS = 3000;
const out = (message) => ({ type: 'output', message }), err = (message) => ({ type: 'error', message });

// ── THE WAY DOWN ── `flags.way_in` on the room at the top: { dir, needs: { org, min, flag }, say }
const may = new Map();              // player id -> { zone: true/false }, worked out as they come in, for the doorway's own card
const wayOf = (from, to) => { const z = getZone(from), w = z?.flags?.way_in; return w && z.exits?.[w.dir] === to ? w : null; };
const staff = (p) => ['admin', 'dev'].includes(p?.role);
export const letDown = async (player, w) => staff(player) || switchesAnswer(player.id, w.needs);
registerMoveGate(async ({ player, from, to }) => {
  const w = player && wayOf(from?.id ?? from, to?.id ?? to);
  if (!w || await letDown(player, w)) return;
  return { block: true, message: w.say || 'It doesn\'t open.' };
}, 'blackdamp:way_in');
function barred(zoneId, to, player) {
  const w = player && wayOf(zoneId, to);
  return w && may.get(player.id)?.[zoneId] === false ? { name: 'Bolted from below' } : undefined;
}

// the grid, as much of it as this needs (the regress run has no power in it, and stands its own in)
export const GRID = {
  powered: (zoneId) => isZonePowered(zoneId),
  start: async (gen) => { await patchGenerator(gen, { drop: ['recover_after'] }); await recomputePower(); },
  stop: async (gen, minutes) => { await patchGenerator(gen, { flags: { recover_after: new Date(Date.now() + minutes * 60_000).toISOString() } }); await recomputePower(); },
};
// ── THE PLANT ── `flags.stop_lever: { gen, cloak }` on the piece with the lever on it
const plants = new Map();           // generator id -> { zone, piece, gen, cloak, stopped, restAt }
function findPlants() {
  if (plants.size) return plants;
  for (const z of getAllZones((q) => q.flags?.works === 'plant')) for (const f of getZoneFurniture(z.id)) {
    const s = f.flags?.stop_lever; if (s?.gen) plants.set(s.gen, { zone: z.id, region: z.flags.region_id || null, piece: f.id, gen: s.gen, cloak: s.cloak || null, stopped: false, restAt: 0 });
  }
  return plants;
}
const plantIn = (zoneId) => [...findPlants().values()].find((p) => p.zone === zoneId);
const plantOver = (zone) => [...findPlants().values()].find((p) => p.region && p.region === zone?.flags?.region_id && zone.flags.is_interior);
const inPlace = (p) => [...world.players.values()].filter((q) => plantOver(getZone(q?.current_zone)) === p);

async function pull(args, raw, player) {
  const p = plantIn(player.current_zone);
  const words = args.map((a) => String(a).toLowerCase()).filter((w) => !['the', 'a', 'red', 'big', 'stop'].includes(w));
  if (!p || (words.length && !words.some((w) => /^(lever|handle|valves?)$/.test(w)))) return undefined;
  if (p.busy) return err('Somebody already has hold of it.');
  p.busy = true;
  try {
    if (!GRID.powered(p.zone)) {
      await GRID.start(p.gen);
      sendToZone(p.zone, { type: 'output', message: `${player.handle} hauls the red lever back up. The engine says chuff, thinks about it, and says it again.` }, player.id);
      turned(p);
      return out('You haul the lever back up. The engine says chuff, thinks about it, and says it again. The lamps come up orange and then yellow.');
    }
    if (Date.now() < p.restAt) return err('There\'s a chain round it with a padlock on, and a card that says "NOT AGAIN". It\'ll be off in a while.');
    p.restAt = Date.now() + DOWN_MIN * 60_000 + REST_MS;
    await GRID.stop(p.gen, DOWN_MIN);
    sendToZone(p.zone, { type: 'output', message: `${player.handle} pulls the red lever.` }, player.id);
    turned(p);
    return out('You lean on the lever and it goes over all at once. Steam roars off up a pipe. The engine makes three more turns, each slower than the last, and stops.');
  } finally { p.busy = false; }
}
const SAYS = {
  stop: 'The lamps go orange, then red, then out. The noise you\'d stopped hearing stops. Somewhere down the tube a voice says one word, and it\'s a rude one.',
  start: 'Far off, the engine coughs and gets going. The lamps come up orange, and then yellow.',
};
// The plant has stopped or started, whoever did it and however: said once to everybody in the place, and to every page
function turned(p) {
  const stopped = !GRID.powered(p.zone); if (stopped === p.stopped) return;
  p.stopped = stopped;
  if (p.cloak) dropCloak(p.cloak, stopped);
  for (const q of inPlace(p)) { sendToPlayer(q.id, plantMsg(p)); if (q.current_zone !== p.zone) sendToPlayer(q.id, { type: 'output', message: SAYS[stopped ? 'stop' : 'start'] }); }
}
const plantMsg = (p) => ({ type: 'works_state', stopped: p.stopped });

// ── THE PENS ── `flags.pens` on the board
const boardIn = (zoneId) => getZoneFurniture(zoneId).find((f) => Array.isArray(f.flags?.pens));
const seesBoard = (zone) => [zone, ...Object.values(zone?.exits || {}).map((id) => getZone(id))].find((z) => z && z.flags?.works === 'pens');
function sendPens(q, zone, now = Date.now()) {
  const f = zone && boardIn(zone.id); if (!f) return;
  sendToPlayer(q.id, { type: 'works_pens', zone: zone.id, pens: readBoard(f.flags.pens, { now, at: zone.id }) });
}

// ── THE COPPER ROOM ── `flags.faraday`: while every door on it is shut, nothing electrical in it works
const doorsOn = (z) => Object.values(z.exits || {}).map((to) => getDoorForEdge(z.id, to)?.door).filter(Boolean);
export const isSealed = (z) => { if (!z?.flags?.faraday) return false; const d = doorsOn(z); return d.length > 0 && d.every((q) => !q.is_open && q.hp !== 0); };
const DEAD = {
  on: 'The door shuts on its seal. A hum that you\'d stopped noticing stops too, and it leaves a hole.',
  off: 'The hum comes back, all of it at once, and it\'s louder than you remember.',
  chrome: 'Everything in you that runs on a current has stopped. You\'re heavier than you thought you were.',
  chromeBack: 'Your chrome catches, stutters and comes back up.',
};
const FOREVER = 8.64e15;
function deaden(q, on) {
  if (!!q._copperRoom === on) return;
  if (on) q._copperRoom = { was: q._augFriedUntil || 0 };
  const was = q._copperRoom.was, chrome = !!q.chromed;
  q._augFriedUntil = on ? FOREVER : was > Date.now() ? was : 0;
  if (!on) q._copperRoom = null;
  q.deadAir = on;   // (plugins/tablet)
  if (chrome) recomputeEquipped(q).catch(() => {});
  sendToPlayer(q.id, { type: 'dead_air', on });
  // (a moment later, or it's read before the line about going through the door)
  setTimeout(() => sendToPlayer(q.id, { type: 'output', message: DEAD[on ? 'on' : 'off'] + (chrome ? ' ' + DEAD[on ? 'chrome' : 'chromeBack'] : '') }), 150).unref?.();
}
const settle = (q) => deaden(q, isSealed(getZone(q.current_zone)));

// ── coming and going ──
async function arrived(q, zoneId, from) {
  const z = getZone(zoneId); if (!z) return;
  if (q._copperRoom || z.flags?.faraday) settle(q);
  const w = z.flags?.way_in;
  if (w) { const ok = await letDown(q, w); may.set(q.id, { ...(may.get(q.id) || {}), [zoneId]: ok }); } else if (may.has(q.id) && !wayOf(from, zoneId)) may.delete(q.id);
  const p = plantOver(z);
  if (p && plantOver(getZone(from)) !== p) sendToPlayer(q.id, plantMsg(p));
  const board = p && seesBoard(z);
  if (board && seesBoard(getZone(from)) !== board) sendPens(q, board);
}
on('zone.entered', ({ actor, zone, from }) => { const q = actor?.id && getLivePlayer(actor.id); return q ? arrived(q, zone, from) : undefined; });
on('player.login', ({ id }) => { const q = getLivePlayer(id); return q ? arrived(q, q.current_zone, null) : undefined; });
on('player.logout', ({ id }) => { may.delete(id); });
on('door.toggled', ({ zoneId, targetZoneId }) => { for (const id of [zoneId, targetZoneId]) if (getZone(id)?.flags?.faraday) for (const q of getZonePlayers(id)) { const live = getLivePlayer(q.id); if (live) settle(live); } });
on('weather.lightningStrike', (s) => strike(s));

let beat = 0;
export function tick(now = Date.now()) {
  tellSounds();
  for (const p of findPlants().values()) {
    turned(p);
    if (now - beat < PENS_MS || p.stopped) continue;
    for (const q of inPlace(p)) sendPens(q, seesBoard(getZone(q.current_zone)), now);
  }
  if (now - beat >= PENS_MS) beat = now;
}
schedule('1s', () => { if (hasActivePlayers()) tick(); });

// ── in words ──
function describePiece(f) {
  const lever = f.flags?.stop_lever, p = lever && plants.get(lever.gen);
  if (lever) return GRID.powered(f.zone_id) ? (p && Date.now() < p.restAt ? 'The red lever has a chain round it.' : 'The red lever is up.') : 'The red lever is down, and nothing on the wall is moving. <b>pull lever</b> would start it again.';
  if (Array.isArray(f.flags?.pens)) return GRID.powered(f.zone_id) ? boardWords(f.flags.pens, { at: f.zone_id }) : 'Every pen has stopped where it was. The paper has stopped as well.';
  return undefined;
}
// ── what a room smells of and sounds like ── `flags.senses: { smell: [text, strength, engine], sound: [...] }`, `engine` true
// for what stops when the plant does. A room with a sound says so to the index `listen` goes by, once, at the first beat
const sensed = (zone, k, source) => { const q = zone?.flags?.senses?.[k]; return !q || (q[2] && plantOver(zone) && !GRID.powered(zone.id)) ? [] : [{ text: q[0], strength: Number(q[1]) || 5, ...(source ? { source } : {}) }]; };
let told = false;
const tellSounds = () => { if (told) return; told = true; for (const z of getAllZones((q) => q.flags?.senses?.sound)) markNoisy(z.id, 'senses'); };
export const hooks = {
  'zone.smells': (zone) => sensed(zone, 'smell'),
  'zone.sounds': (zone) => sensed(zone, 'sound'),
  'room.barred': barred,
  'furniture.describe': describePiece,
  'zone.describeRoom': (zone) => (isSealed(zone) ? 'The door is shut. Nothing electrical works in here, including anything of yours.' : plantOver(zone) && !GRID.powered(zone.id) ? 'The engine has stopped. What light there is comes from the oil lamps.' : null),
};
export const commands = { pull };
// offered on the lever's own piece: a button in the room, an action on examine
export const specializedActions = [{ verb: 'pull', requiredFlag: 'stop_lever', handler: null }];
export const _test = { plants, findPlants, turned, may, settle, arrived, boardIn, seesBoard, plantOver, getZoneDoors, REST_MS, GRID };
console.log('[blackdamp] Plugin loaded.');
