// ROLLING — turn loose leaf into smokeables.
//
// Loose cannabis / loose tobacco (content: item_loose_cannabis / item_loose_tobacco,
// stackable, quantity = grams) roll 1 gram → 1 product:
//   cannabis → item_joint      (stackable; merged into an existing stack)
//   tobacco  → item_cigarettes (a hand-rolled loose stack: quantity + custom_data.loose)
//
//   roll                 → roll 1 from whatever loose leaf you carry
//   roll <n> | roll all  → roll n (capped at grams on hand)
//   roll <n> cannabis|tobacco → disambiguate when you carry both
//   roll blunt [n|all]   → split a cigarillo (tags.blunt_wrap), tip out its tobacco and refill it with
//                          BLUNT_GRAMS of loose cannabis: one wrap + 2 g → item_blunt
//
// The joint/cigarette items + the loose-leaf drugs are content (content/items and
// content/drugs); this plugin only owns the verb.
import { query, withTransaction } from '../../server/models/db.js';
import { giveItemById } from '../../server/engine/inventory.js';

// loose material → smokeable product. 1 unit of quantity (1 gram) makes 1 product.
const ROLLABLE = {
  cannabis: { loose: 'item_loose_cannabis', product: 'item_joint', stack: true, one: 'a joint', many: 'joints' },
  tobacco: { loose: 'item_loose_tobacco', product: 'item_cigarettes', stack: false, one: 'a cigarette', many: 'cigarettes' },
};
// A blunt: a cigarillo split and refilled. The wrap is any carried item tagged blunt_wrap.
const BLUNT = { product: 'item_blunt', grams: 2 };

const ALIASES = {
  cannabis: 'cannabis', weed: 'cannabis', pot: 'cannabis', bud: 'cannabis', grass: 'cannabis', joint: 'cannabis', joints: 'cannabis',
  tobacco: 'tobacco', cig: 'tobacco', cigs: 'tobacco', cigarette: 'tobacco', cigarettes: 'tobacco', dart: 'tobacco', darts: 'tobacco',
};

async function looseRow(playerId, itemId) {
  const { rows } = await query(
    'SELECT id, quantity FROM player_inventory WHERE player_id=$1 AND item_id=$2 AND is_equipped=0 ORDER BY quantity DESC LIMIT 1',
    [playerId, itemId]
  );
  return rows[0] || null;
}

async function wrapRow(playerId) {
  const { rows } = await query(
    `SELECT pi.id, pi.quantity, i.name FROM player_inventory pi JOIN items i ON i.id = pi.item_id
     WHERE pi.player_id=$1 AND pi.is_equipped=0 AND (i.tags->>'blunt_wrap')::boolean IS TRUE
     ORDER BY pi.quantity DESC LIMIT 1`,
    [playerId]
  );
  return rows[0] || null;
}

async function rollBlunt(count, player) {
  const [canna, wrap] = await Promise.all([looseRow(player.id, ROLLABLE.cannabis.loose), wrapRow(player.id)]);
  if (!wrap) return { type: 'error', message: "A blunt needs a wrap. You've no cigarillo to split." };
  if (!canna || canna.quantity < BLUNT.grams) return { type: 'error', message: `A blunt takes ${BLUNT.grams} grams of loose cannabis. You haven't got enough.` };
  const most = Math.min(wrap.quantity, Math.floor(canna.quantity / BLUNT.grams));
  const n = Math.max(1, Math.min(most, count === 'all' ? most : (count == null ? 1 : count)));
  const grams = n * BLUNT.grams;
  await withTransaction(async (q) => {
    if (canna.quantity <= grams) await q('DELETE FROM player_inventory WHERE id=$1', [canna.id]);
    else await q('UPDATE player_inventory SET quantity=quantity-$1 WHERE id=$2', [grams, canna.id]);
    if (wrap.quantity <= n) await q('DELETE FROM player_inventory WHERE id=$1', [wrap.id]);
    else await q('UPDATE player_inventory SET quantity=quantity-$1 WHERE id=$2', [n, wrap.id]);
    await giveItemById(player.id, BLUNT.product, n, { q });
  });
  const made = n === 1 ? 'a blunt' : `${n} blunts`;
  return {
    type: 'output',
    message: `You split the ${wrap.name} with a thumbnail, tip the tobacco out and <span class="ip-gain">roll ${made}</span> from ${grams} grams of loose cannabis.`,
  };
}

async function cmdRoll(args, raw, player, broadcast) {
  if ((args || []).some(a => /^blunts?$/i.test(a))) {
    const c = (args || []).map(a => String(a).toLowerCase()).find(a => a === 'all' || /^d+$/.test(a));
    return rollBlunt(c === 'all' ? 'all' : c ? parseInt(c, 10) : null, player);
  }
  // parse: roll [n|all] [cannabis|tobacco]
  let count = null, kind = null;
  for (const a of (args || [])) {
    const low = String(a).toLowerCase();
    if (low === 'all') count = 'all';
    else if (/^\d+$/.test(low)) count = parseInt(low, 10);
    else if (ALIASES[low]) kind = ALIASES[low];
  }

  const canna = await looseRow(player.id, ROLLABLE.cannabis.loose);
  const toba = await looseRow(player.id, ROLLABLE.tobacco.loose);

  let key;
  if (kind) key = kind;
  else if (canna && !toba) key = 'cannabis';
  else if (toba && !canna) key = 'tobacco';
  else if (canna && toba) return { type: 'error', message: 'Roll which: cannabis or tobacco? (e.g. "roll 3 cannabis")' };
  else return { type: 'error', message: "You've no loose cannabis or tobacco to roll." };

  const target = ROLLABLE[key];
  const row = key === 'cannabis' ? canna : toba;
  if (!row || row.quantity < 1) return { type: 'error', message: `You've no loose ${key} to roll.` };

  const avail = row.quantity;
  let n = count === 'all' ? avail : (count == null ? 1 : count);
  n = Math.max(1, Math.min(avail, n));

  await withTransaction(async (q) => {
    // consume n grams of loose leaf
    if (avail <= n) await q('DELETE FROM player_inventory WHERE id=$1', [row.id]);
    else await q('UPDATE player_inventory SET quantity=quantity-$1 WHERE id=$2', [n, row.id]);
    // produce n products
    // hand-rolled cigarettes are a loose (non-pack) stack, smoked one at a time
    await giveItemById(player.id, target.product, n, target.stack ? { q } : { q, customData: { loose: true, handrolled: true } });
  });

  const made = n === 1 ? target.one : `${n} ${target.many}`;
  const left = avail - n;
  return {
    type: 'output',
    message: `<span class="ip-gain">You roll ${made}</span> from ${n} gram${n === 1 ? '' : 's'} of loose ${key}.${left > 0 ? ` <span class="msg-system">(${left}g left.)</span>` : ''}`,
  };
}

export const commands = { roll: cmdRoll };
