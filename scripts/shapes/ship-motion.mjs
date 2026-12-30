// ship-motion — the Echelon's sea trials (client/shared/ship-motion.js, docs/proposals/echelon-superyacht.md).
//
//   node scripts/shapes/ship-motion.mjs            the checks
//   node scripts/shapes/ship-motion.mjs --table    and her figures, for tuning
//
// Two things to hold. She has to handle like the ship she's fitted to: the Amels 180's published speeds, and the
// turning, checking and stopping limits of IMO MSC.137(76), which every ship over 100 m has to pass and which a yacht
// this size should pass easily. And the server and every page have to put her in the same place from the same knot, or
// somebody aboard is standing in a wall.
import { SHIP, STEP_S, STEP_MS, newShip, newOrders, stepShip, knotOf, followKnot, leverFor, turnTo, bearingOf, isStill, groundedAt, OUTLINE } from '../../client/shared/ship-motion.js';
import { TILE_M, KT_MS } from '../../client/shared/world-scale.js';

const TABLE = process.argv.includes('--table');
let n = 0, fails = 0;
const f = (x, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : String(x));
const check = (name, ok, say = '') => { n++; if (!ok) fails++; if (!ok || TABLE) console.log(`  ${ok ? '✓' : '✗'} ${name}${say ? `: ${say}` : ''}`); };
const kn = (ms) => ms / KT_MS, L = SHIP.L;
const run = (s, o, sec, each) => { for (let i = 0; i < sec / STEP_S; i++) { stepShip(s, typeof o === 'function' ? o(s, i * STEP_S) : o); if (each?.(s, (i + 1) * STEP_S)) return (i + 1) * STEP_S; } return Infinity; };
const ahead = (ms) => { const s = newShip(); s.u = ms; s.port = s.stbd = leverFor(ms); return s; };
const lever = (k) => ({ ...newOrders(), port: k, stbd: k });
// the middle of her, metres, from the tiles she's kept in
const mid = (s) => { const h = s.hdg * Math.PI / 180; return [s.x * TILE_M + Math.sin(h) * SHIP.mid, -s.y * TILE_M + Math.cos(h) * SHIP.mid]; };

// ── speed ──
{ const s = newShip(); let to10 = 0; run(s, lever(1), 600, (q, t) => { if (!to10 && kn(q.u) >= 10) to10 = t; });
  check('flat out she does 15.5 knots', Math.abs(kn(s.u) - 15.5) < 0.3, f(kn(s.u)));
  check('and takes the best part of a minute to reach 10', to10 > 30 && to10 < 100, `${f(to10, 0)} s`); }
for (const k of [4, 8, 13]) { const s = newShip(); run(s, lever(leverFor(k * KT_MS)), 900); check(`the lever for ${k} knots gives ${k}`, Math.abs(kn(s.u) - k) < 0.25, `${f(kn(s.u), 2)} at ${f(leverFor(k * KT_MS), 2)}`); }
{ const s = newShip(); run(s, lever(-1), 300); check('astern she makes 6 to 11', kn(-s.u) > 6 && kn(-s.u) < 11, f(kn(-s.u))); }

// ── stopping (5.3.4: the track reach full astern is no more than 15 lengths) ──
{ const s = ahead(SHIP.max), a = mid(s), t = run(s, lever(-1), 600, (q) => q.u <= 0), b = mid(s), d = Math.hypot(b[0] - a[0], b[1] - a[1]) / L;
  check('full astern stops her in 2 to 8 lengths', d > 2 && d < 8, `${f(d)} L, ${f(t, 0)} s`); }
{ const s = ahead(SHIP.cruise), a = mid(s); run(s, lever(0), 120); check('engines stopped, she carries her way two minutes on', kn(s.u) > 1.5, `${f(kn(s.u))} kn, ${f(Math.hypot(mid(s)[0] - a[0], mid(s)[1] - a[1]) / L)} L`); }

// ── the turning circle, 35 degrees of rudder (5.3.1: advance no more than 4.5 lengths, tactical diameter 5) ──
for (const side of [1, -1]) {
  const s = ahead(SHIP.max), v0 = s.u, o = { ...lever(s.port), rud: 35 * side }, a = mid(s); let adv = 0, tac = 0, turned = 0, was = 0;
  const t360 = run(s, o, 900, (q) => { turned += Math.abs(turnTo(was, q.hdg)); was = q.hdg; const m = mid(q); if (!adv && turned >= 90) adv = (m[1] - a[1]) / L; if (!tac && turned >= 180) tac = Math.abs(m[0] - a[0]) / L; return turned >= 540; });
  const lost = 1 - Math.hypot(s.u, s.v) / v0, drift = Math.atan2(Math.abs(s.v), s.u) * 180 / Math.PI, name = side > 0 ? 'starboard' : 'port';
  check(`to ${name}: advance inside 4.5 lengths`, adv > 1.8 && adv < 4.5, f(adv, 2));
  check(`to ${name}: tactical diameter inside 5, and no tighter than 2.2`, tac > 2.2 && tac < 5, f(tac, 2));
  check(`to ${name}: the turn takes a fifth to a half of her speed`, lost > 0.2 && lost < 0.5, `${f(lost * 100, 0)}%`);
  check(`to ${name}: she slides 5 to 20 degrees off her heading`, drift > 5 && drift < 20, `${f(drift)}, ${f(t360, 0)} s for a turn and a half`);
}

// ── answering the wheel (5.3.2: 10 degrees of rudder turns her 10 degrees within 2.5 lengths) ──
{ const s = ahead(SHIP.max), a = mid(s); run(s, { ...lever(s.port), rud: 10 }, 120, (q) => Math.abs(turnTo(0, q.hdg)) >= 10); const b = mid(s), d = Math.hypot(b[0] - a[0], b[1] - a[1]) / L;
  check('10 of rudder turns her 10 inside 2.5 lengths', d < 2.5, f(d, 2)); }
// ── meeting the swing (5.3.3: the zig-zag's overshoots; at under 10 s a length, 10 and 25 degrees, and 25 for the 20/20) ──
for (const [z, first, second] of [[10, 10, 25], [20, 25, 99]]) {
  const s = ahead(SHIP.max), n0 = s.port, over = []; let side = 1, peak = 0;
  run(s, () => ({ port: n0, stbd: n0, rud: z * side, thr: 0 }), 300, (q) => { const h = turnTo(0, q.hdg); if (h * side >= z) { side = -side; peak = 0; over.push(0); } if (over.length) { peak = Math.max(peak, -h * side - z); over[over.length - 1] = Math.max(over[over.length - 1], peak); } return over.length > 2; });
  check(`${z}/${z} zig-zag: first overshoot under ${first}`, over[0] > 0.5 && over[0] < first, f(over[0]));
  if (second < 99) check(`${z}/${z} zig-zag: second under ${second}`, over[1] < second, f(over[1]));
}

// ── standing still: the screws and the thruster ──
{ const s = newShip(); run(s, { ...newOrders(), port: 0.5, stbd: -0.62 }, 120); const rate = s.r * 180 / Math.PI; check('split engines spin her in her own length', rate > 0.5 && rate < 2.5 && Math.hypot(s.x, s.y) * TILE_M < SHIP.loa, `${f(rate, 2)} deg/s, moved ${f(Math.hypot(s.x, s.y) * TILE_M, 0)} m`); }
{ const s = newShip(); run(s, { ...newOrders(), thr: 1 }, 60); const slow = s.r * 180 / Math.PI, q = ahead(10 * KT_MS); run(q, { ...lever(q.port), thr: 1 }, 60);
  check('the bow thruster swings her at rest', slow > 0.4 && slow < 2.5, `${f(slow, 2)} deg/s`); check('...and does next to nothing at 10 knots', q.r * 180 / Math.PI < 0.12, `${f(q.r * 180 / Math.PI, 3)} deg/s`); }
{ const s = newShip(), w = { ms: 12, from: 270 }; for (let i = 0; i < 1800; i++) stepShip(s, newOrders(), w); check('a stiff breeze sets her down to leeward', s.x * TILE_M > 5 && kn(Math.hypot(s.u, s.v)) < 2, `${f(s.x * TILE_M, 0)} m in 3 min`); }
{ const s = newShip(); run(s, newOrders(), 60); check('left alone in a calm she stays put', s.x === 0 && s.y === 0 && isStill(s), 'yes'); }

// ── steering herself ──
const bends = { straight: [[897, 898], [875, 898]], dogleg: [[897, 898], [903, 897], [915, 903]], corner: [[880, 897], [890, 897], [890, 907]], back: [[897, 898], [905, 898], [905, 901], [890, 901]], short: [[897, 898], [899, 898]] };
for (const [name, P] of Object.entries(bends)) {
  const a = P.at(-2), b = P.at(-1), end = { x: b[0], y: b[1], hdg: bearingOf(b[0] - a[0], b[1] - a[1]) };
  const s = newShip({ x: P[0][0], y: P[0][1], hdg: 90 }), o = { ...newOrders(), course: P, end, kn: 13 }; let off = 0, top = 0, crash = 0, h0 = s.hdg;
  const len = P.slice(1).reduce((q, p, i) => q + Math.hypot(p[0] - P[i][0], p[1] - P[i][1]), 0) * TILE_M;
  const t = run(s, o, 1800, (q) => {
    top = Math.max(top, q.u); crash = Math.max(crash, Math.abs(turnTo(h0, q.hdg))); h0 = q.hdg;
    let d = 1e9; for (let i = 1; i < P.length; i++) { const [ax, ay] = P[i - 1], dx = P[i][0] - ax, dy = P[i][1] - ay, g = Math.max(0, Math.min(1, ((q.x - ax) * dx + (q.y - ay) * dy) / (dx * dx + dy * dy))); d = Math.min(d, Math.hypot(q.x - ax - dx * g, q.y - ay - dy * g)); }
    off = Math.max(off, d); return q.held === 2; });
  check(`${name}: she arrives and stops exactly there`, Number.isFinite(t) && s.x === end.x && s.y === end.y && s.hdg === end.hdg && !s.u, `${f(len, 0)} m in ${f(t, 0)} s, ${f(kn(len / t))} kn over all, ${f(kn(top))} at most`);
  check(`${name}: she never swings faster than a ship can`, crash / STEP_S < 3, `${f(crash / STEP_S, 2)} deg/s`);
  if (name !== 'back') check(`${name}: she keeps within two tiles of her course`, off < 2, f(off, 2));
}
{ const end = { x: 897, y: 898, hdg: 90 }, s = newShip({ x: 895.4, y: 896.8, hdg: 40 }), t = run(s, { ...newOrders(), end }, 600, (q) => q.held === 2);
  check('she shuffles on to a berth and lies still', Number.isFinite(t) && s.hdg === 90 && s.x === 897, `${f(t, 0)} s`); }

// ── the server and every page ──
{ // the server steps on from its own rounded knot; a page is given only the knots, late and out of step with the frames
  const s = newShip({ x: 897, y: 898, hdg: 90 }), P = bends.dogleg, o = { ...newOrders(), course: P, end: { x: 915, y: 903, hdg: 116 }, kn: 13 }, w = { ms: 6, from: 200 };
  let knot = knotOf(0, s, o, w), page = followKnot(JSON.parse(JSON.stringify(knot))), worst = 0, jump = 0, last = null, at = 0;
  for (let ms = 0; ms < 240000; ms += STEP_MS) {
    const p = page.poseAt(ms); worst = Math.max(worst, Math.hypot(p.x - s.x, p.y - s.y) * TILE_M, Math.abs(turnTo(p.hdg, s.hdg)));
    if (last) jump = Math.max(jump, Math.hypot(p.x - last.x, p.y - last.y) * TILE_M);
    last = p;
    stepShip(s, o, w); at = ms + STEP_MS;
    if (at % 5000 === 0) { knot = knotOf(at, s, o, w); page = followKnot(JSON.parse(JSON.stringify(knot))); }
  }
  check('a page and the server have her in one place', worst < 1e-6, `${worst.toExponential(1)} m`);
  check('and no frame jumps', jump < SHIP.max * STEP_S * 1.2, `${f(jump, 3)} m a step`);
  const bytes = JSON.stringify(knot).length; check('a knot is small', bytes < 420, `${bytes} bytes`); }
{ const s = ahead(6), k = knotOf(1000, s, lever(0.5)), p = followKnot(k); const a = p.poseAt(9000), b = p.poseAt(3000), c = followKnot(k).poseAt(3000);
  check('asked for an earlier moment, a page goes back', b.x === c.x && b.y === c.y && a.y < b.y, 'yes'); check('between two steps she moves', p.poseAt(3050).y < p.poseAt(3010).y, 'yes');
  check('and a page that hears nothing stops guessing', p.poseAt(1e9).y === p.poseAt(2e9).y, 'yes'); }

// ── the shore, and anything a hand can do ──
{ const wet = (x, y) => y <= 900; check('her outline is her length', Math.abs(Math.max(...OUTLINE.map((p) => p[1])) - Math.min(...OUTLINE.map((p) => p[1])) - SHIP.loa) < 0.01, `${f(SHIP.loa)} m`);
  check('lying along the quay she floats, end on she doesn\'t', !groundedAt({ x: 897, y: 900, hdg: 90 }, wet) && !!groundedAt({ x: 897, y: 900, hdg: 0 }, wet), 'yes'); }
{ let bad = 0; for (let i = 0; i < 200; i++) { const s = newShip({ hdg: i * 31 }); s.u = (i % 17) - 6; for (let k = 0; k < 600; k++) stepShip(s, { port: Math.sin(i + k / 40), stbd: Math.cos(i * 2 + k / 33), rud: 60 * Math.sin(k / 25 + i), thr: Math.sin(k / 9) * 2 }, { ms: i % 30, from: i * 7 });
    if (![s.x, s.y, s.hdg, s.u, s.v, s.r].every(Number.isFinite) || Math.abs(kn(s.u)) > 20 || Math.abs(s.r) > 0.08) bad++; }
  check('nothing you can do at the helm breaks her', bad === 0, `${bad} of 200`); }

// ── told a heading ──
for (const [from, to, u] of [[270, 287, 0], [270, 287, 6], [270, 0, 6], [90, 270, 6], [350, 10, 3]]) {
  const s = { ...newShip({ hdg: from }), u, port: u ? leverFor(u) : 0, stbd: u ? leverFor(u) : 0 }, o = { ...newOrders(), hdg: to, kn: 11.6 }, way = Math.sign(turnTo(from, to)) || 1; let over = 0, round = null;
  for (let i = 0; i < 200 / STEP_S; i++) { stepShip(s, o); const e = -turnTo(s.hdg, to); if (Math.abs(e) < 90) over = Math.max(over, e * way); if (Math.abs(e) > 1) round = null; else round ??= i * STEP_S; }
  check(`told ${to} from ${from} at ${u} m/s, she comes to it and not past it`, over < 1 && round != null && round < 130, `over by ${over.toFixed(2)}°, steady after ${round?.toFixed(0)} s`);
}

if (fails) { console.log(`ship-motion: ${fails} of ${n} failed`); process.exit(1); }
console.log(`✓ ship-motion: ${n} checks passed`);
