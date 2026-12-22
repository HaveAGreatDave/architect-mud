// Compresses every text file under client/ ahead of time, into vendor/client-build/, for the server to
// send as they are (server/static-assets.js says why). Runs as npm's postinstall, which on Render is the
// build step. It does nothing anywhere else: with no RENDER_GIT_COMMIT the server wouldn't use the result.
//
// ⚠ A FAILURE HERE FAILS THE BUILD, ON PURPOSE. Render then keeps the last good deploy running. Starting
// without the build puts the compression back into the live process, which is what ran it out of memory.
//
// To try it: RENDER_GIT_COMMIT=test node scripts/client/prebuild-assets.mjs, then start the server with
// the same variable set.
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { BUILD_DIR, CLIENT_ROOT, COMPRESSIBLE, bodyFile, buildAsset } from '../../server/static-assets.js';

const commit = process.env.RENDER_GIT_COMMIT;
if (commit) {
  const t0 = Date.now();
  await rm(BUILD_DIR, { recursive: true, force: true });
  await mkdir(BUILD_DIR, { recursive: true });
  const todo = (await readdir(CLIENT_ROOT, { recursive: true, withFileTypes: true }))
    .filter((e) => e.isFile() && COMPRESSIBLE.has(extname(e.name)))
    .map((e) => join(e.parentPath, e.name)).sort();
  const files = {};
  let bytes = 0;
  const work = async () => {
    for (let f; (f = todo.pop());) {
      const key = relative(CLIENT_ROOT, f).split(sep).join('/');
      const { size } = await stat(f);
      const { raw, br, etag } = await buildAsset(f);
      const body = br ?? raw;
      await writeFile(bodyFile(key), body);
      files[key] = { size, etag, br: !!br };
      bytes += body.length;
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  // Last, so a build that stopped half way has no manifest and is never used.
  await writeFile(join(BUILD_DIR, 'manifest.json'), JSON.stringify({ commit, files }));
  console.log(`[client-build] ${Object.keys(files).length} files, ${(bytes / 1e6).toFixed(1)} MB, in ${Date.now() - t0} ms`);
}
