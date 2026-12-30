// Dumbwaiter regression: what's in one end comes out at the other, both ways at once; a lift with no far end is stuck; and
// the word is nobody's in a room without one.
import { query } from '../../server/models/db.js';
import { insertFurniture, deleteFurniture, getZone, getFurnitureById } from '../../server/engine/world.js';
import { availableActions } from '../../server/engine/specializedActions.js';
import { hoistHere, farEnd } from './index.js';

const IDS = ['furn_dumbwaiter_regress_a', 'furn_dumbwaiter_regress_b', 'furn_dumbwaiter_regress_c'], INV = ['inv_dumbwaiter_regress_1', 'inv_dumbwaiter_regress_2'];

export default async function regress({ run, check, getPlayer }) {
  const player = getPlayer(), here = 'zone_district_925_917', there = 'zone_under_925_917', bare = 'zone_district_912_908';
  if (!getZone(here) || !getZone(there)) { check('dumbwaiter: seam zones loaded', false, 'missing'); return; }
  const saved = player.current_zone, up = 'ON CONFLICT (id) DO UPDATE SET zone_id=EXCLUDED.zone_id, flags=EXCLUDED.flags, name=EXCLUDED.name';
  const put = (id, zone_id, name, flags) => insertFurniture({ id, zone_id, name, description: 't', object_type: 'container', flags: JSON.stringify({ container: 30000, ...flags }) }, up);
  const inside = async (id) => (await query('SELECT id FROM player_inventory WHERE container_id=$1 ORDER BY id', [id])).rows.map((r) => r.id).join();
  try {
    await put(IDS[0], here, 'the test lift', { hoist_to: IDS[1], aliases: ['hatch'] });
    await put(IDS[1], there, 'the lower test lift', { hoist_to: IDS[0] });
    const { rows: [item] } = await query('SELECT id FROM items ORDER BY id LIMIT 1');
    for (const [i, box] of [[0, IDS[0]], [1, IDS[1]]]) await query('INSERT INTO player_inventory (id, player_id, item_id, quantity, container_id) VALUES ($1,$2,$3,1,$4) ON CONFLICT (id) DO UPDATE SET container_id=EXCLUDED.container_id', [INV[i], player.id, item.id, box]);
    check('dumbwaiter: found by its name, its alias and by nothing said', ['test lift', 'hatch', ''].every((w) => hoistHere(here, w.split(' ').filter(Boolean))?.id === IDS[0]) && hoistHere(here, ['toaster']) === null);
    check('dumbwaiter: offered on the piece itself', availableActions(getFurnitureById(IDS[0]), player).includes('send'));
    player.current_zone = here;
    const r = await run('send lift');
    check('dumbwaiter: what went up came out, and what was there came back', await inside(IDS[0]) === INV[1] && await inside(IDS[1]) === INV[0], `${await inside(IDS[0])} | ${await inside(IDS[1])}`);
    check('dumbwaiter: it says what moved', /One thing went\. One thing came back\./.test(JSON.stringify(r)), JSON.stringify(r).slice(0, 200));
    await run('send');
    check('dumbwaiter: sent again, it is all back where it was', await inside(IDS[0]) === INV[0] && await inside(IDS[1]) === INV[1]);
    await put(IDS[2], here, 'the odd lift', { hoist_to: IDS[1] });
    check('dumbwaiter: an end that does not point back is stuck', farEnd(getFurnitureById(IDS[2])) === null && /stuck/.test(JSON.stringify(await run('send odd lift'))));
    check('dumbwaiter: and moves nothing', await inside(IDS[1]) === INV[1]);
    if (getZone(bare)) { player.current_zone = bare; check('dumbwaiter: no lift, no verb', /Unknown command/.test(JSON.stringify(await run('send lift')))); }
  } finally {
    await query('DELETE FROM player_inventory WHERE id = ANY($1)', [INV]);
    for (const id of IDS) await deleteFurniture(id);
    player.current_zone = saved;
  }
}
