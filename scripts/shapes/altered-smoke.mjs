// The drug effects over the 3-D view (docs/proposals/altered-states.md, part A), held without a GPU:
//
//   1. every name in the shared vocabulary (client/shared/drug-fx.js) asks for a channel, and every channel it asks for is
//      one the shader reads, at the place the JS packs it. A name that reached nothing would draw nothing and look like
//      "nobody wanted an effect here", which is how a dream template once shipped with no picture for months.
//   2. every drug in content/ shows something in GLASS in every act the page would show it in, and a phantom shows nothing
//   3. reduced motion: nothing moves, the clock stops, and there's still something to see
//   4. no strobe: the beat and the head move on curves, and the beat stays under 1.2 a second
//   5. effects come on and go off smoothly, and sober is null, so the pass costs nothing
//   6. where the shader puts a pixel in the world is where gl/camera.js puts that point on the screen
//
//   node scripts/shapes/altered-smoke.mjs
import fs from 'node:fs';
import { FIELD_FX, SCREEN_FX, WINDOW_PROFILES, PALETTES, PHASE_SCALE, resolveDrugFx } from '../../client/shared/drug-fx.js';
import { CHANNELS, MOVING, FIELD_CH, SCREEN_CH, PROFILE_CH, channelsOf, headOf, alteredNow } from '../../client/game/js/panels/altered-state.js';
import { DRUG_LIVE } from '../../client/game/js/panels/drug-live.js';
import { ALTERED_FS, alteredRays } from '../../client/game/js/panels/gl/altered.js';
import { viewProjMatrix, zRow, projectThrough } from '../../client/game/js/panels/gl/camera.js';
import { TILE_M } from '../../client/shared/world-scale.js';

let bad = 0, n = 0;
const ok = (name, pass, detail = '') => { n++; if (!pass) { bad++; console.log(`  ✗ ${name}${detail ? '  ↳ ' + detail : ''}`); } };
const live = (k) => k.some((x) => x > 0);

// ── 1. the vocabulary and the shader ──
const body = ALTERED_FS.replace(/\/\/[^\n]*/g, ''), code = body.replace(/#define[^\n]*/g, '');
CHANNELS.forEach((c, i) => {
  const at = `uK[${i >> 2}].${'xyzw'[i & 3]}`, m = body.match(new RegExp(`#define K_${c.toUpperCase()} (\\S+)`));
  ok(`${c} sits where the shader reads it`, m && m[1] === at, `packed at ${at}, defined at ${m && m[1]}`);
  // sway, drift and jitter are the head's, and lids' closing: worked out in headOf and handed over as uS and uT
  if (!['sway', 'drift', 'jitter'].includes(c)) ok(`${c} is drawn`, new RegExp(`\\bK_${c.toUpperCase()}\\b`).test(code), 'defined and never read');
});
for (const [what, names, table, ask] of [
  ['field', FIELD_FX, FIELD_CH, (x) => channelsOf({ field: x, fieldIntensity: 1, screen: [], intensity: 1 })],
  ['screen', SCREEN_FX, SCREEN_CH, (x) => channelsOf({ field: null, fieldIntensity: 0, screen: [x], intensity: 1 })],
  ['window', WINDOW_PROFILES, PROFILE_CH, (x) => channelsOf(null, [{ profile: x, intensity: 1 }])],
]) {
  for (const x of names) {
    ok(`${what} ${x} asks for something`, live(ask(x)));
    ok(`${what} ${x} asks only for channels there are`, Object.keys(table[x] || {}).every((c) => CHANNELS.includes(c)), Object.keys(table[x] || {}).join(', '));
  }
  ok(`no ${what} row for a name that isn't one`, Object.keys(table).every((x) => names.includes(x)));
  const sigs = names.map((x) => JSON.stringify(ask(x)));
  ok(`no two ${what} names look alike`, new Set(sigs).size === sigs.length);
}
const every = new Set([FIELD_CH, SCREEN_CH, PROFILE_CH].flatMap((t) => Object.values(t).flatMap((r) => Object.keys(r))));
ok('no channel that nothing asks for', CHANNELS.every((c) => every.has(c)), CHANNELS.filter((c) => !every.has(c)).join(', '));

// ── 2. the drugs themselves ──
const dir = 'content/drugs', drugs = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8')));
ok('there are drugs to walk', drugs.length > 20, String(drugs.length));
for (const d of drugs) {
  for (const p of [d.effects?.hallucination?.palette, ...(d.effects?.hallucination?.events || []).map((e) => e.palette)].filter(Boolean)) ok(`${d.id}'s palette ${p} is one`, p in PALETTES);
  for (const phase of Object.keys(PHASE_SCALE)) {
    const fx = resolveDrugFx(d, phase);
    if (d.effects?.hallucination?.mode === 'phantom') { ok(`${d.id} ${phase}: a phantom gives nothing away`, fx === null); continue; }
    if (!fx) continue;
    const c = { field: fx.field, fieldIntensity: fx.fieldIntensity, screen: fx.screen, intensity: fx.intensity };
    const wins = fx.profile ? [{ profile: fx.profile, intensity: fx.intensity }] : [];
    ok(`${d.id} ${phase} shows in GLASS`, live(channelsOf(c, wins)));
    ok(`${d.id} ${phase} shows with motion off`, live(channelsOf(c, wins, true)) || onlyMoves(c, wins), JSON.stringify(c));
  }
}
// (a come-up that is nothing but a wavering of the air has nothing left once nothing may move; the log's own line says it)
function onlyMoves(c, wins) { const k = channelsOf(c, wins); return CHANNELS.every((x, i) => !k[i] || MOVING.includes(x)); }

// ── 3 and 4. motion ──
const all = channelsOf({ field: 'pulse', fieldIntensity: 1, screen: SCREEN_FX, intensity: 1 }, WINDOW_PROFILES.map((profile) => ({ profile, intensity: 1 })));
const calm = channelsOf({ field: 'pulse', fieldIntensity: 1, screen: SCREEN_FX, intensity: 1 }, WINDOW_PROFILES.map((profile) => ({ profile, intensity: 1 })), true);
ok('motion off zeroes everything that moves', MOVING.every((c) => calm[CHANNELS.indexOf(c)] === 0) && MOVING.every((c) => CHANNELS.includes(c)));
ok('motion off leaves the colour and the dark', live(calm));
{
  let last = headOf(all, 0), jump = 0, peaks = 0, lid = 0, zoom = 0, rose = false;
  const F = 1 / 60, SECS = 120;
  for (let i = 1; i < SECS * 60; i++) {
    const h = headOf(all, i * F);
    jump = Math.max(jump, Math.abs(h.beat - last.beat), ...h.s.map((x, j) => Math.abs(x - last.s[j]) * 20));
    if (h.beat > last.beat) rose = true; else if (rose && last.beat > 0.8) { peaks++; rose = false; } else if (h.beat < last.beat) rose = false;
    lid = Math.max(lid, h.lid); zoom = Math.max(zoom, h.s[3]);
    last = h;
  }
  ok('nothing jumps between two frames at 60', jump < 0.3, String(jump));
  ok('the beat is under 1.2 a second', peaks > 0 && peaks / SECS < 1.2, String(peaks / SECS));
  ok('your eyes never close all the way', lid < 0.9, String(lid));
  ok('the picture never shows its own edge by zooming out', zoom <= 1, String(zoom));
}

// ── 5. coming on and going off ──
{
  DRUG_LIVE.reduced = null;
  ok('sober is null', alteredNow(1000) === null);
  DRUG_LIVE.screen = { field: 'fractal', fieldIntensity: 1, screen: ['breathe'], intensity: 1, palette: 'green' };
  DRUG_LIVE.windows.set('trip', { profile: 'psychedelic', intensity: 1 });
  const at = CHANNELS.indexOf('fractal');
  let now = 1000, first = alteredNow(now += 16).k[at], a = first;
  for (let i = 0; i < 400; i++) a = alteredNow(now += 16).k[at];
  ok('it comes on over seconds', first < 0.05 && a > 0.95, `${first} then ${a}`);
  ok('the state is plain data a worker can be sent', JSON.stringify(structuredClone(alteredNow(now += 16))).length > 50);
  ok('asked twice in a frame, it answers once', alteredNow(now) === alteredNow(now));
  ok('the palette is where the hue went', Math.abs(alteredNow(now += 16).hue - 120 / 360) < 0.05, String(alteredNow(now).hue));
  DRUG_LIVE.screen = null; DRUG_LIVE.windows.clear();
  const b = alteredNow(now += 16).k[at];
  ok('it lets go over seconds', b > 0.9, String(b));
  let gone = null;
  for (let i = 0; i < 1500 && gone !== true; i++) if (alteredNow(now += 16) === null) gone = true;
  ok('and is null again', gone === true);
}

// ── 6. a pixel's place in the world ──
{
  const W = 1280, H = 720, near = 0.02;
  let worst = 0;
  for (const heading of [0, 37, 200]) for (const pitch of [0, 0.3, -0.25]) for (const back of [0, 0.4]) {
    const hr = heading * Math.PI / 180;
    const cam = { sinh: Math.sin(hr), cosh: Math.cos(hr), back, fx: 12.3, fy: -4.1, EH: 0.096, pitch, W, FL: 700, depth: 690, horizonY: 300, near };
    const m = viewProjMatrix(cam, H), r = alteredRays(cam, H, { x: 900, y: 880 }), [zA, zB] = zRow(near);
    for (const [sx, sy, f] of [[640, 360, 0.3], [100, 80, 2], [1200, 700, 0.1], [300, 500, 40]]) {
      // the shader's own sums: a point f along the view, through the pixel
      const px = sx / W, py = 1 - sy / H, x = px * r.ray[0] + r.ray[1], y = py * r.ray[2] + r.ray[3];
      const w = [0, 1, 2].map((i) => r.eye[i] + (r.F[i] + r.R[i] * x + r.U[i] * y) * f * TILE_M);
      const p = projectThrough(m, w[0] / TILE_M - 900 % 512, w[1] / TILE_M - 880 % 512, w[2] / TILE_M, W, H);
      const ndc = zA + zB / p.f;
      worst = Math.max(worst, Math.abs(p.sx - sx), Math.abs(p.sy - sy), Math.abs(zB / (ndc - zA) - f) * 10);
    }
  }
  ok('the shader puts a pixel where the camera does', worst < 0.05, `${worst} px off`);
}

console.log(bad ? `\n✗ altered-smoke: ${bad} of ${n} failed` : `✓ altered-smoke: ${n} checks, ${drugs.length} drugs, ${CHANNELS.length} channels`);
process.exit(bad ? 1 : 0);
