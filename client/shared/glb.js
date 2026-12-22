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

// GLB READ AS A SCENE, for the furniture import (client/shared/furniture-model.js): every triangle primitive with
// its node's name, its material (name, base colour, metal, roughness, glow), its points and normals placed by the
// node tree, and its indices. Points stay in the file's own y-up metres. A normal is placed by the inverse transpose
// of its node's matrix, so a scaled part keeps its shading; a primitive with no normals has `N` null.
// Material extensions (KHR_materials_*, KHR_texture_transform) are only colour and are passed over; a compressed
// file is refused, because its points aren't in the buffer.
export function parseGLBScene(buf) {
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
  const packed = (json.extensionsRequired || []).filter((e) => /draco|meshopt|quantization/i.test(e));
  if (packed.length) throw new Error('the GLB is compressed (' + packed.join(', ') + '): export it again with compression off');
  const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }, BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
  const d = bin ? new DataView(bin) : null;
  const read = (ai) => {
    const a = json.accessors[ai], n = SIZE[a.type], ct = a.componentType, bytes = BYTES[ct];
    const out = new Array(a.count * n);
    if (a.bufferView == null) return out.fill(0);
    const bv = json.bufferViews[a.bufferView], stride = bv.byteStride || bytes * n, base = (bv.byteOffset || 0) + (a.byteOffset || 0);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) {
      const p = base + i * stride + k * bytes;
      let v = ct === 5126 ? d.getFloat32(p, true) : ct === 5125 ? d.getUint32(p, true) : ct === 5123 ? d.getUint16(p, true)
        : ct === 5121 ? d.getUint8(p) : ct === 5122 ? d.getInt16(p, true) : d.getInt8(p);
      // a normalised integer (a quantised normal) is read back to -1..1
      if (a.normalized && ct !== 5126) v = ct === 5121 ? v / 255 : ct === 5123 ? v / 65535 : ct === 5120 ? Math.max(-1, v / 127) : Math.max(-1, v / 32767);
      out[i * n + k] = v;
    }
    return out;
  };
  const matOf = (mi) => {
    const m = mi != null ? json.materials?.[mi] : null;
    if (!m) return { name: '', rgb: [0.6, 0.6, 0.6], metallic: 0, roughness: 0.8, emissive: [0, 0, 0] };
    const pbr = m.pbrMetallicRoughness || {}, bc = pbr.baseColorFactor || [1, 1, 1, 1];
    const k = Number(m.extensions?.KHR_materials_emissive_strength?.emissiveStrength) || 1;
    return {
      name: m.name || '', rgb: bc.slice(0, 3), alpha: bc[3] ?? 1,
      metallic: pbr.metallicFactor ?? 1, roughness: pbr.roughnessFactor ?? 1,
      emissive: (m.emissiveFactor || [0, 0, 0]).map((x) => x * k),
    };
  };
  const prims = [];
  const meshPrims = (mi, M, name) => {
    const Nm = normalMatrix(M);
    for (const prim of json.meshes[mi].primitives) {
      if (prim.mode != null && prim.mode !== 4) continue;
      const P0 = read(prim.attributes.POSITION), N0 = prim.attributes.NORMAL != null ? read(prim.attributes.NORMAL) : null;
      const P = [], N = N0 ? [] : null;
      for (let i = 0; i < P0.length; i += 3) {
        P.push(xf(M, P0[i], P0[i + 1], P0[i + 2]));
        if (N0) {
          const x = N0[i], y = N0[i + 1], z = N0[i + 2], n = [Nm[0] * x + Nm[3] * y + Nm[6] * z, Nm[1] * x + Nm[4] * y + Nm[7] * z, Nm[2] * x + Nm[5] * y + Nm[8] * z];
          const l = Math.hypot(...n) || 1;
          N.push([n[0] / l, n[1] / l, n[2] / l]);
        }
      }
      const idx = prim.indices != null ? read(prim.indices) : [...Array(P.length).keys()];
      prims.push({ node: name, material: matOf(prim.material), P, N, idx, flip: det3(M) < 0 });
    }
  };
  const walk = (ni, parent) => {
    const n = json.nodes[ni], M = mul(parent, local(n));
    if (n.mesh != null) meshPrims(n.mesh, M, n.name || json.meshes[n.mesh].name || '');
    for (const c of n.children || []) walk(c, M);
  };
  const scene = json.scenes ? json.scenes[json.scene || 0] : null;
  if (scene) for (const ni of scene.nodes) walk(ni, ID);
  else json.meshes.forEach((m, mi) => meshPrims(mi, ID, m.name || ''));
  return prims;
}
// the upper 3x3 of a column-major 4x4, inverted and transposed, column-major
function normalMatrix(M) {
  const a = M[0], b = M[1], c = M[2], d = M[4], e = M[5], f = M[6], g = M[8], h = M[9], i = M[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C || 1;
  // the cofactor matrix over the determinant is the inverse transpose
  return [A / det, B / det, C / det, -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det, (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det];
}
const det3 = (M) => M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
