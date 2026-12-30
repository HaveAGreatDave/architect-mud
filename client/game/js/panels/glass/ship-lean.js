// SHE ROLLS AND PITCHES, AND YOU GO WITH HER (docs/systems-helm.md "The sea in her windows"): inside a ship it's the sea
// that tilts in the windows and never the room. The camera's tipped with her about her centreline, at the height of your
// eye, and her rooms by whatever keeps them still on the picture under it.
//
// ⚠ THAT ISN'T THE SAME TURN. A camera's roll is the finished picture rotated (windshield.js bankInto), and the lens is
// wider across than up, so a room given the true turn sheared by a fifth of it: 59 px at 4 degrees. The rooms' map is
// worked back through the lens instead, and comes out exact. scripts/client/helm-room.mjs holds it to that.
//
// Pure: freelook-view.js (owLean) has the rest, which is when.
import { turnTo } from '../../../../shared/ship-motion.js';

const D = Math.PI / 180, unit = (v) => Math.max(-1, Math.min(1, v));
// ⚠ NEVER QUITE LEVEL WHILE SHE'S ROLLING: a rolled picture is drawn with a border round it, which a level one hasn't, so
// passing through level twice a roll made every GL target over again (a 230 ms frame).
const LEAST = 0.0012;
/** A camera's right, up and ahead on the map (x east, y south, z up), before any roll: `yaw` degrees, `pitch` radians. */
export const eyeAxes = (yaw, pitch) => { const S = Math.sin(yaw * D), C = Math.cos(yaw * D), sp = Math.sin(pitch), cp = Math.cos(pitch); return [[C, S, 0], [-S * sp, C * sp, cp], [S * cp, -C * cp, sp]]; };

// `v` is your own camera, `at` her middle in the same tiles, `heading` degrees, `roll` and `pitch` radians (starboard
// rail up, bow up), `k` how much wider the lens is across than up. Answers { cam, turn, at, map, by }: the camera to draw
// with, the rooms' map for a direction and for a point, the same as a matrix, and how far your eye went.
export function leanWith(v, { at: [ox, oy], heading, roll, pitch, k }) {
  const h = heading * D, sh = Math.sin(h), ch = Math.cos(h), cr = Math.cos(roll), sr = Math.sin(roll), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // forward, starboard and up on her: rolled about the first, then pitched about the second
  const ship = ([x, y, z]) => { const f = x * sh - y * ch, a = x * ch + y * sh, a1 = a * cr - z * sr, u1 = a * sr + z * cr, f2 = f * cp - u1 * sp; return [f2 * sh + a1 * ch, -f2 * ch + a1 * sh, f * sp + u1 * cp]; };
  const e = ship([v.x - ox, v.y - oy, 0]), B = eyeAxes(v.yaw, v.pitch || 0), f = ship(B[2]), r = ship(B[0]);
  const yaw = v.yaw + turnTo(v.yaw, Math.atan2(f[0], -f[1]) / D), pit = Math.asin(unit(f[2]));
  // (a camera's roll is positive with its right side down)
  const by0 = -Math.asin(unit(r[2] / (Math.cos(pit) || 1))), by = Math.abs(by0) < LEAST ? (by0 < 0 ? -LEAST : LEAST) : by0;
  const cam = { ...v, x: ox + e[0], y: oy + e[1], z: v.z + e[2], yaw, pitch: pit, roll: (v.roll || 0) + by };
  // a direction in the room as your eye has it now, back through the lens, the picture's turn and the lens again
  const A = eyeAxes(yaw, pit), c = Math.cos(by), n = Math.sin(by);
  const turn = ([x, y, z]) => {
    const a = x * B[0][0] + y * B[0][1], b = x * B[1][0] + y * B[1][1] + z * B[1][2], d = x * B[2][0] + y * B[2][1] + z * B[2][2];
    const a1 = c * a + n * b / k, b1 = -n * k * a + c * b;
    return [0, 1, 2].map((i) => a1 * A[0][i] + b1 * A[1][i] + d * A[2][i]);
  };
  const at = (p) => { const q = turn([p[0] - v.x, p[1] - v.y, p[2] - v.z]); return [q[0] + cam.x, q[1] + cam.y, q[2] + cam.z]; };
  return { cam, turn, at, map: [...turn([1, 0, 0]), 0, ...turn([0, 1, 0]), 0, ...turn([0, 0, 1]), 0, ...at([0, 0, 0]), 1], by: [cam.x - v.x, cam.y - v.y, cam.z - v.z] };
}
