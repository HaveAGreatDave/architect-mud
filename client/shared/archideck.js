// THE ARCHIDECK: the Architect trading card's photograph, decided once and kept.
//
// A card is a snapshot of somebody on one night (plugins/cards, docs/proposals/trading-cards.md), and from the
// Archideck's first edition the front of it is a photograph: the subject in 3D, posed, lit and printed
// (client/game/js/panels/card-photo.js). This file is what the photograph IS, as data: who stands in it, what
// they have on, how they stand and where the camera is. The server rolls it when a card is struck or minted and
// stores it on the card's `spec.photo`; the client only reads it. So a card shot today and shot again next year
// is the same picture, and two players holding one card see one pose.
//
// ⚠ ROLLED ONCE, NEVER RE-ROLLED. Nothing here may read the clock or Math.random: `rollPhoto` is a pure function
// of its seed string, and the seed is the card's subject plus the edition (plus the mint time for a player, who
// can be minted again). A change to a table changes only cards struck after it, because the stored pose wins.
//
// What a subject is:
//   { kind: 'figure', id, sex, figure }   a person: the close-up figure (gl/room-people.js figurePeople) with a
//                                          settled look. `id` keys whatever the look leaves to the roll, exactly
//                                          as ROOM rolls them, so an NPC on the card wears what they wear in
//                                          their flat. A player's `figure` is their body plus what they had on at
//                                          the terminal (paper-doll.js figureWorn), frozen.
//   { kind: 'enemy', ref }                 an enemy: its recipe in gl/bestiary.js, a figure or a beast-kit build.
//   { kind: 'cat', look }                  a pet: the bestiary's cat in the pet's own coat (content/pets).
// Pure; no DOM, no imports. The server and the client both load it.

export const ARCHIDECK = { name: 'Archideck', edition: 1, editionName: 'First Edition', version: 1 };

// FNV-1a with murmur3's finaliser: the bare FNV clusters keys that differ in a last digit, and every NPC id here
// differs from the next in its last few letters.
function hash32(s) {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
function stream(seed) {
  let a = hash32(seed);
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (r, list) => list[Math.floor(r() * list.length) % list.length];
const span = (r, a, b) => a + (b - a) * r();
const r3 = (v) => Math.round(v * 1000) / 1000;
function weighted(r, rows) {
  let tot = 0;
  for (const w of rows) tot += w[1];
  let x = r() * tot;
  for (const w of rows) { x -= w[1]; if (x <= 0) return w[0]; }
  return rows[rows.length - 1][0];
}

// ── how a person stands for a card ─────────────────────────────────────────────────────────────────
// Clips from actor3d.js ACTOR_ROOM_CLIPS, each a held frame (`at` is the phase range worth stopping in), and how
// much of the body the frame wants: `full` head to boots, `knee` three-quarters, `waist` a portrait. Weighted,
// because a trading card of somebody stood still is most cards, and the mugging is the one in eight that's kept.
// ⚠ NATURAL POSES. Weighted, leaning, asymmetric: a hip out, arms folded, a shoulder dropped. Nothing straight up
// and down, and nothing mid-stride, because a held walk frame reads as a person cut out of a crowd.
const PERSON_POSES = [
  ['idleHip', 5, [0.1, 0.9], 'full'], ['idleHipR', 5, [0.1, 0.9], 'full'], ['idleArms', 5, [0.2, 0.8], 'knee'],
  ['idlePockets', 4, [0.1, 0.9], 'full'], ['idleBehind', 2, [0.2, 0.8], 'full'], ['idleClasp', 2, [0.2, 0.8], 'knee'],
  ['idleShift', 3, [0.3, 0.7], 'full'], ['idleLookUp', 1.5, [0.3, 0.6], 'knee'], ['idleChin', 2, [0.3, 0.7], 'waist'],
  ['idleCollar', 1.5, [0.35, 0.6], 'waist'], ['idleShoulders', 1, [0.3, 0.6], 'knee'], ['idleSway', 1.5, [0.1, 0.9], 'full'],
  ['lookBack', 2, [0.4, 0.7], 'knee'], ['leanIn', 1.5, [0.45, 0.7], 'waist'], ['stare', 2, [0.3, 0.8], 'waist'],
  ['shrug', 1.5, [0.4, 0.6], 'knee'], ['handsOut', 1, [0.4, 0.6], 'knee'], ['point', 1.5, [0.45, 0.65], 'knee'],
  ['wink', 1, [0.4, 0.6], 'waist'], ['flex', 2, [0.45, 0.65], 'knee'], ['fistPump', 1, [0.4, 0.6], 'knee'],
  ['toastUp', 1, [0.45, 0.6], 'knee'], ['guard', 2, [0.2, 0.8], 'full'], ['adjust', 1.5, [0.4, 0.6], 'waist'],
  ['phoneScroll', 1, [0.2, 0.8], 'knee'], ['idleWatch', 1, [0.4, 0.6], 'knee'],
];
// Armed, a person stands as their weapon has them (builder.js poseFor says it in words): a gun held ready, a
// blade or a bat shouldered, a fighter's guard. The skill names are items' `weapon_skill` tags.
const ARMED_POSES = {
  firearms: [['guard', 4, [0.2, 0.8], 'full'], ['guardScan', 3, [0.3, 0.7], 'full'], ['holdup', 2, [0.4, 0.6], 'knee'], ['point', 1, [0.45, 0.65], 'knee']],
  blades: [['guard', 3, [0.2, 0.8], 'full'], ['flex', 2, [0.45, 0.65], 'knee'], ['idleHip', 2, [0.2, 0.8], 'full']],
  clubs: [['guard', 3, [0.2, 0.8], 'full'], ['flex', 2, [0.45, 0.65], 'knee'], ['idleHipR', 2, [0.2, 0.8], 'full']],
  unarmed: [['guard', 4, [0.2, 0.8], 'full'], ['flex', 3, [0.45, 0.65], 'knee'], ['idleKnuckles', 2, [0.3, 0.7], 'knee']],
};
// The face they pull. A card is a photograph somebody posed for, so mostly a held look rather than a mood caught.
const PERSON_MOODS = [
  ['neutral', 4], ['smug', 3], ['determined', 3], ['stern', 3], ['skeptical', 2], ['smirking', 2], ['happy', 2],
  ['amused', 1.5], ['bored', 1.5], ['tired', 1], ['annoyed', 1], ['flirty', 0.7], ['thinking', 0.7], ['sarcastic', 0.7],
];

// ── the studio ─────────────────────────────────────────────────────────────────────────────────────
// The backdrop each rank is shot against, and the gels on the two lamps: a seamless paper sweep for a Common, a
// coloured one going up the ladder, and a black void with a hard white rim for the Architect's own. A colour is
// sRGB 0..255; `key` and `back` are lamp tints (0..1), as the Bestiary's FAMILY stages are.
export const STUDIO = {
  common: { paper: [150, 146, 138], floor: [120, 116, 110], key: [1, 0.96, 0.9], back: [0.75, 0.8, 0.9], keyK: 1.25, backK: 0.7 },
  uncommon: { paper: [70, 120, 92], floor: [44, 70, 56], key: [1, 0.97, 0.9], back: [0.5, 1, 0.65], keyK: 1.2, backK: 1.0 },
  rare: { paper: [50, 96, 140], floor: [30, 52, 78], key: [0.95, 0.97, 1], back: [0.35, 0.85, 1], keyK: 1.2, backK: 1.2 },
  epic: { paper: [92, 52, 136], floor: [46, 26, 70], key: [1, 0.9, 1], back: [0.75, 0.4, 1], keyK: 1.1, backK: 1.4 },
  legendary: { paper: [104, 52, 22], floor: [52, 26, 12], key: [1, 0.88, 0.7], back: [1, 0.55, 0.15], keyK: 1.1, backK: 1.3 },
  architect: { paper: [14, 14, 20], floor: [8, 8, 12], key: [0.7, 0.72, 0.85], back: [0.9, 0.95, 1], keyK: 0.7, backK: 1.9 },
};

// The camera, for a framing: how much of the subject's height is in shot, and where in it the lens looks.
export const FRAMING = { full: { fill: 1.0, aim: 0.52 }, knee: { fill: 0.74, aim: 0.64 }, waist: { fill: 0.5, aim: 0.77 } };

/**
 * The photograph for a card: `subject` as above, `rarity` the card's rank, `seed` the card's own seed string.
 * Returns what's stored on `spec.photo`: the subject, the pose and the camera. `weapon` is a held weapon's
 * `weapon_skill` (players only), and an enemy's figure keeps its own recipe clip unless it has none.
 */
export function rollPhoto(subject, { rarity = 'common', seed = '', weapon = null } = {}) {
  const r = stream(`archideck:${ARCHIDECK.edition}:${seed}`);
  const big = rarity === 'epic' || rarity === 'legendary' || rarity === 'architect';
  const pose = {};
  if (subject.kind === 'figure') {
    const rows = (weapon && ARMED_POSES[weapon]) || PERSON_POSES;
    const choice = weighted(r, rows.map((p) => [p, p[1]]));
    pose.clip = choice[0];
    pose.phase = r3(span(r, choice[2][0], choice[2][1]));
    pose.frame = choice[3];
    pose.mood = weighted(r, PERSON_MOODS);
    pose.moodI = r3(span(r, 0.45, 0.95));
    // the eyes: to the lens, mostly, or just past it
    pose.gaze = r() < 0.7 ? [0, 0] : [r3(span(r, -0.4, 0.4)), r3(span(r, -0.1, 0.15))];
  } else {
    // an enemy or an animal: its own clip (a figure recipe) or its build's clock (a beast), caught somewhere
    // between its beats. The beast kit's builders take `t` in seconds, so any moment of a twelve-second loop.
    pose.t = r3(span(r, 0, 12));
    pose.phase = r3(r());
    pose.frame = 'full';
  }
  // The camera. A three-quarter view off whichever shoulder, never square on (a card shot square on is a mugshot),
  // a little below the eyes for the top of the ladder, which is what makes somebody look like they matter.
  const side = r() < 0.5 ? -1 : 1;
  const cam = {
    az: r3(side * span(r, 0.28, big ? 0.85 : 0.7)),
    el: r3(big ? span(r, -0.16, 0.02) : span(r, -0.08, 0.12)),
    fov: r3(span(r, 22, big ? 34 : 30)),
    // the subject's own turn toward the lens: a body facing the light, the head the rest of the way
    turn: r3(span(r, -0.25, 0.25)),
    // a big pull is shot with a slow lean of the horizon, the way a magazine cover tips its star
    roll: big ? r3(side * span(r, 1.5, 5)) : 0,
  };
  const studio = { rank: rarity in STUDIO ? rarity : 'common', sweep: pick(r, ['plain', 'spot', 'gradient']) };
  return { v: ARCHIDECK.version, edition: ARCHIDECK.edition, subject, pose, cam, studio };
}

/** A pet's coat, in what the bestiary's cat takes (content/pets `look`). Only the colours a photograph shows. */
export function petPhotoLook(look = {}) {
  const c = look.coat || {};
  return { base: c.base || '#5a524a', nose: c.nose || null, pads: c.pads || null, pattern: c.pattern || null,
    iris: look.eyes?.iris || null, scale: Number(look.scale) || 0.6 };
}
