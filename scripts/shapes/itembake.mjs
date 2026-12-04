// ITEM RECIPES BAKE AND DRAW. Every file in content/item_models/ is a valid recipe named for its id,
// client/shared/item-recipes.js is what a fresh bake writes, and buildItemModel draws each recipe into a
// real ballpark-mesh batch with a sane frame size. No database, no browser, nothing written.
import { readFileSync, existsSync } from 'node:fs';
import { bakeItemModels, renderModule, OUT } from './bake-item-models.mjs';
import { createBatch } from '../../client/game/js/panels/gl/ballpark-mesh.js';
import { buildItemModel, ITEM_MODELS } from '../../client/game/js/panels/gl/item-models.js';

const fails = [];
const res = bakeItemModels();
fails.push(...res.errors);
const now = existsSync(OUT) ? readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : '';
if (now !== renderModule(res)) fails.push('client/shared/item-recipes.js is stale: run `npm run items:bake`');

for (const id of Object.keys(res.rows)) {
  if (!ITEM_MODELS.includes(id)) fails.push(`${id}: baked but not in ITEM_MODELS`);
  const b = createBatch(256);
  let size;
  try { size = buildItemModel(b, id); } catch (e) { fails.push(`${id}: throws: ${e.message}`); continue; }
  if (!b.n) fails.push(`${id}: draws no triangles`);
  if (!size.every((v) => Number.isFinite(v)) || size[1] <= 0) fails.push(`${id}: bad frame size ${JSON.stringify(size)}`);
}

if (fails.length) { for (const f of fails) console.error('itembake:', f); process.exit(1); }
