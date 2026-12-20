// Scavenging plugin.
//
// A perpetual, posture-based search action. `posture === "scavenging"` is the
// authoritative activity flag (see docs/systems-posture.md): it inherits every
// engine force-stand interruption (moving, attacking, being attacked) for free.
// A companion `player.scavengeState = { zoneId, depth, tool, streak, lastAttempt }`
// carries the bookkeeping the posture string can't; posture is authoritative, so
// when it stops reading "scavenging" this plugin discards the stale state.
//
// A zone's ground is a stack of layers, top first:
//   depth 0  zones.flags.scavenging_table_id      searched by hand (`scavenge`)
//   depth 1+ zones.flags.scavenging_layers[i]     { table_id, tool } dug with a tool (`dig`)
// Any layer may be missing; a zone can have a dig layer and nothing loose on top.
// Each layer keeps its own stock: depth 0 under the zone id (as before layers
// existed), depth n under `${zoneId}#${n}`. Replenish is lazy (zone-stock.js).
// See docs/systems-scavenging.md.

import { randomUUID } from 'crypto';
import { query } from '../../server/models/db.js';
import { getZone, getLivePlayer } from '../../server/engine/world.js';
import { registerActivity } from '../../server/engine/activity-tick.js';
import { effectiveSkill, awardSkillUse } from '../../server/engine/skills.js';
import { sendToPlayer, sendToZone } from '../../server/engine/messaging.js';
import { on, emit } from '../../server/engine/events.js';
import { gatherHook } from '../../server/engine/plugins.js';
import { setPosture, forceStand } from '../../server/engine/posture.js';
import { escAttr } from '../../server/engine/text.js';
import { loadZoneStock } from '../../server/engine/zone-stock.js';
import { resolveInventoryItem } from '../../server/engine/inventory.js';
import { pick, pickWeighted } from '../../server/engine/util.js';
import { addDirt, DIRT_STAIN } from '../../server/engine/hygiene.js';
import { stainClothing } from '../../server/engine/bodily.js';

const ATTEMPT_MS = 3500;   // per-attempt cadence, sibling to the attack cooldown
const DIG_MS = 5000;       // a spadeful takes longer than a rummage
const MAX_SWING = 14;      // best possible 2d8-2d8 roll, the reachability ceiling
const HINT_STREAK = 3;     // consecutive failures before the "search harder" nudge

// The tools a layer can ask for. A new kind of digging is a row here and a tag on
// the item, nothing else. `tag` is the carried-item gate (the mining_tool pattern).
const TOOLS = {
  shovel: { tag: 'digging_tool', noun: 'a shovel', verbing: 'digging' },
};

const DEFAULT_PLAYER_FLAVOR = [
  'You dig through a heap of debris, tossing aside the worthless bits.',
  'You pry back a sheet of buckled metal and grope around underneath.',
  'You overturn a mound of rubble, squinting at what it was hiding.',
  'You paw through a tangle of scrap, wire, and rot.',
  'You sift through the grime and grit, feeling for anything solid.',
  'You crack open a crushed container and rifle through its guts.',
];
const DEFAULT_DIG_FLAVOR = [
  'You stamp the blade in and lever up a clod of packed dirt.',
  'You turn over another spadeful and break it up with the edge.',
  'The shovel hits something that rings, and it turns out to be a stone.',
  'You dig down another few inches and fan the spoil out beside the hole.',
  'You scrape the side of the hole and pick through what falls.',
];
const DEFAULT_BROADCAST = ['starts picking through the area, scavenging for anything useful.'];
const DEFAULT_DIG_BROADCAST = ['starts digging.'];

function roll2d8() { return Math.floor(Math.random() * 8) + 1 + Math.floor(Math.random() * 8) + 1; }

// ── Layers ────────────────────────────────────────────────────────────────────

export function layersOf(zone) {
  const f = zone?.flags || {};
  const out = [];
  if (f.scavenging_table_id) out.push({ depth: 0, table_id: f.scavenging_table_id, tool: null, key: zone.id });
  const deep = Array.isArray(f.scavenging_layers) ? f.scavenging_layers : [];
  deep.forEach((l, i) => {
    if (!l?.table_id) return;
    out.push({ depth: i + 1, table_id: l.table_id, tool: TOOLS[l.tool] ? l.tool : 'shovel', key: `${zone.id}#${i + 1}` });
  });
  return out;
}

const hasTool = async (playerId, tool) => !tool || !!(await resolveInventoryItem(playerId, { tag: TOOLS[tool].tag }));

function flavorPools(table, tool) {
  const m = table.messages || {};
  const dig = !!tool;
  const p = dig ? m.dig : m.player, b = dig ? m.dig_broadcast : m.broadcast;
  return {
    player: Array.isArray(p) && p.length ? p : dig ? DEFAULT_DIG_FLAVOR : DEFAULT_PLAYER_FLAVOR,
    broadcast: Array.isArray(b) && b.length ? b : dig ? DEFAULT_DIG_BROADCAST : DEFAULT_BROADCAST,
  };
}

// How picked over a layer looks, never a number: the panel and the text both say it.
function lookOf(entries) {
  const max = entries.reduce((s, e) => s + e.max_qty, 0), cur = entries.reduce((s, e) => s + e.current_qty, 0);
  if (!max || !cur) return 'clean';
  const r = cur / max;
  return r > 0.75 ? 'untouched' : r > 0.35 ? 'picked over' : 'nearly bare';
}

// ── The ground mark: how far the dig layers have been emptied, 0..1 ─────────
// RAM only. Known once somebody has read a zone's dig layers since boot.
const dugByZone = new Map();

async function readDug(zone, layers) {
  const deep = layers.filter((l) => l.tool);
  if (!deep.length) return 0;
  const loaded = await Promise.all(deep.map((l) => loadZoneStock(l.key, l.table_id)));
  let max = 0, cur = 0;
  for (const L of loaded) for (const e of L?.entries || []) { max += e.max_qty; cur += e.current_qty; }
  return max ? Math.round((1 - cur / max) * 100) / 100 : 0;
}

function noteDug(zoneId, dug) {
  if (dugByZone.get(zoneId) === dug) return;
  dugByZone.set(zoneId, dug);
  sendToZone(zoneId, { type: 'scavenge_ground', zoneId, dug });
}

on('zone.entered', ({ actor, zone }) => {
  if (!actor?.id) return;
  const dug = dugByZone.get(zone);
  if (dug > 0) sendToPlayer(actor.id, { type: 'scavenge_ground', zoneId: zone, dug });
  // Whether this ground can be gone through at all, for the 3-D view's F prompt. RAM only.
  const z = getZone(zone);
  sendToPlayer(actor.id, { type: 'scavenge_here', zoneId: zone, can: !!(z && layersOf(z).length) });
});

// ── The panel's picture ──────────────────────────────────────────────────────

async function layerViews(player, zone, layers) {
  const loaded = await Promise.all(layers.map((l) => loadZoneStock(l.key, l.table_id)));
  const tools = await Promise.all(layers.map((l) => hasTool(player.id, l.tool)));
  return layers.map((l, i) => ({
    depth: l.depth, tool: l.tool, toolNoun: l.tool ? TOOLS[l.tool].noun : null,
    look: lookOf(loaded[i]?.entries || []), haveTool: tools[i],
  }));
}

async function sendState(player, extra = {}) {
  const st = player.scavengeState;
  const zone = getZone(player.current_zone);
  const layers = zone ? layersOf(zone) : [];
  const views = layers.length ? await layerViews(player, zone, layers) : [];
  const active = player.posture === 'scavenging' && !!st;
  sendToPlayer(player.id, {
    type: 'scavenge_state', zoneId: player.current_zone, active,
    depth: active ? st.depth : null, tool: active ? st.tool : null,
    every: active ? (st.tool ? DIG_MS : ATTEMPT_MS) : null,
    nextAt: active ? st.lastAttempt + (st.tool ? DIG_MS : ATTEMPT_MS) : null,
    streak: active ? st.streak || 0 : 0,
    layers: views, ...extra,
  });
}

// ── State ────────────────────────────────────────────────────────────────────

function out(pid, message) { sendToPlayer(pid, { type: 'output', message }); }

// Mutates in place: clone-and-replace would orphan references the game loop holds.
function advanceState(pid, patch) {
  const cur = getLivePlayer(pid);
  if (!cur || cur.posture !== 'scavenging') return;
  cur.scavengeState = { ...cur.scavengeState, ...patch };
}

function stopScavenging(pid, zoneId, handle, extra = {}) {
  const cur = getLivePlayer(pid);
  if (!cur || cur.posture !== 'scavenging') return;
  const dig = !!cur.scavengeState?.tool;
  delete cur.scavengeState;
  forceStand(cur, 'scavenging.stop');
  sendToZone(zoneId, { type: 'zone_event', message: `${handle} stops ${dig ? 'digging' : 'scavenging'}.` }, pid);
  sendState(cur, extra).catch(() => {});
}

// ── The perpetual attempt ─────────────────────────────────────────────────────

async function runAttempt(player, st, nowMs) {
  const zone = getZone(st.zoneId);
  const layer = zone && layersOf(zone).find((l) => l.depth === st.depth);
  if (!layer) { stopScavenging(player.id, st.zoneId, player.handle); return; }
  if (layer.tool && !(await hasTool(player.id, layer.tool))) {
    out(player.id, `You've got nothing to dig with. You need ${TOOLS[layer.tool].noun}.`);
    stopScavenging(player.id, st.zoneId, player.handle);
    return;
  }

  // Something somebody put in the first dig layer (a buried dead drop) comes before
  // the loot table, and before "this ground has given up everything", since a dug-out
  // tile can still have a box in it. Providers read this spadeful's margin against
  // scavenging difficulty 4, the same roll `search` hands its providers.
  if (layer.depth === 1) {
    const swing = roll2d8() - roll2d8();
    const eff = await effectiveSkill(player, 'scavenging');
    const hits = (await gatherHook('dig.provider', { player, zoneId: st.zoneId, depth: 1, margin: eff - 4 + swing }).catch(() => [])).filter((h) => h?.found);
    if (hits.length) {
      soil(player, true);
      out(player.id, hits[0].message);
      stopScavenging(player.id, st.zoneId, player.handle, { result: 'found', found: 'something buried', dug: true });
      return;
    }
  }

  const loaded = await loadZoneStock(layer.key, layer.table_id);
  const here = layer.tool ? 'down here' : 'here';
  if (!loaded || !loaded.entries.length) {
    out(player.id, `You search, but there's nothing ${here} to find.`);
    stopScavenging(player.id, st.zoneId, player.handle);
    return;
  }
  const { table, entries } = loaded;
  const pools = flavorPools(table, layer.tool);

  const totalStock = entries.reduce((s, e) => s + e.current_qty, 0);
  if (totalStock === 0) {
    out(player.id, layer.tool ? 'You dig, but this ground has given up everything it had.' : "You search, but there's nothing left here to find.");
    stopScavenging(player.id, st.zoneId, player.handle, { result: 'clean' });
    return;
  }

  const effective = await effectiveSkill(player, 'scavenging');
  const available = entries.filter((e) => e.current_qty > 0);
  const reachable = available.filter((e) => effective + MAX_SWING >= e.difficulty);
  if (!reachable.length) {
    out(player.id, "You can tell there's something here, but you've got no shot of finding it.");
    stopScavenging(player.id, st.zoneId, player.handle, { result: 'noshot' });
    return;
  }

  const target = pickWeighted(available);
  const margin = (effective - target.difficulty) + (roll2d8() - roll2d8());
  const flavor = pick(pools.player);
  soil(player, !!layer.tool);
  await awardSkillUse(player.id, 'scavenging', margin);

  if (margin >= 0) {
    const dec = await query(
      'UPDATE scavenging_zone_stock SET current_qty=current_qty-1 WHERE zone_id=$1 AND item_id=$2 AND current_qty>0',
      [layer.key, target.item_id]
    );
    if (!dec.rowCount) { advanceState(player.id, { lastAttempt: nowMs }); return; } // raced dry
    await query(
      'INSERT INTO player_inventory (id, player_id, item_id, quantity, condition) VALUES ($1,$2,$3,1,1.0)',
      [randomUUID(), player.id, target.item_id]
    );
    emit('scavenge.found', { player, item_id: target.item_id, zoneId: st.zoneId, depth: layer.depth });
    const link = `<span class="action-link item-link" data-action="examine" data-target="${escAttr(target.name)}" title="Examine ${escAttr(target.name)}">${target.name}</span>`;
    out(player.id, `${flavor}\n<span class="item-grant">You turn up ${link} and pocket it.</span>`);
    if (totalStock - 1 === 0)
      out(player.id, layer.tool ? "That was the last of it. There's nothing more in this ground." : "That was the last of it: you've picked the area clean.");
    if (layer.tool) readDug(zone, layersOf(zone)).then((d) => noteDug(zone.id, d)).catch(() => {});
    stopScavenging(player.id, st.zoneId, player.handle, { result: 'found', found: target.name, dug: !!layer.tool, flavor });
    return;
  }

  out(player.id, `${flavor} You come up empty.`);
  const streak = (st.streak || 0) + 1;
  if (streak === HINT_STREAK) out(player.id, "There's more here than you have turned up. Keep at it.");
  advanceState(player.id, { lastAttempt: nowMs, streak });
  const cur = getLivePlayer(player.id);
  if (cur) sendState(cur, { result: 'empty' }).catch(() => {});
}

// Every attempt leaves some of the ground on you: a dig more than a rummage. Past
// DIRT_STAIN it works into the knees and cuffs as a `dirt` stain (once, unless
// something worse is already there), which a wash won't shift and laundry will.
const DIRT_PER_RUMMAGE = 3, DIRT_PER_DIG = 5;
function soil(player, dug) {
  const cur = getLivePlayer(player.id) || player;
  const d = addDirt(cur, dug ? DIRT_PER_DIG : DIRT_PER_RUMMAGE);
  if (d < DIRT_STAIN) return;
  const c = cur.clothing_contamination || {};
  const slots = ['legs', 'hands'].filter((s) => !c[s]);
  if (!slots.length) return;
  stainClothing(cur, slots, 'dirt').catch(() => {});
  out(cur.id, dug ? 'The dirt has worked its way into your clothes. Your knees and cuffs are caked with it.' : "You've got the ground all over you now: knees, cuffs, under the nails.");
}

// ── Tick ──────────────────────────────────────────────────────────────────────

registerActivity({
  posture: 'scavenging',
  stateKey: 'scavengeState',
  onTick: async (player, st, nowMs) => {
    if (nowMs - st.lastAttempt < (st.tool ? DIG_MS : ATTEMPT_MS)) return;
    await runAttempt(player, st, nowMs);
  },
  onAbandon: (player) => {
    const cur = getLivePlayer(player.id);
    if (cur) delete cur.scavengeState;
    out(player.id, 'You stop scavenging.');
    if (cur) sendState(cur).catch(() => {});
  },
});

on('player.stop', ({ player, stopped }) => {
  if (player.posture !== 'scavenging') return;
  stopScavenging(player.id, player.current_zone, player.handle);
  stopped.push('scavenging');
});

// ── Commands ─────────────────────────────────────────────────────────────────

function refuse(player) {
  if (player.posture === 'scavenging')
    return { type: 'emote', message: player.scavengeState?.tool ? "You're already digging." : "You're already digging through this place." };
  if (player.combatTargetId || player.pvpTargetId || player.npcCombatTargetId)
    return { type: 'emote', message: "You're too busy fighting to scavenge." };
  if ((player.posture || 'standing') !== 'standing')
    return { type: 'emote', message: 'You need to be on your feet to scavenge.' };
  return null;
}

async function begin(player, broadcast, layer) {
  const loaded = await loadZoneStock(layer.key, layer.table_id);
  if (!loaded || !loaded.entries.length) return null;
  const pools = flavorPools(loaded.table, layer.tool);
  // State first: setPosture fires posture.changed, and the room's people list reads
  // scavengeState.tool to pick the hand or the shovel clip.
  player.scavengeState = { zoneId: player.current_zone, depth: layer.depth, tool: layer.tool, streak: 0, lastAttempt: Date.now() - (layer.tool ? DIG_MS : ATTEMPT_MS) + 1200 };
  setPosture(player, 'scavenging');
  broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} ${pick(pools.broadcast)}` }, player.id);
  sendState(player).catch(() => {});
  return loaded;
}

async function cmdScavenge(args, raw, player, broadcast) {
  const no = refuse(player);
  if (no) return no;
  const zone = getZone(player.current_zone);
  const layers = zone ? layersOf(zone) : [];
  const top = layers.find((l) => l.depth === 0);
  // One verb, like the text game: carrying a shovel for ground that still has something in
  // it, `scavenge` digs; otherwise it is your hands.
  const deep = layers.filter((l) => l.tool);
  for (const l of deep) {
    if (!(await hasTool(player.id, l.tool))) continue;
    const st = await loadZoneStock(l.key, l.table_id);
    if ((st?.entries || []).some((e) => e.current_qty > 0)) return cmdDig(args, raw, player, broadcast);
  }
  if (!top) {
    if (deep.length && (await hasTool(player.id, deep[0].tool))) return cmdDig(args, raw, player, broadcast);
    if (layers.length) return { type: 'emote', message: "There's nothing loose on top. Whatever's here is under the ground, and you'd need to dig for it." };
    return { type: 'emote', message: "There's nothing here worth picking through." };
  }
  const loaded = await begin(player, broadcast, top);
  if (!loaded) return { type: 'emote', message: "There's nothing here worth picking through." };
  const clean = loaded.entries.every((e) => !e.current_qty);
  const deeper = layers.some((l) => l.tool);
  if (clean && deeper) out(player.id, "The surface looks picked clean. The ground underneath hasn't been turned, though.");
  return { type: 'emote', message: 'You start scavenging the area, digging for anything worth taking.' };
}

// `dig` works the deepest layer you carry the tool for that still has something in
// it; failing that, the deepest you can work at all (so you hear it's empty).
async function cmdDig(args, raw, player, broadcast) {
  const no = refuse(player);
  if (no) return no;
  const zone = getZone(player.current_zone);
  const deep = (zone ? layersOf(zone) : []).filter((l) => l.tool);
  if (!deep.length) return { type: 'emote', message: "There's nothing here worth digging for." };
  const usable = [];
  for (const l of deep) if (await hasTool(player.id, l.tool)) usable.push(l);
  if (!usable.length) return { type: 'emote', message: `You'd need ${TOOLS[deep[0].tool].noun} to dig here.` };
  const stocks = await Promise.all(usable.map((l) => loadZoneStock(l.key, l.table_id)));
  let layer = null;
  for (let i = usable.length - 1; i >= 0; i--) if ((stocks[i]?.entries || []).some((e) => e.current_qty > 0)) { layer = usable[i]; break; }
  layer = layer || usable[usable.length - 1];
  const loaded = await begin(player, broadcast, layer);
  if (!loaded) return { type: 'emote', message: "There's nothing here worth digging for." };
  return { type: 'emote', message: 'You set the blade and start digging.' };
}

// The panel asks for its picture when it opens, scavenging or not.
async function cmdScavengeLook(args, raw, player) {
  await sendState(player, { asked: true });
  return null;   // silent: the panel draws the reply
}

export const commands = {
  scavenge: cmdScavenge,
  dig: cmdDig,
  scavengelook: cmdScavengeLook,
};

console.log('[scavenging] Plugin loaded.');
