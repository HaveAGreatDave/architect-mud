// The ground layer: road, paint, headlight pool (additive), building shadows (translucent) and
// cliff massifs, each a coloured polygon. A massif is coloured per frame, so it can't be mesh.
// ⚠ Depth-write on, unlike the other layers: a building hides the road and the road hides the floor.
// A replayed road tile arrives as a block written once and, with groundKeep, kept on the GPU; the rest
// is streamed every frame. See docs/reference/glass-notes.md#ground-buffer-caching-groundgpu-groundkeep
import { handCaptureId, handCapture } from './stream-tape.js';
import { viewProjMatrix, mat4f } from './camera.js';
import { makeVertexStream } from './stream.js';
import { createArena } from './retain.js';
import { HEIGHT_FOG_GLSL, LIGHT_SHAFT_GLSL } from './fog.js';
import { declareProgram, layerProgram } from './programs.js';
import { lampGlsl, LAMP_GROUND_UNIFORMS, bindLampGround } from './lamp-ground.js';
import { linearOut, applyLinOut, LIN, LIN_IN_GLSL } from './colour.js';
import { PROP_SHADOW_GLSL, PROP_SHADOW_UNIFORMS, bindPropShadow } from './propshadow.js';
import { FIG_SHADOW_GLSL, FIG_SHADOW_UNIFORMS, bindFigShadow } from './figshadow.js';
import { GROUND_HEIGHT_GLSL, bindGroundHeight, uploadGroundHeight } from './ground-height.js';
import { CLIFF_ROCK_GLSL } from './cliff-rock.js';
import { ASH_COVER_GLSL } from './ash-cover.js';
import { REFL_REPROJ_GLSL, bindReflReproj } from './mirror.js';
import { LAMP_SHADOW_GLSL, LAMP_SHADOW_UNIFORMS, bindLampShadow } from './lampshadow.js';
import { CLOUD_SHADOW_GLSL, CLOUD_SHADOW_UNIFORMS, bindCloudShadow } from './cloudshadow.js';
import { LIGHTGRID_TUNE, LIGHTGRID_GLSL, LIGHTGRID_UNIFORMS, createLightGridTextures, bindNoLightGrid, makeGroundGrid, buildGroundGrid } from './lightgrid.js';

const STRIDE = 14;  // pos3, colour3, alpha1, road1, lat1, kerb1, tile2, kerbN2
// A vertex with no tile of its own (tile.x at this) is drawn at the alpha it carries.
const NO_TILE = 1e9;
// One ground vertex into `d` at `o`, the `i`th corner of its quad; returns the next offset.
// How far a rock vertex's aRoad drops for a full cover of ash (gl/ash-cover.js). Under 0.75, or a wall reads as scree.
const ROCK_ASH = 0.6;
function putGround(d, o, v, i, cs, r, g, b, as, qa, rdw, lats, kb) {
  const k = cs && cs[i];
  d[o] = v[0]; d[o + 1] = v[1]; d[o + 2] = v[2];
  d[o + 3] = k ? k[0] / 255 : r; d[o + 4] = k ? k[1] / 255 : g; d[o + 5] = k ? k[2] / 255 : b;
  d[o + 6] = as ? as[i] : qa; d[o + 7] = rdw;
  d[o + 8] = lats ? lats[i] : 0; d[o + 9] = kb;
  d[o + 10] = NO_TILE; d[o + 11] = 0; d[o + 12] = 0; d[o + 13] = 0;
  return o + STRIDE;
}
// ── A REPLAYED ROAD TILE, WRITTEN ONCE (RENDER_TUNE.groundGPU) ──────────────────────────────────
//
// windshield.js hands a cached tile over as one block: its records, each one's alpha as a ratio to
// the tile's, and the tile's place in the window. What the CPU used to rewrite every frame (the far
// fade from the tile centre's distance, and each kerb line's half-width) is the vertex shader's now,
// from the list's `gt`, so the block's floats are the same every frame and are built here once, on the
// block object, one array per draw range. A kerb vertex sits on its line and carries the unit normal
// times its side; the shader moves it out by the half-width. A record with per-vertex alpha (`as`)
// was never faded by the tile on the CPU either, so it carries no tile.
function rangeOf(q) { return q.add ? 2 : q.over ? 3 : q.paint ? 1 : 0; }
function blockFloats(B) {
  if (B._f) return B._f;
  const parts = [[], [], [], []], counts = [0, 0, 0, 0];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < B.recs.length; i++) {
    const r = B.recs[i], k = r.edge ? 1 : rangeOf(r);
    const p = r.edge ? [[r.edge[0], r.edge[1], ROAD_EPS], [r.edge[2], r.edge[3], ROAD_EPS], [r.edge[2], r.edge[3], ROAD_EPS], [r.edge[0], r.edge[1], ROAD_EPS]] : r.p;
    parts[k].push({ r, p, i });
    counts[k] += (p.length - 2) * 3;
    for (const v of p) { if (v[0] < x0) x0 = v[0]; if (v[0] > x1) x1 = v[0]; if (v[1] < y0) y0 = v[1]; if (v[1] > y1) y1 = v[1]; }
  }
  const f = counts.map((n) => new Float32Array(n * STRIDE));
  for (let k = 0; k < 4; k++) {
    const d = f[k];
    let o = 0;
    for (const { r, p, i } of parts[k]) {
      const c = r.rgb, cs = r.rgbs, as = r.as;
      const cr = c ? c[0] / 255 : 0, cg = c ? c[1] / 255 : 0, cb = c ? c[2] / 255 : 0;
      const a = B.ratio[i], rdw = r.road === 2 ? 2 : r.road ? 1 : 0, lats = r.edge ? null : r.lat, kb = r.edge || r.kerb == null ? 0 : r.kerb;
      let nx = 0, ny = 0;
      if (r.edge) { const E = r.edge, ex = E[2] - E[0], ey = E[3] - E[1], L = Math.hypot(ex, ey) || 1; nx = -ey / L; ny = ex / L; }
      const put = (j) => {
        o = putGround(d, o, p[j], j, r.edge ? null : cs, cr, cg, cb, r.edge ? null : as, a, rdw, lats, kb);
        if (!as || r.edge) { d[o - 4] = B.gx; d[o - 3] = B.gy; }
        // Corners 0 and 1 are on the + side of the line, 2 and 3 on the − side (windshield.js's kerb quad).
        if (r.edge) { const sg = j < 2 ? 1 : -1; d[o - 2] = nx * sg; d[o - 1] = ny * sg; }
      };
      for (let j = 1; j + 1 < p.length; j++) { put(0); put(j); put(j + 1); }
    }
  }
  // The bounds a kerb can reach at its widest (0.05), for the light grid's extent.
  B._f = { f, n: counts, bb: [x0 - 0.05, y0 - 0.05, x1 + 0.05, y1 + 0.05] };
  return B._f;
}
// The ROAD_EPS of windshield.js: a kerb line lies on the road a hair above the floor.
const ROAD_EPS = 0.002;
// ⚠ These four must match the shader's MAX_WET, MAX_TRACK, MAX_LID and MAX_POOL; the GLSL
// copies can't be read from here, and a mismatch silently drops or overruns array entries.
const MAX_WET = 6;
const MAX_TRACK_PTS = 40;
const MAX_LID_N = 12;
const MAX_POOL = 32;
const POOL_P = new Float32Array(MAX_POOL * 3);
const POOL_C = new Float32Array(MAX_POOL * 3);
const WET_P = new Float32Array(MAX_WET * 3);
const WET_C = new Float32Array(MAX_WET * 3);
const WET_R = new Float32Array(MAX_WET);
const EMPTY_WET = [];
// Snow at noon under a clear sky, for a caller that hands no `snowCol`.
const SNOW_DAY = [0.90, 0.93, 0.98];

const VERT = `#version 300 es
in vec3 aPos;
in vec3 aColor;
in float aAlpha;
in float aRoad;          // 1 on the carriageway, 0 on an apron, a forecourt or a verge, -1 on a massif's rock, -2 on its scree, each less up to ROCK_ASH for the ash on it
// ── WHERE THIS POINT SITS ACROSS THE CARRIAGEWAY ──────────────────────────────────────────────
//
// A road is not a flat plane with water thrown at it. It is built with a CROWN and a crossfall of
// about two and a half per cent either side, precisely so that water does NOT stand on it: the
// camber delivers everything to the channel against the kerb, and the channel carries it to a
// gully. So where water is actually found on a road is not a random question. It is the gutter
// line, the wheel ruts traffic has worn into the travelled way, and whatever sags between one
// gully and the next.
//
// 'aLat' is tiles from the crown, signed. 'aKerb' is where the kerb is, in the same units. Both
// are LINEAR in position along a straight carriageway, so interpolating them across a quad is
// exact rather than an approximation.
//
// ⚠ 'aKerb' 0 MEANS THERE IS NO CROSS-SECTION HERE, and that is an answer rather than missing
// data: a junction is where two crossfalls meet and neither wins, which is exactly why
// intersections are the classic ponding location. An apron, a forecourt and a depot hardstand
// have no camber to speak of either. All of them fall back to the isotropic field, which is the
// right shape for a surface with no drainage direction.
in float aLat;
in float aKerb;
// A replayed road tile's centre in the window and a kerb vertex's outward normal (see blockFloats).
in vec2 aTile;
in vec2 aKerbN;
uniform vec4 uGT;   // the camera's place in the window (ox, oy) and the heading (sinh, cosh)
uniform vec3 uGF;   // the draw distance, worldBlend, and the kerb's width per tile of distance
uniform mat4 uViewProj;
uniform float uFogNear;
uniform float uFogFar;
uniform float uFogAmt;
uniform float uHazeNear;
uniform float uHazeFar;
// The relief's height (RENDER_TUNE.groundZ), the GL floor's own texture data and window centre, so
// a road, its paint and a massif's foot stand on the same ground the floor's march meets.
uniform vec2 uGzWc;     // the window centre in world tiles
uniform float uGzOn;
${GROUND_HEIGHT_GLSL}
out vec3 vColor;
out float vFog;
out float vAlpha;
out float vRoad;
out float vLat;
out float vKerb;
out vec3 vWorld;   // the quad's own map-window position, for the wet reflections in the fragment shader
void main() {
  // The tile fade and kerb width windshield.js used to write into a replayed tile's records each
  // frame: f is the tile centre's forward distance, as drawGroundSurfaces measures it.
  vec3 pos = aPos;
  float tileA = 1.0;
  if (aTile.x < 1e8) {
    float f = (aTile.x - uGT.x) * uGT.z - (aTile.y - uGT.y) * uGT.w;
    tileA = uGF.y * clamp((uGF.x - f) / 6.0, 0.0, 1.0);
    pos.xy += aKerbN * clamp(uGF.z * max(f, 0.2), 0.004, 0.05);
  }
  // The ground's height (gl/ground-height.js): the road and its paint ride it by their own offset.
  if (uGzOn > 0.5) pos.z += groundHeight(pos.xy + uGzWc);
  vec4 clip = uViewProj * vec4(pos, 1.0);
  gl_Position = clip;
  vColor = aColor;
  vWorld = pos;
  float ff = clamp((clip.w - uFogNear) / max(1e-3, uFogFar - uFogNear), 0.0, 1.0);
  vFog = ff * ff * uFogAmt;
  // The far dissolve is the WINDOW's, exactly as the mass uses it — a truck asks for 15 tiles and
  // an aeroplane for 34, and the road has to end where the buildings do or it draws a hard diagonal
  // across the haze that nothing else in the frame agrees with.
  // ⚠ THE FADE IS THE 2-D PASS’S OWN, HANDED OVER — not re-derived here. drawGroundSurfaces
  // fades every tile by clamp((FAR - f) / 6) on top of worldBlend, and a shader that invented its
  // own curve would disagree with the road the cab is actually driving on. The haze uniforms stay
  // for a caller that has no alpha to give.
  vRoad = aRoad;
  vLat = aLat;
  vKerb = aKerb;
  vAlpha = aAlpha * tileA * (uHazeFar > uHazeNear ? 1.0 - smoothstep(uHazeNear, uHazeFar, clip.w) : 1.0);
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec3 vColor;
in float vFog;
in float vAlpha;
in float vRoad;
in float vLat;
in float vKerb;
in vec3 vWorld;
// ── THE HIGHWAY'S OWN SURFACE (RENDER_TUNE.roadDetail) ──────────────────────────────────────────
// Detail painted into a carriageway in WORLD tiles (vWorld + the window centre), so it holds still as
// the window recentres. Tarmac takes a mottle of old and new binder, a speckle of aggregate, the two
// wheel tracks polished darker down each lane, a net of fine cracks and the odd sealed seam; dirt
// takes grit, pebbles and its ruts' shadow. Which is which comes from the vertex colour: a grey
// surface is tarmac and a tan one dirt, so a stretch gone to dirt (corridor.js surfaceDirtAt) and a
// paved one beside it each get their own. It dies away with distance, where it would only shimmer.
uniform vec2 uRoadWc;
uniform float uRoadDetail;
float rdH(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float rdN(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(rdH(i), rdH(i + vec2(1, 0)), u.x), mix(rdH(i + vec2(0, 1)), rdH(i + vec2(1, 1)), u.x), u.y); }
float rdEdge(vec2 p) {   // 0 on a crack between cells, rising to 1 inside one
  vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)); float d = length(g + vec2(rdH(i + g), rdH(i + g + 17.3)) - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return d2 - d1;
}
vec3 roadDetail(vec3 c, vec2 w, float lat, float kerb, float px) {
  float fade = 1.0 - smoothstep(0.015, 0.09, px);   // px: tiles per pixel
  if (fade <= 0.0) return c;
  float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  float tar = 1.0 - smoothstep(0.05, 0.14, sat);
  float mott = rdN(w * 6.0) * 0.6 + rdN(w * 19.0) * 0.4;
  float speck = rdH(floor(w * 140.0));
  vec3 t = c * (0.86 + 0.26 * mott);
  t *= 1.0 + (speck > 0.93 ? 0.22 : speck < 0.05 ? -0.18 : 0.0) * fade;
  // The wheel tracks: two per lane, about a quarter and three quarters of the way across it.
  if (kerb > 0.01) {
    float u = (lat + kerb) / (2.0 * kerb);          // 0..1 across the carriageway
    float lanes = max(1.0, floor(kerb * 2.0 / 0.11 + 0.5));   // about 2 m a lane (0.11 tiles)
    float q = fract(u * lanes);
    float track = smoothstep(0.1, 0.0, abs(q - 0.27)) + smoothstep(0.1, 0.0, abs(q - 0.73));
    t *= 1.0 - 0.12 * track;
  }
  // Cracks: a net of thin lines, block cracking where the binder has aged, and a sealed seam now and then.
  float e = rdEdge(w * 2.6 + rdN(w * 4.0) * 0.6);
  float crack = (1.0 - smoothstep(0.0, 0.045, e)) * smoothstep(0.35, 0.65, rdN(w * 0.9 + 7.0));
  t *= 1.0 - 0.45 * crack;
  float seam = (1.0 - smoothstep(0.0, 0.08, e)) * step(0.82, rdN(w * 0.35 - 3.0));
  t = mix(t, c * 0.55, seam * 0.7);
  // Dirt: grit and pebbles, and a little darker where it's been churned.
  vec3 d = c * (0.82 + 0.3 * mott);
  float pebble = smoothstep(0.92, 0.97, rdH(floor(w * 90.0)));
  d = mix(d, c * 1.25, pebble * 0.6);
  d *= 0.92 + 0.16 * rdN(w * 45.0);
  return mix(c, mix(d, t, tar), fade * uRoadDetail);
}
${CLIFF_ROCK_GLSL}
${ASH_COVER_GLSL}
uniform vec4 uRock;   // toward the light, and how much of the rock's own detail a massif takes (RENDER_TUNE.cliffRock)
uniform vec3 uFog;
// ── THE SKY THE WATER IS LOOKING AT, AT BOTH ENDS ──────────────────────────────────────────────
//
// The reflection buffer holds the CITY and nothing else, so a puddle with no building over it
// falls back to a sky colour — and for a long time that colour was 'uFog' alone, one flat value.
// It is the right answer at a GRAZING angle and the wrong one straight down, which is most of the
// road: look steeply into water at your feet and what is above it is the ZENITH, several times
// deeper in blue at noon than the haze on the skyline. Flat, it reads as a tint somebody added
// rather than as water — the same complaint, and the same cause, as the environment term in the
// mass shader being taken off the normal instead of off the reflected ray.
//
// ⚠ BOTH ENDS ARE PASSED, RATHER THAN THE TOP ALONE OVER 'uFog'. The horizon end and the fog band
// happen to be the same colour today ('FOG_STATE' is 'sky.hor' dimmed for night), but only while
// the fog slider is up: at 'RENDER_TUNE.fog' 0 there is no band at all and 'uFog' falls back to a
// neutral grey, which would leave the gradient running from grey to a real sky. A look that
// changes when somebody moves the fog slider is the coupling worth spending a uniform to avoid.
uniform vec3 uSkyHor;
uniform vec3 uSkyTop;
// ── …AND THE SKY ITSELF, WHEN THERE IS ONE ─────────────────────────────────────────────────────
//
// The two colours above are the ends of a gradient, and a gradient is not what a puddle shows.
// This is the frame's OWN painted sky band — gradient, sun or moon, stars, the dome cloud, the
// distant ridge, the skyline — downscaled to a strip by windshield.js before the world pass runs.
// Sampled at this pixel's own column and at the row for the elevation the reflected ray leaves at,
// which is the same 'cosI · 0.86' the two-stop mix was already using. See the ⚠ at the capture.
uniform sampler2D uSky;
uniform float uSkyOn;

// ── WET TARMAC ─────────────────────────────────────────────────────────────────────────────────
//
// The city's own lights, lying on the road after rain — the one element every reference board for
// this work has in common. THIS pass and not the floor shader, for a reason worth keeping:
// GROUND_FULL draws every road and pavement tile as an opaque quad ON TOP of the floor, so a
// reflection put in the floor is painted over by exactly the surface it belongs on. Measured while
// finding that out: the floor owns 55.6% of a frame over bare ground and 17.9% over a paved street.
//
// ⚠ AND THE FRAME IS FREE HERE. These quads are recorded at their MAP-WINDOW tile, which is the
// same frame pickLights already shifts its lights into for the wall wash, so the positions go in
// untouched. In the floor shader that would have been a third frame and a conversion nothing could
// verify by reading.
//
// ⚠ THERE IS NO PAVED TEST, AND NONE IS NEEDED. Only road and pavement tiles emit ground quads at
// all — a frame over bare grass has zero of them — so the surface this draws on is already the
// surface it belongs on.
const int MAX_WET = 6;
// The nominal width of a lane, in tiles — the same figure the marking pass lays its lane lines on.
// Used to round a carriageway's half-width to a whole number of lanes, so the wheel tracks land
// where the lanes are. Shared with nothing, because the marking pass is in another file and
// another language; if that pitch ever changes, this is the number to change with it.
const float LANE_W = 0.5;uniform int   uNWet;
uniform vec3  uWetP[MAX_WET];   // light ground point xy + its height
uniform vec3  uWetC[MAX_WET];   // colour, 0-1
uniform float uWetR[MAX_WET];   // reach in tiles
uniform float uWet;             // how wet the ground is, 0-1
// ── AND THE LAMP LIGHTS THE GROUND IT STANDS OVER ──────────────────────────────────────────────
//
// How hard, 0 being the street exactly as it shipped. Reported as street lights reading as "a ball
// of bright light instead of spreading out a more gradual cone around their area", and the ball was
// the whole of what a lamp was: a 12/f-pixel sprite at the highest alpha in the city, over tarmac
// that took NOTHING from it. Every other thing a light does here is specular — the wet streak, the
// glint, the mirror — and all three are gated on water, so on a dry night a street lamp lit nothing
// at all and the only expression of it was the disc.
//
// ⚠ NOTHING NEW IS COLLECTED AND NOTHING IS AUTHORED. This is the SAME six lights the wet road
// already ranks and uploads, read a second way: those terms ask what the surface REFLECTS toward
// the eye, and this asks what lands on it. So a lit doorway spills onto its pavement and a neon
// sign lays a wash on the road under it for free, and there is no second list to keep in step.
//
// ⚠ IT IS NOT THE WALL WASH WITH THE NORMAL TURNED OVER, which is the thing this renderer has
// reverted five times (see LIGHT_TUNE.gain, parked at 0). That one flattened facades and drowned
// their own lettering, because a wall is the SUBJECT of the shot and a light across it competes
// with everything drawn on it. Tarmac is the one surface in a night city whose whole job is to
// carry the pool a lamp throws on it: there is nothing on a road for it to drown.
uniform float uPool;
const int MAX_POOL = 32;
uniform int   uNPool;
uniform vec3  uPoolP[MAX_POOL];   // the lamp's xy + its height, as uWetP
uniform vec3  uPoolC[MAX_POOL];
uniform float uNightDim;   // 1 - night * nightDark: the road's share of the dark, before the lights
// The night, 0 by day. ⚠ THE LIST ITSELF CARRIES NO NIGHT TERM — 'rgbRaw' is deliberately
// unweighted so a wet road goes on reflecting neon at four in the afternoon (see pickLights) — so
// without this a lamp would lay its pool on sunlit tarmac at noon, which is the pink-cast-at-midday
// bug the wall wash had, one surface over.
uniform float uNight;
// ── SNOW LYING ON THE STREET ───────────────────────────────────────────────────────────────────
//
// How deep it lies, 0-1 — see 'SNOW_NOW' in windshield.js. THIS pass and not the floor shader, for
// the reason stated at the top of the wet-tarmac block above and measured there: GROUND_FULL draws
// every road and pavement tile as an opaque quad ON TOP of the floor, so a city's snow painted into
// the floor is covered by exactly the surface it belongs on.
uniform float uSnow;
// What colour that snow comes out, 0-1: 'SNOW_COL' in windshield.js, the floor's own expression
// (near-white tinted toward the horizon, then dimmed by the hour and the moon). The verge and the
// scatter already read it, so road snow matches the snow on the grass beside the kerb.
// ⚠ IT CARRIES THE NIGHT, WHICH THE ROAD'S OWN COLOUR DOESN'T. The tarmac is a fixed #2b2f36 that
// only uNightDim darkens, and snow mixed in after that dim is the one surface on the street that
// skips it. It was a constant 0.9 white: at midnight that's about nine times the tarmac and three
// times the snow on the verge, so a snowy night turned every road in view into a lit white sheet.
uniform vec3 uSnowCol;
uniform vec3 uPrintLight;   // a boot print's light: toward it, and its rake (printLight in this file)

// ── WHEEL TRACKS CUT INTO IT ───────────────────────────────────────────────────────────────────
//
// Points of a path in the same window-relative tiles this shader already works in, collected on
// the CPU from the own ship and from every CONTACT with its wheels down — see the store in
// windshield.js. xy is the point, z is how far from buried it is (1 fresh, 0 gone), and w is 1
// when it joins the NEXT point and 0 when it is the last of a run.
//
// ⚠ ONE ARRAY, POINTS RATHER THAN SEGMENTS, AND THAT IS WHAT PAYS FOR THE FADE. A segment list
// would be a vec4 of two endpoints with nowhere left to put the burial, so the fade would need a
// second array and twice the uniform vectors. A polyline carries n-1 segments in n vec4s AND has
// a spare component per point, which the run-break flag then rides for nothing.
const int MAX_TRACK = 40;
uniform int   uNTrack;
uniform vec4  uTrack[MAX_TRACK];
uniform float uTrackHalf;   // half the wheel track: the two marks sit this far either side
uniform float uTrackW;      // half-width of ONE wheel mark
uniform vec4  uTrackBox;    // the whole path bounded, padded — see the reject below

// ── SEWER OPENINGS, STAMPED PER FRAGMENT ─────────────────────────────────────────────────────
//
// A manhole lid and a gully grating, drawn the way the wheel tracks are drawn: as a function of
// world position inside this shader, rather than as quads handed to a layer.
//
// ⚠ IT IS HERE ON ITS MERITS AND NOT AS A BUG FIX, WHICH IS A CORRECTION. It was written on the
// theory that an opening emitted as geometry never reached the near road, and that theory was a
// misreading of a measurement: a mark stamped one tile ahead lands just under the horizon,
// because from a seat 0.06 of a tile off the ground one tile ahead is halfway up the frame. The
// decal path and the ground-paint path were both putting it where it belonged.
//
// What this path really buys is composition. Stamped into the surface before the fog, a casting
// recedes into the haze, darkens when wet, holds water in its own collar and has snow scoured
// off it by a tyre, and not one of those terms has to know it exists. As geometry each is a
// separate argument with a separate place to go wrong.
//// ⚠ AND IT IS WHAT LETS A GULLY SIT WHERE A GULLY GOES. A gully belongs in the channel against
// the kerb, and where the kerb IS, is a thing only this shader knows: vKerb, per fragment. Every
// other route has to guess a side and is wrong half the time.
//
// xy is the opening centre in world tiles, z is its radius, and w is the KIND: 0 a round lid out
// in the carriageway, 1 a rectangular gully in the gutter.
const int MAX_LID = 12;
uniform int   uNLid;
uniform vec4  uLid[MAX_LID];
uniform vec4  uLidBox;      // every opening bounded, padded — the same reject the tracks use
uniform vec3  uLidFace;     // cast iron, darker and browner than the road around it
uniform vec3  uLidSlot;     // the hole, the only part of this that is really dark

// ── WHAT IS CAST INTO THE LID ────────────────────────────────────────────────────────────────
//
// The relief on a manhole cover, in the casting's OWN units: 'u' is the offset from its centre
// with 1 at the rim, so not one number below is a function of how big the lid is drawn and the
// same pattern reads at any radius. It answers a SIGNED shade — plus where a rib catches the
// light, minus where it loses it — because relief is a change of VALUE and not a change of
// colour, and giving it a palette entry of its own would make it a sticker.
//
// ⚠ EVERY RIB IS LIT FROM ONE DIRECTION AND THE SHAPE'S OWN GRADIENT DECIDES WHICH FLANK IS
// WHICH. Shading a rib by where it sits instead puts the highlight on the same side of every rib
// whichever way that rib runs, which is what makes a pattern read as printed on rather than cast
// in — and it is the whole difference this is here for.
//
// ⚠ AND IT CONSERVES INK AT RANGE, the rule trackCut and the gully bars both state. 'fu' is one
// pixel in these units, so every band widens as the lid recedes and the relief fades out
// together rather than breaking into crawling dots.
const vec2 LID_KEY_DIR = vec2(-0.55, 0.84);
float lidRib(float sd, float w, float fu, vec2 grad) {
  float m = 1.0 - smoothstep(w - fu, w + fu, abs(sd));
  return m * dot(normalize(grad + vec2(1e-5)), LID_KEY_DIR);
}
float lidRelief(vec2 u, float fu) {
  float ru = length(u);
  float e = 0.0;
  // The two rings: a plain border band round the outside, and a smaller one closing the field in
  // around the mark in the middle.
  e += lidRib(ru - 0.88, 0.040, fu, u) * 1.05;
  e += lidRib(ru - 0.46, 0.028, fu, u) * 0.85;
  // The field between them is a diamond chequer, which is what a cover carries so that a boot and
  // a tyre have something to hold on to.
  vec2 gq = vec2(u.x + u.y, u.x - u.y) / 0.135;
  vec2 fq = fract(gq) - 0.5;
  float cell = 1.0 - smoothstep(0.23, 0.39, max(abs(fq.x), abs(fq.y)));
  float band = (1.0 - smoothstep(0.84 - fu, 0.84 + fu, ru)) * smoothstep(0.48 - fu, 0.48 + fu, ru);
  e += (fq.x * 1.30 + fq.y * 0.95) * cell * band * 1.10;
  float ang = atan(u.y, u.x);
  // Ticks round the rim, inside the border band. ⚠ A RIB THAT RUNS OUT FROM THE CENTRE IS LIT
  // ACROSS ITSELF, so the direction handed to lidRib is the TANGENT and not the radius — pass the
  // radius and every tick takes the same shade as the ring it is standing on and disappears into
  // it. Measured as arc length, or the ticks are wedges that close up toward the middle.
  float seg = 6.2831853 / 34.0;
  float da = abs(fract(ang / seg + 0.5) - 0.5) * seg * ru;
  e += lidRib(da, 0.011, fu, vec2(-u.y, u.x)) * 0.80
     * smoothstep(0.90 - fu, 0.90 + fu, ru) * (1.0 - smoothstep(0.98 - fu, 0.98 + fu, ru));
  // ── THE EYE ────────────────────────────────────────────────────────────────────────────────
  //
  // The mark in the middle, and it is a CALM one: level, symmetrical, open the same amount at
  // both corners, and looking straight up at whoever is standing on it. That is the whole of the
  // difference between a mark and a stare — an eye drawn with one corner tighter than the other,
  // or with the pupil off centre, is watching you, and this one is not doing anything.
  //
  // ⚠ IT IS A LENS AND NOT AN ELLIPSE. The corners of an eye come to a POINT where the two lids
  // meet, and a circle fitted into that outline rounds both of them off, which reads as a
  // porthole with something in it. A parabola in x is pointed at both ends for nothing.
  float ex = u.x / 0.40;
  float lid = 0.175 * (1.0 - ex * ex);
  // Clear of the corners, where the outline has closed and there is nothing left to draw.
  float ends = smoothstep(-fu, fu, 0.40 - abs(u.x));
  vec2 gn = vec2(u.x / 0.160, u.y / 0.031);   // the outline's own outward direction
  e += lidRib(abs(u.y) - lid, 0.022, fu, gn) * ends * 1.25;
  // The upper lid is the heavier of the two, as it is on a face.
  e += lidRib(u.y - lid, 0.013, fu, gn) * ends * 0.55;
  // The iris, with the fine radial lines inside it that an iris has, and the pupil sunk in the
  // middle of it with its own rim standing round the edge.
  e += lidRib(ru - 0.150, 0.019, fu, u) * 1.10;
  float ir = abs(fract(ang / (6.2831853 / 18.0) + 0.5) - 0.5) * (6.2831853 / 18.0) * ru;
  e += lidRib(ir, 0.006, fu, vec2(-u.y, u.x)) * 0.55
     * smoothstep(0.070 - fu, 0.070 + fu, ru) * (1.0 - smoothstep(0.142 - fu, 0.142 + fu, ru));
  e -= (1.0 - smoothstep(0.058 - fu, 0.058 + fu, ru)) * 0.80;
  e += lidRib(ru - 0.058, 0.013, fu, u) * 0.95;
  return e;
}

// How much of this fragment is sewer opening, and what part of one. x is the casting, y is the
// slot or pick hole inside it.
//
// ⚠ IT CONSERVES INK AT RANGE, the rule trackCut and roadCoverage both state: a slot narrower
// than the pixel it lands in is drawn faint rather than by a coin toss, or a grating a long way
// off crawls as a dotted line.
//
// ⚠ z IS AN EMBOSS SHADE AND IT IS SIGNED. A casting is not a flat disc of paint: it carries a
// raised pattern, and what makes that read is one side of every rib catching the light and the
// other losing it. So it is a multiplier either side of 1, applied to the casting AFTER the face
// colour and BEFORE the holes, and never a second palette entry.
vec3 lidMark(vec2 gp, float fp) {
  if (uNLid < 1) return vec3(0.0);
  if (gp.x < uLidBox.x || gp.y < uLidBox.y || gp.x > uLidBox.z || gp.y > uLidBox.w) return vec3(0.0);
  float face = 0.0, slot = 0.0, emb = 0.0;
  for (int i = 0; i < MAX_LID; i++) {
    if (i >= uNLid) break;
    vec4 o = uLid[i];
    vec2 d = gp - o.xy;
    float r = o.z;
    // A WAY DOWN INTO THE UNDER (w 3 to 4): a round lid over an open shaft, slid off sideways as
    // somebody on foot pushes it aside. w - 3 is how far open, 0 shut and 1 off the hole; the lid is
    // the ordinary casting drawn at its slid centre, and the shaft is dark wherever the lid isn't.
    float hole = 0.0;
    if (o.w > 2.5) {
      float op = clamp(o.w - 3.0, 0.0, 1.0);
      if (dot(d, d) > (r * 4.4) * (r * 4.4)) continue;
      hole = (1.0 - smoothstep(r * 0.94 - fp, r * 0.94 + fp, length(d))) * step(0.001, op);
      d -= vec2(op * 2.15 * r, op * 0.35 * r);
      float under = 1.0 - smoothstep(r - fp, r + fp, length(d));
      slot = max(slot, hole * (1.0 - under));
      face = max(face, hole * (1.0 - under));
    } else if (dot(d, d) > (r * 2.0) * (r * 2.0)) continue;
    if (o.w < 0.5 || o.w > 2.5) {
      // A ROUND LID. The collar of made-good surfacing around it is most of what says the road
      // was opened here rather than that something was painted on it, so it is drawn first and
      // wider, and the casting sits inside it.
      float rad = length(d);
      // ⚠ NO DARK COLLAR. It was a ring of the casting's own colour at 0.55 all the way out to
      // 1.18r, on the theory that made-good surfacing is what says the road was opened here. On
      // the near road it reads as a soft black halo painted round the lid — a wide ring nothing
      // physical would cast — and it is the first thing anybody points at. What a patch actually
      // is, is a SEAM: a hairline at the collar's own edge, and nothing at all inside it.
      float fac = 1.0 - smoothstep(r - fp, r + fp, rad);
      float seam = 1.0 - smoothstep(fp, fp * 2.0 + r * 0.012, abs(rad - r * 1.12));
      face = max(face, max(fac, seam * 0.22));
      // Two pick holes on the diameter. They are the whole reason this reads as a LID rather
      // than as a dark circle — a patch has no holes in it.
      // ⚠ AND THEY MOVED OUT AT 0.46 TO MAKE ROOM FOR THE MARK. A hole of that size on that
      // radius spans 0.31 to 0.61 of the way out, which is straight through both the eye and the
      // ring around it — so the mark would have been cast with a square bite taken out of either
      // side of it. Out at 0.66 they fall in the chequer instead, which is where a real cover
      // puts them and which the pattern survives being cut by.
      float kr = r * 0.66, kh = max(r * 0.12, fp);
      // ⚠ AND THEY ARE ON THE VERTICAL DIAMETER, WHICH IS THE MARK'S DOING. An eye is a wide
      // shape, so a pair of holes either side of it sits at its two corners and reads as part of
      // the drawing rather than as two holes in a casting. Above and below, they are clear of it.
      vec2 k1 = abs(d - vec2(0.0, kr)), k2 = abs(d + vec2(0.0, kr));
      float h1 = (1.0 - smoothstep(kh - fp, kh + fp, max(k1.x, k1.y)));
      float h2 = (1.0 - smoothstep(kh - fp, kh + fp, max(k2.x, k2.y)));
      slot = max(slot, max(h1, h2) * fac);
      // The relief, in the casting's own units so nothing in it has to know how big this lid is
      // being drawn. ⚠ 'ink' is what keeps it honest at range — a rib finer than the pixel it
      // lands in is drawn faint rather than by a coin toss — and the multiply by 'fac' at the
      // call site is what stops any of it reaching the road outside the rim.
      float ink = min(1.0, (r * 0.10) / max(fp, 1e-5));
      emb = clamp(emb + lidRelief(d / max(r, 1e-5), fp / max(r, 1e-5)) * 0.30 * ink, -0.85, 0.85);
    } else {
      // A GULLY. Longer along the channel than across it, with bars running ACROSS — water runs
      // along a gutter and a bar laid parallel to it is a wheel trap.
      //
      // ⚠ AND IT LIES ALONG ITS OWN STREET, WHICH IS WHAT 'w' 1 AGAINST 2 IS FOR. The first cut
      // took 'vec2(r * 1.5, r * 0.62)' against world x and y, so every gully in the city was
      // long east-west: correct on an east-west street and laid ACROSS the channel on a
      // north-south one, which is a grating turned ninety degrees into the traffic. The
      // producer knows which way the road runs — it has the cross-section in hand — so it says
      // so rather than leaving this to guess.
      bool alongY = o.w > 1.5;
      vec2 h = alongY ? vec2(r * 0.62, r * 1.5) : vec2(r * 1.5, r * 0.62);
      vec2 q = abs(d);
      float fac = (1.0 - smoothstep(h.x - fp, h.x + fp, q.x)) * (1.0 - smoothstep(h.y - fp, h.y + fp, q.y));
      face = max(face, fac);
      // The bars are pitched along the LONG axis and run across it, so they turn with the
      // grating rather than staying in world x.
      float alng = alongY ? d.y : d.x;
      float pitch = r * 0.42, bw = max(r * 0.13, fp);
      float bar = abs(fract(alng / pitch + 0.5) - 0.5) * pitch;
      float ink = min(1.0, (r * 0.13) / max(fp, 1e-5));
      slot = max(slot, (1.0 - smoothstep(bw - fp, bw + fp, bar)) * fac * ink);
    }
  }
  return vec3(face, slot, emb);
}

// How much of the cover this fragment has had cut out of it, 0-1.
//
// ⚠ ONE DISTANCE, TWO WHEELS. The perpendicular distance to the centreline is all that is needed:
// a pair of marks either side of it is abs(d - half) tested against the width, so nothing has to
// store, upload or walk a second polyline. ⚠ It is the perpendicular to the segment's own LINE and
// not the distance to the segment — see the trap inside.
//
// ⚠ AND IT CONSERVES INK AT RANGE, the rule gl/strokes.js states for a sub-pixel wire and
// roadCoverage repeats for a distant road: a mark thinner than the pixel it lands in is drawn
// faint rather than by a coin toss, or a track a long way off is a crawling dotted line.
// A footprint (w 2..3, its heading the fraction of a turn past 2; z its fade, negative for the
// left foot). ⚠ IT PRESSES THE SNOW, IT DOES NOT CUT IT. trackCut skips prints: a boot packs the
// cover down rather than taking it off, so the print stays snow, a shade darker, and its relief is
// shaded off the slope of a height field: a sole of two smooth-unioned ellipses (ball and heel,
// with the arch pinched on the inside), lugs across the tread near the eye, and a lip of snow
// pushed up round the rim. Units below are W, the half-width of the sole, in tiles.
const float PR_W = 0.0036;
float printSdf(vec2 q, float side) {
  vec2 c1 = vec2(0.85, -0.14 * side), r1 = vec2(1.85, 1.0);
  vec2 c2 = vec2(-1.75, 0.06 * side), r2 = vec2(0.92, 0.78);
  float a = (length((q - c1) / r1) - 1.0) * 1.0;
  float b = (length((q - c2) / r2) - 1.0) * 0.8;
  float k = 0.35, h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float printH(vec2 q, float side, float tread) {
  float s = printSdf(q, side);
  float inside = 1.0 - smoothstep(-0.35, 0.12, s);
  float lug = tread * 0.22 * smoothstep(0.2, 0.7, sin(q.x * 6.5)) * (1.0 - smoothstep(-0.45, -0.15, s));
  return -inside + lug + 0.28 * exp(-((s - 0.32) * (s - 0.32)) / 0.07);
}
// x: how packed the snow is here (0-1), y: the relief's light, signed.
// lit: xy toward the light (the sun, the moon at night), z how hard its low angle rakes the relief.
vec2 printMark(vec2 gp, float fp, vec3 lit) {
  if (uNTrack < 1) return vec2(0.0);
  if (gp.x < uTrackBox.x || gp.y < uTrackBox.y || gp.x > uTrackBox.z || gp.y > uTrackBox.w) return vec2(0.0);
  float ink = min(1.0, PR_W / max(fp, 1e-5));
  float tread = 1.0 - smoothstep(0.12, 0.4, fp / PR_W);
  float relief = 1.0 - smoothstep(0.35, 1.2, fp / PR_W);
  float e = max(fp / PR_W, 0.1);
  vec2 Lw = normalize(lit.xy + vec2(1e-5, 0.0));
  vec2 m = vec2(0.0);
  for (int i = 0; i < MAX_TRACK; i++) {
    if (i >= uNTrack) break;
    vec4 A = uTrack[i];
    if (A.w < 1.5) continue;
    vec2 d = gp - A.xy;
    if (dot(d, d) > 16.0 * PR_W * PR_W) continue;
    float a = (A.w - 2.0) * 6.2831853;
    vec2 f = vec2(sin(a), cos(a)), rt = vec2(f.y, -f.x);
    vec2 q = vec2(dot(d, f), dot(d, rt)) / PR_W;
    float side = A.z < 0.0 ? -1.0 : 1.0, fade = abs(A.z);
    float s = printSdf(q, side);
    float press = (1.0 - smoothstep(-0.15, 0.15, s)) * fade * ink;
    vec2 L = vec2(dot(Lw, f), dot(Lw, rt)) * e;
    float sl = (printH(q + L, side, tread) - printH(q - L, side, tread)) / (2.0 * e);
    m.x = max(m.x, press);
    m.y += sl * 0.55 * lit.z * fade * ink * relief;
  }
  return vec2(clamp(m.x, 0.0, 1.0), clamp(m.y, -0.7, 0.7));
}
float trackCut(vec2 gp, float fp) {
  if (uNTrack < 1) return 0.0;
  // The rectangle reject. Thirty-nine segments a fragment is far more than the six the wet
  // reflections run, and almost none of the frame is near a track.
  if (gp.x < uTrackBox.x || gp.y < uTrackBox.y || gp.x > uTrackBox.z || gp.y > uTrackBox.w) return 0.0;
  float hw  = max(uTrackW, fp);
  float ink = min(1.0, uTrackW / max(fp, 1e-5));
  float best = 0.0;
  for (int i = 0; i < MAX_TRACK; i++) {
    if (i >= uNTrack) break;
    vec4 A = uTrack[i];
    if (A.w > 1.5) continue;              // a footprint: printMark presses it, nothing is cut
    if (A.w < 0.5 || i + 1 >= uNTrack) continue;              // last point of a run: it joins nothing
    vec4 B = uTrack[i + 1];
    vec2 ab = B.xy - A.xy;
    float l2 = dot(ab, ab);
    if (l2 < 1e-9) continue;              // the live head on the frame it is born
    float len = sqrt(l2);
    vec2 dir = ab / len;
    vec2 pa  = gp - A.xy;
    // ⚠ THE PERPENDICULAR TO THE INFINITE LINE, WITH 't' UNCLAMPED — WHICH IS THE WHOLE FIX.
    // This used to be the distance to the SEGMENT, clamped, and 'abs(d - uTrackHalf)' over that is
    // an ANNULUS around a capsule: two parallel rails, and a semicircular arc of radius uTrackHalf
    // wrapped round each end. Consecutive segments share a vertex, so the arc off the end of one
    // and the arc off the start of the next close into a full CIRCLE at every point in the path —
    // and on a dead straight drive those are a string of beads down the middle of the track,
    // tangent to both rails, 0.32 tiles across and one every TRACK_STEP for ever. Measuring the
    // perpendicular to the LINE and cutting the segment off square at its own ends draws the rails
    // and nothing else.
    float t = dot(pa, dir) / len;
    float s = abs(pa.x * dir.y - pa.y * dir.x);
    float cov = (1.0 - smoothstep(hw - fp, hw + fp, abs(s - uTrackHalf))) * ink;
    // ⚠ AND THE SQUARE END IS MITRED ONLY WHERE THE RUN CARRIES ON. A butt cap on every segment
    // leaves a wedge on the OUTSIDE of every bend, because the rail is offset uTrackHalf from a
    // centreline that just changed direction; the gap is uTrackHalf * tan(half the turn), so half
    // the wheel track covers a 53° kink and a rig takes a junction in about 25° a point. At a true
    // run end — the head under the wheels, the tail falling out of the buffer, either side of a
    // relay gap — there is nothing to mitre INTO, and the end stays square.
    float mit = min(uTrackHalf * 0.5, len * 0.5) / len;
    float pw  = i > 0 ? uTrack[max(i - 1, 0)].w : 0.0;
    float m0  = pw  > 0.5 && pw < 1.5 ? mit : 0.0;
    float m1  = B.w > 0.5 ? mit : 0.0;
    // ⚠ THE LONGITUDINAL FEATHER IS FOR A RUN END AND NOWHERE ELSE. A joint is already covered
    // twice over by the mitre, so a screen-width ramp there only dims the seam — and 'fp' is most
    // of a segment long at the far end of a street, which would put a grey dot at every point in
    // the path rather than at none.
    float aa  = min(0.40, max(fp, 1e-5) / len);
    float e0  = m0 > 0.0 ? 1e-4 : aa;
    float e1  = m1 > 0.0 ? 1e-4 : aa;
    float ends = smoothstep(-m0 - e0, -m0 + e0, t) * smoothstep(-m1 - e1, -m1 + e1, 1.0 - t);
    best = max(best, cov * ends * mix(A.z, B.z, clamp(t, 0.0, 1.0)));
  }
  return clamp(best, 0.0, 1.0);
}
uniform float uPudScale;        // the puddle field's frequency — bigger is smaller and more of them
// ── ⚠ HOW MUCH WATER IS STANDING, WHICH IS NOT HOW WET THE ROAD IS ───────────────────────────
//
// 'uWet' is the FILM: tarmac is wet within a second of rain starting, and that is what darkens it
// and makes it mirror. Standing water is a different quantity on a different clock — it is the
// integral of what has fallen minus what has drained, so it builds over minutes of sustained rain
// and takes minutes to go after it stops. Driving the puddle LEVEL off 'uWet' meant a downpour
// arrived with its puddles already full, four seconds in, and they never grew again.
//
// Splitting them is what makes a storm have a shape: the road goes dark and reflective at once,
// then the gutters start to hold, then the ruts, then the hollows between them join up.
uniform float uPond;
// How much of the puddle field is the ROAD'S OWN CROSS-SECTION rather than isotropic noise.
// 0 is the field that shipped, exactly — see the mix below.
uniform float uPudRoad;
uniform vec2  uEye;             // the camera's ground point, in vWorld's frame
uniform float uEyeH;            // and how high it is — see the Fresnel gate on the reflections
// The air at street level — see gl/fog.js. Every fragment this shader draws is ON the ground, so
// this is the degenerate case of the same integral: the eye height and the distance decide it.
uniform float uFogH;
uniform float uFogHScale;
// See gl/fog.js. 0 in clear weather by arithmetic, so the loop at the end of main is not a code
// path on a bright afternoon.
uniform float uScatter;
uniform vec2  uWc;             // window centre in WORLD tiles, so a puddle stays on its bit of road
// ⚠ IS THIS FRAGMENT A SURFACE, OR LIGHT LYING ON ONE? The three ranges below share this shader
// and they are not the same kind of thing: the base is the road, the additive range is a
// HEADLIGHT POOL. Everything past the fog line describes what water does to a SURFACE, and
// running it over a pool of light is three separate wrongs at once — the beam is darkened for
// being wet, it is REPLACED by the reflected city inside a puddle (and under ONE/ONE that adds
// the reflection a SECOND time on top of the road own), and it collects a sodium streak of its
// own. Stacked on a warm additive quad that had never been visible in GL mode until the mesh
// push put it there, that is the flat yellow sheet the near road turned into, pulsing with the
// lamp flicker.
uniform float uSurface;         // 1 for the road itself, 0 for the light lying on it
// ── AND THE IMAGE IN THE STANDING WATER ────────────────────────────────────────────────────────
//
// The city, rendered a second time through a camera that reflects the world about this plane — see
// gl/mirror.js. Read back at the fragment's own screen position, which is exact for a flat mirror
// and needs no ray march: the mirrored camera puts a reflected point on the same pixel the
// reflection belongs on.
//
// ⚠ AND IT IS READ IN THE CANVAS'S PIXELS, NOT THE BUFFER'S. gl_FragCoord is in the pixels of the
// framebuffer being drawn into, the reflection is rendered at a fraction of that size, and dividing
// by the smaller one slides the whole reflected city up and to the right by the difference.
uniform sampler2D uRefl;
uniform float uReflOn;
uniform float uReflGain;
uniform vec2  uReflVP;
${REFL_REPROJ_GLSL}
uniform float uTime;            // seconds, the frame's own clock — see the ripple below
uniform float uRipple;          // how far the water bends what it reflects, in PIXELS of the canvas
uniform float uRain;            // how hard it's raining here now, 0-1: the drops landing in the puddles (the rings below)
const float RAIN_CELL = 0.0224; // tiles: about 40 cm of puddle to each drop's cell (a tile is 17.9 m)
const float RAIN_PX = 3.0;      // how far a ring bends the reflection at a full downpour, in pixels like uRipple
uniform float uGlint;           // how hard a light lands IN the water rather than on the tarmac beside it
// ── HOW MUCH DARKER STANDING WATER IS THAN THE ROAD IT LIES ON ─────────────────────────────────
//
// Reported as reflections that are there and *dim*, and it is a CONTRAST problem rather than a
// strength one. At 'glMirror' 32 the water already blends at exactly the Fresnel value, so there
// is nothing left to turn up: a cab looking a metre ahead reflects 24% because that is what water
// does at 75 degrees. What decides whether you can SEE that 24% is what the other 76% is.
//
// Measured on a wet city street, on the water pixels alone: dry road 58, wet road 42, and the
// image worth 4.6 of 255 on top of it. Real wet asphalt is about a twentieth as bright as the sky
// it reflects; this road was a fifth. So the image was correct and it was lying on a grey card.
//
// 0.45 is the road that shipped, which is what makes this the revert. It is a LOOK decision, so it
// is a slider rather than a constant — the same rule the puddle scale is under.
uniform float uWetDark;
// What stands in the street casts onto it (gl/propshadow.js, RENDER_TUNE.glPropShadow). The map
// holds no buildings, so this never doubles a hull. uPropGround is as dark as a hull gets.
uniform highp sampler2D uPropMap;
uniform mat4 uPropVP;
uniform float uPropOn;
uniform float uPropTexel;
uniform float uPropBias;
uniform float uPropGround;
${PROP_SHADOW_GLSL}
// the people near you on their own fine map (gl/figshadow.js); uFigGround is as dark as uPropGround
uniform highp sampler2D uFigMap; uniform mat4 uFigVP; uniform float uFigOn; uniform float uFigTexel; uniform float uFigBias;
uniform float uFigGround;
${FIG_SHADOW_GLSL}
// The weather's shadow (gl/cloudshadow.js, RENDER_TUNE.glCloudShadow); uCloudOn is as dark as a
// hull gets, times the knob. uOver is 1 while the hulls themselves draw (range 3), which fade under
// a cloud: no direct sun, no hard shadow.
uniform sampler2D uCloudMap;
uniform vec4 uCloudBox;
uniform vec2 uCloudSlope;
uniform float uCloudBase;
uniform float uCloudOn;
uniform float uShaftOn;
uniform float uOver;
${CLOUD_SHADOW_GLSL}
// What stands under a street lamp, out of that lamp's pool (gl/lampshadow.js, RENDER_TUNE.glLampShadow).
uniform highp sampler2D uLshMap0;
uniform highp sampler2D uLshMap1;
uniform highp sampler2D uLshMap2;
uniform highp sampler2D uLshMap3;
uniform mat4 uLshVP[4];
uniform vec3 uLshP[4];
uniform vec3 uLshC[4];
uniform float uLshW[4];
uniform int uNLsh;
uniform float uLshTexel;
uniform float uLshBias;
${LAMP_SHADOW_GLSL}
// ── LINEAR LIGHT (RENDER_TUNE.glLinear 2, glass-materials.md stage 2 step 3) ─────────────────────
//
// uLinIn and lf (gl/colour.js). At level 2 this layer's output is already linear and glassOut leaves
// it alone. From the vertex colour to the lamp pool the road is a chain of mixes toward a colour and
// of factors on them: the lid, the night dim and its grey, the fog, the wet darkening, the mirror
// (a Fresnel blend toward the reflected image), the snow, and the streak, glint and pool, which are
// screen adds, c + k(1 - c), and so a mix toward white. Their headroom term was tuned against display
// values, and is what washes them out in daylight. A mix has no linear twin, so the chain runs on
// display values exactly as it does at level 1 and is decoded once where it ends. The reflection
// buffer, the sky strip, uSkyHor, uSkyTop, uFog, uSnowCol, uLidFace, uLidSlot and the vertex colour
// only ever enter that chain, so they stay display values at every level.
// What runs linear is the one term that is light added to light: the light shaft in the air, whose
// colours (uWetC) are decoded where it reads them, since the streak reads the same six as display
// values. The headlight pool (uSurface 0) decodes its own output, as glassOut does at level 1.
${LIN_IN_GLSL}

out vec4 outColor;

// ── HOW A WATER SURFACE BREAKS A REFLECTION UP ─────────────────────────────────────────────────
//
// Standing water is never still — there is rain landing on it, wind across it, or a truck going
// past — so a light reflected in it arrives as a shifting scatter of highlights rather than as an
// even lift. This is that scatter, as a 0..1 field.
//
// ⚠ WORLD-PHASED, NOT SCREEN-PHASED — the same rule the ripple and the puddle field itself follow.
// Driven off the screen it swims across the road as the camera turns, which reads as a dirty lens;
// driven off the world, a pool twinkles in place while you drive past it.
//
// ⚠ AND IT IS CUBED, WHICH IS WHAT MAKES IT GLINTS RATHER THAN A WOBBLE. The sum of two wave
// products is a smooth field between -2 and 2; raising its positive half to a power keeps the
// crests and throws the rest away, so what survives is a sparse scatter of bright points instead
// of a rolling brightness.
//
// ⚠ ONE FIELD, TWO READERS. The headlight pool and the road surface underneath it are two ranges
// of this same shader, drawn in two draw calls, and they are looking at the SAME water. Written
// out twice they would drift, and a pool twinkling out of step with the surface it lies on reads
// as two effects rather than as one wet road.
float waterSparkle(vec2 w) {
  vec2 gq = w * 9.0;
  float gw = sin(gq.x * 2.3 + uTime * 1.9) * sin(gq.y * 2.9 - uTime * 1.4)
           + sin(gq.x * 5.1 - uTime * 2.6) * sin(gq.y * 4.3 + uTime * 2.2);
  float gp = max(0.0, gw) * 0.5;
  return gp * gp * gp;
}

${HEIGHT_FOG_GLSL}
${LIGHT_SHAFT_GLSL}
// The light grid (gl/lightgrid.js, RENDER_TUNE.glCluster). Declared here rather than in the chunk,
// because glsl-smoke can't see into an imported snippet.
uniform highp sampler2D  uLGLight;
uniform highp usampler2D uLGCell;
uniform highp usampler2D uLGIdx;
uniform int   uLGOn;
uniform vec2  uLGOrigin;
uniform float uLGInv;
uniform ivec2 uLGDim;
// How wide a streak is, and how strong, on the grid path only (LIGHTGRID_TUNE in gl/lightgrid.js).
// The 4.5 below was swept against six lights; summed over sixty at that width the streaks merge
// into one sheet, so the grid narrows them. The uniform path passes 1.0 for both.
uniform float uLGStreakW;
uniform float uLGStreakK;
// And the glint's: its size (length and width together) and gain. It's the glint, not the streak,
// that sums into a sheet over sixty lights: gain 8, and every highlight crowds in front of a low eye.
uniform float uLGGlintW;
uniform float uLGGlintK;
${LIGHTGRID_GLSL}
// One light's streak and glint on the wet road. Its extent on the ground is 'measure' in
// gl/lightgrid.js: change a term here, or its gain in main, and change that too
// (scripts/shapes/glcluster.mjs holds the two together). The body is the loop body this used to be, with uWetP[i], uWetC[i], uWetR[i] as P, C, R.
void wetLight(vec3 P, vec3 C, float R, float sw, float sk, float gw, float gk, inout vec3 add, inout vec3 glint) {
    vec2 gp = P.xy;                 // the light's own ground point
    vec2 toLight = gp - uEye;
    float el = length(toLight);
    if (el < 0.001) return;
    toLight /= el;
    // ⚠ A STREAK IS ANCHORED AT THE MIRROR POINT, NOT AT THE FOOT OF THE LIGHT, and putting it at
    // the foot is why the road never reflected anything. Angle of incidence equals angle of
    // reflection, so for an eye at height e and a light at height h the image of the light lands
    // on the ground at e/(e+h) of the way from the EYE to the light — which for a cab (e about a
    // fifth of a tile) and a sign three storeys up is barely a tile from the truck, nowhere near
    // the sign. The old model put a blob at the light's own foot instead, and every light in a
    // city is mounted on a BUILDING: measured, all six of the road's lights had their feet on
    // building tiles, where there is no ground quad at all, so the term drew literally nothing.
    // The bench read 0.00% coloured pixels on the road at every wetness and every hour, which is
    // what a correct shader fed the wrong geometry looks like.
    float k = uEyeH / max(0.05, uEyeH + P.z);
    vec2 spec = uEye + toLight * (el * k);
    vec2 rel = vWorld.xy - spec;
    float along = dot(rel, toLight);                     // positive runs AWAY toward the light
    float lat = dot(rel, vec2(-toLight.y, toLight.x));
    // ⚠ AND THE SMEAR IS A ROUGHNESS, SO IT SCALES WITH THE DISTANCE TO THE LIGHT, not with the
    // light's height. This is the whole reason a photograph of a wet street shows a streak yards
    // long rather than a second copy of the sign: tarmac scatters over a wide angle, and a wide
    // angle at ten tiles is a long streak. A mirror-smooth surface would be 'len' near zero, and
    // it would be correct and would look nothing like the reference boards.
    // ⚠ CLAMPED at both ends: a floor so a light overhead still marks the road, and a ceiling
    // because from a cockpit 'el' is the width of the map. The Fresnel gate above is the real
    // defence there and the clamp is the belt.
    float len = clamp(el * 0.9, 0.8, 10.0);
    float a = along >= 0.0 ? along / len : along / (len * 0.45);
    // ⚠ AND IT IS WIDE ENOUGH TO COVER A LANE. At a tenth of the light's reach the streak was
    // about 0.44 tiles across, which is half a road — and because its axis runs from the eye to
    // a light mounted on a building beside the street, a narrow streak leaves the tarmac within a
    // couple of tiles and spends the rest of its length on ground that draws no quad at all.
    // Measured on the GL canvas directly rather than the composited frame (the cab's dash covers
    // the near road, so the 2-D frame hides exactly the part being measured): the puddle field
    // and the Fresnel term were both healthy — 51% of visible ground over pud 0.5 — and the
    // streaks were contributing a few tenths of a per cent.
    float t = lat / (max(0.25, R * 0.25) * sw);
    add += C * (sk * exp(-a * a) * exp(-t * t));
    // ── ⚠ AND THE SAME LIGHT AGAIN, AT THE WATER'S ROUGHNESS ────────────────────────────────
    //
    // This is not a second effect. It is the line above evaluated at the OTHER roughness, which
    // is the model this whole block already states: damp tarmac scatters and standing water
    // mirrors, one surface, two roughnesses. The note on 'len' says so in as many words — "a
    // mirror-smooth surface would be 'len' near zero" — and then only ever computes the rough
    // half, because the water was supposed to be served by the reflection buffer instead.
    //
    // ⚠ AND MEASURED, IT WAS NOT. A grazing reflection shows what is FAR away: for an eye a
    // fifth of a tile up, the reflected ray off a puddle ten tiles ahead rises about a degree
    // and a half, so it clears a three-storey frontage forty tiles further on and what the water
    // is actually looking at is the horizon. At night that is a dark sky, so the buffer replaced
    // dark tarmac with dark sky and the wet road at 23:00 came out as a pure subtraction:
    // '__glWet()' measured 52% of the frame darker and 0.00% of it brighter, at any wetness, with
    // the headlights off. A street with water lying in it does not get darker and nothing else.
    //
    // What the buffer cannot show is the lamp DIRECTLY OVERHEAD, because at a grazing angle its
    // image lands a tile from the truck rather than under it — which is exactly the geometry
    // 'spec' above already solves. So the water gets the same light, collapsed to a highlight
    // instead of drawn out into a streak, and the two halves are weighted by the two halves of
    // one field: the streak by 'smear' (the dry part) and this by 'imgW' (the water).
    // ⚠ SHORTER THAN THE STREAK, NOT A POINT, AND THE FIRST CUT WAS A POINT. At a thirteenth of
    // the scatter's length and a fifth of its width the highlight is smaller than a pixel over
    // most of the road, and it has to land inside a POOL to be weighted at all — two independent
    // placements, so it almost never did. Measured: 0.00% of the frame moved at every gain up to
    // 12, and a gain of 400 was needed to move 0.98% of it, which is a term evaluated at a
    // thousandth of its own peak. Water is rippled, not polished: the highlight is drawn out
    // along the line to the light and is long enough to cross a pool, which is what makes it a
    // reflection you can see rather than one that is technically present.
    float glen = len * 0.45 * gw;
    float ga = along >= 0.0 ? along / glen : along / (glen * 0.45);
    float gt = lat / (max(0.10, R * 0.12) * gw);
    glint += C * (gk * exp(-ga * ga) * exp(-gt * gt));
}
// One lamp's pool on the road. Its reach is 'poolRadius' in gl/lightgrid.js, the same contract
// 'wetLight' has with 'measure'.
//
// A light's brightness for its pool, 0 for neon. Lamps reach the list as pure white
// (LIGHT_TUNE.srcGate) and neon only when saturated, so saturation tells them apart. Neon shows on
// the road through its reflections alone; its own glow is enough. POOL_NEON 1 gives it a pool back.
const float POOL_NEON = 0.0;
uniform sampler2D uLampG; uniform vec4 uLampK; uniform vec4 uLampD;   // the night on the ground and the street lamps in it (gl/lamp-ground.js)
${lampGlsl('e', 'ground', 'grey')}
float poolLum(vec3 c) {
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float sat = mx > 1e-5 ? (mx - mn) / mx : 0.0;
  return dot(c, vec3(0.299, 0.587, 0.114)) * mix(1.0, POOL_NEON, smoothstep(0.15, 0.35, sat));
}
vec3 poolLight(vec3 P, vec3 C) {
  vec2 rel = vWorld.xy - P.xy;
  float h = max(0.14, P.z);
  float r2 = dot(rel, rel) + h * h;
  // Inverse square above a lamp head (0.33): a tower beacon whitened the whole road.
  float hs = min(1.0, (0.33 * 0.33) / (h * h));
  return C * (hs * ((h * h * h) / (r2 * sqrt(r2))));
}
void main() {
  if (vAlpha <= 0.002) discard;
  // ⚠ FOLDED IN BEFORE THE MIX, never painted over the result. Everything below reads c as the road
  // surface — the wetness, the standing water, the reflections, the snow — so a fog laid on
  // afterwards would have the neon reflecting in a road that has already receded into the haze.
  // ⚠ AND COMBINED AS TRANSMITTANCE: two fogs are two things the light has to get through.
  float gfog = 1.0 - (1.0 - vFog) * (1.0 - heightFog(uEyeH, 0.0, length(vWorld.xy - uEye), uFogH, uFogHScale));
  // ⚠ THE OPENING IS FOLDED INTO THE SURFACE BEFORE THE FOG, for the reason stated over 'c'
  // below: everything downstream reads it as the road, so a lid stamped afterwards would be a
  // casting that never recedes into the haze, never darkens when wet, never holds water in its
  // own collar and never has snow scoured off it by a tyre. On the surface pass only — the
  // additive range is the headlight pool, which is light lying on a road rather than the road.
  vec3 surf = vColor;
  if (uSurface > 0.5 && uNLid > 0) {
    vec3 lm = lidMark(vWorld.xy, max(fwidth(vWorld.x), fwidth(vWorld.y)) * 0.5);
    surf = mix(surf, uLidFace, lm.x);
    // ⚠ THE RELIEF GOES ON THE CASTING AND NOT ON THE ROAD, which is what scaling it by lm.x
    // buys: a fragment that is only partly lid takes only that much of the shade, so the pattern
    // cannot leak out past the rim into the tarmac the collar used to darken.
    surf *= 1.0 + lm.z * lm.x;
    surf = mix(surf, uLidSlot, lm.y);
  }
  if (uSurface > 0.5 && vRoad > 1.5 && uRoadDetail > 0.0) surf = roadDetail(surf, vWorld.xy + uRoadWc, vLat, vKerb, max(fwidth(vWorld.x), fwidth(vWorld.y)));
  // A massif's rock (gl/cliff-rock.js), off the facet's own normal turned toward the eye.
  vec3 rdx = dFdx(vWorld), rdy = dFdy(vWorld);
  if (uSurface > 0.5 && vRoad < -0.5 && uRock.w > 0.0) {
    vec3 rn = cross(rdx, rdy), toEye = vec3(uEye, uEyeH) - vWorld;
    rn = dot(rn, rn) > 1e-16 ? normalize(rn) : vec3(0.0, 0.0, 1.0);
    if (dot(rn, toEye) < 0.0) rn = -rn;
    // The finer way across a pixel: down a wall seen along its length the other one is far longer.
    float rpx = max(min(length(rdx), length(rdy)), 0.35 * max(length(rdx), length(rdy)));
    float apron = step(vRoad, -1.75), ash = clamp((-vRoad - 1.0 - apron) / ${ROCK_ASH.toFixed(2)}, 0.0, 1.0);
    vec3 rp = vec3(vWorld.xy + uRoadWc, vWorld.z), bare = surf;
    surf = cliffRock(surf, rp, rn, uRock.xyz, rpx, uRock.w * (1.0 - 0.45 * smoothstep(0.9, 0.99, rn.z)), apron);
    // The light is in the vertex colour already, so it's read back off it: how bright this is against its own rock.
    if (ash > 0.01) surf = ashCover(surf, dot(surf, vec3(1.0)) / max(dot(bare, vec3(1.0)), 1e-3), vec3(dot(bare, vec3(0.299, 0.587, 0.114)) / mix(0.36, mix(0.235, 0.305, max(apron, smoothstep(0.5, 0.8, rn.z))), ash)), rp, rn, rpx, ash, apron);
  }
  // The night, and the street lamps in it: the grass beside the road asks the same map (gl/lamp-ground.js). What stands under
  // a lamp takes its share of that lamp out, as it did of the pool below. A massif keeps the walls' plain dark.
  float gk = uNightDim;
  if (uLampK.w > 0.5 && uSurface > 0.5 && vRoad > -0.5) {
    float less = 0.0;
    for (int j = 0; j < 4; j++) {
      if (j >= uNLsh) break;
      if (uLshW[j] > 0.0) less += lampE(uLshP[j], vWorld.xy) * (1.0 - lampShadow(j, vWorld)) * uLshW[j];
    }
    gk = lampGround(vWorld.xy, less, 1.0);
  }
  if (uSurface > 0.5) surf *= gk;
  // Greyer as well as darker after dark, as the walls are (context.js); the lamps give the colour back.
  if (uSurface > 0.5) surf = lampGrey(surf, gk);
  // the darker of the two, never both: the prop map holds the same people at its own coarse texel
  if (uSurface > 0.5 && (uPropOn > 0.0 || uFigOn > 0.0)) {
    float shA = uPropOn > 0.0 ? propShadow(vWorld) * uPropGround : 0.0;
    if (uFigOn > 0.0) shA = max(shA, figShadow(vWorld) * uFigGround);
    surf *= 1.0 - shA;
  }
  // ⚠ NOT ON THE HULLS' OWN COLOUR (uOver): they fade below instead, or a building's shadow under a
  // cloud would be the cloud's darkness twice.
  float cloudK = uCloudOn > 0.0 ? cloudShadow(vWorld) : 0.0;
  if (uSurface > 0.5 && uOver < 0.5) surf *= 1.0 - cloudK;
  // Sun shafts: the haze in a cloud's shadow is darker (gl/cloudshadow.js), as on the walls.
  vec3 fogCol = uFog;
  if (uShaftOn > 0.0 && gfog > 0.01) fogCol *= 1.0 - airShadow(vec3(uEye, uEyeH), vWorld);
  vec3 c = mix(surf, fogCol, gfog);
  // ⚠ AFTER THE FOG, because the fog is already folded into c above: a road that has receded into
  // the horizon has nothing left to reflect in, and adding light to it would put a streak on top of
  // the haze. The term's own distance falloff does the rest.
  // ── WET TARMAC IS DARKER, WHATEVER TIME IT IS ────────────────────────────────────────────────
  //
  // ⚠ THE WETNESS AND THE REFLECTIONS ARE TWO TERMS, AND CONFLATING THEM MADE THE ROAD DRY EVERY
  // AFTERNOON. Reported from the game as "I can't see the wetness" in an extreme deluge — at 15:07.
  // The reflections are made of the city's lights and pickLights used to return null in daylight,
  // so there was no list, uNWet was 0, and the WETNESS was skipped along with the reflections by
  // two separate gates, one layer apart, both reading "no lights means no wetness".
  //
  // The wetness needs no lights at all: water fills the surface
  // pores, less light scatters back, and tarmac goes darker and a little cooler. That is most of
  // what reads as "it has been raining" in daylight, and at night it is what the neon streaks are
  // drawn ON — a dark road makes them brighter without adding a candela.
  // ── AND IT GATHERS IN PUDDLES ────────────────────────────────────────────────────────────────
  //
  // Uniform wetness reads as a tint over the whole road. What the reference boards actually show is
  // PATCHES — standing water in the hollows with drier tarmac between, and the neon caught in the
  // patches rather than smeared evenly down the street. It is also the cheapest possible upgrade,
  // because the world position is already here for the reflections.
  //
  // ⚠ THE FIELD IS ABSOLUTE WORLD, NOT SCREEN OR WINDOW. A puddle is a place, so it has to stay on
  // its bit of road as the window recentres and as the camera moves — the same rule the coast warp
  // in floor.js follows for the same reason. vWorld is map-window tiles and the window centre is
  // folded in below.
  //
  // ⚠ AND THEY ONLY DEEPEN AS IT RAINS. 'uWet' raises the water LEVEL rather than the opacity, so
  // early in a shower a few hollows darken, and in a sustained downpour the patches spread and join.
  // That is the behaviour the wetness curve was built for and it was going to waste on a flat tint.
  //
  // ⚠ AND THE LEVEL MUST NOT REACH THE KERBS, WHICH IS WHERE THE FIRST CUT PUT IT. Measured over a
  // 24x24-tile patch of road with the field labelled into connected components: at a full-wetness
  // level of -0.35 the puddles JOIN into one sheet covering 69% of the road — ONE patch over the
  // whole area, which is the flat tint this term exists to replace, arrived at by a longer route.
  // The level floor decides the picture and it was swept: 0.05 gives 31% cover in ~90 separate
  // patches, median 0.63 tiles across with the odd 3-tile one in a low spot, and 0.3% in a light
  // shower. That is a street with puddles in it rather than a flooded street.
  // ── SNOW, AND WHAT A CITY DOES TO IT ─────────────────────────────────────────────────────────
  //
  // ⚠ THE CARRIAGEWAY IS CLEARED AND THE FOOTWAY IS NOT, and that one fact is most of what makes a
  // snowed-on street read as a street rather than as a white rectangle. Traffic and ploughs keep the
  // travelled way black; the snow goes to the kerb in a bank and stays on the pavement for days.
  //
  // ⚠ AND IT IS THE DRAINAGE MODEL'S OWN CROSS-SECTION, READ THE OTHER WAY UP. The puddle field
  // below derives three terms from one variable — the distance across the carriageway — and asks
  // where water COLLECTS: the gutter, the wheel ruts, the sag between gullies. Snow answers the
  // opposite question over the identical geometry, because the thing that makes a rut hold water is
  // the thing that scours it clear of snow: it is where the wheels go. So the wheel tracks are the
  // BARE part and the kerb line is the DEEP part, and neither needed a new variable, a new
  // attribute or a new authored field — 'vLat' and 'vKerb' have carried both answers all along.
  //
  // ⚠ 'vKerb' 0 MEANS NO CROSS-SECTION, AND THAT IS NOT THE SAME QUESTION SNOW IS ASKING. For the
  // water it is one answer — a junction, an apron, a forecourt and a depot hardstand all have no
  // camber, so all four fall back to the isotropic field. For snow they split, and the axis is
  // 'vRoad' rather than 'vKerb': a junction is CARRIAGEWAY, and it is the most heavily trafficked
  // carriageway on the street, whereas a yard is not trafficked at all. Read off the kerb alone,
  // every crossroads in the city held a full cover while the streets feeding it were ploughed
  // black — which is what it looked like on Marrow Street: a white band lying across the road at
  // exactly the two tiles the snapshot calls nsw and nes, six and seven tiles ahead.
  //
  // So a junction takes the general clearing with none of the structure (there is no single gutter
  // line where four channels meet, and no one wheel path), and only a surface that is not
  // carriageway at all takes the even cover.
  float snowW = 0.0;
  vec2 pm = vec2(0.0);   // a boot print here: packed, and its relief (printMark)
  if (uSnow > 0.001) {
    // Off the carriageway — pavement, verge, apron — snow simply lies, broken only by the drift
    // field so an edge is ragged rather than ruled.
    float keep = 1.0;
    // A junction: trafficked from every direction, so it is cleared, but there is no cross-section
    // to hang ruts or a gutter bank on.
    if (vRoad > 0.5 && vKerb <= 0.001) keep = 0.45;
    if (vRoad > 0.5 && vKerb > 0.001) {
      float a = abs(vLat) / vKerb;                        // 0 at the crown, 1 at the kerb
      float onRoad = 1.0 - smoothstep(0.98, 1.22, a);
      // The same lane derivation the ruts use, so the tracks land in the same place in a one-tile
      // street and a four-lane artery alike. ⚠ Shared by reading it the same way rather than by
      // being written out twice: tracks that did not line up with the puddles would read as two
      // different roads under one surface.
      float lanes = max(1.0, floor(vKerb / LANE_W + 0.5));
      float phase = fract(a * lanes);
      float rut = exp(-pow((phase - 0.30) * 6.0, 2.0)) + exp(-pow((phase - 0.70) * 6.0, 2.0));
      // ⚠ THE RUTS DO THE SCOURING AND A FLAT TERM MUST NOT HELP THEM. This was
      // 'clamp(rut * 0.85 + 0.30)', and the constant is what wrecked it: 'rut' is a pair of
      // Gaussians that only falls to ~0.04 at a lane EDGE and sits at ~0.47 half way between the
      // two tracks, so adding 0.30 under it left the whole travelled way between 0.00 and 0.30 of a
      // cover. Measured on the street at a depth of 0.55 that is a road with no snow on it at all,
      // which is not a ploughed road, it is a road in July.
      //
      // What a street in snow actually looks like is two dark wheel tracks with white between them
      // and white at the lane edges, and that is what the Gaussians already say on their own.
      keep = 1.0 - onRoad * clamp(rut * 0.95, 0.0, 1.0);
      // …and BANKED at the kerb, which is where all of it was pushed. This is the gutter term with
      // its sign reversed, and it is what puts two white ribbons down the edge of a cleared street.
      keep += smoothstep(0.80, 1.05, a) * 0.85;
    }
    // The drift field: the same two-octave shape the floor uses, phased on ABSOLUTE world tiles so a
    // bank stays on its own bit of kerb as the window recentres — the rule the puddle field states
    // one block down and the coast warp in floor.js states for the same reason.
    vec2 sw = vWorld.xy + uWc;
    float drift = sin(sw.x * 1.9 + sin(sw.y * 1.5) * 1.3) * sin(sw.y * 2.1 + sin(sw.x * 1.7) * 1.1) * 0.30
               + sin(sw.x * 5.7 - 1.4) * sin(sw.y * 6.3 + 0.7) * 0.12;
    // Level against depth, exactly as the puddles are: a dusting catches in the lee and a real fall
    // covers everything. Scaled by 'keep' BEFORE the threshold rather than after, so a cleared wheel
    // track is genuinely last to hold snow instead of holding a faded copy of it.
    float lvl = mix(1.15, -0.12, clamp(uSnow, 0.0, 1.0));
    // ⚠ CAPPED AS WELL AS FLOORED, WHICH THE PUDDLE FIELD BELOW DOES NOT NEED AND THIS DOES. The
    // floor is the puddle shader's own trick — a threshold on a world-space field crawls as the
    // camera moves, so the band is widened to about a pixel wherever it is. The CAP is because this
    // field covers the whole street rather than a few hollows in it: at the far end of a road one
    // pixel spans several tiles, 'fwidth' goes past the width of the field itself, and the
    // smoothstep stops being an edge and becomes a ramp across the entire road — which reads as fog
    // lying on the tarmac rather than as snow.
    float band = clamp(fwidth(drift) * 1.6, 0.05, 0.30);
    snowW = smoothstep(lvl, lvl + band, 0.5 + drift) * clamp(keep, 0.0, 1.0);
    // ⚠ AND THE WHEELS CUT IT BACK — before the clamp and before anything reads it, because snowW
    // also suppresses the standing water below, and a cleared track SHOULD be allowed to hold
    // slush again.
    //
    // ⚠ AND THE CUT IS TOTAL. It used to stop at 0.88, and an eighth of the cover left lying in the
    // rut is not a wheel track — it is a smear of the same grey the rest of the street is wearing.
    // What a tyre does is take the snow OFF, so the fragment falls all the way back through the mix
    // at the bottom of main() and hands back the road that is actually there: its own palette, its
    // wetness, the water standing in it and the light landing on it.
    if (uNTrack > 0) {
      float tfp = max(fwidth(vWorld.x), fwidth(vWorld.y)) * 0.5;
      snowW *= 1.0 - trackCut(vWorld.xy, tfp);
      pm = printMark(vWorld.xy, tfp, uPrintLight);
    }
    snowW = clamp(snowW, 0.0, 1.0);
  }

  float pud = 0.0;
  // ⚠ PUDDLES ARE A CARRIAGEWAY THING, AND THEY USED TO BE EVERYWHERE THE GROUND PASS DREW.
  // The note that used to sit here said there was no paved test and none was needed, because only
  // road and pavement tiles emit ground quads at all — true, and it takes "paved" to mean "road".
  // An apron, a forecourt and a depot hardstand are all 'field' and they all emitted quads, so a
  // swept concrete yard grew standing water in it exactly as a gutter did. Water runs to the
  // camber and lies in the ruts; a yard that is drained and swept does not hold a pool the size of
  // a truck. The flag rides per vertex because the alternative is the LUT, which this pass does not
  // have and should not grow — the producer already knows which surface it is emitting.
  if (uWet > 0.001 && vRoad > 0.5) {
    // ⚠ THE SCALE IS THE ONLY THING THAT SETS HOW BIG A PUDDLE IS, and it is a SLIDER now rather
    // than a constant. Swept over a 28-tile patch with the field labelled into connected pools:
    // 0.9 gives 149 pools of median 0.76 tiles² with one of 3.7, 1.5 gives 357 of median 0.36 with
    // the largest 1.68, 1.9 gives 550 of median 0.19.
    //
    // ⚠ THE "PAST 1.5 IT READS AS SPECKLE" NOTE THAT USED TO BE HERE WAS A JUDGEMENT MADE AT A
    // DIFFERENT GAIN. It was written when the reflection was clipping (glMirror 32, since halved),
    // and a saturated pool reads as a blob whatever size it is — so "speckle" was partly the clip
    // talking. Asked for smaller and more numerous from a cab, the default moved to 1.9; 1.5 is the
    // old picture and the slider still reaches it.
    //
    // It is a knob because this is a look decision and this renderer's own rule is that those get
    // made by eye. Hard-coding it meant nobody could compare two settings without a rebuild.
    vec2 pw = (vWorld.xy + uWc) * max(0.2, uPudScale);
    // ⚠ AND A DOMAIN WARP DOES NOTHING HERE, WHICH IS A MEASURED RESULT AND NOT AN OMISSION. A
    // product of sines is separable, so the obvious complaint about this field is that its contours
    // are a plaid of lozenges on the world axes — and the obvious fix is to offset the sample point
    // by a second, slower wave. It was written, and then swept at amplitudes 0 to 2.0 across warp
    // frequencies from a quarter of the field's to its own: coverage, pool count, median size,
    // largest pool and perimeter-to-area were IDENTICAL to three figures at every setting. Warping
    // the domain of a stationary field gives another stationary field — it moves each pool and
    // leaves the statistics of the set exactly where they were. Two sines a fragment for a picture
    // nothing could tell apart. If the plaid ever needs breaking it needs a different FIELD, not a
    // distorted one.
    float nA = sin(pw.x * 1.7 + sin(pw.y * 1.3) * 1.9) * sin(pw.y * 1.5 + sin(pw.x * 1.1) * 1.7);
    float nB = sin(pw.x * 4.1 + 2.0) * sin(pw.y * 3.7 - 1.0);
    // A third octave, for the EDGE and not for the body: it is what stops a shoreline being a
    // smooth oval once the transition below is narrow enough to show one. Measured, it carries the
    // pools to about 1.8x a disc's perimeter for their area — ragged like water in a hollow rather
    // than stamped out with a cutter.
    float nC = sin(pw.x * 9.3 - 1.1) * sin(pw.y * 8.7 + 2.2);
    float hollow = nA * 0.62 + nB * 0.27 + nC * 0.11;   // -1..1, low ground is high here
    // ── ⚠ AND ON A CARRIAGEWAY THE GROUND IS NOT NOISE. IT IS A ROAD. ───────────────────────────
    //
    // The field above is isotropic, which means the water lands in blobs that have no relationship
    // to the kerb, the crown, the lane it is in or the direction of travel. That reads as spilt
    // paint rather than as rain, and it is the whole of the 'why do the puddles look haphazard'
    // report. What a road actually does with water is three things, and all three are functions of
    // ONE variable, the distance across the carriageway:
    //
    //   CAMBER  the crown is the high point and the surface falls away either side, so nothing
    //           stands in the middle of a lane that is not rutted. Quadratic, because a crown is.
    //   GUTTER  the channel against the kerb takes the whole crossfall and is where water is
    //           deepest, stands longest and dries last. This is the single strongest term, and it
    //           is why a wet street reads as two bright ribbons down its edges.
    //   RUTS    traffic wears two depressions per lane into the travelled way, and those hold
    //           water once they are deep enough to. It is the reason a wet road photographs as
    //           stripes ALONG it rather than as patches on it, and the reason aquaplaning is a
    //           wheel-path problem rather than an everywhere problem.
    //
    // ⚠ THE NOISE STAYS, AND IT HAS TO. The cross-section says where water COLLECTS; it does not
    // say where the road happens to sag, where a gully is blocked, where a trench was backfilled
    // or where a patch has settled. Without the noise this draws four perfect ribbons down every
    // street in the city, which is a different kind of wrong from the one being fixed.
    //
    // ⚠ AND THE LANE PITCH IS IN TILES, NOT NORMALISED. The marking pass lays a lane line every
    // half tile whatever the carriageway's width, so a rut phase taken in tiles lands in the same
    // place in every lane of a one-tile street and a four-tile artery alike. Normalise it and the
    // ruts stretch with the road, which puts them under the lane lines on a wide one.
    // ⚠ AND ALL THREE STOP AT THE KERB, WHICH IS NOT THE SAME AS BEING CLAMPED AT IT. The kerb is
    // the edge of the TRAFFICKED surface, and the pavement band beyond it comes through this same
    // shader as paint laid on the road. Clamping 'a' at 1 would hand the whole footway the gutter
    // term at full strength and a set of wheel ruts it has never had a wheel in — a pavement
    // standing in more water than the road it edges. Past the kerb every structural term falls
    // away and what is left is the isotropic field, which is the right answer for a footway: it
    // does hold water, in whatever happens to have sunk.
    if (uPudRoad > 0.0 && vKerb > 0.001) {
      float a = abs(vLat) / vKerb;                       // 0 at the crown, 1 at the kerb
      float onRoad = 1.0 - smoothstep(0.98, 1.22, a);
      float camber = min(a, 1.0) * min(a, 1.0);
      float gutter = smoothstep(0.72, 0.99, a) * (1.0 - smoothstep(1.00, 1.30, a));
      // ⚠ THE LANE COUNT IS DERIVED FROM THE CARRIAGEWAY, NOT A FIXED PITCH IN TILES. A first cut
      // took the rut phase straight off vLat with a half-tile period, which is the pitch the
      // marking pass lays lane lines at on a wide block and is NOT the pitch on a one-tile street
      // — that one is under two thirds of a lane wide in total, so the tracks landed off the
      // tarmac and the only rut left on the road was half of one. Rounding the half-width to whole
      // lanes puts a pair of tracks in every lane of a one-tile street and of a four-tile artery
      // alike, which is what traffic actually wears.
      float lanes = max(1.0, floor(vKerb / LANE_W + 0.5));
      float phase = fract(a * lanes);                    // 0..1 across one lane, from the crown out
      float rut = exp(-pow((phase - 0.30) * 6.0, 2.0)) + exp(-pow((phase - 0.70) * 6.0, 2.0));      // ⚠ THE THREE WEIGHTS ARE AN ORDER OF FILLING, NOT A LOOK. What they have to say is which
      // part of the road holds water FIRST as the level comes up, and the real answer is not in
      // doubt: the gutter takes the entire crossfall, so it is wet in a shower that leaves the
      // rest of the carriageway merely damp; the wheel ruts go next, once there is more falling
      // than the gullies are taking; and the middle of an unrutted lane is the last place on a
      // street to hold anything, because the camber is there to make sure of it.
      float road = camber * 0.25 * onRoad + gutter * 0.62 + rut * 0.45 * onRoad;
      // ⚠ AND THE NOISE HAS TO BE THE SMALLER HALF OR NONE OF THAT SURVIVES. At an even split the
      // field still chose where the water went and the cross-section only nudged it: measured, the
      // puddles landed in the same places with the structure on and off. It is a texture on top of
      // a drainage model, not a partner to it.
      hollow = mix(hollow, road * 0.95 + hollow * 0.30, uPudRoad);    }    // ⚠ AND THE FLOOR IS 0.30 BECAUSE THAT IS WHERE A DOWNPOUR STOPS, NOT WHERE IT STARTS. The
    // level is what the rain raises, so this number is only ever reached at uWet 1 and the whole
    // shower happens above it: 0.2 of a shower wets 0.3% of the road, 0.35 wets 1.1%, 0.6 wets
    // 5.4%, and a full downpour 25%. A few damp hollows, then real puddles, then a street with
    // water lying in it — and never a sheet, which is what the level floor is guarding.
    float level = mix(0.86, 0.20, uPond);   // was 0.94..0.24: a steady shower showed almost none
    // ── ⚠ A SHORELINE, NOT A GRADIENT ───────────────────────────────────────────────────────────
    //
    // The transition used to be 0.30 wide against a field that only spans −1..1, so a "puddle" was
    // most of a slow ramp and the road read as mottled damp rather than as water lying in shapes.
    // Water has an EDGE — it fills a hollow to a level and stops — and that edge is most of what
    // makes a puddle look like an object rather than a stain.
    //
    // ⚠ AND THE EDGE IS WIDENED BY THE SCREEN, NOT BY A CONSTANT. A hard threshold on a world-space
    // field is the classic shimmer: at the far end of a street one pixel spans several tiles of
    // 'hollow', the test lands on a different side of the line every frame the camera moves, and
    // the road crawls. 'fwidth' is how much this fragment's own neighbours differ, so the band is
    // always about a pixel wide wherever it is — crisp underfoot, anti-aliased at the horizon, and
    // never narrower than the 0.045 that keeps a near shoreline from looking cut with scissors.
    float band = max(0.045, fwidth(hollow) * 1.6);
    pud = smoothstep(level, level + band, hollow);
  }
  // ⚠ AND SNOW TAKES THE WATER WITH IT, WHICH IS NOT A TIDY-UP. Everything below this line
  // describes a surface you can see INTO — the darkening, the smear, the mirrored city, the glint.
  // A covered road is none of those: it is an opaque diffuse white, and a puddle reflecting neon
  // through four inches of snow is the single loudest way this could go wrong. One multiply here
  // reaches all five terms, because all five are derived from 'pud' or from 'uWet'.
  pud *= 1.0 - snowW;

  // ⚠ TWO NUMBERS OUT OF ONE FIELD, because a road in the rain is not dry between its puddles. The
  // whole surface is damp and darker; what the hollows add is STANDING water, which is a different
  // thing optically — damp tarmac scatters, a puddle mirrors. So the darkening is mostly there
  // everywhere and the REFLECTION is almost entirely in the hollows, which is what puts the neon in
  // the puddles rather than smeared evenly down the street.
  // ── A POOL OF LIGHT IS NOT A SURFACE, BUT IT LANDS ON ONE ──────────────────────────────────
  //
  // The additive range is the headlight pool. Everything below describes what water does to a
  // SURFACE and none of it applies to light lying on one — it must not be darkened for being wet,
  // and it must not be replaced by the reflection (which, under ONE/ONE, would add the reflection
  // a second time on top of the road's own).
  //
  // What DOES apply is the other direction: standing water is a mirror, and a mirror under a lamp
  // throws far more of it back at you than rough tarmac does. So the pool is brightened where the
  // pools are — which is the beam finding the puddles rather than lying over them, and it costs
  // one multiply on a term this pass has already computed.
  //
  // ⚠ THE FOG IS ABOVE THIS, deliberately: a beam a long way down the road still recedes into the
  // haze with everything else in the frame.
  if (uSurface < 0.5) {
    // ── …AND IT GLIMMERS ON IT ───────────────────────────────────────────────────────────────
    //
    // A flat multiply makes the pool brighter over the pools, which is true and reads as a stain
    // rather than as water. What a headlamp on standing water actually does is GLINT: the surface
    // is never still, so the bounce arrives as a shifting scatter of highlights rather than as an
    // even lift.
    //
    // See 'waterSparkle' above for the field and for why it is world-phased and cubed. ⚠ IT IS THE
    // SAME FUNCTION THE ROAD SURFACE READS, deliberately: these are two draw calls over one wet
    // road, and a pool twinkling out of step with the water it lies in reads as two effects.
    float glim = pud > 0.01 ? waterSparkle(vWorld.xy + uWc) : 0.0;
    vec3 pc = c * (1.0 + (0.95 + 3.2 * glim) * pud * uWet);
    // The pool's colour and its lift are display values: decoded here at level 2 (see uLinIn).
    if (uLinIn > 0.5) pc = glassLin(pc);
    outColor = vec4(pc * vAlpha, vAlpha);
    return;
  }
  float damp   = uWet * mix(0.34, 1.00, pud);
  // ⚠ 0.02, NOT 0.08 — THE REFLECTION IS THE PUDDLE'S AND ALMOST NOTHING ELSE'S. Eight per cent
  // across the whole wet road is a sheen on every square foot of tarmac, which is the even smear
  // the hollows exist to replace: with a soft-edged field it read as the road reflecting and the
  // puddles being slightly more so. At two per cent the tarmac between them keeps just enough to
  // say it is wet, and what actually mirrors the city is the standing water.
  float mirror = uWet * mix(0.02, 1.00, pud);
  // ⚠ AND THE IMAGE IS CUT TO THE WATER, WHICH 'mirror' IS NOT. That 0.02 floor is a sheen kept on
  // the damp tarmac between the pools so it still reads as wet — the right call for a wash, and the
  // wrong one for an IMAGE. Once the rig went into the reflection buffer, that two per cent meant a
  // faint copy of the TRUCK lying across the whole wet road rather than only in the water: reported
  // as it showing under the truck in parts where the puddle is not.
  //
  // Rough damp tarmac scatters and does not image — that is what 'smear' below is for. So the
  // picture is weighted by the water alone, and the pools cut it out with their own shoreline,
  // which is already anti-aliased a pixel wide wherever it is (see the 'band' above).
  float imgW = uWet * pud;
  // ⚠ AND THE SCATTER IS THE OTHER HALF OF THE SAME SURFACE, WHICH IS WHY IT IS NOT 'mirror'.
  // The streak below is what ROUGH DAMP TARMAC does: it spreads a light out along the ground line
  // from the source to the eye. Standing water does not do that — it holds an image. Scaling the
  // streak by 'mirror' put it at FIFTY TIMES the strength inside a pool that it has between them,
  // which is the exact opposite of the model this pass is built on, and the note above it has said
  // so all along ("a surface cannot both mirror and scatter").
  //
  // The half-measure was to cede '(1 - mirK)' of it to the image. That helps and does not finish:
  // mirK tops out around 0.8 at a cab's grazing angle, so a fifth of a streak at gain 4.5 still
  // lands in the pool — and every light this city puts on a road is sodium, so a fifth of six of
  // them is a broad warm wash sitting in the water. Reported as puddles with a yellow tint.
  //
  // So the streak is weighted by the DRY part of the wet road, and the image has the water to
  // itself. On the tarmac between pools this is the identical number it has always been
  // (pud = 0 gives 0.02 * uWet), so the picture there does not move at all.
  float smear = uWet * 0.02 * (1.0 - pud);
  // ⚠ AND THE SMEAR IS NOT REWEIGHTED WHEN THE MIRROR IS ON, WHICH WAS TRIED AND MEASURED AND TAKEN
  // BACK OUT. The model says it should be: damp tarmac SCATTERS (that is the two-Gaussian smear
  // below) and standing water MIRRORS, they are one surface at two roughnesses, and running both at
  // full strength over the same pixel lights a puddle twice. So a first cut moved the smear onto the
  // tarmac between the puddles and handed the water to the image.
  //
  // Measured, that is a net LOSS. The reflection is real and it is SMALL — on a night street it
  // lands on about 1-2% of the frame, because it only reaches pixels that are road AND have
  // something standing over them to reflect. The smear reaches the whole wet road. Trading all of
  // the second for a sliver of the first took the road's mean luminance from 29.9 to 27.0 and put
  // nothing where the light had been: the street got darker and no reflection appeared.
  //
  // So the mirror is PURELY ADDITIVE, and 'glMirror 0' is the exact picture that shipped rather than
  // a variant of it. The split is still the right model and it becomes worth making the day the
  // image covers enough of the road to pay for the smear it would be replacing.
  if (damp > 0.001) {
    // ⚠ 0.45 AND mix(0.40, 1.00) TOGETHER ARE THE PUDDLE'S CONTRAST AGAINST THE ROAD AROUND IT,
    // and the first pair (0.38 over mix(0.55, 1.00)) was 21% — enough to measure and not enough to
    // look at, a soft mottle rather than standing water. This is 33%: tarmac between the puddles at
    // 0.82 of dry, the puddles themselves at 0.55.
    c *= 1.0 - uWetDark * damp;
    // Slightly cooler as well as darker: a wet surface reflects more sky and less of itself.
    c = mix(c, c * vec3(0.94, 0.98, 1.06), damp * 0.5);
  }
  // ⚠ A REFLECTION IS A GRAZING-ANGLE EFFECT, AND WITHOUT THAT TERM IT COVERS THE MAP FROM THE AIR.
  // The smear below is built for an eye at street level: it runs along the ground vector from the
  // light to the viewer and its length scales with how high the light is. Seen from a cockpit that
  // geometry is meaningless — the ground vector is short, the heights are large, and the result was
  // a single enormous green wash lying across half the city. Reported from the air, and obviously
  // wrong: "way too big and random".
  //
  // Fresnel is the honest fix and it is already the model this renderer uses for water (see the
  // Schlick term in floor.js): look steeply INTO a wet surface and you see the surface; look along
  // it and you see a mirror. A cab's eye is a fifth of a tile up and ten tiles down a street, so cosI is
  // ~0.02 and the term is ~1. A cockpit twenty tiles up looking twenty out gives cosI ~0.71 and the
  // term is ~0.02. The reflections are a thing you see from the road, which is where they belong.
  // ⚠ NO LONGER GATED ON THERE BEING LIGHTS IN THE SIX. The streak loop needs a 'uWetP' entry to
  // smear; the mirror needs only the buffer, and the two share this term. With 'uNWet' 0 the loop
  // below breaks on its first iteration and adds nothing, so the old picture is unchanged.
  float refl = 0.0;
  // ⚠ HOISTED, BECAUSE THE FALLBACK SKY NEEDS THE SAME ANGLE THE FRESNEL TERM DOES. 'cosI' is the
  // cosine of the incidence angle off the water's normal, which is also the SINE of the elevation
  // the reflected ray leaves at — so one number answers both "how much does this reflect" and
  // "what is it pointed at", and the two cannot drift apart into disagreeing about the geometry.
  float cosI = 0.0;
  if (mirror > 0.001) {
    float dEye = length(vWorld.xy - uEye);
    cosI = uEyeH / max(0.001, sqrt(dEye * dEye + uEyeH * uEyeH));
    refl = 0.02 + 0.98 * pow(1.0 - cosI, 5.0);
  }
  // ── THE REFLECTED CITY ─────────────────────────────────────────────────────────────────────
  //
  // One texture fetch, through the same three modulations the smear already earned: the water
  // ('mirror', so it is in the puddles and barely on the tarmac), the Fresnel term (so it is a
  // thing you see from the road and not from a cockpit) and the headroom (so daylight washes it
  // out by arithmetic rather than by a threshold). Nothing here is a second tuning of those.
  // How strongly the water is acting as a mirror at this pixel. Hoisted out of the block below
  // because the STREAK term at the bottom needs it: a surface cannot both mirror and scatter.
  float mirK = 0.0;
  // the rain's grid of drops and how many pixels a cell of it covers (the rings in the reflection below), taken out
  // here because the reflection's branch varies per pixel and a derivative is only defined where every pixel of
  // the quad runs it
  vec2 rainP = (vWorld.xy + uWc) / RAIN_CELL;
  float rainNear = 1.0 - smoothstep(0.06, 0.2, length(fwidth(rainP)));
  if (uReflOn > 0.5 && refl > 0.01) {
    // ── ⚠ IT REPLACES WHAT IS UNDER IT. IT USED TO ADD TO IT. ───────────────────────────────────
    //
    // This was 'c += img * (...) * max(0, 1 - c)', and an ADDITIVE reflection can only ever show
    // you things BRIGHTER than the road. A neon sign is brighter, so signs reflected. A building
    // facade at night is darker, so buildings did not — the mass was genuinely in the buffer and
    // adding near-black to tarmac is a no-op. Reported as "why are signs reflecting but not
    // buildings", and as puddles that are grey: what did come through was pushed up by a gain of 16
    // until it clipped toward white, which throws the hue away. Both are the same line.
    //
    // ⚠ AND THE NOTE THAT CHOSE ADDITIVE NAMED THE CONDITION FOR CHANGING IT. It is on 'mirror'
    // above: a mix was "tried and measured and taken back out" because the image only covered a
    // sliver of road, so trading the smear for it took the road's mean luminance 29.9 → 27.0 and
    // "put nothing where the light had been" — and it closes with "it becomes worth making the day
    // the image covers enough of the road to pay for the smear it would be replacing". Putting the
    // MASS in the reflection buffer is that day: the image went from 1.65% of the road to 5.73%,
    // and from a handful of signs to the city.
    //
    // ⚠ PREMULTIPLIED 'OVER', NOT A LERP. The buffer is premultiplied — 'im.rgb' is already scaled
    // by its own coverage — so an empty pixel has alpha 0 and leaves the road exactly as it was.
    // A naive mix toward 'im.rgb' would darken every wet pixel that has nothing above it to
    // reflect, which is the flat-tint failure this whole pass exists to avoid.
    //
    // ⚠ AND THE HEADROOM TERM IS GONE WITH IT. 'max(0, 1 - c)' was an additive guard against
    // blowing past white, and it was a DESATURATOR: it is per-channel, so on a road that is already
    // bright in one channel it clamped that channel hardest and pulled the reflection toward grey.
    // A composite cannot exceed its own inputs, so nothing here needs holding down.
    // ── AND THE WATER MOVES ─────────────────────────────────────────────────────────────────────
    //
    // A flat mirror in a hollow in a road is the one thing standing water never is: there is always
    // rain landing on it, wind across it, or a truck going past. The reflection is read at a screen
    // position, so bending it is a small offset on that lookup — the cheapest possible version of
    // the effect, and the only one this pass can afford.
    //
    // ⚠ THE WAVES ARE IN WORLD SPACE AND THE OFFSET IS IN SCREEN SPACE, and mixing those up is the
    // whole trap. Drive the phase from the SCREEN and the ripples swim across the road as the
    // camera turns, which reads as a dirty lens rather than as water; drive it from the world, as
    // the puddle field itself already is, and a pool ripples in place while you drive past it.
    //
    // ⚠ SCALED BY 'pud', SO ONLY THE WATER MOVES. The damp tarmac between the pools reflects
    // through the same term at 2% weight, and bending that as well would wobble the whole street.
    //
    // ⚠ AND IT IS DIVIDED BY THE VIEWPORT, so the amplitude is PIXELS rather than UV. A constant in
    // UV is a bend that doubles when somebody halves the resolution dial, which is a look that
    // changes with the performance settings. Both axes use the same divisor, or the ripple is
    // squashed on whichever axis the canvas is longer.
    vec2 ruv = reflUV(gl_FragCoord.xy / uReflVP);   // a kept mirror read where it was drawn (gl/mirror.js)
    if (uRipple > 0.0 && pud > 0.01) {
      vec2 q = (vWorld.xy + uWc) * 2.7;
      float w1 = sin(q.x * 1.9 + uTime * 1.7) * cos(q.y * 2.3 - uTime * 1.3);
      float w2 = sin(q.y * 3.1 - uTime * 2.1) * cos(q.x * 2.7 + uTime * 1.1);
      ruv += vec2(w1, w2) * (uRipple * pud / uReflVP.y);
    }
    // ── AND THE RAIN LANDING IN IT ──────────────────────────────────────────────────────────────
    //
    // While it's raining, drops land in the water: each cell of RAIN_CELL takes one at its own moment (a hash of the
    // cell), at its own spot in the cell, and a ring runs out from it and fades, bending what the puddle reflects
    // outward along the ring. Two layers, offset, so the rings overlap rather than tiling. How often a drop comes
    // follows the rain. In world space like the ripple above, so the rings stay where they land as you go by.
    //
    // ⚠ THINNED OUT WITH DISTANCE ('rainNear'), and gone where a cell is under about five pixels: a ring smaller
    // than a pixel is noise, and noise in a reflection reads as a dirty screen.
    // ⚠ ONLY WHILE IT RAINS ('uRain', the rate falling now), not while the road is merely wet: the puddles go
    // still the moment the shower stops, which is when you'd look for it.
    if (uRain > 0.001 && pud > 0.01 && rainNear > 0.001) {
      vec2 rd = vec2(0.0);
      float rate = 0.55 + 1.1 * uRain;
      for (int k = 0; k < 2; k++) {
        vec2 q = rainP + float(k) * vec2(0.37, 0.61);
        vec2 c = floor(q), f = fract(q) - 0.5;
        float h = fract(sin(dot(c, vec2(127.1, 311.7)) + float(k) * 17.13) * 43758.5453);
        vec2 at = (vec2(fract(h * 13.7), fract(h * 71.3)) - 0.5) * 0.5;
        float age = fract(uTime * rate + h);
        vec2 d = f - at;
        float r = length(d), w = (r - age * 0.45) / 0.05;
        rd += (r > 1e-4 ? d / r : vec2(0.0)) * (exp(-w * w) * (1.0 - age));
      }
      ruv += rd * (RAIN_PX * uRain * pud * rainNear / uReflVP.y);
    }
    vec4 im = texture(uRefl, ruv);
    // ── ⚠ AND WHERE THERE IS NO CITY OVERHEAD, THE WATER IS LOOKING AT THE SKY ──────────────────
    //
    // The reflection buffer holds the CITY and nothing else — it is cleared transparent, so a pixel
    // with no building or sign above it comes back with alpha 0. Composited straight, that left the
    // road exactly as it was: a puddle under open sky reflected NOTHING, and all you saw in it was
    // the warm streak from the lamps. Reported as puddles that are yellow, which they were, because
    // the only thing in them was sodium light.
    //
    // A mirror shows whatever is above it, and above most of a street is sky. So the buffer is
    // composited over the sky first and the result is what the water reflects.
    //
    // ⚠ AND IT IS A GRADIENT, NOT THE HAZE BAND. This read "'uFog' IS THE RIGHT SKY HERE, AND NOT AN
    // APPROXIMATION OF ONE", on the grounds that the Fresnel gate leaves only grazing reflections and
    // a grazing reflection shows the horizon. The first half is true and the conclusion does not
    // follow: Fresnel decides how STRONGLY each pixel reflects, not which pixels are drawn, so the
    // near road is still there and still reflecting — weakly, over the largest area of the frame,
    // and every one of those pixels was being handed the skyline's colour while pointing at the
    // zenith. Measured on a daylit street, the buffer's own content reaches only the far third of
    // the road (rows 190-279 of 400); the other two thirds were a flat wash.
    //
    // ⚠ THE 0.86 IS THE RENDERER'S OWN SKY DOME AND NOT A TASTE CONSTANT. 'drawSky' runs its
    // gradient from 'sky.top' at the top of the canvas to 'sky.hor' at the horizon, while elevation
    // maps to the screen as horizonY * (1 - sin(el) * 0.86) — so the ZENITH sits 86% of the way
    // along that gradient rather than at the end of it. Using 1.0 here would give the water a sky
    // slightly deeper than the one painted above it, which is the kind of disagreement nobody can
    // point at and everybody can see.
    // ⚠ THE STRIP WINS WHERE THERE IS ONE, AND THE GRADIENT IS STILL THE FALLBACK'S FALLBACK — a
    // frame with the horizon off the top of the screen has no band to capture, and a machine that
    // refused the upload has no texture. Both land here with uSkyOn at 0 and get the road that
    // shipped.
    vec3 sky = mix(uSkyHor, uSkyTop, cosI * 0.86);
    if (uSkyOn > 0.5) {
      // v = 1 at the horizon (a grazing ray looks along it) and 0.14 at the zenith, which is where
      // 'drawSky' puts the top of its own gradient — see the 0.86 note above.
      sky = texture(uSky, vec2(gl_FragCoord.x / max(1.0, uReflVP.x), 1.0 - cosI * 0.86)).rgb;
    }
    vec3 img = im.rgb + sky * (1.0 - im.a);
    // The water's own weight. 'uReflGain' is a 0…32 strength where 32 means standing water reflects
    // exactly as hard as the Fresnel term says it should, which at a cab's grazing angle is very
    // nearly a perfect mirror — what the reference boards actually show.
    mirK = clamp(imgW * refl * uReflGain * (1.0 / 32.0), 0.0, 1.0);
    c = c * (1.0 - mirK) + img * mirK;
  }
  if (refl > 0.01 && (uNWet > 0 || uLGOn == 1)) {
    vec3 add = vec3(0.0);
    vec3 glint = vec3(0.0);
    if (uLGOn == 1) {
      // Every light whose streak reaches this cell (gl/lightgrid.js), in place of the road's six.
      uvec2 hc = lgCell(vWorld.xy);
      for (uint k = 0u; k < hc.y; k++) {
        int li = lgAt(hc.x + k);
        vec4 P = lgP(li);
        wetLight(P.xyz, lgC(li).rgb, P.w, uLGStreakW, uLGStreakK, uLGGlintW, uLGGlintK, add, glint);
      }
    } else {
      for (int i = 0; i < MAX_WET; i++) {
        if (i >= uNWet) break;
        wetLight(uWetP[i], uWetC[i], uWetR[i], 1.0, 1.0, 1.0, 1.0, add, glint);
      }
    }
    // ⚠ 4.5 WAS SWEPT, NOT CHOSEN. Measured on a lit street at full wetness, as the share of the
    // frame that moves against a dry road: 1.6 gives 0.96% (there, and invisible), 3.2 gives 3.8%,
    // 6.4 gives 16.7%, 12.8 gives 25% and 25.6 gives 31.5% — and the road is only ~33% of that
    // frame, so the top of that range is every road pixel saturated. 4.5 lands near 8-10%: a strong
    // streak under each sign with dark tarmac still between them, which is what the reference
    // boards actually show.
    // ⚠ A SCREEN-STYLE ADD, NOT A LINEAR ONE, AND THE DIFFERENCE IS WHETHER DAYLIGHT WORKS. A flat
    // plain additive term lifts a bright road exactly as much as a dark one, so once reflections stopped
    // being night-gated a wet road at noon came out BRIGHTER than a dry one — measured at +3.44
    // against a 30% darkening that should have dominated. That is backwards, and it is backwards
    // for a real reason: a light source only reads on a surface darker than itself. There is very
    // little room above bright tarmac for a neon sign to add anything to.
    //
    // The headroom term is that room. On a dark night road it adds nearly the whole term; at noon
    // it adds what is left, which is almost nothing — so the reflection is washed out by daylight
    // on its own, by arithmetic, rather than by a threshold deciding in advance that it should be.
    // ── ⚠ AND A SURFACE CANNOT BOTH MIRROR AND SCATTER ─────────────────────────────────────────
    //
    // Damp tarmac SCATTERS — that is this streak — and standing water MIRRORS. They are one
    // surface at two roughnesses, and running both at full strength over the same pixel lights a
    // puddle twice.
    //
    // This was scaled by 'mirror', which is 1.0 inside a pool and 0.02 between them: the streak
    // was FIFTY TIMES stronger in the water than on the tarmac, which is the model exactly
    // backwards. A cede of '(1 - mirK)' was added to claw it back and could not finish the job —
    // mirK tops out near 0.8 at a cab's grazing angle, so a fifth of six sodium lights at gain 4.5
    // still sat in the pool. Reported from the game as puddles with a yellow tint, which is what
    // a fifth of six sodium lights looks like.
    //
    // 'smear' is the dry half of the same field, so the streak is now where the scattering is and
    // the image has the water to itself. ⚠ THE TARMAC BETWEEN POOLS DOES NOT MOVE: at pud = 0 the
    // weight is 0.02 * uWet, the identical number it has always been.
    //
    // ⚠ AND IT NO LONGER READS 'mirK', so 'glMirror 0' is no longer an exact restoration of the
    // old streak — it takes the image away and leaves the pools with neither. That is the honest
    // shape of the trade now: the water reflects or it is dark, and the smear is the road's.
    c += add * (smear * 4.5 * refl) * max(vec3(0.0), 1.0 - c);
    // ── AND THE HIGHLIGHT IN THE WATER, WHICH TWINKLES ─────────────────────────────────────────
    //
    // Weighted by 'imgW' — the water and nothing else — so the tarmac between the pools is the
    // identical number it has always been and 'uGlint 0' is exactly the picture that shipped.
    //
    // ⚠ THE SPARKLE IS A MODULATION AND NOT THE WHOLE TERM. At '0.35 + 0.65 * spark' a puddle under
    // a lamp is always lit and the crests ride on top of it; driven by the sparkle alone the
    // highlight blinks out between crests, which reads as a strobing road rather than as water.
    //
    // ⚠ AND IT KEEPS THE HEADROOM TERM, for the same reason the streak does: a light source only
    // reads on a surface darker than itself, so a wet road at noon washes this out by arithmetic
    // rather than by a clock deciding in advance that it should.
    //
    // ── ⚠ AND A HIGHLIGHT MAY NOT PAINT WHITE, WHICH IS WHAT IT WAS DOING ───────────────────────
    //
    // The headroom term above was carrying the whole daylight argument and it cannot: it is
    // measured against 'c', and 'c' is the WET road, which this pass has just darkened by 45%. So
    // the brighter the day, the darker the surface the glint is allowed to fill — the wash-out was
    // reasoning about a dry road that is never the one under the water.
    //
    // What that left is 'c + k*(1-c)', which for k >= 1 is EXACTLY 1.0: pure white, per channel, so
    // the hue goes too. And k was routinely far past 1 — 'uGlint' was 50 (see the note on its
    // default, which came down to 8 with this) because 'rgbRaw' colours are small, and the six the
    // road picks reserve two slots for facade WASHES, which are broad and bright and cover a whole
    // carriageway rather than a lane. Measured on a daylit street in
    // front of the Sentinel, against the same street at glint 0: 6.7% of the near ground over
    // luminance 170, peak 255, and the standard deviation of the road 19 -> 56. Reported from the
    // game as puddles showing flat opaque colour with no reflection in them, which is what a
    // saturated additive term looks like — the pools were the brightest thing in the frame and
    // every one of them was the same white.
    //
    // ⚠ THE CAP IS ON THE BRIGHTNESS AND NOT PER CHANNEL. Clamping each channel at 1.0
    // independently is the same bug with an extra step: a sodium lamp is (0.45, 0.32, 0.16) and at
    // 50x all three are over 1, so all three clamp to 1 and the highlight is white again. Dividing
    // by the largest channel holds the RATIO, so what a pool fills with is the lamp's own colour at
    // its own strongest — an amber highlight, never a white hole.
    if (uGlint > 0.0 && imgW > 0.001) {
      float spark = waterSparkle(vWorld.xy + uWc);
      vec3 gcol = glint * (imgW * uGlint * refl * (0.35 + 0.65 * spark));
      float gmax = max(gcol.r, max(gcol.g, gcol.b));
      if (gmax > 1.0) gcol /= gmax;
      c += gcol * max(vec3(0.0), 1.0 - c);
    }
  }
  // ── AND THE SNOW GOES ON TOP OF ALL OF IT ────────────────────────────────────────────────────
  //
  // Last, because it is the surface the light is landing on rather than something happening to the
  // road: everything above describes tarmac, and where this is 1 there is no tarmac to describe.
  //
  // ⚠ IT TAKES THE SKY AND THE HOUR, NOT A WHITE. Snow hands back what is above it, so it is tinted
  // toward the horizon and dimmed by the night exactly as the floor's is: see 'uSnowCol'. It used to
  // take only the tint, so at night it was the brightest surface in the city with no light on it.
  // The lamps still light it: the pool below adds into whatever headroom the dimmed snow leaves.
  //
  // ⚠ AND THE FOG IS ALREADY IN 'c' (it is applied on the first line of main), so the snow is hazed
  // by the same weight before it lands, height fog included, or a snowy street stays crisp at the
  // end of a road that has already dissolved.
  if (snowW > 0.001) {
    vec3 sc = uSnowCol * (1.0 - 0.13 * pm.x) * (1.0 + pm.y);
    if (uLampK.w > 0.5) sc *= gk / max(uLampD.y, 0.02);   // 'uSnowCol' comes with the country's dark in it
    c = mix(c, mix(sc, uFog, gfog), snowW);
  }
  // ── AND THE POOL A LAMP THROWS ON IT ───────────────────────────────────────
  //
  // See the ⚠ on 'uPool'. Light landing on the surface, so it goes after everything that decides
  // what the surface IS — the water, the mirror, the snow — and before the shaft in the air, which
  // never reached the surface at all.
  //
  // ⚠ THE SHAPE IS THE IRRADIANCE AND NOT A GAUSSIAN SOMEBODY FITTED. A point source at height h
  // over a plane lands cos(theta)/r^2 on it, which normalised to 1 directly beneath is
  // h^3 / (d^2 + h^2)^1.5 — and that is the whole of why this reads as a lamp rather than as a
  // disc: it has no edge anywhere. It is 0.35 of its peak a lamp-height out, 0.09 at twice that
  // and 0.014 at four times, so it terminates on its own and needs no cut-off to hide.
  //
  // ⚠ AND THE HEIGHT IS THE LIGHT'S OWN, WHICH IS WHAT MAKES IT DERIVED. 'uWetP[i].z' is already
  // uploaded and the wet streak already reads it for exactly this reason ("a sign three storeys up
  // throws further than a kerb lamp"). So a street lamp lays a pool about its own height across, a
  // doorway lamp a small one at its threshold and a floodlight up a tower a broad one, with one
  // expression and nothing per-light authored.
  //
  // ⚠ THE FLOOR UNDER IT IS NOT COSMETIC. A light sitting ON the ground has h ~ 0, and h^3/r^3 at
  // d -> 0 is a singularity: a white pinhole on the tarmac, which is a worse version of the ball
  // this exists to remove.
  //
  // ⚠ AND 'uSurface' GATES IT, for the reason set out on that uniform: the additive range through
  // this shader is a HEADLIGHT POOL rather than a road, and laying a lamp's irradiance over a beam
  // of light is the same category error as darkening one for being wet.
  //
  // ⚠ THIS PASS AND NOT THE FLOOR, WHICH IS A STATED LIMIT RATHER THAN AN OVERSIGHT. GROUND_FULL
  // draws every road and pavement tile as an opaque quad ON TOP of the floor, so a pool painted
  // into the floor is covered by exactly the surface a street lamp stands on — the same forcing
  // the snow records two blocks up. What that leaves is a lamp at the edge of town lighting its
  // own tarmac and not the grass beside it. The pool is about a lamp-height across and a lamp
  // stands VERGE (0.38 tiles) off its own tile centre, so what reaches the next tile is a seventh
  // of the peak; if that ever reads as an edge, the fix is to hand the floor the same list under
  // its own name — 'seaLights' is the precedent — and not to widen anything here.
  // ⚠ WITH THE LAMP MAP ON (RENDER_TUNE.lampGround) THE LAMPS ARE IN 'gk' ALREADY and none of this runs.
  if (uPool > 0.001 && uLampK.w < 0.5 && (uNPool > 0 || uLGOn == 1) && uNight > 0.01 && uSurface > 0.5) {
    vec3 pool = vec3(0.0);
    if (uLGOn == 1) {
      uvec2 hc = lgCell(vWorld.xy);
      for (uint k = 0u; k < hc.y; k++) {
        int li = lgAt(hc.x + k);
        pool += poolLight(lgP(li).xyz, vec3(poolLum(lgC(li).rgb)));
      }
    } else {
      for (int i = 0; i < MAX_POOL; i++) {
        if (i >= uNPool) break;
        pool += poolLight(uPoolP[i], vec3(poolLum(uPoolC[i])));
      }
    }
    // ⚠ WHAT STANDS UNDER A LAMP TAKES ITS SHARE BACK OUT, which is gl/lampshadow.js's whole design:
    // the sum above can't tell which light has a map, so each mapped lamp's own pool is worked out
    // again and the shadowed part of it subtracted. Clamped, for the grid's unbinned fringe.
    if (uNLsh > 0) {
      for (int j = 0; j < 4; j++) {
        if (j >= uNLsh) break;
        float dark = (1.0 - lampShadow(j, vWorld)) * uLshW[j];
        if (dark > 0.0) pool -= poolLight(uLshP[j], vec3(poolLum(uLshC[j]))) * dark;
      }
      pool = max(pool, vec3(0.0));
    }
    // ⚠ IT ADDS INTO THE HEADROOM RATHER THAN ONTO THE ROAD. 'c + k' saturates a pale kerb to
    // white long before it saturates the tarmac beside it, so a pool crossing a painted line
    // blows the line out and leaves a hard white bar lying across the middle of it. Scaling by
    // what is left holds the ratio between the two, which is what keeps a road marking readable
    // under a lamp — the one place in the city they are most needed.
    // ⚠ AND IT RECEDES INTO THE HAZE, WHICH THE TERMS ABOVE IT DO NOT NEED TO. The fog is folded
    // into 'c' on the first line of main, so everything added after it is added over the haze —
    // and the wet streak gets away with that because its geometry is anchored to the EYE and it
    // falls off with distance on its own. This one does not: its falloff is measured from the
    // LIGHT, so a pool thirty tiles away under its own lamp is at full strength and would punch
    // through a fog the road it is lying on has already dissolved into.
    // ⚠ AND IT SATURATES SOFTLY, BELOW WHITE. With the light grid on, a pixel sums every lamp in
    // its cell rather than a capped six, and on a lit junction four overlapping pools added
    // linearly took the whole carriageway to white. 1 - exp(-x) is the same as x for one lamp's
    // fringe, rolls off where pools overlap, and 0.6 keeps the brightest spot short of white.
    // Pools are white whatever lit them: a neon sign colours its own glass, not the street.
    vec3 lit = 1.0 - exp(-pool * (uPool * clamp(uNight, 0.0, 1.0)));
    c += lit * (0.6 * (1.0 - gfog)) * max(vec3(0.0), 1.0 - c);
  }
  // The end of the display chain (see uLinIn). From here on c is light.
  if (uLinIn > 0.5) c = glassLin(c);
  // ── AND THE LIGHT IN THE AIR OVER THE ROAD ─────────────────────────────────
  //
  // The same integral the buildings take — see gl/fog.js — over the road's own six lights. ⚠ The
  // road and the wall beside it must scatter the same amount or a lamp's cone stops at the kerb,
  // which is why this is the shared function rather than a second one tuned here.
  //
  // ⚠ ADDED LAST, AFTER THE WATER AND THE SNOW. Everything above describes what the SURFACE is
  // doing; this is light that never reached the surface at all, and a shaft folded in earlier
  // would get reflected by the wet road as though it were a thing standing in the street.
  if (uScatter > 0.001 && uNWet > 0) {
    vec3 scat = vec3(0.0);
    for (int i = 0; i < MAX_WET; i++) {
      if (i >= uNWet) break;
  // ⚠ uScatter IS PASSED AS THE DENSITY, AND THE WEATHER IS NOT COUNTED TWICE. The obvious
    // wiring hands the integral the fog's own uFogH and then scales the result by the weather gate
    // as well — which is physically defensible and measures as a QUADRATIC response, because both
    // terms track the same haze. A rainy night came back at 0.14% of the frame against a foggy
    // one's 11.05%, so the weather this whole layer exists for got almost none of it. The gate
    // carries the weather once; the height profile inside still shapes it.
      // Linear at level 2, decoded here rather than on upload because the streak reads uWetC too.
      scat += (uLinIn > 0.5 ? glassLin(uWetC[i]) : uWetC[i]) * lightShaft(vec3(uEye, uEyeH), vWorld, uWetP[i], uWetR[i], uScatter, uFogHScale);
    }
    c += scat;
  }
  // A hull under a cloud: cloudK tops out at the hull's own darkness (0.4), so 2.5x is all of it.
  float va = uOver > 0.5 ? vAlpha * (1.0 - min(1.0, cloudK * 2.5)) : vAlpha;
  outColor = vec4(c * va, va);   // premultiplied, like every other layer on this canvas
}`, 'outColor');


// A quad is `{ p: [[x,y,z] x4], rgb: [0-255 x3] }` in the map window's frame, the same as the mass mesh.
// The light a boot print in the snow is shaded by, the same rule the floor's printMark call
// states in GLSL: the sun while it is up, raking harder the lower it is; the moon at night; and a
// faint fixed key under neither, for the street lamps. [x, y toward it, strength].
function printLight(o) {
  const se = o.sunElev || 0, me = o.moonElev || 0;
  if (se > 0.05 && o.sunDir) return [o.sunDir[0], o.sunDir[1], 1.5 - 1.05 * Math.min(1, se)];
  if (me > 0.05 && o.moonDir) return [o.moonDir[0], o.moonDir[1], 0.6];
  return [-0.62, -0.62, 0.35];
}
export function createGroundLayer(gl) {
  const CAP = handCaptureId('ground', gl);
  const prog = layerProgram(gl, VERT, FRAG, 'ground');

  const loc = {
    pos: gl.getAttribLocation(prog, 'aPos'),
    tile: gl.getAttribLocation(prog, 'aTile'),
    kerbN: gl.getAttribLocation(prog, 'aKerbN'),
    gt: gl.getUniformLocation(prog, 'uGT'),
    rock: gl.getUniformLocation(prog, 'uRock'), gzTex: gl.getUniformLocation(prog, 'uGZTex'), gzK: gl.getUniformLocation(prog, 'uGZK'), gzRect: gl.getUniformLocation(prog, 'uGZRect'), gzWc: gl.getUniformLocation(prog, 'uGzWc'), gzOn: gl.getUniformLocation(prog, 'uGzOn'), roadWc: gl.getUniformLocation(prog, 'uRoadWc'), roadDetail: gl.getUniformLocation(prog, 'uRoadDetail'),
    gf: gl.getUniformLocation(prog, 'uGF'),
    color: gl.getAttribLocation(prog, 'aColor'),
    alpha: gl.getAttribLocation(prog, 'aAlpha'),
    road: gl.getAttribLocation(prog, 'aRoad'),
    lat: gl.getAttribLocation(prog, 'aLat'),
    kerb: gl.getAttribLocation(prog, 'aKerb'),
    viewProj: gl.getUniformLocation(prog, 'uViewProj'),
    fog: gl.getUniformLocation(prog, 'uFog'),
    skyHor: gl.getUniformLocation(prog, 'uSkyHor'),
    skyTop: gl.getUniformLocation(prog, 'uSkyTop'),
    fogNear: gl.getUniformLocation(prog, 'uFogNear'),
    fogFar: gl.getUniformLocation(prog, 'uFogFar'),
    fogAmt: gl.getUniformLocation(prog, 'uFogAmt'),
    pool: gl.getUniformLocation(prog, 'uPool'),
    nightDim: gl.getUniformLocation(prog, 'uNightDim'),
    night: gl.getUniformLocation(prog, 'uNight'),
    nWet: gl.getUniformLocation(prog, 'uNWet'),
    wetP: gl.getUniformLocation(prog, 'uWetP'),
    nPool: gl.getUniformLocation(prog, 'uNPool'),
    poolP: gl.getUniformLocation(prog, 'uPoolP'),
    poolC: gl.getUniformLocation(prog, 'uPoolC'),
    wetC: gl.getUniformLocation(prog, 'uWetC'),
    wetR: gl.getUniformLocation(prog, 'uWetR'),
    wet: gl.getUniformLocation(prog, 'uWet'),
    pudScale: gl.getUniformLocation(prog, 'uPudScale'),
    pond: gl.getUniformLocation(prog, 'uPond'),
    snow: gl.getUniformLocation(prog, 'uSnow'),
    snowCol: gl.getUniformLocation(prog, 'uSnowCol'),
    printLight: gl.getUniformLocation(prog, 'uPrintLight'),
    nTrack: gl.getUniformLocation(prog, 'uNTrack'),
    track: gl.getUniformLocation(prog, 'uTrack'),
    trackHalf: gl.getUniformLocation(prog, 'uTrackHalf'),
    trackW: gl.getUniformLocation(prog, 'uTrackW'),
    trackBox: gl.getUniformLocation(prog, 'uTrackBox'),
    nLid: gl.getUniformLocation(prog, 'uNLid'),
    lid: gl.getUniformLocation(prog, 'uLid'),
    lidBox: gl.getUniformLocation(prog, 'uLidBox'),
    lidFace: gl.getUniformLocation(prog, 'uLidFace'),
    lidSlot: gl.getUniformLocation(prog, 'uLidSlot'),
    pudRoad: gl.getUniformLocation(prog, 'uPudRoad'),
    eye: gl.getUniformLocation(prog, 'uEye'),
    eyeH: gl.getUniformLocation(prog, 'uEyeH'),
    fogH: gl.getUniformLocation(prog, 'uFogH'),
    fogHScale: gl.getUniformLocation(prog, 'uFogHScale'),
    scatter: gl.getUniformLocation(prog, 'uScatter'),
    wc: gl.getUniformLocation(prog, 'uWc'),
    surface: gl.getUniformLocation(prog, 'uSurface'),
    hazeNear: gl.getUniformLocation(prog, 'uHazeNear'),
    hazeFar: gl.getUniformLocation(prog, 'uHazeFar'),
    refl: gl.getUniformLocation(prog, 'uRefl'),
    reflOn: gl.getUniformLocation(prog, 'uReflOn'),
    reflGain: gl.getUniformLocation(prog, 'uReflGain'),
    reflVP: gl.getUniformLocation(prog, 'uReflVP'),
    reflH: gl.getUniformLocation(prog, 'uReflH'), reflRe: gl.getUniformLocation(prog, 'uReflRe'),
    sky: gl.getUniformLocation(prog, 'uSky'),
    skyOn: gl.getUniformLocation(prog, 'uSkyOn'),
    time: gl.getUniformLocation(prog, 'uTime'),
    ripple: gl.getUniformLocation(prog, 'uRipple'),
    rain: gl.getUniformLocation(prog, 'uRain'),
    glint: gl.getUniformLocation(prog, 'uGlint'),
    wetDark: gl.getUniformLocation(prog, 'uWetDark'),
    linIn: gl.getUniformLocation(prog, 'uLinIn'),
  };

  const vao = gl.createVertexArray();
  // One stream, set up once (see gl/stream.js).
  const ATTRS = [[loc.pos, 3, 0], [loc.color, 3, 12], [loc.alpha, 1, 24], [loc.road, 1, 28], [loc.lat, 1, 32], [loc.kerb, 1, 36], [loc.tile, 2, 40], [loc.kerbN, 2, 48]];
  const stream = makeVertexStream(gl, vao, STRIDE, ATTRS, 65536);
  // ── KEPT TILES (windshield.js RENDER_TUNE.groundKeep) ─────────────────────────────────────────
  // A block's floats never change, so with `gt.keep` they stay on the GPU, one arena per draw range,
  // and only the tiles new to the view are sent. Each range draws its kept tiles first and then the
  // streamed quads (dynamic tiles, shadows, the headlight pool), where the stream alone kept the list's
  // order. Base and paint are coplanar per tile and tiles don't overlap, so the order only shows where
  // two translucent quads of different tiles meet.
  let arenas = null, keepOn = false;
  const groupsK = [[], [], [], []];
  let data = new Float32Array(0);
  let count = 0, splitA = 0, splitP = 0, splitB = 0;
  // The light grid's textures and buffers. Its extent is the bounds of the uploaded quads.
  for (const n of LIGHTGRID_UNIFORMS) loc[n] = gl.getUniformLocation(prog, n);
  for (const n of LAMP_GROUND_UNIFORMS) loc[n] = gl.getUniformLocation(prog, n);
  for (const n of PROP_SHADOW_UNIFORMS) loc[n] = gl.getUniformLocation(prog, n);
  loc.propGround = gl.getUniformLocation(prog, 'uPropGround');
  for (const n of FIG_SHADOW_UNIFORMS) loc[n] = gl.getUniformLocation(prog, n);
  loc.figGround = gl.getUniformLocation(prog, 'uFigGround');
  for (const n of CLOUD_SHADOW_UNIFORMS) loc[n] = gl.getUniformLocation(prog, n);
  loc.over = gl.getUniformLocation(prog, 'uOver');
  for (const n of LAMP_SHADOW_UNIFORMS) loc[n] = gl.getUniformLocation(prog, n);
  loc.lgStreakW = gl.getUniformLocation(prog, 'uLGStreakW');
  loc.lgStreakK = gl.getUniformLocation(prog, 'uLGStreakK');
  loc.lgGlintW = gl.getUniformLocation(prog, 'uLGGlintW');
  loc.lgGlintK = gl.getUniformLocation(prog, 'uLGGlintK');
  const lgTex = createLightGridTextures(gl);
  const lgGrid = makeGroundGrid();
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  let gridStats = null;

  const tris = (list) => list.reduce((n, q) => n + (q.gblk ? q._f.n[q._k] : (q.p.length - 2) * 3), 0);
  // The list's tile-fade numbers (windshield.js GROUND_MESH.gt), for draw().
  let gtU = null;
  let gzTag = null, gzTexObj = null;   // the relief's texture for RENDER_TUNE.groundZ

  // ⚠ Filled straight into the typed array, no closure per quad: ~12,000 quads a frame.
  // ⚠ Four ranges in the 2-D pass's order: base (writes depth), paint, add (headlight pool), over
  // (shadows). Reversed, a shadow stops falling across the beam.
  // ⚠ Paint writes no depth: markings are coplanar at ROAD_EPS and flicker if they do.
  function upload(quads) {
    if (CAP) handCapture(CAP, 'upload', arguments);
    const base = [], paint = [], add = [], over = [];
    const L4 = [base, paint, add, over];
    const GT = globalThis.__groundTally;
    if (GT) GT['(uploads)'] = (GT['(uploads)'] || 0) + 1;
    gtU = quads.gt || null;
    keepOn = !!(gtU && gtU.keep);
    for (const g of groupsK) g.length = 0;
    bx0 = Infinity; by0 = Infinity; bx1 = -Infinity; by1 = -Infinity;
    // A block goes into every range it has floats for, at its place in the list, so the order within
    // each range is the order its records would have had. `_k` is the range it stands for there.
    for (const q of quads) {
      if (q.gblk) {
        const F = blockFloats(q);
        // A block at an alpha of its own (`ka`: a park tile in the haze, windshield.js parkGroundKept) is streamed with its
        // alphas scaled; at 1 it's kept like any other.
        const ka = q.ka == null ? 1 : q.ka;
        if (keepOn && ka === 1) {
          // One group per range, made once and kept on the block: the group is its own key.
          const G = q._g || (q._g = F.f.map((src) => { const g = { key: null, floats: src.length, write: (d, o) => { d.set(src, o); return o + src.length; } }; g.key = g; return g; }));
          for (let k = 0; k < 4; k++) if (F.n[k]) groupsK[k].push(G[k]);
          if (F.bb[0] < bx0) bx0 = F.bb[0]; if (F.bb[2] > bx1) bx1 = F.bb[2];
          if (F.bb[1] < by0) by0 = F.bb[1]; if (F.bb[3] > by1) by1 = F.bb[3];
          continue;
        }
        for (let k = 0; k < 4; k++) if (F.n[k]) L4[k].push({ gblk: true, _B: q, _k: k, _f: q._f, _ka: ka });
        continue;
      }
      L4[rangeOf(q)].push(q);
      // `globalThis.__groundTally = {}`: the streamed (not kept) quads' vertices, by their keys
      if (GT) { const k = Object.keys(q).filter((x) => x[0] !== '_').sort().join(','); GT[k] = (GT[k] || 0) + (q.p.length - 2) * 3; }
    }
    const nB = tris(base), nP = tris(paint), nA = tris(add);
    splitA = nB; splitP = nB + nP; splitB = splitP + nA;
    count = splitB + tris(over);
    if (data.length < count * STRIDE) data = new Float32Array(Math.max(count * STRIDE, 1 << 16));
    const d = data;
    let o = 0;
    for (const list of [base, paint, add, over]) for (let qi = 0; qi < list.length; qi++) {
      const q = list[qi];
      if (q.gblk) {
        const F = q._f, src = F.f[q._k];
        d.set(src, o);
        if (q._ka !== 1) for (let j = o + 6, e = o + src.length; j < e; j += STRIDE) d[j] *= q._ka;   // (6: the alpha, see STRIDE)
        o += src.length;
        if (F.bb[0] < bx0) bx0 = F.bb[0]; if (F.bb[2] > bx1) bx1 = F.bb[2];
        if (F.bb[1] < by0) by0 = F.bb[1]; if (F.bb[3] > by1) by1 = F.bb[3];
        continue;
      }
      const p = q.p, c = q.rgb, qa = q.a == null ? 1 : q.a;
      for (let k = 0; k < p.length; k++) {
        const v = p[k];
        if (v[0] < bx0) bx0 = v[0]; if (v[0] > bx1) bx1 = v[0];
        if (v[1] < by0) by0 = v[1]; if (v[1] > by1) by1 = v[1];
      }
      // Optional per-vertex colour (a cliff's vertical gradient) and alpha (a headlight pool's
      // soft edges); most quads give one of each.
      const cs = q.rgbs;
      const as = q.as;
      const r = c ? c[0] / 255 : 0, g = c ? c[1] / 255 : 0, b = c ? c[2] / 255 : 0;
      const rdw = q.rock ? -q.rock : q.road === 2 ? 2 : q.road ? 1 : 0;   // 2: a worn highway (roadDetail), -1: a massif's rock, -2: its scree
      const rda = q.rock && q.ash ? q.ash.map((v) => rdw - ROCK_ASH * v) : null;   // a cliff's ash, a vertex at a time
      const lats = q.lat, kb = q.kerb == null ? 0 : q.kerb;
      // A fan: a shadow hull can have up to eight corners.
      for (let i = 1; i + 1 < p.length; i++) {
        o = putGround(d, o, p[0], 0, cs, r, g, b, as, qa, rda ? rda[0] : rdw, lats, kb);
        o = putGround(d, o, p[i], i, cs, r, g, b, as, qa, rda ? rda[i] : rdw, lats, kb);
        o = putGround(d, o, p[i + 1], i + 1, cs, r, g, b, as, qa, rda ? rda[i + 1] : rdw, lats, kb);
      }
    }
    stream.write(data, count * STRIDE);
    if (keepOn || arenas) {
      if (!arenas) arenas = [0, 1, 2, 3].map(() => createArena(gl, STRIDE, ATTRS));
      for (let k = 0; k < 4; k++) arenas[k].retain(keepOn ? groupsK[k] : null);
    }
    return base.length + paint.length + add.length + over.length;
  }

  // Range k's kept tiles, from its arena (nothing with groundKeep off), then the stream's [first, first + n).
  function drawRange(k, first, n) {
    const A = keepOn && arenas ? arenas[k] : null;
    if (A && A.verts) { gl.bindVertexArray(A.vao); for (const r of A.runs) gl.drawArrays(gl.TRIANGLES, r[0], r[1]); gl.bindVertexArray(vao); }
    if (n > 0) gl.drawArrays(gl.TRIANGLES, first, n);
  }
  const keptVerts = () => (keepOn && arenas ? arenas[0].verts + arenas[1].verts + arenas[2].verts + arenas[3].verts : 0);
  function draw(cam, H, opts = {}) {
    if (CAP) handCapture(CAP, 'draw', arguments);
    if (!count && !keptVerts()) return 0;
    // RENDER_TUNE.glLinear 2: the shader's output is already linear. Float target only (LIN.out), so
    // the mirror pass, which binds an 8-bit buffer with LIN.out at 0, stays on display values.
    const linIn = LIN.out > 0 && opts.linear >= 2;
    gl.useProgram(prog); applyLinOut(gl, prog, linIn ? 0 : LIN.out);
    gl.uniform1f(loc.linIn, linIn ? 1 : 0);
    gl.uniformMatrix4fv(loc.viewProj, false, mat4f(viewProjMatrix(cam, H)));
    // ⚠ Written every frame: a frame with no blocks must not keep the last one's camera.
    const U = gtU;
    gl.uniform4f(loc.gt, U ? U.ox : 0, U ? U.oy : 0, U ? U.sinh : 0, U ? U.cosh : 1);
    gl.uniform3f(loc.gf, U ? U.far : 0, U ? U.blend : 1, U ? U.kerbK : 0);
    // The relief, on unit 12 (7..10 are the lamp maps), as its own texture (the floor's is the floor's): built once per field.
    const gz = opts.gz, rd = gz && gz.height;
    gl.uniform1f(loc.gzOn, rd ? 1 : 0);
    if (rd && rd !== gzTag) { gzTag = rd; gzTexObj = uploadGroundHeight(gl, gzTexObj, rd, 12); }
    bindGroundHeight(gl, loc, 12, gzTexObj, rd, gz && gz.gzK || { gentle: 1, cliff: 1, tier: 0.42 });
    gl.uniform2f(loc.gzWc, gz ? gz.wcx || 0 : 0, gz ? gz.wcy || 0 : 0);
    gl.uniform2f(loc.roadWc, opts.wcx || 0, opts.wcy || 0);
    gl.uniform1f(loc.roadDetail, opts.roadDetail ?? 1);
    const rk = opts.rock, rl = rk && rk.l;
    gl.uniform4f(loc.rock, rl ? rl[0] : 0, rl ? rl[1] : 0, rl ? rl[2] : 1, rl ? rk.k : 0);
    const f = opts.fog || {};
    const c = f.col || [0.5, 0.5, 0.55];
    gl.uniform3f(loc.fog, c[0], c[1], c[2]);
    // Both ends default to the fog colour, so a caller with no sky band gets flat haze.
    const sb = opts.skyBand || {};
    const sh = sb.hor || c, st = sb.top || c;
    gl.uniform3f(loc.skyHor, sh[0], sh[1], sh[2]);
    gl.uniform3f(loc.skyTop, st[0], st[1], st[2]);
    gl.uniform1f(loc.fogNear, f.near == null ? 6 : f.near);
    gl.uniform1f(loc.fogFar, f.far == null ? 34 : f.far);
    gl.uniform1f(loc.fogAmt, f.amt || 0);
    // ⚠ Every uniform here is written every frame, dry or not: a uniform keeps its last value, so
    // skipping one leaves the last frame's streaks or pool on the road.
    gl.uniform1f(loc.pool, opts.pool > 0 ? opts.pool : 0);
    gl.uniform1f(loc.nightDim, opts.nightDim == null ? 1 : opts.nightDim);
    gl.uniform1f(loc.night, opts.night == null ? 0 : opts.night);
    // ⚠ The lights upload on a dry night too: the pool and the light shaft (gated on haze) need
    // them, not just the wet road.
    const wl = (opts.wet > 0 || opts.pool > 0 || opts.scatter > 0 ? opts.wetLights : null) || EMPTY_WET;
    const nw = Math.min(MAX_WET, wl.length);
    // ⚠ Not 'nw ? wet : 0': wetness darkens the road with no light to reflect.
    gl.uniform1f(loc.wet, opts.wet || 0);
    gl.uniform1i(loc.nWet, nw);
    gl.uniform2f(loc.eye, opts.eyeX || 0, opts.eyeY || 0);
    gl.uniform1f(loc.eyeH, opts.eyeH == null ? 0.2 : opts.eyeH);
    gl.uniform1f(loc.fogH, opts.fogH || 0);
    gl.uniform1f(loc.fogHScale, opts.fogHScale > 0 ? opts.fogHScale : 0.5);
    gl.uniform1f(loc.scatter, opts.scatter || 0);
    // The window centre, so puddles are phased on absolute world tiles and don't crawl when the
    // window recentres.
    gl.uniform2f(loc.wc, opts.wcX || 0, opts.wcY || 0);
    if (nw) {
      for (let i = 0; i < nw; i++) {
        const L = wl[i];
        WET_P[i * 3] = L.p[0]; WET_P[i * 3 + 1] = L.p[1]; WET_P[i * 3 + 2] = L.p[2];
        // ⚠ rgbRaw, not rgb (see pickLights): rgb is night-weighted and would stop daylight reflections.
        const lc = L.rgbRaw || L.rgb;
        WET_C[i * 3] = lc[0]; WET_C[i * 3 + 1] = lc[1]; WET_C[i * 3 + 2] = lc[2];
        WET_R[i] = L.r;
      }
      gl.uniform3fv(loc.wetP, WET_P.subarray(0, nw * 3));
      gl.uniform3fv(loc.wetC, WET_C.subarray(0, nw * 3));
      gl.uniform1fv(loc.wetR, WET_R.subarray(0, nw));
    }
    // The pool's own list: every light the walls got, not the road's six.
    const pl = (opts.pool > 0 ? (opts.poolLights || opts.wetLights) : null) || EMPTY_WET;
    const np = Math.min(MAX_POOL, pl.length);
    for (let i = 0; i < np; i++) {
      const L = pl[i], lc = L.rgbRaw || L.rgb;
      POOL_P[i * 3] = L.p[0]; POOL_P[i * 3 + 1] = L.p[1]; POOL_P[i * 3 + 2] = L.p[2];
      POOL_C[i * 3] = lc[0]; POOL_C[i * 3 + 1] = lc[1]; POOL_C[i * 3 + 2] = lc[2];
    }
    gl.uniform1i(loc.nPool, np);
    if (np) {
      gl.uniform3fv(loc.poolP, POOL_P.subarray(0, np * 3));
      gl.uniform3fv(loc.poolC, POOL_C.subarray(0, np * 3));
    }
    gl.uniform1f(loc.hazeNear, opts.hazeNear == null ? 1e9 : opts.hazeNear);
    gl.uniform1f(loc.hazeFar, opts.hazeFar == null ? 1e9 : opts.hazeFar);
    // ⚠ Written every frame, or a dry frame keeps sampling the last wet frame's reflection.
    // ⚠ The texture unit is bound whatever happens: an incomplete unit is undefined on some
    // drivers, so off means uReflOn 0 plus a valid binding.
    const rt = opts.wet > 0 ? opts.reflTex : null;
    const on = rt && opts.reflGain > 0;
    gl.uniform1f(loc.reflOn, on ? 1 : 0);
    gl.uniform1f(loc.reflGain, on ? opts.reflGain : 0);
    gl.uniform1f(loc.pudScale, opts.pudScale > 0 ? opts.pudScale : 1.9);
    // Pond falls back to wet, so a caller with no pond (a bench, the Modelshop) is unchanged.
    gl.uniform1f(loc.pond, opts.pond == null ? (opts.wet || 0) : opts.pond);
    // Snow defaults to 0: a caller that doesn't know about snow gets bare ground.
    gl.uniform1f(loc.snow, opts.snow || 0);
    // The frame's snow colour, night included (see 'uSnowCol').
    const sc = opts.snowCol || SNOW_DAY;
    gl.uniform3f(loc.snowCol, sc[0], sc[1], sc[2]);
    { const pl = printLight(opts); gl.uniform3f(loc.printLight, pl[0], pl[1], pl[2]); }
    // ⚠ Written every frame, even with no tracks: a uniform keeps its last value, so the last
    // path would stay carved in the snow.
    {
      const tk = opts.tracks;
      const tn = tk && tk.pts ? Math.min(MAX_TRACK_PTS, tk.n | 0) : 0;
      gl.uniform1i(loc.nTrack, tn);
      if (tn > 0) {
        gl.uniform4fv(loc.track, tk.pts.subarray(0, tn * 4));
        gl.uniform1f(loc.trackHalf, tk.half); gl.uniform1f(loc.trackW, tk.w);
        gl.uniform4f(loc.trackBox, tk.box[0], tk.box[1], tk.box[2], tk.box[3]);
      }
    }
    // ⚠ Written every frame, for the reason the tracks are.
    {
      const ld = opts.lids;
      const ln = ld && ld.pts ? Math.min(MAX_LID_N, ld.n | 0) : 0;
      gl.uniform1i(loc.nLid, ln);
      if (ln > 0) {
        gl.uniform4fv(loc.lid, ld.pts.subarray(0, ln * 4));
        gl.uniform4f(loc.lidBox, ld.box[0], ld.box[1], ld.box[2], ld.box[3]);
        gl.uniform3f(loc.lidFace, ld.face[0] / 255, ld.face[1] / 255, ld.face[2] / 255);
        gl.uniform3f(loc.lidSlot, ld.slot[0] / 255, ld.slot[1] / 255, ld.slot[2] / 255);
      }
    }
    gl.uniform1f(loc.pudRoad, opts.pudRoad == null ? 1 : opts.pudRoad);
    gl.uniform2f(loc.reflVP, opts.vpW || 1, opts.vpH || 1);
    bindReflReproj(gl, loc.reflH, loc.reflRe, on ? opts.reflH : null);
    gl.uniform1f(loc.time, opts.time || 0);
    gl.uniform1f(loc.ripple, on ? (opts.ripple > 0 ? opts.ripple : 0) : 0);
    gl.uniform1f(loc.rain, on ? Math.min(1, opts.rain > 0 ? opts.rain : 0) : 0);
    // ⚠ Not gated on 'on': the glint needs no reflection buffer, so it survives glMirror 0.
    gl.uniform1f(loc.glint, opts.glint > 0 ? opts.glint : 0);
    // ⚠ Not '|| 0.45': 0 is a legal setting.
    gl.uniform1f(loc.wetDark, opts.wetDark == null ? 0.45 : opts.wetDark);
    // The light grid (RENDER_TUNE.glCluster): streak, glint and pool walk the cell's lights instead
    // of the lists above. Those still upload, since the light shaft reads the six either way.
    let grid = null;
    if (lgTex && opts.gridLights && opts.gridLights.length && bx1 >= bx0) {
      const night = Math.min(1, Math.max(0, opts.night || 0));
      const poolGain = opts.pool > 0 && night > 0.01 && !opts.lampGround ? opts.pool * night : 0;
      const wet = opts.wet > 0 ? opts.wet : 0;
      if (wet > 0 || poolGain > 0) {
        // Footprints are sized by the gains the uniforms below get (see gl/lightgrid.js).
        grid = buildGroundGrid(lgGrid, opts.gridLights, [bx0, by0, bx1, by1],
          { x: opts.eyeX || 0, y: opts.eyeY || 0, h: opts.eyeH == null ? 0.2 : opts.eyeH },
          { wet, glint: opts.glint > 0 ? opts.glint : 0, pool: poolGain, streakW: LIGHTGRID_TUNE.streakW, streakK: LIGHTGRID_TUNE.streakK, glintW: LIGHTGRID_TUNE.glintW, glintK: LIGHTGRID_TUNE.glintK });
        lgTex.upload(grid);
      }
    }
    gridStats = grid && grid.n ? { lights: grid.n, binned: grid.binned, cells: grid.nx * grid.ny, size: grid.size, entries: grid.entries, maxCell: grid.maxCell, cut: grid.cut } : null;
    // Units 3 to 5: the reflection and the sky hold 1 and 2.
    if (lgTex) lgTex.bind(loc, 3, grid); else bindNoLightGrid(gl, loc, 3);
    // Unit 6, past the light grid's 3 to 5. Every draw, on or off: a uniform holds its last value.
    bindPropShadow(gl, loc, 6, opts.prop || null);
    gl.uniform1f(loc.propGround, opts.prop ? opts.prop.ground : 0);
    // Unit 13, past the relief's 12. Every draw, on or off.
    bindFigShadow(gl, loc, 13, opts.fig || null);
    if (loc.figGround) gl.uniform1f(loc.figGround, opts.fig ? opts.fig.ground : 0);
    // Unit 15, past the value noise's 14.
    bindLampGround(gl, loc, 15, opts.lampGround || null);
    // Units 7 to 10. Every draw, on or off, for the prop map's reason.
    bindLampShadow(gl, loc, 7, opts.lamp || null);
    // Unit 11, past the lamp maps' 7 to 10.
    bindCloudShadow(gl, loc, 11, opts.cloudShadow || null, 'ground');
    gl.uniform1f(loc.over, 0);
    gl.uniform1f(loc.lgStreakW, LIGHTGRID_TUNE.streakW > 0 ? LIGHTGRID_TUNE.streakW : 1);
    gl.uniform1f(loc.lgStreakK, LIGHTGRID_TUNE.streakK >= 0 ? LIGHTGRID_TUNE.streakK : 1);
    gl.uniform1f(loc.lgGlintW, LIGHTGRID_TUNE.glintW > 0 ? Math.min(2, LIGHTGRID_TUNE.glintW) : 1);
    gl.uniform1f(loc.lgGlintK, LIGHTGRID_TUNE.glintK >= 0 ? LIGHTGRID_TUNE.glintK : 1);
    gl.uniform1i(loc.refl, 1);
    // ⚠ Unit 2, bound whatever happens, like the reflection; uSkyOn decides.
    const skyT = on ? (opts.skyTex || null) : null;
    gl.uniform1i(loc.sky, 2);
    gl.uniform1f(loc.skyOn, skyT ? 1 : 0);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, skyT);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, on ? rt : null);
    gl.activeTexture(gl.TEXTURE0);
    gl.enable(gl.DEPTH_TEST);
    // ⚠ The eps lifts are worth under one depth unit far out, so the layer z-fights the floor.
    // A polygon offset fixes it; see docs/reference/glass-notes.md#ground-layer-polygon-offset
    gl.enable(gl.POLYGON_OFFSET_FILL);
    // ⚠ Units only, factor 0: an edge-on ground plane's slope makes any factor a huge bias. A knob,
    // because a truck cab needed more than the computed 4 steps.
    gl.polygonOffset(0, opts.groundBias != null ? opts.groundBias : -4);
    gl.depthMask(true);         // the road is a surface (see the top)
    gl.disable(gl.CULL_FACE);   // a road is looked at from above and from a cab at kerb height
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(vao);
    gl.uniform1f(loc.surface, 1);
    gl.depthMask(true); drawRange(0, 0, splitA);
    gl.depthMask(false);
    // The markings, source-over on the surface they are painted on, still a surface as far as the
    // wetness and the reflections are concerned, so uSurface stays 1.
    drawRange(1, splitA, splitP - splitA);
    if (splitB > splitP || (keepOn && arenas && arenas[2].verts)) {
      // ⚠ Additive, alpha included: the buffer is blitted source-over onto the 2-D frame, so a pool
      // over open ground needs coverage or it vanishes.
      gl.blendFunc(gl.ONE, gl.ONE);
      // The pool of light is not a surface; see the ⚠ on uSurface.
      gl.uniform1f(loc.surface, 0);
      drawRange(2, splitP, splitB - splitP);
      gl.uniform1f(loc.surface, 1);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    // The buildings' shadow hulls, unless their real shadows are about to be laid (gl/ground-sun.js).
    if (!opts.noHulls) {
      gl.uniform1f(loc.over, 1);
      drawRange(3, splitB, count - splitB);
      gl.uniform1f(loc.over, 0);
    }
    gl.depthMask(true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindVertexArray(null);
    return (count + keptVerts()) / 6;
  }

  // `grid` is the last frame's light-grid stats, or null when the grid was off or had nothing to bin.
  // The hand-over (glass-120.md phase 5 step 5): see gl/sprites.js. The stream, then the arenas, as the upload writes them.
  const hand = () => ({ s: stream.drain(), ar: arenas ? arenas.map((a) => a.hand()) : null, count, splitA, splitP, splitB, bx0, by0, bx1, by1, keepOn, gtU });
  function take(h) {
    stream.play(h.s);
    if (h.ar) { if (!arenas) arenas = [0, 1, 2, 3].map(() => createArena(gl, STRIDE, ATTRS)); h.ar.forEach((a, k) => arenas[k].take(a)); }
    ({ count, splitA, splitP, splitB, bx0, by0, bx1, by1, keepOn, gtU } = h);
  }
  return { upload, draw, hand, take, get quads() { return count / 6; }, get grid() { return gridStats; } };
}

declareProgram(VERT, FRAG);
