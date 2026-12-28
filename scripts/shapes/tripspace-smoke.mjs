// The places a dissociative puts you (docs/proposals/altered-states.md, part B), held without a GPU:
//
//   1. every template in content/ that asks for a place asks for one there is, and every ketamine room has one. A kind
//      nothing draws would send you to a black screen; an absent one is a drug whose rooms stay in words, which is fine.
//   2. the page, the shader and the numbers agree: one block of GLSL a kind, and the ground you stand on is the ground
//      that's drawn, from the same constants
//   3. `shape()` is called from three places and no more, or Direct3D inlines it until it kills the graphics process
//   4. your room never gets nearer because you walked to it, and does while your back's turned
//   5. every way out of every place can be walked to, with one, two and three of them, and it's the one you walked to
//   6. reduced motion: nothing carries you, nothing comes to meet you, and there's no way in or out that moves
//   7. no strobe: nothing in a shader goes round faster than half a turn a second
//   8. it's yours: the server only ever sends one to a player by id, never to a room
//
//   node scripts/shapes/tripspace-smoke.mjs
import fs from 'node:fs';
import { SPACE_KINDS, FUNNEL, HUM_WAVE, spaceOf, isSpaceKind, createWalk, stepWalk, windowOf, eyeOf, fillAt, goneBy, groundAt, startAt, keepIn } from '../../client/shared/trip-space.js';
import { tripSpaceFS, TRIP_VS, TRIP_KINDS, TRIP_TINT } from '../../client/game/js/panels/gl/trip-space-glsl.js';

const T0 = performance.now();
let bad = 0, n = 0;
const ok = (name, pass, detail = '') => { n++; if (!pass) { bad++; console.log(`  ✗ ${name}${detail ? '  ↳ ' + detail : ''}`); } };
const kinds = Object.keys(SPACE_KINDS);

// ── 1. the templates ──
const DIR = new URL('../../content/dream_templates/', import.meta.url), used = new Set();
let khole = 0;
for (const f of fs.readdirSync(DIR)) {
  const d = JSON.parse(fs.readFileSync(new URL(f, DIR), 'utf8'));
  if (d.drug_id === 'drug_khole') { khole++; ok(`${f}: ketamine has a place for it`, !!spaceOf(d.space), JSON.stringify(d.space)); }
  if (d.space == null) continue;
  ok(`${f}: "${d.space.kind}" is a place there is`, !!spaceOf(d.space));
  used.add(d.space.kind);
}
ok('there are ketamine rooms', khole >= 5, String(khole));
ok('no place nobody can be sent to', kinds.every((k) => used.has(k)), kinds.filter((k) => !used.has(k)).join(', '));
ok('nothing, and nonsense, stay in words', [null, undefined, '', 'x', '{', {}, { kind: 'toString' }, { kind: 'nowhere' }, 4].every((v) => spaceOf(v) === null));
ok('a place is read off the database either way', spaceOf('{"kind":"funnel"}')?.kind === 'funnel' && spaceOf({ kind: 'funnel', tint: [9, 0, 0] })?.tint === undefined);

// ── 2 and 3. the shader ──
ok('one block of GLSL a kind', TRIP_KINDS.slice().sort().join() === kinds.slice().sort().join(), `${TRIP_KINDS} / ${kinds}`);
ok('a colour a kind', kinds.every((k) => TRIP_TINT[k]?.length === 3), kinds.filter((k) => !TRIP_TINT[k]).join());
ok('no shader for a place there isn\'t', tripSpaceFS('nowhere') === null);
const code = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
for (const k of kinds) for (const lite of [false, true]) {
  const src = code(tripSpaceFS(k, lite)), tag = `${k}${lite ? ' (lite)' : ''}`;
  ok(`${tag}: starts with its version line`, tripSpaceFS(k, lite).startsWith('#version 300 es'));
  const def = (src.match(/vec2 shape\(vec3 \w+\) \{/g) || []).length, calls = (src.match(/\bshape\(/g) || []).length - (src.match(/vec2 shape\(vec3/g) || []).length;
  ok(`${tag}: shape() once, called from three places`, def === 1 && calls === 3, `${def} / ${calls}`);
  for (const d of ['FOG', 'FAR', 'SOFT', 'AMB', 'INK']) ok(`${tag}: says its ${d}`, new RegExp(`#define ${d} \\d`).test(src));
  let deep = 0; for (const c of src) { deep += c === '{' ? 1 : c === '}' ? -1 : 0; if (deep < 0) break; }
  ok(`${tag}: braces close`, deep === 0, String(deep));
  ok(`${tag}: nothing left in it that isn't GLSL`, !/undefined|NaN|\$\{|\[object/.test(src));
}
ok('the vertex shader is GLSL', TRIP_VS.startsWith('#version 300 es'));
const num = (v) => (Number.isInteger(v) ? v.toFixed(1) : String(v)), has = (k, vs) => vs.every((v) => tripSpaceFS(k).includes(num(v)));
ok('the Funnel is drawn on its own numbers', has('funnel', [FUNNEL.slope, FUNNEL.r]));
ok('the Hum is drawn on its own numbers', has('hum', [HUM_WAVE.k, HUM_WAVE.w, HUM_WAVE.amp]));

// ── 4. your room, and you ──
const run = (W, s, inp, each) => { for (let t = 0; t < s; t += 1 / 30) { const at = stepWalk(W, 1 / 30, typeof inp === 'function' ? inp(W) : inp); each?.(W, at); if (at >= 0) return at; } return -1; };
for (const k of kinds) {
  const K = SPACE_KINDS[k], fill = fillAt(k, 0.55);
  const W = createWalk(k, { fill });
  const w0 = windowOf(W);
  ok(`${k}: starts as the view you just left, filling the screen`, Math.abs(w0.h / Math.abs(w0.z - W.z) - 0.55) < 0.02 && Math.abs(w0.y - eyeOf(W)) < 0.02, `${(w0.h / Math.abs(w0.z - W.z)).toFixed(3)}`);
  let back = 0, was = goneBy(W); run(W, 6, {}, (w) => { const g = goneBy(w); if (g < was - 1e-6) back++; was = g; });
  ok(`${k}: slides away and never jumps back`, back === 0 && goneBy(W) > 0.98, `${back} / ${goneBy(W).toFixed(2)}`);
  const d0 = W.D; run(W, 20, { fwd: 1 });
  ok(`${k}: walking to it gets you no nearer`, W.D >= d0 - 0.05, `${d0.toFixed(1)} → ${W.D.toFixed(1)}`);
  if (K.turn) {
    const B = createWalk(k, { fill }); run(B, 6, {}); const d1 = B.D; B.yaw = 180; run(B, 12, {});
    ok(`${k}: it comes up behind you, and only so far`, B.D < d1 - 0.5 && B.D >= K.rest * 0.5 - 0.01, `${d1.toFixed(1)} → ${B.D.toFixed(1)}`);
  }
  const [sx, sz] = startAt(k); ok(`${k}: you arrive somewhere you can stand`, keepIn(k, sx, sz).every((v, i) => Math.abs(v - [sx, sz][i]) < 1e-9));

  // ── 5. the ways out, walked to in a straight line ──
  for (const exits of [1, 2, 3]) for (let i = 0; i < exits; i++) {
    const G = createWalk(k, { fill, exits });
    let t = 0;
    const at = run(G, 75, (w) => { t += 1 / 30; const g = w.gates[i]; if (Math.hypot(g.x - w.x, g.z - w.z) > 0.6) w.yaw = Math.atan2(g.x - w.x, -(g.z - w.z)) * 180 / Math.PI; return { fwd: 1 }; });
    ok(`${k}: way out ${i + 1} of ${exits} can be walked to`, at === i, `${at} after ${t.toFixed(0)} s, at ${G.x.toFixed(1)},${G.z.toFixed(1)}`);
    ok(`${k}: ...and it takes a while`, t > (K.wall ? 1.5 : 2.5) && t < 40, t.toFixed(1));
  }
  // (the Funnel's downhill all the way: stand there long enough and it takes you out by itself)
  const S = createWalk(k, { fill, exits: 3 });
  ok(`${k}: you don't leave by standing still`, run(S, K.slide > 0.4 ? 20 : 45, {}) === -1, `${S.x.toFixed(1)},${S.z.toFixed(1)}`);

  // ── 6. with motion turned down ──
  const C = createWalk(k, { fill, exits: 2, calm: true });
  ok(`${k}: calm is there already`, C.intro === 1 && C.D === K.rest);
  const at0 = [C.x, C.z]; C.clock = 0; const e0 = eyeOf(C); let wob = 0; run(C, 10, {}, (w) => { w.clock = w.t / 7; wob = Math.max(wob, Math.abs(eyeOf(w) - e0)); });
  ok(`${k}: ...nothing carries you`, Math.hypot(C.x - at0[0], C.z - at0[1]) < 1e-6);
  ok(`${k}: ...and your eye stays put`, wob <= HUM_WAVE.amp + 1e-9, wob.toFixed(3));
}
// the ground is the picture's ground: your eye is a man's height over it whatever clock the page is on
{ const W = createWalk('hum', {}); W.x = 3; W.t = 9; W.clock = 2; ok('the ground under you is the ground that\'s drawn', Math.abs(eyeOf(W) - 1.62 - groundAt('hum', W.x, W.z, 2)) < 1e-9); }

// ── 7. no strobe. A sum that runs on the clock: `uT * rate` inside a sine turns rate/2π times a second ──
for (const k of kinds) for (const m of code(tripSpaceFS(k)).matchAll(/uT \* ([\d.]+)/g)) ok(`${k}: nothing turns faster than half a turn a second (uT * ${m[1]})`, +m[1] / (2 * Math.PI) <= 0.5, m[1]);

// ── 8. nobody else's ──
const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const walk = (d) => fs.readdirSync(new URL('../../' + d, import.meta.url), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d + '/' + e.name) : /\.js$/.test(e.name) && e.name !== 'regress.js' ? [d + '/' + e.name] : []));
let sends = 0;
for (const f of [...walk('server'), ...walk('plugins')]) {
  const src = read(f);
  for (const m of src.matchAll(/type: ?'trip_space'/g)) {
    sends++;
    ok(`${f}: a place is sent to one player`, /sendToPlayer\([\w.]+, \{\s*$/.test(src.slice(Math.max(0, m.index - 60), m.index)), src.slice(Math.max(0, m.index - 60), m.index + 20));
  }
}
ok('and it is sent at all', sends >= 4, String(sends));

if (bad) { console.log(`${bad} of ${n} trip-space checks failed`); process.exit(1); }
console.log(`ok: ${n} trip-space checks, ${kinds.length} places, ${((performance.now() - T0) / 1000).toFixed(1)} s`);
