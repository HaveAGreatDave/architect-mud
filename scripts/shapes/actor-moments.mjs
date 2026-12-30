// Moments through the day (client/shared/npc-day.js, client/game/js/panels/actor-moments.js): every moment the day
// can ask for is a clip, the day is a pure function, and nobody is stuck in one humour or one move.
// (The clips' feet are actor-feet.mjs's, which checks every standing clip.)
import { npcDay, momentAt, phaseOf } from '../../client/shared/npc-day.js';
import { readFileSync } from 'node:fs';
import { MOMENT_MOVES, MOMENT_STAND_ONLY, MOMENT_STEPS, momentClip } from '../../client/game/js/panels/actor-moments.js';
import { ACTOR_ROOM_CLIPS, ACTOR_CLIPS, ACTOR_STAND_ACTS, actorSkinAt, actorStand } from '../../client/game/js/panels/actor3d.js';
import { finishArms, phoneDraw, keepArms, heldFrame, CLIP_HANDS } from '../../client/game/js/panels/gl/figure-reach.js';
import { FIGURE_BONE as BN, FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';
import { STANCES } from '../../client/game/js/panels/actor-stand.js';
import { figurePeople } from '../../client/game/js/panels/gl/room-people.js';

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

// THE MOVES THE LEGS ARE IN (MOMENT_STEPS), out of every stance and back to it, a frame at a time: a foot on the floor
// doesn't slide, one is always down, the hips don't lurch, no joint snaps, and they end as they began.
const REST = []; FIGURE_BONES.forEach(([, p, a], i) => { REST[i] = p < 0 ? a : a.map((v, k) => v + REST[p][k]); });
const SOLE = figureSole(), FPS = 60, REPORT = process.argv.includes('--report');
const soleOf = (S, s) => SOLE.map(([z, y]) => at(S[BN[(z > REST[BN.toeL][2] ? 'toe' : 'foot') + s]], [REST[BN['foot' + s]][0], y, z]));
const posed = (clip, p, A) => { let P; const S = actorSkinAt(clip, p, { post: (q) => { actorStand(q, A, clip); P = q; } }); return { S, P, L: soleOf(S, 'L'), R: soleOf(S, 'R') }; };
const FLOOR = Math.min(...posed('idle', 0, { name: 'easy', side: 'L', was: null, u: 1, fidget: 0, t: 0, width: 1, turn: 0, slack: 1, ph: 0 }).L.map((q) => q[1]));
const worst = {};
for (const move of Object.keys(MOMENT_STEPS)) for (const name of Object.keys(STANCES)) for (const side of ['L', 'R']) for (const hand of ['L', 'R']) for (const size of [1, 3]) {
  // (every stance and side, but not every mirror image of it at every size)
  if ((size === 1) !== (hand === side)) continue;
  const clip = momentClip(move, hand, size, false), what = `${clip} from ${name} ${side}`, A = { name, side, was: null, u: 1, fidget: 0, t: 5, width: 1, turn: 0, slack: 0.8, ph: 1 };
  let prev = null, first = null, slide = 0, hips = 0, snap = 0, snapAt = '';
  for (let f = 0; f <= 6 * 30; f++) {
    const q = posed(clip, Math.min(0.9999, f / (6 * 30)), A), low = { L: Math.min(...q.L.map((v) => v[1])), R: Math.min(...q.R.map((v) => v[1])) };
    first ??= q;
    if (Math.abs(Math.min(low.L, low.R) - FLOOR) > 0.006) { fail(`${what}: the lower foot is ${((Math.min(low.L, low.R) - FLOOR) * 1000).toFixed(0)} mm off the floor at ${f}`); break; }
    if (prev) {
      for (const s of ['L', 'R']) {
        const on = q[s].map((v, i) => [v, prev[s][i]]).filter(([a, b]) => a[1] - FLOOR < 0.004 && b[1] - FLOOR < 0.004);
        // (the middle of what's touching, so a foot turning on its ball turns about it)
        if (on.length) { const mid = (k, j) => on.reduce((x, e) => x + e[k][j], 0) / on.length; slide = Math.max(slide, Math.hypot(mid(0, 0) - mid(1, 0), mid(0, 2) - mid(1, 2)) * 30); }
      }
      hips = Math.max(hips, Math.hypot(...[0, 1, 2].map((k) => at(q.S[BN.pelvis], REST[BN.pelvis])[k] - at(prev.S[BN.pelvis], REST[BN.pelvis])[k])) * 30);
      for (const [b, i] of Object.entries(BN)) if (i < FIGURE_BONES.length) for (let k = 0; k < 3; k++) { let d = Math.abs(q.P.r[i * 3 + k] - prev.P.r[i * 3 + k]) * 30; if (d > 90) d = Math.abs(d - 2 * Math.PI * 30); if (d > snap && Number.isFinite(d)) { snap = d; snapAt = b; } }
    }
    prev = q;
  }
  const w = worst[move] ||= { slide: 0, hips: 0, snap: 0 };
  if (snap > w.snap) w.snapAt = snapAt;
  w.slide = Math.max(w.slide, slide); w.hips = Math.max(w.hips, hips); w.snap = Math.max(w.snap, snap);
  if (slide > 0.09) fail(`${what}: a foot on the floor slides at ${slide.toFixed(2)} m/s`);
  if (hips > 0.75) fail(`${what}: the hips go at ${hips.toFixed(2)} m/s`);
  if (snap > 11) fail(`${what}: ${snapAt} turns at ${snap.toFixed(1)} rad/s`);
  const back = Math.max(...[...first.P.r].map((v, i) => Math.abs(v - prev.P.r[i])));
  if (back > 0.03) fail(`${what}: ends ${(back * 57.3).toFixed(1)} degrees off where it began`);
}
if (REPORT) for (const [m, w] of Object.entries(worst)) console.log(m.padEnd(9), `slide ${w.slide.toFixed(3)} m/s  hips ${w.hips.toFixed(2)} m/s  fastest joint ${w.snap.toFixed(1)} rad/s (${w.snapAt})`);

// THE GAME ASKS FOR THEM: whoever draws a room's or a street's people has to say the hour and the time, or nobody has a
// day at all (2026-12-08 to 2026-12-30, neither did: gl/room-people.js roomFigRecs)
const src = (f) => readFileSync(new URL('../../client/game/js/panels/' + f, import.meta.url), 'utf8');
if (!/by = \{ hour: [^}]*now: Date\.now\(\), eye: /.test(src('freelook-view.js')) || !/roomFigRecs\(r\.L, shown, t, by\)/.test(src('freelook-view.js')) || !/figSend = [^\n]*\bby\b/.test(src('freelook-view.js'))) fail('freelook-view.js poses the room without the hour, the time and your eye');
if (!/roomFigRecs\(r\.L, ready, F\.t, F\.by\)/.test(src('glass/foot-worker.js'))) fail('foot-worker.js poses the room without the hour, the time and your eye');
if (!/figurePeople\(FRAME, bodies[^\n]*hour: [^\n]*now: Date\.now\(\)/.test(src('gl/street-hd.js'))) fail('street-hd.js poses the street without an hour and the time');

// AND THEY'RE SEEN: twelve people standing about, posed as a room poses them, over four minutes
const L0 = { world: (a, b, h) => [a, h, b], r: [1, 0, 0], f: [0, 0, 1], baseAt: () => 0 };
const crowd = (gap, face) => Array.from({ length: 6 }, (_, i) => [0, 1].map((j) => ({ id: `npc_pair${i}${j}`, sex: j ? 'male' : 'female', pose: 'stand', attitude: true, at: [i * 4, j * gap], yaw: face ? j * Math.PI : 0 }))).flat();
for (const a of ACTOR_STAND_ACTS) for (const c of [a.a, a.b]) if (!durs.has(c)) fail(`two people stood together: ${c} isn't a clip`);
{
  // two people facing each other look at each other; the same two back to back, or with a player for one, don't
  const heads = (bodies) => { let on = 0, n = 0; for (let k = 0; k < 160; k++) { const R = figurePeople(L0, bodies, 900 + k, { level: 'lite' }); R.forEach((r, i) => { const o = BN.head * 12, z = [r.rows[o + 2], r.rows[o + 10]], j = i ^ 1; n++; const to = [bodies[j].at[0] - bodies[i].at[0], bodies[j].at[1] - bodies[i].at[1]], c = (z[0] * to[0] + z[1] * to[1]) / (Math.hypot(...z) * Math.hypot(...to)); if (c > Math.cos(0.3)) on++; }); } return on / n; };
  const turned = crowd(1.2, true).map((b, i) => ({ ...b, yaw: b.yaw + 0.55 }));
  const together = heads(turned), players = heads(turned.map((b) => ({ ...b, player: true })));
  if (REPORT) console.log(`stood together: on each other ${(100 * together).toFixed(0)}% of the time, two players ${(100 * players).toFixed(0)}%`);
  if (together < 0.3) fail(`two people stood together look at each other ${(100 * together).toFixed(0)}% of the time`);
  if (players > 0.15) fail(`two players stood together are made to look at each other (${(100 * players).toFixed(0)}%)`);
}
if (fails) { console.error(`actor-moments: ${fails} failure(s)`); process.exit(1); }
