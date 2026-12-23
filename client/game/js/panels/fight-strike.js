// THE BLOW THAT LANDS: where each attack clip (actor3d.js CLIPS) throws its blows, and the sums that make a swing on the
// close-up figure connect with what it's thrown at. One table for your own body and for an enemy's, on the page and in
// the street's worker alike (no DOM, no clock of its own).
//
// A clip poses an arm by joint angles, the same whoever it's aimed at, so a jab went into the air a metre short of a
// face 2 m away, and the face it was meant for flinched before the fist had left. Now:
//
//   - THE REACH. Each blow says which hand throws it (`side`: L, R, or LR for both), what it lands with (`end`: a fist,
//     an open hand, a claw, a weapon or a gun) and its timing as the clip's own envelope has it (actor3d.js env(p, a,
//     p, b): rising from `a`, at its height at `p`, gone by `b`). Through that window the arm is solved onto the target
//     by a two-bone reach (gl/figure-reach.js finishArms `strike`): all the way on at `p`, held a moment, let go. A
//     miss carries past the target and across.
//   - THE STEP. A street fight happens 2 to 3 m apart (plugins/streetfoes ENGAGE_M, REACH_M) and an arm is 0.6 m long,
//     so a blow brings its thrower in: the body steps toward the target by what the arm is short (strikeStepM), from
//     the blow's start to its height, and back to its guard after. You, in first person, step in with your eyes.
//   - THE LOAD. A swing seen coming holds at its load (`load`: the clip's phase just before its first blow rises), so
//     the wind-up you see before the server's answer is the real clip's, and the blow goes on from there.
//   - THE IMPACT. The blow lands at the main blow's `p` (contactPh), and only then does the one hit react: the part hit
//     knocked along the blow's line on a damped spring (impactKick, gl/figure-impact.js), over whatever clip it plays.
//
// It decides nothing: the server has rolled the blow already. This only puts the fist where the roll says it went.

// What each end reaches with, metres from the hand. The close-up figure holds the weapon its clip names
// (weaponOfClip, drawn by gl/room-held.js), so the weapon's head lands, not the hand; at weaponsDrawn 0 the hand does.
export const STRIKE_TUNE = {
  on: 1,              // 0: the clips play as authored, never solved onto anybody
  weaponsDrawn: 1,    // 1: a held weapon is drawn in the close-up hand and its own length reaches; 0: the hand lands
  reachM: 0.75,       // how far ahead of the body's middle a fist lands with the elbow a little bent (the clips lean the shoulders in)
  stepMaxM: 1.9,      // the most a blow brings its thrower in (a fight starts 2.5 m apart: plugins/streetfoes ENGAGE_M)
  hold: 0.3,          // of the fall from p to b, how long the hand stays on what it hit before it's let go
};

import { marksOfStrike, retimeStrike } from '../../../shared/clip-layers.js';
import { CLIP_EDITS } from './actor-clip-edits.js';

const B = (side, end, a, p, b, o = {}) => ({ side, end, a, p, b, ...o });
// per clip: `load` where a wind-up holds, `part` what it's thrown at if nothing's called, `blows` in order, `main` the
// index of the blow the hit is (the last by default)
const AUTHORED = Object.freeze({
  // fists (and a mutant's claws, a cop's baton)
  atkSwing: { load: 0.28, part: 'head', blows: [B('R', 'fist', 0.3, 0.46, 0.85)] },
  atkJab: { load: 0.06, part: 'head', blows: [B('L', 'fist', 0.08, 0.2, 0.36), B('L', 'fist', 0.42, 0.56, 0.78)] },
  atkLunge: { load: 0.25, part: 'torso', blows: [B('LR', 'palm', 0.3, 0.48, 0.9)] },
  atkHaymaker: { load: 0.3, part: 'head', blows: [B('R', 'fist', 0.34, 0.5, 0.9)] },
  atkCombo: { load: 0.03, part: 'head', blows: [B('L', 'fist', 0.04, 0.14, 0.28), B('R', 'fist', 0.26, 0.38, 0.54), B('L', 'fist', 0.52, 0.66, 0.9)] },
  atkCounter: { load: 0.02, part: 'head', blows: [B('R', 'fist', 0.4, 0.52, 0.82)] },
  atkShove: { load: 0.2, part: 'torso', blows: [B('LR', 'palm', 0.3, 0.44, 0.84)] },
  atkBaton: { load: 0.3, part: 'head', blows: [B('R', 'weapon', 0.34, 0.5, 0.88, { len: 0.6 })] },
  atkClaw: { load: 0.3, part: 'torso', blows: [B('R', 'claw', 0.32, 0.5, 0.86)] },
  atkMaul: { load: 0.28, part: 'head', blows: [B('LR', 'claw', 0.34, 0.52, 0.92)] },
  // weapons in the hand
  atkBatSwing: { load: 0.3, part: 'head', blows: [B('LR', 'weapon', 0.36, 0.52, 0.92, { len: 0.6 })] },
  atkBatPoke: { load: 0.06, part: 'torso', blows: [B('LR', 'weapon', 0.08, 0.3, 0.7, { len: 0.3 })] },
  atkStab: { load: 0.08, part: 'torso', blows: [B('R', 'weapon', 0.1, 0.3, 0.75, { len: 0.2 })] },
  atkSlash: { load: 0.25, part: 'torso', blows: [B('R', 'weapon', 0.32, 0.5, 0.86, { len: 0.2 })] },
  atkStabOver: { load: 0.08, part: 'torso', blows: [B('R', 'weapon', 0.1, 0.2, 0.32, { len: 0.2 }), B('R', 'weapon', 0.38, 0.48, 0.6, { len: 0.2 }), B('R', 'weapon', 0.66, 0.76, 0.88, { len: 0.2 })] },
  atkCut: { load: 0.28, part: 'head', blows: [B('R', 'weapon', 0.34, 0.5, 0.88, { len: 0.85 })] },
  atkThrust: { load: 0.1, part: 'torso', blows: [B('R', 'weapon', 0.12, 0.34, 0.8, { len: 0.85 })] },
  atkCleave: { load: 0.3, part: 'head', blows: [B('LR', 'weapon', 0.36, 0.52, 0.92, { len: 0.85 })] },
  atkPistolWhip: { load: 0.28, part: 'head', blows: [B('R', 'weapon', 0.34, 0.5, 0.88, { len: 0 })] },
  atkButtStroke: { load: 0.26, part: 'head', blows: [B('LR', 'weapon', 0.32, 0.48, 0.86, { len: 0 })] },
  // guns: the arms put on the target for the whole clip, and the shot is the blow (no reach, no step)
  atkShoot: { load: 0.15, part: 'torso', gun: true, blows: [B('R', 'gun', 0.16, 0.2, 0.5)] },
  atkShootRapid: { load: 0.06, part: 'torso', gun: true, blows: [B('R', 'gun', 0.06, 0.1, 0.3), B('R', 'gun', 0.28, 0.32, 0.5), B('R', 'gun', 0.5, 0.54, 0.8)] },
  atkShootAimed: { load: 0.4, part: 'torso', gun: true, blows: [B('R', 'gun', 0.5, 0.55, 0.85)] },
  atkRifleShot: { load: 0.15, part: 'torso', gun: true, two: true, blows: [B('R', 'gun', 0.16, 0.2, 0.5)] },
  atkRifleBurst: { load: 0.08, part: 'torso', gun: true, two: true, blows: [B('R', 'gun', 0.08, 0.12, 0.3), B('R', 'gun', 0.22, 0.26, 0.44), B('R', 'gun', 0.36, 0.4, 0.58), B('R', 'gun', 0.5, 0.54, 0.8)] },
  // the same shots from one knee (actor3d.js kneelShots)
  atkShootKneel: { load: 0.15, part: 'torso', gun: true, blows: [B('R', 'gun', 0.16, 0.2, 0.5)] },
  atkShootRapidKneel: { load: 0.06, part: 'torso', gun: true, blows: [B('R', 'gun', 0.06, 0.1, 0.3), B('R', 'gun', 0.28, 0.32, 0.5), B('R', 'gun', 0.5, 0.54, 0.8)] },
  atkShootAimedKneel: { load: 0.4, part: 'torso', gun: true, blows: [B('R', 'gun', 0.5, 0.55, 0.85)] },
  atkRifleShotKneel: { load: 0.15, part: 'torso', gun: true, two: true, blows: [B('R', 'gun', 0.16, 0.2, 0.5)] },
  atkRifleBurstKneel: { load: 0.08, part: 'torso', gun: true, two: true, blows: [B('R', 'gun', 0.08, 0.12, 0.3), B('R', 'gun', 0.22, 0.26, 0.44), B('R', 'gun', 0.36, 0.4, 0.58), B('R', 'gun', 0.5, 0.54, 0.8)] },
});

// A clip whose timing the Clip Lab has moved (docs/proposals/clip-lab.md) carries its blows with it, so where a blow
// lands is said once. strikeEdit is how the Lab tries one before it's saved.
export const STRIKES = Object.fromEntries(Object.entries(AUTHORED).map(([k, S]) => [k, retimeStrike(S, CLIP_EDITS[k])]));
export const strikeMarks = (clip) => marksOfStrike(AUTHORED[clip]);
const _edits = { ...CLIP_EDITS };
export function strikeEdit(clip, doc) {
  if (doc) _edits[clip] = doc; else delete _edits[clip];
  if (AUTHORED[clip]) STRIKES[clip] = retimeStrike(AUTHORED[clip], doc);
}

// ── What's in the hand ──────────────────────────────────────────────────────────────────────────────────────────
// Read off the clip alone, so every figure that plays it holds the same thing: a weapon guard (actor3d.js guardKnife,
// guardClubBerserk and the rest) or a weapon's attack. Each is a grip in gl/figure-grips.js and a shape in
// gl/room-held.js; `len` is how far its head is past the fist, the blows' `len` above.
export const WEAPONS = Object.freeze({
  w_knife: { len: 0.2, two: false },
  w_sword: { len: 0.85, two: false },
  w_club: { len: 0.6, two: false },
  w_pistol: { len: 0, two: false, gun: true },      // (a gun hits with what's in the fist: no reach past it)
  w_rifle: { len: 0, two: true, gun: true },
});
const GUARD_WEAPON = { Knife: 'w_knife', Sword: 'w_sword', Club: 'w_club', Pistol: 'w_pistol', Rifle: 'w_rifle' };
const ATK_WEAPON = {
  atkBaton: 'w_club', atkBatSwing: 'w_club', atkBatPoke: 'w_club',
  atkStab: 'w_knife', atkSlash: 'w_knife', atkStabOver: 'w_knife',
  atkCut: 'w_sword', atkThrust: 'w_sword', atkCleave: 'w_sword',
  atkPistolWhip: 'w_pistol', atkShoot: 'w_pistol', atkShootRapid: 'w_pistol', atkShootAimed: 'w_pistol',
  atkButtStroke: 'w_rifle', atkRifleShot: 'w_rifle', atkRifleBurst: 'w_rifle',
  atkShootKneel: 'w_pistol', atkShootRapidKneel: 'w_pistol', atkShootAimedKneel: 'w_pistol', atkRifleShotKneel: 'w_rifle', atkRifleBurstKneel: 'w_rifle',
};
// the weapon a clip has in the right hand, or null (fists, claws, everything that isn't a fight)
export function weaponOfClip(clip) {
  if (!clip) return null;
  if (ATK_WEAPON[clip]) return ATK_WEAPON[clip];
  const m = /^guard(Knife|Sword|Club|Pistol|Rifle)/.exec(clip);
  return m ? GUARD_WEAPON[m[1]] : null;
}

export const strikeOf = (clip) => (clip && STRIKES[clip]) || null;
// where a held wind-up waits, for a clip, or null for one that isn't a swing
export const strikeLoad = (clip) => strikeOf(clip)?.load ?? null;
const mainOf = (S) => S.blows[S.main ?? S.blows.length - 1];
// the phase the hit lands at
export const contactPh = (clip) => { const S = strikeOf(clip); return S ? mainOf(S).p : null; };
// how far the weapon reaches past the hand, as it's drawn now
export const strikeLen = (blow) => (STRIKE_TUNE.weaponsDrawn && blow.end === 'weapon' ? blow.len || 0 : 0);

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a || 1e-6))); return t * t * (3 - 2 * t); };
// How much of a blow's reach is on at `ph`: in from `a` to `p`, held, and let go by `b`
export function blowWeight(blow, ph) {
  if (ph <= blow.a || ph >= blow.b) return 0;
  const hold = blow.p + (blow.b - blow.p) * STRIKE_TUNE.hold;
  return ph < blow.p ? smooth(blow.a, blow.p, ph) : ph < hold ? 1 : 1 - smooth(hold, blow.b, ph);
}
// The blows on at `ph`, each with its weight: [{ blow, w }]
export function blowsAt(clip, ph) {
  const S = strikeOf(clip);
  if (!S || !STRIKE_TUNE.on) return [];
  const out = [];
  for (const blow of S.blows) { const w = blowWeight(blow, ph); if (w > 0) out.push({ blow, w }); }
  return out;
}
// A gun's kick at `ph`: up from nothing just after a shot goes (each gun blow's `p`: on the target as it fires), dying away over the first part of its fall,
// 0 between shots. The aim gives way to it (gl/figure-reach.js) so the clip's own kick shows, and the muzzle flashes.
export function recoilAt(clip, ph) {
  const S = strikeOf(clip);
  if (!S?.gun) return 0;
  let k = 0;
  for (const b of S.blows) if (ph >= b.p && ph < b.b) k = Math.max(k, smooth(b.p, b.p + 0.015, ph) * Math.exp(-(ph - b.p) / Math.max(0.02, (b.b - b.p) * 0.25)));
  return Math.min(1, k);
}
// For a gun: how far the arms are put on the target through the clip (all of it but the ends)
export const gunWeight = (ph) => smooth(0, 0.1, ph) * (1 - smooth(0.9, 1, ph));

// Where on a body each part is hit, as a share of its height to the crown, and how far its front is from its middle
export const PART_AT = Object.freeze({
  head: { h: 0.9, d: 0.09, up: 0.15 }, torso: { h: 0.7, d: 0.13 }, left_arm: { h: 0.74, d: 0.14 }, right_arm: { h: 0.74, d: 0.14 },
  left_leg: { h: 0.4, d: 0.08 }, right_leg: { h: 0.4, d: 0.08 }, feet: { h: 0.06, d: 0.1 },
});
const partAt = (part) => PART_AT[part] || PART_AT.torso;
// Metres the thrower comes in toward a target `distM` away (body middle to body middle) at `ph`, thrown at `part`
// (the clip's own if not given). The step starts with the first blow (or where a held wind-up let go, whichever is
// later), is all the way in by its height, stays through the blows and goes back to the guard after the last.
export function strikeStepM(clip, ph, distM, part = null) {
  const S = strikeOf(clip);
  if (!S || S.gun || !STRIKE_TUNE.on || !(distM > 0)) return 0;
  const first = S.blows[0], last = S.blows[S.blows.length - 1];
  // (a part up past the shoulders, the head, is reached less far out: `up` comes off the reach)
  const P = partAt(part || S.part), short = distM - P.d - (STRIKE_TUNE.reachM - (P.up || 0)) - strikeLen(first);
  // (a long weapon too close to swing steps back to its length; a fist already in reach stays)
  if (short <= 0 && !(first.end === 'weapon' && strikeLen(first) > 0.3)) return 0;
  const k = smooth(Math.max(S.load, first.a - 0.12), first.p, ph) * (1 - smooth(last.p + (last.b - last.p) * 0.5, 1, ph));
  return Math.max(-STRIKE_TUNE.stepMaxM / 2, Math.min(STRIKE_TUNE.stepMaxM, short)) * k;
}

// The point a blow lands on: `to` the target's middle on the ground ([x, y, z], tiles), `heightM` its height, `from`
// where the blow comes from ([x, y]), `tpm` tiles a metre. On the front of the part, facing the thrower. Arms are a
// little to the side they're on, as the target faces the thrower.
export function strikePoint(from, to, heightM, part, tpm) {
  const P = partAt(part), dx = from[0] - to[0], dy = from[1] - to[1], d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
  // the target's own left as it faces the thrower: (u rotated a quarter turn), for its arms
  const side = part === 'left_arm' ? 0.2 : part === 'right_arm' ? -0.2 : 0;
  return [to[0] + (ux * P.d + -uy * side) * tpm, to[1] + (uy * P.d + ux * side) * tpm, (to[2] || 0) + P.h * heightM * tpm];
}

// THE IMPACT'S SPRING: what the part hit does over the `tau` seconds since the blow landed, as a share of its full knock.
// Knocked out in IMPACT_RISE, then back on a damped spring that overshoots once (the head coming back past where it was)
// and settles. 0 before the blow and after IMPACT_S.
export const IMPACT_RISE = 0.045, IMPACT_S = 1.2;
export function impactKick(tau) {
  if (!(tau >= 0) || tau > IMPACT_S) return 0;
  if (tau < IMPACT_RISE) { const t = tau / IMPACT_RISE; return t * (2 - t); }
  const u = tau - IMPACT_RISE;
  return Math.exp(-u / 0.2) * Math.cos(u * Math.PI * 2 * 1.25) * (1 - smooth(IMPACT_S - 0.3, IMPACT_S, tau));
}

// HELD POSES (docs/proposals/fight-timeline.md "Poses and colour"). A fight clip is read on twos, 12 drawings a second,
// the way a comic or Spider-Verse holds a drawing, and a blow holds its contact drawing a moment (the hitstop) before the
// recovery goes on. `ms` is how long the clip has played, `contactMs` when its blow lands (contactPh × its length), or
// null for a clip with no blow (a flinch, a dodge, a fall): stepped only. Walking, standing and the crowd stay smooth:
// only fight clips come through here. FIGHT_STEP.hz 0 plays them smooth.
// The contact drawing stays up one step plus holdMs: about 110 ms at 12 a second.
export const FIGHT_STEP = { hz: 12, holdMs: 30 };
// A clip with a smear has its drawings counted from the contact, so the smeared one before it is up a whole step: counted
// from the clip's start, it could be up for the odd few milliseconds before the blow.
export function fightClipMs(ms, contactMs = null, clip = null) {
  let t = ms;
  if (contactMs != null && t > contactMs) t = t < contactMs + FIGHT_STEP.holdMs ? contactMs : t - FIGHT_STEP.holdMs;
  if (!FIGHT_STEP.hz) return t;
  const step = 1000 / FIGHT_STEP.hz;
  // the contact drawing itself is always one of the drawings, so the hold lands on the blow and not a frame short of it
  if (contactMs != null && t >= contactMs && t < contactMs + step) return contactMs;
  const off = contactMs != null && clip && _edits[clip]?.smears?.length ? contactMs % step : 0;
  return Math.max(0, Math.floor((t - off) / step + 1e-9) * step + off);
}
// A wind-up held: into the load fast and kept there till the blow (WIND_IN_MS), not crept into over the whole wait.
// `p` is how far through the wait (0 to 1) as the caller has it, `waitMs` the wait's length; the share of the load reached.
export const WIND_IN_MS = 220;
export function windHold(p, waitMs) {
  const q = Math.max(0, Math.min(1, (p * waitMs) / WIND_IN_MS));
  return 1 - (1 - q) ** 3;
}
