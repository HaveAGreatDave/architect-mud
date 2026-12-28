// What the server sends for a file under client/: minified, comments stripped, compressed.
//
// Two callers, one set of bytes. server/index.js makes a body the first time a file is asked
// for, and scripts/client/prebuild-assets.mjs makes them all in Render's build step, where
// there's memory to do it in. ⚠ ON RENDER THE BUILD IS WHAT KEEPS THE SERVER ALIVE. esbuild
// and brotli running while the world was still settling, with players reconnecting on top,
// ran the 512 MB instance out of memory in every local trial (2026-12-22), and it restarted
// into the same players.
//
// A build is used only when it was made from the commit that's running (RENDER_GIT_COMMIT,
// set in both places) and the file is the size it was then. A local server has no commit, so
// it always works from the source and an edit shows at once.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { brotliCompress, constants } from "node:zlib";
import { glassGraph, modulePreloadTags } from "./modulegraph.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const brotliAsync = promisify(brotliCompress);
export const CLIENT_ROOT = join(__dirname, "../client");
export const BUILD_DIR = process.env.CLIENT_BUILD_DIR || join(__dirname, "../vendor/client-build");   // the smoke points it at a temp folder

// Only text types are compressed — .png/.ico are already compressed formats and
// running deflate over them burns CPU to make them marginally bigger. (The build step
// repacks the few PNGs that repeat, see pictureBody.)
// .bin is GLASS Lite's chunks: quantised vertices, which brotli takes to about an eighth.
export const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg", ".txt", ".xml", ".bin"]);
// Below ~1 KB the framing overhead and the CPU round trip cost more than the
// handful of bytes saved.
const COMPRESS_MIN_BYTES = 1024;

// See server/modulegraph.js for why these hints exist and why they are generated
// rather than written by hand. Computed lazily on first use and memoised for the
// process — the import graph is source, and source doesn't change under a running
// server (a dev restart re-walks it; `node --watch` restarts on every edit).
const MODULEPRELOAD_MARKER = "<!--MODULEPRELOAD-->";
let _preloadBlock = null;
function modulePreloadBlock() {
	if (_preloadBlock !== null) return _preloadBlock;
	const gameRoot = join(__dirname, "../client/game");
	try {
		_preloadBlock = modulePreloadTags(join(gameRoot, "js/main.js"), gameRoot);
		const n = (_preloadBlock.match(/rel="modulepreload"/g) || []).length;
		console.log(`  ⇢ ${n} modulepreload hint(s) generated for the game client`);
	} catch (err) {
		// A broken graph walk must never take the page down — worst case we serve
		// the shell without hints and the browser discovers modules the slow way.
		console.error(`[modulepreload] graph walk failed, serving without hints: ${err.message}`);
		_preloadBlock = "";
	}
	return _preloadBlock;
}

// The 3-D renderer's file list, as data the login screen reads (modulegraph.js glassGraph).
const GLASSGRAPH_MARKER = "<!--GLASSGRAPH-->";
let _glassBlock = null;
function glassGraphBlock() {
	if (_glassBlock !== null) return _glassBlock;
	try {
		_glassBlock = `<script type="application/json" id="glass-graph">${JSON.stringify(glassGraph(join(__dirname, "../client/game")))}</script>`;
	} catch (err) {
		// without it the browser finds the files an import at a time, as it used to
		console.error(`[glass-graph] graph walk failed, serving without it: ${err.message}`);
		_glassBlock = "";
	}
	return _glassBlock;
}

// ── JS and CSS minified on serve ──────────────────────────────────────────────
// The client source is heavily commented (windshield.js is 4.4 MB), and brotli only
// claws back part of that while the phone still parses every byte. esbuild's transform
// runs in its own process, so it costs the loop nothing, and it runs once per file
// version, inside the cache fill, like the compression.
//
// CSS goes through the same transform with the css loader. styles.css was a third of
// the boot download (171 KB of 530 KB brotli'd) and is 78 KB minified. Nothing reads a
// sheet's text back except to inject it (loadCss), so the rewrite is safe.
//
// Every file gets an external source map, served at "<file>.map" from the same cache
// entry, so DevTools shows the real source. Browsers fetch it only with DevTools open.
// Same behaviour locally and in prod, for the reason STAT_TTL_MS gives.
//
// Top-level names in a classic (non-module) script are globals, and esbuild leaves
// those alone without a format set. A file esbuild can't parse goes out as written.
let _esbuild = null;
export async function minifyAsset(raw, filePath, ext) {
	try {
		_esbuild ??= await import("esbuild");
		const name = filePath.split(/[\\/]/).pop();
		const css = ext === ".css";
		const out = await _esbuild.transform(raw.toString("utf8"), {
			...(css ? { loader: "css" } : {}),
			minify: true,
			charset: "utf8",      // keep ₵ ⚙ ☢ as themselves, not \u escapes
			legalComments: "none",
			sourcemap: "external",
			sourcefile: name,
			logLevel: "silent",
		});
		const ref = `sourceMappingURL=${encodeURIComponent(name)}.map`;
		const code = css ? `${out.code}/*# ${ref} */\n` : `${out.code}//# ${ref}\n`;
		return { raw: Buffer.from(code, "utf8"), map: Buffer.from(out.map, "utf8") };
	} catch (err) {
		console.error(`[minify] serving ${filePath} unminified: ${String(err.message).split("\n")[0]}`);
		return { raw, map: null };
	}
}

// ── HTML comments stripped on serve ───────────────────────────────────────────
// The game shell is 102 KB, and 20 KB of that is comments written for whoever edits it.
// Only the comments go: whitespace stays, because some elements are white-space: pre and
// the indentation inside them would show. The bodies of <script>, <style>, <textarea>
// and <title> are raw text, where "<!--" isn't a comment, so they're passed over whole.
// Runs after the modulepreload marker is replaced, so the marker is never the one lost.
const HTML_RAW_TEXT = /(<(script|style|textarea|title)\b[^>]*>[\s\S]*?<\/\2\s*>)|<!--[\s\S]*?-->/gi;
function stripHtmlComments(raw) {
	const src = raw.toString("utf8");
	const out = src.replace(HTML_RAW_TEXT, (m, rawText) => rawText ?? "");
	return out.length === src.length ? raw : Buffer.from(out, "utf8");
}

// Quality 5 is for a running server: 11 can take seconds on a large file, which would tie up a
// threadpool thread the fs calls also need. `best` is for the build step, where nobody is waiting:
// quality 11, with a window big enough to see the whole of vehicle-meshes.js (8 MB). Over the client
// that's 8% smaller, and a quarter off the meshes. A file that hardly shrinks at 5 (SIBYL's voice.bin)
// is left there, since 11 spent 15 s on it for nothing.
const HARDLY_SHRINKS = 0.8;
const brotliAt = (raw, quality, more) => brotliAsync(raw, {
	params: {
		[constants.BROTLI_PARAM_QUALITY]: quality,
		[constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
		...more,
	},
});
const WIDE = { [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS };
async function brotliBody(raw, best) {
	const quick = await brotliAt(raw, 5);
	if (!best || quick.length > raw.length * HARDLY_SHRINKS) return quick;
	const small = await brotliAt(raw, 11, WIDE);
	return small.length < quick.length ? small : quick;
}

// A PNG unpacked and brotli'd (png-repack.js), where that's worth the unpacked copy a browser then keeps on
// disk: a quarter off, and 40 KB. That's the face atlases, a portrait and the share picture; null for the rest.
// Quality 10: on the inked atlas 11 is 20 KB smaller for three times the work (9.6 s of one core).
const PICTURE_SAVES = { part: 0.25, bytes: 40 * 1024 };
async function pictureBody(png) {
	if (png.length < PICTURE_SAVES.bytes) return null;
	const { unpackedPngs } = await import("./png-repack.js");
	const ways = unpackedPngs(png);
	if (!ways.length) return null;
	const quick = await Promise.all(ways.map((w) => brotliAt(w, 5, WIDE)));
	const body = await brotliAt(ways[quick[1].length < quick[0].length ? 1 : 0], 10, WIDE);
	return png.length - body.length >= Math.max(PICTURE_SAVES.bytes, png.length * PICTURE_SAVES.part) ? body : null;
}

// The served bytes of one file: { raw, br, etag }. `br` when it compresses, else `raw` for a
// text file, else neither: the file goes out as it is on disk.
export async function buildAsset(filePath, { best = false } = {}) {
	const ext = extname(filePath);
	let raw = await readFile(filePath);

	// Inject the modulepreload hints into the game shell. Done here, inside the
	// cache fill, so the graph is walked once per mtime rather than per request —
	// and so the compressed buffers below are built from the final bytes.
	if (ext === ".html" && raw.includes(MODULEPRELOAD_MARKER)) {
		raw = Buffer.from(
			raw.toString("utf8").replace(MODULEPRELOAD_MARKER, modulePreloadBlock()),
			"utf8",
		);
	}
	if (ext === ".html" && raw.includes(GLASSGRAPH_MARKER)) {
		raw = Buffer.from(raw.toString("utf8").replace(GLASSGRAPH_MARKER, () => glassGraphBlock()), "utf8");
	}

	// Minify JS and CSS as they're served, so the repo keeps its no-build rule while the
	// wire and the browser's parser get a fraction of the bytes. See minifyAsset.
	if (ext === ".js" || ext === ".css") ({ raw } = await minifyAsset(raw, filePath, ext));
	else if (ext === ".html") raw = stripHtmlComments(raw);

	const compress = COMPRESSIBLE.has(ext) && raw.length >= COMPRESS_MIN_BYTES;
	const [br, digest] = await Promise.all([
		compress ? brotliBody(raw, best).catch(() => null)   // fall through to raw
			: best && ext === ".png" ? pictureBody(raw).catch(() => null) : null,
		globalThis.crypto.subtle.digest("SHA-1", raw),
	]);
	// ⚠ FROM THE BYTES SERVED, NOT THE MTIME. Two reasons. The shell's bytes aren't the
	// file's: the modulepreload block is generated from the import graph, so a JS edit
	// changes index.html's body without touching its mtime, and Last-Modified alone kept
	// answering 304 with a preload list for a graph that no longer existed. And a deploy
	// rewrites every mtime, so a date validator turns every unchanged file into a full
	// download; a content hash still answers 304. Weak (W/), because the br and gzip
	// bodies differ byte for byte and share it.
	const etag = `W/"${Buffer.from(digest).toString("base64url")}"`;
	return { raw: br ? null : (COMPRESSIBLE.has(ext) ? raw : null), br, etag };
}

// ── The build made ahead of time ──────────────────────────────────────────────
const keyOf = (filePath) => relative(CLIENT_ROOT, filePath).split(sep).join("/");
export const bodyFile = (key) => join(BUILD_DIR, createHash("sha1").update(key).digest("hex"));

let _manifest;
function manifest() {
	return (_manifest ??= (async () => {
		const commit = process.env.RENDER_GIT_COMMIT;
		if (!commit) return null;
		try {
			const m = JSON.parse(await readFile(join(BUILD_DIR, "manifest.json"), "utf8"));
			return m.commit === commit ? m.files : null;
		} catch { return null; }
	})());
}

// ── What's in the build, for the browser's own cache ──────────────────────────
// client/game/sw.js keeps files on the device and needs to know which of them a deploy changed. This is
// that list: every file it may keep, by address, with the start of the hash its ETag carries. Twelve
// characters of a base64 SHA-1 are 72 bits, plenty to tell two versions of one file apart.
export const TABLE_KEY = "build-files.json";
export const HASH_LEN = 12;
/** One row of it, [address, hash], or null for a file that isn't kept: the dev panel's, and the page itself. */
export function tableRow(key, etag) {
	if (extname(key) === ".html") return null;
	const path = key.startsWith("game/") ? key.slice("game".length) : key.startsWith("shared/") ? `/${key}` : null;
	return path && path !== "/sw.js" ? [path, etag.slice('W/"'.length).slice(0, HASH_LEN)] : null;
}
let _table;
/** The list as brotli'd JSON, { build, files }, or null when this commit has no build. */
export function readBuildTable() {
	return (_table ??= manifest().then((m) => (m ? readFile(bodyFile(TABLE_KEY)) : null)).catch(() => null));
}

/** How many files the running commit's build holds; 0 when there isn't one. */
export async function prebuiltCount() { return Object.keys((await manifest()) ?? {}).length; }

/** The built body of a file, in buildAsset's shape, or null if there isn't one to trust. */
export async function readPrebuilt(filePath, size) {
	const key = keyOf(filePath);
	const files = await manifest();
	const row = files && Object.hasOwn(files, key) ? files[key] : null;
	if (!row || row.size !== size) return null;
	try {
		const body = await readFile(bodyFile(key));
		return { raw: row.br ? null : body, br: row.br ? body : null, etag: row.etag };
	} catch { return null; }
}
