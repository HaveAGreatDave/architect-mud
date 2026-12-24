// Tips as paper money: the notes a tip is paid in, and what a dancer does with them. One table for the server
// (plugins/strippers says it, plugins/roomstage plays her clip) and the client (gl/room-tips.js throws the notes,
// room-acts.js offers the sizes). Pure.

// The notes in a wallet, largest first. The paper's the same rag stock for all of them and only the ink changes, as
// real money does it. The client's print (gl/interiors.js banknote()) knows a note by its place in this list, so add a
// denomination there too.
export const BILLS = [
  { v: 100, ink: '#5a3c10' },
  { v: 50,  ink: '#5c1c34' },
  { v: 20,  ink: '#21461c' },
  { v: 10,  ink: '#17395a' },
  { v: 5,   ink: '#403a2c' },
];

// The tips on a dancer's card: a couple of small notes, a fifty, a hundred, and a fan of hundreds.
export const TIP_SIZES = [10, 50, 100, 500];

// An amount as the fewest notes, largest first; anything under a five is coins and isn't drawn. At most `cap` notes.
export function billsFor(amount, cap = 24) {
  const out = [];
  let left = Math.max(0, Math.floor(amount || 0));
  for (const b of BILLS) while (left >= b.v && out.length < cap) { out.push(b); left -= b.v; }
  return out;
}

// What she does with it: small money is thrown on the stage and she bends over for it; a fifty is tucked in at her
// hip; a hundred or more she leans down over the rail for and it goes in her cleavage. With nothing left on (`bare`)
// there's no waistband to tuck it in, so a fifty goes in her cleavage too.
export function tipHow(amount, bare = false) {
  return amount >= 100 || (bare && amount >= 50) ? 'chest' : amount >= 50 ? 'hip' : 'floor';
}

// Her clip for each, and how long it runs (seconds), which the server holds her in it for. actor3d.js's clip table
// says the same durations; change both together.
export const TIP_CLIPS = {
  floor: { clip: 'tipPickUp', dur: 3.0 },
  hip:   { clip: 'tipTake',   dur: 2.3 },
  chest: { clip: 'tipChest',  dur: 2.7 },
};

// Who she's playing to. Each player's own money on her (`fans`: Map of playerId to { h, at }, plugins/strippers
// keeps it on the dancer as `_fans`) cools by half every FAN_HALF_MS, and the one with the most is her favourite.
// `k` is 0..1, full at FAN_FULL: how hard she plays to them (plugins/roomstage turns her to them, the client holds
// her eyes on them, plugins/strippers says it).
export const FAN_HALF_MS = 300_000, FAN_FULL = 400;
export const fanHeat = (f, now) => (f ? f.h * Math.pow(0.5, Math.max(0, now - f.at) / FAN_HALF_MS) : 0);
export function favouriteOf(fans, now = Date.now()) {
  if (!fans?.size) return null;
  let best = null, bh = 0;
  for (const [id, f] of fans) { const h = fanHeat(f, now); if (h > bh) { bh = h; best = id; } }
  return best && bh >= 10 ? { id: best, k: Math.min(1, bh / FAN_FULL) } : null;
}
