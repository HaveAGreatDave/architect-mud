// GLASS ON ITS OWN THREAD, FOR THE CITY FROM A HIGH FLOOR (outlook.js starts it). A city paint takes tens of
// milliseconds and on the main thread froze the room for all of them, so the frame rate flipped between
// 60 and 15. Here it paints on its own canvas and posts each paint back as a bitmap, and the room never waits.
//
// ⚠ windshield.js EXPECTS A PAGE, SO IT GETS A SMALL ONE (fake-page.js), set before the renderer is imported.
// ⚠ ONE FRAME AT A TIME. Each `frame` is answered with `painted`, and the page sends the next only then, so
// this always paints the newest camera and never works through a backlog.

import { eyeBase, facadePaint, viewOf } from '../room-view.js';
import { aPage, asElement } from './fake-page.js';

const ID = 'gl-outlook-canvas';

let G = null, msg = null, base = null, main = null, warming = null;

// the renderer, loaded once (most of the seconds a view takes to start)
function warm() {
  if (warming) return warming;
  main = asElement(new OffscreenCanvas(1, 1));
  aPage({ [ID]: main });
  warming = (async () => {
    G = await import('../windshield.js');
    await (await import('../gl/install.js')).installGL?.();
  })();
  return warming;
}

// a balcony room's building's face, for the room to paint its outside with (room-view.js facadePaint)
const paintOf = () => { try { return facadePaint(msg, base, G.modelFaceAt); } catch { return null; } };

async function start(m) {
  msg = m.msg;
  await warm();
  base = eyeBase(msg, G.modelTopZAt);
  self.postMessage({ type: 'ready', eye: base.z, eyeX: base.x, eyeY: base.y, paint: paintOf(), fxK: G.viewLatFocal(1000, null) / 500, vfK: G.viewFocal(1000, 1) / 1000 });
}

async function frame(m) {
  if (main.width !== m.W || main.height !== m.H) { main.width = m.W; main.height = m.H; }
  G.paintWindshield(ID, viewOf(msg, base, { ...m, gl: !!G.RENDER_TUNE.gl }));
  const bitmap = await createImageBitmap(main);
  self.postMessage({ type: 'painted', bitmap }, [bitmap]);
}

self.onmessage = (e) => {
  const m = e.data;
  try {
    if (m.type === 'start') start(m).catch((err) => self.postMessage({ type: 'failed', why: String(err?.message || err) }));
    else if (m.type === 'sky') msg.sky = { ...(msg.sky || {}), ...m.sky };
    // the next room of the same building: the eye moves, the map stays (outlook.js `place`)
    else if (m.type === 'place') {
      msg = { ...msg, ...m.msg };
      if (G) { base = eyeBase(msg, G.modelTopZAt); self.postMessage({ type: 'placed', eye: base.z, eyeX: base.x, eyeY: base.y, paint: paintOf() }); }
    }
    else if (m.type === 'frame' && G && base) frame(m).catch((err) => self.postMessage({ type: 'failed', why: String(err?.message || err) }));
    // for a harness: what the worker last painted, whether or not the page is presenting frames
    else if (m.type === 'peek') (main ? main.convertToBlob({ type: 'image/jpeg', quality: 0.9 }) : Promise.resolve(null)).then((blob) => self.postMessage({ type: 'peeked', blob }));
  } catch (err) { self.postMessage({ type: 'failed', why: String(err?.message || err) }); }
};
