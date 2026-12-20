// The screenshot for the F1 chat: the whole page as it stands, canvases and HTML
// together, with no permission prompt.
//
// The canvases are copied straight after their renderers draw, since a WebGL canvas
// reads back blank at any other time. Then the page is cloned, each canvas given
// its copy as a background, and the clone drawn by the browser itself through an SVG foreignObject.
// An SVG image can't load anything from outside, so stylesheets, fonts and pictures
// are written into it.
//
// What it can't show: :hover and :focus styles, cross-origin frames and the mouse
// cursor. Pasting a real screenshot into the chat replaces this one.

const CANVAS_WAIT_MS = 300;
const MAX_EDGE = 2560;
const dataUrls = new Map();   // url → Promise of a data URL, kept between shots

const shown = (el) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
};

// ── canvases ─────────────────────────────────────────────────────────────────

const probe = document.createElement('canvas');
probe.width = probe.height = 16;
const probeCtx = probe.getContext('2d', { willReadFrequently: true });

function copyIfDrawn(cv, force) {
  if (!cv.width || !cv.height) return null;
  if (!force) {
    probeCtx.clearRect(0, 0, 16, 16);
    probeCtx.drawImage(cv, 0, 0, 16, 16);
    const d = probeCtx.getImageData(0, 0, 16, 16).data;
    let lit = false;
    for (let i = 0; i < d.length && !lit; i += 4) lit = d[i] + d[i + 1] + d[i + 2] > 0;
    if (!lit) return null;
  }
  const out = document.createElement('canvas');
  out.width = cv.width; out.height = cv.height;
  out.getContext('2d').drawImage(cv, 0, 0);
  return out;
}

// Watches a few frames, and takes each canvas the first time it has a picture in it.
function grabCanvases() {
  const want = new Set([...document.querySelectorAll('canvas')].filter(shown));
  const got = new Map();
  const sweep = (force) => {
    for (const cv of want) {
      let copy = null;
      try { copy = copyIfDrawn(cv, force); } catch { want.delete(cv); continue; }   // tainted, or gone
      if (copy) { got.set(cv, copy); want.delete(cv); }
    }
  };
  return new Promise((resolve) => {
    const before = window.requestAnimationFrame;
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      if (window.requestAnimationFrame === hooked) window.requestAnimationFrame = before;
      sweep(true);
      resolve(got);
    };
    const hooked = (cb) => before.call(window, (t) => {
      try { cb(t); } finally { if (!over) { sweep(false); if (!want.size) end(); } }
    });
    window.requestAnimationFrame = hooked;
    setTimeout(end, want.size ? CANVAS_WAIT_MS : 0);
  });
}

// ── what the clone needs written into it ─────────────────────────────────────

function dataUrl(url) {
  if (url.startsWith('data:')) return Promise.resolve(url);
  if (!dataUrls.has(url)) {
    dataUrls.set(url, fetch(url).then((r) => (r.ok ? r.blob() : null)).then((b) => b && new Promise((res) => {
      const f = new FileReader(); f.onload = () => res(f.result); f.onerror = () => res(null); f.readAsDataURL(b);
    })).catch(() => null));
  }
  return dataUrls.get(url);
}

const URL_RE = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)/g;
async function inlineUrls(css, base) {
  const found = new Map();
  for (const m of css.matchAll(URL_RE)) {
    const raw = m[1] ?? m[2] ?? m[3];
    if (!raw || raw.startsWith('#') || raw.startsWith('data:')) continue;
    try { found.set(raw, dataUrl(new URL(raw, base).href)); } catch { /* not a url */ }
  }
  const ready = new Map();
  for (const [raw, p] of found) ready.set(raw, await p);
  return css.replace(URL_RE, (all, a, b, c) => {
    const raw = a ?? b ?? c;
    return ready.has(raw) ? `url("${ready.get(raw) || 'data:,'}")` : all;
  });
}

// The faces the page has actually loaded: the rest would be megabytes of nothing.
const bare = (f) => f.replace(/["']/g, '').trim().toLowerCase();
function dropUnusedFaces(css, used) {
  return css.replace(/@font-face\s*\{[^}]*\}/g, (block) => {
    const m = /font-family\s*:\s*([^;}]+)/.exec(block);
    return m && used.has(bare(m[1])) ? block : '';
  });
}

async function pageCss(notes) {
  const used = new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => bare(f.family)));
  const parts = [...document.styleSheets, ...(document.adoptedStyleSheets || [])].map(async (sheet) => {
    if (sheet.disabled) return '';
    const base = sheet.href || document.baseURI;
    let css = '';
    try {
      // The text as written, not cssRules: Chrome loses a shorthand that holds a var() when it writes a rule back out.
      if (sheet.href) css = await (await fetch(sheet.href)).text();
      else css = sheet.ownerNode?.textContent || [...sheet.cssRules].map((r) => r.cssText).join('\n');
    } catch { notes.push(`A stylesheet couldn't be read (${sheet.href || 'inline'}).`); return ''; }
    css = css.replace(/\/\*[\s\S]*?\*\//g, '');
    css = await inlineUrls(dropUnusedFaces(css, used), base);
    const media = sheet.media?.mediaText;
    return media ? `@media ${media} {\n${css}\n}` : css;
  });
  // In the picture the root is the <svg>, so :root has to mean the <html> inside it, at the same specificity.
  return (await Promise.all(parts)).join('\n').replace(/:root\b/g, ':where(html):not(._)');
}

// ── the page ─────────────────────────────────────────────────────────────────

const GONE = new Set(['script', 'style', 'link', 'meta', 'noscript', 'title']);
// Rules written for `video` don't match the <img> that stands in for one, so it carries over what places and blends it.
const CARRY = ['position', 'inset', 'margin', 'opacity', 'filter', 'mix-blend-mode', 'transform', 'z-index', 'visibility',
  'border-radius', 'flex', 'grid-area', 'max-width', 'max-height', 'width', 'height', 'display', 'box-sizing'];

async function drawPage(canvases, skip, scale) {
  const notes = [];
  const src = document.documentElement;
  const clone = src.cloneNode(true);
  const live = [...src.querySelectorAll('*')], copy = [...clone.querySelectorAll('*')];
  const at = new Map(live.map((el, i) => [el, copy[i]]));
  const jobs = [], drop = [];
  const set = (el, k, v) => el.style?.setProperty(k, v, 'important');

  // An animation would start over in the picture, so each is held at what it shows now.
  for (const a of document.getAnimations?.() || []) {
    const t = a.effect?.target, to = at.get(t);
    if (!to || a.effect.pseudoElement) continue;
    const now = getComputedStyle(t);
    const props = new Set(a.effect.getKeyframes().flatMap((k) => Object.keys(k)));
    for (const p of props) {
      if (p === 'offset' || p === 'computedOffset' || p === 'easing' || p === 'composite') continue;
      const name = p.startsWith('--') ? p : p.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
      set(to, name, now.getPropertyValue(name));
    }
    set(to, 'animation', 'none');
  }

  live.forEach((el, i) => {
    const to = copy[i], tag = el.localName;
    if (el === skip || GONE.has(tag)) { drop.push(to); return; }
    if (tag === 'canvas') {
      // It stays a <canvas>, because the layout has rules that ask for one (`:has(#area-content canvas)`). With no
      // scripts in an SVG image it's an ordinary empty box there, so its picture goes on as a background.
      const cs = getComputedStyle(el), pic = canvases.get(el);
      to.textContent = '';
      set(to, 'width', cs.width); set(to, 'height', cs.height); set(to, 'box-sizing', cs.boxSizing);
      if (cs.display === 'inline') set(to, 'display', 'inline-block');
      if (pic) {
        set(to, 'background-image', `url("${pic.toDataURL('image/webp', 0.95)}")`);
        set(to, 'background-size', cs.objectFit === 'contain' || cs.objectFit === 'cover' ? cs.objectFit : '100% 100%');
        set(to, 'background-position', 'center'); set(to, 'background-repeat', 'no-repeat'); set(to, 'background-origin', 'content-box');
      }
      return;
    }
    if (tag === 'video') {
      let pic = null;
      if (el.videoWidth && shown(el)) {
        pic = document.createElement('canvas'); pic.width = el.videoWidth; pic.height = el.videoHeight;
        pic.getContext('2d').drawImage(el, 0, 0);
      }
      const img = document.createElement('img');
      for (const a of to.attributes) if (!['width', 'height', 'src'].includes(a.name)) img.setAttribute(a.name, a.value);
      const cs = getComputedStyle(el);
      for (const p of CARRY) set(img, p, cs.getPropertyValue(p));
      set(img, 'object-fit', cs.objectFit);
      try { if (pic) img.setAttribute('src', pic.toDataURL('image/webp', 0.95)); } catch { /* a cross-origin video */ }
      to.replaceWith(img);
      return;
    }
    if (tag === 'iframe') { to.removeAttribute('src'); to.removeAttribute('srcdoc'); return; }
    if (tag === 'img' && (el.currentSrc || el.src)) {
      to.removeAttribute('srcset'); to.removeAttribute('loading');
      if (shown(el)) jobs.push(dataUrl(el.currentSrc || el.src).then((d) => (d ? to.setAttribute('src', d) : to.removeAttribute('src'))));
      else to.removeAttribute('src');
    }
    if (tag === 'image' || tag === 'feImage') {
      const h = el.getAttribute('href') || el.getAttribute('xlink:href');
      if (h && !h.startsWith('#') && !h.startsWith('data:')) jobs.push(dataUrl(new URL(h, document.baseURI).href).then((d) => to.setAttribute('href', d || 'data:,')));
    }
    if (tag === 'input') {
      if (el.type === 'password') to.setAttribute('value', el.value ? '********' : '');
      else if (el.type === 'checkbox' || el.type === 'radio') to.toggleAttribute('checked', el.checked);
      else if (el.type !== 'file') to.setAttribute('value', el.value);
    } else if (tag === 'textarea') to.textContent = el.value;
    else if (tag === 'option') to.toggleAttribute('selected', el.selected);
    const inline = el.getAttribute('style');
    if (inline && inline.includes('url(')) jobs.push(inlineUrls(to.getAttribute('style'), document.baseURI).then((s) => to.setAttribute('style', s)));
    // A clone starts at the top of its scroll; its children are moved up by what had gone by.
    if (el.scrollTop || el.scrollLeft) {
      for (const child of to.children) set(child, 'translate', `${-el.scrollLeft}px ${-el.scrollTop}px`);
    }
  });
  for (const el of drop) el.remove();

  const [css] = await Promise.all([pageCss(notes), ...jobs]);
  const rootSize = getComputedStyle(src).fontSize;
  clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  set(clone, 'display', 'block'); set(clone, 'position', 'relative');
  set(clone, 'width', `${innerWidth}px`); set(clone, 'height', `${innerHeight}px`); set(clone, 'overflow', 'hidden');
  const style = document.createElement('style');
  style.textContent = `${css}\n*,*::before,*::after{transition:none!important;caret-color:transparent!important}`;
  clone.querySelector('head').append(style);

  const xml = new XMLSerializer().serializeToString(clone).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${innerWidth}" height="${innerHeight}" style="font-size:${rootSize}">`
    + `<foreignObject x="0" y="0" width="100%" height="100%">${xml}</foreignObject></svg>`;
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);   // a blob: URL would taint the canvas
  await img.decode();
  const out = blank(scale);
  out.getContext('2d').drawImage(img, 0, 0, out.width, out.height);
  return { canvas: out, notes };
}

function blank(scale) {
  const c = document.createElement('canvas');
  c.width = Math.round(innerWidth * scale); c.height = Math.round(innerHeight * scale);
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  return c;
}

// `skip` is the chat's own element. Resolves to { canvas, notes }.
export async function capturePage(skip) {
  const scale = Math.min(window.devicePixelRatio || 1, MAX_EDGE / Math.max(innerWidth, innerHeight));
  const canvases = await grabCanvases();
  try {
    return await drawPage(canvases, skip, scale);
  } catch (e) {
    console.warn('[claude chat] the page could not be drawn, canvases only:', e);
    const c = blank(scale), g = c.getContext('2d');
    for (const [cv, pic] of canvases) {
      const r = cv.getBoundingClientRect();
      g.drawImage(pic, r.left * scale, r.top * scale, r.width * scale, r.height * scale);
    }
    return { canvas: c, notes: ['The HTML could not be drawn, so this shows the canvases only.'] };
  }
}
