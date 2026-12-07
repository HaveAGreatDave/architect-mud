// THE TATTOO CHAIR: you sit in a parlour's chair (a piece with `look.tattoo`, No Regerts' two) and the camera stays
// outside you the whole time, coming round to the place you pick. The flash book opens beside you: a place, a design
// and an ink, and the design is drawn on you as a preview with its price. Paying puts the artist on her stool beside
// you; her hand works over the spot in small strokes and each new piece inks in from the top down on reddened skin
// (body.tatWork, gl/figure-hd.js uTatWork), one at a time. Then a beat to look at it, and you're stood up.
//
// It decides nothing. Paying sends the same `morphex tattoo <place> <design>` and `morphex ink <ink>` lines the MORPHEX
// sends, and the chair's own `cosmetic_machine` row ({ only, price }) is what limits and prices them
// (plugins/cosmetic-machine). The design on your body here is only a picture until the server sends your look back.
//
// Hosted where the MORPHEX is: room-stage.js (S.morph) and freelook-view.js (s.owMorph). frame(now) → { cam, props,
// glass, halos, glows }, self(now) → your body, cast(body, now) → somebody else's body (the artist at work), looked(look),
// close(). It calls done({ at, yaw }) when you're stood up again.

import { createBatch } from './gl/ballpark-mesh.js';
import { facing, roomYaw } from '../../../shared/room-layout.js';
import { playerFigure } from '../../../shared/player-figure.js';
import { TATTOO_PLACES, TATTOO_INKS, TATTOO_ART_ORDER } from '../../../shared/morphex-catalog.js';
import { SWATCH, label, copyLook, draftGet, draftSet, draftOrders } from './morphex-draft.js';
import { loadCss, escapeHtml as esc } from '../../../shared/dom.js';

const CSS = await loadCss(new URL('./room-tattoo.css', import.meta.url));
function ensureStyles() {
  if (document.getElementById('rtt-css')) return;
  const s = document.createElement('style'); s.id = 'rtt-css'; s.textContent = CSS; document.head.appendChild(s);
}

// where the camera looks for each place, as if you stood: the height on you (metres), which way round (0 your front,
// 180 your back, 90 your left side) and how far. Seated, the heights drop by what sitting takes off you.
const AIM = {
  cheek: [1.62, 25, 0.95], brow: [1.7, 10, 0.95], neck: [1.52, -60, 1.0], chest: [1.32, 10, 1.4], hands: [0.95, 30, 1.3],
  leftarm: [1.25, 75, 1.3], rightarm: [1.25, -75, 1.3], back: [1.3, 160, 1.5],
};
const WIDE = [1.15, 30, 2.5];
// the spot the needle works, as if you stood: your left (+) or right, forward, height
const SPOT = {
  cheek: [0.06, 0.08, 1.62], brow: [0, 0.1, 1.72], neck: [-0.06, 0.02, 1.52], chest: [0, 0.13, 1.33], hands: [0.2, 0.25, 0.95],
  leftarm: [0.21, 0, 1.25], rightarm: [-0.21, 0, 1.25], back: [0, -0.14, 1.3],
};
// below the neck the coat and shirt come off (client/shared/undress.js; underwear is the floor)
const STRIP = new Set(['leftarm', 'rightarm', 'chest', 'back', 'hands']);
const TOPS = { layers: ['jacket', 'shirt', 'gloves'], off: 3 };
const WORK_S = 5.2, ADMIRE_S = 2.4, RISE_S = 0.9;
const LINES = [
  'She reads the design back to you, spells it, and makes you nod.',
  'She shows you the autoclave log before she opens the needles.',
  'The machine buzzes. Through the wall, the Cherry Pit changes song.',
  'She wipes, stencils, checks it in the mirror with you, and starts.',
];

export function createTattooChair({ L, piece, mount, me, people = [], send, done, price = 60 }) {
  ensureStyles();
  const [fu, fv] = facing(piece.turn), left = [-fv, fu], front = [fu, fv];
  const seat = [piece.u, piece.v];
  const stand = [piece.u - fv * (piece.w / 2 + 0.55), piece.v + fu * (piece.w / 2 + 0.55)];
  const faceYaw = roomYaw(L, fu, fv);
  // sitting: the seat's lift, and how far it brings a standing height down
  const lift = Math.max(0, (piece.h || 0.9) * 0.66 - 0.46), drop = 0.95 - (lift + 0.5);
  const spotAt = (place) => {
    const [a, f, h] = SPOT[place] || SPOT.chest;
    return [seat[0] + left[0] * a + front[0] * f, seat[1] + left[1] * a + front[1] * f, h - drop];
  };

  // the artist: whoever's on the stool nearest the chair, else the room's first NPC; the stool's spot is hers
  const stools = (L.placed || []).filter((p) => /stool/.test(p.form || '')).sort((a, b) => Math.hypot(a.u - seat[0], a.v - seat[1]) - Math.hypot(b.u - seat[0], b.v - seat[1]));
  const stool = stools[0] && Math.hypot(stools[0].u - seat[0], stools[0].v - seat[1]) < 3 ? stools[0] : null;
  const artist = people.find((p) => p.id !== me.id && /^npc_/.test(String(p.id)));

  const was = copyLook(me.look), draft = copyLook(me.look);
  const S = { phase: 'look', t0: performance.now(), place: 'leftarm', turn: 0, aim: null, queue: [], i: 0, done: copyLook(me.look) };
  const props = createBatch(16), glass = createBatch(16), halos = createBatch(16);
  const at = (now) => (now - S.t0) / 1000;
  const go = (phase, now = performance.now()) => { S.phase = phase; S.t0 = now; };
  const orders = () => draftOrders(draft, was).filter((c) => c.startsWith('morphex tattoo ') || c.startsWith('morphex ink '));
  const changed = () => Object.keys(TATTOO_PLACES).filter((p) => draftGet(draft, 'tat.' + p) !== draftGet(was, 'tat.' + p) && draftGet(draft, 'tat.' + p) !== 'none');

  const ui = document.createElement('div');
  ui.className = 'rtt';
  mount.appendChild(ui);
  function paint() {
    const n = orders().filter((c) => c.startsWith('morphex tattoo ')).length, T = TATTOO_PLACES[S.place], on = draftGet(draft, 'tat.' + S.place);
    const places = Object.entries(TATTOO_PLACES).map(([p, P]) => {
      const has = draftGet(draft, 'tat.' + p) !== 'none';
      return `<button class="rtt-place${S.place === p ? ' on' : ''}${has ? ' inked' : ''}" data-place="${p}">${esc(P.label)}</button>`;
    }).join('');
    const designs = ['none', ...T.designs].map((d) => `<button class="rtt-card${on === d ? ' on' : ''}" data-k="tat.${S.place}" data-v="${esc(d)}">${d === 'none' ? '<i>bare</i>' : esc(label(d))}</button>`).join('');
    const inks = Object.keys(TATTOO_INKS).map((k) => `<button class="rtt-ink${draft.ink === k ? ' on' : ''}" data-k="ink" data-v="${esc(k)}" style="--sw:${SWATCH['ink:' + k] || SWATCH[k] || '#222'}" title="${esc(label(k))}"><span>${esc(label(k))}</span></button>`).join('');
    const isNew = on !== 'none' && on !== draftGet(was, 'tat.' + S.place);
    const sel = on === 'none' ? `<small>${esc(T.label)}: bare</small>` : `<b>${esc(label(on))}</b> on your ${esc(T.label.toLowerCase())} <em>${isNew ? `${price}₵` : 'already yours'}</em>`;
    const scroll = ui.querySelector('.rtt-cards')?.scrollTop || 0;
    ui.innerHTML = `
      <div class="rtt-book" role="dialog" aria-label="Flash book">
        <div class="rtt-head"><b>FLASH</b><span>Pick it and see it on you first. ${price}₵ a piece, cash, no haggling.</span></div>
        <div class="rtt-places">${places}</div>
        <div class="rtt-cards">${designs}</div>
        <div class="rtt-sel">${sel}</div>
        <div class="rtt-inks"><small>Ink, one for all of them</small><div>${inks}</div></div>
        <div class="rtt-turn"><button data-turn="-45" aria-label="Turn left">◀</button><span>look round</span><button data-turn="45" aria-label="Turn right">▶</button></div>
        <div class="rtt-foot">
          <div class="rtt-total">${n ? `${n} piece${n > 1 ? 's' : ''} · <b>${n * price}₵</b>` : '<small>Nothing new on you yet.</small>'}</div>
          <button class="rtt-cancel" data-act="cancel">Just looking</button>
          <button class="rtt-buy" data-act="buy"${orders().length ? '' : ' disabled'}>${n ? `Ink it · ${n * price}₵` : 'Change the ink'}</button>
        </div>
      </div>
      <div class="rtt-work" aria-live="polite"><span></span><div class="rtt-bar"><i></i></div></div>`;
    const c = ui.querySelector('.rtt-cards');
    if (c) c.scrollTop = scroll;
  }
  paint();
  requestAnimationFrame(() => ui.classList.add('up'));

  const leave = () => { Object.assign(draft, copyLook(was)); ui.classList.remove('up'); go('rise'); };
  ui.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || S.phase !== 'look') return;
    if (b.dataset.place) { S.place = b.dataset.place; S.turn = 0; paint(); return; }
    if (b.dataset.k) { draftSet(draft, b.dataset.k, b.dataset.v); paint(); return; }
    if (b.dataset.turn) { S.turn += Number(b.dataset.turn); return; }
    if (b.dataset.act === 'cancel') { leave(); return; }
    if (b.dataset.act === 'buy') {
      for (const c of orders()) send(c);
      S.queue = changed();
      S.done = copyLook(was); S.done.ink = draft.ink;
      ui.classList.remove('up');
      const w = ui.querySelector('.rtt-work span');
      if (w) w.textContent = LINES[Math.floor(Math.random() * LINES.length)];
      ui.querySelector('.rtt-work')?.classList.add('on');
      S.i = 0;
      if (S.queue.length) { S.place = S.queue[0]; go('work'); } else go('admire');
    }
  });
  const onKey = (e) => { if (e.key === 'Escape' && S.phase === 'look') { e.stopPropagation(); leave(); } };
  window.addEventListener('keydown', onKey, true);

  function step(now) {
    const t = at(now);
    if (S.phase === 'work') {
      const k = Math.min(1, t / WORK_S), bar = ui.querySelector('.rtt-bar i');
      if (bar) bar.style.width = `${Math.round(((S.i + k) / S.queue.length) * 100)}%`;
      if (t > WORK_S) {
        const p = S.queue[S.i];
        draftSet(S.done, 'tat.' + p, draftGet(draft, 'tat.' + p));
        if (++S.i < S.queue.length) { S.place = S.queue[S.i]; go('work', now); } else go('admire', now);
      }
    } else if (S.phase === 'admire' && t > ADMIRE_S) { ui.querySelector('.rtt-work')?.classList.remove('on'); go('rise', now); }
    else if (S.phase === 'rise' && t > RISE_S) { go('gone', now); finish(); }
  }

  // the camera: round you to the place picked, eased there, always outside you
  function cam(now) {
    const [h, deg, dist] = S.phase === 'look' || S.phase === 'work' ? AIM[S.place] || WIDE : WIDE;
    // at work, round toward your front, further off and higher, over the artist's shoulder to the needle
    const w = S.phase === 'work';
    const want = { h: h - drop + (w ? 0.15 : 0), a: (w ? (S.place === 'back' ? 125 : deg * 0.45) : deg + (S.phase === 'look' ? S.turn : 0)) * Math.PI / 180, d: dist + (w ? 0.1 : 0) };
    if (!S.aim) S.aim = { h: WIDE[0] - drop, a: WIDE[1] * Math.PI / 180, d: WIDE[2] };
    const k = 0.07;
    S.aim.h += (want.h - S.aim.h) * k; S.aim.a += (want.a - S.aim.a) * k; S.aim.d += (want.d - S.aim.d) * k;
    const sway = Math.sin(now * 0.0005) * 0.05;
    const a = S.aim.a + sway, dir = [front[0] * Math.cos(a) + left[0] * Math.sin(a), front[1] * Math.cos(a) + left[1] * Math.sin(a)];
    // the book is on the left of the screen, so while it's open you're framed right of middle
    const side = S.phase === 'look' ? S.aim.d * 0.3 : 0, lu = -dir[1] * side, lv = dir[0] * side;
    const eye = L.world(seat[0] + dir[0] * S.aim.d + lu, seat[1] + dir[1] * S.aim.d + lv, S.aim.h + 0.1), look = L.world(seat[0] + lu, seat[1] + lv, S.aim.h);
    const d = [look[0] - eye[0], look[1] - eye[1], look[2] - eye[2]], l = Math.hypot(...d) || 1;
    return { eye, yaw: Math.atan2(d[0] / l, d[2] / l), pitch: Math.asin(Math.max(-1, Math.min(1, d[1] / l))), fov: 46, mode: 'free' };
  }

  // what's on you now: the draft while you choose; at work, what's done plus the piece going on (a flash piece is
  // revealed by the shader, a drawn mark goes on halfway); after, the lot; walked away, what you came in with
  let fig = null;
  function lookNow(now) {
    if (S.phase === 'look') return draft;
    if (S.phase === 'work') {
      const p = S.queue[S.i], L2 = copyLook(S.done), art = TATTOO_ART_ORDER.includes(p) && TATTOO_PLACES[p].designs.indexOf(draftGet(draft, 'tat.' + p)) >= TATTOO_PLACES[p].proc;
      if (art || at(now) > WORK_S / 2) draftSet(L2, 'tat.' + p, draftGet(draft, 'tat.' + p));
      return L2;
    }
    return S.queue.length || S.phase === 'admire' ? S.done : was;
  }
  function self(now) {
    const look = lookNow(now), key = JSON.stringify(look);
    if (fig?.key !== key) fig = { key, fig: playerFigure(look) };
    const bare = S.phase !== 'rise' && S.phase !== 'gone' && STRIP.has(S.place);
    const body = { id: me.id, sculpt: true, sex: me.sex, figure: fig.fig, ...(bare ? { undress: TOPS } : {}) };
    if (S.phase === 'work') {
      const p = S.queue[S.i], ai = TATTOO_ART_ORDER.indexOf(p), k = Math.min(1, at(now) / WORK_S);
      if (ai >= 0) body.tatWork = [ai, k * 1.06 - 0.02, 1];
    } else if (S.phase === 'admire' && S.queue.length) {
      const p = S.queue[S.queue.length - 1], ai = TATTOO_ART_ORDER.indexOf(p);
      if (ai >= 0) body.tatWork = [ai, 2, Math.max(0, 1 - at(now) / ADMIRE_S) * 0.7];
    }
    if (S.phase === 'rise' || S.phase === 'gone') return { ...body, at: stand.slice(), yaw: faceYaw, pose: 'stand' };
    return { ...body, at: seat.slice(), yaw: faceYaw, pose: 'sit', lift };
  }

  // the artist at work: sat on her stool, turned to the spot, her right hand making small circles on it
  function cast(body, now) {
    if (!artist || body.id !== artist.id || S.phase !== 'work') return body;
    const sp = spotAt(S.place);
    // out from you past the spot and a little behind it, so the camera (round the front) sees past her to the work
    let ou = sp[0] - seat[0], ov = sp[1] - seat[1], ol = Math.hypot(ou, ov);
    if (ol < 0.05) { ou = S.place === 'back' ? -front[0] : left[0]; ov = S.place === 'back' ? -front[1] : left[1]; ol = 1; }
    ou /= ol; ov /= ol;
    const pos = [sp[0] + ou * 0.5 - front[0] * 0.3, sp[1] + ov * 0.5 - front[1] * 0.3];
    const du = sp[0] - pos[0], dv = sp[1] - pos[1], dl = Math.hypot(du, dv) || 1;
    const t = now / 1000, r = 0.012;
    const w = L.world(sp[0] + Math.cos(t * 9) * r * left[0], sp[1] + Math.cos(t * 9) * r * left[1], sp[2] + Math.sin(t * 9) * r);
    const ramp = Math.min(1, at(now) / 0.6);
    return { ...body, at: pos, yaw: roomYaw(L, du / dl, dv / dl), pose: 'sit', lift: stool ? Math.max(0, (stool.h || 0.6) * 0.66 - 0.46) : 0.1, clip: undefined, reach: { side: 'R', w, k: ramp } };
  }

  let closed = false;
  function finish() { if (closed) return; close(); done?.({ at: stand.slice(), yaw: faceYaw }); }
  function close() {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey, true);
    ui.remove();
  }
  // the parlour's own light over the chair, warm, so the ink reads
  const glowAt = L.world(seat[0], seat[1], 2.2);
  return {
    get on() { return !closed; },
    frame(now) { step(now); return { cam: cam(now), props, glass, halos, glows: S.phase === 'gone' ? [] : [{ p: glowAt, c: [1.6, 1.5, 1.4], r: 3.2 }] }; },
    self,
    cast,
    looked(look) { if (look) me.look = { ...look }; },
    close,
  };
}
