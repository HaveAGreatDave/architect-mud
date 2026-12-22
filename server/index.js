import { createServer } from "http";
import { existsSync } from "fs";
import { readFile, stat } from "fs/promises";
import { brotliCompress, brotliDecompress, gzip, constants } from "zlib";
import { promisify } from "util";
import { monitorEventLoopDelay } from "perf_hooks";
import { join, extname, dirname, relative, isAbsolute } from "path";
import { fileURLToPath } from "url";
import { WebSocketServer } from "ws";
import { randomUUID, createHash } from "crypto";
import { verifyAndUpgrade } from "./engine/passwords.js";
import { normalizeUsername } from "../client/shared/username-check.js";
import { loadAuthSecret, onRevoke, signToken, signRememberToken, consumeRememberToken, revokeRememberTokens, signReconnectToken, consumeReconnectToken } from "./engine/auth-tokens.js";

import {
	initWorld,
	addPlayerToZone,
	removePlayerFromZone,
	setLivePlayer,
	getLivePlayer,
	removeLivePlayer,
	getAllLivePlayers,
	getZone,
	templateOf,
	getMinimapData,
	persistableZone,
	isTransientZone,
	world,
} from "./engine/world.js";
import { enterInstance } from "./engine/instances.js";
import {
	handleCommand,
	describeZone,
	describeVoidTeleport,
	recomputeEquipped,
	builtinCommandNames,
} from "./engine/commands/index.js";
import { getAliasList } from "./engine/commands/aliases.js";

// What a client is allowed to store against an account. An allowlist rather than
// free-form keys: without it this is per-player blob storage anybody with a
// console can write anything into. Adding a key here is the deliberate act of
// deciding the server will carry it.
const CLIENT_CONFIG_KEYS = new Set([
	"triggers", "aliases", "timers", "state_rules", "highlights", "vars", "routes",
]);

// The floor between two pushes of the SAME store, per session. The sync routes
// return long before handleGameCommand's token bucket, so until this they were
// bounded by payload size and nothing else — a console can drive an unbounded
// stream of remote UPSERTs, and the pool connection is held for each one, so it
// is pool pressure as much as write volume.
//
// PER KEY, deliberately, not per session. The migration case pushes every store
// at once on first login (see configsync.js: "never synced → push what is
// local"), and a single session-wide gate would drop all but the first of those
// — and a dropped push does not retry, so those stores would stay unsynced until
// the player happened to edit them again.
//
// 500ms sits under the client's own 800ms debounce, so a legitimate push never
// trips it and only a loop does. Refused SILENTLY, the same contract both routes
// already document: the local copy is intact and still works, only the sync
// declines.
const SYNC_PUSH_MIN_MS = 500;
function syncPushAllowed(session, key) {
	const now = Date.now();
	const seen = (session.syncPushAt ||= new Map());
	if (now - (seen.get(key) || 0) < SYNC_PUSH_MIN_MS) return false;
	seen.set(key, now);
	return true;
}
import { getRegisteredSpecializedActions } from "./engine/specializedActions.js";
import { takePendingSelection } from "./engine/sift.js";
import { startGameLoop } from "./engine/gameLoop.js";
import { zoneAudience } from "./engine/delivery.js";
import { modulePreloadTags, staticModuleGraph } from "./modulegraph.js";
import { handleDevRecord } from "./dev-record.js";
import { handleDevChat } from "./dev-chat.js";
import { loadPlugins, fireHook, getRegisteredCommands, getPluginDevPanels } from "./engine/plugins.js";
import { emit } from "./engine/events.js";
import { getNetXp, maxHpForEndurance, maxStaminaForEndurance, flushSkillIp, flushAllSkillIp } from "./engine/ip.js";
// Side-effect imports: register the Flag store and graph-engine Actions
// (SET_FLAG, CLEAR_FLAG, GRANT_ITEM, TELEPORT, EXECUTE_SCRIPT, …) at boot.
import { advanceDialogue, renderTalkLog, setLogTalk, endLogTalk, noteDialogueFrame, checkDialogueChoice, clearDialogueFrame } from "./engine/dialogue.js";
import "./engine/graph.js";
import { loadRecipes } from "./engine/crafting.js";
import { loadDrugs, clearActiveDrugBuffs } from "./engine/drugs.js";
import { loadItems, getItem } from "./engine/items-cache.js";
import { reloadCrimes } from "./engine/crimes.js";
import { reloadAliases } from "./engine/commands/aliases.js";
import { loadMutations, hydrateMutations, flushMutations, flushAllMutations } from "./engine/mutations.js";
import { loadBanterLibrary } from "./engine/npc-banter.js";
import { loadScriptTriggers } from "./engine/script-triggers.js";
import { checkRateLimit, clientKey, accountLocked, noteFailedLogin } from "./api/rate-limit.js";
import { humanCheckProblem, newAccountAllowed, NEW_ACCOUNT_CAP_MESSAGE } from "./api/bot-guard.js";
import {
	handleApiRequest,
	AUTH_LIMITS,
	setBroadcast,
	consumeSwitchToken,
	setGhostTokenStore,
	claimGuestAccount,
	flushPlayerCountLog,
	publicOnlineRoster,
} from "./api/routes.js";
import { cmdGhostLook, cmdGhostMove, cmdGhostHaunt, cmdGhostPowerDrain, makeGhostBroadcast } from "./engine/commands/ghost.js";
import { activateForcefield, deactivateForcefield, reconcileApartmentDoorLocks, reconcileNpcHomesVsOwnership } from "./engine/apartments.js";
import { wakeFromDream } from "./engine/dreamscape.js";
import { fatigueOf } from "./engine/condition.js";
import { startKeepalive } from "./keepalive.js";
import { logBootPacks } from "./models/boot-pack.js";
import { startUsageLog } from "./usage-log.js";
import { setBroadcast as setMessagingBroadcast } from "./engine/messaging.js";
import { handlePanelData, sendPanelCatalog } from "./engine/panels.js";
import pool, { query, logActivity } from "./models/db.js";
import { loadMisSettings, isMisServerEnabled } from "./engine/mis.js";
import { loadEmailVerificationSetting, isEmailVerificationEnabled } from "./engine/emailVerification.js";
import { loadRegistrationSettings, areRegistrationsOpen, registrationsClosedMessage } from "./engine/registrations.js";
import { handleProblem, handleTaken, insertNewPlayer, localRole } from "./engine/new-player.js";
import { GUEST_ROLE, isGuest, guestHomeZoneId } from "./engine/guest.js";
import { loadPlayerLinks, noteLogin, deviceRivals, cleanDeviceId } from "./engine/same-person.js";
import { verifyGoogleCredential, playerIdForGoogle, linkGoogle, googleUsername } from "./engine/google-auth.js";
import { mailerConfigProblem, mailerSender } from "./mailer.js";

import { initEnvironment, getHUDPayload, getZoneTemperature } from "./engine/environment.js";
import { getPlayerChannels, getChannelHistory } from "./engine/channels.js";
import { getMotd } from "./engine/motd.js";
import { openShopSession, closeShopSession, getNpcForShopper } from "./engine/vendor-session.js";
import { getSoundReach } from "./engine/sounds.js";
import { getFlag, hydratePlayerFlags, evictPlayerFlags } from "./engine/flags.js";
import { hydrateDisplayRung, loggedPanelsSync, seedDisplayRungIfUnset, setDisplayRung, RUNGS as DISPLAY_RUNGS } from "./engine/presentation.js";
import { stampToLog } from "./engine/room-brief.js";
import { hydrateRelations, flushRelations, flushAllRelations } from "./engine/relations.js";
import { flushWear, flushAllWear } from "./engine/durability.js";
import { hydrateIdeologyProfile } from "./engine/ideologies.js";
import { DOMINANT_FLAG, SECOND_FLAG } from "./engine/senses.js";
import { DEFAULT_STANCE } from "./engine/stance.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

const clients = new Map(); // ws -> session
const playerSockets = new Map(); // playerId -> ws
// Ghost sessions watch a zone without standing in it, so they never appear in
// zone.players. Kept as their own small set so the zone broadcast fast path can
// serve them without falling back to scanning every connected client.
const ghostSockets = new Set();
const ghostTokens = new Map(); // token -> { playerId, zoneId, expires }
// Reconnect tokens are signed by auth-tokens.js (signReconnectToken) rather than kept
// here, so they outlive a restart: a deploy no longer logs every player out.

// ⚠ A PASSWORD RESET HAS TO REACH THE LIVE SESSION, NOT JUST THE TOKEN.
// auth-tokens.js can revoke what it issued, and that is the smaller half: whoever
// prompted the reset is most likely signed in RIGHT NOW, on a socket that was
// authenticated once and never asks again. Revoke the API token alone and they
// simply keep playing. (Their reconnect token dies with the same revocation
// cutoff, in consumeReconnectToken.) Registered here rather than reached for from
// routes.js because this file owns the socket map and nothing else should be given it.
onRevoke((playerId) => {
	for (const [ws, session] of clients) {
		if (session.playerId !== playerId) continue;
		try {
			ws.send(JSON.stringify({
				type: "error",
				message: "Your session was ended (password or account role changed). Please log in again.",
			}));
			ws.close();
		} catch { /* socket already gone; the close path cleans up either way */ }
	}
});

setInterval(
	() => {
		const now = Date.now();
		for (const [token, entry] of ghostTokens) {
			if (entry.expires < now) ghostTokens.delete(token);
		}
	},
	15 * 60 * 1000,
);

setGhostTokenStore((token, playerId, zoneId) => {
	ghostTokens.set(token, { playerId, zoneId, expires: Date.now() + 2 * 60 * 1000 });
});


// What the client's sleep bar shows, per socket: 0 awake, 1 asleep, 2 dreaming. Three
// message types move it (dispatch.js `sleep`, `sleep_end`, `sleep_state`), so every
// send of one notes it here, and the per-reply stamp in handleGameCommand goes out
// only when the server's truth differs from what this socket was last told.
const sleepUiShown = new WeakMap();
function sleepUiKey(message) {
	switch (message?.type) {
		case "sleep_state": return message.sleeping ? (message.dreaming ? 2 : 1) : 0;
		case "sleep": return 1;
		case "sleep_end": return 0;
		default: return undefined;
	}
}
function noteSleepUi(ws, message) {
	const k = sleepUiKey(message);
	if (k !== undefined) sleepUiShown.set(ws, k);
}
// The room minimap this socket last received (JSON), so a look that would repeat it
// can leave it off. Pushed looks and moves note it too, or the client could be showing
// a pushed map the server thinks it never sent.
const lastMinimapSent = new WeakMap();

function broadcast(
	zoneId,
	message,
	excludePlayerId = null,
	targetPlayerId = null,
	excludePlayerId2 = null,
	excludeSet = null,
) {
	const payload = JSON.stringify(message);
	if (targetPlayerId) {
		// The flavour rule below applies here too. This path is `sendToPlayer`, which
		// returns before `deliver` ever runs — so without this line a flavour-marked
		// message aimed at one player would quietly bypass the whole filter.
		if (message.flavour && loggedPanelsSync(getLivePlayer(targetPlayerId))) return;
		if (message?.type === "dialogue") noteDialogueFrame(targetPlayerId, message, getLivePlayer(targetPlayerId)?.current_zone);   // what handleDialogue may accept next
		const ws = playerSockets.get(targetPlayerId);
		if (ws?.readyState === 1) {
			noteSleepUi(ws, message);
			if (message.minimap && (message.type === "look" || message.type === "move")) lastMinimapSent.set(ws, JSON.stringify(message.minimap));
			ws.send(payload);
			if (message.type === "kicked") closeAfterKick(ws);
		}
		return;
	}

	// Shared recipient filter — identical predicates whichever way we got here, so
	// the zone fast path below can never diverge from the global scan.
	const deliver = (ws, session) => {
		if (!ws || ws.readyState !== 1) return;
		if (excludePlayerId && session.playerId === excludePlayerId) return;
		if (excludePlayerId2 && session.playerId === excludePlayerId2) return;
		if (excludeSet && excludeSet.has(session.playerId)) return;
		// ── Flavour is dropped at the `log` rung ────────────────────────────────
		// `flavour: true` marks a message that carries no state and prompts no
		// decision: idle NPC business, weather colour, district texture. Read on a
		// screen it is atmosphere; read ALOUD it is a torrent between the player
		// and everything they actually need to hear, and unlike a room description
		// there is no keystroke that gets it back because there was nothing in it.
		//
		// Deliberately NARROW. Sound propagation (engine/sounds.js) is also
		// "ambient" and is NEVER marked — a gunshot two rooms north is the single
		// most useful thing a player navigating by ear is told all day.
		//
		// The check only runs on marked messages, so the ordinary broadcast path
		// pays nothing, and it is sync by contract (the login-hydrated latch).
		if (message.flavour && loggedPanelsSync(getLivePlayer(session.playerId))) return;
		ws.send(payload);
	};

	if (zoneId) {
		// ── Zone fast path ────────────────────────────────────────────────────
		// WHO receives this lives in engine/delivery.js so it can be tested; this
		// keeps only the part that needs sockets. See that file for why delivery
		// walks zone.players rather than scanning every connected client, and why
		// there is deliberately no parallel zoneId->socket index.
		for (const pid of zoneAudience(zoneId, {
			exclude: [excludePlayerId, excludePlayerId2],
			excludeSet,
		})) {
			const ws = playerSockets.get(pid);
			if (ws) deliver(ws, clients.get(ws) || { playerId: pid });
		}
		// Ghosts watch a zone without standing in it, so they are not in
		// zone.players. There are only ever a handful (a dev tool), tracked in
		// their own set so this stays proportional to ghosts, not to players.
		for (const ws of ghostSockets) {
			const session = clients.get(ws);
			if (session?.ghostZoneId === zoneId) deliver(ws, session);
		}
	} else {
		// Global message: everyone except ghosts, who only ever watch one zone.
		for (const [ws, session] of clients) {
			if (session.isGhost) continue;
			deliver(ws, session);
		}
	}
	// Notify studio camera relay (broadcast plugin listens to this)
	if (zoneId && !targetPlayerId) emit('zone.broadcast', { zoneId, msg: message });
}

const MIME = {
	".html": "text/html; charset=utf-8",
	".js": "application/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".png": "image/png",
	".svg": "image/svg+xml",
	// Unlisted extensions fall through to text/plain below. That was fine while
	// everything served was HTML/JS/CSS, but favicon.ico and sitemap.xml are
	// both rejected by some clients when mislabelled — robots.txt only worked
	// by accident, because text/plain is genuinely its correct type.
	".ico": "image/x-icon",
	".txt": "text/plain; charset=utf-8",
	".xml": "application/xml; charset=utf-8",
	// Same trap as the two above, and it was already live: the guide's
	// assets/guide/*.jpg screenshots have been served as text/plain since they
	// landed. Browsers sniff an <img> body and render it anyway, so it only ever
	// looked fine — the wrong type still defeats caching heuristics and breaks a
	// direct link to the file. .webp is the tour's format (assets/thomas/).
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".webp": "image/webp",
	// The two self-hosted neon sign faces (client/shared/fonts/).
	".woff2": "font/woff2",
	// GLASS Lite's baked city chunks (client/game/assets/lite/, scripts/lite/bake.mjs).
	".bin": "application/octet-stream",
	// Recorded music for a zone's flags.music (client/shared/qoa.js decodes it).
	".qoa": "application/octet-stream",
	".opus": "audio/ogg",
};

// ── Static asset cache + compression ──────────────────────────────────────────
//
// Two problems this solves, both on the path that also serves every WebSocket
// message:
//
//  1. Nothing was compressed. A cold load pulls ~5 MB of client JS/CSS/HTML off
//     this server raw. Text compresses 4-6x, and zlib ships with Node, so this
//     costs no dependency and changes no behaviour — only the bytes on the wire.
//  2. Every request did a synchronous readFileSync + statSync. Sync disk I/O
//     blocks the event loop, and that is the SAME loop delivering combat messages
//     and room descriptions to everyone already playing. ~82 assets per cold
//     load meant ~82 micro-stalls for the whole world every time someone
//     refreshed.
//
// So: read + compress once, keep the buffers in memory, key on mtime so an
// edited file is picked up without a restart (node --watch restarts anyway, but
// the devpanel and a bare `npm start` do not). Compression is CPU work we do
// exactly once per file version, not per request.
//
// Only text types are compressed — .png/.ico are already compressed formats and
// running deflate over them burns CPU to make them marginally bigger.
// .bin is GLASS Lite's chunks: quantised vertices, which brotli takes to about an eighth.
const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg", ".txt", ".xml", ".bin"]);
// Below ~1 KB the framing overhead and the CPU round trip cost more than the
// handful of bytes saved.
const COMPRESS_MIN_BYTES = 1024;

// filePath -> { mtimeMs, checkedAt, lastMod, etag, type, raw, br, gzip }
const assetCache = new Map();
// filePath -> the fill in flight, so ten requests for a file nobody has asked for yet
// read and compress it once.
const assetFills = new Map();

// ⚠ AND THE COMPRESSION IS OFF THE LOOP, BECAUSE "ONCE PER FILE VERSION" WAS STILL A STALL.
// brotliCompressSync on windshield.js (12 MB) took 741 ms on the loop that delivers every
// room and every swing, and a deploy makes every file a new version, so the first visitor
// after one froze the world for each big file they pulled. zlib's async forms run on the
// libuv threadpool, the read and the stat are fs/promises, and the ETag's hash is
// WebCrypto's digest, which is async too. Nothing in a fill blocks the loop.
const brotliAsync = promisify(brotliCompress);
const unbrotliAsync = promisify(brotliDecompress);

// ⚠ THE CACHE HOLDS ONE BODY PER FILE, AND HAS A BYTE BUDGET (2026-11-25). It used to keep
// the minified bytes, the brotli, the gzip and the source map of every file ever served,
// forever, plus every image and song. Fetching the whole client once took the process from
// 222 MB to 490 MB RSS, and Render's free instance is killed at 512 MB, so a day of visitors
// hit the limit. Now a compressible file keeps only its brotli body (every browser we serve
// asks for br); a client that doesn't gets it decompressed, and gzipped if it asked for
// that, per request. A file that doesn't compress (png, opus, fonts) keeps only its
// validators and is read from disk when served. Source maps are built when DevTools asks.
// Past the budget the least recently filled entries go and refill on their next request.
const ASSET_CACHE_BUDGET = 48 * 1024 * 1024;
let assetCacheBytes = 0;
function assetCachePut(filePath, entry) {
	const old = assetCache.get(filePath);
	if (old) { assetCacheBytes -= old.bytes; assetCache.delete(filePath); }
	assetCache.set(filePath, entry);
	assetCacheBytes += entry.bytes;
	for (const [k, e] of assetCache) {
		if (assetCacheBytes <= ASSET_CACHE_BUDGET || k === filePath) break;
		assetCache.delete(k);
		assetCacheBytes -= e.bytes;
	}
}
// The bytes for a client, in the best encoding it advertised.
async function assetBody(asset, accepts = "") {
	if (asset.br && /\bbr\b/.test(accepts)) return { body: asset.br, encoding: "br" };
	const raw = await assetRaw(asset);
	if (asset.br && /\bgzip\b/.test(accepts)) return { body: await gzipAsync(raw, { level: 6 }), encoding: "gzip" };
	return { body: raw, encoding: null };
}
async function assetRaw(asset) {
	if (asset.raw) return asset.raw;
	if (asset.br) return unbrotliAsync(asset.br);
	return readFile(asset.filePath);
}
const gzipAsync = promisify(gzip);
// API JSON below this many characters goes out raw: the headers and the CPU cost
// more than the bytes saved.
const API_COMPRESS_MIN = 1024;

// ⚠ AND THE STAT IS RATE-LIMITED, BECAUSE HALF OF PROBLEM 2 ABOVE SURVIVED THE FIX FOR IT. That
// note names the cost as "a synchronous readFileSync + statSync" on the loop that also delivers
// combat messages, and the cache removed the read and kept the stat: getAsset still called
// statSync on every single request, so ~82 assets per cold load were still ~82 sync syscalls on
// the shared loop, and ten people refreshing at once were still 820 of them.
//
// The mtime is what makes an edit visible without a restart, so it cannot simply go — it only
// has to be re-asked occasionally. A second of staleness is not perceptible to somebody editing
// a panel, and it takes a burst of concurrent requests for one file down to a single stat.
//
// ⚠ NO NODE_ENV BRANCH, deliberately — db.js records at length why keying behaviour off it is a
// footgun in this repo, and a cache that behaves differently in the two places is a cache that
// gets debugged twice. One second is short enough to stay honest in dev and long enough to
// matter under load.
const STAT_TTL_MS = 1000;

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
async function minifyAsset(raw, filePath, ext) {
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

async function getAsset(filePath) {
	const hit = assetCache.get(filePath);
	const now = Date.now();
	// Asked recently enough — hand back what we have without touching the disk at all.
	if (hit && now - hit.checkedAt < STAT_TTL_MS) return hit;
	const inFlight = assetFills.get(filePath);
	if (inFlight) return inFlight;
	const fill = fillAsset(filePath, hit, now).finally(() => assetFills.delete(filePath));
	assetFills.set(filePath, fill);
	return fill;
}

async function fillAsset(filePath, hit, now) {
	const { mtimeMs } = await stat(filePath);
	if (hit && hit.mtimeMs === mtimeMs) { hit.checkedAt = now; return hit; }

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

	// Minify JS and CSS as they're served, so the repo keeps its no-build rule while the
	// wire and the browser's parser get a fraction of the bytes. See minifyAsset.
	if (ext === ".js" || ext === ".css") ({ raw } = await minifyAsset(raw, filePath, ext));
	else if (ext === ".html") raw = stripHtmlComments(raw);

	const compress = COMPRESSIBLE.has(ext) && raw.length >= COMPRESS_MIN_BYTES;
	// Quality 5 (not the default 11): 11 is for build-time asset pipelines and can
	// take seconds on a large file, which would tie up a threadpool thread the fs
	// calls also need. 5 lands within a few percent of 11 on JS for a fraction of the
	// time, and it only ever runs once per file version.
	const [br, digest] = await Promise.all([
		compress ? brotliAsync(raw, {
			params: {
				[constants.BROTLI_PARAM_QUALITY]: 5,
				[constants.BROTLI_PARAM_SIZE_HINT]: raw.length,
			},
		}).catch(() => null) : null,   // fall through to raw
		globalThis.crypto.subtle.digest("SHA-1", raw),
	]);
	const entry = {
		mtimeMs,
		checkedAt: now,
		lastMod: new Date(mtimeMs).toUTCString(),
		// ⚠ FROM THE BYTES SERVED, NOT THE MTIME. Two reasons. The shell's bytes aren't the
		// file's: the modulepreload block is generated from the import graph, so a JS edit
		// changes index.html's body without touching its mtime, and Last-Modified alone kept
		// answering 304 with a preload list for a graph that no longer existed. And a deploy
		// rewrites every mtime, so a date validator turns every unchanged file into a full
		// download; a content hash still answers 304. Weak (W/), because the br and gzip
		// bodies differ byte for byte and share it.
		etag: `W/"${Buffer.from(digest).toString("base64url")}"`,
		type: MIME[ext] || "text/plain",
		filePath,
		// One body: the brotli if there is one; else the bytes themselves for a text file
		// (minified, or with the preload hints, or too small to compress); else nothing,
		// and the file is read from disk when served.
		raw: br ? null : (COMPRESSIBLE.has(ext) ? raw : null),
		br,
	};
	entry.bytes = (entry.br?.length ?? 0) + (entry.raw?.length ?? 0) + 256;
	assetCachePut(filePath, entry);
	return entry;
}

// Fill the cache for what every visitor fetches before they can type (the shell, the
// stylesheet, the classic scripts and the static module graph), in the background once
// the port is open, so the first visitor after a deploy doesn't wait on a compress.
// Lazy modules still fill on their first request.
async function warmBootAssets() {
	const gameRoot = join(__dirname, "../client/game");
	const sharedRoot = join(__dirname, "../client/shared");
	const toFile = (p) => p.startsWith("/shared/") ? join(sharedRoot, p.slice("/shared/".length)) : join(gameRoot, p);
	const paths = ["index.html"];
	try {
		const html = await readFile(join(gameRoot, "index.html"), "utf8");
		for (const m of html.matchAll(/\s(?:src|href)="([^"]+\.(?:js|css))"/g)) {
			if (!/^(?:https?:)?\/\//.test(m[1])) paths.push(m[1].startsWith("/shared/") ? m[1] : m[1].replace(/^\//, ""));
		}
		paths.push(...staticModuleGraph(join(gameRoot, "js/main.js"), gameRoot));
	} catch (err) {
		console.error(`[assets] boot warm-up skipped: ${err.message}`);
		return;
	}
	const files = [...new Set(paths.map(toFile))].filter((f) => existsSync(f));
	const t0 = Date.now();
	// A few at a time: the threadpool is four threads, and the fs calls share it.
	for (let i = 0; i < files.length; i += 4) {
		await Promise.all(files.slice(i, i + 4).map((f) => getAsset(f).catch(() => null)));
	}
	console.log(`  ⇢ ${files.length} boot asset(s) read and compressed in ${Date.now() - t0} ms`);
	await warmLazyAssets(gameRoot, toFile, new Set(files));
}

// Then, one file at a time so a visitor's request never queues behind a batch, the big lazy
// graphs: the renderer the login city asks for as the terminal opens, and the 3-D vehicle stack.
// Left to fill on first request, windshield.js (4.4 MB) and vehicle-meshes.js (7 MB) made the
// first visitor after a deploy wait on esbuild and brotli; vehicle-meshes took 58 s on prod
// (2026-12-05). The cache keeps only the brotli, so this is a few MB of the 48 MB budget.
const LAZY_WARM_ENTRIES = [
	"js/panels/windshield.js", "js/panels/gl/install.js", "js/panels/gl/lite.js", "js/panels/gl/programs.js",
	"js/panels/freelook-view.js", "js/panels/aircraft3d.js",
];
async function warmLazyAssets(gameRoot, toFile, done) {
	const paths = [];
	for (const entry of LAZY_WARM_ENTRIES) {
		try { paths.push(...staticModuleGraph(join(gameRoot, entry), gameRoot)); } catch { /* a missing entry just isn't warmed */ }
	}
	const files = [...new Set(paths.map(toFile))].filter((f) => !done.has(f) && existsSync(f));
	const t0 = Date.now();
	for (const f of files) await getAsset(f).catch(() => null);
	console.log(`  ⇢ ${files.length} lazy asset(s) warmed in ${Date.now() - t0} ms`);
}

// Headers on every static file. nosniff stops a browser running a file as a
// type it guessed; the referrer policy keeps full URLs off other sites. The CSP
// is REPORT-ONLY: the page still has inline scripts, an inline onclick
// ([spoiler]) and the analytics script, so enforcing it would break the client.
// It logs what it would block in the browser console, which is the list to
// clear before it can be enforced. Framing is enforced on its own, separately:
// the game isn't embedded anywhere, so only our own pages (the dev panel) may
// frame it, which stops another site laying it under a fake page to steal
// clicks. X-Frame-Options covers browsers too old for frame-ancestors. To embed
// the game on another site, add that site's origin to both.
const STATIC_SECURITY_HEADERS = {
	"X-Content-Type-Options": "nosniff",
	"Referrer-Policy": "strict-origin-when-cross-origin",
	"Content-Security-Policy": "frame-ancestors 'self'",
	"X-Frame-Options": "SAMEORIGIN",
};
const HTML_CSP_REPORT_ONLY = [
	"default-src 'self'",
	"script-src 'self' https://cloud.umami.is https://accounts.google.com/gsi/client https://challenges.cloudflare.com",
	"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style",
	"font-src 'self' data: https://fonts.gstatic.com",
	"img-src 'self' data: blob:",
	"media-src 'self' data: blob:",
	"connect-src 'self' blob: ws: wss: https://cloud.umami.is https://api-gateway.umami.dev https://accounts.google.com/gsi/ https://challenges.cloudflare.com",
	"worker-src 'self' blob:",
	"frame-src https://discord.com https://accounts.google.com/gsi/ https://challenges.cloudflare.com",
	"object-src 'none'",
	"base-uri 'self'",
].join("; ");

const API_BODY_MAX = 5 * 1024 * 1024;   // bytes; dev-panel saves are the big ones
const WS_MAX_PAYLOAD = 1024 * 1024;     // bytes; commands are tiny, macro syncs are not

const httpServer = createServer(async (req, res) => {
	const url = req.url || "/";
	const cors = {
		"Access-Control-Allow-Origin": "*",
		"Access-Control-Allow-Headers": "Content-Type,Authorization",
		"Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
	};

	if (req.method === "OPTIONS") {
		res.writeHead(204, cors);
		res.end();
		return;
	}

	// Health check endpoint — used by keepalive and Render
	if (url === "/health") {
		res.writeHead(200, { "Content-Type": "application/json", ...cors });
		res.end(
			JSON.stringify({
				status: "ok",
				players: clients.size,
				uptime: process.uptime(),
				// the deploy's commit, which the build cache keys on (client/game/sw.js); null on a local server,
				// which turns that cache off
				build: process.env.RENDER_GIT_COMMIT || null,
			}),
		);
		return;
	}

	if (await handleDevRecord(req, res)) return;
	if (await handleDevChat(req, res)) return;

	if (url.startsWith("/api/")) {
		let body = {};
		if (req.method !== "GET") {
			// Capped: this runs before any auth check, so an uncapped read lets
			// anyone make the server buffer as much as they care to send.
			const chunks = [];
			let size = 0;
			for await (const chunk of req) {
				size += chunk.length;
				if (size > API_BODY_MAX) {
					res.writeHead(413, { ...cors, "Content-Type": "application/json" });
					res.end(JSON.stringify({ error: "Request body too large." }));
					req.destroy();
					return;
				}
				chunks.push(chunk);
			}
			if (size) {
				try {
					body = JSON.parse(Buffer.concat(chunks).toString());
				} catch {
					res.writeHead(400, { ...cors, "Content-Type": "application/json" });
					res.end(JSON.stringify({ error: "Malformed JSON body." }));
					return;
				}
			}
		}
		let result;
		try {
			// x-remote-addr is stamped AFTER the real headers are spread, so a
			// caller cannot supply their own — it's what the rate limiter falls
			// back to when there's no proxy in front of us setting X-Forwarded-For.
			result = await handleApiRequest(url, req.method, body, {
				...req.headers,
				"x-remote-addr": req.socket?.remoteAddress || "",
			});
		} catch (err) {
			console.error("API error:", url, err);
			// On prod the detail goes to the log, not the caller: an exception message can
			// carry a query, a column name or a file path. Locally the dev panel still shows
			// it. A route that wants to tell the caller something returns its own error.
			result = {
				status: 500,
				body: { error: process.env.NODE_ENV === "production" ? "Internal server error" : (err.message || "Internal server error") },
			};
		}
		// 304 Not Modified carries no body (the client reuses its cached copy).
		const json = result.status === 304 ? undefined : JSON.stringify(result.body);
		// Compressed past API_COMPRESS_MIN, the way static files are, and off the loop
		// the same way (zlib runs on the libuv threadpool). The audio samples are
		// base64 in JSON and the dev panel's lists are whole tables; both went out raw.
		let encoded = null, encoding = null;
		if (json && json.length >= API_COMPRESS_MIN) {
			const accepts = String(req.headers["accept-encoding"] || "");
			if (/\bbr\b/.test(accepts)) {
				encoded = await brotliAsync(json, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).catch(() => null);
				if (encoded) encoding = "br";
			}
			if (!encoded && /\bgzip\b/.test(accepts)) {
				encoded = await gzipAsync(json, { level: 6 }).catch(() => null);
				if (encoded) encoding = "gzip";
			}
		}
		res.writeHead(result.status, {
			"Content-Type": "application/json",
			...cors,
			...(result.headers || {}),
			...(json && json.length >= API_COMPRESS_MIN ? { Vary: "Accept-Encoding" } : {}),
			...(encoding ? { "Content-Encoding": encoding } : {}),
		});
		res.end(encoded || json);
		return;
	}

	// Worldbuilding is a local-only activity: content ships to prod through the
	// CODEX git pipeline, and CONTENT_READONLY default-denies every content write
	// on the server. So on prod the full builder panel is nothing but a wall of
	// 403 traps — send the bare /dev navigation to the ops-only /admin view
	// instead. Bare path ONLY: redirecting the whole /dev prefix would 302 every
	// /dev/js/*.js asset and break the panel that /admin itself is built from.
	if (process.env.CONTENT_READONLY && (url === "/dev" || url === "/dev/")) {
		res.writeHead(302, { Location: "/admin" });
		res.end();
		return;
	}

	// ── Plugin-declared dev-panel tabs ──────────────────────────────────────
	// The registry the shell reads at boot to learn which plugins bring a panel.
	// Served here rather than through the /api routes because the dev panel loads
	// it before it has authenticated anything — it is a list of tab names, and the
	// panels themselves are gated exactly as every other panel already is.
	if (url === "/dev/plugin-panels.json") {
		res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache" });
		res.end(JSON.stringify({ panels: getPluginDevPanels() }));
		return;
	}
	// A plugin's own panel script, served out of its folder so the file lives with
	// the plugin that owns it. ⚠ Both segments are matched against a strict pattern
	// and the resolved path is re-checked against the plugins root: a plugin folder
	// is not user input, but a manifest is a file on disk and this is the one place
	// its contents become a path.
	if (url.startsWith("/dev/plugin/")) {
		const parts = url.slice("/dev/plugin/".length).split("/");
		const okName = parts.length === 2 && /^[\w-]+$/.test(parts[0]) && /^[\w.-]+\.js$/.test(parts[1]);
		const declared = okName && getPluginDevPanels().some(
			(p) => p.plugin === parts[0] && p.scripts.includes(parts[1]));
		if (!declared) { res.writeHead(404); res.end("Not found"); return; }
		const pluginsRoot = join(__dirname, "../plugins");
		const scriptPath = join(pluginsRoot, parts[0], parts[1]);
		if (!scriptPath.startsWith(pluginsRoot) || !existsSync(scriptPath)) {
			res.writeHead(404); res.end("Not found"); return;
		}
		res.writeHead(200, { "Content-Type": "application/javascript; charset=utf-8" });
		res.end(await assetRaw(await getAsset(scriptPath)));   // cached, like every other static file
		return;
	}

	// The path a static file is looked up by: the query string and fragment go (a
	// cache-bust like /js/main.js?v=2 must still find main.js), and it is percent-
	// decoded, so /a%20b.js finds "a b.js". A path that won't decode, or carries a
	// NUL, is refused. Containment is still checked on the result, below.
	let staticPath = url.split(/[?#]/)[0];
	try { staticPath = decodeURIComponent(staticPath); } catch { res.writeHead(400); res.end("Bad request"); return; }
	if (staticPath.includes("\0")) { res.writeHead(400); res.end("Bad request"); return; }
	let filePath;
	let fileRoot;
	if (staticPath === "/admin" || staticPath === "/admin/") {
		// Same app, same file — the client reads location.pathname and prunes
		// itself to the ops panels. One HTML file means the two views can't drift.
		fileRoot = join(__dirname, "../client/devpanel");
		filePath = join(fileRoot, "index.html");
	} else if (staticPath === "/dev" || staticPath.startsWith("/dev/")) {
		fileRoot = join(__dirname, "../client/devpanel");
		filePath = join(
			fileRoot,
			staticPath === "/dev" || staticPath === "/dev/"
				? "index.html"
				: staticPath.slice("/dev".length),
		);
	} else if (staticPath.startsWith("/shared/")) {
		fileRoot = join(__dirname, "../client/shared");
		filePath = join(
			fileRoot,
			staticPath.slice("/shared/".length),
		);
	} else {
		fileRoot = join(__dirname, "../client/game");
		filePath = join(
			fileRoot,
			staticPath === "/" ? "index.html" : staticPath,
		);
	}
	// ⚠ The path is client-controlled, so "/../../.env" joins to the repo root. Every static
	// path must stay under the folder its branch serves.
	const rel = relative(fileRoot, filePath);
	if (rel.startsWith("..") || isAbsolute(rel)) {
		res.writeHead(404); res.end("Not found"); return;
	}
	// A source map for a minified script or sheet is built when asked (minifyAsset); only
	// DevTools asks, so it isn't kept.
	if (/\.(js|css)\.map$/.test(filePath) && !existsSync(filePath) && existsSync(filePath.slice(0, -4))) {
		const src = filePath.slice(0, -4);
		const asset = await readFile(src).then((b) => minifyAsset(b, src, extname(src))).catch(() => null);
		if (asset?.map) {
			res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-cache", ...STATIC_SECURITY_HEADERS });
			res.end(asset.map);
			return;
		}
	}
	if (!existsSync(filePath)) {
		// Only fall back to the SPA shell for extension-less paths (real navigation
		// requests). A missing .js/.css file is a module-wiring bug — return a real
		// 404 so the browser console shows a useful error instead of an HTML parse
		// failure that silently breaks the module graph.
		if (extname(staticPath)) {
			res.writeHead(404);
			res.end("Not found");
			return;
		}
		filePath = join(__dirname, "../client/game/index.html");
	}
	try {
		// No build step means asset URLs never change, so browsers would serve
		// stale JS/HTML after a deploy until a manual hard-refresh. The HTML stays
		// on no-cache (revalidate every load; the ETag lets an unchanged shell
		// answer with a 304). The ~110 JS/CSS assets get a short max-age instead:
		// revalidating each one cost a round trip per file on every load, which
		// dominated load time.
		//
		// stale-while-revalidate covers the load after that minute: the cached copy
		// runs at once and the revalidation (a 304 off the ETag, usually) happens
		// behind it. ⚠ IT IS SHORT ON PURPOSE. Within the window a reload after a
		// deploy runs the OLD modules once; that's a consistent old set, since they
		// were all cached together, but a module the page had never fetched comes
		// down new, and new beside old is where a renamed export breaks the boot.
		// Ten minutes bounds that to somebody who reloaded right before the deploy.
		const ext = extname(filePath);
		const asset = await getAsset(filePath);
		// ⚠ ON A DEV SERVER EVERY FILE REVALIDATES (no-cache, a 304 off the ETag when it hasn't changed). With the
		// max-age a reload ran an edit's old modules for up to ten minutes, and a worker's module graph (the view out
		// of a room's window, room-outlook.js) wasn't always refetched even by a hard reload.
		const cacheControl = ext === ".html" || process.env.NODE_ENV !== "production" ? "no-cache" : "public, max-age=60, stale-while-revalidate=600";
		// Dev only: lets the page run the browser's JS Self-Profiling API
		// (`new Profiler(...)`), the one way to get a function-level frame profile
		// without DevTools open. The policy has to arrive on the document itself,
		// and on the 304 as well, or a cached reload silently loses it.
		const devPolicy = ext === ".html" && process.env.NODE_ENV !== "production" ? { "Document-Policy": "js-profiling" } : {};
		// If-None-Match wins when a client sends both (RFC 9110 §13.2.2). The date is
		// only for a cache that holds no ETag, and never for the shell, whose bytes
		// change with the import graph while its mtime doesn't (see the ⚠ on etag).
		const inm = req.headers["if-none-match"];
		const fresh = inm
			? inm.split(",").some((t) => { t = t.trim(); return t === "*" || t.replace(/^W\//, "") === asset.etag.replace(/^W\//, ""); })
			: ext !== ".html" && req.headers["if-modified-since"] === asset.lastMod;
		if (fresh) {
			res.writeHead(304, { "ETag": asset.etag, "Cache-Control": cacheControl, "Last-Modified": asset.lastMod, ...devPolicy });
			res.end();
			return;
		}
		// Pick the best encoding the client actually advertised. Vary tells any
		// cache between us and the player that the body depends on this header —
		// without it, a shared proxy could hand a brotli body to a client that
		// never asked for one.
		const accepts = String(req.headers["accept-encoding"] || "");
		const { body, encoding } = await assetBody(asset, accepts);

		res.writeHead(200, {
			"Content-Type": asset.type,
			"Cache-Control": cacheControl,
			"Last-Modified": asset.lastMod,
			"ETag": asset.etag,
			"Content-Length": body.length,
			// Vary goes on anything we *could* have compressed, not just what we
			// did — otherwise a shared cache that stored the raw copy would keep
			// serving it, and a proxy that stored a compressed copy could hand it
			// to a client that never advertised support.
			...(COMPRESSIBLE.has(ext) ? { "Vary": "Accept-Encoding" } : {}),
			...(encoding ? { "Content-Encoding": encoding } : {}),
			...STATIC_SECURITY_HEADERS,
			...(ext === ".html" ? { "Content-Security-Policy-Report-Only": HTML_CSP_REPORT_ONLY } : {}),
			...devPolicy,
		});
		res.end(body);
	} catch {
		res.writeHead(404);
		res.end("Not found");
	}
});

// Compress the socket. Measured on a real room payload: a `look` is ~34 KB, of
// which ~33 KB is the minimap node array — highly repetitive JSON that gzips
// 17.9x and brotlis 24x. Static assets were already compressed; the socket that
// carries every room description and every step was still going out raw.
//
// Configured rather than `perMessageDeflate: true`, because ws's own docs warn
// that the defaults fragment memory badly under load:
//   threshold        — frames under this skip deflate entirely. Most traffic is
//                      small status/vitals ticks where framing overhead would
//                      cost more than it saves; the big room payloads clear it.
//   memLevel 7       — below zlib's default 8; materially less memory per
//                      connection for a few percent of ratio.
//   concurrencyLimit — caps simultaneous zlib jobs so a burst of moves can't
//                      pile compression work onto the event loop the game runs on.
//   clientNoContextTakeover — do not hold a per-connection compression context
//                      open for inbound frames; clients send tiny commands, so
//                      the context buys nothing and costs memory per player.
const wss = new WebSocketServer({
	server: httpServer,
	// Frames are JSON.parsed before auth, and the ws default is 100 MB.
	maxPayload: WS_MAX_PAYLOAD,
	perMessageDeflate: {
		threshold: 1024,
		concurrencyLimit: 10,
		clientNoContextTakeover: true,
		serverNoContextTakeover: false,   // keep server-side context: consecutive
		                                  // minimaps share ~90% of their bytes
		zlibDeflateOptions: { level: 6, memLevel: 7 },
	},
});

// Message types that count as deliberate player input for idle tracking —
// things a player typed or clicked, not the client keeping itself alive.
const IDLE_ACTIVITY_TYPES = new Set([
	"command", "dialogue", "buy_npc", "buy_many_npc", "sell_npc", "sell_all_npc", "shop_close", "mis_toggle",
	// Somebody playing the piano is the least idle player in the building.
	"instrument_note",
]);

// Sockets per address, and a deadline to authenticate. Each socket keeps its own
// deflate context, and a socket that answers pings is kept forever by the heartbeat,
// so a script holding hundreds of idle, never-authenticated sockets open could run
// the 512 MB instance out of memory. The cap is generous because a household or a
// school shares one address, and it only really bites once TRUSTED_PROXY_HOPS keys on
// an address a client can't forge (see rate-limit.js clientKey). The deadline is long
// enough for somebody reading the login screen; the client simply reconnects.
const SOCKETS_PER_ADDR = 24;
const AUTH_DEADLINE_MS = 5 * 60 * 1000;
const socketsByAddr = new Map();   // addrKey -> open sockets

wss.on("connection", (ws, req) => {
	// Same key shape the HTTP limiter uses, so a WS login and an HTTP login from one
	// address draw on one allowance.
	const addrKey = clientKey({ ...req.headers, "x-remote-addr": req.socket.remoteAddress });
	const open = (socketsByAddr.get(addrKey) || 0) + 1;
	if (open > SOCKETS_PER_ADDR) {
		try { ws.close(1013, "Too many connections from this address"); } catch { /* already gone */ }
		return;
	}
	socketsByAddr.set(addrKey, open);
	const authDeadline = setTimeout(() => {
		const s = clients.get(ws);
		if (s && !s.playerId && !s.isGhost) {
			try { ws.close(4001, "Authentication timed out"); } catch { /* already gone */ }
		}
	}, AUTH_DEADLINE_MS);
	ws.on("close", () => {
		clearTimeout(authDeadline);
		const left = (socketsByAddr.get(addrKey) || 1) - 1;
		if (left <= 0) socketsByAddr.delete(addrKey);
		else socketsByAddr.set(addrKey, left);
	});
	clients.set(ws, {
		playerId: null,
		handle: null,
		role: null,
		isGhost: false,
		addrKey,
	});

	// WebSocket keepalive ping/pong
	ws.isAlive = true;
	// ⚠ Without a listener, a socket error (an oversized or malformed frame, a
	// reset) is an uncaught exception, and that now restarts the server. ws
	// closes the socket itself; this only has to exist.
	ws.on("error", (err) => {
		console.warn("⚠ WebSocket error:", err.code || err.message);
	});
	ws.on("pong", () => {
		ws.isAlive = true;
	});

	ws.on("message", async (data) => {
		// Any message — a real command, the client's own app-level ping, etc. —
		// proves the connection is alive. Don't rely solely on the raw WS
		// protocol ping/pong (below); some proxies mishandle control frames,
		// which would otherwise terminate a connection that's clearly still active.
		ws.isAlive = true;
		let msg;
		try {
			msg = JSON.parse(data.toString());
		} catch {
			return;
		}
		// `null`, a number or an array parses fine and then throws on `msg.type` below,
		// before any handler, as an unhandled rejection.
		if (!msg || typeof msg !== "object" || Array.isArray(msg)) return;
		const session = clients.get(ws);
		// Idle-logoff activity stamp: deliberate player actions refresh the live
		// player's _lastInputAt (runtime-only; swept by the idle-logoff plugin).
		// Deliberately excludes auth, app-level pings, and the client's own
		// automation commands (sendCmdSilent tags them silent:true) — an
		// unattended client must still read as idle.
		if (session?.playerId && IDLE_ACTIVITY_TYPES.has(msg.type) && !msg.silent) {
			const live = getLivePlayer(session.playerId);
			if (live) live._lastInputAt = Date.now();
		}
		// Everything but commands and keepalives shares a flood bucket. Commands
		// have their own (commandAllowed, with a player-facing notice) and
		// instrument notes are rate-limited by their plugin.
		if (!UNTHROTTLED_TYPES.has(msg.type) && !messageAllowed(session)) return;
		// The browser's device id (same-person.js), sent before any auth. Taken once,
		// and never after sign-in, so a session can't change device to slip a link.
		if (msg.type === "device") {
			if (!session.playerId && !session.device) session.device = cleanDeviceId(msg.id);
			return;
		}
		if (msg.type === "auth") return handleAuth(ws, session, msg);
		if (msg.type === "auth_token") return handleAuthToken(ws, session, msg);
		if (msg.type === "auth_remember") return handleAuthRemember(ws, session, msg);
		if (msg.type === "auth_guest") return handleAuthGuest(ws, session, msg);
		if (msg.type === "auth_google") return handleAuthGoogle(ws, session, msg);
		if (msg.type === "claim_account") return handleClaimAccount(ws, session, msg);
		// Signing out: the client sends this just before it closes, and every saved
		// login of this player stops working (a copied token included).
		if (msg.type === "auth_forget") { if (session.playerId) revokeRememberTokens(session.playerId).catch(() => {}); return; }
		if (msg.type === "auth_reconnect")
			return handleReconnect(ws, session, msg);
		// ⚠ One at a time per connection. These read state and then write it (move a
		// stack, pour a drink, pay out), and two copies of one command sent in the
		// same packet used to interleave: both read before either wrote, and items
		// were paid out twice. Queued, the second sees what the first did.
		if (msg.type === "command") return inOrder(session, ws, () => handleGameCommand(ws, session, msg));
		if (msg.type === "dialogue") return inOrder(session, ws, () => handleDialogue(ws, session, msg));
		if (msg.type === "shop_close") { if (session.playerId) closeShopSession(session.playerId); return; }
		if (msg.type === "buy_npc") return inOrder(session, ws, () => handleBuyFromNpc(ws, session, msg));
		if (msg.type === "buy_many_npc") return inOrder(session, ws, () => handleBuyManyFromNpc(ws, session, msg));
		if (msg.type === "sell_npc") return inOrder(session, ws, () => handleSellToNpc(ws, session, msg));
		if (msg.type === "sell_all_npc") return inOrder(session, ws, () => handleSellAllToNpc(ws, session, msg));
		if (msg.type === "auth_ghost") return handleGhostAuth(ws, session, msg);
		if (msg.type === "ghost_command") return handleGhostCommand(ws, session, msg);
		if (msg.type === "ghost_jump") return handleGhostJump(ws, session, msg);
		if (msg.type === "ghost_refresh") return handleGhostRefresh(ws, session);
		if (msg.type === "ping") {
			ws.send(JSON.stringify({ type: "pong" }));
			return;
		}
		if (msg.type === "mis_toggle") return handleMisToggle(ws, session, msg);
		if (msg.type === "panel_data") return handlePanelData(session, msg);
		// A note struck on an instrument (plugins/instrument). Deliberately NOT a
		// command: a player noodling produces 8-12 inputs a second, and each one
		// through handleCommand would run the blackout/posture/SIFT gates and print
		// a line into the log. This route does nothing but emit — the plugin owns
		// every validation, including the rate limit, and rejects silently.
		if (msg.type === "instrument_note") {
			if (session.playerId)
				emit("instrument.note", { playerId: session.playerId, note: msg.note, velocity: msg.velocity, off: msg.off === true });
			return;
		}
		// Proximity voice (plugins/voice): an offer or answer for one other player.
		// The route only emits; the plugin relays it if the two are paired.
		if (msg.type === "voice_signal") {
			if (session.playerId)
				emit("voice.signal", { playerId: session.playerId, to: msg.to, data: msg.data });
			return;
		}
		// A report from the header's feedback button (plugins/feedback). Same shape
		// as instrument_note: the route only emits, and the plugin validates,
		// rate-limits and answers with feedback_ok or feedback_err.
		if (msg.type === "feedback") {
			if (session.playerId)
				emit("feedback.submit", { playerId: session.playerId, category: msg.category, text: msg.text, client: msg.client });
			return;
		}
		// The Room Stage: where a player settled in the room they're walking round (plugins/roomstage).
		if (msg.type === "room_pos") {
			if (session.playerId) emit("room.pos", { playerId: session.playerId, at: msg.at, yaw: msg.yaw, seat: msg.seat });
			return;
		}
		// What they're doing with their hands, as their first-person ritual goes (plugins/roomstage acts.js).
		if (msg.type === "room_act") {
			if (session.playerId) emit("room.act", { playerId: session.playerId, act: typeof msg.act === "string" ? msg.act : null, hold: typeof msg.hold === "string" ? msg.hold : null });
			return;
		}
		// Where a walker in GLASS is between tiles, and whether this client's minimap is the aerial one
		// (plugins/aerialmap). Same shape as room_pos: the route only emits, and the plugin validates.
		if (msg.type === "foot_pos") {
			if (session.playerId) emit("foot.pos", { playerId: session.playerId, x: msg.x, y: msg.y, hdg: msg.hdg });
			return;
		}
		if (msg.type === "map_watch") {
			if (session.playerId) emit("map.watch", { playerId: session.playerId, on: msg.on === true });
			return;
		}
		if (msg.type === "panel_watch" || msg.type === "panel_unwatch") {
			if (session.playerId)
				emit("panel.watch", { playerId: session.playerId, feeds: msg.type === "panel_watch" ? (msg.feeds || []) : [] });
			return;
		}
		// The client's tab-completion vocabulary. Asked for ONCE per session, after
		// auth, and cached in the browser for the rest of it — this is a description
		// of the build, not of the player, so nothing here changes while they play.
		//
		// Assembled from the live registries rather than a list, for the same reason
		// dictation scrapes its nouns off the room pane instead of shipping one: a
		// second copy of the verb table is a second copy that goes stale, and the
		// symptom (Tab silently not completing a verb that works fine when typed) is
		// invisible to every test we have. Plugin verbs beat builtins at dispatch, so
		// a verb appearing twice here is correct and the Set collapses it.
		if (msg.type === "verbs") {
			if (!session.playerId) return;
			const verbs = new Set([
				...builtinCommandNames(),
				...getRegisteredCommands(),
				...Object.keys(getRegisteredSpecializedActions()),
				...getAliasList().map((a) => a.alias),
			]);
			ws.send(JSON.stringify({ type: "verbs", verbs: [...verbs].sort() }));
			return;
		}
		// ── Smartbar macros, following the account ────────────────────────────
		//
		// Pull at login, push on every edit. The server is a STORE here and not an
		// authority: it never parses a macro, never runs one, and nothing on this
		// side cares what the strings say — a macro is only ever the same commands
		// the player could type, fired by their own client.
		//
		// Conflict resolution is last-writer-wins on the WHOLE list, arbitrated by
		// the client against the two `updatedAt` stamps (see smartbar-macros.js).
		// The alternative — server always wins — silently destroys work done on a
		// machine that happened to be offline, which is a worse failure than the
		// one this feature exists to fix.
		if (msg.type === "macros_pull") {
			if (!session.playerId) return;
			const r = await query(
				`SELECT macros, updated_at FROM player_macros WHERE player_id = $1`,
				[session.playerId],
			);
			ws.send(JSON.stringify({
				type: "macros",
				macros: r.rows[0]?.macros || [],
				updatedAt: Number(r.rows[0]?.updated_at) || 0,
			}));
			return;
		}
		if (msg.type === "macros_push") {
			if (!session.playerId) return;
			// Bounded so a bug in the client (or somebody with a console) can't turn
			// this into free per-player blob storage. Rejected silently rather than
			// with an error the player can do nothing about — their local copy is
			// intact and still works; only the sync is refused.
			if (!syncPushAllowed(session, "macros")) return;
			const list = Array.isArray(msg.macros) ? msg.macros : null;
			if (!list || list.length > 100) return;
			if (JSON.stringify(list).length > 64000) return;
			const stamp = Math.floor(Date.now() / 1000);
			await query(
				`INSERT INTO player_macros (player_id, macros, updated_at)
				 VALUES ($1, $2::jsonb, $3)
				 ON CONFLICT (player_id) DO UPDATE SET macros = $2::jsonb, updated_at = $3`,
				[session.playerId, JSON.stringify(list), stamp],
			);
			ws.send(JSON.stringify({ type: "macros_saved", updatedAt: stamp }));
			return;
		}
		// The rest of the client's setup — same contract as macros above, one row
		// per config key. The server stays a STORE: it never parses a trigger
		// pattern, never evaluates a condition, and nothing here knows what any of
		// these keys mean.
		if (msg.type === "config_pull") {
			if (!session.playerId) return;
			const r = await query(
				`SELECT config_key, payload, updated_at FROM player_client_config WHERE player_id = $1`,
				[session.playerId],
			);
			const config = {};
			for (const row of r.rows) {
				config[row.config_key] = { payload: row.payload, updatedAt: Number(row.updated_at) || 0 };
			}
			ws.send(JSON.stringify({ type: "config", config }));
			return;
		}
		if (msg.type === "config_push") {
			if (!session.playerId) return;
			const key = String(msg.key || "").slice(0, 40);
			// An allowlist, not free-form. Without it this is per-player blob storage
			// that anybody with a console can write anything into, under any name.
			if (!CLIENT_CONFIG_KEYS.has(key)) return;
			if (!syncPushAllowed(session, `cfg:${key}`)) return;
			if (msg.payload === undefined || msg.payload === null) return;
			// Same bound as macros, and refused silently for the same reason: the
			// player's local copy is intact and still works, only the sync declines.
			const encoded = JSON.stringify(msg.payload);
			if (encoded.length > 64000) return;
			const stamp = Math.floor(Date.now() / 1000);
			await query(
				`INSERT INTO player_client_config (player_id, config_key, payload, updated_at)
				 VALUES ($1, $2, $3::jsonb, $4)
				 ON CONFLICT (player_id, config_key) DO UPDATE SET payload = $3::jsonb, updated_at = $4`,
				[session.playerId, key, encoded, stamp],
			);
			ws.send(JSON.stringify({ type: "config_saved", key, updatedAt: stamp }));
			return;
		}
		if (msg.type === "panel_catalog") {
			if (session.playerId) {
				sendPanelCatalog(session);                                  // skills list (engine)
				emit("panel.catalog", { playerId: session.playerId });      // cameras (surveillance plugin)
			}
			return;
		}
		if (msg.type === "tv_watch" || msg.type === "tv_unwatch") {
			if (!session.playerId) return;
			if (msg.type === "tv_watch" && msg.channelId)
				emit("tv.watch", { playerId: session.playerId, channelId: msg.channelId });
			else
				emit("tv.unwatch", { playerId: session.playerId });
			return;
		}
		// The Tablet TV app's portable tuner — same shape as tv_watch, but its own
		// registry server-side (it receives with no broadcast device in the zone).
		if (msg.type === "tablet_tv_watch" || msg.type === "tablet_tv_unwatch") {
			if (!session.playerId) return;
			if (msg.type === "tablet_tv_watch" && msg.channelId)
				emit("tablet_tv.watch", { playerId: session.playerId, channelId: msg.channelId });
			else
				emit("tablet_tv.unwatch", { playerId: session.playerId });
			return;
		}
		if (msg.type === "tv_poweroff") {
			if (!session.playerId) return;
			emit("tv.poweroff", { playerId: session.playerId });
			return;
		}
		if (msg.type === "tv_schedule") {
			if (!session.playerId) return;
			emit("tv.schedule", { playerId: session.playerId, channelId: msg.channelId });
			return;
		}
		if (msg.type === "tv_standings") {
			if (!session.playerId) return;
			emit("tv.standings", { playerId: session.playerId });
			return;
		}
		if (msg.type === "tv_clubs") {
			if (!session.playerId) return;
			emit("tv.clubs", { playerId: session.playerId, sport: typeof msg.sport === "string" ? msg.sport.slice(0, 24) : "" });
			return;
		}
		if (msg.type === "tv_stage") {
			if (!session.playerId) return;
			emit("tv.stage", { playerId: session.playerId, channel: typeof msg.channel === "string" ? msg.channel.slice(0, 64) : "" });
			return;
		}
		// A Room Stage in a building's entry room asks for the street outside its door ahead of time, so walking out
		// through it shows the street at once (plugins/roomstage, plugins/freelook: a `freelook_open` marked `prewarm`).
		if (msg.type === "room_street") {
			if (!session.playerId) return;
			emit("roomstage.warm", { playerId: session.playerId });
			return;
		}
		if (msg.type === "room_set") {
			if (!session.playerId) return;
			emit("room.set", { playerId: session.playerId, zone: typeof msg.zone === "string" ? msg.zone.slice(0, 80) : "" });
			return;
		}
		if (msg.type === "tv_venue") {
			if (!session.playerId) return;
			emit("tv.venue", { playerId: session.playerId, sport: typeof msg.sport === "string" ? msg.sport.slice(0, 24) : "" });
			return;
		}
		if (msg.type === "tv_catchup") {
			if (!session.playerId) return;
			emit("tablet_tv.catchup", { playerId: session.playerId });
			return;
		}
		if (msg.type === "deck_watch" || msg.type === "deck_unwatch") {
			if (!session.playerId) return;
			if (msg.type === "deck_watch" && msg.channelId)
				emit("deck.watch", { playerId: session.playerId, channelId: msg.channelId });
			else
				emit("deck.unwatch", { playerId: session.playerId });
			return;
		}
	});

	ws.on("close", async () => {
		const session = clients.get(ws);
		// During a shutdown the drain has already checkpointed everyone, and the pool is
		// about to close; a per-socket logout here would only race it.
		if (_shuttingDown) {
			clients.delete(ws);
			ghostSockets.delete(ws);
			return;
		}
		try {
			// Only clean up if this socket is still the active one for this player.
			// If a reconnect already ran finishAuth, playerSockets has been updated
			// to the new socket — don't undo that by removing the live player here.
			if (session?.playerId && playerSockets.get(session.playerId) === ws) {
				await logoutLiveSession(session.playerId, session.handle);
			}
		} catch (err) {
			console.error(`[ws close] ${err?.stack || err}`);
		} finally {
			clients.delete(ws);
			ghostSockets.delete(ws);
		}
	});

	ws.send(
		JSON.stringify({
			type: "connected",
			message: "Connected to ARCHITECT.",
			// Which build is serving. A tab left open across a deploy reconnects to a new
			// server while still running the old page, and lazily loads new modules on top
			// of old ones; the client compares this and offers a reload. Render sets
			// RENDER_GIT_COMMIT; locally it's absent and the check stays off.
			build: process.env.RENDER_GIT_COMMIT || null,
		}),
	);

	// Warm the Neon compute the moment a client connects, while they're still
	// on the login screen — so their auth query lands on a hot database. If the
	// wake takes more than a beat, tell the client so a free-tier cold start
	// reads as a normal part of connecting rather than a hang.
	warmDbCompute(ws);
});

// Fire a trivial query to wake a suspended Neon compute (free tier scales to
// zero after ~5 min idle). If it doesn't answer within WARM_NOTICE_MS, send a
// "waking" notice; clear it with "awake" once the compute responds. When the
// DB is already hot the query returns fast and neither message is sent, so
// there's no flicker in the common case. Errors are swallowed — a failed warm-up
// just means the real auth query will surface the problem normally.
const WARM_NOTICE_MS = 600;
function warmDbCompute(ws) {
	let noticed = false;
	const timer = setTimeout(() => {
		noticed = true;
		if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "waking" }));
	}, WARM_NOTICE_MS);
	query("SELECT 1")
		.catch(() => {})
		.finally(() => {
			clearTimeout(timer);
			if (noticed && ws.readyState === ws.OPEN)
				ws.send(JSON.stringify({ type: "awake" }));
		});
}

// Logs a live player out: checkpoint, flush, then drop them from world.players.
// The socket close handler calls it, and so does the orphan sweep below for a
// live player whose socket is gone.
// playerId -> the logout's promise. finishAuth waits on it: a sign-out followed by a
// quick sign-in used to let this teardown's finally run after the new session was
// set up, and removeLivePlayer/playerSockets.delete took the NEW session down.
const loggingOut = new Map();
function logoutLiveSession(playerId, handle) {
	if (loggingOut.has(playerId)) return loggingOut.get(playerId);
	const p = _logoutLiveSession(playerId, handle).finally(() => loggingOut.delete(playerId));
	loggingOut.set(playerId, p);
	return p;
}
async function _logoutLiveSession(playerId, handle) {
	const player = getLivePlayer(playerId);
	// ⚠ ANY STEP IN THE try CAN THROW (a pool timeout, a Neon blip), AND THE BOOKKEEPING
	// IN THE finally MUST RUN ANYWAY. It used to sit after an unguarded await, so a
	// rejected activateForcefield skipped it: the player stayed in world.players,
	// hasActivePlayers() stayed true, and the scheduler, the combat tick and the
	// keepalive ran for nobody until the next restart.
	try {
		if (player) {
			// Disconnecting is a wake path, and it was the one nobody counted.
			// Without this the dreamscape is never dissolved (leaking its rooms
			// for the life of the process) and current_zone stays a dream id —
			// so a reconnect BEFORE a restart put the player back inside the
			// dream, awake, with the sleeping state gone. Idempotent, and a
			// no-op for anyone who wasn't dreaming.
			wakeFromDream(player);
			removePlayerFromZone(playerId, player.current_zone);
			broadcast(
				player.current_zone,
				{
					type: "zone_event",
					message: `${handle} has fallen asleep.`,
				},
				playerId,
			);
			for (const [zoneId, dist] of getSoundReach(player.current_zone, 2.0)) {
				if (dist > 0) broadcast(zoneId, { type: 'ambient', message: `<span class="msg-ambient msg-ambient-distant">Nearby, someone goes quiet.</span>` });
			}
			// Reverse drug/withdrawal ledger buffs BEFORE the checkpoint write below.
			// activeDrugs live only in memory, so a buff still applied here would be
			// saved as if it were a base stat — and reversing a raised cap clamps the
			// current value under it, which the row must capture.
			clearActiveDrugBuffs(player);
			// Every write below goes out in ONE round. A reload's new login waits for this
			// logout (finishAuth), and each awaited step can sit up to the pool's 15 s
			// acquire timeout when the pool is busy, so three rounds in a row made a
			// reload hang for 30 s and more. None of them depends on another.
			const t0 = Date.now();
			const timed = (name, p) => p.catch((err) => console.error(`[logout] ${name} failed for ${handle}: ${err?.message || err}`))
				.finally(() => { steps[name] = Date.now() - t0; });
			const steps = {};
			await Promise.all([
				timed('forcefield', activateForcefield(player, broadcast)),
				timed('checkpoint', query(
				// horniness only when the MIS minute batch hasn't written its last rise yet
				// (plugins/mis marks `_hornyDirty` rather than writing per beat).
				"UPDATE players SET last_seen=EXTRACT(EPOCH FROM NOW()), current_zone=$1, hp=$2, stamina=$3, offline_sleeping=TRUE, horniness=COALESCE($5, horniness) WHERE id=$4",
				// persistableZone, not current_zone — dropping mid-dream or
				// mid-void-crossing would otherwise checkpoint a RAM-only zone id
				// into the row and strand the player somewhere that stops existing.
				[persistableZone(player), player.hp, player.stamina, playerId, player._hornyDirty ? Math.round(player.horniness || 0) : null],
				)),
				// Last chance to persist whatever the session changed about who
				// knows this player — the live object (and its Map) is discarded
				// by removeLivePlayer in the finally. Wear too: it only flushed on
				// the minute batch, so a logout within a minute of a fight dropped it.
				timed('relations', flushRelations(player)),
				timed('mutations', flushMutations(player)),
				timed('wear', flushWear(player)),
				timed('skillIp', flushSkillIp(player.id)),
			]);
			const total = Date.now() - t0;
			if (total > 2000) console.warn(`[logout] ${handle} took ${total} ms: ${JSON.stringify(steps)}`);
			player._hornyDirty = false;
			player._posDirty = false; // authoritative clean-exit checkpoint for position (see cmdMove)
			player._resDirty = false; // ...and for hp/stamina (see flushDirtyResources) — closes the combat-log window on a graceful logout
		} else {
			await query(
				"UPDATE players SET last_seen=EXTRACT(EPOCH FROM NOW()), offline_sleeping=TRUE WHERE id=$1",
				[playerId],
			).catch(() => {});
		}
	} catch (err) {
		console.error(`[logout] teardown step failed for ${handle}: ${err?.stack || err}`);
	} finally {
		try { closeShopSession(playerId); } catch (err) { console.error(`[logout] shop session: ${err?.message || err}`); }
		// Flags are write-through (no dirty set to flush) — just drop the
		// cache so the module registry stops pinning a dead player object.
		evictPlayerFlags(playerId);
		emit('player.logout', { id: playerId, handle });
		logActivity('disconnect', handle);
		// The roster rides the event, so no client has to fetch it back. Still live
		// at this point, so the one leaving is taken out by hand.
		broadcast(null, { type: 'online_change', players: publicOnlineRoster().filter((p) => p.id !== playerId) });
		playerSockets.delete(playerId);
		removeLivePlayer(playerId);
		// The count sampler is idle-gated, so nothing else would write its last
		// samples before the next session. The logout just used the database, so
		// this wakes nothing.
		if (world.players.size === 0) {
			flushPlayerCountLog().catch((err) => console.error(`[player_count_log] flush failed: ${err?.message || err}`));
		}
	}
}

// A `kicked` frame asks the client to close its socket. A client that never acts
// on it (a page whose handlers didn't load, a stale build) kept its socket, and
// its pong answers kept the heartbeat happy, so the player stayed live forever and
// idle-logoff re-sent the kick to them once a minute. Close it from this side too.
// KICK_CLOSE_CODE tells client/shared/ws.js not to reconnect.
const KICK_CLOSE_MS = 10_000;
const KICK_CLOSE_CODE = 4001;
function closeAfterKick(ws) {
	if (ws._kickClose) return; // idle-logoff repeats the kick every minute
	ws._kickClose = setTimeout(() => {
		if (ws.readyState === ws.OPEN) ws.close(KICK_CLOSE_CODE, "kicked");
	}, KICK_CLOSE_MS);
	ws._kickClose.unref?.();
}

// A live player whose socket is gone keeps hasActivePlayers() true, so every
// idle-gated tick runs for nobody and Neon never suspends. One did for 93 hours
// in October 2026: about 23 CU-hours. Nothing else removes them, so the heartbeat
// does. finishAuth sets playerSockets before setLivePlayer, so a login in flight
// isn't an orphan; the second sighting is there for any path that isn't.
const ORPHAN_GRACE_MS = 25_000;
const orphanSince = new Map(); // playerId -> when the sweep first saw no open socket
function sweepOrphanedPlayers() {
	const now = Date.now();
	for (const id of orphanSince.keys()) if (!getLivePlayer(id)) orphanSince.delete(id);
	for (const player of getAllLivePlayers()) {
		if (playerSockets.get(player.id)?.readyState === 1) { orphanSince.delete(player.id); continue; }
		const since = orphanSince.get(player.id);
		if (since == null) { orphanSince.set(player.id, now); continue; }
		if (now - since < ORPHAN_GRACE_MS) continue;
		orphanSince.delete(player.id);
		console.warn(`[orphan] logging out ${player.handle}: live with no open socket for ${Math.round((now - since) / 1000)}s`);
		logoutLiveSession(player.id, player.handle).catch((err) => console.error(`[orphan] ${err?.stack || err}`));
	}
}

// WebSocket heartbeat — kills stale connections
const heartbeat = setInterval(() => {
	for (const [ws] of clients) {
		if (!ws.isAlive) {
			ws.terminate();
			continue;
		}
		ws.isAlive = false;
		ws.ping();
	}
	if (!_shuttingDown) sweepOrphanedPlayers();
}, 30000);

wss.on("close", () => clearInterval(heartbeat));

async function handleGhostAuth(ws, session, msg) {
	const entry = ghostTokens.get(msg.token || '');
	if (!entry || entry.expires < Date.now()) {
		ghostTokens.delete(msg.token || '');
		ws.send(JSON.stringify({ type: 'ghost_auth_fail', message: 'Invalid or expired ghost token.' }));
		return;
	}
	ghostTokens.delete(msg.token);
	const { rows } = await query('SELECT handle FROM players WHERE id=$1', [entry.playerId]);
	if (!rows.length) {
		ws.send(JSON.stringify({ type: 'ghost_auth_fail', message: 'Player not found.' }));
		return;
	}
	session.isGhost = true;
	ghostSockets.add(ws);
	session.ghostZoneId = entry.zoneId;
	session.playerId = entry.playerId;
	session.handle = rows[0].handle;
	ws.send(JSON.stringify({ type: 'ghost_auth_success' }));
	const lookResult = await cmdGhostLook(session);
	ws.send(JSON.stringify(lookResult));
}

const GHOST_MOVE_VERBS = new Set(['go','move','enter']);
const GHOST_DIRECTIONS = new Set(['north','south','east','west','up','down','in','out','exit','n','s','e','w','u','d']);
const GHOST_DIR_EXPAND = { n:'north', s:'south', e:'east', w:'west', u:'up', d:'down' };

async function handleGhostCommand(ws, session, msg) {
	if (!session.isGhost) return;
	const raw = (msg.command || '').trim();
	if (!raw) return;
	const lower = raw.toLowerCase();
	const parts = lower.split(/\s+/);
	const verb = parts[0];
	const rest = parts.slice(1).join(' ');

	// Every ghost action feeds the audio plugin's "unseen presence" cadence
	// (it plays a subtle spooky sound to the zone on every Nth action).
	emit('ghost.action', { zoneId: session.ghostZoneId });

	// look
	if (verb === 'look' || verb === 'l') {
		const result = await cmdGhostLook(session);
		ws.send(JSON.stringify(result));
		return;
	}

	// movement — route through ghost move so session.ghostZoneId stays in sync
	if (GHOST_DIRECTIONS.has(verb)) {
		const dir = GHOST_DIR_EXPAND[verb] || verb;
		const result = await cmdGhostMove(dir, session);
		ws.send(JSON.stringify(result));
		return;
	}
	if (GHOST_MOVE_VERBS.has(verb) && rest) {
		const dir = GHOST_DIR_EXPAND[rest] || rest;
		const result = await cmdGhostMove(dir, session);
		ws.send(JSON.stringify(result));
		return;
	}

	// haunt
	if (verb === 'haunt' && rest) {
		const result = await cmdGhostHaunt(raw.slice(6).trim(), session, broadcast);
		ws.send(JSON.stringify(result));
		return;
	}

	// drain — cut this zone's power to zero (ghost sabotage; visibility fades to dark)
	if (verb === 'drain') {
		const result = await cmdGhostPowerDrain(session, broadcast);
		ws.send(JSON.stringify(result));
		if (result.type === 'ghost_power_drained') {
			emit('ghost.drain', { zoneId: session.ghostZoneId });
			// Re-render the ghost's own area view so the drained darkness shows
			// on the ghost screen too — same visibility fade the zone's players get.
			ws.send(JSON.stringify(await cmdGhostLook(session)));
		}
		return;
	}

	// everything else — run through the full command engine at the ghost's zone
	const livePlayer = getLivePlayer(session.playerId);
	const ghostPlayer = { ...(livePlayer || {}), id: session.playerId, handle: session.handle, current_zone: session.ghostZoneId };
	const ghostBroadcast = makeGhostBroadcast(broadcast, session.playerId);
	const result = await handleCommand(raw, ghostPlayer, ghostBroadcast);
	if (result) {
		ws.send(JSON.stringify(result));
		// Mirror the game client's post-command `look`: room-changing actions
		// refresh the area pane so it doesn't go stale under the ghost.
		if (ghostResultChangesRoom(result)) ws.send(JSON.stringify(await cmdGhostLook(session)));
	}
}

// Result types after which the game client re-issues a silent `look` (see
// client/game/js/dispatch.js). The ghost re-renders its area pane the same way.
const GHOST_RELOOK_TYPES = new Set(['combat', 'take', 'drop']);
function ghostResultChangesRoom(result) {
	if (!result) return false;
	if (GHOST_RELOOK_TYPES.has(result.type)) return true;
	if (result.type === 'action' && result.triggerLook) return true;
	if (result.type === 'loot' && result.closeLoot) return true;
	return false;
}

async function handleGhostRefresh(ws, session) {
	if (!session.isGhost) return;
	ws.send(JSON.stringify(await cmdGhostLook(session)));
}

async function handleAuth(ws, session, msg) {
	// The HTTP /auth/login route is rate-limited; this door has to be too, or a
	// guesser just switches transport. Checked before the lookup and the scrypt.
	const gate = checkRateLimit("/auth/login", session.addrKey || "unknown", AUTH_LIMITS["/auth/login"]);
	if (!gate.ok) {
		ws.send(JSON.stringify({ type: "auth_fail", message: "Too many attempts. Wait a few minutes and try again." }));
		return;
	}
	// the name cleaned as registration saved it (normalizeUsername), or a trailing space from a phone's keyboard or an
	// autofill found no account and the right password read as wrong
	msg.username = normalizeUsername(msg.username);
	if (accountLocked(msg.username)) {
		ws.send(JSON.stringify({ type: "auth_fail", message: "Too many failed attempts on this account. Wait a few minutes and try again." }));
		return;
	}
	const { rows } = await query("SELECT * FROM players WHERE username=$1", [
		msg.username.toLowerCase(),
	]);
	// The second of the game's two password gates (apiLogin is the other), and it
	// has to migrate hashes as well — most players arrive through this one, so a
	// WebSocket login that only VERIFIED the legacy format would leave the bulk
	// of the table on unsalted sha256 for ever.
	if (!rows.length || !(await verifyAndUpgrade(rows[0], msg.password))) {
		noteFailedLogin(msg.username);
		ws.send(
			JSON.stringify({
				type: "auth_fail",
				message: "Invalid credentials.",
			}),
		);
		return;
	}
	// The address goes back so the verify screen can show what was recorded: a
	// typo in it is why most of these accounts never verify. The password has
	// been checked, so it's the player's own address.
	if (isEmailVerificationEnabled() && !rows[0].email_verified) {
		ws.send(JSON.stringify({ type: "auth_fail", message: "Please verify your email before logging in.", needsVerification: true, email: rows[0].email }));
		return;
	}
	// The auth screen's pre-login Display Mode choice rides the auth message
	// rather than following it as a command, because the prologue's
	// `player.login` handler pushes the cold open and a command sent after
	// auth_success arrives too late to skip it. Login and register only — a
	// reconnect is mid-session, where the server value is already authoritative.
	// `displayRungExplicit` says the player PRESSED one on this visit, rather than
	// the screen simply remembering last time's — which is the difference between
	// an order and a seed. See seedDisplayRungIfUnset / setDisplayRung.
	await finishAuth(ws, session, rows[0], msg.displayRung, !!msg.displayRungExplicit);
	// "Remember me": the client keeps this token, never the password.
	if (msg.remember) ws.send(JSON.stringify({ type: "remember_token", token: signRememberToken(rows[0].id) }));
}

// Auto-login from a "remember me" token (see signRememberToken). Rate-limited
// like a password login, although a forged token can't be guessed; each use
// hands back a fresh token, so an active player stays signed in.
async function handleAuthRemember(ws, session, msg) {
	const gate = checkRateLimit("/auth/login", session.addrKey || "unknown", AUTH_LIMITS["/auth/login"]);
	// Busy is not expired: answering a rate-limited attempt as expired made the
	// client delete a real player's saved login whenever the limiter was full.
	if (!gate.ok) {
		ws.send(JSON.stringify({ type: "auth_fail", message: "Too many sign-in attempts right now. Wait a few minutes and try again." }));
		return;
	}
	// Single use: a token that has already signed in once is refused, so a copy
	// lifted from storage dies the moment either copy is used.
	const playerId = await consumeRememberToken(msg.token);
	const { rows } = playerId ? await query("SELECT * FROM players WHERE id=$1", [playerId]) : { rows: [] };
	if (!rows.length) {
		ws.send(JSON.stringify({ type: "auth_fail", message: "Your saved sign-in has expired. Please log in again.", rememberExpired: true }));
		return;
	}
	// Not expired, just unverified: the same answer the password login gives, so
	// the player gets the verify screen and keeps the saved login.
	if (isEmailVerificationEnabled() && !rows[0].email_verified) {
		ws.send(JSON.stringify({ type: "auth_fail", message: "Please verify your email before logging in.", needsVerification: true, email: rows[0].email }));
		return;
	}
	await finishAuth(ws, session, rows[0], msg.displayRung, false);
	ws.send(JSON.stringify({ type: "remember_token", token: signRememberToken(rows[0].id) }));
}

// Play as a guest: a real players row with role 'guest', no username, password
// or email to type, only the name to go by (engine/guest.js). The browser keeps
// a remember token, which is the only way back in; an unclaimed guest is purged
// a week after it was last seen (plugins/guest).
async function handleAuthGuest(ws, session, msg) {
	const fail = (message) => ws.send(JSON.stringify({ type: "auth_fail", message, guest: true }));
	if (session.playerId) return;
	if (!areRegistrationsOpen()) return fail(registrationsClosedMessage());
	const gate = checkRateLimit("/auth/guest", session.addrKey || "unknown", AUTH_LIMITS["/auth/guest"]);
	if (!gate.ok) return fail("Too many new characters from here. Wait a while and try again.");
	const handle = typeof msg.handle === "string" ? msg.handle.trim() : "";
	const bad = handleProblem(handle);
	if (bad) return fail(bad);
	const notHuman = await humanCheckProblem(msg.humanToken, session.addrKey);
	if (notHuman) return ws.send(JSON.stringify({ type: "auth_fail", message: notHuman, guest: true, humanCheck: true }));
	let id;
	try {
		if (await handleTaken(handle)) return fail("That name is taken.");
		if (!newAccountAllowed(session.addrKey)) return fail(NEW_ACCOUNT_CAP_MESSAGE);
		id = await insertNewPlayer({
			username: `guest_${randomUUID().slice(0, 12)}`,
			handle,
			role: localRole(GUEST_ROLE),
			displayRung: msg.displayRung,
		});
		// No email to verify. Set here so the verification gate on auth_remember
		// lets the guest back in.
		// The hostel is a guest's home from the first breath (guest.js guestHomeZoneId).
		await query("UPDATE players SET email_verified=TRUE, home_zone=$2 WHERE id=$1", [id, guestHomeZoneId()]);
	} catch (e) {
		if (e.code === "23505") return fail("That name is taken.");
		console.error("[guest] create failed:", e.message);
		return fail("Couldn't make that character. Try again.");
	}
	logActivity("guest_created", handle);
	const { rows } = await query("SELECT * FROM players WHERE id=$1", [id]);
	await finishAuth(ws, session, rows[0], msg.displayRung, !!msg.displayRungExplicit);
	ws.send(JSON.stringify({ type: "remember_token", token: signRememberToken(id) }));
}

// Sign in with Google (engine/google-auth.js). A known Google account signs in
// as its character. An unknown one needs a handle: without one the client is
// told so (googleNeedsHandle) and sends the same credential again with it.
// Google has verified the address, so the new account starts verified.
async function handleAuthGoogle(ws, session, msg) {
	const fail = (message, extra = {}) => ws.send(JSON.stringify({ type: "auth_fail", message, ...extra }));
	if (session.playerId) return;
	const gate = checkRateLimit("/auth/login", session.addrKey || "unknown", AUTH_LIMITS["/auth/login"]);
	if (!gate.ok) return fail("Too many attempts. Wait a few minutes and try again.");
	const g = await verifyGoogleCredential(msg.credential);
	if (!g) return fail("Google sign-in didn't go through. Try again.", { googleFailed: true });
	let id = await playerIdForGoogle(g.sub);
	if (!id) {
		const handle = typeof msg.handle === "string" ? msg.handle.trim() : "";
		if (!handle) return fail("No character on that Google account yet. Pick a handle, then press Register.", { googleNeedsHandle: true });
		if (!areRegistrationsOpen()) return fail(registrationsClosedMessage());
		const regGate = checkRateLimit("/auth/register", session.addrKey || "unknown", AUTH_LIMITS["/auth/register"]);
		if (!regGate.ok) return fail("Too many new characters from here. Wait a while and try again.");
		const bad = handleProblem(handle);
		if (bad) return fail(bad, { googleNeedsHandle: true });
		try {
			if (await handleTaken(handle)) return fail("That name is taken.", { googleNeedsHandle: true });
			if (!newAccountAllowed(session.addrKey)) return fail(NEW_ACCOUNT_CAP_MESSAGE);
			id = await insertNewPlayer({ username: googleUsername(), handle, email: g.email, role: localRole("player"), displayRung: msg.displayRung });
			await query("UPDATE players SET email_verified=TRUE WHERE id=$1", [id]);
			await linkGoogle(g.sub, id, g.email);
		} catch (e) {
			if (e.code === "23505") return fail("That name is taken.", { googleNeedsHandle: true });
			console.error("[google] create failed:", e.message);
			return fail("Couldn't make that character. Try again.");
		}
		logActivity("char_created", handle);
		fireHook("player.create", { id, handle, role: "player" }).catch(() => {});
	}
	const { rows } = await query("SELECT * FROM players WHERE id=$1", [id]);
	if (!rows.length) return fail("Player not found.");
	await finishAuth(ws, session, rows[0], msg.displayRung, !!msg.displayRungExplicit);
	if (msg.remember) ws.send(JSON.stringify({ type: "remember_token", token: signRememberToken(id) }));
}

// Guest → account, from inside the session (routes.js claimGuestAccount).
async function handleClaimAccount(ws, session, msg) {
	if (!session.playerId) return;
	const live = getLivePlayer(session.playerId);
	if (!isGuest(live)) {
		ws.send(JSON.stringify({ type: "claim_result", ok: false, error: "This character already has an account." }));
		return;
	}
	const gate = checkRateLimit("/auth/register", session.addrKey || "unknown", AUTH_LIMITS["/auth/register"]);
	if (!gate.ok) {
		ws.send(JSON.stringify({ type: "claim_result", ok: false, error: "Too many attempts. Wait a few minutes and try again." }));
		return;
	}
	const r = await claimGuestAccount(session.playerId, msg);
	if (r.ok) {
		live.role = "player";
		session.role = "player";
	}
	ws.send(JSON.stringify({ type: "claim_result", ...r }));
}

async function handleAuthToken(ws, session, msg) {
	const entry = consumeSwitchToken(msg.token || "");
	if (!entry) {
		ws.send(
			JSON.stringify({
				type: "auth_fail",
				message: "Invalid or expired switch token.",
			}),
		);
		return;
	}
	const { rows } = await query("SELECT * FROM players WHERE id=$1", [
		entry.playerId,
	]);
	if (!rows.length) {
		ws.send(
			JSON.stringify({ type: "auth_fail", message: "Player not found." }),
		);
		return;
	}
	await finishAuth(ws, session, rows[0]);
}

async function handleReconnect(ws, session, msg) {
	// Signed, single-use, ten minutes, and it survives a restart (see auth-tokens.js).
	const playerId = consumeReconnectToken(msg.token);
	if (!playerId) {
		ws.send(
			JSON.stringify({
				type: "auth_fail",
				message: "Session expired. Please log in again.",
			}),
		);
		return;
	}
	const { rows } = await query("SELECT * FROM players WHERE id=$1", [
		playerId,
	]);
	if (!rows.length) {
		ws.send(
			JSON.stringify({ type: "auth_fail", message: "Player not found." }),
		);
		return;
	}
	await finishAuth(ws, session, rows[0]);
}

// Equip any unequipped items tagged auto_equip into their designated slot,
// provided that slot is currently empty. Runs at login to recover from
// partial registration failures and to handle items given while offline.
async function autoEquipOnLogin(playerId) {
	const { rows: unequipped } = await query(
		`SELECT pi.id, i.tags->>'slot' AS slot
		 FROM player_inventory pi JOIN items i ON i.id = pi.item_id
		 WHERE pi.player_id = $1 AND pi.is_equipped = 0
		   AND jsonb_exists(i.tags,'auto_equip')
		   AND i.tags ? 'slot'`,
		[playerId],
	);
	if (!unequipped.length) return;
	const { rows: occupied } = await query(
		`SELECT slot FROM player_inventory WHERE player_id = $1 AND is_equipped = 1`,
		[playerId],
	);
	const occupiedSlots = new Set(occupied.map((r) => r.slot));
	for (const item of unequipped) {
		if (item.slot && !occupiedSlots.has(item.slot)) {
			await query(
				`UPDATE player_inventory SET is_equipped = 1, slot = $1 WHERE id = $2`,
				[item.slot, item.id],
			);
			occupiedSlots.add(item.slot);
		}
	}
}

function loginBodyTempMessage(tempC) {
	if (tempC === null || tempC === undefined) return null;
	if (tempC >= 36 && tempC <= 38) return null;
	// Cold side
	if (tempC < 30)  return "You're in the grip of hypothermia. Your body is shutting down.";
	if (tempC < 32)  return 'Your core is dangerously cold. Find warmth immediately.';
	if (tempC < 34)  return 'You\'re shivering. You need to warm up.';
	if (tempC < 36)  return 'You feel a little chilly.';
	// Hot side
	if (tempC > 42)  return "You're in the grip of heat stroke. You're dying.";
	if (tempC > 41)  return 'Your body is overheating badly.';
	if (tempC > 39)  return 'The heat is getting to you. Find shade and water.';
	return 'You feel uncomfortably warm.';
}

// `seedDisplayRung` is the auth screen's pre-login choice, or undefined. Unless
// `explicitDisplayRung` says the player pressed it on this visit it is applied
// ONLY to a player who has never chosen one (seedDisplayRungIfUnset), so a
// remembered radio can never override a rung set from another device.
async function finishAuth(ws, session, player, seedDisplayRung, explicitDisplayRung = false) {
	// A logout of this player still writing its checkpoint finishes first, or its
	// teardown would remove the session being built here.
	const pending = loggingOut.get(player.id);
	if (pending) await pending.catch(() => {});
	const existingWs = playerSockets.get(player.id);
	if (existingWs && existingWs !== ws) {
		existingWs.send(
			JSON.stringify({
				type: "kicked",
				message: "You logged in from another location.",
			}),
		);
		existingWs.close();
	}

	// One browser plays one character at a time (same-person.js): any other
	// character signed in from this device is signed out first. Then this login's
	// marks link the character, before anything it can do with them.
	for (const rival of deviceRivals(player, session.device)) {
		const rws = playerSockets.get(rival.id);
		if (!rws || rws === ws) continue;
		rws.send(JSON.stringify({ type: "kicked", message: `${player.handle} signed in on this device. One character at a time.` }));
		rws.close(KICK_CLOSE_CODE, "kicked");   // 4001: the client must not redial
	}
	noteLogin(player, { device: session.device, addr: session.addrKey });

	session.playerId = player.id;
	session.handle = player.handle;
	session.role = player.role;
	playerSockets.set(player.id, ws);

	// Keep max HP and max stamina in sync with endurance. Self-heals pre-existing
	// characters whose stored maxima predate endurance scaling (no migration
	// script) — which is also how every character already in the world picks up
	// endurance-scaled stamina, on their next login.
	const correctHpMax = maxHpForEndurance(player.stat_endurance);
	const correctStamMax = maxStaminaForEndurance(player.stat_endurance);
	if (player.hp_max !== correctHpMax || player.stamina_max !== correctStamMax) {
		player.hp_max = correctHpMax;
		player.hp = Math.min(player.hp, correctHpMax);
		player.stamina_max = correctStamMax;
		player.stamina = Math.min(player.stamina ?? correctStamMax, correctStamMax);
		await query("UPDATE players SET hp_max=$1, hp=$2, stamina_max=$3, stamina=$4 WHERE id=$5", [
			player.hp_max,
			player.hp,
			player.stamina_max,
			player.stamina,
			player.id,
		]);
	}

	const livePlayer = {
		id: player.id,
		handle: player.handle,
		role: player.role,
		// When the account was made: the new-account hold reads it (engine/guest.js).
		created_at: player.created_at,
		// One person on two accounts counts once in player_count_log. A hash, so the
		// live object never carries the address itself.
		countKey: player.email
			? createHash("sha256").update(String(player.email).trim().toLowerCase()).digest("hex").slice(0, 16)
			: player.id,
		origin_fragment: player.origin_fragment || '',
		archetype: player.archetype || null,
		visibly_mutated: player.visibly_mutated || 0,
		// Fatigue is derived from this, so it must ride the live object. A player
		// who has never slept reads as fresh rather than as eight hours awake —
		// nobody should log in for the first time already wrecked.
		last_slept_at: Number(player.last_slept_at) || Date.now(),
		covered_in_blood: player.covered_in_blood || 0,
		current_zone: player.current_zone || "zone_start",
		anchor_zone: player.anchor_zone || "zone_start",
		hp: player.hp,
		hp_max: player.hp_max,
		sanity: player.sanity,
		sanity_max: player.sanity_max,
		hunger: player.hunger,
		thirst: player.thirst,
		radiation: player.radiation,
		credits: player.credits,
		bank_credits: player.bank_credits || 0,
		stat_brawn: player.stat_brawn,
		stat_reflexes: player.stat_reflexes,
		stat_endurance: player.stat_endurance,
		stat_brains: player.stat_brains,
		stat_cool: player.stat_cool,
		stat_senses: player.stat_senses,
		xp: 0,
		total_xp: 0,
		armor: 0,
		statuses: [],
		stamina: player.stamina ?? 100,
		stamina_max: player.stamina_max ?? 100,
		body_temp_c: player.body_temp_c ?? 37.0,
		insulation: 0,
		wetness: 0,
		_prevWetness: 0,
		// Appearance & biological systems
		biological_sex: player.biological_sex || 'male',
		hair_style: player.hair_style || 'short',
		hair_length: player.hair_length || 'short',
		hair_color: player.hair_color || 'brown',
		eye_color: player.eye_color || 'brown',
		height_cm: player.height_cm || 170,
		weight_kg: player.weight_kg || 70,
		appearance_free_used: player.appearance_free_used || 0,
		appearance_data: player.appearance_data || {},
		mis_enabled: player.mis_enabled || 0,
		horniness: player.horniness || 0,
		erect: player.erect || 0,
		digestive_load: player.digestive_load || 0,
		hydration_load: player.hydration_load || 0,
		clothing_contamination: player.clothing_contamination || {},
		mob_kills: player.mob_kills || 0,
		player_kills: player.player_kills || 0,
		deaths: player.deaths || 0,
		died_offline: player.died_offline || 0,
		home_zone: player.home_zone || null,
	};
	// Who this player has met, and how it went. ONE indexed query here is the
	// entire DB cost of the relationship system for the whole session — every
	// later read (dialogue gates, greetings, vendor manner) is answered from the
	// Map this builds. See the read-tier note at the top of engine/relations.js.
	//
	// On a RECONNECT there may still be a live object from the old session whose
	// Map holds unflushed conversations. Flush it BEFORE reading, or the fresh
	// hydrate races it and the last few minutes of knowing someone are lost.
	// The four flushes write four different tables, so they go out together.
	const priorSession = getLivePlayer(player.id);
	if (priorSession) await Promise.all([
		flushRelations(priorSession).catch(() => {}),
		flushMutations(priorSession).catch(() => {}),
		flushWear(priorSession).catch(() => {}),
		flushSkillIp(priorSession.id).catch(() => {}),
	]);
	// Independent reads — one round trip's latency, not two.
	// The ideology profile (stance + strongest path) is hydrated for the same
	// reason: reputation decay consults it on every vendor price lookup, and five
	// flag round trips there would be indefensible.
	// player_flags joins the same batch: it's the mandated home for per-player
	// scalar state, so it's read constantly at runtime (~70 call sites) and was
	// costing a round trip every time. One query here, Map lookups thereafter.
	// Net XP joins it too: it reads player_skills, which the flushes above settle.
	const [{ total: totalXp, net: netXp }] = await Promise.all([
		getNetXp(player.id),
		hydrateRelations(livePlayer),
		hydrateIdeologyProfile(livePlayer),
		hydratePlayerFlags(livePlayer),
		// Mutations are read on the combat, describe and senses paths and are
		// sync by contract there, so the one query they cost lands here with the
		// rest of the login batch.
		hydrateMutations(livePlayer),
	]);
	livePlayer.xp = Math.floor(netXp);
	livePlayer.total_xp = totalXp;
	// Combat stance persists across sessions (player_flags), but is read from the
	// LIVE object on every to-hit roll — getFlag is a DB round trip and can never
	// live in that hot path. Login is the one place it's fetched.
	// Sense attunement, for exactly the same reason: `smell` is a spammable verb
	// and acuity is read on every use, so the flags are latched once here and
	// answered from the live object thereafter (docs/architecture.md read tiers).
	// These sit AFTER hydratePlayerFlags so they're Map lookups; before it, each was
	// its own round trip on a login that already makes about twenty.
	livePlayer.combat_stance = (await getFlag('player', 'combat_stance', livePlayer)) || DEFAULT_STANCE;
	livePlayer._senseDominant = (await getFlag('player', DOMINANT_FLAG, livePlayer)) || null;
	livePlayer._senseSecond   = (await getFlag('player', SECOND_FLAG, livePlayer)) || null;
	// Latch the Display Mode rung onto the live player, AFTER the flag cache is
	// warm so this costs nothing. The room-look renderer runs on every move and
	// cannot await a preference; it reads this latch instead (presentation.js
	// loggedPanelsSync). Same discipline flight uses for `player.textTravel`.
	// The pre-login seed lands BEFORE the latch, and both land ~160 lines ahead
	// of the `player.login` emit — which is the whole point. The prologue reads
	// `loggedPanelsSync` to decide whether to push the wordless cold open at all,
	// and until this existed that branch was dead for the only players it was
	// written for (a brand-new character cannot have set a rung yet).
	//
	// A rung the player PRESSED on the login screen is an instruction and is
	// written straight through. Seed-only was right for a remembered radio and
	// wrong for a pressed one: every account that had ever been to Settings has a
	// stored rung, so choosing `log` at the door did nothing at all for anybody
	// but a brand-new character — you pressed it, logged in, and got the
	// graphical game with nothing to tell you why.
	// Validated here rather than trusted: `setDisplayRung` coerces an unknown
	// value to `visual`, so an unchecked explicit path would let a malformed
	// message reset somebody's accessibility choice.
	if (explicitDisplayRung && DISPLAY_RUNGS.includes(seedDisplayRung)) await setDisplayRung(livePlayer, seedDisplayRung);
	else await seedDisplayRungIfUnset(livePlayer, seedDisplayRung);
	await hydrateDisplayRung(livePlayer);
	// Seed the resource diff-gate stamp (Phase 6) from the freshly-loaded row so
	// the first resourceTick after login doesn't write values that never changed.
	livePlayer._lastSavedResources = {
		hunger: livePlayer.hunger, thirst: livePlayer.thirst, hp: livePlayer.hp,
		stamina: livePlayer.stamina, body_temp_c: livePlayer.body_temp_c,
	};
	// Reconnect: this replaces the live player object, orphaning any timer that
	// captured the old one. Hand the STALE object to plugins so they can cancel
	// work bound to it. Deliberately not `player.logout` — that tears down state
	// keyed by player id, which the incoming session now owns.
	const stalePlayer = getLivePlayer(player.id);
	if (stalePlayer) {
		clearActiveDrugBuffs(stalePlayer);   // ledger buffs/onsets die with the old object, not into the new one
		emit('player.sessionReplaced', { player: stalePlayer, id: player.id });
	}
	setLivePlayer(player.id, livePlayer);
	logActivity('connect', player.handle);
	broadcast(null, { type: 'online_change', players: publicOnlineRoster() });
	const diedOffline = player.died_offline;
	// Three independent pieces of work, so they go out together. The UPDATE still
	// lands before the room is described below, or the player would be listed
	// asleep in their own room.
	await Promise.all([
		deactivateForcefield(player.id, livePlayer.home_zone, broadcast),
		autoEquipOnLogin(player.id).then(() => recomputeEquipped(livePlayer)),
		query(
			// Logging off asleep in a bed is a legitimate way to spend the night: you
			// wake rested rather than having to sit and watch the clock. That is the
			// escape valve that keeps fatigue from becoming a chore.
			"UPDATE players SET last_seen=EXTRACT(EPOCH FROM NOW()), last_slept_at=CASE WHEN offline_sleeping THEN EXTRACT(EPOCH FROM NOW())*1000 ELSE last_slept_at END, offline_sleeping=FALSE, died_offline=FALSE WHERE id=$1",
			[player.id],
		),
	]);
	// a room with flags.relog_to isn't somewhere to wake up in: logging in there starts you over at that room
	// (the intro's later rooms send you back to the Inbetween, so a reconnect replays it from the black)
	const relogTo = getZone(templateOf(livePlayer.current_zone))?.flags?.relog_to;
	if (relogTo && getZone(relogTo)) livePlayer.current_zone = relogTo;
	// a player saved in an instanced room (the intro) comes back into their own fresh copy of it (engine/instances.js)
	livePlayer.current_zone = enterInstance(livePlayer, livePlayer.current_zone);
	addPlayerToZone(player.id, livePlayer.current_zone);
	// ...and mirror that onto the live object. livePlayer was built from the
	// PRE-update row, and fatigueOf() reads the live object — without this the
	// session right after a logout plays at the fatigue you logged off with and
	// only reads as rested on the NEXT login.
	if (player.offline_sleeping) livePlayer.last_slept_at = Date.now();

	broadcast(
		livePlayer.current_zone,
		{ type: "zone_event", message: `${player.handle} has arrived.`, refresh: true },
		player.id,
	);
	for (const [zoneId, dist] of getSoundReach(livePlayer.current_zone, 2.0)) {
		if (dist > 0) {
			const stirMessages = [
				'Nearby, someone stirs.',
				'You hear movement not far off.',
				'Something shifts in the distance.',
				'A presence makes itself known nearby.',
				'Footsteps. Close.',
				'Someone\'s up.',
				'There\'s a rustling somewhere close.',
				'You sense movement nearby.',
				'Not far away, someone\'s awake.',
				'A sound. Someone moving.',
			];
			const msg = stirMessages[Math.floor(Math.random() * stirMessages.length)];
			broadcast(zoneId, { type: 'ambient', message: `<span class="msg-ambient msg-ambient-distant">${msg}</span>` }, player.id);
		}
	}
	let envHUD = null;
	try {
		envHUD = { ...getHUDPayload(), tempC: getZoneTemperature(livePlayer.current_zone) };
	} catch {}
	const DEV_ROLES = ["admin", "dev", "builder", "designer"];
	// ⚠ signToken, NEVER a hand-rolled base64. This is the FOURTH minter and the
	// one the signed-token migration missed, because it is the only one that
	// doesn't live in routes.js. An unsigned token still DECODES on the client, so
	// the dev panel auto-auths off it and paints a green badge while every write
	// route 403s — reads need no auth, so the panel looks perfectly logged in and
	// simply cannot change anything.
	const apiToken = DEV_ROLES.includes(player.role)
		? signToken(player.id, player.role)
		: null;
	const reconnectToken = signReconnectToken(player.id);
	ws.send(
		JSON.stringify({
			type: "auth_success",
			// Fatigue is DERIVED and deliberately not stored on the player — see
			// condition.js. It is stamped onto a COPY for the wire so the HUD has a
			// reading the moment you log in rather than waiting for the first band
			// change, and so no second number is left sitting on the live object
			// going stale behind the one that's true. The resource tick keeps it
			// current from here.
			player: { ...livePlayer, fatigue: Math.round(fatigueOf(livePlayer)) },
			env: envHUD,
			apiToken,
			reconnectToken,
			channels: getPlayerChannels(livePlayer),
			// The weapon chip's name, from the worn rows recomputeEquipped just read,
			// so the client doesn't ask for a whole inventory on connect.
			weapon: livePlayer._wornRows?.get("weapon_hand")?.name || null,
		}),
	);

	// Channel history and the MOTD are fetched together and sent in the old order.
	const [historyRes, motdRes] = await Promise.allSettled([getChannelHistory(livePlayer), getMotd()]);
	if (historyRes.status === "fulfilled") {
		if (Object.keys(historyRes.value).length) {
			ws.send(JSON.stringify({ type: "channel_history", history: historyRes.value }));
		}
	} else {
		console.error("channel history load failed:", historyRes.reason?.message);
	}
	// Send all three MOTD templates to client; client picks size based on its settings
	if (motdRes.status === "fulfilled") ws.send(JSON.stringify({ type: 'motd', ...motdRes.value }));

	const bodyTempLoginMsg = loginBodyTempMessage(livePlayer.body_temp_c);
	let zone = getZone(livePlayer.current_zone);
	// ── Login rescue: you must not wake up somewhere you can't be ──────────────
	//
	// Three ways the stored zone is not a place to log in to, all with the same
	// remedy, so they're one branch rather than the flag-shaped special case this
	// used to be:
	//
	//   1. A LEGACY authored drug dreamzone (`flags.is_dreamzone`). Those shared
	//      rooms are retired — every trip is instanced now — but a database that
	//      predates the retirement can still hold one, and a stored `current_zone`
	//      pointing into it must not be logged in to.
	//   2. A TRANSIENT id — a dreamscape room or a void crossing. `persistableZone`
	//      stops these being written now, but rows already corrupted by the old
	//      disconnect checkpoint are still out there, and this repairs them on the
	//      next login. It is also what will catch instanced drug trips, which have
	//      no DB row at all and so would silently fall through to the branch below.
	//   3. A zone that no longer resolves — deleted while they were offline.
	//
	// All three go to the ANCHOR, not `zone_start`. The old deleted-zone fallback
	// dumped players at world start even when they had a perfectly good anchor;
	// zone_start is now only the last resort when the anchor is gone too.
	// A zone that simply vanished gets the void-teleport narration on arrival; being
	// pulled out of a dream or a crossing does not, because you didn't travel — you
	// just stopped being somewhere that wasn't real.
	const zoneWasDeleted = !zone;
	const zoneIsUninhabitable =
		!zone || zone.flags?.is_dreamzone || (isTransientZone(livePlayer.current_zone) && !zone.instance_of);
	if (zoneIsUninhabitable) {
		const anchor = livePlayer.anchor_zone || "zone_start";
		const rescued = getZone(anchor) ? anchor : "zone_start";
		removePlayerFromZone(player.id, livePlayer.current_zone);
		livePlayer.current_zone = rescued;
		addPlayerToZone(player.id, rescued);
		await query("UPDATE players SET current_zone=$1 WHERE id=$2", [rescued, player.id]);
		zone = getZone(rescued);
	}
	if (zone) {
		// Through `stampToLog` like every other room description: the login look is
		// the ONE that doesn't come back through handleCommand, and without this a
		// `log`-rung player lands in the world with the top pane still on screen and
		// the room they're standing in absent from their log until they first move.
		const loginOut = {};
		const loginLook = {
			type: "look",
			message: (zoneWasDeleted ? describeVoidTeleport() : "") + await describeZone(zone, livePlayer, loginOut),
			zone: zone.id,
			minimap: getMinimapData(zone.id, 8, livePlayer),
			visibility: loginOut.vis,
		};
		lastMinimapSent.set(ws, JSON.stringify(loginLook.minimap));
		ws.send(JSON.stringify(stampToLog(livePlayer, loginLook)));
		if (zoneWasDeleted) {
			broadcast(zone.id, { type: "zone_event", message: `${player.handle} flickers into existence out of nowhere.` }, player.id);
		}
		if (bodyTempLoginMsg) ws.send(JSON.stringify({ type: 'system', message: bodyTempLoginMsg }));
		if (diedOffline) ws.send(JSON.stringify({ type: 'player_death', message: `\n<span class="death-message">☠ You were murdered in your sleep. You wake up somewhere else, someone else's problem.</span>\n<span class="clone-vat-message">A vending-machine-shaped cloning vat hums, dispenses a fresh you, and prints a receipt nobody asked for. Everything you knew, you still know. Everything that hurt, doesn't anymore.</span>` }));
	} else {
		// Unreachable in a healthy world: the rescue above already fell back to the
		// anchor and then to zone_start, so getting here means `zone_start` itself
		// doesn't resolve — a broken or half-imported world, not a player problem.
		// Say so out loud rather than dropping them into silence with no room.
		console.error(`[login] no habitable zone for ${player.handle}: stored=${livePlayer.current_zone}, anchor=${livePlayer.anchor_zone}, and zone_start is missing`);
		ws.send(JSON.stringify({ type: 'system', message: 'The world is still loading. Try again in a moment.' }));
	}
	emit('player.login', { id: player.id, handle: player.handle, role: player.role });
}


async function handleMisToggle(ws, session, msg) {
	if (!session.playerId) return;
	if (!isMisServerEnabled()) {
		ws.send(JSON.stringify({ type: 'player_update', mis_enabled: 0, mis_server_disabled: true }));
		return;
	}
	const player = getLivePlayer(session.playerId);
	if (!player) return;
	const enable = !!msg.enable;
	player.mis_enabled = enable ? 1 : 0;
	player.horniness = enable ? (player.horniness || 0) : 0;
	player.erect = enable ? (player.erect || 0) : 0;
	await query('UPDATE players SET mis_enabled=$1, horniness=$2, erect=$3 WHERE id=$4',
		[player.mis_enabled, player.horniness, player.erect, player.id]);
	ws.send(JSON.stringify({
		type: 'player_update',
		mis_enabled: player.mis_enabled,
		horniness: player.horniness,
	}));
	// The MIS plugin owns the consequences: stops ongoing events on disable,
	// sends the tutorial / disabled message.
	emit('mis.toggled', { player, enabled: enable });
}

// Per-connection command rate limit (token bucket). The only sustained legitimate
// sources are macros (~2.9 cmd/s at the 350ms stagger), auto-walk (self-paced),
// and a person clicking (bursts to ~8-10/s in combat), so 5/s sustained with a
// 15-command burst clears every real player while throttling a runaway client
// loop. Extra commands are dropped, not queued, and a throttled error tells the
// player. Client-side verbs never reach here, so this only sees real commands.
const CMD_BUCKET_CAP = 15;       // burst allowance (tokens)
const CMD_REFILL_PER_SEC = 5;    // sustained refill rate
const CMD_NOTICE_COOLDOWN_MS = 2000; // min gap between "slow down" errors

// A looser bucket for every other message type (shop buys and sells, dialogue,
// panel data, ghost verbs, auth). Several write to the DB, so a scripted client
// must not get them for free. Over the limit they're dropped silently.
const MSG_BUCKET_CAP = 40;
const MSG_REFILL_PER_SEC = 15;
const UNTHROTTLED_TYPES = new Set(["command", "ping", "instrument_note"]);

function messageAllowed(session) {
	const now = Date.now();
	const b = session.msgBucket || (session.msgBucket = { tokens: MSG_BUCKET_CAP, last: now });
	b.tokens = Math.min(MSG_BUCKET_CAP, b.tokens + ((now - b.last) / 1000) * MSG_REFILL_PER_SEC);
	b.last = now;
	if (b.tokens < 1) return false;
	b.tokens -= 1;
	return true;
}

// Run fn after everything this connection queued before it. A handler that never
// settles would stall the player for good, so the queue moves on after
// INORDER_TIMEOUT_MS (the handler keeps running; only the wait ends).
const INORDER_TIMEOUT_MS = 30_000;
// Past this many waiting, further messages are dropped, as the flood limit
// drops excess commands. The per-command bucket runs inside the queue, so
// without a cap a flooding client grew it without bound behind one slow
// handler (a closure and a timer per message).
const INORDER_MAX_DEPTH = 32;
// Releasing the queue used to let the next command run BESIDE the hung one on the
// same live player, and every read-modify-write money handler assumes it runs
// alone (a double sell, a chip used twice). Now, while a released handler is still
// running, queued commands are refused with a notice instead of run. Past
// INORDER_HUNG_MS the handler is taken as dead and the gate lifts.
const INORDER_HUNG_MS = 5 * 60_000;
function inOrder(session, ws, fn) {
	if ((session.queueDepth || 0) >= INORDER_MAX_DEPTH) return Promise.resolve();
	session.queueDepth = (session.queueDepth || 0) + 1;
	const run = () => new Promise((resolve) => {
		if (session.hungSince && Date.now() - session.hungSince < INORDER_HUNG_MS) {
			try { ws?.send(JSON.stringify({ type: "system", message: "Still working on your last command. Give it a moment." })); } catch {}
			return resolve();
		}
		session.hungSince = 0;
		let released = false;
		const t = setTimeout(() => {
			console.warn(`⚠ a handler has run ${INORDER_TIMEOUT_MS / 1000}s; releasing the queue for`, session.playerId || "(no player)");
			released = true;
			session.hungSince = Date.now();
			resolve();
		}, INORDER_TIMEOUT_MS);
		Promise.resolve().then(fn).catch((e) => console.error("⚠ handler failed:", e)).finally(() => {
			clearTimeout(t);
			if (released) session.hungSince = 0;
			resolve();
		});
	}).finally(() => { session.queueDepth--; });
	const next = (session.queue || Promise.resolve()).then(run);
	session.queue = next;
	return next;
}

function commandAllowed(session) {
	const now = Date.now();
	const b = session.cmdBucket || (session.cmdBucket = { tokens: CMD_BUCKET_CAP, last: now, notifiedAt: 0 });
	b.tokens = Math.min(CMD_BUCKET_CAP, b.tokens + ((now - b.last) / 1000) * CMD_REFILL_PER_SEC);
	b.last = now;
	if (b.tokens < 1) return false;
	b.tokens -= 1;
	return true;
}

const SLOW_CMD_MS = parseInt(process.env.SLOW_CMD_MS, 10) || 150;

// Event-loop lag. Every command waits behind whatever the process is already
// doing (ticks, broadcasts, GC), and the slow-command timer can't see that wait.
// Once a minute, if the worst stall passed SLOW_CMD_MS, one line says how bad.
const loopDelay = monitorEventLoopDelay({ resolution: 20 });
loopDelay.enable();
setInterval(() => {
	const maxMs = loopDelay.max / 1e6;
	if (maxMs > SLOW_CMD_MS) {
		console.warn(`⏱ event loop lag: p50 ${Math.round(loopDelay.percentile(50) / 1e6)}ms, p99 ${Math.round(loopDelay.percentile(99) / 1e6)}ms, max ${Math.round(maxMs)}ms`);
	}
	loopDelay.reset();
}, 60_000).unref();

async function handleGameCommand(ws, session, msg) {
	if (!session.playerId) {
		ws.send(
			JSON.stringify({ type: "error", message: "Not authenticated." }),
		);
		return;
	}
	if (!commandAllowed(session)) {
		// Throttle the error itself so a fast loop doesn't get a flood of toasts.
		const now = Date.now();
		if (now - (session.cmdBucket.notifiedAt || 0) > CMD_NOTICE_COOLDOWN_MS) {
			session.cmdBucket.notifiedAt = now;
			ws.send(JSON.stringify({
				type: "error",
				code: "rate_limit",
				message: "⚠ Slow down: you're sending commands too fast. Extra commands are being dropped.",
			}));
		}
		return;
	}
	const player = getLivePlayer(session.playerId);
	if (!player) {
		ws.send(
			JSON.stringify({
				type: "error",
				message: "Session lost. Refresh and reconnect.",
			}),
		);
		return;
	}
	let result;
	// Slow-command log: one line per command over SLOW_CMD_MS (default 150), with
	// the verb only, never the arguments (they can be chat). Silent commands are
	// vehicle syncs and the like, so they're left out.
	const cmdStart = performance.now();
	try {
		result = await handleCommand(msg.command, player, broadcast, { silent: !!msg.silent });
	} catch (err) {
		// A command that throws used to get no reply at all: the player saw nothing and
		// typed it again. Tell them, and leave the detail in the log.
		console.error(`⚠ command failed for ${player.handle}: ${String(msg.command).slice(0, 80)}`, err);
		if (!msg.silent) ws.send(JSON.stringify({ type: "error", message: "That didn't work. Something broke on our side, and it's been logged." }));
		return;
	}
	const cmdMs = performance.now() - cmdStart;
	if (!msg.silent && cmdMs > SLOW_CMD_MS) {
		const verb = String(msg.command).trim().replace(/^[@/.]/, '').split(/\s+/)[0].toLowerCase().slice(0, 24);
		console.warn(`⏱ slow command: ${verb} ${Math.round(cmdMs)}ms`);
	}
	// SIFT PICKER RIDES THE REPLY, for the same reason stampToLog does. Sixty-eight
	// call sites open a disambiguation picker and all of them return plain text;
	// rather than teach all sixty-eight to also send a dialog, the state records
	// what it just opened (or closed) and we staple it to whatever was already
	// going out. See the note over `pendingPayload` in engine/sift.js.
	const _sift = takePendingSelection(player.id);
	// DISPLAY MODE `log` RIDES EVERY REPLY TOO, for the same reason as the sleep
	// state below: the room description is built at half a dozen sites
	// (movement.js, world.js, the login look, gametable's paneOrLook) and there is
	// no single place that constructs one. Stamping it on the way OUT is the one
	// site that cannot drift.
	//
	// This is the substantive half of the bottom rung. A look normally goes to the
	// top pane and NEVER touches #output, so a player reading through the log
	// alone would walk from room to room hearing nothing about where they are.
	// `toLog` tells the client to append it as well.
	// Sync by contract — reads the latch hydrated at login, never awaits.
	// SLEEP STATE RIDES EVERY REPLY. There are six ways sleep can end (waking,
	// `wake`, any command, the loop, two flavours of being attacked in your bed)
	// and no single funnel that clears `player.sleeping`. Rather than teach all
	// six to notify the client — the exact mistake that left wakeFromDream
	// uncalled on half of them — the truth is stamped on whatever we were already
	// about to send. One site, and it cannot drift out of sync with the server.
	// Sent only when it differs from what this socket's sleep bar already shows
	// (sleepUiShown, noted on every sleep-type send). A boat or podracer syncs four
	// times a second, and each sync paid for a frame that said "still awake".
	const sleepNow = { type: 'sleep_state', sleeping: !!player.sleeping, dreaming: !!player.sleeping?.inDream };
	if (sleepUiShown.get(ws) !== sleepUiKey(sleepNow)) {
		noteSleepUi(ws, sleepNow);
		ws.send(JSON.stringify(sleepNow));
	}
	// A silent `noop` with nothing riding on it has no reader: the client's handler
	// is empty. Vehicle syncs answer this way several times a second.
	if (result?.type === 'noop' && msg.silent && !result.player_update) result = null;
	// The room minimap is about a third of a look reply, and the client keeps the last
	// one it drew (`if (msg.minimap)` in dispatch.js). A look whose minimap is the one
	// this socket was last sent leaves it off; a move always carries its own.
	if (result?.minimap && (result.type === 'look' || result.type === 'move')) {
		const mm = JSON.stringify(result.minimap);
		if (result.type === 'look' && lastMinimapSent.get(ws) === mm) {
			result = { ...result };
			delete result.minimap;
		} else lastMinimapSent.set(ws, mm);
	}
	if (result) {
		noteDialogueFrame(player.id, result, player.current_zone);   // `talk` opens a conversation this way
		noteSleepUi(ws, result);
		ws.send(JSON.stringify(stampToLog(player, result, !!msg.silent)));
		if (result.player_update)
			ws.send(
				JSON.stringify({
					type: "player_update",
					...result.player_update,
				}),
			);
		if (result.type === 'equip') {
			await recomputeEquipped(player);
		}
	}
	// AFTER the reply, deliberately. The picker's text is the record and reaches
	// #output first; the dialog that takes focus arrives second, so a screen
	// reader hears what happened before it is moved somewhere new.
	if (_sift) ws.send(JSON.stringify({ type: 'sift_select', ..._sift }));
}

async function handleGhostJump(ws, session, msg) {
	if (!session.isGhost) return;
	const { zoneId } = msg;
	if (!zoneId) return;
	const zone = getZone(zoneId);
	if (!zone) { ws.send(JSON.stringify({ type: 'ghost_error', message: 'Zone not found.' })); return; }
	session.ghostZoneId = zoneId;
	const lookResult = await cmdGhostLook(session);
	ws.send(JSON.stringify(lookResult));
}

async function handleDialogue(ws, session, msg) {
	if (!session.playerId) return;

	// A CONVERSATION WITH SOMETHING THAT IS NOT AN NPC ROW.
	//
	// The dialogue panel is a perfectly good interface for talking to a thing
	// that only exists inside one player's head — but there is no `npcs` row
	// behind it and there never will be. Rather than teach the panel about
	// hallucinations, the engine offers a seam: any npcId a plugin claims is
	// routed to it, and whatever it returns is sent as the next dialogue frame.
	// The engine stays ignorant of what is on the other end (see plugins/trip).
	if (typeof msg.npcId === 'string' && msg.npcId.includes(':')) {
		const player = getLivePlayer(session.playerId);
		const synthetic = await fireHook('dialogue.synthetic', {
			player, npcId: msg.npcId, choice: msg.choice, optionIndex: msg.optionIndex, broadcast,
		});
		if (synthetic) { ws.send(JSON.stringify(synthetic)); return; }
	}

	// world.npcs is authoritative — every npcs writer funnels through it (see
	// the npcs write funnel in world.js), so dialogue reads the live entry.
	const npc = world.npcs.get(msg.npcId);
	if (!npc) {
		ws.send(JSON.stringify({ type: "error", message: "NPC not found." }));
		return;
	}

	const player = getLivePlayer(session.playerId);
	if (!player) return;

	// Only a choice the player could have clicked on the frame they were sent
	// (see checkDialogueChoice): the choice is a node id, and trusted as sent it
	// would let a crafted message fire any node's rewards from anywhere.
	const check = await checkDialogueChoice({ npc, player, choice: msg.choice, optionIndex: msg.optionIndex, context: { broadcast, npc } });
	if (!check.ok) {
		clearDialogueFrame(session.playerId);
		ws.send(JSON.stringify({ type: "dialogue_end", message: check.message }));
		return;
	}

	// ONE step of the conversation. The shop doors, the vendor-hours re-check, the
	// option-level actions and the GOTO_NODE override all live in
	// engine/dialogue.js now, because the bottom Display Mode rung drives the same
	// conversation by typing `reply <n>` (engine/commands/social.js) — and a click
	// and a typed number must not be able to mean different things.
	const step = await advanceDialogue({
		npc, player,
		choice: msg.choice,
		optionIndex: msg.optionIndex,
		prevNode: check.prevNode,
		context: { broadcast, npc },
	});

	if (step.type === "shop") {
		// A node may name a SHELF — that is the only way a back-room catalogue is
		// ever reachable, so the covert half of a vendor stays covert.
		await openNpcShop(ws, session, npc, step.shelf);
		return;
	}
	if (step.type === "end") {
		endLogTalk(session.playerId);
		clearDialogueFrame(session.playerId);   // over: nothing more may be chosen from it
		ws.send(JSON.stringify({ type: "dialogue_end", message: step.message }));
		return;
	}

	// Track the current node in session so option-level actions can be resolved
	// on the player's next dialogue message.
	session.dialogueNode = step.node;
	noteDialogueFrame(session.playerId, { type: "dialogue", npcId: npc.id, node: step.node }, player.current_zone);

	// Bottom rung: this player has no dialogue panel, so the frame is written into
	// the log and answered with `reply <n>`. Reached when a plugin pushes a
	// conversation at them rather than by their own clicking.
	if (loggedPanelsSync(player)) {
		setLogTalk(session.playerId, {
			npcId: npc.id, npcName: npc.name, node: step.node,
			options: step.options, zone: player?.current_zone,
		});
		ws.send(JSON.stringify({ type: "output", message: renderTalkLog({ npcName: npc.name, ...step }) }));
		return;
	}

	ws.send(
		JSON.stringify({
			type: "dialogue",
			npcId: msg.npcId,
			npcName: npc.name,
			npcSex: npc.sex || null,
			node: step.node,
			text: step.text,
			options: step.options,
			stage: step.stage,
			mood: step.mood,
		}),
	);
}

// Open a vendor's shop for the player: guards (has-stock, open-hours), start the
// shop session, and push the GUI panel. The single clean shop-open path shared by
// the implicit "__shop__" option and any dialogue node authored with an OPEN_SHOP
// action — so the two can't drift on guards or payload.
async function openNpcShop(ws, session, npc, shelf = null) {
	const player = getLivePlayer(session.playerId);
	if (!player) return;
	if (!(npc.vendor_inventory || []).some((e) => (e.shelf || null) === (shelf || null))) {
		ws.send(JSON.stringify({ type: "error", message: `${npc.name} has nothing to sell.` }));
		return;
	}
	const { isVendorClosed, vendorClosedLine } = await import("./engine/ai-behaviour.js");
	if (isVendorClosed(npc)) {
		ws.send(JSON.stringify({ type: "error", message: vendorClosedLine(npc) }));
		return;
	}
	openShopSession(session.playerId, npc.id, shelf);
	// Bottom Display Mode rung: the log IS the shelf (engine/vendor.js
	// renderShopText), same stock in the same order as the panel would show. The
	// shop session is open either way, so `buy`/`sell` work identically from here.
	if (loggedPanelsSync(player)) {
		endLogTalk(session.playerId);
		const { getVendorStock, renderShopText } = await import("./engine/vendor.js");
		const stock = await getVendorStock(npc, session.playerId, shelf);
		ws.send(JSON.stringify({ type: "output", message: renderShopText(npc, stock, player.credits) }));
		return;
	}
	await sendShopPanel(ws, npc, session.playerId);
}

// Render the GUI shop panel (both Buy stock and Sell inventory) for a player.
// Shared by shop-open, buy, and sell so the three paths can't drift on payload shape.
async function sendShopPanel(ws, npc, playerId, extra = {}) {
	const player = getLivePlayer(playerId);
	if (!player) return;
	const { getVendorStock, getSellableInventory } = await import("./engine/vendor.js");
	const { getShopShelf } = await import("./engine/vendor-session.js");
	const stock = await getVendorStock(npc, playerId, getShopShelf(playerId));
	const inventory = await getSellableInventory(player, npc);
	ws.send(JSON.stringify({
		type: "dialogue_shop",
		npcId: npc.id,
		npcName: npc.name,
		stock,
		inventory,
		credits: player.credits,
		...extra,
	}));
}

// ONE purchase, no panel. Shared by the single-item buy and the multi-buy below,
// so the two can never drift on what "buying a thing from a shop" means — the
// furniture branch in particular was the kind of special case that gets added to
// one caller and forgotten in the other.
async function buyOneFromNpc(player, npc, itemId, quantity, shelfKey) {
	// Furniture is delivered to an owned apartment rather than carried in inventory
	// (mirrors the `buy` command's furniture branch in the commerce plugin). Buying
	// via the shop dialog must take the same path or it wrongly lands in inventory.
	const boughtItem = getItem(itemId);
	if (boughtItem && boughtItem.type === "furniture") {
		const { buyFurniture } = await import("./engine/furniture-shop.js");
		// ⚠ Only what this counter is actually selling to this player: the same
		// shelf, trust and rotation rules as the panel's own listing. Without it any
		// furniture in the game could be bought here at its base value.
		const { getVendorStock } = await import("./engine/vendor.js");
		const onSale = await getVendorStock(npc, player.id, shelfKey);
		if (!onSale.some(e => e.item_id === itemId)) return { message: `${npc.name} doesn't sell that.`, success: false };
		const catalogueEntry = (npc.vendor_inventory || []).find(e => e.item_id === itemId);
		const fr = await buyFurniture(player, npc, boughtItem, catalogueEntry);
		return { message: fr.message, success: fr.type === "buy" };
	}
	const { buyFromVendor } = await import("./engine/vendor.js");
	const { isStackable } = await import("./engine/tags.js");
	// The GUI shop can request a quantity (stepper / Max button). Clamp it, and
	// force a single unit for non-stackable items so a stack can't collapse a
	// unique into one over-counted row.
	// A whole number: 1.5 used to reach the price and the SQL.
	let qty = Math.max(1, Math.min(99, Math.floor(Number(quantity)) || 1));
	if (boughtItem && !isStackable(boughtItem)) qty = 1;
	return await buyFromVendor(player, npc, itemId, qty, shelfKey);
}

// The NPC a shop message may act on: the one whose shop this player actually
// opened, in the room they're standing in. The socket names the NPC, so without
// this a crafted message could trade with any NPC in the world (or a non-vendor,
// at its buyer prices) from anywhere, dead or jailed. null means refused.
function shopNpcFor(ws, player, msg) {
	const npc = world.npcs.get(msg.npcId);
	if (!npc || getNpcForShopper(player.id) !== npc.id || (npc.zone_id && npc.zone_id !== player.current_zone)) {
		ws.send(JSON.stringify({ type: "error", message: "You're not at that counter." }));
		return null;
	}
	return npc;
}

async function handleBuyFromNpc(ws, session, msg) {
	if (!session.playerId) return;
	const player = getLivePlayer(session.playerId);
	if (!player) return;
	const npc = shopNpcFor(ws, player, msg);
	if (!npc) return;
	const { getShopShelf } = await import("./engine/vendor-session.js");
	const result = await buyOneFromNpc(player, npc, msg.itemId, msg.quantity, getShopShelf(session.playerId));
	await sendShopPanel(ws, npc, session.playerId, {
		buyResult: result.message,
		buySuccess: result.success,
		shopLog: result.success ? [] : [result.message],
	});
	if (result.success) {
		ws.send(JSON.stringify({ type: "player_update", credits: player.credits }));
	}
}

// ONE MESSAGE, ONE PANEL. The take-listed button used to send N separate
// `buy_npc` frames; each is dispatched fire-and-forget, so N handlers raced and
// each snapshotted the shelf and the balance at whatever moment it reached
// `sendShopPanel`. The client renders whichever frame lands last, which is not
// the newest state — a shelf-clearing click could leave the panel showing the
// credits and the wanted marks from partway through its own purchase, and a
// burst of refusals overwrote each other inside a tick.
//
// So the loop moved to the server: purchases run in SEQUENCE (each one's balance
// check sees the previous one's spend, which the racing version could not
// guarantee), and exactly one panel goes out at the end carrying an aggregate
// receipt. The per-item refusals are collapsed by reason rather than repeated,
// because ten identical lines is not ten pieces of information.
async function handleBuyManyFromNpc(ws, session, msg) {
	if (!session.playerId) return;
	const player = getLivePlayer(session.playerId);
	if (!player) return;
	const npc = shopNpcFor(ws, player, msg);
	if (!npc) return;
	// A shelf is finite and so is this: the cap is a backstop against a crafted
	// payload, not a limit any real shelf reaches.
	const itemIds = (Array.isArray(msg.itemIds) ? msg.itemIds : []).filter(id => typeof id === "string").slice(0, 60);
	if (!itemIds.length) return;

	const { getShopShelf } = await import("./engine/vendor-session.js");
	const shelfKey = getShopShelf(session.playerId);
	const creditsBefore = player.credits || 0;
	let bought = 0;
	const refusals = new Map();   // reason → how many items hit it
	for (const itemId of itemIds) {
		const r = await buyOneFromNpc(player, npc, itemId, 1, shelfKey);
		if (r.success) bought++;
		else if (r.message) refusals.set(r.message, (refusals.get(r.message) || 0) + 1);
	}

	const spent = creditsBefore - (player.credits || 0);
	// A reason that stopped more than one item says so once, with the count.
	const refused = [...refusals].map(([reason, n]) => (n > 1 ? `${reason} (×${n})` : reason));
	const lines = [];
	if (bought) lines.push(`Bought ${bought} item${bought === 1 ? "" : "s"} for ${spent}₵.`);
	lines.push(...refused);
	await sendShopPanel(ws, npc, session.playerId, {
		buyResult: lines.join("\n"),
		buySuccess: bought > 0 && refusals.size === 0,
		// Only the refusals reach the log. The receipt line is already on screen
		// and in the credits counter; a refusal is the thing that has to survive.
		shopLog: refused,
	});
	if (bought) ws.send(JSON.stringify({ type: "player_update", credits: player.credits }));
}

async function handleSellToNpc(ws, session, msg) {
	if (!session.playerId) return;
	const player = getLivePlayer(session.playerId);
	if (!player) return;
	const npc = shopNpcFor(ws, player, msg);
	if (!npc) return;
	const { sellToVendor } = await import("./engine/vendor.js");
	const result = await sellToVendor(player, npc, msg.inventoryId, msg.quantity || 1);
	await sendShopPanel(ws, npc, session.playerId, {
		sellResult: result.message,
		sellSuccess: result.success,
		shopLog: result.success ? [] : [result.message],
	});
	if (result.success) {
		ws.send(JSON.stringify({ type: "player_update", credits: player.credits }));
	}
}

async function handleSellAllToNpc(ws, session, msg) {
	if (!session.playerId) return;
	const player = getLivePlayer(session.playerId);
	if (!player) return;
	const npc = shopNpcFor(ws, player, msg);
	if (!npc) return;
	const { sellToVendor, getSellableInventory } = await import("./engine/vendor.js");
	const sellable = await getSellableInventory(player, npc);
	const creditsBefore = player.credits || 0;
	let sold = 0, failMessage = null;
	for (const item of sellable) {
		const result = await sellToVendor(player, npc, item.inventory_id, item.quantity);
		if (!result.success) { failMessage = result.message; break; }
		sold += item.quantity;
	}
	const earned = (player.credits || 0) - creditsBefore;
	const sellResult = failMessage
		? failMessage
		: sold
			? `You sell ${sold} item${sold === 1 ? "" : "s"} for ${earned} credits. (${player.credits} total)`
			: "Nothing to sell.";
	await sendShopPanel(ws, npc, session.playerId, {
		sellResult,
		sellSuccess: !failMessage && sold > 0,
		shopLog: failMessage ? [failMessage] : [],
	});
	if (sold) ws.send(JSON.stringify({ type: "player_update", credits: player.credits }));
}

// An uncaught exception can leave the world Maps, a player or the pool half
// mutated, and running on from there corrupts state quietly. Log it and exit
// through the normal shutdown; Render restarts the process. A rejected promise
// stays inside its own chain, so that one stays up.
process.on("uncaughtException", (err) => {
	console.error("⚠ Uncaught exception, restarting:", err);
	shutdown("uncaughtException", 1);
});
process.on("unhandledRejection", (err) => {
	console.error("⚠ Unhandled rejection (server staying up):", err);
});

async function boot() {
	console.log("\n⚙  Booting ARCHITECT MUD...");
	setBroadcast(broadcast);
	setMessagingBroadcast(broadcast);
	await loadMisSettings();
	await loadEmailVerificationSetting();
	await loadRegistrationSettings();
	// Before anything can serve a request: this loads the token-signing secret
	// and the per-player revocation cutoffs, and verifyToken() answers null for
	// everything until it has run.
	await loadAuthSecret();
	// The live service was created by hand, so render.yaml's env never reaches it and
	// these two exist only in the dashboard. Without CONTENT_READONLY, builder and
	// designer tokens can write content on prod; without AUTH_SECRET, the token key
	// lives in the same database it protects. Loud, not fatal: failing boot over a
	// setting nobody can see from the repo would take prod down on the next deploy.
	if (process.env.RENDER) {
		if (!process.env.CONTENT_READONLY) console.error("⚠ [boot] CONTENT_READONLY is not set on Render: content writes over HTTP are OPEN on prod.");
		if (!process.env.AUTH_SECRET) console.error("⚠ [boot] AUTH_SECRET is not set on Render: the token-signing key is read from server_settings.");
	}
	if (!areRegistrationsOpen()) console.log("[boot] Registrations are LOCKED — existing accounts can still log in.");
	// A verification gate with no working mailer locks every new account out, so
	// say so at boot rather than letting registrations quietly strand.
	if (isEmailVerificationEnabled() && mailerConfigProblem()) {
		console.error(`[boot] WARNING: email verification is ON but the mailer is ${mailerConfigProblem()} — new accounts can't receive verification links.`);
	} else if (isEmailVerificationEnabled()) {
		// Print the sender this process actually resolved. Without it, a dashboard
		// env edit that landed on the wrong service (or never restarted anything)
		// is indistinguishable from one that took effect.
		console.log(`[boot] mailer ready — sender ${mailerSender()}`);
	}
	await initWorld();
	// Door lock state isn't persisted (world.doors resets to authored state); re-apply
	// each locked apartment's durable lock onto its door(s) in RAM.
	reconcileApartmentDoorLocks();
	// LAW: no NPC may be homed in a player-owned apartment. Rehome any squatter a
	// hardcoded content home_zone parked in an owned unit (the "someone's in Akerson's
	// 2A" bug class). Converges — a corrected NPC's home is unowned, so this no-ops next boot.
	await reconcileNpcHomesVsOwnership();
	// Sweep loot for monster corpses (not persisted) and expired player corpses.
	// Player corpses loaded by initWorld() keep their player_inventory rows.
	await query(
		`DELETE FROM player_inventory
		 WHERE (player_id LIKE 'corpse_%' OR player_id LIKE '_corpse_%')
		 AND player_id NOT IN (SELECT id FROM player_corpses WHERE expires_at > $1)`,
		[Date.now()],
	).catch(() => {});
	// Each loader is one read of its own table into its own module cache, and none
	// reads another's, so they go out together: one round trip of latency, not
	// eight. loadScriptTriggers subscribes one dispatcher per bound event name:
	// it must finish before any player is connected, but is order-independent
	// w.r.t. plugin event emitters. Plugins load after all of them.
	await Promise.all([
		loadRecipes(),
		loadDrugs(),
		loadItems(),
		reloadCrimes(),
		reloadAliases(),
		loadMutations(),
		loadBanterLibrary(),
		loadScriptTriggers(),
		loadPlayerLinks(),
	]);
	await loadPlugins();
	try {
		await initEnvironment({
			query,
			broadcast: (zoneIdOrPayload, payload) =>
				broadcast(
					payload !== undefined ? zoneIdOrPayload : null,
					payload !== undefined ? payload : zoneIdOrPayload,
				),
			emitHook: fireHook,
			// Zones currently occupied by a connected, non-ghost player — lets the
			// weather field push per-zone updates only where they'll be seen.
			getOccupiedZones: () => {
				const zs = new Set();
				for (const [ws, session] of clients) {
					if (ws.readyState !== 1 || session.isGhost) continue;
					const p = getLivePlayer(session.playerId);
					if (p?.current_zone) zs.add(p.current_zone);
				}
				return zs;
			},
		});
	} catch (e) {
		console.error(
			"⚠ Environment system failed to init (continuing without it — likely means `npm run db:schema` hasn't been run against this database yet):",
			e.message,
		);
	}
	startGameLoop(broadcast);
	startKeepalive();
	startUsageLog();

	// Single-instance guard: if the port is already taken, another server is
	// running. Exit fast instead of lingering as a zombie that still holds a DB
	// connection pool (a prime cause of pooler "max clients" errors).
	httpServer.on("error", (e) => {
		if (e.code === "EADDRINUSE") {
			console.error(`\n✗ Port ${PORT} is already in use — another server is running. Exiting.\n`);
			process.exit(1);
		}
		throw e;
	});

	httpServer.listen(PORT, () => {
		console.log(`\n🏚  Running on http://localhost:${PORT}`);
		console.log(`   Player:  http://localhost:${PORT}`);
		console.log(`   Dev:     http://localhost:${PORT}/dev`);
		console.log(`   Health:  http://localhost:${PORT}/health\n`);
		warmBootAssets().catch((err) => console.error(`[assets] boot warm-up failed: ${err.message}`));
		logBootPacks();
	});
}

// ⚠ A DEPLOY IS A SIGTERM, AND IT USED TO BE HANDLED LIKE A CRASH. Render sends
// SIGTERM and waits up to 30 s; shutdown() closed the pool and exited inside five,
// so every pending batch (positions, hp, wear, relations, mutations) was lost and
// nobody was checkpointed asleep or had their forcefield raised. This does what a
// logout does, for everyone at once: one batched checkpoint, the flushers, the
// forcefields, then the sockets close with 1012 (Service Restart) so the client
// reconnects with its signed reconnect token instead of landing on the login screen.
const DRAIN_BUDGET_MS = 15_000;
async function drainForRestart() {
	const players = [...world.players.values()];
	try {
		broadcast(null, { type: "system", message: "The server is restarting. You'll be reconnected in a moment." });
	} catch { /* a dead socket doesn't stop the drain */ }
	if (players.length) {
		const rows = [];
		const params = [];
		players.forEach((p, i) => {
			// Same order as logout: drug buffs come off before the snapshot, or a raised
			// cap would be saved as if it were base.
			try { clearActiveDrugBuffs(p); } catch { /* checkpoint what's there */ }
			const b = i * 4;
			rows.push(`($${b + 1}::text, $${b + 2}::text, $${b + 3}::int, $${b + 4}::int)`);
			params.push(p.id, persistableZone(p), Math.round(p.hp ?? p.hp_max ?? 0), Math.round(p.stamina ?? p.stamina_max ?? 100));
		});
		try {
			await query(
				`UPDATE players AS pl
				    SET last_seen = EXTRACT(EPOCH FROM NOW()), current_zone = v.zone, hp = v.hp, stamina = v.stam, offline_sleeping = TRUE
				   FROM (VALUES ${rows.join(", ")}) AS v(id, zone, hp, stam)
				  WHERE pl.id = v.id`,
				params,
			);
			for (const p of players) { p._posDirty = false; p._resDirty = false; }
		} catch (err) {
			console.error(`[shutdown] checkpoint failed: ${err?.message || err}`);
		}
	}
	const results = await Promise.allSettled([
		flushAllWear(),
		flushAllSkillIp(),
		flushAllRelations(),
		flushAllMutations(),
		flushPlayerCountLog(),
		...players.map((p) => activateForcefield(p, broadcast)),
	]);
	const failed = results.filter((r) => r.status === "rejected").length;
	console.log(`[shutdown] drained ${players.length} player(s)${failed ? `, ${failed} step(s) failed` : ""}`);
	for (const ws of clients.keys()) {
		try { ws.close(1012, "Server restarting"); } catch { /* already gone */ }
	}
}

// Graceful shutdown: release DB connections immediately on Ctrl-C / kill so a
// restart starts clean and doesn't leave connections lingering on the pooler.
// SIGTERM and SIGINT drain first; an uncaught exception doesn't, because the
// process state that threw is not state worth writing.
let _shuttingDown = false;
async function shutdown(signal, code = 0) {
	if (_shuttingDown) return;
	_shuttingDown = true;
	console.log(`\n${signal} — shutting down…`);
	const graceful = signal === "SIGTERM" || signal === "SIGINT";
	// A pool that won't drain must not keep a broken process alive.
	setTimeout(() => process.exit(code), graceful ? DRAIN_BUDGET_MS + 5000 : 5000).unref();
	httpServer.close();
	if (graceful) {
		await Promise.race([
			drainForRestart().catch((err) => console.error(`[shutdown] drain failed: ${err?.stack || err}`)),
			new Promise((resolve) => setTimeout(resolve, DRAIN_BUDGET_MS)),
		]);
	}
	try { await pool.end(); } catch { /* pool already closed */ }
	process.exit(code);
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

boot().catch((e) => {
	console.error("Boot failed:", e);
	process.exit(1);
});
