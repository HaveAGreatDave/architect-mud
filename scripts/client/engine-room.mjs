// engine-room: the Echelon's engine room does what it says (docs/systems-helm.md "The engine room").
//
//   node scripts/client/engine-room.mjs [--table]
//
// client/shared/ship-plant.js is what her four machines are. This lays her plates and her control room out from content/,
// works the board you stand at (panels/room-engines.js) through the server's own engines (plugins/yacht/engines.js) and
// ship (plugins/yacht/ship.js), and reads what comes back. It fails if a key does nothing or the wrong thing, if a machine
// has no lamp or no row, if a shaft turns when it shouldn't, if a helmsman can be left with no engines, or if the
// generators can't carry the ship.
import '../shapes/dom-stub.mjs';
import fs from 'node:fs';

const ROOT = new URL('../../', import.meta.url), table = process.argv.includes('--table');
let n = 0; const bad = [];
const check = (name, ok, why = '') => { n++; if (!ok) bad.push(name); if (table || !ok) console.log(`  ${ok ? '✓' : '✗'} ${name}${why !== '' ? ': ' + why : ''}`); };
const read = (p) => JSON.parse(fs.readFileSync(new URL(p, ROOT), 'utf8'));
const inDir = (d, has) => fs.readdirSync(new URL(d, ROOT)).filter((f) => f.includes(has)).map((f) => read(d + f));

let clock = 1_800_000_000_000; const real = Date.now; Date.now = () => clock;

const C = await import('../../client/shared/helm-console.js');
const RL = await import('../../client/shared/room-layout.js');
const P = await import('../../client/shared/ship-plant.js');
const E = await import('../../client/game/js/panels/gl/room-engine.js');
const S = await import('../../client/game/js/panels/glass/ships.js');
const { createMachinery, createEngineBoard, boardLamps, statesOf } = await import('../../client/game/js/panels/room-engines.js');
const { createShip } = await import('../../plugins/yacht/ship.js');
const { createEngines } = await import('../../plugins/yacht/engines.js');

const furniture = inDir('content/furniture/', 'echelon');
const roomAt = (key) => { const z = read(`content/zones/zone_echelon_${key}.json`), sp = RL.roomSpecOf(z.flags, false), got = RL.layRows(furniture.filter((r) => r.zone_id === z.id), sp, {}); return { zone: z, L: RL.roomLayout(sp, got.pieces || got) }; };
const plates = roomAt('plates'), control = roomAt('control'), engine = roomAt('engine');

// ── what stands on her plates ──
const formOf = { main: 'turbine', gen: 'genset' };
for (const id of P.ALL) {
  const at = plates.L.placed.filter((p) => p.form === formOf[P.MACHINES[id].kind] && p.dress === id);
  check(`${P.MACHINES[id].name} stands on the plates, once`, at.length === 1, at.length);
  const row = furniture.filter((f) => f.zone_id === plates.zone.id && f.flags?.ship_engine === id);
  check(`…and its row says it's that machine`, row.length === 1 && row[0].flags.look.dress === id, row.map((r) => r.id).join());
}
for (const id of P.MAINS) check(`…and ${P.MACHINES[id].name} has a shaft`, plates.L.placed.filter((p) => p.form === 'shaftline' && p.dress === id).length === 1);
check('port is to port', ['turbine', 'shaftline'].every((f) => { const u = (id) => plates.L.placed.find((p) => p.form === f && p.dress === id)?.u; return u('port') > 0 === u('stbd') < 0; }));
check('the gallery is open to the plates, both ways', engine.L.spec.well?.wall === 'floor' && plates.L.spec.well?.wall === 'ceiling');

// ── her power ──
{
  const gens = inDir('content/generators/', 'echelon');
  for (const g of P.GENS) { const r = gens.find((q) => q.id === 'gen_echelon_' + g); check(`${P.MACHINES[g].name} is a generator, of the size the board says`, r?.capacity_kw === P.GEN_KW && r.zone_id === plates.zone.id, r && r.capacity_kw + ' kW'); }
  const zones = fs.readdirSync(new URL('content/zones/', ROOT)).filter((f) => f.startsWith('zone_echelon')).map((f) => read('content/zones/' + f)), ids = new Set(zones.map((z) => z.id));
  const kw = inDir('content/furniture/', '').filter((f) => ids.has(f.zone_id)).reduce((s, f) => s + (Number(f.power_draw_kw) || 0), 0);
  check('one of them can carry the whole ship, every lamp on', kw > 0 && kw <= P.GEN_KW, kw.toFixed(0) + ' kW');
  const lit = zones.filter((z) => z.flags?.always_lit && !z.flags.needs_power);
  check('no room of hers is lit without them', !lit.length, lit.map((z) => z.id).join());
}

// ── the lamps and the shafts ──
const SZ = 12, points = (b) => { const o = []; for (let i = 0; i < b.n; i++) o.push(Array.from(b.data.subarray(i * SZ, i * SZ + 11))); return o; };
const changed = (a, b) => a.reduce((s, v, i) => s + (v.some((x, k) => Math.abs(x - (b[i]?.[k] ?? 9)) > 1e-4) ? 1 : 0), 0);
{
  const show = { port: null, stbd: null, one: null, two: null, turn: { port: 0, stbd: 0 } }, batch = (o) => points(E.plantBatch(plates.L, plates.L.placed, { ...show, ...o })), rest = batch({});
  check('what lights and turns is drawn, whole', rest.length > 500 && rest.every((v) => v.every(Number.isFinite)), rest.length);
  for (const id of P.ALL) check(`${P.MACHINES[id].name}'s lamp shows its state`, changed(rest, batch({ [id]: E.STATE_HEX.tripped })) > 60);
  for (const id of P.MAINS) check(`${P.MACHINES[id].name}'s shaft goes round`, changed(rest, batch({ turn: { ...show.turn, [id]: 0.4 } })) > 100);
  check('every state but stopped has a lamp of its own', new Set(Object.values(E.STATE_HEX)).size === 5 && E.STATE_HEX.cold === null);
}

// ── the board, the server's engines and her ship, joined up ──
const ID = 'zone_echelon_exterior', heard = [], power = [], sent = []; let below = false, plant = null, left = 0;
const ship = createShip({ id: ID, isWater: () => true, now: () => clock, timers: false, on: { knot: (k) => S.takeKnot({ ...k, ...(k.still ? {} : { sn: clock }) }, clock) } });
ship.place(100, 100, 90); S.takeKnot(ship.knot, clock);
const make = () => createEngines({ below: () => below, underway: () => ship.underway, now: () => clock, on: { heard: (w, ids, by) => heard.push([w, ids.join(), by ? 'by hand' : 'watch']), limits: (o) => ship.limit(o), power: (g) => power.push(g.length), changed: () => tell() } });
let eng; const tell = () => { if (eng) plant = { plant: eng.now(), kw: 212, dark: eng.dark(), way: ship.underway, at: clock }; };
eng = make(); tell();
const ID_OF = { port: 'port', starboard: 'stbd', one: 'one', two: 'two' };
const p = control.L.placed.find((q) => q.form === 'engineboard'); check('the control room has its board', !!p); if (!p) process.exit(1);
const len = (a) => Math.hypot(...a), sub = (a, b) => a.map((v, i) => v - b[i]);
const W = 1280, H = 720, EYE = [0, C.HELM.eye, C.HELM.stand], FX = W / 2 / 1.15, FY = W * 560 / 1200 * 0.55;
const project = (q) => { const [a, y, c] = sub(q, EYE), sp = Math.sin(-0.2), cp = Math.cos(-0.2), f = -c * cp + y * sp, up = y * cp + c * sp; return f > 0.05 ? { x: 0.5 + a / f * FX / W, y: 0.5 - up / f * FY / H } : null; };
const ui = createEngineBoard({ ship: ID, host: null, project, leave: () => { left++; }, send: (cmd) => { const [v, what, m] = cmd.split(' '); sent.push(cmd); if (v === 'engine') eng.act(what, [ID_OF[m]], 'you'); } });
ui.place(control.L, p);
const run = (ms) => { for (let t = 0; t < ms; t += 100) { clock += 100; if (clock % 200 === 0) ship.tick(); if (clock % 1000 === 0) { eng.tick(); tell(); } ui.tick(clock, { plant }); } };
const press = (id) => { const c = CON.find((q) => q.id === id), q = project(c.at); return q && ui.press(q.x, q.y, W, H); };
const K = C.CONSOLES.engineboard, CON = C.helmControls(K);

{
  const [u, v] = C.helmAt(p, [0, 0, C.HELM.stand]); check('you stand in the room to work it, on clear floor', RL.roomFree(control.L, u, v), `${u.toFixed(2)}, ${v.toFixed(2)}`);
  check('every machine has its four keys, each with its own name and a line', CON.length === P.ALL.length * C.BOARD_KEYS.length && new Set(CON.map((c) => c.id)).size === CON.length && CON.every((c) => c.tip?.length > 6), CON.length);
  check('…within your reach', CON.every((c) => len(sub(c.at, [Math.sign(c.at[0]) * Math.min(0.45, Math.abs(c.at[0])), 1.25, C.HELM.stand])) < 1.1), Math.max(...CON.map((c) => len(sub(c.at, [Math.sign(c.at[0]) * Math.min(0.45, Math.abs(c.at[0])), 1.25, C.HELM.stand])))).toFixed(2) + ' m, leaning');
  check('…and no two on top of each other', CON.every((c, i) => CON.every((e, j) => j <= i || len(sub(c.at, e.at)) > Math.max(c.r, e.r))));
  for (const [keys, words] of K.hints) for (const k of keys.split(' ')) if (!K.hands[k.toLowerCase()]) check('every key on its strip does something', false, k + ' ' + words);
  // the window over it: into the engine room, and that room's own hole in the same place
  const a = control.L.spec.twoway?.[0], b = engine.L.spec.twoway?.[0]; check('the window looks into the engine room, from both sides', a?.to === engine.zone.id && b?.to === control.zone.id && a.clear && b.clear);
}
run(1500); check('its three displays light up', ui.decals.length === 3 && ui.batch?.n > 0, `${ui.decals.length} and ${ui.batch?.n}`);
ui.take(); run(100);
for (const c of CON) { const q = project(c.at), hit = q && ui.hover(q.x, q.y, W, H); check(`${c.id} is under the pointer where it's drawn`, hit?.id === c.id, hit?.id || 'nothing'); }

// every key, on every machine
const st = (id) => eng.plant[id].st;
for (const id of P.ALL) {
  if (st(id) !== 'cold') { sent.length = 0; press('stop:' + id); check(`STOP shuts down the ${P.MACHINES[id].name}`, st(id) === 'cold' && sent.length === 1, sent.join()); }
  press('start:' + id);
  if (P.MACHINES[id].kind === 'gen' || P.gensUp(eng.plant).length) check(`START warms the ${P.MACHINES[id].name}`, st(id) === 'warming', st(id));
  run(P.WARM_MS.main + 1100); check('…and in its time it\'s up', st(id) === 'ready', st(id));
  press('trip:' + id); check('…TRIP trips it', st(id) === 'tripped'); press('start:' + id); check('…START does nothing till it\'s reset', st(id) === 'tripped');
  press('reset:' + id); check('…RESET puts it right', st(id) === 'cold'); press('start:' + id); run(P.WARM_MS.main + 1100);
}
check('with all four up she wants for nothing', eng.out === null && P.ALL.every((id) => st(id) === 'ready') && !ship.knot.o.out, JSON.stringify(eng.out));

// the keyboard: pick one, and do it
ui.key({}, 'a', true); ui.key({}, 'a', true); ui.key({}, 'a', true); ui.key({}, 'a', true); check('A picks to the left and stops at the end', ui.pick === K.groups[0].m, ui.pick);
const order = []; for (let i = 0; i < 4; i++) { order.push(ui.pick); ui.key({}, 'd', true); } check('D picks along the board as it stands', order.join() === K.groups.map((g) => g.m).join(), order.join());
sent.length = 0; for (const k of ['s', 'w', 't', 'r', 'w']) { ui.key({}, k, true); ui.key({}, k, false); } check('S, W, T and R stop, start, trip and reset the one you picked', sent.join() === 'engine stop starboard,engine start starboard,engine trip starboard,engine reset starboard,engine start starboard', sent.join());
run(P.WARM_MS.main + 1100); ui.key({}, 'f', true); check('F steps back', left === 1); check('a key with Ctrl isn\'t the board\'s', ui.key({ ctrlKey: true }, 'w', true) === false && ui.key({}, 'j', true) === false);
{
  const L0 = boardLamps({ plant: { port: { s: 'cold' }, stbd: { s: 'running' }, one: { s: 'tripped' }, two: { s: 'warming', left: 1 } } }), on = Object.keys(L0).filter((k) => L0[k]);
  check('the keys that would do something are the ones lit', on.join() === 'start:port,stop:stbd,trip:stbd,stop:two,trip:two,reset:one' || new Set(on).size === 6 && ['start:port', 'stop:stbd', 'trip:stbd', 'stop:two', 'trip:two', 'reset:one'].every((k) => on.includes(k)), on.join());
}

// ── what it does to her ──
const mach = createMachinery(), room = { ship: ID, L: plates.L }, turnOf = () => { mach.tick([room], plant, clock); return points(room.helmExtra.batch); };
{
  mach.tick([room], plant, clock); clock += 100; const v0 = turnOf(); clock += 500; const still = turnOf(); check('lying alongside, neither shaft turns', changed(v0, still) === 0);
  ship.conn({ rud: 0, port: 0.6, stbd: 0.6, thr: 0 }); run(150000);
  const a = turnOf(); run(400); const b = turnOf(); check('under way they do', changed(a, b) > 200, changed(a, b));
  check('…and the lamps say running', statesOf(plant).port === E.STATE_HEX.running && statesOf(plant).stbd === E.STATE_HEX.running, JSON.stringify(plant.plant.port));
  const u0 = ship.state.u; eng.act('trip', ['port'], 'you'); check('one engine trips and her orders say so', ship.knot.out?.port === 1 || ship.knot.o?.out?.port === 1 || eng.out?.port === 1, JSON.stringify(eng.out));
  run(60000); const pose = S.shipPose(ID); check('…that shaft runs down, the other drives her on, slower', Math.abs(pose.port) < 0.03 && pose.stbd > 0.2 && ship.state.u < u0 && ship.state.u > 1, `${pose.port.toFixed(2)} and ${pose.stbd.toFixed(2)}, ${(u0 / 0.5144).toFixed(1)} to ${(ship.state.u / 0.5144).toFixed(1)} kn`);
}
{
  power.length = 0; eng.act('reset', ['port'], 'you'); eng.act('start', ['port'], 'you'); run(21000);
  eng.act('trip', ['one'], 'you'); check('on one generator she has half her thruster, and her lights', eng.out?.thr === P.THRUST_ON_ONE && !eng.dark(), JSON.stringify(eng.out));
  eng.act('trip', ['two'], 'you'); check('…and on none she\'s dark, with no thruster', eng.dark() && eng.out?.thr === 0 && power.join() === '1,0', power.join());
  check('a cold engine won\'t start in a dark ship', (eng.act('stop', ['port'], 'you'), eng.act('start', ['port'], 'you').why.port === 'no power'));
  const kits = ui.batch.n; run(200); check('…and the board still works', ui.batch.n === kits && ui.decals.every((d) => d.src));
}

// ── nobody's ever stuck for a mechanic ──
{
  eng = make(); below = false; heard.length = 0; power.length = 0; tell(); const t0 = clock, ring = eng.ring(); check('she lies alongside with her engines cold', st('port') === 'cold' && st('stbd') === 'cold');
  while (!eng.ready() && clock - t0 < 120000) { clock += 500; eng.tick(); }
  const took = clock - t0; check('a ring from the bridge, and the watch has both engines up in half a minute', eng.ready() && took <= 30000 && heard.every((h) => h[2] === 'watch'), took / 1000 + ' s');
  check('…about when the bridge was told', ring && Math.abs(ring.left - took) <= 2500, `${ring?.left / 1000} s`);
  eng = make(); below = true; const t1 = clock, r1 = eng.ring(); clock += 20000; eng.tick(); check('with somebody below it\'s left to them first', r1.below === true && st('port') === 'cold');
  while (!eng.ready() && clock - t1 < 180000) { clock += 500; eng.tick(); } check('…and the watch does it if they don\'t', eng.ready(), (clock - t1) / 1000 + ' s');
  for (const who of [false, true]) { eng = make(); below = who; eng.act('trip', P.GENS, 'you'); const t2 = clock; while (eng.dark() && clock - t2 < 15 * 60000) { clock += 1000; eng.tick(); } check(`a dark ship is lit again by the watch, ${who ? 'even with somebody stood there' : 'with nobody below'}`, !eng.dark(), (clock - t2) / 1000 + ' s'); }
  eng = make(); eng.wake(['two']); check('after a restart the generators are as they were left', st('one') === 'cold' && st('two') === 'ready' && !eng.dark());
}

ui.close(); Date.now = real;
if (bad.length) { console.log(`\nengine-room: ${bad.length} of ${n} failed`); process.exit(1); }
console.log(`  ✓ engine-room: ${n} checks, ${P.ALL.length} machines, ${CON.length} keys`);
process.exit(0);
