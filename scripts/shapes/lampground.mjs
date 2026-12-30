// lampground: one night for the grass, the road and the walkways, and the street lamps in it (gl/lamp-ground.js,
// RENDER_TUNE.lampGround).
//
//   node scripts/shapes/lampground.mjs
//
// The GPU lays the light, so no headless harness sees it. This holds what can go wrong in silence:
//
//   1. The map holds the light its lamps throw: nothing cut short, nothing brighter than day, a pool you can see.
//   2. The shader's lamp and the one the map is built from are the same lamp.
//   3. The dark in the city is the walls' own, and out of it nearly black. By day, and switched off, there's no map.
//   4. It comes from the lamps, never the camera: turning round changes nothing, and a lamp that's out lights nothing.
//   5. Every shader that draws ground asks the one map, and none of them adds the old pool on top.
//
// No browser, no database, and it writes nothing.
import { readFileSync } from 'node:fs';
import { loadWindshield, stubCanvas } from './dom-stub.mjs';
import { LAMP_GROUND, LAMP_E_MAX, LAMP_GLSL, lampE, lampGroundMap, lampGroundOn, lampShare } from '../../client/game/js/panels/gl/lamp-ground.js';

const ws = await loadWindshield();
const read = (f) => readFileSync(new URL('../../client/game/js/panels/' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const problems = [], ok = (cond, msg) => { if (!cond) problems.push(msg); };
let s = 7; const rnd = () => { s = Math.imul(s ^ (s >>> 15), 0x2C1B3C6D); s = Math.imul(s ^ (s >>> 12), 0x297A2D39); return ((s ^= s >>> 15) >>> 0) / 4294967296; };

// ── 1. THE MAP ───────────────────────────────────────────────────────────────
{
  const n = 21, half = n / 2, lamps = [], built = new Uint8Array(n * n).fill(1);
  for (let i = 0; i < 14; i++) lamps.push(rnd() * 18 - 9, rnd() * 18 - 9, i % 4 ? 0.33 : 0.31);
  const M = lampGroundMap(n, lamps, built);
  ok(M.side === n * M.per && M.data.length === M.side * M.side * 2 && M.side <= LAMP_GROUND.side, `the map is ${M.side} texels across for ${n} tiles.`);
  ok(M.id !== lampGroundMap(n, lamps, built).id, 'two maps share an id, so the second never reaches the GPU.');
  let worst = 0;
  for (let y = 0; y < M.side; y += 3) for (let x = 0; x < M.side; x += 3) {
    const wx = (x + 0.5) / M.per - half, wy = (y + 0.5) / M.per - half;
    let e = 0;
    for (let i = 0; i < lamps.length; i += 3) e += lampE((lamps[i] - wx) ** 2 + (lamps[i + 1] - wy) ** 2, lamps[i + 2]);
    if (e >= LAMP_E_MAX) continue;   // held at the most a byte can say
    const got = (M.data[(y * M.side + x) * 2] / 255) ** 2 * LAMP_E_MAX;
    worst = Math.max(worst, Math.abs(got - e));
  }
  // what's cut at a lamp's reach is under 0.05 of one, and there are fourteen of them
  ok(worst < 0.2, `the map is ${worst.toFixed(3)} of a lamp out from the light its lamps throw.`);
  // no lamp, no light; and past the reach of one, none
  ok(lampGroundMap(n, [], built).data.every((v, i) => i % 2 || v === 0), 'a map with no lamps has light in it.');
  const one = lampGroundMap(n, [0, 0, 0.33], built), at = (d) => (one.data[(Math.floor(one.side / 2) * one.side + Math.min(one.side - 1, Math.floor((half + d) * one.per))) * 2] / 255) ** 2 * LAMP_E_MAX;
  ok(at(0) > 0.9 && at(LAMP_GROUND.reach + 0.3) === 0, `one lamp gives ${at(0).toFixed(2)} at its foot and ${at(LAMP_GROUND.reach + 0.3).toFixed(3)} past its reach.`);
  for (let i = 1; i < 20; i++) ok(at(i * 0.1) <= at(i * 0.1 - 0.1) + 1e-6, 'a lamp is brighter further off than nearer.');
  // the look: a pool you can see, never a lawn brighter than noon
  const L = lampGroundOn(one, LAMP_GROUND.gain, 1 - ws.RENDER_TUNE.nightDark, 0.15), foot = lampShare(L, 1, 1), off = lampShare(L, 0, 1), mid = lampShare(L, 2 * lampE(0.75 * 0.75), 1);
  ok(foot > off * 2 && foot < 0.95, `the ground under a lamp keeps ${foot.toFixed(2)} of its day colour against ${off.toFixed(2)} away from one.`);
  ok(mid < foot * 0.8, `between two lamps a tile and a half apart it's ${mid.toFixed(2)} against ${foot.toFixed(2)} under one: a street with no pools in it.`);
  for (let e = 0; e < 20; e += 0.5) ok(lampShare(L, e, 1) <= 1 && lampShare(L, e, 0) <= 1, 'lamps have lit the ground past its day colour.');
}

// ── 2. ONE LAMP ──────────────────────────────────────────────────────────────
{
  const body = /float lampE\(vec3 P, vec2 at\) \{([\s\S]*?)\n\}/.exec(LAMP_GLSL.e);
  ok(!!body, 'lampE is no longer in the shared shader text.');
  if (body) {
    const js = body[1].replace(/vec2 rel = at - P\.xy;/, '').replace(/dot\(rel, rel\)/g, 'd2').replace(/P\.z/g, 'z').replace(/\bfloat\b/g, 'let').replace(/\b(max|min|sqrt)\(/g, 'Math.$1(');
    const gpu = new Function('d2', 'z', js);
    for (let i = 0; i < 400; i++) { const d2 = rnd() * 6, z = 0.05 + rnd() * 0.6; if (Math.abs(gpu(d2, z) - lampE(d2, z)) > 1e-3) { ok(false, `a lamp ${z.toFixed(2)} up, ${Math.sqrt(d2).toFixed(2)} off, is ${gpu(d2, z).toFixed(3)} in the shader and ${lampE(d2, z).toFixed(3)} in the map: what stands under it takes out more or less light than it was given.`); break; } }
  }
}

// ── 3 AND 4. A STREET ────────────────────────────────────────────────────────
// A road up the middle with a lamp every third tile, shops either side for the near half and open grass beyond.
{
  const N = 31, R = 15, cv = stubCanvas('__lampground', 480, 270);
  const street = (lit = 1) => Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => {
    if (x === R) return { kind: 'land', biome: 'citycore', road: 1, rd: 'ns', flr: 0, pw: 1, sl: y > 12 && y % 3 === 0 ? lit : undefined };
    return y > 14 && Math.abs(x - R) < 4 ? { kind: 'land', biome: 'citycore', bt: 'shop', flr: 1, pw: 1, ent: x < R ? 'e' : 'w' } : { kind: 'land', biome: 'grassland', flr: 0 };
  }));
  const paint = (map, over = {}) => {
    ws.paintWindshield('__lampground', { heading: 0, bank: 0, altitude: 0, height: 0, eyeH: 0.1, map, mapCenter: { x: 900, y: 900 }, mapOffset: { x: 0, y: 0 }, zoneKind: 'city', worldBlend: 1, freeCam: true, hour: 0, moon: 0, weather: 'clear', ...over });
    const f = ws.lastFloorState();
    return f && f.lampGround;
  };
  const map = street(), A = paint(map);
  ok(!!cv && !!A, 'a street at midnight has no lamp map: the floor no longer hands one over.');
  if (A) {
    ok(Math.abs(A.city - (1 - ws.RENDER_TUNE.nightDark)) < 0.02, `the ground in the city keeps ${A.city.toFixed(2)} at midnight with no moon and the walls ${(1 - ws.RENDER_TUNE.nightDark).toFixed(2)}.`);
    ok(A.wild < A.city && A.wild > 0.05, `open country keeps ${A.wild.toFixed(2)} against the city's ${A.city.toFixed(2)}.`);
    const c = (x, y) => A.map.city[(y + R) * N + x + R];
    ok(c(0, 6) > 0.95 && c(3, 3) > 0.9 && c(0, -15) < 0.2, `the street counts as ${c(0, 6).toFixed(2)} of a city, a lawn beside it ${c(3, 3).toFixed(2)}, and the open end ${c(0, -15).toFixed(2)}.`);
    const lights = A.map.data.reduce((k, v, i) => k + (i % 2 === 0 && v > 150 ? 1 : 0), 0);
    ok(lights > 20, 'none of the street\'s lamps are in the map.');
    ok(paint(map, { heading: 180 }).map === A.map && paint(map, { heading: 77, mapOffset: { x: 0.2, y: 0.3 } }).map === A.map, 'turning round makes another map: a lamp behind you has stopped lighting the ground in front.');
    // a power cut sets the lamps out on the cells themselves
    for (const row of map) for (const cell of row) if (cell.sl === 1) cell.sl = 0;
    const dead = paint(map);
    ok(dead && dead.map !== A.map && dead.map.data.every((v, i) => i % 2 || v === 0), 'the lamps are out and still light the ground.');
    ok(!paint(street(), { hour: 13 }), 'there is a lamp map at one in the afternoon.');
    const was = ws.RENDER_TUNE.lampGround; ws.RENDER_TUNE.lampGround = 0;
    ok(!paint(street()), 'RENDER_TUNE.lampGround 0 still hands a map over.');
    ws.RENDER_TUNE.lampGround = was;
  }
}

// ── 5. ONE QUESTION ──────────────────────────────────────────────────────────
{
  const users = { 'gl/floor.js': /lampGround\(vec2\(wx, wy\), 0\.0, 1\.0\)/, 'gl/ground-kit.js': /vNight = lampGround\(w, 0\.0, 1\.0\)/, 'gl/ground.js': /gk = lampGround\(vWorld\.xy, less, 1\.0\)/, 'gl/solids.js': /gk = lampGround\(vPos\.xy, 0\.0,/, 'gl/ground-sun.js': /a \*= lampMoon\(vP\.xy, lampGround\(vP\.xy, 0\.0, 1\.0\)\)/ };
  for (const [f, re] of Object.entries(users)) {
    const src = read(f);
    ok(re.test(src), `${f} no longer asks the map how dark it is: that ground has a night of its own again.`);
    ok(/bindLampGround\(gl, \w+, [\w.]+,/.test(src), `${f} never binds the map.`);
  }
  ok(/if \(uPool > 0\.001 && uLampK\.w < 0\.5/.test(read('gl/ground.js')), 'the road adds the old lamp pool on top of the map.');
  ok(/loc\.markN, M\.n\[0\], opts\.lampGround && loc\.uLampK \? 0 : M\.n\[1\]/.test(read('gl/solids.js')) && /vTex >= -4 && \(uMarkN\.y > 0\.0 \|\|/.test(read('gl/solids.js')) && /if \(uMarkN\.y > 0\.0\) pool \+= markPool/.test(read('gl/solids.js')) && /float lit = 1\.0 - exp\(-pool \* uMarkN\.y/.test(read('gl/solids.js')), 'the street kit adds the old lamp pool on top of the map.');
  ok(/float nb = uLampK\.w > 0\.5 \? 0\.0 :/.test(read('gl/solids.js')), "the street kit lays its blue veil over a night that's the ground's own.");
  ok(/uLampD\.w \* \(1\.0 - seen\) \* lampMoon\(vPos\.xy, gk\)/.test(read('gl/solids.js')) && /lampGround\.moon = FLOOR_STATE\.sunGround/.test(read('windshield.js')), "the moon's shadow is on the grass and not on the walkway beside it.");
  ok(/if \(opts\.lampGround === undefined\) opts\.lampGround = lampGround;/.test(read('gl/context.js')) && /g\.view\.setLampGround\(opts\.floor \? opts\.floor\.lampGround : null\)/.test(read('gl/world.js')), 'the street kit is no longer handed the map the floor has.');
}

if (problems.length) { console.error('✗ lampground:\n  - ' + [...new Set(problems)].slice(0, 12).join('\n  - ')); process.exit(1); }
console.log('✓ lampground: the map holds the light its lamps throw, the shader has the same lamp, the city\'s dark is the walls\', a lamp behind you still lights the ground, one that\'s out doesn\'t, and every ground asks the one map.');
process.exit(0);
