// Stockfish, for a chess opponent whose persona asks for it (`chess_persona.engine: 'stockfish'`).
//
// One child process, started the first time somebody needs a move and stopped after IDLE_MS without one. It's about
// 94 MB while it runs, so it's only up during games against somebody who uses it. Searches queue: one at a time.
//
// ⚠ ITS OWN PROCESS, ON PURPOSE. A search can't hold up the tick from there, and Stockfish is GPL-3.0: it's run beside
// the server, never linked in and never sent to a browser.
//
// bestMove() answers a coordinate move or null, and never throws. Null is every failure there is (no engine fetched,
// no room for it, a crash, a timeout), and the caller plays bot-chess.js's move instead.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'vendor', 'stockfish', 'stockfish-19-lite-single.js');
const IDLE_MS = 3 * 60_000;
const START_MS = 10_000;       // a free host is slow to compile it the first time
const RETRY_MS = 60_000;       // after a failure, how long before it's tried again
const NODES = 20_000;          // about 25 ms on a desktop core; the cap that keeps it off the server's CPU
// Prod is killed at 512 MB. Past this the engine isn't started, and the built-in opponent plays.
const HOST_RSS_MAX = 380 * 1024 * 1024;

let engine = null;             // { child, ready, waiter, elo: [min, max] }
let queue = Promise.resolve();
let idle = null;
let downUntil = 0;

function stop() {
  clearTimeout(idle);
  const E = engine;
  engine = null;
  if (!E) return;
  E.waiter?.done(null);
  try { E.child.kill(); } catch { /* already gone */ }
}

// Wait for a line matching `re`, or null after `ms` or if the engine dies.
function waitFor(E, re, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(() => done(null), ms);
    const done = (line) => { clearTimeout(t); if (E.waiter?.done === done) E.waiter = null; resolve(line); };
    E.waiter = { re, done };
  });
}

async function start() {
  if (engine) return engine;
  if (Date.now() < downUntil || !existsSync(ENGINE)) return null;
  if (process.env.NODE_ENV === 'production' && process.memoryUsage().rss > HOST_RSS_MAX) {
    console.warn('[chess] not enough memory free for Stockfish; using the built-in opponent');
    downUntil = Date.now() + RETRY_MS;
    return null;
  }
  // it gets none of the server's environment: that holds the database's address and the mailer's key
  const env = process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {};
  const child = spawn(process.execPath, ['--max-old-space-size=48', ENGINE], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env });
  const E = { child, waiter: null, elo: [1320, 3190] };
  engine = E;
  const gone = () => { if (engine === E) { engine = null; downUntil = Date.now() + RETRY_MS; } E.waiter?.done(null); };
  child.on('error', gone);
  child.on('exit', gone);
  child.stdin.on('error', () => {});
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0;) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      const r = /^option name UCI_Elo .*min (\d+) max (\d+)/.exec(line);
      if (r) E.elo = [Number(r[1]), Number(r[2])];
      if (E.waiter?.re.test(line)) E.waiter.done(line);
    }
  });
  // never what keeps the server (or a test run) alive
  child.unref(); child.stdin.unref?.(); child.stdout.unref?.();
  const up = waitFor(E, /^uciok/, START_MS);
  child.stdin.write('uci\n');
  if (!(await up)) { if (engine === E) { stop(); downUntil = Date.now() + RETRY_MS; } return null; }
  child.stdin.write('setoption name Hash value 8\nsetoption name UCI_LimitStrength value true\n');
  return E;
}

async function think({ fen, moves = [], elo = 1600, nodes = NODES, timeoutMs = 4000 }) {
  const E = await start();
  if (!E) return null;
  clearTimeout(idle);
  const rating = Math.max(E.elo[0], Math.min(E.elo[1], Math.round(Number(elo) || 1600)));
  const n = Math.max(500, Math.min(200_000, Math.round(Number(nodes) || NODES)));
  const answer = waitFor(E, /^bestmove /, timeoutMs);
  // the moves as well as the position, so it knows what would be a repetition
  E.child.stdin.write(`setoption name UCI_Elo value ${rating}\nposition fen ${fen}${moves.length ? ` moves ${moves.join(' ')}` : ''}\ngo nodes ${n} movetime ${Math.round(timeoutMs / 2)}\n`);
  const line = await answer;
  // ⚠ a search that timed out would answer the next question, so that engine is finished with
  if (!line) { if (engine === E) { stop(); downUntil = Date.now() + RETRY_MS; } return null; }
  idle = setTimeout(stop, IDLE_MS);
  idle.unref?.();
  const m = /^bestmove ([a-h][1-8][a-h][1-8][qrbn]?)/.exec(line);
  return m ? m[1] : null;
}

// { fen: the game's starting position, moves: coordinate moves since, elo, nodes, timeoutMs } → 'e2e4' or null
export function bestMove(q) {
  const run = queue.then(() => think(q)).catch(() => null);
  queue = run;
  return run;
}

export const stockfishInstalled = () => existsSync(ENGINE);
process.once('exit', stop);

export const _test = { stop, running: () => !!engine, pid: () => engine?.child.pid ?? null, retryNow: () => { downUntil = 0; } };
