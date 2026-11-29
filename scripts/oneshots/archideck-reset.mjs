// THE ARCHIDECK RESET: every Architect card anybody holds is taken back, and the first edition is struck fresh,
// every card with its photograph (plugins/cards photo.js, client/shared/archideck.js).
//
// What it does, in one transaction:
//   · empties `card_holdings` (every player's shelf) and every catalogue's pockets (player_inventory and furniture
//     rows carrying `cards` in their data: plugins/cards catalogue.js),
//   · deletes every row of `cards`, player mints and Architect issues included, so serials start again at № 0001,
//   · and strikes series 1 again (strikeSeries), every NPC and enemy with a 3D photograph.
// It leaves alone: the Deadball and Cluster Puck cards (`sports_cards`, already shot in 3D), unopened foil sleeves
// (an ordinary item; it rolls against the new pool when torn), and the mint cooldown, which reads `cards`, so a
// player can mint their Archideck card straight away.
//
// ⚠ IRREVERSIBLE. It refuses to run without --yes. The deploy backs prod up first; run it after a deploy, not
// before, so the backup has the old shelves in it:
//
//   node --env-file=.env.prod scripts/oneshots/archideck-reset.mjs --yes
//
// A live server keeps its pool cached; cmdOpenPack reads it again when a pick names a card that's gone, so the
// server needn't restart.
import { query, withTransaction } from '../../server/models/db.js';

if (!process.argv.includes('--yes')) {
  console.log('This takes back every Architect card from every player and strikes the Archideck first edition.');
  console.log('Run it again with --yes to do it.');
  process.exit(1);
}

const before = await query(`SELECT (SELECT COUNT(*)::int FROM cards) AS cards, (SELECT COUNT(*)::int FROM card_holdings) AS held,
  (SELECT COUNT(DISTINCT player_id)::int FROM card_holdings) AS owners`);
console.log(`  before: ${before.rows[0].cards} cards, ${before.rows[0].held} holdings across ${before.rows[0].owners} players`);

try {
  await withTransaction(async (q) => {
    await q('DELETE FROM card_holdings');
    // the catalogues' pockets: their card ids would name rows that are about to go
    await q(`UPDATE player_inventory SET custom_data = custom_data - 'cards' WHERE custom_data ? 'cards'`);
    await q(`UPDATE furniture SET flags = flags - 'cards' WHERE flags ? 'card_catalogue'`);
    await q('DELETE FROM cards');
  });
} catch (e) {
  console.error('  reset failed, nothing changed:', e.message);
  process.exit(1);
}

// The strike reads world.npcs, so the world has to be loaded first.
const { initWorld } = await import('../../server/engine/world.js');
await initWorld();
const { strikeSeries } = await import('../../plugins/cards/index.js');
const struck = await strikeSeries(1);
const { rows } = await query(`SELECT subject_type, rarity, COUNT(*)::int AS n FROM cards GROUP BY 1, 2 ORDER BY 1, 2`);
console.log(`  struck the Archideck first edition: ${struck} cards`);
for (const r of rows) console.log(`    ${r.subject_type.padEnd(6)} ${r.rarity.padEnd(10)} ${r.n}`);
process.exit(0);
