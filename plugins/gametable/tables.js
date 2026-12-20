// Which class runs which table.
//
// `game_tables.game_type` used to be stored and never read — every row became a
// poker felt regardless. This is the one place that decides, so adding a third
// game means adding a line here and nothing else.

import { query } from '../../server/models/db.js';
import { activeTables } from './table-base.js';
import { GameTable } from './game-table.js';
import { ChessTable } from './chess-table.js';

export const TABLE_CLASSES = {
  holdem: GameTable,
  chess: ChessTable,
};

// An unknown game_type falls back to poker rather than throwing: a typo in a
// content file should cost you the right game, not the whole plugin boot.
export function tableClassFor(gameType) {
  return TABLE_CLASSES[gameType] || GameTable;
}

export async function loadAllTables() {
  // the rows, and the table pieces the furniture names, in one round trip
  const [{ rows }, { rows: pieces }] = await Promise.all([
    query('SELECT * FROM game_tables'),
    query("SELECT id, zone_id, name, flags FROM furniture WHERE flags ? 'game_table_id' AND NOT (flags ? 'seat_idx')").catch(() => ({ rows: [] })),
  ]);
  // ⚠ A TABLE'S RULES ARE ON ITS FURNITURE (`flags.game_config`: the stakes, the clock, its regular), so they ship with
  // content/. A row's own config, the dev panel's edits, wins key by key.
  const authored = new Map(pieces.map((p) => [p.flags?.game_table_id, p.flags?.game_config || {}]));
  for (const row of rows) {
    if (activeTables.has(row.id)) continue;
    const own = typeof row.config === 'string' ? JSON.parse(row.config) : row.config;
    row.config = { ...(authored.get(row.id) || {}), ...(own || {}) };
    const Klass = tableClassFor(row.game_type);
    new Klass(row);
  }
  // ⚠ A TABLE THE FURNITURE NAMES BUT NO ROW HOLDS, made in memory from its piece. `game_tables` isn't in content/,
  // so a database built from the files had chairs and a felt and no game: sitting down answered "No game table here."
  // The piece's look says which game (`form` 'games' is a chess board, anything else a felt). Nothing is written:
  // a row the live database already has always wins, and a made table's saved state just has no row to land in.
  for (const p of pieces) {
    const id = p.flags?.game_table_id;
    if (!id || activeTables.has(id)) continue;
    const gameType = p.flags?.look?.form === 'games' ? 'chess' : 'holdem';
    new (tableClassFor(gameType))({ id, zone_id: p.zone_id, name: p.name || 'card table', game_type: gameType, config: { ...(p.flags.game_config || {}) }, state: {}, phase: 'WaitingForPlayers' });
  }
}

export { activeTables };
