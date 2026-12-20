// CLOSE-UP FIGURES, ASKED FOR AHEAD AND BUILT IN WORKERS (figure-worker.js).
//
// `figureAhead(key)` says whether a figure (figure.js buildFigure's key) is ready to draw. If it isn't, it's
// queued for a worker and this says no; the caller draws something else meanwhile (the street draws the crowd's
// body, gl/street-hd.js). In the order asked, your own body first.
//
// ⚠ A FEW WORKERS, NOT ONE. A figure is 50 to 180 ms to build and its occlusion 20 to 40 ms more, and one worker
// took them one at a time, so a room or a pavement of people filled in one by one for many seconds after you
// arrived. POOL_SIZE workers take the queue side by side, each one job at a time; your own body goes to the front and
// is taken by the next worker free. Each worker keeps its own figure.js caches (heads, hands), so a pool costs a few
// megabytes a worker, which is why it stays small and is one on a machine with few cores.
//
// ⚠ NO WORKER, NO WAIT. In Node (the gates) or inside a worker (the room's window view, glass/outlook.js), the
// figure is built here and now, as it always was, and the answer is yes. A worker that fails is dropped; with none
// left it does the same from then on, so a broken worker costs the old hitch and never a street with nobody close up.
import { buildFigure, figureBuilt, figureAdopt, figureKey, FIGURE_TUNE } from './figure.js';

const POOL_SIZE = (() => {
  const n = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 2;
  return Math.max(1, Math.min(3, Math.floor(n / 2)));
})();

// ⚠ MADE AS THE QUEUE NEEDS THEM AND ENDED WHEN IT'S BEEN EMPTY FOR IDLE_MS: each is a thread with the figure code and
// its own heads and hands cached, 25 to 45 MB, and the page and the street's worker each kept three for good.
const IDLE_MS = 20000;
let sweep = 0, dead = 0;      // dead: workers that failed; as many as the pool, and it's built here from then on
let pool = null;              // null not started, else [{ w, job }]
const queue = [];             // [{ k, key }] waiting, first-asked (or your own) first
const asked = new Set();      // figureKeys queued or building
let seq = 0;

function spawn() {
  const slot = { w: null, job: null };
  const w = new Worker(new URL('./figure-worker.js', import.meta.url), { type: 'module' });
  slot.w = w;
  w.onmessage = ({ data }) => {
    const job = slot.job;
    if (!job || data.id !== job.id) return;
    slot.job = null;
    if (data.F) figureAdopt(job.key, data.F);
    else console.warn('[figure-ahead] the worker could not build a figure; building it here:', data.error);
    asked.delete(job.k);
    pump();
    idle();
  };
  w.onerror = (e) => {
    console.warn('[figure-ahead] a worker failed:', e?.message);
    w.terminate();
    pool = pool.filter((s) => s !== slot);
    dead++;
    // its job goes back to the front for another worker, or is built here when there's none left
    if (slot.job) { queue.unshift({ k: slot.job.k, key: slot.job.key }); slot.job = null; }
    if (dead >= POOL_SIZE && !pool.length) { for (const j of queue.splice(0)) { asked.delete(j.k); buildFigure(j.key); } return; }
    pump();
  };
  return slot;
}

function start() {
  if (pool && pool.length) return true;
  if (dead >= POOL_SIZE || typeof Worker !== 'function' || typeof document === 'undefined') return false;
  pool ??= [];
  try { pool.push(spawn()); } catch { dead = POOL_SIZE; return false; }
  return true;
}
function idle() {
  if (sweep) return;
  sweep = setTimeout(() => {
    sweep = 0;
    if (queue.length || pool.some((s) => s.job)) { idle(); return; }
    for (const s of pool.splice(0)) s.w.terminate();
  }, IDLE_MS);
}

function pump() {
  if (!pool) return;
  // a worker more for each one waiting past those free, up to POOL_SIZE
  for (let free = pool.filter((s) => !s.job).length; free < queue.length && pool.length < POOL_SIZE - dead; free++) {
    try { pool.push(spawn()); } catch { break; }
  }
  for (const slot of pool) {
    if (slot.job) continue;
    let job = queue.shift();
    while (job && figureBuilt(job.key)) { asked.delete(job.k); job = queue.shift(); }
    if (!job) return;
    slot.job = { ...job, id: ++seq };
    // (which body is said in the key: the worker has its own FIGURE_TUNE, which nothing here sets)
    try { slot.w.postMessage({ id: slot.job.id, key: { ...job.key, anat: job.key.anat ?? FIGURE_TUNE.anatomy } }); }
    catch (e) { console.warn('[figure-ahead] a key would not post; building it here:', e?.message); slot.job = null; asked.delete(job.k); buildFigure(job.key); }
  }
}

// `first`: to the front of the queue, even if it was asked for already (your own body: it waited behind every
// passer-by on the street and took minutes to come in, David, 2026-12-09)
export function figureAhead(key, first = false) {
  if (figureBuilt(key)) return true;
  if (!start()) { buildFigure(key); return true; }
  const k = figureKey(key);
  if (!asked.has(k)) { asked.add(k); (first ? queue.unshift : queue.push).call(queue, { k, key }); pump(); }
  else if (first) {
    const i = queue.findIndex((j) => j.k === k);
    if (i > 0) queue.unshift(queue.splice(i, 1)[0]);
  }
  return false;
}
// What's waiting, for a bench: queued, how many are building, and the workers.
export const figureAheadStats = () => ({ queued: queue.length, busy: pool ? pool.filter((s) => s.job).length : 0, workers: pool === null ? 'idle' : pool.length || 'off' });
