// A DOM/canvas stub thin enough to import client/game/js/panels/windshield.js in node.
//
// Why this exists. windshield.js is the flight sim's renderer — ~8000 lines and the file the game
// is judged on visually — and until now nothing could execute a line of it outside a browser. Its
// 72 building models were reachable only by a human flying past one, which is exactly how the
// Battery Acid roaster shipped passing a palette KEY where drawFacetDrum wanted a style FUNCTION
// and froze the sim mid-frame the first time that cafe came into view.
//
// The module touches `document` at load (texture canvases) and imports weather-fx/aircraft3d/
// engine-audio, so it needs a global environment before it will even parse-and-run. It does NOT
// need a real one: every consumer here either measures nothing or draws into a sink we throw away.
// So this stub answers the shape of the DOM, not its behaviour.
//
// Deliberately permissive (a Proxy for the 2D context), unlike SHAPE_STUB_CTX inside windshield.js
// which is a strict object literal. The difference is intentional: this stub only has to get the
// MODULE loaded, while that one is the thing under test and must fail loudly on an unknown call.
const gradient = { addColorStop() {} };

function makeCtx() {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return { width: 8, height: 8 };
      // A PLAUSIBLE width, not zero. Zero is a lie that passes: bakeSignText's tight mode sizes its
      // canvas from this, so a zero here exercised the clamp instead of the measurement and would
      // have hidden a real divide-by-a-degenerate-aspect. Monospace advance is about 0.6em and the
      // sign face is ~33px, so ~20px a character is the right order for what the smoke actually draws.
      if (k === 'measureText') return (txt) => ({ width: String(txt == null ? '' : txt).length * 20 });
      if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createConicGradient') return () => gradient;
      if (k === 'createPattern') return () => null;
      // The identity matrix: glass-rain's snapshot reads the device-pixel scale off it.
      if (k === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
      // ⚠ TWO ARITIES, AND THEY ARE NOT THE SAME ONE. `getImageData(x, y, w, h)` takes a rect;
      // `createImageData(w, h)` takes a SIZE. Answering both with the four-argument shape made
      // createImageData(w, h) read w as x and hand back a 1×1 buffer, so the first caller to fill it
      // — blitRaster, once the truck's depth pass reached this harness — threw `offset is out of
      // bounds` from inside a stub, which reads exactly like a bug in the code under test.
      if (k === 'getImageData' || k === 'createImageData') return (...a) => {
        const [w, h] = a.length >= 4 ? [a[2], a[3]] : [a[0], a[1]];
        const W = Math.max(1, w | 0), H = Math.max(1, h | 0);
        return { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
      };
      if (k in t) return t[k];
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

function makeEl(tag) {
  return {
    tagName: String(tag).toUpperCase(), style: {}, dataset: {}, width: 8, height: 8, children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    getContext: () => makeCtx(),
    appendChild(c) { this.children.push(c); return c; },
    removeChild() {}, remove() {}, setAttribute() {}, getAttribute() { return null; }, hasAttribute() { return false; }, removeAttribute() {},
    addEventListener() {}, removeEventListener() {}, insertAdjacentHTML() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 8, height: 8, top: 0, left: 0, right: 8, bottom: 8 }),
    toDataURL: () => 'data:,', focus() {}, blur() {},
  };
}

// Elements a test wants findable BY ID. `getElementById` answers null for everything else, as it
// did before — paintWindshield's first two lines are `getElementById` and a clientWidth/Height
// check, so a view smoke needs one real, sized canvas on the other end of that lookup and nothing
// else does. Registered through `stubCanvas` below rather than by making every id resolve, because
// a stub that answers every lookup hides the "this element isn't there" bugs.
const STUB_ELS = new Map();
// ── THE RIG, OUT OF A BUFFER THAT HAS MORE THAN THE RIG IN IT ────────────
//
// OWNSHIP_SINK had exactly one producer when `ownship`, `yacht` and `groundcontact` were written,
// so each of them counts the whole buffer and calls the answer "the rig". That was true by
// construction and it is not true any more: the depot shed, the fauna and the INTERIOR SHELL all
// go through the same depth-writing layer, which is how each of them ends up sorted against the
// city and visible in a puddle.
//
// ⚠ IT IS HERE RATHER THAN IN EACH GATE BECAUSE THERE ARE THREE OF THEM. Adding the shell broke
// all three at once, in three different costumes — a rig collected from inside its own cab, a
// yacht hull that changes size between two headings, and a rig that moves when the camera moves
// within its tile. Every one of those is the same sentence: something else is in the buffer. A
// fourth census that filters nothing would report the same nonsense again, so the filter lives
// where a gate already looks.
//
// ⚠ AND IT FILTERS ON A TAG THE RENDERER IGNORES. `gl/solids.js` reads `p`, `rgb` and `a`; the
// tag is carried for exactly this and for nothing else. A census that had to INFER which object
// a face belongs to from where it sits in the buffer breaks the first time anything joins it —
// which is the lesson the bird faces already carry their own label for.
export const rigOnly = (faces) => (faces || []).filter((f) => !f.interior);

export function stubCanvas(id, w = 640, h = 360) {
  const el = makeEl('canvas');
  el.clientWidth = w; el.clientHeight = h; el.width = w; el.height = h;
  STUB_ELS.set(id, el);
  return el;
}

globalThis.document = {
  createElement: (t) => makeEl(t), createElementNS: (ns, t) => makeEl(t),
  body: makeEl('body'), head: makeEl('head'), documentElement: makeEl('html'),
  getElementById: (id) => STUB_ELS.get(id) || null, querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, removeEventListener() {}, createTextNode: () => ({}),
};
globalThis.window = {
  devicePixelRatio: 1, innerWidth: 1280, innerHeight: 720,
  addEventListener() {}, removeEventListener() {},
  requestAnimationFrame: () => 0, cancelAnimationFrame() {},
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout, setInterval, clearInterval,
};
// node ≥21 ships a read-only `navigator`, so a plain assignment throws. Define over it instead.
try { Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'node', maxTouchPoints: 0 }, configurable: true }); } catch { /* already fine */ }
// Generic DOM shape the canvas renderers ask for. getComputedStyle answers a
// property bag rather than a cascade — a renderer reading a CSS variable needs a
// value, not the right one.
globalThis.getComputedStyle = () => ({
  color: 'rgb(80, 220, 210)',
  getPropertyValue: () => '',
});
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
globalThis.localStorage = globalThis.window.localStorage;
globalThis.Image = class { set src(_) {} addEventListener() {} };
globalThis.Path2D = class { addPath() {} rect() {} moveTo() {} lineTo() {} closePath() {} };
globalThis.OffscreenCanvas = class {
  constructor(w, h) { this.width = w; this.height = h; }
  getContext() { return makeCtx(); }
};
// engine-audio.js constructs one at module scope on some paths.
globalThis.AudioContext = class {
  constructor() { this.destination = {}; this.currentTime = 0; this.sampleRate = 48000; }
  createGain() { return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
  createOscillator() { return { type: '', frequency: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {}, start() {}, stop() {}, disconnect() {} }; }
  createBuffer() { return { getChannelData: () => new Float32Array(1) }; }
  createBufferSource() { return { buffer: null, connect() {}, start() {}, stop() {}, disconnect() {} }; }
  createBiquadFilter() { return { type: '', frequency: { value: 1, setValueAtTime() {} }, Q: { value: 1 }, connect() {}, disconnect() {} }; }
  resume() { return Promise.resolve(); }
};
globalThis.webkitAudioContext = globalThis.AudioContext;

// Import windshield.js with the stub in place. Every shapes script goes through here.
// The renderer has no 2-D city painter: with no GL hook the world pass draws no city. Under the
// stub there is no WebGL, so a hook stands in that keeps what the pass was handed (glStubLast) and
// returns a blank canvas, as a GL pass that drew would. A gate that installs its own hook replaces it.
export const glStub = { calls: 0, last: null };
export function installGLStub(ws) {
  const out = { canvas: stubCanvas('__glstub', 2, 2) };
  ws.installGLWorld((cells, cam, opts) => { glStub.calls++; glStub.last = { cells, cam, opts }; return out; });
}
export async function loadWindshield({ gl = true } = {}) {
  const ws = await import('../../client/game/js/panels/windshield.js');
  if (gl && !ws.glWorldInstalled()) installGLStub(ws);
  return ws;
}
