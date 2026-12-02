// LOCAL one-shot: delete every guest character and reincarnate Cyd (keeps login + role).
// node scripts/oneshots/wipe-guests-cyd.mjs          (dry run)
// node scripts/oneshots/wipe-guests-cyd.mjs --go
import { query, dbIsLocal } from '../../server/models/db.js';
import { purgePlayers } from '../../server/engine/new-player.js';
import { reincarnatePlayer } from '../../server/engine/commands/world.js';

if (!dbIsLocal()) { console.error('Refusing: not a local DB.'); process.exit(1); }
const go = process.argv.includes('--go');
const { rows: guests } = await query(
  `SELECT id, username, handle, role FROM players WHERE role='guest' OR username LIKE 'guest\\_%'`);
const { rows: cyd } = await query(`SELECT id, username, handle, role FROM players WHERE LOWER(handle)='cyd' OR LOWER(username)='cyd'`);
console.log(`guests (${guests.length}):`, guests.map(g => `${g.handle} [${g.username}, ${g.role}]`).join(', '));
console.log('cyd:', cyd);
if (!go) process.exit(0);
const gone = await purgePlayers(guests.map(g => g.id));
console.log('purged players:', gone);
for (const c of cyd) { await reincarnatePlayer(c); console.log('reincarnated', c.handle, '(role kept:', c.role + ')'); }
process.exit(0);
