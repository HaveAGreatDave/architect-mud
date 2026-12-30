// ship-sync: a ship is where the server says she is, on every page (docs/proposals/echelon-superyacht.md "How she moves").
//
//   node scripts/client/ship-sync.mjs [--table]
//
// The server sends where she was and what she'd been told, and each page runs the same sums on from it (glass/ships.js).
// This runs the server's ship (plugins/yacht/ship.js) and three pages beside it, with a slow line that delivers late and
// unevenly and a page whose clock is minutes out, through a passage, a change of orders and a stop. A page is behind by
// what its line takes and can't be otherwise (a metre, at 12 knots on a slow one), so each is held to where she was that
// long ago. It fails if a page is ever a hand's width out from that, if she jumps when a knot lands, or if a window that
// hasn't changed is taken for a new one while she's lying still.
import { createShip } from '../../plugins/yacht/ship.js';
import { TILE_M } from '../../client/shared/world-scale.js';
import { turnTo } from '../../client/shared/ship-motion.js';
import { internMap } from '../../client/game/js/panels/map-intern.js';

const SHIPS = new URL('../../client/game/js/panels/glass/ships.js', import.meta.url).href;
const ID = 'test_ship', R = 20, START = [100, 100], table = process.argv.includes('--table');
let n = 0; const bad = [];
const check = (name, ok, why = '') => { n++; if (!ok) bad.push(`${name}: ${why}`); if (table || !ok) console.log(`  ${ok ? '✓' : '✗'} ${name}${why ? ': ' + why : ''}`); };

let clock = 1_800_000_000_000;   // the server's
const wire = [];                 // what's on its way: { page, due, kn }
// Three pages, each with its own copy of the module, as a page and its worker have
const pages = [];
for (const [name, off, lag, jitter] of [['near', 0, 15, 5], ['slow', 0, 180, 140], ['wrong clock', 437_000, 60, 40]]) {
  pages.push({ name, off, lag, jitter, S: await import(`${SHIPS}?${encodeURIComponent(name)}`), map: null, took: [], worst: 0, jump: 0, turn: 0, was: null });
}
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const send = (k) => { for (const p of pages) wire.push({ page: p, due: clock + p.lag + rnd() * p.jitter, kn: { ...k, ...(k.still ? {} : { sn: clock }) } }); };
const ship = createShip({ id: ID, isWater: () => true, now: () => clock, timers: false, on: { knot: send } });
const windowOf = () => Array.from({ length: R * 2 + 1 }, (_, j) => Array.from({ length: R * 2 + 1 }, (_, i) => {
  const c = { biome: 'water' };
  if (i === R && j === R) Object.assign(c, { mark: 'yacht', heading: 90, kn: { ...ship.knot, ...(ship.knot.still ? {} : { sn: clock }) } });
  return c;
}));
ship.place(...START, 90);
for (const p of pages) { p.map = windowOf(); p.S.sailShips(p.map, ...START, clock + p.off); }

const FRAME = 16, TRACK = [];
function run(sec, { judge = true } = {}) {
  for (const end = clock + sec * 1000; clock < end;) {
    clock += FRAME; ship.tick();
    for (let i = wire.length - 1; i >= 0; i--) if (wire[i].due <= clock) { const w = wire.splice(i, 1)[0]; w.page.S.takeKnot(w.kn, clock + w.page.off); if (w.kn.sn) { w.page.took.push(clock - w.kn.sn); if (w.page.took.length > 12) w.page.took.shift(); } }
    // where she is this instant (her last whole step, and the part of one since), kept for the last second
    const s = ship.state, dt = (clock - ship.at) / 1000, h = s.hdg * Math.PI / 180;
    const tx = s.x + (s.u * Math.sin(h) + s.v * Math.cos(h)) * dt / TILE_M, ty = s.y + (-s.u * Math.cos(h) + s.v * Math.sin(h)) * dt / TILE_M;
    TRACK.push([clock, tx, ty]); if (TRACK.length > 80) TRACK.shift();
    for (const p of pages) {
      const then = clock - Math.min(...p.took, 1000), w = TRACK.findLast((t) => t[0] <= then) || TRACK[0], w2 = TRACK[TRACK.indexOf(w) + 1] || w, f = w2 === w ? 0 : (then - w[0]) / FRAME;
      const ax = w[1] + (w2[1] - w[1]) * f, ay = w[2] + (w2[2] - w[2]) * f;
      p.S.sailShips(p.map, ...START, clock + p.off);
      const q = p.S.shipsNear(p.map, ...START, s.x, s.y, 3)[0]; if (!q) { p.worst = Infinity; continue; }
      const at = [q.x, q.y, q.c.heading];
      if (judge) {
        p.worst = Math.max(p.worst, Math.hypot(q.x - ax, q.y - ay) * TILE_M);
        if (p.was) { p.jump = Math.max(p.jump, Math.hypot(at[0] - p.was[0], at[1] - p.was[1]) * TILE_M - Math.hypot(s.u, s.v) * FRAME / 1000); p.turn = Math.max(p.turn, Math.abs(turnTo(p.was[2], at[2]))); }
      }
      p.was = at;
    }
  }
}
const report = (what, far, hop) => { for (const p of pages) { check(`${what}: the ${p.name} page has her in the right place`, p.worst < far, `${(p.worst * 100).toFixed(1)} cm out at worst`); check(`${what}: …and doesn't jump`, p.jump < hop && p.turn < 0.25, `${(p.jump * 100).toFixed(1)} cm and ${p.turn.toFixed(2)}° more than a frame's worth`); p.worst = p.jump = p.turn = 0; } };

// lying still
const still = windowOf();
for (const p of pages) check(`at rest: a window sent again is the one held (${p.name})`, internMap(p.map, ...START, windowOf(), ...START) === p.map);
check('at rest: she sends no clock', !JSON.stringify(still).includes('"sn"'));

const P = ship.goTo(115, 96, 12);
check('she lays in a passage', !P.why, P.why || `${Math.round(P.sec)} s`);
run(2, { judge: false });   // the order's own flight time: a page goes on drawing her tied up till it's told
for (const p of pages) p.worst = p.jump = p.turn = 0;
run(60); report('the first minute', 0.1, 0.1);
for (const p of pages) {
  const q = p.S.shipAt(p.map, ...START, ...ship.tile);
  check(`under way: she's found on her own tile (${p.name})`, !!q && q.c.kn.id === ID && !!q.c.wake, q ? '' : 'nothing there');
  const again = internMap(p.map, ...START, windowOf(), ...START);
  check(`under way: her cell's kept when the window's sent again (${p.name})`, again[R][R] === p.map[R][R]);
}
ship.steer(200, 8); run(2, { judge: false }); for (const p of pages) p.worst = p.jump = p.turn = 0;
run(40); report('told to come round', 0.1, 0.1);
// Two orders inside one of her steps carry the same time, and a late line can even deliver them the wrong way round: every
// page has to end on the second, off the wire or off a window
ship.conn({ rud: 10, port: 0.4, stbd: 0.4 }); const one = ship.knot; ship.conn({ rud: -10, port: 0.2, stbd: 0.2 }); const two = ship.knot;
check('two orders in one step are told apart', one.t === two.t && two.n > (one.n || 0), JSON.stringify([one.t, one.n, two.t, two.n]));
run(2, { judge: false });
for (const p of pages) check(`two orders in one step: she's on the second (${p.name})`, p.S.shipKnot(ID).o.rud === -10, p.S.shipKnot(ID).o.rud);
{ const m = windowOf(), w = windowOf(); m[R][R].kn = { ...one }; w[R][R].kn = { ...two }; check('…and a window with the second in it gives it to the cell that had the first', internMap(m, ...START, w, ...START)[R][R].kn.o.rud === -10); }
for (const p of pages) p.worst = p.jump = p.turn = 0;
run(10); report('after them', 0.1, 0.1);
ship.halt(); run(2, { judge: false }); for (const p of pages) p.worst = p.jump = p.turn = 0;
for (let i = 0; i < 30 && ship.underway; i++) run(10);
run(1); report('stopping', 0.1, 0.1);
check('she comes to rest', !ship.underway && !!ship.knot.still);
for (const p of pages) { const q = p.S.shipsNear(p.map, ...START, ship.state.x, ship.state.y, 3)[0]; check(`at rest again: no wake left on her (${p.name})`, !!q && !q.c.wake); }

if (bad.length) { console.log(`✗ ship-sync: ${bad.length} of ${n} failed`); process.exit(1); }
console.log(`✓ ship-sync: ${n} checks passed`);
