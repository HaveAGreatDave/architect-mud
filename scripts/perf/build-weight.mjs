// What a build hands the GL pass, and what sending it to another thread would cost (glass-120.md phase 5 step 5).
//
// Paints on foot on Marrow headless through a stub GL hook, then for each list the world pass is handed
// (the cells and every sink): its records, and the time structuredClone takes on it, which is what a postMessage
// of objects costs on each side. A packed hand-over would send the layers' float arrays instead; the layers'
// write cost is measured by movecost --glpt (`gl.draw*` and `gl.uploadSolids` on a build frame).
// Usage: node scripts/perf/build-weight.mjs [place] [--frames n]
import { serialize, deserialize } from 'node:v8';
import { openScene } from './scene.mjs';
import { stubCanvas } from '../shapes/dom-stub.mjs';
import { FPS_EYE, FOOT_NEAR, FOOT_TUNE } from '../../client/game/js/panels/foot-tune.js';

const args = process.argv.slice(2);
const place = args[0] && !args[0].startsWith('--') ? args[0] : 'marrow';
const fi = args.indexOf('--frames'), FR = fi >= 0 ? +args[fi + 1] : 6;
const REAL_NOW = performance.now.bind(performance);   // scene.mjs pins performance.now
const scene = await openScene({ record: false });
const { ws } = scene;
const glCanvas = stubCanvas('__bwgl', 640, 360);
let last = null;
ws.installGLWorld((cells, cam, o) => { last = { cells, o }; return { canvas: glCanvas, faces: 0 }; });
ws.RENDER_TUNE.glassLite = 1;
const view = (i) => scene.view(place, 'foot', {
  external: true, hideOwnShip: true, deckOverhead: true, airport: 'default', tune: { ...FOOT_TUNE }, nearMax: FOOT_NEAR,
  mapOffset: { x: 0.2 + i * 0.03, y: -0.1 }, heading: 20 + i,
  freeCam: { x: 0.3, y: 0.1, z: FPS_EYE, yaw: 20 + i, pitch: 0, roll: 0, fov: 1 },
});
// count the objects reachable from a value (arrays and plain objects), once each
const count = (v) => {
  const seen = new Set(); let objs = 0, nums = 0;
  const walk = (x) => {
    if (x === null || typeof x !== 'object') { if (typeof x === 'number') nums++; return; }
    if (seen.has(x)) return; seen.add(x);
    if (ArrayBuffer.isView(x)) { nums += x.length; return; }
    objs++;
    if (Array.isArray(x)) { for (const y of x) walk(y); if (x.groups) walk(x.groups); return; }
    for (const k in x) if (typeof x[k] !== 'function') walk(x[k]);
  };
  walk(v);
  return { objs, nums };
};
const clonable = (v, seen = new WeakMap()) => {
  // structuredClone throws on a function; copy without them, as a hand-over would have to
  if (v === null || typeof v !== 'object' || ArrayBuffer.isView(v)) return typeof v === 'function' ? undefined : v;
  if (seen.has(v)) return seen.get(v);
  const out = Array.isArray(v) ? [] : {};
  seen.set(v, out);
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) out[i] = clonable(v[i], seen); if (v.groups) out.groups = clonable(v.groups, seen); }
  else for (const k in v) { const y = v[k]; if (typeof y !== 'function') out[k] = clonable(y, seen); }
  return out;
};
for (let i = 0; i < FR; i++) scene.paint(view(i));
const L = last;
const lists = { cells: L.cells, sprites: L.o.sprites, strokes: L.o.strokes, decals: L.o.decals, curtain: L.o.curtain, scatter: L.o.scatter,
  ground: L.o.ground, bay: L.o.bay, ship: L.o.ship, fauna: L.o.fauna };
const rows = [];
let tObjs = 0, tNums = 0, tClone = 0, tRead = 0, tBytes = 0, tWire = 0;
for (const [k, v] of Object.entries(lists)) {
  if (!v) continue;
  const c = count(v), plain = clonable(v);
  // v8.serialize/deserialize is the structured clone a postMessage does, one side each (the DOM stub replaces structuredClone)
  let ms = 1e9, md = 1e9, buf = null;
  for (let r = 0; r < 3; r++) { const t0 = REAL_NOW(); buf = serialize(plain); const t1 = REAL_NOW(); deserialize(buf); const t2 = REAL_NOW(); ms = Math.min(ms, t1 - t0); md = Math.min(md, t2 - t1); }
  rows.push([k, Array.isArray(v) ? v.length : 0, c.objs, c.nums, ms, md, buf.length]);
  tObjs += c.objs; tNums += c.nums; tClone += ms; tRead += md; tBytes += c.nums * 4; tWire += buf.length;
}
scene.close();
console.log('list'.padEnd(10), 'records'.padStart(8), 'objects'.padStart(9), 'numbers'.padStart(10), 'write ms'.padStart(9), 'read ms'.padStart(8), 'MB'.padStart(6));
for (const [k, n, o, nu, ms, md, b] of rows) console.log(k.padEnd(10), String(n).padStart(8), String(o).padStart(9), String(nu).padStart(10), ms.toFixed(2).padStart(9), md.toFixed(2).padStart(8), (b / 1048576).toFixed(2).padStart(6));
console.log('total'.padEnd(10), ''.padStart(8), String(tObjs).padStart(9), String(tNums).padStart(10), tClone.toFixed(2).padStart(9), tRead.toFixed(2).padStart(8), (tWire / 1048576).toFixed(2).padStart(6));
console.log(`\nAs objects: ${tObjs} objects, ${(tWire / 1048576).toFixed(1)} MB cloned, ${tClone.toFixed(1)} ms to write on the build's thread and ${tRead.toFixed(1)} ms to read on the render thread.`);
console.log(`As floats: ${tNums} numbers, ${(tBytes / 1048576).toFixed(1)} MB as Float32, transferred for nothing.`);
