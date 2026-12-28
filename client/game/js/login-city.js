// The city behind the login terminal: GLASS Lite over Coldwater at the server's hour and in its
// weather, shown as an 80s security camera on a CRT. Desktop only, and only with a GPU; anything
// that fails leaves the monitor on its static.
//
// One GL canvas, one GL scene ('loginCity'), disposed when the login closes, so the game's own
// views never share a context with it. The GL canvas isn't shown: each frame is copied off it into
// a 480 by 360 picture (320 by 240 of detail unless the signal is full at 9600) and post-processed there (post() below), and that picture is what the tube
// shows, scaled up with its pixels left square.
//
// The camera look, in the order post() applies it:
//   the tube's barrel bulge (a lookup table made once), colour bleeding sideways (red read a pixel
//   right, blue a pixel left), a cold near-monochrome grade with crushed blacks, grain, a dark hum
//   bar rolling slowly up the screen, and now and then one fault from FAULTS in makePost (a tear, a roll,
//   a wobble, interference, a flicker, a brownout, a frozen frame, snow) with a few quiet seconds between.
// A CCTV feed ran slow, so the city is drawn at about 15 frames a second, which also costs less.
// It cycles through a few cameras, cutting between them through a burst of noise and a roll.

import { gpuFacts } from './panels/gl/gpu-facts.js';

const ID = 'loginCity';
// The renderer draws these; the weather plugin has a few more, each folded onto its nearest.
const DRAWN = { thunderstorm: 'storm', sleet: 'rain', blizzard: 'snow' };
// The map window is centred here; each camera stands at an offset from it, in tiles.
const AT = { x: 905, y: 905 };
// The cameras, each a slow pan across its own view. None turns to face the city's edge, where the
// snapshot holds only bare ground.
const CAMS = [
  { name: 'BASIN N', x: 0, y: 0, z: 1.6, pitch: -0.12, yaw: 205, pan: 26 },
  { name: 'HARBOUR', x: -2, y: 3, z: 0.9, pitch: -0.08, yaw: 175, pan: 18 },
  { name: 'SKYLINE', x: 3, y: 2, z: 2.6, pitch: -0.2, yaw: 228, pan: 14 },
];
const CAM_HOLD = 22000;          // ms on each camera before the cut
const PAN_RATE = 0.05;           // radians of the sweep a second
// A 4:3 tube, its pixels shown. The buffers are 480 by 360, but the feed is 320 by 240 (a block of 1.5)
// except at 9600 baud with the signal locked, when it carries the full 480 by 360.
const PIC_W = 480, PIC_H = 360;
const PX = PIC_W / 320;           // buffer pixels per feed pixel, for sizes given in feed pixels
const FRAME_MS = 66;             // about 15 frames a second, as a CCTV feed ran
const BULGE = 0.2;               // how far the middle swells: 0 is flat glass

// Once each camera, the operator zooms: three clicks of the lens in, a few seconds on something down the
// street (the pan stops and the camera drifts after it, as if keeping a walker in frame), and three clicks
// back out. Each click is a quick motor move, then a hold. Times in ms from the zoom's start.
const ZOOM_AT = [3000, 10000];           // when, into the camera's hold (random in the range)
const ZOOM_CHANCE = 0.6;                 // not every camera: some just pan
const ZOOM_STEPS = [1, 1.5, 2.1, 2.8];   // magnification: wide, then the three stages (past ~3 the 320 by 240 picture goes to blocks)
const ZOOM_CLICK = 260, ZOOM_HOLD = 900, ZOOM_FOLLOW = 3200;
const zoomIn = ZOOM_STEPS.length - 1;
const ZOOM_LEN = 2 * zoomIn * (ZOOM_CLICK + ZOOM_HOLD) + ZOOM_FOLLOW;
const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
// The lens at `t` ms into the zoom: { fov, follow } with follow 0..1 through the time on the subject.
function zoomLens(t) {
  if (t < 0 || t >= ZOOM_LEN) return null;
  const leg = ZOOM_CLICK + ZOOM_HOLD, inEnd = zoomIn * leg;
  const step = (i, k) => ZOOM_STEPS[i] + (ZOOM_STEPS[i + 1] - ZOOM_STEPS[i]) * ease(k);
  if (t < inEnd) { const i = Math.floor(t / leg); return { fov: step(i, (t - i * leg) / ZOOM_CLICK), follow: 0 }; }
  if (t < inEnd + ZOOM_FOLLOW) return { fov: ZOOM_STEPS[zoomIn], follow: (t - inEnd) / ZOOM_FOLLOW };
  const u = t - inEnd - ZOOM_FOLLOW, i = Math.floor(u / leg);
  return { fov: step(zoomIn - 1 - i, 1 - (u - i * leg) / ZOOM_CLICK), follow: 1 };
}

// The desk's FINE TUNE knob (login-terminal.js). Every fault goes out on a frequency of its own, picked at
// random when it starts, and it stays on the air after the fault ends until the next one replaces it.
// Turn the knob to within TUNE_LOCK of it and the tube holds clean for QUIET_MS. Zooms are the camera,
// not a fault, and tuning doesn't touch them.
export const TUNE_RANGE = [40, 90];
const TUNE_LOCK = 0.5, TUNE_NEAR = 10, QUIET_MS = 60000;
// Within TUNE_PULL of what's on the air, letting go of the dial slides it the rest of the way (the set's AFC).
export const TUNE_PULL = 1.5;
let airFreq = null, quietUntil = 0, dropFault = false;
// `f` is where the knob is. Returns how near it is to what's on the air (0..1), and whether it's locked.
export function tuneLoginCity(f) {
  const now = performance.now();
  if (airFreq != null && Math.abs(f - airFreq) <= TUNE_LOCK) { quietUntil = now + QUIET_MS; airFreq = null; dropFault = true; }
  const quiet = now < quietUntil;
  // dir: which way the knob has to go to reach what's on the air, 1 up, -1 down, 0 nothing to find.
  const dir = quiet || airFreq == null ? 0 : Math.sign(airFreq - f);
  // air: the frequency to find, for the dial's blip; null when there's nothing to find.
  return { near: quiet || airFreq == null ? 0 : Math.max(0, 1 - Math.abs(f - airFreq) / TUNE_NEAR), quiet, dir, air: quiet ? null : airFreq };
}

let stop = null;
let paused = false;   // the desk's PWR switch: nothing is drawn while the tube is off
let crt = true;       // the desk's CRT switch: off, no bulge, bleed, hum or tears (the camera's grade stays)
let link = 3;         // the desk's baud knob, 0 (300) to 3 (9600): a slower line carries a worse picture
// The line comes up slow: the first picture is at 300 baud and it climbs a step every LINK_UP_MS
// to the knob, so the city shows as soon as it can be drawn instead of waiting to look its best.
const LINK_UP_MS = 1500;
let linkFrom = 0;     // when the feed first drew
const linkNow = (now) => Math.min(link, Math.floor((now - linkFrom) / LINK_UP_MS));
// Per baud step: block size in feed pixels, frame interval multiplier, extra grain, grey levels (0 = all),
// and the chance a frame drops whole lines to snow.
const LINK = [
  { block: 6, slow: 4, grain: 70, levels: 6, drop: 0.5 },
  { block: 3, slow: 2.2, grain: 36, levels: 12, drop: 0.2 },
  { block: 2, slow: 1.4, grain: 12, levels: 32, drop: 0.04 },
  { block: 1, slow: 1, grain: 0, levels: 0, drop: 0 },
];
// 9600 baud and the FINE knob locked (full signal): the whole buffer, a block of one buffer pixel.
const LINK_FULL = { ...LINK[3], block: 1 / PX };

// For a harness: how the feed is doing (`loginCityStats()`). `range` is the spread of the green channel over a
// coarse grid of the last picture, so near 0 is a blank one.
const stats = { painted: 0, range: 0 };
export function loginCityStats() { return { ...stats }; }

// Started the moment the terminal opens, before the weather has answered: the renderer, the world snapshot and
// the Lite chunks round the cameras all load while the welcome types.
// ⚠ NOT IN A WORKER. GLASS painted on an OffscreenCanvas in a worker went to flat grey after about a hundred
// paints (2026-12-02, cause not found), so the camera paints here on the page.
let loads = null;
export function preloadLoginCity() {
  if (!loads && !gpuFacts().webgl2) return false;   // the first to ask, before pageLoads queues a shader
  pageLoads();
  return true;
}

// Where this device last stood in the street view (dispatch.js freelook_open writes it). Most logins wake where the
// last one left off, so the Lite chunks round it load behind the login too, and the first street paint finds them.
// Null on a first visit, or with no storage: only the cameras' own spot loads.

function lastTile() {
  try {
    const t = JSON.parse(localStorage.getItem('architect_last_tile') || 'null');
    return t && Number.isFinite(t.x) && Number.isFinite(t.y) ? [t.x, t.y] : null;
  } catch { return null; }
}
// The text rungs never draw a person, so they never compile the figure (dispatch.js auth_success's rule, read here from
// the rung this device last logged in on, net.js rememberDisplayRung).
const drawsPeople = () => { try { return !/^(textgames|log)$/.test(localStorage.getItem('architect_display_rung_pref') || ''); } catch { return true; } };

// Ask for a list of the 3-D renderer's files all at once, rather than let the browser find them an import at a time, seven
// deep (server/modulegraph.js glassGraph writes the lists into the page: `now`, then `next`). A hint only: a page
// without the lists, or a browser that ignores them, loads the same files the slower way.
function askFor(part, priority) {
  let list = null;
  try { list = JSON.parse(document.getElementById('glass-graph')?.textContent || '{}')[part]; } catch { return; }
  for (const href of list || []) {
    const link = document.createElement('link');
    link.rel = 'modulepreload';
    link.href = href;
    if (priority) link.fetchPriority = priority;
    link.onload = link.onerror = () => link.remove();
    document.head.append(link);
  }
}

function pageLoads() {
  if (loads) return loads;
  askFor('now');
  const lite = import('./panels/gl/lite.js');
  const glass = Promise.all([import('./panels/windshield.js'), import('./panels/gl/install.js')]);
  // what standing in the world needs on top, while the player signs in
  glass.then(() => askFor('next', 'low')).catch(() => {});
  const home = lastTile();
  loads = Promise.all([
    import('./panels/windshield.js'),
    import('./panels/gl/install.js'),
    lite,
    fetch('/flightsim-world.json').then((r) => (r.ok ? r.json() : null)),
    lite.then((m) => m.liteReady([[AT.x, AT.y]])),
    // GLASS's shaders, compiled on the driver's threads in a throwaway context so the first paint finds them in
    // the browser's cache. Without it the first paint compiled them one by one: 25 s frozen on a cold cache.
    // ⚠ ONLY ONCE gl/install.js IS IN. The layers list their programs as they load, windshield.js brings 15 of the 61, and a
    // warm is once a page by its name: started on windshield.js alone it compiled those, and everybody who waited on
    // 'glass' afterwards was told it was ready.
    glass.then(() => import('./panels/gl/programs.js')).then((p) => {
      const w = p.warmScenes(['glass']);
      return new Promise((r) => { const poll = () => (w.ready() ? r() : setTimeout(poll, 100)); poll(); });
    }),
  ]);
  loads.catch(() => { loads = null; });
  // Then, once the camera has what it needs, what walking in the city needs: the room programs compiled (the same
  // warm, by the same key, that freelook-view.js waits on before its first paint on foot), the interiors code and its
  // mesh workers started, and the materials this browser's rooms used painted. Nothing here holds the camera.
  // ⚠ THE PEOPLE'S SHADER STARTS HERE, NOT 15 s AFTER THE LOGIN. Through Direct3D a cold compile of the figure
  // (gl/figure-hd.js warmFigure) is over a minute, and it only began FIGURE_WARM_MS after auth_success, so a room's
  // people turned up a minute or more after you were in it. Started once the room programs are queued, it compiles
  // on the driver's threads while the player types; warmFigure is shared, so auth_success's later call reuses it.
  loads.then(() => {
    const room = import('./panels/gl/programs.js').then((p) => p.warmScenes(['glass', 'room'])).catch(() => {});
    import('./panels/room-interiors.js').then((m) => m.prepaintMaterials()).catch(() => {});
    if (drawsPeople()) room.then(() => import('./panels/gl/figure-hd.js')).then((m) => m.warmFigure()).catch(() => {});
    // the street round where this device last stood, after the cameras' own, so it never holds the picture up
    if (home) lite.then((m) => m.liteReady([home], 60000)).catch(() => {});
  }).catch(() => {});
  return loads;
}

// `paint(cam)` returns the canvas it painted; `dispose()` lets it go.
async function pagePainter(host, sky) {
  const [ws, gl, , world] = await pageLoads();
  if (!world?.cells) return null;
  const { paintWindshield, RENDER_TUNE } = ws;
  gl.installGL();
  // The GL canvas: a CSS size equal to its backing size (the renderer reads one as the other), in the page but not seen.
  const el = document.createElement('canvas');
  el.id = ID;
  el.width = PIC_W; el.height = PIC_H;
  el.style.cssText = `position:absolute;left:0;top:0;width:${PIC_W}px;height:${PIC_H}px;opacity:0;pointer-events:none`;
  el.setAttribute('aria-hidden', 'true');
  host.prepend(el);
  const [hh, mm] = String(sky?.time || '22:00').split(':').map(Number);
  const R = 36, N = R * 2 + 1, bare = { kind: 'land', biome: 'badlands', flr: 0 };
  const view = {
    cls: 'prop', height: 0, speed: 0, external: true, noWxBadge: true, hideOwnShip: true, deckOverhead: true,
    phase: 'cruise', worldBlend: 1, hour: (hh || 0) + (mm || 0) / 60, weather: DRAWN[sky?.weather] || sky?.weather || 'clear',
    map: Array.from({ length: N }, (_, j) => Array.from({ length: N }, (_, i) => world.cells[(AT.x + i - R) + ',' + (AT.y + j - R)] || bare)),
    mapCenter: { x: AT.x, y: AT.y }, mapOffset: { x: 0, y: 0 }, acX: AT.x, acY: AT.y, wxField: null,
  };
  // A 320 by 240 security camera needs the least the renderer can draw: the phone tier (GLASS Lite, no shadows,
  // SSAO, MSAA or material pages), no volcano and no sea detail. Every key is put back when the login closes.
  const lowest = { ...ws.PHONE_TIER, volcanoGL: 0, glSeaDetail: 0 };
  const was = Object.fromEntries(Object.keys(lowest).map((k) => [k, RENDER_TUNE[k]]));
  Object.assign(RENDER_TUNE, lowest);
  return {
    paint: (cam) => { paintWindshield(ID, { ...view, heading: cam.yaw, freeCam: { ...cam, roll: 0, fov: 1 } }); return el; },
    dispose: () => {
      Object.assign(RENDER_TUNE, was);
      import('./panels/gl/world.js').then((w) => w.glDisposeScene(ID)).catch(() => {});
      el.remove();
    },
  };
}

export async function startLoginCity(host, sky) {
  if (stop || !preloadLoginCity()) return false;
  const painter = await pagePainter(host, sky).catch(() => null);
  if (!painter) return false;

  // The picture the tube shows, scaled to fill it.
  const outEl = document.createElement('canvas');
  outEl.className = 'lt-post';
  outEl.width = PIC_W; outEl.height = PIC_H;
  outEl.setAttribute('aria-hidden', 'true');
  host.prepend(outEl);
  const octx = outEl.getContext('2d');
  const work = document.createElement('canvas');
  work.width = PIC_W; work.height = PIC_H;
  const wctx = work.getContext('2d', { willReadFrequently: true });
  const img = octx.createImageData(PIC_W, PIC_H);
  const fit = () => {
    const k = Math.max(host.clientWidth / PIC_W, host.clientHeight / PIC_H) || 1;
    outEl.style.transform = `translate(-50%, -50%) scale(${k})`;
  };

  // The on-screen display: camera and place, REC, and the date and time ticking.
  const osd = document.createElement('div');
  osd.className = 'lt-osd';
  osd.setAttribute('aria-hidden', 'true');
  osd.innerHTML = '<span class="lt-osd-cam"></span><span class="lt-osd-rec"><b>●</b> REC</span><span class="lt-osd-time"></span>';
  host.append(osd);
  const camLabel = osd.querySelector('.lt-osd-cam'), timeLabel = osd.querySelector('.lt-osd-time');
  const [yy, mo, dd] = String(sky?.date || '2076-01-01').split('-');
  const [hh, mm] = String(sky?.time || '22:00').split(':').map(Number);
  const startSec = ((hh || 0) * 60 + (mm || 0)) * 60, wall0 = Date.now();
  const pad = (n) => String(n).padStart(2, '0');
  const tickClock = () => {
    const s = (startSec + Math.floor((Date.now() - wall0) / 1000)) % 86400;
    timeLabel.textContent = `${mo}-${dd}-${String(yy).slice(-2)}  ${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
  };
  tickClock();
  const clock = setInterval(tickClock, 1000);

  const post = makePost(host);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const t0 = performance.now();
  linkFrom = t0;
  let raf = 0, live = true, last = 0, cam = 0, camSince = t0, have = false;
  let firstPicture;
  const shown = new Promise((r) => { firstPicture = r; });
  const pickZoom = () => (Math.random() < ZOOM_CHANCE ? ZOOM_AT[0] + Math.random() * (ZOOM_AT[1] - ZOOM_AT[0]) : null);
  let zoomAt = pickZoom();
  camLabel.textContent = `CAM 0${cam + 1}  ${CAMS[cam].name}`;
  let ended = false;
  const quit = (why) => {
    if (ended) return;
    ended = true; stop = null;
    if (why) console.warn('[login-city] paint failed:', why);
    live = false; cancelAnimationFrame(raf); clearInterval(clock);
    painter.dispose(); outEl.remove(); osd.remove();
    firstPicture(false);
  };
  // Scaled to fit: the renderer sizes its canvas by the screen's pixel ratio and its own load (windshield.js resStep),
  // so it's seldom 320 by 240, and copied at its own size it showed a magnified corner over the rest of the last frame.
  const take = (src) => {
    if (!live) return;
    if (!src) { quit('no picture'); return; }
    stats.painted++;
    wctx.drawImage(src, 0, 0, src.width, src.height, 0, 0, PIC_W, PIC_H);
    if (stats.painted % 8 === 1) {   // the spread of the green channel over a coarse grid: near 0 is a blank picture
      const d = wctx.getImageData(0, 0, PIC_W, PIC_H).data;
      let lo = 255, hi = 0;
      for (let i = 1; i < d.length; i += 4 * 37) { if (d[i] < lo) lo = d[i]; if (d[i] > hi) hi = d[i]; }
      stats.range = hi - lo;
    }
    if (!have) { have = true; firstPicture(true); }
  };
  const frame = (now) => {
    if (!live) return;
    raf = requestAnimationFrame(frame);
    if (paused || now - last < FRAME_MS * LINK[linkNow(now)].slow) return;
    last = now;
    fit();
    if (!still && now - camSince > CAM_HOLD) {
      cam = (cam + 1) % CAMS.length;
      camSince = now;
      zoomAt = pickZoom();
      camLabel.textContent = `CAM 0${cam + 1}  ${CAMS[cam].name}`;
      post.cut();
    }
    const C = CAMS[cam];
    const lens = still || zoomAt == null ? null : zoomLens(now - camSince - zoomAt);
    // The pan stops while the lens is in (held where the zoom began), and drifts after the subject once it's on it.
    const panAt = lens ? camSince + zoomAt : now;
    let yaw = C.yaw + (still ? 0 : Math.sin((panAt - t0) / 1000 * PAN_RATE + cam * 2) * C.pan);
    let pitch = C.pitch;
    if (lens) { yaw += 2.2 * lens.follow * (cam % 2 ? -1 : 1); pitch -= 0.03 * Math.sin(Math.PI * lens.follow); }
    try {
      // Copied in the same task as the paint, before the browser can clear the GL buffer.
      take(painter.paint({ x: C.x, y: C.y, z: C.z, yaw, pitch }));
      if (have && live) {
        post.run(wctx.getImageData(0, 0, PIC_W, PIC_H).data, img.data, now, still, lens ? lens.fov : 1);
        octx.putImageData(img, 0, 0);
      }
    } catch (e) { quit(e?.message); }
  };
  stop = () => quit();
  frame(performance.now() + FRAME_MS);
  return await shown;
}

// The camera and the tube, as one pass over the picture. The bulge is a table made once: for each
// pixel of the tube, which pixel of the picture it shows (or -1, the black past the glass's edge).
function makePost(host) {
  const W = PIC_W, H = PIC_H, n = W * H;
  const lutBulge = new Int32Array(n), lutFlat = new Int32Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (x / (W - 1)) * 2 - 1, ny = (y / (H - 1)) * 2 - 1;
    // Read from nearer the middle, more so near the middle than the rim: the middle swells, and
    // the corners reach past the picture into black.
    const f = 1 - BULGE + BULGE * (nx * nx + ny * ny * 0.75);
    const sx = Math.round(((nx * f + 1) / 2) * (W - 1)), sy = Math.round(((ny * f + 1) / 2) * (H - 1));
    lutBulge[y * W + x] = sx < 0 || sx >= W || sy < 0 || sy >= H ? -1 : sy * W + sx;
    lutFlat[y * W + x] = y * W + x;
  }
  // The tint: mostly white with a breath of the theme's second colour, as a cheap B&W tube read.
  const probe = document.createElement('span');
  probe.style.color = 'var(--cyan, #7fd8ff)';
  host.append(probe);
  const m = /(\d+)\D+(\d+)\D+(\d+)/.exec(getComputedStyle(probe).color) || [0, 127, 216, 255];
  probe.remove();
  const tint = [1, 2, 3].map((i) => (0.7 + 0.3 * (+m[i] / 255)));
  let seed = 1234567;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  let cutLeft = 0, tearY = -1, tearLen = 0, tearShift = 0;
  // The tube's faults come one at a time with quiet between them: a fault from FAULTS, then a gap of
  // FAULT_GAP seconds (random in the range) before the next, never the same one twice running.
  // Each gets an envelope `e` (0..1..0 over its length) and does its own thing to the rows.
  const FAULT_GAP = [10, 24];
  const FAULTS = {
    tear:    { len: [0.6, 1.6] },   // a few lines torn sideways, several times over
    roll:    { len: [0.5, 0.9] },   // the vertical hold lets go: the picture rolls once round, stacked
    wobble:  { len: [0.8, 1.8] },   // the horizontal hold wavers: the lines ripple side to side
    band:    { len: [1.2, 2.4] },   // a bright bar of interference crawls down the picture
    flicker: { len: [0.3, 0.8] },   // the brightness stutters
    squash:  { len: [0.6, 1.2] },   // a brownout: the picture shrinks top and bottom and comes back
    freeze:  { len: [0.4, 1.1] },   // the feed sticks on a frame
    snow:    { len: [0.15, 0.4] },  // the signal drops out to snow
  };
  const KINDS = Object.keys(FAULTS);
  const span = ([a, b]) => a + rnd() * (b - a);
  let fault = null, nextFault = -1;
  return {
    cut() { cutLeft = 9; },
    // `zoom` is the lens: the middle 1/zoom of the picture, scaled up to fill the tube. Done here and not with the
    // camera's fov, which drew the city stacked on a diagonal.
    run(src, dst, now, still, zoom = 1) {
      const lut = crt ? lutBulge : lutFlat;
      const t = now / 1000;
      // The hum bar: a soft dark band rolling up the tube, once every eight seconds or so.
      const humY = crt && !still ? (1.2 - ((t / 8) % 1.4)) * H : -1e9, humW = H * 0.09;
      // The next fault, or the end of this one.
      if (dropFault) { dropFault = false; fault = null; nextFault = -1; tearY = -1; }
      if (!crt || still) { fault = null; nextFault = -1; }
      else if (nextFault < 0) nextFault = t + span(FAULT_GAP);
      else if (now < quietUntil && nextFault < quietUntil / 1000) nextFault = quietUntil / 1000 + span(FAULT_GAP);   // tuned: quiet, then a gap
      else if (!fault && t >= nextFault) {
        let kind; do kind = KINDS[rnd() * KINDS.length | 0]; while (kind === this.lastFault && KINDS.length > 1);
        this.lastFault = kind;
        fault = { kind, t0: t, len: span(FAULTS[kind].len) };
        // The frequency holds until it's tuned in: a new fault never moves it out from under the dial.
        if (airFreq == null) airFreq = Math.round((TUNE_RANGE[0] + rnd() * (TUNE_RANGE[1] - TUNE_RANGE[0])) * 10) / 10;
      }
      if (fault && t - fault.t0 >= fault.len) { fault = null; nextFault = t + span(FAULT_GAP); }
      const fk = fault ? (t - fault.t0) / fault.len : 0, fe = fault ? Math.sin(Math.PI * fk) : 0, kind = fault?.kind;
      if (kind === 'freeze') return;   // dst still holds the last frame
      if (kind === 'tear' && tearY < 0 && rnd() < 0.35) { tearY = rnd() * H | 0; tearLen = Math.round((2 + (rnd() * 9 | 0)) * PX); tearShift = (rnd() < 0.5 ? -1 : 1) * Math.round((3 + (rnd() * 8 | 0)) * PX); }
      const cut = cutLeft > 0 ? cutLeft / 9 : 0;
      let roll = cut ? Math.round(cut * H * 0.6) : 0;
      if (kind === 'roll') roll = Math.round(fk * H) % H;
      if (cutLeft > 0) cutLeft--;
      const ln = linkNow(now), q = ln === 3 && now < quietUntil ? LINK_FULL : LINK[ln], B = q.block * PX, lv = q.levels ? 255 / (q.levels - 1) : 0;
      const grain = 26 + q.grain + cut * 200 + (kind === 'snow' ? 260 : 0);
      const bright = kind === 'flicker' ? 0.55 + rnd() * 0.8 : 1;
      const squash = kind === 'squash' ? 1 - 0.18 * fe : 1;
      const bandY = kind === 'band' ? (fk * 1.4 - 0.2) * H : -1e9, bandW = H * 0.05;
      // A slow line loses whole rows now and then: a band of snow where the picture didn't arrive.
      const dropY = q.drop && rnd() < q.drop ? rnd() * H | 0 : -1, dropLen = 2 + (rnd() * H * 0.08 | 0);
      for (let y = 0; y < H; y++) {
        const torn = tearY >= 0 && y >= tearY && y < tearY + tearLen;
        let shift = torn ? tearShift : 0;
        if (kind === 'wobble') shift += Math.round(fe * 4 * PX * Math.sin(y * 0.09 / PX + t * 14));
        const dy = y - humY, hum = 1 - 0.22 * Math.exp(-(dy * dy) / (humW * humW));
        const db = y - bandY, band = Math.exp(-(db * db) / (bandW * bandW));
        let ry = (y + roll) % H;
        if (squash !== 1) {
          ry = Math.round(H / 2 + (ry - H / 2) / squash);
          if (ry < 0 || ry >= H) { for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; dst[o] = dst[o + 1] = dst[o + 2] = 0; dst[o + 3] = 255; } continue; }
        }
        const zy = zoom === 1 ? ry : Math.round(H / 2 + (ry - H / 2) / zoom);
        const by = Math.floor(Math.floor(zy / B) * B);
        if (dropY >= 0 && y >= dropY && y < dropY + dropLen) {
          for (let x = 0; x < W; x++) { const o = (y * W + x) * 4, v = rnd() * 200 | 0; dst[o] = dst[o + 1] = dst[o + 2] = v; dst[o + 3] = 255; }
          continue;
        }
        const lift = band * 70, rowGrain = grain + band * 160, gain = hum * bright;
        for (let x = 0; x < W; x++) {
          const o = (y * W + x) * 4;
          const zx = zoom === 1 ? x : Math.round(W / 2 + (x - W / 2) / zoom);
          let si = lut[by * W + Math.floor(Math.floor(zx / B) * B)];
          if (si < 0) { dst[o] = dst[o + 1] = dst[o + 2] = 0; dst[o + 3] = 255; continue; }
          if (shift) si = Math.min(n - 2, Math.max(1, si + shift));
          const s4 = si * 4;
          // Bleed: red from a pixel to the right, blue from a pixel to the left (of the buffer: finer when full).
          const r = crt ? src[s4 + 4] : src[s4], g = src[s4 + 1], b = crt ? src[s4 - 2] : src[s4 + 2];
          const luma = 0.3 * r + 0.59 * g + 0.11 * b;
          const noise = (rnd() - 0.5) * rowGrain + lift;
          // Near-monochrome, crushed, tinted, grained, dimmed by the hum bar.
          let L = Math.max(0, luma - 14) * 1.12;
          if (lv) L = Math.round(L / lv) * lv;
          dst[o] = Math.min(255, (L * 0.8 + r * 0.2) * tint[0] * gain + noise);
          dst[o + 1] = Math.min(255, (L * 0.8 + g * 0.2) * tint[1] * gain + noise);
          dst[o + 2] = Math.min(255, (L * 0.8 + b * 0.2) * tint[2] * gain + noise);
          dst[o + 3] = 255;
        }
      }
      if (tearY >= 0 && rnd() < 0.3) tearY = -1;
    },
  };
}

export function stopLoginCity() {
  if (stop) stop();
}
export function pauseLoginCity(p) { paused = !!p; }
export function baudLoginCity(k) { link = Math.max(0, Math.min(3, k | 0)); }
