// Moments through the day (client/shared/npc-day.js, client/game/js/panels/actor-moments.js): every moment the day
// can ask for is a clip, the day is a pure function, and nobody is stuck in one humour or one move.
// (The clips' feet are actor-feet.mjs's, which checks every standing clip.)
import { npcDay, momentAt, phaseOf } from '../../client/shared/npc-day.js';
import { MOMENT_MOVES, MOMENT_STAND_ONLY, momentClip } from '../../client/game/js/panels/actor-moments.js';
import { ACTOR_ROOM_CLIPS, ACTOR_CLIPS, actorSkinAt } from '../../client/game/js/panels/actor3d.js';
import { finishArms, phoneDraw, keepArms, heldFrame, CLIP_HANDS } from '../../client/game/js/panels/gl/figure-reach.js';
import { FIGURE_BONE as BN } from '../../client/game/js/panels/figure.js';

let fails = 0;
const fail = (m) => { fails++; console.error('FAIL', m); };
const names = new Set(ACTOR_ROOM_CLIPS.map((c) => c.name));

for (const m of MOMENT_MOVES) for (const s of ['R', 'L']) for (const z of [1, 2, 3]) {
  if (!names.has(momentClip(m, s, z, false))) fail(`no clip ${momentClip(m, s, z, false)}`);
  if (!MOMENT_STAND_ONLY.has(m) && !names.has(momentClip(m, s, z, true))) fail(`no clip ${momentClip(m, s, z, true)}`);
}

const ids = Array.from({ length: 60 }, (_, i) => 'npc_' + (1000 + i));
const BLOCK = 4 * 60 * 1000, t0 = Date.UTC(2026, 11, 2);
const seen = new Set(), phases = new Set();
let slots = 0, moments = 0;
for (const id of ids) {
  let run = 0, last = null, longest = 0;
  for (let b = 0; b < 360; b++) { // a day at 4 minutes a block
    const now = t0 + b * BLOCK, hour = (b * 4) / 60;
    const d = npcDay(id, now, hour, id.endsWith('7') ? 'bar' : '');
    const d2 = npcDay(id, now, hour, id.endsWith('7') ? 'bar' : '');
    if (JSON.stringify(d) !== JSON.stringify(d2)) fail(`${id} day not pure at block ${b}`);
    phases.add(d.phase);
    run = d.humour === last ? run + 1 : 1; last = d.humour; longest = Math.max(longest, run);
    for (let s = 0; s < 24; s++) {
      slots++;
      const m = momentAt(id, d, b * 24 + s, s % 2 === 1, MOMENT_STAND_ONLY);
      if (!m) continue;
      moments++; seen.add(m.move);
      if (s % 2 === 1 && MOMENT_STAND_ONLY.has(m.move)) fail(`${id} sat doing ${m.move}`);
    }
  }
  // (tired through the small hours is two hours and more, which is right)
  if (longest > 45) fail(`${id} in one humour for ${longest} blocks running`);
}
for (const m of MOMENT_MOVES) if (!seen.has(m)) fail(`move ${m} never drawn`);
for (const p of ['small', 'waking', 'morning', 'midday', 'afternoon', 'evening', 'late', 'working']) if (!phases.has(p)) fail(`phase ${p} never reached`);
const share = moments / slots;
if (share < 0.1 || share > 0.4) fail(`moments are ${(share * 100).toFixed(1)}% of slots`);
if (phaseOf(3) !== 'small' || phaseOf(12, 'shop') !== 'working') fail('phaseOf');

// A PHONE COMES OUT OF A POCKET AND GOES BACK IN ONE (gl/figure-reach.js phoneDraw), in every clip that has one: none in
// the hand to start with, first and last seen at the hip, out in between, and the hand never jumps. The body is held
// still (one idle or sat pose under the phone's own clip is the caller's blend, room-people.js), so this is the reach's.
const at = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
const durs = new Map([...ACTOR_CLIPS, ...ACTOR_ROOM_CLIPS].map((c) => [c.name, c.dur || 6]));
for (const [clip, spec] of Object.entries(CLIP_HANDS)) {
  if (!spec?.phone) continue;
  if (!durs.has(clip)) { fail(`${clip} has a phone and isn't a clip`); continue; }
  const L = spec.side || 'R', s = L === 'L' ? 1 : -1, rest = clip.startsWith('sit') ? 'sit' : clip.startsWith('lie') ? 'lieBack' : 'idle';
  const dur = durs.get(clip), p0 = spec.win ? Math.max(0, spec.win[0] - 0.02) : 0, on = spec.win ? (spec.win[1] - p0) * dur : 3, id = 'gate-' + clip;
  let was = null, worst = 0, first = null, last = null, out = false;
  for (let i = 0; i <= (on + 2.4) * 60; i++) {
    const t = i / 60 - 0.5, go = t >= 0 && t < on, c = go ? clip : rest, p = go ? (p0 + t / dur) % 1 : 0;
    const draw = phoneDraw(id, c, p, t) || false, a = finishArms(actorSkinAt(c, p), { clip: c, phase: p, t, id, draw });
    keepArms(id, a.S);
    const hand = at(a.S[BN['hand' + L]], heldFrame('phone', s).c), hip = at(a.S[BN['thigh' + L]], [s * 0.172, 0.925, 0.05]);
    const off = Math.hypot(...hand.map((v, k) => v - hip[k])), holds = a.hold[L] === 'phone';
    if (i === 0 && holds) fail(`${clip}: a phone in the hand before it's been got out`);
    if (holds) { first ??= off; last = off; if (draw.q >= 1) out = true; }
    // (off the chest: a change of clip cuts here from one body to another, which the caller blends)
    const C = a.S[BN.chest], d = hand.map((v, k) => v - C[12 + k]), near = [0, 4, 8].map((o) => C[o] * d[0] + C[o + 1] * d[1] + C[o + 2] * d[2]);
    if (was && holds) worst = Math.max(worst, Math.hypot(...near.map((v, k) => v - was[k])) * 60);
    was = holds ? near : null;
  }
  if (!out) fail(`${clip}: the phone never got all the way out`);
  if (!(first < 0.12)) fail(`${clip}: the phone turned up ${(first * 100).toFixed(0)} cm from the pocket`);
  if (!(last < 0.12)) fail(`${clip}: the phone went ${(last * 100).toFixed(0)} cm from the pocket`);
  if (worst > 4.5) fail(`${clip}: the hand with the phone went at ${worst.toFixed(1)} m/s`);
}
if (fails) { console.error(`actor-moments: ${fails} failure(s)`); process.exit(1); }
