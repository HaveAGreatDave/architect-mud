// GLASS · A STACK'S SMOKE WHERE ITS ARM DOESN'T RUN
//
// A works' plume (glass/block-kit.js `plume`, drawPlume) is drawn by its arm, and three kinds of frame
// don't run the arm: a building from the GLASS Lite bake, one past the draw distance in the far ring
// (RENDER_TUNE.massFar), and one hidden behind the fronts (gpuArmHidden). The bake carries the plume as
// a moving part (LIVE_RECORD.drawPlume, `k: 'plume'`); the other two draw from the tile's own record
// (windshield.js farPlumesOf). Until 2026-12-18 the bake dropped them and the other two didn't exist,
// so a stack stopped smoking whenever a step changed which of these drew its building.
//
// This checks that the snapshot has stacks at all, that the record finds each of them, and that the
// bake and the record agree tile by tile: same count, same mouths. It writes nothing and needs no
// database, network or browser.
//
// Run:  node scripts/shapes/far-plumes.mjs

import { readFileSync, readdirSync } from 'node:fs';
import { loadWindshield } from './dom-stub.mjs';
import { chunkHeader } from '../../client/game/js/panels/gl/lite-format.js';

const ROOT = new URL('../../', import.meta.url);
const fail = [];
const ws = await loadWindshield();
const world = JSON.parse(readFileSync(new URL('client/game/flightsim-world.json', ROOT), 'utf8'));

// What the record says, tile by tile.
const rec = new Map();
for (const [k, c] of Object.entries(world.cells)) {
  if (!c || !c.bt || c.mark) continue;
  const [wx, wy] = k.split(',').map(Number);
  const r = ws.farPlumeRecords(c, wx, wy);
  if (r && r.length) rec.set(k, r);
}
if (!rec.size) fail.push('no tile in the snapshot has a plume on record: the far ring and hidden works would draw no smoke (farPlumesOf)');

// What the bake says (the midnight set; noon has the same mouths).
const DIR = new URL('client/game/assets/lite/', ROOT);
const baked = new Map();
for (const f of readdirSync(DIR)) {
  if (!f.endsWith('.bin')) continue;
  const head = chunkHeader(readFileSync(new URL(f, DIR)));
  for (const t of head.tiles) {
    const lv = (t.r && t.r.n1 && t.r.n1.lv) || [];
    const pl = lv.filter((l) => l.k === 'plume');
    if (pl.length) baked.set(t.x + ',' + t.y, pl);
  }
}
if (!baked.size) fail.push('the Lite bake holds no plume: a baked works never smokes (LIVE_RECORD.drawPlume, then npm run lite:bake)');

const key = (q) => [q.x, q.y, q.z].map((v) => Math.round(v * 100)).join(',');
for (const [k, pl] of baked) {
  const r = rec.get(k);
  if (!r) { fail.push(`${k}: the bake has ${pl.length} plume(s) and the record none`); continue; }
  const a = pl.map(key).sort().join(' '), b = r.map(key).sort().join(' ');
  if (a !== b) fail.push(`${k}: the bake's plumes (${a}) aren't the record's (${b})`);
}
// A record the bake doesn't have is fine only where the bake doesn't hold the tile (it's drawn by its arm on Lite).
const bakedTiles = new Set();
for (const f of readdirSync(DIR)) if (f.endsWith('.bin')) for (const t of chunkHeader(readFileSync(new URL(f, DIR))).tiles) bakedTiles.add(t.x + ',' + t.y);
for (const k of rec.keys()) if (bakedTiles.has(k) && !baked.has(k)) fail.push(`${k}: the record has plume(s) and the bake none; re-run npm run lite:bake`);

if (fail.length) {
  console.error('far-plumes: ' + fail.length + ' problem(s)\n  ' + fail.join('\n  '));
  process.exit(1);
}
