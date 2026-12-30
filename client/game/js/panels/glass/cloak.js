// THE CLOAK OVER A CAMP, IN THE VIEW (docs/proposals/blackdamp.md). The sums are client/shared/cloak.js, the shell itself is
// gl/cloak.js, and this is what goes round them, for every seat:
//
//   cloakOnto(v)        once at the top of every paint: the camp's buildings are put into the map window when you're inside
//                       the ring or an eruption has torn it, and taken out when you aren't. The server doesn't send them to
//                       anybody outside (plugins/cloak), but a window it sent a moment ago can be on the wrong side of the
//                       ring, and a tear is eight seconds that nobody's told about.
//   drawCloakPosts(v, H)    the posts, as kept solids, and their lamps. From outside you see the lamps and not the posts.
//   cloakFrame(v, ...)  what gl/cloak.js wants for a frame.
//
// ⚠ A WINDOW IS NEVER CHANGED IN PLACE. GLASS keeps its meshes by the map array and by each cell, so a changed window is a
// new array, made once for each side of the ring and handed back for as long as the server's own array lasts.
import { CLOAKS, CLOAK_TOP, setDown, tearAt, tearShape, isOpen, inRing, campCell } from '../../../../shared/cloak.js';
import { BUILD } from '../../../../shared/eruption.js';
import { TILE_M } from '../../../../shared/world-scale.js';

const REACH = 60, POSTS_NEAR = 34, K = 1 / TILE_M;
const NEAR_POST = [1.6, 2.6];     // tiles: a post you've walked up to shows through its own cloak
// (the free camera stands off the window's own middle, and on foot that's the eye)
const eyeAt = (v) => [v.mapCenter.x + (v.mapOffset?.x || 0) + (v.freeCam?.x || 0), v.mapCenter.y + (v.mapOffset?.y || 0) + (v.freeCam?.y || 0)];
/** How torn it is now. `hold` is RENDER_TUNE.eruptAt, an eruption held at one moment for a picture. */
export const tearNow = (c, now, hold = null) => (hold != null ? { k: tearShape(hold - BUILD), t: hold - BUILD } : tearAt(c, now));

/** The buildings of a hidden camp. Somebody sweeps the ground round them, so it's never trodden to mud (footfallSteps). */
export const SWEPT_ROUND = new Set(CLOAKS.flatMap((c) => c.tiles.map((t) => t[2])));

/** Whether somebody at (x, y) can see what's in the cloak nearest them: they're inside it, or it's torn. */
export const cloakSeenIn = (x, y, hold = null, now = Date.now()) => CLOAKS.some((c) => Math.hypot(c.x - x, c.y - y) < REACH && (inRing(c, x, y) || isOpen(tearNow(c, now, hold).k)));

const _maps = new WeakMap();   // the server's window -> { in, out }, the two ways it can be seen
const bare = (c) => ({ kind: 'land', biome: c.biome || 'ash', road: 0, danger: 'safe', self: c.self });
function windowFor(map, C, camp, seen) {
  let kept = _maps.get(map);
  if (!kept) _maps.set(map, kept = {});
  const key = camp.id + (seen ? ':in' : ':out');
  if (kept[key]) return kept[key];
  const n = (map.length - 1) / 2, rows = new Map();
  const put = (x, y, cell) => { const j = y - C.y + n, i = x - C.x + n; if (!map[j]?.[i]) return; if (!rows.has(j)) rows.set(j, map[j].slice()); rows.get(j)[i] = cell; };
  if (seen) { for (const t of camp.tiles) { const c = map[t[1] - C.y + n]?.[t[0] - C.x + n]; if (c && !c.bt) put(t[0], t[1], { ...campCell(t), self: c.self }); } }
  else for (let y = Math.ceil(camp.y - camp.r); y <= camp.y + camp.r; y++) for (let x = Math.ceil(camp.x - camp.r); x <= camp.x + camp.r; x++) {
    const c = map[y - C.y + n]?.[x - C.x + n];
    if (c && (c.bt || c.cv) && inRing(camp, x, y)) put(x, y, bare(c));
  }
  const out = rows.size ? map.map((r, j) => rows.get(j) || r) : map;
  kept[key] = out;
  _maps.set(out, { [camp.id + ':in']: seen ? out : null, [camp.id + ':out']: seen ? null : out });
  return out;
}

/** The view as somebody stood where its eye is would see it. */
let heard = null;   // RENDER_TUNE.cloakDown as last read: 'id:when it went off:when it came back', in the page's own clock
export function cloakOnto(v, hold = null, now = Date.now(), down = null) {
  if (down !== heard) { heard = down; const [id, at, back] = String(down || '').split(':'); if (id) setDown(id, Number(at), back ? Number(back) : null); else for (const c of CLOAKS) setDown(c.id); }
  if (!v?.map || !v.mapCenter) return v;
  const [ex, ey] = eyeAt(v), half = (v.map.length - 1) / 2;
  for (const c of CLOAKS) {
    if (Math.max(Math.abs(c.x - v.mapCenter.x), Math.abs(c.y - v.mapCenter.y)) > half + c.r) continue;
    const map = windowFor(v.map, v.mapCenter, c, inRing(c, ex, ey) || isOpen(tearNow(c, now, hold).k));
    if (map !== v.map) v = { ...v, map };
  }
  return v;
}

/** What gl/cloak.js draws this frame, or null: the cloaks near enough to see, in the window's frame. It keeps its own time. */
export function cloakFrame(v, { day = 1, sky = null, hold = null } = {}) {
  if (!v?.mapCenter || !CLOAKS.length) return null;
  const [ex, ey] = eyeAt(v), list = [];
  for (const c of CLOAKS) {
    const d = Math.hypot(c.x - ex, c.y - ey);
    if (d < REACH) list.push({ c, x: c.x - v.mapCenter.x, y: c.y - v.mapCenter.y, r: c.r + 0.22, top: CLOAK_TOP, a: Math.min(1, (REACH - d) / 12), inside: inRing(c, ex, ey) });
  }
  return list.length ? { list, day, sky, hold } : null;
}

// ── A POST ───────────────────────────────────────────────────────────────────────────────────
// Eleven metres, black, and made by the people who made the huts: a tapered mast of plate lapped downward on a footing the
// ash has blown up against, a fork at the head leaning in over the camp with three copper coils in it, and a box at chest
// height with its cover off. Metres; x to its right, y toward the middle of the camp, z up.
const BLACK = [[50, 50, 54], [42, 42, 46], [58, 57, 60], [36, 36, 41]], EDGE = [28, 28, 32], STEEL = [104, 104, 106], COPPER = [176, 106, 62], BRASS = [178, 134, 62], ASH = [120, 108, 96], CYAN = [128, 238, 255];
const COURSES = 14;
const H0 = 8.7, TIP = 11.1, LAMP = [0, 0.34, TIP + 0.12];
const wid = (z) => 0.36 - 0.2 * (z / H0);
function post() {
  const out = [], face = (p, c, lit) => {
    const u = [0, 1, 2].map((i) => p[1][i] - p[0][i]), w = [0, 1, 2].map((i) => p[p.length - 1][i] - p[0][i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
    out.push({ p, c, n: n.map((q) => q / l), lit });
  };
  // eight corners, foot then head, each anticlockwise from above
  const hex = (a, b, c, lit) => { for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; face([a[i], a[j], b[j], b[i]], c, lit); } face([b[0], b[1], b[2], b[3]], c, lit); };
  const sq = (x, y, z, w, d = w) => [[x - w, y - d, z], [x + w, y - d, z], [x + w, y + d, z], [x - w, y + d, z]];
  hex(sq(0, 0, -0.1, 0.62), sq(0, 0, 0.42, 0.5), EDGE); hex(sq(0, 0, -0.05, 1.5), sq(0.1, -0.08, 0.2, 0.55), ASH);
  // nine courses, each one's foot standing off over the head of the one under it
  for (let i = 0; i < 9; i++) {
    const z0 = 0.4 + (H0 - 0.4) * i / 9, z1 = 0.4 + (H0 - 0.4) * (i + 1) / 9;
    hex(sq(0, 0, z0 - 0.05, wid(z0) + 0.035), sq(0, 0, z1, wid(z1)), BLACK[(i * 3 + 1) % 4]);
    for (const s of [-1, 1]) face([[s * 0.1 - 0.02, wid(z0) + 0.045, z0 + 0.08], [s * 0.1 - 0.02, wid(z0) + 0.045, z0 + 0.12], [s * 0.1 + 0.02, wid(z0) + 0.045, z0 + 0.12], [s * 0.1 + 0.02, wid(z0) + 0.045, z0 + 0.08]], STEEL);
  }
  // rungs up the outside
  for (let z = 1.2; z < H0; z += 0.42) hex(sq(0, -wid(z) - 0.12, z, 0.16, 0.014), sq(0, -wid(z) - 0.12, z + 0.03, 0.16, 0.014), STEEL);
  // the fork: two blades leaning in, and what's wound between them
  for (const s of [-1, 1]) {
    const at = (z, y, w, d) => [[s * 0.3 - w, y - d, z], [s * 0.3 + w, y - d, z], [s * 0.3 + w, y + d, z], [s * 0.3 - w, y + d, z]];
    hex(at(H0 - 0.35, 0, 0.05, 0.2), at(H0 + 1.1, 0.2, 0.05, 0.26), BLACK[0]); hex(at(H0 + 1.1, 0.2, 0.05, 0.26), at(TIP, 0.42, 0.03, 0.07), BLACK[2]);
    face([[s * 0.245, 0.4, H0 + 0.25], [s * 0.245, 0.47, H0 + 1.1], [s * 0.245, 0.44, H0 + 1.1], [s * 0.245, 0.37, H0 + 0.25]], CYAN, true);
  }
  hex(sq(0, 0, H0 - 0.1, 0.34, 0.16), sq(0, 0.02, H0 + 0.06, 0.34, 0.16), EDGE);
  for (let i = 0; i < 3; i++) { const z = H0 + 0.35 + i * 0.4, y = 0.06 + i * 0.07; hex(sq(0, y, z, 0.2), sq(0, y + 0.02, z + 0.2, 0.2), COPPER); hex(sq(0, y, z + 0.2, 0.09), sq(0, y + 0.05, z + 0.4, 0.09), EDGE); }
  hex(sq(LAMP[0], LAMP[1], TIP - 0.2, 0.3, 0.035), sq(LAMP[0], LAMP[1], TIP - 0.13, 0.3, 0.035), EDGE); hex(sq(LAMP[0], LAMP[1], TIP - 0.13, 0.07), sq(LAMP[0], LAMP[1], TIP + 0.13, 0.05), CYAN, true);
  // the box, its cover hung on one screw beside it, and the cable down into the ash
  { const y = wid(1.3), z = 1.05; hex(sq(0, y + 0.1, z, 0.19, 0.1), sq(0, y + 0.1, z + 0.46, 0.19, 0.1), BLACK[1]);
    face([[-0.16, y + 0.204, z + 0.43], [0.16, y + 0.204, z + 0.43], [0.16, y + 0.204, z + 0.03], [-0.16, y + 0.204, z + 0.03]].reverse(), EDGE);
    for (let i = 0; i < 3; i++) hex(sq(-0.09 + i * 0.09, y + 0.21, z + 0.12, 0.022, 0.012), sq(-0.09 + i * 0.09, y + 0.21, z + 0.32, 0.022, 0.012), i === 1 ? COPPER : BRASS);
    face([[-0.02, y + 0.226, z + 0.41], [0.02, y + 0.226, z + 0.41], [0.02, y + 0.226, z + 0.37], [-0.02, y + 0.226, z + 0.37]].reverse(), CYAN, true);
    hex(sq(0.33, y + 0.02, z - 0.02, 0.15, 0.01), sq(0.27, y + 0.02, z + 0.4, 0.15, 0.01), BLACK[2]);
    hex(sq(-0.06, y + 0.5, -0.05, 0.03), sq(-0.06, y + 0.12, z, 0.03), EDGE); hex(sq(-0.06, y + 1.6, -0.06, 0.05), sq(-0.06, y + 0.5, 0.05, 0.035), EDGE); }
  // three wires to stakes
  for (const a of [-0.5, 2.1, 3.9]) {
    const x = Math.cos(a), y = Math.sin(a), A = [x * 0.14, y * 0.14, H0 - 0.6], B = [x * 3.1, y * 3.1, 0.22], t = 0.013;
    face([[A[0] - y * t, A[1] + x * t, A[2]], [B[0] - y * t, B[1] + x * t, B[2]], [B[0] + y * t, B[1] - x * t, B[2]], [A[0] + y * t, A[1] - x * t, A[2]]], STEEL);
    face([[A[0], A[1], A[2] + t], [B[0], B[1], B[2] + t], [B[0], B[1], B[2] - t], [A[0], A[1], A[2] - t]], STEEL); hex(sq(B[0], B[1], -0.05, 0.05), sq(B[0], B[1], 0.3, 0.03), EDGE);
  }
  return out;
}
let _post = null;
const _kept = new Map();   // "camp i" -> its records, in the window they were made for
const shadeOf = (n) => 0.62 + 0.26 * Math.max(0, n[2]) + 0.12 * Math.max(0, n[0] * 0.5 + n[1] * 0.4);
/** The posts. `H`: { group(recs, alpha), lamp(x, y, z, rgb, size, alpha), hold } from windshield.js, in the window's frame.
 * ⚠ All of it is built on z = 0: the GL pass lifts solids and lamps by the ground under them (gl/solids.js uGzOn, gl/world.js). */
export function drawCloakPosts(v, H, now = Date.now()) {
  if (!v?.mapCenter) return;
  const [ex, ey] = eyeAt(v), mc = v.mapCenter;
  for (const c of CLOAKS) {
    const far = Math.hypot(c.x - ex, c.y - ey);
    if (far > REACH) continue;
    const T = tearNow(c, now, H.hold), seen = inRing(c, ex, ey) || isOpen(T.k);
    c.pylons.forEach(([px, py], i) => {
      const x = px - mc.x, y = py - mc.y, d = Math.hypot(px - ex, py - ey);
      const L = Math.hypot(c.x - px, c.y - py), f = [(c.x - px) / L, (c.y - py) / L], r = [-f[1], f[0]];   // toward the middle, and its right
      const put = (p) => [x + (r[0] * p[0] + f[0] * p[1]) * K, y + (r[1] * p[0] + f[1] * p[1]) * K, p[2] * K];
      const a = seen ? 1 : Math.max(0, Math.min(1, (NEAR_POST[1] - d) / (NEAR_POST[1] - NEAR_POST[0])));
      if (a > 0.02 && d < POSTS_NEAR) {
        const id = c.id + i, key = `${mc.x},${mc.y}`;
        let P = _kept.get(id);
        if (!P || P.key !== key) {
          if (_kept.size > 32) _kept.clear();
          _kept.set(id, P = { key, recs: (_post ||= post()).map((q) => { const n = [r[0] * q.n[0] + f[0] * q.n[1], r[1] * q.n[0] + f[1] * q.n[1], q.n[2]]; return { p: q.p.map(put), rgb: q.lit ? q.c : q.c.map((s) => s * shadeOf(n)), a: 1, n: q.lit ? null : n, amb: true }; }) });
        }
        // ⚠ NEVER BY FADING IT: a group drawn part-way through is drawn as glass, and a black post turns white. It comes out
        // of the air from the foot up as you walk to it, a course at a time.
        if (a >= 1) H.group(P.recs, 1);
        else {
          if (!P.courses) { P.courses = Array.from({ length: COURSES }, () => []); _post.forEach((q, k) => P.courses[Math.max(0, Math.min(COURSES - 1, Math.floor(Math.min(...q.p.map((w) => w[2])) / TIP * COURSES)))].push(P.recs[k])); }
          for (let j = 0; j < Math.ceil(a * COURSES); j++) if (P.courses[j].length) H.group(P.courses[j], 1);
        }
      }
      // the lamp, seen from anywhere: a slow beat going round the ring, and all of them stuttering while it's torn
      const beat = 0.62 + 0.38 * Math.sin(now / 900 - i * Math.PI * 2 / c.pylons.length), k = T.k > 0.02 ? (Math.sin(now / 37 + i * 9) > 0.2 - T.k * 0.4 ? 1.25 : 0.2) : beat, [lx, ly, lz] = put(LAMP), fade = Math.min(1, (REACH - far) / 14);
      H.lamp(lx, ly, lz, '96,226,255', 0.05, 0.75 * k * fade); H.lamp(lx, ly, lz, '64,190,235', 0.3, 0.16 * k * fade);
    });
  }
}
