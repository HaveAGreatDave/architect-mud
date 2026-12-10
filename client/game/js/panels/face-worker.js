// A PERSON'S OWN FACE CELL, PAINTED OFF THE PAGE.
//
// gl/actors.js asks for a face when somebody near enough has a look of their own (gl/room-people.js
// streetLook `face.own`): the atlas's layout with the close-up figure's brows, mouth, facial hair, smile and
// soft eye (face-masks.js paintFaceMasks, `own`), or the drawn face that matches (face-art.js). A face is 50 to 190 ms to paint, so it's painted here
// and handed back as a half-size cell (OWN_CELL), its rows bottom up to go straight into the texture.

import { paintFaceMasks } from './face-masks.js';
import { FACE_LAYOUTS, FACE_ATLAS } from './actor-faces.js';
import { FACE_ART, faceArtFor, decodePngAsync } from './face-art.js';

// The drawn faces (face-art.js), read once; null until then, false if they won't load.
let art = null;
const artReady = (async () => {
  try { const r = await fetch(new URL('../../' + FACE_ART.src, import.meta.url)); art = await decodePngAsync(new Uint8Array(await r.arrayBuffer())); }
  catch { art = false; }
})();

const CW = FACE_ATLAS.cellW / 2, CH = FACE_ATLAS.cellH / 2;

self.onmessage = async (e) => {
  const { key, layout, own, ink } = e.data;
  try {
    // a drawn face where one matches this person's own, else the painter's
    const j = faceArtFor(own);
    if (j >= 0) await artReady;
    let m, W = FACE_ATLAS.cellW, stride = W;
    if (j >= 0 && art) { m = art.px.subarray(j * W * 4); stride = art.w; }
    else { const L = FACE_LAYOUTS[layout] || FACE_LAYOUTS[0]; m = paintFaceMasks({ ...L, own, seed: L.seed + ((own && own.seed) | 0) }, { ink: !!ink }); }
    const out = new Uint8Array(CW * CH * 4);
    for (let y = 0; y < CH; y++) {
      for (let x = 0; x < CW; x++) {
        const a = (y * 2 * stride + x * 2) * 4, o = ((CH - 1 - y) * CW + x) * 4, S = stride * 4;
        for (let c = 0; c < 4; c++) out[o + c] = (m[a + c] + m[a + 4 + c] + m[a + S + c] + m[a + S + 4 + c] + 2) >> 2;
      }
    }
    self.postMessage({ key, cell: out }, [out.buffer]);
  } catch (err) {
    self.postMessage({ key, error: String(err && err.message || err) });
  }
};
