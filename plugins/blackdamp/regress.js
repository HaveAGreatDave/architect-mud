// Blackdamp regression suite: run by tests/regress.js (never in production).
// The way down opens for somebody the Null trust and nobody else, the lever stops the plant and what hangs off it and starts it
// again, the pens draw what the server holds, and the copper room turns things off and gives them back. The run has no power in
// it, so the grid is stood in for (`GRID`); nothing here is written to the database.
import { world, getZone, getZoneFurniture, addPlayerToZone, removePlayerFromZone, getDoorForEdge } from '../../server/engine/world.js';
import { getBroadcast, setBroadcast } from '../../server/engine/messaging.js';
import { CLOAKS, isDown, tearAt } from '../../client/shared/cloak.js';
import { standKindDef } from '../../server/engine/vehicle-stand.js';
import { channelsOnAir } from '../broadcast/index.js';
import { hooks, tick, letDown, isSealed, _test as T } from './index.js';
import { districtFor } from '../../server/engine/districts.js';
import { KINDS, readPen, readBoard, boardWords, districtReading, strike, _test as P } from './pens.js';

export default async function regress({ run, check, getPlayer }) {
  const Z = (k) => getZone(`zone_blackdamp_${k}`), piece = (k, flag) => getZoneFurniture(Z(k)?.id).find((f) => f.flags?.[flag]);
  check('all fourteen rooms are in the world', ['lookout', 'mast', 'check', 'upper', 'lower', 'workshop', 'mess', 'hall', 'hangar', 'bunks', 'dark', 'map', 'steam', 'lava'].every((k) => Z(k)?.flags?.room));
  if (!Z('lookout') || !Z('hall')) return;

  const p = getPlayer(), home = p.current_zone, role = p.role, saved = { chromed: p.chromed, fried: p._augFriedUntil };
  const grid = { ...T.GRID }, power = { on: true, said: [] };
  Object.assign(T.GRID, { powered: () => power.on, start: async (g) => { power.said.push('start ' + g); power.on = true; }, stop: async (g, m) => { power.said.push(`stop ${g} ${m}`); power.on = false; } });
  const got = [], was = getBroadcast(); setBroadcast((zone, m, ex, only) => { got.push(m); return was?.(zone, m, ex, only); });
  const put = async (k, from = null) => { removePlayerFromZone(p.id, p.current_zone); p.current_zone = Z(k).id; addPlayerToZone(p.id, p.current_zone); await T.arrived(p, p.current_zone, from && Z(from).id); };
  try {
    p.role = 'player';
    // ── the way down ──
    const w = Z('lookout').flags.way_in, m = Z('mast').flags.way_in;
    check('both ways down want the Null\'s word or a quest', [w, m].every((q) => q?.dir === 'down' && q.needs.org === 'ideology_null' && q.needs.min === 200 && q.needs.flag && q.say));
    check('a stranger is refused', await letDown(p, w) === false);
    check('and staff aren\'t', await letDown({ ...p, role: 'admin' }, w) === true);
    await put('lookout');
    check('and the doorway says so before they try it', hooks['room.barred'](Z('lookout').id, Z('check').id, p)?.name === 'Bolted from below');
    check('but the way out isn\'t barred', !hooks['room.barred'](Z('lookout').id, Z('lookout').exits.south, p));
    const tried = await run('move down');
    check('walking at the hatch gets the pipe\'s answer and no further', /Not today/.test(tried?.message || '') && p.current_zone === Z('lookout').id, tried?.message);

    // ── the lever ──
    const plant = [...T.findPlants().values()].find((q) => q.zone === Z('steam').id), c = CLOAKS.find((q) => q.region === 'region_blackdamp');
    check('the plant is the region\'s own generator, and holds the cloak up', plant?.gen === 'gen_region_region_blackdamp' && plant.cloak === c?.id, JSON.stringify(plant));
    plant.stopped = false; plant.restAt = 0;
    await put('hall'); check('there\'s nothing to pull in the hall', !/lever/.test((await run('pull lever'))?.message || ''));
    await put('steam');
    check('and only the lever is pulled in the plant', !/lean on the lever/.test((await run('pull chain'))?.message || '') && power.on);
    const over = await run('pull the red lever');
    check('pulling it stops the plant for six minutes', /lever/.test(over?.message || '') && power.said.join() === `stop ${plant.gen} 6` && !power.on, power.said.join());
    check('and the cloak comes down with it', isDown(c.id) && tearAt(c, Date.now() + 5000).k > 0.9, String(tearAt(c, Date.now() + 5000).k));
    check('and the room says it\'s stopped, on the wall and in the dark', /is down/.test(hooks['furniture.describe'](piece('steam', 'stop_lever')) || '') && /engine has stopped/.test(hooks['zone.describeRoom'](Z('map')) || ''));
    check('and so do the pens', /has stopped/.test(hooks['furniture.describe'](piece('hall', 'pens')) || ''));
    await run('pull lever');
    check('pulling it again starts it', power.on && power.said.length === 2 && !isDown(c.id), power.said.join());
    const again = await run('pull lever');
    check('and then there\'s a chain on it', again?.type === 'error' && power.on && power.said.length === 2, again?.message);
    plant.restAt = 0; power.on = false; tick(Date.now());
    check('anything else that takes the power stops it the same way', plant.stopped && isDown(c.id)); power.on = true; tick(Date.now() + 1);
    check('and it comes back the same way', !plant.stopped && !isDown(c.id));

    // ── the pens ──
    const pens = piece('hall', 'pens')?.flags.pens || [];
    check('forty pens, no two labels alike, and every one follows something', pens.length === 40 && new Set(pens.map((q) => q[0])).size === 40 && pens.every((q) => KINDS.includes(q[1])), String(pens.length));
    const lost = pens.filter((q) => q[1] === 'power' && !q[2]); check('every city pen names a district', !lost.length, JSON.stringify(lost));
    // (a district that owns no tiles is a pen that never moves, whatever happens to the city)
    const owned = new Set([...world.zones.values()].map((z) => districtFor(z)?.id)), bare = pens.filter((q) => q[1] === 'power' && !owned.has(q[2])).map((q) => q[0]);
    check('and every one of those is somewhere there is', !bare.length, bare.join());
    // ── what a room smells of and sounds like ──
    const sm = (k) => hooks['zone.smells'](Z(k)), so = (k) => hooks['zone.sounds'](Z(k));
    check('every room but the copper one smells of something and can be listened to', ['lookout', 'mast', 'check', 'upper', 'lower', 'workshop', 'mess', 'hall', 'hangar', 'bunks', 'map', 'steam', 'lava'].every((k) => sm(k)[0]?.text && so(k)[0]?.text));
    power.on = false; tick(Date.now() + 1); check('the pens can\'t be heard with the plant stopped, and the socks can still be smelt', !so('hall').length && sm('lower').length === 1);
    power.on = true; tick(Date.now() + 1); check('and they\'re back when it starts', so('hall').length === 1);
    const read = readBoard(pens, { at: Z('hall').id });
    check('a board on the wire is two small whole numbers a pen', read.length === 40 && read.flat().every((v) => Number.isInteger(v) && v >= 0 && v <= 99));
    check('a district with no power is a flat line on the edge, and one with it isn\'t', districtReading(['a', 'b'], () => 5, () => false).v === 0 && districtReading(['a', 'b'], () => 5, () => true, 'regress_x').v > 0.5); P.peak.delete('regress_x');
    const t = Date.now(), north = ['', 'storm', 'north']; strike({ gx: 910, gy: 880, intensity: 1 }, t);
    check('a strike kicks the pen for its own quarter, and it settles', readPen(north, { now: t }).w > 0.9 && readPen(['', 'storm', 'south'], { now: t }).w < 0.1 && readPen(north, { now: t + 60_000 }).w < 0.1);
    check('the board can be read in words', typeof boardWords(pens, { at: Z('hall').id }) === 'string');
    check('nothing on it says anybody\'s unrest', !/unrest|trouble|riot/i.test(JSON.stringify(pens)));
    const air = channelsOnAir(); check('the broadcast pen has something to count', air.of > 0 && air.on >= 0 && air.on <= air.of, JSON.stringify(air));

    // ── the copper room ──
    const door = getDoorForEdge(Z('dark').id, Z('hall').id)?.door, open = door?.is_open;
    check('the copper room has a door', !!door);
    if (door) {
      p.chromed = 1; p._augFriedUntil = 0; door.is_open = true; await put('dark', 'hall');
      check('with the door open it\'s only a room', !isSealed(Z('dark')) && !p.deadAir);
      door.is_open = false; T.settle(p);
      check('shut, it takes chrome and tablet both', isSealed(Z('dark')) && p.deadAir === true && p._augFriedUntil > Date.now());
      check('and the tablet won\'t open', /black glass/.test((await run('tablet'))?.message || ''));
      door.is_open = true; T.settle(p);
      check('and opening it gives them back', !p.deadAir && !p._augFriedUntil);
      p._augFriedUntil = t + 60_000; door.is_open = false; T.settle(p); door.is_open = true; T.settle(p);
      check('but not a pulse that hadn\'t worn off', p._augFriedUntil === t + 60_000);
      door.is_open = open;
    }

    // ── under the pad ──
    const below = standKindDef('aircraft_below');
    check('the hangar is the room under the pad', below?.isBay(Z('hangar')) && !below.isBay(Z('hall')) && getZone(Z('hangar').flags.under_pad)?.flags?.airfield_id === 'af_blackdamp');
    check('nothing\'s stood on it for somebody with nothing stored', (await below.list(p, Z('hangar'))).length === 0);
    await put('hangar'); const up = await run('callup'); check('and she isn\'t called up from down there', !/klaxon|tug/i.test(up?.message || ''), up?.message);
  } finally {
    Object.assign(T.GRID, grid); setBroadcast(was); T.may.clear();
    for (const q of T.plants.values()) { q.stopped = false; q.restAt = 0; }
    p.role = role; p.chromed = saved.chromed; p._augFriedUntil = saved.fried; p.deadAir = false; p._copperRoom = null;
    removePlayerFromZone(p.id, p.current_zone); p.current_zone = home; addPlayerToZone(p.id, home);
  }
}
