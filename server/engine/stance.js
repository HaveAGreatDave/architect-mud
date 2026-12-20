// Combat stance substrate — the engine-owned mutation API for
// player.combat_stance and the transient `dodge` window. Modelled on posture.js:
// plugins own the *verbs* (fight / pow / dodge, in plugins/weapon), this module
// owns the *writes* and the numbers, so the field contract lives in one place.
//
// Stance is NOT posture. Posture is what your body is doing (standing, sitting,
// butchering); stance is how you're fighting. They're orthogonal — you can be
// cautious while standing or cautious while kneeling — and they must never be
// collapsed into one field (docs/systems-posture.md documents what happened the
// last time a parallel body-state field was introduced).
//
// Contract notes:
// - Mutates the live player object IN PLACE, same as posture.js. The game loop
//   holds direct references while it ticks; a clone-and-replace orphans them.
// - `speed` is a flat millisecond delta on the swing timer, NOT a multiplier and
//   NOT a per-weapon term. There is no weapon speed in the engine — swingInterval()
//   is the single seam a future per-weapon speed would enter.
// - `defense` is added to the DEFENDER'S DODGE TERM in the to-hit comparison, not
//   to soak. Because margin = attackerHit − defenderDodge and crit is margin >= 8,
//   defense also reduces the rate at which you get critted.
import { emit } from './events.js';
import { impairmentOf } from './impairment.js';

// The base player swing, before any stance modifier. combat.js seeds
// COOLDOWNS.attack from this so the number lives in exactly one place.
// The fight's beat lives in client/shared/fight-beat.js, which the client's wind-ups read too.
import { PLAYER_BEAT_MS, ENEMY_BEAT_MS, BEAT_DAMAGE_SCALE, STANCE_SPEED_MS as SP, STANCE_STAMINA, windedMult as windedFor } from '../../client/shared/fight-beat.js';
export { ENEMY_BEAT_MS, BEAT_DAMAGE_SCALE };
export const BASE_ATTACK_MS = PLAYER_BEAT_MS;

export const STANCES = {
  berserk:    { hit: -3, speed: SP.berserk, defense: -2 },
  aggressive: { hit: +1, speed: SP.aggressive, defense: -2 },
  normal:     { hit:  0, speed: SP.normal, defense:  0 },
  cautious:   { hit: +2, speed: SP.cautious, defense: +1 },
  pacifist:   { hit: -1, speed: SP.pacifist, defense: +4 },
};

export const DEFAULT_STANCE = 'normal';

// The dodge move: +5 defense for 5s, or until the next attack attempt against
// you resolves — whichever lands first.
export const DODGE_WINDOW_MS = 5000;
export const DODGE_DEFENSE = 5;

// The brace (docs/proposals/fight-timeline.md): the sure half of defence where dodge is the chance. The next blow
// that lands on you does BRACE_DAMAGE of what it would have, for the same window as a dodge or until the next
// attack attempt against you resolves. Dodge and brace never stand together: arming one ends the other.
export const BRACE_DAMAGE = 0.5;

// ── HEAVY BLOWS, AND WHAT DODGE AND BRACE ARE FOR (2026-12-18) ──────────────
// Every HEAVY_EVERY-th blow a foe (an enemy or an NPC) takes on you is a heavy one. It's on the tape (`fight_beat`) as
// 'heavy' from the moment it's that foe's next blow, a turn ahead, so you can answer it on your own beat:
//   Attack   take it: HEAVY_DAMAGE times the blow, a little harder to slip (HEAVY_HIT).
//   Brace    half of it, and the foe staggers: it loses its next turn (`_dazedUntil`, the field a dazing wound sets).
//   Dodge    DODGE_HEAVY more defence against it on top of DODGE_DEFENSE, since a wind-up that big is easy to read.
// And any blow a dodge makes miss leaves an opening: your next swing is a counter (COUNTER: to hit, and its damage
// times `slip`, or `heavy` off a heavy one). So a plain blow is worth swinging through, and a heavy one is worth
// answering. `flags.heavy_every` on a foe sets its own count (0: never). RAM only: `_blowN` on the foe counts its
// blows, `_opening` on the player is the counter waiting.
export const HEAVY_EVERY = 3;
export const HEAVY_DAMAGE = 1.8;
export const HEAVY_HIT = 1;
export const DODGE_HEAVY = 4;
export const COUNTER = Object.freeze({ hit: 2, slip: 1.3, heavy: 1.6, ms: 8000 });
const heavyCount = (foe) => {
  const n = foe?.flags?.heavy_every;
  if (n === 0 || n === '0') return 0;
  return Number(n) > 0 ? Math.max(2, Math.round(Number(n))) : HEAVY_EVERY;
};
// Where a foe's count starts: off its id, so a gang doesn't wind up its heavies together, and never on its first blow
const countFrom = (foe, k) => {
  const s = String(foe?.instanceId ?? foe?.id ?? '');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) % Math.max(1, k - 1);
};
// Whether this foe's next blow is a heavy one
export function heavyNext(foe) {
  const k = heavyCount(foe);
  if (!k) return false;
  return ((foe._blowN ?? countFrom(foe, k)) + 1) % k === 0;
}
// A blow taken: the count moves on. Returns whether it was a heavy one.
export function countBlow(foe) {
  const heavy = heavyNext(foe), k = heavyCount(foe);
  foe._blowN = (foe._blowN ?? countFrom(foe, k || 1)) + 1;
  return heavy;
}
export function armOpening(player, heavy) {
  player._opening = { k: heavy ? COUNTER.heavy : COUNTER.slip, hit: COUNTER.hit, heavy: !!heavy, until: Date.now() + COUNTER.ms };
}
// The counter, spent by the swing that takes it; null with none waiting (or one gone stale)
export function takeOpening(player) {
  const o = player?._opening;
  if (!o) return null;
  player._opening = null;
  return o.until > Date.now() ? o : null;
}

// ── THE ACTION SLOT ──────────────────────────────────────────────────────────
// What your next beat does (docs/proposals/fight-timeline.md). The verbs set it (plugins/weapon: attack, pow, dodge,
// brace); the auto-attack loops spend it when your beat comes (combat.js takeBeatAct). `attack` and `pow` stay until
// you pick another, so a fight left alone keeps going as you left it; `dodge` and `brace` are spent on the one beat
// and the slot goes back to `attack`, or a held dodge would stall a fight. RAM only, on the live player; death clears it.
export const BEAT_ACTS = Object.freeze(['attack', 'pow', 'dodge', 'brace']);
const ONE_SHOT = new Set(['dodge', 'brace']);
export function nextAct(player) {
  return BEAT_ACTS.includes(player?._nextAct) ? player._nextAct : 'attack';
}
export function setNextAct(player, act) {
  if (!BEAT_ACTS.includes(act)) return false;
  player._nextAct = act;
  return true;
}
// The act this beat takes; a one-shot goes back to attack as it's spent.
export function spendNextAct(player) {
  const act = nextAct(player);
  if (ONE_SHOT.has(act)) player._nextAct = 'attack';
  return act;
}
export function clearNextAct(player) {
  if (player) { player._nextAct = null; player._opening = null; }   // and no counter carried out of the fight
}

// Per-stance flavour for the swing lines the player already gets every cycle.
// Only the verb clause changes — the damage/part/type spans around it are
// identical across stances, so the client CSS and dispatch handler are untouched.
const SWING_VERBS = {
  berserk:    'tear into',
  aggressive: 'drive into',
  normal:     'strike',
  cautious:   'jab at',
  pacifist:   'clip',
};

const MISS_LINES = {
  berserk:    (t) => `You hurl yourself at ${t} and crash past, wide open.`,
  aggressive: (t) => `You press ${t} hard and swing wide.`,
  normal:     (t) => `You swing at ${t} and miss. It doesn't look impressed.`,
  cautious:   (t) => `You test ${t}'s guard and find nothing.`,
  pacifist:   (t) => `You wave ${t} off with a half-hearted swing.`,
};

// Short third-person line broadcast to the zone when someone shifts stance —
// opponents should be able to SEE you change your guard.
const STANCE_TELLS = {
  berserk:    (n) => `${n}'s eyes go flat and hungry.`,
  aggressive: (n) => `${n} presses forward onto the front foot.`,
  normal:     (n) => `${n} settles back into an even guard.`,
  cautious:   (n) => `${n} shifts weight back, guarding.`,
  pacifist:   (n) => `${n} lowers their weapon and covers up.`,
};

export function isStance(id) {
  return Object.prototype.hasOwnProperty.call(STANCES, id);
}

export function getStance(player) {
  const s = player?.combat_stance;
  return isStance(s) ? s : DEFAULT_STANCE;
}

function mods(player) {
  return STANCES[getStance(player)] || STANCES[DEFAULT_STANCE];
}

// Returns the previous stance. Callers own the cooldown — this is the write, not
// the policy.
export function setStance(player, stance) {
  const from = getStance(player);
  const to = isStance(stance) ? stance : DEFAULT_STANCE;
  player.combat_stance = to;
  if (from !== to) emit('stance.changed', { player, from, to });
  return from;
}

// Added to a PLAYER ATTACKER's to-hit margin.
export function hitBonus(player) {
  // Stance is the intended modifier here; impairment rides alongside it because
  // this is the single place every to-hit margin is assembled. A wounded arm is
  // an arm that swings worse, and there is nowhere else to say so.
  return mods(player).hit + impairmentOf(player).hitMod;
}

// Added to a PLAYER DEFENDER's dodge term. The single place the stance defense
// and the transient dodge-move bonus combine, so every consumer gets both.
export function defenseBonus(player) {
  return mods(player).defense + (isDodging(player) ? DODGE_DEFENSE : 0);
}

// The player's swing time in ms, stance applied. Floored well above the 1s tick
// so a pathological stance stack can never produce a free-swing loop.
// Winded (below WINDED_AT of max stamina) stretches the swing, up to WINDED_SLOW
// longer at empty, so a berserk run ends in slow, heavy arms.
export function swingInterval(player) {
  return Math.max(1000, Math.round((BASE_ATTACK_MS + mods(player).speed) * windedMult(player)));
}

export function windedMult(player) {
  return windedFor(player?.stamina, player?.stamina_max ?? 100);
}

// The stamina a swing costs, by stance; pacifist gets a point back. Called once
// per swing, after the swing's cooldown is set from the stamina it started with.
// RAM only: _resDirty puts it in combat's batched flush.
export function spendSwingStamina(player) {
  const cost = STANCE_STAMINA[getStance(player)] ?? STANCE_STAMINA[DEFAULT_STANCE];
  const max = player.stamina_max ?? 100;
  const cur = player.stamina ?? max;
  const next = Math.max(0, Math.min(max, cur - cost));
  if (next !== cur) { player.stamina = next; player._resDirty = true; }
  return cur - next;
}

export function isDodging(player) {
  return (player?._dodgeUntil || 0) > Date.now();
}

export function armDodge(player) {
  player._dodgeUntil = Date.now() + DODGE_WINDOW_MS;
  player._braceUntil = 0;
}

export function isBracing(player) {
  return (player?._braceUntil || 0) > Date.now();
}
export function armBrace(player) {
  player._braceUntil = Date.now() + DODGE_WINDOW_MS;
  player._dodgeUntil = 0;
}
// Ends the brace window, as consumeDodge does the dodge's: after ANY incoming attack against the player resolves.
export function consumeBrace(player) {
  if (!isBracing(player)) return false;
  player._braceUntil = 0;
  return true;
}

// Ends the dodge window. Called after ANY incoming attack against the player
// resolves — hit or miss — per the "or after the next attack attempt against
// you" half of the spec. Returns true if a window was actually open, so the
// caller can release the matching attack lock (combat.js owns the cooldown
// ledger; importing it here would close an import cycle).
export function consumeDodge(player) {
  if (!isDodging(player)) return false;
  player._dodgeUntil = 0;
  return true;
}

export function swingVerb(player) {
  return SWING_VERBS[getStance(player)] || SWING_VERBS[DEFAULT_STANCE];
}

export function missLine(player, targetName) {
  const fn = MISS_LINES[getStance(player)] || MISS_LINES[DEFAULT_STANCE];
  return fn(targetName);
}

export function stanceTell(player, handle) {
  const fn = STANCE_TELLS[getStance(player)] || STANCE_TELLS[DEFAULT_STANCE];
  return fn(handle);
}

// "+2 hit · +1 defense · 4.0s swing" — the dim modifier summary on the stance
// change line. Normal shows no modifier clauses, just its swing time.
export function stanceSummary(player) {
  const m = mods(player);
  const parts = [];
  if (m.hit) parts.push(`${m.hit > 0 ? '+' : ''}${m.hit} hit`);
  if (m.defense) parts.push(`${m.defense > 0 ? '+' : ''}${m.defense} defense`);
  parts.push(`${(swingInterval(player) / 1000).toFixed(1)}s swing`);
  const cost = STANCE_STAMINA[getStance(player)] ?? 0;
  parts.push(cost > 0 ? `${cost} stamina a swing` : `+${-cost} stamina a swing`);
  return parts.join(' · ');
}
