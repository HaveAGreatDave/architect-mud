// THE FIRST WAY OUT: a film played the first time you walk out of a room that names one (`flags.room.exit_film`,
// 'first_out' on the clone facility). The camera's taken off you and stood in the street facing the door; a song starts;
// you walk out onto the pavement, turn south and on down the street looking round you while the camera backs away ahead of
// you; at 16 s it lifts straight up off you, then flies the route down the streets between the buildings at one steady
// speed, once round the spire and out to one high wide shot with the ARCHITECT title over it before it drops back to
// your eyes at the door. Escape ends it at once.
//
// This file is pure: an anchor in (the door, the way out, the region's middle), a pose for a time out. It draws nothing
// and knows no place; freelook-view.js owFilmTick plays it. Positions are world tiles, heights tiles over the ground.
import { m2t } from '../../../shared/world-scale.js';

// The song is "The Architect's Floor (Redux)" (90.6 s), moved here from the cold open on 2026-12-18. It's the same mix
// as the bell outro this film was cut to up to 63 s, so the flight's cues hold; where the outro dropped to bells at 64,
// the Redux keeps the band going to 80.1 and then rings out on bells to the end.
export const FILM_SONG = Object.freeze({ id: 'film_first_out', recording: '/assets/music/the-architects-floor-redux.opus', gain: 1 });
export const FILM_LEN = 80.1;          // you're back at the door as the band drops out, so the Redux's bell tail rings out over you
// the camera leaves you 16 s into the song, about 18 s after you step out (the film waits a beat or two for the street)
export const FILM_FLY_AT = 16;
export const FILM_LOGO = Object.freeze({ in: 73.4, full: 75.4, out: 77.2, gone: 78 });   // full on the closing section (bar 31, 75.4 s), gone as the whoosh home starts
const WALK_SPEED = 1.05;               // m/s, an unhurried walk
const WALK_FROM = 1.2, WALK_TO = 15.5; // seconds: out of the door, and stopped as the camera goes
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

// THE RISE: straight up off the spot the street camera stopped at, still looking down at you, through these heights in
// metres. The route (or the orbit) takes it on from the top.
const RISE_M = [16, 33], RISE_PACE = 1.7;

// the flight's keys: the rise, then the film's own route, or an orbit round the region's middle from where you came
// out. A key is { p: [x,y,z], a: [x,y,z], pace }: where the camera is and the point it looks at, z in tiles over the
// ground. No key has a time: buildTrack times them all from one speed.
function flightKeys(A) {
  const M = m2t, { cx, cy, fx, fy } = A;
  const S = streetCam(A, FILM_FLY_AT), you = [S.body[0], S.body[1], M(1)];
  const k = [{ p: S.p, a: S.a, pace: RISE_PACE }];
  for (const h of RISE_M) k.push({ p: [S.p[0], S.p[1], M(h)], a: you, pace: RISE_PACE });
  const route = FILM_ROUTES[A.name];
  if (route) {
    for (const r of route) k.push({ p: [r.p[0], r.p[1], M(r.p[2])], a: [r.a[0], r.a[1], M(r.a[2])], pace: r.pace });
    return k;
  }
  // the first pass comes from your side of the city, so the dive runs in over the streets you just walked
  let ux = A.dx - cx, uy = A.dy - cy;
  const ul = Math.hypot(ux, uy);
  if (ul < 2) { ux = -fx; uy = -fy; } else { ux /= ul; uy /= ul; }
  const rot = (deg) => { const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [ux * c - uy * s, ux * s + uy * c]; };
  const at = (deg, rad) => { const [x, y] = rot(deg); return [cx + x * rad * FLY_R, cy + y * rad * FLY_R]; };
  const C = (z) => [cx, cy, M(z)];
  k.push({ p: [...at(10, 0.9), M(150)], a: C(0) });
  // down into the streets, flat out along them toward the middle
  k.push({ p: [...at(-5, 0.75), M(28)], a: C(20) });
  k.push({ p: [...at(185, 0.15), M(20)], a: [...at(190, 0.9), M(25)] });
  // up and round over the far side
  k.push({ p: [...at(230, 1.0), M(75)], a: C(10) });
  // and down again past the towers on the flank
  k.push({ p: [...at(290, 0.7), M(24)], a: [...at(330, 0.6), M(30)] });
  k.push({ p: [...at(350, 0.55), M(30)], a: C(30) });
  // low over the water side and back through the middle
  k.push({ p: [...at(60, 0.85), M(26)], a: C(15) });
  k.push({ p: [...at(130, 0.4), M(40)], a: [...at(200, 0.8), M(20)] });
  // up, out and back for the whole of it
  k.push({ p: [...at(160, 1.9), M(260)], a: C(0), pace: 1.5 });
  k.push({ p: [...at(185, 2.0), M(275)], a: C(0), pace: 2.5 });
  return k;
}

// A FILM'S OWN ROUTE: a film named here flies these keys after the rise instead of the generic orbit above.
// World tiles (x east, y south) and metres up; `a` is where the camera looks. Places are the region's, so this table
// is content: a second game names its own film or gets the orbit. The camera holds one speed the whole way; `pace` over
// 1 slows it toward that key by that much, eased in and out over the stretches either side.
//   first_out (Coldwater, from the clone facility), as David set it out on 2026-12-18 and evened out on 2026-12-19: the
//   rise off you, round to look at the Solenne and down the lane between Corbett Mansions and the Meridian, across
//   Marrow Street to the Slagworks and east along its front, round the slums from the south, north up the runway past
//   the airport and round over its far end, back between the Yards' towers to the Meridian's corner and down Marrow
//   Street with the Solenne on the right, low over the Fisherman, down past Statue Quo and west along Kerbstone Row
//   between the houses, round the Coliseum's corner to its main gate, up over its dome to the spire, once round the
//   spire's north side, and out over the city for the title. Below the roofs it keeps to the middle of the street, 8 to
//   9 m off the fronts either side; the south-east past the slums is the void, so the slum loop keeps its back to it.
// THE SPIRE (892,906; 322 m): up through the gap between it and Halcyon Towers (895,906; 234 m), 17 m off both, round
// by the north and west climbing, and away south looking out over the city. scripts/content/film-clear.mjs checks the
// whole flight against the Lite bake.
const FILM_ROUTES = {
  first_out: [
    // off the top of the rise, round to the Solenne and the Meridian, and into the lane between Corbett Mansions and it
    { p: [919.0, 905.0, 35], a: [916.4, 903.4, 22], pace: 1.3 },
    { p: [918.05, 906.5, 32], a: [915.4, 908.6, 60] },
    { p: [918.0, 907.3, 30], a: [917.9, 912.0, 22] },
    { p: [918.0, 908.6, 29], a: [918.2, 913.5, 16] },
    // across Marrow Street and on south over the shops to the Slagworks
    { p: [918.1, 910.6, 28], a: [918.2, 916, 14] },
    { p: [917.9, 913.0, 28], a: [918.0, 918.8, 14] },
    { p: [917.15, 915.3, 27], a: [917.9, 918.8, 12] },
    // round onto its front and east along it
    { p: [917.6, 916.85, 25], a: [918.4, 919.0, 14] },
    { p: [918.9, 917.2, 25], a: [919.9, 919.2, 12] },
    { p: [920.4, 917.55, 27], a: [921.4, 920.4, 6] },
    // round the slums by the south, looking in over them at the city
    { p: [921.5, 919.3, 26], a: [924.6, 920.4, 4] },
    { p: [922.6, 921.9, 24], a: [925.2, 919.6, 4] },
    { p: [924.5, 922.9, 24], a: [924.6, 918.6, 6] },
    { p: [926.0, 920.7, 26], a: [923.5, 914.0, 12] },
    // north up the runway, looking out over the airport to the left, and round over its far end
    { p: [926.15, 915.0, 27], a: [922.5, 909.5, 20] },
    { p: [925.95, 909.5, 28], a: [922.0, 904.0, 30] },
    { p: [926.1, 903.6, 30], a: [921.5, 901.0, 40] },
    { p: [925.7, 900.1, 40], a: [920.5, 902.5, 40] },
    { p: [924.6, 899.2, 46], a: [921.4, 905.4, 34] },
    // back south between the Yards' towers, past Crane Damage, to the Meridian's corner
    { p: [924.05, 901.3, 44], a: [920.8, 907.0, 40] },
    { p: [923.35, 903.6, 40], a: [919.8, 908.2, 40] },
    { p: [922.1, 905.7, 36], a: [919.0, 908.6, 36] },
    { p: [921.1, 907.8, 32], a: [917.5, 909.0, 34] },
    // and west down Marrow Street, the Solenne up on the right
    { p: [919.4, 909.1, 31], a: [914.8, 908.6, 50] },
    { p: [916.6, 909.1, 32], a: [912.4, 909.4, 28] },
    { p: [913.8, 909.15, 31], a: [910.2, 910.6, 16] },
    // down over the Fisherman on the green
    { p: [911.6, 909.9, 26], a: [909.8, 911.9, 4] },
    { p: [910.4, 911.2, 21], a: [909.7, 912.4, 2] },
    { p: [911.0, 912.9, 20], a: [911.0, 916.4, 14] },
    // down past Statue Quo, and round west into Kerbstone Row
    { p: [911.02, 914.2, 20], a: [910.6, 917.6, 16], pace: 1.2 },
    { p: [910.85, 915.45, 20], a: [907.6, 916.4, 18], pace: 1.4 },
    { p: [909.9, 916.0, 21], a: [905.5, 916.1, 20], pace: 1.2 },
    // between the houses to the Coliseum
    { p: [907.5, 916.02, 22], a: [903.0, 916.0, 22] },
    { p: [904.6, 915.98, 22], a: [900.0, 916.0, 22] },
    { p: [901.6, 915.96, 22], a: [896.8, 916.1, 22] },
    { p: [898.7, 915.92, 23], a: [894.6, 916.8, 22] },
    // round its corner and in front of its main gate
    { p: [897.0, 916.0, 24], a: [894.2, 918.0, 18], pace: 1.3 },
    { p: [896.4, 917.0, 25], a: [893.6, 918.6, 18], pace: 1.4 },
    { p: [896.45, 918.6, 26], a: [893.3, 918.6, 18], pace: 1.2 },
    { p: [895.4, 920.5, 30], a: [893.2, 918.4, 20] },
    { p: [893.4, 921.1, 34], a: [893.2, 917.6, 26] },
    // up over its dome toward the spire, into the gap between it and Halcyon Towers
    { p: [892.6, 918.6, 64], a: [893.0, 910.0, 110] },
    { p: [893.3, 913.0, 92], a: [893.0, 906.5, 150] },
    { p: [893.47, 908.4, 120], a: [892.0, 906.0, 165] },
    { p: [893.47, 906.0, 145], a: [891.6, 905.6, 185], pace: 1.2 },
    // round its north side and down its west, climbing
    { p: [892.9, 904.0, 175], a: [891.8, 906.0, 210], pace: 1.2 },
    { p: [891.0, 903.9, 205], a: [892.0, 906.0, 235], pace: 1.2 },
    { p: [890.0, 905.9, 235], a: [892.0, 906.2, 255], pace: 1.1 },
    // and away south, turning to look out over the whole city for the title on the closing section (bar 31, 75.4 s),
    // and a slow drift under it
    { p: [890.7, 908.2, 265], a: [895.5, 909.0, 200] },
    { p: [891.6, 912.5, 310], a: [902.0, 910.0, 60] },
    { p: [893.0, 918.0, 380], a: [905.0, 910.0, 0], pace: 1.5 },
    { p: [894.4, 921.4, 405], a: [906.0, 910.5, 0], pace: 2.6 },
  ],
};

// the places a film flies over, as [x, y] tiles, so the view can fetch them before it starts (freelook-view.js
// owFilmTick): a named route's keys, or the door and the region's middle for the orbit
export function filmPreload(name, x, y, cx = x, cy = y) {
  const route = FILM_ROUTES[name];
  return route ? [[x, y], ...route.map((r) => [r.p[0], r.p[1]])] : [[x, y], [cx, cy]];
}

// THE TRACK: the keys joined by a centripetal Catmull-Rom (it never loops or overshoots between keys that are close
// together), walked at one speed by its length, eased up to that speed over the take-off and slowed by `pace`; then
// sampled every TRACK_DT, and the look and the bank smoothed over time so a turn between keys is a pan, never a snap.
const TRACK_DT = 0.05;                 // s between the track's samples
const SUB = 40;                        // points per key-to-key stretch, measuring its length
const RAMP_M = 260;                    // metres along the way from the take-off to full speed: the rise is the slow start of it
const PACE_M = 30;                     // metres a change of pace is spread over (a Gaussian's sigma), so the camera eases off for a corner
const LOOK_S = 0.55;                   // s: the look's smoothing (a Gaussian's sigma)
const BANK_K = 0.0022, BANK_MAX = 0.1, BANK_S = 0.6;   // radians of bank per m/s² of turn, the most it banks, and its smoothing

// a point at u (0..1) between p1 and p2 on the centripetal Catmull-Rom through p0..p3 (Barry and Goldman's pyramid)
function crc(p0, p1, p2, p3, u) {
  const d = (a, b) => Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])));
  const t1 = d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3), t = t1 + u * (t2 - t1);
  const out = [0, 0, 0];
  for (let j = 0; j < 3; j++) {
    const a1 = ((t1 - t) * p0[j] + t * p1[j]) / t1;
    const a2 = ((t2 - t) * p1[j] + (t - t1) * p2[j]) / (t2 - t1);
    const a3 = ((t3 - t) * p2[j] + (t - t2) * p3[j]) / (t3 - t2);
    const b1 = ((t2 - t) * a1 + t * a2) / t2;
    const b2 = ((t3 - t) * a2 + (t - t1) * a3) / (t3 - t1);
    out[j] = ((t2 - t) * b1 + (t - t1) * b2) / (t2 - t1);
  }
  return out;
}
// the uniform Catmull-Rom, for the look and for reading the track between its samples
const cru = (p0, p1, p2, p3, u) => {
  const u2 = u * u, u3 = u2 * u;
  return p1.map((_, j) => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * u + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * u2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * u3));
};
// the key list with a mirrored key past each end, so the curve runs on straight through the first and last
const padded = (pts) => [pts[0].map((v, j) => 2 * v - pts[1][j]), ...pts, pts[pts.length - 1].map((v, j) => 2 * v - pts[pts.length - 2][j])];

function smooth(arr, n, sigma) {
  const r = Math.ceil(3 * sigma / TRACK_DT), w = Array.from({ length: r + 1 }, (_, i) => Math.exp(-0.5 * (i * TRACK_DT / sigma) ** 2));
  const out = new Float64Array(arr.length), dim = arr.length / n;
  for (let i = 0; i < n; i++) {
    let W = 0; const acc = new Float64Array(dim);
    for (let o = -r; o <= r; o++) {
      const j = i + o;
      if (j < 0 || j >= n) continue;
      const wt = w[Math.abs(o)]; W += wt;
      for (let d = 0; d < dim; d++) acc[d] += wt * arr[j * dim + d];
    }
    for (let d = 0; d < dim; d++) out[i * dim + d] = acc[d] / W;
  }
  return out;
}

export function buildTrack(A) {
  const keys = flightKeys(A), P = padded(keys.map((k) => k.p)), L = padded(keys.map((k) => k.a));
  const pace = keys.map((k) => k.pace || 1), M = m2t;
  // the dense curve, its length so far, and its pace eased across each stretch by the share of the stretch's length
  const pts = [keys[0].p], looks = [keys[0].a], along = [0], paces = [pace[0]];
  for (let i = 0; i < keys.length - 1; i++) {
    const seg = [], lk = [], len = [0];
    for (let q = 1; q <= SUB; q++) {
      const u = q / SUB, p = crc(P[i], P[i + 1], P[i + 2], P[i + 3], u), prev = seg[q - 2] || keys[i].p;
      seg.push(p); lk.push(cru(L[i], L[i + 1], L[i + 2], L[i + 3], u));
      len.push(len[q - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]));
    }
    const S = len[SUB] || 1e-9, s0 = along[along.length - 1];
    for (let q = 1; q <= SUB; q++) { pts.push(seg[q - 1]); looks.push(lk[q - 1]); along.push(s0 + len[q]); paces.push(lerp(pace[i], pace[i + 1], ss(0, 1, len[q] / S))); }
  }
  // the pace spread along the way, so it slows into a corner and picks up after it rather than braking at the key
  const sig = M(PACE_M), sp = paces.map((_, i) => {
    let W = 0, acc = 0;
    for (let j = i; j >= 0 && along[i] - along[j] < 3 * sig; j--) { const w = Math.exp(-0.5 * ((along[i] - along[j]) / sig) ** 2); W += w; acc += w * paces[j]; }
    for (let j = i + 1; j < paces.length && along[j] - along[i] < 3 * sig; j++) { const w = Math.exp(-0.5 * ((along[j] - along[i]) / sig) ** 2); W += w; acc += w * paces[j]; }
    return acc / W;
  });
  // time along it: the speed eases up from nothing over RAMP_M (as sqrt(x(2 - x)), so a steady push that levels off),
  // then holds, divided by the pace; scaled so the last key lands as the title goes
  const ramp = M(RAMP_M), tRel = [0];
  for (let j = 1; j < pts.length; j++) {
    const sm = 0.5 * (along[j] + along[j - 1]), x = Math.min(1, sm / ramp), v = Math.sqrt(x * (2 - x)) / (0.5 * (sp[j] + sp[j - 1]));
    tRel.push(tRel[j - 1] + (along[j] - along[j - 1]) / Math.max(v, 1e-6));
  }
  const span = FILM_LOGO.gone - FILM_FLY_AT, k = span / tRel[tRel.length - 1];
  // the samples, every TRACK_DT
  const n = Math.floor(span / TRACK_DT) + 1, p = new Float64Array(n * 3), a = new Float64Array(n * 3);
  for (let i = 0, j = 1; i < n; i++) {
    const tr = Math.min(i * TRACK_DT, span) / k;
    while (j < tRel.length - 1 && tRel[j] < tr) j++;
    const f = Math.max(0, Math.min(1, (tr - tRel[j - 1]) / ((tRel[j] - tRel[j - 1]) || 1)));
    for (let d = 0; d < 3; d++) { p[i * 3 + d] = lerp(pts[j - 1][d], pts[j][d], f); a[i * 3 + d] = lerp(looks[j - 1][d], looks[j][d], f); }
  }
  // the bank: into a turn by how hard it turns, from the curve's velocity and acceleration over the ground
  const roll = new Float64Array(n), mps = 1 / (M(1) * TRACK_DT);   // tiles per sample to metres a second
  for (let i = 1; i < n - 1; i++) {
    const vx = (p[(i + 1) * 3] - p[(i - 1) * 3]) / 2 * mps, vy = (p[(i + 1) * 3 + 1] - p[(i - 1) * 3 + 1]) / 2 * mps;
    const ax = (p[(i + 1) * 3] - 2 * p[i * 3] + p[(i - 1) * 3]) * mps / TRACK_DT, ay = (p[(i + 1) * 3 + 1] - 2 * p[i * 3 + 1] + p[(i - 1) * 3 + 1]) * mps / TRACK_DT;
    const sp = Math.hypot(vx, vy), lat = (vx * ay - vy * ax) / Math.max(sp, 6);
    roll[i] = Math.max(-BANK_MAX, Math.min(BANK_MAX, BANK_K * lat)) * ss(1, 6, sp);
  }
  return { n, p, a: smooth(a, n, LOOK_S), roll: smooth(roll, n, BANK_S), end: FILM_FLY_AT + span };
}

// the track's sample at t, read between samples by a Catmull-Rom so the motion has no corners
function readTrack(T, field, t, dim) {
  const f = Math.max(0, Math.min(T.n - 1, (t - FILM_FLY_AT) / TRACK_DT)), i = Math.min(T.n - 2, Math.floor(f)), u = f - i;
  const at = (j) => { const c = Math.max(0, Math.min(T.n - 1, j)); return Array.from({ length: dim }, (_, d) => T[field][c * dim + d]); };
  return cru(at(i - 1), at(i), at(i + 1), at(i + 2), u);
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
const TAKEOFF_S = 2.5;
const WHOOSH_HIGH_M = 240;             // how high the way home bends: over the tallest roofs between the last shot and the door
const HOLD_TO = 6;                     // seconds held tight before the camera starts backing out
function streetCam(A, t) {
  const M = m2t, P = filmPath(A, t), bx = P.x, by = P.y, fx = P.hx, fy = P.hy;
  const k = ss(HOLD_TO, FILM_FLY_AT, t), back = M(lerp(2.2, 13, k)), up = M(lerp(1.55, 5, k * k));
  // a little off to one side, swinging slowly across, so the door and the street behind you both get seen
  const side = M(lerp(0.7, -2.5, k)), rx = -fy, ry = fx;
  return { p: [bx + fx * back + rx * side, by + fy * back + ry * side, up], a: [bx, by, M(1.45 + 0.2 * k)], body: [bx, by, Math.atan2(fy, fx)] };
}

// THE POSE AT t. A is { dx, dy (the door, tiles), fx, fy (the way out, a unit vector), cx, cy (the region's middle),
// eye (your eye's height over the ground, tiles) }. Returns { p, a, roll, body, logo, done }: the camera, what it looks
// at, its bank (radians), where you're drawn (null once the camera's left you), the title's 0..1, and true when it's over.
export function filmPose(A, t) {
  if (t >= FILM_LEN) return { done: true };
  const logo = ss(FILM_LOGO.in, FILM_LOGO.full, t) * (1 - ss(FILM_LOGO.out, FILM_LOGO.gone, t));
  const S = streetCam(A, t);
  if (t <= FILM_FLY_AT) return { p: S.p, a: S.a, roll: 0, body: S.body, logo };
  const T = A.track || (A.track = buildTrack(A));
  let p, a, roll = 0;
  if (t <= T.end) {
    p = readTrack(T, 'p', t, 3); a = readTrack(T, 'a', t, 3); roll = readTrack(T, 'roll', t, 1)[0];
    // TAKE-OFF: the track starts where the street camera stopped, at rest; its look is eased in from yours over TAKEOFF_S
    const k = ss(FILM_FLY_AT, FILM_FLY_AT + TAKEOFF_S, t);
    if (k < 1) { a = a.map((v, j) => lerp(S.a[j], v, k)); roll *= k; }
  }
  else {
    // THE WHOOSH: from the high shot back to your own eyes at the door, fast and eased in, looking out the way you came
    const last = { p: readTrack(T, 'p', T.end, 3), a: readTrack(T, 'a', T.end, 3) };
    const u = ss(T.end, FILM_LEN, t), e = u * u;
    const home = [A.dx, A.dy, A.eye], look = [A.dx + A.fx * m2t(30), A.dy + A.fy * m2t(30), A.eye];
    // curved in high over the roofs to the street in front of the door and down it, or it came down through the
    // building's own roof, and from the south-west through the Solenne on the way
    const high = [A.dx + A.fx * m2t(40), A.dy + A.fy * m2t(40), m2t(WHOOSH_HIGH_M)];
    const over = [A.dx + A.fx * m2t(26), A.dy + A.fy * m2t(26), m2t(45)];
    const v = 1 - e;
    p = [0, 1, 2].map((j) => v * v * v * last.p[j] + 3 * v * v * e * high[j] + 3 * v * e * e * over[j] + e * e * e * home[j]);
    a = [0, 1, 2].map((j) => lerp(last.a[j], look[j], ss(0, 0.6, u)));
  }
  // the street keeps drawing you all through the flight, so you never vanish while you're still in the frame: you
  // just get small. Only the cut back to your eyes at the door drops you, or you'd be stood down the street from yourself.
  return { p, a, roll, body: t <= T.end ? S.body : null, logo };
}

// yaw (degrees, 0 = north, as the free camera's) and pitch (radians) from p looking at a
export function filmAim(p, a) {
  const dx = a[0] - p[0], dy = a[1] - p[1], dz = a[2] - p[2];
  return { yaw: Math.atan2(dx, -dy) * 180 / Math.PI, pitch: Math.atan2(dz, Math.hypot(dx, dy) || 1e-6) };
}
