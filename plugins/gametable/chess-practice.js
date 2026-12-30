// A chess table with a regular: somebody who sits at it on their own and plays both sides.
//
// A table's config names its regular (`practice.npc`). While nobody is seated and the regular is
// in the room, awake and off shift, they take their chair (`practice.chair`, a furniture id) and
// play a game against themselves, one move every so often, and now and then say a line from their
// own `flags.chess_lore`. The practice game is RAM only: it's a ChessGame the table holds beside
// its real one, never persisted and never staked.
//
// Sitting down opposite them is asking for a game. If they know you well enough (`practice.tier`,
// a relations tier, `known` when unset) they sweep the board and play you for real through the
// ordinary seat (seatBot), at whatever the table's minimum bet is. If they don't, they say so and
// carry on with their own game.
//
// The board the Room Stage draws is `boardOf(table)`: the real game when there is one, else the
// practice game, else the opening position. A change is announced as `room.boardChanged`.
//
// ⚠ Nothing here is Coldwater. The regular, their chair, the gate and every word they say are in
// content (the game_tables config and the NPC's flags).

import { world, getZoneNpcs, getZonePlayers, getLivePlayer, getZoneFurniture } from '../../server/engine/world.js';
import { sendToZone } from '../../server/engine/messaging.js';
import { emit, on } from '../../server/engine/events.js';
import { setNpcMood } from '../../server/engine/npc-mood.js';
import { setPosture, getPosture } from '../../server/engine/posture.js';
import { isNpcAsleep, isVendorWorkTime } from '../../server/engine/ai-behaviour.js';
import { isNpcScheduledNow } from '../../server/engine/broadcast-bridge.js';
import { gatherHookSync } from '../../server/engine/plugins.js';
import { getEnvironmentState } from '../../server/engine/environment.js';
import { getRelation, relationAtLeast, adjustRelation } from '../../server/engine/relations.js';
import { isToilet, isShower } from '../bodily/index.js';
import { ChessGame, START_FEN, PIECE_NAMES, parseFen, typeOf, colorOf, toAlgebraic, inCheck, isAttacked, onBoard } from './games/chess.js';
import { decideBotMove, chessBotId, isChessBotId, quickEval } from './bot-chess.js';
import { facing } from '../../client/shared/room-layout.js';

const MOVE_MS = [9_000, 22_000];     // how long the regular looks at the board between moves
const NEXT_GAME_MS = 45_000;         // the finished position stays up this long
const LORE_MS = [100_000, 190_000];  // between lines, while somebody's in the room to hear them
const MAX_PLIES = 160;               // a practice game that hasn't ended by then is set up again
const PRACTICE_PERSONA = { depth: 2, blunder: 0.08 };

const INVITED_MS = 10 * 60_000;       // how long a yes stands: they're home and at the board until then
const FETCH_MS = 5_000;              // between tries at getting them to the board

const rand = ([a, b]) => a + Math.floor(Math.random() * (b - a));

export function practiceOf(table) {
  const p = table.config?.practice;
  return p && typeof p.npc === 'string' ? p : null;
}

// Up, awake and off shift, whether the shift is a shop's hours or a show's (its call time included).
const freeToPlay = (npc) => !!npc && !(npc.hp != null && npc.hp <= 0) && !isNpcAsleep(npc) && !isNpcScheduledNow(npc.id)
  && !(npc.vendor_schedule && Object.keys(npc.vendor_schedule).length && isVendorWorkTime(npc, getEnvironmentState()).working);

// The regular, if they're here and able to play. A game already on is finished first, shift or no shift: its
// clock ends it if the other side has gone.
export function regularHere(table) {
  const p = practiceOf(table);
  if (!p) return null;
  const npc = getZoneNpcs(table.zoneId).find((n) => n.id === p.npc);
  if (npc && table.game && !table.game.isOver() && table.seatedIndex(chessBotId(npc.id)) >= 0 && !(npc.hp != null && npc.hp <= 0)) return npc;
  return freeToPlay(npc) ? npc : null;
}

// Does the regular have somewhere else to be? `npc.homeroom` names the room of their home they'd be in now
// (plugins/freetime), `{ zone: null }` when they'd be out of it. Nobody answering leaves them at the board.
function wantedElsewhere(table, npc) {
  const r = gatherHookSync('npc.homeroom', { npc })[0];
  return !!r && r.zone !== table.zoneId;
}

// Somebody they've said yes to hasn't sat down yet.
export const promised = (table, now = Date.now()) => [...(table._practice?.invited?.values() || [])].some((t) => t > now);

const chairName = (table) => {
  const id = practiceOf(table)?.chair;
  return (id && getZoneFurniture(table.zoneId).find((x) => x.id === id)?.name) || null;
};

// Whether the regular is at home and able to play: alive, awake, off shift, and in the table's room or one of
// their home's (`practice.home`, zone ids; their own home_zone always counts). Being home is what a challenge
// needs; they walk to the board from wherever in it they are.
export function regularHome(table) {
  const p = practiceOf(table);
  const npc = p && world.npcs.get(p.npc);
  if (!freeToPlay(npc)) return null;
  const home = new Set([table.zoneId, npc.home_zone, ...(Array.isArray(p.home) ? p.home : [])].filter(Boolean));
  return home.has(npc.zone_id) ? npc : null;
}

// The table whose regular this NPC is, if any.
export function tableOfRegular(tables, npcId) {
  for (const t of tables) if (practiceOf(t)?.npc === npcId) return t;
  return null;
}

// ── getting them to the board ─────────────────────────────────────────────────────────────────
//
// A yes used to rest on their own routine walking them over, and that doesn't move somebody who is sitting down,
// paused, about to turn in, or inside the start-up stagger (up to 4 minutes after a boot, gameLoop.js). They said
// yes and never came. So a game gets them up, and once you're in the chair the table walks them over itself.

// Up from whatever they're doing at home. False while it isn't theirs to leave: a fight, a panic, a drug, a hold, or
// a trip to the bathroom, which they finish first (ambient-life holds them there with `waitUntil`).
function getUp(npc) {
  const ai = npc._ai;
  if (!ai || ai.alarm || ai.dosedOut || npc._combatTargetId || npc._heldBy) return false;
  if (ai.waitUntil > Date.now() && getZoneFurniture(npc.zone_id).some((f) => isToilet(f) || isShower(f))) return false;
  if (getPosture(npc) !== 'standing') setPosture(npc, 'standing');
  ai.waitUntil = null;
  ai.bedtimeAt = null;
  npc._bootHoldUntil = 0;
  return true;
}

// Would they play whoever's in this seat? Asked and said yes, or known well enough to sit down uninvited.
function willPlay(table, P, npc, playerId, now) {
  if ((P.sore?.get(playerId) || 0) > now) return false;
  const pl = getLivePlayer(playerId);
  return !!pl && ((P.invited?.get(playerId) || 0) > now || relationAtLeast(getRelation(pl, npc.id), practiceOf(table).tier || 'known'));
}

// Somebody they'd play is in the chair and they're in another room of their home: over they come, a room a second
// (summonBot), whatever their own routine is up to.
function fetchRegular(table, now = Date.now()) {
  const P = table._practice, npc = regularHome(table);
  if (!P || !npc || npc.zone_id === table.zoneId || table.game || table.openSeats() === 0 || now < (P.nextFetch || 0)) return;
  if (table.seatedIndex(chessBotId(npc.id)) >= 0 || table._incomingBots.some((w) => w.npc.id === npc.id)) return;
  if (!table.seats.some((s) => s && !s.isBot && willPlay(table, P, npc, s.playerId, now))) return;
  P.nextFetch = now + FETCH_MS;
  if (!getUp(npc)) return;
  P.fetched = true;
  table.summonBot(npc)
    .then((r) => { if (!r.ok) console.warn(`[gametable] ${npc.id} can't get to ${table.id}: ${r.error}`); })
    .catch((e) => console.error('[gametable] fetch regular:', e.message));
}

// Somebody asked the regular for a game, in the dialogue tree (CHESS_CHALLENGE in index.js) or in their own words
// (chess-talk.js). An asked game skips the "do I know you" gate. Sync: returns { ok, line, seat }, `line` being what
// they say back and `seat` the rest of it (you into the chair, them on their way), to be called and awaited.
export function askRegular(table, player) {
  const p = practiceOf(table);
  const npc = regularHome(table);
  if (!npc) return { ok: false, line: null };
  // asked across the board they've just played on: that's the rematch
  if (table.seatedIndex(chessBotId(npc.id)) >= 0 && table.canRematch(player.id)) {
    return { ok: true, line: againLine(npc, table.game.result, table.game.seats), seat: async () => { table.askRematch(player.id, { told: true }); } };
  }
  if (table.game && !table.game.isOver()) return { ok: false, line: line(npc, 'busy', "There's a game on. Wait your turn.") };
  // just beaten by you: not again, not yet
  if ((table._practice?.sore?.get(player.id) || 0) > Date.now()) return { ok: false, line: line(npc, 'sore', "No. I don't want to play you right now.") };
  const P = table._practice ||= { game: null, nextMove: 0, nextLore: Date.now() + rand(LORE_MS), refused: new Set(), sitting: false };
  (P.invited ||= new Map()).set(player.id, Date.now() + INVITED_MS);
  P.refused.delete(player.id);
  const away = player.current_zone !== table.zoneId;
  // not in the room with the board: they get up for it now, and `npc.homeroom` (index.js) sends them there
  if (npc.zone_id !== table.zoneId) getUp(npc);
  const seat = async () => {
    // in the room: sat down in the chair opposite theirs at once
    if (player.current_zone === table.zoneId && table.seatedIndex(player.id) < 0) {
      const chair = getZoneFurniture(table.zoneId).find((f) => f.flags?.game_table_id === table.id && f.flags?.seat_idx != null && f.id !== p.chair);
      if (chair) {
        const r = await table.joinTable(player, Number(chair.flags.seat_idx));
        if (r?.ok) setPosture(player, 'sitting', { sittingOn: chair.name });
      }
    }
    P.nextFetch = 0;
    fetchRegular(table);
  };
  return { ok: true, seat, line: line(npc, away ? 'challengedAway' : 'challenged', away ? "Board's in the other room. Go and sit down." : "Sit down, then. You can have white.") };
}

export async function challengeRegular(table, player) {
  const { ok, line: said, seat } = askRegular(table, player);
  await seat?.();
  return { ok, line: said };
}

// ── the board for the Room Stage ──────────────────────────────────────────────────────────────

// 64 characters, rank 8 to rank 1 and a to h along each: a piece letter (White upper case) or '.'.
export function boardString(pos) {
  let s = '';
  for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
    const p = pos.board[r * 16 + f];
    if (!p) { s += '.'; continue; }
    const t = typeOf(p);
    s += colorOf(p) === 'w' ? t.toUpperCase() : t;
  }
  return s;
}

const START_BOARD = boardString(parseFen(START_FEN));

// The table's chairs: { [seat index]: furniture id }. The client names the chair you sit in by its id (oneworld-card.js
// sitCmd), since two chairs at a table can share a name, and by name everybody was sent to the first.
const chairRows = (table) => getZoneFurniture(table.zoneId).filter((f) => f.flags?.game_table_id === table.id && f.flags?.seat_idx != null);
export const chairsOf = (table) => Object.fromEntries(chairRows(table).map((f) => [f.flags.seat_idx, f.id]));

// Whether seat `i`'s chair is on the far side of the table from its front, where White sits on a set that isn't turned.
// Null when either has no spot of its own on the floor.
function seatAtBack(table, i) {
  const top = getZoneFurniture(table.zoneId).find((f) => f.flags?.game_table_id === table.id && f.flags?.seat_idx == null)?.flags?.spot;
  const chair = chairRows(table).find((f) => Number(f.flags.seat_idx) === Number(i))?.flags?.spot;
  if (!Array.isArray(top?.at) || !Array.isArray(chair?.at)) return null;
  const [fu, fv] = facing(top.turn || 0);
  return (chair.at[0] - top.at[0]) * fu + (chair.at[1] - top.at[1]) * fv < 0;
}

export function boardOf(table) {
  const g = table.game || table._practice?.game || null, chairs = chairsOf(table);
  // `waiting`: who's sat at a table with no regular and no game yet, and `ready` once the second is down (the strip says so)
  const sat = practiceOf(table) ? [] : table.seats.filter((s) => s && !s.isBot).map((s) => s.playerId);
  if (!g) return { board: START_BOARD, turn: 'w', last: null, practice: false, chairs, ...(sat.length ? { waiting: sat, ready: table.phase === 'Ready' } : {}) };
  const last = g.lastMove();
  const real = !!table.game, me = practiceOf(table)?.npc || null;
  // the person behind a seat the server runs, or null: whose hand moves that man
  const npcOf = (c) => { if (!real) return me; const id = g.seats.find((s) => s.color === c)?.playerId; return isChessBotId(id) ? id.slice('chessbot:'.length) : null; };
  const until = real ? table._turnTimer?.until : null, res = g.result;
  const name = (c) => g.seats.find((s) => s.color === c)?.handle || '';
  // the set faces whoever's White, so it's turned round when White has the chair at the table's back; settled once a
  // game, or it'd spin when somebody gets up. A table whose chairs have no spots goes by its regular's, the far one
  if (real && g.turned == null) g.turned = seatAtBack(table, g.seats.find((s) => s.color === 'w')?.seatIdx);
  if (real && g.turned == null) {
    const w = g.seats.find((s) => s.color === 'w')?.playerId, far = practiceOf(table);
    const chair = far?.chair && getZoneFurniture(table.zoneId).find((f) => f.id === far.chair)?.name;
    g.turned = !!far && (w === chessBotId(far.npc) || (!!chair && getLivePlayer(w)?.sittingOn === chair));
  }
  // who plays which side, so the Room Stage lets its player pick up their own men (gl/room-chess-play.js)
  const side = (c) => (table.game ? g.seats.find((s) => s.color === c)?.playerId ?? null : null);
  return {
    board: boardString(g.position), turn: g.turn, white: side('w'), black: side('b'), over: g.isOver(),
    last: last && last.from != null ? [toAlgebraic(last.from), toAlgebraic(last.to)] : null,
    practice: !real, turned: real && g.turned,
    // who made the last move, so everybody else sees their hand make it (an NPC's id, or a player's)
    mover: last ? npcOf(last.color) || side(last.color) : null, chairs,
    npcs: [...new Set([npcOf('w'), npcOf('b')].filter(Boolean))],
    taken: (({ w, b }) => ({ w: w.join(''), b: b.join('') }))(g.taken()),
    check: !res && g.inCheck(),
    // the king that's down: mated, or tipped over by a resignation
    fallen: res?.winnerColor && (res.reason === 'checkmate' || res.reason === 'resignation') ? (res.winnerColor === 'w' ? 'b' : 'w') : null,
    // and what somebody playing needs on screen; nobody plays a practice game
    ...(real ? {
      legal: g.legalMap(), names: { w: name('w'), b: name('b') },
      left: until ? Math.max(0, Math.round((until - Date.now()) / 1000)) : null,
      offer: table._drawOffer?.byPlayerId || null, result: res ? { winner: res.winnerColor || null, line: g.resultLine() } : null,
      again: table.rematchState?.() || null,
    } : {}),
  };
}

function changed(table) {
  emit('room.boardChanged', { zoneId: table.zoneId, tableId: table.id });
}

// ── speech ────────────────────────────────────────────────────────────────────────────────────

function say(table, npc, text) {
  if (!text) return;
  sendToZone(table.zoneId, { type: 'output', message: `<span class="speech-line">${npc.name} says, "${text}"</span>` });
}

function lore(npc) {
  const lines = npc.flags?.chess_lore;
  if (!Array.isArray(lines) || !lines.length) return null;
  return lines[Math.floor(Math.random() * lines.length)];
}

// One of their lines for `key`, or `fallback`. They go through the whole pool before any line comes round again, and
// the last one said is never the next. `{piece}` and `{square}` in a line are filled from `fill`.
const bags = new Map();   // `${npc.id}:${key}` → the lines still to say
function line(npc, key, fallback, fill = null) {
  const pool = npc.flags?.chess_lines?.[key];
  let said = fallback;
  if (Array.isArray(pool) && pool.length) {
    const id = `${npc.id}:${key}`, was = bags.get(id);
    const bag = was?.left.length && was.pool === pool.length ? was : { pool: pool.length, last: was?.last, left: pool.length > 1 ? pool.filter((l) => l !== was?.last) : [...pool] };
    said = bag.left.splice(Math.floor(Math.random() * bag.left.length), 1)[0];
    bag.last = said;
    bags.set(id, bag);
  }
  return said && fill ? said.replace(/\{(\w+)\}/g, (m, k) => fill[k] ?? m) : said;
}
export { line as regularLine };

// ── how they take a result ────────────────────────────────────────────────────────────────────
// Beaten at their own board, the regular is angry for a while and likes you less (`practice.sore`, warmth lost, 12
// by default); beating you cheers them up. Their words are `chess_lines.lost` and `chess_lines.won`.
const SORE_MS = 15 * 60_000;
on('chess.finished', ({ table, result, seats }) => {
  const p = practiceOf(table);
  if (!p || !result || !Array.isArray(seats)) return;
  const botId = chessBotId(p.npc), me = seats.find((s) => s.playerId === botId);
  const npc = world.npcs.get(p.npc);
  if (!me || !npc) return;
  const them = seats.filter((s) => !s.isBot).map((s) => getLivePlayer(s.playerId)).filter(Boolean);
  // how it ended has its own lines, over the plain won and lost
  const how = { checkmate: 'Mate', resignation: 'Resign', forfeit: 'Forfeit' }[result.reason] || '';
  if (!result.winnerColor) { say(table, npc, line(npc, 'drawn', null)); return; }
  if (result.winnerColor === me.color) {
    setNpcMood(npc, 'smug', { i: 0.7, secs: 300 });
    say(table, npc, line(npc, `won${how}`, null) || line(npc, 'won', 'Good game. Mostly for me.'));
    return;
  }
  setNpcMood(npc, 'angry', { i: 0.9, secs: SORE_MS / 1000, force: true });
  const P = table._practice ||= { game: null, nextMove: 0, nextLore: Date.now() + rand(LORE_MS), refused: new Set(), sitting: false };
  for (const pl of them) {
    adjustRelation(pl, npc.id, { warmth: -(Number(p.sore) || 12), reason: 'chess:beat' });
    (P.sore ||= new Map()).set(pl.id, Date.now() + SORE_MS);
  }
  say(table, npc, line(npc, `lost${how}`, null) || line(npc, 'lost', "Fine. Fine. That's fine."));
});

// Asked for another game with the last one still on the board: they always say yes, and more so when they've just lost.
// Getting up is what leaves them sore.
const AGAIN = { lost: ['againLost', "Yes. Again. I wasn't ready."], won: ['againWon', 'Again? All right.'], drawn: ['againDrawn', 'Good. Somebody should win.'] };
function againLine(npc, result, seats) {
  const me = seats.find((s) => s.playerId === chessBotId(npc.id));
  return line(npc, ...AGAIN[!result?.winnerColor ? 'drawn' : result.winnerColor === me?.color ? 'won' : 'lost']);
}
on('chess.rematch', ({ table, playerId, result, seats }) => {
  const p = practiceOf(table), npc = p && world.npcs.get(p.npc);
  if (npc && playerId === chessBotId(npc.id)) say(table, npc, againLine(npc, result, seats));
});

on('chess.drawAnswered', ({ table, playerId, accepted }) => {
  const p = practiceOf(table), npc = p && world.npcs.get(p.npc);
  if (!npc || playerId !== chessBotId(npc.id)) return;
  say(table, npc, accepted ? line(npc, 'drawYes', 'Fine. A draw.') : line(npc, 'drawNo', 'No. Play on.'));
});

// ── talking through a game ────────────────────────────────────────────────────────────────────
// While they play somebody, the regular says what they think of the move just made: the position scored from their
// side before and after it (bot-chess.js evaluate, centipawns), and what the move was. A big swing their way off your
// move is your blunder; a big swing against them off yours is a good move of yours; their own capture, a check either
// way, and being well up or well down each have their own lines (`chess_lines.<key>`). So do the opening, castling, a
// queen going, a trade, a pawn promoted, a piece of yours they've their eye on, the last few men, and a game that turns
// round. A key with no lines falls to the next thing worth saying. They don't talk every move: at most one line in
// COMMENT_GAP_MS, and the quiet stretches are random. Their mood follows how it's going.
const COMMENT_GAP_MS = 9_000;
const SWING = 220, WAY_UP = 350, EVEN = 80, FEW_MEN = 12;
const SLOW_MS = [35_000, 80_000], CLOCK_MS = 30_000;   // when they remark on how long you're taking, and on your clock
// the most valuable man of `color` (queen, rook) standing attacked, as a letter, or null
function underEye(pos, color) {
  let best = null;
  for (let sq = 0; sq < 128; sq++) {
    const p = onBoard(sq) && pos.board[sq];
    if (!p || colorOf(p) !== color || !/[qr]/.test(typeOf(p)) || !isAttacked(pos, sq, color === 'w' ? 'b' : 'w')) continue;
    if (typeOf(p) === 'q') return { t: 'q', sq };
    best ||= { t: 'r', sq };
  }
  return best;
}
// What the move just made gives them to talk about, most telling first: [key, fill] each, `fill` for the line's
// {piece} and {square}. `loud` ones are always worth saying. Pure: exported for the tests.
export function talkOf({ move, before, after, mine, myColor, history = [], seen = {} }) {
  const sign = myColor === 'w' ? 1 : -1, was = quickEval(before) * sign, now = quickEval(after) * sign, swing = now - was;
  const check = inCheck(after, after.turn), cap = move.captured ? typeOf(move.captured) : null, n = history.length;
  const men = after.board.filter((p, i) => p && onBoard(i)).length, out = [];
  const at = { square: toAlgebraic(move.to), piece: PIECE_NAMES[cap || typeOf(move.piece || '') || ''] || 'piece' };
  const add = (key, loud = false, fill = at) => out.push({ key, loud, fill });
  const last = history[n - 2];
  if (cap === 'q') add(mine ? 'tookQueen' : 'lostQueen', true);
  if (move.promotion) add(mine ? 'iPromote' : 'youPromote', true);
  if (!mine && swing >= SWING) add('yourBlunder', true);
  if (!mine && swing <= -SWING) add('yourGoodMove', true);
  if (check && (mine ? seen.checks : seen.checked) > 1) add(mine ? 'giveCheckAgain' : 'inCheckAgain', true);
  if (check) add(mine ? 'giveCheck' : 'inCheck', true);
  if (seen.low <= -WAY_UP && now >= EVEN) add('comeback', true);
  if (seen.high >= WAY_UP && now <= -EVEN) add('slipped', true);
  if (cap && last?.cap && last.to === move.to) add('trade');
  if (cap) add(mine ? 'myCapture' : 'lostPiece');
  if (/[kq]/.test(move.flags || '')) add(mine ? 'iCastle' : 'youCastle', true);
  if (n === 1 && !mine) add({ e4: 'openKing', d4: 'openQueen' }[at.square] || 'openOdd', true);
  else if (n <= 2 && mine) add('myOpening', true);
  const eye = mine ? underEye(after, myColor === 'w' ? 'b' : 'w') : null;
  if (eye) add(eye.t === 'q' ? 'eyeQueen' : 'eyePiece', false, { piece: PIECE_NAMES[eye.t], square: toAlgebraic(eye.sq) });
  if (men <= FEW_MEN && !seen.ending) add('endgame', true);
  if (now >= WAY_UP) add('winning');
  else if (now <= -WAY_UP) add('losing');
  else if (now >= EVEN) add('ahead');
  else if (now <= -EVEN) add('behind');
  else add('even');
  return { out, now, check };
}
on('chess.moved', ({ table, playerId, move, before, after }) => {
  const p = practiceOf(table);
  if (!p || !table.game || !move || !before || !after) return;
  const botId = chessBotId(p.npc), me = table.game.seatByPlayer(botId);
  const npc = world.npcs.get(p.npc);
  if (!me || !npc || table.game.isOver()) return;
  const mine = playerId === botId;
  const P = table._practice ||= { game: null, nextMove: 0, nextLore: Date.now() + rand(LORE_MS), refused: new Set(), sitting: false };
  // what they remember of this game: how good and how bad it's been, and the checks
  const T = P.talk?.game === table.game ? P.talk : (P.talk = { game: table.game, low: 0, high: 0, checks: 0, checked: 0, ending: false });
  if (inCheck(after, after.turn)) T[mine ? 'checks' : 'checked']++;
  const { out, now } = talkOf({ move, before, after, mine, myColor: me.color, history: table.game.history, seen: T });
  T.low = Math.min(T.low, now); T.high = Math.max(T.high, now);
  // their move is in: the wait for yours starts
  P.waiting = mine ? { since: Date.now(), n: 0, clock: false } : null;
  // the mood follows the board, said or not
  if (now >= WAY_UP) setNpcMood(npc, 'smug', { i: 0.6, secs: 120 });
  else if (now <= -WAY_UP) setNpcMood(npc, 'annoyed', { i: 0.7, secs: 120 });
  const t = Date.now(), has = (k) => npc.flags?.chess_lines?.[k]?.length;
  const pick = out.find((x) => has(x.key));
  if (!pick || t < (P.saidAt || 0) + COMMENT_GAP_MS) return;
  if (!pick.loud && Math.random() < 0.45) return;
  if (pick.key === 'endgame') T.ending = true;
  // said once the turn back is used up, so a line that has turned the game round isn't said again next move
  if (pick.key === 'comeback') T.low = 0;
  if (pick.key === 'slipped') T.high = 0;
  P.saidAt = t;
  say(table, npc, line(npc, pick.key, null, pick.fill));
});

// Your turn, and you're taking your time over it: a remark at each of SLOW_MS, and one when your clock's nearly gone.
function waitingOn(table, npc, P, now) {
  const W = P.waiting;
  if (!W || !table.game || table.game.isOver() || now < (P.saidAt || 0) + COMMENT_GAP_MS) return;
  const left = table._turnTimer?.until ? table._turnTimer.until - now : Infinity;
  let key = null;
  if (!W.clock && left < CLOCK_MS) { W.clock = true; key = 'yourClock'; }
  else if (W.n < SLOW_MS.length && now - W.since > SLOW_MS[W.n]) { W.n++; key = W.n > 1 ? 'verySlow' : 'slow'; }
  const said = key && line(npc, key, null);
  if (!said) return;
  P.saidAt = now;
  say(table, npc, said);
}

// ── sitting ───────────────────────────────────────────────────────────────────────────────────

function sitDown(table, npc) {
  const name = chairName(table);
  if (!name) return;
  if (getPosture(npc) !== 'sitting' || npc.sittingOn !== name) setPosture(npc, 'sitting', { sittingOn: name });
  // stay put while at the board; standUp hands the life back
  if (npc._ai) npc._ai.waitUntil = Date.now() + 120_000;
}

function standUp(table, npc) {
  const name = chairName(table);
  if (name && npc.sittingOn === name) setPosture(npc, 'standing');
  if (npc._ai) npc._ai.waitUntil = null;
}

// ── the tick ──────────────────────────────────────────────────────────────────────────────────

// Called once a second from the plugin tick for every chess table.
export function practiceTick(table, now = Date.now()) {
  const p = practiceOf(table);
  if (!p) return;
  const npc = regularHere(table);
  const P = table._practice ||= { game: null, nextMove: 0, nextLore: now + rand(LORE_MS), refused: new Set(), sitting: false };

  if (!npc) {
    // they've gone (to work, to bed): the game they left stays on the board
    if (P.sitting) { const n = world.npcs.get(p.npc); if (n) standUp(table, n); P.sitting = false; }
    fetchRegular(table, now);   // ...unless they're only in the next room and somebody's waiting on them
    return;
  }

  const botId = chessBotId(npc.id);
  const humans = table.seats.filter((s) => s && !s.isBot);
  const theyPlay = table.seatedIndex(botId) >= 0;

  // somebody sat down opposite: a game, if they're liked
  if (humans.length && !theyPlay && table.openSeats() > 0 && !table.game) {
    for (const s of humans) {
      if (P.refused.has(s.playerId)) continue;
      if ((P.sore?.get(s.playerId) || 0) > now) {
        P.refused.add(s.playerId);
        say(table, npc, line(npc, 'sore', "No. I don't want to play you right now."));
        continue;
      }
      if (willPlay(table, P, npc, s.playerId, now)) {
        P.invited?.delete(s.playerId);
        P.game = null;
        say(table, npc, line(npc, 'accept', 'Go on, then. Let me set them up again.'));
        table.seatBot(npc).then((r) => { if (r.ok) { sitDown(table, npc); table.pushPaneAll(); changed(table); } })
          .catch((e) => console.error('[gametable] practice seat:', e.message));
        return;
      }
      P.refused.add(s.playerId);
      say(table, npc, line(npc, 'refuse', "I'm in the middle of something. With myself. It's going very well."));
    }
  }
  // the refusals are forgotten once they get up
  for (const id of [...P.refused]) if (table.seatedIndex(id) < 0) P.refused.delete(id);

  if (theyPlay) {
    sitDown(table, npc);
    P.sitting = true;
    for (const s of humans) P.invited?.delete(s.playerId);   // the yes is kept
    if (P.fetched) {
      P.fetched = false;
      P.game = null;
      say(table, npc, line(npc, 'accept', 'Go on, then. Let me set them up again.'));
      changed(table);
    }
    // counted as having just spoken, so ambient-life's small talk ("Can I help you?") leaves them to the game
    if (npc._ai) npc._ai.lastSay = now;
    waitingOn(table, npc, P, now);
    return;
  }

  // off to another room, or out: the men stay where they are until they're back
  if (!humans.length && wantedElsewhere(table, npc)) {
    if (P.sitting) { standUp(table, npc); P.sitting = false; }
    return;
  }

  // the practice game itself, from their own chair
  sitDown(table, npc);
  P.sitting = true;
  if (!P.game || (P.game.isOver() && now >= P.nextMove) || P.game.history.length >= MAX_PLIES) {
    const fresh = !P.game;
    P.game = new ChessGame({});
    P.game.startGame([
      { seatIdx: 0, playerId: `${botId}:w`, handle: npc.name, isBot: true },
      { seatIdx: 1, playerId: `${botId}:b`, handle: npc.name, isBot: true },
    ]);
    P.nextMove = now + rand(MOVE_MS);
    if (!fresh) changed(table);
    return;
  }
  if (!P.game.isOver() && now >= P.nextMove) {
    const actor = P.game.getCurrentActor();
    const mv = decideBotMove(P.game, { persona: PRACTICE_PERSONA });
    const r = mv ? P.game.handleMove(actor.playerId, mv) : { ok: false };
    P.nextMove = now + (P.game.isOver() ? NEXT_GAME_MS : rand(MOVE_MS));
    if (r.ok) changed(table);
  }
  if (now >= P.nextLore) {
    P.nextLore = now + rand(LORE_MS);
    const anyone = getZonePlayers(table.zoneId).length > 0;
    if (anyone) say(table, npc, lore(npc));
  }
}

export const _test = { boardString, START_BOARD };
