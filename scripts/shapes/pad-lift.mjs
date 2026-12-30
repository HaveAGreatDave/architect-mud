// A PAD THAT'S ALSO A LIFT: THE GATE (docs/proposals/pad-lifts.md; client/shared/pad-lift.js, glass/pad-lifts.js).
//
//   1. the leaves only move while she's at one end of the shaft, so they never pass through her
//   2. bringing her up is putting her away run backwards, to the frame, and nothing jumps on the way
//   3. the roof is shut at both ends, whole across the opening, and there's a hole only while it isn't
//   4. every face is sound, and nothing of the leaves or the platform reaches past the opening
//   5. she's clear under the leaves before they close, however tall she is, and the hole reaches the shaft's floor
//   6. the leaves are lettered where the deck is (windshield.js helideckTex), or the marking jumps as the roof starts to move
//   7. from outside: a push gives a lift, its aircraft goes down with it, and a hole is cut only once the lift is in the
//      picture, the build being this thread's or another's
//   8. from under the deck there's no shaft hanging out of the ceiling
//   9. the roof a pad is on is one surface: two tops at one height flickered brown and white round the Solenne's
//
//   node scripts/shapes/pad-lift.mjs
import { loadWindshield } from './dom-stub.mjs';
import { readFileSync } from 'node:fs';
import { PAD_LIFT, PAD_PAINT, liftPhase, liftAt, liftFaces, liftHole, shaftFor, feetAt, platformAt, padRadius } from '../../client/shared/pad-lift.js';
import { TILE_M } from '../../client/shared/world-scale.js';
import { notePadLift, padLifts } from '../../client/game/js/panels/world-feed.js';
import { padLiftsOnto, drawPadLifts, padLiftsIn } from '../../client/game/js/panels/glass/pad-lifts.js';
import { padWellCount } from '../../client/game/js/panels/gl/pad-well.js';

let fails = 0, checks = 0;
const check = (name, ok, info = '') => { checks++; if (!ok) { fails++; console.log(`  ✗ ${name}${info ? ` — ${info}` : ''}`); } };
const N = 1400, at = Array.from({ length: N + 1 }, (_, i) => liftPhase(i / N));

// 1 and 2: the clock
check('the leaves are all the way open whenever she is between the ends', at.every((P) => !(P.rise > 0 && P.rise < 1) || P.open === 1));
check('the platform is at one end whenever the leaves are moving', at.every((P) => !(P.open > 0 && P.open < 1) || P.rise === 0 || P.rise === 1));
check('the guard glass is all the way up before the roof parts', at.every((P) => P.open === 0 || P.guard === 1));
check('going down is coming up backwards', at.every((_, i) => JSON.stringify(liftAt('down', i / N)) === JSON.stringify(liftAt('up', 1 - i / N))));
for (const k of ['open', 'rise', 'guard', 'posts', 'hop', 'spin']) {
  const span = Math.max(...at.map((P) => P[k])) - Math.min(...at.map((P) => P[k])) || 1;
  const step = Math.max(...at.slice(1).map((P, i) => Math.abs(P[k] - at[i][k]))) / span;
  check(`nothing jumps: ${k}`, step < 0.06, `${step.toFixed(3)} of its travel in one 10 ms step`);
}
const top = liftPhase(1), low = liftPhase(0);
check('she ends up on the deck, facing the way she stands', top.rise === 1 && top.hop === 0 && top.spin === 0 && !top.moving, JSON.stringify(top));
check('and down below at the other end', low.rise === 0 && !low.moving);

// 3: shut at both ends
check('shut at both ends, with no hole', [top, low].every((P) => P.open === 0 && P.guard === 0 && liftHole(P, 3, 5) === null));
check('a hole exactly while it is open', at.every((P) => !!liftHole(P, 3, 5) === P.open > 0.001));
const area = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const [x, , z] = p[i], [X, , Z] = p[(i + 1) % p.length]; a += x * Z - X * z; } return Math.abs(a / 2); };
const flat = (F, y0, y1) => F.filter((f) => f.n[1] === 1 && f.p.every((p) => p[1] > y0 && p[1] < y1));
for (const R of [2.8, 3.1, 4.3]) {
  const leaf = liftFaces(liftPhase(1), { R, depth: 5.2 }).filter((f) => f.c === '#575c62' && f.n[1] === 1 && f.p.every((p) => Math.abs(p[1] - 0.012) < 1e-6));
  const a = leaf.reduce((s, f) => s + area(f.p), 0), whole = Math.PI * R * R;
  check(`the leaves cover the whole opening when they're shut (${R} m)`, a > whole * 0.985 && a <= whole * 1.001, `${(a / whole * 100).toFixed(1)}%`);
}

// 4: the shape
for (const R of [2.8, 4.3]) for (const t of [0, 0.03, 0.1, 0.17, 0.4, 0.7, 0.86, 0.9, 0.94, 0.98, 1]) {
  const P = liftPhase(t), F = liftFaces(P, { R, depth: 6, paint: PAD_PAINT });
  const bad = F.find((f) => f.p.length < 3 || f.p.length > 8 || f.p.some((p) => p.some((v) => !Number.isFinite(v))) || Math.abs(Math.hypot(...f.n) - 1) > 1e-3 || !/^#[0-9a-f]{6}$/i.test(f.c));
  check(`every face is sound (${R} m, ${t})`, !bad, JSON.stringify(bad)?.slice(0, 160));
  const below = F.flatMap((f) => f.p).filter((p) => p[1] < -0.02 && Math.hypot(p[0], p[2]) > R + 0.03);
  check(`nothing under the deck is outside the hole (${R} m, ${t})`, !below.length, JSON.stringify(below[0]));
  if (P.moving) check(`a shaft is there before the hole is (${R} m, ${t})`, F.some((f) => f.p.every((p) => p[1] < -3)));
}
// the guard glass stands outside the opening, clear of the leaves
{ const F = liftFaces(liftPhase(0.5), { R: 3, depth: 5.2 }).filter((f) => f.m === 'glass'); check('there is guard glass round it, outside the opening', F.length > 8 && F.every((f) => f.p.every((p) => Math.hypot(p[0], p[2]) > 3))); }

// 5: the depth
for (const tall of [0, 1.4, 3.1, 4.6, 7]) {
  const depth = shaftFor(tall), P = liftPhase(0), hole = liftHole(liftPhase(0.4), 3, depth);
  check(`${tall} m tall: her top is under the leaves before they close`, feetAt(P, depth) + tall < -PAD_LIFT.LEAF_T - 0.5, (feetAt(P, depth) + tall).toFixed(2));
  check(`${tall} m tall: the hole reaches past the platform`, -hole.down < platformAt(P, depth) - 0.05);
}
check('a pad is as wide as its stand, or as the painted deck with none', padRadius({ len: 5.2, wid: 3 }) === 2.8000000000000003 && padRadius(null) === 4.3);

// 6: lettered as the deck is. The numbers are read out of helideckTex, so moving one there fails here
{
  const src = readFileSync(new URL('../../client/game/js/panels/windshield.js', import.meta.url), 'utf8');
  const art = src.slice(src.indexOf('function helideckTex('), src.indexOf('const fxArt'));
  const num = (re) => art.match(re)?.slice(1).map(Number);
  const [hh, hw, tt] = num(/hh = R2 \* ([\d.]+), hw = R2 \* ([\d.]+), tt = R2 \* ([\d.]+)/) || [];
  const rings = [...art.matchAll(/lineWidth = W \* ([\d.]+); circle\(([\d.]+)\); g\.stroke/g)].map((m) => [+m[2] - +m[1], +m[2] + +m[1]]);
  const M = 3.3, paint = '#123456', F = flat(liftFaces(liftPhase(1), { R: M, depth: 5.2, paint }), 0.013, 0.03).filter((f) => f.c === paint), P = F.flatMap((f) => f.p);
  check('the deck\'s marking can still be read out of windshield.js', hh > 0 && hw > 0 && tt > 0 && rings.length === 2, JSON.stringify([hh, hw, tt, rings]));
  const near = (a, b) => Math.abs(a - b) < 0.012;
  for (const [r0, r1] of rings) for (const r of [r0, r1]) check(`the leaves' circle at ${r.toFixed(3)} is the deck's`, P.some((p) => near(Math.hypot(p[0], p[2]) / M, r)));
  check('the H is as wide as the deck\'s', P.some((p) => near(Math.abs(p[0]) / M, hw + tt) && near(Math.abs(p[2]) / M, hh)) && P.some((p) => near(Math.abs(p[0]) / M, hw - tt) && near(Math.abs(p[2]) / M, hh)));
  // painted on, so half of it goes each way with the leaves, and none of it is left out over the hole
  const Q = liftPhase(0.11), s = Q.open * M, G = flat(liftFaces(Q, { R: M, depth: 5.2, paint }), 0.013, 0.03).filter((f) => f.c === paint).flatMap((f) => f.p);
  check('the lettering rides on the leaves', Q.open > 0.2 && Q.open < 0.9 && G.length > 20 && G.every((p) => Math.abs(p[0]) >= s - 1e-6 && Math.hypot(p[0], p[2]) < M + 0.01));
}

// 7: from outside
{
  const X = 912.25, Y = 907.75, cell = { bt: 'x' }, map = Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => cell));
  const H = { topZ: () => 0.7, fit: () => ({ mul: 1, mid: 0, tall: 2.4 / TILE_M }), held: () => null };
  const view = (o = {}) => ({ map, mapCenter: { x: 912, y: 909 }, mapOffset: { x: 0, y: 0 }, contacts: [], hideOwnShip: true, freeCam: { x: 0, y: 0, z: 2 }, ...o });
  const push = (dir) => { notePadLift({ x: 912, y: 908, px: X, py: Y, zone: 'z', dir, ms: 14000, r: 2.8, hdg: 90, id: 'a1', look: { cls: 'heli', livery: {} }, paint: '#ece2cc' }); return Date.now(); };
  const her = (v) => v.contacts.find((c) => c.id === 'a1');
  let t0 = push('down');
  check('a push is a lift, in its room\'s paint', padLifts(t0 + 10)?.length === 1 && padLifts(t0 + 10)[0].paint === '#ece2cc');
  const sink = [];
  // with nothing of it drawn yet there's no hole, whatever the clock says; one pass later there is
  let v = padLiftsOnto(view(), H, t0 + 7000);
  check('no hole before the lift is in the picture', padWellCount() === 0 && !!v.padDraws, `${padWellCount()} holes`);
  drawPadLifts(v, sink, 0, t0 + 7000);
  check('its faces go in with the solids, and it says so', sink.length > 200 && padLiftsIn().length === 1 && sink.every((r) => r.p.every((p) => p.every(Number.isFinite))));
  v = padLiftsOnto(view(), H, t0 + 7000);
  check('and then there is a hole', padWellCount() === 1);
  // drawn from another thread's build, it's that build's list which counts
  padLiftsOnto(view(), { ...H, held: () => [] }, t0 + 7000);
  check('no hole over a build from another thread that hasn\'t got it', padWellCount() === 0);
  padLiftsOnto(view(), { ...H, held: () => padLiftsIn() }, t0 + 7000);
  check('and one over a build that has', padWellCount() === 1);
  // where the lift stands: its faces are over the pad, in the window's frame
  const xs = sink.flatMap((r) => r.p).map((p) => p[0]), ys = sink.flatMap((r) => r.p).map((p) => p[1]);
  const mid = (a) => (Math.min(...a) + Math.max(...a)) / 2;
  check('it stands where the pad is', Math.abs(mid(xs) - (X - 912)) < 0.01 && Math.abs(mid(ys) - (Y - 909)) < 0.01, `${mid(xs)}, ${mid(ys)}`);
  // the aircraft
  const z = (ms) => her(padLiftsOnto(view(), H, t0 + ms))?.groundZ;
  check('she goes down with it', z(200) > 0.69 && z(6000) < z(4000) && z(9000) < z(6000), [200, 4000, 6000, 9000].map((m) => z(m)?.toFixed(3)).join(' '));
  check('stopped, dark and with no shadow on the street', (() => { const c = her(padLiftsOnto(view(), H, t0 + 200)); return c.power === 0 && c.lights === false && c.noShade && c.parked; })());
  check('gone once it has shut over her, though the feed still has her', !her(padLiftsOnto(view({ contacts: [{ id: 'a1', cls: 'heli', dx: 0.25, dy: -1.25 }] }), H, t0 + 14100)));
  drawPadLifts(padLiftsOnto(view(), H, t0 + 14100), sink, 0, t0 + 14100);
  check('no hole and nothing drawn after it', padWellCount() === 0 && !padLiftsIn().length);
  t0 = push('up');
  check('brought up she rises', z(4000) < z(8000) && z(8000) < z(11500) && z(11500) > 0.69, [4000, 8000, 11500].map((m) => z(m)?.toFixed(3)).join(' '));
  check('and is still there after it, till the feed has her', !!her(padLiftsOnto(view(), H, t0 + 20000)) && padLiftsOnto(view({ contacts: [{ id: 'a1', cls: 'heli', dx: 0.25, dy: -1.25 }] }), H, t0 + 20000).contacts.length === 1);

  // 8: an eye under the deck
  t0 = push('down');
  drawPadLifts(padLiftsOnto(view(), H, t0 + 7000), [], 0, t0 + 7000);
  v = padLiftsOnto(view({ freeCam: { x: 0, y: 0, z: 0.1 }, interiorInside: true }), H, t0 + 7000);
  check('from under the deck: no shaft, no hole, no aircraft through the ceiling', !v.padDraws && padWellCount() === 0 && !her(v));
  // the pad you're stood on draws its own: it comes as a hole alone
  v = padLiftsOnto(view({ padLifts: [{ own: true, x: X, y: Y, z: 0.7, hole: { r: 0.15, down: 0.3 } }] }), H, t0 + 7000);
  check('the pad you\'re on is only a hole here', padWellCount() === 1 && !v.padDraws && !her(v));
  padLiftsOnto(view({ padLifts: null }), H, t0 + 7000);
  check('and a view with none shuts them all', padWellCount() === 0);
}

// 9: one surface to a roof. Two level tops of different cladding at one height, lying over each other by a car's width or
// more, with nothing over them (a car park's core and its cyan band meet under the roof slab, where nobody sees them)
{
  const ws = await loadWindshield(), PADS = ['named:solenneresidences', 'named:marrowstreetparking', 'named:airportparkingplaza', 'type:vtol_dealer', 'type:vtol_salon', 'type:vtol_coachhouse'];
  const box = (q) => { const x = q.p.map((p) => p[0]), y = q.p.map((p) => p[1]); return [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)]; };
  const reg = new Map(ws.shapeModelRegistry().map((r) => [r.key, r.m]));
  for (const key of PADS) {
    const m = reg.get(key), tops = m ? ws.captureModelMesh(m, { fh: 0.44, h: 1 }).filter((q) => q.kind === 'roof' && typeof q.pal === 'string' && q.p.every((p) => Math.abs(p[2] - q.p[0][2]) < 1e-6)) : [];
    const clash = [];
    tops.forEach((a, i) => tops.slice(i + 1).forEach((b) => { if (a.pal === b.pal || Math.abs(a.p[0][2] - b.p[0][2]) > 1e-4) return;
      const A = box(a), B = box(b), w = (Math.min(A[1], B[1]) - Math.max(A[0], B[0])) * TILE_M, d = (Math.min(A[3], B[3]) - Math.max(A[2], B[2])) * TILE_M;
      const under = tops.some((q) => { const Q = box(q), h = (q.p[0][2] - a.p[0][2]) * TILE_M; return h > 0.01 && h < 0.6 && Q[0] <= Math.max(A[0], B[0]) && Q[1] >= Math.min(A[1], B[1]) && Q[2] <= Math.max(A[2], B[2]) && Q[3] >= Math.min(A[3], B[3]); });
      if (w > 3 && d > 3 && !under) clash.push(`${a.pal} and ${b.pal}, ${w.toFixed(1)} by ${d.toFixed(1)} m at ${(a.p[0][2] * TILE_M).toFixed(2)} m`); }));
    check(`${key}: no two tops share a height`, tops.length > 0 && !clash.length, m ? clash.join('; ') || 'no tops found' : 'no such model');
  }
}

console.log(`${fails ? '✗' : '✓'} pad-lift: ${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
