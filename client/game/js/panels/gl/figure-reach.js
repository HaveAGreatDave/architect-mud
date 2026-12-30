// THE CLOSE-UP FIGURE'S ARMS AND HANDS, PER CLIP. A clip (actor3d.js) poses an arm by its joints' angles, measured
// once on the average body, so on anybody else, or sat lower, the fork stops short of the mouth or goes through the
// cheek. This finishes the pose: for the clips that take something to the face or the arm, it says how each hand is
// held (gl/figure-hands.js), what it holds, how far its forearm is turned, and where the thing in it has to arrive,
// and as the clip brings the hand near there a two-bone reach (shoulder, elbow, wrist) takes it the rest of the way.
// The elbow stays on the side the clip put it. gl/room-people.js runs it on the posed bones before anything that
// reads a hand (a table, a held glass, the props); gl/room-held.js draws what's held.
//
// What's held is held as gl/figure-grips.js works it out against the thing: the fingers on its surface, and the
// thing where the fingers are. For a phone, a knife and fork and a mug, the thing's place is decided first (the
// phone along the line of the eyes with its screen to them, the tines on the plate) and the hand put round it, the
// arm reaching for the wrist. Between those, the hands move a little on their own clock (`t`): a thumb going on a
// screen, a finger tapping it, a knife sawing.
//
// Every point here is in bind space (figure.js: metres, Y up, facing +Z, the left hand on +X, the arms hanging).

import { FIGURE_BONE as BN, handScaleOf, fingerTipsOf, bustApex, bustOf, handDown, fittedBody } from '../figure.js';
import { mixShape, shapeOfGrip, handsUniforms, pinchOf, HAND_SHAPES, handPose, bendPoint, POSE_THUMB, idleHand, clawedHand } from './figure-hands.js';
import { gripOf, GRIPS, fromLocal, thumbOnto, thumbPad, PHONE_SIZE } from './figure-grips.js';
import { POLE as POLE_AT } from '../actor-pole.js';
import { momentWin } from '../actor-moments.js';
import { dishOf } from '../../../../shared/home-meals.js';
import { strikeOf, blowsAt, gunWeight, strikeLen, impactKick, WEAPONS, weaponOfClip, recoilAt } from '../fight-strike.js';

// ── What can be held: where it sits in the hand and the end of it that goes to the mouth (or the arm) ──────────────
// In the hand's own frame from the wrist: `a` across toward the palm, `d` down along the fingers, `f` forward toward
// the thumb, metres before the hand's scale. `axis` is which of those the thing runs along, toward its `tip`.
// `len` and `back` are how far it runs each way from where it's held. A thing with a grip (gl/figure-grips.js) sits
// where its grip puts it and runs along the grip's x; these give only its length then.
export const HELD = Object.freeze({
  bottle: { at: [0.03, 0.075, 0], axis: 'f', len: 0.115, back: 0.105, r: 0.031 },
  // behind a bar: a spirit bottle by its body with a pour spout at the tip, a shaker tin, a pint glass
  liquor: { at: [0.03, 0.075, 0], axis: 'f', len: 0.19, back: 0.1, r: 0.036 },
  shaker: { at: [0.03, 0.07, 0], axis: 'f', len: 0.13, back: 0.06, r: 0.045 },
  // an aerosol held round its body, nozzle up past the thumb (actor3d.js sprayPose, sprayShakePose)
  spraycan: { at: [0.03, 0.07, 0], axis: 'f', len: 0.115, back: 0.085, r: 0.033 },
  pint: { at: [0.03, 0.07, 0], axis: 'f', len: 0.085, back: 0.065, r: 0.04 },
  can: { at: [0.03, 0.07, 0], axis: 'f', len: 0.07, back: 0.05, r: 0.033 },
  glass: { at: [0.03, 0.07, 0], axis: 'f', len: 0.05, back: 0.04, r: 0.036 },
  mug: { at: [0.03, 0.07, 0], axis: 'f', len: 0.048, back: 0.048, r: 0.041 },
  // between the index and middle fingers: the filter out on the palm's side, the lit end out past the back
  cigarette: { at: [0.022, 0.1, 0.02], axis: 'a', len: 0.014, back: 0.068, r: 0.0045 },
  joint: { at: [0.022, 0.1, 0.02], axis: 'a', len: 0.016, back: 0.072, r: 0.006 },
  // a blunt is a joint in a cigarillo's wrap, fatter; a cigarillo a thin cigar with a tip; a cigar thick and long
  blunt: { at: [0.022, 0.1, 0.02], axis: 'a', len: 0.02, back: 0.085, r: 0.0075 },
  cigarillo: { at: [0.022, 0.1, 0.02], axis: 'a', len: 0.02, back: 0.08, r: 0.005 },
  cigar: { at: [0.022, 0.1, 0.02], axis: 'a', len: 0.03, back: 0.105, r: 0.0095 },
  pill: { pinch: true, r: 0.005 },
  syringe: { at: [0.032, 0.055, 0], axis: '-f', len: 0.075, back: 0.055, r: 0.006 },
  pipe: { at: [0.028, 0.065, 0], axis: 'f', len: 0.07, back: 0.06, r: 0.005 },
  food: { at: [0.035, 0.065, 0], axis: 'f', len: 0.05, back: 0.04, r: 0.03 },
  // a frank in its bun, held round the middle with both ends out; a burger in the palm, the bite toward the mouth
  hotdog: { at: [0.035, 0.065, 0], axis: 'f', len: 0.1, back: 0.07, r: 0.03 },
  burger: { at: [0.04, 0.07, 0], axis: 'f', len: 0.05, back: 0.05, r: 0.055 },
  rag: { at: [0.03, 0.06, 0], axis: 'a', len: 0.01, back: 0, r: 0.04 },
  lighter: { at: [0.03, 0.065, 0.01], axis: 'f', len: 0.03, back: 0.03, r: 0.012 },
  phone: { at: [0.026, 0.085, 0.004], axis: 'd', len: PHONE_SIZE.H / 2, back: PHONE_SIZE.H / 2, r: 0.036 },
  // a fork, spoon or knife from where the index presses: the business end out, the handle back
  forkUp: { len: 0.115, back: 0.125, r: 0.004 }, forkDown: { len: 0.115, back: 0.125, r: 0.004 },
  spoon: { len: 0.07, back: 0.125, r: 0.004 }, knife: { len: 0.09, back: 0.125, r: 0.004 },
  pen: { len: 0.026, back: 0.115, r: 0.0045 },
  note: { len: 0.054, back: 0.014, r: 0.001 }, wad: { len: 0.054, back: 0.014, r: 0.004 }, card: { len: 0.074, back: 0.014, r: 0.001 },
  deck: { len: 0.044, back: 0.044, r: 0.008 }, pad: { len: 0.075, back: 0.075, r: 0.004 },
  book: { len: 0.09, back: 0.09, r: 0.012 }, sheet: { len: 0.2, back: 0.02, r: 0.001 },
  // a folded jumpsuit in the fist, on its way to somebody (gl/room-held.js `kit`)
  kit: { at: [0.045, 0.07, 0], axis: 'f', len: 0.14, back: 0.14, r: 0.06 },  remote: { len: 0.1, back: 0.07, r: 0.011 }, controller: { len: 0.06, back: 0.06, r: 0.02 },
  // a fighter's weapon (fight-strike.js WEAPONS), along the grip's x from the fist out past the thumb to its head
  w_knife: { len: 0.2, back: 0.07, r: 0.014 }, w_sword: { len: 0.85, back: 0.13, r: 0.015 }, w_club: { len: 0.6, back: 0.2, r: 0.017 },
  w_pistol: { len: 0.06, back: 0.06, r: 0.014 }, w_rifle: { len: 0.06, back: 0.06, r: 0.016 },
  x90: { len: 0.095, back: 0.095, r: 0.012 }, x90Open: { len: 0.095, back: 0.095, r: 0.012 },
});
const AXES = { a: (s) => [-s, 0, 0], d: () => [0, -1, 0], f: () => [0, 0, 1] };
const axisOf = (name, s) => (name[0] === '-' ? AXES[name[1]](s).map((v) => -v) : AXES[name](s));
// the wrist, which a hand is scaled about (figure.js handMesh)
const wristOf = (s) => [s * 0.195, 0.868, -0.004];
// a point in the hand's frame as bind space, for side s and a hand scaled by k (`d` as fitted before the palm was
// lengthened: figure.js handDown)
export function handPoint(s, [a, d, f], k = 1) {
  const W = wristOf(s);
  return [W[0] + k * -s * a, W[1] - k * handDown(d), W[2] + k * f];
}
// Where a held thing is in bind space: its middle, the way it runs, its tip and its far end, and with a grip its
// whole frame (F: o, X its length, Y its face, Z across).
export function heldFrame(kind, s, k = 1, shape = 'cup') {
  const h = HELD[kind], g = GRIPS[kind] ? gripOf(kind, s, k) : null;
  if (g) {
    const F = g.frame, l = h?.len ?? 0.05, b = h?.back ?? 0.05;
    return { c: F.o, dir: F.X, tip: F.o.map((v, i) => v + F.X[i] * l), end: F.o.map((v, i) => v - F.X[i] * b), F };
  }
  if (!h) return null;
  if (h.pinch) { const c = pinchOf(s, shape, k); return { c, dir: [0, 0, 1], tip: c, end: c }; }
  const c = handPoint(s, h.at, k), dir = axisOf(h.axis, s);
  return { c, dir, tip: c.map((v, i) => v + dir[i] * h.len), end: c.map((v, i) => v - dir[i] * h.back) };
}

// ── What each clip does with its hands ──────────────────────────────────────────────────────────────────────────
// Per hand: `grip` its shape; `to` a shape it closes to as it arrives; `hold` what's in it (for somebody doing the
// act with nothing of their own drawn: gl/room-held.js); `at` the point that has to arrive (`tip` of what's held,
// `pinch`, `fork`, `palm`, `knuckle`); `goal` where (`mouth`, `nose`, `crookL`); `near` how close the clip has to
// bring it before the reach takes over (m); `tw` the forearm's turn, all of it once it's there, or always with no goal.
// A hand holding something with a grip (gl/figure-grips.js) is shaped round it, whatever `grip` says.
const H = (grip, o = {}) => ({ grip, ...o });
// `aim` how far the thing in the hand is turned at the wrist to point at the goal (aimHand)
// eating from the hand; with a meal on, mealPlan below does the hands instead
const EAT = { L: H('relax'), R: H('cup', { hold: 'food', at: 'tip', goal: 'mouth', tw: 0.4, aim: 0.8 }), meal: true };
const DRINK = { L: H('relax'), R: H('cup', { hold: 'bottle', at: 'tip', goal: 'mouth', tw: 0.25, aim: 1, pour: 0.5 }) };
const SMOKE = { R: H('cig', { hold: 'cigarette', at: 'tip', goal: 'mouth', tw: 0.35 }) };
const SWALLOW = { L: H('relax'), R: H('pinch', { hold: 'pill', at: 'tip', goal: 'mouth', tw: 0.5, aim: 0.75 }) };
// the left arm held out (the clip does that), the inside of the elbow turned up, and the needle to its crook
const INJECT = { L: H('fist', { tw: 1.1 }), R: H('syringe', { hold: 'syringe', at: 'tip', goal: 'crookL', near: 0.3, full: 0.16, tw: 0.2, aim: 0.8 }) };
const HUFF = { L: H('rag', { at: 'palm', goal: 'mouthL', tw: 0.3 }), R: H('rag', { hold: 'rag', at: 'palm', goal: 'mouthR', tw: 0.3 }) };
// a phone: looked at in front of the face (phonePlan), or held to the ear
const PHONE = { L: H('point'), R: H('cup', { hold: 'phone' }), phone: 'look' };
const CALL = { L: H('relax'), R: H('cup', { hold: 'phone' }), phone: 'ear' };
const SCROLL = { R: H('cup', { hold: 'phone' }), phone: 'thumb' };
// a clip that has a phone out for only part of itself: `win` is which part of its phase, `side` the hand (phoneDraw)
const glance = (side, win) => ({ [side]: H('cup', { hold: 'phone' }), phone: 'thumb', side, win });
// the dealer's look at his (actor3d.js dealerUpper's `ph`, 21.5 s into his 32)
const DEALER_PHONE = glance('R', [21.3 / 32, 25.9 / 32]);
// a note held out or up to a dancer
const TIP = { R: H('pinch', { hold: 'note' }) };
const POLE = Object.freeze({ pole: true });
export const CLIP_HANDS = Object.freeze({
  // the X-90 in your right hand (freelook-view.js heldClipNow): the fingers closed on it (figure-grips.js x90)
  holdOut: { R: H('cup', { hold: 'x90' }) },
  // an officer throwing a prisoner their jumpsuit, and holding out the charge sheet (plugins/jail/arrival.js)
  tossKit: { R: H('cup', { hold: 'kit' }) }, giveSheet: { R: H('pinch', { hold: 'sheet' }) },
  eat: EAT, sitEat: EAT,
  drink: DRINK, sitDrink: { ...DRINK, cup: true },
  smoke: SMOKE, sitSmoke: SMOKE, sitBarSmoke: SMOKE, leanSmoke: SMOKE, walkSmoke: SMOKE,
  swallow: SWALLOW, sitPill: SWALLOW,
  inject: INJECT, sitTie: INJECT,
  huff: HUFF, sitHuff: HUFF,
  // behind a bar (actor3d.js pourPose and the rest): the rag in a wipe and a polish, the glass polished, the bottle
  // poured over a glass, the tin shaken, the pint held under the tap, a bottle held to the light
  wipe: { L: H('flat'), R: H('rag', { hold: 'rag' }) },
  polish: { L: H('cup', { hold: 'glass' }), R: H('rag', { hold: 'rag' }) },
  pour: { L: H('cup', { hold: 'glass' }), R: H('cup', { hold: 'liquor' }) },
  shakeTin: { L: H('flat'), R: H('cup', { hold: 'shaker' }) },
  // a spray can: shaken by the shoulder, then held out at the wall (actor3d.js sprayShakePose, sprayPose)
  sprayShake: { L: H('relax'), R: H('cup', { hold: 'spraycan' }) },
  spray: { L: H('fist'), R: H('cup', { hold: 'spraycan' }) },
  tapPull: { L: H('cup', { hold: 'pint' }), R: H('fist') },
  checkBottle: { L: H('relax'), R: H('cup', { hold: 'liquor' }) },
  slideGlass: { L: H('flat'), R: H('flat') },
  // the left hand's back comes up under the nose; the right pinches it after
  snort: { L: H('flat', { at: 'knuckle', goal: 'nose', near: 0.24, tw: -0.4 }), R: H('relax', { to: 'pinch', at: 'pinch', goal: 'nose', tw: 0.8 }) },
  // at the table: the note in the right hand on the mirror, the left to the nose after
  sitLine: { L: H('relax', { to: 'pinch', at: 'pinch', goal: 'nose', full: 0.17, tw: 0.8 }), R: H('pinch') },
  sitPipe: { L: H('cup', { hold: 'lighter' }), R: H('pipe', { hold: 'pipe', at: 'tip', goal: 'mouth', tw: 0.2, aim: 0.7 }) },
  sitCook: { L: H('tool'), R: H('cup', { hold: 'lighter' }) },
  // a bottle up to somebody else's, then a swig (actor3d.js toastPose)
  toast: { L: H('relax'), R: H('cup', { hold: 'bottle' }) },
  // a high five, right hand or left (actor3d.js highFivePose): the open palm turned to the front and onto the point
  // between the two of them as the clip swings it up
  highFive: { L: H('relax'), R: H('flat', { at: 'palm', goal: 'fiveR', near: 0.26, full: 0.08, tw: 0.9 }) },
  highFiveL: { L: H('flat', { at: 'palm', goal: 'fiveL', near: 0.26, full: 0.08, tw: 0.9 }), R: H('relax') },
  // a fist bump (actor3d.js fistBumpPose): the fist closed on the way out and onto the point between them
  fistBump: { L: H('relax'), R: H('relax', { to: 'fist', at: 'palm', goal: 'bumpR', near: 0.13, full: 0.05, tw: 0.4 }) },
  fistBumpL: { L: H('relax', { to: 'fist', at: 'palm', goal: 'bumpL', near: 0.13, full: 0.05, tw: 0.4 }), R: H('relax') },
  phone: PHONE, sitPhone: PHONE, liePhone: PHONE,
  // a bench press: both fists closed round the bar, which gl/room-held.js draws once between the palms
  // an acoustic guitar (actor3d.js guitarPose): the left fist round the neck, the right hand loose over the strings
  guitar: { L: H('fist', { hold: 'guitar' }), R: H('pinch') },
  // a shovel (actor3d.js digPose): both fists round the handle, the left on the top; gl/room-held.js draws it through both
  dig: { L: H('fist', { hold: 'shovel' }), R: H('fist') },
  liePress: { L: H('fist', { hold: 'bar' }), R: H('fist', { hold: 'bar' }) },
  // round the bars of a cell (actor3d.js holdBarsPose)
  holdBars: { L: H('fist'), R: H('fist') },
  phoneScroll: SCROLL, sitScroll: SCROLL,
  dealerLean: DEALER_PHONE, dealerStand: DEALER_PHONE,
  ...Object.fromEntries(['mo.', 'sitMo.'].flatMap((m) => ['L', 'R'].flatMap((s) => [1, 2, 3].map((z) => [m + 'phone.' + s + z, glance(s, momentWin(z))])))),
  panicPhone: CALL, sitPanicPhone: CALL,
  // writing on a pad held at the waist; counting a wad of notes, the right thumb going through them
  write: { L: H('flat', { hold: 'pad', tw: 1.25 }), R: H('tool', { hold: 'pen' }), write: true },
  count: { L: H('pinch', { hold: 'wad' }), R: H('relax', { thumb: 'flick' }) },
  tipOffer: TIP, sitTipOffer: TIP, billWave: TIP, sitBillWave: TIP,
  // dealing: the deck in the left, a card pinched off it in the right
  deal: { L: H('cup', { hold: 'deck' }), R: H('pinch', { hold: 'card' }) }, sitDeal: null,
  // a crate lifted off the floor onto a stack (actor3d.js shelveCratePose): both flat palms on its sides, put there by
  // crateArms off the crate's own path (crateAt), so the hands are on the box wherever the body has got to
  shelveCrate: { L: H('flat'), R: H('flat'), crate: true },
  // at home (actor3d.js): a mug sipped from, a can, a book, the remote pointed at the set, a game pad in both hands.
  // The side-by-side ones are named with where the other person is ('L', 'R'), so each is listed twice.
  sitMug: { L: H('relax'), R: H('cup', { hold: 'mug', at: 'tip', goal: 'mouth', tw: 0.25, aim: 0.6 }) },
  sitCan: { L: H('relax'), R: H('cup', { hold: 'can', at: 'tip', goal: 'mouth', tw: 0.25, aim: 1 }) },
  sitBook: { L: H('flat', { hold: 'book', tw: 1.1 }), R: H('relax') }, lieBook: { L: H('flat', { hold: 'book', tw: 1.1 }), R: H('relax') },
  sitRemote: { L: H('relax'), R: H('cup', { hold: 'remote' }) },
  sitGame: { L: H('cup'), R: H('cup', { hold: 'controller' }) },
  ...Object.fromEntries(['L', 'R'].flatMap((s) => [
    ['sitGamePair' + s, { L: H('cup'), R: H('cup', { hold: 'controller' }) }], ['sitGameWin' + s, { L: H('cup'), R: H('cup', { hold: 'controller' }) }],
    ['sitGameLose' + s, { L: H('cup'), R: H('cup', { hold: 'controller' }) }], ['sitCheers' + s, { L: H('relax'), R: H('cup', { hold: 'can' }) }],
    ['sitShowPhone' + s, PHONE], ['sitPassRemote' + s, { L: H('relax'), R: H('cup', { hold: 'remote' }) }],
  ])),
  // a dancer's hands on herself (GOALS hipL and the rest): the palm put on her where the clip brings it near, so a hand
  // on the hip is on it, not an inch off or into it
  hipCircle: { L: H('flat', { at: 'palm', goal: 'hipL', near: 0.2, full: 0.08 }), R: H('loose') },
  backArch: { L: H('flat', { at: 'palm', goal: 'hipL', near: 0.2, full: 0.08 }), R: H('relax', { at: 'palm', goal: 'headBackR', near: 0.24, full: 0.13 }) },
  lookBack: { L: H('relax'), R: H('flat', { at: 'palm', goal: 'seatR', near: 0.24, full: 0.14 }) },
  hairWhip: { L: H('relax', { at: 'palm', goal: 'headBackL', near: 0.22, full: 0.09 }), R: H('relax', { at: 'palm', goal: 'headBackR', near: 0.22, full: 0.09 }) },
  dropLow: { L: H('flat', { at: 'palm', goal: 'kneeL', near: 0.2, full: 0.07 }), R: H('flat', { at: 'palm', goal: 'kneeR', near: 0.2, full: 0.07 }) },
  // (the roll's hands come down the front onto the thighs at its bottom, from a way off: the clip's sweep ends 25 cm short)
  bodyRoll: { L: H('flat', { at: 'palm', goal: 'thighL', near: 0.36, full: 0.27 }), R: H('flat', { at: 'palm', goal: 'thighR', near: 0.36, full: 0.27 }) },
  // at a dancer's pole: any hand the clip brings near it closes round it (polePlan)
  poleLean: POLE, poleHold: POLE, poleKick: POLE, poleSlide: POLE, poleHug: POLE, poleWalk: POLE, poleSpin: POLE, poleChair: POLE, poleClimb: POLE, poleInvert: POLE,
});
// a clip's own name with a man's wide knees taken off (actor3d.js wideKnees)
const baseClip = (c) => String(c || '').replace(/Wide$/, '');
export const clipHands = (c) => { const b = baseClip(c); return CLIP_HANDS[b] || (b === 'sitDeal' ? CLIP_HANDS.deal : null); };

// ── What a gesture does with the hands ────────────────────────────────────────────────────────────────────────────
// A clip with nothing in its hands and no reach still means something by them: a shrug's palms are open, a knock is a
// fist, a scream presses the palms to the cheeks. Without this every gesture left both hands as the person's own at
// rest. Each is [shape, weight] for a side, mixed over that person's own resting hand (idleHand) by the weight, so
// two people shrugging still don't shrug the same hand. The sides are the figure's own (R its right), and a clip is
// named as actor3d.js and actor-moods.js name it, without a man's `Wide`.
const G = (L, R = L, w = 0.8) => ({ ...(L ? { L: [L, w] } : {}), ...(R ? { R: [R, w] } : {}) });
const GR = (R, w = 0.85) => ({ R: [R, w] });
export const GESTURE_HANDS = Object.freeze({
  talk: G('loose', 'loose', 0.65),
  // up and open: the shrug's palms, hands held out, backing off with the palms out
  shrug: G('open'), idleShrug: G('open'), handsOut: G('open'), handTurn: G('open'), reachTake: GR('open', 0.9),handsWonder: G('open'), backAway: G('open'),
  // thrown wide: caught by surprise, hands up
  touchSign: GR('flat', 0.95), latticeJolt: G('spread', 'spread', 0.95),
  startle: G('spread'), sitStartle: G('spread'), handsUp: G('spread', 'spread', 0.9),
  idleStretch: G('spread', 'spread', 0.6), sitStretch: G('spread', 'spread', 0.6), idleYawn: G('spread', 'spread', 0.5), sitYawn: G('spread', 'spread', 0.5),
  // clasped together pleading; flat on the cheeks screaming, on the chest and hip after, round somebody, rubbing warm
  plead: G('clasp'), sitPlead: G('clasp'), scream: G('flat'), sitScream: G('flat'), shaken: G('flat'), sitShaken: G('flat'),
  hug: G('flat', 'flat', 0.7), canoodle: G('flat', 'flat', 0.6), huddle: G('flat', 'flat', 0.6),
  coldRub: G('flat'), sitColdRub: G('flat'), idleRub: G('flat'), sitRub: G('flat'),
  idleArms: G('flat', 'flat', 0.6), sitFold: G('flat', 'flat', 0.6), idlePockets: G('flat', 'flat', 0.7), idleWhistle: G('flat', 'flat', 0.7), idleHips: G('flat', 'flat', 0.7),
  hotFan: GR('flat'), sitFan: GR('flat'), hotBrow: GR('flat'), sitBrow: GR('flat'),
  // cupped round a breath on the hands
  coldBlow: G('rag'), sitBlow: G('rag'),
  // closed: cheering, chanting, a fist pump, a knock, a cough into the fist, stamping off
  cheer: G('fist', 'fist', 0.75), chant: G('fist', 'fist', 0.75), fistPump: GR('fist', 0.95), sitFistPump: GR('fist', 0.95),
  knock: GR('fist', 0.95), sitRap: GR('fist', 0.9), idleCough: GR('fist', 0.6), cough: GR('fist', 0.6), walkStomp: G('fist', 'fist', 0.55),
  // half closed and tight: wringing them, shivering, working the knuckles, a chin on a loose fist, looking at the nails
  panicLook: G('tense', 'tense', 0.85), shiver: G('tense'), sitShiver: G('tense'), idleKnuckles: G('tense'), walkMarch: G('tense', 'tense', 0.5),
  idleChin: GR('tense', 0.75), sitChin: GR('tense', 0.75), idleNails: GR('tense', 0.9), sitNails: GR('tense', 0.9),
  // a finger at it: pointing and laughing; a tug at the collar; a hand back through the hair
  pointLaugh: GR('point', 0.95), hotTug: GR('pinch', 0.8), sitTug: GR('pinch', 0.8), idleHair: GR('loose', 0.8),
  // round something: somebody's hand, a steering wheel, a glass raised with nothing said of it
  shake: GR('clasp', 0.9), sitDrive: G('clasp', 'clasp', 0.9), toastUp: GR('cup', 0.9),
  // dancing: loose, a little open
  dance: G('loose', 'loose', 0.5), groove: G('loose', 'loose', 0.5), swaySing: G('loose', 'loose', 0.5),
  shimmy: G('loose', 'loose', 0.5),   // (bodyRoll and hipCircle are CLIP_HANDS's now: their hands go on her)
});
// `id`'s free hand on side L in clip `clip`: the gesture's shape over their own at rest, or just their own
export function gestureHand(clip, L, id, mood, s, t) {
  const own = idleHand(id, mood, s, t), g = GESTURE_HANDS[baseClip(clip)]?.[L];
  return g ? mixShape(own, g[0], g[1]) : own;
}

// ── The arithmetic ────────────────────────────────────────────────────────────────────────────────────────────────
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const at = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
const dirOf = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2]);
// a turn of `ang` about the unit axis u, as rows
function axisTurn(u, ang) {
  const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c, [x, y, z] = u;
  return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]];
}
const turnVec = (R, v) => R.map((r) => dot(r, v));
// the least turn that takes unit a onto unit b
function turnOnto(a, b) {
  const ax = cross(a, b), s = len(ax), c = dot(a, b);
  if (s < 1e-7) return null;
  return axisTurn(mul(ax, 1 / s), Math.atan2(s, c));
}
// turn the bones' matrices (4×4, columns) by the rows R about the point p
function turnBones(M, bones, R, p) {
  if (!R) return;
  for (const i of bones) {
    const m = (M[i] = Float32Array.from(M[i]));
    for (let c = 0; c < 3; c++) { const v = [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]]; for (let r = 0; r < 3; r++) m[c * 4 + r] = dot(R[r], v); }
    const t = [m[12] - p[0], m[13] - p[1], m[14] - p[2]];
    for (let r = 0; r < 3; r++) m[12 + r] = p[r] + dot(R[r], t);
  }
}
// 4×4s, columns: a frame's (its ways and its origin), one after another, and a rigid one undone
const frameMat = (F) => Float64Array.of(...F.X, 0, ...F.Y, 0, ...F.Z, 0, ...F.o, 1);
function mulM(a, b) {
  const o = new Float64Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
function invRigid(m) {
  const o = new Float64Array(16);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[c * 4 + r] = m[r * 4 + c];
  for (let r = 0; r < 3; r++) o[12 + r] = -(o[r] * m[12] + o[4 + r] * m[13] + o[8 + r] * m[14]);
  o[15] = 1;
  return o;
}
// a turn's quaternion from a matrix's columns, and back; and the shorter way between two
function quatOf(m) {
  const [a, b, c, d, e, f, g, h, i] = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]], tr = a + e + i;
  let q;
  if (tr > 0) { const S = Math.sqrt(tr + 1) * 2; q = [(h - f) / S, (c - g) / S, (d - b) / S, 0.25 * S]; }
  else if (a > e && a > i) { const S = Math.sqrt(1 + a - e - i) * 2; q = [0.25 * S, (b + d) / S, (c + g) / S, (h - f) / S]; }
  else if (e > i) { const S = Math.sqrt(1 + e - a - i) * 2; q = [(b + d) / S, 0.25 * S, (f + h) / S, (c - g) / S]; }
  else { const S = Math.sqrt(1 + i - a - e) * 2; q = [(c + g) / S, (f + h) / S, 0.25 * S, (d - b) / S]; }
  const l = Math.hypot(...q);
  return q.map((v) => v / l);
}
function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const bb = d < 0 ? b.map((v) => -v) : b;
  d = Math.abs(d);
  if (d > 0.9995) { const q = a.map((v, i) => v + (bb[i] - v) * t), l = Math.hypot(...q); return q.map((v) => v / l); }
  const th = Math.acos(d), s = Math.sin(th), wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
  return a.map((v, i) => v * wa + bb[i] * wb);
}
function rotOf(q) {
  const [x, y, z, w] = q;
  return [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)];
}
const JOINT_Y = { S: 1.39, E: 1.1, W: 0.85 };
const jointOf = (s, k) => [s * 0.195, JOINT_Y[k], -0.01];

// The forearm's turn, carried by the hand's bone: about the forearm's own line through the wrist. The shader turns
// the forearm itself along its length to meet it (gl/figure-hd.js handXf).
function twistHand(M, s, L, tw) {
  if (!tw) return;
  const f = M[BN['farm' + L]], axis = unit([f[4], f[5], f[6]]);
  turnBones(M, [BN['hand' + L]], axisTurn(axis, s * tw), at(f, jointOf(s, 'W')));
}
// How far the hand's turned about the forearm's line from where the forearm alone would have it
function twistOf(M, L) {
  const r = mulM(invRigid(M[BN['farm' + L]]), M[BN['hand' + L]]), q = quatOf(r);
  let a = 2 * Math.atan2(q[1], q[3]);
  if (a > Math.PI) a -= 2 * Math.PI;
  if (a < -Math.PI) a += 2 * Math.PI;
  return a;
}
// THE ELBOW'S HINGE. An elbow only bends one way, in the plane its upper arm faces, and the palm turns by the two bones
// of the forearm crossing along its whole length. The clips don't keep to that: a wave was keyed as an elbow bending
// sideways, and a palm turned over by the whole forearm spinning at the elbow, which wrung the skin there like a cloth.
// So, last of all, each arm is put right without moving where its elbow or its hand is: the upper arm is turned about
// its own length until the forearm bends in its hinge's plane, and the forearm's turn is taken off its bone and handed
// to `tw`, which the shader spreads from the elbow to the wrist (gl/figure-hd.js handXf).
// An arm hanging straight has no plane, so the turn comes on over the first 25 degrees of bend; and one bent backward
// isn't turned right round to suit, since that's a clip to mend (scripts/shapes/figure-arm.mjs finds them).
export const HINGE = Object.freeze({ on0: 0.1, on1: 0.44, off0: 1.9, off1: 2.6 });
const spinY = (m, a) => { const c = Math.cos(a), n = Math.sin(a), o = Array.from(m); for (let r = 0; r < 3; r++) { const x = m[r], z = m[8 + r]; o[r] = x * c - z * n; o[8 + r] = x * n + z * c; } return o; };
// a bone turned about its own long axis, through a bind-space point on it
function spinBone(M, b, a, j) { const p = at(M[b], j), o = spinY(M[b], a), q = at(o, j); for (let k = 0; k < 3; k++) o[12 + k] += p[k] - q[k]; M[b] = o; }
export function hingeArms(M, tw) {
  for (const [L, s] of [['L', 1], ['R', -1]]) {
    const iu = BN['uarm' + L], ifa = BN['farm' + L], u = M[iu], f = M[ifa], w = unit([f[4], f[5], f[6]]);
    // the way the forearm points, along the upper arm's own side, front and length
    const dx = -dot(unit([u[0], u[1], u[2]]), w), dz = -dot(unit([u[8], u[9], u[10]]), w), dy = dot(unit([u[4], u[5], u[6]]), w);
    const bend = Math.acos(Math.max(-1, Math.min(1, dy))), a = Math.atan2(dx, dz);
    const k = ease((bend - HINGE.on0) / (HINGE.on1 - HINGE.on0)) * (1 - ease((Math.abs(a) - HINGE.off0) / (HINGE.off1 - HINGE.off0)));
    if (k > 0 && Math.abs(a) > 1e-3) spinBone(M, iu, a * k, jointOf(s, 'E'));
    // what's left of the forearm's turn about its own line, from where its upper arm alone would have it
    const q = quatOf(mulM(invRigid(unscaled(M[iu])), unscaled(M[ifa])));
    let t = 2 * Math.atan2(q[1], q[3]);
    if (t > Math.PI) t -= 2 * Math.PI; else if (t < -Math.PI) t += 2 * Math.PI;
    if (Math.abs(t) < 1e-3) continue;
    spinBone(M, ifa, -t, jointOf(s, 'E'));
    tw[L] += s * t;
  }
  return M;
}
// a bone's turn without the stretch a person's own proportions put on it
function unscaled(m) { const o = Array.from(m); for (const c of [0, 4, 8]) { const l = Math.hypot(m[c], m[c + 1], m[c + 2]) || 1; o[c] /= l; o[c + 1] /= l; o[c + 2] /= l; } return o; }
// THE WRIST'S REACH. However the clip keyed it and whatever the reach and the grips did to it after, a hand ends within
// what a wrist can do: bent toward the palm up to WRIST.flex, back up to WRIST.ext, toward the thumb WRIST.radial and
// toward the little finger WRIST.ulnar, the two together inside the ellipse they make (a wrist bent hard back can
// barely go sideways). Measured from the forearm, as the way the fingers point; the turn about the forearm's own line
// is the forearm's (twistHand) and is left alone. Past it, the hand is brought back to the edge, about the wrist.
// Before, a clip or a reach could fold the hand back flat onto the forearm.
// (a real wrist's full range: about 80, 70, 25 and 40 degrees)
export const WRIST = Object.freeze({ flex: 1.4, ext: 1.22, radial: 0.44, ulnar: 0.7 });
// how far a wrist is bent as a share of its reach (1 at the edge): its bend toward the palm, toward the thumb, and that
function wristBend(M, s, L) {
  const f = M[BN['farm' + L]], h = M[BN['hand' + L]];
  const fx = unit([f[0], f[1], f[2]]), fy = unit([f[4], f[5], f[6]]), fz = unit([f[8], f[9], f[10]]);
  const D1 = mul(unit([h[4], h[5], h[6]]), -1), lx = dot(fx, D1), ly = dot(fy, D1), lz = dot(fz, D1);
  // bent toward the palm (it faces the body's middle: -x on the left) positive, toward the thumb (+z) positive
  const fl = Math.atan2(-s * lx, -ly), dv = Math.atan2(lz, Math.hypot(lx, ly));
  const kf = fl / (fl >= 0 ? WRIST.flex : WRIST.ext), kd = dv / (dv >= 0 ? WRIST.radial : WRIST.ulnar);
  return { fl, dv, D1, fx, fy, fz, e: Math.hypot(kf, kd) };
}
export function limitWrist(M, s, L) {
  const f = M[BN['farm' + L]];
  const { fl, dv, D1, fx, fy, fz, e } = wristBend(M, s, L);
  // (globalThis.__wristLog, an array, collects how far past each wrist was: scripts/shapes/hands.mjs reads it)
  if (globalThis.__wristLog && e > 1) globalThis.__wristLog.push({ L, fl, dv, e });
  if (e <= 1) return false;
  const fl2 = fl / e, dv2 = dv / e, c = Math.cos(dv2);
  // the fingers' way at the edge, in the forearm's frame, then the body's
  const d2 = [-s * Math.sin(fl2) * c, -Math.cos(fl2) * c, Math.sin(dv2)], D2 = unit(add(add(mul(fx, d2[0]), mul(fy, d2[1])), mul(fz, d2[2])));
  const R = turnOnto(D1, D2);
  if (!R) return false;
  turnBones(M, [BN['hand' + L]], R, at(f, jointOf(s, 'W')));
  return true;
}
// Shoulder, elbow, wrist: the arm bent so the bind point `pt` on the hand lands on `goal` (both in the body's space
// after the pose), the hand kept as it's held. Twice over, since moving the wrist moves where `pt` is.
// `elbow`, if given, is the way the elbow should point instead (body space).
function reachTo(M, s, L, pt, goal, elbow = null, lim = 0) {
  const iu = BN['uarm' + L], ifa = BN['farm' + L], ih = BN['hand' + L];
  for (let it = 0; it < 2; it++) {
    const S = at(M[iu], jointOf(s, 'S')), E = at(M[ifa], jointOf(s, 'E')), W = at(M[ih], jointOf(s, 'W')), P = at(M[ih], pt);
    const wantW = add(goal, sub(W, P)), a = len(sub(E, S)), b = len(sub(W, E));
    let D = sub(wantW, S), d = len(D);
    if (d < 1e-5) return;
    D = mul(D, 1 / d);
    d = Math.min((a + b) * 0.999, Math.max(Math.abs(a - b) + 1e-3, d));
    // the elbow stays on the side of the shoulder-to-wrist line the clip put it
    let pole = elbow || sub(E, S);
    pole = sub(pole, mul(D, dot(pole, D)));
    if (elbow) {
      // a way asked for that lies near the line from shoulder to wrist says little about which side: as it nears the
      // line it gives way to the natural one, smoothly, where it was flung round to whichever side was a hair off it
      const k = len(pole) / (len(elbow) || 1);
      if (k < 0.4) pole = add(mul(unit(pole.some((v) => v) ? pole : [0, -1, 0]), k), mul(naturalElbow(M, s, D), 0.4 - k));
    }
    pole = len(pole) < 1e-4 ? [s * 0.4, -0.6, -0.3] : pole;
    pole = unit(sub(pole, mul(D, dot(pole, D))));
    if (lim > 0) pole = elbowWithin(M, s, D, pole, lim);
    const ca = Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d))), sa = Math.sqrt(1 - ca * ca);
    const E2 = add(S, add(mul(D, a * ca), mul(pole, a * sa)));
    turnBones(M, [iu, ifa, ih], turnOnto(unit(sub(E, S)), unit(sub(E2, S))), S);
    const W1 = at(M[ih], jointOf(s, 'W')), W2 = add(S, mul(D, d));
    turnBones(M, [ifa, ih], turnOnto(unit(sub(W1, E2)), unit(sub(W2, E2))), E2);
  }
}
// aiming: how far the elbow may stand off its natural way, and how much of the nose's turn the wrist takes per pass
const AIM_ELBOW = 0.45, AIM_WRIST = 0.35;
// Where an elbow naturally points for a shoulder-to-wrist line D: out to its own side, down and a little back, in
// the chest's own frame (so a dancer turned round her pole, leant back or hung upside down keeps it), square to D.
// A hand overhead has the elbow out to the side; a hand in front, out and down; a hand across her, down.
function naturalElbow(M, s, D) {
  const C = M[BN.chest], X = unit([C[0], C[1], C[2]]), Y = unit([C[4], C[5], C[6]]), Z = unit([C[8], C[9], C[10]]);
  const n = add(add(mul(X, s * 0.8), mul(Y, -0.55)), mul(Z, -0.25));
  const p = sub(n, mul(D, dot(n, D)));
  // (D along the natural way itself: any way round is natural, so out to the side)
  return len(p) < 1e-3 ? unit(sub(mul(X, s), mul(D, dot(mul(X, s), D)))) : unit(p);
}
// `pole` (unit, square to D) turned toward the natural way till it's no more than `lim` radians off it
function elbowWithin(M, s, D, pole, lim) {
  const n = naturalElbow(M, s, D), c = Math.max(-1, Math.min(1, dot(pole, n))), a = Math.acos(c);
  if (a <= lim) return pole;
  // the way from n toward pole in their plane (square to D); straight opposite, round by her back
  let q = sub(pole, mul(n, c));
  if (len(q) < 1e-4) q = cross(D, n);
  q = unit(q);
  return unit(add(mul(n, Math.cos(lim)), mul(q, Math.sin(lim))));
}
// how far (radians) the elbow is off where it naturally points, as the arm stands in M
function elbowOff(M, s, L) {
  const S = at(M[BN['uarm' + L]], jointOf(s, 'S')), E = at(M[BN['farm' + L]], jointOf(s, 'E')), W = at(M[BN['hand' + L]], jointOf(s, 'W'));
  const D = unit(sub(W, S)), e = sub(sub(E, S), mul(D, dot(sub(E, S), D)));
  if (len(e) < 0.02) return 0;
  return Math.acos(Math.max(-1, Math.min(1, dot(unit(e), naturalElbow(M, s, D)))));
}
// The arms kept out of the bust. Each breast is a half-ellipsoid on the front of the chest, in the chest bone's bind
// space: centred under its apex (figure.js bustApex), as wide as a breast that size and standing off the chest by the
// relief (bustOf). Points down the upper arm and the forearm are tested against both, the half-axes grown by the
// arm's own thickness, and where one is inside, that segment is turned about its joint (shoulder, then elbow) just
// far enough to bring it out. The back half doesn't count: an arm hanging at the side is beside the ribs, not in them.
// A few passes, since clearing the upper arm moves the forearm; each turn is capped so a bad pose can't fling an arm.
const ARM_R = { u: 0.045, f: 0.038 }, CHEST_Z = 0.1, CLEAR_MAX = 0.35;
function bustShape(key) {
  const d = bustOf(key.bust), [ax, ay] = bustApex(key.bust, key.weight ?? null, fittedBody(key)), w = 0.052 + 0.24 * d;
  return { ax, ay, w, h: w * 1.05, d };
}
// a body-space point into the chest's bind space (the bone's matrix is rigid)
const toLocal = (m, P) => { const v = [P[0] - m[12], P[1] - m[13], P[2] - m[14]]; return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]]; };
// `keep` says which hands are at something (a mouth, a phone, a plate, the other hand): those stay put, and the elbow
// goes out instead.
function clearBust(M, key, keep = {}) {
  const B = bustShape(key);
  for (const [L, s] of [['L', 1], ['R', -1]]) {
    const iu = BN['uarm' + L], ifa = BN['farm' + L], ih = BN['hand' + L], W0 = keep[L] ? at(M[ih], jointOf(s, 'W')) : null;
    for (let it = 0; it < 3; it++) {
      let moved = false;
      for (const [seg, bones, a0, a1] of [['u', [iu, ifa, ih], 'S', 'E'], ['f', [ifa, ih], 'E', 'W']]) {
        const C = M[BN.chest], r = ARM_R[seg], P0 = at(M[bones[0]], jointOf(s, a0)), P1 = at(M[seg === 'u' ? ifa : ih], jointOf(s, a1));
        // toLocal is affine, so the samples between the two ends lie between their depths: with both ends behind the
        // bust's front plane every sample would be passed over, and the segment is (an arm at the side, most poses)
        if (toLocal(C, P0)[2] < CHEST_Z - 0.02 && toLocal(C, P1)[2] < CHEST_Z - 0.02) continue;
        let worst = null;
        for (let k = 0; k <= 6; k++) {
          const P = lerp3(P0, P1, 0.35 + 0.65 * (k / 6)), q = toLocal(C, P);
          if (q[2] < CHEST_Z - 0.02) continue;
          for (const x of [1, -1]) {
            const ex = B.w + r, ey = B.h + r, ez = B.d + r, u = (q[0] - x * B.ax) / ex, v = (q[1] - B.ay) / ey, z = (q[2] - CHEST_Z) / ez, n = Math.hypot(u, v, z);
            if (n >= 1) continue;
            // how far in, and the way out (the ellipsoid's normal there), back in body space
            const g = n > 1e-4 ? [u / ex, v / ey, z / ez] : [0, 0, 1], gl = Math.hypot(...g), pen = (1 - n) * Math.min(ex, ey, ez);
            if (pen > 0.002 && (!worst || pen > worst.pen)) worst = { P, pen, out: unit(dirOf(C, g.map((c) => c / gl))) };
          }
        }
        if (!worst) continue;
        const to = add(worst.P, mul(worst.out, worst.pen + 0.003)), a = unit(sub(worst.P, P0)), b = unit(sub(to, P0));
        const ang = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))), ax = cross(a, b), al = len(ax);
        if (al < 1e-7) continue;
        turnBones(M, bones, axisTurn(mul(ax, 1 / al), Math.min(ang, CLEAR_MAX)), P0);
        moved = true;
      }
      if (!moved) break;
      // a hand that was at something goes back to it, the arm bent round with its elbow on the side it's been pushed to
      if (W0) { const R0 = Float32Array.from(M[ih]); reachTo(M, s, L, jointOf(s, 'W'), W0); M[ih] = keepTurn(R0, at(M[ih], jointOf(s, 'W')), jointOf(s, 'W')); }
    }
  }
}
// the hand's bone given back the turn it had (reachTo carries it round with the forearm), its wrist at W
const keepTurn = (r, W, w) => { const o = Float32Array.from(r), p = at(r, w); for (let i = 0; i < 3; i++) o[12 + i] += W[i] - p[i]; return o; };
// The hand put where `D` says (a 4×4, its bind space into the body's), `w` of the way from where the clip has it:
// the arm reaches for the wrist and the hand is turned to D at it. Gives how much more the hand's turned about the
// forearm than before, for the shader's forearm.
function placeHand(M, s, L, D, w = 1, elbow = null, lim = 0) {
  const ih = BN['hand' + L], C = M[ih], before = twistOf(M, L);
  if (w <= 0) return 0;
  const qc = quatOf(C), qd = quatOf(D), q = slerp(qc, qd, Math.min(1, w)), R = rotOf(q), W = jointOf(s, 'W');
  const goalW = lerp3(at(C, W), at(D, W), Math.min(1, w));
  reachTo(M, s, L, W, goalW, elbow, lim);
  // the hand's turn set outright about the wrist the arm reached
  const Wr = at(M[ih], W), m = new Float32Array(16);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] = R[c * 3 + r];
  const RW = [0, 1, 2].map((r) => m[r] * W[0] + m[4 + r] * W[1] + m[8 + r] * W[2]);
  m[12] = Wr[0] - RW[0]; m[13] = Wr[1] - RW[1]; m[14] = Wr[2] - RW[2]; m[15] = 1;
  M[ih] = m;
  return twistOf(M, L) - before;
}
// The hand matrix that puts a grip's thing at the frame G (body space)
// a palm laid flat at `o`, facing `d` (down on a table), its fingers along `f`. A flat grip's frame runs across the palm tipped FLAT_TIP
// toward the wrist (figure-grips.js flatIn: [0, 0.24, 1]), which turns the fingers that much off the frame's own
// forward, so the way asked for is turned back by it first.
const FLAT_TIP = Math.atan(0.24);
const DOWN = [0, -1, 0];
const palmFrame = (o, f, d, s) => {
  const Z = unit(turnVec(axisTurn(mul(d, -1), s * FLAT_TIP), unit(sub(f, mul(d, dot(f, d))))));
  return frame(o, mul(cross(d, Z), s), d);   // (a right hand is the left mirrored: its frame runs the other way across)
};
// where the wrist comes with the middle of the palm at `o`, the fingers along `f` and the palm facing `d`
export const palmWrist = (s, o, f, d, k = 1) => at(handFor(gripOf('pad', s, k), palmFrame(o, f, d, s)), jointOf(s, 'W'));
const handFor = (grip, G) => mulM(frameMat(G), invRigid(frameMat(grip.frame)));
// Where the goals are, in bind space, on the bone that carries each
const GOALS = {
  mouth: [BN.head, [0, 1.574, 0.104]],
  mouthL: [BN.head, [0.032, 1.574, 0.1]],
  mouthR: [BN.head, [-0.032, 1.574, 0.1]],
  nose: [BN.head, [0, 1.597, 0.118]],
  crookL: [BN.farmL, [0.178, 1.075, 0.042]],
  crookR: [BN.farmR, [-0.178, 1.075, 0.042]],
  // a high five: the meeting point over the hand's own shoulder a little above the head, half the 0.6 m that
  // plugins/roomstage npc-life.js stands the pair apart, less half a palm, so the two palms touch and don't cross.
  // No bone carries it (null): it's in the body's own frame, the one both bodies are stood in, so a stance's hip
  // shift or a lean into the slap doesn't move it off the other person's.
  fiveR: [null, [-0.22, 1.82, 0.288]],
  fiveL: [null, [0.22, 1.82, 0.288]],
  // HER OWN BODY, where a dancer's hands go on it (actor3d.js hipCircle, backArch, lookBack, hairWhip, dropLow,
  // bodyRoll): on the close-up figure's own skin, measured on a woman of middling weight, the palm on it. A heavier
  // body's is a centimetre out at most, which the palm's own give takes.
  hipL: [BN.pelvis, [0.212, 0.975, 0.0]], hipR: [BN.pelvis, [-0.212, 0.975, 0.0]],
  seatL: [BN.pelvis, [0.09, 0.925, -0.15]], seatR: [BN.pelvis, [-0.09, 0.925, -0.15]],
  thighL: [BN.thighL, [0.083, 0.712, 0.083]], thighR: [BN.thighR, [-0.083, 0.712, 0.083]],
  kneeL: [BN.thighL, [0.088, 0.505, 0.055]], kneeR: [BN.thighR, [-0.088, 0.505, 0.055]],
  // the back of the head over the hair, either side of the middle, where fingers laced behind it lie
  headBackL: [BN.head, [0.035, 1.63, -0.12]], headBackR: [BN.head, [-0.035, 1.63, -0.12]],
  // a fist bump: the middle of the fist at chest height, short of the middle by half a fist so the knuckles meet
  bumpR: [null, [-0.14, 1.22, 0.255]],
  bumpL: [null, [0.14, 1.22, 0.255]],
};
// ── A crate lifted onto a stack ──────────────────────────────────────────────────────────────────────────────────
// The crate's middle through the lift, in the body's own frame (metres; +x the left hand, +z in front), by the clip's
// phase: on the floor in front of the toes, gripped, broken off the floor slowly (it's heavy), driven up by the legs
// to the chest, hitched once for a better grip, pushed up and out over the lip of the stack and set down on it.
// `k` is how much of its weight is in the hands. gl/room-people.js carries it into the room and gl/room-held.js draws it.
export const CRATE = Object.freeze({ w: 0.56, d: 0.38, h: 0.32 });
const CRATE_KEYS = [
  [0.00, 0.06, 0.16, 0.36], [0.30, 0.06, 0.16, 0.36], [0.37, 0.06, 0.24, 0.35], [0.50, 0.05, 0.96, 0.27],
  [0.535, 0.05, 0.91, 0.27], [0.575, 0.05, 0.99, 0.28], [0.70, 0.07, 1.115, 0.70], [0.745, 0.08, 1.045, 0.80], [1, 0.08, 1.045, 0.80],
];
export function crateAt(p, stature = 1) {
  p = Math.max(0, Math.min(1, p));
  let i = 0;
  while (i < CRATE_KEYS.length - 2 && p > CRATE_KEYS[i + 1][0]) i++;
  const a = CRATE_KEYS[i], b = CRATE_KEYS[i + 1], u = ease((p - a[0]) / Math.max(1e-6, b[0] - a[0]));
  // (the room's numbers are true metres: a taller body's frame is scaled up after, so its crate comes back down to them)
  const c = [1, 2, 3].map((j) => (a[j] + (b[j] - a[j]) * u) / stature);
  // tipped back toward the chest while it's carried, level when it's put down
  const tilt = 0.12 * (smoothK(p, 0.36, 0.48) - smoothK(p, 0.6, 0.7));
  const k = smoothK(p, 0.2, 0.3) - smoothK(p, 0.76, 0.82);
  return { c, tilt, k, placed: p >= 0.745 };
}
const smoothK = (p, a, b) => ease((p - a) / (b - a));
// The hands onto it: each flat palm on its side, toward the near edge, a little below the middle; after it's set down
// they come off it and, a moment later, go round to the small of the back for the stretch.
function crateArms(M, out, keyOf, phase, stature) {
  const C = crateAt(phase, stature), back = smoothK(phase, 0.84, 0.92);
  for (const [L, s] of [['L', 1], ['R', -1]]) {
    const k = keyOf(s), pt = handPoint(s, PALM, k), from = at(M[BN['hand' + L]], pt);
    const on = [C.c[0] + s * (CRATE.w / 2 + 0.012), C.c[1] - 0.03, C.c[2] - 0.1];
    // the small of the back, the palms flat on it either side of the spine
    const lumbar = at(M[BN.pelvis], [s * 0.13, 1.02, -0.11]);
    const w = C.k, to = from.slice();
    for (let j = 0; j < 3; j++) to[j] = from[j] + (on[j] - from[j]) * w + (lumbar[j] - from[j]) * back * (1 - w);
    if (w > 0 || back > 0) reachTo(M, s, L, pt, to);
  }
  out.crate = { c: C.c, tilt: C.tilt, k: C.k, placed: C.placed };
}
// between the eyes, and each ear's hole
const EYES = [0, 1.62, 0.09], EAR = (s) => [s * 0.078, 1.6, 0.0];
// the middle of the palm's face, in the hand's frame
const PALM = [0.035, 0.07, 0.005];
// Turn the hand at the wrist, `k` of the way, so what it holds points from where it's held to the goal. Something
// drunk from (`pour`) comes in from above instead, its base tipped up that far over the line into the face, in the
// head's own frame, so a head thrown back takes the bottle with it.
function aimHand(M, s, L, fr, goal, k, pour = 0) {
  const m = M[BN['hand' + L]], c = at(m, fr.c), cur = unit(sub(at(m, fr.tip), c)), hd = M[BN.head];
  const want = pour ? unit(add(mul(unit([hd[8], hd[9], hd[10]]), -1), mul(unit([hd[4], hd[5], hd[6]]), -pour))) : unit(sub(goal, c));
  const ax = cross(cur, want), sn = len(ax);
  if (sn < 1e-6) return;
  turnBones(M, [BN['hand' + L]], axisTurn(mul(ax, 1 / sn), Math.atan2(sn, dot(cur, want)) * k), at(m, jointOf(s, 'W')));
}
// the point on a hand that has to arrive
function pointOf(spec, s, k, shape, kind) {
  if (spec.at === 'pinch') return pinchOf(s, shape, k);
  if (spec.at === 'palm') return handPoint(s, PALM, k);
  if (spec.at === 'knuckle') return handPoint(s, [-0.02, 0.085, 0], k);
  const f = kind && heldFrame(kind, s, k, shape);
  return f ? f.tip : handPoint(s, [0.03, 0.07, 0], k);
}
const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
// a number in 0..1 from somebody's id and a salt, the same every frame
function hashOf(id, salt) {
  let h = 2166136261 ^ salt;
  for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// a frame from its origin and two ways, squared up
function frame(o, X, Y) {
  const x = unit(X), y = unit(sub(Y, mul(x, dot(Y, x))));
  return { o, X: x, Y: y, Z: cross(x, y) };
}
// the body's own ways, and the head's
const UP = [0, 1, 0], FWD = [0, 0, 1];
const headWays = (M) => { const h = M[BN.head]; return { up: unit([h[4], h[5], h[6]]), fwd: unit([h[8], h[9], h[10]]), side: unit([h[0], h[1], h[2]]) }; };

// ── The phone ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Looked at: a third of a metre along the line of the eyes, which look a little further down than the face points,
// its screen square to them and its top up the face. Held to the ear: its screen on the cheek, its top past the ear.
// The right hand round it; the left's index on the glass (`look`), or the right thumb going (`thumb`). What the
// thumb or the finger does comes off the person's id and the clock: a run of scrolls up the screen, a few taps, and
// a rest, over and over.
const LOOK_LOW = -0.66;
function phoneFrame(M, how) {
  const { up, fwd, side } = headWays(M), eye = at(M[BN.head], EYES);
  if (how === 'ear') {
    const ear = at(M[BN.head], EAR(-1));
    // the screen against the right cheek, its top (the speaker) at the ear and its foot by the corner of the mouth,
    // which puts the wrist under and behind it and the elbow down by the side
    const top = unit(add(mul(up, 0.45), mul(fwd, -0.9)));
    return frame(add(add(ear, mul(side, -0.024)), mul(top, -0.058)), top, side);
  }
  let gaze = unit(add(fwd, mul(up, -0.38)));
  // a glance up the room leaves the phone where it was: however high the face goes, it's held no higher than this off
  // an upright chest (lying down it's over the face, wherever that points)
  const c = M[BN.chest], cu = unit([c[4], c[5], c[6]]), rise = dot(gaze, cu);
  if (cu[1] > 0.5 && rise > LOOK_LOW) { const flat = unit(sub(gaze, mul(cu, rise))); gaze = add(mul(flat, Math.sqrt(1 - LOOK_LOW * LOOK_LOW)), mul(cu, LOOK_LOW)); }
  return frame(add(eye, mul(gaze, 0.31)), unit(sub(up, mul(gaze, dot(up, gaze)))), mul(gaze, -1));
}
// what a finger or thumb is doing on the glass at time t: where on it (u up the screen, v across, -1..1) and how
// far off it (m)
function screenTouch(t, seed) {
  const cyc = 7 + 5 * hashOf(seed, 3), p = ((t + hashOf(seed, 5) * 40) % cyc) / cyc;
  // scrolling for the first half: a swipe up, the finger lifted, back down, again
  if (p < 0.5) {
    const sw = (p / 0.5) * 5, q = sw % 1;
    const u = q < 0.55 ? -0.45 + 0.9 * ease(q / 0.55) : 0.45 - 0.9 * ease((q - 0.55) / 0.45);
    return { u, v: 0.1, h: q < 0.55 ? 0 : 0.012 * Math.sin(((q - 0.55) / 0.45) * Math.PI) + 0.002 };
  }
  // then a few taps here and there, and a rest with the finger off the glass
  if (p < 0.78) {
    const n = Math.floor(((p - 0.5) / 0.28) * 4), q = (((p - 0.5) / 0.28) * 4) % 1;
    return { u: 0.6 * (hashOf(seed, 20 + n) * 2 - 1), v: 0.6 * (hashOf(seed, 40 + n) * 2 - 1), h: q < 0.3 ? 0 : 0.014 * Math.sin(((q - 0.3) / 0.7) * Math.PI) + 0.001 };
  }
  return { u: -0.3, v: 0.2, h: 0.018 };
}
// The right thumb's pose with its pad at (u, v) on the glass (as screenTouch has them) and h off it. The phone
// doesn't move in the hand, so a pose depends on those alone: each is solved once on a grid (a tenth of the screen
// across, 4 mm off it) and kept, and a point between is the eight round it mixed. A solve is about half a
// millisecond; mixing kept ones is nothing, where solving every frame was most of a millisecond a person.
const THUMB_GRID = new Map(), GRID_UV = 0.1, GRID_H = 0.004;
function thumbOnGlass(g, u, v, h) {
  const solve = (i, j, l) => {
    const key = g.side + ':' + g.k + ':' + i + ':' + j + ':' + l;
    let P = THUMB_GRID.get(key);
    if (!P) {
      if (THUMB_GRID.size > 6000) THUMB_GRID.clear();
      P = thumbOnto(g.pose, g.side, g.k, fromLocal(g.frame, [i * GRID_UV * PHONE_SIZE.H * 0.42, PHONE_SIZE.T / 2 + l * GRID_H + thumbPad, j * GRID_UV * PHONE_SIZE.W * 0.4]), g.dist);
      THUMB_GRID.set(key, P);
    }
    return P;
  };
  const cell = (x, st) => { const f = x / st, i = Math.floor(f); return [i, f - i]; };
  const [iu, fu] = cell(u, GRID_UV), [iv, fv] = cell(v, GRID_UV), [ih, fh] = cell(Math.max(0, h), GRID_H), out = new Float32Array(g.pose.length);
  for (let c = 0; c < 8; c++) {
    const a = c & 1, b = (c >> 1) & 1, d = (c >> 2) & 1, w = (a ? fu : 1 - fu) * (b ? fv : 1 - fv) * (d ? fh : 1 - fh);
    if (w < 1e-4) continue;
    const P = solve(iu + a, iv + b, ih + d);
    for (let i = 0; i < out.length; i++) out[i] += P[i] * w;
  }
  return out;
}
// ── Out of the pocket and back ──
// A phone isn't there one frame and gone the next. When a clip wants one the hand goes to the hip pocket, comes out
// with it and takes it up to where it's looked at, the screen lighting on the way; when the clip's done with it, the
// same the other way, over whatever they do next. `q` is how far along that is: 0 nothing, 1 the phone in use.
const DRAW_S = 1.35, STOW_S = 1.15;
// along q: the hand's at the pocket by IN, the phone's in it from GOT, and it starts up at OUT
const Q_IN = 0.36, Q_GOT = 0.42, Q_OUT = 0.46;
const draws = new Map();
// Where somebody's phone is at time `t`: { q, side, how }, or null when it's put away. `clip` and `phase` are what's
// playing, `props` what their own mesh has in each hand, and `busy` says the hands are wanted for something else now.
// Everybody drawn is kept, so the first phone out comes from the pocket too; somebody first seen already on theirs
// has it out.
export function phoneDraw(id, clip, phase, t, { busy = false, props = {} } = {}) {
  const spec = clipHands(clip), p = ((phase % 1) + 1) % 1, side = spec?.side || 'R';
  const want = !!spec?.phone && !busy && (!spec.win || (p >= spec.win[0] && p < spec.win[1] && !props[side]));
  let e = draws.get(id);
  if (!e || t < e.t || t - e.t > 1) {
    if (!e && draws.size > 512) for (const [k, v] of draws) if (t - v.t > 10 || t < v.t) draws.delete(k);
    draws.set(id, e = { q: want ? 1 : 0, side, how: spec?.phone || null, t });
  }
  const dt = t - e.t;
  e.t = t;
  // a clip with something else for the hands to do has them at once
  if (busy || (spec && !spec.phone) || weaponOfClip(clip)) e.q = 0;
  if (e.q === 0 && want) { e.side = side; e.how = spec.phone; }
  // (the other hand's phone goes away before this one's comes out)
  const go = want && e.side === side;
  if (go) e.how = spec.phone;
  const slow = e.how === 'ear' ? 1.25 : 1;   // (it's further up to the ear)
  e.q = go ? Math.min(1, e.q + dt / (DRAW_S * slow)) : Math.max(0, e.q - dt / (STOW_S * slow));
  // where the arm set out from, kept till it's at the pocket (phonePlan)
  if (e.q === 0 || e.q >= Q_IN) e.from = null;
  else if (go && !e.from && e.arms) e.from = armKept(e.arms, e.side);
  return e.q > 0 ? { q: e.q, side: e.side, how: e.how, from: e.from, away: !go, kept: e } : null;
}
// Each body's arms as last drawn (its finished bones), so a reach for the pocket sets out from where the hand was and
// not from where the phone's own clip is already lifting it
export function keepArms(id, M) {
  const e = draws.get(id);
  if (!e || e.q > 0) return;
  const a = (e.arms ||= new Float32Array(96));
  ARM_KEPT.forEach((b, i) => a.set(M[b], i * 16));
}
const ARM_KEPT = [BN.uarmL, BN.farmL, BN.handL, BN.uarmR, BN.farmR, BN.handR];
function armKept(a, L) {
  const s = L === 'L' ? 1 : -1, o = L === 'L' ? 0 : 48, m = (i) => a.slice(o + i * 16, o + i * 16 + 16);
  return { hand: m(2), elbow: sub(at(m(1), jointOf(s, 'E')), at(m(0), jointOf(s, 'S'))) };
}
// The hand matrix with the palm in the trouser pocket on side s: the hand as it hangs, carried by the thigh, so sat
// down the fingers lie along the lap. `deep` (m) is how far down it is.
function pocketHand(M, s, L, k, deep) {
  const palm = handPoint(s, PALM, k), to = [s * 0.172, 0.925 - deep, 0.05];
  return mulM(M[BN['thigh' + L]], Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, to[0] - palm[0], to[1] - palm[1], to[2] - palm[2], 1));
}
// which way the elbow is off the shoulder
const elbowDir = (M, s, L) => sub(at(M[BN['farm' + L]], jointOf(s, 'E')), at(M[BN['uarm' + L]], jointOf(s, 'S')));
function phonePlan(M, { q, side: L, how, from: set = null, away = false, kept = null }, out, { t, id, keyOf }) {
  const s = L === 'L' ? 1 : -1, g = gripOf('phone', s, keyOf(s));
  // going away it leaves from where it was held (against the chest), not after a head that's already looked up
  let G = phoneFrame(M, how === 'ear' ? 'ear' : 'look');
  if (away && kept?.held) { const m = mulM(M[BN.chest], kept.held), v = (i) => [m[i], m[i + 1], m[i + 2]]; G = { X: v(0), Y: v(4), Z: v(8), o: v(12) }; }
  else if (kept) kept.held = mulM(invRigid(M[BN.chest]), frameMat(G));
  const want = handFor(g, G);
  // on a call the arm's folded tight and the elbow hangs down, forward and out
  const elbow = how === 'ear' ? [s * 0.45, -0.7, 0.55] : null, own = out.shapes[L], other = L === 'L' ? 'R' : 'L';
  // how far the hand's gone to the pocket, up from it, and settled to using the thing
  const u1 = ease(q / Q_IN), u2 = ease((q - Q_OUT) / (1 - Q_OUT)), ready = ease((q - 0.85) / 0.15);
  if (q >= 1) out.tw[L] = placeHand(M, s, L, want, 1, elbow);
  else {
    const clipE = elbowDir(M, s, L), deep = 0.035 * (1 - Math.min(1, Math.abs(q - Q_GOT) / 0.1));
    out.tw[L] = set ? placeHand(M, s, L, set.hand, 1, set.elbow) : 0;
    // reaching in, the elbow goes back and out
    out.tw[L] += placeHand(M, s, L, pocketHand(M, s, L, keyOf(s), deep), u1, lerp3(set ? set.elbow : clipE, [s * 0.14, -0.2, -0.2], u1));
    if (u2 > 0) out.tw[L] += placeHand(M, s, L, want, u2, lerp3(elbowDir(M, s, L), elbow ? mul(elbow, 0.3) : clipE, u2));
    // (to the ear the arm folds right up: the wrist goes straight through the middle of it, or it's bent back past what
    // a wrist does and flips over as limitWrist has it)
    if (u2 > 0 && u2 < 1 && elbow) {
      // and it goes round in front of the chest, which is in the straight way from the hip to the ear
      const C = M[BN.chest], b = 4 * u2 * (1 - u2), W = jointOf(s, 'W');
      const clear = add(mul(unit([C[8], C[9], C[10]]), 0.2 * b), mul(unit([C[0], C[1], C[2]]), s * 0.09 * b));
      reachTo(M, s, L, W, add(at(M[BN['hand' + L]], W), clear), lerp3(elbowDir(M, s, L), [s * 0.25, -0.3, -0.05], b));
      out.tw[L] += placeHand(M, s, L, M[BN['farm' + L]], Math.min(1, 0.8 * 4 * u2 * (1 - u2)), elbowDir(M, s, L));
    }
  }
  const got = q > Q_GOT;
  if (got) {
    out.hold[L] = 'phone';
    out.hold.wake = ease((q - 0.72) / 0.16);
    // in the pocket it lies along the fingers, out of sight behind the hand, and it's turned up in them on the way out
    out.hold.turn = -s * (Math.PI / 2) * (1 - ease((q - Q_OUT - 0.04) / 0.26));
  }
  let pose = g.pose;
  const touch = screenTouch(t, id), hand = -s;   // (v runs toward the hand that holds it)
  const onGlass = (u, v, h) => fromLocal(G, [u * PHONE_SIZE.H * 0.42, PHONE_SIZE.T / 2 + h, v * PHONE_SIZE.W * 0.4]);
  const point = how === 'look' && hashOf(id, 9) >= 0.35;
  if (ready > 0) {
    // the thumb on the glass, over the half of it nearer the hand; or resting on the edge by the hand, off the glass
    // the other finger's using (on a call, the same)
    pose = how === 'ear' || point ? thumbOnGlass(g, -0.05, hand * 1.1, 0) : thumbOnGlass(g, -0.1 + touch.u * 0.55, hand * (0.1 + touch.v * 0.4), touch.h);
    if (ready < 1) pose = mixShape({ j: g.pose }, { j: pose }, ready).j;
  }
  if (point && ready > 0) {
    // the left index's tip onto the glass, pointing into it
    const kL = keyOf(1), tipL = bendPoint(fingerTipsOf(1, kL)[0], 1, 0, 0.999, 'point', kL), goal = onGlass(touch.u, touch.v, touch.h + 0.008);
    const iw = ready * (1 - 0.15 * Math.max(0, touch.h - 0.01) / 0.01);
    // the finger comes up to the glass from below and the left, tipped in to it, the hand under the phone
    const from = add(add(add(goal, mul(G.X, -0.07)), mul(G.Y, 0.03)), mul(G.Z, -0.03));
    aimFinger(M, 1, 'L', tipL, from, goal, iw);
    const now = at(M[BN.handL], tipL), to = ready < 1 ? lerp3(now, goal, ready) : goal;
    for (let i = 0; i < 2; i++) reachTo(M, 1, 'L', tipL, to);
  }
  if (how !== 'thumb' || s < 0) out.shapes[other] = mixShape(out.shapes[other] || 'relax', point ? 'point' : 'relax', ready);
  // open going in, and closed round it by the time it's out
  const round = ease((q - Q_GOT + 0.02) / 0.14);
  out.shapes[L] = round >= 1 ? { j: pose } : mixShape(mixShape(own || 'relax', 'flat', u1), { j: pose }, round);
  out.on[L] = u1;
}
// turn a hand at the wrist so the line from its wrist to `tip` (bind) points from `from` to `goal`
function aimFinger(M, s, L, tip, from, goal, k) {
  const m = M[BN['hand' + L]], W = at(m, jointOf(s, 'W')), cur = unit(sub(at(m, tip), W)), want = unit(sub(goal, from));
  const ax = cross(cur, want), sn = len(ax);
  if (sn < 1e-6) return;
  turnBones(M, [BN['hand' + L]], axisTurn(mul(ax, 1 / sn), Math.atan2(sn, dot(cur, want)) * k), W);
}

// ── A meal ────────────────────────────────────────────────────────────────────────────────────────────────────────
// How somebody eats (their id decides, once): with the fork in the left and the knife in the right throughout
// (`euro`), cutting that way and then the knife down and the fork over to the right to eat with (`zigzag`), or
// with a fork or spoon in the right alone (`fork`). Sat at a table the plate's on it (`meal.at`'s height, the
// server's); anywhere else it's on the flat of the left hand and it's a fork or spoon in the right whoever they are.
// When they take a bite follows the clip's own: how near it brings the right hand to the mouth.
export const eatStyleOf = (id) => { const h = hashOf(id, 77); return h < 0.4 ? 'euro' : h < 0.75 ? 'zigzag' : 'fork'; };
const PLATE_REACH = 0.36;
function mealPlan(M, out, { t, id, keyOf, meal, lift, bite, table }) {
  const serve = meal?.d ? dishOf(meal.d)?.serve : null, spoon = serve === 'bowl' || serve === 'tin';
  // the plate: off the left palm, or on the table in front of them
  let plate;
  if (table == null) {
    const gp = M[BN.handL];
    plate = { o: at(gp, handPoint(1, [PALM_A_PLATE, 0.07, 0.01], keyOf(1))), onHand: true };
  } else {
    const hip = at(M[BN.thighL], [0.095, 0.92, 0]), hipR = at(M[BN.thighR], [-0.095, 0.92, 0]), mid = lerp3(hip, hipR, 0.5);
    // the floor under them, from the soles as figurePeople finds it
    const floor = Math.min(at(M[BN.footL], [0.095, 0.02, 0.0])[1], at(M[BN.footR], [-0.095, 0.02, 0.0])[1], at(M[BN.toeL], [0.095, 0.0, 0.12])[1], at(M[BN.toeR], [-0.095, 0.0, 0.12])[1]);
    plate = { o: [mid[0], floor + table - (lift || 0), mid[2] + PLATE_REACH], onHand: false };
  }
  out.plate = plate;
  const mouth = at(M[BN.head], GOALS.mouth[1]);
  const style = plate.onHand ? 'fork' : eatStyleOf(id);
  // zigzag: cutting for the first part of a slow cycle, eating with the fork in the right for the rest
  const cyc = 26 + 10 * hashOf(id, 11), ph = ((t + hashOf(id, 12) * 60) % cyc) / cyc;
  const cutting = style === 'euro' || (style === 'zigzag' && ph < 0.3);
  const eatHand = style === 'euro' ? 'L' : 'R';
  // a sawing stroke: two a second, a couple of centimetres
  const saw = Math.sin(t * Math.PI * 4 + hashOf(id, 13) * 6) * 0.012;
  const toFood = (side, dx) => add(plate.o, [side * dx, plate.onHand ? 0.012 : 0.016, -0.01]);
  const placeTool = (L, kind, G, w = 1) => {
    const s = L === 'L' ? 1 : -1, g = gripOf(kind, s, keyOf(s));
    out.tw[L] = placeHand(M, s, L, handFor(g, G), w);
    out.shapes[L] = { j: g.pose };
    out.hold[L] = kind;
    out.on[L] = w;
  };
  // the tines (or the bowl of a spoon) at p: the handle up and back toward the hand's side, tipped down `pitch`
  // (from the hand's side in toward the plate's middle; the handle's top up, rolled out `roll`)
  const toolAt = (kind, p, side, pitch, roll = 0) => {
    const along = unit(add(add(mul(FWD, Math.cos(pitch)), mul(UP, -Math.sin(pitch))), [-side * 0.35, 0, 0]));
    const reach = (HELD[kind]?.len ?? 0.1) - 0.02;
    return frame(sub(p, mul(along, reach)), along, add(UP, [side * roll, 0, 0]));
  };
  // to the mouth: the business end in, level, from in front and below
  const toMouth = (kind, s) => {
    const along = unit(add(sub(mouth, add(mouth, [s * 0.05, -0.1, 0.22])), [0, 0, 0]));
    const reach = (HELD[kind]?.len ?? 0.1) - 0.03, up = kind === 'forkDown' ? mul(UP, -1) : UP;
    return frame(sub(mouth, mul(along, reach)), along, up);
  };
  const mixFrame = (A, B, k) => (k <= 0 ? A : k >= 1 ? B : frame(lerp3(A.o, B.o, k), lerp3(A.X, B.X, k), lerp3(A.Y, B.Y, k)));
  if (cutting) {
    // the fork pinning in the left, tines down; the knife in the right, sawing behind it
    const fG = toolAt('forkDown', toFood(1, 0.025), 1, 0.6), kG = toolAt('knife', add(toFood(-1, 0.0), [0, -0.004, saw]), -1, 0.42);
    const biting = style === 'euro' ? bite : 0;
    placeTool('L', 'forkDown', mixFrame(fG, toMouth('forkDown', 1), biting));
    // the knife rests while the fork's at the mouth
    placeTool('R', 'knife', biting > 0.05 ? toolAt('knife', toFood(-1, 0.03), -1, 0.4) : kG);
    return;
  }
  // a fork (or spoon) in the right, tines up: scooped off the plate, up to the mouth, back
  const kind = spoon ? 'spoon' : 'forkUp';
  const dip = toolAt(kind, toFood(-1, 0.01), -1, 0.5, 0.2);
  placeTool(eatHand, kind, mixFrame(dip, toMouth(kind, -1), bite));
  if (plate.onHand) { out.shapes.L = 'flat'; return; }
  // the other hand on the table beside the plate, or the knife put down on the plate's rim (zigzag)
  if (style === 'zigzag') out.knifeDown = true;
  // laid flat by the plate: the palm down a few millimetres off the top, the fingers forward and in
  const gl = gripOf('pad', 1, keyOf(1));
  out.tw.L = placeHand(M, 1, 'L', handFor(gl, frame(add(plate.o, [0.19, 0.004, -0.06]), [-1, 0, 0.35], mul(UP, -1))), 1);
  out.shapes.L = 'flat';
}
const PALM_A_PLATE = 0.035;

// ── The pole ──────────────────────────────────────────────────────────────────────────────────────────────────────
// The pole stands a quarter of a metre in front of the dancer (actor-pole.js POLE), 48 mm across. A hand the clip
// brings within 40 cm of it reaches the rest of the way at the height the clip put it, and closes round it: the hand
// turned so its pole grip (figure-grips.js GRIPS.pole, a power grip on a bar that size) lies along the real pole, the
// fingers wrapped round it and flattened onto it by the shader (uHold). Of the ways a hand can go round a pole (palm
// on any side of it, thumb up or down) it takes the one nearest how the clip turned it, so the wrist isn't wrung.
// One further off is left to the clip. `pole` is where the pole is in her frame (her height moves it; POLE_AT if not given).
//
// The height is the clip's, as far as her arm reaches: a hand the clip keyed high over her head grips the pole as high
// as her shoulder lets it, rather than the arm stretching out of the socket after it. Of the ways round, each is tried
// on a copy of the arm, and the one that leaves the wrist least bent is kept (a grip the wrist can't make is what
// limitWrist would then pull off the pole); between two near alike, the one nearer how the clip turned the hand.
const POLE_TRY = [0, -0.5, 0.5, -1, 1, -1.6, 1.6];   // turns about the pole tried, radians, from where the hand comes at it
// and where the elbow points (her frame, the left arm's; the right's mirrored): as the clip had it, out and down, out and up
// (an elbow on the pole kept within POLE_LIM of where it naturally points, naturalElbow: a hand on the pole is where the
// pole is, and turned round it the clip's own elbow can be anywhere; 2026-12-07, the elbow up in front of her face with
// the hand thrown back behind her head)
const POLE_LIM = 70 * Math.PI / 180;
// the limit by how much of the hand is on the pole (its whole hold, not a new way's fade in over an old one): all on,
// POLE_LIM; coming off, opening to the clip's own elbow, so it eases off and never snaps
const limOf = (w) => POLE_LIM + (Math.PI - POLE_LIM) * (1 - Math.min(1, Math.max(0, w))) ** 2;
// a way given in the chest's frame (x her left, y up, z her front) into the body's
const chestWay = (M, v) => { const C = M[BN.chest]; return [0, 1, 2].map((r) => C[r] * v[0] + C[4 + r] * v[1] + C[8 + r] * v[2]); };
const POLE_ELBOW = [null, [0.75, -0.55, -0.2], [0.85, 0.35, -0.3]];
// every way of holding it tried: [how much lower, turn about the pole, bar up or down, elbow]
const POLE_WAYS = [];
// (a negative one is further along the pole from her shoulder: a hand on the pole right in front of her, as she hangs
// over chest to it, folded the arm shut with the elbow in her ribs, where a dancer takes it further up)
for (const yk of [0, 0.07, 0.14, -0.12, -0.24]) for (const tw of POLE_TRY) for (const up of [1, -1]) for (const el of POLE_ELBOW) POLE_WAYS.push([yk, tw, up, el]);
// ⚠ NOT ALL OF THEM EVERY FRAME. Ninety tries a hand was 12 ms a dancer. A hand on the pole keeps the way it took last
// frame (by who she is, `id`), tries one other each frame in turn, and goes over to it only if it's clearly better
// (POLE_SWITCH), so a grip doesn't flicker between two near alike. With no `id` (the checks) all are tried.
const poleWays = new Map(), POLE_SWITCH = 0.15, POLE_BAD_E = 1.1, POLE_MISS = 0.004, POLE_MISS_HELD = 0.012;
// `own`: the clip is one of the pole's own (clipHands `pole`), whose hands are meant on it. Any other clip danced at
// the pole (a body roll, a hair whip) has its hands where it put them, on her own body or in the air, and a hand of
// one only takes hold of the pole when it comes up high and close to it.
// EASED (with an id and the time): a hand's hold was all or nothing frame to frame. A grip a millimetre past POLE_MISS
// let go at once, and a change of way swung the hand to the new one in a frame, so her hands snapped on and off the
// pole. Each hand's weight on it now eases to the frame's over GRIP_EASE seconds (letting go included, on the last way
// it held by), and a new way is faded in over the old one. A gap of more than GRIP_EASE_GAP starts it fresh.
// a change of way is faded over WAY_EASE (seconds), and a way is held at least POLE_DWELL before a better one is taken
const POLE_TAKE = 0.28, POLE_LET = 0.42;
const GRIP_EASE = 0.12, GRIP_EASE_GAP = 0.5, ELBOW_EASE = 0.18, WAY_EASE = 0.25, POLE_DWELL = 0.6, gripEase = new Map();
// the way the elbow points off the shoulder-to-wrist line, in the chest's frame (x her left, y up, z her front), or null
// with the arm near straight, where it points nowhere in particular
function elbowWay(M, s, L) {
  const S = at(M[BN['uarm' + L]], jointOf(s, 'S')), E = at(M[BN['farm' + L]], jointOf(s, 'E')), W = at(M[BN['hand' + L]], jointOf(s, 'W'));
  const D = unit(sub(W, S)), e = sub(sub(E, S), mul(D, dot(sub(E, S), D)));
  if (len(e) < 0.01) return null;
  const C = M[BN.chest], u = unit(e);
  return unit([0, 1, 2].map((r) => C[r * 4] * u[0] + C[r * 4 + 1] * u[1] + C[r * 4 + 2] * u[2]));
}
// a chest-frame way swung `k` of the way to another; two near opposite go round by the natural way (out, down, back), not
// through her
function swingWay(a, b, k, s) {
  if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < -0.3) b = unit(add(a, unit([s * 0.8, -0.55, -0.25])));
  return unit(add(mul(a, 1 - k), mul(b, k)));
}
function polePlan(M, out, keyOf, pole = POLE_AT, id = '', own = true, t = null) {
  for (const [L, s] of [['L', 1], ['R', -1]]) {
    const k = keyOf(s), g = gripOf('pole', s, k), C = M[BN['hand' + L]];
    // where the grip's bar is in the hand as the clip has it, and how far that is off the pole
    const P = at(C, g.frame.o), dx = P[0] - pole.x, dz = P[2] - pole.z, d = Math.hypot(dx, dz) || 1e-4;
    // (all the way on inside 12 cm, so a hand the clip has at the pole is on it, not most of the way there)
    const GE = id && Number.isFinite(t) ? easeOf(id + L, t) : null;
    // (in one of the pole's own clips, played, a hand holds it or doesn't: half on, it was placed half way between the
    // pole and the clip's hand in the air, a few centimetres off the pole for whole steps of a walk round it. It takes
    // hold inside POLE_TAKE and lets go past POLE_LET, and GRIP_EASE carries it between)
    const w0 = own && GE ? (d - pole.r < (GE.w > 0.5 ? POLE_LET : POLE_TAKE) ? 1 : 0)
      : own ? ease((0.4 - (d - pole.r)) / 0.28) : ease((0.18 - (d - pole.r)) / 0.12) * smooth01((P[1] - 1.3) / 0.15);
    // the hand let go (by the clip or by no way reaching): its weight eased down on the way it last held by
    const release = () => {
      if (!GE || !GE.D || GE.w < 0.02) { if (GE) { GE.w = 0; GE.D = null; } out.on[L] = 0; out.shapes[L] = 'relax'; return; }
      GE.w += (0 - GE.w) * GE.a;
      const el = GE.ed ? chestWay(M, GE.ed) : GE.el;
      placeHand(M, s, L, GE.D, GE.w, el, limOf(GE.w)); out.tw[L] = placeHand(M, s, L, GE.D, GE.w, el, limOf(GE.w));
      out.on[L] = GE.w; (out.poleOn ||= { L: 0, R: 0 })[L] = GE.w;
      out.shapes[L] = mixShape('relax', { j: g.pose }, Math.min(1, GE.w * 1.25));
      if (GE.w > 0.5) (out.poleHold ||= {})[L] = g.hold;
    };
    out.on[L] = w0;
    if (w0 <= 0) { release(); continue; }
    // as high as she reaches from her shoulder: the arm's two bones and the wrist to the bar, a little short of straight
    const S = at(M[BN['uarm' + L]], jointOf(s, 'S')), E = at(M[BN['farm' + L]], jointOf(s, 'E')), Wj = at(C, jointOf(s, 'W'));
    const R = (len(sub(E, S)) + len(sub(Wj, E)) + len(sub(P, Wj))) * 0.97, h = Math.hypot(S[0] - pole.x, S[2] - pole.z);
    const dy = Math.sqrt(Math.max(0, R * R - h * h));
    const y0 = Math.max(0.35, Math.min(2.25, S[1] + dy, Math.max(S[1] - dy, P[1])));
    const qc = quatOf(C);
    // the side of the pole the hand comes at it from: the way from the pole to halfway between the clip's hand and her
    // shoulder. (It was the hand's own, and a hand the clip brings near the pole's middle swung that round the pole
    // frame to frame, the hold with it: the wrist jumped 5 to 15 cm a frame through the walk and the spins.)
    const Q = lerp3(P, S, 0.5), ax0 = Math.atan2(pole.x - Q[0], pole.z - Q[2]);
    // one way of holding it, tried on a copy of the arm: { D (the hand), el (the elbow), score }
    // (a little nearer her shoulder's height is tried too, for when the bar's off to the side of the wrist and the arm
    // falls short of where the clip asked)
    const tryWay = ([yk, tw, up, el0]) => {
      const y = yk >= 0 ? y0 + Math.sign(S[1] - y0) * Math.min(Math.abs(S[1] - y0), yk) : y0 - (Math.sign(S[1] - y0) || 1) * yk, o = [pole.x, y, pole.z];
      const a = ax0 + tw, Y = [Math.sin(a), 0, Math.cos(a)];
      const D = handFor(g, frame(o, [0, up, 0], Y)), el = el0 && chestWay(M, [s * el0[0], el0[1], el0[2]]), T = M.slice();
      placeHand(T, s, L, D, 1, el, POLE_LIM); placeHand(T, s, L, D, 1, el, POLE_LIM);
      // the bar not reaching the pole costs most (a centimetre short is a hand in the air, or through it); then a wrist
      // past its reach; then how much it bends, how far the hand turned from the clip's, moving the elbow off the
      // clip's, and gripping lower than the clip asked
      const miss = len(sub(at(T[BN['hand' + L]], g.frame.o), o)), e = wristBend(T, s, L).e, eo = elbowOff(T, s, L), fold = armFold(T, s, L);
      return { D, el, ed: elbowWay(T, s, L), miss, e, score: miss * 120 + Math.max(0, e - 1) * 10 + e + 0.3 * (1 - Math.abs(dot4(qc, quatOf(D)))) + (el ? 0.08 : 0) + Math.abs(yk) * 2 + 0.6 * eo * eo + fold };
    };
    let best = null;
    const mine = id ? poleWays.get(id + L) : null, was = mine ? mine.i : -1;
    // the way kept, unless it's gone bad (the bar off the pole, POLE_MISS_HELD, or the wrist past its reach, POLE_BAD_E),
    // when they're all tried again that frame. A better way is taken only once the last has been held POLE_DWELL: two
    // near alike traded places every frame or two as she moved, and the hand never settled on either
    const cur = mine ? tryWay(POLE_WAYS[mine.i]) : null;
    if (cur && cur.miss <= POLE_MISS_HELD && cur.e <= POLE_BAD_E) {
      best = cur;
      const settled = !GE || !(t - (mine.since ?? -1e9) < POLE_DWELL);
      for (let n = 0; n < 3 && settled; n++) {
        const j = (mine.next = (mine.next + 1) % POLE_WAYS.length);
        if (j === mine.i) continue;
        const alt = tryWay(POLE_WAYS[j]);
        // (and only to one the hand can slide to on the pole: halfway between two holds near the arm's full reach the
        // wrist swings out of it, and the hand came a few centimetres off the pole through the fade)
        if (alt.score < best.score - POLE_SWITCH && (!GE || reachesBlend(M, s, L, g, cur.D, alt.D, bestElOf(cur)))) { mine.i = j; best = alt; }
      }
    } else {
      let bi = 0;
      POLE_WAYS.forEach((wy, i) => { const r = tryWay(wy); if (!best || r.score < best.score) { best = r; bi = i; } });
      if (id) {
        if (poleWays.size > 256) poleWays.clear();
        if (mine) mine.i = bi; else poleWays.set(id + L, { i: bi, next: bi });
      }
    }
    // a hand that can't get onto the pole by any way doesn't half-hold it in the air beside it
    // nor one whose wrist can't make the grip (limitWrist would only turn it back off the pole): in a clip that isn't the
    // pole's own not at all, in one of the pole's own a little past is let be
    // (a hand that's holding lets go only a little further off than it takes hold: at one threshold a hand at the edge
    // let go and took hold again frame about, by a new way each time)
    const holding = GE && GE.w > 0.5, missMax = holding ? POLE_MISS_HELD : POLE_MISS;
    if (best.miss > missMax || best.e > (own ? 1.15 : 1) + (holding ? 0.1 : 0)) { release(); continue; }
    let bestEl = best.el;
    const bestEd = best.ed;
    best = best.D;
    let w = w0;
    if (GE) GE.D = best;
    if (GE) {
      w = GE.w + (w0 - GE.w) * GE.a;
      // the elbow swung round to the new way's over ELBOW_EASE, in her chest's frame, and every placement this frame
      // (the old way fading out, the new one in, a hand letting go) bends the arm to that one way: a new hold, or the
      // clip's elbow crossing the line from shoulder to wrist, had the elbow flip across in a frame
      if (bestEd) GE.ed = GE.ed && GE.a < 1 ? swingWay(GE.ed, bestEd, 1 - (1 - GE.a) ** (GRIP_EASE / ELBOW_EASE), s) : bestEd;
      if (GE.ed) bestEl = chestWay(M, GE.ed);
      // a new way (the hold changed): the old one, solved again this frame so it goes round with her, held for what's
      // left of the fade and the new one laid over it. (It was the old hand's matrix kept from the frame it changed: a
      // dancer walking round the pole turns her hand on it every frame, so every frame looked like a new hold and the
      // fade began again from a hand left behind.) A change in the middle of a fade fades from whichever was more on.
      const now = mine ? poleWays.get(id + L) : null;
      if (now && was >= 0 && now.i !== was) {
        now.since = t;
        if (GE.fromI == null || GE.f >= 0.5) GE.fromI = was;
        GE.f = 0;
      }
      if (GE.fromI != null) {
        GE.f = Math.min(1, GE.f + (GE.a >= 1 ? 1 : -GRIP_EASE * Math.log(1 - GE.a) / WAY_EASE));
        const old = GE.f < 0.999 ? tryWay(POLE_WAYS[GE.fromI]) : null;
        // the hand slid from the old hold to the new along the pole and turned about it, its grip's bar blended and not
        // the arm (two arms mixed cut the corner off the pole: the hand left it by a few centimetres halfway). To the end
        // of the fade even if the old has slipped off: it's going, and cut short it was a pop
        if (old) best = blendGrip(g, old.D, best, smooth01(GE.f)); else GE.fromI = null;
      }
      GE.w = w; GE.el = bestEl;
    }
    // (twice: the reach is solved twice over inside, and the bar lands a centimetre short of the pole after one)
    placeHand(M, s, L, best, w, bestEl, limOf(w));
    out.tw[L] = placeHand(M, s, L, best, w, bestEl, limOf(w));
    (out.poleOn ||= { L: 0, R: 0 })[L] = w;
    out.shapes[L] = mixShape('relax', { j: g.pose }, Math.min(1, w * 1.25));
    out.poleHold = out.poleHold || {};
    if (w > 0.5) out.poleHold[L] = g.hold;
  }
}
// A DANCER'S ARMS DON'T POP. What polePlan does each frame is a choice among ways of holding the pole, a hand taking
// hold or letting go, the elbow put inside its limit: each eased, and still each a place the arm can jump to
// (pole-arms.mjs found the elbow 15 to 45 cm off in a frame in every pole clip). A spring on the whole arm smoothed
// that but lagged: a hand on the pole she's walking round was left 5 to 20 cm off it. So it's INERTIALIZED (after
// Bollo's talk on Gears of War's blending): the arm goes exactly where all of that puts it, the wrist, the hand's turn
// and the way the elbow points, in her chest's frame, save that what jumps in a frame past what its motion carried it
// to (more than ARM_JUMP) is taken into an offset kept on the arm and eased out to nothing by a critically damped
// spring (ARM_F), and what's shown chases that through a second one: eased out by the one alone, it set off from
// standing at full pull, a kink in the arm's speed you could see. So the arm on the pole sits on it, a change of hold swings across in a tenth of a second or so with
// the arm's own speed carried through it, and nothing pops.
const ARM_F = 4, ARM_GAP = 0.5, ARM_JUMP = [0.004, 0.02, 0.03, 0.02], armSprings = new Map();
// the three parts of the state: the wrist [0,3), the hand's turn [3,7), the elbow's way [7,10), and how open the
// elbow is [10], an angle, PI with the arm straight. The wrist's way out from the shoulder is told by that angle and not
// by the wrist: near straight a centimetre of reach is a hand's width of elbow, so an arm eased by its wrist snapped its
// elbow onto the line in a frame or two as it ran out of length (4.4 cm a frame, walking round the pole).
const ARM_PARTS = [[0, 3], [3, 7], [7, 10], [10, 11]], ARM_N = 11;
function armFollow(M, id, t) {
  const Ch = M[BN.chest], iC = invRigid(Ch);
  for (const [L, s] of [['L', 1], ['R', -1]]) {
    const ih = BN['hand' + L], Wj = jointOf(s, 'W'), Hl = mulM(iC, M[ih]), ed = elbowWay(M, s, L);
    let A = armSprings.get(id + L), q = quatOf(Hl);
    const dt = A ? t - A.t : 0, fresh = !A || !(dt > 0) || dt > ARM_GAP;
    // the same turn either sign: the one nearer the last, or the offset goes the long way round
    if (A && !fresh && q[0] * A.x[3] + q[1] * A.x[4] + q[2] * A.x[5] + q[3] * A.x[6] < 0) q = q.map((v) => -v);
    const Uw = M[BN['uarm' + L]], Fw = M[BN['farm' + L]], Je = jointOf(s, 'E'), Sl = at(iC, at(Uw, jointOf(s, 'S'))), wr = at(Hl, Wj);
    const up = len(sub(at(Uw, Je), at(Uw, jointOf(s, 'S')))), fo = len(sub(at(Fw, Wj), at(Fw, Je))), d2 = len(sub(wr, Sl)) ** 2;
    const open = Math.acos(Math.max(-1, Math.min(1, (up * up + fo * fo - d2) / (2 * up * fo))));
    const x = [...wr, ...q, ...(ed || (A ? A.x.slice(7, 10) : naturalLocal(s))), open];
    if (fresh) {
      if (!A) { if (armSprings.size > 256) armSprings.clear(); A = {}; armSprings.set(id + L, A); }
      Object.assign(A, { t, x, xv: x.map(() => 0), o: x.map(() => 0), ov: x.map(() => 0), o2: x.map(() => 0), ov2: x.map(() => 0) });
      continue;
    }
    // what this frame's target jumped past where its own motion was taking it goes into the offset, the rest is motion
    const xv = new Array(ARM_N);
    for (let pi = 0; pi < ARM_PARTS.length; pi++) {
      const [a, b] = ARM_PARTS[pi];
      let n = 0;
      for (let i = a; i < b; i++) n += (x[i] - (A.x[i] + A.xv[i] * dt)) ** 2;
      n = Math.sqrt(n);
      const k = n > ARM_JUMP[pi] ? 1 - ARM_JUMP[pi] / n : 0;
      for (let i = a; i < b; i++) {
        const d = (x[i] - (A.x[i] + A.xv[i] * dt)) * k;
        A.o[i] -= d; A.o2[i] -= d;
        xv[i] = (x[i] - d - A.x[i]) / dt;
      }
    }
    // the offset eased out, critically damped (exact for the step, so a slow frame can't ring it)
    const w = 2 * Math.PI * ARM_F, e = Math.exp(-w * dt);
    for (let i = 0; i < ARM_N; i++) {
      const o = A.o[i], v = A.ov[i], c = v + w * o;
      A.o[i] = (o + c * dt) * e; A.ov[i] = (v - w * c * dt) * e;
      // the second chases the first (the same step about where the first is now)
      const r = A.o2[i] - A.o[i], v2 = A.ov2[i] - A.ov[i], c2 = v2 + w * r;
      A.o2[i] = A.o[i] + (r + c2 * dt) * e; A.ov2[i] = A.ov[i] + (v2 - w * c2 * dt) * e;
    }
    A.x = x; A.xv = xv; A.t = t;
    if (!A.o2.some((v) => Math.abs(v) > 1e-4)) continue;
    const y = x.map((v, i) => v + A.o2[i]);
    // the wrist kept to its way from the shoulder, as far out as the elbow is open
    const wd = sub(y.slice(0, 3), Sl), far = len(wd) || 1, to = Math.sqrt(Math.max(1e-6, up * up + fo * fo - 2 * up * fo * Math.cos(Math.min(Math.PI, y[10]))));
    for (let i = 0; i < 3; i++) y[i] = Sl[i] + wd[i] * (to / far);

    // the arm put where that has it: the hand's turn and the wrist, the elbow to its way
    const R = rotOf(unit4(y.slice(3, 7))), m = new Float64Array(16);
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] = R[c * 3 + r];
    const RW = [0, 1, 2].map((r) => m[r] * Wj[0] + m[4 + r] * Wj[1] + m[8 + r] * Wj[2]);
    m[12] = y[0] - RW[0]; m[13] = y[1] - RW[1]; m[14] = y[2] - RW[2]; m[15] = 1;
    const D = mulM(Ch, m), el = chestWay(M, unit(y.slice(7, 10)));
    placeHand(M, s, L, D, 1, el); placeHand(M, s, L, D, 1, el);
  }
}
// what an arm's shape costs past what a body does comfortably: the elbow shut past ~115° (a fold to 150° is a hand
// on the own shoulder, nobody grips a pole like it) and the elbow in past her middle
function armFold(M, s, L) {
  const S = at(M[BN['uarm' + L]], jointOf(s, 'S')), E = at(M[BN['farm' + L]], jointOf(s, 'E')), W = at(M[BN['hand' + L]], jointOf(s, 'W'));
  const u = unit(sub(E, S)), v = unit(sub(W, E)), bend = Math.acos(Math.max(-1, Math.min(1, dot(u, v))));
  const C = M[BN.chest], x = s * ((E[0] - C[12]) * C[0] + (E[1] - C[13]) * C[1] + (E[2] - C[14]) * C[2]) / (Math.hypot(C[0], C[1], C[2]) || 1);
  return 4 * Math.max(0, bend - 2) ** 2 + 60 * Math.max(0, 0.06 - x) ** 2 * 100;
}
const naturalLocal = (s) => unit([s * 0.8, -0.55, -0.25]);
const unit4 = (q) => { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return q.map((v) => v / l); };
// whether a hand placed halfway between two holds has its bar on the pole
function reachesBlend(M, s, L, g, A, B, el) {
  const T = M.slice(), D = blendGrip(g, A, B, 0.5), o = at(D, g.frame.o);
  placeHand(T, s, L, D, 1, el, POLE_LIM); placeHand(T, s, L, D, 1, el, POLE_LIM);
  return len(sub(at(T[BN['hand' + L]], g.frame.o), o)) <= POLE_MISS_HELD;
}
const bestElOf = (w) => w.el;
// a hand frame k of the way between two that hold the same grip: the grip's own frame (its bar) slid and turned
function blendGrip(g, A, B, k) {
  const F = frameMat(g.frame), a = mulM(A, F), b = mulM(B, F);
  const q = slerp(quatOf(a), quatOf(b), k), R = rotOf(q), m = new Float64Array(16);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] = R[c * 3 + r];
  for (let r = 0; r < 3; r++) m[12 + r] = a[12 + r] + (b[12 + r] - a[12 + r]) * k;
  m[15] = 1;
  return mulM(m, invRigid(F));
}
// a hand's eased hold on the pole, by id and side; `a` is this frame's step toward the target (1 when fresh)
function easeOf(key, t) {
  let E = gripEase.get(key);
  const fresh = !E || !(t - E.t >= 0) || t - E.t > GRIP_EASE_GAP;
  if (!E) { if (gripEase.size > 256) gripEase.clear(); gripEase.set(key, (E = { t, w: 0, D: null, el: null, from: null, f: 1 })); }
  if (fresh) { E.w = 0; E.from = null; E.fromI = null; E.f = 1; E.ed = null; }
  E.a = fresh ? 1 : 1 - Math.exp(-(t - E.t) / GRIP_EASE);
  E.t = t;
  return E;
}
const smooth01 = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

// ── Small motions with nothing to place ───────────────────────────────────────────────────────────────────────────
// A thumb flicking through a wad (counting), and the thumb idling on whatever the hand's round
function thumbFlick(pose, t, seed) {
  const P = Float32Array.from(handPose(pose)), f = Math.max(0, Math.sin(t * Math.PI * 2 * 2.6 + hashOf(seed, 2) * 6));
  P[POSE_THUMB + 2] += 0.5 * f; P[POSE_THUMB + 3] += 0.4 * f; P[POSE_THUMB + 1] += 0.15 * f;
  return { j: P };
}

// ── A blow landing (fight-strike.js) ─────────────────────────────────────────────────────────────────────────────
// What lands, in the hand's frame: the front of a fist's first knuckles, a claw's fingertips, the palm's face
const KNUCKLES = [0.012, 0.095, 0], CLAW_TIPS = [0.025, 0.165, 0.005];
const STRIKE_SHAPE = { fist: 'fist', weapon: 'fist', palm: 'spread', claw: 'claw' };
// A blow's reach: for each blow on at the clip's phase, the hand that throws it (both, for a shove, a maul or a bat)
// solved shoulder, elbow, wrist so what lands arrives on the goal, `w` of the way from where the clip has it. Two hands
// on one body land a hand's breadth either side of the goal; two on a weapon's handle, one above the other. A blade or
// a club in the hand lands its head (weaponBlow); a gun's barrel is laid on the goal (aimGun, gunHand). A miss goes past
// the goal and across.
function strikeArms(M, st, { shapes, reached, on, keyOf, hold = {} }) {
  const S = strikeOf(st.clip);
  if (S.gun) {
    // (each shot's kick lets the aim go a little, so the clip's own throw of the hands shows, and flashes the muzzle)
    const rc = recoilAt(st.clip, st.ph), gw = gunWeight(st.ph) * 0.9 * (1 - 0.55 * rc);
    aimGun(M, st.goal, gw);
    if (WEAPONS[hold.R]?.gun) { gunHand(M, hold.R, st.goal, gw, keyOf(-1)); if (rc > 0.45) hold.flash = rc; }
    return;
  }
  // a blade or a club drawn in the right hand (not a gun, which hits with what's in the fist): its head is what lands
  const wk = WEAPONS[hold.R] && !WEAPONS[hold.R].gun ? hold.R : null;
  for (const { blow, w } of blowsAt(st.clip, st.ph)) {
    if (wk && blow.end === 'weapon') {
      weaponBlow(M, heldFrame(wk, -1, keyOf(-1)), st, w, reached, blow.side === 'LR' || !!S.two);
      on.R = Math.max(on.R, w);
      if (reached.L) on.L = Math.max(on.L, w);
      continue;
    }
    for (const L of blow.side === 'LR' ? ['L', 'R'] : [blow.side]) {
      const s = L === 'L' ? 1 : -1, k = keyOf(s), sh = STRIKE_SHAPE[blow.end];
      if (sh) shapes[L] = mixShape(shapes[L] || 'relax', sh, Math.min(1, w * 2));
      const pt = handPoint(s, blow.end === 'palm' ? PALM : blow.end === 'claw' ? CLAW_TIPS : KNUCKLES, k);
      const Sh = at(M[BN['uarm' + L]], jointOf(s, 'S'));
      let goal = st.goal;
      const len0 = strikeLen(blow);
      if (len0 > 0) goal = add(goal, mul(unit(sub(Sh, goal)), len0));
      if (blow.side === 'LR') goal = blow.end === 'weapon' ? add(goal, L === 'L' ? mul(unit(sub(Sh, goal)), 0.1) : [0, 0, 0]) : add(goal, [s * 0.11, -0.03, 0]);
      if (st.miss) goal = add(goal, [blow.side === 'LR' ? 0 : -s * 0.2, -0.06, 0.24]);
      const from = at(M[BN['hand' + L]], pt), to = lerp3(from, goal, w);
      // (the knuckles stand off the wrist, so each reach moves where they are: a few passes to settle them on it)
      for (let i = 0; i < 3; i++) reachTo(M, s, L, pt, to);
      reached[L] = { pt, to };
      on[L] = Math.max(on[L], w);
    }
  }
}
// A blade's or a club's head put on the goal by the right hand that holds it. The head comes in the way the clip itself
// carries it at that moment, bent toward the line from the shoulder to the goal; the grip is put one weapon's length
// back from the goal along that way, the wrist turned to point the weapon at the goal as far as it goes (limitWrist), and
// what's still between the head and the goal taken up by moving the grip, a few times over. A second hand on the handle
// (a bat, a two-handed cleave) closes on it below the first. `w` how far on the blow is.
function weaponBlow(M, fr, st, w, reached, two) {
  const m0 = M[BN.handR], c0 = at(m0, fr.c), tip0 = at(m0, fr.tip), Sh = at(M[BN.uarmR], jointOf(-1, 'S'));
  const aim = st.miss ? add(st.goal, [0, -0.06, 0.3]) : st.goal, L0 = len(sub(fr.tip, fr.c));
  const D = unit(add(mul(unit(sub(tip0, c0)), 0.6), unit(sub(aim, Sh))));
  const goal = lerp3(tip0, aim, w);
  let G = lerp3(c0, sub(aim, mul(D, L0)), w);
  for (let i = 0; i < 6; i++) {
    reachTo(M, -1, 'R', fr.c, G); reachTo(M, -1, 'R', fr.c, G);
    aimHand(M, -1, 'R', fr, goal, w);
    limitWrist(M, -1, 'R');
    G = add(G, sub(goal, at(M[BN.handR], fr.tip)));
  }
  reachTo(M, -1, 'R', fr.c, G); reachTo(M, -1, 'R', fr.c, G);
  reached.R = { pt: fr.c, to: G };
  if (two) {
    const mR = M[BN.handR], c = at(mR, fr.c), back = unit(sub(c, at(mR, fr.tip)));
    const gL = add(c, mul(back, 0.1)), ptL = handPoint(1, KNUCKLES, 1), fromL = at(M[BN.handL], ptL), toL = lerp3(fromL, gL, w);
    for (let i = 0; i < 3; i++) reachTo(M, 1, 'L', ptL, toL);
    reached.L = { pt: ptL, to: toL };
  }
}
// A drawn gun's barrel (gl/room-held.js weaponProp: along the hand, square to the grip) turned onto the goal at the
// wrist, then rolled about itself to stand the grip up under it, `w` of the way, within what the wrist allows.
function gunHand(M, kind, goal, w, k) {
  if (!(w > 0)) return;
  const fr = heldFrame(kind, -1, k), F = fr.F, f0 = handPoint(-1, [0.03, 0.065, 0], k), f1 = handPoint(-1, [0.03, 0.11, 0], k);
  let u = unit(sub(f1, f0));
  u = unit(sub(u, mul(F.X, dot(u, F.X))));
  aimHand(M, -1, 'R', { c: fr.c, tip: add(fr.c, mul(u, 0.3)) }, goal, w);
  // the roll: the grip's own way (thumb end, its x) brought round the barrel toward straight up
  const m = M[BN.handR], c = at(m, fr.c), b = unit(sub(at(m, add(fr.c, u)), c)), gx = unit(sub(at(m, add(fr.c, F.X)), c));
  const up = sub([0, 1, 0], mul(b, b[1]));
  if (len(up) > 1e-3) {
    const want = unit(up), gp = unit(sub(gx, mul(b, dot(gx, b)))), ang = Math.atan2(dot(cross(gp, want), b), dot(gp, want));
    turnBones(M, [BN.handR], axisTurn(b, ang * w), c);
  }
  limitWrist(M, -1, 'R');
  // what the wrist couldn't do (a long gun's stock wants more than it gives), the whole arm does about the shoulder,
  // the other hand kept on the gun (aimGun's way)
  const Sr = at(M[BN.uarmR], jointOf(-1, 'S'));
  for (let i = 0; i < 2; i++) {
    const mm = M[BN.handR], cc = at(mm, fr.c), cur = unit(sub(at(mm, add(fr.c, u)), cc)), want = unit(sub(goal, cc));
    const ax = cross(cur, want), sn = len(ax);
    if (sn < 1e-5) break;
    const R = axisTurn(mul(ax, 1 / sn), Math.atan2(sn, dot(cur, want)) * w);
    const WL = at(M[BN.handL], jointOf(1, 'W')), WL2 = add(Sr, [0, 1, 2].map((r) => dot(R[r], sub(WL, Sr))));
    turnBones(M, [BN.uarmR, BN.farmR, BN.handR], R, Sr);
    const R0 = Float32Array.from(M[BN.handL]);
    reachTo(M, 1, 'L', jointOf(1, 'W'), WL2);
    M[BN.handL] = keepTurn(R0, at(M[BN.handL], jointOf(1, 'W')), jointOf(1, 'W'));
  }
}
// the way a drawn gun's barrel runs, in the hand's own (bind) space, and its muzzle's root (the grip's middle)
export function barrelOf(kind, k = 1) {
  const fr = heldFrame(kind, -1, k), F = fr.F, f0 = handPoint(-1, [0.03, 0.065, 0], k), f1 = handPoint(-1, [0.03, 0.11, 0], k);
  const u = unit(sub(f1, f0));
  return { c: fr.c, u: unit(sub(u, mul(F.X, dot(u, F.X)))) };
}
// A gun put on the target: the gun hand's arm turned about its shoulder till the line from the shoulder through the
// wrist runs at the goal, `w` of the way, and the other hand kept on the gun by reaching for where the same turn takes
// its wrist (a pistol held in both hands; a long gun's hand under the barrel).
function aimGun(M, goal, w) {
  if (!(w > 0)) return;
  const Sr = at(M[BN.uarmR], jointOf(-1, 'S')), Wr = at(M[BN.handR], jointOf(-1, 'W'));
  const cur = unit(sub(Wr, Sr)), want = unit(sub(goal, Sr)), ax = cross(cur, want), sn = len(ax);
  if (sn < 1e-5) return;
  const R = axisTurn(mul(ax, 1 / sn), Math.atan2(sn, dot(cur, want)) * w);
  const WL = at(M[BN.handL], jointOf(1, 'W')), WL2 = add(Sr, [0, 1, 2].map((r) => dot(R[r], sub(WL, Sr))));
  turnBones(M, [BN.uarmR, BN.farmR, BN.handR], R, Sr);
  const R0 = Float32Array.from(M[BN.handL]);
  reachTo(M, 1, 'L', jointOf(1, 'W'), WL2);
  M[BN.handL] = keepTurn(R0, at(M[BN.handL], jointOf(1, 'W')), jointOf(1, 'W'));
}

// ── A blow taken (fight-strike.js impactKick) ───────────────────────────────────────────────────────────────────────
// The body a blow lands on, knocked along the blow's line from where it was hit, over whatever clip it's playing. `imp`
// { dir (the blow's way, the body's own frame), part, k (1, more for a critical), tau (seconds since it landed) }.
// The head snaps back off the neck with the chest giving a little; a body blow pushes the middle back and folds the
// chest and head forward over it; an arm is knocked back at the shoulder; a leg takes the hips forward over it. Each is
// a turn of the bones above a joint about it, so the clip's own shape rides on top. Gives new bones, or S as it was.
const J_SPINE = [0, 1.05, 0], J_CHEST = [0, 1.22, 0], J_NECK = [0, 1.43, -0.005];
const ABOVE_SPINE = [BN.spine, BN.chest, BN.neck, BN.head, BN.uarmL, BN.farmL, BN.handL, BN.uarmR, BN.farmR, BN.handR];
const ABOVE_CHEST = ABOVE_SPINE.slice(1), ABOVE_NECK = [BN.neck, BN.head];
export function impactBones(S, imp) {
  const A = impactKick(imp?.tau) * (imp?.k ?? 1);
  if (!(Math.abs(A) > 1e-3)) return S;
  const dl = Math.hypot(imp.dir[0], imp.dir[2]);
  if (dl < 1e-4) return S;
  // a turn about this tips what's above the joint along the blow (up toward the blow's way)
  const ax = unit(cross([0, 1, 0], [imp.dir[0] / dl, 0, imp.dir[2] / dl]));
  const M = Array.from(S);
  const tip = (bones, bone, joint, ang) => { if (M[bone]) turnBones(M, bones, axisTurn(ax, ang), at(M[bone], joint)); };
  const part = imp.part || 'torso';
  if (part === 'head') {
    tip(ABOVE_CHEST, BN.chest, J_CHEST, 0.1 * A);
    tip(ABOVE_NECK, BN.neck, J_NECK, 0.42 * A);
  } else if (part === 'left_arm' || part === 'right_arm') {
    const L = part === 'left_arm' ? 'L' : 'R', s = L === 'L' ? 1 : -1;
    tip(ABOVE_CHEST, BN.chest, J_CHEST, 0.08 * A);
    // the arm swung at the shoulder so its hand goes the blow's way, wherever the clip has it
    const Sh = at(M[BN['uarm' + L]], jointOf(s, 'S')), arm = sub(at(M[BN['hand' + L]], jointOf(s, 'W')), Sh);
    const aa = cross(arm, [imp.dir[0] / dl, 0, imp.dir[2] / dl]), al = len(aa);
    if (al > 1e-4) turnBones(M, [BN['uarm' + L], BN['farm' + L], BN['hand' + L]], axisTurn(mul(aa, 1 / al), 0.55 * A), Sh);
  } else if (part === 'left_leg' || part === 'right_leg' || part === 'feet') {
    tip(ABOVE_SPINE, BN.spine, J_SPINE, -0.14 * A);
  } else {
    tip(ABOVE_SPINE, BN.spine, J_SPINE, 0.2 * A);
    tip(ABOVE_CHEST, BN.chest, J_CHEST, -0.32 * A);
    tip(ABOVE_NECK, BN.neck, J_NECK, -0.12 * A);
  }
  return M;
}

// Finish a pose. `S` the posed bones (4×4s, bind into the body's space; not changed), `clip` what's playing, `key`
// the figure's key (its build and weight set the hand's size), `grip` the old [L, R, L index, R index] for any clip
// this table doesn't know, `props` what the figure's own mesh has in each hand ({ L: 'cigarette' }), and `holds`
// what the caller is drawing in each hand that the clip doesn't say. `meal` is the body's meal (gl/room-meals.js)
// and `lift` how far its seat raises it, `table` the height of the top of the table it's eaten at (metres, or null); `t` the clock and `id` who it is, for the hands' own motions. Gives the
// bones, gl/figure-hd.js's hand uniforms, what's in each hand for gl/room-held.js (`hold`, by side, and how far each
// hand has arrived, `on`), and, eating, where the plate is (`plate`, body space) and whether the knife's been put down.
// `draw`: where their phone is between the pocket and the hand (phoneDraw), or false for none; left out, a phone clip has it out.
// `pole`: she's at a dancer's pole, where it is in her frame (actor-pole.js POLE), whatever the clip: any hand near it holds it.
export function finishArms(S, { clip, key = {}, grip = null, props = {}, holds = {}, meal = false, t = 0, id = '', lift = 0, table = null, reach = null, aim = null, mood = null, pole = null, phase = 0, stature = 1, strike = null, draw = null, touch = null } = {}) {
  const spec = clipHands(clip), phone = draw || (spec?.phone && !spec.win && draw !== false ? { q: 1, side: 'R', how: spec.phone } : null), shapes = {}, tw = { L: 0, R: 0 }, hold = { L: null, R: null }, on = { L: 0, R: 0 }, gripHold = { L: null, R: null };
  const keyOf = (s) => handScaleOf(key, s);
  let M = S;
  const out = { shapes, tw, hold, on, plate: null, knifeDown: false }, reached = { L: null, R: null }, rests = { L: 0, R: 0 };
  // how near the clip brings the right palm to the mouth: when a bite is taken
  const biteOf = () => { const [gb, gp] = GOALS.mouth, d = len(sub(at(S[BN.handR], handPoint(-1, PALM, keyOf(-1))), at(S[gb], gp))); return ease((0.24 - d) / 0.11); };
  for (const [L, s] of [['L', 1], ['R', -1]]) {
    const h = spec?.phone ? null : spec?.[L], k = keyOf(s);   // (a phone's hands are phonePlan's)
    // a glass the figure holds in its own mesh is gripped round; its cigarette is between the fingers
    const own = props[L], base = own ? (own === 'cigarette' ? 'cig' : 'cup') : null;
    // a clip that says nothing of its hands leaves them as this person's own, at rest, moved by the mood, or as its
    // gesture shapes them over that (GESTURE_HANDS)
    shapes[L] = h ? h.grip : base || (grip && !spec?.phone ? shapeOfGrip(grip, s) : gestureHand(clip, L, id, mood, s, t));
    // a fighter's weapon is named by the clip (a weapon guard or a weapon's attack: fight-strike.js weaponOfClip)
    hold[L] = holds[L] || (own ? null : h?.hold || (L === 'R' ? weaponOfClip(clip) : null) || null);
    // sat with a drink and nothing said of what: a mug, a can or a bottle, by who they are
    if (L === 'R' && spec?.cup && !holds.R && !own) hold.R = ['mug', 'bottle', 'can', 'mug'][Math.floor(hashOf(id, 31) * 4)];
    const g = hold[L] && GRIPS[hold[L]] ? gripOf(hold[L], s, k) : null;
    if (g) { shapes[L] = { j: g.pose }; gripHold[L] = g.hold; }
  }
  // the clips whose hands are placed by what they hold
  if (phone) {
    M = Array.from(S);
    phonePlan(M, phone, out, { t, id, keyOf });
  } else if (spec?.meal && meal) {
    M = Array.from(S);
    mealPlan(M, out, { t, id, keyOf, meal: typeof meal === 'object' ? meal : null, lift, bite: biteOf(), table });
  } else if (spec?.crate) {
    M = Array.from(S);
    crateArms(M, out, keyOf, phase, stature);
    for (const L of ['L', 'R']) on[L] = 1;
  } else if (spec?.pole || pole) {
    M = Array.from(S);
    polePlan(M, out, keyOf, pole || POLE_AT, id, !!spec?.pole, t);
    for (const L of ['L', 'R']) if (out.poleHold?.[L]) gripHold[L] = out.poleHold[L];
  } else {
    for (const [L, s] of [['L', 1], ['R', -1]]) {
      const h = spec?.[L], k = keyOf(s);
      if (!h || spec.phone) continue;
      if (M === S) M = Array.from(S);
      if (h.thumb === 'flick') shapes[L] = thumbFlick(HAND_SHAPES.relax, t, id);
      if (!h.goal) { twistHand(M, s, L, h.tw || 0); tw[L] = h.tw || 0; on[L] = 1; continue; }
      // how near the clip has brought the palm decides how much of the rest the reach does: none past `near`, all of
      // it inside `full`. At rest a hand hangs about a third of a metre from the mouth, and at it the clips bring the
      // palm within about ten centimetres.
      const [gb, gp] = GOALS[h.goal], goal = gb == null ? gp : at(M[gb], gp);
      const dist = len(sub(at(M[BN['hand' + L]], handPoint(s, PALM, k)), goal)), near = h.near || 0.24, full = h.full || 0.13;
      const w = ease((near - dist) / (near - full));
      on[L] = w;
      if (h.to) shapes[L] = mixShape(h.grip, h.to, w);
      if (w <= 0) continue;
      twistHand(M, s, L, (h.tw || 0) * w);
      tw[L] = (h.tw || 0) * w;
      // a thing with a length (a bottle, a fork, a needle) is turned at the wrist to point at where it's going, and
      // a pinch is turned so the fingers point into the mouth rather than the hand standing up across the face
      const fr = h.at === 'pinch' ? { c: jointOf(s, 'W'), tip: pinchOf(s, shapes[L], k) } : h.at === 'tip' && hold[L] ? heldFrame(hold[L], s, k, shapes[L]) : null;
      if (h.aim && fr) aimHand(M, s, L, fr, goal, w * h.aim, h.pour || 0);
      const pt = pointOf(h, s, k, shapes[L], hold[L]), from = at(M[BN['hand' + L]], pt), to = add(from, mul(sub(goal, from), w));
      reachTo(M, s, L, pt, to);
      reached[L] = { pt, to };
    }
  }
  // writing: the pen's point on the pad the left hand holds up, going along a line and back to the next
  if (spec?.write && hold.L === 'pad' && hold.R === 'pen') {
    const pad = heldFrame('pad', 1, keyOf(1)).F, m = M[BN.handL], W = (x, z) => at(m, fromLocal(pad, [x, 0.0045, z]));
    const line = ((t * 0.45 + hashOf(id, 4) * 9) % 1), row = Math.floor(t * 0.45 + hashOf(id, 4) * 9) % 6;
    const x = 0.045 - row * 0.016, z = -0.035 + 0.07 * line + 0.004 * Math.sin(t * 23);
    const pen = heldFrame('pen', -1, keyOf(-1));
    reachTo(M, -1, 'R', pen.tip, add(W(x, z), [0, 0.0015 * Math.max(0, Math.sin(t * 11)), 0]));
  }
  // a hand resting on something (`touch`: { L?, R? }, each { p, the bind-space point the middle of the palm goes on;
  // f, the bind-space way its fingers point; w, 0..1 }, gl/room-touch.js): laid flat on it, palm down, `w` of the way
  // from where the clip has it, if the clip's hand is free (nothing held, nothing the clip takes it to). It can say more
  // (gl/figure-rest.js): `d` the way the palm faces, `shape` the hand's, `E` where the elbow goes and `lim` how far from
  // its natural way it may stand (radians), and a list is laid on in turn, from one rest to the next. A hand that's
  // reaching for something as well leaves from here, so this comes first
  if (touch) for (const [L, s] of [['L', 1], ['R', -1]]) for (const c of touch[L] ? (Array.isArray(touch[L]) ? touch[L] : [touch[L]]) : []) {
    if (!(c.w > 0) || hold[L] || props[L] || spec?.[L] || phone) continue;
    if (M === S) M = Array.from(S);
    const w = Math.min(1, c.w), D = handFor(gripOf('pad', s, keyOf(s)), palmFrame(c.p, c.f, c.d || DOWN, s));
    let el = null;
    if (c.E) { const E0 = at(M[BN['farm' + L]], jointOf(s, 'E')), Sh = at(M[BN['uarm' + L]], jointOf(s, 'S')), W0 = at(M[BN['hand' + L]], jointOf(s, 'W')); el = sub(lerp3(E0, c.E, w), lerp3(Sh, lerp3(W0, at(D, jointOf(s, 'W')), w), 0.5)); }
    tw[L] += placeHand(M, s, L, D, w, el, c.lim || 0);
    shapes[L] = mixShape(shapes[L] || 'relax', c.shape || 'flat', w);
    rests[L] = Math.max(rests[L], w);
  }
  // reaching for something on a table (`reach`: { side 'L'|'R', goal (bind space), k 0..1 }), a chessman picked up and
  // put down (gl/room-chess-play.js): the thumb and fingers pinched, their tips taken `k` of the way to the goal
  // (or a list of them, a hand each: up a ladder, both on its rails)
  for (const q of Array.isArray(reach) ? reach : reach ? [reach] : []) if (q.goal && q.k > 0) {
    const L = q.side === 'L' ? 'L' : 'R', s = L === 'L' ? 1 : -1, k = keyOf(s);
    if (M === S) M = Array.from(S);
    // (a hand already closing on something it holds keeps its own shape: the reach only takes it there)
    if (!hold[L]) shapes[L] = mixShape(shapes[L] || 'relax', q.shape || 'pinch', Math.min(1, q.k * 1.4));
    const pt = pinchOf(s, shapes[L], k), from = at(M[BN['hand' + L]], pt);
    const to = add(from, mul(sub(q.goal, from), Math.min(1, q.k)));
    // (`elbow`: the way it points, for a hold that wants one. An arm nearly straight has its elbow near the line it's bent
    // about, and left to the clip it can cross it, which turns the whole arm over in a frame)
    const w = Math.min(1, q.k), up = q.elbow && unit(sub(at(M[BN['farm' + L]], jointOf(s, 'E')), at(M[BN['uarm' + L]], jointOf(s, 'S'))));
    reachTo(M, s, L, pt, to, up ? add(mul(up, 1 - w), mul(unit(q.elbow), w)) : null);
    reached[L] = { pt, to };
    on[L] = Math.max(on[L], q.k);
  }
  // pointing what's held at something (`aim`: { side, goal (bind space), k 0..1, out m }), the X-90 at what you look at:
  // the arm swings out from the shoulder toward the goal and the wrist turns the thing's nose (its grip's -x, `end`) on
  // it, so its beam leaves along the arm and not off at whatever angle the clip held it
  if (aim && aim.goal && aim.k > 0 && hold[aim.side === 'L' ? 'L' : 'R']) {
    const L = aim.side === 'L' ? 'L' : 'R', s = L === 'L' ? 1 : -1, k = keyOf(s), fr = heldFrame(hold[L], s, k, shapes[L]);
    if (fr) {
      if (M === S) M = Array.from(S);
      const Sh = at(M[BN['uarm' + L]], jointOf(s, 'S')), d = unit(sub(aim.goal, Sh));
      const want = add(add(Sh, mul(d, aim.out ?? 0.5)), [0, -0.05, 0]), from = at(M[BN['hand' + L]], fr.c);
      // kept out in front and above the hip whatever it's aimed at: aimed low, the hand came down beside the thigh and
      // the X-90 went into the leg (David, 2026-12-08)
      want[2] = Math.max(want[2], Sh[2] + 0.3); want[1] = Math.max(want[1], Sh[1] - 0.36);
      // the elbow kept near where it naturally hangs (AIM_ELBOW), then the nose put on the goal mostly by the whole arm
      // swinging from the shoulder: the wrist takes what it comfortably can (limitWrist) and the arm the rest, so the
      // hand stays in line with the forearm and never cocks to a right angle at the wrist
      const kk = Math.min(1, aim.k), nose = { c: fr.c, tip: fr.end }, bones = [BN['uarm' + L], BN['farm' + L], BN['hand' + L]];
      reachTo(M, s, L, fr.c, add(from, mul(sub(want, from), kk)), null, AIM_ELBOW);
      for (let it = 0; it < 3; it++) {
        aimHand(M, s, L, nose, aim.goal, kk * AIM_WRIST);
        limitWrist(M, s, L);
        const h = M[BN['hand' + L]], c = at(h, fr.c), cur = unit(sub(at(h, fr.end), c)), w = unit(sub(aim.goal, c));
        const ax = cross(cur, w), sn = len(ax);
        if (sn < 1e-5) break;
        turnBones(M, bones, axisTurn(mul(ax, 1 / sn), Math.atan2(sn, dot(cur, w)) * kk), at(M[bones[0]], jointOf(s, 'S')));
      }
      on[L] = 1;
    }
  }
  // a blow thrown at somebody (`strike`: { goal (bind space), clip, ph, miss }, fight-strike.js): the fist, the open
  // hand or the claw solved onto them through the blow's window; a gun's arms put on them for the whole clip
  if (strike && strike.goal && strikeOf(strike.clip)) {
    if (M === S) M = Array.from(S);
    strikeArms(M, strike, { shapes, reached, on, keyOf, hold });
  }
  for (const L of ['L', 'R']) on[L] = Math.max(on[L], rests[L]);
  // a grip worked out afresh this frame (a meal's tools, the phone) carries its own contact cylinder
  for (const [L, s] of [['L', 1], ['R', -1]]) if (hold[L] && GRIPS[hold[L]] && !gripHold[L]) gripHold[L] = gripOf(hold[L], s, keyOf(s)).hold;
  // last, the arms kept off the bust: a clip measured on a flat chest folds an arm through it
  if (key.sculpt && key.bust > 0.05) { if (M === S) M = Array.from(S); const both = len(sub(at(M[BN.handL], jointOf(1, 'W')), at(M[BN.handR], jointOf(-1, 'W')))) < 0.2; clearBust(M, key, { L: on.L > 0 || both, R: on.R > 0 || both || !!out.plate }); }
  // at the pole, the arms kept from popping (armFollow), whatever the grip decides
  if ((spec?.pole || pole) && id && Number.isFinite(t)) { if (M === S) M = Array.from(S); armFollow(M, id, t); }
  // and every wrist within its reach (WRIST), after all of that, copying the bones only if one is past it. A hand
  // that was reaching for something reaches again from the wrist it's left with, so the shoulder and elbow make up
  // what the wrist can't (twice: the reach moves the hand, which can take the wrist past again)
  for (const [L, s] of [['L', 1], ['R', -1]]) for (let pass = 0; pass < 2; pass++) {
    let hit;
    if (M === S) { const T = Array.from(S); hit = limitWrist(T, s, L); if (hit) M = T; } else hit = limitWrist(M, s, L);
    if (!hit || !reached[L]) break;
    reachTo(M, s, L, reached[L].pt, reached[L].to);
  }
  if (M === S) M = Array.from(S);
  hingeArms(M, tw);
  // a clawed hand with nothing in it hooks instead of balling up, so its claws stay out of its palm (clawedHand)
  // (not a hand that reached with a point on it, which was found on the shape it reached with)
  if (key.body?.claws) for (const L of ['L', 'R']) if (!hold[L] && !gripHold[L] && !reached[L]) shapes[L] = clawedHand(shapes[L]);
  // (`poleOn`: how far each hand is onto a dancer's pole, polePlan's; scripts/shapes/pole-fit.mjs reads it)
  return { S: M, hands: handsUniforms(shapes.L, shapes.R, tw.L, tw.R, gripHold.L, gripHold.R), hold, on, plate: out.plate, knifeDown: out.knifeDown, poleOn: out.poleOn || null, crate: out.crate || null };
}
