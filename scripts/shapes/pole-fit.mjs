// A dancer at her pole (client/game/js/panels/actor-pole.js): every clip she dances there, on a slim build and a full
// one, the close-up figure's own surface measured against the pole after the fit.
//
//   - Out of it: no part of her (but a hand holding it) more than DEEP_MAX into the pole. The fit stops a part at PRESS
//     (6 mm), the flesh giving, which gl/figure-hd.js shows as flattening; a little past that is a fold the fit can't
//     tell from outside (the crotch with a leg wrapped round the pole). Before the fit the pole's axis was inside her in
//     every clip, up to 17 cm in.
//   - On it where it's meant to be: a part a clip asks strongly to touch (POLE_TOUCH at 0.8 or more) is within
//     TOUCH_NEAR of the pole in at least TOUCH_SHARE of those frames. (Not all: a roll takes the chest off it and back.)
//   - Her hands on it: a hand gl/figure-reach.js polePlan has fully on the pole has its grip's bar (figure-grips.js
//     GRIPS.pole) within GRIP_OFF of the pole's axis and within GRIP_TILT of upright, after the wrist's own limits.
//
// After changing a pole clip, actor-pole.js or polePlan, run this.
import { actorPoleMeasure, actorSkinAt, ACTOR_IDLES } from '../../client/game/js/panels/actor3d.js';
import { cloudOf, POLE, PRESS } from '../../client/game/js/panels/actor-pole.js';
import { buildFigure, FIGURE_BONE as BN, handScaleOf } from '../../client/game/js/panels/figure.js';
import { finishArms } from '../../client/game/js/panels/gl/figure-reach.js';
import { gripOf } from '../../client/game/js/panels/gl/figure-grips.js';

const DEEP_MAX = 0.016, TOUCH_NEAR = 0.008, TOUCH_SHARE = 0.6, GRIP_OFF = 0.003, GRIP_TILT = 6;
const N = 40, problems = [];
const CLIPS = [...new Set([...ACTOR_IDLES.pole, ...ACTOR_IDLES.poleHot].map(([c]) => c))];
const BUILDS = { slim: { weight: 0.2, bust: 0.3, butt: 0.3 }, full: { weight: 0.65, bust: 0.9, butt: 0.9 } };

for (const [bn, b] of Object.entries(BUILDS)) {
  const C = cloudOf(buildFigure({ cut: 'stagelace', sculpt: true, head: 1, build: 'woman', ...b, level: 'hd' }));
  for (const name of CLIPS) {
    let deep = 0, deepAt = 0, deepPart = '';
    const touched = {};
    for (let i = 0; i < N; i++) {
      const m = actorPoleMeasure(name, i / N, { pole: { cloud: C } }, C);
      for (const [part, v] of m.parts) {
        if ((part === 'armL' && m.hold.L) || (part === 'armR' && m.hold.R)) continue;
        const d = POLE.r - v.sd;
        if (d > deep) { deep = d; deepAt = i / N; deepPart = part; }
      }
      for (const [part, w] of Object.entries(m.touch || {})) {
        if (w < 0.8) continue;
        const v = m.parts.get(part), t = (touched[part] ||= { n: 0, on: 0 });
        t.n++;
        if (v && v.sd - POLE.r < TOUCH_NEAR) t.on++;
      }
    }
    if (deep > DEEP_MAX) problems.push(`${name} (${bn}): ${deepPart} ${(deep * 1000).toFixed(0)} mm into the pole at phase ${deepAt.toFixed(2)} (most ${DEEP_MAX * 1000} mm; the fit presses to ${PRESS * 1000})`);
    for (const [part, t] of Object.entries(touched)) if (t.on < TOUCH_SHARE * t.n) problems.push(`${name} (${bn}): ${part} is meant to be on the pole but is in ${t.on} of ${t.n} frames`);
  }
}

// the hands, on one build (the grip's size is the hand's, the same either way within a percent)
{
  const key = { sculpt: true, build: 'woman', weight: 0.4, bust: 0.6 };
  const at = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
  const dir = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2]);
  for (const clip of CLIPS) {
    let off = 0, tilt = 0, held = 0;
    for (let i = 0; i < 24; i++) {
      const out = finishArms(actorSkinAt(clip, i / 24), { clip, key, pole: POLE });
      for (const [L, s] of [['L', 1], ['R', -1]]) {
        if (!(out.poleOn?.[L] > 0.999)) continue;
        const g = gripOf('pole', s, handScaleOf(key, s)), M = out.S[BN['hand' + L]], c = at(M, g.frame.o), ax = dir(M, g.frame.X);
        off = Math.max(off, Math.hypot(c[0] - POLE.x, c[2] - POLE.z));
        tilt = Math.max(tilt, (Math.acos(Math.min(1, Math.abs(ax[1]) / Math.hypot(...ax))) * 180) / Math.PI);
        held++;
      }
    }
    if (off > GRIP_OFF) problems.push(`${clip}: a hand on the pole has its grip ${(off * 1000).toFixed(1)} mm off the pole's axis`);
    if (tilt > GRIP_TILT) problems.push(`${clip}: a hand on the pole holds it ${tilt.toFixed(0)}° off upright`);
    if (/^pole/.test(clip) && !held) problems.push(`${clip}: no hand ever holds the pole`);
  }
}
if (problems.length) { console.error(`pole-fit: ${problems.length} problem(s)\n  ` + problems.join('\n  ')); process.exit(1); }
