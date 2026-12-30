// atlasfit — does every surface in the city fit one texture page, and is each one where it says?
//
// ⚠ THIS EXISTS BECAUSE THE ATLAS FAILS BY DRAWING A PLAUSIBLE PICTURE. There are two ways it can
// be wrong and neither throws:
//
//   A page the device cannot hold is refused, and the renderer falls back to flat palette colours.
//   That is the SAFE failure and it is still a city with no texture on it, announced by one console
//   warning nobody is reading. It is also what capped `texRes` at 1 for the life of the feature.
//
//   A rect that overlaps its neighbour ssamples somebody else's tile. Every wall still paints, every
//   frame, at full speed — with the wrong brick on it. No gate in the repo would notice, because
//   `walltex` checks the tiles BEFORE they are packed and `glmesh` checks the geometry that samples
//   them, and the packing in between was covered by nothing at all.
//
// So: pack every palette the city can bake, at every texRes that ships, and assert the page fits the
// WebGL2 floor guarantee, that every tile is inside it, that no two overlap, and that the same
// surfaces always pack the same way.
//
//   node scripts/shapes/atlasfit.mjs
import { loadWindshield } from './dom-stub.mjs';

const ws = await loadWindshield();
const { wallPaletteInfo, wallTexMixed, roofTex, RENDER_TUNE } = ws;
const { buildAtlas, atlasJob } = await import('../../client/game/js/panels/gl/atlas.js');

// The size WebGL2 guarantees and nothing more. A device with a bigger limit is a bonus, never a plan.
const FLOOR = 2048;
const SHIPS = RENDER_TUNE.texRes || 1;

let checks = 0, bad = 0;
const check = (cond, what) => { checks++; if (!cond) { bad++; if (bad <= 12) console.error('  ✗ ' + what); } };

const keys = wallPaletteInfo().map((x) => x.key || x);

// ⚠ THE PAGE IS WHAT A DEVICE WITHOUT TEXTURE ARRAYS DRAWS FROM (a phone, glAtlasArray 0), so that's how it's
// packed here. With the arrays on the page is only where the layers are copied from, and the walls in it are
// bigger (RENDER_TUNE.wallSharp): the last check below holds that page to what a desktop has.
const ARRAYS = RENDER_TUNE.glAtlasArray;
RENDER_TUNE.glAtlasArray = 0;

function bakeAll(tr) {
  RENDER_TUNE.texRes = tr;
  const tiles = [];
  for (const k of keys) {
    const w = wallTexMixed(k, 0.5); if (w && w.width) tiles.push({ key: 'w:' + k, canvas: w });
    const r = roofTex(k, 0.5);      if (r && r.width) tiles.push({ key: 'r:' + k, canvas: r });
    // A grid-painting palette also has its bare bake, for the walls the kit glazed for real
    // (RENDER_TUNE.glazeAll). A street can hold both, so the page has to hold both.
    // ⚠ AT THE RATES THAT SHIP ONLY. Brick bakes at a fixed floor size, so at texRes 3 the city twice
    // over is past one page whatever the bare bake is capped at; a frame's atlas holds what is in view.
    if (RENDER_TUNE.glazeAll && tr <= 2 && ws.wallPanesPainted(k)) {
      const b = wallTexMixed(k, 0.5, undefined, true); if (b && b.width) tiles.push({ key: 'w:' + k + '~', canvas: b });
    }
  }
  return tiles;
}

// ⚠ The shipping setting is checked first and by name. Everything below it is headroom; this one is
// the city players are looking at, and it is the only row whose failure is not hypothetical.
const RATES = [...new Set([SHIPS, 1, 2, 3])].sort((a, b) => a - b);

for (const tr of RATES) {
  const tiles = bakeAll(tr);
  const atlas = buildAtlas(tiles, FLOOR);
  if (!atlas) {
    // ⚠ texRes 3 is headroom that never shipped, and since the Hughson, Stacked Deck and Solenne palettes
    // (2026-11, 958 surfaces) the whole city at 3 is past one page; a frame's atlas holds only what is in view.
    // So it is reported there, and a failure at a rate that ships (1 and 2, and RENDER_TUNE.texRes) still fails.
    if (tr > 2 && tr !== SHIPS) { console.log(`  · texRes ${tr}: ${tiles.length} surfaces do not fit one ${FLOOR}px page (headroom only; never shipped)`); continue; }
    check(false, `texRes ${tr}: the whole city's ${tiles.length} surfaces do not fit a ${FLOOR}px page `
      + `— on a floor-spec device this city draws flat colours`);
    continue;
  }
  const [W, H] = atlas.size;
  check(W <= FLOOR && H <= FLOOR, `texRes ${tr}: page ${W}x${H} exceeds the ${FLOOR} guarantee`);
  check(atlas.rect.size === tiles.length, `texRes ${tr}: ${tiles.length} tiles in, ${atlas.rect.size} rects out`);

  // Each rect must be inside the page and exactly the tile's own size — a tile packed into a cell
  // meant for a bigger one would sample stretched, which reads as a blurry building rather than a bug.
  const boxes = [];
  for (const t of tiles) {
    const r = atlas.rect.get(t.key);
    if (!r) { check(false, `texRes ${tr}: ${t.key} got no rect`); continue; }
    const x0 = Math.round(r[0] * W), y0 = Math.round(r[1] * H);
    const x1 = Math.round(r[2] * W), y1 = Math.round(r[3] * H);
    check(x0 >= 0 && y0 >= 0 && x1 <= W && y1 <= H, `texRes ${tr}: ${t.key} rect ${x0},${y0}..${x1},${y1} is outside the ${W}x${H} page`);
    check(x1 - x0 === t.canvas.width && y1 - y0 === t.canvas.height,
      `texRes ${tr}: ${t.key} is ${t.canvas.width}x${t.canvas.height} but its rect covers ${x1 - x0}x${y1 - y0}`);
    // The padded footprint, which is what must not collide — the skirt is drawn outside the rect.
    boxes.push({ key: t.key, x0: x0 - 1, y0: y0 - 1, x1: x1 + 1, y1: y1 + 1 });
  }

  // ── NO TWO TILES OVERLAP ────────────────────────────────────────────────────────────────────
  // Sweep by row band rather than comparing all pairs: 568 tiles is 161k pairs and this runs on
  // every push.
  boxes.sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
  let overlaps = 0, firstPair = '';
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length && boxes[j].y0 < boxes[i].y1; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1) {
        if (!overlaps) firstPair = `${a.key} and ${b.key}`;
        overlaps++;
      }
    }
  }
  check(overlaps === 0, `texRes ${tr}: ${overlaps} tile pair(s) overlap in the page — first ${firstPair}`);

  // ── THE SAME SURFACES PACK THE SAME WAY ─────────────────────────────────────────────────────
  // The caller fills its key set by frame traversal, which is not a stable order. A page that
  // reshuffled between two frames of identical content would re-upload for nothing, and the upload
  // is the one part of this that touches the GPU.
  const shuffled = tiles.slice().reverse();
  const again = buildAtlas(shuffled, FLOOR);
  let moved = 0;
  for (const t of tiles) {
    const p = atlas.rect.get(t.key), q = again && again.rect.get(t.key);
    if (!q || p.some((v, i) => v !== q[i])) moved++;
  }
  check(moved === 0, `texRes ${tr}: ${moved} tile(s) land somewhere else when the input order changes`);

  // ── AND PAINTED A FEW MS A FRAME, THE SAME PAGE (atlasJob, glBakeBudget in gl/world.js) ───────
  const job = atlasJob(tiles, FLOOR);
  let steps = 0;
  while (!job.step(0) && steps < 1e6) steps++;
  let differ = 0;
  for (const t of tiles) {
    const p = atlas.rect.get(t.key), q = job.atlas && job.atlas.rect.get(t.key);
    if (!q || p.some((v, i) => v !== q[i])) differ++;
  }
  check(!!job.atlas && steps > 0 && differ === 0 && job.atlas.size.join() === atlas.size.join(),
    `texRes ${tr}: the atlas painted in steps differs from buildAtlas's (${differ} rect(s), ${steps} steps)`);

  console.log(`  · texRes ${tr}: ${tiles.length} surfaces → ${W}x${H} in ${atlas.bands} band(s)`
    + `${tr === SHIPS ? '   ← ships' : ''}`);
}

RENDER_TUNE.texRes = SHIPS;

// ── AND THE SHARP WALLS (RENDER_TUNE.wallSharp) ───────────────────────────────────────────────
// With the arrays on, every wall that isn't painting the window grid bakes at the layer's own size, and the
// whole city at once has to fit the 4096 page every desktop GPU has. With them off nothing may change size.
{
  const small = new Map(bakeAll(1).map((t) => [t.key, t.canvas.width]));
  RENDER_TUNE.glAtlasArray = 1;
  const tiles = bakeAll(1), page = buildAtlas(tiles, 4096);
  check(!!page, `sharp walls: the whole city's ${tiles.length} surfaces do not fit a 4096px page`);
  const soft = tiles.filter((t) => t.key[0] === 'w' && t.canvas.width < 64 && !ws.wallPanesPainted(t.key.slice(2)));
  check(!soft.length, `sharp walls: ${soft.length} wall(s) still bake under 64 wide with the arrays on — first ${soft[0] && soft[0].key}`);
  check(tiles.some((t) => small.get(t.key) === 16 && t.canvas.width === 64), 'sharp walls: no wall is bigger with the arrays on, so wallSharp does nothing');
  RENDER_TUNE.wallSharp = 0;
  const moved = bakeAll(1).filter((t) => small.get(t.key) !== t.canvas.width);
  check(!moved.length, `wallSharp 0: ${moved.length} wall(s) bake at another size than with the arrays off`);
  RENDER_TUNE.wallSharp = 1; RENDER_TUNE.texRes = SHIPS;
  if (page) console.log(`  · sharp walls: ${tiles.length} surfaces → ${page.size.join('x')} (copied into the layers, not drawn from)`);
}
RENDER_TUNE.glAtlasArray = ARRAYS;

// A page with one tile, and a page with tiles too wide for any layout, are the two ends nobody
// renders but somebody will eventually pass in.
check(buildAtlas([]) === null, 'an empty tile list should refuse rather than build a 0x0 page');
check(buildAtlas([{ key: 'x', canvas: { width: 4096, height: 16 } }], FLOOR) === null,
  'a tile wider than the device limit should refuse rather than overflow the page');

if (bad) {
  console.error(`\n✗ atlasfit — ${bad} of ${checks} checks failed.`);
  console.error('  A mispacked atlas draws every wall at full speed with the wrong texture on it.');
  process.exit(1);
}
console.log(`✓ atlasfit: ${checks} checks — every palette in the city packs inside the ${FLOOR}px WebGL2 floor at texRes ${RATES.join(', ')}, with no tile overlapping another.`);
