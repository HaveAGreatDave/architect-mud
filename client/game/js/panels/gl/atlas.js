// GLASS'S OWN TEXTURES, PACKED FOR THE GPU.
//
// The renderer already bakes every surface it uses: one 16x32 canvas per palette per day/night per
// texRes, generated on first sight and cached forever (`getTex`). Nine procedural painters draw
// brick, stone, plate, lattice, concrete, bale, brass, tile and stucco into them, and the facade
// branch puts the window grid through on top. None of that has to be rewritten for GL — a canvas
// uploads straight into a texture.
//
// What DOES have to be solved is that a draw call can bind one texture. Binding per face would make
// a city several hundred draw calls and throw away the only thing GL is being asked to prove, so the
// tiles are packed into one atlas and each vertex carries the rect it should sample from.
//
// ⚠ THE TILES ARE PADDED, AND THE PADDING IS NOT COSMETIC. A texture sampler filtering near a tile
// edge reads the neighbouring tile, so an unpadded atlas paints a thin seam of somebody else's
// brick along every wall — worst on exactly the distant walls where the filtering does most work. A
// one-texel skirt of the tile's own edge pixels is what makes bilinear safe.
//
// ⚠ AND IT OWNS NO PALETTE. It is handed tiles and hands back rects; which palettes exist and what
// they look like stays where it already lives.

const PAD = 1;

// `tiles` is [{ key, canvas, mat? }]. Returns { canvas, matCanvas, rect: Map(key -> [u0, v0, u1, v1]), size }.
// `mat` is a tile's material data (RENDER_TUNE.glMatPage), the same size as its canvas. Every `mat`
// is drawn into a second page at the SAME rect, so the vertex UVs serve both pages and no attribute
// is added. A tile without one leaves its rect transparent, which the shader reads as "the page
// says nothing here". `matCanvas` is null when no tile has one.
// `night` is a tile's night bake (RENDER_TUNE.glDuskGPU), drawn into `nightCanvas` at the same rect,
// so the shader blends day and night by the hour instead of the page being baked again each step.
// ⚠ `maxSize` IS NOT OPTIONAL ADVICE. WebGL2 guarantees only that MAX_TEXTURE_SIZE is at least
// 2048, and the banded packer below is what keeps the city inside it: under the uniform grid it
// replaced, every palette at `texRes: 2` wanted a 2048×4096 page. On a device at the
// floor that upload is an INVALID_VALUE and nothing else — no throw, no warning, a city wearing a
// black texture. Refusing the page instead hands the renderer back to flat palette colours, which
// is a picture somebody can look at and recognise.
export function buildAtlas(tiles, maxSize = Infinity) {
  const job = atlasJob(tiles, maxSize);
  if (!job) return null;
  job.step(Infinity);
  return job.atlas;
}
// ── THE SAME PAGE PAINTED A FEW MS A FRAME (glBakeBudget in gl/world.js) ───────────────────────────
// The layout is cheap; painting every tile onto up to four pages was 0.9 s in one frame for the street
// warmed behind a room. `atlasJob` lays the page out as buildAtlas does and paints it in `step(ms)` calls,
// each stopping once `ms` have passed; `step` returns true when the page is whole, and `atlas` is then
// buildAtlas's result, tile for tile the same page. Null when there's nothing to pack or no page fits.
export function atlasJob(tiles, maxSize = Infinity) {
  if (!tiles.length) return null;
  // ── BANDED BY CELL SIZE, BECAUSE ONE OUTLIER USED TO SIZE EVERY CELL ───────────────────────
  //
  // ⚠ THIS WAS A UNIFORM GRID OF THE LARGEST CELL, AND THE COMMENT ON IT SAID THAT WASTES "A FEW
  // PERCENT". Measured, it wastes about seven eighths. The city bakes 283 wall tiles at 16x32 and
  // 284 roof tiles at 16x16 — and exactly ONE surface at 32x56, which under a uniform grid sized
  // the cell for all 568 of them. Every 16x16 roof sat in a 34x58 box.
  //
  // The cost of that was not memory, it was the RESOLUTION CEILING. `texRes` 2 wanted a 2048x4096
  // page, over the only size WebGL2 guarantees, so the whole city fell back to flat palette colours
  // on a floor-spec device and the dial could never be raised. Grouping tiles by their own cell and
  // laying each group out in its own band puts the same 568 surfaces at texRes 2 into 512x2048 —
  // and texRes 3 into 2048x2048, which the old packer could not reach at any setting.
  //
  // The page width is CHOSEN rather than derived: a band's column count is whatever fits across it,
  // so a wider page is fewer, taller bands. Trying the powers of two and keeping the smallest area
  // that fits the device is cheaper than reasoning about it and cannot pick a shape that does not.
  const groups = new Map();
  for (const t of tiles) {
    const k = t.canvas.width + 'x' + t.canvas.height;
    let g = groups.get(k); if (!g) groups.set(k, g = []);
    g.push(t);
  }
  // ⚠ Deterministic order, so the same set of surfaces always packs to the same page. The caller
  // fills its key set by frame traversal, which is not a stable order, and a page that reshuffled
  // between two frames of identical content would churn the upload for nothing.
  const bands = [...groups.entries()]
    .sort((x, y) => (y[1][0].canvas.height - x[1][0].canvas.height)
      || (y[1][0].canvas.width - x[1][0].canvas.width) || (x[0] < y[0] ? -1 : 1))
    .map(([, g]) => g.slice().sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0)));

  const widest = Math.max(...tiles.map((t) => t.canvas.width)) + PAD * 2;
  // ⚠ A BAND DOES NOT OWN ITS LAST ROW. Each group used to start a fresh row, so a group's partial
  // last row, and a group of one, was a full page width of nothing: one 96x168 surface cost a 170px
  // strip at texRes 3, and the city went 26px over the 2048 floor on the day it gained eleven
  // palettes. The groups are sorted tallest first, so a shorter one carries on along the shelf the
  // taller one left and always fits under its height. Still one pass, still deterministic.
  const layoutAt = (W) => {
    if (W < widest) return null;
    const at = [];
    let x = 0, y = 0, shelf = 0;
    for (const g of bands) {
      const cw = g[0].canvas.width + PAD * 2, ch = g[0].canvas.height + PAD * 2;
      for (const t of g) {
        if (x + cw > W) { y += shelf; x = 0; shelf = 0; }
        if (!shelf) shelf = ch;
        at.push([t, x, y]);
        x += cw;
      }
    }
    const H = pow2(y + shelf);
    return H > maxSize ? null : { W, H, at, used: y + shelf };
  };
  // ⚠ THE PAGE IS CHOSEN ON ITS LONGEST AXIS, NOT ITS AREA, and picking area first is a bug that
  // looks like it works. Halving the width doubles the band count and therefore the height, so every
  // candidate here has the SAME area — 64x8192, 128x4096 and 256x2048 are all 512k texels — and an
  // area comparison keeps whichever came first. That is the 64-wide one: a page eight thousand
  // texels tall, over the device limit on one axis while measuring as the smallest page available.
  let best = null;
  const CAP = Math.min(maxSize, 8192);
  for (let W = pow2(widest); W <= CAP; W *= 2) {
    const lay = layoutAt(W);
    if (!lay) continue;
    const worse = best && (Math.max(lay.W, lay.H) > Math.max(best.W, best.H)
      || (Math.max(lay.W, lay.H) === Math.max(best.W, best.H) && lay.W * lay.H >= best.W * best.H));
    if (!worse) best = lay;
  }
  // ⚠ AND COLUMNS UNDER THE SHELVES WHEN NO SHELF LAYOUT FITS. A shelf wastes the gap under every
  // short tile that rides a taller one, and with one pixel of padding round each tile two 48px roofs
  // (100) never fit under one 96px wall (98). At texRes 3 the city, eleven Thornwarren palettes
  // later, is 94% of a 2048 page with padding and its shelves came out 2074 tall. So: the tallest
  // groups on shelves as above, and the rest stacked DOWN columns in what is left, each column
  // starting under whatever is already above it, which wastes less than a tile at each column's
  // foot. Only tried when no shelf layout fits, so every page that packed before packs exactly as
  // it did. `used` is the whole page, so growAtlas finds no room and the caller rebuilds instead.
  if (!best && Number.isFinite(maxSize)) {
    const W = Math.min(CAP, maxSize), H = W;
    for (let s = bands.length - 1; s >= 0 && !best; s--) {
      const at = [], top = new Int32Array(W);
      let x = 0, y = 0, shelf = 0, ok = true;
      for (const g of bands.slice(0, s)) {
        const cw = g[0].canvas.width + PAD * 2, ch = g[0].canvas.height + PAD * 2;
        for (const t of g) {
          if (x + cw > W) { y += shelf; x = 0; shelf = 0; }
          if (!shelf) shelf = ch;
          at.push([t, x, y]);
          for (let i = x; i < x + cw; i++) top[i] = y + shelf;
          x += cw;
        }
      }
      // The current shelf's height reaches everything already on it.
      for (let i = 0; i < W; i++) if (top[i] > y) top[i] = y + shelf;
      const rest = bands.slice(s).sort((p, q) => (q[0].canvas.width - p[0].canvas.width) || (q[0].canvas.height - p[0].canvas.height));
      let cx = 0, cy = -1, col = 0;
      for (const g of rest) {
        const cw = g[0].canvas.width + PAD * 2, ch = g[0].canvas.height + PAD * 2;
        for (const t of g) {
          if (cy < 0 || cy + ch > H) {
            if (cy >= 0) cx += col;
            col = cw;
            if (cx + cw > W) { ok = false; break; }
            cy = 0; for (let i = cx; i < cx + cw; i++) if (top[i] > cy) cy = top[i];
            if (cy + ch > H) { ok = false; break; }
          }
          at.push([t, cx, cy]);
          cy += ch;
        }
        if (!ok) break;
      }
      if (ok && Math.max(...top) <= H) best = { W, H, at, used: H };
    }
  }
  if (!best) return { atlas: null, step: () => true };
  const { W, H } = best;

  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  // (painted by the CPU, 'willReadFrequently': thousands of little blits from little canvases, read once, to upload)
  const CPU = { willReadFrequently: true };
  const ctx = canvas.getContext('2d', CPU);
  ctx.imageSmoothingEnabled = false;

  let matCanvas = null, mctx = null, surfCanvas = null, sctx = null, nightCanvas = null, nctx = null;
  if (tiles.some((t) => t.night)) {
    nightCanvas = document.createElement('canvas');
    nightCanvas.width = W; nightCanvas.height = H;
    nctx = nightCanvas.getContext('2d', CPU);
    nctx.imageSmoothingEnabled = false;
  }
  if (tiles.some((t) => t.mat)) {
    matCanvas = document.createElement('canvas');
    matCanvas.width = W; matCanvas.height = H;
    mctx = matCanvas.getContext('2d', CPU);
    mctx.imageSmoothingEnabled = false;
  }
  // And the surface page (height and roughness, RENDER_TUNE.glSurfPage), the same way.
  if (tiles.some((t) => t.surf)) {
    surfCanvas = document.createElement('canvas');
    surfCanvas.width = W; surfCanvas.height = H;
    sctx = surfCanvas.getContext('2d', CPU);
    sctx.imageSmoothingEnabled = false;
  }

  const rect = new Map();
  const c0 = bands[0][0].canvas;
  const atlas = { canvas, matCanvas, surfCanvas, nightCanvas, rect, size: [W, H], cell: [c0.width + PAD * 2, c0.height + PAD * 2], count: tiles.length, bands: bands.length, used: best.used };
  let i = 0;
  const job = {
    atlas: null,
    step(ms) {
      const t0 = performance.now();
      while (i < best.at.length) {
        const [t, x, y] = best.at[i++];
        paintTile(ctx, mctx, sctx, nctx, rect, W, H, t, x, y);
        if (ms !== Infinity && performance.now() - t0 > ms) break;
      }
      if (i >= best.at.length) job.atlas = atlas;
      return !!job.atlas;
    },
  };
  return job;
}
// One tile into its cell on every page, and its rect into `rect`. Shared by buildAtlas and growAtlas.
function paintTile(ctx, mctx, sctx, nctx, rect, W, H, t, x, y) {
    {
      const cx = x + PAD, cy = y + PAD;
      const tw = t.canvas.width, th = t.canvas.height;
      // The skirt: the tile drawn once oversized behind itself, then the tile on top. Cheaper than
      // four edge blits and gives the same result for a one-texel pad.
      // ⚠ AND THE CELL IS CLEARED BETWEEN THE TWO, WHICH ONLY MATTERS ONCE A TILE HAS ALPHA IN IT.
      // A cut lattice leaves its openings transparent, and an opaque tile laid over a stretched
      // copy of itself hides that copy while a transparent one does not: the oversized ghost shows
      // through every hole, and what should be sky is a smeared second lattice. Clearing the cell
      // first keeps the one-texel skirt the sampler needs and leaves the holes empty. For an opaque
      // tile — every other surface in the city — this is byte-for-byte what it always was.
      ctx.drawImage(t.canvas, cx - PAD, cy - PAD, tw + PAD * 2, th + PAD * 2);
      ctx.clearRect(cx, cy, tw, th);
      ctx.drawImage(t.canvas, cx, cy);
      // The night page the same way, holes and all: the shader blends the two texel for texel.
      if (nctx && t.night && t.night.width === tw && t.night.height === th) {
        nctx.drawImage(t.night, cx - PAD, cy - PAD, tw + PAD * 2, th + PAD * 2);
        nctx.clearRect(cx, cy, tw, th);
        nctx.drawImage(t.night, cx, cy);
      }
      // The same skirt on the material page, or bilinear at the tile edge reads the empty texel
      // beside it and a wall's family fades to "nothing known" along its border.
      if (mctx && t.mat && t.mat.width === tw && t.mat.height === th) {
        mctx.drawImage(t.mat, cx - PAD, cy - PAD, tw + PAD * 2, th + PAD * 2);
        mctx.drawImage(t.mat, cx, cy);
      }
      if (sctx && t.surf && t.surf.width === tw && t.surf.height === th) {
        sctx.drawImage(t.surf, cx - PAD, cy - PAD, tw + PAD * 2, th + PAD * 2);
        sctx.drawImage(t.surf, cx, cy);
      }
      rect.set(t.key, [cx / W, cy / H, (cx + tw) / W, (cy + th) / H]);
    }
}

// ── NEW SURFACES ONTO A PAGE THAT ALREADY EXISTS (RENDER_TUNE.atlasGrow) ──────────────────────────
// A recentre that brings in one building with a surface the page hasn't got used to repack the whole
// page, and a repacked page moves every rect, so the kept mass was packed and uploaded again whole:
// 30-70 ms of a cab's recentre frame (scripts/perf/movecost.mjs). The page is a power of two over its
// last shelf, so there is usually room under it; the new tiles go on fresh shelves there, by the same
// rule, and every rect already handed out stays where it is. Returns false when they don't fit, or
// when they bring a page the atlas was built without (a material or surface page), and the caller
// builds the page again from scratch as it always did.
// ⚠ A GROWN PAGE DEPENDS ON THE ORDER SURFACES ARRIVED IN, unlike buildAtlas's. Nothing reads its
// layout but the rects it hands back, and a full rebuild (a new dusk epoch, or a page that fills)
// returns it to buildAtlas's packing.
export function growAtlas(A, tiles) {
  if (!A || !tiles.length) return !!A;
  if ((tiles.some((t) => t.mat) && !A.matCanvas) || (tiles.some((t) => t.surf) && !A.surfCanvas) || (tiles.some((t) => t.night) && !A.nightCanvas)) return false;
  const [W, H] = A.size;
  const sorted = tiles.slice().sort((p, q) => (q.canvas.height - p.canvas.height) || (q.canvas.width - p.canvas.width)
    || (p.key < q.key ? -1 : p.key > q.key ? 1 : 0));
  const at = [];
  let x = 0, y = A.used, shelf = 0;
  for (const t of sorted) {
    const cw = t.canvas.width + PAD * 2, ch = t.canvas.height + PAD * 2;
    if (cw > W) return false;
    if (x + cw > W) { y += shelf; x = 0; shelf = 0; }
    if (ch > shelf) shelf = ch;
    at.push([t, x, y]);
    x += cw;
  }
  if (y + shelf > H) return false;
  const ctx = A.canvas.getContext('2d');
  const mctx = A.matCanvas ? A.matCanvas.getContext('2d') : null, sctx = A.surfCanvas ? A.surfCanvas.getContext('2d') : null;
  const nctx = A.nightCanvas ? A.nightCanvas.getContext('2d') : null;
  for (const [t, tx, ty] of at) paintTile(ctx, mctx, sctx, nctx, A.rect, W, H, t, tx, ty);
  A.used = y + shelf;
  A.count += tiles.length;
  return true;
}

function pow2(n) { let p = 1; while (p < n) p *= 2; return p; }

// The UV a vertex samples, given its face and its index in it.
//
// ⚠ IT MATCHES WHAT THE 2-D RENDERER DOES, which is to stretch ONE tile across the whole face —
// `drawTexQuadPersp` maps the image's full 0..1 across the quad and subdivides only to keep the
// perspective honest. A GL path that tiled by world size instead would be a different building:
// same geometry, different number of windows.
export function faceUVs(face) {
  const n = face.p.length;
  if (face.kind === 'wall' && n === 4) {
    // Wall vertex order is [top-i, top-j, bottom-j, bottom-i] — see draw3DBoxAt.
    return [[0, 0], [1, 0], [1, 1], [0, 1]];
  }
  // A roof (or any n-gon): plan-project onto its own bounding box. Roof tiles are square and have
  // no up, so this is the mapping `roofTex` was drawn for.
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of face.p) {
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
  }
  const dx = (x1 - x0) || 1, dy = (y1 - y0) || 1;
  return face.p.map((p) => [(p[0] - x0) / dx, (p[1] - y0) / dy]);
}
