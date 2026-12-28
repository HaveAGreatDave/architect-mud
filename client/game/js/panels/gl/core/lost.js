// One loss-and-restore protocol for every renderer (docs/proposals/gl-core.md phase 1, `core/lost.js`).
//
// A canvas gets ONE listener for 'webglcontextlost' and one for 'webglcontextrestored', however many views draw on
// its context. Each view subscribes with `watchLoss` and is told; on a shared host (phase 6) one loss reaches them
// all, and one restore rebuilds them all. The listener always calls preventDefault, without which the browser never
// offers a restore.
//
// What each renderer did before this, five copies of it: preventDefault, set a flag, and let its owner see the flag
// and build a fresh view. That's still the contract: `lost()` is the flag, `onLost` and `onRestored` are optional.
//
// Every loss is recorded once on `window.__glLosses` with what each subscriber's `describe()` says about itself
// (the window view says its last passes and frame gaps), because a reset gives no reason of its own.

const hubs = new WeakMap();

function hubFor(canvas) {
  let h = hubs.get(canvas);
  if (h) return h;
  h = { subs: new Set(), lost: false, losses: 0 };
  h.onLost = (e) => {
    e?.preventDefault?.();
    if (h.lost) return;
    // Everybody watching has said they're done, so the context was thrown away on purpose (loseContext frees it). That's
    // not a crash, and saying so would have every cache that listens below drop good pictures.
    if (!h.subs.size) return;
    h.lost = true; h.losses++;
    const rec = { at: new Date().toISOString(), hidden: typeof document !== 'undefined' ? document.hidden : null, views: [] };
    for (const s of h.subs) {
      s.lost = true;
      if (s.describe) { try { rec.views.push({ name: s.name, ...s.describe() }); } catch { rec.views.push({ name: s.name }); } }
      else rec.views.push({ name: s.name });
    }
    try { (window.__glLosses = window.__glLosses || []).push(rec); } catch { /* no window */ }
    // Caches that hold GPU-backed pictures (worker ImageBitmaps) listen for this: a GPU process crash blanks them, and a
    // rebuilt scene would upload the blanks (room-interiors.js pics).
    try { window.dispatchEvent(new CustomEvent('gl:lost', { detail: rec })); } catch { /* no window */ }
    console.error('[gl] context lost', rec.views.length === 1 ? rec.views[0] : rec);
    for (const s of [...h.subs]) { try { s.onLost?.(rec); } catch (err) { console.error('[gl] onLost', s.name, err); } }
  };
  h.onRestored = () => {
    h.lost = false;
    for (const s of [...h.subs]) { s.lost = false; try { s.onRestored?.(); } catch (err) { console.error('[gl] onRestored', s.name, err); } }
  };
  canvas.addEventListener?.('webglcontextlost', h.onLost, false);
  canvas.addEventListener?.('webglcontextrestored', h.onRestored, false);
  hubs.set(canvas, h);
  return h;
}

// Subscribe a view to its canvas's loss. Returns { lost(), dispose() }. `lost()` is true from the loss until a
// restore (and true at once if the context was already lost when the view subscribed).
export function watchLoss(canvas, { name = 'view', onLost = null, onRestored = null, describe = null, gl = null } = {}) {
  const h = hubFor(canvas);
  const s = { name, onLost, onRestored, describe, lost: h.lost || !!(gl && gl.isContextLost && gl.isContextLost()) };
  h.subs.add(s);
  return {
    lost: () => s.lost || !!(gl && gl.isContextLost && gl.isContextLost()),
    dispose: () => { h.subs.delete(s); },
  };
}

// How many views are watching a canvas, and how many losses it has had (tests and the dev panel).
export function lossStats(canvas) { const h = hubs.get(canvas); return h ? { views: h.subs.size, losses: h.losses, lost: h.lost } : null; }
