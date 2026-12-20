// Fetches Stockfish's small single-threaded build for the chess tables (plugins/gametable/stockfish.js) into
// vendor/stockfish/. Runs as npm's postinstall, so a deploy has it; run it by hand with `npm run chess:engine`.
//
// Why not a dependency: the `stockfish` npm package is 205 MB unpacked, every build of the engine, and we use 1.9 MB
// of it. These are that package's own files, at a pinned version, refused unless their SHA-256 matches.
//
// ⚠ GPL-3.0. Stockfish runs on the server in its own process and is never served to a browser or committed: the
// folder is gitignored. Its licence is fetched beside it. Source: https://github.com/nmrugg/stockfish.js
//
// Never fails an install: without the engine the tables play on bot-chess.js.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = '19.0.2';
const FILES = [
  ['bin/stockfish-19-lite-single.js', '2ecba87750dc4dbd47085c1975610980f0cedba87ebab2e47a91f43ba5c3404c'],
  ['bin/stockfish-19-lite-single.wasm', 'ee4f115bdb2d32cadf96cada104a05b5ec257d7ad6f57582190b49bc71f096de'],
  ['Copying.txt', '0b383d5a63da644f628d99c33976ea6487ed89aaa59f0b3257992deac1171e6b'],
];
const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'vendor', 'stockfish');
const sha = (buf) => createHash('sha256').update(buf).digest('hex');

try {
  mkdirSync(DIR, { recursive: true });
  // this repo is ESM and the engine's loader isn't, so its folder says so
  writeFileSync(join(DIR, 'package.json'), '{ "type": "commonjs" }\n');
  let got = 0;
  for (const [path, want] of FILES) {
    const out = join(DIR, path.split('/').pop());
    if (existsSync(out) && sha(readFileSync(out)) === want) continue;
    const res = await fetch(`https://unpkg.com/stockfish@${VERSION}/${path}`, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (sha(buf) !== want) throw new Error(`${path}: checksum mismatch`);
    writeFileSync(out, buf);
    got++;
  }
  console.log(got ? `[chess] Stockfish ${VERSION} fetched` : `[chess] Stockfish ${VERSION} already here`);
} catch (e) {
  console.warn(`[chess] no Stockfish (${e.message}); chess tables will use the built-in opponent`);
}
