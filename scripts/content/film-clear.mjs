// Checks the first way out's flight (client/game/js/panels/first-out.js) against the Lite bake: samples the camera
// every 0.05 s from take-off to the last key and reports any moment it's inside a building's baked box, or within
// MARGIN of one. Reads only; writes nothing. `node scripts/content/film-clear.mjs`
import fs from 'node:fs';
import { decodeChunk } from '../../client/game/js/panels/gl/lite-format.js';
import { filmPose, FILM_FLY_AT, FILM_LOGO } from '../../client/game/js/panels/first-out.js';
import { TILE_M } from '../../client/shared/world-scale.js';

const DIR = new URL('../../client/game/assets/lite/', import.meta.url);
// 8 m, in tiles: below the roofs the route keeps to the middle of the street, and Coldwater's are 16 to 18 m between the
// fronts, so 8 m is half a street; nearer than that the lens is in the facade's detail, and it reads as a clip
const MARGIN = 8 / TILE_M;
const boxes = [];
for (const f of fs.readdirSync(DIR).filter((n) => n.endsWith('.bin'))) {
  for (const t of decodeChunk(fs.readFileSync(new URL(f, DIR))).tiles) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const fc of t.faces) for (const p of fc.p) for (let j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], p[j]); hi[j] = Math.max(hi[j], p[j]); }
    if (hi[2] > 0.3) boxes.push({ x: t.x, y: t.y, name: t.bn || t.bt, lo, hi });
  }
}
// the door the film is played from (the clone facility's way out) only shapes the first keys; the route is fixed
const A = { dx: 919.6, dy: 903, fx: 1, fy: 0, sx: 0, sy: 1, cx: 908, cy: 909, eye: 0.09, name: 'first_out' };
let bad = 0, close = Infinity;
// from the take-off, straight up out of the street, to the last key (the title's end); after it the camera drops back
// to your eyes at the door
for (let t = FILM_FLY_AT; t < FILM_LOGO.gone; t += 0.05) {
  const P = filmPose(A, t);
  if (P.done) break;
  const [x, y, z] = P.p;
  for (const b of boxes) {
    const dx = Math.max(b.lo[0] - (x - b.x), 0, (x - b.x) - b.hi[0]);
    const dy = Math.max(b.lo[1] - (y - b.y), 0, (y - b.y) - b.hi[1]);
    const dz = Math.max(0, z - b.hi[2]);
    const d = Math.hypot(dx, dy, dz);
    close = Math.min(close, d);
    if (d < MARGIN) { bad++; console.log(`t ${t.toFixed(2)}  ${(d * TILE_M).toFixed(1)} m from ${b.name} (${b.x},${b.y})  cam ${x.toFixed(2)},${y.toFixed(2)} at ${(z * TILE_M).toFixed(0)} m`); }
  }
}
console.log(bad ? `${bad} samples too close` : `clear: nearest ${(close * TILE_M).toFixed(1)} m`);
process.exit(bad ? 1 : 0);
