// THE FIGHT'S BEAT, the one table the server's swing timers and the client's wind-ups read (2026-12-09). Slower and
// heavier than the old 3.5 s / 4 s: fewer blows, each scaled up so a fight lasts about as long, and the enemy never
// swings in the moment after your blow resolved, so the exchange alternates (server/engine/combat.js BEAT_GAP_MS).
export const PLAYER_BEAT_MS = 5000;     // your base swing, before your stance's speed (server/engine/stance.js)
export const ENEMY_BEAT_MS = 5500;      // an enemy's swing; the tunable enemy_attack_interval_ms overrides it
export const BEAT_DAMAGE_SCALE = 1.4;   // every damage roll; the tunable beat_damage_scale overrides it
export const BEAT_GAP_MS = 1600;        // an enemy waits this long after your swing before its own
export const WINDUP_MS = 550;           // how long before a blow lands its wind-up shows (fists, the enemy's tell)
// your stance's flat change to your swing (server/engine/stance.js STANCES reads it)
export const STANCE_SPEED_MS = Object.freeze({ berserk: -1000, aggressive: -500, normal: 0, cautious: 500, pacifist: 1000 });
export const swingMsFor = (stance, winded = 1) => Math.max(1000, Math.round((PLAYER_BEAT_MS + (STANCE_SPEED_MS[stance] || 0)) * winded));
// the stamina each swing costs, by stance (server/engine/stance.js spendSwingStamina); pacifist gets a little back
export const STANCE_STAMINA = Object.freeze({ berserk: 6, aggressive: 4, normal: 2, cautious: 1, pacifist: -1 });
// winded: below this fraction of max stamina the swing slows, up to WINDED_SLOW longer at empty
export const WINDED_AT = 0.25;
export const WINDED_SLOW = 0.5;
// THE TIMELINE'S ORDER (docs/proposals/fight-timeline.md, phase 0: the rule and its sim, scripts/fight/beat-sim.mjs; nothing
// on the server reads these yet). Your beats set the cycle. The one on you acts FOE_SLOT of the way from one of your beats
// to the next, never on its own clock, so the order is always you, them, you.
export const FOE_SLOT = 0.5;
export const foeSlotAt = (youBeatAt, youBeatMs) => youBeatAt + youBeatMs * FOE_SLOT;
// How often it takes its slot: its own swing interval against your beat, as credit. Each of your cycles adds
// youBeatMs / foeBeatMs; a whole one spends a swing, and what's left is kept below one, so an enemy as fast as you or
// faster swings every cycle and never banks a second, and one slower than you passes now and then (WAIT on the tape).
// Pure: returns the new credit and whether it swings. Start a fight at FOE_CREDIT_START so its first slot is a swing.
export const FOE_CREDIT_START = 1 - 1e-9;
export function foeTakesSlot(credit, youBeatMs, foeBeatMs) {
  let c = (Number(credit) || 0) + (foeBeatMs > 0 ? youBeatMs / foeBeatMs : 1);
  const swings = c >= 1 - 1e-9;
  if (swings) c -= 1;
  return { swings, credit: Math.min(c, 1 - 1e-9) };
}
// The time you have to choose: from its slot to the start of your own wind-up.
export const chooseMs = (youBeatMs, windupMs = WINDUP_MS) => Math.max(0, youBeatMs * (1 - FOE_SLOT) - windupMs);

// the swing's stretch for being winded: 1 at or above WINDED_AT of max stamina, 1 + WINDED_SLOW at empty
export function windedMult(stamina, max = 100) {
  if (!(max > 0)) return 1;
  const frac = (stamina ?? max) / max;
  if (frac >= WINDED_AT) return 1;
  return 1 + WINDED_SLOW * (1 - Math.max(0, frac) / WINDED_AT);
}
