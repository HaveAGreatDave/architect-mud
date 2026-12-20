// Apprehend prompt — the split-second choice a cop gives you when they catch up
// at ≤3.5★ (server fires type:'apprehend_prompt'). A draining bar counts down a
// reflex-scaled window; SURRENDER (or letting it run out) comes quietly, FLEE
// wrenches free (+2★ and the chase is back on), ENGAGE fights it out there (+1★,
// every unit on the tile comes at you and takes you alive if it puts you down).
// Resolves via `apprehendresolve submit|run|engage`.

import { sendCmdSilent } from '../net.js';
import { escapeHtml as esc } from '../../../shared/dom.js';

let _el = null, _timer = null, _resolved = false;

// Keys, taken before the game sees them (capture), so E doesn't also use something
// and F doesn't also do whatever it does on foot.
const KEYS = { r: 'run', f: 'run', e: 'engage', s: 'submit', enter: 'submit', ' ': 'submit' };
function onKey(e) {
  const choice = KEYS[(e.key || '').toLowerCase()];
  if (!choice) return;
  e.preventDefault(); e.stopPropagation();
  resolve(choice);
}

function cleanup() {
  if (_timer) { clearInterval(_timer); _timer = null; }
  document.removeEventListener('keydown', onKey, true);
  _el?.remove(); _el = null;
}

// One choice only — a button and the auto-timeout must never both fire.
function resolve(choice) {
  if (_resolved) return;
  _resolved = true;
  sendCmdSilent(`apprehendresolve ${choice === 'run' || choice === 'engage' ? choice : 'submit'}`);
  cleanup();
}

// msg: { officer, seconds, stars }
export function openApprehendPrompt(msg) {
  cleanup();
  _resolved = false;
  const seconds = Math.max(1, Number(msg.seconds) || 3);
  const officer = msg.officer || 'An officer';

  const el = document.createElement('div');
  el.className = 'apprehend-window';
  el.innerHTML = `
    <div class="apprehend-badge">⛓ DETAINED</div>
    <div class="apprehend-officer">${esc(officer)} has a hand on you. Go quietly, fight, or bolt.</div>
    <div class="apprehend-bar"><div class="apprehend-fill"></div></div>
    <div class="apprehend-actions">
      <button class="apprehend-submit">SURRENDER</button>
      <button class="apprehend-engage">ENGAGE</button>
      <button class="apprehend-run">FLEE</button>
    </div>
    <div class="apprehend-hint">Do nothing and you go quietly. <span class="apprehend-keys">[Enter] surrender · [E] engage · [F] flee</span></div>`;
  document.body.appendChild(el);
  _el = el;

  const fill = el.querySelector('.apprehend-fill');
  el.querySelector('.apprehend-submit').addEventListener('click', () => resolve('submit'));
  el.querySelector('.apprehend-engage').addEventListener('click', () => resolve('engage'));
  el.querySelector('.apprehend-run').addEventListener('click', () => resolve('run'));
  document.addEventListener('keydown', onKey, true);

  const total = seconds * 1000;
  const deadline = Date.now() + total;
  _timer = setInterval(() => {
    const left = deadline - Date.now();
    fill.style.width = `${Math.max(0, Math.min(100, (left / total) * 100)).toFixed(1)}%`;
    if (left <= 0) resolve('submit');
  }, 50);
}
