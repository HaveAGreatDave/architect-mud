// THE SHORE: how far a point is from the waterline, what the shore is made of, and when a wave gets
// there (docs/reference/glass-notes.md "The shore").
//
// The depth plane (windshield.js seabedDepthBytes) carries two more numbers for this, so nothing new
// is uploaded: blue is the distance out from the waterline in tiles, and alpha is the kind of shore,
// 0 mud (a marsh), 0.5 sand and earth, 1 rock. A quay isn't a kind: green already says where paving is.
//
// The waves of the last few tiles take their time from that distance and not from where they are in
// the world, so they come in square to whatever shore is in front of them and reach it together. It's
// the distance-field shoreline of NVIDIA's and Gaijin's naval work (Tcheblokov, CGDC 2015).
//
// ⚠ THE FLOOR AND THE SEA BOTH READ 'shorePhase', and shore-kit.js reads its JS twin below for the
// spray. The foam line runs in on the water and up the sand as one wave because there's one clock.
//
// ⚠ 0.72 rad/s IS FOUR TIMES THE LONG SWELL'S 0.18 and a multiple of 0.01, so the wash keeps step with
// the sea and wraps with seaClock: exactly 72 waves to a wrap, which is why the wave number is taken
// modulo 72 before it's hashed.
export const SHORE_W = 0.72, SHORE_WRAP = 72;
export const SHORE_D0 = 1, SHORE_DQ = 20;   // blue = (tiles out + SHORE_D0) * SHORE_DQ, in bytes

export const SHORE_GLSL = `
const float SHORE_TAU = 6.2831853;
// The wash's clock at world point aw, in waves. It wanders along the shore, so a beach is reached in
// bays and not all along its length at once.
float shorePhase(vec2 aw, float t) {
  return (t * ${SHORE_W.toFixed(2)} + 1.7 * sin(aw.x * 0.31 + aw.y * 0.17 + 1.3) + 1.3 * sin(aw.y * 0.43 - aw.x * 0.11)) / SHORE_TAU;
}
// How far a wave still has to run from d tiles out, in waves: they bunch up as the water shoals.
float shoreLag(float d) { return 1.25 * (sqrt(max(d, 0.0) + 0.04) - 0.2); }
// Each wave's own size, 0.5 to 1: every fourth is the swell's, and runs furthest.
float shoreSize(float n) {
  float m = mod(n, ${SHORE_WRAP}.0);
  return 0.5 + 0.3 * fract(sin(m * 12.9898 + 4.1) * 43758.5453) + (mod(m, 4.0) < 0.5 ? 0.2 : 0.0);
}
// How far up the shore the wash runs, in tiles: a hand's breadth of lapping on a calm harbour, ten
// metres of sand in a gale. Mud is flat and takes the way off it; rock is steep and stops it.
float shoreReach(float roll, float shelter, float kind) {
  float r = 0.10 + 2.6 * clamp(roll * 1.6, 0.0, 0.1);
  return r * mix(0.45, 1.0, shelter) * mix(0.4, 1.0, smoothstep(0.05, 0.4, kind)) * mix(1.0, 0.5, smoothstep(0.6, 0.95, kind));
}
`;

// The wash over the land, for the floor. x is how far up the shore a point is, in tiles, already
// roughened by the caller so the edge isn't ruled; R the reach.
//
// A wave arrives, runs up fast and drains back slowly, x = R sin(pi u^0.6), and is gone by the time
// the next one lands. That curve is solved for the moment it left any point, so how long ago a bit of
// sand was under water is worked out and never stored.
export const SHORE_WASH_GLSL = `
struct Wash { float sheet; float front; float lace; float film; float strand; };
Wash shoreWash(float x, float ph, float R) {
  Wash w = Wash(0.0, 0.0, 0.0, 0.0, 0.0);
  float n0 = floor(ph);
  for (int j = 0; j < 3; j++) {
    float u = ph - n0 + float(j), top = R * shoreSize(n0 - float(j));
    float y = x / top;
    if (j == 0) {
      float run = sin(3.14159 * pow(u, 0.6)), at = top * run;
      float up = 1.0 - smoothstep(0.26, 0.40, u);         // still running up
      w.sheet = smoothstep(0.0, 0.03 + 0.25 * R, at - x) * (0.45 + 0.55 * run);
      // The front: a bright roll of foam on the way up that thins to a line as it stalls.
      float wd = mix(0.012, 0.045 + 0.10 * R, up);
      w.front = smoothstep(-0.006, 0.004, at - x) * (1.0 - smoothstep(0.35 * wd, wd, at - x)) * mix(0.55, 1.0, up);
      w.lace = step(x, at) * (1.0 - smoothstep(0.25, 0.95, u));
    }
    // How long since this wave left the point, in waves; the water sinks in within a second or two.
    if (y < 1.0) {
      float gone = u - pow(1.0 - asin(clamp(y, 0.0, 1.0)) / 3.14159, 1.6667);
      if (gone > 0.0) w.film = max(w.film, exp(-gone * 3.2));
    }
    // What it left at its furthest: a thin torn line of spent foam, until the next one takes it.
    if (float(j) + 0.3 < u) w.strand = max(w.strand, (1.0 - smoothstep(0.004, 0.014, abs(x - top))) * exp(-(u - 0.3) * 0.9));
  }
  return w;
}
`;

// The clock again in JS, for the spray thrown up at rocks. scripts/shapes/shore.mjs holds the two together.
export function shorePhaseAt(x, y, t) {
  return (t * SHORE_W + 1.7 * Math.sin(x * 0.31 + y * 0.17 + 1.3) + 1.3 * Math.sin(y * 0.43 - x * 0.11)) / 6.2831853;
}
