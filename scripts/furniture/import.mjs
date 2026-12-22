// furniture:import: a GLB exported from Blender, converted to content/furniture_models/<id>.json, then baked.
//
//   npm run furniture:import -- path/to/chair.glb [--id chair_name] [--name "Display name"]
//
// The id is the file's name unless --id says otherwise. Importing over a model that's already there keeps its name
// and note and replaces its geometry, so re-export from Blender and run this again. The conversion, and what each
// Blender material becomes, is client/shared/furniture-model.js. docs/proposals/blender-furniture.md has the rules
// for the Blender side: metres, Z up, the front facing -Y, a slot's name on a material.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGLBScene } from '../../client/shared/glb.js';
import { furnitureFromScene, validateFurniture, FURNITURE_ID } from '../../client/shared/furniture-model.js';
import { writeBake, SRC } from './bake.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const idArg = opt('--id'), nameArg = opt('--name');
const file = args[0];
if (!file) { console.error('usage: npm run furniture:import -- <file.glb> [--id id] [--name "Name"]'); process.exit(2); }
if (!/\.glb$/i.test(file)) { console.error(file + ': export a .glb from Blender (File > Export > glTF 2.0, format glTF Binary)'); process.exit(2); }

const id = idArg || basename(file).replace(/\.glb$/i, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
if (!FURNITURE_ID.test(id)) { console.error(`"${id}" won't do as an id: lower case letters, digits and _, starting with a letter. Pass --id.`); process.exit(2); }
const out = join(SRC, id + '.json');
const old = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null;
const name = nameArg || old?.name || id.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

const buf = readFileSync(resolve(file));
let prims;
try { prims = parseGLBScene(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)); }
catch (e) { console.error(file + ': ' + e.message); process.exit(1); }
const source = relative(ROOT, resolve(file)).replace(/\\/g, '/');
const { doc, errors, warnings } = furnitureFromScene(prims, { id, name, source, note: old?.note });
for (const w of warnings) console.warn('warning:', w);
const v = errors.length ? { errors } : validateFurniture(doc, id + '.json');
if (v.errors.length) { for (const e of v.errors) console.error(e); process.exit(1); }

mkdirSync(SRC, { recursive: true });
writeFileSync(out, JSON.stringify(doc, null, 2) + '\n');
console.log(`${old ? 'replaced' : 'wrote'} content/furniture_models/${id}.json: ${doc.tris} triangles, ${doc.dims.join(' x ')} m (w x d x h)`);
for (const s of doc.slots) console.log('  ' + (s.slot ? 'slot ' + s.slot + ' (the seed colours it)' : s.lamp ? 'lamp ' + s.lamp : 'fixed ' + s.rgb + ' ' + s.surf));
const res = writeBake();
if (res.errors.length) { for (const e of res.errors) console.error(e); process.exit(1); }
console.log(`baked ${Object.keys(res.models).length} model(s). A furniture row draws it with flags.look.model "${id}".`);
