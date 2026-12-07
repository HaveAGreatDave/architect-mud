// The interior minimap's floor plans (client/game/assets/plan/floors.json) were baked from the content tree as it
// stands: re-bake in memory and compare. Fails a stale bake; npm run floorplan:bake fixes it.
import fs from 'node:fs';
import { bakeFromContent } from './floorplan-bake.mjs';

const OUT = new URL('../../client/game/assets/plan/floors.json', import.meta.url);
const want = JSON.stringify(bakeFromContent()) + '\n';
const have = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
if (have !== want) { console.error('✗ floorplan: client/game/assets/plan/floors.json is stale against content/. Run npm run floorplan:bake'); process.exit(1); }
const B = JSON.parse(have).buildings;
const sol = B.map_int_solenne?.floors.find((f) => f.label === '24');
if (!sol || sol.rooms.length !== 4) { console.error('✗ floorplan: the Solenne\'s 24th floor should be one floor of four rooms'); process.exit(1); }
for (const [id, b] of Object.entries(B)) {
  for (const f of b.floors) if (f.rooms.some((r) => !(r[3] > r[2] && r[5] > r[4]))) { console.error(`✗ floorplan: ${id} floor ${f.label} has an empty room`); process.exit(1); }
}
