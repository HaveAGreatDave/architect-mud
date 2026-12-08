// GLASS'S CITY FROM A HIGH FLOOR (freelook-view.js owPano). On a high floor the whole city is in view through the
// glass, and drawing it live every frame costs as much as a street frame (sixty-fps.md, "The cached outlook"). So the
// city round the building is painted six times on its own thread (outlook-worker.js): the room's front, right, back
// and left, then down and up, each a 90 degree square. GLASS draws them behind the room as its background
// (gl/pano.js), each face corrected for the step you've taken since it was painted, so the city stays put in the
// world. Low down (owPanoLow) GLASS draws the real city instead, since a pavement a few metres off can't be a picture.
// It was the Room Stage's view out of its windows until the Stage was deleted (2026-12-08).
//
// ⚠ IT PAINTS ON ITS OWN THREAD, one face at a time: all six as soon as it's up, then, while you're looking out, as
// fast as the worker goes, the faces you're looking through first (`pick`). The next face is sent as soon as the last
// comes back (`send` from `painted`), not at the next frame, which left the worker idle half the time. And `pick`
// shares the paints out by how much of the screen each face covers (`cover`). Where a worker can't run, the paint
// runs on the main thread instead (`here`).
// ⚠ THE DOWN AND UP FACES ARE PITCHED TILT (1.45), NOT 90 degrees: GLASS turns no further. With only the four level
// faces, looking down off a high floor ran off their bottoms and the street below smeared into streaks.
// ⚠ A FACE IS 90 degrees EACH WAY. GLASS's lateral and vertical scales differ (windshield.js viewFocal, viewLatFocal),
// so a face's width is chosen to make its two projection scales equal (`face`).
// ⚠ THE BUILDING ITSELF ISN'T DRAWN. eyeBase in room-view.js takes it off the centre tile. A room with a balcony is
// the exception (`msg.cut`): it keeps the building, and GLASS leaves out only the room's own spot in it (roomCut).

import { loadWindshield, paintWindshield, disposeWindshield, ensureWindshieldStyles, modelTopZAt, modelFaceAt, viewFocal, viewLatFocal, RENDER_TUNE } from '../windshield-lazy.js';
import { eyeBase, facadePaint, lensOf, viewOf } from '../room-view.js';

const FACE_PX = 1024;      // a face's height in pixels: 90° over the room's screen height, so 512 showed soft
const FACES = 6;           // front, right, back, left, down, up
const TILT = 1.45;         // the down and up faces' pitch: as far as GLASS turns (windshield.js clamps at 1.45)
// ⚠ AND THEY'RE WIDER THAN 90°: POLE is the tan of half their span (about 109°). Pitched 83° and 90° wide, the down face
// left a hole below the level faces behind you and to the back corners (down to 52° under the horizon straight back),
// where the shader read past a face's edge and the clamped edge streaked under the buildings. 1.28 closes it; the rest
// is room for the seam's blend. gl/pano.js reads the same number (PANO_POLE).
const POLE = 1.4;
const STALE_EVERY = 8;
// ⚠ THE FIRST SET OF FACES IS HALF A CITY. GLASS builds its water, the street kit's lanes and walkways and some of its
// tables over its first seconds, so the first paint of each face had green ground where the Basin and the streets
// should be, and a face you weren't looking through kept that picture for minutes (only STALE_EVERY reached it).
// So once all six are up, every face is painted again at each of these times after, seen or not.
const SETTLE_MS = [1500, 4000, 9000];     // every this many paints, the face longest unpainted, seen or not
// face i's pose about the room's bearing: [yaw offset in degrees, pitch in radians]
const POSE = [[0, 0], [90, 0], [180, 0], [270, 0], [0, -TILT], [0, TILT]];
// and the way it looks, in pick's frame: [along the bearing, a quarter turn on, up]
const FACE_DIR = POSE.map(([a, p]) => { const r = (a * Math.PI) / 180; return [Math.cos(r) * Math.cos(p), Math.sin(r) * Math.cos(p), Math.sin(p)]; });
const COVER_X = 9, COVER_Y = 7;   // the grid `cover` samples the screen on, edges included
const SLIVER = 0.2;        // a face on screen at all gets paints as if it covered this much more of it
const PIPE_MS = 120;       // the next face is sent straight from the last one's return only while the room is ticking
export const PANO_TILT = TILT, PANO_POLE = POLE;


// msg is `room_outlook`: { gx, gy, storey, storeys, bearing, map, skyline, sky, roads, regions }. `host` is the
// element the hidden paint canvas goes in. `onPano(i, picture, lens, at)` hands GLASS face i (0 front, 1 right,
// 2 back, 3 left, 4 down, 5 up) and the spot in the room it was painted from. `feed()` is what's moving now.
export function createOutlook(msg, { host, onFail, onPano, feed }) {
  const id = 'gl-outlook-' + Math.random().toString(36).slice(2, 8);
  let alive = true, el = null, painted = 0, K = null, worker = null, free = false, base = null, peek = null;
  let F = null, next = 0, filled = 0, sentFace = 0, nPaint = 0, lastAt = new Array(FACES).fill(0), fullAt = 0, postedAt = 0, lag = 33, gl = true;
  // `lastAt` is when each face was last SENT to be painted, so a face on its way back isn't asked for twice
  // paints back from the worker and not yet handed to the room, the newest per face
  const faces = [], fresh = new Map();
  // what the next paint is for: the room's last `tick`, while there's something to paint, and when it came
  let want = null, wantAt = 0;
  // ⚠ EACH FACE IS PAINTED FROM WHERE YOU STOOD WHEN IT WAS SENT (`cap`), and handed to the room with that spot
  // (`faceAt`, [u, v] in the room's metres). The room's shader corrects every pixel for the step between that spot and
  // your eye now (gl/pano.js). Painted from one spot on the front glass, as they were, a person a pace outside
  // was drawn the size they'd be from the glass however far back you stood: two or three times too big from the
  // middle of a shop. `cap` is the last spot the room said you were at; before it has said, the front glass's middle.
  let cap = { at: [0, 0], room: [1, 1] }, sentCap = cap;
  const faceAt = [], freshAt = new Map();
  // ⚠ ONE SPOT FOR THE WHOLE ROOM: ITS MIDDLE. Moved with you, every repaint came from a new spot, and the correction
  // (gl/pano.js PANO.proxy) is right only at one distance, so the old picture and the new one never quite
  // agreed: the view jittered in pieces as you walked, and every time the spot moved the fade put two cities over each
  // other. From one fixed spot every repaint lines up with the last, and your walking is the shader's correction alone,
  // which is smooth. It moves only when the room does.
  const capOf = (look) => {
    if (!Array.isArray(look?.room)) return cap;
    if (cap.room[0] !== look.room[0] || cap.room[1] !== look.room[1]) cap = { at: [0, look.room[1] / 2], room: look.room };
    return cap;
  };

  const canvas = () => {
    el?.remove();
    el = document.createElement('canvas');
    el.id = id;
    el.className = 'gl-outlook';
    el.style.visibility = 'hidden';
    el.setAttribute('aria-hidden', 'true');
    host.prepend(el);
    return el;
  };
  const fail = (why) => { console.warn('[outlook] no city from the high floor:', why); alive = false; onFail?.(); };
  const ready = (m) => { K = { fxK: m.fxK, vfK: m.vfK }; };
  // the eye, and for a balcony room the paint on its building's face there (room-view.js facadePaint)
  const based = () => { const b = eyeBase(msg, modelTopZAt); try { b.paint = facadePaint(msg, b, modelFaceAt); } catch { b.paint = null; } return b; };
  // a face's size and lens: 90° tall, and wide enough to be 90° across as well
  const face = () => {
    const fh = FACE_PX, fw = Math.max(64, Math.round(K.fxK * fh / (2 * K.vfK))), { k, lens } = lensOf(K.fxK, K.vfK, fw, fh, 90);
    return { fw, fh, k, lens };
  };
  const give = (i, pic) => {
    filled = Math.min(FACES, filled + 1);
    if (filled === FACES && !fullAt) fullAt = performance.now();
    try { onPano?.(i, pic, F.lens, faceAt[i] || null); } catch (e) { console.warn('[outlook] the city face', e?.message); }
  };

  // the fallback: the same paint, here
  // ⚠ A RENDERER THAT WON'T LOAD IS TRIED AGAIN, every few seconds up to RETRY_MAX_MS, for as long as you're in the room.
  // The usual cause is the server restarting (--watch, a deploy): every fetch is refused for a few seconds, and the
  // server sends no new `room_outlook` when the socket comes back, so giving up left the windows black until a reload.
  // `onFail` still goes at the first miss, and GLASS draws the real city meanwhile.
  let retryMs = 0, retryTimer = 0;
  const RETRY_MAX_MS = 30000;
  function here() {
    worker?.terminate();
    worker = null; free = false; K = null;
    canvas();
    loadWindshield().then(() => {
      if (!alive) return;
      retryMs = 0;
      ensureWindshieldStyles();
      base = based();
      ready({ eye: base.z, eyeX: base.x, eyeY: base.y, paint: base.paint, fxK: viewLatFocal(1000, null) / 500, vfK: viewFocal(1000, 1) / 1000 });
    }).catch((e) => {
      if (!alive) return;
      if (!retryMs) { console.warn('[outlook] no city yet, trying again:', e?.message); onFail?.(); }
      retryMs = Math.min(RETRY_MAX_MS, (retryMs || 1000) * 2);
      retryTimer = setTimeout(() => { if (alive) here(); }, retryMs);
    });
  }

  try {
    canvas();
    if (typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function') throw new Error('no offscreen canvas');
    worker = new Worker(new URL('./outlook-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: m }) => {
      if (m.type === 'ready') { base = { x: m.eyeX, y: m.eyeY, z: m.eye, paint: m.paint || null }; ready(m); free = true; }
      else if (m.type === 'placed') base = { x: m.eyeX, y: m.eyeY, z: m.eye, paint: m.paint || null };
      else if (m.type === 'painted') { painted++; if (postedAt) lag += (performance.now() - postedAt - lag) * 0.3; free = true; fresh.get(sentFace)?.close(); fresh.set(sentFace, m.bitmap); freshAt.set(sentFace, sentCap.at); send(); }
      else if (m.type === 'peeked') peek?.(m.blob);
      else if (m.type === 'failed') { console.warn('[outlook] the worker failed:', m.why); here(); }
    };
    worker.onerror = (e) => { console.warn('[outlook] the worker failed:', e?.message); e?.preventDefault?.(); if (worker) here(); };
    worker.postMessage({ type: 'start', msg });
  } catch (e) { here(); }
  // how much of the screen each face covers: a grid of rays through the room's camera, each given to the face it's
  // most nearly facing, as gl/pano.js does a pixel. The room's own walls are counted too; it's the shares that matter.
  const share = new Float32Array(FACES);
  function cover(look) {
    share.fill(0);
    const ya = ((look.yaw - (msg.bearing || 0)) * Math.PI) / 180, p = look.pitch || 0;
    const cy = Math.cos(ya), sy = Math.sin(ya), cp = Math.cos(p), sp = Math.sin(p);
    const fwd = [cy * cp, sy * cp, sp], rt = [-sy, cy, 0], up = [-cy * sp, -sy * sp, cp];
    const tv = Math.tan(((look.fov || 60) * Math.PI) / 360), th = (tv * (host?.clientWidth || 16)) / (host?.clientHeight || 9);
    for (let j = 0; j < COVER_Y; j++) for (let i = 0; i < COVER_X; i++) {
      const x = ((2 * i) / (COVER_X - 1) - 1) * th, y = ((2 * j) / (COVER_Y - 1) - 1) * tv;
      const d0 = fwd[0] + x * rt[0] + y * up[0], d1 = fwd[1] + x * rt[1] + y * up[1], d2 = fwd[2] + y * up[2];
      let best = 0, bf = -Infinity;
      for (let k = 0; k < FACES; k++) { const f = FACE_DIR[k], v = d0 * f[0] + d1 * f[1] + d2 * f[2]; if (v > bf) { bf = v; best = k; } }
      share[best] += 1 / (COVER_X * COVER_Y);
    }
  }
  // the face to paint next: of those on screen, the one longest unpainted, weighted by how much of the screen it
  // covers, so the face you're looking through comes round most often. Now and then the oldest of all of them.
  const pickSeen = (look, now) => {
    cover(look);
    let best = -1, bs = -1;
    for (let i = 0; i < FACES; i++) {
      if (!share[i]) continue;
      const s = (now - lastAt[i] + 1) * (share[i] + SLIVER);
      if (s > bs) { best = i; bs = s; }
    }
    return best < 0 ? 0 : best;
  };
  const pick = (look, now) => {
    if (nPaint % STALE_EVERY) return pickSeen(look, now);
    let best = 0;
    for (let i = 1; i < FACES; i++) if (lastAt[i] < lastAt[best]) best = i;
    return best;
  };
  // the first round: the face you're looking through before the ones behind you, so the glass in view isn't empty
  // for five paints; then the unpainted rest in turn. `lastAt` 0 is a face not sent since the last `place`.
  // a face still holding a paint from before the latest settle time that's passed (SETTLE_MS), or -1
  const settling = (now) => {
    if (!fullAt) return -1;
    let due = 0;
    for (const ms of SETTLE_MS) if (now >= fullAt + ms) due = fullAt + ms;
    if (!due) return -1;
    for (let k = 0; k < FACES; k++) { const j = (next + k) % FACES; if (lastAt[j] < due) return j; }
    return -1;
  };
  const choose = (look, now) => { if (filled < FACES) return firstPass(look, now); const j = settling(now); if (j >= 0) return j; if (look) return pick(look, now);
    // settling with no glass in view: the face painted longest ago
    let o = 0; for (let k = 1; k < FACES; k++) if (lastAt[k] < lastAt[o]) o = k; return o; };
  const firstPass = (look, now) => {
    if (look) { const p = pickSeen(look, now); if (!lastAt[p]) return p; }
    for (let k = 0; k < FACES; k++) { const j = (next + k) % FACES; if (!lastAt[j]) return j; }
    return next;
  };
  // the next face to the worker, if it's free and the room still wants one: from `tick`, and straight from the last
  // paint's return while the room is ticking (PIPE_MS), so the worker never sits waiting for a frame
  function send() {
    if (!alive || !worker || !free || !want || !F) return;
    const t = performance.now();
    if (t - wantAt > PIPE_MS) return;
    const { hour, wx, look } = want;
    const i = choose(look, t), c = capOf(look);
    const pose = { yaw: (((msg.bearing || 0) + POSE[i][0]) % 360 + 360) % 360, pitch: POSE[i][1], fov: 90, at: c.at, room: c.room, deck: !!look?.deck };
    free = false; postedAt = t; sentFace = i; sentCap = c; lastAt[i] = t; next = (i + 1) % FACES; nPaint++;
    worker.postMessage({ type: 'frame', hour, wx, look: pose, fed: feed?.(), k: i >= 4 ? F.k / POLE : F.k, W: F.fw, H: F.fh });
  }

  return {
    get painted() { return filled >= FACES && painted > 8; },   // every face, and past the provisional floor LUT
    // all four faces up: the loading veil waits for this, not for `painted`
    get shown() { return filled >= FACES; },
    // for a harness: how many paints, a paint's round trip in ms, and how many faces are up
    get stats() { return { paints: painted, lag: Math.round(lag), worker: !!worker, gl, faces: filled }; },
    // what the worker's canvas holds, as a blob, for a harness
    peek: () => new Promise((res) => { peek = res; worker?.postMessage({ type: 'peek' }); }),
    // once a frame. `look` ({ yaw degrees, pitch radians, fov degrees, room: [w, d] }) is non-null while you're looking out.
    tick(hour, wx, look) {
      if (!alive || !K) return null;
      F ||= face();
      for (const [i, b] of fresh) {
        faces[i]?.close?.(); faces[i] = b; faceAt[i] = freshAt.get(i) || null; give(i, b);
      }
      fresh.clear(); freshAt.clear();
      const t = performance.now();
      // every face once, then, while there's glass in view, as fast as the worker goes: the faces you're looking
      // at first, so what moves out there moves at the frame rate, and the rest now and then
      want = filled < FACES || look || settling(t) >= 0 ? { hour, wx, look } : null; wantAt = t;
      if (!want) return null;
      if (worker) { send(); return null; }
      const i = choose(look, t), c = capOf(look);
      const pose = { yaw: (((msg.bearing || 0) + POSE[i][0]) % 360 + 360) % 360, pitch: POSE[i][1], fov: 90, at: c.at, room: c.room, deck: !!look?.deck };
      faceAt[i] = c.at;
      if (el.width !== F.fw || el.height !== F.fh) { el.width = F.fw; el.height = F.fh; }
      postedAt = t; lastAt[i] = t; next = (i + 1) % FACES; nPaint++;
      try { paintWindshield(id, viewOf(msg, base, { hour, wx, look: pose, fed: feed?.(), k: i >= 4 ? F.k / POLE : F.k, gl: !!RENDER_TUNE?.gl })); painted++; give(i, el); } catch (e) { fail(e?.message); }
      return null;
    },
    // the tile this view was started on: a room on another tile needs a view of its own
    get tile() { return `${msg.gx},${msg.gy}`; },
    // a new room of the same building: where it stands, the way it faces, how high. All six faces again.
    place(m) {
      // the same storey facing the same way keeps its faces until they're repainted; anything else starts again
      // (and the same balcony or none: a room with one keeps its own building in view, room-view.js roomCut)
      const same = m.bearing === msg.bearing && m.storey === msg.storey && !!m.cut === !!msg.cut;
      msg = { ...msg, storey: m.storey, storeys: m.storeys, bearing: m.bearing, frame: m.frame || null, cut: m.cut || null, sky: { ...(msg.sky || {}), ...(m.sky || {}) } };
      if (!same) { filled = 0; fullAt = 0; lastAt.fill(0); }
      next = 0;
      // the spots the kept faces were painted from are the last room's metres: drawn uncorrected until repainted
      faceAt.fill(null); cap = sentCap = { at: [0, 0], room: [1, 1] };
      if (worker) { worker.postMessage({ type: 'place', msg: { storey: msg.storey, storeys: msg.storeys, bearing: msg.bearing, frame: msg.frame, cut: msg.cut } }); return; }
      if (base) base = based();
    },
    // the weather's moved on
    setSky(sky) { msg.sky = { ...(msg.sky || {}), ...sky }; worker?.postMessage({ type: 'sky', sky }); },
    stop() {
      alive = false;
      clearTimeout(retryTimer);
      for (const b of fresh.values()) b.close(); fresh.clear(); want = null;
      for (const b of faces) b?.close?.();
      worker?.terminate();
      if (!worker) try { disposeWindshield(id); } catch { /* the renderer may never have loaded */ }
      el?.remove();
    },
  };
}
