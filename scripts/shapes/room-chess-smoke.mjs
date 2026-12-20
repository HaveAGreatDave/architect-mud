// A move on a room's chessboard, played out by the hand of somebody the server runs (gl/room-chess-play.js): every kind
// of move there is, made by the real rules (plugins/gametable/games/chess.js) and stepped through a frame at a time.
// Fails if a move isn't animated, if the number of men on the table changes on the way, if the hand jumps, or if the
// board it ends on isn't the server's. Also: a man in your hand only goes where the server's list says.
import './dom-stub.mjs';
import { ChessGame, typeOf, colorOf, toAlgebraic } from '../../plugins/gametable/games/chess.js';
import { chessSquareAt, _test as play, chessSteps, createChessActs, createChessHand, chessHandProps, chessCarryProps, chessCheckProps } from '../../client/game/js/panels/gl/room-chess-play.js';
import { createBatch } from '../../client/game/js/panels/gl/ballpark-mesh.js';

let bad = 0;
const ok = (what, pass, why = '') => { if (!pass) { bad++; console.error(`✗ ${what}${why ? `: ${why}` : ''}`); } };
const L = { placed: [{ id: 't', form: 'games', u: 2, v: 3, w: 0.9, d: 0.9, h: 0.74, turn: 90 }], world: (u, v, y) => [u, y, v] };

const boardOf = (g) => {
  let board = '';
  for (let i = 0; i < 64; i++) { const p = g.position.board[(i >> 3) * 16 + (i & 7)]; board += !p ? '.' : colorOf(p) === 'w' ? typeOf(p).toUpperCase() : typeOf(p); }
  const last = g.lastMove(), t = g.taken();
  return { board, turn: g.turn, last: last ? [toAlgebraic(last.from), toAlgebraic(last.to)] : null, mover: 'npc', white: 'w', black: 'npc',
    taken: { w: t.w.join(''), b: t.b.join('') }, legal: g.legalMap(), check: g.inCheck() };
};
const men = (b, held) => b.board.replace(/\./g, '').length + b.taken.w.length + b.taken.b.length + held;

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', ROOKS = 'r3k2r/8/8/8/8/8/8/R3K2R';
const CASES = [
  ['a quiet move', START, 'e2e4', 1], ['a capture', '4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', 'e4d5', 2],
  ['White castling short', `${ROOKS} w KQkq - 0 1`, 'e1g1', 2], ['White castling long', `${ROOKS} w KQkq - 0 1`, 'e1c1', 2],
  ['Black castling short', `${ROOKS} b KQkq - 0 1`, 'e8g8', 2], ['Black castling long', `${ROOKS} b KQkq - 0 1`, 'e8c8', 2],
  ['en passant', '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'e5d6', 2], ['a promotion', '4k3/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7a8q', 1],
  ['a capture that promotes', '1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1', 'a7b8q', 2],
];
for (const [what, fen, mv, n] of CASES) {
  const g = new ChessGame({ startFen: fen });
  g.startGame([{ seatIdx: 0, playerId: 'w', handle: 'W' }, { seatIdx: 1, playerId: 'b', handle: 'B' }]);
  const prev = boardOf(g), r = g.handleMove(g.turn, mv), next = boardOf(g);
  ok(`${what}: is a legal move here`, r.ok, r.error);
  const steps = chessSteps(prev, next);
  ok(`${what}: is ${n} carr${n > 1 ? 'ies' : 'y'}`, steps?.length === n, String(steps?.length));
  let shown = next;
  const A = createChessActs({ show: (_, patch) => { shown = patch ? { ...next, ...patch } : next; } });
  ok(`${what}: is played out`, A.board('t', prev, next, 0));
  ok(`${what}: starts from the board as it was`, shown.board === prev.board && shown.taken.w === prev.taken.w);
  const total = men(prev, 0);
  let at = null, jump = 0, off = 0, frames = 0;
  for (let t = 0; A.busy() && t < 12000; t += 16, frames++) {
    const f = A.frame(L, t), w = f.reach.get('npc')?.w;
    if (men(shown, f.carry.length) !== total) off++;
    if (w && at) jump = Math.max(jump, Math.hypot(...w.map((v, i) => v - at[i])));
    at = w || at;
    const b = chessCarryProps(createBatch(64), L, f.carry);
    for (let i = 0; i < b.n * 12; i++) if (!Number.isFinite(b.data[i])) { ok(`${what}: a carried man's mesh is finite`, false); break; }
  }
  ok(`${what}: no man appears or vanishes on the way`, !off, `${off} frames of ${frames}`);
  ok(`${what}: the hand doesn't jump`, jump < 0.06, `${jump.toFixed(3)} m in a frame`);
  ok(`${what}: ends on the server's board`, !A.busy() && shown === next);
}

// your own hand
const g = new ChessGame({ startFen: START });
g.startGame([{ seatIdx: 0, playerId: 'w', handle: 'W' }, { seatIdx: 1, playerId: 'npc', handle: 'B' }]);
const st = boardOf(g), hit = (sq) => ({ piece: 't', sq, f: 'abcdefgh'.indexOf(sq[0]), R: Number(sq[1]) - 1, st });
const sent = [], lifts = [], hand = createChessHand({ send: (c) => sent.push(c), lift: (_, b) => lifts.push(b) });
const drag = (a, b) => { hand.press(hit(a), 'w', 0, 0); hand.move(hit(b), 50, 50); const n = chessHandProps(createBatch(64), L, hand, 1).n; hand.up(hit(b)); return n; };
ok('your hand: the man held and his squares are drawn', drag('e2', 'e5') > 300);
ok("your hand: a square he can't go to sends nothing", !sent.length && !hand.hold);
drag('e2', 'e4');
ok('your hand: a legal one is sent', sent[0] === 'chessmove e2e4', sent.join());
ok('your hand: and the board shows him there meanwhile', /^.{36}P/.test(lifts.at(-1) || ''), lifts.at(-1));
ok('your hand: a ring goes round a king in check', chessCheckProps(createBatch(64), L, [{ id: 't', board: { ...st, check: true } }]).n > 0);

// the set turned round (White sat at the back): the square under the pointer is the one drawn there
{
  const proj = (p) => ({ x: p[0] * 100, y: p[2] * 100 }), P = L.placed[0], a1 = (t) => play.boardFrame(L, P, t).W(play.boardFrame(L, P).sq * 3.5, 0, play.boardFrame(L, P).sq * 3.5);
  const under = (t, p) => chessSquareAt(L, [{ id: 't', board: { ...st, turned: t } }], proj, p[0] * 100, p[2] * 100, 100, 100)?.sq;
  ok('turned round: a1 is at the other corner', under(true, a1(true)) === 'a1' && under(false, a1(false)) === 'a1' && under(true, a1(false)) === 'h8', String(under(true, a1(false))));
}

if (bad) { console.error(`room-chess: ${bad} failed`); process.exit(1); }
console.log(`room-chess: ${CASES.length} kinds of move played out`);
