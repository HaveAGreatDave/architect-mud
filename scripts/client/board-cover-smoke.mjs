// GETTING ON A BIKE OFF THE STREET, the hand-over between the two pictures (board-cover.js, cockpit.js openFlightSim).
//
// The street's last frame is held over the pane while the cockpit builds. On 2026-12-29 it went up squashed over the
// right-hand part of the cockpit, because the pane was measured after closeCockpit had unfolded the log beside it, and
// the cockpit under it was a bare field: an empty paint is a fast one, and the veil lifts on fast paints. So this opens
// the real cockpit over a street in a pane that narrows when the log is out, and checks:
//   1. the still is laid where the street was, before anything moved, and the fold you had on foot is the seat's;
//   2. it goes with the pane when the pane changes size, and is never squashed;
//   3. the veil stays down while the view says it isn't drawn, however fast its paints are.
import { registerHooks } from 'node:module';
import { installSeatDom, fakeEl as bareEl, checker } from './seat-harness.mjs';

// the browser's own paths ('/shared/…', '/js/…'), as the server maps them
registerHooks({ resolve(spec, ctx, next) {
  const to = spec.startsWith('/shared/') ? '../../client' + spec : /^\/(js|assets)\//.test(spec) ? '../../client/game' + spec : null;
  return next(to ? new URL(to, import.meta.url).href : spec, ctx);
} });

const ck = checker();
// the harness's element, with what the cockpit's own markup is asked for besides
const fakeEl = (tag) => { const e = bareEl(tag); return Object.assign(e, { style: { setProperty() {}, removeProperty() {} }, querySelector: () => fakeEl(), closest: () => null, contains: () => false, dispatchEvent: () => true, insertAdjacentHTML() {}, replaceChildren() {}, removeAttribute() {}, setPointerCapture() {}, append() {}, prepend() {}, insertBefore: (c) => c }); };
const seatRoot = fakeEl();
await installSeatDom(['fsim-']);
// net.js reads the page's address as it loads; nothing here connects
globalThis.location ??= { protocol: 'http:', host: 'localhost', hostname: 'localhost', search: '', href: 'http://localhost/' };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const FULL = { left: 281, top: 87, width: 1589, height: 793 }, BESIDE_LOG = { left: 878, top: 87, width: 992, height: 793 };
const classes = new Set(['seat-fullscreen']);
document.body.classList = { add: (...c) => c.forEach((k) => classes.add(k)), remove: (...c) => c.forEach((k) => classes.delete(k)),
  contains: (c) => classes.has(c), toggle(c, on = !classes.has(c)) { classes[on ? 'add' : 'delete'](c); return on; } };
let forced = null;
const paneRect = () => forced || (classes.has('seat-fullscreen') || classes.has('seat-hidepanel') ? FULL : BESIDE_LOG);

// a street on foot: one canvas that fills the pane and copies as a lit picture
const lit = () => ({ drawImage() {}, getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(200) }) });
const street = Object.assign(fakeEl('CANVAS'), { width: 1589, height: 793, getBoundingClientRect: paneRect, parentElement: null });
const flView = Object.assign(fakeEl(), { querySelectorAll: (q) => (q.includes('foot-worker') ? [street] : []) });
const pane = Object.assign(fakeEl(), { getBoundingClientRect: paneRect, dispatchEvent: () => true, scrollTop: 0 });
globalThis.CustomEvent ??= class { constructor(type) { this.type = type; } };
const veil = Object.assign(fakeEl(), { classList: { contains: () => false, add() {}, remove() {}, toggle() {} } });
const get = document.getElementById;
document.getElementById = (id) => (id === 'area-content' || id === 'area-pane' ? pane : id === 'fsim-ws-veil' ? veil : id === 'fsim-root' ? seatRoot : get(id));
document.querySelector = (q) => (q.includes('.fl-view') ? flView : null);
const realCreate = document.createElement;
document.createElement = (t) => {
  if (t === 'canvas') return Object.assign(fakeEl('CANVAS'), { getContext: lit });
  return t === 'div' ? Object.assign(fakeEl(), { insertAdjacentHTML() {} }) : realCreate.call(document, t);
};
globalThis.getComputedStyle = () => ({ display: 'block', visibility: 'visible', opacity: '1' });
let cover = null;
document.body.appendChild = (el) => { if (String(el.className).startsWith('board-cover')) cover = el; return el; };
// every frame asked for, by who asked: the cover's own and the seat's
const frames = [];
globalThis.requestAnimationFrame = window.requestAnimationFrame = (fn) => frames.push(fn);

const px = (v) => parseFloat(v);
const { openFlightSim } = await import('../../client/game/js/panels/cockpit.js');
let threw = null;
try { openFlightSim({ craftType: 'courser', craftClass: 'courser', gx: 918, gy: 903, heading: 240, sky: { hour: 16, weather: 'clear', wind: 0 } }); } catch (e) { threw = e; }
ck('the cockpit opens over the street', !threw, threw && threw.stack);
ck('the street\'s last frame goes up over it', !!cover);
if (cover) {
  const w = cover.style, still = cover.children[0].style;
  ck('it covers the pane the street was in, not the one beside the unfolded log', px(w.left) === FULL.left && px(w.width) === FULL.width, `left ${w.left} width ${w.width}`);
  ck('and the still isn\'t squashed', Math.abs(px(still.width) / px(still.height) - street.width / street.height) < 0.01, `${still.width} x ${still.height}`);
  ck('the command box stays folded, as it was on foot', classes.has('seat-fullscreen') && !classes.has('seat-hidepanel'), [...classes].join(' '));
  const before = frames.find((f) => f.name === 'step');
  ck('the cover is watching the pane', !!before);
  forced = { left: 0, top: 0, width: 1200, height: 900 };
  before?.(performance.now());
  ck('it follows the pane when that changes size', px(w.left) === 0 && px(w.width) === 1200 && px(w.height) === 900, JSON.stringify(w));
  ck('and fills it, still not squashed', px(still.width) >= 1200 && px(still.height) >= 899.9 && Math.abs(px(still.width) / px(still.height) - street.width / street.height) < 0.01, `${still.width} x ${still.height}`);
}

const V = await import('../../client/game/js/panels/glass-veil.js');
const lifted = () => { V.veilHold('fsim-ws'); let up = false; const was = veil.classList.add; veil.classList.add = (c) => { if (c === 'ws-veil-out') up = true; }; for (let i = 0; i < 8; i++) V.veilPainted('fsim-ws', 2); veil.classList.add = was; return up; };
ck('eight fast paints with nothing in them don\'t lift the veil', !lifted());
V.veilReady('fsim-ws', null);
ck('(and they do for a view that has nothing to wait for)', lifted());
console.log(ck.fails() ? `board-cover: ${ck.fails()} failed` : 'board-cover: ok');
process.exit(ck.fails() ? 1 : 0);
