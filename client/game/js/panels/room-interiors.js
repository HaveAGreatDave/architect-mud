// A BUILDING'S ROOMS, READY TO STAND IN GLASS'S WORLD (docs/proposals/one-world-interiors.md).
//
// Takes every room of a building as the roomstage plugin plans it (its spec, its furniture rows and its `frame`,
// the same frame the window view is placed by) and turns each into what glass/interiors-near.js picks from:
// where it stands (room-view.js roomToGlass), the box it takes up, and how to build either level of it. Nothing is
// built here: `parts(lod)` builds a room the first frame the layer wants it, and only then.
import { capMap } from '../../../shared/cap-map.js';
import { meshWorkerUp, askMeshWorker } from './room-mesh-pool.js';
import { roomLayout, layRows } from '../../../shared/room-layout.js';
import { buildRoom, paintRoomTexture, liftDoorBatch, ROOM_RUG, roomDetailOf, roomReliefFor } from './gl/room-mesh.js';
import { roomBox, meanColour, linearHex, INTERIOR_LIGHT } from './gl/interiors.js';
import { bakeRoomLight } from './gl/room-bake.js';
import { ROOM_CHUNK, ownOf } from './gl/room-chunk.js';   // the worker sorts a room's parts into runs when asked
import { bakedStill } from './lobby-still.js';
import { roomToGlass, roomOrigin } from './room-view.js';
import { roomBounds, roomPanes, roomOutWalls, roomDoorQuads, roomDoorTo } from './glass/interiors-near.js';
import { createBatch, vtx } from './gl/ballpark-mesh.js';
import { displayExtra } from './room-display.js';   // a showroom's cars on their plinths, part of the room (room-display.js)
import { TILE_M } from '../../../shared/world-scale.js';
import { messageSeenAt } from '../../../shared/self-look.js';
// THE GLASS THAT BELONGS TO THE FURNITURE, out of a room's glass batch: bottles and the drink in them, a humidor's door, a
// display case's lid. The batch also holds the window panes, which GLASS draws only under their shutters (the view's
// already behind them). So nothing in it was drawn, and a bar's shelves stood empty (2026-12-27). A pane says so in its
// uv (metres along it from 100, its middle); GLOSS 4 is glass, 44 a liquid (gl/lab-mesh.js) and 43 a fire: its flames, its
// coals and its dial, which the room shader paints itself. Left out, every fireplace in GLASS was a dark box till 2026-12-29.
// Its own batch, whose vertices still know their piece, or null with none.
export function furnitureGlass(g) {
  if (!g?.n) return null;
  const S = 12, keep = [], own = ownOf(g);
  for (let i = 0; i + 2 < g.n; i += 3) {
    const m = g.data[i * S + 11];
    if ((m === 4 || m === 43 || m === 44) && g.data[i * S + 6] < 50) keep.push(i);
  }
  if (!keep.length) return null;
  const data = new Float32Array(keep.length * 3 * S), mine = own && new Uint16Array(keep.length * 3);
  keep.forEach((i, k) => {
    data.set(g.data.subarray(i * S, (i + 3) * S), k * 3 * S);
    if (mine) for (let j = 0; j < 3; j++) mine[k * 3 + j] = own[i + j];
  });
  return { data, n: keep.length * 3, ...(mine ? { own: mine } : {}) };
}
// how open a void room's shut door is (spec.door_until): 0 till its message, then out to 1 over DOOR_OPEN_MS, stepped
// so the walls aren't rebuilt every frame while it opens
const DOOR_OPEN_MS = 1600;
export function doorOpen(spec) {
  if (!spec?.door_until) return 1;
  let t = messageSeenAt(spec.door_until);
  if (t != null && spec.door_carve) t += spec.door_carve;   // held shut while it's cut out (gear-pod.js carve)
  return t == null || Date.now() < t ? 0 : Math.min(1, Math.round((Date.now() - t) / DOOR_OPEN_MS * 20) / 20);
}
// A ROOM ON A VESSEL (plugins/roomstage buildingRoomsNear, `frame.vessel`), put on her hull as she sits now: `x`, `y`
// her middle in tiles off the room's tile (her `sub` as she sails), `heading` her bow's compass bearing, `ride` her
// heave in world-z tiles and her pitch and roll in degrees (windshield.js seaRideAt, the call her hull is drawn with).
// Her rooms rise and fall with her heave, all together, and don't tilt: the walk reads a matrix flat (roomUV), and two
// rooms of one deck must stand at one height or a doorway between them is a change of storey (interiors-near.js
// sameStorey). Her pitch and roll are the hull's to show. Sets the room's matrix, box and panes in place.
const D2R = Math.PI / 180;
export function placeOnVessel(room, { x = 0, y = 0, heading = 0, ride = null } = {}) {
  const V = room.vessel, h = heading * D2R, sh = Math.sin(h), ch = Math.cos(h);
  const fw = V.fz / TILE_M, st = V.sx / TILE_M;
  const origin = [x + fw * sh + st * ch, y - fw * ch + st * sh];
  const lift = ride ? ride.heave : 0;
  room.M = roomToGlass(room.L, origin, heading + V.face, (Number(V.deck) || 0) + V.floor + lift * TILE_M);
  room.bearing = heading + V.face;
  room.box = roomBounds(room.L, room.M, room.gx, room.gy);
  room.panes = roomPanes(room.L.spec, room.L, room.M);
  room.outWalls = roomOutWalls(room.L.spec, room.L, room.M);
  room.doorQuads = roomDoorQuads(room.L.spec, room.L, room.M);
  return room;
}
// AND TIPPED WITH HER as the sea has her, for the paint (freelook-view.js owLean): `T` turns a direction and `at` moves a
// point, both on the map. Everything in the room hangs off its matrix, so it all goes together; `levelOnVessel` puts it back.
export function leanOnVessel(room, T, at) {
  const M = room.M, c = (i) => T([M[i], M[i + 1], M[i + 2]]), x = c(0), y = c(4), z = c(8), o = at([room.gx + M[12], room.gy + M[13], M[14]]);
  room.level = { M, box: room.box, panes: room.panes, outWalls: room.outWalls, doorQuads: room.doorQuads };
  room.M = [x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, o[0] - room.gx, o[1] - room.gy, o[2], 1];
  room.box = roomBounds(room.L, room.M, room.gx, room.gy);
  room.panes = roomPanes(room.L.spec, room.L, room.M);
  room.outWalls = roomOutWalls(room.L.spec, room.L, room.M);
  room.doorQuads = roomDoorQuads(room.L.spec, room.L, room.M);
}
export function levelOnVessel(room) { if (room.level) { Object.assign(room, room.level); room.level = null; } }
// A room's openings onto a rink (`kind: 'open'` panes, which the mesh leaves as holes: gl/room-mesh.js), as two triangles
// each in the room's frame, for the ice to be painted into (freelook-view.js owRinkTick). Null with none.
// A glazed one (the Press Box: `rink.open` with `glass`) is a 'curtain' window like any other, and in a room at a rink
// every window is onto the ice (room-layout.js `rink`). Its ice hangs just outside its frame, which stands 0.148 m back
// (gl/room-mesh.js drawPane), and a little past it all round, so no street shows at its edges from the side.
const GLAZED_BACK = 0.16, GLAZED_PAST = 0.1;
export function openHoles(L) {
  const S = L?.spec, W = S?.w || 4, D = S?.d || 4, ps = (S?.windows || []).filter((q) => q.kind === 'open' || (S.rink && q.kind === 'curtain'));
  if (!ps.length || !S.rink) return null;
  const b = createBatch(ps.length * 6), n = [0, 1, 0], uv = [0, 0], col = [1, 1, 1];
  for (const q of ps) {
    const g = q.kind === 'curtain' ? GLAZED_PAST : 0, o = g && GLAZED_BACK, y0 = (q.y0 ?? 0) - g, y1 = (q.y1 ?? (S.h || 2.6)) + g;
    const at = (t) => (q.wall === 'front' ? [t, -o] : q.wall === 'back' ? [t, D + o] : q.wall === 'left' ? [-W / 2 - o, t] : [W / 2 + o, t]);
    const A = at(q.a - g), B = at(q.b + g), c = [L.world(A[0], A[1], y0), L.world(B[0], B[1], y0), L.world(B[0], B[1], y1), L.world(A[0], A[1], y1)];
    for (const i of [0, 1, 2, 0, 2, 3]) vtx(b, c[i], n, uv, col, 0);
  }
  return b;
}

const hashOf = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
const tints = capMap(new Map(), 256);
const tintOf = (key, seed) => {
  const k = key === ROOM_RUG ? key + seed : key;
  if (!tints.has(k)) tints.set(k, meanColour(paintRoomTexture(document, key, key === ROOM_RUG ? seed : 1)));
  return tints.get(k);
};

// ⚠ A WHOLE ROOM IS BUILT IN A WORKER (room-mesh-worker.js, the one the Room Stage bakes ahead in). buildRoom is 40 to
// 60 ms warm and 160 to 240 ms cold, and a material's picture 5 to 35 ms more; on foot gl/interiors.js asked for one
// room a frame as you came near a building, so walking past one with a few Stage rooms was a run of long frames.
// Until a room's mesh is back it's drawn as its lit box (`meshReady`, glass/interiors-near.js interiorsFrame). With no
// worker (Node, the gates, a GLASS painted inside a worker) it's built on the spot, as before.
// The meshes are kept here by room and lamp, not on the room: the room objects are made again from every push.
// and a lift's doors, a car's (`liftDoors`) and a landing's (`landDoors`), lifted out to slide (`liftDoors()` below)
// and its panes ('glass'), for the shutters and blinds a control panel lowers over them (gl/interiors.js draws a room's
// glass only under those): left out, the panel printed its line and nothing came down (2026-12-07)
// (`bent`: a balcony rail's panes, which gl/interiors.js draws bending what's behind them, gl/room-bent.js)
// (`fogs`: a club's hazers, { p, dir } in the room's frame, gl/room-club.js, for gl/room-haze.js)
// (`windows`: its panes as lights, for `winsNow`. Left out until 2026-12-24, so a room built here never had the day
// through its panes, on its walls or on its people: only one built on the page did, which is the gates')
const MESH_FIELDS = ['solid', 'screen', 'textured', 'lamps', 'windows', 'screens', 'liftDoors', 'landDoors', 'glass', 'bent', 'swing', 'fogs', 'bake'];
// and a clone vat hall's (gl/room-decor.js `vat` and `gantry`): its glass, its vats and its gantries, for the vats' fluid,
// machines and sleepers drawn in GLASS as on the Stage (gl/interiors.js, one-world phase F)
const VAT_FIELDS = [...MESH_FIELDS, 'glass', 'vats', 'gantries'];
// and a room with no shell's (spec.void, gl/room-mesh.js voidRoom): what gl/room-void.js draws round it
const VOID_FIELDS = [...MESH_FIELDS, 'voidRoom'];
const built = new Map();      // zone|lamp|seed -> mesh, or null once the worker couldn't (built on the page then)
const BUILT_KEEP = 32;
// the one mesh worker, shared with the Room Stage (room-mesh-pool.js)
const workerUp = meshWorkerUp;
const ask = (msg, o) => askMeshWorker(msg, o);
const answer = (p) => p.then(({ mesh, bitmap, error }) => { if (error) { if (error !== 'worker') console.warn('[interiors] off the thread:', error); return null; } return mesh || bitmap; });
// a material's picture and its mean colour, both from the worker (room-mesh-worker.js meanOf), so the page never reads
// a picture back: { bitmap, mean, lean }, any null when the worker couldn't (lean: its joints' relief, gl/room-relief.js)
const askTex = (msg) => askMeshWorker(msg).then(({ bitmap, mean, lean, error }) => { if (error) { if (error !== 'worker') console.warn('[interiors] off the thread:', error); return NO_TEX; } return { bitmap: bitmap || null, mean: mean || null, lean: lean || null }; });
const NO_TEX = { bitmap: null, mean: null, lean: null };
// a material's mean colour, its picture painted in the worker (a sign's lettering may be in a font only the page has)
const tintKey = (key, seed) => (key === ROOM_RUG ? key + seed : key);
async function tintAhead(key, seed) {
  const k = tintKey(key, seed);
  if (tints.has(k)) return;
  const s = key === ROOM_RUG ? seed : 1;
  const { bitmap: bmp, mean } = key.startsWith('roomSign|') || typeof OffscreenCanvas !== 'function' ? NO_TEX : await askTex({ texture: key, seed: s });
  if (!tints.has(k)) tints.set(k, mean || meanColour(bmp || paintRoomTexture(document, key, s)));
  bmp?.close?.();
}
// THE MATERIALS' PICTURES (docs/proposals/material-detail.md phase 1, INTERIOR_LIGHT.tex): the painted picture itself, for
// gl/interiors.js to draw the material with, where it used to have only the mean colour above. Painted in the worker as the
// tint is, and held least-recently-used up to PIC_MAX, closing what goes; the layer keeps its own textures of them, so
// one dropped here is only painted again if the layer has dropped its texture too and a room wants it back.
const pics = new Map(), picWaiting = new Set(), PIC_MAX = 48;
// and its relief beside it, for the materials that have joints (gl/room-relief.js bake), kept and dropped with the picture
const leans = new Map();
function keepPic(k, src) {
  pics.delete(k); pics.set(k, src);
  for (const [old, s] of pics) {
    if (pics.size <= PIC_MAX) break;
    pics.delete(old); leans.delete(old); s?.close?.();
  }
}
async function picAhead(key, seed) {
  const k = tintKey(key, seed);
  if (pics.has(k) || picWaiting.has(k)) return;
  picWaiting.add(k);
  try {
    const s = key === ROOM_RUG ? seed : 1;
    const { bitmap: bmp, mean, lean } = key.startsWith('roomSign|') || typeof OffscreenCanvas !== 'function' || !workerUp() ? NO_TEX : await askTex({ texture: key, seed: s });
    const relief = bmp ? null : roomReliefFor(key);
    const src = bmp || (typeof document !== 'undefined' ? paintRoomTexture(document, key, s, relief || undefined) : null);
    if (!src) return;
    const ln = lean || relief?.bake() || null;
    if (ln) leans.set(k, ln);
    if (!tints.has(k)) tints.set(k, mean || meanColour(src));
    keepPic(k, src);
  } catch (e) { console.warn('[interiors] a material would not paint:', key, e?.message); }
  finally { picWaiting.delete(k); }
}
// ⚠ A GPU crash blanks these. The worker's bitmaps are GPU-backed in Chrome, so after a context loss they upload as
// empty pictures and every wall in the rebuilt scene is flat black. Drop them all and paint again (2026-12-07).
if (typeof window !== 'undefined') window.addEventListener?.('gl:lost', () => {
  for (const s of pics.values()) { try { s?.close?.(); } catch { /* already gone */ } }
  pics.clear(); leans.clear();
});
// What a textured part hands the layer: the picture's key, and the picture when it's here (null while it's painted);
// `lean` its relief, or null for a material with none, asked for once the picture's come
function picOf(key, seed) {
  if (!INTERIOR_LIGHT.tex) return null;
  const k = tintKey(key, seed);
  return { key: k, src: () => { const p = pics.get(k); if (p) { keepPic(k, p); return p; } picAhead(key, seed); return null; }, lean: () => leans.get(k) || null };
}
const ahead = (key, seed) => (INTERIOR_LIGHT.tex ? picAhead(key, seed) : tintAhead(key, seed));
// MATERIALS PAINTED BEFORE THEY'RE ASKED FOR (2026-12-05). Most rooms share a handful of materials, and each one's
// first room waited on the worker painting it. The keys this browser's rooms have used are kept (most recent first, up
// to MAT_KEEP), and prepaintMaterials() paints them while the login city is up, so a room only waits on its geometry.
// A rug's picture depends on the room's seed, so rugs aren't kept; signs are painted on the page and aren't either.
const MAT_STORE = 'architect.roomMaterials', MAT_KEEP = 32;
let matSeen = null, matSave = 0;
function noteMaterial(key) {
  if (key === ROOM_RUG || key.startsWith('roomSign|') || typeof localStorage === 'undefined') return;
  try { matSeen ??= JSON.parse(localStorage.getItem(MAT_STORE) || '[]'); } catch { matSeen = []; }
  if (matSeen[0] === key) return;
  matSeen = [key, ...matSeen.filter((k) => k !== key)].slice(0, MAT_KEEP);
  clearTimeout(matSave);
  matSave = setTimeout(() => { try { localStorage.setItem(MAT_STORE, JSON.stringify(matSeen)); } catch { /* full or off */ } }, 2000);
}
// One at a time, each in an idle moment, so it never holds a room the player is walking up to.
export async function prepaintMaterials() {
  if (typeof localStorage === 'undefined' || !workerUp()) return 0;
  let keys = [];
  try { keys = JSON.parse(localStorage.getItem(MAT_STORE) || '[]'); } catch { return 0; }
  const idle = () => new Promise((r) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(r, { timeout: 2000 }) : setTimeout(r, 50)));
  for (const k of keys) { if (typeof k === 'string') { await idle(); await ahead(k, 1); } }
  return keys.length;
}
const waiting = new Map();   // key -> the worker's promise for it, whose hurry() moves one asked ahead to the front
// ⚠ A ROOM THE WORKER COULDN'T BUILD IS ASKED FOR AGAIN. Its mesh is null, and `parts` builds it here instead, but the
// layer never asks for the parts of a room it still has on the card. So a room let go of here, whose worker then failed
// (a server restarting, a dropped connection), went on being drawn with no lamps and no light baked into it till the page
// was loaded again: the Lava Window stood cold grey beside its own lava (2026-12-30). RETRY_MS apart, RETRY_MAX times.
const RETRY_MS = 4000, RETRY_MAX = 5, failed = new Map();   // key -> { n, at }
function askAgain(k) {
  if (!built.has(k) || built.get(k) || waiting.has(k) || !workerUp()) return false;
  const f = failed.get(k) || { n: 0, at: performance.now() }, t = performance.now();
  failed.set(k, f);
  if (f.n >= RETRY_MAX || t - f.at < RETRY_MS) return false;
  f.n++; f.at = t;
  return true;
}
// ⚠ HELD BY BYTES AS WELL AS BY COUNT. 32 hallways are nothing and 32 furnished lobbies weren't: a room's mesh is
// whatever its pieces make it. Past BUILT_BYTES of typed arrays the oldest go, but never the newest BUILT_MIN, so the
// rooms round you always stand (2026-11-25).
// ⚠ AND NEVER ONE THAT'S BEING USED. Round the Clone Facility the rooms are about 290 MB (its vat hall alone is 81), so
// each one kept threw out another that was asked for again the next frame: the mesh worker built the hall about once a
// second for as long as you stood in it, a room was missing meanwhile, and the loading screen, which waits for them
// all, ran out its 25 s (2026-12-15). One asked for in the last USED_MS stays, past both limits, up to USED_MAX of them.
const BUILT_BYTES = 160 * 1024 * 1024, BUILT_MIN = 8, USED_MS = 5000, USED_MAX = 64;
const sizes = new Map(), asked = new Map();   // zone|lamp|seed -> its bytes, and when meshReady last wanted it
let builtBytes = 0;
function bytesOf(m) {
  const seen = new Set();
  let n = 0;
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 4) return;
    if (ArrayBuffer.isView(o)) { if (!seen.has(o.buffer)) { seen.add(o.buffer); n += o.buffer.byteLength; } return; }
    if (o instanceof ArrayBuffer) { if (!seen.has(o)) { seen.add(o); n += o.byteLength; } return; }
    const vals = o instanceof Map ? o.values() : Array.isArray(o) ? o : Object.values(o);
    for (const v of vals) walk(v, depth + 1);
  };
  walk(m, 0);
  return n;
}
const drop = (k) => { builtBytes -= sizes.get(k) || 0; sizes.delete(k); built.delete(k); };
// ⚠ A ROOM ON THE GPU ISN'T KEPT HERE AS WELL (INTERIOR_LIGHT.spend, 2026-12-25). Its vertices are read once, to be sent,
// and the 24 rooms round the Clone Facility were 160 MB here beside the 45 MB on the card. So the layer says when a room
// is all up (gl/interiors.js isUp) and its arrays go; its lamps, windows and the rest stay. When the layer lets go of its
// copy the room is dropped here too, so meshReady asks the worker for it again and it's a box meanwhile, as a room you
// come to is. Another view on this thread that wants one already spent builds it on the spot (`parts`), which is rare:
// a new view (a cockpit left for the street) is the only one. With no worker (the gates) both copies stay.
// built here and not in the worker (the gates, a copy already spent): the same mesh, its light baked with it
function buildHere(L, o) { const m = buildRoom(L, o); if (L.spec.mood) { try { m.bake = bakeRoomLight(m, L, L.spec.mood); } catch (err) { console.warn('[room bake]', err && err.message); } } return m; }
const NOTHING = new Float32Array(0);
function spend(k, m) {
  if (built.get(k) !== m || m.spent || !workerUp()) return;
  m.spent = true;
  const mine = [m.solid, m.screen, m.glass, ...(m.textured ? m.textured.values() : [])].filter((b) => b && ArrayBuffer.isView(b.data) && b.data.length);
  for (const b of mine) b.data = NOTHING;
  const n = bytesOf(m);
  builtBytes += n - (sizes.get(k) || 0); sizes.set(k, n);
}
// what's kept, for a harness: [key, MB, on the GPU only, seconds since it was last wanted]
export const builtStats = () => [...built.keys()].map((k) => [k.split('|')[0], +((sizes.get(k) || 0) / 1048576).toFixed(1), !!built.get(k)?.spent, Math.round((performance.now() - (asked.get(k) || 0)) / 1000)]);
const letGone = (k, m) => { if (m.spent && built.get(k) === m) drop(k); };
// the oldest nobody has wanted lately, or null when they're all in use
function spare() {
  const t = performance.now() - USED_MS;
  for (const k of built.keys()) if (!((asked.get(k) || 0) > t)) return k;
  return null;
}
const keep = (k, m) => {
  drop(k);
  const n = m ? bytesOf(m) : 0;
  built.set(k, m); sizes.set(k, n); builtBytes += n;
  while (built.size > BUILT_KEEP || (builtBytes > BUILT_BYTES && built.size > BUILT_MIN)) {
    const old = spare() ?? (built.size > USED_MAX ? built.keys().next().value : null);
    if (old == null || old === k) break;
    drop(old);
  }
  for (const a of asked.keys()) if (!built.has(a) && !waiting.has(a)) asked.delete(a);
};

// A LIFT'S DOORS ON EVERY ROOM THAT HAS THEM, for a thread that draws rooms it isn't running (glass/foot-worker.js). `said`
// is freelook-view.js owLiftDoorTick's { room key: how far shut }, or null while every lift door is shut and staying so.
// ⚠ NOTHING SAID IS SHUT, NOT NO DOORS. The leaves are lifted out of the mesh to slide (gl/room-mesh.js liftLeaves,
// `landDoors`), so a room nobody has told about them draws an open shaft. Out of the Solenne's penthouse with every lift
// standing shut, its landing had no lift doors at all (2026-12-28).
export function liftDoorsOn(rooms, said = null) { for (const r of rooms) r.liftDoors?.(said?.[r.key] ?? 1); }

// `data` is /api/building-rooms (or the plugin's equivalent): { tile: { x, y }, rooms: [{ zone, spec, rows or pieces, frame }] }.
// `lampOn(zone)` says whether a room's lights are on, and `lampLevel(zone)` (0.1 to 1) how far up its dimmer is; the
// lamp's light is scaled by it and its mesh isn't, as on the Stage, where dimming needs no rebuild. Returns the rooms for a view's `interiorRooms`.
// `shift` ([x, y] tiles) moves every room of the building by the same amount: the street view on foot hands it the
// distance from where the plan puts the street door (the middle of the tile's street edge) to where the model's
// doorway really is (glass/doorway-measure.js), so the lobby is behind the door and not beside it.
const LAMP_RGB = [0.32, 0.24, 0.14];
// `was` (key -> the entry it replaces) keeps a rebuilt room drawn with its old mesh till the new one is built, so a piece
// moved doesn't drop the room to a box for a moment.
// `drawn(zone)` says a room's sash drapes are drawn across (plugins/envcontrol 'drapes'): geometry, so the mesh is built
// with them hanging so (gl/room-mesh.js `drawn`, as room-stage.js builds it), under a key of its own.
export function interiorRoomsOf(data, { lampOn = () => true, lampLevel = () => 1, drawn = () => false, itemOf, shift = null, was = null } = {}) {
  if (!data?.rooms?.length || !data.tile) return [];
  // the rooms a doorway can open into: these, and the building's others the view already has (a tall one's come a few
  // at a time, and the next lot leaves out some of the last)
  const all = new Set(data.rooms.map((r) => r.zone)), out = [];
  if (was) for (const r of was.values()) if (data.ship ? r.ship === data.ship : r.gx === data.tile.x && r.gy === data.tile.y) all.add(r.zone);
  for (const r of data.rooms) {
    // a vessel's room is placed on her hull each frame (placeOnVessel); here, as she'd sit pointing north on her tile
    const V = r.frame?.vessel || null;
    const bearing = V ? V.face : r.frame?.face ?? 0, at = V ? [0, 0] : roomOrigin(r.frame, bearing, Number(r.spec?.d) || 0, { near: true });
    if (!at) continue;
    const origin = shift && !V ? [at[0] + shift[0], at[1] + shift[1]] : at;
    // the server lays a room out itself (plugins/roomstage buildingRoomsNear); the Modelshop sends the rows
    const pieces = r.pieces || layRows(r.rows || [], r.spec, { finish: r.spec.finish, ...(itemOf ? { itemOf } : {}) }).pieces;
    const L = roomLayout(r.spec, pieces), M = roomToGlass(L, origin, bearing, Number(r.frame.floor) || 0);
    // ⚠ AND THE NEIGHBOURS IT WAS BUILT WITHOUT ARE IN ITS KEY. A doorway to a room that wasn't sent is lined with a dark
    // passage 80 cm past the wall (gl/room-mesh.js `joined`). A tall building's rooms come a few at a time, so the
    // Penthouse's lounge, built from two floors up without its hall, kept that passage once the hall was here, and it
    // stood in the hall as a black box with gilt sides (2026-12-24).
    const apart = [...new Set((r.spec?.openings || []).filter((o) => o?.to && !all.has(o.to)).map((o) => o.to))].sort();
    const seed = hashOf(r.zone), on = !!lampOn(r.zone), dr = !!drawn(r.zone), bk = (r.key || r.zone) + '|' + (on ? 1 : 0) + '|' + seed + '|p' + hashOf(JSON.stringify(pieces)) + (dr ? '|d' : '') + (apart.length ? '|x' + apart.join(',') : '');
    const old = was?.get(r.key || r.zone)?.baseKey?.() || null;
    // (all but the street door's own, which glass/street-doors.js draws and swings: gl/room-mesh.js `shown`)
    // `doorsIn`: the street's glass doors stay in the room's batches, drawn shut. GLASS moves nothing in them, and
    // lifted out (as the Stage lifts them, to move them) nobody drew them: a doorway with no door in it
    const opts = { seed, lampOn: on, joined: all, doorsIn: true, ...(dr ? { drawn: true } : {}) }, vatRoom = (L.placed || []).some((p) => p.form === 'vat');
    // ⚠ UNDER THE GROUND THE DARK IS DARK. Any other room with its lamps out is drawn flat and grey, by a day that isn't there
    // in a room cut in rock (spec.cave), so one of those is lit as ever, by nothing, or by the lava in its wall (`molten`).
    const dusk = !on && !!r.spec?.cave;
    const fields = vatRoom ? VAT_FIELDS : r.spec?.void ? VOID_FIELDS : MESH_FIELDS;
    // a mesh asked of the worker once: `k` its key in the cache, `ps` the pieces it's built from
    // `later`: asked ahead (interiors-near.js warmAhead), behind every room wanted now (room-mesh-pool.js)
    // `again`: though it's marked as one the worker couldn't build (askAgain)
    const want = (k, ps, o = opts, later = false, again = false) => {
      if ((built.has(k) && !again) || !workerUp()) return;
      if (waiting.has(k)) { if (!later) waiting.get(k).hurry?.(); return; }
      const job = ask({ spec: r.spec, pieces: ps, opts: o, fields, chunk: ROOM_CHUNK.on && ROOM_CHUNK.worker ? [ROOM_CHUNK.min, ROOM_CHUNK.cells] : null, measure: ROOM_CHUNK.worker && INTERIOR_LIGHT.measureKeep !== 0 }, { later });
      waiting.set(k, job);
      // (a null never replaces a mesh `parts` built here meanwhile)
      const none = () => { if (!built.get(k)) keep(k, null); };
      answer(job).then(async (m) => { if (m) await Promise.all([...m.textured.keys()].map((t) => (noteMaterial(t), ahead(t, seed)))); if (m) { failed.delete(k); keep(k, m); } else none(); })
        .catch((e) => { console.warn('[interiors] a room would not build off the thread:', r.zone, e?.message); none(); })
        .finally(() => waiting.delete(k));
    };
    // PIECES LEFT OUT while the kitchen draws its own of them (the fridge it opens, the microwave it cooks in; freelook-
    // view.js's kitchen host `hide`, as room-stage.js's). Its mesh is built beside the room's, and the room keeps the
    // whole one till it's ready, so nothing goes to a box meanwhile.
    let hid = null, over = null, overN = 0;
    const cur = () => (hid && built.has(hid.bk) ? hid.bk : !built.has(bk) && old && old !== bk && built.has(old) ? old : bk);
    out.push({
      // a lift car comes once for each landing it stops at (plugins/roomstage buildingRoomsNear): `key` the car and the
      // landing, `stop` the landing, so each copy is its own room here, its mesh kept apart (bk) since its doors differ
      key: r.key || r.zone, zone: r.zone, stop: r.stop || null, gx: data.tile.x, gy: data.tile.y, M, L, bearing, vessel: V, ship: data.ship || null,
      // a place's room (plugins/roomstage placeRooms, docs/proposals/the-inbetween.md): laid out as a vessel's, on its own
      // patch of empty ground, and never moved after (freelook-view.js owVesselTick leaves it alone)
      place: !!data.place,
      // how the doors in it stood when it was sent, and a lift car's panel at this landing (plugins/roomstage withDoors)
      doors: r.doors || null, lift: r.lift || null,
      box: roomBounds(L, M, data.tile.x, data.tile.y),
      panes: roomPanes(r.spec, L, M),
      outWalls: roomOutWalls(L.spec || r.spec, L, M),
      doorQuads: roomDoorQuads(L.spec || r.spec, L, M), doorTo: roomDoorTo(L.spec || r.spec, L, M),
      // the rooms its openings lead to (glass/interiors-near.js roomsReached)
      links: ((L.spec || r.spec)?.openings || []).map((o) => o && o.to).filter(Boolean),
      // a room's own dimmer (flags.room.dim: a cell lit by its high windows, a vat hall by its vats) as the Stage has it
      dayK: Number.isFinite(r.spec?.daylight) ? r.spec.daylight : 1,
      // how far up its dimmer is (0.1 to 1), 0 with the lights off: the lamps' strength goes as its square, as on the Stage
      // (times the room's own `dim`, as the Stage had it: left out, the vat hall and the cells had their lamps full up, 2026-12-27)
      lampLevel: on && !r.spec?.unlit ? Math.max(0.1, Math.min(1, Number(lampLevel(r.zone)) || 1)) * (Number(r.spec?.dim) || 1) : 0,
      lamp: on && !r.spec?.unlit ? LAMP_RGB.map((c) => c * Math.max(0.1, Math.min(1, Number(lampLevel(r.zone)) || 1)) * (Number(r.spec?.dim) || 1)) : null,
      // whether its whole mesh can be had this frame; if not, it's asked for and the room stays a box meanwhile
      // (`later`: asked ahead of need, interiors-near.js warmAhead, so it waits behind the rooms wanted now)
      meshReady(later = false) {
        if (over) return true;
        asked.set(bk, performance.now());
        if (cur() !== bk) asked.set(cur(), performance.now());
        if (hid) want(hid.bk, hid.pieces, hid.opts);
        // one the worker couldn't build, asked for again: what's on the card is drawn meanwhile, so it's still ready
        if (askAgain(bk)) want(bk, pieces, opts, later, true);
        // a mesh still drawn goes to the back of the line, so the cache lets go of the ones nobody's asked for (keep)
        if (built.has(bk)) { const m = built.get(bk); built.delete(bk); built.set(bk, m); }
        if (built.has(bk) || (cur() !== bk && built.has(cur()))) { if (!built.has(bk)) want(bk, pieces, opts, later); return true; }
        if (!workerUp()) return true;
        want(bk, pieces, opts, later);
        return false;
      },
      seed,
      // what its mesh is built with (a Cachet going round in GLASS builds it again with 'turning', freelook-view.js owCachetTick)
      opts,
      // its openings onto a rink (openHoles), worked out the first time they're asked for
      holes() { if (this._holes === undefined) this._holes = openHoles(L); return this._holes; },
      // leave these pieces' ids out of the mesh (none: put them all back); `meshTag` keys the layer's copy by it
      // `busy`: a MORPHEX pod's id, drawn without its open halves while its sequence swings its own (gl/room-mesh.js busy)
      // `swinging`: a fridge's id, drawn with its doors out of the mesh (gl/room-mesh.js swingParts), for them to swing as
      // a live part (swingNow, freelook-view.js owFridgeTick)
      hideMesh(ids, busy = null, swinging = null) {
        const set = new Set((ids || []).map(String));
        if (!set.size && busy == null && swinging == null) { hid = null; this.hideLive = null; return; }
        const key = [...set].sort().join(',') + (busy != null ? '+busy:' + busy : '') + (swinging != null ? '+swing:' + swinging : '');
        if (hid?.key === key) return;
        const ps = pieces.filter((p) => !set.has(String(p.id))), o = { ...opts, ...(busy != null ? { busy } : {}), ...(swinging != null ? { swinging } : {}) };
        hid = { key, bk: bk + '|hide:' + key, pieces: ps, opts: o };
        this.hideLive = { ids: [...set], busy, swinging };   // (what was asked, for the street's worker to ask of its own copy: foot-worker.js putLive)
        if (!workerUp() && !built.has(hid.bk)) keep(hid.bk, buildHere(roomLayout(r.spec, ps), o));
        else want(hid.bk, ps, o);
      },
      // a mesh the host built itself, drawn instead of the room's own till it's taken off (null): the arrange mode's
      // room with its walls down (freelook-view.js owArrangeStart). Each one set is its own copy in the layer.
      override(m) { over = m || null; if (over) overN++; },
      // ⚠ THE TAG NAMES THE MESH ITSELF (its cache key: lamp, pieces, drapes), never just the room. The layer keeps a room's
      // GPU copy long after it's out of sight (INTERIOR_LIGHT.keepMB), and a room built again for a moved chair or a
      // switched lamp came back under the same key, so the old copy went on being drawn (2026-12-15).
      meshTag: () => (over ? '|arr:' + overN : '|' + cur()),
      baseKey: () => (built.has(bk) ? bk : cur()),
      // the doors hideMesh's `swinging` took out, once the mesh without them is the one drawn (null till then)
      swingNow: () => (hid && cur() === hid.bk ? built.get(hid.bk)?.swing || null : null),
      // its lamps once its whole mesh is built ({ p, k } in the room's frame, gl/room-mesh.js), lit or not; none in the
      // en-suite, which the layer doesn't light
      lampsNow: () => (on ? (built.get(cur())?.lamps || []).filter((l) => !l.annex) : dusk ? (built.get(cur())?.lamps || []).filter((l) => l.molten) : []),
      dusk,
      // the light baked into it (gl/room-bake.js), for a room with a `mood`, lamps on: null in any other
      bakeNow: () => (on && r.spec?.mood && INTERIOR_LIGHT.bake > 0 ? built.get(cur())?.bake || null : null),
      // its hazers once its whole mesh is built (gl/room-club.js K.fogs), with the room's plan for gl/room-haze.js to
      // march in: `L` its layout's axes and size (metres, y up, as the mesh), or null in a room with none
      hazeNow: () => {
        const f = built.get(cur())?.fogs;
        return f && f.length ? { fogs: f, plan: { r: L.r, f: L.f, at: L.at, floor: L.floor || 0, w: L.w, d: L.d, h: L.h } } : null;
      },
      // its sets' screens ({ id, quad } in the room's frame, gl/room-mesh.js), for a pointer on the picture
      // its windows' panes ({ p, n, a, b, k } in the room's frame, gl/room-mesh.js windows), for the day through them as the Stage lights it
      // its en-suite (flags.room.annex): the one lamp in it and its box on the ground in the room's frame, a little past
      // its walls as the Stage has it (room-stage.js), or null. The layer lights the en-suite by it and nothing else does.
      annexNow: () => {
        const A = L.annex, lamp = on ? (built.get(cur())?.lamps || []).find((l) => l.annex) : null;
        if (!A || !lamp) return null;
        const p = L.world(A.u0 - 0.06, A.v0 - 0.06, 0), q = L.world(A.u1 + 0.06, A.v0 + (r.spec?.annex?.d || 0) + 0.2, 0);
        return { lamp, box: [Math.min(p[0], q[0]), Math.max(p[0], q[0]), Math.min(p[2], q[2]), Math.max(p[2], q[2])] };
      },
      // A LIFT'S DOORS as a live part (`liftDoorExtra`, drawn by gl/interiors.js drawExtra): a car's leaves, or a
      // landing's bronze pair, `shut` of the way closed (0 open, 1 shut, eased): a number for a car, or { [car zone]: k }
      // for a landing, a car not named drawn shut. Made again only when it moves. False with no doors to draw.
      liftDoors(shut) {
        const m = built.get(cur()), car = m?.liftDoors, leaves = car || m?.landDoors;
        if (!leaves?.length) { this.liftDoorExtra = null; return false; }
        const ks = car ? null : [];
        if (ks) for (const l of leaves) ks[l.way] = Math.max(0, Math.min(1, typeof shut === 'number' ? shut : shut?.[l.to] ?? 1));
        const k = car ? Math.max(0, Math.min(1, typeof shut === 'number' ? shut : 1)) : ks;
        const sig = (car ? [k] : ks).map((x) => Math.round(x * 400)).join(',') + '|' + cur();
        if (sig !== this._liftSig || !this.liftDoorExtra) {
          this._liftSig = sig;
          this.liftDoorExtra = { batch: liftDoorBatch(leaves, k), ver: (this.liftDoorExtra?.ver || 0) + 1 };
        }
        return true;
      },
      // a showroom's display cars and their plinths (flags.room.display, room-display.js), seen from the street as from
      // inside; null in a room with none
      get displayExtra() { return displayExtra(L)?.[0] || null; },
      winsNow: () => (built.get(cur())?.windows || []).filter((w) => w && w.p && w.n),
      screensNow: () => built.get(cur())?.screens || [],
      // a vat hall's vats and gantries in the room's frame, once its whole mesh is built (null in any other room)
      vatsNow: () => (vatRoom ? built.get(cur())?.vats || null : null),
      gantriesNow: () => (vatRoom ? built.get(cur())?.gantries || [] : []),
      // a balcony rail's panes in the room's frame, once its whole mesh is built (gl/room-bent.js)
      bentNow: r.spec?.balcony ? () => built.get(cur())?.bent || null : null,
      // a room with no shell (spec.void): what gl/room-void.js draws round it, in the room's frame, once its mesh is built
      voidNow: r.spec?.void ? () => { const v = built.get(cur())?.voidRoom || null, k = v ? doorOpen(r.spec) : 1; return !v || k >= 1 ? v : { ...v, door: k }; } : null,
      // the room as seen from its street door, if it has one and there's a picture of it (lobby-still.js)
      still: () => bakedStill(r.zone),
      parts(lod) {
        if (lod) return [{ batch: roomBox(L, linearHex(r.spec.tone?.wall) || undefined) }];
        if (over) return [{ batch: over.solid }, { batch: over.screen, screen: true }, ...[...over.textured].map(([key, b]) => ({ batch: b, tint: tintOf(key, seed), pic: picOf(key, seed), det: roomDetailOf(key) }))];
        const k = cur();
        let m = built.get(k);
        if (!m || m.spent) keep(k, (m = buildHere(k === bk ? L : hid && k === hid.bk ? roomLayout(r.spec, hid.pieces) : L, hid && k === hid.bk ? hid.opts : opts)));
        // a vat hall's glass is drawn after the fluid (`glass`), less each vat's own static fill while the fluid layer runs (`cut`)
        // every other room's panes go too, for the shutters and blinds (gl/interiors.js draws glass parts only under them,
        // so bare glass still shows the view): without them a panel's shutters printed their line and nothing came down
        const glass = !m.glass?.n ? [] : vatRoom ? [{ batch: m.glass, glass: true, cut: (m.vats || []).map((v) => v.glass).filter((g) => g && g[1] > 0) }] : [{ batch: m.glass, glass: true }];
        // and the glass that's its furniture's, drawn see-through over the room whatever the shutters do
        const hung = vatRoom ? null : furnitureGlass(m.glass);
        if (hung) glass.push({ batch: hung, glass: true, hung: true });
        const out = [{ batch: m.solid }, { batch: m.screen, screen: true }, ...[...m.textured].map(([key, b]) => ({ batch: b, tint: tintOf(key, seed), pic: picOf(key, seed), det: roomDetailOf(key) })), ...glass];
        out.up = () => spend(k, m); out.gone = () => letGone(k, m);
        return out;
      },
    });
    if (V) placeOnVessel(out[out.length - 1]);
  }
  return out;
}
