// THE ONE ROOM MESH WORKER (room-mesh-worker.js), shared by the Room Stage's bake-ahead (room-stage.js) and the rooms
// GLASS draws in the city (room-interiors.js). Each kept a worker of its own, and each worker is a heap of its own
// with the whole mesher and figure code loaded in it: two copies where one does (2026-11-25).
// A worker that won't load: everything waiting gets { error: 'worker' }, and nothing is sent to it for a minute. Then
// it's tried again, since a server restarting under --watch refuses the worker's fetch for a few seconds.
// A POOL ON A DESKTOP (one-world mission, 2026-12-05): a cold room is about 200 ms in the worker and the Solenne's 21 were
// 14 s end to end, one at a time, the loading screen waiting on the ones round you. Two or three workers build them side
// by side; a phone (or a PC with few cores) keeps one, since each is a heap with the whole mesher in it. A job goes to
// the worker with the fewest waiting.
const POOL = (() => {
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
  const phone = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return phone ? 1 : Math.max(1, Math.min(3, cores - 3));
})();
// ⚠ AND LET GO WHEN THERE'S NOTHING TO BUILD. Each is a thread with the whole mesher compiled into it, 20 MB or so with
// nothing in hand, on the page and again in the street's worker. They're made as jobs need them, one that's had no job
// for IDLE_MS is ended, and one stays so the next door doesn't wait on a worker starting.
const IDLE_MS = 20000, IDLE_KEEP = 1;
let sweep = 0;
let worker = null, asked = 0;   // null: not made yet; false: off; else an array of { w, n, at }
const waits = new Map();
function off(e) {
  console.warn('[room] mesh worker off, building on the page:', e?.message || e);
  if (Array.isArray(worker)) for (const x of worker) x.w.terminate();
  worker = false;
  setTimeout(() => { if (worker === false) worker = null; }, 60000);
  for (const w of waits.values()) w.done({ error: 'worker' });
  waits.clear();
  for (const j of [...queue.now, ...queue.later]) { j.queued = false; j.done({ error: 'worker' }); }
  queue.now.length = 0; queue.later.length = 0;
}
function add() {
  const x = { w: new Worker(new URL('./room-mesh-worker.js', import.meta.url), { type: 'module' }), n: 0, at: performance.now() };
  x.w.onmessage = ({ data }) => { const w = waits.get(data.id); if (w) { waits.delete(data.id); w.x.n--; w.x.at = performance.now(); w.done(data); idle(); } pump(); };
  x.w.onerror = off;
  worker.push(x);
  return x;
}
function idle() {
  if (sweep || !Array.isArray(worker) || worker.length <= IDLE_KEEP) return;
  sweep = setTimeout(() => {
    sweep = 0;
    if (!Array.isArray(worker)) return;
    const t = performance.now() - IDLE_MS;
    for (let i = worker.length - 1; i >= 0 && worker.length > IDLE_KEEP; i--) if (!worker[i].n && worker[i].at <= t) worker.splice(i, 1)[0].w.terminate();
    idle();
  }, IDLE_MS);
}
export function meshWorkerUp() {
  if (worker === false) return false;
  if (worker) return true;
  try {
    if (typeof Worker !== 'function' || typeof document === 'undefined') { worker = false; return false; }
    worker = [];
    add();
    return true;
  } catch { worker = false; return false; }
}
// ⚠ THE ROOM YOU'RE AT GOES FIRST (2026-12-22). Every job went straight to a worker, which builds in the order it's
// sent, so the rooms built ahead of you (interiors-near.js warmAhead: the Solenne's flats, from 2.6 tiles off) were
// a queue of seconds in front of the lobby you then walked into. Now a worker holds at most IN_FLIGHT jobs and the
// rest wait here, the ones wanted now (`later` false) before the ones asked ahead; `hurry()` on the promise moves one
// asked ahead to the front when it's wanted after all.
const IN_FLIGHT = 1;
const queue = { now: [], later: [] };
function pump() {
  if (!Array.isArray(worker)) return;
  while (queue.now.length || queue.later.length) {
    let x = null;
    for (const y of worker) if (y.n < IN_FLIGHT && (!x || y.n < x.n)) x = y;
    // everybody's busy: another, while the pool has room
    if (!x && worker.length < POOL) { try { x = add(); } catch { /* the ones there are take it */ } }
    if (!x) return;
    const job = queue.now.shift() || queue.later.shift();
    job.queued = false;
    x.n++;
    waits.set(job.id, { done: job.done, x });
    x.w.postMessage({ id: job.id, ...job.msg });
  }
}
// `msg` is what room-mesh-worker.js takes ({ spec, pieces, opts, fields } or { texture, seed }); resolves to its
// answer: { mesh } or { bitmap }, or { error }. Call meshWorkerUp() first. `later`: asked ahead, not needed yet.
export function askMeshWorker(msg, { later = false } = {}) {
  let job = null;
  const p = new Promise((done) => {
    if (!Array.isArray(worker)) { done({ error: 'worker' }); return; }
    job = { id: ++asked, msg, done, queued: true };
    (later ? queue.later : queue.now).push(job);
    pump();
  });
  p.hurry = () => {
    if (!job?.queued) return;
    const i = queue.later.indexOf(job);
    if (i >= 0) { queue.later.splice(i, 1); queue.now.push(job); pump(); }
  };
  return p;
}
