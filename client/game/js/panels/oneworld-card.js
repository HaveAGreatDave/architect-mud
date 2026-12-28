// ONE WORLD · THE CARD (docs/proposals/one-world-interiors.md, phase B). Walking round a building's rooms in GLASS, the
// piece you're facing and within reach of has the Room Stage's card at the foot of the picture: its name and what it
// offers, F for the first line and 2 to 9 for the rest, or a click.
//
// The same pieces, the same acts and the same aim as the Stage: what's faced is room-layout.js roomAim off the room's
// own layout, and what it offers is room-acts.js pieceActs over the piece the server sent on `room_view` (its `acts`,
// furnitureActs). Every line sends its own typed verb, so nothing here decides anything. Sit down and Lie down put the
// camera on the seat as well (freelook-view.js owSit), and Get up or a step takes it off.
// ⚠ NOT EVERY LINE YET. A verb the Stage works with something of its own (the kitchen, a set's picture, a keypad) is
// left off until that piece moves over (STAGE_ONLY); it's still there to type. The card table's lines are pokerActs'.
import { pieceActs, vendorActs } from '../../../shared/room-acts.js';
import { ticketActs } from '../../../shared/stadium.js';
import { roomAim, openingInside, stairwellWaysOf, liftCallAt } from '../../../shared/room-layout.js';
import { FT_M } from '../../../shared/world-scale.js';
import { loadCss, escapeHtml as esc } from '../../../shared/dom.js';

// a vending machine's front (the card has its flavours instead: vendorActs). A Cachet's keypad isn't one: its pad is
// keypad.js's own overlay, and the card offers it as the Stage's does (`keypad` below). The card table's lines are
// pokerActs', so its join, pokerplay and leave never come through pieceActs.
export const STAGE_ONLY = new Set(['vend', 'join', 'pokerplay', 'leave']);

// A card table's lines (plugins/gametable), as room-stage.js actsOf has them. Sat in a free chair, F deals you in; in
// the game and sat, Get up keeps your seat (you check or fold while you're away) and Leave cashes you out; stood at
// the table, F takes a chair (yours if you're holding one) and deals you in. Null for a piece that's no part of a
// table. `you` is your id, `pieces` the room's (a chair's table is the one whose `chairs` name it). Pure.
export function pokerActs(piece, seats = [], { sat = false, you = null, pieces = [] } = {}) {
  const own = piece.board?.poker ? piece.board : null;
  const st = own || (pieces || []).find((q) => q.board?.poker && q.board.chairs && Object.values(q.board.chairs).includes(piece.id))?.board;
  if (!st) return null;
  const inGame = !!st.seats?.some((q) => q && q.id === you);
  const leave = { verb: 'leave', label: 'Leave the game', cmd: 'leave' };
  if (own && sat && !inGame) return [{ verb: 'join', label: 'Join the game', cmd: 'join' }, GET_UP];
  if (inGame && sat) return [{ ...GET_UP, label: 'Get up (keep seat)' }, leave];
  const rest = pieceActs(piece, seats).filter((a) => !STAGE_ONLY.has(a.verb) && a.verb !== 'keypad');
  if (own) return [{ verb: 'pokerplay', label: inGame ? 'Back to the game' : 'Play poker', cmd: 'join' }, ...(inGame ? [leave] : []), ...rest];
  return inGame ? [...rest, leave] : null;
}

// What the card lists for a piece: the Stage's lines less the ones only the Stage can work yet. Sat on it, Get up comes
// first and there's no sitting down again, as on the Stage (room-stage.js actsOf). Pure.
export const GET_UP = { verb: 'stand', label: 'Get up', cmd: 'stand' };
// A computer desk (plugins/citynet): Use, first, so F sits you at it. The server offers it too (furniture.acts); this
// keeps it there on a client whose server hasn't the hook yet, and for the chair beside it (`desk`).
const useActOf = (desk) => ({ verb: 'use', label: 'Use the computer', cmd: `use ${String(desk.name || 'computer').toLowerCase()}` });
export function glassActs(piece, seats = [], { sat = false, tvOn = null, keypad = false, you = null, pieces = [], tickets = [], desk = null } = {}) {
  // a vending machine: its flavours and its plug, each a typed verb (room-acts.js vendorActs), as the Stage's card has them
  if (piece.form === 'vendor' && piece.vend) return vendorActs(piece);
  const pk = pokerActs(piece, seats, { sat, you, pieces });
  if (pk) return pk;
  // a set's Watch is its power switch, and says which way it'll go (room-stage.js actsOf), when `tvOn` is known
  let acts = pieceActs(piece, seats).filter((a) => !STAGE_ONLY.has(a.verb) && a.verb !== 'keypad')
    .map((a) => (a.verb === 'watch' && tvOn !== null ? { ...a, label: tvOn ? 'Turn it off' : 'Turn it on' } : a));
  // a Cachet (plugins/concealment), as room-stage.js actsOf has it: a turned one's lab cooks, and its keypad is offered
  // only to whoever room_view says may know of it (`keypad`), first unless the lab is out
  if (piece.turned && !acts.some((a) => a.verb === 'workspace')) acts = [{ verb: 'workspace', label: 'Cook', cmd: 'workspace chembench' }, ...acts];
  // a stadium seat door: the tickets you hold for its sections first, each seating you, as on the Stage (plugins/stands)
  if (piece.door) acts = [...ticketActs(tickets, piece.door), ...acts];
  if (piece.form === 'pcdesk') acts = [useActOf(piece), ...acts.filter((a) => a.verb !== 'use')];
  if (piece.keypad && keypad) { const pad = { verb: 'keypad', label: 'Use the keypad', cmd: `keypad ${piece.name}` }; acts = piece.turned ? [...acts, pad] : [pad, ...acts]; }
  // sat in the chair at a computer desk, the computer comes first: F uses it, and Get up is next
  if (sat && desk) return [useActOf(desk), GET_UP, ...acts.filter((a) => a.verb !== 'sit' && a.verb !== 'lie')];
  return sat ? [GET_UP, ...acts.filter((a) => a.verb !== 'sit' && a.verb !== 'lie')] : acts;
}

// The seat a Sit down or Lie down on a piece takes, as the Stage's runAct picks it: a lie for Lie down, or for a sit on
// a piece with only places to lie (a sun lounger). Null when it has none, and then the verb is only sent. Pure.
export function seatFor(seats, pieceId, verb) {
  const all = (seats || []).filter((q) => String(q.piece) === String(pieceId));
  const lie = verb === 'lie' || (all.length > 0 && all.every((q) => q.lie));
  return all.find((q) => !!q.lie === lie) || null;
}
// The verb the server is sent for sitting on a seat: its own (a toilet's is 'poop'), as the Stage's onSit sends.
// A card table's chairs all share a name, so one of those is named by its id (`pieces` the room's, whose table lists
// its `chairs`), or the server seats you in the first, as room-stage.js onSit has it (plugins/interactions maybeSitAtPoker).
export const sitCmd = (seat, piece, pieces = []) => {
  const gameChair = !seat?.lie && (pieces || []).some((q) => q.board?.chairs && Object.values(q.board.chairs).includes(piece.id));
  return gameChair ? `sit ${piece.id}` : `${seat?.lie ? 'lie' : seat?.verb || 'sit'} ${piece.name}`;
};

// Which piece of a room you're facing: `at` and `ahead` are [u, v] in the room's own frame, `ahead` a point a step
// in front of you. `pieces` is room_view's; a piece in the en-suite isn't offered from the main room. Pure.
export function facedPiece(L, pieces, at, ahead) {
  if (!L || !at || !ahead) return null;
  const du = ahead[0] - at[0], dv = ahead[1] - at[1], n = Math.hypot(du, dv);
  if (!n) return null;
  const byId = new Map((pieces || []).map((p) => [String(p.id), p]));
  const id = roomAim(L, at, du / n, dv / n, (pid) => { const p = byId.get(String(pid)); return !!p && !p.annex; });
  return id == null ? null : byId.get(String(id)) || null;
}

// The locked doorway you're stood at and facing (room_view's `locks`), as the Stage's lock aim has it: within reach of
// the step just inside it (2.3 m, room-lock.js REACH) and more or less in front of you. Pure.
const LOCK_REACH_M = 2.3, LOCK_FACING = 0.45;
export function facedLock(L, locks, at, ahead, out = null) {
  if (!L || !at || !ahead || !locks?.length) return null;
  const du = ahead[0] - at[0], dv = ahead[1] - at[1], n = Math.hypot(du, dv);
  if (!n) return null;
  const reach = LOCK_REACH_M * ((L.ft || FT_M) / FT_M);
  let best = null, score = Infinity;
  for (const k of locks) {
    // an en-suite's door isn't one of the openings (room-layout.js withAnnex): the step either side of it in the back
    // wall, as room-stage.js annexStand and roomStand have it
    const A = k.annex && L.annex && L.spec?.annex?.door, mid = A ? (A[0] + A[1]) / 2 : 0;
    const o = !A && (L.spec?.openings || []).find((q) => q.to === k.to && q.dir);
    const p = A ? [mid, k.inside ? L.annex.v0 + 0.6 : L.d - 0.6] : o && openingInside(L, o)?.at;
    // a building's street door has a card when it's locked to you (Unlock, Hack), or when the lock is yours to work (Open,
    // and Lock or Unlock). Anybody else's just opens on F (freelook-view.js owStreetDoorF)
    if (!p || (k.glass && (k.open || !((k.locked && !k.pass) || (k.lock && k.yours))))) continue;
    const pu = p[0] - at[0], pv = p[1] - at[1], d = Math.hypot(pu, pv);
    if (d > reach || (d && (pu * du + pv * dv) / (d * n) < LOCK_FACING)) continue;
    if (d < score) { score = d; best = k; if (out) out.facing = d ? (pu * du + pv * dv) / (d * n) : 1; }
  }
  return best;
}

// The stairs door you're at and facing (spec.stairwell): the ways behind it, up first, or null. Judged as a lock is, from
// just inside it. `out.facing` is how squarely you face it, as facedLock's.
export function facedStairs(L, at, ahead, out = null) {
  const ways = L && at && ahead ? stairwellWaysOf(L.spec) : [];
  if (!ways.length) return null;
  const du = ahead[0] - at[0], dv = ahead[1] - at[1], n = Math.hypot(du, dv);
  const p = openingInside(L, ways[0])?.at;
  if (!n || !p) return null;
  const pu = p[0] - at[0], pv = p[1] - at[1], d = Math.hypot(pu, pv), S = L.spec, o = ways[0], c = (o.a + o.b) / 2;
  // right up against it, which way you face is judged by the leaf on the wall and not the spot under your feet
  const w = o.wall === 'front' ? [c, 0] : o.wall === 'back' ? [c, S.d] : o.wall === 'left' ? [-S.w / 2, c] : [S.w / 2, c];
  const wu = w[0] - at[0], wv = w[1] - at[1], wd = Math.hypot(wu, wv) || 1, f = (wu * du + wv * dv) / (wd * n);
  if (d > LOCK_REACH_M * ((L.ft || FT_M) / FT_M) || f < LOCK_FACING) return null;
  if (out) out.facing = f;
  return ways;
}

// The lift you're at on its landing and facing, by its call button or by its doors: its opening, or null. `out.facing` as
// facedLock's. Pure.
export function facedLift(L, at, ahead, out = null) {
  if (!L || !at || !ahead || L.spec?.car || L.spec?.lift) return null;
  const du = ahead[0] - at[0], dv = ahead[1] - at[1], n = Math.hypot(du, dv), k = (L.ft || FT_M) / FT_M;
  if (!n) return null;
  let best = null, top = LOCK_FACING;
  for (const o of L.spec?.openings || []) {
    if (!o.lift || !o.to || !o.wall) continue;
    for (const a of [liftCallAt(L, o).a, (o.a + o.b) / 2]) {
      const p = o.wall === 'front' ? [a, 0] : o.wall === 'back' ? [a, L.d] : o.wall === 'left' ? [-L.w / 2, a] : [L.w / 2, a];
      const pu = p[0] - at[0], pv = p[1] - at[1], d = Math.hypot(pu, pv), f = d ? (pu * du + pv * dv) / (d * n) : 1;
      if (d <= LOCK_REACH_M * k && f >= top) { top = f; best = o; if (out) out.facing = f; }
    }
  }
  return best;
}
// Its card: the button to press, or, once it's lit, that the car's coming. Pure.
export const liftCard = (o, lit) => (lit ? { piece: { id: 'liftcoming:' + o.to, name: 'The elevator is on its way', says: true }, acts: [] }
  : { piece: { id: 'liftcall:' + o.to, name: 'Elevator', liftCall: o }, acts: [{ verb: 'calllift', label: 'Call the elevator', cmd: 'call lift' }] });

const CSS = await loadCss(new URL('./oneworld-card.css', import.meta.url));

// The card on a view's root. `run(act, piece)` does a line (the view sends its `cmd`, or sits you). `show(piece, seats,
// opts)` puts a piece up (or null takes it down; opts as glassActs'); `key(k)` takes F and 2 to 9 while it's up.
export function createOneWorldCard(root, onAct) {
  if (CSS && !document.getElementById('oneworld-card-css')) {
    const s = document.createElement('style'); s.id = 'oneworld-card-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  const el = document.createElement('div');
  el.className = 'ow-card'; el.hidden = true;
  el.innerHTML = '<b class="ow-card-name"></b><div class="ow-card-acts"></div>';
  root.appendChild(el);
  const nameEl = el.querySelector('.ow-card-name'), actsEl = el.querySelector('.ow-card-acts');
  let acts = [], up = null, key = '', shown = null;
  const run = (a) => { if (a) onAct(a, shown); return !!a; };
  actsEl.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) run(b.dataset.i === 'up' ? up : acts[Number(b.dataset.i)]); });
  return {
    show(piece, seats = [], opts = {}) {
      const all = piece ? opts.acts || glassActs(piece, seats, opts) : [];
      // ⚠ SAT, GET UP IS 1, NOT F: F is for what you're facing from the chair (a set to switch on), and Get up is
      // always the last line, keyed 1 (freelook-view.js footKey takes 1 while you're sat, card or no card)
      up = all.find((a) => a.verb === 'stand') || null;
      acts = all.filter((a) => a !== up);
      // a door's card shows even with nothing to press: its name says it (and a called lift's, `says`)
      const k = piece && (all.length || piece.lock || piece.says) ? piece.id + all.map((a) => a.verb + ':' + a.label).join() : '';
      shown = k ? piece : null;
      if (k === key) return;
      // the floating brackets (oneworld-prompt.js) mark the target; the card names it and lists every line it offers
      key = k; el.hidden = !k;
      // replay the slide-in for each new target
      if (k) { el.classList.remove('ow-card-in'); void el.offsetWidth; el.classList.add('ow-card-in'); }
      nameEl.textContent = k ? piece.name || '' : '';
      actsEl.innerHTML = acts.slice(0, 8).map((a, i) => `<button type="button" data-i="${i}"><kbd>${i ? i + 1 : 'F'}</kbd>${esc(a.label)}</button>`).join('')
        + (up ? `<button type="button" data-i="up"><kbd>1</kbd>${esc(up.label)}</button>` : '');
    },
    key(k) {
      if (!key) return false;
      if (k === 'f') return run(acts[0]);
      if (k === '1') return run(up);
      if (/^[2-9]$/.test(k)) return run(acts[Number(k) - 1]);
      return false;
    },
    up: () => !!key,
    // what's on the card and what F does to it (oneworld-prompt.js marks it)
    target: () => (key && shown && acts[0] ? { piece: shown, act: acts[0] } : null),
    remove() { el.remove(); },
  };
}
