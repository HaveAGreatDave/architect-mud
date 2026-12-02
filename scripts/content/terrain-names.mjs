// terrain-names — take the invented names off plain ground (2026-11-28).
//
//   node scripts/content/terrain-names.mjs          report what it would do
//   node scripts/content/terrain-names.mjs --write  rewrite the zone files
//
// A pure-terrain tile with no `name` goes by "<place> X:<x> Y:<y>" (derive.mjs
// terrainTileName). This removes `name` from the files where the name was only
// the patch's pool name ("Coldwater Basin" on 684 tiles), and keeps it where the
// tile is a real place:
//   - a name shared by 3 tiles or fewer (a landmark, a camp's corner, a quest stop)
//   - settlement ground: flags.camp or street_life; flags.no_spawn off a cliff
//     (the Thornwarren's rows); flags.curtain on ash (Old Coldwater by the wall)
//   - a feature on the tile: aa_site, berth, airfield_id
//   - a fixed quest objective's target
// Streets, lots, docks, the sewer and buildings aren't pure terrain, so it never
// looks at them. A file with uncommitted changes is skipped and listed, so this
// never mixes with somebody else's work in progress.
//
// Files only; run `npm run content:import` afterwards to update the local DB.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { CONTENT_DIR, canonicalJson, readPalette } from './lib.mjs';
import { terrainTileName } from './derive.mjs';

const write = process.argv.includes('--write');
const palette = readPalette();
const KEEP_FLAGS = ['camp', 'street_life', 'aa_site', 'berth', 'airfield_id'];
// A cliff carries no_spawn because nothing stands on a wall, not because it's a
// settlement; the Curtain's grass and water are open ground like any other.
const keepFlag = (f) => KEEP_FLAGS.find(k => f[k] != null && f[k] !== false)
  || (f.no_spawn && f.terrain !== 'cliff' ? 'no_spawn' : null)
  || (f.curtain && f.terrain === 'ash' ? 'curtain' : null);
const SHARED_BY_AT_MOST = 3;

const dirty = new Set(execFileSync('git', ['status', '--porcelain', '--', 'content/zones'], { encoding: 'utf8' })
  .split('\n').filter(Boolean).map(l => l.slice(3).trim().split('/').pop()));

const questTargets = new Set();
for (const f of readdirSync(join(CONTENT_DIR, 'quests')).filter(n => n.endsWith('.json'))) {
  const q = JSON.parse(readFileSync(join(CONTENT_DIR, 'quests', f), 'utf8'));
  for (const o of q.objectives || []) if (o?.zone && !String(o.zone).startsWith('@')) questTargets.add(o.zone);
}

const dir = join(CONTENT_DIR, 'zones');
const terrain = [];
for (const file of readdirSync(dir).filter(n => n.endsWith('.json'))) {
  const raw = readFileSync(join(dir, file), 'utf8');
  const z = JSON.parse(raw);
  if (z.name == null || !terrainTileName(z, palette)) continue;
  terrain.push({ file, raw, z });
}
const count = new Map();
for (const { z } of terrain) count.set(z.name, (count.get(z.name) || 0) + 1);

const kept = new Map();      // reason -> n
const skippedDirty = [];
const notCanonical = [];
let stripped = 0;
const keep = (why) => kept.set(why, (kept.get(why) || 0) + 1);
for (const { file, raw, z } of terrain) {
  const f = z.flags || {};
  const flag = keepFlag(f);
  if (flag) { keep(`flags.${flag}`); continue; }
  if (questTargets.has(z.id)) { keep('quest target'); continue; }
  if (count.get(z.name) <= SHARED_BY_AT_MOST) { keep(`name on ${SHARED_BY_AT_MOST} tiles or fewer`); continue; }
  if (dirty.has(file)) { skippedDirty.push(file); continue; }
  // Take the one top-level line out of the text, so the diff is that line and
  // nothing else, then prove the file still parses to the same row minus name.
  const lines = raw.split(/(?<=\n)/);
  const at = lines.findIndex(l => /^  "name": /.test(l));
  const next = at >= 0 ? lines.slice(0, at).concat(lines.slice(at + 1)).join('') : null;
  const want = { ...z }; delete want.name;
  let same = false;
  try { same = next != null && canonicalJson(JSON.parse(next)) === canonicalJson(want); } catch { same = false; }
  if (!same) { notCanonical.push(file); continue; }
  stripped++;
  if (write) writeFileSync(join(dir, file), next);
}

console.log(`${terrain.length} named pure-terrain tiles`);
console.log(`${write ? 'stripped' : 'would strip'} ${stripped}`);
for (const [why, n] of [...kept].sort((a, b) => b[1] - a[1])) console.log(`  kept ${n}: ${why}`);
if (skippedDirty.length) console.log(`  skipped ${skippedDirty.length} with uncommitted changes: ${skippedDirty.join(', ')}`);
if (notCanonical.length) console.log(`  skipped ${notCanonical.length} whose name line couldn't be taken out cleanly: ${notCanonical.slice(0, 10).join(', ')}`);
if (!write) console.log('Dry run. Pass --write to rewrite the files.');
