// DRAWN FACES: HAND-DRAWN FACE MASKS FOR A PERSON'S OWN FACE.
//
// Seven faces drawn by hand over the painter's own sheet (tools/modelshop/face-art/drawn-faces.png), each fitted
// to the face box by its eyes and mouth and split into the atlas's four masks (actor-faces.js: shade, hair, lip,
// 1 - eye) by scripts/shapes/face-art.mjs --write, into client/game/assets/face-art.png: seven cells of
// FACE_ATLAS.cellW x cellH, side by side, row 0 at the top. The colours stay each person's, as the atlas's do.
//
// face-worker.js hands somebody one of these in place of a painted face when their own facial hair or soft face
// matches a drawing (faceArtFor), and paints the rest as before. No DOM: the PNG is read with
// DecompressionStream, since a canvas premultiplies and the alpha here is a mask.

export const FACE_ART = {
  src: 'assets/face-art.png',
  // what each cell is, in order
  cells: ['full', 'moustache', 'goatee', 'trimmed', 'stubble', 'soft', 'softLined'],
};

// The drawn face for a person's own face (gl/room-people.js ownFace), or -1 to paint it.
export function faceArtFor(own) {
  if (!own) return -1;
  const A = own.beardA || [], seed = own.seed | 0;
  if (own.soft) return seed & 1 ? 6 : 5;
  if (A[0] && A[1]) return seed & 1 ? 0 : 3;
  if (A[1] && A[2]) return 2;
  if (A[2] && !A[0] && !A[1]) return 1;
  if (!A.some((v) => v) && (own.stubble || 0) >= 0.9) return 4;
  return -1;
}

// The drawn face for one of the atlas's layouts (actor-faces.js FACE_LAYOUTS, index i), or -1 to paint it: a full
// beard takes the full or the trimmed one, stubble the stubble one, a face with makeup one of the two women's.
// A clean-shaven face without makeup has no drawing. The colours, and age's grey in the hair, stay the shader's.
export function faceArtForLayout(L, i) {
  if (L.beard >= 2) return i & 1 ? 3 : 0;
  if (L.beard === 1) return 4;
  if (L.makeup) return i & 1 ? 6 : 5;
  return -1;
}

// A PNG's pixels as RGBA bytes (8-bit RGB or RGBA, any filter). `inflate` is zlib's inflate on bytes: Node's
// inflateSync in the gate, DecompressionStream('deflate') in the browser (decodePngAsync).
export function decodePng(bytes, inflate) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), txt = (o) => String.fromCharCode(...bytes.subarray(o, o + 4));
  let o = 8, w = 0, h = 0, type = 0, size = 0;
  const idat = [];
  while (o < bytes.length) {
    const len = dv.getUint32(o), t = txt(o + 4), d = bytes.subarray(o + 8, o + 8 + len);
    if (t === 'IHDR') { w = dv.getUint32(o + 8); h = dv.getUint32(o + 12); type = d[9]; }
    else if (t === 'IDAT') { idat.push(d); size += d.length; }
    else if (t === 'IEND') break;
    o += 12 + len;
  }
  const z = new Uint8Array(size);
  let at = 0;
  for (const d of idat) { z.set(d, at); at += d.length; }
  return unfilter(inflate(z), w, h, type === 6 ? 4 : 3);
}
export async function decodePngAsync(bytes) {
  const inflate = async (z) => new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  let raw = null;
  decodePng(bytes, (z) => { raw = z; return new Uint8Array(0); });   // gather the stream, then inflate it here
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const w = dv.getUint32(16), h = dv.getUint32(20), ch = bytes[25] === 6 ? 4 : 3;
  return unfilter(await inflate(raw), w, h, ch);
}
function unfilter(raw, w, h, ch) {
  if (!raw.length) return { w, h, px: new Uint8Array(w * h * 4) };
  const st = w * ch, px = new Uint8Array(h * st);
  for (let y = 0, p = 0; y < h; y++) {
    const f = raw[p++];
    for (let x = 0; x < st; x++, p++) {
      const a = x >= ch ? px[y * st + x - ch] : 0, b = y ? px[(y - 1) * st + x] : 0, c = x >= ch && y ? px[(y - 1) * st + x - ch] : 0;
      const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
      px[y * st + x] = (raw[p] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255;
    }
  }
  if (ch === 4) return { w, h, px };
  const out = new Uint8Array(w * h * 4);
  for (let i = 0, j = 0; i < px.length; i += 3, j += 4) { out[j] = px[i]; out[j + 1] = px[i + 1]; out[j + 2] = px[i + 2]; out[j + 3] = 255; }
  return { w, h, px: out };
}
