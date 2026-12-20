// Builds an opening book from a Chess.com player's own games: every position they've met often in the opening, and how
// often they chose each move there. bot-chess.js plays from it for a persona whose `book` names the file.
//
//   node scripts/chess/build-book.mjs <chess.com username> <book name> [--since 2024-01] [--plies 20] [--min 5] [--cache <dir>]
//
// Reads Chess.com's public game archive (or a --cache folder of its monthly files, YYYY-MM.json) and writes
// data/chess-books/<book name>.json. The file holds positions and counts only, nobody's name or game.
// ⚠ Ask the player first.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ChessGame, toAlgebraic } from '../../plugins/gametable/games/chess.js';
import { bookKey } from '../../plugins/gametable/bot-chess.js';

const [user, name] = process.argv.slice(2);
const opt = (k, d) => { const i = process.argv.indexOf(k); return i < 0 ? d : process.argv[i + 1]; };
const since = opt('--since', '0000-00'), plies = Number(opt('--plies', 20)), min = Number(opt('--min', 5)), cache = opt('--cache', '');
if (!user || !/^[a-z0-9_]+$/.test(name || '')) { console.error('usage: build-book.mjs <chess.com username> <book_name>'); process.exit(1); }

const get = async (url) => {
  const r = await fetch(url, { headers: { 'User-Agent': 'chess-opening-reader/1.0' } });
  if (!r.ok) throw new Error(`${r.status} from ${url}`);
  return r.json();
};
const { archives } = cache && existsSync(join(cache, 'archives.json'))
  ? JSON.parse(readFileSync(join(cache, 'archives.json'), 'utf8'))
  : await get(`https://api.chess.com/pub/player/${user}/games/archives`);

const seen = new Map();   // position → { coordinate move: times }
const first = { w: {}, b: {} };
let used = 0, broken = 0;
for (const url of archives) {
  const month = url.split('/').slice(-2).join('-');
  if (month < since) continue;
  const file = cache && join(cache, `${month}.json`);
  const { games } = file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : await get(url);
  for (const x of games) {
    if (x.rules !== 'chess' || x.time_class === 'bullet' || !x.pgn) continue;
    const mine = x.white.username.toLowerCase() === user.toLowerCase() ? 'w' : 'b';
    const sans = x.pgn.split('\n\n').slice(1).join(' ').replace(/\{[^}]*\}/g, ' ').replace(/\d+\.+/g, ' ')
      .split(/\s+/).filter((s) => /^[a-hKQRBNO]/.test(s)).slice(0, plies);
    if (sans.length < 4) continue;
    const g = new ChessGame();
    g.startGame([{ seatIdx: 0, playerId: 'w' }, { seatIdx: 1, playerId: 'b' }]);
    for (const san of sans) {
      const side = g.turn, key = bookKey(g.position), r = g.handleMove(side, san);
      if (!r.ok) { broken++; break; }
      if (side === mine) {
        const mv = `${toAlgebraic(r.move.from)}${toAlgebraic(r.move.to)}${r.move.promotion || ''}`;
        const at = seen.get(key) || {};
        at[mv] = (at[mv] || 0) + 1;
        seen.set(key, at);
      }
    }
    const line = sans.slice(0, mine === 'w' ? 3 : 4).join(' ');
    first[mine][line] = (first[mine][line] || 0) + 1;
    used++;
  }
}

// A move counts once they've played it often enough to be a habit rather than a slip.
const book = {};
for (const [key, at] of [...seen].sort(([a], [b]) => (a < b ? -1 : 1))) {
  const total = Object.values(at).reduce((a, b) => a + b, 0);
  const kept = Object.entries(at).filter(([, n]) => n >= 3 && n >= total * 0.08).sort((a, b) => b[1] - a[1]);
  if (total >= min && kept.length) book[key] = Object.fromEntries(kept);
}
const dir = join(import.meta.dirname, '..', '..', 'data', 'chess-books');
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, `${name}.json`), `{\n${Object.entries(book).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`);

console.log(`${used} games${broken ? `, ${broken} stopped at a move that didn't parse` : ''}; ${Object.keys(book).length} positions in the book`);
for (const c of ['w', 'b']) {
  const n = Object.values(first[c]).reduce((a, b) => a + b, 0);
  console.log(c === 'w' ? 'as White:' : 'as Black:');
  for (const [l, k] of Object.entries(first[c]).sort((a, b) => b[1] - a[1]).slice(0, 14)) console.log(`  ${(100 * k / n).toFixed(1).padStart(5)}%  ${l}`);
}
