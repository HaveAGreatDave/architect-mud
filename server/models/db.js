import dotenv from 'dotenv';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import pg from 'pg';

// dotenv only loads a .env from the current working directory. The .env is
// git-ignored, so a git worktree (which git populates with tracked files only)
// never receives one — leaving DATABASE_URL undefined and pg falling back to
// localhost:5432. Worktrees live under the repo root (.claude/worktrees/<name>),
// so walk up from cwd to the nearest .env and load that. Falls back to dotenv's
// default lookup when none is found.
function findEnvFile(start) {
  let dir = start;
  for (;;) {
    const candidate = join(dir, '.env');
    if (existsSync(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}
const envPath = findEnvFile(process.cwd());
dotenv.config(envPath ? { path: envPath } : undefined);
const { Pool } = pg;

// SSL is decided by the HOST, not NODE_ENV: a remote DB (the Neon endpoint) requires
// TLS; a local Postgres doesn't do it. Keying off NODE_ENV was a footgun — running a
// one-shot against prod (`node --env-file=.env.prod scripts/x.mjs`) left NODE_ENV as
// 'development' and silently disabled the TLS Supabase demands. Host-based detection
// makes any script Just Work against prod via --env-file, and the reusable prod
// one-shot pattern needs no NODE_ENV juggling.
// Whether this server's database is on this machine (no TLS host): a developer's local DB, never prod.
export function dbIsLocal() { return !needsSsl(process.env.DATABASE_URL); }
function needsSsl(url) {
  if (!url) return false; // no URL → pg defaults to localhost (no TLS)
  try {
    return !/^(localhost|127\.0\.0\.1|::1)$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

// Single connection pool, reused across all requests
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // The certificate is verified: Neon serves a publicly trusted one, and without
  // the check the link would accept anyone who can sit between us and the DB.
  // DB_SSL_NO_VERIFY=1 turns it off for a host with a self-signed certificate.
  ssl: needsSsl(process.env.DATABASE_URL)
    ? { rejectUnauthorized: process.env.DB_SSL_NO_VERIFY !== '1' }
    : false,
  // Max simultaneous connections this process holds. Prod is Neon (the old
  // Supabase-pooler cap that forced 5 is gone): even Neon's smallest compute
  // allows ~112 connections, so 10 gives the game server real headroom — every
  // query() is its own checkout, and at 5 the aligned minute-boundary tick
  // convoys could hold all slots while a player's move waited on pool.connect().
  // Override per-process with DB_POOL_MAX — e.g. run scripts with DB_POOL_MAX=1
  // so one-offs never compete with the server for slots.
  max: parseInt(process.env.DB_POOL_MAX, 10) || 10,
  idleTimeoutMillis: 30000,
  // With no limits, one hung query holds a slot for ever and a caller waiting
  // on a full pool waits for ever too; ten of either and the game stops. Both
  // are generous: they catch a hang, not a slow backup. DB_STATEMENT_TIMEOUT_MS=0
  // turns the statement limit off for a one-shot that really needs longer.
  connectionTimeoutMillis: 15000,
  statement_timeout: process.env.DB_STATEMENT_TIMEOUT_MS != null
    ? parseInt(process.env.DB_STATEMENT_TIMEOUT_MS, 10) || undefined
    : 120000,
});

pool.on('error', (err) => {
  console.error('DB pool error:', err.message);
});

// Pin search_path on every new connection. Neon's pooler endpoint has handed out
// sessions with an EMPTY search_path, under which no unqualified table name
// resolves — every query fails "relation ... does not exist" against tables that
// plainly exist (this took /api/audio/* down in prod on 2026-07-19; the direct
// endpoint was unaffected, so the server default can't be relied on). This fires
// once per new physical connection, not per query, so it costs nothing on the hot
// path. It has to be a SET rather than the `options` startup parameter — the
// pooler rejects that outright with "unsupported startup parameter in options".
pool.on('connect', (client) => {
  client.query('SET search_path TO public').catch(() => { /* surfaces on the caller's own query */ });
  watchEgress(client);
});

// ── Egress meter (remote targets only) ───────────────────────────────────────
//
// Neon bills transfer OUT, on a 5 GB/month free budget the game runs on, and the
// documented one-shot pattern — `node --env-file=.env.prod scripts/x.mjs` — comes
// through this pool. So a hand-run script could read the world ten times over and
// say nothing about it. On 2026-09-07 egress went 89 MB one day to ~600 MB the
// next; the only surviving evidence was a seq-scan counter on `zones`, because
// the script that did it had already been deleted. This is the line that would
// have named it. See docs/ops-usage-watch.md §4b.
//
// EXACT WIRE BYTES, not an estimate: `socket.bytesRead` is what the kernel handed
// us, which is the thing Neon meters. Summing row sizes would be a guess that
// disagrees with the bill.
//
// ⚠ It sums across the POOL, not one connection. A pooled client is destroyed and
// replaced on idle timeout, and its socket's counter dies with it — so a closed
// connection banks its total on the way out. Reading only the live sockets would
// silently under-report every long run, which is the wrong direction for a budget
// alarm.
//
// Local targets are skipped entirely: there is no budget, and every developer and
// every regress run would otherwise pay for a counter nobody reads.
const meterEgress = needsSsl(process.env.DATABASE_URL);
const liveSockets = new Set();
let closedBytes = 0;

function watchEgress(client) {
  if (!meterEgress) return;
  const socket = client.connection?.stream;
  if (typeof socket?.bytesRead !== 'number') return;  // pg internals moved; report nothing rather than a wrong number
  liveSockets.add(socket);
  socket.once('close', () => {
    closedBytes += socket.bytesRead;
    liveSockets.delete(socket);
  });
}

/** Bytes read from the remote DB by this process, or null when the target is local. */
export function getEgressBytes() {
  if (!meterEgress) return null;
  let live = 0;
  for (const s of liveSockets) live += s.bytesRead;
  return closedBytes + live;
}

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

// Loud above this. A cold start legitimately reads ~13.5 MB, so the threshold has
// to clear a boot by a wide margin or the game server would cry wolf at every
// shutdown — and it still sits far below the 600 MB day that prompted it.
// DB_EGRESS_WARN_MB overrides, which is also how the loud path gets exercised
// without spending 100 MB to see it.
const EGRESS_WARN_BYTES = (Number(process.env.DB_EGRESS_WARN_MB) || 100) * 1024 * 1024;

if (meterEgress) {
  process.on('exit', () => {
    const bytes = getEgressBytes();
    if (!bytes) return;  // nothing read — don't add a line to every process that merely imported this
    const host = (() => { try { return new URL(process.env.DATABASE_URL).hostname; } catch { return 'remote'; } })();
    const line = `prod egress: ${formatBytes(bytes)} over ${meterTotal} quer${meterTotal === 1 ? 'y' : 'ies'} — ${host}`;
    if (bytes >= EGRESS_WARN_BYTES) {
      console.warn(`\n⚠ ${line}\n  That is a material slice of Neon's 5 GB/month transfer budget — see docs/ops-usage-watch.md.`);
    } else {
      console.log(line);
    }
  });
}

// ── Round-trip meter ─────────────────────────────────────────────────────────
//
// The one number that decides whether the read/write tiers in docs/architecture.md
// are still true is DB round trips per minute — and specifically its SLOPE against
// player count (measured once at ~6/player/min on top of a ~40/min world floor).
// Until now that was only ever measurable with a throwaway profiler script, so a
// new plugin adding a per-player query cost nothing VISIBLE until concurrency
// arrived. Every query in the process already passes through here, so the meter
// lives here and costs a counter increment.
//
// Deliberately memory-only and unbounded-free: a 60-slot ring of minute buckets
// (one hour of history) and a Map keyed by a short SQL PREFIX, not the full text
// — parameterised SQL means the prefix identifies the statement, and capping the
// key space is what stops a meter from becoming the leak it was added to find.
const METER_MINUTES = 60;
const METER_KEYS_MAX = 200;
const meterBuckets = new Array(METER_MINUTES).fill(0);
const meterByKey = new Map();  // sql prefix -> count (lifetime of the process)
let meterTotal = 0;
let meterSlot = Math.floor(Date.now() / 60_000) % METER_MINUTES;
let meterSlotStamp = Math.floor(Date.now() / 60_000);

function meterKey(text) {
  // First 60 chars, whitespace-collapsed. Enough to tell "UPDATE players SET
  // current_zone" from "UPDATE players SET credits" without keying on params.
  return String(text || '?').replace(/\s+/g, ' ').trim().slice(0, 60);
}

function meterRecord(text) {
  const nowMin = Math.floor(Date.now() / 60_000);
  if (nowMin !== meterSlotStamp) {
    // Zero every bucket we skipped, so an idle hour reads as zeros rather than
    // as stale counts from an hour ago wearing this minute's label.
    const gap = Math.min(nowMin - meterSlotStamp, METER_MINUTES);
    for (let i = 1; i <= gap; i++) meterBuckets[(meterSlot + i) % METER_MINUTES] = 0;
    meterSlot = nowMin % METER_MINUTES;
    meterSlotStamp = nowMin;
  }
  meterBuckets[meterSlot]++;
  meterTotal++;
  const k = meterKey(text);
  if (meterByKey.has(k)) meterByKey.set(k, meterByKey.get(k) + 1);
  else if (meterByKey.size < METER_KEYS_MAX) meterByKey.set(k, 1);
}

// { total, lastMinute, perMinute[], top[] } — read by the dev panel's World State
// monitor. `lastMinute` is the previous COMPLETE minute; the current one is still
// filling and would always read low.
export function getQueryMeter(topN = 10) {
  const nowMin = Math.floor(Date.now() / 60_000);
  const fresh = nowMin === meterSlotStamp;
  const prev = meterBuckets[((fresh ? meterSlot : nowMin % METER_MINUTES) - 1 + METER_MINUTES) % METER_MINUTES];
  return {
    total: meterTotal,
    current: fresh ? meterBuckets[meterSlot] : 0,
    lastMinute: prev,
    perMinute: Array.from({ length: METER_MINUTES }, (_, i) =>
      meterBuckets[(meterSlot - (METER_MINUTES - 1) + i + METER_MINUTES * 2) % METER_MINUTES]),
    top: [...meterByKey.entries()]
      .sort((a, b) => b[1] - a[1]).slice(0, topN)
      .map(([sql, count]) => ({ sql, count })),
    keysTracked: meterByKey.size,
    keysCapped: meterByKey.size >= METER_KEYS_MAX,
  };
}

// Run a query. Automatically acquires + releases a connection.
export async function query(text, params) {
  meterRecord(text);
  let client;
  try {
    client = await pool.connect();
  } catch (err) {
    // A pool timeout or a dropped Neon connection fails HERE, before the query runs.
    // Log it like any other failed write, or the ~380 `.catch(() => {})` callers swallow it.
    logFailedWrite(text, err);
    throw err;
  }
  try {
    const res = await client.query(text, params);
    return res;
  } catch (err) {
    logFailedWrite(text, err);
    throw err;
  } finally {
    client.release();
  }
}

// About 380 call sites write with `.catch(() => {})`, so a failed save used to
// leave no trace at all. The error still goes to the caller; this only makes
// sure somebody can see it. Reads are left alone (callers handle those), and
// the same statement logs at most once a minute so a failing tick can't flood.
const WRITE_RE = /^\s*(INSERT|UPDATE|DELETE)\b/i;
const lastLogged = new Map();   // statement head → ms
function logFailedWrite(text, err) {
  if (typeof text !== 'string' || !WRITE_RE.test(text)) return;
  const head = text.trim().replace(/\s+/g, ' ').slice(0, 80);
  const now = Date.now();
  if (now - (lastLogged.get(head) || 0) < 60_000) return;
  if (lastLogged.size > 500) lastLogged.clear();
  lastLogged.set(head, now);
  console.warn(`⚠ DB write failed (${err.code || 'no code'}): ${err.message} | ${head}`);
}

// Log a server activity event. Caps the table at ~500 rows.
//
// The prune used to run on EVERY log line, which meant two round trips per event
// and a full sort of the table inside a NOT IN for the second one. The cap is a
// housekeeping nicety, not an invariant anything reads, so it now fires roughly
// one time in twenty: the table drifts to at most ~520 rows instead of exactly
// 500, and the common path is a single INSERT.
const PRUNE_ODDS = 0.05;
export async function logActivity(eventType, handle, adminHandle = null, detail = null) {
  query(
    `INSERT INTO server_activity_log (event_type, handle, admin_handle, detail) VALUES ($1, $2, $3, $4)`,
    [eventType, handle, adminHandle, detail]
  ).then(() => {
    if (Math.random() >= PRUNE_ODDS) return;
    // Anti-joining against the keep-set beats NOT IN (SELECT …): the planner can
    // hash the 500-row window once instead of re-checking membership per row,
    // and NOT IN would swallow the whole delete if any id were ever NULL.
    return query(
      `DELETE FROM server_activity_log a
        WHERE NOT EXISTS (
          SELECT 1 FROM (
            SELECT id FROM server_activity_log ORDER BY occurred_at DESC LIMIT 500
          ) keep WHERE keep.id = a.id
        )`
    );
  }).catch(() => {});
}

// For transactions
export async function getClient() {
  return pool.connect();
}

// Run fn inside a single DB transaction. fn receives a `q(text, params)` runner
// bound to the transaction's client — pass it anywhere a `query`-shaped executor
// is accepted (e.g. adjustCredits/transferCredits) so several writes commit as
// one atomic unit. Commits if fn resolves, rolls back if it throws (the error
// then propagates). Returning a value from fn (including a falsy "nothing
// happened" result) commits normally.
export async function withTransaction(fn) {
  const client = await pool.connect();
  // Metered like any other statement — a transaction body is still N round trips
  // to the same remote Postgres, and leaving it out would understate exactly the
  // paths (trade, banking, settlement) that batch the most.
  const q = (text, params) => { meterRecord(text); return client.query(text, params); };
  try {
    await client.query('BEGIN');
    const result = await fn(q);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* connection already broken */ }
    throw err;
  } finally {
    client.release();
  }
}

export default pool;
