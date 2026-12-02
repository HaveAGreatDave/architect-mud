// THE STARTER GEAR BAG: the prologue's kit opened like a card pack (plugins/prologue `gearbag`).
//
// The server has already granted everything by the time `gearbag_open` arrives; this only paces it. The bag is a 3D
// pack (CSS 3D, six faces) that turns under the mouse; you tear it (a click, F or Space, presentation only), and each
// piece is dealt out of it as a 3D card that flips face up, its front a 3D photograph off the Archideck studio
// (card-photo.js archiPhoto, `subject.kind: 'item'`, the shapes in gl/item-models.js). The card has Equip when the piece
// can be worn or held and Next (Finish on the last); F or Space presses the lit one, the arrow keys or Tab move the
// light. Those buttons are the typed verbs `gearbag equip` / `gearbag next` / `gearbag finish`, and the server's
// `gearbag_step` says which piece is up next: the client never moves on by itself.
// Escape closes the show; the gear is in your pack whatever happens here, and `gearbag` brings the show back.
import { sendCmd } from '../net.js';
import { refreshInventory } from './inventory-state.js';
import { sfx, esc, mountOverlay } from './minigame-common.js';
import { loadCss } from '../../../shared/dom.js';

const CSS = await loadCss(new URL('./gearbag.css', import.meta.url));
function ensureStyles() {
  if (document.getElementById('gearbag-styles')) return;
  const s = document.createElement('style');
  s.id = 'gearbag-styles';
  s.textContent = CSS;
  document.head.appendChild(s);
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let show = null;   // { overlay, close, items, i, torn, sel, busy, fx }

export function openGearBag(msg) {
  ensureStyles();
  refreshInventory?.();
  show?.close();
  const items = Array.isArray(msg.items) ? msg.items : [];
  if (!items.length) return;
  const m = mountOverlay({ id: 'gearbag-overlay', closeOnBackdrop: false,
    html: '<div class="gb-rays"></div><canvas class="gb-fx"></canvas><div class="gb-flash"></div><div class="gb-stage"></div>',
    // however the show ends, the Pack button comes in bottom right to say where it all went (foot-dock.js)
    onClose: () => { import('./foot-dock.js').then((m) => m.announcePack()).catch(() => {}); window.removeEventListener('keydown', onKey, true); show?.fx?.stop(); show?.overlay.removeEventListener('mousemove', tilt); show = null; } });
  // the capture phase, so the 3D view under the show (freelook / Room Stage, whose F takes and uses) never sees the press
  window.addEventListener('keydown', onKey, true);
  show = { ...m, items, i: Number(msg.i) || 0, torn: (Number(msg.i) || 0) > 0, sel: 0, busy: false };
  show.fx = particles(m.overlay.querySelector('.gb-fx'));
  m.overlay.addEventListener('mousemove', tilt);
  // photograph them all now, in turn, so each is ready by the time it's up
  for (const it of items) shot(it);
  if (show.torn) renderItem(); else renderBag();
}

export function stepGearBag(msg) {
  if (!show) return;
  if (msg.done) {
    sfx('cards-ui');
    const ov = show.overlay;
    ov.classList.add('gb-out');
    setTimeout(() => show?.close(), calm() ? 0 : 420);
    return;
  }
  show.i = Number(msg.i) || 0;
  renderItem();
}

// F or Space: tear the bag, then press the lit button; arrows / Tab / A / D move the light between buttons.
function onKey(e) {
  if (!show) return;
  if (e.key === 'Escape') return;   // mountOverlay's own listener closes the show
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const act = k === 'f' || k === ' ' || k === 'Enter';
  const move = ['ArrowLeft', 'ArrowRight', 'Tab', 'a', 'd'].includes(k);
  if (!act && !move) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return;
  if (!show.torn) { if (act) tear(); return; }
  const btns = buttons();
  if (!btns.length) return;
  if (move) { show.sel = (show.sel + (k === 'ArrowLeft' || k === 'a' || e.shiftKey ? btns.length - 1 : 1)) % btns.length; light(); sfx('gearbag-tick'); return; }
  const b = btns[show.sel];
  if (b && !b.disabled) { b.classList.add('gb-pressed'); b.click(); }
}

const stage = () => show.overlay.querySelector('.gb-stage');
const buttons = () => [...show.overlay.querySelectorAll('.gb-btns button')];
function light() { buttons().forEach((b, n) => b.classList.toggle('gb-lit', n === show.sel)); }

// the pack and the card lean toward the mouse, and the card's foil follows it
function tilt(e) {
  if (!show || calm()) return;
  const x = e.clientX / innerWidth - 0.5, y = e.clientY / innerHeight - 0.5;
  const el = show.overlay.querySelector('.gb-tilt');
  if (el) el.style.transform = `rotateY(${x * 34}deg) rotateX(${-y * 26}deg)`;
  show.overlay.style.setProperty('--gx', `${(x + 0.5) * 100}%`);
  show.overlay.style.setProperty('--gy', `${(y + 0.5) * 100}%`);
}

function renderBag() {
  stage().innerHTML = `<div class="gb-scene"><div class="gb-tilt"><div class="gb-pack" id="gb-bag" title="Tear it open">
      <div class="gb-face gb-front"><div class="gb-stencil">STARTER<br>GEAR</div><div class="gb-serial">ISSUE 0001 · COLDWATER</div><div class="gb-sheen"></div></div>
      <div class="gb-face gb-back"><div class="gb-barcode"></div></div>
      <div class="gb-face gb-left"></div><div class="gb-face gb-right"></div>
      <div class="gb-face gb-bottom"></div><div class="gb-face gb-top"></div>
      <div class="gb-strip"><div class="gb-strip-f"></div><div class="gb-strip-b"></div></div>
    </div></div><div class="gb-shadow"></div></div>
    <div class="gb-hint"><kbd>F</kbd> / <kbd>Space</kbd> or click to tear it open</div>`;
  show.overlay.querySelector('#gb-bag').addEventListener('click', tear);
  sfx('gearbag-drop');
}

function tear() {
  if (!show || show.torn) return;
  show.torn = true;
  const ov = show.overlay, pack = ov.querySelector('#gb-bag');
  sfx('gearbag-charge');
  setTimeout(() => sfx('cards-tear'), 90);
  pack?.classList.add('torn');
  ov.querySelector('.gb-hint')?.remove();
  if (pack && !calm()) {
    const r = pack.getBoundingClientRect(), cx = r.left + r.width / 2, top = r.top + 30;
    // shreds of canvas off the strip, sparks out of the mouth, and a puff of dust
    show.fx.burst(cx, top, 46, { colors: ['#8a7a56', '#6b6a4a', '#a8956a'], speed: 9, size: [3, 9], shred: true, grav: 0.32, life: 1500 });
    setTimeout(() => {
      if (!show) return;
      show.fx.burst(cx, top + 10, 70, { colors: ['#3fe2ff', '#bdf4ff', '#ffffff', '#ffc23d'], speed: 13, size: [1.5, 3.5], grav: 0.12, life: 1100, glow: true, up: true });
      sfx('gearbag-burst');
      shake(ov, 14);
      flash(ov, 'rgba(160, 240, 255, 0.55)');
      ov.classList.add('gb-rays-on');
    }, 260);
  }
  setTimeout(() => { if (show) renderItem(true); }, calm() ? 200 : 900);
}

const shots = new Map();
function shot(it) {
  let p = shots.get(it.model);
  if (!p) {
    p = import('./card-photo.js')
      .then((m) => m.archiPhoto({ subject: { kind: 'item', model: it.model }, pose: { frame: 'full' }, cam: { az: 0.5, el: -0.32, fov: 26 }, studio: { rank: 'common' } }))
      .catch(() => null);
    shots.set(it.model, p);
  }
  return p;
}

function renderItem(fromPack = false) {
  const { items, i } = show;
  const it = items[i];
  if (!it) { show.close(); return; }
  const last = i >= items.length - 1;
  show.busy = false;
  show.sel = 0;
  const ov = show.overlay;
  ov.classList.add('gb-rays-on');
  const pips = items.map((_, n) => `<i class="${n < i ? 'done' : n === i ? 'now' : ''}"></i>`).join('');
  stage().innerHTML = `<div class="gb-scene"><div class="gb-tilt"><div class="gb-card ${fromPack ? 'from-pack' : 'dealt'}">
      <div class="gb-cface gb-cback"><div class="gb-stencil small">STARTER<br>GEAR</div></div>
      <div class="gb-cface gb-cfront">
        <div class="gb-item"><span class="gb-wait">developing…</span></div>
        <div class="gb-foil"></div>
        <div class="gb-plate"><div class="gb-name">${esc(it.qty > 1 ? `${it.qty} × ${it.name}` : it.name)}</div><div class="gb-count">${i + 1} / ${items.length}</div></div>
      </div>
    </div></div><div class="gb-shadow"></div></div>
    <div class="gb-pips">${pips}</div>
    <div class="gb-btns">${it.equip ? '<button class="gb-equip">Equip</button>' : ''}<button class="gb-next">${last ? 'Finish' : 'Next'}</button></div>
    <div class="gb-hint"><kbd>F</kbd> / <kbd>Space</kbd> choose · <kbd>←</kbd><kbd>→</kbd> switch</div>`;
  light();
  const card = ov.querySelector('.gb-card');
  sfx('gearbag-whoosh');
  // the flip lands about halfway through the deal: sound, sparks and a ring when it turns face up
  setTimeout(() => {
    if (!show || !card.isConnected) return;
    sfx(it.equip ? 'cards-flip-rare' : 'cards-flip-common');
    sfx(it.equip ? 'gearbag-equip' : 'gearbag-reveal');
    if (calm()) return;
    const r = card.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    show.fx.ring(cx, cy, it.equip ? '#ffc23d' : '#3fe2ff');
    show.fx.burst(cx, cy, it.equip ? 60 : 34, { colors: it.equip ? ['#ffc23d', '#ffe8b0', '#ffffff'] : ['#3fe2ff', '#bdf4ff', '#ffffff'], speed: 8, size: [1.5, 3], grav: 0.05, life: 900, glow: true });
    if (it.equip) { flash(ov, 'rgba(255, 210, 120, 0.35)'); shake(ov, 6); }
  }, calm() ? 0 : 520);
  const btns = buttons();
  const press = (cmd, how) => {
    if (show.busy) return;
    show.busy = true;
    btns.forEach((b) => { b.disabled = true; });
    sfx('gearbag-whoosh');
    const r = card.getBoundingClientRect();
    if (!calm()) show.fx.burst(r.left + r.width / 2, r.top + r.height / 2, 28, { colors: how === 'equip' ? ['#ffc23d', '#fff'] : ['#3fe2ff', '#fff'], speed: 6, size: [1.5, 3], grav: 0, life: 600, glow: true });
    flyToPack(ov.querySelector('.gb-item'), it);
    card.classList.add('leaving');
    sendCmd(cmd);
  };
  btns.forEach((b, n) => b.addEventListener('mouseenter', () => { if (show.sel !== n) sfx('gearbag-tick'); show.sel = n; light(); }));
  ov.querySelector('.gb-equip')?.addEventListener('click', () => press('gearbag equip', 'equip'));
  ov.querySelector('.gb-next').addEventListener('click', () => press(last ? 'gearbag finish' : 'gearbag next', 'next'));
  const box = ov.querySelector('.gb-item'), at = i;
  shot(it).then((res) => {
    if (!show || show.i !== at || !box.isConnected) return;
    box.innerHTML = res?.cut ? `<img alt="${esc(it.name)}" src="${res.cut}">` : `<span class="gb-wait">${esc(it.name)}</span>`;
  });
}

function shake(el, px) {
  if (calm()) return;
  el.querySelector('.gb-stage')?.animate([
    { transform: 'translate(0,0)' }, { transform: `translate(${-px}px, ${px * 0.5}px)` }, { transform: `translate(${px * 0.8}px, ${-px * 0.4}px)` },
    { transform: `translate(${-px * 0.4}px, ${px * 0.3}px)` }, { transform: 'translate(0,0)' },
  ], { duration: 320, easing: 'ease-out' });
}
function flash(el, color) {
  const f = el.querySelector('.gb-flash');
  if (!f || calm()) return;
  f.style.background = color;
  f.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 480, easing: 'ease-out' });
}

// A small 2-D particle layer over the stage: sparks (additive, streaked), canvas shreds (spinning flat flakes) and
// shock rings. It runs only while something's alive.
function particles(cv) {
  const ctx = cv.getContext('2d'), P = [], R = [];
  let raf = 0, last = 0;
  const fit = () => { cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio; };
  fit();
  addEventListener('resize', fit);
  const rnd = (a, b) => a + Math.random() * (b - a);
  function frame(t) {
    const dt = Math.min(3, (t - (last || t)) / 16.67); last = t;
    const d = devicePixelRatio;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (let n = R.length - 1; n >= 0; n--) {
      const r = R[n], f = (t - r.t0) / 700;
      if (f >= 1) { R.splice(n, 1); continue; }
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = r.c; ctx.globalAlpha = (1 - f) * 0.9; ctx.lineWidth = 6 * (1 - f) + 1;
      ctx.beginPath(); ctx.arc(r.x, r.y, 20 + f * 260, 0, Math.PI * 2); ctx.stroke();
    }
    for (let n = P.length - 1; n >= 0; n--) {
      const p = P[n], age = t - p.t0;
      if (age > p.life) { P.splice(n, 1); continue; }
      p.vx *= 0.985 ** dt; p.vy = p.vy * 0.985 ** dt + p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      const a = 1 - age / p.life;
      ctx.globalAlpha = Math.min(1, a * 1.4);
      if (p.shred) {
        ctx.globalCompositeOperation = 'source-over';
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(1, Math.cos(p.rot * 1.7));
        ctx.fillStyle = p.c; ctx.fillRect(-p.s, -p.s * 0.5, p.s * 2, p.s); ctx.restore();
      } else {
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = p.c; ctx.lineWidth = p.s; ctx.lineCap = 'round';
        if (p.glow) { ctx.shadowColor = p.c; ctx.shadowBlur = 10; }
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2); ctx.stroke();
        ctx.shadowBlur = 0;
      }
    }
    ctx.globalAlpha = 1;
    raf = P.length || R.length ? requestAnimationFrame(frame) : 0;
    if (!raf) { last = 0; ctx.clearRect(0, 0, innerWidth, innerHeight); }
  }
  const wake = () => { if (!raf) raf = requestAnimationFrame(frame); };
  return {
    burst(x, y, n, o) {
      const now = performance.now();
      for (let k = 0; k < n; k++) {
        const ang = o.up ? rnd(-Math.PI * 0.95, -Math.PI * 0.05) : rnd(0, Math.PI * 2), sp = rnd(0.3, 1) * o.speed;
        P.push({ x: x + rnd(-20, 20), y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - (o.shred ? 4 : 0), grav: o.grav,
          s: rnd(...o.size), c: o.colors[k % o.colors.length], life: o.life * rnd(0.6, 1.1), t0: now,
          rot: rnd(0, 6), vr: rnd(-0.3, 0.3), shred: o.shred, glow: o.glow });
      }
      wake();
    },
    ring(x, y, c) { R.push({ x, y, c, t0: performance.now() }); wake(); },
    stop() { cancelAnimationFrame(raf); removeEventListener('resize', fit); },
  };
}

// The piece flies off the card into your pack: a copy of its photograph arcs, shrinking and spinning, to the sidebar's
// vitals panel (or the bottom-right corner when there's no sidebar), and lands there with a cyan pulse and a tag
// saying what went in. Picture only: it was granted when the bag tore.
function flyToPack(box, it) {
  const src = box?.querySelector('img');
  if (!src || calm()) return;
  const a = src.getBoundingClientRect();
  const dock = [...document.querySelectorAll('.foot-dock .fd-pack, #vitals-section, #sidebar')].find((el) => el.offsetParent && el.getBoundingClientRect().width > 0);
  const d = dock ? dock.getBoundingClientRect() : { left: innerWidth - 90, top: innerHeight - 90, width: 60, height: 60 };
  const tx = d.left + d.width / 2 - (a.left + a.width / 2), ty = d.top + Math.min(d.height, 80) / 2 - (a.top + a.height / 2);
  const fly = src.cloneNode();
  fly.className = 'gb-fly';
  Object.assign(fly.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
  document.body.appendChild(fly);
  src.style.visibility = 'hidden';
  const anim = fly.animate([
    { transform: 'perspective(800px) translate(0, 0) scale(1) rotateY(0deg) rotateZ(0deg)', opacity: 1 },
    { transform: `perspective(800px) translate(${tx * 0.45}px, ${ty * 0.45 - 140}px) scale(0.55) rotateY(180deg) rotateZ(-160deg)`, opacity: 1, offset: 0.5 },
    { transform: `perspective(800px) translate(${tx}px, ${ty}px) scale(0.08) rotateY(360deg) rotateZ(-360deg)`, opacity: 0.2 },
  ], { duration: 620, easing: 'cubic-bezier(.45,.05,.55,.95)' });
  anim.onfinish = () => {
    fly.remove();
    sfx('gearbag-stow');
    const tag = document.createElement('div');
    tag.className = 'gb-landed';
    tag.textContent = `+ ${it.qty > 1 ? `${it.qty} × ` : ''}${it.name}`;
    Object.assign(tag.style, { left: `${d.left + d.width / 2}px`, top: `${d.top + Math.min(d.height, 80) / 2}px` });
    document.body.appendChild(tag);
    setTimeout(() => tag.remove(), 1300);
  };
}
