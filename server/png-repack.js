// A PICTURE UNPACKED, SO BROTLI CAN PACK IT INSTEAD.
//
// A PNG's own compression looks back 32 KB. The face atlas is 32 faces off one painter, so most of it repeats, but a
// row is 8 KB and the next face down is megabytes away. Brotli sees the whole picture: the inked atlas goes from
// 858 KB to about 350, with every pixel the same. So the build step (static-assets.js buildAsset, `best`) rewrites a
// picture as a PNG that isn't compressed and sends that brotli'd, like the code. It's still an ordinary PNG, and the
// file in the repo doesn't change. Only the build step does it: it's far too slow for a running server.
import { deflateSync, inflateSync } from "node:zlib";

const SIGN = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = ~0; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return ~c >>> 0; };
function chunk(type, data) {
	const out = Buffer.alloc(data.length + 12);
	out.writeUInt32BE(data.length, 0);
	out.write(type, 4, "latin1");
	data.copy(out, 8);
	out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
	return out;
}
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };   // by PNG colour type

/**
 * The same picture as uncompressed PNGs, for the caller to compress and keep the smaller: one with the rows filtered as
 * they were, and one with no filter, which suits a picture that repeats. [] for a PNG this doesn't read (interlaced,
 * not 8 bits a channel, or not a PNG).
 */
export function unpackedPngs(png) {
	if (!png.subarray(0, 8).equals(SIGN)) return [];
	const before = [], idat = [], after = [];
	let head = null;
	for (let o = 8; o < png.length;) {
		const len = png.readUInt32BE(o), type = png.toString("latin1", o + 4, o + 8), end = o + 12 + len;
		if (type === "IHDR") head = png.subarray(o + 8, o + 8 + len);
		if (type === "IDAT") idat.push(png.subarray(o + 8, o + 8 + len));
		else (idat.length ? after : before).push(png.subarray(o, end));
		o = end;
	}
	if (!head || !idat.length || head[8] !== 8 || head[12] !== 0 || !CHANNELS[head[9]]) return [];
	const bpp = CHANNELS[head[9]], stride = head.readUInt32BE(0) * bpp, h = head.readUInt32BE(4);
	const rows = inflateSync(Buffer.concat(idat));
	if (rows.length !== (stride + 1) * h) return [];
	const wrap = (bytes) => Buffer.concat([SIGN, ...before, chunk("IDAT", deflateSync(bytes, { level: 0 })), ...after]);
	return [wrap(rows), wrap(unfiltered(rows, stride, h, bpp))];
}

// Every row's filter undone, and marked as having none.
function unfiltered(rows, stride, h, bpp) {
	const out = Buffer.alloc(rows.length), row = stride + 1;
	for (let y = 0; y < h; y++) {
		const f = rows[y * row], at = y * row + 1, up = at - row;
		for (let x = 0; x < stride; x++) {
			const a = x >= bpp ? out[at + x - bpp] : 0, b = y ? out[up + x] : 0;
			let p = 0;
			if (f === 1) p = a;
			else if (f === 2) p = b;
			else if (f === 3) p = (a + b) >> 1;
			else if (f === 4) {
				const c = x >= bpp && y ? out[up + x - bpp] : 0, q = a + b - c;
				const pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
				p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
			}
			out[at + x] = rows[at + x] + p;
		}
	}
	return out;
}
