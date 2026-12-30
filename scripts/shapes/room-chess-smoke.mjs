// A move on a room's chessboard, played out by the hand of somebody the server runs (gl/room-chess-play.js): every kind
// of move there is, made by the real rules (plugins/gametable/games/chess.js) and stepped through a frame at a time.
// Fails if a move isn't animated, if the number of men on the table changes on the way, if the hand jumps, or if the
// board it ends on isn't the server's. Also: a man in your hand only goes where the server's list says.
import './dom-stub.mjs';
import { ChessGame, typeOf, colorOf, toAlgebraic } from '../../plugins/gametable/games/chess.js';
import { chessSquareAt, _test as play, chessSteps, createChessActs, createChessHand, chessHandProps, chessCarryProps, chessCheckProps, chessMenProps } from '../../client/game/js/panels/gl/room-chess-play.js';
import { createBatch, STRIDE } from '../../client/game/js/panels/gl/ballpark-mesh.js';
import { pieceBatch } from '../../client/game/js/panels/gl/room-mesh.js';
import { roomLayout } from '../../client/shared/room-layout.js';
import { chessManFaces, PROFILE, TALL } from '../../client/game/js/panels/gl/room-chess.js';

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

// the moves that are more than a man going to a square, made with your hand: the board shows all of it at once, and it's
// the board the rules make
{
  const from = (fen, mv, become) => {
    const g2 = new ChessGame({ startFen: fen });
    g2.startGame([{ seatIdx: 0, playerId: 'w', handle: 'W' }, { seatIdx: 1, playerId: 'b', handle: 'B' }]);
    const s2 = { ...boardOf(g2), white: 'w', black: 'b' }, at = (sq) => ({ piece: 't', sq, f: 'abcdefgh'.indexOf(sq[0]), R: Number(sq[1]) - 1, st: s2 });
    const out = [], up = [], h = createChessHand({ send: (c) => out.push(c), lift: (_, b) => up.push(b), choose: () => !!become });
    h.press(at(mv.slice(0, 2)), g2.turn, 0, 0); h.move(at(mv.slice(2)), 50, 50); h.up(at(mv.slice(2)));
    if (become) { ok(`${mv}: he waits to be told what he becomes`, !out.length && !!h.promo); if (become === 'back') { h.press(at('a1'), g2.turn, 0, 0); ok(`${mv}: and goes back if you reach for the board`, !h.promo && !out.length && up.at(-1) === null); return; } h.promote(become); }
    const r = g2.handleMove(g2.turn, (out[0] || '').replace('chessmove ', ''));
    ok(`${mv}: your hand's move is one the rules take`, r.ok, `${out.join()} ${r.error || ''}`);
    ok(`${mv}: and its board is the server's`, up.at(-1) === boardOf(g2).board, `${up.at(-1)} not ${boardOf(g2).board}`);
    return out[0];
  };
  from(`${ROOKS} w KQkq - 0 1`, 'e1g1'); from(`${ROOKS} w KQkq - 0 1`, 'e1c1'); from(`${ROOKS} b KQkq - 0 1`, 'e8g8'); from(`${ROOKS} b KQkq - 0 1`, 'e8c8');
  from('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'e5d6');
  const P8 = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1', p1 = '4k3/8/8/8/8/8/p7/4K3 b - - 0 1';
  ok('with no strip to ask on, a pawn is a queen', from(P8, 'a7a8') === 'chessmove a7a8q');
  for (const t of 'qrbn') { ok(`a pawn can become a ${t}`, from(P8, 'a7a8', t) === `chessmove a7a8${t}`); from(p1, 'a2a1', t); }
  from(P8, 'a7a8', 'back');
}

// each man: every corner finite, no taller than TALL says, inside his own square, and told from the others by his height
for (const t of Object.keys(PROFILE)) for (const white of [true, false]) {
  let top = 0, wide = 0, faces = 0, fin = true, flat = 0;
  chessManFaces(t, white, (ps, ns) => { faces++; for (const [x, y, z] of ps) { fin &&= Number.isFinite(x + y + z); top = Math.max(top, y); wide = Math.max(wide, Math.hypot(x, z)); } for (const n of ns) if (!(Math.hypot(...n) > 0.1)) flat++; });
  ok(`${t}: is drawn`, fin && faces > 50 && !flat, `${faces} faces, ${flat} with no normal`);
  ok(`${t}: stands as tall as the pointer thinks`, Math.abs(top - TALL[t]) < 0.03, `${top.toFixed(3)} not ${TALL[t]}`);
  ok(`${t}: keeps to his square`, wide < 0.5, wide.toFixed(3));
}
{ const h = Object.values(TALL).sort((a, b) => a - b); ok('no two men are of a height', h.every((v, i) => !i || v - h[i - 1] > 0.08), h.join()); }

// the set turned round (White sat at the back): the square under the pointer is the one drawn there
{
  const proj = (p) => ({ x: p[0] * 100, y: p[2] * 100 }), P = L.placed[0], a1 = (t) => play.boardFrame(L, P, t).W(play.boardFrame(L, P).sq * 3.5, 0, play.boardFrame(L, P).sq * 3.5);
  const under = (t, p) => chessSquareAt(L, [{ id: 't', board: { ...st, turned: t } }], proj, p[0] * 100, p[2] * 100, 100, 100)?.sq;
  ok('turned round: a1 is at the other corner', under(true, a1(true)) === 'a1' && under(false, a1(false)) === 'a1' && under(true, a1(false)) === 'h8', String(under(true, a1(false))));
}

// THE MEN DRAWN ON THE BARE BOARD ARE THE MESH'S. A game's men are drawn off its position (chessMenProps) on a board with
// none on it, and a set nobody's playing with is in the room's mesh (room-chess.js drawChessBoard): every corner of
// every man is in the same place, facing the same way and the same colour in both, or they'd jump when a game starts.
{
  const board = 'r.bqkb.rpppp.ppp..n..n......p.....B.P........N..PPPP.PPPRNBQK..R';
  for (const turn of [0, 90, 215]) for (const state of [{ board }, { board, turned: true, taken: { w: 'pn', b: 'q' } }, { board, fallen: 'w' }, { board, turned: true, fallen: 'b' }]) {
    const p = { id: 't', form: 'games', arche: 'table', spot: { at: [2.4, 1.7], turn }, look: { arche: 'table', form: 'games' } };
    const rl = roomLayout({ w: 6, d: 5, h: 2.8 }, [p]), at = rl.placed?.find((q) => q.id === 't');
    if (!at) { ok('a table to stand them on', false); break; }
    const verts = (b) => Array.from({ length: b.n }, (_, i) => Array.from(b.data.subarray(i * STRIDE, (i + 1) * STRIDE), (v, j) => (j === 6 || j === 7 ? 0 : Math.round(v * 500))).join());
    const mesh = verts(pieceBatch(rl, { ...at, board: state })), bare = verts(pieceBatch(rl, { ...at, board: { live: 1 } }));
    const live = verts(chessMenProps(rl, [{ id: 't', board: state }])), what = `turned ${turn}, ${JSON.stringify({ ...state, board: undefined })}`;
    ok(`the mesh's board is bare with a game on (${what})`, bare.length + live.length === mesh.length, `${bare.length} + ${live.length} not ${mesh.length}`);
    // the mesh less the table: his faces and its aren't in any order
    const table = {}; for (const v of bare) table[v] = (table[v] || 0) + 1;
    const men = mesh.filter((v) => !(table[v] > 0 && table[v]--));
    // (within two thousandths either way, since each rounds its own)
    const near = new Set(men.map((v) => v.split(',').slice(0, 3).map((n) => Math.round(n / 4)).join())), off = live.filter((v) => { const [x, y, z] = v.split(',').map((n) => n / 4); for (const a of [Math.floor(x), Math.ceil(x)]) for (const b of [Math.floor(y), Math.ceil(y)]) for (const c of [Math.floor(z), Math.ceil(z)]) if (near.has([a, b, c].join())) return false; return true; });
    ok(`every man is stood where the mesh has him (${what})`, !off.length, `${off.length} corners off, the first ${off[0]}`);
    const paint = (vs) => { const m = {}; for (const v of vs) { const k = v.split(',').slice(8).join(); m[k] = (m[k] || 0) + 1; } return JSON.stringify(Object.entries(m).sort()); };
    ok(`and painted the same (${what})`, paint(live) === paint(men));
  }
  ok('no game in the room, no men to draw', chessMenProps({ placed: [] }, []) === null);
}

if (bad) { console.error(`room-chess: ${bad} failed`); process.exit(1); }
console.log(`room-chess: ${CASES.length} kinds of move played out`);
