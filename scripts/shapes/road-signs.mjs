// THE HIGHWAY'S BOARDS AND KILOMETRE POSTS STAND IN THE SCENE, NOT IN FRONT OF IT.
//
//   node scripts/shapes/road-signs.mjs
//
// They were painted on the 2-D canvas, which goes on after the whole 3-D picture, so a sign stood in front of
// people, trucks and clouds. glass/road-signs.js makes them solid pieces and drawSignGL lays their lettering on
// the front. This checks the pieces, and that a frame with both signs in it queues nothing for the canvas.
import { loadWindshield, stubCanvas } from './dom-stub.mjs';
import { roadBoard, kmPost, SIGN_Z0, SIGN_Z1, KM_Z0, KM_Z1, KM_TAB, SIGN_HALF } from '../../client/game/js/panels/glass/road-signs.js';

let bad = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.error('✗ ' + m); } };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mid = (p) => [0, 1, 2].map((i) => p.reduce((s, q) => s + q[i], 0) / p.length);

const FOOT = 0.5, ROWS = [{ n: 'THE REACH', m: 98, a: 1 }, { n: 'COLDWATER', m: 6, a: 4 }];
for (const face of [0, 37, 90, 143, 270]) {
  const th = face * Math.PI / 180, V = [-Math.sin(th), Math.cos(th), 0];
  for (const [name, b] of [['board', roadBoard({ face, rows: ROWS, ex: 24 }, FOOT)], ['post', kmPost({ face, km: 25, num: 7 }, FOOT)]]) {
    const at = `${name} at ${face}`;
    ok(b.faces.every((f) => f.p.length === 4 && f.p.flat().every(Number.isFinite) && Math.abs(Math.hypot(...f.n) - 1) < 1e-6), `${at}: a face isn't four real corners with a unit normal`);
    ok(b.faces.every((f) => { const c = cross(sub(f.p[1], f.p[0]), sub(f.p[3], f.p[0])), l = Math.hypot(...c); return l < 1e-12 || Math.abs(dot(c, f.n)) / l > 0.9; }), `${at}: a face's normal isn't square to it`);
    ok(b.faces.every((f) => f.p.every((q) => q[2] >= -1e-9)) && b.faces.some((f) => f.p.some((q) => Math.abs(q[2]) < 1e-9)), `${at}: it doesn't stand on the ground`);
    ok(Math.abs(dot(b.V, V) - 1) < 1e-9, `${at}: the front isn't turned to meet the traffic`);
    for (const [side, s] of [['front', 1], ['back', -1]]) {
      const q = b.art[side], out = dot(mid(q), V) * s;
      // TL, TR, BR, BL as its own reader sees it. ⚠ The map's y grows south, so its axes are left-handed and across then
      // down comes out toward the reader.
      const outward = cross(sub(q[1], q[0]), sub(q[3], q[0]));
      ok(dot(outward, V) * s > 0, `${at}: the ${side}'s lettering is mirrored`);
      // nothing solid between the reader and the picture: no face over its area stands further out than it does
      const U = [V[1], -V[0], 0], u = q.map((c) => dot(c, U)), z = q.map((c) => c[2]);
      const inside = (c) => dot(c, U) > Math.min(...u) + 0.015 && dot(c, U) < Math.max(...u) - 0.015 && c[2] > Math.min(...z) + 0.015 && c[2] < Math.max(...z) - 0.015;
      ok(b.faces.every((f) => !inside(mid(f.p)) || Math.abs(f.n[2]) > 0.5 || dot(mid(f.p), V) * s < out || (name === 'board' && s < 0)), `${at}: something stands in front of the ${side}'s lettering`);
      ok(out > 0 && out < 0.02, `${at}: the ${side}'s lettering is ${out.toFixed(3)} tiles off the middle of the board`);
    }
  }
}
// The solar panel leans back over the top edge: seen from in front it used to cover the first row.
{
  const b = roadBoard({ face: 0, rows: ROWS }, FOOT), over = b.faces.filter((f) => f.p.some((q) => q[2] > SIGN_Z1 + 0.05));
  ok(over.length > 6 && over.every((f) => f.p.every((q) => q[1] <= 0)), 'the solar panel comes forward of the board');
  ok(!b.art.tab && roadBoard({ face: 0, rows: ROWS, ex: 3 }, FOOT).art.tab, 'the exit tab is on a board with no exit, or missing from one with one');
  ok(SIGN_Z0 > 0.12 && KM_Z0 > 0.12, 'somebody walking under a sign would hit it');
  ok(Math.abs(kmPost({ face: 0, km: 5 }, FOOT).art.top - KM_Z1) < 1e-9 && Math.abs(kmPost({ face: 0, km: 5, num: 2 }, FOOT).art.top - KM_Z1 - KM_TAB) < 1e-9, "a post's picture isn't the height of its plates");
  ok(FOOT * SIGN_HALF < 0.62, 'a board is wider than the reach the off-screen test allows for');
}

// ── A FRAME WITH BOTH IN IT ──────────────────────────────────────────────────
// Near enough that the old way took the canvas (a board inside a tile and a half, a post at any range).
const ws = await loadWindshield(), T = ws.RENDER_TUNE, R = 8, N = R * 2 + 1;
const paint = (gpu) => {
  const id = '__rs' + gpu; stubCanvas(id, 640, 360);
  const map = Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => {
    if (x === R && y === R - 1) return { kind: 'land', biome: 'scrub', mark: 'sign', flr: 0, sgn: { face: 0, rows: ROWS, back: ROWS, ex: 24 } };
    if (x === R + 1 && y === R - 2) return { kind: 'land', biome: 'scrub', mark: 'sign', flr: 0, sgn: { kind: 'post', face: 0, km: 25, num: 7 } };
    return { kind: 'land', biome: 'scrub', flr: 0 };
  }));
  const view = { cls: 'truck', phase: 'ground', height: 0, worldBlend: 1, variant: 'rigid', map, heading: 0, hour: 12, weather: 'clear', speed: 0, resFloor: 1, eyeH: 0.12, mapCenter: { x: 100, y: 100 } };
  const was = T.marksGPU, px = T.pixel; T.marksGPU = gpu; T.pixel = 16;
  try {
    ws.paintWindshield(id, view);
    globalThis.window.__emitWhoStart();
    ws.paintWindshield(id, view);
    return globalThis.window.__emitWho().filter((r) => /Marked|RoadSign|KmPost/.test(r)).length;
  } finally { T.marksGPU = was; T.pixel = px; }
};
const old = paint(0), now = paint(1);
ok(old > 0, 'the old way queued no sign for the canvas, so the check below proves nothing (fix the scene)');
ok(now === 0, 'a sign is still painted over the finished picture');

if (bad) { console.error(`\nroad-signs: ${bad} of ${n} checks failed`); process.exit(1); }
console.log(`road-signs: ${n} checks passed`);
