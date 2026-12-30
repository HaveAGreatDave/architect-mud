// GameTable plugin regression — covers the screen-reader "text mode" opt-in:
// the `pokertext` toggle (runtime Set + persisted player_flag) and that the
// narration builders are safe no-ops for players who haven't opted in. The full
// Hold'em flow is exercised live in-game; here we pin the accessibility seam.
import { query } from '../../server/models/db.js';
import { world, cacheTransientFurniture, dropTransientFurniture } from '../../server/engine/world.js';
import { commands, _test } from './index.js';
import * as practice from './chess-practice.js';
import { readChess, chessTalk, _test as talkTest } from './chess-talk.js';
import { parse } from '../parley/parse.js';
import { textModePlayers, isTextMode, narrateTurn, narrateStreet, narrateDeal } from './text-mode.js';
import { getEnvironmentState } from '../../server/engine/environment.js';

export default async function regress({ check }) {
  const PID = `gametable_regress_${process.pid}`;
  const noop = () => {};
  const pokertext = (input, p) => commands.pokertext(input.split(/\s+/).filter(Boolean).slice(1), input, p, noop);
  // The stored preference is the game-wide Display Mode LADDER (server/engine/
  // presentation.js) — poker no longer keeps a `poker_text_mode` flag of its own.
  // Values are 'visual' / 'textgames' / 'log'.
  //
  // Poker's own `text` writes the MIDDLE rung, not the bottom one: it must not
  // take away somebody's map and hangar bay as a side effect of how they chose to
  // play cards. (A player already at `log` stays there — see applyPokerView.)
  const flagVal = async () =>
    (await query('SELECT flag_value FROM player_flags WHERE player_id=$1 AND flag_key=$2', [PID, 'display_mode'])).rows[0]?.flag_value;

  const player = { id: PID, handle: 'CardCounter', current_zone: 'void' };
  world.players.set(PID, player);

  // Off-shift gate: `call dealer` / `summon` must not haul scheduled staff out of
  // bed, because their own commute graph would walk them straight back out again.
  // Unscheduled staff (the Lucky Bastard back room, covert dealers) are never gated.
  // Built against the live GAME clock (not wall time) so the assertions hold at
  // whatever hour the suite happens to run.
  const gameHour = getEnvironmentState().hour;
  const everyDay = (blocks) => Object.fromEntries(
    ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map(d => [d, blocks]));
  const onNow  = everyDay([{ from: gameHour, to: gameHour + 1 }]);          // covers right now
  const offNow = everyDay([{ from: (gameHour + 2) % 24, to: (gameHour + 3) % 24 }]);

  check('isOffShift: no schedule means always available', _test.isOffShift({ vendor_schedule: {} }) === false);
  check('isOffShift: null schedule means always available', _test.isOffShift({}) === false);
  check('isOffShift: a dealer scheduled for this hour is on', _test.isOffShift({ vendor_schedule: onNow }) === false, `hour=${gameHour}`);
  check('isOffShift: a dealer scheduled for another hour is off', _test.isOffShift({ vendor_schedule: offNow }) === true, `hour=${gameHour}`);

  try {
    // Real players row so the player_flags write has a valid owner.
    await query('DELETE FROM players WHERE id=$1', [PID]).catch(() => {});
    await query('INSERT INTO players (id, username, handle, password_hash) VALUES ($1,$1,$2,$3)', [PID, player.handle, 'x']);
    textModePlayers.delete(PID);

    // `pokertext on` — opts in at runtime and persists.
    let r = await pokertext('pokertext on', player);
    check('pokertext on returns output', r?.type === 'output', JSON.stringify(r)?.slice(0, 120));
    check('pokertext on adds to the runtime set', isTextMode(PID), 'not in textModePlayers');
    check('pokertext on persists the middle rung, not the bottom one', (await flagVal()) === 'textgames', `flag=${await flagVal()}`);

    // `pokertext off` — opts back out and persists.
    r = await pokertext('pokertext off', player);
    check('pokertext off removes from the runtime set', !isTextMode(PID), 'still in textModePlayers');
    check('pokertext off persists the flag', (await flagVal()) === 'visual', `flag=${await flagVal()}`);

    // Bare `pokertext` toggles from the current state.
    await pokertext('pokertext', player);
    check('bare pokertext toggles on', isTextMode(PID), "toggle didn't turn on");
    await pokertext('pokertext', player);
    check('bare pokertext toggles off', !isTextMode(PID), "toggle didn't turn off");

    // `text` / `visual` are the same switch under natural names. With no table
    // here they just store the pref (and return an output note, not a pane).
    let tr = await commands.text([], 'text', player, noop);
    check('text switches to text mode', isTextMode(PID), "text didn't opt in");
    check('text with no table returns output', tr?.type === 'output', JSON.stringify(tr)?.slice(0, 120));
    check('text at the felt persists the middle rung', (await flagVal()) === 'textgames', `flag=${await flagVal()}`);
    let vr = await commands.visual([], 'visual', player, noop);
    check('visual switches back to visual mode', !isTextMode(PID), "visual didn't opt out");
    check('visual persists the flag', (await flagVal()) === 'visual', `flag=${await flagVal()}`);

    // `config.textTable` is the table's OPENING DEFAULT, never an override: it
    // decides the view only for a player with no stored preference, and a stored
    // preference beats it at every table in both directions.
    const plainTable = { config: {} };
    const oldSchool  = { config: { textTable: true } };

    await query('DELETE FROM player_flags WHERE player_id=$1', [PID]);
    await _test.ensureTextPref(player, plainTable);
    check('no stored pref at a normal table → visual', !isTextMode(PID));
    await _test.ensureTextPref(player, oldSchool);
    check('no stored pref at a textTable → opens in text', isTextMode(PID));

    await commands.visual([], 'visual', player, noop);          // store an explicit "visual"
    await _test.ensureTextPref(player, oldSchool);
    check('an explicit `visual` beats a textTable default', !isTextMode(PID), 'textTable overrode the player');

    await commands.text([], 'text', player, noop);              // store an explicit "text"
    await _test.ensureTextPref(player, plainTable);
    check('an explicit `text` survives at a normal table', isTextMode(PID));

    // …and `visual` must never be refused, at any table.
    const vAtOldSchool = await commands.visual([], 'visual', player, noop);
    check("`visual` isn't refused at a textTable", vAtOldSchool?.type !== 'error', JSON.stringify(vAtOldSchool)?.slice(0, 120));
    await query('DELETE FROM player_flags WHERE player_id=$1', [PID]);

    // Narration builders must be safe no-ops when nobody at the table is opted in.
    const fakeGame = {
      pot: 100, currentBet: 40, bigBlind: 20, smallBlind: 10, dealerIdx: 0, community: [{ rank: 'A', suit: 's' }],
      seats: [{ playerId: PID, seatIdx: 0, chips: 480, bet: 0, hand: [{ rank: 'K', suit: 'h' }, { rank: 'K', suit: 'd' }] }],
    };
    const fakeTable = { game: fakeGame, seats: [{ playerId: PID, seatIdx: 0, isBot: false }], spectators: new Set() };
    let threw = false;
    try {
      narrateTurn(fakeTable, PID);    // opted out → should short-circuit
      narrateStreet(fakeTable, 'flop');
      narrateDeal(fakeTable);
      textModePlayers.add(PID);
      narrateTurn(fakeTable, PID);    // opted in → builds + sends (no live socket = harmless)
      narrateStreet(fakeTable, 'flop');
      narrateDeal(fakeTable);
    } catch (e) { threw = true; check("narration builders don't throw", false, e.message); }
    check('narration builders run cleanly', !threw, 'a builder threw');

    // Reconnect: a player who drops while seated comes back to the login LOOK,
    // so unless the pane is pushed again they are sitting at a table they can't
    // see. Text mode is the exception — the log is their table, and re-pushing
    // the pane would take away the view they chose.
    let rendered = 0;
    const seatedTable = {
      paneType: 'poker_pane',
      config: {},
      seats: [{ playerId: PID, seatIdx: 0, isBot: false }],
      spectators: new Set(),
      seatedIndex: pid => (pid === PID ? 0 : -1),
      renderPaneFor: () => { rendered++; return '<div></div>'; },
    };
    await query('DELETE FROM player_flags WHERE player_id=$1', [PID]);
    textModePlayers.delete(PID);
    await _test.restorePaneOnLogin(seatedTable, PID);
    check('reconnect: a seated player gets the table pane back', rendered === 1, `rendered=${rendered}`);

    await commands.text([], 'text', player, noop);   // store an explicit text-mode pref
    rendered = 0;
    await _test.restorePaneOnLogin(seatedTable, PID);
    check('reconnect: a text-mode player is left on the room view', rendered === 0, `rendered=${rendered}`);

    // …and the pref is re-derived from the DB, not from the runtime Set, so a
    // seat that outlived a server restart still comes back in the right view.
    textModePlayers.delete(PID);
    rendered = 0;
    await _test.restorePaneOnLogin(seatedTable, PID);
    check('reconnect: the stored Display Mode wins over an empty runtime set',
      rendered === 0 && isTextMode(PID), `rendered=${rendered}, textMode=${isTextMode(PID)}`);

    // An unknown player (logged out again mid-flight) must not throw.
    let loginThrew = false;
    try { await _test.restorePaneOnLogin(seatedTable, 'nobody_at_all'); }
    catch { loginThrew = true; }
    check('reconnect: a vanished player is a no-op, not a throw', !loginThrew);
    await query('DELETE FROM player_flags WHERE player_id=$1', [PID]);
    textModePlayers.delete(PID);

    await chessRegress(check);
  } finally {
    textModePlayers.delete(PID);
    await query('DELETE FROM player_flags WHERE player_id=$1', [PID]).catch(() => {});
    await query('DELETE FROM players WHERE id=$1', [PID]).catch(() => {});
    world.players.delete(PID);
  }
}

// ── Chess ────────────────────────────────────────────────────────────────────
// The rules are pure and DB-free, so they're tested directly rather than driven
// through a live table. What's pinned here is the stuff that silently rots: the
// three special moves everyone forgets, the endings, and the round trip through
// persistence. Correct move GENERATION is proved separately by perft — these are
// the cases where a passing perft can still hide a broken game.
async function chessRegress(check) {
  const { ChessGame, parseFen, generateMoves, applyMove, parseMove, moveToSan, toAlgebraic }
    = await import('./games/chess.js');
  const { decideBotMove } = await import('./bot-chess.js');
  const { boardASCII } = await import('./text-chess.js');

  const newGame = (fen) => {
    const g = new ChessGame(fen ? { startFen: fen } : {});
    g.startGame([
      { seatIdx: 0, playerId: 'white', handle: 'White' },
      { seatIdx: 1, playerId: 'black', handle: 'Black' },
    ]);
    if (fen) g.position = parseFen(fen);
    return g;
  };
  const play = (g, moves) => {
    for (const m of moves) {
      const pid = g.turn === 'w' ? 'white' : 'black';
      const r = g.handleMove(pid, m);
      if (!r.ok) return { ok: false, failed: m, error: r.error };
    }
    return { ok: true };
  };
  const countFrom = (fen, from) =>
    generateMoves(parseFen(fen)).filter(m => toAlgebraic(m.from) === from).length;

  // Move legality — the three special cases.
  const epFen = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3';
  const epMoves = generateMoves(parseFen(epFen)).filter(m => m.flags.includes('e'));
  check('chess: en passant is offered on the move after a double push', epMoves.length === 1,
    `found ${epMoves.length}`);
  const staleEp = 'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq - 0 3';
  check('chess: en passant expires after one move',
    generateMoves(parseFen(staleEp)).filter(m => m.flags.includes('e')).length === 0);

  // Castling: legal when the path is clear, refused THROUGH check, and the
  // king's own square being attacked refuses it too.
  const castleOk = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  check('chess: both castles are legal with a clear back rank',
    generateMoves(parseFen(castleOk)).filter(m => /[kq]/.test(m.flags)).length === 2);
  const throughCheck = 'r3k2r/8/8/8/8/5q2/8/R3K2R w KQkq - 0 1'; // f3 queen hits f1
  check('chess: castling through an attacked square is refused',
    generateMoves(parseFen(throughCheck)).filter(m => m.flags.includes('k')).length === 0);
  const inCheckFen = 'r3k2r/8/8/8/8/4q3/8/R3K2R w KQkq - 0 1';   // e3 queen hits e1
  check('chess: castling out of check is refused',
    generateMoves(parseFen(inCheckFen)).filter(m => /[kq]/.test(m.flags)).length === 0);

  // Capturing a rook on its home square must remove that castling right — the
  // half of the rule that gets forgotten, and it lets an illegal castle happen
  // several moves later with nothing on the board to explain it.
  const grabFen = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  const grabPos = parseFen(grabFen);
  const rxa8 = generateMoves(grabPos)
    .find(m => toAlgebraic(m.from) === 'a1' && toAlgebraic(m.to) === 'a8');
  const grabbed = rxa8 && applyMove(grabPos, rxa8);
  check('chess: capturing a rook on its home square kills that castling right',
    grabbed && !grabbed.castling.includes('q'), `castling=${grabbed?.castling}`);
  check('chess: …and leaves the other rights alone',
    grabbed && grabbed.castling.includes('k'), `castling=${grabbed?.castling}`);
  // Moving your own rook off its corner costs the same right.
  const movedRook = applyMove(grabPos,
    generateMoves(grabPos).find(m => toAlgebraic(m.from) === 'h1' && toAlgebraic(m.to) === 'g1'));
  check('chess: moving a rook off its corner kills that castling right',
    movedRook && !movedRook.castling.includes('K') && movedRook.castling.includes('Q'),
    `castling=${movedRook?.castling}`);

  // A pinned piece cannot move — the whole point of filtering pseudo-legal moves
  // rather than trusting generation.
  check("chess: a piece pinned to its king can't step aside",
    countFrom('4k3/4r3/8/8/8/4N3/8/4K3 w - - 0 1', 'e3') === 0);
  check('chess: an unpinned knight in the same spot moves freely',
    countFrom('4k3/8/8/8/8/4N3/8/4K3 w - - 0 1', 'e3') === 8);

  // Promotion offers all four pieces, and the coordinate form defaults to queen.
  const promoFen = '8/4P3/8/8/8/8/8/4K2k w - - 0 1';
  check('chess: a pawn on the seventh promotes four ways',
    generateMoves(parseFen(promoFen)).filter(m => m.promotion).length === 4);
  const promoPick = parseMove(parseFen(promoFen), 'e7e8');
  check('chess: an unqualified promotion means a queen', promoPick?.promotion === 'q',
    `got ${promoPick?.promotion}`);
  const promoRook = parseMove(parseFen(promoFen), 'e7e8r');
  check('chess: underpromotion is reachable by typing it', promoRook?.promotion === 'r');

  // Endings.
  let g = newGame();
  let r = play(g, ['f3', 'e5', 'g4', 'Qh4']);
  check('chess: Fool\'s Mate is playable move for move', r.ok, `${r.failed}: ${r.error}`);
  check('chess: Fool\'s Mate ends in checkmate', g.result?.reason === 'checkmate' && !g.result.drawn);
  check("chess: the loser isn't the winner", g.result?.winnerColor === 'b');
  check('chess: checkmate is marked with # in the log', g.history.at(-1)?.san === 'Qh4#',
    g.history.at(-1)?.san);

  g = newGame('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  g._checkGameEnd();
  check('chess: stalemate is a draw, not a loss', g.result?.drawn && g.result.reason === 'stalemate',
    JSON.stringify(g.result));

  g = newGame('4k3/8/4K3/8/8/8/8/8 w - - 0 1');
  g._checkGameEnd();
  check('chess: bare kings is insufficient material', g.result?.drawn === true);

  g = newGame('4k3/8/8/8/8/8/8/4K3 w - - 99 1');
  g.position.halfmove = 100;
  g._checkGameEnd();
  check('chess: the fifty-move rule draws', g.result?.reason === 'the fifty-move rule');

  // Threefold repetition — knights out and back, twice.
  g = newGame();
  r = play(g, ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8']);
  check('chess: a repeated position is playable', r.ok, `${r.failed}: ${r.error}`);
  check('chess: threefold repetition draws', g.result?.reason === 'threefold repetition',
    JSON.stringify(g.result));

  // The ep square a double push leaves only makes a position different when a pawn could take there.
  g = newGame();
  r = play(g, ['e4', 'Nf6', 'Nc3', 'Ng8', 'Nb1', 'Nf6', 'Nc3', 'Ng8', 'Nb1']);
  check('chess: an ep square nobody can use is the same position', r.ok && g.result?.reason === 'threefold repetition',
    JSON.stringify(g.result));
  g = newGame('4k3/8/8/8/3p4/8/4P3/4K2N w - - 0 1');
  r = play(g, ['e4', 'Kd8', 'Ng3', 'Ke8', 'Nh1', 'Kd8', 'Ng3', 'Ke8', 'Nh1']);
  check('chess: one that could be used is a different position', r.ok && !g.result, JSON.stringify(g.result));

  // Pawns only go slantwise to take: on a man there, or in passing.
  g = newGame();
  check("chess: a pawn can't go slantwise to an empty square", !g.handleMove('white', 'e2d3').ok && !g.handleMove('white', 'e2f3').ok);
  check("chess: nor take straight ahead", !generateMoves(parseFen('4k3/8/8/4p3/4P3/8/8/4K3 w - - 0 1')).some(m => toAlgebraic(m.from) === 'e4'));

  // Resignation.
  g = newGame();
  const res = g.resign('white');
  check('chess: resigning hands the game to the other side',
    res.ok && g.result.winnerColor === 'b' && g.result.reason === 'resignation');
  check('chess: a finished game refuses further moves', g.handleMove('black', 'e5').ok === false);

  // Turn order and ownership — the two ways a player cheats by accident.
  g = newGame();
  check('chess: you can\'t move on your opponent\'s turn', g.handleMove('black', 'e5').ok === false);
  check("chess: a spectator can't move", g.handleMove('nobody', 'e4').ok === false);
  check('chess: an illegal move is refused with a reason',
    g.handleMove('white', 'e2e5').ok === false);

  // Persistence round trip — a game restored mid-play must be the same game.
  g = newGame();
  play(g, ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']);
  const restored = ChessGame.fromJSON(JSON.parse(JSON.stringify(g.toJSON())), {});
  check('chess: a restored game is on the same move', restored.turn === g.turn);
  check('chess: a restored game has the same legal moves',
    generateMoves(restored.position).length === generateMoves(g.position).length);
  check('chess: a restored game keeps its move log', restored.history.length === 6);
  check('chess: a restored game keeps both players',
    restored.seatByColor('w')?.playerId === 'white');
  const replay = restored.handleMove('white', 'Ba4');
  check('chess: a restored game can be played on', replay.ok, replay.error);

  // Input forms — everything a player might reasonably type for one move.
  const startPos = parseFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  for (const form of ['e2e4', 'E2E4', 'e2-e4', 'e4']) {
    const m = parseMove(startPos, form);
    check(`chess: "${form}" is understood as e2e4`,
      m && toAlgebraic(m.from) === 'e2' && toAlgebraic(m.to) === 'e4');
  }
  const castlePos = parseFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  for (const form of ['O-O', 'o-o', '0-0', 'OO']) {
    check(`chess: "${form}" castles kingside`, parseMove(castlePos, form)?.flags.includes('k') === true);
  }
  check('chess: "O-O-O" castles queenside', parseMove(castlePos, 'O-O-O')?.flags.includes('q') === true);
  check('chess: nonsense is refused, not guessed', parseMove(startPos, 'banana') === null);
  check('chess: a legal-looking but illegal move is refused', parseMove(startPos, 'e2e5') === null);

  // SAN disambiguation — two rooks that can both reach the same square must name
  // which one moved, or the move log is ambiguous and can't be replayed.
  // The king is parked off the back rank on purpose: with it on e1 it also
  // reaches d1, and "two pieces can reach d1" stops being a test about ROOKS.
  const twoRooks = parseFen('4k3/8/8/8/4K3/8/8/R6R w - - 0 1');
  const toD1 = generateMoves(twoRooks).filter(m => toAlgebraic(m.to) === 'd1');
  check('chess: both rooks can reach d1', toD1.length === 2, `${toD1.length}`);
  check('chess: two rooks reaching one square disambiguate by file',
    toD1.every(m => /^R[ah]d1$/.test(moveToSan(twoRooks, m))),
    toD1.map(m => moveToSan(twoRooks, m)).join(','));
  // …and a lone piece must NOT be disambiguated — "Rd1" when only one rook can
  // get there, not "Rad1". Noise in the log is its own bug.
  const oneRook = parseFen('4k3/8/8/8/4K3/8/8/R7 w - - 0 1');
  const soloD1 = generateMoves(oneRook).find(m => toAlgebraic(m.to) === 'd1');
  check("chess: a lone rook isn't disambiguated", moveToSan(oneRook, soloD1) === 'Rd1',
    moveToSan(oneRook, soloD1));

  // The bot: must return a legal move, from any position, inside the budget.
  for (const [label, fen] of [
    ['the opening', null],
    ['a middlegame', 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 1'],
    ['a king-and-pawn ending', '8/5k2/8/4P3/8/8/5K2/8 w - - 0 1'],
  ]) {
    const bg = newGame(fen);
    bg.seats[0].isBot = true;
    const started = Date.now();
    const mv = decideBotMove(bg, { playerId: 'white', persona: { depth: 2, blunder: 0 } });
    const elapsed = Date.now() - started;
    check(`chess bot: plays a legal move in ${label}`,
      mv != null && parseMove(bg.position, mv) != null, String(mv));
    check(`chess bot: answers ${label} inside the tick budget`, elapsed < 2000, `${elapsed}ms`);
  }
  // A bot that can mate in one must take it — the cheapest possible proof that
  // the search is looking at the position rather than shuffling.
  const mateIn1 = newGame('7k/6Q1/6K1/8/8/8/8/8 w - - 0 1');
  const best = decideBotMove(mateIn1, { playerId: 'white', persona: { depth: 2, blunder: 0 } });
  const chosen = parseMove(mateIn1.position, best);
  const after = chosen && applyMove(mateIn1.position, chosen);
  check('chess bot: takes a mate in one when offered',
    after && generateMoves(after).length === 0, String(best));

  // The written board must actually contain a board.
  const textGame = newGame();
  const ascii = boardASCII(textGame, 'w');
  check('chess text: the written board has all eight ranks', ascii.split('\n').length === 12, `${ascii.split('\n').length} lines`);
  check('chess text: the written board is oriented for the reader',
    ascii.split('\n')[2].startsWith('8 |') && ascii.split('\n')[9].startsWith('1 |'));
  const flipped = boardASCII(textGame, 'b');
  check('chess text: Black reads the board from Black\'s side',
    flipped.split('\n')[2].startsWith('1 |'));

  // The piece list is the spoken half of the same position — a reader holds a
  // game by named squares, not by scanning sixty-four cells for dots. From the
  // opening it must name both kings and all sixteen pawns.
  const { piecesLine, threatLines, movesLine } = await import('./text-chess.js');
  const listed = piecesLine(textGame);
  check('chess text: the piece list names both sides', /White:/.test(listed) && /Black:/.test(listed));
  check('chess text: the piece list names the kings by square',
    /king e1/.test(listed) && /king e8/.test(listed), listed);
  check('chess text: the piece list groups the pawns',
    /pawns a2 b2 c2 d2 e2 f2 g2 h2/.test(listed), listed);

  // Threats: the pane draws danger for free, so the written board owes it too.
  // Black's e5 pawn is attacked by the d4 pawn and defended by nothing.
  const hanging = newGame('4k3/8/8/4p3/3P4/8/8/4K3 b - - 0 1');
  const tl = threatLines(hanging, 'b');
  check('chess text: threats names an attacked piece as undefended',
    /pawn e5 \(undefended\)/.test(tl), tl);
  check("chess text: threats tells the reader what's free to take",
    /Hanging for you: pawn d4/.test(tl), tl);
  const quiet = threatLines(newGame(), 'w');
  check('chess text: a quiet position says so rather than listing nothing',
    /Nothing of yours is attacked/.test(quiet), quiet);
  const checked = threatLines(newGame('4k3/8/4R3/8/8/8/8/4K3 b - - 0 1'), 'b');
  check('chess text: threats reports check', /in check/.test(checked), checked);

  // A destination list marks captures — "go here" and "take that" are different
  // decisions, and the pane distinguishes them with two different marks.
  const capGame = newGame('4k3/8/8/4p3/3P4/8/8/4K3 w - - 0 1');
  const pawnMoves = generateMoves(capGame.position).filter(m => toAlgebraic(m.from) === 'd4');
  const ml = movesLine(pawnMoves, 'd4');
  check('chess text: the move list marks a capture', /e5 \(takes pawn\)/.test(ml), ml);
  check('chess text: the move list leaves a quiet square unmarked',
    /(^|·\s)d5(\s|$)/.test(ml.replace('From d4: ', '')), ml);

  // ── The AI opponent's seat ─────────────────────────────────────────────────
  //
  // The search was always here; nothing ever put it in a chair. What's pinned is
  // the seam that does — and the money, since a bot seat at a staked board must
  // put up its own stake rather than paying the winner out of thin air.
  const { ChessTable } = await import('./chess-table.js');
  const { isChessBotId } = await import('./bot-chess.js');
  const { activeTables } = await import('./table-base.js');
  const mkTable = (config, tag) => new ChessTable({
    id: `chess_regress_${process.pid}_${tag}`, zone_id: 'void', name: 'Regress Board',
    game_type: 'chess', config, state: '{}', phase: 'WaitingForPlayers',
  });
  const npc = { id: 'npc_regress_chess', name: 'Regress Opponent', zone_id: 'void', flags: { chess_strength: 'patzer' } };

  // A board that says nothing about money still plays for the default minimum.
  const silent = mkTable({}, 'silent');
  check('chess: a board with no config asks for the default minimum bet', silent.minBet === 100, String(silent.minBet));
  check('chess: minBet overrides the older stake key', mkTable({ stake: 50, minBet: 250 }, 'named').minBet === 250);
  activeTables.delete(silent.id);
  activeTables.delete(`chess_regress_${process.pid}_named`);

  const free = mkTable({ minBet: 0 }, 'free');
  const seated = await free.summonBot(npc);
  check('chess bot: an opponent in the room sits down when summoned', seated.ok === true, seated.error);
  check('chess bot: the seat is a synthetic one', isChessBotId(free.seats[seated.seatIdx]?.playerId));
  check('chess bot: authored strength reaches the seat', free.seats[seated.seatIdx]?.persona?.depth === 1);
  const twice = await free.summonBot(npc);
  check("chess bot: the same opponent can't be summoned twice", twice.ok === false);

  const staked = mkTable({ minBet: 500 }, 'staked');
  const stakedSeat = await staked.summonBot(npc);
  check('chess bot: a backer restakes an empty opponent so a staked board can fill',
    stakedSeat.ok === true, stakedSeat.error);
  check('chess bot: the opponent puts its own money on the seat',
    staked.seats[stakedSeat.seatIdx]?.chips === 500, String(staked.seats[stakedSeat.seatIdx]?.chips));
  check('chess bot: the stake comes OUT of the bankroll rather than out of nowhere',
    npc.flags.chess_bankroll === 5000 - 500, String(npc.flags.chess_bankroll));

  // Cleaned out is cleaned out: an opponent on a bust cooldown stays away.
  const cold = mkTable({ minBet: 500 }, 'cold');
  const coldNpc = { ...npc, flags: { ...npc.flags, chess_cooldown_until: Date.now() + 60_000 } };
  const refused = await cold.summonBot(coldNpc);
  check('chess bot: a busted opponent refuses until the cooldown is up', refused.ok === false, refused.error);
  activeTables.delete(cold.id);

  // Standing up must hand the NPC its own life back, or a summoned opponent is
  // frozen where it sits for the next hour.
  npc._ai = { waitUntil: Date.now() + 3_600_000 };
  free.seats[seated.seatIdx] = { ...free.seats[seated.seatIdx], npcId: npc.id };
  await free.leaveTable(free.seats[seated.seatIdx].playerId);
  check('chess bot: leaving the board clears the seat', free.seatedCount() === 0);

  activeTables.delete(free.id);
  activeTables.delete(staked.id);

  // ── a summoned opponent knocks at a shut door and never lets themselves in ──
  // Any real door off the street into a building does: the table stands on its far side.
  {
    const { knockDoorBetween, KNOCK_EVERY_MS, KNOCK_TIMES } = await import('./table-base.js');
    const { getZone, doorOnLink } = await import('../../server/engine/world.js');
    const { on, off } = await import('../../server/engine/events.js');
    const door = [...world.doors.values()].find((d) => {
      const out = getZone(d.zone_id), inn = getZone(d.target_zone);
      return d.hp > 0 && out?.map_id === 'map_world' && inn?.map_id && inn.map_id !== 'map_world'
        && doorOnLink(d.zone_id, null, d.target_zone) === d;
    });
    if (!door) check('door knock: the world has a street door to test on', false, 'no street door loaded');
    else {
      const saved = { is_open: door.is_open, lock_state: door.lock_state };
      const outside = door.zone_id, inside = door.target_zone;
      const guest = { id: `npc_knock_regress_${process.pid}`, name: 'Regress Knocker', zone_id: outside, flags: { chess_strength: 'patzer' }, _ai: {} };
      door.is_open = 0; door.lock_state = null;
      check('door knock: a shut, unlocked door into the room is knocked at', knockDoorBetween(guest, outside, inside, inside) === door);
      check('door knock: somebody who lives in the building has a key and walks in',
        knockDoorBetween({ ...guest, home_zone: inside }, outside, inside, inside) === null);
      check("door knock: a shut door that isn't on the way in isn't knocked at",
        knockDoorBetween(guest, inside, outside, inside) === null);
      door.is_open = 1;
      check('door knock: an open door is walked through', knockDoorBetween(guest, outside, inside, inside) === null);
      door.is_open = 0;

      const knocks = [];
      const hear = (e) => { if (e.knockerId === guest.id) knocks.push(e); };
      on('door.knock', hear);
      const t = new ChessTable({ id: `chess_regress_${process.pid}_door`, zone_id: inside, name: 'Regress Board', game_type: 'chess', config: { minBet: 0 }, state: '{}', phase: 'WaitingForPlayers' });
      t._incomingBots = [{ npc: guest, path: [outside, inside], step: 1 }];   // as summonBot leaves them, at the door
      guest._ai.waitUntil = Date.now() + 3_600_000;
      const rewind = () => { const w = t._incomingBots[0]; if (w) w.knockAt = Date.now() - KNOCK_EVERY_MS - 1; };
      t.stepIncomingBots();
      check('door knock: they knock rather than open the door', knocks.length === 1 && guest.zone_id === outside && !door.is_open, `${knocks.length} knocks, in ${guest.zone_id}`);
      t.stepIncomingBots();
      check(`door knock: and don't knock again inside ${KNOCK_EVERY_MS / 1000}s`, knocks.length === 1, String(knocks.length));
      for (let i = 1; i < KNOCK_TIMES; i++) { rewind(); t.stepIncomingBots(); }
      check(`door knock: ${KNOCK_TIMES} knocks in all`, knocks.length === KNOCK_TIMES && t._incomingBots.length === 1, String(knocks.length));
      rewind(); t.stepIncomingBots();
      check('door knock: unanswered after the last, they give up and get their own life back',
        t._incomingBots.length === 0 && guest.zone_id === outside && guest._ai.waitUntil == null && knocks.length === KNOCK_TIMES);
      off('door.knock', hear);
      activeTables.delete(t.id);
      Object.assign(door, saved);
    }
  }

  // ── a table with a regular (chess-practice.js) ──────────────────────────────
  // Alone, the regular plays both sides in RAM; somebody who sits opposite gets a
  // game only if the regular knows them; the Room Stage reads the board off it.
  const ZONE = `zone_chess_practice_${process.pid}`;
  const reg = { id: `npc_chess_regular_${process.pid}`, name: 'Regress Regular', hp: 10, flags: { chess_strength: 'patzer', chess_lore: ['A line.'] } };
  world.npcs.set(reg.id, reg);
  world.zones.set(ZONE, { id: ZONE, name: 'Practice Room', npcs: new Set([reg.id]), players: new Set(), flags: {} });
  const prac = new ChessTable({ id: `chess_regress_${process.pid}_practice`, zone_id: ZONE, name: 'Practice Board',
    game_type: 'chess', config: { minBet: 0, practice: { npc: reg.id, tier: 'known' } }, state: '{}', phase: 'WaitingForPlayers' });
  check('practice: the opening position is the start board', practice._test.START_BOARD === 'rnbqkbnrpppppppp' + '.'.repeat(32) + 'PPPPPPPPRNBQKBNR', practice._test.START_BOARD);
  practice.practiceTick(prac);
  check('practice: alone at the board, the regular sets up a game of their own', !!prac._practice?.game && !prac.game);
  prac._practice.nextMove = 0;
  practice.practiceTick(prac);
  check('practice: the regular makes a move against themselves', prac._practice.game.history.length === 1, String(prac._practice.game.history.length));
  const bv = practice.boardOf(prac);
  check('practice: the Room Stage board is the practice game', bv.practice === true && bv.board !== practice._test.START_BOARD && bv.last?.length === 2, JSON.stringify(bv));
  check('practice: the practice game is never the real one, so nothing is staked or persisted', prac.phase === 'WaitingForPlayers');

  const stranger = { id: `chess_stranger_${process.pid}`, handle: 'Stranger', current_zone: ZONE, _relations: new Map() };
  world.players.set(stranger.id, stranger);
  prac.seats[0] = { playerId: stranger.id, handle: 'Stranger', isBot: false, seatIdx: 0, chips: 0, buyIn: 0 };
  practice.practiceTick(prac);
  await new Promise((r) => setTimeout(r, 0));
  check("practice: the regular won't play somebody they don't know", prac.seatedIndex(`chessbot:${reg.id}`) < 0 && !!prac._practice.game);
  prac.seats[0] = null;
  practice.practiceTick(prac);

  const friend = { id: `chess_friend_${process.pid}`, handle: 'Friend', current_zone: ZONE, _relations: new Map([[reg.id, { familiarity: 5, warmth: 10 }]]) };
  world.players.set(friend.id, friend);
  prac.seats[0] = { playerId: friend.id, handle: 'Friend', isBot: false, seatIdx: 0, chips: 0, buyIn: 0 };
  practice.practiceTick(prac);
  await new Promise((r) => setTimeout(r, 0));
  check('practice: the regular plays somebody they know, in the real seat', prac.seatedIndex(`chessbot:${reg.id}`) >= 0);
  check('practice: and their own game is swept off the board', !prac._practice.game);

  clearTimeout(prac._startTimer); prac._begin();
  const real = practice.boardOf(prac);
  check('practice: the Room Stage board says who plays which side', [real.white, real.black].includes(friend.id) && [real.white, real.black].includes(`chessbot:${reg.id}`), JSON.stringify(real));
  clearTimeout(prac._startTimer); clearTimeout(prac._botMoveTimer); prac._clearTurnTimer?.();

  // asked in conversation (CHESS_CHALLENGE): a stranger gets a game too, but only while the regular is home
  prac.seats = prac.seats.map(() => null); prac.game = null; prac.phase = 'WaitingForPlayers'; prac._practice = null;
  reg.zone_id = ZONE;
  check('challenge: the regular is home in the table\'s room',practice.regularHome(prac)?.id === reg.id);
  const asked = await practice.challengeRegular(prac, stranger);
  check('challenge: asked, they say yes', asked.ok && !!asked.line, JSON.stringify(asked));
  prac.seats[0] = { playerId: stranger.id, handle: 'Stranger', isBot: false, seatIdx: 0, chips: 0, buyIn: 0 };
  practice.practiceTick(prac);
  await new Promise((r) => setTimeout(r, 0));
  check('challenge: and play somebody they don\'t know', prac.seatedIndex(`chessbot:${reg.id}`) >= 0);
  clearTimeout(prac._startTimer); clearTimeout(prac._botMoveTimer); prac._clearTurnTimer?.();
  // beaten at his own board, he's angry, likes you less, and won't be asked again for a while
  clearTimeout(prac._startTimer); if (!prac.game || prac.game.isOver()) prac._begin();
  const warm0 = stranger._relations.get(reg.id)?.warmth || 0;
  prac.game.resign(`chessbot:${reg.id}`); prac._finish();
  clearTimeout(prac._startTimer); clearTimeout(prac._rematchTimer); clearTimeout(prac._botMoveTimer); prac._clearTurnTimer?.();
  check('beaten: he likes you less', (stranger._relations.get(reg.id)?.warmth || 0) < warm0, JSON.stringify(stranger._relations.get(reg.id)));
  // (across the board they've just played on he'll go again, the rematch checks below; it's once you've got up)
  prac.seats[0] = null;
  const again = await practice.challengeRegular(prac, stranger);
  check("beaten: and once you're up from the board he won't play you again yet", !again.ok && !!again.line, JSON.stringify(again));
  const was = reg.zone_id;
  reg.zone_id = 'zone_somewhere_else_entirely';
  check("challenge: away from home, they can't be asked", practice.regularHome(prac) === null);
  check('challenge: a yes holds until they sit down or it runs out', practice.promised({ _practice: { invited: new Map([['p', Date.now() + 1000]]) } }) && !practice.promised({ _practice: { invited: new Map([['p', Date.now() - 1]]) } }) && !practice.promised({}));
  reg.zone_id = was;

  // ── a yes brings them, wherever in their home they are ──
  // Each of these used to say yes and never come: their own routine won't walk somebody who is sitting down, paused,
  // about to turn in, or inside the start-up stagger.
  {
    const NEXT = `zone_chess_next_${process.pid}`;
    world.zones.set(NEXT, { id: NEXT, name: 'Next Room', npcs: new Set(), players: new Set(), flags: {} });
    prac.config.practice.home = [NEXT];
    const summoned = [], summon = prac.summonBot;
    prac.summonBot = async (n) => { summoned.push(n.id); return { ok: true }; };
    const place = (z) => { for (const id of [ZONE, NEXT]) world.zones.get(id).npcs.delete(reg.id); world.zones.get(z).npcs.add(reg.id); reg.zone_id = z; };
    const states = {
      'sitting down': () => { reg.posture = 'sitting'; reg.sittingOn = 'a sofa'; },
      'paused': () => { reg._ai.waitUntil = Date.now() + 3_600_000; },
      'about to turn in': () => { reg._ai.bedtimeAt = Date.now() + 60_000; },
      'held at start-up': () => { reg._bootHoldUntil = Date.now() + 240_000; },
    };
    for (const [what, set] of Object.entries(states)) {
      prac.seats = prac.seats.map(() => null); prac.game = null; prac._incomingBots = []; prac._practice = null; summoned.length = 0;
      place(NEXT); reg._ai = {}; reg.posture = 'standing'; reg.sittingOn = null; reg._bootHoldUntil = 0;
      set();
      const yes = await practice.challengeRegular(prac, stranger);
      const up = (reg.posture || 'standing') === 'standing' && !reg._ai.waitUntil && !reg._ai.bedtimeAt && !reg._bootHoldUntil;
      prac.seats[0] = { playerId: stranger.id, handle: 'Stranger', isBot: false, seatIdx: 0, chips: 0, buyIn: 0 };
      practice.practiceTick(prac);
      check(`fetch: ${what} in the next room, a yes gets them up and over`, yes.ok && up && summoned.length === 1, JSON.stringify({ yes, up, summoned }));
    }
    practice.practiceTick(prac, Date.now() + 1000);
    check('fetch: and they are sent for once, not every second', summoned.length === 1, String(summoned.length));
    summoned.length = 0; prac._practice = null;
    practice.practiceTick(prac);
    check('fetch: a stranger who only sat down brings nobody', !summoned.length);
    prac.seats[0] = { playerId: friend.id, handle: 'Friend', isBot: false, seatIdx: 0, chips: 0, buyIn: 0 };
    practice.practiceTick(prac);
    check('fetch: somebody they know does', summoned.length === 1);
    prac.seats = prac.seats.map(() => null); prac._practice = null; summoned.length = 0;
    reg._combatTargetId = 'x'; reg._ai = { waitUntil: Date.now() + 60_000 };
    await practice.challengeRegular(prac, friend);
    check("fetch: a fight isn't dropped for a game", reg._ai.waitUntil > Date.now() && !summoned.length);
    delete reg._combatTargetId;

    // ── asked in your own words (chess-talk.js) ──
    const read = (l, o) => readChess(parse(l, { names: ['Regress', 'Regular'] }).text, o);
    const reads = (want, lines, o) => { const bad = lines.filter((l) => read(l, o) !== want); check(`chess talk: ${lines.length} lines read as ${want}`, !bad.length, bad.map((l) => `"${l}" → ${read(l, o)}`).join(', ')); };
    reads('ask', ['Chess?', 'chess, Regular?', 'play me at chess', 'fancy a game?', 'Fancy a game of chess?', 'want to play chess', 'do you want to play', 'do you wanna play some chess', "let's play chess", 'rematch', 'play again?',
      'I bet I can beat you at chess', "you can't beat me", 'game of chest?', 'how about a game', "why don't we play chess", 'Not busy? Fancy a game', "I'd like to play chess", 'can you play chess with me', 'another game?', 'set up the pieces',
      'I challenge you', 'can you teach me chess', 'game?', "you're rubbish at chess, play me"]);
    reads('talk', ['do you play chess?', 'who taught you chess?', 'I like chess', 'nice chess set', 'are you good at chess', 'chess is boring', 'thanks for the game of chess', 'not now, chess later', 'who beat you at chess']);
    reads(null, ['I hate chess', "I don't want to play chess", "I don't fancy a game", 'fancy a game of poker?', 'want to play cards', 'did you see the game last night', 'who won the game', 'play that song again', 'I could take you', 'let us play a trick on him', 'hello', 'yes']);
    reads('ask', ['yes', 'yeah', 'sure', "you're on", 'go on then', 'why not', 'I would love to'], { offered: true });
    reads(null, ['no', 'no thanks', 'not now', 'maybe later', "I don't play"], { offered: true });

    place(NEXT); reg._ai = {}; prac._practice = null; talkTest.offers.clear();
    const tell = (p, l) => chessTalk(prac, reg, p, parse(l, { names: ['Regress', 'Regular'] }));
    const offer = tell(stranger, 'do you play chess?');
    check('chess talk: talk of chess gets an offer, not a game', offer?.key === 'chess:offer' && !practice.promised(prac), JSON.stringify(offer));
    const taken = tell(stranger, 'yeah, sure');
    check('chess talk: and a yes to it is a challenge', taken?.key === 'chess:yes' && taken.ended && practice.promised(prac), JSON.stringify(taken));
    check('chess talk: a yes to nothing is only a yes', tell(friend, 'yes') === null);
    prac._practice.sore = new Map([[friend.id, Date.now() + 60_000]]);
    check("chess talk: still sore, it's a no with a line", tell(friend, 'rematch')?.key === 'chess:no');
    reg.zone_id = 'zone_somewhere_else_entirely';
    check('chess talk: away from the board, they say so', tell(stranger, 'fancy a game of chess?')?.key === 'chess:out' && tell(stranger, 'I like chess') === null);
    place(ZONE); prac.summonBot = summon; prac.config.practice.home = undefined; reg._ai = undefined;
    prac.seats = prac.seats.map(() => null); prac._practice = null; talkTest.offers.clear(); world.zones.delete(NEXT);
  }

  // ── what the room is sent, the furniture's config, Stockfish and its fallback ──
  const playFrom = (fen, ...mvs) => { const g = new ChessGame({ startFen: fen }); g.startGame([{ seatIdx: 0, playerId: 'w', handle: 'W' }, { seatIdx: 1, playerId: 'b', handle: 'B' }]); for (const m of mvs) { const r = g.handleMove(g.getCurrentActor().playerId, m); if (!r.ok) throw new Error(`${m}: ${r.error}`); } return g; };
  const castle = playFrom('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1').legalMap();
  check('board: castling is among the king\'s squares', castle.e1?.includes('g1') && castle.e1?.includes('c1'), JSON.stringify(castle.e1));
  const ep = playFrom('4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1', 'd7d5');
  check('board: a pawn may take in passing', ep.legalMap().e5?.includes('d6'), JSON.stringify(ep.legalMap().e5));
  ep.handleMove('w', 'e5d6');
  check('board: and the pawn it passed is counted as taken', ep.taken().w.join('') === 'p', JSON.stringify(ep.taken()));
  const pr = playFrom('1r2k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  check('board: a promotion square is listed once', pr.legalMap().a7?.join() === [...new Set(pr.legalMap().a7)].join() && pr.legalMap().a7?.includes('b8'), JSON.stringify(pr.legalMap().a7));
  pr.handleMove('w', 'a7b8q');
  check("board: a promoted pawn isn't counted as taken, the rook is", pr.taken().w.join('') === 'r' && !pr.taken().b.length, JSON.stringify(pr.taken()));
  check('board: the move log gives an engine its promotions', pr.uciMoves().join() === 'a7b8q', pr.uciMoves().join());

  const { query } = await import('../../server/models/db.js');
  const { rows: authored } = await query("SELECT flags FROM furniture WHERE flags ? 'game_config' AND flags ? 'game_table_id' AND NOT (flags ? 'seat_idx')");
  check("tables: a board's rules come from its furniture", authored.length > 0 && authored.every((f) => {
    const t = activeTables.get(f.flags.game_table_id);
    return t && Object.keys(f.flags.game_config).every((k) => t.config[k] !== undefined);
  }), JSON.stringify(authored.map((f) => f.flags.game_table_id)));

  const { chooseBotMove } = await import('./bot-chess.js');
  const sf = await import('./stockfish.js');
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', fish = { persona: { engine: 'stockfish', elo: 1600, depth: 1, blunder: 0 } };
  const legalIn = (g, m) => !!m && g.legalMap()[m.slice(0, 2)]?.includes(m.slice(2, 4));
  if (sf.stockfishInstalled()) {
    const g = playFrom(START, 'e2e4'), m = await sf.bestMove({ fen: g.startFen, moves: g.uciMoves(), elo: 1600, nodes: 2000 });
    check('stockfish: answers with a legal move', legalIn(g, m), String(m));
    const over = playFrom(START), asked = chooseBotMove(over, fish);
    over.resign('w');
    check('stockfish: an answer for a game that ended is dropped', (await asked) === null);
    if (sf._test.pid()) process.kill(sf._test.pid());
    sf._test.stop();
  }
  const { bookMove, slipChance } = await import('./bot-chess.js');
  check('stockfish: only an Elo under its floor slips', slipChance(1600) === 0 && slipChance(1320) === 0 && slipChance(1200) > 0 && slipChance(1000) > slipChance(1200));
  const { rows: booked } = await query("SELECT id, flags->'chess_persona'->>'book' AS book FROM npcs WHERE flags->'chess_persona' ? 'book'");
  check('chess book: every persona that names one has it', booked.every((n) => legalIn(playFrom(START), bookMove(playFrom(START), n.book))), JSON.stringify(booked));
  check('chess book: past the end of it, or with no such book, it has nothing', bookMove(playFrom('8/8/8/4k3/8/4K3/8/7R w - - 0 1'), 'john_akerson') === null && bookMove(playFrom(START), '../x') === null);
  const g2 = playFrom(START), m2 = await chooseBotMove(g2, fish);
  check('stockfish: there or not, the opponent moves', legalIn(g2, m2), String(m2));
  sf._test.stop(); sf._test.retryNow();

  // what the regular has to say about a move (chess-practice.js talkOf), the loudest thing first
  {
    const keys = (fen, mv, myColor, mine, seen = {}) => {
      const g = playFrom(fen), before = g.position, r = g.handleMove(g.getCurrentActor().playerId, mv);
      if (!r.ok) throw new Error(`${mv}: ${r.error}`);
      return practice.talkOf({ move: r.move, before, after: g.position, mine, myColor, history: g.history, seen }).out.map((o) => o.key);
    };
    const open = keys(START, 'e2e4', 'b', false), q = keys('3qk3/8/8/8/8/8/8/3QK3 w - - 0 1', 'd1d8', 'w', true), c = keys('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1', 'e1g1', 'b', false);
    check('talk: your opening is remarked on', open.includes('openKing'), open.join());
    check('talk: taking your queen comes before anything else', q[0] === 'tookQueen' && q.includes('giveCheck'), q.join());
    check('talk: so is castling', c.includes('youCastle'), c.join());
  }

  // ── a table with no regular: any two players who sit down ──
  // Both chairs share a name, as a café's do. Sat in by the typed verb, seen through the hooks the room reads.
  {
    const HALL = `zone_chess_pair_${process.pid}`, TID = `chess_regress_${process.pid}_pair`, id = (k) => `furn_${TID}_${k}`;
    const { commands: verbs } = await import('../interactions/index.js');
    const { gatherHookSync } = await import('../../server/engine/plugins.js'), { setPosture } = await import('../../server/engine/posture.js');
    const { getBroadcast, setBroadcast } = await import('../../server/engine/messaging.js'), { chessBotId } = await import('./bot-chess.js');
    world.zones.set(HALL, { id: HALL, name: 'Pair Room', npcs: new Set(), players: new Set(), flags: {} });
    const row = (k, name, flags) => cacheTransientFurniture({ id: id(k), zone_id: HALL, name, object_type: 'furniture', flags: { game_table_id: TID, ...flags } });
    row('top', 'Board', { look: { arche: 'table', form: 'games' }, spot: { at: [2, 2], turn: 0 } });
    row('a', 'Twin Chair', { interactions: ['sit'], seat_idx: 0, spot: { at: [2, 1.1], turn: 180 } });
    row('b', 'Twin Chair', { interactions: ['sit'], seat_idx: 1, spot: { at: [2, 2.9], turn: 0 } });
    const pair = new ChessTable({ id: TID, zone_id: HALL, name: 'Pair Board', game_type: 'chess', config: { minBet: 0 }, state: '{}', phase: 'WaitingForPlayers' });
    const [ann, bo, cy] = ['Ann', 'Bo', 'Cy'].map((h) => ({ id: `chess_${h.toLowerCase()}_${process.pid}`, handle: h, current_zone: HALL, posture: 'standing', credits: 0 }));
    for (const q of [ann, bo, cy]) { world.players.set(q.id, q); world.zones.get(HALL).players.add(q.id); }
    const sit = (q, what) => verbs.sit(what.split(' '), `sit ${what}`, q, () => {});
    const board = () => gatherHookSync('room.boards', HALL).map((x) => x?.[id('top')]).find(Boolean);
    const chairOf = (q) => gatherHookSync('room.tablePeople', HALL).flat().find((x) => x?.id === q.id)?.on || null;
    const still = () => { clearTimeout(pair._startTimer); clearTimeout(pair._rematchTimer); pair._clearTurnTimer?.(); };
    const settled = () => new Promise((r) => setTimeout(r, 20));

    await sit(ann, 'twin chair');
    check('pair: the first to sit waits, and the board says for whom', pair.seatedIndex(ann.id) === 0 && board()?.waiting?.join() === ann.id && !board().ready, JSON.stringify(board()));
    await sit(bo, 'twin chair');
    check('pair: the same name typed again is the other chair', pair.seatedIndex(bo.id) === 1, JSON.stringify(pair.seats.map((q) => q?.handle)));
    check('pair: two sat down is a game about to start, for nothing', pair.phase === 'Ready' && board().ready === true && pair.stake === 0);
    check('pair: each is drawn in their own chair', chairOf(ann) === id('a') && chairOf(bo) === id('b'), `${chairOf(ann)} ${chairOf(bo)}`);
    const full = await sit(cy, 'twin chair');
    check('pair: a third is told it is taken', pair.seatedIndex(cy.id) < 0 && /taken/.test(full?.message || ''), JSON.stringify(full));

    // up before it starts: the chair is anybody's
    setPosture(bo, 'standing'); await settled();
    check('pair: up before the game, the chair is free', pair.seatedIndex(bo.id) < 0 && pair.phase === 'WaitingForPlayers', `${pair.phase}`);
    await sit(cy, id('b'));
    check('pair: and a chair named by its id is that chair', pair.seatedIndex(cy.id) === 1);

    still(); pair._begin();
    let v = board();
    const sideOf = (q) => (v.white === q.id ? 'w' : v.black === q.id ? 'b' : null), atFront = () => (v.white === ann.id) === !v.turned;
    check('pair: the two of them have the two sides', [sideOf(ann), sideOf(cy)].sort().join() === 'b,w', JSON.stringify([v.white, v.black]));
    check('pair: the set faces whichever chair White is in', atFront(), JSON.stringify([v.white, v.turned]));
    const [W, B] = sideOf(ann) === 'w' ? [ann, cy] : [cy, ann];
    check("pair: Black can't move first", !pair.processMove(B.id, 'e7e5').ok);
    check('pair: White moves, and the room is told whose hand it was', pair.processMove(W.id, 'e2e4').ok && board().mover === W.id && board().turn === 'b', JSON.stringify(board().mover));
    check('pair: then Black', pair.processMove(B.id, 'e7e5').ok && board().mover === B.id && board().turn === 'w');

    // up in the middle of one: still your seat and your clock, and sitting back down carries on
    setPosture(cy, 'standing'); await settled();
    check('pair: up in a game, the seat is held', pair.seatedIndex(cy.id) === 1 && pair.phase === 'InProgress' && chairOf(cy) === null);
    await sit(cy, 'twin chair');
    check('pair: and sat back down, it is your own chair', pair.seatedIndex(cy.id) === 1 && chairOf(cy) === id('b') && !pair.seats[1].away, String(chairOf(cy)));

    // over: the board stays as it ended until they've both asked for another
    const can = () => board()?.again;
    check('rematch: not in the middle of a game', /isn't over/.test(pair.askRematch(W.id).error || ''));
    let was = v.white;
    pair.resign(B.id);
    check('rematch: offered to both when somebody wins', can()?.can === true && !can().asked.length && board().over, JSON.stringify(can()));
    check('rematch: one asking is a question, the board still up', pair.askRematch(B.id).on === false && can().asked.join() === B.id && board().over, JSON.stringify(can()));
    check('rematch: asked twice, it is up to the other', !pair.askRematch(B.id).ok);
    check('rematch: the other saying yes sets the men out', pair.askRematch(W.id).on === true && pair.phase === 'Ready' && !pair.game && board().ready === true, pair.phase);
    still(); pair._begin(); v = board();
    check('rematch: the colours swap and the set turns round with them', v.white !== was && atFront(), JSON.stringify([was, v.white, v.turned]));
    was = v.white;
    pair.offerDraw(W.id); pair.respondDraw(B.id, true);
    check('rematch: after a draw as well', can()?.can === true && board().result.winner === null);
    // the winner leaves with the loser still asking: nobody to play, and the board is set out for the next
    pair.askRematch(ann.id);
    setPosture(cy, 'standing'); await settled();
    check('rematch: the other one gone, it is off', pair.seatedIndex(cy.id) < 0 && can()?.can === false && !can().asked.length && !pair.askRematch(ann.id).ok, JSON.stringify(can()));
    await sit(bo, 'twin chair');
    check('rematch: and somebody new sitting down is a new game', pair.phase === 'Ready' && !pair.game && board().waiting?.length === 2, pair.phase);
    still(); pair._begin();
    await pair.leaveTable(bo.id);
    check('rematch: nobody is offered one with somebody who walked out', pair.phase === 'GameComplete' && can()?.can === false, JSON.stringify(can()));
    still();

    // a stake is put up again, so it has to be there
    {
      const T2 = `${TID}_paid`, paid = new ChessTable({ id: T2, zone_id: HALL, name: 'Paid Board', game_type: 'chess', config: { minBet: 50 }, state: '{}', phase: 'WaitingForPlayers' });
      paid.seats = [ann, bo].map((q, i) => ({ playerId: q.id, handle: q.handle, chips: 0, buyIn: 0, seatIdx: i }));
      paid._begin(); paid.resign(bo.id);
      ann.credits = 50; bo.credits = 10;
      check('rematch: a stake you cannot cover is no rematch', /haven't got it/.test(paid.askRematch(bo.id).error || '') && paid.askRematch(ann.id).ok && paid.rematchState().stake === 50);
      clearTimeout(paid._startTimer); paid._clearTurnTimer(); activeTables.delete(T2);
    }

    // a table's regular says yes, win or lose, and has something to say about it
    {
      const T3 = `${TID}_reg`, npcId = `npc_chess_again_${process.pid}`, said = [];
      const npc = { id: npcId, name: 'Again Regular', zone_id: HALL, flags: { chess_lines: { againLost: ['LOST AGAIN'], againWon: ['WON AGAIN'], lost: ['LOST'], won: ['WON'] } } };
      world.npcs.set(npcId, npc);
      const home = new ChessTable({ id: T3, zone_id: HALL, name: 'Home Board', game_type: 'chess', config: { minBet: 0, practice: { npc: npcId } }, state: '{}', phase: 'WaitingForPlayers' });
      const prev = getBroadcast(); setBroadcast((z, m, ex, to) => { if (m?.message) said.push(String(m.message)); });
      const botId = chessBotId(npcId), waits = () => new Promise((r) => setTimeout(r, 1650)), quiet = () => { clearTimeout(home._startTimer); clearTimeout(home._botMoveTimer); home._clearTurnTimer(); };
      try {
        home.seats = [{ playerId: ann.id, handle: 'Ann', chips: 0, buyIn: 0, seatIdx: 0 }, { playerId: botId, npcId, handle: npc.name, isBot: true, chips: 0, buyIn: 0, seatIdx: 1, persona: {} }];
        home._begin(); quiet(); home.resign(botId);
        const first = home.askRematch(ann.id); await waits();
        check('rematch: beaten, the regular plays again', first.ok && home.phase === 'Ready' && !home.game && said.some((m) => /LOST AGAIN/.test(m)), `${home.phase} ${said.join(' | ')}`);
        quiet(); home._begin(); quiet(); said.length = 0; home.resign(ann.id);
        home.askRematch(ann.id); await waits();
        check('rematch: and having beaten you', home.phase === 'Ready' && said.some((m) => /WON AGAIN/.test(m)), `${home.phase} ${said.join(' | ')}`);
        quiet(); home._begin(); quiet(); home.resign(botId);
        const spoken = practice.askRegular(home, ann);
        await spoken.seat?.(); await waits();
        check('rematch: asked for out loud across the board, the same', spoken.ok && spoken.line === 'LOST AGAIN' && home.phase === 'Ready', `${spoken.line} ${home.phase}`);
      } finally { quiet(); setBroadcast(prev); activeTables.delete(T3); world.npcs.delete(npcId); }
    }
    activeTables.delete(TID);
    for (const q of [ann, bo, cy]) world.players.delete(q.id);
    for (const k of ['top', 'a', 'b']) dropTransientFurniture(id(k));
    world.zones.delete(HALL);
  }

  activeTables.delete(prac.id);
  world.players.delete(stranger.id); world.players.delete(friend.id);
  world.npcs.delete(reg.id); world.zones.delete(ZONE);
}
