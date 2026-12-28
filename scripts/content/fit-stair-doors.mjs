// Fit a stairs door in every walked room with a way up or down that nothing draws.
//
//   node scripts/content/fit-stair-doors.mjs [--write | --check] [--only <text>] [--refit]
//
// A room walked in GLASS shows its ways out: a doorway, a flight of stairs, a lift. A way up or down with no flight (a
// tower's fire stair, a bar's cellar, the way onto a roof) had nothing in the picture at all, so you had to know to type
// it. `flags.room.stairwell` ({ wall, at, w, finish, label }, client/shared/room-layout.js) puts one door on the wall for
// all of a room's ways like that, worked with F (docs/reference/street-doors.md, "The stairs door").
//
// WHERE IT GOES. A dead STAIRS door already drawn on the wall (`decor.doors`) becomes it and stops being dead. Otherwise
// it's the clear stretch of wall nearest where the building's plan has the stair (`flags.room.doors.up`/`down`), or in a
// room with none, off in a corner away from the street door. Clear means: no doorway, lift, window or other drawn door
// on it, nothing standing or hung in front of it (tested against the room's own mesh, furnished), and floor in front
// that you can walk to from every other way in.
//
// `--check` is the gate: red if a walked room has a way up or down with nothing drawn, or if a door that's been fitted is
// no longer clear. `--refit` moves a fitted one that isn't clear any more. Idempotent otherwise.
import fs from 'node:fs';
import path from 'node:path';
import { CONTENT_DIR, canonicalJson } from './lib.mjs';
import { buildingGraph, buildingLayout, buildingView, zoneSpecOf, exitTargets } from '../../client/shared/building-graph.js';
import { layRows, roomLayout, roomPath, openingInside, roomFree, doorwaysOf, stairwellWaysOf, pieceBoxes, pieceHangs } from '../../client/shared/room-layout.js';
import { buildRoom } from '../../client/game/js/panels/gl/room-mesh.js';
import { STAIR_DARK } from '../../client/game/js/panels/gl/room-decor.js';
import { STRIDE } from '../../client/game/js/panels/gl/ballpark-mesh.js';

const WRITE = process.argv.includes('--write'), CHECK = process.argv.includes('--check'), REFIT = process.argv.includes('--refit');
const ONLY = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
const DOOR_DEEP = STAIR_DARK - 0.002;   // trim standing further off the wall than its dark panel comes through the door
const FRONT_M = 1.02, BESIDE_M = 0.16;   // the floor in front of it that has to be clear: room-layout.js keepClear's strip, so nothing is laid out again for it

// What it's made of, by whose building it is. Steel is a fire door, and what's right for a yard, a works or a tower.
const FINISH = [
  [/^zone_meridian_unit_/, 'walnut'], [/^zone_(residential|halcyon|solenne)_lobby/, 'bronze'],
  [/^zone_(corbett|palais|mq_cherry_office|jolenes|mulcahy|hf_sitting|hughsong|restassured)/, 'walnut'],
  [/^zone_(regerts|filament|util_zone_regerts|hf_topmarket_crown|trackmarks)/, 'paint'],
];
const finishOf = (id) => FINISH.find(([re]) => re.test(id))?.[1] || 'steel';

async function readDir(t) {
  const d = path.join(CONTENT_DIR, t), names = fs.readdirSync(d).filter((f) => f.endsWith('.json')), out = [];
  for (let i = 0; i < names.length; i += 64) out.push(...await Promise.all(names.slice(i, i + 64).map(async (f) => ({ file: path.join(d, f), data: JSON.parse(await fs.promises.readFile(path.join(d, f), 'utf8')) }))));
  return out;
}
const [zf, mf, ff, itf] = await Promise.all(['zones', 'maps', 'furniture', 'items'].map(readDir));
const Z = new Map(zf.map((z) => [z.data.id, z.data])), fileOf = new Map(zf.map((z) => [z.data.id, z.file])), maps = mf.map((m) => m.data);
const items = new Map(itf.map((i) => [i.data.id, i.data])), itemOf = (f) => (f.flags?.item_id ? items.get(f.flags.item_id) || null : null);
const rows = new Map(); for (const { data: r } of ff) if (r.zone_id && r.object_type !== 'light') (rows.get(r.zone_id) || rows.set(r.zone_id, []).get(r.zone_id)).push(r);

let memo = new Map();
const specOf = (z) => { if (!z) return null; if (!memo.has(z.id)) memo.set(z.id, zoneSpecOf(Z, z)); return memo.get(z.id); };
const specById = (id) => specOf(Z.get(id));
const graphs = [...buildingGraph({ zones: Z, maps, specOf }).values()].filter((b) => b.readiness === 'ready' && (!ONLY || b.walk.some((id) => id.includes(ONLY))));

// a room's ways up and down that nothing draws, each { dir, to }
function undrawn(b, plan, id) {
  const z = Z.get(id), out = [];
  if (!plan.rooms[id] || z.flags?.elevator || specOf(z)?.void) return out;
  const { spec } = buildingView({ b, plan }, id, specOf(z), { specOf: specById }), ops = spec.openings || [];
  for (const dir of ['up', 'down']) for (const to of exitTargets(z.exits, dir)) if (!ops.some((o) => o.kind !== 'stairwell' && o.dir === dir && o.to === to)) out.push({ dir, to });
  return out;
}
const layout = (b, plan, id) => {
  const { spec } = buildingView({ b, plan }, id, specOf(Z.get(id)), { specOf: specById });
  // ⚠ THE FURNITURE AS IT STANDS WITH NO DOOR FITTED. Laid out with the door in, a piece in its way had already been moved
  // for it, so a door was "clear" that had pushed the vat hall's pump manifold across the room
  const bare = { ...spec, stairwell: null, openings: (spec.openings || []).filter((o) => o.kind !== 'stairwell') };
  return roomLayout(spec, layRows(rows.get(id) || [], bare, { finish: spec.finish, itemOf }).pieces);
};
const across = (w) => w === 'front' || w === 'back';
// every vertex triple of a room's mesh as a box on each wall: [along0, along1, deep0, deep1, y0, y1]
// (`own`: the room has its door already, whose frame and sign are left out: `noStairs`)
function facesOn(L, wall, own = false) {
  const D = L.d, hu = L.w / 2, m = buildRoom(L, { seed: 3, lampOn: true, doorsIn: true, noStairs: own }), out = [], O = L.world(0, 0, 0);
  // world to the wall's own frame, from three points of the room's own transform
  const ex = L.world(1, 0, 0).map((v, i) => v - O[i]), ez = L.world(0, 1, 0).map((v, i) => v - O[i]);
  for (const batch of [m.solid, ...(m.textured?.values?.() || []), ...(m.glass ? [m.glass] : [])]) {
    if (!batch?.data) continue;
    const data = batch.data, n = batch.n ?? data.length / STRIDE;
    for (let i = 0; i + 2 < n; i += 3) {
      let a0 = 1e9, a1 = -1e9, d0 = 1e9, d1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (let k = 0; k < 3; k++) {
        const q = (i + k) * STRIDE, x = data[q] - O[0], y = data[q + 1] - O[1], z = data[q + 2] - O[2];
        const u = x * ex[0] + z * ex[2], v = x * ez[0] + z * ez[2], a = across(wall) ? u : v, d = wall === 'front' ? v : wall === 'back' ? D - v : wall === 'left' ? u + hu : hu - u;
        a0 = Math.min(a0, a); a1 = Math.max(a1, a); d0 = Math.min(d0, d); d1 = Math.max(d1, d); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      if (d1 > DOOR_DEEP + 0.002 && d0 < FRONT_M && y1 > 0.03) out.push([a0, a1, d0, d1, y0, y1]);
    }
  }
  return out;
}
// what's on the wall between two heights, in front of the door's own panel; the ceiling's trim and the floor don't count
const onIt = (faces, a, b, y0, y1) => faces.find((f) => f[0] < b - 0.005 && f[1] > a + 0.005 && f[4] < y1 && f[5] > y0 && f[3] > DOOR_DEEP + 0.002 && !(f[4] < 0.02 && f[5] < 0.035));
// whether its sign has to go beside it: something over the head, a beam or a low band. The door itself stands under it.
const signOf = (L, faces, at, w) => { const DH = Math.min(2.05, L.h - 0.3); return L.h - (DH + 0.07) >= 0.2 && onIt(faces, at - w / 2, at + w / 2, DH + 0.07, DH + 0.22) ? 'side' : null; };
// Whether a door at `at` on `wall` is clear, or why not. `faces` is facesOn for the wall, off the room with no door fitted.
function clearAt(L, faces, wall, at, w) {
  const S = L.spec, side = !across(wall), hi = side ? L.d : L.w / 2, lo = side ? 0 : -L.w / 2, a = at - w / 2 - 0.08, b = at + w / 2 + 0.08, DH = Math.min(2.05, L.h - 0.3);
  if (a < lo + 0.02 || b > hi - 0.02) return 'off the wall';
  if (S.hull) return 'a hull';
  for (const o of S.openings || []) if (o.kind !== 'stairwell' && o.wall === wall && o.a - 0.14 < b && o.b + 0.14 > a) return `the way ${o.dir || 'shut'}`;
  const panes = S.windowless ? [] : S.windows?.length ? S.windows : S.window ? [{ wall: 'front', a: S.window[0], b: S.window[1] }] : [];
  for (const q of panes) if (q.wall === wall && q.a - 0.05 < b && q.b + 0.05 > a) return 'a window';
  for (const [has, q] of [[S.annex, 'back'], [S.balcony, 'front']]) if (has && q === wall && has.door[0] - 0.1 < b && has.door[1] + 0.1 > a) return 'its other door';
  // (the door and its frame, 7 cm a side: a rail or a kerb stops flush against that, room-decor.js runsClear)
  let hit = onIt(faces, at - w / 2 - 0.07, at + w / 2 + 0.07, 0.03, DH - 0.01);
  // (its sign, by the handle: about 0.55 m of wall at eye height)
  if (!hit && signOf(L, faces, at, w)) { const s = wall === 'front' || wall === 'right' ? 1 : -1, e = at + s * (w / 2 + 0.1), g = e + s * 0.55; hit = Math.min(e, g) < lo || Math.max(e, g) > hi ? [0, 0, 0, 0, 1.5, 1.62] : onIt(faces, Math.min(e, g), Math.max(e, g), 1.5, 1.62); }
  if (hit) return `something ${hit[2].toFixed(2)} to ${hit[3].toFixed(2)} m out at ${hit[4].toFixed(2)} to ${hit[5].toFixed(2)} m up`;
  const o = { kind: 'stairwell', wall, a: at - w / 2, b: at + w / 2 }, spot = openingInside(L, o).at;
  if (!roomFree(L, spot[0], spot[1])) return 'no floor to stand on';
  const a2 = at - w / 2 - BESIDE_M, b2 = at + w / 2 + BESIDE_M;
  const fp = across(wall) ? [a2, b2, wall === 'front' ? 0 : L.d - FRONT_M, wall === 'front' ? FRONT_M : L.d] : [wall === 'left' ? -L.w / 2 : L.w / 2 - FRONT_M, wall === 'left' ? -L.w / 2 + FRONT_M : L.w / 2, a2, b2];
  const by = L.placed.find((p) => !p.annex && !p.on && !pieceHangs(p) && pieceBoxes(p).some((q) => q[0] < fp[1] - 0.01 && q[1] > fp[0] + 0.01 && q[2] < fp[3] - 0.01 && q[3] > fp[2] + 0.01));
  if (by) return by.name || by.form;
  for (const q of doorwaysOf(S)) { const from = openingInside(L, q).at; if (roomFree(L, from[0], from[1]) && !roomPath(L, from, spot)) return `no way to it from the way ${q.dir}`; }
  return null;
}
// where the ways would rather be: where the plan has the stair, or a corner off away from the street door
function wanted(L, id, ways) {
  const q = Z.get(id).flags?.room?.doors || {}, p = ways.map((w) => q[w.dir]).find(Array.isArray);
  if (p) return (u, v) => Math.hypot(u - p[0], v - p[1]);
  const fronts = (L.spec.openings || []).filter((o) => o.kind === 'front').map((o) => openingInside(L, o).at), lifts = (L.spec.openings || []).filter((o) => o.lift).map((o) => openingInside(L, o).at);
  const corner = (u, v) => Math.min(...[[-1, 0], [1, 0], [-1, 1], [1, 1]].map(([s, k]) => Math.hypot(u - s * L.w / 2, v - k * L.d)));
  return (u, v) => corner(u, v) + (lifts.length ? Math.min(...lifts.map((l) => Math.hypot(u - l[0], v - l[1]))) * 0.5 : 0) - (fronts.length ? Math.min(...fronts.map((f) => Math.hypot(u - f[0], v - f[1]))) * 0.6 : 0);
}
const DEAD = /^(fire )?stairs?$/i;
function fit(b, plan, id, ways) {
  const L = layout(b, plan, id), S = L.spec, seen = {}, faces = (w) => seen[w] || (seen[w] = facesOn(L, w));
  const dead = (Array.isArray(S.decor?.doors) ? S.decor.doors : []).find((d) => DEAD.test(String(d.text || d.label || d.name || '')));
  if (dead) return { wall: dead.wall || 'back', at: Number(dead.at) || 0, w: Math.min(1.4, Number(dead.w) || 0.95), was: dead };
  const cost = wanted(L, id, ways); let best = null, why = {};
  for (const w of [0.95, 0.85, 0.78]) {
    for (const wall of ['back', 'left', 'right', 'front']) {
      const side = !across(wall), lo = side ? 0 : -L.w / 2, hi = side ? L.d : L.w / 2;
      for (let at = lo + w / 2 + 0.12; at <= hi - w / 2 - 0.1; at += 0.05) {
        const A = +at.toFixed(2), u = side ? (wall === 'left' ? -L.w / 2 : L.w / 2) : A, v = side ? A : wall === 'back' ? L.d : 0, k = cost(u, v) + (wall === 'front' ? 0.4 : 0);
        if (best && k >= best.k) continue;
        const no = clearAt(L, faces(wall), wall, A, w);
        if (no) { why[wall] = no; continue; }
        best = { wall, at: A, w, k, sign: signOf(L, faces(wall), A, w) };
      }
    }
    if (best) break;
  }
  return best || { why };
}

const bad = [], writes = [], t0 = Date.now(); let rooms = 0, fitted = 0;
for (const b of graphs) {
  const plan = buildingLayout(b, { zones: Z, specOf });
  for (const id of b.walk) {
    if (ONLY && !id.includes(ONLY)) continue;
    const z = Z.get(id), ways = undrawn(b, plan, id), has = z.flags?.room?.stairwell; let refit = false;
    if (!ways.length) { if (has) bad.push(`${id}: a stairs door with no way behind it`); continue; }
    rooms++;
    if (has) {
      const L = layout(b, plan, id), sw = L.spec.stairwell, got = stairwellWaysOf(L.spec);
      if (!sw) { bad.push(`${id}: flags.room.stairwell isn't a door (${JSON.stringify(has)})`); continue; }
      for (const w of ways) if (!got.some((o) => o.dir === w.dir && o.to === w.to)) bad.push(`${id}: ${w.dir} to ${w.to} isn't behind its stairs door`);
      // judged on the room without it, so its own frame and leaf aren't in its way
      const no = clearAt(L, facesOn(L, sw.wall, true), sw.wall, sw.at, sw.w);
      if (no && REFIT) refit = true;
      else if (no) bad.push(`${id}: its stairs door (${sw.wall} ${sw.at}) isn't clear: ${no}`);
      if (!refit) continue;
    }
    if (CHECK) { bad.push(`${id}: ${ways.map((w) => w.dir).join(' and ')} with nothing drawn`); continue; }
    const f = fit(b, plan, id, ways), s = specOf(z);
    if (f.why) { bad.push(`${id} (${s.w} x ${s.d}): no clear wall for a stairs door: ${JSON.stringify(f.why)}`); continue; }
    fitted++;
    const swell = { wall: f.wall, at: f.at, ...(f.w !== 0.95 ? { w: f.w } : {}), ...(finishOf(id) !== 'steel' ? { finish: finishOf(id) } : {}), ...(f.sign ? { sign: f.sign } : {}) };
    console.log(`${id.padEnd(48)} ${`${s.w} x ${s.d}`.padEnd(15)} ${ways.map((w) => w.dir).join('+').padEnd(8)} ${f.wall} ${f.at} w ${f.w} ${swell.finish || 'steel'}${f.sign ? '  sign beside it' : ''}${f.was ? '  (its dead STAIRS door)' : ''}`);
    if (WRITE) writes.push([id, swell, f.was]);
  }
}
for (const [id, swell, was] of writes) {
  const file = fileOf.get(id), z = JSON.parse(fs.readFileSync(file, 'utf8')), r = z.flags.room;
  r.stairwell = swell;
  if (was) { r.decor.doors = r.decor.doors.filter((d) => !(DEAD.test(String(d.text || d.label || d.name || '')) && (d.wall || 'back') === (was.wall || 'back') && d.at === was.at)); if (!r.decor.doors.length) delete r.decor.doors; }
  fs.writeFileSync(file, canonicalJson(z));
}
for (const m of bad) console.error('✗ ' + m);
console.log(`${rooms} rooms with a way up or down behind a door, ${fitted} ${WRITE ? 'fitted' : 'to fit'}, ${bad.length} wrong (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
process.exit(bad.length ? 1 : 0);
