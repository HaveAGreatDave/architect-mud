// Gate for the street traffic (client/shared/street-traffic.js, docs/proposals/ambient-traffic.md phase 3).
//
// 1. The street lanes bake is fresh and every lane is well formed (bake-street-lanes.mjs --check).
// 2. Every tile a lane runs over is a road in the map snapshot, so no car drives through a building.
// 3. The same (lane, slot, time) gives the same car twice, and a car never jumps between frames.
// 3b. Its motion has no steps at 60 fps, free or waiting behind a vehicle (traffic-smooth.mjs), and it
//    lands: nose well up, falling under 0.5 m/s as it touches, dust flying, then level on the road.
// 4. A car is slower over its zebra than on the open lane.
// 5. A car on the lane is always on its own right-hand half of the 4 m lane.
// 5b. No car appears or vanishes near the ground: a pass starts and ends up over the roofs.
// 6. GLASS draws them: a street-level frame with only street cars in its contacts collects geometry
//    or a card for them, and doesn't throw.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STREET_LANES } from '../../client/shared/street-lanes.js';
import { streetSlot, streetHold, STREET } from '../../client/shared/street-traffic.js';
import { TILE_M, FT_M } from '../../client/shared/world-scale.js';
import { worstSteps, stepFails, FRAME_MS, LIMITS } from './traffic-smooth.mjs';
import { stepDust, eachDust, dustCount, resetDust, DUST } from '../../client/game/js/panels/glass/hover-dust.js';

const fails = [];
const fail = (m) => fails.push(m);
try { execFileSync(process.execPath, [fileURLToPath(new URL('../content/bake-street-lanes.mjs', import.meta.url)), '--check'], { stdio: 'pipe' }); }
catch (e) { fail(String(e.stderr || e.message).trim()); }

const { cells } = JSON.parse(readFileSync(new URL('../../client/game/flightsim-world.json', import.meta.url), 'utf8'));
for (const l of STREET_LANES) {
  for (let i = 1; i < l.points.length; i++) {
    const [a, b] = [l.points[i - 1], l.points[i]];
    const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    for (let k = 0; k <= n; k++) {
      const x = a[0] + Math.sign(b[0] - a[0]) * k, y = a[1] + Math.sign(b[1] - a[1]) * k, c = cells[x + ',' + y];
      if (!c || !c.road || c.bt) { fail(`${l.id}: ${x},${y} isn't a street`); break; }
    }
  }
}

const DAY0 = Date.UTC(2026, 11, 8);
for (const l of STREET_LANES) {
  let slowZ = Infinity, fastOpen = 0;
  for (let i = 0; i < l.slots; i++) {
    let prev = null;
    for (let t = 0; t < 2 * l.period_s * 1000; t += 100) {
      const c = streetSlot(l, i, DAY0 + t, 8);
      if (JSON.stringify(c) !== JSON.stringify(streetSlot(l, i, DAY0 + t, 8))) { fail(`${l.id} slot ${i}: two answers for one moment`); break; }
      if (c && prev && c.id === prev.id) {
        const m = Math.hypot(c.x - prev.x, c.y - prev.y) * TILE_M;
        if (m > STREET.AIR_V * 0.1 + 0.1) { fail(`${l.id} slot ${i}: jumped ${m.toFixed(1)} m in 100 ms`); break; }
      }
      if (t > 0 && c && (!prev || prev.id !== c.id) && c.alt < STREET.AIR_FT * 0.9) { fail(`${l.id} slot ${i}: a car appeared at ${c.alt} ft`); break; }
      if (prev && (!c || c.id !== prev.id) && prev.alt < STREET.AIR_FT * 0.9) { fail(`${l.id} slot ${i}: a car vanished at ${prev.alt} ft`); break; }
      if (c && c.onLane) {
        // Its right-hand half: off the centreline by SIDE_M, to the right of its heading.
        const nearest = l.points.reduce((best, p, k) => k ? Math.min(best, segDist(l.points[k - 1], p, c.x, c.y)) : best, Infinity) * TILE_M;
        if (Math.abs(nearest - STREET.SIDE_M) > 0.05) { fail(`${l.id}: a car ${nearest.toFixed(2)} m off the centreline`); break; }
        const onZ = (l.crossings || []).some(([x, y]) => Math.hypot(c.x - x, c.y - y) * TILE_M < 2);
        if (onZ) slowZ = Math.min(slowZ, c.ias); else fastOpen = Math.max(fastOpen, c.ias);
      }
      prev = c;
    }
  }
  if (slowZ < Infinity && slowZ >= fastOpen) fail(`${l.id}: no slower over the zebra (${slowZ} vs ${fastOpen} m/s)`);
}
// ── 3b. SMOOTH, AND IT LANDS ──
for (const l of STREET_LANES) {
  const span = 3 * l.period_s * 1000;
  for (const f of stepFails(worstSteps((t) => streetSlot(l, 0, t, 8), DAY0, DAY0 + span))) fail(`${l.id}: ${f}`);
  // A vehicle parked half way along the lane. The climb's limit is wider: on a four-tile lane a car it held up
  // is still catching up as it lifts off the end, and takes the same climb half as fast again. 1.9, not 1.8,
  // since it brakes over 26 m rather than 12 (HOLD.EASE_M) and has that much more to make up.
  const [a, b] = [l.points[0], l.points[l.points.length - 1]], rig = [{ x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }];
  for (const f of stepFails(worstSteps((t) => streetHold(streetSlot(l, 0, t, 8), rig), DAY0, DAY0 + span), { ...LIMITS, climb: 1.9 })) fail(`${l.id}, waiting: ${f}`);
  let prev = null, rear = 0, landed = 0;
  for (let t = DAY0; t < DAY0 + span; t += FRAME_MS) {
    const c = streetSlot(l, 0, t, 8);
    if (c?.arriving) rear = prev?.id === c.id || c.air > 100 ? Math.max(rear, c.pitch) : NaN;   // NaN: the walk began half way down
    if (c && prev && prev.id === c.id && prev.arriving && !c.arriving) {
      landed++;
      const fall = (prev.alt - c.alt) * FT_M / (FRAME_MS / 1000);
      if (rear < 12) fail(`${l.id}: it only reared back ${rear.toFixed(1)} degrees to land`);
      if (fall > 0.5) fail(`${l.id}: it hit the road at ${fall.toFixed(2)} m/s`);
      if (!(c.wash > 0.8)) fail(`${l.id}: no dust as it touched (wash ${c.wash.toFixed(2)})`);
      const s = streetSlot(l, 0, t + 3500, 8);
      if (s && s.id === c.id && s.onLane && s.air === 0 && Math.abs(s.alt - STREET.RIDE_FT) > 0.2) fail(`${l.id}: still bobbing at ${s.alt.toFixed(2)} ft 3.5 s after it landed`);
      rear = 0;
    }
    prev = c;
  }
  if (!landed) fail(`${l.id}: no car landed on it in three periods`);
}
// The dust: thrown by a landing, left where it was thrown, gone a few seconds later, never past its cap.
{
  resetDust();
  let most = 0, t = 1000;
  for (; t < 4000; t += FRAME_MS) { stepDust([0, 1, 2, 3, 4, 5].map((i) => ({ id: 'c' + i, x: 10 + i, y: 10, wash: 1, dry: true })), t); most = Math.max(most, dustCount()); }
  if (most < 100 || most > DUST.max) fail(`the dust had ${most} pieces at most; it should be 100 to ${DUST.max}`);
  let bad = 0;
  const ok = (...v) => { if (!v.every(Number.isFinite)) bad++; };
  eachDust(t, [3, 1], { puff: ok, grit: ok, scrap: (q, rgb, a) => ok(a, ...q.flat(), ...q.map((k) => (k[2] > 0 ? 1 : NaN))) });
  if (bad) fail(`${bad} pieces of dust had no place, or were under the road`);
  for (const end = t + 7000; t < end; t += FRAME_MS) stepDust([], t);
  if (dustCount()) fail(`${dustCount()} pieces of dust never settled`);
  resetDust();
}
function segDist(a, b, x, y) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
  return Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
}

// ── 6. GLASS DRAWS THEM ──
{
  const { loadWindshield, stubCanvas } = await import('./dom-stub.mjs');
  const { streetTrafficNear } = await import('../../client/shared/street-traffic.js');
  const { KT_MS } = await import('../../client/shared/world-scale.js');
  const ws = await loadWindshield();
  stubCanvas('__street', 900, 500);
  const X = 905, Y = 916;
  let cars = [];
  for (let t = DAY0 + 8 * 3600e3; t < DAY0 + 9 * 3600e3 && !cars.length; t += 1000) cars = streetTrafficNear(STREET_LANES, X, Y, 4, t, 8, 6).filter((c) => c.onLane);
  if (!cars.length) fail('no street car within 4 tiles of 905,916 in the 08:00 hour');
  else {
    cars = cars.filter((c) => c.onLane);
    const list = cars.map((c) => ({ ...c, dx: c.x - X, dy: c.y - Y, rng: Math.hypot(c.x - X, c.y - Y), sizeMul: 1, ias: c.ias / KT_MS, altDiff: c.alt }));
    const N = 41;
    const map = Array.from({ length: N }, () => Array.from({ length: N }, () => ({ kind: 'land', biome: 'city', flr: 0 })));
    const view = { cls: 'merlin', phase: 'ground', worldBlend: 1, height: 0, eyeH: 0.12, fovMul: 1.2, hour: 8, weather: 'clear',
      speed: 0, map, resFloor: 1, mapCenter: { x: X, y: Y }, mapOffset: { x: 0, y: 0 }, contacts: list,
      // facing the nearest car
      heading: Math.round(((Math.atan2(list[0].dx, -list[0].dy) * 180 / Math.PI) + 360) % 360) };
    const was = { gl: ws.RENDER_TUNE.gl, f: ws.RENDER_TUNE.glFloor, s: ws.RENDER_TUNE.glShip, px: ws.RENDER_TUNE.pixel };
    ws.RENDER_TUNE.gl = 1; ws.RENDER_TUNE.glFloor = 1; ws.RENDER_TUNE.glShip = 1; ws.RENDER_TUNE.pixel = 16;
    const shoot = (v) => {
      let seen = null;
      ws.installGLWorld((cells, cam, o) => { seen = { ship: (o.ship || []).length, cards: (o.scatter || []).filter((b) => /^ct:/.test(b.key)).length }; return []; });
      try { ws.paintWindshield('__street', v); } catch (e) { fail('GLASS threw drawing street traffic: ' + (e.stack || e)); }
      ws.installGLWorld(null);
      return seen;
    };
    const bare = shoot({ ...view, contacts: null }), full = shoot(view);
    Object.assign(ws.RENDER_TUNE, { gl: was.gl, glFloor: was.f, glShip: was.s, pixel: was.px });
    if (!bare || !full) fail('the GL frame never ran');
    else if (!(full.ship - bare.ship + full.cards - bare.cards > 0)) fail(`${list.length} street cars in the contacts and GLASS collected nothing for them`);
    else if (process.argv.includes('--verbose')) console.log(`street-traffic: ${list.length} cars, ${full.cards - bare.cards} cards, ${full.ship - bare.ship} ship faces`);
  }
}

if (fails.length) { console.error('street-traffic: ' + fails.length + ' failure(s)\n' + fails.slice(0, 20).join('\n')); process.exit(1); }
