// A ROOM'S CATS, DRAWN BY THE STREET'S WORKER (RENDER_TUNE.footRoomCats, docs/proposals/glass-120.md "Memory, again").
//
// ⚠ A CAT USED TO KEEP THE WHOLE ROOM ON THE PAGE. The page then built a city of its own beside the worker's, for as
// long as you were in there: about 1.7 GB more on the GPU at Rusty O'Toole's (2026-12-25).
//
// The page still works the cat out (freelook-view.js owCatTick, gl/room-beasts.js catsFrame): it's the page that knows
// where everybody is and hears him. gl/cat-gpu.js catDrawer asks a renderer for two things, catMesh and freeCatMesh, and
// hands back each frame's bones. So the page's half is a renderer that posts each mesh, once, and answers with its
// number, and the worker's half gives the meshes to its own cat layer (gl/cat-layer.js) and puts them back on the bones.
//
// ⚠ NO GL AND NO DOM HERE: the smoke gate runs both halves (scripts/client/foot-worker-smoke.mjs).

let NEXT = 1;

// ── THE PAGE'S HALF ── `post(message, transfer)` is the worker's postMessage. The arrays are made for this one upload
// (catBodyMesh, catBitsMesh), so they're given away, not copied.
export function createCatHost(post) {
  return {
    catMesh(m) {
      const id = NEXT++;
      post({ type: 'cat', id, m }, [m.data, m.index, ...(m.fur || []).map((f) => f.index)].filter(Boolean).map((a) => a.buffer));
      return { cat: id };
    },
    freeCatMesh(h) { if (h?.cat) post({ type: 'catDrop', id: h.cat }); },
  };
}

// A room's `catLive` as it's sent: the meshes by number and the bones. Null for one posed for another renderer (`by`):
// its meshes are the page's own, or an older worker's, and can't be posted.
export function catsOut(v, host) {
  if (!v || !host || v.by !== host || !v.cats?.length) return null;
  return { cats: v.cats.map((c) => ({ ids: c.meshes.map((m) => m.cat), rows: c.rows, breath: c.breath })), lamps: v.lamps, amb: v.amb };
}

// ── THE WORKER'S HALF ── `lost()` says its layer isn't the one the meshes went up to (the GPU dropped the context, and
// GLASS made another): nothing is kept here once it's on the GPU, so the page is asked for them all again.
export function createCatStore(lost = () => {}) {
  const held = new Map();   // number -> { m: the mesh till it's up, h: the layer's own handle }
  let R = null;
  return {
    take(id, m) { held.set(id, { m, h: null }); },
    drop(id) {
      const x = held.get(id);
      if (x?.h) R?.freeCatMesh(x.h);
      held.delete(id);
    },
    // what gl/interiors.js draws, or null till the layer has loaded (`layer` null) or while it has none of the meshes
    live(v, layer) {
      if (!v || !layer) return null;
      if (layer !== R) {
        const had = R && [...held.values()].some((x) => x.h);
        R = layer;
        if (had) { held.clear(); lost(); }
      }
      const cats = [];
      for (const c of v.cats) {
        const meshes = [];
        for (const id of c.ids) {
          const x = held.get(id);
          if (!x) continue;
          if (!x.h) { x.h = layer.catMesh(x.m); x.m = null; }
          meshes.push(x.h);
        }
        if (meshes.length) cats.push({ meshes, rows: c.rows, breath: c.breath });
      }
      return cats.length ? { cats, lamps: v.lamps, amb: v.amb } : null;
    },
    get size() { return held.size; },
  };
}
