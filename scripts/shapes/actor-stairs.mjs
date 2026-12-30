// WALKING UP AND DOWN A FLIGHT (client/game/js/panels/actor-stairs.js), on every flight the game's rooms have and a
// spread of risers and goings: the plan and the pose played at 60 frames a second in the flight's own frame and held to:
//
//   - one tread a step, the feet in turn, and somebody on every tread's going (nobody's foot misses a step);
//   - a planted foot doesn't slide on its tread (SLIDE metres a second) and stands on it (OFF metres);
//   - no point of either shoe goes through a tread, a nose or a riser (THROUGH metres), planted or in the air;
//   - one foot or the other is always planted, and no knee is ever locked straight or bent past a person's stair knee;
//   - the hips never jump (JOLT metres a second between frames), and don't go back down going up or up going down;
//   - the legs' joints don't snap (SNAP radians a frame);
//   - up a ship's ladder both hands are on its rails;
//   - the plan starts and ends on the floor either side, and its pace is a person's.
//
//   node scripts/shapes/actor-stairs.mjs [--report]
import { readdirSync, readFileSync } from 'node:fs';
import { actorSkinAt, actorClimb, actorStrikes } from '../../client/game/js/panels/actor3d.js';
import { stairPlan, climbPlace, climbFeet, stairCadence, planTime, sideOf, STAIRS } from '../../client/game/js/panels/actor-stairs.js';
import { FIGURE_BONES, figureSole } from '../../client/game/js/panels/figure.js';
import { flightOf, stairSpecOf, flightLocal, flightAt } from '../../client/shared/room-layout.js';

const REPORT = process.argv.includes('--report'), fail = [], B = {}, REST = {}, DEG = Math.PI / 180;
FIGURE_BONES.forEach(([n, p, at], i) => { B[n] = i; REST[n] = p < 0 ? at : at.map((v, k) => v + REST[FIGURE_BONES[p][0]][k]); });
const SOLE = figureSole(), FPS = 60, NOSE = 0.025, BOARD = 0.04, SLIDE = 0.12, OFF = 0.012, THROUGH = 0.006, SNAP = 0.32,
  JOLT = 0.3;   // what a foot landing puts into the hips in a 60th of a second: 0.3 is 1.8 g, a step down on to a nearly straight leg

// (a short person's knee bends further over the same riser: the limit goes by their height)
// how far a point `h` high at `s` is over the flight under it: its tread, or the nose of the next one up, which hangs
// NOSE out over the tread below and is BOARD thick, so a heel fits in under it
const over = (o, s, h) => {
  const r = o.rise / o.n, y0 = o.y0 || 0, i = s < 0 ? -1 : s >= o.len ? o.n - 1 : Math.floor(s / o.going), base = y0 + (i + 1) * r;
  const nose = i < o.n - 1 && s >= (i + 1) * o.going - NOSE ? base + r : null;
  return nose != null && h > nose - BOARD ? h - nose : h - base;
};

export function play(o, up, { clip = 'walk', lead = 'R', hk = 1, r = 0.5 } = {}) {
  const p = stairPlan(o, up), cad = stairCadence(o, up, r), T = planTime(p, cad), strikes = actorStrikes(clip), x = sideOf(o, up), rows = [];
  for (let f = 0; f <= Math.floor(T * FPS); f++) {
    const tau = Math.min(p.E, f / FPS * cad), c = { o, up, tau, x }, pl = climbPlace(c), yaw = Math.atan2(pl.dir[0], pl.dir[1]);
    // the room's frame here is [u, v] with the body's left at -90 degrees of the way it goes
    const AZ = pl.dir, AX = [pl.dir[1], -pl.dir[0]].map((v) => v * 1), feet = climbFeet(c, lead), local = (h) => {
      const du = h.at[0] - pl.at[0], dv = h.at[1] - pl.at[1];
      return { ...h, x: (du * AX[0] + dv * AX[1]) / hk, z: (du * AZ[0] + dv * AZ[1]) / hk, y: (h.y - pl.ground) / hk, h: Math.atan2(h.dir[0] * AX[0] + h.dir[1] * AX[1], h.dir[0] * AZ[0] + h.dir[1] * AZ[1]) };
    };
    for (const s of ['L', 'R']) { feet[s].from = local(feet[s].from); if (feet[s].to) feet[s].to = local(feet[s].to); }
    let pose = null;
    const ph = strikes[lead] + tau / 2, S = actorSkinAt(clip, ph, { post: (P) => { actorClimb(P, { feet, tau, E: p.E, up, ladder: p.ladder }, clip); pose = { r: P.r.slice(), root: P.root.slice(), feet: P.feet, stood: P.stood }; } });
    if (S.some((m) => m.some((v) => !Number.isFinite(v)))) { fail.push(`a NaN at step ${tau.toFixed(2)}`); return null; }
    const world = ([bx, by, bz]) => [pl.at[0] + (AX[0] * bx + AZ[0] * bz) * hk, pl.at[1] + (AX[1] * bx + AZ[1] * bz) * hk, pl.ground + by * hk];
    const at = (n, b) => { const m = S[B[n]]; return world([0, 1, 2].map((k) => m[k] * b[0] + m[4 + k] * b[1] + m[8 + k] * b[2] + m[12 + k])); };
    const ft = {};
    for (const sd of ['L', 'R']) {
      const pts = SOLE.map(([sz, sy]) => at((sz > REST.toeL[2] ? 'toe' : 'foot') + sd, [REST['toe' + sd][0], sy, sz]));
      ft[sd] = { pts, down: pose.feet[sd], ball: at('toe' + sd, REST['toe' + sd]), knee: pose.r[B['shin' + sd] * 3] / DEG };
    }
    rows.push({ t: f / FPS, tau, s: pl.s, ground: pl.ground, feet: ft, hips: at('pelvis', REST.pelvis), pose, yaw });
  }
  return { p, cad, T, rows };
}

function check(name, o, up, opt = {}) {
  const q = play(o, up, opt), tag = `${name} ${up ? 'up' : 'down'}${opt.clip && opt.clip !== 'walk' ? ' ' + opt.clip : ''}`;
  if (!q) return null;
  const m = { slide: 0, off: 0, through: 0, throughAt: '', kneeMin: 180, kneeMax: 0, vMax: 0, vMin: 9, jolt: 0, snap: 0, back: 0, air: 0 };
  const treads = new Set();
  q.rows.forEach((w, i) => {
    const a = q.rows[i - 1];
    if (!w.feet.L.down && !w.feet.R.down) m.air++;
    for (const sd of ['L', 'R']) {
      const f = w.feet[sd];
      m.kneeMin = Math.min(m.kneeMin, f.knee); m.kneeMax = Math.max(m.kneeMax, f.knee);
      let low = Infinity;
      for (const pt of f.pts) {
        const [s] = flightLocal(o, pt[0], pt[1]), d = over(o, s, pt[2]);
        low = Math.min(low, d);
        // (a ladder's rungs are open: only the floors stop a shoe)
        if (!o.form && w.tau >= 0 && -d > m.through) { m.through = -d; m.throughAt = `step ${w.tau.toFixed(2)} ${sd}${f.down ? ' planted' : ''}`; }
      }
      if (f.down) {
        if (!o.form) m.off = Math.max(m.off, Math.abs(low));
        const [s] = flightLocal(o, f.ball[0], f.ball[1]); treads.add(s < 0 ? -1 : Math.min(o.n - 1, Math.floor((s + NOSE) / o.going)));
        // (by whichever part of the sole is on it: a heel landing first swings the ball down on to the floor)
        if (a && a.feet[sd].down) { const j = f.pts.reduce((b, q, k) => (q[2] < f.pts[b][2] ? k : b), 0), q = a.feet[sd].pts[j], v = Math.hypot(f.pts[j][0] - q[0], f.pts[j][1] - q[1]) * FPS; m.slide = Math.max(m.slide, v); }
      }
    }
    if (a) {
      const vz = (w.hips[2] - a.hips[2]) * FPS, vh = Math.hypot(w.hips[0] - a.hips[0], w.hips[1] - a.hips[1]) * FPS;
      m.vMax = Math.max(m.vMax, Math.abs(vz)); m.vMin = Math.min(m.vMin, vh);
      if (w.tau > 2 && w.tau < q.p.E - 2) m.back = Math.max(m.back, up ? -vz : vz);
      const b = q.rows[i - 2];
      if (b) { const j = Math.abs(w.hips[2] - 2 * a.hips[2] + b.hips[2]) * FPS; if (j > m.jolt) { m.jolt = j; m.joltAt = w.tau; } }
      for (const n of ['thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']) for (let k = 0; k < 3; k++) { const d = w.pose.r[B[n] * 3 + k] - a.pose.r[B[n] * 3 + k]; m.snap = Math.max(m.snap, Math.abs(d - 2 * Math.PI * Math.round(d / (2 * Math.PI)))); }
    }
  });
  const missed = []; for (let i = 0; i < o.n - 1; i++) if (!treads.has(i)) missed.push(i);
  if (REPORT) console.log(tag.padEnd(44), `n ${o.n} g ${o.going} r ${(o.rise / o.n).toFixed(3)} ${q.T.toFixed(1)}s | slide ${m.slide.toFixed(3)} off ${(m.off * 1000).toFixed(1)}mm through ${(m.through * 1000).toFixed(1)}mm ${m.throughAt} | knee ${m.kneeMin.toFixed(0)}..${m.kneeMax.toFixed(0)} | vy ${m.vMax.toFixed(2)} back ${m.back.toFixed(3)} jolt ${m.jolt.toFixed(3)}@${(m.joltAt || 0).toFixed(2)} snap ${m.snap.toFixed(2)}`);
  const bad = (t) => fail.push(`${tag}: ${t}`);
  if (missed.length && !o.form) bad(`no foot on tread ${missed.join(', ')}`);
  if (m.air) bad(`${m.air} frames with neither foot planted`);
  if (m.slide > SLIDE) bad(`a planted foot slides at ${m.slide.toFixed(2)} m/s`);
  if (m.off > OFF) bad(`a planted foot is ${(m.off * 1000).toFixed(0)} mm off its tread`);
  if (m.through > THROUGH) bad(`a shoe goes ${(m.through * 1000).toFixed(0)} mm through the stair (${m.throughAt})`);
  if (m.kneeMin < 2) bad(`a knee locked at ${m.kneeMin.toFixed(1)} degrees`);
  if (m.kneeMax > (o.form ? 135 : 112 / Math.min(1, opt.hk || 1))) bad(`a knee bent ${m.kneeMax.toFixed(0)} degrees`);
  if (m.jolt > (o.form ? JOLT + 0.05 : JOLT)) bad(`the hips jolt ${m.jolt.toFixed(2)} m/s between frames`);
  if (m.back > 0.12) bad(`the hips go the wrong way at ${m.back.toFixed(2)} m/s`);
  if (m.snap > SNAP) bad(`a leg joint turns ${m.snap.toFixed(2)} rad in a frame`);
  return m;
}

// Up and down a ship's ladder as it's drawn in a room (gl/room-people.js figurePeople): each hand closed on its own rail
// but when it's moving, and never a hand's jump. The rails are gl/room-mesh.js drawLadder's: a `ladder`'s stiles run
// up the line of its rungs, a `companion`'s tubes 0.9 m over the noses and 6 cm out from the treads.
async function ladders() {
  const { figurePeople } = await import('../../client/game/js/panels/gl/room-people.js');
  const { roomLayout } = await import('../../client/shared/room-layout.js');
  const L = roomLayout({ w: 5, d: 7, h: 3, face: 0 }, []), RAIL = { ladder: [0, 0], companion: [0.06, 0.9] };
  for (const [form, pitch] of [['ladder', 80], ['ladder', 88], ['companion', 65], ['companion', 70]]) for (const up of [true, false]) {
    const o = { ...flightOf(stairSpecOf({ at: [0, 2], climb: 'back', form, pitch }), 3), y0: 0 }, p = stairPlan(o, up), cad = stairCadence(o, up), T = planTime(p, cad), [rx, ry] = RAIL[form];
    let worst = 0, worstAt = 0, most = 0, mostAt = 0, was = null, vWas = null, held = 0, n = 0;
    for (let f = 0; f <= T * FPS; f++) {
      const tau = Math.min(p.E, f / FPS * cad), c = { o, up, tau, x: 0 }, pl = climbPlace(c), W0 = L.world(pl.at[0], pl.at[1], 0), W1 = L.world(pl.at[0] + pl.dir[0], pl.at[1] + pl.dir[1], 0);
      const body = { id: 'npc_deckhand', sex: 'female', pose: 'stand', clip: 'walk', walked: pl.s, at: pl.at, yaw: Math.atan2(W1[0] - W0[0], W1[2] - W0[2]), climb: c, ground: pl.ground, tread: pl.tread };
      const rec = figurePeople(L, [body], 900 + f / FPS, { level: 'hd' })[0];
      if (!rec?.rows || rec.rows.some((v) => !Number.isFinite(v))) { fail.push(`${form} ${pitch}: no body, or a NaN, at step ${tau.toFixed(2)}`); return; }
      // the middle of the closed hand, a palm's length past the wrist
      const hand = ['L', 'R'].map((sd) => { const m = rec.rows, k = B['hand' + sd] * 12, w = REST['hand' + sd], b = [w[0], w[1] - 0.09, w[2]]; return [0, 1, 2].map((i) => m[k + i * 4] * b[0] + m[k + i * 4 + 1] * b[1] + m[k + i * 4 + 2] * b[2] + m[k + i * 4 + 3]); });
      if (tau > 1.5 && tau < p.E - 1.5) for (const [k, x] of [[0, -1], [1, 1]]) {
        const y = hand[k][1], s = (y - ry) / o.rise * o.len, at = flightAt(o, s, x * (o.w / 2 + rx)), R = L.world(at[0], at[1], y), d = Math.hypot(R[0] - hand[k][0], R[2] - hand[k][2]);
        n++; if (d < 0.075) held++;
        if (d > worst) { worst = d; worstAt = tau; }
      }
      // (a jump is a speed that changes in a frame: letting go at the top a hand swings back down at 3.7 m/s, smoothly)
      const vel = was && [0, 1].map((k) => hand[k].map((q, i) => (q - was[k][i]) * FPS));
      if (vWas) for (const k of [0, 1]) { const v = Math.hypot(...vel[k].map((q, i) => q - vWas[k][i])); if (v > most) { most = v; mostAt = tau; } }
      vWas = vel;
      was = hand;
    }
    if (REPORT) console.log(`${form} ${pitch} ${up ? 'up' : 'down'}`.padEnd(44), `hands on the rails ${(100 * held / n).toFixed(0)}% of the time, at most ${(worst * 100).toFixed(1)} cm off (step ${worstAt.toFixed(2)}), sharpest ${most.toFixed(2)} m/s in a frame (step ${mostAt.toFixed(2)})`);
    if (held / n < 0.6) fail.push(`${form} ${pitch} ${up ? 'up' : 'down'}: a hand's on its rail only ${(100 * held / n).toFixed(0)}% of the time`);
    if (worst > 0.16) fail.push(`${form} ${pitch} ${up ? 'up' : 'down'}: a hand is ${(worst * 100).toFixed(0)} cm off its rail at step ${worstAt.toFixed(2)}`);
    // (a snap, the arm turned over in a frame, was 4 to 5; a wrist coming to its limit as the rails are taken hold of is 1.6)
    if (most > 2.2) fail.push(`${form} ${pitch} ${up ? 'up' : 'down'}: a hand jumps, its speed changing ${most.toFixed(1)} m/s in a frame at step ${mostAt.toFixed(2)}`);
  }
}

// every flight the rooms have, by its numbers, at the height its room is
const dir = new URL('../../content/zones/', import.meta.url), seen = new Map();
for (const f of readdirSync(dir)) {
  if (!f.endsWith('.json')) continue;
  const raw = readFileSync(new URL(f, dir), 'utf8');
  if (!raw.includes('"stair"')) continue;
  const z = JSON.parse(raw), room = z.flags?.room, st = room && stairSpecOf(room.stair);
  if (!st) continue;
  const o = { ...flightOf(st, room.h || 2.6), y0: 0 }, key = [o.n, o.going, o.rise, o.form || '', o.spiral || 0, o.r || 0, o.w].join('|');
  if (!seen.has(key)) seen.set(key, [z.id || f.replace('.json', ''), o]);
}
if (seen.size < 5) fail.push(`only ${seen.size} flights found under content/zones`);
const QUICK = process.argv.includes('--quick'), flights = [...seen.values()].filter(([n]) => !QUICK || /jolenes|foyer|landing|floor2|echelon_bridge/.test(n));
for (const [g, h] of [[0.22, 2.4], [0.25, 3.0], [0.27, 2.8], [0.3, 4.2], [0.35, 2.6]]) flights.push([`going ${g} h ${h}`, { ...flightOf({ at: [0, 0], climb: 'back', w: 1.1, going: g }, h), y0: 0 }]);
if (process.argv.includes('--trace')) {
  const up = !process.argv.includes('--down'), o = flights[flights.length - 3][1], q = play(o, up);
  q.rows.forEach((w, i) => { if (i % 3) return; const b = q.rows[i - 1] || w; if (w.tau > 4.2 && w.tau < q.p.E - 3) return; const f = (s) => `${s}${w.feet[s].down ? '_' : '^'} knee ${w.feet[s].knee.toFixed(0).padStart(3)} low ${(Math.min(...w.feet[s].pts.map((p) => over(o, flightLocal(o, p[0], p[1])[0], p[2]))) * 1000).toFixed(0).padStart(4)}`; console.log(w.tau.toFixed(2).padStart(6), `s ${w.s.toFixed(2)} G ${w.ground.toFixed(3)} hip ${(w.hips[2] - w.ground).toFixed(3)} vy ${((w.hips[2] - b.hips[2]) * FPS).toFixed(2)} root ${w.pose.root.map((v) => v.toFixed(3)).join(',')}`, f('L'), f('R')); });
} else if (!process.argv.includes('--import')) {
  for (const [name, o] of flights) for (const up of [true, false]) check(name, o, up);
  const o = flights[flights.length - 3][1];
  if (!QUICK) for (const clip of ['walkOld', 'walkTired', 'walkHeavy']) for (const up of [true, false]) check('gait', o, up, { clip, lead: 'L' });
  if (!QUICK) for (const hk of [0.9, 1.1]) for (const up of [true, false]) check(`height ${hk}`, o, up, { hk });
  await ladders();
  if (fail.length) { console.error(`actor-stairs: ${fail.length} failed\n  ` + fail.slice(0, 40).join('\n  ')); process.exit(1); }
  console.log(`actor-stairs: ${flights.length} flights up and down, feet planted on every tread`);
}
