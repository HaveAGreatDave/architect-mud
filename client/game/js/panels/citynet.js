// THE CITY NET'S SCREEN (plugins/citynet, docs/proposals/city-net.md). Using a computer opens its
// screen over the room pane: the Claude window it was left on, an alt-tab to the desktop, and the
// Terminal icon there, which boots the 8-bit shell. The panel decides nothing. Every line typed is
// sent as the verb 'net <line>', and the server's 'net_screen' says what's on the screen.
import { loadCss } from '../../../shared/dom.js';
import { sendCmdQuiet } from '../net.js';
import { paintDesktop } from './gl/room-screens.js';
import { wardenShot, stopShot } from './warden-shot.js';

const CSS = await loadCss(new URL('./citynet.css', import.meta.url));

let root = null;        // the overlay
let mode = null;        // 'desktop' | 'lock' (the boot password) | 'shell' | 'node'
let input = 'text';     // 'text' (a typed line) | 'password' | 'key' (a board's one-key menus)
let buf = '';           // what's typed on the prompt line
let lines = [];
let busy = false;       // an alt-tab or a handshake is playing; keys wait
let cam = null;         // a WARDEN feed on the screen: the board's 'cam' (plugins/citynet/cameras.js), painted by warden-shot.js
let camTimer = 0;       // over the pane (no room in GLASS), the picture's own repaint
// the feed's picture now, once the board's text has come down as far as its rows
function camPic() {
  if (!cam || mode !== 'node' || lines.length <= cam.row) return null;
  const canvas = wardenShot(cam);
  return canvas ? { canvas, row: cam.row, rows: cam.rows } : null;
}
function setCam(c) {
  cam = c || null;
  if (!cam) { stopShot(); clearInterval(camTimer); camTimer = 0; return; }
  if (!camTimer) camTimer = setInterval(paneCam, 250);
}
// over the pane: the picture on a canvas laid over the <pre>, at its rows
function paneCam() {
  if (!root || world || cart) return;
  const pre = root.querySelector('.cn-text'), pic = camPic();
  let cv = root.querySelector('canvas.cn-cam');
  if (!pre || !pic) { cv?.remove(); return; }
  if (!cv) { cv = document.createElement('canvas'); cv.className = 'cn-cam'; cv.width = 320; cv.height = 200; pre.parentElement.appendChild(cv); }
  const lh = parseFloat(getComputedStyle(pre).lineHeight) || 16, pr = pre.getBoundingClientRect(), gr = pre.parentElement.getBoundingClientRect();
  const h = pic.rows * lh, w = Math.min(pr.width, h * 1.6), top = pic.row - Math.max(0, lines.length - 25);
  Object.assign(cv.style, { left: (pr.left - gr.left + (pr.width - w) / 2) + 'px', top: (pr.top - gr.top + top * lh) + 'px', width: w + 'px', height: h + 'px' });
  cv.getContext('2d').drawImage(pic.canvas, 0, 0);
}
let follow = null;

function ensureStyles() {
  if (document.getElementById('citynet-styles')) return;
  const s = document.createElement('style');
  s.id = 'citynet-styles';
  s.textContent = CSS;
  document.head.appendChild(s);
}

// Sit exactly over the room pane, wherever the layout has put it.
function place() {
  const pane = document.getElementById('area-pane');
  if (!root || !pane) return;
  const r = pane.getBoundingClientRect();
  Object.assign(root.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
}

// ── On the monitor in the room ──────────────────────────────────────────────
// With the room walked in GLASS the screen is drawn on the computer's own monitor (citynet-glass.js), not over
// the pane, so the mouse still looks round the room while the keys go to the machine.
let world = null;       // { page, timer, state } while the screen is on the monitor
let glassMod = null, screensMod = null, flMod = null;
async function worldMode() {
  try {
    const fl = flMod = await import('./freelook-view.js');
    if (!fl.isFreelookActive?.()) return false;
    [glassMod, screensMod] = await Promise.all([import('./citynet-glass.js'), import('./gl/room-screens.js')]);
    return true;
  } catch { return false; }
}
const HINT = 'F2 FULL SCREEN   ESC POWER OFF   HOLD Q/E TO LOOK ROUND';
function worldPaint() {
  if (!world || !glassMod) return;
  const now = performance.now();
  const state = { ...world.state, pic: camPic(), power: now - world.on, hint: world.full ? 'F2 BACK TO THE ROOM   ESC POWER OFF' : HINT };
  // full screen: painted at the display's own resolution (device pixels), letterboxed; the monitor keeps its last frame
  if (world.full && root) {
    let v = root.querySelector('canvas.cn-full');
    if (!v) { root.innerHTML = ''; v = document.createElement('canvas'); v.className = 'cn-full'; root.appendChild(v); }
    const dpr = window.devicePixelRatio || 1, W = Math.round(window.innerWidth * dpr), H = Math.round(window.innerHeight * dpr);
    if (v.width !== W || v.height !== H) { v.width = W; v.height = H; }
    const k = Math.max(1, Math.floor(Math.min(W / 1260, H / 540) * 4) / 4);
    const c = glassMod.paintScreen(state, now, k), g = v.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
    g.drawImage(c, Math.round((W - c.width) / 2), Math.round((H - c.height) / 2));
    return;
  }
  screensMod.setLiveScreen(world.page, glassMod.paintScreen(state, now));
}
// Whether the console opens full screen: F2 at a computer flips it, and it's remembered on this device
const FULL_KEY = 'citynetFull';
const fullPref = () => { try { return localStorage.getItem(FULL_KEY) === '1'; } catch { return false; } };
// F2: the console over your whole screen, or back on the monitor in the room
function toggleFull() {
  if (!world || !root) return;
  world.full = !world.full;
  try { localStorage.setItem(FULL_KEY, world.full ? '1' : '0'); } catch { /* this session only */ }
  if (world.full) root.dataset.full = '1'; else { delete root.dataset.full; root.innerHTML = ''; }
}
function setWorld(state) { if (world) world.state = state; }
function leaveWorld() {
  flMod?.freelookTerminal?.(null); endSpin();
  window.removeEventListener('keyup', onKeyUp, true);
  clearInterval(world.timer); screensMod?.setLiveScreen(world.page, null);
  const was = world.state; world = null;
  delete root.dataset.world;
  window.dispatchEvent(new Event('pane:claimed'));
  if (was.mode === 'desktop') drawDesktop(lastIcons);
  else if (!cart) drawCrt();
}

async function mount(page, furn) {
  ensureStyles();
  if (root) return;
  const inWorld = await worldMode();
  if (root) return;
  root = document.createElement('div');
  root.id = 'citynet';
  if (inWorld) {
    root.dataset.world = '1';
    world = { page: page || 'desktop', state: { mode: 'shell', lines: [] }, on: performance.now(), full: false, timer: setInterval(worldPaint, 33) };
    // a monitor GLASS isn't drawing (no picture on it, a room it can't take, textures off) would leave the machine
    // invisible: give it a moment, then put the screen back over the pane
    setTimeout(() => { if (world && root && !world.full && !screensMod.liveScreenDrawn(world.page)) leaveWorld(); }, 1500);
    // the camera sits down in front of the screen (freelook-view.js freelookTerminal)
    flMod.freelookTerminal?.(furn);
    if (fullPref()) { world.full = true; root.dataset.full = '1'; }
    window.addEventListener('keyup', onKeyUp, true);
  }
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Computer screen');
  document.body.appendChild(root);
  place();
  follow = new ResizeObserver(place);
  follow.observe(document.getElementById('area-pane') || document.body);
  window.addEventListener('resize', place);
  window.addEventListener('keydown', onKey, true);
  if (!world) window.dispatchEvent(new Event('pane:claimed'));
}

export function closeNet() {
  if (!root) return;
  window.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', place);
  clearInterval(streamTimer); streaming = false;
  setCam(null);
  call?.stop(); call = null;
  cart?.stop(); cart = null;
  follow?.disconnect(); follow = null;
  root.remove(); root = null; mode = null; buf = ''; busy = false;
  if (world) { flMod?.freelookTerminal?.(null); endSpin(); window.removeEventListener('keyup', onKeyUp, true); clearInterval(world.timer); screensMod?.setLiveScreen(world.page, null); world = null; return; }
  window.dispatchEvent(new Event('pane:released'));
}

export const isNetOpen = () => !!root;

const send = (line) => sendCmdQuiet('net ' + line);
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ── The desktop ──────────────────────────────────────────────────────────────
const GLYPH = { claude: '✳', terminal: '▶_', feeds: '◉', bin: '🗑' };

function clock() {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

function drawDesktop(icons) {
  setWorld({ mode: 'desktop', icons });
  if (world) return;
  root.className = 'cn-desk';
  root.innerHTML = `
    <div class="cn-icons">${icons.map(i => `
      <button class="cn-icon" data-icon="${esc(i.id)}" title="${esc(i.label)}">
        <span class="cn-glyph cn-g-${esc(i.id)}">${GLYPH[i.id] || '□'}</span>
        <span class="cn-label">${esc(i.label)}</span>
      </button>`).join('')}
    </div>
    <div class="cn-taskbar"><button class="cn-off" title="Leave the computer">Shut down</button><span class="cn-clock">${clock()}</span></div>`;
  root.querySelectorAll('.cn-icon').forEach(b => {
    b.addEventListener('dblclick', () => openIcon(b.dataset.icon));
    b.addEventListener('keydown', e => { if (e.key === 'Enter') { e.stopPropagation(); openIcon(b.dataset.icon); } });
    b.addEventListener('click', () => { root.querySelectorAll('.cn-icon').forEach(x => x.classList.toggle('sel', x === b)); });
  });
  root.querySelector('.cn-off').addEventListener('click', () => send('off'));
  root.querySelector('[data-icon="terminal"]')?.focus();
}

function openIcon(id) {
  if (id === 'terminal') return send('open terminal');
  // the other icons are dressing for now: Claude goes back to the window it was on
  if (id === 'claude') return altTab(true);
}

// The Claude window, then alt-tab: the switcher with its two cards, then the desktop.
async function altTab(back = false) {
  if (world) return drawDesktop(lastIcons);
  busy = true;
  const shot = paintDesktop(document, 'claude');
  shot.className = 'cn-claude';
  root.className = 'cn-desk';
  root.innerHTML = '';
  root.appendChild(shot);
  await wait(back ? 1400 : 900);
  if (!root) return;
  const sw = document.createElement('div');
  sw.className = 'cn-switch';
  sw.innerHTML = `<div class="cn-card"><div class="cn-thumb cn-thumb-claude"></div><span>Claude</span></div>
    <div class="cn-card on"><div class="cn-thumb cn-thumb-desk"></div><span>Desktop</span></div>`;
  root.appendChild(sw);
  await wait(650);
  if (!root) return;
  busy = false;
  drawDesktop(lastIcons);
}

// ── The CRT ──────────────────────────────────────────────────────────────────
function drawCrt(done = true) {
  if (!root) return;
  root.className = 'cn-crt';
  const shown = (input === 'password' ? '*'.repeat(buf.length) : buf).slice(-39);   // a long line scrolls under the cursor
  const raw = input === 'key' ? '' : shown.toUpperCase();
  const prompt = esc(raw);
  const on = done && !streaming;
  setWorld({ mode: 'shell', title: mode === 'node' ? 'TERMINAL · ON LINE ' + baud : 'TERMINAL', lines: [...lines, on ? raw : ''], cursor: [Math.min(39, on ? raw.length : 0), Math.min(24, lines.length)] });
  if (world) return;
  root.innerHTML = `<div class="cn-glass"><pre class="cn-text">${lines.map(esc).join('\n')}
${done && !streaming ? prompt : ''}<span class="cn-cursor">█</span></pre></div>`;
  if (cam) paneCam();
}

// ── The modem ────────────────────────────────────────────────────────────────
// The call is built from the real signals (client/shared/modem-sound.js) and played through SIREN's
// sfx bus. The screen keeps the modem's own words: the ATDT line, RINGING when it rings, and CONNECT
// when the speaker goes quiet, at the moment the sound says so. Nothing is hurried: a 2400 baud call
// takes about sixteen seconds from the relay to CONNECT, as it did.
let modem = null;       // the module, once fetched
let call = null;        // the call playing, to stop it if the screen closes
const loadModem = () => (modem ??= import('../../../shared/modem-sound.js'));

async function dialOut(msg) {
  const m = await loadModem();
  const link = msg.link || {};
  const built = m.buildCall({ number: link.number || '', baud: link.baud || 2400, busy: !!link.busy });
  // the shell's lines up to the ATDT line stay on screen while the call goes through
  const upto = (msg.lines || []).findIndex(l => /^ATDT/.test(l));
  const before = upto >= 0 ? msg.lines.slice(0, upto + 1) : [...lines, 'ATDT' + (link.number || '')];
  lines = before; input = 'key'; drawCrt();
  call?.stop(); call = m.playCall(built);
  const start = performance.now();
  for (const ev of built.events) {
    const due = ev.t * 1000 - (performance.now() - start);
    if (due > 0) await wait(due);
    if (!root) return false;
    if (!/^CONNECT|^BUSY/.test(ev.say)) { lines = [...lines, ev.say]; drawCrt(); }
  }
  const left = built.duration * 1000 - (performance.now() - start);
  if (left > 0) await wait(left);
  call = null;
  return !!root;
}

// Text arriving down the line: eight data bits, a start and a stop, so a tenth of the baud in
// characters a second. Lines the last screen already had stay put; the rest come in at line speed.
let streamTimer = null;
function stream(next, baud) {
  clearInterval(streamTimer);
  let keep = 0;
  while (keep < next.length && keep < lines.length && next[keep] === lines[keep]) keep++;
  const head = next.slice(0, keep), tail = next.slice(keep).join('\n');
  const cps = Math.max(30, baud / 10);
  if (!tail || cps >= 2000) { lines = next; drawCrt(); return; }
  let shown = 0, last = performance.now();
  streaming = true;
  const tick = () => {
    const now = performance.now();
    shown = Math.min(tail.length, shown + (now - last) / 1000 * cps); last = now;
    lines = [...head, ...tail.slice(0, Math.floor(shown)).split('\n')];
    drawCrt(!streaming || shown >= tail.length);
    if (shown >= tail.length) { clearInterval(streamTimer); streaming = false; drawCrt(); }
  };
  streamTimer = setInterval(tick, 33);
  tick();
}
let streaming = false;

// ── Messages ─────────────────────────────────────────────────────────────────
let lastIcons = [];
let baud = 2400;        // the line's speed while connected

export async function openNet(msg) {
  if (msg.closed || msg.mode === 'closed') return closeNet();
  const fresh = !root;
  await mount(msg.page, msg.furn);
  if (!root) return;
  if (msg.mode === 'desktop') {
    lastIcons = msg.icons || [];
    mode = 'desktop';
    if (fresh || msg.boot) return altTab();
    return drawDesktop(lastIcons);
  }
  const was = mode;
  if (msg.dial) {
    busy = true;
    mode = 'shell';
    const ok = await dialOut(msg);
    busy = false;
    if (!ok) return;
    if (msg.mode === 'node') { lines = [...lines, `CONNECT ${msg.link?.baud || ''}`.trim()]; drawCrt(); await wait(900); if (!root) return; lines = []; }
  }
  mode = msg.mode; input = msg.input || 'text'; buf = '';
  setCam(mode === 'node' ? msg.cam : null);
  if (msg.link?.baud) baud = msg.link.baud;
  // a board's page, or the last words before the carrier drops, come down the line
  if (mode === 'node' || was === 'node' || msg.dial) {
    if (was === 'node' && mode !== 'node') loadModem().then(m => m.playCall(m.buildHangup(), { level: 0.4 }));
    return stream(msg.lines || [], msg.dial && mode !== 'node' ? 99999 : baud);
  }
  lines = msg.lines || [];
  drawCrt();
  if (msg.live && !cart) startCart(msg.live);
}

// ── Live programs ────────────────────────────────────────────────────────────
// A game that runs in real time on the glass (citynet-carts.js). It has every key until it ends;
// then its score goes back as a line, and the shell takes over again.
let cart = null;
async function startCart(live) {
  const { runCart } = await import('./citynet-carts.js');
  if (!root || cart) return;
  root.classList.add('cn-live');
  cart = runCart(live.id, live.seed, {
    best: live.best,
    paint(rows) { lines = rows; setWorld({ mode: 'shell', title: live.id.toUpperCase(), lines: rows, cursor: null }); if (root && !world) { root.className = 'cn-crt cn-live'; root.innerHTML = `<div class="cn-glass"><pre class="cn-text">${rows.map(esc).join('\n')}</pre></div>`; } },
    done(score) { cart = null; if (root) send('__end ' + Math.max(0, Math.floor(score || 0))); },
  });
}

// ── Q and E: tap to type, hold to look round ─────────────────────────────────
// At a computer in a room walked in GLASS, the keys are the machine's. A Q or E held past a beat turns your head
// instead (freelook-view.js freelookSpin), and the letter it typed comes off the line again.
const HOLD_MS = 180;
let spin = null;         // { k, timer, on, typed }
function endSpin() { if (!spin) return; clearTimeout(spin.timer); if (spin.on) flMod?.freelookSpin?.(spin.k, false); spin = null; }
function onKeyUp(e) {
  const k = (e.key || '').toLowerCase();
  if (spin && spin.k === k) { const was = spin.on, tap = spin.tap; endSpin(); if (was) { e.preventDefault(); e.stopPropagation(); } else tap?.(); }
}
function startSpin(k, typed, tap = null) {
  endSpin();
  spin = { k, typed, tap, on: false, timer: setTimeout(() => {
    if (!spin || spin.k !== k) return;
    spin.on = true;
    if (spin.typed && buf.endsWith(spin.typed)) { buf = buf.slice(0, -1); drawCrt(); }
    flMod?.freelookSpin?.(k, true);
  }, HOLD_MS) };
}

function onKey(e) {
  if (!root) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const lk = (e.key || '').toLowerCase();
  if (world && e.key === 'F2') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) toggleFull(); return; }
  if (world?.full) endSpin();
  if (world && !world.full && !cart && !busy && (lk === 'q' || lk === 'e')) {
    if (e.repeat || spin?.on) { e.preventDefault(); e.stopPropagation(); return; }
    // on the desktop the letters mean nothing, so they only ever look
    if (mode === 'desktop') { startSpin(lk, null); e.preventDefault(); e.stopPropagation(); return; }
    // a board's one-key menus (Q is back): the key goes when you let go of it, unless you held it to look
    if (mode === 'node' && input === 'key') { startSpin(lk, null, () => send(lk)); e.preventDefault(); e.stopPropagation(); return; }
    startSpin(lk, e.key);
  }
  if (busy) { e.preventDefault(); e.stopPropagation(); return; }
  if (cart) { cart.key(e.key); e.preventDefault(); e.stopPropagation(); return; }
  if (mode === 'desktop') {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); send('off'); }
    else if (e.key === 'Enter' && !e.target.closest?.('.cn-icon')) { e.preventDefault(); e.stopPropagation(); send('open terminal'); }
    return;
  }
  const k = e.key;
  // A board's menus take one key at a time, as they did; its questions take a line
  if (mode === 'node' && input === 'key') {
    if (k === 'Escape') send('g');
    else if (k.length === 1 && /[0-9a-z]/i.test(k)) send(k.toLowerCase());
    else if (k !== 'Enter') return;
    e.preventDefault(); e.stopPropagation();
    return;
  }
  // at the boot lock every line is a password, so Escape sends the one word no password can be
  if (k === 'Escape') { if (mode === 'node') { buf = ''; send(''); } else send(mode === 'lock' ? '__off' : 'exit'); }
  else if (k === 'Enter') { if (buf.trim()) { send(buf); buf = ''; } }
  else if (k === 'Backspace') { buf = buf.slice(0, -1); drawCrt(); }
  else if (k.length === 1 && buf.length < (mode === 'node' ? 240 : 38)) { buf += k; drawCrt(); }
  else return;
  e.preventDefault(); e.stopPropagation();
}
