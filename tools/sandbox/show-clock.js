// For a sandbox page in a pane nobody can see (`?clock=1`), loaded before anything else.
// a hidden pane draws no frames: a worker's clock stands in for the browser's
if (/[?&]clock/.test(location.search)) {
  let q = [], id = 0;
  const w = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'])));
  // (`__freeze = true` holds the picture where it is)
  w.onmessage = () => { if (window.__freeze) return; const now = q; q = []; const t = performance.now(); for (const [, f] of now) try { f(t); } catch (e) { console.error(e); } };
  window.requestAnimationFrame = (f) => { q.push([++id, f]); return id; };
  // and CSS animations don't run either: they're put at their end
  setInterval(() => { for (const a of document.getAnimations()) if (a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity) try { a.finish(); } catch { /* one with no end */ } }, 700);
  window.cancelAnimationFrame = (n) => { q = q.filter(([k]) => k !== n); };
}
