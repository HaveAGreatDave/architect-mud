// TURNING ON THE SPOT. Somebody stood still who's asked to face another way doesn't swivel like a turntable: the eyes,
// head and chest go first, and if it's far enough the feet step round under them, one at a time, each lifted, carried
// and planted (docs/proposals/animation-blending.md step 6).
//
//   - Up to TURN.most off their feet, only the upper body turns: the spine, chest and neck share it (`tw`), and the feet
//     stay where they are. A turn like that held for a few seconds (TURN.hold, by their id) is stepped out after all, as
//     anybody shuffles round to who they're talking to.
//   - Past it the feet come round. The foot on the side they're turning to leads; no foot goes more than TURN.step
//     ahead of the other, so 60 degrees is two steps, 120 is three and 180 is four. The hips face halfway between the
//     feet, so each thigh turns in its socket by half the gap and never past what a hip gives.
//   - The chest gets there before the hips do: it's sprung to the new facing at once and held to TURN.twist off the
//     hips, so through a long turn the shoulders lead the feet round.
//   - Walking, the feet are the gait's: the body's heading follows the path on a short spring, so a corner is turned
//     through and not snapped, and stopping, they come to rest and then turn to face.
//
// Everything is worked out from the facing asked for, the last one, and the clock since it changed: the steps are a
// list of times made when the change is seen, and the springs are closed forms read at `t`, never stepped a frame at a
// time. So a frame rate changes nothing, a body drawn twice in a frame gets the same answer, and two people watching
// see the same turn.
//
// Two halves. turnNow is the plan: no rig, just angles. turner(K) lays the plan's feet on a pose (actor-plant.js
// replant, by its `spins`); gl/room-people.js figurePeople runs both for anybody standing, so rooms, the street's
// close-ups and the Figure Lab all turn alike. scripts/shapes/actor-turn.mjs is the gate.
const DEG = Math.PI / 180, TAU = Math.PI * 2;
export const TURN = {
  on: true,
  most: 35 * DEG,        // further than this off their feet, the feet come round now
  settle: 14 * DEG,      // further than this for `hold` seconds, they come round then
  hold: [2.2, 4.4],      // seconds, by their id
  near: 10 * DEG,        // a change smaller than this doesn't restart that wait
  step: 70 * DEG,        // the most one foot is turned ahead of the other
  lead: 0.18,            // seconds the head and chest go before the first foot lifts
  stop: 0.55,            // seconds after a walk ends before they turn to face (the stop's own steps come first)
  s: [0.3, 0.46],        // a step's time: a small one, a full one
  gap: 0.03,             // both feet down between steps
  lift: [0.018, 0.05],   // how high the foot comes, metres: a small step, a full one
  twist: 58 * DEG,       // the most the chest is turned off the hips
  half: 0.13,            // the chest's spring, half-life in seconds
  walkHalf: 0.11,        // a walker's heading
  shift: 0.85,           // how much of the way the hips go with the feet's middle
  lean: 0.22,            // how far onto the standing foot while the other's in the air (share of the gap between them)
  dip: 0.012,            // metres the hips come down mid-step
};
if (typeof globalThis !== 'undefined') globalThis.__turn = TURN;

const short = (a) => a - TAU * Math.round(a / TAU);
// a critically damped spring's offset `o` ({ x, v, t }) read at time t: Holden's exact decay (client/shared/inertia.js)
function springAt(o, t, half) {
  const y = (2 * Math.LN2) / half, tau = Math.max(0, t - o.t), e = Math.exp(-y * tau), j = o.v + o.x * y;
  return [e * (o.x + j * tau), e * (o.v - j * y * tau)];
}
const nudge = (o, t, half, by) => { const [x, v] = springAt(o, t, half); o.x = x + by; o.v = v; o.t = t; };

export const turnState = () => ({ t: null });

// The steps that bring feet at headings `a` ({ L, R }, radians, unwrapped) round to `to`, the first lifting at `t0`.
// The foot furthest behind goes next (the one on the side they're turning to, when they're level).
function planSteps(a0, to, t0) {
  const a = { L: a0.L, R: a0.R }, out = [], sg = Math.sign(to - (a.L + a.R) / 2) || 1, lead = sg > 0 ? 'L' : 'R';
  let t = t0;
  for (let i = 0; i < 8; i++) {
    const rL = (to - a.L) * sg, rR = (to - a.R) * sg;
    if (rL < 0.5 * DEG && rR < 0.5 * DEG) break;
    const s = rL > rR + 1e-6 ? 'L' : rR > rL + 1e-6 ? 'R' : lead, o = s === 'L' ? 'R' : 'L';
    const by = Math.min(s === 'L' ? rL : rR, (a[o] - a[s]) * sg + TURN.step);
    if (!(by > 0)) break;
    const k = Math.min(1, by / TURN.step), dur = TURN.s[0] + (TURN.s[1] - TURN.s[0]) * k;
    out.push({ s, a0: a[s], a1: a[s] + sg * by, t0: t, t1: t + dur, lift: TURN.lift[0] + (TURN.lift[1] - TURN.lift[0]) * k });
    a[s] += sg * by; t += dur + TURN.gap;
  }
  return out;
}
// Where the feet are at `t`: each one's heading, how high it is, which foot is carrying them and how far through the
// step the other is (`k`, 0 at either end)
function feetAt(st, t) {
  const a = { L: st.feet.L, R: st.feet.R }, up = { L: 0, R: 0 };
  let sup = null, k = 0, left = 0;
  for (const q of st.steps) {
    if (t >= q.t1) { a[q.s] = q.a1; continue; }
    left++;
    if (t <= q.t0) continue;
    const u = (t - q.t0) / (q.t1 - q.t0), e = u * u * u * (u * (6 * u - 15) + 10);
    a[q.s] = q.a0 + (q.a1 - q.a0) * e;
    up[q.s] = q.lift * Math.sin(Math.PI * u);
    sup = q.s === 'L' ? 'R' : 'L'; k = Math.sin(Math.PI * u);
  }
  return { a, up, sup, k, left };
}

// How long a turn of `d` radians takes from the moment it's asked, seconds: for a host that has something to do once
// they've turned (sit down: oneworld-people.js). `stopped`: asked as a walk ends. `square`: turned all the way, feet
// and all, however small it is.
export function turnTime(d, { stopped = false, square = false } = {}) {
  const a = Math.abs(short(d));
  if (a <= (square ? SQUARE : stopped ? TURN.settle : TURN.most)) return 0;
  const steps = planSteps({ L: 0, R: 0 }, a, 0);
  return (stopped ? TURN.stop : TURN.lead) + (steps.length ? steps[steps.length - 1].t1 : 0);
}
const SQUARE = 2 * DEG;

// The turn at time `t` (seconds) for somebody asked to face `yaw` (radians; positive turns them to their left).
// o: { walking, seed (0 to 1, off their id), square (their feet come all the way round at once, whatever the size:
// somebody about to sit) }. Returns { h, tw, spin, up, sup, k, busy }:
//   h      the way the hips face now, which is the frame to stand the body in
//   tw     the chest's turn off the hips (radians, the same way round), for the spine, chest and neck to share
//   spin   { L, R }: each foot's heading off the hips', for actor-plant.js replant
//   up     { L, R }: each foot's height off the floor, metres
//   sup, k the foot carrying them while the other steps, and how far through the step (0 at its ends)
//   busy   a foot's in the air or about to be
export function turnNow(st, yaw, t, o = {}) {
  const walking = !!o.walking;
  // first sight, a long gap or the clock gone back: as they're asked to be, with nothing in hand
  if (st.t == null || !(t - st.t >= 0) || t - st.t > 1) {
    Object.assign(st, { ask: yaw, to: yaw, feet: { L: yaw, R: yaw }, steps: [], tor: { x: 0, v: 0, t }, hd: { x: 0, v: 0, t }, walking, due: null });
  }
  st.t = t;
  // the steps that have landed are where the feet are now
  if (st.steps.length && t >= st.steps[st.steps.length - 1].t1) { for (const q of st.steps) st.feet[q.s] = q.a1; st.steps = []; }
  const hipsNow = () => { const f = feetAt(st, t); return (f.a.L + f.a.R) / 2; };
  let stopped = false;
  if (walking !== st.walking) {
    if (walking) {
      // setting off: the heading starts from where the hips face, whatever was in hand
      st.hd = { x: hipsNow() - st.to, v: 0, t }; st.steps = []; st.due = null;
    } else {
      // stopping: the feet are where the walk had them heading
      const h = st.to + springAt(st.hd, t, TURN.walkHalf)[0];
      st.feet = { L: h, R: h }; st.steps = []; stopped = true;
    }
    st.walking = walking;
  }
  const d = short(yaw - st.ask), square = !!o.square, most = square ? SQUARE : TURN.most, settle = square ? SQUARE : TURN.settle;
  if (Math.abs(d) > 1e-5 || stopped || square !== !!st.square) {
    st.square = square;
    st.ask = yaw;
    // the new facing the short way round from the last one asked, so a turn already under way carries on round
    let to = st.to + d;
    const hips = walking ? st.to + springAt(st.hd, t, TURN.walkHalf)[0] : hipsNow();
    if (Math.abs(to - hips) > 200 * DEG) to = hips + short(to - hips);
    nudge(st.tor, t, TURN.half, st.to - to);
    if (walking) nudge(st.hd, t, TURN.walkHalf, st.to - to);
    st.to = to;
    if (!walking) {
      // the foot in the air finishes its step; the ones not begun are planned again from where that leaves them
      const kept = st.steps.filter((q) => q.t0 < t && q.t1 > t), base = { L: st.feet.L, R: st.feet.R };
      for (const q of st.steps) if (q.t1 <= t || kept.includes(q)) base[q.s] = q.a1;
      for (const q of st.steps) if (q.t1 <= t) st.feet[q.s] = q.a1;
      const free = kept.length ? Math.max(...kept.map((q) => q.t1)) + TURN.gap : t;
      const need = Math.max(Math.abs(to - base.L), Math.abs(to - base.R));
      let start = null;
      if (stopped && need > settle) start = t + TURN.stop;
      else if (need > most) start = t + (kept.length ? 0 : TURN.lead);
      else if (need > settle) start = st.due != null && st.due > t && Math.abs(d) < TURN.near ? st.due : t + TURN.hold[0] + (TURN.hold[1] - TURN.hold[0]) * (o.seed ?? 0.5);
      st.due = start != null && need <= most ? start : null;
      st.steps = start == null ? kept : [...kept, ...planSteps(base, to, Math.max(start, free))];
    }
  }
  if (walking) {
    const h = st.to + springAt(st.hd, t, TURN.walkHalf)[0];
    st.feet.L = st.feet.R = h;
    const raw = st.to + springAt(st.tor, t, TURN.half)[0] - h;
    return { h, tw: TURN.twist * Math.tanh(raw / TURN.twist), spin: null, up: null, sup: null, k: 0, busy: false };
  }
  const f = feetAt(st, t), h = (f.a.L + f.a.R) / 2, raw = st.to + springAt(st.tor, t, TURN.half)[0] - h;
  const spun = Math.abs(f.a.L - h) > 1e-5 || Math.abs(f.a.R - h) > 1e-5 || f.up.L > 0 || f.up.R > 0;
  return { h, tw: TURN.twist * Math.tanh(raw / TURN.twist), spin: spun ? { L: f.a.L - h, R: f.a.R - h } : null, up: f.up, sup: f.sup, k: f.k, busy: f.left > 0 && (f.sup != null || st.steps.some((q) => q.t0 - t < 0.1 && q.t1 > t)) };
}

// The plan's feet laid on a pose. K = { fk, B, replant } (actor3d.js's own rig: fk may be the legs' alone).
// P is the pose about to be drawn, stood in the frame the hips face (turnNow's `h`): each foot is put where it'd be had
// the whole body been turned by its `spin`, lifted by its `up`, and the hips go over the feet's middle, further onto
// the one that's down while the other's in the air. replant bends each knee over its foot and lets the hips down if a
// leg can't reach.
export function turner(K) {
  const { fk, B, replant } = K;
  return function turnFeet(P, tn) {
    if (!tn || !tn.spin) return P;
    const was = { r: P.r.slice(), root: P.root.slice() }, W = fk(was);
    const at = (s) => [W[B['foot' + s]][12], W[B['foot' + s]][14]], spun = ([x, z], a) => [Math.cos(a) * x + Math.sin(a) * z, -Math.sin(a) * x + Math.cos(a) * z];
    const L0 = at('L'), R0 = at('R'), L1 = spun(L0, tn.spin.L), R1 = spun(R0, tn.spin.R);
    const wl = tn.sup ? 0.5 + (tn.sup === 'L' ? 1 : -1) * TURN.lean * tn.k : 0.5;
    P.root[0] += TURN.shift * (L1[0] * wl + R1[0] * (1 - wl) - (L0[0] + R0[0]) / 2);
    P.root[2] += TURN.shift * (L1[1] * wl + R1[1] * (1 - wl) - (L0[1] + R0[1]) / 2);
    P.root[1] -= TURN.dip * tn.k;
    return replant(P, was, ['L', 'R'], { L: [0, tn.up.L, 0], R: [0, tn.up.R, 0] }, tn.spin);
  };
}
