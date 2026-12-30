// room-worker-retry: a room the mesh worker couldn't build gets its light back (client/game/js/panels/room-interiors.js askAgain).
// gl/interiors.js never asks for the parts of a room it still has on the graphics card. So a room whose worker failed (a
// server restarting) was drawn on from the card with no lamps and no baked light till the page was loaded again: the Lava
// Window stood cold grey beside its own lava (2026-12-30). A worker, a clock and the long timers are faked here.
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import '../shapes/dom-stub.mjs';   // a page, for the materials painted here

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let n = 0, bad = 0;
const check = (name, ok, why = '') => { n++; if (!ok) { bad++; console.log(`  ✗ ${name}${why ? ': ' + why : ''}`); } };

let mode = 'fail', now = 1000, asks = 0;
const later = [], workers = [], real = setTimeout;
performance.now = () => now;
globalThis.setTimeout = (f, ms = 0, ...a) => (ms >= 10000 ? (later.push(f), 0) : real(f, ms, ...a));
const mesh = () => ({ solid: { data: new Float32Array(0), n: 0 }, screen: null, glass: null, textured: new Map(), lamps: [{ p: [0, 2, -2], k: 1 }], bake: { light: new Uint32Array(1) } });
globalThis.Worker = class {
  constructor() { workers.push(this); }
  terminate() {}
  postMessage(m) { asks++; if (mode === 'ok') real(() => this.onmessage({ data: { id: m.id, mesh: mesh() } }), 0); else if (mode === 'fail') real(() => this.onerror({ message: 'refused' }), 0); }
};
const warn = console.warn; console.warn = () => {};
const tick = () => new Promise((r) => real(r, 10));

const { interiorRoomsOf } = await import(pathToFileURL(join(ROOT, 'client/game/js/panels/room-interiors.js')).href);
const roomOf = (zone) => interiorRoomsOf({ tile: { x: 0, y: 0 }, rooms: [{ zone, spec: { w: 4, d: 5, h: 2.6, face: 0, mood: { gain: 1 } }, pieces: [], frame: { entry: [0, 0], side: 180, floor: 0, face: 0 } }] })[0];

const r = roomOf('zone_retry_a');
check('a room asked of the worker isn\'t ready yet', r.meshReady() === false);
await tick();
check('a worker that fails leaves it to be built here', r.meshReady() === true && !r.lampsNow().length && !r.bakeNow());
for (const f of later.splice(0)) f();   // a minute on, the pool tries a worker again
mode = 'ok'; r.meshReady(); await tick();
const early = asks;
now += 1000; r.meshReady(); await tick();
check('it isn\'t asked for again at once', asks === early, `${asks - early} more`);
now += 4000;
check('it\'s asked for again, and stays up meanwhile', r.meshReady() === true && r.meshReady() === true && asks === early + 1, `${asks - early} asked`);
await tick();
check('and has its lamps and its baked light back', r.lampsNow().length === 1 && !!r.bakeNow());
now += 60000; r.meshReady(); await tick();
check('and then nothing more is asked', asks === early + 1);

// the worker dying as the room is built here: its "couldn't" lands second, and mustn't take the good copy away
mode = 'hold';
const q = roomOf('zone_retry_b'); q.meshReady();
workers[workers.length - 1].onerror({ message: 'gone' });
q.parts(0); await tick();
check('a late failure never replaces a room built here', q.lampsNow().length > 0 || !!q.bakeNow());

// a room no worker can build is given up on
for (const f of later.splice(0)) f();
mode = 'fail';
const x = roomOf('zone_retry_c'), from = asks; x.meshReady(); await tick();
for (let i = 0; i < 40; i++) { for (const f of later.splice(0)) f(); now += 5000; x.meshReady(); await tick(); }
check('and one that never builds is given up on', asks - from <= 6, `${asks - from} asked`);

console.warn = warn;
console.log(bad ? `room-worker-retry: ${bad} of ${n} failed` : `room-worker-retry: ${n} checks passed`);
process.exit(bad ? 1 : 0);
