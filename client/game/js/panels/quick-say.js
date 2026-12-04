// QUICK SAY: ` in a 3-D view opens a line on the glass with "say " already in it, so you can talk to the
// room without reaching for the command bar. Enter sends it as any typed command (the verb can be edited:
// "yell", "emote", anything), Esc or an empty line shuts it, and either way the keys go back to the seat.
// The voice, the bubble over your head and the subtitles for those who can't see you are the ordinary
// `say` path (dispatch.js `say` -> npc-bubbles.js heard); nothing here decides anything.

import { loadCss } from '../../../shared/dom.js';
import { seatUp } from './seat-keys.js';
import { activeModal } from '../a11y-focus.js';
import { sendCmd } from '../net.js';

const CSS = await loadCss(new URL('./quick-say.css', import.meta.url));
let box = null, input = null, mirror = null;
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
  box.innerHTML = '<span class="qs-tag" aria-hidden="true">COMMS</span><span class="qs-field"><span class="qs-mirror" aria-hidden="true"></span><input type="text" aria-label="Say to the room" maxlength="400" spellcheck="false"></span><button type="submit" class="qs-btn" title="Send (Enter)" aria-label="Send">➤</button><button type="button" class="qs-btn qs-x" title="Close (Esc)" aria-label="Close">✕</button>';
  input = box.querySelector('input');
  mirror = box.querySelector('.qs-mirror');
  // the verb ("say", "yell", ...) shows in the accent: the input's own text is clear and a copy behind it is drawn
  for (const ev of ['input', 'keyup', 'select', 'scroll']) input.addEventListener(ev, paint);
  box.addEventListener('submit', (e) => {
    e.preventDefault();
    const line = input.value.trim();
    if (line && !/^say$/i.test(line)) sendCmd(line);
    close();
  });
  box.querySelector('.qs-x').addEventListener('click', close);
  // a press on a button mustn't blur the line first, or the blur shuts the box before the click lands
  box.addEventListener('pointerdown', (e) => { if (e.target.closest('.qs-btn')) e.preventDefault(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { if (box && document.activeElement !== input) close(); }, 0));
  document.body.appendChild(box);
}

function open() {
  if (!box?.isConnected) build();
  box.classList.add('on');
  input.value = 'say ';
  input.focus();
  input.setSelectionRange(4, 4);
  paint();
}

function close() {
  if (!box?.classList.contains('on')) return;
  box.classList.remove('on');
  input.value = '';
  if (document.activeElement === input) input.blur();
}

export function installQuickSay() {
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Backquote' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (!seatUp() || activeModal?.()) return;
    const el = document.activeElement;
    if (el && el !== input && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(range|checkbox|radio|button)$/i.test(el.type)))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (box?.classList.contains('on')) close(); else open();
  }, true);
}
