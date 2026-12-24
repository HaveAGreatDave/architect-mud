// A dancer's arms at her pole (client/game/js/panels/actor3d.js pole clips, gl/figure-reach.js polePlan): every clip
// she dances there, sampled over its cycle with the hands finished as the room finishes them, each arm checked against
// what a shoulder and an elbow can do. Measured in her chest's frame, so a lean or a turn round the pole doesn't count.
//
//   - The elbow bends one way and only so far: no more than ELBOW_MAX between the upper arm and the forearm.
//   - The elbow points out, down or back, never in across her or up in front of her face with the hand behind it:
//     the angle between where it points (off the shoulder-to-wrist line) and where it naturally would is at most
//     ELBOW_OFF. (The photo of 2026-12-07: walking round, the right elbow up in front of her and the hand thrown back
//     behind her head on the pole.)
//   - The elbow stays on its own side of her: not past her middle.
//   - Smooth, in her chest's frame: the clip's own elbow and wrist never faster than SPEED (a dancer's quick arm, not a
//     whip); and what the hands are finished with (polePlan's grip, gl/figure-reach.js armFollow) never moves one
//     faster than FAST, nor changes its speed by more than POP between two frames at FPS past what the clip's own did.
//     A change of speed in a frame is a pop on screen (the grip changing its mind or letting go); a quick swing that
//     gets up to speed over a few frames is a move.
//
// After changing a pole clip or polePlan, run this.
import { actorSkinAt, ACTOR_IDLES, ACTOR_ROOM_CLIPS } from '../../client/game/js/panels/actor3d.js';
import { POLE } from '../../client/game/js/panels/actor-pole.js';
import { FIGURE_BONE as BN } from '../../client/game/js/panels/figure.js';
import { finishArms } from '../../client/game/js/panels/gl/figure-reach.js';

const ELBOW_MAX = 150, ELBOW_OFF = 90, FREE_OFF = 135, SPEED = 2.5, FAST = 4, POP = 0.03, FPS = 60;
const JY = { S: 1.39, E: 1.1, W: 0.85 }, joint = (s, k) => [s * 0.195, JY[k], -0.01];
const at = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(...a), unit = (a) => { const l = len(a) || 1; return a.map((v) => v / l); };
const ang = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * 180) / Math.PI;
const perp = (v, D) => sub(v, D.map((d) => d * dot(v, D)));
const CLIPS = [...new Set([...ACTOR_IDLES.pole, ...ACTOR_IDLES.poleHot].map(([c]) => c))];
const key = { sculpt: true, build: 'woman', weight: 0.4, bust: +(process.env.BUST ?? 0.6) };
const verbose = process.argv.includes('--verbose'), problems = [];

for (const clip of CLIPS) {
  const worst = { bend: [0], off: [0], cross: [0], speed: [0], fast: [0], pop: [0] }, dur = ACTOR_ROOM_CLIPS.find((c) => c.name === clip).dur, N = Math.round(dur * FPS);
  let prev = null;
  for (let i = 0; i <= N; i++) {
    const p = (i % N) / N, raw = actorSkinAt(clip, p), out = finishArms(raw, { clip, key, pole: POLE, id: 'pole-arms ' + clip, t: i / FPS }), M = out.S, C = M[BN.chest];
    const X = unit([C[0], C[1], C[2]]), Y = unit([C[4], C[5], C[6]]), Z = unit([C[8], C[9], C[10]]), O = at(C, [0, 1.3, 0]);
    const loc = (P) => { const v = sub(P, O); return [dot(v, X), dot(v, Y), dot(v, Z)]; };
    const now = {}, was = {};
    for (const [L, s] of [['L', 1], ['R', -1]]) {
      const S = at(M[BN['uarm' + L]], joint(s, 'S')), E = at(M[BN['farm' + L]], joint(s, 'E')), W = at(M[BN['hand' + L]], joint(s, 'W'));
      now[L] = [loc(E), loc(W)];
      was[L] = [loc(at(raw[BN['farm' + L]], joint(s, 'E'))), loc(at(raw[BN['hand' + L]], joint(s, 'W')))];
      const bend = ang(sub(E, S), sub(W, E));
      if (bend > worst.bend[0]) worst.bend = [bend, p, L];
      const D = unit(sub(W, S)), e = perp(sub(E, S), D);
      // where the elbow naturally points: out to her side, down, a little back (her chest's frame)
      const nat = perp(X.map((x, k) => s * 0.8 * x - 0.55 * Y[k] - 0.25 * Z[k]), D);
      // (a hand on the pole is the solver's and held to ELBOW_OFF; a hand the clip put somewhere, behind her head or
      // thrown back in an arch, is the clip's own and held only to FREE_OFF)
      const lim = out.poleOn?.[L] > 0.5 ? ELBOW_OFF : FREE_OFF;
      if (len(e) > 0.02 && len(nat) > 0.05) { const o = ang(e, nat) - lim; if (o > worst.off[0]) worst.off = [o, p, L, lim]; }
      const cx = -s * loc(E)[0];
      if (cx > worst.cross[0]) worst.cross = [cx, p, L];
    }
    const vel = {};
    if (prev) for (const L of ['L', 'R']) for (let j = 0; j < 2; j++) {
      const vc = sub(was[L][j], prev.was[L][j]), vs = sub(now[L][j], prev.now[L][j]), what = L + (j ? ' wrist' : ' elbow');
      (vel[L] ||= [])[j] = [vc, vs];
      const v = len(vc) * FPS, vf = len(vs) * FPS;
      if (v > worst.speed[0]) worst.speed = [v, p, what];
      if (vf > worst.fast[0]) worst.fast = [vf, p, what];
      // the change of speed in a frame (a 3-vector), the solved one's past the clip's
      const pv = prev.vel?.[L]?.[j];
      if (pv) { const pop = len(sub(vs, pv[1])) - len(sub(vc, pv[0])); if (pop > worst.pop[0]) worst.pop = [pop, p, what]; }
    }
    prev = { now, was, vel: prev ? vel : null };
  }
  const f = (w, u) => `${w[0].toFixed(u === 'm' ? 3 : u === 'm/s' ? 2 : 0)}${u} at ${(w[1] ?? 0).toFixed(2)} ${w[2] || ''}`;
  if (verbose) console.log(clip.padEnd(12), 'bend', f(worst.bend, '°'), '| elbow over limit', f(worst.off, '°'), '| across', f(worst.cross, 'm'), '| clip speed', f(worst.speed, 'm/s'), '| fast', f(worst.fast, 'm/s'), '| pop', f(worst.pop, 'm'));
  if (worst.bend[0] > ELBOW_MAX) problems.push(`${clip}: the ${worst.bend[2]} elbow bent ${worst.bend[0].toFixed(0)}° at phase ${worst.bend[1].toFixed(2)} (most ${ELBOW_MAX})`);
  if (worst.off[0] > 0) problems.push(`${clip}: the ${worst.off[2]} elbow points ${(worst.off[0] + worst.off[3]).toFixed(0)}° off natural at phase ${worst.off[1].toFixed(2)} (most ${worst.off[3]})`);
  if (worst.cross[0] > 0) problems.push(`${clip}: the ${worst.cross[2]} elbow is ${(worst.cross[0] * 100).toFixed(1)} cm past her middle at phase ${worst.cross[1].toFixed(2)}`);
  if (worst.speed[0] > SPEED) problems.push(`${clip}: the clip moves the ${worst.speed[2]} at ${worst.speed[0].toFixed(1)} m/s at phase ${worst.speed[1].toFixed(2)} (most ${SPEED})`);
  if (worst.fast[0] > FAST) problems.push(`${clip}: the ${worst.fast[2]} moves at ${worst.fast[0].toFixed(1)} m/s at phase ${worst.fast[1].toFixed(2)} (most ${FAST})`);
  if (worst.pop[0] > POP) problems.push(`${clip}: the ${worst.pop[2]} pops, its speed changing ${(worst.pop[0] * 100).toFixed(1)} cm a frame in a frame past the clip's at phase ${worst.pop[1].toFixed(2)} (most ${(POP * 100).toFixed(1)})`);
}
if (problems.length) { console.error(`pole-arms: ${problems.length} problem(s)\n  ` + problems.join('\n  ')); process.exit(1); }
