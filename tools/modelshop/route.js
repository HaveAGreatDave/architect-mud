// __benchRoute(): ONE NUMBER PER ROUTE, COMPARABLE ACROSS MACHINES (docs/proposals/gl-core.md, phase 0).
//
//   await __benchRoute('halcyon-cab')          // one route: CPU and GPU per frame, GPU per pass
//   await __benchRoutes()                      // every route, best of three; the baseline's shape
//   copy(JSON.stringify(await __benchRoutes(), null, 2))   // then paste into
//                                              // scripts/perf/baselines/<device>.json
//
// `__glWhere` (districtcost.js) times a turning camera parked on one tile. A player drives, and a
// moving camera pays for what a turning one never does: the map window moving under it, new tiles
// built and kept ones re-sent (reference: perf:move). So this drives the routes in routes.js along
// the real roads at a fixed speed, through the same paint the game calls, on the same one canvas
// districtcost.js keeps for the session, with the adaptive dials pinned off as it pins them.
//
// Each route runs three times: once untimed to warm it, once with a GPU timer round every paint
// (CPU and GPU per frame), and once with gl/core/timer.js's per-pass timers, which can't share a
// frame with the whole-frame timer because timer queries don't nest.
//
// ⚠ THE CLOCK RUNS, AS IN districtcost.js. The profiler keeps time with performance.now(), and a
// frozen clock reads every phase as zero. The hour is fixed on the view, so the sky holds still.
//
// ⚠ THE NUMBERS ARE THE MACHINE'S. The result names the GPU (WEBGL_debug_renderer_info) so a
// baseline says what it was measured on; compare a run only with a baseline from the same device.
import { paintWindshield, RENDER_TUNE, setWindshieldProfiler, perfSnapshot } from '/client/game/js/panels/windshield.js';
import { glLastFrame } from '/client/game/js/panels/gl/install.js';
import { glPassTimer, glPassTimes } from '/client/game/js/panels/gl/context.js';
import { liteReady } from '/client/game/js/panels/gl/lite.js';
import { glBakeBudget } from '/client/game/js/panels/gl/world.js';
import { world, SEATS, rig, gpuClock, pinned } from './districtcost.js';
import { ROUTES, routeTiles, routeFrames, routePeople } from './routes.js';
import { FPS_EYE, FOOT_NEAR, FOOT_TUNE } from '/client/game/js/panels/foot-tune.js';
import { interiorRoomsOf } from '/client/game/js/panels/room-interiors.js';

const ID = '__where';   // districtcost.js's canvas: one WebGL2 context for the whole session

const pct = (sorted, p) => (sorted.length ? +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))].toFixed(2) : null);
const spreadOf = (list) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length ? { p50: pct(s, 0.5), p95: pct(s, 0.95), p99: pct(s, 0.99), max: +s[s.length - 1].toFixed(2) } : null;
};

// What the numbers were measured on.
export function device() {
  const c = (glLastFrame() || {}).canvas;
  const gl = c && c.getContext('webgl2');
  const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return {
    renderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : (gl ? gl.getParameter(gl.RENDERER) : null),
    vendor: dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : null,
    timerQuery: !!(gl && gl.getExtension('EXT_disjoint_timer_query_webgl2')),
    dpr: window.devicePixelRatio || 1,
    cores: navigator.hardwareConcurrency || null,
    ua: navigator.userAgent,
  };
}

// The dials that change what a frame costs, so a baseline says which renderer it measured.
function tuneOf() {
  const out = {};
  for (const [k, v] of Object.entries(RENDER_TUNE)) if (/^(gl|glass|lite|pace|dpr|lod|ssao|shadow)/i.test(k) && typeof v !== 'object') out[k] = v;
  return out;
}

// The views for a route, built before anything is timed: the map windows are the harness's work,
// not the renderer's. A window is rebuilt when the camera crosses into a new tile, as the game's is.
function viewsFor(name, w, opts) {
  const route = ROUTES[name];
  const S = SEATS[route.seat] || SEATS.cab;
  const R = opts.r || S.r, N = R * 2 + 1;
  const bare = { kind: 'land', biome: 'badlands', flr: 0 };
  const windows = new Map();
  const windowAt = (cx, cy) => {
    const k = cx + ',' + cy;
    if (!windows.has(k)) {
      windows.set(k, Array.from({ length: N }, (_, j) => Array.from({ length: N }, (_, i) => w.cells[(cx + i - R) + ',' + (cy + j - R)] || bare)));
    }
    return windows.get(k);
  };
  const path = routeTiles(route, w.cells);
  const frames = routeFrames(route, path);
  const base = { ...S, phase: 'cruise', worldBlend: 1, hour: route.hour, weather: route.weather || 'clear', wxField: null, resFloor: 1 };
  // On foot the view is the street view's (freelook-view.js paint): a free camera at standing height off the
  // window's centre, FOOT_TUNE's rings, the near plane brought in, and the crowd.
  // A recorded route (routes.js `fixture`): everything but the camera is what the game handed the street
  // view, with its own map window held where it was, as the game holds it until the camera drifts
  // RECENTER_R off it. The camera walks the route's tiles at standing height.
  const fx = opts.fixture;
  if (route.seat === 'foot' && fx) {
    const foot = { ...base, external: true, hideOwnShip: true, deckOverhead: true, heading: 0, height: 0, speed: 0, airport: 'default',
      tune: FOOT_TUNE, nearMax: FOOT_NEAR, hour: fx.hour, moon: fx.moon, weather: fx.weather, wxField: fx.field, wxGround: fx.ground,
      event: fx.event, skyline: fx.skyline, roads: fx.roads, regions: fx.regions, actors: fx.actors,
      interiorRooms: fx.interiors && fx.interiors.length ? fx.interiors : null, interiorInside: false,
      map: fx.map, mapCenter: { x: fx.gx, y: fx.gy }, mapOffset: { x: 0, y: 0 }, acX: fx.gx, acY: fx.gy };
    windows.set(fx.gx + ',' + fx.gy, fx.map);
    return {
      route, tiles: windows,
      views: frames.map((f) => ({ ...foot, freeCam: { x: f.x - fx.gx, y: f.y - fx.gy, z: FPS_EYE, yaw: f.heading, pitch: 0, roll: 0, fov: 1 } })),
    };
  }
  if (route.seat === 'foot') {
    const actors = routePeople(route, path, w.cells);
    const foot = { ...base, external: true, hideOwnShip: true, deckOverhead: true, heading: 0, height: 0, speed: 0, airport: 'default', tune: FOOT_TUNE, nearMax: FOOT_NEAR, actors };
    return {
      route, tiles: windows,
      views: frames.map((f) => {
        const cx = Math.round(f.x), cy = Math.round(f.y);
        return { ...foot, map: windowAt(cx, cy), mapCenter: { x: cx, y: cy }, mapOffset: { x: 0, y: 0 }, acX: cx, acY: cy,
          freeCam: { x: f.x - cx, y: f.y - cy, z: FPS_EYE, yaw: f.heading, pitch: 0, roll: 0, fov: 1 } };
      }),
    };
  }
  return {
    route, tiles: windows,
    views: frames.map((f) => {
      const cx = Math.round(f.x), cy = Math.round(f.y);
      return { ...base, map: windowAt(cx, cy), mapCenter: { x: cx, y: cy }, mapOffset: { x: f.x - cx, y: f.y - cy }, heading: f.heading };
    }),
  };
}

// A recording off the game (fixtures/<name>.json), fetched once a page.
//
// ⚠ ITS ROOMS ARE MADE AGAIN HERE. A room the street view draws carries its layout as an object with methods
// (room-interiors.js interiorRoomsOf), and JSON keeps only the data, so the recording's rooms can't be drawn as
// they are. Each building's rooms come from content/ through the Room Lab's /api/building-rooms, the data the
// server sends, and are placed with the door offset the game put them at: the recorded matrix's translation
// less the unshifted one (freelook-view.js doorShift). A lift car comes once for each landing, as the server sends it.
//
// ⚠ AND THEIR MESHES ARE WARMED BY THE ROUTE, NOT ALL AT ONCE. A room's mesh is built on the worker and kept in a
// cache of 32 (room-interiors.js BUILT_KEEP), the game's too, and the street view draws whole only the rooms near
// the eye (glass/interiors-near.js), the rest as lit boxes. So asking for all 73 only churned the cache. Instead the
// route is painted once untimed, every room the frames asked for whole is waited for (warmRooms), and the timed run
// counts any it still had to draw as a box (`rooms.boxes`), since no worker answer can arrive inside that one loop.
const fixtures = new Map();
const roomAsk = { asked: new Set(), boxed: new Set() };
// Each room's meshReady, noted: which rooms a frame wanted whole, and which it had to draw as a box.
function noteAsks(r) {
  const was = r.meshReady;
  r.meshReady = function () { const ok = was.call(this); roomAsk.asked.add(this.key); if (!ok) roomAsk.boxed.add(this.key); return ok; };
  return r;
}
// Paint the route untimed, then wait until every room it asked for has its mesh, twice over (a second pass can ask
// for rooms the first evicted). Returns how many rooms the route asked for.
async function warmRooms(paintAll, rooms) {
  const byKey = new Map(rooms.map((r) => [r.key, r]));
  for (let pass = 0; pass < 2; pass++) {
    roomAsk.asked.clear(); roomAsk.boxed.clear();
    paintAll();
    const t0 = performance.now();
    while (performance.now() - t0 < 60000 && [...roomAsk.asked].some((k) => !byKey.get(k)?.meshReady())) await new Promise((res) => setTimeout(res, 100));
  }
  return roomAsk.asked.size;
}
function loadFixture(name) {
  if (!fixtures.has(name)) fixtures.set(name, fetch('/fixtures/' + name + '.json').then((r) => (r.ok ? r.json() : null)).then(roomsAgain));
  return fixtures.get(name);
}
async function roomsAgain(fx) {
  if (!fx?.interiors?.length) return fx;
  const byTile = new Map();
  for (const r of fx.interiors) if (!byTile.has(r.gx + ',' + r.gy)) byTile.set(r.gx + ',' + r.gy, []);
  for (const r of fx.interiors) byTile.get(r.gx + ',' + r.gy).push(r);
  const rooms = [], src = new Map();   // `src`: what each room was made from, as freelook-view.js keepInteriors keeps it
  for (const recorded of byTile.values()) {
    const data = await (await fetch('/api/building-rooms?zone=' + encodeURIComponent(recorded[0].zone))).json().catch(() => null);
    if (!data?.rooms?.length) continue;
    const plain = interiorRoomsOf(data);
    const pair = recorded.map((r) => [r, plain.find((p) => p.key === r.key)]).find(([, p]) => p);
    const shift = pair ? [pair[0].M[12] - pair[1].M[12], pair[0].M[13] - pair[1].M[13]] : null;
    rooms.push(...(shift && (shift[0] || shift[1]) ? interiorRoomsOf(data, { shift }) : plain));
    for (const r of data.rooms) src.set(r.key || r.zone, { tile: data.tile, place: !!data.place, vessel: false, shift, room: r, on: true, level: 1, drawn: false });
  }
  return { ...fx, recordedRooms: fx.interiors.length, interiors: rooms.map(noteAsks), interiorSrc: src };
}

export async function benchRoute(name, opts = {}) {
  if (!ROUTES[name]) { console.warn('__benchRoute: no route ' + name + '; one of ' + Object.keys(ROUTES).join(', ')); return null; }
  // A recorded route's canvas is the game's, unless the caller asks for another.
  const fixture = ROUTES[name].fixture ? await loadFixture(ROUTES[name].fixture) : null;
  const { W = fixture?.cssW || 640, H = fixture?.cssH || 360, quiet = false } = opts;
  const w = await world();
  const { route, views, tiles } = viewsFor(name, w, { ...opts, fixture });
  // GLASS Lite's chunks load by fetch, and the run below is one synchronous loop that no fetch can finish
  // inside: without this a fresh page's Lite run drew every building from its arm.
  const liteOk = await liteReady([...new Set(views.map((v) => v.mapCenter.x + ',' + v.mapCenter.y))].map((k) => k.split(',').map(Number)));
  if (opts.worker) return benchWorker(name, route, views, tiles, fixture, { W, H, quiet, liteOk, opts });
  const { uninstall } = rig(W, H);
  const asked = fixture?.interiors?.length ? await warmRooms(() => pinned(() => { for (const v of views) paintWindshield(ID, v); }), fixture.interiors) : 0;
  roomAsk.boxed.clear();
  // `live: true` gives the browser a task between timed frames, so what the GPU answers late can arrive: the occlusion
  // readback (gl/occ-readback.js, foot-occlusion.md) never does inside one task, since WebGL changes a fence's status
  // only between tasks. The warm pass stays pinned; the timed one runs on the real clock, and takes no GPU timings.
  if (opts.live) {
    // `cold: true` skips the warm pass, so a fresh page's first paints (the mesh captures, the surface bakes, the atlas
    // pack) are timed as they land. `bake: ms` gives the world pass glBakeBudget for the run, as the warmed street sets it.
    if (!opts.cold) pinned(() => { setWindshieldProfiler(false); for (const v of views) paintWindshield(ID, v); });
    if (opts.bake) glBakeBudget(opts.bake);
    const cpu = [];
    setWindshieldProfiler(true, { arms: !!opts.arms });
    for (const v of views) {
      // `raf: true` yields to the next animation frame, as the game paints, so the GPU process has the vsync
      // interval to catch up; the default task yield lets the CPU run ahead of it. rAF stops in a hidden tab.
      await new Promise((r) => (opts.raf ? requestAnimationFrame(() => r()) : setTimeout(r, 0)));
      // `rows: []`: each frame's phases (and, with window.__glPT set, the GL view's methods as `gl.<name>`) pushed onto
      // it, so a slow frame can be told from a fast one
      const tally = () => { const t = { ...perfSnapshot().t }, g = globalThis.__glPT; if (g) for (const k in g) t['gl.' + k] = typeof g[k] === 'number' ? g[k] : g[k]?.ms ?? 0; return t; };
      const t0 = performance.now(), p0 = opts.rows ? tally() : null;
      paintWindshield(ID, v);
      cpu.push(performance.now() - t0);
      if (p0) { const t = tally(), d = { ms: +cpu[cpu.length - 1].toFixed(2), x: v.mapCenter.x, y: v.mapCenter.y }; for (const k in t) { const x = t[k] - (p0[k] || 0); if (x > 0.05) d[k] = +x.toFixed(2); } opts.rows.push(d); }
    }
    const snap = perfSnapshot();
    setWindshieldProfiler(false);
    if (opts.bake) glBakeBudget(0);
    return finish({ clock: null, cpu, snap, passT: null });
  }
  return finish(pinned(() => {
    setWindshieldProfiler(false);
    for (const v of views) paintWindshield(ID, v);                       // warm
    const clock = opts.gpu === false ? null : gpuClock();
    const cpu = [];
    setWindshieldProfiler(true, { arms: !!opts.arms });
    for (const v of views) {
      const t0 = performance.now();
      if (clock) clock.time(() => paintWindshield(ID, v)); else paintWindshield(ID, v);
      cpu.push(performance.now() - t0);
    }
    const snap = perfSnapshot();
    setWindshieldProfiler(false);
    let passT = null;
    if (opts.passes !== false) {
      glPassTimer(true);
      try { for (const v of views) paintWindshield(ID, v); } finally { passT = glPassTimer(false); }
    }
    return { clock, cpu, snap, passT };
  }));

  async function finish(run) {
  const gpu = run.clock ? await run.clock.read() : null;
  const passMs = run.passT ? await glPassTimes(run.passT) : null;
  const n = views.length;
  const per = (k) => +((run.snap.t[k] || 0) / n).toFixed(3);
  const out = {
    route: name, seat: route.seat, live: !!opts.live, raf: !!(opts.live && opts.raf), people: route.people || 0, hour: route.hour, weather: route.weather || 'clear', frames: n, windows: tiles.size, W, H,
    // CPU ms for the whole paint, GL submission included; percentiles over the drive.
    cpu: spreadOf(run.cpu),
    // GPU ms for everything the paint issued on the world's context; null with no timer extension
    // or after a disjoint reading.
    gpu: gpu ? { p50: pct(gpu, 0.5), p95: pct(gpu, 0.95), p99: pct(gpu, 0.99) } : null,
    // GPU ms a frame by pass (gl/core/timer.js), worst first.
    passes: passMs ? Object.fromEntries(Object.entries(passMs).map(([k, v]) => [k, +(v / n).toFixed(3)]).sort((a, b) => b[1] - a[1])) : null,
    // The windshield's own phases, ms a frame. They nest: never sum them.
    phases: { build: per('world:build'), arms: per('world:arms'), sweep: per('world:sweep'), occlude: per('world:occlude'), gl: per('world:gl'), ground: per('ground') },
    // Every phase the profiler saw, ms a frame, worst first; nested like the six above. Not in a baseline.
    // With { arms: true }: ms a frame by item kind in the world loop (mark:x, model, tile:...) and by arm model key.
    items: opts.arms ? Object.fromEntries(Object.entries(run.snap.arm).map(([k, a]) => [k, +((a.ms || 0) / n).toFixed(3)]).sort((x, y) => y[1] - x[1]).slice(0, 40)) : undefined,
    // The profiler's counts a frame (faces, arms, culled by the occluder pass…). Not in a baseline.
    counts: Object.fromEntries(Object.entries(run.snap.n || {}).map(([k, c]) => [k, +(c / n).toFixed(1)])),
    allPhases: Object.fromEntries(Object.keys(run.snap.t).map((k) => [k, per(k)]).sort((a, b) => b[1] - a[1])),
    lite: RENDER_TUNE.glassLite > 0 ? (liteOk ? 'ready' : 'timed out') : 'off',
    // a recorded route: the rooms the game had, how many were made again here, how many the frames asked to draw whole, and how many of those the timed run still drew as boxes
    rooms: fixture ? { recorded: fixture.recordedRooms || 0, drawn: (fixture.interiors || []).length, asked: asked, boxes: roomAsk.boxed.size } : undefined,
    heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
  };
  // `shot: true`: one frame from the middle of the route, painted again and read back in the same task, as a data URL
  if (opts.shot) {
    pinned(() => paintWindshield(ID, views[views.length >> 1]));
    const c = document.getElementById('__where') || (glLastFrame() || {}).canvas;
    if (c) { const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; o.getContext('2d').drawImage(c, 0, 0); out.shot = o.toDataURL('image/jpeg', 0.85); }
  }
  uninstall();
  if (!quiet) {
    console.table([{ route: name, frames: n, cpu50: out.cpu?.p50, cpu95: out.cpu?.p95, cpu99: out.cpu?.p99, gpu50: out.gpu?.p50, gpu95: out.gpu?.p95, build: out.phases.build, arms: out.phases.arms }]);
    if (out.passes) console.table([out.passes]);
  }
  return out;
  }
}

// `worker: true`: THE SAME DRIVE PAINTED BY THE STREET'S WORKER (glass/foot-host.js, docs/proposals/glass-worker.md), on
// the real clock, one view an animation frame as the game hands them over. The worker paints the newest view on its own
// thread, so a slow paint drops views rather than holding the page. Read back: `page`, the page's cost a frame (the
// hand-off), `gaps`, the page's frame-to-frame time, and `worker`, how many frames it painted in the timed drive and its
// ms each. No GPU timings, passes or shot: the worker's GL context isn't the page's. `warmMs` (default 8000) is how long
// the drive loops before timing, while the worker builds the city.
async function benchWorker(name, route, views, tiles, fixture, { W, H, quiet, liteOk, opts }) {
  const lazy = await import('/client/game/js/panels/windshield-lazy.js');
  await lazy.loadWindshield();
  const host = await import('/client/game/js/panels/glass/foot-host.js');
  const { uninstall } = rig(W, H);
  // the host hands a clone of the canvas over and puts another in its place; districtcost.js keeps this one, so it goes
  // back under the id after, or the next page run would paint on a canvas that isn't in the page
  const own = document.getElementById(ID);
  const was = RENDER_TUNE.footWorker, wasNow = RENDER_TUNE.footPaintNow;
  RENDER_TUNE.footWorker = 1;
  // `paintNow: false`: the worker paints at its next animation frame instead of as a camera arrives (foot-worker.js paintSoon)
  RENDER_TUNE.footPaintNow = opts.paintNow === false ? 0 : 1;
  const st = { id: ID, foot: true, interiorSrc: fixture?.interiorSrc || null, interiorSrcVer: 1 };
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  try {
    const warmUntil = performance.now() + (opts.warmMs ?? 8000);
    for (let i = 0; performance.now() < warmUntil || i < views.length; i++) { await frame(); host.paintFoot(st, views[i % views.length]); }
    host.footWorkerStats(ID);
    const page = [], gaps = [];
    let last = performance.now(), took = 0;
    const t0 = performance.now();
    for (const v of views) {
      await frame();
      const a = performance.now();
      gaps.push(a - last); last = a;
      if (host.paintFoot(st, v)) took++;
      page.push(performance.now() - a);
    }
    const secs = (performance.now() - t0) / 1000;
    const wk = host.footWorkerStats(ID);
    const out = { route: name, seat: route.seat, worker: true, frames: views.length, windows: tiles.size, W, H, secs: +secs.toFixed(2),
      tookByWorker: took, page: spreadOf(page), gaps: spreadOf(gaps),
      painted: { n: wk?.n ?? 0, ms: wk?.ms ?? null, p50: wk?.p50 ?? null, max: wk?.max ?? null, lat: wk?.lat ?? null, perSec: wk ? +(wk.n / secs).toFixed(1) : 0, failed: wk?.failed ?? null, dropped: wk?.dropped ?? [] },
      lite: RENDER_TUNE.glassLite > 0 ? (liteOk ? 'ready' : 'timed out') : 'off',
      rooms: fixture ? { recorded: fixture.recordedRooms || 0, made: fixture.interiorSrc?.size || 0 } : undefined };
    if (!quiet) console.table([{ route: name, frames: out.frames, painted: out.painted.n, workerMs: out.painted.ms, page50: out.page?.p50, gap50: out.gaps?.p50, gap99: out.gaps?.p99 }]);
    return out;
  } finally {
    host.disposeFoot(ID);
    const now = document.getElementById(ID);
    if (own && now && now !== own) now.replaceWith(own);
    RENDER_TUNE.footWorker = was;
    RENDER_TUNE.footPaintNow = wasNow;
    uninstall();
  }
}

// Every route, `reps` times over the whole list, keeping each route's run with the lowest CPU median.
// A pre-pass over the list first pays the process-wide cold costs (compiling, the atlas, the memos),
// which would otherwise land on whichever route went first (districtcost.js `wheres` says why).
export async function benchRoutes(opts = {}) {
  const { reps = 3, ...rest } = opts;
  const names = opts.routes || Object.keys(ROUTES);
  for (const k of names) await benchRoute(k, { ...rest, passes: false, gpu: false, quiet: true });
  const best = {};
  for (let i = 0; i < reps; i++) {
    for (const k of names) {
      const r = await benchRoute(k, { ...rest, quiet: true });
      if (r && (!best[k] || (r.cpu?.p50 ?? Infinity) < (best[k].cpu?.p50 ?? Infinity))) best[k] = r;
    }
  }
  const out = { at: new Date().toISOString(), device: device(), tune: tuneOf(), reps, routes: best };
  console.table(Object.values(best).map((r) => ({ route: r.route, cpu50: r.cpu?.p50, cpu95: r.cpu?.p95, cpu99: r.cpu?.p99, gpu50: r.gpu?.p50, gpu95: r.gpu?.p95, build: r.phases.build })));
  return out;
}

if (typeof window !== 'undefined') { window.__benchRoute = benchRoute; window.__benchRoutes = benchRoutes; window.__benchDevice = device; }
