// Ctrl+R screen recordings, dev only. The client records the tab with
// MediaRecorder (WebM) and POSTs it here; ffmpeg turns it into an MP4 under
// recordings/. Off in production and refused from anywhere but this machine,
// since it writes files and runs a process.
import { createWriteStream } from "fs";
import { mkdir, unlink } from "fs/promises";
import { spawn } from "child_process";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { pipeline } from "stream/promises";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "recordings");
const MAX_BYTES = 4 * 1024 * 1024 * 1024;

function isLocal(req) {
	const a = req.socket.remoteAddress || "";
	return a === "127.0.0.1" || a === "::1" || a === "::ffff:127.0.0.1";
}

export function devRecordEnabled() {
	return process.env.NODE_ENV !== "production";
}

function stamp() {
	return new Date().toISOString().replace(/[:.]/g, "-").replace("T", "_").slice(0, 19);
}

// The height the client asked for (Settings -> Recording); the width follows the take's aspect.
const HEIGHTS = new Set([720, 1080, 2160]);

function ffmpeg(input, output, h) {
	return new Promise((resolve, reject) => {
		const p = spawn("ffmpeg", [
			"-y", "-loglevel", "error", "-i", input,
			"-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
			"-vf", h ? `scale=-2:${h}:flags=lanczos` : "scale=trunc(iw/2)*2:trunc(ih/2)*2",
			"-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", output,
		], { windowsHide: true });
		let err = "";
		p.stderr.on("data", d => { err += d; });
		p.on("error", reject);
		p.on("close", code => code === 0 ? resolve() : reject(new Error(err.trim() || `ffmpeg exited ${code}`)));
	});
}

// Returns true when it handled the request.
export async function handleDevRecord(req, res) {
	const url = new URL(req.url, "http://x");
	if (url.pathname !== "/dev/record") return false;
	const h = Number(url.searchParams.get("h"));
	const send = (code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
	if (!devRecordEnabled() || !isLocal(req)) { send(404, { error: "Not found." }); return true; }
	if (req.method !== "POST") { send(405, { error: "POST only." }); return true; }
	if (Number(req.headers["content-length"] || 0) > MAX_BYTES) { send(413, { error: "Too large." }); return true; }

	await mkdir(ROOT, { recursive: true });
	const base = join(ROOT, `architect_${stamp()}`);
	const webm = base + ".webm", mp4 = base + ".mp4";
	try {
		await pipeline(req, createWriteStream(webm));
		await ffmpeg(webm, mp4, HEIGHTS.has(h) ? h : 0);
		await unlink(webm).catch(() => {});
		send(200, { file: mp4 });
	} catch (e) {
		// Keep the WebM if ffmpeg failed, so the take isn't lost.
		send(500, { error: String(e.message || e), kept: webm });
	}
	return true;
}
