// FOOT COMBAT: the fight panel in GLASS. It shows when an enemy has seen you or is fighting you (plugins/streetfoes
// sends street_foes), and every button is a verb you could type: `fight <stance>`, `attack`, `pow`, `dodge`, `brace`,
// `flee`, `stop`. It decides nothing; the server does (docs/combat.md).
//
// ONE PANEL, INSIDE THE VIEW (docs/proposals/fight-timeline.md). It's mounted in the view it belongs to (.fl-root,
// which clips it), never fixed to the window, so it can't cover the sidebar, the log or the input in either skin; the
// panache (street-panache.js) goes in with it; the damage is drawn on the fight overlay (fight-fx.js drawCaption). From the top:
//   THE TAPE. A strip with NOW at the left. You (yellow) and each enemy (red) ride toward it, off the server's
//     `fight_beat` (combat.js beatTape): every time on it is one the server will keep. The one acting next is the
//     largest; your token is lit while there's still time to choose.
//   THE ENEMY. Name, health, what you're aiming at and its odds (fight-feel.js fightPanel), and your stance as a badge
//     that opens the stance row. The stance's colour is on the badge, not round the view.
//   YOUR TURN. Attack, Power, Dodge, Brace as keycaps, the one your next beat will do lit (the action slot), the
//     shared move cooldown swept across them; Flee and Stop beside them. Full heat turns Power into the HEAT ACTION.
//   HEAT AND COMBO under the keys (street-panache.js fills them).
// A phone (the compact flag) keeps the tape, the enemy and three keys.
//
// THE BELT. Up to four things that help mid-fight (the inventory's `fight`: hp, sta or both, inventory.js
// fightUse) hang as small keycaps off the panel's right edge, keys 1 to 4. A press is `use <item id>`; the
// count dropping on the next inventory is the answer, and then the 12 s take cooldown sweeps the belt
// (combat.js takeInFight). No count drop means refused, and the slot shakes. Nothing to take, no belt.
//
// WHAT YOU DID, AND WHAT IT DID. A press lights its button at once (`sent`); the server's answer either confirms it
// (a `fight_beat` with `chose`, or `act` on a combat line: a dodge on, a stance taken) or, with no answer inside
// CONFIRM_MS, the button shakes (refused: the reason is in the text pane).
import { loadCss } from '../../../shared/dom.js';
import { sendCmd } from '../net.js';
import { fightLockToken, fightFeelPress, fightFeelTape, fightPanel, fightFeelAim } from './fight-feel.js';
import { getEquipInventory, refreshInventory } from './inventory-state.js';
import { panacheFoes, panacheHeatBar, panacheHeatFire, panacheHeatFull, panacheHost, panacheHurt, panacheSlip, panacheReset } from './street-panache.js';
import { WINDUP_MS } from '../../../shared/fight-beat.js';
import { pressed } from '../../../shared/keybinds.js';

const CSS = await loadCss(new URL('./foot-combat.css', import.meta.url));
const STANCES = ['berserk', 'aggressive', 'normal', 'cautious', 'pacifist'];
const STANCE_CD_MS = 60_000;   // plugins/weapon cmdFight's cooldown
const MOVE_CD_MS = 10_000;     // combat.js COOLDOWNS.combat_move, shared by pow, dodge and brace
const CONFIRM_MS = 1200;       // a press with no answer by then was refused
const TAKE_CD_MS = 12_000;     // combat.js COOLDOWNS.use_item: one thing taken per this long in a fight
const BELT_MAX = 4;
const TAPE_MS = 7000;          // how far ahead the tape looks: a slow stance's cycle and a power swing's fit on it
const NARROW_PX = 720;         // a view narrower than this stacks the panel (foot-combat.css, osiris.css .narrow)
const TAPE_STALE_MS = 15000;   // a tape nobody's updated in that long is a fight that ended without telling us
const ACT_SHORT = { attack: 'ATK', pow: 'POW', dodge: 'DGE', brace: 'BRC' };
// heavy and guard are another player's next act (PvP); an enemy's is swing, wait, dazed or down
const INTENT_MARK = { swing: '!', heavy: '!!', guard: '▣', wait: '…', dazed: '✶', down: '×' };

let root = null, stanceAt = 0, fleeUntil = 0, fleeMs = 0, last = null;
let moveAt = 0, armed = null, pending = null, raf = 0;   // armed: { act, until }: a dodge or brace window that's up
let takeAt = 0, beltAsked = false, stancesOpen = false;
let tape = null;               // the last fight_beat, its times moved onto this clock: { you, foes, heard }
const toks = new Map();        // fighter id -> its token on the tape

function build() {
  if (!document.getElementById('foot-combat-css')) {
    const s = document.createElement('style'); s.id = 'foot-combat-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  root = document.createElement('div');
  root.id = 'foot-combat';
  root.hidden = true;
  root.innerHTML = `
    <div class="fc-tape" aria-hidden="true"><b class="fc-now">NOW</b><div class="fc-track"></div></div>
    <div class="fc-foe"><span class="fc-name"></span><span class="fc-state"></span>
      <button type="button" class="fc-stance-badge" data-stance-open aria-expanded="false" title="Your stance (click to change it)"></button>
      <div class="fc-hp"><div class="fc-hp-lag"></div><div class="fc-hp-fill"></div></div>
      <span class="fc-aim"></span></div>
    <div class="fc-status" aria-live="polite"></div>
    <div class="fc-stances" role="radiogroup" aria-label="Stance" hidden>${STANCES.map((s) => `<button type="button" role="radio" data-stance="${s}">${s}</button>`).join('')}</div>
    <div class="fc-body"><span class="fc-body-n"></span>
      <button type="button" data-body="loot">Loot</button><button type="button" data-body="butcher">Butcher</button></div>
    <div class="fc-acts">
      <button type="button" data-cmd="attack" class="fc-attack fc-turn">Attack</button>
      <button type="button" data-cmd="pow" class="fc-move fc-turn">Power<i class="fc-cd"></i></button>
      <button type="button" data-cmd="dodge" class="fc-move fc-turn">Dodge<i class="fc-cd"></i></button>
      <button type="button" data-cmd="brace" class="fc-move fc-turn">Brace<i class="fc-cd"></i></button>
      <button type="button" data-cmd="aim" class="fc-move fc-aimkey" title="Call your shot (T)">Aim</button>
      <button type="button" data-cmd="flee" class="fc-flee">Flee<i class="fc-bar"></i></button>
      <button type="button" data-cmd="stop" class="fc-stop">Stop</button>
    </div>
    <div class="fc-heat-row"><div class="fc-heat" title="Heat: land blows and slip swings to fill it"></div>
      <span class="fc-combo" aria-hidden="true"><b></b> HITS</span></div>
    <div class="fc-belt" role="toolbar" aria-label="Quick items"></div>`;
  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.take) { take(b); return; }
    if (b.dataset.stanceOpen != null) { stancesOpen = !stancesOpen; paint(); return; }
    if (b.dataset.body) { const d = body(); if (d) sendCmd(`${b.dataset.body} ${d.body}`); return; }
    if (b.dataset.stance) { press(b, 'stance'); stancesOpen = false; sendCmd(`fight ${b.dataset.stance}`); return; }
    const c = b.dataset.cmd;
    // the called shot: the part picker on the enemy you're locked on to (fight-feel.js, as T); with nobody locked (a
    // room, another player) the verb lists what they present, in the text pane
    if (c === 'aim') { if (!fightFeelAim()) sendCmd('aim'); return; }
    press(b, c);
    if (c === 'attack') { const f = target(); fightFeelPress(); sendCmd(f ? `attack ${f.id || f.n}` : 'attack'); return; }   // by its id: two of a name are two enemies
    // full heat: Power is the heat action, and the blow after it is the move (street-panache.js)
    if (c === 'pow' && panacheHeatFull()) panacheHeatFire();
    sendCmd(c);
  });
  // keep keystrokes in the walk: the buttons never hold focus
  root.addEventListener('mousedown', (ev) => ev.preventDefault());
  // 1 to 4 take from the belt while the HUD is up; never while typing
  document.addEventListener('keydown', (ev) => {
    if (!root || root.hidden || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.target?.closest?.('input, textarea, [contenteditable="true"]')) return;
    const n = [1, 2, 3, 4].find((i) => pressed(ev, 'fight.belt' + i));   // 1 to 4 unless moved (Settings → Controls)
    const b = n && root.querySelector(`.fc-belt [data-slot="${n}"]`);
    if (b) { ev.preventDefault(); take(b); }
  });
  panacheHeatBar(root.querySelector('.fc-heat'), (move) => {
    import('./street-comic.js').then((m) => m.streetComicWant('heat', move)).catch(() => {});
  }, root.querySelector('.fc-combo'));
}

// The view the panel goes in: the GLASS view's root. None (text, a seat): no panel; the text
// tape over the input says what's coming instead (js/fight-tape.js).
function viewHost() {
  const v = document.querySelector('.fl-root');
  return v && v.isConnected && v.clientWidth > 0 ? v : null;
}
function mount() {
  const host = viewHost();
  if (!host) return false;
  if (root.parentNode !== host) host.appendChild(root);
  root.classList.toggle('narrow', host.clientWidth < NARROW_PX);
  panacheHost(host);
  return true;
}

// A press: lit at once, then confirmed by the server's answer or shaken as refused.
function press(b, act) {
  b.classList.remove('refused', 'sent'); void b.offsetWidth; b.classList.add('sent');
  // attack, flee and stop answer with ordinary lines; the choices and the stance wait for theirs
  if (act !== 'pow' && act !== 'dodge' && act !== 'brace' && act !== 'stance') { setTimeout(() => b.classList.remove('sent'), 300); return; }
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

// The enemy that matters: the one fighting you, else the nearest that has seen you.
function target() {
  // the enemy you've locked on to first (fight-feel.js: Tab moves it)
  const lock = fightLockToken(), locked = lock && (last?.foes || []).find((f) => f.t === lock && f.b && f.b.st !== 'dead');
  if (locked) return locked.b;
  const foes = (last?.foes || []).map((f) => f.b).filter((b) => b && b.st !== 'dead');
  return foes.find((b) => b.tg) || foes.find((b) => b.st === 'spotted' || b.st === 'engaged') || tapeFoe();
}
// IN A ROOM (docs/proposals/fight-timeline.md "Rooms") no street record says who's on you: a room's enemies come from
// the zone's own tick, and plugins/streetfoes places nobody indoors. The tape lists everyone on you with their health,
// so the panel's enemy is built from it: the one you're fighting, else the one acting next.
function tapeFoe() {
  const live = tape && Date.now() - tape.heard < TAPE_STALE_MS ? tape.foes : null;
  const f = live && (live.find((q) => q.on && q.intent !== 'down') || live.find((q) => q.intent !== 'down'));
  // a person (np) is named by their name, which is theirs alone; an enemy by its id, since two of a name are two enemies
  return f ? { id: f.np ? null : f.id, n: f.name, hp: f.hp ?? 1, hm: f.hm ?? 1, st: 'engaged', tg: 1, tape: true } : null;
}

// A body you're stood by (plugins/streetfoes: `near` within its BODY_M, `body` its corpse's id), when nothing's on you.
function body() {
  return (last?.foes || []).map((f) => f.b).find((b) => b && b.st === 'dead' && b.body && b.near) || null;
}

// ── THE BELT ────────────────────────────────────────────────────────────────────────────────────────────────────────
function beltItems() {
  const by = new Map();
  for (const it of getEquipInventory()) {
    if (!it.fight || it.is_equipped) continue;
    const k = it.item_id || it.name, was = by.get(k);
    if (was) was.n += it.quantity || 1;
    else by.set(k, { id: it.item_id, name: it.name, fight: it.fight, n: it.quantity || 1 });
  }
  const order = { both: 0, hp: 1, sta: 2 };
  return [...by.values()].sort((a, b) => order[a.fight] - order[b.fight] || a.name.localeCompare(b.name)).slice(0, BELT_MAX);
}
const short = (name) => String(name).replace(/^(can|bottle|tin|pack|box|pen) of /i, '').split(/[\s-]+/)[0].slice(0, 8);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function paintBelt() {
  const el = root?.querySelector('.fc-belt');
  if (!el) return;
  const items = beltItems();
  el.hidden = !items.length;
  el.innerHTML = items.map((it, i) => `<button type="button" class="fc-take ${it.fight}" data-take="${it.id}" data-slot="${i + 1}"
    title="${esc(it.name)} (${it.fight === 'sta' ? 'stamina' : it.fight === 'hp' ? 'health' : 'health and stamina'})"
    aria-label="${esc(it.name)}, ${it.n} left, key ${i + 1}"><b class="fc-take-k">${i + 1}</b><span>${esc(short(it.name))}</span><b class="fc-take-n">${it.n}</b><i class="fc-cd"></i></button>`).join('');
}
async function take(b) {
  if (Date.now() - takeAt < TAKE_CD_MS) { b.classList.remove('refused'); void b.offsetWidth; b.classList.add('refused'); status('NOT YET', 'bad'); return; }
  const id = b.dataset.take, before = beltItems().find((x) => x.id === id)?.n || 0;
  b.classList.add('sent');
  sendCmd(`use ${id}`);
  await new Promise((r) => setTimeout(r, 700));
  await refreshInventory();
  const after = beltItems().find((x) => x.id === id)?.n || 0;
  paintBelt();
  const now = root?.querySelector(`.fc-belt [data-take="${id}"]`);
  if (after < before) { takeAt = Date.now(); status('TAKEN', 'go'); tickBars(); }
  else if (now) { now.classList.remove('sent'); void now.offsetWidth; now.classList.add('refused'); status('NOT YET', 'bad'); }
}

let hpWas = null;
function paint() {
  if (!root) return;
  const f = target(), player = last?.player, d = f ? null : body();
  root.hidden = (!f && !d) || !!player?.dead || !mount();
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
  // the stance: a badge in its colour, and the row it opens
  const now = Date.now(), cd = now - stanceAt < STANCE_CD_MS, cur = STANCES.includes(player?.combat_stance) ? player.combat_stance : 'normal';
  const badge = root.querySelector('.fc-stance-badge');
  badge.textContent = cur; badge.dataset.stance = cur; badge.setAttribute('aria-expanded', stancesOpen ? 'true' : 'false');
  root.querySelector('.fc-stances').hidden = !stancesOpen;
  for (const b of root.querySelectorAll('[data-stance]:not(.fc-stance-badge)')) {
    const on = b.dataset.stance === cur;
    b.classList.toggle('on', on); b.setAttribute('aria-checked', on ? 'true' : 'false');
    b.disabled = cd && !on;
  }
  tickBars();
}

// ── THE TAPE ────────────────────────────────────────────────────────────────────────────────────────────────────────
// One token per fighter, reused by id, placed by how long until it acts (left is now). Nothing here guesses: a token
// with no time from the server isn't drawn.
function paintTape(now) {
  const track = root.querySelector('.fc-track');
  const live = tape && now - tape.heard < TAPE_STALE_MS ? tape : null;
  const rows = [];
  if (live) {
    rows.push({ id: '@you', you: true, at: live.you.at, label: ACT_SHORT[live.you.act] || 'ATK', mark: '', intent: 'you' });
    for (const f of live.foes) rows.push({ id: f.id, at: f.at, label: String(f.name || '').split(/\s+/).pop().slice(0, 8), mark: INTENT_MARK[f.intent] || '', intent: f.intent, on: f.on });
  }
  // the one acting next: the soonest of you and whatever's swinging
  const acting = rows.filter((r) => r.you || r.intent === 'swing' || r.intent === 'heavy' || r.intent === 'guard').sort((a, b) => a.at - b.at)[0];
  // the next blow on you is a heavy one (combat.js heavyNext): Brace and Dodge light as the answer, and the lamp says so
  const blow = rows.filter((r) => !r.you && (r.intent === 'swing' || r.intent === 'heavy')).sort((a, b) => a.at - b.at)[0];
  const heavy = blow?.intent === 'heavy';
  if (heavy !== root.classList.contains('heavy-next')) {
    root.classList.toggle('heavy-next', heavy);
    if (heavy) status('HEAVY BLOW COMING', 'warn');
  }
  const seen = new Set();
  for (const r of rows) {
    seen.add(r.id);
    let el = toks.get(r.id);
    if (!el) { el = document.createElement('span'); el.innerHTML = '<i></i><b></b>'; track.appendChild(el); toks.set(r.id, el); }
    const left = Math.max(0, Math.min(1, (r.at - now) / TAPE_MS));
    el.className = `fc-tok ${r.you ? 'you' : 'foe'} i-${r.intent}${r === acting ? ' next' : ''}${r.on ? ' on' : ''}`
      + (r.you && r.at - now > WINDUP_MS ? ' choose' : '');
    el.style.left = `${(left * 100).toFixed(2)}%`;
    const i = el.firstChild, b = el.lastChild;
    if (i.textContent !== r.mark) i.textContent = r.mark;
    if (b.textContent !== r.label) b.textContent = r.label;
  }
  for (const [id, el] of toks) if (!seen.has(id)) { el.remove(); toks.delete(id); }
  return !!live;
}

// Countdowns: the tape, the flee wait, a dodge or brace window, the move cooldown.
function tickBars() {
  if (!root) return;
  // a room's fight ends with its tape (an empty one, or none for TAPE_STALE_MS): nothing left to show
  if (!root.hidden && !target() && !body()) { paint(); return; }
  const now = Date.now();
  const tapeOn = paintTape(now);
  const bar = root.querySelector('.fc-bar'), left = fleeUntil - now;
  bar.style.width = left > 0 ? `${(100 * (1 - left / fleeMs)).toFixed(1)}%` : '0';
  const cdLeft = Math.max(0, MOVE_CD_MS - (now - moveAt));
  if (armed && now > armed.until) armed = null;
  const slot = tape?.you?.act || 'attack';
  for (const b of root.querySelectorAll('.fc-turn')) {
    const act = b.dataset.cmd, isArmed = armed?.act === act, isSlot = slot === act;
    b.classList.toggle('slot', isSlot);
    b.classList.toggle('armed', isArmed);
    // a heavy coming and you've not answered it yet: Brace and Dodge are the answer
    b.classList.toggle('answer', root.classList.contains('heavy-next') && (act === 'brace' || act === 'dodge') && !armed && slot !== 'brace' && slot !== 'dodge');
    if (!b.classList.contains('fc-move')) continue;
    b.classList.toggle('cooling', cdLeft > 0 && !isArmed);
    b.querySelector('.fc-cd').style.width = cdLeft > 0 && !isArmed ? `${(100 * cdLeft / MOVE_CD_MS).toFixed(1)}%` : '0';
  }
  // what you're aiming at and its odds, or that it's dazed (fight-feel.js fightPanel)
  const P = root.hidden ? null : fightPanel();
  const aim = root.querySelector('.fc-aim'), said = !P ? '' : P.dazed ? 'Dazed' : `${P.aim}${P.odds == null ? '' : ` ${P.odds}%`}`;
  if (aim.textContent !== said) aim.textContent = said;
  aim.classList.toggle('dazed', !!P?.dazed);
  const takeLeft = Math.max(0, TAKE_CD_MS - (now - takeAt));
  for (const b of root.querySelectorAll('.fc-take')) {
    b.classList.toggle('cooling', takeLeft > 0);
    b.querySelector('.fc-cd').style.width = takeLeft > 0 ? `${(100 * takeLeft / TAKE_CD_MS).toFixed(1)}%` : '0';
  }
  const busy = !root.hidden && (tapeOn || P?.mine != null || P?.theirs != null || left > 0 || cdLeft > 0 || takeLeft > 0 || armed);
  if (busy && !raf) raf = requestAnimationFrame(() => { raf = 0; tickBars(); });
}

export function footCombatUpdate(foes, player) {
  if (!root) build();
  last = { foes: foes || [], player };
  panacheFoes(last.foes, viewHost());
  paint();
  // the belt fills from one silent inventory fetch when the HUD first comes up in a fight
  if (!root.hidden && !beltAsked) { beltAsked = true; paintBelt(); refreshInventory().then(paintBelt).catch(() => {}); }
}

// A combat line: what it armed, the blow it carries, the flee countdown (plugins/weapon).
export function footCombatMsg(msg, player) {
  if (last) last.player = player;
  if (!root) return;
  const now = Date.now();
  if (msg?.act) {
    confirm(msg.act);
    // breaking away on foot (plugins/weapon cmdFlee): looking for the gap, no gap this time, out, or given up
    if (msg.act === 'flee' && msg.progressMs) {
      fleeMs = msg.progressMs; fleeUntil = now + fleeMs;
      const no = /flee-fail/.test(msg.message || '');
      status(no ? 'NO WAY OUT YET' : 'BREAKING AWAY', no ? 'bad' : 'go');
    } else if (msg.act === 'free' || msg.act === 'stay') fleeUntil = 0;
    // a dodge or a brace taken on the beat (combat.js takeBeatAct): its window, and the move cooldown starts
    if (msg.act === 'dodge') { moveAt = now; armed = { act: 'dodge', until: now + (msg.progressMs || 5000) }; status('DODGING', 'go'); }
    else if (msg.act === 'brace') { moveAt = now; armed = { act: 'brace', until: now + (msg.progressMs || 5000) }; status('BRACED', 'go'); }
    else if (msg.act === 'stance') { stanceAt = now; status(`STANCE: ${String(msg.player_update?.combat_stance || player?.combat_stance || '').toUpperCase()}`, 'go'); }
  } else if (msg?.progressMs && /flee|break/i.test(msg.message || '')) {
    fleeMs = msg.progressMs; fleeUntil = now + fleeMs;
    status('BREAKING AWAY', 'go');
  } else if (msg && 'dmg' in msg && msg.power) moveAt = now;   // a power swing spent the move (combat.js takeBeatAct)
  paint();
}

// The tape (a `fight_beat`, combat.js beatTape): who acts next and when, on this clock. With `chose`, it's the answer
// to a choice for your next turn (plugins/weapon pow/dodge/brace): the key lights and the status says what's coming.
const CHOSE_SAYS = { pow: 'NEXT: POWER SWING', dodge: 'NEXT: DODGE', brace: 'NEXT: BRACE', attack: 'NEXT: ATTACK' };
export function footCombatBeat(msg, player = null) {
  if (!root) build();
  // in a room no street record brings you along, so the tape does (the stance badge reads you)
  if (player) last = last ? { ...last, player } : { foes: [], player };
  const skew = Date.now() - (msg.now || Date.now());
  tape = msg?.foes?.length
    ? { you: { ...msg.you, at: (msg.you?.at || 0) + skew }, foes: msg.foes.map((f) => ({ ...f, at: (f.at || 0) + skew })), heard: Date.now() }
    : null;
  // your next blow, for your wind-up (fight-feel.js): it starts off this time, not a guess
  fightFeelTape(tape ? tape.you : null);
  if (msg.chose) { confirm(msg.chose); status(CHOSE_SAYS[msg.chose] || 'NEXT TURN', 'go'); }
  paint();
}

export function footCombatHide() {
  if (root) root.hidden = true;
  if (root) root.classList.remove('heavy-next');
  last = null; armed = null; hpWas = null; beltAsked = false; tape = null; stancesOpen = false; panacheReset();
}
// your own beats, for the heat and the combo: struck, or a swing slipped
export function footCombatHurt(msg) {
  panacheHurt();
  if (armed?.act === 'dodge' || armed?.act === 'brace') armed = null;
}
export function footCombatSlip() {
  panacheSlip();
  if (armed?.act === 'dodge' || armed?.act === 'brace') armed = null;
}
