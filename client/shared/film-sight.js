// CAN THE CAMERA SEE THEM. A shot is worked out from marks and angles, and nothing in those says there's a pillar in the
// way. This fires a few lines from the camera to a face through the set as it's built, with whatever's standing on it
// at that moment (the cars, the doors, the other people), so coverFilm (film-reel.js) can keep to the angles that work
// and the Studio can say when a shot doesn't.
//
// Pure, and it knows nothing of the renderer: `build(set)` hands over the set's triangles and `moving(set, S)` those of
// what moves, each { data, n } of 12 floats a corner with the place first, as gl/set-mesh.js and gl/set-action.js make them.
import { bodiesOn, liveOf, carsAt, openAt, brokenAt } from './stage-action.js';
import { shotCamera, FRAMES } from './sequence.js';

const S12 = 12, BLOCK = 32;
// where on somebody the lines go, metres across and up from their eyes: the face and chest of a single, and down to
// their knees in anything wider
const FACE_AT = [[0, 0], [-0.08, -0.02], [0.08, -0.02], [0, 0.1], [0, -0.16], [0, -0.3], [0, -0.42]];
// and their mouth, which a lamp or a glass can cover while the rest of them is plain to see
const MOUTH_AT = [[0, -0.08], [-0.05, -0.08], [0.05, -0.08], [0, -0.13]];
const BODY_AT = [[0, 0], [-0.08, -0.02], [0.08, -0.02], [0, 0.1], [0, -0.3], [-0.18, -0.45], [0.18, -0.45], [0, -0.6], [-0.1, -0.85], [0.1, -0.85]];
// a soup of triangles in blocks of 32 with a box round each, so a line only looks at the blocks it goes through
function blocksOf(batches) {
  const out = [];
  for (const b of batches) for (let i = 0; i < b.n; i += BLOCK * 3) {
    const to = Math.min(b.n, i + BLOCK * 3), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let v = i; v < to; v++) for (let k = 0; k < 3; k++) { const x = b.data[v * S12 + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
    out.push({ d: b.data, i, to, lo, hi });
  }
  return out;
}
const boxHit = (B, o, d) => {
  let a = 0, z = 1;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < B.lo[k] || o[k] > B.hi[k]) return false; continue; }
    let p = (B.lo[k] - o[k]) / d[k], q = (B.hi[k] - o[k]) / d[k];
    if (p > q) [p, q] = [q, p];
    if (p > a) a = p; if (q < z) z = q;
    if (a > z) return false;
  }
  return true;
};
// is there anything between `o` and `o + d`, short of the last hand's breadth
function blocked(blocks, o, d, end) {
  for (const B of blocks) {
    if (!boxHit(B, o, d)) continue;
    if (B.leafy) return true;
    const D = B.d;
    for (let v = B.i; v + 2 < B.to; v += 3) {
      const a = v * S12, b = a + S12, c = b + S12;
      const e1x = D[b] - D[a], e1y = D[b + 1] - D[a + 1], e1z = D[b + 2] - D[a + 2], e2x = D[c] - D[a], e2y = D[c + 1] - D[a + 1], e2z = D[c + 2] - D[a + 2];
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x, det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det, tx = o[0] - D[a], ty = o[1] - D[a + 1], tz = o[2] - D[a + 2], u = (tx * px + ty * py + tz * pz) * inv;
      if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, w = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
      if (w < 0 || u + w > 1) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (t > 0.02 && t < end) return true;
    }
  }
  return false;
}
// a planter's leaves have gaps a line finds and an eye doesn't, so they count as one block
const leaves = (set) => (set?.pieces || []).filter((p) => p.type === 'planter').map((p) => {
  const a = ((+(p.yaw ?? 180)) * Math.PI) / 180, w = (+p.w || 1.8) / 2, x = Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * 0.26, z = Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * 0.26;
  return { leafy: true, lo: [p.at[0] - x, 0, p.at[1] - z], hi: [p.at[0] + x, 1.15, p.at[1] + z] };
});
// somebody standing in the way: the line passes within a shoulder's width of them
function bodyInWay(o, d, end, b) {
  const l2 = d[0] * d[0] + d[2] * d[2]; if (l2 < 1e-6) return false;
  const t = ((b.at[0] - o[0]) * d[0] + (b.at[1] - o[2]) * d[2]) / l2;
  if (t < 0.02 || t > end - 0.04) return false;
  const y = o[1] + d[1] * t, top = (b.lift || 0) + (b.low ? 1.15 : 1.78);
  return y < top && Math.hypot(o[0] + d[0] * t - b.at[0], o[2] + d[2] * t - b.at[1]) < (y > top - 0.3 ? 0.13 : 0.22);
}

// `build(set)` → [batches], `moving(set, S)` → [batches]
export function createSight({ build, moving }) {
  const built = new Map();
  const still = (set) => { let b = built.get(set); if (!b) built.set(set, b = [...blocksOf(build(set)), ...leaves(set)]); return b; };
  // How well the shot of beat `b` sees each person it's on: { role: { seen 0 to 1, face (1 face on, -1 the back of
  // them) } }, taken a quarter, half and three quarters of the way through it. A shot on nobody gives {}.
  function sees(seq, b, st, set, shot = b.shot, secs = b.secs || b.hold || 3) {
    const out = {}, ons = [].concat(shot.on || []).filter((r) => seq.roles?.[r]);
    if (!ons.length) return out;
    const first = bodiesOn(st, b, 0, set), want = shot.frame === 'ots' ? ons.slice(1) : ons;
    for (const k of [0.25, 0.5, 0.75]) {
      const s = secs * k, P = bodiesOn(st, b, s, set), live = { ...liveOf(P, seq.roles), start: liveOf(first, seq.roles).now };
      const cam = shotCamera(set, seq, shot, k, s, 1.6, null, live), walls = still(set), go = blocksOf(moving(set, { open: (id) => openAt(st, b, id, s), broken: (id) => brokenAt(st, b, id, s), cars: carsAt(st, b, s, set), t: s, still: true }));
      for (const r of want) {
        const e = live.now[r], v = out[r] ||= { seen: 0, mouth: 0, face: 0 };
        if (!e) continue;
        const dx = e[0] - cam.eye[0], dz = e[2] - cam.eye[2], l = Math.hypot(dx, dz) || 1, yaw = live.face[r], end = 1 - 0.16 / Math.max(0.3, Math.hypot(l, e[1] - cam.eye[1]));
        // outside the picture sees nothing
        const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - cam.yaw), Math.cos(Math.atan2(dx, dz) - cam.yaw)));
        let n = 0, m = 0;
        const points = (FRAMES[shot.frame]?.cover ?? 9) > 1.2 ? BODY_AT : FACE_AT;
        const near = needsFace(shot);
        if (off < 0.9) for (const [q, y, lips] of near ? [...points, ...MOUTH_AT.map(([q, y]) => [q, y, 1])] : points) {
          // (somebody low has no knees to look for down there: the floor beside them)
          const d = [dx + (dz / l) * q, Math.max(0.14, e[1] + y) - cam.eye[1], dz - (dx / l) * q];
          if (blocked(walls, cam.eye, d, end) || blocked(go, cam.eye, d, end)) continue;
          if (Object.entries(P).some(([o, p]) => o !== r && !p.gone && !(shot.frame === 'ots' && o === ons[0]) && bodyInWay(cam.eye, d, end, p))) continue;
          if (lips) m++; else n++;
        }
        v.mouth += near ? m / MOUTH_AT.length / 3 : 1 / 3;
        v.seen += n / points.length / 3; v.face += -(dx * Math.sin(yaw) + dz * Math.cos(yaw)) / l / 3;
      }
    }
    return out;
  }
  return { sees, forget: () => built.clear() };
}

// Whether a shot does its job: everybody it's on in sight, and whoever's talking not seen from behind. `why` in words.
export const needsFace = (shot) => !!shot && ['medium', 'close', 'tight', 'extreme', 'ots', 'knees'].includes(shot.frame) && !['top', 'floor'].includes(shot.angle) && FRAMES[shot.frame]?.cover != null;
export function shotFault(b, seen, shot = b.shot) {
  for (const [r, v] of Object.entries(seen)) {
    if (v.seen < 0.7) return `something's in the way of ${r}`;
    if (v.mouth < 0.6) return `something's across ${r}'s face`;
    // (a single on somebody listening is there for their face too)
    if ((b.say?.role === r || (![].concat(shot.on)[1] && shot.move !== 'follow')) && needsFace(shot) && v.face < -0.05) return `${r} has their back to it`;
  }
  return '';
}
