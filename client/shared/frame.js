// The body a person was born with, close up (docs/proposals/hd-figure.md "Each person's own frame"): how wide their
// shoulders, ribs and hips are, and what sort of figure that makes.
//
// Every woman rolled one build, a strong hourglass, whatever she weighed. Now each person has a frame: one of a few
// sorts (a pear, a straight figure, broad shoulders over narrow hips), picked off their id by odds that go with their
// weight, and a little of their own either way on top. What's written about somebody picks the sort first and their
// work leans on the odds second (figure-text.js npcFigure sends it as the figure's `frame`), as physique.js does.
//
// It comes out as a short string on the figure's key, 's:2,h:-3', steps of a build's own numbers (`framedBuild`). Only
// a look read from somebody's words rolls one: a settled look, a player and a stand's crowd have the build they had,
// unless flags.figure names a `frame`. Pure, no DOM.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// What each letter is a step of, and how far it goes either way.
//   s the shoulders out or in, r the ribs' width, w the waist, h the hips, l the thighs, a the arms, b the belly
export const FRAME_STEPS = { s: 5, r: 5, w: 6, h: 6, l: 5, a: 5, b: 6 };
export function readFrame(s = '') {
  const o = {};
  for (const k of Object.keys(FRAME_STEPS)) o[k] = 0;
  for (const kv of String(s || '').split(',')) { const [k, v] = kv.split(':'); if (k in o && Number.isFinite(+v)) o[k] = clamp(+v, -FRAME_STEPS[k], FRAME_STEPS[k]); }
  return o;
}
const writeFrame = (o) => Object.keys(FRAME_STEPS).map((k) => [k, Math.round(clamp(o[k] || 0, -FRAME_STEPS[k], FRAME_STEPS[k]))]).filter(([, v]) => v).map(([k, v]) => k + ':' + v).join(',');

// A build (figure.js SCULPT_BUILDS) with a frame on it. `wk` is the waist as it stands: a build's own `waist` is mostly
// given up to the weight's (SOMA `waist`), so it can't say much.
const _framed = new Map();
export function framedBuild(Bd, frame = '') {
  if (!frame) return Bd;
  let by = _framed.get(Bd);
  if (!by) _framed.set(Bd, by = new Map());
  const hit = by.get(frame);
  if (hit) return hit;
  const o = readFrame(frame), B = { ...Bd };
  B.sh = (B.sh || 0) + 0.0035 * o.s;
  B.chest *= 1 + 0.02 * o.r;
  B.wk = 1 + 0.022 * o.w;
  B.hips *= 1 + 0.024 * o.h; B.thigh = (B.thigh || 0) + 0.0018 * o.h;
  B.leg *= 1 + 0.028 * o.l;
  B.arm *= 1 + 0.03 * o.a;
  B.belly = Math.max(0, (B.belly || 0) + 0.008 * o.b);
  if (by.size > 400) by.clear();
  by.set(frame, B);
  return B;
}

// ── The sorts ───────────────────────────────────────────────────────────────────────────────────────
// Each is the letters, the middle of its bust and seat (0 to 1, figure.js bustOf and buttOf), and its odds at a thin,
// a middling and a heavy weight.
const WOMEN = {
  average: { f: { w: 1, h: -1 }, bust: 0.4, butt: 0.4, odds: [15, 22, 18] },
  // no waist to speak of, slim all the way down
  straight: { f: { r: 1, w: 4, h: -4, l: -2 }, bust: 0.25, butt: 0.2, odds: [26, 16, 6] },
  // a swimmer's: the shoulders the widest thing on her
  broad: { f: { s: 4, r: 3, w: 2, h: -3, a: 1, l: -1 }, bust: 0.3, butt: 0.3, odds: [11, 14, 12] },
  // small and slight
  flat: { f: { s: -2, r: -1, w: 2, h: -4, l: -2, a: -1 }, bust: 0.05, butt: 0.12, odds: [26, 7, 0] },
  // a bust and a waist over a boy's hips
  narrow: { f: { s: 1, r: 1, w: 1, h: -5, l: -2 }, bust: 0.45, butt: 0.2, odds: [14, 10, 5] },
  // the weight in her hips and thighs, small up top
  pear: { f: { s: -2, r: -2, w: 0, h: 2, l: 3 }, bust: 0.2, butt: 0.6, odds: [4, 15, 24] },
  hourglass: { f: { w: -2, h: 1, l: 1 }, bust: 0.55, butt: 0.6, odds: [3, 15, 12] },
  // round in the middle, on slimmer legs
  round: { f: { r: 2, w: 5, b: 3, h: -2, l: -2 }, bust: 0.6, butt: 0.3, odds: [0, 3, 26] },
};
export const FRAMES = { female: Object.keys(WOMEN) };

// ── What moves it ───────────────────────────────────────────────────────────────────────────────────
// What a description says of somebody's frame, the first that matches, as a sort for a woman.
const WORDS_F = [
  [/\bhourglass\b|\bvoluptuous\b|\bcurvy\b|\bcurvaceous\b|\bbuxom\b|\ball curves\b/, 'hourglass'],
  [/\bpear-?shaped\b|\b(?:wide|broad|heavy)[- ]?(?:hips|hipped)\b/, 'pear'],
  [/\b(?:broad|wide|square|heavy)[- ]shoulder(?:ed|s)\b|\bshoulders like\b|\bbroad,? (?:\w+(?:-\w+)?,? )?woman\b|\bswimmer's\b|\bslab of a woman\b/, 'broad'],
  [/\bflat-?chested\b|\bboyish\b|\bslip of a\b|\bbirdlike\b|\bbird-boned\b|\bwaif/, 'flat'],
  [/\b(?:round|plump|stout|matronly|portly|dumpy|barrel-shaped)\b(?=[^.;]{0,20}\b(?:woman|figure|body|lady|person)\b)/, 'round'],
  [/\b(?:narrow|lanky|rangy|angular|bony|rawboned|gangling)\b(?=[^.;]{0,24}\b(?:woman|figure|frame|build|girl|person)\b)/, 'straight'],
];
export function frameOfWords(description = '', female = false) {
  const s = String(description || '').toLowerCase();
  if (female) for (const [re, sort] of WORDS_F) if (re.test(s)) return sort;
  return null;
}
// What the work draws, as odds: `{ broad: 3 }` is three times as many. It only leans, since every trade has all sorts in it.
const HEAVY_WORK = { broad: 3, flat: 0.4 };
const WORK = { police: HEAVY_WORK, security: HEAVY_WORK, fire: HEAVY_WORK, dock: HEAVY_WORK, industrial: HEAVY_WORK, mechanic: HEAVY_WORK, hockey: HEAVY_WORK, deadball: HEAVY_WORK };
export const FRAME_TRADES = Object.keys(WORK);
/** What to send with the figure: a sort their words name, or the trade whose odds they roll on, or null. */
export const frameLean = (description, trade, female) => frameOfWords(description, female) || (WORK[trade] ? trade : null);

const tenth = (v) => Math.round(clamp(v, 0, 1) * 10) / 10;
// their odds at a weight, between the three
const oddsAt = (odds, w) => (w < 0.5 ? odds[0] + (odds[1] - odds[0]) * w * 2 : odds[1] + (odds[2] - odds[1]) * (w - 0.5) * 2);
/**
 * Their frame: { frame, sort, bust, butt }. `R(slot)` is the person's own rand; slots 180 to 187 are this file's, and 70
 * and 71 are where the bust and seat always rolled. `lean` is frameLean's; `weight` is 0 to 1 or null.
 */
export function frameRoll(R, { lean = null, female = false, weight = null } = {}) {
  if (!female) return { frame: '', sort: '', bust: null, butt: null };
  const w = weight ?? 0.5, L = WOMEN, work = WORK[lean] || null;
  let sort = L[lean] ? lean : null;
  if (!sort) {
    const list = Object.entries(L).map(([k, S]) => [k, oddsAt(S.odds, w) * (work?.[k] ?? 1)]);
    let x = R(180) * list.reduce((n, [, v]) => n + v, 0);
    sort = 'average';
    for (const [k, v] of list) if ((x -= v) < 0) { sort = k; break; }
  }
  const S = L[sort], o = { ...S.f }, own = (j, k) => (R(j) * 2 - 1) * k;
  // a little of their own either way, so two pears aren't one woman
  o.s = (o.s || 0) + own(181, 1.2); o.r = (o.r || 0) + own(182, 1.2); o.w = (o.w || 0) + own(183, 1.4); o.h = (o.h || 0) + own(184, 1.4); o.l = (o.l || 0) + own(185, 1.2); o.a = (o.a || 0) + own(186, 1.2);
  // (weight goes on the bust and the seat, and comes off them first)
  const fat = (w - 0.5) * 0.3;
  // (never quite none: the hands are a woman's where there's a bust, figure.js handScaleOf)
  return { frame: writeFrame(o), sort, bust: Math.max(0.1, tenth(S.bust + own(70, 0.15) + fat)), butt: tenth(S.butt + own(71, 0.15) + fat) };
}
/** A frame a settled look names outright: its sort as it stands, nobody's own roll on it. */
export const frameNamed = (sort, female) => (female && WOMEN[sort] ? writeFrame(WOMEN[sort].f) : '');
