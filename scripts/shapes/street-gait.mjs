// street-gait: does anybody on the pavement walk in slow motion, or stand frozen mid-step?
//
//   node scripts/shapes/street-gait.mjs
//
// Runs glass/street-gait.js behind targets going at every speed the street pass gives them. The walk clip's phase is
// distance covered, so time spent in the clip while crawling is slow motion on screen. No DOM, no GPU.
import { m2t } from '../../client/shared/world-scale.js';
import { streetGaitFollow, gaitMoving, standClip, legMs, GAIT_V, GAIT_MIN, WALK_MS, RUN_ON } from '../../client/game/js/panels/glass/street-gait.js';

const problems = [];
const check = (ok, what) => { if (!ok) problems.push(what); };

// `speed` tiles a second for `secs`, then the target stops. Returns the longest crawl in the walk clip and the last gap.
function follow(speed, fps, secs = 20) {
  const h = {}; let now = 1000, slow = 0, worst = 0, px = 0, g = null, starts = 0, was = false;
  const dt = 1 / fps;
  for (let i = 0; i < (secs + 4) * fps; i++) {
    now += dt * 1000;
    const tx = Math.min(i * dt, secs) * speed;
    g = streetGaitFollow(h, tx, 0, now, false);
    const v = (g.x - px) / dt; px = g.x;
    slow = g.walking && v < GAIT_MIN * 0.95 ? slow + dt : 0;
    worst = Math.max(worst, slow);
    if (g.walking && !was) starts++;
    was = g.walking;
  }
  return { worst, gap: secs * speed - g.x, walking: g.walking, starts };
}
for (const fps of [5, 12, 60]) for (const k of [0.05, 0.1, 0.2, 0.35, 0.5, 0.7, 0.87]) {
  const r = follow(GAIT_V * k, fps);
  // starting and stopping pass through the slow speeds; more than that is a crawl
  check(r.worst < 0.75, `a target at ${k} of a walk, ${fps} fps: ${r.worst.toFixed(2)} s of slow-motion walking`);
  check(Math.abs(r.gap) < 0.004 && !r.walking, `a target at ${k} of a walk, ${fps} fps: never arrived (${r.gap.toFixed(3)})`);
  if (k >= 0.7) check(r.starts === 1, `a target at ${k} of a walk, ${fps} fps: stopped and started ${r.starts} times`);
}

// A unit sent after somebody (`run`): the server moves it a jump at a time, once a second, at `mps`. Once it's going it
// runs the whole way at an even pace, never dropping to the walk between jumps, and stands where it was put.
function chase(mps, fps, secs = 16) {
  const h = {}, dt = 1 / fps, jump = m2t(mps);
  let now = 1000, px = 0, g = null, starts = 0, was = false, lo = Infinity, hi = 0;
  for (let i = 0; i < (secs + 5) * fps; i++) {
    now += dt * 1000;
    const tx = Math.min(Math.floor(i * dt), secs) * jump;
    g = streetGaitFollow(h, tx, 0, now, false, true);
    const v = (g.x - px) / dt; px = g.x;
    if (g.running && !was) starts++;
    was = g.running;
    if (i * dt > 4 && i * dt < secs) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  }
  return { starts, lo: lo / jump, hi: hi / jump, gap: secs * jump - g.x, walking: g.walking, running: g.running };
}
for (const fps of [5, 12, 60]) {
  const r = chase(4.5, fps);
  check(r.starts === 1, `a unit running at 4.5 m/s, ${fps} fps: broke into a run ${r.starts} times`);
  check(r.lo > 0.85 && r.hi < 1.15, `a unit running at 4.5 m/s, ${fps} fps: its pace went from ${r.lo.toFixed(2)} to ${r.hi.toFixed(2)} of the server's`);
  check(Math.abs(r.gap) < 0.004 && !r.walking && !r.running, `a unit running at 4.5 m/s, ${fps} fps: never stood where it was put (${r.gap.toFixed(3)})`);
}
// and at a walk's pace it walks: nobody runs who isn't going faster than a walk could
check(chase(1.4, 60).starts === 0, 'a unit moved at a walking pace broke into a run');
check(m2t(2) > GAIT_V && RUN_ON > GAIT_V, 'the run starts under a walk');

// pinned against something with the walk still asked for
{
  const h = {}; let on = true;
  for (let i = 0; i < 30; i++) on = gaitMoving(h, 0, 1 / 60, true);
  check(!on, 'somebody pinned in place is still walking after half a second');
  check(gaitMoving(h, GAIT_V / 60, 1 / 60, true), 'somebody moving again is not walking');
}
// standing never shows a walk
const walks = new Set(['walk', 'walkSmoke']);
check(standClip('walk', walks) === 'idle' && standClip('walkSmoke', walks) === 'smoke' && standClip('phone', walks) === 'phone', 'a walk clip is shown standing');
// a leg goes at a walk from wherever on the pavement it sets off
for (const r0 of [-0.7, -0.4, 0, 0.4, 0.7]) {
  const v = (1 - r0) / (legMs(1, 0, r0, 0) / 1000);
  check(Math.abs(v * WALK_MS / 1000 - 1) < 0.01, `a leg set off from ${r0} goes at ${(v * WALK_MS / 1000).toFixed(2)} of a walk`);
}

if (problems.length) { console.error(`✗ street-gait: ${problems.length} problem(s)`); for (const p of problems) console.error('  - ' + p); process.exit(1); }
console.log('✓ street-gait: people walk at a pace or stand, at any frame rate, and nobody stands in a walk clip.');
