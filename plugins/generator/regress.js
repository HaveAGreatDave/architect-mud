// Generator plugin regression — the `plug`/`connect` fallback to a room
// appliance (vending machine, fridge) when no generator is deployed, and
// confirms a real deployed generator still takes priority over that fallback.
import { query } from '../../server/models/db.js';
import { insertFurniture, deleteFurniture, getFurnitureById } from '../../server/engine/world.js';
import { isPluggedIn } from '../appliances/index.js';
import { _powerTest } from '../../server/engine/environment.js';

export default async function regress({ run, check, getPlayer }) {
  const player = getPlayer();
  const saved = player.current_zone;
  const Z = 'zone_generator_regress';
  const GEN = 'gen_generator_regress', GEN_PIECE = 'furn_generator_regress_genset';
  const APPLIANCE = 'furn_generator_regress_appliance';

  try {
    await insertFurniture({
      id: APPLIANCE, name: 'test toaster', description: 'a test toaster', object_type: 'fixture',
      zone_id: Z, power_draw_kw: 0.1, flags: JSON.stringify({ plugged_in: false }),
    }, 'ON CONFLICT (id) DO UPDATE SET zone_id=EXCLUDED.zone_id, power_draw_kw=EXCLUDED.power_draw_kw, flags=EXCLUDED.flags');
    player.current_zone = Z;

    let r = await run('plug test toaster');
    check('plug falls through to a room appliance when no generator is deployed', r?.type === 'output', JSON.stringify(r));
    let f = await getFurnitureById(APPLIANCE);
    check('the fallback actually plugs the appliance in', isPluggedIn(f) === true, JSON.stringify(f.flags));

    // The sim runs on its own copy of a generator's row, so each verb has to change both. These did nothing till a restart.
    const mine = async () => ({ db: (await query('SELECT status, flags FROM generators WHERE id=$1', [GEN])).rows[0], sim: _powerTest.row(GEN) });
    const both = (m, ok) => ok(m.db) && ok(m.sim);
    await query(`INSERT INTO generators (id, zone_id, name, generator_type, capacity_kw, fuel_type, fuel_remaining, fuel_burn_rate, status, flags) VALUES ($1,$2,'test genset','player',100,'fuel',10,0,'offline','{"junction_box_id":"jb_generator_regress"}')`, [GEN, Z]);
    _powerTest.seed((await query('SELECT * FROM generators WHERE id=$1', [GEN])).rows[0]);
    await insertFurniture({ id: GEN_PIECE, name: 'test genset', description: 'a test genset', object_type: 'generator_portable', zone_id: Z, flags: JSON.stringify({ generator_id: GEN }) }, 'ON CONFLICT (id) DO UPDATE SET zone_id=EXCLUDED.zone_id, flags=EXCLUDED.flags');
    r = await run('generator start');
    check('a generator you start is started in the power sim too', both(await mine(), (g) => g.status === 'online'), JSON.stringify([r?.message, await mine()]));
    r = await run('generator stop');
    check('…and stopped', both(await mine(), (g) => g.status === 'offline'), JSON.stringify([r?.message, await mine()]));
    r = await run('generator disconnect');
    check('…and unplugged', both(await mine(), (g) => !('junction_box_id' in g.flags)), JSON.stringify([r?.message, await mine()]));

    await deleteFurniture(GEN_PIECE);
    r = await run('plug nothing_here_at_all');
    check('neither a generator nor a matching appliance gives a combined, clean error', r?.type === 'error' && /no generator deployed/i.test(r.message || ''), JSON.stringify(r));
  } finally {
    await deleteFurniture(APPLIANCE).catch(() => {});
    await query('DELETE FROM generators WHERE id=$1', [GEN]).catch(() => {});
    await deleteFurniture(GEN_PIECE).catch(() => {}); _powerTest.drop(GEN);
    player.current_zone = saved;
  }
}
