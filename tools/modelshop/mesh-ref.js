// THE MESH REFERENCE PAGE: an image-to-mesh result (tools/mesh-gen) beside its source picture, with a
// GLASS building model ghosted over it at the same place and scale.
//
// A reference is something to trace, never a game asset. Nothing here writes a model or content; the
// page reads /api/mesh-refs (tools/mesh-gen/out/<name>/) and anything dropped on it. See
// docs/proposals/mesh-reference-pipeline.md.
//
// Its own small WebGL2 pass on purpose: the reference is arbitrary triangles in glTF's y-up metres, and
// the editor's viewport is GLASS's 2-D camera, so the two pictures are put into one z-up frame here and
// drawn by one shader rather than bolted onto a renderer that has no idea what a GLB is.
//
// window.__meshRef holds the state; __meshRef.shot(name) writes the frame through /api/shot.
import { compileShader } from '/client/game/js/panels/gl/programs.js';
import { perspective as perspective4, lookAt as lookAt4, UP_Z } from '/client/game/js/panels/gl/core/mat4.js';
import { shapeModelRegistry, captureModelMesh } from '/client/game/js/panels/windshield.js';
import { compileMesh, validateMesh } from '/client/shared/vehicle-mesh.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true });

// ---------------------------------------------------------------- parsing

// GLB: the JSON chunk and the BIN chunk, every mesh primitive's POSITION and indices, placed by the
// node tree. Draco and meshopt compression are not read; the runner writes plain GLB.
function parseGLB(buf) {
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

function parseOBJ(text) {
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

// glTF and OBJ are y-up; GLASS is z-up. (x, y, z) -> (x, -z, y) keeps the handedness.
const toZUp = (tris) => tris.map(([x, y, z]) => [x, -z, y]);

// ---------------------------------------------------------------- state

const S = {
  refs: [], ref: null,          // the listed references and the one shown
  refTris: null,                // z-up, model-local
  gameKey: '', gameTris: null,  // the GLASS model's triangles, z-up
  fit: true, scale: 1, yaw: 0, ox: 0, oy: 0, oz: 0,
  mode: 'ghost',                // ghost | ref | game | side
  wire: false,
  cam: { yaw: -0.7, pitch: 0.45, dist: 3 },
  len: 1,                       // with no model, the reference's length in mesh units
  view: 'persp',                // persp | side | top | front (the last three flat)
  sec: false, secAt: 0,         // the section cut, as a fraction of the reference's length from its middle
  vehicles: null,               // mesh rows from /api/vehicles, read once a vehicle is picked
  vehStamp: 0,                  // that mesh file's mtime, so an edit in the mesh editor shows here
  draft: null,                  // the loft made from the reference (params of a mesh)
  opened: { mesh: null, pic: null }, // what was opened by hand, for Keep
};
window.__meshRef = S;

function bbox(tris) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of tris) for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; }
  return { lo, hi, size: hi.map((h, k) => h - lo[k]), mid: hi.map((h, k) => (h + lo[k]) / 2) };
}

// The reference placed in the game model's frame. Fit stands it on the model's footprint centre and
// scales it to a building's height or a vehicle's length (a vehicle's height is mostly what hangs
// under it); with no model it's scaled to the length slider, in mesh units, on the origin.
// The turn is applied before the fit, so a reference lying across the model fits its length once turned.
const isVehicleKey = (key) => key.startsWith('vehicle:') || key === 'draft';
function placedRef() {
  if (!S.refTris || !S.refTris.length) return [];
  const c = Math.cos(S.yaw), s = Math.sin(S.yaw);
  const turned = S.refTris.map(([x, y, z]) => [c * x - s * y, s * x + c * y, z]);
  const rb = bbox(turned);
  let k = S.len / Math.max(1e-6, rb.size[0]), cx = 0, cy = 0, z0 = -rb.size[2] * k / 2;
  if (S.gameTris && S.gameTris.length && S.fit) {
    const gb = bbox(S.gameTris);
    k = isVehicleKey(S.gameKey) ? gb.size[0] / Math.max(1e-6, rb.size[0]) : gb.size[2] / Math.max(1e-6, rb.size[2]);
    [cx, cy, z0] = [gb.mid[0], gb.mid[1], gb.lo[2]];
  }
  k *= S.scale;
  const side = S.mode === 'side' && S.gameTris ? bbox(S.gameTris).size[0] * 1.15 : 0;
  return turned.map(([x, y, z]) => [(x - rb.mid[0]) * k + cx + S.ox + side, (y - rb.mid[1]) * k + cy + S.oy, (z - rb.lo[2]) * k + z0 + S.oz]);
}
// A vehicle mesh's faces as triangles in this page's frame. The mesh frame is f fore, g right, h up;
// here x is fore and y is left, so g is negated to keep the handedness.
function meshTris(params) {
  const { faces } = compileMesh(params);
  const tris = [], P = (q) => [q[0], -q[1], q[2]];
  for (const f of faces) for (let i = 1; i + 1 < f.p.length; i++) tris.push(P(f.p[0]), P(f.p[i]), P(f.p[i + 1]));
  return tris;
}

async function loadVehicles() {
  const j = await (await fetch('/api/vehicles')).json();
  S.vehicles = new Map((j.rows || []).filter((r) => r.doc?.kind === 'mesh').map((r) => [r.doc.id, r]));
  return S.vehicles;
}

async function loadGame(key) {
  S.gameKey = key;
  S.gameTris = null;
  if (!key) return;
  if (key === 'draft') { if (S.draft) S.gameTris = meshTris(S.draft); return; }
  if (key.startsWith('vehicle:')) {
    const row = (S.vehicles || await loadVehicles()).get(key.slice(8));
    if (row) S.gameTris = meshTris(row.doc.params);
    return;
  }
  const row = shapeModelRegistry().find((r) => r.key === key);
  if (!row) return;
  const faces = captureModelMesh(row.m, { fh: 0.4, h: 1, seed: 3 });
  const tris = [];
  for (const f of faces) for (let i = 1; i + 1 < f.p.length; i++) tris.push(f.p[0], f.p[i], f.p[i + 1]);
  S.gameTris = tris;
}

async function loadRef(r) {
  S.ref = r;
  const res = await fetch(`/mesh-refs/${encodeURIComponent(r.name)}/${encodeURIComponent(r.mesh)}`);
  setRefFrom(r.mesh, res);
  showImage(r.image ? `/mesh-refs/${encodeURIComponent(r.name)}/${encodeURIComponent(r.image)}` : null);
  $('meta').textContent = Object.keys(r.meta || {}).length ? JSON.stringify(r.meta, null, 1) : '';
  S.opened = { mesh: null, pic: null };
  $('keepBox').hidden = true;
  await restoreFit(r.name);
}

// ---------------------------------------------------------------- a reference's own files

// Where the reference sits over its model is kept beside it (fit.json), so opening it again, here
// or from a link, puts it back where it was left.
const FIT_KEYS = ['fit', 'len', 'scale', 'yaw', 'ox', 'oy', 'oz'];
const SLIDER = { len: 'len', scale: 'scale', yaw: 'yaw', ox: 'ox', oy: 'oy', oz: 'oz' };
async function restoreFit(name) {
  S.restoring = true;
  try {
    const [fit, draft] = await Promise.all(['fit', 'draft'].map((w) => fetch(`/api/mesh-refs/file?name=${encodeURIComponent(name)}&which=${w}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
    if (fit) {
      for (const k of FIT_KEYS) if (fit[k] != null) S[k] = fit[k];
      $('fit').checked = S.fit;
      for (const [k, id] of Object.entries(SLIDER)) { $(id).value = k === 'yaw' ? S.yaw * 180 / Math.PI : S[k]; $(id + 'Out').textContent = (+$(id).value).toFixed(2); }
    }
    S.draft = draft && draft.parts ? draft : null;
    $('draftSave').disabled = $('draftCopy').disabled = !S.draft;
    // A saved placement brings its model back; with none, whatever is picked (or linked) stays.
    const want = fit ? fit.model ?? '' : S.gameKey;
    if (want !== S.gameKey && (want === '' || [...$('model').options].some((o) => o.value === want))) {
      $('model').value = want; await loadGame(want);
    } else if (S.gameKey === 'draft') await loadGame('draft');
    $('fitSaved').textContent = fit ? 'placement restored' : '';
  } finally { S.restoring = false; }
  frame();
}
let fitTimer = 0;
function saveFit() {
  if (S.restoring || !S.ref) return;
  clearTimeout(fitTimer);
  const name = S.ref.name;
  fitTimer = setTimeout(async () => {
    const body = { model: S.gameKey };
    for (const k of FIT_KEYS) body[k] = S[k];
    const r = await fetch(`/api/mesh-refs/file?name=${encodeURIComponent(name)}&which=fit`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    $('fitSaved').textContent = r?.ok ? 'placement saved' : 'placement not saved';
  }, 500);
}

// Keep: a reference opened by hand, copied into tools/mesh-gen/out/<name>/ so it's in the list.
async function keep() {
  const name = $('keepName').value.trim(), force = $('keepForce').checked ? '1' : '0';
  const { mesh, pic } = S.opened;
  if (!mesh) return;
  const put = (f, file) => fetch(`/api/mesh-refs/save?name=${encodeURIComponent(name)}&file=${encodeURIComponent(file)}&force=${force}`, { method: 'POST', body: f })
    .then(async (r) => (r.ok ? null : (await r.json().catch(() => ({}))).error || r.statusText));
  const meshFile = (mesh.name || 'mesh.obj').replace(/[^A-Za-z0-9_.-]+/g, '-');
  let err = await put(mesh, meshFile);
  if (!err && pic) err = await put(pic, 'source.' + (EXT[pic.type] || 'png'));
  if (err) { $('status').textContent = 'Keep: ' + err; return; }
  await refreshRefs();
  const r = S.refs.find((x) => x.name === name);
  if (r) { $('ref').value = name; await loadRef(r); saveFit(); }
  $('status').textContent = `kept as tools/mesh-gen/out/${name}/`;
}

// ---------------------------------------------------------------- sections and the loft

// Where a plane x = at cuts a triangle list: one segment per triangle that crosses it.
function slice(tris, at) {
  const segs = [];
  for (let i = 0; i + 2 < tris.length; i += 3) {
    const pts = [];
    for (const [a, b] of [[tris[i], tris[i + 1]], [tris[i + 1], tris[i + 2]], [tris[i + 2], tris[i]]]) {
      const da = a[0] - at, db = b[0] - at;
      if ((da < 0) === (db < 0) || da === db) continue;
      const t = da / (da - db);
      pts.push([at, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
    if (pts.length >= 2) segs.push(pts[0], pts[1]);
  }
  return segs;
}

// A section's size in the loft's terms: half-width rg about the centreline, the top and bottom
// about cz, and how boxy it is, read from its width near the top (an ellipse is 0.6 of its widest
// there, a box all of it).
function sectionStats(segs) {
  if (segs.length < 2) return null;
  let rg = 0, top = -Infinity, bot = Infinity;
  for (const p of segs) { rg = Math.max(rg, Math.abs(p[1])); top = Math.max(top, p[2]); bot = Math.min(bot, p[2]); }
  const cz = (top + bot) / 2, rvT = top - cz, rvB = cz - bot;
  const zq = cz + 0.8 * rvT;
  let w = 0;
  for (let i = 0; i + 1 < segs.length; i += 2) {
    const a = segs[i], b = segs[i + 1];
    if ((a[2] - zq) * (b[2] - zq) > 0 || a[2] === b[2]) continue;
    const t = (zq - a[2]) / (b[2] - a[2]);
    w = Math.max(w, Math.abs(a[1] + (b[1] - a[1]) * t));
  }
  const boxy = rg > 0 ? Math.max(0, Math.min(1, (w / rg - 0.6) / 0.4)) : 0.5;
  return { rg, top, bot, cz, rvT, rvB, boxy };
}

const r3 = (v) => Math.round(v * 1000) / 1000;

// The cut's position as an x, from the placed reference's own length.
function secX() {
  const P = placedRef();
  if (!P.length) return 0;
  const b = bbox(P);
  return b.mid[0] + S.secAt * b.size[0];
}

function showSection() {
  const out = $('secOut');
  if (!S.sec) { out.textContent = ''; return; }
  const x = secX();
  const fmt = (st) => (st ? `rg ${st.rg.toFixed(3)}  top ${st.top.toFixed(3)}  bot ${st.bot.toFixed(3)}  boxy ${st.boxy.toFixed(2)}` : 'nothing here');
  const ref = sectionStats(slice(placedRef(), x));
  const game = S.gameTris ? sectionStats(slice(S.gameTris, x)) : null;
  out.textContent = `f ${x.toFixed(3)}\nref   ${fmt(ref)}` + (S.gameTris ? `\nmodel ${fmt(game)}` : '');
}

// The reference's profile at evenly spaced stations, nose (+f) to tail, with the model's beside it.
function profile(n) {
  const P = placedRef();
  if (!P.length) return [];
  const b = bbox(P), rows = [];
  const lo = b.lo[0] + b.size[0] * 0.02, hi = b.hi[0] - b.size[0] * 0.02;
  for (let i = 0; i < n; i++) {
    const f = hi - (hi - lo) * i / Math.max(1, n - 1);
    rows.push({ f, ref: sectionStats(slice(P, f)), model: S.gameTris ? sectionStats(slice(S.gameTris, f)) : null });
  }
  return rows;
}

// A loft through the reference's sections: one super-ellipse station per slice, in the model's units.
function makeDraft() {
  const n = +$('dStations').value, sides = +$('dSides').value;
  const stations = profile(n).filter((r) => r.ref).map(({ f, ref }) => ({
    f: r3(f), rg: r3(ref.rg), rvT: r3(ref.rvT), rvB: r3(ref.rvB), cz: r3(ref.cz), boxy: r3(ref.boxy),
  }));
  const out = $('draftOut');
  if (stations.length < 2) { out.textContent = 'The reference needs placing first: nothing to slice.'; return; }
  const name = S.ref?.name || 'reference';
  const draft = {
    name: 'Draft from ' + name,
    note: 'A block-out lofted through the reference ' + name + ' by the Modelshop\'s Reference page. Not a game model.',
    parts: [{ kind: 'loft', name: 'body', sides, section: 'super', role: 'body', shade: { base: 0.6, amp: 0.36 }, stations,
      capFore: { kind: 'flat', sh: 0.7 }, capAft: { kind: 'flat', sh: 0.45 } }],
  };
  const v = validateMesh(draft, 'draft');
  if (v.errors?.length) { out.textContent = v.errors.join('\n'); return; }
  S.draft = draft;
  $('draftSave').disabled = $('draftCopy').disabled = false;
  out.textContent = `${stations.length} stations, ${meshTris(draft).length / 3 | 0} triangles. Ghosting the reference over it.`;
  const model = $('model');
  model.value = 'draft';
  S.gameKey = 'draft'; S.gameTris = meshTris(draft);
  // The draft is in the reference's own placement, so fitting to it again would only rescale it to itself.
  S.fit = false; $('fit').checked = false;
  S.mode = 'ghost';
  for (const o of document.querySelectorAll('[data-mode]')) o.classList.toggle('on', o.dataset.mode === 'ghost');
  frame();
}

async function saveDraft() {
  if (!S.draft) return;
  if (!S.ref) { $('draftOut').textContent = 'Keep the reference first: the draft is saved beside it.'; return; }
  const r = await fetch(`/api/mesh-refs/file?name=${encodeURIComponent(S.ref.name)}&which=draft`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(S.draft) }).catch(() => null);
  $('draftOut').textContent = r?.ok ? `saved tools/mesh-gen/out/${S.ref.name}/draft.json` : 'the draft was not saved';
}

async function copyText(text, what) {
  try { await navigator.clipboard.writeText(text); $('draftOut').textContent = what + ' copied.'; }
  catch { $('draftOut').textContent = text; }
}

async function setRefFrom(name, resOrFile) {
  try {
    const tris = /\.obj$/i.test(name) ? parseOBJ(await resOrFile.text()) : parseGLB(await resOrFile.arrayBuffer());
    S.refTris = toZUp(tris);
    $('status').textContent = `${name}: ${(tris.length / 3) | 0} triangles`;
  } catch (e) {
    S.refTris = null;
    $('status').textContent = `${name}: ${e.message}`;
  }
  frame();
}

function showImage(src) {
  const img = $('image');
  img.hidden = !src;
  if (src) img.src = src;
}

// ---------------------------------------------------------------- drawing

const VS = `#version 300 es
in vec3 aP; in vec3 aN;
uniform mat4 uM;
out vec3 vN;
void main() { vN = aN; gl_Position = uM * vec4(aP, 1.0); }`;
const FS = `#version 300 es
precision mediump float;
in vec3 vN; uniform vec4 uC; uniform float uFlat;
out vec4 o;
void main() {
  vec3 n = normalize(vN);
  float l = mix(0.35 + 0.65 * abs(dot(n, normalize(vec3(0.4, -0.6, 0.7)))), 1.0, uFlat);
  o = vec4(uC.rgb * l, uC.a);
}`;
function program() {
  const sh = (t, src) => compileShader(gl, t, src, 'mesh-ref');
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(p);
  return p;
}
const prog = gl && program();
const buffers = new Map();

function upload(name, tris) {
  let b = buffers.get(name);
  if (!b) { b = { tri: gl.createBuffer(), line: gl.createBuffer(), n: 0, nl: 0 }; buffers.set(name, b); }
  const data = new Float32Array(tris.length * 6), lines = new Float32Array(tris.length * 12);
  for (let i = 0; i + 2 < tris.length; i += 3) {
    const [a, c, d] = [tris[i], tris[i + 1], tris[i + 2]];
    const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (let k = 0; k < 3; k++) data.set([...tris[i + k], ...n], (i + k) * 6);
    const e = [a, c, c, d, d, a];
    for (let k = 0; k < 6; k++) lines.set([...e[k], 0, 0, 1], (i * 2 + k) * 6);
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, b.tri); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, b.line); gl.bufferData(gl.ARRAY_BUFFER, lines, gl.DYNAMIC_DRAW);
  b.n = tris.length; b.nl = tris.length * 2;
  return b;
}

const perspective = (fov, asp, n, f) => perspective4(fov, asp, n, f);
const lookAt = (e, c) => lookAt4(e, c, UP_Z);

let target = [0, 0, 0.5];
function frame() {
  // Frame what the mode shows, not what's loaded.
  const all = [...(S.mode !== 'ref' && S.gameTris || []), ...(S.mode !== 'game' ? placedRef() : [])];
  if (all.length) {
    const b = bbox(all);
    target = b.mid;
    // The field of view is vertical, so a narrow canvas needs the camera further back to fit the width.
    const asp = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    S.cam.dist = (Math.max(...b.size) * 1.8 || 3) / Math.min(1, asp);
  }
  draw();
}

function draw() {
  if (!gl) return;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, w, h);
  gl.clearColor(0.043, 0.051, 0.078, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.useProgram(prog);
  const { yaw, pitch, dist } = S.cam;
  let M;
  if (S.view === 'persp') {
    const eye = [target[0] + dist * Math.cos(pitch) * Math.cos(yaw), target[1] + dist * Math.cos(pitch) * Math.sin(yaw), target[2] + dist * Math.sin(pitch)];
    M = mul(perspective(0.8, w / Math.max(1, h), dist * 0.01, dist * 20), lookAt(eye, target));
  } else {
    // Flat views, for reading proportions: side looks along -y (nose to the right), top down z
    // (nose up the screen), front along -x at the nose.
    const D = { side: [[0, -dist, 0], UP_Z], top: [[0, 0, dist], [1, 0, 0]], front: [[dist, 0, 0], UP_Z] }[S.view];
    const eye = [target[0] + D[0][0], target[1] + D[0][1], target[2] + D[0][2]];
    const V = [...lookAt4(eye, target, D[1])];
    const hh = dist * 0.33, hw = hh * w / Math.max(1, h), n = dist * 0.01, f = dist * 20;
    const O = [1 / hw, 0, 0, 0, 0, 1 / hh, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1];
    M = mul(O, V);
  }
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, 'uM'), false, M);
  const uC = gl.getUniformLocation(prog, 'uC'), uFlat = gl.getUniformLocation(prog, 'uFlat');
  const aP = gl.getAttribLocation(prog, 'aP'), aN = gl.getAttribLocation(prog, 'aN');
  const pass = (b, rgba, lines, flat) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, lines ? b.line : b.tri);
    gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(aN); gl.vertexAttribPointer(aN, 3, gl.FLOAT, false, 24, 12);
    gl.uniform4fv(uC, rgba); gl.uniform1f(uFlat, flat ? 1 : 0);
    gl.drawArrays(lines ? gl.LINES : gl.TRIANGLES, 0, lines ? b.nl : b.n);
  };
  const showGame = S.gameTris && S.mode !== 'ref', showRef = S.refTris && S.mode !== 'game';
  const gb = showGame ? upload('game', S.gameTris) : null;
  const rb = showRef ? upload('ref', placedRef()) : null;
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);
  // Solid first: whichever the mode treats as the subject.
  if (S.mode === 'ghost') { if (gb) pass(gb, [0.55, 0.62, 0.72, 1], false, false); }
  else { if (gb) pass(gb, [0.55, 0.62, 0.72, 1], false, false); if (rb) pass(rb, [0.85, 0.66, 0.42, 1], false, false); }
  if (S.wire) { if (gb) pass(gb, [0.1, 0.12, 0.16, 1], true, true); if (rb && S.mode !== 'ghost') pass(rb, [0.2, 0.14, 0.08, 1], true, true); }
  // Ghost: the reference over the model, see-through and unoccluded so both read at once.
  if (S.mode === 'ghost' && rb) {
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    pass(rb, [0.95, 0.68, 0.35, 0.28], false, false);
    if (S.wire) pass(rb, [1, 0.8, 0.5, 0.35], true, true);
    gl.depthMask(true);
  }
  // The section cut: the reference's outline in orange, the model's in blue, over everything.
  if (S.sec) {
    const x = secX();
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    const asLines = (name, segs) => {
      // upload() wants triangles; a segment as a degenerate triangle draws its one real edge twice.
      const tris = [];
      for (let i = 0; i + 1 < segs.length; i += 2) tris.push(segs[i], segs[i + 1], segs[i]);
      return upload(name, tris);
    };
    if (S.refTris) pass(asLines('secRef', slice(placedRef(), x)), [1, 0.62, 0.2, 1], true, true);
    if (S.gameTris && S.mode !== 'ref') pass(asLines('secGame', slice(S.gameTris, x)), [0.45, 0.8, 1, 1], true, true);
    gl.enable(gl.DEPTH_TEST);
  }
}

// ---------------------------------------------------------------- controls

let drag = null;
canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  S.cam.yaw -= (e.clientX - drag.x) * 0.01;
  S.cam.pitch = Math.max(-1.4, Math.min(1.4, S.cam.pitch + (e.clientY - drag.y) * 0.01));
  drag = { x: e.clientX, y: e.clientY };
  draw();
});
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); S.cam.dist *= Math.exp(e.deltaY * 0.001); draw(); }, { passive: false });
addEventListener('resize', draw);

// A GLB, an OBJ or a picture, from Open, a drop or the clipboard, without running the generator.
function loadFiles(files) {
  let n = 0;
  for (const f of files) {
    if (/\.(glb|obj)$/i.test(f.name)) { S.ref = null; $('ref').value = ''; $('meta').textContent = ''; S.opened.mesh = f; setRefFrom(f.name, f); n++; }
    else if (/^image\//.test(f.type)) { showImage(URL.createObjectURL(f)); setPicture(f); S.opened.pic = f; n++; }
  }
  if (S.opened.mesh && !S.ref) {
    $('keepBox').hidden = false;
    if (!$('keepName').value) $('keepName').value = S.opened.mesh.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 64) || 'ref';
  }
  return n;
}

// ---------------------------------------------------------------- generating one

// The last picture opened, dropped or pasted: what Generate sends to /api/mesh-gen.
function setPicture(f) {
  S.pic = f;
  const b = $('gen');
  b.disabled = false; b.title = 'Make a mesh from this picture with generate.py';
  const nm = $('genName');
  if (!nm.value) nm.value = (f.name || 'pasted').replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 64) || 'ref';
}

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

async function generate() {
  if (!S.pic) return;
  const ext = EXT[S.pic.type];
  const log = $('genLog');
  if (!ext) { log.textContent = 'The picture must be a PNG, JPEG or WebP.'; return; }
  const q = new URLSearchParams({
    name: $('genName').value.trim(), engine: $('genEngine').value, ext,
    steps: $('genSteps').value, octree: $('genOctree').value, force: $('genForce').checked ? '1' : '0',
  });
  const r = await fetch('/api/mesh-gen?' + q, { method: 'POST', body: S.pic });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) { log.textContent = body.error || `the server said ${r.status}`; return; }
  log.textContent = 'Started. The first run downloads the weights and takes a while.';
  watchJob();
}

// Polls the job while it runs; when it's done, reloads the list and opens the new reference.
async function watchJob() {
  const b = $('gen'), log = $('genLog');
  let job;
  try { job = await (await fetch('/api/mesh-gen')).json(); } catch { setTimeout(watchJob, 3000); return; }
  if (job.state === 'idle') return;
  const secs = (((job.ended || Date.now()) - job.started) / 1000) | 0;
  b.disabled = job.state === 'running';
  b.textContent = job.state === 'running' ? `Making ${job.name}… ${secs}s` : 'Generate';
  // Progress bars redraw with \r; show each line as it last stood.
  if (job.log) job.log = job.log.split('\n').map((l) => l.split('\r').filter((s) => s.trim()).pop() || '').join('\n');
  if (job.log) { log.textContent = job.log; log.scrollTop = log.scrollHeight; }
  if (job.state === 'running') { setTimeout(watchJob, 2000); return; }
  if (job.state === 'failed') { log.textContent = (job.log || '') + `\n\nFailed (exit ${job.code ?? '?'}).`; return; }
  if (S.lastDone === job.started) return;
  S.lastDone = job.started;
  await refreshRefs();
  const r = S.refs.find((x) => x.name === job.name);
  if (r) { $('ref').value = r.name; await loadRef(r); }
}

async function refreshRefs() {
  const sel = $('ref');
  try { S.refs = await (await fetch('/api/mesh-refs')).json(); } catch { S.refs = []; }
  sel.innerHTML = '';
  sel.append(new Option(S.refs.length ? '(pick a reference)' : '(none in tools/mesh-gen/out yet)', ''));
  for (const r of S.refs) sel.append(new Option(r.name, r.name));
}
// Pasted text is read as OBJ if it has vertex and face lines (copied out of an editor).
function loadText(text) {
  if (!/^\s*v\s/m.test(text) || !/^\s*f\s/m.test(text)) return false;
  S.ref = null; $('ref').value = ''; $('meta').textContent = '';
  S.opened.mesh = new File([text], 'pasted.obj', { type: 'text/plain' });
  $('keepBox').hidden = false;
  if (!$('keepName').value) $('keepName').value = 'pasted';
  setRefFrom('pasted.obj', { text: async () => text });
  return true;
}

addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); loadFiles(e.dataTransfer.files); });

// Ctrl+V anywhere: a copied file, a copied picture, or OBJ text.
addEventListener('paste', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  const cd = e.clipboardData;
  if (!cd) return;
  const files = [...cd.items].filter((i) => i.kind === 'file').map((i) => i.getAsFile()).filter(Boolean);
  if (files.length && loadFiles(files)) { e.preventDefault(); return; }
  const text = cd.getData('text/plain');
  if (text && loadText(text)) { e.preventDefault(); return; }
  $('status').textContent = 'Nothing on the clipboard this page can read: copy a .glb, .obj or picture.';
});

// The Paste button reads the clipboard itself, which the browser asks permission for.
async function pasteButton() {
  try {
    if (navigator.clipboard.read) {
      for (const item of await navigator.clipboard.read()) {
        const img = item.types.find((t) => t.startsWith('image/'));
        if (img) { const b = await item.getType(img); loadFiles([new File([b], 'pasted.png', { type: img })]); return; }
        if (item.types.includes('text/plain') && loadText(await (await item.getType('text/plain')).text())) return;
      }
    } else if (loadText(await navigator.clipboard.readText())) return;
    $('status').textContent = 'Nothing on the clipboard this page can read. A copied file pastes with Ctrl+V.';
  } catch (err) {
    $('status').textContent = 'The browser refused the clipboard (' + err.message + '). Press Ctrl+V instead.';
  }
}

function bindRange(id, key, k = 1) {
  const el = $(id), out = $(id + 'Out');
  const set = () => { S[key] = +el.value * k; if (out) out.textContent = (+el.value).toFixed(2); showSection(); draw(); };
  el.addEventListener('input', () => { set(); saveFit(); });
  set();
}

function setView(v) {
  S.view = v;
  for (const o of document.querySelectorAll('[data-view]')) o.classList.toggle('on', o.dataset.view === v);
  draw();
}

// A vehicle mesh edited in the mesh editor (or by hand) is drawn again here when its file changes.
async function pollVehicle() {
  setTimeout(pollVehicle, 1500);
  if (document.hidden || !S.gameKey.startsWith('vehicle:')) return;
  const file = 'mesh_' + S.gameKey.slice(8) + '.json';
  try {
    const st = (await (await fetch('/api/vehicles/stamp')).json()).stamps || {};
    if (!st[file] || st[file] === S.vehStamp) return;
    const first = !S.vehStamp;
    S.vehStamp = st[file];
    if (first) return;
    await loadVehicles();
    await loadGame(S.gameKey);
    showSection(); draw();
    $('status').textContent = 'reloaded ' + file;
  } catch { /* the server is gone */ }
}

async function init() {
  if (!gl) { $('status').textContent = 'This page needs WebGL2.'; return; }
  const sel = $('ref'), model = $('model');
  await refreshRefs();
  $('gen').addEventListener('click', generate);
  $('genSteps').addEventListener('input', (e) => { $('genStepsOut').textContent = e.target.value; });
  const hunyuanOnly = () => { for (const id of ['genSteps', 'genOctree']) $(id).disabled = $('genEngine').value !== 'hunyuan'; };
  $('genEngine').addEventListener('change', hunyuanOnly);
  hunyuanOnly();
  watchJob(); // a run started before a reload is still going
  sel.addEventListener('change', () => { const r = S.refs.find((x) => x.name === sel.value); if (r) loadRef(r); });
  model.append(new Option('(no game model)', ''));
  model.append(new Option('draft (the loft made here)', 'draft'));
  const veh = document.createElement('optgroup'); veh.label = 'Vehicles';
  try { for (const id of [...(await loadVehicles()).keys()].sort()) veh.append(new Option(id, 'vehicle:' + id)); } catch { /* no server list */ }
  const bld = document.createElement('optgroup'); bld.label = 'Buildings';
  for (const r of shapeModelRegistry()) bld.append(new Option(r.key, r.key));
  model.append(veh, bld);
  model.addEventListener('change', async () => { S.vehStamp = 0; await loadGame(model.value); frame(); showSection(); saveFit(); });
  for (const b of document.querySelectorAll('[data-view]')) b.addEventListener('click', () => setView(b.dataset.view));
  canvas.addEventListener('pointerdown', () => { if (S.view !== 'persp') setView('persp'); });
  bindRange('len', 'len');
  $('turn90').addEventListener('click', () => {
    let d = Math.round(S.yaw * 180 / Math.PI) + 90; if (d > 180) d -= 360;
    $('yaw').value = d; $('yaw').dispatchEvent(new Event('input')); frame();
  });
  $('sec').addEventListener('change', (e) => { S.sec = e.target.checked; showSection(); draw(); });
  bindRange('secAt', 'secAt');
  $('dStations').addEventListener('input', (e) => { $('dStationsOut').textContent = e.target.value; });
  $('dSides').addEventListener('input', (e) => { $('dSidesOut').textContent = e.target.value; });
  $('dStationsOut').textContent = $('dStations').value; $('dSidesOut').textContent = $('dSides').value;
  $('draft').addEventListener('click', makeDraft);
  $('draftSave').addEventListener('click', saveDraft);
  $('draftCopy').addEventListener('click', () => S.draft && copyText(JSON.stringify(S.draft.parts[0], null, 1), 'The loft part'));
  $('profCopy').addEventListener('click', () => {
    const rows = profile(+$('dStations').value).map(({ f, ref, model: m }) => ({
      f: r3(f), ref: ref && { rg: r3(ref.rg), top: r3(ref.top), bot: r3(ref.bot), boxy: r3(ref.boxy) },
      ...(S.gameTris ? { model: m && { rg: r3(m.rg), top: r3(m.top), bot: r3(m.bot), boxy: r3(m.boxy) } } : {}),
    }));
    copyText(JSON.stringify({ reference: S.ref?.name || null, model: S.gameKey || null, stations: rows }, null, 1), 'The profile');
  });
  $('keep').addEventListener('click', keep);
  pollVehicle();
  for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => {
    S.mode = b.dataset.mode;
    for (const o of document.querySelectorAll('[data-mode]')) o.classList.toggle('on', o === b);
    frame();
  });
  $('wire').addEventListener('change', (e) => { S.wire = e.target.checked; draw(); });
  $('fit').addEventListener('change', (e) => { S.fit = e.target.checked; frame(); showSection(); saveFit(); });
  bindRange('scale', 'scale');
  bindRange('yaw', 'yaw', Math.PI / 180);
  bindRange('ox', 'ox'); bindRange('oy', 'oy'); bindRange('oz', 'oz');
  $('reframe').addEventListener('click', frame);
  $('open').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', (e) => { loadFiles(e.target.files); e.target.value = ''; });
  $('paste').addEventListener('click', pasteButton);
  const q = new URLSearchParams(location.search);
  if (q.get('model')) { model.value = q.get('model'); await loadGame(model.value); }
  const pick = q.get('ref') && S.refs.find((r) => r.name === q.get('ref'));
  if (pick) { sel.value = pick.name; await loadRef(pick); } else frame();
  if (window.msNav) {
    msNav.shortcuts([{ keys: ['F'], does: 're-frame' }, { keys: ['1', '2', '3', '4'], does: '3D, side, top, front' }]);
  }
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.target !== document.body) return;
    if (e.key === 'f') frame();
    const v = { 1: 'persp', 2: 'side', 3: 'top', 4: 'front' }[e.key];
    if (v) setView(v);
  });
}

S.shot = async (name = 'mesh-ref') => {
  draw();
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  return fetch(`/api/shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob }).then((r) => r.json());
};

init();
