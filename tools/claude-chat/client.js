// F1 in the game, on this machine only: a screenshot, then a chat window to send it
// with a note to the Claude session working on the code (README.md beside this file).
// Served by server/dev-chat.js and loaded by client/game/js/main.js.
//
// The window is an <iframe> so the game's hundred-odd key listeners never hear what's
// typed in it, its styles can't touch the game's, and moving the focus into it fires
// the game's own `blur`, which lets go of any key held down.

import { capturePage } from './capture.js';
// the game's key registry: F1 is this tool's default, and Settings → Controls can move it (a row added only here)
import { pressed, registerKeyAction, keyText } from '/shared/keybinds.js';

registerKeyAction({ id: 'dev.chat', label: 'Chat with Claude', group: 'Developer', def: 'F1', hint: 'This machine only' });

const POLL_OPEN = 1200, POLL_SHUT = 4000;
const POS_KEY = 'claudeChatPos';

const CSS = `
  * { box-sizing: border-box; }
  [hidden] { display: none !important; }
  html, body { margin: 0; height: 100%; }
  body { display: flex; flex-direction: column; font: 13px/1.45 system-ui, sans-serif; color: #e8e6e1; background: #1d1c1a; border: 1px solid #56524a; }
  header { display: flex; align-items: center; gap: 8px; padding: 7px 8px 7px 12px; background: #292724; cursor: move; user-select: none; }
  header b { font-weight: 600; }
  #status { flex: 1; color: #aaa59a; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #status::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 50%; background: #8a5a4a; }
  #status.on::before { background: #6fb37a; } #status.busy::before { background: #d9a441; }
  button { font: inherit; color: inherit; background: #3a3732; border: 1px solid #56524a; border-radius: 4px; padding: 4px 10px; cursor: pointer; }
  button:hover { background: #4a463f; } button:disabled { opacity: .5; cursor: default; }
  button:focus-visible, textarea:focus-visible { outline: 2px solid #d97757; outline-offset: 1px; }
  #send { background: #b8573a; border-color: #b8573a; color: #fff; }
  #log { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; }
  .m { max-width: 88%; padding: 6px 10px; border-radius: 8px; white-space: pre-wrap; overflow-wrap: anywhere; background: #2f2c28; align-self: flex-start; }
  .m.player { align-self: flex-end; background: #4a3329; }
  .m.done { border-left: 3px solid #6fb37a; }
  .m img { display: block; max-width: 100%; height: 110px; margin-top: 6px; border-radius: 4px; }
  .m small { display: block; color: #aaa59a; font-size: 11px; }
  #empty { color: #aaa59a; margin: auto; text-align: center; padding: 0 16px; }
  #shot { position: relative; margin: 0 12px 8px; border: 1px solid #56524a; background: #000; display: none; }
  #shot.has { display: block; }
  #shot canvas { display: block; width: 100%; height: 170px; object-fit: contain; cursor: zoom-in; touch-action: none; }
  #shot .tools { position: absolute; top: 4px; right: 4px; display: flex; gap: 4px; }
  #shot .tools button { padding: 2px 8px; font-size: 12px; }
  body.big #log, body.big form { display: none; }
  body.big #shot { flex: 1; min-height: 0; margin: 0; border: 0; }
  body.big #shot canvas { height: 100%; cursor: crosshair; }
  form { display: flex; gap: 8px; margin: 0; padding: 0 12px 12px; align-items: flex-end; }
  textarea { flex: 1; height: 58px; resize: none; font: inherit; color: inherit; background: #12110f; border: 1px solid #56524a; border-radius: 4px; padding: 6px 8px; }
  #err { color: #f0a08a; padding: 0 12px 6px; } #err:empty { display: none; }
`;
const HTML = `
  <header><b>Claude</b><span id="status"></span><button id="retake" type="button" title="Take the screenshot again">Retake</button><button id="close" type="button" title="Close (Esc or F1)">Close</button></header>
  <div id="log" role="log" aria-live="polite"><div id="empty">Say what's wrong. The screenshot goes with it.</div></div>
  <div id="shot"><canvas title="Click to enlarge, then drag a box round the problem"></canvas><div class="tools"><button id="undo" type="button" hidden>Undo box</button><button id="back" type="button" hidden>Done</button><button id="drop" type="button">Remove</button></div></div>
  <div id="err" role="alert"></div>
  <form><textarea aria-label="Note to Claude" placeholder="Enter sends, Shift+Enter for a new line"></textarea><button id="send">Send</button></form>
`;

let frame = null, doc = null, $ = null;
let open = false, busy = false, big = false, small = null;
let seen = 0, caughtUp = false;     // the last row drawn; whether the backlog has been read
let shot = null;                    // { base, marks: [{x,y,w,h}], state }
let pointer = { x: innerWidth / 2, y: innerHeight / 2 };
addEventListener('mousemove', (e) => { pointer = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });

// ── the state that goes with the picture ─────────────────────────────────────

function pathOf(el) {
  const out = [];
  for (let e = el; e && e !== document.documentElement && out.length < 6; e = e.parentElement) {
    out.unshift(e.id ? `#${e.id}` : e.localName + [...e.classList].slice(0, 3).map((c) => '.' + c).join(''));
    if (e.id) break;
  }
  return out.join(' > ');
}

function underPointer() {
  const locked = !!document.pointerLockElement;
  const at = locked ? { x: innerWidth / 2, y: innerHeight / 2 } : pointer;
  const el = document.elementFromPoint(at.x, at.y);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { ...at, pointerLocked: locked, path: pathOf(el), text: el.localName === 'canvas' ? '' : (el.innerText || '').trim().slice(0, 120),
    rect: [r.left, r.top, r.width, r.height].map(Math.round) };
}

const plain = (v) => { try { return v == null ? null : JSON.parse(JSON.stringify(v)); } catch { return null; } };

async function gameState() {
  const out = {};
  const ask = (name, fn) => { try { out[name] = plain(fn()); } catch { /* that view isn't loaded */ } };
  ask('pointer', underPointer);
  ask('camera', () => window.__photoView?.());
  ask('onFoot', () => { const s = window.__freeLook?.(); return s && { foot: !!s.foot, gx: s.gx, gy: s.gy, inside: s.inside?.id ?? !!s.inside }; });
  ask('footState', () => window.__footState);
  ask('htmlData', () => ({ ...document.documentElement.dataset }));
  try {
    const t = await import('/js/feedback-telemetry.js');
    Object.assign(out, plain(t.collectTelemetry()));
  } catch (e) { out.telemetryError = String(e.message || e); }
  try {
    const { state } = await import('/js/state.js');
    const { token, email, ...player } = state.player || {};   // nothing that signs anybody in
    out.player = plain(player);
  } catch { /* not signed in */ }
  return out;
}

// ── the window ───────────────────────────────────────────────────────────────

function build() {
  frame = document.createElement('iframe');
  frame.id = 'claude-chat';
  frame.title = 'Chat with Claude';
  frame.style.cssText = 'position:fixed;z-index:2147483646;border:0;display:none;box-shadow:0 8px 30px rgba(0,0,0,.5);color-scheme:dark;';
  document.documentElement.append(frame);
  doc = frame.contentDocument;
  doc.documentElement.lang = 'en';
  const style = doc.createElement('style'); style.textContent = CSS; doc.head.append(style);
  doc.body.innerHTML = HTML;
  $ = (s) => doc.querySelector(s);
  const text = $('textarea');
  doc.addEventListener('keydown', (e) => {
    if (pressed(e, 'dev.chat')) { e.preventDefault(); if (!e.repeat) hide(); }
    else if (e.key === 'Escape') { e.preventDefault(); big ? setBig(false) : hide(); }
    else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target === text) { e.preventDefault(); send(); }
  });
  doc.addEventListener('paste', async (e) => {
    const f = [...e.clipboardData.items].find((i) => i.type.startsWith('image/'))?.getAsFile();
    if (!f) return;
    e.preventDefault();
    const bmp = await createImageBitmap(f);
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; c.getContext('2d').drawImage(bmp, 0, 0);
    shot = { base: c, marks: [], state: { ...(shot?.state || await gameState()), captureNotes: ['Pasted by the player.'] } };
    $('#err').textContent = '';
    drawShot();
  });
  $('form').addEventListener('submit', (e) => { e.preventDefault(); send(); });
  $('#close').addEventListener('click', hide);
  $('#retake').addEventListener('click', retake);
  $('#drop').addEventListener('click', () => { shot = null; setBig(false); });
  $('#back').addEventListener('click', () => setBig(false));
  $('#undo').addEventListener('click', () => { shot.marks.pop(); drawShot(); });
  dragWindow($('header'));
  markOn($('#shot canvas'));
}

function place() {
  const w = Math.min(400, innerWidth - 16), h = Math.min(540, innerHeight - 16);
  if (!small) { try { small = JSON.parse(localStorage.getItem(POS_KEY)); } catch { /* none saved */ } }
  const x = Math.max(0, Math.min(innerWidth - w, small?.x ?? innerWidth - w - 16));
  const y = Math.max(0, Math.min(innerHeight - h, small?.y ?? innerHeight - h - 16));
  small = { x, y };
  const box = big ? [0, 0, innerWidth, innerHeight] : [x, y, w, h];
  ['left', 'top', 'width', 'height'].forEach((k, i) => { frame.style[k] = `${box[i]}px`; });
}
addEventListener('resize', () => { if (open) place(); });

// Screen coordinates, because the frame the pointer is measured in moves with the window.
function dragWindow(bar) {
  bar.addEventListener('pointerdown', (e) => {
    if (big || e.target.closest('button')) return;
    bar.setPointerCapture(e.pointerId);
    const from = { x: e.screenX - small.x, y: e.screenY - small.y };
    const move = (m) => { small = { x: m.screenX - from.x, y: m.screenY - from.y }; place(); };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('lostpointercapture', () => {
      bar.removeEventListener('pointermove', move);
      try { localStorage.setItem(POS_KEY, JSON.stringify(small)); } catch { /* storage blocked */ }
    }, { once: true });
  });
}

// ── the picture, and boxes drawn on it ───────────────────────────────────────

function setBig(on) {
  big = on;
  doc.body.classList.toggle('big', on);
  $('#back').hidden = !on;
  place(); drawShot();
  if (!on) $('textarea').focus();
}

function paint(g) {
  g.drawImage(shot.base, 0, 0);
  const lw = Math.max(3, shot.base.width / 450);
  for (const m of shot.marks) {
    for (const [col, w] of [['#000', lw * 2], ['#ff2d55', lw]]) { g.strokeStyle = col; g.lineWidth = w; g.strokeRect(m.x, m.y, m.w, m.h); }
  }
}
function composed() {
  const c = document.createElement('canvas'); c.width = shot.base.width; c.height = shot.base.height;
  paint(c.getContext('2d'));
  return c;
}
function drawShot() {
  $('#shot').classList.toggle('has', !!shot);
  if (!shot) return;
  const c = $('#shot canvas'); c.width = shot.base.width; c.height = shot.base.height;
  paint(c.getContext('2d'));
  $('#undo').hidden = !(big && shot.marks.length);
}

function markOn(c) {
  // The canvas is letterboxed in its box (object-fit: contain), so map through that.
  const at = (e) => {
    const r = c.getBoundingClientRect(), k = Math.min(r.width / c.width, r.height / c.height);
    const clamp = (v, hi) => Math.max(0, Math.min(hi, v));
    return { x: clamp((e.clientX - r.left - (r.width - c.width * k) / 2) / k, c.width), y: clamp((e.clientY - r.top - (r.height - c.height * k) / 2) / k, c.height) };
  };
  c.addEventListener('click', () => { if (!big) setBig(true); });
  c.addEventListener('pointerdown', (e) => {
    if (!big || e.button) return;
    c.setPointerCapture(e.pointerId);
    const a = at(e), m = { x: a.x, y: a.y, w: 0, h: 0 };
    shot.marks.push(m);
    const move = (ev) => { const b = at(ev); m.x = Math.min(a.x, b.x); m.y = Math.min(a.y, b.y); m.w = Math.abs(b.x - a.x); m.h = Math.abs(b.y - a.y); drawShot(); };
    c.addEventListener('pointermove', move);
    c.addEventListener('lostpointercapture', () => {
      c.removeEventListener('pointermove', move);
      if (shot && m.w < 4 && m.h < 4) shot.marks.splice(shot.marks.indexOf(m), 1);   // a click, not a box
      if (shot) drawShot();
    }, { once: true });
  });
}

// ── open, send, hear back ────────────────────────────────────────────────────

async function take() {
  toast.hidden = true;
  const [state, pic] = await Promise.all([gameState(), capturePage(frame)]);
  state.captureNotes = pic.notes;
  shot = { base: pic.canvas, marks: [], state };
}

// The capture leaves the chat's own frame out, so the window can stay up for this one.
async function retake() {
  if (busy) return;
  busy = true; $('#retake').disabled = true;
  try { await take(); $('#err').textContent = ''; } catch (e) { $('#err').textContent = `No screenshot: ${e.message}`; }
  busy = false; $('#retake').disabled = false;
  if (open) { drawShot(); $('textarea').focus(); }
}

async function show() {
  if (busy || open) return;
  busy = true;
  shot = null;
  try { await take(); } catch (e) { console.warn('[claude chat]', e); }   // before the window is up
  busy = false;
  if (document.pointerLockElement) document.exitPointerLock();
  open = true;
  $('#err').textContent = shot ? '' : "The screenshot didn't work. You can paste one in.";
  frame.style.display = 'block';
  frame.contentWindow.focus();
  setBig(false);
  $('#log').scrollTop = 1e9;
  poll();
}

function hide() {
  open = false; shot = null;
  setBig(false);
  frame.style.display = 'none';
  window.focus();
}

async function send() {
  const box = $('textarea'), text = box.value.trim();
  if ((!text && !shot) || $('#send').disabled) return;
  $('#send').disabled = true; $('#err').textContent = '';
  try {
    const boxes = shot?.marks.map((m) => [m.x, m.y, m.w, m.h].map(Math.round));
    const body = JSON.stringify({ text, shot: shot ? composed().toDataURL('image/png') : null, state: shot ? { ...shot.state, boxes } : await gameState() });
    // A save to server code restarts the dev server for about 20 s, so an unreachable one is tried again for a minute.
    let r = null;
    for (const until = Date.now() + 60000; !r;) {
      try { r = await fetch('/dev/claude/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }); }
      catch (e) {
        if (Date.now() > until) throw new Error("the dev server isn't answering");
        $('#err').textContent = 'The dev server is restarting. This sends when it\'s back.';
        await new Promise((ok) => setTimeout(ok, 1500));
      }
    }
    $('#err').textContent = '';
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `the server said ${r.status}`);
    box.value = ''; shot = null; drawShot();
    poll();
  } catch (e) {
    $('#err').textContent = `Not sent: ${e.message}`;   // the note and the picture stay put
  }
  $('#send').disabled = false;
}

function addRow(r) {
  $('#empty')?.remove();
  const el = doc.createElement('div');
  el.className = `m ${r.from === 'player' ? 'player' : 'claude'}${r.done ? ' done' : ''}`;
  el.textContent = r.text;
  if (r.shot) { const i = doc.createElement('img'); i.src = `/dev/claude/shot/${r.shot}`; i.alt = 'The screenshot sent with this note'; i.loading = 'lazy'; i.onerror = () => i.remove(); el.append(i); }
  const when = doc.createElement('small'); when.textContent = new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); el.append(when);
  const log = $('#log'), low = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
  log.append(el);
  if (low) log.scrollTop = 1e9;
}

const toast = document.createElement('button');
toast.type = 'button'; toast.hidden = true; toast.id = 'claude-chat-toast';
toast.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483646;max-width:340px;padding:8px 12px;font:13px/1.4 system-ui,sans-serif;text-align:left;color:#e8e6e1;background:#292724;border:1px solid #d97757;border-radius:6px;cursor:pointer;';
toast.addEventListener('click', show);
let toastTimer = 0;
function tell(text) {
  toast.textContent = `Claude: ${text.length > 140 ? text.slice(0, 140) + '…' : text}  (${keyText('dev.chat')})`;
  toast.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.hidden = true; }, 9000);
}

let timer = 0, polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  clearTimeout(timer);
  const s = $('#status');
  try {
    const r = await fetch(`/dev/claude/log?since=${seen}`);
    if (!r.ok) throw new Error(r.status);
    const { rows, status } = await r.json();
    for (const row of rows) { addRow(row); seen = Math.max(seen, row.n); }
    const news = rows.filter((x) => x.from === 'claude');
    if (caughtUp && !open && news.length) tell(news.at(-1).text);   // not the backlog on a page load
    caughtUp = true;
    s.className = status.working ? 'busy' : status.listening ? 'on' : '';
    s.textContent = status.working ? 'working on it' : status.listening ? 'listening' : 'nobody listening; notes will wait';
  } catch { s.className = ''; s.textContent = 'dev server restarting…'; }
  polling = false;
  timer = setTimeout(poll, open ? POLL_OPEN : POLL_SHUT);
}

// On the login screen F1 is already GUEST, so there it takes Ctrl+F1 (which works anywhere).
const atLogin = () => { const a = document.getElementById('auth-screen'); return !!a && getComputedStyle(a).display !== 'none'; };

build();
document.documentElement.append(toast);
window.addEventListener('keydown', (e) => {
  if (!pressed(e, 'dev.chat') || e.altKey || e.metaKey || e.shiftKey) return;
  if (!e.ctrlKey && atLogin()) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return;
  open ? hide() : show();
}, true);
poll();
