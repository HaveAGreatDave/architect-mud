// A GLB WRITTEN THE WAY BLENDER'S EXPORTER WRITES ONE: one node and one mesh a part, named, y up, the front toward
// +z (Blender's -Y), materials as pbrMetallicRoughness with the colour linear, normals per vertex. It exists so the
// sample piece (sample.mjs) and the gate (scripts/shapes/furniture.mjs) have a file to import with no Blender here.
// It writes; client/shared/glb.js parseGLBScene reads.
//
// parts: [{ name, material, P: [[x, y, z]], N: [[x, y, z]], idx: [i] }], material an index into
// materials: [{ name, rgb: [r, g, b] linear, metallic, roughness, emissive?: [r, g, b] }].

export function writeGLB(parts, materials) {
  const views = [], accessors = [], chunks = [];
  let len = 0;
  const push = (typed, target, comp, type, count, minmax) => {
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (len % 4)) % 4;
    if (pad) { chunks.push(new Uint8Array(pad)); len += pad; }
    views.push({ buffer: 0, byteOffset: len, byteLength: bytes.length, target });
    chunks.push(bytes); len += bytes.length;
    accessors.push({ bufferView: views.length - 1, componentType: comp, count, type, ...(minmax || {}) });
    return accessors.length - 1;
  };
  const meshes = [], nodes = [];
  for (const p of parts) {
    const P = new Float32Array(p.P.flat()), N = new Float32Array(p.N.flat()), I = new Uint32Array(p.idx);
    const lo = [0, 1, 2].map((k) => Math.min(...p.P.map((v) => v[k]))), hi = [0, 1, 2].map((k) => Math.max(...p.P.map((v) => v[k])));
    const pa = push(P, 34962, 5126, 'VEC3', p.P.length, { min: lo, max: hi });
    const na = push(N, 34962, 5126, 'VEC3', p.N.length);
    const ia = push(I, 34963, 5125, 'SCALAR', p.idx.length);
    meshes.push({ name: p.name, primitives: [{ attributes: { POSITION: pa, NORMAL: na }, indices: ia, material: p.material }] });
    nodes.push({ name: p.name, mesh: meshes.length - 1 });
  }
  const json = {
    asset: { version: '2.0', generator: 'Architect furniture sample (Blender layout)' },
    scene: 0, scenes: [{ name: 'Scene', nodes: nodes.map((_, i) => i) }], nodes, meshes,
    materials: materials.map((m) => ({
      name: m.name, pbrMetallicRoughness: { baseColorFactor: [...m.rgb, 1], metallicFactor: m.metallic ?? 0, roughnessFactor: m.roughness ?? 0.5 },
      ...(m.emissive ? { emissiveFactor: m.emissive } : {}),
    })),
    accessors, bufferViews: views, buffers: [{ byteLength: len }],
  };
  let js = new TextEncoder().encode(JSON.stringify(json));
  const jpad = (4 - (js.length % 4)) % 4;
  if (jpad) { const t = new Uint8Array(js.length + jpad).fill(0x20); t.set(js); js = t; }
  const binPad = (4 - (len % 4)) % 4, binLen = len + binPad;
  const out = new Uint8Array(12 + 8 + js.length + 8 + binLen), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, js.length, true); dv.setUint32(16, 0x4e4f534a, true); out.set(js, 20);
  let o = 20 + js.length;
  dv.setUint32(o, binLen, true); dv.setUint32(o + 4, 0x004e4942, true); o += 8;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out.buffer;
}

// ── shapes, in glTF's frame ───────────────────────────────────────────────────────────────────────────────
// A rounded block: a superellipsoid of half-sizes [a, b, c], squareness e (0.2 boxy, 1 round), at `at`, turned
// `pitch` radians about x (a back cushion leaning back). Normals from its faces, averaged, so it shades round.
export function block(name, material, [a, b, c], at, { e = 0.22, pitch = 0, nu = 24, nv = 14 } = {}) {
  const sp = (w, m) => Math.sign(Math.cos(w)) * Math.pow(Math.abs(Math.cos(w)), m);
  const sq = (w, m) => Math.sign(Math.sin(w)) * Math.pow(Math.abs(Math.sin(w)), m);
  const P = [], idx = [];
  for (let j = 0; j <= nv; j++) {
    const v = -Math.PI / 2 + (j / nv) * Math.PI;
    for (let i = 0; i < nu; i++) {
      const u = (i / nu) * Math.PI * 2;
      P.push([a * sp(v, e) * sp(u, e), b * sq(v, e), c * sp(v, e) * sq(u, e)]);
    }
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const i1 = (i + 1) % nu, A = j * nu + i, B = j * nu + i1, C = (j + 1) * nu + i1, D = (j + 1) * nu + i;
    idx.push(A, D, C, A, C, B);
  }
  return place({ name, material, P, idx }, at, pitch);
}
// A turned leg from r0 at the floor to r1 at the top, `len` long, from `foot` leaning by `lean` [dx, dz] per metre up.
export function leg(name, material, foot, len, r0, r1, lean = [0, 0], n = 12) {
  const P = [], idx = [], N = [];
  const top = [foot[0] + lean[0] * len, foot[1] + len, foot[2] + lean[1] * len];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2, cx = Math.cos(t), cz = Math.sin(t);
    P.push([foot[0] + cx * r0, foot[1], foot[2] + cz * r0], [top[0] + cx * r1, top[1], top[2] + cz * r1]);
    N.push([cx, (r0 - r1) / len, cz], [cx, (r0 - r1) / len, cz]);
  }
  for (let i = 0; i < n; i++) { const a = 2 * i, b = 2 * ((i + 1) % n); idx.push(a, a + 1, b + 1, a, b + 1, b); }
  // the caps, flat
  const cap = (y, c, r, dn) => {
    const base = P.length;
    P.push(c); N.push([0, dn, 0]);
    for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; P.push([c[0] + Math.cos(t) * r, y, c[2] + Math.sin(t) * r]); N.push([0, dn, 0]); }
    for (let i = 0; i < n; i++) { const a = base + 1 + i, b = base + 1 + ((i + 1) % n); if (dn > 0) idx.push(base, b, a); else idx.push(base, a, b); }
  };
  cap(foot[1], foot, r0, -1); cap(top[1], top, r1, 1);
  return { name, material, P, N: N.map(unit), idx };
}
function place(part, at, pitch) {
  const cp = Math.cos(pitch), spn = Math.sin(pitch);
  const rot = ([x, y, z]) => [x, y * cp - z * spn, y * spn + z * cp];
  part.P = part.P.map((p) => { const r = rot(p); return [r[0] + at[0], r[1] + at[1], r[2] + at[2]]; });
  const acc = part.P.map(() => [0, 0, 0]);
  for (let i = 0; i < part.idx.length; i += 3) {
    const [a, b, c] = [part.idx[i], part.idx[i + 1], part.idx[i + 2]], n = cross(sub(part.P[b], part.P[a]), sub(part.P[c], part.P[a]));
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) acc[v][k] += n[k];
  }
  part.N = acc.map(unit);
  return part;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
