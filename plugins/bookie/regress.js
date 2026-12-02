// Bookie regression suite: the pricing maths and the guards. The take-and-settle
// path needs a live airing and a bookie in the room; that's manual QA.
import { _test } from './index.js';
import { insertFurniture, deleteFurniture } from '../../server/engine/world.js';

export default async function regress({ run, check }) {
  const even = _test.homeWinProb({ wins: 5, losses: 5 }, { wins: 5, losses: 5 });
  check('even clubs: home side is the small favourite', even > 0.5 && even < 0.6, even);
  const strong = _test.homeWinProb({ wins: 1, losses: 9 }, { wins: 9, losses: 1 });
  check('a 9-1 home side is a big favourite', strong > 0.75 && strong <= 0.9, strong);
  check('no record is priced as .500', _test.strength(null) === 0.5);

  const line = _test.lineFor('Rustpile Rats', 'Coldwater Kingfishers', [
    { team: 'Rustpile Rats', wins: 2, losses: 8 }, { team: 'Coldwater Kingfishers', wins: 8, losses: 2 }]);
  check('the underdog pays more', line.away > line.home, JSON.stringify(line));
  check('the house keeps a margin', 1 / line.away + 1 / line.home > 1.0, JSON.stringify(line));
  check('prices never drop below 1.05', _test.priceOf(0.99) >= 1.05);

  const p1 = _test.parsePunt(['50', 'rats']);
  check('parsePunt amount first', p1?.amount === 50 && p1.team === 'rats', JSON.stringify(p1));
  const p2 = _test.parsePunt(['rustpile', 'rats', '20']);
  check('parsePunt amount last', p2?.amount === 20 && p2.team === 'rustpile rats', JSON.stringify(p2));
  check('parsePunt needs a team', _test.parsePunt(['50']) === null);

  const g = { away: 'Rustpile Rats', home: 'Coldwater Kingfishers' };
  check('pickTeam by word', _test.pickTeam('kingfishers', g) === 'Coldwater Kingfishers');
  check('pickTeam rejects a stranger', _test.pickTeam('wolves', g) === null);

  const r1 = await run('punt 50 rats');
  check('punt with no bookie in the room errors', r1?.type === 'error', r1?.message);
  const r2 = await run('odds');
  check('odds with no bookie in the room errors', r2?.type === 'error', r2?.message);
  const r3 = await run('slips');
  check('slips answers anywhere', r3?.type === 'output', r3?.message);

  // The board in the room (room.boards): a window flagged book_window carries it; with no bookie in, it's empty.
  const Z = 'zone_bookie_regress', WIN = 'furn_bookie_regress_window';
  try {
    check('a room with no window has no board', _test.roomBoards(Z) === undefined);
    await insertFurniture({ id: WIN, name: 'test book window', description: 'a test window', object_type: 'furniture', zone_id: Z,
      flags: JSON.stringify({ book_window: true }) }, 'ON CONFLICT (id) DO UPDATE SET flags=EXCLUDED.flags, zone_id=EXCLUDED.zone_id');
    const b = _test.roomBoards(Z)?.[WIN]?.book;
    check('a window with no bookie in shows an empty board', b && b.by === null && Array.isArray(b.games) && b.games.length === 0, JSON.stringify(b));
    // a game on the air, priced, its book open for another minute, then shut
    const now = Date.now(), cid = 'regress_channel';
    _test.games.set(cid, { gameId: 'g1', sport: 'hockey', away: 'Rustpile Rats', home: 'Coldwater Kingfishers', endsAtMs: now + 600000,
      openUntil: now + 60000, line: { away: 2.4, home: 1.55, awayRow: { wins: 2, losses: 8 }, homeRow: { wins: 8, losses: 2 } } });
    const row = _test.boardOf(now).find((g) => g.away === 'Rustpile Rats');
    check('the board carries both prices and the records', row?.awayOdds === 2.4 && row.homeOdds === 1.55 && row.awayRec === '2-8', JSON.stringify(row));
    check('an open book says so', row?.open === true, JSON.stringify(row));
    check('a book past its four minutes is shut', _test.boardOf(now + 120000).find((g) => g.away === 'Rustpile Rats')?.open === false);
    _test.games.get(cid).line = null;
    check('a game still being priced is on the board, shut', _test.boardOf(now).find((g) => g.away === 'Rustpile Rats')?.open === false);
    _test.games.delete(cid);
  } finally {
    await deleteFurniture(WIN).catch(() => {});
  }
}
