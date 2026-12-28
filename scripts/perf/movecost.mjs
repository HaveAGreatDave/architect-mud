// movecost: what a MOVING camera re-sends and re-runs, frame by frame.
//
//   node scripts/perf/movecost.mjs [place] [seat] [--resend N] [--recentre] [--intern] [--frames N]
//     [--turn deg] [--speed tiles] [--prof] [--why] [--rows] [--tune k=v,...] [--gl] [--heading deg] [--alloc]
//     [--glhash] [--set name=value,...] [--steady-cpu file.cpuprofile] [--fly] [--cls name]
//
// ⚠ `--fly` IS WHAT A PLAYER HAS: the comic look on (settings.js moved everybody to it) and every dial, readout and
// control moving. Without it a seat's cabin sits still and its ink isn't drawn, and that hid 2 to 33 ms a frame
// until 2026-12-28. `--cls divebomber` sits the seat in another craft's cabin (SHELL_CLASS in interior-shell.js).
//
// `--steady-cpu <file>` writes a CPU profile of the settled frames only (from frame 30): the first frames carry seconds of
// cold model capture and bird perches that drown a steady cost. Read it in Chrome's DevTools (Performance, load profile).
//
// `--glhash` (with --gl) prints one hash of every buffer write the fake GL took, by buffer and with the bytes sent,
// so two runs that must make the same GL writes can be compared (one walk's are: scripts/perf/hand-check.mjs). `--set` sets
// globalThis[name] before the first paint (a number, or true/false), for switches that aren't RENDER_TUNE keys.
//
// `--alloc` samples the heap over the settled frames (garbage included) and prints MB a frame and the
// functions that allocate the most, as scripts/perf/alloc.mjs --detail does for its fixed scenes.
//
// `place` is a PLACES name or a world tile `x,y` (a cab at the South Lock: `911,925 cab --heading 0`).
//
// Every other perf tool turns the heading over a fixed tile, which never moves `mapOffset`. A real
// flight or drive moves it every frame, and the server sends a fresh map window (fresh cell objects)
// on every context push, every TICK_MS (3 s). This flies straight ahead at the seat's speed, hands the
// sprite, stroke and decal sinks to a gl/context.js view under a fake WebGL2 that counts the floats
// written per frame, and with `--resend N` replaces the map with a deep copy every N frames, as the
// wire does. `--recentre` also moves the window's centre to the craft's tile at each resend, as the
// server does, and `--intern` takes each resend through panels/map-intern.js as the client does.
// Prints per-frame floats written, decal draws, kept-arm counters and, with `--prof`, phase times.
//
// `--gl` runs the real GL world pass (gl/install.js, world.js, context.js) under the fake WebGL2
// instead of a stub hook, so `world:gl` and the floats written include the mass buffer: the cost a
// recentre pays there (RENDER_TUNE.massKeep) is invisible without it.
//
// `--room F` paints the view off a balcony on floor F of the place's tile, as room-view.js viewOf builds it:
// external, the own ship hidden, a free camera at the floor's eye height turning with --turn, and the balcony's
// tune (farMax 30, the near rings closer in). Use the cockpit seat for its 36-tile window. The cockpit's own
// plane stays out of the numbers, which it didn't without this: it was most of the per-frame solids.
//
// `--lite` turns GLASS Lite on (RENDER_TUNE.glassLite = 1), the default on every device since
// 2026-11-10. The bake's chunks are read off disk; the first frames run before they've loaded, and
// the 30 settling frames the summary skips cover that. The sprite, stroke and decal
// counts are then the pass's own, not a separate view's.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openScene, PLACES } from './scene.mjs';
import { m2t } from '../../client/shared/world-scale.js';
import { internMap } from '../../client/game/js/panels/map-intern.js';
import { FPS_EYE, FOOT_NEAR, FOOT_TUNE } from '../../client/game/js/panels/foot-tune.js';
const { createGLView } = await import(new URL('../../client/game/js/panels/gl/context.js', import.meta.url).href);

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const pos = args.filter((a, i) => !a.startsWith('--') && !(i && args[i - 1].startsWith('--')));
const place = pos[0] || 'halcyon', seat = pos[1] || 'cockpit';
const FRAMES = Number(opt('--frames', 240)), RESEND = Number(opt('--resend', 0));
const LITE = args.includes('--lite');
// gl/lite.js fetches its chunks relative to its own URL, which in Node is a file URL.
if (LITE) globalThis.fetch = async (u) => {
  try {
    const b = readFileSync(fileURLToPath(String(u)));
    return { ok: true, status: 200, json: async () => JSON.parse(b.toString('utf8')), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  } catch { return { ok: false, status: 404 }; }
};

function fakeView() {
  let written = 0, draws = 0, binds = 0;
  const fns = {
    createBuffer: () => ({}), createVertexArray: () => ({}), createTexture: () => ({}),
    bufferData: (t, size) => { if (t === 'ARRAY_BUFFER' && typeof size !== 'number' && size) written += size.length; },
    bufferSubData: (t, off, data, src = 0, len) => { if (t === 'ARRAY_BUFFER') written += len ?? data.length - src; },
    // instanced and indexed draws count as one too (gl/sprites.js, strokes.js and decals.js, docs/proposals/glass-120.md phase 2)
    drawArrays: () => { draws++; }, drawArraysInstanced: () => { draws++; }, drawElements: () => { draws++; }, bindTexture: () => { binds++; },
    getProgramParameter: () => true, getShaderParameter: () => true, getExtension: () => null, isContextLost: () => false,
    getUniformLocation: () => ({}), getAttribLocation: () => 1, getParameter: () => 0, checkFramebufferStatus: () => 'COMPLETE',
    getContextAttributes: () => ({}),
  };
  const gl = new Proxy({}, { get: (o, k) => (k in fns ? fns[k] : k === '__raw' ? undefined : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) });
  const view = createGLView({ width: 640, height: 360, getContext: () => gl, addEventListener() {} }, {});
  return { view, take: () => { const r = { written, draws, binds }; written = draws = binds = 0; return r; } };
}

const clock = globalThis.performance;   // the real one: openScene freezes it
let ALLOC = null;
// `--steady-cpu <file>`: a CPU profile of the settled frames only (the first 30 carry seconds of cold model capture)
const STEADY = args.includes('--steady-cpu') ? args[args.indexOf('--steady-cpu') + 1] : null;
let CPUS = null;
if (STEADY) { const inspector = await import('node:inspector/promises'); CPUS = new inspector.Session(); CPUS.connect(); await CPUS.post('Profiler.enable'); await CPUS.post('Profiler.setSamplingInterval', { interval: 200 }); }
if (args.includes('--alloc')) {
  const inspector = await import('node:inspector/promises');
  ALLOC = new inspector.Session(); ALLOC.connect(); await ALLOC.post('HeapProfiler.enable');
}
const scene = await openScene({ record: false });
if (args.includes('--why')) scene.ws.armKeepWhy.on = true;
let hook = null;
const GLW = args.includes('--gl');
for (const kv of (args.includes('--set') ? args[args.indexOf('--set') + 1] : '').split(',').filter(Boolean)) {
  const [k, v] = kv.split('='); globalThis[k] = v === 'true' ? true : v === 'false' ? false : Number(v);
}
// --glhash: FNV-1a over every buffer write (the buffer's number, the call, its offsets, and the floats as bits)
const GLHASH = args.includes('--glhash');
let glH = 0x811c9dc5 >>> 0, glN = 0, bufN = 0;
const bound = {};
// and per buffer (`--glhash all` prints each buffer's: id, writes, hash), to find which buffer differs
const perBuf = new Map();
let curBuf = 0;
const hmix = (x) => { glH = Math.imul(glH ^ (x >>> 0), 16777619) >>> 0; const e = perBuf.get(curBuf) || [0, 0x811c9dc5 >>> 0]; e[1] = Math.imul(e[1] ^ (x >>> 0), 16777619) >>> 0; perBuf.set(curBuf, e); };
const hbytes = (data, src, n) => { const u = new Uint32Array(data.buffer, data.byteOffset + src * 4, n); for (let i = 0; i < n; i++) hmix(u[i]); };
let glWritten = 0;
// `--tally`: each buffer write charged to the first caller outside stream.js and retain.js, as file:function
const byCaller = (n) => {
  const T = globalThis.__solidsTally; if (!T || !T.sig) return;
  const st = (new Error().stack || '').split('\n').slice(2);
  const f = st.find((l) => /panels\//.test(l) && !/stream\.js|retain\.js/.test(l)) || st[0] || '?';
  const m = f.match(/at (\S+) .*?([\w-]+\.js)/) || f.match(/([\w-]+\.js)/);
  const k = m ? (m[2] ? m[2] + ':' + m[1] : m[1]) : f.trim();
  (T.bufs || (T.bufs = {}))[k] = (T.bufs[k] || 0) + n;
};
// `--who`: samples where bare { p, rgb, a } solids are pushed (one in 20), by the file:line that made them
if (args.includes('--who')) {
  const push0 = Array.prototype.push; let k = 0; globalThis.__whoTally = {};
  Array.prototype.push = function (...xs) {
    const q = xs[0];
    // `--who strokes`: stroke records ({ a, b, w }) instead, the streamed ones only (no world width `wr`)
    // `--who solids`: every solids record ({ p, rgb, a }, lit or not), the loose ones context.js streams (not a group)
    const mode = args[args.indexOf('--who') + 1];
    const want = mode === 'strokes'
      ? q && q.a && q.b && q.w !== undefined && !q.wr && Array.isArray(q.a)
      : mode === 'solids' ? q && q.p && q.rgb && q.a !== undefined && Array.isArray(q.p)
      : q && q.p && q.rgb && q.a !== undefined && !q.n;
    // where each record was first pushed, then counted when context.js streams it (`rest`, not a group)
    if (want && xs.length === 1 && (mode === 'strokes' || mode === 'solids')) {
      const O = globalThis.__whoOrigin || (globalThis.__whoOrigin = new WeakMap());
      // `--who-depth N`: how many callers each origin names (3)
      const depth = args.includes('--who-depth') ? +args[args.indexOf('--who-depth') + 1] || 3 : 3;
      const st = (new Error().stack || '').split('\n').slice(2, 2 + Math.max(3, depth)).map((l) => (l.match(/[\w-]+\.js:\d+/) || [])[0]);
      if (!O.has(q)) O.set(q, st.join(' < '));
      else if (/^context\.js/.test(st[0] || '')) { const o = 'streamed from ' + O.get(q); globalThis.__whoTally[o] = (globalThis.__whoTally[o] || 0) + 1; }
      return push0.apply(this, xs);
    }
    if (want && xs.length === 1 && (++k % 20) === 0) {
      const st = (new Error().stack || '').split('\n').slice(2, 5).map((l) => (l.match(/[\w-]+\.js:\d+/) || [])[0]).join(' < ');
      globalThis.__whoTally[st] = (globalThis.__whoTally[st] || 0) + 20;
    }
    return push0.apply(this, xs);
  };
}
if (GLW) {
  // The pass makes its own canvases through document.createElement, so they get the fake context too.
  const fns = {
    bindBuffer: (t, b) => { bound[t] = b; },
    copyBufferSubData: (rt, wt, ro, wo, n) => { if (GLHASH) { glN++; curBuf = bound[wt]?.id || 0; hmix(3); hmix(bound[rt]?.id || 0); hmix(bound[wt]?.id || 0); hmix(ro); hmix(wo); hmix(n); } },
    createBuffer: () => ({ id: ++bufN }), createVertexArray: () => ({}), createTexture: () => ({}), createFramebuffer: () => ({}), createRenderbuffer: () => ({}),
    createShader: () => ({}), createProgram: () => ({}),
    bufferData: (t, size) => {
      if (GLHASH) { glN++; curBuf = bound[t]?.id || 0; hmix(1); hmix(bound[t]?.id || 0); if (typeof size === 'number') hmix(size); else if (size instanceof Float32Array) hbytes(size, 0, size.length); else if (size) hmix(size.byteLength || 0); }
      if (typeof size !== 'number' && size && size.length) { glWritten += size.length; byCaller(size.length); }
    },
    bufferSubData: (t, off, data, src = 0, len) => {
      const n = len ?? (data.length - src); glWritten += n; byCaller(n);
      if (GLHASH && data instanceof Float32Array) { glN++; curBuf = bound[t]?.id || 0; hmix(2); hmix(bound[t]?.id || 0); hmix(off); hmix(n); hbytes(data, src, n); }
    },
    getProgramParameter: () => true, getShaderParameter: () => true, getExtension: () => null, isContextLost: () => false,
    getUniformLocation: () => ({}), getAttribLocation: () => 1,
    // ⚠ THE NAME, NOT THE NUMBER: the proxy hands constants back as their names, so gl.FRAMEBUFFER_COMPLETE
    // is this string. With 0x8CD5 every framebuffer failed and the prop and lamp maps never ran here.
    checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
    getParameter: (q) => (q === 'MAX_TEXTURE_SIZE' ? 8192 : 16), getContextAttributes: () => ({ antialias: true }),
    getShaderInfoLog: () => '', getProgramInfoLog: () => '', getSupportedExtensions: () => [],
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    fenceSync: () => ({}), clientWaitSync: () => 0x911A, getSyncParameter: () => 0x9119,
  };
  const host = { id: 'movecost', width: 640, height: 360, clientWidth: 640, clientHeight: 360, style: {}, addEventListener() {}, removeEventListener() {},
    getBoundingClientRect: () => ({ width: 640, height: 360, left: 0, top: 0 }) };
  const gl = new Proxy({}, { get: (o, k) => (k in fns ? fns[k] : k === '__raw' ? undefined : k === 'canvas' ? host : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? k : () => ({})) });
  host.getContext = (t) => (t === 'webgl2' ? gl : null);
  const ce = document.createElement.bind(document);
  document.createElement = (t, ...a) => {
    const el = ce(t, ...a);
    if (String(t).toLowerCase() === 'canvas') { const g0 = el.getContext; el.getContext = (type, ...b) => (type === 'webgl2' ? gl : g0.call(el, type, ...b)); }
    return el;
  };
  const { installGL } = await import(new URL('../../client/game/js/panels/gl/install.js', import.meta.url).href);
  installGL(() => host);
} else scene.ws.installGLWorld((cells, cam, o) => { hook = { cam, o }; return { canvas: { width: 640, height: 360 }, faces: 0 }; });
if (LITE) {
  scene.ws.RENDER_TUNE.glassLite = 1;
  if (!GLW) scene.ws.installGLLite((await import(new URL('../../client/game/js/panels/gl/lite.js', import.meta.url).href)).liteView);
}
for (const kv of (opt('--tune', '') || '').split(',').filter(Boolean)) { const [k, v] = kv.split('='); scene.ws.RENDER_TUNE[k] = Number(v); }
const G = fakeView();
const at = /^-?\d+,-?\d+$/.test(place) ? place.split(',').map(Number) : place;
const H0 = Number(opt('--heading', 0));
// `--fly`: the instruments of a frame i/60 s into a gentle weave.
const FLY = args.includes('--fly'), CLS = opt('--cls', null);
const flying = (i) => { const t = i / 60, s = Math.sin; return {
  powered: true, engineOn: true, altOn: true, gearAnim: 1, hull: 1, vne: 200, ias: 120 + t * 2, alt: 500 + t * 9, vsi: 300 + 40 * s(t), pitch: 2 * s(t), bank: 6 * s(t * 0.7),
  ownHdg: H0 + t * 3, rpmFrac: 0.7 + 0.02 * s(t * 2), throttle: 0.7 + 0.05 * s(t), fuel: 0.8 - t / 900, oilTemp: 0.5, stick: { x: 0.2 * s(t * 2), y: 0.1 * Math.cos(t) }, rudder: 0.1 * s(t),
  mph: 40 + t, steer: 0.2 * s(t), gearLabel: '4', propPhase: t * 30 }; };
if (FLY) globalThis.__houseComic = 1;
const ROOM = opt('--room', null);
const roomView = () => {
  if (ROOM == null) return {};
  const fxK = scene.ws.viewLatFocal(1000, null) / 500, vfK = scene.ws.viewFocal(1000, 1) / 1000;
  const fy = vfK * 640 / 180, k = 1 / (Math.tan(72 * Math.PI / 360) * fy);
  return { external: true, hideOwnShip: true, bare: true, noWxBadge: true, still: true, nearStill: true, height: 0, speed: 0,
    tune: { farMax: 30, lodNear: 4, lodFar: 9, decoFar: 4, glowFar: 8, shadowFar: 3, signFar: 4, perfDS: 0 },
    freeCam: { x: 0.2, y: 0.2, z: m2t(Number(ROOM) * 3.2 + 1.6), yaw: 0, pitch: -0.25, roll: 0, fov: k } };
};
// `foot` paints the street on foot as the street view does (freelook-view.js, tools/modelshop/route.js marrow-foot):
// a free camera at standing height, FOOT_TUNE's rings, the near plane brought in. No people: the bench route has them.
const footView = () => {
  if (seat !== 'foot') return {};
  return { external: true, hideOwnShip: true, deckOverhead: true, airport: 'default', tune: { ...FOOT_TUNE }, nearMax: FOOT_NEAR,
    freeCam: { x: 0.3, y: 0, z: FPS_EYE, yaw: H0, pitch: 0, roll: 0, fov: 1 } };
};
// `--people N`: N pedestrians as the server sends them, stood on open ground within 8 tiles, seeded from the
// place (the Modelshop's routePeople, so the same crowd the marrow-foot route draws). The game had 107 on Marrow.
// ⚠ UNDER THE FAKE WEBGL THEY AREN'T DRAWN: the figure bake never finishes here, so `actors` reads 0 and the
// paint only pays for placing them. Their real cost is the Modelshop's marrow-foot-game route, on a GPU.
const PEOPLE = Number(opt('--people', 0));
const peopleView = async () => {
  if (!PEOPLE) return {};
  const { routePeople } = await import(new URL('../../tools/modelshop/routes.js', import.meta.url).href);
  const W = JSON.parse(readFileSync(new URL('../../client/game/flightsim-world.json', import.meta.url), 'utf8'));
  const [px, py] = Array.isArray(at) ? at : PLACES[at];
  return { actors: routePeople({ from: [px, py], people: PEOPLE }, [[px, py]], W.cells) };
};
const v0 = scene.view(at, seat, { hour: Number(opt('--hour', 13)), heading: H0, ...roomView(), ...footView(), ...(await peopleView()) });
// `--tally`: the loose solids records each frame streams, by their keys (gl/context.js uploadSolids). Needs --gl.
globalThis.__frameLate = {};
if (args.includes('--tally')) globalThis.__solidsTally = { sig: {}, dist: {} };
const TUNE_V = (opt('--tune', '') || '').split(',').filter(Boolean);
if (ROOM != null) for (const kv of TUNE_V) { const [k, v] = kv.split('='); v0.tune[k] = Number(v); }
const clone = (map) => map.map((row) => row.map((c) => JSON.parse(JSON.stringify(c))));
let map = v0.map;
if (LITE) {
  // Lite answers null until the chunk under the window has loaded, which needs the event loop.
  const { liteStats } = await import(new URL('../../client/game/js/panels/gl/lite.js', import.meta.url).href);
  for (let k = 0; k < 100 && !(liteStats().faceHits > 0); k++) {
    scene.ws.paintWindshield('__perf', v0);
    await new Promise((r) => setTimeout(r, 20));
  }
  if (!(liteStats().faceHits > 0)) { console.error('movecost --lite: the bake never loaded', JSON.stringify(liteStats())); process.exit(1); }
}
const [X0, Y0] = Array.isArray(at) ? at : PLACES[place];
let k = 0;   // whole tiles the window's centre has moved north
const t0 = clock.now();
let tNow = t0;
// --prof runs the real clock (the profiler times with it), so the scene clock runs as fast as the
// frames do, as in the game; without it the clock steps 16 ms a frame and runs can be compared exactly.
const PROF = args.includes('--prof'), ROWS = args.includes('--rows');
if (PROF) { globalThis.performance = clock; scene.ws.setWindshieldProfiler(true); }
else globalThis.performance = { ...clock, now: () => tNow };
const PHASES = ['world:build', 'world:sweep', 'world:occlude', 'world:shadow', 'world:arms', 'world:street', 'world:fauna', 'world:gl', 'surfaces', 'ground', 'street:kit', 'street:lamps', 'street:signals', 'street:actors', 'street:rooms'];
const st = scene.ws.armKeepStats, snap = () => ({ ...st });
const rows = [];
// Straight north at about the seat's speed in tiles a frame. Between resends the window stays put and
// the craft slides across it (`mapOffset`), as the client does between pushes.
const TURN = Number(opt('--turn', 0));
const SPEED = Number(opt('--speed', seat === 'cab' ? 0.01 : 0.02));
for (let i = 0; i < FRAMES; i++) {
  tNow = t0 + i * 16;
  const dist = i * SPEED;
  if (RESEND && i && i % RESEND === 0) {
    const k0 = k;
    if (args.includes('--recentre')) k = Math.round(dist);
    const fresh = clone(scene.view([X0, Y0 - k], seat).map);
    map = args.includes('--intern') ? internMap(map, X0, Y0 - k0, fresh, X0, Y0 - k) : fresh;
  }
  const y = -(dist - k);
  if (PROF) scene.ws.setWindshieldProfiler(true, ROWS ? { arms: true } : {});
  if (PROF && ROWS) globalThis.__passCpu = {};   // the GL pass's own stages, as `cpu:<pass>` (gl/core/timer.js)
  // `--glpt` with --rows: each GL view method's CPU this frame, as `gl.<name>` (gl/world.js times them under window.__glPT)
  const GPT = ROWS && args.includes('--glpt') ? (globalThis.window.__glPT || (globalThis.window.__glPT = {})) : null, gpt0 = GPT ? { ...GPT } : null;
  const s0 = snap(), w0 = clock.now();
  // On foot the walker moves the free camera across the window, not the window's offset.
  const fc = v0.freeCam ? { freeCam: { ...v0.freeCam, yaw: H0 + i * TURN, ...(seat === 'foot' ? { y } : null) } } : null;
  if (i === 30 && CPUS) await CPUS.post('Profiler.start');
  if (i === 30 && ALLOC) await ALLOC.post('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  if (i === 30 && globalThis.__solidsTally) globalThis.__solidsTally = { sig: {}, dist: {} };   // count settled frames only
  scene.ws.paintWindshield('__perf', { ...v0, map, mapCenter: { x: X0, y: Y0 - k }, heading: H0 + i * TURN, mapOffset: seat === 'foot' ? { x: 0, y: 0 } : { x: 0.3, y }, ...(CLS ? { cls: CLS } : null), ...(FLY ? flying(i) : null), ...fc });
  const paintMs = clock.now() - w0;
  let glMs = 0, g, o;
  if (GLW) {
    g = { written: glWritten, draws: 0, binds: 0 }; glWritten = 0;
    o = { sprites: [], strokes: [], decals: [] };
  } else {
    const { cam } = hook; o = hook.o;
    G.take();
    const u0 = clock.now();
    G.view.drawSprites(cam, o.sprites, 360, 1);
    G.view.drawStrokes(cam, o.strokes, 360);
    G.view.drawDecals(cam, o.decals, 360, 0, null, null);
    glMs = clock.now() - u0;
    g = G.take();
  }
  const s1 = snap();
  const ph = {}; if (PROF) { const S = scene.ws.perfSnapshot(), t = S.t; for (const k of PHASES) ph[k] = t[k] || 0; if (ROWS) for (const k in t) if (!(k in ph)) ph[k] = t[k];
    // with --rows, each building type's arm time this frame, as `arm:<type>` (the profiler's PERF.arm)
    if (ROWS) for (const k in S.arm) if (S.arm[k].ms > 0.5) ph['arm:' + k] = S.arm[k].ms; }
  if (GPT) for (const k in GPT) { const ms = GPT[k] - (gpt0[k] || 0); if (ms > 0.02) ph['gl.' + k] = ms; }
  if (PROF && ROWS && globalThis.__passCpu) for (const [k, v] of Object.entries(globalThis.__passCpu)) { const ms = typeof v === 'number' ? v : v && (v.ms ?? v.t); if (ms > 0.5) ph['cpu:' + k] = ms; }
  const d = {}; for (const k in s1) d[k] = s1[k] - s0[k];
  rows.push({ i, paintMs, glMs, ...g, ...d, ...ph, nSp: o.sprites.length, nSt: o.strokes.length, nDe: o.decals.length, grp: (o.sprites.groups || []).length + (o.decals.groups || []).length + (o.strokes.groups || []).length });
}
globalThis.performance = clock;
if (CPUS) { const { profile } = await CPUS.post('Profiler.stop'); (await import('node:fs')).writeFileSync(STEADY, JSON.stringify(profile)); }
scene.close();
const settled = rows.slice(30);
if (ALLOC) {
  const { profile } = await ALLOC.post('HeapProfiler.stopSampling');
  const self = new Map(); let total = 0;
  const walk = (n) => {
    const sz = n.selfSize || 0; total += sz;
    if (sz) { const cf = n.callFrame; const k = (cf.functionName || '(anon)') + ' ' + (cf.url.split('/').pop() || '') + ':' + (cf.lineNumber + 1); self.set(k, (self.get(k) || 0) + sz); }
    for (const ch of n.children || []) walk(ch);
  };
  walk(profile.head);
  const n = FRAMES - 30, mb = (x) => (x / n / 1048576).toFixed(3);
  console.log(`  allocated ${mb(total)} MB a frame over ${n} settled frames; the top allocators (MB a frame):`);
  for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`    ${mb(v).padStart(7)}  ${k}`);
}
const med = (k) => { const a = settled.map((r) => r[k]).sort((x, y) => x - y); return a[a.length >> 1]; };
const max = (k) => Math.max(...settled.map((r) => r[k]));
const sum = (k) => settled.reduce((s, r) => s + r[k], 0);
console.log(`${place} ${seat}, ${FRAMES} frames moving${RESEND ? `, map resent every ${RESEND}${args.includes('--recentre') ? ', recentred' : ''}${args.includes('--intern') ? ', interned' : ''}` : ''}${opt('--tune', '') ? ', tune ' + opt('--tune') : ''}`);
console.log(`  paint ms   median ${med('paintMs').toFixed(1)}  max ${max('paintMs').toFixed(1)}`);
console.log(`  layer ms   median ${med('glMs').toFixed(2)}  max ${max('glMs').toFixed(2)}`);
console.log(`  floats written/frame  median ${med('written')}  max ${max('written')}`);
console.log(`  layer draws/frame median ${med('draws')}, texture binds ${med('binds')}`);
console.log(`  records/frame: sprites ${med('nSp')}, strokes ${med('nSt')}, decals ${med('nDe')}, retained groups ${med('grp')}`);
console.log(`  kept arms over ${settled.length} frames: replayed ${sum('replayed')}, probing ${sum('probing')}, kept ${sum('kept')}, live ${sum('live')}, liveRun ${sum('liveRun')}, gap ${sum('gap')}, near ${sum('near')}, rechecked ${sum('rechecked')}`);
if (args.includes('--why')) { for (const [t, r] of Object.entries(scene.ws.armKeepWhy.by)) { console.log('    ' + t + ' ' + JSON.stringify(r.why)); for (const d of r.diff) console.log('      ' + d); } const tally = {}; for (const r of Object.values(scene.ws.armKeepWhy.by)) for (const [w, n] of Object.entries(r.why)) tally[w] = (tally[w] || 0) + n; console.log('  why:', JSON.stringify(tally)); }
{ const p = settled.map((r) => r.paintMs).sort((a, b) => a - b), q = (x) => p[Math.floor(x * (p.length - 1))].toFixed(1);
  console.log(`  paint ms   p90 ${q(0.9)}  p99 ${q(0.99)}  total ${p.reduce((a, b) => a + b, 0).toFixed(0)}`); }
if (GLHASH) console.log(`  glhash ${glH.toString(16)} over ${glN} buffer writes`);
if (GLHASH && args[args.indexOf('--glhash') + 1] === 'all') for (const [id, e] of [...perBuf].sort((a, b) => a[0] - b[0])) console.log(`  buf ${id} ${e[1].toString(16)}`);
if (PROF) console.log('  phases (median ms): ' + PHASES.map((k) => `${k} ${med(k).toFixed(2)}`).join(', '));
if (globalThis.__solidsTally) {
  const T = globalThis.__solidsTally, n = T.frames || 1, per = (x) => Math.round((x || 0) / n);
  console.log(`  solids/frame: loose ${per(T.loose)}, groups ${per(T.groups)} (${per(T.groupRecs)} records), inst ${per(T.inst)}, actors ${per(T.actors)}`);
  for (const [k, v] of Object.entries(T.sig).sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`    ${String(per(v)).padStart(6)}  ${k}`);
  if (T.dist) { console.log('  loose records by kind and distance (tiles):'); for (const [k, v] of Object.entries(T.dist).sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`    ${String(per(v)).padStart(6)}  ${k}`); }
  if (T.bufs) { console.log('  floats written/frame by buffer size class:'); for (const [k, v] of Object.entries(T.bufs).sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`    ${String(per(v)).padStart(8)}  ${k}`); }
}
if (globalThis.__frameLate) console.log('  late frames (frameBudget):', JSON.stringify(globalThis.__frameLate));
if (globalThis.__whoTally) { console.log(`  bare { p, rgb, a } pushes over ${FRAMES} frames, sampled:`); for (const [k, v] of Object.entries(globalThis.__whoTally).sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`    ${String(Math.round(v / FRAMES)).padStart(6)}/frame  ${k}`); }
if (args.includes('--rows')) for (const r of rows) console.log(JSON.stringify(r));
