// parley: what somebody calls you. Nobody knows your name until you've told them.
// Tell them ("I'm Dave", "call me Ace", the Introduce option in their dialogue) and
// they use it from then on, whatever you said it was: a false name sticks. A friend
// (`familiar` and up) has picked it up anyway and uses your real one.
//
// The name is the player flag `knows_name:<npcId>`, read sync off the hydrated flag
// cache and written once, when you introduce yourself. A player with no flag cache
// (regress) keeps it in RAM.

import { setFlag } from '../../server/engine/flags.js';
import { getRelation, relationAtLeast } from '../../server/engine/relations.js';

const ram = new Map();
const key = (npc) => `knows_name:${npc?.id}`;

// → the name this NPC knows you by, or null if you've never told them.
export function knownName(player, npc) {
  if (!player || !npc) return null;
  const k = key(npc);
  const v = player._flags instanceof Map ? player._flags.get(k) : ram.get(`${player.id}|${k}`);
  if (v) return String(v);
  return relationAtLeast(getRelation(player, npc.id), 'familiar') ? (player.handle || null) : null;
}

// What they were told before, ignoring the friend fallback. null if never.
export function toldName(player, npc) {
  const k = key(npc);
  const v = player?._flags instanceof Map ? player._flags.get(k) : ram.get(`${player?.id}|${k}`);
  return v ? String(v) : null;
}

export function learnName(player, npc, name) {
  const n = cleanName(name);
  if (!n || !player || !npc) return null;
  const k = key(npc);
  if (player._flags instanceof Map) {
    player._flags.set(k, n);
    setFlag('player', k, n, player).catch((e) => console.error('[parley] name:', e.message));
  } else ram.set(`${player.id}|${k}`, n);
  return n;
}
export function _resetNames() { ram.clear(); }

// "dave" → "Dave"; a name is one or two words of letters, at most 24 characters.
export function cleanName(s) {
  const w = String(s || '').replace(/[^A-Za-z' -]/g, ' ').trim().split(/\s+/).filter(Boolean).slice(0, 2);
  const n = w.map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(' ');
  return n && n.length <= 24 ? n : null;
}

// How an NPC addresses somebody whose name they don't know, picked once per NPC.
const ADDRESS = {
  plain: ['friend', 'mate', 'pal'], warm: ['love', 'sweetheart', 'pet'], terse: ['you'],
  duty: ['citizen'], stripper: ['babe', 'sweetheart'], robot: ['customer'],
};
const REG = { gruff: 'terse', thug: 'terse', stoic: 'terse', quiet: 'terse', mercenary: 'terse', guard: 'duty', police: 'duty',
  chatty: 'warm', charity: 'warm', preacher: 'warm', tv_host: 'warm', consort: 'warm', stripper: 'stripper', robot: 'robot' };
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
export function addressFor(npc) {
  const list = ADDRESS[REG[npc?.flags?.personality] || 'plain'];
  return list[hash(String(npc?.id)) % list.length];
}

// Fill {name} in a line: the name they know, else how they'd address a stranger,
// with a capital if it opens a sentence.
export function fillName(line, player, npc) {
  const nm = knownName(player, npc);
  if (nm) return String(line).replace(/\{name\}/g, nm);
  const v = addressFor(npc), cap = v.charAt(0).toUpperCase() + v.slice(1);
  return String(line)
    .replace(/(^\s*|[.!?]\s+|\*\s+)\{name\}/g, (m, pre) => pre + cap)
    .replace(/\{name\}/g, v);
}

// Lines that use {name} are left out while they don't know it, if there are others.
export function namedPool(pool, player, npc) {
  if (!pool?.length || knownName(player, npc)) return pool;
  const plain = pool.filter((l) => !String(l).includes('{name}'));
  return plain.length ? plain : pool;
}
