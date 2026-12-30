// THE SUN THROUGH A ROOM'S WINDOWS (client/game/js/panels/gl/room-sun.js, docs/proposals/room-sun.md): the half of it
// that's worked out on the CPU. No browser, no database. What it can't say is whether the patch looks right: open the
// Room Lab at 9:00 and 16:30 for that.
//
//   node scripts/shapes/room-sun.mjs
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), P = 'client/game/js/panels/';
const read = (f) => readFileSync(ROOT + f, 'utf8');
const S = await import('../../client/game/js/panels/gl/room-sun.js');
const { lightMatrix } = await import('../../client/game/js/panels/gl/camera.js');
const { roomSpecOf } = await import('../../client/shared/room-layout.js');
let bad = 0, n = 0;
const check = (what, ok, why = '') => { n++; if (!ok) { bad++; console.log(`✗ ${what}${why ? ': ' + why : ''}`); } };
const near = (a, b, e = 1e-4) => Math.abs(a - b) <= e;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const through = (m, p) => [0, 1, 2].map((k) => m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + m[12 + k]);

// ── the sun
const noon = { elev: 1, hard: 1, len: 0.6, dir: [0, 1] }, late = { elev: 0.3, hard: 1, len: 2.2, dir: [-0.9, 0.43589] };
check('there is a sun at noon', !!S.sunThrough(noon, 0));
check('none after dark', !S.sunThrough(noon, 1));
check('none under heavy cloud', !S.sunThrough({ ...noon, hard: 0.15 }, 0));
check('none once it has set', !S.sunThrough({ ...noon, elev: 0 }, 0));
check('none with the pass off', (() => { S.ROOM_SUN.on = 0; const v = S.sunThrough(noon, 0); S.ROOM_SUN.on = 1; return !v; })());
{
  const a = S.sunThrough(noon, 0).c, b = S.sunThrough({ ...late, elev: 0.1 }, 0).c;
  check('a low sun is redder than a high one', b[2] / b[0] < a[2] / a[0]);
}
// ⚠ the patch on a floor and the shadow on the street outside are one sun: gl/camera.js lightMatrix is what the city's map
// is drawn with, and moving a point along the light must leave it where it was across that map
for (const sun of [noon, late]) {
  const to = S.sunThrough(sun, 0).to, m = lightMatrix({ ...sun, castDir: sun.dir }, { x0: -5, x1: 5, y0: -5, y1: 5, z0: 0, z1: 4 });
  const a = through(m, [1, 2, 0.5]), b = through(m, [1 + to[0], 2 + to[1], 0.5 + to[2]]);
  check('the sun is where the city\'s shadows have it', near(a[0], b[0], 1e-3) && near(a[1], b[1], 1e-3), `${a.slice(0, 2)} against ${b.slice(0, 2)}`);
}

// ── the panes
const pane = (p, nn, w = 1.6, h = 1.4) => ({ p, n: nn, a: nn[0] ? [0, 0, w] : [w, 0, 0], b: [0, h, 0] });
const to = S.intoRoom([0.056, 0, 0, 0, 0, 0, 0.056, 0, 0, 0.056, 0, 0, 0, 0, 0, 1], S.sunThrough(late, 0).to);   // west and south, low: x east, z south
const west = pane([-2.5, 1.5, -3], [1, 0, 0]), south = pane([0, 1.5, 0], [0, 0, -1]), east = pane([2.5, 1.5, -3], [-1, 0, 0]);
{
  const got = S.sunPanes([east, south, west], to);
  check('the panes the sun is on, the one it is squarest to first', got.length === 2 && got[0].p === west.p && got[1].p === south.p, JSON.stringify(got.map((q) => q.p)));
  check('no more panes than the shader holds', S.sunPanes(Array.from({ length: 20 }, () => west), to).length === S.SUN_PANES);
  check('no panes, no sun', S.sunPanes(null, to).length === 0 && S.beamMatrix([], to) === null);
}
check('glass lets nothing by edge on, and all of it square on', S.glassLets(0.05) === 0 && S.glassLets(1) === 1);
{ let up = true; for (let c = 0; c < 1; c += 0.02) if (S.glassLets(c + 0.02) < S.glassLets(c)) up = false; check('and more the squarer it is', up); }

// ── the map: it holds every pane, and what's behind a pane along the light is behind it in the map
{
  const got = S.sunPanes([west, south], to), B = S.beamMatrix(got, to);
  let inside = true, same = true, deeper = true;
  for (const q of got) for (const [i, j] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5], [0, 0]]) {
    const c = [0, 1, 2].map((k) => q.p[k] + q.a[k] * i + q.b[k] * j), at = through(B.vp, c);
    if (at.some((v) => Math.abs(v) >= 1)) inside = false;
    for (const t of [1, 8, 30]) {
      const b = through(B.vp, c.map((v, k) => v - to[k] * t));
      if (!near(b[0], at[0], 1e-3) || !near(b[1], at[1], 1e-3)) same = false;
      if (!(b[2] > at[2] && b[2] < 1)) deeper = false;
    }
  }
  check('every pane is in the map', inside); check('the light runs straight down it', same); check('and further in is further down', deeper);
  check('the map is no wider than its panes need', B.w < 8 && B.h < 8, `${B.w.toFixed(1)} by ${B.h.toFixed(1)} m`);
}

// ── the city's map
{
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], box = (s) => [1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, 1];
  const small = { tex: 1, vp: box(2) }, big = { tex: 2, vp: box(50) };
  check('the near map when it holds every pane', S.cityMapFor([small, big], [{ p: [0, 1, 1] }], I) === small);
  check('the whole city\'s when it does not', S.cityMapFor([small, big], [{ p: [0, 1, 1] }, { p: [9, 1, 1] }], I) === big);
  check('and none with neither', S.cityMapFor([null, undefined], [{ p: [0, 1, 1] }], I) === null && S.cityMapFor(null, [], I) === null);
}

// ── a balcony's door is where the mesh cuts it
{
  const z = JSON.parse(read('content/zones/zone_solenne_apt_b.json')), spec = roomSpecOf(z.flags, true, { storey: null });
  const L = { spec, world: (u, v, y) => [-u, y, -v] }, q = S.balconyPane(L);
  const top = spec.windows.find((w) => w.wall === 'front' && w.kind === 'curtain').y1;
  check('a balcony\'s glass door is a pane for the sun', !!q && near(Math.abs(q.a[0]), spec.balcony.door[1] - spec.balcony.door[0]) && near(q.b[1], top) && near(q.n[2], -1), JSON.stringify(q));
  check('and a room with no balcony has none', S.balconyPane({ spec: { ...spec, balcony: null }, world: L.world }) === null);
  check('the mesh still cuts that door to the front glass', read(P + 'gl/room-mesh.js').includes("holes.front.push({ a: spec.balcony.door[0], b: spec.balcony.door[1], y0: 0, y1: glassTop || DH })"));
}

// ── the shutters: a blind's run of slats covers its share, however wide the sun smears it
{
  const src = /float slatRun\(float x, float c\) \{([^}]*)\}/.exec(S.ROOM_SUN_GLSL);
  const run = src && new Function('x', 'c', 'const floor = Math.floor, clamp = (v, a, b) => Math.max(a, Math.min(b, v));' + src[1].replace(/float /g, 'let '));
  const cover = (x, w, c) => (run(x + w / 2, c) - run(x - w / 2, c)) / w;
  check('a whole number of slats covers its share', !!run && [0.2, 0.5, 0.9].every((c) => near(cover(3.3, 4, c), c, 1e-6)));
  check('a slat is dark and a gap is lit', near(cover(2, 0.01, 0.5), 1, 1e-6) && near(cover(2.5, 0.01, 0.5), 0, 1e-6));
  check('shutters right down are dark', S.clearOf({ drop: 1 }).up === 0 && S.clearOf(null).up === 1);
}

// ── how it's wired
{
  const IN = read(P + 'gl/interiors.js'), WS = read(P + 'windshield.js'), glsl = (IN.match(/\bsunIn\(vRP/g) || []).length;
  check('sunIn has one call site (a big function inlined twice is what crashed Direct3D)', glsl === 1, `${glsl}`);
  check('off on a phone, and with the sun\'s shadows off', /roomSun: 0/.test(WS) && /t\.roomSun = 0/.test(WS) && /'roomSun'/.test(WS));
  check('the switch goes all the way down', /roomSun: RENDER_TUNE\.roomSun/.test(WS) && /roomSun: opts\.roomSun/.test(read(P + 'gl/install.js')) && /roomSun: opts\.roomSun/.test(read(P + 'gl/world.js')) && /sunThrough\(light\.sun/.test(read(P + 'gl/context.js')));
  const FIG = read(P + 'gl/figure-hd.js'), AIR = read(P + 'gl/room-air.js');
  check('a person takes it as their key light, once, with the pane worked out a vertex at a time', (FIG.match(/\bsunPast\(vPos/g) || []).length === 1 && /vSun = [^;]*\bsunPane\(p\)/.test(FIG));
  check('people and the air have units nobody else in their programs has', new Set([...S.SUN_LIVE_UNITS, S.SUN_MAP_UNIT, S.SUN_CITY_UNIT]).size >= 3 && [FIG, AIR].every((src) => !new RegExp(`TEXTURE0 \\+ (${S.SUN_LIVE_UNITS.join('|')})\\b`).test(src)));
  check('the shafts are worked out a pane at a time, never marched', /vec2 within\(/.test(AIR) && !/sunSteps/.test(AIR));
  check('and level off, so a room glazed down one side is not a white sheet', /glow = SUN_DEEP \* \(1\.0 - exp\(-glow \/ SUN_DEEP\)\)/.test(AIR));
  check('its two maps have units of their own in the rooms\' program', !new RegExp(`_UNIT = (${S.SUN_MAP_UNIT}|${S.SUN_CITY_UNIT})\\b`).test(IN) && S.SUN_MAP_UNIT !== S.SUN_CITY_UNIT);
}
console.log(bad ? `${bad} of ${n} failed` : `✓ room-sun: ${n} checks. The sun is where the city has it, comes in only by a pane, and its map holds them all.`);
process.exit(bad ? 1 : 0);
