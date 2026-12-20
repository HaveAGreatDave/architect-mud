// THE STREET'S BAKE, OFF THE MAIN THREAD.
//
// actor3d.js starts this when the street's bodies come from the close-up figure (ACTOR_BAKE.hd): building
// the figure, cutting it down and skinning every frame of four silhouettes is seconds of work, and each
// figure is one block of it too long to slice. This runs the same bake (actorBake) and hands every
// array back without copying it.
import { ACTOR_BAKE, actorBake } from './actor3d.js';

self.onmessage = (e) => {
  ACTOR_BAKE.hd = !!(e.data && e.data.hd);
  ACTOR_BAKE.skin = !!(e.data && e.data.skin);
  const bake = actorBake();
  // `light`: a thread that builds and never draws (glass/foot-build-worker.js) wants each body's height and its clips'
  // rows, not the baked frames, which are 400 MB
  if (e.data && e.data.light) {
    const slim = ({ nv, nt, W, rows, H, frames, top, clips, sil, ground, far }) => ({ nv, nt, W, rows, H, frames, top, clips, sil, ground, light: true, ...(far ? { far: slim(far) } : {}) });
    const sils = bake.sils.map(slim);
    self.postMessage({ bake: { ...sils[0], sils } });
    return;
  }
  // the lab's frames in metres (`preview`) are its own: what's drawn wants the idle's first, the rest shape, and no more
  // (gl/actors.js meshFor). All of them were nearly half the bake
  const rest = (s) => { if (s?.preview) { const i = s.clips.idle.row0; s.preview = s.preview.slice(i * s.nv * 3, (i + 1) * s.nv * 3); s.previewRow = i; } };
  for (const s of bake.sils) { rest(s); rest(s.far); }
  rest(bake);
  const buffers = new Set();
  const take = (o) => { if (o) for (const v of Object.values(o)) if (ArrayBuffer.isView(v)) buffers.add(v.buffer); };
  for (const s of bake.sils) { take(s); take(s.far); }
  self.postMessage({ bake }, [...buffers]);
};
