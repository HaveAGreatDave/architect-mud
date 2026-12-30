// Volcano regression suite: run by tests/regress.js (never in production).
// The ash is the weather of the tiles it falls on and no others, people are told what they'd see from where they are, and
// an engine that breathes it stops and starts again.
import { getAllZones, getZone, setLivePlayer, removeLivePlayer } from '../../server/engine/world.js';
import { getZoneWeatherType, getZoneWeather, getWeatherTypeAtGrid, getAshAtGrid, getZoneAsh, getDayWind, inCabin } from '../../server/engine/environment.js';
import { BUILD, KINDS, eruptionSlot, eruptionAt } from '../../client/shared/eruption.js';
import { ASH_WORD, ASH_CHOKE, BOMBS, BOMB_HIT, ROUND, ashAt, bombOf, bombPath, bombsUp, driftOf } from '../../client/shared/fallout.js';
import { BAND_Z, landformBands } from '../../client/shared/wildlands.js';
import { zToFt, EYE_Z } from '../../client/shared/world-scale.js';
import { altitudeTiles } from '../../client/shared/flight-height.js';
import { rollVolcano, wayOf, CHOKED } from '../flight/volcano.js';
import { skyState } from '../flight/state.js';
import { PEAKS, tick, burstLine, eruptionLine, _test } from './index.js';

export default async function regress({ check }) {
  const l = PEAKS.find((q) => q.id === 'mount_cinder');
  check('there\'s a mountain that erupts', !!l);
  if (!l) return;
  const real = Date.now, spec = l.eruption, n0 = Math.floor(real() / 1000 / spec.every) + 2;
  const at = (ms, fn) => { Date.now = () => ms; try { return fn(); } finally { Date.now = real; } };
  const slot = (kind, big = false) => { for (let n = n0; n < n0 + 400; n++) { const s = eruptionSlot(spec, n); if (s.kind === kind && (!big || s.size === 1)) return s; } return null; };
  const S = Object.fromEntries(Object.keys(KINDS).map((k) => [k, slot(k, k === 'blast')]));
  check('all four kinds come round', Object.values(S).every(Boolean));

  // ── the ash is a place's weather ──
  const D = driftOf(getDayWind(), l), T = S.blast.start + 120_000;
  const down = [Math.round(l.x + D.x * 30), Math.round(l.y + D.y * 30)], up = [Math.round(l.x - D.x * 30), Math.round(l.y - D.y * 30)];
  const late = T + 30 / D.u * 1000;
  check('downwind it falls thick, and it\'s the weather there', at(late, () => getAshAtGrid(...down) > ASH_CHOKE && getWeatherTypeAtGrid(...down) === 'ash'), String(at(late, () => getAshAtGrid(...down))));
  check('and the sky a cockpit is sent there says so', at(late, () => skyState(...down).weather === 'ash' && skyState(...up).weather !== 'ash'));
  check('upwind there\'s none', at(late, () => getAshAtGrid(...up) === 0));
  check('and none an hour later', at(S.blast.start + 3 * 3600_000, () => ashAt(l, ...down, S.blast.start - 60_000, getDayWind())) === 0);
  check('only a blast has any', ['fountain', 'overflow', 'steam'].every((k) => { const s = S[k]; return eruptionAt(spec, s.start + 60_000).ash === 0; }));

  // somebody's town, on the wind's line or not: whichever tile gets the most of it
  const towns = getAllZones((z) => z.map_id === 'map_world' && z.grid_x != null && !z.flags?.is_building && !z.flags?.is_interior && Math.hypot(z.grid_x - l.x, z.grid_y - l.y) < 140);
  let zone = null, when = 0, best = 0;
  for (let s = 60; s < 900; s += 60) for (const z of towns) { const k = ashAt(l, z.grid_x, z.grid_y, S.blast.start + s * 1000, getDayWind()); if (k > best) { best = k; zone = z; when = S.blast.start + s * 1000; } }
  if (zone && best >= ASH_CHOKE) {
    check('a street in it has ash for its weather, on the HUD too', at(when, () => getZoneWeatherType(zone.id) === 'ash' && getZoneWeather(zone.id).current === 'ash' && getZoneAsh(zone.id) >= ASH_WORD), zone.id);
    const A = { id: 'volcano_t_a', handle: 'VolcanoA', current_zone: zone.id, hp: 100, hp_max: 100, statuses: [] }, got = [];
    setLivePlayer(A.id, A);
    try {
      const send = (pid, m) => { if (pid === A.id) got.push(m.message); };
      _test.reset();
      const run = async (ms) => { Date.now = () => ms; try { await tick(ms, send); } finally { Date.now = real; } };
      await run(when - 2000); await run(when - 1000); got.length = 0; await run(when);
      check('nothing is said twice', !got.some((m) => /flakes|too thick/.test(m)), JSON.stringify(got));
      _test.reset(); got.length = 0; await run(when - 1000); await run(when);
      check('ash starting where you stand is said, and that you can\'t breathe it', got.filter((m) => /flakes/.test(m)).length === 1 && got.filter((m) => /mask that seals/.test(m)).length === 1, JSON.stringify(got));
      got.length = 0; const clear = S.blast.start + 3000_000; await run(clear - 1000);
      check('a gap is not caught up on', got.length === 0, JSON.stringify(got));
      await run(clear);
      check('and it stopping is said', got.some((m) => /stops falling/.test(m)), JSON.stringify(got));
      _test.reset(); got.length = 0; const b = S.blast.start + BUILD * 1000;
      await run(b - 500); await run(b + 500);
      check('a blast is said once as it bursts', got.length === 1 && /Mount Cinder/.test(got[0]) && !/[{}—]/.test(got[0]), JSON.stringify(got));
      check('somebody in a cab is out of it', inCabin({ id: 'x', _inCab: true }) && !inCabin(A));
    } finally { removeLivePlayer(A.id); _test.reset(); }
  } else check('the day\'s wind takes this one over nobody', true);

  // ── who's told what ──
  check('near, every kind is told, seen or only felt', Object.keys(KINDS).every((k) => burstLine(k, 40, true) && burstLine(k, 40, false) && burstLine(k, 40, true) !== burstLine(k, 40, false)));
  check('at a hundred tiles you have to be able to see it', Object.keys(KINDS).every((k) => burstLine(k, 100, true) && !burstLine(k, 100, false)));
  check('in Coldwater it\'s blasts only', burstLine('blast', 200, true) && !['fountain', 'overflow', 'steam'].some((k) => burstLine(k, 200, true)));
  check('which way it is', wayOf(0, -1) === 'north' && wayOf(1, 0) === 'east' && wayOf(-1, 1) === 'south-west');
  const cw = getAllZones((z) => z.map_id === 'map_world' && z.flags?.region_id === 'region_coldwater' && z.grid_x != null && (z.grid_z ?? 0) >= 0)[0];
  if (cw) check('a room says so while it\'s going on', /ash/.test(eruptionLine(cw, S.blast.start + 60_000) || '') && eruptionLine(cw, S.fountain.start + 60_000) === null);

  // ── the bombs ──
  const e = eruptionAt(spec, S.blast.start + (BUILD + 40) * 1000), some = bombsUp(l, e);
  check('a blast throws some of them, and steam none', some.length > 5 && some.length <= BOMBS && bombsUp(l, eruptionAt(spec, S.steam.start + 40_000)).length === 0, String(some.length));
  check('each is timed inside its round', Array.from({ length: BOMBS }, (_, i) => bombOf(l, i)).every((b) => b.late < ROUND && b.T < 8 && Math.hypot(b.x - l.x, b.y - l.y) > l.crater));
  const said = [], P = { id: 'volcano_t_b', handle: 'VolcanoB', current_zone: cw?.id, hp: 500, hp_max: 500 }, B = bombOf(l, 0), say = (_, m) => said.push(m);
  await _test.bombBy(P, P.id, { x: B.x + 5, y: B.y }, B, say);
  check('one that lands near is a line and no harm', said.length === 1 && P.hp === 500, JSON.stringify(said));
  if (!getZone(P.current_zone)?.flags?.quantum_forcefield) {
    await _test.bombBy(P, P.id, { x: B.x + BOMB_HIT * 0.5, y: B.y }, B, say);
    check('one on top of you hurts', P.hp < 500 && /−\d+/.test(said[1] || ''), JSON.stringify([P.hp, said]));
  }

  // ── in the air ──
  const live = (x, y, ft = 1500, fuel = 'charge') => ({ row: { id: 'volcano_t', grid_x: Math.round(x), grid_y: Math.round(y), airborne: 1, throttle: 100, damage: 0, engine_temp: 100 }, fx: x, fy: y, cont: { altitude: ft }, type: { fuel_type: fuel }, occupants: new Set() });
  const fly = async (c, ticks, k, t0 = S.steam.start) => { let i = 0; for (; i < ticks; i++) { await rollVolcano(c, t0 + i * 3000, k); if (c.flameout) break; } return i; };
  const hard = live(l.x + 90, l.y), easy = live(l.x + 90, l.y); easy.row.throttle = 20;
  const a = await fly(hard, 30, 0.8), b = await fly(easy, 30, 0.8);
  check('thick ash stops an engine, and a throttled-back one lasts longer', hard.flameout && a >= 3 && b > a * 1.5, `${a} and ${b} ticks`);
  check('and it wears the hull', hard.row.damage > 0 && hard.row.damage < 0.2 && hard.row.engine_temp > 100, String(hard.row.damage));
  let back = 0; while (hard.flameout && back < 30) { await rollVolcano(hard, S.steam.start + (40 + back) * 3000, 0); back++; }
  check('clean air relights it', !hard.flameout && back >= 3 && back < 12, `${back} ticks`);
  const thin = live(l.x + 90, l.y); await fly(thin, 5, 0.2);
  check('a thin fringe crossed quickly doesn\'t', !thin.flameout && thin.ashIn < CHOKED);
  // sat where a bomb is about to pass, halfway along its flight
  const z0 = l.peakTiers * BAND_Z * (l.craterFloor ?? 0.7) + 1, one = some.find((q) => q.up < q.T) || some[0], ms = S.blast.start + (BUILD + 40) * 1000 - (one.up - one.T / 2) * 1000, mid = bombPath(l, one, one.T / 2, z0, landformBands(one.x, one.y) * BAND_Z);
  let ft = zToFt(mid.z - EYE_Z); for (let i = 0; i < 40; i++) ft += (mid.z - altitudeTiles(ft)) * 60;
  const hit = live(mid.x, mid.y, ft), miss = live(l.x - 200, l.y);
  for (const c of [hit, miss]) { await rollVolcano(c, ms - 1500, 0); await rollVolcano(c, ms + 1500, 0); }
  check('a bomb that goes through you hurts, and only once', hit.row.damage > 0.3 && hit.row.damage < 0.8 && miss.row.damage === 0, `${hit.row.damage} at ${Math.round(ft)} ft, z ${mid.z.toFixed(1)}`);
}
