// skyriders regression suite: run by tests/regress.js, never loaded in production.
import { _test as S } from './index.js';
import { SKY_LANES } from '../../client/shared/sky-lanes.js';
import { skySlot, skyRiderOut } from '../../client/shared/sky-traffic.js';
import { world } from '../../server/engine/world.js';

export default async function regress({ check }) {
  const lane = SKY_LANES.find((l) => l.id === 'eddie_run');
  check('skyriders: the baked lane carries its rider', !!lane?.rider?.figure && lane.rider.figure.hat === 'moto', JSON.stringify(lane?.rider?.figure?.hat));

  // Find a moment the bike is out and one it's down, off the lane's own clock.
  let tOut = null, tDown = null;
  const t0 = Date.UTC(2026, 11, 12, 12);
  for (let t = t0; t < t0 + 6 * 3600e3 && (tOut == null || tDown == null); t += 15e3) {
    if (skyRiderOut(lane, t, 12)) tOut ??= t; else tDown ??= t;
  }
  check('skyriders: the bike goes out and comes down within six hours', tOut != null && tDown != null, `${tOut} ${tDown}`);
  check('skyriders: flying, the contact carries the rider', (() => { const c = skySlot(lane, 0, tOut, 12); return !c || (!!c.rider && !c.empty); })());
  check('skyriders: parked, the contact says empty', (() => { const c = skySlot(lane, 0, tDown, 12); return !!c?.onGround && c.empty === 1 && !c.rider; })());

  const npc = world.npcs.get('npc_eddie_mount');
  check('skyriders: Eddie Mount is loaded and finds his lane', !!npc && S.laneOf(npc)?.id === 'eddie_run');
  if (!npc) return;
  const home = npc.home_zone, was = { zone: npc.zone_id, aboard: npc._aboard };
  S.tick(tOut, 12);
  check('skyriders: out, he is off the street and aboard', npc.zone_id == null && npc._aboard === S.ABOARD + 'eddie_run' && !world.zones.get(home)?.npcs.has(npc.id));
  S.tick(tDown, 12);
  check('skyriders: down, he is back in his home zone', npc.zone_id === home && !npc._aboard && world.zones.get(home)?.npcs.has(npc.id));
  check('skyriders: the lines fill every placeholder', !/\{/.test(S.line(npc, lane, 'off') + S.line(npc, lane, 'on')), S.line(npc, lane, 'off'));
  // leave him as he was
  if (was.aboard) { S.tick(tOut, 12); }
}
