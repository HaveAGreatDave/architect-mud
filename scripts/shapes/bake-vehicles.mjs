// vehicles:bake — write client/shared/vehicle-models.js from content/vehicle_models/*.json.
//
//   npm run vehicles:bake
//
// The sibling of models:bake, for the other renderer. A building model is authored geometry that
// has to be compiled into affine triples; a vehicle row is plain numbers, so this bake resolves
// nothing and only moves them: it reads the directory, checks each file against the schema, refuses
// two files claiming one row, and writes the module aircraft3d.js imports.
//
// WHY A BAKE AND NOT A RUNTIME READ, same answer as the buildings: aircraft3d.js runs in a browser,
// there is no build step, and a mesh is built on the hot path. A module of literals costs nothing
// at runtime and cannot fail halfway.
//
// ⚠ Re-run after editing any file under content/vehicle_models/. `npm run shapes:smoke` fails if
// you forget — it re-bakes in memory and diffs against the committed file.
import { writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateVehicleRow, VEHICLE_KINDS, VEHICLE_IDS, vehicleFileName } from '../../client/shared/vehicle-model-schema.js';

// The exported table name for a kind. ⚠ DERIVED, so adding a kind to the schema is the ONLY edit a
// new family of vehicles needs here — the row bag below, the emitted module and the orphan check in
// shapes/smoke.mjs all walk VEHICLE_KINDS. This file used to spell `{ fw: {}, truck: {} }` and emit
// two literal tables, which is the same one-more-list trap the push gate has been caught by four
// times: prose says "add a kind", and the third place nobody edited is the one that decides.
const TABLE = (kind) => kind.toUpperCase() + '_ROWS';

const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SRC = join(ROOT, 'content', 'vehicle_models');
const OUT = join(ROOT, 'client', 'shared', 'vehicle-models.js');
// ⚠ THE MESHES BAKE TO THEIR OWN MODULE, AND THAT IS A PAYLOAD DECISION. vehicle-models.js is in the
// EAGER boot graph (dispatch.js → boat-view → helm-wheel → interior-shell imports BOAT_ROWS from it),
// so every byte in it is downloaded by every player before they can type `look`. A mesh file is tens
// of kilobytes of geometry that only the 3-D stack reads, and aircraft3d.js is loaded lazily — so the
// meshes go in vehicle-meshes.js, which nothing but aircraft3d.js imports.
export const MESH_OUT = join(ROOT, 'client', 'shared', 'vehicle-meshes.js');
const ROW_KINDS = VEHICLE_KINDS.filter((k) => k !== 'mesh');

export function readVehicleFiles(dir = SRC) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort()
    .map((f) => ({ file: f, doc: JSON.parse(readFileSync(join(dir, f), 'utf8')) }));
}

export function bakeVehicles(files = readVehicleFiles()) {
  const rows = Object.fromEntries(VEHICLE_KINDS.map((k) => [k, {}])), errors = [], warnings = [];
  for (const { file, doc } of files) {
    const v = validateVehicleRow(doc, file);
    errors.push(...v.errors); warnings.push(...v.warnings);
    if (v.errors.length) continue;
    // The name is derived from the row, so a file cannot be authored under one id and read as
    // another — the trap that a directory keyed on filename has and a table does not.
    const want = vehicleFileName(doc.kind, doc.id);
    if (file !== want) { errors.push(file + ': a ' + doc.kind + ' row for ' + doc.id + ' must be called ' + want); continue; }
    if (rows[doc.kind][doc.id]) { errors.push(file + ': ' + doc.kind + '/' + doc.id + ' is authored twice'); continue; }
    rows[doc.kind][doc.id] = doc.params;
  }
  // A missing row is a class the renderer would fall back on for, silently, so it is an error and
  // not a warning: the file is how that airframe gets its shape.
  for (const kind of Object.keys(VEHICLE_IDS)) {
    for (const id of VEHICLE_IDS[kind]) {
      if (!rows[kind][id]) errors.push('no file for ' + kind + '/' + id + ' (' + vehicleFileName(kind, id) + ')');
    }
  }
  return { rows, errors, warnings };
}

// Keys in authored order per row is not available (JSON objects are read sorted by the writer), so
// this prints them sorted — the same order canonicalJson puts them in the file, which keeps the
// bake diff and the content diff readable side by side.
function lit(v, indent) {
  // −0 as `-0`, which a JS literal reads back as −0 (String(-0) is '0', and a mesh can carry −0).
  if (typeof v === 'number') return Object.is(v, -0) ? '-0' : String(v);
  if (v === null || typeof v === 'boolean') return String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map((x) => lit(x, indent)).join(', ') + ']';
  const inner = Object.keys(v).sort().map((k) => JSON.stringify(k) + ': ' + lit(v[k], indent));
  return '{ ' + inner.join(', ') + ' }';
}

const tableOf = (rows, kind) => Object.keys(rows[kind]).sort()
  .map((id) => '  ' + JSON.stringify(id) + ': ' + lit(rows[kind][id]) + ',').join('\n');

export function renderModule({ rows }) {
  return [
    '// GENERATED by scripts/shapes/bake-vehicles.mjs — never edit by hand.',
    '//',
    '// One row per generated vehicle, read straight out of content/vehicle_models/*.json. These are',
    '// the numbers aircraft3d.js builds a mesh from; nothing here is geometry. The hand-drawn meshes',
    '// (kind: mesh) bake to vehicle-meshes.js instead, because this module is in the boot graph.',
    '//',
    '// Re-run `npm run vehicles:bake` after editing any of those files. `npm run shapes:smoke` fails',
    '// on a stale bake rather than letting the module and the content disagree.',
    ...ROW_KINDS.flatMap((kind) => ['export const ' + TABLE(kind) + ' = {', tableOf(rows, kind), '};']),
    '',
  ].join('\n');
}

// One entry per authored mesh file: the parts list the compiler in client/shared/vehicle-mesh.js
// turns into faces. Only aircraft3d.js imports this, and only once somebody opens a 3-D view.
// Each row goes out as JSON text and is parsed the first time it's read. The page, the street's worker
// and its build worker each load this module, and parsing all 46 up front took each of them about
// 240 ms and 56 MB for the handful of vehicles a street has (measured 2026-12-24). A row read once is
// an ordinary property from then on, so it's the same object every time. JSON text and not a literal,
// because V8 parses it in about a quarter of the time (2026-12-05). lit() already writes valid JSON,
// one row a line, so the bake diff stays readable. String.raw keeps any backslash as written.
// ⚠ Walking the values (Object.entries, Object.values) parses every one. What's wanted of every mesh
// at load is `classFacts`, so those are a small table of their own, MESH_FACTS.
export function renderMeshModule({ rows }) {
  const ids = Object.keys(rows.mesh).sort();
  // Both can only sit inside a JSON string, where JSON.parse reads the \u escape back as the character.
  const text = (id) => lit(rows.mesh[id]).replace(/`/g, '\\u0060').replace(/\$\{/g, '$\\u007b');
  return [
    '// GENERATED by scripts/shapes/bake-vehicles.mjs — never edit by hand.',
    '//',
    '// Every authored vehicle mesh (content/vehicle_models/mesh_*.json), as data. compileMesh() in',
    '// client/shared/vehicle-mesh.js turns an entry into faces. Kept out of vehicle-models.js because',
    '// that module is in the eager boot graph and this one is geometry only the 3-D stack reads.',
    '//',
    '// Re-run `npm run vehicles:bake` after editing a mesh file; `npm run shapes:smoke` fails on a',
    '// stale bake.',
    'const TEXT = {',
    ...ids.map((id) => JSON.stringify(id) + ': String.raw`' + text(id) + '`,'),
    '};',
    '// A row is parsed the first time it is read, and is the same object from then on.',
    'export const ' + TABLE('mesh') + ' = {};',
    'for (const id of Object.keys(TEXT)) {',
    '  const keep = (value) => { TEXT[id] = null; Object.defineProperty(' + TABLE('mesh') + ', id, { value, enumerable: true, configurable: true, writable: true }); return value; };',
    '  Object.defineProperty(' + TABLE('mesh') + ', id, { enumerable: true, configurable: true, get: () => keep(JSON.parse(TEXT[id])), set: keep });',
    '}',
    "// Every mesh's `classFacts`, for code that wants them of all the meshes without parsing any.",
    'export const MESH_FACTS = {',
    ...ids.filter((id) => rows.mesh[id].classFacts).map((id) => '  ' + JSON.stringify(id) + ': ' + lit(rows.mesh[id].classFacts) + ','),
    '};',
    '',
  ].join('\n');
}

export function bakeToString(files) {
  const res = bakeVehicles(files);
  return { ...res, text: res.errors.length ? null : renderModule(res), meshText: res.errors.length ? null : renderMeshModule(res) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { errors, warnings, text, meshText } = bakeToString();
  for (const w of warnings) console.warn('warn: ' + w);
  if (errors.length) { for (const e of errors) console.error('error: ' + e); process.exit(1); }
  writeFileSync(OUT, text);
  writeFileSync(MESH_OUT, meshText);
  console.log('vehicles:bake → client/shared/vehicle-models.js + vehicle-meshes.js');
}
