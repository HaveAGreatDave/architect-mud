// F1 chat with a Claude session, dev only (tools/claude-chat/README.md). The game
// page posts a note, a screenshot and the client's state here; a Claude session
// reads them with `node tools/claude-chat/chat.mjs wait` and answers with `say`.
//
// The two sides meet in files under logs/claude-chat/, not in this process's
// memory: an edit to server code restarts the dev server, and the conversation
// has to outlive that.
//
// ⚠ A NOTE SENT HERE IS ACTED ON BY AN AGENT THAT EDITS CODE, so who may send one
// matters more than for the other dev routes. It's off on any deployed server, and
// otherwise needs a loopback socket, a localhost Host (which stops DNS rebinding
// and tunnels) and, to post, this page's own Origin (which stops another site open
// in the same browser).
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ASSETS = join(HERE, "..", "tools", "claude-chat");
export const CHAT_DIR = process.env.CLAUDE_CHAT_DIR || join(HERE, "..", "logs", "claude-chat");
const MAX_BYTES = 30 * 1024 * 1024;
const KEEP_MS = 14 * 24 * 3600e3;      // screenshots and states older than this go
export const LISTENER_FRESH_MS = 8000; // `wait` beats every 2 s

// ── the files ────────────────────────────────────────────────────────────────

const logFile = () => join(CHAT_DIR, "log.jsonl");

// Every message in order; `n` is its line number, from 1.
export function readLog() {
	if (!existsSync(logFile())) return [];
	const rows = [];
	readFileSync(logFile(), "utf8").split("\n").forEach((line, i) => {
		if (!line) return;
		try { rows.push({ n: i + 1, ...JSON.parse(line) }); } catch { /* a torn line is skipped */ }
	});
	return rows;
}

export function appendLog(row) {
	mkdirSync(CHAT_DIR, { recursive: true });
	appendFileSync(logFile(), JSON.stringify({ at: new Date().toISOString(), ...row }) + "\n");
}

export function readJson(name, fallback) {
	try { return JSON.parse(readFileSync(join(CHAT_DIR, name), "utf8")); } catch { return fallback; }
}

// Written in place, not through a rename: Windows refuses to rename over a file another
// process has open, and the server reads these while `wait` writes them. Each has one
// writer, and a half-written read falls back for one poll.
export function writeJson(name, value) {
	mkdirSync(CHAT_DIR, { recursive: true });
	writeFileSync(join(CHAT_DIR, name), JSON.stringify(value));
}

// What the chat window says about the other end: `listening` is a session waiting on
// the next note now; `working` is the last note picked up and not yet answered `--done`.
export function chatStatus(rows = readLog()) {
	const beat = readJson("listener.json", null);
	const read = readJson("cursor.json", { n: 0 }).n;
	const lastNote = rows.findLast((r) => r.from === "player");
	const done = !lastNote || rows.some((r) => r.from === "claude" && r.done && r.n > lastNote.n);
	return {
		listening: !!beat && Date.now() - beat.at < LISTENER_FRESH_MS,
		working: !!lastNote && lastNote.n <= read && !done,
		read,
	};
}

function prune() {
	for (const f of readdirSync(CHAT_DIR)) {
		if (!/^note-.*\.(png|json)$/.test(f)) continue;
		const p = join(CHAT_DIR, f);
		try { if (Date.now() - statSync(p).mtimeMs > KEEP_MS) unlinkSync(p); } catch { /* gone already */ }
	}
}

// ── who may use it ───────────────────────────────────────────────────────────

export function devChatEnabled(env = process.env) {
	return env.NODE_ENV !== "production" && !env.RENDER && !env.CONTENT_READONLY;
}

export function devChatAllowed(req) {
	const a = req.socket?.remoteAddress || "";
	if (a !== "127.0.0.1" && a !== "::1" && a !== "::ffff:127.0.0.1") return false;
	const h = req.headers;
	if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h.host || "")) return false;
	if (h["x-forwarded-for"] || h["forwarded"]) return false;
	if (h["sec-fetch-site"] && h["sec-fetch-site"] !== "same-origin" && h["sec-fetch-site"] !== "none") return false;
	if (h.origin && h.origin !== `http://${h.host}`) return false;
	return req.method === "GET" || !!h.origin;
}

// ── the routes ───────────────────────────────────────────────────────────────

async function readBody(req) {
	const chunks = [];
	let size = 0;
	for await (const c of req) {
		size += c.length;
		if (size > MAX_BYTES) throw new Error("Too large.");
		chunks.push(c);
	}
	return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function saveNote({ text, shot, state }) {
	mkdirSync(CHAT_DIR, { recursive: true });
	prune();
	const id = `note-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 23)}`;
	const row = { from: "player", id, text: String(text || "").slice(0, 8000) };
	const png = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(shot || "");
	if (png) { row.shot = `${id}.png`; writeFileSync(join(CHAT_DIR, row.shot), Buffer.from(png[1], "base64")); }
	if (state && typeof state === "object") { row.state = `${id}.json`; writeFileSync(join(CHAT_DIR, row.state), JSON.stringify(state, null, 2)); }
	if (!row.text.trim() && !row.shot) throw new Error("Nothing to send.");
	appendLog(row);
}

// Returns true when it handled the request.
export async function handleDevChat(req, res) {
	const url = new URL(req.url, "http://x");
	if (!url.pathname.startsWith("/dev/claude/")) return false;
	const send = (code, body, type = "application/json") => {
		res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
		res.end(type === "application/json" ? JSON.stringify(body) : body);
		return true;
	};
	if (!devChatEnabled() || !devChatAllowed(req)) return send(404, { error: "Not found." });
	const path = url.pathname.slice("/dev/claude/".length);
	try {
		if (req.method === "GET" && (path === "client.js" || path === "capture.js"))
			return send(200, await readFile(join(ASSETS, path)), "text/javascript; charset=utf-8");
		if (req.method === "GET" && path === "log") {
			const rows = readLog();
			const since = Number(url.searchParams.get("since")) || 0;
			return send(200, { rows: rows.filter((r) => r.n > since).slice(-200), status: chatStatus(rows) });
		}
		if (req.method === "GET" && /^shot\/note-[\w-]+\.png$/.test(path))
			return send(200, await readFile(join(CHAT_DIR, path.slice(5))), "image/png");
		if (req.method === "POST" && path === "send") {
			saveNote(await readBody(req));
			return send(200, { ok: true });
		}
	} catch (e) {
		return send(e.code === "ENOENT" ? 404 : 400, { error: String(e.message || e) });
	}
	return send(404, { error: "Not found." });
}
