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
export const swingMsFor = (stance) => Math.max(1000, PLAYER_BEAT_MS + (STANCE_SPEED_MS[stance] || 0));
