// THE CITY NET'S SCREEN (plugins/citynet, docs/proposals/city-net.md). Using a computer opens its
// screen over the room pane: the Claude window it was left on, an alt-tab to the desktop, and the
// Terminal icon there, which boots the 8-bit shell. The panel decides nothing. Every line typed is
// sent as the verb 'net <line>', and the server's 'net_screen' says what's on the screen.
import { loadCss } from '../../../shared/dom.js';
import { sendCmdQuiet } from '../net.js';
import { paintDesktop } from './gl/room-screens.js';

const CSS = await loadCss(new URL('./citynet.css', import.meta.url));

let root = null;        // the overlay
let mode = null;        // 'desktop' | 'shell' | 'node'
let input = 'text';     // 'text' (a typed line) | 'password' | 'key' (a board's one-key menus)
let buf = '';           // what's typed on the prompt line
let lines = [];
let busy = false;       // an alt-tab or a handshake is playing; keys wait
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

function mount() {
  ensureStyles();
  if (root) return;
  root = document.createElement('div');
  root.id = 'citynet';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Computer screen');
  document.body.appendChild(root);
  place();
  follow = new ResizeObserver(place);
  follow.observe(document.getElementById('area-pane') || document.body);
  window.addEventListener('resize', place);
  window.addEventListener('keydown', onKey, true);
  window.dispatchEvent(new Event('pane:claimed'));
}

export function closeNet() {
  if (!root) return;
  window.removeEventListener('keydown', onKey, true);
  window.removeEventListener('resize', place);
  clearInterval(streamTimer); streaming = false;
  call?.stop(); call = null;
  follow?.disconnect(); follow = null;
  root.remove(); root = null; mode = null; buf = ''; busy = false;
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
  const prompt = input === 'key' ? '' : esc(shown.toUpperCase());
  root.innerHTML = `<div class="cn-glass"><pre class="cn-text">${lines.map(esc).join('\n')}
${done && !streaming ? prompt : ''}<span class="cn-cursor">█</span></pre></div>`;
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
  mount();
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
  if (msg.link?.baud) baud = msg.link.baud;
  // a board's page, or the last words before the carrier drops, come down the line
  if (mode === 'node' || was === 'node' || msg.dial) {
    if (was === 'node' && mode !== 'node') loadModem().then(m => m.playCall(m.buildHangup(), { level: 0.4 }));
    return stream(msg.lines || [], msg.dial && mode !== 'node' ? 99999 : baud);
  }
  lines = msg.lines || [];
  drawCrt();
}

function onKey(e) {
  if (!root) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (busy) { e.preventDefault(); e.stopPropagation(); return; }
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
  if (k === 'Escape') { if (mode === 'node') { buf = ''; send(''); } else send('exit'); }
  else if (k === 'Enter') { if (buf.trim()) { send(buf); buf = ''; } }
  else if (k === 'Backspace') { buf = buf.slice(0, -1); drawCrt(); }
  else if (k.length === 1 && buf.length < (mode === 'node' ? 240 : 38)) { buf += k; drawCrt(); }
  else return;
  e.preventDefault(); e.stopPropagation();
}
