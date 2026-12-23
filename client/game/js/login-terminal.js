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
// manager: the two prompts are a real username and current-password pair in one form, both on
// screen at once, so a password manager fills them together and one Enter signs in.

import { loadCss } from '/shared/dom.js';
import { state as authState } from './state.js';
import * as sound from './login-sound.js';

const HISTORY_KEY = 'architect_login_history';
const HISTORY_MAX = 6;
const COMMANDS = ['guest', 'register', 'forgot', 'classic'];
const SIG_SEGS = 32;   // the SIG meter's segments

const $ = (id) => document.getElementById(id);
const store = {
  get() { try { const v = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); if (!Array.isArray(v)) return [];
    // Logins are case-blind (the server lowercases them), so Cyd and cyd are one entry.
    const seen = new Set();
    return v.filter((x) => typeof x === 'string' && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase())); } catch { return []; } },
  set(list) { try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_MAX))); } catch { /* private mode */ } },
};
// The name remember.js filled in at load, read before this terminal writes to that field.
let remembered = '';
function savedLogins() {
  const list = store.get();
  if (remembered && !list.some((x) => x.toLowerCase() === remembered.toLowerCase())) list.unshift(remembered);
  return list;
}
const keepLogin = (u) => store.set([u, ...store.get().filter((x) => x.toLowerCase() !== u.toLowerCase())]);
const forgetLogin = (u) => store.set(store.get().filter((x) => x.toLowerCase() !== u.toLowerCase()));

// The terminal belongs to the Cockpit skin (Settings → Interface → Cockpit, osiris.js); the
// classic interface keeps the classic form. Read from the saved setting, since the skin itself
// loads after this.
function cockpitChosen() {
  try { return JSON.parse(localStorage.getItem('architect_settings') || '{}').skin === 'osiris'; } catch { return false; }
}

function worldWanted() {
  try { return !/^(textgames|log)$/.test(localStorage.getItem('architect_display_rung_pref') || ''); } catch { return true; }
}

function wanted() {
  if (!cockpitChosen()) return false;
  if (new URLSearchParams(location.search).has('classic')) return false;
  if (document.documentElement.dataset.density === 'compact') return false;
  try { if (localStorage.getItem('architect_display_rung_pref') === 'log') return false; } catch { /* private mode */ }
  return true;
}

// Waits for the login to be what's on screen: the boot screen gone and the auth screen shown
// (an auto-login hides it, and a failed one shows it again later), with the 18+ warning answered.
function whenLoginShows(fn) {
  const screen = $('auth-screen');
  const shown = () => !$('boot-screen') && !$('adult-gate') && screen && getComputedStyle(screen).display !== 'none';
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
  // ⚠ THE WORLD WARMS BEHIND EVERY LOGIN SCREEN, NOT ONLY THE TERMINAL'S. GLASS's shaders, the room programs, the
  // people's minute-long figure compile and the Lite chunks round where this device last stood (login-city.js
  // pageLoads) used to start only under the cockpit skin's terminal, so the classic form's players compiled all of it
  // after they were in the world. Not on the text rungs, which draw none of it.
  if (worldWanted()) import('./login-city.js').then((m) => m.preloadLoginCity()).catch(() => {});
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
  ui.className = 'lt-root lt-city-off';   // the city monitor starts switched off
  ui.innerHTML = `
    <div class="lt-desk">
    <div class="lt-head" aria-hidden="true"><i class="lt-grille"></i><i class="lt-lamp on"></i><i class="lt-lamp"></i><span>ARCHITECT</span><i class="lt-lamp"></i><i class="lt-lamp on"></i><i class="lt-grille"></i></div>
    <div class="lt-mon lt-mon-city">
      <i class="lt-bolt" aria-hidden="true"></i><i class="lt-bolt" aria-hidden="true"></i><i class="lt-bolt" aria-hidden="true"></i><i class="lt-bolt" aria-hidden="true"></i>
      <div class="lt-plate" aria-hidden="true"><span>CH-1 // COLDWATER</span><span class="lt-live"><b>●</b> LIVE</span></div>
      <div class="lt-glass lt-city" aria-hidden="true"><div class="lt-screen lt-cityscr"><canvas class="lt-static" width="160" height="120"></canvas><div class="lt-tag">SEARCHING…</div><div class="lt-camboot" aria-hidden="true" hidden><div class="lt-cb-bars"></div><pre class="lt-cb-txt"></pre></div></div></div>
      <div class="lt-badge"><span aria-hidden="true">BASIN·VU <em>14</em></span><button type="button" class="lt-sw lt-monsw" data-sw="mon" role="switch" aria-checked="false" aria-label="City monitor power"><span class="lt-lbl">POWER</span><span class="lt-tog"><i></i></span><i class="lt-pled"></i></button></div>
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
      <div class="lt-seq" aria-live="polite" hidden></div>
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
          <button type="button" data-cmd="guest" data-key="F1"><kbd>F1</kbd>GUEST</button><button type="button" data-cmd="register" data-key="F3"><kbd>F3</kbd>REGISTER</button><button type="button" data-cmd="forgot" data-key="F5"><kbd>F5</kbd>FORGOT PW</button><button type="button" data-cmd="classic" data-key="F7"><kbd>F7</kbd>CLASSIC</button><button type="button" data-cmd="remember" data-key="F8" aria-pressed="false"><kbd>F8</kbd>REMEMBER: <span class="lt-rem">OFF</span></button>
        </div>
        <button type="button" class="lt-savedkey"><kbd>↓</kbd> SAVED LOGINS</button>
      </div>
      </div></div>
      <div class="lt-badge"><span>BASIN·VU <em>14</em></span><i class="lt-pled"></i></div>
    </div>
    <div class="lt-deck" role="group" aria-label="Desk controls">
      <div class="lt-meter lt-tune"><div class="lt-tune-top">      <span class="lt-lbl" aria-hidden="true">SIG</span><div class="lt-leds lt-sigleds" aria-hidden="true">${'<i></i>'.repeat(SIG_SEGS)}</div><span class="lt-acq" aria-hidden="true">ACQ</span><span class="lt-dir" aria-hidden="true"><i class="lt-dir-up">▲</i><i class="lt-dir-dn">▼</i></span><span class="lt-fine"><button type="button" class="lt-knob lt-fknob" aria-label="Fine tune"><i></i></button><span class="lt-lbl">FINE</span></span><span class="lt-readout lt-freq" aria-hidden="true">65.0</span></div><div class="lt-tune-dial" aria-hidden="true"><div class="lt-scale"><div class="lt-sheen"></div>${[40, 50, 60, 70, 80, 90].map((n) => `<em style="--at:${(n - 40) / 50}">${n}</em>`).join('')}<b class="lt-blip"></b><b class="lt-needle"><i></i></b></div><span class="lt-tubes"><i></i><i></i><i></i></span></div></div>
      <div class="lt-bank">
        <button type="button" class="lt-sw" data-sw="pwr" role="switch" aria-checked="true" aria-label="Power"><span class="lt-led"></span><span class="lt-tog"><i></i></span><span class="lt-lbl">PWR</span></button>
        <button type="button" class="lt-sw" data-sw="link" role="switch" aria-checked="true" aria-label="Link"><span class="lt-led"></span><span class="lt-tog"><i></i></span><span class="lt-lbl">LINK</span></button>
        <button type="button" class="lt-sw" data-sw="aux" role="switch" aria-checked="true" aria-label="Sound"><span class="lt-led"></span><span class="lt-tog"><i></i></span><span class="lt-lbl">AUX</span></button>
        <button type="button" class="lt-sw" data-sw="full" role="switch" aria-checked="false" aria-label="Full screen"><span class="lt-led"></span><span class="lt-tog"><i></i></span><span class="lt-lbl">FULL</span></button>
      </div>
      <div class="lt-meter lt-baud"><span class="lt-lbl">BAUD</span><span class="lt-dial"><em style="--a:-78deg">300</em><em style="--a:-28deg">1200</em><em style="--a:28deg">2400</em><em style="--a:78deg">9600</em><button type="button" class="lt-knob" aria-label="Baud rate: typing speed"><i></i></button></span><span class="lt-readout">2400</span><div class="lt-leds lt-baudleds" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></div>
    </div>
    </div>`;
  ui.prepend(buildRoom());
  screen.classList.add('lt-on');
  screen.append(ui);
  unpend();
  bulge(ui);
  const out = ui.querySelector('.lt-out'), said = ui.querySelector('.lt-said'), hint = ui.querySelector('.lt-hint');
  const c64 = ui.querySelector('.lt-c64');
  new MutationObserver(() => { c64.scrollTop = desk.link && !seqing ? c64.scrollHeight : 0; }).observe(c64, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });

  // The desk's state (its switches and knob are wired below), and the prompt's, declared up
  // here because a switch can be thrown while the welcome is still typing.
  // It starts warm: PWR and LINK on, AUX on and FULL off, 9600 baud. Throw PWR off and on for the cold boot.
  // `mon` is the city monitor's own switch, on its bezel; it starts off, and the tube is lit only with PWR on too.
  const desk = { mon: false, pwr: true, link: true, aux: true, full: !!document.fullscreenElement, baud: 3 };
  const cityLit = () => desk.pwr && desk.mon;
  // The camera draws nothing for a dark tube. Set before startLoginCity below, since it outlives a logout.
  const pauseCity = () => import('./login-city.js').then((m) => m.pauseLoginCity(!cityLit())).catch(() => {});
  pauseCity();
  const BAUDS = [300, 1200, 2400, 9600];
  const SPEED = [0.3, 0.65, 1, 2.6];   // how much faster than the scripted speed each rate types
  const baudRate = () => SPEED[desk.baud];
  let step = null, sel = -1, busy = false, inputs = {};
  // The login and password lines show together; step is whichever has the focus.
  const atLogin = () => step === 'user' || step === 'pass';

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
  import('./login-city.js').then((m) => m.preloadLoginCity()).catch(() => {});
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
  // The picture comes in once the modem is connected; at login it already is, so the city tunes in when it loads.
  let online = true;
  // Until the city's first picture is in, the SIG LEDs sweep end to end like a scanner hunting the carrier.
  let acquiring = true, sweepAt = 0;
  const tuneMeter = ui.querySelector('.lt-tune');
  const setAcquiring = (on) => { acquiring = on; tuneMeter.classList.toggle('lt-acquiring', on); };
  setAcquiring(true);
  const sweep = () => {
    const n = sigLeds.length, k = sweepAt++ % (2 * n - 2), at = k < n ? k : 2 * n - 2 - k;
    sigLeds.forEach((el, i) => { el.classList.toggle('on', Math.abs(i - at) <= 2); el.classList.remove('pk'); el.style.setProperty('--lv', 1); });
  };
  // Green, then amber from 58% and red from 83%, as the old 12-segment strip was.
  sigLeds.forEach((el, i) => { const f = i / sigLeds.length; el.classList.toggle('y', f >= 0.58 && f < 0.83); el.classList.toggle('r', f >= 0.83); });
  // The leading segment lights in part (--lv), so the bar moves smoothly; a peak tick holds the
  // highest reading and falls back a segment at a time.
  let peak = 0, peakAt = 0;
  const meter = (k) => {
    const n = sigLeds.length, v = Math.max(0, Math.min(1, k)) * n, whole = Math.floor(v), now = performance.now();
    if (v >= peak) { peak = v; peakAt = now; } else if (now - peakAt > 700) { peak = Math.max(v, peak - 0.5); peakAt = now - 640; }
    const pk = k > 0 ? Math.min(n - 1, Math.ceil(peak) - 1) : -1;
    sigLeds.forEach((el, i) => {
      const part = i === whole && v - whole > 0.05;
      el.classList.toggle('on', i < whole || part);
      el.style.setProperty('--lv', part ? (v - whole).toFixed(2) : 1);
      el.classList.toggle('pk', i === pk && i >= whole);
    });
  };
  const snow = () => {
    if (!staticOn || !ui.isConnected) return;
    if (cityLit()) {
      const d = noise.data;
      for (let i = 0; i < d.length; i += 4) { const v = Math.random() * 255 | 0; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
      sctx.putImageData(noise, 0, 0);
      if (acquiring && desk.link) sweep(); else meter(Math.min(1, strength + Math.random() * 0.12));
    }
    setTimeout(() => requestAnimationFrame(snow), 50);
  };
  const setStatic = (on) => {
    staticEl.hidden = !on;
    if (on && !staticOn) { staticOn = true; snow(); }
    staticOn = on;
    sound.hiss(on && cityLit() ? 1 - strength : 0);
  };
  setStatic(true);
  // The picture fades up the way a tuned-in signal does: a few false starts, then it holds.
  // Pulling the link mid-way stops it where it is.
  async function acquire() {
    if (!cityUp || !desk.link || !cityLit() || !online) return;
    const me = ++tuning;
    city.classList.add('lt-tuning');
    tag.textContent = 'SEARCHING\u2026';
    const steps = [[0.25, 160], [0.05, 120], [0.5, 220], [0.2, 100], [0.75, 260], [0.95, 400], [1, 0]];
    for (const [k, ms] of steps) {
      if (me !== tuning) return;
      strength = k;
      city.style.setProperty('--lt-sig', k);
      sound.hiss(cityLit() ? 1 - k : 0);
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
  function noSignal() { cityUp = false; setAcquiring(false); dropSignal('NO SIGNAL'); }
  const cityReady = (ok) => { if (!ok) { noSignal(); return; } cityUp = true; setAcquiring(false); acquire(); };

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
  knob.addEventListener('click', (e) => { if (baudDrag) { baudDrag = false; return; } desk.baud = (desk.baud + (e.shiftKey ? 3 : 1)) % BAUDS.length; applyBaud(); sound.clunk(true); });
  // Dragged too: 30 px up or down a detent.
  let baudDrag = false;
  knob.addEventListener('pointerdown', (e) => {
    knob.setPointerCapture(e.pointerId);
    let y0 = e.clientY; baudDrag = false;
    const move = (m) => {
      const steps = Math.trunc((y0 - m.clientY) / 30);
      if (!steps) return;
      y0 -= steps * 30; baudDrag = true;
      const b = Math.max(0, Math.min(3, desk.baud + steps));
      if (b !== desk.baud) { desk.baud = b; applyBaud(); sound.tick(); }
    };
    const up = () => { knob.removeEventListener('pointermove', move); knob.removeEventListener('pointerup', up); knob.removeEventListener('pointercancel', up); };
    knob.addEventListener('pointermove', move); knob.addEventListener('pointerup', up); knob.addEventListener('pointercancel', up);
  });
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
  // shows LOCK while it holds. Wheel, arrows and an up-down drag move it a tenth (Shift, a whole unit).
  const fknob = ui.querySelector('.lt-fknob'), freqEl = ui.querySelector('.lt-freq');
  const dirUp = ui.querySelector('.lt-dir-up'), dirDn = ui.querySelector('.lt-dir-dn');
  // The TUNE strip under the desk: a needle for the knob and a blip where the fault is on the air,
  // soft and wide far off and sharp close in. Drag the needle (or click the strip) to tune directly.
  const band = ui.querySelector('.lt-tune'), scale = band.querySelector('.lt-scale');
  const needle = band.querySelector('.lt-needle'), blip = band.querySelector('.lt-blip');
  let fine = 65, fineWas = '', airNow = null, locked = 0;
  const applyFine = () => {
    import('./login-city.js').then((m) => {
      const [lo, hi] = m.TUNE_RANGE;
      fine = Math.round(Math.max(lo, Math.min(hi, fine)) * 10) / 10;
      fknob.style.setProperty('--lt-turn', (-135 + 270 * (fine - lo) / (hi - lo)) + 'deg');
      const { near, quiet, dir, air } = m.tuneLoginCity(fine);
      airNow = air;
      if (quiet && fineWas !== 'LOCK') locked++;
      const at = (v) => ((v - lo) / (hi - lo)).toFixed(4);
      needle.style.setProperty('--at', at(fine));
      const live = cityLit() && desk.link && air != null;
      blip.classList.toggle('on', live);
      if (live) { blip.style.setProperty('--at', at(air)); blip.style.setProperty('--near', near.toFixed(2)); }
      band.classList.toggle('lt-tuned', quiet && cityLit() && desk.link);
      // The hint shows while there's a signal to find, until the first time it's found.
      band.classList.toggle('lt-hinting', live && !locked);
      // The tubes warm one after another as the needle closes on the fault, all three at the lock.
      band.style.setProperty('--glow', live && desk.pwr ? (quiet ? 1 : near).toFixed(2) : 0);
      // A whisper of hiss while a fault is on the air, quieter as the needle closes in.
      if (!staticOn) sound.hiss(live && desk.pwr ? 0.3 * (1 - near) : 0);
      const text = quiet ? 'LOCK' : fine.toFixed(1);
      if (quiet && fineWas !== 'LOCK' && cityLit()) sound.clunk(true);
      freqEl.textContent = fineWas = text;
      freqEl.style.setProperty('--lt-near', near.toFixed(2));
      freqEl.classList.toggle('lt-lock', quiet);
      // The arrow lamps: which way to turn FINE for the fault on the air. Dark when locked or there's nothing to find.
      const show = cityLit() && desk.link;
      dirUp.classList.toggle('on', show && dir > 0);
      dirDn.classList.toggle('on', show && dir < 0);
      // Once the picture is in, the SIG bars read how close the knob is to the fault's frequency:
      // a bar or two far off, full at the lock. Never fewer than one lit, so it still reads unaligned.
      if (cityLit() && desk.link && !staticOn) meter(quiet ? 1 : Math.max(1 / sigLeds.length, 0.1 + 0.8 * near));
      fknob.setAttribute('aria-label', `Fine tune: ${fine.toFixed(1)}${quiet ? ', locked' : ''}`);
    }).catch(() => {});
  };
  const nudge = (d) => { fine += d; applyFine(); if (desk.pwr) sound.tick(); };
  // A trackpad sends dozens of small wheel events per swipe, so the wheel is summed and steps
  // once per notch's worth (about 50 px) instead of once per event.
  // A notch is a tenth, always; Shift makes it a whole unit.
  let wheelAcc = 0;
  fknob.addEventListener('wheel', (e) => {
    e.preventDefault();
    wheelAcc -= e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    const steps = Math.trunc(wheelAcc / 50);
    if (!steps) return;
    wheelAcc -= steps * 50;
    const step = e.shiftKey ? 1 : 0.1;
    nudge(steps * step);
  }, { passive: false });
  fknob.addEventListener('keydown', (e) => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
    if (d) { e.preventDefault(); nudge(d * (e.shiftKey ? 1 : 0.1)); }
  });
  fknob.addEventListener('pointerdown', (e) => {
    e.preventDefault(); fknob.setPointerCapture(e.pointerId);
    let y0 = e.clientY;
    // 4 px a tenth, at any speed; Shift makes it a whole unit. The TUNE strip is for crossing the dial.
    const move = (m) => {
      const dy = y0 - m.clientY, steps = Math.trunc(dy / 4);
      if (!steps) return;
      y0 -= steps * 4;
      nudge(steps * (m.shiftKey ? 1 : 0.1));
    };
    const up = () => { fknob.removeEventListener('pointermove', move); fknob.removeEventListener('pointerup', up); fknob.removeEventListener('pointercancel', up); };
    fknob.addEventListener('pointermove', move); fknob.addEventListener('pointerup', up); fknob.addEventListener('pointercancel', up);
  });
  // The strip: the needle goes where the pointer is, one pixel always the same distance. Letting go
  // within TUNE_PULL of the signal slides it the rest of the way, as a set's AFC pulls a station in.
  scale.addEventListener('pointerdown', (e) => {
    e.preventDefault(); scale.setPointerCapture(e.pointerId);
    import('./login-city.js').then((m) => {
      const [lo, hi] = m.TUNE_RANGE;
      const put = (x) => { const r = scale.getBoundingClientRect(); fine = lo + (hi - lo) * Math.max(0, Math.min(1, (x - r.left) / r.width)); applyFine(); };
      let last = fine;
      const move = (ev) => { put(ev.clientX); if (desk.pwr && Math.abs(fine - last) >= 1) { sound.tick(); last = fine; } };
      const up = () => {
        scale.removeEventListener('pointermove', move); scale.removeEventListener('pointerup', up); scale.removeEventListener('pointercancel', up);
        if (airNow != null && Math.abs(fine - airNow) <= m.TUNE_PULL) pull(airNow);
      };
      put(e.clientX);
      scale.addEventListener('pointermove', move); scale.addEventListener('pointerup', up); scale.addEventListener('pointercancel', up);
    }).catch(() => {});
  });
  // The pull-in: a few frames' slide onto the frequency, not a jump.
  const pull = (to) => {
    const from = fine, t0 = performance.now();
    const step = () => {
      const k = Math.min(1, (performance.now() - t0) / 220);
      fine = from + (to - from) * (1 - (1 - k) ** 3); applyFine();
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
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

  // ── Reconnect and reboot: throwing LINK back on redials the line, throwing PWR back on cold-boots
  // the machine through its BIOS. Both play on their own sheet over the screen; any switch thrown
  // meanwhile cancels the one running, and Esc hurries it.
  const seqEl = ui.querySelector('.lt-seq');
  let seqGen = 0, seqHurry = false, seqing = false, seqKind = '';
  const seqKey = (e) => { if (seqing && e.key === 'Escape') seqHurry = true; };
  addEventListener('keydown', seqKey);
  function seq(bios) {
    const me = ++seqGen;
    seqHurry = matchMedia('(prefers-reduced-motion: reduce)').matches;
    seqing = true;
    seqEl.textContent = '';
    seqEl.classList.toggle('lt-bios', bios);
    seqEl.hidden = false;
    c64.classList.add('lt-seqing');
    c64.scrollTop = 0;
    const live = () => me === seqGen && ui.isConnected;
    const pause = async (ms) => { if (!seqHurry) await new Promise((r) => setTimeout(r, ms)); return live(); };
    const line = (text = '', cls = '') => {
      const s = Object.assign(document.createElement('span'), { textContent: text + '\n' });
      if (cls) s.className = cls;
      seqEl.append(s);
      if (desk.pwr && text) sound.tick();
      return s;
    };
    const done = () => { if (me !== seqGen) return; unhidePrompt(); seqing = false; seqEl.hidden = true; c64.classList.remove('lt-seqing'); c64.scrollTop = desk.link ? c64.scrollHeight : 0; seqEl.textContent = ''; if (step) inputs[step]?.focus(); };
    return { live, pause, line, done };
  }
  // The link error covers the terminal only once the machine is up and LINK is off.
  const show404 = () => { err404.hidden = desk.link || !desk.pwr || (seqing && seqKind === 'boot'); };
  const unhidePrompt = () => { ui.querySelector('.lt-form').hidden = false; hint.hidden = !atLogin(); };
  const stopSeq = () => { seqGen++; unhidePrompt(); termGlass.classList.remove('lt-loading'); out.querySelector('.lt-splash')?.remove(); seqing = false; seqEl.hidden = true; c64.classList.remove('lt-seqing'); seqEl.textContent = ''; };

  async function reconnect() {
    const s = seq(false);
    s.line('ATZ', 'lt-d');
    if (!await s.pause(260)) return;
    s.line('OK');
    if (!await s.pause(220)) return;
    s.line('ATDT 555-0164', 'lt-d');
    // Off hook: the dial tone, then the number in touch tones (login-sound.js), a dot per key.
    const tones = desk.pwr && !seqHurry ? sound.dial('5550164') : 0;
    const dialing = s.line('DIALING');
    if (tones) {
      if (!await s.pause(1150)) return;
      for (let i = 0; i < 7; i++) { dialing.textContent = 'DIALING' + '.'.repeat(i + 1) + '\n'; if (!await s.pause(160)) return; }
      if (!await s.pause(Math.max(0, tones * 1000 - 1150 - 7 * 160))) return;
    } else {
      for (let i = 0; i < 5; i++) { if (!await s.pause(160)) return; dialing.textContent = 'DIALING' + '.'.repeat(i + 1) + '\n'; }
    }
    // The handshake: the modems agreeing a speed (login-sound.js), with the hiss held down under it.
    sound.hiss(0);
    const shake = desk.pwr ? sound.handshake() : 0;
    if (!await s.pause(Math.max(950, shake * 1000))) return;
    sound.hiss(staticOn && cityLit() ? 1 - strength : 0);
    s.line('CONNECT ' + BAUDS[desk.baud]);
    if (!await s.pause(300)) return;
    s.line('CARRIER DETECTED ON TTY1.');
    s.line('NEGOTIATING BASIN NET SESSION...', 'lt-d');
    if (!await s.pause(500)) return;
    s.line('SESSION RESTORED.', 'lt-a');
    s.line('');
    s.line('READY.');
    if (!await s.pause(600)) return;
    // Connected: the machine's own screen loads, rainbow border and all.
    if (!await loadScreen(s)) return;
    s.done();
    online = true;
    if (cityUp) acquire(); else dropSignal('NO SIGNAL');
  }

  async function reboot() {
    const s = seq(true);
    if (!await s.pause(700)) return;   // the tube warms before the BIOS speaks
    s.line('ARCNET MODULAR BIOS v2.07, An Energy Star Ally', 'lt-hi');
    s.line('Copyright (C) 2071-76, ARCNET Systems Ltd.');
    s.line('');
    s.line('BN-64 CPU at 1.02 MHz');
    const mem = s.line('Memory Test :      0K');
    for (let k = 0; k <= 65536; k += 4096) {
      mem.textContent = 'Memory Test : ' + String(k).padStart(6) + 'K\n';
      if (!await s.pause(45)) return;
    }
    mem.textContent = 'Memory Test :  65536K OK\n';
    mem.className = 'lt-ok';
    sound.beep(true);
    if (!await s.pause(300)) return;
    s.line('');
    s.line('Detecting Primary Master  ... BN-1541 DISK UNIT');
    if (!await s.pause(400)) return;
    s.line('Detecting Primary Slave   ... None');
    if (!await s.pause(300)) return;
    s.line('Detecting Modem on COM1   ... ' + (desk.link ? 'HAYES-COMPATIBLE ' + BAUDS[desk.baud] : 'NO CARRIER'));
    if (!await s.pause(300)) return;
    s.line('Detecting Video           ... CH-1 BASIN·VU 14, CH-2 TTY1');
    if (!await s.pause(500)) return;
    s.line('');
    s.line('Press DEL to enter SETUP', 'lt-hi');
    if (!await s.pause(900)) return;
    seqEl.textContent = '';
    s.line('Verifying DMI Pool Data ........ ');
    if (!await s.pause(400)) return;
    s.line('Boot from Primary Master...');
    if (!await s.pause(300)) return;
    const load = s.line('Loading KERNAL ');
    for (let i = 1; i <= 16; i++) { if (!await s.pause(60)) return; load.textContent = 'Loading KERNAL [' + '#'.repeat(i).padEnd(16, '.') + ']\n'; }
    if (!await s.pause(250)) return;
    s.done();
    // The BIOS is done. With LINK on it dials (and the machine's screen loads once connected);
    // with it off, the link error comes up.
    show404();
    if (desk.link && desk.pwr) { seqKind = 'dial'; reconnect(); }
  }

  // The machine's own screen on its own sheet, title bar, rainbow and font, with a splash first and
  // the welcome typed again as at first load. Run once the link is up. False if it was cut short.
  async function loadScreen(s) {
    seqEl.hidden = true;
    seqEl.classList.remove('lt-bios');
    c64.classList.remove('lt-seqing');
    out.textContent = ''; said.textContent = '';
    ui.querySelector('.lt-form').hidden = true; hint.hidden = true;
    termGlass.classList.add('lt-loading');
    const splash = Object.assign(document.createElement('div'), { className: 'lt-splash' });
    splash.innerHTML = '<b>ARCNET 64</b><i></i><span>ARCNET SYSTEMS LTD.</span><small>(C) 2076  ALL RIGHTS RESERVED</small>';
    out.append(splash);
    sound.beep(true);
    if (!await s.pause(1800)) { splash.remove(); termGlass.classList.remove('lt-loading'); return false; }
    splash.remove();
    skip = seqHurry;
    await type('V4.11  38911 BYTES FREE', 'lt-d', 120);
    await type('');
    await type('READY.', '', 60);
    if (!s.live()) return false;
    await type('WELCOME TO COLDWATER.', 'lt-p', 24);
    for (const l of playerLines(await skyP)) { if (!s.live()) return false; await type(l.toUpperCase(), 'lt-a', 40); }
    await type('');
    skip = false;
    termGlass.classList.remove('lt-loading');
    return s.live();
  }

  // ── The camera's own start-up and shut-down on the city monitor, as an 80s CCD camera ran them:
  // on, its name on black, colour bars under SELF TEST, then a blue field with the checks ticking
  // off before the picture comes in; off, a blue STANDBY for a moment before the tube collapses.
  const camEl = ui.querySelector('.lt-camboot'), camBars = camEl.querySelector('.lt-cb-bars'), camTxt = camEl.querySelector('.lt-cb-txt');
  const cityScr = ui.querySelector('.lt-cityscr');
  let camGen = 0;
  const camShow = (mode, text) => { camEl.hidden = false; camEl.dataset.mode = mode; camBars.hidden = mode !== 'bars'; camTxt.textContent = text; };
  const camHide = () => { camEl.hidden = true; camEl.classList.remove('lt-cb-out'); };
  async function camBoot(on) {
    const me = ++camGen;
    const hold = (ms) => new Promise((r) => setTimeout(r, ms)).then(() => me === camGen && desk.pwr === on);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { camHide(); return; }
    if (!on) {
      cityScr.classList.add('lt-cb-hold');   // keeps the tube up until STANDBY has shown
      camShow('blue', '\n\n      STANDBY\n\n   CAM 01  OFF');
      const ok = await hold(650);
      cityScr.classList.remove('lt-cb-hold');
      if (ok) setTimeout(() => { if (me === camGen) camHide(); }, 450);
      return;
    }
    cityScr.classList.remove('lt-cb-hold');
    camShow('black', 'BASIN·VU  CCD-14\nVER 1.02  (C)2061');
    if (!await hold(650)) return;
    camShow('bars', 'SELF TEST');
    if (!await hold(800)) return;
    const checks = ['IRIS .......... OK', 'WHITE BAL ..... OK', 'AGC ........... ON', 'SYNC .......... INT', 'TBC ........... OK'];
    let txt = 'CAM 01  INITIALIZE\n\n';
    camShow('blue', txt);
    for (const c of checks) { if (!await hold(190)) return; txt += c + '\n'; camTxt.textContent = txt; if (desk.aux) sound.tick(); }
    if (!await hold(450)) return;
    camEl.classList.add('lt-cb-out');
    if (!await hold(300)) return;
    camHide();
  }

  const showMon = () => { ui.classList.toggle('lt-city-off', !desk.mon); cityScr.classList.remove('lt-cut'); };
  const flip = {
    // The city monitor's own switch. With PWR off it only moves, and the desk's power-up reads where it was left.
    mon(on) {
      if (!desk.pwr) return;
      camGen++; camHide(); cityScr.classList.remove('lt-cb-hold', 'lt-was-off');
      showMon();
      pauseCity();
      sound.power(on);
      if (!on) { tuning++; cityScr.classList.add('lt-cut'); sound.hiss(0); meter(0); return; }
      cityScr.classList.add('lt-was-off');
      cityScr.addEventListener('animationend', () => cityScr.classList.remove('lt-was-off'), { once: true });
      // The tube comes up on static, then tunes in if the camera and the line are there.
      dropSignal(!desk.link ? 'NO CARRIER' : cityUp || acquiring ? 'SEARCHING…' : 'NO SIGNAL');
      acquire();
    },
    pwr(on) {
      online = false;
      if (on) dropSignal(desk.link ? 'SEARCHING…' : 'NO CARRIER');
      ui.classList.remove('lt-cold');
      if (on) showMon();
      if (desk.mon) camBoot(on);
      for (const el of ui.querySelectorAll('.lt-screen')) {
        if (el === cityScr && !desk.mon) continue;   // switched off at its own bezel: it stays dark
        el.classList.toggle('lt-was-off', on);
        if (on) el.addEventListener('animationend', () => el.classList.remove('lt-was-off'), { once: true });
      }
      ui.classList.toggle('lt-pwr-off', !on);
      pauseCity();
      sound.power(on);
      sound.hiss(cityLit() && staticOn ? 1 - strength : 0);
      if (!cityLit()) meter(0); else if (!staticOn) meter(1);
      if (on) { seqKind = 'boot'; reboot(); } else stopSeq();
      show404();
    },
    link(on) {
      online = false;
      if (on) dropSignal('SEARCHING…');
      ui.classList.toggle('lt-link-off', !on);
      show404();
      if (!on) c64.scrollTop = 0;   // the error fills the screen from the top
      // With the power off, or while it boots, the switch only moves: the boot's end dials if it's on.
      if (!desk.pwr || (seqing && seqKind === 'boot')) { if (!on) dropSignal('NO CARRIER'); return; }
      if (!on) { dropSignal('NO CARRIER'); sound.beep(false); if (seqKind === 'dial') stopSeq(); }
      else { seqKind = 'dial'; reconnect(); }
    },
    aux(on) { sound.setMuted(!on); },
    // FULL works with the power off too; only its lamp waits for PWR.
    full(on) {
      const p = on ? document.documentElement.requestFullscreen?.() : (document.fullscreenElement ? document.exitFullscreen?.() : null);
      p?.catch?.(() => syncFull());
    },
  };
  // Esc or the browser can leave full screen behind the switch's back, so it follows the document.
  const fullBtn = ui.querySelector('.lt-sw[data-sw="full"]');
  function syncFull() { desk.full = !!document.fullscreenElement; fullBtn?.setAttribute('aria-checked', String(desk.full)); }
  document.addEventListener('fullscreenchange', syncFull);
  syncFull();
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
  // The warm start: the machine's on and the line's up, so the welcome types. The city
  // monitor waits for its own switch, then tunes in once its picture is ready (cityReady → acquire). The cold boot is still
  // there: throw PWR off and on again.
  show404();
  if (!cityUp) dropSignal('SEARCHING…');

  // Sound starts on the first key or click (a browser won't play before one).
  const unlock = () => { sound.unlockSound(); sound.hiss(staticOn && cityLit() ? 1 - strength : 0); };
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
  const forgotKey = ui.querySelector('.lt-keys [data-cmd="forgot"]');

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
    const pair = s === 'user' || s === 'pass';
    for (const k in lines) lines[k].hidden = pair ? k === 'guest' : k !== s;
    hint.hidden = !pair;
    inputs[s].value = value;
    inputs[s].focus();
    cursor(s);
  };
  // Only the focused line shows the block cursor.
  for (const s of ['user', 'pass']) {
    inputs[s].addEventListener('focus', () => {
      step = s;
      const other = s === 'user' ? 'pass' : 'user';
      lines[other].querySelector('.lt-ghost').textContent = '';
      cursor(s);
    });
  }

  const matches = () => { const v = inputs.user.value; return savedLogins().filter((h) => h.startsWith(v)); };
  const drawDrop = (open) => {
    const typed = inputs.user.value;
    let list = open ? matches() : [];
    // A name typed in full needs no list over the keys; light FORGOT PW instead.
    if (list.length === 1 && list[0] === typed) list = [];
    forgotKey.classList.toggle('lt-hot', !!typed && savedLogins().includes(typed));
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
        // A click on a saved login logs in as it, as Enter on it does.
        inputs.user.value = h; drawDrop(false); sel = -1; cursor('user');
        onUser(h);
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
  // The mouse gets the same list as the down arrow: click to show every saved login, again to hide it.
  const savedKey = ui.querySelector('.lt-savedkey');
  savedKey.hidden = !savedLogins().length;
  savedKey.addEventListener('mousedown', (e) => e.preventDefault());
  savedKey.addEventListener('click', () => {
    if (busy || !atLogin()) return;
    if (drop.hidden) { inputs.user.value = ''; sel = -1; drawDrop(true); } else drawDrop(false);
    cursor('user'); inputs.user.focus();
  });

  // The keys under the prompt run the same words as typing them at login:.
  // F1, F3, F5, F7 and F8 press them, as a C64 menu took its options; only at the login prompt, so F5
  // still reloads everywhere else.
  const keys = ui.querySelectorAll('.lt-keys button');
  // F8 is the classic form's Remember me box, shown as ON/OFF: the terminal submits that form, so
  // the box is what decides whether this browser keeps a sign-in token (remember.js).
  const remBox = $('auth-remember');
  const remKey = ui.querySelector('.lt-keys [data-cmd="remember"]');
  const drawRem = () => {
    const on = !!remBox?.checked;
    remKey.setAttribute('aria-pressed', String(on));
    remKey.querySelector('.lt-rem').textContent = on ? 'ON' : 'OFF';
  };
  drawRem();
  for (const b of keys) b.addEventListener('click', () => {
    if (busy || !atLogin()) return;
    if (b.dataset.cmd === 'remember') { if (remBox) remBox.checked = !remBox.checked; drawRem(); return; }
    onUser(b.dataset.cmd);
  });
  const fkey = (e) => {
    if (!ui.isConnected) { removeEventListener('keydown', fkey); return; }
    const b = [...keys].find((k) => k.dataset.key === e.key);
    if (b && !busy && atLogin()) { e.preventDefault(); b.click(); }
  };
  addEventListener('keydown', fkey);

  const deskDead = () => !desk.pwr || !desk.link || seqing;
  function onUser(u) {
    if (!u || deskDead()) return;
    const cmd = u.toLowerCase();
    if (COMMANDS.includes(cmd) || cmd === 'new') echo('login: ', u);
    if (cmd === 'guest') {
      if (!state().isGuest) $('auth-guest-link').click();
      show('guest');
      return;
    }
    if (cmd === 'register' || cmd === 'new') { classic(() => { if (!state().isRegister) $('auth-toggle-link').click(); }); return; }
    if (cmd === 'forgot') { classic(() => $('auth-forgot-link').click()); return; }
    if (cmd === 'classic') { classic(); return; }
    $('auth-username').value = u;
    // A password already there (filled by the browser with the login) signs in at once.
    if (inputs.pass.value) onPass(inputs.pass.value);
    else inputs.pass.focus();
  }
  function onPass(p) {
    if (deskDead()) return;
    const u = inputs.user.value.trim();
    if (!u) { inputs.user.focus(); return; }
    if (!p) { inputs.pass.focus(); return; }
    echo('login: ', u);
    echo('password: ', '');
    $('auth-username').value = u;
    $('auth-password').value = p;
    submit(u);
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


// The room behind the desk: steel wall panels, a couple of cables slung across the top, a
// cool light falling on the wall above the desk, and now and then a car's headlights
// crossing slowly through the blinds.
function buildRoom() {
  const room = document.createElement('div');
  room.className = 'lt-room';
  room.setAttribute('aria-hidden', 'true');
  room.innerHTML = '<i class="lt-wash"></i><i class="lt-blinds"></i>'
    + '<svg class="lt-cables" viewBox="0 0 1000 120" preserveAspectRatio="none">'
    + '<path d="M-10 4 C 220 96, 420 90, 560 10"/><path class="t" d="M380 -4 C 560 70, 820 70, 1010 6"/></svg>'
    + '<i class="lt-floor"></i>';
  return room;
}
