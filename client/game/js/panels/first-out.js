// THE FIRST WAY OUT: a film played the first time you walk out of a room that names one (`flags.room.exit_film`,
// 'first_out' on the clone facility). The camera's taken off you and stood in the street facing the door; a song starts;
// you walk out onto the pavement, turn south and on down the street looking round you while the camera backs away ahead of you; at 15 s it takes off
// over the city, low past the buildings and up again, and finishes on one high wide shot with the ARCHITECT title over
// it before it drops back to your eyes at the door. Escape ends it at once.
//
// This file is pure: an anchor in (the door, the way out, the region's middle), a pose for a time out. It draws nothing
// and knows no place; freelook-view.js owFilmTick plays it. Positions are world tiles, heights tiles over the ground.
import { m2t } from '../../../shared/world-scale.js';

export const FILM_SONG = Object.freeze({ id: 'film_first_out', recording: '/assets/music/the-architects-floor.opus', gain: 1 });
export const FILM_LEN = 75.8;          // the song's length (76.0 s, the extended outro), less a breath so the cut back lands on its last note
export const FILM_FLY_AT = 15;         // the camera leaves you
export const FILM_LOGO = Object.freeze({ in: 64, full: 66.5, out: 72.8, gone: 73.6 });
const WALK_SPEED = 1.05;               // m/s, an unhurried walk
const WALK_FROM = 1.2, WALK_TO = 14.5; // seconds: out of the door, and stopped as the camera goes
const FLY_R = 14;                      // tiles: how far out from the region's middle the passes swing (Coldwater is ~34 across)

const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, k) => a + (b - a) * k;

// how far you've walked by t, in metres: eased in and out of the walk
export function filmWalked(t) {
  const T = WALK_TO - WALK_FROM, ramp = 1.2;
  const u = Math.max(0, Math.min(T, t - WALK_FROM));
  // a trapezoid of speed: up over `ramp`, held, down over `ramp`; its integral
  const v = WALK_SPEED, a = v / ramp;
  if (u < ramp) return 0.5 * a * u * u;
  if (u < T - ramp) return 0.5 * v * ramp + v * (u - ramp);
  const r = T - u;
  return v * (T - ramp) - 0.5 * a * r * r;
}
export const filmWalking = (t) => t > WALK_FROM + 0.15 && t < WALK_TO - 0.3;

// where you look while you walk: up at the towers and side to side, as somebody seeing it all for the first time.
// Degrees off the way you're walking, and up.
export function filmGaze(t) {
  if (t < WALK_FROM) return { yaw: 0, pitch: 4 };
  const k = Math.min(1, (t - WALK_FROM) / 1.5);
  return { yaw: k * (38 * Math.sin(t * 0.55) + 14 * Math.sin(t * 1.3 + 1)), pitch: k * (22 + 12 * Math.sin(t * 0.42 + 0.6)) };
}

// the flight's keys, laid out round the region's middle from where you came out. A key is { t, p: [x,y,z], a: [x,y,z] }:
// where the camera is and the point it looks at, z in tiles over the ground.
function flightKeys(A) {
  const M = m2t, { cx, cy, fx, fy } = A;
  // the first pass comes from your side of the city, so the dive runs in over the streets you just walked
  let ux = A.dx - cx, uy = A.dy - cy;
  const ul = Math.hypot(ux, uy);
  if (ul < 2) { ux = -fx; uy = -fy; } else { ux /= ul; uy /= ul; }
  const rot = (deg) => { const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [ux * c - uy * s, ux * s + uy * c]; };
  const at = (deg, rad) => { const [x, y] = rot(deg); return [cx + x * rad * FLY_R, cy + y * rad * FLY_R]; };
  const C = (z) => [cx, cy, M(z)];
  const { x: bx, y: by, hx: fx2, hy: fy2 } = filmPath(A, 99);
  const k = [];
  // straight up off you, looking down at you shrinking, then over toward the middle
  k.push({ t: 19.5, p: [bx - fx2 * M(6), by - fy2 * M(6), M(70)], a: [bx, by, 0] });
  const route = FILM_ROUTES[A.name];
  if (route) {
    for (const r of route) k.push({ t: r.t, p: [r.p[0], r.p[1], M(r.p[2])], a: [r.a[0], r.a[1], M(r.a[2])] });
    return k;
  }
  k.push({ t: 24, p: [...at(10, 0.9), M(150)], a: C(0) });
  // down into the streets, flat out along them toward the middle
  k.push({ t: 29.2, p: [...at(-5, 0.75), M(28)], a: C(20) });
  k.push({ t: 33.7, p: [...at(185, 0.15), M(20)], a: [...at(190, 0.9), M(25)] });
  // up and round over the far side
  k.push({ t: 38.2, p: [...at(230, 1.0), M(75)], a: C(10) });
  // and down again past the towers on the flank
  k.push({ t: 43.3, p: [...at(290, 0.7), M(24)], a: [...at(330, 0.6), M(30)] });
  k.push({ t: 47.8, p: [...at(350, 0.55), M(30)], a: C(30) });
  // low over the water side and back through the middle
  k.push({ t: 52.3, p: [...at(60, 0.85), M(26)], a: C(15) });
  k.push({ t: 56.8, p: [...at(130, 0.4), M(40)], a: [...at(200, 0.8), M(20)] });
  // up, out and back for the whole of it
  k.push({ t: 62, p: [...at(160, 1.9), M(260)], a: C(0) });
  k.push({ t: 67.5, p: [...at(185, 2.0), M(275)], a: C(0) });
  k.push({ t: 73.6, p: [...at(205, 2.1), M(290)], a: C(0) });
  return k;
}

// A FILM'S OWN ROUTE: a film named here flies these keys after the climb off you instead of the generic orbit above.
// World tiles (x east, y south) and metres up; `a` is where the camera looks. Places are the region's, so this table
// is content: a second game names its own film or gets the orbit.
//   first_out (Coldwater, from the clone facility): over Old Coldwater, past Coldwater Regional, west down Marrow
//   Street at roof height with the Meridian and the Solenne off the right, down over Hughson Gardens and the Coliseum,
//   once round the Ascendant spire, then up and out south-east over the city to a high shot looking north across it
//   for the title. The south-east past the slums is the void, so the last shot keeps its back to it.
// one circle of the spire: nine keys from its south side round by the west and back, climbing 105 to 145 m, looking
// at the spire a little below the camera
const SPIRE_LOOP = Array.from({ length: 9 }, (_, i) => {
  const f = i * Math.PI / 4, z = 105 + 5 * i;
  return { t: 52.8 + i * 0.85, p: [892 - 2 * Math.sin(f), 906 + 2 * Math.cos(f), z], a: [892, 906, z - 12] };
});
const FILM_ROUTES = {
  first_out: [
    // up and over toward the slums
    { t: 24, p: [920.5, 910.5, 130], a: [923, 918, 0] },
    // low along Ropewalk, west to east, then turning north for the airport
    { t: 28.5, p: [919.5, 918.6, 38], a: [925, 917, 6] },
    { t: 32.5, p: [925.5, 915.5, 48], a: [928, 904, 20] },
    // swing past Coldwater Regional on its east side
    { t: 36.5, p: [932.5, 905.5, 70], a: [927.5, 902.5, 8] },
    // round onto Marrow Street at its east end, and west down it at roof height
    { t: 40.5, p: [925, 909.3, 85], a: [913, 908.4, 55] },
    { t: 45.5, p: [911.5, 909.5, 80], a: [902, 911, 35] },
    // down through the park, over the Coliseum and in at the spire from the south-east
    { t: 47.3, p: [904.5, 910.1, 84], a: [896, 913, 20] },
    { t: 49, p: [898.3, 911.9, 70], a: [893.5, 916, 5] },
    { t: 51.2, p: [894, 910.4, 90], a: [892, 906, 105] },
    // once round the Ascendant spire (892,906), clockwise, 2 tiles out. Halcyon Towers (895,906) stands 234 m tall
    // with its west face 2.5 tiles off the spire, so the circle can't be any wider; everything else inside it is
    // under 70 m (scripts/content/film-clear.mjs checks the flight against the Lite bake).
    ...SPIRE_LOOP,
    // then up off it and out over the city, ending high over the south side looking north across it under the title
    { t: 62.4, p: [895, 911, 250], a: [902, 910, 60] },
    { t: 66.2, p: [901, 918, 360], a: [907, 909, 0] },
    { t: 70, p: [906, 925, 400], a: [908, 908, 0] },
    { t: 73.6, p: [909, 929, 420], a: [908, 907, 0] },
  ],
};

// the places a film flies over, as [x, y] tiles, so the view can fetch them before it starts (freelook-view.js
// owFilmTick): a named route's keys, or the door and the region's middle for the orbit
export function filmPreload(name, x, y, cx = x, cy = y) {
  const route = FILM_ROUTES[name];
  return route ? [[x, y], ...route.map((r) => [r.p[0], r.p[1]])] : [[x, y], [cx, cy]];
}

// a Catmull-Rom through keys with uneven times (Hermite, tangents by time), so the speed runs smooth across each key
function spline(keys, t, field) {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1].t) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(keys.length - 1, i + 2)];
  const h = k2.t - k1.t, u = Math.max(0, Math.min(1, (t - k1.t) / h));
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  const out = [0, 0, 0];
  for (let j = 0; j < 3; j++) {
    const m1 = (k2[field][j] - k0[field][j]) / (k2.t - k0.t || 1) * h;
    const m2 = (k3[field][j] - k1[field][j]) / (k3.t - k1.t || 1) * h;
    out[j] = h00 * k1[field][j] + h10 * m1 + h01 * k2[field][j] + h11 * m2;
  }
  return out;
}

// YOUR PATH: a few steps out of the door onto the pavement, then a turn south (toward the Meridian) and on down it.
// A.sx, A.sy is the way down the street (south unless the anchor says otherwise); A.walkMax (metres) stops you short of
// anything in the way. Returns the body's place and the way it faces.
const OUT_M = 2.4;                     // metres out of the door before you turn
export function filmPath(A, t, metres) {
  const M = m2t, w = metres ?? Math.min(filmWalked(t), A.walkMax ?? 99);
  const out = Math.min(w, OUT_M), on = Math.max(0, w - OUT_M);
  const sx = A.sx ?? 0, sy = A.sy ?? 1;
  const x = A.dx + A.fx * M(out) + sx * M(on), y = A.dy + A.fy * M(out) + sy * M(on);
  // the turn's eased over the last metre out and the first along
  const k = ss(OUT_M - 0.8, OUT_M + 0.8, w), hx = lerp(A.fx, sx, k), hy = lerp(A.fy, sy, k), hl = Math.hypot(hx, hy) || 1;
  return { x, y, hx: hx / hl, hy: hy / hl };
}

// the camera on the street, ahead of you: held close (2.2 m off, head and shoulders) while you look round, then backing
// away to 13 m off and 5 m up before it takes off. Always looking at your head.
const HOLD_TO = 5.5;                   // seconds held tight before the camera starts backing out
function streetCam(A, t) {
  const M = m2t, P = filmPath(A, t), bx = P.x, by = P.y, fx = P.hx, fy = P.hy;
  const k = ss(HOLD_TO, FILM_FLY_AT, t), back = M(lerp(2.2, 13, k)), up = M(lerp(1.55, 5, k * k));
  // a little off to one side, swinging slowly across, so the door and the street behind you both get seen
  const side = M(lerp(0.7, -2.5, k)), rx = -fy, ry = fx;
  return { p: [bx + fx * back + rx * side, by + fy * back + ry * side, up], a: [bx, by, M(1.45 + 0.2 * k)], body: [bx, by, Math.atan2(fy, fx)] };
}

// THE POSE AT t. A is { dx, dy (the door, tiles), fx, fy (the way out, a unit vector), cx, cy (the region's middle),
// eye (your eye's height over the ground, tiles) }. Returns { p, a, body, logo, done }: the camera, what it looks at,
// where you're drawn (null once the camera's left you), the title's 0..1, and true when it's over.
export function filmPose(A, t) {
  if (t >= FILM_LEN) return { done: true };
  const logo = ss(FILM_LOGO.in, FILM_LOGO.full, t) * (1 - ss(FILM_LOGO.out, FILM_LOGO.gone, t));
  const S = streetCam(A, t);
  if (t <= FILM_FLY_AT) return { p: S.p, a: S.a, body: S.body, logo };
  const keys = A.keys || (A.keys = [{ t: FILM_FLY_AT, ...streetCam(A, FILM_FLY_AT) }, ...flightKeys(A)]);
  const last = keys[keys.length - 1];
  let p, a;
  if (t <= last.t) { p = spline(keys, t, 'p'); a = spline(keys, t, 'a'); }
  else {
    // THE WHOOSH: from the high shot back to your own eyes at the door, fast and eased in, looking out the way you came
    const u = ss(last.t, FILM_LEN, t), e = u * u;
    const home = [A.dx, A.dy, A.eye], look = [A.dx + A.fx * m2t(30), A.dy + A.fy * m2t(30), A.eye];
    p = [0, 1, 2].map((j) => lerp(last.p[j], home[j], e));
    a = [0, 1, 2].map((j) => lerp(last.a[j], look[j], ss(0, 0.6, u)));
  }
  // the street keeps drawing you all through the flight, so you never vanish while you're still in the frame: you
  // just get small. Only the cut back to your eyes at the door drops you, or you'd be stood down the street from yourself.
  return { p, a, body: t <= last.t ? S.body : null, logo };
}

// yaw (degrees, 0 = north, as the free camera's) and pitch (radians) from p looking at a
export function filmAim(p, a) {
  const dx = a[0] - p[0], dy = a[1] - p[1], dz = a[2] - p[2];
  return { yaw: Math.atan2(dx, -dy) * 180 / Math.PI, pitch: Math.atan2(dz, Math.hypot(dx, dy) || 1e-6) };
}
