// THE AERIAL MAP · THE CITY SEEN FROM STRAIGHT ABOVE.
//
// The aerial minimap (client/game/js/panels/minimap-aerial.js) draws every building as it looks from
// overhead, on a plain 2-D canvas, so a text player with no WebGL sees the same roofs a pilot does.
// It doesn't run a model: it reads this file, which is the GLASS Lite bake flattened. Every face of a
// building that points up (roofs, terraces, a parapet's top, a forecourt canopy) is kept as a polygon
// in plan, in its own day colour shaded by its slope, with the height of its top. Its ground faces (a forecourt,
// a lawn, a quay) are kept too, at height 0, so the ground round a building reads as what it is. Walls point sideways
// and can't be seen from above, so they're dropped. Painting the polygons lowest first is a correct
// overhead view without any union or clipping.
//
// The input is client/game/assets/lite/*.bin (scripts/lite/bake.mjs). The output is
// client/game/assets/plan/plan.json. `src` is a hash of the Lite index's chunk hashes, so
// scripts/map/plan-smoke.mjs can tell the plan is stale without baking anything.
//
// Format: { v, q, src, tiles: [[x, y, bt, top, faces], ...] }. A face is
// [rgb, z, x0, y0, x1, y1, ...]: rgb a 24-bit integer, z the face's top in 1/q of a tile, points in
// 1/q of a tile relative to the tile's centre (the Lite bake's frame: +x east, +y south). `top` is the
// building's highest point in metres.
//
// Run:  npm run plan:bake      (lite:bake runs it after itself)

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeChunk } from '../../client/game/js/panels/gl/lite-format.js';
import { TILE_M } from '../../client/shared/world-scale.js';

const LITE = new URL('../../client/game/assets/lite/', import.meta.url);
const OUT = new URL('../../client/game/assets/plan/', import.meta.url);
export const PLAN_Q = 128;           // a point to 1/128 of a tile, about 14 cm
const UP = 0.35;                     // a face this far off vertical is a top (a steep roof still reads)
const MIN_AREA = 1 / (PLAN_Q * PLAN_Q);   // smaller than a quantum: a bolt head

// The hash the plan was baked from. The gate recomputes it from the index alone.
export function liteSource(index) {
  const h = createHash('sha1');
  for (const c of index.chunks) h.update(`${c.file}:${c.hash};`);
  return h.digest('hex').slice(0, 16);
}

function area(p) {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]);
  return Math.abs(a) / 2;
}

// The day colour shaded as a sun in the north-west would light it, so a pitched roof reads as two
// planes and a flat one as a flat. A level face keeps its own colour.
function shade(rgb, n) {
  const lit = 1 + 0.35 * (-n[0] * 0.7 - n[1] * 0.7) * (1 - n[2]);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * lit)));
  return (c(rgb[0]) << 16) | (c(rgb[1]) << 8) | c(rgb[2]);
}

export function bakePlan() {
  const index = JSON.parse(readFileSync(new URL('index.json', LITE), 'utf8'));
  const tiles = [];
  let faces = 0;
  for (const c of index.chunks) {
    const chunk = decodeChunk(readFileSync(new URL(c.file, LITE)));
    for (const t of chunk.tiles) {
      const out = [];
      let top = 0;
      for (const f of t.faces) {
        if (!f.n || f.n[2] < UP) continue;
        if (f.alpha != null && f.alpha < 0.5) continue;   // glass you see through from above
        let z = 0;
        for (const p of f.p) z = Math.max(z, p[2]);
        top = Math.max(top, z);
        if (area(f.p) < MIN_AREA) continue;   // ground faces stay: a building's forecourt, lawn or quay is the bottom layer
        const pts = [];
        let lx = null, ly = null;
        for (const p of f.p) {
          const x = Math.round(p[0] * PLAN_Q), y = Math.round(p[1] * PLAN_Q);
          if (x === lx && y === ly) continue;   // two points the quantum made one
          pts.push(x, y); lx = x; ly = y;
        }
        if (pts.length < 6) continue;
        out.push([shade(f.rgb || [128, 128, 128], f.n), Math.round(z * PLAN_Q), ...pts]);
      }
      if (!out.length) continue;
      out.sort((a, b) => a[1] - b[1]);
      faces += out.length;
      tiles.push([t.x, t.y, t.bt || null, Math.round(top * TILE_M * 10) / 10, out]);
    }
  }
  tiles.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return { plan: { v: 1, q: PLAN_Q, src: liteSource(index), tiles }, faces };
}

if (/plan-bake\.mjs$/.test(process.argv[1] || '')) {
  const { plan, faces } = bakePlan();
  mkdirSync(OUT, { recursive: true });
  const body = JSON.stringify(plan);
  writeFileSync(new URL('plan.json', OUT), body + '\n');
  console.log(`plan: ${plan.tiles.length} buildings, ${faces} faces, ${(body.length / 1024).toFixed(0)} KB`);
}
