// Sets one account's password, as the reset form does (server/api/routes.js apiResetPassword): the server's own
// scrypt hash, and every session and remembered login the account had is ended, so the old password stops working
// everywhere. For staff resetting an account by hand. Prints nothing of the password.
//
//   node scripts/auth/set-password.mjs <username>                        # local database; asks for the password
//   node --env-file=.env.prod scripts/auth/set-password.mjs <username>   # production
//
// The password is read from the NEW_PASSWORD environment variable if it's set, otherwise typed at a hidden prompt,
// so it never lands in the shell's history as an argument.
import { createInterface } from 'readline';
import pool, { query } from '../../server/models/db.js';
import { hashPassword } from '../../server/engine/passwords.js';
import { revokeTokensFor } from '../../server/engine/auth-tokens.js';
import { normalizeUsername } from '../../client/shared/username-check.js';

// --find <text>: the accounts whose username or in-game handle has it in, to learn an account's login name
if (process.argv[2] === '--find') {
  const like = `%${String(process.argv[3] || '').trim()}%`;
  try {
    const { rows } = await query('SELECT id, username, handle, role FROM players WHERE username ILIKE $1 OR handle ILIKE $1 ORDER BY id LIMIT 20', [like]);
    if (!rows.length) console.log('No account has that in its username or handle.');
    for (const r of rows) console.log(`player ${r.id}  username: ${r.username ?? '(none: a guest)'}  handle: ${r.handle ?? ''}  role: ${r.role ?? ''}`);
  } finally { await pool?.end?.(); }
  process.exit(0);
}

// --create <username> [handle]: a new account with this password, by the server's own sign-up (new-player.js
// insertNewPlayer), starting in the prologue. On a local database it's an admin (localRole); refused on a remote one,
// where accounts are made by signing up in the game.
if (process.argv[2] === '--create') {
  const user = normalizeUsername(process.argv[3]).toLowerCase(), handle = String(process.argv[4] || process.argv[3] || '').trim();
  if (!user) { console.error('usage: node scripts/auth/set-password.mjs --create <username> [handle]'); process.exit(2); }
  const { dbIsLocal } = await import('../../server/models/db.js');
  if (!dbIsLocal()) { console.error('--create is for a local database only; sign up in the game for a live account.'); process.exit(2); }
  const pw = process.env.NEW_PASSWORD ?? await askHidden(`Password for the new account ${user}: `);
  if (String(pw).length < 8) { console.error('Passwords are 8 characters or more (the game\'s own rule).'); process.exit(2); }
  try {
    const { insertNewPlayer, localRole } = await import('../../server/engine/new-player.js');
    const id = await insertNewPlayer({ username: user, password: pw, handle, role: localRole('player') });
    // signed up by hand, so its address needn't be proved before it can log in
    await query('UPDATE players SET email_verified=TRUE WHERE id=$1', [id]).catch(() => {});
    const { rows } = await query('SELECT role FROM players WHERE id=$1', [id]);
    console.log(`Account ${user} made (player ${id}, role ${rows[0]?.role}). Log in at the local game with it.`);
  } catch (e) {
    console.error(e.code === '23505' ? `An account called ${user} (or with the handle ${handle}) is here already: set its password with  node scripts/auth/set-password.mjs ${user}` : `Couldn't make the account: ${e.message}`);
    process.exitCode = 1;
  } finally { await pool?.end?.(); }
  process.exit();
}

const name = normalizeUsername(process.argv[2]).toLowerCase();
if (!name) { console.error('usage: node scripts/auth/set-password.mjs <username>   or   --find <text>'); process.exit(2); }

function askHidden(q) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(q)) process.stdout.write(s); };
    rl.question(q, (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
  });
}

const password = process.env.NEW_PASSWORD ?? await askHidden(`New password for ${name}: `);
if (String(password).length < 8) { console.error('Passwords are 8 characters or more (the game\'s own rule).'); process.exit(2); }

try {
  const { rows } = await query('SELECT id, username FROM players WHERE username=$1', [name]);
  if (!rows.length) { console.error(`No account with the username "${name}". Try: --find ${name}  (it searches handles too)`); process.exit(1); }
  const id = rows[0].id;
  await query('UPDATE players SET password_hash=$1 WHERE id=$2', [await hashPassword(password), id]);
  await revokeTokensFor(id);
  console.log(`Password set for ${rows[0].username} (player ${id}); its sessions and remembered logins are ended.`);
} finally {
  await pool?.end?.();
}
