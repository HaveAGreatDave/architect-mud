// plugins/yacht/ship.js: the Echelon under way.
//
// client/shared/ship-motion.js is how she moves; this is who's driving. It keeps her state on the server's clock, turns
// "take her to that tile" into a course she can really follow, and sends a knot when her orders change. It knows
// nothing of zones, players or messages (index.js does that), so scripts/shapes/ship-passage.mjs can run her round the
// real Basin with no server.
//
// ⚠ EVERY PASSAGE IS RUN BEFORE IT'S ORDERED. She's three tiles long and turns in her own length at best, so a course
// that's clear for a point isn't clear for her: she lies along the quay, and swinging there puts her stern through it.
// The sums cost a few milliseconds for a whole passage, so `plan` tries each way of doing it on a copy of her (straight
// off, or thrusting clear of the quay first; then slower) and orders the first that never touches the shore.
//
// ⚠ AND NOBODY CAN PUT HER ASHORE. Under a standing order there's no plan to check, so once a second she works out
// where she'd come to rest if she stopped now, and stops if that's as far as she can go.
//
// ⚠ AND SHE CAN LOSE AN ENGINE (client/shared/ship-plant.js, `limit`). Every sum here is done with what she has left. If
// that can't stop her in the water there is, the anchor does.
import { SHIP, STEP_MS, newShip, newOrders, stepShip, knotOf, groundedAt, turnTo, bearingOf, isStill, poseAbout, middleOf } from '../../client/shared/ship-motion.js';
import { TILE_M, KT_MS } from '../../client/shared/world-scale.js';

const KNOT_MS = 5000, LOOK_MS = 1000, TICK_MS = 200;
const WATCH_S = 4;                         // how long the watch allows for seeing the shore, ringing down and her answering
const LEAST_RUN_S = 15;                    // a heading she couldn't hold for this long isn't worth casting off for
const ASLEEP_MS = 120000;                  // a server that's been stopped longer than this starts her again from where she was
const LEAST_KN = 2.5;                      // let go of the wheel slower than this and she stops
const SLACK_S = 4;                         // and drifting this long with nothing asked of her, she's stopped and made fast
const LONGEST_S = 1500;                    // no passage across the Basin takes longer than this
const RAD = Math.PI / 180;

// ── the water ──
// How many tiles from (x, y) to the nearest that isn't water, up to MAX_CLEAR. Tiles don't change, so it's kept.
const MAX_CLEAR = 3;
const keyOf = (x, y) => x * 65536 + y;
export function clearanceOver(isWater) {
  const seen = new Map();
  return (x, y) => {
    const k = keyOf(x, y); let c = seen.get(k);
    if (c === undefined) {
      c = isWater(x, y) ? MAX_CLEAR : 0;
      for (let r = 1; r < c; r++) for (let i = -r; i <= r && c > r; i++) if (!isWater(x + i, y - r) || !isWater(x + i, y + r) || !isWater(x - r, y + i) || !isWater(x + r, y + i)) c = r;
      seen.set(k, c);
    }
    return c;
  };
}
// WHERE SHE CAN TURN ROUND: the points near (x, y) with her whole circle clear, nearest first, as places for the middle
// of her. She won't go anywhere without one, since she'd have to come out astern.
const CIRCLE = SHIP.loa / 2 / TILE_M + 0.18, REACH = 2.5;
export function turningOver(clear) {
  const seen = new Map();
  // on a half-tile grid, so she can use a channel an even number of tiles across
  const fits = (i, j) => {
    const k = keyOf(i, j); let f = seen.get(k);
    if (f === undefined) {
      const cx = i / 2, cy = j / 2; f = true;
      for (let ty = Math.round(cy - CIRCLE); f && ty <= Math.round(cy + CIRCLE); ty++) for (let tx = Math.round(cx - CIRCLE); tx <= Math.round(cx + CIRCLE); tx++) {
        const dx = Math.max(0, Math.abs(tx - cx) - 0.5), dy = Math.max(0, Math.abs(ty - cy) - 0.5);
        if (dx * dx + dy * dy < CIRCLE * CIRCLE && !clear(tx, ty)) { f = false; break; }
      }
      seen.set(k, f);
    }
    return f;
  };
  return (x, y, most = 1) => {
    const all = [], i0 = Math.round(x * 2), j0 = Math.round(y * 2), r = REACH * 2;
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (fits(i0 + i, j0 + j)) all.push([(i0 + i) / 2, (j0 + j) / 2, Math.hypot((i0 + i) / 2 - x, (j0 + j) / 2 - y)]);
    all.sort((a, b) => a[2] - b[2]);
    const out = []; for (const p of all) if (out.length < most && !out.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.9)) out.push(p);
    return out;
  };
}

// A* over the water, keeping off the shore where there's room, then pulled straight between the bends. [[x, y], ...]
const STEPS = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
const NEAR = [Infinity, 6, 1.8, 1];        // what a tile costs by its clearance
export function chart(clear, turning, from, to, most = 20000) {
  const [sx, sy] = from.map(Math.round), [tx, ty] = to.map(Math.round);
  const roomy = (x, y) => turning(x, y).length > 0; if (!clear(tx, ty) || !roomy(tx, ty)) return null;
  // beside the shore is for setting off and for berthing, not for the way between
  const ok = (x, y) => { const c = clear(x, y), start = Math.max(Math.abs(x - sx), Math.abs(y - sy)) <= 2; return c > 0 && (start || (c > 1 || ( Math.max(Math.abs(x - tx), Math.abs(y - ty)) <= 2 && roomy(x, y)))); };
  const h = (x, y) => { const dx = Math.abs(x - tx), dy = Math.abs(y - ty); return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy); };
  const key = keyOf, best = new Map([[key(sx, sy), { x: sx, y: sy, g: 0, up: null }]]), shut = new Set();
  // a bucket queue: costs are small, so a heap would be more code than it saves
  const Q = []; const put = (n, f) => { const b = Math.floor(f * 4); (Q[b] ||= []).push(n); };
  put(best.get(key(sx, sy)), h(sx, sy)); let b = 0, tries = 0, end = null;
  while (b < Q.length && tries < most) {
    const n = Q[b]?.pop(); if (!n) { b++; continue; }
    const k = key(n.x, n.y); if (shut.has(k)) continue;
    shut.add(k); tries++;
    if (n.x === tx && n.y === ty) { end = n; break; }
    for (const [dx, dy] of STEPS) {
      const x = n.x + dx, y = n.y + dy, kk = key(x, y);
      if (shut.has(kk) || !ok(x, y) || (dx && dy && (!ok(n.x + dx, n.y) || !ok(n.x, n.y + dy)))) continue;
      const g = n.g + (dx && dy ? Math.SQRT2 : 1) * NEAR[clear(x, y)], old = best.get(kk);
      if (old && old.g <= g) continue;
      const m = { x, y, g, up: n }; best.set(kk, m); const f = g + h(x, y); put(m, f); b = Math.min(b, Math.floor(f * 4));
    }
  }
  if (!end) return null;
  const P = []; for (let n = end; n; n = n.up) P.push([n.x, n.y]);
  P.reverse(); P[0] = [from[0], from[1]];
  const sees = (a, c) => { const d = Math.hypot(c[0] - a[0], c[1] - a[1]), m = Math.max(1, Math.ceil(d * 4)); for (let i = 0; i <= m; i++) if (!ok(Math.round(a[0] + (c[0] - a[0]) * i / m), Math.round(a[1] + (c[1] - a[1]) * i / m))) return false; return true; };
  const out = [P[0]]; for (let i = 0; i < P.length - 1;) { let j = P.length - 1; while (j > i + 1 && !sees(P[i], P[j])) j--; out.push(P[j]); i = j; }
  return out;
}

// ── the ship ──
// `isWater(x, y)` by whole tile; `wind()` is { ms, from } or null; `berthAt(x, y)` is the heading she lies on beside a
// pier there, or null. `on` hears: knot(knot), tile(x, y), done(how) with 'arrived', 'stopped' or 'shoal'.
export function createShip({ id = 'ship', isWater: waterAt, wind = () => null, berthAt = () => null, on = {}, now = () => Date.now(), timers = true }) {
  const clear = clearanceOver(waterAt), turning = turningOver(clear), isWater = (x, y) => clear(x, y) > 0;
  let s = newShip(), o = newOrders(), at = 0, knot = null, job = null, looked = 0, timer = null, tile = [0, 0];

  // What she has to do without. An engine that's cold or tripped is out of every order and every rehearsal alike.
  let out = null;
  const lim = (q) => (out ? { ...q, out } : q), dead = () => !!(out?.port && out?.stbd);
  // Asked with everything running, whatever's running now: would she go, once her engines are up?
  const asIf = (fn) => { const was = out; out = null; try { return fn(); } finally { out = was; } };

  // `still`: at rest and made fast, so no wind on her. Without that a page would blow her off her berth by itself.
  // `n`: the second order in one of her steps carries the same time as the first, and this says which came after
  const send = (still = false) => { const n = knot?.t === at ? (knot.n || 0) + 1 : 0; knot = { id, ...knotOf(at, s, o, still ? null : wind()), ...(n ? { n } : {}), ...(still ? { still: 1 } : {}) }; on.knot?.(knot); };
  function order({ out: _, ...next }) { o = lim(next); s.leg = 1; s.spin = 0; s.held = 0; send(); }
  function sleep() { if (timer) clearInterval(timer); timer = null; }
  function wake() { if (at < now() - STEP_MS) at = now(); if (timers && !timer) { timer = setInterval(tick, TICK_MS); timer.unref?.(); } }
  function finish(how) {
    job = null; o = newOrders(); s.held = 0; for (const k of ['u', 'v', 'r', 'port', 'stbd', 'rud']) s[k] = 0;
    send(true); sleep(); on.done?.(how);
  }

  // Coming to rest from here: astern till she's nearly stopped, and then hold where that leaves her
  const stopping = (q) => { const k = Math.min(1, 0.35 + Math.abs(q.u) * 0.2) * Math.sign(q.u || 1); return { ...newOrders(), port: -k, stbd: -k }; };
  const restAt = (q) => { const run = q.u * Math.abs(q.u) / (2 * SHIP.hold.accel) / TILE_M, h = q.hdg * RAD; return { x: q.x + Math.sin(h) * run, y: q.y - Math.cos(h) * run, hdg: q.hdg }; };
  // Or with no engines at all: the anchor goes, drags, and brings her up. The distance is ship-motion.js holdStep's own.
  const bitesAt = (q) => { const u = Math.abs(q.u), slow = Math.min(u, 1.5), run = Math.sign(q.u) * ((u * u - slow * slow) / (5 * SHIP.hold.accel) + slow * slow / (2 * SHIP.hold.accel)) / TILE_M, h = q.hdg * RAD; return { x: q.x + Math.sin(h) * run, y: q.y - Math.cos(h) * run, hdg: q.hdg }; };
  // If she carried on as she is for a few seconds and then stopped, would she still be afloat?
  function comesToRest(q0, w, as = o) {
    const q = { ...q0 }; let k = lim(as);
    const run = (steps, until) => { for (let i = 0; i < steps && !until?.(); i++) { stepShip(q, k, w); if (i % 5 === 0 && groundedAt(q, isWater)) return false; } return true; };
    if (!run(WATCH_S * 1000 / STEP_MS)) return false;
    if (dead()) { k = lim({ ...newOrders(), end: bitesAt(q) }); q.held = 0; return run(600, () => q.held === 2) && !groundedAt(q, isWater); }
    k = lim(stopping(q)); q.held = 0; if (!run(900, () => Math.abs(q.u) < 0.4)) return false;
    k = lim({ ...newOrders(), end: restAt(q) }); q.held = 0; return run(250) && !groundedAt(q, isWater);
  }

  // A stage is one order and how it ends: at rest, or near enough to go on (`loose`), or never (`stand`)
  const stageDone = (g, q) => (g.stand ? false : g.turn != null ? Math.abs(turnTo(q.hdg, g.turn)) < 8 : g.loose ? Math.hypot(q.x - g.o.end.x, q.y - g.o.end.y) < 0.3 && Math.abs(turnTo(q.hdg, g.o.end.hdg)) < 6 : q.held === 2);
  // Run the stages on a copy of her: how long they take, or null if she touches (and then `hitAt` says which stage and
  // where). A standing order is run until she's round.
  let hitAt = null, roundAt = null;   // (and as she is when she's round)
  function rehearse(stages) {
    const q = { ...s }, w = wind(); let t = 0; hitAt = null;
    for (const g of stages) {
      q.leg = 1; q.spin = 0; q.held = 0; const go = lim(g.o);
      for (let i = 0; ; i++) {
        if (g.stand ? Math.abs(turnTo(q.hdg, g.stand.hdg)) < 12 : stageDone(g, q)) break;
        stepShip(q, go, w); t += STEP_MS / 1000;
        if ((i % 5 === 0 && groundedAt(q, isWater)) || t > (g.stand ? 240 : LONGEST_S)) { hitAt = { stage: stages.indexOf(g), x: q.x, y: q.y }; return null; }
      }
    }
    roundAt = q;
    return t;
  }
  // Once she's round, is there water to run down? Without this she took the order, cast off, and rang down again two
  // seconds later for a shore she could always see (45 m of water ahead of a 55 m ship, off her own berth).
  function runsOn(order, w) {
    const q = { ...roundAt }; order = lim(order);
    // (asked all the way along, as the watch does when she's really going)
    for (let i = 1; i <= LEAST_RUN_S * 1000 / STEP_MS; i++) { stepShip(q, order, w); if (i % 5 === 0 && groundedAt(q, isWater)) return false; if (i % (LOOK_MS / STEP_MS) === 0 && !comesToRest(q, w, order)) return false; }
    return true;
  }
  // The ways of setting off along a course from here: straight away, turning where she is, or sliding over to somewhere
  // there's room and then going, turned or not
  function* waysOut(courseFrom) {
    const [mx, my] = middleOf(s);
    for (const spot of [null, ...turning(mx, my, 3)]) {
      const from = spot ? poseAbout(spot[0], spot[1], s.hdg) : s, course = courseFrom([from.x, from.y]); if (!course) continue;
      if (spot && (spot[2] < 0.25 || groundedAt(from, isWater))) continue;
      const pre = spot ? [{ o: { ...newOrders(), end: from }, loose: true }] : [];
      yield { pre, course };
      const h = bearingOf(course[1][0] - course[0][0], course[1][1] - course[0][1]);
      if (Math.abs(turnTo(from.hdg, h)) > 25) { const turn = poseAbout(spot ? spot[0] : mx, spot ? spot[1] : my, h); yield { pre: [...pre, { o: { ...newOrders(), end: turn }, turn: h }], course: [[turn.x, turn.y], ...course.slice(1)] }; }
    }
  }
  const begin = (stages, extra) => { job = { stages, i: 0, ...extra }; wake(); order({ ...stages[0].o }); };

  // The ways of finishing: straight on to it, or square with it a little way off and then in sideways, as she left
  function waysIn(end, berth) {
    const out = [{ to: [end.x, end.y], post: [], end }];
    if (berth == null) return out;
    const h = berth * RAD;                      // the pier's to starboard, so off is to port
    for (const d of [1.6, 2.4]) { const q = { x: end.x - Math.cos(h) * d, y: end.y - Math.sin(h) * d, hdg: berth }; if (!groundedAt(q, isWater) && clear(Math.round(q.x), Math.round(q.y)) > 1) out.push({ to: [q.x, q.y], post: [{ o: { ...newOrders(), end } }], end: q, loose: true }); }
    return out;
  }

  // To lie at a tile: alongside if there's a pier, else on whatever heading she arrives with and there's room for
  function plan(x, y, kn) {
    if (!isWater(x, y)) return { why: 'land' };
    const near = Math.hypot(x - s.x, y - s.y) < 0.6, lies = berthAt(x, y);
    if (near && !job && (lies == null ? Math.hypot(x - s.x, y - s.y) < 0.2 : Math.hypot(x - s.x, y - s.y) < 0.05 && Math.abs(turnTo(s.hdg, lies)) < 1)) return { why: 'there' };
    // hardly any way to go, only round or across: on the thrusters where she is, with no course to follow. Straight there,
    // or off the quay a little, round, and back in
    if (near && lies != null) {
      const end = { x, y, hdg: lies }; if (groundedAt(end, isWater)) return { why: 'no room' };
      const h = lies * RAD, off = (d, hdg) => ({ x: x - Math.cos(h) * d, y: y - Math.sin(h) * d, hdg });
      for (const pre of [[], [off(1, lies)], [off(1.6, s.hdg), off(1.6, lies)], [off(2.4, s.hdg), off(2.4, lies)]]) {
        if (pre.some((q) => groundedAt(q, isWater))) continue;
        const stages = [...pre.map((q) => ({ o: { ...newOrders(), end: q }, loose: true })), { o: { ...newOrders(), end } }], sec = rehearse(stages);
        if (sec != null) return { stages, sec, course: null, end };
      }
      return { why: 'no room' };
    }
    if (!turning(x, y).length) return { why: 'narrow' };
    const P = chart(clear, turning, [s.x, s.y], [x, y]); if (!P) return { why: 'no channel' };
    const last = P.at(-1), prev = P.at(-2) || P[0], in_ = bearingOf(last[0] - prev[0], last[1] - prev[1]), berth = berthAt(x, y);
    const heads = berth != null ? [berth] : [0, 45, -45, 90, -90, 180].map((d) => (in_ + d + 360) % 360);
    const end = heads.map((hdg) => ({ x, y, hdg })).find((e) => !groundedAt(e, isWater));
    if (!end) return { why: 'no room' };
    let quick = null; const dead = new Set();   // ways of setting off that touch before she's under way, whatever the speed
    for (const speed of [kn, Math.min(kn, 8), Math.min(kn, 5)]) {
      const ins = waysIn(end, berth); let k = 0, way = -1;
      for (const { pre, course: C } of waysOut((a) => (a[0] === s.x && a[1] === s.y ? P : chart(clear, turning, a, [x, y])))) {
        if (dead.has(++way)) continue;
        // touching near the start is the setting off's fault, so try the next of those; near the end it's the arriving's
        for (; k < ins.length; k++) {
          const I = ins[k], course = [...C.slice(0, -1), I.to]; if (course.length === 2 && Math.hypot(I.to[0] - C[0][0], I.to[1] - C[0][1]) < 0.3) continue;
          const stages = [...pre, { o: { ...newOrders(), course, end: I.end, kn: speed }, loose: I.loose }, ...I.post], t = rehearse(stages);
          if (t != null) { if (!quick || t < quick.sec) quick = { stages, sec: t, course, end }; break; }
          if (hitAt.stage < pre.length) dead.add(way);
          if (hitAt.stage < pre.length || Math.hypot(hitAt.x - s.x, hitAt.y - s.y) < Math.hypot(hitAt.x - x, hitAt.y - y)) break;
        }
        if (k === ins.length || (quick && !pre.length)) break;       // straight off and clear: nothing beats it at this speed
      }
      if (quick) return quick;
    }
    return { why: 'no room' };
  }

  const idle = (q) => !q.port && !q.stbd && !q.thr;
  let slack = 0;
  function look() {
    if (job?.hands) { slack = idle(o) && Math.hypot(s.u, s.v) < 0.35 && Math.abs(s.r) < 0.004 ? slack + LOOK_MS / 1000 : 0; if (slack >= SLACK_S) { halt('stopped'); return; } }
    if (job?.stopping) { if (Math.abs(s.u) < 0.4 && !o.end) order({ ...newOrders(), end: restAt(s) }); return; }
    if (groundedAt(s, isWater) || (job?.guard && !comesToRest(s, knot?.w))) halt('shoal');
  }
  function step() {
    stepShip(s, o, knot.w); at += STEP_MS;
    const x = Math.round(s.x), y = Math.round(s.y);
    if (x !== tile[0] || y !== tile[1]) { tile = [x, y]; on.tile?.(x, y); }
    const g = job && job.stages[job.i];
    if (g && stageDone(g, s)) { if (++job.i < job.stages.length) order({ ...job.stages[job.i].o }); else return finish(job.how || 'arrived'); }
    if (at - looked >= LOOK_MS) { looked = at; look(); }
    if (at - knot.t >= KNOT_MS) send();
  }
  function tick() {
    const t = now(); if (!job) return sleep();
    if (t - at > ASLEEP_MS) at = t - STEP_MS;
    while (job && at + STEP_MS <= t) step();
  }
  function halt(how = 'stopped') {
    if (!job || job.stopping) return false;
    if (dead()) return anchor();
    begin([{ o: stopping(s) }], { stopping: true, how });
    if (Math.abs(s.u) < 0.4) look();
    return true;
  }
  function anchor() { begin([{ o: { ...newOrders(), end: bitesAt(s) } }], { stopping: true, anchor: true, how: 'anchor' }); return true; }
  // WHAT SHE HAS LEFT HAS CHANGED: an engine's cut out, or come back. With none she's brought up on her anchor, and so she
  // is with one if one can't stop her in time. A charted passage is a two-engine job and it's called off; a heading or
  // hands on the levers carry on with what there is. Answers what became of it: 'anchor', 'off', 'on' or null at rest.
  function limit(next) {
    const worse = !!next && ((next.port && !out?.port) || (next.stbd && !out?.stbd));
    out = next || null;
    if (!job) return null;
    if (job.anchor) return 'anchor';
    if (dead() || (worse && !job.stopping && !comesToRest(s, knot?.w))) { anchor(); return 'anchor'; }
    if (worse && job.to) { halt('trip'); return 'off'; }
    order({ ...o });
    return 'on';
  }

  return {
    // where she lies when nothing's running her: at boot, or put there by hand
    place(x, y, hdg) { sleep(); job = null; s = newShip({ x, y, hdg }); o = newOrders(); at = now(); tile = [Math.round(x), Math.round(y)]; send(true); },
    goTo(x, y, kn = 10) { const p = plan(x, y, kn); if (p.why) return p; begin(p.stages, { to: [x, y], sec: p.sec, course: p.course }); return p; },
    // Come round to a heading and hold it, at `kn`, till told otherwise or there's no more water
    // (`dry`: only say whether she could)
    steer(hdg, kn = 8, dry = false) {
      const far = 60, line = (a) => [a, [a[0] + Math.sin(hdg * RAD) * far, a[1] - Math.cos(hdg * RAD) * far]];
      let round = false;
      // Straight round at any speed before anything fancier: under way at nine knots she'd otherwise back up to a roomier
      // spot, so as to take the turn at the full speed she was asked for.
      for (const { pre } of waysOut(line)) for (const speed of new Set([kn, Math.min(kn, 8), Math.min(kn, 5)])) {
        const g = { o: { ...newOrders(), hdg, kn: speed }, stand: { hdg } }, stages = [...pre, g];
        if (rehearse(stages) == null) continue;
        round = true;
        if (runsOn(g.o, wind())) { if (!dry) begin(stages, { guard: true, hdg }); return { stages, kn: speed }; }
      }
      return { why: round ? 'short' : 'no room' };
    },
    // HANDS ON: the rudder in degrees and both telegraphs and the thruster, -1 to 1, straight from the wheel. The watch
    // looks out for her as it does under a standing order, and while it's stopping her for the shore nobody's hands are
    // listened to. Lying still with nothing asked of her she isn't cast off. Says why not, or nothing.
    conn(orders) {
      if (job?.stopping && (job.how === 'shoal' || job.anchor)) return { why: job.how };
      const n = { ...newOrders() }; for (const k of ['port', 'stbd', 'thr']) n[k] = Math.max(-1, Math.min(1, Number(orders[k]) || 0));
      n.rud = Math.max(-SHIP.rudderMax, Math.min(SHIP.rudderMax, Number(orders.rud) || 0));
      if (!job && idle(n)) return {};
      // a lever pushed over with that engine cold moves nothing, so she isn't cast off for it
      if (!job && idle({ port: out?.port ? 0 : n.port, stbd: out?.stbd ? 0 : n.stbd, thr: out?.thr === 0 ? 0 : n.thr })) return { why: 'cold' };
      if (job?.hands) { job.stages[0].o = n; order({ ...n }); } else { slack = 0; begin([{ o: n, stand: { hdg: 0 } }], { guard: true, hands: true }); }
      return {};
    },
    // Hands off: under way she's held on the heading and at the speed she's doing; else she's brought to rest
    letGo() {
      if (!job?.hands) return null;
      const kn = s.u / KT_MS;
      if (kn < LEAST_KN) { halt('stopped'); return { stopping: true }; }
      const S = this.steer(Math.round(s.hdg) % 360, Math.min(13, Math.max(4, Math.round(kn * 2) / 2)));
      if (S.why) { halt('stopped'); return { stopping: true }; }
      return S;
    },
    halt, tick, sleep, limit,
    // whether she could, once her engines are up: why not, or null
    wouldSteer(hdg, kn) { return asIf(() => this.steer(hdg, kn, true)).why || null; },
    wouldGo(x, y, kn) { return asIf(() => plan(x, y, kn)).why || null; },
    get out() { return out; },
    dark: false,   // no power aboard (index.js says): it goes out with her knot
    get knot() { return knot; }, get state() { return s; }, get job() { return job; }, get at() { return at; }, get tile() { return tile; },
    get underway() { return !!job; }, get still() { return isStill(s); },
    clear, turning, plan,
  };
}
