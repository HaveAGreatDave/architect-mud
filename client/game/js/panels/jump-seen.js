// SOMEBODY ELSE'S JUMP (docs/reference/glass-notes.md "Jumping on foot"). A jump is over in half a second and their place
// comes once a second on the street, or when they stop in a room, so a jump is a message of its own (`foot_jump`), sent
// once, as they land: where they left the ground, how high that was and how high they came down. The whole jump is
// played from that, by the sums their own view used (foot-jump.js).
//
// ⚠ IT PLAYS WHERE THEY LEFT THE GROUND, NOT WHEN IT'S HEARD. What you see of them is a second behind them, so a run and
// a jump over something, played as the message came, went up a tile short of it. A jump waits till the figure gets to
// the spot, or has gone close by it, or WAIT_S (longer in a room, where they walk to it from where they last stopped).
//
// ⚠ AND THE STREET DRAWS SEVERAL FRAMES FROM EACH BUILD OF ITS PEOPLE. A build comes about ten times a second, and the
// frames between carry everybody on in a straight line (gl/context.js liveActors), which took a jump up past its top and
// then down through the road. So the figure's record carries the jump (`hop`) and every frame works it out (hopDraw).
// `lead` starts one that many ms ahead, about as long as a build takes to be seen; one heard of later than that is
// played whole from when it's heard of (hopCarry), since a figure that's suddenly at the top of a jump looks like a fault.
//
// Used by the street (windshield.js and gl/context.js, in a worker or not) and by a room walked in GLASS (freelook-view.js).
import { hopAt } from './foot-jump.js';
import { leapPhase, leapClipOf, CROWD_LEAP, HOP_END } from './actor-jump.js';

const NEAR_M = 0.45, BY_M = 1.5, WAIT_S = 1.8, ROOM_WAIT_S = 4, KEEP = 3, STEP_ON_S = 0.12;

// `Q` is the caller's Map, id -> the jumps heard and not finished. `hop` is { x, y, z0, z1, lead, run, room, fall }: the
// spot in the caller's own units, heights in metres.
export function hopHeard(Q, id, hop, now) {
  const list = Q.get(id) || [];
  list.push({ ...hop, clip: leapClipOf(hop.lead), heard: now, t0: null, d: null, dt: now });
  // somebody running and jumping sends them faster than they're reached: the oldest still waiting goes
  while (list.length > KEEP) list.splice(list[0].t0 == null ? 0 : 1, 1);
  Q.set(id, list);
}

// A jump `s` seconds in: { z, clip, ph }, with no clip before it, nor once they're stood up out of it (`done`), which is
// at once if they `walk` on: the walk takes them, as it does you.
function hopPose(H, s, walk) {
  if (s < 0) return { z: H.z0 };
  const q = hopAt(H, s), ph = walk && q.down > STEP_ON_S ? null : leapPhase(q.part, q.down);
  return ph == null ? { z: q.z, done: true } : { z: q.z, clip: H.clip, ph };
}

// This frame of it, or null when they're on their feet. `far(x, y)` is how many metres the drawn figure is from a spot,
// `floor` how high the ground under it is drawn, metres. { z, z1 } is where their feet are and will be, `clip` and `ph` the
// body's once it has begun, and `H` the jump, begun at `H.t0` on the caller's clock (null while it waits).
export function hopNow(Q, id, now, far, { walking = false, floor = 0, lead = 0 } = {}) {
  const list = Q.get(id);
  while (list?.length) {
    const H = list[0];
    if (H.t0 == null) {
      const d = far(H.x, H.y), by = H.d != null && H.d < BY_M && d > H.d + 0.02;
      // how much nearer they'll be by the time it starts
      const on = lead && H.was != null && now > H.dt ? Math.max(0, (H.was - d) / (now - H.dt)) * lead : 0;
      H.d = H.d == null ? d : Math.min(H.d, d); H.was = d; H.dt = now;
      H.z0 = Math.max(floor, H.z0 || 0); H.z1 = Math.max(floor, H.z1 || 0);
      if (d - on > NEAR_M && !by && now - H.heard < (H.room ? ROOM_WAIT_S : WAIT_S) * 1000) return { z: H.z0, z1: H.z1, H: null };
      H.t0 = now + lead;
    }
    const q = hopPose(H, (now - H.t0) / 1000, walking);
    if (!q.done) return { z: q.z, z1: H.z1, clip: q.clip, ph: q.ph, H };
    list.shift();
  }
  if (list) Q.delete(id);
  return null;
}

// The jump as a figure's record carries it, plain data, since it crosses threads: begun at `at` on the wall clock, `per`
// metres to the record's unit of height. The rest of the record is what they're doing under it.
export const hopRecord = (H, at, per, walk) => ({ z0: H.z0, z1: H.z1, run: !!H.run, fall: !!H.fall, room: !!H.room, clip: H.clip, at, per, walk: !!walk });
// What a drawing thread keeps of it from one build's record of somebody to the next: `was` is what it kept last time, `r`
// the new record. { h, key, done }, or null when they aren't in one.
export function hopCarry(was, r, now) {
  const h = r.hop;
  if (h && was?.key !== h.at) return { key: h.at, h: { ...h, at: Math.max(h.at, now) }, done: false };
  if (!was || (was.done && !h)) return null;
  // the same jump, and a build that has already finished with it doesn't end it
  return { ...was, h: { ...was.h, walk: h ? h.walk : /^(walk|run)/.test(r.clip || '') } };
}
// And the record `r` as it is at `now` on the wall clock, on the close-up body's clip and the crowd's both, since either
// may draw them. Before and after it they're on their own (`clip`, `hdClip`). True once it's over.
export function hopDraw(r, now, h = r.hop, clip = r.clip, hdClip = r.hdClip) {
  const q = hopPose(h, (now - h.at) / 1000, h.walk);
  r.z = q.z / h.per; r.clip = q.clip ? CROWD_LEAP[q.clip] : clip; r.hdClip = q.clip || hdClip;
  if (q.clip) { r.ph = q.ph * HOP_END; r.hdPh = q.ph; r.clip2 = null; r.mix = 0; }
  return !!q.done;
}
