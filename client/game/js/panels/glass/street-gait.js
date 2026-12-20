// STREET GAIT: how a person on the pavement gets to where the pass wants them, and whether they're stepping.
//
// Their walk clip's phase is the distance they've covered (windshield.js streetActorPose), so the feet never slide.
// The other side of that is that somebody drawn in a walk clip while hardly moving plays it in slow motion, and
// somebody not moving at all is frozen mid-step. So nobody creeps: they go at a walker's pace or they stand, and
// standing never shows a walk clip. scripts/shapes/street-gait.mjs holds it. Speeds are tiles a second, times ms.

import { m2t } from '../../../../shared/world-scale.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const WALK_MS = 15000;   // one tile at a walk: the server's NPC tick (the long note is in windshield.js)
export const GAIT_V = 1000 / WALK_MS * 1.15, GAIT_ACC = GAIT_V * 1.6, GAIT_ON = GAIT_V * 0.3, GAIT_OFF = GAIT_V * 0.12;
// Slower than GAIT_MIN behind something still moving isn't a walk: they stop, and set off again once it's GAIT_GO
// ahead (about a step). GAIT_CREEP is how fast a target has to be going to count as moving.
export const GAIT_MIN = GAIT_V * 0.55, GAIT_GO = 0.04, GAIT_CREEP = 0.002;

// RUNNING (`run`: a unit sent after somebody, plugins/streetfoes respondStep). The server moves it once a second
// (STREETFOE_TUNE.RESPOND_MS, about 4.5 m/s), so the target jumps a few metres at a time. A runner chasing that at a
// fixed top speed caught each jump up, slowed and set off again. Instead it goes at the pace measured between the
// jumps, a little faster the further behind it is (RUN_LEAD_S of that pace is about the gap it settles at), up to
// RUN_TOP. `running` is its speed over RUN_ON, and back under RUN_OFF to walk: people change from a walk to a run at
// about 2 m/s. Speeds in tiles a second.
export const RUN_ON = m2t(2.3), RUN_OFF = m2t(1.8), RUN_TOP = m2t(7), RUN_ACC = m2t(3.5), RUN_LEAD_S = 1.3;
// how much faster for being behind, and the least and most of the measured pace it goes at
const RUN_K = [0.85, 0.15, 1.3];

// A street figure's drawn position chasing where the feed, street life and the kit walk put them, at a walker's
// pace with eased acceleration. `walking` comes from the speed it actually moves at, with a gap between starting
// and stopping so nobody flickers between clips. A jump of over a tile (a recentre, a slide) snaps. `fast` lets a
// door walk, which is timed already, go at up to a brisk 1.8×. `run` is RUNNING, above.
export function streetGaitFollow(h, tx, ty, now, fast, run = false) {
  let F = h.fol;
  if (!F || Math.hypot(tx - F.x, ty - F.y) > 1.2) F = h.fol = { x: tx, y: ty, v: 0, t: now, w: false, dx: 0, dy: 0, tx, ty, tv: 0, up: false, hold: false, rx: tx, ry: ty, rt: now, sv: 0, run: false };
  // a street built a few times a second still walks at full pace
  const dt = clamp((now - F.t) / 1000, 0, 0.25); F.t = now;
  if (dt > 0) { F.tv += (Math.hypot(tx - F.tx, ty - F.ty) / dt - F.tv) * Math.min(1, dt * 8); F.tx = tx; F.ty = ty; }
  // the pace the target goes at, measured between its jumps (a jump sooner than 0.25 s after the last isn't a tick);
  // still for 1.6 s, it's stopped
  if (tx !== F.rx || ty !== F.ry) {
    const st = (now - F.rt) / 1000;
    if (st > 0.25) { const sp = Math.hypot(tx - F.rx, ty - F.ry) / st; F.sv = F.sv ? F.sv * 0.4 + sp * 0.6 : sp; }
    F.rx = tx; F.ry = ty; F.rt = now;
  } else if (now - F.rt > 1600) F.sv = 0;
  const ex = tx - F.x, ey = ty - F.y, d = Math.hypot(ex, ey), creeping = F.tv > GAIT_CREEP;
  // (with no pace measured yet, or stopped, a runner closes the last of the gap at a brisk walk's pace, and one that
  // isn't running yet at a pace under a run's)
  const vmax = run ? (F.sv > 0 ? clamp(F.sv * clamp(RUN_K[0] + RUN_K[1] * d / (F.sv * RUN_LEAD_S), RUN_K[0], RUN_K[2]), GAIT_V, RUN_TOP) : GAIT_V * (F.run ? 1.8 : 1.5))
    : GAIT_V * (fast ? 1.8 : 1);
  const acc = run ? RUN_ACC : GAIT_ACC;
  // the speed that arrives without overshoot (v² = 2·a·d), no faster than a walk, and nothing for a hair's gap
  let want = d < 0.002 ? 0 : Math.min(vmax, Math.sqrt(2 * acc * d));
  if (!creeping || d > GAIT_GO) F.hold = false;
  else if (Math.min(F.v, dt > 0 ? d / dt : F.v) < GAIT_MIN && (F.up || F.v < GAIT_OFF || want <= F.v)) F.hold = true;
  if (F.hold) want = 0;
  F.v += clamp(want - F.v, -acc * 1.5 * dt, acc * dt);
  F.up = F.v >= GAIT_MIN || (F.up && F.v > GAIT_OFF);
  const step = Math.min(d, F.v * dt);
  if (d > 1e-6) { F.x += ex / d * step; F.y += ey / d * step; F.dx = ex; F.dy = ey; }
  if (d < 1e-6) F.v = 0;
  F.w = F.w ? F.v > GAIT_OFF : F.v > GAIT_ON;
  F.run = run && F.w && (F.run ? F.v > RUN_OFF : F.v > RUN_ON);
  return { x: F.x, y: F.y, walking: F.w, running: F.run, dx: F.dx, dy: F.dy };
}

// Whether somebody said to be walking is covering ground, off where they're drawn: pinned against a hedge or a wall
// with the walk still asked for, they stand after STALL_MS. `d` is how far they came this frame.
const STALL_MS = 250, STALL_V = GAIT_V * 0.15;
export function gaitMoving(h, d, dt, walking) {
  if (!walking) { h.stall = 0; return false; }
  if (dt > 0) h.stall = d / dt < STALL_V ? (h.stall || 0) + dt * 1000 : 0;
  return !(h.stall > STALL_MS);
}

// What somebody standing plays when what they're at is a walk (waiting at the kerb half way through a leg, in a lift).
export const standClip = (clip, walks) => (walks.has(clip) ? (clip === 'walkSmoke' ? 'smoke' : 'idle') : clip);

// How long a leg takes: by the ground they're drawn covering, which isn't the tiles between when they set off from
// somewhere along the pavement (`r0x, r0y`, street-life.js streetLifeLeg). Timed by the tiles, somebody stood at the
// far end of theirs took the whole 15 s over the last few metres.
export function legMs(dx, dy, r0x = 0, r0y = 0) {
  return Math.max(600, Math.hypot(dx - r0x, dy - r0y) * WALK_MS);
}
