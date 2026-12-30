// A PERSON'S DAY (docs/proposals/npc-moments.md): where in their day somebody is, and what small thing they do in an
// idle slot, worked out from their id and the clock alone, as client/shared/cat-life.js does for a cat. The server and
// every client get the same answer, so no message passes between them.
//
// The day has phases by the hour (waking, morning, midday, afternoon, evening, late, small hours). Somebody at work
// (a manner: bar, shop, guard) is 'working' through all of them. The day is cut into blocks of four minutes, and each
// block draws a humour off the phase: restless, tired, idle, busy. Energy is a curve over the day: low on waking and
// late, a dip after lunch, and a person's own lark or owl shifts it.
//
// momentAt says whether an idle slot is a moment, and which: the move (actor-moments.js), the hand and the size. The
// humour and the phase weight the moves (yawns late and early, the watch near the end of a shift, a stretch on waking),
// and energy picks the size: a tired person's moves are small.
//
// Nothing here knows any particular person; traits come off the id.

export const BLOCK_MS = 4 * 60 * 1000;

// FNV-1a, then murmur3's finaliser (see cat-life.js: without it neighbouring blocks hash almost alike)
export const hash = (s) => {
  let h = 2166136261;
  for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};
export function pick(weights, r) {
  let total = 0;
  for (const k in weights) total += Math.max(0, weights[k]);
  let x = r * total;
  for (const k in weights) { x -= Math.max(0, weights[k]); if (x <= 0) return k; }
  return Object.keys(weights)[0];
}

const WORK = new Set(['bar', 'shop', 'guard']);
/** The phase of the day at `hour` (0..24), or 'working' for somebody at their work. */
export function phaseOf(hour, manner = '') {
  if (WORK.has(manner)) return 'working';
  const h = ((hour % 24) + 24) % 24;
  return h < 5 ? 'small' : h < 8 ? 'waking' : h < 11.5 ? 'morning' : h < 14 ? 'midday' : h < 18 ? 'afternoon' : h < 22 ? 'evening' : 'late';
}

/** Somebody's own: a lark or an owl (-1..1, how many hours their day is shifted), and how fidgety they are (0..1). */
export function traitsOf(id) {
  return { owl: hash(id + ':owl') * 2 - 1, fidget: hash(id + ':fidget'), tidy: hash(id + ':tidy') };
}

/** How much go they have at `hour`: 0..1. */
export function energyAt(hour, traits) {
  const h = ((hour - 1.5 * traits.owl) % 24 + 24) % 24;
  // up from waking to late morning, a dip after lunch, a second wind, and down after ten
  const day = 0.5 - 0.5 * Math.cos(((h - 4) / 24) * 2 * Math.PI);
  const dip = 0.18 * Math.exp(-(((h - 14.5) / 1.3) ** 2));
  const wake = 0.3 * Math.exp(-(((h - 7) / 1.1) ** 2));
  return Math.max(0.05, Math.min(1, 0.2 + 0.9 * day - dip - wake));
}

// a block's humour, off the phase
const HUMOURS = {
  small: { tired: 5, idle: 2, restless: 1 },
  waking: { tired: 4, idle: 2, restless: 1 },
  morning: { idle: 3, busy: 2, restless: 1.5, tired: 0.7 },
  midday: { idle: 3, busy: 2, restless: 1, tired: 0.8 },
  afternoon: { idle: 3, restless: 2, tired: 1.4, busy: 1 },
  evening: { idle: 3, restless: 1.5, tired: 1.2, busy: 0.8 },
  late: { tired: 3, idle: 2, restless: 1 },
  working: { busy: 4, idle: 2, restless: 1.2, tired: 0.8 },
};

/** Where `id` is in their day at `now` (ms) with the game's hour `hour`: { phase, humour, energy, block, traits }. */
export function npcDay(id, now, hour, manner = '') {
  const traits = traitsOf(id), phase = phaseOf(hour, manner), block = Math.floor(now / BLOCK_MS);
  const w = { ...HUMOURS[phase] };
  w.restless = (w.restless || 0) * (0.5 + traits.fidget);
  const energy = energyAt(hour, traits);
  w.tired = (w.tired || 0) * (1.6 - energy);
  return { phase, humour: pick(w, hash(id + ':h' + block)), energy, block, traits };
}

// how often an idle slot is a moment, by humour: somebody busy or tired does less; somebody restless fidgets
const RATE = { busy: 0.12, idle: 0.22, restless: 0.4, tired: 0.25 };
// which move, by humour (actor-moments.js MOMENT_MOVES), and what the phase adds
const MOVES = {
  busy: { look: 3, watch: 1.5, neck: 1, pat: 1, roll: 0.6, scratch: 0.6, cough: 0.4, cuff: 0.8, smooth: 0.6, nose: 0.4, sigh: 0.5, pace: 0.8, dust: 0.5, behind: 0.6, shoulder: 0.5 },
  idle: { look: 3, phone: 2.5, scratch: 1, roll: 1, pat: 0.8, watch: 1, stretch: 0.6, cough: 0.5, shake: 0.4, chin: 1, nod: 1, ear: 0.6, nose: 0.5, cuff: 0.4, pace: 2, toes: 0.6, ankle: 0.8, behind: 0.9, leg: 0.3, dust: 0.5, lace: 0.25, laugh: 0.35, shoulder: 0.5 },
  restless: { watch: 2.5, look: 2, pat: 2, shake: 1.5, roll: 1.2, phone: 1.5, scratch: 1, neck: 0.8, nod: 1.2, ear: 0.8, cuff: 0.8, sigh: 1, pace: 3, toes: 1.6, ankle: 1.2, behind: 1.4, leg: 0.9, twist: 0.7, lace: 0.3 },
  tired: { yawn: 3, eyes: 2.5, neck: 2, roll: 1.5, stretch: 1, look: 0.8, back: 1.5, sigh: 1.5, shoulder: 1.6, leg: 0.8, twist: 0.6, pace: 0.8 },
};
const PHASE_ADDS = {
  waking: { stretch: 2.5, yawn: 2, eyes: 1.5, twist: 1 }, small: { yawn: 1.5, eyes: 1 }, late: { yawn: 1.2, eyes: 0.8, watch: 0.8, back: 0.6 },
  working: { neck: 0.6, watch: 0.4, back: 0.6 }, morning: { stretch: 0.5, smooth: 0.6 }, afternoon: { yawn: 0.5, sigh: 0.4 },
  evening: { nod: 0.6, laugh: 0.8 },
};
// tidy people straighten themselves; untidy ones scratch
const TRAIT_ADDS = (t) => ({ smooth: 1.2 * t.tidy, dust: 0.7 * t.tidy, cuff: 0.8 * t.tidy, scratch: 0.8 * (1 - t.tidy), nose: 0.4 * (1 - t.tidy) });

/** How fast somebody moves through a moment: slower when tired (0.7) to brisk (1.15). */
export const momentSpeed = (day) => 0.7 + 0.45 * day.energy;

/**
 * Whether the idle slot `slot` (an integer) is a moment for `id`, and which: { move, side, size } or null.
 * `sit` drops the moves that need standing (`standOnly`).
 */
export function momentAt(id, day, slot, sit = false, standOnly = null) {
  const rate = RATE[day.humour] * (0.7 + 0.6 * day.traits.fidget);
  if (hash(id + ':m' + slot) >= rate) return null;
  const w = { ...MOVES[day.humour] };
  for (const [k, v] of Object.entries(PHASE_ADDS[day.phase] || {})) w[k] = (w[k] || 0) + v;
  for (const [k, v] of Object.entries(TRAIT_ADDS(day.traits))) if (k in w) w[k] += v;
  if (sit && standOnly) for (const k of standOnly) delete w[k];
  const move = pick(w, hash(id + ':mv' + slot));
  // the hand: most people favour one, a few use either
  const right = hash(id + ':hand') < 0.88;
  const side = hash(id + ':ms' + slot) < 0.8 ? (right ? 'R' : 'L') : right ? 'L' : 'R';
  // the size off the energy, with some give either way
  const e = day.energy + (hash(id + ':mz' + slot) - 0.5) * 0.5;
  return { move, side, size: e < 0.4 ? 1 : e < 0.75 ? 2 : 3 };
}
