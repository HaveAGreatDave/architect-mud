// THE ONE ROOM MESH WORKER (room-mesh-worker.js), shared by the Room Stage's bake-ahead (room-stage.js) and the rooms
// GLASS draws in the city (room-interiors.js). Each kept a worker of its own, and each worker is a heap of its own
// with the whole mesher and figure code loaded in it: two copies where one does (2026-11-25).
// A worker that won't load: everything waiting gets { error: 'worker' }, and nothing is sent to it for a minute. Then
// it's tried again, since a server restarting under --watch refuses the worker's fetch for a few seconds.
let worker = null, asked = 0;
const waits = new Map();
export function meshWorkerUp() {
  if (worker === false) return false;
  if (worker) return true;
  try {
    if (typeof Worker !== 'function' || typeof document === 'undefined') { worker = false; return false; }
    worker = new Worker(new URL('./room-mesh-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { const w = waits.get(data.id); if (w) { waits.delete(data.id); w(data); } };
    worker.onerror = (e) => {
      console.warn('[room] mesh worker off, building on the page:', e?.message || e);
      worker.terminate(); worker = false;
      setTimeout(() => { if (worker === false) worker = null; }, 60000);
      for (const w of waits.values()) w({ error: 'worker' });
      waits.clear();
    };
    return true;
  } catch { worker = false; return false; }
}
// `msg` is what room-mesh-worker.js takes ({ spec, pieces, opts, fields } or { texture, seed }); resolves to its
// answer: { mesh } or { bitmap }, or { error }. Call meshWorkerUp() first.
export function askMeshWorker(msg) {
  return new Promise((done) => {
    if (!worker) { done({ error: 'worker' }); return; }
    const id = ++asked;
    waits.set(id, done);
    worker.postMessage({ id, ...msg });
  });
}
