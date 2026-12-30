// helm-room: the helm you stand at in the Echelon's bridge does what it says (docs/systems-helm.md "The helm in the room").
//
//   node scripts/client/helm-room.mjs [--table]
//
// client/shared/helm-console.js is the one table of the console. This lays the real bridge out from content/, works the
// page's own helm (panels/room-helm.js) from where you stand, sends its orders through the server's own wheel
// (plugins/yacht/wheel.js) to its own ship (plugins/yacht/ship.js), and reads what comes back. It fails if a control
// does nothing, does the wrong thing, can't be pressed where it's drawn, isn't drawn where the table says, if a display
// repaints with nothing new to show, or if the room moves on the picture when she rolls (glass/ship-lean.js).
import '../shapes/dom-stub.mjs';
import fs from 'node:fs';

const ROOT = new URL('../../', import.meta.url), table = process.argv.includes('--table');
let n = 0; const bad = [];
const check = (name, ok, why = '') => { n++; if (!ok) bad.push(name); if (table || !ok) console.log(`  ${ok ? '✓' : '✗'} ${name}${why !== '' ? ': ' + why : ''}`); };
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, ROOT), 'utf8'));

// one clock for the server's ship and the page's, and the server's timers on it (wheel.js waits out its gap on one)
let clock = 1_800_000_000_000; const real = Date.now; Date.now = () => clock;
const due = new Map(); let timerNo = 0;
globalThis.setTimeout = (fn, ms = 0) => { const id = ++timerNo; due.set(id, { fn, at: clock + ms }); return { id, unref() {} }; };
globalThis.clearTimeout = (t) => { due.delete(t?.id); };
const ring = () => { for (const [id, t] of due) if (t.at <= clock) { due.delete(id); t.fn(); } };

const C = await import('../../client/shared/helm-console.js');
const RL = await import('../../client/shared/room-layout.js');
const G = await import('../../client/game/js/panels/gl/room-helm.js');
const S = await import('../../client/game/js/panels/glass/ships.js');
const { createRoomHelm, standing, lines } = await import('../../client/game/js/panels/room-helm.js');
const { createHelmScreens } = await import('../../client/game/js/panels/helm-screens.js');
const { createShip } = await import('../../plugins/yacht/ship.js');
const { createWheel, cleanHands } = await import('../../plugins/yacht/wheel.js');

// ── the bridge, as content has it ──
const zone = read('content/zones/zone_echelon_bridge.json');
const rows = fs.readdirSync(new URL('content/furniture/', ROOT)).filter((f) => f.includes('echelon_bridge')).map((f) => read('content/furniture/' + f)).filter((r) => r.zone_id === zone.id);
const spec = RL.roomSpecOf(zone.flags, false), laid = RL.layRows(rows, spec, {}), L = RL.roomLayout(spec, laid.pieces || laid);
const p = L.placed.find((q) => q.form === 'shiphelm');
check('the bridge has a helm in it', !!p);
if (!p) { console.log('helm-room: nothing to check'); process.exit(1); }

const len = (a) => Math.hypot(...a), sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const EYE = [0, C.HELM.eye, C.HELM.stand];
{
  const [u, v] = C.helmAt(p, [0, 0, C.HELM.stand]);
  check('where you stand is inside the room', Math.abs(u) < L.w / 2 - 0.4 && v > 0.4 && v < L.d - 0.4, `${u.toFixed(2)}, ${v.toFixed(2)}`);
  check('…and clear of the console', C.helmBoxes().every(([a0, a1, c0, c1]) => !(0 > a0 - 0.25 && 0 < a1 + 0.25 && C.HELM.stand > c0 - 0.25 && C.HELM.stand < c1 + 0.25)));
  const chairs = L.placed.filter((q) => q.form === 'helmchair');
  check('…and of the chairs', chairs.every((q) => Math.hypot(q.u - u, q.v - v) > 0.75), chairs.map((q) => Math.hypot(q.u - u, q.v - v).toFixed(2)).join(' '));
  check('the console faces you, and the bow', C.helmAt(p, [0, 0, -1], true)[1] < -0.99);
}

// ── the picture from the wheel: a plain lens, looking down at the console a little as the page has you ──
// (the walk's own lens, wider across than up: windshield.js viewLatFocal and viewFocal)
const W = 1280, H = 720, PITCH = -0.2, FX = W / 2 / 1.15, FY = W * 560 / 1200 * 0.55;
const project = (q) => {
  const [a, y, c] = sub(q, EYE), sp = Math.sin(PITCH), cp = Math.cos(PITCH), f = -c * cp + y * sp, up = y * cp + c * sp;
  return f > 0.05 ? { x: 0.5 + a / f * FX / W, y: 0.5 - up / f * FY / H } : null;
};

// ── the table ──
const controls = C.helmControls(), byId = new Map(controls.map((c) => [c.id, c]));
check('every control has its own name', byId.size === controls.length, `${byId.size} of ${controls.length}`);
check('…a line saying what it does', controls.every((c) => c.tip?.length > 4));
check('…and is within your reach', controls.every((c) => len(sub(c.at, [0, 1.25, C.HELM.stand])) < 1.35), Math.max(...controls.map((c) => len(sub(c.at, [0, 1.25, C.HELM.stand])))).toFixed(2) + ' m');
for (let i = -C.NOTCHES; i <= C.NOTCHES; i++) if (C.notchOf(C.valueOf(i)) !== i) check('a notch is the notch it says', false, i);
check('every bell can be said', C.BELLS.slice(1).every((b) => C.notchOf(C.bellFrom(b.label.toLowerCase() + ' ahead')) === b.n && C.notchOf(C.bellFrom(b.label.toLowerCase() + ' astern')) === -b.n) && C.bellFrom('stop') === 0);
for (const [keys, words] of C.HINTS) for (const k of keys.split(' ')) if (!C.HANDS[k === 'SPACE' ? ' ' : k.toLowerCase()]) check('every key on the strip does something', false, k + ' ' + words);
for (const q of C.KEYS) check(`the ${q.label} key's done from the keyboard too`, Object.values(C.HANDS).some((h) => h.act === q.id));

{ // the last bell astern is on the drum's near side: its letters have to be over the desk, or it reads as half a word
  const F = C.helmFace(0, 'work'), g = (C.bellAngle(-C.NOTCHES) + 3.5) * Math.PI / 180, t = C.TELEGRAPHS[0].at;
  const low = dot(sub([t[0], t[1] + Math.cos(g) * C.LEVER.drum, t[2] + Math.sin(g) * C.LEVER.drum], F.o), F.n);
  check('every bell on the drum stands clear of the desk', low > 0.01, (low * 1000).toFixed(0) + ' mm');
}

// ── what's drawn is where the table says, and it moves ──
{
  const at0 = { rud: 0, port: 0, stbd: 0, thr: 0, lamps: {} }, SZ = 12;
  const pts = (show) => { const b = G.helmBatch(L, p, show), o = []; for (let i = 0; i < b.n; i++) o.push([b.data[i * SZ], b.data[i * SZ + 1], b.data[i * SZ + 2]]); return o; };
  const near = (P, q, r) => { const w = L.world(...C.helmAt(p, q)); return P.some((v) => len(sub(v, w)) < r); };
  const rest = pts(at0);
  check('what moves is drawn, whole', rest.length > 1000 && rest.every((v) => v.every(Number.isFinite)), rest.length + ' points');
  for (const t of C.TELEGRAPHS) for (const k of [-C.NOTCHES, -1, 0, 2, C.NOTCHES]) check(`the ${t.label} lever stands at ${C.bellName(C.valueOf(k))}`, near(pts({ ...at0, [t.id]: C.valueOf(k) }), C.leverAt(t, C.valueOf(k)), 0.03));
  check('the thruster lever leans the way you push it', near(pts({ ...at0, thr: 1 }), C.thrusterAt(1), 0.03) && near(pts({ ...at0, thr: -1 }), C.thrusterAt(-1), 0.03));
  const moved = (a, b) => a.reduce((s, v, i) => s + (len(sub(v, b[i] || v)) > 0.01 ? 1 : 0), 0);
  check('the wheel goes round with the rudder', moved(rest, pts({ ...at0, rud: 20 })) > 300);
  const scr = G.helmScreens(L, p), eye = L.world(...C.helmAt(p, EYE));
  check('the five displays face you', scr.length === C.SCREENS.length && scr.every((q) => { const m = [0, 1, 2].map((i) => q.quad.reduce((s, v) => s + v[i], 0) / 4), d = sub(eye, m); return dot(d, q.n) / len(d) > 0.55; }),
    scr.map((q) => { const m = [0, 1, 2].map((i) => q.quad.reduce((s, v) => s + v[i], 0) / 4), d = sub(eye, m); return q.id + ' ' + (dot(d, q.n) / len(d)).toFixed(2); }).join(', '));
}

// ── the page's helm, the server's wheel and its ship, joined up ──
const ID = 'zone_echelon_exterior', said = []; let bells = 0, left = 0, raws = [];
let letGo = null, moved = 0, no = null;
const ship = createShip({ id: ID, isWater: () => true, now: () => clock, timers: false, on: { knot: (k) => S.takeKnot({ ...k, ...(k.still ? {} : { sn: clock }) }, clock) } });
const wheel = createWheel({ ship: () => ship, may: () => no, castOff: () => { moved++; }, changed: () => {}, letGo: (r) => { letGo = r; }, now: () => clock });
ship.place(100, 100, 90);
S.takeKnot(ship.knot, clock);
const me = { id: 'a', handle: 'Cyd' }, them = { id: 'b', handle: 'Somebody' };
const ui = createRoomHelm({ ship: ID, host: null, project, send: (c) => said.push(c), sound: () => { bells++; }, leave: () => { left++; }, raw: (m) => { raws.push({ ...m, t: clock }); if (wheel.has('a')) wheel.hands(me, m); } });
ui.place(L, p);
const map = Array.from({ length: 41 }, () => Array.from({ length: 41 }, () => ({ biome: 'water' })));
const plot = { contacts: [], way: null, wheel: null };
// (she's stepped as often as the server steps her, so orders land between two of her steps as they do in the game)
const run = (ms) => { for (let t = 0; t < ms; t += 20) { clock += 20; ring(); if (clock % 200 === 0) ship.tick(); ui.tick(clock, { map, gx: 100, gy: 100, plot }); } };
const pressAt = (id) => { const q = project(byId.get(id).at); return q ? ui.press(q.x, q.y, W, H) : false; };
const key = (k, down) => ui.key({ repeat: false }, k, down);

check('an empty bridge still shows her', (run(400), !!ui.batch && ui.decals.length === 5));
wheel.take(me); ui.take(); run(200);

// every control, pressed where it is on the picture
for (const c of controls) {
  const q = project(c.at), hit = q && ui.hover(q.x, q.y, W, H);
  check(`${c.id} is under the pointer where it's drawn`, q && q.x > 0 && q.x < 1 && q.y > 0 && q.y < 1 && hit?.id === c.id, hit?.id || 'nothing');
}
const SAYS = { gangway: 'dock', berth: 'helm berth', horn: 'helm horn', auto: 'helm auto', stop: 'helm stop' };
for (const [id, cmd] of Object.entries(SAYS)) { said.length = 0; pressAt(id); check(`${id} asks for \`${cmd}\``, said.length === 1 && said[0] === cmd, said.join(' ')); }
said.length = 0; pressAt('chase'); check('chase lets go and asks for the view from astern', said[0] === 'helm chase' && !ui.held); ui.take(); run(60);

for (const t of C.TELEGRAPHS) for (const k of [2, -3, 0]) {
  pressAt(`${t.id}:${k}`); run(400);
  check(`the ${t.label} lever pressed at ${C.bellName(C.valueOf(k))} is what she's asked for`, Math.abs(ship.knot.o[t.id] - C.valueOf(k)) < 0.002, ship.knot.o[t.id]);
}
check('…and every ring sounds the bell once', bells >= 6, bells);
pressAt('wheel-stbd'); pressAt('wheel-stbd'); run(400);
check('a click on the wheel is five degrees', ship.knot.o.rud === 2 * C.WHEEL.click, ship.knot.o.rud);
pressAt('wheel-mid'); run(400); check('…and its middle puts it amidships', ship.knot.o.rud === 0, ship.knot.o.rud);
pressAt('thr-port'); run(300); const pushed = ship.knot.o.thr; run(1500);
check('a click on the thruster is a push that stops by itself', pushed === -1 && ship.knot.o.thr === 0, `${pushed} then ${ship.knot.o.thr}`);

// the keyboard
key('w', true); key('w', false); key('w', true); key('w', false); run(300);
check('W twice rings both engines to slow ahead', C.notchOf(ship.knot.o.port) === 2 && C.notchOf(ship.knot.o.stbd) === 2, `${ship.knot.o.port} ${ship.knot.o.stbd}`);
check('…and the page agrees she was asked for both', Math.abs(S.shipKnot(ID).o.port - ship.knot.o.port) < 1e-6, `${S.shipKnot(ID).o.port} and ${ship.knot.o.port}`);
{ // two orders inside one of her steps: the page has to keep the second (it kept the first until 2026-12-29)
  const t0 = ship.knot.t; wheel.say(me, { port: C.valueOf(3), stbd: C.valueOf(3) }); wheel.say(me, { port: C.valueOf(1), stbd: C.valueOf(1) });
  const mine = S.shipKnot(ID); check('two orders in one breath: the page has the second', mine.t === ship.knot.t && ship.knot.n > 0 && C.notchOf(mine.o.port) === 1, JSON.stringify([t0, mine.t, ship.knot.n, mine.o.port]));
  wheel.say(me, { port: C.valueOf(2), stbd: C.valueOf(2) });
}
raws = []; key('d', true); run(1000); key('d', false); run(400);
const rud = ship.knot.o.rud;
check('D held a second puts the wheel over about 24 degrees', Math.abs(rud - C.WHEEL.rate) <= 2, rud);
check('…a few orders a second, not one a frame', raws.length > 4 && raws.length < 12 && raws.every((m, i) => !i || m.t - raws[i - 1].t >= 110), raws.length);
check('…and the last thing you asked for is what she gets', raws.at(-1).rud === rud, `${raws.at(-1).rud} and ${rud}`);
key('d', true); run(3000); key('d', false); run(300); check('the wheel stops at its stops', ship.knot.o.rud === C.WHEEL.max, ship.knot.o.rud);
key(' ', true); run(300);
{ const h0 = ship.state.hdg; run(60000); const s = ship.state; check('she makes way, and holds near enough straight amidships', s.u > 1.5 && Math.abs(s.hdg - h0) < 90, `${(s.u / 0.5144).toFixed(1)} kn`); }
run(2000); check('left alone, the levers show what she was told', !ui.hands && lines(standing(S.shipPose(ID), S.shipKnot(ID).o, null)) === 'Both engines slow ahead. Wheel amidships.', lines(standing(S.shipPose(ID), S.shipKnot(ID).o, null)));
ui.key({ repeat: false }, 'a', true); ui.release(); { const r0 = ship.knot.o.rud; run(500); check('the window losing the keyboard lets go of what was held down', Math.abs(ship.knot.o.rud - r0) <= 1, ship.knot.o.rud); }
check('a key with Ctrl isn\'t the helm\'s', ui.key({ ctrlKey: true }, 'w', true) === false && ui.key({}, 'j', true) === false);
key('f', true); check('F lets go', left === 1);

// ── one pair of hands ──
check('one person has the wheel at a time', wheel.take(them) === 'Cyd' && wheel.holder.id === 'a' && wheel.hands(them, { rud: 30 }) === false);
no = 'no'; check('…and nobody who isn\'t allowed the con', wheel.hands(me, { rud: 30 }) === false); no = null;
{ const q = cleanHands({ rud: 900, port: 'x', stbd: -7, thr: NaN }); check('hands are held to what a hand can do', q.rud === 35 && q.port === 0 && q.stbd === -1 && q.thr === 0, JSON.stringify(q)); }
ui.letGo(); wheel.drop('a'); run(200);
check('let go with way on her, she holds her heading', letGo && !letGo.stopping && Number.isFinite(ship.knot.o.hdg), JSON.stringify(ship.knot.o));
check('…and the wheel\'s anybody\'s', wheel.holder === null && wheel.take(them) === null);
wheel.drop('b');

// ── the displays paint when there's something new, and only then ──
{
  const scr = createHelmScreens(), still = { ...S.shipPose(ID), u: 0, v: 0, r: 0 }, d = { pose: still, orders: { rud: 0, port: 0, stbd: 0, thr: 0 }, way: null, dead: false, wheel: null, contacts: [], map, gx: 100, gy: 100 };
  const count = (ms, D) => { const c = {}; for (let t = 0; t < ms; t += 50) { clock += 50; for (const id of scr.tick(clock, D)) c[id] = (c[id] || 0) + 1; } return c; };
  const first = count(2000, d); check('all five come up', C.SCREENS.every((s) => first[s.id]), JSON.stringify(first));
  const idle = count(10000, d); check('…and lying still, nothing\'s painted again but the radar\'s sweep', Object.keys(idle).every((k) => k === 'radar'), JSON.stringify(idle));
  const way = count(4000, { ...d, pose: { ...still, u: 5, r: 0.02, hdg: (still.hdg + 30) % 360 } }); check('…under way the conning display is', way.conn > 0, JSON.stringify(way));
  const dead = count(1500, { ...d, dead: true }), deadAgain = count(3000, { ...d, dead: true }); check('…and a pulse blacks out all five, once', C.SCREENS.every((s) => dead[s.id] === 1) && !Object.keys(deadAgain).length, JSON.stringify([dead, deadAgain]));
}

// ── she rolls, and the room stays where it was on the picture ──
{
  const { leanWith, eyeAxes } = await import('../../client/game/js/panels/glass/ship-lean.js');
  const k = FX / FY, see = (cam, q) => { const d = sub(q, [cam.x, cam.y, cam.z]), A = eyeAxes(cam.yaw, cam.pitch), f = dot(d, A[2]), x = dot(d, A[0]) / f * FX, y = dot(d, A[1]) / f * FY, c = Math.cos(cam.roll || 0), s = Math.sin(cam.roll || 0); return [c * x - s * y, s * x + c * y, f]; };
  let worst = 0, tilt = 0, off = 0;
  for (let i = 0; i < 400; i++) {
    const r = (a) => (Math.sin(i * a) * 43758.5453 % 1), v = { x: r(1.1) * 0.2, y: r(2.3) * 0.2, z: 0.6, yaw: r(3.7) * 360, pitch: r(5.1) * 0.9, roll: i % 5 ? 0 : 0.1 };
    const o = { at: [r(1.9) * 0.3, r(2.9) * 0.3], heading: r(4.3) * 360, roll: r(6.1) * 0.12, pitch: r(7.7) * 0.12, k }, N = leanWith(v, o), A = eyeAxes(v.yaw, v.pitch);
    const q = [0, 1, 2].map((j) => [v.x, v.y, v.z][j] + A[2][j] * 0.2 + A[0][j] * r(8.3) * 0.2 + A[1][j] * r(9.1) * 0.2), a = see(v, q), b = see(N.cam, N.at(q));
    worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1]), Math.abs(a[2] - b[2]) * 100);
    const m = N.map, w = [0, 1, 2].map((j) => m[j] * q[0] + m[4 + j] * q[1] + m[8 + j] * q[2] + m[12 + j]); off = Math.max(off, len(sub(w, N.at(q))));
    if (!v.roll && Math.abs(v.pitch) < 0.05) tilt = Math.max(tilt, Math.abs(N.cam.roll));
  }
  check('she rolls and the room stays put on the picture', worst < 1e-6, worst.toExponential(1) + ' px');
  check('…the projection is told the same map', off < 1e-9, off.toExponential(1));
  check('…and it\'s the sea that tilts', tilt > 0.03, (tilt * 180 / Math.PI).toFixed(1) + ' degrees');
  const up = leanWith({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }, { at: [0, 0], heading: 0, roll: 0.05, pitch: 0, k }), bow = leanWith({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }, { at: [0, 0], heading: 0, roll: 0, pitch: 0.05, k });
  check('starboard rail up tips you to port, and bow up lifts your eyes', up.cam.roll < -0.04 && bow.cam.pitch > 0.04, `${up.cam.roll.toFixed(3)} ${bow.cam.pitch.toFixed(3)}`);
}

// ── and the small console on each bridge wing: the same helm, with no wheel ──
for (const side of ['port', 'starboard']) {
  const z = read(`content/zones/zone_echelon_wing_${side}.json`), own = [read(`content/furniture/furn_echelon_wing_${side}_console.json`)];
  const sp = RL.roomSpecOf(z.flags, false), got = RL.layRows(own, sp, {}), WL = RL.roomLayout(sp, got.pieces || got), q = WL.placed.find((x) => x.form === 'helmwing'), K = C.CONSOLES.helmwing;
  check(`the ${side} wing has its console`, !!q); if (!q) continue;
  const [u, v] = C.helmAt(q, [0, 0, C.HELM.stand]), fwd = WL.world(...C.helmAt(q, [0, 0, -1], true)), o = WL.world(0, 0, 0);
  check('…and you stand on the deck, clear of it', RL.roomFree(WL, u, v), `${u.toFixed(2)}, ${v.toFixed(2)}`);
  // the room's front wall is the inboard one (its `face`), so the bow is along the deck: to port or starboard of the way in
  const b = (z.flags.room.face * Math.PI) / 180, bow = [Math.cos(b), 0, Math.sin(b)].map((x) => Math.round(x)), d = [fwd[0] - o[0], 0, fwd[2] - o[2]];
  check('…facing the bow, along the deck', Math.abs(Math.abs(d[0]) - 1) < 0.02 && Math.abs(d[2]) < 0.02 && bow.some(Boolean), d.map((x) => x.toFixed(2)).join(' '));
  const mine = C.helmControls(K), names = new Map(mine.map((c) => [c.id, c]));
  check('…every control on it has its own name and a line', names.size === mine.length && mine.every((c) => c.tip?.length > 4) && !names.has('wheel-mid'), mine.length);
  check('…is within your reach', mine.every((c) => len(sub(c.at, [0, 1.25, C.HELM.stand])) < 1.35));
  check('…and no two are on top of each other', mine.every((c, i) => mine.every((e, j) => j <= i || c.act === 'lever' || e.act === 'lever' || len(sub(c.at, e.at)) > Math.min(c.r, e.r))));
  for (const [keys, words] of K.hints) for (const k of keys.split(' ')) if (!K.hands[k === 'SPACE' ? ' ' : k.toLowerCase()]) check('…every key on its strip does something', false, k + ' ' + words);
  const heard = [], wu = createRoomHelm({ ship: ID, host: null, project, send: (c) => heard.push(c), sound: () => {}, leave: () => {}, raw: (m) => { if (wheel.has('a')) wheel.hands(me, m); } });
  wu.place(WL, q); wheel.take(me); wu.take();
  const go = (ms) => { for (let t = 0; t < ms; t += 20) { clock += 20; ring(); if (clock % 200 === 0) ship.tick(); wu.tick(clock, { map, gx: 100, gy: 100, plot }); } };
  go(400); check('…its one display is lit', wu.decals.length === 1, wu.decals.length);
  for (const c of mine) { const p2 = project(c.at), hit = p2 && wu.hover(p2.x, p2.y, W, H); check(`the wing's ${c.id} is under the pointer where it's drawn`, hit?.id === c.id, hit?.id || 'nothing'); }
  const hit = (id) => { const p2 = project(names.get(id).at); return wu.press(p2.x, p2.y, W, H); };
  for (const id of ['gangway', 'berth', 'horn', 'stop']) { heard.length = 0; hit(id); check(`the wing's ${id} asks for \`${SAYS[id]}\``, heard.length === 1 && heard[0] === SAYS[id], heard.join(' ')); }
  for (const t of K.telegraphs) { hit(t.id + ':-1'); go(400); check(`the wing's ${t.label} lever is what she's asked for`, Math.abs(ship.knot.o[t.id] - C.valueOf(-1)) < 0.002, ship.knot.o[t.id]); }
  hit('thr-stbd'); go(300); check('the wing\'s thruster pushes her bow', ship.knot.o.thr === 1, ship.knot.o.thr);
  wu.letGo(); wheel.drop('a'); go(200); wu.close();
}

ui.close(); Date.now = real;
if (bad.length) { console.log(`\nhelm-room: ${bad.length} of ${n} failed`); process.exit(1); }
console.log(`  ✓ helm-room — ${n} checks: ${controls.length} controls, ${C.SCREENS.length} displays, one ship`);
process.exit(0);
