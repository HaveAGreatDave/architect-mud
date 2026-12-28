// YOUR FOOTSTEPS, ON YOUR FEET: when each of your feet comes down, off the same sums that draw your legs.
//
// A step used to sound every so many metres (footstep-sfx.js tick), at a stride of its own. The body you see under you
// walks by another rule: its phase is distance over the stride of whichever captured gait it's in, which changes with
// your speed, with the way you're going and with your own gait (gl/room-people.js strideOf). So the two drifted, and a
// step was heard with your foot in the air. This runs strideOf again, on the same distance, and says when each foot
// passes its strike (actor3d.js actorStrikes).
//
// ⚠ AHEAD OF THE FRAME, NOT ON IT. A strike falls between two frames, and played on the next one the rhythm shakes by a
// frame's length, which on a slow machine is heard as a limp. So one due before the next frame is asked for now, with
// how many seconds off it is (\`in\`), and the engine starts it on time (playSfx's \`at\`).
//
// K: { strideOf, strikes } from room-people.js and actor3d.js. Nothing here touches the page, and time is handed in.
const SAME_FOOT = 0.35;    // of a cycle: a foot can't come down twice in less
const SETTLE = [0.14, 0.86];   // stopped this far through a step, the foot in the air comes down beside the other

export function createGaitClock(K, id = '@footsteps') {
  let was = null, upTo = 0, last = { L: -9, R: -9 };
  const reset = () => { was = null; last = { L: -9, R: -9 }; };
  return {
    reset,
    // One frame of walking in `clip`: `walked` metres so far, `dir` the way off the way your legs face, `t` seconds.
    // Hands back the strikes due before the next frame, [{ foot: 'L' | 'R', in: seconds from now }].
    walk(clip, walked, dir, t) {
      const e = K.strideOf(id, clip, walked, dir, t), S = K.strikes(clip, dir, e.sk), dt = was ? t - was.t : 0;
      // set off, or put somewhere else: the phase starts over, and nothing before it was a step
      if (!was || dt > 0.25 || dt < 0 || e.ph < was.ph - 1e-6 || e.ph - was.ph > 0.75) { last = { L: -9, R: -9 }; upTo = e.ph; was = { ph: e.ph, t, rate: 0, S }; return []; }
      const now = dt > 1e-4 ? (e.ph - was.ph) / dt : was.rate, rate = was.rate ? was.rate + (now - was.rate) * 0.5 : now;
      const to = Math.max(upTo, e.ph + rate * Math.min(dt, 0.06)), out = [];
      for (const foot of ['L', 'R']) {
        const p = Math.floor(to - S[foot]) + S[foot];   // its last strike at or before `to`
        if (p > upTo && p - last[foot] > SAME_FOOT) { last[foot] = p; out.push({ foot, in: rate > 1e-3 ? Math.max(0, (p - e.ph) / rate) : 0 }); }
      }
      upTo = to; was = { ph: e.ph, t, rate, S };
      return out.sort((a, b) => a.in - b.in);
    },
    // Stopped walking. The step you were half way through is finished: { foot } the one that was in the air, or null.
    stop() {
      if (!was) return null;
      const l = Math.max(last.L, last.R), foot = last.L > last.R ? 'R' : 'L', part = l < -8 ? 0.5 : (was.ph - l) / Math.max(0.2, (last.L > last.R ? was.S.R - was.S.L + 1 : was.S.L - was.S.R + 1) % 1);
      reset();
      return part > SETTLE[0] && part < SETTLE[1] ? { foot } : null;
    },
    // Come down off a jump (its own sound): whatever step was due with it isn't a second one.
    landed() { if (was) upTo = Math.max(upTo, was.ph + 0.18); },
  };
}
