// QUICK SAY: ` in a 3-D view opens a line on the glass with "say " already in it, so you can talk to the
// room without reaching for the command bar. Enter sends it as any typed command (the verb can be edited:
// "yell", "emote", anything), Esc or an empty line shuts it, and either way the keys go back to the seat.
// The voice, the bubble over your head and the subtitles for those who can't see you are the ordinary
// `say` path (dispatch.js `say` -> npc-bubbles.js heard); nothing here decides anything.
// The ☰ button (or Tab in the line) shows a compact log above it: the last lines of #output, copied and kept
// live while it's open. It's up unless you turned it off, since the log itself is folded away under a 3-D view
// (seat-ladder.js). The choice is remembered.

import { loadCss } from '../../../shared/dom.js';
import { seatUp } from './seat-keys.js';
import { activeModal } from '../a11y-focus.js';
import { sendCmd } from '../net.js';
import { hotkey } from '../../../shared/keybinds.js';

const CSS = await loadCss(new URL('./quick-say.css', import.meta.url));
let box = null, input = null, mirror = null, logEl = null, logObs = null;
const LOG_LINES = 10, LOG_KEY = 'quickSayLog';
const logWanted = () => { try { return localStorage.getItem(LOG_KEY) !== '0'; } catch { return true; } };
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
function paint() {
  const m = /^(\s*)(\S+)([\s\S]*)$/.exec(input.value);
  mirror.innerHTML = m ? `${esc(m[1])}<b class="qs-verb">${esc(m[2])}</b>${esc(m[3])}` : '';
  mirror.scrollLeft = input.scrollLeft;
}

function build() {
  if (!document.getElementById('quick-say-css')) {
    const s = document.createElement('style');
    s.id = 'quick-say-css'; s.textContent = CSS;
    document.head.appendChild(s);
  }
  box = document.createElement('form');
  box.id = 'quick-say';
  box.setAttribute('autocomplete', 'off');
  box.innerHTML = '<div class="qs-log" role="log" aria-label="Recent log" hidden></div><span class="qs-tag" aria-hidden="true">COMMS</span><span class="qs-field"><span class="qs-mirror" aria-hidden="true"></span><input type="text" aria-label="Say to the room" maxlength="400" spellcheck="false"></span><button type="button" class="qs-btn qs-logbtn" title="Show the log (Tab)" aria-label="Show the log" aria-pressed="false">☰</button><button type="submit" class="qs-btn" title="Send (Enter)" aria-label="Send">➤</button><button type="button" class="qs-btn qs-x" title="Close (Esc)" aria-label="Close">✕</button>';
  input = box.querySelector('input');
  mirror = box.querySelector('.qs-mirror');
  // the verb ("say", "yell", ...) shows in the accent: the input's own text is clear and a copy behind it is drawn
  for (const ev of ['input', 'keyup', 'select', 'scroll']) input.addEventListener(ev, paint);
  box.addEventListener('submit', (e) => {
    e.preventDefault();
    const line = input.value.trim();
    if (line && !/^say$/i.test(line)) sendCmd(line);
    // with the log open the box is a little console: it stays, ready for the next line with the same verb
    if (!logEl.hidden && line) {
      const verb = (/^\S+/.exec(line)?.[0] || 'say') + ' ';
      input.value = verb; input.setSelectionRange(verb.length, verb.length); paint();
      return;
    }
    close();
  });
  box.querySelector('.qs-x').addEventListener('click', close);
  logEl = box.querySelector('.qs-log');
  box.querySelector('.qs-logbtn').addEventListener('click', () => setLog(logEl.hidden));
  // a press on a button mustn't blur the line first, or the blur shuts the box before the click lands
  box.addEventListener('pointerdown', (e) => { if (e.target.closest('.qs-btn')) e.preventDefault(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); setLog(logEl.hidden); }
  });
  input.addEventListener('blur', () => setTimeout(() => { if (box && document.activeElement !== input) close(); }, 0));
  document.body.appendChild(box);
}

function fillLog() {
  const out = document.getElementById('output');
  if (!out) { logEl.replaceChildren(); return; }
  const kids = [...out.children].slice(-LOG_LINES);
  logEl.replaceChildren(...kids.map((k) => k.cloneNode(true)));
  logEl.scrollTop = logEl.scrollHeight;
}

function watchLog(on) {
  logObs?.disconnect(); logObs = null;
  const out = document.getElementById('output');
  if (on && out) { logObs = new MutationObserver(fillLog); logObs.observe(out, { childList: true, subtree: true, characterData: true }); }
}

function setLog(on, remember = true) {
  logEl.hidden = !on;
  box.classList.toggle('with-log', on);
  const b = box.querySelector('.qs-logbtn');
  b.setAttribute('aria-pressed', String(on));
  b.title = on ? 'Hide the log (Tab)' : 'Show the log (Tab)';
  if (remember) { try { localStorage.setItem(LOG_KEY, on ? '1' : '0'); } catch {} }
  if (on) fillLog();
  watchLog(on && box.classList.contains('on'));
}

function open() {
  if (!box?.isConnected) build();
  box.classList.add('on');
  input.value = 'say ';
  input.focus();
  input.setSelectionRange(4, 4);
  paint();
  setLog(logWanted(), false);
}

function close() {
  if (!box?.classList.contains('on')) return;
  box.classList.remove('on');
  watchLog(false);
  input.value = '';
  if (document.activeElement === input) input.blur();
}

export function installQuickSay() {
  window.addEventListener('keydown', (e) => {
    // ` by default (Settings → Controls); the box's own input is let through below, so it shuts the box
    if (!hotkey(e, 'ui.quickSay', { typing: true }) || e.repeat) return;
    if (!seatUp() || activeModal?.()) return;
    const el = document.activeElement;
    if (el && el !== input && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(range|checkbox|radio|button)$/i.test(el.type)))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (box?.classList.contains('on')) close(); else open();
  }, true);
}
