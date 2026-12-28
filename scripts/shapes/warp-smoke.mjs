// Furniture that changes while you're on something (docs/proposals/altered-states.md, "The furniture"), held without a GPU:
//
//   1. every shape and skin has its arm in the shader, and every one is in some mood's list, as is every stand-in
//   2. every stand-in builds: finite, stood on the floor, no taller than the room, the same twice for one seed, and not a
//      mesh that takes seconds (the cat statue was 200,000 triangles)
//   3. each family of drug has its own mood, sober has none, and nobody sober has anything hung on their room
//   4. two minutes of every mood in a furnished room: pieces take turns, never more rows than the shader has, never the
//      piece somebody's on, nothing jumps while you're looking at it, a deliriant's never change in front of you, and it all
//      goes back when it wears off
//   5. reduced motion leaves out every shape that is a movement
//
//   node scripts/shapes/warp-smoke.mjs
import { WARP_MAX, WARP_SHAPES, WARP_SKINS, WARP_VS, WARP_FS, setWarp } from '../../client/game/js/panels/gl/warp-glsl.js';
import { MOODS, moodsOf, rollTurn, warpTick, warpClear, warpTurns, warpable, hung, seenFrom, ODD_NAMES, forceWarp } from '../../client/game/js/panels/room-warp.js';
import { ODDMENTS, oddment } from '../../client/game/js/panels/gl/room-oddments.js';
import { CHANNELS, channelsOf } from '../../client/game/js/panels/altered-state.js';
import { FX_BY_FAMILY } from '../../client/shared/drug-fx.js';
import { roomLayout, layRows, roomSpecOf } from '../../client/shared/room-layout.js';
import { STRIDE } from '../../client/game/js/panels/gl/ballpark-mesh.js';
import { buildRoom } from '../../client/game/js/panels/gl/room-mesh.js';
import { chunkBatch, ownOf, pieceNo } from '../../client/game/js/panels/gl/room-chunk.js';

let bad = 0, n = 0;
const ok = (name, pass, detail = '') => { n++; if (!pass) { bad++; console.log(`  ✗ ${name}${detail ? '  ↳ ' + detail : ''}`); } };

// ── 1. the lists and the shader ──
WARP_SHAPES.forEach((s, i) => i && ok(`shape ${s} has an arm`, WARP_VS.includes(`(k == ${i})`)));
WARP_SKINS.forEach((s, i) => i && ok(`skin ${s} has an arm`, new RegExp(`\\bs == ${i}\\b`).test(WARP_FS)));
const used = { shapes: new Set(), skins: new Set(), odds: new Set() };
for (const [name, m] of Object.entries(MOODS)) {
  for (const c in m.on) ok(`${name} reads a channel there is`, CHANNELS.includes(c), c);
  for (const s of m.shapes) { used.shapes.add(s); ok(`${name}'s shape ${s} is one`, WARP_SHAPES.includes(s)); }
  for (const s of m.skins) { used.skins.add(s); ok(`${name}'s skin ${s} is one`, WARP_SKINS.includes(s)); }
  for (const s of m.odds) { used.odds.add(s); ok(`${name}'s stand-in ${s} is one`, s === 'like' || ODD_NAMES.includes(s)); }
}
// (sink and fold are how a piece goes and comes, not something it's left as)
for (const s of WARP_SHAPES) if (!['none', 'sink', 'fold'].includes(s)) ok(`shape ${s} is ever used`, used.shapes.has(s));
for (const s of WARP_SKINS) if (s !== 'none') ok(`skin ${s} is ever used`, used.skins.has(s));
for (const s of ODD_NAMES) ok(`stand-in ${s} is ever used`, used.odds.has(s) || s === 'armchair' || s === 'trophy' || s === 'fountain' || s === 'bonsai' || s === 'lantern' || s === 'easel' || s === 'tattoochair');

// ── a room to do it in ──
const spec = { w: 8, d: 7, h: 2.8, finish: 'plain' };
const rows = [['sofa', 'sofa', 'sofa', -2.4, 5.6, 0], ['table', 'table', 'coffee', -2.4, 4.4, 0], ['chair_a', 'seat', 'armchair', -3.4, 3, 90], ['chair_b', 'seat', 'chair', 0.5, 5.8, 0], ['shelf', 'prop', 'bookcase', 3.6, 3, -90], ['bed', 'bed', 'bed', 2.6, 5.6, 0], ['jukebox', 'prop', 'jukebox', 1.6, 2.2, 180]]
  .map(([id, arche, form, u, v, turn]) => ({ id: 'furn_' + id, zone_id: 'z', name: id, object_type: 'furniture', flags: { look: { arche, form }, spot: { at: [u, v], turn } } }));
let L = null;
try { const sp = roomSpecOf({ room: { ...spec } }, true, {}) || spec; L = roomLayout(sp, layRows(rows, sp, { finish: sp.finish }).pieces); } catch (e) { ok('the test room lays out', false, e.message); }
const inRoom = L.placed.filter(warpable);
ok('the test room has furniture that can change', inRoom.length >= 5, L.placed.map((p) => p.form + (warpable(p) ? '' : ' no')).join(', '));

// ── 2. the stand-ins ──
const at = inRoom.find((p) => !hung(p)), o0 = L.world(at.u, at.v, 0), slow = [];
for (const name of ODD_NAMES) {
  const t0 = performance.now();
  let a = null; try { a = oddment(L, at, name, 7); } catch (e) { ok(`${name} builds`, false, e.message); continue; }
  const ms = performance.now() - t0; if (ms > 400) slow.push(name + ' ' + Math.round(ms));
  ok(`${name} builds`, !!a?.batch?.n); if (!a?.batch?.n) continue;
  let lo = 9, hi = -9, wide = 0, nan = 0;
  for (let i = 0; i < a.batch.n * STRIDE; i += STRIDE) {
    const d = a.batch.data; for (let j = 0; j < 11; j++) if (!Number.isFinite(d[i + j])) nan++;
    lo = Math.min(lo, d[i + 1]); hi = Math.max(hi, d[i + 1]); wide = Math.max(wide, Math.hypot(d[i] - o0[0], d[i + 2] - o0[2]));
  }
  ok(`${name} is all numbers`, !nan, String(nan));
  ok(`${name} is stood on the floor`, lo > -0.25 && lo < 1.0, lo.toFixed(2));
  ok(`${name} fits under the ceiling`, hi < L.h + 0.02, hi.toFixed(2));
  ok(`${name} stays about where the piece was`, wide < 2.4, wide.toFixed(2));
  ok(`${name} is a mesh a frame can take`, a.batch.n / 3 < 16000, String(a.batch.n / 3));
  if (ODDMENTS[name]) { const b = oddment(L, at, name, 7); ok(`${name} is the same twice`, b.batch.n === a.batch.n && b.batch.data.every((x, i) => x === a.batch.data[i])); }
}
ok('no stand-in takes a third of a second', !slow.length, slow.join(', '));
ok('one that isn\'t one gives nothing', oddment(L, at, 'nothing_like_this', 1) === null);
{ const q = inRoom.find((p) => p !== at && p.form !== at.form); ok('a piece can stand in for another', !!oddment(L, at, 'like:' + q.id, 1)?.batch?.n, q.form); }

// ── 3. which mood ──
const stateOf = (fam, act = 'peak', i = 1, t = 0) => { const f = FX_BY_FAMILY[fam], a = f[act]; const k = channelsOf({ field: a.field, fieldIntensity: i, screen: a.screen, intensity: i }, [{ profile: f.window, intensity: i }]); return { k, t, hue: 0, beat: 0, lid: 0, s: [0, 0, 0, 1], focus: 3 }; };
const WANT = { psychedelic: 'psychedelic', dissociative: 'dissociative', deliriant: 'deliriant', stimulant: 'stimulant', depressant: 'drunk', opioid: 'opiate' };
for (const [fam, mood] of Object.entries(WANT)) {
  const m = moodsOf(stateOf(fam).k), top = Object.entries(m).sort((a, b) => b[1] - a[1])[0];
  ok(`${fam} is mostly ${mood}`, top?.[0] === mood || (m[mood] || 0) > 0.7, JSON.stringify(m));
}
ok('sober has no mood', !Object.keys(moodsOf(new Array(CHANNELS.length).fill(0))).length);

// ── 4. two minutes of each ──
const M = [1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1], eye = L.world(L.w ? 0 : 0, 1, 1.6);
const room = () => ({ key: 'z', L, M });
{ const r = room(); ok('sober, nothing is done', warpTick(r, { a: null, now: 0, eye }) === 0 && !r.warpLive && !r.warpExtra); }
const kinds = new Set();
for (const fam of Object.keys(FX_BY_FAMILY)) {
  const r = room(); let most = 0, turns = new Set(), jump = 0, front = 0, nan = 0, onMe = 0, vers = 0, lastVer = 0, prev = new Map();
  const mine = inRoom[0], step = 50;
  for (let ms = 0; ms < 120000; ms += step) {
    const view = { yaw: (ms / 1000) * 24 % 360 }, a = stateOf(fam, 'peak', 1, ms / 1000);
    warpTick(r, { a, now: ms + 1, eye, view, taken: [[mine.u, mine.v]] });
    const W = r.warpLive; most = Math.max(most, W?.n || 0);
    for (let i = 0; i < (W?.n || 0) * 4; i++) if (![W.A[i], W.B[i], W.C[i], W.D[i]].every(Number.isFinite)) nan++;
    if (r.warpExtra && r.warpExtra.ver !== lastVer) { vers++; lastVer = r.warpExtra.ver; }
    const sees = seenFrom(r, eye, view), now = new Map(warpTurns(r).map((t) => [t[0], t]));
    for (const [id, t] of now) {
      turns.add(id + t[2] + t[3] + t[4]); if (t[2]) kinds.add(t[2]); if (t[3]) kinds.add(t[3]); if (t[4]) kinds.add(String(t[4]).split(':')[0]);
      if (id === mine.id) onMe++;
      const was = prev.get(id), d = Math.abs(t[5] - (was ? was[5] : 0)), seen = sees(L.placed.find((p) => p.id === id));
      // (a deliriant's go at once, but only behind you; `m` is what it was rolled for, so a mixed high keeps each one's rule)
      if (d > 0.12) { if (seen) front++; else if (!MOODS.deliriant.shapes.includes(t[2]) && !t[3] && !t[4] && t[2] && !Object.keys(moodsOf(a.k)).includes('deliriant')) jump++; }
    }
    // and one that's gone from the list went from where it was to nothing
    for (const [id, was] of prev) if (!now.has(id) && was[5] > 0.12 && sees(L.placed.find((p) => p.id === id))) front++;
    prev = now;
  }
  ok(`${fam}: pieces take turns`, turns.size >= 5, String(turns.size));
  ok(`${fam}: never more rows than the shader has`, most <= WARP_MAX && most > 0, String(most));
  ok(`${fam}: every number is one`, !nan, String(nan));
  ok(`${fam}: not the piece you're at`, !onMe, String(onMe));
  ok(`${fam}: nothing changes at a stroke while you look`, !front, String(front));
  ok(`${fam}: nothing jumps`, !jump, String(jump));
  ok(`${fam}: the stand-ins' mesh goes up only when one comes or goes`, vers < 40, String(vers));
  // and back
  for (let ms = 120000; ms < 160000; ms += step) warpTick(r, { a: { ...stateOf(fam), k: new Array(CHANNELS.length).fill(0) }, now: ms, eye, view: { yaw: (ms / 1000) * 24 % 360 } });
  ok(`${fam}: it all goes back as it wears off`, !warpTurns(r).length && !r.warpLive?.n && !r.warpExtra, JSON.stringify(warpTurns(r)));
  warpTick(r, { a: null, now: 160001, eye }); ok(`${fam}: and sober leaves nothing hung`, !r.warpLive && !r.warpExtra);
}
ok('and there is variety in it', kinds.size > 60, String(kinds.size));

// ── whose each vertex is ──
{
  const m = buildRoom(L, { doorsIn: true }), bs = [m.solid, m.screen, m.glass, ...m.textured.values()].filter((b) => b?.n), seen = new Map();
  let none = 0, odd = 0, moved = 0, sorted = 0;
  const count = (own, n, into) => { for (let i = 0; i < n; i++) into.set(own ? own[i] : 0, (into.get(own ? own[i] : 0) || 0) + 1); };
  for (const b of bs) {
    const own = ownOf(b), was = new Map(), now = new Map(); count(own, b.n, seen); count(own, b.n, was);
    if (!own) none += b.n;
    // through the sort (gl/room-chunk.js), each vertex keeps its own: the same position still says the same number
    const C = chunkBatch(b, 300, 4); if (!C) continue;
    sorted++; count(C.own, b.n, now); for (const [no, n] of was) if (now.get(no) !== n) moved++;
    if (own) { const at = (d, i) => d.slice(i * STRIDE, i * STRIDE + 8).join(), by = new Map(); for (let i = 0; i < b.n; i++) { const k = at(b.data, i); by.set(k, (by.get(k) || new Set()).add(own[i])); } for (let i = 0; i < b.n; i++) if (!by.get(at(C.data, i))?.has(C.own[i])) odd++; }
  }
  const nos = L.placed.map((p) => pieceNo(L, p));
  ok('every piece has its own vertices', L.placed.every((p) => seen.get(pieceNo(L, p)) > 30), L.placed.filter((p) => !(seen.get(pieceNo(L, p)) > 30)).map((p) => p.form).join(', '));
  ok('and no two pieces the same number', new Set(nos).size === nos.length);
  ok('the walls and the floor are nobody\'s', (seen.get(0) || 0) > 500, String(seen.get(0)));
  ok('nothing is marked for a piece that isn\'t there', [...seen.keys()].every((k) => k === 0 || nos.includes(k)));
  ok('sorting keeps whose is whose', sorted > 0 && !moved && !odd, `${sorted} sorted, ${moved} counts moved, ${odd} vertices changed hands`);
  const on = { ...L, placed: [...L.placed, { ...L.placed[0], id: 'a_cup', on: L.placed[0].id }] };
  ok('what\'s stood on a piece goes with it', pieceNo(on, on.placed.at(-1)) === nos[0]);
  ok('a number is one a float holds with its shape', nos.every((x) => x > 0 && Math.fround(x * 128 + 127) === x * 128 + 127));
}

// ── 5. reduced motion ──
{
  let x = 7; const roll = () => (x = (x * 16807) % 2147483647) / 2147483647, moves = ['breathe', 'jelly', 'walk', 'tremble', 'hop', 'weed', 'face'];
  let moved = 0; for (let i = 0; i < 3000; i++) { const T = rollTurn(Object.keys(MOODS)[i % 6], roll, { reduced: true, others: ['a'] }); if (moves.includes(T.shape)) moved++; }
  ok('reduced motion: no shape that is a movement', !moved, String(moved));
}
// the lab's way in, and out
{ const r = room(); forceWarp({ shape: 'twist' }); warpTick(r, { a: null, now: 1, eye }); ok('the lab can hold a shape', r.warpLive?.n > 0); forceWarp(null); warpTick(r, { a: null, now: 2, eye }); warpTick(r, { a: null, now: 3, eye }); ok('and let it go', !r.warpLive); warpClear(r); }
// the uniforms, with no more than the shader has
{ const put = {}, gl = { uniform1i: (l, v) => { put[l] = v; }, uniform4fv: (l, v) => { put[l] = v.length; }, uniform4f: () => {}, uniform1f: () => {} };
  setWarp(gl, (x) => x, { n: 99, A: new Float32Array(400), B: new Float32Array(400), C: new Float32Array(400), D: new Float32Array(400), eye: [0, 0, 0], t: 0 });
  ok('no more rows go up than there are', put.uWarpN === WARP_MAX && put.uWarpA === WARP_MAX * 4);
  ok('none says none', setWarp(gl, (x) => x, null) === 0 && put.uWarpN === 0); }

if (bad) { console.log(`✗ warp-smoke: ${bad} of ${n} failed`); process.exit(1); }
console.log(`✓ warp-smoke: ${n} checks, ${WARP_SHAPES.length - 3} shapes, ${WARP_SKINS.length - 1} skins, ${ODD_NAMES.length} stand-ins`);
