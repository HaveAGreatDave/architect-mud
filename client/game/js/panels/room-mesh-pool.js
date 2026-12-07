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
let worker = null, asked = 0;   // null: not made yet; false: off; else an array of { w, n }
const waits = new Map();
function off(e) {
  console.warn('[room] mesh worker off, building on the page:', e?.message || e);
  if (Array.isArray(worker)) for (const x of worker) x.w.terminate();
  worker = false;
  setTimeout(() => { if (worker === false) worker = null; }, 60000);
  for (const w of waits.values()) w.done({ error: 'worker' });
  waits.clear();
}
export function meshWorkerUp() {
  if (worker === false) return false;
  if (worker) return true;
  try {
    if (typeof Worker !== 'function' || typeof document === 'undefined') { worker = false; return false; }
    const pool = [];
    for (let i = 0; i < POOL; i++) {
      const x = { w: new Worker(new URL('./room-mesh-worker.js', import.meta.url), { type: 'module' }), n: 0 };
      x.w.onmessage = ({ data }) => { const w = waits.get(data.id); if (w) { waits.delete(data.id); w.x.n--; w.done(data); } };
      x.w.onerror = off;
      pool.push(x);
    }
    worker = pool;
    return true;
  } catch { worker = false; return false; }
}
// `msg` is what room-mesh-worker.js takes ({ spec, pieces, opts, fields } or { texture, seed }); resolves to its
// answer: { mesh } or { bitmap }, or { error }. Call meshWorkerUp() first.
export function askMeshWorker(msg) {
  return new Promise((done) => {
    if (!Array.isArray(worker)) { done({ error: 'worker' }); return; }
    let x = worker[0];
    for (const y of worker) if (y.n < x.n) x = y;
    const id = ++asked;
    x.n++;
    waits.set(id, { done, x });
    x.w.postMessage({ id, ...msg });
  });
}
