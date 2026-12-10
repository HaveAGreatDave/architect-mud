// FIGHT FEEL: what a street fight on foot looks like from behind your own eyes (2026-12-09). Four things, drawn on
// one 2-D overlay over GLASS in the comic manner:
//
// 1. THE LOCK. One enemy is yours: the nearest one fighting you is taken on its own, and Tab (Shift+Tab back) moves the
//    lock along the others. Inked corner brackets frame it, with its name and two beat rings under it: yellow fills
//    toward your next swing, red toward its. Your Attack button names it (foot-combat.js target), and while a blow
//    winds up the camera eases round onto it, so the fist has something to land on.
// 2. YOUR FISTS. Two inked fists low in the frame (bare-handed only; a held weapon keeps its own guard). A swing
//    winds up BEFORE the server's answer, off the beat it predicts (client/shared/fight-beat.js) or the press, holds
//    cocked, and the answer throws it: a hit drives into the locked enemy and stops dead for a hitstop, a miss
//    overreaches.
// 3. WHOSE BLOW. Yours are yellow, theirs are red, everywhere. A blow you land bursts yellow on the enemy with a
//    sound word; a blow on you bursts red on the side it came from, and only that edge of the view goes red.
// 4. THE TELL. An enemy's next swing is known (plugins/streetfoes `nx`, freelook-view.js `nxL`), so a red "!" grows
//    over its head for TELL_MS before it lands, or at the edge of the screen when it's behind you.
//
// 5. CALLED SHOTS. T opens the part picker on the lock (a comic panel of its body, VATS-style but in real time: the fight
//    goes on). Each part shows the chance a swing lands THERE with that aim, from the server's own sums (plugins/injury
//    `aimodds`), and what wounding it does: DAZE the head, CRIPPLE a leg, WEAKEN an arm. Click one (or its number) to
//    send `aim <part>`; Centre mass is `aim auto`. The bracket keeps the aim, and your fist goes for that part.
//
// It decides nothing: the server rolls every blow, and a predicted wind-up the server doesn't answer just relaxes.
import { prefersReducedMotion } from '../../../shared/settings.js';
// the network is loaded when a command is sent, not with this module, as freelook-view.js does: the smokes load this
// under Node, where net.js can't resolve
const sendCmd = (c) => import('../net.js').then((m) => m.sendCmd(c)).catch(() => {});
const sendCmdSilent = (c) => import('../net.js').then((m) => m.sendCmdSilent(c)).catch(() => {});
import { swingMsFor, WINDUP_MS, ENEMY_BEAT_MS } from '../../../shared/fight-beat.js';
import { loadCss } from '../../../shared/dom.js';

const CSS = await loadCss(new URL('./fight-feel.css', import.meta.url));
import { m2t } from '../../../shared/world-scale.js';

const TELL_MS = 850;                 // how long before an enemy's swing its "!" shows
const YOU = '#ffd23a', YOU2 = '#ff8a1c', THEM = '#ff3b2f', THEM2 = '#7a1410', INK = '#111', PAPER = '#f4ecd8';
const SKIN = '#e0a47a', SKIN2 = '#b5734f', SLEEVE = '#2b2f3a', SLEEVE2 = '#191c23';
const WORDS = { hit: ['POW!', 'THUD!', 'WHAM!', 'SMACK!'], crit: ['CRACK!', 'KRAK!', 'THWACK!'], kill: ['K.O.!'],
  miss: ['WHIFF'], hurt: ['OOF!', 'UNGH!', 'WHUMP!'], hurtCrit: ['KRUNCH!', 'GAAH!'], dodge: ['SLIP!'] };
const WORD = (px) => `${Math.round(px)}px Bungee, "Arial Black", Impact, sans-serif`;
const TAG = (px) => `${Math.round(px)}px "FC Anton", Impact, sans-serif`;
const ease = { out: (t) => 1 - (1 - t) ** 4, io: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2) };
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const pick = (list, n) => list[Math.abs(n) % list.length];

let foes = [], lockT = null, lastFrame = 0, seq = 1;
let swingAt = 0;                       // when your last swing resolved (performance.now), for the next one's wind-up
let fist = { ph: 'guard', t0: 0, hand: 1, kind: 'jab', hit: true, crit: false, kill: false };
let bursts = [];                       // { at, x, y, word, own, size, seed } x,y a share of the screen
let hurtSide = null;                   // { at, side: -1|1, crit }
let lastImpact = null;                 // { x, y, at } a share of the screen: the comic panel frames it

let odds = null;                        // the last aim_odds: { id, aim, auto, parts: [{ part, label, hit, land, auto, effect, sev }] }
let aimPart = null;                     // what you're aiming at (null: centre mass)
let picker = null, pickerFor = null, oddsAsked = 0, oddsFor = null, lastHost = null;
export function fightLockToken() { return lockT; }
export function fightLockedFoe() { return live().find((f) => f.t === lockT)?.b || null; }
export function fightLastImpact() { return lastImpact; }

// The server's odds (dispatch.js 'aim_odds'): kept for the bracket's tag, and the picker repainted if it's open.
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
function choose(part) {
  aimPart = part === 'auto' ? null : part;
  sendCmd(`aim ${part === 'auto' ? 'auto' : String(part).replace(/_/g, ' ')}`);
  closePicker();
  setTimeout(askOdds, 250);   // the bracket's tag shows the new odds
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

// The enemies in view (freelook-view.js freelookSetFoes): keep the lock on one that's still up, else take the nearest
// one fighting you.
export function fightFeelFoes(list) {
  foes = list || [];
  const L = live();
  if (lockT && !L.some((f) => f.t === lockT)) lockT = null;
  if (!lockT) { const on = L.filter((f) => f.b.tg); lockT = (on[0] || null)?.t ?? null; }
}

// A press of Attack (foot-combat.js): the wind-up starts now, before the server says anything.
export function fightFeelPress() { windUp(performance.now()); }

function windUp(now) {
  if (fist.ph === 'guard' || fist.ph === 'recover') fist = { ...fist, ph: 'wind', t0: now };
}

// A beat from the server (freelook-view.js freelookCombatBeat). `o.dmg` is your blow's damage (0 a miss).
export function fightFeelBeat(kind, o = {}) {
  const now = performance.now(), n = seq++;
  if (kind === 'swing') {
    swingAt = now;
    if (picker || aimPart) setTimeout(askOdds, 400);   // a wound changes the odds
    const hit = o.dmg == null ? true : o.dmg > 0;
    const hand = fist.ph === 'wind' ? fist.hand : 1 - fist.hand;
    // a beat with no wind-up still gets a short one, squeezed into the strike
    fist = { ph: 'strike', t0: now, hand, kind: aimPart === 'head' ? 'upper' : /leg|feet/.test(aimPart || '') ? 'low' : pick(['jab', 'cross', 'hook'], n), hit, crit: !!o.crit, kill: !!o.killed, short: fist.ph !== 'wind' };
    const f = fightLockedFoe();
    const word = o.killed ? pick(WORDS.kill, n) : !hit ? pick(WORDS.miss, n) : o.crit ? pick(WORDS.crit, n) : pick(WORDS.hit, n);
    // placed when it lands (frame), on the locked enemy or the middle of the picture
    bursts.push({ at: now + STRIKE_MS, word, own: true, part: aimPart, miss: !hit, size: o.killed ? 1.5 : o.crit ? 1.3 : hit ? 1 : 0.6, seed: n, foe: f ? lockT : null, x: 0.5, y: 0.45 });
  } else if (kind === 'hit' || kind === 'die') {
    hurtSide = { at: now, side: o.side ?? null, crit: !!o.crit || kind === 'die' };
    bursts.push({ at: now, word: pick(o.crit ? WORDS.hurtCrit : WORDS.hurt, n), own: false, size: o.crit ? 1.3 : 1, seed: n, hurt: true, x: 0.5, y: 0.42 });
  } else if (kind === 'dodge') {
    bursts.push({ at: now, word: WORDS.dodge[0], own: true, size: 0.7, seed: n, x: 0.5, y: 0.6 });
  }
}

// ── keys: T opens the part picker; with it open, a number picks a part and Escape shuts it ────────────────────────────
if (typeof window !== 'undefined') window.addEventListener('keydown', (e) => {
  if (performance.now() - lastFrame > 500 || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable)) return;
  const k = e.key.toLowerCase();
  if (k === 't' && fightLockedFoe()) { e.preventDefault(); e.stopPropagation(); if (picker) closePicker(); else openPicker(); return; }
  if (!picker) return;
  if (k === 'escape') { e.preventDefault(); e.stopPropagation(); closePicker(); return; }
  if (/^[0-9]$/.test(k)) {
    const parts = pickerParts() || [], i = Number(k);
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
  lockT = order[(i + (e.shiftKey ? -1 : 1) + order.length) % order.length].t;
}, true);

// ── the frame ───────────────────────────────────────────────────────────────────────────────────────────────────────
const STRIKE_MS = 110, HOLD_MS = 90, MISS_MS = 220, RECOVER_MS = 280, WIND_MAX_MS = 2400;
let cv = null, lastNow = 0;

// Every frame on foot, straight after GLASS drew (freelook-view.js). `c`:
//   host     the element the overlay sits in (the view's .ws-wrap)
//   view     the camera ({ x, y, z, yaw, pitch }, tiles from the window centre gx,gy; yaw in degrees)
//   gx, gy   the window centre in absolute tiles
//   ground   the ground under you (tiles)
//   project  (x, y, z) in window tiles → { x, y } a share of the picture, or null behind the eye
//   where    token → { x, y } absolute tiles where the enemy is drawn this frame, or null (its server spot is used)
//   aim      (yaw, pitch) turns the camera
//   stance   your combat stance
//   bare     true when you hold no weapon (the fists are drawn)
//   on       false to clear the overlay (not on foot, a cutscene, inside the fight's opening shot)
export function fightFeelFrame(c) {
  const now = performance.now(), dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0;
  lastNow = now;
  const L = live(), engaged = L.some((f) => f.b.tg);
  if (!c || !c.on || !c.host || (!engaged && fist.ph === 'guard' && !bursts.length && !hurtSide)) { hide(); return; }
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

  // where each enemy is on the picture, and its bearing (for Tab's order and the edge arrows)
  const v = c.view, eyeZ = v.z, gz = c.ground ?? 0;
  for (const f of L) {
    const at = c.where?.(f.t), x = (at ? at.x : f.b.px) - c.gx, y = (at ? at.y : f.b.py) - c.gy;
    f._bear = wrap(Math.atan2(x - v.x, -(y - v.y)) * 180 / Math.PI - v.yaw);
    const foot = c.project(x, y, gz), head = c.project(x, y, gz + m2t(1.85));
    f._scr = foot && head && Math.abs(f._bear) < 80 ? { x: foot.x * w, y: head.y * h, h: Math.max(8, (foot.y - head.y) * h) } : null;
  }
  const lock = L.find((f) => f.t === lockT) || null;
  lastHost = c.host;
  if (picker && (!lock || pickerFor !== lockT)) closePicker();
  if (picker && picker.parentNode !== c.host) c.host.appendChild(picker);
  // the odds for the bracket's aim tag: on a new lock, and every few seconds while you're fighting it
  if (lock && lock.b.id && (oddsFor !== lockT || (engaged && now - oddsAsked > 4000))) { oddsFor = lockT; askOdds(); }

  // your next swing, predicted: wind up WINDUP_MS before it's due
  if (engaged && swingAt && fist.ph === 'guard' && now > swingAt + swingMsFor(c.stance) - WINDUP_MS) windUp(now);
  if (fist.ph === 'wind' && now - fist.t0 > WIND_MAX_MS) fist = { ...fist, ph: 'recover', t0: now };

  // the camera eases onto the lock while a blow is on its way
  if (lock && !calm && c.aim && (fist.ph === 'wind' || fist.ph === 'strike') && Math.abs(lock._bear) < 70) {
    c.aim(v.yaw + lock._bear * Math.min(1, dt * 5), v.pitch);
  }

  for (const f of L) tell(g, w, h, f, now, f === lock);
  if (lock) bracket(g, w, h, lock, now, c.stance);
  hurtEdge(g, w, h, now, L);
  drawBursts(g, w, h, now, L);   // under the fist, so the fist reads as the thing landing
  if (c.bare) fists(g, w, h, lock, now, c.host, calm);
}

function hide() { if (cv) { cv.remove(); cv = null; } closePicker(); }
const wrap = (d) => ((d + 540) % 360) - 180;

// ── the lock: corner brackets, the name, the two beat rings ─────────────────────────────────────────────────────────
function bracket(g, w, h, f, now, stance) {
  const s = f._scr;
  if (!s) { edgeArrow(g, w, h, f._bear, PAPER, ''); return; }
  const bh = s.h * 1.1, bw = bh * 0.55, x0 = s.x - bw / 2, y0 = s.y - bh * 0.06, k = Math.max(10, Math.min(bw, bh) * 0.22);
  const hot = f.b.nxL && f.b.nxL - now > 0 && f.b.nxL - now < TELL_MS;
  const col = hot ? THEM : PAPER, lw = Math.max(3, bh * 0.018);
  g.lineCap = 'square';
  for (const [cx, cy, dx, dy] of [[x0, y0, 1, 1], [x0 + bw, y0, -1, 1], [x0, y0 + bh, 1, -1], [x0 + bw, y0 + bh, -1, -1]]) {
    g.beginPath(); g.moveTo(cx, cy + dy * k); g.lineTo(cx, cy); g.lineTo(cx + dx * k, cy);
    g.strokeStyle = INK; g.lineWidth = lw + 4; g.stroke();
    g.strokeStyle = col; g.lineWidth = lw; g.stroke();
  }
  // the name on a caption tab
  const fs = Math.max(12, Math.min(22, bh * 0.08)), name = String(f.b.n || '').toUpperCase();
  g.font = TAG(fs);
  const tw = g.measureText(name).width + fs;
  g.save(); g.translate(s.x, y0 - fs * 0.9); g.rotate(-0.03);
  g.fillStyle = INK; g.fillRect(-tw / 2 + 3, -fs * 0.7 + 3, tw, fs * 1.35);
  g.fillStyle = PAPER; g.fillRect(-tw / 2, -fs * 0.7, tw, fs * 1.35);
  g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(-tw / 2, -fs * 0.7, tw, fs * 1.35);
  g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 0, 0);
  // its health under the name
  const pct = clamp01((f.b.hp || 0) / (f.b.hm || 1));
  g.fillStyle = INK; g.fillRect(-tw / 2, fs * 0.72, tw, 6);
  g.fillStyle = THEM; g.fillRect(-tw / 2 + 1, fs * 0.72 + 1, (tw - 2) * pct, 4);
  g.restore();
  // what you're aiming at, and its odds; dazed or down, it says so
  const P = pickerParts(), q = aimPart && P ? P.find((x) => x.part === aimPart) : null;
  const tag = aimPart ? `AIM: ${String(q?.label || aimPart.replace(/_/g, ' ')).toUpperCase()}${q ? ` ${q.land}%` : ''}` : `CENTRE MASS${odds && odds.id === f.b.id ? ` ${odds.auto}%` : ''}`;
  g.font = TAG(Math.max(11, fs * 0.7)); g.textAlign = 'center'; g.textBaseline = 'top';
  g.lineWidth = 3; g.strokeStyle = INK; g.strokeText(tag, s.x, y0 + 4); g.fillStyle = aimPart ? YOU : PAPER; g.fillText(tag, s.x, y0 + 4);
  if (f.b.dz) { g.font = WORD(Math.max(14, fs)); g.strokeText('DAZED', s.x, y0 + bh * 0.35); g.fillStyle = YOU; g.fillText('DAZED', s.x, y0 + bh * 0.35); }
  g.textAlign = 'start'; g.textBaseline = 'alphabetic';
  // the beat rings: yours fills to your next swing, its to its next
  const r = Math.max(7, Math.min(14, bw * 0.12)), yR = y0 + bh + r * 2;
  const mine = swingAt ? clamp01((now - swingAt) / swingMsFor(stance)) : 0;
  const due = f.b.nxL ? swingMsLeft(f, now) : null;
  ring(g, s.x - r * 1.6, yR, r, mine, YOU, 'YOU');
  if (due != null) ring(g, s.x + r * 1.6, yR, r, due, THEM, 'THEM');
}
function swingMsLeft(f, now) { const left = f.b.nxL - now; return left <= 0 ? 1 : clamp01(1 - left / ENEMY_BEAT_MS); }
function ring(g, x, y, r, p, col, label = '') {
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = 'rgba(17,17,17,0.75)'; g.fill();
  g.beginPath(); g.moveTo(x, y); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); g.closePath(); g.fillStyle = col; g.fill();
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.strokeStyle = INK; g.lineWidth = 2.5; g.stroke();
  if (label) { g.font = TAG(r * 0.9); g.textAlign = 'center'; g.textBaseline = 'top'; g.lineWidth = 3; g.strokeText(label, x, y + r + 2); g.fillStyle = col; g.fillText(label, x, y + r + 2); }
}

// ── the tell: a red "!" growing over an enemy about to swing ────────────────────────────────────────────────────────
function tell(g, w, h, f, now, locked) {
  if (!f.b.tg || !f.b.nxL) return;
  const left = f.b.nxL - now;
  if (left <= 0 || left > TELL_MS) return;
  const p = 1 - left / TELL_MS, s = f._scr;
  if (!s) { edgeArrow(g, w, h, f._bear, THEM, '!'); return; }
  const R = Math.max(14, s.h * 0.12) * (0.6 + 0.6 * ease.out(p)) * (locked ? 1 : 0.8);
  const y = s.y - R * (locked ? 2.4 : 1.4);
  burstShape(g, s.x, y, R, 10, 0.6, f.t.length + 3, left < 180 ? '#fff' : THEM, INK);
  g.font = WORD(R * 1.3); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = Math.max(3, R * 0.16); g.strokeStyle = INK; g.strokeText('!', s.x, y + R * 0.06);
  g.fillStyle = left < 180 ? THEM : '#fff'; g.fillText('!', s.x, y + R * 0.06);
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

// ── your fists ──────────────────────────────────────────────────────────────────────────────────────────────────────
function fists(g, w, h, lock, now, host, calm) {
  const S = h * 0.22, bob = Math.sin(now / 420) * h * 0.006;
  const guard = (hand) => ({ x: w * (hand ? 0.71 : 0.29), y: h * 0.99 + bob * (hand ? 1 : -1), r: hand ? -0.25 : 0.25, k: 1 });
  const aim = lock && lock._scr ? partPoint(lock._scr, aimPart) : { x: w * 0.5, y: h * 0.46 };
  const F = fist, e = now - F.t0;
  let P = guard(F.hand);
  const cocked = (hand) => ({ x: w * (hand ? 0.78 : 0.22), y: h * 1.1, r: hand ? -0.6 : 0.6, k: 1.08 });
  const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, r: a.r + (b.r - a.r) * t, k: a.k + (b.k - a.k) * t });
  const hitPt = { x: aim.x, y: aim.y, r: 0, k: 0.62 };
  let lines = 0;
  if (F.ph === 'wind') {
    const t = ease.out(clamp01(e / WINDUP_MS)), c = cocked(F.hand);
    P = lerp(guard(F.hand), c, t);
    if (t >= 1 && !calm) { P.x += Math.sin(now / 23) * 1.5; P.y += Math.cos(now / 29) * 1.5; }   // held cocked, shaking
  } else if (F.ph === 'strike') {
    const t = clamp01(e / STRIKE_MS), from = F.short ? guard(F.hand) : cocked(F.hand);
    const to = F.hit ? hitPt : { x: aim.x + (aim.x - w / 2) * 0.3 + (F.hand ? -1 : 1) * w * 0.1, y: aim.y + h * 0.08, r: 0, k: 0.46 };
    const te = ease.out(t);
    P = lerp(from, to, te);
    if (F.kind === 'hook') P.x += Math.sin(te * Math.PI) * w * 0.12 * (F.hand ? 1 : -1);
    if (F.kind === 'upper') { P.y += Math.sin(te * Math.PI) * h * 0.12; P.r += (F.hand ? 1 : -1) * 0.3 * (1 - te); }
    if (F.kind === 'low') P.y -= Math.sin(te * Math.PI) * h * 0.06;
    lines = 1 - t * 0.3;
    if (t >= 1) {
      F.ph = F.hit ? 'hold' : 'miss'; F.t0 = now; F.from = P;
      if (F.hit) { lastImpact = { x: aim.x / w, y: aim.y / h, at: now }; if (!calm) stopFrame(host, F.crit || F.kill); }
    }
  } else if (F.ph === 'hold') {
    P = { ...hitPt, x: hitPt.x + (calm ? 0 : (Math.random() - 0.5) * 6), y: hitPt.y + (calm ? 0 : (Math.random() - 0.5) * 6) };
    impactLines(g, aim.x, aim.y, Math.min(w, h) * 0.32, now);
    if (e > HOLD_MS * (F.crit || F.kill ? 1.8 : 1)) { F.ph = 'recover'; F.t0 = now; F.from = P; }
  } else if (F.ph === 'miss') {
    const t = ease.out(clamp01(e / MISS_MS));
    const to = { x: aim.x + (F.hand ? -1 : 1) * w * 0.16, y: aim.y + h * 0.2, r: (F.hand ? 1 : -1) * 0.5, k: 0.5 };
    P = lerp(F.from || hitPt, to, t);
    if (e > MISS_MS) { F.ph = 'recover'; F.t0 = now; F.from = P; }
  } else if (F.ph === 'recover') {
    const t = ease.io(clamp01(e / RECOVER_MS));
    P = lerp(F.from || guard(F.hand), guard(F.hand), t);
    if (e > RECOVER_MS) fist = { ...F, ph: 'guard', from: null };
  }
  // the other hand up in guard, a little higher while the blow goes
  const busy = F.ph !== 'guard';
  const O = guard(1 - F.hand); if (busy) { O.y -= h * 0.05; O.r *= 1.6; }
  drawFist(g, O, S, 1 - F.hand, h, w);
  if (lines) speedLines(g, P, S * P.k, w, h, lines);
  drawFist(g, P, S, F.hand, h, w);
}

// Where on the locked enemy's frame a called part is (its screen box: x centre, y top, h height)
const PART_AT = { head: [0, 0.08], torso: [0, 0.32], left_arm: [0.22, 0.3], right_arm: [-0.22, 0.3], left_leg: [0.1, 0.72], right_leg: [-0.1, 0.72], feet: [0, 0.95] };
function partPoint(sc, part) {
  const at = PART_AT[part] || PART_AT.torso;
  return { x: sc.x + at[0] * sc.h, y: sc.y + at[1] * sc.h };
}
function drawFist(g, P, S, hand, h, w) {
  const s = S * P.k, side = hand ? 1 : -1;
  // the forearm in its sleeve, in perspective: from the wrist back to your shoulder off the bottom corner
  const wx = P.x - Math.sin(P.r) * s * 0.12, wy = P.y + Math.cos(P.r) * s * 0.12;
  const sx = w * (hand ? 0.86 : 0.14), sy = h * 1.25, dx = sx - wx, dy = sy - wy, n = Math.hypot(dx, dy) || 1, nx = -dy / n, ny = dx / n;
  const a = s * 0.36, b = S * 0.62;
  const arm = () => { g.beginPath(); g.moveTo(wx + nx * a, wy + ny * a); g.lineTo(sx + nx * b, sy + ny * b); g.lineTo(sx - nx * b, sy - ny * b); g.lineTo(wx - nx * a, wy - ny * a); g.closePath(); };
  arm(); g.fillStyle = SLEEVE; g.fill();
  g.save(); g.clip();
  g.beginPath(); g.moveTo(wx, wy); g.lineTo(sx, sy); g.lineTo(sx - side * nx * b * 1.2, sy - side * ny * b * 1.2); g.lineTo(wx - side * nx * a * 1.2, wy - side * ny * a * 1.2); g.closePath();
  g.fillStyle = SLEEVE2; g.fill();
  g.restore();
  arm(); g.strokeStyle = INK; g.lineWidth = Math.max(2.5, s * 0.045); g.lineJoin = 'round'; g.stroke();
  g.save();
  g.translate(P.x, P.y); g.rotate(P.r);
  const ink = Math.max(2.5, s * 0.045);
  g.lineJoin = 'round';
  // the cuff
  g.beginPath(); g.rect(-s * 0.4, s * 0.02, s * 0.8, s * 0.16); g.fillStyle = SLEEVE2; g.fill(); g.stroke();
  // the fist: a block of four knuckles
  const fw = s * 0.82, fh = s * 0.62;
  // the knuckles, a row of bumps along the top, under the block so only their crowns show
  for (let i = 0; i < 4; i++) {
    g.beginPath(); g.arc(-fw / 2 + fw * (i + 0.5) / 4, -fh + fw * 0.05, fw / 8.2, 0, Math.PI * 2);
    g.fillStyle = i < 2 === side > 0 ? SKIN : SKIN2; g.fill(); g.strokeStyle = INK; g.lineWidth = ink; g.stroke();
  }
  g.beginPath();
  roundRect(g, -fw / 2, -fh, fw, fh, s * 0.16);
  g.fillStyle = SKIN; g.fill();
  g.save(); g.clip();
  g.fillStyle = SKIN2; g.fillRect(side > 0 ? fw * 0.05 : -fw / 2, -fh, fw * 0.45, fh);
  // hatching on the shadow
  g.strokeStyle = 'rgba(17,17,17,0.45)'; g.lineWidth = Math.max(1, s * 0.012);
  for (let i = 0; i < 6; i++) { const x = (side > 0 ? fw * 0.12 : -fw * 0.45) + i * fw * 0.06; g.beginPath(); g.moveTo(x, -fh * 0.15); g.lineTo(x + fw * 0.08, -fh * 0.55); g.stroke(); }
  g.restore();
  g.strokeStyle = INK; g.lineWidth = ink; g.stroke();
  // the knuckles and the fingers' folds
  for (let i = 0; i < 4; i++) {
    const x = -fw / 2 + fw * (i + 0.5) / 4;
    if (i) { g.beginPath(); g.moveTo(-fw / 2 + fw * i / 4, -fh * 0.92); g.lineTo(-fw / 2 + fw * i / 4, -fh * 0.42); g.lineWidth = ink * 0.55; g.stroke(); }
  }
  // the thumb across the front
  g.beginPath(); roundRect(g, -fw * 0.42 * side - (side > 0 ? 0 : fw * 0.5) + (side > 0 ? -fw * 0.08 : fw * 0.08), -fh * 0.42, fw * 0.5, fh * 0.26, s * 0.08);
  g.fillStyle = SKIN; g.fill(); g.lineWidth = ink * 0.8; g.stroke();
  g.restore();
}
function roundRect(g, x, y, w, h, r) {
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function speedLines(g, P, s, w, h, a) {
  g.save(); g.globalAlpha = 0.7 * a; g.strokeStyle = '#fff'; g.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const o = (i - 3) * s * 0.14, L = s * (0.9 + (i % 3) * 0.35);
    const dx = P.x - w / 2, dy = P.y - h, n = Math.hypot(dx, dy) || 1, ux = -dx / n, uy = -dy / n;
    const x0 = P.x - uy * o + ux * s * 0.5, y0 = P.y + ux * o + uy * s * 0.5;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + ux * L, y0 + uy * L);
    g.lineWidth = 5; g.strokeStyle = INK; g.stroke(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke();
  }
  g.restore();
}
function impactLines(g, x, y, R, now) {
  g.save(); g.strokeStyle = INK; g.lineCap = 'round';
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * Math.PI * 2 + (now % 97) / 300, r0 = R * (0.35 + ((i * 37) % 7) / 40), r1 = R * (0.8 + ((i * 13) % 5) / 20);
    g.lineWidth = 2 + (i % 3); g.beginPath(); g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); g.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1); g.stroke();
  }
  g.restore();
}
// The hitstop: the picture holds hard for a moment, inked up (fight-feel class on the host; freelook's own jolt plays after)
function stopFrame(host, hard) {
  if (!host) return;
  host.classList.remove('ff-stop', 'ff-stop-hard'); void host.offsetWidth;
  const cls = hard ? 'ff-stop-hard' : 'ff-stop';
  host.classList.add(cls);
  setTimeout(() => host.classList.remove(cls), hard ? 170 : 100);
}

// ── blows on you: the edge they came from goes red ──────────────────────────────────────────────────────────────────
function hurtEdge(g, w, h, now, L) {
  if (!hurtSide) return;
  const e = now - hurtSide.at, dur = hurtSide.crit ? 700 : 480;
  if (e > dur) { hurtSide = null; return; }
  // from the side of whoever's on you (the lock if it's fighting you, else the first that is)
  if (hurtSide.side == null) { const by = L.find((f) => f.t === lockT && f.b.tg) || L.find((f) => f.b.tg); hurtSide.side = by ? (Math.abs(by._bear) < 25 ? 0 : Math.sign(by._bear)) : 0; }
  const a = 1 - e / dur, side = hurtSide.side, d = Math.max(w, h) * (hurtSide.crit ? 0.42 : 0.3);
  const grad = side === 0 ? g.createLinearGradient(0, 0, 0, d) : side < 0 ? g.createLinearGradient(0, 0, d, 0) : g.createLinearGradient(w, 0, w - d, 0);
  grad.addColorStop(0, `rgba(220,20,10,${0.85 * a})`); grad.addColorStop(1, 'rgba(220,20,10,0)');
  g.fillStyle = grad;
  if (side === 0) g.fillRect(0, 0, w, d); else g.fillRect(side < 0 ? 0 : w - d, 0, d, h);
  for (const b of bursts) if (b.hurt && b.at === hurtSide.at) { b.x = side < 0 ? 0.2 : side > 0 ? 0.8 : 0.5; b.y = side === 0 ? 0.22 : 0.42; }
}

// ── sound words in bursts: yellow yours, red theirs ─────────────────────────────────────────────────────────────────
function drawBursts(g, w, h, now, L) {
  bursts = bursts.filter((b) => now - b.at < 700);
  for (const b of bursts) {
    const e = now - b.at;
    if (e < 0) continue;
    if (b.foe && !b.placed) { const f = L.find((q) => q.t === b.foe); if (f && f._scr) { const pt = partPoint(f._scr, b.part); b.x = pt.x / w + 0.04; b.y = (pt.y - f._scr.h * 0.2) / h; } b.placed = true; }
    const t = e / 700, pop = t < 0.15 ? ease.out(t / 0.15) * 1.15 : 1.15 - 0.15 * Math.min(1, (t - 0.15) / 0.2);
    const R = Math.min(w, h) * 0.085 * b.size * pop, x = b.x * w, y = b.y * h - (b.miss ? 0 : t * h * 0.03);
    g.save(); g.globalAlpha = t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1; g.translate(x, y); g.rotate(((b.seed % 5) - 2) * 0.05);
    if (!b.miss) burstShape(g, 0, 0, R * 1.5, 14, 0.62, b.seed, b.own ? YOU : THEM, INK, b.own ? YOU2 : THEM2);
    g.font = WORD(R * (b.miss ? 0.7 : 0.75)); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = Math.max(4, R * 0.14); g.strokeStyle = INK; g.strokeText(b.word, 0, 0);
    g.fillStyle = b.miss ? PAPER : '#fff'; g.fillText(b.word, 0, 0);
    g.restore();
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
