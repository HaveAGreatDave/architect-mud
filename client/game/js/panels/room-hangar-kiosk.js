// ROOM · THE HANGAR'S DISPLAY. A pedestal with a glass screen on it, in a hangar, a terminal or a dealer's showroom.
// It shows what the field's dealer sells and your own aircraft kept here, one at a time, turning. Use it (F) and you
// lean in until the glass fills the view, as the In Between's computer does (room-podium.js); Esc, F or its STEP BACK
// key steps you back. A sale ends on a page of its own (`S.sold`): what you bought, where it's parked and how to get to it.
//
// ⚠ WHAT YOU SEE IS PART OF THE ROOM. The page is painted on a canvas (hangar-kiosk-screen.js) and laid on the glass as
// a decal (`decals`, gl/interiors.js), with the room's own depth, so a person or a car in front of it covers it. Until
// 2026-12-22 it was a web page bent over the picture, which showed through everything. The page over the glass now is
// only its buttons, unseen, at the places the canvas says they are, for the mouse, touch and a screen reader.
//
// SERVICE is a page of it (hangar-kiosk-service.js): repair, fuel, tuning, paint and the rest are all done at the glass,
// and nothing here ever opens the old bench over the room (`hangar_bay_open` comes to `bay`, freelook-view.js).
//
// It decides nothing. Every key is a verb a player could type: `callup list` fills it (yours here, and the
// dealer's roster, server/engine/vehicle-stand.js), `callup <id>` brings one up, `callup back` sends it down, and
// a sale is the dealer's own `buy <type>`. The server says what's for sale and whether you can afford it, and a sale
// is only called one when what you own here has grown.
//
// Where it stands is the room's stand's `kiosk` (`flags.room.stand.kiosk`, room-layout.js standSpecOf) or the room's own
// (`flags.room.kiosk`): a spot on the floor and the way its glass faces.
import { loadCss } from '../../../shared/dom.js';
import { loadAircraft3d, meshParams, meshIdFor } from './aircraft3d-lazy.js';
import { quadMatrix } from './room-lock.js';
import { createKioskScreen, SCREEN_W, SCREEN_H } from './hangar-kiosk-screen.js';
import { STAGE_TOP, PANEL } from './hangar-kiosk-bench.js';
import { createKioskService } from './hangar-kiosk-service.js';
import { armedOf } from './hangar-bench.js';
import { freeCamTouchUI } from './freecam.js';
import { activeModal } from '../a11y-focus.js';
import { craftMesh, craftReady, craftWarm, CRAFT_BOX } from './hangar-kiosk-craft.js';
import { vtx, lin, MAT } from './gl/ballpark-mesh.js';

const CSS = await loadCss(new URL('./room-hangar-kiosk.css', import.meta.url));
function ensureStyles() {
  if (document.getElementById('room-hangar-kiosk-css')) return;
  const s = document.createElement('style');
  s.id = 'room-hangar-kiosk-css'; s.textContent = CSS;
  document.head.appendChild(s);
}
let KIOSKS = 0;   // a screen's picture is its own (gl/interiors.js decalTexture keys by name)

// the glass, metres: the picture's own shape
const GLASS_W = 1.5, GLASS_Y0 = 1.05, GLASS_Y1 = GLASS_Y0 + GLASS_W * SCREEN_H / SCREEN_W;
// how near you must be to see it lit, to have it read the field, and to use it, metres
const SEEN = 14, FETCH = 8, REACH = 2.4;
// how often a page nobody has touched is asked whether it still says the right thing, ms, and the soonest a page being
// worked paints again (a slider under your finger): it's one picture sent to the GPU each time
const LOOK_AGAIN = 400, PAINT_MS = 30;
// GLASS's own lens a metre off: half its width, and half its height over the view's shape (windshield.js viewLatFocal,
// viewFocal: they aren't the same scale, so a height draws at 0.72 of a width). USE_LENS is the zoom you use it through.
const HALF_W = 1.15 / 0.82, HALF_H = 1200 / 560 / 1.1, USE_LENS = 1.5;
// how much more than the glass the view takes in while you use it: a small one (a phone) is nearly all glass, to be read
const ROUND_IT = 1.2, ROUND_SMALL = 1.05, SMALL_PX = 700;
// how long each one is shown while nobody's using it, and how long the lean in and back out take, ms
const SHOW_MS = 7000, LEAN_IN = 750, LEAN_OUT = 480;
// after a sale, when to read the lists again: the second look is for a slow line
const LOOKS = [1000, 2600];
// how long after you leave the service page a bay the server was still sending mustn't open it again, ms
const STRAY_MS = 4000;
// the way each wall is from the middle of the room, in u and v (left is -u, front is v = 0)
const OUT = { front: [0, -1], back: [0, 1], left: [-1, 0], right: [1, 0] };
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * What a display with no stand by it (a roof pad, a terminal: `desk`) offers for one of yours, the one Enter presses
 * first. `kiosk` is the room's `flags.room.kiosk`.
 */
export function deskActs(it, kiosk) {
  const service = { id: 'service', label: 'SERVICE' };
  // one waiting somewhere else, a dealer's delivery roof: the screen sends you to the lift
  if (it.away) return it.go ? [{ id: 'go', label: 'TO THE LIFT', main: true, cmd: it.go }] : [];
  // a pad with a garage under it: down there she's brought up first, and up here she can be sent down (`move`, the
  // garage terminal's own verb: plugins/flight hangars.js garageRow)
  const move = it.move && { id: 'move', label: it.move.label, cmd: it.move.cmd };
  if (it.below) return move ? [{ ...move, main: true }, service] : [{ ...service, main: true }];
  const rest = move ? [move] : [];
  return kiosk?.fly ? [{ id: 'fly', label: 'FLY', main: true, cmd: `hangaract launch ${it.id}` }, ...rest, service] : [{ ...service, main: true }, ...rest];
}
/**
 * And one of an open deck's (`from: 'deck'`, a ship's pad): nothing under it and no lift, so whichever's stood on it can be
 * flown from here, and another takes its place once it's moved off. `lf` is what's on the pad now.
 */
export function padActs(it, lf) {
  const service = { id: 'service', label: 'SERVICE' };
  if (lf && String(lf.id) === String(it.id) && lf.mine) return [{ id: 'fly', label: 'FLY', main: true, cmd: `hangaract launch ${it.id}` }, { id: 'down', label: 'MOVE HER OFF', cmd: 'callup back' }, service];
  return lf ? [{ ...service, main: true }] : [{ id: 'up', label: 'ONTO THE PAD', main: true, cmd: `callup ${it.id}` }, service];
}
/** What the page a sale ends on offers: away from the screen first, then the way to it (`acts`: what's offered for that one). */
export const soldActs = (acts) => [{ id: 'done', label: 'DONE', main: true }, ...acts.filter((a) => a.cmd).map((a) => ({ ...a, main: false }))];
/** Where one of yours is, on that display. */
export const deskWhere = (it, kiosk) => it.away || it.where || kiosk?.kept || 'In the hangar';

/**
 * The display of one open room. `project(p, w, h)` is the renderer's; `send(cmd)` types a verb; `walker()` is
 * where you stand, [u, v], or null; `onUse()` is a click on the glass from where you stand (F is the card's).
 */
export function createHangarKiosk({ host, project, send, walker, onUse = null }) {
  ensureStyles();
  const page = document.createElement('div');
  // hud-keep: its buttons are the picture's own, so big screen's allow-list (bigscreen.js) must let them through
  page.className = 'hk-page hud-keep'; page.style.display = 'none';
  page.style.width = SCREEN_W + 'px'; page.style.height = SCREEN_H + 'px';
  page.setAttribute('role', 'group'); page.setAttribute('aria-label', 'The sales screen');
  // what a screen reader is told as the page changes
  const said = document.createElement('p');
  said.className = 'hk-said'; said.setAttribute('aria-live', 'polite');
  const keys = document.createElement('div');
  page.append(said, keys);
  host.appendChild(page);

  const screen = createKioskScreen();
  let L = null, V = null, K = null, G = null, decal = null, fetched = false, ready = false, shown = false;
  let lastPaint = -1e9, dirty = true, craft = null, craftKey = '', warming = 0, laid = null, held = null, session = null, showAt = 0, sale = null, timers = [];
  // what the page is on: which list, which of it, the question it's asking, and what it last did
  // (`sold`: what you've just bought or hired, { name, tail, paid, kind }, while its page is up)
  const S = { tab: 'mine', idx: 0, ask: null, note: null, sold: null, hot: null, using: false, typing: null };
  // whether what's lit was reached with the keys: Enter presses that, and never what the pointer happens to rest on
  let hotKeys = false, ptr = '', shutAt = -1e9;
  // the service desk: which of your aircraft is on it, and what you're doing to her
  const svc = createKioskService({ send, mesh: (c) => (c && ready ? meshParams(meshIdFor(c.class, armedOf(c))) : null),
    closed: ({ note, changed, id }) => {
      S.note = note; S.tab = 'mine';
      const i = (V?.mine || []).findIndex((x) => String(x.id) === String(id));
      if (i >= 0) S.idx = i;   // the one you had on the bench
      light(null); shutAt = performance.now(); dirty = true;
      if (changed) later(() => send('callup list'), 250);   // her new colours, or one fewer
    } });
  const light = (id, keys = false) => { S.hot = id; hotKeys = keys; dirty = true; };

  const list = () => (S.tab === 'shop' ? V?.shop : V?.mine) || [];
  const item = () => { const a = list(); if (a.length) S.idx = ((S.idx % a.length) + a.length) % a.length; return a[S.idx] || null; };
  const step = (d) => { S.idx += d; S.ask = null; S.note = null; S.sold = null; };
  const goTab = (t) => { if (t === 'shop' && !V?.shop?.length) return; S.tab = t; S.idx = 0; S.ask = null; S.note = null; S.sold = null; };
  const later = (fn, ms) => { timers.push(setTimeout(fn, ms)); };

  // what the one you're looking at offers, in the order it's drawn: the first is the one Enter presses
  function acts() {
    const it = item();
    if (S.ask) return [{ id: 'yes', label: S.ask.yes, main: true }, { id: 'no', label: 'NO' }];
    if (sale || !it) return !it && !sale && S.tab === 'mine' && V?.shop?.length ? [{ id: 'tab:shop', label: 'SEE WHAT\'S FOR SALE', main: true }] : [];
    const money = (n) => Number(n).toLocaleString() + '₵';
    if (S.tab === 'shop') {
      return [
        it.cmd && { id: 'buy', label: 'BUY', price: money(it.price), main: true, off: !it.afford, cmd: it.cmd },
        it.rentCmd && { id: 'rent', label: 'HIRE', price: `${money(it.rent)} AN HOUR`, off: !it.affordRent, cmd: it.rentCmd },
      ].filter(Boolean);
    }
    if (S.sold) return soldActs(it.go ? [{ id: 'go', label: 'TO THE LIFT', cmd: it.go }] : mineActs(it));
    return mineActs(it);
  }
  function mineActs(it) {
    // (a car park's are down there on a ticket, and go up and down by its own verb and never by `callup`)
    if (V?.desk || it.ticket) return deskActs(it, K);
    const lf = V?.lift || null;
    if (V?.from === 'deck') return padActs(it, lf);
    const service = { id: 'service', label: 'SERVICE' };
    const out = lf && String(lf.id) === String(it.id), deck = V?.from === 'below';   // (a tug brings one out where there's no floor lift)
    if (out && lf.down == null && lf.mine) return [{ id: 'down', label: deck ? 'SEND HER DOWN' : 'SEND HER BACK', main: true, cmd: 'callup back' }, service];
    return [...(lf ? [] : [{ id: 'up', label: deck ? 'BRING HER UP' : 'BRING HER OUT', main: true, cmd: `callup ${it.id}` }]), service];
  }
  // where one of yours is, in the page's words
  function whereIs(it) {
    const lf = V?.lift || null;
    if (V?.desk || it.ticket) return deskWhere(it, K);
    if (V?.from === 'deck') return lf && String(lf.id) === String(it.id) ? 'On the pad' : 'Lashed down beside the pad';
    const deck = V?.from === 'below';
    if (lf && String(lf.id) === String(it.id)) return lf.down != null ? (deck ? 'Going down' : 'Going back') : 'On the floor';
    return lf ? (deck ? 'The lift is in use' : 'There\'s one on the floor') : deck ? 'Parked below' : 'In the far bay';
  }

  // and how to get to it from here: the server's words, or what's at this display
  const wayTo = (it) => it.how || (V?.desk || (it.ticket && !it.below) ? (K?.fly ? 'It\'s here on the pad. FLY puts you in the seat.' : '') : V?.from === 'deck' ? (!V.lift ? 'ONTO THE PAD puts it out to fly.' : String(V.lift.id) === String(it.id) ? 'FLY puts you in the seat.' : 'Move the one on the pad off, and this one can go out.') : V?.lift ? 'Send back the one on the floor, and this one can come out.' : V?.from === 'below' ? 'BRING HER UP raises it onto this floor.' : 'BRING HER OUT has it towed onto this floor.');

  function back() { if (svc.back()) light(null); else svc.shut(); }
  function press(id) {
    if (svc.on) {
      if (id === 'back') back();
      else { const was = svc.asking; svc.press(id); if (svc.asking && !was) light('no', true); }   // (a question opens on NO)
      dirty = true;
      return;
    }
    const a = acts().find((x) => x.id === id);
    if (id === 'prev') step(-1);
    else if (id === 'next') step(1);
    else if (id === 'leave' || id === 'done') session?.leave();
    else if (id.startsWith('tab:')) goTab(id.slice(4));
    else if (id.startsWith('at:')) { S.idx = +id.slice(3); S.ask = null; S.note = null; }
    else if (!a || a.off) return;
    else if (id === 'service') { const it = item(); if (it) { S.note = null; light(null); svc.open(it.id); } }
    else if (id === 'no') S.ask = null;
    else if (id === 'yes') { const q = S.ask; S.ask = null; deal(q); }
    else if (id === 'buy' || id === 'rent') {
      const it = item();
      S.note = null;
      S.ask = { cmd: a.cmd, name: it.name, kind: id, paid: a.price, yes: id === 'buy' ? 'YES, BUY IT' : 'YES, HIRE IT',
        text: id === 'buy' ? `Buy the ${it.name} for ${a.price}?` : `Hire the ${it.name} at ${a.price.toLowerCase()}?` };
    } else {
      // the rest happen out in the room, so you're stepped back to see them
      const cmd = a.cmd;
      if (session) session.leave(() => send(cmd)); else send(cmd);
    }
    dirty = true;
  }
  // a sale or a hire: the verb goes, and it's called done when there's one more of yours here than there was
  function deal(q) {
    sale = { ...q, had: new Set((V?.mine || []).map((x) => String(x.id))), looks: 0 };
    send(q.cmd);
    for (const ms of LOOKS) later(() => { if (sale) { sale.looks++; send('callup list'); } }, ms);
    later(() => { if (sale) { S.note = { bad: true, text: `The ${sale.name} didn't go through. The log says why.` }; sale = null; dirty = true; } }, LOOKS[LOOKS.length - 1] + 1800);
  }
  function settle() {
    if (!sale?.looks) return;
    const i = (V?.mine || []).findIndex((x) => !sale.had.has(String(x.id)));
    if (i < 0) return;
    S.tab = 'mine'; S.idx = i;
    // the page that says so, if you're still at the screen to read it
    if (S.using) { S.sold = { name: sale.name, tail: V.mine[i].name, paid: sale.paid, kind: sale.kind }; S.note = null; light(null); }
    else S.note = { text: sale.kind === 'buy' ? `Sold. The ${sale.name} is yours.` : `Hired. The ${sale.name} is out in your name.` };
    sale = null;
  }

  // the glass's corners in the room, top left first as you read it, and the way it faces
  function measure() {
    if (!K || !L) return null;
    const [u, v] = K.at, N = OUT[K.face] || OUT.back, A = [-N[1], N[0]], hw = GLASS_W / 2;
    // the glass stands a hand in front of the post, toward where it faces
    const P = (a, y, n = 0.08) => L.world(u + N[0] * n + A[0] * a, v + N[1] * n + A[1] * a, y);
    const mid = P(0, (GLASS_Y0 + GLASS_Y1) / 2), out = P(0, (GLASS_Y0 + GLASS_Y1) / 2, 1.08);
    return { u, v, N, A, mid, front: (d) => mid.map((c, i) => c + (out[i] - c) * d), n3: [out[0] - mid[0], 0, out[2] - mid[2]],
      card: [P(hw, GLASS_Y1), P(-hw, GLASS_Y1), P(-hw, GLASS_Y0), P(hw, GLASS_Y0)] };   // (+A is your left, stood facing it)
  }

  function load(Lnew, vehicles) {
    if (Lnew) {
      L = Lnew; K = L.spec?.stand?.kiosk || L.spec?.kiosk || null; fetched = false;
      G = measure();
      decal = G ? { key: 'holo:kiosk' + (++KIOSKS), src: screen.canvas, oneSided: true, holo: 1, opaque: true, quad: G.card, n: G.n3, fresh: true } : null;
      if (L.solid) {
        for (let i = L.solid.length - 1; i >= 0; i--) if (L.solid[i]._hoist === 'kiosk') L.solid.splice(i, 1);
        if (K) { const q = [K.at[0] - 0.45, K.at[0] + 0.45, K.at[1] - 0.45, K.at[1] + 0.45]; q._hoist = 'kiosk'; L.solid.push(q); }
      }
    }
    if (vehicles !== undefined) {
      const first = !V?.shop && !V?.mine?.length, at = V && item()?.id;
      V = vehicles;
      // the same one stays up when the list comes back in another order, or shorter
      const i = at == null ? -1 : list().findIndex((x) => String(x.id) === String(at));
      if (i >= 0) S.idx = i;
      settle();
      // a dealer's floor opens on what it sells; a hangar on what you keep there, if you keep anything
      if (first && !S.using && V?.shop?.length && (V.desk || !V.mine?.length)) S.tab = 'shop';
      dirty = true;
    }
    if (K && !ready) loadAircraft3d().then(() => { ready = true; dirty = true; }).catch(() => {});
  }

  // the pedestal and the glass's frame, into the room's batch: a weighted foot, a raked post, a steel bezel
  function into(b) {
    if (!L || !G) return;
    const { u, v, N, A } = G;
    const up = [0, 1, 0], uv = [0, 0];
    const box = (a0, a1, n0, n1, y0, y1, col, mat = MAT.SATIN) => {
      const P = (a, n, y) => L.world(u + A[0] * a + N[0] * n, v + A[1] * a + N[1] * n, y);
      const c = [[a0, n0], [a1, n0], [a1, n1], [a0, n1]];
      const top = c.map(([a, n]) => P(a, n, y1)), bot = c.map(([a, n]) => P(a, n, y0));
      for (const i of [0, 1, 2, 0, 2, 3]) vtx(b, top[i], up, uv, col, mat);
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4, e = [bot[j][0] - bot[i][0], 0, bot[j][2] - bot[i][2]], l = Math.hypot(e[0], e[2]) || 1, n = [e[2] / l, 0, -e[0] / l];
        for (const p of [bot[i], bot[j], top[j], bot[i], top[j], top[i]]) vtx(b, p, n, uv, col, mat);
      }
    };
    const steel = lin('#2c3036'), edge = lin('#8a929a');
    box(-0.42, 0.42, -0.36, 0.3, 0, 0.12, steel, MAT.PLATE);          // the foot
    box(-0.1, 0.1, -0.12, 0.04, 0.12, GLASS_Y0, steel);              // the post
    box(-GLASS_W / 2 - 0.05, GLASS_W / 2 + 0.05, -0.02, 0.06, GLASS_Y0 - 0.06, GLASS_Y1 + 0.06, edge, MAT.METAL);   // the bezel
    box(-GLASS_W / 2, GLASS_W / 2, 0.06, 0.075, GLASS_Y0, GLASS_Y1, lin('#05080b'), MAT.GLOSS);   // the dark glass the picture lies on
    // a lit strip along the foot, so the thing reads from across the floor
    box(-0.4, 0.4, 0.3, 0.32, 0.03, 0.07, lin('#29e6ff'), MAT.GLOSS);
    b.lights = (b.lights || []).concat([{ p: L.world(u + N[0] * 0.5, v + N[1] * 0.5, 1.6), c: [0.2, 0.75, 0.95], r: 3 }]);
  }

  // the buttons over the picture, where the canvas says each one was drawn, and the bars and the fields as the real
  // things. Each is kept while the page still has it: one made again under your finger drops the bar you're dragging
  const els = new Map(), WHOLE = [{ id: 'use', x: 0, y: 0, w: SCREEN_W, h: SCREEN_H, label: 'Use the sales screen' }];
  function syncKeys() {
    const hits = S.using ? screen.hits : WHOLE;
    if (hits === laid) return;
    laid = hits;
    const live = new Set(hits.map((h) => h.id));
    // ⚠ A BUTTON THAT GOES WHILE IT HAS THE FOCUS HANDS IT TO THE PAGE. Dropped, a dialog closing over the screen gave the
    // focus to the command box (a11y-focus.js), which then had every key, Esc too: there was no leaving (2026-12-28)
    const mine = S.using && els.size && [...els.values()].includes(document.activeElement);
    for (const [id, b] of els) if (!live.has(id)) { b.remove(); els.delete(id); }
    if (mine && !page.contains(document.activeElement)) page.focus({ preventScroll: true });
    for (const h of hits) {
      const kind = h.kind || 'button';
      let b = els.get(h.id);
      if (b && b.type !== kind) { b.remove(); b = null; }
      if (!b) { b = document.createElement(kind === 'button' ? 'button' : 'input'); b.type = kind; b.dataset.id = h.id; els.set(h.id, b); keys.append(b); }
      b.tabIndex = S.using ? 0 : -1; b.disabled = !!h.off;
      b.setAttribute('aria-label', h.label);
      b.style.cssText = `left:${h.x}px;top:${h.y}px;width:${h.w}px;height:${h.h}px`;
      if (kind === 'range') { b.min = h.min; b.max = h.max; b.step = h.step; if (held !== h.id) b.value = h.value; if (h.says) b.setAttribute('aria-valuetext', h.says); }
      else if (kind === 'text') { b.maxLength = h.max; b.autocomplete = 'off'; b.spellcheck = false; if (b.value !== h.value) b.value = h.value; }
    }
    // in the order they're read, for the Tab key; never while one of them is in your hand
    if (held || S.typing) return;
    let at = keys.firstChild;
    for (const h of hits) { const b = els.get(h.id); if (b === at) at = at.nextSibling; else { const f = document.activeElement === b; keys.insertBefore(b, at); if (f) b.focus({ preventScroll: true }); } }
  }
  page.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    e.stopPropagation();
    if (b.dataset.id === 'use') onUse?.(); else press(b.dataset.id);
  });
  page.addEventListener('input', (e) => {
    const b = e.target, id = b.dataset?.id;
    if (!id || !svc.on) return;
    e.stopPropagation();
    if (b.type === 'range') { svc.slide(id, b.value); light(id); }
    else { const v = svc.typed(id, b.value); if (v !== b.value) b.value = v; dirty = true; }
  });
  page.addEventListener('focusin', (e) => { const t = e.target.type === 'text' ? e.target.dataset.id : null; if (t !== S.typing) { S.typing = t; dirty = true; } });
  page.addEventListener('focusout', () => { if (S.typing) { S.typing = null; dirty = true; } });
  page.addEventListener('pointerdown', (e) => { held = e.target.type === 'range' ? e.target.dataset.id : null; });
  for (const t of ['pointerup', 'pointercancel']) page.addEventListener(t, () => { held = null; });
  // (the page changing under a pointer that hasn't moved isn't you pointing at something)
  const hot = (e) => { const at = e.clientX + ',' + e.clientY; if (at === ptr) return; ptr = at; const id = e.target.closest?.('[data-id]')?.dataset.id || null; if (id !== S.hot) light(id); };
  page.addEventListener('pointerover', hot);
  page.addEventListener('pointerleave', () => { if (!hotKeys && S.hot) light(null); });
  // the keys' way round the page: the nearest one that way, from the one that's lit
  function walk(dx, dy) {
    // (a question has its two answers and nowhere else to go)
    const all = screen.hits.filter((h) => !h.off && (svc.asking ? h.id === 'yes' || h.id === 'no' : h.id !== 'leave' && !/^pick:.*:back$/.test(h.id))), cur = all.find((h) => h.id === S.hot);
    if (!cur) { light((svc.asking ? all.find((h) => h.id === 'no') : all.find((h) => h.x >= PANEL.x - 4 && h.y > STAGE_TOP) || all[0])?.id || null, true); return; }
    let best = null, least = Infinity;
    for (const h of all) {
      if (h === cur) continue;
      const cx = h.x + h.w / 2 - cur.x - cur.w / 2, cy = h.y + h.h / 2 - cur.y - cur.h / 2;
      if (dx ? cx * dx < 6 : cy * dy < 6) continue;
      const gx = Math.max(0, h.x - cur.x - cur.w, cur.x - h.x - h.w), gy = Math.max(0, h.y - cur.y - cur.h, cur.y - h.y - h.h);
      const d = dx ? gx + gy * 4 + Math.abs(cy) * 0.2 : gy + gx * 4 + Math.abs(cx) * 0.2;
      if (d < least) { least = d; best = h; }
    }
    if (best) light(best.id, true);
  }
  // a press on the glass is the glass's: it mustn't also turn your head or pick out what's behind it
  // a key pressed with the mouse doesn't take the keyboard with it, or Enter would press that one again and not the lit one
  page.addEventListener('mousedown', (e) => { if (S.using && e.target.closest?.('button')) { e.preventDefault(); page.focus({ preventScroll: true }); } });
  for (const t of ['pointerdown', 'mousedown', 'touchstart']) page.addEventListener(t, (e) => e.stopPropagation(), { passive: true });

  // the machine on the turntable, for the room to turn (freelook-view.js owHoistTick `craftLive`): made again only when
  // it's another one or another paint
  function stage(it, top) {
    const key = it?.look && ready && G ? JSON.stringify([it.look, top]) : '';
    if (key === craftKey) return;
    const same = craft && key && craft.id === String(it.id) + it.look.cls;
    craftKey = key;
    if (!key) { craft = null; return; }
    let m = null;
    try { m = craftMesh(it.look); } catch (e) { console.warn('[kiosk] no model for', it.look.cls, e?.message); }
    if (!m) { craft = null; return; }
    const c = G.card, px = GLASS_W / SCREEN_W, sub = (a, b) => a.map((q, i) => q - b[i]), unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((q) => q / l); };
    const right = unit(sub(c[1], c[0])), up = unit(sub(c[0], c[3])), T = (performance.timeOrigin + performance.now()) / 1000;
    const { cx, cy, w, h } = CRAFT_BOX;
    craft = { ...m, id: String(it.id) + it.look.cls, ver: (craft?.ver || 0) + 1, acc: screen.accent(),
      o: c[0].map((q, i) => q + right[i] * cx * px - up[i] * cy * px), r: right.map((q) => q * w / 2 * px), u: up.map((q) => q * h / 2 * px), n: unit(G.n3),
      // the stage on the page: under the head, over the keys, left of what it says
      stage: [-cx / (w / 2), (664 - cx) / (w / 2), (cy - 540) / (h / 2), (cy - top) / (h / 2)],
      spin: 0.6, yaw: 0, at: same ? craft.at : T };
  }
  // the shapes either side of the one on show, one an idle moment, so going to the next never waits for it
  function warm() {
    if (warming || !ready) return;
    const all = [...list(), ...(V?.mine || []), ...(V?.shop || [])], next = [all[S.idx + 1], all[S.idx - 1], ...all].find((x) => x?.look && !craftReady(x.look));
    if (!next) return;
    const go = () => { warming = 0; try { craftWarm(next.look); } catch { next.look = null; } };
    warming = globalThis.requestIdleCallback ? requestIdleCallback(go, { timeout: 1500 }) : setTimeout(go, 60);
  }

  function paint(now) {
    const v = svc.on ? svc.view() : null, m = v ? svc.look() : null, it = v ? m && { id: m.id, name: v.tail, look: m.look } : item();
    const sold = !v && S.sold && it ? { ...S.sold, where: whereIs(it), how: wayTo(it) } : null;
    screen.paint({ now, ...(v ? { svc: v, typing: S.typing } : null), ...(sold ? { sold } : null), tab: S.tab, idx: S.idx, list: list(), item: it, mine: V?.mine?.length || 0, shop: V?.shop || [],
      label: K?.label || (V?.desk ? 'TERMINAL' : 'HANGAR'), where: !v && S.tab === 'mine' && it ? whereIs(it) : null,
      acts: v ? v.acts : acts(), ask: v ? null : S.ask, note: v ? null : S.note, busy: sale ? (sale.kind === 'buy' ? 'Signing the papers' : 'Finding the keys') : null,
      reading: !fetched || !V || (!V.shop && !V.mine?.length && now - fetched < 1500), hot: S.hot, using: S.using }) && decal && (decal.fresh = true);
    // (after the page is painted, not before: a question lights its NO, which wasn't on the page till now)
    if (hotKeys && S.hot && !screen.hits.some((h) => h.id === S.hot)) { S.hot = null; dirty = true; }
    const line = sold ? `${sold.kind === 'buy' ? 'Sold' : 'Hired'}. The ${sold.name} is ${sold.kind === 'buy' ? 'yours' : 'out in your name'}. ${sold.where}. ${sold.how}` : v ? v.line?.text || `${v.tail || ''}, service` : S.ask?.text || S.note?.text || (S.using && it ? `${it.name}${S.tab === 'mine' ? `, ${whereIs(it)}` : ''}` : '');
    if (said.textContent !== line) said.textContent = line;
    stage(it, v ? STAGE_TOP : 86);
  }

  /** Each frame: read the field the first time you come near, paint the picture, and lay its buttons over it. */
  function frame(now = performance.now()) {
    const at = G && V ? walker() : null;
    const du = at ? at[0] - G.u : 0, dv = at ? at[1] - G.v : 0, dist = at ? Math.hypot(du, dv) : Infinity;
    if (!at || dist > SEEN) { hide(); return; }
    if (svc.on && svc.tick(now)) dirty = true;
    if (!fetched && dist < FETCH) { fetched = now || 1; send('callup list'); }
    // nobody using it: it goes through what's for sale on its own
    if (!S.using && !sale && dist > REACH && S.tab === 'shop' && now - showAt > SHOW_MS) { if (showAt) step(1); showAt = now; }
    if (S.using || dist <= REACH) showAt = now;
    if (S.using || du * G.N[0] + dv * G.N[1] > 0) {   // from behind there's nothing to paint
      if (now - lastPaint >= (dirty ? PAINT_MS : LOOK_AGAIN)) { lastPaint = now; dirty = false; paint(now); }
      if (dist < FETCH) warm();
    }
    syncKeys();
    lay(now, dist, du * G.N[0] + dv * G.N[1] > 0.1);
  }
  let quad = null;   // the glass's corners on the view, px, while its buttons are up
  function hide() { quad = null; if (shown) { page.style.display = 'none'; shown = false; } }
  function lay(now, dist, front) {
    const w = host.clientWidth, h = host.clientHeight;
    let m = null, at = null;
    if ((S.using || (front && dist <= REACH)) && w && h) {
      const q = G.card.map((p) => project(p, w, h));
      if (q.every(Boolean)) {
        let pts = q.map((p) => [p.x, p.y]);
        const area = pts.reduce((s, p, i) => { const nx = pts[(i + 1) % 4]; return s + p[0] * nx[1] - nx[0] * p[1]; }, 0);
        if (area < 0) pts = [pts[1], pts[0], pts[3], pts[2]];
        if (pts.every((p) => Math.abs(p[0]) < 6 * w + 2000 && Math.abs(p[1]) < 6 * h + 2000)) { m = quadMatrix(SCREEN_W, SCREEN_H, pts); at = pts; }
      }
    }
    if (!m) { hide(); return; }
    quad = at;
    if (!shown) { page.style.display = ''; shown = true; if (S.using) page.focus({ preventScroll: true }); }
    // ⚠ WALKING, THE MOUSE GOES THROUGH TO THE VIEW. The one button over the whole glass took the wheel, so close to it
    // you couldn't zoom back out, and it took a drag to look away as a click and leant you in again. A click on the
    // glass is the view's own (freelook-view.js owClick asks `over`); a finger has no such click, so it keeps the button.
    const ev = S.using || freeCamTouchUI() ? '' : 'none';
    if (page.style.pointerEvents !== ev) page.style.pointerEvents = ev;
    page.style.transform = m;
  }
  /** Whether a point in the window is on the glass, from where you stand near it: a click there uses it. */
  function over(x, y) {
    if (S.using || session || !shown || !quad) return false;
    const r = host.getBoundingClientRect(), px = x - r.left - host.clientLeft, py = y - r.top - host.clientTop;
    const side = quad.map((p, i) => { const q = quad[(i + 1) % 4]; return (q[0] - p[0]) * (py - p[1]) - (q[1] - p[1]) * (px - p[0]); });
    return side.every((v) => v >= 0) || side.every((v) => v <= 0);
  }

  /**
   * Whether you're stood at the glass and looking its way: `at` where you stand and `ahead` a step the way you look,
   * both [u, v].
   */
  function faced(at, ahead) {
    if (!G || !V || session || !at || !ahead) return false;
    const du = G.u - at[0], dv = G.v - at[1], d = Math.hypot(du, dv);
    if (d > REACH || -(du * G.N[0] + dv * G.N[1]) < 0.2) return false;
    const fu = ahead[0] - at[0], fv = ahead[1] - at[1], fl = Math.hypot(fu, fv) || 1;
    return d > 0 && (fu * du + fv * dv) / (fl * d) > 0.7;
  }

  /**
   * Use it: you lean in from `from` (a shot: { eye, yaw, pitch, fov }) until the glass fills the view. The answer is a
   * session freelook-view.js runs as it runs the podium's (owMorphTick): frame(now) → { cam }, on, close(). `done()`
   * is called once you're back where you stood. `tab` opens it on that list; `service` on the service page, for that one
   * of yours (true: whichever is first).
   */
  function use({ from, tab = null, service = null, done = null }) {
    if (!G || !V || session) return null;
    S.using = true; S.ask = null; S.note = null; S.sold = null;
    page.dataset.escFirst = '';   // Esc is this screen's before it's big screen's (bigscreen.js)
    // the keys are the screen's from here, so nothing else on the page keeps the focus (the command box had it)
    page.tabIndex = -1; document.activeElement?.blur?.(); page.focus({ preventScroll: true });
    if (tab) goTab(tab);
    if (service) desk(service === true ? null : service);
    // (and asked again when it came back empty: the line was down the first time)
    if (!fetched || (!V.shop?.length && !V.mine?.length)) { fetched = performance.now(); send('callup list'); }
    // (`lens`: how wide the shot is now, degrees across: in from the one you were looking through, out to the plain one)
    const PLAIN = 72;
    let phase = 'in', t0 = performance.now(), after = null, ended = false, k = 0, kFrom = 0, lens = from.fov || PLAIN, hOut = lens;
    const yaw1 = Math.atan2(-G.n3[0], -G.n3[2]);
    const turn = (((yaw1 - from.yaw) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
    const took = new Set();
    const onKey = (e) => {
      if (ended || e.ctrlKey || e.metaKey || e.altKey) return;
      const field = e.target?.closest?.('input, textarea, select, [contenteditable="true"]'), own = field && page.contains(field) ? field : null;
      if (document.querySelector('.confirm-window') || activeModal()) return;
      // the command box has its own keys while you're in it, but Esc with nothing typed is still the way out of here
      if (field && !own && !(e.key === 'Escape' && !field.value)) return;
      // a line you're typing on the glass has the keys, till Enter or Esc
      if (own?.type === 'text') { if (e.key === 'Enter' || e.key === 'Escape') { own.blur(); e.preventDefault(); } e.stopPropagation(); return; }
      const c = e.key.length === 1 ? e.key.toLowerCase() : e.key, main = svc.on ? null : acts().find((a) => a.main && !a.off);
      // a button you've tabbed to is pressed by its own Enter or Space
      if ((c === 'Enter' || c === ' ') && e.target?.closest?.('.hk-page button')) return;
      let used = true;
      if (phase === 'out') used = /^(w|a|s|d|e|f|q|c| |Arrow\w+|Enter|Escape)$/.test(c);
      else if (svc.on) used = serviceKey(c, e.repeat);
      else if (c === 'ArrowLeft' || c === 'a') { if (!S.sold) step(-1); }
      else if (c === 'ArrowRight' || c === 'd') { if (!S.sold) step(1); }
      else if (c === 'f') { if (!e.repeat && !S.ask) leave(); }   // the key that put you here
      else if (c === 'q' || c === 'e' || c === 'ArrowUp' || c === 'ArrowDown' || c === 'w' || c === 's') goTab(S.tab === 'shop' ? 'mine' : 'shop');
      else if (c === 'Enter') { if (!e.repeat && main) press(main.id); }
      else if (c === 'h') { if (acts().some((a) => a.id === 'rent')) press('rent'); }
      else if (c === 'Escape') { if (S.ask) S.ask = null; else leave(); }
      else used = /^[a-z0-9 ]$/.test(c);   // and nothing else of the walk's while you're at it
      if (used) { took.add(e.key.toLowerCase()); dirty = true; e.preventDefault(); e.stopPropagation(); }
    };
    function serviceKey(c, again) {
      const x = c === 'ArrowLeft' || c === 'a' ? -1 : c === 'ArrowRight' || c === 'd' ? 1 : 0, y = c === 'ArrowUp' || c === 'w' ? -1 : c === 'ArrowDown' || c === 's' ? 1 : 0;
      if (x) { if (svc.asking || !svc.nudge(S.hot, x)) walk(x, 0); }
      else if (y) { if (!svc.asking) walk(0, y); }
      else if (c === 'q' || c === 'e') { svc.goTo(c === 'e' ? 1 : -1); light(null); }
      else if (c === 'Escape') { if (!again) back(); }
      else if (c === 'Enter') {
        if (again) return true;
        const h = hotKeys && screen.hits.find((q) => q.id === S.hot && !q.off);
        if (h?.kind === 'text') els.get(h.id)?.focus({ preventScroll: true });
        else if (h) press(h.id);
        else if (!svc.asking) { const a = svc.view().acts.find((q) => q.main && !q.off); if (a) press(a.id); }
      } else return /^[a-z0-9 ]$/.test(c);
      return true;
    }
    // (only the key-ups of keys it took, so one held down before you leaned in still lets go)
    const onKeyUp = (e) => { if (took.delete(e.key.toLowerCase())) e.stopPropagation(); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKeyUp, true);
    function leave(then = null) {
      if (phase === 'out') return;
      svc.shut();
      after = then; phase = 'out'; t0 = performance.now(); kFrom = k; hOut = lens;
      S.using = false; S.ask = null; S.sold = null; S.hot = null; showAt = t0; dirty = true;
      letGo();
    }
    // the screen gives the page back its focus and its Esc
    function letGo() { delete page.dataset.escFirst; if (page.contains(document.activeElement)) document.activeElement.blur(); }
    function close() {
      if (ended) return;
      svc.shut(); letGo();
      ended = true; session = null; S.using = false; S.ask = null; S.sold = null; S.hot = null;
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKeyUp, true);
    }
    function cam() {
      // square on, near enough that the whole glass and a little of its bezel fill the view
      const asp = (host.clientWidth || 4) / (host.clientHeight || 3);
      const d = Math.max(GLASS_W / 2 / HALF_W, (GLASS_Y1 - GLASS_Y0) / 2 * asp / HALF_H) * USE_LENS * (host.clientWidth < SMALL_PX ? ROUND_SMALL : ROUND_IT), to = G.front(d);
      // ⚠ THE LENS IS THE SHOT'S OWN, never yours times it: you'd wheeled in to read the glass, and leaning in then put a
      // corner of it over the whole view, with its way out off the edge (2026-12-28). freelook-view.js owMorphTick, `whole`.
      const h0 = from.fov || PLAIN, hf = 2 * Math.atan(Math.tan(PLAIN * Math.PI / 360) / USE_LENS) * 180 / Math.PI;
      lens = phase === 'out' ? hOut + (PLAIN - hOut) * (kFrom ? 1 - k / kFrom : 1) : h0 + (hf - h0) * k;
      return { eye: from.eye.map((c, i) => c + (to[i] - c) * k), yaw: from.yaw + turn * k, pitch: (from.pitch || 0) * (1 - k), hfov: lens };
    }
    session = {
      get on() { return !ended; },
      phase: 'screen',
      frame(now) {
        k = phase === 'in' ? ease((now - t0) / LEAN_IN) : kFrom * (1 - ease((now - t0) / LEAN_OUT));
        if (phase === 'out' && now - t0 >= LEAN_OUT) { close(); done?.(); after?.(); return {}; }
        return { cam: cam() };
      },
      self: () => null,
      leave, close,
    };
    dirty = true;
    return session;
  }

  // the service page, for one of yours, or the lists when there's nothing of yours to put on it
  function desk(want) { light(null); svc.open(want, { fresh: !!bayAt && performance.now() - bayAt < 1500 }); if (bayAt && !svc.craft && !want) svc.shut(); }
  let bayAt = 0;

  return {
    load, into, frame, faced, over, use,
    /**
     * The bay as the server has it (`hangar_bay_open`): the service page's numbers. True when it was asked for by name
     * (`hangar`, `view <one>`) and nobody's at the service page, so it's to be opened on it. `again`: it's the same asking,
     * after the room was sent a second time, so it isn't a stray one.
     */
    bay(d, again = false) { bayAt = performance.now(); const was = svc.on; svc.data(d); dirty = true; return !was && !d?.refreshOnly && !d?.arrived && (again || performance.now() - shutAt > STRAY_MS); },
    /** Open the service page: from where you lean, or straight away if you're leant in. */
    service(want = null) { if (session && !svc.on) { desk(want); dirty = true; } },
    /** A line the server said: what a job at the service page came to. */
    says(html) { if (svc.on) { svc.said(html); dirty = true; } },
    get used() { return !!session; },
    /** The lit glass, for the room (gl/interiors.js `holo`): null in a room with no display, or before its first picture. */
    decals: () => (decal && V && screen.painted ? [decal] : null),
    /** The machine turning on it (gl/kiosk-craft.js), the same object until it's another machine or another paint. */
    craft: () => (V && screen.painted ? craft : null),
    get active() { return !!K; },
    dispose() { session?.close(); for (const t of timers) clearTimeout(t); timers = []; page.remove(); },
  };
}
