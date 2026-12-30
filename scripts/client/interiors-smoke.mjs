// interiors:smoke: ROOM's rooms standing in GLASS's world (docs/proposals/one-world-interiors.md).
// A room is placed by room-view.js roomToGlass, picked by distance by glass/interiors-near.js and drawn by
// gl/interiors.js inside GLASS 2's frame. This holds the placement to the window view's own sums (the two can't
// disagree, or the walls stand somewhere the eye isn't), the picking to its rules, and every hop of the wiring.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let n = 0, bad = 0;
const check = (name, ok, why = '') => { n++; if (!ok) { bad++; console.log(`  ✗ ${name}${why ? ' — ' + why : ''}`); } };
const imp = (f) => import(pathToFileURL(join(ROOT, f)).href);
// a CRLF checkout (core.autocrlf) must slice the same as LF: the source patterns below match on a bare newline
const read = (f) => readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
// A room's live parts (interiors-near.js `extra`): named, in the test that says there are any and in the list that's
// drawn. In any order, since a new part went in second and failed a check that held the first four in a row. A part in
// the test and not the list would be asked for and never drawn, so none may be.
const liveParts = (src, ...want) => {
  const m = /extra: !lod && \(([^)]*)\) \? \[([^\]]*)\]\.filter\(Boolean\)/.exec(src), names = (t) => [...t.matchAll(/room\.(\w+)/g)].map((q) => q[1]);
  if (!m) return false;
  const any = names(m[1]), drawn = new Set(names(m[2]));
  return any.every((n) => drawn.has(n)) && want.every((n) => any.includes(n) && drawn.has(n));
};

const { roomToGlass, roomOrigin, eyeBase, viewOf } = await imp('client/game/js/panels/room-view.js');
const { roomLayout } = await imp('client/shared/room-layout.js');
const { pickInteriors, roomBounds, interiorsFrame, sticksOut, INTERIOR_TUNE, interiorTuneFor, oneWorldBlocker, oneWorldTakes, sameStorey } = await imp('client/game/js/panels/glass/interiors-near.js');
const { m2t } = await imp('client/shared/world-scale.js');

const apply = (M, p) => [M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14]];
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// ── placement: the matrix puts a point where the window view puts its eye ────────────────────────────────
const land = { kind: 'land', bt: 'office' }, map = [[land, land, land], [land, land, land], [land, land, land]];
for (const [bearing, side, face, entry, floor] of [[0, 180, 0, [0, 0], 0], [90, 180, 30, [2.5, -4], 3.2], [225, 90, 120, [-1, 6], 10.8]]) {
  const frame = { entry, side, floor, face: bearing };
  const base = eyeBase({ map, gx: 0, gy: 0, bearing, frame }, () => 3);
  const L = roomLayout({ w: 4.2, d: 5.5, h: 2.6, face });
  const M = roomToGlass(L, roomOrigin(frame, bearing), bearing, floor);
  for (const [u, v] of [[0, 0.2], [1.1, 2], [-1.5, 4]]) {
    const view = viewOf({ map, gx: 0, gy: 0, bearing, sky: {} }, base, { hour: 12, look: { at: [u, v], room: [L.w, L.d] }, k: 1 });
    const p = apply(M, L.world(u, v, 1.6));
    // the window's eye is kept on its own tile (viewOf `keep`); past the edge the room still stands where it is
    if (Math.abs(view.freeCam.x) > 0.489 || Math.abs(view.freeCam.y) > 0.489) continue;
    check(`bearing ${bearing}: [${u}, ${v}] stands where the window's eye does`, near(p[0], view.freeCam.x) && near(p[1], view.freeCam.y),
      `matrix ${p[0].toFixed(4)},${p[1].toFixed(4)} eye ${view.freeCam.x.toFixed(4)},${view.freeCam.y.toFixed(4)}`);
    check(`bearing ${bearing}: [${u}, ${v}] is at its height in tiles`, near(p[2], m2t(floor + 1.6)), String(p[2]));
  }
  check(`bearing ${bearing}: the origin is inBuilding's`, near(roomOrigin(frame, bearing)[0], base.x) && near(roomOrigin(frame, bearing)[1], base.y));
}
// a street door in a side or back wall (frame.door): the DOOR is stood on the street edge, not the front wall, and the
// room runs back into the building from it. The Embassy's lobby faces north with its door in the west wall; the Cherry
// Pit faces west with its door in its back wall, on the east street.
for (const [name, front, side, w, d, door] of [['a west door in the left wall', 0, 270, 14, 10, [-7, 5]], ['an east door in the back wall', 270, 90, 11, 14, [0, 14]], ['a south door mid-front', 180, 180, 14, 10, [0, 0]]]) {
  const frame = { entry: [0, 0], front, side, floor: 0, face: front, door };
  const L = roomLayout({ w, d, h: 4, face: front }), M = roomToGlass(L, roomOrigin(frame, front), front, 0);
  const at = apply(M, L.world(door[0], door[1], 0)), s = side * Math.PI / 180, edge = [Math.sin(s) * 0.47, -Math.cos(s) * 0.47];
  check(`${name}: the door is on the street edge`, near(at[0], edge[0]) && near(at[1], edge[1]), `door at ${at[0].toFixed(3)},${at[1].toFixed(3)}`);
  const mid = apply(M, L.world(0, d / 2, 0));
  check(`${name}: the room is behind it, in the building`, Math.hypot(mid[0], mid[1]) < Math.hypot(edge[0], edge[1]), `middle at ${mid[0].toFixed(3)},${mid[1].toFixed(3)}`);
}
// a room facing north: its back wall is south of its front (+y south), its right is east
{
  const L = roomLayout({ w: 4, d: 6, h: 2.6, face: 0 }), M = roomToGlass(L, [0, 0], 0, 0);
  const front = apply(M, L.world(0, 0, 0)), back = apply(M, L.world(0, 6, 0)), right = apply(M, L.world(2, 0, 0));
  check('facing north, the room runs back to the south', back[1] > front[1] && near(back[0], front[0]));
  check('facing north, its right is east', right[0] > front[0] && near(right[1], front[1]));
  check('the floor is z 0 and up is +z', near(front[2], 0) && apply(M, L.world(0, 0, 2.6))[2] > 0);
}

// ── picking: whole near, a box further off, nothing past that ────────────────────────────────────────────
{
  const room = (key, x) => ({ key, gx: 0, gy: 0, M: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], box: [x, 0, x + 0.2, 0.2, 0, 0.15], parts: () => [] });
  const rooms = [room('in', 0), room('near', 0.5), room('mid', 2), room('far', 9)];
  const p = pickInteriors(rooms, [0.1, 0.1, 0.1]);
  const lod = Object.fromEntries(p.map((x) => [x.room.key, x.lod]));
  check('the room you stand in is whole', lod.in === 0 && p[0].room.key === 'in' && p[0].dist === 0);
  check('a room next door is whole', lod.near === 0);
  check('a room a couple of tiles off is a box', lod.mid === 1);
  check('a room far off isn\'t loaded at all', !('far' in lod));
  const many = Array.from({ length: 20 }, (_, i) => room('r' + i, i * 0.01));
  const q = pickInteriors(many, [0, 0, 0]);
  check('no more whole rooms than maxNear', q.filter((x) => x.lod === 0).length === INTERIOR_TUNE.maxNear);
  // a weak PC (the frame governor down) spends its interiors on the building you're in
  const weak = interiorTuneFor(0.25, false, null), shut = interiorTuneFor(1, true, null);
  check('a struggling frame draws fewer interiors, nearer', weak.max < INTERIOR_TUNE.max && weak.mid < INTERIOR_TUNE.mid && weak.maxNear < INTERIOR_TUNE.maxNear);
  check('a phone takes the low tune', shut.max === 6 && shut.maxNear === 2);
  check('a PC that keeps up takes the full tune', interiorTuneFor(1, false, null) === INTERIOR_TUNE);
  const other = { ...room('next', 0.3), gx: 1 };
  const inside = pickInteriors([...rooms, other], [0.1, 0.1, 0.1], interiorTuneFor(0.5, false, '0,0'));
  check('inside on a weak PC, another building\'s rooms aren\'t drawn', !inside.some((x) => x.room.key === 'next') && inside.some((x) => x.room.key === 'in' && x.lod === 0));
  const insideFull = pickInteriors([...rooms, other], [0.1, 0.1, 0.1], interiorTuneFor(1, false, '0,0'));
  check('inside, another building\'s room is never whole', insideFull.find((x) => x.room.key === 'next')?.lod === 1);
  // inside, your own building's rooms stay whole on a struggling frame, and none of them is drawn as its box: a box
  // under your floor is a lid over the stairwell (Golden Goose Gardens, 2026-11-23)
  check('inside on a struggling frame, your building still keeps eight rooms whole', interiorTuneFor(0, false, '0,0').maxNear >= 8 && interiorTuneFor(0, false, null).maxNear < 8);
  const lidded = interiorsFrame(inside.map((x) => ({ ...x, lod: x.mine ? 1 : x.lod })), -3, 2, { inside: true });
  check('inside, no room of your own building is drawn as its box', !lidded.some((x) => x.lod === 1 && inside.find((y) => y.mine && x.key.startsWith(y.room.key + '#'))));
  const f = interiorsFrame(p, -3, 2);
  check('a frame entry is keyed by its level', f.some((x) => x.key === 'mid#box') && f.some((x) => x.key === 'in#mesh'));
  check('a frame entry is moved to the map window', near(f[0].M[12], 3) && near(f[0].M[13], -2));
  // a whole room whose mesh is still building in the worker (room-interiors.js meshReady) is its box meanwhile
  const wait = interiorsFrame(p.map((x) => (x.room.key === 'in' ? { ...x, room: { ...x.room, meshReady: () => false } } : x)), -3, 2);
  check('a room still building is drawn as its box', wait.some((x) => x.key === 'in#box' && x.lod === 1) && !wait.some((x) => x.key === 'in#mesh'));
  // a room open to the sky has no ceiling, and its box does: from the air a roof pad was under a black lid
  const sky = (x) => ({ ...x, room: { ...x.room, L: { spec: { open: true } } } });
  const roof = interiorsFrame(p.map((x) => (x.room.key === 'mid' ? sky(x) : x.room.key === 'in' ? sky({ ...x, room: { ...x.room, meshReady: () => false } }) : x.room.key === 'near' ? sky(x) : x)), -3, 2);
  check('a room open to the sky is whole or not drawn, never a box', !roof.some((x) => /^(mid|in)#/.test(x.key)) && roof.some((x) => x.key === 'near#mesh' && !x.asBox), roof.map((x) => x.key).join());
  // a room bigger than its building is drawn from outside only through a door or a pane: Buzzard Field's hangar bay stood
  // in the yard as a plain brown block (David, 2026-12-29)
  const tile = (gx, gy) => ({ x0: gx - 0.5, y0: gy - 0.5, x1: gx + 0.5, y1: gy + 0.5, bay: false });
  const big = { ...room('big', 0), key: 'big', gx: 0, gy: 0, box: [-0.5, -1.3, 0.9, 0.2, 0, 0.39], L: { spec: { openings: [{ kind: 'front' }] } } };
  check('a room that reaches past its building sticks out, and one inside it doesn\'t', sticksOut(big, tile) && !sticksOut({ ...big, box: [-0.4, -0.5, 0.52, 0.4, 0, 0.2] }, tile));
  check('a wider building holds it', !sticksOut(big, () => ({ x0: -1.5, y0: -1.5, x1: 1.5, y1: 0.5, bay: false })));
  check('a deck, a ship\'s room and one under the street never stick out', !sticksOut({ ...big, L: { spec: { open: true } } }, tile) && !sticksOut({ ...big, vessel: true }, tile) && !sticksOut({ ...big, box: [-0.5, -1.3, 0.9, 0.2, -0.3, -0.02] }, tile));
  const shed = (gx, gy) => ({ ...tile(gx, gy), bay: true });
  check('a depot keeps the room behind its roller door, and not its bunkroom', !sticksOut(big, shed) && sticksOut({ ...big, L: { spec: { openings: [{ kind: 'door' }] } } }, shed));
  const poke = [{ room: big, lod: 1, dist: 0.5, mine: false }], flag = (o) => interiorsFrame(poke.map((x) => ({ ...x, mine: !!o.mine, lod: o.mine ? 0 : 1 })), 0, 0, { foot: tile, ...o })[0]?.shut;
  check('such a room is shut from outside and from the building next door, and open from inside itself', flag({}) === true && flag({ inside: true }) === true && !flag({ inside: true, mine: true }));
  // from inside its own building the box would be a grey slab across the room: it's left out until its mesh is back
  const inWait = interiorsFrame(p.map((x) => (x.room.key === 'in' ? { ...x, mine: true, room: { ...x.room, meshReady: () => false } } : x)), -3, 2, { inside: true });
  check('inside, a room of your own building still building isn\'t drawn as a box', !inWait.some((x) => x.key.startsWith('in#')) && inWait.some((x) => x.key === 'near#mesh'));
  const L = roomLayout({ w: 4, d: 6, h: 2.6 }), b = roomBounds(L, roomToGlass(L, [0, 0], 0, 0), 10, 20);
  check('a room\'s bounds are in absolute tiles', b[0] < 10 && b[2] > 10 && b[1] >= 20 - 1e-9 && b[3] > 20 && near(b[4], 0));
}

// ── wiring: every hop from the view to the layer ─────────────────────────────────────────────────────────
const ws = read('client/game/js/panels/windshield.js'), inst = read('client/game/js/panels/gl/install.js');
const world = read('client/game/js/panels/gl/world.js'), ctx = read('client/game/js/panels/gl/context.js');
check('the frame hands its rooms to the GL hook', /interiors: interiorUpload\(v, cam\)/.test(ws));
check('install passes them on', /interiors: opts\.interiors/.test(inst));
check('the world pass draws them', /g\.view\.drawInteriors\(cam, opts\.interiors/.test(world));
check('the GL view has the layer', /function drawInteriors/.test(ctx) && /drawStrokes, drawInteriors,/.test(ctx));
// on foot: the server sends a building's rooms once, the street view keeps and draws them, and walks in
const fl = read('plugins/freelook/index.js'), rs = read('plugins/roomstage/index.js'), fv = read('client/game/js/panels/freelook-view.js');
const disp = read('client/game/js/dispatch.js'), lazy = read('client/game/js/panels/lazy-views.js');
check('the street window carries the rooms near you', /\.\.\.interiorsFor\(gx, gy, pid\)/.test(fl) && /export function buildingRoomsNear/.test(rs));
check('each building\'s rooms go to a player once', /roomsSent/.test(fl) && (fl.match(/roomsSent\.delete\(player\.id\)/g) || []).length >= 2);
// ⚠ dispatch.js never passed them on until 2026-11-21: the server sent every lobby's rooms and the street never drew one
check('dispatch hands the rooms to the street view it opens', (disp.match(/interiors: msg\.interiors/g) || []).length >= 1);
check('a reconnect forgets which rooms were sent', /on\('player\.logout'[^\n]*roomsSent\.delete\(id\)/.test(fl));
check('the street view keeps them and hands them to the frame', /keepInteriors\(s, allSentInteriors\(\)\)/.test(fv) && /interiorRooms: owFrameRooms\(st\)/.test(fv) && /if \(!st\.foot \|\| !st\.interiors/.test(fv));
check('a room the street view drew is walked into in GLASS, told the room before it', /if \(freelookTakeRoom\(msg, prev\)\) \{ (setRoomButton\(\{ open: true \}\); )?(if \(msg\.world\) roomVeilOff\(\); else (if \(freelookJumped\(\)\) \{ roomOpening\(\); roomVeilOff\(\); \} else )?)?dropPreVeil\('room-stage', true\);/.test(disp) && /prev = lastRoomView; lastRoomView = \{ zone: msg\.zone, car: !!msg\.lift \};/.test(disp) && /freelookTakeRoom = ifLoaded/.test(lazy));
check('indoors, the server\'s close doesn\'t park the view', /msg\?\.indoors && freelookInside\(\)/.test(disp));
check('inside, the room\'s own floor holds you', /if \(s\.inside\) return insideBlock/.test(fv) && /roomFree\(r\.L/.test(fv));
check('one world is off until it\'s turned on', /export const ONE_WORLD = \{ on: false\b/.test(fv));

// ── the windows in the shell (step 2): a room's panes stand on its own walls, facing out ────────────────────────
{
  const { roomPanes } = await imp('client/game/js/panels/glass/interiors-near.js');
  for (const bearing of [0, 90, 225]) {
    const spec = { w: 6, d: 8, h: 3, face: 30, windows: [{ wall: 'front', a: -2, b: 1, y0: 0.9, y1: 2.2 }, { wall: 'left', a: 2, b: 5, y0: 1, y1: 2 }, { wall: 'back', a: 0, b: 2 }] };
    const L = roomLayout(spec), M = roomToGlass(L, [0.1, -0.2], bearing, 0);
    const P = roomPanes(spec, L, M);
    check(`bearing ${bearing}: every pane is a quad`, P.length === 3 && P.every((q) => q.quad.length === 4));
    const front = P[0], fl = apply(M, L.world(-2, 0, 2.2));
    check(`bearing ${bearing}: a front pane's corner is on the front wall`, near(front.quad[0][0], fl[0]) && near(front.quad[0][1], fl[1]) && near(front.quad[0][2], fl[2]));
    // the step into the room points at the room's middle
    const mid = apply(M, L.world(0, L.d / 2, 1.5));
    for (const q of P) check(`bearing ${bearing}: a pane's way in is into the room`, (mid[0] - q.c[0]) * q.n[0] + (mid[1] - q.c[1]) * q.n[1] > 0 && near(Math.hypot(q.n[0], q.n[1]), 1));
  }
  check('a windowless room has no panes', roomPanes({ w: 4, d: 4, h: 3, windowless: true, windows: [{ wall: 'front', a: 0, b: 1 }] }, roomLayout({ w: 4, d: 4, h: 3 }), roomToGlass(roomLayout({ w: 4, d: 4, h: 3 }), [0, 0], 0, 0)).length === 0);
  // the open side of a walk (`kind: 'open'`) looks out at the model's own yard, so it's carried as open and never cut as a portal
  {
    const spec = { w: 6, d: 3, h: 3, windows: [{ wall: 'front', a: -3, b: 3, y0: 0, y1: 2.8, kind: 'open' }] }, L = roomLayout(spec), M = roomToGlass(L, [0, 0], 0, 0), P = roomPanes(L.spec, L, M);
    check('an open side is a pane from the floor that says it\'s open, and never a portal', P.length === 1 && P[0].open === true && near(Math.min(...P[0].quad.map((q) => q[2])), apply(M, L.world(0, 0, 0))[2], 1e-4) && /if \(q\.open\) continue;/.test(ws));
    // `cut_front`: the model is taken from behind a room's front wall and that far in front of it, and no further
    const { cutAhead } = await imp('client/game/js/panels/glass/interiors-near.js'), c = cutAhead(L, M, 0.5), out = (v) => { const p = apply(M, L.world(0, v, 0)); return (p[0] - c.x) * Math.sin(c.rad) - (p[1] - c.y) * Math.cos(c.rad); };
    check('a room with cut_front keeps the model ahead of it', near(c.back, m2t(0.5), 1e-4) && Math.abs(Math.abs(out(-0.4)) - m2t(0.4)) < 1e-4 && Math.sign(out(-1)) === -Math.sign(out(1)));
  }
  const ri = read('client/game/js/panels/room-interiors.js'), gi = read('client/game/js/panels/gl/interiors.js'), nr = read('client/game/js/panels/glass/interiors-near.js');
  check('a room carries its panes', /panes: roomPanes\(r\.spec, L, M\)/.test(ri) && /panes: room\.panes/.test(nr));
  check('the frame turns panes facing the eye into portals', /function panePortals/.test(ws) && /panePortals\(list, rel\)/.test(ws));
  // ── holograms in the room, doors you can see, doorways you can see through (2026-12-16) ──
  {
    const rh = read('client/game/js/panels/room-holo.js'), rl = read('client/game/js/panels/room-lock.js'), rf = read('client/game/js/panels/room-lift.js');
    const rs = read('plugins/roomstage/index.js'), fl = read('plugins/freelook/index.js'), sd = read('client/game/js/panels/glass/street-doors.js'), wv = read('client/game/js/panels/windshield.js');
    check('a hologram is drawn in the room with the room\'s depth, and travels to the street\'s worker', /uDecalOn > 3\.5/.test(gi) && /holo/.test(read('client/game/js/panels/glass/room-carry.js')) && /createHolo\(/.test(rl) && /createHolo\(/.test(rf));
    const ep = read('client/game/js/panels/room-envctl.js');
    check('a flat\'s control panel is drawn in the room too, its page unseen over it, and the crosshair presses it', /createHolo\(/.test(ep) && /layer\.style\.opacity = holoWorks\(\) \? '0' : ''/.test(ep) && /r\.holoEnv = E\.ui\.decals\(/.test(fv) && /s\.owEnv\?\.ui\.press\(at, mx, my\)/.test(fv));
    check('a hologram\'s photograph is put down again once its faces have landed', /again = \{ img, k, t0: performance\.now\(\), i: 0 \};/.test(rh));
    check('the rooms near yours say how their doors stand, on the room view, on their own and with the rooms themselves', /near_doors/.test(rs) && /type: 'room_near'/.test(rs) && /map\(withDoors\)/.test(fl) && /room_near/.test(read('client/game/js/dispatch.js')));
    check('the street\'s portals, the doors\' backing and the build worker ask one function which doors show their rooms', /export function doorRooms\(cam, v, has\)/.test(sd) && (wv.match(/doorRooms\(/g) || []).length > 1);
  }
  check('a pane portal draws only its own room', /\(p\.room \? e\.r\.key === p\.room : !e\.r\.lod \|\| e\.r\.still\)/.test(gi));
  check('a street door\'s backing asks only after door portals', /filter\(\(p\) => !p\.room\)/.test(ws));
  check('each portal is filled from its own scissored patch', /gl\.scissor\(box\[0\]/.test(gi) && /function screenBox/.test(gi) && gi.includes('p.quads || [p.quad]'));
  check('the portal target is let go of its unit before the next one draws into it', /the target off its unit/.test(gi));
  // a wall's panes are one portal: the room is drawn once for them all
  check('the panes of one wall share a portal', /had\.quads\.push\(q\.quad\)/.test(ws));
}

// ── which rooms one-world takes (oneWorldBlocker; freelook-view.js oneWorldRoom calls it) ───────────────
{
  const front = { dir: 'south', kind: 'front', to: 'zone_street' };
  const L = (spec, placed = []) => ({ spec: { openings: [front], ...spec }, placed });
  check('a plain entry room is taken', oneWorldBlocker(L({})) === null);
  check('a room with no street door stays on the Stage', oneWorldBlocker({ spec: { openings: [{ dir: 'north', kind: 'door', to: 'b' }] }, placed: [] }) === 'not-entry');
  check('a front opening into the same building is not a street door', oneWorldBlocker(L({}), (z) => z === 'zone_street') === 'not-entry');
  // a laid-out piece keeps its stock on itself and drops the row's `serves` (room-layout.js layRows): Screw It's counter
  // a shop counter's Shop is a typed verb and commerce's panel, so a shop is walked in GLASS; a vending machine and a cooker aren't
  check('a shop counter laid out by layRows is walked in GLASS', oneWorldBlocker(L({}, [{ form: 'tradecounter', stock: 'chem' }])) === null);
  check('a vending machine is walked in GLASS, its flavours and plug on the card', oneWorldBlocker(L({}, [{ form: 'vendor' }])) === null);
  check('a cooker or a lab is walked in GLASS, the kitchen opening over it (phase F)', oneWorldBlocker(L({}, [{ arche: 'hob', form: 'cooktop' }])) === null && oneWorldBlocker(L({}, [{ arche: 'cabinet', lab: true }])) === null && /const glassHost = document\.querySelector\('#area-content \.fl-root'\);/.test(read('client/game/js/panels/kitchen-stage.js')));
  check('a lift car is walked in GLASS since phase E', oneWorldBlocker(L({ car: true })) === null);
  check('a balcony or a roof deck is walked in GLASS', oneWorldBlocker(L({ balcony: {} })) === null && oneWorldBlocker(L({ open: true })) === null);

  // phase A: a room that isn't an entry is taken from inside its building in GLASS, on your storey (a phone too)
  const at = (z, spec, placed) => ({ gx: 5, gy: 7, M: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, z, 1], L: L(spec, placed) });
  const lobby = at(0, {}), hall = { ...at(0, {}), L: { spec: { openings: [{ dir: 'south', kind: 'door', to: 'lobby' }] }, placed: [] } };
  const upstairs = { ...hall, M: at(0.3).M };
  const inLobby = { gx: 5, gy: 7, room: lobby };
  check('an entry room is taken from the street', oneWorldTakes(lobby, null, () => false));
  check('a phone takes rooms like a PC', oneWorldTakes(lobby, null, () => false, true));
  check('a hall is taken from the lobby on its storey', oneWorldTakes(hall, inLobby, () => false));
  check('a hall is not taken from the street or the Stage', !oneWorldTakes(hall, null, () => false));
  check('a room upstairs is taken from inside its building (a flight, or a typed up with no stair)', oneWorldTakes(upstairs, inLobby, () => false));
  check('a room upstairs is not taken from the street', !oneWorldTakes(upstairs, null, () => false));
  check('a room in another building is not taken', !oneWorldTakes(hall, { ...inLobby, gx: 6 }, () => false));
  check('a lift car is taken from inside its building', oneWorldTakes({ ...hall, L: { spec: { car: true, openings: [] }, placed: [] } }, inLobby, () => false));
  // the storey is the matrix's height, not L.floor (0 for every room, which made the whole building one storey)
  check('storeys come from the matrix', sameStorey(lobby, hall) && !sameStorey(lobby, upstairs));
  // the server sends a building's rooms once a session, so the view keeps them before any branch can drop the open
  const fv = read('client/game/js/panels/freelook-view.js');
  check('openFreelook keeps the sent rooms first', /export function openFreelook\(ctx = \{\}\) \{\s*if \(ctx\.interiors\) noteInteriors\(ctx\.interiors\);/.test(fv));
  check('a fresh view on foot starts with every sent building', /if \(sentInteriors\.size\) keepInteriors\(s, allSentInteriors\(\)\);[^]*bindFootDock/.test(fv) || (fv.match(/keepInteriors\(s, allSentInteriors\(\)\)/g) || []).length >= 2);
  // phase B: the card inside. The Stage's aim and GLASS's are one sum (room-layout.js roomAim)
  const { facedPiece, glassActs, STAGE_ONLY, seatFor, sitCmd } = await imp('client/game/js/panels/oneworld-card.js');
  const room = { ft: 1, seats: [{ piece: 'sofa', u: -3, v: 0.5 }], stations: [{ piece: 'fridge', u: 0, v: 2 }, { piece: 'bath', u: 0, v: 3, annex: true }] };
  const pcs = [{ id: 'fridge', name: 'fridge', acts: [{ verb: 'open', cmd: 'open fridge' }, { verb: 'workspace', cmd: 'workspace' }] }, { id: 'sofa', name: 'sofa' }, { id: 'bath', name: 'bath', annex: true }];
  check('the card is for the piece ahead of you', facedPiece(room, pcs, [0, 0], [0, 1])?.id === 'fridge');
  check('nothing behind you is faced', facedPiece(room, pcs, [0, 0], [0, -1]) === null);
  check('a seat you turn to is faced', facedPiece(room, pcs, [0, 0], [-1, 0])?.id === 'sofa');
  check('the en-suite isn\'t offered from the main room', facedPiece({ ...room, stations: [room.stations[1]], seats: [] }, pcs, [0, 0], [0, 1]) === null);
  const acts = glassActs(pcs[0]);
  check('the card sends each line\'s typed verb', acts[0]?.cmd === 'open fridge' && acts.some((a) => a.verb === 'examine'));
  check('a line only the Stage can work stays off the card', !acts.some((a) => STAGE_ONLY.has(a.verb)) && STAGE_ONLY.has('join') && acts.some((a) => a.verb === 'workspace'));
  check('Change clothes, Music, Cook, a set\'s Watch and a keypad are on the card', !STAGE_ONLY.has('dress') && !STAGE_ONLY.has('music') && !STAGE_ONLY.has('workspace') && !STAGE_ONLY.has('watch') && !STAGE_ONLY.has('keypad'));
  // a Cachet (plugins/concealment): its keypad only for whoever room_view says may know of it, and a turned one cooks
  const cab = { id: 'cab', name: 'cabinet', keypad: true };
  check('a keypad is offered only when the room says you may know of it', !glassActs(cab).some((a) => a.verb === 'keypad') && glassActs(cab, [], { keypad: true })[0]?.cmd === 'keypad cabinet');
  const turned = glassActs({ ...cab, turned: true }, [], { keypad: true });
  check('a turned Cachet cooks first and keeps its keypad last', turned[0]?.verb === 'workspace' && turned[turned.length - 1]?.verb === 'keypad');
  {
    // the card table (room-stage.js actsOf's lines, oneworld-card.js pokerActs): stood at it F plays, sat in a free
    // chair F deals you in, and in the game Get up keeps your seat with Leave beside it
    const table = { id: 'felt', name: 'card table', board: { poker: true, chairs: { 0: 'ch0', 1: 'ch1' }, seats: [null, { id: 'p2' }] } };
    const chair = { id: 'ch0', name: 'chair' }, pieces = [table, chair];
    const at = glassActs(table, [], { you: 'me', pieces });
    check('stood at a card table, F is Play poker, sent as join', at[0]?.verb === 'pokerplay' && at[0]?.cmd === 'join' && !at.some((a) => a.verb === 'leave'));
    const satFree = glassActs(table, [], { sat: true, you: 'me', pieces });
    check('sat at a table you\'re not in, F deals you in', satFree[0]?.cmd === 'join' && satFree[1]?.verb === 'stand');
    const inGame = { ...table, board: { ...table.board, seats: [{ id: 'me' }, { id: 'p2' }] } };
    const satIn = glassActs(chair, [], { sat: true, you: 'me', pieces: [inGame, chair] });
    check('sat in the game, Get up keeps your seat and Leave cashes you out', satIn[0]?.cmd === 'stand' && /keep seat/.test(satIn[0]?.label) && satIn[1]?.cmd === 'leave');
    check('in the game and stood at the table, F takes you back', glassActs(inGame, [], { you: 'me', pieces: [inGame, chair] })[0]?.label === 'Back to the game');
    // the chem bench (chem-stage.js askHost): GLASS answers chem:open in a room with a lab out, and draws what moves
    const flv = read('client/game/js/panels/freelook-view.js'), csj = read('client/game/js/panels/chem-stage.js');
    check('a chem bench asks any host, and GLASS answers it', !/askHost\(\) \{\s*if \(!document\.body\.classList\.contains\('room-stage-on'\)\)/.test(csj)
      && /addEventListener\('chem:open', \(e\) => owChemOpen\(st, e\)\)/.test(flv) && /room\.chemExtra, room\.chemGlass/.test(read('client/game/js/panels/glass/interiors-near.js')) && /r\.chemGlows \|\| \[\]/.test(flv));
    check('a slot machine\'s reels spin in GLASS, and a pull builds nothing again', /slotMod\.slotProps\(createBatch\(\d+\), r\.L, I\.pieces \|\| \[\], now \/ 1000\)/.test(flv) && /room\.slotExtra,/.test(read('client/game/js/panels/glass/interiors-near.js')) && /msg\.board\?\.slot \|\| p\.board\?\.slot/.test(flv));
    check('a card table\'s chair is sat in by its id (they share a name), any other seat by its name', sitCmd({}, chair, [inGame, chair]) === 'sit ch0' && sitCmd({}, { id: 'sofa', name: 'sofa' }, [inGame]) === 'sit sofa');
    check('a chair at no table is a plain seat', !glassActs(chair, [{ piece: 'ch0' }], { you: 'me', pieces: [chair] }).some((a) => a.verb === 'leave' || a.verb === 'join'));
  }
  {
    const tv = { id: 'tv', name: 'television', arche: 'screen', acts: [{ verb: 'watch', cmd: 'watch television' }] };
    check('a set\'s Watch says which way it\'ll go', glassActs(tv, [], { tvOn: true }).find((a) => a.verb === 'watch')?.label === 'Turn it off' && glassActs(tv, [], { tvOn: false }).find((a) => a.verb === 'watch')?.label === 'Turn it on');
    const gi = read('client/game/js/panels/gl/interiors.js');
    check('a set that\'s on shows its picture in GLASS, uploaded only when it changes', /if \(uScreenOn > 0\.5\) \{\s*vec2 q = vUv;/.test(gi) && /outColor = vec4\(texture\(uScreen, q\)\.rgb, 1\.0\); return;/.test(gi) && /if \(t && t\.ver === sc\.ver\) return t;/.test(gi) && /screen: !lod && room\.screen \? room\.screen : null/.test(read('client/game/js/panels/glass/interiors-near.js')) && /\{ batch: m\.screen, screen: true \}/.test(read('client/game/js/panels/room-interiors.js')));
    check('a set somebody in the room has on comes on, and goes off with them unless you turned it on', /if \(I\.npcTv && !s\.owTv\.on && !I\.npcTvAsked\)/.test(fv) && /if \(!I\.npcTv && I\.tvFromNpc && s\.owTv\.on\)/.test(fv) && /npcTv: !!msg\.tv/.test(fv));
    const gi2 = read('client/game/js/panels/gl/interiors.js');
    check('the paint on a room\'s walls is drawn in GLASS, cut out by its alpha, its glow added and its foil over it', /if \(uDecalOn > 0\.5\) \{ vec4 t = texture\(uScreen, vUv\); if \(t\.a < 0\.06\) discard;/.test(gi2) && /const kind = \(d\) => \(d\.holo != null \? 4 : d\.glow != null \? 2 : d\.foil != null \? 3 : 1\);/.test(gi2) && /if \(r\.decals\) \{[^\n]*tris \+= drawDecals\(r\);/.test(gi2) && /decals: !lod && room\.decals && room\.decals\.length \? room\.decals : null/.test(read('client/game/js/panels/glass/interiors-near.js')));
    check('the street view paints the walls with the Stage\'s own builders and takes room_tags and room_sheets', /if \(st\.foot\) owDecals\(st\);/.test(fv) && /t\.tagDecals\(L, I\.tags\)/.test(fv) && /sh\.sheetDecals\(L, runs,/.test(fv) && /room_tags: \(msg\) => \{ if \(freelookWalls\(msg, 'tags'\)\) return;/.test(disp) && /room_sheets: \(msg\) => \{ if \(freelookWalls\(msg, 'sheets'\)\) return;/.test(disp));
    // the zone's mess (room-mess.js): on room_view, and again as room_mess; painted on floor somebody can walk to, never in a shut cell
    check('the street view paints the floor\'s mess and the slates\' chalk, and takes room_mess', /mess: msg\.mess/.test(fv) && /mess\.messDecals\(r\.L, I\.zone, I\.mess\)/.test(fv) && /roll\.rollDecals\(r\.L, I\.pieces\)/.test(fv) && /room_mess: \(msg\) => \{ if \(freelookWalls\(msg, 'mess'\)\) return;/.test(disp));
    {
      const { openFloor } = await import('../../client/game/js/panels/room-mess.js'), { layRows, roomLayout, roomPath } = await import('../../client/shared/room-layout.js');
      const spec = { w: 6, d: 7, h: 3, openings: [], walls: [[-3, 3, 1.9, 2.1]] };   // (a pocket shut off along one side)
      const { pieces } = layRows([{ id: 'bed', name: 'bed', object_type: 'bed', flags: { look: { form: 'bed', at: [1.6, 2] } } }], spec, {}), L = roomLayout(spec, pieces), cells = openFloor(L);
      const home = cells[Math.floor(cells.length / 2)];
      check('mess only goes on one joined-up stretch of floor you can walk', cells.length > 20 && cells.every((c, i) => i % 7 || !!roomPath(L, home, c)), cells.length);
    }
    check('a poster\'s picture coming in tells both views, each by its own listener', /const artHeard = new Map\(\);/.test(read('client/game/js/panels/room-sheets.js')) && /sh\.onArt\(\(\) => \{[^}]*\}, 'glass'\)/.test(fv));
    check('the set\'s page sits off the side of the window wherever a set is made, by room-tv.js\'s own sheet', /^\.rs-tv \{[^}]*left: -20000px/m.test(read('client/game/js/panels/room-tv.css')) && /ensureTvStyles\(\);/.test(read('client/game/js/panels/room-tv.js')));
    check('the card is drawn again when a line\'s label changes, not only its verb', /(?:acts|all)\.map\(\(a\) => a\.verb \+ ':' \+ a\.label\)\.join\(\)/.test(read('client/game/js/panels/oneworld-card.js')));
    const gi3 = read('client/game/js/panels/gl/interiors.js');
    check('a whole room is lit lamp by lamp from where they hang, a box by the old tint', /lamps: !lod && room\.lampsNow \? room\.lampsNow\(\) : null/.test(read('client/game/js/panels/glass/interiors-near.js')) && /'lamps'[,\]]/.test(read('client/game/js/panels/room-interiors.js')) && /lamps \+= uLamp \* uGLampP\[i\]\.w \* face/.test(gi3) && /gl\.uniform1i\(u\('uGLampN'\), ls\.length\);/.test(gi3));
    check('a whole room with its lamps takes ROOM\'s own light (gl/room-light.js), once', /\$\{ROOM_LIGHT_BAKED\}/.test(gi3) && /const ROOM_LIGHT_BAKED = ROOM_LIGHT_GLSL\./.test(gi3) && (gi3.match(/roomLight\(vRP, rn, rv, (vMat|mL), diff, spec\);/g) || []).length === 1 && /setRoomLight\(gl, P, roomEnv/.test(gi3));
    // material-detail.md phase 1: a textured material is its painted picture, not its mean colour, read by textureGrad
    // off derivatives taken before any discard, and every draw of a room's parts goes through usePart
    check('a room\'s textured materials are drawn with their pictures (INTERIOR_LIGHT.tex), mipmapped, off derivatives taken first',
      /void main\(\) \{\s*\/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*vec2 uvDx = dFdx\(vUv\), uvDy = dFdy\(vUv\);/.test(gi3)
      && /textureGrad\(uMatTex, vUv, uvDx, uvDy\)/.test(gi3) && !/texture\(uMatTex/.test(gi3)
      && /pictureTexture\(gl, src\)/.test(gi3) && (gi3.match(/usePart\(p(?:, !!s)?\);/g) || []).length === 2
      && /pic: picOf\(key, seed\)/.test(read('client/game/js/panels/room-interiors.js')));
    check('a lit room in GLASS is inked in the comic look, never through a portal, and its chrome and glows shine as the Stage\'s', /if \(INTERIOR_LIGHT\.ink && comicOn\(\) && !clip\) tris \+= drawInk\(h, M, lit, h\.parts, 1, null, r\.top, warpOf\(r\), 0, slide\);/.test(gi3) && /if \(vMat == 45\.0 \|\| vMat == 48\.0 \|\| vMat == 49\.0\) \{/.test(gi3) && /spec \+= gspec;/.test(gi3));
    {
      const ctx = read('client/game/js/panels/gl/context.js'), sao = read('client/game/js/panels/gl/ssao.js');
      check('a lit room reads GLASS\'s occlusion with its own depth in it, and its brightest goes past white for the bloom',
        /const occRooms = rooms && rooms\.inside && rooms\.ready\.length \?/.test(ctx) && /ao: roomAo[,}\s]/.test(ctx)
        && /\/\/ goes back after\. They take the lines and the occlusion too, as the room's walls should, readback or not\.\r?\n    if \(opts\.occRooms\) \{/.test(sao)
        && /float ao = aoHere\(\);/.test(gi3) && /gl\.uniform1f\(u\('uAoK'\), clip \|\| mirR \? 0 : aoK\);/.test(gi3) && /vec3 lifted\(vec3 c\)/.test(gi3));
      // the material detail (docs/proposals/material-detail.md phase 4): the facades' grain over a room's painted materials,
      // one call, its normal leaned onto ROOM's before roomLight, its array bound and its sampler set every pass
      check('a room\'s painted materials take the facades\' detail up close, leaning ROOM\'s normal before its light',
        (gi3.match(/det = detailAt\(vec3\(t, 0\.0\),/g) || []).length === 1
        && /vec3 rpDx = dFdx\(vRP\), rpDy = dFdy\(vRP\);\s*if \(uTopOn/.test(gi3)
        && gi3.indexOf('rn = normalize(rn + dT * det.y + dB * det.z)') > 0 && gi3.indexOf('rn = normalize(rn + dT * det.y + dB * det.z)') < gi3.indexOf('roomLight(vRP, rn, rv,')
        && /detail\.bind\(DETAIL_UNIT\); gl\.uniform1i\(u\('uDet'\), DETAIL_UNIT\);/.test(gi3)
        && /det: roomDetailOf\(key\)/.test(read('client/game/js/panels/room-interiors.js'))
        && /detail: light\.detail \|\| 0/.test(ctx));
      // and the picture's own joints (gl/room-relief.js), one tap, after gCurve so the comic glint keeps off the seams, on the
      // still's unit and so never in a room showing one
      check('a room\'s painted joints lean its light, after the curve is measured and never over a still',
        (gi3.match(/textureGrad\(uRelTex, vUv, uvDx, uvDy\)/g) || []).length === 1 && !/texture\(uRelTex/.test(gi3)
        && gi3.indexOf('rn = normalize(rn + rel);') > gi3.indexOf('gCurve = smoothstep(') && gi3.indexOf('rn = normalize(rn + rel);') < gi3.indexOf('roomLight(vRP, rn, rv,')
        && /gl\.uniform1i\(u\('uRelTex'\), STILL_UNIT\);/.test(gi3) && /relK > 0 && !still && t \? t\.lean : null/.test(gi3)
        && /lean = relief\?\.bake\(\) \|\| null/.test(read('client/game/js/panels/room-mesh-worker.js')));
      check('a lit room\'s chrome reads a probe baked once in GLASS, and the mirror most in view is drawn again through its reflection',
        /const pb = ready\.find\(\(e\) => e\.h\.probeAt/.test(gi3) && /figsInto\(e, multiply\(mirVP, R, new Float32Array\(16\)\), re, light, true\);/.test(gi3) && /figsInto\(\{ r, h \}, faceM, at\.p, light\);/.test(gi3)
        && /const PROBE_UNIT = 28;/.test(gi3) && /if \(uProbeBake > 0\.5 && vMat == 49\.0\) discard;/.test(gi3));
      const hdr = read('client/game/js/panels/gl/hdr.js');
      check('inside a room GLASS runs ROOM\'s lens over the frame, and a lit room\'s probe sweeps a face a frame',
        /const dofDepth = opts\.dof && opts\.dof\.apply \? depthCopy\(\) : null;/.test(hdr) && /gl\.bindTexture\(gl\.TEXTURE_2D, sceneTex\); gl\.uniform1i\(u\.compScene, 0\);/.test(hdr)
        && /hdr\.composite\(\{ \.\.\.opts, linear: targetLive \? LIN\.out : 0, dof \}\)/.test(ctx) && /bakeProbe\(sw, light, \[f\]\)/.test(gi3));
      check('a lit room in GLASS takes the day through its own panes and the Stage\'s bounce',
        /winsNow: \(\) => \(built\.get\(cur\(\)\)\?\.windows \|\| \[\]\)/.test(read('client/game/js/panels/room-interiors.js'))
        && /wins: !lod && room\.winsNow \? room\.winsNow\(\) : null,/.test(read('client/game/js/panels/glass/interiors-near.js'))
        && /setRoomLight\(gl, P, roomEnv, viewPx\[0\], viewPx\[1\]\); setAnnex\(RL\); setBake\(h, r, RL, lv\); roomDay\(r, lv\);/.test(gi3));
      check('a lit room\'s lamps keep their tints and a club rig\'s effects, and its en-suite is lit by its own lamp in its own box',
        /annexNow: \(\) => \{/.test(read('client/game/js/panels/room-interiors.js')) && /annex: !lod && room\.annexNow \? room\.annexNow\(\) : null,/.test(read('client/game/js/panels/glass/interiors-near.js'))
        && /room_glass: \(msg\) => \{ if \(freelookGlass\(msg\)\) return;/.test(read('client/game/js/dispatch.js'))
        && /shutLive: !lod && room\.shutLive \? room\.shutLive : null,/.test(read('client/game/js/panels/glass/interiors-near.js'))
        && /shDiff = diff; shSpec = spec; shFres = fresnelOf\(rn, rv\);/.test(gi3) && (gi3.match(/= shutterAt\(/g) || []).length === 1   // once: a second call compiles its scenes twice
        // drawn drapes build the room again with them (gl/room-mesh.js 'drawn'), and the mirror carries the vats' light
        && /bk = \(r\.key \|\| r\.zone\)[^\n]*\(dr \? '\|d' : ''\) \+ \(apart\.length \? '\|x' \+ apart\.join\(','\) : ''\);/.test(read('client/game/js/panels/room-interiors.js'))
        && /drawn: owDrawn/.test(read('client/game/js/panels/freelook-view.js'))
        && /drawRoom\(e, ox, oy, null, reflectLights\(lightsOf\(e\), M, R\), R\)/.test(gi3)
        && /out\.push\(\{ p, k: [^\n]*, c: l\.tint \|\| l\.c, show: fx && fx\.show, live: !baked \|\| l\.fire \? 1 : 0 \}\);/.test(gi3) && /vec4 fc = fireAt\(vUv\);/.test(gi3) && /ROOM_SKY_GLSL\.slice\(a, b\)/.test(gi3) && /gl\.uniform1i\(u\('uLampHome'\), L\.lamps\.length\);/.test(gi3));
    }
    {
      // the projector: gl/interiors.js keeps last frame's matrix and puts a frame point on the picture through it
      const src = read('client/game/js/panels/gl/interiors.js');
      check('a point of a room is put on the picture by the matrix the room was drawn with', /this\.lastVp = vp; this\.lastO = \[ox, oy\];/.test(src) && /projectThrough\(this\.lastVp, x - this\.lastO\[0\], y - this\.lastO\[1\], z, 1, 1\)/.test(src) && /export function glInteriorProject\(id, x, y, z\)/.test(read('client/game/js/panels/gl/world.js')) && /interiorProject: \(x, y, z\) => \(rooms \? rooms\.project\(x, y, z\) : null\)/.test(read('client/game/js/panels/gl/context.js')));
      check('a flat\'s control panel\'s page is laid on its glass in GLASS and let go out, parked or handed to the Stage', /if \(st\.foot\) owEnvctlTick\(st\);/.test(fv) && /glInteriorProject\(s\.id, q\[0\] \+ r\.gx - s\.gx, q\[1\] \+ r\.gy - s\.gy, q\[2\]\)/.test(fv) && (fv.match(/s\.owEnv\.ui\.stop\(\); s\.owEnv\.host\.remove\(\); s\.owEnv = null;/g) || []).length >= 4);
    }
    check('a depot\'s vehicle stands on its floor in GLASS, its panel up, made again only while it moves', /if \(st\.foot\) owHoistTick\(st, now\);/.test(fv) && /H\.ui\.into\(b, now(?:, g)?\);/.test(fv) && /if \(r\.extra\) \{?[^\n]*tris \+= drawExtra\(r\b/.test(read('client/game/js/panels/gl/interiors.js')) && liveParts(read('client/game/js/panels/glass/interiors-near.js'), 'extra') && /room_vehicles: \(msg\) => \{ if \(freelookVehicles\(msg\)\) return;/.test(disp));
    // (laid into whichever room you'd stepped into, the Solenne's aircraft filled its lift car and put you back out of it)
    check('a standing vehicle stays in its own room when you step into the next one', /const I = s\.inside, stand = owStandNow\(s\), r = stand\?\.room;/.test(fv) && /H\.ui\.load\(r\.L, stand\.vehicles\)/.test(fv) && /I\.vehiclesAt = msg\.zone/.test(fv) && /vehiclesAt: msg\.zone, standBy: msg\.stand_by/.test(fv));
    check('the hoist\'s panel is styled in GLASS', /^\.fl-root \.rh-panel \{/m.test(read('client/game/js/panels/room-hoist.css')));
    check('a flat\'s control panel dims the rooms drawn in GLASS as it does the Stage\'s', /window\.addEventListener\('envctl:light'/.test(fv));
    check('the street view makes the set inside and stops it out, parked or handed to the Stage', /if \(st\.foot\) owTvTick\(st, now\);/.test(fv) && (fv.match(/s\.owTv\.stop\(\); s\.owTv = null;/g) || []).length >= 4);
  }
  check('Change clothes opens the street Pack on the wardrobe, Music the player', /a\.verb === 'dress'\) \{ footPack\(s, 'wear', \{ wardrobe:/.test(fv) && /a\.verb === 'music'\) \{ import\('\.\/lazy-views\.js'\)\.then\(\(m\) => m\.openMusicPlayerPanel\(\)\)/.test(fv));
  // a locked doorway inside: the Stage's lines and its rule for who gets through (client/shared/room-locks.js)
  const { lockActs, lockLetsThrough } = await imp('client/shared/room-locks.js');
  const { facedLock } = await imp('client/game/js/panels/oneworld-card.js');
  check('a door with no lock lets you through', lockLetsThrough(undefined));
  check('an open door, or a shut one that knows you, lets you through', lockLetsThrough({ open: true }) && lockLetsThrough({ pass: true, locked: true }));
  check('a locked door, a shut one that doesn\'t know you, or a shut bathroom holds you', !lockLetsThrough({ locked: true }) && !lockLetsThrough({}) && !lockLetsThrough({ pass: true, annex: true }));
  check('a shut bathroom you\'re inside lets you walk out', lockLetsThrough({ pass: true, annex: true, inside: true }));
  check('a locked door offers Unlock and Hack', lockActs({ dir: 'north', locked: true, hack: true }).map((a) => a.cmd).join() === 'unlock door north,hack door north');
  {
    // a street door (`glass`): F opens it, and a lock that's yours can be worked from inside
    const v = (k) => lockActs({ dir: 'west', glass: true, lock: true, ...k }).map((a) => a.verb).join();
    check('your own street door offers Lock when unlocked, and Unlock when locked, beside Open', v({ yours: true, pass: true }) === 'open,lock' && v({ yours: true, pass: true, locked: true }) === 'open,unlock' && v({ locked: true, pass: true }) === 'open', [v({ yours: true, pass: true }), v({ yours: true, pass: true, locked: true })].join(' '));
  }
  check('a door that knows you unlocks then opens', lockActs({ dir: 'east', locked: true, pass: true })[0].then === 'open door east');
  check('the Stage\'s hologram and GLASS\'s card read one lockActs', /import \{ lockActs, DOOR_WORD \} from '\.\.\/\.\.\/\.\.\/shared\/room-locks\.js'/.test(read('client/game/js/panels/room-lock.js')) && !/export function lockActs/.test(read('client/game/js/panels/room-lock.js')));
  {
    const Ld = roomLayout({ w: 4, d: 6, h: 2.6, face: 0, openings: [{ dir: 'north', to: 'z_hall', wall: 'back', a: -0.45, b: 0.45, kind: 'door' }] });
    const o = Ld.spec.openings?.[0], inside = o && (await imp('client/shared/room-layout.js')).openingInside(Ld, o)?.at;
    const lk = [{ to: 'z_hall', dir: 'north', locked: true }];
    if (inside) {
      check('the door you stand at and face has its card', facedLock(Ld, lk, [inside[0], inside[1] - 0.5], [inside[0], inside[1] + 0.5])?.to === 'z_hall');
      check('the door behind you doesn\'t', facedLock(Ld, lk, [inside[0], inside[1] - 0.5], [inside[0], inside[1] - 1.5]) === null);
      check('a door across the room doesn\'t', facedLock(Ld, lk, [inside[0], inside[1] - 4], [inside[0], inside[1] - 3]) === null);
    } else check('a test room with a doorway lays out', false, JSON.stringify(Ld.spec.openings));
  }
  check('a shut door holds you inside, both ways', (fv.match(/!owDoorLets\(s, os?\)/g) || []).length >= 2);
  check('a lock that changes reaches the room you walk in GLASS', /room_locks: \(msg\) => \{ if \(freelookLocks\(msg\)\) return;/.test(disp) && /freelookLocks = ifLoaded/.test(lazy));
  // phase E: the storeys. Stairs, the floor under you, lift landings and coming out of the Stage's lift ride
  {
    const near = await imp('client/game/js/panels/glass/interiors-near.js');
    const at = (z, ops) => ({ gx: 5, gy: 7, M: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, z, 1], L: { spec: { openings: ops }, placed: [] } });
    const landing = at(0.3, [{ dir: 'in', kind: 'door', lift: true, to: 'z_car' }]);
    check('a lift car and its landing are both walked in GLASS', near.oneWorldBlocker({ spec: { car: true, openings: [] }, placed: [] }) === 'not-entry' && near.oneWorldBlocker(landing.L) === 'not-entry');
    check('out of the Stage\'s lift ride onto its landing, GLASS takes it', near.oneWorldTakes(landing, null, () => false, false, { fromLift: 'z_car' }));
    check('another car\'s landing isn\'t taken', !near.oneWorldTakes(landing, null, () => false, false, { fromLift: 'z_other' }));
  }
  {
    // the cut round a building on several tiles: read off the window map's po cells, never the rooms' boxes
    const i0 = fv.indexOf('export function cutFootprint'), body = fv.slice(i0, fv.indexOf('\n}\n', i0) + 2).replace('export ', '');
    const cutFootprint = new Function('CUT_TILE_REACH', body + '\nreturn cutFootprint;')(0.52);
    const cell = (po) => (po ? { kind: 'land', po } : { kind: 'land' });
    // a 5 by 5 window about 100,200; a 2 by 2 tower with its facade at 100,200 and quarters east and south of it
    const map = Array.from({ length: 5 }, (_, y) => Array.from({ length: 5 }, (_, x) => ((x === 3 && y === 2) || (x === 2 && y === 3) || (x === 3 && y === 3) ? cell([100, 200]) : cell())));
    const f = cutFootprint(map, 100, 200, 100, 200), one = cutFootprint(map, 100, 200, 99, 200);
    check('a 2 by 2 building is cut across its four tiles', f.square && f.cx === 100.5 && f.cy === 200.5 && Math.abs(f.reach - 1.02) < 1e-9, JSON.stringify(f));
    const side = cutFootprint(map, 100, 200, 101, 201);
    check('a side door on a tile of it is cut with the whole building', side.square && side.cx === 100.5 && side.cy === 200.5 && Math.abs(side.reach - 1.02) < 1e-9, JSON.stringify(side));
    check('a one-tile building is cut on its own tile', one.cx === 99 && one.cy === 200 && Math.abs(one.reach - 0.52) < 1e-9, JSON.stringify(one));
    check('the storey cut reads the map\'s footprint', /const f = cutFootprint\(s\.map, s\.gx, s\.gy, r\.gx, r\.gy\)/.test(fv));
  }
  {
    // phase C: a room's people, stood where the Stage stands them and handed to the street's figure
    const { placePeople, roomPeopleRecords } = await imp('client/game/js/panels/oneworld-people.js');
    const { token } = await imp('client/shared/person-token.js');
    const Lp = roomLayout({ w: 4, d: 6, h: 2.6, face: 0 });
    const ppl = [{ id: 'me' }, { id: 'npc_post', npc: true, at: [1, 2], face: [0, 1] }, { id: 'npc_free', npc: true, sex: 'female' }, { id: 'npc_bath', annex: true }, { id: 'npc_bed', posture: 'lying', on: 'nothere' }];
    const pl = placePeople(Lp, ppl, 'me');
    check('you aren\'t drawn in your own room, nor anybody in the en-suite', !pl.some((q) => q.p.id === 'me' || q.p.id === 'npc_bath'));
    check('somebody at a post stands there', pl.find((q) => q.p.id === 'npc_post')?.at.join() === '1,2');
    const free = pl.find((q) => q.p.id === 'npc_free');
    check('somebody nobody placed gets a spot on clear floor, and keeps it', !!free && placePeople(Lp, ppl, 'me').find((q) => q.p.id === 'npc_free')?.at.join() === free.at.join());
    const room = { gx: 10, gy: 20, L: Lp, M: roomToGlass(Lp, [0, 0], 0, 0) };
    const rec = roomPeopleRecords(room, ppl, 'me');
    check('the records are in absolute tiles about the building', rec.length >= 2 && rec.every((q) => Math.abs(q.x - 10) < 1 && Math.abs(q.y - 20) < 1 && Number.isFinite(q.hd)), JSON.stringify(rec[0]));
    {
      // somebody sat on a sofa stands on the floor under it, as the Room Stage's placeOf: the sit clip puts the hips on the
      // cushion. groundAt takes the sofa's climb top (0.44 m), which sat them at standing height
      const Ls = roomLayout({ w: 4, d: 6, h: 2.6, face: 0 }, [{ id: 'sofa1', name: 'a couch', arche: 'sofa', form: 'sofa', u: 0, v: 3, w: 2, d: 0.9, h: 0.85, turn: 0 }]);
      const rs = { gx: 10, gy: 20, L: Ls, M: roomToGlass(Ls, [0, 0], 0, 0) }, stood = { id: 'npc_x', npc: true, at: [1.5, 1] };
      const on = roomPeopleRecords(rs, [{ id: 'npc_s', npc: true, posture: 'sitting', on: 'sofa1' }, stood], 'me'), floor = roomPeopleRecords(rs, [stood], 'me')[0];
      const sat = on.find((q) => q.clip === 'sit' || /^sit/.test(q.clip || ''));
      check('somebody sat on a sofa is drawn from the floor under it, not its top', !!sat && !!floor && Math.abs(sat.z - floor.z) < 1e-6, JSON.stringify({ sat, floor }));
    }
    check('dressed by the street\'s own token',rec.find((q) => q.t === token('npc_free'))?.s === 1 && /import \{ token \} from '\.\.\/\.\.\/client\/shared\/person-token\.js'/.test(read('server/engine/street-actors.js')));
    check('the street view hands them to the frame and takes room_people', /roomPeople: owLeanFolk\(st, allRoomPeople\(st\)\)/.test(fv) && /const own = s\.inside \? owCrowd\(s\) : null/.test(fv) && /room_people: \(msg\) => \{ const own = freelookPeople\(msg\); if \(!own && freelookPeek\(msg\)\) return;/.test(disp));
    const { facedPerson } = await imp('client/game/js/panels/oneworld-people.js');
    const { personActs } = await imp('client/shared/room-acts.js');
    check('the person you face is on the card', facedPerson(Lp, ppl, 'me', [1, 1], [1, 1.5])?.id === 'npc_post');
    check('nobody behind you is', facedPerson(Lp, ppl, 'me', [1, 1], [1, 0.5])?.id !== 'npc_post');
    check('a person offers Talk first, and a dancer on shift her tips', personActs({ name: 'Mina' })[0].cmd === 'talk mina' && personActs({ name: 'Roxy', tip: true }).some((a) => a.cmd === 'tip roxy 50'));
    check('a person\'s card reads the one personActs', /acts: personActs\(who\)/.test(fv));
    {
      const { noteMoves } = await imp('client/game/js/panels/oneworld-people.js');
      const Lw = roomLayout({ w: 4, d: 6, h: 2.6, face: 0, openings: [{ dir: 'north', to: 'z_hall', wall: 'back', a: -0.45, b: 0.45, kind: 'door' }] });
      const rw = { gx: 10, gy: 20, L: Lw, M: roomToGlass(Lw, [0, 0], 0, 0) }, walks = new Map();
      const after = [{ id: 'npc_in', npc: true }];
      noteMoves(walks, Lw, { came: [{ id: 'npc_in', from: 'z_hall' }] }, [], after, 'me', 1000);
      const mid = roomPeopleRecords(rw, after, 'me', walks, 1200);
      check('somebody coming in walks from the doorway', walks.has('npc_in') && mid[0]?.clip === 'walk' && mid[0].gd > 0, JSON.stringify(mid[0]));
      const done = roomPeopleRecords(rw, after, 'me', walks, 1e9);
      check('and stands at their spot once they\'re in', done[0]?.clip !== 'walk' && !walks.has('npc_in'));
      const w2 = new Map();
      noteMoves(w2, Lw, { gone: [{ id: 'npc_in', to: 'z_hall' }] }, after, [], 'me', 1000);
      // the server walked somebody along a route, and says where they are once they're there: they're not walked it again
      const { routesOf } = await imp('client/game/js/panels/oneworld-people.js');
      const onIt = [{ id: 'npc_r', npc: true, posture: 'standing', at: [0, 1], route: { path: [[0, 1], [0, 5]], ms: 3600 } }], there = [{ id: 'npc_r', npc: true, posture: 'standing', at: [0, 5] }];
      const w3 = new Map(), rts = routesOf(onIt, 1000);
      noteMoves(w3, Lw, {}, onIt, there, 'me', 4700, rts);
      const w4 = new Map(); noteMoves(w4, Lw, {}, onIt, there, 'me', 2800, rts);
      check('somebody at the end of a route is not walked it again, and one stopped half-way goes on from there', !w3.has('npc_r') && Math.abs((w4.get('npc_r')?.len ?? 0) - 2) < 0.3, JSON.stringify([w3.get('npc_r')?.len, w4.get('npc_r')?.len]));
      check('somebody leaving walks to the door and is drawn till they\'re through', w2.has('npc_in') && roomPeopleRecords(rw, [], 'me', w2, 1100).length === 1 && roomPeopleRecords(rw, [], 'me', w2, 1e9).length === 0);
    }
    {
      const lay = await imp('client/shared/room-layout.js');
      const Lc = roomLayout({ w: 8, d: 8, h: 3, face: 0 }, [{ id: 'c', name: 'counter', form: 'tradecounter', arche: 'surface', u: 0, v: 5, w: 3, d: 0.8, h: 1.05, turn: 0 }]);
      const spots = lay.lineSpots(Lc, lay.linePoints(Lc)[0], 5).map((q) => q.at.join());
      const crowd = placePeople(Lc, Array.from({ length: 8 }, (_, i) => ({ id: 'npc_' + i, npc: true })), null);
      check('some customers queue at a counter, one behind another', crowd.filter((q) => spots.includes(q.at.join())).length >= 1 && crowd.filter((q) => spots.includes(q.at.join())).every((q, i, a) => a.findIndex((r) => r.at.join() === q.at.join()) === i));
    }
    {
      const { routesOf } = await imp('client/game/js/panels/oneworld-people.js');
      const crossing = [{ id: 'npc_r', npc: true, route: { path: [[-1, 1], [1, 4]], ms: 4000 } }], rts = routesOf(crossing, 0);
      const rm = { gx: 10, gy: 20, L: Lp, M: roomToGlass(Lp, [0, 0], 0, 0) };
      const half = roomPeopleRecords(rm, crossing, 'me', null, 2000, rts)[0], end = roomPeopleRecords(rm, crossing, 'me', null, 1e9, rts)[0];
      const endAt = roomPeopleRecords(rm, [{ id: 'npc_r', npc: true, at: [1, 4] }], 'me')[0];
      check('somebody the server sends across the room walks their route, and stands at its end', half?.clip === 'walk' && end?.clip !== 'walk' && Math.abs(end.x - endAt.x) < 1e-9 && Math.abs(end.y - endAt.y) < 1e-9);
    }
    check('in a conversation the camera comes in on their face and goes back after, and you don\'t walk', /window\.addEventListener\('npc:talk'/.test(fv) && /if \(st\.foot\) owTalkTick\(st, now\);/.test(fv) && /st\.inside\?\.talkCam \? st\.inside\.talkCam\.z :/.test(fv) && /if \(s\.inside\?\.talkCam\) return \[x0, y0\];/.test(fv));
    check('Talk turns you to face them', /if \(a\.verb === 'talk' && piece\?\.person\) owFace\(s, piece\.person\.id\);/.test(fv) && /r\.t === personToken\(id\)/.test(fv));
    // a bar's bottles, what's in them and a fire's flames come out of the window glass to be drawn whatever the shutters
    // do; a pane doesn't (the bottles were never drawn in GLASS till 2026-12-27, nor a flame till 2026-12-29)
    {
      const { furnitureGlass } = await imp('client/game/js/panels/room-interiors.js'), { roomLayout: lay } = await imp('client/shared/room-layout.js'), { buildRoom: mesh } = await imp('client/game/js/panels/gl/room-mesh.js');
      const spec = { w: 6, d: 7, h: 3, unit: 'm', door: [1.2, 2.1], finish: 'fine', tier: 3, windows: [{ wall: 'front', a: -2.6, b: 0.8, y0: 0.05, y1: 2.9, kind: 'curtain' }] };
      const bar = { id: 'bar', name: 'back bar', arche: 'surface', form: 'barwall', spot: { wall: 'left', along: 3.5 } };
      const bare = mesh(lay(spec, []), {}).glass, full = mesh(lay(spec, [bar]), {}).glass, hung = furnitureGlass(full), mats = new Set();
      for (let i = 0; hung && i < hung.n; i++) mats.add(hung.data[i * 12 + 11]);
      check('a room\'s windows stay out of its furniture\'s glass', bare.n > 0 && furnitureGlass(bare) === null, `${bare.n} vertices of pane`);
      check('a bar\'s bottles and drinks are drawn in GLASS', !!hung && mats.has(4) && mats.has(44) && hung.n === full.n - bare.n, `${hung?.n} of ${full.n - bare.n}`);
      const trough = { id: 'fire', name: 'fire trough', arche: 'fireplace', form: 'firetrough', spot: { at: [0, 3.5], turn: 0 } }, burn = furnitureGlass(mesh(lay(spec, [trough]), {}).glass); let flames = 0;
      for (let i = 0; burn && i < burn.n; i++) if (burn.data[i * 12 + 11] === 43) flames++;
      check('a fire\'s flames, coals and dial are drawn in GLASS', flames >= 36, `${flames} vertices of fire`);
      check('and the layer draws them', /if \(!p\.hung\) continue; gl\.uniform3fv\(u\('uTint'\), p\.tint\)/.test(read('client/game/js/panels/gl/interiors.js')));
    }
    check('windshield draws them', /drawRoomPeople\(ctx, cam, v, wcx, wcy, night, now, FAR_F\);/.test(read('client/game/js/panels/windshield.js')));
  }
  {
    // phase D: a room's lamps follow its switch (the Stage's own, one store) and its mains
    const { litOf } = await imp('client/shared/room-lights.js');
    check('a room with no power is dark, one with power and its switch on lit', !litOf('z_nowhere', 'off') && litOf('z_nowhere', 'on') && litOf('z_nowhere', undefined));
    check('a piece moved in a room walked in GLASS builds the room again, its old mesh drawn till then', fv.includes('if (owRepiece(msg.zone, I.pieces)) keepInteriors') && fv.includes('r.ver = (r.ver || 0) + 1'));
    check('a MORPHEX pod in a room walked in GLASS runs the Stage sequence, its halves out of the mesh', fv.includes('M.ui = m.createMorphex({ L: r.L, piece: q') && fv.includes('r.hideMesh?.([], q.id);') && fv.includes('M.room.morphExtra = f.props?.n') && disp.includes('if (visual && freelookMorphex()) { closeMorphexPanel(); return; }'));
    check('a room glows light it as plain points through the vat lights', read('client/game/js/panels/gl/interiors.js').includes('V && V.e === e ? V.light : glowLight(e.r, ox, oy)') && fv.includes('M.room.morphGlows = f.glows?.length') && fv.includes('r.glowLive = g.length ? g : null'));
    check('a room halos are added over the picture by the beasts halo shader', read('client/game/js/panels/gl/interiors.js').includes('layerProgram(gl, HALO_VS, linearOut(HALO_FS)') && fv.includes('M.room.haloLive = f.halos?.n'));
    check('the arrange mode runs over a room walked in GLASS, its walls down in the room override and its picking on the GLASS lens', fv.includes('ra.createArrange({ root: s.root, host: s.root, S, R, rebuild') && fv.includes('r.override(A.ui?.on ? A.ui.cut(rm.buildRoom(S.L, opts)) : null)') && read('client/game/js/panels/room-arrange.js').includes('hr = ray ? ray(x / w, y / h) : null') && read('client/game/js/panels/room-interiors.js').includes('override(m) {') && disp.includes("if (freelookArrange('arranged', msg)) return;"));
    check('a studio set claiming a room walked in GLASS is the TV live stage over it, asked again as its people change', fv.includes("owRaw({ type: 'room_set', zone: msg.zone })") && fv.includes('O.ui = createStudioFloor(s.root') && disp.includes('room_set: (msg) => { if (freelookSet(msg)) return;'));
    check('a stadium room walked in GLASS has its champion board, banners and signs by room-stadium.js, and never the ice', fv.includes('const ui = stadMod.createRoomStadium({ R, host });') && fv.includes('...(I.stadDecals || [])') && fv.includes("setUnder: () => {}"));
    check('a rink room in GLASS waits behind its switch, its openings painted with the arena picture where they land on the screen', read('client/game/js/panels/glass/interiors-near.js').includes('if (sp.rink && !RINK_IN_GLASS.on) return') && fv.includes('K.ui.tick(now, { eye: M.eye') && read('client/game/js/panels/gl/interiors.js').includes('vec2 viewUv() { return gl_FragCoord.xy / max(uViewPx') && /if \(uScreenOn > 1\.5\) \{[^}]*d\.yz \/ max\(d\.x, 1e-6\) : viewUv\(\);\s*q\.y = 1\.0 - q\.y;/.test(read('client/game/js/panels/gl/interiors.js')));
    // Its outline is drawn off the same mesh and stops at the same height as the room does (`top`). Uncut, the slab over the
    // Zamboni bay was solid ink across half the floor of the Stands, which has the bay under it (2026-12-26)
    { const { INK_CUT_VS, INK_CUT_FS } = await imp('client/game/js/panels/gl/ink.js'), gi = read('client/game/js/panels/gl/interiors.js');
      check('a room\'s ink is cut at the height the room is, and the cut really goes into the shaders', gi.includes('layerProgram(gl, INK_CUT_VS, INK_CUT_FS') && gi.includes("gl.uniform2f(iu('uCut'), Number.isFinite(top)") && gi.includes('x.over ? null : r.top')
        && /vInkP = aPos;/.test(INK_CUT_VS) && /if \(uCut\.y > 0\.5 && vInkP\.y > uCut\.x\) discard;/.test(INK_CUT_FS)); }
    // The ice by the way you're looking (RENDER_TUNE.footRink): drawn only with an opening onto it in the picture
    { const cut = (a, b) => { const i = fv.indexOf(a); return fv.slice(i, fv.indexOf(b, i)); };
      const F = new Function('roomPt', 'BATCH_STRIDE', 'const RINK_NEAR = 1.2;' + cut('export function rinkAxes(', '// Whether any opening onto the ice').replace('export ', '') + cut('export function rinkInView(', '\n}\n').replace('export ', '') + '\n}\nreturn { rinkAxes, rinkInView };')((M, p) => apply(M, p), 3);
      const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
      // looking down +z with +y up: an opening a metre square, three metres off along `dir`
      const eye = { ray: (sx, sy) => [sx * 2 - 1, 1 - sy * 2, 1] }, A = F.rinkAxes(eye, I4);
      check('the ice\'s camera reads its way, right and up off the view', [[A.f, [0, 0, 1]], [A.r, [1, 0, 0]], [A.u, [0, 1, 0]]].every(([p, q]) => p.every((x, i) => near(x, q[i]))), JSON.stringify(A));
      const pane = (x, z) => { const q = [[x - 0.5, -0.5, z], [x + 0.5, -0.5, z], [x + 0.5, 0.5, z]]; return [{ M: I4, holes: () => ({ data: [...q, q[0], q[2], [x - 0.5, 0.5, z]].flat(), n: 6 }) }]; };
      const seen = (x, z) => F.rinkInView(pane(x, z), [0, 0, 0], A, 1, 1);
      check('the arena is drawn with an opening ahead or just past the edge, and not with it behind or well to the side', seen(0, 3) && seen(3.9, 3) && !seen(0, -3) && !seen(6, 3) && !seen(-6, 3) && !F.rinkInView([{ M: I4, holes: () => null }], [0, 0, 0], A, 1, 1)); }
    // every way onto the ice in the Gardens has the ice painted into it, the Press Box's glass included (until 2026-12-26
    // that one looked out at a brick wall), and no street daylight comes in through any of them
    { const { openHoles } = await imp('client/game/js/panels/room-interiors.js'), { roomPanes, roomOutWalls } = await imp('client/game/js/panels/glass/interiors-near.js'), { roomSpecOf } = await imp('client/shared/room-layout.js'), { buildRoom } = await imp('client/game/js/panels/gl/room-mesh.js');
      for (const id of ['stands', 'rinkside', 'bay', 'pressbox']) {
        const z = JSON.parse(read(`content/zones/zone_slush_${id}.json`)), L = roomLayout(roomSpecOf(z.flags)), q = L.spec.windows[0], b = openHoles(L);
        check(`the ice is painted into the ${id}'s way onto it`, b?.n === 6 * L.spec.windows.length && L.spec.windows.every((w) => w.kind === (z.flags.room.rink.open[0].glass ? 'curtain' : 'open')));
        if (!b || q.wall !== 'front') continue;
        const at = [...Array(b.n).keys()].map((k) => L.local([b.data[k * 12], b.data[k * 12 + 1], b.data[k * 12 + 2]])), us = at.map((p) => p[0]), out = Math.max(...at.map((p) => p[1]));
        check(`and it covers the ${id}'s opening, behind any frame in it`, Math.min(...us) <= q.a + 1e-3 && Math.max(...us) >= q.b - 1e-3 && (q.kind === 'open' ? near(out, 0, 1e-3) : out < -0.148), `${Math.min(...us)}..${Math.max(...us)} at ${out}`);
        const M = roomToGlass(L, [0, 0], 0, 0);
        check(`and the street isn't drawn behind the ${id}'s`, roomPanes(L.spec, L, M).length === 0 && roomOutWalls(L.spec, L, M).length === 0);
        if (id === 'pressbox') check('no daylight comes in through a press box\'s glass', buildRoom(L, { seed: 1, lampOn: true }).windows.length === 0);
      } }
    check('the resurfacer stands in its bay in GLASS and drives out at the break, made again only while it moves', fv.includes('mc.into(b);') && fv.includes('r.machineExtra = b.n'));
    check('examining a trophy case in GLASS takes the camera round its Cup by room-closeup.js, and puts you back after', fv.includes('C.ui = rc.createCloseup({ host: s.root, target') && fv.includes('owTakeCam(s, C.room, C.home') && fv.includes("a.verb === 'examine' && piece"));
    { const g = read('client/game/js/panels/gl/interiors.js').split(String.fromCharCode(13)).join(''), at = g.indexOf('\n  return {\n'), end = g.indexOf('\nexport ', at); check('the interiors layer declares no state below its return, where a let or const is never set', at > 0 && !/\n  (let|const) /.test(g.slice(at, end > 0 ? end : undefined))); }
    check('the other animals in a room are drawn in GLASS by the beasts batch the Stage uses', fv.includes('beastMod.beastsBatch(r.L, list') && fv.includes('r.beastExtra = batch.n'));
    check('GLASS keeps the one light switch', /import \{ litOf, switchOf, saveSwitch \} from '\.\.\/\.\.\/\.\.\/shared\/room-lights\.js'/.test(fv) && !/function switchOf/.test(fv) && /const lit = b\.ship && shipsDark\.has\(b\.ship\) \? \(\) => false : owLit;/.test(fv) && /interiorRoomsOf\(b, \{ shift, lampOn: lit, lampLevel: owLevel(, drawn: owDrawn)?(, was: by)? \}\)/.test(fv));
    // THE OPENING ONTO A RINK IS NEVER BLACK: till the arena can draw, an empty one is painted from the same eye (rink/standin.js)
    {
      const { createStandin } = await imp('client/game/js/panels/rink/standin.js');
      const at = (sport, eye, f) => {
        let fills = 0, pts = 0, bad = 0;
        const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'fill' ? () => { fills++; } : k === 'moveTo' || k === 'lineTo' ? (x, y) => { pts++; if (!Number.isFinite(x) || !Number.isFinite(y)) bad++; } : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
        const S = createStandin({ createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
        return { first: S.draw(sport, eye, f, 1, 0.56), again: S.draw(sport, eye, f, 1, 0.56), fills, pts, bad };
      };
      for (const [sport, eye, f] of [['hockey', [46.9, 101.7, 16], [0, -1, 0]], ['baseball', [0, -60, 30], [0, 1, 0]]]) {
        const q = at(sport, eye, f);
        check(`an empty ${sport === 'hockey' ? 'rink' : 'park'} is drawn at once while the real one loads`, q.first === true && q.fills > 60 && q.pts > 200 && q.bad === 0, JSON.stringify(q));
        check('and isn\'t painted again while you stand still', q.again === false);
      }
      const rk = read('client/game/js/panels/room-rink.js');
      check('the opening takes the empty one until the real one\'s GL is up', /const up = !!\(view\?\.turns && seat\);\s*stillUp = !up;/.test(rk) && /return stillUp \? still\?\.canvas/.test(rk) && fv.includes('const cv = K.ui.canvas;'));
    }
    // a room's own dimmer reaches the lamps drawn in GLASS, and turns its vats up as it turns them down (2026-12-27: it didn't)
    {
      const { interiorRoomsOf: rms } = await imp('client/game/js/panels/room-interiors.js');
      const room = (dim) => rms({ tile: { x: 0, y: 0 }, rooms: [{ zone: 'zone_dim_' + dim, spec: { w: 6, d: 6, h: 3, unit: 'm', door: [0, 1], finish: 'plain', tier: 2, ...(dim ? { dim } : {}) }, frame: { entry: [0, 0], side: 0, face: 0, floor: 0 }, pieces: [] }] }, { lampOn: () => true, lampLevel: () => 1 })[0];
      const lo = room(0.1), hi = room(0);
      check('a dimmed room\'s lamps are dimmed in GLASS', !!lo && !!hi && Math.abs(lo.lampLevel - 0.1) < 1e-9 && hi.lampLevel === 1, `${lo?.lampLevel} ${hi?.lampLevel}`);
      check('and its vats lit harder for it', /gain: dim \? 1 \+ 1\.6 \* \(1 - dim\) : 1 \}/.test(fv));
      check('put in a room, the loading cover stays until it\'s on screen', /else if \(freelookJumped\(\)\) \{ roomOpening\(\); roomVeilOff\(\); \}/.test(disp) && /!glInteriorUp\(s\.id, I\.room\.key\)\) return false;/.test(fv) && /rooms\.vatsIn\(e\.r\)/.test(read('client/game/js/panels/gl/context.js')));
    }
    check('the dimmer scales a room\'s lamp, and - and = work it inside', /lamp: on && !r\.spec\?\.unlit \? LAMP_RGB\.map\(\(c\) => c \* Math\.max\(0\.1, Math\.min\(1, Number\(lampLevel\(r\.zone\)\) \|\| 1\)\) \* \(Number\(r\.spec\?\.dim\) \|\| 1\)\) : null/.test(read('client/game/js/panels/room-interiors.js')) && /k === '-' \|\| k === '_' \|\| k === '=' \|\| k === '\+'/.test(fv));
    check('the mains and L relight the rooms drawn in GLASS', /room_power: \(msg\) => \{ freelookPower\(msg\);/.test(disp) && /k === 'l'[^\n]*saveSwitch\(z, !sw\.on, sw\.level\); owRelight\(s\);/.test(fv));
  }
  check('taken from the Stage, you stand inside the way back to the room it last showed', /const back = !from && was\?\.zone \? ops\.find\(\(q\) => q\.to === was\.zone && \(q\.dir \|\| q\.lift\)\) : null;/.test(fv));
  check('a step through a doorway the server never answers asks where it has you, and goes again only if still in the old room, never put back', (fv.match(/owGoing\(s, x0, y0, os\.dir\);/g) || []).length >= 1 && /if \(g\.dir && g\.tries < 3\) \{ g\.tries\+\+; g\.t = performance\.now\(\); g\.asked = true; s\.foot\.onMove\('room'\); return; \}/.test(fv) && /if \(gq\?\.asked && gq\.dir && msg\.zone === gq\.zone && from\.zone !== msg\.zone\) \{[^\n]*s\.foot\.onMove\(gq\.dir\); return true; \}/.test(fv) && /if \(st\.foot\) owGoingTick\(st, flash\);/.test(fv) && /if \(s\.inside\) s\.inside\.going = null;/.test(fv));
  check('no answer, but the server has you in the new room: you stay and the room is asked for again', /if \(state\.currentZone && state\.currentZone === I\.zone\) \{ I\.going = null; s\.foot\.onMove\('room'\); return; \}/.test(fv));
  check('a reconnect while walking a room in GLASS asks for the room again', /if \(wasReconnect && freelookInside\(\)\) sendCmdSilent\('room'\);/.test(disp));
  {
    const css = read('client/game/js/panels/oneworld-card.css');
    check('the card hides the street view\'s hint and stands above the walking ring', /\.fl-root:has\(\.ow-card:not\(\[hidden\]\)\) \.fl-hint \{ display: none; \}/.test(css) && /html\[data-density="compact"\] \.fl-root:has\(\.fc-ring\) \.ow-card \{ bottom: 160px; \}/.test(css));
  }
  check('a room is taken in GLASS only for a building inside the view\'s window', /if \(!room \|\| !inWindow \|\| !oneWorldRoom\(s, room, fromLift(, [^)]*)?\)\)/.test(fv));
  // a room asked for in the world (room world: a login, the room button) is taken though you didn't walk to it
  check('a login in a room with no street door is taken in GLASS (room world), and only on that request', /oneWorldRoom\(s, room, fromLift, !!msg\.world && !s\.inside\)/.test(fv) && /if \(why === 'not-entry' && arrive\) return true;/.test(read('client/game/js/panels/glass/interiors-near.js')));
  {
    // phase D: the outside through a room's windows, by the Stage's own ear
    const { earOf } = await imp('client/game/js/panels/oneworld-sound.js');
    const Le = roomLayout({ w: 4, d: 6, h: 2.6, face: 0 }), spec = { w: 4, d: 6, windows: [{ wall: 'front', a: -1, b: 1 }] };
    const e = earOf(Le, spec, [0.5, 3], [0.5, 2], 90, 2, 1000, 12, 'rain');
    check('the ear hears the nearest window, facing the way you look', e.spot?.out?.join() === '0,-1' && e.near === 3 && e.pose.fwd[1] === -1 && e.storey === 2, JSON.stringify(e.spot));
    check('the street view plays it inside and stops it out, parked or closed', /if \(st\.foot\) owSoundTick\(st\);/.test(fv) && (fv.match(/s\.owSound\.stop\(\); s\.owSound = null;/g) || []).length >= 4);
  }
  check('a lift car comes once a landing, the copy where it\'s parked taken, its floors on the card, the same spot after a ride', /rooms\.push\(\{ zone: id, key: id \+ '@' \+ stop\.zone, stop: stop\.zone, spec, pieces, frame, lift: panelOf\(id, stop\.ground \? null : stop\.zone\) \}\);/.test(read('plugins/roomstage/index.js')) && /\.\.\.\(lift\.parked \? \{ parked: lift\.parked \} : \{\}\)/.test(read('plugins/roomstage/index.js')) && /const room = liftCopy\(s, msg\.zone, msg\.lift\);/.test(fv) && /cmd: `floor \$\{f\.n\}`/.test(fv) && /owRide\(s, from\.room, room\)/.test(fv) && /bk = \(r\.key \|\| r\.zone\)/.test(read('client/game/js/panels/room-interiors.js')));
  check('a doorway inside takes you to the room past it where you stand, the moment its line is crossed; a flight by owStairTick', /function owThrough\(L, pa, pb\)/.test(fv) && /const next = \(s\.interiors \|\| \[\]\)\.find\(\(q\) => q\.zone === os\.to && \(\(q\.gx === I\.gx && q\.gy === I\.gy\) \|\| voidTo\(q\)\) && \(!q\.stop \|\| q\.stop === I\.zone\)\);/.test(fv) && /\/\/ a doorway: you're in the next room, where you stand, now\n\s*I\.room = next;[^\n]*\n[^\n]*\n\s*return true;/.test(fv) && /if \(r\) return r === I\.room;/.test(fv) && /function owStairTick/.test(fv) && /owStairTick\(st\)/.test(fv));
  check('inside, the eye stands off the floor under you on any storey', /s\.z \* footEye\(st, dt\) \+ footStand\(st, dt, now\)/.test(fv) && /rest = \(\) => \(s\.inside \? owFloorShown\(s, dt, now\) : footLift\(s, dt\)\)/.test(fv) && /function owFloorShown\(s, dt, now\) \{\s+const z = owFloorZ\(s\)/.test(fv) && /L\.groundAt\(p\[0\], p\[1\], s\.inside\.groundOf === r \? s\.inside\.ground : undefined\)/.test(fv));
  check('a lift\'s doors from its landing, and a flight to a floor that isn\'t here yet, send the move and keep you there', /if \(os\.lift \|\| os\.kind === 'stair'\) \{\n\s*const t = performance\.now\(\);\n\s*if \(t - \(I\.liftAsked \|\| 0\) > OW_LIFT_MS\) \{ I\.liftAsked = t; s\.foot\.onMove\?\.\(os\.dir\); \}\n\s*return false;/.test(fv));
  check('a room over your head, and a cellar under your feet, are drawn with no depth pull, so neither comes through your ceiling or floor', /const over = pull && e\.r\.M\[14\] > eyeW\[2\], below = pull && e\.r\.M\[14\] < -0\.05 && eyeW\[2\] > 0;\n\s*if \(over \|\| below\) gl\.polygonOffset\(0, 0\);/.test(read('client/game/js/panels/gl/interiors.js')));
  check('a room GLASS cannot take stays as text, and the game never loads the Stage', /sendCmdSilent\('room close'\)/.test(disp) && !/import\('\.\/panels\/room-stage\.js'\)/.test(disp));
  const vm = glassActs({ id: 'vm', name: 'Soda Machine', form: 'vendor', vend: { menu: [{ item: 'cola', label: 'Cola', price: 3 }] } });
  check('a vending machine offers its flavours as typed verbs', vm[0]?.cmd === 'vend soda machine cola' && vm.some((a) => a.verb === 'nudge') && /const acts = vendorActs;/.test(read('client/game/js/panels/room-vendor.js')));
  check('a seat offers sitting', glassActs(pcs[1], [{ piece: 'sofa' }]).some((a) => a.verb === 'sit'));
  check('the Stage aims with the shared sum', /return roomAim\(L, at, fu, fv, opts\.aimable\)/.test(read('client/game/js/panels/room-walk.js')));
  // sitting, as the Stage's runAct and onSit do it
  const sat = glassActs(pcs[1], [{ piece: 'sofa' }], { sat: true });
  check('sat, Get up comes first and there\'s no sitting again', sat[0]?.verb === 'stand' && !sat.some((a) => a.verb === 'sit' || a.verb === 'lie'));
  const lounger = [{ piece: 'l', lie: true, verb: 'lie' }], sofaSeats = [{ piece: 's', verb: 'sit' }, { piece: 's', lie: true, verb: 'lie' }];
  check('Sit down takes a sitting seat, Lie down a lying one', seatFor(sofaSeats, 's', 'sit') === sofaSeats[0] && seatFor(sofaSeats, 's', 'lie') === sofaSeats[1]);
  check('a sit on a piece with only places to lie lies', seatFor(lounger, 'l', 'sit') === lounger[0]);
  check('a piece with no seat has none', seatFor(sofaSeats, 'x', 'sit') === null);
  check('a seat with its own verb sends it', sitCmd({ verb: 'poop' }, { name: 'toilet' }) === 'poop toilet' && sitCmd({ lie: true }, { name: 'bed' }) === 'lie bed');
  check('sat, the eye is the seat\'s and a step gets you up', /st\.inside\?\.sat \? st\.inside\.sat\.z/.test(fv) && /if \(s\.inside\?\.sat\) return \[x0, y0\]/.test(fv) && /s\.inside\?\.sat && down && !e\.repeat && FOOT_KEYS\.has\(k\)\) owStand\(s\)/.test(fv));
  check('a click on the picture holds the card', /bindFootPointer\(glass, freeCam, \(e\) => owClick\(self, e, glass\),/.test(fv));
  check('the street view keeps the room\'s pieces and ticks the card', /pieces: msg\.pieces \|\| \[\]/.test(fv) && /owCardTick\(st, now\)/.test(fv) && /s\.owCard\.key\(k\)/.test(fv));
  check('freelook-view compares storeys with sameStorey, never L.floor', !/L\.floor\s*!==\s*I\.room\.L\.floor/.test(read('client/game/js/panels/freelook-view.js')));
}

// THE CLONE HALL IN GLASS (phase F): the fluid, the machines, the sleepers and the monitors, as on the Stage
{
  const gi = read('client/game/js/panels/gl/interiors.js'), fv = read('client/game/js/panels/freelook-view.js'), rv = read('client/game/js/panels/gl/room-vat.js');
  const ri = read('client/game/js/panels/room-interiors.js'), disp = read('client/game/js/dispatch.js');
  // the eye the vat layer is handed is the camera's own: column 2 of the inverse view-projection, as GLASS's eyePos has it
  const { viewProjMatrix, eyePos } = await imp('client/game/js/panels/gl/camera.js');
  const { invert } = await imp('client/game/js/panels/gl/core/mat4.js');
  let worst = 0;
  for (const [h, back, pitch] of [[0.3, 0, 0], [2.1, 1.5, 0.2], [-1.2, 0.4, -0.35]]) {
    const cam = { sinh: Math.sin(h), cosh: Math.cos(h), back, fx: 3.2, fy: -1.7, EH: 0.14, pitch, FL: 900, W: 1600, depth: 900, horizonY: 450, near: 0.02 };
    const Vi = invert(viewProjMatrix(cam, 900), new Float64Array(16)), E = [Vi[8] / Vi[11], Vi[9] / Vi[11], Vi[10] / Vi[11]], P = eyePos(cam);
    worst = Math.max(worst, Math.hypot(E[0] - P[0], E[1] - P[1], E[2] - P[2]));
  }
  check('the vat layer is handed the camera\'s own eye, off the inverse view-projection (' + worst.toExponential(1) + ' tiles off)', worst < 1e-6);
  // THE FLOOR'S PULL. Inside, the floor beats the street's ground by polygonOffset's slope half, worked out here for the
  // floor alone: given to every face, a wall section's end, seen edge on, came through the window frame beside it as a
  // hairline up the wall (2026-12-30). It has to be what polygonOffset gave the floor, or the paving comes back through it.
  {
    const { floorPullOf } = await imp('client/game/js/panels/gl/interiors.js');
    let off = 0, most = 0;
    for (const [h, pitch, EH, zf, W, H] of [[0.3, 0, 0.09, 0, 900, 900], [2.1, 0.5, 0.09, 0, 799, 564], [-1.2, -0.3, 0.46, 0.37, 1600, 900], [0.8, 1.1, 0.09, 0.005, 640, 360]]) {
      const cam = { sinh: Math.sin(h), cosh: Math.cos(h), back: 0, fx: 3.2, fy: -1.7, EH, pitch, FL: 0.6 * W, W, depth: 0.6 * W, horizonY: H / 2, near: 0.045 };
      const vp = viewProjMatrix(cam, H), Vi = invert(vp, new Float64Array(16));
      // three points of the floor on the screen, a pixel or more apart, and the depth's slope across them
      const at = (x, y) => { const p = [x, y, zf, 1], c = [0, 1, 2, 3].map((i) => vp[i] * p[0] + vp[4 + i] * p[1] + vp[8 + i] * p[2] + vp[12 + i]); return [(c[0] / c[3] + 1) * W / 2, (c[1] / c[3] + 1) * H / 2, (c[2] / c[3] + 1) / 2]; };
      const [A, B, C] = [at(3.2 + 0.4 * Math.sin(h), -1.7 - 0.4 * Math.cos(h)), at(3.3 + 0.5 * Math.sin(h), -1.7 - 0.5 * Math.cos(h)), at(3.1 + 0.5 * Math.sin(h), -1.8 - 0.4 * Math.cos(h))];
      const d = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
      const gx = ((B[2] - A[2]) * (C[1] - A[1]) - (C[2] - A[2]) * (B[1] - A[1])) / d, gy = ((C[2] - A[2]) * (B[0] - A[0]) - (B[2] - A[2]) * (C[0] - A[0])) / d;
      const want = 2 * Math.max(Math.abs(gx), Math.abs(gy)), got = floorPullOf(Vi, zf, W, H) / 2;   // window depth, by a factor of -2
      off = Math.max(off, Math.abs(got / want - 1)); most = Math.max(most, got * 2);
    }
    check('the floor of the room you\'re in is pulled as far as polygonOffset pulled it (' + (off * 100).toFixed(3) + '% off, ' + most.toFixed(4) + ' at most)', off < 1e-3 && most < 0.02, `${off} ${most}`);
    check('…and only what faces up at the floor is: no wall or furniture takes a slope pull', /slope = Vf \? 0 : INTERIOR_TUNE_SLOPE;\n\s*if \(pull\) \{ gl\.enable\(gl\.POLYGON_OFFSET_FILL\); gl\.polygonOffset\(slope, INTERIOR_TUNE_PULL\); \}/.test(gi)
      && gi.includes('if (uFloorPull > 0.0 && aNor.y > 0.9 && aPos.y < uFloorTop) gl_Position.z -= uFloorPull * gl_Position.w;') && /export const INTERIOR_LIGHT = \{ floorPull: 1,/.test(gi));
    check('…and what lies on it faces up, so it goes with it', ['room-mess.js', 'room-marks.js'].every((f) => read('client/game/js/panels/' + f).includes('n: [0, 1, 0]')));
    // without the pull a row's own comic lines came through it: each board's, moved along, over the next board
    const { INK_VS } = await imp('client/game/js/panels/gl/ink.js');
    check('…and a room\'s comic line sits at the depth of where it lands, so a wall in sections shows no join', /uInkEye\.w > 1\.5 && L > 1e-4 && c\.z \+ c\.w > 0\.0 \? landed\(c, cn - c, dir, px\)/.test(INK_VS) && gi.includes('INTERIOR_LIGHT.floorPull && !ol ? 2 : 1'));
  }
  check('a vat hall\'s vats run in GLASS by the Stage\'s own layer, through the room\'s matrix', /import\('\.\/room-vat\.js'\)/.test(gi) && /vatMod\.createVatLayer\(gl, \{\}\)/.test(gi) && /vp: multiply\(vp, M, new Float32Array\(16\)\)/.test(gi) && /vatLayer\.draw\(V\.vp, V\.eye, w, h, \{ now, amb, lin: LIN\.out > 0 \}\);/.test(gi) && /vatLayer\.step\(now, V\.eye\);/.test(gi) && /vatLive: !lod && room\.vatLive \? room\.vatLive : null, figLive: !lod && room\.figLive \? room\.figLive : null, catLive: !lod && room\.catLive \? room\.catLive : null, (glowLive: [^,]+, )?(haloLive: [^,]+, )?vatsNow: room\.vatsNow/.test(read('client/game/js/panels/glass/interiors-near.js')));
  check('the room you\'re in draws its close-up figures (the lying, the sleepers) and the vats over them', /if \(FV\) tris \+= liveDraw\(FV, light\);/.test(gi) && /if \(V\.live\) tris \+= vatDraw\(V\);/.test(gi) && /if \(st\.foot\) owFigTick\(st, now\);/.test(fv) && /lyingBodies\(r\.L, I\.people, I\.you, I\.walks, now, I\.routes\)/.test(fv) && /V\.bodies = \[\.\.\.sl\.vatSleepers\(r\.L, vs, t\), \.\.\.coming\];/.test(fv));
  // the partials: locked doors' leaves and hologram, vending machines, the sets' foil and the join, the TV under the pointer
  {
    const ni = read('client/game/js/panels/glass/interiors-near.js'), lc = read('client/game/js/panels/room-lock.css');
    check('a locked doorway in GLASS has its steel leaves and the hologram off its reader, by room-lock.js', /if \(st\.foot\) owLockTick\(st, now\);/.test(fv) && /lockMod\.m\.createRoomLocks\(\{ host, send:/.test(fv) && /r\.lockExtra = K\.batch\?\.n \? \{ batch: K\.batch, ver: K\.ver \} : null;/.test(fv) && /if \(lockLetsThrough\(k\)\) \{\s*\(k\?\.wing \? s\.owWingLock : s\.owLock\)\?\.ui\.enter\(o\.to\);[\s\S]{0,400}?s\.foot\.onMove\?\.\(`open door \$\{k\.dir\}`\);[\s\S]{0,40}?return true;/.test(fv) && (fv.match(/owLockStop\(s\);/g) || []).length >= 4);
    check('the hologram is styled over the street view', !/(^|[,}\s])#room-stage \./m.test(lc) && /\.fl-root \.rl-layer/.test(lc));
    check('a room\'s live parts are a list: the depot\'s vehicle, the leaves, a vending machine', liveParts(ni, 'extra', 'lockExtra', 'vendExtra', 'cookExtra') && /const xs = Array\.isArray\(r\.extra\) \? r\.extra : \[r\.extra\];/.test(gi));
    check('a vending machine is drawn in GLASS by room-vendor.js, with what the server says it shows', /if \(st\.foot\) owVendTick\(st, now\);/.test(fv) && /vendMod\.m\.createRoomVendor\(/.test(fv) && /vend: by\.get\(String\(p\.id\)\)\?\.vend/.test(fv) && /room_piece: \(msg\) => \{ if \(freelookPiece\(msg\)\) return;/.test(disp) && /s\.owVend\?\.ui\.press\(piece\.id, a\.item\)/.test(fv) && /s\.owVend\?\.ui\.hitAt\(/.test(fv));
    check('F at a vending machine presses the aimed button, never the card\'s first flavour', /if \(s\.owCard\?\.up\(\) && isVendor\(s\.owCard\.target\(\)\?\.piece\)\) return true;/.test(fv) && /if \(c\?\.act && isVendor\(c\.piece\)\) \{ const vh = !I\?\.sat && owVendAim\(s\); c\.act = vh \? vh\.act : null; \}/.test(fv) && /!inQuad\(q, x, y\)/.test(read('client/game/js/panels/room-vendor.js')));
    check('a decal\'s glow is added and its foil shimmers, as gl/room-renderer.js modes 7 and 8', /for \(const pass of \[1, 3, 2, 4\]\)/.test(gi) && /outColor = vec4\(t\.rgb \* t\.a \* uDecalK, 0\.0\);/.test(gi) && /float band = pow\(max\(0\.0, sin\(\(along \* 1\.6/.test(gi) && !/d\.foil == null\);/.test(gi));
    check('a whole set not yet seen to join plays its join in GLASS, the camera taken and given back, a click skipping it', /sh\.createSheetScene\(\{ L: r\.L, run: pick\.run/.test(fv) && /localStorage\.setItem\(owJoinKey\(r, I\.join\.set\), '1'\)/.test(fv) && /if \(I\.join\) \{ I\.join\.scene\.skip\(\); return; \}/.test(fv) && /st\.inside\?\.joinCam \? st\.inside\.joinCam\.z/.test(fv));
    check('the set under the pointer takes a click, shows its buttons and the wheel tunes it, by the Stage\'s own sum', /export function quadUV\(q, x, y\)/.test(read('client/shared/quad-uv.js')) && /export \{ quadUV \} from '\.\.\/\.\.\/\.\.\/shared\/quad-uv\.js';/.test(read('client/game/js/panels/room-tv.js')) && /m\.quadUV\(q, e\.clientX - box\.left, e\.clientY - box\.top\)/.test(fv) && /btn = on && s\.owTv\.buttonAt\(on\.u, on\.v\)/.test(fv) && /'screens'(, '[a-zA-Z]+')*];/.test(ri) && /m\.paintBoot\(c, s\.owTv\.canvas, bt, boot\)/.test(fv));
    const { quadUV } = await imp('client/shared/quad-uv.js');
    const sq = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }], tq = [{ x: 10, y: 0 }, { x: 90, y: 10 }, { x: 90, y: 60 }, { x: 10, y: 50 }];
    const a1 = quadUV(sq, 25, 40), a2 = quadUV(tq, 50, 30);
    check('a point on a set\'s screen comes back where it is on it, square on or turned', a1 && Math.abs(a1.u - 0.25) < 1e-9 && Math.abs(a1.v - 0.8) < 1e-9 && a2 && Math.abs(a2.u - 0.5) < 1e-6 && Math.abs(a2.v - 0.5) < 1e-6 && quadUV(sq, 120, 10) === null);
    // the lift's doors in GLASS: the car's leaves and the landing's bronze pair, lifted out to slide, and the car building
    // at all (its light strip read the const it declared until 2026-11-28, so a car with no glow of its own threw)
    const { roomLayout: rl } = await imp('client/shared/room-layout.js'), RM = await imp('client/game/js/panels/gl/room-mesh.js');
    const land = RM.buildRoom(rl({ w: 6, d: 6, h: 3, openings: [{ kind: 'door', wall: 'back', a: -0.6, b: 0.6, to: 'car1', slide: true, lift: true, dir: 'north' }] }, []), { doorsIn: true, joined: new Set(['car1']) });
    let car = null;
    try { car = RM.buildRoom(rl({ w: 2, d: 2, h: 2.6, car: {}, openings: [{ kind: 'door', wall: 'front', a: -0.6, b: 0.6, to: 'land', dir: 'south' }] }, []), { doorsIn: true, joined: new Set(['land']) }); } catch { car = null; }
    const slid = (ls, open, shut) => { const a = RM.liftDoorBatch(ls, open), b = RM.liftDoorBatch(ls, shut); return a.n === b.n && a.n > 0 && a.data.some((x, i) => x !== b.data[i]); };
    check('a lift car builds with no glow of its own, its leaves lifted out to slide', !!car && car.liftDoors?.length === 2 && slid(car.liftDoors, 0, 1));
    check('in GLASS a landing\'s lift doors are lifted out too, each leaf knowing its car', land.landDoors?.length === 2 && land.landDoors.every((l) => l.to === 'car1') && slid(land.landDoors, [0], [1]));
    check('the street view slides the lift\'s doors, seals them for a ride and plays a door\'s bypass on its hologram', /if \(st\.foot\) owLiftDoorTick\(st, now\);/.test(fv) && /'liftDoors', 'landDoors'[,\]]/.test(ri) && /room\.liftDoorExtra[^\]]*\]\.filter\(Boolean\)/.test(ni) && /elevator_ride: \(msg\) => \{ freelookRide\(msg\); notifyElevatorRide\(msg\); \}/.test(disp) && /if \(freelookLockHack\(msg, args\)\) return;/.test(disp) && /if \(st\.owLock\?\.ui\.key\(e\)\)/.test(fv));
  }
  // one car a shaft, shared (plugins/elevator car.js): a landing's doors open because it's there, not because you are
  {
    const { roomLayout: rl } = await imp('client/shared/room-layout.js'), RM = await imp('client/game/js/panels/gl/room-mesh.js');
    const fv = read('client/game/js/panels/freelook-view.js'), disp = read('client/game/js/dispatch.js'), mm = read('client/game/js/panels/minimap.js');
    check('a landing\'s doors open on where the car is, and only the button calls it', /want\.set\(o\.to \+ '@' \+ r\.zone, liftStands\(o\.to, r\.zone\) \? 0 : 1\)/.test(fv) && (fv.match(/onMove\?\.\('call lift'\)/g) || []).length === 1 && (fv.match(/owLiftCall\(s, /g) || []).length === 3 && /lift_state: \(msg\) => \{ freelookLift\(msg\); \}/.test(disp) && /for \(const q of msg\.lifts \|\| \[\]\) freelookLift\(q\);/.test(fv));
    check('a lift\'s doors are a wall from the landing till the car\'s there and they\'ve opened', /if \(o\.lift && s\.inside\?\.room && !isCarRoom\(s\.inside\.room\)\) return liftStands\(o\.to, s\.inside\.room\.zone\) &&/.test(fv) && /\(!ahead\.lift \|\| \(s\.interiors \|\| \[\]\)\.some/.test(fv));
    check('auto-walk waits for a car that isn\'t there, and for each leg of a ride', /elevator_wait: \(msg\) => \{ freelookLiftWait\(msg\); notifyElevatorWait\(msg\); \}/.test(disp) && /car !== autoPendingTarget\) return;\n\s*armAutoWalkWatchdog\(AUTO_LIFT_WAIT_MS\)/.test(mm) && /if \(autoElevatorRide\) armAutoWalkWatchdog\(AUTO_RIDE_WATCHDOG_MS \+/.test(mm));
    for (const h of [2.45, 3, 4.2]) {
      const L = rl({ w: 6, d: 6, h, openings: [{ kind: 'door', wall: 'back', a: -0.6, b: 0.6, to: 'car1', slide: true, lift: true, dir: 'north' }, { kind: 'door', wall: 'left', a: 1, b: 2, to: 'flat', dir: 'west' }] }, []);
      const at = RM.landingIndicators(L);
      check(`the figure over a landing's lift sits over its doors and under a ${h} m ceiling`, at.length === 1 && at[0].o.to === 'car1' && at[0].y0 > Math.min(2.05, h - 0.3) && at[0].y1 < h && at[0].y1 - at[0].y0 > 0.05, JSON.stringify(at.map(({ y0, y1 }) => [y0, y1])));
    }
    // the call button (room-layout.js liftCallAt): beside the doors, off anything in its way, and drawn where F reaches it
    const { facedLift, liftCard } = await imp('client/game/js/panels/oneworld-card.js'), { liftCallAt } = await imp('client/shared/room-layout.js'), RK = await imp('client/game/js/panels/gl/room-lock.js');
    for (const wall of ['front', 'back', 'left', 'right']) {
      const lay = (more = [], w = {}) => rl({ w: 6, d: 6, h: 3, openings: [{ kind: 'door', wall, a: wall === 'left' || wall === 'right' ? 2.5 : -0.5, b: wall === 'left' || wall === 'right' ? 3.5 : 0.5, to: 'car1', slide: true, lift: true, dir: 'north', ...w }, ...more] }, []);
      const L = lay(), o = L.spec.openings[0], c = liftCallAt(L, o), s = wall === 'front' || wall === 'right' ? 1 : -1, k = L.spec.openings.length, busy = lay([{ kind: 'door', wall, a: (s > 0 ? o.b : o.a - 1) + s * 0.2, b: (s > 0 ? o.b + 1 : o.a) + s * 0.2, to: 'flat', dir: 'west' }]), d = liftCallAt(busy, busy.spec.openings[0]);
      check(`the call button on a ${wall} wall is on your right as you face the doors, or on your left where a door is in the way`, k === 1 && Math.sign(c.a - (o.a + o.b) / 2) === s && Math.sign(d.a - (o.a + o.b) / 2) === -s, JSON.stringify([c.a, d.a]));
      const p = wall === 'front' ? [c.a, 1.2] : wall === 'back' ? [c.a, 4.8] : wall === 'left' ? [-1.8, c.a] : [1.8, c.a], to = wall === 'front' ? [0, -0.1] : wall === 'back' ? [0, 0.1] : wall === 'left' ? [-0.1, 0] : [0.1, 0];
      check(`and it's yours to press from in front of it, not with your back to it (${wall})`, facedLift(L, p, [p[0] + to[0], p[1] + to[1]]) === o && !facedLift(L, p, [p[0] - to[0], p[1] - to[1]]) && RK.plateRing(L, c).n === 48);
    }
    check('its card is one line to press, and once it\'s lit only says so', liftCard({ to: 'c' }, false).acts[0].cmd === 'call lift' && !liftCard({ to: 'c' }, true).acts.length && liftCard({ to: 'c' }, true).piece.says);
  }
  // the stairs door (flags.room.stairwell): one leaf on the wall for a room's ways up and down that no flight draws
  {
    const RL = await imp('client/shared/room-layout.js'), RM = await imp('client/game/js/panels/gl/room-mesh.js'), BL = await imp('client/game/js/panels/gl/room-lock.js');
    const { stairActs } = await imp('client/shared/room-locks.js'), { facedStairs } = await imp('client/game/js/panels/oneworld-card.js'), fv = read('client/game/js/panels/freelook-view.js'), oc = read('client/game/js/panels/oneworld-card.js');
    const ways = (wall) => ['down', 'up'].map((dir) => ({ kind: 'stairwell', wall, a: 1.5, b: 2.5, dir, to: 'z_' + dir, name: dir === 'up' ? 'Tenth Floor' : 'Cellar' }));
    const room = (wall, sw = {}) => RL.roomLayout({ w: 7, d: 6, h: 3, stairwell: { wall, at: 2, w: 1, finish: 'steel', label: 'STAIRS', ...sw }, openings: ways(wall) }, []);
    const Lb = room('back');
    check('a stairs door is a wall, never a doorway: nothing is cut and nobody walks through it', RL.doorwaysOf(Lb.spec).length === 0 && RL.stairwellWaysOf(Lb.spec).map((o) => o.dir).join() === 'up,down' && !RL.roomFree(Lb, 2, 6.2) && RL.roomFree(Lb, ...RL.openingInside(Lb, ways('back')[0]).at));
    for (const wall of ['front', 'back', 'left', 'right']) for (const finish of ['steel', 'bronze', 'walnut', 'paint']) {
      const L = room(wall, { finish }), m = RM.buildRoom(L, { doorsIn: true }), st = RM.buildRoom(L, {}), lf = m.landDoors || [], still = RM.liftDoorBatch(lf, 1), open = RM.liftDoorBatch(lf, 0);
      // how far its furthest corner stands off the wall, shut and open: it swings away from you, into the dark
      const off = (b) => { let k = -1e9; const O = L.world(0, 0, 0), V = L.world(0, 1, 0), U = L.world(1, 0, 0); for (let i = 0; i < b.n; i++) { const q = i * (b.data.length / b.n), x = b.data[q] - O[0], z = b.data[q + 2] - O[2], u = x * (U[0] - O[0]) + z * (U[2] - O[2]), v = x * (V[0] - O[0]) + z * (V[2] - O[2]); k = Math.max(k, wall === 'front' ? v : wall === 'back' ? 6 - v : wall === 'left' ? u + 3.5 : 3.5 - u); } return k; };
      if (lf.length !== 1 || lf[0].to !== 'stairs' || !(off(still) > 0.07 && off(still) < 0.2) || !(off(open) < off(still) + 0.06) || !(st.solid.n + [...(st.textured?.values?.() || [])].reduce((n, b) => n + b.n, 0) > m.solid.n + [...(m.textured?.values?.() || [])].reduce((n, b) => n + b.n, 0))) check(`the ${finish} stairs door on the ${wall} wall has one leaf that swings into the dark`, false, JSON.stringify([lf.length, off(still), off(open)]));
    }
    check('a stairs door\'s one leaf is lifted out in GLASS, stays shut in the room anywhere else, and swings into the dark on every wall', true);
    // a rail or a skirting stops at its frame: run on behind the dark, its top edge showed through the open door as a line
    const crosses = (walls, door) => {
      const L = RL.roomLayout({ w: 7, d: 6, h: 3, finish: 'fine', ...(walls ? { decor: { walls } } : {}), ...(door ? { stairwell: { wall: 'back', at: 2, w: 1, finish: 'steel', label: 'STAIRS' }, openings: ways('back') } : {}) }, []);
      const m = RM.buildRoom(L, { doorsIn: true, noStairs: true }), O = L.world(0, 6, 0), Z = Math.sign(L.world(0, 5, 0)[2] - O[2]), X = L.world(1, 6, 0)[0] - O[0], S = 12; let n = 0;   // gl/ballpark-mesh.js STRIDE: a batch's array is longer than what's in it
      for (let i = 0; i + 2 < m.solid.n; i += 3) {
        const p = [0, 1, 2].map((k) => { const q = (i + k) * S, d = m.solid.data; return [(d[q] - O[0]) / X, d[q + 1], (d[q + 2] - O[2]) * Z, d[q + 4]]; }), us = p.map((q) => q[0]);
        if (p.every((q) => q[3] > 0.9 && q[2] > -0.01 && q[2] < 0.12 && q[1] > 0.005 && q[1] < 2) && Math.min(...us) < 2.3 && Math.max(...us) > 1.7) n++;
      }
      return n;
    };
    const kinds = [null, { kind: 'walnut', y1: 1.2 }, { kind: 'brick', y1: 1.4 }, { kind: 'paint', y1: 1.3 }, { kind: 'sheet', y1: 2.6, girts: [1] }, { kind: 'stone', y1: 1.1 }];
    check('no rail, skirting, kerb or girt runs across a stairs door, whatever the wall is clad in', kinds.every((k) => crosses(k, false) > 0 && crosses(k, true) === 0), JSON.stringify(kinds.map((k) => [k?.kind, crosses(k, false), crosses(k, true)])));
    const at = RL.openingInside(Lb, ways('back')[0]).at, there = { spec: Lb.spec, ft: Lb.ft };
    check('you\'re at it when you face it in reach, and not with your back to it or across the room', facedStairs(Lb, [at[0], at[1] - 0.8], [at[0], at[1]])?.[0].dir === 'up' && !facedStairs(Lb, [at[0], at[1] - 0.8], [at[0], at[1] - 1.8]) && !facedStairs(there.spec ? Lb : null, [at[0], at[1] - 4], [at[0], at[1]]));
    const W = RL.stairwellWaysOf(Lb.spec), lock = { to: 'z_down', dir: 'down', stairs: true, lock: true, locked: true, hack: true, yours: false, pass: false };
    check('its card has a line for each way, up first, by the name of where it goes', stairActs(W, []).map((a) => a.label + '|' + a.cmd).join() === 'Up: Tenth Floor|up,Down: Cellar|down');
    check('a locked way offers the lock\'s own lines until it gives, and says which way they work', stairActs(W, [lock]).map((a) => a.label + '|' + a.cmd).join() === 'Up: Tenth Floor|up,Unlock (down)|unlock door down,Hack (down)|hack door down'
      && stairActs(W, [{ ...lock, locked: false, yours: true }]).map((a) => a.cmd).join() === 'up,down,lock door down');
    const { promptLine } = await imp('client/game/js/panels/oneworld-prompt.js');
    check('the prompt under it says which way F goes', stairActs(W, []).map(promptLine).join() === 'F to go up,F to go down');
    const { STAIR_FRAME } = await imp('client/game/js/panels/gl/room-decor.js'), ring = BL.doorRing(Lb, W[0]);
    check('its outline stands clear of the frame, so the two never fight', ring.n > 0 && Array.from({ length: ring.n }, (_, i) => Math.abs(ring.data[i * (ring.data.length / ring.n) + 2] - Lb.world(0, 6, 0)[2])).every((off) => off > STAIR_FRAME + 0.008 && off < STAIR_FRAME + 0.05));
    const geo = BL.buildLocks(Lb, [...RL.doorwaysOf(Lb.spec), ...W], [lock]);
    // ── door styles (client/shared/door-styles.js): every style's leaves, shut and open, stay in their doorway ──
    {
      const DS = await imp('client/shared/door-styles.js'), STR = 12;
      for (const style of Object.keys(DS.DOOR_STYLES)) for (const wall of ['front', 'back', 'left', 'right']) {
        const across = wall === 'front' || wall === 'back', mid = across ? 0 : 3, spec = { w: 6, d: 6, h: 2.6, openings: [{ kind: 'door', wall, a: mid - 0.45, b: mid + 0.45, to: 'next', dir: 'north' }], ...(style === 'steel' ? {} : { door_style: style }) };
        const Ls = RL.roomLayout(spec), g = BL.buildLocks(Ls, RL.doorwaysOf(Ls.spec), [{ to: 'next', dir: 'north', locked: false }]), O = Ls.world(...(wall === 'front' ? [0, 0] : wall === 'back' ? [0, 6] : wall === 'left' ? [-3, 3] : [3, 3]), 0), X = Ls.world(...(across ? [1, 0] : [0, 1]), 0), X0 = Ls.world(0, 0, 0), ax = [X[0] - X0[0], X[2] - X0[2]];
        const far = (shut) => { const b = RM.liftDoorBatch(g.leaves, shut); let u = 0, lo = 9, hi = -9, clear = 0; for (let i = 0; i < b.n; i++) { const p = b.data.subarray(i * STR, i * STR + 3), a = (p[0] - O[0]) * ax[0] + (p[2] - O[2]) * ax[1]; u = Math.max(u, Math.abs(a)); lo = Math.min(lo, p[1]); hi = Math.max(hi, p[1]); if (Math.abs(a) < 0.3 && p[1] > 0.1 && p[1] < 1.95) clear++; } return { u, lo, hi, clear, n: b.n, ok: b.data.every(Number.isFinite) }; };
        const S = far(1), P = far(0);
        check(`a ${style} door on the ${wall} wall is drawn, fills its doorway shut and leaves it clear open`, g.leaves.length > 0 && S.ok && P.ok && S.clear > 0 && P.clear === 0 && S.u >= 0.44 && S.hi > 2, JSON.stringify([S, P]));
        // the steel pair goes into the wall beside it, which hides it; a styled one never passes the doorway's edge, the ceiling or the floor
        if (style !== 'steel') check(`…and never past the doorway's edge, up through the head or down through the floor (${style}, ${wall})`, P.u <= 0.451 && P.hi <= 2.051 && P.lo >= -0.001 && S.hi <= 2.051, JSON.stringify([S, P]));
        check(`…and nothing on it hinges (${style}, ${wall})`, g.leaves.every((l) => !l.hinge));
      }
      // a sliding street door from inside: its head is over the opening and no wider (it ran half the door's width out over the windows)
      const wide = (door, extra) => {
        const o = { kind: 'front', wall: 'front', a: -0.6, b: 0.6, to: 'street', dir: 'south', slide: true, door }, Lw = RL.roomLayout({ w: 8, d: 5, h: 3, windowless: true, openings: [o], ...extra }, []), { data, n: count } = RM.buildRoom(Lw, {}).solid;
        const p0 = Lw.world(0, 0, 0), e = Lw.world(1, 0, 0), f = Lw.world(0, 1, 0);
        let u = 0;
        for (let i = 0; i < count * STR; i += STR) {
          const x = data[i] - p0[0], z = data[i + 2] - p0[2], a = Math.abs(x * (e[0] - p0[0]) + z * (e[2] - p0[2])), v = x * (f[0] - p0[0]) + z * (f[2] - p0[2]);
          if (v > 0.01 && v < 0.2 && data[i + 1] > 2.04 && data[i + 1] < 2.3 && a < 3.8) u = Math.max(u, a);
        }
        return u;
      };
      for (const st of [null, 'timber', 'shutter']) { const u = wide('glasslock', st ? { door_style: st } : {}); check(`the head over a sliding street door is no wider than its frame (${st || 'steel'})`, u > 0.6 && u < 0.7, u.toFixed(2)); }
      // and every region's row, and every zone that asks for one, names a style there is
      const { readdirSync } = await import('node:fs'), rows = (d) => readdirSync(join(ROOT, 'content', d)).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(ROOT, 'content', d, f), 'utf8'))), Zs = new Map(rows('zones').map((z) => [z.id, z])), Rs = new Map(rows('regions').map((r) => [r.id, r])), dist = new Set(rows('districts').map((d) => d.id));
      const wrong = [...Rs.values()].flatMap((r) => { const d = r.doors; return !d ? [] : [...(d.style && !DS.isDoorStyle(d.style) ? [r.id + ' ' + d.style] : []), ...Object.entries(d.districts || {}).filter(([k, s]) => !dist.has(k) || !DS.isDoorStyle(s)).map(([k, s]) => `${r.id} ${k} ${s}`)]; }).concat([...Zs.values()].filter((z) => z.flags?.door_style && !DS.isDoorStyle(z.flags.door_style)).map((z) => z.id));
      check('every door style in the content is one there is', !wrong.length, wrong.join(', '));
      const of = (id) => DS.doorStyleFor(Zs.get(id), (i) => Zs.get(i), (i) => Rs.get(i));
      check('a room takes its style from the place its building stands in', of('zone_bld_900_1171_cabin_cass') === 'timber' && of('zone_jolenes_bar') === 'timber' && of('zone_yard_deadleg') === 'scrap' && of('zone_hf_chainfree_lobby') === 'deco', ['zone_bld_900_1171_cabin_cass', 'zone_jolenes_bar', 'zone_yard_deadleg', 'zone_hf_chainfree_lobby'].map(of).join());
      const rsSrc = read('plugins/roomstage/index.js');
      check('the server says each room\'s style and each street door\'s', /spec\.door_style = doors;/.test(rsSrc) && /style: spec\.door_style/.test(rsSrc));
    }
    check('a lock on it is a reader and a hologram by the door, and no second pair of leaves', geo.leaves.length === 0 && geo.panels.filter(Boolean).length === 1);
    check('F takes you through it: the step up, the dark, the typed way, and the far floor built before you see it', /if \(a\.verb === 'stairs'\) \{ owStairsGo\(s, a\); return; \}/.test(fv) && /if \(st\.foot && st\.owStairs\) owStairsTick\(st, now\);/.test(fv)
      && fv.includes('S.sent = now; s.foot.onMove?.(S.o.dir);') && fv.includes('const ready = now - S.arrived > 90 && owStairsReady(s, here.room);') && fv.includes('const R = s.owLD?.ride, up = base && owStairsNear(s);'));
    check('typed, late, or up out of a cellar that\'s only text, you still come up out of the dark at the door', /if \(!s\.owStairs \|\| \(s\.owStairs\.open && !s\.owStairs\.arrived\)\) owStairsCome\(s, room, back\);/.test(fv) && fv.includes('if (byStairs) owStairsCome(s, room, byStairs);'));
    check('…it\'s cleaned up with the view, and the card knows it', /owStairsStop\(s\);\r?\n\s*owPromptClear\(s\);/.test(fv) && oc.includes('export function facedStairs('));
    check('F inside opens one of the street doors of the room you\'re in, never the one floors below', /for \(const o of I\.room\.L\?\.spec\?\.openings \|\| \[\]\) \{\r?\n\s*const d = o\.kind === 'front' && o\.dir \? owStreetDoorOf\(s, o\.dir\) : null;/.test(fv));
    const { stairsDoor } = await imp('client/shared/stairs-sfx.js');
    check('it\'s heard opening and coming home, steel or timber', ['open', 'shut'].every((act) => [true, false].every((steel) => { const d = stairsDoor({ act, steel, seed: 5 }); return d.config.layers.length >= 2 && d.config.duration > 0.3 && d.config.layers.every((l) => l.gain > 0 && l.gain < 1); })));
  }
  // cooking at the room's own hob, on the ring you choose, in GLASS and on the Stage
  {
    const ks = read('client/game/js/panels/kitchen-stage.js'), kj = read('client/game/js/panels/gl/kitchen.js'), rm = read('client/game/js/panels/gl/room-mesh.js'), ni = read('client/game/js/panels/glass/interiors-near.js');
    const { hobRings, homeRing, cookFrameOf } = await imp('client/game/js/panels/room-cook.js');
    const hob = { id: 'h1', arche: 'hob', form: 'range', u: 0.4, v: 1.2, turn: 0, w: 0.76, d: 0.66, h: 0.9 };
    const Lk = { placed: [hob], spec: {}, world: (u, v, y) => [u, y, v] };
    const rings = hobRings(hob), F = cookFrameOf(Lk, hob, false, null), F0 = cookFrameOf(Lk, hob, false, 0);
    const off = Math.hypot(F.o[0] - hob.u, F.o[2] - hob.v), self = F.rings?.[F.ring]?.at || [9, 9], other = F.rings?.[0]?.at || [0, 0];
    check('a range\'s kitchen stands on one of its four drawn rings, never the middle of the top (' + off.toFixed(3) + ' m off it)', rings.length === 4 && F.ring === homeRing(rings) && off > 0.1 && Math.hypot(self[0], self[1]) < 1e-6 && Math.abs(Math.hypot(other[0], other[1]) - Math.hypot(30, 26)) < 0.5);
    check('another ring is another burner, its frame moved onto that ring', F0.ring === 0 && Math.hypot(F0.o[0] - F.o[0], F0.o[2] - F.o[2]) > 0.3 && hobRings({ form: 'microwave' }).length === 0 && hobRings({ form: 'cooktop', w: 0.76, d: 0.66 }).length === 2);
    check('the hob\'s mesh draws its rings from the same table the kitchen stands on', (rm.match(/for \(const \{ x, z, r: rr \} of hobRings\(p\)\)/g) || []).length === 2 && !/const rings = range \?/.test(rm));
    check('GLASS stands the kitchen by the one rule (room-cook.js)', /import \{ cookFrame, cookersIn, coldIn \} from '\.\/room-cook\.js';/.test(fv));
    check('a pan dragged onto a ring goes there, the burner with the pan you\'re working with', /function ringTo\(i\)/.test(ks) && /function carryTo\(id, i\)/.test(ks) && /if \(i != null && g\.kind === 'carry'\) return carryTo\(g\.id, i\);/.test(ks) && /S\.drag = \{ kind: 'carry', id: otherPanAt\(e\)\.id/.test(ks) && /followRing\(\);/.test(ks) && /localStorage\.setItem\(k, String\(i\)\)/.test(ks) && /setRing: \(i\) => /.test(fv));
    check('the kitchen picks through its host\'s own matrix, and lays its set into the frame as it moves', /const d = M\.ray \? M\.ray\(sx, sy\)/.test(kj) && /return \(host\.matrices && host\.matrices\(\)\) \|\| cameraMatrices/.test(kj) && /if \(src && laidFor !== F\)/.test(kj));
    check('in GLASS the kitchen is drawn at the room\'s hob: its kit, its host, its pieces on the room, the fridges it draws left out', /if \(glassHost\) \{/.test(ks) && /window\.addEventListener\('kitchen:open', \(e\) => owCookOpen\(st, e\)\);/.test(fv) && /r\.cookExtra = \{ batch: v\.props, ver: \+\+ver \};/.test(fv) && /room\.cookExtra[^\]]*\]\.filter\(Boolean\)/.test(ni) && /hideMesh\(ids(, busy = null)?(, swinging = null)?\)/.test(ri) && /room\.meshTag \? room\.meshTag\(\)/.test(ni) && /function owKitchenMatrices\(s, r, F\)/.test(fv) && /export function glInteriorVP\(id\)/.test(read('client/game/js/panels/gl/world.js')));
    check('cooking in GLASS you still walk and look, and walking off shuts the kitchen', /ks\.classList\.contains\('ks-hosted'\) && !st\.inside\?\.cookCam/.test(fv) && /turn: \(dx, dy\) =>/.test(fv) && /S\.host\.turn\(e\.clientX - g\.x, e\.clientY - g\.y\)/.test(ks) && /window\.dispatchEvent\(new Event\('kitchen:walkaway'\)\)/.test(fv));
  }
  // a pet cat in GLASS, by the Stage's own pieces
  {
    const cl = read('client/game/js/panels/gl/cat-layer.js'), cx = read('client/game/js/panels/gl/context.js'), ni = read('client/game/js/panels/glass/interiors-near.js');
    check('a cat in GLASS is the Stage\'s own: its day (catsFrame), its carves (catDrawer) and its voice, into GLASS\'s cat layer', /if \(st\.foot\) owCatTick\(st, now, hour\);/.test(fv) && /b\.catsFrame\(r\.L, I\.beasts, \{/.test(fv) && /g\.catDrawer\(R, \{ furBudget: 480000\b/.test(fv) && /C\.voice\.tick\(f\.voices\);/.test(fv) && /w\.glRoomCats\(s\.id\)/.test(fv) && /export function glRoomCats\(id\)/.test(read('client/game/js/panels/gl/world.js')));
    check('the cat layer skins the beast shader and the ink on the GPU, loaded the first time a cat is near', /skinVariant\(BEAST_VS\)/.test(cl) && /skinVariant\(INK_VS\)/.test(cl) && /layerProgramAsync/.test(cl) && /import\('\.\/cat-layer\.js'\)/.test(cx) && /cats: \(VP, list, env\) => \(catl \? catl\.draw\(VP, list, env\) : false\)/.test(cx) && /catLive: !lod && room\.catLive/.test(ni) && /F\.cats\(V\.vp, cats\.cats,/.test(gi));
    check('the cats come with room_view and room_people, and stroking him sends the typed pet', /beasts: msg\.beasts \|\| \[\],/.test(fv) && /I\.beasts = msg\.beasts \|\| \[\];/.test(fv) && /s\.foot\.onMove\('pet ' \+ p\.name \+ ' ' \+ p\.spot\)/.test(fv) && /b\.catHit\(project,/.test(fv) && /onPress && \(grab = onPress\(e\)\)/.test(fv));
    check('one room light for the figures and the cats in GLASS', /export function setRoomLight\(gl, P, env, cssW, cssH\)/.test(read('client/game/js/panels/gl/room-light-uniforms.js')) && /setRoomLight\(gl, LIT, env, w, h\)/.test(cl) && /roomLight\(gl, P, env, cssW, cssH\)/.test(read('client/game/js/panels/gl/street-hd.js')));
  }
  {
    // somebody lying on a bed is a close-up body on the bed's own seat, asleep; the crowd leaves them out
    const { lyingBodies, roomPeopleRecords } = await imp('client/game/js/panels/oneworld-people.js');
    const bed = { piece: 'b1', u: 0.5, v: 2, yaw: 0.4, lie: true, head: [0, 0.9], top: 0.55 };
    const Lb = { seats: [bed], placed: [], bounds: [-2, 2, 0, 4], world: (u, v, y) => [u, y, v], local: (p) => [p[0], p[2]], groundAt: () => 0 };
    const ppl = [{ id: 'n1', posture: 'lying', on: 'b1', asleep: true, sex: 'female' }];
    const lb = lyingBodies(Lb, ppl, null), rec = roomPeopleRecords({ L: Lb, M: [1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1], gx: 0, gy: 0 }, ppl);
    check('somebody lying down is a close-up body on the bed\'s seat, asleep, and not in the crowd', lb.length === 1 && lb[0].pose === 'lie' && lb[0].seat === bed && lb[0].head === bed.head && lb[0].rest === 'sleep' && rec.length === 0);
    // everybody else is a close-up body too, never twice: the one lying down stays lyingBodies'
    const { roomBodies } = await imp('client/game/js/panels/oneworld-people.js');
    const ppl2 = [...ppl, { id: 'n2', name: 'Ada Venn', sex: 'female', order: 'long_watch' }, { id: 'n3', name: 'Bo Hale', sex: 'male', clip: 'wave' }];
    const { roomLayout: rl2 } = await imp('client/shared/room-layout.js'), Lr = rl2({ w: 4, d: 4, h: 3 }, []);
    Lr.seats = [...(Lr.seats || []), bed];
    const rb = roomBodies(Lr, ppl2, null);
    check('everybody standing in a room walked in GLASS is a close-up body, with their name and order, the one lying down left to lyingBodies', rb.length === 2 && rb.every((b) => b.sculpt && b.pose === 'stand' && b.at) && rb.find((b) => b.id === 'n2')?.order === 'long_watch' && rb.find((b) => b.id === 'n3')?.clip === 'wave' && !rb.some((b) => b.id === 'n1'));
    check('the crowd body draws only whoever\'s close-up figure isn\'t up, and the mouths move to the voice', /const lit = gw\.glRoomFiguresReady\(s\.id\);\s+(?:\/\/[^\n]*\s+)?I\.figTok = new Set\(rp\.drawnClose\(bodies, lit\)/.test(fv) && /const live = lit \? recs : recs\.filter\(\(q, i\) => q && !shown\[i\]\.crowd\);/.test(fv) && /roomFiguresReady: \(\) => !!streetHD\(\)\.roomReady\(\)/.test(read('client/game/js/panels/gl/context.js')) && /(?:return|const out =) recs && tok\?\.size \? recs\.filter\(\(q\) => !tok\.has\(q\.t\)\) : recs;/.test(fv) && /m = sp\?\.mouthOf\(name\)/.test(fv) && /lips\.set\(d\.name, \{ track: d\.trace\?\.length \? mouthTrack\(d\.trace\)/.test(read('client/game/js/panels/oneworld-speech.js')));
  }
  check('the vats light the room they stand in, their caustics from one call site', /lamps \+= C\.rgb \* C\.rgb \* fall/.test(gi) && (gi.match(/vatCaustic\(/g) || []).length === 2 && /drawRoom\(e, ox, oy, null, V && V\.e === e \? V\.light : (null|glowLight\(e\.r, ox, oy\))(, null, vp)?\)/.test(gi));
  check('a vat hall takes its glass and draws it after the fluid, less each vat\'s still fill', /const VAT_FIELDS = \[\.\.\.MESH_FIELDS, 'glass', 'vats', 'gantries'\];/.test(ri) && /glass: true, cut: \(m\.vats \|\| \[\]\)\.map\(\(v\) => v\.glass\)/.test(ri) && /if \(p\.glass\) continue;/.test(gi) && /if \(uGlassOn > 0\.5\)/.test(gi));
  check('a copy of the picture behind a vat or a censor\'s panel is as float as the picture', /copy\.fl !== fl/.test(rv) && /fl \? gl\.RGBA16F : gl\.RGBA8/.test(rv) && /censorTarget\(w, h, (drawsFloat\(gl, saved\.draw\)|saved\.fl)/.test(read('client/game/js/panels/gl/figure-hd.js')) && /export function drawsFloat\(gl, fb\)/.test(read('client/game/js/panels/gl/core/texture.js')));
  check('the vats\' colours go linear when GLASS\'s target is', /const C = \(c\) => \(lin \? linRgb\(c\) : c\);/.test(rv) && !/uniform3fv\(GEAR\.u\('uBase'\), base\)/.test(rv) && !/uniform3fv\(VOL\.u\('uCol'\), v\.col\)/.test(rv));
  // a typed way out: the server's step, taken while the view still stands in the room, puts you out on that tile
  check('a typed way out of a building takes the view out too', /if \(s\.inside\) \{ if \(msg\.moved && !msg\.refused[^\n]*\) putOut\(s, msg\); return; \}/.test(fv) && /function putOut\(s, msg\)/.test(fv));
  check('GLASS poses the sleepers from the one module', /sl\.vatSleepers\(r\.L, vs, t\)/.test(fv) && /sl\.sleeperCapsules\(q\.rows\)/.test(fv));
  check('the sleepers are drawn by the street\'s close-up figure, with its censor\'s panels', /draw: \(VP, R, env\) => streetHD\(\)\.drawRoom\(VP, R, env\)/.test(read('client/game/js/panels/gl/context.js')) && /if \(!all\?\.length \|\| !fig\?\.drawable\) return false;/.test(read('client/game/js/panels/gl/street-hd.js')) && /panels: true/.test(read('client/game/js/panels/gl/street-hd.js')) && /F\.censor\(V\.vp, recs, V\.eye\)/.test(gi));
  {
    // a room's people out of view aren't sent to the card (gl/street-hd.js inView): a camera at the origin, 90 degrees, down -Z
    const { inView } = await import('../../client/game/js/panels/gl/street-hd.js'), { FIGURE_BONE } = await import('../../client/game/js/panels/figure.js');
    const VP = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1.002, -1, 0, 0, -0.2002, 0];
    const at = (x, y, z) => { const rows = new Float32Array(12 * 80), o = FIGURE_BONE.pelvis * 12; rows[o] = rows[o + 5] = rows[o + 10] = 1; rows[o + 3] = x; rows[o + 7] = y - 0.95; rows[o + 11] = z; return { rows }; };
    const seen = [[0, 0, -5], [4, 0, -5], [6.5, 0, -5], [0, 0, 1]], gone = [[0, 0, 5], [9, 0, -5], [-9, 0, -5], [0, 9, -5], [0, -9, -5]];
    check('a room\'s people out of view are left out, and nobody at the edge of it or beside you is', seen.every((p) => inView(VP, at(...p))) && !gone.some((p) => inView(VP, at(...p))));
  }
  check('a body down a tube plays in GLASS from room_vat, and leaves the crowd while it does', /room_vat: \(msg\) => \{ if \(freelookVat\(msg\)\) return;/.test(disp) && /V\.cycle\.bodies\(people, S, now\)/.test(fv) && /I\.vatHide\.has\(q\.t\)/.test(fv) && /if \(st\.foot\) owVatTick\(st, now\);/.test(fv));
  check('your own arrival takes the camera into the vat and stands you out of its front', /V\.cycle\.cam\(now, S, \{\}(, \{[^)]*\})?\)/.test(fv) && /V\.cycle\.stepOut\(S, now\)/.test(fv) && /st\.inside\?\.vatCam \? st\.inside\.vatCam\.z/.test(fv));
  check('the clone hall\'s monitors are live in GLASS, with the walls\' paint', /I\.vitalList = V\.vitals\.decals\(\)/.test(fv) && /const more = \[\.\.\.owPaint\(I, r\), \.\.\.\(I\.helmDecals \|\| \[\]\), \.\.\.\(r\.holoLock \|\| \[\]\), \.\.\.\(r\.holoLift \|\| \[\]\), \.\.\.\(r\.liftDial \|\| \[\]\), \.\.\.\(r\.holoEnv \|\| \[\]\), \.\.\.\(I\.vitalList \|\| \[\]\), \.\.\.\(I\.vendDecals \|\| \[\]\)(, \.\.\.\(I\.stadDecals \|\| \[\]\))?(, \.\.\.\(I\.holoDecals \|\| \[\]\))?(, \.\.\.\(I\.signDecals \|\| \[\]\))?(, \.\.\.\(I\.kioskDecals \|\| \[\]\))?\];/.test(fv) && /const all = \[\.\.\.I\.decalList, \.\.\.\(I\.joinDecals \|\| \[\]\), \.\.\.more\];/.test(fv));
  // and the sleepers' bodies themselves: a vat hall's vats in, a nude floating body per full vat out
  const { vatSleepers } = await imp('client/game/js/panels/room-vat-sleepers.js');
  const Lz = { placed: [{ id: 'v1', u: 0, v: 2, turn: 0 }, { id: 'v2', u: 1, v: 2, turn: 0 }], world: (u, v, y) => [u, y, v], baseAt: () => 0 };
  const sl = vatSleepers(Lz, [{ id: 'v1', c: [0, 0.3, 2], h: 1.9 }, { id: 'v2', c: [1, 0.3, 2], h: 1.9, state: 'drained' }], 1);
  check('a full vat holds a sleeper and a drained one none, nude and floating', sl.length === 1 && sl[0].vat === 'v1' && sl[0].clip === 'vatFloat' && sl[0].figure.wear.top === false && sl[0].lift > 0.3);
}

// ── a vessel's rooms (docs/proposals/echelon-decks.md, phase 2): placed in her own frame, carried as she turns ─────────
{
  const { placeOnVessel } = await imp('client/game/js/panels/room-interiors.js');
  const L = roomLayout({ w: 4, d: 4, h: 3 });
  const room = (V) => ({ L, gx: 0, gy: 0, vessel: V });
  const V = { sx: 0, fz: 1 / m2t(1), face: 0, floor: 3, deck: 5.53 };
  const at = (r, u, v) => apply(r.M, L.world(u, v, 0));
  const a = placeOnVessel(room(V), { heading: 0 }), b = placeOnVessel(room(V), { heading: 90 });
  check('a vessel room a tile forward stands a tile north of her middle with her bow north', near(at(a, 0, 0)[0], 0) && near(at(a, 0, 0)[1], -1), at(a, 0, 0).join());
  check('…and a tile east with her bow east, facing the way she does', near(at(b, 0, 0)[0], 1) && near(at(b, 0, 0)[1], 0) && at(b, 0, 2)[0] < at(b, 0, 0)[0]);
  check('its floor is her main deck and its own storey over it', near(a.M[14], m2t(5.53 + 3)), String(a.M[14]));
  const s = placeOnVessel(room({ ...V, sx: 0.2 / m2t(1), fz: 0 }), { heading: 0 });
  check('starboard is east with her bow north', near(at(s, 0, 0)[0], 0.2), String(at(s, 0, 0)[0]));
  const up = placeOnVessel(room(V), { heading: 0, ride: { heave: 0.05, pitch: 3, roll: -2 } }), up2 = placeOnVessel(room({ ...V, fz: -10 }), { heading: 0, ride: { heave: 0.05, pitch: 3, roll: -2 } });
  check('her rooms rise with her heave, every one of a deck at one height (sameStorey)', near(up.M[14] - a.M[14], 0.05) && near(up.M[14], up2.M[14]) && sameStorey(up, up2));
  check('…and its box and panes go with it', Array.isArray(up.box) && near(up.box[4], up.M[14], 1e-3) && Array.isArray(up.panes));
  { // under way, the temporal resolve is told she moves (glass/ship-poses.js): a point of the room goes back to where it was, and so does her stem
    const { shipPoses } = await imp('client/game/js/panels/glass/ship-poses.js'), { carMotion } = await imp('client/game/js/panels/gl/taa.js'), { leanWith } = await imp('client/game/js/panels/glass/ship-lean.js');
    const { leanOnVessel, levelOnVessel } = await imp('client/game/js/panels/room-interiors.js'), H = await imp('client/shared/yacht-hull.js'), { viewProjMatrix } = await imp('client/game/js/panels/gl/camera.js');
    let worst = 0, off = 0, seen = 0, still = 0, n = 0;
    for (const face of [0, 90, 180, 270]) for (const step of [0, 0.004, 0.09]) for (const roll of [0, 0.06]) {
      const VV = { sx: 2, fz: -6, face, floor: -3, deck: 5.53 }, r = { ...room(VV), ship: 'she', key: 'a' }, wc = { x: 40, y: 41 };
      const at1 = (x, hdg, q, wm) => { Object.assign(r, { gx: 40, gy: 41 }); placeOnVessel(r, { x, y: 0.1, heading: hdg }); const N = leanWith({ x: x + 0.05, y: 0.2, z: 0.3, yaw: hdg + 200, pitch: -0.1 }, { at: [x, 0.1], heading: hdg, roll: q, pitch: q / 2, k: 1.4 }); leanOnVessel(r, N.turn, (p) => { const m = N.at([p[0] - 40, p[1] - 41, p[2]]); return [m[0] + 40, m[1] + 41, m[2]]; }); const o = shipPoses([], [r], wm).map((c) => ({ ...c })), M = r.M.slice(); levelOnVessel(r); return { o, M, cam: N.cam }; };
      const camOf = (c) => { const y = c.yaw * Math.PI / 180, a = -(c.pitch || 0); return { FL: 500, depth: 400, horizonY: 300, W: 900, fx: c.x, fy: c.y, EH: c.z, sinh: Math.sin(y), cosh: Math.cos(y), pitch: a, near: 0.005, ox: 0, oy: 0, back: 0 }; };
      const w0 = at1(0, 270, 0, wc), w1 = at1(-step, 270 + step * 40, roll * (step > 0), wc);
      check('…one pose for a ship, off a room of hers', w1.o.length === 1 && w1.o[0].id === 'ship:she:a');
      const Vp = viewProjMatrix(camOf(w0.cam), 600), Vc = viewProjMatrix(camOf(w1.cam), 600);
      const got = carMotion(w1.o, new Map(w0.o.map((c) => [c.id, c])), Vp, Vc, 900, 600);
      if (!step) { still += got ? 1 : 0; continue; }
      if (!got) { off++; continue; }
      for (const q of [[0, 1, 1.5], [1.5, 3.5, 0.4], [-1.8, 0.2, 2.6]]) {
        const w = L.world(q[0], q[1], q[2]), b = w1.o[0].box; if (w.some((x, i) => x < b[i] || x > b[i + 3])) off++;
        const go = (M, VP) => { const p = apply(M, w), c = [0, 1, 2, 3].map((i) => VP[i] * p[0] + VP[4 + i] * p[1] + VP[8 + i] * p[2] + VP[12 + i]); return c; };
        const c1 = go(w1.M, Vc), c0 = go(w0.M, Vp); if (c1[3] < 0.02 || c0[3] < 0.02) continue;
        const nd = [c1[0] / c1[3], c1[1] / c1[3], c1[2] / c1[3], 1], P = got[0].prev, c = [0, 1, 3].map((i) => P[i] * nd[0] + P[4 + i] * nd[1] + P[8 + i] * nd[2] + P[12 + i]);
        worst = Math.max(worst, Math.abs(c[0] / c[2] - c0[0] / c0[3]), Math.abs(c[1] / c[2] - c0[1] / c0[3])); n++;
      }
      // her stem and the after end of her swim platform are inside the box, wherever the room is and whichever way it faces
      const b = w1.o[0].box, a = face * Math.PI / 180;
      for (const fz of [H.STEM_FZ, H.TRANSOM_FZ]) { const S = 0 - VV.sx, A = VV.fz - fz, w = L.world(Math.cos(a) * S + Math.sin(a) * A, Math.cos(a) * A - Math.sin(a) * S, 3); if (w.every((x, i) => x >= b[i] - 1e-6 && x <= b[i + 3] + 1e-6)) seen++; }
    }
    check('…a point of the room goes back to where it was on the last picture, her roll and all', n > 20 && worst < 1e-4, n + ' points, ' + worst.toExponential(1));
    check('…every point of the room and both her ends are in her box', off === 0 && seen === 32, off + ' ' + seen);
    check('…and lying still she\'s left out of it', still === 0, still);
  }
  const fake = { L: { spec: { openings: [{ dir: 'north', kind: 'door', to: 'x' }] } }, gx: 0, gy: 0, vessel: V };
  check('one-world takes a vessel room however you got there, a building room only from inside', oneWorldTakes(fake, null, () => true) && !oneWorldTakes({ ...fake, vessel: null }, null, () => true));
  const fv = read('client/game/js/panels/freelook-view.js'), so = read('client/game/js/panels/gl/solids.js'), rs = read('plugins/roomstage/index.js');
  const has = (src, ...xs) => xs.every((x) => src.includes(x));
  check('the view puts them on her hull every frame before the walk reads them, and carries you with the floor',
    // footSteps measures your own walk across freeCam.step (fs1), so that read sits between the step and the tick
    has(fv, 'freeCam.step(dt);\n      st.photoCam?.step(dt);\n      const fs1 = fs0 ? footAt(st) : null;\n      owVesselTick(st, now);','s.freeCam.rebase(now2[0] + r.gx - was[0] - x0, now2[1] + r.gy - was[1] - y0);', 'seaRideAt(p.x - s.gx, p.y - s.gy, p.hdg, now)'));
  {
    // her model hands the frame each room's glass and decking apart from her hull, and only the ones drawn as rooms are left out
    const { echelonParts, drawEchelon } = await import('../../client/game/js/panels/glass/echelon.js');
    const sent = (rooms) => { const got = new Set(); drawEchelon({ bayGroup: (r) => got.add(r), wire: () => {}, fill: () => {}, glow: () => {}, lamp: () => {} }, { x: 0, y: 0, hr: 0, ride: null, now: 0, night: 0, alpha: 1, eye: [1, 0, 0.3], rooms, gw: null, heading: 0 }); return got; };
    const P = echelonParts(), all = sent(null), less = sent(new Set(['saloon']));
    check('the room you\'re in is left out of her hull, and nothing else of her is', all.has(P.rooms.saloon) && !less.has(P.rooms.saloon) && less.size === all.size - 1 && less.has(P.body));
    check('…and nothing of the old cut through a whole storey is left', !so.includes('uVCutA') && !fv.includes('setVesselCut') && has(fv, 'if (!r || r.vessel) return null;'));
  }
  check('the server sends a vessel\'s rooms with her frame, from her tile as it is now',
    has(rs, 'frame: { vessel: { sx: R.at[0]', 'out.push({ tile: { x: f.grid_x, y: f.grid_y }, vessel: true, ship: f.id, rooms, ...(inHidden ? { band: atZone } : {}) });'));
  check('…but a hidden room of hers (`behind`, the boudoir) only to whoever is in it',
    has(rs, "const rooms = withState(kept.rooms.filter((rm) => !hidden(rm.zone) || rm.zone === atZone));"));
}

{
  // what the Stage did that GLASS took over on 2026-12-08: a resident's fridge door, and the ring on a Cachet's keypad
  const fv = read('client/game/js/panels/freelook-view.js'), ri = read('client/game/js/panels/room-interiors.js'), op = read('client/game/js/panels/oneworld-people.js');
  // a club's hazers (gl/room-club.js K.fogs) cross the mesh worker, reach the frame with the room's plan, and the frame draws
  // the haze in its air lit by the room's lamps as lit this frame (gl/room-haze.js, gl/interiors.js lampsLive)
  check('a club\'s hazers fill its air, lit by its own rig as lit this frame', ri.includes("'fogs', 'bake'];") && ri.includes('hazeNow: () =>')
    && read('client/game/js/panels/glass/interiors-near.js').includes('haze: !lod && room.hazeNow ? room.hazeNow() : null,')
    && read('client/game/js/panels/gl/interiors.js').includes('lampsLive: (r) =>') && read('client/game/js/panels/gl/context.js').includes('rooms.lampsLive(e.r)')
    && read('client/game/js/panels/gl/world.js').includes('g.view.drawRoomHaze({ air: opts.roomAir })') && read('client/game/js/panels/gl/room-club.js').includes('fogs.push({ p: nz, dir:'));
  // …and the server is told where you've stopped, which nothing did from then until 2026-12-26
  {
    const { settledAt } = await imp('client/game/js/panels/oneworld-people.js');
    const q = {}, me = (u, v, yaw = 0, seat = null, zone = 'a') => ({ zone, at: [u, v], yaw, seat }), ran = (m, t0, t1) => { let k = 0; for (let t = t0; t <= t1; t += 16) if (settledAt(q, m, t)) k++; return k; };
    let walked = 0; for (let i = 0; i < 60; i++) if (settledAt(q, me(i * 0.05, 1), i * 16)) walked++;
    check('where you stand goes to the server when you stop, once, and never as you walk', walked === 0 && ran(me(3, 1), 1000, 6000) === 1, String(walked));
    check('…again for a step away, a turn, a seat or another room, and not for a shuffle', ran(me(3.1, 1), 6000, 8000) === 0 && ran(me(3.6, 1), 8000, 10000) === 1 && ran(me(3.6, 1, 1.5), 10000, 12000) === 1
      && ran(me(3.6, 1, 1.5, 2), 12000, 14000) === 1 && ran(me(3.6, 1, 1.5, 2, 'b'), 14000, 16000) === 1);
    check('…with the room it was measured in, which the server holds it to', /if \(st\.foot && st\.inside\) owSettle\(st, now\);/.test(fv) && fv.includes("owRaw({ type: 'room_pos', zone: me.zone,")
      && read('server/index.js').includes('zone: typeof msg.zone === "string" ? msg.zone : null, at: msg.at') && read('plugins/roomstage/index.js').includes('(!zone || zone === zoneId) && specOf(zoneId)'));
  }
  check('a resident at the fridge swings its doors, off a mesh built without them', /if \(st\.foot\) owFridgeTick\(st, now\);/.test(fv) && fv.includes('r.hideMesh?.([], null, piece.id);') && fv.includes('swingBatch(createBatch(2048), swing, F.k)') && ri.includes("'bent', 'swing', 'fogs', 'bake'];") && ri.includes('swingNow: () =>') && read('client/game/js/panels/glass/interiors-near.js').includes('room.plumbGlass, room.fridgeExtra, room.warpExtra, room.helmExtra]'));
  check('their hand on the door follows its hinge, and with no door swung they reach in', op.includes('export const FRIDGE_OPEN') && op.includes("clip: fridgeHand(L, p, q.at, turn ? null : q.yaw, p.clip)") && op.includes("clip === 'fridgeOpen' ? 'reach' : 'rummage'"));
  check('a Cachet\'s keypad gets its ring and its first-time line, only for whoever may know of it', /if \(st\.foot\) owPadTick\(st\);/.test(fv) && fv.includes("if (I?.keypad && L && !r.cookExtra && !s.warm)") && fv.includes("const key = 'rs-pad-seen:' + at.q.piece;") && fv.includes('.fl-padcue{'));
}

console.log(bad ? `interiors:smoke — ${bad} of ${n} failed` : `interiors:smoke — ${n} checks passed`);
process.exit(bad ? 1 : 0);

