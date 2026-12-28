// Compresses every text file under client/ ahead of time, into vendor/client-build/, for the server to
// send as they are (server/static-assets.js says why). Runs as npm's postinstall, which on Render is the
// build step. It does nothing anywhere else: with no RENDER_GIT_COMMIT the server wouldn't use the result.
//
// ⚠ A FAILURE HERE FAILS THE BUILD, ON PURPOSE. Render then keeps the last good deploy running. Starting
// without the build puts the compression back into the live process, which is what ran it out of memory.
//
// It compresses as hard as brotli goes, about 80 s of one core. CLIENT_BUILD_FAST=1 skips that, for the
// smoke, which checks what's in the build and not how small it is.
//
// It also writes the list of every file's hash (tableRow), images and sounds included, which is how a
// browser knows what it can keep after a deploy (client/game/sw.js).
//
// To try it: RENDER_GIT_COMMIT=test node scripts/client/prebuild-assets.mjs, then start the server with
// the same variable set.
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress } from 'node:zlib';
import { BUILD_DIR, CLIENT_ROOT, TABLE_KEY, bodyFile, buildAsset, tableRow } from '../../server/static-assets.js';

const commit = process.env.RENDER_GIT_COMMIT;
const best = !process.env.CLIENT_BUILD_FAST;
if (commit) {
  const t0 = Date.now();
  await rm(BUILD_DIR, { recursive: true, force: true });
  await mkdir(BUILD_DIR, { recursive: true });
  const todo = (await readdir(CLIENT_ROOT, { recursive: true, withFileTypes: true }))
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
  // smallest first, since the list is taken from its end: the big ones start together and none is left to run alone
  const sizes = new Map(await Promise.all(todo.map(async (f) => [f, (await stat(f)).size])));
  todo.sort((a, b) => sizes.get(a) - sizes.get(b));
  const files = {}, table = {};
  let bytes = 0;
  const work = async () => {
    for (let f; (f = todo.pop());) {
      const key = relative(CLIENT_ROOT, f).split(sep).join('/');
      const size = sizes.get(f);
      const { raw, br, etag } = await buildAsset(f, { best });
      const row = tableRow(key, etag);
      if (row) table[row[0]] = row[1];
      const body = br ?? raw;
      if (!body) continue;   // a picture or a sound, served off the disk as it is
      await writeFile(bodyFile(key), body);
      files[key] = { size, etag, br: !!br };
      bytes += body.length;
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  await writeFile(bodyFile(TABLE_KEY), await promisify(brotliCompress)(JSON.stringify({ build: commit, files: table })));
  // Last, so a build that stopped half way has no manifest and is never used.
  await writeFile(join(BUILD_DIR, 'manifest.json'), JSON.stringify({ commit, files }));
  console.log(`[client-build] ${Object.keys(files).length} files, ${(bytes / 1e6).toFixed(1)} MB, in ${Date.now() - t0} ms`);
}
