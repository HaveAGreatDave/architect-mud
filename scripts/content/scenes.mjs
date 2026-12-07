// Every scene in content/media_graphics (type 'scene') passes checkScene, and its room, trigger NPC and cast exist
// in content/. The server drops a scene that fails the check at boot, so a typo here would only show as a scene
// that never plays. See plugins/scenes/README.md.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { checkScene } from '../../client/shared/room-scene.js';

const root = new URL('../../content/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const dir = join(root, 'media_graphics');
const has = (table, id) => existsSync(join(root, table, `${id}.json`));
const bad = [];
let n = 0;
for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
  const row = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  if (row.type !== 'scene') continue;
  n++;
  let doc;
  try { doc = typeof row.content === 'string' ? JSON.parse(row.content) : row.content; } catch (e) { bad.push(`${f}: content isn't JSON (${e.message})`); continue; }
  for (const p of checkScene(doc)) bad.push(`${f}: ${p}`);
  if (doc?.zone && !has('zones', doc.zone)) bad.push(`${f}: no zone ${doc.zone}`);
  for (const [r, v] of Object.entries(doc?.roles || {})) if (v.npc && !has('npcs', v.npc)) bad.push(`${f}: role ${r} is ${v.npc}, who isn't in content/npcs`);
}
if (bad.length) { console.error(`scenes: ${bad.length} problem(s)\n  ` + bad.join('\n  ')); process.exit(1); }
if (process.argv.includes('--verbose')) console.log(`scenes: ${n} scene(s) ok`);
