// room-bake: THE LIGHT BAKED INTO A ROOM (client/game/js/panels/gl/room-bake.js, docs/proposals/room-mood.md).
//
// A room with `flags.room.mood` has its light worked out once, in the mesh worker, into a grid the room's shader reads.
// Nothing about it shows in a mesh count, so this holds the sums: the packing, light falling off and stopping at what's in
// its way, the way it comes from, a pendant and a cove throwing theirs where they should, and every room in content/ that
// asks for it baking to something a shader can use. A room that doesn't ask is built as it always was.
import '../shapes/dom-stub.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let n = 0, bad = 0;
const check = (name, ok, why = '') => { n++; if (!ok) { bad++; console.log(`  ✗ ${name}${why ? ' (' + why + ')' : ''}`); } };
const imp = (f) => import(pathToFileURL(join(ROOT, f)).href);
const read = (f) => readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

const { bakeRoomLight, rgb9e5, BAKE_TUNE } = await imp('client/game/js/panels/gl/room-bake.js');
const { STRIDE } = await imp('client/game/js/panels/gl/ballpark-mesh.js');
const { buildRoom } = await imp('client/game/js/panels/gl/room-mesh.js');
const { roomLayout } = await imp('client/shared/room-layout.js');

// ── three floats in 32 bits, and back ──
const unpack = (u) => { const p = 2 ** ((u >>> 27) - 24); return [(u & 511) * p, ((u >>> 9) & 511) * p, ((u >>> 18) & 511) * p]; };
for (const c of [[0, 0, 0], [1, 1, 1], [0.004, 0.002, 0.001], [3.7, 0.2, 0.01], [40, 12, 0.5], [0.4999, 0.5001, 0.25]]) {
  const b = unpack(rgb9e5(...c)), m = Math.max(...c);
  check(`rgb9e5 keeps ${c}`, c.every((v, i) => Math.abs(v - b[i]) <= m / 256 + 1e-7), `came back ${b.map((v) => v.toFixed(5))}`);
}

// ── a bare box of a room with one lamp in it, and a screen across it ──
const L = roomLayout({ w: 4, d: 6, h: 3, mood: true });
const at = (k, u, v, y) => { const [nu, nv, ny] = k.n, i = Math.min(nu - 1, Math.floor((u / k.plan.w + 0.5) * nu)) + nu * (Math.min(nv - 1, Math.floor(v / k.plan.d * nv)) + nv * Math.min(ny - 1, Math.floor(y / k.plan.h * ny))); const c = unpack(k.light[i]); return { lum: (c[0] + c[1] + c[2]) / 3, way: [0, 1, 2].map((j) => k.way[i * 4 + j] / 127.5 - 1) }; };
const nothing = { n: 0, data: new Float32Array(0) };
function screen(v, y1) {   // a wall right across the room at `v`, up to `y1`, as two triangles
  const q = [[-2, 0], [2, 0], [2, y1], [-2, 0], [2, y1], [-2, y1]], data = new Float32Array(q.length * STRIDE);
  q.forEach(([u, y], i) => { const p = L.world(u, v, y); data.set(p, i * STRIDE); });
  return { n: q.length, data };
}
const bake = (lamp, solid = nothing, mood = { bounce: 0 }) => bakeRoomLight({ solid, textured: new Map(), windows: [], bakeLamps: [{ p: L.world(...lamp.at), k: 1, ...lamp }] }, L, mood);
{
  const open = bake({ at: [0, 1.5, 1.2], shape: 'globe' }), shut = bake({ at: [0, 1.5, 1.2], shape: 'globe' }, screen(3, 3));
  check('no lamps is no bake', bakeRoomLight({ solid: nothing, bakeLamps: [] }, L, {}) === null && bakeRoomLight({ solid: nothing, bakeLamps: null }, L, {}) === null);
  check('light falls off', at(open, 0, 2, 1.2).lum > 2 * at(open, 0, 5, 1.2).lum);
  check('a screen across the room stops it', at(shut, 0, 5, 1.2).lum < 0.2 * at(open, 0, 5, 1.2).lum, `${at(shut, 0, 5, 1.2).lum} against ${at(open, 0, 5, 1.2).lum}`);
  check('and not on the lamp\'s own side', at(shut, 0, 2.2, 1.2).lum > 0.8 * at(open, 0, 2.2, 1.2).lum);
  const w = at(open, 0, 5, 1.2).way;
  check('the way it comes from points at the lamp', w[1] < -0.7 && Math.abs(w[0]) < 0.25, `${w.map((x) => x.toFixed(2))}`);
  const lit = bake({ at: [0, 1.5, 1.2], shape: 'globe' }, screen(3, 3), { bounce: 1 });
  check('the bounce reaches round it, a little', at(lit, 0, 3.6, 1.2).lum > at(shut, 0, 3.6, 1.2).lum && at(lit, 0, 5.6, 1.2).lum < at(open, 0, 5.6, 1.2).lum);
}
{
  const down = bake({ at: [0, 3, 1.6], shape: 'down' }), up = bake({ at: [0, 3, 1.6], shape: 'up', r: 1 });
  check('a trough lights the floor and not the ceiling', at(down, 0, 3, 0.2).lum > 4 * at(down, 0, 3, 2.9).lum);
  check('a cove the ceiling and not the floor', at(up, 0, 3, 2.9).lum > 4 * at(up, 0, 3, 0.2).lum);
  const warm = unpack(bake({ at: [0, 3, 1.6] }).light[0]), pink = unpack(bake({ at: [0, 3, 1.6], tint: [1.6, 0.5, 0.9] }).light[0]);
  check('a plain lamp is a filament, a neon one keeps its colour', warm[0] > 1.8 * warm[2] && pink[2] > pink[1]);
}

// ── every room in content/ that asks for one ──
const dir = join(ROOT, 'content', 'zones'), moods = [];
for (const f of readdirSync(dir)) { const t = readFileSync(join(dir, f), 'utf8'); if (t.includes('"mood"')) { const z = JSON.parse(t), r = z.flags?.room; if (r?.mood) moods.push({ zone: z.id, room: r, flags: z.flags }); } }
check('the Embassy asks for it', moods.some((m) => m.zone === 'zone_residential_lobby') && moods.some((m) => m.zone === 'zone_apt_1'), `${moods.length} rooms do`);
const { roomSpecOf } = await imp('client/shared/room-layout.js');
for (const { zone, room, flags } of moods) {
  const known = new Set(['gain', 'fill', 'bounce', 'air']);
  check(`${zone}: only keys that are read`, room.mood === true || Object.keys(room.mood).every((k) => known.has(k)), JSON.stringify(room.mood));
  const spec = roomSpecOf(flags, false) || roomSpecOf(flags, true);
  check(zone + ': its spec keeps the mood, whole', ['gain', 'fill', 'bounce', 'air'].every((k) => Number.isFinite(spec?.mood?.[k])));
  if (!spec?.mood) continue;
  const R = roomLayout(spec, []), m = buildRoom(R, { seed: 1, lampOn: true, doorsIn: true }), k = bakeRoomLight(m, R, R.spec.mood);
  if (!k) { check(`${zone} bakes`, false, 'null: nothing in it is a light'); continue; }
  const N = k.n[0] * k.n[1] * k.n[2];
  check(`${zone}: a grid in budget`, N <= BAKE_TUNE.cells * 1.15 && k.light.length === N && k.way.length === N * 4, `${k.n}`);
  let lit = 0, far = 0; for (let i = 0; i < N; i++) { const c = unpack(k.light[i]); if (c[0] > 0) lit++; if (!(c[0] < 60)) far++; }
  check(`${zone}: light in nearly all of it, and none of it mad`, lit > 0.9 * N && far === 0 && k.mean.every(Number.isFinite), `${lit} of ${N}`);
  check(`${zone}: its exposure isn't on a stop`, k.expo > BAKE_TUNE.expo[0] * 1.01 && k.expo < BAKE_TUNE.expo[1] * 0.99, `${k.expo}`);
  check(`${zone}: people get plain lamps, thirteen at most`, k.lamps.length > 0 && k.lamps.length <= 13 && k.lamps.every((l) => l.p.every(Number.isFinite) && l.k > 0));
}
{
  const plain = buildRoom(roomLayout({ w: 4, d: 6, h: 3 }), { seed: 1, lampOn: true, doorsIn: true });
  check('a room that doesn\'t ask has none', plain.bakeLamps === null);
}

// ── the wiring, a hop at a time: any one missing and the room is quietly lit by six lamps as before ──
const P = 'client/game/js/panels/', I = read(P + 'gl/interiors.js'), W = read(P + 'room-mesh-worker.js'), RI = read(P + 'room-interiors.js'), WS = read(P + 'windshield.js');
check('the worker bakes it and hands its buffers over', /out\.bake = bakeRoom\(m, L\)/.test(W) && /out\.bake\.light\.buffer, out\.bake\.way\.buffer/.test(W));
check('the page asks the worker for it', /MESH_FIELDS = [^\n]*'bake'/.test(RI) || /'fogs', 'bake'\]/.test(RI));
check('a frame carries it', /bake: !lod && room\.bakeNow/.test(read(P + 'glass/interiors-near.js')));
check('both the probe and the room are drawn with it', (I.match(/setBake\(h, r, RL/g) || []).length === 2);
check('its textures go with the mesh', /dropProbe\(key\); dropVol\(h\);/.test(I));
check('the air is off on a phone, and goes through install.js', /roomAir: 0/.test(WS) && /roomAir: RENDER_TUNE\.roomAir/.test(WS) && /roomAir: opts\.roomAir/.test(read(P + 'gl/install.js')));
// (gl/interiors.js changes two lines of the shared lamp loop as it takes it in: reworded there, a baked room would be lit twice)
const RL = read(P + 'gl/room-light.js');
check('the shared loop still has the two lines the room shader changes', ['if (uLampK[i] <= 0.0) continue;', 'diff += lc * lam * att;'].every((l) => RL.split(l).length === 2 && I.includes("replace('" + l + "'")));
// (a 3-D sampler and a 2-D one on the same unit is an error at the draw, and the room goes black)
const units = [...I.matchAll(/^const (\w+_UNIT) = (\d+)/gm)].map((m) => [m[1], +m[2]]), vol = units.find((x) => x[0] === 'VOL_UNIT')?.[1];
check('its two texture units are its own', vol > 0 && units.every(([k, v]) => k === 'VOL_UNIT' || (v !== vol && v !== vol + 1)), JSON.stringify(units));

console.log(bad ? `room-bake: ${bad} of ${n} FAILED` : `room-bake: ${n} checks, ${moods.length} rooms`);
process.exit(bad ? 1 : 0);
