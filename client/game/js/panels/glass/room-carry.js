// A ROOM'S PICTURES, CARRIED TO THE STREET'S WORKER (docs/proposals/glass-120.md "Rooms on the worker").
//
// Most of what the page hangs on a room is plain data and goes as it is (foot-host.js ROOM_LIVE). Three things are drawn
// from the page's own canvases, which no message carries: the paint on its walls (`decals`: signs, posters, tags, a vat's
// monitors), the picture on its set while one's on (`screen`), and a computer's monitor while somebody's at it
// (gl/room-screens.js setLiveScreen). And the ice under a rink's openings (`underExtra`, freelook-view.js owRinkTick), a new
// picture nearly every frame. Each canvas goes across as a bitmap, once, and again only when it's been painted
// since; what's drawn with it is said by its number. A picture that hasn't landed yet leaves its decal or its screen out
// for a frame or two.
//
// ⚠ NO GL AND NO DOM HERE: the host half runs on the page, the other half in the worker, and the smoke gate runs both.

let NEXT = 1;

// ── THE PAGE'S HALF ──
// `post(message, transfer)` is the worker's postMessage, `bitmap` makes the copy (a test's own, or createImageBitmap).
// ⚠ NOT PREMULTIPLIED: these layers upload a canvas with its colours as painted, and a bitmap is uploaded as it was made.
const COPY = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
const DROP_MS = 20000;   // a picture nothing has shown for this long is let go in the worker, and sent again if it's wanted
// `beat` is how many frames the worker has painted, or null for one picture on the way at a time (`id`, streams).
const AHEAD = 2;   // the most of a stream's pictures on the way at once
export function createPicHost(post, bitmap = (src, how) => (how ? createImageBitmap(src, how) : createImageBitmap(src)), beat = () => null) {
  const of = new WeakMap(), live = new Map();   // canvas -> its record; number -> the same record
  let swept = 0;
  // ⚠ ONE PICTURE A FRAME THE WORKER PAINTS, with up to AHEAD on the way. Waiting for the last to be taken, the ice moved
  // on every other frame, 28 to 38 a second in a room at 60 (2026-12-27); sent without counting, a worker slower than the
  // page takes two between its frames and the arena is drawn for nothing. `owed` is the frames painted and not yet sent
  // for, kept up to AHEAD, since the word of a frame often lands just after the page's own frame starts.
  // (the count goes back to 0 when the fps meter reads it: that's one frame, not none)
  const waits = (p) => {
    const b = beat();
    if (b == null) return p.out > 0;
    if (b !== p.beat) { p.owed = Math.min(AHEAD, p.owed + (p.beat == null ? AHEAD : b > p.beat ? b - p.beat : 1)); p.beat = b; }
    return p.out >= AHEAD || p.owed < 1;
  };
  return {
    // This canvas's number, its picture on the way if it's new or `ver` has moved. One copy of it at a time: one painted
    // again meanwhile goes as soon as that lands, so a busy canvas sends only its latest.
    // `opaque`: a canvas with no clear part, so there's nothing to undo and the copy is a hundredth of the time.
    // `stream` (the ice) is a canvas with a new picture nearly every frame: `meta` goes with each one (the camera it was
    // drawn from), it's copied as it stands (it's opaque, so there's nothing to undo and it never leaves the GPU), and the
    // next isn't made till the worker says it has the last ('picGot') or, with `beat`, the last but one, or a worker held
    // up by a build is sent hundreds.
    id(src, ver, now, { stream = false, meta = null, opaque = false } = {}) {
      let p = of.get(src);
      if (!p) of.set(src, (p = { id: NEXT++, ver: null, w: 0, h: 0, busy: false, out: 0, beat: null, owed: 0, sent: false, used: now }));
      live.set(p.id, p);
      p.used = now;
      if (!p.busy && !(stream && waits(p)) && (!p.sent || p.ver !== ver || p.w !== src.width || p.h !== src.height)) {
        if (stream) { p.out++; p.owed--; } else p.busy = true;
        p.sent = true; p.ver = ver; p.w = src.width; p.h = src.height;
        if (stream) bitmap(src, null).then((bmp) => post({ type: 'pic', id: p.id, bmp, meta, ack: true }, [bmp]), () => { p.out--; });
        else bitmap(src, opaque ? null : COPY).then((bmp) => { p.busy = false; post({ type: 'pic', id: p.id, bmp }, [bmp]); }, () => { p.busy = false; });
      }
      return p.id;
    },
    // the worker has a stream's last picture, and whether this canvas's next would be taken (so it's worth drawing)
    got(id) { const p = live.get(id); if (p && p.out > 0) p.out--; },
    free(src) { const p = of.get(src); return !p || !(p.busy || waits(p)); },
    sweep(now) {
      if (now - swept < 5000) return;
      swept = now;
      const gone = [];
      for (const [id, p] of live) if (!p.busy && !p.out && now - p.used > DROP_MS) { gone.push(id); live.delete(id); p.sent = false; }
      if (gone.length) post({ type: 'picDrop', ids: gone });
    },
    get size() { return live.size; },
  };
}

// The paint on a room's walls as plain records, its pictures by number, or null for none. `was` is the last list sent
// for the room; the same object comes back when nothing about it has changed, so it isn't sent again.
// ⚠ A DECAL SAYS `fresh` ONCE, when its canvas has been painted since, and whoever uploads it clears that. Cleared here
// for the worker, the page's own layer would never hear of it and go back to an old picture when it paints again, so the
// canvas carries a count as well (`picVer`, which gl/interiors.js decalTexture compares).
const DECAL_PLAIN = ['key', 'tex', 'glow', 'foil', 'holo', 'owGain', 'oneSided'];
export function decalsOut(list, pics, was, now) {
  if (!list?.length) return null;
  const out = [];
  for (const d of list) {
    if (!d || !d.key || !d.src || !(d.src.width > 1) || !Array.isArray(d.quad) || d.quad.length !== 4) continue;
    if (d.fresh) { d.fresh = false; d.src.picVer = (d.src.picVer || 0) + 1; }
    const q = { pic: pics.id(d.src, d.src.picVer || 0, now, { opaque: !!d.opaque }), quad: d.quad.map((p) => [p[0], p[1], p[2]]), n: d.n ? [d.n[0], d.n[1], d.n[2]] : undefined };
    for (const k of DECAL_PLAIN) if (d[k] !== undefined) q[k] = d[k];
    out.push(q);
  }
  if (!out.length) return null;
  return was && sameDecals(was, out) ? was : out;
}
function sameDecals(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i];
    if (x.pic !== y.pic) return false;
    for (const k of DECAL_PLAIN) if (x[k] !== y[k]) return false;
    for (let c = 0; c < 4; c++) for (let j = 0; j < 3; j++) if (x.quad[c][j] !== y.quad[c][j]) return false;
    if (!x.n !== !y.n || (x.n && (x.n[0] !== y.n[0] || x.n[1] !== y.n[1] || x.n[2] !== y.n[2]))) return false;
  }
  return true;
}
// The picture on a room's set, by number, or null for none
export function screenOut(sc, pics, was, now) {
  if (!sc?.canvas || !(sc.canvas.width > 1)) return null;
  // ⚠ `opaque` WHEREVER IT'S TRUE: undoing the alpha of a wall TV's 1024 by 576 page blocked the thread 14 ms a picture,
  // up to thirty a second, and a room at 58 fps ran at 20 to 39 with its set on (2026-12-29)
  const pic = pics.id(sc.canvas, sc.ver, now, { opaque: !!sc.opaque });
  return was?.pic === pic ? was : { pic };
}

// The ice under a room's openings onto a rink: the openings, and the ice's picture by number, its camera with each picture
// (`uray`: gl/interiors.js uIceF), or null for none. The same object comes back while the openings are the same.
export function underOut(x, pics, was, now) {
  if (!x?.under || !(x.under.width > 1) || !(x.batch?.n > 0)) return null;
  const pic = pics.id(x.under, x.uver, now, { stream: true, meta: x.uray || null });
  return was?.pic === pic && was.batch === x.batch ? was : { batch: x.batch, ver: x.ver, pic };
}

// A batch as little as it takes: a part built into a big buffer sent the whole buffer, and a view of part of it still
// carries all of it across.
export function slimBatch(x, stride) {
  const b = x?.batch, n = b?.n * stride;
  return b?.data?.length > 4096 && n >= 0 && n < b.data.length / 2 ? { ...x, batch: { ...b, data: b.data.slice(0, n) } } : x;
}

// ── THE WORKER'S HALF ──
export function createPicStore() {
  const pics = new Map();   // number -> { bmp, ver }
  let ver = 0;
  const let_go = (p) => { try { p?.bmp?.close?.(); } catch { /* already gone */ } };
  return {
    take(m) { const was = pics.get(m.id); pics.set(m.id, { bmp: m.bmp, ver: ++ver, meta: m.meta || null }); let_go(was); },
    drop(ids) { for (const id of ids) { let_go(pics.get(id)); pics.delete(id); } },
    // the walls' paint with its pictures put on it, in place: a decal whose picture isn't in yet has none, and isn't drawn
    decals(list) { if (list) for (const d of list) d.src = pics.get(d.pic)?.bmp || null; return list; },
    // a set's picture as gl/interiors.js takes it, or null till it lands. `ver` is every picture's own, so a set that
    // changes canvas never reads as unchanged
    screen(sc) {
      const p = sc && pics.get(sc.pic);
      if (!p) return null;
      if (sc.at !== p) { sc.at = p; sc.now = { canvas: p.bmp, ver: p.ver }; }
      return sc.now;
    },
    // the ice under a room's openings as gl/interiors.js takes it, its latest picture and that picture's camera, or null
    // till the first lands
    under(x) {
      const p = x && pics.get(x.pic);
      if (!p) return null;
      if (x.at !== p) { x.at = p; x.now = { batch: x.batch, ver: x.ver, under: p.bmp, uver: p.ver, uray: p.meta }; }
      return x.now;
    },
    get: (id) => pics.get(id) || null,
    get size() { return pics.size; },
  };
}
