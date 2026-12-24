// The game's boot graph: every module the browser fetches and parses before the first screen.
//
// The server preloads main.js's whole static import graph (server/modulegraph.js), so a static import
// of a heavy module from a core file puts that module, and everything under it, on every cold load.
// panels/lazy-views.js exists so that core files don't, and nothing checked that they didn't: on
// 2026-12-19 a one-line import of `wardenAlarm` from warden-view.js had put the beast kit and the
// ballpark mesh in the boot graph, and two text rungs had brought in the synth lab. 381 KB brotli fell
// to 290 KB when they went back behind lazy-views.js.
//
// This weighs the list the server preloads (staticModuleGraph itself, so the two can't disagree),
// minified and brotli'd as server/index.js serves it, and fails over the ceiling. On failure it prints
// the biggest modules with the import chain that brought each in, since the chain is what you fix.
//
// The ceiling is a budget a little above where the tree sits, not a target: an ordinary feature lands
// under it, and a chain of 3-D code doesn't. Raising it is a deliberate edit with a reason beside it.
//
//   node scripts/client/boot-graph.mjs            # passes quietly, fails with the table
//   node scripts/client/boot-graph.mjs --table    # the table and the chains either way
import { readFileSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';
import { staticModuleGraph } from '../../server/modulegraph.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const GAME = join(ROOT, 'client/game');
const SHARED = join(ROOT, 'client/shared');
const TABLE = process.argv.includes('--table');

// Measured 2026-12-19 at 290 KB over 146 modules, under a ceiling of 310. Raised to 330 on 2026-12-23: 314 KB over 155
// modules once merged with the key map, the adult gate, voice chat and the login dial, which are needed at boot.
const CEILING_KB = 330;

const fileOf = (p) => p.startsWith('/shared/') ? join(SHARED, p.slice('/shared/'.length)) : join(GAME, p);
const files = staticModuleGraph(join(GAME, 'js/main.js'), GAME).map(fileOf);

// Who imported each file first, for the chains. The same two patterns modulegraph.js reads.
const STATIC_FROM = /^\s*(?:import|export)\s[^;]*?from\s*['"]([^'"]+)['"]/gm;
const BARE_IMPORT = /^\s*import\s*['"](\.[^'"]+)['"]/gm;
const parent = new Map([[files[0], null]]);
const sources = new Map();
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  sources.set(f, src);
  for (const re of [STATIC_FROM, BARE_IMPORT]) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src))) {
      const spec = m[1];
      if (!spec.startsWith('.') && !spec.startsWith('/')) continue;
      let t = spec.startsWith('/shared/') ? join(SHARED, spec.slice(8)) : spec.startsWith('/') ? join(GAME, spec) : join(dirname(f), spec);
      if (!t.endsWith('.js')) t += '.js';
      if (!parent.has(t)) parent.set(t, f);
    }
  }
}
const chain = (f) => {
  const out = [];
  for (let at = f; at; at = parent.get(at)) out.push(relative(GAME, at));
  return out.reverse().join(' → ');
};

// server/index.js minifyAsset and fillAsset: esbuild minify, then brotli at quality 5.
const rows = await Promise.all(files.map(async (f) => {
  const src = sources.get(f);
  let code = src;
  try { code = (await transform(src, { minify: true, charset: 'utf8', legalComments: 'none', logLevel: 'silent' })).code; } catch { /* served as written */ }
  const buf = Buffer.from(code, 'utf8');
  const br = brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }).length;
  return { f, min: buf.length, br };
}));
rows.sort((a, b) => b.br - a.br);
const totalKb = rows.reduce((s, r) => s + r.br, 0) / 1024;
const minKb = rows.reduce((s, r) => s + r.min, 0) / 1024;
const over = totalKb > CEILING_KB;

if (over || TABLE) {
  console.log(`boot graph: ${rows.length} modules, ${minKb.toFixed(0)} KB minified, ${totalKb.toFixed(0)} KB brotli (ceiling ${CEILING_KB} KB)`);
  for (const r of rows.slice(0, 15)) console.log(`  ${(r.br / 1024).toFixed(1).padStart(5)} KB  ${chain(r.f)}`);
}
if (over) {
  console.log(`\n✗ boot-graph: ${totalKb.toFixed(0)} KB brotli is over the ${CEILING_KB} KB ceiling.`);
  console.log('  A module that only one rare message or view needs belongs behind panels/lazy-views.js, not in a static import from a core file.');
  process.exit(1);
}
