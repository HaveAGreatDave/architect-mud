// Gate for the street traffic (client/shared/street-traffic.js, docs/proposals/ambient-traffic.md phase 3).
//
// 1. The street lanes bake is fresh and every lane is well formed (bake-street-lanes.mjs --check).
// 2. Every tile a lane runs over is a road in the map snapshot, so no car drives through a building.
// 3. The same (lane, slot, time) gives the same car twice, and a car never jumps between frames.
// 4. A car is slower over its zebra than on the open lane.
// 5. A car on the lane is always on its own right-hand half of the 4 m lane.
// 5b. No car appears or vanishes near the ground: a pass starts and ends up over the roofs.
// 6. GLASS draws them: a street-level frame with only street cars in its contacts collects geometry
//    or a card for them, and doesn't throw.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STREET_LANES } from '../../client/shared/street-lanes.js';
import { streetSlot, STREET } from '../../client/shared/street-traffic.js';
import { TILE_M } from '../../client/shared/world-scale.js';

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
        if (m > STREET.CRUISE * 0.1 + 0.5) { fail(`${l.id} slot ${i}: jumped ${m.toFixed(1)} m in 100 ms`); break; }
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
