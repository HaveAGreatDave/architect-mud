// retain — groups of records kept on the GPU, for the layers whose records are camera-independent
// (Stage 3 phase 4 of docs/proposals/glass-headroom.md).
//
// A group is an array of records its producer promises not to change while it keeps handing the same
// array back. Its vertices are written once into a buffer of its own and drawn from there for as long
// as the group keeps arriving. gl/solids.js has its own copy of this (`retain`), written first; this
// one is the general form for the sprite, stroke and decal layers.
//
// Groups are placed end to end. A full buffer keeps every group seen in the last KEEP frames (not just
// this frame's: a turn brings a new set of tiles into view every frame, and rebuilding from this frame
// alone rebuilt every frame) and grows to twice that if they don't fit.
//
// ⚠ EXCEPT ON A FRAME THAT RE-KEYED THE WINDOW. A recentre hands every group back under a new key (its
// records moved with the window), so the groups of the last KEEP frames are dead and are never asked
// for again. Kept, a rebuild wrote them a second time beside the live set and doubled the buffer. When
// fewer than a quarter of a frame's groups are already here (STALE_HIT), a rebuild keeps only this
// frame's. Only this frame's groups are ever drawn, so the picture can't change; a group that does come
// back is written again.
import { makeVertexStream } from './stream.js';

const KEEP = 120;
export const STALE_HIT = 0.25;
// ⚠ AND BY THE CLOCK, NOT ONLY BY FRAMES (RENDER_TUNE.retainMs; 0 = frames alone, as it was). A frame here is a build, and
// on the build worker those come 3 to 5 a second, so "the last 120 frames" was half a minute of dead groups: the solids'
// arena reached 500 MB on one bench walk and a rebuild copied 278 MB in a frame (glass-120.md, 2026-12-15).
// ⚠ AND THE CLOCK STOPS WHILE A CITY IS HELD (`held`, ms; gl/world.js cityHeld). Inside on the painted faces nothing asks for
// the street's groups, so after `ms` they were forgotten, and the step out onto a balcony wrote them all again (2026-12-23).
// `warm`: a hidden frame that takes a few tiles at a time (windshield.js warmWindshield) finds none of its groups here, which
// isn't a window re-keyed (STALE_HIT), so what the last ones placed stays.
export const RETAIN_TUNE = { ms: 3000, reuse: 1, held: 0, warm: false };
export const retainNow = () => performance.now() - RETAIN_TUNE.held;
export const tooOld = (t, at) => RETAIN_TUNE.ms > 0 && t - at > RETAIN_TUNE.ms;

/**
 * @param {WebGL2RenderingContext} gl
 * @param {number} stride   floats a vertex, as the layer's own stream
 * @param {Array} attrs     the layer's attribute list, recorded into this arena's own VAO
 */
export function createArena(gl, stride, attrs, floor = 1 << 15) {
  const vao = gl.createVertexArray();
  const stream = makeVertexStream(gl, vao, stride, attrs, floor);
  // ⚠ NO CPU MIRROR OF THE BUFFER. `room` is the arena's size (on the GPU, reserved); what's placed is written
  // into `stage` and uploaded, and a group already there is never read back, because a rebuild writes every kept
  // group again from its own records. `stage` holds only an append's new groups, and a rebuild's is its own and
  // dropped after. As a full copy at twice the working set it was 24.5 MB of the solids' alone on foot.
  let stage = new Float32Array(floor), room = 0, used = 0, frame = 0;
  const STAGE_KEEP = 1 << 20;   // floats: an append bigger than this stages in a buffer of its own, not kept
  const map = new Map();
  let runs = [], verts = 0, spans = [];

  /**
   * This frame's groups. Each is `{ key, floats, write(d, o) }`: `key` is the identity that says
   * "the same group as last frame" (an object, held by the caller), `floats` how many it writes, and
   * `write` writes them into `d` from `o` and returns the offset after.
   * Returns the vertex runs to draw, in buffer order, neighbours merged.
   */
  function retain(groups) {
    const now = ++frame, clock = retainNow();
    if (!groups || !groups.length) { runs = []; verts = 0; spans = []; return runs; }
    // Placed into `S`, whose float 0 is the arena's float `base`.
    let S = stage, base = 0;
    const place = (g, seen, t = clock) => {
      if (map.has(g.key)) return;
      const at = used, w = g.write(S, at - base) + base;
      map.set(g.key, { at: at / stride, n: (w - at) / stride, seen, t, g });
      used = w;
    };
    let add = 0, hits = 0;
    for (const g of groups) { const e = map.get(g.key); if (e) { e.seen = now; e.t = clock; hits++; } else add += g.floats; }
    if (add) {
      if (used + add > room) {
        const keep = [];
        let need = add;
        const keepFor = hits < groups.length * STALE_HIT && !RETAIN_TUNE.warm ? 1 : KEEP;
        for (const e of map.values()) if (now - e.seen < keepFor && !tooOld(clock, e.t)) { keep.push(e); need += e.n * stride; }
        if (need * 2 > room) room = Math.max(need * 2, room * 2, floor);
        S = new Float32Array(need); base = 0;
        map.clear(); used = 0;
        for (const e of keep) place(e.g, e.seen, e.t);
        for (const g of groups) place(g, now);
        stream.reserve(room);
        stream.write(S, used);
      } else {
        if (add > stage.length) { if (add <= STAGE_KEEP) stage = new Float32Array(Math.max(add, stage.length * 2)); }
        S = add <= stage.length ? stage : new Float32Array(add); base = used;
        const at0 = used;
        for (const g of groups) place(g, now);
        stream.writeAt(S, 0, at0, used - at0);
      }
    }
    spans = [];
    const seenKey = new Set();
    for (const g of groups) { const e = map.get(g.key); if (e && e.n && !seenKey.has(g.key)) { seenKey.add(g.key); spans.push({ at: e.at, n: e.n, g }); } }
    spans.sort((a, b) => a.at - b.at);
    runs = []; verts = 0;
    for (const s of spans) {
      const last = runs.length ? runs[runs.length - 1] : null;
      if (last && last[0] + last[1] === s.at) last[1] += s.n;
      else if (!last || s.at >= last[0] + last[1]) runs.push([s.at, s.n]);
      else continue;   // the same group twice in one frame: drawn once
      verts += s.n;
    }
    return runs;
  }
  // `spans` is this frame's ranges one group each, unmerged, with the group that asked for it: a layer
  // whose groups need their own state per draw (a decal's texture) draws these instead of `runs`.
  // Everything placed is forgotten (the kept casters' new anchor): the next retain writes this frame's groups afresh.
  const reset = () => { map.clear(); used = 0; };
  // ⚠ STREAM.WRITE GROWS ONLY PAST ITS CAPACITY, so `room` is reserved before a rebuild's write: an append then
  // always lands inside what's allocated (writeAt refuses anything past it rather than writing short).
  // The hand-over (glass-120.md phase 5 step 5): an arena made on a packing GL (gl/stream-tape.js makePackGL) hands its
  // stream's writes and what its draw reads; the drawing half's arena takes them. A span's group stays behind (it holds
  // the records): a layer that draws by span hands what it needs of each group itself.
  const hand = () => ({ ops: stream.drain ? stream.drain() : null, runs, verts, spans: spans.map((s) => [s.at, s.n]) });
  const take = (h) => { stream.play(h.ops); runs = h.runs; verts = h.verts; spans = h.spans.map(([at, n]) => ({ at, n, g: null })); };
  return { vao, retain, reset, hand, take, get runs() { return runs; }, get verts() { return verts; }, get spans() { return spans; } };
}
