// The hustler across the board — a small alpha-beta chess opponent.
//
// Three rules shape this file:
//
//   1. It must never stall the tick. The search is capped by NODE_BUDGET, not by
//      depth alone, and the cap is checked inside the recursion — a bot that
//      thinks for four seconds has frozen the whole server, not just its game.
//   2. It must be beatable. Strength is a persona, and a weak persona blunders
//      on purpose. An opponent that plays perfectly at 2 ply is duller than one
//      that hangs a rook now and then, and a table nobody can beat is a table
//      nobody sits at twice.
//   3. It holds no world state. Given a ChessGame it returns a move string —
//      the same string a player could have typed.

import { readFileSync } from 'node:fs';
import { generateMoves, applyMove, inCheck, toAlgebraic, typeOf, colorOf, toFen, PIECE_VALUE }
  from './games/chess.js';
import { bestMove } from './stockfish.js';

const NODE_BUDGET = 12_000; // hard ceiling per move; ~40ms on this hardware

// Piece-square tables, from White's point of view, in the renderer's row order
// (index 0 = a8). Black reads the same table mirrored. These are what stop the
// bot shuffling its rooks: they price the CENTRE, and knights on the rim.
const PST = {
  p: [
     0,  0,  0,  0,  0,  0,  0,  0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
     5,  5, 10, 25, 25, 10,  5,  5,
     0,  0,  0, 20, 20,  0,  0,  0,
     5, -5,-10,  0,  0,-10, -5,  5,
     5, 10, 10,-20,-20, 10, 10,  5,
     0,  0,  0,  0,  0,  0,  0,  0,
  ],
  n: [
   -50,-40,-30,-30,-30,-30,-40,-50,
   -40,-20,  0,  0,  0,  0,-20,-40,
   -30,  0, 10, 15, 15, 10,  0,-30,
   -30,  5, 15, 20, 20, 15,  5,-30,
   -30,  0, 15, 20, 20, 15,  0,-30,
   -30,  5, 10, 15, 15, 10,  5,-30,
   -40,-20,  0,  5,  5,  0,-20,-40,
   -50,-40,-30,-30,-30,-30,-40,-50,
  ],
  b: [
   -20,-10,-10,-10,-10,-10,-10,-20,
   -10,  0,  0,  0,  0,  0,  0,-10,
   -10,  0,  5, 10, 10,  5,  0,-10,
   -10,  5,  5, 10, 10,  5,  5,-10,
   -10,  0, 10, 10, 10, 10,  0,-10,
   -10, 10, 10, 10, 10, 10, 10,-10,
   -10,  5,  0,  0,  0,  0,  5,-10,
   -20,-10,-10,-10,-10,-10,-10,-20,
  ],
  r: [
     0,  0,  0,  0,  0,  0,  0,  0,
     5, 10, 10, 10, 10, 10, 10,  5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
     0,  0,  0,  5,  5,  0,  0,  0,
  ],
  q: [
   -20,-10,-10, -5, -5,-10,-10,-20,
   -10,  0,  0,  0,  0,  0,  0,-10,
   -10,  0,  5,  5,  5,  5,  0,-10,
    -5,  0,  5,  5,  5,  5,  0, -5,
     0,  0,  5,  5,  5,  5,  0, -5,
   -10,  5,  5,  5,  5,  5,  0,-10,
   -10,  0,  5,  0,  0,  0,  0,-10,
   -20,-10,-10, -5, -5,-10,-10,-20,
  ],
  k: [
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -30,-40,-40,-50,-50,-40,-40,-30,
   -20,-30,-30,-40,-40,-30,-30,-20,
   -10,-20,-20,-20,-20,-20,-20,-10,
    20, 20,  0,  0,  0, 20, 20, 20,
    20, 30, 10,  0,  0, 10, 30, 20,
  ],
};

// Personas: how deep it looks and how often it throws a move away. `blunder` is
// the chance per move of picking a random legal move instead of the best one.
export const CHESS_PERSONAS = {
  patzer:  { depth: 1, blunder: 0.35, label: 'plays like a tourist' },
  hustler: { depth: 2, blunder: 0.12, label: 'knows a few tricks' },
  shark:   { depth: 3, blunder: 0.02, label: 'plays for keeps' },
};

// A bot seat's playerId is derived from the NPC id, so it's stable across a
// re-seat and unmistakable for a real player id.
export function chessBotId(npcId) { return `chessbot:${npcId}`; }
export function isChessBotId(id) { return typeof id === 'string' && id.startsWith('chessbot:'); }

// Static evaluation, in centipawns, from WHITE's point of view.
export function evaluate(pos) {
  let score = 0;
  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) { sq += 7; continue; }
    const piece = pos.board[sq];
    if (!piece) continue;
    const type = typeOf(piece);
    const white = colorOf(piece) === 'w';
    // The 0x88 index maps to a 64-square table index by dropping the gap.
    const idx64 = (sq >> 4) * 8 + (sq & 7);
    const pst = PST[type][white ? idx64 : mirror(idx64)];
    const value = PIECE_VALUE[type] + pst;
    score += white ? value : -value;
  }
  return score;
}

// Flip a 64-index vertically, so Black reads White's table from its own side.
function mirror(idx) {
  const rank = Math.floor(idx / 8);
  return (7 - rank) * 8 + (idx % 8);
}

// Captures first, and by how much they win — cheap ordering that makes the
// alpha-beta cutoffs actually fire within the node budget.
function orderMoves(moves) {
  return moves.slice().sort((a, b) => scoreMove(b) - scoreMove(a));
}

function scoreMove(m) {
  let s = 0;
  if (m.captured) s += PIECE_VALUE[typeOf(m.captured)] * 10 - PIECE_VALUE[typeOf(m.piece)];
  if (m.promotion) s += PIECE_VALUE[m.promotion];
  return s;
}

// Negamax with alpha-beta. `budget` is a mutable counter shared down the tree —
// when it runs out the search returns the static eval and unwinds, which yields
// a worse move but never a hung server.
function search(pos, depth, alpha, beta, budget, q = 0) {
  // a sharp persona's search is held to its time as well as its nodes (`ms`): node cost varies tenfold with the position
  if (budget.until && (budget.n & 255) === 0 && Date.now() > budget.until) budget.n = 0;
  if (budget.n <= 0) return sideScore(pos, evaluate(pos));
  budget.n--;

  if (depth <= 0) return q ? quiesce(pos, alpha, beta, budget, q) : sideScore(pos, evaluate(pos));

  const moves = generateMoves(pos);
  if (!moves.length) {
    // Mate is scored by DISTANCE so the bot prefers mate in one to mate in three
    // — without the depth term it sees them as identical and can shuffle forever.
    if (inCheck(pos, pos.turn)) return -100000 - depth;
    return 0; // stalemate
  }

  let best = -Infinity;
  for (const m of orderMoves(moves)) {
    const value = -search(applyMove(pos, m), depth - 1, -beta, -alpha, budget, q);
    if (value > best) best = value;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break; // cutoff
  }
  return best;
}

// A persona with `quiesce` plays the captures out past the horizon (up to that many plies), so it doesn't end its
// look on a queen it's about to lose. Captures and promotions only; standing pat is always allowed.
function quiesce(pos, alpha, beta, budget, q) {
  const stand = sideScore(pos, evaluate(pos));
  if (stand >= beta || q <= 0 || budget.n <= 0) return stand;
  if (stand > alpha) alpha = stand;
  for (const m of orderMoves(generateMoves(pos).filter((x) => x.captured || x.promotion))) {
    budget.n--;
    if (budget.until && (budget.n & 255) === 0 && Date.now() > budget.until) budget.n = 0;
    const v = -quiesce(applyMove(pos, m), -beta, -alpha, budget, q - 1);
    if (v >= beta) return v;
    if (v > alpha) alpha = v;
    if (budget.n <= 0) break;
  }
  return alpha;
}

// The position as a player at the board would size it up at a glance, White-relative, centipawns: the material and
// placement, with the captures on offer played out a few deep, so a piece left hanging counts as lost. Cheap (a few
// hundred nodes); for talk about the game (chess-practice.js), never for choosing a move.
export function quickEval(pos) {
  return sideScore(pos, quiesce(pos, -Infinity, Infinity, { n: 600 }, 4));
}

// evaluate() is White-relative; negamax needs it relative to the side to move.
function sideScore(pos, score) {
  return pos.turn === 'w' ? score : -score;
}

// Pick a move for `seat`. Returns a coordinate string ('e2e4', 'e7e8q') — the
// same thing a player types — or null if there is nothing to play.
export function decideBotMove(game, seat) {
  const pos = game.position;
  const moves = generateMoves(pos);
  if (!moves.length) return null;

  const persona = { ...CHESS_PERSONAS.hustler, ...(seat?.persona || {}) };

  // The deliberate mistake. Never blunders a move that is FORCED (only one legal
  // move isn't a choice) and never declines a mate it can see.
  if (moves.length > 1 && Math.random() < persona.blunder) {
    const pick = moves[Math.floor(Math.random() * moves.length)];
    return asCoord(pick);
  }

  // `budget` and `quiesce` are a stronger persona's (a table regular's): more nodes, and the captures played out.
  // A sharp search keeps its best score as the root's alpha, so the cutoffs pay for the deeper look.
  const budget = { n: Math.min(60_000, persona.budget || NODE_BUDGET), until: persona.ms ? Date.now() + Math.min(1000, persona.ms) : 0 };
  const q = Math.max(0, Math.min(6, persona.quiesce | 0));
  let best = null;
  let bestScore = -Infinity;

  for (const m of orderMoves(moves)) {
    const alpha = q && bestScore > -Infinity ? bestScore - 1 : -Infinity;
    const score = -search(applyMove(pos, m), persona.depth - 1, -Infinity, -alpha, budget, q);
    // Ties break randomly, so the same position doesn't produce the same game
    // every single time somebody sits down.
    if (score > bestScore || (score === bestScore && Math.random() < 0.3)) {
      bestScore = score;
      best = m;
    }
  }
  return asCoord(best || moves[0]);
}

// A position as an opening book files it: the first four FEN fields, so a transposition finds the same entry.
export const bookKey = (pos) => toFen(pos).split(' ').slice(0, 4).join(' ');

// What a persona's `book` plays here, or null off the end of it. A book is data/chess-books/<name>.json, positions a
// real player has met against how often they chose each move (scripts/chess/build-book.mjs), picked by those odds.
const books = new Map();
export function bookMove(game, name) {
  if (!/^[a-z0-9_]+$/.test(name || '')) return null;
  if (!books.has(name)) {
    let b = {};
    try { b = JSON.parse(readFileSync(new URL(`../../data/chess-books/${name}.json`, import.meta.url), 'utf8')); }
    catch (e) { console.warn(`[chess] no opening book "${name}": ${e.message}`); }
    books.set(name, b);
  }
  const at = Object.entries(books.get(name)[bookKey(game.position)] || {});
  let r = Math.random() * at.reduce((a, [, n]) => a + n, 0);
  const mv = at.find(([, n]) => (r -= n) < 0)?.[0];
  return mv && generateMoves(game.position).some((m) => asCoord(m) === mv) ? mv : null;
}

// Stockfish's own scale stops at 1320. Under that it plays at 1320 and, this often, slips: the move that looks best
// with no thought for the reply. Fitted to matches of 400 games (scripts/chess/elo-match.mjs): 5% of moves cost
// 120 Elo and 10% cost 160.
const ENGINE_FLOOR = 1320;
const SLIP = { persona: { depth: 1, blunder: 0 } };
export function slipChance(elo) {
  const under = ENGINE_FLOOR - (Number(elo) || ENGINE_FLOOR);
  return under <= 0 ? 0 : Math.min(0.6, 0.05 * (under / 120) ** 2);
}

// The move for `seat`, from whichever engine its persona names. A `book` is played first, while it lasts. Then
// `engine: 'stockfish'` plays at `elo` (up to 3190; slipChance is how it gets under 1320) over `nodes`, in its own
// process (stockfish.js); with no answer from it, or one that isn't legal, this file's own search moves instead, so a
// game never stalls on it. Anybody else gets that search straight away.
export async function chooseBotMove(game, seat) {
  const p = seat?.persona;
  const known = p?.book && !game.isOver() ? bookMove(game, p.book) : null;
  if (known) return known;
  if (p?.engine === 'stockfish' && !game.isOver()) {
    if (Math.random() < (p.slip ?? slipChance(p.elo))) return decideBotMove(game, SLIP);
    const at = game.history.length;
    const mv = await bestMove({ fen: game.startFen, moves: game.uciMoves(), elo: p.elo, nodes: p.nodes });
    if (game.isOver() || game.history.length !== at) return null;   // the game moved on while it thought
    if (mv && generateMoves(game.position).some((m) => asCoord(m) === mv)) return mv;
  }
  return decideBotMove(game, seat);
}

function asCoord(move) {
  return `${toAlgebraic(move.from)}${toAlgebraic(move.to)}${move.promotion || ''}`;
}

