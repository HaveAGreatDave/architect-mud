// THE TOUR: every void highway there is, driven end to end as one closed line.
//
// Out of the Deadleg yard, to the Slake for water, then Coldwater, Deadwater, the Reach, Coldwater,
// the Reach, home past the North Gate, Terminus, and home again. The Coldwater to Reach road is
// driven twice, because no tour covers all six roads without repeating one and it's the shortest.
//
// ⚠ THE ROADS ARE TRUCKING'S. They're this week's, laid by plugins/trucking/roadnet.js for
// everybody, so the column drives the tarmac a player drives and a pilot sees. Nothing here lays a
// road. A leg whose road doesn't exist is left out and the tour closes up round it.
//
// ⚠ IT NEVER DRIVES INTO A CITY. It stops STOP_SHORT tiles down the road from the gate and turns
// round there. Inside the Scarletwastes it's on ground the regress walks: the row-957 highway, the
// way down to the Slake, and the 1053 road to the North Gate's apron.
import { roadNetwork } from '../trucking/roadnet.js';
import { gatePair } from '../trucking/state.js';
import { currentWindow } from '../voidwalking/index.js';
import { makePath, mphToTiles, CRUISE_MPH } from '../../client/shared/column-route.js';

export const HOME = 'region_scarletwastes';
const ORDER = ['region_coldwater', 'region_deadwater', 'region_the_reach', 'region_coldwater', 'region_the_reach', HOME, 'region_terminus', HOME];
export const REGION_NAMES = {
  region_coldwater: 'Coldwater', region_deadwater: 'Deadwater', region_the_reach: 'the Reach',
  region_terminus: 'Terminus', [HOME]: 'the Scarletwastes',
};

// The ground at home, in tiles.
export const YARD = [1024, 957];
const TO_WATER = [[1024, 966], [1026, 972], [1030, 974]];
const FROM_WATER = [[1028, 972], [1028, 958], [1028, 957]];
const TO_GATE = [[1053, 957], [1053, 967], [1046, 967]];
const FROM_GATE = [[1053, 967], [1053, 957]];

const STOP_SHORT = 8;      // tiles of road between a city's gate and where the Howl stands
const TURN_SHORT = 2;      // and between the gate and where it swings round
export const DWELL = { yard: 240, water: 90, north: 120, gate: 100 };   // seconds

// The road between two regions as points from a's gate to b's, or null.
export function roadPoints(net, a, b) {
  const pair = gatePair(a, b);
  if (!pair) return null;
  const near = (p, g) => Math.hypot(p[0] - g.x, p[1] - g.y) < 2.5;
  for (const r of net.routes) {
    const legs = r.legs || [];
    if (!legs.length) continue;
    const pts = legs.map((l) => [l.x0, l.y0]);
    const z = legs[legs.length - 1];
    pts.push([z.x0 + z.ux * z.len, z.y0 + z.uy * z.len]);
    if (near(pts[0], pair.from) && near(pts[pts.length - 1], pair.to)) return pts;
    if (near(pts[0], pair.to) && near(pts[pts.length - 1], pair.from)) return pts.reverse();
  }
  return null;
}
// The line with `head` tiles cut off its start and `tail` off its end.
export function trim(pts, head, tail) {
  const cut = (list, d) => {
    const out = list.slice();
    while (out.length > 1) {
      const [a, b] = out, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L > d) { out[0] = [a[0] + (b[0] - a[0]) * d / L, a[1] + (b[1] - a[1]) * d / L]; return out; }
      d -= L; out.shift();
    }
    return out;
  };
  return cut(cut(pts, head).reverse(), tail).reverse();
}

export function buildTour(window = currentWindow()) {
  const net = roadNetwork(window);
  const pts = [], stops = [], roads = [];
  let len = 0;
  const add = (p) => {
    const l = pts[pts.length - 1];
    if (l) { const d = Math.hypot(p[0] - l[0], p[1] - l[1]); if (d < 1e-6) return; len += d; }
    pts.push([p[0], p[1]]);
  };
  const stop = (kind, region, name, zone = null) => stops.push({ s: len, kind, region, name, zone, dwell: DWELL[kind] });

  // Home first: the yard, then down to the shore for water.
  add(YARD); stop('yard', HOME, 'the Deadleg');
  TO_WATER.forEach(add); stop('water', HOME, 'the Slake');
  FROM_WATER.forEach(add);
  const homePts = pts.length, homeLen = len;

  let at = HOME, closed = false;
  ORDER.forEach((to, i) => {
    const line = to === at ? null : roadPoints(net, at, to);
    if (!line) return;
    const end = i === ORDER.length - 1;
    // Out of the Scarletwastes the road starts at the region's own gate; everywhere else, a little
    // way down it, so the line never touches the city's tiles.
    const cut = trim(line, at === HOME ? 0 : TURN_SHORT, to === HOME ? 0 : TURN_SHORT);
    if (at === HOME) add(cut[0]);
    const s0 = len;
    cut.forEach(add);
    roads.push({ s0, s1: len, a: at, b: to });
    if (to !== HOME) {
      const g = gatePair(at, to)?.to;
      stops.push({ s: len - (STOP_SHORT - TURN_SHORT), kind: 'gate', region: to, name: REGION_NAMES[to] || to, zone: g?.id || null, dwell: DWELL.gate });
    } else if (!end) {
      add(YARD); stop('yard', HOME, 'the Deadleg');
      TO_GATE.forEach(add); stop('north', HOME, 'the North Gate');
      FROM_GATE.forEach(add);
    }
    at = to; closed = to === HOME;
  });
  // The last leg runs in along the highway and the tour closes on the yard. With no way home (a world
  // with roads missing) it keeps to its own ground.
  if (roads.length && !closed) return finish(window, pts.slice(0, homePts), stops.filter((m) => m.s <= homeLen), []);
  return finish(window, pts, stops, roads);
}
function finish(window, pts, stops, roads) {
  const path = makePath(pts, true);
  stops.sort((a, b) => a.s - b.s);
  const period = path.L / mphToTiles(CRUISE_MPH) + stops.reduce((n, m) => n + m.dwell, 0);
  return { window, path, stops, roads, period };
}

// The road the column is on at `s`, or null while it's on its own ground.
export function roadAt(tour, s) {
  s = ((s % tour.path.L) + tour.path.L) % tour.path.L;
  return tour.roads.find((r) => s >= r.s0 && s < r.s1) || null;
}
// The next stop at or past `s` and how far off it is, round the end of the tour if need be.
export function nextStop(tour, s, only = null) {
  const L = tour.path.L;
  let best = null;
  for (const m of tour.stops) {
    if (only && !only(m)) continue;
    const d = ((m.s - s) % L + L) % L;
    if (!best || d < best.d) best = { stop: m, d };
  }
  return best;
}
// Where a column that never met anybody would be `t` seconds into a tour that began at the yard. It
// sets where the column is after a restart, so the war party doesn't start from home every time.
export function placeAt(tour, t) {
  const v = mphToTiles(CRUISE_MPH);
  t = ((t % tour.period) + tour.period) % tour.period;
  let s = 0;
  for (const m of tour.stops) {
    const drive = (m.s - s) / v;
    if (t < drive) return { s: s + t * v, stop: null, left: 0 };
    t -= drive; s = m.s;
    if (t < m.dwell) return { s, stop: m, left: m.dwell - t };
    t -= m.dwell;
  }
  return { s: Math.min(tour.path.L - 1e-6, s + t * v), stop: null, left: 0 };
}
