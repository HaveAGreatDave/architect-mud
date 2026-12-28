// H GETS YOU OUT, in every seat and at any time: the mirror of H getting you in beside a vehicle on foot. One prompt and
// one rule for all of them (cockpit.js, cab-view.js, boat-view.js, podracer-view.js), so they can't drift apart.
//
//   stopped            a press, and you step down (`onOut`, the seat's own polite way out)
//   moving, on the     a press, and you jump (`onJump`, the `bail` verb): the server throws you off the door sill at the
//   ground or water    speed it was going, and it rolls on without you
//   in the air         HELD for HOLD_MS, and you're out of the door. A tap only says so, so a knock on the key doesn't
//                      kill you
//
// The press that got you in is still going down as the seat opens, so nothing counts for the first moments.
//
// It knows a host element, a key's name and its callbacks. What stopped and in the air mean is the seat's.
import { loadCss } from '../../../shared/dom.js';
import { keyText } from '../../../shared/keybinds.js';
import { warmContact, GL_TIER } from './windshield-lazy.js';

const CSS = await loadCss(new URL('./seat-exit.css', import.meta.url));

const STILL_MS = 350;    // stopped this long before it's a step down and not a jump
const SHOW_MS = 700;     // and this long before the prompt comes up, so it doesn't flash at every halt
const NEW_MS = 1200;     // nothing in the first moments in the seat
const AGAIN_MS = 1500;   // one press, one way out: the server's answer is on its way
const SAY_MS = 1800;
export const HOLD_MS = 700;   // held this long in the air
const WARM_MS = 5000;    // this long in the seat, the street and the fall are made ready, since you can leave at any time

/**
 * `host` is what the prompt sits in (positioned), `action` the key's id in keybinds.js, `onOut` gets you out of a stopped
 * one and `onJump` out of a moving one; `air()` says whether it's off the ground.
 * tick(can, label) every frame, `can` while it's stopped; press() on a fresh press and release() when the key comes up;
 * say(text) for a word where the prompt goes.
 * `seen` is the class the street draws this vehicle as, () => [cls, armed]: made ready once, a few seconds in or the first
 * time you stop, with the street's and the fall's own modules, so getting out doesn't wait for any of them.
 */
export function createSeatExit(host, { action, onOut, onJump = null, air = null, seen = null }) {
  const t0 = performance.now();
  const idle = globalThis.requestIdleCallback || ((fn) => setTimeout(fn, 60));
  let warmed = false;
  const warm = () => {
    if (warmed) return;
    warmed = true;
    import('./skydive-view.js').catch(() => {});
    // ⚠ AND THE STREET'S SHADERS, WHICH NO SEAT DRAWS WITH: the rooms' and the people's. Met for the first time as you got
    // down they stopped the page for 3 to 5 s. They compile off to the side, and cost next to nothing once they're cached.
    import('./freelook-view.js').then(() => (GL_TIER === 'phone' ? null : import('./gl/programs.js').then((m) => m.warmScenes(['glass', 'room'])))).catch(() => {});
    const v = seen?.(), step = v?.[0] ? warmContact(v[0], v[1]) : null;
    if (step) { const go = () => { if (el && step()) idle(go, { timeout: 500 }); }; idle(go, { timeout: 500 }); }
  };
  let since = 0, went = -1e9, saidTill = 0, shown = '', holding = 0;
  let el = null, key = null, text = null;
  if (typeof document !== 'undefined' && host?.appendChild) {
    if (CSS && !document.getElementById('seat-exit-css')) {
      const s = document.createElement('style');
      s.id = 'seat-exit-css'; s.textContent = CSS;
      document.head.appendChild(s);
    }
    el = document.createElement('button');
    el.type = 'button'; el.className = 'seat-exit'; el.hidden = true; el.tabIndex = -1;
    key = document.createElement('kbd'); text = document.createElement('span');
    el.appendChild(key); el.appendChild(text);
    el.addEventListener?.('click', () => { press(); release(); });   // (a click can't hold: in the air it only says so)
    host.appendChild(el);
  }
  const put = (label, isKey) => {
    const s = label ? (isKey ? 'k' : 't') + label : '';
    if (s === shown || !el) return;
    shown = s;
    el.hidden = !label;
    if (!label) return;
    key.hidden = !isKey;
    if (isKey) key.textContent = keyText(action);
    text.textContent = label;
  };
  const fresh = (now) => now - t0 > NEW_MS && now - went > AGAIN_MS;
  const ready = () => {
    const now = performance.now();
    return !!since && now - since > STILL_MS && fresh(now);
  };
  const go = (fn) => { went = performance.now(); saidTill = 0; put(''); fn?.(); };
  const say = (t, isKey = false) => { put('', false); put(t, isKey); saidTill = performance.now() + SAY_MS; };
  const fill = (k) => { el?.classList?.toggle('holding', k > 0); el?.style?.setProperty?.('--hold', (k * 100).toFixed(0) + '%'); };
  function press() {
    if (ready()) { go(onOut); return true; }
    if (!onJump || holding || !fresh(performance.now())) return false;
    if (!air?.()) { go(onJump); return true; }
    const from = performance.now();
    say('Hold to jump out', true);
    holding = setInterval(() => {
      const k = (performance.now() - from) / HOLD_MS;
      saidTill = performance.now() + SAY_MS;
      fill(Math.min(1, k));
      if (k < 1) return;
      release();
      // it came down while the key was held: the ordinary way out, if it's stood still
      go(ready() ? onOut : onJump);
    }, 30);
    return true;
  }
  function release() { if (holding) { clearInterval(holding); holding = 0; fill(0); } }
  globalThis.addEventListener?.('blur', release);
  const warmT = setTimeout(() => idle(() => { if (el) warm(); }, { timeout: 2000 }), WARM_MS);
  return {
    tick(can, label) {
      const now = performance.now();
      if (!can) since = 0; else since ||= now;
      if (now < saidTill) return;
      if (holding) return;
      const show = ready() && now - since > SHOW_MS;
      if (show && !warmed) warm();
      put(show ? label : '', true);
    },
    ready, press, release, say,
    close() { release(); clearTimeout(warmT); globalThis.removeEventListener?.('blur', release); el?.remove?.(); el = null; },
  };
}
