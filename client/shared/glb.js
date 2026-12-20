// GLB AND OBJ, READ TO TRIANGLES: a list of [x, y, z] points, three to a triangle, in the file's own
// y-up metres. One reader for the Modelshop's Reference page and the body fit (scripts/shapes/body-fit.mjs).
// No DOM: it runs in Node and the browser alike.

// GLB: the JSON chunk and the BIN chunk, every mesh primitive's POSITION and indices, placed by the
// node tree. Draco and meshopt compression are not read; the runner writes plain GLB.
export function parseGLB(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB file');
  let off = 12, json = null, bin = null;
  while (off < buf.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    const body = buf.slice(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === 0x004e4942) bin = body;
    off += 8 + len;
  }
  if (!json) throw new Error('GLB has no JSON chunk');
  const used = json.extensionsRequired || [];
  if (used.length) throw new Error('GLB needs ' + used.join(', ') + ', which this page does not read');
  const view = (i) => {
    const bv = json.bufferViews[i];
    return { off: bv.byteOffset || 0, stride: bv.byteStride || 0 };
  };
  const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const read = (ai) => {
    const a = json.accessors[ai], v = view(a.bufferView), n = SIZE[a.type];
    const ct = a.componentType;
    const bytes = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }[ct];
    const stride = v.stride || bytes * n, base = v.off + (a.byteOffset || 0);
    const d = new DataView(bin), out = new Array(a.count * n);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) {
      const p = base + i * stride + k * bytes;
      out[i * n + k] = ct === 5126 ? d.getFloat32(p, true) : ct === 5125 ? d.getUint32(p, true)
        : ct === 5123 ? d.getUint16(p, true) : ct === 5121 ? d.getUint8(p) : ct === 5122 ? d.getInt16(p, true) : d.getInt8(p);
    }
    return out;
  };
  const tris = [];
  const meshTris = (mi, M) => {
    for (const prim of json.meshes[mi].primitives) {
      if (prim.mode != null && prim.mode !== 4) continue;
      const P = read(prim.attributes.POSITION);
      const idx = prim.indices != null ? read(prim.indices) : [...Array(P.length / 3).keys()];
      for (const i of idx) tris.push(xf(M, P[i * 3], P[i * 3 + 1], P[i * 3 + 2]));
    }
  };
  const walk = (ni, parent) => {
    const n = json.nodes[ni], M = mul(parent, local(n));
    if (n.mesh != null) meshTris(n.mesh, M);
    for (const c of n.children || []) walk(c, M);
  };
  const scene = json.scenes ? json.scenes[json.scene || 0] : null;
  if (scene) for (const ni of scene.nodes) walk(ni, ID);
  else json.meshes.forEach((_, mi) => meshTris(mi, ID));
  return tris;
}

const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function mul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}
function local(n) {
  if (n.matrix) return n.matrix;
  const [tx, ty, tz] = n.translation || [0, 0, 0], [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
    2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}
const xf = (M, x, y, z) => [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];

export function parseOBJ(text) {
  const v = [], tris = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().split(/\s+/);
    if (t[0] === 'v') v.push([+t[1], +t[2], +t[3]]);
    else if (t[0] === 'f') {
      const ix = t.slice(1).map((s) => { const i = parseInt(s, 10); return i < 0 ? v.length + i : i - 1; });
      for (let i = 1; i + 1 < ix.length; i++) tris.push(v[ix[0]], v[ix[i]], v[ix[i + 1]]);
    }
  }
  return tris;
}
