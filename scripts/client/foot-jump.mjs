// JUMPING: Space pressed in the real street view (freelook-view.js), and in a room walked in GLASS, off content/, with this
// script as the clock. No DB, no GL, no port, no files. The sums on their own first (panels/foot-jump.js), then:
//
//   on the street   how high and how long standing, walking and running; that a run's jump goes further; the pace
//                   it lands at; a key pressed just before you land; nothing while something else has you; no step heard
//                   in the air and one coming down; the body's clip in first person and from behind
//   things in the way   every low piece of building mass near a door found by asking the map: jumped onto, stood on, walked
//                   off with a fall; a building's wall never gone through, whichever way it's jumped at
//   somebody else   what the view tells the server as you land, and what another player's view makes of it: the same
//                   arc, played where they left the ground, on their body in a room (the street's is actors.mjs)
//   indoors         under the ceiling, down onto the floor you left, and not while you're sat
//
//   node scripts/client/foot-jump.mjs [--v]
import { registerHooks } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { installSeatDom, fakeEl, step as frameStep } from './seat-harness.mjs';

registerHooks({ load(url, ctx, next) {
  // the socket (it doesn't load outside a page): what the view sends the server, kept in __raw
  if (url.endsWith('/js/net.js')) return { format: 'module', shortCircuit: true, source: 'export const sendRaw = (m) => { globalThis.__raw?.push(m); };' };
  const r = next(url, ctx);
  if (!url.endsWith('/panels/windshield.js')) return r;
  const src = String(r.source), at = 'export function paintWindshield(id, view) {';
  if (!src.includes(at)) throw new Error('paintWindshield has moved: foot-jump.mjs skips it by its first line');
  return { ...r, source: src.replace(at, at + ' if (globalThis.__noPaint) { globalThis.__lastView = view; return; }') };
} });
globalThis.__noPaint = true;

const VERB = process.argv.includes('--v'), fails = [];
let n = 0;
const check = (name, ok, said = '') => { n++; if (!ok) fails.push(`${name}${said ? ': ' + said : ''}`); if (VERB) console.log(`${ok ? '✓' : '✗'} ${name}${said ? '  (' + said + ')' : ''}`); };

// ── the sums ─────────────────────────────────────────────────────────────────
const K = await import('../../client/game/js/panels/foot-jump.js');
const fly = (o, floor = () => 0, fps = 60, room = null) => {
  const J = K.jumpOff(0, 0, o);
  let top = 0, t = 0, L = null, part = 0, back = false;
  while (!L && t < 3) { t += 1 / fps; L = K.jumpStep(J, t, floor(t), room); top = Math.max(top, J.z); const p = K.jumpPart(J); if (p < part - 1e-6 && !L) back = true; part = Math.max(part, p); }
  return { top, t, z: J.z, L, back, part };
};
for (const fps of [20, 60, 144]) {
  const a = fly({}, undefined, fps), r = fly({ run: true }, undefined, fps);
  check(`a standing jump is ${K.JUMP.stand} m at ${fps} a second`, Math.abs(a.top - K.JUMP.stand) < 0.03 && a.z === 0, `${a.top.toFixed(3)} m, ${a.t.toFixed(2)} s`);
  check(`a run's is ${K.JUMP.run} m at ${fps} a second`, Math.abs(r.top - K.JUMP.run) < 0.03, r.top.toFixed(3));
  check(`the body only ever goes forward through it at ${fps} a second`, !a.back && a.part > 0.85, a.part.toFixed(2));
}
{
  const low = fly({}, undefined, 60, (z) => z < 0.2), on = fly({}, (t) => (t > 0.15 ? 0.4 : 0)), wall = fly({}, (t) => (t > 0.05 ? 1.2 : 0));
  check('a head against something stops the rise', low.top <= 0.2 && low.z === 0, low.top.toFixed(2));
  check('something under your knees is landed on at its top', on.L && Math.abs(on.z - 0.4) < 1e-6, on.z.toFixed(2));
  check('something over them lifts you onto it', wall.L?.up === true);
  check('a dip goes down and comes back', K.landDip(1, 0) === 0 && K.landDip(1, 0.09) > 0.1 && K.landDip(1, K.JUMP.land) === 0);
}

// ── somebody else's, the sums ────────────────────────────────────────────────
{
  const { hopHeard, hopNow } = await import('../../client/game/js/panels/jump-seen.js');
  const { LEAP_LAND } = await import('../../client/game/js/panels/actor-jump.js');
  // the same arc as the jumper's own view flew, off every pair of heights a jump can join
  for (const [name, o, z0, z1] of [['standing', {}, 0, 0], ['running', { run: true }, 0, 0], ['indoors', { room: true }, 0, 0], ['up onto something', { run: true }, 0, 0.5], ['down off it', {}, 0.5, 0], ['walked off it', { fall: true }, 0.5, 0]]) {
    const J = o.fall ? K.jumpFall(z0, 0) : K.jumpOff(z0, 0, o); let t = 0, L = null, worst = 0;
    // (what they land on is only under them once they're over it: on the way down)
    while (!L && t < 3) { t += 1 / 240; L = K.jumpStep(J, t, J.v > 0 ? z0 : z1); if (!L) worst = Math.max(worst, Math.abs(K.hopAt({ ...o, z0, z1 }, t).z - J.z)); }
    const end = K.hopAt({ ...o, z0, z1 }, t + 0.02), late = K.hopAt({ ...o, z0, z1 }, t + 0.5);
    check(`seen ${name}: the arc is the one they flew`, worst < 0.01 && end.down != null && Math.abs(late.z - z1) < 1e-9, `${worst.toFixed(4)} m out, down ${end.down?.toFixed(3)} s after`);
  }
  const over = K.hopAt({ z0: 0, z1: 0.8 }, 2); check('and something higher than the arc is still stood on', Math.abs(over.z - 0.8) < 1e-9, over.z.toFixed(2));
  // a figure walking up to the spot at 1.4 m/s from `from` metres short of it, a jump heard at 0
  const watch = (from, hops, pace = 1.4, walking = true, lead = 0) => {
    const Q = new Map(); for (const h of hops) hopHeard(Q, 'p', { x: 0, y: 0, z0: 0, z1: 0, lead: 'L', ...h }, 0);
    const out = { start: null, end: null, top: 0, at: null, n: 0, back: false, clips: new Set() }; let was = 0, up = false;
    for (let t = 0; t < 9000; t += 16) {
      const x = Math.min(from < 0 ? -from : 1e9, -from + pace * t / 1000), q = hopNow(Q, 'p', t, (hx) => Math.abs(x - hx), { walking, lead });
      if (q?.clip) { if (out.start == null) { out.start = t; out.at = x; } if (!up) { up = true; out.n++; was = 0; } if (q.ph < was - 1e-9) { out.n++; } was = q.ph; out.top = Math.max(out.top, q.z); out.clips.add(q.clip); out.end = t; } else up = false;
    }
    return { ...out, left: Q.size };
  };
  const a = watch(1.4, [{ run: true }]);
  check('seen from a second behind, they jump at the spot they jumped from', a.start > 500 && Math.abs(a.at) <= 0.46, `${a.start} ms, ${a.at?.toFixed(2)} m off`);
  const run = watch(8, [{ run: true }], 5, true, 250);
  check('and at a run, started ahead, still at the spot', run.start > 1000 && Math.abs(run.at) <= 0.6, `${run.start} ms, ${run.at?.toFixed(2)} m off`);
  check('as high as they went', Math.abs(a.top - K.JUMP.run) < 0.01 && a.left === 0 && a.end - a.start < 1000, `${a.top.toFixed(2)} m over ${a.end - a.start} ms`);
  check('on the leg they led with', [...a.clips].join() === 'leapRun' && LEAP_LAND < 1);
  const still = watch(0, [{ lead: null }], 0, false); check('stood still, it is off both feet and at once', still.start === 0 && [...still.clips].join() === 'leap' && still.end > 600, `${still.start}..${still.end}`);
  const never = watch(4, [{}], 0); check('a figure that never gets there jumps anyway', never.start > 1000 && never.start < 2500, `${never.start} ms`);
  const lots = watch(0, [{}, {}, {}, {}, {}], 0); check('a run of them is played one at a time, and the oldest of too many dropped', lots.n === 3 && lots.left === 0, `${lots.n}`);
}

// ── the view ─────────────────────────────────────────────────────────────────
await installSeatDom(['freelook-']);
const makeEl = globalThis.document.createElement.bind(globalThis.document), none = () => null, no = () => false;
globalThis.document.createElement = (t) => (String(t).toLowerCase() === 'canvas' ? makeEl(t)
  : Object.assign(fakeEl(String(t).toUpperCase()), { remove() {}, append() {}, prepend() {}, insertBefore() {}, replaceWith() {}, contains: no, closest: none, matches: no, toggleAttribute() {}, removeAttribute() {}, hasAttribute: no }));
let T = 1000;
Object.defineProperty(globalThis, 'performance', { value: { now: () => T, timeOrigin: 0, mark() {}, measure() {} }, configurable: true, writable: true });
const heard = { keydown: new Set(), keyup: new Set() };
globalThis.window.addEventListener = (t, fn) => heard[t]?.add(fn);
globalThis.window.removeEventListener = (t, fn) => heard[t]?.delete(fn);
console.warn = () => {};

const W = await import('../../client/game/js/panels/windshield.js');
const FL = await import('../../client/game/js/panels/freelook-view.js');
const BG = await import('../../client/shared/building-graph.js');
const RL = await import('../../client/shared/room-layout.js');
const { FT_M } = await import('../../client/shared/world-scale.js');
W.RENDER_TUNE.gl = 0; W.RENDER_TUNE.glFloor = 0;
await FL.loadWindshield();

const ROOT = new URL('../../', import.meta.url), M = 0.09 / 1.6, RAD = 18, bare = { kind: 'air' };
const world = JSON.parse(readFileSync(new URL('client/game/flightsim-world.json', ROOT), 'utf8'));
const windowAt = (gx, gy) => Array.from({ length: 2 * RAD + 1 }, (_, j) => Array.from({ length: 2 * RAD + 1 }, (_, i) => world.cells[(gx + i - RAD) + ',' + (gy + j - RAD)] || bare));
const sky = { hour: 12, weather: 'clear', wind: 4, moon: 0.5, field: null }, mount = fakeEl();
const st = () => globalThis.window.__freeLook();
const eye = () => { const s = st(), v = s.freeCam.view(); return [s.gx + v.x, s.gy + v.y, v.z / M]; };
const key = (k, down = true, shift = false) => { const e = { key: k, code: k === ' ' ? 'Space' : k === 'shift' ? 'ShiftLeft' : 'Key' + k.toUpperCase(), type: down ? 'keydown' : 'keyup', ctrlKey: false, metaKey: false, altKey: false, shiftKey: shift, repeat: false, target: null, stopped: false, preventDefault() { this.stopped = true; }, stopPropagation() {}, stopImmediatePropagation() {} }; for (const fn of [...heard[e.type]]) fn(e); return e.stopped; };
const tick = (k = 1) => { for (let i = 0; i < k; i++) { T += 1000 / 60; frameStep(T); } };
const open = (gx, gy, extra = {}) => { if (st()) FL.closeFreelook(); FL.openFreelook({ mount, gx, gy, map: windowAt(gx, gy), sky, doors: [], onMove() {}, onExit() {}, onRecenter() {}, stand: { foot: true, x: 0, y: 0, yaw: 0, leash: 0, label: 'S', step: { gx, gy } }, ...extra }); tick(4); };
const put = (p, yaw) => { const s = st(), v = s.freeCam.view(); s.freeCam.rebase(p[0] - (s.gx + v.x), p[1] - (s.gy + v.y)); s.freeCam.aimAt(yaw, 0); s.freeCam.releaseAll(); Object.assign(s.foot, { air: null, perch: 0, landed: null, lift: 0, shift: false, pending: null }); s.freeCam.setAir(null); s.foot.tile = { gx: Math.round(p[0]), gy: Math.round(p[1]) }; s.foot.server = { ...s.foot.tile }; tick(20); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) / M;
// press Space (with whatever's held) and fly to the ground
function jump(max = 120) {
  const a = eye(); key(' ', true, st().foot.shift); key(' ', false, st().foot.shift);
  let top = a[2], k = 0, clips = new Set(), most = 0, last = a;
  tick();
  if (!st().foot.air) return { went: false, from: a, to: eye(), top: 0, s: 0, along: 0, clips, most };
  while (st().foot.air && k < max) { clips.add(st().foot.air.clip); tick(); k++; const e = eye(); top = Math.max(top, e[2]); most = Math.max(most, Math.abs(e[2] - last[2])); last = e; }
  return { went: true, from: a, to: eye(), top: top - a[2], s: k / 60, along: dist(a, eye()), clips, most };
}

// open ground: a road with nothing standing near it, four tiles each way
const cell = (x, y) => world.cells[x + ',' + y];
const clear = (x, y) => { const s = st(); for (let j = -3; j <= 1; j++) { if (W.groundObstructionAt(x, y + j, cell(x, y + j) || bare, x, y + j, 0.2, 0.011, null, 0.015) > 0) return false; for (let i = -40; i <= 40; i++) if (W.streetKitFootAt(s.map, s.gx, s.gy, x, y + j + i / 80, 0.016)?.belt) return false; } return true; };
const roads = Object.entries(world.cells).filter(([, c]) => c && !c.bt && !c.mark && /road|street|grass|plain|scrub|dirt|waste/.test(`${c.kind} ${c.biome || ''}`)).map(([k]) => k.split(',').map(Number));
let spot = null;
for (let i = 0; i < roads.length && !spot; i += 37) { const [x, y] = roads[i]; if ([-4, -3, -2, -1, 0, 1].every((j) => { const c = cell(x, y + j); return c && !c.bt && !c.mark && c.biome !== 'water' && c.kind !== 'water'; })) { open(x, y); if (clear(x, y)) spot = [x, y]; } }
if (!spot) { console.log('✗ foot-jump: no open ground found in the world file to jump on'); process.exit(1); }
if (VERB) console.log(`jumping at ${spot} (${roads.length} tiles to choose from)`);

{
  put([...spot], 0);
  const base = eye()[2], a = jump();
  check('Space leaves the ground', a.went);
  check('a standing jump is half a metre', Math.abs(a.top - K.JUMP.stand) < 0.04, a.top.toFixed(2));
  check('and is over in about half a second', a.s > 0.45 && a.s < 0.7, a.s.toFixed(2) + ' s');
  check('and goes nowhere', a.along < 0.01, a.along.toFixed(3));
  tick(40);
  check('and puts you back at the height you left', Math.abs(eye()[2] - base) < 1e-6, `${(eye()[2] - base).toFixed(4)}`);
  check('the press is taken, up and down, so no button gets it', key(' ') && key(' ', false)); tick(80);

  key('w'); tick(40); const w = jump(); key('w', false);
  check('a walking jump carries its walk', w.along > 0.75 && w.along < 1.3, w.along.toFixed(2) + ' m');
  check('leading with a leg', [...w.clips].every((c) => /^leapRun/.test(c)), [...w.clips].join());

  put([spot[0], spot[1] + 0.4], 0); st().foot.shift = true; key('shift', true, true); key('w', true, true); tick(40);
  const pace0 = st().freeCam.pace(), r = jump(), pace1 = st().freeCam.pace(); tick(); const pace2 = st().freeCam.pace();
  check('a running jump goes higher', r.top > a.top + 0.05, r.top.toFixed(2));
  check('and much further', r.along > w.along * 2, `${r.along.toFixed(2)} m against ${w.along.toFixed(2)}`);
  check('a little faster than the run', pace1 > pace0 * 1.05 && pace1 < pace0 * (K.JUMP.boost + 0.01), `${(pace1 / pace0).toFixed(2)}`);
  check('and you land running at your own pace', Math.abs(pace2 - pace0) < pace0 * 0.02, `${(pace2 / pace0).toFixed(2)}`);
  let far = 0; for (let i = 0; i < 4; i++) { jump(); far = Math.max(far, st().freeCam.pace()); }
  check('a string of jumps gets no faster', far < pace0 * (K.JUMP.boost + 0.02), (far / pace0).toFixed(2));
  key('w', false, true); key('shift', false);

  // let go of everything in the air: the run goes on
  put([spot[0], spot[1] + 0.4], 0); key('shift', true, true); key('w', true, true); tick(40);
  key(' ', true, true); tick(3); key('w', false, true); key('shift', false); const x0 = eye(); let k = 0; while (st().foot.air && k++ < 90) tick();
  check('letting go in the air doesn\'t stop you there', dist(x0, eye()) > 1.5, dist(x0, eye()).toFixed(2) + ' m');
  const x1 = eye(); tick(20); check('but you stop when you land', dist(x1, eye()) < 0.05);

  // a second press while still up is the next jump, if it was near enough to the ground
  put([...spot], 0); key(' '); key(' ', false); tick(); let up = 0; while (st().foot.air && up < 60) { up++; tick(); if (st().foot.air && up === 29) { key(' '); key(' ', false); } }
  tick(2); check('a press just before you land is kept', !!st().foot.air, `landed after ${up} frames`); tick(80);
  put([...spot], 0); key(' '); key(' ', false); tick(6); key(' '); key(' ', false); let ups = 0; while (st().foot.air && ups++ < 60) tick(); tick(3);
  check('and one near the top isn\'t', !st().foot.air); tick(40);

  // a frame that takes a third of a second after the press (a street loading) still jumps
  put([...spot], 0); key(' '); key(' ', false); T += 320; tick(); check('a press is kept through a slow frame', !!st().foot.air); tick(80);

  // crouched, it stands you up and goes
  put([...spot], 0); key('c'); key('c', false); tick(40); const cr = jump(); check('a jump from a crouch stands you up', cr.went && !st().foot.crouched); tick(40);

  // held by something else
  for (const [name, on, off] of [['held in a fight', (s) => { s.hold = { gx: s.gx, gy: s.gy }; }, (s) => { s.hold = null; }], ['dead', (s) => { s.fight = { ...(s.fight || {}), dead: true, at: T }; }, (s) => { s.fight = null; }]]) {
    put([...spot], 0); on(st()); const j = jump(); check(`no jump ${name}`, !j.went && Math.abs(eye()[2] - j.from[2]) < 0.01, `${(eye()[2] - j.from[2]).toFixed(3)}`);
    tick(12); off(st()); tick(20); check(`and it isn't kept for after`, !st().foot.air);
    // taken in the air, you come down by the easing and not in one frame
    key(' '); key(' ', false); tick(16); const up = eye()[2]; on(st()); let step = 0, last = up; for (let i = 0; i < 40; i++) { tick(); step = Math.max(step, Math.abs(eye()[2] - last)); last = eye()[2]; }
    check(`${name} in the air, you're put down`, up - j.from[2] > 0.3 && !st().foot.air && Math.abs(eye()[2] - j.from[2]) < 0.01 && step < 0.1, `from ${(up - j.from[2]).toFixed(2)} m, ${step.toFixed(3)} m a frame`); off(st()); tick(2);
  }

  // steps: none in the air, one down
  put([...spot], 0); key('w'); tick(60); const steps = () => st().foot.steps?.log.length ?? 0; let s0 = 0, inAir = 0; key(' '); key(' ', false); tick(); s0 = steps(); while (st().foot.air) { tick(); if (st().foot.air) inAir = steps() - s0; } tick(2); key('w', false);
  check('no footstep in the air', inAir === 0, `${inAir}`); check('and one coming down', st().foot.steps.log.at(-1)?.gait === 'land' || st().foot.steps.log.at(-2)?.gait === 'land', JSON.stringify(st().foot.steps?.log.at(-1)));
}

// ── what you tell the people near you ────────────────────────────────────────
{
  const sent = async () => { for (let i = 0; i < 4; i++) await new Promise((q) => setImmediate(q)); };
  const heardBy = async (fn) => { await sent(); globalThis.__raw = []; await fn(); await sent(); const l = globalThis.__raw; globalThis.__raw = null; return l; };
  const hopsOf = (l) => l.filter((m) => m.type === 'foot_jump');
  put([...spot], 0); tick(80); const from = eye(), one = hopsOf(await heardBy(() => jump()));
  check('a jump is told once, from where you left the ground', one.length === 1 && Math.hypot(one[0].x - from[0], one[0].y - from[1]) < 0.01 && one[0].lead === null && !one[0].run && !one[0].z0 && !one[0].z1, JSON.stringify(one));
  put([spot[0], spot[1] + 0.4], 0); key('shift', true, true); key('w', true, true); tick(40); const run = hopsOf(await heardBy(() => jump())); key('w', false, true); key('shift', false); tick(40);
  check("a run's says it's a run and which leg", run.length === 1 && run[0].run === true && /^[LR]$/.test(run[0].lead), JSON.stringify(run));
  put([...spot], 0); const cut = hopsOf(await heardBy(() => { key(' '); key(' ', false); tick(10); st().hold = { gx: st().gx, gy: st().gy }; tick(30); })); st().hold = null; tick(20);
  check("one that's cut short isn't told", !cut.length, JSON.stringify(cut));
  put([...spot], 0); st().foot.posSent = null; const pos = (await heardBy(() => tick(60 * 9))).filter((m) => m.type === 'foot_pos');
  check('stood still, you go on saying where you are', pos.length >= 3 && pos.length <= 5, `${pos.length} in 9 s`);
  // another player's, heard: only a numbered record for the renderer, let go of in the end
  FL.freelookHop({ type: 'foot_jump', t: 'abc', x: spot[0], y: spot[1], z0: 0, z1: 0, lead: 'R', run: true }); FL.freelookHop({ type: 'foot_jump', t: 'abc', x: spot[0], y: spot[1], z0: 0, z1: 0 });
  const [h1, h2] = st().hops; tick(); check("another player's goes to the renderer, numbered", h2.n === h1.n + 1 && globalThis.__lastView?.hops?.length === 2, JSON.stringify(st().hops));
}

// ── things in the way ────────────────────────────────────────────────────────
// low mass beside open ground, off the map: straight up to it on foot it holds you, and a run and a jump puts you on it
{
  const found = [], seen = new Set();
  for (const [k, c] of Object.entries(world.cells)) {
    if (found.length >= 6) break;
    if (!c?.bt || seen.has(c.bt)) continue;
    const [x, y] = k.split(',').map(Number);
    for (const [ex, ey] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      const o = cell(x + ex, y + ey); if (!o || o.bt || o.mark || o.biome === 'water' || o.kind === 'water') continue;
      let hit = null;
      for (let a = -0.4; a <= 0.4 && !hit; a += 0.04) {
        // from the open tile's middle in toward the building: the first mass met, and whether it's low all the way over a stride
        for (let d = 0.5; d > 0.2; d -= 0.01) {
          const at = (q) => W.groundObstructionAt(x, y, c, x + ex * q + ey * a, y + ey * q + ex * a, 0.1, 0.011, null, 0.015);
          const t = at(d); if (!(t > 0)) continue;
          if (t / M > 0.35 && t / M < 0.75 && [0.02, 0.04].every((b) => Math.abs(at(d - b) - t) < 1e-6)) hit = { a, d, t };
          break;
        }
      }
      if (hit) { found.push({ x, y, ex, ey, bt: c.bt, ...hit }); seen.add(c.bt); break; }
    }
  }
  check('low things to jump onto are found on the map', found.length >= 2, `${found.length}`);
  let on = 0, fell = 0; const said = [];
  for (const q of found) {
    const p = (d) => [q.x + q.ex * d + q.ey * q.a, q.y + q.ey * d + q.ex * q.a], yaw = Math.atan2(-q.ex, q.ey) * 180 / Math.PI;
    open(q.x + q.ex, q.y + q.ey); put(p(q.d + 1.1 * M), yaw);
    const base = eye()[2], h = q.t / M;
    key('w'); tick(60); const stopped = (Math.abs(eye()[0] - q.x) + Math.abs(eye()[1] - q.y)), wasHeld = eye()[2] - base < 0.1; key('w', false);
    put(p(q.d + 1.0 * M), yaw); key('w'); tick(6); key(' '); key(' ', false); let i = 0, top = 0;
    while (i++ < 60 && !(st().foot.perch > 0 && !st().foot.air)) tick();
    key('w', false); tick(30);
    const up = eye()[2] - base, held = st().foot.perch > 0 && Math.abs(up - h) < 0.1; void stopped; void top;
    if (held) { on++;
      // still there after standing on it a second; walked back off it, down
      tick(60); const stays = st().foot.perch > 0; st().freeCam.aimAt(yaw + 180, 0); key('w'); let air = false, j = 0; while (j++ < 120 && (st().foot.perch > 0 || st().foot.air)) { tick(); air ||= !!st().foot.air?.fall; } key('w', false); tick(40);
      if (stays && air && Math.abs(eye()[2] - base) < 0.25) fell++; else said.push(`${q.bt}: ${stays ? '' : 'slid off, '}${air ? '' : 'no fall, '}${(eye()[2] - base).toFixed(2)} m up after`);
    } else said.push(`${q.bt} (${h.toFixed(2)} m): ${wasHeld ? '' : 'walked up it, '}ended ${up.toFixed(2)} m up`);
  }
  check('jumped onto and stood on', on >= Math.min(2, found.length), `${on} of ${found.length}. ${said.join('; ')}`);
  check('and walked off with a fall', fell === on, `${fell} of ${on}. ${said.join('; ')}`);

  // a wall: every building beside open ground, a spread of them, run and jumped at from outside and never entered
  const walls = []; for (const [k, c] of Object.entries(world.cells)) { if (!c?.bt || !W.buildingHeightZ) continue; const [x, y] = k.split(',').map(Number); if ((x * 7 + y * 13) % 11) continue; const o = cell(x, y + 1); if (o && !o.bt && !o.mark && o.biome !== 'water' && o.kind !== 'water') walls.push([x, y]); if (walls.length >= 24) break; }
  let through = [], high = 0, met = 0;
  for (const [x, y] of walls) {
    open(x, y + 1); put([x + 0.1, y + 0.56], 0); const s = st(); s.foot.doors = []; const base = eye()[2]; key('shift', true, true); key('w', true, true);
    let was = eye(), stuck = 0;
    for (let i = 0; i < 100; i++) { if (i % 12 === 0) { key(' ', true, true); key(' ', false, true); } tick(); const e = eye(); if (dist(e, was) < 0.01) stuck++; was = e; const z = e[2] * M; high = Math.max(high, e[2] - base);
      const c = cell(x, y), top = Math.round(e[0]) === x && Math.round(e[1]) === y ? W.groundObstructionAt(x, y, c, e[0], e[1], z, Math.max(0.011, (e[2] - 1.6 + K.JUMP.tuck + 0.02) * M), null, 0) : 0;
      if (top > 0 && !W.parkTopAt?.(x, y, c, e[0], e[1], 0.2)) { through.push(`${c.bt} at ${x},${y}, ${(top / M).toFixed(2)} m of it with your feet at ${(e[2] - 1.6).toFixed(2)}`); break; } }
    if (stuck > 5) met++;
    key('w', false, true); key('shift', false);
  }
  check('a wall run and jumped at is still a wall', !through.length, `${walls.length} tried. ${through.join('; ')}`);
  check('and it was met', met >= walls.length / 3, `${met} of ${walls.length} stopped you dead`);
  check('and nobody gets up to a roof', high < K.JUMP.perch + K.JUMP.run + 0.5, high.toFixed(2) + ' m');
}

// ── indoors ──────────────────────────────────────────────────────────────────
{
  const readDir = (d) => readdirSync(new URL(`content/${d}/`, ROOT)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(new URL(`content/${d}/${f}`, ROOT), 'utf8')));
  const zones = new Map(readDir('zones').map((z) => [z.id, z])), maps = readDir('maps'), specOf = (id) => { const z = zones.get(id); return z ? BG.zoneSpecOf(zones, z) : null; };
  const BEAR = { north: 0, east: 90, south: 180, west: 270 }, V = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
  const mapRow = new Map(maps.map((m) => [m.id, m])); let tried = 0;
  for (const bld of new Set(BG.walkPlans({ zones, maps, specOf: (z) => BG.zoneSpecOf(zones, z) }).values())) {
    if (tried >= 5) break;
    const entry = bld.b.entry, z = zones.get(entry), own = mapRow.get(z?.map_id)?.parent_zone_id, f = zones.get(own), edge = String(f?.flags?.entrance || '').toLowerCase();
    if (!f || !V[edge] || f.map_id !== 'map_world' || !Number.isFinite(f.grid_x)) continue;
    const spec = BG.buildingView(bld, entry, specOf(entry), { specOf }).spec, R = bld.plan.rooms[entry], e = BG.placeFrom(bld.plan, entry, entry);
    if (!R || !e || spec.void) continue;
    const E = V[edge], gx = f.grid_x + E[0], gy = f.grid_y + E[1];
    open(gx, gy, { interiors: [{ tile: { x: f.grid_x, y: f.grid_y }, rooms: [{ zone: entry, spec, pieces: [], frame: { entry: e.at, front: R.face, side: BEAR[edge], floor: R.floor, face: R.face, door: BG.streetDoorAt(bld.plan, entry) } }] }] });
    const s = st(), room = (s.interiors || []).find((q) => q.zone === entry); if (!room?.M) continue;
    if (!FL.freelookTakeRoom({ type: 'room_view', zone: entry, via: f.id, pieces: [], locks: [], people: [] }, null)) continue;
    let k = 0; while (k++ < 120 && (!st().inside || st().inside.glide)) tick(); if (!st().inside) continue; tick(30);
    tried++;
    const L = st().inside.room.L, base = eye()[2], spot0 = eye(), a = jump(), roof = L.h;
    check(`${bld.b.name}: a jump indoors is a hop`, a.went && a.top <= K.JUMP.room + 0.01 && a.top > 0.05, `${a.top.toFixed(2)} m`);
    check(`${bld.b.name}: under the ceiling`, 1.6 + a.top < roof, `${(1.6 + a.top).toFixed(2)} m of ${roof?.toFixed(2)}`);
    tick(40); check(`${bld.b.name}: back on the floor`, Math.abs(eye()[2] - base) < 0.01 && dist(spot0, eye()) < 0.02, `${(eye()[2] - base).toFixed(3)}`);
    // somebody else in the room jumps: off the floor by the same height, and back on it, in the room's own units
    {
      const I = st().inside, per = L.spec?.unit === 'ft' ? 1 / FT_M : 1, body = { id: 'other', pose: 'stand', clip: 'idle', at: [0.2, 1] }; I.you = 'me';
      FL.freelookHop({ type: 'foot_jump', zone: entry, who: 'me', at: [0, 1] }); const mine = !I.hops?.size;
      FL.freelookHop({ type: 'foot_jump', zone: 'zone_elsewhere', who: 'other', at: [0.2, 1] }); const else_ = !I.hops?.size;
      FL.freelookHop({ type: 'foot_jump', zone: entry, who: 'other', at: [0.2, 1], lead: null });
      let top = 0, end = null, clip = null; for (let t = 0; t < 1500; t += 16) { const b = FL._hopBody(I, L, body, T + t); if (b !== body) { top = Math.max(top, b.lift / per); clip = b.clip; end = b.lift; } }
      check(`${bld.b.name}: somebody else's jump lifts their body`, mine && else_ && Math.abs(top - K.JUMP.room) < 0.01 && clip === 'leap' && end === 0 && !I.hops.size, `${top.toFixed(2)} m, ${clip}`);
    }
    st().inside.sat = { z: eye()[2] * M, body: null }; const sat = jump(); check(`${bld.b.name}: not sat down`, !sat.went); st().inside.sat = null; st().foot.jumpAsk = 0; tick(2);
    // walked into every wall with a jump: still in the room or through one of its doorways, never in a wall
    key('w'); let bad = 0; for (let i = 0; i < 240; i++) { if (i % 60 === 0) st().freeCam.aimAt(i * 1.5 + 20, 0); if (i % 20 === 0) { key(' '); key(' ', false); } tick(); if (!st().inside) break; } key('w', false); tick(40);
    if (st().inside) { const r = st().inside.room; const v = st().freeCam.view(); const w = (u, q) => { const p = r.L.world(u, q, 0), m = r.M; return [r.gx + m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], r.gy + m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]]; }; const o = w(0, 0), U = w(1, 0), Q = w(0, 1), dx = st().gx + v.x - o[0], dy = st().gy + v.y - o[1], ax = U[0] - o[0], ay = U[1] - o[1], bx = Q[0] - o[0], by = Q[1] - o[1], det = ax * by - ay * bx; if (!RL.roomFree(r.L, (dx * by - dy * bx) / det, (ax * dy - ay * dx) / det)) bad++; }
    check(`${bld.b.name}: jumping about leaves you on clear floor`, !bad);
  }
  check('rooms to jump in are found in content/', tried >= 3, `${tried}`);
}

if (st()) FL.closeFreelook();
if (fails.length) { console.log(`✗ foot-jump: ${fails.length} of ${n} failed\n  ` + fails.join('\n  ')); process.exit(1); }
console.log(`✓ foot-jump: ${n} checks`);
process.exit(0);
