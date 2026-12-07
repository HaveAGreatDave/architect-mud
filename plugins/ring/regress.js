// Ring regression suite, run by tests/regress.js. A text fighter starts close; retreat steps out a band once the step
// finishes; a knife then finds air and so does the enemy's swing; the tick brings the enemy back in; advance refuses
// at close; a walker is refused; the seam is quiet for a pair that never stepped.
import { world } from '../../server/engine/world.js';
import { setCooldown } from '../../server/engine/combat.js';
import { _test, RING_TUNE as T } from './index.js';
import { reachOf, bandFor } from '../../client/shared/weapon-reach.js';

export default async function regress({ run, check, getPlayer }) {
  const p = getPlayer();
  const wasOnFoot = p._onFoot, wasTarget = p.combatTargetId;
  p._onFoot = false; p.combatTargetId = null;   // an earlier suite may leave the fake player walking
  check('reach: a knife is shorter than a bat', reachOf({ weapon_skill: 'blades' }) < reachOf({ weapon_skill: 'clubs' }));
  check('reach: a weapon\'s own reach_m wins', reachOf({ weapon_skill: 'blades', reach_m: 4 }) === 4);
  check('reach: bare hands reach close', bandFor(reachOf(null)) === 'close');

  let r = await run('retreat');
  check('retreat with nobody on you is refused', r?.type === 'error' && /aren't fighting/.test(r.message), r?.message);

  const EID = 'ei_ring_test', Z = world.zones.get(p.current_zone);
  const e = { instanceId: EID, templateId: 'test', name: 'Test Brute', hp: 10, hp_max: 10, zoneId: p.current_zone, behavior: 'aggressive', flags: {}, targetId: p.id, lastAttack: 0 };
  world.enemies.set(EID, e); Z?.enemies?.add(EID);
  try {
    check('a pair that never stepped is close', _test.bandOf(p.id, EID) === 'close');
    const quiet = { kind: 'outgoing', player: p, enemy: e, weaponStats: { weapon_skill: 'blades' }, hitMod: 0, lines: [] };
    _test.swingCheck('pre', quiet);
    check('close: the seam leaves the swing alone', quiet.hitMod === 0);

    r = await run('advance');
    check('advance at close is refused', r?.type === 'error' && /as close as/.test(r.message), r?.message);

    r = await run('retreat');
    check('retreat steps away', r?.type === 'combat' && /backing away from Test Brute/.test(r.message), r?.message);
    check('the step takes time', _test.bandOf(p.id, EID) === 'close');
    const later = Date.now() + T.STEP_MS + 10;
    check('and then you are a band back', _test.bandOf(p.id, EID, later) === 'reach');
    r = await run('retreat');
    check('a second step at once waits for your feet', r?.type === 'error' && /finding your feet/.test(r.message), r?.message);

    const out = { kind: 'outgoing', player: p, enemy: e, weaponStats: { weapon_skill: 'blades' }, hitMod: 0, lines: [] };
    _test.swingCheck('pre', out);
    check('a knife from arm\'s length finds air', out.hitMod <= -999);
    const gun = { kind: 'outgoing', player: p, enemy: e, weaponStats: { weapon_skill: 'firearms' }, hitMod: 0, lines: [] };
    _test.swingCheck('pre', gun);
    check('a gun still reaches', gun.hitMod === 0);
    const inc = { kind: 'incoming', player: p, enemy: e, hitMod: 0, negate: false, lines: [] };
    _test.swingCheck('pre', inc);
    check('its swing reaches arm\'s length (3 m < 3.2 m)', inc.negate === false);

    _test.ring.get(p.id).get(EID).band = 'short';
    const inc2 = { kind: 'incoming', player: p, enemy: e, hitMod: 0, negate: false, lines: [] };
    _test.swingCheck('pre', inc2);
    check('a few strides off, its swing falls short', inc2.negate === true && /falls short/.test(inc2.negateLine), inc2.negateLine);

    _test.tick(Date.now());
    check('the tick sends it after you', _test.ring.get(p.id)?.get(EID)?.step?.to === 'reach');

    r = await run('range');
    check('range reads the band', /Test Brute is/.test(r?.message || ''), r?.message);

    p._onFoot = true;
    setCooldown(p.id, 'ring_step', 0);
    r = await run('advance');
    check('a walker is told to walk', r?.type === 'error' && /Just walk/.test(r.message), r?.message);
  } finally {
    p._onFoot = wasOnFoot; p.combatTargetId = wasTarget;
    world.enemies.delete(EID); Z?.enemies?.delete(EID);
    _test.ring.delete(p.id);
    setCooldown(p.id, 'ring_step', 0);
  }
}
