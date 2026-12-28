// The client build (scripts/client/prebuild-assets.mjs) and the heap cap are what let the server start inside
// 512 MB with players reconnecting. Nothing else fails when either is unhooked, so this does. It builds into a
// temp folder and checks that the result is used for its own commit only, and is what the server would have made.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, deflateSync, inflateSync } from 'node:zlib';

const fails = [];
const check = (name, ok, detail = '') => { if (!ok) fails.push(`${name}${detail ? `: ${detail}` : ''}`); };
const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
check('postinstall runs the client build', /prebuild-assets\.mjs/.test(scripts.postinstall));
const cap = Number(/--max-old-space-size=(\d+)/.exec(scripts.start)?.[1]);
check('npm start caps the heap for a 512 MB instance', cap > 0 && cap <= 320, scripts.start);

// a picture the build unpacks (server/png-repack.js) is still the same picture: one made here with every row filter
// there is comes back as the pixels it was made from, and a face atlas comes out of the real path a great deal smaller
{
  const { unpackedPngs } = await import('../../server/png-repack.js');
  const { buildAsset } = await import('../../server/static-assets.js');
  const W = 40, H = 25, px = Buffer.from(Array.from({ length: W * H * 4 }, (_, i) => (i * 37 + (i >> 5) * 11) & 255)), rows = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) {
    const f = y % 5, at = y * (W * 4 + 1);
    rows[at] = f;
    for (let x = 0; x < W * 4; x++) {
      const i = y * W * 4 + x, a = x > 3 ? px[i - 4] : 0, b = y ? px[i - W * 4] : 0, c = x > 3 && y ? px[i - W * 4 - 4] : 0;
      const near = [a, b, c].sort((p, q) => Math.abs(a + b - c - p) - Math.abs(a + b - c - q) || [a, b, c].indexOf(p) - [a, b, c].indexOf(q))[0];
      rows[at + 1 + x] = px[i] - [0, a, b, (a + b) >> 1, near][f];
    }
  }
  const chunk = (type, data) => { const o = Buffer.alloc(data.length + 12); o.writeUInt32BE(data.length, 0); o.write(type, 4, 'latin1'); data.copy(o, 8); return o; };
  const ihdr = Buffer.from([0, 0, 0, W, 0, 0, 0, H, 8, 6, 0, 0, 0]), sign = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = (h) => Buffer.concat([sign, chunk('IHDR', h), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
  const [kept, plain] = unpackedPngs(png(ihdr)).map((p) => inflateSync(p.subarray(41, 41 + p.readUInt32BE(33))));
  check('a picture unpacked with its filters keeps its rows', kept?.equals(rows));
  check('and with none, its pixels', plain?.length === rows.length && Array.from({ length: H }, (_, y) => y).every((y) => plain[y * (W * 4 + 1)] === 0 && plain.subarray(y * (W * 4 + 1) + 1, (y + 1) * (W * 4 + 1)).equals(px.subarray(y * W * 4, (y + 1) * W * 4))));
  check('an interlaced picture is left alone', unpackedPngs(png(Buffer.from([...ihdr.subarray(0, 12), 1]))).length === 0);
  check('and so is anything else', unpackedPngs(Buffer.from('not a picture')).length === 0);
  const face = join(process.cwd(), 'client/game/assets/actor-faces-ink-half.png'), was = readFileSync(face).length, built = await buildAsset(face, { best: true });
  check('the build repacks a face atlas', built.br?.length < was * 0.6, `${was} to ${built.br?.length}`);
  check('a running server does not', !(await buildAsset(face)).br);
}

const dir = mkdtempSync(join(tmpdir(), 'client-build-'));
try {
  const env = { ...process.env, CLIENT_BUILD_DIR: dir, RENDER_GIT_COMMIT: 'smoke', CLIENT_BUILD_FAST: '1' };
  execFileSync(process.execPath, ['scripts/client/prebuild-assets.mjs'], { env, stdio: 'pipe' });
  const FILES = ['client/game/index.html', 'client/game/js/main.js', 'client/game/styles.css', 'client/shared/vehicle-meshes.js'];
  // A process per commit: the module reads the manifest once.
  const ask = (commit) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { resolve } from 'node:path'; import { statSync } from 'node:fs';
    import { brotliDecompressSync } from 'node:zlib';
    import { readBuildTable, readPrebuilt, prebuiltCount } from './server/static-assets.js';
    const out = {};
    for (const f of ${JSON.stringify(FILES)}) {
      const size = statSync(f).size;
      out[f] = { etag: (await readPrebuilt(resolve(f), size))?.etag ?? null, stale: await readPrebuilt(resolve(f), size + 1) };
    }
    const list = await readBuildTable();
    process.stdout.write(JSON.stringify({ count: await prebuiltCount(), out, list: list && JSON.parse(brotliDecompressSync(list)) }));`],
  { env: { ...env, RENDER_GIT_COMMIT: commit }, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }));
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
  // the list the browser's cache goes by (client/game/sw.js, build-cache-smoke.mjs): the same hash the ETag carries
  const L = mine.list?.files || {};
  check('the build lists its files and their hashes', mine.list?.build === 'smoke' && mine.out['client/game/js/main.js'].etag.startsWith(`W/"${L['/js/main.js']}`) && L['/js/main.js'].length === 12);
  check('pictures and shared files are on the list', Object.keys(L).some((p) => p.endsWith('.png')) && !!L['/shared/vehicle-meshes.js']);
  // the 3-D files the login screen asks for at once (login-city.js askFor): in the page, there, and none twice
  const shell = (await buildAsset(join(process.cwd(), 'client/game/index.html'))).br;
  const html = brotliDecompressSync(shell).toString('utf8');
  const G = JSON.parse(/<script type="application\/json" id="glass-graph">([^<]*)</.exec(html)?.[1] || '{}');
  const boot = new Set([...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1].replace(/^(?!\/)/, '/')));
  const both = [...(G.now || []), ...(G.next || [])];
  check('the page lists the 3-D files', G.now?.length > 300 && G.next?.length > 40, `${G.now?.length} and ${G.next?.length}`);
  check('every one of them is in the build', both.every((p) => L[p]), both.filter((p) => !L[p]).slice(0, 5).join(' '));
  check('none is asked for twice', new Set(both).size === both.length && !both.some((p) => boot.has(p)));
  const other = ask('other');
  check("another commit's build is refused", other.count === 0 && other.list === null);
  check('no commit, no build', ask('').count === 0);
} finally { rmSync(dir, { recursive: true, force: true }); }

if (fails.length) { for (const f of fails) console.error(`✗ ${f}`); process.exit(1); }
console.log('✓ client build');
process.exit(0);
