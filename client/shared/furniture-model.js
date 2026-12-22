// A FURNITURE MODEL FROM BLENDER (docs/proposals/blender-furniture.md). A piece of furniture modelled in Blender,
// exported as a GLB, converted here to a file under content/furniture_models/ and baked by scripts/furniture/bake.mjs
// into client/shared/furniture-models.js (sizes, for the layout) and furniture-meshes.js (geometry, for ROOM). A
// furniture row draws it with `flags.look.model: '<id>'`; its arche, verbs and spots are the row's as ever.
//
// The model's frame is the piece's own (gl/room-kit.js frame): x across, y up from the floor, z out of its front,
// in metres, centred on its footprint. The piece frame mirrors x (seen from the front, the piece's right is +x, the
// viewer's left), so a GLB's x is turned over on the way in and each triangle's winding with it.
//
// WHAT A MATERIAL BECOMES. A material named for a slot takes the piece's own colour from its seed, so one model comes
// in every colour and wears like everything else in the room: fabric, wood, leather, enamel, plastic, steel ('fabric',
// 'Fabric.001', 'fabric_seat' all count). Any other material keeps its own base colour, as metal, gloss or matte
// from its metallic and roughness. A material that glows (emission, or the name 'lamp') is a light, on the lamp's dimmer.
// Textures and UVs aren't read: a slot's texture (the weave, the grain) is laid on by the face's own direction.
//
// Pure: no DOM, no Node. It runs in the import, the bake, the gates and the room worker alike.

export const FURNITURE_SLOTS = Object.freeze(['fabric', 'wood', 'leather', 'enamel', 'plastic', 'steel']);
export const FURNITURE_SURFS = Object.freeze(['matte', 'satin', 'gloss', 'metal']);
// The most a piece may have. A room holds a dozen pieces, and each is built again whenever the room is.
export const FURNITURE_TRI_BUDGET = 12000;
// A point is kept to half a millimetre (int16 over ±16 m), a normal to 1/127.
const Q = 2000;
export const FURNITURE_ID = /^[a-z][a-z0-9_]{1,40}$/;

const SLOT_RE = new RegExp('^(' + FURNITURE_SLOTS.join('|') + ')(?:[._\\- ].*)?$');
const toSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
const hexOf = (lin) => '#' + lin.map((c) => Math.round(Math.max(0, Math.min(1, toSrgb(Math.max(0, c)))) * 255).toString(16).padStart(2, '0')).join('');

// A GLB material (glb.js parseGLBScene) → a slot entry: { slot } | { rgb, surf } | { lamp }.
export function slotOfMaterial(m) {
  const name = String(m?.name || '').trim().toLowerCase();
  const glow = (m?.emissive || [0, 0, 0]).some((x) => x > 0.02);
  if (glow || /^lamp(?:[._\- ].*)?$/.test(name)) return { lamp: hexOf(glow ? normGlow(m.emissive) : m.rgb || [1, 0.9, 0.7]) };
  const s = SLOT_RE.exec(name);
  if (s) return { slot: s[1] };
  const surf = (m?.metallic ?? 0) >= 0.5 ? 'metal' : (m?.roughness ?? 1) <= 0.3 ? 'gloss' : (m?.roughness ?? 1) <= 0.55 ? 'satin' : 'matte';
  return { rgb: hexOf(m?.rgb || [0.6, 0.6, 0.6]), surf };
}
// a glow's colour at its brightest channel's full strength, so a strong emission is a colour and not white
const normGlow = (e) => { const k = Math.max(...e) || 1; return e.map((x) => x / k); };

// Prims (glb.js parseGLBScene) → a model document. `id` and `name` name it; `source` is the file it came from.
export function furnitureFromScene(prims, { id, name = id, source = '', note } = {}) {
  const errors = [], warnings = [];
  const slots = [], slotKey = new Map(), pos = [], nor = [], tri = [], mat = [];
  for (const pr of prims) {
    const entry = slotOfMaterial(pr.material), key = JSON.stringify(entry);
    if (/^glass/.test(String(pr.material?.name || '').toLowerCase()) || (pr.material?.alpha ?? 1) < 0.99) warnings.push(`${pr.node || 'a part'}: glass and see-through materials draw solid for now`);
    let si = slotKey.get(key);
    if (si == null) { si = slots.length; slots.push(entry); slotKey.set(key, si); }
    const base = pos.length;
    // the piece frame: x turned over
    for (const p of pr.P) pos.push([-p[0], p[1], p[2]]);
    for (let i = 0; i < pr.P.length; i++) nor.push(pr.N ? [-pr.N[i][0], pr.N[i][1], pr.N[i][2]] : null);
    for (let i = 0; i + 2 < pr.idx.length; i += 3) {
      // the mirror turns the winding over; so does a node scaled through itself (pr.flip)
      const a = base + pr.idx[i], b = base + pr.idx[i + 1], c = base + pr.idx[i + 2];
      tri.push(pr.flip ? [a, b, c] : [a, c, b]);
      mat.push(si);
    }
  }
  if (!tri.length) errors.push('the file has no triangles');
  // a vertex with no normal takes its triangles' (the file had none: flat shading from the faces)
  const acc = nor.map((n) => (n ? null : [0, 0, 0]));
  for (const [a, b, c] of tri) {
    if (!acc[a] && !acc[b] && !acc[c]) continue;
    const n = faceNormal(pos[a], pos[b], pos[c]);
    for (const v of [a, b, c]) if (acc[v]) for (let k = 0; k < 3; k++) acc[v][k] += n[k];
  }
  for (let i = 0; i < nor.length; i++) if (acc[i]) nor[i] = unit(acc[i]);
  // drop triangles with no area: they draw nothing and a normal can't be had off them
  const keep = tri.map(([a, b, c]) => Math.hypot(...cross(sub(pos[b], pos[a]), sub(pos[c], pos[a]))) > 1e-10);
  const T = tri.filter((_, i) => keep[i]), M = mat.filter((_, i) => keep[i]);
  if (T.length > FURNITURE_TRI_BUDGET) errors.push(`${T.length} triangles, over the budget of ${FURNITURE_TRI_BUDGET}: decimate it in Blender`);
  if (pos.length > 65535) errors.push(`${pos.length} vertices, over 65535`);
  // centred on its footprint, standing on the floor
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const t of T) for (const v of t) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[v][k]); hi[k] = Math.max(hi[k], pos[v][k]); }
  const mid = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  const dims = [hi[0] - lo[0], hi[2] - lo[2], hi[1] - lo[1]].map((x) => +x.toFixed(3));
  if (T.length && (dims.some((x) => !(x > 0.005)) || dims.some((x) => x > 16))) errors.push(`its size ${dims.join(' x ')} m is out of range: model in metres, 5 mm to 16 m`);
  // only the vertices the kept triangles use, in order
  const remap = new Map(), P = [], N = [];
  const vi = (v) => { let j = remap.get(v); if (j == null) { j = P.length; remap.set(v, j); P.push(sub(pos[v], mid)); N.push(nor[v]); } return j; };
  const TT = T.map(([a, b, c]) => [vi(a), vi(b), vi(c)]);
  const doc = {
    id, name, ...(note ? { note } : {}), source, dims, tris: TT.length, verts: P.length, slots,
    pos: b64(new Int16Array(P.flat().map((x) => Math.round(x * Q)))),
    nor: b64(new Int8Array(N.flat().map((x) => Math.round(x * 127)))),
    tri: b64(new Uint16Array(TT.flat())),
    mat: b64(new Uint8Array(M)),
  };
  return { doc, errors, warnings };
}

// A model document checked as the bake reads it. `file` names it in messages.
export function validateFurniture(doc, file = '<furniture>') {
  const errors = [], e = (m) => errors.push(file + ': ' + m);
  if (!doc || typeof doc !== 'object') return { errors: [file + ': not an object'] };
  if (!FURNITURE_ID.test(doc.id || '')) e('id must be lower case letters, digits and _ (2 to 41)');
  if (typeof doc.name !== 'string' || !doc.name.trim()) e('needs a name');
  if (!Array.isArray(doc.dims) || doc.dims.length !== 3 || !doc.dims.every((x) => Number.isFinite(x) && x > 0)) e('dims must be [w, d, h] in metres');
  if (!Array.isArray(doc.slots) || !doc.slots.length || doc.slots.length > 255) e('slots must be a list of 1 to 255');
  else for (const s of doc.slots) {
    const ok = s && ((FURNITURE_SLOTS.includes(s.slot) && Object.keys(s).length === 1)
      || (/^#[0-9a-f]{6}$/i.test(s.rgb || '') && FURNITURE_SURFS.includes(s.surf) && Object.keys(s).length === 2)
      || (/^#[0-9a-f]{6}$/i.test(s.lamp || '') && Object.keys(s).length === 1));
    if (!ok) e('slot ' + JSON.stringify(s) + ' is none of { slot }, { rgb, surf } or { lamp }');
  }
  if (!errors.length) {
    try {
      const m = decodeFurniture(doc);
      if (m.tri.length / 3 !== doc.tris) e(`tris says ${doc.tris}, the data has ${m.tri.length / 3}`);
      if (m.pos.length / 3 !== doc.verts || m.nor.length !== m.pos.length) e('pos, nor and verts disagree');
      if (m.mat.length !== doc.tris) e('mat has one entry a triangle');
      if (doc.tris > FURNITURE_TRI_BUDGET) e(`${doc.tris} triangles, over the budget of ${FURNITURE_TRI_BUDGET}`);
      for (const i of m.tri) if (i >= doc.verts) { e('a triangle names a vertex past the end'); break; }
      for (const s of m.mat) if (s >= doc.slots.length) { e('a triangle names a slot past the end'); break; }
    } catch (err) { e('its data does not decode: ' + err.message); }
  }
  return { errors };
}

// The document's arrays, decoded once each: pos (metres) and nor (unit) as Float32Array, tri Uint16Array, mat Uint8Array.
const decoded = new WeakMap();
export function decodeFurniture(doc) {
  let m = decoded.get(doc);
  if (m) return m;
  const pos = new Float32Array(new Int16Array(unb64(doc.pos).buffer)).map((x) => x / Q);
  const nor = new Float32Array(new Int8Array(unb64(doc.nor).buffer)).map((x) => x / 127);
  m = { pos, nor, tri: new Uint16Array(unb64(doc.tri).buffer), mat: unb64(doc.mat) };
  decoded.set(doc, m);
  return m;
}

function b64(arr) {
  const u = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
// copied into a fresh, aligned buffer, so an Int16Array or a Uint16Array can be laid over it
function unb64(s) {
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const faceNormal = (a, b, c) => unit(cross(sub(b, a), sub(c, a)));
