// THE PLACE A DISSOCIATIVE PUTS YOU, DRAWN (docs/proposals/altered-states.md, part B). The server says which one
// (`trip_space`, server/engine/dreamscape.js), and only to you. This lays it over whatever 3-D view you were in, on a
// canvas and a WebGL context of its own, so the room or the cockpit underneath stays built and coming back is instant.
//
// HOW YOU GET THERE. You watch yourself go down (freelook-view.js footGone), the view stops on its last frame, and that
// frame turns out to be a lit rectangle that slides away from you. That's your room from then on: a picture of it, a
// long way off. It's the only light there is.
// ⚠ IT'S A STILL, ON PURPOSE. Nobody finds out what's being done to their body until they're back in it (David,
// 2026-12-26), and a live picture would show who's got their hand in your pocket.
//
// WHAT'S WHERE. The places' numbers and the walking are client/shared/trip-space.js, which the server and the gate read
// too; the drawing is gl/trip-space-glsl.js, one program a place. This is the page: the camera, the keys, the words on
// things and the way in and out. It decides nothing. Walking into a way out types `move <dir>`, looking at something types
// `examine <name>`, and "Force yourself back" types `wake`; the server says what comes of each.
//
// IN A SEAT (`seat: true`) there's no room to walk to on the server, because the vehicle goes on moving yours, so all the
// places come at once and this goes from one to the next by itself.
//
// A drug with no `space` gets its last frame, blurred and dark: your eyes are shut and the words say the rest.
import { loadCss } from '../../../shared/dom.js';
import { prefersReducedMotion } from '../../../shared/settings.js';
import { SPACE_KINDS, createWalk, stepWalk, eyeOf, windowOf, fillAt, goneBy, groundAt, startAt, spaceOf } from '../../../shared/trip-space.js';
import { claimSeatKeyboard, endSeatKeyboard } from './seat-keys.js';
import { startProgram, programsSettled } from './gl/core/program.js';
import { watchLoss } from './gl/core/lost.js';
import { filterBound } from './gl/core/texture.js';
import { comicOn } from './gl/house-style.js';
import { TRIP_VS, TRIP_TINT, tripSpaceFS } from './gl/trip-space-glsl.js';

const CSS = await loadCss(new URL('./trip-space.css', import.meta.url));
const TAN = 0.62;                 // half the upright angle of the lens, as a tangent
const RAD = Math.PI / 180;
const LOOK = 0.16;                // degrees a pixel of drag, the camera's own (freecam.js)
const SWAP_S = 0.55, HOME_S = 1.5, FOUND_S = 0.9;
const WAIT_MS = 4000;             // a step the server never answered puts you back where you were
const VEIL = [0.028, 0.031, 0.042];
const RES = { min: 0.4, max: 1, start: 0.75, slow: 24, quick: 14 };

let T = null;
/** Whether one's up. */
export const tripSpaceUp = () => !!T;

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };

// ── WHERE IT GOES, AND WHAT YOU LAST SAW ─────────────────────────────────────
// The view on screen: the street or a room on foot, or a seat's. With none up it's the room pane.
function hostNow() {
  const seen = (n) => { if (!n?.isConnected) return null; const r = n.getBoundingClientRect(); return r.width > 40 && r.height > 40 ? n : null; };
  const wrap = [...document.querySelectorAll('.ws-wrap')].filter((w) => !w.closest('.tsp') && seen(w))
    .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  return seen(document.querySelector('#area-content .fl-view')) || seen(document.getElementById('fsim-root')) || seen(wrap?.closest('[id$="-root"]')) || seen(wrap) || document.getElementById('area-content') || document.body;
}
// Its last frame on a canvas of ours. On desktop the street is painted by a worker on a canvas laid over the view's own
// (board-cover.js says why), so the top one that isn't blank is it.
function lastSight(host) {
  const list = [...host.querySelectorAll('canvas.foot-worker-canvas'), ...host.querySelectorAll('canvas.ws-canvas:not(.foot-worker-canvas)')];
  for (const c of list) {
    if (!(c.width > 0 && c.height > 0) || getComputedStyle(c).display === 'none') continue;
    try {
      const k = Math.min(1, 1600 / c.width), o = document.createElement('canvas');
      o.width = Math.max(2, Math.round(c.width * k)); o.height = Math.max(2, Math.round(c.height * k));
      const x = o.getContext('2d', { willReadFrequently: true });
      x.drawImage(c, 0, 0, o.width, o.height);
      const p = document.createElement('canvas'); p.width = p.height = 12;
      const px = p.getContext('2d', { willReadFrequently: true }); px.drawImage(o, 0, 0, 12, 12);
      const d = px.getImageData(0, 0, 12, 12).data; let sum = 0, lit = 0;
      for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 765; sum += v; if (d[i + 3] > 0 && v > 0.008) lit++; }
      if (lit > 8) return { pic: o, mean: sum / 144, aspect: o.width / o.height, seen: true };
    } catch { /* a canvas that won't copy: the next */ }
  }
  // nothing was drawn, in the text client's pane: a warm rectangle, which is as much of a room as there was
  const o = document.createElement('canvas'); o.width = 320; o.height = 180;
  const x = o.getContext('2d'), g = x.createRadialGradient(160, 70, 10, 160, 90, 190);
  g.addColorStop(0, '#e9c79a'); g.addColorStop(0.55, '#8a6b4d'); g.addColorStop(1, '#2b2320');
  x.fillStyle = g; x.fillRect(0, 0, 320, 180);
  return { pic: o, mean: 0.4, aspect: 16 / 9, seen: false };
}

// ── THE MESSAGE ──────────────────────────────────────────────────────────────
/**
 * `ctx` is what the page lends it: `send(cmd)` types a command, `say(text)` puts a line in the log, and `gone(then)` plays
 * you going down on whatever view is up, calls `then` once there's a last frame to take and says whether it can, and
 * `rise(seen)` is the way back up. The Lab hands in a picture of its own (`sight`).
 */
export function tripSpace(msg, ctx = {}) {
  if (!msg?.on) { if (T) goHome(T); return; }
  const place = msg.seat ? null : { zone: msg.zone, name: msg.name || '', space: spaceOf(msg.space), exits: msg.exits || [], objects: msg.objects || [], figure: msg.figure || null };
  if (T && !T.home) {
    if (msg.seat) return;
    if (T.place?.zone === place.zone) { T.place.figure = place.figure; return; }
    T.next = place;                       // drawn once the veil's right down (frame)
    if (T.veilTo < 1) { T.veilTo = 1; }
    warmProgram(T, place.space?.kind);
    return;
  }
  if (T) drop(T);
  const seat = msg.seat ? (msg.spaces || []).map((s, i) => ({ zone: i, name: s.name || '', text: s.text, space: spaceOf(s.space), exits: s.exits || [], objects: s.objects || [], figure: null })) : null;
  if (msg.seat && !seat.length) return;
  open(seat ? seat[0] : place, { ...ctx, seat });
}
/** Gone with no way back up: a new sign-in, or the view it was over has shut for good. */
export function dropTripSpace() { if (T) { T.ctx.rise?.(false); drop(T); } }

function open(place, ctx) {
  const calm = prefersReducedMotion();
  const me = T = { ctx, seat: ctx.seat || null, place, next: null, calm, root: null, raf: 0, last: 0, t: 0, veil: 0, veilTo: 0, progs: new Map(), walk: null, home: null, keys: new Set(), drag: null, stick: null,
    res: RES.start, ms: 16, words: [], fig: null, sight: ctx.sight || null, up: false, seed: Math.random() * 40, waitAt: 0, noteTill: 0 };
  // its program starts compiling now, and has as long as you take to fall down
  build(me);
  warmProgram(me, place.space?.kind);
  const begin = () => { if (T === me && !me.up) mount(me); };
  // ⚠ A WEBGL CANVAS ONLY COPIES STRAIGHT AFTER IT'S PAINTED. The shot calls back then; without one this waits a frame, and
  // a frame asked for now runs after the view's own, which was asked for first.
  if (ctx.gone && !me.seat && !calm && ctx.gone(begin)) { setTimeout(begin, 9000); return; }   // (the view shut half way down)
  requestAnimationFrame(begin); setTimeout(begin, 500);
}

function build(me) {
  if (!document.getElementById('tsp-css')) { const s = el('style'); s.id = 'tsp-css'; s.textContent = CSS; document.head.appendChild(s); }
  const root = me.root = el('div', 'tsp tsp-in');
  root.tabIndex = -1; root.setAttribute('role', 'region');
  me.canvas = el('canvas', 'tsp-gl');
  me.wordsEl = el('div'); me.note = el('div', 'tsp-note'); me.note.setAttribute('aria-live', 'polite');
  const foot = el('div', 'tsp-foot'), back = el('button', 'tsp-btn', 'Force yourself back');
  me.ways = el('span'); me.ways.style.display = 'contents';
  back.type = 'button';
  // it costs you (plugins/trip forceOut), so it says so before it does it
  back.addEventListener('click', () => {
    if (!back.classList.contains('tsp-sure')) {
      back.classList.add('tsp-sure'); back.textContent = "You'll come round sick. Come back anyway?";
      me.sureT = setTimeout(() => { back.classList.remove('tsp-sure'); back.textContent = 'Force yourself back'; }, 5000);
      return;
    }
    clearTimeout(me.sureT); back.disabled = true;
    setTimeout(() => { if (T === me) { back.disabled = false; back.classList.remove('tsp-sure'); back.textContent = 'Force yourself back'; } }, WAIT_MS);
    me.ctx.send?.('wake');
  });
  foot.append(me.ways, back);
  root.append(me.canvas, me.wordsEl, me.note, foot);
  const gl = me.gl = me.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (gl) { me.vao = gl.createVertexArray(); me.tex = gl.createTexture(); }
  me.loss = watchLoss(me.canvas, { name: 'trip-space', onLost: () => { me.gl = null; if (me.up) shut(me); } });
}

function mount(me) {
  const host = hostNow();
  me.sight ??= lastSight(host);
  me.up = true;
  me.host = host;
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.appendChild(me.root);
  if (me.gl) takePicture(me);
  bind(me);
  claimSeatKeyboard(me.root, { label: 'UNDER' });
  // whatever was held down in the view underneath is let go of, or a key held as you went under is held for good
  try { window.dispatchEvent(new Event('blur')); } catch { /* a stub */ }
  enter(me, me.place, true);
  void me.root.offsetWidth;
  me.root.classList.add(me.calm ? 'tsp-slow' : 'tsp-fade');
  me.root.classList.remove('tsp-in');
  // the first frame of it IS the last frame you saw, so it goes on with no fade at all
  if (!me.calm && me.gl && me.place.space && me.sight.seen) { me.root.classList.remove('tsp-fade'); me.still = stillOver(me); }
  // the view underneath stops painting while this hides it (freelook-view.js frame)
  me.root.dataset.cover = me.calm ? '' : 'freeze';
  if (me.calm) setTimeout(() => { if (T === me && !me.home) me.root.dataset.cover = 'freeze'; }, 1700);
  me.last = performance.now();
  me.raf = requestAnimationFrame(frame);
}
// The picture as a plain element, over the canvas until its program's ready to draw the same thing.
function stillOver(me) {
  const c = me.sight.pic; c.className = 'tsp-still'; me.root.insertBefore(c, me.wordsEl);
  return c;
}
function shut(me) { me.root.classList.add('tsp-shut'); if (!me.still && me.sight) me.still = stillOver(me); }

function takePicture(me) {
  const gl = me.gl, { pic } = me.sight;
  gl.bindTexture(gl.TEXTURE_2D, me.tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  // sRGB, so what the shader reads is light and its small levels are the room's own light added up properly
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, pic);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  filterBound(gl, { mip: true, wrap: gl.CLAMP_TO_EDGE });
  // a dark room still has to light the place: it's turned up as it goes, and no further than it takes
  me.bright = Math.max(1, Math.min(5, 0.42 / Math.max(0.03, me.sight.mean)));
}

function warmProgram(me, kind) {
  if (!me.gl || !kind || !SPACE_KINDS[kind] || me.progs.has(kind)) return;
  const fs = tripSpaceFS(kind, matchMedia?.('(pointer: coarse)').matches);
  me.progs.set(kind, { p: startProgram(me.gl, TRIP_VS, fs), ok: 0, u: null });
}
function programOf(me, kind) {
  const P = me.progs.get(kind), gl = me.gl;
  if (!P || P.ok < 0) return null;
  if (P.ok) return P;
  if (!programsSettled(gl, [P.p])) return null;
  if (!gl.getProgramParameter(P.p, gl.LINK_STATUS)) {
    if (!gl.isContextLost()) console.warn('[trip-space] ' + kind + ':', gl.getAttachedShaders(P.p)?.map((s) => gl.getShaderInfoLog(s)).join('\n') || gl.getProgramInfoLog(P.p));
    P.ok = -1; return null;
  }
  P.u = {}; const n = gl.getProgramParameter(P.p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(P.p, i), name = a.name.replace('[0]', ''); P.u[name] = gl.getUniformLocation(P.p, a.name); }
  P.ok = 1;
  return P;
}

// ── BEING IN ONE ─────────────────────────────────────────────────────────────
const KEYS = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'Left thumb walks, right thumb looks round.' : 'W A S D walks. Drag to look round.';
function enter(me, place, first = false) {
  me.place = place;
  const kind = place.space?.kind;
  me.root.setAttribute('aria-label', place.name || 'Somewhere else');
  me.walk = kind ? createWalk(kind, { exits: place.exits.length, fill: fillAt(kind, TAN), calm: me.calm, intro: first }) : null;
  me.fig = null; me.figT = 0; me.waitAt = 0;
  me.root.classList.toggle('tsp-shut', !kind || !me.gl);
  if (!kind || !me.gl) shut(me); else if (!first) { me.still?.remove(); me.still = null; }
  for (const x of place.exits) warmProgram(me, x.kind);
  // the words on things, and the ways out by name. With nowhere drawn they're a row of buttons instead
  me.wordsEl.replaceChildren(); me.ways.replaceChildren(); me.words = [];
  const word = (text, cls, go) => { const b = el('button', 'tsp-word' + cls, text); b.type = 'button'; b.addEventListener('click', go); me.wordsEl.append(b); return b; };
  const look = (o) => () => { if (me.seat) say(me, o.look || 'You look at it for a while.'); else me.ctx.send?.('examine ' + o.name); };
  const objects = place.objects.map((o) => (typeof o === 'string' ? { name: o } : o)).filter((o) => o.name);
  if (me.walk) {
    const [sx, sz] = startAt(kind), K = SPACE_KINDS[kind];
    objects.slice(0, 5).forEach((o, i) => {
      const at = K.wall ? { x: Math.sin((i * 90 + 45) * RAD) * 1.2, y: 0.9 + 0.35 * (i % 2), z: -Math.cos((i * 90 + 45) * RAD) * 1.2 }
        : { x: sx + Math.sin((38 + i * 71) * RAD) * (4.4 + i), y: 0.7 + 0.5 * (i % 3), z: sz - Math.cos((38 + i * 71) * RAD) * (4.4 + i) };
      if (!K.wall) at.y += groundAt(kind, at.x, at.z, 0);
      me.words.push({ b: word(o.name, '', look(o)), at, far: K.wall ? 6 : 13 });
    });
    me.walk.gates.forEach((g, i) => { const x = place.exits[i]; if (x) me.words.push({ b: word(x.name || 'further in', ' tsp-gate', () => leave(me, i)), at: { x: g.x, y: K.wall ? 1.5 : 1.7 + groundAt(kind, g.x, g.z, 0), z: g.z }, far: 60, gate: true }); });
  } else {
    objects.slice(0, 5).forEach((o) => { const b = el('button', 'tsp-btn', o.name); b.type = 'button'; b.addEventListener('click', look(o)); me.ways.append(b); });
    place.exits.slice(0, 3).forEach((x, i) => { const b = el('button', 'tsp-btn', x.name || 'Further in'); b.type = 'button'; b.addEventListener('click', () => leave(me, i)); me.ways.append(b); });
  }
  if (me.seat) say(me, place.text || place.name);
  note(me, first && me.walk ? KEYS : '', 6000);
}
function note(me, text, ms = 5000) { me.note.textContent = text || me.note.textContent; me.note.classList.toggle('on', !!text); me.noteTill = text ? performance.now() + ms : 0; }
// In a seat the words are ours to print. The log may be folded away behind the cab, so they're on the picture too.
function say(me, text) { me.ctx.say?.(text); if (me.up && me.root) setTimeout(() => { if (T === me && !me.home) note(me, text, 9000); }, 30); }

// Out by a way out: the place goes, and the next one comes up as what's there when you can see again.
function leave(me, i) {
  const x = me.place.exits[i];
  if (!x || me.waitAt || me.home || me.next) return;
  me.waitAt = performance.now(); me.veilTo = 1; me.keys.clear(); me.stick = null;
  if (me.seat) me.next = me.seat[x.to] || me.seat[0];
  else me.ctx.send?.('move ' + x.dir);
}

// COMING BACK. Your room comes at you as fast as it went, and you're in it.
function goHome(me) {
  if (me.home) return;
  if (!me.up) { me.ctx.rise?.(false); drop(me); return; }
  me.home = { t: 0, D: me.walk?.D ?? 0, yaw: me.walk?.yaw || 0, pitch: me.walk?.pitch || 0, x: me.walk?.x || 0 };
  me.root.dataset.cover = '';                     // the view underneath paints again, ready to be seen
  me.wordsEl.replaceChildren(); me.words = []; me.note.classList.remove('on'); me.root.querySelector('.tsp-foot')?.remove();
  me.keys.clear();
  me.ctx.rise?.(!me.calm);
  if (me.calm || !me.walk || !me.gl) { me.root.classList.add('tsp-slow', 'tsp-out'); setTimeout(() => { if (T === me) drop(me); }, 1700); }
}
function drop(me) {
  cancelAnimationFrame(me.raf);
  clearTimeout(me.sureT);
  me.unbind?.();
  if (me.up) endSeatKeyboard(me.root);
  me.root?.remove();
  me.loss?.dispose();   // before it's thrown away, or that's told round as a crash (core/lost.js)
  me.gl?.getExtension('WEBGL_lose_context')?.loseContext();
  me.gl = null;
  if (T === me) T = null;
}

// ── KEYS AND LOOKING ─────────────────────────────────────────────────────────
const WALK = { w: [1, 0], arrowup: [1, 0], s: [-1, 0], arrowdown: [-1, 0], a: [0, -1], d: [0, 1], arrowleft: 'l', arrowright: 'r', q: 'l', e: 'r' };
const NOT_TEXT = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file', 'image']);
const typing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !NOT_TEXT.has((a.type || 'text').toLowerCase()))); };
function bind(me) {
  // ⚠ CAPTURED, SO NOTHING UNDER IT HEARS THEM. The room or the seat is still there and still listening, and a W meant for
  // here would walk your body off down the street. Keys coming UP go through, so what it had held is let go of.
  const onKey = (e) => {
    if (me.home || typing() || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (e.type === 'keyup') { me.keys.delete(k); return; }
    if (k.length > 1 && !WALK[k] && k !== ' ' && k !== 'shift') return;     // Escape, Tab, Enter and the F keys are the page's
    if ((k === ' ' || k === 'enter') && document.activeElement?.closest?.('.tsp button')) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (WALK[k]) me.keys.add(k);
  };
  const turn = (dx, dy) => { const W = me.walk; if (!W || me.home) return; W.yaw += dx * LOOK; W.pitch = Math.max(-75, Math.min(75, W.pitch - dy * LOOK)); };
  // mouse look left on (the pointer's locked to the view underneath): it's ours now
  const onMove = (e) => { if (!document.pointerLockElement || me.home) return; e.stopImmediatePropagation(); turn(e.movementX || 0, e.movementY || 0); };
  const down = (e) => {
    if (e.target.closest?.('button')) return;
    e.preventDefault(); me.root.focus({ preventScroll: true });
    const r = me.root.getBoundingClientRect();
    if (e.pointerType !== 'mouse' && e.clientX - r.left < r.width / 2 && !me.stick) me.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, f: 0, a: 0 };
    else if (!me.drag) { me.drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; me.root.classList.add('tsp-drag'); }
    try { me.root.setPointerCapture(e.pointerId); } catch { /* gone already */ }
  };
  const move = (e) => {
    if (me.stick?.id === e.pointerId) { me.stick.a = Math.max(-1, Math.min(1, (e.clientX - me.stick.x) / 55)); me.stick.f = Math.max(-1, Math.min(1, (me.stick.y - e.clientY) / 55)); return; }
    if (me.drag?.id !== e.pointerId) return;
    turn((e.clientX - me.drag.x) * (e.pointerType === 'mouse' ? 1 : 2), (e.clientY - me.drag.y) * (e.pointerType === 'mouse' ? 1 : 2));
    me.drag.x = e.clientX; me.drag.y = e.clientY;
  };
  const up = (e) => { if (me.stick?.id === e.pointerId) me.stick = null; if (me.drag?.id === e.pointerId) { me.drag = null; me.root.classList.remove('tsp-drag'); } };
  const hush = (e) => e.stopPropagation();
  const let1 = () => { me.keys.clear(); me.stick = null; };
  window.addEventListener('keydown', onKey, true); window.addEventListener('keyup', onKey, true);
  window.addEventListener('mousemove', onMove, true); window.addEventListener('blur', let1);
  me.root.addEventListener('pointerdown', down); me.root.addEventListener('pointermove', move); me.root.addEventListener('pointerup', up); me.root.addEventListener('pointercancel', up);
  for (const n of ['pointerdown', 'mousedown', 'click', 'wheel', 'contextmenu', 'touchstart', 'dblclick']) me.root.addEventListener(n, hush);
  me.unbind = () => {
    window.removeEventListener('keydown', onKey, true); window.removeEventListener('keyup', onKey, true);
    window.removeEventListener('mousemove', onMove, true); window.removeEventListener('blur', let1);
  };
}

// ── A FRAME ──────────────────────────────────────────────────────────────────
const smooth = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); };
const wrap180 = (a) => ((a + 180) % 360 + 360) % 360 - 180;
function frame(now) {
  const me = T;
  if (!me?.up) return;
  me.raf = requestAnimationFrame(frame);
  const raw = now - me.last, dt = Math.min(0.06, Math.max(0, raw / 1000)); me.last = now;
  // its view was rebuilt under it (a new window, big screen): go with it
  if (!me.root.isConnected) { if (me.home) { drop(me); return; } me.host = hostNow(); me.host.appendChild(me.root); }
  if (me.noteTill && now > me.noteTill) { me.note.classList.remove('on'); me.noteTill = 0; }
  if (!me.walk || !me.gl) {   // nowhere drawn: the next one's words come up in its place
    if (me.next) { const n = me.next; me.next = null; me.veil = me.veilTo = 0; enter(me, n); }
    else if (me.waitAt && now - me.waitAt > WAIT_MS) me.waitAt = 0;
    return;
  }
  step(me, dt, now);
  if (T === me) draw(me, raw);
}

function step(me, dt, now) {
  const W = me.walk;
  me.t += dt * (me.calm ? 1 / 7 : 1);
  if (me.walk) me.walk.clock = me.t;   // the ground under you is the ground that's drawn
  if (me.home) {
    const H = me.home; H.t += dt;
    const k = smooth(H.t / HOME_S);
    W.t += dt;
    W.D = H.D * Math.pow(W.near / H.D, k); W.x = H.x * (1 - k);
    W.yaw = H.yaw - wrap180(H.yaw) * smooth(H.t / (HOME_S * 0.6)); W.pitch = H.pitch * (1 - k);
    me.veil += (0 - me.veil) * Math.min(1, dt * 6);
    if (H.t > HOME_S * 0.92 && !H.off) { H.off = true; me.root.classList.add('tsp-fade', 'tsp-out'); setTimeout(() => { if (T === me) drop(me); }, 520); }
    return;
  }
  const P = programOf(me, W.kind), ready = !!P;
  // the drug's cut between one and the next, and the lifting of it
  me.veil += Math.sign(me.veilTo - me.veil) * Math.min(Math.abs(me.veilTo - me.veil), dt / (me.veilTo ? SWAP_S : FOUND_S));
  if (me.veilTo === 1 && me.veil >= 1) {
    if (me.next) { const n = me.next; me.next = null; enter(me, n); warmProgram(me, n.space?.kind); if (!me.walk) { me.veil = me.veilTo = 0; return; } }
    else if (me.waitAt && now - me.waitAt > WAIT_MS) { me.waitAt = 0; [W.x, W.z] = startAt(W.kind); W.vx = W.vz = 0; W.push = 0; }
    if (!me.waitAt && !me.next && programOf(me, me.walk.kind)) me.veilTo = 0;
    if (me.progs.get(me.walk.kind)?.ok < 0) { me.walk = null; me.veil = 0; me.veilTo = 0; shut(me); return; }
    // ⚠ `W` is the place you've just left, stood in its way out: stepped again it's walked out of, by the new one's exits
    if (me.walk !== W) return;
  }
  if (!ready) { if (me.progs.get(W.kind)?.ok < 0) { me.walk = null; shut(me); } return; }   // the first time: the still holds
  const inp = { fwd: 0, side: 0 };
  if (!me.waitAt) {
    for (const k of me.keys) { const m = WALK[k]; if (m === 'l') W.yaw -= 80 * dt; else if (m === 'r') W.yaw += 80 * dt; else if (m) { inp.fwd += m[0]; inp.side += m[1]; } }
    if (me.stick) { inp.fwd += me.stick.f; inp.side += me.stick.a; }
    inp.fwd = Math.max(-1, Math.min(1, inp.fwd)); inp.side = Math.max(-1, Math.min(1, inp.side));
  }
  const out = stepWalk(W, dt, W.intro < 0.35 ? {} : inp);
  if (out >= 0 && !me.waitAt) leave(me, out);
  company(me, dt);
}

// SOMEBODY'S HERE. They come and go while you're looking the other way, and they don't let you get to them.
const COMPANY = { near: 5, off: 9.5 };
function company(me, dt) {
  const W = me.walk, K = SPACE_KINDS[W.kind], want = !!me.place.figure && !K.wall;
  const seenAt = (f) => { const a = Math.atan2(f.x - W.x, -(f.z - W.z)) / RAD; return Math.abs(wrap180(a - W.yaw)) < 58; };
  me.figT += dt;
  if (want && !me.fig) {
    const b = (W.kind === 'farend' ? 180 : 128) * RAD, f = { x: W.x + Math.sin(b) * COMPANY.off, z: W.z - Math.cos(b) * COMPANY.off };
    if (W.kind === 'farend') f.x = 0.7; if (W.kind === 'shelf') { f.x = 6; f.z = 6; }
    if (W.intro >= 1 && (!seenAt(f) || me.figT > 25)) me.fig = f;
  } else if (!want && me.fig && (!seenAt(me.fig) || me.figT > 25)) me.fig = null;
  if (me.fig) {
    const dx = me.fig.x - W.x, dz = me.fig.z - W.z, d = Math.hypot(dx, dz) || 1;
    if (d < COMPANY.near) { me.fig.x += (dx / d) * (COMPANY.near - d); me.fig.z += (dz / d) * (COMPANY.near - d); }
  } else if (want === !!me.fig) me.figT = 0;
}

function draw(me, raw) {
  const gl = me.gl, W = me.walk; if (!gl || !W) return;
  const P = programOf(me, W.kind);
  if (!P) return;
  // as sharp as it can be and still keep up. It's a soft place, so half the pixels is no great loss
  if (raw > 0 && raw < 200) me.ms += (raw - me.ms) * 0.06;
  me.resAt = (me.resAt || 0) + 1;
  if (me.resAt > 45) { if (me.ms > RES.slow && me.res > RES.min) { me.res = Math.max(RES.min, me.res * 0.85); me.resAt = 0; } else if (me.ms < RES.quick && me.res < RES.max) { me.res = Math.min(RES.max, me.res * 1.08); me.resAt = 0; } }
  const cw = me.root.clientWidth || 2, ch = me.root.clientHeight || 2, w = Math.max(2, Math.round(cw * me.res)), h = Math.max(2, Math.round(ch * me.res));
  if (me.canvas.width !== w || me.canvas.height !== h) { me.canvas.width = w; me.canvas.height = h; }
  const y = W.yaw * RAD, p = W.pitch * RAD, cy = Math.cos(y), sy = Math.sin(y), cp = Math.cos(p), sp = Math.sin(p), ey = eyeOf(W);
  const R = [cy, 0, sy], F = [sy * cp, sp, -cy * cp], U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
  const win = windowOf(W), u = P.u, near = Math.max(0, 1 - (W.D - W.near) / 6), tint = me.place.space?.tint || TRIP_TINT[W.kind];
  gl.viewport(0, 0, w, h);
  gl.useProgram(P.p); gl.bindVertexArray(me.vao);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, me.tex);
  gl.uniform1i(u.uPic, 0);
  gl.uniform2f(u.uRes, w, h); gl.uniform3f(u.uEye, W.x, ey, W.z);
  gl.uniformMatrix3fv(u.uCam, false, [...R, ...U, ...F]);
  gl.uniform1f(u.uFov, TAN); gl.uniform1f(u.uEdge, Math.max(1e-4, Math.min(1, (W.D - W.near) / Math.max(0.05, W.near * 0.5)) * Math.min(0.05 / win.h, 0.07)));
  gl.uniform1f(u.uT, me.t); gl.uniform1f(u.uSeed, me.place.space?.seed ?? 3.7);
  gl.uniform1f(u.uVeil, smooth(me.veil)); gl.uniform3fv(u.uVeilCol, VEIL);
  // the place comes up out of the dark round it, and until it has the picture's in front of everything
  const g = goneBy(W);
  gl.uniform1f(u.uLit, smooth(g / 0.45)); gl.uniform1f(u.uOver, 1 - smooth((g - 0.3) / 0.3)); gl.uniform1f(u.uInk, comicOn() ? 1.7 : 0);
  gl.uniform4f(u.uWin, win.x, win.y, win.z, win.h);
  gl.uniform3f(u.uWinA, me.sight.aspect, 1 + (me.bright - 1) * (1 - near), 1);
  gl.uniform3fv(u.uTint, tint);
  const gates = new Float32Array(12);
  W.gates.forEach((g, i) => { gates.set([g.x, g.z, SPACE_KINDS[W.kind].wall ? 0 : smooth((W.t - 5) / 6), i * 0.37 + 0.2], i * 4); });
  gl.uniform4fv(u.uGate, gates);
  const f = me.fig; gl.uniform4f(u.uFig, f?.x || 0, f ? (W.kind === 'continents' ? ey - 1.62 : groundAt(W.kind, f.x, f.z, me.t)) : 0, f?.z || 0, f ? 1 : 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (me.still) { me.still.remove(); me.still = null; }
  // the words, where the things are
  for (const o of me.words) {
    const dx = o.at.x - W.x, dy = o.at.y - ey, dz = o.at.z - W.z, zc = dx * F[0] + dy * F[1] + dz * F[2], d = Math.hypot(dx, dy, dz);
    const sx = (dx * R[0] + dy * R[1] + dz * R[2]) / Math.max(0.01, zc) / TAN, sv = (dx * U[0] + dy * U[1] + dz * U[2]) / Math.max(0.01, zc) / TAN, asp = cw / ch;
    // clear when you look at it, and gone at the edge of your eye
    const on = zc < 0.3 || W.intro < 1 ? 0 : (o.gate ? 0.85 : 0.75) * smooth(1.25 - Math.hypot(sx / asp, sv * 0.8) * 1.5) * smooth((o.far - d) / 3) * (1 - me.veil);
    const show = on > 0.04;
    if (show) o.b.style.transform = `translate(${((sx / asp * 0.5 + 0.5) * cw).toFixed(1)}px, ${((0.5 - sv * 0.5) * ch).toFixed(1)}px) translate(-50%, -50%)`;
    if (o.on !== show) { o.on = show; o.b.style.pointerEvents = show ? 'auto' : 'none'; o.b.tabIndex = show ? 0 : -1; o.b.setAttribute('aria-hidden', String(!show)); }
    o.b.style.opacity = on.toFixed(2);
  }
}

/** One frame by hand, for the gate and the Room Lab, whose page may be hidden and never given one. */
export function tickTripSpace(ms = 16.7) { if (!T?.up) return false; cancelAnimationFrame(T.raf); frame(T.last + ms); if (T) cancelAnimationFrame(T.raf); return !!T; }
/** ...and what's up now. */
export const tripSpaceState = () => (T ? { kind: T.walk?.kind || null, up: T.up, home: !!T.home, D: T.walk?.D, near: T.walk?.near, x: T.walk?.x, z: T.walk?.z, yaw: T.walk?.yaw, veil: T.veil, res: T.res, ms: T.ms, ready: !!(T.gl && T.walk && programOf(T, T.walk.kind)), zone: T.place?.zone, walk: T.walk } : null);
