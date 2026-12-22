// The client build (scripts/client/prebuild-assets.mjs) and the heap cap are what let the server start inside
// 512 MB with players reconnecting. Nothing else fails when either is unhooked, so this does. It builds into a
// temp folder and checks that the result is used for its own commit only, and is what the server would have made.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fails = [];
const check = (name, ok, detail = '') => { if (!ok) fails.push(`${name}${detail ? `: ${detail}` : ''}`); };
const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
check('postinstall runs the client build', /prebuild-assets\.mjs/.test(scripts.postinstall));
const cap = Number(/--max-old-space-size=(\d+)/.exec(scripts.start)?.[1]);
check('npm start caps the heap for a 512 MB instance', cap > 0 && cap <= 320, scripts.start);

const dir = mkdtempSync(join(tmpdir(), 'client-build-'));
try {
  const env = { ...process.env, CLIENT_BUILD_DIR: dir, RENDER_GIT_COMMIT: 'smoke' };
  execFileSync(process.execPath, ['scripts/client/prebuild-assets.mjs'], { env, stdio: 'pipe' });
  const FILES = ['client/game/index.html', 'client/game/js/main.js', 'client/game/styles.css', 'client/shared/vehicle-meshes.js'];
  // A process per commit: the module reads the manifest once.
  const ask = (commit) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { resolve } from 'node:path'; import { statSync } from 'node:fs';
    import { readPrebuilt, prebuiltCount } from './server/static-assets.js';
    const out = {};
    for (const f of ${JSON.stringify(FILES)}) {
      const size = statSync(f).size;
      out[f] = { etag: (await readPrebuilt(resolve(f), size))?.etag ?? null, stale: await readPrebuilt(resolve(f), size + 1) };
    }
    process.stdout.write(JSON.stringify({ count: await prebuiltCount(), out }));`],
  { env: { ...env, RENDER_GIT_COMMIT: commit }, encoding: 'utf8' }));
  const mine = ask('smoke');
  const { buildAsset } = await import('../../server/static-assets.js');
  const log = console.log; console.log = () => {};   // the preload count, which isn't a result
  for (const f of FILES) {
    const live = await buildAsset(join(process.cwd(), f));
    check(`${f} is the bytes the server would make`, mine.out[f].etag === live.etag, `${mine.out[f].etag} vs ${live.etag}`);
    check(`${f} at another size is refused`, mine.out[f].stale === null);
  }
  console.log = log;
  check('the build covers the client', mine.count > 500, `${mine.count} files`);
  check("another commit's build is refused", ask('other').count === 0);
  check('no commit, no build', ask('').count === 0);
} finally { rmSync(dir, { recursive: true, force: true }); }

if (fails.length) { for (const f of fails) console.error(`✗ ${f}`); process.exit(1); }
console.log('✓ client build');
process.exit(0);
