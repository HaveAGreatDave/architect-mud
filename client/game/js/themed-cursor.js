// The mouse cursor in the player's theme: a dart with a chip and LED, and a pointing hand drawn as SVG, as brushed
// metal tinted by the theme's base colour (--text), with an edge off --bg and small touches of
// --accent (the LED, the rim, the band), redrawn whenever the theme changes.
//
// CSS can't put a var() inside a url(), so the cursors are built here and handed to CSS as
// --cur-arrow and --cur-hand (each a whole cursor value with its system fallback). Every stylesheet
// rule that says 'cursor: pointer' or 'cursor: default' is pointed at those, including sheets a
// lazy panel adds later. Crosshair, grab, text, none and the rest are left alone: a game view that
// picks its own cursor keeps it.

const root = document.documentElement;

const enc = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

// Any CSS colour to [r, g, b], through a 1x1 canvas so names, rgb() and hex all work.
let _cx = null;
function rgbOf(c) {
  _cx ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  _cx.clearRect(0, 0, 1, 1);
  _cx.fillStyle = '#000';
  _cx.fillStyle = c;
  _cx.fillRect(0, 0, 1, 1);
  const d = _cx.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}
const hex = (a) => '#' + a.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const WHITE = [255, 255, 255], BLACK = [0, 0, 0], STEEL = [150, 156, 166];

// The metal: steel tinted by the accent, banded top to bottom like a chromed bevel, with a hard
// horizon line where the reflection flips.
function metal(tint, accent) {
  const base = mix(STEEL, tint, 0.6);
  return {
    hi: hex(mix(base, WHITE, 0.75)),
    lit: hex(mix(base, WHITE, 0.35)),
    mid: hex(base),
    low: hex(mix(base, BLACK, 0.55)),
    floor: hex(mix(base, WHITE, 0.15)),
    rim: hex(mix(accent, WHITE, 0.35)),
  };
}

function defs(m, edge) {
  return `<defs>` +
    `<linearGradient id="m" x1="0" y1="0" x2="0.35" y2="1">` +
    `<stop offset="0" stop-color="${m.hi}"/><stop offset="0.3" stop-color="${m.lit}"/>` +
    `<stop offset="0.48" stop-color="${m.mid}"/><stop offset="0.5" stop-color="${m.low}"/>` +
    `<stop offset="0.75" stop-color="${m.mid}"/><stop offset="1" stop-color="${m.floor}"/></linearGradient>` +
    `<linearGradient id="s" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="#fff" stop-opacity="0.9"/><stop offset="0.5" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `</defs>`;
}

// a shape drawn as a metal part: drop shadow, dark edge, metal body, lit inner rim, specular glint
function part(d, m, edge, sx = 1) {
  return `<path d="${d}" fill="#000" opacity="0.45" transform="translate(1.2 1.6)"/>` +
    `<path d="${d}" fill="url(#m)" stroke="${edge}" stroke-width="1.6" stroke-linejoin="round"/>` +
    `<path d="${d}" fill="none" stroke="${m.rim}" stroke-width="0.6" stroke-linejoin="round" opacity="0.8" transform="translate(${0.5 * sx} 0.5)"/>`;
}

// a slim dart, tip at (2,2), with a notched tail like a stealth wing
const DART = 'M2 2 L20.5 12.2 L13.2 13.3 L11.8 14.2 L9.2 20.8 Z';
// a chamfered chip module that rides behind the dart
const CHIP = 'M16.6 16.6 L21 16.6 L22 17.6 L22 22 L17.6 22 L16.6 21 Z';
const HAND = 'M9 2.5 C10.1 2.5 10.8 3.3 10.8 4.4 L10.8 10 L11.3 10 L11.3 8.6 C11.3 7.6 12 6.9 12.9 6.9 ' +
  'C13.8 6.9 14.5 7.6 14.5 8.6 L14.5 10.4 L15 10.4 L15 9.4 C15 8.5 15.7 7.8 16.6 7.8 C17.5 7.8 18.2 8.5 18.2 9.4 ' +
  'L18.2 11.2 L18.6 11.2 C19.5 11.2 20.2 11.9 20.2 12.8 L20.2 16 C20.2 19.4 17.8 22 14.4 22 L12.4 22 ' +
  'C10.4 22 9 21.2 7.8 19.6 L4.2 14.8 C3.6 14 3.8 12.9 4.6 12.4 C5.4 11.9 6.3 12.1 6.9 12.8 L7.2 13.2 ' +
  'L7.2 4.4 C7.2 3.3 7.9 2.5 9 2.5 Z';

function arrowSvg(m, edge, accent) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">` + defs(m, edge) +
    part(DART, m, edge) +
    `<path d="M3.8 4 L15.5 10.8 L10.8 12 Z" fill="url(#s)"/>` +
    // a circuit trace from the tail into the chip, and an LED in the accent
    `<path d="M12.4 13.9 L14.6 16 L16.6 16" fill="none" stroke="${m.rim}" stroke-width="0.7" opacity="0.8"/>` +
    part(CHIP, m, edge) +
    `<rect x="18.4" y="18.4" width="1.8" height="1.8" fill="${accent}"/>` +
    `<rect x="18.5" y="18.5" width="0.6" height="0.6" fill="#fff" opacity="0.8"/></svg>`;
}

function handSvg(m, edge, accent) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">` + defs(m, edge) +
    part(HAND, m, edge) +
    `<path d="M8.2 3.6 C8.6 3.3 9.4 3.3 9.7 3.8 L9.7 9 L8.3 9 Z" fill="url(#s)"/>` +
    // knuckle seams, and a lit band across the back of the hand in the accent
    `<path d="M10.8 10 L10.8 13.6 M14.5 10.4 L14.5 13.6 M18.2 11.2 L18.2 13.6" stroke="${edge}" stroke-width="0.9" opacity="0.7" stroke-linecap="round"/>` +
    `<path d="M8.4 16.6 L19.6 16.6" stroke="${accent}" stroke-width="1.4" stroke-linecap="round"/>` +
    `<path d="M8.6 16.1 L19.2 16.1" stroke="#fff" stroke-width="0.4" opacity="0.6" stroke-linecap="round"/></svg>`;
}

let _key = '';
function paint() {
  const cs = getComputedStyle(root);
  const v = (n, d) => cs.getPropertyValue(n).trim() || d;
  const bg = v('--bg', '#0b0b10');
  const accent = v('--accent', '#e040a0');
  const text = v('--text', '#e8e8f5');
  const key = bg + accent + text;
  if (key === _key) return;
  _key = key;
  const a = rgbOf(accent), b = rgbOf(bg), t = rgbOf(text);
  // the edge goes away from the metal: dark under light metal, light under dark metal
  const light = t[0] * 0.3 + t[1] * 0.59 + t[2] * 0.11 > 128;
  const edge = hex(mix(b, light ? BLACK : WHITE, 0.6));
  const m = metal(t, a);
  root.style.setProperty('--cur-arrow', `${enc(arrowSvg(m, edge, accent))} 2 2, default`);
  // the pointer is the same metal with a faint lean toward the accent, so it reads as live
  root.style.setProperty('--cur-hand', `${enc(handSvg(metal(mix(t, a, 0.15), a), edge, accent))} 9 3, pointer`);
}

// Points every 'cursor: pointer' / 'cursor: default' rule at the themed cursors.
const done = new WeakSet();
function rewriteRules(rules) {
  for (const r of rules) {
    if (r.cssRules?.length) rewriteRules(r.cssRules); // @media, @supports, @layer
    const st = r.style;
    if (!st) continue;
    const c = st.getPropertyValue('cursor').trim();
    if (c !== 'pointer' && c !== 'default') continue;
    st.setProperty('cursor', c === 'pointer' ? 'var(--cur-hand)' : 'var(--cur-arrow)', st.getPropertyPriority('cursor'));
  }
}
function rewriteSheets() {
  for (const sheet of document.styleSheets) {
    if (done.has(sheet)) continue;
    let rules;
    try { rules = sheet.cssRules; } catch { continue; } // cross-origin
    if (!rules) continue;
    done.add(sheet);
    rewriteRules(rules);
  }
}

let _installed = false;
export function installThemedCursor() {
  if (_installed || !window.matchMedia?.('(pointer: fine)').matches) return;
  _installed = true;
  const base = document.createElement('style');
  base.id = 'themed-cursor';
  // the base: anything that doesn't name a cursor, and controls whose inline style or UA default
  // says pointer
  base.textContent = 'html{cursor:var(--cur-arrow)}' +
    ':where(button,a[href],summary,select,label[for],[role="button"],input[type="checkbox"],input[type="radio"],input[type="range"],input[type="button"],input[type="submit"]):not(:disabled){cursor:var(--cur-hand)}';
  document.head.prepend(base);
  paint();
  rewriteSheets();
  new MutationObserver(paint).observe(root, { attributes: true, attributeFilter: ['data-theme', 'style', 'data-skin'] });
  // lazy panels add their own sheets (loadCss): catch each once it has loaded
  new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) {
      if (n.nodeName === 'LINK') n.addEventListener('load', rewriteSheets, { once: true });
      else if (n.nodeName === 'STYLE') rewriteSheets();
    }
  }).observe(document.head, { childList: true });
}
