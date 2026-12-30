// Cloak regression suite: run by tests/regress.js (never in production).
// What's inside the ring reaches nobody outside it, by any road: the window a view is drawn from, contacts, the lists, the
// maps and the minimap. Somebody inside sees all of it, and so does everybody while the mountain has it torn.
import { world, getZone, getAllZones, setLivePlayer, removeLivePlayer } from '../../server/engine/world.js';
import { uncharted, unchartedRegion, veiled } from '../../server/engine/veil.js';
import { CLOAKS, cloakOpen, tearAt, inRing, campCell } from '../../client/shared/cloak.js';
import * as F from '../flight/state.js';
import { switchesAnswer } from '../flight/hangars.js';
import { _test as MAP } from '../worldmap/index.js';
import { cloakLine, tick, SAYS } from './index.js';

export default async function regress({ check }) {
  const c = CLOAKS.find((k) => k.region === 'region_blackdamp');
  check('the camp has a cloak', !!c && c.pylons.length === 7 && c.tiles.length === 3, JSON.stringify(c && [c.pylons.length, c.tiles.length]));
  if (!c) return;

  // two moments of the real clock, so nothing here waits for a mountain: one with the cloak whole, one with it torn
  const t0 = Date.now(), find = (want) => { for (let s = 0; s < 4 * 3600; s++) { const ms = t0 + s * 1000; if (want(ms)) return ms; } return null; };
  const calm = find((ms) => [0, 1, 2].every((s) => tearAt(c, ms + s * 1000).k === 0)), torn = find((ms) => tearAt(c, ms).k > 0.95);
  check('the mountain tears it within four hours', calm != null && torn != null);
  if (calm == null || torn == null) return;
  const real = Date.now, at = (ms, fn) => { Date.now = () => ms; try { return fn(); } finally { Date.now = real; } };

  // ── off the charts ──
  const pad = getAllZones((z) => z.flags?.airfield_id === 'af_blackdamp')[0], camp = getAllZones((z) => z.flags?.region_id === c.region);
  check('the camp and its trail are in the world', camp.length >= 57 && !!pad, String(camp.length));
  if (!pad) return;
  check('the region is on nobody\'s chart', unchartedRegion(c.region) && camp.every((z) => uncharted(z)));
  check('an ordinary place still is', !unchartedRegion('region_deadwater') && !uncharted(getZone('zone_dw_786_1001')));
  check('no airfield list has the pad', !F.listAirfields().some((f) => f.id === pad.id || /blackdamp/i.test(f.name || '')));
  check('nobody is sent there as the nearest field', F.nearestAirfield(c.x, c.y)?.id !== pad.id);
  check('the cockpit\'s directory hasn\'t heard of it', !/blackdamp/i.test(JSON.stringify(F.gpsDirectory())));
  check('nor has the World Map', !/blackdamp/i.test(JSON.stringify(MAP.worldPayload())));
  check('the ground\'s own list still has it', F.listRegions().some((r) => r.id === c.region));

  // ── out of sight ──
  const win = (x, y, o) => F.mapWindow({ grid_x: x, grid_y: y }, 14, F.surfaceAt, o).flat();
  const built = (w) => w.filter((q) => /^bd_/.test(q.bt || '')).length, OUT = [c.x, c.y - 9];
  check('from outside there\'s nothing there', at(calm, () => built(win(...OUT)) === 0 && !win(...OUT).some((q) => q.cv)));
  check('from inside there are three buildings and a pad nobody marked', at(calm, () => { const w = win(c.x, c.y + 1); return built(w) === 3 && w.filter((q) => q.cv).length === 1 && !w.some((q) => q.kind === 'field'); }));
  check('and a tear shows them to anybody', at(torn, () => built(win(...OUT)) === 3));
  check('somebody on foot outside has ground there to walk on', at(calm, () => { const w = win(...OUT, { foot: true }), i = (dx, dy) => w[(dy + 14) * 29 + dx + 14]; return i(0, 9)?.kind === 'land' && !i(0, 9).bt; }));
  // (what the page puts in the tear is baked, so it has to be what the server would have sent)
  for (const t of c.tiles) {
    const sent = F.deriveSurfaceCell(F.surfaceAt(t[0], t[1]), t[0], t[1], F.surfaceAt), drawn = campCell(t);
    check(`${t[3]} in a tear is the one that's there`, ['kind', 'bt', 'bn', 'ent', 'flr'].every((k) => (sent[k] ?? null) === (drawn[k] ?? null)), JSON.stringify([['kind', 'bt', 'bn', 'ent', 'flr'].map((k) => sent[k]), drawn]));
  }
  check('the veil is about the ring and nothing else', at(calm, () => veiled(c.x, c.y, ...OUT) && !veiled(c.x, c.y, c.x + 2, c.y) && !veiled(c.x, c.y - 9, c.x, c.y - 12)));

  // ── in words, and the tick ──
  const zAt = (x, y) => camp.find((z) => z.grid_x === x && z.grid_y === y), far = zAt(786, 1010) || zAt(788, 1010), near = zAt(787, 1021), inside = zAt(787, 1030);
  check('a line by the ring, another inside it, and none up the trail', cloakLine(near, calm) === SAYS.ahead && cloakLine(inside, calm) === SAYS.inside && cloakLine(far, calm) === null);
  check('and both change in a tear', cloakLine(near, torn) === SAYS.torn && cloakLine(inside, torn) === SAYS.insideTorn);
  const A = { id: 'cloak_t_a', handle: 'CloakA', current_zone: near.id }, B = { id: 'cloak_t_b', handle: 'CloakB', current_zone: inside.id }, got = [];
  setLivePlayer(A.id, A); setLivePlayer(B.id, B);
  try {
    const send = (pid, m) => { if (pid === A.id || pid === B.id) got.push([pid, m.message]); };
    tick(calm, send); got.length = 0; tick(calm + 1000, send);
    check('nothing is said while nothing changes', got.length === 0);
    tick(torn, send);
    check('a tear is said once to each, in different words', got.length === 2 && got[0][1] !== got[1][1]);
    got.length = 0; tick(torn + 200, send);
    check('and not again', got.length === 0);
    tick(calm, send);
    check('until it closes', got.length === 2);
    // the pad's own tile, on a minimap: only for somebody who's there
    check('somebody in the region has its tiles on their minimap', !uncharted(pad, B) && uncharted(pad, { current_zone: 'zone_dw_786_1001' }));
  } finally { removeLivePlayer(A.id); removeLivePlayer(B.id); }

  // ── the pad's switches ──
  check('a stranger\'s hand does nothing to the pad', await switchesAnswer('cloak_t_nobody', { flag: 'null_q6_done', min: 200, org: 'ideology_null' }) === false);
  check('and an ordinary terminal asks nothing', await switchesAnswer('cloak_t_nobody', undefined) === true);
  check('the ring is where the posts are', c.pylons.every(([x, y]) => inRing(c, x, y)) && !cloakOpen(c, calm) && !!world);
}
