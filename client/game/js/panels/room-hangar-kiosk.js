// ROOM · THE HANGAR'S DISPLAY. A pedestal with a glass screen on it, in a hangar, a terminal or a dealer's showroom.
// It shows what the field's dealer sells and your own aircraft kept here, one at a time, turning. Use it (F) and you
// lean in until the glass fills the view, as the In Between's computer does (room-podium.js); Esc steps you back.
//
// ⚠ WHAT YOU SEE IS PART OF THE ROOM. The page is painted on a canvas (hangar-kiosk-screen.js) and laid on the glass as
// a decal (`decals`, gl/interiors.js), with the room's own depth, so a person or a car in front of it covers it. Until
// 2026-12-22 it was a web page bent over the picture, which showed through everything. The page over the glass now is
// only its buttons, unseen, at the places the canvas says they are, for the mouse, touch and a screen reader.
//
// It decides nothing. Every key is a verb a player could type: `callup list` fills it (yours here, and the
// dealer's roster, server/engine/vehicle-stand.js), `callup <id>` brings one up, `callup back` sends it down, and
// a sale is the dealer's own `buy <type>`. The server says what's for sale and whether you can afford it, and a sale
// is only called one when what you own here has grown.
//
// Where it stands is the room's stand's `kiosk` (`flags.room.stand.kiosk`, room-layout.js standSpecOf) or the room's own
// (`flags.room.kiosk`): a spot on the floor and the way its glass faces.
import { loadCss } from '../../../shared/dom.js';
import { loadAircraft3d } from './aircraft3d-lazy.js';
import { quadMatrix } from './room-lock.js';
import { createKioskScreen, SCREEN_W, SCREEN_H } from './hangar-kiosk-screen.js';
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
// pictures a second: while you use it, while you stand near it, and from across the room
const FPS_USE = 24, FPS_NEAR = 15, FPS_FAR = 10;
// and never more than one part in this many of the page's time, for a slow machine: the model is painted face by face on
// the CPU, so it's the coarse one (hangar-kiosk-screen.js)
const REST_NEAR = 4, REST_FAR = 12;
// GLASS's own lens a metre off: half its width, and half its height over the view's shape (windshield.js viewLatFocal,
// viewFocal: they aren't the same scale, so a height draws at 0.72 of a width). USE_LENS is the zoom you use it through.
const HALF_W = 1.15 / 0.82, HALF_H = 1200 / 560 / 1.1, USE_LENS = 1.5;
// how long each one is shown while nobody's using it, and how long the lean in and back out take, ms
const SHOW_MS = 7000, LEAN_IN = 750, LEAN_OUT = 480;
// after a sale, when to read the lists again: the second look is for a slow line
const LOOKS = [1000, 2600];
// the way each wall is from the middle of the room, in u and v (left is -u, front is v = 0)
const OUT = { front: [0, -1], back: [0, 1], left: [-1, 0], right: [1, 0] };
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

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
  let lastPaint = -1e9, cost = 0, hitSig = '', session = null, showAt = 0, sale = null, timers = [];
  // what the page is on: which list, which of it, the question it's asking, and what it last did
  const S = { tab: 'mine', idx: 0, ask: null, note: null, hot: null, using: false };

  const list = () => (S.tab === 'shop' ? V?.shop : V?.mine) || [];
  const item = () => { const a = list(); if (a.length) S.idx = ((S.idx % a.length) + a.length) % a.length; return a[S.idx] || null; };
  const step = (d) => { S.idx += d; S.ask = null; S.note = null; };
  const goTab = (t) => { if (t === 'shop' && !V?.shop?.length) return; S.tab = t; S.idx = 0; S.ask = null; S.note = null; };
  const later = (fn, ms) => { timers.push(setTimeout(fn, ms)); };

  // what the one you're looking at offers, in the order it's drawn: the first is the one Enter presses
  function acts() {
    const it = item(), lf = V?.lift || null;
    if (S.ask) return [{ id: 'yes', label: S.ask.yes, main: true }, { id: 'no', label: 'NO' }];
    if (sale || !it) return !it && !sale && S.tab === 'mine' && V?.shop?.length ? [{ id: 'tab:shop', label: 'SEE WHAT\'S FOR SALE', main: true }] : [];
    const money = (n) => Number(n).toLocaleString() + '₵';
    if (S.tab === 'shop') {
      return [
        it.cmd && { id: 'buy', label: 'BUY', price: money(it.price), main: true, off: !it.afford, cmd: it.cmd },
        it.rentCmd && { id: 'rent', label: 'HIRE', price: `${money(it.rent)} AN HOUR`, off: !it.affordRent, cmd: it.rentCmd },
      ].filter(Boolean);
    }
    const service = { id: 'go', label: 'SERVICE', cmd: 'hangar' };
    if (V?.desk) {
      // one waiting somewhere else, a dealer's delivery roof: the screen sends you to the lift
      if (it.away) return it.go ? [{ id: 'go', label: 'TO THE LIFT', main: true, cmd: it.go }] : [];
      return [{ ...service, main: true }];
    }
    const out = lf && String(lf.id) === String(it.id);
    if (out && lf.down == null && lf.mine) return [{ id: 'down', label: 'SEND HER DOWN', main: true, cmd: 'callup back' }, service];
    return [...(lf ? [] : [{ id: 'up', label: 'BRING HER UP', main: true, cmd: `callup ${it.id}` }]), service];
  }
  // where one of yours is, in the page's words
  function whereIs(it) {
    const lf = V?.lift || null;
    if (V?.desk) return it.away || K?.kept || 'In the hangar';
    if (lf && String(lf.id) === String(it.id)) return lf.down != null ? 'Going down' : 'On the floor';
    return lf ? 'The lift is in use' : 'Parked below';
  }

  function press(id) {
    const a = acts().find((x) => x.id === id);
    if (id === 'prev') step(-1);
    else if (id === 'next') step(1);
    else if (id === 'leave') session?.leave();
    else if (id.startsWith('tab:')) goTab(id.slice(4));
    else if (id.startsWith('at:')) { S.idx = +id.slice(3); S.ask = null; S.note = null; }
    else if (!a || a.off) return;
    else if (id === 'no') S.ask = null;
    else if (id === 'yes') { const q = S.ask; S.ask = null; deal(q); }
    else if (id === 'buy' || id === 'rent') {
      const it = item();
      S.note = null;
      S.ask = { cmd: a.cmd, name: it.name, kind: id, yes: id === 'buy' ? 'YES, BUY IT' : 'YES, HIRE IT',
        text: id === 'buy' ? `Buy the ${it.name} for ${a.price}?` : `Hire the ${it.name} at ${a.price.toLowerCase()}?` };
    } else {
      // the rest happen out in the room or on the bench, so you're stepped back to see them
      const cmd = a.cmd;
      if (session) session.leave(() => send(cmd)); else send(cmd);
    }
    lastPaint = -1e9;
  }
  // a sale or a hire: the verb goes, and it's called done when there's one more of yours here than there was
  function deal(q) {
    sale = { ...q, had: new Set((V?.mine || []).map((x) => String(x.id))), looks: 0 };
    send(q.cmd);
    for (const ms of LOOKS) later(() => { if (sale) { sale.looks++; send('callup list'); } }, ms);
    later(() => { if (sale) { S.note = { bad: true, text: `The ${sale.name} didn't go through. The log says why.` }; sale = null; lastPaint = -1e9; } }, LOOKS[LOOKS.length - 1] + 1800);
  }
  function settle() {
    if (!sale?.looks) return;
    const i = (V?.mine || []).findIndex((x) => !sale.had.has(String(x.id)));
    if (i < 0) return;
    S.tab = 'mine'; S.idx = i;
    S.note = { text: sale.kind === 'buy' ? `Sold. The ${sale.name} is yours.` : `Hired. The ${sale.name} is out in your name.` };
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
      decal = G ? { key: 'holo:kiosk' + (++KIOSKS), src: screen.canvas, oneSided: true, holo: 1, quad: G.card, n: G.n3, fresh: true } : null;
      if (L.solid) {
        for (let i = L.solid.length - 1; i >= 0; i--) if (L.solid[i]._hoist === 'kiosk') L.solid.splice(i, 1);
        if (K) { const q = [K.at[0] - 0.45, K.at[0] + 0.45, K.at[1] - 0.45, K.at[1] + 0.45]; q._hoist = 'kiosk'; L.solid.push(q); }
      }
    }
    if (vehicles !== undefined) {
      const first = !V?.shop && !V?.mine?.length;
      V = vehicles;
      settle();
      // a dealer's floor opens on what it sells; a hangar on what you keep there, if you keep anything
      if (first && !S.using && V?.shop?.length && (V.desk || !V.mine?.length)) S.tab = 'shop';
      lastPaint = -1e9;
    }
    if (K && !ready) loadAircraft3d().then(() => { ready = true; lastPaint = -1e9; }).catch(() => {});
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

  // the buttons over the picture, where the canvas says each one was drawn
  function syncKeys() {
    const hits = S.using ? screen.hits : [{ id: 'use', x: 0, y: 0, w: SCREEN_W, h: SCREEN_H, label: 'Use the sales screen' }];
    const sig = JSON.stringify(hits);
    if (sig === hitSig) return;
    hitSig = sig;
    keys.replaceChildren(...hits.map((h) => {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.id = h.id; b.tabIndex = S.using ? 0 : -1; b.disabled = !!h.off;
      b.setAttribute('aria-label', h.label);
      b.style.cssText = `left:${h.x}px;top:${h.y}px;width:${h.w}px;height:${h.h}px`;
      return b;
    }));
  }
  page.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    e.stopPropagation();
    if (b.dataset.id === 'use') onUse?.(); else press(b.dataset.id);
  });
  const hot = (e) => { const id = e.target.closest?.('button')?.dataset.id || null; if (id !== S.hot) { S.hot = id; lastPaint = -1e9; } };
  page.addEventListener('pointerover', hot);
  page.addEventListener('pointerleave', () => { S.hot = null; });
  // a press on the glass is the glass's: it mustn't also turn your head or pick out what's behind it
  for (const t of ['pointerdown', 'mousedown', 'touchstart']) page.addEventListener(t, (e) => e.stopPropagation(), { passive: true });

  function paint(now, near) {
    const it = item();
    screen.paint({ now, tab: S.tab, idx: S.idx, list: list(), item: it, mine: V?.mine?.length || 0, shop: V?.shop || [],
      label: K?.label || (V?.desk ? 'TERMINAL' : 'HANGAR'), where: S.tab === 'mine' && it ? whereIs(it) : null,
      acts: acts(), ask: S.ask, note: S.note, busy: sale ? (sale.kind === 'buy' ? 'Signing the papers' : 'Finding the keys') : null,
      reading: !fetched || !V || (!V.shop && !V.mine?.length && now - fetched < 1500), hot: S.hot, using: S.using, ready, far: !near });
    if (decal) decal.fresh = true;
    const line = S.ask?.text || S.note?.text || (S.using && it ? `${it.name}${S.tab === 'mine' ? `, ${whereIs(it)}` : ''}` : '');
    if (said.textContent !== line) said.textContent = line;
  }

  /** Each frame: read the field the first time you come near, paint the picture, and lay its buttons over it. */
  function frame(now = performance.now()) {
    const at = G && V ? walker() : null;
    const du = at ? at[0] - G.u : 0, dv = at ? at[1] - G.v : 0, dist = at ? Math.hypot(du, dv) : Infinity;
    if (!at || dist > SEEN) { hide(); return; }
    if (!fetched && dist < FETCH) { fetched = now || 1; send('callup list'); }
    // nobody using it: it goes through what's for sale on its own
    if (!S.using && !sale && dist > REACH && S.tab === 'shop' && now - showAt > SHOW_MS) { if (showAt) step(1); showAt = now; }
    if (S.using || dist <= REACH) showAt = now;
    if (S.using || du * G.N[0] + dv * G.N[1] > 0) {   // from behind there's nothing to paint
      const near = S.using || dist < 4;
      if ((near || !screen.painted || inView()) && now - lastPaint >= Math.max(1000 / (S.using ? FPS_USE : near ? FPS_NEAR : FPS_FAR), Math.min(500, cost * (near ? REST_NEAR : REST_FAR)))) {
        lastPaint = now;
        const t0 = performance.now();
        paint(now, near);
        cost = cost * 0.7 + (performance.now() - t0) * 0.3;
      }
    }
    syncKeys();
    lay(now, dist, du * G.N[0] + dv * G.N[1] > 0.1);
  }
  // whether any corner of the glass is in the picture, or nearly: turned away from it, there's nothing to paint
  const inView = () => G.card.some((p) => { const q = project(p, 1, 1); return q && q.x > -0.1 && q.x < 1.1 && q.y > -0.1 && q.y < 1.1; });
  function hide() { if (shown) { page.style.display = 'none'; shown = false; } }
  function lay(now, dist, front) {
    const w = host.clientWidth, h = host.clientHeight;
    let m = null;
    if ((S.using || (front && dist <= REACH)) && w && h) {
      const q = G.card.map((p) => project(p, w, h));
      if (q.every(Boolean)) {
        let pts = q.map((p) => [p.x, p.y]);
        const area = pts.reduce((s, p, i) => { const nx = pts[(i + 1) % 4]; return s + p[0] * nx[1] - nx[0] * p[1]; }, 0);
        if (area < 0) pts = [pts[1], pts[0], pts[3], pts[2]];
        if (pts.every((p) => Math.abs(p[0]) < 6 * w + 2000 && Math.abs(p[1]) < 6 * h + 2000)) m = quadMatrix(SCREEN_W, SCREEN_H, pts);
      }
    }
    if (!m) { hide(); return; }
    if (!shown) { page.style.display = ''; shown = true; }
    page.style.transform = m;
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
   * is called once you're back where you stood. `tab` opens it on that list.
   */
  function use({ from, tab = null, done = null }) {
    if (!G || !V || session) return null;
    S.using = true; S.ask = null; S.note = null;
    if (tab) goTab(tab);
    if (!fetched) { fetched = performance.now(); send('callup list'); }
    let phase = 'in', t0 = performance.now(), after = null, over = false, k = 0, kFrom = 0;
    const yaw1 = Math.atan2(-G.n3[0], -G.n3[2]);
    const turn = (((yaw1 - from.yaw) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
    const took = new Set();
    const onKey = (e) => {
      if (over || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.confirm-window')) return;
      const c = e.key.length === 1 ? e.key.toLowerCase() : e.key, main = acts().find((a) => a.main && !a.off);
      // a button you've tabbed to is pressed by its own Enter or Space
      if ((c === 'Enter' || c === ' ') && e.target?.closest?.('.hk-page')) return;
      let used = true;
      if (phase === 'out') used = /^(w|a|s|d|e|f|q|c| |Arrow\w+|Enter|Escape)$/.test(c);
      else if (c === 'ArrowLeft' || c === 'a') step(-1);
      else if (c === 'ArrowRight' || c === 'd') step(1);
      else if (c === 'q' || c === 'e' || c === 'ArrowUp' || c === 'ArrowDown' || c === 'w' || c === 's') goTab(S.tab === 'shop' ? 'mine' : 'shop');
      else if (c === 'Enter') { if (!e.repeat && main) press(main.id); }
      else if (c === 'h') { if (acts().some((a) => a.id === 'rent')) press('rent'); }
      else if (c === 'Escape') { if (S.ask) S.ask = null; else leave(); }
      else used = /^[a-z0-9 ]$/.test(c);   // and nothing else of the walk's while you're at it
      if (used) { took.add(e.key.toLowerCase()); lastPaint = -1e9; e.preventDefault(); e.stopPropagation(); }
    };
    // (only the key-ups of keys it took, so one held down before you leaned in still lets go)
    const onKeyUp = (e) => { if (took.delete(e.key.toLowerCase())) e.stopPropagation(); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKeyUp, true);
    function leave(then = null) {
      if (phase === 'out') return;
      after = then; phase = 'out'; t0 = performance.now(); kFrom = k;
      S.using = false; S.ask = null; S.hot = null; showAt = t0; lastPaint = -1e9;
    }
    function close() {
      if (over) return;
      over = true; session = null; S.using = false; S.ask = null; S.hot = null;
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKeyUp, true);
    }
    function cam() {
      // square on, near enough that the whole glass and a little of its bezel fill the view
      const asp = (host.clientWidth || 4) / (host.clientHeight || 3);
      const d = Math.max(GLASS_W / 2 / HALF_W, (GLASS_Y1 - GLASS_Y0) / 2 * asp / HALF_H) * USE_LENS * 1.05, to = G.front(d);
      const h0 = from.fov || 72, hf = 2 * Math.atan(Math.tan(h0 * Math.PI / 360) / USE_LENS) * 180 / Math.PI;
      return { eye: from.eye.map((c, i) => c + (to[i] - c) * k), yaw: from.yaw + turn * k, pitch: (from.pitch || 0) * (1 - k), hfov: h0 + (hf - h0) * k };
    }
    session = {
      get on() { return !over; },
      phase: 'screen',
      frame(now) {
        k = phase === 'in' ? ease((now - t0) / LEAN_IN) : kFrom * (1 - ease((now - t0) / LEAN_OUT));
        if (phase === 'out' && now - t0 >= LEAN_OUT) { close(); done?.(); after?.(); return {}; }
        return { cam: cam() };
      },
      self: () => null,
      leave, close,
    };
    lastPaint = -1e9;
    return session;
  }

  return {
    load, into, frame, faced, use,
    /** The lit glass, for the room (gl/interiors.js `holo`): null in a room with no display, or before its first picture. */
    decals: () => (decal && V && screen.painted ? [decal] : null),
    get active() { return !!K; },
    dispose() { session?.close(); for (const t of timers) clearTimeout(t); timers = []; page.remove(); },
  };
}
