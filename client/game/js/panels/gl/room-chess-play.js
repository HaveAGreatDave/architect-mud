// PLAYING ON A ROOM'S CHESSBOARD with the mouse, in a room walked in GLASS. The board is the room's own mesh
// (gl/room-chess.js); the men on it are drawn here off the position the server sends on the piece as `board`
// (chessMenProps), and so is the hand: which square is under the pointer, the man you've picked up, and the move.
//
// Two ways to move, both ending in the typed `chessmove e2e4`: press on one of your men and drag it to its square
// and let go, or click it (it lifts) and click where it goes. Clicking it again, or off the board, or Escape puts it
// back. The man you're holding is taken off the board (`lift`), drawn in your hand over the square
// under the pointer, and the server's answer (room_board) puts the real position back either way.
//
// ⚠ IT DECIDES NOTHING. The squares a man may go to are the server's own list (`legal` on the board, { e2: [...] }):
// they light while you hold him, and dropped anywhere else he goes back. Dropped on one, the board is shown as it will
// be while the server answers, and the server's position replaces it. It knows the
// board's frame (gl/room-decor.js `games`: the board is 0.66 of the top, a1 at +x +z, White at the front) and
// nothing about any table or any person.

import { createBatch, vtx, lin, MAT, STRIDE } from './ballpark-mesh.js';
import { facing } from '../../../../shared/room-layout.js';
import { TALL, chessManFaces, manPaint, takenSpot, turnedOut } from './room-chess.js';

const FILES = 'abcdefgh';
const FROM = [1.8, 1.4, 0.5], OVER = [0.6, 1.6, 0.9], MAY = [0.25, 0.8, 0.5], TAKE = [1.9, 0.45, 0.25], CHECK = [2.2, 0.25, 0.2];
const LIFT = 0.05;   // how high a held man is carried over the board, metres

// The board's frame on a `games` piece: x across, z out of its front, y up from the board's face. `sq` a square's
// side, `half` half the board. `turned`: the set goes the other way round, White's end at the back (`turned` on the
// board the server sends), so everything here turns with it.
function boardFrame(L, p, turned = false) {
  const [fu, fv] = facing(p.turn), su = -fv, sv = fu, top = (p.y0 || 0) + (p.rise || 0) + p.h + 0.005;
  const side = Math.min(p.w, p.d) * 0.66, o = turned ? -1 : 1;
  const W = (x, y, z) => L.world(p.u + o * (su * x + fu * z), p.v + o * (sv * x + fv * z), top + y);
  return { W, sq: side / 8, half: side / 2 };
}
// a square's middle in the board's frame: file 0..7 from a, rank 0..7 from 1
const mid = (B, f, R) => [B.half - (f + 0.5) * B.sq, B.half - (R + 0.5) * B.sq];
const sqName = (f, R) => FILES[f] + (R + 1);
const charAt = (board, f, R) => board[(7 - R) * 8 + f];

// The tables in a room with a position on them: [{ p (the placed piece), st (its board) }].
function tables(L, pieces) {
  const out = [];
  for (const p of L?.placed || []) {
    if (p.form !== 'games') continue;
    const st = (pieces || []).find((q) => String(q.id) === String(p.id))?.board || p.board;
    if (st && typeof st.board === 'string' && st.board.length === 64) out.push({ p, st });
  }
  return out;
}

// The square under (x, y) in a w by h picture, or null. `project(point, w, h)` is the view's own ({ x, y } or null).
// From a chair the men stand in front of the squares behind them, so a man's body counts as his square: `pick(hit)`
// says which of what's under the pointer is wanted (the men, nearest first, then the square itself). With no pick, or
// none wanted, it's the square.
export function chessSquareAt(L, pieces, project, x, y, w, h, pick = null) {
  const all = pick ? tables(L, pieces) : [];
  for (const { p, st } of all) {
    const B = boardFrame(L, p, st.turned), men = [];
    for (let f = 0; f < 8; f++) for (let R = 0; R < 8; R++) {
      const ch = charAt(st.board, f, R), tall = TALL[ch.toLowerCase()];
      if (!tall) continue;
      const [mx, mz] = mid(B, f, R), foot = project(B.W(mx, 0, mz), w, h), head = project(B.W(mx, tall * B.sq, mz), w, h), side = project(B.W(mx + B.sq * 0.3, 0, mz), w, h);
      if (!foot || !head || !side) continue;
      const r = Math.hypot(side.x - foot.x, side.y - foot.y), k = Math.max(0, Math.min(1, (foot.y - y) / Math.max(1, foot.y - head.y)));
      if (Math.abs(x - (foot.x + (head.x - foot.x) * k)) <= r * (1 - 0.45 * k) && y <= foot.y + r * 0.4 && y >= head.y) men.push({ piece: p.id, sq: sqName(f, R), f, R, st, near: foot.y });
    }
    men.sort((a, b) => b.near - a.near);
    const sq = chessSquareAt(L, pieces, project, x, y, w, h), hit = [...men, ...(sq ? [sq] : [])].find(pick);
    if (hit) return hit;
  }
  for (const { p, st } of tables(L, pieces)) {
    const B = boardFrame(L, p, st.turned);
    for (let f = 0; f < 8; f++) for (let R = 0; R < 8; R++) {
      const x1 = B.half - f * B.sq, x0 = x1 - B.sq, z1 = B.half - R * B.sq, z0 = z1 - B.sq;
      const q = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([a, c]) => project(B.W(a, 0, c), w, h));
      if (q.some((v) => !v)) continue;
      if (inQuad(q, x, y)) return { piece: p.id, sq: sqName(f, R), f, R, st };
    }
  }
  return null;
}
function inQuad(q, x, y) {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
    if (c === 0) continue;
    if (s && Math.sign(c) !== s) return false;
    s = Math.sign(c);
  }
  return true;
}

// Whether any table in the room has a game the player `you` is in.
export function chessPlaying(pieces, you) {
  return (pieces || []).some((q) => q.board?.board && !q.board.over && you != null && (q.board.white === you || q.board.black === you));
}

// The board you're at, on or just over, or sat waiting for somebody to play (boardOf `waiting`): the strip's. Or null.
export function chessAt(pieces, you) {
  return you == null ? null : (pieces || []).find((q) => q.board?.board && (q.board.white === you || q.board.black === you || q.board.waiting?.includes(you)))?.board || null;
}

// What a press or a drop at the board is after, for chessSquareAt's `pick`: your own men, or with one in your hand a
// square he may go to.
export function chessWants(hand, you) {
  const h = hand?.hold;
  if (h) return (q) => q.piece === h.piece && (!h.may || h.may.includes(q.sq));
  return (q) => {
    const ch = charAt(q.st.board, q.f, q.R), mine = q.st.white === you ? 'w' : q.st.black === you ? 'b' : null;
    return !!mine && ch !== '.' && (ch === ch.toUpperCase()) === (mine === 'w');
  };
}

// ── the hand ─────────────────────────────────────────────────────────────────────────────────────────────────────
// `send(cmd)` sends a typed verb; `lift(pieceId, boardString|null)` shows that table with this board (null: the
// server's own); `flash(text)` says something short; `choose()` whether you can be asked what
// a pawn becomes (you're sat with the strip up), or he's a queen without asking. Returns the hand: press/move/up take
// the square under the pointer (chessSquareAt) and say whether they took the event; `hold` is what's held, for the
// props (chessHandProps).
const ANSWER_MS = 4000;   // how long the board waits for the server on a move you've made
export function createChessHand({ send, lift, flash = () => {}, choose = () => false }) {
  const H = {
    // `promo`: a pawn of yours stood on the last rank, waiting to be told what he becomes ({ piece, move, board, end, white })
    hold: null, sent: null, promo: null,
    // a press: true when the hand took it (the view doesn't turn or click on it)
    press(hit, you, x, y) {
      // reaching for the board instead of choosing takes the pawn back
      if (H.promo) { H.unpromote(); return true; }
      if (H.hold) { H.hold.press = { hit, x, y }; return true; }
      if (!hit || you == null) return false;
      const st = hit.st, mine = st.white === you ? 'w' : st.black === you ? 'b' : null;
      if (!mine || st.over) return false;
      const ch = charAt(st.board, hit.f, hit.R);
      if (!ch || ch === '.') return false;
      const own = (ch === ch.toUpperCase()) === (mine === 'w');
      if (!own) return false;
      if (st.turn !== mine) { flash("It isn't your move."); return true; }
      if (H.sent) return true;
      const may = st.legal ? st.legal[hit.sq] || [] : null;
      if (may && !may.length) { flash(st.check ? "You're in check, and he can't help." : "He's got nowhere to go."); return true; }
      const idx = (7 - hit.R) * 8 + hit.f;
      H.hold = { piece: hit.piece, from: hit.sq, f: hit.f, R: hit.R, ch, may, board: st.board, turned: !!st.turned, over: hit, x0: x, y0: y, dragged: false, fresh: true, ver: 0 };
      lift(hit.piece, st.board.slice(0, idx) + '.' + st.board.slice(idx + 1));
      return true;
    },
    move(hit, x, y) {
      const h = H.hold;
      if (!h) return false;
      if (Math.hypot(x - h.x0, y - h.y0) > 6) h.dragged = true;
      const was = h.over?.sq;
      h.over = hit && hit.piece === h.piece ? hit : null;
      if (h.over?.sq !== was) h.ver++;
      return true;
    },
    up(hit) {
      const h = H.hold;
      if (!h) return false;
      const to = hit && hit.piece === h.piece ? hit : null;
      if (h.fresh) {
        h.fresh = false;
        // dragged off its square and let go: the move. A click: it stays in your hand till the next click
        if (h.dragged) { if (to && to.sq !== h.from) H.drop(to); else H.cancel(); }
        return true;
      }
      if (!to || to.sq === h.from) H.cancel(); else H.drop(to);
      return true;
    },
    drop(to) {
      const h = H.hold;
      if (h.may && !h.may.includes(to.sq)) { H.cancel(); flash("He can't go there."); return; }
      H.hold = null;
      // the board as it will be, till the server's own comes (settle), so he doesn't jump back to his square first
      const b = [...h.board], end = at8(to.f, to.R), kind = h.ch.toLowerCase();
      b[at8(h.f, h.R)] = '.';
      // a pawn who goes slantwise to an empty square takes the one he passed; a king who goes two squares brings his rook
      if (kind === 'p' && to.f !== h.f && b[end] === '.') b[at8(to.f, h.R)] = '.';
      if (kind === 'k' && Math.abs(to.f - h.f) === 2) { const [a, z] = to.f > h.f ? [7, 5] : [0, 3]; b[at8(z, h.R)] = b[at8(a, h.R)]; b[at8(a, h.R)] = '.'; }
      b[end] = h.ch;
      // a pawn on the last rank stands there till you've said what he becomes (promote, off the strip)
      if (kind === 'p' && (to.R === 7 || to.R === 0)) {
        H.promo = { piece: h.piece, move: h.from + to.sq, board: b, end, white: h.ch === 'P' };
        if (choose()) lift(h.piece, b.join('')); else H.promote('q');
        return;
      }
      lift(h.piece, b.join(''));
      H.sent = { piece: h.piece, at: performance.now() };
      send(`chessmove ${h.from}${to.sq}`);
    },
    // what he becomes: q, r, b or n
    promote(t) {
      const p = H.promo;
      if (!p || !/^[qrbn]$/.test(t)) return false;
      H.promo = null;
      p.board[p.end] = p.white ? t.toUpperCase() : t;
      H.sent = { piece: p.piece, at: performance.now() };
      lift(p.piece, p.board.join(''));
      send(`chessmove ${p.move}${t}`);
      return true;
    },
    unpromote() { const p = H.promo; H.promo = null; if (p) lift(p.piece, null); },
    // a move the server never answered: its board goes back up
    tick(now) { if (H.sent && now - H.sent.at > ANSWER_MS) { const p = H.sent.piece; H.sent = null; lift(p, null); } },
    cancel() {
      const h = H.hold;
      if (!h) return false;
      H.hold = null;
      lift(h.piece, null);
      return true;
    },
  };
  return H;
}

// Into `b`: the man in your hand over the square under the pointer (or over his own), a ring on the square he came
// from and on the one under him. `t` the frame's clock in seconds, for a little sway.
export function chessHandProps(b, L, hand, t = 0) {
  const h = hand?.hold;
  if (!h) return b;
  const p = (L?.placed || []).find((q) => String(q.id) === String(h.piece));
  if (!p) return b;
  const B = boardFrame(L, p, h.turned);
  ring(b, B, h.f, h.R, FROM);
  const at = h.over || h;
  // where he may go: a spot on an empty square, a red ring round a man he'd take
  for (const sq of h.may || []) {
    const f = FILES.indexOf(sq[0]), R = Number(sq[1]) - 1, full = charAt(h.board, f, R) !== '.';
    if (h.over?.sq === sq) continue;
    if (full) ring(b, B, f, R, TAKE); else spot(b, B, f, R, MAY);
  }
  if (h.over && h.over.sq !== h.from && (!h.may || h.may.includes(h.over.sq))) ring(b, B, at.f, at.R, OVER);
  const [x, z] = mid(B, at.f, at.R);
  man(b, B, h.ch, x, LIFT + Math.sin(t * 3) * 0.004, z);
  return b;
}

// THE MEN ON THE BOARDS, off the position each table's showing (`pieces`, with whoever's in a hand off his square), and
// the ones taken beside them. A new batch, or null with no game in the room.
// ⚠ NOT IN THE ROOM'S MESH, which only has the bare board while there's a game (freelook-view.js owRepiece). They were
// in it until 2026-12-28, and a mesh takes up to half a second to make again: a man you picked up stood on his square
// and in your hand both, and one you put down was nowhere till it was done. Laid out as room-chess.js drawChessBoard
// does, which still lays a set nobody's playing with (room-chess-smoke.mjs holds the two together).
export function chessMenProps(L, pieces) {
  const men = [];
  for (const { p, st } of tables(L, pieces)) {
    const B = boardFrame(L, p, st.turned), down = st.fallen === 'w' ? 'K' : st.fallen === 'b' ? 'k' : null;
    for (let i = 0; i < 64; i++) if (st.board[i] !== '.') men.push([B, st.board[i], mid(B, i % 8, 7 - (i >> 3)), 0, st.board[i] === down]);
    for (const c of ['w', 'b']) [...String(st.taken?.[c] || '')].forEach((t, i) => {
      men.push([B, c === 'w' ? t : t.toUpperCase(), takenSpot(c, i).map((v) => v * B.sq), -0.005, false]);
    });
  }
  if (!men.length) return null;
  const b = createBatch(men.reduce((n, [B, ch, , , down]) => n + cast(B, ch, down).length / STRIDE, 0));
  for (const [B, ch, [x, z], y, down] of men) man(b, B, ch, x, y, z, down);
  return b;
}

// Into `b`: a ring round the king who's in check, at every table in the room.
export function chessCheckProps(b, L, pieces) {
  for (const { p, st } of tables(L, pieces)) {
    if (!st.check) continue;
    const i = st.board.indexOf(st.turn === 'w' ? 'K' : 'k');
    if (i >= 0) ring(b, boardFrame(L, p, st.turned), i % 8, 7 - Math.floor(i / 8), CHECK);
  }
  return b;
}

// ── somebody else's hand: a man moved by anybody but you ────────────────────────────────────────────────────────────
// When a position comes in whose last move was somebody else's (`mover`, their id: whoever's playing you, either side
// of a game you're watching, or one a regular plays alone), it's played out by their hand before the board shows it. One
// move is one or two carries (chessSteps): a man taken is lifted off and stood beside the board before theirs moves
// up; castling is the king, then the rook. For each the arm goes out (REACH, or HOP from the last one), the fingers
// close on him and he comes off his square, he's carried over in a low arc (CARRY) and set down, and after the last
// the arm comes back (BACK). The hand's way is worked out every frame from the board's own frame and the clock; the
// figure's arm gets there by its own reach (gl/figure-reach.js, through `body.reach`).
//
// `show(pieceId, patch|null)`: draw that table with { board, taken, fallen } laid over the server's, null for the
// server's own. One move at a time per table; a new position while one's playing finishes it at once.
const REACH = 0.7, CARRY = 0.85, HOP = 0.45, BACK = 0.6, ARC = 0.07;
const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const at8 = (f, R) => (7 - R) * 8 + f;
const put = (board, i, ch) => board.slice(0, i) + ch + board.slice(i + 1);

// The carries that turn `prev` into `next`: [{ ch, from: [x, z], to: [x, z], up, down }], places in squares from the
// middle of the board, `up` the patch to show once he's lifted and `down` once he's set down (null: the server's own).
// Null when they aren't one move apart. Pure.
export function chessSteps(prev, next) {
  if (!prev?.board || !next?.board || !Array.isArray(next.last) || prev.board === next.board) return null;
  const [ff, fR] = [FILES.indexOf(next.last[0][0]), Number(next.last[0][1]) - 1], [tf, tR] = [FILES.indexOf(next.last[1][0]), Number(next.last[1][1]) - 1];
  if (ff < 0 || tf < 0) return null;
  const ch = charAt(prev.board, ff, fR);
  if (!ch || ch === '.') return null;
  const side = ch === ch.toUpperCase() ? 'w' : 'b', kind = ch.toLowerCase();
  const spotOf = (f, R) => [3.5 - f, 3.5 - R];
  const steps = [], none = { w: '', b: '' };
  let board = prev.board, taken = prev.taken || none;
  const carry = (c, fromF, fromR, to, after) => {
    const up = { board: put(board, at8(fromF, fromR), '.'), taken, fallen: null };
    ({ board, taken } = after(up.board));
    steps.push({ ch: c, from: spotOf(fromF, fromR), to, up, down: { board, taken, fallen: null } });
  };
  // the man taken: on the square moved to, or beside it for a pawn taken in passing
  const pass = kind === 'p' && ff !== tf && charAt(prev.board, tf, tR) === '.', vR = pass ? fR : tR, v = charAt(prev.board, tf, vR);
  if (v !== '.') {
    const had = next.taken?.[side] ?? (taken[side] || '') + v.toLowerCase();
    carry(v, tf, vR, takenSpot(side, Math.max(0, had.length - 1)), (b) => ({ board: b, taken: { ...taken, [side]: had } }));
  }
  carry(ch, ff, fR, spotOf(tf, tR), (b) => ({ board: put(b, at8(tf, tR), charAt(next.board, tf, tR)), taken }));
  if (kind === 'k' && Math.abs(tf - ff) === 2) {
    const a = tf > ff ? 7 : 0, z = tf > ff ? 5 : 3, rook = side === 'w' ? 'R' : 'r';
    carry(rook, a, fR, spotOf(z, fR), (b) => ({ board: put(b, at8(z, fR), rook), taken }));
  }
  if (board !== next.board) return null;   // not the move it says: show the position as it came
  steps[steps.length - 1].down = null;
  return steps;
}

export function createChessActs({ show }) {
  const acts = new Map();   // piece id -> { npc, steps, t0, shown: the last patch asked for }
  const A = {
    // the server's new position for a table: true when it's being played out (the caller keeps showing `prev` till
    // show() says otherwise)
    board(pieceId, prev, next, now) {
      A.settle(pieceId);
      const steps = next?.mover ? chessSteps(prev, next) : null;
      if (!steps) return false;
      const first = { board: prev.board, taken: prev.taken, fallen: null };
      acts.set(pieceId, { npc: next.mover, turned: !!next.turned, steps, t0: now, shown: first });
      show(pieceId, first);
      return true;
    },
    // whatever's being played out on a table is done now
    settle(pieceId) { if (acts.delete(pieceId)) show(pieceId, null); },
    settleAll() { for (const id of [...acts.keys()]) A.settle(id); },
    // this frame: { reach: Map npc id -> { side, w, k }, carry: [{ piece, ch, x, y, z }] } (board-frame points for
    // chessCarryProps). Moves the shown board on at each grab and set-down.
    frame(L, now) {
      const reach = new Map(), carry = [];
      for (const [id, a] of [...acts]) {
        const p = (L?.placed || []).find((q) => String(q.id) === String(id));
        if (!p) { A.settle(id); continue; }
        const B = boardFrame(L, p, a.turned), put2 = (patch) => { if (a.shown !== patch) { a.shown = patch; show(id, patch); } };
        const crown = (ch) => (TALL[ch.toLowerCase()] || 1) * B.sq * 0.85;
        let t = (now - a.t0) / 1000, i = 0, at = null, k = 1, done = false;
        for (; ; i++) {
          const s = a.steps[i], was = a.steps[i - 1], lead = i ? HOP : REACH;
          if (!s) {
            // the arm coming back from the last of them
            if (t >= BACK) { done = true; break; }
            at = [was.to[0] * B.sq, crown(was.ch), was.to[1] * B.sq]; k = 1 - ease(t / BACK);
            break;
          }
          if (t < lead) {
            const to = [s.from[0] * B.sq, crown(s.ch), s.from[1] * B.sq];
            if (!was) { at = to; k = ease(t / lead); break; }
            const c = ease(t / lead), o = [was.to[0] * B.sq, crown(was.ch), was.to[1] * B.sq];
            at = o.map((v, j) => v + (to[j] - v) * c); at[1] += Math.sin(c * Math.PI) * ARC;
            break;
          }
          t -= lead;
          if (t < CARRY) {
            put2(s.up);
            const c = ease(t / CARRY), x = (s.from[0] + (s.to[0] - s.from[0]) * c) * B.sq, z = (s.from[1] + (s.to[1] - s.from[1]) * c) * B.sq, y = Math.sin(c * Math.PI) * ARC;
            carry.push({ piece: id, ch: s.ch, x, y, z, turned: a.turned });
            at = [x, y + crown(s.ch), z];
            break;
          }
          t -= CARRY;
          put2(s.down);
        }
        if (done) { acts.delete(id); continue; }
        // with the right hand, the pinch at the man's crown
        reach.set(a.npc, { side: 'R', w: B.W(...at), k });
      }
      return { reach, carry };
    },
    busy: () => acts.size > 0,
    clear() { A.settleAll(); },
  };
  return A;
}
// Into `b`: the men being carried this frame (createChessActs().frame's `carry`).
export function chessCarryProps(b, L, carry) {
  for (const c of carry || []) {
    const p = (L?.placed || []).find((q) => String(q.id) === String(c.piece));
    if (p) man(b, boardFrame(L, p, c.turned), c.ch, c.x, c.y, c.z);
  }
  return b;
}

// a glowing square outline, just over the board's face
function ring(b, B, f, R, col) {
  const x1 = B.half - f * B.sq, x0 = x1 - B.sq, z1 = B.half - R * B.sq, z0 = z1 - B.sq, e = B.sq * 0.08, y = 0.0015;
  const up = sub(B.W(0, 1, 0), B.W(0, 0, 0));
  const bar = (a0, a1, c0, c1) => quad(b, B.W(a0, y, c0), B.W(a1, y, c0), B.W(a1, y, c1), B.W(a0, y, c1), up, col, MAT.EMISSIVE);
  bar(x0, x1, z0, z0 + e); bar(x0, x1, z1 - e, z1); bar(x0, x0 + e, z0 + e, z1 - e); bar(x1 - e, x1, z0 + e, z1 - e);
}
// a spot of light in the middle of a square
function spot(b, B, f, R, col) {
  const [x, z] = mid(B, f, R), r = B.sq * 0.16, y = 0.0015, up = sub(B.W(0, 1, 0), B.W(0, 0, 0)), c = B.W(x, y, z);
  const at = (i) => B.W(x + Math.cos(i / 12 * Math.PI * 2) * r, y, z + Math.sin(i / 12 * Math.PI * 2) * r);
  for (let i = 0; i < 12; i++) tri(b, c, at(i), at(i + 1), up, col, MAT.EMISSIVE);
}
// a man, his foot at (x, y, z) in the board's frame, stood up or (`down`, the king who's lost) on his side
function man(b, B, ch, x, y, z, down = false) {
  const d = cast(B, ch, down), o = B.W(x, y, z), at = b.n * STRIDE;
  if (at + d.length > b.data.length) { const more = new Float32Array(Math.max(at + d.length, b.data.length * 2)); more.set(b.data.subarray(0, at)); b.data = more; }
  b.data.set(d, at);
  for (let i = at; i < at + d.length; i += STRIDE) for (let j = 0; j < 3; j++) b.data[i + j] += o[j];
  b.n += d.length / STRIDE;
}
// His triangles about his own foot, worked out once for each man, size of board and way it's turned: a set is sixty
// thousand vertices, and it's laid out again at every move.
const casts = new Map();
function cast(B, ch, down) {
  const o = B.W(0, 0, 0), W = (x, y, z) => sub(B.W(x, y, z), o);
  const key = [ch, down, B.sq, ...W(1, 0, 0), ...W(0, 0, 1)].map((v) => (typeof v === 'number' ? Math.round(v * 1e5) : v)).join();
  let d = casts.get(key);
  if (d) return d;
  const white = ch === ch.toUpperCase(), t = ch.toLowerCase(), s = white ? -1 : 1, b = createBatch(4096);
  // lying, he's a quarter turn about z and across his square, his head to his own right
  const at = down ? ([x, y, z]) => W(s * (y - 0.6) * B.sq, (0.38 - s * x) * B.sq, z * B.sq) : ([x, y, z]) => W(x * B.sq, y * B.sq, z * B.sq);
  const lean = down ? ([x, y, z]) => [s * y, -s * x, z] : (n) => n;
  chessManFaces(t, white, (ps, ns, k, part) => {
    const q = ps.map(at), n = ns.map((v) => { const l = Math.hypot(...v) || 1; return W(...lean(v).map((c) => c / l)); });
    const [hex, mat] = manPaint(white, part), col = lin(hex).map((v) => v * k);
    for (const i of turnedOut(q, n) ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) vtx(b, q[i], n[i], [0, 0], col, mat);
  }, t === 'p' ? 12 : 16);
  if (casts.size > 96) casts.clear();   // a room or two's worth: another room's boards are another size or way round
  casts.set(key, d = b.data.slice(0, b.n * STRIDE));
  return d;
}

const sub = (a, c) => [a[0] - c[0], a[1] - c[1], a[2] - c[2]];
const cross = (a, c) => [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
function tri(b, a, c, d, n, col, mat) {
  const g = cross(sub(c, a), sub(d, a));
  if (g[0] * n[0] + g[1] * n[1] + g[2] * n[2] < 0) [c, d] = [d, c];
  vtx(b, a, n, [0, 0], col, mat); vtx(b, c, n, [1, 0], col, mat); vtx(b, d, n, [1, 1], col, mat);
}
const quad = (b, a, c, d, e, n, col, mat) => { tri(b, a, c, d, n, col, mat); tri(b, a, d, e, n, col, mat); };

export const _test = { boardFrame, charAt, sqName, inQuad };
