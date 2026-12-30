// THE COLUMN'S CARD: what the war party wants from you, over whatever view you're in.
//
// One plate, five states: `hail` (the toll and a countdown), `chase`, `board`, `held` (the Cages) and
// `over`, which says how it ended and goes away. It decides nothing. Every button is the typed verb,
// the server says what state you're in (`column_alert`, plugins/column), and the same words are in the
// log for anybody not looking at a card.
import { loadCss, escapeHtml as esc } from '../../../shared/dom.js';
import { sendCmdSilent } from '../net.js';

const CSS = await loadCss(new URL('./column-card.css', import.meta.url));
let el = null, tick = 0, bye = 0, until = 0, total = 1;

const OVER = {
  paid: ['PAID', 'They\'ll leave you alone till they\'re next home.'],
  skint: ['GO ON', 'They\'ve let you off.'],
  friend: ['FRIEND', 'They know you. Carry on.'],
  lost: ['LOST THEM', 'They\'ve turned round.'],
  bored: ['CALLED OFF', 'The hunters have gone home.'],
  safe: ['OUT OF REACH', 'They won\'t follow you in here.'],
  beaten: ['BEATEN', 'There\'s nobody left to chase you.'],
  robbed: ['ROBBED', 'They\'ve gone.'],
  nobody: ['NOBODY LEFT', 'They\'ve nothing to send after you.'],
  freed: ['LET OUT', 'You\'re on the road outside the North Gate.'],
};
const btn = (cmd, label, cls = '') => `<button type="button" data-cmd="${cmd}"${cls ? ` class="${cls}"` : ''}>${esc(label)}</button>`;

function html(m) {
  const cash = m.price ? `${m.price}₵` : '';
  if (m.state === 'hail') {
    return `<b>TOLL</b><p>${m.load ? `${cash}, or a share of the load.` : `${cash} to use the road.`} Slow down and say which.</p><i class="colc-bar"><i></i></i>
      <div>${btn('toll pay', `Pay ${cash}`)}${m.load ? btn('toll cargo', 'Give them cargo') : ''}${btn('toll refuse', 'Refuse', 'no')}</div>`;
  }
  if (m.state === 'chase') {
    return `<b>THEY'RE AFTER YOU</b><p>Get well clear of them, or wreck them. Stop and they'll board you.</p>
      ${m.hostile ? '' : `<div>${btn('toll pay', `Pay up, ${Math.round(m.price * 1.5)}₵`)}</div>`}`;
  }
  if (m.state === 'board') return `<b>RAIDERS</b><p>${m.load ? 'They\'re unloading you. Beat them before they finish and you keep it.' : 'They\'re on you. Beat them or wait it out.'}</p><i class="colc-bar"><i></i></i>`;
  if (m.state === 'held') {
    return `<b>IN THE CAGES</b><p>${m.prying ? 'You\'re working the pin out.' : 'They\'ll let you out when this runs down.'}</p><i class="colc-bar"><i></i></i>
      <div>${btn('plead', 'Plead')}${btn('ransom', `Pay ${cash}`)}${btn('pry', 'Work the pin', m.prying ? 'on' : '')}</div>`;
  }
  const o = OVER[m.why];
  return o ? `<b>${o[0]}</b><p>${o[1]}</p>` : '';
}

// Out of the seat and for minutes at a time, it's one row. It sits between the room and the log, so it
// covers neither. With no log on screen (a room walked in 3-D, full screen) the row lies over the view.
const STRIP = new Set(['board', 'held']);
function dock(state) {
  const log = document.getElementById('output');
  const row = STRIP.has(state), strip = row && !document.fullscreenElement && log?.getClientRects().length > 0 && log.offsetHeight > 60;
  el.classList.toggle('row', row);
  el.classList.toggle('strip', strip);
  if (strip && el.nextElementSibling !== log) log.before(el);
  return strip;
}
function ensure() {
  // The view may have gone full screen, and only what's inside that element is drawn then.
  const host = document.fullscreenElement || document.body;
  if (!el) {
    const s = document.createElement('style'); s.id = 'colc-css'; s.textContent = CSS; document.head.appendChild(s);
    el = document.createElement('section');
    el.className = 'colc'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'assertive');
    el.addEventListener('click', (e) => {
      const b = e.target.closest?.('button[data-cmd]');
      if (!b) return;
      sendCmdSilent(b.dataset.cmd);
      b.blur();                      // or the next press of the space bar, which is the brake, pays them again
    });
  }
  return host;
}
function step() {
  const left = Math.max(0, until - Date.now());
  const bar = el?.querySelector('.colc-bar > i');
  if (bar) bar.style.transform = `scaleX(${(left / total).toFixed(4)})`;
  if (left <= 0) { clearInterval(tick); tick = 0; }
}

export function columnAlert(m) {
  clearTimeout(bye); clearInterval(tick); tick = 0;
  if (m.hit && el && el.dataset.state === 'chase') { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); return; }
  const body = html(m);
  if (!body) { closeColumnCard(); return; }
  const host = ensure();
  el.dataset.state = m.state;
  if (!dock(m.state) && el.parentNode !== host) host.appendChild(el);
  el.classList.remove('hit');
  el.innerHTML = `<span class="colc-spikes" aria-hidden="true"></span>${body}`;
  if (m.secs && el.querySelector('.colc-bar')) {
    until = Date.now() + m.secs * 1000;
    total = (m.state === 'held' ? 360 : m.secs) * 1000;
    step(); tick = setInterval(step, 200);
  }
  if (m.state === 'over') bye = setTimeout(closeColumnCard, 5000);
}
export function closeColumnCard() {
  clearTimeout(bye); clearInterval(tick); tick = 0;
  el?.remove(); if (el) el.dataset.state = '';
}
