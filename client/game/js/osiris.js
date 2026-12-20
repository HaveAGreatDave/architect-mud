// THE COCKPIT SKIN (Settings → Interface → Cockpit). A Winamp-style skin over the live client:
// the same panels, the same ids, the same code underneath. This file turns it on and off,
// adds the few pieces of hardware the classic client has no element for, and keeps the drawn
// chassis (osiris-frame.js) in step with the layout and the theme. Every rule is in
// ../osiris.css under :root[data-skin="osiris"]. docs/reference/osiris.md.
//
// Every control it draws does something real:
//   PACK    your inventory
//   3D      the room button on the d-pad: the world in 3-D where you stand, and shut again
//   TABLET  opens and shuts the tablet
//   MUTE    all game sound off and on again (the audio setting's on switch)
//   CLASSIC behind a flip-up cover: back to the classic client. Two presses, on purpose.
//
// Nothing moves on its own except the power-on, once, when the skin comes up, and the monitors
// closing and reopening when a 3-D view takes the pane. Motion off skips both.

import { loadCss } from '/shared/dom.js';
import { loadSettings, saveSettings, applySettings, prefersReducedMotion } from '/shared/settings.js';
import { sendCmd } from './net.js';
import { playUi } from './ui-sound.js';
import { measure, themeColours, frameSvg } from './osiris-frame.js';
import { bindBigScreenButton, exitBigScreen, BIGSCREEN_GLYPH } from './panels/bigscreen.js';

const root = document.documentElement;
const $ = (s) => document.querySelector(s);
const SCREENS = '#header .logo, #handle-display, #credits-display, #header-weapon, .sidebar-section, #output, #area-pane, #input-area';
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* this session only */ } };

let wanted = 'classic';   // what the setting says
let on = false;           // whether the skin is up (a phone never puts it up)
let cssReady = null;
let els = {};
let undo = [];
let frameUrl = null, frameTimer = 0, frameGen = 0;

export function setSkin(mode) {
  wanted = mode === 'osiris' ? 'osiris' : 'classic';
  reconcile();
}

// The compact flag (a phone, a touch tablet) keeps the classic layout: the skin is desktop only.
function reconcile() {
  const want = wanted === 'osiris' && root.getAttribute('data-density') !== 'compact';
  if (want && !on) enable();
  else if (!want && on) disable();
}
new MutationObserver(reconcile).observe(root, { attributes: true, attributeFilter: ['data-density'] });

async function enable() {
  on = true;
  cssReady ||= loadCss(new URL('../osiris.css', import.meta.url)).then((text) => {
    const st = document.createElement('style');
    st.id = 'osx-css';
    st.textContent = text;
    document.head.appendChild(st);
  });
  await cssReady;
  if (!on) return;
  const boot = !prefersReducedMotion() && root.getAttribute('data-motion') !== 'off' && document.visibilityState === 'visible';
  if (boot) root.classList.add('osx-boot');
  root.setAttribute('data-skin', 'osiris');
  root.setAttribute('data-osx-scan', lsGet('osx_scan') === 'off' ? 'off' : 'on');
  setLight();
  setTone();
  build();
  watch();
  detectView(true);
  queueFrame(0);
  if (boot) powerOn();
}

function disable() {
  on = false;
  for (const fn of undo.splice(0)) { try { fn(); } catch { /* already gone */ } }
  for (const el of Object.values(els)) el?.remove?.();
  els = {};
  if (frameUrl) { URL.revokeObjectURL(frameUrl); frameUrl = null; }
  for (const a of ['data-skin', 'data-osx-scan', 'data-osx-light', 'data-osx-tone', 'data-osx-view', 'data-osx-optic']) root.removeAttribute(a);
  root.classList.remove('osx-boot', 'osx-swap');
  for (const el of document.querySelectorAll(SCREENS)) el.style.removeProperty('--osx-d');
}

// ── The hardware the classic client has no element for ─────────────────────────────────────
function build() {
  const body = document.body;
  els.frame = Object.assign(document.createElement('div'), { id: 'osx-frame' });
  els.light = Object.assign(document.createElement('div'), { id: 'osx-light' });
  for (const el of [els.frame, els.light]) { el.setAttribute('aria-hidden', 'true'); body.prepend(el); }

  // Full screen: big screen (no header, no sidebar) and the browser's own fullscreen. Esc leaves.
  const fb = $('#feedback-btn');
  if (fb) {
    els.big = Object.assign(document.createElement('button'), { id: 'osx-big-btn', type: 'button', textContent: BIGSCREEN_GLYPH, title: 'Full screen (Esc leaves)' });
    els.big.setAttribute('aria-label', 'Full screen');
    fb.before(els.big);
    bindBigScreenButton(els.big, { seat: false });
  }

  // In full screen, a corner button takes the chassis away: the view runs edge to edge.
  const bare = lsGet('osx_bare') === 'on';
  if (bare) root.setAttribute('data-osx-bare', '');
  els.bare = Object.assign(document.createElement('button'), { id: 'osx-bare-btn', type: 'button' });
  const paintBare = () => {
    const isBare = root.hasAttribute('data-osx-bare');
    els.bare.textContent = isBare ? 'FRAME' : 'NO FRAME';
    els.bare.title = isBare ? 'Show the cockpit frame' : 'Hide the cockpit frame';
    els.bare.setAttribute('aria-pressed', String(isBare));
  };
  els.bare.addEventListener('click', () => {
    const next = !root.hasAttribute('data-osx-bare');
    root.toggleAttribute('data-osx-bare', next);
    lsSet('osx_bare', next ? 'on' : 'off');
    paintBare();
    queueFrame(0);
  });
  paintBare();
  body.appendChild(els.bare);
  undo.push(() => root.removeAttribute('data-osx-bare'));

  // The seam between the log and the room monitor.
  const oc = $('#output-container');
  if (oc) {
    els.seam = Object.assign(document.createElement('div'), { id: 'osx-seam', title: 'Drag to share the column between the log and the room. Double-click to reset.' });
    els.seam.setAttribute('aria-hidden', 'true');
    oc.insertBefore(els.seam, $('#area-pane'));
    const saved = parseInt(lsGet('osx_log_h'), 10);
    if (saved > 0) oc.style.setProperty('--osx-log-h', saved + 'px');
    wireSeam(oc, els.seam);
    undo.push(() => oc.style.removeProperty('--osx-log-h'));
  }

  // The rocker bank and the guarded switch, on the deck beside the command line.
  const deck = $('#bottom-input-wrap');
  if (deck) {
    els.aux = document.createElement('div');
    els.aux.id = 'osx-aux';
    els.aux.innerHTML = ['pack:PACK:Your inventory', 'room:3D:The 3-D view where you stand', 'tablet:TABLET:The tablet', 'mute:MUTE:All sound off', 'full:FULL:Full screen (Esc leaves)']
      .map((d) => { const [k, t, l] = d.split(':'); return `<button type="button" class="osx-sw" data-osx-sw="${k}" aria-pressed="false" aria-label="${l}" title="${l}"><span class="osx-hs"><span class="osx-pd"><span class="osx-win"></span><span class="osx-lg i">I</span><span class="osx-lg o">O</span></span></span><span class="osx-np"><i></i>${t}</span></button>`; })
      .join('')
      + `<button type="button" class="osx-guard" aria-label="Back to the classic interface (press twice: the first lifts the cover)" title="Back to the classic interface. The first press lifts the cover."><span class="osx-gb"></span><span class="osx-cov"></span><span class="osx-np">CLASSIC</span></button>`;
    deck.appendChild(els.aux);
    wireAux(els.aux);
  }

  // A temperature gauge under the environment readout, fed from the readout itself.
  const env = $('#env-hud-sidebar');
  if (env) {
    els.gauge = document.createElement('div');
    els.gauge.id = 'osx-gauge';
    els.gauge.setAttribute('aria-hidden', 'true');
    env.appendChild(els.gauge);
    const temp = $('#env-temp');
    const paint = () => paintGauge(els.gauge, temp?.textContent || '', $('#env-body-feel')?.textContent || '');
    paint();
    if (temp) { const mo = new MutationObserver(paint); mo.observe(temp, { childList: true, characterData: true, subtree: true }); undo.push(() => mo.disconnect()); }
  }

  // Corner marks over a walking view.
  const pane = $('#area-pane');
  if (pane) {
    els.optic = document.createElement('div');
    els.optic.id = 'osx-optic';
    els.optic.setAttribute('aria-hidden', 'true');
    els.optic.innerHTML = `<svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none"><g fill="none" stroke="currentColor" stroke-width=".35" vector-effect="non-scaling-stroke" opacity=".8"><path d="M2 8V2h6M98 8V2h-6M2 92v6h6M98 92v6h-6" vector-effect="non-scaling-stroke"/></g></svg>`;
    pane.appendChild(els.optic);
  }
}

function paintGauge(el, tempText, feel) {
  const m = tempText.match(/-?\d+(?:\.\d+)?/);
  if (!m) { el.innerHTML = ''; return; }
  let c = parseFloat(m[0]);
  if (/F/.test(tempText)) c = (c - 32) * 5 / 9;
  const t = Math.max(0, Math.min(1, (c + 20) / 65));        // -20 °C to 45 °C across the dial
  const a = Math.PI * (1 - t), nx = 30 + Math.cos(a) * 19, ny = 30 - Math.sin(a) * 19;
  let ticks = '';
  for (let i = 0; i <= 10; i++) { const b = Math.PI * (1 - i / 10), r2 = i % 5 ? 21 : 19; ticks += `<line x1="${(30 + Math.cos(b) * 24).toFixed(1)}" y1="${(30 - Math.sin(b) * 24).toFixed(1)}" x2="${(30 + Math.cos(b) * r2).toFixed(1)}" y2="${(30 - Math.sin(b) * r2).toFixed(1)}"/>`; }
  el.innerHTML = `<svg width="60" height="34" viewBox="0 0 60 34"><path d="M6 30A24 24 0 0 1 54 30" fill="none" stroke="var(--border)" stroke-width="1"/><path d="M6 30A24 24 0 0 1 30 6" fill="none" stroke="var(--cyan)" stroke-width="2"/><path d="M30 6A24 24 0 0 1 47 13" fill="none" stroke="var(--orange)" stroke-width="2"/><g stroke="var(--text-dim)" stroke-width="1">${ticks}</g><line x1="30" y1="30" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="var(--text-bright)" stroke-width="1.6"/><circle cx="30" cy="30" r="2.6" fill="var(--bg3)" stroke="var(--text-dim)"/></svg><span>${tempText.trim()}${feel ? ` · ${feel.trim()}` : ''}</span>`;
}

// ── Controls ───────────────────────────────────────────────────────────────────────────────
function wireAux(aux) {
  const sw = (k) => aux.querySelector(`[data-osx-sw="${k}"]`);
  const roomBtn = () => $('#loc-dpad .dpad-room-btn') || $('.dpad-room-btn');
  const tablet = () => document.getElementById('tablet-os-overlay');
  const packBtn = () => [...document.querySelectorAll('.foot-dock .fd-pack')].find((x) => x.offsetParent && !x.closest('[hidden]')) || null;

  aux.addEventListener('click', (e) => {
    const b = e.target.closest('[data-osx-sw]');
    if (b) {
      const k = b.dataset.osxSw;
      if (k === 'pack') {
        // over a walking view the Pack is its dock's button (foot-dock.js), which opens and shuts it; elsewhere the verb
        const pb = packBtn();
        if (pb) pb.click(); else sendCmd('inventory');
      } else if (k === 'room') {
        const rb = roomBtn();
        if (rb && !rb.disabled) rb.click();
      } else if (k === 'tablet') {
        if (tablet()) tablet().querySelector('.mg-close')?.click(); else sendCmd('tablet');
      } else if (k === 'full') {
        els.big?.click();
      } else if (k === 'mute') {
        const s = loadSettings();
        const on = s.audio?.enabled === false;
        s.audio = { ...(s.audio || {}), enabled: on };
        if (on && !(s.audio.masterVolume > 0.05)) s.audio.masterVolume = 0.4;   // unmuting to silence looks broken
        saveSettings(s);
        applySettings(s);
      }
      setTimeout(sync, 0);
      return;
    }
    const g = e.target.closest('.osx-guard');
    if (!g) return;
    if (!g.classList.contains('open')) {
      g.classList.add('open');
      clearTimeout(g._shut);
      g._shut = setTimeout(() => g.classList.remove('open'), 4000);   // a lifted cover drops back
      return;
    }
    clearTimeout(g._shut);
    g.classList.add('press');
    setTimeout(() => {
      const s = loadSettings();
      s.skin = 'classic';
      saveSettings(s);
      applySettings(s);
    }, 140);
  });

  // The rockers show how things really stand, not what was last pressed.
  const sync = () => {
    if (!on) return;
    const rb = roomBtn();
    const set = (k, v, dis) => { const b = sw(k); if (!b) return; b.setAttribute('aria-pressed', v ? 'true' : 'false'); b.toggleAttribute('aria-disabled', !!dis); };
    set('room', rb?.dataset.room === 'open' || root.getAttribute('data-osx-optic') === 'on', !rb || rb.disabled);
    set('tablet', !!tablet());
    set('pack', packBtn()?.getAttribute('aria-expanded') === 'true');
    set('mute', loadSettings().audio?.enabled === false);
    set('full', els.big?.getAttribute('aria-pressed') === 'true', !els.big);
  };
  aux._sync = sync;
  const rb = roomBtn();
  if (els.big) { const mo = new MutationObserver(sync); mo.observe(els.big, { attributes: true, attributeFilter: ['aria-pressed'] }); undo.push(() => mo.disconnect()); }
  if (rb) { const mo = new MutationObserver(sync); mo.observe(rb, { attributes: true, attributeFilter: ['data-room', 'disabled', 'aria-pressed'] }); undo.push(() => mo.disconnect()); }
  // The tablet mounts on <body>; its Settings app is a screen inside it.
  let inner = null;
  const watchTablet = () => {
    inner?.disconnect(); inner = null;
    const t = tablet();
    if (t) { inner = new MutationObserver(sync); inner.observe(t, { childList: true, subtree: true }); }
    sync();
  };
  const mo = new MutationObserver(watchTablet);
  mo.observe(document.body, { childList: true });
  // the Pack opens and shuts from its own keys too (I, P): its dock button says which (foot-dock.js setPack)
  const po = new MutationObserver((rs) => { if (rs.some((r) => r.target.classList?.contains('fd-pack'))) sync(); });
  po.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['aria-expanded'] });
  undo.push(() => { mo.disconnect(); inner?.disconnect(); po.disconnect(); });
  watchTablet();
}

function wireSeam(oc, seam) {
  let y0 = 0, h0 = 0;
  const move = (e) => {
    const max = oc.getBoundingClientRect().height - 220;
    const h = Math.max(80, Math.min(max, h0 - (e.clientY - y0)));
    oc.style.setProperty('--osx-log-h', Math.round(h) + 'px');
  };
  const up = () => {
    seam.classList.remove('dragging');
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    const v = parseInt(oc.style.getPropertyValue('--osx-log-h'), 10);
    if (v > 0) lsSet('osx_log_h', String(v));
    queueFrame(0);
  };
  seam.addEventListener('pointerdown', (e) => {
    const out = $('#output');
    if (!out) return;
    e.preventDefault();
    y0 = e.clientY; h0 = out.getBoundingClientRect().height;
    seam.classList.add('dragging');
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  });
  seam.addEventListener('dblclick', () => { oc.style.removeProperty('--osx-log-h'); try { localStorage.removeItem('osx_log_h'); } catch { /* */ } queueFrame(0); });
}

// ── Keeping the skin in step ───────────────────────────────────────────────────────────────
function watch() {
  // Layout: any monitor changing size moves the chassis.
  const ro = new ResizeObserver(() => queueFrame());
  const track = () => {
    ro.disconnect();
    for (const s of ['#header', '#sidebar', '#output-container', '#output', '#area-pane', '#bottom-input-wrap', '#input-area']) { const el = $(s); if (el) ro.observe(el); }
    for (const sec of document.querySelectorAll('#sidebar > .sidebar-section')) ro.observe(sec);
  };
  track();
  // Panels hidden, shown, reordered or added in the sidebar.
  const sb = $('#sidebar');
  const sbo = new MutationObserver(() => { track(); queueFrame(); });
  if (sb) sbo.observe(sb, { childList: true, attributes: true, subtree: true, attributeFilter: ['style', 'class', 'hidden'] });
  // The theme, the sidebar side, a seat folding panels away, an app claiming the pane.
  const ao = new MutationObserver(() => { setTone(); setLight(); detectView(); queueFrame(); });
  ao.observe(root, { attributes: true, attributeFilter: ['data-theme', 'style', 'data-sidebar', 'data-pane-claimed', 'data-motion'] });
  const bo = new MutationObserver(() => { detectView(); queueFrame(); });
  bo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  // What is in the room pane decides the monitor's shape.
  const content = $('#area-content');
  const co = new MutationObserver(() => detectView());
  if (content) co.observe(content, { childList: true, subtree: true });
  const oc = $('#output-container');
  const oco = new MutationObserver(() => { detectView(); queueFrame(); });
  if (oc) oco.observe(oc, { attributes: true, attributeFilter: ['class'] });
  const onResize = () => queueFrame();
  addEventListener('resize', onResize);
  // The light the mouse carries. Nothing is written while the pointer is locked (mouse-look).
  let pend = 0, lx = 0, ly = 0;
  const onMove = (e) => {
    if (document.pointerLockElement || root.getAttribute('data-osx-light') === 'off') return;
    lx = e.clientX; ly = e.clientY;
    if (pend) return;
    pend = requestAnimationFrame(() => {
      pend = 0;
      root.style.setProperty('--osx-lx', lx + 'px');
      root.style.setProperty('--osx-ly', ly + 'px');
      root.style.setProperty('--osx-mx', (lx / innerWidth * 2 - 1).toFixed(3));
      root.style.setProperty('--osx-my', (ly / innerHeight * 2 - 1).toFixed(3));
    });
  };
  addEventListener('pointermove', onMove, { passive: true });
  undo.push(() => {
    ro.disconnect(); sbo.disconnect(); ao.disconnect(); bo.disconnect(); co.disconnect(); oco.disconnect();
    removeEventListener('resize', onResize);
    removeEventListener('pointermove', onMove);
    clearTimeout(frameTimer);
    for (const p of ['--osx-lx', '--osx-ly', '--osx-mx', '--osx-my']) root.style.removeProperty(p);
  });
}

function setTone() {
  const m = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g);
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  const probe = document.createElement('span');
  probe.style.cssText = `display:none;color:${bg || '#000'}`;
  document.body.appendChild(probe);
  const c = (getComputedStyle(probe).color.match(/[\d.]+/g) || m || [0, 0, 0]).map(Number);
  probe.remove();
  const lum = (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  const tone = lum > 0.5 ? 'light' : 'dark';
  if (root.getAttribute('data-osx-tone') !== tone) root.setAttribute('data-osx-tone', tone);
}

function setLight() {
  const v = prefersReducedMotion() || root.getAttribute('data-motion') === 'off' ? 'off' : 'on';
  if (root.getAttribute('data-osx-light') !== v) root.setAttribute('data-osx-light', v);
}

// Wide when something has taken the room pane: an app that claimed it, or a 3-D view in it.
function detectView(first = false) {
  if (!on) return;
  const content = $('#area-content');
  const optic = !!content?.querySelector('.fl-root');
  const wide = root.hasAttribute('data-pane-claimed') || optic || !!content?.querySelector('canvas');
  const opticV = optic ? 'on' : 'off';
  if (root.getAttribute('data-osx-optic') !== opticV) root.setAttribute('data-osx-optic', opticV);
  const now = root.getAttribute('data-osx-view') === 'wide';
  if (wide === now && !first) { els.aux?._sync?.(); return; }
  const apply = () => {
    if (wide) root.setAttribute('data-osx-view', 'wide'); else root.removeAttribute('data-osx-view');
    // With the 3-D view shut there's nothing to fill the screen with: leave full screen and grey
    // the button out until a view comes back.
    if (els.big) { els.big.disabled = !wide; els.big.title = wide ? 'Full screen (Esc leaves)' : 'Full screen (open the 3-D view first)'; }
    if (!wide) exitBigScreen();
    els.aux?._sync?.();
    queueFrame(0);
  };
  if (first || prefersReducedMotion() || root.getAttribute('data-motion') === 'off') { apply(); return; }
  root.classList.add('osx-swap');
  setTimeout(() => {
    apply();
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('osx-swap')));
  }, 150);
}

// The chassis is rebuilt once a layout change has settled, and swapped in only once the new
// image has decoded, so it never flashes empty.
function queueFrame(delay = 90) {
  if (!on) return;
  clearTimeout(frameTimer);
  frameTimer = setTimeout(drawFrame, delay);
}
async function drawFrame() {
  if (!on || !els.frame) return;
  const gen = ++frameGen;
  const svg = frameSvg(measure(), themeColours());
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch { /* a decode error still paints, or paints nothing */ }
  if (gen !== frameGen || !on) { URL.revokeObjectURL(url); return; }
  els.frame.style.backgroundImage = `url("${url}")`;
  if (frameUrl) URL.revokeObjectURL(frameUrl);
  frameUrl = url;
}

// The monitors open from a line, the sidebar first, then the workspace, then the deck.
function powerOn() {
  let i = 0;
  for (const el of document.querySelectorAll(SCREENS)) el.style.setProperty('--osx-d', (0.05 + i++ * 0.06).toFixed(2) + 's');
  setTimeout(() => {
    playUi('ui-open', 0.6);
    root.classList.remove('osx-boot');
    setTimeout(() => { for (const el of document.querySelectorAll(SCREENS)) el.style.removeProperty('--osx-d'); }, 2500);
  }, 250);
}
