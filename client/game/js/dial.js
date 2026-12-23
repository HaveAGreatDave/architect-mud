// A sliding dial: a numbered drum in a steel window, for picking one value off a short list.
// Drag it, flick it, scroll it, tap the number above or below, use the arrow keys, or type.
// Left and right move between the dials of one bank, and typing a full value moves on by
// itself. The look is `.dial` in styles.css. First used by the 18+ warning (adult-gate.js).
//
// It starts on a blank face, so nothing is chosen for anybody.

const ROWS = 2;           // faces drawn either side of the middle one
const TURN = 34;          // degrees of drum between two faces
const WHEEL_STEP = 40;    // scroll px a face takes

const still = () => document.documentElement.dataset.motion === 'off'
  || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const wrap = (i, n) => ((i % n) + n) % n;

/**
 * One typed digit against a dial's options ({ code: '03' }). `buf` is what's been typed on it
 * so far. Returns { buf, index, done }: the option it now points at (or -1), and whether the
 * value is finished and the next dial should take over. Pure, for the smoke test.
 */
export function typeDigit(options, buf, ch) {
  for (const typed of buf ? [buf + ch, ch] : [ch]) {
    const exact = options.findIndex((o) => o.code === typed || (Number(o.code) === Number(typed) && o.code !== ''));
    const longer = options.findIndex((o) => o.code.length > typed.length && o.code.startsWith(typed));
    if (exact < 0 && longer < 0) continue;
    return longer < 0 ? { buf: '', index: exact, done: true } : { buf: typed, index: exact >= 0 ? exact : longer, done: false };
  }
  return { buf: '', index: -1, done: false };
}

/**
 * `options` are { label, code, say? }: what the drum shows, the digits that type it, and what a
 * screen reader says if that isn't the label. Returns { el, code(), clear(), focus() }.
 */
export function makeDial({ name, options, wide = false, onChange, onDone }) {
  const faces = [{ label: '–', code: '' }, ...options], n = faces.length;
  const el = document.createElement('div');
  el.className = 'dial' + (wide ? ' dial-wide' : '');
  el.tabIndex = 0;
  el.setAttribute('role', 'spinbutton');
  el.setAttribute('aria-label', name);
  el.setAttribute('aria-valuemin', '1');
  el.setAttribute('aria-valuemax', String(options.length));
  el.innerHTML = '<div class="dial-drum" aria-hidden="true"></div><i class="dial-mark" aria-hidden="true"></i>';
  const drum = el.firstElementChild;
  const cells = Array.from({ length: ROWS * 2 + 3 }, () => drum.appendChild(document.createElement('span')));

  let pos = 0, goal = 0, raf = 0, last = 0, buf = '', wheel = 0, drag = null, told = 0;
  const at = () => wrap(Math.round(goal), n);

  function paint() {
    const mid = Math.round(pos), h = el.clientHeight || 132;
    cells.forEach((c, k) => {
      const i = mid + k - ROWS - 1, off = i - pos, a = off * TURN;
      const text = faces[wrap(i, n)].label;
      if (c.textContent !== text) c.textContent = text;
      c.hidden = Math.abs(a) > 88;
      c.style.transform = `translateY(${(Math.sin(a * Math.PI / 180) * h * 0.5).toFixed(2)}px) rotateX(${(-a).toFixed(2)}deg)`;
      c.style.opacity = Math.max(0, 1 - Math.abs(off) * 0.42).toFixed(3);
      c.classList.toggle('on', Math.abs(off) < 0.5);
    });
  }
  function tick(t) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    pos += (goal - pos) * (1 - Math.exp(-dt * 16));
    if (Math.abs(goal - pos) < 0.004) pos = goal;
    paint();
    raf = pos === goal || drag ? 0 : requestAnimationFrame(tick);
  }
  function turnTo(g) {
    goal = g;
    if (still()) { pos = goal; paint(); }
    else if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
    tell();
  }
  function tell() {
    const i = at();
    if (i) el.setAttribute('aria-valuenow', String(i)); else el.removeAttribute('aria-valuenow');
    el.setAttribute('aria-valuetext', i ? faces[i].say || faces[i].label : 'not set');
    el.classList.toggle('set', i > 0);
    if (i !== told) { told = i; onChange?.(); }
  }
  // the short way round the drum
  const pick = (i) => { let d = wrap(i - Math.round(goal), n); if (d > n / 2) d -= n; turnTo(Math.round(goal) + d); };
  // the arrows and the wheel skip the blank face once a dial has been set
  const step = (d) => { const from = at(); let g = Math.round(goal) + d; if (from && !wrap(g, n)) g += d; turnTo(g); };
  const beside = (d) => {
    const all = [...(el.closest('[data-dials]') || el.parentElement).querySelectorAll('.dial')].filter((x) => x.offsetParent);
    all[all.indexOf(el) + d]?.focus();
  };

  el.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^\d$/.test(e.key)) {
      const r = typeDigit(options, buf, e.key);
      buf = r.buf;
      if (r.index >= 0) pick(r.index + 1);
      if (r.done) { beside(1); onDone?.(); }
    } else {
      const act = {
        ArrowUp: () => step(-1), ArrowDown: () => step(1), ArrowLeft: () => beside(-1), ArrowRight: () => beside(1),
        Home: () => pick(1), End: () => pick(n - 1), Delete: () => pick(0),
        Backspace: () => { if (at()) pick(0); else beside(-1); },
      }[e.key];
      if (!act) return;
      buf = '';
      act();
    }
    e.preventDefault();
  });
  el.addEventListener('blur', () => { buf = ''; });

  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    wheel += e.deltaMode ? e.deltaY * WHEEL_STEP : Math.max(-WHEEL_STEP, Math.min(WHEEL_STEP, e.deltaY));
    while (Math.abs(wheel) >= WHEEL_STEP) { const d = Math.sign(wheel); wheel -= d * WHEEL_STEP; step(d); }
  }, { passive: false });

  const row = () => (el.clientHeight || 132) * 0.28;   // how far a finger moves to turn one face
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    el.setPointerCapture(e.pointerId);
    drag = { y: e.clientY, from: pos, moved: false, vy: 0, py: e.clientY, pt: e.timeStamp };
    el.classList.add('held');
  });
  el.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dt = e.timeStamp - drag.pt;
    if (dt > 0) { drag.vy = drag.vy * 0.4 + ((e.clientY - drag.py) / dt) * 0.6; drag.py = e.clientY; drag.pt = e.timeStamp; }
    if (Math.abs(e.clientY - drag.y) > 4) drag.moved = true;
    if (drag.moved) { pos = goal = drag.from - (e.clientY - drag.y) / row(); paint(); }
  });
  const drop = (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    el.classList.remove('held');
    if (e.type !== 'pointerup') { turnTo(Math.round(goal)); return; }
    if (d.moved) {
      // a flick carries on, by up to four faces; a finger that stopped first doesn't
      const v = e.timeStamp - d.pt > 80 ? 0 : d.vy;
      turnTo(Math.round(goal - Math.max(-4, Math.min(4, (v * 110) / row()))));
      return;
    }
    // a tap: the face above, the one below, or nothing
    const r = el.getBoundingClientRect(), y = (e.clientY - r.top) / r.height;
    if (y < 0.36) step(-1); else if (y > 0.64) step(1);
  };
  el.addEventListener('pointerup', drop);
  el.addEventListener('pointercancel', drop);

  paint();
  tell();
  return { el, code: () => faces[at()].code, clear: () => { buf = ''; pick(0); }, focus: () => el.focus(), repaint: paint };
}
