// FOOT COMBAT: the fight HUD on foot in GLASS. It shows when an enemy has seen you or is fighting you
// (plugins/streetfoes sends street_foes), and every button is a verb you could type: `fight <stance>`, `attack`,
// `pow`, `dodge`, `flee`, `stop`. It decides nothing; the server's tick does (docs/combat.md).
import { loadCss } from '../../../shared/dom.js';
import { sendCmd } from '../net.js';
import { panacheFoes, panacheHeatBar, panacheHeatFire, panacheHurt, panacheSlip, panacheReset } from './street-panache.js';

const CSS = await loadCss(new URL('./foot-combat.css', import.meta.url));
const STANCES = ['berserk', 'aggressive', 'normal', 'cautious', 'pacifist'];
const STANCE_CD_MS = 60_000;   // plugins/weapon cmdFight's cooldown

let root = null, stanceAt = 0, fleeUntil = 0, fleeMs = 0, last = null;

function build() {
  if (!document.getElementById('foot-combat-css')) {
    const s = document.createElement('style'); s.id = 'foot-combat-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  root = document.createElement('div');
  root.id = 'foot-combat';
  root.hidden = true;
  root.innerHTML = `
    <div class="fc-foe"><span class="fc-name"></span><span class="fc-state"></span>
      <div class="fc-hp"><div class="fc-hp-fill"></div></div></div>
    <div class="fc-stances">${STANCES.map((s) => `<button type="button" data-stance="${s}">${s}</button>`).join('')}</div>
    <div class="fc-body"><span class="fc-body-n"></span>
      <button type="button" data-body="loot">Loot</button><button type="button" data-body="butcher">Butcher</button></div>
    <div class="fc-heat" title="Heat: land blows and slip swings to fill it"></div>
    <button type="button" class="fc-heat-go" data-heat="1">HEAT ACTION</button>
    <div class="fc-acts">
      <button type="button" data-cmd="attack" class="fc-attack">Attack</button>
      <button type="button" data-cmd="pow">Power</button>
      <button type="button" data-cmd="dodge">Dodge</button>
      <button type="button" data-cmd="flee" class="fc-flee">Flee<i class="fc-bar"></i></button>
      <button type="button" data-cmd="stop">Stop</button>
    </div>`;
  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || b.disabled) return;
    // the heat action: the power attack, and the blow after it is the move (street-panache.js)
    if (b.dataset.heat) { if (panacheHeatFire()) sendCmd('pow'); return; }
    if (b.dataset.body) { const d = body(); if (d) sendCmd(`${b.dataset.body} ${d.body}`); return; }
    if (b.dataset.stance) { sendCmd(`fight ${b.dataset.stance}`); stanceAt = Date.now(); paint(); return; }
    const c = b.dataset.cmd;
    if (c === 'attack') { const f = target(); sendCmd(f ? `attack ${f.n}` : 'attack'); return; }
    sendCmd(c);
  });
  // keep keystrokes in the walk: the buttons never hold focus
  root.addEventListener('mousedown', (ev) => ev.preventDefault());
  document.body.appendChild(root);
  panacheHeatBar(root.querySelector('.fc-heat'), (move) => {
    import('./street-comic.js').then((m) => m.streetComicWant('heat', move)).catch(() => {});
  });
}

// The enemy that matters: the one fighting you, else the nearest that has seen you.
function target() {
  const foes = (last?.foes || []).map((f) => f.b).filter((b) => b && b.st !== 'dead');
  return foes.find((b) => b.tg) || foes.find((b) => b.st === 'spotted' || b.st === 'engaged') || null;
}

// A body you're stood by (plugins/streetfoes: `near` within its BODY_M, `body` its corpse's id), when nothing's on you.
function body() {
  return (last?.foes || []).map((f) => f.b).find((b) => b && b.st === 'dead' && b.body && b.near) || null;
}

function paint() {
  if (!root) return;
  const f = target(), player = last?.player, d = f ? null : body();
  root.hidden = (!f && !d) || !!player?.dead;
  if (root.hidden) return;
  root.classList.toggle('looting', !!d);
  if (d) { root.querySelector('.fc-body-n').textContent = `${d.n}, dead`; return; }
  root.querySelector('.fc-name').textContent = f.n;
  root.querySelector('.fc-state').textContent = f.tg ? 'fighting you' : 'coming at you';
  const pct = Math.max(0, Math.min(1, f.hp / (f.hm || 1)));
  root.querySelector('.fc-hp-fill').style.width = `${(pct * 100).toFixed(1)}%`;
  const now = Date.now(), cd = now - stanceAt < STANCE_CD_MS, cur = player?.combat_stance || 'normal';
  for (const b of root.querySelectorAll('[data-stance]')) {
    b.classList.toggle('on', b.dataset.stance === cur);
    b.disabled = cd && b.dataset.stance !== cur;
  }
  const bar = root.querySelector('.fc-bar');
  const left = fleeUntil - now;
  bar.style.width = left > 0 ? `${(100 * (1 - left / fleeMs)).toFixed(1)}%` : '0';
}

export function footCombatUpdate(foes, player) {
  if (!root) build();
  last = { foes: foes || [], player };
  panacheFoes(last.foes);
  paint();
}

// A combat line: the flee wait's countdown rides its progressMs (plugins/weapon cmdFlee).
export function footCombatMsg(msg, player) {
  if (last) last.player = player;
  if (msg?.progressMs && /flee|break/i.test(msg.message || '')) {
    fleeMs = msg.progressMs; fleeUntil = Date.now() + fleeMs;
    const tick = () => { paint(); if (Date.now() < fleeUntil) requestAnimationFrame(tick); };
    tick();
  } else paint();
}

export function footCombatHide() { if (root) root.hidden = true; last = null; panacheReset(); }
// your own beats, for the heat and the combo: struck, or a swing slipped
export function footCombatHurt() { panacheHurt(); }
export function footCombatSlip() { panacheSlip(); }
