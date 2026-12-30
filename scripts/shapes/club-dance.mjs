// THE CLUB'S DANCING (client/game/js/panels/actor-club.js), for a dozen dancers in every step, held to:
//
//   - FEET. A foot that's down stays down and where it is (it may swivel on its ball), and no sole goes through the floor.
//   - DANCING. Everybody on the floor's own list carries their hips at 15 cm a second or more, which is what stood still with the
//     arms up fails; and each of the steps that's a step lifts a foot.
//   - A BODY WITH WEIGHT IN IT. The hips are never thrown about at more than about two g, no joint's a NaN, no knee goes
//     back on itself and no elbow either.
//   - THE BEAT. The hips are lowest on it for whoever bounces down, near enough.
//   - DANCERS DIFFER, in the same step at the same moment, and one eight isn't the last. The same dancer at the same moment is always the same.
//   - A CLIP IS A WHOLE NUMBER of the slot it's danced in, or it's stretched off the beat.
//   - THE STAND-IN DANCES TOO: the plain body that's drawn till the close-up figures load, and for the next room's people.
//     It stood the whole floor still with their arms down till 2026-12-30.
//
//   node scripts/shapes/club-dance.mjs [--report]
import { actorSkinAt, actorPoseJoints, ACTOR_CLIPS, ACTOR_BONES, ACTOR_IDLES, ACTOR_IDLE_SLOT, ACTOR_ROOM_CLIPS } from '../../client/game/js/panels/actor3d.js';
import { CLUB, CLUB_BEATS, dancerOf } from '../../client/game/js/panels/actor-club.js';
import { roomPeopleRecords } from '../../client/game/js/panels/oneworld-people.js';
import { FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';

const REPORT = process.argv.includes('--report'), fail = [], B = Object.fromEntries(ACTOR_BONES.map((n, i) => [n, i])), DEG = Math.PI / 180, BEAT = 60 / 124;
const SOLE = figureSole(), BALL = FIGURE_BONES[B.toeL][2][2];
const at = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]);
const die = (id) => (k) => { let h = Math.imul(id * 7919 + 13, 0x9E3779B1) ^ Math.imul(k, 0x85EBCA6B); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const who = (id) => ({ style: dancerOf(die(id)), seed: id * 1009 });
const look = (clip, b, dancer) => { let P = null; const S = actorSkinAt(clip, b / CLUB_BEATS, { dancer, post: (q) => { P = { r: q.r.slice(), root: q.root.slice() }; } }); return { S, P, J: actorPoseJoints(P) }; };
const FPS = 40, DT = 1 / FPS, STILL = /^club(Groove|Sway|Punter)$/;

for (const { name } of CLUB) {
  const crowd = /Punter/.test(name);
  let path = 0, steps = 0, most = 0, slip = 0, time = 0;
  for (let id = 0; id < 12; id++) {
    const d = who(id + CLUB.findIndex((c) => c.name === name) * 12), b0 = id * 32 + 3, N = Math.round(9 * BEAT * FPS);
    let p = null, q = null, up = { L: false, R: false };
    const low = [];
    for (let i = 0; i < N; i++) {
      const b = b0 + (i * DT) / BEAT, a = look(name, b, d), where = `${name}, dancer ${id} at ${(b % 16).toFixed(1)}`;
      if (a.S.some((m) => m.some((v) => !Number.isFinite(v)))) { fail.push(`${where}: a NaN`); break; }
      low.push([b, a.P.root[1]]);
      for (const s of ['L', 'R']) {
        const x = s === 'L' ? 0.095 : -0.095, pts = SOLE.map(([z, y]) => at(z > BALL ? a.S[B['toe' + s]] : a.S[B['foot' + s]], [x, y, z])), h = Math.min(...pts.map((v) => v[1]));
        if (h < -0.012) fail.push(`${where}: a foot ${(-h * 1000).toFixed(0)} mm through the floor`);
        if (a.P.r[B['shin' + s] * 3] < -0.01) fail.push(`${where}: a knee bent backwards`);
        if (a.P.r[B['farm' + s] * 3] > 0.01) fail.push(`${where}: an elbow bent backwards`);
        if (h > 0.02) { if (!up[s]) steps++; up[s] = true; } else up[s] = false;
        a['pts' + s] = pts; a['h' + s] = h;
        // down in both frames: whichever bit of the sole is on the floor hasn't moved
        if (p && h < 0.004 && p['h' + s] < 0.004) {
          const v = Math.min(...pts.map((v, j) => (v[1] < h + 0.004 ? Math.hypot(v[0] - p['pts' + s][j][0], v[2] - p['pts' + s][j][2]) / DT : 9)));
          slip = Math.max(slip, v);
          if (v > 0.16) fail.push(`${where}: a foot on the floor slides at ${(v * 100).toFixed(0)} cm/s`);
        }
      }
      if (p) { path += Math.hypot(...[0, 1, 2].map((k) => a.P.root[k] - p.P.root[k])); time += DT; }
      if (q) { const g = Math.hypot(...[0, 1, 2].map((k) => a.P.root[k] - 2 * p.P.root[k] + q.P.root[k])) / DT / DT; most = Math.max(most, g); if (g > 22) fail.push(`${where}: the hips are thrown at ${(g / 9.81).toFixed(1)} g`); }
      q = p; p = a;
    }
    // on the beat (a step on the spot, where nothing else moves the hips up and down)
    if (STILL.test(name) && !d.style.up) {
      const f = [0, 0]; for (const [b, y] of low.slice(0, Math.round(8 * BEAT * FPS))) { f[0] += y * Math.cos(2 * Math.PI * b); f[1] += y * Math.sin(2 * Math.PI * b); }
      const off = Math.atan2(-f[1], -f[0]) / (2 * Math.PI);
      if (Math.abs(off) > 0.2) fail.push(`${name}, dancer ${id}: goes down ${off.toFixed(2)} of a beat off it`);
    }
  }
  const v = (path / time) * 100;
  if (REPORT) console.log(name.padEnd(16), 'hips', v.toFixed(0).padStart(3), 'cm/s  steps', String(steps).padStart(3), ' most', (most / 9.81).toFixed(1), 'g  slip', (slip * 100).toFixed(1), 'cm/s');
  if (v < (crowd ? 8 : 15)) fail.push(`${name}: the hips only move ${v.toFixed(0)} cm a second: that's standing`);
  if (!STILL.test(name) && steps < 12 * 3) fail.push(`${name}: hardly a foot leaves the floor (${steps} in nine beats of twelve people)`);
}

// ── they differ, and so do two eights ──
const gap = (a, b) => ['handL', 'handR', 'head', 'chest'].reduce((s, n) => s + Math.hypot(...[0, 1, 2].map((k) => a[B[n]][k] - b[B[n]][k])), 0) / 4;
let same = 0, all = 0, eights = 0;
for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) { all++; if (gap(look('clubSide', 40.3, who(i)).J, look('clubSide', 40.3, who(j)).J) < 0.08) same++; }
for (let i = 0; i < 20; i++) eights += gap(look('clubGroove', 34, who(i)).J, look('clubGroove', 42, who(i)).J) / 20;
if (same / all > 0.12) fail.push(`${same} of ${all} pairs of dancers are doing the same thing`);
if (eights < 0.08) fail.push(`one eight is the last one again (${(eights * 100).toFixed(0)} cm between them)`);
{ const a = look('clubVine', 77.7, who(3)).P, b = look('clubVine', 77.7, who(3)).P; if (a.r.some((v, i) => v !== b.r[i])) fail.push('the same dancer at the same moment is two poses'); }
if (REPORT) console.log(`pairs alike ${same} of ${all}, one eight from the next ${(eights * 100).toFixed(0)} cm`);

// ── what's on the floor's lists ──
const dur = new Map(ACTOR_ROOM_CLIPS.map((c) => [c.name, c.dur]));
for (const kind of ['floorwork', 'pole', 'punter']) for (const [c] of ACTOR_IDLES[kind]) {
  if (!/^(club|dance)/.test(c)) continue;
  const n = ACTOR_IDLE_SLOT[kind] / dur.get(c);
  if (Math.abs(n - Math.round(n)) > 1e-6) fail.push(`${kind}: ${c} goes ${n.toFixed(2)} times into its slot, so it's off the beat`);
}
{ const L = ACTOR_IDLES.floorwork, w = L.reduce((s, c) => s + c[1], 0), on = L.filter((c) => /^(club|dance|stepTouch)/.test(c[0])).reduce((s, c) => s + c[1], 0); if (on / w < 0.7) fail.push(`only ${((100 * on) / w).toFixed(0)}% of the floor's list has steps in it`); }

// ── the plain body that stands in ──
{
  const flat = { L: { world: (u, v, h) => [u, h, v], r: [1, 0, 0], f: [0, 0, -1], bounds: [-5, 5, 0, 10], spec: {}, placed: [], solid: [], local: (p) => [p[0], p[2]] }, M: [1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1], gx: 0, gy: 0 };
  const who = ['floorwork', 'floorHot', 'pole', 'poleHot', 'floorwork', 'floorwork', null, 'guard'].map((manner, i) => ({ id: 'npc_in' + i, npc: true, posture: 'standing', at: [i - 4, 4], face: [0, 1], ...(manner ? { manner } : {}) }));
  const recs = roomPeopleRecords(flat, who), c = ACTOR_CLIPS.find((q) => q.name === 'crowdDance');
  if (recs.length !== who.length) fail.push(`stand-in: ${recs.length} of ${who.length} drawn`);
  recs.forEach((q, i) => { if ((q.clip === 'crowdDance') !== /^(floor|pole)/.test(who[i].manner || '')) fail.push(`stand-in: somebody on ${who[i].manner} is on ${q.clip}`); if (q.clip === 'crowdDance' && Math.abs(q.ph * 16 - Math.round(q.ph * 16)) > 1e-6) fail.push('stand-in: a dancer starts off the beat'); });
  if (new Set(recs.filter((q) => q.clip === 'crowdDance').map((q) => q.ph)).size < 4) fail.push('stand-in: the dancers are all at the same beat');
  if (!c || Math.abs(c.dur / BEAT - 16) > 1e-6) fail.push('stand-in: the dance is not sixteen beats');
  let hips = 0, was = null;
  for (let f = 0; f < 160; f++) { const J = actorPoseJoints((() => { let P; actorSkinAt('crowdDance', f / 160, { post: (q) => { P = { r: q.r.slice(), root: q.root.slice() }; } }); return P; })()), p = [J[B.pelvis][0], J[B.pelvis][2]]; if (was) hips += Math.hypot(p[0] - was[0], p[1] - was[1]); was = p; }
  if (hips / (c?.dur || 1) < 0.15) fail.push(`stand-in: the hips cover ${(100 * hips / (c?.dur || 1)).toFixed(0)} cm a second`);
  const tall = ACTOR_CLIPS.reduce((n, q) => n + q.frames, 0);
  if (tall > 2048) fail.push(`the crowd's clips are ${tall} frames, and its texture can only be 2048 high`);
}

if (fail.length) { const n = [...new Set(fail)]; console.log(`club-dance: ${n.length} problem(s)`); for (const f of n.slice(0, 25)) console.log('  ' + f); process.exit(1); }
console.log(`club-dance: ${CLUB.length} steps, twelve dancers each, on their feet and on the beat`);
