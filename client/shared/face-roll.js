// EACH NPC'S OWN FACE: the MORPHEX's fine face sliders (morphex-catalog.js FACE_TUNE) rolled off somebody's id, so
// people who share one of the seven heads a sex rolls from don't share a face.
//
// Small and centred. Each slider is two rolls averaged and rounded to a whole step: about a third stay at 0, most of
// the rest go one step either way, one in six goes two, and three is rare. A player's own sliders reach five. The
// result is the figure's `tune` string, 'jaw:1,nose:-2', the same key a player's sliders write (player-figure.js) and
// flags.figure.tune sets, which wins over the roll.
//
// Who rolls: anybody whose head is rolled, or whose look is read off their words (gl/room-people.js lookOf). A settled
// look, a player and a host's own figures (the stands, the two sports, the bestiary) keep the face they have.
import { FACE_TUNE } from './morphex-catalog.js';

export const FACE_ROLL = { on: 1, spread: 2.6, slot: 210 };
const KEYS = Object.keys(FACE_TUNE);
// `R` is the person's rand (room-people.js rand(id)): slots FACE_ROLL.slot up, two a slider.
export function faceRoll(R) {
  if (!FACE_ROLL.on) return '';
  const out = [];
  KEYS.forEach((k, i) => {
    const v = Math.round(FACE_ROLL.spread * (R(FACE_ROLL.slot + i * 2) + R(FACE_ROLL.slot + i * 2 + 1) - 1));
    if (v) out.push(k + ':' + v);
  });
  return out.join(',');
}

// HOW OLD A FACE IS when nothing says: 0 to 1, as the figure's `age` (the lines on the face, and from about 0.45 the
// grey in the hair and the frame's thinning). `old` is whether they rolled old (one in ten, and anybody on the older
// build): those are 0.6 to 1, as they always were. Everybody else used to be 0; they're now 0 to 0.45, most of them
// under 0.15, so some faces have the first lines and nobody else changes. `r` is their roll, 0 to 1.
export function ageRoll(old, r) {
  return old ? 0.6 + 0.4 * r : Math.round(0.45 * r * r * 20) / 20;
}
// How grey rolled hair has gone at an age: none up to 0.35, all of it by 0.6.
export function greyAt(age) {
  const t = Math.max(0, Math.min(1, ((age || 0) - 0.35) / 0.25));
  return t * t * (3 - 2 * t);
}

// FRECKLES, MOLES AND MAKEUP when nothing says (client/game/js/panels/face-marks.js draws them). Slots 240 to 243.
// Freckles go with fair skin: about one in five of the fairest, one in twenty of the darkest. One person in eight has
// a mole, a few have two. `made` is whether their face's layout wears makeup (a woman's lipstick, as it always
// rolled): those get the rest of it, eyeshadow and blush, in one of the MORPHEX's styles; nobody else gets any.
// `skin` is their skin as sRGB 0..255.
export const MARKS_ROLL = { on: 1 };
const MADE = [['natural', 0.45], ['smoky', 0.65], ['bold', 0.85], ['glam', 0.97], ['goth', 1]];
export function marksRoll(R, { female = false, skin = [200, 160, 130], made = false } = {}) {
  if (!MARKS_ROLL.on) return null;
  const luma = (0.2126 * skin[0] + 0.7152 * skin[1] + 0.0722 * skin[2]) / 255, odds = luma > 0.7 ? 0.2 : luma > 0.5 ? 0.11 : 0.05;
  const m = R(242), s = R(243);
  return {
    freckles: R(240) < odds ? Math.round((0.3 + 0.7 * R(241)) * 20) / 20 : 0,
    moles: m < 0.03 ? 2 : m < 0.125 ? 1 : 0,
    makeup: female && made ? MADE.find(([, p]) => s < p)[0] : '',
  };
}
