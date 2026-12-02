// The login terminal: with the Cockpit skin on a desktop, the auth screen is a terminal over the live city
// (login-city.js). It types its welcome and the current conditions, then asks for a login and
// a password, and signs in through the ordinary form: it writes #auth-username and
// #auth-password and presses #auth-submit, so doAuth (net.js) decides everything and its
// answer comes back through #auth-error as it always has. Nothing here talks to the server
// but the one read of the conditions.
//
// The classic form is always one word away (`classic`, or the link under the prompt), and
// it's what the classic interface, a phone, a Log-rung player and ?classic get. Register, guest and forgot are
// typed at `login:`.
//
// Saved logins are usernames only, newest first. Passwords stay with the browser's password
// manager: the two prompts are a real username and current-password pair in one form.

import { loadCss } from '/shared/dom.js';
import { state as authState } from './state.js';
import * as sound from './login-sound.js';

const HISTORY_KEY = 'architect_login_history';
const HISTORY_MAX = 6;
const COMMANDS = ['guest', 'register', 'forgot', 'classic'];

const $ = (id) => document.getElementById(id);
const store = {
  get() { try { const v = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } },
  set(list) { try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_MAX))); } catch { /* private mode */ } },
};
// The name remember.js filled in at load, read before this terminal writes to that field.
let remembered = '';
function savedLogins() {
  const list = store.get();
  if (remembered && !list.includes(remembered)) list.unshift(remembered);
  return list;
}
const keepLogin = (u) => store.set([u, ...store.get().filter((x) => x !== u)]);
const forgetLogin = (u) => store.set(store.get().filter((x) => x !== u));

// The terminal belongs to the Cockpit skin (Settings → Interface → Cockpit, osiris.js); the
// classic interface keeps the classic form. Read from the saved setting, since the skin itself
// loads after this.
function cockpitChosen() {
  try { return JSON.parse(localStorage.getItem('architect_settings') || '{}').skin === 'osiris'; } catch { return false; }
}

function wanted() {
  if (!cockpitChosen()) return false;
  if (new URLSearchParams(location.search).has('classic')) return false;
  if (document.documentElement.dataset.density === 'compact') return false;
  try { if (localStorage.getItem('architect_display_rung_pref') === 'log') return false; } catch { /* private mode */ }
  return true;
}

// Waits for the login to be what's on screen: the boot screen gone and the auth screen shown
// (an auto-login hides it, and a failed one shows it again later).
function whenLoginShows(fn) {
  const screen = $('auth-screen');
  const shown = () => !$('boot-screen') && screen && getComputedStyle(screen).display !== 'none';
  if (shown()) { fn(); return; }
  const t = setInterval(() => { if (shown()) { clearInterval(t); fn(); } }, 250);
}

const DEG = '°';
function conditionsLine(sky) {
  if (!sky) return null;
  const words = (s) => String(s || '').replace(/_/g, ' ');
  const parts = [sky.time];
  if (Number.isFinite(sky.tempC)) {
    let t = Math.round(sky.tempC) + DEG + 'C';
    if (Number.isFinite(sky.feelsLikeC) && Math.round(sky.feelsLikeC) !== Math.round(sky.tempC)) t += ', feels like ' + Math.round(sky.feelsLikeC) + DEG + 'C';
    parts.push(t);
  }
  parts.push(words([sky.intensity, sky.weather].filter(Boolean).join(' ')));
  if (Number.isFinite(sky.windKph)) parts.push('wind ' + Math.round(sky.windKph) + ' km/h');
  if (Number.isFinite(sky.humidityPct)) parts.push('humidity ' + Math.round(sky.humidityPct) + '%');
  return parts.filter(Boolean).join(' · ');
}

function playerLines(sky) {
  const out = [];
  const last = savedLogins()[0];
  if (last) out.push('Welcome back, ' + last + '.');
  const n = Number(sky?.online);
  if (Number.isFinite(n)) out.push(n === 0 ? 'Nobody online. The city is yours.' : n === 1 ? '1 player online.' : n + ' players online.');
  const saved = savedLogins().length;
  if (saved > 1) out.push(saved + ' saved logins on this terminal.');
  return out;
}

// index.html sets data-lt-pending before first paint to show a plain shell in place of the
// classic form; it comes off the moment the terminal mounts, or when there won't be one.
const unpend = () => document.documentElement.removeAttribute('data-lt-pending');

export function initLoginTerminal() {
  if (!wanted()) { unpend(); return; }
  document.documentElement.setAttribute('data-lt-claimed', '');   // stops index.html's fallback timer
  remembered = $('auth-username')?.value.trim() || '';
  whenLoginShows(start);
}

async function start() {
  const screen = $('auth-screen');
  if (screen.classList.contains('lt-on')) return;
  const css = await loadCss(new URL('./login-terminal.css', import.meta.url).href);
  if (!css) { unpend(); return; }   // no sheet, no terminal: the classic form stays
  if (!$('lt-style')) document.head.append(Object.assign(document.createElement('style'), { id: 'lt-style', textContent: css }));

  const ui = document.createElement('div');
  ui.className = 'lt-root';
  ui.innerHTML = `
    <div class="lt-desk">
    <div class="lt-head" aria-hidden="true"><i class="lt-grille"></i><i class="lt-lamp on"></i><i class="lt-lamp"></i><span>ARCHITECT</span><i class="lt-lamp"></i><i class="lt-lamp on"></i><i class="lt-grille"></i></div>
    <div class="lt-mon lt-mon-city" aria-hidden="true">
      <i class="lt-bolt"></i><i class="lt-bolt"></i><i class="lt-bolt"></i><i class="lt-bolt"></i>
      <div class="lt-plate"><span>CH-1 // COLDWATER</span><span class="lt-live"><b>●</b> LIVE</span></div>
      <div class="lt-glass lt-city"><div class="lt-screen lt-cityscr"><canvas class="lt-static" width="160" height="120"></canvas><div class="lt-tag">SEARCHING…</div></div></div>
      <div class="lt-badge"><span>BASIN·VU <em>14</em></span><i class="lt-pled"></i></div>
    </div>
    <div class="lt-mon lt-mon-term">
      <i class="lt-bolt" aria-hidden="true"></i><i class="lt-bolt" aria-hidden="true"></i><i class="lt-bolt" aria-hidden="true"></i><i class="lt-bolt" aria-hidden="true"></i>
      <div class="lt-plate" aria-hidden="true"><span>CH-2 // TTY1</span><span>BASIN NET</span></div>
      <div class="lt-glass lt-term"><div class="lt-warn" aria-hidden="true" hidden></div><div class="lt-screen lt-c64">
      <div class="lt-title" aria-hidden="true"><span>BASIN NET 64</span><b><i></i><i></i><i></i><i></i></b></div>
      <div class="lt-404" aria-live="assertive" hidden><span class="lt-r">?404 LINK NOT FOUND  ERROR</span>

CARRIER LOST ON TTY1.
CHECK THE LINK SWITCH.

READY.
<span class="lt-cur"></span></div>
      <div class="lt-out" aria-hidden="true"></div>
      <p class="sr-only lt-said"></p>
      <form class="lt-form" autocomplete="on" onsubmit="return false">
        <div class="lt-line" data-step="user" hidden>
          <label class="lt-pr" for="lt-user">login: </label>
          <input id="lt-user" name="username" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="24"
            aria-describedby="lt-hint" role="combobox" aria-autocomplete="list" aria-controls="lt-drop" aria-expanded="false">
          <span class="lt-ghost" aria-hidden="true"></span>
          <div class="lt-drop" id="lt-drop" role="listbox" aria-label="Saved logins" hidden></div>
        </div>
        <div class="lt-line" data-step="pass" hidden>
          <label class="lt-pr" for="lt-pass">password: </label>
          <input id="lt-pass" type="password" name="password" autocomplete="current-password">
          <span class="lt-ghost" aria-hidden="true"></span>
        </div>
        <div class="lt-line" data-step="guest" hidden>
          <label class="lt-pr" for="lt-guest">name: </label>
          <input id="lt-guest" autocomplete="off" spellcheck="false" maxlength="24">
          <span class="lt-ghost" aria-hidden="true"></span>
        </div>
      </form>
      <div class="lt-hint" id="lt-hint" hidden>
        <div class="lt-keys">
          <button type="button" data-cmd="guest" data-key="F1"><kbd>F1</kbd>GUEST</button><button type="button" data-cmd="register" data-key="F3"><kbd>F3</kbd>REGISTER</button><button type="button" data-cmd="forgot" data-key="F5"><kbd>F5</kbd>FORGOT PW</button><button type="button" data-cmd="classic" data-key="F7"><kbd>F7</kbd>CLASSIC</button>
        </div>
        <kbd>↓</kbd> SAVED LOGINS
      </div>
      </div></div>
      <div class="lt-badge"><span>BASIN·VU <em>14</em></span><i class="lt-pled"></i></div>
    </div>
    <div class="lt-deck" role="group" aria-label="Desk controls">
      <div class="lt-meter lt-tune"><span class="lt-lbl" aria-hidden="true">SIG</span><div class="lt-leds lt-sigleds" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><span class="lt-fine"><button type="button" class="lt-knob lt-fknob" aria-label="Fine tune"><i></i></button><span class="lt-lbl">FINE</span></span><span class="lt-readout lt-freq" aria-hidden="true">65.0</span></div>
      <div class="lt-bank">
        <button type="button" class="lt-sw" data-sw="pwr" role="switch" aria-checked="true" aria-label="Power"><span class="lt-led"></span><span class="lt-tog"><i></i></span><span class="lt-lbl">PWR</span></button>
        <button type="button" class="lt-sw" data-sw="link" role="switch" aria-checked="true" aria-label="Link"><span class="lt-led"></span><span class="lt-tog"><i></i></span><span class="lt-lbl">LINK</span></button>
        <button type="button" class="lt-sw" data-sw="aux" role="switch" aria-checked="true" aria-label="Sound"><span class="lt-led"></span><span class="lt-tog"><i></i></span><span class="lt-lbl">AUX</span></button>
        <button type="button" class="lt-sw" data-sw="crt" role="switch" aria-checked="true" aria-label="Screen effects"><span class="lt-led"></span><span class="lt-tog"><i></i></span><span class="lt-lbl">CRT</span></button>
      </div>
      <div class="lt-meter lt-baud"><span class="lt-lbl">BAUD</span><span class="lt-dial"><em style="--a:-78deg">300</em><em style="--a:-28deg">1200</em><em style="--a:28deg">2400</em><em style="--a:78deg">9600</em><button type="button" class="lt-knob" aria-label="Baud rate: typing speed"><i></i></button></span><span class="lt-readout">2400</span><div class="lt-leds lt-baudleds" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></div>
    </div>
    </div>`;
  screen.classList.add('lt-on');
  screen.append(ui);
  unpend();
  bulge(ui);
  const out = ui.querySelector('.lt-out'), said = ui.querySelector('.lt-said'), hint = ui.querySelector('.lt-hint');
  const c64 = ui.querySelector('.lt-c64');
  new MutationObserver(() => { c64.scrollTop = desk.link ? c64.scrollHeight : 0; }).observe(c64, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });

  // The desk's state (its switches and knob are wired below), and the prompt's, declared up
  // here because a switch can be thrown while the welcome is still typing.
  const desk = { pwr: true, link: true, aux: true, crt: true, baud: 2 };
  const BAUDS = [300, 1200, 2400, 9600];
  const SPEED = [0.3, 0.65, 1, 2.6];   // how much faster than the scripted speed each rate types
  const baudRate = () => SPEED[desk.baud];
  let step = null, sel = -1, busy = false, inputs = {};

  // Typing, skippable with Esc or any key once the prompt is up.
  let skip = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const onKey = (e) => { if (e.key === 'Escape') skip = true; };
  addEventListener('keydown', onKey);
  const wait = (ms) => new Promise((r) => setTimeout(r, skip ? 0 : ms));
  async function type(text, cls = '', cps = 55) {
    const span = document.createElement('span');
    if (cls) span.className = cls;
    out.append(span);
    said.textContent += text + ' ';
    if (skip) { span.textContent = text + '\n'; return; }
    // By the clock, not a timer per character: while the city builds its first frames the
    // timers run late, and a slow tick then shows several characters rather than holding them.
    const full = text + '\n', t0 = performance.now();
    let shown = 0;
    while (!skip) {
      const n = Math.floor((performance.now() - t0) * cps * baudRate() / 1000);
      if (n > shown && desk.pwr) { sound.tick(); shown = n; }
      span.textContent = full.slice(0, n);
      if (n >= full.length) break;
      await new Promise((r) => setTimeout(r, 16));
    }
    span.textContent = full;
    await wait(90);
  }
  const echo = (label, value) => out.append(
    Object.assign(document.createElement('span'), { className: 'lt-p', textContent: label }),
    Object.assign(document.createElement('span'), { className: 'lt-c', textContent: value + '\n' }));

  // The conditions and the city, asked at once; the welcome types while they arrive.
  let feedLine = '';
  const skyP = fetch('/api/login/sky').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  skyP.then((sky) => {
    // The conditions go on the feed only once the picture is in (acquire); until then it's searching.
    feedLine = sky ? (conditionsLine(sky) || '').toUpperCase() : '';
    import('./login-city.js').then((m) => m.startLoginCity(ui.querySelector('.lt-cityscr'), sky))
      .then(cityReady)
      .catch((e) => { console.warn('[login] no city:', e?.message); noSignal(); });
  });

  // ── The city monitor's static, and the signal coming in through it ──────────────────────
  const city = ui.querySelector('.lt-city'), staticEl = ui.querySelector('.lt-static'), tag = ui.querySelector('.lt-tag');
  const sigLeds = [...ui.querySelectorAll('.lt-sigleds i')];
  const sctx = staticEl.getContext('2d');
  const noise = sctx.createImageData(staticEl.width, staticEl.height);
  let staticOn = false, strength = 0, cityUp = false, tuning = 0;
  const meter = (k) => { const n = Math.round(k * sigLeds.length); sigLeds.forEach((el, i) => el.classList.toggle('on', i < n)); };
  const snow = () => {
    if (!staticOn || !ui.isConnected) return;
    if (desk.pwr) {
      const d = noise.data;
      for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255 | 0; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
      sctx.putImageData(noise, 0, 0);
      meter(Math.min(1, strength + Math.random() * 0.12));
    }
    setTimeout(() => requestAnimationFrame(snow), 50);
  };
  const setStatic = (on) => {
    staticEl.hidden = !on;
    if (on && !staticOn) { staticOn = true; snow(); }
    staticOn = on;
    sound.hiss(on && desk.pwr ? 1 - strength : 0);
  };
  setStatic(true);
  // The picture fades up the way a tuned-in signal does: a few false starts, then it holds.
  // Pulling the link mid-way stops it where it is.
  async function acquire() {
    if (!cityUp || !desk.link) return;
    const me = ++tuning;
    city.classList.add('lt-tuning');
    tag.textContent = 'SEARCHING\u2026';
    const steps = [[0.25, 160], [0.05, 120], [0.5, 220], [0.2, 100], [0.75, 260], [0.95, 400], [1, 0]];
    for (const [k, ms] of steps) {
      if (me !== tuning) return;
      strength = k;
      city.style.setProperty('--lt-sig', k);
      sound.hiss(desk.pwr ? 1 - k : 0);
      if (ms) await new Promise((r) => setTimeout(r, ms));
    }
    city.classList.remove('lt-tuning');
    tag.textContent = feedLine || 'COLDWATER';
    city.classList.add('lt-in');
    setStatic(false);
    meter(1);
  }
  function dropSignal(text) {
    tuning++;
    strength = 0.04;
    city.classList.remove('lt-in');
    city.classList.remove('lt-tuning');
    city.style.setProperty('--lt-sig', 0);
    tag.textContent = text;
    setStatic(true);
  }
  function noSignal() { cityUp = false; dropSignal('NO SIGNAL'); }
  const cityReady = (ok) => { if (!ok) { noSignal(); return; } cityUp = true; acquire(); };

  // ── The desk: four switches and the baud knob, each doing what its label says ──────────
  const baudLeds = [...ui.querySelectorAll('.lt-baudleds i')];
  const knob = ui.querySelector('.lt-baud .lt-knob');
  const applyBaud = () => {
    ui.querySelector('.lt-baud .lt-readout').textContent = BAUDS[desk.baud];
    knob.style.setProperty('--lt-turn', [-78, -28, 28, 78][desk.baud] + 'deg');
    const n = [2, 4, 6, 8][desk.baud];
    baudLeds.forEach((el, i) => el.classList.toggle('on', i < n));
    knob.setAttribute('aria-label', 'Baud rate: ' + BAUDS[desk.baud] + ', typing speed and picture');
    import('./login-city.js').then((m) => m.baudLoginCity(desk.baud)).catch(() => {});
  };
  applyBaud();
  knob.addEventListener('click', (e) => { desk.baud = (desk.baud + (e.shiftKey ? 3 : 1)) % BAUDS.length; applyBaud(); sound.clunk(true); });
  let baudAcc = 0;   // summed like the fine knob's wheel, so a trackpad swipe isn't four detents
  knob.addEventListener('wheel', (e) => {
    e.preventDefault();
    baudAcc -= e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    const steps = Math.trunc(baudAcc / 80);
    if (!steps) return;
    baudAcc -= steps * 80;
    const b = Math.max(0, Math.min(3, desk.baud + steps));
    if (b !== desk.baud) { desk.baud = b; applyBaud(); sound.tick(); }
  }, { passive: false });

  // ── FINE TUNE: every fault on the tube goes out on its own frequency (login-city.js tuneLoginCity).
  // Find it and the picture holds clean for thirty seconds. The readout warms as you get near, and
  // shows LOCK while it holds. Wheel or arrows move it a tenth (shift: a whole one); drag it up and down, 12 px a tenth.
  const fknob = ui.querySelector('.lt-fknob'), freqEl = ui.querySelector('.lt-freq');
  let fine = 65, fineWas = '';
  const applyFine = () => {
    import('./login-city.js').then((m) => {
      const [lo, hi] = m.TUNE_RANGE;
      fine = Math.round(Math.max(lo, Math.min(hi, fine)) * 10) / 10;
      fknob.style.setProperty('--lt-turn', (-135 + 270 * (fine - lo) / (hi - lo)) + 'deg');
      const { near, quiet } = m.tuneLoginCity(fine);
      const text = quiet ? 'LOCK' : fine.toFixed(1);
      if (quiet && fineWas !== 'LOCK' && desk.pwr) sound.clunk(true);
      freqEl.textContent = fineWas = text;
      freqEl.style.setProperty('--lt-near', near.toFixed(2));
      freqEl.classList.toggle('lt-lock', quiet);
      fknob.setAttribute('aria-label', `Fine tune: ${fine.toFixed(1)}${quiet ? ', locked' : ''}`);
    }).catch(() => {});
  };
  const nudge = (d) => { fine += d; applyFine(); if (desk.pwr) sound.tick(); };
  // A trackpad sends dozens of small wheel events per swipe, so the wheel is summed and steps
  // once per notch's worth (about 50 px) instead of once per event.
  let wheelAcc = 0;
  fknob.addEventListener('wheel', (e) => {
    e.preventDefault();
    wheelAcc -= e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    const steps = Math.trunc(wheelAcc / 50);
    if (steps) { wheelAcc -= steps * 50; nudge(steps * (e.shiftKey ? 1 : 0.1)); }
  }, { passive: false });
  fknob.addEventListener('keydown', (e) => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (d) { e.preventDefault(); nudge(d * (e.shiftKey ? 1 : 0.1)); }
  });
  fknob.addEventListener('pointerdown', (e) => {
    e.preventDefault(); fknob.setPointerCapture(e.pointerId);
    let y0 = e.clientY;
    // 12 px a tenth; shift is coarse (a whole one per step).
    const move = (m) => { const steps = Math.trunc((y0 - m.clientY) / 12); if (steps) { y0 -= steps * 12; nudge(steps * (m.shiftKey ? 1 : 0.1)); } };
    const up = () => { fknob.removeEventListener('pointermove', move); fknob.removeEventListener('pointerup', up); fknob.removeEventListener('pointercancel', up); };
    fknob.addEventListener('pointermove', move); fknob.addEventListener('pointerup', up); fknob.addEventListener('pointercancel', up);
  });
  // What's on the air changes on its own, so the readout is re-read a few times a second.
  const fineTimer = setInterval(() => { if (!ui.isConnected) { clearInterval(fineTimer); return; } applyFine(); }, 250);
  applyFine();

  // A slow line crackles the terminal: the tube jumps and a link warning flashes up, more often
  // the lower the rate. At 9600 the line is clean.
  const termMon = ui.querySelector('.lt-mon-term'), warn = ui.querySelector('.lt-warn');
  const WARNS = ['** CARRIER UNSTABLE **', '** LINE NOISE: RETRYING **', '** SIGNAL DEGRADED **', '** PACKET LOSS **', '** RECONNECTING… **'];
  const crackle = () => {
    if (!ui.isConnected) return;
    const every = [2500, 6000, 0, 0][desk.baud];
    if (!every) { setTimeout(crackle, 1000); return; }
    if (desk.pwr && desk.link) {
      termMon.classList.add('lt-crackle');
      warn.textContent = WARNS[Math.random() * WARNS.length | 0];
      warn.hidden = false;
      for (let i = 0; i < 4; i++) setTimeout(() => sound.tick(), i * 40 + Math.random() * 30);
      const hold = 250 + Math.random() * (desk.baud ? 400 : 900);
      setTimeout(() => { termMon.classList.remove('lt-crackle'); warn.hidden = true; }, hold);
    }
    setTimeout(crackle, every * (0.5 + Math.random()));
  };
  setTimeout(crackle, 1500);

  const err404 = ui.querySelector('.lt-404');
  const flip = {
    pwr(on) {
      for (const el of ui.querySelectorAll('.lt-screen')) {
        el.classList.toggle('lt-was-off', on);
        if (on) el.addEventListener('animationend', () => el.classList.remove('lt-was-off'), { once: true });
      }
      ui.classList.toggle('lt-pwr-off', !on);
      import('./login-city.js').then((m) => m.pauseLoginCity(!on)).catch(() => {});
      sound.power(on);
      sound.hiss(on && staticOn ? 1 - strength : 0);
      if (!on) meter(0); else if (!staticOn) meter(1);
      if (on && step) setTimeout(() => inputs[step]?.focus(), 600);
    },
    link(on) {
      ui.classList.toggle('lt-link-off', !on);
      err404.hidden = on;
      if (!on) c64.scrollTop = 0;   // the error fills the screen from the top
      if (!on) { dropSignal('NO CARRIER'); sound.beep(false); }
      else if (cityUp) acquire();
      else dropSignal('NO SIGNAL');
      if (on && step) inputs[step]?.focus();
    },
    aux(on) { sound.setMuted(!on); },
    crt(on) { ui.classList.toggle('lt-crt-off', !on); import('./login-city.js').then((m) => m.crtLoginCity(on)).catch(() => {}); },
  };
  for (const b of ui.querySelectorAll('.lt-sw')) {
    b.addEventListener('click', () => {
      const k = b.dataset.sw;
      desk[k] = !desk[k];
      b.setAttribute('aria-checked', String(desk[k]));
      sound.unlockSound();
      sound.clunk(desk[k]);
      flip[k](desk[k]);
    });
  }
  // Sound starts on the first key or click (a browser won't play before one).
  const unlock = () => { sound.unlockSound(); sound.hiss(staticOn && desk.pwr ? 1 - strength : 0); };
  addEventListener('pointerdown', unlock, { once: true });
  addEventListener('keydown', unlock, { once: true });

  const termGlass = ui.querySelector('.lt-term');
  termGlass.classList.add('lt-loading');
  await type('V4.11  38911 BYTES FREE', 'lt-d', 120);
  await type('');
  await type('READY.', '', 60);
  await wait(250);
  await type('WELCOME TO COLDWATER.', 'lt-p', 24);
  // The camera shows the time and weather, so the terminal talks about players instead.
  for (const l of playerLines(await skyP)) await type(l.toUpperCase(), 'lt-a', 40);
  await type('');
  removeEventListener('keydown', onKey);
  termGlass.classList.remove('lt-loading');
  skip = false;

  // ── The prompts ────────────────────────────────────────────────────────────
  const lines = Object.fromEntries([...ui.querySelectorAll('.lt-line')].map((l) => [l.dataset.step, l]));
  inputs = { user: $('lt-user'), pass: $('lt-pass'), guest: $('lt-guest') };
  const drop = $('lt-drop');

  const cursor = (s) => {
    const inp = inputs[s], ghost = lines[s].querySelector('.lt-ghost');
    ghost.textContent = '';
    const shadow = document.createElement('span');
    shadow.style.visibility = 'hidden';
    shadow.textContent = inp.type === 'password' ? '•'.repeat(inp.value.length) : inp.value;
    ghost.append(shadow, Object.assign(document.createElement('span'), { className: 'lt-cur' }));
    ghost.style.left = lines[s].querySelector('.lt-pr').offsetWidth + 'px';
  };
  const show = (s, value = '') => {
    step = s;
    for (const k in lines) lines[k].hidden = k !== s;
    hint.hidden = s !== 'user';
    inputs[s].value = value;
    inputs[s].focus();
    cursor(s);
  };

  const matches = () => { const v = inputs.user.value; return savedLogins().filter((h) => h.startsWith(v)); };
  const drawDrop = (open) => {
    const list = open ? matches() : [];
    drop.hidden = !list.length;
    inputs.user.setAttribute('aria-expanded', String(!drop.hidden));
    drop.textContent = '';
    list.forEach((h, i) => {
      const d = document.createElement('div');
      d.setAttribute('role', 'option');
      d.id = 'lt-opt-' + i;
      d.setAttribute('aria-selected', String(i === sel));
      if (i === sel) d.className = 'on';
      d.append(Object.assign(document.createElement('span'), { textContent: h }), Object.assign(document.createElement('small'), { textContent: 'forget ✕', title: 'Forget this login' }));
      d.addEventListener('mousedown', (e) => {
        e.preventDefault();
        if (e.target.tagName === 'SMALL') { forgetLogin(h); drawDrop(true); return; }
        inputs.user.value = h; drawDrop(false); cursor('user');
      });
      drop.append(d);
    });
    if (sel >= 0 && !drop.hidden) inputs.user.setAttribute('aria-activedescendant', 'lt-opt-' + sel);
    else inputs.user.removeAttribute('aria-activedescendant');
  };

  for (const s of Object.keys(inputs)) {
    inputs[s].addEventListener('input', () => { sound.tick(); if (s === 'user') { sel = -1; drawDrop(!!inputs.user.value); } cursor(s); });
    inputs[s].addEventListener('keyup', () => cursor(s));
  }
  inputs.user.addEventListener('keydown', (e) => {
    const list = matches();
    if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(sel + 1, list.length - 1); drawDrop(true); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(sel - 1, 0); drawDrop(true); }
    else if (e.key === 'Tab' && !drop.hidden && list.length) { e.preventDefault(); inputs.user.value = list[Math.max(sel, 0)]; drawDrop(false); cursor('user'); }
    else if (e.key === 'Escape') { drawDrop(false); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      if (!drop.hidden && sel >= 0 && list[sel]) inputs.user.value = list[sel];
      drawDrop(false); sel = -1;
      onUser(inputs.user.value.trim());
    }
  });
  inputs.pass.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); onPass(inputs.pass.value); } });
  inputs.guest.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); onGuest(inputs.guest.value.trim()); } });
  ui.querySelector('.lt-term').addEventListener('click', (e) => { if (step && !e.target.closest('button, .lt-drop')) inputs[step].focus(); });

  // The keys under the prompt run the same words as typing them at login:.
  // F1, F3, F5 and F7 press them, as a C64 menu took its options; only at the login prompt, so F5
  // still reloads everywhere else.
  const keys = ui.querySelectorAll('.lt-keys button');
  for (const b of keys) b.addEventListener('click', () => { if (!busy && step === 'user') onUser(b.dataset.cmd); });
  const fkey = (e) => {
    if (!ui.isConnected) { removeEventListener('keydown', fkey); return; }
    const b = [...keys].find((k) => k.dataset.key === e.key);
    if (b && !busy && step === 'user') { e.preventDefault(); b.click(); }
  };
  addEventListener('keydown', fkey);

  const deskDead = () => !desk.pwr || !desk.link;
  function onUser(u) {
    if (!u || deskDead()) return;
    echo('login: ', u);
    const cmd = u.toLowerCase();
    if (cmd === 'guest') {
      if (!state().isGuest) $('auth-guest-link').click();
      show('guest');
      return;
    }
    if (cmd === 'register' || cmd === 'new') { classic(() => { if (!state().isRegister) $('auth-toggle-link').click(); }); return; }
    if (cmd === 'forgot') { classic(() => $('auth-forgot-link').click()); return; }
    if (cmd === 'classic') { classic(); return; }
    $('auth-username').value = u;
    show('pass');
  }
  function onPass(p) {
    if (!p || deskDead()) return;
    echo('password: ', '');
    $('auth-password').value = p;
    submit(inputs.user.value.trim());
  }
  function onGuest(name) {
    if (!name || deskDead()) return;
    echo('name: ', name);
    $('auth-handle').value = name;
    submit(null);
  }

  // Press the form's own button and read its answer: the screen hiding is success, a line in
  // #auth-error is a refusal.
  async function submit(user) {
    if (busy) return;
    busy = true;
    for (const k in lines) lines[k].hidden = true;
    hint.hidden = true;
    const err = $('auth-error');
    err.textContent = '';
    ui.querySelector('.lt-term').classList.add('lt-loading');
    const bar = document.createElement('span');
    bar.className = 'lt-d';
    bar.textContent = 'checking credentials ';
    out.append(bar);
    const ticks = Object.assign(document.createElement('span'), { className: 'lt-c' });
    out.append(ticks, document.createTextNode('\n'));
    const spin = setInterval(() => { ticks.textContent = ticks.textContent.length >= 6 ? '' : ticks.textContent + '▮'; }, 70);
    $('auth-submit').click();
    const answer = await new Promise((res) => {
      const t = setInterval(() => {
        if (getComputedStyle(screen).display === 'none') { clearInterval(t); res({ ok: true }); }
        else if (err.textContent.trim() && !state().authPending) { clearInterval(t); res({ ok: false, why: err.textContent.trim() }); }
      }, 50);
    });
    clearInterval(spin);
    ui.querySelector('.lt-term').classList.remove('lt-loading');
    ticks.textContent = '▮'.repeat(6);
    busy = false;
    sound.beep(answer.ok);
    if (answer.ok) {
      if (user) keepLogin(user);
      finish();
      return;
    }
    await type('?' + answer.why.toUpperCase().replace(/\.$/, '') + '  ERROR', 'lt-r', 80);
    await type('');
    inputs.pass.value = '';
    $('auth-password').value = '';
    if (step === 'guest') show('guest', inputs.guest.value);
    else show('user', inputs.user.value);
  }

  // The plain form, with the terminal gone. `then` runs once it's back.
  function classic(then) {
    finish();
    screen.classList.remove('lt-on');
    $('auth-username').focus();
    if (then) then();
  }
  function finish() {
    import('./login-city.js').then((m) => m.stopLoginCity()).catch(() => {});
    ui.remove();
    sound.closeSound();
    screen.classList.remove('lt-on');
    // A later logout shows the auth screen again; the terminal comes back with it.
    whenHidden(() => whenLoginShows(start));
  }
  function whenHidden(fn) {
    const t = setInterval(() => { if (getComputedStyle(screen).display === 'none') { clearInterval(t); fn(); } }, 1000);
  }

  show('user', '');
}

const state = () => authState;

// The tube's bulge: an SVG displacement filter whose map reads each point from further out by the
// square of its distance from the centre (a barrel), drawn once into a small canvas. Used on the text
// screen, which repaints only as it types; the city repaints every frame, so it gets the tube's
// shape and highlight from CSS instead.
function bulge(ui) {
  if (document.getElementById('lt-bulge')) return;
  const W = 128, H = 96, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (x / (W - 1)) * 2 - 1, ny = (y / (H - 1)) * 2 - 1, r2 = nx * nx + ny * ny;
    const i = (y * W + x) * 4;
    // Each point reads from further out than itself, more so toward the rim: the middle swells
    // and the edges crowd together, as a bowed tube looks. The other sign caves the glass in.
    img.data[i] = 128 + nx * r2 * 127 / 2;       // R: sideways
    img.data[i + 1] = 128 + ny * r2 * 127 / 2;   // G: up and down
    img.data[i + 2] = 128; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0';
  svg.innerHTML = `<filter id="lt-bulge" x="0" y="0" width="1" height="1" filterUnits="objectBoundingBox" primitiveUnits="objectBoundingBox" color-interpolation-filters="sRGB">
    <feImage href="${cv.toDataURL()}" x="0" y="0" width="1" height="1" preserveAspectRatio="none" result="map"/>
    <feDisplacementMap in="SourceGraphic" in2="map" scale="0.07" xChannelSelector="R" yChannelSelector="G"/>
  </filter>`;
  ui.append(svg);
}

