// The lightning the server made. Every view that shows a strike reads this list, so a bolt on screen
// is always one the sim put at that spot. Nothing in the client may invent one.
//
// A strike is { seq, gx, gy, intensity, cc, d, at }: `gx, gy` where it fell, `cc` true if it stayed
// in the cloud, `d` tiles from the player's body (null if the server couldn't say) and `at` its
// arrival on the wall clock. A view keeps the last `seq` it read and asks for what came after.

const KEEP = 32;      // a peak ion storm is about one strike a second across the whole map
const FRESH_MS = 4000; // a view that opens now doesn't replay the storm so far

const feed = [];
let seq = 0;

export function noteStrike({ gx, gy, intensity, cc, d = null }) {
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) return;
  feed.push({ seq: ++seq, gx, gy, intensity: intensity ?? 0.6, cc: !!cc, d, at: Date.now() });
  if (feed.length > KEEP) feed.shift();
}

export function strikesAfter(after) {
  if (!feed.length || feed[feed.length - 1].seq <= after) return [];
  const since = Date.now() - FRESH_MS;
  return feed.filter((s) => s.seq > after && s.at >= since);
}

// ── THUNDER ─────────────────────────────────────────────────────────────────────────────────
// Every strike within THUNDER_HEARD_TILES of the ear is heard, and nothing else is: no view may
// play thunder on a cadence of its own. A view that hears strikes from its own position (the
// cockpit, a room or the street in GLASS, the hangar door) calls claimThunder() each frame it does;
// while one has, client/game/js/thunder.js stays quiet, and otherwise it plays every strike from
// the body (`d`). So a strike is heard once, whichever view is up, or by nobody only when it's
// out of range.
export const THUNDER_HEARD_TILES = 50;
// `who` names the ear. A room's ear (room-window.js, which also hears the street on foot) outranks
// the windscreen's, which plays only while no room has claimed: thunderClaimed('room').
const CLAIM_MS = 1000;
const claimedAt = new Map();
export function claimThunder(who = 'view') { claimedAt.set(who, Date.now()); }
export function thunderClaimed(who = null) {
  const now = Date.now();
  if (who) return now - (claimedAt.get(who) || 0) < CLAIM_MS;
  for (const t of claimedAt.values()) if (now - t < CLAIM_MS) return true;
  return false;
}
// The recorded claps, near and far, from client/shared/field-recordings.js.
export const THUNDER_NEAR = ['thunder_a', 'thunder_c', 'thunder_d', 'thunder_e', 'thunder_f', 'thunder_g'];
export const THUNDER_FAR = ['thunder_b', 'thunder_far_a', 'thunder_far_b'];
export const THUNDER_NEAR_TILES = 18;
