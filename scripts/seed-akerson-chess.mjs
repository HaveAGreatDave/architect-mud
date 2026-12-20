// ⚠ NO LONGER NEEDED (2026-12-15): the table's config is `flags.game_config` on its furniture file, and
// plugins/gametable/tables.js makes the table from that. A row's config wins over the file's, so running this pins it.
//
// One-shot: register the chess table in John Akerson's penthouse (the Solenne, floor 35).
//
// The table and its two chairs ship through content (furn_penthouse_chess_*). The `game_tables`
// row is runtime-classified and not carried by content:import, so it goes in here, as the salon's
// does (scripts/seed-solenne-chess.mjs). Idempotent and converging: a re-run refreshes the config
// and never touches a game in progress.
//
// `practice` makes Akerson the table's regular (plugins/gametable/chess-practice.js): while nobody
// is seated he sits in his chair and plays himself, and he plays you if he knows you at least as
// well as `tier`. `minBet: 0` because it's his kitchen table, not a salon.
//
//   local:  node scripts/seed-akerson-chess.mjs
//   prod:   node --env-file=.env.prod scripts/seed-akerson-chess.mjs
import 'dotenv/config';
import fs from 'node:fs';
import { query } from '../server/models/db.js';

const TABLE_ID = 'gametable_akerson_chess';
// the table's room is wherever its furniture file puts it, so a re-plan of the flat only needs a re-run
const ZONE_ID = JSON.parse(fs.readFileSync(new URL('../content/furniture/furn_penthouse_chess_table.json', import.meta.url), 'utf8')).zone_id;
// the rooms of his flat: he's home in any of them, and a challenge brings him through to the board
const HOME = ['zone_solenne_penthouse', 'zone_solenne_penthouse_2', 'zone_solenne_penthouse_3', 'zone_solenne_penthouse_4', 'zone_solenne_penthouse_bath', 'zone_solenne_penthouse_e'];
const NAME = "Akerson's Board";

const CONFIG = {
  minBet: 0,
  stake: 0,
  moveTimerSecs: 180,
  rematchDelaySecs: 20,
  practice: { npc: 'npc_john_akerson', chair: 'furn_penthouse_chess_chair_host', tier: 'known', home: HOME },
};

async function main() {
  const { rows } = await query('SELECT id FROM game_tables WHERE id=$1', [TABLE_ID]);
  if (rows.length) {
    await query("UPDATE game_tables SET zone_id=$2, name=$3, game_type='chess', config=$4, updated_at=NOW() WHERE id=$1",
      [TABLE_ID, ZONE_ID, NAME, JSON.stringify(CONFIG)]);
    console.log(`[update] game_table ${TABLE_ID}`);
  } else {
    await query("INSERT INTO game_tables (id,zone_id,name,game_type,config,state,phase) VALUES ($1,$2,$3,'chess',$4,'{}','WaitingForPlayers')",
      [TABLE_ID, ZONE_ID, NAME, JSON.stringify(CONFIG)]);
    console.log(`[create] game_table ${TABLE_ID}`);
  }
  console.log('Done. Restart the server so the table loads.');
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
