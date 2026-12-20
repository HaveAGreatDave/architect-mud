// STREET FIGHT PANACHE: the show round a fight on foot, after the Yakuza games' street brawls (docs/reference/
// bibliography.md). None of it decides anything: the tick fights (plugins/streetfoes, docs/combat.md), and this is how it
// looks while it does.
//
//   · THE ENCOUNTER CARD. When a gang (or one on its own) first sees you, its leader's name slams in on a plate with a
//     title under it and how many are with it, and holds a beat.
//   · HEAT. A meter that fills as you land blows (HEAT.hit) and slip swings (HEAT.slip) and drains when you're hit
//     (HEAT.hurt). Full, the HUD offers a HEAT ACTION: it's the power attack (\`pow\`, plugins/weapon), and the blow
//     that lands after it is frozen as a comic panel with its move's name (street-comic.js 'heat').
//   · THE COMBO. Blows landed in a row without being hit, counted up in the HUD beside the heat, gone when you're hit
//     or miss.
//   · FIGHT OVER. When the last one on you is down or gone, a stamp with what you put down, how long it took and your
//     best combo.
//
// Fed by foot-combat.js: the enemies each push (whose beats say what your blows did: a 'hit' on one fighting you is
// your blow landing, a 'dodge' your swing missing), and your own beats (hurt, slip). The card and the stamp are drawn
// inside the view, with the fight panel (docs/proposals/fight-timeline.md: nothing covers the rest of the screen).
import { loadCss } from '../../../shared/dom.js';

const CSS = await loadCss(new URL('./street-panache.css', import.meta.url));
export const HEAT = { hit: 14, slip: 9, hurt: -18, crit: 10, full: 100 };
const CARD_MS = 2200, CARD_GAP_MS = 20000, OVER_MS = 2600, OVER_WAIT_MS = 2500;
// a title for the card, by what the enemy is (its bestiary id), else one of the generic ones off its name
const TITLES = [
  [/wanted|patrol|enforce|arbiter/, ['SPECTER-PD', 'THE LAW, MORE OR LESS']],
  [/mutant|thresher|bloated|knuckle|stilt|gill|deadhead|rad_/, ['NOT QUITE A MAN', 'WHAT THE UNDER SPAT OUT']],
  [/hound|dog|jackal|cat|rat|bull/, ['TEETH ON LEGS', 'SOMEBODY\'S STRAY']],
  [/roach|crawler|tick|strider|widow|horror/, ['TOO MANY LEGS', 'IT CAME OUT OF THE DRAIN']],
  [/drone|sweeper/, ['HARDWARE WITH A GRUDGE']],
  [/snake|eel|lamprey|leech|lurker/, ['IT\'S ALL TEETH AT ONE END']],
  [/slime|midden|gulper|swarm/, ['NOBODY KNOWS WHAT THAT IS']],
];
const GENERIC = ['LOCAL TROUBLE', 'BAD NEWS ON TWO LEGS', 'STREET MENACE', 'NOT TODAY\'S FRIEND', 'COLLECTING A DEBT'];
// The heat action's names, one a blow
export const HEAT_MOVES = ['THE KERBSIDE FAREWELL', 'RENT IS DUE', 'LAST ORDERS', 'GUTTER BALLAD', 'NO RECEIPT', 'CLOSING TIME', 'THE LONG GOODBYE'];

const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
function titleOf(b) {
  for (const [re, ts] of TITLES) if (re.test(b.tp || '')) return ts[hash(b.id || b.n) % ts.length];
  return GENERIC[hash(b.id || b.n) % GENERIC.length];
}

let root = null, heatEl = null, comboEl = null, heat = 0, combo = 0, best = 0, armed = false, onHeat = null;
let seen = new Map();       // enemy id -> { at, st, tg }
let fight = null;           // { t0, downs, lastLive }
let lastCard = -1e9, overT = 0;

function build(host) {
  if (CSS && !document.getElementById('street-panache-css')) {
    const s = document.createElement('style'); s.id = 'street-panache-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  root = document.createElement('div');
  root.className = 'sp-root';
  root.setAttribute('aria-hidden', 'true');
  root.innerHTML = '<div class="sp-card"><b class="sp-card-n"></b><i class="sp-card-t"></i><span class="sp-card-x"></span></div>'
    + '<div class="sp-over"><b>FIGHT OVER</b><span></span></div>';
  (host || document.body).appendChild(root);
}
// The view the card and the stamp are drawn in (foot-combat.js hands over the one it's mounted in).
export function panacheHost(host) {
  if (!root) build(host);
  else if (host && root.parentNode !== host) host.appendChild(root);
}
// The heat bar and the combo live in the HUD (foot-combat.js puts its elements here)
export function panacheHeatBar(el, fire, combo = null) { heatEl = el; onHeat = fire; if (combo) comboEl = combo; paintHeat(); showCombo(); }
export const panacheHeatFull = () => heat >= HEAT.full;
function paintHeat() {
  if (!heatEl) return;
  heatEl.style.setProperty('--heat', String(Math.min(1, heat / HEAT.full)));
  heatEl.classList.toggle('full', heat >= HEAT.full);
  heatEl.classList.toggle('armed', armed);
  // full, the Power key is the heat action (foot-combat.css #foot-combat.heat-full)
  heatEl.closest('#foot-combat')?.classList.toggle('heat-full', heat >= HEAT.full);
}
function bump(n) { heat = Math.max(0, Math.min(HEAT.full, heat + n)); paintHeat(); }
function pop(el) { el.classList.remove('go'); void el.offsetWidth; el.classList.add('go'); }

// The HEAT ACTION was taken (foot-combat.js sends \`pow\`): the next blow that lands is the move.
export function panacheHeatFire() { if (heat < HEAT.full) return false; armed = true; heat = 0; paintHeat(); return true; }

// Each push of the enemies near you.
export function panacheFoes(foes, host) {
  if (!root) build(host);
  const now = performance.now(), list = (foes || []).map((f) => f && f.b).filter(Boolean);
  // a gang that's just seen you: its card, the leader's name (once in CARD_GAP_MS)
  const fresh = list.filter((b) => b.st === 'spotted' && seen.get(b.id)?.st !== 'spotted' && seen.get(b.id)?.st !== 'engaged');
  if (fresh.length && now - lastCard > CARD_GAP_MS) {
    const lead = fresh.find((b) => b.ld) || fresh.reduce((a, b) => ((b.hm || 0) > (a.hm || 0) ? b : a));
    const others = list.filter((b) => b !== lead && (b.st === 'spotted' || b.st === 'engaged')).length;
    card(lead, others);
    lastCard = now;
  }
  // your blows and misses: a new beat on one that's fighting you
  for (const b of list) {
    const was = seen.get(b.id);
    if (was && b.at && b.at !== was.at && (b.tg || was.tg)) {
      if (b.c === 'hit') { combo++; best = Math.max(best, combo); bump(HEAT.hit + (b.cr ? HEAT.crit : 0)); showCombo();
        if (armed) { armed = false; paintHeat(); onHeat?.(HEAT_MOVES[hash(b.id + b.at) % HEAT_MOVES.length]); } }
      else if (b.c === 'dodge') { combo = 0; showCombo(); }
    }
    if (b.st === 'dead' && was && was.st !== 'dead' && (was.tg || b.tg) && fight) fight.downs++;
    seen.set(b.id, { at: b.at, st: b.st, tg: b.tg });
  }
  // the fight: on while anything's on you, over OVER_WAIT_MS after the last of them
  const live = list.some((b) => b.st !== 'dead' && (b.tg || b.st === 'engaged'));
  if (live) { if (!fight) fight = { t0: now, downs: 0, lastLive: now }; fight.lastLive = now; }
  else if (fight && now - fight.lastLive > OVER_WAIT_MS) { if (fight.downs > 0) over(fight, now); fight = null; combo = 0; best = 0; showCombo(); }
}
// You were hit, or you slipped a swing.
export function panacheHurt() { combo = 0; showCombo(); bump(HEAT.hurt); }
export function panacheSlip() { bump(HEAT.slip); }

function card(b, others) {
  const el = root.querySelector('.sp-card');
  el.querySelector('.sp-card-n').textContent = String(b.n || '').toUpperCase();
  el.querySelector('.sp-card-t').textContent = titleOf(b);
  el.querySelector('.sp-card-x').textContent = others > 0 ? `AND ${others} MORE` : '';
  pop(el);
  clearTimeout(card.t); card.t = setTimeout(() => el.classList.remove('go'), CARD_MS);
}
function showCombo() {
  if (!comboEl) return;
  comboEl.classList.toggle('on', combo >= 2);
  if (combo >= 2) { comboEl.querySelector('b').textContent = String(combo); pop(comboEl); }
}
function over(F, now) {
  const el = root.querySelector('.sp-over'), s = Math.round((F.lastLive - F.t0) / 1000);
  el.querySelector('span').textContent = `PUT DOWN ${F.downs}  ·  ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}  ·  BEST COMBO ${best}`;
  pop(el);
  clearTimeout(overT); overT = setTimeout(() => el.classList.remove('go'), OVER_MS);
}
export function panacheReset() { heat = 0; combo = 0; best = 0; armed = false; fight = null; seen = new Map(); paintHeat(); showCombo(); }
