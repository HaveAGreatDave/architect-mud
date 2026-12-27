// groundsun: a building's shadow on the ground (gl/ground-sun.js, RENDER_TUNE.glGroundSun), and a lawn beside a street
// without the hard squares on it (gl/coast-glsl.js landPoint).
//
//   node scripts/shapes/groundsun.mjs
//
// The GPU lays the shadow, so no headless harness sees it. This holds what can go wrong in silence:
//
//   1. The sheet it's drawn on reaches wherever a shadow can fall, and there's none where there's nothing to cast one.
//   2. An edge spreads as far as the sun's own width makes it, in either map, whatever the map's scale.
//   3. It's the hulls or this. Both is a shadow twice as dark, and neither is a tower standing on sunny grass.
//   4. The switch, a phone, a sun that's down, and how much a cloud leaves.
//   5. On a lawn the floor's tiles don't jump: the bend that a coast has eases out beside paving.
//
// No browser, no database, and it writes nothing.
import { readFileSync } from 'node:fs';
import { loadWindshield } from './dom-stub.mjs';
import { GROUND_SUN, groundSunSheet, sunMapK } from '../../client/game/js/panels/gl/ground-sun.js';
import { lightMatrix } from '../../client/game/js/panels/gl/camera.js';

const ws = await loadWindshield();
const read = (f) => readFileSync(new URL('../../client/game/js/panels/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const problems = [], ok = (cond, msg) => { if (!cond) problems.push(msg); };
let s = 5; const rnd = () => { s = Math.imul(s ^ (s >>> 15), 0x2C1B3C6D); s = Math.imul(s ^ (s >>> 12), 0x297A2D39); return ((s ^= s >>> 15) >>> 0) / 4294967296; };

// ── 1. THE SHEET ─────────────────────────────────────────────────────────────
{
  let missed = 0, seen = 0;
  for (let i = 0; i < 4000; i++) {
    const a = rnd() * 6.2832, sun = { castDir: [Math.cos(a), Math.sin(a)], len: 0.5 + rnd() * 2.9 }, eye = [rnd() * 40 - 20, rnd() * 40 - 20, 0.1], reach = 6 + rnd() * 40;
    const b = { x0: -30 * rnd(), x1: 30 * rnd(), y0: -30 * rnd(), y1: 30 * rnd(), z0: 0, z1: 0.2 + 5 * rnd() }, slopes = i % 2 === 1;
    const S = groundSunSheet(b, sun, eye, reach, slopes), far = slopes ? Math.min(reach, GROUND_SUN.hills) : reach;
    for (let j = 0; j < 8; j++) {
      const z = b.z1 * rnd(), x = b.x0 + (b.x1 - b.x0) * rnd() - sun.castDir[0] * z * sun.len, y = b.y0 + (b.y1 - b.y0) * rnd() - sun.castDir[1] * z * sun.len;
      if (Math.abs(x - eye[0]) > far || Math.abs(y - eye[1]) > far) continue;
      seen++; if (!S || x < S.box[0] || x > S.box[2] || y < S.box[1] || y > S.box[3]) missed++;
    }
    if (S && slopes) ok((S.box[2] - S.box[0]) / S.cells[0] <= GROUND_SUN.cell + 1e-9 && (S.box[3] - S.box[1]) / S.cells[1] <= GROUND_SUN.cell + 1e-9, 'the sheet over hills has a cell wider than it says: it would cut through a rise.');
    if (S && !slopes) ok(S.cells[0] === 1 && S.cells[1] === 1, 'the sheet over flat ground is more than one quad.');
  }
  ok(seen > 5000 && !missed, `${missed} of ${seen} points where a shadow falls are off the sheet.`);
  const b = { x0: -3, x1: 3, y0: -3, y1: 3, z0: 0, z1: 2 }, up = { castDir: [1, 0], len: 1 };
  ok(!groundSunSheet(null, up, [0, 0, 0], 30, false) && !groundSunSheet(b, { castDir: [1, 0], len: 0 }, [0, 0, 0], 30, false) && !groundSunSheet(b, up, [200, 0, 0], 30, false), 'a sheet is laid with no city, no sun, or the city out of reach.');
}

// ── 2. HOW SOFT ──────────────────────────────────────────────────────────────
// What stands `up` over the ground is up * hypot(1, len) off along the light, and the sun is 0.00465 of that either side.
for (const [half, texels] of [[24, 2048], [5, 1024]]) for (const len of [0.6, 1.4, 3.2]) {
  const box = { x0: -half, x1: half, y0: -half, y1: half, z0: 0, z1: 4 }, sun = { dir: [0.6, 0.8], castDir: [0.6, 0.8], len };
  const L = lightMatrix(sun, box, texels), vp = L.vp || L.m || L, k = sunMapK({ tex: 1, vp, texel: 1 / texels, bias: 0.001 });
  const at = (p) => [0, 1, 2].map((r) => (vp[r] * p[0] + vp[4 + r] * p[1] + vp[8 + r] * p[2] + vp[12 + r]) * 0.5 + 0.5);
  const up = 2, hit = at([0.6 * up * len, 0.8 * up * len, up]), ground = at([0, 0, 0]);
  ok(Math.hypot(hit[0] - ground[0], hit[1] - ground[1]) * texels < 0.1, `sun ${len}: the light matrix no longer throws a point where castDir and len say, so the sheet's reach is wrong.`);
  const off = at([0.01, 0, 0]), tx = Math.hypot(...[0, 1].map((i) => off[i] - ground[i])) * texels / 0.01;   // texels a tile, one way over the ground
  const got = (ground[2] - hit[2]) * k[3], want = up * Math.hypot(1, len) * 0.00465 * GROUND_SUN.soft;
  const perTile = Math.hypot(vp[0], vp[4], vp[8]) * 0.5 * texels;
  ok(tx > 0 && Math.abs(got / perTile - want) < want * 0.02, `sun ${len}, a map ${half} tiles across: an edge spreads ${(got / perTile).toFixed(4)} tiles and should ${want.toFixed(4)}.`);
}
ok(sunMapK(null)[0] === 0 && sunMapK({ tex: null })[0] === 0, 'a map that isn\'t there reads as one that is.');

// ── 3. THE HULLS OR THIS ─────────────────────────────────────────────────────
{
  const cx = read('gl/context.js'), gr = read('gl/ground.js'), wo = read('gl/world.js'), gs = read('gl/ground-sun.js'), kit = read('gl/ground-kit.js');
  ok(/opts\.noHulls = sunOnGround\(opts\.sunGround\)/.test(cx) && /return s && sunOnGround\(s\.sunGround\) \?/.test(cx), 'context.js decides whether the hulls are left out by one test and whether their shadows are drawn by another.');
  ok(/if \(!opts\.noHulls\) \{\s*gl\.uniform1f\(loc\.over, 1\);\s*drawRange\(3,/.test(gr), 'ground.js draws the hulls as well as the shadows that stand in for them.');
  ok(/sunGround: opts\.floor \? opts\.floor\.sunGround : 0/.test(wo), 'world.js no longer tells the ground layer that the real shadows are coming.');
  ok(/drawGroundSun\(camAt, opts\.floor, cssH, \{[^}]*far: drawOpts\.hazeFar, near: drawOpts\.hazeNear/.test(wo), "the shadows don't fade out with the city that casts them.");
  const at = (t) => wo.indexOf(t);
  ok(at('g.view.drawGround(') < at('g.view.drawGroundSun(') && at('g.view.drawGroundSun(') < at('g.view.drawGroundKit('), 'the shadows are laid before the road, or after the grass that already has its own.');
  ok(/min\(uDark\.x, 0\.95\)/.test(gs), 'a strength over 1 is a NaN out of the pow, and the bloom spreads it in blocks across the picture.');
  ok(/s\.sunGround > 0 \? Math\.min\(s\.sunGround, 0\.95\)/.test(kit), "a blade in a tower's shade isn't as dark as the ground it stands on.");
}

// ── 4. THE SWITCH ────────────────────────────────────────────────────────────
{
  const w = read('windshield.js');
  ok(ws.RENDER_TUNE.glGroundSun > 0 && ws.PHONE_TIER.glGroundSun === 0, 'the shadows should be on, and off on a phone, which has no sun map.');
  ok(/sunGround: RENDER_TUNE\.glGroundSun > 0 && sun && sun\.len > 0 \? .*\(sun\.hard \?\? 1\)/.test(w), 'FLOOR_STATE no longer carries sunGround, or the switch, the sun being down or a cloud no longer reaches it.');
  ok(0.34 * ws.RENDER_TUNE.glGroundSun < 0.55, 'a shadow at noon is over half dark: the ground in the shade is lit by the sky.');
  const h = [0, 0.6, 0.7, 0.95].map(ws.hardSun);
  ok(h[0] === 1 && h.every((v, i) => v > 0 && (!i || v < h[i - 1])) && h[2] < 0.35, `a clear, a cloudy, a wet and an overcast day leave ${h.map((v) => v.toFixed(2))} of a shadow.`);
}

// ── 5. THE LAWN ──────────────────────────────────────────────────────────────
// A street along y < 0 and turf from there on. Walk every pixel of it both ways and take the longest jump in the point the
// floor reads: coastPoint's is most of a tile, and that was a line on the grass.
{
  const src = read('gl/coast-glsl.js'), fl = read('gl/floor.js'), kit = read('gl/ground-kit.js');
  ok(/vec2 e = w \+ uCwarp \* \(1\.0 - coastPaveAt\(w\)\) \* coastShift\(w \+ uWc\)/.test(src) && /return coastDry\(c\) && coastDry\(e\) \? e : c;/.test(src), 'landPoint eases by something else, or leaves the coast where there is water: check it by hand and fix section 5.');
  ok(/vec2 wp = landPoint\(vec2\(wx, wy\)\)/.test(fl) && /uR \+ landPoint\(w\)/.test(kit), 'the floor and the grass on it read their tiles by different points.');
  const K = ws.RENDER_TUNE.coastWarp, shift = (x, y) => [0.78 * Math.sin(y * 0.55 + x * 0.15) + 0.22 * Math.sin(y * 1.9 + x * 0.5), 0.78 * Math.sin(x * 0.55 - y * 0.15 + 2.1) + 0.22 * Math.sin(x * 1.9 - y * 0.5 + 2.1)];
  const paved = (x, y) => y < 0, green = (y) => { const g = (j) => (j <= 0 ? 1 : j === 1 ? 0.502 : 0), i = Math.floor(y), f = y - i; return g(i) * (1 - f) + g(i + 1) * f; };   // windshield.js coastPaveFill
  const coast = (x, y) => { if (paved(x, Math.floor(y))) return [x, y]; const [a, b] = shift(x, y), q = [x + K * a, y + K * b], j = Math.floor(q[1]); return paved(0, j) || paved(0, j + 1) ? [x, y] : q; };
  const land = (x, y) => { const [a, b] = shift(x, y), k = K * (1 - green(y)); return [x + k * a, y + k * b]; };
  const jump = (f) => { let m = 0; const st = 0.02; for (let x = 0; x < 24; x += 0.31) for (let y = 0.01; y < 6; y += st) { const p = f(x, y), q = f(x, y + st); m = Math.max(m, Math.hypot(q[0] - p[0], q[1] - p[1] - st)); } return m; };
  const was = jump(coast), is = jump(land);
  ok(was > 0.3, `coastPoint's own jump is ${was.toFixed(3)} tiles: this test no longer walks over one.`);
  ok(is < 0.04, `the floor's tiles jump ${is.toFixed(3)} of a tile between two pixels of a lawn: a hard line on the grass.`);
}

if (problems.length) { console.error('✗ groundsun:\n  - ' + [...new Set(problems)].slice(0, 12).join('\n  - ')); process.exit(1); }
console.log('✓ groundsun: the sheet covers every shadow, an edge is as soft as the sun is wide, it\'s the hulls or this and never both, and a lawn has no line where the coast stops bending.');
