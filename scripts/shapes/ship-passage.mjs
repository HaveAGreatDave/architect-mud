// ship-passage — the Echelon taken round the real Basin (plugins/yacht/ship.js) with no server.
//
//   node scripts/shapes/ship-passage.mjs            the checks
//   node scripts/shapes/ship-passage.mjs --table    and every passage
//   node scripts/shapes/ship-passage.mjs berths     one part of them: berths, cross, shore or rest
//
// ship-motion.mjs says she handles like a ship. This says she can be taken anywhere on the map without touching it: she
// leaves her berth, lies alongside every pier she fits, crosses to tiles spread over the Basin, and stops short of the
// shore whatever heading she's told to hold. The water and the piers are the world's own.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createShip } from '../../plugins/yacht/ship.js';
import { takeKnot, shipPose, sailShips, forgetShips } from '../../client/game/js/panels/glass/ships.js';
import { groundedAt, followKnot, turnTo } from '../../client/shared/ship-motion.js';
import { STARBOARD_TO } from '../../client/shared/yacht-hull.js';
import { TILE_M, KT_MS } from '../../client/shared/world-scale.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..'), TABLE = process.argv.includes('--table');
const PART = process.argv.slice(2).find((a) => !a.startsWith('-')), part = (p) => !PART || PART === p;
let n = 0, fails = 0;
const check = (name, ok, say = '') => { n++; if (!ok) fails++; if (!ok || TABLE) console.log(`  ${ok ? '✓' : '✗'} ${name}${say ? `: ${say}` : ''}`); };

// ── the world's water and piers ──
// The water is off the baked map (one file, against the 18,000 in content/zones). It doesn't carry `flags.pier`, so the
// tiles at the water's edge are read for that. A pier's own tile is water underneath: she can't lie on it.
const wet = new Set(), piers = new Map(), SIDES = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
const cells = JSON.parse(readFileSync(join(ROOT, 'client', 'game', 'flightsim-world.json'), 'utf8')).cells;
for (const [k, c] of Object.entries(cells)) if (c.biome === 'water' && !c.bt) wet.add(k);
{ const edge = new Set(); for (const k of wet) { const [x, y] = k.split(',').map(Number); if (y >= 890 && y <= 930) for (const [dx, dy] of Object.values(SIDES)) if (!wet.has(`${x + dx},${y + dy}`)) edge.add(`${x + dx},${y + dy}`); }
  // (an id east of column 914 is one less than its tile)
  for (const k of edge) { const [x, y] = k.split(',').map(Number); for (const id of [x, x - 1]) { const f = join(ROOT, 'content', 'zones', `zone_district_${id}_${y}.json`); if (!existsSync(f)) continue; const z = JSON.parse(readFileSync(f, 'utf8')); if (z.flags?.pier && z.map_id === 'map_world') piers.set(`${z.grid_x},${z.grid_y}`, z.name); } } }
const isWater = (x, y) => wet.has(`${x},${y}`);
const berthAt = (x, y) => { for (const [k, [dx, dy]] of Object.entries(SIDES)) if (piers.has(`${x + dx},${y + dy}`)) return STARBOARD_TO[k]; return null; };
check('the Basin is there to sail', wet.size > 200 && piers.size > 3, `${wet.size} tiles of water, ${piers.size} piers`);

// A ship on a clock we turn by hand
function rig(x, y, hdg, wind = null) {
  let t = 1e6; const log = { tiles: [], knots: 0, done: null };
  const ship = createShip({ isWater, berthAt, wind: () => wind, now: () => t, timers: false, on: { tile: (a, b) => log.tiles.push([a, b]), knot: () => log.knots++, done: (h) => { log.done = h; } } });
  ship.place(x, y, hdg);
  // run till she's done, watching that she's never ashore and that a page following her knots agrees. `each` is asked at every step
  const run = (sec, each) => { let page = null, of = null, hit = null, off = 0; const t0 = t;
    while (t - t0 < sec * 1000) { t += 200; ship.tick(); each?.(t); const s = ship.state; hit ||= groundedAt(s, isWater);
      if (ship.knot !== of) { of = ship.knot; page = followKnot(JSON.parse(JSON.stringify(of))); }
      const p = page.poseAt(ship.at); off = Math.max(off, Math.hypot(p.x - s.x, p.y - s.y) * TILE_M);
      if (!ship.underway) break; }
    return { sec: (t - t0) / 1000, hit, off }; };
  return { ship, log, run };
}

// ── every berth she fits, from the jetty ──
const HOME = [897, 900, 90], TIGHT = new Set(['908,903', '908,904']);   // no room to line up off these two
const berths = []; for (const key of piers.keys()) { const [px, py] = key.split(',').map(Number); for (const [dx, dy] of Object.values(SIDES)) { const x = px + dx, y = py + dy, h = isWater(x, y) ? berthAt(x, y) : null; if (h != null && !groundedAt({ x, y, hdg: h }, isWater) && !berths.some((b) => b[0] === x && b[1] === y)) berths.push([x, y, h, piers.get(key)]); } }
check('she fits the Basin Jetty', berths.some((b) => b[0] === HOME[0] && b[1] === HOME[1] && b[2] === HOME[2]), `${berths.length} berths in all`);
let slow = 0, wide = 0;
const go = (R, x, y, name, want = null) => {
  const c0 = process.cpuUsage(), p = R.ship.goTo(x, y, 10), ms = (process.cpuUsage(c0).user) / 1000; slow = Math.max(slow, ms);
  if (p.why) { check(name, false, `${p.why} (${ms.toFixed(0)} ms)`); return false; }
  const r = R.run(2000), s = R.ship.state; wide = Math.max(wide, r.off);
  check(name, !r.hit && R.log.done === 'arrived' && s.x === x && s.y === y && (want == null || s.hdg === want), `${r.sec.toFixed(0)} s, planned ${p.sec.toFixed(0)}, ${p.stages.length} stage(s), ${p.course.length - 1} leg(s), ${ms.toFixed(0)} ms to plan${r.hit ? `, TOUCHED at ${r.hit}` : ''}`);
  return true;
};
if (part('berths')) for (const [x, y, h, name] of berths) { if (x === HOME[0] && y === HOME[1]) continue; if (TIGHT.has(`${x},${y}`)) { const R = rig(...HOME), p = R.ship.goTo(x, y, 10); check(`${name} (${x},${y}) is too tight, and she says so and stays put`, !!p.why && !R.ship.underway, p.why); continue; } const R = rig(...HOME); if (go(R, x, y, `to ${name} (${x},${y})`, h)) go(R, HOME[0], HOME[1], `...and home again`, HOME[2]); }

// ── tiles spread over the Basin, one after another, so she sets off on every heading ──
if (part('cross')) { const R = rig(...HOME), all = [...wet].map((k) => k.split(',').map(Number)), near = new Set([HOME.slice(0, 2).join()]), sea = [], roomy = (x, y) => R.ship.turning(x, y).length > 0;
  // only what joins on to where she lies: there's water on the map that doesn't
  for (const k of near) { const [x, y] = k.split(',').map(Number); if (R.ship.clear(x, y) >= 2 && roomy(x, y)) sea.push([x, y]); for (const [dx, dy] of Object.values(SIDES)) if (R.ship.clear(x + dx, y + dy) >= 2 && roomy(x + dx, y + dy)) near.add(`${x + dx},${y + dy}`); }
  check('there is a Basin to cross', sea.length > 100 && all.length > sea.length, `${sea.length} tiles she can lie on`); let bad = 0, went = 0, worst = 0, seed = 7;
  const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 24; i++) { const [x, y] = sea[Math.floor(next() * sea.length)], p = R.ship.goTo(x, y, 8 + 5 * next()); if (p.why === 'there') continue; if (p.why) { bad++; if (TABLE) console.log(`    ${x},${y}: ${p.why} from ${R.ship.state.x},${R.ship.state.y} on ${R.ship.state.hdg.toFixed(0)}`); continue; } const r = R.run(2000); went++; worst = Math.max(worst, r.sec); wide = Math.max(wide, r.off); if (r.hit || R.log.done !== 'arrived') { bad++; if (TABLE) console.log(`    ${x},${y}: touched ${r.hit}`); } }
  check('and to twenty-odd tiles over the Basin, one after another', bad === 0 && went > 15, `${went} passages, ${bad} bad, the longest ${worst.toFixed(0)} s`); }

// ── a standing order never puts her ashore ──
let took = 0, least = Infinity;
if (part('shore')) for (const from of [HOME, [886, 898, 0], [912, 898, 215]]) for (const hdg of [0, 45, 90, 135, 180, 225, 270, 315]) {
  const R = rig(...from), c0 = process.cpuUsage(), p = R.ship.steer(hdg, 13); slow = Math.max(slow, process.cpuUsage(c0).user / 1000); if (p.why) { check(`steer ${hdg} from ${from}`, from === HOME || p.why === 'short', p.why); continue; }
  let round = null, rang = null;   // when she was round, and when she rang down again
  const r = R.run(900, (t) => { if (Math.abs(turnTo(R.ship.state.hdg, hdg)) < 12) round ??= t; if (R.ship.job?.stopping) rang ??= t; });
  took++; least = Math.min(least, (rang - round) / 1000); if (TABLE) console.log(`    at ${p.kn} kn in ${p.stages.length} stage(s), held ${((rang - round) / 1000).toFixed(0)} s`); check(`steer ${hdg} from ${from}: she stops short of the shore`, !r.hit && R.log.done === 'shoal' && R.ship.still, `${r.sec.toFixed(0)} s, at ${R.ship.state.x.toFixed(1)},${R.ship.state.y.toFixed(1)}${r.hit ? ' TOUCHED ' + r.hit : ''} ${R.log.done}`);
}
if (part('shore')) check('a heading she takes, she holds a while, and the rest are refused', took >= 8 && least > 14, `${took} taken, the shortest held ${least.toFixed(0)} s`);
if (part('shore')) { const R = rig(897, 898, 270); R.ship.steer(270, 11.6); R.run(55); const u = R.ship.state.u, p = R.ship.steer(257, 11.6); R.run(16);
  check('the wheel put over at speed turns her there and then', !p.why && p.stages.length === 1 && u > 4 && Math.abs(turnTo(R.ship.state.hdg, 257)) < 9, `${p.why || p.stages.length + ' stage(s)'}, ${(u / KT_MS).toFixed(1)} kn, at ${R.ship.state.hdg.toFixed(1)} after 16 s`); }
// ── hands on, badly ──
if (part('shore')) { let bad = 0; for (let i = 0; i < 12; i++) { const R = rig(900, 898, i * 30); R.ship.conn({ port: 1, stbd: i % 3 ? 1 : 0.4, rud: (i % 5 - 2) * 17, thr: i % 2 }); const r = R.run(900); if (r.hit || !R.ship.still) bad++; } check('flat out with the wheel anywhere, the watch stops her', bad === 0, `${bad} of 12`); }
// ── stop, and a gale ──
if (part('rest')) { const R = rig(886, 898, 90); R.ship.goTo(912, 898, 13); R.run(60); const v = R.ship.state.u / KT_MS, x = R.ship.state.x; R.ship.halt(); const r = R.run(300); check('told to stop, she stops', R.log.done === 'stopped' && R.ship.still && !r.hit, `from ${v.toFixed(1)} kn in ${r.sec.toFixed(0)} s and ${((R.ship.state.x - x) * TILE_M).toFixed(0)} m`); check('and says nothing more once she has', !R.ship.underway, 'yes'); }
if (part('rest')) { const R = rig(...HOME, { ms: 14, from: 330 }), p = R.ship.goTo(880, 898, 10), r = p.why ? null : R.run(1500); check('a gale on the quay doesn\'t stop her sailing', !p.why && !r.hit && R.log.done === 'arrived', p.why || `${r.sec.toFixed(0)} s`); }
if (part('rest')) { const R = rig(...HOME); R.ship.goTo(885, 898, 10); const r = R.run(1500), t = R.log.tiles; check('she crosses her tiles one at a time', t.length > 8 && t.every((q, i) => !i || Math.max(Math.abs(q[0] - t[i - 1][0]), Math.abs(q[1] - t[i - 1][1])) === 1), `${t.length} tiles`); check('for a knot every five seconds or so', R.log.knots < r.sec / 5 + 8, `${R.log.knots} in ${r.sec.toFixed(0)} s`); }
// ── what a view does with her knots (client/game/js/panels/glass/ships.js) ──
if (part('rest')) {
  const R = rig(...HOME, { ms: 9, from: 0 }), skew = 1234567; R.ship.goTo(885, 898, 10);
  // a window opened while she's still at the berth: her cell is the tile she left, and stays there
  const win = () => { const m = Array.from({ length: 41 }, () => Array.from({ length: 41 }, () => ({ biome: 'water' }))); m[20][20] = { biome: 'water', mark: 'yacht', kn: JSON.parse(JSON.stringify({ ...R.ship.knot, sn: R.ship.at })) }; return m; };
  const map = win(); let worst = 0, jumps = 0, was = null, t = 0;
  while (R.ship.underway && t < 1500) { R.run(1); t++; const here = R.ship.at + skew; takeKnot(JSON.parse(JSON.stringify({ ...R.ship.knot, sn: R.ship.at })), here); sailShips(map, HOME[0], HOME[1], here); const c = map[20][20], s = R.ship.state, x = HOME[0] + (c.sub?.x || 0), y = HOME[1] + (c.sub?.y || 0); worst = Math.max(worst, Math.hypot(x - s.x, y - s.y) * TILE_M, Math.abs(turnTo(c.heading, s.hdg))); if (was && Math.hypot(x - was[0], y - was[1]) * TILE_M > 9) jumps++; was = [x, y]; }
  check('on a clock of its own, a view has her where the server does', worst < 0.05 && !jumps && t > 60, `${worst.toFixed(4)} m out at worst over ${t} s`);
  const p0 = shipPose('ship', R.ship.at + skew + 1000), p1 = shipPose('ship', R.ship.at + skew + 110000); check('and once she\'s stopped, no wind moves her', p0.x === p1.x && p0.y === p1.y && !map[20][20].wake, 'still');
  // lying there, a word about her gangway or her lights beats the window she came in, however many frames go by
  const m2 = win(), knot = () => JSON.parse(JSON.stringify(R.ship.knot)), at3 = R.ship.at + skew + 2000, look = () => { sailShips(m2, HOME[0], HOME[1], at3); const c = m2[20][20]; return (c.gw || '-') + (c.dk || 0); };
  const seen = [look()]; for (const w of [{ gw: 's' }, { gw: 's', dk: 1 }, { dk: 1 }, {}]) { takeKnot({ ...knot(), ...w }, at3); look(); seen.push(look()); }
  check('…and her gangway and her lights are as last said', seen.join(' ') === '-0 s0 s1 -1 -0', seen.join(' ')); forgetShips();
}
check('a page following her is never out by a hand\'s width', wide < 0.01, `${wide.toExponential(1)} m`);
check('a passage takes under a quarter of a second to plan', slow < 250, `${slow.toFixed(0)} ms at worst`);
check('no channel to dry land', !!rig(...HOME).ship.goTo(897, 905).why && Math.abs(turnTo(350, 10) - 20) < 1e-9, 'refused');

if (fails) { console.log(`ship-passage: ${fails} of ${n} failed`); process.exit(1); }
console.log(`✓ ship-passage${PART ? ' ' + PART : ''}: ${n} checks passed`);
