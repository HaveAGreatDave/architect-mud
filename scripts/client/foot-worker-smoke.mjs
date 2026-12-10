// foot-worker:smoke: the street on foot painted in a worker (docs/proposals/glass-worker.md, phase 1).
// glass/foot-host.js decides each frame whether the worker or the page paints, and posts the worker what changed.
// Under the DOM stub there's no WebGL and no real worker, so a stand-in Worker keeps every message the host posts,
// and this holds the host to its rules:
//   - on by default, and with it at 0 nothing is started;
//   - on, the canvas goes over in `start` with its CSS size, and later frames send only what changed;
//   - every message can be posted (structured clone): a function slipped into the view is the failure this exists for,
//     and the marrow-foot fixture's view drops no key;
//   - your body goes as a record with its look apart, sent again only when it's another object;
//   - the rooms go as their plain source, once per version, and each frame names the keys drawn;
//   - a room on a vessel, a body in a zone's skin, or a camera the worker can't take gives the page the street back;
//   - the last frame reaches the page's readers through the grab (footLastFrame);
//   - the worker handles every message type the host posts, and fake-page.js sizes the canvas from the page's box.
// It doesn't run the worker or paint: that's the harness's job in the browser.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stubCanvas } from '../shapes/dom-stub.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let n = 0, bad = 0;
const check = (name, ok, why = '') => { n++; if (!ok) { bad++; console.log(`  ✗ ${name}${why ? ' (' + why + ')' : ''}`); } };
const read = (f) => readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

// ── the browser pieces the host asks for ────────────────────────────────────────────────────────────────
const ID = 'gl-foot-canvas';
function footCanvas() {
  const el = stubCanvas(ID, 640, 360);
  el.cloneNode = () => footCanvas();
  el.replaceWith = () => {};   // stubCanvas registered the clone under the id already
  el.transferControlToOffscreen = () => ({ offscreen: true });
  return el;
}
footCanvas();
globalThis.HTMLCanvasElement = class {};
globalThis.HTMLCanvasElement.prototype.transferControlToOffscreen = () => ({});
const WORKERS = [];   // the foot workers only: GLASS starts others of its own (trees, meshes), kept apart
const OTHERS = [];
globalThis.Worker = class {
  constructor(url, opts) { this.url = String(url); this.opts = opts; this.posted = []; this.listeners = new Set(); this.onmessage = null; (/foot-worker.js$/.test(this.url) ? WORKERS : OTHERS).push(this); }
  postMessage(m) { structuredClone(m); this.posted.push(m); }   // throws as a real worker's would on what can't be cloned
  addEventListener(_t, f) { this.listeners.add(f); }
  removeEventListener(_t, f) { this.listeners.delete(f); }
  terminate() { this.dead = true; }
  // a message from the worker to the page
  answer(data) { this.onmessage?.({ data }); for (const f of this.listeners) f({ data }); }
};
// OffscreenCanvas from the stub can't be cloned (a class instance with a context), so `start` and `canvas` are
// checked apart: the transferred canvas rides in the transfer list in a browser
const realClone = structuredClone;
globalThis.structuredClone = (v) => realClone(v && typeof v === 'object' && v.canvas?.offscreen ? { ...v, canvas: null } : v);
// (the warnings the host prints are part of the contract: counted, not shown)
const WARN = [];
console.warn = (...a) => WARN.push(a.join(' '));
console.error = (...a) => WARN.push(a.join(' '));

const W = await import('../../client/game/js/panels/windshield-lazy.js');
await W.loadWindshield();
const H = await import('../../client/game/js/panels/glass/foot-host.js');
const { asElement, aPage } = await import('../../client/game/js/panels/glass/fake-page.js');

const fx = JSON.parse(read('tools/modelshop/fixtures/marrow-foot-game.json'));
const view = {
  phase: 'cruise', worldBlend: 1, external: true, hideOwnShip: true, heading: 0, height: 0, speed: 0, airport: 'default',
  hour: fx.hour, moon: fx.moon, weather: fx.weather, wxField: fx.field, wxGround: fx.ground, event: fx.event,
  skyline: fx.skyline, roads: fx.roads, regions: fx.regions, actors: fx.actors, map: fx.map,
  mapCenter: { x: fx.gx, y: fx.gy }, mapOffset: { x: 0, y: 0 }, acX: fx.gx, acY: fx.gy, interiorInside: false,
};
const look = { coat: [1, 2, 3], hd: { id: 'smoke', figure: { height: 1.8 } } };
const camAt = (x) => ({ x, y: -0.3, z: 0.1, yaw: 0, pitch: -5, roll: 0, fov: 1 });
const self = (o = look) => ({ x: fx.gx - 1, y: fx.gy - 0.28, z: 0, hd: 0, o, k: 1, clip: 'idle', gd: 0, fp: true });
const room = { key: 'zone_smoke_lobby', M: new Float32Array(16), L: { world() {} } };   // a made room carries methods
const src = new Map([['zone_smoke_lobby', { tile: [fx.gx, fx.gy], place: false, vessel: false, shift: [0, 0], room: { zone: 'zone_smoke_lobby', w: 4, d: 5 }, on: true, level: 1, drawn: false }]]);
const st = { id: ID, foot: true, chartOn: false, interiorSrc: src, interiorSrcVer: 1 };
// (on the page path the host calls windshield.js's own paint, which draws nothing under the stub)
const paint = (v) => { try { return H.paintFoot(st, v); } catch (e) { check('paintFoot never throws', false, e.message); return null; } };

// ── on by default; 0 is off ───────────────────────────────────────────────────────────────────────────────────────
check('the switch is on by default', W.RENDER_TUNE.footWorker === 1, String(W.RENDER_TUNE.footWorker));
W.RENDER_TUNE.footWorker = 0;
check('off, the page paints', paint({ ...view, freeCam: camAt(-1) }) === false);
check('off, no worker is started', WORKERS.length === 0);

// ── on: the first frame starts the worker ────────────────────────────────────────────────────────────────
W.RENDER_TUNE.footWorker = 1;
const r1 = paint({ ...view, freeCam: camAt(-1), self: self(), interiorRooms: [room] });
const w = WORKERS[0];
check('on, the worker takes the frame', r1 === true);
check('one worker, a module worker on foot-worker.js', WORKERS.length === 1 && w.opts?.type === 'module' && /foot-worker\.js$/.test(w.url), w?.url);
const types = () => w.posted.map((m) => m.type);
const start = w.posted[0];
check('the first message is start', start?.type === 'start', types().join());
check('start carries the canvas and its CSS size', !!start?.canvas?.offscreen && start.W === 640 && start.H === 360, `${start?.W}x${start?.H}`);
check('start carries the tune as plain values', start?.tune && Object.values(start.tune).every((v) => v === null || typeof v !== 'object'));
const roomsMsg = w.posted.find((m) => m.type === 'rooms');
check('the rooms go as their plain source', roomsMsg?.list?.length === 1 && roomsMsg.list[0].key === 'zone_smoke_lobby' && roomsMsg.list[0].room?.zone === 'zone_smoke_lobby');
const f1 = w.posted.find((m) => m.type === 'frame');
check('a frame follows', !!f1, types().join());
check('the frame names the rooms drawn, not the rooms', f1?.view.interiorRooms === null && f1?.view.roomKeys?.[0] === 'zone_smoke_lobby');
check('your body goes with its look apart', f1?.view.self && f1.view.self.o === null && f1.view.selfO?.hd?.id === 'smoke');
check("the fixture's view drops no key", H.footWorkerStats(ID).dropped.length === 0, H.footWorkerStats(ID).dropped.join());

// ── the next frame sends what changed ────────────────────────────────────────────────────────────────────
const before = w.posted.length;
paint({ ...view, freeCam: camAt(-0.9), self: self(), interiorRooms: [room] });
const f2 = w.posted.slice(before).find((m) => m.type === 'frame');
check('the second frame sends the camera', !!f2?.view.freeCam && f2.view.freeCam.x === -0.9);
check("the second frame doesn't send the map again", f2 && !('map' in f2.view) && !('actors' in f2.view), Object.keys(f2?.view || {}).join());
check("the same look isn't sent again", f2 && !('selfO' in f2.view));
check("the same rooms aren't sent again", !w.posted.slice(before).some((m) => m.type === 'rooms') && f2 && !('roomKeys' in f2.view));
const look2 = { ...look, hd: { ...look.hd, id: 'smoke-2' } };
const b3 = w.posted.length;
paint({ ...view, freeCam: camAt(-0.8), self: self(look2), interiorRooms: [room] });
check('another look is sent', w.posted.slice(b3).find((m) => m.type === 'frame')?.view.selfO?.hd?.id === 'smoke-2');
st.interiorSrcVer = 2;
const b4 = w.posted.length;
paint({ ...view, freeCam: camAt(-0.8), self: self(look2), interiorRooms: [room] });
check('a new rooms version is sent once', w.posted.slice(b4).filter((m) => m.type === 'rooms').length === 1);

// ── what can't be posted is dropped, once, and the frame still goes ──────────────────────────────────────
const b5 = w.posted.length, warns = WARN.length;
paint({ ...view, freeCam: camAt(-0.7), self: self(look2), interiorRooms: [room], onPick: () => 1 });
paint({ ...view, freeCam: camAt(-0.6), self: self(look2), interiorRooms: [room], onPick: () => 2 });
const f5 = w.posted.slice(b5).filter((m) => m.type === 'frame');
check('a function in the view is dropped and the frames still go', f5.length === 2 && f5.every((m) => !('onPick' in m.view)));
check('a dropped key is said once', WARN.slice(warns).filter((s) => /onPick/.test(s)).length === 1, WARN.slice(warns).join(' | '));
check('and listed in the stats', H.footWorkerStats(ID).dropped.includes('onPick'));

// ── the page takes the street back ───────────────────────────────────────────────────────────────────────
const back = (name, v, stx = {}) => {
  Object.assign(st, stx);
  const b = w.posted.length;
  const r = paint({ ...view, freeCam: camAt(-0.5), ...v });
  check(`${name}: the page paints`, r === false);
  check(`${name}: the worker is told to stop`, w.posted.slice(b).some((m) => m.type === 'stop'));
  for (const k of Object.keys(stx)) delete st[k];
  const b2 = w.posted.length;
  const again = paint({ ...view, freeCam: camAt(-0.5), self: self(look2), interiorRooms: [room] });
  check(`${name}: after, the worker takes it again on a fresh canvas`, again === true && w.posted.slice(b2).some((m) => m.type === 'canvas' && m.canvas?.offscreen));
};
back('a room on a vessel', { interiorRooms: [{ ...room, vessel: true }] });
back('a room with no source', { interiorRooms: [{ ...room, key: 'zone_smoke_unknown' }] });
back("a body in a zone's skin", { self: { ...self(look2), skin: 'outline' } });
back('indoors', {}, { inside: { zone: 'x' } });
back('the star chart up', {}, { chartOn: true });
back('a scene', {}, { sceneNow: {} });
check('still one worker', WORKERS.length === 1);

// ── a resize is said ─────────────────────────────────────────────────────────────────────────────────────
const cv = globalThis.document.getElementById(ID);
cv.clientWidth = 800; cv.clientHeight = 450;
const b6 = w.posted.length;
paint({ ...view, freeCam: camAt(-0.4), self: self(look2), interiorRooms: [room] });
check('a new size is sent', w.posted.slice(b6).some((m) => m.type === 'resize' && m.W === 800 && m.H === 450));

// ── RENDER_TUNE written on the page reaches the worker ───────────────────────────────────────────────────
await new Promise((r) => setTimeout(r, 300));
const tKey = Object.keys(W.RENDER_TUNE).find((k) => typeof W.RENDER_TUNE[k] === 'number' && k !== 'footWorker');
const tWas = W.RENDER_TUNE[tKey];
W.RENDER_TUNE[tKey] = tWas + 1;
const b7 = w.posted.length;
paint({ ...view, freeCam: camAt(-0.4), self: self(look2), interiorRooms: [room] });
const tm = w.posted.slice(b7).find((m) => m.type === 'tune');
check('a RENDER_TUNE write goes to the worker, alone', tm && Object.keys(tm.tune).length === 1 && tm.tune[tKey] === tWas + 1, JSON.stringify(tm?.tune));
const b8 = w.posted.length;
paint({ ...view, freeCam: camAt(-0.4), self: self(look2), interiorRooms: [room] });
check('and not again on the next frame', !w.posted.slice(b8).some((m) => m.type === 'tune'));
W.RENDER_TUNE[tKey] = tWas;

// ── a lift's doors go as plain data ──────────────────────────────────────────────────────────────────────
const b9 = w.posted.length;
paint({ ...view, freeCam: camAt(-0.4), self: self(look2), interiorRooms: [room], liftDoors: { zone_smoke_lobby: { zone_smoke_lift: 0.4 } } });
check("a lift's doors reach the worker", w.posted.slice(b9).find((m) => m.type === 'frame')?.view.liftDoors?.zone_smoke_lobby?.zone_smoke_lift === 0.4);
check('the worker applies them to its rooms', read('client/game/js/panels/glass/foot-worker.js').includes('view.liftDoors[key]'));

// ── the worker's paint time: mean, median and worst ──────────────────────────────────────────────────────
H.footWorkerStats(ID);
for (const ms of [10, 20, 30, 900]) w.answer({ type: 'frame', seq: 1, ms, gl: true });
const ws = H.footWorkerStats(ID);
check('the stats give the mean, the median and the worst', ws.n === 4 && ws.ms === 240 && ws.p50 === 30 && ws.max === 900, JSON.stringify(ws));
paint({ ...view, freeCam: camAt(-0.35), self: self(look2), interiorRooms: [room] });
const lastSeq = w.posted.filter((m) => m.type === 'frame').at(-1).seq;
await new Promise((r) => setTimeout(r, 20));
w.answer({ type: 'frame', seq: lastSeq, ms: 15, gl: true });
const wl = H.footWorkerStats(ID).lat;
check('the stats time a camera from posted to painted', wl?.n === 1 && wl.p50 >= 15, JSON.stringify(wl));
check('the worker paints a camera as it arrives unless footPaintNow is 0', read('client/game/js/panels/glass/foot-worker.js').includes('footPaintNow === 0'));
check('__footPerf reads the worker', read('client/game/js/panels/freelook-view.js').includes('worker: wk ? { on: wk.on'));

// ── the last frame, for the page's readers ───────────────────────────────────────────────────────────────
const wrap = globalThis.document.createElement('div');
check('no frame before one arrives', H.footLastFrame(st, wrap, true) === null);
const grab = w.posted.filter((m) => m.type === 'grab').at(-1);
check('wanting frames asks the worker for one', !!grab);
let closed = false;
w.answer({ type: 'grabbed', id: grab?.id, bitmap: { width: 320, height: 180, close() { closed = true; } } });
const mirror = H.footLastFrame(st, wrap, false);
check('the grabbed frame lands on a hidden canvas in the view', !!mirror && mirror.width === 320 && mirror.style.display === 'none' && wrap.children.includes(mirror));
check('and the bitmap is let go', closed);
const g0 = w.posted.filter((m) => m.type === 'grab').length;
H.footLastFrame(st, wrap, false);
check("not wanting frames asks for none", w.posted.filter((m) => m.type === 'grab').length === g0);

// ── the console's tools reach the worker ─────────────────────────────────────────────────────────────────
let pageCalls = 0;
globalThis.window.__smokeTool = (x) => { pageCalls++; return 'page:' + x; };
w.answer({ type: 'ready', tools: ['__smokeTool', '__smokeOnlyThere', '__glassWorker'] });
check('a tool the worker has is wrapped on the page', globalThis.window.__smokeTool.footForwarded === true);
check('the tools of the host itself are left alone', !globalThis.window.__glassWorker.footForwarded);
const b10 = w.posted.length;
const ret = globalThis.window.__smokeTool(7);
check('while the worker paints, the tool runs on the page too', pageCalls === 1);
check('and asks the worker, handing back a Promise', ret instanceof Promise && w.posted.slice(b10).some((m) => m.type === 'call' && m.name === '__smokeTool' && m.args[0] === 7));
const call = w.posted.slice(b10).find((m) => m.type === 'call');
w.answer({ type: 'called', id: call?.id, value: 'worker:7' });
check("the Promise is the worker's answer", (await ret) === 'worker:7');
const b11 = w.posted.length;
const r2 = globalThis.window.__smokeTool(() => 1);
check("arguments that can't be posted stay on the page", r2 === undefined && pageCalls === 2 && !w.posted.slice(b11).some((m) => m.type === 'call'));
check('a tool only the worker has gets a stand-in', typeof globalThis.window.__smokeOnlyThere === 'function');
st.chartOn = true; paint({ ...view, freeCam: camAt(-0.3) });
check('with the page painting, the tool is the one on the page', globalThis.window.__smokeTool(8) === 'page:8');
st.chartOn = false; paint({ ...view, freeCam: camAt(-0.3), self: self(look2), interiorRooms: [room] });
check("the worker's ready names its tools", read('client/game/js/panels/glass/foot-worker.js').includes("type: 'ready', tools:"));

// ── losses and failure ───────────────────────────────────────────────────────────────────────────────────
w.answer({ type: 'lost', what: { name: 'glass' } });
check('a lost context is kept for the console', globalThis.window.__glassWorker?.losses?.().length === 1);
w.answer({ type: 'failed', why: 'smoke' });
check('a failed worker gives the page the street', paint({ ...view, freeCam: camAt(-0.3) }) === false);
H.disposeFoot(ID);
check('disposing ends the worker', w.dead === true);

// ── the worker handles every message the host posts ──────────────────────────────────────────────────────
const host = read('client/game/js/panels/glass/foot-host.js'), worker = read('client/game/js/panels/glass/foot-worker.js');
const posted = new Set([...host.matchAll(/postMessage\(\{ type: '([a-z]+)'/g)].map((m) => m[1]));
const handled = new Set([...worker.matchAll(/m\.type === '([a-z]+)'/g)].map((m) => m[1]));
for (const t of posted) check(`the worker handles '${t}'`, handled.has(t));
check('the host posts the messages this gate expects', ['start', 'canvas', 'frame', 'rooms', 'resize', 'stop', 'grab', 'lose'].every((t) => posted.has(t)), [...posted].join());

// ── fake-page.js ─────────────────────────────────────────────────────────────────────────────────────────
const box = { w: 640, h: 360 };
const fake = asElement(new globalThis.OffscreenCanvas(1280, 720), box);
check("the worker's canvas reads the page's CSS size, not its backing store", fake.clientWidth === 640 && fake.clientHeight === 360);
box.w = 800;
check('and follows a resize', fake.clientWidth === 800 && fake.getBoundingClientRect().width === 800);
check('fake-page exports aPage', typeof aPage === 'function');

console.log(bad ? `foot-worker:smoke: ${bad} of ${n} checks failed` : `foot-worker:smoke: ${n} checks pass`);
process.exit(bad ? 1 : 0);
