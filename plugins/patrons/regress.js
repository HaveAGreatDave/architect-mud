// patrons regression suite: a fake bar with a stool and a bartender, and a resident who walks in.
import { world } from '../../server/engine/world.js';
import { _test } from './index.js';
import { DRUNK_TYPES, DRUNK_KEYS, rolledDrunkType, drunkTypeOf } from '../../client/shared/drunk-type.js';
import { actOfLine } from '../../client/shared/npc-acts.js';

export default async function regress({ check }) {
  const { visits, tvBy, lingering, patronTick, seatKind, evening } = _test;
  check('evening window: 21h and 0h in, 14h out', evening(21) && evening(0) && !evening(14));
  check('a stool is a seat', !!seatKind({ name: 'a bar stool', flags: { look: { arche: 'seat', form: 'stool' } } }));
  check('a bar counter is not a seat', !seatKind({ name: 'the stone bar', flags: { bar_counter: true, look: { arche: 'surface', form: 'bar' } } }));

  // drunk types: rolled from the name, the same every time, and a set flag wins
  check('drunk type is stable for a name', rolledDrunkType('Ada Quill') === rolledDrunkType('ada quill '));
  check('a set drunk_type wins', drunkTypeOf({ name: 'Ada Quill', flags: { drunk_type: 'angry' } }) === 'angry');
  check('a bad drunk_type falls back to the roll', drunkTypeOf({ name: 'Ada Quill', flags: { drunk_type: 'nope' } }) === rolledDrunkType('Ada Quill'));
  const seen = new Set(); for (let i = 0; i < 400; i++) seen.add(rolledDrunkType(`n${i}`));
  check('every drunk type gets rolled', seen.size === DRUNK_KEYS.length, [...seen].join(','));
  check('a sick line plays retch', actOfLine('Bo throws up on the floor.') === 'retch');
  check('a swing plays punch', actOfLine('Bo swings at Al and misses.') === 'punch');
  check('squaring up plays squareup', actOfLine('Bo squares up to Al.') === 'squareup');
  let bad = null;
  for (const k of DRUNK_KEYS) for (const st of ['merry', 'loose', 'gone']) for (const l of DRUNK_TYPES[k][st]) if (!/\.$/.test(l) || /\{(?!other\})/.test(l)) bad = `${k}.${st}: ${l}`;
  check('drunk lines end in a full stop and use only {other}', !bad, bad || '');

  // a fight, beats run without waiting: the starter is thrown out and barred when staff are about
  {
    const z = 'regress_patrons_bar';
    const a = { id: 'regress_drunk_a', name: 'Drunk A', zone_id: z, home_zone: 'nowhere_home', flags: { drunk_type: 'angry' }, posture: 'sitting' };
    const b = { id: 'regress_drunk_b', name: 'Drunk B', zone_id: z, flags: { drunk_type: 'restrained' }, posture: 'sitting' };
    world.npcs.set(a.id, a); world.npcs.set(b.id, b);
    try {
      await _test.startFight(a, b, z, async () => {});
      check('a fight ends', !_test.fights.has(z));
      check('the starter is on their feet', a.posture === 'standing');
      check('the starter staggers home', _test.staggering.has(a.id) && !!_test.homeward({ npc: a }));
    } finally { world.npcs.delete(a.id); world.npcs.delete(b.id); _test.staggering.delete(a.id); _test.barred.delete(a.id); }
  }

  // pick any real bar zone from content
  const bars = _test.venueList((z) => z).filter((v) => v.kind === 'bar');
  check('content has bars to go to', bars.length > 0, String(bars.length));
  check("a bar in somebody's home isn't one of them", !bars.some((v) => { const f = world.zones.get(v.id)?.flags || {}; return f.is_dwelling || f.is_apartment || f.private_to; }));
  if (!bars.length) return;
  const zone = bars[0].id;
  // what it offers plugins/freetime: every bar, less one that has barred them
  const offered = (npc) => (_test.hangouts({ npc, anchorOf: (z) => z }) || []).some((v) => v.zone === zone);
  check('bars are offered as places to go', offered(null) && offered({ id: 'regress_thirsty', flags: {} }));
  _test.barred.set('regress_thirsty', { zone, until: Date.now() + 60_000 });
  check("a bar isn't offered to somebody it has barred", !offered({ id: 'regress_thirsty', flags: {} }));
  _test.barred.delete('regress_thirsty');
  check("a bartender isn't sent to a bar on a night off", _test.hangouts({ npc: { id: 'b', flags: { personality: 'bartender' } }, anchorOf: (z) => z }) === null);
  const npc = { id: 'regress_patron', name: 'Regress Patron', zone_id: zone, home_zone: zone, flags: {}, posture: 'standing' };
  world.npcs.set(npc.id, npc);
  try {
    // a visit to anywhere is a seat, at any hour; only a bar or a lounge keeps the evening's
    _test.visit({ npc, zone, kind: 'food', until: Date.now() + 600_000 });
    const freeBefore = _test.freeSeat(zone, 'food');
    patronTick(); patronTick();
    const v = visits.get(npc.id);
    check('somebody who has arrived is looked after whatever the hour', !!v);
    if (v) {
      check('arrival marks the visit', v.arrived === true);
      check('arrival seats them when a seat is free', !freeBefore || (npc.posture === 'sitting' && !!npc.sittingOn), `${npc.posture} on ${npc.sittingOn}`);
      check('a seated patron lingers', !!lingering({ npc, zoneId: zone }));
      check('lingering is only in the venue', !lingering({ npc, zoneId: 'nowhere' }));
    }
    if (v) { v.kind = 'bar'; v.until = 0; }
    patronTick();
    check('a finished visit ends and stands them up', !visits.has(npc.id) && npc.posture === 'standing');
    check('no set is left on by a gone patron', !tvBy.has(zone) || tvBy.get(zone) !== npc.id);
  } finally {
    visits.delete(npc.id);
    world.npcs.delete(npc.id);
  }
}
