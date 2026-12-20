// SLUM LIFE: the habit somebody with no job has, the same on the server and on every client.
//
// The server says it (`slumHabit`) when it ships a street actor (server/engine/street-actors.js, the `l` field: 1
// for somebody who hangs about with no habit, 2 and up for one), so the tell GLASS plays (glass/street-life.js) and
// what they say (server/engine/slum-talk.js) are one habit. Pure, imports nothing.
//
// drink is a bottle, the opiates are the nod, the stimulants are the itch, and `sick` is somebody without enough of
// whatever it is any more: the shakes. About two in three of the slum's jobless have one.

export const SLUM_HABITS = ['drink', 'opiate', 'stim', 'sick'];
export const SLUM_HABIT_SHARE = 0.68;

// FNV-1a with murmur3's finaliser (a bare FNV clusters ids that differ only in a last digit).
function mix(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// An NPC's habit by id, or null. `flags.habit` on the NPC's file wins (one of SLUM_HABITS, or 'none').
export function slumHabit(npc) {
  const f = npc?.flags?.habit;
  if (f === 'none') return null;
  if (SLUM_HABITS.includes(f)) return f;
  const id = String(npc?.id ?? '');
  if (!id || mix(id + '|habit') >= SLUM_HABIT_SHARE) return null;
  return SLUM_HABITS[Math.floor(mix(id + '|which') * SLUM_HABITS.length) % SLUM_HABITS.length];
}

// The street feed's `l` for a loafer: 1, or 2 + the habit's index.
export const loafCode = (npc) => { const h = slumHabit(npc); return h ? 2 + SLUM_HABITS.indexOf(h) : 1; };
// And back: the habit off a feed's `l`, or null.
export const habitOfCode = (l) => (l >= 2 ? SLUM_HABITS[l - 2] || null : null);
