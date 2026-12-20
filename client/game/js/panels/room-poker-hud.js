// THE CARD TABLE'S CONTROLS (ROOM): small holograms pinned to the felt (gl/room-poker.js pokerAnchors), not a bar over
// the picture. Your cards are the peek (click them to turn them up, again to put them down) with the hand's name over
// them; your stack is check/call, the bet (the wheel over it sizes it), raise and all in; a fold chip sits by your
// cards to muck them; the pot reads the street and the pot; the middle of the felt between hands has the dealer and
// the bots. Each button is the verb typed (plugins/gametable), so the table decides everything; the hand's name is
// only read off the cards (client/shared/poker-hand.js). The markup is built again only when what it shows changes;
// the places move every frame.
//
// One HUD for both hosts: the Room Stage (room-stage.js) and a room walked in GLASS (freelook-view.js owPokerTick).
// The host says what's on the table and where you sit (`state`), how to send a typed verb (`send`) and how to put a
// point in the room's frame on its picture (`project`). Its styles are poker-hud.css, scoped to the host's layer.
import { handOf, drawsOf, inHand, SUIT_GLYPH } from '../../../shared/poker-hand.js';
import { pokerAnchors } from './gl/room-poker.js';
import { loadCss, escapeHtml as esc } from '../../../shared/dom.js';

const CSS = await loadCss(new URL('./poker-hud.css', import.meta.url));

// Your own hole cards out of the felt the server sends you (plugins/gametable render-pane.js `data-p3d`): the room's
// state on the table carries nobody's, so gl/room-poker.js turns yours face up from these. Null when you hold none. Pure.
export function pokerMineOfPane(html) {
  const m = /data-p3d="([^"]*)"/.exec(String(html || ''));
  let st = null;
  try { st = m ? JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')) : null; } catch { st = null; }
  const cards = st?.seats?.find((s) => s?.me)?.cards;
  return Array.isArray(cards) && cards.some(Boolean) ? cards : null;
}

// `host` the element the holograms hang in; `state()` → { board (the table's state, or null), you, sat (whether
// you're in a chair) }; `send(cmd)` a typed verb; `project(p, w, h)` a room point on the host's box, or null.
export function createPokerHud({ host, state, send, project, overhead = true }) {
  if (CSS && !document.getElementById('poker-hud-css')) {
    const s = document.createElement('style'); s.id = 'poker-hud-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  let barEl = null, barSig = '', betAmt = 0, mine = null, top = false, offerShut = false;
  let peek = { held: false, on: false }, peekDown = 0, peekK = 0, peekT = 0;
  const cardTxt = (c) => (c ? `${String(c.rank).replace('T', '10')}${SUIT_GLYPH[c.suit] || ''}` : '');
  // how big a bet the sizer offers: the least it may be and the most (all you have)
  function betRange(st, me) {
    const most = (me.chips || 0) + (me.bet || 0), bb = st.bb || 10;
    const least = st.toMatch > 0 ? st.toMatch + Math.max(st.minRaise || 0, bb) : bb;
    return { least: Math.min(least, most), most };
  }
  const meOf = (st, you) => st?.seats?.find((s) => s && s.id === you) || null;
  function sizeBet(how) {
    const { board: st2, you } = state(), me2 = meOf(st2, you);
    if (!me2) return;
    const r = betRange(st2, me2), step = Math.max(1, st2.bb || 10), pot = st2.pot || 0;
    // a raise "to" a share of the pot: what you'd owe to call, plus that share of the pot after your call
    const owe2 = Math.max(0, (st2.toMatch || 0) - (me2.bet || 0)), after = pot + owe2;
    const potTo = (k) => (st2.toMatch || 0) + Math.round(after * k / step) * step;
    const to = { dn: betAmt - step, up: betAmt + step, min: r.least, half: potTo(0.5), twoThirds: potTo(2 / 3), pot: potTo(1) }[how];
    betAmt = Math.max(r.least, Math.min(r.most, Math.round(to)));
    syncBet();
  }
  // The bet's figure in place, on the label, the button and the slider, without building the panel again (that would
  // drop a slider you're dragging)
  function syncBet() {
    if (!barEl) return;
    const txt = `₵${betAmt.toLocaleString()}`;
    barEl.querySelectorAll('[data-bet]').forEach((el) => { el.textContent = txt; });
    const sl = barEl.querySelector('.pkt-slide input');
    if (sl && +sl.value !== betAmt) sl.value = betAmt;
    const go = barEl.querySelector('[data-betgo]');
    if (go) go.dataset.cmd = `${go.dataset.betgo} ${betAmt}`;
  }
  // Your cards: tap to turn them up until you tap again, or hold to look and let go to put them down. The same for the
  // mouse on the cards and for the C key.
  function peekPress() {
    if (peekDown) return;
    peekDown = performance.now();
    peek = { held: !!peek.on, on: true };
    bar();
  }
  function peekRelease() {
    if (!peekDown) return;
    // anything short of a deliberate hold is a tap, so an unhurried click still turns them up
    const tap = performance.now() - peekDown < 450;
    peekDown = 0;
    peek.on = tap ? !peek.held : false;
    bar();
  }
  // whether you're sat in a hand at the table, so the table's keys are live
  const seated = () => { const { board: st, you, sat } = state(); const me = meOf(st, you); return !!(st && sat && me && !me.away); };
  const B = (label, cmd, cls = '') => `<button type="button" class="pkt-b ${cls}" data-cmd="${esc(cmd)}">${label}</button>`;
  // the options' own way to put them away (Not now, Hide): nothing is sent, they only go
  const SHUT = (label) => `<button type="button" class="pkt-b cold" data-shut>${label}</button>`;
  const RANK_TXT = (c) => String(c.rank).replace('T', '10');
  // a card in the HUD: the index in two corners and the suit big in the middle, red for hearts and diamonds
  const hudCard = (c, cls = '') => `<i class="pkh-c${c.suit === 'h' || c.suit === 'd' ? ' red' : ''} ${cls}"><b>${esc(RANK_TXT(c))}<s>${SUIT_GLYPH[c.suit] || ''}</s></b><u>${SUIT_GLYPH[c.suit] || ''}</u><b class="far">${esc(RANK_TXT(c))}<s>${SUIT_GLYPH[c.suit] || ''}</s></b></i>`;
  // the layer the holograms hang in, made once
  function ensureBar() {
    if (!barEl) {
      barEl = document.createElement('div');
      barEl.className = 'rs-pkt';
      barEl.addEventListener('click', (e) => {
        if (overhead && e.target.closest('[data-top]')) { top = !top; bar(); return; }
        if (e.target.closest('[data-shut]')) { offerShut = true; bar(); return; }
        const btn = e.target.closest('[data-cmd],[data-size]');
        if (!btn) return;
        if (btn.dataset.cmd) send(btn.dataset.cmd); else sizeBet(btn.dataset.size);
      });
      // the slider sizes the bet as you drag it
      barEl.addEventListener('input', (e) => {
        if (!e.target.matches('.pkt-slide input')) return;
        betAmt = +e.target.value;
        syncBet();
      });
      // the wheel over your stack sizes the bet, a big blind a notch
      barEl.addEventListener('wheel', (e) => {
        if (!e.target.closest('.pkt-stack')) return;
        e.preventDefault(); e.stopPropagation();
        sizeBet(e.deltaY < 0 ? 'up' : 'dn');
      }, { passive: false });
      // your cards: click to turn them up until you click again, or hold to look and let go to put them down
      barEl.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.pkt')) e.stopPropagation();
        if (!e.target.closest('[data-peek]')) return;
        e.stopPropagation();
        peekPress();
      });
      barEl.addEventListener('pointerup', peekRelease);
      barEl.addEventListener('pointerleave', peekRelease, true);
      barEl.addEventListener('pointercancel', peekRelease, true);
      host.append(barEl);
    }
  }
  // SAT AT THE TABLE AND NOT IN THE GAME: what you can do about it, in the middle of the picture, and Not now. Deal me
  // in sits you in this same chair again (plugins/interactions maybeSitAtPoker: a game chair buys you in), so the server
  // says what stopped it (the buy-in) if it can't.
  function offerBar(st, chair) {
    ensureBar();
    const sig = ['offer', chair, st.dealer || '', st.bb, st.seats?.filter(Boolean).length].join('|');
    if (sig !== barSig) {
      barSig = sig;
      const n = st.seats?.filter(Boolean).length || 0, of = st.seats?.length || 0;
      barEl.innerHTML = `<div class="pkt pkt-offer" data-dock="offer"><span class="pkt-k">TEXAS HOLD'EM · BIG BLIND ₵${(st.bb || 10).toLocaleString()}</span>
        <b class="pkt-offer-h">${n ? `${n} of ${of} seats taken` : 'Nobody playing'}${st.dealer ? ` · ${esc(st.dealer)} dealing` : ' · no dealer'}</b>
        ${B('Deal me in', `sit ${chair}`, 'gold')}${B(st.dealer ? 'Send the dealer off' : 'Call the dealer', 'calldealer')}${SHUT('Not now')}</div>`;
      barEl.classList.remove('acting');
    }
    barEl.hidden = false;
  }
  function bar(off = false) {
    const { board, you, sat, chair = null } = state();
    const st = !off && board;
    if (!st) { if (barEl) barEl.hidden = true; barSig = ''; return; }
    const me = meOf(st, you), live = st.phase === 'InProgress';
    // up from the table, the options come back the next time you sit
    if (!sat) offerShut = false;
    // sat in one of this table's chairs but not dealt in (the buy-in was short, or you cashed out to just sit): the
    // options, until Not now. F on the felt from the chair deals you in all the same (oneworld-card.js pokerActs).
    const atChair = sat && chair != null && Object.values(st.chairs || {}).some((id) => String(id) === String(chair));
    if (!me && atChair && !offerShut) { offerBar(st, chair); return; }
    // nothing over the picture until you're in the game, and nothing while you're up from the table either: the HUD is
    // only for someone sitting at it
    if (!me || me.away || !sat) { if (barEl) barEl.hidden = true; barSig = ''; return; }
    const open = st.seats?.some((s) => !s), bots = st.seats?.filter((s) => s?.bot).length || 0;
    const cards = mine, felt = st.board || [];
    const hand = cards ? handOf([...cards, ...felt]) : null, draws = cards ? drawsOf(cards, felt) : [];
    const acting = !!(live && me.acting), owe = acting ? Math.max(0, (st.toMatch || 0) - (me.bet || 0)) : 0;
    const R = acting ? betRange(st, me) : null;
    if (R) betAmt = Math.max(R.least, Math.min(R.most, betAmt || R.least));
    const verb = (st.toMatch || 0) > 0 ? 'raise' : 'bet';
    const street = st.street ? st.street.toUpperCase() : st.phase === 'HandComplete' ? 'SHOWDOWN' : 'WAITING';
    const nOpen = st.seats?.filter((s) => !s).length || 0;
    const sig = [offerShut, street, !!me.away, st.pot, me.chips, me.bet, acting, owe, JSON.stringify(cards), JSON.stringify(felt), open, nOpen, bots, !!st.dealer, R?.least, R?.most, peek.on, top].join('|');
    if (sig !== barSig) {
      barSig = sig;
      ensureBar();
      const made = (c) => !!cards && inHand(hand, c) && (hand.rank > 0 || cards.includes(c));
      const handLine = hand ? `<b>${esc(hand.name)}</b>${cards ? `<i>${cards.map(cardTxt).join(' ')}${felt.some(made) ? ' + ' + felt.filter(made).map(cardTxt).join(' ') : ''}</i>` : ''}`
        : `<b>${live ? 'Your cards' : 'Waiting for the deal'}</b>`;
      const parts = [];
      // the cards strip: the board as it's dealt (flop, turn, river), and your two, face down until you peek
      {
        // the board as the ceiling sees it: a patch of felt with the five cards on it, the pot under them
        const face = (c, cls = '') => hudCard(c, `${made(c) ? 'won' : ''} ${cls}`);
        const slots = [0, 1, 2, 3, 4].map((i) => (felt[i] ? face(felt[i], 'dealt') : '<i class="pkh-c empty"></i>')).join('');
        const up = !!peek.on && !!cards;
        const two = cards ? cards.map((c) => (up && c ? face(c, 'flip') : '<i class="pkh-c back"></i>')).join('') : '<i class="pkh-c empty"></i><i class="pkh-c empty"></i>';
        const streetName = felt.length >= 5 ? 'RIVER' : felt.length === 4 ? 'TURN' : felt.length === 3 ? 'FLOP' : live ? 'PRE-FLOP' : 'BOARD';
        parts.push(`<div class="pkt pkt-hud" data-dock="cards">
          <div class="pkh-grp pkh-felt"${overhead ? ' data-top title="V: look down on the table from the ceiling"' : ''}><span>${esc(streetName)}${overhead ? ` <em>${top ? '▣ TABLE VIEW · V' : '▣ OVERHEAD · V'}</em>` : ''}</span><div class="pkh-row">${slots}</div><span class="pkh-pot">POT ₵${(st.pot || 0).toLocaleString()}</span></div>
          <div class="pkh-grp pkh-mine${up ? ' up' : ''}" data-peek title="Click or C to turn your cards up; again to put them down. Hold to look."><span>${up ? 'YOUR HAND' : 'CLICK OR C TO LOOK'}</span><div class="pkh-row">${two}</div>
          ${up && hand ? `<div class="pkh-hand">${esc(hand.name)}</div>` : ''}</div></div>`);
      }
      parts.push(`<div class="pkt pkt-pot" data-at="pot"><span>${esc(street)}</span><b>₵${(st.pot || 0).toLocaleString()}</b></div>`);
      parts.push(`<div class="pkt pkt-cards${peek.on ? ' up' : ''}" data-at="cards" data-peek title="Click to turn your cards up; click again to put them down">
        <div class="pkt-read">${handLine}${draws.length ? `<em>${esc(draws.join(' · '))}</em>` : ''}</div>
        <div class="pkt-hit"><span>${peek.on ? 'CLICK TO HIDE' : 'CLICK TO LOOK'}</span></div></div>`);
      // the betting panel is docked at the side of the picture, not pinned over the felt in front of you, so the
      // middle of the screen stays the table; Fold is in it, at the foot, away from Call
      if (acting) {
        parts.push(`<div class="pkt pkt-stack" data-dock title="Wheel to size the bet">
          <div class="pkt-figs"><span>STACK<b>₵${(me.chips || 0).toLocaleString()}</b></span><span>POT<b>₵${(st.pot || 0).toLocaleString()}</b></span><span>TO CALL<b>${owe ? `₵${owe.toLocaleString()}` : '—'}</b></span></div>
          ${owe >= (me.chips || 0) ? B(`Call all in ₵${(me.chips || 0).toLocaleString()}`, 'allin', 'go') : owe ? B(`Call ₵${owe.toLocaleString()}`, 'call', 'go') : B('Check', 'check', 'go')}
          ${R.most > R.least && owe < (me.chips || 0) ? `<div class="pkt-raise">
            <span class="pkt-size"><button type="button" data-size="dn" title="One big blind less">−</button><b data-bet>₵${betAmt.toLocaleString()}</b><button type="button" data-size="up" title="One big blind more">+</button></span>
            <label class="pkt-slide"><input type="range" min="${R.least}" max="${R.most}" step="${Math.max(1, st.bb || 10)}" value="${betAmt}" aria-label="Bet size"></label>
            <span class="pkt-size pkt-pre"><button type="button" data-size="min">Min</button><button type="button" data-size="half">½ Pot</button><button type="button" data-size="twoThirds">⅔ Pot</button><button type="button" data-size="pot">Pot</button></span>
            <button type="button" class="pkt-b gold" data-betgo="${verb}" data-cmd="${verb} ${betAmt}">${verb === 'raise' ? 'Raise to' : 'Bet'} <span data-bet>₵${betAmt.toLocaleString()}</span></button></div>` : ''}
          ${B(`All in ₵${(me.chips || 0).toLocaleString()}`, 'allin', 'hot')}<span class="pkt-gap"></span>${B('Fold', 'fold', 'cold')}</div>`);
      } else {
        // 'leave' cashes you out but keeps you in the chair, so "Just sit" is the way to sit here without playing;
        // F on the table deals you back in
        parts.push(`<div class="pkt pkt-stack idle" data-dock><span class="pkt-k">STACK ₵${(me.chips || 0).toLocaleString()}</span>${B(live ? 'Leave the game' : 'Just sit, no cards', 'leave', 'cold')}</div>`);
      }
      if (!live) {
        const host2 = `${open ? B('Deal in AI', 'summon', 'gold') : ''}${bots ? B('Bot out', 'evict') : ''}${B(st.dealer ? 'Send dealer off' : 'Call dealer', 'calldealer')}`;
        // ⚠ WAITING FOR A GAME, THE OPTIONS ARE IN THE MIDDLE OF THE PICTURE when you sit down, with Hide: a row of small
        // tabs in the corner was all there was, and nobody found the dealer or the AI. Hidden, and between hands, they're
        // that row again.
        const seated = st.seats?.filter(Boolean).length || 0;
        if (st.phase === 'WaitingForPlayers' && !offerShut) {
          parts.push(`<div class="pkt pkt-offer" data-dock="offer"><span class="pkt-k">WAITING FOR PLAYERS · ${seated} OF ${st.seats?.length || 0} SEATS</span>
            <b class="pkt-offer-h">${st.dealer ? `${esc(st.dealer)} is dealing` : 'No dealer at the table'}${open ? '. Deal in AI players to make up a game' : ''}</b>
            ${host2}${SHUT('Hide')}</div>`);
        } else parts.push(`<div class="pkt pkt-mid" data-dock="top">${host2}</div>`);
      }
      barEl.innerHTML = parts.join('');
      barEl.classList.toggle('acting', acting);
    }
    barEl.hidden = false;
    place();
  }
  // Each hologram to its place on the felt this frame; one that's behind you or off the picture is hidden.
  function place() {
    const A = pokerAnchors();
    if (!barEl || !A) return;
    const b = host.getBoundingClientRect();
    for (const el of barEl.children) {
      // a docked panel stays where the sheet puts it, at the side
      if (el.dataset.dock !== undefined) continue;
      const k = el.dataset.at, p = k?.startsWith('open') ? A.open[+k.slice(4)] : A[k] || A.me?.[k];
      // your cards: the hotspot is the cards themselves, the box round their corners as drawn this frame (lying
      // down or turned up), padded and never smaller than a thumb; it hangs from its top, the hand's name under it on
      // the rail, so it never sits over the board
      if (k === 'cards' && A.me?.box?.length) {
        const pts = A.me.box.map((w) => project(w, b.width, b.height)).filter(Boolean);
        if (pts.length) {
          const xs = pts.map((s) => s.x), ys = pts.map((s) => s.y), pad = 10;
          const w = Math.max(150, Math.max(...xs) - Math.min(...xs) + pad * 2), h = Math.max(110, Math.max(...ys) - Math.min(...ys) + pad * 2);
          const cx = (Math.max(...xs) + Math.min(...xs)) / 2, tp = (Math.max(...ys) + Math.min(...ys)) / 2 - h / 2;
          const vis = cx > -40 && cx < b.width + 40 && tp > -h && tp < b.height + 40;
          el.style.display = vis ? '' : 'none';
          if (vis) { el.style.setProperty('--hw', `${w.toFixed(0)}px`); el.style.setProperty('--hh', `${h.toFixed(0)}px`); el.style.transform = `translate(${cx.toFixed(0)}px, ${tp.toFixed(0)}px)`; }
          continue;
        }
      }
      const q = p && project(p, b.width, b.height);
      const vis = !!q && q.x > -40 && q.x < b.width + 40 && q.y > -40 && q.y < b.height + 40;
      el.style.display = vis ? '' : 'none';
      if (vis) el.style.transform = `translate(${q.x.toFixed(0)}px, ${q.y.toFixed(0)}px)`;
    }
  }
  return {
    bar, seated,
    get mine() { return mine; },
    set mine(c) { mine = c; },
    get shown() { return !!barEl && !barEl.hidden; },
    get top() { return top; },
    // How far your cards are lifted toward you, 0 down to 1 up, eased toward what the peek says. `t` in seconds.
    peekK(t) {
      const dt = Math.max(0, Math.min(0.1, t - (peekT || t)));
      peekT = t;
      peekK += ((peek.on ? 1 : 0) - peekK) * Math.min(1, dt * 7);
      return peekK < 0.002 ? 0 : peekK;
    },
    // The board from the ceiling: V swings the picture to look straight down on the felt, again to come back. `eye`
    // in the room's frame (L.world); a camera in that frame, or null.
    topCam(eye, yaw) {
      if (!top) return null;
      const mid = pokerAnchors()?.mid;
      if (!mid || !eye || !seated()) { top = false; return null; }
      const far = Math.max(0.6, Math.hypot(eye[0] - mid[0], eye[2] - mid[2]));
      return { eye: [mid[0], mid[1] + far * 0.95, mid[2]], yaw, pitch: -1.5, fov: 52, mode: 'free' };
    },
    // Sat in a hand, C is your cards (tap to turn them up, hold to look) and V the view from the ceiling; Escape
    // comes back down. True when it took the key.
    keyDown(e) {
      const k = e.key;
      if (!e.ctrlKey && !e.metaKey && !e.altKey && (k === 'c' || k === 'C' || (overhead && (k === 'v' || k === 'V'))) && seated()) {
        if (!e.repeat) { if (k === 'v' || k === 'V') { top = !top; bar(); } else peekPress(); }
        return true;
      }
      if (top && k === 'Escape') { top = false; bar(); return true; }
      return false;
    },
    keyUp(e) {
      if ((e.key === 'c' || e.key === 'C') && peekDown) { peekRelease(); return true; }
      return false;
    },
    dispose() { barEl?.remove(); barEl = null; barSig = ''; top = false; },
  };
}
