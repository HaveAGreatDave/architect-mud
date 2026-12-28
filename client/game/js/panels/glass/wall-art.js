// WALL ART: a picture a building wears that isn't lettering or neon (a club's shield, a crest, a mural).
//
// A region file registers the painter by id (`registerWallArt`) and its arm asks for the canvas through
// windshield.js `bakeWallArt`, which lays it as a decal the way every sign is laid. Going through an id is
// what lets GLASS Lite draw it: the bake can't hold a canvas, so it records `{ art: id, arg }` and the
// player's device paints it again (windshield.js `liteArtTex`). A canvas an arm paints for itself has no
// recipe, and the bake drops it without a word: Golden Goose Gardens' shields were missing from Lite for
// that reason.
//
// ⚠ A PICTURE THAT ARRIVES LATE IS PAINTED INTO THE CANVAS ALREADY ON THE WALL. A kept building and a Lite
// chunk both hold the canvas they were given and don't ask again, so a new canvas would never be seen.
// `repaintWallArt` paints the old one over and raises its `_rev`, and gl/decals.js sends it to the GPU
// again when that number has moved.
//
// Pure: no imports, and no DOM beyond the canvas it's handed.

const ART = new Map();      // id → { paint, w, h }
const CACHE = new Map();    // 'id|arg' → canvas

// `paint(g, w, h, arg)` draws the whole picture. `arg` is a string, and with the id it's the cache key
// and the recipe, so it has to say everything the picture depends on (which club, which light).
export function registerWallArt(id, paint, { w = 256, h = 256 } = {}) {
  ART.set(id, { paint, w, h });
  repaintWallArt(id);
}

// The canvas for one picture, painted on first use. `mk(w, h)` makes a canvas.
export function wallArtCanvas(id, arg, mk) {
  const art = ART.get(id);
  if (!art || !mk) return null;
  const key = id + '|' + arg;
  if (CACHE.has(key)) return CACHE.get(key);
  const c = mk(art.w, art.h), g = c && c.getContext && c.getContext('2d');
  if (!g) return null;
  c._lit = 0;   // paint, not a light
  c._rev = 0;
  CACHE.set(key, c);
  art.paint(g, art.w, art.h, arg);
  return c;
}

// Paint an id's canvases again where they are. `which(arg)` picks some of them; without it, all.
export function repaintWallArt(id, which = null) {
  const art = ART.get(id);
  if (!art) return;
  for (const [key, c] of CACHE) {
    if (!key.startsWith(id + '|')) continue;
    const arg = key.slice(id.length + 1), g = c.getContext('2d');
    if (!g || (which && !which(arg))) continue;
    g.clearRect(0, 0, c.width, c.height);
    art.paint(g, art.w, art.h, arg);
    c._rev++;
  }
}
