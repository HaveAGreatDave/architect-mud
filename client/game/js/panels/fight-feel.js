// FIGHT FEEL: what a street fight on foot looks like from behind your own eyes (2026-12-09). Four things, drawn on
// one 2-D overlay over GLASS in the comic manner, and the timing of the fifth, your own body's swing:
//
// 1. THE LOCK. One enemy is yours: the one you're fighting, as the server has it (`me`), or the one that's on you (`mn`).
//    Tab (Shift+Tab back) turns on another: it's your target on the server too, and it's the one that comes to you. GLASS
//    draws a ring at its feet that fills red toward its next swing (fightLockRing); its name, health, the aim and both
//    swings are on the panel (fightPanel, foot-combat.js). The camera keeps it in front of you, so A and D circle it;
//    turn the view yourself and it lets you, for CAM_REST_MS.
// 2. YOUR SWING. Your own body throws it, in GLASS: no fists are drawn here (they were, until 2026-12-12). A swing
//    winds up BEFORE the server's answer, off the beat it predicts (client/shared/fight-beat.js) or the press
//    (fightWindAt: freelook-view.js holds your attack clip at its load), and the answer throws it. Your arm is solved
//    onto the locked enemy and lands at the clip's contact (fight-strike.js); this overlay holds the picture for the
//    hitstop and inks the impact then, not when the answer came.
// 3. WHOSE BLOW. Yours are yellow, theirs are red, everywhere. A blow you land bursts yellow on the enemy with a
//    sound word; a blow on you bursts red on the side it came from, and only that edge of the view goes red.
// 4. THE TELL. An enemy's next swing is known (plugins/streetfoes `nx`, freelook-view.js `nxL`), so a red "!" grows
//    over its head for TELL_MS before it lands, or at the edge of the screen when it's behind you.
//
// 5. CALLED SHOTS. T opens the part picker on the lock (a comic panel of its body, VATS-style but in real time: the fight
//    goes on). Each part shows the chance a swing lands THERE with that aim, from the server's own sums (plugins/injury
//    `aimodds`), and what wounding it does: DAZE the head, CRIPPLE a leg, WEAKEN an arm. Click one (or its number) to
//    send `aim <part>`; Centre mass is `aim auto`. The panel keeps the aim, and your fist goes for that part.
//
// It decides nothing: the server rolls every blow, and a predicted wind-up the server doesn't answer just relaxes.
import { prefersReducedMotion } from '../../../shared/settings.js';
import { drawHitWord, HIT_MS, drawImpact, impactMs, impactDots, drawCaption, captionMs, PAL } from './fight-fx.js';
// the network is loaded when a command is sent, not with this module, as freelook-view.js does: the smokes load this
// under Node, where net.js can't resolve
const sendCmd = (c) => import('../net.js').then((m) => m.sendCmd(c)).catch(() => {});
const sendCmdSilent = (c) => import('../net.js').then((m) => m.sendCmdSilent(c)).catch(() => {});
import { swingMsFor, WINDUP_MS, ENEMY_BEAT_MS } from '../../../shared/fight-beat.js';
import { loadCss } from '../../../shared/dom.js';
import { keyFor } from '../../../shared/keybinds.js';

const CSS = await loadCss(new URL('./fight-feel.css', import.meta.url));
import { m2t } from '../../../shared/world-scale.js';
import { planBlow, fx3dPush } from './fight-fx3d.js';   // what the blow throws into the street (docs/proposals/fight-fx-3d.md)

const TELL_MS = 850;                 // how long before an enemy's swing its "!" shows
const YOU = '#ffd23a', THEM = '#ff3b2f', INK = '#111', PAPER = '#f4ecd8';
const WORDS = { hit: ['POW!', 'THUD!', 'WHAM!', 'SMACK!'], crit: ['CRACK!', 'KRAK!', 'THWACK!'], kill: ['K.O.!'],
  miss: ['WHIFF'], hurt: ['OOF!', 'UNGH!', 'WHUMP!'], hurtCrit: ['KRUNCH!', 'GAAH!'], dodge: ['SLIP!'],
  counter: ['COUNTER!'], heavy: ['WHUMPH!', 'KRUMP!'], stagger: ['STAGGER!'], opening: ['OPENING!'] };
const WORD = (px) => `${Math.round(px)}px Bungee, "Arial Black", Impact, sans-serif`;
const TAG = (px) => `${Math.round(px)}px "FC Anton", Impact, sans-serif`;
const ease = { out: (t) => 1 - (1 - t) ** 4, io: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2) };
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const pick = (list, n) => list[Math.abs(n) % list.length];

let tabAt = -1e9;                      // when Tab last moved the lock: it's believed over the server's for TAB_MS
let camSet = null, camRest = 0;        // the heading the lock last left the camera at, and when it may turn it again
const TAB_MS = 1500, CAM_REST_MS = 1500, CAM_DEAD = 4, CAM_RATE = 140;   // degrees, degrees a second
let foes = [], lockT = null, lastFrame = 0, seq = 1;
let swingAt = 0;                       // when your last swing resolved (performance.now), for the next one's wind-up
let wind = 0, windFor = -1;            // when a wind-up began (performance.now), 0 with none; the swing it was predicted off
let land = null;                       // your blow on its way: { at, hit, hard } (fightFeelBeat), till it lands
let bursts = [];                       // { at, x, y, ix, iy, word, own, size, seed } shares of the screen (fight-fx.js)
let captions = [];                     // { at, kind, n, tag, crit, ko, pow, seed, x, y } the damage (fight-fx.js)
let impacts = [];                      // { at, own, ko, seed, x, y, dots } a critical's or a kill's frame (fight-fx.js)
let impactAt = -1e9;                   // when the last impact frame began: they're spaced IMPACT_GAP_MS apart
const IMPACT_GAP_MS = 700;             // never more than one full-picture flash in this long (photosensitivity)
const PART_TAG = { head: 'HEAD', torso: 'BODY', left_arm: 'LEFT ARM', right_arm: 'RIGHT ARM', left_leg: 'LEFT LEG', right_leg: 'RIGHT LEG', feet: 'FEET' };
let hurtSide = null;                   // { at, side: -1|1, crit }
let lastImpact = null;                 // { x, y, at } a share of the screen: the comic panel frames it

let odds = null;                        // the last aim_odds: { id, aim, auto, parts: [{ part, label, hit, land, auto, effect, sev }] }
let aimPart = null;                     // what you're aiming at (null: centre mass)
let picker = null, pickerFor = null, oddsAsked = 0, oddsFor = null, lastHost = null;
export function fightLockToken() { return lockT; }
export function fightLockedFoe() { return live().find((f) => f.t === lockT)?.b || null; }
export function fightLastImpact() { return lastImpact; }
// When your wind-up began (performance.now), or 0: freelook-view.js holds your attack clip at its load from then
export function fightWindAt() { return wind; }
// The part you've called (`aim <part>`), or null for centre mass
export function fightAimPart() { return aimPart; }

// The server's odds (dispatch.js 'aim_odds'): kept for the panel, and the picker repainted if it's open.
export function fightFeelOdds(msg) {
  if (!msg) return;
  aimPart = msg.aim || null;
  odds = msg;
  if (picker) paintPicker();
}
function askOdds() {
  const f = fightLockedFoe();
  if (!f?.id) return;
  oddsAsked = performance.now();
  sendCmdSilent(`aimodds ${f.id}`);
}
const EFFECT_WORD = { daze: 'DAZE', cripple: 'CRIPPLE', weaken: 'WEAKEN', damage: 'DAMAGE' };
const EFFECT_SAYS = { daze: 'It loses its turn', cripple: 'Slows it; maimed, it goes down', weaken: 'It hits worse', damage: 'Just damage' };
// Where each humanoid part sits in the picker's body (a grid area); any other anatomy is listed under it
const BODY = { head: 'h', left_arm: 'la', torso: 't', right_arm: 'ra', left_leg: 'll', right_leg: 'rl', feet: 'f' };
function openPicker() {
  const f = fightLockedFoe();
  if (!f || !lastHost) return;
  if (!picker) {
    picker = document.createElement('div');
    picker.id = 'ff-aim';
    picker.setAttribute('role', 'dialog'); picker.setAttribute('aria-label', 'Call your shot');
    picker.addEventListener('mousedown', (e) => e.preventDefault());
    picker.addEventListener('click', (e) => { const b = e.target.closest('button[data-part]'); if (b) choose(b.dataset.part); });
    lastHost.appendChild(picker);
  }
  pickerFor = lockT;
  paintPicker();
  askOdds();
}
function closePicker() { picker?.remove(); picker = null; pickerFor = null; }
// The fight panel's Aim key (foot-combat.js), as T: the picker opened or shut. False with no enemy locked to pick on.
export function fightFeelAim() {
  if (picker) { closePicker(); return true; }
  if (!fightLockedFoe()) return false;
  openPicker();
  return !!picker;
}
function choose(part) {
  aimPart = part === 'auto' ? null : part;
  sendCmd(`aim ${part === 'auto' ? 'auto' : String(part).replace(/_/g, ' ')}`);
  closePicker();
  setTimeout(askOdds, 250);   // the panel shows the new odds
}
function pickerParts() {
  const f = fightLockedFoe();
  return odds && f && odds.id === f.id ? odds.parts : null;
}
function paintPicker() {
  if (!picker) return;
  const f = fightLockedFoe(), parts = pickerParts() || [];
  const n = (p) => parts.findIndex((q) => q.part === p) + 1;
  const btn = (q) => `<button type="button" data-part="${q.part}" class="ff-part${aimPart === q.part ? ' on' : ''}${q.sev >= 3 ? ' maimed' : q.sev >= 2 ? ' hurt' : ''}"${BODY[q.part] ? ` style="grid-area:${BODY[q.part]}"` : ''}>`
    + `<i>${n(q.part)}</i><b>${q.land}%</b><span>${String(q.label).toUpperCase()}</span><em title="${EFFECT_SAYS[q.effect] || ''}">${EFFECT_WORD[q.effect] || ''}</em></button>`;
  const body = parts.filter((q) => BODY[q.part]), other = parts.filter((q) => !BODY[q.part]);
  picker.innerHTML = `<header><span>CALL YOUR SHOT</span><small>${String(f?.n || '').toUpperCase()}</small></header>`
    + (parts.length ? '' : '<p class="ff-wait">Sizing it up...</p>')
    + `<div class="ff-body">${body.map(btn).join('')}</div>`
    + (other.length ? `<div class="ff-other">${other.map(btn).join('')}</div>` : '')
    + `<button type="button" data-part="auto" class="ff-part ff-auto${aimPart ? '' : ' on'}"><i>0</i><b>${odds && f && odds.id === f.id ? odds.auto : '--'}%</b><span>CENTRE MASS</span><em>ANYWHERE</em></button>`
    + `<footer>% is the chance a swing lands there. The fight doesn't stop. <kbd>T</kbd> closes.</footer>`;
}

const live = () => foes.filter((f) => f && f.b && f.b.st !== 'dead' && (f.b.tg || f.b.st === 'spotted' || f.b.st === 'engaged'));

// The enemies in view (freelook-view.js freelookSetFoes). The lock is the server's: the one you're swinging at, else the
// one that's on you, so the ring, the panel and your fists are always about the same enemy. A Tab stands till it answers.
export function fightFeelFoes(list) {
  foes = list || [];
  const L = live();
  if (lockT && !L.some((f) => f.t === lockT)) lockT = null;
  if (lockT && performance.now() - tabAt < TAB_MS) return;
  lockT = (L.find((f) => f.b.me) || L.find((f) => f.b.mn) || L.find((f) => f.t === lockT) || L.find((f) => f.b.tg) || null)?.t ?? null;
}

// The ring GLASS draws at the lock's feet (windshield.js drawFoeRing): its token, and how far on its next swing is
export function fightLockRing(now) {
  const f = live().find((q) => q.t === lockT);
  return f ? { t: lockT, p: f.b.tg && f.b.nxL ? swingMsLeft(f, now) : 0 } : null;
}
// What the panel shows of the lock: the two swings (0 to 1, null when there's none coming), the aim and its odds, dazed
export function fightPanel(now = performance.now()) {
  const f = live().find((q) => q.t === lockT);
  if (!f) return null;
  const P = pickerParts(), q = aimPart && P ? P.find((x) => x.part === aimPart) : null;
  const pct = aimPart ? q?.land : odds && odds.id === f.b.id ? odds.auto : null;
  return {
    mine: swingAt && f.b.tg ? clamp01((now - swingAt) / swingMsFor(beat.stance, beat.winded)) : null,
    theirs: f.b.tg && f.b.nxL && !f.b.dz ? swingMsLeft(f, now) : null,
    aim: aimPart ? String(q?.label || aimPart.replace(/_/g, ' ')) : 'Centre mass', odds: pct ?? null, dazed: !!f.b.dz,
  };
}
let beat = { stance: 'normal', winded: 1 };

// YOUR NEXT BLOW, OFF THE TAPE (a `fight_beat`, combat.js beatTape, via foot-combat.js): when your beat comes on this
// clock and what it does. The wind-up starts from it (a power swing's sooner: POW_WIND_MS), and only with no tape heard
// lately does the old guess off your last swing stand in. A beat that's a dodge or a brace doesn't wind up at all.
let tapeYou = null;
const TAPE_FRESH_MS = 12000, POW_WIND_MS = 800, WIND_LATE_MS = 600;
export function fightFeelTape(you) {
  const now = performance.now();
  tapeYou = you && you.at ? { at: now + (you.at - Date.now()), act: you.act || 'attack', heard: now } : null;
}

// A press of Attack (foot-combat.js): the wind-up starts now, before the server says anything.
export function fightFeelPress() { windUp(performance.now()); }

function windUp(now) {
  if (!wind && !land) wind = now;
}

// A beat from the server (freelook-view.js freelookCombatBeat). `o.dmg` is your blow's damage (0 a miss), `o.contactMs`
// how long till your body's blow lands (fight-strike.js contactPh).
export function fightFeelBeat(kind, o = {}) {
  const now = performance.now(), n = seq++;
  if (kind === 'swing') {
    swingAt = now;
    if (picker || aimPart) setTimeout(askOdds, 400);   // a wound changes the odds
    const hit = o.dmg == null ? true : o.dmg > 0, lands = now + Math.max(0, o.contactMs || 0);
    wind = 0;
    // a critical gets the impact frame; a kill doesn't (2026-12-18: its comic panel got in the way): the word and the caption carry it
    const f = fightLockedFoe(), part = o.part || aimPart;
    // what it throws into the street goes with it (frame: placed on the one it lands on, when it lands)
    land = { at: lands, hit, hard: !!o.crit && !o.killed, ko: false, seed: n, crit: !!o.crit, killed: !!o.killed, part, guard: o.guard || null, foe: f ? lockT : null };
    const word = o.killed ? pick(WORDS.kill, n) : !hit ? pick(WORDS.miss, n) : o.counter ? WORDS.counter[0] : o.crit ? pick(WORDS.crit, n) : pick(WORDS.hit, n);
    // placed when it lands (frame), on the locked enemy or the middle of the picture
    bursts.push({ at: lands, word, own: true, part, miss: !hit, size: o.killed ? 1.5 : o.crit ? 1.3 : hit ? 1 : 0.6, seed: n, foe: f ? lockT : null, x: 0.5, y: 0.45 });
    // the damage, stamped beside it, with where it landed (a critical or a power swing says so instead; a kill's word
    // already says K.O.). A miss has its word and no number.
    if (hit && (o.dmg != null || o.killed)) captions.push({ at: lands, kind: 'out', n: o.dmg > 0 ? String(o.dmg) : 'KO', crit: !!o.crit, ko: !!o.killed, pow: !!o.pow,
      tag: !o.killed && o.crit ? 'CRITICAL' : !o.killed && o.counter ? 'COUNTER' : !o.killed && o.pow ? 'POWER' : PART_TAG[part] || '', seed: n, foe: f ? lockT : null, part });
  } else if (kind === 'hit' || kind === 'die') {
    hurtSide = { at: now, side: o.side ?? null, crit: !!o.crit || kind === 'die' };
    // its blow's smear, in its colour, from whoever's on you toward you (placed when drawn: drawSmears)
    smears.push({ at: now, own: false, foe: (live().find((f) => f.t === lockT && f.b.tg) || live().find((f) => f.b.tg))?.t || null, side: (n & 1) ? 1 : -1, hard: !!o.crit });
    // a heavy blow taken on your brace: the word is the stagger, yours, since you earned it
    bursts.push(o.staggered ? { at: now, word: WORDS.stagger[0], own: true, size: 1.1, seed: n, x: 0.5, y: 0.34 }
      : { at: now, word: pick(o.crit ? WORDS.hurtCrit : o.heavy ? WORDS.heavy : WORDS.hurt, n), own: false, size: o.crit || o.heavy ? 1.3 : 1, seed: n, hurt: true, x: 0.5, y: 0.42 });
    if (o.dmg > 0) captions.push({ at: now, kind: 'in', n: `-${o.dmg}`, crit: !!o.crit || !!o.heavy, tag: o.crit ? 'CRITICAL' : o.staggered ? 'BRACED' : o.heavy ? 'HEAVY' : 'YOU', seed: n, hurt: true });
    // a critical on you, or your death: the picture's impact frame in their colour, round the middle of the view
    if (o.crit || kind === 'die') impactFrame({ at: now, own: false, ko: kind === 'die', seed: n, hurt: true });
  } else if (kind === 'dodge') {
    // a slip your dodge made: an opening, and your next swing is the counter (combat.js takeOpening)
    bursts.push({ at: now, word: o.opening ? WORDS.opening[0] : WORDS.dodge[0], own: true, size: o.opening ? (o.heavy ? 1.2 : 0.95) : 0.7, seed: n, x: 0.5, y: 0.6 });
  }
}

// ── keys: T opens the part picker; with it open, a number picks a part and Escape shuts it ────────────────────────────
if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => {
  if (performance.now() - lastFrame > 500 || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable)) return;
  const k = keyFor(e, 'fight');   // T unless moved (Settings → Controls); the picker's numbers are its own
  if (k === 't' && fightLockedFoe()) { e.preventDefault(); e.stopPropagation(); if (picker) closePicker(); else openPicker(); return; }
  if (!picker) return;
  const raw = (e.key || '').toLowerCase();
  if (raw === 'escape') { e.preventDefault(); e.stopPropagation(); closePicker(); return; }
  if (/^[0-9]$/.test(raw)) {
    const parts = pickerParts() || [], i = Number(raw);
    const part = i === 0 ? 'auto' : parts[i - 1]?.part;
    if (part) { e.preventDefault(); e.stopPropagation(); choose(part); }
  }
}, true);

// ── keys: Tab moves the lock ────────────────────────────────────────────────────────────────────────────────────────
if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || performance.now() - lastFrame > 500 || e.ctrlKey || e.altKey || e.metaKey) return;
  const a = document.activeElement;
  if (a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && a.value) || a.isContentEditable)) return;
  const L = live();
  if (!L.length) return;
  e.preventDefault(); e.stopPropagation();
  // in order round you, left to right as you look
  const order = L.map((f) => ({ t: f.t, a: f._bear ?? 0 })).sort((p, q) => p.a - q.a);
  const i = order.findIndex((q) => q.t === lockT);
  lockOn(order[(i + (e.shiftKey ? -1 : 1) + order.length) % order.length].t);
}, true);
// The lock moved to `next` (Tab, or a click on it): in the fight already, you turn on it there too (never on one that
// hasn't come at you yet: that would start it)
function lockOn(next) {
  if (next === lockT) return;
  lockT = next; tabAt = performance.now(); camRest = 0;
  const b = live().find((f) => f.t === next)?.b;
  if (b?.tg && b.id) sendCmdSilent(`attack ${b.id}`);
}
// A CLICK ON AN ENEMY TARGETS IT (freelook-view.js: the cursor, or the crosshair under mouse look). `x`, `y` are
// client pixels. True when it hit one, and the click is spent; false, and it goes on to whatever else a click does.
// The box is the one the overlay draws the target marker round, a little wider, and the nearest middle wins.
export function fightFeelPick(x, y) {
  if (!cv || performance.now() - lastFrame > 500) return false;
  const B = cv.getBoundingClientRect(), px = x - B.left, py = y - B.top;
  let best = null, bd = Infinity;
  for (const f of live()) {
    const s = f._scr;
    if (!s) continue;
    const hw = Math.max(18, s.h * 0.34), cx = s.x, cy = s.y + s.h * 0.5;
    if (Math.abs(px - cx) > hw || py < s.y - s.h * 0.12 || py > s.y + s.h * 1.05) continue;
    const d = Math.hypot((px - cx) / hw, (py - cy) / s.h);
    if (d < bd) { bd = d; best = f; }
  }
  if (!best) return false;
  lockOn(best.t);
  return true;
}

// ── the frame ───────────────────────────────────────────────────────────────────────────────────────────────────────
const WIND_MAX_MS = 2400;
let cv = null, lastNow = 0;

// Every frame on foot, straight after GLASS drew (freelook-view.js). `c`:
//   host     the element the overlay sits in (the view's .ws-wrap)
//   cam      the camera the picture was drawn from, as `view` (in third person it stands behind you)
//   view     your own eyes ({ x, y, z, yaw, pitch }, tiles from the window centre gx,gy; yaw in degrees)
//   gx, gy   the window centre in absolute tiles
//   ground   the ground under you (tiles)
//   project  (x, y, z) in window tiles → { x, y } a share of the picture, or null behind the eye
//   where    token → { x, y } absolute tiles where the enemy is drawn this frame, or null (its server spot is used)
//   aim      (yaw, pitch) turns the camera
//   stance   your combat stance
//   winded   your swing's stretch for low stamina (fight-beat.js windedMult)
//   on       false to clear the overlay (not on foot, a cutscene)
//   tape     who's on you off the tape ({ id, name, intent, at } on this clock), or null. One with no street spot (a
//            room's enemy, another player) has its swing called by tapeTell, and the fight counts as on
export function fightFeelFrame(c) {
  const now = performance.now(), dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0;
  lastNow = now;
  const L = live(), engaged = L.some((f) => f.b.tg) || !!c?.tape?.some((f) => f.intent !== 'down');
  if (c) beat = { stance: c.stance, winded: c.winded };
  if (!c || !c.on || !c.host || (!engaged && !wind && !land && !bursts.length && !hurtSide && !smears.length && !captions.length && !impacts.length)) { camSet = null; hide(); return; }
  lastFrame = now;
  if (!cv || cv.parentNode !== c.host) {
    cv?.remove();
    if (!document.getElementById('fight-feel-css')) { const st = document.createElement('style'); st.id = 'fight-feel-css'; st.textContent = CSS; document.head.appendChild(st); }
    cv = document.createElement('canvas');
    cv.className = 'fight-feel';
    Object.assign(cv.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '35' });
    if (getComputedStyle(c.host).position === 'static') c.host.style.position = 'relative';
    c.host.appendChild(cv);
  }
  // at the screen's own pixels, drawn in CSS pixels, so the ink stays crisp (and the comic page prints it sharp)
  const w = cv.clientWidth | 0, h = cv.clientHeight | 0, dpr = Math.min(3, window.devicePixelRatio || 1);
  if (!w || !h) return;
  const W = Math.round(w * dpr), H = Math.round(h * dpr);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const calm = prefersReducedMotion();

  // where each enemy is on the picture, its bearing from you (for Tab's order and the camera) and from the camera (for
  // the arrows at the edge of the screen)
  const v = c.view, e = c.cam || v, gz = c.ground ?? 0;
  const bear = (o, x, y) => wrap(Math.atan2(x - o.x, -(y - o.y)) * 180 / Math.PI - o.yaw);
  for (const f of L) {
    const at = c.where?.(f.t), x = (at ? at.x : f.b.px) - c.gx, y = (at ? at.y : f.b.py) - c.gy;
    f._bear = bear(v, x, y); f._side = bear(e, x, y);
    const foot = c.project(x, y, gz), head = c.project(x, y, gz + m2t(at?.top || 1.85));
    f._abs = { x: x + c.gx, y: y + c.gy, top: at?.top || 1.85 };   // where it stands (absolute tiles), for what a blow throws
    f._scr = foot && head && head.x > 0 && head.x < 1 ? { x: head.x * w, y: head.y * h, h: Math.max(8, (foot.y - head.y) * h) } : null;
  }
  const lock = L.find((f) => f.t === lockT) || null;
  lastHost = c.host;
  if (picker && (!lock || pickerFor !== lockT)) closePicker();
  if (picker && picker.parentNode !== c.host) c.host.appendChild(picker);
  // the odds for the panel's aim line: on a new lock, and every few seconds while you're fighting it
  if (lock && lock.b.id && (oddsFor !== lockT || (engaged && now - oddsAsked > 4000))) { oddsFor = lockT; askOdds(); }

  // your next swing: off the tape, wound up WINDUP_MS before it (POW_WIND_MS for a power swing); with no tape, guessed
  // off your last swing (once a swing: a wind-up that ran out isn't started again off the same one)
  const tY = tapeYou && now - tapeYou.heard < TAPE_FRESH_MS ? tapeYou : null;
  if (engaged && tY) {
    const swings = tY.act === 'attack' || tY.act === 'pow', lead = tY.act === 'pow' ? POW_WIND_MS : WINDUP_MS;
    if (swings && windFor !== tY.at && now > tY.at - lead && now < tY.at + WIND_LATE_MS) { windFor = tY.at; windUp(now); }
  } else if (engaged && swingAt && windFor !== swingAt && now > swingAt + swingMsFor(c.stance, c.winded) - WINDUP_MS) { windFor = swingAt; windUp(now); }
  if (wind && now - wind > WIND_MAX_MS) wind = 0;
  if (!engaged && wind) wind = 0;

  // THE CAMERA KEEPS THE ONE YOU'RE FIGHTING IN FRONT OF YOU, smoothly and all the time, so walking sideways circles it.
  // It used to turn only as each swing wound up, a swerve every five seconds. Turned by hand, it's left alone a while. One
  // behind you isn't swung round to on its own (the arrow points at it); Tab onto it and it is.
  if (camSet != null && Math.abs(wrap(v.yaw - camSet)) > 0.3) camRest = now + CAM_REST_MS;
  let yaw = v.yaw;
  if (lock && lock.b.tg && !calm && c.aim && now > camRest && (Math.abs(lock._bear) < 100 || now - tabAt < 2500)) {
    const off = Math.abs(lock._bear) - CAM_DEAD;
    if (off > 0) { yaw += Math.sign(lock._bear) * Math.min(off * (1 - Math.exp(-dt * 3.5)), CAM_RATE * dt); c.aim(yaw, v.pitch); }
  }
  camSet = yaw;

  if (lock && lock._scr) lockMark(g, lock, now, calm);
  for (const f of L) tell(g, w, h, f, now, f === lock);
  if (c.tape) tapeTell(g, w, h, now, c.tape, L);
  if (lock && !lock._scr) edgeArrow(g, w, h, lock._side, PAPER, '');
  hurtEdge(g, w, h, now, L);
  // your blow landing (fight-strike.js contact): the picture held a moment, inked lines out from where it struck
  if (land && now >= land.at) {
    {
      // the smear: the blow's path as one inked arc in your colour, from your side of the picture to where it landed
      // (past it and across on a miss)
      const to = lock && lock._scr ? partPoint(lock._scr, aimPart) : { x: w * 0.5, y: h * 0.46 };
      const side = (seq & 1) ? 1 : -1;
      smears.push({ at: now, own: true, x0: w * (0.5 + side * 0.16), y0: h * 0.94, x1: land.hit ? to.x : to.x - side * w * 0.12, y1: land.hit ? to.y : to.y - h * 0.06, side, hard: land.hard });
    }
    // and in the street: the blood, the smack, the muzzle flash and the rest, on the one it landed on (fight-fx3d.js)
    const hitF = (land.foe && L.find((q) => q.t === land.foe)) || lock;
    if (hitF && hitF._abs) {
      fx3dPush(planBlow({ t: (performance.timeOrigin || 0) + land.at, foe: [hitF._abs.x, hitF._abs.y], top: hitF._abs.top, ground: gz,
        eye: { x: v.x + c.gx, y: v.y + c.gy, z: v.z, yaw: v.yaw }, guard: land.guard, part: land.part, hit: land.hit, crit: land.crit,
        killed: land.killed, seed: land.seed, calm }));
    }
    if (land.hit) {
      const at = lock && lock._scr ? partPoint(lock._scr, aimPart) : { x: w * 0.5, y: h * 0.46 };
      lastImpact = { x: at.x / w, y: at.y / h, at: now };
      // a critical or a kill: the impact frame, and the picture under it inked (stopFrame)
      if (land.hard) impactFrame({ at: now, own: true, ko: land.ko, seed: land.seed, x: at.x, y: at.y });
    }
    land = null;
  }
  // the frame of a critical or a kill under everything; the smear, the word and the damage over it
  impacts = impacts.filter((f) => now - f.at < impactMs(f));
  for (const f of impacts) {
    if (f.x == null) { const s = hurtSide?.side ?? 0; f.x = w * (0.5 + s * 0.3); f.y = h * 0.45; }
    if (!f.dots || f.dw !== w || f.dh !== h) { f.dots = impactDots(w, h, f.x, f.y, (f.own ? PAL.you : PAL.them).main); f.dw = w; f.dh = h; }
    if (!f.inked) { f.inked = true; if (!calm) stopFrame(c.host, f.ko); }
    drawImpact(g, f, now - f.at, w, h, calm);
  }
  drawSmears(g, w, h, now, L);
  drawBursts(g, w, h, now, L, calm);
  drawCaptions(g, w, h, now, L, calm);
}
// A critical's or a kill's frame, unless one began under IMPACT_GAP_MS ago (then the word and the caption carry it)
function impactFrame(f) {
  if (f.at - impactAt < IMPACT_GAP_MS) return;
  impactAt = f.at; impacts.push(f);
}

function hide() { if (cv) { cv.remove(); cv = null; } closePicker(); }
const wrap = (d) => ((d + 540) % 360) - 180;

function swingMsLeft(f, now) { const left = f.b.nxL - now; return left <= 0 ? 1 : clamp01(1 - left / ENEMY_BEAT_MS); }
// ── the tell: a red "!" growing over an enemy about to swing ────────────────────────────────────────────────────────
function tell(g, w, h, f, now, locked) {
  if (!f.b.tg || !f.b.nxL) return;
  const left = f.b.nxL - now, s = f._scr;
  // one stepping in off the circle for a swing of its own is called before its "!" comes
  if (f.b.as && left > TELL_MS) {
    if (!s) { edgeArrow(g, w, h, f._side, YOU, ''); return; }
    const fs = Math.max(13, Math.min(24, s.h * 0.1));
    g.font = TAG(fs); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 4; g.strokeStyle = INK; g.strokeText('STEPPING IN', s.x, s.y - fs * 1.6); g.fillStyle = YOU; g.fillText('STEPPING IN', s.x, s.y - fs * 1.6);
    return;
  }
  if (left <= 0 || left > TELL_MS) return;
  const p = 1 - left / TELL_MS;
  if (!s) { edgeArrow(g, w, h, f._side, THEM, '!'); return; }
  const R = Math.max(14, s.h * 0.12) * (0.6 + 0.6 * ease.out(p)) * (locked ? 1 : 0.8);
  const y = s.y - R * 1.4;
  burstShape(g, s.x, y, R, 10, 0.6, f.t.length + 3, left < 180 ? '#fff' : THEM, INK);
  g.font = WORD(R * 1.3); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = Math.max(3, R * 0.16); g.strokeStyle = INK; g.strokeText('!', s.x, y + R * 0.06);
  g.fillStyle = left < 180 ? THEM : '#fff'; g.fillText('!', s.x, y + R * 0.06);
}

// The tell for one the overlay can't place (a room's enemy, which has no street spot): its "!" high in the middle of the
// picture with its name under it, over the same TELL_MS. One that is placed has its own tell above it already.
function tapeTell(g, w, h, now, tape, L) {
  // an enemy's swing, or another player's swing or heavy one (PvP; a heavy one shows two)
  const f = tape.filter((q) => (q.intent === 'swing' || q.intent === 'heavy') && !L.some((p) => p.b?.id === q.id)).sort((a, b) => a.at - b.at)[0];
  if (!f) return;
  const left = f.at - now;
  if (left <= 0 || left > TELL_MS) return;
  const p = 1 - left / TELL_MS, R = Math.min(w, h) * 0.05 * (0.6 + 0.6 * ease.out(p)), x = w * 0.5, y = h * 0.16;
  burstShape(g, x, y, R, 10, 0.6, String(f.id).length + 3, left < 180 ? '#fff' : THEM, INK);
  g.font = WORD(R * 1.3); g.textAlign = 'center'; g.textBaseline = 'middle';
  const mark = f.intent === 'heavy' ? '!!' : '!';
  g.lineWidth = Math.max(3, R * 0.16); g.strokeStyle = INK; g.strokeText(mark, x, y + R * 0.06);
  g.fillStyle = left < 180 ? THEM : '#fff'; g.fillText(mark, x, y + R * 0.06);
  const fs = Math.max(12, R * 0.5);
  g.font = TAG(fs); g.lineWidth = 4; g.strokeText(String(f.name || '').toUpperCase(), x, y + R * 1.5);
  g.fillStyle = THEM; g.fillText(String(f.name || '').toUpperCase(), x, y + R * 1.5);
}

// ── the target: corner brackets round the one you're locked on to and its name under its feet, in your colour ─────────
// They snap in from wider when the lock moves (a click or Tab), so you see which one took it.
function lockMark(g, f, now, calm) {
  const s = f._scr, pop = calm ? 0 : clamp01(1 - (now - tabAt) / 260), k = 1 + 0.45 * ease.out(pop);
  const cx = s.x, cy = s.y + s.h * 0.5, hw = Math.max(16, s.h * 0.3) * k, hh = s.h * 0.58 * k, L = Math.max(9, Math.min(hw, hh) * 0.42);
  g.save();
  g.lineCap = 'square'; g.lineJoin = 'miter';
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = cx + sx * hw, y = cy + sy * hh;
    g.beginPath(); g.moveTo(x - sx * L, y); g.lineTo(x, y); g.lineTo(x, y - sy * L);
    g.lineWidth = 6; g.strokeStyle = INK; g.stroke();
    g.lineWidth = 2.5; g.strokeStyle = YOU; g.stroke();
  }
  const name = String(f.b.n || '').toUpperCase();
  if (name) {
    const fs = Math.max(11, Math.min(17, s.h * 0.075)), y = cy + hh + fs * 1.1;
    g.font = TAG(fs); g.textAlign = 'center'; g.textBaseline = 'middle';
    const tw = g.measureText(name).width;
    g.beginPath(); g.moveTo(cx - tw / 2 - fs * 1.2, y); g.lineTo(cx - tw / 2 - fs * 0.55, y - fs * 0.35); g.lineTo(cx - tw / 2 - fs * 0.55, y + fs * 0.35); g.closePath();
    g.fillStyle = YOU; g.fill(); g.lineWidth = 2; g.strokeStyle = INK; g.stroke();
    g.lineWidth = 4; g.strokeStyle = INK; g.strokeText(name, cx, y);
    g.fillStyle = YOU; g.fillText(name, cx, y);
  }
  g.restore();
}

// an arrow at the edge of the picture toward something off it
function edgeArrow(g, w, h, bear, col, mark) {
  const side = bear < 0 ? -1 : 1, x = side < 0 ? 34 : w - 34, y = h * 0.45;
  g.save(); g.translate(x, y); g.scale(side, 1);
  g.beginPath(); g.moveTo(16, 0); g.lineTo(-10, -16); g.lineTo(-4, 0); g.lineTo(-10, 16); g.closePath();
  g.fillStyle = col; g.fill(); g.strokeStyle = INK; g.lineWidth = 3; g.stroke();
  g.restore();
  if (mark) { g.font = WORD(22); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = INK; g.strokeText(mark, x, y - 30); g.fillStyle = col; g.fillText(mark, x, y - 30); }
}

// Where on the locked enemy's frame a called part is (its screen box: x centre, y top, h height)
const PART_AT = { head: [0, 0.08], torso: [0, 0.32], left_arm: [0.22, 0.3], right_arm: [-0.22, 0.3], left_leg: [0.1, 0.72], right_leg: [-0.1, 0.72], feet: [0, 0.95] };
function partPoint(sc, part) {
  const at = PART_AT[part] || PART_AT.torso;
  return { x: sc.x + at[0] * sc.h, y: sc.y + at[1] * sc.h };
}
// The hitstop, on a critical or a kill (fight-feel.css, on the host): the picture goes to its negative for one beat,
// then to stark ink under the impact frame's halftone, then back.
const NEG_MS = 55;
function stopFrame(host, ko) {
  if (!host) return;
  host.classList.remove('ff-neg', 'ff-ink'); void host.offsetWidth;
  host.classList.add('ff-neg');
  setTimeout(() => { host.classList.remove('ff-neg'); host.classList.add('ff-ink'); }, NEG_MS);
  setTimeout(() => host.classList.remove('ff-ink'), ko ? 330 : 240);
}

// ── blows on you: the edge they came from goes red ──────────────────────────────────────────────────────────────────
function hurtEdge(g, w, h, now, L) {
  if (!hurtSide) return;
  const e = now - hurtSide.at, dur = hurtSide.crit ? 700 : 480;
  if (e > dur) { hurtSide = null; return; }
  // from the side of whoever's on you (the lock if it's fighting you, else the first that is)
  if (hurtSide.side == null) { const by = L.find((f) => f.t === lockT && f.b.tg) || L.find((f) => f.b.tg); hurtSide.side = by ? (Math.abs(by._side) < 25 ? 0 : Math.sign(by._side)) : 0; }
  const a = 1 - e / dur, side = hurtSide.side, d = Math.max(w, h) * (hurtSide.crit ? 0.42 : 0.3);
  const grad = side === 0 ? g.createLinearGradient(0, 0, 0, d) : side < 0 ? g.createLinearGradient(0, 0, d, 0) : g.createLinearGradient(w, 0, w - d, 0);
  grad.addColorStop(0, `rgba(220,20,10,${0.85 * a})`); grad.addColorStop(1, 'rgba(220,20,10,0)');
  g.fillStyle = grad;
  if (side === 0) g.fillRect(0, 0, w, d); else g.fillRect(side < 0 ? 0 : w - d, 0, d, h);
  for (const b of bursts) if (b.hurt && b.at === hurtSide.at) { b.x = side < 0 ? 0.2 : side > 0 ? 0.8 : 0.5; b.y = side === 0 ? 0.22 : 0.42; }
  for (const k of captions) if (k.hurt && k.at === hurtSide.at && k.x == null) { k.x = w * (0.5 + side * 0.24); k.y = h * 0.7; }
}

// ── the smear: a blow's path as one inked arc, on its contact frame (docs/proposals/fight-timeline.md) ──────────────────
// Yours yellow from your side of the picture to where it landed, theirs red from them toward you. A crescent: two curves
// between the same ends, bowed by different amounts, so it's thick in the middle and comes to a point at each end. It's
// gone in SMEAR_MS, wiping from its start toward where it landed.
let smears = [];
const SMEAR_MS = 150;
function drawSmears(g, w, h, now, L) {
  smears = smears.filter((m) => now - m.at < SMEAR_MS);
  for (const m of smears) {
    if (!m.own && m.x0 == null) {
      const f = m.foe && L.find((q) => q.t === m.foe);
      if (f && f._scr) { m.x0 = f._scr.x + m.side * f._scr.h * 0.2; m.y0 = f._scr.y + f._scr.h * 0.3; }
      else { m.x0 = w * (0.5 + m.side * 0.3); m.y0 = h * 0.35; }
      m.x1 = w * (0.5 - m.side * 0.05); m.y1 = h * 0.62;
    }
    const t = (now - m.at) / SMEAR_MS, dx = m.x1 - m.x0, dy = m.y1 - m.y0, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len * m.side, ny = dx / len * m.side, bow = len * (m.hard ? 0.34 : 0.26);
    // the start wipes toward the end as it goes
    const s0 = Math.min(0.9, t * 1.1), sx = m.x0 + dx * s0, sy = m.y0 + dy * s0, mx = (sx + m.x1) / 2, my = (sy + m.y1) / 2;
    const k = 1 - s0;
    g.save();
    g.globalAlpha = 1 - t * t;
    g.beginPath();
    g.moveTo(sx, sy);
    g.quadraticCurveTo(mx + nx * bow * k, my + ny * bow * k, m.x1, m.y1);
    g.quadraticCurveTo(mx + nx * bow * k * 0.45, my + ny * bow * k * 0.45, sx, sy);
    g.closePath();
    g.fillStyle = m.own ? YOU : THEM; g.fill();
    g.lineJoin = 'round'; g.lineWidth = 3; g.strokeStyle = INK; g.stroke();
    g.restore();
  }
}

// ── the sound words: yellow yours, red theirs (fight-fx.js drawHitWord) ────────────────────────────────────────────
// Yours lands on the part it struck (ix,iy) with the word above and beside it; theirs on the side they hit you from.
function drawBursts(g, w, h, now, L, calm) {
  bursts = bursts.filter((b) => now - b.at < HIT_MS);
  for (const b of bursts) {
    const e = now - b.at;
    if (e < 0) continue;
    if (b.foe && !b.placed) {
      const f = L.find((q) => q.t === b.foe);
      if (f && f._scr) { const pt = partPoint(f._scr, b.part); b.ix = pt.x / w; b.iy = pt.y / h; b.x = pt.x / w + 0.04; b.y = (pt.y - f._scr.h * 0.22) / h; }
      b.placed = true;
    }
    drawHitWord(g, { ...b, x: b.x * w, y: b.y * h, ix: (b.ix ?? b.x) * w, iy: (b.iy ?? b.y + 0.04) * h }, e, w, h, calm);
  }
}
// ── the damage, stamped (fight-fx.js drawCaption): yours below and right of the word, theirs low on their side ───
function drawCaptions(g, w, h, now, L, calm) {
  captions = captions.filter((k) => now - k.at < captionMs(k));
  for (const k of captions) {
    const e = now - k.at;
    if (e < 0) continue;
    if (k.x == null && !k.hurt) {
      const f = k.foe && L.find((q) => q.t === k.foe);
      const m = Math.min(w, h) * (k.crit || k.ko ? 1.3 : 1);
      if (f && f._scr) { const pt = partPoint(f._scr, k.part); k.x = pt.x + m * 0.17; k.y = pt.y + m * 0.08; }
      else { k.x = w * 0.5 + m * 0.17; k.y = h * 0.45 + m * 0.1; }
    }
    if (k.x == null) { k.x = w * 0.5; k.y = h * 0.7; }
    drawCaption(g, k, e, w, h, calm);
  }
}
function burstShape(g, x, y, R, n, inner, seed, fill, ink, core) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = i / (n * 2) * Math.PI * 2, j = ((seed * 31 + i * 17) % 11) / 11;
    const r = i % 2 ? R * inner * (0.85 + j * 0.25) : R * (0.85 + j * 0.3);
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (i) g.lineTo(px, py); else g.moveTo(px, py);
  }
  g.closePath(); g.fillStyle = fill; g.fill(); g.lineWidth = Math.max(3, R * 0.07); g.strokeStyle = ink; g.stroke();
  if (core) { g.beginPath(); g.arc(x, y, R * inner * 0.6, 0, Math.PI * 2); g.fillStyle = core; g.globalAlpha *= 0.5; g.fill(); g.globalAlpha /= 0.5; }
}
