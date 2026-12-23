// The 18+ warning and birth-year question, in front of the login (docs/systems-adult-warning.md).
// Shown once per browser, before a saved login is used, and again only when WARNING_VERSION
// goes up. What it says and the age sum are /shared/adult-warning.js.
//
// The birth date never leaves this page and is never stored. What's kept is the version that
// was agreed to, which net.js puts on every sign-in as `adult`; the server turns away a
// sign-in without it. Somebody too young is held for a day, so going back and typing another
// year isn't the answer.

import { makeDial } from './dial.js';
import { ADULT_AGE, WARNING_ITEMS, WARNING_VERSION, ageCheck, warningAccepted } from '/shared/adult-warning.js';

const OK_KEY = 'architect_adult_ok';
const YOUNG_KEY = 'architect_adult_wait';
const YOUNG_MS = 24 * 60 * 60 * 1000;

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked: asked again next visit */ } };

let agreed = false;   // this page's answer, for a browser that won't store one

/** The version this browser has agreed to, for a sign-in message, or undefined. */
export function adultStamp() {
  return agreed || warningAccepted(Number(get(OK_KEY))) ? WARNING_VERSION : undefined;
}

const held = () => Date.now() < Number(get(YOUNG_KEY) || 0);
const leave = () => { location.href = 'about:blank'; };

/** Puts the warning up unless this browser has been through it. `onPass` runs when it's answered. */
export function initAdultGate(onPass) {
  if (adultStamp() || document.getElementById('adult-gate')) return;

  const gate = document.createElement('div');
  gate.id = 'adult-gate';
  gate.setAttribute('role', 'dialog');
  gate.setAttribute('aria-modal', 'true');
  gate.setAttribute('aria-labelledby', 'adult-title');
  gate.setAttribute('aria-describedby', 'adult-about');

  // Everything behind it is out of reach until it's answered. The boot screen is over the top
  // of it and takes itself away, so it's left alone.
  const behind = [...document.body.children].filter((el) => !el.inert && el.id !== 'boot-screen' && !/^(SCRIPT|STYLE)$/.test(el.tagName));
  for (const el of behind) el.inert = true;

  if (held()) tooYoung(gate);
  else ask(gate, () => {
    agreed = true;
    set(OK_KEY, String(WARNING_VERSION));
    for (const el of behind) el.inert = false;
    gate.remove();
    onPass?.();
  });
  document.body.appendChild(gate);
  focusWhenSeen(gate);
}

const two = (i) => String(i).padStart(2, '0');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DIGITS = Array.from({ length: 10 }, (_, i) => ({ label: String(i), code: String(i) }));

// The birth year on three dials, 19 or 20 then two digits, so no year is more than a few turns
// away. The month and day are a second bank that slides out only for the year that needs it.
// Behind "Type it instead" is a plain box, for a phone's screen reader or anybody who'd rather.
function ask(gate, pass) {
  gate.innerHTML = `
    <form class="adult-card" autocomplete="off" novalidate>
      <div class="adult-stripe" aria-hidden="true"></div>
      <div class="adult-head"><span class="adult-mark" aria-hidden="true">${ADULT_AGE}+</span>
        <div><div class="adult-form" aria-hidden="true">INTAKE // FORM ${ADULT_AGE}</div><h1 id="adult-title">Adults only</h1></div></div>
      <div id="adult-about">
        <p>Architect contains:</p>
        <ul>${WARNING_ITEMS.map((t) => `<li>${t}</li>`).join('')}</ul>
        <p>Assume you'll meet all of it.</p>
      </div>
      <div class="adult-ask">
        <div class="adult-q" id="adult-q">What year were you born?</div>
        <div class="dial-bank" data-dials role="group" aria-labelledby="adult-q" aria-describedby="adult-error adult-note">
          <i class="dial-bolt" aria-hidden="true"></i><i class="dial-bolt" aria-hidden="true"></i><i class="dial-bolt" aria-hidden="true"></i><i class="dial-bolt" aria-hidden="true"></i>
          <div class="dial-set"><div class="dial-plate" aria-hidden="true">Year</div><div class="dial-row" data-year></div></div>
          <div class="dial-set" data-date hidden><div class="dial-plate" aria-hidden="true">Month</div><div class="dial-row" data-month></div></div>
          <div class="dial-set" data-date hidden><div class="dial-plate" aria-hidden="true">Day</div><div class="dial-row" data-day></div></div>
        </div>
        <div class="auth-field adult-typed" hidden><input id="adult-typed" type="text" inputmode="numeric" maxlength="10" placeholder="YYYY" aria-labelledby="adult-q" aria-describedby="adult-error adult-note" /></div>
        <button type="button" class="auth-linkbtn adult-swap" data-swap>Type it instead</button>
      </div>
      <div class="auth-error" id="adult-error" role="alert"></div>
      <button type="submit" class="auth-btn">Let me in</button>
      <p class="adult-note" id="adult-note">By going in you confirm you're ${ADULT_AGE} or over, and old enough for this where you live. We don't keep your date of birth.</p>
      <button type="button" class="auth-linkbtn" data-leave>Leave</button>
    </form>`;
  const $ = (q) => gate.querySelector(q);
  const err = $('#adult-error'), typed = $('#adult-typed'), bank = $('.dial-bank'), submit = $('[type="submit"]');
  const dates = gate.querySelectorAll('[data-date]');
  let typing = false;

  const yearTurned = () => { err.textContent = ''; for (const el of dates) el.hidden = true; month?.clear(); day?.clear(); };
  const quiet = () => { err.textContent = ''; };
  let month = null, day = null;
  const century = makeDial({ name: 'Year, first two digits', wide: true, options: ['19', '20'].map((c) => ({ label: c, code: c })), onChange: yearTurned });
  const tens = makeDial({ name: 'Year, third digit', options: DIGITS, onChange: yearTurned });
  const ones = makeDial({ name: 'Year, last digit', options: DIGITS, onChange: yearTurned, onDone: () => { if (dates[0].hidden) submit.focus(); } });
  month = makeDial({ name: 'Month', wide: true, options: MONTHS.map((m, i) => ({ label: m.slice(0, 3), code: two(i + 1), say: m })), onChange: quiet });
  day = makeDial({ name: 'Day', wide: true, options: Array.from({ length: 31 }, (_, i) => ({ label: two(i + 1), code: two(i + 1) })), onChange: quiet, onDone: () => submit.focus() });
  century.el.dataset.first = '';
  $('[data-year]').append(century.el, tens.el, ones.el);
  $('[data-month]').append(month.el);
  $('[data-day]').append(day.el);

  typed.addEventListener('input', quiet);
  $('[data-swap]').addEventListener('click', (e) => {
    typing = !typing;
    bank.hidden = typing;
    $('.adult-typed').hidden = !typing;
    e.target.textContent = typing ? 'Use the dials' : 'Type it instead';
    quiet();
    (typing ? typed : century.el).focus();
  });
  $('[data-leave]').addEventListener('click', leave);

  // Enter on a dial is Enter on the form: a dial is a div, so the browser doesn't do it
  bank.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); gate.querySelector('form').requestSubmit(); } });

  // what's on the dials or in the box, as ageCheck takes it
  const answer = () => {
    if (typing) {
      const [year, m, d] = typed.value.trim().split(/[^0-9]+/);
      return { year, ...(m ? { month: m, day: d || '' } : {}) };
    }
    const parts = [century, tens, ones].map((x) => x.code());
    return { year: parts.every(Boolean) ? parts.join('') : '', ...(dates[0].hidden ? {} : { month: month.code(), day: day.code() }) };
  };
  gate.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const a = answer(), r = ageCheck(a), dated = a.month != null;
    if (r.state === 'adult') return pass();
    if (r.state === 'young') { set(YOUNG_KEY, String(Date.now() + YOUNG_MS)); tooYoung(gate, r.year); gate.querySelector('[data-first]').focus(); return; }
    if (r.state === 'date') {
      if (typing) { err.textContent = `That one's close. Add the month and day, like ${a.year}-03-14.`; typed.focus(); return; }
      for (const el of dates) el.hidden = false;
      month.repaint(); day.repaint();
      err.textContent = 'That one\'s close. Set the month and day.';
      month.focus();
      return;
    }
    if (typing) { err.textContent = dated ? `That isn't a date. Try it like ${a.year || 1990}-03-14.` : 'Type the year as four digits, like 1990.'; typed.focus(); return; }
    const bad = dated ? [month, day] : [century, tens, ones], unset = bad.find((x) => !x.code());
    err.textContent = unset ? (dated ? 'Set the month and the day.' : 'Set all three year dials.') : dated ? 'That isn\'t a date. Check the month and day.' : 'Nobody was born then. Check the year.';
    (unset || bad[0]).focus();
  });
}

function tooYoung(gate, year) {
  const when = !year ? 'Come back when you are.'
    : year === new Date().getFullYear() ? 'Come back on your birthday.'
      : `Come back in ${year}. It'll be worse by then.`;
  gate.innerHTML = `
    <div class="adult-card">
      <div class="adult-stripe" aria-hidden="true"></div>
      <div class="adult-head"><span class="adult-mark" aria-hidden="true">${ADULT_AGE}+</span>
        <div><div class="adult-form" aria-hidden="true">INTAKE // REFUSED</div><h1 id="adult-title">Not yet</h1></div></div>
      <p id="adult-about">You have to be ${ADULT_AGE} to play Architect. ${when}</p>
      <button type="button" class="auth-btn" data-leave data-first>Leave</button>
    </div>`;
  gate.querySelector('[data-leave]').addEventListener('click', leave);
}

// The boot screen covers the page for its first few seconds; focus moved under it would be
// announced behind it, and lost if it takes focus back.
function focusWhenSeen(gate) {
  const go = () => {
    if (!gate.isConnected) return true;
    if (document.getElementById('boot-screen')) return false;
    gate.querySelector('[data-first]')?.focus();
    return true;
  };
  if (go()) return;
  const t = setInterval(() => { if (go()) clearInterval(t); }, 200);
}
