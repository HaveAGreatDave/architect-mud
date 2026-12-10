// Gate: the occlusion answer survives a turn (docs/proposals/foot-occlusion.md, gpuOccTurn).
//
// From one eye point the same things are hidden whichever way the eye faces, so windshield.js gpuOccFrame keeps an
// answer through a turn and asks boxHidden strictly: a box reaching past the answer's screen edge is visible, since
// the answer never saw past it. This builds two answers by hand from one eye, a wall in front of it, facing straight at
// the wall and turned 25° off it, and checks:
//   - behind the wall and on both screens: hidden in both
//   - in front of the wall: visible in both
//   - straddling the turned answer's screen edge, behind the wall: hidden with the old clamp, visible strict
//   - wholly off the turned answer's screen: visible
// No GPU: each cell's depth is the wall's, ray-cast at the cell's corners and centre (the farthest, as the shader keeps).
import { boxHidden, OCC_GW, OCC_GH } from '../../client/game/js/panels/gl/occ-readback.js';
import { perspective, lookAt, multiply, invert, UP_Z } from '../../client/game/js/panels/gl/core/mat4.js';

const EYE = [0, 0, 0.1];
const WALL = { y: 4, x0: -40, x1: 40, z1: 3 };          // a long front 4 tiles ahead, 3 tiles tall
const NEAR = 0.02, FAR = 60, FOV = 0.9, ASPECT = 16 / 9;

function answerFacing(deg) {
  const r = (deg * Math.PI) / 180;
  const at = [EYE[0] + Math.sin(r), EYE[1] + Math.cos(r), EYE[2]];
  const vp = new Float32Array(multiply(perspective(FOV, ASPECT, NEAR, FAR), lookAt(EYE, at, UP_Z)));
  const inv = invert(vp);
  const un = (nx, ny, nz) => {
    const x = inv[0] * nx + inv[4] * ny + inv[8] * nz + inv[12], y = inv[1] * nx + inv[5] * ny + inv[9] * nz + inv[13];
    const z = inv[2] * nx + inv[6] * ny + inv[10] * nz + inv[14], w = inv[3] * nx + inv[7] * ny + inv[11] * nz + inv[15];
    return [x / w, y / w, z / w];
  };
  const depthAt = (nx, ny) => {
    const p = un(nx, ny, 1), d = [p[0] - EYE[0], p[1] - EYE[1], p[2] - EYE[2]];
    if (!(d[1] > 1e-9)) return 1;
    const t = (WALL.y - EYE[1]) / d[1], hx = EYE[0] + d[0] * t, hz = EYE[2] + d[2] * t;
    if (hx < WALL.x0 || hx > WALL.x1 || hz < 0 || hz > WALL.z1) return 1;
    const cw = vp[3] * hx + vp[7] * WALL.y + vp[11] * hz + vp[15];
    return ((vp[2] * hx + vp[6] * WALL.y + vp[10] * hz + vp[14]) / cw) * 0.5 + 0.5;
  };
  const d = new Float32Array(OCC_GW * OCC_GH);
  for (let cy = 0; cy < OCC_GH; cy++) for (let cx = 0; cx < OCC_GW; cx++) {
    let m = 0;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]]) {
      m = Math.max(m, depthAt(((cx + u) / OCC_GW) * 2 - 1, ((cy + v) / OCC_GH) * 2 - 1));
    }
    d[cy * OCC_GW + cx] = m;
  }
  return { vp, d };
}

const box = (x, y, half, h) => [x - half, y - half, x + half, y + half, 0, h];
const straight = answerFacing(0), turned = answerFacing(25);
let fails = 0;
const check = (name, got, want) => { if (got !== want) { fails++; console.error(`occ-turn: ${name}: got ${got}, want ${want}`); } };

const behind = box(0.6, 9, 0.3, 1);                      // on both screens, well inside the wall's shadow
check('behind the wall, facing it', boxHidden(straight, behind, 1e-5, true), true);
check('behind the wall, turned 25°', boxHidden(turned, behind, 1e-5, true), true);

const before = box(0.5, 2, 0.3, 1);                      // between the eye and the wall
check('in front of the wall, facing it', boxHidden(straight, before, 1e-5, true), false);
check('in front of the wall, turned', boxHidden(turned, before, 1e-5, true), false);

// The turned answer's left edge: its half-width bearing is atan(tan(FOV/2) * ASPECT), about 39°, so 25° to the right
// its left edge points 14° left of straight ahead. A box from 30° to 0° left at 12 tiles straddles it.
const edge = [-6.9, 11.5, 0, 12.5, 0, 1];
check('straddling the turned edge, old clamp', boxHidden(turned, edge, 1e-5, false), true);
check('straddling the turned edge, strict', boxHidden(turned, edge, 1e-5, true), false);

const off = box(-12, 10, 0.4, 1);                        // about 50° left: off the turned answer's screen
check('off the turned screen', boxHidden(turned, off, 1e-5, true), false);

if (fails) { console.error(`occ-turn: ${fails} failed`); process.exit(1); }
