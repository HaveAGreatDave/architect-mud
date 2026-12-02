// GL CORE · CURTAIN GLASS, AS GLSL (RENDER_TUNE.glCurtain).
//
// A tower's curtain wall drawn per pixel instead of read off a 16 by 32 atlas tile: the pane grid
// (mullions, the transom, the slab cover and the spandrel band under each floor's vision glass) laid
// out from the face's own edges and the ruler's storey, every pane a slightly different sheet (its
// own tilt, bow, tint and reflectance, so the sky and the skyline break up pane by pane, as they do
// on a real facade), and an office behind each vision pane, found by a ray through the glass
// (interior mapping: the ray is intersected with the room's floor, ceiling, side and back walls in
// the pane's own frame). A floor's lights come on by zone, warm or cool by the zone, and blinds are
// down here and there. It's what the city shader takes for any solid face of the glass family:
// boxes in a `GLASS_WALL` palette and the Halcyon drums (`hfGlass`), which had no grid at all.
//
// ⚠ ONE CALL SITE. It's a big function, and a big function inlined at several call sites once took
// the D3D shader compiler (and every GL view with it) down: see glass-notes.md. Call it once, from
// the city's fragment shader, and take every answer from its out parameters.
//
// ⚠ NO DERIVATIVES INSIDE. It runs behind a per-fragment branch, so dFdx/fwidth in here would be
// taken across lanes that didn't run (the sunShadow note in gl/context.js). The caller hands in the
// world position's derivatives, which it takes at the top of main(), and the footprint is worked
// out from them.
//
// What comes back:
//   glass  1 on glass (vision or spandrel), 0 on the frame, filtered across the pixel
//   spand  1 on the spandrel band (opaque glass, nothing behind it)
//   alb    the albedo in display values: the dark body of the glass, or the frame's metal
//   (nb going in is how dark it is, 0 day to 1 night)
//   tilt   a small lean for the normal (zero on the frame and far away)
//   emit   what's behind the vision glass, in display values, already through the glass's tint
//   refl   a multiplier on the glass's reflectance, pane by pane
//   lod    0 up close, 1 where a pane is under about a pixel and everything is its average

// The facade's units, in metres, against the ruler in shared/world-scale.js.
//   PANE_M      the target pane width; a face is cut into whole panes of about this
//   MULL_M      the mullion's visible width; TRANS_M the transom's, SLAB_M the slab cover's
//   SPAND       the spandrel's share of a storey (the floor slab and the ceiling void behind it)
//   ROOM_M      how deep the office behind a pane is
export const CURTAIN_UNITS = { PANE_M: 1.55, MULL_M: 0.075, TRANS_M: 0.06, SLAB_M: 0.16, SPAND: 0.27, ROOM_M: 4.2 };

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

export function curtainGlsl(tileM, storeyTiles) {
  const U = CURTAIN_UNITS;
  return `
// ── CURTAIN GLASS (gl/core/glsl/curtain.js) ──
const float CW_TILE_M = ${f(tileM)};
const float CW_STOREY = ${f(storeyTiles)};
float cwHash(vec3 p) {
  // a cheap hash with a finaliser, so neighbouring panes don't cluster (FNV alone does)
  uvec3 q = uvec3(ivec3(floor(p)) + ivec3(32768));
  uint h = q.x * 0x27d4eb2du ^ q.y * 0x165667b1u ^ q.z * 0x9e3779b1u;
  h ^= h >> 16; h *= 0x85ebca6bu; h ^= h >> 13; h *= 0xc2b2ae35u; h ^= h >> 16;
  return float(h) * (1.0 / 4294967296.0);
}
// A line of half-width w at d = 0, box-filtered over a footprint fw, and fading to its average
// coverage (2w over a unit pitch) as the footprint passes the pitch, so a far grid is a tone, not moire.
float cwLine(float d, float w, float fw) {
  float c = clamp((w - d) / max(fw, 1e-4) + 0.5, 0.0, 1.0);
  return mix(c, 2.0 * w, smoothstep(0.25, 0.9, fw));
}
void curtainAt(vec3 wp, vec3 wo, vec3 n0, vec3 T, vec3 B, vec3 V, vec4 edge, vec3 dX, vec3 dY,
               vec3 tint, float nb, float litFrac, float power,
               out float glass, out float spand, out vec3 alb, out vec3 tilt, out vec3 emit, out float refl, out float lod) {
  // ── WHERE ON THE FACE ──
  // Across: the distance from the face's own left edge when it has one (a rectangle, from faceEdges
  // in world.js), so a mullion lands on every corner and the face holds whole panes; otherwise (a
  // tapered drum facet) the world position along the face, at the target pitch.
  bool hasEdge = edge.x < 1e5;
  float faceW = edge.x + edge.y;
  float target = ${f(U.PANE_M)} / CW_TILE_M;
  float ncol = hasEdge ? max(1.0, floor(faceW / target + 0.5)) : 0.0;
  float pw = hasEdge ? faceW / ncol : target;
  float u = hasEdge ? edge.x : dot(wo, T);
  float cu = u / pw, cz = wp.z / CW_STOREY;
  float ci = floor(cu), fi = floor(cz), fu = cu - ci, fz = cz - fi;
  // The footprint of a pixel in panes across and storeys up.
  float du = max(length(vec2(dot(dX, T), dot(dY, T))) / pw, 1e-5);
  float dz = max(length(vec2(dX.z, dY.z)) / CW_STOREY, 1e-5);
  lod = smoothstep(0.3, 1.1, max(du, dz * 2.5));
  // The face's seed: its corner in the world (wo is world-stable), rounded to a sixteenth of a tile.
  vec3 corner = hasEdge ? wo - T * edge.x : vec3(wo.xy - T.xy * u, 0.0);
  float seed = cwHash(vec3(floor(corner.xy * 16.0), 7.0)) * 997.0;
  // ── THE FRAME ──
  float pwM = pw * CW_TILE_M, stM = CW_STOREY * CW_TILE_M;
  float mull = cwLine(min(fu, 1.0 - fu), 0.5 * ${f(U.MULL_M)} / pwM, du);
  float sp = ${f(U.SPAND)};
  // the slab cover at the floor line, the transom over the spandrel, and the head at the ceiling
  float slab = cwLine(min(fz, 1.0 - fz), 0.5 * ${f(U.SLAB_M)} / stM, dz);
  float trans = cwLine(abs(fz - sp), 0.5 * ${f(U.TRANS_M)} / stM, dz);
  float frame = clamp(max(mull, max(slab, trans)), 0.0, 1.0);
  glass = 1.0 - frame;
  spand = mix(clamp((sp - fz) / max(dz, 1e-4) + 0.5, 0.0, 1.0), sp, smoothstep(0.25, 0.9, dz));
  // ── THE PANE ──
  vec3 pid = vec3(ci, fi, seed);
  float h1 = cwHash(pid * vec3(1.0, 1.0, 1.0) + vec3(11.0, 0.0, 0.0));
  float h2 = cwHash(pid + vec3(0.0, 23.0, 5.0));
  float h3 = cwHash(pid + vec3(41.0, 3.0, 17.0));
  // A sheet is set a fraction of a degree off true, and bows a little in its frame (heat-strengthened
  // glass is never flat), which is what breaks one reflection into a pane-by-pane mosaic.
  float vz = clamp((fz - sp) / (1.0 - sp), 0.0, 1.0);
  float bowU = (fu - 0.5) * 2.0, bowV = (spand > 0.5 ? (fz / sp) - 0.5 : vz - 0.5) * 2.0;
  vec3 tl = T * ((h1 - 0.5) * 0.045 + bowU * 0.018) + B * ((h2 - 0.5) * 0.035 + bowV * 0.022);
  tilt = tl * glass * (1.0 - lod);
  refl = mix(0.66 + 0.62 * h3 * h3, 0.86, lod) * mix(1.0, 1.25, spand);
  // The glass's own hue, at peak 1, from the palette (or the drum's ramp): a blue tower stays blue,
  // the Solenne's champagne stays warm.
  vec3 hue = tint / max(max(tint.r, max(tint.g, tint.b)), 0.05);
  float pv = mix(0.88 + 0.24 * h2, 1.0, lod);
  vec3 body = hue * (0.085 * pv) + 0.012;
  // A spandrel is back-painted, the same glass over a dark panel, a shade flatter than the vision glass.
  body = mix(body, hue * 0.055 + 0.02, spand);
  // The frame: anodised metal in the glass's temperature, pale for cold glass and bronze for warm.
  vec3 metal = mix(vec3(0.34, 0.36, 0.39), hue * 0.36 + 0.05, 0.45);
  alb = mix(body, metal, frame);
  // ── THE OFFICE BEHIND IT ──
  // Lights by zone: a floor is lit in runs of four panes, the way an open-plan floor is switched,
  // and a zone is warm, neutral or cool fluorescent by its own hash.
  float zone = floor(ci / 4.0);
  float hz = cwHash(vec3(zone, fi, seed + 3.0));
  float hk = cwHash(vec3(zone, fi, seed + 9.0));
  float lit = step(hz, litFrac) * power;
  vec3 lc = hk < 0.45 ? vec3(1.0, 0.74, 0.46) : hk < 0.8 ? vec3(1.0, 0.87, 0.68) : vec3(0.80, 0.91, 1.0);
  float lv = 0.55 + 0.35 * cwHash(vec3(zone, fi, seed + 21.0));
  // The ray through the glass, in the pane's frame (x across, y up, z into the building).
  vec3 d = vec3(dot(-V, T), dot(-V, B), max(dot(V, n0), 0.05));
  // By day the office is lit but the street is far brighter, so what shows through is a share of it;
  // from dusk it's the brightest thing on the facade. 'nb' here is how dark it is, not the dusk blend.
  float dayK = mix(0.28, 1.0, smoothstep(0.15, 0.55, nb));
  vec3 room = vec3(0.0);
  // ⚠ ONLY WHILE A PANE IS BIGGER THAN ABOUT A PIXEL. Past that the room below is replaced by its average
  // anyway, and from the air that's most of the glass in the frame, so the ray isn't traced at all.
  if (lod < 0.999) {
    // In metres.
    float W = pwM, H = stM * (1.0 - sp), D = ${f(U.ROOM_M)};
    vec3 p = vec3(fu * W, vz * H, 0.0);
    float tx = d.x > 0.0 ? (W - p.x) / max(d.x, 1e-4) : p.x / max(-d.x, 1e-4);
    float ty = d.y > 0.0 ? (H - p.y) / max(d.y, 1e-4) : p.y / max(-d.y, 1e-4);
    float tz = D / d.z;
    float t = min(tx, min(ty, tz));
    vec3 hp = p + d * t;
    float depth = clamp(hp.z / D, 0.0, 1.0);
    // What the ray lands on: a ceiling with its rows of fittings, a floor, a desk line on the walls,
    // a back wall, and the side walls a shade darker.
    float isC = step(ty, t + 1e-4) * step(0.0, d.y), isF = step(ty, t + 1e-4) * step(d.y, 0.0);
    float isS = step(tx, t + 1e-4) * (1.0 - isC - isF);
    float fit = smoothstep(0.30, 0.22, abs(fract(hp.z / 1.8 + 0.25) - 0.5));
    float ceilV = 0.75 + 0.9 * fit;
    float wallV = mix(0.62, 0.40, step(hp.y, 0.78)) * (1.0 - 0.22 * isS);
    float roomV = isC > 0.5 ? ceilV : isF > 0.5 ? 0.36 : wallV;
    roomV *= 1.0 - 0.35 * depth;
    // A blind lowered from the head: lit, it glows flat at the glass; dark, it's a pale grey sheet.
    float hb = cwHash(pid + vec3(5.0, 61.0, 2.0));
    float blind = step(hb, 0.28) * step(1.0 - (0.25 + 0.75 * fract(hb * 13.7)), vz);
    vec3 litRoom = lc * lv * 1.25 * mix(roomV, 0.62, blind) * dayK;
    // By day an unlit office is a dim box behind the glass; at night it's black.
    vec3 darkRoom = vec3(0.05, 0.055, 0.06) * mix(roomV, 0.9, blind) * (1.0 - nb);
    room = mix(darkRoom, litRoom, lit);
  }
  // ⚠ TWO DISTANCES, NOT ONE. Past about a pixel a pane, the room's detail is noise and goes to the
  // average room of its own state, lit or dark; but a zone is four panes by a storey, so the lit floors
  // still read from much further off, and they're what a tower is at night. Only past about a pixel a
  // zone does the facade become one tone: a lit share of an average room.
  vec3 zoneRoom = mix(vec3(0.05, 0.055, 0.06) * 0.5 * (1.0 - nb), lc * lv * 1.25 * 0.62 * dayK, lit);
  room = mix(room, zoneRoom, lod);
  float lodZ = smoothstep(0.3, 1.1, max(du * 0.25, dz * 1.2));
  vec3 avgRoom = mix(vec3(0.025) * (1.0 - nb), vec3(1.0, 0.84, 0.62) * 0.78 * dayK * power, litFrac * power);
  room = mix(room, avgRoom, lodZ);
  // Through tinted glass, and only through the vision glass.
  // ⚠ AND FADED AT GRAZING, where the office would be a long smear of side wall: what a real pane shows
  // there is the reflection, which the caller already weights by (1 - F).
  emit = room * mix(vec3(1.0), hue, 0.30) * 0.9 * glass * (1.0 - spand) * smoothstep(0.06, 0.32, d.z);
}
`;
}
