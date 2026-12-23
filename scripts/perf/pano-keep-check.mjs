// pano-keep-check: does a step out onto a balcony find the city still on the GPU?
//
//   node scripts/perf/pano-keep-check.mjs
//
// Inside a high room the page draws the city from the worker's six painted faces (windshield.js panoOnly), on an empty
// map. The GL pass took that map for another window, packed the city down to nothing, and packed and sent all of it again
// on the step out: 70 MB and 170 to 320 ms in one frame off a Solenne balcony, every time (sixty-fps.md, "The step out onto
// a balcony"). This paints live city, faces, balcony with RENDER_TUNE.panoKeep off and on, on a fake WebGL2, and checks:
//   - the step out builds no city, and going back in sends next to nothing;
//   - a frame on the faces makes exactly the draws it did, so the kept city isn't drawn into anything indoors;
//   - the balcony's city is the same city, vertex for vertex, and so it is when the map changed while you were inside;
//   - the hidden frames that draw that city before the first step out (windshield.js warmWindshield) each take a few tiles,
//     come to an end, and leave the step little to send and the room's own frame as it was.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openScene } from './scene.mjs';
import { FOOT_NEAR, FOOT_TUNE, METRE } from '../../client/game/js/panels/foot-tune.js';

globalThis.fetch = async (u) => {
  try {
    const b = readFileSync(fileURLToPath(String(u)));
    return { ok: true, status: 200, json: async () => JSON.parse(b.toString('utf8')), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  } catch { return { ok: false, status: 404 }; }
};
const clock = globalThis.performance;
const scene = await openScene({ record: false });
let written = 0, draws = 0, verts = 0;
const fns = {
  createBuffer: () => ({}), createVertexArray: () => ({}), createTexture: () => ({}), createFramebuffer: () => ({}), createRenderbuffer: () => ({}), createShader: () => ({}), createProgram: () => ({}),
  bufferData: (t, s) => { if (typeof s !== 'number' && s && s.length) written += s.length; },
  bufferSubData: (t, o, d, src = 0, len) => { written += len ?? d.length - src; },
  drawArrays: (m, at, n) => { draws++; verts += n; }, drawElements: (m, n) => { draws++; verts += n; },
  drawArraysInstanced: (m, at, n, k) => { draws++; verts += n * k; }, drawElementsInstanced: (m, n, t, o, k) => { draws++; verts += n * k; },
  getProgramParameter: () => true, getShaderParameter: () => true, getExtension: () => null, isContextLost: () => false, getUniformLocation: () => ({}), getAttribLocation: () => 1,
  getFramebufferAttachmentParameter: () => 0, checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
  getParameter: (q) => (q === 'MAX_TEXTURE_SIZE' ? 8192 : /BINDING/.test(String(q)) ? {} : 16), getContextAttributes: () => ({ antialias: true }),
  getShaderInfoLog: () => '', getProgramInfoLog: () => '', getSupportedExtensions: () => [], getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
  fenceSync: () => ({}), clientWaitSync: () => 0x911A, getSyncParameter: () => 0x9119,
};
const host = { id: 'pano-keep', width: 640, height: 360, clientWidth: 640, clientHeight: 360, style: {}, addEventListener() {}, removeEventListener() {},
  getBoundingClientRect: () => ({ width: 640, height: 360, left: 0, top: 0 }) };
const gl = new Proxy({}, { get: (o, k) => (k in fns ? fns[k] : k === '__raw' ? undefined : k === 'canvas' ? host : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) });
host.getContext = (t) => (t === 'webgl2' ? gl : null);
const ce = document.createElement.bind(document);
document.createElement = (t, ...a) => {
  const el = ce(t, ...a);
  if (String(t).toLowerCase() === 'canvas') { const g0 = el.getContext; el.getContext = (type, ...b) => (type === 'webgl2' ? gl : g0.call(el, type, ...b)); }
  return el;
};
const { installGL, glLastFrame } = await import('../../client/game/js/panels/gl/install.js');
const { liteStats } = await import('../../client/game/js/panels/gl/lite.js');
const { interiorRoomsOf } = await import('../../client/game/js/panels/room-interiors.js');
installGL(() => host);
const [STRIDE_FULL, STRIDE_PACKED] = ['FULL', 'PACKED'].map((k) => Number(readFileSync(new URL('../../client/game/js/panels/gl/context.js', import.meta.url), 'utf8').match(new RegExp('STRIDE_' + k + ' = (\\d+)'))[1]));
globalThis.__massDebug = true;   // the kept mass with its floats, to compare
const T = scene.ws.RENDER_TUNE;
T.glassLite = 1;

const AT = [915, 908];
const rooms = interiorRoomsOf({ tile: { x: AT[0], y: AT[1] }, rooms: [{ zone: 'zone_pano_keep', spec: { w: 5, d: 8, h: 3 }, pieces: [], frame: { entry: [4, 3], side: 180, face: 180, floor: 80 } }] }, { shift: null, lampOn: () => true });
const room = rooms[0], M = room.M;
const eyeAt = (v) => { const p = room.L.world(0, v, 0); return [0, 1, 2].map((i) => M[i] * p[0] + M[4 + i] * p[1] + M[8 + i] * p[2] + M[12 + i]); };
const a = eyeAt(3), b = eyeAt(-1), yaw = Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI;
const faces = [0, 1, 2, 3, 4, 5].map((i) => ({ seq: i + 1, pic: { width: 64, height: 64 }, lens: 1, eye: [0, 1.6, 0] }));
const v0 = scene.view(AT, 'cab', { hour: 13 });
let tNow = clock.now(), map = v0.map;
globalThis.performance = { ...clock, now: () => tNow };
const viewAt = (v, pano) => {
  const e = eyeAt(v), roofed = v >= 0;
  return { ...v0, map, external: true, hideOwnShip: true, deckOverhead: true, airport: 'default', tune: { ...FOOT_TUNE }, nearMax: FOOT_NEAR,
    mapOffset: { x: 0, y: 0 }, mapCenter: { x: AT[0], y: AT[1] }, interiorRooms: rooms, interiorInside: true, interiorFloorZ: M[14], interiorHome: AT.join(','), interiorHere: new Set([room.key]),
    roofed, pano: roofed && pano ? { room, faces, ground: 80 } : null, freeCam: { x: e[0], y: e[1], z: e[2] + 1.6 * METRE, yaw, pitch: 0, roll: 0, fov: 1 } };
};
const frame = (v, pano) => {
  tNow += 16; written = draws = verts = 0;
  scene.ws.paintWindshield('__perf', viewAt(v, pano));
  return { written, draws, verts };
};
// the hidden frames, as glass/foot-host.js warmBalcony sends them: `ms` 0 with the clock moving on by itself, so a go is
// one tile and then out of time
const warmUp = () => {
  const warm = { ms: 0, did: new Set(), more: 0 }, took = [];
  const still = tNow; let goes = 0;
  globalThis.performance = { ...clock, now: () => (tNow += 0.02) };
  do { const had = warm.did.size; if (scene.ws.warmWindshield('__perf', viewAt(-1, false), { ...warm, did: warm.did, set more(x) { warm.more = x; }, get more() { return warm.more; } }) < 0) return null; took.push(warm.did.size - had); } while (warm.more && ++goes < 600);
  globalThis.performance = { ...clock, now: () => tNow }; tNow = Math.max(tNow, still);
  return { goes: took.length, most: Math.max(...took), tiles: warm.did.size, left: warm.more };
};
// the mass on the card, tile by tile in no order (a kept buffer's slots are where they fell): each tile's vertices as bits,
// hashed. Floats a vertex: the buffer's one layout, worked out from the vertices the last build says it holds (keptFresh)
const massOf = () => {
  const m = glLastFrame()?.mass;
  if (!m || !m.data || !m.ranges.length) return null;
  const st = T.glPackVert > 0 ? STRIDE_PACKED : STRIDE_FULL, u = new Uint32Array(m.data.buffer, m.data.byteOffset, m.data.length);
  const tile = (r) => { let h = 0x811c9dc5; for (let k = r.at * st; k < (r.at + r.n) * st; k++) h = Math.imul(h ^ u[k], 16777619); return r.n + ':' + (h >>> 0); };
  return { n: m.ranges.length, sig: m.ranges.map(tile).sort().join('|'), shift: m.shift.join(',') };
};
const problems = [];
const ok = (what, pass, more = '') => { if (!pass) problems.push(what + (more ? ': ' + more : '')); };
for (let k = 0; k < 150 && !(liteStats().faceHits > 0); k++) { frame(3, false); await new Promise((r) => setTimeout(r, 15)); }
ok("GLASS Lite's bake loaded", liteStats().faceHits > 0);

const EDIT = v0.map.map((row) => row.slice());
const mid = (EDIT.length - 1) / 2;
let took = 0;
for (let y = 0; y < EDIT.length && took < 3; y++) for (let x = 0; x < EDIT.length && took < 3; x++) if (EDIT[y][x].bt && Math.hypot(x - mid, y - mid) > 3) { EDIT[y][x] = { kind: 'land', biome: 'city', flr: 0 }; took++; }
const walk = (keep) => {
  T.panoKeep = keep; map = v0.map;
  for (let i = 0; i < 6; i++) frame(2, false);
  const live = massOf();
  let inside; for (let i = 0; i < 8; i++) inside = frame(1, true);
  tNow += 20000;   // a while indoors: the kept groups' own stores forget after 3 s
  inside = frame(1, true);
  const was = glLastFrame()?.builds;
  const out = frame(-0.2, true), city = massOf(), rebuilt = glLastFrame()?.builds - was;
  for (let i = 0; i < 4; i++) frame(-0.5, true);
  const back = frame(0.5, true);
  for (let i = 0; i < 3; i++) frame(1, true);
  map = EDIT;   // three buildings gone while you're inside
  for (let i = 0; i < 3; i++) frame(1, true);
  frame(-0.2, true);
  return { live, inside, out, city, rebuilt, back, edited: massOf() };
};
walk(0);   // once for the first sights: the sky's cube, the arms' first capture
const off = walk(0), on = walk(1);
// and the hidden frames, from the room, a while after the street was last drawn
map = v0.map; T.panoKeep = 1;
for (let i = 0; i < 6; i++) frame(2, false);
for (let i = 0; i < 4; i++) frame(1, true);
tNow += 20000;
const before = frame(1, true), hidden = warmUp(), after = frame(1, true), eased = frame(-0.2, true);
scene.close();
globalThis.performance = clock;
const m = (x) => (x / 1e6).toFixed(2) + 'M floats';
ok('there is a city to keep', !!off.live && off.live.n > 50, off.live ? off.live.n + ' tiles' : 'no mass');
ok('with panoKeep 0 the step out builds the city again (or this checks nothing)', off.rebuilt === 1 && off.out.written > 5e6, off.rebuilt + ' builds, ' + m(off.out.written));
// (what's left is the street's kept groups, which forget after RENDER_TUNE.retainMs whatever the mass does)
ok('with it on the step out builds nothing', on.rebuilt === 0 && on.out.written < off.out.written / 2, on.rebuilt + ' builds, ' + m(on.out.written) + ' against ' + m(off.out.written));
ok('and going back in sends next to nothing', on.back.written < 1e5, m(on.back.written));
ok('a frame on the faces makes the draws it made before', on.inside.draws === off.inside.draws && on.inside.verts === off.inside.verts, `${on.inside.draws} draws, ${on.inside.verts} vertices against ${off.inside.draws}, ${off.inside.verts}`);
ok('the city off the balcony is the city it was', on.city?.sig === off.city?.sig && on.city?.sig === on.live?.sig && on.city?.shift === off.city?.shift, `${on.city?.n} tiles against ${off.city?.n}`);
ok('and a map that changed while you were inside is the one you step out to', took === 3 && on.edited?.sig === off.edited?.sig && on.edited?.sig !== on.city?.sig, `${on.edited?.n} tiles against ${off.edited?.n}`);
ok('the hidden frames end, a piece at a time', !!hidden && hidden.left === 0 && hidden.tiles > 100 && hidden.most <= 3 && hidden.goes > 30, JSON.stringify(hidden));
ok('they leave the room\'s frame as it was', after.draws === before.draws && after.verts === before.verts, `${after.draws} draws, ${after.verts} vertices against ${before.draws}, ${before.verts}`);
// (the street's kept groups are still there, about 2M; the rest is what a first frame outside streams anyway)
ok('and the step out after them finds the kept groups there', eased.written < on.out.written * 0.65, m(eased.written) + ' against ' + m(on.out.written));
if (problems.length) { for (const p of problems) console.error('  ✗ ' + p); console.error(`✗ pano-keep-check: ${problems.length} failed`); process.exit(1); }
console.log(`✓ pano-keep-check: the step out sends ${m(on.out.written)}, not ${m(off.out.written)}; ${on.city.n} tiles kept, the same city, and an edit indoors shows; ${hidden.goes} hidden frames took ${hidden.tiles} tiles and left it ${m(eased.written)}`);
process.exit(0);
