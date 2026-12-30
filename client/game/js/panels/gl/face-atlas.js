// GLASS 2 · WHICH FACE ATLAS: the plain one, or the comic look's inked one.
//
// Three renderers draw faces off the baked atlas (actor-faces.js): the street figures
// (gl/actors.js), the park's players (gl/ballpark.js) and the rink's skaters (gl/arena-heads.js).
// The comic look (gl/house-style.js) swaps in the inked atlas, the same masks with ink lines in the
// shade channel, so a face changes look without changing whose face it is.
//
// Each renderer keeps its own texture and its own upload rules. This only decides which image it
// should have and fetches it: call `poll()` once a frame, and when it hands back an image, upload
// that over the texture. It hands back each finished image once. A setting changed while an image
// is loading is caught on the next poll, so a quick off-on-off never strands the wrong atlas.
//
// Nothing swaps until the new image has decoded, so the old faces stay up meanwhile rather than
// going blank. `onReady` is called when an image the renderer wants has loaded, outside any frame,
// so a view that only draws on demand can ask for one; never upload from it, poll in the frame.

import { FACE_ATLAS } from '../actor-faces.js';
import { comicOn } from './house-style.js';

const urlOf = (path) => new URL('../../../' + path, import.meta.url).href;

/** A phone-class screen (GL_TIER's test in windshield.js, which the gl/ files can't import): it takes the half-size atlas. */
export const HALF_ATLAS = (() => {
  try {
    const mm = globalThis.matchMedia, sc = globalThis.screen;
    if (typeof mm !== 'function' || !sc) return false;
    if (globalThis.localStorage?.getItem('architect_gl_tier') === 'full') return false;
    const shortSide = Math.min(sc.width || 0, sc.height || 0);
    return mm('(pointer: coarse)').matches && shortSide > 0 && shortSide < 600;
  } catch { return false; }
})();

/** The atlas path for a look. `half` is the half-size atlas the phones and the rink use. */
export const faceAtlasPath = (half, ink) => (ink ? (half ? FACE_ATLAS.inkHalf : FACE_ATLAS.ink) : (half ? FACE_ATLAS.half : FACE_ATLAS.src));

/**
 * A feed of face atlases for one texture. `Img` is the Image constructor (the renderer's document's,
 * or the page's); without one, poll() always returns null and the stand-in texel stays.
 * Returns { poll(): Image | null, ink: boolean | null } — `ink` is the look of the last image handed
 * back, null before the first. `ink: true` asks for the inked atlas whatever the setting (the
 * close-up figure, gl/figure-hd.js, is always drawn in the comic manner).
 */
// One decoded image per (Image constructor, path), shared by every feed, so a renderer made after
// the first has its faces on its first frame instead of fetching them again. `preloadFaceAtlases`
// starts the ones this browser will draw at page load, before anybody is on screen.
const SHARED = new Map();   // Img -> Map(path -> { img, done, failed, waiters })
// IN A WORKER THERE'S NO Image (the street painted on its own thread, glass/foot-worker.js), so the atlas is fetched
// and decoded into an ImageBitmap, which texImage2D takes as it takes an image. ⚠ WebGL ignores the FLIP_Y, premultiply
// and colour-conversion pixel stores for an ImageBitmap, so the bitmap is made the way the uploads ask for (flipped,
// not premultiplied, no conversion: gl/actors.js, gl/figure-hd.js). Handed back as `bitmap`; sharedImage swaps it in.
class FetchImage {
  set src(url) {
    fetch(url).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.status))))
      .then((b) => createImageBitmap(b, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
      .then((bm) => { this.bitmap = bm; this.width = bm.width; this.height = bm.height; this.onload?.(); }, () => this.onerror?.());
  }
}
// ⚠ ON THE PAGE TOO, FOR THE CLOSE-UP FIGURE (gl/figure-hd.js). An <img> uploaded with no colour conversion is decoded
// again inside texImage2D, whatever decode() did: 0.44 s of frozen page as a TV drew its first person (2026-12-29).
// Undefined where it can't be made, and the feed takes its default.
export const offPageImage = () => (typeof document !== 'undefined' && typeof fetch === 'function' && typeof createImageBitmap === 'function' ? FetchImage : undefined);
// (read at each call, as the default always was: a page or a gate's stub may set Image after this module loads)
const defaultImg = () => (typeof globalThis.Image === 'function' ? globalThis.Image
  : typeof fetch === 'function' && typeof createImageBitmap === 'function' ? FetchImage : undefined);
function sharedImage(Img, path, early = false) {
  let byPath = SHARED.get(Img);
  if (!byPath) SHARED.set(Img, byPath = new Map());
  let e = byPath.get(path);
  if (e) return e;
  const img = new Img();
  e = { img, done: false, failed: false, waiters: new Set() };
  try { img.decoding = 'async'; } catch { /* not every Image has it */ }
  // fetched ahead of anybody needing it: behind the code and the city, which the page is waiting for
  if (early) { try { img.fetchPriority = 'low'; } catch { /* nor this */ } }
  const settle = (failed) => {
    if (e.done || e.settling) return;
    e.settling = true; e.failed = failed;
    if (!failed && img.bitmap) e.img = img.bitmap;   // a worker's (FetchImage)
    const run = () => { e.done = true; for (const w of e.waiters) { try { w(); } catch { /* the next poll picks it up */ } } e.waiters.clear(); };
    // decode() so the first upload isn't a stall on the main thread
    if (!failed && typeof img.decode === 'function') img.decode().then(run, run); else run();
  };
  img.onload = () => settle(false);
  img.onerror = () => settle(true);
  img.src = urlOf(path);
  byPath.set(path, e);
  return e;
}

/**
 * Start the face atlases this browser will draw, on the page's Image. Safe to call more than once.
 * It used to fetch all four, 2.2 MB of a first visit (2026-12-27), and most browsers draw off one: the inked atlas at
 * this screen's size, which is every close-up person's and, in the comic look, the street's. With the look off the
 * street wants the plain one too. The rink's half-size copy waits until a first visit has settled (`RINK_MS`), and
 * anything else, like the atlas for a look just switched to, loads when a feed asks.
 */
const RINK_MS = 30000;
export function preloadFaceAtlases(Img = globalThis.Image, half = HALF_ATLAS) {
  if (typeof Img !== 'function') return;
  const start = (h, ink) => { try { sharedImage(Img, faceAtlasPath(h, ink), true); } catch { /* no DOM */ } };
  start(half, true);
  if (!comicOn()) start(half, false);
  if (!half) { const t = setTimeout(() => start(true, true), RINK_MS); t?.unref?.(); }
}
if (typeof document !== 'undefined' && typeof globalThis.Image === 'function') preloadFaceAtlases();

/** How long a view holds its people back waiting for faces before it draws them without. */
export const FACE_WAIT_MS = 8000;

export function createFaceAtlasFeed({ half = false, Img = defaultImg(), onReady = null, ink: always = null } = {}) {
  let want = null, loading = null, ready = null, given = null;
  const born = Date.now();
  const feed = {
    ink: null,
    /** true once this feed has handed an atlas over, or given up waiting: draw people then. */
    get settled() { return given !== null || typeof Img !== 'function' || (loading && loading.e.failed) || Date.now() - born > FACE_WAIT_MS; },
    poll() {
      if (typeof Img !== 'function') return null;
      const ink = always ?? comicOn();
      if (want !== ink) {
        want = ink;
        if (given !== ink && (!loading || loading.ink !== ink)) {
          const e = sharedImage(Img, faceAtlasPath(half, ink));
          const me = { ink, img: e.img, e };
          loading = me;
          const arrive = () => { if (loading === me) { if (!e.failed) ready = me; loading = e.failed ? me : null; try { onReady?.(); } catch { /* the next frame picks it up anyway */ } } };
          if (e.done) arrive(); else e.waiters.add(arrive);
        }
      }
      // A cached image can be complete before onload has run.
      if (!ready && loading && !loading.e.failed && loading.e.done) { ready = loading; loading = null; }
      if (!ready) return null;
      const r = ready;
      ready = null;
      if (r.ink !== want) return null;   // the setting moved on while it loaded; the next poll fetches the right one
      given = r.ink;
      feed.ink = r.ink;
      return r.e.img;   // (not r.img: in a worker the decoded bitmap replaces the loader once it's in)
    },
  };
  return feed;
}
