// A ROOM'S PICTURES, CARRIED TO THE STREET'S WORKER (docs/proposals/glass-120.md "Rooms on the worker").
//
// Most of what the page hangs on a room is plain data and goes as it is (foot-host.js ROOM_LIVE). Three things are drawn
// from the page's own canvases, which no message carries: the paint on its walls (`decals`: signs, posters, tags, a vat's
// monitors), the picture on its set while one's on (`screen`), and a computer's monitor while somebody's at it
// (gl/room-screens.js setLiveScreen). Each canvas goes across as a bitmap, once, and again only when it's been painted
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
export function createPicHost(post, bitmap = (src) => createImageBitmap(src, COPY)) {
  const of = new WeakMap(), live = new Map();   // canvas -> its record; number -> the same record
  let swept = 0;
  return {
    // This canvas's number, its picture on the way if it's new or `ver` has moved. One copy of it at a time: one painted
    // again meanwhile goes as soon as that lands, so a busy canvas sends only its latest.
    id(src, ver, now) {
      let p = of.get(src);
      if (!p) of.set(src, (p = { id: NEXT++, ver: null, w: 0, h: 0, busy: false, sent: false, used: now }));
      live.set(p.id, p);
      p.used = now;
      if (!p.busy && (!p.sent || p.ver !== ver || p.w !== src.width || p.h !== src.height)) {
        p.busy = true; p.sent = true; p.ver = ver; p.w = src.width; p.h = src.height;
        bitmap(src).then((bmp) => { p.busy = false; post({ type: 'pic', id: p.id, bmp }, [bmp]); }, () => { p.busy = false; });
      }
      return p.id;
    },
    sweep(now) {
      if (now - swept < 5000) return;
      swept = now;
      const gone = [];
      for (const [id, p] of live) if (!p.busy && now - p.used > DROP_MS) { gone.push(id); live.delete(id); p.sent = false; }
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
    const q = { pic: pics.id(d.src, d.src.picVer || 0, now), quad: d.quad.map((p) => [p[0], p[1], p[2]]), n: d.n ? [d.n[0], d.n[1], d.n[2]] : undefined };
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
  const pic = pics.id(sc.canvas, sc.ver, now);
  return was?.pic === pic ? was : { pic };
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
    take(m) { const was = pics.get(m.id); pics.set(m.id, { bmp: m.bmp, ver: ++ver }); let_go(was); },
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
    get: (id) => pics.get(id) || null,
    get size() { return pics.size; },
  };
}
