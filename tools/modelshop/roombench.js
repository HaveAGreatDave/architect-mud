// __benchRoom(): ONE ROOM, TWO RENDERERS (docs/proposals/sixty-fps.md, "Indoors").
//
// The same room timed as the Room Stage draws it and as one world draws it inside GLASS, on the same
// canvas size, the camera turning a full circle where the room stands you. The street routes in
// routes.js never go indoors, so until this nothing said what a room costs in one world.
//
//   room-lab.html?zone=zone_solenne_apt_b, then   await __benchStage()        the Stage, on the lab's canvas
//   index.html (the Modelshop), then              await __benchRoomGlass({ zone: 'zone_solenne_apt_b', W, H })
//                                                  one world, as the street view on foot has it inside
//
// Both report `cpu` (the paint call, GL submission included) and `sync` (the paint plus a 1-pixel read,
// which waits for the GPU to finish it): sync is the frame's whole cost, CPU and GPU, on either renderer.
// The GLASS run also gives the GPU timer and the windshield's phases.
//
// ⚠ THE STAGE'S WINDOW VIEW IS PAINTED IN A WORKER (room-outlook.js), so its cost isn't on this clock.
// That's the point of comparing: it's off the page in the game too.
// ⚠ RUN EACH ON A FRESH PAGE, warm (the bench paints a circle untimed first). A page that has run a
// dozen benches drifts slower; compare runs from the same machine only.
import { paintWindshield, RENDER_TUNE, setWindshieldProfiler, perfSnapshot, apertureLast, apertureWhy } from '/client/game/js/panels/windshield.js';
import { glLastFrame } from '/client/game/js/panels/gl/install.js';
import { liteReady } from '/client/game/js/panels/gl/lite.js';
import { glPassTimer, glPassTimes } from '/client/game/js/panels/gl/context.js';

const pct = (s, p) => (s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2) : null);
const spread = (list) => { const s = [...list].sort((a, b) => a - b); return s.length ? { p50: pct(s, 0.5), p95: pct(s, 0.95), p99: pct(s, 0.99), max: +s[s.length - 1].toFixed(2) } : null; };
const px = new Uint8Array(4);
const settle = (gl) => gl && gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);

// The Stage: the lab's own frame function (room-stage.js `draw`), the seat turned a step a frame.
export async function benchStage(opts = {}) {
  const { frames = 120 } = opts;
  const { _test } = await import('/client/game/js/panels/room-stage.js');
  const t = _test();
  if (!t) { console.warn('__benchStage: no room open'); return null; }
  // the pane's size, pinned: a hidden Browser pane gives the lab no layout, and the Stage sizes its canvas off it
  const host = document.getElementById('area-content');
  if (host && opts.W) { host.style.width = opts.W + 'px'; host.style.height = opts.H + 'px'; host.style.right = 'auto'; host.style.bottom = 'auto'; }
  const canvas = [...document.querySelectorAll('.rs-canvas')].filter((c) => c.isConnected).sort((a, b) => b.width * b.height - a.width * a.height)[0];
  const gl = canvas && canvas.getContext('webgl2');
  const yaw0 = t.seat.yaw, step = (Math.PI * 2) / frames;
  const run = (timed) => {
    const cpu = [], sync = [];
    for (let i = 0; i < frames; i++) {
      t.seat.yaw = yaw0 + i * step;
      const t0 = performance.now();
      t.draw(t0);
      const t1 = performance.now();
      settle(gl);
      if (timed) { cpu.push(t1 - t0); sync.push(performance.now() - t0); }
    }
    return { cpu, sync };
  };
  run(false);
  await new Promise((r) => setTimeout(r, 50));
  const r = run(true);
  t.seat.yaw = yaw0;
  const out = { renderer: 'stage', zone: t.S.zone || null, frames, W: canvas?.width, H: canvas?.height, cpu: spread(r.cpu), sync: spread(r.sync) };
  console.table([{ renderer: 'stage', W: out.W, H: out.H, cpu50: out.cpu.p50, cpu95: out.cpu.p95, sync50: out.sync.p50, sync95: out.sync.p95, sync99: out.sync.p99 }]);
  return out;
}

// One world: __interiors({ keep: true }), the view the street view on foot paints when you're in the room
// (the rooms behind the model's door, its storey cut), painted with the camera turning.
export async function benchRoomGlass(opts = {}) {
  const { zone = 'zone_solenne_apt_b', frames = 120, W = 1100, H = 620, lite = RENDER_TUNE.glassLite } = opts;
  const { interiors } = await import('./street.js');
  // `roofed`, as freelook-view.js sets it under a ceiling: it's what turns on the aperture test (windshield.js apertureFrame)
  const cap = await interiors({ zone, keep: true, capture: true, W, H, at: opts.at, heading: opts.heading, view: { roofed: opts.roofed ?? true, mapOffset: { x: 0, y: 0 } } });
  // ⚠ mapOffset 0, as freelook-view.js has it: street() also puts `off` in mapOffset, and the aperture adds both, which
  // put its eye a third of a tile out of the room and its wedges on the wrong things
  if (!cap) return null;
  const base = cap.view;
  const wasGl = RENDER_TUNE.gl, wasFloor = RENDER_TUNE.glFloor, wasLite = RENDER_TUNE.glassLite, wasRes = RENDER_TUNE.resFloor, wasDS = RENDER_TUNE.perfDS;
  RENDER_TUNE.gl = 1; RENDER_TUNE.glFloor = 1; RENDER_TUNE.glassLite = lite; RENDER_TUNE.resFloor = 1; RENDER_TUNE.perfDS = 0;
  const liteOk = lite > 0 ? await liteReady([[base.mapCenter.x, base.mapCenter.y]]) : false;
  const views = Array.from({ length: frames }, (_, i) => ({ ...base, freeCam: { ...base.freeCam, yaw: (base.freeCam.yaw || 0) + i * (360 / frames) } }));
  // the rooms' meshes come off a worker: paint till every room the frames want whole has one, or `wait` ms (8 s)
  const t0w = performance.now();
  for (;;) {
    for (const v of views) paintWindshield(cap.id, v);
    const want = (base.interiorRooms || []).filter((r) => r.meshReady && !r.meshReady());
    if (!want.length || performance.now() - t0w > (opts.wait ?? 8000)) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  try {
    const c = (glLastFrame() || {}).canvas, gl = c && c.getContext('webgl2');
    const ext = gl && gl.getExtension('EXT_disjoint_timer_query_webgl2');
    // pass 1: cpu and sync, profiled
    const cpu = [], sync = [];
    setWindshieldProfiler(true, { arms: true });
    for (const v of views) {
      const t0 = performance.now();
      paintWindshield(cap.id, v);
      const t1 = performance.now();
      settle(gl);
      cpu.push(t1 - t0); sync.push(performance.now() - t0);
    }
    const snap = perfSnapshot();
    setWindshieldProfiler(false);
    // pass 2: the GPU's own clock
    let gpu = null;
    if (ext) {
      gl.getParameter(ext.GPU_DISJOINT_EXT);
      const qs = [];
      for (const v of views) { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); paintWindshield(cap.id, v); gl.endQuery(ext.TIME_ELAPSED_EXT); qs.push(q); }
      for (let k = 0; k < 200 && !gl.getQueryParameter(qs[qs.length - 1], gl.QUERY_RESULT_AVAILABLE); k++) await new Promise((r) => setTimeout(r, 10));
      const ms = qs.map((q) => (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) ? gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 : NaN)).filter(Number.isFinite);
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT) && ms.length) gpu = spread(ms);
      for (const q of qs) gl.deleteQuery(q);
    }
    // pass 3, with `passes: true`: the GPU by pass (gl/core/timer.js); timer queries don't nest, so it's a pass of its own
    let passes = null;
    if (opts.passes) {
      glPassTimer(true);
      let pt;
      try { for (const v of views) paintWindshield(cap.id, v); } finally { pt = glPassTimer(false); }
      const ms = await glPassTimes(pt);
      if (ms) passes = Object.fromEntries(Object.entries(ms).map(([k, x]) => [k, +(x / frames).toFixed(3)]).sort((a, b) => b[1] - a[1]));
    }
    const per = (k) => +((snap.t[k] || 0) / frames).toFixed(3);
    const out = {
      renderer: 'glass', zone, frames, W, H, lite: lite > 0 ? (liteOk ? 'ready' : 'timed out') : 'off',
      rooms: (base.interiorRooms || []).length, boxes: (base.interiorRooms || []).filter((r) => r.meshReady && !r.meshReady()).length,
      cpu: spread(cpu), sync: spread(sync), gpu, passes, roofed: opts.roofed ?? true,
      counts: Object.fromEntries(Object.entries(snap.n || {}).filter(([k]) => /aper|gpu|arm|offscreen/i.test(k)).map(([k, c]) => [k, +(c / frames).toFixed(1)])),
      phases: { build: per('world:build'), arms: per('world:arms'), street: per('world:street'), occlude: per('world:occlude'), gl: per('world:gl'), ground: per('ground') },
      items: Object.fromEntries(Object.entries(snap.arm || {}).map(([k, a]) => [k, +((a.ms || 0) / frames).toFixed(3)]).sort((x, y) => y[1] - x[1]).slice(0, 15)),
      allPhases: Object.fromEntries(Object.keys(snap.t).map((k) => [k, per(k)]).sort((a, b) => b[1] - a[1]).slice(0, 25)),
    };
    console.table([{ renderer: 'glass', W, H, lite: out.lite, cpu50: out.cpu.p50, cpu95: out.cpu.p95, sync50: out.sync.p50, sync95: out.sync.p95, sync99: out.sync.p99, gpu50: gpu?.p50, build: out.phases.build, gl: out.phases.gl }]);
    return out;
  } finally {
    RENDER_TUNE.gl = wasGl; RENDER_TUNE.glFloor = wasFloor; RENDER_TUNE.glassLite = wasLite; RENDER_TUNE.resFloor = wasRes; RENDER_TUNE.perfDS = wasDS;
  }
}

// What a cube face of the view out costs (sixty-fps.md, "The cached outlook"): the room's own view, square, 90 degrees
// wide (fovMul against RENDER_TUNE.fov), at each of the four level headings, with the rooms left out (`rooms: false`)
// as a cube of the outside would draw it. `full` is the ordinary frame at W x H, same room, same page, for the ratio.
export async function benchFaces(opts = {}) {
  const { zone = 'zone_chemsupply_interior', size = 512, reps = 30, W = 1100, H = 592 } = opts;
  const { interiors } = await import('./street.js');
  const V = { roofed: true, mapOffset: { x: 0, y: 0 } };
  const time = async (w, h, mod) => {
    const cap = await interiors({ zone, keep: true, capture: true, W: w, H: h, view: V });
    const was = { gl: RENDER_TUNE.gl, fl: RENDER_TUNE.glFloor, lite: RENDER_TUNE.glassLite, res: RENDER_TUNE.resFloor, ds: RENDER_TUNE.perfDS };
    RENDER_TUNE.gl = 1; RENDER_TUNE.glFloor = 1; RENDER_TUNE.glassLite = 1; RENDER_TUNE.resFloor = 1; RENDER_TUNE.perfDS = 0;
    try {
      const out = {};
      for (const yaw of [0, 90, 180, 270]) {
        const v = mod({ ...cap.view, freeCam: { ...cap.view.freeCam, yaw: (cap.view.freeCam.yaw || 0) + yaw } });
        for (let i = 0; i < 5; i++) paintWindshield(cap.id, v);
        const gl = (glLastFrame() || {}).canvas?.getContext('webgl2');
        const t = [];
        for (let i = 0; i < reps; i++) { const t0 = performance.now(); paintWindshield(cap.id, v); settle(gl); t.push(performance.now() - t0); }
        out[yaw] = spread(t).p50;
      }
      return out;
    } finally { RENDER_TUNE.gl = was.gl; RENDER_TUNE.glFloor = was.fl; RENDER_TUNE.glassLite = was.lite; RENDER_TUNE.resFloor = was.res; RENDER_TUNE.perfDS = was.ds; }
  };
  const full = await time(W, H, (v) => v);
  const face = await time(size, size, (v) => ({ ...v, fovMul: 1.15 / (RENDER_TUNE.fov || 1), interiorRooms: null, streetDoors: null }));
  const out = { zone, size, full, face };
  console.table([{ ...Object.fromEntries(Object.entries(full).map(([k, x]) => ['full' + k, x])), ...Object.fromEntries(Object.entries(face).map(([k, x]) => ['face' + k, x])) }]);
  return out;
}

// The worker's faces as GLASS's background (gl/pano.js, sixty-fps.md "The cached outlook" step 1). Starts the Stage's
// own view out (room-outlook.js createOutlook, the worker) for the room, waits for its six faces, and paints the room
// in GLASS three ways on the __street canvas: as the world draws it (`world`), with the faces filling only what the world
// left empty (`under`), and with the world hidden under the faces (`over`), the rooms drawn over them. Each is POSTed to
// /api/shot as pano_<zone>_<how>_<heading>.png. Returns the outlook's stats and the shots' names.
export async function panoTest(opts = {}) {
  const { zone = 'zone_chemsupply_interior', W = 800, H = 450, hour = 13, headings = [null] } = opts;
  const { interiors } = await import('./street.js');
  const { createOutlook } = await import('/client/game/js/panels/room-outlook.js');
  const { world } = await import('./districtcost.js');
  const d = await (await fetch('/api/building-rooms?zone=' + encodeURIComponent(zone))).json();
  const fr = d.rooms.find((r) => r.zone === zone)?.frame;
  if (!fr) { console.warn('__panoTest: ' + zone + ' has no frame'); return null; }
  const w = await world(), R = 36, N = R * 2 + 1, bare = { kind: 'land', biome: 'wasteland', flr: 0 };
  const map = Array.from({ length: N }, (_, j) => Array.from({ length: N }, (_, i) => {
    const c = w.cells[(d.tile.x + i - R) + ',' + (d.tile.y + j - R)] || bare;
    return i === R && j === R ? { ...c, self: 1 } : c;
  }));
  // the storey as the Room Lab reads it (flags.room.storey, or the zone's marker); frame.floor is metres, not a storey
  const lab = await (await fetch('/api/room-lab?zone=' + encodeURIComponent(zone))).json().catch(() => null);
  const mark = parseInt(lab?.zone?.marker, 10), rf = lab?.zone?.flags?.room || {};
  const storey = Number(rf.storey) || (mark > 0 ? mark : 1);
  const msg = { zone, frame: fr, gx: d.tile.x, gy: d.tile.y, storey, storeys: Number(rf.storeys) || null, bearing: fr.face, map, sky: { hour, weather: 'clear' }, contacts: [], actors: [], fields: [] };
  // the room as the street view has it inside: its layout, to turn the worker's [u, v] into the room's frame
  const V = { roofed: true, mapOffset: { x: 0, y: 0 } };
  const cap = await interiors({ zone, keep: true, capture: true, W, H, hour, view: V });
  const room = (cap.view.interiorRooms || []).find((r) => r.zone === zone);
  if (!room) { console.warn('__panoTest: the room is not among the rooms drawn'); return null; }
  const faces = [];
  let seq = 0;
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-5000px;top:0;width:10px;height:10px';
  document.body.append(host);
  const o = createOutlook(msg, { host, onEye: () => {}, onFail: () => {}, feed: () => ({ actors: [], contacts: [] }),
    onPano: (i, pic, lens, at) => { if (i < 6) faces[i] = { seq: ++seq, pic, lens, eye: Array.isArray(at) ? room.L.world(at[0], at[1], 1.6) : null }; } });
  const look = { room: [room.L.w || 4, room.L.d || 4] };
  const t0 = performance.now();
  while (performance.now() - t0 < 60000 && faces.filter(Boolean).length < 6) { o.tick(hour, null, look); await new Promise((r) => setTimeout(r, 50)); }
  // then `settle` ms more of ticking, as the Stage does while there's glass in view: the first faces are painted while the
  // worker's world is still loading (a building missing, the ground the wrong colour) and the repaints put that right
  const t1 = performance.now();
  while (performance.now() - t1 < (opts.settle ?? 8000)) { o.tick(hour, null, look); await new Promise((r) => setTimeout(r, 50)); }
  const stats = o.stats, got = faces.filter(Boolean).length;
  const shots = [];
  // the faces themselves, with where each was painted from
  if (opts.faces) for (const [i, f] of faces.entries()) {
    if (!f) continue;
    const g = document.createElement('canvas'); g.width = f.pic.width; g.height = f.pic.height; g.getContext('2d').drawImage(f.pic, 0, 0);
    const name = 'pano_face' + i + '.png';
    await fetch('/api/shot?name=' + name, { method: 'POST', body: await new Promise((r) => g.toBlob(r)) });
    shots.push({ name, eye: f.eye && f.eye.map((x) => +x.toFixed(2)), lens: f.lens });
  }
  if (got === 6) {
    const pano = { room, faces, ground: (fr.floor || 0) + 1.6 };
    for (const heading of headings) {
      for (const [how, p] of [['world', null], ['under', pano], ['over', { ...pano, over: true }]]) {
        for (let k = 0; k < 3; k++) await interiors({ zone, keep: true, W, H, hour, heading: heading ?? undefined, view: { ...V, ...(p ? { pano: p } : {}) } });
        // copied at once: the GL canvas keeps no drawing buffer past the task
        const c = document.getElementById('__street'), g = document.createElement('canvas');
        g.width = c.width; g.height = c.height; g.getContext('2d').drawImage(c, 0, 0);
        const blob = await new Promise((r) => g.toBlob(r));
        const name = 'pano_' + zone.replace(/^zone_/, '') + '_' + how + '_' + (heading ?? 'glass') + '.png';
        await fetch('/api/shot?name=' + name, { method: 'POST', body: blob });
        shots.push(name);
      }
    }
  }
  // `bench: n`: n frames turning a full circle, the city drawn (`world`) against the faces alone (`pano`), twice each,
  // interleaved, at W x H; sync is the paint and a 1-pixel read, as benchRoomGlass's
  let bench = null;
  if (got === 6 && opts.bench) {
    const n = opts.bench, pano = { room, faces, ground: (fr.floor || 0) + 1.6 };
    const was = { gl: RENDER_TUNE.gl, fl: RENDER_TUNE.glFloor, lite: RENDER_TUNE.glassLite, res: RENDER_TUNE.resFloor, ds: RENDER_TUNE.perfDS };
    RENDER_TUNE.gl = 1; RENDER_TUNE.glFloor = 1; RENDER_TUNE.glassLite = 1; RENDER_TUNE.resFloor = 1; RENDER_TUNE.perfDS = 0;
    try {
      const run = (base) => {
        const views = Array.from({ length: n }, (_, i) => ({ ...base, freeCam: { ...base.freeCam, yaw: (base.freeCam.yaw || 0) + i * (360 / n) } }));
        for (const v of views) paintWindshield('__street', v);
        const gl = (glLastFrame() || {}).canvas?.getContext('webgl2'), cpu = [], sync = [];
        for (const v of views) { const a = performance.now(); paintWindshield('__street', v); const b = performance.now(); settle(gl); cpu.push(b - a); sync.push(performance.now() - a); }
        return { cpu: spread(cpu).p50, sync: spread(sync).p50, sync95: spread(sync).p95 };
      };
      const wv = (await interiors({ zone, keep: true, capture: true, W: opts.BW || 1100, H: opts.BH || 592, hour, view: V })).view;
      const pv = { ...wv, pano };
      bench = { world: run(wv), pano: run(pv), world2: run(wv), pano2: run(pv) };
    } finally { RENDER_TUNE.gl = was.gl; RENDER_TUNE.glFloor = was.fl; RENDER_TUNE.glassLite = was.lite; RENDER_TUNE.resFloor = was.res; RENDER_TUNE.perfDS = was.ds; }
  }
  o.stop(); host.remove();
  return { faces: got, stats, ms: Math.round(performance.now() - t0), shots, bench };
}

// __benchWalkIn(): THROUGH A STREET DOOR, TIMED ON BOTH SIDES (one-world-interiors.md, "The mission", step 1).
//
//   await __benchWalkIn({ zone: 'zone_chemsupply_interior' })  Screw It: the pavement, the door, the room, a turn round inside
//
// The eye starts `out` tiles out from the door's plane, facing it, walks through the doorway at `step` tiles a frame
// into the room to where __interiors({ keep }) stands you, then turns a full circle there. Each frame is the view the
// street view on foot hands the renderer on that side: outside, the rooms only through the door (`streetDoors`, the
// leaves apart); past the door's plane, inside (`interiorInside`, the storey cut, `roofed`, the room and its joined
// rooms kept whole). The result splits the frames into `outside`, `inside` (walking) and `turn`, each with `cpu`
// (the paint) and `sync` (the paint and a 1-pixel read, so the GPU's share too), and `seam`: the worst sync in the
// `seamN` frames either side of the crossing against the median outside, which is what a walker feels at the door.
// ⚠ NOT THE GAME'S FRAME. No people, no card, no sound, no HUD, and the eye is moved by the bench, not the walk;
// the street view's own per-frame work (freelook-view.js) isn't on this clock. It times the renderer either side
// of a door, which is the question step 1 asks first.
// ⚠ ONE-TILE BUILDINGS: the cut is the room's own tile (reach 0.52), as freelook-view.js cutFootprint gives for one.
export async function benchWalkIn(opts = {}) {
  const { zone = 'zone_chemsupply_interior', W = 1100, H = 620, lite = RENDER_TUNE.glassLite, out = 0.35, step = 0.004, turn = 90, seamN = 6 } = opts;
  const { interiors } = await import('./street.js');
  const cap = await interiors({ zone, keep: true, capture: true, W, H, at: opts.at, heading: opts.heading, view: { roofed: true, mapOffset: { x: 0, y: 0 } } });
  const base = cap?.view, d = base?.streetDoors?.[0];
  if (!base || !d) { console.warn('__benchWalkIn: ' + zone + ' has no street door on its walk'); return null; }
  const gx = base.mapCenter.x, gy = base.mapCenter.y, E = d.E, cx = d.cx || 0;
  // tile-centre offsets: along the front (cx) and out through the door (E); the door's plane is d.plane out
  const P = (ly) => [cx * E[1] + ly * E[0], -cx * E[0] + ly * E[1]];
  const [ox, oy] = P(d.plane + out), inX = base.freeCam.x, inY = base.freeCam.y, z = base.freeCam.z;
  const yaw = ((Math.atan2(-E[0], E[1]) * 180 / Math.PI) + 360) % 360;   // facing in: forward is (sin, -cos) = -E
  const outsideOf = (x, y) => (x * E[0] + y * E[1]) > d.plane;
  // the rooms joined to each, two steps out (freelook-view.js interiorHere)
  const rooms = base.interiorRooms || [], byKey = new Map(rooms.map((r) => [r.key, r]));
  const joins = (r) => (r?.L?.spec?.openings || []).filter((o) => o.to && (o.kind === 'stair' || o.kind === 'door')).map((o) => o.to);
  const room = rooms.find((r) => r.zone === zone) || rooms[0], one = new Set([room.key, ...joins(room)]), here = new Set(one);
  for (const k of one) for (const t of joins(byKey.get(k))) here.add(t);
  const outsideView = { ...base, interiorInside: false, roomCut: null, roofed: false, interiorFloorZ: null, interiorHome: null, interiorHere: null, streetDoors: [{ ...d, open: 1 }] };
  const insideView = { ...base, interiorInside: true, roofed: true, interiorFloorZ: room.M[14], interiorHome: gx + ',' + gy, interiorHere: here, streetDoors: [{ ...d, open: 1 }] };
  if (opts.keepViews) globalThis.__walkViews = { insideView, outsideView, room };
  const len = Math.hypot(inX - ox, inY - oy), n = Math.max(2, Math.ceil(len / step));
  const frames = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n, x = ox + (inX - ox) * f, y = oy + (inY - oy) * f, side = outsideOf(x, y) ? 'outside' : 'inside';
    frames.push({ side, v: { ...(side === 'outside' ? outsideView : insideView), freeCam: { ...base.freeCam, x, y, z, yaw } } });
  }
  const cross = frames.findIndex((q) => q.side === 'inside');
  for (let i = 1; i <= turn; i++) frames.push({ side: 'turn', v: { ...insideView, freeCam: { ...base.freeCam, x: inX, y: inY, z, yaw: (yaw + i * 360 / turn) % 360 } } });
  // the same circle turned on the pavement outside the door, the street on foot's own cost to set the turn inside against
  for (let i = 1; i <= turn; i++) frames.push({ side: 'turnOut', v: { ...outsideView, freeCam: { ...base.freeCam, x: ox, y: oy, z, yaw: (yaw + i * 360 / turn) % 360 } } });
  const was = { gl: RENDER_TUNE.gl, fl: RENDER_TUNE.glFloor, lite: RENDER_TUNE.glassLite, res: RENDER_TUNE.resFloor, ds: RENDER_TUNE.perfDS };
  RENDER_TUNE.gl = 1; RENDER_TUNE.glFloor = 1; RENDER_TUNE.glassLite = lite; RENDER_TUNE.resFloor = 1; RENDER_TUNE.perfDS = 0;
  try {
    const liteOk = lite > 0 ? await liteReady([[gx, gy]]) : false;
    // warm: paint the walk until every room it asks for whole has its mesh, or `wait` ms
    const t0w = performance.now();
    for (;;) {
      for (const q of frames) paintWindshield(cap.id, q.v);
      if (!rooms.some((r) => r.meshReady && !r.meshReady()) || performance.now() - t0w > (opts.wait ?? 8000)) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    const gl = (glLastFrame() || {}).canvas?.getContext('webgl2');
    const cpu = [], sync = [];
    for (const q of frames) { const a = performance.now(); paintWindshield(cap.id, q.v); const b = performance.now(); settle(gl); cpu.push(b - a); sync.push(performance.now() - a); q.blind = !!apertureLast()?.blind; }
    // `profile: true`: each part painted again under the profiler, its phases and items per frame
    const prof = {};
    if (opts.profile) for (const side of ['outside', 'inside', 'turn', 'turnOut']) {
      const fs = frames.filter((q) => q.side === side);
      if (!fs.length) continue;
      setWindshieldProfiler(true, { arms: true });
      for (const q of fs) paintWindshield(cap.id, q.v);
      const snap = perfSnapshot();
      setWindshieldProfiler(false);
      const per = (x) => +(x / fs.length).toFixed(3);
      paintWindshield(cap.id, fs[fs.length >> 1].v);
      const ap = apertureLast();
      prof[side] = {
        aperture: ap ? { ways: ap.ws.length, deg: +ap.ws.reduce((t, w) => t + w[1] * 2 * 180 / Math.PI, 0).toFixed(1) } : apertureWhy(),
        phases: Object.fromEntries(Object.keys(snap.t).map((k) => [k, per(snap.t[k])]).sort((x, y) => y[1] - x[1]).slice(0, 20)),
        counts: Object.fromEntries(Object.entries(snap.n || {}).map(([k, c]) => [k, per(c)]).sort((x, y) => y[1] - x[1]).slice(0, 15)),
        items: Object.fromEntries(Object.entries(snap.arm || {}).map(([k, a]) => [k, per(a.ms || 0)]).sort((x, y) => y[1] - x[1]).slice(0, 12)),
      };
    }
    const part = (side) => { const ix = frames.map((q, i) => (q.side === side ? i : -1)).filter((i) => i >= 0); return { frames: ix.length, cpu: spread(ix.map((i) => cpu[i])), sync: spread(ix.map((i) => sync[i])), ...(prof[side] ? { prof: prof[side] } : {}) }; };
    const res = { outside: part('outside'), inside: part('inside'), turn: part('turn'), turnOut: part('turnOut') };
    // the turn inside split by whether any way out was in view (windshield.js apertureBlind)
    for (const [k, want] of [['turnBlind', true], ['turnSeeing', false]]) {
      const ix = frames.map((q, i) => (q.side === 'turn' && q.blind === want ? i : -1)).filter((i) => i >= 0);
      res[k] = { frames: ix.length, cpu: spread(ix.map((i) => cpu[i])), sync: spread(ix.map((i) => sync[i])) };
    }
    const near = cross > 0 ? sync.slice(Math.max(0, cross - seamN), cross + seamN) : [];
    const seam = near.length ? { worst: +Math.max(...near).toFixed(2), outsideP50: res.outside.sync?.p50 ?? null, frame: cross } : null;
    const outR = { zone, W, H, lite: lite > 0 ? (liteOk ? 'ready' : 'timed out') : 'off', rooms: rooms.length, boxes: rooms.filter((r) => r.meshReady && !r.meshReady()).length, door: { kind: d.kind, plane: d.plane, cx }, ...res, seam };
    console.table(['outside', 'inside', 'turn', 'turnBlind', 'turnSeeing', 'turnOut'].map((k) => ({ part: k, frames: res[k].frames, cpu50: res[k].cpu?.p50, cpu95: res[k].cpu?.p95, sync50: res[k].sync?.p50, sync95: res[k].sync?.p95, syncMax: res[k].sync?.max })));
    if (seam) console.log('__benchWalkIn seam: worst ' + seam.worst + ' ms within ' + seamN + ' frames of the door, outside median ' + seam.outsideP50);
    return outR;
  } finally {
    RENDER_TUNE.gl = was.gl; RENDER_TUNE.glFloor = was.fl; RENDER_TUNE.glassLite = was.lite; RENDER_TUNE.resFloor = was.res; RENDER_TUNE.perfDS = was.ds;
  }
}

if (typeof window !== 'undefined') { window.__panoTest = panoTest; window.__benchStage = benchStage; window.__benchRoomGlass = benchRoomGlass; window.__benchFaces = benchFaces; window.__benchWalkIn = benchWalkIn; }
