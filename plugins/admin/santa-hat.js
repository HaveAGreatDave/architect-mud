// `sysop santahat`: staff spawn a christmas hat into their own pack and put it on, through the
// ordinary EQUIP action so armour, insulation and the worn set recompute as for `wear`.
import { query, logActivity } from '../../server/models/db.js';
import { giveItemById } from '../../server/engine/inventory.js';
import { dispatchAction } from '../../server/engine/actions.js';
import { recomputeEquipped, LAYERS } from '../../server/engine/commands/inventory.js';

const HAT = 'item_santa_hat';

export async function spawnSantaHat(player) {
  const { id } = await giveItemById(player.id, HAT, 1, { stack: false });
  const { rows } = await query('SELECT pi.*, i.name, i.tags FROM player_inventory pi JOIN items i ON i.id=pi.item_id WHERE pi.id=$1', [id]);
  if (!rows[0]) return { ok: false, error: 'The christmas hat item is missing. Run content:import.' };
  await dispatchAction({ type: 'EQUIP', actor: player, params: { row: rows[0], slot: 'head', layer: LAYERS.outerwear } });
  await recomputeEquipped(player);
  logActivity('admin_cmd', player.handle, null, 'santahat');
  return { ok: true, message: 'You pull a christmas hat on. The bobble flops over one ear.' };
}
