// signclose: a sign stays up when you stand right beside it.
//
//   node scripts/shapes/signclose.mjs            # fail on any sign that goes out
//   node scripts/shapes/signclose.mjs --list     # and say which, by model
//
// A name on a wall used to be drawn from its four corners as projected, and `cam.proj` can't say where a corner behind
// the eye is. So every arm asked for all four in front of it, and the whole word went out as you walked up beside it:
// TICKETS on the arena first (2026-12-27), then some forty others. A sign is laid from its corners in the world now
// (windshield.js emitSurfaceTextAt) and the GPU cuts it at the eye.
//
// Each model is run from just off each of its sides, looking at the wall, then from the same spot looking along the wall
// both ways and with its back to it. Turning your head changes nothing about a building, and on the Full tier it's
// recorded once and kept, so a word left out in any of those stays out. Every word has to be there in all four.
import { loadWindshield } from './dom-stub.mjs';

const ws = await loadWindshield();
const { TYPE_MODEL, NAMED_MODELS } = await import('../../client/game/js/panels/glass/model-registry.js');
const LIST = process.argv.includes('--list');
ws.setTilePlace({ biome: 'citycore', wx: 909, wy: 910 });

// A level eye at (ex, ey) looking along (fx, fy). Its proj has the game's clamp and it can be undone, as makeCam's can.
function eye(ex, ey, fx, fy) {
  const FL = 400, H = 300, EH = 0.09;
  const raw = (x, y) => (x - ex) * fx + (y - ey) * fy;
  const proj = (x, y, z) => { const f = Math.max(0.06, raw(x, y)), l = -(x - ex) * fy + (y - ey) * fx; return { sx: 400 + l * FL / f, sy: H + FL * (EH - z) / f, f }; };
  const unproj = (p, pull) => { if (!p || !(p.f > 0.06)) return null; const f = Math.max(0.06, p.f - (pull || 0)), l = (p.sx - 400) * f / FL; return [ex + f * fx - l * fy, ey + f * fy + l * fx, EH - (p.sy - H) * f / FL]; };
  return { ex, ey, EH, FL, W: 800, back: 0, sinh: fx, cosh: -fy, ox: 0, oy: 0, horizonY: H, depth: FL, fx: ex, fy: ey, proj, unproj, rawF: raw, projTo: (o, x, y, z) => Object.assign(o, proj(x, y, z)) };
}
const SIDES = [[0, 1], [0, -1], [1, 0], [-1, 0]];
const words = (m, E, cam, seed) => {
  const r = ws.canvasResidue(m, { night: 1, seed, E, cam, dx: 0, dy: 0, who: false, collect: true, bn: 'TEST NAME' });
  if (r.threw) return null;
  const by = new Map();
  for (const d of r.sink.decals) if (d.cull && d.smooth) by.set(d.key, (by.get(d.key) || 0) + 1);
  return by;
};
const bad = new Map();
let signs = 0, runs = 0;
const models = [...Object.entries(TYPE_MODEL).map(([k, m]) => ['type:' + k, { ...m, _bt: k }]), ...Object.entries(NAMED_MODELS).map(([k, m]) => ['name:' + k, m])];
for (const [name, m] of models) {
  const E = [0, 1];
  for (const [sx, sy] of SIDES) {
    // ⚠ 1.2 OUT: a porch, a canopy or a board on legs stands past the wall, and an eye inside one has it behind for good.
    // ⚠ RUN ONCE BEFORE IT COUNTS: a building's first draw is what teaches the kit whether it letters itself.
    const at = (fx, fy) => words(m, E, eye(sx * 1.2, sy * 1.2, fx, fy), 3);
    at(-sx, -sy);
    const seen = at(-sx, -sy); runs += 2;
    if (!seen || !seen.size) continue;
    for (const n of seen.values()) signs += n;
    for (const [fx, fy] of [[-sy, sx], [sy, -sx], [sx, sy]]) {
      const near = at(fx, fy); runs++;
      if (!near) continue;
      for (const [k, n] of seen) if ((near.get(k) || 0) < n) (bad.get(name) || bad.set(name, new Set()).get(name)).add(String(k).slice(0, 70));
    }
  }
}
if (LIST) for (const [k, v] of bad) console.log(k + '  ' + [...v].join('  |  '));
if (bad.size) { console.log(`signclose: ${bad.size} building model(s) lose a sign when you turn your head beside it (of ${models.length}, ${signs} signs seen). Lay it with emitSurfaceTextAt.`); process.exit(1); }
console.log(`signclose: ${signs} signs over ${models.length} models stay up whichever way you look (${runs} runs).`);
