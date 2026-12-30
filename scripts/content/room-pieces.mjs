// WHERE THE FURNITURE STANDS, IN EVERY ROOM YOU CAN WALK (scripts/content/room-pieces-lib.mjs has the rules). A TV hung
// across a flat's front door in the Solenne, because the layout only kept hung things off a doorway in the back wall
// (2026-12-28).
//
// Each room is laid out as the game lays it (plugins/roomstage stageSpec): its rows by layRows, its doorways off its
// building's plan. Nothing in any room may hang over a doorway, a lock's reader or the glass, or stand in a doorway;
// and in a home the set is watched, the kitchen's together and the bed's away from the front door.
//
// A piece staff put somewhere by hand in the arrange mode (`flags.spot_staff`) stays there, so it's never a fault.
// `--report` lists those.
//
//   node scripts/content/room-pieces.mjs                 the gate
//   node scripts/content/room-pieces.mjs --report        every fault by kind, homes first
//   node scripts/content/room-pieces.mjs <text> ...      only rooms whose id has <text> in it (`text$`, ends with it), with
//                                                        every piece's place
//   ... --json <file>                                    and the plans written to a file, for drawing
import fs from 'node:fs';
import path from 'node:path';
import { roomSpecOf, withAnnex, annexFrame, layRows, roomLayout, placeSpot, waysIn, pieceBoxes, pieceHangs } from '../../client/shared/room-layout.js';
import { walkPlans, buildingView, SET_ASIDE_MAP } from '../../client/shared/building-graph.js';
import { roomFaults, homeFaults } from './room-pieces-lib.mjs';

const C = path.resolve(process.cwd(), 'content');
// read side by side: 18,000 zone files one after another is 12 s of waiting on the disk, and this is 3
async function readDir(dir, wide = 48) {
  const files = fs.readdirSync(path.join(C, dir)).filter((f) => f.endsWith('.json')), out = new Array(files.length);
  let i = 0;
  await Promise.all(Array.from({ length: wide }, async () => { while (i < files.length) { const k = i++; out[k] = JSON.parse(await fs.promises.readFile(path.join(C, dir, files[k]), 'utf8')); } }));
  return out;
}
const JSON_TO = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : null, words = process.argv.slice(2).filter((a) => !a.startsWith('--') && a !== JSON_TO), only = words.length ? words : null, REPORT = process.argv.includes('--report');
const zones = new Map((await readDir('zones')).map((z) => [z.id, z])), maps = await readDir('maps');
const rows = new Map(), items = new Map((await readDir('items')).map((i) => [i.id, i]));
for (const f of await readDir('furniture')) if (f.object_type !== 'light') { if (!rows.has(f.zone_id)) rows.set(f.zone_id, []); rows.get(f.zone_id).push(f); }
const residents = new Set((await readDir('npc_residences')).map((r) => r.zone_id));
const itemOf = (f) => (f.flags?.item_id ? items.get(f.flags.item_id) || null : null);
const first = (v) => (Array.isArray(v) ? v[0] : v);
const annexOf = (z) => { const i = zones.get(first(z?.exits?.in)); return i && first(i.exits?.out) === z.id && i.parent_zone === z.id ? i : null; };
const specs = new Map();
const specOf = (id) => {
  if (specs.has(id)) return specs.get(id);
  const z = zones.get(id), m = parseInt(z?.marker, 10);
  let s = z ? roomSpecOf(z.flags, !!z.flags?.is_apartment, { storey: Number.isFinite(m) ? m : null }) : null;
  const a = s && annexOf(z);
  if (a) s = withAnnex(s, a.id, a.name);
  specs.set(id, s);
  return s;
};
const plans = walkPlans({ zones, maps, specOf: (z) => specOf(z.id) });
// Somewhere people live: a flat, a room somebody has as their residence, and every room of a flat that has more than one
const owned = new Set([...zones.values()].map((z) => z.flags?.private_to).filter(Boolean));
const isHome = (z) => !!z && (!!z.flags?.is_apartment || residents.has(z.id) || !!z.flags?.private_to || owned.has(z.id));

// ── the rules on made-up rooms ──
// A flat with its front door in a side wall, as the Solenne's are: the set must go anywhere but over it, and the check
// has to say so when it doesn't.
const bad = [];
{
  const S = { ...roomSpecOf({ is_apartment: true, room: { w: 5, d: 12, h: 3, studio: false, balcony: false, glass: ['front', 'right'] } }, true), openings: [{ kind: 'door', dir: 'west', wall: 'left', a: 8.6, b: 9.5, to: 'the landing' }] };
  const row = (id, arche, form, spot) => ({ id, name: id, zone_id: 'made_up', object_type: 'furniture', flags: { look: { arche, form }, ...(spot ? { spot } : {}) } });
  const flat = [row('bed', 'bed', 'platform'), row('fridge', 'cold', 'fridge'), row('sink', 'sink', 'kitchen'), row('hob', 'hob', 'range'), row('wardrobe', 'wardrobe', 'wardrobe'), row('sofa', 'sofa', 'sofa'), row('coffee', 'table', 'coffee'), row('table', 'table', 'dining'), row('chair_1', 'seat', 'chair'), row('chair_2', 'seat', 'chair')];
  const judged = (list) => { const L = roomLayout(S, layRows(list, S, {}).pieces); return { L, faults: [...roomFaults(L.spec, L), ...homeFaults(L.spec, L)] }; };
  const over = { wall: 'left', along: 9 }, set = (spot) => row('set', 'screen', 'flat', spot);
  const a = judged([...flat, set()]);
  if (a.faults.length) bad.push(`a made-up flat comes out with ${a.faults.map((f) => `${f.kind} ${f.id}`).join(', ')}`);
  const b = judged([...flat, set(over)]);
  if (b.faults.some((f) => f.kind === 'across')) bad.push('a set saved over the front door in a side wall is left there');
  const c = roomLayout(S, layRows([...flat, set()], S, {}).pieces.map((p) => (p.id === 'set' ? { ...p, spot: over } : p)));
  if (!roomFaults(c.spec, c).some((f) => f.kind === 'across' && f.id === 'set')) bad.push("a set hung over the front door isn't called a fault");
  const d = placeSpot(S, [], 'screen', [1.1, 0.12, 0.65], { form: 'flat', test: over, byHand: true });
  if (d) bad.push('the arrange mode lets a set be dropped over the front door');
}

let rooms = 0, homes = 0;
const all = [], drawn = [], byHand = [];
for (const z of zones.values()) {
  if (only && !only.some((w) => (w.endsWith('$') ? z.id.endsWith(w.slice(0, -1)) : z.id.includes(w)))) continue;
  if (z.map_id === SET_ASIDE_MAP) continue;
  const s0 = specOf(z.id);
  if (!s0) continue;
  // (an en-suite is laid out with its flat, below)
  const host = zones.get(first(z.exits?.out));
  if (host && annexOf(host) === z && specOf(host.id)) continue;
  const b = plans.get(z.id), S = b ? buildingView(b, z.id, s0, { specOf }).spec : s0;
  const pieces = layRows(rows.get(z.id) || [], S, { finish: S.finish, itemOf }).pieces;
  const A = S.annex ? annexFrame(S) : null, inner = A ? layRows(rows.get(S.annex.zone) || [], A.spec, { annex: true, finish: S.annex.finish, itemOf }).pieces : [];
  const L = roomLayout(S, [...pieces, ...inner]), home = isHome(z);
  rooms++; if (home) homes++;
  const faults = [...roomFaults(L.spec, L), ...(home ? homeFaults(L.spec, L) : [])];
  // the en-suite on its own, by the same rules
  if (A) faults.push(...roomFaults(A.spec, roomLayout(A.spec, inner.map((p) => ({ ...p, annex: false })))));
  const held = new Set([...(rows.get(z.id) || []), ...(A ? rows.get(S.annex.zone) || [] : [])].filter((r) => r.flags?.spot && r.flags.spot_staff).map((r) => r.id));
  for (const f of faults) (held.has(f.id) ? byHand : all).push({ zone: z.id, home, ...f });
  if (JSON_TO) drawn.push({ id: z.id, name: z.name, home, w: S.w, d: S.d, windows: S.windowless ? [] : S.windows || [], ways: waysIn(S), annex: L.annex ? [L.annex.u0, L.annex.u1, L.annex.v0, L.annex.v0 + S.annex.d] : null, plan: S.plan || null, stairs: L.solid.filter((q) => q.y), walls: S.walls || [], faults, placed: L.placed.map((p) => ({ id: p.id, name: p.name, arche: p.arche, form: p.form, u: p.u, v: p.v, w: p.w, d: p.d, turn: p.turn, on: p.on, annex: !!p.annex, hangs: pieceHangs(p), boxes: pieceBoxes(p) })) });
  if (only) {
    console.log(`${z.id}${home ? ' (home)' : ''}: ${S.w} x ${S.d}, ways ${(S.openings || []).filter((o) => o.wall).map((o) => `${o.wall} ${o.a ?? ''}..${o.b ?? ''} ${o.kind} ${o.to}`).join('; ')}; glass ${(S.windowless ? [] : S.windows || []).map((q) => `${q.wall} ${q.a.toFixed(1)}..${q.b.toFixed(1)} ${q.kind}`).join('; ')}${S.annex ? `; en-suite ${S.annex.door.map((x) => x.toFixed(2)).join('..')}` : ''}${S.plan ? '; studio' : ''}`);
    const fl = new Map((rows.get(z.id) || []).map((r) => [r.id, r]));
    for (const p of L.placed.filter((q) => !q.annex)) console.log(`   ${p.id.padEnd(48)} ${`${p.arche}/${p.form}`.padEnd(18)} u ${p.u.toFixed(2).padStart(6)} v ${p.v.toFixed(2).padStart(6)}  ${p.w.toFixed(2)}x${p.d.toFixed(2)}x${p.h.toFixed(2)} turn ${String(p.turn).padStart(4)} ${p.wall || (p.on ? `on ${p.on}` : '')} ${fl.get(p.id)?.flags?.spot ? (fl.get(p.id).flags.spot_staff ? 'staff' : 'spot') : 'ruled'}`);
  }
}
const line = (f) => `${f.zone}: ${f.kind}, ${f.id} (${f.name}), ${f.note}`;
if (REPORT || only) {
  const tally = {};
  for (const f of all) { const k = `${f.home ? 'home' : 'room'} ${f.kind}`; tally[k] = (tally[k] || 0) + 1; }
  for (const f of all.sort((a, b) => b.home - a.home || a.kind.localeCompare(b.kind) || a.zone.localeCompare(b.zone))) console.log(`${f.home ? 'home' : '    '} ${line(f)}`);
  for (const f of byHand) console.log(`  by hand, left as it is: ${line(f)}`);
  console.log(JSON.stringify(tally));
}
for (const b of bad) console.error(`✗ ${b}`);
if (JSON_TO) fs.writeFileSync(JSON_TO, JSON.stringify(drawn));
if (all.length) { if (!REPORT && !only) for (const f of all) console.error(`✗ ${line(f)}`); }
if (all.length || bad.length) process.exitCode = 1;
console.log(`${all.length || bad.length ? '✗' : '✓'} room-pieces: ${rooms} rooms, ${homes} homes, ${all.length + bad.length} fault(s), ${byHand.length} more placed by hand`);
