// INSTANCES: a set of authored rooms that every player gets their own copy of.
//
// A zone with `flags.instance: "<group>"` is a template. The first time a player is put into one (a move, or logging in
// there), they get a private copy of every room in that group: transient zones (RAM only, world.registerTransientZone)
// with ids `<template>~<playerId>`, their exits inside the group pointed at the copies, and RAM-only copies of the
// rooms' furniture and NPCs. Exits leading out of the group are left alone, so walking out of the last room goes to
// the real world. Leaving the group, or logging out, throws the copies away; nothing about them is ever written.
//
//   enterInstance(player, zoneId)  the zone the player should really be put in: their copy if zoneId is a template
//   instanceOf(zoneId)             { group, owner, template } for a copy, else null
//   templateOf(zoneId)             (world.js) the authored room a copy is of, or the id itself. Code that asks "is the
//                                  player in room X" asks `templateOf(player.current_zone) === X`
//   dropInstances(playerId)        throw away every copy this player has
//
// A copy saves as its template (world.persistableZone), so a relog lands in a fresh copy. Copies carry
// `instance_of`, `instance_group` and `instance_owner`; everything else is the template's, flags included, so a
// room's lighting, its 3D spec and its music come along. What's keyed by the AUTHORED id elsewhere (power_zones rows,
// door rows, zone_edges) doesn't follow: an instanced room should be always_lit and walled by its own exits.
// Enemies aren't copied (no instanced room has any yet).
//
// First user: the prologue's four intro rooms (flags.instance "intro"). Next: dreams (docs/systems-dreams.md).

import {
  world, getZone, getAllZones, registerTransientZone, removeTransientZone, getZoneFurniture, getZoneNpcs,
  cacheTransientFurniture, dropTransientFurniture, getLivePlayer, removePlayerFromZone,
} from './world.js';
import { allExits } from './exits.js';
import { on } from './events.js';

const SEP = '~';
// playerId -> Map(group -> { group, owner, zones: [copy ids], furniture: [ids], npcs: [ids] })
const byPlayer = new Map();

export const copyId = (templateId, playerId) => `${templateId}${SEP}${playerId}`;

export function instanceOf(zoneId) {
  const z = zoneId && getZone(zoneId);
  return z?.instance_of ? { group: z.instance_group, owner: z.instance_owner, template: z.instance_of } : null;
}

function templatesOf(group) {
  return getAllZones().filter((z) => z && !z.instance_of && z.flags?.instance === group);
}

function build(group, playerId) {
  const tpls = templatesOf(group);
  const ids = new Set(tpls.map((z) => z.id));
  const inst = { group, owner: playerId, zones: [], furniture: [], npcs: [] };
  for (const t of tpls) {
    const id = copyId(t.id, playerId);
    const exits = {};
    for (const { dir, target } of allExits(t)) {
      const to = ids.has(target) ? copyId(target, playerId) : target;
      exits[dir] = exits[dir] == null ? to : [].concat(exits[dir], to);
    }
    registerTransientZone({
      ...t, id, exits, flags: { ...t.flags },
      instance_of: t.id, instance_group: group, instance_owner: playerId,
      players: undefined, enemies: undefined, npcs: undefined, corpses: undefined,
    });
    inst.zones.push(id);
    for (const f of getZoneFurniture(t.id)) {
      const fid = copyId(f.id, playerId);
      cacheTransientFurniture({ ...f, id: fid, zone_id: id, flags: { ...(f.flags || {}) }, instance_of: f.id });
      inst.furniture.push(fid);
    }
    for (const n of getZoneNpcs(t.id)) {
      const nid = copyId(n.id, playerId);
      world.npcs.set(nid, {
        ...n, id: nid, zone_id: id, home_zone: id, flags: { ...(n.flags || {}) }, instance_of: n.id,
        _ai: { currentNode: null, waitUntil: null, patrolPath: [], patrolTarget: null, patrolMode: 'walk', patrolIndex: 0, alertCooldown: 0, lastSay: 0, flags: {} },
      });
      getZone(id).npcs.add(nid);
      inst.npcs.push(nid);
    }
  }
  return inst;
}

/** The zone this player should be put in for `zoneId`: their own copy of it when it's an instanced template. */
export function enterInstance(player, zoneId) {
  const z = zoneId && getZone(zoneId);
  const group = z && !z.instance_of && z.flags?.instance;
  if (!group || !player?.id) return zoneId;
  let mine = byPlayer.get(player.id);
  if (!mine) byPlayer.set(player.id, (mine = new Map()));
  if (!mine.has(group)) mine.set(group, build(group, player.id));
  return copyId(zoneId, player.id);
}

function drop(playerId, group) {
  const mine = byPlayer.get(playerId);
  const inst = mine?.get(group);
  if (!inst) return;
  for (const nid of inst.npcs) world.npcs.delete(nid);
  for (const fid of inst.furniture) dropTransientFurniture(fid);
  for (const zid of inst.zones) {
    for (const pid of getZone(zid)?.players || []) removePlayerFromZone(pid, zid);
    removeTransientZone(zid);
  }
  mine.delete(group);
  if (!mine.size) byPlayer.delete(playerId);
}

export function dropInstances(playerId) {
  for (const group of [...(byPlayer.get(playerId)?.keys() || [])]) drop(playerId, group);
}

export const _liveInstances = () => [...byPlayer.values()].reduce((n, m) => n + m.size, 0);

// Walking out of the group (the intro's tube into the vat) ends that instance, once the move has finished; logging
// out ends all of a player's.
on('zone.entered', ({ actor, zone, from }) => {
  const was = instanceOf(from);
  if (!was || !actor?.id || was.owner !== actor.id) return;
  if (instanceOf(zone)?.group === was.group) return;
  setTimeout(() => {
    const p = getLivePlayer(actor.id);
    if (p && instanceOf(p.current_zone)?.group === was.group) return;   // came back in meanwhile
    drop(actor.id, was.group);
  }, 0);
});
on('player.logout', ({ id }) => { if (id) dropInstances(id); });
