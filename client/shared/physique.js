// How muscled a person is, close up: their tone and how much muscle they carry (docs/proposals/hd-figure.md "Each
// person's own muscle"). Tone is the figure key's `def`, how sharply the muscles are drawn; amount is its `mass`.
//
// Without this every man was drawn at full tone, so a clerk had a bodybuilder's chest and stomach. Most people
// roll low to middling off their id, about one in eight comes out athletic, and what somebody is moves the roll:
// their own words first (`physiqueOfWords`: wiry, slab-armed, soft-bellied), then their work (`physiqueOfWork`).
// Those two are the server's to read (figure-text.js npcFigure sends them as the figure's `physique`), and the roll
// is the drawing's (gl/room-people.js lookOf), so every screen gets the same body for the same person.
//
// A `lean` is [tone, amount], each -1 to 1: how far they stand from most people. Pure, no DOM.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const tenth = (v) => Math.round(clamp(v, 0, 1) * 10) / 10;

// What a description says of the body, the first that matches. "Soft" is only read of a body: soft-spoken and
// soft clothes say nothing. "Big" and "heavy" are weight (figure-text.js), not muscle.
const WORDS = [
  [/\bsoft-?(?:bellied|bodied)\b|\bsoft (?:round )?(?:belly|middle|body)\b|\ba soft,? (?:\w+ )?(?:man|woman|person)\b|\b(?:flabby|doughy|pudgy|tubby|out of shape|paunch(?:y)?|pot-?bell(?:y|ied))\b/, [-0.9, -0.3]],
  [/\b(?:gaunt|skeletal|emaciated|skin and bone|frail|wizened|feeble)\b/, [-0.4, -1]],
  [/\bmuscl(?:ed|es|y|ebound|e-bound)\b|\bmuscular\b|\b(?:brawny|burly|beefy|hulking)\b|\bslab(?:-(?:armed|shouldered)\b| of a (?:man|woman)\b)|\b(?:very |immensely )?strong (?:man|woman|person)\b|\bpowerfully built\b|\b(?:shoulders|arms) and (?:shoulders|arms) like\b|\bforearms (?:like|roped)\b|\bbarrel-chested\b|\bbodybuilder\b|\b(?:ex-)?(?:boxer|wrestler|prizefighter)\b/, [0.8, 1]],
  [/\b(?:wiry|sinewy|rawboned|rangy)\b/, [0.8, -0.2]],
  [/\b(?:athletic|toned|gymnast|acrobat|athlete|sprinter|swimmer's)\b/, [0.8, 0.4]],
  [/\b(?:heavy|broad|wide)-shouldered\b|\bthickset\b|\bstocky\b|\bbroad,? (?:\w+(?:-\w+)?,? )?(?:man|woman)\b|\bbuilt like\b/, [0.1, 0.7]],
  [/\b(?:skinny|scrawny|lanky|slight|spindly|willowy|thin|slender|narrow)\b(?=[^.;]{0,30}\b(?:man|woman|person|frame|build|boy|girl|figure|shoulders)\b)/, [0, -0.6]],
  [/\b(?:stevedore|docker|longshoreman|labourer|laborer|miner|welder|blacksmith|loader|roofer|deckhand|lumberjack|bouncer|soldier|trooper|mercenary|enforcer)\b/, [0.5, 0.6]],
  [/\blean\b/, [0.4, -0.1]],
];
export function physiqueOfWords(description = '') {
  const s = String(description || '').toLowerCase();
  for (const [re, lean] of WORDS) if (re.test(s)) return lean;
  return null;
}

// What the work does to a body (work-wear.js WORK_WEAR's trades). A trade that isn't here says nothing.
const WORK = {
  police: [0.4, 0.4], security: [0.5, 0.8], fire: [0.8, 0.8], dock: [0.5, 0.7], industrial: [0.4, 0.6], mechanic: [0.3, 0.5],
  dancer: [0.6, 0.1], hockey: [0.7, 0.6], deadball: [0.7, 0.6],
  office: [-0.6, -0.4], clergy: [-0.5, -0.4], lab: [-0.4, -0.4],
};
export const physiqueOfWork = (trade) => WORK[trade] || null;
export const PHYSIQUE_TRADES = Object.keys(WORK);

/**
 * Their `muscle` (tone) and `mass` (amount), in tenths, so people of one build share meshes.
 * `R(slot)` is the person's own rand (0 to 1); slots 171 to 175 are this file's.
 * `lean` is what their words or work say, or null; `female`, `age` (0 to 1) and `weight` (0 to 1, or null) are theirs.
 */
export function physiqueRoll(R, { lean = null, female = false, age = 0, weight = null } = {}) {
  const L = Array.isArray(lean) && lean.length === 2 && lean.every(Number.isFinite) ? lean : R(175) < 0.12 ? [0.7, 0.5] : [0, 0];
  const t = clamp(L[0], -1, 1), m = clamp(L[1], -1, 1), k = female ? 0.8 : 1;
  const tone = (female ? 0.1 : 0.12) + (female ? 0.45 : 0.5) * (R(171) + R(172)) / 2 + 0.55 * k * t;
  const mass = 0.2 + (female ? 0.35 : 0.4) * (R(173) + R(174)) / 2 + 0.4 * k * m;
  // the old have less of both, and past a middling weight the tone goes under the fat
  const soft = 0.6 * Math.max(0, (weight ?? 0.5) - 0.6);
  return { muscle: tenth(tone * (1 - 0.45 * clamp(age, 0, 1)) - soft), mass: tenth(mass * (1 - 0.3 * clamp(age, 0, 1))) };
}
