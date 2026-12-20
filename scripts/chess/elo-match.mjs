// Measures a chess persona against Stockfish at a known Elo, over many games, and prints the gap in Elo.
//
//   node scripts/chess/elo-match.mjs '{"engine":"stockfish","elo":1200}'            against Stockfish at 1320
//   node scripts/chess/elo-match.mjs '{"depth":3,"blunder":0.1}' --vs 1400 --games 400 --jobs 8
//
// Reads and writes nothing. Needs the engine (`npm run chess:engine`). 400 games give about ±35 Elo.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ChessGame } from '../../plugins/gametable/games/chess.js';
import { chooseBotMove, quickEval } from '../../plugins/gametable/bot-chess.js';
import { stockfishInstalled, _test } from '../../plugins/gametable/stockfish.js';

const opt = (name, dflt) => { const i = process.argv.indexOf(name); return i < 0 ? dflt : Number(process.argv[i + 1]); };
const persona = JSON.parse(process.argv[2] || 'null');
const vs = opt('--vs', 1320), games = opt('--games', 400), jobs = opt('--jobs', 8);
if (!persona || !stockfishInstalled()) { console.error('usage: elo-match.mjs <persona json> [--vs 1320] [--games 400] [--jobs 8] (and npm run chess:engine first)'); process.exit(1); }

async function play(meWhite) {
  const g = new ChessGame();
  g.startGame([{ seatIdx: 0, playerId: 'w', handle: 'w' }, { seatIdx: 1, playerId: 'b', handle: 'b' }]);
  const me = { persona }, them = { persona: { engine: 'stockfish', elo: vs } };
  while (!g.isOver() && g.history.length < 300) {
    const side = g.turn;
    const mv = await chooseBotMove(g, (side === 'w') === meWhite ? me : them);
    if (!g.handleMove(side, mv).ok) throw new Error(`illegal move ${mv}`);
  }
  if (g.isOver()) return g.result.drawn ? 0.5 : (g.result.winnerColor === 'w') === meWhite ? 1 : 0;
  const ev = quickEval(g.position) * (meWhite ? 1 : -1);   // too long: called on the position
  return ev > 300 ? 1 : ev < -300 ? 0 : 0.5;
}

if (process.send) {
  for (let i = 0; i < games; i++) process.send(await play(i % 2 === 0));
  _test.stop();
  process.disconnect();
} else {
  const each = Math.ceil(games / jobs), scores = [];
  await Promise.all(Array.from({ length: jobs }, () => new Promise((done, fail) => {
    const c = fork(fileURLToPath(import.meta.url), [process.argv[2], '--vs', String(vs), '--games', String(each)]);
    c.on('message', (s) => scores.push(s));
    c.on('exit', (code) => (code ? fail(new Error(`a worker stopped with ${code}`)) : done()));
  })));
  const n = scores.length, mean = scores.reduce((a, b) => a + b, 0) / n;
  const se = Math.sqrt(scores.reduce((a, b) => a + (b - mean) ** 2, 0) / n / n);
  const elo = (s) => -400 * Math.log10(1 / Math.min(0.999, Math.max(0.001, s)) - 1);
  console.log(`${process.argv[2]} v ${vs}: ${(mean * 100).toFixed(1)}% of ${n} games, `
    + `${Math.round(vs + elo(mean))} Elo (95%: ${Math.round(vs + elo(mean - 1.96 * se))} to ${Math.round(vs + elo(mean + 1.96 * se))})`);
}
