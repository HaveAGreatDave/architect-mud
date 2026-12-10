// FOOT COMBAT: the fight HUD on foot in GLASS. It shows when an enemy has seen you or is fighting you
// (plugins/streetfoes sends street_foes), and every button is a verb you could type: `fight <stance>`, `attack`,
// `pow`, `dodge`, `flee`, `stop`. It decides nothing; the server's tick does (docs/combat.md).
//
// WHAT YOU DID, AND WHAT IT DID. A press lights its button at once (`sent`); the server's answer either arms it
// (`act` on the combat line: a power swing wound up, a dodge on, a stance taken) or, with no answer inside
// CONFIRM_MS, the button shakes (refused: the reason is in the text pane). An armed move stays lit with its
// countdown, and the shared 10 s move cooldown sweeps both Power and Dodge. Every blow pops a number in the
// middle of the screen, Yakuza style: yours white, a critical big and gold, a power hit tagged, a kill KO, a
// miss and a slip in words; blows on you come in red low on the screen.
import { loadCss } from '../../../shared/dom.js';
import { sendCmd } from '../net.js';
import { fightLockToken, fightFeelPress } from './fight-feel.js';
import { panacheFoes, panacheHeatBar, panacheHeatFire, panacheHurt, panacheSlip, panacheReset } from './street-panache.js';

const CSS = await loadCss(new URL('./foot-combat.css', import.meta.url));
const STANCES = ['berserk', 'aggressive', 'normal', 'cautious', 'pacifist'];
const STANCE_CD_MS = 60_000;   // plugins/weapon cmdFight's cooldown
const MOVE_CD_MS = 10_000;     // combat.js COOLDOWNS.combat_move, shared by pow and dodge
const CONFIRM_MS = 1200;       // a press with no answer by then was refused

let root = null, pops = null, stanceAt = 0, fleeUntil = 0, fleeMs = 0, last = null;
let moveAt = 0, armed = null, pending = null, raf = 0;   // armed: { act, until }

function build() {
  if (!document.getElementById('foot-combat-css')) {
    const s = document.createElement('style'); s.id = 'foot-combat-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  root = document.createElement('div');
  root.id = 'foot-combat';
  root.hidden = true;
  root.innerHTML = `
    <div class="fc-foe"><span class="fc-name"></span><span class="fc-state"></span>
      <div class="fc-hp"><div class="fc-hp-lag"></div><div class="fc-hp-fill"></div></div></div>
    <div class="fc-status" aria-live="polite"></div>
    <div class="fc-stances" role="radiogroup" aria-label="Stance">${STANCES.map((s) => `<button type="button" role="radio" data-stance="${s}">${s}</button>`).join('')}</div>
    <div class="fc-body"><span class="fc-body-n"></span>
      <button type="button" data-body="loot">Loot</button><button type="button" data-body="butcher">Butcher</button></div>
    <div class="fc-heat" title="Heat: land blows and slip swings to fill it"></div>
    <button type="button" class="fc-heat-go" data-heat="1">HEAT ACTION</button>
    <div class="fc-acts">
      <button type="button" data-cmd="attack" class="fc-attack">Attack</button>
      <button type="button" data-cmd="pow" class="fc-move">Power<i class="fc-cd"></i></button>
      <button type="button" data-cmd="dodge" class="fc-move">Dodge<i class="fc-cd"></i></button>
      <button type="button" data-cmd="flee" class="fc-flee">Flee<i class="fc-bar"></i></button>
      <button type="button" data-cmd="stop">Stop</button>
    </div>`;
  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || b.disabled) return;
    // the heat action: the power attack, and the blow after it is the move (street-panache.js)
    if (b.dataset.heat) { if (panacheHeatFire()) { press(b, 'pow'); sendCmd('pow'); } return; }
    if (b.dataset.body) { const d = body(); if (d) sendCmd(`${b.dataset.body} ${d.body}`); return; }
    if (b.dataset.stance) { press(b, 'stance'); sendCmd(`fight ${b.dataset.stance}`); return; }
    const c = b.dataset.cmd;
    press(b, c);
    if (c === 'attack') { const f = target(); fightFeelPress(); sendCmd(f ? `attack ${f.n}` : 'attack'); return; }
    sendCmd(c);
  });
  // keep keystrokes in the walk: the buttons never hold focus
  root.addEventListener('mousedown', (ev) => ev.preventDefault());
  document.body.appendChild(root);
  pops = document.createElement('div');
  pops.id = 'fc-pops';
  document.body.appendChild(pops);
  panacheHeatBar(root.querySelector('.fc-heat'), (move) => {
    import('./street-comic.js').then((m) => m.streetComicWant('heat', move)).catch(() => {});
  });
}

// A press: lit at once, then confirmed by the server's line or shaken as refused.
function press(b, act) {
  b.classList.remove('refused', 'sent'); void b.offsetWidth; b.classList.add('sent');
  // attack, flee and stop answer with ordinary lines; only the moves that arm wait for their `act`
  if (act !== 'pow' && act !== 'dodge' && act !== 'stance') { setTimeout(() => b.classList.remove('sent'), 300); return; }
  clearTimeout(pending?.t);
  pending = { act, b, t: setTimeout(() => {
    b.classList.remove('sent'); void b.offsetWidth; b.classList.add('refused');
    status(act === 'stance' ? 'STANCE LOCKED' : 'NOT READY', 'bad');
    pending = null;
  }, CONFIRM_MS) };
}
function confirm(act) {
  if (pending?.act === act) { clearTimeout(pending.t); pending.b.classList.remove('sent'); pending = null; }
}

let statusT = 0;
function status(text, kind = '') {
  const el = root?.querySelector('.fc-status');
  if (!el) return;
  el.textContent = text; el.className = `fc-status show ${kind}`;
  clearTimeout(statusT); statusT = setTimeout(() => { el.className = 'fc-status'; }, 1800);
}

// ── POPS ────────────────────────────────────────────────────────────────────────────────────────────────────────────
// kind: 'out' your blow, 'in' one on you, 'word' a miss or a slip
function pop(text, kind, o = {}) {
  if (!pops) return;
  const el = document.createElement('div');
  el.className = `fc-pop ${kind}${o.crit ? ' crit' : ''}${o.pow ? ' pow' : ''}${o.ko ? ' ko' : ''}`;
  const jx = (Math.random() - 0.5) * 120, jy = (Math.random() - 0.5) * 40;
  el.style.setProperty('--jx', `${jx.toFixed(0)}px`); el.style.setProperty('--jy', `${jy.toFixed(0)}px`);
  el.innerHTML = `${o.tag ? `<b class="fc-pop-tag">${o.tag}</b>` : ''}<span class="fc-pop-n">${text}</span>`;
  pops.appendChild(el);
  if (o.crit || o.ko) { document.body.classList.remove('fc-shake'); void document.body.offsetWidth; document.body.classList.add('fc-shake'); }
  setTimeout(() => el.remove(), o.crit || o.ko ? 1500 : 1000);
}

// The enemy that matters: the one fighting you, else the nearest that has seen you.
function target() {
  // the enemy you've locked on to first (fight-feel.js: Tab moves it)
  const lock = fightLockToken(), locked = lock && (last?.foes || []).find((f) => f.t === lock && f.b && f.b.st !== 'dead');
  if (locked) return locked.b;
  const foes = (last?.foes || []).map((f) => f.b).filter((b) => b && b.st !== 'dead');
  return foes.find((b) => b.tg) || foes.find((b) => b.st === 'spotted' || b.st === 'engaged') || null;
}

// A body you're stood by (plugins/streetfoes: `near` within its BODY_M, `body` its corpse's id), when nothing's on you.
function body() {
  return (last?.foes || []).map((f) => f.b).find((b) => b && b.st === 'dead' && b.body && b.near) || null;
}

let hpWas = null;
function paint() {
  if (!root) return;
  const f = target(), player = last?.player, d = f ? null : body();
  root.hidden = (!f && !d) || !!player?.dead;
  if (root.hidden) return;
  root.classList.toggle('looting', !!d);
  if (d) { root.querySelector('.fc-body-n').textContent = `${d.n}, dead`; return; }
  root.querySelector('.fc-name').textContent = f.n;
  const st = root.querySelector('.fc-state');
  st.textContent = f.tg ? 'FIGHTING YOU' : 'COMING AT YOU';
  st.classList.toggle('hot', !!f.tg);
  const pct = Math.max(0, Math.min(1, f.hp / (f.hm || 1)));
  root.querySelector('.fc-hp-fill').style.width = `${(pct * 100).toFixed(1)}%`;
  // the pale bar behind drains after a beat, so a blow's size shows
  const lag = root.querySelector('.fc-hp-lag');
  if (hpWas == null || pct > hpWas) lag.style.width = `${(pct * 100).toFixed(1)}%`;
  else if (pct < hpWas) setTimeout(() => { lag.style.width = `${(pct * 100).toFixed(1)}%`; }, 350);
  hpWas = pct;
  const now = Date.now(), cd = now - stanceAt < STANCE_CD_MS, cur = player?.combat_stance || 'normal';
  for (const b of root.querySelectorAll('[data-stance]')) {
    const on = b.dataset.stance === cur;
    b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false');
    b.disabled = cd && !on;
  }
  tickBars();
}

// Countdowns: the flee wait, an armed move's window, the move cooldown.
function tickBars() {
  if (!root) return;
  const now = Date.now();
  const bar = root.querySelector('.fc-bar'), left = fleeUntil - now;
  bar.style.width = left > 0 ? `${(100 * (1 - left / fleeMs)).toFixed(1)}%` : '0';
  const cdLeft = Math.max(0, MOVE_CD_MS - (now - moveAt));
  if (armed && now > armed.until && armed.act === 'dodge') armed = null;
  for (const b of root.querySelectorAll('.fc-move')) {
    const act = b.dataset.cmd, isArmed = armed?.act === act;
    b.classList.toggle('armed', isArmed);
    b.classList.toggle('cooling', cdLeft > 0 && !isArmed);
    b.querySelector('.fc-cd').style.width = cdLeft > 0 && !isArmed ? `${(100 * cdLeft / MOVE_CD_MS).toFixed(1)}%` : '0';
  }
  const busy = left > 0 || cdLeft > 0 || (armed && now < armed.until + 4000);
  if (busy && !raf) raf = requestAnimationFrame(() => { raf = 0; tickBars(); });
}

export function footCombatUpdate(foes, player) {
  if (!root) build();
  last = { foes: foes || [], player };
  panacheFoes(last.foes);
  paint();
}

// A combat line: what it armed, the blow it carries, the flee countdown (plugins/weapon).
export function footCombatMsg(msg, player) {
  if (last) last.player = player;
  if (!root) return;
  const now = Date.now();
  if (msg?.act) {
    confirm(msg.act);
    if (msg.act === 'pow') { moveAt = now; armed = { act: 'pow', until: now + (msg.progressMs || 1500) }; status('POWER SWING READY', 'go'); }
    else if (msg.act === 'dodge') { moveAt = now; armed = { act: 'dodge', until: now + (msg.progressMs || 5000) }; status('DODGING', 'go'); }
    else if (msg.act === 'stance') { stanceAt = now; status(`STANCE: ${String(msg.player_update?.combat_stance || player?.combat_stance || '').toUpperCase()}`, 'go'); }
  } else if (msg?.progressMs && /flee|break/i.test(msg.message || '')) {
    fleeMs = msg.progressMs; fleeUntil = now + fleeMs;
    status('BREAKING AWAY', 'go');
  } else if (msg && 'dmg' in msg && !root.hidden) {   // pops only while the HUD is up (on foot, in a fight)
    const pow = armed?.act === 'pow';
    if (pow) armed = null;
    if (msg.killed) pop(msg.dmg > 0 ? String(msg.dmg) : 'KO', 'out', { ko: true, crit: msg.crit, tag: 'K.O.' });
    else if (msg.dmg > 0) pop(String(msg.dmg), 'out', { crit: msg.crit, pow, tag: msg.crit ? 'CRITICAL!' : pow ? 'POWER' : '' });
    else pop(pow ? 'WHIFF' : 'MISS', 'word');
  }
  paint();
}

export function footCombatHide() {
  if (root) root.hidden = true;
  last = null; armed = null; hpWas = null; panacheReset();
}
// your own beats, for the heat and the combo: struck, or a swing slipped
export function footCombatHurt(msg) {
  panacheHurt();
  if (armed?.act === 'dodge') armed = null;
  if (msg?.dmg > 0 && root && !root.hidden) pop(`-${msg.dmg}`, 'in', { crit: msg.crit, tag: msg.crit ? 'CRITICAL' : '' });
}
export function footCombatSlip() {
  panacheSlip();
  if (root && !root.hidden) pop(armed?.act === 'dodge' ? 'DODGED' : 'SLIPPED', 'word');
}
