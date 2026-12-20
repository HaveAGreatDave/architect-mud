// ROOM · THE VAT CYCLE (docs/proposals/clone-facility-depths.md). What the Vat Hall's machines are doing this frame,
// as a scene for gl/room-vat.js: the dressing gantry hanging off the trunk's hub on its telescopic boom, its eight
// arms and the cloth they carry, a body coming down a tube to a release vat, the vat filling and draining and its
// glass revolving open, and the body in it as everybody else sees it.
//
// An arrival is a `room_vat` from the server (plugins/roomstage, on the engine's `vat.emerging`): who, which release
// vat, and when. It plays on the respawn's own clock (server/engine/gameLoop.js scheduleVatEmergence: the body reports
// in at VAT_ASSIMILATE_MS and is dressed at VAT_DRESS_MS), so the picture and the text say the same thing together:
//
//   0.0 to 3.9 s   the fluid first: three slugs down the tube, the hose bulging round each, filling the vat to three
//                  quarters in surges that slosh it about
//   3.5 s          full: the trunk thumps and the collars flash down the tube
//   5.0 to 7.4 s   the body slides down the tube, the collars lighting as it passes; it shows in the glass on the
//                  last drop, straight down into the vat
//   7.4 s          the body drops into the fluid and floats there
//   9.0 s          (after the prologue's slide only: `soak`) the clock waits while you hang in the full vat, looking up and
//                  out through the goo (vat-goo-lens.js draws it over your view)
//   9.4 to 11.0 s  the drain takes the fluid; the body stands up out of it, shivering
//  10.7 to 11.3 s  the glass revolves open, all the way before the hold: it stopped half open for the whole hello, its edge across you
//  11.3 s          (a first clone only: `hold`) the clock waits again while NIGEL says hello and acts it out (helloArm)
//  11.1 to 15.9 s  the gantry swings out on its boom to the vat and dresses the body: four arms at it with cloth fired out of
//                  the nozzle and caught, wrapping it round, two fetching and handing over, one holding a garment up like a waiter,
//                  one waving the body off toward the street at the end
//  13.2 s          dressed
//  13.5 to 15.3 s  lifted out over the lip and set down a metre in front of the vat, where the server stood it
//  16.6 s          done: your eyes are your own again (the arrival is watched from outside until then: shotOf)
//  18.6 to 19.6 s  the glass closes behind it
//
// With nobody arriving the gantry idles at its parking mark: its arms breathe, its turret drifts, and every so often
// the nozzle fires a test garment that one arm catches, shakes out and feeds back up. Nothing here is a mechanism the server reads;
// the picture decides nothing.
import { facing } from '../../../shared/room-layout.js';
import { SecondOrder } from '../../../shared/second-order.js';

// gush: the fluid surges down the tube in three slugs; fill: the vat fills, sloshing; trigger: full, the trunk thumps;
// body to tube: the body comes down the tube, two seconds after the trigger. Everything after is the old cycle, 5 s on.
// the soak's stop (plugins/prologue VAT_SOAK_AT): late in the float, the plunge's bob and splash settled, the vat full
const SOAK_AT = 9000;
export const VAT_CYCLE = { gush: [0, 2600], fill: [700, 3400], full: 0.9, trigger: 3500, body: 5000, tube: 7400, float: 9400, drained: 11000, open: [10700, 11300], dressStart: 11100, dressed: 13200, done: 16600, close: [18600, 19600], keep: 20600 };
// the dressing's keyframes below were written for a cycle 7.6 s shorter; they're played this much later
const SHIFT = 7600;
// the three slugs of fluid down the tube: when each sets off, as a share of the gush
const SLUGS = [0, 0.3, 0.55];

// the goo's sounds (SIREN): a gloop as each slug is shoved into the tube, and a heavy wet splash with bubbles
// coming up after it when the body lands in the vat. A bubble is a sine bent upward, which is what makes it gloopy.
const bubble = (f, delay, gain) => ({ waveform: 'sine', freq: f, pitchBend: { to: f * 2.2, time: 0.07 }, delay, adsr: { a: 0.004, d: 0.08, s: 0, r: 0.04 }, gain });
function gooSfx(id, duration, layers, vol) {
  try { window.AudioEngine?.playSfx({ id, name: id, category: 'sfx', priority: 3, config: { duration, layers } }, vol); } catch { /* the picture still plays */ }
}
function gloop(i) {
  const f = 1 + i * 0.12;
  gooSfx('sfx_vat_gloop', 0.6, [
    { waveform: 'sine', freq: 55 * f, pitchBend: { to: 95 * f, time: 0.18 }, adsr: { a: 0.01, d: 0.22, s: 0, r: 0.1 }, gain: 0.5 },
    { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 420, q: 4 }, adsr: { a: 0.02, d: 0.25, s: 0, r: 0.12 }, gain: 0.25 },
    bubble(180 * f, 0.12, 0.18), bubble(240 * f, 0.24, 0.12), bubble(150 * f, 0.33, 0.1),
  ], 0.55);
}
function splash() {
  gooSfx('sfx_vat_splash', 1.4, [
    { waveform: 'sine', freq: 62, pitchBend: { to: 34, time: 0.25 }, adsr: { a: 0.002, d: 0.3, s: 0, r: 0.12 }, gain: 0.6 },
    { waveform: 'noise', noiseMix: 1, filter: { type: 'lowpass', freq: 1100, q: 2.5 }, adsr: { a: 0.004, d: 0.45, s: 0, r: 0.25 }, gain: 0.35 },
    { waveform: 'noise', noiseMix: 1, filter: { type: 'bandpass', freq: 380, q: 5 }, delay: 0.08, adsr: { a: 0.03, d: 0.5, s: 0, r: 0.2 }, gain: 0.25 },
    bubble(130, 0.35, 0.2), bubble(210, 0.5, 0.15), bubble(170, 0.62, 0.14), bubble(260, 0.8, 0.1), bubble(190, 1.0, 0.08),
  ], 0.7);
}

// a body as it comes out of the vat, before the gantry dresses it: the figure with nothing on. freelook-view.js
// owVatReadyTick builds your own this way before the arrival is let start, so it has to match bodies() below
export const vatBare = (figure) => ({ ...(figure || {}), hat: '', scarf: '', slung: '', wear: { top: false, legs: false, shoes: false }, gear: false });

// when NIGEL starts each line of its hello, ms into the hold (plugins/prologue GANTRY_HELLO)
const HELLO_LINES = [0, 2800, 5600];
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// a mechanical ease: quick off the mark, a small overshoot, settled
const snap = (t) => { t = Math.max(0, Math.min(1, t)); const c = 1.4; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const nrm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const UP = [0, 1, 0];
// the vat clothing's colours, linear: the white scraps the vat suits are pieced from (figure.js FIGURE_CUTS vatsuit_*,
// figure-hd.js vatPatchwork), each a slightly different white, so a sheet in a grip is the suit before it's sewn
const CLOTH = [[0.8, 0.77, 0.68], [0.62, 0.61, 0.57], [0.85, 0.81, 0.7], [0.7, 0.68, 0.62], [0.76, 0.75, 0.72]];

// two bones from the shoulder to a target, bent toward `pole`; past its reach the forearm telescopes out
const L1 = 0.9, L2 = 0.81;
function ik(S, T, pole) {
  const d = sub(T, S), dist = Math.max(0.2, len(d)), dir = nrm(d);
  const l2 = dist > L1 + L2 * 0.98 ? Math.min(L2 * 2.8, dist - L1 * 0.9) : L2;
  const a = (L1 * L1 - l2 * l2 + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  let p = sub(pole, S); p = sub(p, [dir[0] * dot(p, dir), dir[1] * dot(p, dir), dir[2] * dot(p, dir)]);
  const perp = len(p) > 1e-4 ? nrm(p) : nrm(cross(dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : UP));
  return { e: add(add(S, dir, a), perp, h), w: add(S, dir, Math.min(dist, L1 + l2)) };
}

// how far along a path (0 to 1) its last run starts: the straight drop into the vat
function lastRunFrom(path) {
  let total = 0, last = 0;
  for (let i = 1; i < path.length; i++) { last = len(sub(path[i], path[i - 1])); total += last; }
  return total ? (total - last) / total : 0;
}
function along(path, s) {
  let total = 0;
  for (let i = 1; i < path.length; i++) total += len(sub(path[i], path[i - 1]));
  let left = Math.max(0, Math.min(1, s)) * total;
  for (let i = 1; i < path.length; i++) {
    const l = len(sub(path[i], path[i - 1]));
    if (left <= l || i === path.length - 1) return lerp(path[i - 1], path[i], l ? Math.min(1, left / l) : 0);
    left -= l;
  }
  return path[path.length - 1];
}

export function createVatCycle() {
  const arrivals = [];
  /** A `room_vat` cue: `who` comes down to release vat `piece`, started `msg.t0` (the server's clock). */
  function arrive(msg, you) {
    const hold = Math.max(0, Math.min(20000, Number(msg.hold) || 0));
    const soak = Math.max(0, Math.min(10000, Number(msg.soak) || 0));
    const late = Math.max(0, Math.min(VAT_CYCLE.done + hold + soak, Date.now() - (msg.t0 || Date.now())));
    for (let i = arrivals.length - 1; i >= 0; i--) if (arrivals[i].who === msg.who) arrivals.splice(i, 1);
    arrivals.push({ who: msg.who, piece: msg.piece, t0: performance.now() - late, hold, soak, self: msg.who === you, stood: false });
  }
  // where an arrival is on the cycle's clock. A first clone's cue carries `hold` (plugins/prologue wakeInVat): the clock
  // stops at HOLD_AT, the gantry swung out in front of you and its arms breathing, while it says hello, then runs on
  const HOLD_AT = VAT_CYCLE.drained + 300;   // the gantry out in front of the glass (dressStart), its camera let down to your eye
  // and one after the slide also carries `soak`: the clock stops at SOAK_AT, the vat still full, and you hang in the goo
  // looking out through it (vat-goo-lens.js) before the drain takes it
  const atOf = (a, now) => {
    let r = now - a.t0;
    if (a.soak) r = r < SOAK_AT ? r : r < SOAK_AT + a.soak ? SOAK_AT : r - a.soak;
    if (a.hold && r >= HOLD_AT) r = r < HOLD_AT + a.hold ? HOLD_AT : r - a.hold;
    return r;
  };
  // how far into the gantry's hello an arrival is (ms), or -1: the clock's stopped at HOLD_AT and NIGEL talks
  const helloOf = (a, now) => { if (!a.hold) return -1; const h = now - a.t0 - (a.soak || 0) - HOLD_AT; return h >= 0 && h < a.hold ? h : -1; };
  const live = (now) => { for (let i = arrivals.length - 1; i >= 0; i--) if (atOf(arrivals[i], now) > VAT_CYCLE.keep) arrivals.splice(i, 1); return arrivals; };

  // a release vat as the cycle needs it: its piece, its vat record (base, front, tube), where a body stands in it
  function bayOf(S, piece) {
    const p = S.L?.placed.find((q) => String(q.id) === String(piece)), v = S.mesh?.vats?.find((x) => String(x.id) === String(piece));
    if (!p || !v) return null;
    const [fu, fv] = facing(p.turn);
    return { p, v, fu, fv, base: v.c, front: nrm(v.front || [0, 0, 1]), path: v.path || null, drop: v.dropFrom ?? (v.path ? lastRunFrom(v.path) : 1) };
  }
  // the fluid in a release vat at `at` ms into an arrival: nearly to the top before the body; the body plunging in
  // shoves it up (a surge, then the level held a little higher by what it displaces), then the drain takes it all
  // the fill comes in surges, so the level climbs in steps and rocks as each slug lands
  const sloshAt = (at) => (at < VAT_CYCLE.fill[0] ? 0 : 0.035 * Math.sin((at - VAT_CYCLE.fill[0]) * 0.011) * Math.exp(-Math.max(0, at - VAT_CYCLE.fill[1]) / 900));
  const displaced = (at) => { const d = at - VAT_CYCLE.tube; return d <= 0 ? 0 : 0.045 * smooth(0, 500, d) + 0.04 * Math.exp(-d / 350) * Math.cos(d * 0.012); };
  // the splash as the body goes in: hard at once, gone in a second and a half
  const splashAt = (at) => { const d = at - VAT_CYCLE.tube; return d < -60 || d > 1500 ? 0 : Math.exp(-Math.max(0, d) / 450); };
  const levelAt = (at) => (at < VAT_CYCLE.fill[0] ? 0 : at < VAT_CYCLE.float ? VAT_CYCLE.full * smooth(...VAT_CYCLE.fill, at) * (1 + 0.06 * Math.sin(smooth(...VAT_CYCLE.fill, at) * 18.8)) + sloshAt(at) + (at > VAT_CYCLE.tube ? displaced(at) : 0) : (VAT_CYCLE.full + displaced(at)) * (1 - smooth(VAT_CYCLE.float, VAT_CYCLE.drained, at)));
  // how hard the fluid is churning: each slug landing, the trigger's thump, the body dropping in
  const churnAt = (at) => {
    let c = 0;
    const [g0, g1] = VAT_CYCLE.gush;
    for (const k of SLUGS) { const land = g0 + (g1 - g0) * k + 1100; c = Math.max(c, Math.exp(-(((at - land) / 450) ** 2))); }
    c = Math.max(c, 0.5 * Math.exp(-(((at - VAT_CYCLE.trigger) / 250) ** 2)), Math.exp(-(((at - VAT_CYCLE.tube - 150) / 400) ** 2)));
    return at > VAT_CYCLE.fill[1] && at < VAT_CYCLE.trigger - 300 ? Math.max(c, 0.25) : c;
  };

  /** This frame's scene for the renderer (setVatScene), the levels to set, and the arrivals by who. */
  function frame(now, S) {
    const scene = { arms: {}, rigs: {}, pulses: [], release: {}, churn: {}, pour: {} }, levels = [];
    const list = live(now), t = now / 1000;
    for (const a of list) {
      const b = bayOf(S, a.piece), at = atOf(a, now);
      if (!b) continue;
      // the fluid's gush down the tube first, reaching the vat as it starts to fill; then the body
      const [g0, g1] = VAT_CYCLE.gush;
      // each sound once, on its moment; a late arrival skips the ones already gone by
      const heard = (a.heard ||= new Set());
      SLUGS.forEach((k, i) => { const s0 = g0 + (g1 - g0) * k; if (at >= s0 && !heard.has(i)) { heard.add(i); if (at - s0 < 400) gloop(i); } });
      if (at >= VAT_CYCLE.tube && !heard.has('splash')) { heard.add('splash'); if (at - VAT_CYCLE.tube < 400) splash(); }
      for (const k of SLUGS) {
        const s0 = g0 + (g1 - g0) * k, s = (at - s0) / 1300;
        if (s > 0 && s < 1.05) scene.pulses.push({ id: b.v.id, s: Math.min(1, s * s * (1.6 - 0.6 * s)), fluid: true, amp: 0.42 - 0.08 * SLUGS.indexOf(k), wob: at });
      }
      // full: the trunk thumps and the tube's collars flash once from the top down, then the body two seconds after
      if (at > VAT_CYCLE.trigger && at < VAT_CYCLE.trigger + 900) scene.pulses.push({ id: b.v.id, s: (at - VAT_CYCLE.trigger) / 900, flash: true });
      if (at >= VAT_CYCLE.body && at < VAT_CYCLE.tube) { const s = (at - VAT_CYCLE.body) / (VAT_CYCLE.tube - VAT_CYCLE.body); scene.pulses.push({ id: b.v.id, s: s * s * (3 - 2 * s) * 0.4 + s * 0.6, seen: s >= b.drop }); }
      // the pour through the crown's hole: each slug falling as it reaches the end of the tube
      let pour = 0;
      for (const k of SLUGS) { const land = g0 + (g1 - g0) * k + 1150; pour = Math.max(pour, smooth(land - 150, land + 50, at) * (1 - smooth(land + 500, land + 900, at))); }
      if (pour > 0.02) scene.pour[b.v.id] = pour;
      const ch = churnAt(at);
      if (ch > 0.02) scene.churn[b.v.id] = ch;
      const sp = splashAt(at);
      if (sp > 0.02) (scene.splash ||= {})[b.v.id] = { k: sp, t: (at - VAT_CYCLE.tube) / 1000 };
      levels.push({ id: b.v.id, k: levelAt(at) });
      scene.release[b.v.id] = { open: at < VAT_CYCLE.close[0] ? smooth(...VAT_CYCLE.open, at) : 1 - smooth(...VAT_CYCLE.close, at) };
    }
    const hub = S.mesh?.vats?.find((v) => v.trunk)?.trunk?.hub || null;
    selfPod = null;
    for (const g of S.mesh?.gantries || []) {
      const job = list.find((a) => atOf(a, now) >= VAT_CYCLE.dressStart - 900 && atOf(a, now) < VAT_CYCLE.done + 900 && bayOf(S, a.piece));
      const r = armsOf(g, job ? { a: job, b: bayOf(S, job.piece), at: atOf(job, now), hello: helloOf(job, now) } : null, t, hub, S);
      scene.arms[g.id] = r.arms;
      if (r.rig) {
        r.rig.cam = eyeOf(g, r, S, now); scene.rigs[g.id] = r.rig;
        // DRESSING YOU, its camera comes down on its stalk to look you in the eye: up on the turret it's over the vat's
        // crown, out of sight from inside. selfPod is where gl/room-vat.js draws it (out 0.5 along the amber band, `drop`
        // under it), and cam looks up at it
        if (job?.self) {
          const jat = atOf(job, now), drop = 0.75 * smooth(VAT_CYCLE.dressStart - 900, VAT_CYCLE.dressStart + 300, jat) * (1 - smooth(VAT_CYCLE.dressed + 600, VAT_CYCLE.done - 600, jat));
          const c = r.rig.body, an = r.rig.cam.ang;
          selfPod = [c[0] + Math.cos(an) * 0.5, c[1] - 0.28 - drop, c[2] + Math.sin(an) * 0.5];
          if (drop > 0.005) r.rig.cam.drop = drop;
        }
      }
    }
    return { scene, levels };
  }

  // ── the gantry ─────────────────────────────────────────────────────────────────────────────────────
  // It hangs from the hub under the trunk on a telescopic boom with a swivel at each end, so its turret can be
  // carried anywhere round the hall: parked over its mark when idle, swung out in front of a release vat to dress.
  // Every gantry's springs (client/shared/second-order.js): the turret hangs off its boom like a weight on a cable, so
  // it swings past where it's carried and settles; each hand follows its mark a beat behind with a little overshoot,
  // so a snap reads as a throw and a stop as a catch. The keyframes say where; the springs say how it gets there.
  const rigsState = new Map();
  let selfPod = null;   // this frame's, set by frame()
  function rigState(id, t) {
    let G = rigsState.get(id);
    if (!G) rigsState.set(id, G = { last: t, turret: null, arms: [] });
    const dt = Math.max(0, Math.min(0.1, t - G.last)); G.last = t;
    return { G, dt };
  }
  function armsOf(g, job, t, hub) {
    const park = g.c, top0 = g.c[1] + g.top;
    let c = park, toBay = null, out = 0;
    if (job) {
      const B = job.b.base, d = sub(park, B);
      // where it dresses from: in front of the vat, toward its open side, swung a little toward its parking mark
      const fr = job.b.front, side = nrm([d[0], 0, d[2]]), dir = nrm(add(fr, side, 0.35)), stand = add(B, dir, 1.35);
      out = smooth(VAT_CYCLE.dressStart - 900, VAT_CYCLE.dressStart, job.at) * (1 - smooth(VAT_CYCLE.done, VAT_CYCLE.done + 900, job.at));
      c = lerp(park, [stand[0], park[1], stand[2]], out);
      const dd = sub(B, c); toBay = nrm([dd[0], 0, dd[2]]);
    }
    // parked it hangs high, its hands over head height so you walk under it; it comes down to dress
    // never so high the turret meets the hub (gl/room-vat.js armChain holds the boom's joints under it the same way)
    let top = top0 + 0.75 * (1 - out) + 0.05 * Math.sin(t * 0.7) - 0.25 * out;
    if (hub) top = Math.min(top, hub[1] - 1.4);
    // NIGEL's own business: the hello acted out while the clock waits for it, and a pleased little nod once you're dressed
    let yawAdd = 0;
    if (job) {
      if (job.hello >= 0) { const hp = helloTurret(job.hello, job.a.hold); top += hp.dy; yawAdd = hp.yaw; }
      const nd = job.at - VAT_CYCLE.dressed;
      if (nd > 0 && nd < 1100) top -= 0.13 * Math.sin(Math.PI * nd / 550) * (1 - nd / 1100);
    }
    const { G, dt } = rigState(g.id, t);
    const tw = [c[0], top, c[2]];
    if (!G.turret) G.turret = new SecondOrder(1.1, 0.42, 0, tw);
    const tq = dt > 0 ? G.turret.update(dt, tw) : G.turret.y;
    c = [tq[0], c[1], tq[2]]; top = tq[1];
    if (hub) top = Math.min(top, hub[1] - 1.25);
    // the clothing comes down the feed through the middle of the gantry and is fired out of the nozzle under its
    // turret (gl/room-vat.js draws both); an arm catches it a little out and down from the mouth
    const nozzle = [c[0], top - 0.27, c[2]], catchOf = (R) => add(add(nozzle, R.r, 0.45), [0, -0.32, 0]);
    let fire = 0;
    // the turret: drifting when idle, swung round to face the bay when there's a body to dress
    let yaw = 0.25 * Math.sin(t * 0.11);
    if (job) { const want = Math.atan2(toBay[2], toBay[0]) - 0.2; yaw = yaw * (1 - out) + want * out + yawAdd; }
    const rest = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2 + yaw, r = [Math.cos(a), 0, Math.sin(a)], lift = i % 2 ? 0.1 : 0;
      const S = [c[0] + r[0] * 0.3, top - 0.12 - lift, c[2] + r[2] * 0.3];
      const sway = 0.03 * Math.sin(t * 0.8 + i * 1.7);
      const E = [c[0] + r[0] * 0.95, top - 0.75 - lift + sway, c[2] + r[2] * 0.95], W = [c[0] + r[0] * (0.55 + 0.03 * Math.sin(t * 0.6 + i)), top - 1.45 - lift + sway * 0.6, c[2] + r[2] * (0.55 + 0.03 * Math.sin(t * 0.6 + i))];
      rest.push({ S, E, W, r });
    }
    // idle: now and then the nozzle fires a test garment, one arm catches it, shakes it out and feeds it back up
    const tidy = Math.floor(t / 17) % 8, tp = (t % 17) / 3.4;
    const arms = [];
    for (let i = 0; i < 8; i++) {
      const R = rest[i];
      let target = R.W, grip = 0.35, pole = add(add(R.S, R.r, 1.2), UP, 0.6), roll = 0, cloth = null;
      if (!job && i === tidy && tp < 1) {
        const k = Math.sin(tp * Math.PI), shake = tp > 0.3 && tp < 0.75 ? Math.sin((tp - 0.3) / 0.45 * Math.PI) : 0, back = smooth(0.75, 0.88, tp);
        const hold = add(catchOf(R), [0.08 * Math.sin(t * 6) * shake, -0.1 * shake, 0]);
        target = lerp(lerp(R.W, hold, snap(Math.min(1, tp / 0.22))), add(nozzle, R.r, 0.12), back);
        if (tp > 0.88) target = lerp(R.W, target, 1 - smooth(0.88, 1, tp));
        grip = 0.35 + 0.5 * k;
        const col = CLOTH[(Math.floor(t / 17) + 2) % 5], sd = nrm(cross(UP, R.r));
        if (tp > 0.15 && tp < 0.24) { const u = smooth(0.15, 0.24, tp), p = add(lerp(nozzle, hold, u), UP, 0.12 * Math.sin(u * Math.PI)); cloth = { a: p, b: add(p, sd, 0.1 + 0.2 * u), len: 0.06 + 0.25 * u, col, sway: [0, 0.08 * (1 - u), 0] }; fire = Math.max(fire, 1 - u); }
        else if (tp >= 0.24 && tp < 0.86) cloth = { a: target, b: add(target, sd, 0.34), len: Math.max(0.04, (0.3 + 0.5 * shake) * (1 - back)), col, sway: [0.13 * Math.sin(t * 7) + 0.05 * Math.sin(t * 13.1), 0.04 * Math.sin(t * 9.3), 0.13 * Math.cos(t * 5) + 0.05 * Math.cos(t * 11.7)] };
      }
      if (job) {
        let shot;
        ({ target, grip, roll, cloth, shot } = dressTarget(i, R, job, nozzle, catchOf(R), c, top, toBay, t));
        if (job.hello >= 0) {
          // the clock's stopped for the hello: a garment caught mid-flight would hang in the air, so it isn't fired yet
          if (shot) { cloth = null; shot = 0; }
          ({ target, grip, roll } = helloArm(i, R, job, c, top, toBay, t, { target, grip, roll }));
        }
        fire = Math.max(fire, shot || 0);
      }
      // the hand a beat behind its mark; what it holds goes with the hand, not the mark
      let A = G.arms[i];
      if (!A) A = G.arms[i] = new SecondOrder(2.4, 0.62, 0, target);
      const raw = target;
      target = dt > 0 ? A.update(dt, raw).slice() : A.y.slice();
      if (cloth && cloth.a === raw) { const d = sub(target, raw); cloth = { ...cloth, a: target, b: add(cloth.b, d) }; }
      if (!job && grip === 0.35 && len(sub(target, R.W)) < 0.004) { arms.push({ s: R.S, e: R.E, w: R.W, grip, roll }); continue; }
      const k = ik(R.S, target, pole);
      arms.push({ s: R.S, e: k.e, w: k.w, grip, roll, ...(cloth ? { cloth } : {}) });
    }
    // what the camera on the turret's ring should be watching: the body while it dresses one (the chest, its gaze
    // running up and down it as the arms work), the arm with the test garment while it shakes it out
    let focus = null;
    if (job && job.hello >= 0) { const B = job.b.base; focus = [B[0], B[1] + 1.62, B[2]]; }   // talking to you: your face
    else if (job) {
      const B = job.b.base, at = job.at - VAT_CYCLE.dressStart;
      focus = [B[0], B[1] + 1.15 + 0.45 * Math.sin(at * 0.0021) * smooth(400, 1200, at), B[2]];
    } else if (tp < 0.86) focus = arms[tidy]?.w || null;
    return { arms, focus, rig: hub ? { hub, body: [c[0], top + 0.35, c[2]], fire } : null };
  }

  // ── the camera on the turret's amber ring ─────────────────────────────────────────────────────────────
  // A pod that runs round the ring to whichever side faces what it's watching, its lens turned on it. Dressing,
  // it watches the body; otherwise it keeps an eye on the way out, and now and then something else takes it: you
  // (a double take first, now and then), a vat, a slow look round the hall, its own hands. A fresh target is a
  // quick saccade; the pod's run round the ring is a spring with a little overshoot. Picture only, per gantry.
  const eyes = new Map();
  function doorOf(S) {
    const L = S.L;
    if (!L?.spec) return null;
    if (L.doorPt !== undefined) return L.doorPt;
    const ops = (L.spec.openings || []).filter((o) => (o.kind === 'door' || o.kind === 'front') && o.wall && o.wall !== 'floor' && o.wall !== 'ceiling');
    const o = ops.find((x) => x.kind === 'front') || ops[0];
    if (!o) return (L.doorPt = null);
    const hu = L.spec.w / 2, m = ((o.a ?? 0) + (o.b ?? 0)) / 2;
    const [u, v] = o.wall === 'front' ? [m, 0] : o.wall === 'back' ? [m, L.spec.d] : o.wall === 'left' ? [-hu, m] : [hu, m];
    return (L.doorPt = L.world(u, v, 1.3));
  }
  function eyeOf(g, r, S, now) {
    const c = r.rig.body, ringC = [c[0], c[1] - 0.25, c[2]];
    let e = eyes.get(g.id);
    if (!e) { e = { look: add(ringC, [1, -0.5, 0]), want: null, ang: 0, angV: 0, mode: 'door', until: 0, last: now, iris: 0, t0: now, held: null }; eyes.set(g.id, e); }
    const dt = Math.min(0.1, Math.max(0, (now - e.last) / 1000)); e.last = now;
    const door = doorOf(S) || add(ringC, [0, -1.2, 3]);
    const you = S.walk?.at && S.L?.world ? S.L.world(S.walk.at[0], S.walk.at[1], 1.6) : null;
    const youD = you ? len(sub(you, ringC)) : 1e9;
    const vats = S.mesh?.vats || [];
    let want, lock = 0;
    if (r.focus) { want = r.focus; lock = 1; e.mode = 'busy'; e.until = now + 1500; }
    else {
      // walked up close while it wasn't looking: it notices
      if (you && youD < 3 && e.mode !== 'you' && e.mode !== 'take' && Math.random() < dt * 0.8) { e.mode = 'take'; e.t0 = now; e.until = now + 5200; }
      if (now >= e.until) {
        const pick = Math.random(), near = you && youD < 10;
        e.mode = pick < 0.42 ? 'door' : pick < 0.62 && near ? (Math.random() < 0.35 ? 'take' : 'you') : pick < 0.76 && vats.length ? 'vat' : pick < 0.88 ? 'sweep' : 'hands';
        e.t0 = now; e.until = now + (e.mode === 'door' ? 4000 + Math.random() * 6000 : 2500 + Math.random() * 3500);
        e.held = e.mode === 'vat' ? vats[Math.floor(Math.random() * vats.length)] : null;
        e.sweep = Math.random() < 0.5 ? 1 : -1;
      }
      const at = (now - e.t0) / 1000;
      // a small wander so it's never quite still
      const jig = [0.12 * Math.sin(now * 0.0013 + 1), 0.06 * Math.sin(now * 0.0017), 0.12 * Math.cos(now * 0.0011)];
      if (e.mode === 'door') want = add(door, jig);
      else if (e.mode === 'you' && you) { want = you; lock = 0.6; }
      else if (e.mode === 'take' && you) {
        // past you, back to the door, then straight back at you and stay there
        want = at < 0.35 ? you : at < 0.9 ? door : you;
        lock = at < 0.9 ? 0 : 1;
      } else if (e.mode === 'vat' && e.held?.c) want = add(add(e.held.c, [0, 1.2, 0]), jig);
      else if (e.mode === 'sweep') {
        const d = sub(door, ringC), a0 = Math.atan2(d[2], d[0]) + e.sweep * (-1.3 + 2.6 * smooth(0, (e.until - e.t0) / 1000, at)), rr = Math.max(3, Math.hypot(d[0], d[2]));
        want = [ringC[0] + Math.cos(a0) * rr, 1.4, ringC[2] + Math.sin(a0) * rr];
      } else if (e.mode === 'hands') {
        const a = at * 0.9;
        want = [ringC[0] + Math.cos(a) * 0.6, ringC[1] - 1.1, ringC[2] + Math.sin(a) * 0.6];
      } else want = add(door, jig);
    }
    // a new target is a saccade: fast, then settled
    e.look = lerp(e.look, want, 1 - Math.exp(-dt * 11));
    const d = sub(e.look, ringC), wantAng = Math.atan2(d[2], d[0]);
    let diff = wantAng - e.ang; diff -= Math.round(diff / (Math.PI * 2)) * Math.PI * 2;
    e.angV += (diff * 30 - e.angV * 7.5) * dt; e.ang += e.angV * dt;
    // the iris: wide and red on what it's locked on, a little pulse of focus at each fresh target
    const settle = Math.exp(-((now - e.t0) / 650));
    e.iris += ((lock ? 1 : 0.15) - e.iris) * (1 - Math.exp(-dt * 6));
    return { ang: e.ang, look: e.look, iris: e.iris, hunt: settle };
  }

  // ── NIGEL'S HELLO ────────────────────────────────────────────────────────────────────────────────────────
  // While the clock waits at HOLD_AT the gantry says its three lines (plugins/prologue GANTRY_HELLO, at 0, 2.8 and
  // 5.6 s) and acts them: it perks up at you and gives a little wave ("Oh! Hello, hello"), points down at the drip
  // ("Mind the drip"), bows with every arm thrown out in a ripple ("NIGEL, at your service!"), puts two hands up palm
  // out ("Do hold still"), throws two arms up over its turret and bobs them ("Arms up for me"), and pats two hands
  // together ("You're doing ever so well"). It eases back into the pose the dressing goes on from before the clock runs.
  function helloTurret(h, hold) {
    const w = smooth(0, 300, h) * (1 - smooth(hold - 900, hold - 100, h));
    let dy = 0.17 * Math.exp(-(((h - 420) / 240) ** 2));                     // perks up
    dy -= 0.3 * Math.sin(Math.PI * clamp01((h - 3000) / 1300));               // the bow
    dy += 0.06 * Math.sin(Math.PI * clamp01((h - 5700) / 600)) - 0.04 * Math.sin(Math.PI * clamp01((h - 6900) / 1500));
    for (const L of HELLO_LINES) { const d = h - L; if (d > 0 && d < 2400) dy += 0.024 * Math.sin(d * 0.034) * (0.6 + 0.4 * Math.sin(d * 0.0093 + L)) * (1 - d / 2400); }   // talking
    const yaw = 0.16 * Math.sin(h * 0.0095) * Math.exp(-h / 1500) + 0.07 * Math.sin(Math.PI * clamp01((h - 3000) / 1300));   // the cocked head, and a turn into the bow
    return { dy: dy * w, yaw: yaw * w };
  }
  function helloArm(i, R, job, c, top, toBay, t, cur) {
    const h = job.hello, hold = job.a.hold, B = job.b.base, side = nrm(cross(UP, toBay));
    const role = [0, 1, 2, 3, 4, 5, 6, 7].sort((a, b) => dot(rankDir(b), toBay) - dot(rankDir(a), toBay)).indexOf(i);
    // a point in front of you, toward the gantry: y up off the vat's floor, s across, d out from your middle
    const front = (y, s = 0, d = 0.6) => [B[0] - toBay[0] * d + side[0] * s, B[1] + y, B[2] - toBay[2] * d + side[2] * s];
    const env = (a, b, fa = 520, fb = 560) => smooth(a, a + fa, h) * (1 - smooth(b - fb, b, h));
    const w = smooth(0, 380, h) * (1 - smooth(hold - 1100, hold - 150, h));
    let T = add(cur.target, [0, 0.035 * Math.sin(t * 1.4 + i * 0.9), 0]), grip = cur.grip, roll = cur.roll;   // listening
    const to = (p, k, g) => { T = lerp(T, p, k); if (g != null) grip += (g - grip) * k; };
    // the flourish: every arm thrown out and up in a ripple round the turret, and back
    const fl = Math.sin(Math.PI * clamp01((h - 2850 - i * 75) / 1500));
    if (fl > 0) { to(add(add(R.W, R.r, 0.65), UP, 0.5), fl, 0.08); roll += fl * 1.3; }
    if (role === 0) { const k = env(0, 2750); to(front(1.95, 0.25 + 0.17 * Math.sin((h - 120) * 0.0125), 0.95), k, 0.04); roll += k * 0.6 * Math.sin(h * 0.0125); }
    if (role === 1) { const k = env(1000, 2800); to(add(front(0.3, -0.22, 0.55), side, 0.06 * Math.sin(h * 0.03)), k, 0.95); }
    if (role === 2 || role === 3) {
      const k = env(4300, 5750), push = Math.max(0, Math.sin((h - 4300) * 0.0085));
      to(front(1.38 + 0.025 * Math.sin(h * 0.02), role === 2 ? -0.32 : 0.32, 0.62 - 0.07 * push), k, 0);
    }
    if (role === 0 || role === 1) {
      const k = env(5650, 8200, 560, 650), bob = 0.13 * Math.max(0, Math.sin((h - 6000) * 0.0062));
      to(add([c[0], top + 0.6 + bob, c[2]], side, role === 0 ? 0.38 : -0.38), k, 0.08);
      roll -= k * 0.4;
    }
    if (role === 4 || role === 5) {
      const k = env(6900, 8500), tap = Math.abs(Math.sin((h - 6900) * 0.0105));
      const mid = lerp([c[0], top - 0.85, c[2]], B, 0.32);
      to(add(mid, side, (role === 4 ? 1 : -1) * (0.045 + 0.13 * tap)), k, 0.6);
    }
    return { target: lerp(cur.target, T, w), grip: cur.grip + (grip - cur.grip) * w, roll: cur.roll + (roll - cur.roll) * w };
  }
  function rankDir(j) { const a = (j / 8) * Math.PI * 2 + 0.2; return [Math.cos(a), 0, Math.sin(a)]; }

  // Each arm's part in a dressing: keyframes of [ms, where, grip], eased between, the four nearest the bay dressing,
  // the far four fetching, presenting and seeing the body off. Each carries cloth for part of it: fired at it out of the
  // nozzle and caught, held up or handed on, and at the body wrapped round it, until the gantry's done and the body's dressed.
  function dressTarget(i, R, job, nozzle, binUp, c, top, toBay, t) {
    const B = job.b.base, side = nrm(cross(UP, toBay)), face = [-toBay[0], 0, -toBay[2]];
    // the body's own points, a hand in front of it toward the gantry
    const on = (y, s = 0, f = 0.14) => [B[0] + side[0] * s - face[0] * f, B[1] + y, B[2] + side[2] * s - face[2] * f];
    const pt = { head: on(1.62), over: on(1.95), chest: on(1.3), shL: on(1.42, -0.2), shR: on(1.42, 0.2), hipL: on(0.95, -0.12), hipR: on(0.95, 0.12),
      ftL: on(0.08, -0.1, 0.2), ftR: on(0.08, 0.1, 0.2), tap: on(1.76), hover: on(1.9) };
    const hand = lerp(c, B, 0.5); hand[1] = 1.55;
    const high = add([c[0], top + 0.55, c[2]], toBay, 0.9), exitWave = add(add(B, toBay, -0.4), UP, 2.1);
    // which arms face the bay
    const rank = [0, 1, 2, 3, 4, 5, 6, 7].sort((a, b) => dot(rankDir(b), toBay) - dot(rankDir(a), toBay));
    function rankDir(j) { const a = (j / 8) * Math.PI * 2 + 0.2; return [Math.cos(a), 0, Math.sin(a)]; }
    const role = rank.indexOf(i);
    const W = R.W;
    const plans = [
      [[3500, W, 0.35], [3900, binUp, 0.9], [4400, pt.over, 0.85], [5000, pt.chest, 0.3], [6400, pt.chest, 0.3], [7000, W, 0.35]],
      [[3600, W, 0.35], [4000, binUp, 0.9], [4500, pt.ftL, 0.85], [5300, pt.hipL, 0.3], [6200, pt.hipR, 0.3], [7000, W, 0.35]],
      [[3700, W, 0.35], [4100, binUp, 0.9], [4700, pt.ftL, 0.85], [5300, pt.ftR, 0.85], [5900, pt.ftL, 0.3], [7100, W, 0.35]],
      [[3800, W, 0.35], [4300, binUp, 0.9], [5000, pt.shR, 0.3], [5800, pt.shL, 0.3], [7200, pt.hover, 0.5], [7400, pt.tap, 0.6], [7550, pt.hover, 0.5], [7700, pt.tap, 0.6], [8300, W, 0.35]],
      [[3500, W, 0.35], [3950, binUp, 0.9], [4500, hand, 0.9], [4950, binUp, 0.9], [5500, hand, 0.9], [6300, W, 0.35]],
      [[3750, W, 0.35], [4200, binUp, 0.9], [4750, hand, 0.9], [5200, binUp, 0.9], [5750, hand, 0.9], [6550, W, 0.35]],
      [[3600, W, 0.35], [4300, high, 0.7], [5500, high, 0.7], [6500, W, 0.35]],
      [[6800, W, 0.35], [7400, exitWave, 0.1], [8400, exitWave, 0.1], [9000, W, 0.35]],
    ];
    // when each role has cloth in its grip ([from, wrapping from, to]) on the old clock; the body's dressed at 5600
    const carry = [[3900, 5000, 5650], [4000, 5300, 5650], [4100, 5300, 5650], [4300, 5000, 5650], [3950, 1e9, 5550], [4200, 1e9, 5650], [4300, 1e9, 5600], null][role];
    const keys = plans[role];
    const at = job.at - SHIFT;
    let target = W, grip = 0.35;
    if (at <= keys[0][0]) { target = keys[0][1]; grip = keys[0][2]; }
    else if (at >= keys[keys.length - 1][0]) { target = keys[keys.length - 1][1]; grip = keys[keys.length - 1][2]; }
    else for (let k = 0; k + 1 < keys.length; k++) {
      const [ta, pa, ga] = keys[k], [tb, pb, gb] = keys[k + 1];
      if (at < ta || at > tb) continue;
      const u = snap((at - ta) / (tb - ta));
      target = lerp(pa, pb, u); grip = ga + (gb - ga) * Math.min(1, (at - ta) / (tb - ta) * 2);
      break;
    }
    // working at the body: small quick tugs; the waiter's arm turns what it holds; the wave waves
    let roll = 0;
    if (role <= 3 && at > 4400 && at < 6600) target = add(target, [Math.sin(at * 0.031 + i) * 0.035, Math.sin(at * 0.047 + i * 2) * 0.03, Math.cos(at * 0.029 + i) * 0.035]);
    if (role === 6) roll = at * 0.006;
    if (role === 7 && at > 7400 && at < 8400) target = add(target, side, 0.25 * Math.sin((at - 7400) * 0.0126));
    // the cloth: fired out of the nozzle to where the grip will close on it, hanging from the grip, shaken out as it
    // comes, and at the body pulled round the front of it to its far side
    let cloth = null, shot = 0;
    if (carry && at > carry[0] - 320 && at <= carry[0]) {
      const u = smooth(carry[0] - 320, carry[0], at), dest = role === 6 ? high : binUp, p = add(lerp(nozzle, dest, u), UP, 0.15 * Math.sin(u * Math.PI));
      cloth = { a: p, b: add(p, side, 0.1 + 0.22 * u), len: 0.06 + 0.3 * u, col: CLOTH[(role + 1) % 5], sway: [0, 0.1 * (1 - u), 0] };
      shot = 1 - u;
    }
    if (carry && at > carry[0] && at < carry[2]) {
      const col = CLOTH[(role + 1) % 5], swing = [0.06 * Math.sin(at * 0.011 + i), 0, 0.06 * Math.cos(at * 0.009 + i)];
      if (at < carry[1]) {
        const grow = smooth(carry[0], carry[0] + 350, at);
        cloth = role === 6 ? { a: add(target, side, -0.25), b: add(target, side, 0.25), len: 0.35 * grow, col, sway: swing }
          : { a: target, b: add(add(target, side, 0.36), UP, -0.04), len: 0.15 + 0.5 * grow, col, sway: swing };
      } else {
        const far = [B[0] + side[0] * (target[0] - B[0] > 0 ? -0.3 : 0.3) + face[0] * 0.05, target[1] + 0.02, B[2] + side[2] * (target[2] - B[2] > 0 ? -0.3 : 0.3) + face[2] * 0.05];
        const tight = 1 - smooth(carry[2] - 300, carry[2], at);
        cloth = { a: target, b: far, bulge: [-face[0] * 0.32, 0, -face[2] * 0.32], len: 0.55 * tight, col, sway: [0, 0, 0] };
      }
    }
    return { target, grip, roll, cloth, shot };
  }

  /** The bodies as they're drawn: an arriving body in its tube and its release vat, bare until dressed, until it steps out. */
  function bodies(list, S, now) {
    if (!arrivals.length) return list;
    const out = [];
    for (const body of list) {
      const a = arrivals.find((x) => x.who === body.id), b = a && bayOf(S, a.piece), at = a ? atOf(a, now) : 0;
      if (!a || !b || at >= VAT_CYCLE.done) { out.push(body); continue; }
      const bare = at < VAT_CYCLE.dressed ? { sculpt: true, figure: vatBare(body.figure) } : {};
      const yaw = Math.atan2(-b.front[0], -b.front[2]) + Math.PI;
      if (at < VAT_CYCLE.tube) {
        // in the tube: seen only on the last drop, feet first, straight down the glass into the vat
        const s = Math.max(0, (at - VAT_CYCLE.body) / (VAT_CYCLE.tube - VAT_CYCLE.body));
        if (!b.path || s < b.drop || !S.L?.local) continue;
        const loc = S.L.local(along(b.path, s));
        out.push({ ...body, at: [loc[0], loc[1]], seat: null, on: null, pose: 'stand', lift: loc[2] - 0.95, tagLift: loc[2] - 0.95, yaw: yaw + at * 0.002, clip: 'vatFloat', phase: undefined, ...bare });
        continue;
      }
      const fluid = at < VAT_CYCLE.drained - 600;
      // just in, it plunges deep under the surface and bobs back up
      const sink = at < VAT_CYCLE.tube + 1300 ? 0.5 * Math.sin((at - VAT_CYCLE.tube) / 1300 * Math.PI) * Math.exp(-(at - VAT_CYCLE.tube) / 900) : 0;
      // dressed, NIGEL lifts you out over the lip and sets you down in front of it, where stepOut stands you
      const gone = smooth(VAT_CYCLE.dressed + 300, VAT_CYCLE.done - 1300, at);
      out.push({ ...body, at: [b.p.u + b.fu * gone, b.p.v + b.fv * gone], seat: null, on: null, pose: 'stand', lift: 0.36 * (1 - gone) + 0.1 * Math.sin(Math.PI * gone) - sink + (fluid ? 0.05 * Math.sin(now * 0.004) : 0),
        yaw, clip: fluid ? 'vatFloat' : at < VAT_CYCLE.dressed ? 'shiver' : 'idle', phase: undefined, ...bare });
    }
    return out;
  }

  /** Your own arrival, from inside the vat: the camera at your eyes in it, looking out at the gantry. */
  // From the drain to being set down your gaze goes up to NIGEL's camera pod (selfPod) as he dresses you, a little
  // under it so his hands are in the picture too, following it through a spring so his saccades don't shake you.
  // `nigel` says how far it's on, `front` is the vat's front (for standing your body under the eye: freelook-view.js).
  // `shot` is the same arrival from outside, which is what's shown (David, 2026-12-15; it was your own eyes the whole
  // way from 2026-12-08): see shotOf. Your eyes are still worked out under it, since that's where you're handed back.
  function cam(now, S, seat) {
    const a = arrivals.find((x) => x.self && atOf(x, now) < VAT_CYCLE.done);
    if (!a) return null;
    const b = bayOf(S, a.piece);
    if (!b) return null;
    const at = atOf(a, now), B = b.base, f = b.front;
    // down the tube it's dark and close; then the fluid, you floating, the drain, you on your feet, the arms
    const eyeY = at < VAT_CYCLE.tube ? 1.7 + 1.2 * (1 - Math.max(0, at - VAT_CYCLE.body) / (VAT_CYCLE.tube - VAT_CYCLE.body)) : at < VAT_CYCLE.float ? 1.1 : at < VAT_CYCLE.drained ? 1.1 + 0.5 * smooth(VAT_CYCLE.float, VAT_CYCLE.drained, at) : 1.6;
    // the wobble and the soak's slow look round run on the wall clock, so they keep moving while the cycle's clock waits
    const wob = at < VAT_CYCLE.drained ? 0.06 * Math.sin(now * 0.0021) * (1 - smooth(VAT_CYCLE.float, VAT_CYCLE.drained, at)) : 0;
    // in the goo: from looking down where you plunged, up and out through the glass at the hall, turning slowly
    const gaze = smooth(VAT_CYCLE.tube + 500, SOAK_AT, at) * (1 - smooth(VAT_CYCLE.float, VAT_CYCLE.drained - 300, at));
    const bobY = at < VAT_CYCLE.drained ? 0.05 * Math.sin(now * 0.0017) * (1 - smooth(VAT_CYCLE.float, VAT_CYCLE.drained, at)) : 0;
    // dressed, the gantry sets you down out of the vat's front: the eye goes with it, to just where stepOut stands you,
    // so the camera's handed back from the very spot you were dressed on and nothing jumps
    const out = smooth(VAT_CYCLE.dressed, VAT_CYCLE.done - 400, at), O = S.L?.world ? S.L.world(b.p.u + b.fu, b.p.v + b.fv, 0) : null;
    const ox = O ? (O[0] - B[0] - f[0] * 0.05) * out : 0, oz = O ? (O[2] - B[2] - f[2] * 0.05) * out : 0;
    // and while NIGEL has you (his hello and the dressing) you're stood up at the vat's open front: from its middle the
    // crown's ring is between your eye and his camera, up over the glass
    const nk0 = smooth(VAT_CYCLE.drained - 900, VAT_CYCLE.drained + 200, at) * (1 - smooth(VAT_CYCLE.dressed, VAT_CYCLE.done - 400, at));
    const fw = 0.05 + 0.3 * nk0;
    const eye = [B[0] + f[0] * fw + ox, B[1] + eyeY + wob * 0.3 + bobY, B[2] + f[2] * fw + oz];
    const yaw = Math.atan2(f[0], f[2]) + wob + gaze * 0.32 * Math.sin(now * 0.00055);
    const pitch = (at < VAT_CYCLE.drained ? -0.35 + 0.35 * smooth(VAT_CYCLE.tube, VAT_CYCLE.drained, at) : 0.05) + gaze * (0.3 + 0.06 * Math.sin(now * 0.0009));
    // how deep your eye is in the fluid (m, under 0 is above it) for the lens (vat-goo-lens.js), how hard it's churning,
    // and how far the drain's got
    const H = b.v.h || 2;
    const goo = { depth: B[1] + levelAt(at) * H - eye[1], churn: churnAt(at), drain: smooth(VAT_CYCLE.float, VAT_CYCLE.drained, at), plunge: (at - VAT_CYCLE.tube) / 1000, wall: b.v.r || 0.5 };
    const nk = smooth(VAT_CYCLE.drained - 900, VAT_CYCLE.drained + 200, at) * (1 - smooth(VAT_CYCLE.done - 1400, VAT_CYCLE.done - 500, at));
    const dt = Math.min(0.1, Math.max(0, (now - (a.camAt || now)) / 1000)); a.camAt = now;
    if (selfPod) a.gaze = a.gaze ? lerp(a.gaze, selfPod, 1 - Math.exp(-dt * 3.5)) : selfPod.slice();
    let yawS = yaw, pitchS = pitch;
    if (nk > 0 && a.gaze) {
      const dx = a.gaze[0] - eye[0], dy = a.gaze[1] - eye[1], dz = a.gaze[2] - eye[2];
      let dyw = Math.atan2(dx, dz) - yaw; dyw = Math.atan2(Math.sin(dyw), Math.cos(dyw));
      yawS = yaw + dyw * nk; pitchS = pitch + (Math.atan2(dy, Math.hypot(dx, dz)) - 0.14 - pitch) * nk;
    }
    return { ...seat, eye, yaw: yawS, pitch: pitchS, goo, nigel: nk, front: f, at, shot: shotOf(a, b, at, now, S) };
  }

  // ── THE ARRIVAL FROM OUTSIDE ─────────────────────────────────────────────────────────────────────────
  // A camera in the hall with you and NIGEL both in the picture. First the vat: the fluid, and you in it behind the glass,
  // moving in slowly. As the drain runs out and he swings in, it eases back and round to the two of you side on, your face
  // to it, and keeps drifting round while he says hello and dresses you. Set down out of the front, it comes in to your
  // own eyes. `k` is how far it's still outside (1 to 0), `near` true once it's close enough to be inside your head.
  const SHOT_BACK = [VAT_CYCLE.done - 1300, VAT_CYCLE.done - 100];
  // the pull out of your eyes after the slide, ms on the wall clock from the soak's start (it holds the cycle's clock):
  // a beat looking up through the goo as the ride's dissolve finishes, then out through the glass by the soak's end
  const SHOT_PULL = [500, 3300];
  function shotOf(a, b, at, now, S) {
    const site = a.site === undefined ? (a.site = siteShot(b, S)) : a.site;
    if (!site) return null;
    // Off the pipe slide (a.soak) it starts at your eyes in the fluid, the ride's last shot from inside the vat, and
    // pulls back out through the glass while you soak: the ride dissolves into it (pipe-slide.js close), so there's no cut
    const pull = a.soak ? smooth(SOAK_AT + SHOT_PULL[0], SOAK_AT + SHOT_PULL[1], now - a.t0) : 1;
    const k = (1 - smooth(SHOT_BACK[0], SHOT_BACK[1], at)) * pull;
    if (k <= 0 && pull >= 1) return null;
    const B = b.base, two = smooth(VAT_CYCLE.drained - 900, VAT_CYCLE.drained + 250, at), out = smooth(VAT_CYCLE.dressed - 600, VAT_CYCLE.done - 1500, at);
    // the drift runs on the wall clock, so it never stops while the cycle's own clock waits for the hello
    const t = (now - a.t0) / 1000, sw = Math.sin(t * 0.16 - 0.9) * 0.09;
    const pos = (ang, d, y) => { const c = Math.cos(ang), s = Math.sin(ang), f = b.front; return [site.mid[0] + (f[0] * c - f[2] * s) * d, B[1] + y, site.mid[2] + (f[2] * c + f[0] * s) * d]; };
    // the vat alone: lower, nearer and further round to its front, and up at the tube while there's nobody in it yet
    const s = clamp01((at - VAT_CYCLE.body) / (VAT_CYCLE.tube - VAT_CYCLE.body));
    const lookUp = 1.15 + 1.1 * (1 - s * s), in_ = 0.35 * smooth(0, VAT_CYCLE.drained, at);
    const e1 = pos(site.ang - site.side * 0.3 + sw, site.d - in_, 1.15 + 0.25 * (1 - s)), l1 = [B[0], B[1] + lookUp, B[2]];
    const e2 = pos(site.ang + sw, site.d, 1.6), l2 = [site.mid[0], B[1] + 1.62 - 0.24 * out, site.mid[2]];
    return { eye: lerp(e1, e2, two), look: lerp(l1, l2, two), fov: 50 + 6 * two + 8 * out, k };   // wider and lower as you're set down, or your feet go under the bar and the captions
  }
  // where it stands: round the point between the vat and NIGEL, on whichever side has room for it and a clear sight of
  // both, side on enough that he isn't in front of you and forward enough to see your face. Null when nowhere does
  function siteShot(b, S) {
    const g = S.mesh?.gantries?.[0], L = S.L;
    if (!g || !L?.local || !L.spec) return null;
    const B = b.base, f = b.front, park = g.c, side = nrm([park[0] - B[0], 0, park[2] - B[2]]), N = add(B, nrm(add(f, side, 0.35)), 1.35);
    const mid = lerp(B, N, 0.5);
    const posts = (S.mesh.vats || []).filter((v) => String(v.id) !== String(b.v.id)).map((v) => [v.c[0], v.c[2], (v.r || 0.55) + 0.12]);
    const clear = (p, q, pad) => posts.every(([x, z, r]) => {
      const dx = q[0] - p[0], dz = q[2] - p[2], l2 = dx * dx + dz * dz || 1, u = clamp01(((x - p[0]) * dx + (z - p[2]) * dz) / l2);
      return Math.hypot(p[0] + dx * u - x, p[2] + dz * u - z) > r + pad;
    });
    let best = null;
    for (const sd of [1, -1]) for (let deg = 45; deg <= 100; deg += 5) for (const d of [3.6, 3.2, 2.8, 2.4]) {
      const ang = sd * deg * Math.PI / 180, c = Math.cos(ang), s = Math.sin(ang);
      const E = [mid[0] + (f[0] * c - f[2] * s) * d, B[1] + 1.6, mid[2] + (f[2] * c + f[0] * s) * d], q = L.local(E);
      if (Math.abs(q[0]) > L.spec.w / 2 - 0.5 || q[1] < 0.5 || q[1] > L.spec.d - 0.5) continue;
      if (posts.some(([x, z, r]) => Math.hypot(E[0] - x, E[2] - z) < r + 0.35) || !clear(E, B, 0) || !clear(E, N, 0)) continue;
      const u = nrm([B[0] - E[0], 0, B[2] - E[2]]), w = nrm([N[0] - E[0], 0, N[2] - E[2]]);
      const apart = Math.acos(Math.max(-1, Math.min(1, dot(u, w)))) * 180 / Math.PI;
      const score = Math.min(apart, 24) / 24 - Math.abs(deg - 65) / 90 - Math.abs(d - 3.2) * 0.35;
      if (!best || score > best.score) best = { score, ang, side: sd, d, mid };
    }
    return best;
  }

  /** Your arrival done: where to stand when the camera's handed back, just out of the vat's front. Once. */
  function stepOut(S, now) {
    const a = arrivals.find((x) => x.self && !x.stood && atOf(x, now) >= VAT_CYCLE.done);
    if (!a) return null;
    a.stood = true;
    const b = bayOf(S, a.piece);
    return b ? { at: [b.p.u + b.fu * 1.0, b.p.v + b.fv * 1.0], yaw: Math.atan2(b.front[0], b.front[2]) } : null;
  }

  /** True once your own arrival is `after` ms past the gantry's dressed beat (the hello's hold counted). */
  // whether your own body is drawn under your eye (freelook-view.js): stood in the drained vat to being set down. In the
  // fluid the eye is deep in it and the floating body's head out of it, so it isn't
  const selfShown = (now) => { const a = arrivals.find((x) => x.self); if (!a) return false; const at = atOf(a, now); return at >= VAT_CYCLE.drained - 200 && at < VAT_CYCLE.done; };
  const selfDressed = (now, after = 0) => { const a = arrivals.find((x) => x.self); return !!a && atOf(a, now) >= VAT_CYCLE.dressed + after; };
  return { arrive, frame, bodies, cam, stepOut, selfDressed, selfShown, get busy() { return arrivals.length > 0; } };
}
