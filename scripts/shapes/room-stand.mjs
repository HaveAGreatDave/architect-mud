// ROOM · THE VEHICLE STAND GATE (client/game/js/panels/room-hoist.js; docs/reference/depot-shell.md, "Call it up").
//
// Each of the four kinds is called up in a made-up depot room with its own stand, under the DOM stub, and:
//   1. its spec comes through roomSpecOf with the stand kept inside the room, and the rules keep furniture off it
//   2. on the way in it is drawn, and on the floor it is drawn inside the room, under the ceiling
//   3. out on the floor it stands inside its box (a lift's truck where the shed always put it)
//   4. it blocks the walker once it's out, and a slip of water blocks the walker whether or not a boat is in it
//   5. beside it the key that seats you comes up, with the verb the server sent; across the room it doesn't
//   6. sent back, the floor is empty again and nothing blocks the walker but the water
//   7. the display beside it draws a thinned model of each craft a dealer sells, whole and in its own paint, and paints
//      its page only when what it says changes: painting it every frame held the showroom to 15 frames a second
//   8. the machine on that page is a mesh turned by a matrix, and stays on its page all the way round
//   9. SERVICE is done there: every job has a page that fits, each key is its verb, and nothing leads to the old bench
//  10. a roof pad's display flies, parks and brings up what the pad keeps
//  11. a sale ends on a page that says where it is, with Done and Step back on it
//  12. a smooth part (vehicle-mesh.js smoothFaces) stays smooth on the stand, a showroom's floor and the display
//
//   node scripts/shapes/room-stand.mjs
import './dom-stub.mjs';
import { readFileSync } from 'node:fs';
import { roomLayout, roomSpecOf, placeSpot } from '../../client/shared/room-layout.js';
import { createBatch, STRIDE } from '../../client/game/js/panels/gl/ballpark-mesh.js';
import { DEPOT_SHED } from '../../client/shared/depot-shed.js';
import { buildRoom } from '../../client/game/js/panels/gl/room-mesh.js';

const { loadAircraft3d } = await import('../../client/game/js/panels/aircraft3d-lazy.js');
await loadAircraft3d();
const { createRoomHoist } = await import('../../client/game/js/panels/room-hoist.js');
const { padActs } = await import('../../client/game/js/panels/room-hangar-kiosk.js');

let fails = 0, checks = 0;
const check = (name, ok, info = '') => { checks++; if (!ok) { fails++; console.log(`  ✗ ${name}${info ? ` — ${info}` : ''}`); } };

// performance.now is the stand's clock; the gate steps it by hand
let NOW = 1000;
globalThis.performance = { now: () => NOW };

const host = { children: [], append(...els) { this.children.push(...els); } };
const btn = () => host.children.find((e) => e.className === 'rh-board');

const ROOMS = [
  { kind: 'truck', room: { w: 16, d: 24, h: 7.5, studio: false, windowless: true }, look: { cls: 'truck', variant: 'hauler' }, board: 'drive t1' },
  // a depot's shed is GLASS's (gl/room-depot.js): its size and its lift are the bake's, whatever the room says
  { kind: 'truck', name: 'truck shed', room: { w: 16, d: 24, h: 7.5, bay: 'truck' }, look: { cls: 'truck', variant: 'hauler' }, board: 'drive t1' },
  { kind: 'aircraft', room: { w: 30, d: 30, h: 8, studio: false, windowless: true, stand: { kind: 'aircraft', at: [0, 15], face: 'front', len: 18, wid: 20, from: 'back' } },
    look: { cls: 'prop', livery: {} }, board: 'hangaract launch a1' },
  // a hangar's floor lift: the deck parts, the turntable comes up turning (room-hoist.js drawCarousel)
  { kind: 'aircraft', name: 'aircraft carousel', carousel: true, room: { w: 30, d: 30, h: 12, studio: false, windowless: true, stand: { kind: 'aircraft', at: [0, 15], face: 'front', len: 18, wid: 20, from: 'below', kiosk: { at: [13, 3], face: 'left' } } },
    look: { cls: 'prop', livery: {} }, board: 'hangaract launch a1' },
  // a roof pad: the same lift is the roof you're standing on, painted, with glass round it and a hole under it
  { kind: 'aircraft', name: 'open pad', carousel: true, pad: true, room: { w: 12, d: 11, h: 3, studio: false, open: true, parapet: 1.1, windowless: true, decor: { pad: { at: [1.8, 6], hex: '#ece2cc', r: 3 } }, stand: { kind: 'aircraft', at: [1.8, 6], face: 'front', len: 5.2, wid: 3, from: 'below', kiosk: { at: [5, 3], face: 'left' } } },
    look: { cls: 'merlin', livery: {} }, board: 'hangaract launch a1' },
  { kind: 'boat', room: { w: 18, d: 22, h: 7, studio: false, windowless: true, stand: { kind: 'boat', at: [-3, 9], face: 'back', len: 13, wid: 5, from: 'front', water: true } },
    look: { cls: 'hydro', livery: null }, board: 'boat take b1' },
  { kind: 'podracer', room: { w: 16, d: 20, h: 6, studio: false, windowless: true, stand: { kind: 'podracer', at: [0, 11], face: 'front', len: 11, wid: 6, from: 'back' } },
    look: { cls: 'podracer', variant: 'podracer', livery: null, kit: null }, board: 'podracer take p1' },
];

for (const R of ROOMS) {
  const name = R.name || R.kind;
  console.log(`· ${name}`);
  const spec = roomSpecOf({ room: R.room }, false);
  const S = spec.stand;
  if (R.room.bay) {
    const B = DEPOT_SHED, P = B.lift;
    check('shed: the room is the shed\'s size, whatever the room says', spec.w === B.w && spec.d === B.d && spec.h === B.eaves, `${spec.w} x ${spec.d} x ${spec.h}`);
    check('shed: the stand is the lift\'s plate, coming up from below', S?.from === 'below' && Math.abs(S.box[1] - S.box[0] - P.w) < 1e-6 && Math.abs(S.box[3] - S.box[2] - P.l) < 1e-6
      && Math.abs((S.box[2] + S.box[3]) / 2 - P.at[1]) < 1e-6, JSON.stringify(S));
    const Lb = roomLayout(spec, []);
    check('shed: the walker goes round its fittings', B.solids.every((q) => Lb.solid.some((s) => s[0] === q[0] && s[3] === q[3])), `${Lb.solid.length} boxes`);
    const m = buildRoom(Lb, {});
    check('shed: the mesh is the shed, lit by its own high-bays', m.solid.n > 3000 && m.lamps.length === B.lamps.length, `${m.solid.n} vertices, ${m.lamps.length} lamps`);
    // a doorway in a wall is a hole through the shed's steel: nothing of the shed's is drawn in it
    const door = { kind: 'front', wall: 'front', a: B.side.u0, b: B.side.u1, dir: 'south', to: 'z' };
    const Ld = roomLayout({ ...spec, openings: [door] }, []), md = buildRoom(Ld, {});
    const o = Ld.world(0, 0, 0), eu = Ld.world(1, 0, 0), ev = Ld.world(0, 1, 0);
    const uOf = (p) => { const a = [eu[0] - o[0], eu[2] - o[2]], c = [ev[0] - o[0], ev[2] - o[2]], q = [p[0] - o[0], p[2] - o[2]], det = a[0] * c[1] - a[1] * c[0];
      return [(q[0] * c[1] - q[1] * c[0]) / det, (a[0] * q[1] - a[1] * q[0]) / det]; };
    let inHole = 0;
    for (let i = 0; i < md.solid.n; i++) {
      const at = i * STRIDE, p = [md.solid.data[at], md.solid.data[at + 1], md.solid.data[at + 2]], [u, v] = uOf(p);
      if (u > door.a + 0.05 && u < door.b - 0.05 && v > 0.01 && v < 0.19 && p[1] > 0.1 && p[1] < 1.9) inHole++;
    }
    check('shed: the people-door is a hole in the front wall', inHole === 0, `${inHole} vertices in the doorway`);
  }
  if (S) {
    check(`${name}: the stand comes through the spec`, !!S && S.kind === R.kind && S.box.length === 4, JSON.stringify(S));
    check(`${name}: the stand's box is inside the room`, S.box[0] >= -spec.w / 2 - 1e-6 && S.box[1] <= spec.w / 2 + 1e-6 && S.box[2] >= -1e-6 && S.box[3] <= spec.d + 1e-6, JSON.stringify(S.box));
    // a crate laid out by the rules lands off the stand
    const spot = placeSpot(spec, [], 'container', [0.8, 0.6, 0.8], { form: 'crate' });
    // a spot against a wall stands its depth off it; out in the room it's `at`
    const wallAt = (s) => s.wall === 'back' ? [s.along, spec.d - 0.4] : s.wall === 'front' ? [s.along, 0.4] : s.wall === 'left' ? [-spec.w / 2 + 0.4, s.along] : [spec.w / 2 - 0.4, s.along];
    const at = spot?.at || (spot?.wall ? wallAt(spot) : null);
    check(`${name}: the rules find the crate a spot`, !!at, JSON.stringify(spot));
    if (at) check(`${name}: the rules keep a crate off the stand`, !(at[0] > S.box[0] && at[0] < S.box[1] && at[1] > S.box[2] && at[1] < S.box[3]), JSON.stringify(at));
  }
  const L = roomLayout(spec, []);
  let you = [L.spec.w / 2 - 0.6, 0.8];
  const sent = [];
  host.children.length = 0;
  const H = createRoomHoist({ host, send: (c) => sent.push(c), walker: () => you });
  H.load(L, { kind: R.kind, moveMs: 9000, from: S?.from || 'below', label: 'X', call: 'callup', back: 'callup back', lift: null, mine: [{ id: 'v1', name: 'One' }] });
  const solid0 = (L.solid || []).filter((q) => q._hoist).length;
  check(`${name}: an empty floor blocks nothing but water`, solid0 === (S?.water ? 1 : 0), `${solid0} boxes`);
  // called up: halfway through its move, then out
  NOW = 1000;
  H.load(null, { kind: R.kind, moveMs: 9000, from: S?.from || 'below', label: 'X', call: 'callup', back: 'callup back', mine: [],
    lift: { id: 'v1', name: 'One', look: R.look, mine: true, board: R.board, age: 0 } });
  await new Promise((ok) => setTimeout(ok, 10));   // the model loader's then
  if (R.carousel) {
    check(`${name}: the spec keeps the display's spot`, S.kiosk?.face === 'left' && S.kiosk.at[0] === R.room.stand.kiosk.at[0], JSON.stringify(S.kiosk));
    // a tenth of the way: the leaves are drawing back and she's still down in the well, nothing of her above the floor
    NOW = 1000 + 900;
    const early = createBatch(1024);
    const glass = createBatch(256);
    H.into(early, NOW, glass);
    // (a pad's guard glass stands round the opening, so only what's over the opening counts)
    const mid0 = L.world(S.at[0], S.at[1], 0), over = R.pad ? 2.6 : Infinity;
    let above = 0;
    for (let i = 0; i < early.n; i++) if (early.data[i * STRIDE + 1] > 0.2 && Math.hypot(early.data[i * STRIDE] - mid0[0], early.data[i * STRIDE + 2] - mid0[2]) < over) above++;
    if (R.pad) {
      check(`${name}: it knows it's a pad, and glass comes up round it`, H.onPad === true && glass.n > 30, `${glass.n} vertices of glass`);
      NOW = 1000 + 4500; H.frame(NOW); H.into(createBatch(1024), NOW, createBatch(256));
      const w = H.well;
      check(`${name}: halfway up there's a hole the size of the opening, right down the shaft`, w?.open === 1 && Math.abs(w.R - 2.8) < 0.01 && w.depth >= 5 && w.at[0] === S.at[0] && w.at[1] === S.at[1], JSON.stringify(w));
      const ring = (L.solid || []).filter((q) => q._hoist);
      check(`${name}: and nobody can walk into it`, ring.length >= 1 && [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2]].every(([u, v]) => ring.some((q) => S.at[0] + u >= q[0] && S.at[0] + u <= q[1] && S.at[1] + v >= q[2] && S.at[1] + v <= q[3])), `${ring.length} boxes`);
      const off = H.stepOff([S.at[0] + 0.5, S.at[1]]);
      check(`${name}: stood on it as it starts, you're put clear of it`, !!off && Math.hypot(off[0] - S.at[0], off[1] - S.at[1]) > 2.8, JSON.stringify(off));
    }
    check(`${name}: early on she's still under the floor`, above === 0 && early.n > 200, `${above} vertices above the floor of ${early.n}`);
    check(`${name}: the rim lamps chase while it moves`, (early.lights || []).length > 0 && early.lights.every((l) => l.c[0] === 1), JSON.stringify(early.lights?.[0]));
  }
  NOW = 1000 + 4500;
  const mid = createBatch(1024);
  H.into(mid, NOW);
  check(`${name}: on its way it's drawn`, mid.n > 30, `${mid.n} vertices`);
  NOW = 1000 + 9500;
  const out = createBatch(1024);
  H.into(out, NOW);
  // its own vertices: everything above the stand's edge, which is laid at a few centimetres
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], n = 0;
  const local = [];
  for (let i = 0; i < out.n; i++) {
    const o = i * STRIDE, p = [out.data[o], out.data[o + 1], out.data[o + 2]];
    if (p[1] < 0.2) continue;
    n++;
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
    local.push(p);
  }
  check(`${name}: out on the floor it's drawn`, n > 30, `${n} vertices above the floor`);
  check(`${name}: under the ceiling`, R.pad || hi[1] <= spec.h + 0.05, `top ${hi[1].toFixed(2)} of ${spec.h}`);
  // in the room's own frame: every world point back to u, v
  const toUV = (p) => { const o = L.world(0, 0, 0), eu = L.world(1, 0, 0), ev = L.world(0, 1, 0);
    const a = [eu[0] - o[0], eu[2] - o[2]], c = [ev[0] - o[0], ev[2] - o[2]], q = [p[0] - o[0], p[2] - o[2]];
    const det = a[0] * c[1] - a[1] * c[0]; return [(q[0] * c[1] - q[1] * c[0]) / det, (a[0] * q[1] - a[1] * q[0]) / det]; };
  // the vehicle's own: not the door drawn on the wall it came through
  const uvs = local.filter((p) => p[1] > 0.3).map(toUV).filter(([a, c]) => Math.abs(a) < spec.w / 2 - 0.3 && c > 0.3 && c < spec.d - 0.3);
  const ub = [Math.min(...uvs.map((x) => x[0])), Math.max(...uvs.map((x) => x[0])), Math.min(...uvs.map((x) => x[1])), Math.max(...uvs.map((x) => x[1]))];
  // the door it came through stands on that wall, so leave a margin off it
  const box = S ? S.box : [-L.spec.w / 2, L.spec.w / 2, 0, L.spec.d];
  const inBox = uvs.filter((x) => x[0] > box[0] - 0.7 && x[0] < box[1] + 0.7 && x[1] > box[2] - 0.7 && x[1] < box[3] + 0.7).length / Math.max(1, uvs.length);
  check(`${name}: out on the floor it stands in its box`, inBox > 0.9, `${(inBox * 100).toFixed(0)}% in, extent ${ub.map((x) => x.toFixed(1)).join(',')} box ${box.map((x) => x.toFixed(1)).join(',')}`);
  const solid = (L.solid || []).filter((q) => q._hoist);
  check(`${name}: out on the floor it blocks the walker`, solid.length >= 1, `${solid.length} boxes`);
  // across the room, no key; beside it, the server's verb
  you = [L.spec.w / 2 - 0.4, 0.5];
  H.frame(NOW);
  check(`${name}: across the room there's no key to climb in`, btn()?.hidden === true);
  // a step off its side as drawn; in a slip, on the quay a step off the water
  you = S?.water ? [S.box[1] + 0.4, (ub[2] + ub[3]) / 2] : [ub[1] + 0.6, (ub[2] + ub[3]) / 2];
  H.frame(NOW);
  check(`${name}: beside it, the key that seats you`, btn()?.hidden === false && btn()?.dataset.cmd === R.board, `${btn()?.hidden} ${btn()?.dataset.cmd}`);
  // sent back and gone
  H.load(null, { kind: R.kind, moveMs: 9000, from: S?.from || 'below', label: 'X', mine: [], lift: null });
  const after = createBatch(256);
  H.into(after, NOW);
  check(`${name}: gone, it blocks nothing but water`, (L.solid || []).filter((q) => q._hoist).length === (S?.water ? 1 : 0));
  H.dispose();
}

// 7. the display (hangar-kiosk-screen.js, vehicle-lite.js)
{
  const { standFaces } = await import('../../client/game/js/panels/aircraft3d-lazy.js');
  const { liteFaces } = await import('../../client/game/js/panels/vehicle-lite.js');
  const { createKioskScreen, SCREEN_W } = await import('../../client/game/js/panels/hangar-kiosk-screen.js');
  const ext = (F) => [0, 1, 2].flatMap((k) => { const v = F.flatMap((f) => f.p.map((p) => p[k])); return [v.reduce((a, b) => Math.min(a, b)), v.reduce((a, b) => Math.max(a, b))]; });
  const kinds = (F) => [...new Set(F.map((f) => f.role + '|' + (f.paint?.name || '')))];
  for (const cls of ['merlin', 'regent', 'wolverine', 'hornet', 'swift', 'courser', 'hedgehog']) {
    const F = standFaces(cls), cell = 0.03, T = liteFaces(F, cell), a = ext(F), b = ext(T), had = new Set(kinds(T));
    check(`${cls}: the display's model is thinned`, T.length > 200 && T.length < F.length * 0.6, `${T.length} of ${F.length} faces`);
    // (its height may lose a hand: a rod thinner than a cell goes, and the Hornet's aerial does)
    check(`${cls}: thinned, it's the same size`, a.every((v, i) => Math.abs(v - b[i]) <= (i === 5 ? 0.1 : cell)), `${a.map((v) => v.toFixed(2))} / ${b.map((v) => v.toFixed(2))}`);
    check(`${cls}: thinned, it keeps its glass and its bodywork`, kinds(F).filter((k) => /^(body|glass|nacelle)/.test(k) && F.filter((f) => f.role + '|' + (f.paint?.name || '') === k).length > 60).every((k) => had.has(k)));
  }
  const screen = createKioskScreen(), it = { name: 'Regent', look: { cls: 'regent' }, price: 1 };
  const S = { now: 1000, tab: 'shop', idx: 0, list: [it], item: it, mine: 0, shop: [it], label: 'TERMINAL', acts: [{ id: 'buy', label: 'BUY', main: true }], using: true, ready: true, far: false };
  screen.paint(S);
  const first = screen.hits;
  check('the display: the page is painted, with its buttons', screen.painted && first.some((q) => q.id === 'buy') && screen.canvas.width === SCREEN_W);
  screen.paint({ ...S, now: 1100 });
  check('the display: nothing is painted again as time goes by', screen.hits === first);
  screen.paint({ ...S, now: 1200, hot: 'buy' });
  check('the display: a page that says something else is painted again', screen.hits !== first);
}

// 8. the machine on the glass (hangar-kiosk-craft.js, gl/kiosk-craft.js): one mesh, turned by a matrix, never off its page
{
  const { craftMesh } = await import('../../client/game/js/panels/hangar-kiosk-craft.js');
  const { craftMatrices, CRAFT_STRIDE, CRAFT_UNDER } = await import('../../client/game/js/panels/gl/kiosk-craft.js');
  const mul = (m, v) => [0, 1, 2, 3].map((i) => m[i] * v[0] + m[4 + i] * v[1] + m[8 + i] * v[2] + m[12 + i]);
  // the glass: a metre and a half of wall, its picture's middle at `o`, facing up the room
  const glass = { o: [2, 0.1, 1.6], r: [0.5, 0, 0], u: [0, 0, 0.4], n: [0, 1, 0], spin: 0.35, yaw: 0.6, at: 0 };
  for (const [cls, variant] of [['swift', '2076'], ['merlin', ''], ['locust', '2076'], ['heavy', ''], ['heli', '']]) {
    const m = craftMesh({ cls, armed: false, variant, livery: { base: '#7b2cbf', trim: '#1a1a1a', pattern: 'solid', finish: 'gloss' } }), D = m.batch.data, tint = new Uint8Array(D.buffer);
    let off = 0, deep = 0, under = 0;
    for (const T of [10, 13.7, 21.2]) {
      const X = craftMatrices({ ...glass, R: m.R, k: m.k }, T);
      for (let i = 0; i < m.batch.n; i += 5) {
        const v = [D[i * CRAFT_STRIDE], D[i * CRAFT_STRIDE + 1], D[i * CRAFT_STRIDE + 2]], q = mul(X.box, v), w = mul(X.room, v);
        if (!(Math.abs(q[0] / q[3]) <= 1.02 && Math.abs(q[1] / q[3]) <= 1.12)) off++;   // (a mast may stand a little over the box: the shader cuts it at the page's edge)
        const d = w[1] / w[3] - glass.o[1]; if (!(d > 0 && d < 0.08)) deep++;
      }
    }
    for (let i = 0; i < m.batch.n; i++) if (tint[(i * CRAFT_STRIDE + 6) * 4 + 3] % 85 === CRAFT_UNDER) under++;
    check(`${cls} ${variant}: the machine on the glass is a mesh of a few thousand triangles`, m.batch.n % 3 === 0 && m.batch.n > 900 && m.batch.n < 3 * 7000, `${m.batch.n / 3}`);
    check(`${cls} ${variant}: it stays on its page all the way round`, off === 0, `${off} corners off it`);
    check(`${cls} ${variant}: and stands on the glass, a hand deep at the most`, deep === 0, `${deep} corners through it or off it`);
    if (cls === 'locust') check('the layer under a skin is marked, so it stays under it', under > 100, `${under}`);
  }
}

// 9. SERVICE is done at the glass (hangar-kiosk-service.js, hangar-kiosk-bench.js): every job has a page, the page fits,
//    each key is its verb, and nothing on it leads back to the bench on the cockpit
{
  const { createKioskService } = await import('../../client/game/js/panels/hangar-kiosk-service.js');
  const { createKioskScreen } = await import('../../client/game/js/panels/hangar-kiosk-screen.js');
  const { PANEL } = await import('../../client/game/js/panels/hangar-kiosk-bench.js');
  const livery = { base: '#7b2cbf', trim: '#1a1a1a', accent: '#c22b8c', ground: '#eee7d6', pattern: 'jazz', finish: 'gloss', cabin: '#222222', uphol: 'standard', decal: 'none', variant: 'stock', itrim: 'stock', plate: '', parts: { hull: '#ff0000' } };
  const long = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const craft = { id: 'ac1', tail: 'Old Money', typeName: 'Regent', class: 'regent', location: 'ramp', rental: false, wreck: false, paintable: true, hullPct: 40, fuelPct: 30, fuelType: 'charge', fuelNow: 300, fuelCap: 960, fillCost: 700,
    shopCost: 900, diyCost: 300, sellValue: 2400, paintCost: 150, livery, tune: {}, tuneRange: 1, hopperCap: 300, hopperAmount: 40, hopperFluid: 'water', configurable: true, loadoutBudget: 400, seats: 4, seatsNow: 4, maxSeats: 6, cargoCapNow: 120, cargoLoaded: 40,
    sets: long(9, (i) => ({ id: 's' + i, name: 'A Long Livery Name ' + i, look: { base: '#aa0000', trim: '#00aa00', pattern: 'solid' } })), schemes: long(7, (i) => ({ name: 'my look ' + i, base: '#aa0000', trim: '#00aa00', accent: '#0000aa' })),
    kitCatalog: long(5, (i) => ({ id: 'k' + i, name: 'Smuggler\'s False-Bottom Hold', price: 2200, blurb: 'Machined linkages and a wideband sensor: every knob turns further before she bites, and then some more of the same.', owned: i === 0 })),
    kitAxes: long(6, (i) => ({ id: 'a' + i, label: 'AXIS' + i })), kitStats: Object.fromEntries(long(5, (i) => ['k' + i, { now: Object.fromEntries(long(6, (q) => ['a' + q, 50])), with: Object.fromEntries(long(6, (q) => ['a' + q, 60])) }])) };
  const D = { select: 'ac1', credits: 60000, hasBay: true, fuelStocks: ['charge'], craft: [craft, { ...craft, id: 'ac2', tail: 'Hired One', rental: true, paintable: false, hopperCap: 0 }], chemCans: long(5, (i) => ({ name: 'Jerrycan ' + i, count: 2, amount: 20, fluid: 'water' })),
    tuneParams: ['mixture', 'pitch', 'boost', 'cg'].map((id) => ({ id, label: id, lo: 'LOW', hi: 'HIGH' })),
    catalog: { patterns: [{ id: 'jazz', label: 'Jazz' }, { id: 'solid', label: 'Solid' }], finishes: [{ id: 'gloss', label: 'Gloss' }], decals: [{ id: 'none', label: 'None' }], uphol: [{ id: 'standard', label: 'Standard' }], trims: {},
      cabinTrims: { regent: [{ id: 'stock', label: 'Stock' }] }, plateDefault: { regent: 'REGENT' }, plateChars: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ ', plateMax: 16 } };
  const model = { paints: Object.fromEntries(long(14, (i) => ['slot' + i, [120, 120, 120]])) };
  const sent = [], shut = [], svc = createKioskService({ send: (c) => sent.push(c), mesh: () => model, closed: (q) => shut.push(q) });
  const screen = createKioskScreen(), page = (hot) => { NOW += 50; screen.paint({ now: NOW, tab: 'mine', idx: 0, list: [], mine: 2, shop: [], label: 'TERMINAL', acts: svc.view().acts, item: { name: 'Old Money', look: { cls: 'regent' } }, using: true, ready: true, hot, svc: svc.view() }); return screen.hits; };
  const has = (id) => page().find((h) => h.id === id && !h.off);
  svc.open('ac1');
  check('service: opening it asks the server for the bay, and says it is reading', sent.at(-1) === 'hangar' && svc.view().reading === true);
  svc.data(D);
  const jobs = svc.view().jobs.map((j) => j.id);
  check('service: every job has a page', ['repair', 'fuel', 'tune', 'kits', 'paint', 'inside', 'load', 'keep'].every((j) => jobs.includes(j)), jobs.join(' '));
  const over = [], none = [];
  for (const j of jobs) {
    svc.press('job:' + j);
    for (const s of svc.view().subs.length ? svc.view().subs.map((q) => q.id) : [null]) {
      if (s) svc.press(s);
      const hits = page(), at = `${j} ${s || ''}`;
      if (screen.bottom > PANEL.bottom) over.push(`${at} ${Math.round(screen.bottom)}`);
      if (hits.some((h) => h.x < 0 || h.y < 0 || h.x + h.w > screen.canvas.width || h.y + h.h > screen.canvas.height)) over.push(at + ' a key off the page');
      if (!svc.view().rows.length) none.push(at);
      if (j === 'paint' && s === 'sub:colours') { svc.press('colour:base'); page(); if (screen.bottom > PANEL.bottom) over.push('the mixer ' + Math.round(screen.bottom)); svc.press('unmix'); }
    }
  }
  check('service: every page says something, and fits its panel', !over.length && !none.length, [...over, ...none].join('; '));
  // each key, the verb it types, and the answer that lets the page go on
  const does = (name, keys, verb, after = null) => {
    const n = sent.length;
    for (const k of keys) { if (typeof k === 'function') k(); else { if (!has(k)) { check(`service: ${name}`, false, `no key ${k}`); return; } svc.press(k); } }
    check(`service: ${name}`, sent.length === n + 1 && (verb instanceof RegExp ? verb.test(sent.at(-1)) : sent.at(-1) === verb), sent.slice(n).join(' | '));
    if (after) { svc.said(after); check(`service: ${name}, and then it reads the bay again`, sent.at(-1) === 'hangar'); }
    svc.data(D); NOW += 2000; svc.tick(NOW); page();
  };
  does('the shop repairs her', ['job:repair', 'shopfix'], 'repair ac1 hangar', 'Good as new.');
  does('your own hands repair her', ['job:repair', 'fix'], 'repair ac1', 'Not bad.');
  does('she is filled', ['job:fuel', 'fill'], 'refuel ac1', 'You top her off.');
  does('she is tuned', ['job:tune', () => svc.slide('dial:boost', 0.35), 'dial'], 'tuneset ac1 0.00 0.00 0.35 0.00');
  does('a kit is fitted', ['job:kits', 'kit:k1', 'fit'], 'installkit ac1 k1');
  does('she is painted', ['job:paint', 'sub:colours', 'colour:base', 'shelf:#d62828', 'mixed', 'paint'], /^paintset ac1 #d62828 #1a1a1a jazz /);
  does('a look is kept', [() => svc.press('unpaint'), 'sub:saved', () => svc.typed('name', 'Night'), 'save'], 'scheme ac1 save Night');
  does('she is given a nameplate', ['job:inside', () => svc.typed('plate', 'hers'), 'paint'], /^paintset ac1 .*HERS/);
  does('the hopper is filled', [() => svc.press('unpaint'), 'job:load', 'sub:hopper', 'pour:Jerrycan 0'], 'loadhopper ac1 Jerrycan 0', 'It gurgles in.');
  does('the cabin is refitted', ['sub:cabin', 'rig:freight'], 'loadout ac1 freight', 'Out come the seats.');
  does('she goes in your bay', ['job:keep', 'store'], 'hangaract store ac1');
  svc.data({ ...D, hasBay: false, bayRent: 200 });
  does('a bay is rented, once you have said yes', ['job:keep', 'bay', 'yes'], 'hangar rent', 'Hangar rented.');
  svc.data({ ...D, hasBay: false, bayRent: 0 });
  check('service: and none is offered where a garage comes with the pad', !page().some((h) => h.id === 'bay'));
  svc.data(D); page();
  let n = sent.length; svc.press('sell');
  check('service: a sale is asked about first, and nothing is sent', sent.length === n && svc.asking && /2,400/.test(svc.view().line.text) && ['yes', 'no'].every((k) => has(k)));
  svc.press('no'); check('service: and NO sends nothing', sent.length === n && !svc.asking);
  svc.press('sell'); svc.press('yes'); check('service: YES sells her', sent.at(-1) === 'sell ac1');
  svc.data({ ...D, craft: [D.craft[1]] }); check('service: once she is sold the page shuts itself', shut.length === 1 && shut[0].sold === true && !svc.on);
  svc.open('ac2'); svc.data(D);
  check('service: one on hire is repaired, filled and handed back, and no more', !svc.view().jobs.some((j) => ['tune', 'kits', 'paint', 'inside'].includes(j.id)));
  svc.press('job:keep'); n = sent.length; svc.press('return'); check('service: handing one back is asked about first', sent.length === n && svc.asking);
  svc.press('yes'); check('service: and then handed back', sent.at(-1) === 'cancelrental ac2');
  // the way back to the old bench is shut: nothing the display is made of loads it
  const { readFileSync } = await import('node:fs');
  const src = ['room-hangar-kiosk', 'hangar-kiosk-service', 'hangar-kiosk-bench', 'hangar-kiosk-screen'].map((f) => readFileSync(new URL(`../../client/game/js/panels/${f}.js`, import.meta.url), 'utf8'));
  check('service: nothing on the display loads the bench on the cockpit', src.every((t) => !/hangar-bay\.js'\)|from '\.\/hangar-bay\.js'|openHangarBay/.test(t)));
  // every kind of line a job can answer with reaches the page, or it says nobody answered (a poured hopper's is `use`)
  const disp = readFileSync(new URL('../../client/game/js/dispatch.js', import.meta.url), 'utf8').replace(/\r/g, '');
  const deaf = ['emote', 'output', 'error', 'use'].filter((t) => !new RegExp(`\\n  ${t}: \\(msg\\) => \\{(?:(?!\\n  \\},?\\n)[^])*?freelookSaid\\(msg\\.message\\)`).test(disp));
  check('service: every kind of answer reaches the page', !deaf.length, deaf.join(' '));
}

// 10. a roof pad's display: no stand by it, so it flies her, and where there's a garage under the pad it parks her and
// brings her back up (room-hangar-kiosk.js deskActs, plugins/flight hangars.js garageRow)
{
  console.log('· a roof pad');
  const { deskActs, deskWhere } = await import('../../client/game/js/panels/room-hangar-kiosk.js');
  const K = { fly: true, kept: 'On the pad' }, ids = (it, k = K) => deskActs(it, k).map((a) => a.id + (a.main ? '*' : '')).join(' ');
  const up = { id: 'a1', move: { label: 'PARK BELOW', cmd: 'garage park a1' } }, down = { id: 'a1', below: true, where: 'In the carousel, slot 2', move: { label: 'BRING HER UP', cmd: 'garage pull a1' } };
  check('pad: one stood on it flies, parks and is serviced', ids(up) === 'fly* move service' && deskActs(up, K)[0].cmd === 'hangaract launch a1' && deskActs(up, K)[1].cmd === 'garage park a1' && deskWhere(up, K) === 'On the pad', ids(up));
  check('pad: one in the garage is brought up, never flown from there', ids(down) === 'move* service' && deskActs(down, K)[0].cmd === 'garage pull a1' && deskWhere(down, K) === 'In the carousel, slot 2', ids(down));
  check('pad: one too big for the garage flies and is serviced', ids({ id: 'a1' }) === 'fly* service', ids({ id: 'a1' }));
  check('desk: a terminal that flies nothing services', ids({ id: 'a1' }, {}) === 'service*' && deskWhere({ id: 'a1' }, {}) === 'In the hangar', ids({ id: 'a1' }, {}));
  // the two car parks' decks stand on their model's roof: over the plate, and not standing off it (carpark-roofs.mjs)
  const { readFileSync } = await import('node:fs');
  const { buildingScale, tileSeed } = await import('../../client/shared/skyline-scale.js');
  const { shapeFor, shapeVal } = await import('../../client/shared/building-shapes.js');
  const { TILE_M } = await import('../../client/shared/world-scale.js');
  for (const [P, name, x, y] of [['apark', 'Airport Parking Plaza', 924, 904], ['sdeck', 'Marrow Street Parking', 913, 908]]) {
    const room = JSON.parse(readFileSync(new URL(`../../content/zones/zone_${P}_pad.json`, import.meta.url), 'utf8')).flags.room;
    const { fh, h } = buildingScale(5, tileSeed(x, y)), m = (p) => shapeVal(p, fh, h) * TILE_M;
    const wide = shapeFor(name, 'vtol_park').map((b) => ({ half: m(b.hx), z: m(b.z0), z1: m(b.z1) })).filter((b) => b.half > 5.5).sort((a, b) => b.z1 - a.z1)[0];
    const over = room.floor_m - wide.z1;   // (the slab's top: the parapet's walls are too thin for the baked shape)
    check(`${name}: the deck is on the model's roof, and no wider`, over > 0.12 && over < 0.25 && room.w <= wide.half * 2 && !!room.kiosk?.fly, `${over.toFixed(2)} m over it, ${room.w} m of ${(wide.half * 2).toFixed(1)}`);
  }
}

// 11. what a sale ends on: a page that says it's yours, where it is and how to get to it, and every way off the display
// (room-hangar-kiosk.js soldActs, hangar-kiosk-screen.js receipt). Until 2026-12-28 you were left on the list, zoomed in
{
  console.log('· a sale');
  const { deskActs, soldActs } = await import('../../client/game/js/panels/room-hangar-kiosk.js');
  const { createKioskScreen, SCREEN_W, SCREEN_H } = await import('../../client/game/js/panels/hangar-kiosk-screen.js');
  const it = { id: 'a1', name: 'SHO764', look: { cls: 'hedgehog' }, go: 'east', away: 'Waiting on the roof' };
  const acts = soldActs(deskActs(it, {}));
  check('sold: Enter is Done, and the way to it is beside it', acts.map((a) => a.id + (a.main ? '*' : '')).join(' ') === 'done* go' && acts[1].cmd === 'east', JSON.stringify(acts));
  check('sold: with nowhere to be sent, Done is still there', soldActs([{ id: 'service', label: 'SERVICE' }]).map((a) => a.id).join() === 'done');
  // every string the page writes, off the canvas it writes them on
  const wrote = [], make = document.createElement;
  document.createElement = function (...a) {
    const c = make.apply(this, a), get = c.getContext;
    if (get) c.getContext = (...q) => new Proxy(get.apply(c, q), { get: (o, k) => (k === 'fillText' ? (t) => { wrote.push(String(t)); } : o[k]), set: (o, k, v) => { o[k] = v; return true; } });
    return c;
  };
  const screen = createKioskScreen(); document.createElement = make;
  const base = { now: 5000, tab: 'mine', idx: 0, list: [it, { ...it, id: 'a2' }], item: it, mine: 2, shop: [], label: 'SHOWROOM', using: true, ready: true, far: false };
  screen.paint({ ...base, acts, sold: { name: 'Hedgehog', tail: 'SHO764', paid: '9,500₵', kind: 'buy', where: 'On the roof pad', how: 'Take the lift up to the roof and walk up to it.' } });
  const ids = screen.hits.map((h) => h.id), said = wrote.join(' ');
  check('sold: it says so, and where it is', /SOLD/.test(said) && /WHERE TO FIND IT/.test(said) && /On the roof pad/.test(said) && /Take the lift/.test(said), said.slice(0, 200));
  check('sold: Done and Step back are both keys on the page', ids.includes('done') && ids.includes('leave') && !ids.includes('prev'), ids.join(' '));
  check('sold: every key is whole on the glass', screen.hits.every((h) => h.x >= 0 && h.y >= 0 && h.x + h.w <= SCREEN_W && h.y + h.h <= SCREEN_H), JSON.stringify(screen.hits));
  screen.paint({ ...base, now: 5100, acts: deskActs(it, {}) });
  check('using it: Step back is a key on every page', screen.hits.some((h) => h.id === 'leave' && h.w > 150), screen.hits.map((h) => h.id).join(' '));
}

// 12. a smooth part is lit and painted a corner at a time here too, metal under a colour is the room's chrome, and
// brightwork is its polish, in either paint
{
  const { standFaces, liveryPalette } = await import('../../client/game/js/panels/aircraft3d-lazy.js');
  const { floorFaces, layVehicle } = await import('../../client/game/js/panels/vehicle-floor.js');
  const { craftMesh } = await import('../../client/game/js/panels/hangar-kiosk-craft.js');
  const { CRAFT_STRIDE } = await import('../../client/game/js/panels/gl/kiosk-craft.js');
  // how many triangles have a normal that turns across them, and of the corners that meet in one place, the share that
  // step from one normal to another: a facet steps at every edge, a smooth part only where it runs into a hard one
  // (`only` keeps the read to some of the corners)
  const read = (d, n, st, no, only = null) => {
    let turning = 0, met = 0, steps = 0, unit = true; const at = new Map();
    for (let i = 0; i < n; i += 3) {
      if (only && !only(i)) continue;
      const N = [0, 1, 2].map((k) => Array.from(d.subarray((i + k) * st + no, (i + k) * st + no + 3)));
      if (![1, 2].some((k) => Math.hypot(...N[k].map((v, j) => v - N[0][j])) > 1e-4)) continue;
      turning++;
      for (const v of N) if (Math.abs(Math.hypot(...v) - 1) > 1e-3) unit = false;
      for (let k = 0; k < 3; k++) {
        const o = (i + k) * st, key = [0, 1, 2].map((j) => Math.round(d[o + j] * 1e4)).join();
        for (const q of at.get(key) || []) { const c = q[0] * N[k][0] + q[1] * N[k][1] + q[2] * N[k][2]; if (c > 0.9) { met++; if (c < 0.999) steps++; } }
        if (!at.has(key)) at.set(key, []); at.get(key).push(N[k]);
      }
    }
    return { turning, unit, stepped: +(steps / Math.max(1, met)).toFixed(4) };
  };
  for (const [variant, base, plated] of [['racing', '#163e2c', true], ['claret', '#701222', false]]) {
    const look = { cls: 'courser', armed: false, variant, livery: { base, trim: '#ece2cc', pattern: 'factory', finish: 'metallic', variant } };
    const faces = floorFaces(standFaces('courser', false, variant, look.livery), liveryPalette(look.livery, 'courser', false));
    const b = createBatch(4096), c = Math.cos(0.7) * 2.3, s = Math.sin(0.7) * 2.3;
    layVehicle(b, { faces, c: [0, 0, 0.3] }, (p) => [4 + p[0] * c - p[1] * s, p[2] * 2.3, -3 + p[0] * s + p[1] * c]);
    const R = read(b.data, b.n, STRIDE, 3), chrome = faces.filter((f) => f.mat === 45).length, bright = faces.filter((f) => f.mat === 49);
    check(`courser ${variant}: its wings are smooth on the floor`, R.turning > 1000 && R.unit && R.stepped < 0.02, JSON.stringify(R));
    check(`courser ${variant}: ${plated ? 'chrome' : 'lacquer, not chrome'}`, plated ? chrome > 500 : chrome < 100, `${chrome} faces`);   // (the lacquered one still has a few bare metal fittings)
    check(`courser ${variant}: her brightwork mirrors the room, and it's lit as round`, bright.length > 2000 && bright.filter((f) => f.vn).length > bright.length * 0.8, `${bright.length} faces, ${bright.filter((f) => f.vn).length} smooth`);
    // The display's wings, told by their colour: the thinning brings the corners round a thin pipe together, so its
    // chrome steps however it's lit.
    const m = craftMesh(look), px = new Uint8Array(m.batch.data.buffer), painted = (i) => { const o = i * CRAFT_STRIDE * 4 + 24, hi = Math.max(px[o], px[o + 1], px[o + 2]); return hi - Math.min(px[o], px[o + 1], px[o + 2]) > hi * 0.4; };
    const H = read(m.batch.data, m.batch.n, CRAFT_STRIDE, 3, painted);
    check(`courser ${variant}: and on the display, thinned`, H.turning > 500 && H.unit && H.stepped < 0.1,   // (thinning moves near corners together)
      JSON.stringify(H));
    if (process.argv.includes('--smooth')) console.log(variant, JSON.stringify({ floor: R, display: H, chrome }));
  }
}

// A SHIP'S PAD (`from: 'deck'`): nothing under it and no lift, so she's simply there, with no hole, edge or tug
{
  console.log('· ship deck');
  const deck = JSON.parse(readFileSync('content/zones/zone_echelon_helipad.json', 'utf8')).flags.room, spec = roomSpecOf({ room: deck }, false), S = spec.stand;
  check('ship deck: the Echelon\'s stand comes through the spec, on her painted circle', S?.from === 'deck' && S.kind === 'aircraft' && Math.hypot(S.at[0] - deck.decor.pad.at[0], S.at[1] - deck.decor.pad.at[1]) < 0.05, JSON.stringify([S, deck.decor?.pad?.at]));
  const L = roomLayout(spec, []), sent = [];
  host.children.length = 0;
  const H = createRoomHoist({ host, send: (c) => sent.push(c), walker: () => [S.at[0] + 1.5, S.at[1]] });
  H.load(L, { kind: 'aircraft', moveMs: 9000, from: 'deck', label: 'X', call: 'callup', back: 'callup back', lift: null, mine: [{ id: 'v1', name: 'One' }] });
  NOW = 500000;
  const empty = createBatch(256); H.into(empty, NOW);
  check('ship deck: with nothing on it nothing is drawn', empty.n === 0, `${empty.n} vertices`);
  H.load(null, { kind: 'aircraft', moveMs: 9000, from: 'deck', label: 'X', call: 'callup', back: 'callup back', mine: [], lift: { id: 'v1', name: 'One', look: { cls: 'swift', livery: {} }, mine: true, board: 'hangaract launch v1', age: 9000 } });
  await new Promise((ok) => setTimeout(ok, 10));
  H.frame(NOW);
  const on = createBatch(4096); H.into(on, NOW);
  const c = L.world(S.at[0], S.at[1], 0); let far = 0, lo = Infinity;
  for (let i = 0; i < on.n; i++) { const o = i * STRIDE; far = Math.max(far, Math.hypot(on.data[o] - c[0], on.data[o + 2] - c[2])); lo = Math.min(lo, on.data[o + 1]); }
  check('ship deck: she stands on the circle, on the deck, and nothing else is drawn', on.n > 1000 && far < 2 && lo > -0.05, `${on.n} vertices, ${far.toFixed(2)} m out, ${lo.toFixed(2)} m`);
  check('ship deck: there\'s no hole under her', !(H.well?.open > 0), JSON.stringify(H.well));
  const ids = (a) => a.map((q) => q.id).join();
  check('ship deck: the display flies the one on the pad, or puts one of yours on it',
    ids(padActs({ id: 'v1' }, { id: 'v1', mine: true })) === 'fly,down,service' && ids(padActs({ id: 'v2' }, { id: 'v1', mine: true })) === 'service' && ids(padActs({ id: 'v1' }, null)) === 'up,service');
}

console.log(fails ? `room-stand: ${fails} of ${checks} checks failed` : `room-stand: ${checks}/${checks} passed`);
process.exit(fails ? 1 : 0);
