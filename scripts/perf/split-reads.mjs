// What a frame that only redraws still reads of the build's records (glass-120.md phase 5 step 5).
//
// Walks Marrow on foot through the real GL pass on a fake WebGL2 (movecost --gl --lite) with RENDER_TUNE.splitFrame 1,
// and puts a read trap on every record list a redraw hands the world pass (`globalThis.__splitTrap`, windshield.js
// splitTrap). Prints each list's reads by the function that made them. A build on another thread has to hand over
// whatever is listed here, or move the reading to the build. Not a gate: a map for the work.
//   node scripts/perf/split-reads.mjs [frames]
import { fileURLToPath } from 'node:url';

const FRAMES = Number(process.argv[2] || 60);
globalThis.__splitTrap = {};
const argv0 = process.argv;
process.argv = [argv0[0], fileURLToPath(new URL('./movecost.mjs', import.meta.url)), 'marrow', 'foot', '--gl', '--lite', '--frames', String(FRAMES), '--turn', '1', '--tune', 'splitFrame=1'];
const log = console.log;
console.log = () => {};
try { await import('./movecost.mjs'); } finally { console.log = log; process.argv = argv0; }
const T = globalThis.__splitTrap, S = globalThis.__split;
const redraws = Math.min(4, T.__n || 0);
delete T.__n; delete T.__live;

console.log(`${S ? S.redraws : 0} redraws (the first ${redraws} trapped, one read in 32 sampled), ${S ? S.builds : 0} builds; reads a redraw, by list and reader:`);
const by = {};
for (const [k, n] of Object.entries(T)) { const [list, who] = k.split(' | '); (by[list] ||= []).push([who, n]); }
for (const [list, rows] of Object.entries(by).sort((a, b) => b[1].reduce((s, r) => s + r[1], 0) - a[1].reduce((s, r) => s + r[1], 0))) {
  const tot = rows.reduce((s, r) => s + r[1], 0);
  console.log(`\n${list}: ${Math.round(tot / Math.max(1, redraws))} a redraw`);
  for (const [who, n] of rows.sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`  ${String(Math.round(n / Math.max(1, redraws))).padStart(8)}  ${who}`);
}
