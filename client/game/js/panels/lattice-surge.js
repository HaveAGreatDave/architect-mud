// THE LATTICE'S SURGE (the holosign's touch, plugins/prologue useHolosign, `held_look` with `surge`): before the X-90 is
// offered, what the touch does to you, shown. Your hands out in front of you, the lattice goes into you: your body turns
// to a lit wireframe from the feet up (gl/figure-hd.js, the record's outline with `printAt` climbing), it hits, and you
// jolt and stagger back a step with the view shaking; the gain goes up along the bottom of the view; then you settle
// solid again from the feet up. freelook-view.js asks this file where each part of it stands; nothing here draws GL.
import { loadCss } from '../../../shared/dom.js';

// seconds from the touch
export const SURGE = Object.freeze({
  palm: 1.45,          // the palm lands flat on the reader's print and it lights (touchSign's p 0.6)
  up: [1.5, 2.0],      // the wireframe climbing you, feet to crown, out of the print
  hit: 2.0,            // the jolt: flash, shake, the step back, the banner
  shake: 1.1,          // how long the view shakes after it, fading
  step: [2.0, 2.55],   // the step back
  back: 0.35,          // metres
  down: [2.9, 4.4],    // solid again, feet to crown
  len: 5.0,            // the plinth's part starts here
});
const TALL = 2.0;
const sm = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const span = (t, [a, b]) => sm((t - a) / (b - a));

// the record's print for your body at `t`: { printAt, printUp } (solid above the line going up, solid below it coming
// back), or null when you're plainly yourself
export function surgeBody(t) {
  if (t < SURGE.up[0] || t > SURGE.down[1]) return null;
  if (t < SURGE.down[0]) return { printAt: -0.05 + span(t, SURGE.up) * (TALL + 0.1), printUp: false };
  return { printAt: -0.05 + span(t, SURGE.down) * (TALL + 0.1), printUp: true };
}
// the view's shake at `t`, degrees { yaw, pitch }: hard at the hit, dying away
export function surgeShake(t) {
  const e = t - SURGE.hit;
  if (e < 0 || e > SURGE.shake) return null;
  const k = (1 - e / SURGE.shake) ** 2;
  return { yaw: k * 3.2 * Math.sin(e * 71) + k * 1.5 * Math.sin(e * 37), pitch: k * 2.6 * Math.sin(e * 59 + 1.3) + k * 3 * Math.exp(-e * 9) };
}
// metres stepped back by `t`, 0 to SURGE.back
export const surgeStep = (t) => SURGE.back * span(t, SURGE.step);

// the shot's keys for the surge, for cine-cam.js OFFER_SHOTS to put before its own
export const SURGE_SHOTS = Object.freeze([
  // (from where the walk-up left you, squared to the reader and looking down at it: freelook-view.js owWalkStart)
  { t: 0, pitch: -14 },
  { t: 0.15, clip: 'touchSign' },
  { t: 0.9, pitch: -30, yaw: 0 },
  { t: 1.45, pitch: -36, yaw: 0 },
  { t: 1.9, pitch: -24, yaw: 0 },
  { t: 2.0, clip: 'latticeJolt', fingers: 0 },
  { t: 2.6, pitch: -14, yaw: 0 },
  { t: 3.4, pitch: -32, yaw: 0 },
  { t: 4.6, pitch: -6, yaw: 0, clip: null },
]);

// THE BANNER, mounted into the view's root at the hit and gone on its own. `gain` is what the server says you got:
// { stats: ['brawn', ...], n: 1, ip: 'Architect Interface' }; no stats, the six.
const STATS = ['brawn', 'reflexes', 'endurance', 'brains', 'cool', 'senses'];
let cssIn = null;
export function surgeBanner(root, gain = {}) {
  if (!root) return;
  cssIn ??= loadCss(new URL('./lattice-surge.css', import.meta.url)).then((css) => {
    if (css && !document.getElementById('lattice-surge-css')) { const st = document.createElement('style'); st.id = 'lattice-surge-css'; st.textContent = css; document.head.appendChild(st); }
  }).catch(() => {});
  const flash = document.createElement('div');
  flash.className = 'ls-flash';
  root.appendChild(flash);
  setTimeout(() => flash.remove(), 900);
  const n = gain.n || 1, b = document.createElement('div');
  b.className = 'ls-banner';
  const head = document.createElement('div');
  head.className = 'ls-head';
  head.textContent = 'Lattice Interface';
  const row = document.createElement('div');
  row.className = 'ls-stats';
  (gain.stats?.length ? gain.stats : STATS).forEach((s, i) => {
    const el = document.createElement('span');
    el.className = 'ls-stat';
    el.style.transitionDelay = `${0.35 + i * 0.16}s`;
    const plus = document.createElement('b');
    plus.textContent = `+${n} `;
    el.append(plus, document.createTextNode(s));
    row.appendChild(el);
  });
  b.append(head, row);
  if (gain.ip) {
    const ip = document.createElement('div');
    ip.className = 'ls-ip';
    ip.style.transitionDelay = '1.5s';
    ip.textContent = `+1 IP · ${gain.ip}`;
    b.appendChild(ip);
  }
  root.appendChild(b);
  requestAnimationFrame(() => requestAnimationFrame(() => b.classList.add('ls-on')));
  setTimeout(() => b.classList.add('ls-out'), 6200);
  setTimeout(() => b.remove(), 7600);
}
