// Rinkside · how a goalie moves. One function steps him, the man on the ice and a copy of him
// alike: shot.js runs a copy a second ahead to see where his pads and his glove will be when a
// shot gets there, and the step has to be the same one or the save it saw isn't the save that
// happens. So nothing in here reads the world: it's the goalie, the time and the puck.
//
// HE REACTS TO A SHOT BY CUES, a short list kept on him (`g.cues`), each at a time: drop into
// the butterfly now, get the glove to there by then. What he does with them is physics from
// there: whether the puck hits him is up to where he got to.

import { clamp, lerp, angWrap, hyp, easeOut } from './util.js';
import { GOAL_X, MID_Y, attackDir } from './geo.js';

// A cue: { t, act, dur, side, hi } an action · { t, tx, ty } where to slide to · { t, face }
// · { t, reach: [x, y, z], dur, hold } the glove · { t, block: [x, y, z], dur, hold } the blocker
function takeCue(g, c, T) {
  if (c.act) { g.act = c.act; g.actT = 0; g.actDur = c.dur; g.actData = c.side ?? null; if (c.hi != null) g.actData2 = c.hi; }
  if (c.tx != null) { g.tx = c.tx; g.ty = c.ty; }
  if (c.face != null) g.face = c.face;
  if (c.reach) g.reach = { at: c.reach, t0: T, dur: c.dur, hold: c.hold ?? 0.35 };
  if (c.block) g.block = { at: c.block, t0: T, dur: c.dur, hold: c.hold ?? 0.35 };
}

export function moveGoalie(g, dt, T, pk, rand) {
  const dir = attackDir(g.side), gx = g.side === 'a' ? GOAL_X[0] : GOAL_X[1];
  const gx0 = g.x, gy0 = g.y;
  if (g.cues) {
    while (g.cues.length && g.cues[0].t <= T + 1e-9) takeCue(g, g.cues.shift(), T);
    if (!g.cues.length) g.cues = null;
  }
  // He eases onto his spot, but never faster than a goalie skates: from the bench or a
  // long way out of his net he comes back across the ice, he isn't snapped there.
  const glide = (tx, ty, kx, ky) => {
    let mx = (tx - g.x) * (1 - Math.exp(-dt * kx)), my = (ty - g.y) * (1 - Math.exp(-dt * ky));
    const m = hyp(mx, my), cap = 24 * dt;
    if (m > cap) { mx *= cap / m; my *= cap / m; }
    g.x += mx; g.y += my;
  };
  g.track = [pk.x, pk.y, pk.z];
  if (!g.scripted) {
    // out to cut the angle when the play is far, back to the post when it's in tight
    const dist = hyp(pk.x - gx, pk.y - MID_Y);
    const out = clamp(dist * 0.08, 1.2, 4.2);
    const ang = Math.atan2(pk.y - MID_Y, (pk.x - gx) * dir);
    const tx = gx + dir * Math.cos(clamp(ang, -1.2, 1.2)) * out, ty = MID_Y + Math.sin(clamp(ang, -1.2, 1.2)) * out * 0.9;
    glide(tx, ty, 7, 8);
    const base = dir > 0 ? 0 : Math.PI;
    const wantH = base + clamp(angWrap(Math.atan2(pk.y - g.y, pk.x - g.x) - base), -0.8, 0.8);
    g.h += clamp(angWrap(wantH - g.h), -6 * dt, 6 * dt);
    const near = hyp(pk.x - g.x, pk.y - g.y) < 22;
    g.bfly = lerp(g.bfly, near && pk.z < 0.5 && !pk.carrier ? 0.25 : 0, 1 - Math.exp(-dt * 4));
  } else {
    glide(g.tx, g.ty, 9, 9);
    if (g.face != null) g.h += clamp(angWrap(g.face - g.h), -7 * dt, 7 * dt);
  }
  g.vx = lerp(g.vx || 0, (g.x - gx0) / dt, 1 - Math.exp(-dt * 10)); g.vy = lerp(g.vy || 0, (g.y - gy0) / dt, 1 - Math.exp(-dt * 10));
  // with the play at the far end he keeps himself busy: taps a post, stretches
  if (!g.scripted && !g.act && Math.abs(pk.x - gx) > 120 && rand() < dt * 0.08) {
    const tap = rand() < 0.6; g.act = tap ? 'tapPosts' : 'stretch'; g.actT = 0; g.actDur = rand() < 0.6 ? 1.4 : 2.4; g.actData = null;
  }
  // the glove going out to a shot, and the blocker: out in `dur`, held a moment, then let down
  if (g.reach) {
    const R = g.reach, k = (T - R.t0) / R.dur;
    g.gloveTarget = R.at; g.gloveW = easeOut(clamp(k, 0, 1));
    if (T > R.t0 + R.dur + R.hold && !g.gloveHold) g.reach = null;
  } else if (pk.held !== g && g.gloveW > 0 && !g.gloveHold) g.gloveW = Math.max(0, g.gloveW - dt * 1.5);
  if (g.block) {
    const R = g.block, k = (T - R.t0) / R.dur;
    g.blockTarget = R.at; g.blockW = easeOut(clamp(k, 0, 1));
    if (T > R.t0 + R.dur + R.hold) g.block = null;
  } else if (g.blockW > 0) g.blockW = Math.max(0, g.blockW - dt * 2.2);
  g.phase += dt * 0.3;
  if (g.act) { g.actT += dt / g.actDur; if (g.actT >= 1) { g.act = g.actHold ? g.act : null; if (!g.actHold) g.actT = 0; else g.actT = 1; } }
}

// The same goalie to run ahead: everything the step and the rig keep on him is replaced there,
// never changed in place, so a shallow copy is a copy.
export const goalieCopy = (g, cues) => ({ ...g, cues: cues && cues.length ? cues.slice().sort((a, b) => a.t - b.t) : null, reach: g.reach ? { ...g.reach } : null, block: g.block ? { ...g.block } : null });
