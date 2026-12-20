// Frames that only redraw (RENDER_TUNE.splitFrame, glass-120.md phase 5 step 3), checked headless.
//
// A redraw hands the world pass the last build's records with a camera made again in that build's frame
// (makeCam's `shift`). This drives the real windshield on foot on Marrow through a stub GL hook and checks:
//   1. the frame after a build redraws, and hands the pass the build's own record lists, not new ones;
//   2. its camera puts every point of the build's frame on the screen where a fresh build's camera puts the
//      same world point, after the craft's offset moved (to a millionth of a pixel), and its eye is the eye;
//   3. what isn't the build's (the floor, the frame's size) is the redraw frame's own, as a fresh build has it;
//   4. it builds instead past the guard (a turn, a jump), in a new window, and with the switch at 0.
// Exit 1 on a failure.
import { openScene } from './scene.mjs';
import { stubCanvas } from '../shapes/dom-stub.mjs';
import { FPS_EYE, FOOT_NEAR, FOOT_TUNE } from '../../client/game/js/panels/foot-tune.js';

const scene = await openScene({ record: false });
const { ws } = scene;
const glCanvas = stubCanvas('__splitgl', 640, 360);
let last = null;
ws.installGLWorld((cells, cam, o) => { last = { cells, cam, o }; return { canvas: glCanvas, faces: 0 }; });
ws.RENDER_TUNE.glassLite = 0;
const S = globalThis.__split;
let fails = 0;
const check = (ok, what) => { if (!ok) { fails++; console.error('  ✗ ' + what); } };

// `yaw` in degrees, as the street view's free camera takes it
const foot = (off, yaw, at = 'marrow') => scene.view(at, 'foot', {
  external: true, hideOwnShip: true, deckOverhead: true, airport: 'default', tune: { ...FOOT_TUNE }, nearMax: FOOT_NEAR,
  mapOffset: { x: off[0], y: off[1] }, heading: yaw,
  freeCam: { x: 0.3, y: 0.1, z: FPS_EYE, yaw, pitch: 0, roll: 0, fov: 1 },
});
const paint = (v) => { last = null; scene.paint(v); return last; };
const counts = () => ({ r: S.redraws, b: S.builds });

ws.RENDER_TUNE.splitFrame = 1;
// warm the frame (bakes, captures) so the pair below is steady
for (let i = 0; i < 3; i++) paint(foot([0.2, -0.1], 20));
ws.RENDER_TUNE.splitFrame = 0; paint(foot([0.2, -0.1], 20)); ws.RENDER_TUNE.splitFrame = 1;

// 1. a build, then a redraw a little way on
const vA = foot([0.2, -0.1], 20), vB = foot([0.26, -0.06], 22);
const c0 = counts();
const A = paint(vA);
const c1 = counts();
const B = paint(vB);
const c2 = counts();
check(A && B, 'both frames reached the world pass');
check(c1.b === c0.b + 1 && c1.r === c0.r, 'the first frame built');
check(c2.r === c1.r + 1 && c2.b === c1.b, 'the next frame redrew (' + JSON.stringify(S.why) + ')');
for (const k of ['sprites', 'strokes', 'decals', 'curtain', 'scatter', 'ground', 'bay', 'ship', 'fauna'])
  check(!A.o[k] || B.o[k] === A.o[k], 'the redraw hands the build\'s own ' + k + ' list');
check(B.cells === A.cells, 'the redraw hands the build\'s cells');

// 2. the camera: a fresh build of the same view, then the build's frame against it
ws.RENDER_TUNE.splitFrame = 0;
const C = paint(vB);
ws.RENDER_TUNE.splitFrame = 1;
const camR = B.cam, camC = C.cam;
const eye = (c) => [c.ox + c.ex, c.oy + c.ey, c.EH];
const eR = eye(camR), eC = eye(camC);
check(Math.hypot(eR[0] - eC[0], eR[1] - eC[1], eR[2] - eC[2]) < 1e-9, 'the redraw\'s eye is the eye (' + eR.map((x) => x.toFixed(6)) + ' against ' + eC.map((x) => x.toFixed(6)) + ')');
check(camR.ox === A.cam.ox && camR.oy === A.cam.oy, 'the redraw\'s camera is in the build\'s frame');
check(camR.sinh === camC.sinh && camR.cosh === camC.cosh && camR.depth === camC.depth && camR.FL === camC.FL && camR.horizonY === camC.horizonY, 'the redraw looks the way the fresh camera looks');
let worst = 0, n = 0, seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
for (let i = 0; i < 2000; i++) {
  const px = (rnd() - 0.5) * 30, py = (rnd() - 0.5) * 30, pz = rnd() * 3;
  const a = camR.proj(px, py, pz), b = camC.proj(px + A.cam.ox - camC.ox, py + A.cam.oy - camC.oy, pz);
  if (!(a.f > 0.1 && b.f > 0.1)) continue;
  n++; worst = Math.max(worst, Math.hypot(a.sx - b.sx, a.sy - b.sy));
}
check(n > 500 && worst < 1e-6, `a point of the build's frame lands where the fresh camera puts it (${n} points, worst ${worst.toExponential(1)} px)`);

// 3. what the build didn't make is the frame's own
check(B.o.floor === C.o.floor || JSON.stringify(B.o.floor) === JSON.stringify(C.o.floor), 'the floor is the frame\'s own');
check(B.o.cssW === C.o.cssW && B.o.cssH === C.o.cssH, 'the frame\'s size is its own');

// 4. it builds instead
const refuse = (v, why) => { paint(vA); const r0 = S.redraws; paint(v); check(S.redraws === r0, 'it builds ' + why); };
refuse(foot([0.2, -0.1], 20 + 15), 'after a turn past the guard');
refuse(foot([0.2 + 0.5, -0.1], 20), 'after a jump past the guard');
refuse(foot([0.2, -0.1], 20, [917, 910]), 'in a new window');
paint(vA); ws.RENDER_TUNE.splitFrame = 0; const r0 = S.redraws; paint(vB); check(S.redraws === r0, 'it builds with the switch at 0');
// and two redraws in a row only with splitFrame 2
ws.RENDER_TUNE.splitFrame = 1; paint(vA); paint(vB); const r1 = S.redraws; paint(vB); check(S.redraws === r1, 'splitFrame 1 redraws one frame a build');
ws.RENDER_TUNE.splitFrame = 0; paint(vA); ws.RENDER_TUNE.splitFrame = 2; paint(vA); const r2 = S.redraws; paint(vB); paint(vB); check(S.redraws === r2 + 2, 'splitFrame 2 redraws two');
ws.RENDER_TUNE.splitFrame = 0;

scene.close();
if (fails) { console.error(`✗ split-check: ${fails} failure(s)`); process.exit(1); }
console.log(`✓ split-check: a redraw draws the build's records from the eye where it is (${n} points, worst ${worst.toExponential(1)} px), and builds past the guard`);
