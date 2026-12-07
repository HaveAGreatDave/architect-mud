// THE FIGHT'S OPENING SHOT on foot in GLASS (plugins/streetfoes `street_engage`, played by freelook-view.js): the
// camera comes out of your eyes and back over your shoulder, swings round to the side to show you and who you're
// fighting, pushes in on the one with something to say while they say it, and comes home to your eyes facing them.
// Bars top and bottom, the speaker's name and line along the bottom. Every enemy in it plays a taunt (introFoeClip).
// The gang holds its first swing till it's over (plugins/streetfoes INTRO.holdMs); walking is held while it runs, and
// Escape cuts it short.
// This file is the shot's numbers and its bars. It knows no place and reads no state: positions in, a camera out.
import { loadCss } from '../../../shared/dom.js';

// Whether a fight opens with the shot. On unless `localStorage.fightIntro` is '0' (a Settings switch can set it later).
export function fightIntroOn() {
  try { return localStorage.getItem('fightIntro') !== '0'; } catch { return true; }
}

// The shot's keys (seconds). Each is a camera stood off a centre: `c` which centre (you, the middle of the fight, the
// speaker), `th` the angle round it (radians, set below from where everyone stands), `r` how far off (metres), `h` how
// high off the ground, `at` what it looks at and how high, `lens` the focal multiple (under 1 wide, over 1 close).
export const INTRO_LEN = 5.4;
export const INTRO_LINE_AT = 2.4;   // the line goes up as the camera starts in on the speaker
// the longest it may take in wall seconds: its own clock slows on a slow frame rate, but the gang's first swing comes at
// plugins/streetfoes INTRO.holdMs (6.2 s), and the camera is home before then
export const INTRO_MAX_S = 6.0;
const smooth = (x) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// The keys for this fight: P you, S the speaker, M the middle of the gang, all { x, y } in metres on the ground
// (any origin), `eye` your eye height in metres, `side` +1 or -1 for which way the camera swings round.
export function introKeys(P, S, M, eye, side) {
  const toS = Math.atan2(S.y - P.y, S.x - P.x), back = toS + Math.PI;
  const span = Math.max(Math.hypot(S.x - P.x, S.y - P.y), Math.hypot(M.x - P.x, M.y - P.y));
  const fromS = Math.atan2(P.y - S.y, P.x - S.x);
  return [
    { t: 0, c: P, th: back, r: 0, h: eye, at: S, ah: 1.45, lens: 1 },
    // out of your eyes, back and up over your shoulder, a little wider
    { t: 0.9, c: P, th: back + 0.45 * side, r: 2.8, h: 2.5, at: M, ah: 1.2, lens: 0.86 },
    // round to the side of the whole thing, low and wide
    { t: 2.3, c: M, th: toS + Math.PI / 2 * side, r: Math.max(4.5, span * 0.6 + 3.4), h: 1.35, at: M, ah: 1.2, lens: 0.78 },
    // in on the speaker over your side of them, as they talk
    { t: 3.0, c: S, th: fromS + 0.7 * side, r: 2.2, h: 1.7, at: S, ah: 1.58, lens: 1.3 },
    { t: 4.6, c: S, th: fromS + 0.85 * side, r: 1.95, h: 1.68, at: S, ah: 1.58, lens: 1.38 },
    // and home to your eyes, facing them
    { t: INTRO_LEN, c: P, th: back, r: 0, h: eye, at: S, ah: 1.5, lens: 1 },
  ];
}

// Where the camera is at `t`: { x, y, h, ax, ay, ah, lens } in the keys' metres, or null once it's over. Between two
// keys the centre slides, the angle turns the short way round and the distance eases, so a change of centre is a swoop.
export function introPose(keys, t) {
  if (!keys?.length || t >= keys[keys.length - 1].t) return null;
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1].t <= t) i++;
  const a = keys[i], b = keys[i + 1], e = smooth((t - a.t) / Math.max(1e-6, b.t - a.t));
  const mix = (p, q) => p + (q - p) * e;
  const cx = mix(a.c.x, b.c.x), cy = mix(a.c.y, b.c.y), th = a.th + wrap(b.th - a.th) * e, r = mix(a.r, b.r);
  return { x: cx + Math.cos(th) * r, y: cy + Math.sin(th) * r, h: mix(a.h, b.h),
    ax: mix(a.at.x, b.at.x), ay: mix(a.at.y, b.at.y), ah: mix(a.ah, b.ah), lens: mix(a.lens, b.lens) };
}

// What each enemy does in the shot, by its place in the gang: the speaker points at you while it talks and the rest
// show off. `look` is its bestiary group (gl/bestiary.js), so the law doesn't flex at you. These are Room clips, played
// by the close-up figure; the crowd's body far off stands in its aggressive guard instead.
const TAUNTS = {
  people: ['idleKnuckles', 'flex', 'pointLaugh', 'fistPump'],
  law: ['point', 'holdup', 'point'],
  mutant: ['flex', 'slam', 'flex'],
  thorn: ['flex', 'slam'],
};
export function introFoeClip(group, speaker, i) {
  if (speaker) return group === 'mutant' || group === 'thorn' ? 'slam' : 'point';
  const set = TAUNTS[group] || TAUNTS.people;
  return set[i % set.length];
}

// The bars and the caption over the view, added to `host` and taken away by the returned function.
export function introBars(host) {
  if (!document.getElementById('fight-intro-css')) {
    const s = document.createElement('style'); s.id = 'fight-intro-css'; document.head.appendChild(s);
    loadCss(new URL('./fight-intro.css', import.meta.url)).then((css) => { s.textContent = css; }).catch(() => {});
  }
  const el = document.createElement('div');
  el.className = 'fight-intro';
  el.innerHTML = '<div class="fi-bar fi-top"></div><div class="fi-bar fi-bot"><div class="fi-cap"><b class="fi-who"></b><span class="fi-line"></span></div></div><div class="fi-skip">Esc to skip</div>';
  host.appendChild(el);
  requestAnimationFrame(() => el.classList.add('on'));
  return {
    line(name, text, said) {
      el.querySelector('.fi-who').textContent = said ? name : '';
      el.querySelector('.fi-line').textContent = said ? `"${text}"` : text;
      el.classList.toggle('said', !!said);
      el.classList.add('cap');
    },
    close() { el.classList.remove('on', 'cap'); setTimeout(() => el.remove(), 450); },
  };
}
