// FRAME STRIPS OF PEOPLE MOVING, for the Figure Lab's console. A still can't show a walk and a hidden Browser pane runs no
// animation frames, so this steps the people through time itself (60 a second, as the game does, so every spring and every
// change of clip is where it'd be) and lays the frames out as one contact sheet.
//
//   const { strip } = await import('/motion-strip.js');
//   await strip('walk-before', { bodies: (t) => [{ id: 'npc_x', clip: 'walk', walked: 1.4 * t, at: [0, 0], yaw: 0, pose: 'stand', sculpt: true }] });
//
// The sheet goes to %TEMP%/architect-shots/<name>.png. Open the Figure Lab first (it owns the renderer), and wait until it has
// drawn somebody: the figure's shader takes a while to link the first time.
import { figurePeople } from '/client/game/js/panels/gl/room-people.js';
import { heldProps } from '/client/game/js/panels/gl/room-held.js';
import { createBatch } from '/client/game/js/panels/gl/ballpark-mesh.js';

const figs = new Map();
// an NPC as their content file has them, or just the id
export async function person(id) {
  if (!figs.has(id)) figs.set(id, fetch('/api/npc-figure?id=' + encodeURIComponent(id)).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
  return { id, sculpt: true, pose: 'stand', at: [0, 0], yaw: 0, ...(await figs.get(id)) };
}

// `bodies(t)`: who's there at `t` seconds. t0: the first frame's time, warm: how long they're run before it, every: seconds
// between frames, n: how many. cam: { yaw, pitch, dist, fov, at }. follow(t): a point the camera goes with.
export async function strip(name, { bodies, t0 = 1000, warm = 1.5, every = 0.1, n = 12, cols = 6, cell = [300, 420], cam = {}, follow = null, hz = 60, day = 0.7, opt = {}, label = true, send = true }) {
  const { R, L } = window.__fig, canvas = document.getElementById('c'), [w, h] = cell, dpr = Math.min(2, window.devicePixelRatio || 1);
  const was = canvas.style.cssText;
  canvas.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;z-index:9`;
  const C = { yaw: Math.PI, pitch: -0.06, dist: 3, fov: 40, at: [0, 0.95, 0], ...cam };
  const sheet = document.createElement('canvas'), rows = Math.ceil(n / cols);
  sheet.width = w * cols; sheet.height = h * rows;
  const g = sheet.getContext('2d');
  g.fillStyle = '#111'; g.fillRect(0, 0, sheet.width, sheet.height);
  globalThis.__houseComic = true;
  const step = 1 / hz, per = Math.max(1, Math.round(every * hz));
  let recs = null, ms = 0, count = 0;
  for (let i = -Math.round(warm * hz); i <= per * (n - 1); i++) {
    const t = t0 + i * step, B = bodies(t), a = performance.now();
    recs = figurePeople(L, B, t, { level: 'hd', ...opt });
    ms += performance.now() - a; count += B.length;
    if (i < 0 || i % per) continue;
    const k = i / per, f = follow ? follow(t) : [0, 0, 0], cy = Math.cos(C.pitch), at = C.at.map((v, j) => v + f[j]);
    R.setFigures(recs);
    R.setProps(heldProps(createBatch(512), B, recs));
    R.setPeople(createBatch(1));
    const eye = [at[0] - Math.sin(C.yaw) * cy * C.dist, at[1] - Math.sin(C.pitch) * C.dist, at[2] - Math.cos(C.yaw) * cy * C.dist];
    R.render({ eye, yaw: C.yaw, pitch: C.pitch, fov: C.fov }, { lamp: [f[0] + 0.4, 2.5, f[2] + 1.2], lampOn: true, day, sky: [0.75, 0.82, 0.95], win: { p: [-3.2, 1.5, 1.0], n: [1, 0, 0], a: [0, 0, 1.6], b: [0, 1.3, 0] } });
    g.drawImage(canvas, (k % cols) * w, Math.floor(k / cols) * h, w, h);
    if (label) { g.fillStyle = '#e8c070'; g.font = '14px monospace'; g.fillText((k * every).toFixed(2) + 's', (k % cols) * w + 6, Math.floor(k / cols) * h + 16); }
  }
  canvas.style.cssText = was;
  let sent = null;
  if (send) { const blob = await new Promise((ok) => sheet.toBlob(ok, 'image/png')); sent = (await (await fetch('/api/shot?name=' + name, { method: 'POST', body: blob })).json()).file; }
  return { file: sent, ready: R.figuresDrawable, msPerPose: +(ms / Math.max(1, count)).toFixed(3), sheet: send ? undefined : sheet };
}
