// ROOM · A HOLOGRAM IN THE ROOM'S OWN PICTURE. A door's card or keypad (room-lock.js) and a lift's panel (room-lift.js)
// are pages, laid out by the browser. Laid over the picture they had no depth: somebody stood in front of one was
// behind it, and the whole card switched off whenever a guess said something covered one corner. So the page is
// photographed into a canvas here and drawn in the room as a decal with the room's own depth (gl/interiors.js, the
// `holo` pass), and the page itself stays over it, unseen, for its real buttons.
//
// A photograph is an SVG with the page inside it (foreignObject), its sheet and faces written into it, since an image
// can load nothing. One is taken when the page changes, and every ANIM_MS while something on it is moving.
//
// ⚠ A BROWSER THAT WON'T GIVE THE PICTURE BACK (it marks the canvas tainted) sets `holoWorks()` false, and the caller
// shows the page itself as it used to.

import { comicOn } from './gl/house-style.js';

const PAD = 26;        // px of the page's glow kept round it
// canvas pixels a page pixel: one you can read is sharp, one in a room you're only looking into is a quarter the size
const SHARP = 2, FAR = 1;
// ⚠ THE FACES LAND A BEAT AFTER THE IMAGE SAYS IT'S READY the first time (its words were missing, 2026-12-16), so each
// photograph is put down again this long after, and later again: on a busy machine the faces took longer than the first
const SETTLE_MS = [160, 600, 1800, 5000];
const ANIM_MS = 80;    // how often a page with something moving on it is taken again
const AT_ONCE = 2;     // photographs being taken at a time, every page's together
let works = true, taking = 0;
export const holoWorks = () => works;

// :hover and :active can't happen in a photograph: the page's own pointer puts these classes on instead (trackHot)
const still = (css) => css.replace(/:hover/g, '.rl-hot').replace(/:active/g, '.rl-down').replace(/:focus-visible/g, '.rl-focus');

// the faces, as data, each fetched once
const faces = new Map();
const faceOf = (name, file, weight = '') => {
  if (!faces.has(file)) faces.set(file, fetch(new URL(`../../../shared/fonts/${file}.woff2`, import.meta.url)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
    .then((b) => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s); }));
  return faces.get(file).then((d) => `@font-face{font-family:'${name}';${weight}src:url(data:font/woff2;base64,${d})}`, () => '');
};

const attrsOf = (el) => [...(el?.attributes || [])].filter((a) => a.name !== 'style' && !a.name.startsWith('on') && /^[a-z][\w-]*$/i.test(a.name)).map((a) => ` ${a.name}="${esc(a.value)}"`).join('');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/**
 * One page's photograph. `css` is its sheets, `fonts` [[family, file]]. `size()` is its [w, h] in px. `tick(now)`
 * takes a new one when it's due; `src` is the canvas once there's one in it.
 */
export function createHolo({ el, css, fonts, size }) {
  // ⚠ PAINTED BY THE CPU ('willReadFrequently', said the first time it's asked for): the street's worker is sent a copy
  // of it (glass/room-carry.js), and each copy off a canvas on the GPU held the page till the card gave the pixels back.
  const canvas = document.createElement('canvas');
  canvas.getContext('2d', { willReadFrequently: true });
  const sheet = still(css), vars = [...new Set([...css.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]))];
  let dirty = true, busy = false, at = -1e9, ready = false, head = null, sig = '', dims = null, fresh = false, gone = false, comic = null, scale = FAR, again = null, last = null;
  // ⚠ NOT THE PAGE'S OWN PLACE ON THE SCREEN, which is written on it every frame, nor whether a button can be pressed
  const watch = new MutationObserver((ms) => { if (ms.some((m) => !(m.attributeName === 'style' && (m.target === el || m.target.tagName === 'BUTTON')))) dirty = true; });
  watch.observe(el, { subtree: true, childList: true, characterData: true, attributes: true });
  Promise.all(fonts.map(([n, f]) => faceOf(n, f))).then((list) => { head = list.join(''); dirty = true; });

  // the page as it stands this moment, as a document of its own: what's moving is stopped where it has got to
  function page() {
    const [w, h] = size(), copy = el.cloneNode(true), a = [el, ...el.querySelectorAll('*')], b = [copy, ...copy.querySelectorAll('*')];
    copy.style.transform = ''; copy.style.display = ''; copy.style.position = 'absolute'; copy.style.left = PAD + 'px'; copy.style.top = PAD + 'px';
    // ⚠ AN ELEMENT CAN HAVE SEVERAL ANIMATIONS, EACH WITH A DELAY, AND ONE THAT'S OVER IS NO LONGER LISTED. Left in the
    // copy, a finished one starts again, stopped on its first frame: a page that fades in on arrival was photographed blank
    const on = new Map();
    for (const m of el.getAnimations?.({ subtree: true }) || []) {
      const i = m.effect?.pseudoElement ? -1 : a.indexOf(m.effect?.target);
      if (i >= 0 && m.animationName) { if (!on.has(i)) on.set(i, new Map()); on.get(i).set(m.animationName, Math.round((Number(m.effect.getTiming?.().delay) || 0) - (m.currentTime || 0))); }
    }
    a.forEach((x, i) => {
      const names = getComputedStyle(x).animationName;
      if (names && names !== 'none') {
        const list = names.split(',').map((n) => n.trim()), at = on.get(i);
        b[i].style.animationName = list.map((n) => (at?.has(n) ? n : 'none')).join(',');
        b[i].style.animationDelay = list.map((n) => `${at?.get(n) ?? 0}ms`).join(',');
      }
      // a slider is where it's been dragged to, which its attribute doesn't say
      if (x.tagName === 'INPUT') b[i].setAttribute('value', x.value);
    });
    const root = getComputedStyle(document.documentElement);
    const own = vars.map((v) => { const x = root.getPropertyValue(v).trim(); return x ? `${v}:${x}` : ''; }).filter(Boolean).join(';');
    const body = new XMLSerializer().serializeToString(copy);
    const W = w + 2 * PAD, H = h + 2 * PAD;
    return { W, H, svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W * scale}" height="${H * scale}" viewBox="0 0 ${W} ${H}" style="font-size:${root.fontSize}"><style>${esc(head + sheet)}
*,*::before,*::after{animation-play-state:paused!important;transition:none!important}</style><foreignObject width="${W}" height="${H}"><html xmlns="http://www.w3.org/1999/xhtml"${attrsOf(document.documentElement).replace(/ xmlns="[^"]*"/, '')} style="${esc(own)}"><body${attrsOf(document.body)} style="margin:0"><div class="fl-root">${body}</div></body></html></foreignObject></svg>` };
  }
  const moving = () => (el.getAnimations?.({ subtree: true }) || []).some((m) => m.playState === 'running' && Number.isFinite(m.effect?.getComputedTiming?.().endTime));

  // the photograph put on the canvas, and over it any picture the page itself draws (a camera's): a copy of a page has
  // its canvases empty. `last` is kept for a page that has one, so a new picture needs no new photograph
  function put(img, k) {
    const g = canvas.getContext('2d');
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    last = null;
    for (const c of el.getElementsByTagName('canvas')) {
      if (!c.offsetWidth) continue;
      let x = PAD, y = PAD;
      for (let q = c; q && q !== el; q = q.offsetParent) { x += q.offsetLeft + (q === c ? 0 : q.clientLeft); y += q.offsetTop + (q === c ? 0 : q.clientTop); }
      g.drawImage(c, (x + c.clientLeft) * k, (y + c.clientTop) * k, c.clientWidth * k, c.clientHeight * k);
      last = { img, k };
    }
    fresh = true;
  }

  async function take(now) {
    busy = true; dirty = false; at = now; taking++;
    const k = scale;
    try {
      const p = page();
      if (p.svg !== sig) {
        const img = new Image();
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(p.svg);
        await img.decode();
        if (gone) return;
        const W = Math.round(p.W * k), H = Math.round(p.H * k);
        if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
        put(img, k);
        again = { img, k, t0: performance.now(), i: 0 };
        if (!ready) canvas.getContext('2d').getImageData(0, 0, 1, 1);   // throws where the canvas is tainted
        sig = p.svg; dims = size().slice(); ready = true;
      }
    } catch (e) {
      if (!ready) { works = false; console.warn('[room] a hologram can\'t be drawn in the room here, so its page is shown:', e?.message || e); }
    } finally { busy = false; taking--; }
  }

  return {
    canvas,
    get ready() { return ready; },
    // the page's own size when the picture was taken: the quad is grown by the glow kept round it
    get dims() { return dims; },
    get fresh() { const f = fresh; fresh = false; return f; },
    // `sharp`: it's on a wall of the room you're in. It stays sharp once it has been
    tick(now, sharp = true) {
      if (sharp && scale !== SHARP) { scale = SHARP; dirty = true; }
      if (again && !busy && performance.now() - again.t0 >= SETTLE_MS[again.i]) {
        const { img, k } = again;
        if (++again.i >= SETTLE_MS.length) again = null;
        put(img, k);
      }
      if (!works || busy || head === null || gone || taking >= AT_ONCE) return;
      if (comic !== comicOn()) { comic = comicOn(); dirty = true; }
      if ((dirty && (now - at >= ANIM_MS || !ready)) || (now - at >= ANIM_MS && moving())) take(now);
    },
    touch() { dirty = true; },
    // a canvas on the page has a new picture: the page round it is as it was
    repaint() { if (last && !busy) put(last.img, last.k); },
    stop() { gone = true; watch.disconnect(); },
  };
}

// The four corners [top left, top right, bottom right, bottom left] of a page, grown by the glow round its photograph,
// and turned to read from the side `n` points to. `n` is the way it faces; both in the room's frame.
export function holoQuad(q, dims, n) {
  const [w, h] = dims, sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  let ax = sub(q[1], q[0]), dn = sub(q[3], q[0]), o = q[0];
  // across x down points away from whoever reads it
  const c = [ax[1] * dn[2] - ax[2] * dn[1], ax[2] * dn[0] - ax[0] * dn[2], ax[0] * dn[1] - ax[1] * dn[0]];
  if (c[0] * n[0] + c[1] * n[1] + c[2] * n[2] > 0) { o = q[1]; ax = [-ax[0], -ax[1], -ax[2]]; }
  const at = (s, t) => [0, 1, 2].map((i) => o[i] + ax[i] * s + dn[i] * t), px = PAD / w, py = PAD / h;
  return [at(-px, -py), at(1 + px, -py), at(1 + px, 1 + py), at(-px, 1 + py)];
}

// WHAT THE POINTER IS ON, as classes the photograph can show (`still`). `layer` is the pages' own.
export function trackHot(layer) {
  let hot = null, down = null;
  const btn = (e) => e.target?.closest?.('button') || null;
  const set = (b) => { if (b === hot) return; hot?.classList.remove('rl-hot'); hot = b; hot?.classList.add('rl-hot'); };
  const up = () => { const d = down; down = null; if (d) setTimeout(() => d.classList.remove('rl-down'), 110); };
  layer.addEventListener('pointerover', (e) => set(btn(e)));
  layer.addEventListener('pointerout', (e) => { if (!e.relatedTarget || !layer.contains(e.relatedTarget)) set(null); });
  layer.addEventListener('pointerdown', (e) => { down = btn(e); down?.classList.add('rl-down'); });
  globalThis.addEventListener?.('pointerup', up);
  layer.addEventListener('focusin', (e) => btn(e)?.classList.add('rl-focus'));
  layer.addEventListener('focusout', (e) => btn(e)?.classList.remove('rl-focus'));
  return { set, stop() { globalThis.removeEventListener?.('pointerup', up); } };
}
