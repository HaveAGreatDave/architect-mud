import { hooks } from './index.js';
import { world } from '../../server/engine/world.js';
// Strippers plugin regression suite — run by tests/regress.js (never in production).
// The fake player is in a plain zone with no dancers, so these assert the tip
// verb routes and gates cleanly without needing credits or content rows.
export default async function regress({ run, check }) {
  let r = await run('tip');
  check('tip with no args prompts usage', r?.type === 'error' && /how much|who/i.test(r.message || ''), r?.message);

  r = await run('tip candy 200');
  check('tip with nobody dancing is refused', r?.type === 'error' && /working the rail|dancing here/i.test(r.message || ''), r?.message);

  r = await run('tip candy');
  check('tip with no amount prompts for credits', r?.type === 'error' && /how much/i.test(r.message || ''), r?.message);

  r = await run('lapdance candy');
  check('lapdance with no private room is refused', r?.type === 'error' && /private room/i.test(r.message || ''), r?.message);

  // hands on a dancer by spot (mis.npcTouch / room.npcTouch): she answers in a VIP room only, and ROOM is told she can be touched
  const vip = [...world.zones.values()].find((z) => z?.flags?.mis_ok);
  const plain = [...world.zones.values()].find((z) => z && !z.flags?.mis_ok);
  const dancer = { id: 'regress_dancer', name: 'Regress Dancer', flags: { stripper: true }, zone_id: vip?.id };
  check('a dancer is touchable in ROOM', hooks['room.npcTouch'](dancer)?.dancer === true);
  check('somebody who is not a dancer is not', hooks['room.npcTouch']({ id: 'x', flags: {} }) === undefined);
  if (vip) {
    const said = hooks['mis.npcTouch']({ npc: dancer, part: 'thigh' });
    check('a dancer answers a touch on the thigh in a VIP room', typeof said?.message === 'string' && said.message.length > 0, said);
    check('and is marked touched for the room', hooks['room.npcTouch'](dancer)?.tickled === true);
    check('an unknown spot is left to MIS', hooks['mis.npcTouch']({ npc: dancer, part: 'elbow' }) === undefined);
  }
  if (plain) check('no answer of her own outside a VIP room', hooks['mis.npcTouch']({ npc: { ...dancer, zone_id: plain.id }, part: 'thigh' }) === undefined);
}
