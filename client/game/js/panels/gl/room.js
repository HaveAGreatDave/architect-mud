// GLASS 2 · THE ROOM STAGE'S RENDERER. A flat drawn on its own WebGL2 canvas
// (docs/proposals/room-stage.md, "Renderer"): the batches room-mesh.js builds, lit per pixel.
//
// The suite is drawn by the ballpark, whose room is all baked light. A flat lights itself here
// instead: the vertex colour is the surface times its baked occlusion, and the lamps and the panes
// (each an area light, four points across the glass) light it per pixel, with a specular term by
// material (GLOSS on enamel and glass, METAL on steel, LEATHER, SATIN, CLOTH, MATTE), so the lamp
// switching and the hour turning move the light with no rebuild. Then ACES, the sRGB curve and a
// vignette. With the comic look on (gl/house-style.js) it draws the ink first and bands the light.
//
// ⚠ NO FACE CULLING: the kit's builders don't keep one winding (arena.js's reason).
// ⚠ TEXTURES ARE sRGB. Every painted canvas is uploaded SRGB8_ALPHA8, so a sample is linear light, as
// the vertex colours are (ballpark-mesh.js lin).
//
// ⚠ WITH `see` A PANE IS A HOLE. The canvas is transparent there and the live GLASS view under it
// (panels/room-outlook.js) shows through. Without it, the painted street is looked up by direction.

import { makeVertexStream } from './stream.js';
import { declareProgram, prewarmPrograms, layerProgram } from './programs.js';
import { INK_VS, INK_FS } from './ink.js';
import { comicOn, inkOf, HOUSE } from './house-style.js';
import { STRIDE } from './ballpark-mesh.js';
import { ROOM_LIGHT_GLSL } from './room-light.js';
import { createFigureLayer } from './figure-hd.js';
import { ROOM_SKY_GLSL, setOutsideUniforms } from './room-sky.js';
import { BEAST_VS, BEAST_FS, HALO_VS, HALO_FS } from './beast-light.js';
import { SHUTTER_GLSL, setShutterUniforms, shutterWinC } from './room-shutters.js';
import { createRoomDof, roomDofOn } from './room-dof.js';
import { CAT_STRIDE, CAT_ATTRS, skinVariant } from './cat-gpu.js';
import { timeMethods } from './core/timer.js';
import { multiply } from './core/mat4.js';
import { createRoomPost, ROOM_POST } from './room-post.js';
import { createVatLayer } from './room-vat.js';
import { createBentLayer } from './room-bent.js';
import { createVoidLayer } from './room-void.js';
import { showGain, clubHouseLevel } from './club-show.js';
import { watchLoss } from './core/lost.js';
import { redirectGl } from './core/redirect.js';
import { msaaTarget, target as coreTarget } from './core/target.js';
// the city's faces round a room (room-outlook.js): how many, and the down and up faces' pitch
const PANO_FACES = 6, PANO_TILT = 1.45, PANO_POLE = 1.4,   // room-outlook.js TILT and POLE
  PANO_FADE_MS = 180;
// The sphere a face's picture is laid on to correct it for where you've stepped since it was painted (FS uMode 5), in
// metres round the spot it was painted from: about where the pavement and the people on it are from a shop window.
// Nearer than this is drawn a touch small, further a touch large, and both errors shrink as the face is repainted
// from where you are now.
// ⚠ 15, NOT 6: through a lobby window what you look at is mostly the building across the street. At 6 m, a step of the
// shared paint spot left the old picture and the new one disagreeing, and the fade between them showed both (ghosting).
const PANO_PROXY = 15;
// how far either side of a seam between the city's faces the two are blended, in a face's frame (1 is its half-width): narrow, since the down face
// and the level ones still disagree (GLASS's pitch), and a wide band mixed two cities over each other
const PANO_SEAM = 0.1;

const VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aCol;
layout(location = 4) in float aMat;
uniform mat4 uVP;
out vec3 vPos; out vec3 vNor; out vec2 vUv; out vec3 vCol; flat out float vMat;
invariant gl_Position;
void main() {
  vPos = aPos; vNor = aNor; vUv = aUv; vCol = aCol; vMat = aMat;
  gl_Position = uVP * vec4(aPos, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vNor; in vec2 vUv; in vec3 vCol; flat in float vMat;
uniform sampler2D uTex;
uniform float uBearing;     // the way the room's front wall faces, radians clockwise from north
uniform vec3 uFront;        // the room's front and right, in the frame the eye is in
uniform vec3 uRight;
uniform bool uLive;         // the broadcast: its texture is plain RGBA, so it's decoded here
uniform int uMode;          // 0 plain, 1 textured, 2 a picture (a screen), 3 glass, 4 the view out, 5 the city, 6 paint on a wall, 7 light off a wall, 8 foil on a wall
uniform float uFoilT;       // seconds, for foil's shimmer
uniform vec2 uPanoLens;     // the city's paints: their projection scales, x and y
uniform float uPanoTilt;    // the down and up faces' pitch (room-outlook.js TILT)
uniform float uPanoGround;  // metres from the eye down to the street (room-stage.js panoGround); 0: unknown, the old sphere
// where each face was painted from, in this frame, w 1; w 0 for a face from an unknown spot (room-outlook.js faceAt)
uniform vec4 uPanoEye[6];
uniform vec4 uPanoEyePrev[6]; // where the pictures being faded out were painted from
uniform float uPanoMix[6];    // per face: 0 the old picture, 1 the new
uniform sampler2D uPanoPrev;  // the faces as they were before their last repaint (texture unit 4)
// the LOOK picture (room-outlook.js LOOK): one paint where you're looking, a little wider than the screen, newest of all
uniform sampler2D uLook;      // texture unit 5
uniform float uLookOn;        // 1 while there's a look picture to read
uniform vec2 uLookAP;         // its yaw off the room's front and its pitch, radians, as a face's a and p
uniform vec2 uLookLens;       // its projection scales, as uPanoLens
uniform vec4 uLookEye;        // where it was painted from, as uPanoEye
out vec4 outColor;
${ROOM_LIGHT_GLSL}
uniform float uLampDim;      // how far down the dimmer has a lamp's own face
// A stage's glows (setGlows): up to eight coloured points that light what's round them, a flame on a bench or
// a reaction's light. xyz is where, w how far it reaches; none in an ordinary room, so the loop never runs.
uniform vec4 uStageGlowP[8];
uniform vec3 uStageGlowC[8];
uniform int uStageGlowN;
// The clone vats' light (gl/room-vat.js lights): up to six columns of lit fluid, each its base (xyz) and radius (w),
// its colour (rgb) and height (w), shining on what's round them with the fluid's caustics moving through it (uVatCaus
// 0 on a phone). None in any other room, so the loop never runs.
uniform vec4 uVatP[6];
uniform vec4 uVatC[6];
uniform int uVatN;
uniform float uVatT;
uniform float uVatCaus;
// a vat's caustics where a point is: two layers of bent light, sharp where they cross. Kept small, as it sits in a loop
// the compiler may unroll.
float vatCaustic(vec3 p, vec3 n, float t) {
  vec2 q = (abs(n.y) > 0.6 ? p.xz : (abs(n.x) > abs(n.z) ? p.zy : p.xy)) * 8.5;
  vec2 a = q + vec2(sin(q.y * 1.3 + t * 0.9), cos(q.x * 1.1 - t * 0.7));
  vec2 b = q * 1.6 + vec2(cos(q.y * 0.8 - t * 0.6), sin(q.x * 1.4 + t * 0.8)) * 1.4;
  float c = 1.0 - abs(sin(a.x) * sin(a.y)), d = 1.0 - abs(sin(b.x + 1.3) * sin(b.y));
  return pow(c, 14.0) + pow(d, 18.0) * 0.6;
}
// The room seen from its chrome (bakeProbe): a cube of the room, display-ready, from uProbeP, looked up box-projected
// onto the room's bounds so a reflection stays put on the wall it's of. uProbeOn is 0 in the bake itself and in a
// room with no chrome, and the chrome falls back to its painted room.
uniform samplerCube uProbe;
uniform int uProbeOn;
uniform vec3 uProbeP;
uniform vec3 uProbeMin;
uniform vec3 uProbeMax;
// 1 while the probe itself is drawn: polish (material 49) is left out, since the probe stands inside the trophy it's for
uniform int uProbeBake;
// A mirror (material 48): the room drawn again through it this frame (the mirror pass, display-ready), read where the
// pixel is on the screen. uMirrorPl is the plane that pass was drawn for, n.xyz and d, so a second mirror in the room
// doesn't show the first one's picture. uMirrorOn is 0 in the bake, in the mirror pass itself and with no mirror in view.
uniform sampler2D uMirror;
uniform int uMirrorOn;
uniform vec4 uMirrorPl;
// A direction as east and north.
vec2 compass(vec3 d) {
  float fw = dot(d, uFront), rt = dot(d, uRight), s = sin(uBearing), c = cos(uBearing);
  return vec2(s * fw + c * rt, c * fw - s * rt);
}
${ROOM_SKY_GLSL}
${SHUTTER_GLSL}
// how squarely face i looks along d (1 dead on, 0 at right angles)
float panoFacing(int i, vec3 d) {
  float a = i < 4 ? float(i) * 1.5707963 : 0.0, p = i == 4 ? -uPanoTilt : (i == 5 ? uPanoTilt : 0.0);
  return cos(p) * (dot(d, uFront) * cos(a) + dot(d, uRight) * sin(a)) + sin(p) * d.y;
}
// d0 from your eye, as seen from pe, the spot a face was painted from: the ray corrected for the step between them
vec3 panoRay(vec4 pe, vec3 d0) {
  vec3 d = d0;
  vec3 o = uEye - pe.xyz;
  float oo = dot(o, o);
  // ⚠ THE CORRECTION AIMS AT WHERE THE RAY REALLY LANDS. A fixed sphere PANO_PROXY metres out is right at street
  // level, but thirty floors up nothing is 6 m off: half a step from the spot a face was painted from swung the whole
  // city several degrees, the next repaint snapped it back (the jitter), and two faces painted a step apart, blended
  // at their seam, put two cities over each other (the ghost). Now a ray going down meets the street uPanoGround
  // below, and one going level or up a sphere three times that far (PANO_PROXY at street level).
  if (pe.w > 0.5 && oo > 1e-6) {
    float G = uPanoGround, t;
    float R = max(max(${PANO_PROXY.toFixed(1)}, G * 3.0), sqrt(oo) + 0.5), od = dot(o, d0);
    t = -od + sqrt(max(od * od - oo + R * R, 0.0));
    if (G > 0.0 && d0.y < -0.01) t = min(t, (G + o.y) / -d0.y);
    d = normalize(o + t * d0);
  }
  return d;
}
// d in face i's frame: x and y from -1 to 1 across its square, z how squarely it faces it
vec3 panoNdc(int i, vec3 d) {
  float a = i < 4 ? float(i) * 1.5707963 : 0.0, p = i == 4 ? -uPanoTilt : (i == 5 ? uPanoTilt : 0.0);
  float f = dot(d, uFront), r = dot(d, uRight);
  float ca = cos(a), sa = sin(a), cp = cos(p), sp = sin(p), dh = f * ca + r * sa;
  float fw = cp * dh + sp * d.y;
  // the down and up faces are painted wider than 90° (room-outlook.js POLE)
  return vec3(vec2(r * ca - f * sa, cp * d.y - sp * dh) / max(fw, 0.05) * uPanoLens / (i >= 4 ? ${PANO_POLE.toFixed(2)} : 1.0), fw);
}
// where to read face i along d, a ray already from that face's spot
vec2 panoUV(int i, vec3 d) {
  vec2 ndc = panoNdc(i, d).xy;
  return vec2((float(i) + clamp(ndc.x * 0.5 + 0.5, 0.002, 0.998)) / 6.0, clamp(0.5 - ndc.y * 0.5, 0.0, 1.0));
}
// how far inside face i's square d falls: 0 in the middle, 1 on its edge, more outside it (and behind it)
float panoEdge(int i, vec3 d) {
  vec3 n = panoNdc(i, d);
  return n.z < 0.05 ? 99.0 : max(abs(n.x), abs(n.y));
}
// d in the look picture's frame, as panoNdc for a face at uLookAP
vec3 lookNdc(vec3 d) {
  float a = uLookAP.x, p = uLookAP.y, f = dot(d, uFront), r = dot(d, uRight);
  float ca = cos(a), sa = sin(a), cp = cos(p), sp = sin(p), dh = f * ca + r * sa, fw = cp * dh + sp * d.y;
  return vec3(vec2(r * ca - f * sa, cp * d.y - sp * dh) / max(fw, 0.05) * uLookLens, fw);
}
// ⚠ THE SEAMS ARE BLENDED (uMode 5 below). Each face is its own GLASS paint, with its own sky gradient and painted at
// its own moment, so a hard cut from one face to the next showed the box's edges against the sky. Near a seam the two
// faces that meet there are read and mixed: half and half on the seam, the nearer alone PANO_SEAM (in facing) away.
void main() {
  vec3 base = vCol;
  // a seam between two flat faces jumps the normal inside one pixel block, and read as curve it drew a thin silver
  // highlight along every seam; a real curve turns the normal a little per pixel, a seam a lot per millimetre
  { float cn = length(fwidth(normalize(vNor))), k = cn / max(length(fwidth(vPos)), 1e-5);
    gCurve = smoothstep(0.004, 0.03, cn) * (1.0 - smoothstep(0.12, 0.25, cn)) * (1.0 - smoothstep(60.0, 120.0, k)); }
  // the shutters' depth pass wants panes only (their uv is metres from 100), not the flames, steam or liquids
  if (uShutOnly == 1 && (vUv.x < 50.0 || vMat > 40.5)) discard;
  if (vMat == 43.0) { outColor = fireAt(vUv); return; }
  if (uProbeBake == 1 && vMat == 49.0) discard;
  if (uMode == 5) {
    // the city round the building (room-outlook.js): six GLASS paints side by side, the front, right, back and
    // left of the room, then down and up (pitched uPanoTilt), from one fixed eye, each a 90° square. Looked up by
    // direction, so it stays where it is in the world however you turn or walk, as a real view does. The face is
    // the one facing the pixel most nearly. Already display-ready, so no finish.
    // ⚠ EACH FACE WAS PAINTED FROM ITS OWN SPOT (uPanoEye), not from your eye now, so the ray is corrected for the
    // step between the two before the lookup: carried out to a sphere PANO_PROXY metres round the face's spot (about
    // where the pavement and the people on it are), and the face read toward that point from where it was painted.
    // Read by direction alone, as it was, a face painted at the glass drew a passer-by the size they'd be from the
    // glass wherever in the room you stood. The face is picked, the ray corrected with its spot, and picked again.
    // a face just repainted fades in from the picture it replaced (uPanoMix), each read from its own spot, so a
    // repaint from where you've walked to doesn't hop: what's nearer or further than the proxy lands somewhere new
    // ⚠ ONE CALL SITE. The two faces at a seam, each now and as it was before its last repaint, are four reads,
    // made in one loop through one small panoUV: four inlined copies of a bigger function, with the uniform arrays
    // passed by value, froze a Windows machine for 45 s while D3D compiled the room's shader.
    // ⚠ THE FACES ARE PICKED BY THE CORRECTED RAY, not yours: from the glass, with the faces painted from the room's
    // middle, your ray and the one from the paint spot point well apart, and a face picked by yours was read past its
    // own edge, which clamps and smears. The faces share one spot, so the nearest face's correction serves for picking.
    vec3 d0 = normalize(vPos - uEye);
    // ⚠ THE LOOK PICTURE FIRST. It's painted where you're looking, as often as the worker goes, so it's the newest
    // of everything. A turn reads it by direction like a face, so a paint a frame late still lands where it should.
    // Only past its edge (a fast turn) do the six faces show, blended in over the outer 15% of it.
    vec3 lookC = vec3(0.0); float lookW = 0.0;
    if (uLookOn > 0.5) {
      vec3 ln = lookNdc(panoRay(uLookEye, d0));
      float le = max(abs(ln.x), abs(ln.y));
      if (ln.z > 0.05 && le < 1.0) {
        lookW = 1.0 - smoothstep(0.85, 1.0, le);
        lookC = textureLod(uLook, vec2(ln.x * 0.5 + 0.5, 0.5 - ln.y * 0.5), 0.0).rgb;
        if (lookW > 0.999) { outColor = vec4(fallOver(d0, lookC), 1.0); return; }
      }
    }
    int b0 = 0; float fb = -2.0;
    for (int i = 0; i < 6; i++) { float fw = panoFacing(i, d0); if (fw > fb) { fb = fw; b0 = i; } }
    vec3 dc = panoRay(uPanoEye[b0], d0);
    // ⚠ PICKED BY WHICH SQUARE THE RAY IS INSIDE, NOT WHICH FACE IT FACES MOST. The down and up faces are pitched 83°
    // (GLASS turns no further), so the six aren't a cube: looking steeply down from a penthouse, a ray faced the down
    // face most squarely and still fell outside its square, and the clamped edge smeared across the park. The face it
    // sits deepest inside is read; the next one is mixed in on the seam only where the ray is inside that one too.
    int b1 = 0, b2 = 1; float e1 = 1e9, e2 = 1e9;
    for (int i = 0; i < 6; i++) {
      float e = panoEdge(i, dc);
      if (e < e1) { e2 = e1; b2 = b1; e1 = e; b1 = i; } else if (e < e2) { e2 = e; b2 = i; }
    }
    float w2 = 0.5 * (1.0 - smoothstep(0.0, ${PANO_SEAM.toFixed(2)}, e2 - e1)) * (1.0 - smoothstep(1.0, 1.02, e2));
    float mx = uPanoMix[b1];
    vec3 acc = vec3(0.0);
    for (int k = 0; k < 4; k++) {
      bool second = (k & 1) == 1, prev = k >= 2;
      float wk = (second ? w2 : 1.0 - w2) * (prev ? 1.0 - mx : mx);
      if (wk < 0.002) continue;
      int i = second ? b2 : b1;
      vec2 uv = panoUV(i, panoRay(prev ? uPanoEyePrev[i] : uPanoEye[i], d0));
      acc += wk * (prev ? textureLod(uPanoPrev, uv, 0.0).rgb : textureLod(uTex, uv, 0.0).rgb);
    }
    // ⚠ THE WEATHER GOES OVER THE LIVE VIEW TOO (2026-11-22). Only the painted street (mode 4) had fallOver, so a
    // balcony or a window onto GLASS showed the rain as faint screen-space streaks baked into six faces, or none.
    outColor = vec4(fallOver(d0, mix(acc, lookC, lookW)), 1.0);
    return;
  }
  if (uMode == 4) {
    vec3 d = normalize(vPos - uEye);
    // the painted street, wrapped round: it mirrors every half turn so there's no seam to find
    float az = atan(dot(d, uRight), dot(d, uFront)) / 3.14159265;
    float t = d.y / max(length(vec2(dot(d, uRight), dot(d, uFront))), 0.05);
    outColor = vec4(fallOver(d, finish(texture(uTex, vec2(abs(fract(az * 0.5 + 0.25) * 2.0 - 1.0), clamp(0.62 - t * 0.42, 0.01, 0.99))).rgb)), 1.0);
    return;
  }
  // light off a wall (setDecals 'glow'): the canvas added over the picture, as strong as its vertex colour, lit by
  // nothing in the room, so it shows in the dark
  if (uMode == 7) {
    // a decal set 'oneSided' (gloss, code 4) shows only from in front: a panel hung in the air, painted on both sides
    if (vMat == 4.0 && dot(vNor, uEye - vPos) < 0.0) discard;
    vec4 t = texture(uTex, vUv);
    outColor = vec4(t.rgb * t.a * vCol, 0.0);
    return;
  }
  // foil on a wall (setDecals 'foil'): lettering laid over a picture, lit by nothing in the room. A bright band runs
  // across it as you move and as time goes; from far enough round to the side it's gone, and what's under it shows.
  if (uMode == 8) {
    vec4 t = texture(uTex, vUv);
    if (t.a < 0.01) discard;
    vec3 n = normalize(vNor), e = normalize(uEye - vPos), rt = normalize(vec3(n.z, 0.0, -n.x));
    float side = dot(e, rt), off = abs(side) + 0.35 * max(0.0, abs(e.y) - 0.45);
    float vis = 1.0 - smoothstep(0.5, 0.74, off);
    float along = dot(vPos, rt);
    float band = pow(max(0.0, sin((along * 1.6 + vPos.y * 0.8) * 6.2831853 - side * 12.0 - uFoilT * 0.7)), 14.0);
    float glint = 0.94 + 0.06 * sin(uFoilT * 2.7 + along * 31.0);
    vec3 c = t.rgb * glint * (1.0 + band * 0.8) + vec3(1.0, 0.86, 0.55) * band * 0.3;
    outColor = vec4(c, t.a * vis * clamp(vCol.r, 0.0, 1.0));
    return;
  }
  if (uMode == 1 || uMode == 2) {
    vec3 t = texture(uTex, vUv).rgb;
    base *= uLive ? mix(t / 12.92, pow((t + 0.055) / 1.055, vec3(2.4)), step(0.04045, t)) : t;
  }
  // a tag on the plaster (setDecals): the bake's own alpha is the paint's edge, lit like the wall it's on
  float paintA = 1.0;
  if (uMode == 6) {
    if (vMat == 4.0 && dot(vNor, uEye - vPos) < 0.0) discard;
    vec4 t = texture(uTex, vUv);
    if (t.a < 0.02) discard;
    base *= t.rgb;
    paintA = t.a;
  }
  // frosted glass: the day through it and nothing else
  if (vMat == 41.0) { outColor = vec4(finish(base * (uWinC * 0.3 + vec3(0.03))), 1.0); return; }
  // a lamp, on the dimmer
  if (vMat == 42.0) { outColor = vec4(finish(base * uLampDim), 1.0); return; }
  // a light itself, or a picture: as it is
  if (uMode == 2 || vMat == 40.0) { outColor = vec4(finish(base), 1.0); return; }
  vec3 n = normalize(vNor), v = normalize(uEye - vPos);
  if (dot(n, v) < 0.0) n = -n;
  vec3 diff, spec;
  roomLight(vPos, n, v, vMat, diff, spec);
  for (int g = 0; g < 8; g++) {
    if (g >= uStageGlowN) break;
    vec3 L = uStageGlowP[g].xyz - vPos; float dl = max(length(L), 1e-4), r = uStageGlowP[g].w;
    float fall = clamp(1.0 - dl / r, 0.0, 1.0); fall *= fall;
    vec3 Ld = L / dl;
    diff += uStageGlowC[g] * fall * max(0.0, dot(n, Ld) * 0.8 + 0.2);
    spec += uStageGlowC[g] * fall * pow(max(dot(n, normalize(Ld + v)), 0.0), 40.0) * 0.5;
  }
  for (int k = 0; k < 6; k++) {
    if (k >= uVatN) break;
    // from the nearest point of the column's axis, falling off over a few metres
    vec4 P = uVatP[k], C = uVatC[k];
    vec3 L = vec3(P.x, clamp(vPos.y, P.y, P.y + C.w), P.z) - vPos;
    float dl = max(length(L), 1e-3), fall = smoothstep(3.4, 0.3, dl) / (1.0 + 2.2 * dl * dl);
    if (fall <= 0.0) continue;
    vec3 Ld = L / dl;
    float cs = uVatCaus > 0.5 ? vatCaustic(vPos, n, uVatT + float(k) * 3.7) : 0.4;
    diff += C.rgb * C.rgb * fall * max(0.0, dot(n, Ld) * 0.7 + 0.3) * (0.5 + 0.8 * cs);
  }
  // a liquid (material 44, a stage's props glass): its own colour, lit, and see-through, more so face on
  if (uMode == 3 && vMat == 44.0) {
    // light through a drink, not off it: the colour deepens with depth (base squared-ish), scatters little, and a
    // clear one (water-white gin, vodka) is mostly seen through rather than a pale opaque fill that reads as milk
    float fr = fresnelOf(n, v), lum = dot(base, vec3(0.299, 0.587, 0.114));
    vec3 tr = pow(base, vec3(1.7));
    vec3 lit = tr * (uAmb * 1.6 + diff * 0.55) + tr * 0.22 + spec * 1.5;
    float a = mix(0.82, 0.14, smoothstep(0.55, 0.92, lum)) + 0.2 * fr;
    outColor = vec4(finish(lit), clamp(a, 0.0, 0.95));
    return;
  }
  // steam (material 47, gl/room-plumbing.js): a soft puff, how thick in vUv.x, thinning to nothing at its rim (vUv.y)
  if (uMode == 3 && vMat == 47.0) {
    float rim = clamp(vUv.y, 0.0, 1.0);
    outColor = vec4(finish(base * (0.5 + uAmb * 0.9 + diff * 0.5)), clamp(vUv.x, 0.0, 1.0) * (1.0 - rim) * (1.0 - rim));
    return;
  }
  if (uMode == 3) {
    // the shutters down over a pane, dark or showing a scene (gl/room-shutters.js)
    vec4 sh = shutterAt(diff, spec, fresnelOf(n, v));
    if (uShutOnly == 1) { if (sh.a <= 0.0) discard; outColor = vec4(0.0); return; }
    if (sh.a > 0.0) { outColor = sh; return; }
    // a one-way pane (uv from 400, gl/room-mesh.js ONE_WAY_UV): a two-way mirror, silvered from the side its normal
    // faces and from behind no more than smoked glass, so the dark side sees into the lit one
    if (vUv.x > 350.0) {
      if (dot(normalize(vNor), v) > 0.0) {
        vec3 rf = reflect(-v, n);
        vec3 env = mix(vec3(0.14, 0.11, 0.1), vec3(0.6, 0.6, 0.63), smoothstep(-0.15, 0.45, rf.y));
        outColor = vec4(finish(env * base * 0.7 + spec * 0.9), 0.97);
      } else outColor = vec4(finish(base * 0.05), 0.22);
      return;
    }
    // a doorway's shutter line (uv from 300) is nothing with the shutters up
    if (vUv.x > 250.0) discard;
    vec4 g = roomGlass(spec, fresnelOf(n, v));
    // a pane to the weather (its uv is metres on the glass, from 100): what's on it bends the view
    if (vUv.x > 50.0 && uFall.z > 0.004 && uEye.z <= uOutZ) {
      vec3 dr = paneDrops(vUv);
      vec3 pic = uWinC * 0.2 + 0.1;
      g = vec4(mix(g.rgb, pic * 0.92 + 0.03, dr.z), max(g.a, dr.z * 0.3));
    }
    outColor = g;
    return;
  }
  // a mirror (material 48): the live picture when it's the mirror drawn this frame; otherwise the chrome's soft room
  // off the probe, or a painted room with no probe, so a mirror out of the pass still reads as glass. Its colour is
  // the silvering's tint
  if (vMat == 48.0) {
    if (uMirrorOn == 1 && abs(dot(uMirrorPl.xyz, vPos) - uMirrorPl.w) < 0.02 && dot(normalize(vNor), uMirrorPl.xyz) > 0.95) {
      outColor = vec4(texture(uMirror, gl_FragCoord.xy / uRes).rgb * base, 1.0);
      return;
    }
    vec3 rf = reflect(-v, n), env;
    if (uProbeOn == 1) {
      vec3 sr = sign(rf) * max(abs(rf), vec3(1e-4));
      vec3 fa = max((uProbeMax - vPos) / sr, (uProbeMin - vPos) / sr);
      vec3 dir = vPos + rf * max(0.0, min(min(fa.x, fa.y), fa.z)) - uProbeP;
      env = pow(clamp(textureLod(uProbe, dir, 0.6).rgb / 0.744, 0.0, 1.4), vec3(2.2));
    } else {
      float up = rf.y;
      env = mix(vec3(0.14, 0.11, 0.08), vec3(0.06, 0.06, 0.065), smoothstep(-0.25, -0.03, up));
      env = mix(env, vec3(0.5, 0.5, 0.52), smoothstep(0.0, 0.2, up));
      env += vec3(0.9) * smoothstep(0.7, 0.85, up);
    }
    outColor = vec4(finish(env * base + spec * 0.6), 1.0);
    return;
  }
  // chrome (material 45): a mirror of the room by the reflected ray, a dark floor, the walls, a bright band of
  // ceiling light, tinted by the room's own light and the lamps' highlights, and stronger at a grazing angle
  if (vMat == 45.0) {
    vec3 rf = reflect(-v, n);
    if (uProbeOn == 1) {
      vec3 sr = sign(rf) * max(abs(rf), vec3(1e-4));
      vec3 fa = max((uProbeMax - vPos) / sr, (uProbeMin - vPos) / sr);
      float dd = max(0.0, min(min(fa.x, fa.y), fa.z));
      vec3 dir = vPos + rf * dd - uProbeP;
      // steel, not a mirror: the room comes off the blurred mips, half its colour taken out by the metal's own
      // grey; a brushed (textured) face blurs it further. The bake's flat vignette is taken back out
      vec3 envD = textureLod(uProbe, dir, uMode == 1 ? 2.8 : 1.7).rgb / 0.744;
      vec3 envL = pow(clamp(envD, 0.0, 1.4), vec3(2.2));
      envL = mix(vec3(dot(envL, vec3(0.333))), envL, 0.5);
      float fr = fresnelOf(n, v);
      // a faint grain along the face, so a flat panel reads as worked metal, not glass
      float grain = 0.94 + 0.06 * sin(dot(vPos, vec3(173.0, 61.0, 191.0)));
      vec3 metal = envL * base * mix(0.48, 0.85, fr) * grain + envL * fr * 0.12 + (uAmb + diff) * base * 0.3;
      if (uMode == 1) metal = metal * 0.85 + base * (uAmb + diff) * 0.08;
      outColor = vec4(finish(metal + spec * 1.1), 1.0);
      return;
    }
    float up = rf.y;
    // the floor, warm and dim; a hard bright horizon where the walls and windows are; the walls; the ceiling's light
    vec3 env = mix(vec3(0.16, 0.12, 0.08), vec3(0.05, 0.05, 0.055), smoothstep(-0.25, -0.03, up));
    env = mix(env, vec3(1.05, 1.08, 1.12), smoothstep(-0.03, 0.0, up) * (1.0 - smoothstep(0.1, 0.2, up)));
    env = mix(env, vec3(0.42, 0.43, 0.45), smoothstep(0.12, 0.22, up));
    env += vec3(1.3, 1.32, 1.35) * smoothstep(0.7, 0.85, up) * (1.0 - smoothstep(0.95, 1.0, up));
    // a few vertical streaks of the room's things going by, so a flat panel isn't one flat tone
    env *= 0.8 + 0.35 * smoothstep(0.2, 0.9, sin(dot(rf.xz, vec2(9.0, 7.0)) + vPos.y * 0.7));
    env += (uAmb + diff) * 0.12 + uWinC * 0.05 * smoothstep(-0.05, 0.3, up);
    // steel's softer than chrome: the painted room's contrast pressed down to a grey
    env = mix(vec3(0.36), env, 0.5);
    float fr = fresnelOf(n, v);
    outColor = vec4(finish(env * base * mix(0.6, 0.95, fr) + (uAmb + diff) * base * 0.25 + spec * 1.1), 1.0);
    return;
  }
  // polish (material 49, gl/room-cup.js): chrome or gold as a mirror, the room off the probe's sharpest mips tinted by
  // the face's colour, stronger at a grazing angle, and the lamps' highlights hard and bright on it. A dark face is an
  // engraving: the shine in it is dulled and blurred, so a cut line reads in the metal round it.
  if (vMat == 49.0) {
    vec3 rf = reflect(-v, n);
    float lum = dot(base, vec3(0.3, 0.55, 0.15)), cut = 1.0 - smoothstep(0.05, 0.22, lum);
    vec3 env;
    if (uProbeOn == 1) {
      vec3 sr = sign(rf) * max(abs(rf), vec3(1e-4));
      vec3 fa = max((uProbeMax - vPos) / sr, (uProbeMin - vPos) / sr);
      vec3 dir = vPos + rf * max(0.0, min(min(fa.x, fa.y), fa.z)) - uProbeP;
      env = pow(clamp(textureLod(uProbe, dir, mix(0.7, 2.6, cut)).rgb / 0.744, 0.0, 1.6), vec3(2.2)) * 1.35;
    } else {
      float up = rf.y;
      env = mix(vec3(0.16, 0.12, 0.08), vec3(0.05, 0.05, 0.055), smoothstep(-0.25, -0.03, up));
      env = mix(env, vec3(1.05, 1.08, 1.12), smoothstep(-0.03, 0.0, up) * (1.0 - smoothstep(0.1, 0.2, up)));
      env = mix(env, vec3(0.42, 0.43, 0.45), smoothstep(0.12, 0.22, up));
      env += vec3(1.3, 1.32, 1.35) * smoothstep(0.7, 0.85, up) * (1.0 - smoothstep(0.95, 1.0, up));
    }
    float fr = fresnelOf(n, v);
    // a floor under the reflection, so polished metal in a dark corner is still metal and not a hole
    vec3 c = env * base * mix(0.85, 1.0, fr) + env * fr * 0.2 + (uAmb + diff) * base * mix(0.3, 0.12, cut) + spec * mix(2.2, 0.3, cut);
    outColor = vec4(finish(c), 1.0);
    return;
  }
  // carbon fibre (material 46): a 2x2 twill of 9 mm tows under lacquer, mapped on the face's own metres (vUv), so
  // it's the same on the moving layer. The two sets of tows catch the light out of step, and swap as you move round
  if (vMat == 46.0) {
    vec2 q = vUv * 110.0, c = fract(q);
    bool warp = mod(floor(q.x) + floor(q.y), 4.0) < 2.0;
    float tow = sin((warp ? c.y : c.x) * 3.14159);
    float k = 1.0 - smoothstep(0.35, 1.0, length(fwidth(q)));
    float s = 0.5 + 0.5 * sin(dot(v, vec3(3.1, 1.7, 2.3)) * 2.2 + (warp ? 1.7 : 0.0));
    float h = mix(0.8, (0.45 + 0.55 * tow) * mix(0.55, 1.4, s), k);
    float fr = fresnelOf(n, v);
    outColor = vec4(finish(base * h * (uAmb + diff) + spec * 1.4 + (uAmb + diff) * fr * 0.18), 1.0);
    return;
  }
  outColor = vec4(finish(roomShade(base, diff, spec, vMat)), paintA);
}`;
// ⚠ THE DEPTH PREPASS. The lit shader is the frame's cost (up to 14 lamps and 12 points of window, each a
// pow), and a sofa in front of a wall used to light the wall's pixels too. So the opaque batches lay their
// depth first with this, and the lit pass draws on LEQUAL and shades each pixel once. Both vertex shaders
// keep gl_Position `invariant`, or the two depths differ in the last bit and the walls speckle.
// A layer of an animal's fur (gl/beast-kit.js furShells, material 50..65) lays no depth here: it's mostly holes, cut in
// the beast shader, and its depth would hide the coat and the body under it.
const DEPTH_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 4) in float aMat;
uniform mat4 uVP;
invariant gl_Position;
void main() {
  if (aMat > 49.5 && aMat < 65.5) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  gl_Position = uVP * vec4(aPos, 1.0);
}`;
const DEPTH_FS = `#version 300 es
precision mediump float;
out vec4 outColor;
void main() { outColor = vec4(0.0); }`;
declareProgram(VS, FS, null, { scenes: ['room'] });
declareProgram(INK_VS, INK_FS, null, { scenes: ['room'] });
declareProgram(DEPTH_VS, DEPTH_FS, null, { scenes: ['room'] });
declareProgram(BEAST_VS, BEAST_FS, null, { scenes: ['room'] });
declareProgram(HALO_VS, HALO_FS, null, { scenes: ['room'] });
// a cat, skinned on the GPU (gl/cat-gpu.js): the ink, depth and beast shaders taking its bones
const CAT_INK_VS = skinVariant(INK_VS), CAT_DEPTH_VS = skinVariant(DEPTH_VS), CAT_BEAST_VS = skinVariant(BEAST_VS);
declareProgram(CAT_INK_VS, INK_FS, null, { scenes: ['room'] });
declareProgram(CAT_DEPTH_VS, DEPTH_FS, null, { scenes: ['room'] });
declareProgram(CAT_BEAST_VS, BEAST_FS, null, { scenes: ['room'] });

const ATTRS = [[0, 3, 0], [1, 3, 12], [2, 2, 24], [3, 3, 32], [4, 1, 44]];
const INK_COL = [0.05, 0.045, 0.06];
const NEAR = 0.04, FAR = 120;
// How far behind its body the ink sits, in metres. Only the faces turned away are pushed out
// (ink.js uInkEye): pushed too, a face seen at a slant blacked out whole fridges and ceilings.
const INK_BACK = 0.03;

// ── the camera ──────────────────────────────────────────────────────────────────────────────────
// `cam` is { eye, yaw, pitch, fov (degrees, vertical) }: yaw 0 looks along +z and grows to the left
// (room-layout.js's frame), pitch up is positive.
// `lens` is [x, y], the projection's own scales, for a room drawn over a camera with a lens of its own.
// `out`, a Float32Array(16), is written and returned in place of a new one (the renderer's frame keeps one).
export function roomMatrices(cam, aspect, lens = null, out = null) {
  const m = multiply(roomProj(cam, aspect, lens), roomView(cam));
  return shaken(out ? (out.set(m), out) : new Float32Array(m), cam);
}
function roomView(cam) {
  const y = cam.yaw || 0, p = cam.pitch || 0;
  const f = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
  let r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
  const e = cam.eye;
  // `roll` tilts the picture (the kitchen's dutch angle on the knife), radians
  if (cam.roll) {
    const cr = Math.cos(cam.roll), sr = Math.sin(cam.roll), r0 = r, u0 = u;
    r = r0.map((x, i) => x * cr + u0[i] * sr); u = u0.map((x, i) => x * cr - r0[i] * sr);
  }
  return [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, e), -dot(u, e), dot(f, e), 1];
}
function roomProj(cam, aspect, lens, far = FAR) {
  const near = NEAR, t = 1 / Math.tan(((cam.fov || 70) * Math.PI / 180) / 2);
  return [lens ? lens[0] : t / aspect, 0, 0, 0, 0, lens ? lens[1] : t, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
}
const MIRROR_CS = new Float64Array(24);   // mirrorInView's corners in clip space, reused every frame
// `shake` [x, y] moves the picture in clip space (a hit on the board)
function shaken(vp, cam) {
  if (cam.shake) for (let c = 0; c < 4; c++) { vp[c * 4] += cam.shake[0] * vp[c * 4 + 3]; vp[c * 4 + 1] += cam.shake[1] * vp[c * 4 + 3]; }
  return vp;
}
// THE CAMERA THROUGH A MIRROR in the plane n.x = d: the room reflected in it (R), seen from where you stand, so a
// point drawn with this lands on the screen where its reflection is seen in the glass. The near plane is turned
// into the mirror's own (Lengyel's oblique clipping), so nothing behind the glass (its own wall, the room past it)
// comes into the picture. Null when the eye isn't in front of it.
export function mirrorMatrices(cam, aspect, lens, n, d) {
  // (the far plane pushed well out first: the oblique near plane swings the far one in, and it bit the ceiling off)
  const V = roomView(cam), P = roomProj(cam, aspect, lens, FAR * 40);
  const R = [1 - 2 * n[0] * n[0], -2 * n[0] * n[1], -2 * n[0] * n[2], 0, -2 * n[0] * n[1], 1 - 2 * n[1] * n[1], -2 * n[1] * n[2], 0,
    -2 * n[0] * n[2], -2 * n[1] * n[2], 1 - 2 * n[2] * n[2], 0, 2 * d * n[0], 2 * d * n[1], 2 * d * n[2], 1];
  // the plane in the eye space of V·R: its normal is V's turn of the reflected normal (−n), through V of a point on
  // its reflection. Cut a whisker into the room (n.p = d + 0.003, reflected to d − 0.003), so the glass itself goes
  const k = d - 0.003, ne = [0, 1, 2].map((i) => -(V[i] * n[0] + V[4 + i] * n[1] + V[8 + i] * n[2]));
  const pe = [0, 1, 2].map((i) => V[i] * n[0] * k + V[4 + i] * n[1] * k + V[8 + i] * n[2] * k + V[12 + i]);
  const C = [ne[0], ne[1], ne[2], -(ne[0] * pe[0] + ne[1] * pe[1] + ne[2] * pe[2])];
  if (C[3] >= -1e-4) return null;
  const q = [(Math.sign(C[0]) + P[8]) / P[0], (Math.sign(C[1]) + P[9]) / P[5], -1, (1 + P[10]) / P[14]];
  const s = 2 / (C[0] * q[0] + C[1] * q[1] + C[2] * q[2] + C[3] * q[3]);
  P[2] = C[0] * s; P[6] = C[1] * s; P[10] = C[2] * s + 1; P[14] = C[3] * s;
  const e = cam.eye, side = n[0] * e[0] + n[1] * e[1] + n[2] * e[2] - d;
  return { vp: shaken(new Float32Array(multiply(P, multiply(V, R))), cam), eye: [e[0] - 2 * side * n[0], e[1] - 2 * side * n[1], e[2] - 2 * side * n[2]] };
}
// A point in the room to the picture's pixels, or null behind the eye.
export function projectWith(vp, p, w, h) {
  const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12], y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
  const W = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
  if (W <= 1e-4) return null;
  return { x: (x / W + 1) / 2 * w, y: (1 - y / W) / 2 * h };
}

// `see`: the panes are holes. The canvas is transparent there and a live GLASS view under it is the view out.
const roomContextAttrs = ({ phone = false, see = false } = {}) => ({ antialias: true, alpha: see, premultipliedAlpha: !see, depth: true, powerPreference: phone ? 'low-power' : 'high-performance' });
// ⚠ A ROOM'S CANVAS IS WARMED BEFORE IT'S WANTED. Every Stage open made a new context, and the lit program's first
// LINK_STATUS waited on its compile: about 0.7 s of frozen page each time a room opened, under the veil and then
// as stutters after it. A spare canvas with the room's programs already compiling on the driver's threads
// (KHR_parallel_shader_compile, gl/programs.js) is made while nothing's happening, and the next open takes it.
export function warmRoomCanvas(opts) {
  const c = document.createElement('canvas');
  let gl = null;
  try { gl = c.getContext('webgl2', roomContextAttrs(opts)); } catch { gl = null; }
  if (!gl || !prewarmPrograms(gl, 'room')) { try { gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* gone */ } return null; }
  return c;
}
// why the last createRoomRenderer returned null, as a few short lines for the Stage to show and copy
let roomFailure = null;
export const roomFailureLog = () => roomFailure;
function failureLog(gl, kind, detail, err) {
  const lines = [`room renderer: ${kind}`];
  if (detail) lines.push(detail);
  if (err?.stack) lines.push(...String(err.stack).split('\n').slice(0, 4).map((s) => s.trim()));
  try {
    if (gl) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      lines.push(`gpu: ${dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)}`);
      lines.push(`context lost: ${gl.isContextLost()}`);
    }
  } catch { /* the context is gone */ }
  lines.push(`ua: ${navigator.userAgent}`, `at: ${new Date().toISOString()}`);
  return lines.join('\n');
}
// `gl` (gl-core.md phase 6): a context handed in, GLASS's. The room draws into a target of its own on it (`out`,
// row 0 at the bottom) instead of onto `canvas`, which then only gives the size unless `size()` does; the host
// composites `out.tex`. A handed context is never lost from here.
export function createRoomRenderer(canvas, { phone = false, see = false, quickFigures = false, standIn = true, gl: hostGl = null, size = null } = {}) {
  roomFailure = null;
  let gl = null, why = '';
  const handed = !!hostGl;
  let ms = null, out = null;
  if (handed) gl = redirectGl(hostGl, () => ms || out);
  else {
  const onFail = (e) => { why = e.statusMessage || why; };
  canvas.addEventListener('webglcontextcreationerror', onFail, { once: true });
  try { gl = canvas.getContext('webgl2', roomContextAttrs({ phone, see })); } catch (err) { why = why || err?.message || String(err); }
  canvas.removeEventListener('webglcontextcreationerror', onFail);
  }
  if (!gl) {
    const had1 = (() => { try { return !!document.createElement('canvas').getContext('webgl'); } catch { return false; } })();
    roomFailure = failureLog(null, 'no WebGL2 context', `${why || 'the browser gave no reason'}; WebGL1 ${had1 ? 'available' : 'unavailable too'}`);
    return null;
  }
  try { return build(); } catch (err) {
    console.warn('[room] the 3-D room is unavailable:', err && err.message);
    roomFailure = failureLog(gl, 'build failed', err?.message || String(err), err);
    return null;
  }

  function build() {
    prewarmPrograms(gl, 'room');
    const prog = (vs, fs, label) => { const p = layerProgram(gl, vs, fs, label), u = {}; return { p, u: (n) => (n in u ? u[n] : (u[n] = gl.getUniformLocation(p, n))) }; };
    const LIT = prog(VS, FS, 'room lit'), INK = prog(INK_VS, INK_FS, 'room ink'), DEPTH = prog(DEPTH_VS, DEPTH_FS, 'room depth');
    // the beasts' own light and the halos round what glows on them (gl/beast-light.js)
    const BEAST = prog(BEAST_VS, BEAST_FS, 'room beasts'), HALO = prog(HALO_VS, HALO_FS, 'room halos');
    const CAT_INK = prog(CAT_INK_VS, INK_FS, 'room cat ink'), CAT_DEPTH = prog(CAT_DEPTH_VS, DEPTH_FS, 'room cat depth'), CAT_BEAST = prog(CAT_BEAST_VS, BEAST_FS, 'room cat');
    const layer = () => { const vao = gl.createVertexArray(); return { vao, st: makeVertexStream(gl, vao, STRIDE, ATTRS), n: 0 }; };
    const upload = (L, b) => { L.st.write(b.data, b.n * STRIDE); L.n = b.n; };
    const drop = (L) => { if (!L) return; gl.deleteVertexArray(L.vao); gl.deleteBuffer(L.st.buf); };
    let lost = false;
    const loss = watchLoss(handed ? hostGl.canvas : canvas, { name: 'room', gl: hostGl || undefined, onLost: () => { lost = true; } });   // core/lost.js

    // ⚠ THE MATERIALS ARE HELD LEAST-RECENTLY-USED, UP TO TEX_MAX. Every key ever painted (a wall finish, a sign's
    // face, a poster) stayed on the GPU with its mipmaps for the whole session, so a long evening's walk kept them all
    // (2026-11-25). Using one (a room uploaded, a texture prepared) makes it the newest; past the cap the oldest goes,
    // never one the room on screen or one baked ahead wears. A dropped key is painted again if a room wants it back.
    const tex = new Map(), TEX_MAX = phone ? 64 : 160;
    const useTex = (key, paint) => {
      const t = tex.get(key);
      if (t) { tex.delete(key); tex.set(key, t); return; }
      tex.set(key, texture(paint(key)));
      if (tex.size <= TEX_MAX) return;
      const wearing = new Set();
      for (const r of [room, ...ready.values()]) for (const m of r?.mats || []) wearing.add(m.key);
      for (const k of tex.keys()) {
        if (tex.size <= TEX_MAX) break;
        if (wearing.has(k) || k === key) continue;
        gl.deleteTexture(tex.get(k)); tex.delete(k);
      }
    };
    const texture = (src, { repeat = true, mips = true, format = gl.SRGB8_ALPHA8 } = {}) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, format, gl.RGBA, gl.UNSIGNED_BYTE, src);
      if (mips) gl.generateMipmap(gl.TEXTURE_2D);
      const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      const af = gl.getExtension('EXT_texture_filter_anisotropic');
      if (af && mips) gl.texParameterf(gl.TEXTURE_2D, af.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      return t;
    };
    const refill = (t, src) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src); };

    // what's in the room: the solid batch, one per material, the screens, the glass, the view, and
    // the people: the close-up figures (gl/figure-hd.js, posed by the stage every frame) and a batch
    // the Figure Lab fills with the crowd's body to set beside them
    let room = null, view = null, screen = null, live = null, figures = [];
    const people = layer(), fig = createFigureLayer(gl, { half: phone, panels: true, quick: quickFigures, standIn });
    // what people are handling, posed each frame: a pan on the hob, a camping stove on the floor, a plate in a hand (gl/room-meals.js)
    const props = layer();
    // a locked doorway's door and the reader beside it (gl/room-lock.js), slid by the stage as the lock gives
    const locks = layer();
    // paint on the walls (setDecals): one quad a tag, each with its own baked texture, drawn blended over the plaster
    const decals = layer();
    let decalRuns = [];
    const decalTex = new Map();   // key -> { t, src }
    // an animal on the floor (gl/room-beasts.js), inked like the people and lit by gl/beast-light.js
    const beasts = layer(), halos = layer();
    // the cats (gl/cat-gpu.js): each carve and each part of the eyes uploaded once (catMesh), and each frame only
    // their bones (setCats). A mesh is { body: { vao, n, indexed }, fur: [{ vao, n, layers }], bufs }.
    let cats = [];
    const catMeshes = new Set();
    function catMesh(m) {
      const buf = gl.createBuffer(), bufs = [buf], S = CAT_STRIDE * 4;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, m.data, gl.STATIC_DRAW);
      const vaoOf = (index) => {
        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        for (const [l, n, off] of CAT_ATTRS) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, S, off); }
        if (index) {
          const ib = gl.createBuffer();
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
          bufs.push(ib);
        }
        gl.bindVertexArray(null);
        return vao;
      };
      const h = {
        body: { vao: vaoOf(m.index), n: m.index ? m.index.length : m.verts, indexed: !!m.index },
        fur: (m.fur || []).map((f) => ({ vao: vaoOf(f.index), n: f.index.length, layers: f.layers })),
        bufs,
      };
      catMeshes.add(h);
      return h;
    }
    function freeCatMesh(h) {
      if (!h || !catMeshes.has(h)) return;
      catMeshes.delete(h);
      gl.deleteVertexArray(h.body.vao);
      for (const f of h.fur) gl.deleteVertexArray(f.vao);
      for (const b of h.bufs) gl.deleteBuffer(b);
    }
    // [{ meshes: [handle], rows: Float32Array (12 a bone), breath (metres) }]
    function setCats(list) { cats = (list || []).filter((c) => c?.rows && c.meshes?.length); }
    // every cat through program P: the body and its parts, and with `fur` the shells, one instance a layer
    function drawCats(P, fur = false) {
      for (const c of cats) {
        gl.uniform4fv(P.u('uCatBone'), c.rows);
        gl.uniform1f(P.u('uCatBreath'), c.breath || 0);
        gl.uniform1f(P.u('uCatShells'), 0);
        for (const h of c.meshes) {
          if (!catMeshes.has(h) || !h.body.n) continue;
          gl.bindVertexArray(h.body.vao);
          if (h.body.indexed) gl.drawElements(gl.TRIANGLES, h.body.n, gl.UNSIGNED_INT, 0); else gl.drawArrays(gl.TRIANGLES, 0, h.body.n);
        }
        if (!fur) continue;
        // the coat with alpha-to-coverage (gl/beast-light.js uFurSoft): soft strand edges on the multisampled target,
        // and the canvas's own alpha left as the body wrote it
        gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.colorMask(true, true, true, false);
        gl.uniform1f(P.u('uFurSoft'), 1);
        for (const h of c.meshes) {
          if (!catMeshes.has(h)) continue;
          for (const f of h.fur) {
            if (!f.n || !f.layers) continue;
            gl.uniform1f(P.u('uCatShells'), f.layers);
            gl.bindVertexArray(f.vao);
            gl.drawElementsInstanced(gl.TRIANGLES, f.n, gl.UNSIGNED_INT, 0, f.layers);
          }
        }
        gl.uniform1f(P.u('uFurSoft'), 0);
        gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.colorMask(true, true, true, true);
      }
    }
    // a stage's own see-through props (liquids, gl/lab-matter.js) and its own halos, drawn with the room's glass and halos
    const propsGlass = layer(), stageHalos = layer();
    // the panes of a glass door's leaves (gl/room-mesh.js slideLeaves `glass`), moved with them each frame they move
    const doorGlass = layer();
    const stageGlowP = new Float32Array(32), stageGlowC = new Float32Array(24);
    let stageGlowN = 0;
    // what glows on them lights them: up to eight { p: [x, y, z], c: [r, g, b], r } a frame
    const glowP = new Float32Array(32), glowC = new Float32Array(24);
    let glowN = 0;
    const dropLayers = (r) => { for (const L of [r.solid, r.screen, r.glass, r.view, ...r.mats]) drop(L); };
    const uploadRoom = (m, paint) => {
      const one = (b) => { const L = layer(); upload(L, b); L.kit = b.kit || []; return L; };
      for (const key of m.textured.keys()) useTex(key, paint);
      return { solid: one(m.solid), screen: one(m.screen), glass: one(m.glass), view: one(m.view), mats: [...m.textured].map(([key, b]) => ({ key, ...one(b) })), probeAt: measureProbe([m.solid, ...m.textured.values()]), mirrors: measureMirrors(m.solid), vats: m.vats || [], gantries: m.gantries || [], bent: m.bent || [], voidRoom: m.voidRoom || null };
    };
    // a clone vat's fluid (gl/room-vat.js), made the first time a room has one: simulated near you, and the static
    // fluid room-decor.js baked into the glass skipped while it draws. Null when it can't be made, and the glass as it was.
    let vatLayer;
    const vatsOn = () => !!(vatLayer && room?.vats?.length);
    function vatRoom() {
      if (!room?.vats?.length) { if (vatLayer) vatLayer.setVats([]); return; }
      if (vatLayer === undefined) { try { vatLayer = createVatLayer(gl, { phone }); } catch (err) { console.warn('[room] no fluid in the vats:', err && err.message); vatLayer = null; } }
      if (vatLayer) { vatLayer.setVats(room.vats); vatLayer.setGantries(room.gantries || []); }
    }
    // glass that bends what's behind it (gl/room-bent.js): a balcony's rail panes. Made the first time a room has some;
    // null when it can't be, and the panes are simply not drawn (the rail's gold still is)
    let bentLayer;
    function bentRoom() {
      if (!room?.bent?.length) { if (bentLayer) bentLayer.setPanes([]); return; }
      if (bentLayer === undefined) { try { bentLayer = createBentLayer(gl); } catch (err) { console.warn('[room] no bent glass:', err && err.message); bentLayer = null; } }
      if (bentLayer) bentLayer.setPanes(room.bent);
    }
    // a room with no shell (gl/room-void.js): the field round it and a floor only where something stands, made the
    // first time a room has one. Null when it can't be made, and the room is drawn on the clear colour.
    let voidLayer;
    const voidOn = () => !!(voidLayer && room?.voidRoom);
    function voidSet() {
      if (!room?.voidRoom) { if (voidLayer) voidLayer.setRoom(null); return; }
      if (voidLayer === undefined) { try { voidLayer = createVoidLayer(gl, { phone }); } catch (err) { console.warn('[room] no void:', err && err.message); voidLayer = null; } }
      if (voidLayer) voidLayer.setRoom(room.voidRoom);
    }
    // the room's glass, less each vat's static fluid when the layer is drawing it
    const drawGlass = () => {
      const G = room.glass;
      if (!G.n) return;
      gl.bindVertexArray(G.vao);
      if (!vatsOn()) { gl.drawArrays(gl.TRIANGLES, 0, G.n); return; }
      const cut = room.vats.map((v) => v.glass).filter((g) => g && g[1] > 0 && g[0] + g[1] <= G.n).sort((a, b) => a[0] - b[0]);
      let at = 0;
      for (const [a, n] of cut) { if (a > at) gl.drawArrays(gl.TRIANGLES, at, a - at); at = Math.max(at, a + n); }
      if (G.n > at) gl.drawArrays(gl.TRIANGLES, at, G.n - at);
    };
    // ⚠ A ROOM UPLOADED AHEAD (room-stage.js composes the rooms past the next doorway with their shells during the
    // bake). The upload and the probe's pass over every vertex were most of what a crossing still cost once the
    // meshes were baked; a prepared room is swapped in by the mesh object, so setRoom on a mesh that wasn't
    // prepared uploads as it always did. Kept by mesh object, a few at most; dropPrepared frees the ones not taken.
    const ready = new Map(), READY_MAX = phone ? 2 : 4;
    function prepareRoom(m, paint) {
      if (ready.has(m)) return;
      ready.set(m, uploadRoom(m, paint));
      for (const [k, r] of ready) { if (ready.size <= READY_MAX) break; ready.delete(k); dropLayers(r); }
    }
    function dropPrepared() { for (const r of ready.values()) dropLayers(r); ready.clear(); }
    function setRoom(m, paint) {
      if (room) dropLayers(room);
      room = ready.get(m) || uploadRoom(m, paint);
      ready.delete(m);
      placeProbe(room.probeAt);
      vatRoom();
      bentRoom();
      voidSet();
    }
    // ── the chrome's probe ──────────────────────────────────────────────────────────────────────
    // A room with chrome in it (material 45) gets a cube of itself to reflect: placed between the chrome and the
    // middle of the room at about eye height, its box the room's own bounds (six metres at most round it), drawn
    // from there six ways at a small size and mipped. No chrome, no probe, no cost.
    let probe = null;
    gl.useProgram(LIT.p); gl.uniform1i(LIT.u('uProbe'), 1); gl.uniform1i(LIT.u('uProbeOn'), 0); gl.uniform1i(LIT.u('uProbeBake'), 0);
    const dropProbe = () => { if (probe) { gl.deleteTexture(probe.t); gl.deleteFramebuffer(probe.fb); gl.deleteRenderbuffer(probe.rb); if (probe.still) { gl.deleteTexture(probe.still.t); gl.deleteFramebuffer(probe.still.fb); probe.still.rb.forEach((r) => gl.deleteRenderbuffer(r)); } } probe = null; };
    // the room's still part (walls, floor, fittings, the screen) baked once into a cube of its own with each face's
    // depth kept, so a sweep copies that face over and draws only the people, props and locks on top, not the room
    // again. The still cube itself is redrawn a face at a time every fourth sweep, for the daylight and the lamps.
    function stillCube(size) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
      gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 1, gl.RGBA8, size, size);
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const rb = [0, 1, 2, 3, 4, 5].map(() => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, size, size); return r; });
      return { t, fb: gl.createFramebuffer(), rb, ok: false, sweeps: 0 };
    }
    function measureProbe(batches) {
      const fl = STRIDE, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], cs = [0, 0, 0], ps = [0, 0, 0];
      let nc = 0, np = 0;
      for (const b of batches) {
        const d = b.data;
        for (let i = 0; i < b.n; i++) {
          const o = i * fl;
          for (let k = 0; k < 3; k++) { const x = d[o + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
          if (d[o + 11] === 45) { cs[0] += d[o]; cs[1] += d[o + 1]; cs[2] += d[o + 2]; nc++; }
          else if (d[o + 11] === 49) { ps[0] += d[o]; ps[1] += d[o + 1]; ps[2] += d[o + 2]; np++; }
        }
      }
      // polish (a trophy, gl/room-cup.js) is the room's showpiece: the probe stands in the middle of it, which its own
      // bake leaves out (uProbeBake), so it mirrors the room round it from where it is
      if (np) {
        const p = ps.map((x) => x / np);
        const min = [Math.max(lo[0], p[0] - 6) - 0.01, -0.01, Math.max(lo[2], p[2] - 6) - 0.01], max = [Math.min(hi[0], p[0] + 6) + 0.01, Math.min(hi[1], 4) + 0.01, Math.min(hi[2], p[2] + 6) + 0.01];
        return { p, min, max };
      }
      if (!nc) return null;
      const c = cs.map((x) => x / nc), mid = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
      // the floor is y 0 (the batch reaches below it: the view, the ground outside), the ceiling whatever's above, four metres at most
      const p = [c[0] + (mid[0] - c[0]) * 0.4, Math.max(1.1, Math.min(1.7, c[1])), c[2] + (mid[2] - c[2]) * 0.4];
      const min = [Math.max(lo[0], p[0] - 6) - 0.01, -0.01, Math.max(lo[2], p[2] - 6) - 0.01], max = [Math.min(hi[0], p[0] + 6) + 0.01, Math.min(hi[1], 4) + 0.01, Math.min(hi[2], p[2] + 6) + 0.01];
      return { p, min, max };
    }
    function placeProbe(at) {
      if (!at) { dropProbe(); return; }
      const { p, min, max } = at;
      if (!probe) {
        const size = phone ? 64 : 192, t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
        gl.texStorage2D(gl.TEXTURE_CUBE_MAP, Math.floor(Math.log2(size)) + 1, gl.RGBA8, size, size);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        for (const a of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_CUBE_MAP, a, gl.CLAMP_TO_EDGE);
        const fb = gl.createFramebuffer(), rb = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, size, size);
        probe = { t, fb, rb, size, at: 0, next: 0, still: phone ? null : stillCube(size) };
      }
      Object.assign(probe, { p, min, max, dirty: true });
      if (probe.still) probe.still.ok = false;
    }
    // ── the mirrors ─────────────────────────────────────────────────────────────────────────────
    // Every flat run of mirror in the room (material 48), one entry a plane: { n, d, lo, hi } with its box. Each
    // frame the one taking most of the picture is drawn into: the room again, through the camera reflected in it
    // (mirrorMatrices), into a target at part of the picture's size, with you in it (setMirrorFigures). The glass
    // reads that back where it is on the screen. No mirror in view, no pass and no cost.
    function measureMirrors(b) {
      const d = b.data, groups = new Map();
      for (let i = 0; i < b.n; i++) {
        const o = i * STRIDE;
        if (d[o + 11] !== 48) continue;
        const l = Math.hypot(d[o + 3], d[o + 4], d[o + 5]) || 1, n = [d[o + 3] / l, d[o + 4] / l, d[o + 5] / l];
        const p = [d[o], d[o + 1], d[o + 2]], dd = dot(n, p), key = n.map((x) => Math.round(x * 40)).join(',') + '|' + Math.round(dd * 50);
        let g = groups.get(key);
        if (!g) groups.set(key, g = { n, sum: 0, cnt: 0, lo: [...p], hi: [...p] });
        g.sum += dd; g.cnt++;
        for (let k = 0; k < 3; k++) { g.lo[k] = Math.min(g.lo[k], p[k]); g.hi[k] = Math.max(g.hi[k], p[k]); }
      }
      return [...groups.values()].slice(0, 12).map((g) => ({ n: g.n, d: g.sum / g.cnt, lo: g.lo, hi: g.hi }));
    }
    // how far off you can be for a mirror to be drawn, and the part of the picture's size it's drawn at
    const MIRROR_REACH = 9, MIRROR_RES = 1;
    let mirror = null, mirrorFigs = [], mirrorSeen = false;
    gl.useProgram(LIT.p); gl.uniform1i(LIT.u('uMirror'), 2); gl.uniform1i(LIT.u('uMirrorOn'), 0);
    function mirrorTarget(w, h) {
      if (!mirror) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);
        mirror = { t, fb: gl.createFramebuffer(), rb: gl.createRenderbuffer(), w: 0, h: 0 };
      }
      if (mirror.w !== w || mirror.h !== h) {
        gl.bindTexture(gl.TEXTURE_2D, mirror.t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindRenderbuffer(gl.RENDERBUFFER, mirror.rb);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, mirror.fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mirror.t, 0);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, mirror.rb);
        // ⚠ and off the unit again: left bound there, the pass that draws into it reads it, and WebGL drops the draws
        gl.bindTexture(gl.TEXTURE_2D, null);
        mirror.w = w; mirror.h = h;
      }
      return mirror;
    }
    const dropMirror = () => { if (mirror) { gl.deleteTexture(mirror.t); gl.deleteFramebuffer(mirror.fb); gl.deleteRenderbuffer(mirror.rb); } mirror = null; };
    // A CAMERA'S FEED (`light.feed`): the scene again from a security camera's eye, into a small target of its own,
    // read back to the caller as pixels. A flat's door panel shows the landing this way (room-feed.js). The caller
    // asks a few times a second, never every frame: the read back waits on the GPU.
    let feedT = null;
    function feedTarget(w, h) {
      if (!feedT) feedT = { fb: gl.createFramebuffer(), rb: gl.createRenderbuffer(), db: gl.createRenderbuffer(), w: 0, h: 0, px: null };
      if (feedT.w !== w || feedT.h !== h) {
        gl.bindRenderbuffer(gl.RENDERBUFFER, feedT.rb);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
        gl.bindRenderbuffer(gl.RENDERBUFFER, feedT.db);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, feedT.fb);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, feedT.rb);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, feedT.db);
        feedT.w = w; feedT.h = h; feedT.px = new Uint8Array(w * h * 4);
      }
      return feedT;
    }
    const dropFeed = () => { if (feedT) { gl.deleteFramebuffer(feedT.fb); gl.deleteRenderbuffer(feedT.rb); gl.deleteRenderbuffer(feedT.db); } feedT = null; };
    // the mirror most in view this frame, with its camera, or null: in front of you, near enough, and on the screen
    function mirrorInView(cam, vp, aspect, lens) {
      let best = null, most = 0.002;
      for (const m of room.mirrors || []) {
        const side = dot(m.n, cam.eye) - m.d;
        if (side < 0.03 || side > MIRROR_REACH) continue;
        // its box on the screen: the corners in front of you, and where each edge crosses to behind you
        let x0 = 1, x1 = -1, y0 = 1, y1 = -1, any = false;
        // the eight corners in clip space (x, y, w) into one scratch, `MIRROR_CS`: no arrays per frame
        const cs = MIRROR_CS;
        for (let i = 0; i < 8; i++) {
          const px = (i & 1 ? m.hi : m.lo)[0], py = (i & 2 ? m.hi : m.lo)[1], pz = (i & 4 ? m.hi : m.lo)[2];
          cs[i * 3] = vp[0] * px + vp[4] * py + vp[8] * pz + vp[12];
          cs[i * 3 + 1] = vp[1] * px + vp[5] * py + vp[9] * pz + vp[13];
          cs[i * 3 + 2] = vp[3] * px + vp[7] * py + vp[11] * pz + vp[15];
        }
        const put = (cx, cy, cw) => { const X = cx / cw, Y = cy / cw; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); any = true; };
        for (let i = 0; i < 8; i++) {
          const a = i * 3;
          if (cs[a + 2] > 1e-3) put(cs[a], cs[a + 1], cs[a + 2]);
          for (let b = 1; b <= 4; b <<= 1) {
            const j = i | b;
            if (j === i) continue;
            const c = j * 3;
            if ((cs[a + 2] > 1e-3) === (cs[c + 2] > 1e-3)) continue;
            const t = (1e-3 - cs[a + 2]) / (cs[c + 2] - cs[a + 2]);
            put(cs[a] + (cs[c] - cs[a]) * t, cs[a + 1] + (cs[c + 1] - cs[a + 1]) * t, 1e-3);
          }
        }
        if (!any) continue;
        const a = Math.max(0, Math.min(x1, 1) - Math.max(x0, -1)) * Math.max(0, Math.min(y1, 1) - Math.max(y0, -1)) / 4;
        if (a > most) { most = a; best = m; }
      }
      if (!best) return null;
      const M = mirrorMatrices(cam, aspect, lens, best.n, best.d);
      return M && { ...M, n: best.n, d: best.d };
    }
    // the six faces: where each looks, and its up (the cube map's own convention)
    const FACES =[[[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]]];
    const probeVP = new Float32Array(16);
    // mode 'all' draws everything into the probe; 'still' only the room into the still cube; 'live' copies the still
    // face into the probe and draws only what moves over it
    function bakeProbe(setLight, light, level, faces = [0, 1, 2, 3, 4, 5], mode = 'all') {
      const prev = gl.getParameter(gl.FRAMEBUFFER_BINDING), S = probe.size, e = probe.p, still = probe.still;
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_CUBE_MAP, null); gl.activeTexture(gl.TEXTURE0);
      if (mode !== 'still') { gl.bindFramebuffer(gl.FRAMEBUFFER, probe.fb); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, probe.rb); }
      gl.viewport(0, 0, S, S);
      gl.useProgram(LIT.p);
      // uRes far out makes the vignette one flat 0.744 over the face, which the lookup takes back out
      setLight(LIT, e, 1e9, 1e9);
      gl.uniform1i(LIT.u('uProbeOn'), 0);
      gl.uniform1i(LIT.u('uProbeBake'), 1);
      gl.uniform1i(LIT.u('uMirrorOn'), 0);
      gl.uniform1i(LIT.u('uTex'), 0);
      gl.uniform1f(LIT.u('uLampDim'), 0.28 + 0.72 * level);
      setOutsideUniforms(gl, LIT, light.outside || null);
      gl.uniform1f(LIT.u('uFlame'), light.flame ?? 0.7);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND);
      const near = 0.05, far = 40;
      const proj = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
      const draw = (L) => { if (L.n > 0) { gl.bindVertexArray(L.vao); gl.drawArrays(gl.TRIANGLES, 0, L.n); } };
      for (const i of faces) {
        const [f, up] = FACES[i];
        if (mode === 'still') {
          gl.bindFramebuffer(gl.FRAMEBUFFER, still.fb);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, still.t, 0);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, still.rb[i]);
        } else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, probe.t, 0);
        if (mode === 'live') {
          // the still face and its depth, copied in whole: the people then sort against the walls as they would drawn together
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, still.fb);
          gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, still.t, 0);
          gl.framebufferRenderbuffer(gl.READ_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, still.rb[i]);
          gl.blitFramebuffer(0, 0, S, S, 0, 0, S, S, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
        } else {
          gl.clearColor(0.03, 0.03, 0.035, 1);
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        }
        const r = norm(cross(f, up)), u = cross(r, f);
        const view = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, e), -dot(u, e), dot(f, e), 1];
        probeVP.set(multiply(proj, view));
        gl.uniformMatrix4fv(LIT.u('uVP'), false, probeVP);
        gl.uniform1i(LIT.u('uMode'), 0);
        if (mode !== 'live') draw(room.solid);
        if (mode !== 'still') { draw(people); draw(props); draw(locks); }
        if (mode !== 'live') {
          gl.uniform1i(LIT.u('uMode'), 1);
          for (const m of room.mats) { gl.bindTexture(gl.TEXTURE_2D, tex.get(m.key)); draw(m); }
          if (screen) { gl.uniform1i(LIT.u('uMode'), 2); gl.bindTexture(gl.TEXTURE_2D, screen.t); draw(room.screen); }
        }
      }
      // the mips once the cube is whole again
      if (mode !== 'still' && faces.includes(5)) { gl.bindTexture(gl.TEXTURE_CUBE_MAP, probe.t); gl.generateMipmap(gl.TEXTURE_CUBE_MAP); }
      gl.uniform1i(LIT.u('uProbeBake'), 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, prev);
      gl.bindVertexArray(null);
    }
    function setView(src) { if (view && src.width === view.w) refill(view.t, src); else { view = { t: texture(src, { repeat: false }), w: src.width }; } }
    // one face of the city round the building (room-outlook.js): i 0..5 is front, right, back, left, down, up
    let pano = null;
    // `eye` is where face i was painted from, in the room's frame (room-outlook.js faceAt), or null for a face painted
    // from an unknown spot, which is looked up straight as before
    // ⚠ A REPAINTED FACE FADES IN (PANO_FADE_MS). Each repaint is from where you stand now, and the shader corrects
    // the step to it on one sphere (PANO_PROXY), so anything nearer or further than that sat somewhere new in each
    // new picture: walking toward the glass, the city hopped at every repaint. The face's last picture is copied
    // into `prev` with its spot first, and the two are mixed per face.
    const atlas = (fw, fh) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, fw * PANO_FACES, fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    };
    function setPano(i, src, lens, eye = null) {
      const fw = src.width, fh = src.height;
      if (!pano || pano.fw !== fw || pano.fh !== fh) {
        if (pano) { gl.deleteTexture(pano.t); gl.deleteTexture(pano.prev); gl.deleteFramebuffer(pano.fb); }
        pano = { t: atlas(fw, fh), prev: atlas(fw, fh), fb: gl.createFramebuffer(), fw, fh, lens, eyes: new Float32Array(4 * PANO_FACES), was: new Float32Array(4 * PANO_FACES), at: new Float64Array(PANO_FACES), mix: new Float32Array(PANO_FACES).fill(1) };
      } else if (pano.eyes[4 * i + 3] > 0.5) {
        // ⚠ ONLY A FACE PAINTED FROM A NEW SPOT FADES. From the same spot (the room's middle, room-outlook.js) the
        // two pictures agree on everything but what moved, so the fade showed a passing helicopter twice: a ghost,
        // and its motion smeared to the face's repaint rate. Those swap at once.
        // ⚠ AND ONLY THEN IS THE OLD FACE COPIED TO prev. The copy and the getParameter before it (a read back from the
        // GPU, which can wait for it) ran on every face that came in, a hitch a few times a second for nothing.
        const e1 = pano.eyes, j = 4 * i, d = eye ? Math.hypot(eye[0] - e1[j], eye[1] - e1[j + 1], eye[2] - e1[j + 2]) : 0;
        if (eye && d > 0.05) {
          // the face as it stands, into prev: read off the atlas through a framebuffer, the same spot in the other
          const fb0 = gl.getParameter(gl.FRAMEBUFFER_BINDING);
          gl.bindFramebuffer(gl.FRAMEBUFFER, pano.fb);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pano.t, 0);
          gl.bindTexture(gl.TEXTURE_2D, pano.prev);
          gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, i * fw, 0, i * fw, 0, fw, fh);
          gl.bindFramebuffer(gl.FRAMEBUFFER, fb0);
          pano.was.set(pano.eyes.subarray(4 * i, 4 * i + 4), 4 * i);
          pano.at[i] = performance.now();
        } else pano.at[i] = 0;
      }
      pano.lens = lens;
      pano.eyes.set(eye ? [eye[0], eye[1], eye[2], 1] : [0, 0, 0, 0], 4 * i);
      gl.bindTexture(gl.TEXTURE_2D, pano.t);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, i * fw, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
    }
    // the look picture (room-outlook.js LOOK): `src` a bitmap, `lens` its projection scales, `eye` its paint spot (as
    // setPano's), `ap` [yaw off the room's front, pitch] in radians. null src drops it, and the faces show alone.
    let look = null;
    function setLook(src, lens, eye, ap) {
      if (!src) { look = null; return; }
      if (look && look.w === src.width && look.h === src.height) refill(look.t, src);
      // ⚠ RGBA8, AS THE FACES' ATLAS IS. texture()'s default is sRGB, which the GPU decodes to linear on read: the look
      // picture came out far darker than the faces round it, a dark fog with the ordinary city at its edges.
      else { if (look) gl.deleteTexture(look.t); look = { t: texture(src, { repeat: false, mips: false, format: gl.RGBA8 }), w: src.width, h: src.height }; }
      look.lens = lens; look.eye = eye ? [eye[0], eye[1], eye[2], 1] : [0, 0, 0, 0]; look.ap = ap;
    }
    function setScreen(src) { if (screen && src.width === screen.w) refill(screen.t, src); else { screen = { t: texture(src, { repeat: false, mips: false }), w: src.width }; } }
    // what's on the set that's on (room-tv.js): mipped, or the words on it shimmer from across the room.
    // ⚠ RGBA8, NOT SRGB8_ALPHA8. Filling an sRGB texture from a canvas took 11 ms against 0.7, on every
    // new picture; the shader decodes it instead (uLive).
    function setLive(src) {
      if (live && src.width === live.w) { refill(live.t, src); gl.generateMipmap(gl.TEXTURE_2D); } else live = { t: texture(src, { repeat: false, format: gl.RGBA8 }), w: src.width };
    }
    function setPeople(b) { upload(people, b); }
    function setProps(b) { upload(props, b); }
    function setPropsGlass(b) { upload(propsGlass, b || { data: new Float32Array(0), n: 0 }); }
    function setDoorGlass(b) { upload(doorGlass, b || { data: new Float32Array(0), n: 0 }); }
    function setStageHalos(b) { upload(stageHalos, b || { data: new Float32Array(0), n: 0 }); }
    // up to eight { p: [x, y, z], c: [r, g, b], r } lighting the room this frame
    function setGlows(list) {
      const ls = (list || []).slice(0, 8);
      stageGlowN = ls.length; stageGlowP.fill(0); stageGlowC.fill(0);
      ls.forEach((g, i) => { stageGlowP.set([g.p[0], g.p[1], g.p[2], g.r], i * 4); stageGlowC.set(g.c, i * 3); });
    }
    function setLocks(b) { upload(locks, b); }
    // [{ key, src, quad: [tl, tr, br, bl] (room points), n (the wall's inward normal), fresh?, glow? }]: a tag a quad, its
    // texture the canvas it was baked on. A key already uploaded keeps its texture unless `fresh` says the canvas
    // was painted again (the spray session filling a section in); a key no longer listed is let go. Two decals may
    // share a key, and so a texture. `glow` (0..) is light, not paint: added over the picture after the paint, unlit,
    // that strong (panels/room-sheets.js, the join's letters and seams). `foil` (0..1) is lettering over the paint,
    // unlit, shimmering and gone at a steep enough angle (uMode 8), that much of it. Cheap to call every frame.
    function setDecals(list) {
      const ls = (list || []).filter((d) => d && d.key && d.src && Array.isArray(d.quad) && d.quad.length === 4);
      // a decal may share its texture with others by `tex` (a holosign's word drawn as a stack of slices: one upload
      // for the lot, not one per slice); without it, its key is its texture's
      const tk = (d) => d.tex || d.key;
      const keep = new Set(ls.map(tk));
      for (const [k, v] of decalTex) if (!keep.has(k)) { gl.deleteTexture(v.t); decalTex.delete(k); }
      ls.forEach((d) => {
        const had = decalTex.get(tk(d));
        if (!had || had.src !== d.src || had.w !== d.src.width || had.h !== d.src.height) {
          if (had) gl.deleteTexture(had.t);
          decalTex.set(tk(d), { t: texture(d.src, { repeat: false }), src: d.src, w: d.src.width, h: d.src.height });
        } else if (d.fresh) {
          // a live screen (a vitals monitor, the scoreboard) repaints often: it drops its mips once and is read at
          // full size from then on, rather than rebuilding the whole chain on every repaint
          refill(had.t, d.src);
          if (!had.live) { had.live = true; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); }
        }
      });
      // the quads themselves only change when the set of decals or where they hang does: a repaint is the texture alone
      if (sameDecals(ls)) return;
      const data = new Float32Array(ls.length * 6 * STRIDE);
      decalRuns = [];
      let o = 0;
      decalLast = ls.map((d) => [d.key, ...d.quad.flat(), ...(d.n || [0, 0, 1]), d.glow ?? 'x', d.foil ?? 'x', d.oneSided ? 1 : 0]);
      ls.forEach((d, i) => {
        const n = d.n || [0, 0, 1], uv = [[0, 0], [1, 0], [1, 1], [0, 1]], k = d.glow != null ? Math.max(0, +d.glow || 0) : d.foil != null ? Math.max(0, Math.min(1, +d.foil || 0)) : 1;
        for (const c of [0, 1, 2, 0, 2, 3]) {
          const p = d.quad[c];
          data.set([p[0], p[1], p[2], n[0], n[1], n[2], uv[c][0], uv[c][1], k, k, k, d.oneSided ? 4 : 13], o);
          o += STRIDE;
        }
        // neighbours on one texture and in one pass are one draw
        const run = { key: tk(d), first: i * 6, n: 6, glow: d.glow != null, foil: d.glow == null && d.foil != null }, last = decalRuns[decalRuns.length - 1];
        if (last && last.key === run.key && last.glow === run.glow && last.foil === run.foil && last.first + last.n === run.first) last.n += 6;
        else decalRuns.push(run);
      });
      upload(decals, { data, n: ls.length * 6 });
    }
    let decalLast = null;
    function sameDecals(ls) {
      if (!decalLast || decalLast.length !== ls.length) return false;
      for (let i = 0; i < ls.length; i++) {
        const d = ls[i], r = decalLast[i], n = d.n || [0, 0, 1];
        if (r[0] !== d.key) return false;
        let j = 1;
        for (const p of d.quad) for (const x of p) if (r[j++] !== x) return false;
        if (r[j] !== n[0] || r[j + 1] !== n[1] || r[j + 2] !== n[2] || r[j + 3] !== (d.glow ?? 'x') || r[j + 4] !== (d.foil ?? 'x')) return false;
      }
      return true;
    }
    // a beasts batch may carry its halos (b.halos, a batch) and its glows (b.lights, [{ p, c, r }]) (gl/beast-kit.js toBatch)
    function setBeasts(b) {
      upload(beasts, b);
      upload(halos, b.halos || { data: new Float32Array(0), n: 0 });
      const ls = (b.lights || []).slice(0, 8);
      glowN = ls.length;
      ls.forEach((g, i) => { glowP.set([g.p[0], g.p[1], g.p[2], g.r], i * 4); glowC.set(g.c, i * 3); });
    }
    function setFigures(recs) { figures = recs || []; }
    // the sleepers in the vats as the fluid sees them: [{ id, caps, mouth }] (room-stage.js vatSleepers)
    function setVatBodies(list) { if (vatsOn()) vatLayer.setBodies(list); }
    // what the vat cycle has moving this frame (panels/room-vatcycle.js): release vats' glass and level, a body
    // coming down a tube, the gantries' arms
    function setVatScene(scene) { if (vatsOn()) vatLayer.setScene(scene); }
    // the figures only a mirror shows: you (room-stage.js mirrorBody), since the camera is in your head
    function setMirrorFigures(recs) { mirrorFigs = recs || []; }

    let vp = null;
    // the lens, made the first frame it's wanted; null if it wouldn't build
    let dof;
    let post;   // gl/room-post.js, made the first frame it's wanted; null if it won't build
    // ⚠ THE PICTURE'S RESOLUTION FOLLOWS THE FRAME RATE (room-stage.js `paceRes`): 1 is the screen's own pixels up to
    // the cap, stepping down to 0.5 while frames run long. The ink is worked out from the picture's height, so the
    // lines keep their weight at any of them.
    let res = 1;
    // what's drawn under the room from its own eye (panels/room-rink.js): told each frame's camera before the room is drawn
    let under = null;
    // the light's arrays, made once and filled each frame, so walking round the room makes no garbage for them
    const buf = { vp: new Float32Array(16), lamps: [], lampRoom: new Float32Array(14), nextBox: new Float32Array(16), lampP: new Float32Array(42), lampKs: new Float32Array(14), winK: new Float32Array(3), lampTint: new Float32Array(42), winP: new Float32Array(9), winN: new Float32Array(9), winA: new Float32Array(9), winB: new Float32Array(9) };
    // a bench's GPU time per pass (gl/core/timer.js): the whole room frame, as 'room'
    return timeMethods(gl, {
      get res() { return res; },
      setRes(k) { res = Math.max(0.5, Math.min(1, k)); },
      // `fn(cam, w, h)`: a picture under a see-through room (`see`) drawn from the room's camera in the same frame
      setUnder(fn) { under = typeof fn === 'function' ? fn : null; },
      get lost() { return lost; },
      setRoom, prepareRoom, dropPrepared, vatLayer: () => vatLayer || null, setVatBodies, setVatScene, setView, setPano, setLook, setScreen, setLive, setPeople, setProps, setLocks, setBeasts, setFigures, setMirrorFigures, setPropsGlass, setDoorGlass, setStageHalos, setGlows, setDecals,
      // whether the room has a mirror, and whether one was drawn last frame (so the stage poses you only then)
      get hasMirror() { return !!room?.mirrors?.length; },
      get mirrorSeen() { return mirrorSeen; },
      catMesh, freeCatMesh, setCats,
      get figureTris() { return fig.tris; },
      // the close-up figure is drawn finished (lit and with its faces), not as a stand-in: a one-frame shot waits for it
      get figuresFinished() { return fig.finished; },
      get figuresDrawable() { return fig.drawable; },
      // where the chrome's probe stands and the box it's projected on, for a bench to check (null with no chrome)
      get probe() { return probe ? { p: probe.p, min: probe.min, max: probe.max, size: probe.size } : null; },
      prepareFigure: (key) => fig.prepare(key),
      // a material painted and uploaded before a room that wears it is set (room-stage.js bakes the rooms past the
      // next doorway): a new one is 5 to 35 ms of painting, and a room could bring half a dozen to its first frame
      prepareTexture(key, paint) { useTex(key, paint); },
      // a material painted again in place (a Cup's engraving once its face has loaded), the same size as before
      retexture(key, src) { const t = tex.get(key); if (t) { refill(t, src); gl.generateMipmap(gl.TEXTURE_2D); } },
      project(p, w, h) { return vp ? projectWith(vp, p, w, h) : null; },
      // one frame. `light` is { lamps: [{ p: [x,y,z], k }], lampOn, day: 0..1, sky: [r,g,b],
      // wins: [{ p, n, a, b, k }], annex: [x0, x1, z0, z1] | null, outZ, outRing, front, right, bearing, panoU, panoV,
      // lampLevel (the dimmer, 0..1), fire (how a lamp marked `fire` is burning, 0..1) and outside (what
      // panels/room-window.js says is going on past the glass) }
      // (or one `lamp` and one `win`, for a caller with a room of its own)
      // `light.next` is the rooms next door, nearest first: [{ box: [x0, x1, z0, z1], lamps }]
      // `light.tvOn` is { first, count }, the stretch of the screen batch showing the broadcast, a list of them (a
      // venue's sets on one feed), or null
      render(cam, light) {
        if (lost || gl.isContextLost()) { lost = true; return false; }
        if (!room) return false;
        const dpr = Math.min(phone ? 1.5 : 2, window.devicePixelRatio || 1) * res * (globalThis.__gfxResScale || 1);
        const sz = size?.();
        const w = Math.max(1, Math.round(sz ? sz[0] : canvas.clientWidth * dpr)), h = Math.max(1, Math.round(sz ? sz[1] : canvas.clientHeight * dpr));
        if (handed) {
          // the canvas the room would have had: a multisampled target resolved into `out` after the frame
          if (!out) out = coreTarget(hostGl, { w, h, depth: true });
          else if (out.w !== w || out.h !== h) out.resize(w, h);
          if (ms === null) ms = msaaTarget(hostGl, { w, h, samples: 4, depth: true }) || false;
          else if (ms && (ms.w !== w || ms.h !== h)) ms.resize(w, h);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        } else if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        vp = roomMatrices(cam, w / h, light.lens, buf.vp);
        if (under) { try { under(cam, canvas.clientWidth, canvas.clientHeight); } catch (err) { console.warn('[room] under the room:', err?.message); under = null; } }
        // the depth of field (gl/room-dof.js): the room drawn into its target, then through the lens onto the canvas
        if (roomDofOn() && dof === undefined) dof = createRoomDof(gl, { phone });
        const lensOn = roomDofOn() && light.dof !== false && !!dof && dof.begin(w, h);
        const comic = comicOn();
        const draw = (L) => { if (L.n > 0) { gl.bindVertexArray(L.vao); gl.drawArrays(gl.TRIANGLES, 0, L.n); } };
        const day = Math.max(0, Math.min(1, light.day || 0)), sky = light.sky || [0.7, 0.8, 1];
        // the dimmer is on the lamps one by one, since a fire isn't on the switch
        const level = light.lampOn ? (light.lampLevel ?? 1) : 0, lampK = 2.6;
        const home = (light.lamps || [{ p: light.lamp, k: 1 }]).slice(0, 6), wins = (light.wins || [light.win]).slice(0, 3);
        // the rooms next door (`light.next`, each { box: [x0, x1, z0, z1], lamps }): up to four, their lamps after
        // the room's own, each lighting only inside its own box (gl/room-light.js)
        const nextRooms = (light.next || []).slice(0, 4), lampRoom = buf.lampRoom.fill(0), nextBox = buf.nextBox.fill(0);
        const lamps = buf.lamps; lamps.length = 0; for (let i = 0; i < home.length; i++) lamps.push(home[i]);
        nextRooms.forEach((r, b) => { nextBox.set(r.box, b * 4); for (const q of r.lamps) if (lamps.length < 14) { lampRoom[lamps.length] = b + 1; lamps.push(q); } });
        const flat = (list, key, o) => { o.fill(0); list.forEach((q, i) => o.set(q[key], i * 3)); return o; };
        const lampP = flat(lamps, 'p', buf.lampP), lampKs = buf.lampKs.fill(0), winK = buf.winK.fill(0);
        lamps.forEach((q, i) => { lampKs[i] = (q.k ?? 1) * (q.fire ? (light.fire ?? 1) : level * level); });
        // a club's rig (gl/room-mesh.js clubRig): each lamp its own colour, and some of them moving
        const tinted = lamps.some((q) => q.tint), lampTint = buf.lampTint.fill(1);
        if (tinted || lamps.some((q) => q.fx)) {
          const t = (light.now ?? performance.now()) / 1000;
          lamps.forEach((q, i) => {
            if (q.tint) lampTint.set(q.tint, i * 3);
            const fx = q.fx;
            if (!fx) return;
            if (fx.show) lampKs[i] *= showGain(fx.show, t, fx.bpm);
            if (fx.show && fx.kind !== 'sweep') return;
            if (fx.kind === 'strobe') {
              // bursts of flashes on the drop, then dark: on for `on` seconds of every `every`
              const ph = (t + (fx.off || 0)) % (fx.every || 14);
              lampKs[i] *= ph < (fx.on || 3.5) && (t * (fx.rate || 9)) % 1 < 0.22 ? 1 : 0;
            } else if (fx.kind === 'sweep') {
              // a moving head's pool of colour, wandering an ellipse round its middle
              const a = t * (fx.speed || 0.5) + (fx.off || 0), [rx, rz] = fx.r || [2, 2];
              lampP[i * 3] = fx.c[0] + Math.cos(a) * rx; lampP[i * 3 + 1] = fx.c[1]; lampP[i * 3 + 2] = fx.c[2] + Math.sin(a * 1.37) * rz;
            } else if (fx.kind === 'beat') {
              // up hard on the beat and falling away before the next
              lampKs[i] *= 0.45 + 0.55 * Math.exp(-((t * (fx.bpm || 124) / 60) % 1) * 5);
            }
          });
        }
        wins.forEach((q, i) => { winK[i] = q.k ?? 1; });
        const winP = flat(wins, 'p', buf.winP), winN = flat(wins, 'n', buf.winN), winA = flat(wins, 'a', buf.winA), winB = flat(wins, 'b', buf.winB), ax = light.annex || [0, 0, 0, 0];
        // the vats' own light, nearest first (gl/room-vat.js lights)
        const vatL = vatsOn() ? vatLayer.lights(cam.eye, light.vatGain ?? 1) : null;
        // the room's light (gl/room-light.js), on the room's program and the figures' alike
        const setLight = (P, eye = cam.eye, rw = w, rh = h) => {
          gl.uniform3fv(P.u('uEye'), eye);
          gl.uniform3fv(P.u('uLampP'), lampP); gl.uniform1fv(P.u('uLampK'), lampKs); gl.uniform1i(P.u('uLampN'), lamps.length);
          gl.uniform1fv(P.u('uLampRoom'), lampRoom); gl.uniform1i(P.u('uLampHome'), home.length);
          gl.uniform4fv(P.u('uNextBox'), nextBox); gl.uniform1i(P.u('uNextN'), nextRooms.length);
          gl.uniform3f(P.u('uLampC'), 1.0 * lampK, 0.82 * lampK, 0.6 * lampK);
          gl.uniform1i(P.u('uLampTinted'), tinted ? 1 : 0);
          if (tinted) gl.uniform3fv(P.u('uLampTint'), lampTint);
          gl.uniform3fv(P.u('uWinP'), winP); gl.uniform3fv(P.u('uWinN'), winN);
          gl.uniform3fv(P.u('uWinA'), winA); gl.uniform3fv(P.u('uWinB'), winB);
          gl.uniform1fv(P.u('uWinK'), winK); gl.uniform1i(P.u('uWinCount'), wins.length);
          gl.uniform4f(P.u('uAnnex'), ax[0], ax[1], ax[2], ax[3]);
          gl.uniform1f(P.u('uOutZ'), light.outZ ?? 1e6);
          gl.uniform3fv(P.u('uOutRing'), light.outRing ?? [-1e6, 1e6, -1e6]);
          const wk = 0.25 + 3.4 * day;
          // the shutters down: the slats keep the day out, and a scene on them glows (gl/room-shutters.js)
          gl.uniform3fv(P.u('uWinC'), shutterWinC([sky[0] * wk, sky[1] * wk, sky[2] * wk], light.shut));
          // what bounces round the room off the walls: some of the lamp and some of the day
          // (the black void has no bounce: near black, its pieces lit only by their own glow)
          const amb = room?.voidRoom?.kind === 'black' ? 0.012 : 0.035 + 0.16 * day * (light.shut ? 1 - 0.8 * Math.max(light.shut.drop, light.shut.vane * 0.8) : 1) + 0.1 * level
            // a club between dancers, its house lights up (gl/club-show.js)
            + (lamps.some((q) => q.fx?.show) ? 0.16 * clubHouseLevel() : 0);
          gl.uniform3f(P.u('uAmb'), amb * (0.9 + 0.1 * sky[0]), amb * (0.92 + 0.08 * sky[1]), amb);
          gl.uniform1f(P.u('uExpo'), 1.15);
          gl.uniform1f(P.u('uComic'), comic ? 1 : 0);
          gl.uniform2f(P.u('uRes'), rw, rh);
          gl.uniform1i(P.u('uStageGlowN'), stageGlowN);
          gl.uniform1i(P.u('uVatN'), vatL ? vatL.n : 0);
          if (vatL?.n) { gl.uniform4fv(P.u('uVatP'), vatL.P); gl.uniform4fv(P.u('uVatC'), vatL.C); gl.uniform1f(P.u('uVatT'), ((light.now ?? performance.now()) / 1000) % 600); gl.uniform1f(P.u('uVatCaus'), phone ? 0 : 1); }
          if (stageGlowN) { gl.uniform4fv(P.u('uStageGlowP'), stageGlowP); gl.uniform3fv(P.u('uStageGlowC'), stageGlowC); }
        };
        // the chrome's view of the room: all six faces when the room changes, then (not on a phone) one face a frame
        // every second and a half, so the people and the light moving round it show up without a frame paying for six
        const now = performance.now();
        if (probe && (probe.dirty || (!phone && (probe.next > 0 || now - probe.at > 1500)))) {
          const st = probe.still;
          if (probe.dirty) {
            if (st) { bakeProbe(setLight, light, level, undefined, 'still'); st.ok = true; st.sweeps = 0; bakeProbe(setLight, light, level, undefined, 'live'); }
            else bakeProbe(setLight, light, level);
            probe.next = 0; probe.at = now; probe.dirty = false;
          } else {
            // every fourth sweep the still face is drawn again first, so the daylight and the lamps keep up
            if (st && (!st.ok || st.sweeps % 4 === 3)) bakeProbe(setLight, light, level, [probe.next], 'still');
            bakeProbe(setLight, light, level, [probe.next], st ? 'live' : 'all');
            probe.next = (probe.next + 1) % 6; if (!probe.next) { probe.at = now; if (st) st.sweeps++; }
          }
          gl.viewport(0, 0, w, h);
        }
        // the vats' fluid run on a step, once a frame and before any of it is drawn
        if (vatsOn()) vatLayer.step(light.now ?? now, cam.eye);
        if (voidOn()) voidLayer.step(light.now ?? now, cam.eye);
        // THE SCENE, drawn through `vp` from `eye` into a target `w` by `h`: the picture, or (mirror pass) the room
        // seen in the mirror `mir` is null for. `mir` is the mirror this frame, read back by the glass in the picture.
        const scene = (vp, eye, w, h, figures, mir) => {
          const opaque = [room.solid, ...room.mats, people, locks, beasts];
          // a room with no shell: its field first, behind everything (gl/room-void.js)
          if (voidOn()) voidLayer.field(vp, eye, light.now ?? now);

          if (comic) {
            gl.useProgram(INK.p);
            gl.uniformMatrix4fv(INK.u('uVP'), false, vp);
            gl.uniform2f(INK.u('uShake'), 0, 0);
            gl.uniform2f(INK.u('uRes'), w, h);
            // 6 mm of the thing, between 1 and 3 px of a 900-tall picture: the house line
            const ink = inkOf({ ft: 0.006, px: phone ? [0.9, 2.2] : [1.1, 3.0], col: INK_COL }), k = h / 900;
            gl.uniform4f(INK.u('uInk'), ink.ft, ink.px[0] * k, ink.px[1] * k, 0.0004);
            gl.uniform2f(INK.u('uBack'), 2 * FAR * NEAR / (FAR - NEAR), INK_BACK);
            gl.uniform4f(INK.u('uInkEye'), eye[0], eye[1], eye[2], 1);
            gl.uniform3fv(INK.u('uCol'), ink.col);
            gl.uniform3f(INK.u('uKey'), 0, -1, 0);
            opaque.forEach(draw);
            // the props a finer, softer line than the room: a pan is small, and a full line swallows it
            if (props.n > 0) {
              gl.uniform4f(INK.u('uInk'), ink.ft * 0.5, ink.px[0] * k * 0.45, ink.px[1] * k * 0.45, 0.0004);
              gl.uniform3f(INK.u('uCol'), 0.24, 0.22, 0.24);
              draw(props);
            }
          }
          // the furniture is always inked, in the house line weighted away from the light, like the people: a
          // Borderlands sofa whether or not the walls are drawn that way. Over the comic room's own line it's
          // the heavier of the two that shows.
          {
            const kit = [room.solid, ...room.mats].filter((L) => L.n > 0 && L.kit.length);
            if (kit.length) {
              const k = h / 900, s = phone ? 0.8 : 1;
              gl.useProgram(INK.p);
              gl.uniformMatrix4fv(INK.u('uVP'), false, vp);
              gl.uniform2f(INK.u('uShake'), 0, 0);
              gl.uniform2f(INK.u('uRes'), w, h);
              gl.uniform4f(INK.u('uInk'), 0.015, HOUSE.px[0] * k * s * 0.7, HOUSE.px[1] * k * s * 0.7, 0.0004);
              gl.uniform2f(INK.u('uBack'), 2 * FAR * NEAR / (FAR - NEAR), INK_BACK);
              gl.uniform4f(INK.u('uInkEye'), eye[0], eye[1], eye[2], 1);
              gl.uniform3fv(INK.u('uCol'), HOUSE.ink);
              gl.uniform3f(INK.u('uKey'), 0, 1, 0);
              gl.uniform1f(INK.u('uWeigh'), HOUSE.weigh);
              for (const L of kit) { gl.bindVertexArray(L.vao); for (const [a, c] of L.kit) gl.drawArrays(gl.TRIANGLES, a, c); }
              // what people are handling, a finer line: a pan is small, and a full one swallows it
              if (props.n > 0) {
                gl.uniform4f(INK.u('uInk'), 0.007, HOUSE.px[0] * k * s * 0.4, HOUSE.px[1] * k * s * 0.4, 0.0004);
                draw(props);
              }
              gl.uniform1f(INK.u('uWeigh'), 0);
            }
          }
          // an animal is always inked at the people's line, comic or not, so it reads as one of the cast
          if (beasts.n > 0 && !comic) {
            const k = h / 900, s = phone ? 0.8 : 1;
            gl.useProgram(INK.p);
            gl.uniformMatrix4fv(INK.u('uVP'), false, vp);
            gl.uniform2f(INK.u('uShake'), 0, 0);
            gl.uniform2f(INK.u('uRes'), w, h);
            gl.uniform4f(INK.u('uInk'), 0.01, HOUSE.px[0] * k * s, HOUSE.px[1] * k * s, 0.0004);
            gl.uniform2f(INK.u('uBack'), 2 * FAR * NEAR / (FAR - NEAR), INK_BACK);
            gl.uniform4f(INK.u('uInkEye'), eye[0], eye[1], eye[2], 1);
            gl.uniform3fv(INK.u('uCol'), HOUSE.ink);
            gl.uniform3f(INK.u('uKey'), 0, 1, 0);
            gl.uniform1f(INK.u('uWeigh'), HOUSE.weigh);
            draw(beasts);
            gl.uniform1f(INK.u('uWeigh'), 0);
          }
          // a cat too, whether the room is comic or not (its shells get no line), at a little over half the people's
          // line: he's small, and at their weight the line swallowed his shape
          if (cats.length) {
            const k = h / 900, s = (phone ? 0.8 : 1) * 0.55;
            gl.useProgram(CAT_INK.p);
            gl.uniformMatrix4fv(CAT_INK.u('uVP'), false, vp);
            gl.uniform2f(CAT_INK.u('uShake'), 0, 0);
            gl.uniform2f(CAT_INK.u('uRes'), w, h);
            gl.uniform4f(CAT_INK.u('uInk'), 0.01, HOUSE.px[0] * k * s, HOUSE.px[1] * k * s, 0.0004);
            gl.uniform2f(CAT_INK.u('uBack'), 2 * FAR * NEAR / (FAR - NEAR), INK_BACK);
            gl.uniform4f(CAT_INK.u('uInkEye'), eye[0], eye[1], eye[2], 1);
            gl.uniform3fv(CAT_INK.u('uCol'), HOUSE.ink);
            gl.uniform3f(CAT_INK.u('uKey'), 0, 1, 0);
            gl.uniform1f(CAT_INK.u('uWeigh'), HOUSE.weigh);
            // the line round the outside of the coat, not inside it: pushed out through most of the fur's length, so
            // the strands don't break it up into a ragged band
            gl.uniform1f(CAT_INK.u('uCatFurInk'), 0.8);
            drawCats(CAT_INK);
            gl.uniform1f(CAT_INK.u('uCatFurInk'), 0);
          }
          // the people are always inked, at the house's line, weighted under the light: the close-up
          // figure is drawn in the comic manner whether or not the room is (gl/figure-hd.js)
          fig.ink(vp, figures, (P) => {
            const k = h / 900;
            gl.uniform2f(P.u('uRes'), w, h);
            gl.uniform4f(P.u('uInk'), 0.01, HOUSE.px[0] * k * (phone ? 0.8 : 1), HOUSE.px[1] * k * (phone ? 0.8 : 1), 0);
            gl.uniform3fv(P.u('uEyeI'), eye);
            gl.uniform1f(P.u('uBack'), 0.02);
            gl.uniform3fv(P.u('uCol'), HOUSE.ink);
            gl.uniform3f(P.u('uKey'), 0, 1, 0);
            gl.uniform1f(P.u('uWeigh'), HOUSE.weigh);
          });

          fig.draw(vp, figures, (P) => setLight(P, eye, w, h));
          // the opaque room's depth, then everything lit on it shades only what's in front
          gl.useProgram(DEPTH.p);
          gl.uniformMatrix4fv(DEPTH.u('uVP'), false, vp);
          gl.colorMask(false, false, false, false);
          draw(room.solid); draw(people); draw(props); draw(locks); draw(beasts);
          for (const m of room.mats) draw(m);
          if (cats.length) {
            gl.useProgram(CAT_DEPTH.p);
            gl.uniformMatrix4fv(CAT_DEPTH.u('uVP'), false, vp);
            drawCats(CAT_DEPTH);
          }
          gl.colorMask(true, true, true, true);
          gl.depthFunc(gl.LEQUAL);
          gl.useProgram(LIT.p);
          gl.uniformMatrix4fv(LIT.u('uVP'), false, vp);
          setLight(LIT, eye, w, h);
          gl.uniform1i(LIT.u('uTex'), 0);
          gl.uniform1f(LIT.u('uLampDim'), 0.28 + 0.72 * level);
          setOutsideUniforms(gl, LIT, light.outside || null);
          gl.uniform1f(LIT.u('uFlame'), light.flame ?? 0.7);
          gl.activeTexture(gl.TEXTURE0);
          gl.uniform1i(LIT.u('uProbeOn'), probe ? 1 : 0);
          if (probe) {
            gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_CUBE_MAP, probe.t); gl.activeTexture(gl.TEXTURE0);
            gl.uniform3fv(LIT.u('uProbeP'), probe.p); gl.uniform3fv(LIT.u('uProbeMin'), probe.min); gl.uniform3fv(LIT.u('uProbeMax'), probe.max);
          }
          // the mirror drawn this frame, on its own unit, for the glass to read; none in the mirror pass itself
          gl.uniform1i(LIT.u('uMirrorOn'), mir ? 1 : 0);
          if (mir) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, mirror.t); gl.activeTexture(gl.TEXTURE0); gl.uniform4f(LIT.u('uMirrorPl'), mir.n[0], mir.n[1], mir.n[2], mir.d); }
          gl.uniform1i(LIT.u('uMode'), 0);
          draw(room.solid); draw(people); draw(props); draw(locks);
          // an animal is lit in the comic manner whatever the room is, as the people are (gl/beast-kit.js)
          if (beasts.n > 0) {
            gl.useProgram(BEAST.p);
            gl.uniformMatrix4fv(BEAST.u('uVP'), false, vp);
            setLight(BEAST, eye, w, h);
            gl.uniform1f(BEAST.u('uComic'), 1);
            gl.uniform1f(BEAST.u('uTime'), (light.now ?? performance.now()) / 1000);
            gl.uniform3f(BEAST.u('uShadeTint'), 0.6, 0.55, 0.8);
            gl.uniform1f(BEAST.u('uRimK'), light.rim ?? 1);
            gl.uniform1i(BEAST.u('uGlowN'), glowN);
            gl.uniform4fv(BEAST.u('uGlowP'), glowP);
            gl.uniform3fv(BEAST.u('uGlowC'), glowC);
            draw(beasts);
            gl.useProgram(LIT.p);
          }
          // the cats, lit as the beasts are, with their fur
          if (cats.length) {
            gl.useProgram(CAT_BEAST.p);
            gl.uniformMatrix4fv(CAT_BEAST.u('uVP'), false, vp);
            setLight(CAT_BEAST, eye, w, h);
            gl.uniform1f(CAT_BEAST.u('uComic'), 1);
            gl.uniform1f(CAT_BEAST.u('uTime'), (light.now ?? performance.now()) / 1000);
            gl.uniform3f(CAT_BEAST.u('uShadeTint'), 0.6, 0.55, 0.8);
            gl.uniform1f(CAT_BEAST.u('uRimK'), light.rim ?? 1);
            gl.uniform1i(CAT_BEAST.u('uGlowN'), glowN);
            gl.uniform4fv(CAT_BEAST.u('uGlowP'), glowP);
            gl.uniform3fv(CAT_BEAST.u('uGlowC'), glowC);
            drawCats(CAT_BEAST, true);
            gl.useProgram(LIT.p);
          }
          gl.uniform1i(LIT.u('uMode'), 1);
          for (const m of room.mats) { gl.bindTexture(gl.TEXTURE_2D, tex.get(m.key)); draw(m); }
          // paint on the walls, over the plaster it's on: blended, writing no depth, and the canvas's own alpha kept
          // (with `see` a transparent pixel is a hole to the street)
          if (decals.n > 0) {
            gl.uniform1i(LIT.u('uMode'), 6);
            gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false); gl.depthFunc(gl.LEQUAL);
            gl.bindVertexArray(decals.vao);
            for (const r of decalRuns) { const d = !r.glow && !r.foil && decalTex.get(r.key); if (!d) continue; gl.bindTexture(gl.TEXTURE_2D, d.t); gl.drawArrays(gl.TRIANGLES, r.first, r.n); }
            // foil over the paint, blended the same way (the frame's alpha left alone)
            if (decalRuns.some((r) => r.foil)) {
              gl.uniform1i(LIT.u('uMode'), 8);
              gl.uniform1f(LIT.u('uFoilT'), ((light.now ?? performance.now()) / 1000) % 1000);
              gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
              for (const r of decalRuns) { const d = r.foil && decalTex.get(r.key); if (!d) continue; gl.bindTexture(gl.TEXTURE_2D, d.t); gl.drawArrays(gl.TRIANGLES, r.first, r.n); }
            }
            // then the light off them, added (and the frame's alpha left as it is, or a glow would open a hole to the street)
            if (decalRuns.some((r) => r.glow)) {
              gl.uniform1i(LIT.u('uMode'), 7);
              gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
              for (const r of decalRuns) { const d = r.glow && decalTex.get(r.key); if (!d) continue; gl.bindTexture(gl.TEXTURE_2D, d.t); gl.drawArrays(gl.TRIANGLES, r.first, r.n); }
            }
            gl.disable(gl.BLEND); gl.depthMask(true); gl.depthFunc(gl.LESS);
          }
          // its floor, only where something stands, over what's drawn and under the glass
          if (voidOn()) { voidLayer.floor(vp, eye, light.now ?? now); gl.useProgram(LIT.p); }
          gl.uniform1i(LIT.u('uMode'), 2);
          if (screen) {
            const ons = !live || !light.tvOn ? [] : (Array.isArray(light.tvOn) ? light.tvOn : [light.tvOn]).filter((o) => o && o.count > 0).sort((a, b) => a.first - b.first);
            const S = room.screen, part = (a, n) => { if (n > 0) { gl.bindVertexArray(S.vao); gl.drawArrays(gl.TRIANGLES, a, n); } };
            gl.bindTexture(gl.TEXTURE_2D, screen.t);
            if (ons.length) {
              // the dark glass between the sets that are on, then each one that's on with the broadcast's picture
              let at = 0;
              for (const o of ons) { part(at, o.first - at); at = Math.max(at, o.first + o.count); }
              part(at, S.n - at);
              gl.bindTexture(gl.TEXTURE_2D, live.t); gl.uniform1i(LIT.u('uLive'), 1);
              for (const o of ons) part(o.first, o.count);
              gl.uniform1i(LIT.u('uLive'), 0);
            } else draw(S);
          }
          // the painted street, on a phone or a room with no tile; with `see` the panes are holes
          if (see && pano) {
            gl.uniform1i(LIT.u('uMode'), 5);
            gl.uniform3fv(LIT.u('uFront'), light.front || [0, 0, 1]);
            gl.uniform3fv(LIT.u('uRight'), light.right || [-1, 0, 0]);
            gl.uniform2f(LIT.u('uPanoLens'), pano.lens[0], pano.lens[1]);
            gl.uniform1f(LIT.u('uPanoTilt'), PANO_TILT);
            gl.uniform1f(LIT.u('uPanoGround'), light.panoGround > 0 ? light.panoGround : 0);
            gl.uniform4fv(LIT.u('uPanoEye'), pano.eyes);
            const tNow = performance.now();
            for (let k = 0; k < PANO_FACES; k++) pano.mix[k] = pano.at[k] ? Math.min(1, (tNow - pano.at[k]) / PANO_FADE_MS) : 1;
            gl.uniform4fv(LIT.u('uPanoEyePrev'), pano.was);
            gl.uniform1fv(LIT.u('uPanoMix'), pano.mix);
            gl.uniform1i(LIT.u('uPanoPrev'), 4);
            gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, pano.prev); gl.activeTexture(gl.TEXTURE0);
            gl.uniform1f(LIT.u('uLookOn'), look ? 1 : 0);
            if (look) {
              gl.uniform1i(LIT.u('uLook'), 5);
              gl.uniform2f(LIT.u('uLookAP'), look.ap[0], look.ap[1]);
              gl.uniform2f(LIT.u('uLookLens'), look.lens[0], look.lens[1]);
              gl.uniform4fv(LIT.u('uLookEye'), look.eye);
              gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, look.t); gl.activeTexture(gl.TEXTURE0);
            }
            gl.bindTexture(gl.TEXTURE_2D, pano.t);
            draw(room.view);
          } else if (!see && view) {
            gl.uniform1i(LIT.u('uMode'), 4);
            gl.uniform1f(LIT.u('uBearing'), (light.bearing || 0) * Math.PI / 180);
            gl.uniform3fv(LIT.u('uFront'), light.front || [0, 0, 1]);
            gl.uniform3fv(LIT.u('uRight'), light.right || [-1, 0, 0]);
            if (view) gl.bindTexture(gl.TEXTURE_2D, view.t);
            draw(room.view);
          }
          // the glass last, blended over what's behind it, writing no depth; under the shutters it's opaque
          setShutterUniforms(gl, LIT, light.shut || null);
          if (light.shut) { gl.uniform3fv(LIT.u('uFront'), light.front || [0, 0, 1]); gl.uniform3fv(LIT.u('uRight'), light.right || [-1, 0, 0]); }
          gl.uniform1i(LIT.u('uMode'), 3);
          // the covered panes into the depth first, colour untouched: they're opaque, so the flames, the other
          // panes and the halos behind them mustn't show through (from the balcony a covered pane is black)
          if (light.shut) {
            gl.colorMask(false, false, false, false); gl.uniform1i(LIT.u('uShutOnly'), 1);
            drawGlass();
            gl.uniform1i(LIT.u('uShutOnly'), 0); gl.colorMask(true, true, true, true); gl.depthFunc(gl.LEQUAL);
          }
          // the vats' fluid, before the glass round it: it reads the room drawn so far through the bent ray
          if (vatsOn()) {
            const lk = 0.035 + 0.1 * level;
            vatLayer.draw(vp, eye, w, h, { now: light.now ?? now, amb: [lk, lk, lk] });
            gl.useProgram(LIT.p);
          }
          // the bent panes, opaque over the room they copy
          if (bentLayer && room.bent?.length) { bentLayer.draw(vp, eye, w, h, 0.4 + 0.6 * level); gl.useProgram(LIT.p); }
          gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
          // a stage's liquids first, so the glass round them puts its highlights on top
          draw(propsGlass);
          draw(doorGlass);
          drawGlass();
          // the halos round what glows, added over everything, writing no depth
          if (halos.n > 0 || stageHalos.n > 0) {
            gl.blendFunc(gl.ONE, gl.ONE);
            gl.useProgram(HALO.p);
            gl.uniformMatrix4fv(HALO.u('uVP'), false, vp);
            gl.uniform3fv(HALO.u('uEye'), eye);
            gl.uniform1f(HALO.u('uTime'), (light.now ?? performance.now()) / 1000);
            draw(halos); draw(stageHalos);
          }
          gl.depthMask(true); gl.disable(gl.BLEND); gl.depthFunc(gl.LESS);
          gl.bindVertexArray(null);
          // the censor's boxes over any bare body, last: they copy the picture as it now stands (gl/figure-hd.js)
          fig.censor(vp, figures, eye, w, h);
          // light.focus pins the lens in metres (a stage's own camera on its bench); without it, it focuses itself
        };
        // the mirror most in view, if any: the room again through it, you in it, into its own target. Its texture is
        // taken off every unit first: bound while it's drawn into, it's a feedback loop and WebGL refuses the draw
        const mir = room.mirrors?.length && light.mirror !== false ? mirrorInView(cam, vp, w / h, light.lens) : null;
        mirrorSeen = !!mir;
        if (mir) {
          const prev = gl.getParameter(gl.FRAMEBUFFER_BINDING), mw = Math.max(1, Math.round(w * MIRROR_RES)), mh = Math.max(1, Math.round(h * MIRROR_RES));
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
          const T = mirrorTarget(mw, mh);
          gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
          gl.viewport(0, 0, mw, mh);
          gl.clearColor(0.02, 0.02, 0.025, 1);
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS);
          gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
          scene(mir.vp, mir.eye, mw, mh, mirrorFigs.length ? [...figures, ...mirrorFigs] : figures, null);
          gl.bindFramebuffer(gl.FRAMEBUFFER, prev);
        }
        // a camera's feed (feedTarget): its own eye, nobody's mirror, and with `empty` (a spoofed camera) nobody in it
        const F = light.feed;
        if (F?.out && F.cam?.eye && F.w > 0 && F.h > 0) {
          const prev = gl.getParameter(gl.FRAMEBUFFER_BINDING), T = feedTarget(F.w, F.h);
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
          gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
          gl.viewport(0, 0, F.w, F.h);
          gl.clearColor(0.02, 0.02, 0.025, 1);
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS);
          gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
          scene(roomMatrices(F.cam, F.w / F.h), F.cam.eye, F.w, F.h, F.empty ? [] : figures, null);
          gl.readPixels(0, 0, F.w, F.h, gl.RGBA, gl.UNSIGNED_BYTE, T.px);
          gl.bindFramebuffer(gl.FRAMEBUFFER, prev);
          try { F.out(T.px, F.w, F.h); } catch (err) { console.warn('[room] a camera feed:', err?.message); }
        }
        // GLASS's bloom and the ballpark's occlusion (gl/room-post.js), off the room's colour and depth. Under the
        // lens they work on the lens's own target before it blurs; without it the room is drawn into the post
        // pass's target and put on the canvas from there. Not on a phone.
        if (post === undefined && ROOM_POST.on > 0 && !phone) { try { post = createRoomPost(gl, { see }); } catch { post = null; } }
        const postWanted = ROOM_POST.on > 0 && !phone && !!post;
        const postOn = !lensOn && postWanted && post.begin(w, h);
        const proj = postWanted ? roomProj(cam, w / h, light.lens) : null;
        gl.viewport(0, 0, w, h);
        // with `see` the canvas is premultiplied, so any colour at alpha 0 is added to the city through every pane
        gl.clearColor(see ? 0 : 0.02, see ? 0 : 0.02, see ? 0 : 0.025, see ? 0 : 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS);
        gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
        scene(vp, cam.eye, w, h, figures, mir);
        if (postOn) post.finish(proj);
        if (lensOn) dof.finish({ near: NEAR, far: FAR, focus: light.focus || 0, at: light.focusAt || null, band: light.focusBand || null, sharp: light.focusSharp || 0,
          grade: postWanted ? (col, dep, gw, gh) => post.grade(col, dep, gw, gh, proj) : null });
        if (handed && ms && out) ms.resolve(out);
        return true;
      },
      // the handed context's picture (null on a canvas of its own): { fbo, tex, w, h }, row 0 at the bottom
      get out() { return out; },
      get gl() { return hostGl; },
      dispose() {
        loss.dispose();
        try { dof?.dispose(); } catch { /* the context may be gone already */ }
        try { post?.dispose(); } catch { /* the context may be gone already */ }
        try { fig.dispose(); } catch { /* the context may be gone already */ }
        try { for (const h of [...catMeshes]) freeCatMesh(h); } catch { /* the context may be gone already */ }
        try { dropProbe(); } catch { /* the context may be gone already */ }
        try { dropMirror(); } catch { /* the context may be gone already */ }
        try { vatLayer?.dispose(); } catch { /* the context may be gone already */ }
        try { voidLayer?.dispose(); } catch { /* the context may be gone already */ }
        try { dropFeed(); } catch { /* the context may be gone already */ }
        if (handed) { try { ms?.dispose(); out?.dispose(); } catch { /* gone */ } ms = out = null; return; }
        try { gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* already gone */ }
      },
    }, [['render', 'room']]);
  }
}

function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function norm(a) { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
