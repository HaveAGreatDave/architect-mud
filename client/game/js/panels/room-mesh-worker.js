// ROOM'S MESHES, BUILT OFF THE MAIN THREAD, for the rooms baked ahead (room-stage.js `S.ahead`).
// A room's mesh is 40 to 60 ms warm and 160 to 240 ms cold. Baked on the main thread it ran mid-stride as you
// walked into a room, which was the stutter after every doorway. Here it's built from the spec and the pieces
// (the layout is made again on this side, since a layout carries functions) and posted back as data.
// ⚠ ONLY THE FIELDS THE STAGE READS GO BACK (MESH_FIELDS in room-stage.js). buildRoom also returns its kit's
// helpers (quad, box, TB…) and the layout, which can't be posted, and nothing past the build uses them. A new
// field the Stage reads off a mesh goes in that list, or a room baked ahead arrives without it.

import { roomLayout } from '../../../shared/room-layout.js';
import { buildRoom, paintRoomTexture, roomReliefFor } from './gl/room-mesh.js';
import { STRIDE } from './gl/ballpark-mesh.js';
import { chunkBatch } from './gl/room-chunk.js';
import { measureProbe, measureMirrors } from './gl/interiors-probe.js';
import { bakeRoomLight } from './gl/room-bake.js';

// A material's picture (paintRoomTexture) is 5 to 35 ms of 2-D painting; on the page it ran as you turned round
// the room you'd just walked into. Here it's painted on an OffscreenCanvas and sent back as an ImageBitmap.
const offDoc = { createElement: () => new OffscreenCanvas(1, 1) };
// The picture's mean colour, linear, as gl/interiors.js meanColour works it out. Read back here, on this thread: on the
// page the readback waited on Chrome's GPU process, which while shaders compile is busy for seconds, and it was 25 s of
// main thread on a login at the Clone Facility (2026-12-10). Null when it can't, and the page works it out as before.
function meanOf(canvas) {
  try {
    const x = new OffscreenCanvas(4, 4).getContext('2d', { willReadFrequently: true });
    x.drawImage(canvas, 0, 0, 4, 4);
    const px = x.getImageData(0, 0, 4, 4).data, s = [0, 0, 0];
    for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) s[k] += px[i + k];
    return s.map((v) => Math.pow(v / 16 / 255, 2.2));
  } catch { return null; }
}

// (a bake that fails leaves the room its lamps, and never costs it its mesh)
function bakeRoom(m, L) { try { return bakeRoomLight(m, L, L.spec.mood); } catch (err) { console.warn('[room bake]', err && err.message); return null; } }

self.onmessage = ({ data: { id, spec, pieces, opts, fields, texture, seed, chunk, measure } }) => {
  if (texture) {
    // (`lean`: the relief of its joints, gl/room-relief.js, or null for a material with none)
    try { const relief = roomReliefFor(texture), c = paintRoomTexture(offDoc, texture, seed, relief), mean = meanOf(c), lean = relief?.bake() || null, bitmap = c.transferToImageBitmap(); self.postMessage({ id, bitmap, mean, lean }, lean ? [bitmap, lean.buffer] : [bitmap]); }
    catch (err) { self.postMessage({ id, error: String(err?.stack || err) }); }
    return;
  }
  try {
    const L = roomLayout(spec, pieces), m = buildRoom(L, opts);
    const out = {};
    for (const k of fields) if (k in m) out[k] = m[k];
    // a room with a `mood` has its light baked here too, over the whole mesh, before anything's cut or sorted
    if (spec.mood && fields.includes('bake')) out.bake = bakeRoom(m, L);
    // the batches cut to length here, as the page's cache would, so they're moved and not copied
    const move = out.bake ? [out.bake.light.buffer, out.bake.way.buffer] : [];
    for (const b of [out.solid, out.glass, out.screen, out.view, ...(out.textured ? out.textured.values() : [])]) {
      if (!b?.data) continue;
      if (b.data.length > b.n * STRIDE) b.data = b.data.slice(0, b.n * STRIDE);
      move.push(b.data.buffer);
    }
    // `measure`: the room's probe and mirrors (gl/interiors-probe.js) over its solid and textured parts, in the order
    // room-interiors.js `parts` hands them to gl/interiors.js, kept on the solid batch with how many parts it covers;
    // read off the batches' own data, before any sort
    if (measure && out.solid) {
      const solid = [out.solid, ...(out.textured ? out.textured.values() : [])].filter((b) => b && b.n > 0);
      if (solid[0] === out.solid) out.solid.measure = { n: solid.length, probeAt: measureProbe(solid), mirrors: measureMirrors(solid) };
    }
    // `chunk` [min, cells]: the solid and textured parts sorted into runs here (gl/room-chunk.js), their boxes on the batch as `runs`
    if (chunk) for (const b of [out.solid, ...(out.textured ? out.textured.values() : [])]) {
      if (!b?.data) continue;
      const C = chunkBatch(b, chunk[0], chunk[1]);
      // in place of the batch's own data, not beside it: both were kept, which was every room's mesh in memory twice
      if (C) { const i = move.indexOf(b.data.buffer); b.data = C.data; b.runs = C.ranges; if (C.own) { b.own = C.own; move.push(C.own.buffer); } if (i >= 0) move[i] = C.data.buffer; else move.push(C.data.buffer); }
    }
    self.postMessage({ id, mesh: out }, move);
  } catch (err) {
    self.postMessage({ id, error: String(err?.stack || err) });
  }
};
