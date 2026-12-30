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
import { TILE_M } from '../../client/shared/world-scale.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let n = 0, bad = 0;
const check = (name, ok, why = '') => { n++; if (!ok) { bad++; console.log(`  ✗ ${name}${why ? ' (' + why + ')' : ''}`); } };
const read = (f) => readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

// ── the browser pieces the host asks for ────────────────────────────────────────────────────────────────
const ID = 'gl-foot-canvas';
// the view's canvas under its id is CUR; a clone is a canvas of its own until it's put in the id's place (replaceWith),
// as the host's fresh canvas is, or laid beside it without the id (after), as the worker's own canvas is
let CUR = null;
const byId0 = document.getElementById;
document.getElementById = (id) => (id === ID ? CUR : byId0(id));
const parent = {};
function footCanvas() {
  const el = stubCanvas('__foot_canvas_tmp', 640, 360);
  el.parentNode = parent;
  el.offsetLeft = 0; el.offsetTop = 0; el.offsetWidth = 640; el.offsetHeight = 360;
  el.style = el.style || {};
  el.classList = el.classList || { add() {}, remove() {} };
  el.cloneNode = () => footCanvas();
  el.replaceWith = (nc) => { if (CUR === el) CUR = nc; };
  el.after = (x) => { x.previousSibling = el; x.inPage = true; el.nextOverlay = x; };
  el.removeAttribute = () => {};
  el.remove = () => { el.inPage = false; };
  el.transferControlToOffscreen = () => { el.transferred = (el.transferred || 0) + 1; return { offscreen: true }; };
  return el;
}
CUR = footCanvas();
const PAGE_CANVAS = CUR;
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
// the hand-back inside (the worker painting a room on until the page has caught up) has its own checks at the end; the
// swaps checked before those are the immediate one
const HAND_BACK = H.FOOT_TUNE.handBackMs;
H.FOOT_TUNE.handBackMs = 0;
// and so for the page painting on until the worker has its street (primeMs): its own checks are at the end
const PRIME = H.FOOT_TUNE.primeMs;
H.FOOT_TUNE.primeMs = 0;
check('the page keeps the street until the worker is ready, by default', PRIME > 0, String(PRIME));
check('the hand-back inside is on by default', HAND_BACK > 0, String(HAND_BACK));
// a build that can't be drawn from still goes across and is taken in, or its textures are lost and every later hand
// fails on them (David's game, 2026-12-15: "texOf: no texture 542")
{
  const wsSrc = read('client/game/js/panels/windshield.js');
  check("a build that can't be drawn from is still handed over, and taken in with the next",
    /HAND_OUT = out\.hand \? \{ plain: out\.hand\.plain, imgs: out\.hand\.imgs, bufs: out\.hand\.bufs, stay: out\.hand\.stay, L: SPLIT_LAST \? splitPlain\(SPLIT_LAST\) : null \}/.test(wsSrc)
    && /if \(!m\.L\) \{ if \(HAND_IN\) HAND_IN\.pend\.push\(h\); else HAND_CARRY\.push\(h\); return; \}/.test(wsSrc)
    && /pend: \[\.\.\.HAND_CARRY\.splice\(0\), h\]/.test(wsSrc));
}
// the build worker builds at the street worker's pixel ratio, or its own governor steps it lower and every hand is
// refused as "hand at another size" (David's game, 2026-12-15)
check("the build worker builds at the street worker's pixel ratio", /forceDpr: want/.test(read('client/game/js/panels/glass/foot-worker.js')) && /forceDpr: hd/.test(read('client/game/js/panels/glass/foot-worker.js'))
  && /v\.forceDpr > 0 \? v\.forceDpr/.test(read('client/game/js/panels/windshield.js')) && /BWS\.dpr = 0/.test(read('client/game/js/panels/glass/foot-worker.js')));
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
check('the switch is on by default (back on 2026-12-12, glass-120.md phase 5 step 1)', W.RENDER_TUNE.footWorker === 1, String(W.RENDER_TUNE.footWorker));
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
// (indoors in the void: a room the page still keeps, foot-host.js roomPageWhy)
const PAGE_ROOM = { inside: { zone: 'x', room: { ...room, voidNow: true } } };
const back = (name, v, stx = {}) => {
  Object.assign(st, stx);
  const b = w.posted.length;
  const r = paint({ ...view, freeCam: camAt(-0.5), ...v });
  check(`${name}: the page paints`, r === false);
  check(`${name}: the worker is told to stop`, w.posted.slice(b).some((m) => m.type === 'stop'));
  for (const k of Object.keys(stx)) delete st[k];
  const b2 = w.posted.length;
  const again = paint({ ...view, freeCam: camAt(-0.5), self: self(look2), interiorRooms: [room] });
  // (its own canvas, laid over the page's: the worker is told to go on, with no canvas, and the view's canvas is never
  // handed over or replaced, so nothing in the view goes black at a door; glass-120.md "No black at a door")
  check(`${name}: after, the worker takes it again on the canvas it kept`, again === true && w.posted.slice(b2).some((m) => m.type === 'canvas' && !m.canvas)
    && CUR === PAGE_CANVAS && !PAGE_CANVAS.transferred);
};
back('a room on a vessel', { interiorRooms: [{ ...room, vessel: true }] });
back('a room with no source', { interiorRooms: [{ ...room, key: 'zone_smoke_unknown' }] });
back("a body in a zone's skin", { self: { ...self(look2), skin: 'outline' } });
back('indoors in the void', {}, PAGE_ROOM);
back('the star chart up', {}, { chartOn: true });
back('a scene', {}, { sceneNow: {} });
check('still one worker', WORKERS.length === 1);
// ── walking into a room the page must paint: the worker paints on over the page until the page has caught up ──
{
  H.FOOT_TUNE.handBackMs = HAND_BACK;
  const wk = WORKERS.at(-1);
  const wasIn = W.RENDER_TUNE.footWorkerInside;
  W.RENDER_TUNE.footWorkerInside = 0;
  paint({ ...view, freeCam: camAt(-0.3), self: self(look2), interiorRooms: [room] });   // the worker has it
  let ready = false;
  st.pageReady = () => ready;
  st.inside = { zone: 'zone_smoke_lobby' };
  const b = wk.posted.length;
  const f1 = paint({ ...view, freeCam: camAt(-0.29), self: self(look2), interiorRooms: [room] });
  const f2 = paint({ ...view, freeCam: camAt(-0.28), self: self(look2), interiorRooms: [room] });
  const f3 = paint({ ...view, freeCam: camAt(-0.27), self: self(look2), interiorRooms: [room] });
  const stopEarly = wk.posted.slice(b).some((m) => m.type === 'stop');
  check('inside, the worker paints on while the page has the rooms still to build', f1 === true && f2 === true && f3 === true && !stopEarly
    && wk.posted.slice(b).filter((m) => m.type === 'frame').length === 3, JSON.stringify({ f1, f2, f3, stopEarly, frames: wk.posted.slice(b).filter((m) => m.type === 'frame').length, why: globalThis.window?.__footWhy }));
  ready = true;
  const f4 = paint({ ...view, freeCam: camAt(-0.26), self: self(look2), interiorRooms: [room] });
  check('and hands the room to the page once the page has caught up', f4 === false && wk.posted.slice(b).some((m) => m.type === 'stop'));
  // the cap: the page is shown after handBackMs whatever it has
  delete st.inside;
  paint({ ...view, freeCam: camAt(-0.3), self: self(look2), interiorRooms: [room] });
  ready = false; st.inside = { zone: 'zone_smoke_lobby' };
  H.FOOT_TUNE.handBackMs = 1;
  const b2 = wk.posted.length;
  paint({ ...view, freeCam: camAt(-0.29), self: self(look2), interiorRooms: [room] });
  await new Promise((r) => setTimeout(r, 5));
  const f5 = paint({ ...view, freeCam: camAt(-0.28), self: self(look2), interiorRooms: [room] });
  check('or after handBackMs, whatever the page has', f5 === false && wk.posted.slice(b2).some((m) => m.type === 'stop'));
  H.FOOT_TUNE.handBackMs = 0; delete st.inside; delete st.pageReady;   // (the checks after are of the immediate swap)
  W.RENDER_TUNE.footWorkerInside = wasIn;
}

// the rooms' people (glass-120.md "Rooms on the worker"): sent as they are, and not again while they're the same list
{
  const ppl = [{ t: 'abc', x: fx.gx, y: fx.gy, z: 0, hd: 0, clip: 'idle', ph: 0.2, s: 1 }];
  let b = w.posted.length;
  paint({ ...view, freeCam: camAt(-0.5), roomPeople: ppl });
  const f = w.posted.slice(b).find((m) => m.type === 'frame');
  check("a room's people go to the worker", f?.view.roomPeople?.[0]?.t === 'abc');
  b = w.posted.length;
  paint({ ...view, freeCam: camAt(-0.45), roomPeople: ppl });
  check('the same list goes once', !('roomPeople' in (w.posted.slice(b).find((m) => m.type === 'frame')?.view || {})));
  const was = W.RENDER_TUNE.footRoomPeople;
  W.RENDER_TUNE.footRoomPeople = 0;
  b = w.posted.length;
  paint({ ...view, freeCam: camAt(-0.4), roomPeople: [...ppl] });
  check('footRoomPeople 0: none go', w.posted.slice(b).find((m) => m.type === 'frame')?.view.roomPeople === null);
  W.RENDER_TUNE.footRoomPeople = was;
}
// a room's live parts (step 3): a changed one goes by its room's key, an unchanged one doesn't, a cleared one goes as null
{
  const frameAfter = (b) => w.posted.slice(b).find((m) => m.type === 'frame');
  const batch = { batch: { data: new Float32Array(8), n: 0 }, ver: 1 };
  room.bentNow = () => []; room.vatsNow = () => []; room.gantriesNow = () => [];   // a made room's methods
  room.lockExtra = batch;
  let b = w.posted.length;
  paint({ ...view, freeCam: camAt(-0.5), interiorRooms: [room] });
  check("a room's live part goes to the worker", frameAfter(b)?.view.roomLive?.zone_smoke_lobby?.lockExtra?.ver === 1);
  { let ok = true; try { structuredClone(frameAfter(b)?.view.roomLive); } catch { ok = false; } check('and what goes can be posted, the room\'s own methods left out', ok); }
  b = w.posted.length;
  paint({ ...view, freeCam: camAt(-0.45), interiorRooms: [room] });
  check('the same part goes once', !frameAfter(b)?.view.roomLive);
  // ⚠ a tick that hangs a fresh { batch, ver } every frame with nothing changed must send nothing: the vending machine's
  // sent 1.6 MB a frame and ran the tab out of memory (2026-12-16)
  const still = { n: 0 };
  room.vendExtra = { batch: still, ver: 1 }; b = w.posted.length;
  paint({ ...view, freeCam: camAt(-0.44), interiorRooms: [room] });
  const first = !!frameAfter(b)?.view.roomLive?.zone_smoke_lobby?.vendExtra;
  room.vendExtra = { batch: still, ver: 1 }; b = w.posted.length;
  paint({ ...view, freeCam: camAt(-0.43), interiorRooms: [room] });
  check('an unchanged batch in a fresh wrapper goes once too', first && !frameAfter(b)?.view.roomLive, String(first));
  batch.ver = 2;
  b = w.posted.length;
  paint({ ...view, freeCam: camAt(-0.4), interiorRooms: [room] });
  check('a new ver of it goes again', frameAfter(b)?.view.roomLive?.zone_smoke_lobby?.lockExtra?.ver === 2);
  room.lockExtra = null;
  b = w.posted.length;
  paint({ ...view, freeCam: camAt(-0.35), interiorRooms: [room] });
  const rl = frameAfter(b)?.view.roomLive?.zone_smoke_lobby;
  check('a cleared one goes as null', rl && 'lockExtra' in rl && rl.lockExtra === null);
}
// indoors (step 4): the worker's with footWorkerInside, but a room with a part only the page draws keeps the page
{
  const was = W.RENDER_TUNE.footWorkerInside;
  W.RENDER_TUNE.footWorkerInside = 1;
  st.inside = { zone: 'zone_smoke_lobby', room, gx: fx.gx, gy: fx.gy };
  check('indoors with footWorkerInside: the worker paints', paint({ ...view, freeCam: camAt(-0.5), interiorRooms: [room] }) === true);
  // A CAT'S IS THE WORKER'S TOO (glass/room-cats.js, 2026-12-25): his meshes go once each, given away, and his bones a frame
  {
    const CL = await import('../../client/game/js/panels/glass/room-cats.js');
    const R = H.footRoomCats(ID), b = w.posted.length;
    const frameAfter = (n) => w.posted.slice(n).filter((m) => m.type === 'frame').pop();
    check('while the worker paints, a cat is posed for it', !!R && R === H.footRoomCats(ID));
    const mesh = () => ({ data: new Float32Array(22), verts: 1, index: new Uint32Array(3), fur: [{ index: new Uint32Array(3), layers: 2 }] });
    const h1 = R.catMesh(mesh()), h2 = R.catMesh(mesh()), sent = w.posted.slice(b).filter((m) => m.type === 'cat');
    check('each of his meshes is posted, with a number of its own', sent.length === 2 && sent[0].id === h1.cat && sent[1].id === h2.cat && h1.cat !== h2.cat);
    room.catLive = { cats: [{ meshes: [h1, h2], rows: new Float32Array(4), breath: 0.1 }], lamps: [], amb: null, by: R };
    const b2 = w.posted.length, took = paint({ ...view, freeCam: camAt(-0.52), interiorRooms: [room] });
    const got = frameAfter(b2)?.view.roomLive?.zone_smoke_lobby?.catLive;
    check('a room with a cat is the worker\'s', took === true && got?.cats[0].ids.join() === [h1.cat, h2.cat].join(), st.workerWhy);
    room.catLive = { ...room.catLive, by: {} };
    const b3 = w.posted.length;
    paint({ ...view, freeCam: camAt(-0.53), interiorRooms: [room] });
    check('one posed for another renderer (the page\'s, whose meshes can\'t be posted) goes as none', frameAfter(b3)?.view.roomLive?.zone_smoke_lobby?.catLive === null);
    // the worker's half: up once each onto its layer, put back on the bones, freed by number, and asked for again on a new layer
    let lost = 0;
    const S = CL.createCatStore(() => lost++), layer = () => { const L = { up: 0, freed: 0, catMesh: (m) => (L.up++, { m }), freeCatMesh: () => L.freed++ }; return L; }, A = layer(), V = { cats: [{ ids: [h1.cat, h2.cat], rows: 1, breath: 2 }], lamps: [], amb: null };
    for (const m of sent) S.take(m.id, m.m);
    check('till the layer has loaded there\'s no cat', S.live(V, null) === null);
    const d = S.live(V, A); S.live(V, A);
    check('then his meshes go up once each', A.up === 2 && d.cats[0].meshes.length === 2 && d.cats[0].rows === 1);
    S.drop(h1.cat);
    check('one let go is freed', A.freed === 1 && S.size === 1 && S.live(V, A).cats[0].meshes.length === 1);
    check('and on another layer they\'re asked for again', S.live(V, layer()) === null && lost === 1 && S.size === 0);
    w.answer({ type: 'catLost' });
    check('which the page answers with a new renderer, so he\'s sent whole', H.footRoomCats(ID) !== R);
    W.RENDER_TUNE.footRoomCats = 0;
    room.catLive = { cats: [] };
    check('footRoomCats 0: a room with a cat keeps the page', paint({ ...view, freeCam: camAt(-0.5), interiorRooms: [room] }) === false && st.workerWhy === 'cats' && H.footRoomCats(ID) === null);
    W.RENDER_TUNE.footRoomCats = 1;
  }
  room.catLive = null;
  check('and the worker takes it back once the cat goes', paint({ ...view, freeCam: camAt(-0.5), interiorRooms: [room] }) === true);
  W.RENDER_TUNE.footWorkerInside = 0;
  check('footWorkerInside 0: indoors is the page', paint({ ...view, freeCam: camAt(-0.5), interiorRooms: [room] }) === false);
  delete st.inside;
  W.RENDER_TUNE.footWorkerInside = was;
  check('outside again, the worker', paint({ ...view, freeCam: camAt(-0.5), self: self(look2), interiorRooms: [room] }) === true);
}
// A ROOM'S PAINT, ITS SET AND ITS VATS GO ACROSS, and what's still the page's (2026-12-15)
{
  const was = W.RENDER_TUNE.footWorkerInside;
  check('rooms are the worker\'s unless told otherwise', was === 1);
  const frameAfter = (b) => w.posted.slice(b).find((m) => m.type === 'frame');
  const R2 = { ...room, meshTag: () => '|zone_smoke_lobby|1' };
  st.inside = { zone: 'zone_smoke_lobby', room: R2, gx: fx.gx, gy: fx.gy };
  const go = () => paint({ ...view, freeCam: camAt(-0.5), interiorRooms: [R2] });
  const src = { width: 64, height: 32 }, quad = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]];
  const bmp0 = globalThis.createImageBitmap;
  globalThis.createImageBitmap = async (c) => ({ width: c.width, height: c.height });
  R2.decals = [{ key: 'sign', src, quad, fresh: true }];
  R2.vatLive = { scene: {}, levels: [1], bodies: [] };
  let b = w.posted.length;
  check('paint on the walls and a vat no longer keep the page', go() === true && st.workerWhy === null);
  const sent = frameAfter(b)?.view.roomLive?.zone_smoke_lobby;
  check('the paint goes by its picture\'s number, never its canvas', sent?.decals?.length === 1 && sent.decals[0].pic > 0 && !('src' in sent.decals[0]));
  await new Promise((r) => setTimeout(r, 0));
  check('and the picture once', w.posted.slice(b).filter((m) => m.type === 'pic').length === 1);
  b = w.posted.length; go(); await new Promise((r) => setTimeout(r, 0));
  check('a still wall sends neither again', !w.posted.slice(b).some((m) => m.type === 'pic') && !frameAfter(b)?.view.roomLive?.zone_smoke_lobby?.decals);
  R2.decals[0].fresh = true;
  b = w.posted.length; go(); await new Promise((r) => setTimeout(r, 0));
  check('painted again, its picture goes again', w.posted.slice(b).filter((m) => m.type === 'pic').length === 1);
  globalThis.createImageBitmap = bmp0;
  R2.vatCam = true;
  check('your own vat keeps the page', go() === false && st.workerWhy === 'your vat');
  R2.vatCam = false;
  R2.vessel = { face: 0 };
  check('so does a ship', go() === false && st.workerWhy === 'a ship');
  delete R2.vessel;
  R2.meshTag = () => '|arr:1';
  check('and a room being arranged', go() === false && st.workerWhy === 'its own mesh');
  R2.meshTag = () => '|zone_smoke_lobby|1';
  check('none of them, the worker again', go() === true);
  // names, prompts and locks over the room are laid by the matrix the worker last drew it with
  const { REMOTE_VP } = await import('../../client/game/js/panels/gl/remote-vp.js');
  const vp = Array.from({ length: 16 }, (_, i) => (i % 5 ? 0 : 1));
  w.answer({ type: 'frame', seq: 1, ms: 8, gl: true, ready: true, ivp: { vp, o: [0, 0] } });
  check('the worker\'s own matrix places what\'s laid over a room', REMOTE_VP.get(ID)?.vp === vp);
  R2.voidNow = true; go();
  check('and the page\'s does once the page paints', !REMOTE_VP.has(ID));
  delete st.inside;
  paint({ ...view, freeCam: camAt(-0.5), self: self(look2), interiorRooms: [room] });
}
// THE SWITCHES THAT LIVE ON THE WINDOW (the Comic look, the mature layer): the worker's window is its own
{
  const was = globalThis.window.__houseComic;
  globalThis.window.__houseComic = was ? 0 : 1;
  const b = w.posted.length;
  paint({ ...view, freeCam: camAt(-0.5), self: self(look2), interiorRooms: [room] });
  paint({ ...view, freeCam: camAt(-0.5), self: self(look2), interiorRooms: [room] });
  const fl = w.posted.slice(b).filter((m) => m.type === 'flags');
  check('the Comic switch reaches the worker, once', fl.length === 1 && fl[0].flags.__houseComic === (was ? 0 : 1));
  globalThis.window.__houseComic = was;
  const ws = readFileSync(join(ROOT, 'client/game/js/panels/glass/foot-worker.js'), 'utf8'), bs = readFileSync(join(ROOT, 'client/game/js/panels/glass/foot-build-worker.js'), 'utf8');
  check('and the worker hands it to its build worker', /BW\.postMessage\(\{ type: 'flags', flags: FLAGS \}\)/.test(ws) && /m\.type === 'flags'/.test(bs));
}
// the pack's view of you: your body from the front, the worker's as third person is
{
  st.packCam = { goal: {} };
  check('the pack: the worker paints it', paint({ ...view, freeCam: camAt(-0.5), self: { ...self(look2), fp: false } }) === true);
  delete st.packCam;
}
// A room built again is another picture on the card (room-interiors.js meshTag): kept under the room's name alone, a
// moved chair or a switched lamp went on being drawn from the old copy (2026-12-15)
{
  const RI = await import('../../client/game/js/panels/room-interiors.js');
  const mk = (pieces, on) => RI.interiorRoomsOf({ tile: { x: 5, y: 5 }, rooms: [{ zone: 'zone_smoke_tag', spec: { w: 5, d: 5 }, pieces, frame: { entry: [0, 0], side: 0, face: 0, floor: 0 } }] }, { lampOn: () => on })[0];
  const chair = (u) => [{ id: 'c1', name: 'chair', arche: 'chair', form: 'chair', dims: [0.5, 0.5, 0.9], spot: { at: [u, 2], turn: 0 }, acts: [] }];
  const a = mk(chair(0), true), moved = mk(chair(1), true), dark = mk(chair(0), false), same = mk(chair(0), true);
  check('a moved piece, or the lights out, is another copy; the same room is the same one', !!a && a.meshTag() === same.meshTag() && a.meshTag() !== moved.meshTag() && a.meshTag() !== dark.meshTag(),
    a ? [a.meshTag(), moved.meshTag(), dark.meshTag()].join(' ') : 'no room');
  // and one built before the room next door was sent has a blind passage in that doorway, so it's another copy once it
  // is: under one key the Penthouse's lounge stood its passage in the hall as a black box (2026-12-24)
  const frame = { entry: [0, 0], side: 0, face: 0, floor: 0 }, spec = (to) => ({ w: 5, d: 5, h: 3, openings: [{ kind: 'door', wall: 'right', a: 2, b: 3, to, dir: 'east' }] });
  const lounge = { zone: 'zone_smoke_a', spec: spec('zone_smoke_b'), pieces: [], frame }, hall = { zone: 'zone_smoke_b', spec: spec('zone_smoke_a'), pieces: [], frame };
  const of = (rs, was = null) => RI.interiorRoomsOf({ tile: { x: 5, y: 5 }, rooms: rs }, { was }).find((r) => r.zone === 'zone_smoke_a');
  const alone = of([lounge]), both = of([lounge, hall]), again = of([hall, lounge]);
  check('a room built before its neighbour was sent is another copy once it is', !!alone && alone.meshTag() !== both.meshTag() && both.meshTag() === again.meshTag(), alone ? [alone.meshTag(), both.meshTag()].join(' ') : 'no room');
  const held = new Map(RI.interiorRoomsOf({ tile: { x: 5, y: 5 }, rooms: [lounge, hall] }).map((r) => [r.key, r]));
  check('and one sent again without a neighbour the view still has is the same copy', of([lounge], held).meshTag() === both.meshTag());
}
// third person (V): the worker's with footWorkerExt, the page's without (glass-120.md "Third person on the worker")
{
  st.extView = { gd: 0 };
  const b = w.posted.length;
  const r = paint({ ...view, freeCam: camAt(-0.5), self: { ...self(look2), fp: false } });
  check('third person: the worker paints it', r === true && !w.posted.slice(b).some((m) => m.type === 'stop'));
  const RT = W.RENDER_TUNE;
  const was = RT.footWorkerExt;
  RT.footWorkerExt = 0;
  check('third person, footWorkerExt 0: the page paints', paint({ ...view, freeCam: camAt(-0.5), self: { ...self(look2), fp: false } }) === false);
  RT.footWorkerExt = was;
  delete st.extView;
  check('back in first person, the worker takes it again', paint({ ...view, freeCam: camAt(-0.5), self: self(look2), interiorRooms: [room] }) === true);
}
// the first way out's film: the worker's with footWorkerFilm, the page's without (glass-120.md "The first way out on
// the worker"); on the page, stepping out of the Clone Facility built a second city there, 8 to 20 s of frozen page
{
  const RT = W.RENDER_TUNE, was = RT.footWorkerFilm;
  for (const [k, v] of [['filmWant', { name: 'first_out', ready: 1 }], ['film', { t0: 0 }]]) {
    st[k] = v;
    const b = w.posted.length;
    check(`the film (${k}): the worker paints it`, paint({ ...view, freeCam: camAt(-0.5), self: { ...self(look2), fp: false } }) === true && !w.posted.slice(b).some((m) => m.type === 'stop'));
    RT.footWorkerFilm = 0;
    check(`the film (${k}), footWorkerFilm 0: the page paints`, paint({ ...view, freeCam: camAt(-0.5), self: { ...self(look2), fp: false } }) === false);
    RT.footWorkerFilm = was;
    delete st[k];
  }
  check('after the film, the worker takes it again', paint({ ...view, freeCam: camAt(-0.5), self: self(look2), interiorRooms: [room] }) === true);
  check('footCalmFor: Infinity with the worker not painting, a number of ms with it', H.footCalmFor('no-such-view') === Infinity && Number.isFinite(H.footCalmFor(ID)));
}

// ── the page's scene outlasts a hand-over (glass-120.md phase 5 step 1) ─────────────────────────────────────────────
// It used to be disposed as the worker took over, so every walk back into a room built the city again from nothing.
check("the page's scene is kept as the worker takes over", H.FOOT_TUNE.keepPageMs > 0 && H.footWorkerStats(ID).pageKept === true);
{
  // the clock moves on for good (the tune sync's last send is stamped with it, and a clock put back would hold it)
  const now0 = performance.now, skip = H.FOOT_TUNE.keepPageMs + 1000;
  performance.now = () => now0.call(performance) + skip;
  paint({ ...view, freeCam: camAt(-0.45) });
  check('and let go once the worker has painted keepPageMs', H.footWorkerStats(ID).pageKept === false);
  const keep = H.FOOT_TUNE.keepPageMs;
  H.FOOT_TUNE.keepPageMs = 0;
  back('keepPageMs 0', {}, PAGE_ROOM);
  check('at 0 it goes at once, as before', H.footWorkerStats(ID).pageKept === false);
  H.FOOT_TUNE.keepPageMs = keep;
  back('kept again', {}, PAGE_ROOM);
  check('back on, a swap keeps it again', H.footWorkerStats(ID).pageKept === true);
  // a city that came out of a vehicle's seat isn't walked back into, so it goes sooner (st.pageFirst)
  const now1 = performance.now;
  st.pageFirst = { t0: 0, n: 3, done: 1, clear: 1 };
  paint({ ...view, freeCam: camAt(-0.45) });
  check("a seat's city is kept as the worker takes over", H.footWorkerStats(ID).pageKept === true);
  performance.now = () => now1.call(performance) + H.FOOT_TUNE.keepSeatMs + 500;
  paint({ ...view, freeCam: camAt(-0.45) });
  check("…and let go well before a room's would be", H.FOOT_TUNE.keepSeatMs < H.FOOT_TUNE.keepPageMs / 5 && H.footWorkerStats(ID).pageKept === false && st.pageFirst === null);
}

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
check('the worker applies them to its rooms', /RI\?\.liftDoorsOn\(rooms\.values\(\), view\.liftDoors\);/.test(read('client/game/js/panels/glass/foot-worker.js')));
// ⚠ And with nothing said, shut. The leaves are out of the mesh, so a room nobody tells draws an open shaft: the
// Solenne penthouse's landing, the first room you see out of the flat (2026-12-28).
{
  const { liftDoorsOn } = await import('../../client/game/js/panels/room-interiors.js'), was = {};
  const rooms = ['landing', 'hall'].map((key) => ({ key, liftDoors(k) { was[key] = k; } }));
  liftDoorsOn([...rooms, { key: 'yard' }], null);
  check('every lift door stands shut while nothing is said of one', was.landing === 1 && was.hall === 1, JSON.stringify(was));
  liftDoorsOn(rooms, { landing: { zone_car: 0.4 } });
  check('and only the one named moves', was.landing?.zone_car === 0.4 && was.hall === 1, JSON.stringify(was));
  // the page's copy would be sent only where the page has built that room's mesh, which it may not have
  check("the page doesn't send its own lift doors over the worker's", !/const ROOM_LIVE = \[[^\]]*'liftDoorExtra'/.test(read('client/game/js/panels/glass/foot-host.js')));
}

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
// the loading veil holds until the worker's street is in (footReady), not on its first fast frames
w.answer({ type: 'frame', seq: lastSeq, ms: 12, gl: true, ready: false });
const r0 = H.footReady(ID);
w.answer({ type: 'frame', seq: lastSeq, ms: 12, gl: true, ready: true });
check('the veil waits for the worker to say its street is in', r0 === false && H.footReady(ID) === true && H.footReady('no-such-view') === true);
w.answer({ type: 'frame', seq: lastSeq, ms: 12, gl: true, ready: true, roomUp: 'zone_a' });
check('the worker says which room is whole on its picture', H.footRoomUp(ID, 'zone_a') === true && H.footRoomUp(ID, 'zone_b') === false && H.footRoomUp('no-such-view', 'zone_a') === false);
check('the worker says the street is in only from a hand built with the bake loaded', /function worldIn/.test(read('client/game/js/panels/glass/foot-worker.js')) && /busy, hand:/.test(read('client/game/js/panels/glass/foot-build-worker.js')));
{
  // the worker's own canvas over the page's: shown only once the worker has drawn, hidden only once the page has
  const ov = PAGE_CANVAS.nextOverlay || null;
  const hs = read('client/game/js/panels/glass/foot-host.js');
  check("the worker's canvas sits over the page's, never under its id", /function overlayFor/.test(hs) && /ov\.removeAttribute\('id'\)/.test(hs) && /cv\.after\(ov\)/.test(hs));
  check('it is shown at the worker\'s first drawn frame, and the page paints under it till then, for the swap only', /m\.gl && h\.on && h\.ov && h\.ov\.style\.display === 'none'/.test(hs)
    && /h\.ov\.style\.display === 'none' && h\.pageWarm && now - \(h\.swapAt \|\| 0\) < FOOT_TUNE\.underMs/.test(hs) && /h\.swapAt = performance\.now\(\); h\.pageWarm = /.test(hs));
  // a redraw that threw asks for a whole hand, or every later hand fails on what it was missing (David's game, 2026-12-15)
  check('a failed redraw of a hand asks the build worker for a whole one', /the GL redraw of a posted hand threw', e\); HAND_IN = null; HAND_CARRY\.length = 0; HAND_RESET = true;/.test(read('client/game/js/panels/windshield.js')));
  check('it is hidden only after the page has painted', (hs.match(/paintWindshield\(st\.id, view\); PAGE_AT\.set\(st\.id, performance\.now\(\)\);(?: \})?\n\s*(?:if \(h0\) h0\.backAt = 0;\n\s*)?pageUp\(st\);/g) || []).length === 2);
  if (ov) {
    paint({ ...view, freeCam: camAt(-0.3), self: self(look2), interiorRooms: [room] });
    w.answer({ type: 'frame', seq: 1, ms: 9, gl: true, ready: true });
    const shownOn = ov.style.display === '';
    paint({ ...view, freeCam: camAt(-0.3), self: { ...self(look2), skin: 'smoke' }, interiorRooms: [room] });
    const hidOnPage = ov.style.display === 'none';
    paint({ ...view, freeCam: camAt(-0.3), self: self(look2), interiorRooms: [room] });
    const stillHid = ov.style.display === 'none';
    w.answer({ type: 'frame', seq: 2, ms: 9, gl: true, ready: true });
    check('in play: shown at the worker\'s frame, hidden when the page paints, shown again only at its next frame',
      shownOn && hidOnPage && stillHid && ov.style.display === '' && !PAGE_CANVAS.transferred, JSON.stringify({ shownOn, hidOnPage, stillHid }));
  } else check("the worker's canvas was laid beside the page's", false);
}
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
{
  // a swap to the page and back (a building walked into and out of) keeps the build worker: before 2026-12-15 the stop
  // ended it and the new canvas never started it again, so every street after it was built on the worker every frame
  const src = read('client/game/js/panels/glass/foot-worker.js');
  const canvasH = src.slice(src.indexOf("m.type === 'canvas'"), src.indexOf("m.type === 'resize'"));
  const stopH = src.slice(src.indexOf("m.type === 'stop'"), src.indexOf("m.type === 'stop'") + 300);
  check('back on a fresh canvas, the worker starts its build worker if it is not running', /buildWorker\(\)/.test(canvasH) && /type: 'reset'/.test(canvasH));
  check('a stop keeps the build worker unless keepBuild is 0', /keepBuild !== 0/.test(stopH) && !/^[^\n]*\{ running = false; if \(BW\) \{ BW\.terminate/.test(stopH));
}

// ── losses and failure ───────────────────────────────────────────────────────────────────────────────────
w.answer({ type: 'lost', what: { name: 'glass' } });
check('a lost context is kept for the console', globalThis.window.__glassWorker?.losses?.().length === 1);
w.answer({ type: 'failed', why: 'smoke' });
check('a failed worker gives the page the street', paint({ ...view, freeCam: camAt(-0.3) }) === false);
// a street that goes black says so (glass-120.md phase 5 step 1): repeated GL_INVALID_OPERATION, which a feedback loop
// leaves, has the worker name the pass through the feedback watch and report `failed`. The harness proves it trips
// with RENDER_TUNE.footLoopTest; this holds the wiring.
{
  const src = read('client/game/js/panels/glass/foot-worker.js');
  check('the worker asks its contexts for errors and fails on a run of them', /function checkErrors/.test(src) && /INVALID_OPERATION/.test(src) && /checkErrors\(t0, drewGl\)/.test(src) && /type: 'failed', why: 'GL_INVALID_OPERATION/.test(src));
  // a getError waits behind the frame just sent: 77 ms a check at 1080p (2026-12-12), so a few after each start, never a clock
  { const w = src.match(/ERR_CHECKS = (\d+)/), n = w ? +w[1] : 0;
    check('only ERR_CHECKS error checks after a start, a fresh canvas or a change of person', n >= 3 && n <= 8
      && /errLeft === 0/.test(src) && /errLeft--/.test(src) && /fp !== errFp/.test(src) && /type === 'canvas'[^\n]*errLeft = -1/.test(src)
      && /if \(!drewGl\) return false/.test(src), String(n)); }
  check('and names the pass with the feedback watch', /self\.__glFeedback/.test(src));
  const cc = read('client/game/js/panels/gl/core/callcount.js');
  check('the feedback watch is a tool on every thread', /export function glFeedbackWatch/.test(cc) && /globalThis\.__glFeedback = glFeedbackWatch/.test(cc));
  check('the test loop is off unless asked', W.RENDER_TUNE.footLoopTest == null || W.RENDER_TUNE.footLoopTest === 0);
}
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

// ── THE PAGE PAINTS ON UNTIL THE WORKER HAS ITS STREET, AND A FAILED WORKER IS TRIED AGAIN ──
// (2026-12-15, in the game: the first walk out of a building stood still for 18 s and came back with no buildings for a
// minute, and one failed module fetch left the street on the page for the rest of the session)
{
  H.FOOT_TUNE.primeMs = PRIME;
  const realNow = performance.now.bind(performance);
  let skew = 0;
  let held = null;   // the clock stopped, for a check a busy machine would fail by taking too long over it
  performance.now = () => (held ?? realNow()) + skew;
  const st2 = { ...st, id: ID, inside: null };
  H.disposeFoot(ID);
  const n0 = WORKERS.length;
  const go = (i) => { try { return H.paintFoot(st2, { ...view, freeCam: camAt(-0.5 + i * 0.001) }); } catch (e) { check('paintFoot never throws while the worker starts', false, e.message); return null; } };
  const last = () => WORKERS[WORKERS.length - 1], S = () => H.footWorkerStats(ID);
  const frame = (o = {}) => last().answer({ type: 'frame', seq: 1, ms: 10, gl: true, ready: true, ...o });
  // inside, the page paints; then out of the door
  st2.foot = false; go(0); st2.foot = true;
  held = realNow();
  const p1 = go(1);
  check('out of a door, the worker starts and the page paints on', p1 === false && WORKERS.length === n0 + 1 && S().priming === true);
  check('and the meter says the worker is starting', /starting/.test(window.__footState || ''), String(window.__footState));
  check('the worker is sent views while it starts', last().posted.some((m) => m.type === 'frame'));
  const sent = last().posted.filter((m) => m.type === 'frame').length;
  go(2); go(3);
  check('a few a second, not every frame', last().posted.filter((m) => m.type === 'frame').length === sent);
  held = null;
  for (let i = 0; i < 6; i++) frame({ ready: false });
  check('a street with its buildings still to come keeps the page', go(4) === false && S().priming === true);
  for (let i = 0; i < 6; i++) frame({ ms: 900 });
  check('and so do slow frames', go(5) === false);
  check('the veil never waits on a worker the page is painting for', H.footReady(ID) === true);
  for (let i = 0; i < 4; i++) frame();
  check('its street in and four quick frames drawn, the worker takes over', go(6) === true && S().priming === false);
  // one that never gets there takes over at the cap, as before
  st2.foot = false; go(7); st2.foot = true; go(8);
  check('a wait is capped', S().priming === true && (skew += PRIME + 10, go(9) === true));
  // a failure: the page, then a fresh worker when its turn comes, and no more than three
  // (long after the failure made above, so this one counts as the first)
  skew += 400000;
  const n1 = WORKERS.length;
  last().answer({ type: 'failed', why: 'TypeError: Failed to fetch dynamically imported module' });
  check('a failed worker gives the page the street and the meter the reason', go(10) === false && /failed.*trying again/.test(window.__footState || ''), String(window.__footState));
  check('it is not started again at once', WORKERS.length === n1);
  for (const [k, ms] of [[1, 3100], [2, 15100], [3, 60100]]) {
    skew += ms; go(11 + k);
    check(`try ${k + 1} is a fresh worker`, WORKERS.length === n1 + k && S()?.failed === null);
    last().answer({ type: 'failed', why: 'again' }); go(20 + k);
  }
  skew += 120000; go(30);
  check('after three more it is left', WORKERS.length === n1 + 3 && /given up/.test(window.__footState || ''), String(window.__footState));
  // a room the page paints starts the worker while you're still in it (warmInside), for one hidden frame
  const fwi = W.RENDER_TUNE.footWorkerInside;
  W.RENDER_TUNE.footWorkerInside = 0;
  H.disposeFoot(ID);
  const n2 = WORKERS.length;
  st2.inside = { room: null }; st2.pageReady = () => true;
  go(31);
  check('a room only just entered starts no worker', WORKERS.length === n2);
  skew += H.FOOT_TUNE.warmInsideMs + 10; go(32);
  check('one the page has painted a while starts it, and the page keeps the view', WORKERS.length === n2 + 1 && S()?.on === false && S()?.priming === false);
  go(33); go(34);
  const sentIn = last().posted.filter((m) => m.type === 'frame');
  check('it is sent a view now and then, with no rooms in it', sentIn.length === 1 && sentIn[0].view.interiorRooms === null && sentIn[0].view.roomPeople === null, String(sentIn.length));
  check('and told to wait for the build worker', last().posted.some((m) => m.type === 'prime' && m.on === true));
  frame({ ready: false });
  skew += 500; go(36);
  check('a street still filling in is sent another', last().posted.filter((m) => m.type === 'frame').length === 2 && last().posted.at(-1).type !== 'stop');
  frame();
  check('its street in, it stops', last().posted.at(-1).type === 'stop');
  skew += 500; go(37);
  check('and is sent no more', last().posted.at(-1).type === 'stop');
  st2.inside = null; go(35);
  check('the walk out is a hand-over to that same worker', WORKERS.length === n2 + 1 && S().priming === true && last().posted.some((m) => m.type === 'canvas'));
  for (let i = 0; i < 4; i++) frame();
  check('and it is told when it has the street', last().posted.filter((m) => m.type === 'prime').at(-1).on === false);
  W.RENDER_TUNE.footWorkerInside = fwi; st2.pageReady = null;
  performance.now = realNow;
  const src = read('client/game/js/panels/glass/foot-worker.js');
  check('while it primes, the worker asks for the build and never builds the street itself', /if \(!warmFirst\(\) \|\| !handFirst\(\)\) \{ putOff = true; askBuild\(\); return; \}/.test(src));
  check('a view put off is tried again by the loop, paced or not', /if \(PACE\.on && !putOff\) return;/.test(src));
  check('a failed build worker is tried again too', /BW\.onerror = \(e\) => buildFailed\(/.test(src) && /m\.type === 'failed'\) buildFailed\(/.test(src) && /setTimeout\(\(\) => \{ if \(!BW\) buildWorker\(\); \}, again\)/.test(src));
}

// ── nobody in a room is drawn twice ──
// A hand lands between the page's frame and the next paint, and the build asked for then has to have the room's crowd as
// the street worker draws it, less whoever is close up. Runs the worker's own askBuild and forBuild.
{
  const src = read('client/game/js/panels/glass/foot-worker.js');
  const cut = (from) => { const i = src.indexOf(from); return i < 0 ? '' : src.slice(i, src.indexOf('\n}\n', i) + 3); };
  const now = src.match(/^const roomPeopleNow = .*$/m)?.[0] || '';
  const all = [{ t: 'rosa' }, { t: 'guest' }], built = [], bwView = {};
  const BW = { postMessage(m) { if (m.type === 'view') Object.assign(bwView, m.view); else if (m.type === 'build') built.push((bwView.roomPeople || []).map((q) => q.t).join()); } };
  const api = new Function('BW', 'view', 'FIGTOK', 'RP', 'BWS', 'let bwReady = true, bwBusy = false, bwSeq = -1, seq = 0, warmTook = 1, cam = {}, G = null;'
    + src.match(/^const NOT_BUILT = .*$/m)[0] + '\n' + src.match(/^const EYE_STILL = .*$/m)[0] + '\n' + cut('function eyeStill(') + '\n' + cut('function askBuild()') + '\n' + cut('function forBuild(') + '\n' + now
    + '\nreturn { frame(v) { Object.assign(view, v); seq++; BW.postMessage({ type: "view", view: forBuild(v) }); }, hand() { bwBusy = false; askBuild(); } };')(BW, {}, new Set(['rosa']), {}, { asks: 0 });
  for (let i = 0; i < 3; i++) { api.frame({ roomPeople: [...all], roomPeopleAll: [...all], roomFigs: { key: 'k' }, roomLive: { z: {} }, hour: i }); api.hand(); }
  check('a build asked for before the paint leaves out whoever is close up', built.length === 3 && built.every((b) => b === 'guest'), built.join(' / '));
  check('the rest of the view still goes to the build worker', bwView.hour === 2);
  check('nor do the rooms\' live parts go there, which only this thread draws', !('roomLive' in bwView) && !('roomFigs' in bwView));
  check('both ways the view goes to the build worker leave the crowd to askBuild', !/BW\.postMessage\(\{ type: 'view', view(: m\.view)? \}\)/.test(src));

  // (RENDER_TUNE.footStillMs) with the eye where it was, the next build waits; a moved eye is built at once
  const asks = [], BWS = { asks: 0, handsSince: 1 }, BW2 = { postMessage(m) { if (m.type === 'build') asks.push(m.seq); } };
  const realNow = performance.now; let t = 1000; performance.now = () => t;
  const still = new Function('BW', 'view', 'FIGTOK', 'RP', 'BWS', 'let bwReady = true, bwBusy = false, bwSeq = -1, seq = 0, warmTook = 1, cam = {}, G = { RENDER_TUNE: { footStillMs: 120 } };'
    + src.match(/^const EYE_STILL = .*$/m)[0] + '\n' + cut('function eyeStill(') + '\n' + cut('function askBuild()') + '\n' + now
    + '\nreturn { lifts(l) { view.padLifts = l; }, frame(fc) { view.freeCam = fc; seq++; askBuild(); }, hand() { bwBusy = false; askBuild(); }, timer: () => EYE_STILL.timer };')(BW2, { mapCenter: { x: 5, y: 5 } }, new Set(), {}, BWS);
  const eye = { x: 1, y: 2, z: 0.5, yaw: 90, pitch: 0 };
  still.frame(eye); t += 50; still.hand(); t += 16; still.frame({ ...eye });
  check('a still eye waits footStillMs for its next build', asks.length === 1 && BWS.held > 0, asks.join());
  t += 60; still.frame({ ...eye });
  check('and is built once it has waited', asks.length === 2, asks.join());
  t += 50; still.hand(); t += 16; still.frame({ ...eye, yaw: 91 });
  check('a turning eye is built at once', asks.length === 3, asks.join());
  // a roof pad's lift is in the build, so while one moves nobody's eye holds it back (glass/pad-lifts.js)
  still.lifts([{ t0: Date.now(), ms: 14000 }]); t += 50; still.hand(); t += 16; still.frame({ ...eye, yaw: 91 });
  check('nor is one held while a pad\'s lift is moving', asks.length === 4, asks.join());
  still.lifts([{ t0: Date.now() - 15000, ms: 14000 }]); t += 50; still.hand(); t += 16; still.frame({ ...eye, yaw: 91 });
  check('and once it has stopped the wait is back', asks.length === 4, asks.join());
  clearTimeout(still.timer());
  performance.now = realNow;
}

// ── between hands ──
// (glass-120.md "Moving between hands") A hand is drawn for several frames, so the people in it are carried on from
// their last two, and your own body is the frame's. Runs gl/context.js's own liveActors.
{
  const src = read('client/game/js/panels/gl/context.js');
  const body = src.slice(src.indexOf('  const LIVE = {'), src.indexOf('  function takeObst()'));
  const { aheadFor } = await import('../../client/game/js/panels/gl/live-movers.js');
  const { hopHeard, hopNow, hopRecord, hopCarry, hopDraw } = await import('../../client/game/js/panels/jump-seen.js');
  const L = new Function('aheadFor', 'hopCarry', 'hopDraw', 'const actorRecs = [], shd = null; let picks = 0; const pickActors = () => { picks++; };' + body
    + '\nreturn { recs: actorRecs, hand(list) { actorRecs.length = 0; actorRecs.push(...list); tookActors = true; }, live: liveActors, n: () => picks };')(aheadFor, hopCarry, hopDraw);
  const man = (x, o = {}) => ({ x, y: 0, z: 0, hd: 0, ph: 0, clip: 'walk', ...o, o: { hd: { id: 'ann' } } });
  const me = (x) => ({ self: true, x, y: 0, z: 0, hd: 0, ph: 0, o: { hd: { id: 'me' } } });
  const at = (id) => L.recs.find((r) => r.o.hd.id === id);
  L.hand([man(0), me(0)]); L.live({ self: me(0.01), at: 1000, now: 1010 });
  check('somebody seen once stands where the hand says, and your body is this frame\'s', at('ann').x === 0 && at('me').x === 0.01);
  L.hand([man(0.02), me(0)]);
  const xs = []; for (const t of [1110, 1126, 1142, 1158]) { L.live({ self: me(t / 1000), at: 1100, now: t }); xs.push(at('ann').x); }
  check('a walker moves every frame between hands', xs.every((x, i) => !i || x > xs[i - 1] + 1e-4), xs.map((x) => x.toFixed(4)).join(' '));
  check('with no jump where the new hand lands', Math.abs(xs[0]) < 0.003, String(xs[0]));
  check('your body keeps up with every frame', at('me').x === 1.158);
  L.live({ self: null, at: 1100, now: 5000 });
  check('a late hand doesn\'t march them off', at('ann').x < 0.02 + 0.2 * 0.2 + 1e-6, String(at('ann').x));
  check('a frame with no body of yours draws none', !at('me'));
  L.hand([man(9)]); L.live({ self: null, at: 5100, now: 5110 });
  check('a jump further than a walk isn\'t smeared', at('ann').x === 9);
  // close up, the legs stride by how far they've walked and an idle plays by its own phase: both go on every frame
  L.hand([man(0, { walked: 5, hdClip: 'idleWatch', hdPh: 0.98 })]); L.live({ self: null, at: 9000, now: 9001 });
  L.hand([man(0.02, { walked: 5.36, hdClip: 'idleWatch', hdPh: 0.99 })]);
  const w = []; for (const t of [9110, 9130, 9150]) { L.live({ self: null, at: 9100, now: t }); w.push([at('ann').walked, at('ann').hdPh]); }
  check('their legs go on striding between hands', w[0][0] >= 5 && w[1][0] - w[0][0] > 0.05 && w[2][0] - w[1][0] > 0.05, w.map((q) => q[0].toFixed(3)).join(' '));
  check('and so does an idle', w[2][1] > w[1][1] && w[2][1] < 1, w.map((q) => q[1].toFixed(4)).join(' '));
  // a fall plays once: carried on past its end it started again from standing
  L.hand([man(0, { clip: 'die', once: 1, ph: 0.8 })]); L.live({ self: null, at: 20000, now: 20001 });
  L.hand([man(0, { clip: 'die', once: 1, ph: 0.95 })]); L.live({ self: null, at: 20100, now: 20190 });
  check('a clip that plays once holds at its end', at('ann').ph === 0.999, String(at('ann').ph));
  // another player's jump, on the road through the whole of it: a build every 150 ms that lands 90 ms late, drawn at 60;
  // and a machine so slow that a build is over half a second apart, and lands after the jump would have begun
  const { JUMP } = await import('../../client/game/js/panels/foot-jump.js');
  for (const [every, late, lead, from] of [[150, 90, 225, 40000], [560, 500, 600, 50000], [560, 500, 100, 60000]]) {
    const Q = new Map(), per = TILE_M, zs = [], clips = [], pace = `builds ${every} ms apart${lead < late ? ', heard of late' : ''}: `;
    hopHeard(Q, 'ann', { x: 0, y: 0, z0: 0, z1: 0, lead: null }, from);
    let hands = [], next = from, was = 0;
    for (let t = from; t < from + 4200; t += 16) {
      if (t >= next) { next = t + every; const q = hopNow(Q, 'ann', t, () => 0, { lead }), base = { hdClip: 'idleWatch', hdPh: 0.2 }; hands.push({ at: t, land: t + late, m: man(0, { clip: 'idle', ...base, z: (q?.z || 0) / per, ...(q?.H ? { hop: hopRecord(q.H, q.H.t0, per, false) } : {}) }) }); }
      if (hands[0] && t >= hands[0].land) { was = hands[0].at; L.hand([hands.shift().m]); }
      if (was) { L.live({ self: null, at: was, now: t }); zs.push(at('ann').z * per); clips.push(at('ann').hdClip + ' ' + at('ann').clip); }
    }
    const step = Math.max(...zs.map((z, i) => (i ? Math.abs(z - zs[i - 1]) : 0))), ups = zs.filter((z, i) => i && z > 0.02 && zs[i - 1] <= 0.02).length;
    check(pace + 'a jump between hands is its own arc', Math.abs(Math.max(...zs) - JUMP.stand) < 0.01 && ups === 1, `${Math.max(...zs).toFixed(3)} m, ${ups}`);
    check(pace + 'never through the road, and never a leap from one frame to the next', Math.min(...zs) > -1e-6 && step < 0.075, `${Math.min(...zs).toFixed(3)} m, ${step.toFixed(3)} a frame`);
    check(pace + 'and then what they were doing before it', clips.includes('leap hop') && clips.at(-1) === 'idleWatch idle' && new Set(clips).size === 2 && zs.at(-1) === 0, clips.at(-1));
  }
  // the map window moved under them between the two hands: they walk on, not jump
  L.hand([man(0)]); L.live({ self: null, at: 30000, now: 30001, wc: [900, 900] });
  L.hand([man(-9.98)]); const c = [];
  for (const t of [30150, 30166, 30182]) { L.live({ self: null, at: 30100, now: t, wc: [910, 900] }); c.push(at('ann').x); }
  check('a walker walks on through a recentre', Math.abs(c[0] + 10) < 0.001 && c[1] > c[0] + 1e-3 && c[2] > c[1] + 1e-3 && c[2] < -9.96, c.map((x) => x.toFixed(4)).join(' '));
}
// ── a flock on a ledge, and the close-up people's shadows ──
{
  const src = read('client/game/js/panels/gl/context.js'), { handPlain } = await import('../../client/game/js/panels/gl/stream-tape.js');
  const body = src.slice(src.indexOf('  const perchArrs = new Map();'), src.indexOf('  // The flocks\' height map'))
    + src.slice(src.indexOf('  const obstNo = new WeakMap();'), src.indexOf('  function pickActors()'));
  const plain = new Function('birdArrs', 'courseTable', body + '\nreturn cloudPlain;')(new Map(), () => null);
  const perch = () => ({ key: 'wire', wob: 1, sag: new Float32Array(8), box: [0, 0, 0, 1], parts: (i) => [i, i + 1, 2, 3, 4, 5, 6] });
  const rec = { key: 'f', n: 3, now: 0, ground: { R: 1, perch: perch() }, hold: { R: 1, perch: perch() } };
  const why = {}, h = handPlain({ clouds: [plain(rec)] }, why), c = h && h.plain.clouds[0];
  check('a flock on a ledge goes over in a hand, down or leaving', !!c && c.ground.perch.parts[7] === 1 && c.hold.perch.parts[15] === 3, JSON.stringify(why));
  // the casters read where each stands off the bodies posed, since a posed record has no place of its own
  const hd = read('client/game/js/panels/gl/street-hd.js'), i = hd.indexOf('    shadowCasters(eye, T) {'), fn = hd.slice(i, hd.indexOf('\n    },\n', i) + 6);
  const C = new Function('ready', 'recs', 'stood', 'env', 'fig', 'return ({' + fn + '}).shadowCasters;')(() => true, [{ id: 'ann', rows: [] }], [[1, 2, 0]], { E: [0, 0], A: [0, 0, 0], s: 0.05 }, { depth() {} })([0, 0, 0.1], { range: 10, span: 4, max: 8 });
  check('somebody close up casts with their own body', C?.n === 1 && Math.abs(C.pts[0][1] - 0.1) < 1e-9);
}
// The ice under a rink's openings goes over as a picture with its camera, one at a time (room-carry.js `stream`).
{
  const RC = await import('../../client/game/js/panels/glass/room-carry.js');
  const posts = [], host = RC.createPicHost((m) => posts.push(m), async () => ({ width: 8, height: 8, close() {} }));
  const ice = { width: 8, height: 8 }, batch = { n: 6 }, x = (uver, uray) => ({ batch, ver: 1, under: ice, uver, uray });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const a = RC.underOut(x(1, 'cam1'), host, null, 0); await settle();
  check('the ice goes over with the camera it was drawn from', posts.length === 1 && posts[0].ack && posts[0].meta === 'cam1');
  const b = RC.underOut(x(2, 'cam2'), host, a, 1); await settle();
  check('and the next waits for the worker to say it has the last', b === a && posts.length === 1 && host.free(ice) === false);
  host.got(a.pic); RC.underOut(x(3, 'cam3'), host, a, 2); await settle();
  check('then only the latest goes', posts.length === 2 && posts[1].meta === 'cam3');
  // with the worker's frames counted, two go at once and never a third, then one a frame it paints
  const sent = [], at = { n: 0 }, two = RC.createPicHost((m) => sent.push(m), async () => ({ width: 8, height: 8, close() {} }), () => at.n);
  const push = async (v) => { RC.underOut(x(v, 'c' + v), two, null, v); await settle(); return sent.length; };
  const first = await push(1), second = await push(2); at.n++; const third = await push(3), held = two.free(ice);
  two.got(sent[0].id); two.got(sent[0].id); const next = await push(4), slow = await push(5); at.n = 0; const again = await push(6);
  check('the ice has a second picture on the way and never a third', first === 1 && second === 2 && third === 2 && !held, [first, second, third, held].join(' '));
  check('and a worker slower than the page is sent one a frame it paints, its count started again or not',
    next === 3 && slow === 3 && again === 4 && sent[3].meta === 'c6', [next, slow, again].join(' '));
  check('no openings, no ice', RC.underOut({ ...x(4), batch: { n: 0 } }, host, a, 3) === null && RC.underOut(null, host, a, 3) === null);
  const store = RC.createPicStore();
  check('the worker draws no ice till a picture lands', store.under({ ...a }) === null);
  store.take({ id: a.pic, bmp: { width: 8, height: 8, close() {} }, meta: 'cam1' });
  const got = { ...a }, one = store.under(got);
  check('then the picture with its own camera, the same record till another lands', one?.uray === 'cam1' && one.batch === batch && store.under(got) === one);
  store.take({ id: a.pic, bmp: { width: 8, height: 8, close() {} }, meta: 'cam3' });
  check('and the next with its', store.under(got).uray === 'cam3' && store.under(got).uver !== one.uver);
  const was = W.RENDER_TUNE.footRink, rink = { key: 'r', underExtra: x(1, null) };
  W.RENDER_TUNE.footRink = 1; const on = H.roomPageWhy(rink); W.RENDER_TUNE.footRink = 0; const off = H.roomPageWhy(rink); W.RENDER_TUNE.footRink = was;
  check('a rink room is the worker\'s, and the page\'s with RENDER_TUNE.footRink 0', on === null && off === 'a rink', `${on} / ${off}`);
}
// A recentre moves the map window, and the hand waiting was built in the old one: drawn there until the new one lands.
{
  const src = read('client/game/js/panels/glass/foot-worker.js');
  const cut = (from) => { const i = src.indexOf(from); return src.slice(i, src.indexOf('\n}\n', i) + 3); };
  const G = { RENDER_TUNE: { splitCarry: 1, splitHand: 5 }, w: null, handWindow() { return this.w; } }, view = {}, BWS = {};
  const W = new Function('G', 'view', 'BWS', 'let WIN = null, WIN_WAS = null;' + cut('function windowOf(') + cut('function oldWindow(') + 'return { windowOf, oldWindow };')(G, view, BWS);
  const go = (x, map) => { Object.assign(view, { mapCenter: { x, y: 0 }, map }); W.windowOf(view); };
  go(100, 'a'); G.w = { x: 100, y: 0, ex: 17.5, ey: 0 };
  check('in its own window a hand is drawn as it is', W.oldWindow({ x: 17.5, y: 0 }) === null);
  go(118, 'b');
  const o = W.oldWindow({ x: 0, y: 0 });
  check('after a recentre the old window\'s hand is drawn from the same spot in it', o?.map === 'a' && o.freeCam.x === 18);
  check('a jump across town isn\'t carried', W.oldWindow({ x: 9, y: 0 }) === null);
  G.w = { x: 118, y: 0, ex: 0, ey: 0 };
  check('and the new window\'s hand takes over', W.oldWindow({ x: 0, y: 0 }) === null);
}

console.log(bad ? `foot-worker:smoke: ${bad} of ${n} checks failed` : `foot-worker:smoke: ${n} checks pass`);
process.exit(bad ? 1 : 0);
