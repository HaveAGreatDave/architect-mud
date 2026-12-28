// A ROOM IN CHUNKS, SO WHAT'S OUT OF VIEW ISN'T DRAWN (gl/interiors.js draws the runs; docs/proposals/glass-120.md).
//
// A room went to the GPU as a few buffers by material, each drawn whole: the Clone Facility's vat hall is about
// 650,000 triangles in a handful of draws, and the half of it behind you cost what the half in front did (6.4 ms of
// GPU a frame on the rooms, 2026-12-10). A large opaque part's triangles are put in order by the cell of a coarse
// grid over the part (up to ROOM_CHUNK.cells a side, by each triangle's centre), so each cell is one run of the
// buffer, and each run keeps its box in the room's frame, from its own vertices, so a triangle that crosses a
// cell's edge is still inside its run's box. Order inside an opaque part changes no pixel.
//
// ⚠ PURE, AND RUN IN THE ROOM MESH WORKER (room-mesh-worker.js, 2026-12-12). On the page it was up to 133 ms in one
// frame for the Solenne's lobby (212,000 vertices), with a new 10 MB array behind it for the collector. The worker
// sorts each part it builds and sends the sorted data as the batch's own, with the runs' boxes (`batch.runs`); a batch
// built on the page is sorted as it's uploaded. The worker measures the mirrors before it sorts: measureMirrors keeps
// the first twelve mirror planes in the order it meets them.
import { STRIDE } from './ballpark-mesh.js';

// WHOSE EACH VERTEX IS, so one piece can be bent without the wall behind it (gl/warp-glsl.js). buildRoom notes the stretch
// of each batch a piece drew (`batch.own`, [[first, count, number]]), and a sort carries it with the vertices. By where it
// stood wouldn't do: three pieces in four had a bit of wall, skirting or the piece beside them inside their box
// (measured over content's rooms, 2026-12-26). A number is off the piece's id, or the one it's stood on's, so what's on a
// table goes with it, and a mesh built without some of the pieces (hideMesh) gives the rest the same.
export function pieceNo(L, p) {
  let q = p; for (let i = 0; i < 4 && q.on != null; i++) { const b = (L?.placed || []).find((x) => String(x.id) === String(q.on)); if (!b) break; q = b; }
  let h = 2166136261; for (const c of String(q.id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; h = Math.imul(h, 3266489917); h ^= h >>> 16;
  return 1 + (h >>> 0) % 65535;
}
// a number a vertex (Uint16Array, 0 for the room itself), or null when no piece is in the batch
export function ownOf(batch) {
  const o = batch?.own;
  if (!o || !o.length) return null;
  if (o instanceof Uint16Array) return o;
  const out = new Uint16Array(batch.n);
  for (const [at, n, no] of o) out.fill(no, at, at + n);
  return out;
}

export const ROOM_CHUNK = { on: true, min: 6000, cells: 4, worker: true };

// { data (the batch's vertices in run order), ranges: [{ first, n, box }], own (ownOf, in the same order) } for a batch big enough to cut, or null
export function chunkBatch(batch, min = ROOM_CHUNK.min, N = ROOM_CHUNK.cells) {
  const n = batch.n, T = (n / 3) | 0, d = batch.data;
  if (n < min) return null;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) { const x = d[v * STRIDE + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  const ext = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], big = Math.max(ext[0], ext[1], ext[2]);
  if (!(big > 0)) return null;
  const cells = ext.map((e) => Math.max(1, Math.min(N, Math.round((e / big) * N))));
  if (cells[0] * cells[1] * cells[2] < 2) return null;
  const cid = new Int32Array(T), count = new Int32Array(cells[0] * cells[1] * cells[2]);
  for (let t = 0; t < T; t++) {
    let id = 0;
    for (let k = 2; k >= 0; k--) {
      const o = t * 3 * STRIDE + k, c = (d[o] + d[o + STRIDE] + d[o + 2 * STRIDE]) / 3;
      const i = Math.min(cells[k] - 1, Math.max(0, Math.floor(((c - lo[k]) / (ext[k] || 1)) * cells[k])));
      id = id * cells[k] + i;
    }
    cid[t] = id; count[id]++;
  }
  const at = new Int32Array(count.length);
  for (let i = 1; i < count.length; i++) at[i] = at[i - 1] + count[i - 1];
  const out = new Float32Array(n * STRIDE), put = at.slice(), was = ownOf(batch), own = was ? new Uint16Array(n) : null;
  for (let t = 0; t < T; t++) {
    const to = put[cid[t]]++ * 3;
    out.set(d.subarray(t * 3 * STRIDE, (t + 1) * 3 * STRIDE), to * STRIDE);
    if (own) for (let k = 0; k < 3; k++) own[to + k] = was[t * 3 + k];
  }
  // anything past the last whole triangle stays where it was, after every run
  if (T * 3 < n) { out.set(d.subarray(T * 3 * STRIDE, n * STRIDE), T * 3 * STRIDE); if (own) own.set(was.subarray(T * 3), T * 3); }
  const ranges = [];
  for (let i = 0; i < count.length; i++) {
    if (!count[i]) continue;
    const first = at[i] * 3, cnt = count[i] * 3, b = [Infinity, Infinity, -Infinity, -Infinity, Infinity, -Infinity];
    for (let v = first; v < first + cnt; v++) {
      const o = v * STRIDE, x = out[o], y = out[o + 1], z = out[o + 2];
      if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y; if (z < b[4]) b[4] = z; if (z > b[5]) b[5] = z;
    }
    ranges.push({ first, n: cnt, box: b });
  }
  if (T * 3 < n) ranges.push({ first: T * 3, n: n - T * 3, box: null });
  return { data: out, ranges, own };
}
