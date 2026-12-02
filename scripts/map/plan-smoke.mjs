// THE AERIAL MAP · IS THE PLAN CURRENT?
//
// client/game/assets/plan/plan.json is the GLASS Lite bake flattened to plan (scripts/map/plan-bake.mjs).
// A Lite re-bake that forgot the plan leaves the aerial minimap drawing the old roofs, so this fails
// when the plan's `src` isn't the hash of the Lite index in the tree, and checks the file's shape:
// every tile placed, every face a colour, a height and at least three points. It reads two files and
// writes nothing.
//
// Run:  node scripts/map/plan-smoke.mjs

import { readFileSync, existsSync } from 'node:fs';
import { liteSource, PLAN_Q } from './plan-bake.mjs';

const LITE = new URL('../../client/game/assets/lite/index.json', import.meta.url);
const PLAN = new URL('../../client/game/assets/plan/plan.json', import.meta.url);
const fail = [];

if (!existsSync(PLAN)) fail.push('no plan.json: run npm run plan:bake');
else {
  const index = JSON.parse(readFileSync(LITE, 'utf8'));
  const plan = JSON.parse(readFileSync(PLAN, 'utf8'));
  if (plan.src !== liteSource(index)) fail.push(`plan.json was baked from other Lite files (${plan.src} vs ${liteSource(index)}): run npm run plan:bake`);
  if (plan.q !== PLAN_Q) fail.push(`plan.json quantum ${plan.q}, the bake's is ${PLAN_Q}`);
  const want = index.chunks.reduce((n, c) => n + c.tiles, 0);
  if (!Array.isArray(plan.tiles) || !plan.tiles.length) fail.push('plan.json has no tiles');
  else {
    if (plan.tiles.length > want) fail.push(`plan.json has ${plan.tiles.length} tiles, Lite only ${want}`);
    const seen = new Set();
    for (const t of plan.tiles) {
      const [x, y, , top, faces] = t;
      const k = x + ',' + y;
      if (!Number.isInteger(x) || !Number.isInteger(y)) { fail.push(`a tile at ${k} isn't on the grid`); continue; }
      if (seen.has(k)) fail.push(`${k} is in the plan twice`);
      seen.add(k);
      if (!(top >= 0)) fail.push(`${k}: no height`);
      let lastZ = -1;
      for (const f of faces) {
        if (!Number.isInteger(f[0]) || f[0] < 0 || f[0] > 0xffffff) { fail.push(`${k}: a face with no colour`); break; }
        if (f[1] < lastZ) { fail.push(`${k}: faces out of height order, so a low roof would paint over a high one`); break; }
        lastZ = f[1];
        if (f.length < 8 || (f.length - 2) % 2) { fail.push(`${k}: a face with ${(f.length - 2) / 2} points`); break; }
      }
    }
  }
}

if (fail.length) {
  for (const f of fail.slice(0, 20)) console.log('✗ ' + f);
  if (fail.length > 20) console.log(`… and ${fail.length - 20} more`);
  console.log(`plan-smoke: ${fail.length} failure(s)`);
  process.exit(1);
}
