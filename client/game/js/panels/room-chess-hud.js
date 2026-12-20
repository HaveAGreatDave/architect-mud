// THE CHESS TABLE'S STRIP (ROOM): who's to move and how long they have, check, an offer of a draw, how it ended, and
// the things you can't do with a chessman (offer a draw, resign, get up). Shown only while you're sat in a game, along
// the top of the picture, off the board. Each button is the verb typed (plugins/gametable), so the table decides
// everything. What it knows is the board the server put on the table's piece (chess-practice.js boardOf).
//
// `host` the element it hangs in; `state()` → { board, you, sat }; `send(cmd)` a typed verb; `stand()` gets you up.
// Styles are room-chess-hud.css, scoped to the host's layer.
import { loadCss, escapeHtml as esc } from '../../../shared/dom.js';

const CSS = await loadCss(new URL('./room-chess-hud.css', import.meta.url));
const SURE_MS = 4000;   // how long Resign waits for its second press

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// The words on the strip for a board as `you` see it: { turn, note, over }, or null when you're not playing. Pure.
export function chessLines(board, you) {
  const me = !board || board.practice || you == null ? null : board.white === you ? 'w' : board.black === you ? 'b' : null;
  if (!me) return null;
  const other = board.names?.[me === 'w' ? 'b' : 'w'] || 'They', mine = board.turn === me;
  if (board.over) return { me, over: true, turn: !board.result?.winner ? 'A draw' : board.result.winner === me ? 'You win' : `${other} wins`, note: String(board.result?.line || '').split(/(?<=\.)\s+/).filter((t) => !/ wins\.$/.test(t)).join(' ') };   // who won is the line above
  return { me, over: false, mine, turn: mine ? 'Your move' : `${other} to move`, note: board.check ? (mine ? "You're in check" : 'Check') : '',
    side: me === 'w' ? 'White' : 'Black', asked: !!board.offer && board.offer !== you, offered: board.offer === you, other };
}

export function createChessHud({ host, state, send, stand, view }) {
  if (CSS && !document.getElementById('room-chess-hud-css')) {
    const s = document.createElement('style'); s.id = 'room-chess-hud-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  let el = null, sig = '', seen = null, seenAt = 0, sureTill = 0;
  function tick(now) {
    const { board, you, sat } = state(), L = sat ? chessLines(board, you) : null;
    if (!L) { if (el) el.hidden = true; sig = ''; return; }
    // the clock runs from when this board came: the server sends what was left on it then
    if (board !== seen) { seen = board; seenAt = now; }
    const left = !L.over && Number.isFinite(board.left) ? Math.max(0, Math.ceil(board.left - (now - seenAt) / 1000)) : null;
    const sure = now < sureTill;
    const s = JSON.stringify([L, sure]);
    if (!el) {
      el = document.createElement('div');
      el.className = 'och';
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-do]');
        if (!b) return;
        e.stopPropagation();
        const what = b.dataset.do;
        if (what === 'resign' && performance.now() >= sureTill) { sureTill = performance.now() + SURE_MS; return; }
        sureTill = 0;
        if (what === 'view') view?.();
        // getting up mid-game leaves the game standing, with your clock still running
        else if (what === 'up') { if (state().board?.over) send('leave'); stand(); }
        else send(what);
      });
      host.append(el);
    }
    if (s !== sig) {
      sig = s;
      const B = (label, what, cls = '') => `<button type="button" class="${cls}" data-do="${what}">${label}</button>`;
      const acts = L.over ? B('Get up', 'up')
        : `${L.asked ? `<span>${esc(L.other)} offers a draw</span>${B('Accept', 'acceptdraw', 'go')}${B('Decline', 'declinedraw')}` : L.offered ? '<span>Draw offered</span>' : B('Offer draw', 'offerdraw')}${B(sure ? 'Sure?' : 'Resign', 'resign', sure ? 'hot' : '')}${B('Get up', 'up')}`;
      el.innerHTML = `<div class="och-say${L.mine ? ' mine' : ''}" role="status"><b>${esc(L.turn)}</b>${L.note ? `<i class="${L.over ? '' : 'hot'}">${esc(L.note)}</i>` : ''}</div>
        ${L.over ? '' : `<div class="och-side">${L.side}<em data-left></em></div>`}<div class="och-acts">${view ? B('View', 'view') : ''}${acts}</div>`;
    }
    const c = el.querySelector('[data-left]');
    if (c) { const t = left == null ? '' : clock(left); if (c.textContent !== t) c.textContent = t; c.classList.toggle('low', left != null && left <= 20); }
    el.hidden = false;
  }
  return { tick, dispose() { el?.remove(); el = null; sig = ''; } };
}
