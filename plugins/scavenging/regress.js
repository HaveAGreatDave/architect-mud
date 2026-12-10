// scavenging regression suite, run by tests/regress.js. Covers the gates that run before any
// loot table is read: posture, combat, and a zone with no table. Rolling a real table needs a
// zone with scavenging_table_id and is covered by manual QA.
import { layersOf } from './index.js';
import { addDirt, coolDirt, hygieneOf, DIRT_MAX } from '../../server/engine/hygiene.js';

export default async function regress({ run, check, getPlayer }) {
  // The ground's layers: the hand table on top, then the dig layers, each with its own stock key.
  const L = layersOf({ id: 'z1', flags: { scavenging_table_id: 't0', scavenging_layers: [{ table_id: 't1', tool: 'shovel' }, { table_id: 't2', tool: 'nonesuch' }] } });
  check('layers: hand on top, stock keyed by zone', L[0]?.depth === 0 && L[0].tool === null && L[0].key === 'z1', L);
  check('layers: a dig layer has its own stock key', L[1]?.depth === 1 && L[1].tool === 'shovel' && L[1].key === 'z1#1', L);
  check('layers: an unknown tool falls back to the shovel', L[2]?.tool === 'shovel', L);
  check('layers: a zone may have only dig layers', layersOf({ id: 'z2', flags: { scavenging_layers: [{ table_id: 't1' }] } })[0]?.depth === 1);

  const p = getPlayer();
  const saved = { posture: p.posture, combatTargetId: p.combatTargetId };
  try {
    p.posture = 'sitting';
    let r = await run('scavenge');
    check('scavenging needs you on your feet', /on your feet to scavenge/.test(r?.message || ''), r?.message);
    p.posture = 'standing';
    p.combatTargetId = 'enemy_regress_fake';
    r = await run('scavenge');
    check('scavenging is refused mid-fight', /too busy fighting/.test(r?.message || ''), r?.message);
    p.combatTargetId = null;
    p.posture = 'scavenging';
    r = await run('scavenge');
    check('a second scavenge while digging is refused', /already digging/.test(r?.message || ''), r?.message);
    p.posture = 'standing';
    const zoneHasDig = (p.current_zone && (await import('../../server/engine/world.js')).getZone(p.current_zone)?.flags?.scavenging_layers?.length);
    if (!zoneHasDig) {
      r = await run('dig');
      check('dig with no dig layer says so', /nothing here worth digging/.test(r?.message || ''), r?.message);
    }
  } finally {
    p.posture = saved.posture;
    p.combatTargetId = saved.combatTargetId;
  }

  // Dirt: a runtime meter, capped, cooling, and it costs hygiene.
  const body = {};
  const clean = hygieneOf(body).score;
  addDirt(body, 200);
  check('dirt caps at DIRT_MAX', body._dirt === DIRT_MAX, body._dirt);
  check('dirt lowers the hygiene score', hygieneOf(body).score < clean, hygieneOf(body).score);
  coolDirt(body);
  check('dirt cools on the tick', body._dirt < DIRT_MAX, body._dirt);
}
