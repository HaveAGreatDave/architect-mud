// FALLING, AND THE PARACHUTE, IN 3-D (docs/proposals/skydiving.md): what the pane shows from `bail` to standing on the
// ground. GLASS draws the city, your own close-up figure falls through it, and glass/canopy.js draws the wing over you.
//
// client/shared/skydive.js is the only thing in here that knows how to fall: this turns keys into hands, steps it at the
// frame rate, puts a camera on it and tells the server where you've got to four times a second. The server decides how you
// came down (`skydive_land`) and puts you on foot (`freelook_open`), and this stays up over the street until it's painted.
//
// ⚠ REACHED LAZILY (panels/lazy-views.js). Never import it from a core file.
//
// Everything is metres in the sums and tiles on the map. ⚠ `skyZ` and `skyPace` are the only way across: the map is squeezed
// up high, and a height drawn some other way puts the ground somewhere the landing isn't.
import { keyFor, keyText } from '../../../shared/keybinds.js';
import { loadCss } from '../../../shared/dom.js';
import { RENDER_TUNE, loadWindshield, ensureWindshieldStyles, windshieldHTML, paintWindshield, disposeWindshield, takeWindshield, ROAD_RIG_MUL, modelTopZAt, curtainTopZAt, normalizeWx } from './windshield-lazy.js';
import { warmScenes } from './gl/programs.js';
import { closeUpWarm } from './gl/street-hd.js';
import { claimSeatKeyboard, endSeatKeyboard } from './seat-keys.js';
import { seatLadderHTML, bindSeatLadder, releaseSeatLadder, keepSeatRung } from './seat-ladder.js';
import { makeContactTrack } from './world-feed.js';
import { withSkyTraffic } from './sky-feed.js';
import { floorZAt } from './seabed-scene.js';
import { FOOT_NEAR } from './foot-tune.js';
import { chuteUp, chuteLook } from './glass/canopy.js';
import { newDive, advance, pull, aadDue, landing, openingRoom, PHASES, DIVE, AAD } from '../../../shared/skydive.js';
import { skyZ, skyPace, skyM, windVec } from '../../../shared/skydive-world.js';
import { m2t, FT_M } from '../../../shared/world-scale.js';
import { hoverStreetMul } from '../../../shared/hover-bikes.js';
import { ACTOR_ROOM_CLIPS } from './actor3d.js';

const CSS = await loadCss(new URL('./skydive-view.css', import.meta.url));
const DUR = Object.fromEntries(ACTOR_ROOM_CLIPS.map((c) => [c.name, c.dur]));
const TUNE = { lodNear: 32, decoFar: 26, glowFar: 20, shadowFar: 26, highDressFar: 0 };
const REPORT_MS = 250, OVER_MS = 5000, HOLD_MS = 3500, LITE_MS = 6000, HANG = 1.35;   // HANG: the harness over the soles of your feet, metres
const RAD = Math.PI / 180, MPH = 1 / 0.44704;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const toward = (v, to, rate, dt) => v + (to - v) * (1 - Math.exp(-rate * dt));
const wrap = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
const calm = () => { try { return document.documentElement.getAttribute('data-motion') === 'off' || matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

let st = null;
export const isSkydiveActive = () => !!st && !st.leaving;
export const skydivePainted = () => !!st?.painted;

// ── opening ──────────────────────────────────────────────────────────────────
export async function openSkydive(msg, { send, print } = {}) {
  closeSkydive();
  const mount = document.getElementById('area-content');
  if (!mount || !msg?.fall) return;
  const f = msg.fall, id = 'skydive-' + Math.random().toString(36).slice(2, 8);
  const s = st = {
    id, send, print, mount, alive: true, leaving: false, raf: 0, last: 0, t0: performance.now(),
    d: newDive({ z: f.z, vx: f.vx, vy: f.vy, vz: f.vz, yaw: f.yaw, chute: f.chute }), tx: f.x, ty: f.y, phase: 'fall',
    gx: msg.gx, gy: msg.gy, map: msg.map, skyline: msg.skyline, roads: msg.roads, regions: msg.regions, sky: msg.sky || {}, track: makeContactTrack(),
    keys: new Set(), touch: { turn: 0, act: false }, spaceSpent: false, orbit: { yaw: 0, pitch: 0, held: false }, fp: false,
    cam: null, up: [0, 0, 1], sent: 0, chute: msg.chute, look: null, landed: null, room: 60, roomAt: 0, said: '', kick: 0, craft: msg.craft || '',
    // out of something moving on the ground (`low`): off a door sill, at the pace of the map that thing was going at
    pace: f.pace || 1, low: !!msg.low,
  };
  s.track.update(msg.contacts);
  if (f.phase !== 'fall') s.d.phase = f.phase;
  ensureStyles();
  mount.innerHTML = '';
  const root = s.root = document.createElement('div');
  root.className = 'sky-root' + (s.low ? ' sky-low' : '');
  root.innerHTML = '<div class="sky-view"></div>'
    + '<div class="sky-read" aria-hidden="true"><b class="sky-alt"></b><span class="sky-unit">FEET UP</span><span class="sky-vs"></span></div>'
    + '<div class="sky-state" role="status"></div><div class="sky-keys" aria-hidden="true"></div>'
    + '<div class="sky-pad"><button type="button" class="sky-btn sky-l" aria-label="Turn left">◀</button><button type="button" class="sky-btn sky-act">PULL</button><button type="button" class="sky-btn sky-r" aria-label="Turn right">▶</button></div>'
    + '<div class="sky-bar">' + seatLadderHTML('sky-chip') + '</div>'
    + '<div class="sky-black"></div>';
  mount.appendChild(root);
  bindSeatLadder(root);   // the pane claimed, the log folded, and big screen if you jumped in it
  root.querySelector('.sky-bar').addEventListener('click', () => document.activeElement?.blur?.());   // so Space is still the parachute
  bind(s);
  claimSeatKeyboard(root, { label: 'FALLING' });
  s.audio = wind(s);
  dress(s, msg.look);
  s.last = performance.now();
  s.raf = requestAnimationFrame(() => frame(s));
  try {
    await loadWindshield();
    if (st !== s) return;
    ensureWindshieldStyles();
    closeUpWarm();
    root.querySelector('.sky-view').innerHTML = windshieldHTML(id, '');
    takeWindshield(id);   // the city as the cockpit had it (board-cover.js coverLeaving put its scene by)
    // ⚠ NO PAINT TILL THE LITE BAKE'S IN, as the cockpit waits (cockpit.js liteHold): a frame without it draws every
    // building in the window from its arm, about 20 s of frozen page. Out of a cockpit it's in already.
    if (RENDER_TUNE.gl && RENDER_TUNE.glassLite > 0) await import('./gl/lite.js').then((m) => m.liteReady([[s.tx, s.ty]], LITE_MS)).catch(() => {});
    if (st !== s) return;
    s.glass = true;
  } catch (e) { console.error('[skydive] no 3-D view:', e?.message); }
}

function ensureStyles() {
  if (document.getElementById('skydive-styles')) return;
  const el = document.createElement('style');
  el.id = 'skydive-styles'; el.textContent = CSS;
  document.head.appendChild(el);
}

// what you're wearing, as the street dresses you (freelook-view.js selfLookNow)
async function dress(s, m) {
  try {
    const [people, pf, pd] = await Promise.all([import('./gl/room-people.js'), import('../../../shared/player-figure.js'), import('../../../shared/paper-doll.js')]);
    const q = m || {}, sex = q.sex === 'female' ? 'female' : 'male', base = pf.playerFigure(q.look || {}) || {};
    const fig = { ...base, ...pd.figureWorn(q.items || [], { sex, skin: base.skin || null }) };
    const o = people.streetLook(String(q.you || 'you'), sex === 'female', fig);
    s.look = { o: { ...o, hd: { ...o.hd, id: q.you || o.hd.id } }, k: fig.height > 1 ? fig.height / 1.776 : 1 };
    s.paint = chuteLook('diver_' + (q.you || ''));
  } catch (e) { console.error('[skydive] figure:', e?.message); }
}

// ── hands ────────────────────────────────────────────────────────────────────
const HELD = { w: 'fwd', s: 'back', a: 'left', d: 'right', shift: 'dive', ' ': 'act' };
function bind(s) {
  const text = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable;
  const key = (e) => {
    const down = e.type === 'keydown', k = keyFor(e, 'skydive');
    if (down && (text(e) || e.ctrlKey || e.metaKey || e.altKey)) return;
    if (k === 'v' && down) { e.preventDefault(); if (!e.repeat) s.fp = !s.fp; return; }
    const h = HELD[k];
    if (!h) return;
    if (down) { e.preventDefault(); if (h === 'act' && !e.repeat) act(s); s.keys.add(h); } else { s.keys.delete(h); if (h === 'act') s.spaceSpent = false; }
  };
  const off = [];
  const on = (t, ty, fn, o) => { t.addEventListener(ty, fn, o); off.push(() => t.removeEventListener(ty, fn, o)); };
  on(window, 'keydown', key, true); on(window, 'keyup', key, true);
  on(window, 'blur', () => { s.keys.clear(); s.touch.turn = 0; s.touch.act = false; });
  // drag to look round yourself; it comes back when you let go
  const v = s.root.querySelector('.sky-view');
  let at = null;
  on(v, 'pointerdown', (e) => { at = [e.clientX, e.clientY]; s.orbit.held = true; try { v.setPointerCapture(e.pointerId); } catch { /* synthetic */ } });
  on(v, 'pointermove', (e) => { if (!at) return; s.orbit.yaw += (e.clientX - at[0]) * 0.006; s.orbit.pitch = clamp(s.orbit.pitch + (e.clientY - at[1]) * 0.004, -0.9, 0.7); at = [e.clientX, e.clientY]; });
  const up = () => { at = null; s.orbit.held = false; };
  on(v, 'pointerup', up); on(v, 'pointercancel', up);
  const hold = (sel, go, stop) => { const b = s.root.querySelector(sel); on(b, 'pointerdown', (e) => { e.preventDefault(); go(); }); for (const ty of ['pointerup', 'pointercancel', 'pointerleave']) on(b, ty, stop); };
  hold('.sky-l', () => { s.touch.turn = -1; }, () => { if (s.touch.turn < 0) s.touch.turn = 0; });
  hold('.sky-r', () => { s.touch.turn = 1; }, () => { if (s.touch.turn > 0) s.touch.turn = 0; });
  hold('.sky-act', () => { act(s); s.touch.act = true; }, () => { s.touch.act = false; s.spaceSpent = false; });
  s.unbind = () => { for (const f of off) f(); };
}
// the one button: it opens the parachute, and once that's open it's both brakes
function act(s) {
  if (s.landed || s.d.phase !== 'fall') return;
  s.spaceSpent = true;   // the press that pulled isn't a flare
  if (!s.d.chute) return;
  open(s);
}
function open(s) {
  if (!pull(s.d)) return;
  s.kick = Math.max(s.kick, 0.2);
  s.audio?.hit('pull');
  s.send?.('skydive pull');
}
function hands(s) {
  const K = s.keys, on = (k) => (K.has(k) ? 1 : 0), wing = s.d.phase === 'canopy' || s.d.phase === 'fill';
  const turn = clamp(on('right') - on('left') + s.touch.turn, -1, 1);
  const pressed = (K.has('act') || s.touch.act) && !s.spaceSpent;
  return { fwd: on('fwd') - on('back'), turn, dive: wing ? 0 : on('dive'), flare: wing && pressed ? 1 : 0 };
}

// ── the ground ───────────────────────────────────────────────────────────────
const cellAt = (s, x, y) => { const R = ((s.map?.length || 1) - 1) / 2, wx = Math.round(x), wy = Math.round(y); return [s.map?.[wy - s.gy + R]?.[wx - s.gx + R], wx, wy]; };
// the height, in tiles, of whatever's under a spot: the street, a roof, the Curtain
function topAt(s, x, y) {
  let z = 0;
  const [c, wx, wy] = cellAt(s, x, y);
  // on water it's the top of it you hit, not the bottom
  if (!isWater(c)) try { z = Math.min(0, floorZAt(x - s.gx, y - s.gy) || 0); } catch { /* not painted yet */ }
  if (!c || !s.glass || !s.drew) return z;
  try { z = Math.max(z, modelTopZAt(wx, wy, c, x, y) || 0, curtainTopZAt(wx, wy, c, x, y) || 0); } catch { /* a model with no shape */ }
  return z;
}
const isWater = (c) => !!c && (c.kind === 'water' || c.biome === 'water' || !!c.water);

// ── one frame ────────────────────────────────────────────────────────────────
function frame(s) {
  if (!s.alive) return;
  if (!s.root.isConnected) { closeSkydive(); return; }
  s.raf = requestAnimationFrame(() => frame(s));
  try { step(s, performance.now()); } catch (e) { if (!s.err) { s.err = true; console.error('[skydive] frame:', e); } }
}
function step(s, now) {
  const dt = clamp((now - s.last) / 1000, 0, 0.25); s.last = now;
  if (s.leaving) return;
  // The fall waits for its picture, a few seconds at the most (the server flies anybody it stops hearing from): the seat's
  // last frame is still up over the pane till then (cockpit.js coverSeat), and nobody should land behind a loading screen.
  if (!s.painted && now - s.t0 < HOLD_MS) { report(s, now); if (s.glass) paint(s, 0, now); return; }
  if (!s.landed) fly(s, dt, now); else slide(s, dt, now);
  ears(s);
  readouts(s, now);
  if (s.glass) paint(s, dt, now);
}
function fly(s, dt, now) {
  const d = s.d, w = windVec(s.sky.wind, s.sky.field?.wind?.dir), inp = s.inp = hands(s);
  let left = dt;
  while (left > 1e-6) {
    const h = Math.min(1 / 60, left); left -= h;
    const x = d.x, y = d.y, z = d.z, was = d.phase, k = skyPace(z) * s.pace, vz = d.vz;
    advance(d, inp, h, w, -1e4);
    if (was !== d.phase) s.audio?.hit(d.phase);
    if (was === 'fill' && d.phase === 'canopy') s.kick = Math.max(s.kick, clamp(d.peakG / 6, 0.2, 1));
    let nx = s.tx + (d.x - x) * k, ny = s.ty + (d.y - y) * k;
    const top = topAt(s, nx, ny), floor = Math.abs(top) < 1e-4 ? 0 : skyM(top);
    if (aadDue(d, d.z - Math.max(0, floor))) open(s);
    if (d.z <= floor) {
      // down on to it, or into the side of it: you were over it a moment ago or you weren't
      if (z >= floor - Math.max(1.5, -vz * h * 2) || floor < 0.8) { s.tx = nx; s.ty = ny; d.z = Math.max(0, floor); touch(s, now, vz, floor); return; }
      const n = Math.hypot(d.vx, d.vy) || 1;
      // a wall: you bounce off it, and it takes the speed out of you
      nx = s.tx - d.vx / n * 0.02; ny = s.ty - d.vy / n * 0.02;
      if (n > 3) { s.kick = 0.7; s.audio?.hit('wall'); }
      d.vx *= -0.35; d.vy *= -0.35; d.yaw = wrap(d.yaw + Math.PI * 0.9);
    }
    s.tx = nx; s.ty = ny;
  }
  if (d.phase !== 'down') s.phase = d.phase;
  report(s, now);
}
const report = (s, now) => { if (now - s.sent > REPORT_MS) { s.sent = now; s.send?.('skydive at ' + words(s)); } };
const words = (s) => [s.tx.toFixed(3), s.ty.toFixed(3), s.d.z.toFixed(2), s.d.vx.toFixed(2), s.d.vy.toFixed(2), s.d.vz.toFixed(2), s.d.yaw.toFixed(3), Math.min(3, Math.max(0, PHASES.indexOf(s.phase)))].join(' ');

// Down. The page plays what it thinks happened at once; the server's word for it (`skydive_land`) puts it right.
function touch(s, now, vz, floor) {
  const d = s.d, vh = Math.hypot(d.vx, d.vy), water = floor < 0.8 && isWater(cellAt(s, s.tx, s.ty)[0]);
  d.vz = vz;
  const l = landing(vz, vh, water);
  s.landed = { at: now, grade: l.grade, water, floor: Math.max(0, floor), vh, dir: vh > 0.5 ? Math.atan2(d.vx, -d.vy) : d.yaw, wing: s.phase === 'canopy' || s.phase === 'fill', run: 0 };
  s.keys.clear();
  s.send?.('skydive land ' + words(s) + ' ' + Math.max(0, floor).toFixed(1));
  s.kick = clamp(l.v / 9, 0.15, 1.4);
  s.audio?.hit(water ? 'splash' : 'land', clamp(l.v / 8, 0.25, 1));
  if (l.grade === 'dead') cut(s);
}
function cut(s) { s.root.classList.add('sky-dead'); s.audio?.stop(); }
// the ground run, or the roll, while the server works out where you are
function slide(s, dt, now) {
  const L = s.landed, t = (now - L.at) / 1000, v = L.water || L.grade === 'dead' ? 0 : L.vh * Math.exp(-t * (L.grade === 'run' || L.grade === 'stand' ? 2.6 : 4));
  const nx = s.tx + Math.sin(L.dir) * v * dt * m2t(1) * s.pace, ny = s.ty - Math.cos(L.dir) * v * dt * m2t(1) * s.pace;
  if (Math.abs(skyM(Math.max(0, topAt(s, nx, ny))) - L.floor) < 1.2) { s.tx = nx; s.ty = ny; }
  L.run += v * dt;
  // nobody came for us. Counted in time drawn, not on the clock: a frame that stalls for seconds has the street's message waiting behind it
  if ((L.over = (L.over || 0) + dt * 1000) > OVER_MS) { const send = s.send; closeSkydive(); send?.('look'); }
}

// ── the picture ──────────────────────────────────────────────────────────────
// which move you're making, and how far through it
function moveNow(s, now) {
  const d = s.d, L = s.landed, loop = (c) => ({ clip: c, ph: ((now - s.t0) / 1000 / (DUR[c] || 2)) % 1 });
  if (L) {
    const t = (now - L.at) / 1000;
    if (L.water) return loop('swim');
    const c = L.grade === 'stand' || L.grade === 'run' ? 'skyLand' : 'skyRoll', stop = L.grade === 'broken' ? 0.62 : 0.999;
    if (t / DUR[c] < stop) return { clip: c, ph: t / DUR[c] };
    return stop < 0.9 ? { clip: c, ph: stop } : loop('idle');
  }
  if (d.phase === 'pack') return { clip: 'skyPull', ph: clamp(d.since / 0.7, 0, 0.999) };
  if (d.phase === 'fill') return loop('skyOpen');
  if (d.phase === 'canopy') return d.z < 9 && s.inp?.flare ? loop('skyBrace') : loop('skyCanopy');
  return loop(d.tip > 0.72 ? 'skyHead' : d.tip > 0.2 ? 'skyTrack' : 'skyFall');
}
function paint(s, dt, now) {
  if (!warmScenes(['glass']).ready()) return;
  const d = s.d, L = s.landed, z = L ? (L.floor ? skyZ(L.floor) : Math.min(0, topAt(s, s.tx, s.ty))) : skyZ(d.z);
  const flying = !L && (d.phase === 'canopy' || d.phase === 'fill');
  // the toggles in your hands: one for a turn, both for a flare
  const b = d.brake, lt = clamp(Math.max(b, -(s.inp?.turn || 0) * 0.85), 0, 1), rt = clamp(Math.max(b, (s.inp?.turn || 0) * 0.85), 0, 1);
  s.lt = toward(s.lt || 0, L ? 0 : lt, 9, dt); s.rt = toward(s.rt || 0, L ? 0 : rt, 9, dt);
  let chute = null;
  if (d.phase !== 'fall' && (!L || L.wing)) {
    const lt2 = L ? (now - L.at) / 1000 : 0;
    chute = { x: s.tx, y: s.ty, z: z + m2t(HANG), yaw: d.yaw, side: L ? 0 : d.side, bank: L ? 0 : d.bank, swing: L ? 0 : d.swing, stall: d.stalled, look: s.paint || 0,
      left: s.lt, right: s.rt, rise: d.riser, slide: flying && d.phase === 'canopy' ? clamp(d.since / 2.2, 0, 1) : 0, from: [-d.vx, -d.vy, -d.vz],
      ...(s.phase === 'pack' && !L ? { pack: clamp(d.since / DIVE.packS, 0, 1) } : { fill: s.phase === 'fill' ? d.fill : 1 }), down: L ? clamp(lt2 / 1.5, 0, 1) : 0, floor: z };
    if (L) { chute.x -= Math.sin(L.dir) * m2t(L.run * 0.25); chute.y += Math.cos(L.dir) * m2t(L.run * 0.25); chute.slide = 1; }
  }
  // you hang along the lines: the body leans the way they do, from the harness
  const want = flying ? chuteUp(chute) : [0, 0, 1];
  for (let i = 0; i < 3; i++) s.up[i] = toward(s.up[i], want[i], flying ? 9 : 5, dt);
  const ul = Math.hypot(...s.up) || 1, U = s.up.map((q) => q / ul), ang = Math.acos(clamp(U[2], -1, 1)), h = m2t(HANG);
  const m = moveNow(s, now), yaw = L ? L.dir : d.yaw, fx = Math.sin(yaw), fy = -Math.cos(yaw);
  const feet = [s.tx - U[0] * h, s.ty - U[1] * h, z + h - U[2] * h - (L?.water ? m2t(0.2) : 0)];
  const self = s.look && !s.fp && L?.grade !== 'dead' ? {
    x: feet[0], y: feet[1], z: feet[2], hd: Math.atan2(fy, fx), o: s.look.o, k: s.look.k, clip: m.clip, ph: m.ph, gd: 0,
    ...(ang > 0.004 ? { lean: [-U[1], U[0], ang] } : {}),
    ...(d.phase === 'canopy' && !L && m.clip === 'skyCanopy' ? { arms: { L: { clip: d.riser > 0.15 ? 'skyRisers' : 'skyBrake', phase: m.ph, k: d.riser > 0.15 ? d.riser : s.lt }, R: { clip: d.riser > 0.15 ? 'skyRisers' : 'skyBrake', phase: m.ph, k: d.riser > 0.15 ? d.riser : s.rt } } } : {}),
  } : null;
  const cam = camera(s, dt, now, z, flying, yaw);
  const env = normalizeWx ? normalizeWx(s.sky.weather) : s.sky.weather, hour = s.sky.hour ?? 12;
  const cts = s.track.frame(s.gx, s.gy, { roadRig: ROAD_RIG_MUL, trueSize: hoverStreetMul });   // the size the street draws them, or what you left changes size as you get up
  paintWindshield(s.id, {
    external: true, hideOwnShip: true, phase: 'cruise', worldBlend: 1, noWxBadge: true, heading: 0, height: 0, speed: 0,
    hour, moon: s.sky.moon, weather: env, wxField: s.sky.field, wxGround: s.sky.ground, event: s.sky.event || null, wind: s.sky.wind,
    map: s.map, skyline: s.skyline, mapCenter: { x: s.gx, y: s.gy }, mapOffset: { x: 0, y: 0 }, acX: s.gx, acY: s.gy, airport: 'default',
    roads: s.roads, regions: s.regions, contacts: withSkyTraffic(cts.length ? cts : null, s.gx, s.gy, hour, 12, false, null),
    tune: TUNE, nearMax: FOOT_NEAR, freeCam: cam, self, chutes: chute ? [chute] : null,
    packs: self && s.d.chute ? [{ ...self, ph: m.ph, up: U, look: s.paint || 0, out: d.phase !== 'fall' }] : null,
  });
  s.drew = true;
  // `painted` is what lifts the last view's frame off this one (board-cover.js) and starts the fall, so the loading veil
  // over the first frames doesn't count
  if (!s.painted) { const v = document.getElementById(s.id + '-veil'); s.painted = !(v?.isConnected && !v.classList.contains('ws-veil-out')); }
}
// Behind you and above, looking down past you at where you're going; further back under the wing, so it's in the picture.
function camera(s, dt, now, z, flying, yaw) {
  const d = s.d, L = s.landed, O = s.orbit;
  if (!O.held) { O.yaw = toward(O.yaw, 0, 1.6, dt); O.pitch = toward(O.pitch, 0, 1.6, dt); }
  const V = Math.hypot(d.vx, d.vy, d.vz), fast = L ? 0 : clamp((V - 25) / 45, 0, 1), low = flying ? clamp(1 - d.z / 60, 0, 1) : 0;
  const w = s.want = s.want || { back: 3.2, up: 1.4, aim: 0.6, lens: 1 }, T = L ? [4.2, 1.5, 0.9, 1] : flying ? [8.4 - 2.2 * low, 2.9 + 0.3 * low, 3 - 1.1 * low, 0.84 - 0.04 * low] : [2.9, 1.5, 0.7, 1 - 0.18 * fast];
  ['back', 'up', 'aim', 'lens'].forEach((k, i) => { w[k] = toward(w[k], T[i], 2.2, dt); });
  s.camYaw = s.camYaw == null ? yaw : s.camYaw + wrap(yaw - s.camYaw) * (1 - Math.exp(-(L ? 1 : 2.4) * dt));
  const a = s.camYaw + O.yaw, px = s.tx - s.gx, py = s.ty - s.gy;
  s.kick = toward(s.kick, 0, 5, dt);
  const shake = calm() ? 0 : 0.012 * fast + 0.05 * s.kick, j = (n) => Math.sin(now / 23 * n + n * 7) * shake;
  if (s.fp) {
    const eye = z + m2t(flying || L ? 1.6 : 0.95), p = flying || L ? -0.35 : -1.0;
    return { x: px + Math.sin(a) * m2t(0.2), y: py - Math.cos(a) * m2t(0.2), z: eye, yaw: a / RAD, pitch: clamp(p - O.pitch, -1.5, 1.2) + j(1.3), roll: (flying ? d.side : d.roll * 0.4) * 0.6 + j(1), fov: 0.86 };
  }
  const el = clamp(Math.atan2(w.up, w.back) + O.pitch, -0.5, 1.4), R = Math.hypot(w.back, w.up);
  let bx = -Math.sin(a) * Math.cos(el), by = Math.cos(a) * Math.cos(el), bz = Math.sin(el), len = m2t(R);
  // not through a wall, and not under the street
  for (let q = m2t(1); q < len; q += m2t(0.8)) { if (z + m2t(0.9) + bz * q < topAt(s, s.tx + bx * q, s.ty + by * q) + m2t(0.4)) { len = Math.max(m2t(1.6), q - m2t(0.6)); break; } }
  const cx = px + bx * len, cy = py + by * len, cz = Math.max(z + m2t(0.9) + bz * len, topAt(s, s.gx + cx, s.gy + cy) + m2t(0.45));
  const lx = px - cx, ly = py - cy, lz = z + m2t(w.aim) - cz;
  return { x: cx, y: cy, z: cz, yaw: Math.atan2(lx, -ly) / RAD + j(1.1) * 20, pitch: Math.atan2(lz, Math.hypot(lx, ly)) + j(1.7), roll: (flying ? d.side * 0.22 : (d.roll || 0) * 0.16) * (L ? 0 : 1) + j(0.9), fov: w.lens };
}

// ── what it tells you ────────────────────────────────────────────────────────
const feet = (m) => { const f = Math.max(0, m / FT_M); return f >= 1000 ? Math.round(f / 10) * 10 : Math.round(f); };
const keyName = (id) => keyText(id);
function readouts(s, now) {
  if (s.low) return;   // half a second off a door sill: nothing to read
  if (now - (s.readAt || 0) < 90) return;
  s.readAt = now;
  const d = s.d, L = s.landed, q = (c) => s.root.querySelector(c), over = Math.max(0, d.z - skyM(Math.max(0, topAt(s, s.tx, s.ty))));
  q('.sky-alt').textContent = L ? '0' : feet(over).toLocaleString('en-GB');
  q('.sky-vs').textContent = L ? '' : `FALLING ${Math.max(0, Math.round(-d.vz * MPH))} MPH`;
  if (now - s.roomAt > 300 && d.phase === 'fall' && d.chute) { s.roomAt = now; s.room = openingRoom(d); }
  let say = '', bad = false, keys = '';
  if (!L) {
    if (d.phase === 'fall' && !d.chute) { say = 'NO PARACHUTE'; bad = true; keys = 'steer|look'; }
    else if (d.phase === 'fall') {
      const slow = over < s.room, near = over < s.room + Math.max(120, -d.vz * 5);
      say = slow ? 'TOO LOW TO OPEN' : near ? 'PULL' : 'PARACHUTE PACKED'; bad = near; keys = 'pull|steer|dive|look';
    } else if (d.phase === 'pack' || d.phase === 'fill') { say = 'OPENING'; keys = 'steer|look'; }
    else { say = d.stalled ? 'STALLED: HANDS UP' : over < 7 && d.brake < 0.4 ? 'FLARE' : 'PARACHUTE OPEN'; bad = d.stalled || (over < 7 && d.brake < 0.4); keys = 'flare|turn|risers|look'; }
  }
  if (say !== s.said) { s.said = say; const e = q('.sky-state'); e.textContent = say; e.hidden = !say; }
  q('.sky-state').classList.toggle('bad', bad);
  if (keys !== s.keysSaid) {
    s.keysSaid = keys;
    const K = { pull: [keyName('sky.act'), 'open'], flare: [keyName('sky.act'), 'flare'], steer: [keyName('sky.left') + ' ' + keyName('sky.right'), 'turn'], turn: [keyName('sky.left') + ' ' + keyName('sky.right'), 'turn'],
      dive: [keyName('sky.dive'), 'dive'], risers: [keyName('sky.forward') + ' ' + keyName('sky.back'), 'faster, slower'], look: [keyName('sky.view'), 'view'] };
    q('.sky-keys').innerHTML = keys ? keys.split('|').map((k) => `<span><kbd>${K[k][0]}</kbd>${K[k][1]}</span>`).join('') : '';
    q('.sky-act').textContent = d.phase === 'fall' ? 'PULL' : 'FLARE';
    q('.sky-act').disabled = !d.chute; q('.sky-pad').hidden = !keys;
  }
}

// ── the sound ────────────────────────────────────────────────────────────────
// Air past your ears: one loop of noise through a band that opens and rises with your speed, and the canopy's own flutter.
function wind() {
  let n = null;
  try { n = window.AudioEngine?.engineNodes?.('ambient'); } catch { /* no audio */ }
  if (!n?.ctx || !n.bus || !n.noise) return null;
  const c = n.ctx, out = c.createGain(), src = c.createBufferSource(), band = c.createBiquadFilter(), low = c.createBiquadFilter(), g = c.createGain(), flap = c.createBiquadFilter(), fg = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
  out.gain.value = 1; out.connect(n.bus);
  src.buffer = n.noise; src.loop = true;
  band.type = 'bandpass'; band.frequency.value = 300; band.Q.value = 0.5;
  low.type = 'lowpass'; low.frequency.value = 900; g.gain.value = 0;
  src.connect(band); band.connect(low); low.connect(g); g.connect(out);
  flap.type = 'bandpass'; flap.frequency.value = 170; flap.Q.value = 1.1; fg.gain.value = 0; lfo.type = 'triangle'; lfo.frequency.value = 13; lg.gain.value = 0;
  src.connect(flap); flap.connect(fg); fg.connect(out); lfo.connect(lg); lg.connect(fg.gain);
  src.start(); lfo.start();
  // a short burst: cloth cracking open, boots on concrete, a splash
  const burst = (f, q, dur, gain, type = 'bandpass') => {
    const b = c.createBufferSource(), bf = c.createBiquadFilter(), bg = c.createGain(), t = c.currentTime;
    b.buffer = n.noise; bf.type = type; bf.frequency.setValueAtTime(f, t); bf.frequency.exponentialRampToValueAtTime(Math.max(40, f * 0.35), t + dur); bf.Q.value = q;
    bg.gain.setValueAtTime(0, t); bg.gain.linearRampToValueAtTime(gain, t + 0.006); bg.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    b.connect(bf); bf.connect(bg); bg.connect(out); b.start(t, Math.random() * 3, dur + 0.05);
  };
  const thump = (f, dur, gain) => { const o = c.createOscillator(), og = c.createGain(), t = c.currentTime; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.4, t + dur); og.gain.setValueAtTime(gain, t); og.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(og); og.connect(out); o.start(t); o.stop(t + dur + 0.02); };
  let dead = false;
  const set = (p, v, k = 0.08) => { if (Number.isFinite(v)) p.setTargetAtTime(v, c.currentTime, k); };
  return {
    // `air` m/s through it, `wing` 0..1 how much canopy's up there, `slack` 0..1 how much it's flogging
    set(air, wing, slack) {
      if (dead) return;
      const k = clamp(air / 60, 0, 1.4);
      set(g.gain, 0.34 * k * k + 0.03 * wing); set(band.frequency, 220 + 900 * k); set(low.frequency, 600 + 5200 * k * k);
      set(fg.gain, 0.05 * wing + 0.24 * slack); set(lg.gain, 0.04 * wing + 0.2 * slack); set(lfo.frequency, 7 + air * 0.5);
    },
    hit(what, k = 1) {
      if (dead) return;
      if (what === 'pull') burst(2400, 0.8, 0.22, 0.2);
      else if (what === 'fill') burst(900, 0.5, 0.7, 0.35);
      else if (what === 'canopy') { burst(420, 0.6, 0.35, 0.55); thump(82, 0.3, 0.4); }
      else if (what === 'land') { burst(700, 0.6, 0.18, 0.45 * k); thump(70, 0.2, 0.55 * k); }
      else if (what === 'splash') { burst(1500, 0.4, 0.9, 0.5 * k); burst(300, 0.5, 0.5, 0.4 * k, 'lowpass'); }
      else if (what === 'wall') { burst(500, 0.6, 0.2, 0.4); thump(90, 0.16, 0.4); }
    },
    stop() { if (dead) return; dead = true; out.gain.setTargetAtTime(0, c.currentTime, 0.12); setTimeout(() => { try { src.stop(); lfo.stop(); out.disconnect(); } catch { /* gone */ } }, 700); },
  };
}
function ears(s) {
  if (!s.audio) return;
  const d = s.d, w = s.landed ? 0 : 1, wing = d.phase === 'canopy' ? 1 : d.phase === 'fill' ? d.fill : 0;
  s.audio.set(Math.hypot(d.vx, d.vy, d.vz) * w, wing * w, w * (d.phase === 'fill' ? 1 - d.fill * 0.7 : d.stalled ? 0.9 : 0));
}

// ── what the server says ─────────────────────────────────────────────────────
export function skydiveMsg(msg) {
  const s = st;
  if (!s) return;
  if (msg.type === 'skydive_ctx') {
    if (msg.contacts) s.track.update(msg.contacts);
    if (msg.map) { s.gx = msg.gx; s.gy = msg.gy; s.map = msg.map; s.skyline = msg.skyline; s.roads = msg.roads; s.regions = msg.regions; if (msg.sky) s.sky = msg.sky; }
  } else if (msg.type === 'skydive_set' && msg.fall && !s.landed) {
    // it was flown for you while this page was away
    const f = msg.fall;
    Object.assign(s.d, { z: f.z, vx: f.vx, vy: f.vy, vz: f.vz, yaw: f.yaw, phase: f.phase, chute: f.chute, since: 1 });
    if (f.phase === 'canopy') s.d.fill = 1;
    s.tx = f.x; s.ty = f.y; s.phase = f.phase;
  } else if (msg.type === 'skydive_pull') open(s);
  else if (msg.type === 'skydive_land') {
    if (!s.landed) touch(s, performance.now(), s.d.vz, 0);
    s.landed.grade = msg.grade;
    if (msg.water != null) s.landed.water = !!msg.water;
    if (msg.grade === 'dead') cut(s);
  } else if (msg.type === 'skydive_close') closeSkydive();
}

// ── leaving ──────────────────────────────────────────────────────────────────
/** The street's about to take the pane: this lifts out of it, its last frame over the top, and goes when `ready` says the
 *  street is painted (or after twenty seconds, whatever it says, as board-cover.js does). */
export function skydiveHandOver(ready) {
  const s = st;
  if (!s || s.leaving) return;
  s.leaving = true;
  s.unbind?.(); s.audio?.stop(); endSeatKeyboard(s.root);
  keepSeatRung();   // the street opens laid out as this was
  const r = s.mount.getBoundingClientRect(), box = document.createElement('div');
  box.className = 'sky-over'; box.setAttribute('aria-hidden', 'true');
  Object.assign(box.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  document.body.appendChild(box); box.appendChild(s.root); s.over = box;
  const t0 = performance.now();
  const poll = () => {
    if (st !== s) return;
    const t = performance.now() - t0;
    if (t < 400 || (!ready() && t < 20000)) { setTimeout(poll, 80); return; }
    box.classList.add('gone'); setTimeout(() => { if (st === s) closeSkydive(); }, 420);
  };
  poll();
}
export function closeSkydive() {
  const s = st;
  if (!s) return;
  st = null; s.alive = false;
  cancelAnimationFrame(s.raf);
  s.unbind?.(); s.audio?.stop();
  try { disposeWindshield(s.id); } catch { /* never loaded */ }
  endSeatKeyboard(s.root);
  s.over?.remove(); s.root.remove();
  // the street has the page now, if it came
  if (!s.leaving || !document.querySelector('#area-content .ws-wrap')) releaseSeatLadder();
}

// for a harness: where you are, and the hands to move you
export const _skydive = { get: () => st, AAD };
if (typeof window !== 'undefined') window.__skydive = () => st && { z: st.d.z, vz: st.d.vz, v: Math.hypot(st.d.vx, st.d.vy), phase: st.phase, tx: st.tx, ty: st.ty, landed: st.landed, painted: !!st.painted, figure: !!st.look };
