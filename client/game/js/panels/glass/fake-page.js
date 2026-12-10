// THE SMALL PAGE windshield.js GETS IN A WORKER (outlook-worker.js, and the street on foot's worker,
// glass-worker.md phase 1). Nearly all the renderer asks of `document` is to make canvases, and an
// OffscreenCanvas does that. The rest answers as an empty page.
//
// ⚠ CALL aPage BEFORE THE RENDERER IS IMPORTED. windshield.js looks at the page when it loads.
// ⚠ A FEATURE THAT NEEDS THE REAL PAGE HAS TO ARRIVE BY MESSAGE. Anything here answers empty without a word.

const quiet = () => ({ add() {}, remove() {}, contains: () => false, toggle() {} });
const part = () => ({ style: {}, classList: quiet(), appendChild() {}, remove() {}, setAttribute() {}, getAttribute: () => null, addEventListener() {}, querySelector: () => null });

// An OffscreenCanvas dressed as a page canvas: sized boxes, and no-op element methods.
// ⚠ `box` IS THE ELEMENT'S CSS SIZE, SENT FROM THE PAGE, for a canvas the renderer sizes itself. Without it the
// box reads the backing store, and a renderer that sets width = clientWidth × its resolution scale shrank the
// canvas a frame at a time to 2×2 (the street worker's first run). The outlook sizes its own canvas, so it
// passes none.
export function asElement(c, box = null) {
  const w = () => (box ? box.w : c.width), h = () => (box ? box.h : c.height);
  Object.assign(c, { style: {}, classList: quiet(), setAttribute() {}, getAttribute: () => null, remove() {}, getBoundingClientRect: () => ({ left: 0, top: 0, right: w(), bottom: h(), width: w(), height: h() }) });
  Object.defineProperty(c, 'clientWidth', { get: w });
  Object.defineProperty(c, 'clientHeight', { get: h });
  return c;
}

// The page: `canvases` maps an element id to its canvas; `store` is a snapshot of the localStorage
// keys the renderer reads, sent from the real page (the worker's copy is never written back).
export function aPage(canvases, store = {}) {
  const S = { ...store };
  self.window = self;
  self.devicePixelRatio = 1;
  self.matchMedia = () => ({ matches: false, addEventListener() {} });
  self.localStorage = { getItem: (k) => (k in S ? S[k] : null), setItem: (k, v) => { S[k] = String(v); }, removeItem: (k) => { delete S[k]; } };
  self.getComputedStyle = () => ({ getPropertyValue: () => '' });
  self.document = {
    visibilityState: 'visible', hidden: false, head: part(), body: part(), documentElement: part(), fonts: self.fonts || null,
    addEventListener() {}, removeEventListener() {}, getElementById: (id) => canvases[id] || null, querySelector: () => null, querySelectorAll: () => [],
    createElement: (t) => (t === 'canvas' ? asElement(new OffscreenCanvas(1, 1)) : part()), createElementNS: part,
  };
}
