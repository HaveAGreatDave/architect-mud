// ONE-SHOT: carries every owned Wraith over to the Regent (docs/proposals/hover-cars.md, "Names").
//
//   node --env-file=.env scripts/rename-wraith-to-regent.mjs             local
//   node --env-file=.env.prod scripts/rename-wraith-to-regent.mjs        prod
//
// ⚠ RUN IT BEFORE THE DEPLOY THAT DROPS content/aircraft_types/ac_wraith.json. The import deletes that row, and
// aircraft.type_id is ON DELETE SET NULL, so a car somebody owns would be left with no type.
//
// It copies the old type row under the new id (the import then writes the file's own values over it) and points
// everything a player owns at the copy. The old row stays, for the import to delete; `--drop-old` deletes it here,
// for a local database whose files aren't committed yet (the import only deletes what a commit deletes). Safe to run twice.
import pool, { query } from '../server/models/db.js';

const OLD = 'ac_wraith', NEW = 'ac_regent';
const has = async (id) => (await query('SELECT 1 FROM aircraft_types WHERE id = $1', [id])).rows.length > 0;
if (!(await has(NEW))) {
  if (!(await has(OLD))) { console.log('neither ' + OLD + ' nor ' + NEW + ' is here: nothing to carry over'); await pool.end(); process.exit(0); }
  const { rows } = await query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'aircraft_types' AND column_name NOT IN ('id', 'name', 'class')");
  const cols = rows.map((r) => '"' + r.column_name + '"').join(', ');
  await query(`INSERT INTO aircraft_types (id, name, class, ${cols}) SELECT $1, 'Regent', 'regent', ${cols} FROM aircraft_types WHERE id = $2`, [NEW, OLD]);
}
for (const t of ['aircraft', 'insurance_claims']) {
  const r = await query(`UPDATE ${t} SET type_id = $1 WHERE type_id = $2`, [NEW, OLD]);
  console.log(t + ': ' + r.rowCount + ' moved to ' + NEW);
}
if (process.argv.includes('--drop-old')) console.log('old row: ' + (await query('DELETE FROM aircraft_types WHERE id = $1', [OLD])).rowCount + ' deleted');
await pool.end();
