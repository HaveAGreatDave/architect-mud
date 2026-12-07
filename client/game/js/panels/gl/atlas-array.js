// GLASS'S SURFACES AS LAYERS (RENDER_TUNE.glAtlasArray; docs/proposals/glass-modern.md item 5).
//
// The other way to hand the GPU the surface bakes: instead of packing them into one page (gl/atlas.js),
// each bake is a layer of a texture array, so it can be mipmapped without a mip reading its
// neighbour's brick. This half is the bookkeeping, no GL: which surface is which layer, and the one
// layer size. The uploads are the view's (context.js setAtlasLayers, gl/core/texture-array.js).
//
// It answers the same questions as the atlas, so world.js keeps one code path: `rect` maps a texKey to
// [0, 0, 1, 1, layer]. The first four are a rect over the whole layer, so packGroup writes the bake's
// own 0..1 uv; the fifth is the layer, which packGroup folds into the material float.

// Every layer has one size. The bakes come in a few sizes (16x32 walls and 16x16 roofs at texRes 1,
// and a rare outlier), so the layer is the largest width and the largest height among the sizes that
// at least 2% of surfaces have. A smaller bake is scaled up by whole texels (a roof is each row
// twice); the rare bigger one is scaled down, which costs it some detail and saves every other layer
// from being sized for it. That was the atlas's old mistake too (see buildAtlas).
export function layerSize(tiles) {
  const counts = new Map();
  for (const t of tiles) { const k = t.canvas.width + 'x' + t.canvas.height; counts.set(k, (counts.get(k) || 0) + 1); }
  const floor = Math.max(2, Math.ceil(tiles.length * 0.02));
  let w = 0, h = 0;
  for (const [k, n] of counts) {
    if (n < floor) continue;
    const [cw, ch] = k.split('x').map(Number);
    if (cw > w) w = cw; if (ch > h) h = ch;
  }
  if (!w) for (const t of tiles) { if (t.canvas.width > w) w = t.canvas.width; if (t.canvas.height > h) h = t.canvas.height; }
  return [w, h];
}

// `tiles` is [{ key, canvas, night?, mat?, surf? }], as buildAtlas takes. Sorted by key, so the same
// set of surfaces always gets the same layers.
export function buildLayers(tiles) {
  if (!tiles.length) return null;
  const [w, h] = layerSize(tiles);
  const sizes = {};
  for (const t of tiles) { const k = t.canvas.width + 'x' + t.canvas.height; sizes[k] = (sizes[k] || 0) + 1; }
  const st = { layers: true, w, h, tiles: [], rect: new Map(), count: 0, sizes };
  addLayers(st, tiles.slice().sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0)));
  return st;
}

// Appends; every layer already given out keeps its number, so the kept mass isn't packed again.
// Returns the first new layer.
export function addLayers(st, tiles) {
  const from = st.tiles.length;
  for (const t of tiles) {
    if (st.rect.has(t.key)) continue;
    st.rect.set(t.key, [0, 0, 1, 1, st.tiles.length]);
    st.tiles.push(t);
  }
  st.count = st.tiles.length;
  return from;
}
