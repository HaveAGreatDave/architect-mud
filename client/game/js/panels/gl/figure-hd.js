// GLASS 2 · THE CLOSE-UP FIGURE, DRAWN. The Room Stage's people (gl/room-renderer.js) and the Figure Lab
// draw figure.js's `hd` figure with this: one indexed mesh a cut and hair style, built once and
// skinned on the GPU into whatever pose the CPU worked out (gl/room-people.js figurePeople).
//
//   · A record carries its 19 bones as rows (FIG_BONE_ROWS floats: each bone's 3×4 transform from
//     bind space straight into the room, the placing and the drop to the floor already in it), its
//     colours and materials by slot, and its face.
//   · The light is the room's (gl/room-light.js), so a person stands in the light the chair beside
//     them does, banded the same way with the comic look on.
//   · The face is the street's atlas (actor-faces.js), drawn as the street's head draws it, with the
//     scalp painted the hair's colour under the shell's edge.
//   · Hair cards are cut into strands here and alpha-tested, so they need no sorting; they're drawn
//     after everything opaque and the ink leaves them out (an outline pushed off a flat card is a
//     slab). The shell under them carries the hair's outline.
//   · Cloth seen from inside (up a sleeve, under a hem) is its lining: the same colour, darker.
//
// ⚠ NO FACE CULLING, as in room-renderer.js: the cloth is one-sided and is seen from both sides.

import { buildFigure, cutIsDress, FIGURE_KEEP, figureKey, fittedBody, hangFoldsOf, somaOf, FIG_SLOT, FIG_PIECE, FIGURE_BONES, FIGURE_BONE, FIGURE_BONE_COUNT, FIGURE_CUT_NAMES, FIGURE_CUTS, hairLoose, handScaleOf, HAND_PALM, HAND_PALM_WAS, HAND_FINGER_Z, fingerJointsOf, thumbJointsOf } from '../figure.js';
import { SKIRTS } from '../../../../shared/outfit-rules.js';
import { framedPose } from '../../../../shared/frame.js';
import { paintTattooAtlas, TAT_CELL, TAT_COLS, TAT_ROWS } from '../../../../shared/tattoo-art.js';
import { drawsFloat, filterBound, pictureTexture, texture2D } from './core/texture.js';
import { anisoTop } from './core/texture-array.js';
import { FACE_GLSL, FACE_ATLAS } from '../actor-faces.js';
import { FACE, HAIRLINE_GLSL, eyeAdjust } from '../actor-head.js';
import { PORTRAIT, portraitOk, portraitPath } from '../face-portrait.js';
import { MARKS, paintMarks } from '../face-marks.js';
const NO_EYE = [0, 1, 1, 0];
import { createFaceAtlasFeed, offPageImage } from './face-atlas.js';
import { clubOf, clubsRev, paintCrest } from '../club-crest.js';
import { declareProgram, layerProgramAsync, holdCompile } from './programs.js';
import { VNOISE3_N, bindValueNoise3 } from './core/valuenoise.js';
import { THIGH_AT, KNEE_Y, WAIST_Y } from '../figure-proportion.js';
import { ROOM_LIGHT_GLSL } from './room-light.js';
import { SUN_HEAD_GLSL, SUN_PANE_GLSL, SUN_MAPS_GLSL, FIG_SUN_GLSL, SUN_LIVE_UNITS } from './room-sun.js';
import { occlusionOf } from '../figure-occlusion.js';
import { HOUSE, dimCol } from './house-style.js';
import { handsOfGrip, FINGER_GLSL, HAND_WRIST, handKOf } from './figure-hands.js';
import { CLOTH_TENSION_GLSL, clothTensionOf } from './cloth-tension.js';

export const FIG_BONE_ROWS = FIGURE_BONE_COUNT * 12;
// how a cut's front is painted (FIGURE_CUTS front), as uCutF.x
const FRONT_KIND = { buttons: 1, zip: 2, pocket: 3, vest: 4, tunic: 5, suit: 6, open: 7, sportcoat: 16, cassock: 8, shirt: 9, seam: 10, straps: 11, holo: 12, hex: 13, lace: 14, cutout: 15, patch: 17, raglan: 18 };
const NB = FIGURE_BONE_COUNT * 3;
const TAT_C = new Float32Array([0.004, 0.004, 0.006]);
// A record's colours: its own, or, set `dim` (a fighter not acting while another does: gl/street-hd.js, house-style.js
// dimCol), a washed-out copy kept per colour array, never the look's own array changed
const DIMMED = new WeakMap();
const colOf = (r) => {
  if (!r.dim || !r.col) return r.col;
  let d = DIMMED.get(r.col);
  if (!d) { d = dimCol(r.col); DIMMED.set(r.col, d); }
  return d;
};
const NO_FAB = new Float32Array(20), MUT_C = new Float32Array([0.05, 0.3, 0.32]), NO_HAT = new Float32Array([-1, -1, -1]);
// uMut's bit for a clawed hand (past figure.js MUT_PAINT's, which stop at 32768): its claws are its nails
const CLAWED = 65536;
// A club's crest on a cap (room-people.js HAT_CLUB): the league's own drawing (club-crest.js paintCrest) painted once
// per club and revision onto a canvas and kept as a texture, per GL context. Null while the club hasn't arrived;
// the cap goes plain until it has (panels/room-stage.js asks for the league's clubs).
const _crestTex = new WeakMap(), CREST_PX = 1024;
// the tattoo flash atlas (client/shared/tattoo-art.js), one per GL context; no piece under the needle
const NO_TAT_WORK = new Float32Array([-1, 0, 0]);
const _tatTex = new WeakMap();
function tattooTexture(gl) {
  if (_tatTex.has(gl)) return _tatTex.get(gl);
  const W = TAT_COLS * TAT_CELL, H = TAT_ROWS * TAT_CELL;
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: W, height: H }) : null;
  const g = cv?.getContext('2d');
  if (!g || typeof Path2D === 'undefined') { _tatTex.set(gl, null); return null; }
  paintTattooAtlas(g, TAT_CELL);
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const an = gl.getExtension('EXT_texture_filter_anisotropic');
  if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, anisoTop(gl)));
  _tatTex.set(gl, t);
  return t;
}
function crestTexture(gl, c) {
  const club = c && clubOf(c.name, c.sport);
  if (!club?.crest || typeof Path2D === 'undefined') return null;
  let m = _crestTex.get(gl);
  if (!m) { m = new Map(); _crestTex.set(gl, m); }
  const key = c.sport + '|' + c.name + '|' + clubsRev(c.sport);
  if (m.has(key)) return m.get(key);
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(CREST_PX, CREST_PX) : typeof document !== 'undefined' ? Object.assign(document.createElement('canvas'), { width: CREST_PX, height: CREST_PX }) : null;
  const g = cv?.getContext('2d');
  if (!g || !paintCrest(g, club, CREST_PX / 2, CREST_PX / 2, CREST_PX * 0.98)) { m.set(key, null); return null; }
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // the crown curves away from the eye, so the crest is seen at a slant: filter it along the slant, or it smears
  const an = gl.getExtension('EXT_texture_filter_anisotropic');
  if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, anisoTop(gl)));
  m.set(key, t);
  return t;
}
// A PORTRAIT FACE (face-portrait.js): its baked texture, fetched once per name and GL context. Null while it loads or
// if it won't; the head is painted as ever meanwhile. Fetched and decoded as an ImageBitmap, so a worker (the street's
// painter, glass/foot-worker.js) can have one as the page can; the bitmap is made flipped and unpremultiplied, since
// WebGL ignores the pixel stores for one. sRGB storage, so the shader samples linear light. Unit 18 is clear of every
// unit GLASS binds (gl/interiors.js lists them).
export const PORTRAIT_UNIT = 18;
const _portTex = new WeakMap();
function portraitTexture(gl, name) {
  if (!portraitOk(name)) return null;
  let m = _portTex.get(gl);
  if (!m) { m = new Map(); _portTex.set(gl, m); }
  if (m.has(name)) return m.get(name);
  m.set(name, null);
  if (typeof fetch !== 'function' || typeof createImageBitmap !== 'function') return null;
  fetch(new URL('../../../' + portraitPath(name), import.meta.url).href)
    .then((res) => (res.ok ? res.blob() : Promise.reject(new Error('HTTP ' + res.status))))
    .then((b) => createImageBitmap(b, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
    .then((bm) => {
      if (gl.isContextLost?.()) return;
      // sRGB with mipmaps, clamped, filtered at a slant (the cheeks and jaw turn away from the front)
      gl.activeTexture(gl.TEXTURE0 + PORTRAIT_UNIT);
      const t = pictureTexture(gl, bm, { srgb: true, repeat: false, aniso: 8 });
      gl.activeTexture(gl.TEXTURE0);
      bm.close?.();
      m.set(name, t);
    })
    .catch((e) => console.warn('[figure] portrait ' + name + ' would not load:', e?.message || e));
  return null;
}
// FACE MARKS (face-marks.js): freckles, moles and makeup as a small picture on the portrait's unit, through the
// portrait's own lines of the shader. Made here from the look's numbers the first time it's drawn and kept by its key,
// the least lately used dropped past MARKS.kept. Somebody with a portrait never has one.
const _marksTex = new WeakMap();
function marksTexture(gl, m) {
  if (!m?.key) return null;
  let M = _marksTex.get(gl);
  if (!M) { M = new Map(); _marksTex.set(gl, M); }
  let t = M.get(m.key);
  if (t) { M.delete(m.key); M.set(m.key, t); return t; }
  if (gl.isContextLost?.()) return null;
  if (M.size >= MARKS.kept) { const [k0, t0] = M.entries().next().value; gl.deleteTexture(t0); M.delete(k0); }
  const px = paintMarks(m);
  t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + PORTRAIT_UNIT);
  gl.bindTexture(gl.TEXTURE_2D, t);
  // (bytes laid out as GL reads them, whatever the page last asked of an image upload)
  const flip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL), pre = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, MARKS.w, MARKS.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, pre);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.activeTexture(gl.TEXTURE0);
  M.set(m.key, t);
  return t;
}
const WOUNDS = new Float32Array(16);
const NO_EXPR = new Float32Array(4);   // no mood: uExpr all zero
const NO_KEY = new Float32Array(4);    // no key light of their own: uKeyP's w 0
const DEF_FACEV = [1, 1, 0.8, 0], NO_BEARD_A = new Float32Array(4), NO_BEARD_B = new Float32Array(3);
const NO_WINK = new Float32Array(2);
const f4 = (v) => v.toFixed(4);

const SKIN_VS_GLSL = `
// whole numbers, read as whole numbers: bytes fed to a float input make Direct3D compile the vertex shader again at its
// first draw, with the whole browser waiting (0.7 s for each of the figure's four programs, glass-120.md)
layout(location = 3) in uvec4 aBonesU;
#define aBones vec4(aBonesU)
layout(location = 4) in vec4 aWeights;
// a slot or a piece number, which come to the vertex as floats
bool is(float a, float b) { return abs(a - b) < 0.5; }
uniform vec4 uBone[${NB}];
// YOUR OWN BODY IN FIRST PERSON (freelook-view.js fpSelf): above this rest height, in metres, nothing is drawn, nor
// the head's own pieces whatever their height (loose hair, a hat, glasses), so the eye inside the head sees the body
// from the neck down. 0 draws the whole figure.
uniform float uNoHead;
// HER POLE (a record's 'pole', gl/room-people.js, a dancer at hers: actor-pole.js): its axis across the floor (x, z in
// the room), its radius and 1 when there's one; uPoleY its foot and top. Her pose keeps her off it but for where she
// presses it, PRESS deep; here a vertex inside it is put back on its surface, and the flesh just round it eased out
// over POLE_GIVE, so where she presses the pole she flattens against it instead of the pole going into her.
uniform vec4 uPole;
uniform vec2 uPoleY;
vec3 polePress(vec3 p) {
  if (uPole.w < 0.5 || p.y < uPoleY.x || p.y > uPoleY.y) return p;
  const float POLE_GIVE = 0.01;
  vec2 d = p.xz - uPole.xy;
  float l = length(d), r = uPole.z, out_ = r + POLE_GIVE;
  if (l >= out_ || l < 1e-5) return p;
  // [0, r + give] onto [r, r + give]: the surface is on the pole, and the give fades to nothing at its edge
  float k = l / out_;
  p.xz = uPole.xy + d / l * (r + POLE_GIVE * k * k);
  return p;
}
bool headCut(vec3 rest, float slot) {
  if (uNoHead <= 0.0) return false;
  if (rest.y > uNoHead) return true;
  int s = int(slot + 0.5);
  return s == ${FIG_SLOT.hair} || s == ${FIG_SLOT.hat} || s == ${FIG_SLOT.specs} || s == ${FIG_SLOT.face} || s == ${FIG_SLOT.ear} || s == ${FIG_SLOT.horn} || s == ${FIG_SLOT.eye} || s == ${FIG_SLOT.lid} || (s == ${FIG_SLOT.card} && rest.y > 1.25);
}
uniform vec3 uMouthA;        // the mouth's shape (client/shared/lip-sync.js): open, wide, round
// The jaw drops and the lips spread or purse in bind space, before the skin, in the body and its ink alike.
uniform float uBlink;        // the eyes: 0 open, 1 shut
uniform float uBlink2;       // a second head's eyes, on their own clock
uniform vec2 uWink;          // one eye shut on its own: their left, their right (client/shared/expressions.js)
uniform float uFaceUp;       // how far the sculpted face's lower half is lifted, in metres
uniform float uChinLong;     // how much longer the face is under the mouth, as a share of the distance below it
// The face in thirds: everything from the nose down rides up, so the middle third shortens and the nose sits
// higher. It's done here, after the paint's coordinates are taken, so all the face's paint goes with it.
// THE FACE'S RIG. A mood used to move the face's paint and nothing under it: brows slid over a still brow ridge,
// a grin was drawn on cheeks that didn't lift. These move the surface itself, in bind space, so the light and the
// outline go with the expression: each brow up or down and the two knit together, the cheeks raised under the
// eyes or puffed, each corner of the mouth up and back or down, the lips pushed out, the upper lip and the wings
// of the nose lifted, the nostrils flared, the jaw slid to one side or pushed forward. The paint rides on top.
uniform vec4 uRigA;          // their left brow, their right (-1 down to 1 up), the knit, the cheeks raised
uniform vec4 uRigB;          // their left corner of the mouth, their right (-1 down to 1 up and back), the pout, the nostrils
uniform vec4 uRigC;          // the jaw to their left (-1 to 1), the jaw forward, the upper lip lifted, the cheeks puffed
vec3 faceRig(vec3 p) {
  if (p.z < 0.0 || p.y < 1.5 || p.y > 1.72) return p;
  float ax = abs(p.x), sx = sign(p.x), lf = step(0.0, p.x);
  float bw = exp(-pow((ax - 0.034) / 0.026, 2.0) - pow((p.y - 1.662) / 0.014, 2.0)), inr = smoothstep(0.05, 0.012, ax);
  p.y += 0.0036 * mix(uRigA.y, uRigA.x, lf) * bw - 0.0022 * uRigA.z * bw * inr;
  p.x -= sx * 0.0026 * uRigA.z * bw * inr;
  p.z += 0.0016 * uRigA.z * exp(-pow(ax / 0.014, 2.0) - pow((p.y - 1.655) / 0.012, 2.0));
  float ck = exp(-pow((ax - 0.043) / 0.022, 2.0) - pow((p.y - 1.607) / 0.02, 2.0));
  p.y += 0.004 * uRigA.w * ck; p.z += 0.003 * uRigA.w * ck;
  float pf = exp(-pow((ax - 0.042) / 0.024, 2.0) - pow((p.y - 1.578) / 0.024, 2.0));
  p.z += 0.0045 * uRigC.w * pf; p.x += sx * 0.004 * uRigC.w * pf;
  float cn = exp(-pow((ax - 0.026) / 0.014, 2.0) - pow((p.y - 1.566) / 0.013, 2.0)), cv = mix(uRigB.y, uRigB.x, lf);
  p.y += 0.004 * cv * cn; p.x += sx * 0.0026 * max(cv, 0.0) * cn; p.z -= 0.002 * max(cv, 0.0) * cn;
  p.z += 0.0042 * uRigB.z * exp(-pow(ax / 0.022, 2.0) - pow((p.y - 1.565) / 0.011, 2.0));
  p.y += 0.0026 * uRigC.z * exp(-pow(ax / 0.02, 2.0) - pow((p.y - 1.576) / 0.008, 2.0));
  float nw = exp(-pow((ax - 0.0155) / 0.008, 2.0) - pow((p.y - 1.5925) / 0.008, 2.0));
  p.x += sx * 0.0022 * (uRigB.w + 0.6 * uRigC.z) * nw; p.y += 0.0016 * uRigC.z * nw;
  float jw = smoothstep(1.578, 1.548, p.y) * smoothstep(0.02, 0.05, p.z);
  p.x += 0.0042 * uRigC.x * jw; p.z += 0.0032 * uRigC.y * jw;
  return p;
}
vec3 faceLift(vec3 p, float slot) {
  bool face = is(slot, ${FIG_SLOT.face}.0) || is(slot, ${FIG_SLOT.hair}.0) || is(slot, ${FIG_SLOT.lid}.0);
  // THE CHIN'S LENGTH. From the mouth to the turn of the chin the head's mesh has 28 mm, where a man has 45 to 50:
  // seen from in front the chin was a third too short and the whole face read as long above it. Everything on the
  // front of the head under the mouth is drawn down in proportion, here, after the paint's coordinates are taken,
  // so the chin's paint, the stubble and a beard go with it (as uFaceUp does for the thirds).
  // (all of it at the chin and less back along the jaw, none by its angle: the jaw's lower edge then climbs from
  // the chin to under the ear, where it meets the neck. Drawn down evenly, the whole jaw was a box with a ledge
  // behind it over the neck.)
  if (face && p.y < 1.558) p.y -= uChinLong * (1.558 - p.y) * smoothstep(0.012, 0.078, p.z);
  // (and the jaw's corner comes down with it, to about the level of the lower lip, well under the ear: the ramus is
  // long and near upright, and the jaw's edge runs forward from its corner at a gentle slope. Left up under the ear,
  // the edge climbed steeply all the way from the chin and there was no corner.)
  if (face && p.y < 1.605) p.y -= uChinLong * 0.007 * smoothstep(1.605, 1.56, p.y) * (1.0 - smoothstep(0.012, 0.078, p.z)) * smoothstep(-0.045, -0.012, p.z);
  // (and the mouth a little lower under the nose with it: the space between them a few millimetres longer)
  if (face && p.y < 1.588) p.y -= 0.0035 * uChinLong * smoothstep(1.588, 1.572, p.y) * smoothstep(0.012, 0.078, p.z);
  if (face && p.y < 1.64) p.y += uFaceUp * smoothstep(1.64, 1.588, p.y);
  if (is(slot, ${FIG_SLOT.face}.0)) p = faceRig(p);
  return p;
}
vec3 mouthMorph(vec3 p, float slot, vec2 uv) {
  // a second head (its own bone) blinks on its own clock and keeps its mouth shut
  bool second = int(aBones.x + 0.5) == ${FIGURE_BONE.head2};
  if (is(slot, ${FIG_SLOT.lid}.0)) { p.y += (second ? uBlink2 : max(uBlink, p.x > 0.0 ? uWink.x : uWink.y)) * uv.x * uv.y; return p; }
  if (second || uMouthA.x + uMouthA.y + uMouthA.z <= 0.0) return p;
  // a beard hangs below the skin's limit and goes with the jaw
  float m = smoothstep(0.02, 0.055, p.z) * (1.0 - smoothstep(0.055, 0.08, abs(p.x))) * (is(slot, ${FIG_SLOT.hair}.0) ? 1.0 : smoothstep(1.505, 1.525, p.y)) * (1.0 - smoothstep(1.6, 1.625, p.y));
  float j = smoothstep(1.5665, 1.548, p.y), lip = exp(-pow(p.x / 0.04, 2.0) - pow((p.y - 1.565) / 0.018, 2.0));
  p.y -= uMouthA.x * 0.017 * j * m;
  p.z -= uMouthA.x * 0.004 * j * m;
  p.x *= 1.0 + (uMouthA.y * 0.14 - uMouthA.z * 0.3) * lip * m;
  p.z += uMouthA.z * 0.008 * lip * m;
  return p;
}
// The hand (figure.js handSculpt tags each finger and the thumb -(1 + finger + 0.9 t) in aux, t how far along it a
// point is). Every finger has three hinges, its knuckle and its two joints, and swings forward of its neighbours at
// the knuckle; the thumb has three, its root, its knuckle and its last joint, and swings across the palm at its
// root. uHandL and uHandR are the two hands' poses (gl/figure-hands.js handPose: twenty angles, radians folded past
// as modelled; for each finger in turn its three hinges and its swing, then the thumb's root, its swing, its
// knuckle and its last joint), the left hand's as given and the right's mirrored. A point folds at each hinge it's
// past, from the tip back, each blended in over a few millimetres so the skin creases instead of tearing. uHandX
// z and w is how far each forearm is turned (radians, the palm toward the front positive): the turn goes on
// along the forearm from nothing at the elbow to all of it at the wrist, as the two bones cross, and the hand's
// own bone carries the whole of it (gl/room-people.js twistHand), so a turned wrist doesn't wring like a sweet
// wrapper. Done in bind space before the skin, to the normals as well as the points: p' = R p + o.
uniform vec4 uHandL[5];
uniform vec4 uHandR[5];
uniform vec4 uHandX;
// The two hands' scales about the wrist (figure.js handScaleOf, as the mesh was built at) and how much longer than
// modelled a spidery hand's finger and thumb bones are (gl/figure-hands.js handKOf): [left, right, fingers, thumb].
uniform vec4 uHandK;
// Each finger's joints on the left hand as modelled (figure.js fingerJointsOf, scale 1): fjK the knuckle,
// fjP the middle joint, fjD the last, fjT how far along the finger the two finger joints fall; and the thumb's.
// handJ moves one onto this hand: out along the finger from its root by the bones' length, then scaled about the wrist.
${FINGER_GLSL}
vec3 handJ(vec3 j, vec3 root, float l, float k, vec3 sx) {
  vec3 W = vec3(${HAND_WRIST.map((v) => v.toFixed(4)).join(', ')}) * sx, r = root * sx;
  return W + (r + (j * sx - r) * l - W) * k;
}
mat3 turnZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
mat3 turnX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 turnY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
// about a unit line u (Rodrigues), as gl/figure-hands.js turnAbout
mat3 turnU(vec3 u, float a) {
  float c = cos(a), s = sin(a), k = 1.0 - c;
  return mat3(c + u.x * u.x * k, u.y * u.x * k + u.z * s, u.z * u.x * k - u.y * s,
              u.x * u.y * k - u.z * s, c + u.y * u.y * k, u.z * u.y * k + u.x * s,
              u.x * u.z * k + u.y * s, u.y * u.z * k - u.x * s, c + u.z * u.z * k);
}
// another turn R about a pivot c, after the one there is
void then(inout mat3 R, inout vec3 o, mat3 T, vec3 c) { R = T * R; o = T * (o - c) + c; }
// a hand's four angles for finger fi (or the thumb, 4), picked by selects, never a variable index (FINGER_GLSL)
vec4 poseOf(bool L, int fi) {
  return L ? (fi == 0 ? uHandL[0] : fi == 1 ? uHandL[1] : fi == 2 ? uHandL[2] : fi == 3 ? uHandL[3] : uHandL[4])
           : (fi == 0 ? uHandR[0] : fi == 1 ? uHandR[1] : fi == 2 ? uHandR[2] : fi == 3 ? uHandR[3] : uHandR[4]);
}
void handXf(vec3 p, float aux, out mat3 R, out vec3 o) {
  R = mat3(1.0); o = vec3(0.0);
  float side = p.x > 0.0 ? 1.0 : -1.0;
  if (aux > -0.5) {
    // the forearm, turned by how much of the elbow-to-wrist it's past, on what of it the forearm's bone carries
    float tw = side > 0.0 ? uHandX.z : uHandX.w;
    if (tw == 0.0 || abs(p.x) < 0.1) return;
    float fb = side > 0.0 ? ${FIGURE_BONE.farmL}.0 : ${FIGURE_BONE.farmR}.0, w = 0.0;
    for (int k = 0; k < 4; k++) if (abs(aBones[k] - fb) < 0.5) w += aWeights[k];
    float along = clamp((1.10 - p.y) / 0.25, 0.0, 1.0) * w;
    if (along > 0.0) then(R, o, turnY(side * tw * along), vec3(side * 0.195, 0.0, -0.01));
    return;
  }
  float q = -aux - 1.0, f = floor(q + 0.0001), t = clamp((q - f) / 0.9, 0.0, 1.0);
  bool L = side > 0.0;
  int fi = int(f + 0.5);
  vec4 a = poseOf(L, fi);
  vec3 sx = vec3(side, 1.0, 1.0);
  float hk = L ? uHandK.x : uHandK.y;
  if (fi > 3) {
    // the thumb: its last joint, its knuckle and its root, then swung across the palm
    then(R, o, turnZ(-side * a.w * smoothstep(THT.y - 0.06, THT.y + 0.04, t)), handJ(THI, THK, uHandK.w, hk, sx));
    then(R, o, turnZ(-side * a.z * smoothstep(THT.x - 0.07, THT.x + 0.05, t)), handJ(THM, THK, uHandK.w, hk, sx));
    then(R, o, turnZ(-side * a.x * smoothstep(0.0, 0.12, t)), handJ(THK, THK, 1.0, hk, sx));
    // swung across the palm, and turned on its own length as it goes, so its pad comes round to the fingers'
    if (a.y != 0.0) {
      then(R, o, turnU(THA * sx, side * a.y * TROLL * smoothstep(0.0, 0.12, t)), handJ(THK, THK, 1.0, hk, sx));
      then(R, o, turnY(-side * a.y), handJ(THS, THS, 1.0, hk, sx));
    }
    return;
  }
  vec3 K0 = fjK(fi);
  vec3 K = handJ(K0, K0, 1.0, hk, sx), P = handJ(fjP(fi), K0, uHandK.z, hk, sx), D = handJ(fjD(fi), K0, uHandK.z, hk, sx);
  vec2 jt = fjT(fi);
  then(R, o, turnZ(-side * a.z * smoothstep(jt.y - 0.06, jt.y + 0.04, t)), D);
  then(R, o, turnZ(-side * a.y * smoothstep(jt.x - 0.07, jt.x + 0.05, t)), P);
  then(R, o, turnZ(-side * a.x * smoothstep(0.0, 0.14, t)), K);
  // swung forward of its neighbours about the knuckle
  if (a.w != 0.0) then(R, o, turnX(a.w), vec3(0.0, K.y, K.z));
}
// What a hand holds, if it's something its fingers close round (a bat's handle): a cylinder in the hand's bind space,
// uHoldL[0] its axis's point and its radius, uHoldL[1] its axis's way and whether it's held; the right hand's in
// uHoldR, mirrored. A finger or thumb bent into it is laid on its surface instead, as flesh flattens against wood, so a
// fist closes round it as far as a real one does (gl/figure-hands.js holdPush, the same in JS).
uniform vec4 uHoldL[2];
uniform vec4 uHoldR[2];
vec3 holdPush(vec3 p, vec3 rest, float aux) {
  if (aux > -0.5) return p;
  bool L = rest.x > 0.0;
  vec4 a = L ? uHoldL[0] : uHoldR[0], b = L ? uHoldL[1] : uHoldR[1];
  if (b.w < 0.5) return p;
  vec3 d = p - a.xyz;
  float t = dot(d, b.xyz);
  vec3 q = d - b.xyz * t;
  float l = length(q);
  return l >= a.w || l < 1e-6 ? p : a.xyz + b.xyz * t + q * (a.w / l);
}
mat3x4 boneAt(float b) { int i = int(b + 0.5) * 3; return mat3x4(uBone[i], uBone[i + 1], uBone[i + 2]); }
// Dual-quaternion skinning: each bone's rotation and translation as one unit quaternion pair, blended and
// renormalised, so a bend or a twist keeps the limb's volume. Linear blending averages the matrices and the
// average of two rotations is shorter than either: an elbow or knee caves in as it bends and a forearm
// pinches like a sweet wrapper as it turns. Each bone may carry one uniform scale (a person's height), which
// is blended alone and applied before the rotation, and a stretch along bind Y on top of it (a person's longer legs
// or shorter waist, figure-proportion.js), blended alone the same way. Both are read off the columns: the first is
// the scale, the second's length over it the stretch.
vec4 qMul(vec4 a, vec4 b) { return vec4(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz)); }
// a bone's rows as [rotation quaternion, dual part], its scale and its stretch along bind Y
void boneDQ(float b, out vec4 q0, out vec4 qd, out float sc, out float st) {
  int i = int(b + 0.5) * 3;
  vec4 r0 = uBone[i], r1 = uBone[i + 1], r2 = uBone[i + 2];
  sc = length(vec3(r0.x, r1.x, r2.x));
  st = length(vec3(r0.y, r1.y, r2.y)) / sc;
  vec3 iv = vec3(1.0, 1.0 / st, 1.0) / sc;
  vec3 a0 = r0.xyz * iv, a1 = r1.xyz * iv, a2 = r2.xyz * iv;
  float tr = a0.x + a1.y + a2.z;
  if (tr > 0.0) { float S = sqrt(tr + 1.0) * 2.0; q0 = vec4((a2.y - a1.z) / S, (a0.z - a2.x) / S, (a1.x - a0.y) / S, 0.25 * S); }
  else if (a0.x > a1.y && a0.x > a2.z) { float S = sqrt(1.0 + a0.x - a1.y - a2.z) * 2.0; q0 = vec4(0.25 * S, (a0.y + a1.x) / S, (a0.z + a2.x) / S, (a2.y - a1.z) / S); }
  else if (a1.y > a2.z) { float S = sqrt(1.0 + a1.y - a0.x - a2.z) * 2.0; q0 = vec4((a0.y + a1.x) / S, 0.25 * S, (a1.z + a2.y) / S, (a0.z - a2.x) / S); }
  else { float S = sqrt(1.0 + a2.z - a0.x - a1.y) * 2.0; q0 = vec4((a0.z + a2.x) / S, (a1.z + a2.y) / S, 0.25 * S, (a1.x - a0.y) / S); }
  qd = 0.5 * qMul(vec4(r0.w, r1.w, r2.w, 0.0), q0);
}
vec3 skinAll(vec4 h) {
  vec4 b0 = vec4(0.0), bd = vec4(0.0), first = vec4(0.0, 0.0, 0.0, 1.0);
  float sc = 0.0, sy = 0.0;
  for (int k = 0; k < 4; k++) {
    float w = aWeights[k];
    if (w <= 0.0) continue;
    vec4 q0, qd; float s, st;
    boneDQ(aBones[k], q0, qd, s, st);
    if (b0 == vec4(0.0)) first = q0;
    if (dot(q0, first) < 0.0) { q0 = -q0; qd = -qd; }
    b0 += w * q0; bd += w * qd; sc += w * s; sy += w * st;
  }
  float L = length(b0);
  if (L < 1e-6) return h.xyz;
  b0 /= L; bd /= L;
  vec3 v = h.w > 0.5 ? h.xyz * vec3(sc, sc * sy, sc) : h.xyz;
  vec3 r = v + 2.0 * cross(b0.xyz, cross(b0.xyz, v) + b0.w * v);
  if (h.w < 0.5) return r;
  return r + 2.0 * (b0.w * bd.xyz - bd.w * b0.xyz + cross(b0.xyz, bd.xyz));
}
// POSE-SPACE CORRECTIVES (docs/proposals/hd-figure.md "Corrective shapes"). The skinning alone can't hold a joint's
// shape at the end of its range, so here the joints' angles (uPsd*, worked out from the bones in pose()) reshape
// the skin round them. Every layer at a rest point is moved the same, so a sleeve stays over the arm under it, and
// the ink runs the same, so the outline follows.
uniform vec4 uPsdA;   // each arm's elevation from hanging, L, R (radians); how far it's raised forward, L, R (-1 back to 1)
uniform vec4 uPsdK;   // tune (FIGURE_PSD): the shoulder's linear share, the lift's start and end, the side's share
uniform vec4 uPsdS;   // tune: the side's depth front to back, the lift it starts at and is whole by, and how much less raised forward
// linear blend skinning: each bone's matrix applied and the results averaged by weight. Round a joint the average
// of two places on the arc is inside the arc, so a point shared by two bones comes in toward the joint instead of
// out round it as the dual quaternions carry it
vec3 skinLin(vec3 v) {
  vec3 o = vec3(0.0);
  for (int k = 0; k < 4; k++) { float w = aWeights[k]; if (w > 0.0) o += w * (vec4(v, 1.0) * boneAt(aBones[k])); }
  return o;
}
// how much of a vertex two bones carry between them
float onBones(float a, float b) { float w = 0.0; for (int k = 0; k < 4; k++) if (abs(aBones[k] - a) < 0.5 || abs(aBones[k] - b) < 0.5) w += aWeights[k]; return w; }
vec3 skinPos(vec3 v, vec3 r) {
  vec3 p = skinAll(vec4(v, 1.0));
  if (uPsdK.x <= 0.0) return p;
  float ax = abs(r.x), e = r.x >= 0.0 ? uPsdA.x : uPsdA.y;
  // THE ARMPIT. A point the chest and the arm share is turned halfway about the shoulder joint, which puts the torso's
  // shoulder out past the joint as a lobe under a raised arm, with the arm coming out of its top. Taken toward the
  // linear blend as the arm rises, it comes in under the arm instead, where the armpit's hollow is.
  // (not over the top, where the shoulder's round has to keep its height or a raised arm leaves a dip beside the neck)
  // (only what the torso and the upper arm carry: the elbow is the elbow's, and a forearm hanging beside the ribs is
  // the arm's already)
  bool Lf = r.x >= 0.0;
  float own = 1.0 - step(0.001, onBones(Lf ? ${FIGURE_BONE.farmL}.0 : ${FIGURE_BONE.farmR}.0, Lf ? ${FIGURE_BONE.handL}.0 : ${FIGURE_BONE.handR}.0));
  float lift = smoothstep(uPsdK.y, uPsdK.z, e) * own;
  float pit = smoothstep(0.08, 0.13, ax) * smoothstep(1.1, 1.2, r.y) * smoothstep(1.43, 1.37, r.y) * lift;
  if (pit > 0.0) p = mix(p, skinLin(v), uPsdK.x * pit);
  // and the side under it goes up with the arm: the lats and the armpit's two folds are drawn up into the arm's
  // underside, a share of the arm's own move that grows from the waist to the armpit, so the side runs on into the
  // arm instead of stopping at a shelf the arm stands on. More of the back than the front: the lats go up with the
  // arm, and a bust or the pectoral's edge drawn out toward the elbow is a fin.
  // (raised forward, the arm draws the chest's front up as a sheet to the elbow, so the side's share is mostly for an
  // arm raised out to the side)
  float fw = r.x >= 0.0 ? uPsdA.z : uPsdA.w;
  float side = smoothstep(uPsdS.y, uPsdS.z, e) * (1.0 - uPsdS.w * fw * fw) * own * uPsdK.w * smoothstep(1.0, 1.32, r.y) * smoothstep(1.42, 1.3, r.y) * smoothstep(0.09, 0.15, ax) * exp(-pow(r.z / (r.z > 0.0 ? 0.055 : uPsdS.x), 2.0));
  if (side > 0.0) p = mix(p, vec4(v, 1.0) * boneAt(Lf ? ${FIGURE_BONE.uarmL}.0 : ${FIGURE_BONE.uarmR}.0), side);
  return p;
}
// Cloth that hangs. The skin carries a garment with the body; where nothing holds it up it falls instead. A long
// skirt (a coat, a cassock) hangs from the waist straight down, except where a thigh is under it, so sitting it
// parts and drops between and beside the legs instead of riding out on them as a sack; an open front hangs from
// the chest when he leans forward, and falls away from him. Both lag the hips (uSway), so a hem swings. Standing
// still, the hang and the skin agree and nothing moves. The ink skins with the same, so the outline follows.
uniform vec4 uDrape;         // x: a long skirt hangs, y: an open front hangs, z: the hem's height, w: the floor (room y)
uniform float uOpenW;        // how wide an open front stands apart (figure.js FIGURE_CUTS openW; a shirt's is 1)
uniform vec3 uSway;          // where the cloth thinks the hips are, less where they are (room metres)
// The bust's bounce: the chest bone's lag behind where it is (gl/room-people.js), applied to whatever lies over
// the bust, skin or cloth, so a top moves with what's under it. uBust.w is the bust (0 to 1); a bigger one moves more.
uniform vec4 uBust;          // xyz the spring's lag (room metres), w the bust
uniform vec4 uSeat;          // the same for the seat off the pelvis, w the butt
uniform float uSqueeze;      // a dancer pressing her bust together with her arms (actor3d.js squeeze), 0 to 1
uniform vec4 uGroin;         // the same for a man's genitals off the pelvis (figure.js groin forms), w 1 when they swing
vec3 jiggle(vec3 p, vec3 r) {
  // the seat: each cheek over the back of the hips, moved by the pelvis's spring and pulled down only a touch (more
  // and it reads as a sag)
  if (uSeat.w > 0.0) {
    float ax = abs(r.x), ws = exp(-pow((ax - 0.075) / (0.065 + 0.03 * uSeat.w), 2.0)) * exp(-pow((r.y - 0.9) / (0.065 + 0.03 * uSeat.w), 2.0)) * smoothstep(0.0, -0.04, r.z) * smoothstep(0.008, 0.04, ax);
    p += (uSeat.xyz * (0.6 + 1.2 * uSeat.w) + vec3(0.0, -0.004 * uSeat.w * uSeat.w * (0.6 + 0.4 * smoothstep(0.93, 0.86, r.y)), 0.0)) * ws;
  }
  // a man's genitals: what stands off the front of the crotch, moved by the pelvis's spring, the tip most and the
  // root not at all, so they swing from where they hang
  if (uGroin.w > 0.0) {
    float wg = exp(-pow(r.x / 0.034, 2.0)) * smoothstep(0.866, 0.8, r.y) * smoothstep(0.74, 0.78, r.y) * smoothstep(0.04, 0.065, r.z);
    p += uGroin.xyz * (0.5 + 1.1 * smoothstep(0.84, 0.79, r.y)) * wg * uGroin.w;
  }
  if (uBust.w <= 0.0) return p;
  float ax = abs(r.x), w = exp(-pow((ax - 0.094 - 0.02 * uBust.w) / (0.06 + 0.05 * uBust.w), 2.0)) * exp(-pow((r.y - 1.27 + 0.05 * uBust.w) / (0.06 + 0.04 * uBust.w), 2.0)) * smoothstep(-0.01, 0.04, r.z);
  // gravity: a steady pull toward the room's floor, whichever way the body lies, more for a bigger bust, so it
  // hangs standing and settles out to the sides lying back. Fuller below the middle, as the weight is.
  float lowK = 0.6 + 0.4 * smoothstep(1.3, 1.18, r.y);
  // the squeeze: each side pushed in toward the middle from its outer side, so they meet and rise a little and come
  // forward, the cleavage deepening between them
  if (uSqueeze > 0.0) {
    float sOut = smoothstep(0.02, 0.12, ax);
    p += vec3(-sign(r.x) * (0.012 + 0.016 * uBust.w) * sOut, 0.006 + 0.006 * uBust.w, 0.006 + 0.008 * uBust.w) * uSqueeze * w;
  }
  return p + (uBust.xyz * (0.6 + 0.9 * uBust.w) +vec3(0.0, -0.012 * uBust.w * uBust.w * lowK, 0.0)) * w;
}
// Muscles that answer the joints. The relief in figure.js is laid on the rest pose; here, in bind space before
// skinning, the biceps swells and rises as its elbow bends, and the front of the knee squares out as its knee bends,
// so a bent arm or a sitter's knee doesn't keep the shape of a straight one. Every layer at a point is pushed the
// same, so a sleeve or trouser leg stays over the skin under it. uFlex: elbow L, elbow R, knee L, knee R, 0 to 1.
// uPsdC: each elbow's bend in radians, L, R, and how much muscle there is to swell (armSwell). gFlexN is how far these
// pushes tilt the skin, which the lit pass adds to its normals, or a risen biceps is only ever an outline.
uniform vec4 uFlex;
uniform vec4 uPsdC;
// (FLEX_TILT: only the pass that lights the skin keeps it.)
#ifdef FLEX_TILT
vec3 gFlexN = vec3(0.0);
#endif
vec3 flexPush(vec3 p, vec3 r, vec3 n) {
  if (dot(uFlex, uFlex) <= 0.0) return p;
  float ax = abs(r.x);
  vec2 f = r.x >= 0.0 ? uFlex.xz : uFlex.yw, nh = n.xz / max(length(n.xz), 1e-4);   // f: this side's elbow and knee
  // the biceps: the front of the upper arm, its peak moving up toward the shoulder as it shortens, and the arm under
  // it drawn in where the muscle has left its tendon
  float up = r.y - 1.235 - 0.022 * f.x, low = r.y - 1.158;
  float arm = exp(-pow((ax - 0.19) / 0.042, 2.0)) * smoothstep(-0.012, 0.02, r.z) * f.x * uPsdC.z;
  float swell = 0.0155 * exp(-up * up / 0.0018) * arm, slack = 0.004 * exp(-low * low / 0.0007) * arm;
#ifdef FLEX_TILT
  gFlexN.y += swell * up / 0.0009 - slack * low / 0.00035;
#endif
  // the front of the knee: the kneecap and the tendon under it, between the thigh's teardrop and the shin
  float knee = exp(-pow((ax - 0.078) / 0.045, 2.0) - pow((r.y - 0.51) / 0.035, 2.0)) * smoothstep(0.0, 0.035, r.z);
  return p + vec3(nh.x, 0.0, nh.y) * (swell - slack + 0.006 * f.y * knee);
}
// THE CORRECTIVES THAT BEND WITH A JOINT, in rest space before the skinning, so whichever bones carry a point carry
// its move too: what's pushed toward the front of a bent knee goes out along the bend. Every layer at a point is
// pushed the same, as flexPush's are. uPsdB is each hip's flexion and each knee's bend, uPsdC each elbow's, in
// radians from straight (worked out in pose()); uPsdU their strengths (FIGURE_PSD: the seat, the knee, the elbow).
uniform vec4 uPsdB;
uniform vec4 uPsdU;
uniform vec4 uCap;    // how far each upper arm is turned about its own length, L, R (armTwist); how far the skin over it comes out, L, R
uniform float uCapIn; // and how much of that the outside goes in
// THE RAISED SHOULDER. Two things, both on the arm's round and the skin over the joint, in rest space.
// An upper arm turns about its own length (a forearm held up, or folded across), and all of it is one bone, so the
// deltoid went round with the elbow while the skin over the joint stayed: a pleat, and a beak of muscle on top. A real
// one is held at the shoulder and wrings along its length, so the turn is taken back out of its top and grows to the
// whole by the elbow. And hanging, the skin between the deltoid and the top of the shoulder cuts straight across, close
// by the joint, so an arm straight out had a knob with a dip beside it: as it comes up level that skin is let out to meet
// both and the deltoid drawn in, by what this figure's own needs (figure-shoulder.js levelCap). The curve is wider on
// the neck's side: a lite arm has no point at all across the cut, only the two at its ends. It lets go again above level,
// where the skin folds. (The gate, scripts/shapes/figure-shoulder.mjs, has this sum too.)
vec3 capRound(vec3 p, vec3 r, inout vec3 n, inout vec3 nf) {
  bool R = r.x < 0.0;
  vec2 k = R ? uCap.yw : uCap.xz;
  if (abs(r.x) < 0.1 || r.y < 1.16 || r.y > 1.5) return p;
  float a = k.x * onBones(R ? ${FIGURE_BONE.uarmR}.0 : ${FIGURE_BONE.uarmL}.0, -1.0) * smoothstep(1.16, 1.38, r.y), c = cos(a), s = sin(a);
  mat3 T = mat3(c, 0, s, 0, 1, 0, -s, 0, c);
  vec3 o = vec3(R ? -0.195 : 0.195, 1.39, -0.01), d = T * (p - o);
  n = T * n; nf = T * nf;
  float l = length(d) + 1e-4, q = atan(d.x * sign(r.x), d.y), g = (q - 0.7) / (q < 0.7 ? 1.2 : 0.7), h = q / 0.45 - 4.4;
  return o + d + d / l * (exp(-g * g) - uCapIn * exp(-h * h)) * (1.0 - d.z * d.z / l / l) * smoothstep(0.13, 0.095, l) * k.y;
}
vec3 psdBend(vec3 p, vec3 r) {
  if (uPsdU.w <= 0.0) return p;
  bool Lf = r.x >= 0.0;
  float ax = abs(r.x), sd = Lf ? 1.0 : -1.0;
  vec3 d = vec3(0.0);
  // (the hand hangs beside the thigh and the forearm beside the ribs at rest: neither is the leg's or the torso's)
  float limb = onBones(Lf ? ${FIGURE_BONE.farmL}.0 : ${FIGURE_BONE.farmR}.0, Lf ? ${FIGURE_BONE.handL}.0 : ${FIGURE_BONE.handR}.0);
  // THE SEAT. Sat down, the glutes and the backs of the thighs bear the weight: they flatten under it and spread out to
  // the sides and back. The glutes' lower half comes up toward the hips and out, the backs of the thighs in toward the
  // bone and out round it, as the hips bend from a little past standing to a right angle.
  if (r.y > 0.6 && r.y < 0.97 && r.z < 0.02 && limb <= 0.0) {
    float h = smoothstep(0.7, 1.45, Lf ? uPsdB.x : uPsdB.y) * uPsdU.x;
    if (h > 0.0) {
      float back = smoothstep(0.0, -0.06, r.z);
      // the glute's lower half: the cheek from the fold up to the hips' widest
      float g = back * smoothstep(0.015, 0.05, ax) * smoothstep(0.2, 0.13, ax) * smoothstep(0.76, 0.81, r.y) * smoothstep(0.93, 0.86, r.y);
      float low = smoothstep(0.9, 0.79, r.y);
      d += g * vec3(sd * 0.012 * low, 0.022 * low, -0.004) * h;
      // the thigh's back: flattened toward the bone and let out to the sides, most just under the fold
      float tb = back * smoothstep(0.62, 0.72, r.y) * smoothstep(0.86, 0.8, r.y) * smoothstep(0.02, 0.05, ax);
      d += tb * vec3(sign(ax - 0.095) * sd * 0.007, 0.0, 0.012) * h;
    }
  }
  // THE KNEE, BENT DEEP. The front of the knee is the end of the thigh bone with the kneecap on it, a broad round, not
  // the corner the two tubes make: it's let out along the bend. Behind, the hamstrings and the calf press on each other
  // and flatten where they meet instead of standing through one another.
  if (r.y > 0.36 && r.y < 0.64 && ax > 0.01 && ax < 0.19 && limb <= 0.0) {
    float kn = smoothstep(1.2, 2.3, Lf ? uPsdB.z : uPsdB.w) * uPsdU.y;
    if (kn > 0.0) {
      float cx = ax - 0.088;
      float front = smoothstep(0.01, 0.045, r.z) * exp(-pow(cx / 0.06, 2.0) - pow((r.y - 0.49) / 0.05, 2.0));
      float behind = smoothstep(-0.01, -0.05, r.z) * exp(-pow(cx / 0.055, 2.0));
      float ham = behind * smoothstep(0.5, 0.53, r.y) * smoothstep(0.64, 0.56, r.y), calf = behind * smoothstep(0.36, 0.41, r.y) * smoothstep(0.49, 0.46, r.y);
      d += vec3(0.0, 0.0, 0.018) * front * kn + vec3(sd * sign(cx) * 0.004, 0.0, 0.011) * (ham + calf) * kn;
    }
  }
  // THE ELBOW. Its point is the end of the forearm's bone, and it stands out behind from the first few degrees of bend:
  // by a right angle the back of the arm runs straight down to it and the forearm straight out from it. (It came out
  // only past 80°, by 12 mm at the very end, so an arm bent the way most are was a hose with a round corner.) Bent
  // full, the biceps and the forearm's muscles press flat on each other inside and spread a little to the sides.
  if (r.y > 1.0 && r.y < 1.2 && ax > 0.13 && ax < 0.26 && onBones(Lf ? ${FIGURE_BONE.uarmL}.0 : ${FIGURE_BONE.uarmR}.0, Lf ? ${FIGURE_BONE.farmL}.0 : ${FIGURE_BONE.farmR}.0) > 0.99) {
    vec2 eb = smoothstep(vec2(1.4, 0.2), vec2(2.4, 1.5), vec2(Lf ? uPsdC.x : uPsdC.y)) * uPsdU.z;   // bent full, and bent at all
    float cx = ax - 0.195, ox = ax - 0.18, oy = r.y - 1.108;
    d.z = -0.0115 * eb.y * smoothstep(-0.01, -0.03, r.z) * exp(-ox * ox / 0.0004 - oy * oy / 0.0002);   // (nothing above reaches this high)
#ifdef FLEX_TILT
    gFlexN -= vec3(sd * ox / 0.0002, oy / 0.0002, 0.0) * d.z;
#endif
    d += vec3(sd * sign(cx) * 0.004, 0.0, -0.009) * eb.x * smoothstep(0.0, 0.03, r.z) * exp(-cx * cx / 0.0016 - oy * oy / 0.0025);
  }
  return p + d;
}
// A long coat's panels (gl/room-people.js coatOf): four springs round the skirt, front left, front right, back left,
// back right, each with a link for its hem. uCoat is each panel's lag halfway down the cloth, uCoatH its hem's, in room
// metres; uCoatK is [on, the clock in seconds, the hem's height, 0]. A point of the skirt takes the panels round it by
// where it sits (left or right, front or back) and its share down the cloth: nothing at the waist, the panel's spring
// halfway, the hem's link at the hem. So a stride swings the front over the leg and the back trails, and the hem
// arrives last. Moving, the hem ripples too, a small wave running round it, more the faster the cloth is trailing.
uniform vec3 uCoat[4];
uniform vec3 uCoatH[4];
uniform vec4 uCoatK;
vec3 coatSway(vec3 r, float len) {
  if (uCoatK.x <= 0.0) return vec3(0.0);
  float L = max(0.05, 0.93 - uCoatK.z), u = clamp(len / L, 0.0, 1.0);
  float lr = clamp(0.5 + r.x / 0.18, 0.0, 1.0), fb = clamp(0.5 + r.z / 0.16, 0.0, 1.0);
  vec3 S = mix(mix(uCoat[3], uCoat[2], lr), mix(uCoat[1], uCoat[0], lr), fb);
  vec3 H = mix(mix(uCoatH[3], uCoatH[2], lr), mix(uCoatH[1], uCoatH[0], lr), fb);
  vec3 d = u < 0.5 ? S * smoothstep(0.0, 0.5, u) : mix(S, H, (u - 0.5) * 2.0);
  // the ripple: round the hem and down it, out from the body, as much as the hips' trail says it's moving
  float go = clamp(length(uSway) / 0.08, 0.0, 1.0), a = atan(r.x, r.z);
  vec3 out3 = normalize(vec4(r.x, 0.0, r.z + 0.001, 0.0) * boneAt(${FIGURE_BONE.pelvis}.0));
  return d + out3 * (0.012 * go * u * u * sin(uCoatK.y * 7.5 + a * 3.0 - u * 6.0));
}
// The stretch along bind Y a bone carries (a person's own leg or waist length, figure-proportion.js): its second
// column's length over its first's. A hang falls as far as the skin under it reaches, or a long skirt's front, held
// on the thigh, and its sides, hung from the hips, part at the knee.
float stretchOf(float b) { mat3x4 M = boneAt(b); return length(vec3(M[0].y, M[1].y, M[2].y)) / length(vec3(M[0].x, M[1].x, M[2].x)); }
// (how far the thighs pushed this point of a skirt out, in metres, and which way: the outline's pass reads them)
float gPush = 0.0;
vec3 gPushN = vec3(0.0, 0.0, 1.0);
// (how much of a point of a skirt lies across a seated lap, and the lap's own frame there: main turns its normal by it)
float gLap = 0.0;
mat3x4 gLapM;
vec3 drape(vec3 p, vec3 r, float slot, float aux) {
  p = jiggle(p, r);
  bool apronP = is(slot, ${FIG_SLOT.gear}.0) && int(aux + 0.5) == ${FIG_PIECE.apron};
  bool skirtP = apronP || (is(slot, ${FIG_SLOT.legs}.0) && int(aux + 0.5) == ${FIG_PIECE.skirt});
  if (!skirtP && (!is(slot, ${FIG_SLOT.top}.0) || int(aux + 0.5) != ${FIG_PIECE.torso})) return p;
  float ax = abs(r.x);
  if ((uDrape.x > 0.0 || skirtP) && r.y < 0.93) {
    float len = 0.93 - r.y;
    vec3 A = vec4(r.x, 0.93, r.z, 1.0) * boneAt(${FIGURE_BONE.pelvis}.0);
    vec3 cs = coatSway(r, len);
    float drop = len + (stretchOf(${FIGURE_BONE.thighL}.0) - 1.0) * (${THIGH_AT.toFixed(3)} - max(r.y, ${KNEE_Y.toFixed(3)})) + (stretchOf(${FIGURE_BONE.shinL}.0) - 1.0) * max(0.0, ${KNEE_Y.toFixed(3)} - r.y);
    vec3 H = A + vec3(0.0, -drop, 0.0) + uSway * len * 1.4 + cs;
    // over the top of each thigh it's held up; between the legs, outside them and behind, it falls
    float held = max(exp(-pow((ax - 0.09) / 0.075, 2.0)), smoothstep(0.03, -0.03, r.z));
    float f = (skirtP ? 1.0 : min(uDrape.x, 1.0)) * smoothstep(0.04, 0.3, len) * (1.0 - held) * 0.85;
    // (what's held over the thighs takes a little of the panels: more, and the front crumpled into the leg on a stride)
    vec3 q = mix(p + uSway * len * 0.5 + cs * 0.25, H, f);
    // the two thighs, a rod each from the hip to the knee
    mat3x4 TL = boneAt(${FIGURE_BONE.thighL}.0), TR = boneAt(${FIGURE_BONE.thighR}.0);
    vec3 aL = vec4(0.095, 0.92, 0.005, 1.0) * TL, dL = vec4(0.078, 0.49, 0.012, 1.0) * TL - aL;
    vec3 aR = vec4(-0.095, 0.92, 0.005, 1.0) * TR, dR = vec4(-0.078, 0.49, 0.012, 1.0) * TR - aR;
    // Sat down, the front of a skirt or an apron lies across the lap from one thigh to the other. Its middle is on the
    // pelvis and hangs, which is right standing; seated it dropped between the knees as a tongue and left the lap bare.
    // So as both thighs come up it goes with the two of them, by how near each it is, and past the knee with the shins.
    // (a dress's skirt is in the top's slot: uDrape.x is 2 for one. A coat opens over the lap and is left to.)
    if (skirtP || uDrape.x > 1.5) {
      gLap = smoothstep(-0.8, -0.4, normalize(dL).y) * smoothstep(-0.8, -0.4, normalize(dR).y) * smoothstep(0.02, 0.14, len) * smoothstep(-0.03, 0.01, r.z) * smoothstep(0.24, 0.18, ax);
      if (gLap > 0.0) {
        float wl = smoothstep(-0.09, 0.09, r.x), sh = smoothstep(0.54, 0.42, r.y);
        gLapM = (TR * (1.0 - sh) + boneAt(${FIGURE_BONE.shinR}.0) * sh) * (1.0 - wl) + (TL * (1.0 - sh) + boneAt(${FIGURE_BONE.shinL}.0) * sh) * wl;
        q = mix(q, vec4(r, 1.0) * gLapM, gLap);
      }
    }
    // A thigh never comes through a skirt, and a skirt doesn't fold in between the two of them. The skin's weights
    // can't promise either: a skirt that follows the thighs closely splits down the middle as they part, and one
    // that doesn't is walked through. So the two thighs are one shape, a tapered rod each from hip to knee where the
    // bones have them and everything between the two rods at the same height, and any point of the skirt inside that
    // is put back on its surface: the cloth spans from one thigh to the other, as a skirt pulled tight does.
    {
      // (how far down the thighs a point is, by the thigh it's nearer: the average of the two put a point beside a
      // thigh swung well forward at the wrong height on it)
      float tL = clamp(dot(q - aL, dL) / dot(dL, dL), 0.0, 1.0), tR = clamp(dot(q - aR, dR) / dot(dR, dR), 0.0, 1.0);
      float t = distance(q, aL + dL * tL) < distance(q, aR + dR * tR) ? tL : tR;
      vec3 cL = aL + dL * t, cc = aR + dR * t - cL;
      vec3 d = q - (cL + cc * clamp(dot(q - cL, cc) / dot(cc, cc), 0.0, 1.0));
      // (as wide as a full thigh, a woman's or a heavy man's, sat on and spread: at a lean thigh's 0.098 they came
      // through a seated skirt in patches)
      float L = length(d), R = mix(0.114, 0.08, t) + 0.01;
      // An apron goes over whatever is on the legs, and shorts or a skirt stand further off them than that: it's kept
      // as far out as it was cut (its own distance off the same rods at rest), or they came through it in holes, and
      // always a little further than a skirt under it, which is put on the surface above.
      if (apronP) {
        float t0 = clamp((0.92 - r.y) / 0.43, 0.0, 1.0), w0 = mix(0.095, 0.078, t0);
        // (no more than that much further, or over a big stomach's the lap stood off a seated thigh as a tent)
        R += clamp(length(vec2(max(0.0, ax - w0), r.z - mix(0.005, 0.012, t0))) - R, 0.012, 0.035);
      }
      if (L < R && L > 1e-4) { gPush = (R - L) * smoothstep(0.0, 0.05, len); gPushN = d / L; q += gPushN * gPush; }
    }
    q.y = max(q.y, uDrape.w + 0.012);
    return q;
  }
  if (uDrape.y > 0.0 && r.z > 0.0 && r.y < 1.3 && r.y > uDrape.z) {
    float hx = (0.034 + 0.05 * smoothstep(1.3, 1.02, r.y)) * uOpenW, edge = 1.0 - smoothstep(0.0, 0.12, ax - hx);
    float len = 1.3 - r.y;
    mat3x4 C = boneAt(${FIGURE_BONE.chest}.0);
    float drop = len + (stretchOf(${FIGURE_BONE.spine}.0) - 1.0) * (${WAIST_Y[1].toFixed(3)} - clamp(r.y, ${WAIST_Y[0].toFixed(3)}, ${WAIST_Y[1].toFixed(3)}));
    vec3 H = vec4(r.x, 1.3, r.z, 1.0) * C + vec3(0.0, -drop, 0.0) + uSway * len;
    vec3 fwd = normalize(vec4(0.0, 0.0, 1.0, 0.0) * C);
    // only ever away from him: upright, the belly holds it out further than the hang would
    float f = uDrape.y * edge * smoothstep(0.0, 0.1, len) * smoothstep(0.0, 0.02, dot(H - p, fwd));
    return mix(p + uSway * len * 0.3 * edge, H, f);
  }
  return p;
}
// Hair that swings. uHair.xyz is the lag of a spring on the crown behind where the head is (gl/room-people.js
// hairSwing, room metres), w how loose the cut is (figure.js hairLoose: a crop 0, long hair 1). Only the locks move
// (the hair slot with aux past 0.5, uv.y how far along the lock from its root), and the shell under them stays on the
// skull. A lock moves more toward its tip and more the further below the crown it hangs, so a ponytail or a long beard
// swings and a fringe barely stirs. The ink takes the same, so the outline follows.
// (A chain of four, not one spring: uHair.xyz is the root's, and uHair2..4 are links each following the one before
// (room-people.js linkOf), knotted at a quarter, half, three quarters and the tip of the lock. A throw runs down the
// lock a link at a time, so the tip arrives late and overshoots and the lock curves, which is what makes hair read as
// hair and not as a hat that wobbles. Each lock also takes its own share and a little delay along the chain, by its
// seed, so a head of them doesn't move as one piece.)
uniform vec4 uHair;
uniform vec3 uHair2, uHair3, uHair4;
vec3 hairSway(vec3 p, vec3 r, float slot, float aux, vec2 uv) {
  if (uHair.w <= 0.0 || !is(slot, ${FIG_SLOT.hair}.0) || aux < 0.5) return p;
  float sd = fract(aux * 7.31), along = uv.y, hang = 0.15 + 0.85 * smoothstep(1.64, 1.42, r.y);
  // where along the chain this point sits (0 the root's knot, 3 the tip's), a seed's worth later for some locks
  float s = clamp(uv.y * 3.0 + 0.4 * (sd - 0.5), 0.0, 3.0);
  vec3 c = s < 1.0 ? mix(uHair.xyz, uHair2, s) : s < 2.0 ? mix(uHair2, uHair3, s - 1.0) : mix(uHair3, uHair4, s - 2.0);
  // it hangs from its root: a swing to the side also lifts it a little, as a pendulum's bob rises
  vec3 d = c * along * hang * uHair.w * (0.7 + 0.6 * sd) * 0.6;
  d.y += 0.35 * length(d.xz);
  return p + d;
}`;

// the slots that are worn cloth, a bit each, for the shine on rubber and metal cloth (what's in the others, a glass or
// a hard hat, keeps a hard white one)
const SHINE_WORN = [FIG_SLOT.top, FIG_SLOT.legs, FIG_SLOT.shirt, FIG_SLOT.cloak, FIG_SLOT.collar].reduce((m, s) => m | (1 << s), 0);
const FACELESS_GLSL = `
// A CHROME FIGURE HAS NO FACE (uChrome, docs/proposals/the-inbetween.md): "only a smooth curve where one should be".
// Every vertex of the head (face, ears, eyes, lids, hair) above the jaw is put on one ellipsoid round the skull, in rest
// space before the skinning, and its normal is the ellipsoid's, so the head is an unbroken egg of mirror. The neck
// below the jaw keeps its own shape.
uniform float uChrome;
const vec3 FL_C = vec3(0.0, 1.635, 0.012), FL_R = vec3(0.088, 0.118, 0.102);
void faceless(inout vec3 p, inout vec3 nrm, inout vec3 nf, float slot) {
  int sl = int(slot + 0.5);
  if (uChrome < 0.5 || p.y < 1.47) return;
  if (sl != ${FIG_SLOT.face} && sl != ${FIG_SLOT.ear} && sl != ${FIG_SLOT.eye} && sl != ${FIG_SLOT.lid} && sl != ${FIG_SLOT.hair} && sl != ${FIG_SLOT.card}) return;
  vec3 q = (p - FL_C) / FL_R;
  float l = length(q);
  if (l < 1e-4) { q = vec3(0.0, 0.0, 1.0); l = 1.0; }
  // the jaw eased in, so the egg meets the neck without a step
  float k = smoothstep(1.47, 1.53, p.y);
  vec3 e = FL_C + q / l * FL_R;
  p = mix(p, e, k);
  vec3 en = normalize((e - FL_C) / (FL_R * FL_R));
  nrm = normalize(mix(nrm, en, k)); nf = normalize(mix(nf, en, k));
}
`;

const VS = `#version 300 es
layout(location = 0) in vec3 aPos0;
layout(location = 1) in vec3 aNor0;
layout(location = 2) in vec2 aUv;
layout(location = 5) in float aSlot;
layout(location = 6) in float aAux;
layout(location = 7) in vec3 aNorF0;
layout(location = 8) in float aAo;     // how shut in the vertex is (figure-occlusion.js): 1 open, 0 shut
#define FLEX_TILT
${SKIN_VS_GLSL}
${SUN_HEAD_GLSL}${SUN_PANE_GLSL}
out vec3 vSun;   // the window the sun comes to it by (gl/room-sun.js sunPane)
uniform mat4 uVP;
uniform vec3 uEye;
out vec3 vPos; out vec3 vNor; out vec3 vNorF; out vec3 vRest; out vec3 vMouthP; out vec2 vUv; out float vAux; out float vAo; flat out float vSlot;
${FACELESS_GLSL}void main() {
  vec3 aPos = aPos0, aNor = aNor0, aNorF = aNorF0;
  faceless(aPos, aNor, aNorF, aSlot);
  // a cut vertex is gathered to the middle of the neck, so a triangle across the cut closes the neck over (a
  // vertex thrown off screen stretched those triangles across the frame)
  vec3 aPosC = headCut(aPos, aSlot) ? vec3(0.0, uNoHead, 0.0) : aPos;
  mat3 hR; vec3 hO;
  handXf(aPosC, aAux, hR, hO);
  vec3 sN = aNor, sNF = aNorF;
  vMouthP = mouthMorph(psdBend(flexPush(capRound(holdPush(hR * aPosC + hO, aPosC, aAux), aPosC, sN, sNF), aPosC, aNor), aPosC), aSlot, aUv);
  sN += gFlexN; sNF += gFlexN;
  vec3 p = polePress(hairSway(drape(skinPos(faceLift(vMouthP, aSlot), aPosC), aPosC, aSlot, aAux), aPosC, aSlot, aAux, aUv));
  vSun = uSunTo.w > 0.5 ? sunPane(p) : vec3(0.0);
  vPos = p; vNor = skinAll(vec4(hR * sN, 0.0)); vNorF = skinAll(vec4(hR * sNF, 0.0)); vRest = aPosC;
  if (gLap > 0.0) { vNor = mix(vNor, vec4(sN, 0.0) * gLapM, gLap); vNorF = mix(vNorF, vec4(sNF, 0.0) * gLapM, gLap); }
  vUv = aUv; vAux = aAux; vAo = aAo; vSlot = aSlot;
  gl_Position = uVP * vec4(p, 1.0);
  // An apron lies on what's under it with a centimetre to spare, and a stride or a chair folds the two differently, so
  // it takes its depth from a point a little nearer the eye: what it covers can't come through it in slivers.
  if (abs(aSlot - ${FIG_SLOT.gear}.0) < 0.5 && int(aAux + 0.5) == ${FIG_PIECE.apron} && dot(uEye, uEye) > 0.0) {
    vec4 q = uVP * vec4(p + normalize(uEye - p) * 0.03, 1.0);
    if (q.w > 0.0) gl_Position.z = q.z / q.w * gl_Position.w;
  }
}`;

const FS = `#version 300 es
precision highp float;
// which half of this source a program is built as: both 0 here, FIG_HEAD 1 in FS_FACE and FS_FEAT and FIG_BODY 1 in FS_CLOTH and FS_BARE
#define FIG_HEAD 0
#define FIG_BODY 0
// and which of the body's slots a body program draws: the clothes (FS_CLOTH), the bare skin, horn and salvage
// (FS_BARE), both here; FS_FACE and FS_FEAT draw neither
#define FIG_CLOTH 1
#define FIG_BARE 1
// and which of the head's: the face (FS_FACE), or the features round it, the eyes, lids, ears, neck and hair (FS_FEAT)
#define FIG_FACE 1
#define FIG_FEAT 1
// RENDER_TUNE.glNoiseTex (glass-modern.md item 11): 1 reads vn3 from a texture and gives inkL one pixel width worked
// out once in main, for a link about a fifth shorter; FIG_FAST 0 is the old program (FIG_MATH below)
#define FIG_FAST 1
in vec3 vPos; in vec3 vNor; in vec3 vNorF; in vec3 vRest; in vec3 vMouthP; in vec2 vUv; in float vAux; in float vAo; flat in float vSlot;
uniform vec3 uCol[20];
uniform float uSurf[20];
uniform float uFab[20];      // what each slot is made of (figure.js FIG_FABRIC), 0 plain
uniform int uMut;            // what their mutations do to the skin (figure.js MUT_PAINT bits)
uniform vec3 uMutC;          // the one accent colour their changes share
uniform int uTat;            // tattoos (client/shared/morphex-catalog.js tattooCode): three bits a place
uniform vec3 uTatC;          // their one ink
uniform int uTatArt;         // the painted flash (morphex-catalog.js tattooArt): five bits a place, an atlas cell from 1
uniform sampler2D uTatTex;   // the flash atlas (client/shared/tattoo-art.js), alpha the ink
uniform vec3 uTatWork;       // a piece being inked (panels/room-tattoo.js): its art place (-1 none), how far down it the needle is, the fresh skin's redness
uniform sampler2D uAtlas;
// A ballplayer's kit off the ballpark's kit atlas (gl/ballpark-figures.js, diamond/kits.js), 0 everywhere else:
// his jersey's cell, and his side's trousers, socks and sleeves (gl/ballplayer-mesh.js kitCell, KIT_PANTS...)
uniform sampler2D uKit;
uniform sampler2D uLogo;     // and the park's logo atlas, for the club's patch on the left sleeve (uKitPatch its cell, -1 none)
uniform float uKitOn, uKitPatch;
// 0 Deadball's kit, tucked in (kitJerseyV); 1 a sweater's (a kit's 'padded' cut, figure-kits.js): the sweater
// untucked from the collar to its hem, the sleeves to the glove's cuff, the pants from the waist to the knee, socks
uniform float uKitForm;   // uKitOn: 1 his kit off the atlas, 0.3 clean but plain (an umpire, the crew), 0 a street figure
uniform vec4 uKitCell, uKitPants, uKitSock, uKitSleeve;
uniform vec4 uFace;          // layout, makeup, hair style, a seed
uniform sampler2D uPortrait;
uniform float uPortOn;
uniform vec3 uLip;
uniform vec3 uLipstick;
uniform vec3 uIris;
uniform int uCut;            // figure.js FIGURE_CUT_NAMES: 0 coat, 1 jacket, 2 tee
uniform vec3 uShade;         // the painted shadow (gl/house-style.js HOUSE.shade)
uniform vec4 uKeyP;          // this person's key light, a point in their frame, w 1 (gl/room-figlight.js keyLight); w 0: the room's first lamp
uniform vec3 uLine;          // the paint's ink (HOUSE.ink)
uniform vec4 uCutY;          // the cut's hem and cuff heights, whether there are knee pads, whether gloves
uniform vec3 uGlove;         // the gloves' colour
uniform vec4 uNip;           // the nipple's place on the bust, [x out from the middle, y] in rest metres (figure.js bustApex), then the nipple's and the areola's size scales (MORPHEX's mature sliders, 1 their own)
uniform float uMature;       // the player has opted into the mature layer (docs/systems-mis.md): the bare chest is drawn whole
uniform vec2 uBare;          // nothing worn on top (x) or on the legs (y): what censor() covers outside the mature layer
uniform vec4 uSlit;          // a skirt's slit up one leg: top height, half-width at the hem, centre x, and 1 on (flags.figure.slit)
uniform vec4 uNeck;          // a low-cut top's neckline: depth, half-width, 0 a V or 1 a scoop, and the bust (0 to 1) for its cleavage (figure.js FIGURE_CUTS neckline)
uniform vec4 uCutF;          // the cut's front (0 none, 1 buttons, 2 zip, 3 pocket, 4 vest, 5 tunic), rib, quilt, vent
uniform float uMantleHem;    // a mantle's hem, or 0
uniform float uTrack;
uniform vec4 uWild;          // Wildblood: dressed so, which face marks, a thornhide right arm, a seed
uniform vec3 uMark;          // their marks' pigment
uniform vec3 uWrap;          // their wraps' linen
// MIRROR CHROME (a record's 'chrome', docs/proposals/the-inbetween.md): the body reflects the world round it, worked
// out in the shader, not from a probe. The world is a void's (its field's whites and its floor where something
// stands), with what stands in it as upright capsules: uChromeYou (base xyz, radius; height in uChromeH.x) is the
// viewer as they stood a moment ago, so the light on it moves late, and uChromeObj (height uChromeH.y) the piece
// beside it. uChromeDark takes the light out for a black void.
uniform float uChrome, uChromeDark, uChromeT;
// AN OUTLINE OF LIGHT (a record's 'outline', client/shared/self-look.js): you in the In Between before MORPHEX makes you
// flesh. Pale blue, bright at the rim, scan lines drifting up through it and a glitter of points; no ink line.
uniform float uOutline, uOutlineT;
// how far the outline has formed (a record's 'outlineForm', the In Between's print, cine-cam.js): 0 none of it, 1 all.
// It comes in point by point from the fingertips back, each grain flaring white as it lands.
uniform float uOutlineForm;
// where a laser printing it has reached, metres up its rest frame (a record's 'printAt', room-podium.js): solid above it,
// the wireframe below; far above it (99) is wireframe all over
uniform float uLaserY;
// the podium's print from the feet up (uPrintUp 1: solid BELOW the line), and how far each arm has been made (uArmK x the
// left, y the right, 0 to 1, from the shoulder down to the fingertips). Below 1 an arm is wireframe whatever the line says: the arms hang straight
// in the rest frame, so an arm is what's out past the hips' width between hand and shoulder.
uniform float uPrintUp;
uniform vec2 uArmK;
uniform vec4 uChromeYou, uChromeObj;
uniform vec2 uChromeH;
uniform vec3 uChromeYouC;
// the room it stands in, as a wire box (a void room's own lines, gl/room-void.js wireLines): uChromeBox0 its corner at
// u = 0, v = 0 (x, z), its floor and its height; uChromeBoxA its u and v directions (x, z each); uChromeBoxS its width
// and depth, and 1 when there's a box. With one, the mirror shows the room's floor, walls and ceiling with their lines.
uniform vec4 uChromeBox0, uChromeBoxA;
uniform vec3 uChromeBoxS;
// the viewer's body in the mirror (freelook-view.js owChromeBody): up to eight capsules, each from uChromeSegA.xyz to
// uChromeSegB.xyz with radius uChromeSegA.w, coloured uChromeSegC (linear), uChromeSegN of them in use
uniform vec4 uChromeSegA[8], uChromeSegB[8];
uniform vec3 uChromeSegC[8];
uniform float uChromeSegN;
// the viewer's real figure in the mirror (gl/interiors.js chromePass): a cube drawn from uChromeCubeP.xyz each frame
// with only the room's people in it, alpha where somebody is; uChromeCubeP.w 1 while there is one (the capsules are off then)
uniform samplerCube uChromeCube;
uniform vec4 uChromeCubeP;
// where a ray first meets a capsule from pa to pb of radius r, or -1 (Inigo Quilez's capsule intersection)
float chromeCap(vec3 ro, vec3 rd, vec3 pa, vec3 pb, float r) {
  vec3 ba = pb - pa, oa = ro - pa;
  float baba = dot(ba, ba), bard = dot(ba, rd), baoa = dot(ba, oa), rdoa = dot(rd, oa), oaoa = dot(oa, oa);
  float a = baba - bard * bard, b = baba * rdoa - baoa * bard, c = baba * oaoa - baoa * baoa - r * r * baba, h = b * b - a * c;
  if (a > 1e-7 && h >= 0.0) {
    float t = (-b - sqrt(h)) / a, y = baoa + t * bard;
    if (y > 0.0 && y < baba) return t;
  }
  float y0 = baoa + ((-b - sqrt(max(h, 0.0))) / max(a, 1e-7)) * bard;
  vec3 oc = (a <= 1e-7 || y0 <= 0.0) ? oa : ro - pb;
  float b2 = dot(rd, oc), c2 = dot(oc, oc) - r * r, h2 = b2 * b2 - c2;
  return h2 > 0.0 ? -b2 - sqrt(h2) : -1.0;
}
// EYE STALKS' LENSES (figure.js stalkMesh; gl/room-people.js stalkBones): each of the six eyes' light (uLensG) and how
// open its iris is (uLensP), both 0 to 1, and uWake how far the figure has come to life (1 awake; the arrival's)
uniform float uLensG[12], uLensP[12], uWake;
// A camera eye's glass, from the front: the domed glass over seven iris blades, the opening a heptagon that turns a
// little as it closes, a warm amber light deep in the opening (its warmth is the attendant's, in a cold white room),
// rings where the lens's elements sit behind each other, the coating's violet and green at a grazing angle, one hard
// catchlight up and to the left, and a dark rim where the glass meets the bezel.
vec3 lensGlass(vec2 uv, int eye, vec3 n, vec3 v, vec3 env, out vec3 glowOut) {
  float g = uLensG[eye], ap = uLensP[eye];
  float r = length(uv), th = atan(uv.y, uv.x);
  const float SEG = 6.2831853 / 7.0;
  float rot = (1.0 - ap) * 0.7 + float(eye) * 0.45;
  float a = mod(th + rot, SEG) - SEG * 0.5;
  float poly = r * cos(a) / cos(SEG * 0.5), open = mix(0.06, 0.8, ap), aw = max(fwidth(poly), 0.004);
  float inside = 1.0 - smoothstep(open - aw, open + aw, poly);
  // the blades: dark steel, each blade's edge a faint line curving in toward the middle, lit a little by the core
  float bl = fract((th + rot) / SEG + r * 0.55), edge = 1.0 - smoothstep(0.0, 0.05, min(bl, 1.0 - bl));
  vec3 warm = vec3(1.0, 0.52, 0.16);
  vec3 blades = vec3(0.022, 0.023, 0.028) + vec3(0.07, 0.072, 0.085) * edge * (0.4 + 0.6 * r) + warm * g * 0.07 * (1.0 - r);
  // the opening: deep glass, and the light at the bottom of it: amber, a small hot point at the middle, and a thin
  // ring of light where it leaks round the blades' edge
  float q = r / max(open, 0.05);
  vec3 core = vec3(0.012, 0.014, 0.024) + warm * g * (1.25 - 0.95 * q) * (0.85 + 0.15 * sin(q * 18.0)) + vec3(1.0, 0.86, 0.6) * g * (1.0 - smoothstep(0.0, 0.16, q)) * 0.9;
  // each blade's face: a fine machined grain across it, a pivot rivet near its outer end, and the overlap's shadow
  float bf = fract((th + rot) / SEG + r * 0.55);
  blades *= 0.85 + 0.15 * sin(r * 140.0 + bf * 9.0);
  blades *= 1.0 - 0.45 * smoothstep(0.75, 1.0, bf);
  vec2 rv = vec2(cos((floor((th + rot) / SEG) + 0.5) * SEG - rot), sin((floor((th + rot) / SEG) + 0.5) * SEG - rot)) * 0.78;
  blades += vec3(0.12, 0.12, 0.14) * (1.0 - smoothstep(0.018, 0.03, length(uv - rv)));
  vec3 c = mix(blades, core, inside);
  // in the opening, the sensor's grid faintly behind the light
  vec2 px = abs(fract(uv * 38.0) - 0.5);
  c += vec3(0.05, 0.03, 0.07) * inside * (1.0 - smoothstep(0.0, 0.08, min(px.x, px.y))) * (0.3 + g);
  c += warm * g * 0.8 * exp(-pow((poly - open) / max(0.012, aw * 1.5), 2.0));
  // the elements behind the glass, as faint rings, each with its own small reflection, and the dark rim
  float rr = abs(fract(r * 3.2 + 0.2) - 0.5), ring = (1.0 - smoothstep(0.0, 0.04, rr)) * 0.06;
  c += vec3(0.7, 0.75, 0.9) * ring * (1.0 - inside * 0.7) * (0.6 + 0.8 * pow(max(0.0, cos(th - 2.3)), 6.0));
  // the bezel: knurled ticks round the rim and a thin bright chamfer inside it
  float tick = step(0.5, fract(th * 60.0 / 6.2831853)) * smoothstep(0.86, 0.88, r) * (1.0 - smoothstep(0.94, 0.96, r));
  c += vec3(0.09) * tick + vec3(0.35, 0.37, 0.42) * exp(-pow((r - 0.855) / 0.006, 2.0)) * 0.5;
  c *= 1.0 - 0.85 * smoothstep(0.9, 0.99, r);
  // ghosts: the light bounced between the elements, small coloured discs along a line through the middle
  for (int k = 1; k <= 3; k++) {
    vec2 gp = vec2(-0.34, 0.38) * (-0.35 * float(k));
    c += mix(vec3(0.3, 0.9, 0.5), vec3(0.7, 0.3, 1.0), float(k) / 3.0) * 0.05 * (1.0 - smoothstep(0.03, 0.06 + 0.02 * float(k), length(uv - gp)));
  }
  // dust on the glass: a few soft specks, fixed to the eye
  vec2 dc = floor(uv * 22.0); float dh = fract(sin(dot(dc + float(eye) * 7.1, vec2(12.9898, 78.233))) * 43758.5453);
  c += vec3(0.06) * step(0.96, dh) * (1.0 - smoothstep(0.05, 0.25, length(fract(uv * 22.0) - 0.5)));
  // what the glass reflects: the room faintly, and at a grazing angle the coating's colours
  float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  vec3 coat = mix(vec3(0.55, 0.25, 0.95), vec3(0.25, 0.9, 0.55), 0.5 + 0.5 * sin(r * 7.0 + th * 2.0));
  c += env * (0.025 + 0.28 * fres) + coat * fres * 0.3;
  // the catchlight: a hard soft-edged spot, the thing that makes a lens look back at you
  vec2 cl = uv - vec2(-0.34, 0.38);
  c += vec3(1.0) * (1.0 - smoothstep(0.08, 0.14, length(cl * vec2(1.0, 1.4)))) * 0.95;
  c += vec3(1.0) * (1.0 - smoothstep(0.02, 0.05, length(uv - vec2(0.3, -0.28)))) * 0.4;
  glowOut = warm * g * inside * 0.6;
  return c;
}
uniform float uSculpt;       // the sculpted figure (docs/proposals/sculpted-figure.md): its paint, three tones and warm skin
uniform vec4 uFaceV;         // its face: brow weight, mouth width, beard, soft
uniform float uAge;          // how far its face has aged: 0 none, 1 old
uniform float uSlack;        // slack skin down the throat, 0 to 1 (client/shared/frame.js framedPose)
uniform float uBadge;        // what a cap carries on its crown's front (room-people.js HAT_BADGES): 0 nothing, 1 a bird
uniform sampler2D uBadgeTex; // a club's crest for a cap (uBadge 9), painted from the league's drawing
uniform vec3 uScarf;         // a scarf's own colour (flags.figure.scarf_col), x below 0 for the shirt slot's
uniform vec3 uHatF;          // a cap's front panels (flags.figure.hat_front), x below 0 for the hat's own colour
uniform vec3 uHatU;          // the underside of its brim (hat_under), x below 0 for the hat's own colour
uniform vec4 uWound[4]; uniform float uWounds;   // blood through the clothes: where in the rest pose, and how far it's spread (0 of them is none)
uniform float uGrit;         // how hard a life shows: 0 clean, 0.5 worn, 1 hardened (scars, grime and stubble on the face; grime, scuffs and chips on the clothes)
uniform float uSmile;        // a settled grin, painted over the mouth: 0 none, 1 all of it
uniform vec4 uExpr;          // their mood (client/shared/expressions.js): inner brows knit, inner brows lifted, lid (-1 narrow, +1 wide), mouth's corners down
uniform float uSneer;        // and the upper lip lifted, the nose wrinkled
uniform vec4 uExpr2;         // and their left brow raised, their right, the cheeks raised under the eyes, one corner of the mouth up (+ their left)
uniform vec2 uWink;          // one eye shut on its own: their left, their right
uniform vec3 uTrim;          // the piping on a suit's lapels; a sport coat's sweater
uniform float uShoe;         // 2 a dress shoe, 3 a trainer (figure.js boots), else 0
uniform vec3 uTie;           // a suit's or a sport coat's tie (x < 0: the shirt's colour, darker)
uniform vec3 uMouthA;        // the mouth: open, wide, round
uniform vec3 uMouthB;        // and pressed, teeth, tongue
uniform float uBlink;        // the eyes: 0 open, 1 shut
uniform float uBlink2;       // a second head's eyes, on their own clock
uniform float uRealEye;      // an eyeball behind the skin: the close-up level
uniform vec4 uEyeA;          // the eye's outline as a player set it (actor-head.js eyeAdjust): spacing added, width, opening, tilt added
uniform vec2 uGaze;          // where it's looking, in its own radii
uniform vec4 uBeardA;        // solid facial hair (figure.js FIGURE_FACIAL): cheeks, chin, moustache, sideburns
uniform vec3 uBeardB;        // and soul patch, jaw strap, the bars joining moustache to chin
uniform float uDef;          // muscle definition, 0 to 1: the torso's and arms' lines (figure.js partsFor 'def')
uniform float uAnat;         // 1 on the fitted body (figure.js fittedBody): its pectoral's fold is 2 cm lower
uniform vec3 uSoma;          // what a body's weight shows on bare skin: muscle, ribs, fat (figure.js somaOf)
out vec4 outColor;
${ROOM_LIGHT_GLSL}
${SUN_HEAD_GLSL}${SUN_MAPS_GLSL}${FIG_SUN_GLSL}
in vec3 vSun;
${FACE_GLSL}
${HAIRLINE_GLSL}
float hh(float x) { return fract(sin(x * 127.1 + 311.7) * 43758.5453); }
float h3(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
#if FIG_FAST
// one trilinear fetch of the noise cube (gl/core/valuenoise.js), the smoothstep folded into the coordinate: the
// eight hashes below, inlined at 59 calls, were a fifth of this shader's link
uniform highp sampler3D uVN3;
float vn3(vec3 p) {
  vec3 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return texture(uVN3, (i + f + 0.5) * (1.0 / ${VNOISE3_N}.0)).r;
}
#else
float vn3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
#endif
// THE CLIPPERED LAYER under a cut. Round the back and behind the ears hair doesn't stop at a line with bare skin
// under it: below the cut's edge it's clippered short and fades out down the neck, a fleck at a time, and its lower
// edge wanders. napeShort is the same graduation above the line, on the hair itself: the bottom two centimetres of a
// cut are its short layer, the scalp showing through. Painted on the head's skin and the hair's shell, and not on
// the neck: the head stands lower on the neck than its rest coordinates say, so there it drew a second band.
// (round the sides too, from the sideburn back: a sideburn ends clippered, not in a cut edge)
float napeBack(vec3 r) { return max(smoothstep(-0.018, -0.042, r.z), smoothstep(0.045, 0.026, r.z) * smoothstep(0.04, 0.058, abs(r.x))); }
void napeFade(vec3 r, vec3 skin, vec3 hair, float seed, inout vec3 base) {
  float d = hairlineSculpt(r) - r.y, len = 0.026 * (0.7 + 0.6 * vn3(vec3(atan(r.x, r.z) * 5.0, seed, 1.0)));
  float k = napeBack(r) * step(-0.002, d) * (1.0 - smoothstep(0.3 * len, len, d));
  float dots = smoothstep(0.3, 0.7, vn3(vec3(r.x * 1700.0, r.y * 900.0, r.z * 1700.0)) + 0.55 * (1.0 - d / len) - 0.3);
  base = mix(base, mix(skin * 0.74, hair * 0.75, 0.5), k * (0.3 + 0.55 * dots));
}
vec3 napeShort(vec3 r, vec3 skin, vec3 hair, vec3 base) {
  float u = r.y - hairlineSculpt(r), k = napeBack(r) * (1.0 - smoothstep(0.0, 0.02, u));
  return mix(base, mix(skin * 0.74, hair * 0.75, 0.62 + 0.3 * vn3(vec3(r.x * 1700.0, r.y * 900.0, r.z * 1700.0))), 0.75 * k);
}
// THE PAINT: line work drawn on the cloth in bind space, as a comic's inker draws seams, pockets and
// creases (docs/proposals/hd-figure.md, "The Borderlands pass"). A line is 'd' near 0, 'w' metres
// half-wide, antialiased to a pixel.
#if FIG_FAST
// ⚠ NO DERIVATIVE IN HERE. Its fwidth, inlined at 215 calls, was a quarter of the link (and the faint lines' note
// below says what fifty of them once did to D3D). Every d is metres in bind space, so the pixel's width in bind
// space, worked out once at the top of main (gInkPx), stands in for it, as gPx does for the faint lines.
float gInkPx = 0.0005;
float inkL(float d, float w) { return 1.0 - smoothstep(w, w + gInkPx * 1.3, abs(d)); }
#else
float inkL(float d, float w) { float aa = max(fwidth(d), 1e-5); return 1.0 - smoothstep(w, w + aa * 1.3, abs(d)); }
#endif
// A point on a hand as the height it would have on the hand the paint below was drawn on: scale 1, the palm before it
// was lengthened (figure.js HAND_PALM, handDown), so a glove's cuff, a tattoo's band and the warm knuckles stay
// where they were drawn on the hand whatever its size.
uniform vec4 uHandK;
float handY(vec3 r) {
  float k = r.x > 0.0 ? uHandK.x : uHandK.y, d = (0.868 - r.y) / max(k, 0.3);
  d = d <= ${HAND_PALM.toFixed(4)} ? d * ${(HAND_PALM_WAS / HAND_PALM).toFixed(5)} : d - ${(HAND_PALM - HAND_PALM_WAS).toFixed(4)};
  return 0.868 - d;
}
// how far along finger fi (4 the thumb) its two finger joints fall, as handSculpt tags it (figure.js fingerJointsOf),
// picked by selects (gl/figure-hands.js FINGER_GLSL says why)
vec2 handJT(int fi) {
  return ${[...fingerJointsOf(1).map((j) => j.t), thumbJointsOf(1).t].map((t, i, a) => (i < a.length - 1 ? `fi == ${i} ? vec2(${t[0].toFixed(4)}, ${t[1].toFixed(4)}) : ` : `vec2(${t[0].toFixed(4)}, ${t[1].toFixed(4)})`)).join('')};
}
float inkBox(vec2 p, vec2 c, vec2 h, float w) { vec2 q = abs(p - c) - h; return inkL(max(q.x, q.y), w); }
float within(float v, float a, float b) { return step(a, v) * step(v, b); }
// the top of a boot's shaft (figure.js BOOT): the sculpted man's above the ankle, everybody else's to mid calf
float bootTop() { return uSculpt > 0.5 && uFaceV.w < 0.5 ? 0.235 : 0.3; }
// The map from world directions into the body's own space (vRest's), off the screen derivatives: over a pixel the
// head is rigid, so it's the one between the two positions' slopes. The eye and its lids need it, for where the line
// of sight goes through the opening and which way a lid faces. Called before any branch, where the derivatives are
// defined; where the surface is edge on to the screen it can't be read, and the world's own axes stand in.
mat3 bindMat() {
  vec3 rx = dFdx(vRest), ry = dFdy(vRest), px = dFdx(vPos), py = dFdy(vPos);
  float a = 1.0 / max(length(px), 1e-9), b = 1.0 / max(length(py), 1e-9);
  mat3 W = mat3(px * a, py * b, cross(px, py) * a * b), B = mat3(rx * a, ry * b, cross(rx, ry) * a * b);
  return abs(determinant(W)) < 1e-3 ? mat3(1.0) : B * inverse(W);
}
// an overshirt worn open (front 'open'): how far each front edge stands off the middle. It opens at the
// collar and gapes again over the belly, where it can't close.
uniform float uOpenW;        // how wide an open front stands apart (FIGURE_CUTS openW)
uniform float uPrint;        // the tee's print: 0 the three wolves, 1 none, 2 a red star, 3 the grim reaper (a plain tee's back)
float openHalf(float y) { return (0.034 + 0.05 * smoothstep(1.3, 1.02, y)) * uOpenW + 0.5 * max(0.0, y - 1.37); }
bool openBand(vec3 r) { return int(uCutF.x + 0.5) == 7 && r.z > 0.0 && r.y > uCutY.x && abs(r.x) < openHalf(r.y); }
// the tee's print under it, half hidden by the overshirt: three wolves howling at a moon, the print cracked
// by years in the wash. Built of flat triangles, as a screen print is, so its edges stay crisp.
float triP(vec2 p, vec2 a, vec2 b, vec2 c) {
  vec2 e0 = b - a, e1 = c - b, e2 = a - c, v0 = p - a, v1 = p - b, v2 = p - c;
  vec2 q0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0), q1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0), q2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float sg = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(q0, q0), sg * (v0.x * e0.y - v0.y * e0.x)), vec2(dot(q1, q1), sg * (v1.x * e1.y - v1.y * e1.x))), vec2(dot(q2, q2), sg * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
// one wolf, its head thrown back and howling, facing +x, in its own units (about 0.1 tall)
float wolfD(vec2 q, out float eye) {
  float d = triP(q, vec2(-0.03, -0.07), vec2(0.03, -0.07), vec2(0.018, 0.012));           // the chest and neck
  d = min(d, triP(q, vec2(-0.03, -0.07), vec2(0.018, 0.012), vec2(-0.012, 0.02)));
  d = min(d, triP(q, vec2(-0.012, 0.02), vec2(0.02, 0.008), vec2(0.004, 0.044)));          // the skull
  d = min(d, triP(q, vec2(0.0, 0.03), vec2(0.02, 0.01), vec2(0.04, 0.07)));                // the snout, up at the moon
  d = min(d, max(triP(q, vec2(0.018, 0.006), vec2(0.03, 0.006), vec2(0.048, 0.05)), -triP(q, vec2(0.02, 0.016), vec2(0.03, 0.012), vec2(0.044, 0.05)))); // the jaw, open
  d = min(d, triP(q, vec2(-0.012, 0.024), vec2(0.002, 0.04), vec2(-0.022, 0.056)));        // the ear, laid back
  eye = length((q - vec2(0.008, 0.032)) / vec2(1.0, 0.6)) - 0.0028;
  return d;
}
// a five-pointed star's distance, radius r, one point up
float starD(vec2 p, float r) {
  const float an = 0.6283185, en = 1.2566371;
  vec2 acs = vec2(cos(an), sin(an)), ecs = vec2(cos(en), sin(en));
  float bn = mod(atan(p.x, p.y), 2.0 * an) - an;
  p = length(p) * vec2(cos(bn), abs(sin(bn)));
  p -= r * acs;
  p += ecs * clamp(-dot(p, ecs), 0.0, r * acs.y / ecs.y);
  return length(p) * sign(p.x);
}
void teePrint(vec3 r, inout vec3 base, inout float ink, float W) {
  if (uPrint > 1.5) {
    // a big red star across the chest, the print cracked by the wash
    float d = starD(vec2(r.x, r.y - 1.235), 0.075), wear = 0.8 + 0.2 * step(0.3, vn3(r * 460.0));
    base = mix(base, vec3(0.78, 0.08, 0.06) * wear, 1.0 - smoothstep(0.0, 0.0012, d));
    ink = max(ink, inkL(d, W * 0.8));
    return;
  }
  if (uPrint > 0.5) return;
  vec2 p = vec2(r.x, r.y - 1.18);
  float wear = 0.74 + 0.26 * step(0.32, vn3(r * 460.0));
  vec3 cream = vec3(0.93, 0.88, 0.66), navy = vec3(0.1, 0.11, 0.17), fur = vec3(0.5, 0.52, 0.58);
  // the moon, with its seas
  float moon = length(p - vec2(0.0, 0.085)) - 0.056;
  vec3 mc = cream;
  mc = mix(mc, cream * 0.8, 1.0 - smoothstep(0.0, 0.001, length(p - vec2(-0.018, 0.1)) - 0.014));
  mc = mix(mc, cream * 0.8, 1.0 - smoothstep(0.0, 0.001, length(p - vec2(0.02, 0.07)) - 0.009));
  base = mix(base, mc * wear, 1.0 - smoothstep(0.0, 0.0012, moon));
  // the wolves: the middle one biggest, the outer two facing away from it
  float d = 1e3, eye = 1e3;
  for (int i = -1; i <= 1; i++) {
    float fi = float(i), k = i == 0 ? 1.15 : 0.95, e;
    vec2 q = (p - vec2(fi * 0.05, i == 0 ? 0.0 : -0.018)) / k;
    q.x *= i < 0 ? -1.0 : 1.0;
    float wd = wolfD(q, e) * k;
    d = min(d, wd); eye = min(eye, e * k);
  }
  float aa = 0.0012;
  base = mix(base, navy * wear, 1.0 - smoothstep(0.0, aa, d));
  // their fur: a pale edge round each against the black of the shirt, and a few strokes inside
  base = mix(base, fur * wear, step(0.0, moon) * (1.0 - smoothstep(0.0012, 0.0024, abs(d - 0.0008))));
  base = mix(base, fur * 0.7 * wear, step(d, 0.0) * 0.6 * step(0.86, fract((p.x * 0.6 + p.y) / 0.008)) * step(-0.012, d));
  base = mix(base, vec3(0.98, 0.82, 0.2), 1.0 - smoothstep(0.0, 0.0008, eye));
  ink = max(ink, inkL(moon, W * 0.8) * step(0.0, d));
}
// the grim reaper across the front of a plain tee (uPrint 3): hooded, skull in the hood, his scythe up beside
// him, printed in faded greys the wash has cracked. The back is left plain.
void reaperPrint(vec3 r, inout vec3 base, inout float ink, float W) {
  if (r.z < 0.0) return;
  // seen from the front, so his left is the wearer's right
  vec2 p = vec2(r.x, r.y - 1.19);
  float wear = 0.72 + 0.28 * step(0.3, vn3(r * 460.0)), aa = 0.0012;
  vec3 robe = vec3(0.34, 0.34, 0.37), bone = vec3(0.86, 0.84, 0.78), edge = vec3(0.62, 0.62, 0.66);
  // the robe: the hood's dome over a gown widening to the hem
  vec2 hq = (p - vec2(0.0, 0.1)) / vec2(0.068, 0.082);
  float hood = (length(hq) - 1.0) * 0.07;
  float t = clamp((0.06 - p.y) / 0.24, 0.0, 1.0);
  float gown = max(abs(p.x) - mix(0.052, 0.115, t), max(p.y - 0.07, -0.18 - p.y));
  float body = min(hood, gown);
  // the scythe: the snath up his left (our right), the blade curling back over his head
  vec2 sa = vec2(0.105, -0.2), sb = vec2(-0.023, 0.41), sp = p - sa;
  float snath = length(sp - sb * clamp(dot(sp, sb) / dot(sb, sb), 0.0, 1.0)) - 0.0042;
  vec2 bq = p - vec2(0.0, 0.16);
  float blade = max(max(length(bq) - 0.105, -(length(bq - vec2(0.012, -0.022)) - 0.098)), max(-bq.y + 0.035, bq.x - 0.085));
  float scythe = min(snath, blade);
  base = mix(base, robe * wear, 1.0 - smoothstep(0.0, aa, body));
  // folds down the gown, pale strokes
  base = mix(base, edge * wear, step(body, 0.0) * step(p.y, 0.05) * 0.5 * (1.0 - smoothstep(0.0, 0.0016, abs(fract((p.x + 0.12) / 0.032 + p.y * 0.4) - 0.5) * 0.032 - 0.0012)));
  // the hood's mouth, black, and the skull in it
  float mouth = (length((p - vec2(0.0, 0.088)) / vec2(0.044, 0.056)) - 1.0) * 0.045;
  base = mix(base, vec3(0.02), 1.0 - smoothstep(0.0, aa, mouth));
  float skull = min((length((p - vec2(0.0, 0.098)) / vec2(0.032, 0.034)) - 1.0) * 0.032, max(abs(p.x) - 0.019, abs(p.y - 0.064) - 0.014));
  base = mix(base, bone * wear, 1.0 - smoothstep(0.0, aa, skull));
  float holes = min(min(length(p - vec2(-0.013, 0.096)) - 0.0095, length(p - vec2(0.013, 0.096)) - 0.0095), max(abs(p.x) - 0.004, abs(p.y - 0.078) - 0.006));
  base = mix(base, vec3(0.03), 1.0 - smoothstep(0.0, aa, holes));
  // his teeth: dark lines across the jaw
  base = mix(base, vec3(0.05), step(skull, 0.0) * step(p.y, 0.07) * (1.0 - smoothstep(0.0, 0.0012, abs(fract(p.x / 0.0075) - 0.5) * 0.0075 - 0.0006)));
  base = mix(base, edge * 1.1 * wear, 1.0 - smoothstep(0.0, aa, scythe));
  ink = max(ink, max(inkL(body, W * 0.8), inkL(scythe, W * 0.7)));
  ink = max(ink, inkL(skull, W * 0.6));
}
// THE VAT SUIT'S PATCHWORK (front 'patch'): the suit is run up out of the same white scraps the dressing gantry carries
// (room-vatcycle.js CLOTH), so it's panels of three whites in staggered rows, each a flat tone of its own, every seam
// inked with a running stitch beside it. Flat tones and a line, never a gradient: the comic manner (gl/house-style.js).
void vatPatchwork(vec3 r, inout vec3 base, inout float ink, float W) {
  // rows of uneven height whose seams wander a little, each cut into panels of its own width, staggered
  float around = atan(r.x, r.z) * 0.062 + r.x * 0.3;
  float yw = r.y + 0.018 * sin(around * 47.0) + 0.01 * sin(around * 113.0 + 1.7);
  float row = floor(yw / 0.16), fy = fract(yw / 0.16);
  float wid = 0.07 + 0.06 * hh(row * 3.7), sh = hh(row) * 0.9;
  float col = floor(around / wid + sh), id = hh(row * 7.13 + col * 1.91);
  base *= id < 0.3 ? vec3(1.0) : id < 0.55 ? vec3(0.88, 0.87, 0.83) : id < 0.8 ? vec3(0.96, 0.93, 0.85) : vec3(0.92, 0.93, 0.92);
  float dy = (fy - 0.5) * 0.16, dx = (fract(around / wid + sh) - 0.5) * wid;
  float seam = max(inkL(abs(dy) - 0.08, W * 0.75), inkL(abs(dx) - wid * 0.5, W * 0.75));
  float stitch = step(0.5, fract((r.x + r.z) * 150.0)) * inkL(abs(dy) - 0.074, W * 0.4) + step(0.5, fract(r.y * 150.0)) * inkL(abs(dx) - (wid * 0.5 - 0.006), W * 0.4);
  ink = max(ink, max(seam, 0.5 * stitch));
}
float paintCloth(int s, int piece, vec3 r, inout vec3 base, inout float mat) {
  // the line's half-width: heavy enough to hold as a figure gets smaller, as a comic's inking does
  float ink = 0.0, W = 0.0019, hem = uCutY.x, cuff = uCutY.y;
  float front = step(0.0, r.z);
  int fk = int(uCutF.x + 0.5);
  float ang = atan(r.x, r.z);
  if (fk == 17 && (s == ${FIG_SLOT.top} || s == ${FIG_SLOT.legs}) && piece != ${FIG_PIECE.pocket}) vatPatchwork(r, base, ink, W);
  if ((s == ${FIG_SLOT.top} || s == ${FIG_SLOT.cloak}) && piece == ${FIG_PIECE.torso}) {
    if (fk == 1) {
      ink = max(ink, inkL(r.y - mix(1.36, 1.335, front), W) * (1.0 - smoothstep(0.12, 0.15, abs(r.x))));
      for (int k = 0; k < 2; k++) {
        float cx = k == 0 ? 0.075 : -0.075;
        ink = max(ink, front * inkBox(r.xy, vec2(cx, 1.248), vec2(0.035, 0.03), W));
        ink = max(ink, front * inkL(r.y - 1.266, W) * within(abs(r.x - cx), 0.0, 0.035));
      }
      ink = max(ink, inkL(r.y - (hem + 0.035), W));
      if (uCut == 0 || uCut == 5) ink = max(ink, front * inkL(r.y - 0.905, W) * within(abs(r.x), 0.06, 0.14));
    } else if (fk == 2 || fk == 17) {
      // a bomber's zip (and the vat suit's, down its patchwork) down the front, and its quilting in diamonds
      ink = max(ink, front * max(inkL(r.x, W * 1.2), 0.5 * inkL(r.x, 0.003) * step(0.5, fract(r.y * 220.0))));
      if (uCutF.z > 0.5 && uSculpt < 0.5 && r.y > hem + uCutF.y) {
        float qa = (fract((r.y + r.x * 0.9) / 0.055) - 0.5) * 0.055, qb = (fract((r.y - r.x * 0.9) / 0.055) - 0.5) * 0.055;
        ink = max(ink, 0.42 * max(inkL(qa, W * 0.7), inkL(qb, W * 0.7)));
      }
    } else if (fk == 3) {
      // a hoodie's pocket across the belly, open at its slanted ends, and its seam down the middle
      vec2 q = vec2(abs(r.x), r.y - 1.05);
      ink = max(ink, front * inkL(q.y - 0.055, W) * step(q.x, 0.085 - 0.02));
      ink = max(ink, front * inkL(q.x - 0.085 + 0.4 * (0.055 - q.y), W) * within(q.y, -0.055, 0.055));
      ink = max(ink, front * inkL(r.x, W * 0.8) * within(q.y, -0.055, 0.055) * 0.6);
    } else if (fk == 4) {
      // a vest: the shirt in its V, a welt pocket each side, buttons below the V
      // sculpted, the V opens at the neck, as a vest's does
      float vx = uSculpt > 0.5 ? max(0.0, (r.y - 1.22) * 0.3) : max(0.0, (1.455 - r.y) * 0.3);
      if (front > 0.5 && r.y > 1.2 && abs(r.x) < vx) base = uCol[${FIG_SLOT.shirt}];
      ink = max(ink, front * inkL(abs(r.x) - vx, W) * step(1.2, r.y));
      ink = max(ink, front * inkL(r.y - 1.03, W) * within(abs(r.x), 0.04, 0.11));
      for (int i = 0; i < 3; i++) { float d = length(vec2(r.x, r.y - (1.17 - float(i) * 0.065))), ab = max(fwidth(d), 1e-4); base = mix(base, base * 0.3, front * (1.0 - smoothstep(0.005, 0.005 + ab, d))); }
    } else if (fk == 5) {
      // a tunic: the woven band over its ragged hem, and an ash handprint over the heart
      float band = within(r.y, hem + 0.035, hem + 0.075);
      float chev = step(0.5, fract(ang * 5.0 + abs(fract(r.y * 45.0) - 0.5) * 2.0));
      base = mix(base, uMark * 0.9, band * chev * 0.85);
      ink = max(ink, max(inkL(r.y - (hem + 0.035), W), inkL(r.y - (hem + 0.075), W)));
      vec2 h = vec2(r.x - 0.07, r.y - 1.255);
      float palm = length(max(abs(h) - vec2(0.024, 0.026), 0.0)) - 0.006, hand = palm;
      for (int i = 0; i < 4; i++) { vec2 fp = h - vec2(-0.021 + float(i) * 0.014, 0.034); float lf = 0.026 - abs(float(i) - 1.5) * 0.004; hand = min(hand, length(vec2(fp.x, max(0.0, abs(fp.y - lf * 0.5) - lf * 0.5))) - 0.0055); }
      vec2 tp = h - vec2(0.036, 0.0); hand = min(hand, length(vec2(tp.x - tp.y * 0.6, max(0.0, abs(tp.y + 0.004) - 0.012))) - 0.006);
      float ah = max(fwidth(hand), 1e-4);
      base = mix(base, vec3(0.42, 0.41, 0.4) * (0.8 + 0.3 * vn3(r * 300.0)), front * 0.85 * (1.0 - smoothstep(0.0, ah * 1.5, hand)));
    } else if (fk == 18) {  // raglan: the sleeves' colour up to the collar, past a seam to the armpit
      float sd = (abs(r.x) - 0.058) / 0.112 - (1.44 - r.y) / 0.15;
      base = mix(base, uCol[${FIG_SLOT.shirt}], step(0.0, sd));
      ink = max(ink, 0.75 * inkL(sd * 0.1, W * 0.7));
    } else if (fk == 9) {
      // a shirt: the placket down the middle with its small buttons, and one breast pocket on the left
      float ax = abs(r.x - 0.004);
      ink = max(ink, front * 0.8 * max(inkL(r.x - 0.016, W * 0.8), inkL(r.x + 0.008, W * 0.8)) * step(hem, r.y));
      for (int i = 0; i < 7; i++) {
        float by = 1.415 - float(i) * 0.072, d = length(vec2(r.x - 0.004, r.y - by)), ab = max(fwidth(d), 1e-4);
        base = mix(base, base * 0.82 + 0.04, front * step(hem + 0.02, by) * (1.0 - smoothstep(0.0034, 0.0034 + ab, d)));
        ink = max(ink, front * step(hem + 0.02, by) * 0.6 * inkL(d - 0.0034, W * 0.5));
      }
      vec2 pq = vec2(r.x - 0.085, r.y - 1.255);
      float box = max(abs(pq.x) - 0.034, abs(pq.y) - 0.038);
      ink = max(ink, front * inkL(box, W) * step(pq.y, 0.03));
      ink = max(ink, front * 0.8 * inkL(pq.y - 0.03, W * 0.8) * step(abs(pq.x), 0.034));
      ink = max(ink, inkL(r.y - (hem + 0.012), W * 0.8));
    } else if (fk == 7) {
      // open down the front over the tee: the tee is the shirt's colour, with its print and its own
      // hem showing below, and the overshirt's placket edges, buttons and breast pockets
      float hx = openHalf(r.y), ax = abs(r.x);
      // below the shirt's hem a long coat's opening shows the trousers behind it, in the coat's shadow
      if (openBand(r) && hem < 0.81 && r.y < 0.95) base = uCol[${FIG_SLOT.legs}] * (0.55 + 0.1 * vn3(r * 60.0)) * (0.8 + 0.2 * smoothstep(0.3, 0.9, r.y));
      else if (openBand(r)) {
        base = uCol[${FIG_SLOT.shirt}] * (0.9 + 0.1 * vn3(r * 60.0));
        teePrint(r, base, ink, W);
        // the tee's crew neck
        ink = max(ink, inkL(r.y - 1.432 + 1.6 * r.x * r.x, W));
      }
      ink = max(ink, front * inkL(ax - hx, W * 1.3) * step(hem, r.y));
      // the placket a band in from each edge, with the buttons down the right-hand one and their holes down the left
      ink = max(ink, front * 0.6 * inkL(ax - hx - 0.018, W * 0.7) * within(r.y, hem, 1.4));
      for (int i = 0; i < 6; i++) {
        float by = 1.37 - float(i) * 0.085, d = length(vec2(r.x - (hx + 0.009), r.y - by)), ab = max(fwidth(d), 1e-4);
        base = mix(base, vec3(0.78, 0.74, 0.66), front * (1.0 - smoothstep(0.0042, 0.0042 + ab, d)));
        ink = max(ink, front * inkL(d - 0.0042, W * 0.6));
        ink = max(ink, front * inkL(abs(r.y - by) - 0.0006, W * 0.5) * within(-r.x - hx, 0.003, 0.015));
      }
      // a breast pocket each side clear of the placket: a box with a pointed flap over it and a button at
      // the point, a shadow under the flap, a pale topstitch round both
      for (int k = 0; k < 2; k++) {
        float sx = k == 0 ? 1.0 : -1.0;
        vec2 pq = vec2(r.x * sx - 0.106, r.y - 1.262);
        float box = max(abs(pq.x) - 0.03, abs(pq.y + 0.006) - 0.036);
        float flap = max(max(abs(pq.x) - 0.031, pq.y - 0.03), (0.012 - pq.y) - 0.5 * (0.031 - abs(pq.x)));
        float af = max(fwidth(flap), 1e-4), ab = max(fwidth(box), 1e-4);
        base = mix(base, base * 0.86, front * (1.0 - smoothstep(-ab, ab, box)) * smoothstep(-af, af, flap));
        base = mix(base, base * 0.55, front * (1.0 - smoothstep(0.0, 0.004, flap)) * step(0.0, flap) * (1.0 - smoothstep(-ab, ab, box)));
        base = mix(base, base * 1.12, front * (1.0 - smoothstep(-af, af, flap)));
        ink = max(ink, front * max(inkL(box, W) * step(0.0, flap), inkL(flap, W)));
        float stitch = step(0.5, fract((pq.x + pq.y) * 260.0));
        base = mix(base, vec3(0.86, 0.8, 0.7), front * 0.55 * stitch * max(inkL(flap + 0.0035, 0.0004), inkL(box + 0.0035, 0.0004) * step(0.0, flap)));
        float bt = length(pq - vec2(0.0, 0.009)), abt = max(fwidth(bt), 1e-4);
        base = mix(base, vec3(0.8, 0.76, 0.68), front * (1.0 - smoothstep(0.0034, 0.0034 + abt, bt)));
        ink = max(ink, front * inkL(bt - 0.0034, W * 0.6));
      }
      // the collar's points, folded down on the chest either side of the opening, a shadow under each
      for (int k = 0; k < 2; k++) {
        float sx = k == 0 ? 1.0 : -1.0;
        vec2 cq = vec2(r.x * sx, r.y);
        float cp = triP(cq, vec2(openHalf(1.45) - 0.006, 1.455), vec2(0.105, 1.445), vec2(openHalf(1.37) + 0.004, 1.365));
        float ac = max(fwidth(cp), 1e-4);
        base = mix(base, base * 0.5, front * (1.0 - smoothstep(0.0, 0.005, cp)) * step(0.0, cp) * step(cq.y, 1.44));
        base = mix(base, base * 1.14, front * (1.0 - smoothstep(-ac, ac, cp)));
        ink = max(ink, front * inkL(cp, W * 1.1));
        base = mix(base, vec3(0.86, 0.8, 0.7), front * 0.5 * step(0.5, fract((cq.x - cq.y) * 260.0)) * inkL(cp + 0.003, 0.0004));
      }
      ink = max(ink, inkL(r.y - (hem + 0.02), W * 0.8));
    } else {
      ink = max(ink, inkL(r.y - (hem + 0.022), W * 0.8));
      if (fk == 0 && uPrint > 2.5) reaperPrint(r, base, ink, W);
    }
    // a knitted rib at the hem
    if (uCutF.y > 0.0 && r.y < hem + uCutF.y) ink = max(ink, 0.4 * inkL((fract(ang * 9.5) - 0.5) * 0.02, W * 0.6));
    if (uCutF.y > 0.0) ink = max(ink, inkL(r.y - (hem + uCutF.y), W));
    // a duster's vent up the back
    if (uCutF.w > 0.5) ink = max(ink, (1.0 - front) * inkL(r.x, W) * step(r.y, 0.78));
    if (fk != 5) ink = max(ink, inkL(r.z + 0.004, W) * step(0.1, abs(r.x)) * step(r.y, 1.39));
  } else if (piece == ${FIG_PIECE.mantle}) {
    // a mantle's ragged edge darker, and on a Wildblood's the tally over the heart in ash: a stroke is
    // a Gift and a ring a Lesson, the rings bigger
    base *= mix(0.72, 1.0, smoothstep(uMantleHem, uMantleHem + 0.05, r.y));
    if (uWild.x > 0.5 && front > 0.5) {
      float t = 0.0, n1 = 2.0 + floor(hh(uWild.w) * 3.0), n2 = 1.0 + floor(hh(uWild.w + 1.7) * 2.0);
      for (int i = 0; i < 4; i++) if (float(i) < n1) t = max(t, inkL(r.x - (0.05 + float(i) * 0.011), 0.0016) * within(r.y, 1.318, 1.348));
      for (int j = 0; j < 2; j++) if (float(j) < n2) t = max(t, inkL(length(vec2(r.x - (0.058 + float(j) * 0.03), r.y - 1.292)) - 0.011, 0.0018));
      base = mix(base, vec3(0.5, 0.49, 0.47), 0.85 * t);
    }
  } else if (piece == ${FIG_PIECE.hood}) {
    ink = max(ink, inkL(r.z + 0.07, W * 1.3));
  } else if (s == ${FIG_SLOT.top} && piece == ${FIG_PIECE.sleeve}) {
    float lat = abs(r.x) - 0.195;
    if (fk == 1) ink = max(ink, inkL(r.y - (cuff + 0.05), W));
    if (uCutF.y > 0.0 && r.y < cuff + 0.035) ink = max(ink, 0.4 * inkL((fract(atan(r.x - sign(r.x) * 0.195, r.z) * 6.0) - 0.5) * 0.02, W * 0.6));
    if (uCutF.y > 0.0) ink = max(ink, inkL(r.y - (cuff + 0.035), W));
    // a bomber's patch on the left shoulder
    if (uCut == 4 && uSculpt < 0.5 && r.x > 0.0 && lat > 0.02) { float d = length(vec2(r.z + 0.005, r.y - 1.3)); base = mix(base, uCol[${FIG_SLOT.legs}] * 1.2, 1.0 - smoothstep(0.02, 0.021, d)); ink = max(ink, inkL(d - 0.02, W)); }
    ink = max(ink, inkL(r.z + 0.01, W) * step(0.02, lat) * step(r.y, 1.37));
    // the elbow's creases, on the inside of the arm
    float inner = 1.0 - smoothstep(0.0, 0.025, abs(lat + 0.03));
    ink = max(ink, 0.8 * inner * front * (inkL(r.y - 1.112 - 0.004 * r.z / 0.04, W * 0.9) + inkL(r.y - 1.094 + 0.003 * r.z / 0.04, W * 0.8)));
  } else if (s == ${FIG_SLOT.legs} && piece == ${FIG_PIECE.cuff}) {
    // a rolled cuff: its fold, and its inside darker below the fold
    ink = max(ink, inkL(r.y - bootTop() - 0.017, W));
    if (r.y < bootTop() + 0.017) base *= 0.82;
  } else if (s == ${FIG_SLOT.legs}) {
    float lx = abs(r.x) - 0.095;
    ink = max(ink, inkL(r.z - 0.004, W) * step(0.03, lx));
    if (uTrack > 0.5) {  // track pants: piping down the side, a seam over the knee
      base = mix(base, uTrim, step(0.03, lx) * step(0.36, r.y) * (1.0 - smoothstep(0.0018, 0.0026, abs(r.z - 0.004))));
      ink = max(ink, 0.8 * front * inkL(r.y - 0.53 - 6.0 * lx * lx, W * 0.8) * step(lx, 0.03));
    }
    // a cargo pocket on the thigh: not on a ballplayer's trousers (his kit, kitCloth), a skirt or the trousers of
    // anybody in dress shoes (uTrack 0.3)
    if (lx > 0.035 && uKitOn < 0.25 && uTrack < 0.2) {
      ink = max(ink, inkBox(vec2(r.z, r.y), vec2(0.0, 0.655), vec2(0.056, 0.072), W));
      ink = max(ink, inkL(r.y - 0.692, W) * within(abs(r.z), 0.0, 0.056));
      if (abs(r.z) < 0.056 && r.y > 0.692 && r.y < 0.727) base *= 0.86;
      // its button, and a pleat down the middle
      ink = max(ink, inkL(length(vec2(r.z, r.y - 0.704)) - 0.0055, W * 0.8));
      ink = max(ink, 0.6 * inkL(r.z, W * 0.8) * within(r.y, 0.586, 0.69));
    }
    if (uCutY.z < 0.5 && uSculpt < 0.5) ink = max(ink, step(0.02, r.z) * max(inkL(r.y - 0.462, W), inkL(r.y - 0.578, W)));
    ink = max(ink, inkL(r.y - 0.985, W));
  } else if (s == ${FIG_SLOT.shoes}) {
    // (a dress sandal, figure.js sandalMesh, carries the strap's piece in this slot: plain, no tread or sole line)
    if (piece == ${FIG_PIECE.strap}) { }
    else if (uShoe > 1.5 && piece == ${FIG_PIECE.pad}) {
      // a low shoe's sole: an oxford's dark leather with the welt stitched round its top edge, a trainer's white foam
      // with a coloured band and the tread's grooves
      if (uShoe < 2.5) { base = base * 0.32 + 0.01; ink = max(ink, 0.6 * step(0.5, fract((r.z + abs(r.x)) * 300.0)) * inkL(r.y - 0.013, W * 0.4)); }
      else { base = vec3(0.92, 0.92, 0.9); if (abs(r.y - 0.016) < 0.003) base = uCol[${FIG_SLOT.shoes}] * 0.6; ink = max(ink, 0.7 * inkL((fract(r.z / 0.012) - 0.5) * 0.012, W * 0.8) * step(r.y, 0.006)); }
    }
    else if (uShoe > 1.5 && uShoe < 2.5) {
      // an oxford: a thin dark sole and its welt, a toe cap, the laces' closed V, and polished
      if (r.y < 0.017) base *= 0.3;
      ink = max(ink, inkL(r.y - 0.017, W));
      ink = max(ink, 0.8 * inkL(r.z - 0.122, W * 0.8) * step(0.017, r.y));
      vec2 lq = vec2(abs(r.x) - 0.095, r.z - 0.06);
      ink = max(ink, inkL(abs(lq.x) - 0.0125 - max(0.0, r.z - 0.082) * 0.12, W) * step(abs(r.z - 0.082), 0.026) * step(0.045, r.y));
      // the laces: five dark waxed bars straight across the closed throat, each inked, over a shadowed gap
      vec2 lc = vec2(lq.x, r.z - 0.082);
      if (abs(lc.x) < 0.0125 && abs(lc.y) < 0.024 && r.y > 0.045) {
        base *= 0.55;
        float lb = abs(fract(lc.y / 0.0096) - 0.5) * 0.0096;
        if (lb < 0.0028) base = vec3(0.05, 0.04, 0.035) + 0.05 * step(0.0016, lb);
        ink = max(ink, inkL(lb - 0.0028, W * 0.6));
      }
      // the welt's stitching, a dashed line just above the sole
      ink = max(ink, 0.55 * step(0.5, fract(r.z * 260.0)) * inkL(r.y - 0.021, W * 0.45));
      // brogue punching along the toe cap: a row of dots behind its seam
      vec2 pd = vec2(fract(r.x * 180.0) - 0.5, (r.z - 0.114) * 180.0);
      if (r.y > 0.02) ink = max(ink, 0.6 * (1.0 - smoothstep(0.18, 0.3, length(pd))));
      // the heel counter: a seam curving up from the sole round the back
      ink = max(ink, 0.8 * inkL(r.z + 0.035 - (r.y - 0.017) * 0.5, W * 0.7) * step(0.017, r.y) * step(r.y, 0.075));
      // the bow at the top of the laces
      { vec2 bq = vec2(lq.x, r.z - 0.034); float bw = length(vec2(abs(bq.x) - 0.007, bq.y * 1.6)); if (r.y > 0.06 && bw < 0.005) base *= 0.6; ink = max(ink, 0.7 * inkL(bw - 0.005, W * 0.5) * step(0.06, r.y)); }
      // polish: a soft bright sheen over the toe and the vamp
      base = mix(base, base * 1.7 + 0.04, 0.45 * smoothstep(0.11, 0.15, r.z) * smoothstep(0.03, 0.05, r.y) * (0.6 + 0.4 * vn3(r * 60.0)));
      mat = 6.0;
    }
    else if (uShoe > 2.5) {
      // a trainer: a white foam midsole with its tread, a stripe down the side, laces over the top
      if (r.y < 0.03) { base = vec3(0.9, 0.9, 0.88); ink = max(ink, 0.6 * inkL((fract(r.z / 0.012) - 0.5) * 0.012, W * 0.8) * step(r.y, 0.009)); }
      ink = max(ink, inkL(r.y - 0.009, W * 0.8));
      float sd = r.y - 0.03 - (0.11 - r.z) * 0.35;
      if (r.y > 0.032 && abs(sd) < 0.006 && abs(abs(r.x) - 0.095) > 0.012) base = base * 0.45 + 0.02;
      vec2 lq = vec2(abs(r.x) - 0.095, r.z - 0.06);
      if (abs(lq.x) < 0.009 && abs(lq.y) < 0.03 && r.y > 0.05) ink = max(ink, 0.8 * inkL(abs(fract(lq.y / 0.01) - 0.5) * 0.01 - abs(lq.x) * 0.5, W * 0.7));
      // eyelets either side of the laces
      { vec2 eq = vec2(abs(lq.x) - 0.011, (fract(lq.y / 0.01) - 0.5) * 0.01); if (abs(lq.y) < 0.03 && r.y > 0.05) ink = max(ink, 0.7 * (1.0 - smoothstep(0.0012, 0.002, length(eq)))); }
      // the mesh upper: a fine weave above the midsole
      if (r.y > 0.032) base *= 0.95 + 0.05 * step(0.5, fract(r.x * 300.0 + r.z * 300.0));
      // a rubber bumper over the toe and a tab at the heel, in the midsole's white
      if (r.z > 0.15 && r.y < 0.045) base = vec3(0.86, 0.86, 0.84);
      if (r.z < -0.04 && r.y > 0.07) base = vec3(0.86, 0.86, 0.84);
      // the midsole's stitching and the upper's seam where it meets it
      ink = max(ink, inkL(r.y - 0.03, W * 0.8));
      ink = max(ink, 0.5 * step(0.5, fract(r.z * 240.0)) * inkL(r.y - 0.036, W * 0.45));
    }
    else if (piece != ${FIG_PIECE.boot} && r.y < 0.034) { base *= 0.38; ink = max(ink, 0.8 * inkL((fract(r.z / 0.017) - 0.5) * 0.017, W * 0.9) * step(r.y, 0.022)); }
    if (piece != ${FIG_PIECE.strap} && uShoe < 1.5) ink = max(ink, inkL(r.y - 0.035, W));
    if (piece == ${FIG_PIECE.boot}) {
      ink = max(ink, inkL(r.y - bootTop() + 0.018, W));
      // a strap round the ankle with a buckle on the outside
      float sy = abs(r.y - 0.118);
      if (sy < 0.011) base *= 0.72;
      ink = max(ink, inkL(sy - 0.011, W * 0.9));
      { vec2 bq = abs(vec2(r.z - 0.012, r.y - 0.118)) - vec2(0.009, 0.008); if (abs(r.x) > 0.118 && max(bq.x, bq.y) < 0.0) { base = vec3(0.42, 0.4, 0.36); mat = 6.0; } }
      // the laces up the front: crossed, in the leg's own frame
      float lx = r.x - sign(r.x) * 0.095, u = fract((r.y - 0.08) / 0.022) - 0.5;
      ink = max(ink, inkL(abs(lx) - abs(u) * 0.022, W * 0.9) * (1.0 - smoothstep(0.011, 0.014, abs(lx))) * step(0.025, r.z) * step(r.y, bootTop() - 0.026) * step(0.012, sy));
    } else if (uShoe < 1.5) {
      ink = max(ink, inkL(r.z - 0.118, W) * step(0.03, r.y));
    }
  } else if (s == ${FIG_SLOT.gear}) {
    if (piece == ${FIG_PIECE.belt}) {
      vec2 q = abs(vec2(r.x, r.y - 1.005)) - vec2(0.02, 0.015);
      if (front > 0.5 && max(q.x, q.y) < 0.0) { base = vec3(0.5, 0.47, 0.4); mat = 6.0; }
      ink = max(ink, front * inkL(max(q.x, q.y), W));
    } else if (piece == ${FIG_PIECE.pouch}) {
      ink = max(ink, inkL(r.y - 0.99, W));
    } else if (piece == ${FIG_PIECE.apron}) {
      // an apron: plain cloth, no strap's stitching
    } else {
      // the strap's stitching along both edges, a dashed line
      ink = max(ink, 0.55 * step(0.5, fract((r.x + r.z) * 90.0)) * max(inkL(r.y - (1.24 + 1.9 * r.x + 0.017), W * 0.6), inkL(r.y - (1.24 + 1.9 * r.x - 0.017), W * 0.6)));
      // its outline: a solid line along each edge. A flat band has no silhouette of its own for the outline pass to
      // catch, so without this it read as paint on the skin (David 2026-12-02)
      ink = max(ink, max(inkL(r.y - (1.24 + 1.9 * r.x + 0.0215), W * 1.1), inkL(r.y - (1.24 + 1.9 * r.x - 0.0215), W * 1.1)));
    }
  } else if (s == ${FIG_SLOT.pad}) {
    ink = max(ink, inkL(r.y - 0.515, W * 1.3));
  }
  // wear: lighter flecks where the edges and the gear take the knocks
  float edge = 0.0;
  if (s == ${FIG_SLOT.top}) edge = piece == ${FIG_PIECE.sleeve} ? 1.0 - smoothstep(0.0, 0.03, r.y - cuff) : 1.0 - smoothstep(0.0, 0.035, r.y - hem);
  else if (s == ${FIG_SLOT.collar}) edge = smoothstep(1.47, 1.5, r.y);
  else if (s == ${FIG_SLOT.shoes} && piece != ${FIG_PIECE.strap}) edge = max(smoothstep(0.12, 0.165, r.z), 1.0 - smoothstep(0.02, 0.045, r.y));
  else if (s == ${FIG_SLOT.pad} || s == ${FIG_SLOT.gear}) edge = 0.7;
  float nz = vn3(r * 140.0) * 0.6 + vn3(r * 47.0) * 0.4;
  // (none on a ballplayer: his kit and his belt are new each game, and his undershirt, painted as a top's sleeve,
  // lies all below the jersey's cuff, which flecked the whole of it)
  base = mix(base, base * 1.45 + 0.03, 0.55 * smoothstep(0.6, 0.76, nz) * edge * (1.0 - step(0.25, uKitOn)));
  // and the cloth painted, not printed: a broad uneven value, as if brushed
  base *= 0.93 + 0.14 * vn3(r * 9.0 + vec3(uFace.w));
  return ink;
}
// THE SCULPTED PAINT, in bind space, costing no triangles. A fold is a soft dark stroke with a lit
// edge beside it, as a colourist lays one over flat cloth; the construction lines go in as ink.
float segD(vec2 p, vec2 a, vec2 b) { vec2 ab = b - a; return length(p - a - ab * clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0)); }
void fold(vec2 p, vec2 a, vec2 b, float w, float k, inout vec3 base) {
  float d = segD(p, a, b), e = segD(p, a + vec2(w * 0.8, w), b + vec2(w * 0.8, w));
  base *= 1.0 - k * (1.0 - smoothstep(0.0, w, d));
  base *= 1.0 + 0.55 * k * (1.0 - smoothstep(0.0, w * 0.8, e));
}
// FOLDS THAT MOVE (docs/proposals/hd-figure.md): cloth bunches where a joint bends, so the folds inside an elbow and
// behind a knee deepen with the bend (uFlex, the vertex shader's: elbow L, elbow R, knee L, knee R, 0 straight to 1
// folded) and are gone when the limb is straight. A top also pulls from each armpit across the chest. Tone, not ink:
// fold() lays a soft dark stroke with a lit edge, so they read in light and shadow and fade with distance.
uniform vec4 uFlex;
void clothFolds(int s, int piece, vec3 r, inout vec3 base) {
  float ax = abs(r.x);
  bool L = r.x > 0.0;
  if (s != ${FIG_SLOT.legs} && ax > 0.15 && r.y > 0.98 && r.y < 1.24) {
    // round the arm from the front of the elbow, in metres of its surface: the folds wrap from the crease onto both
    // sides, where they show with the forearm raised
    float eb = L ? uFlex.x : uFlex.y, a = atan(ax - 0.195, r.z + 0.01) * 0.045;
    if (eb > 0.02) {
      float k = 0.6 * eb;
      fold(vec2(a, r.y), vec2(-0.06, 1.13), vec2(0.0, 1.104), 0.012, k, base);
      fold(vec2(a, r.y), vec2(0.0, 1.104), vec2(0.06, 1.13), 0.012, k, base);
      fold(vec2(a, r.y), vec2(-0.05, 1.082), vec2(0.05, 1.078), 0.0105, k * 0.8, base);
      fold(vec2(a, r.y), vec2(-0.045, 1.155), vec2(0.04, 1.145), 0.009, k * 0.6, base);
    }
  } else if (s != ${FIG_SLOT.legs} && piece == ${FIG_PIECE.torso} && r.z > 0.0 && ax > 0.03 && r.y > 1.12 && r.y < 1.32) {
    // pulled from the armpit toward the middle of the chest, two strokes each side
    fold(vec2(ax, r.y), vec2(0.155, 1.275), vec2(0.085, 1.215), 0.012, 0.32, base);
    fold(vec2(ax, r.y), vec2(0.16, 1.235), vec2(0.105, 1.18), 0.011, 0.25, base);
  }
  if (s == ${FIG_SLOT.legs} && ax > 0.02) {
    float kn = L ? uFlex.z : uFlex.w;
    if (kn > 0.02 && r.y > 0.38 && r.y < 0.68) {
      // round the leg from the back of the knee, wrapping onto both sides
      float a = atan(ax - 0.095, -r.z) * 0.06, k = 0.6 * kn;
      fold(vec2(a, r.y), vec2(-0.08, 0.56), vec2(0.0, 0.528), 0.0135, k, base);
      fold(vec2(a, r.y), vec2(0.0, 0.528), vec2(0.078, 0.558), 0.0135, k, base);
      fold(vec2(a, r.y), vec2(-0.07, 0.502), vec2(0.07, 0.496), 0.012, k * 0.8, base);
      fold(vec2(a, r.y), vec2(-0.06, 0.585), vec2(0.06, 0.575), 0.0105, k * 0.6, base);
    }
    if (kn > 0.02 && r.z > 0.0 && r.y > 0.76 && r.y < 0.95) {
      // the lap: across the top of the thigh where it meets the hip, a seated man's trousers bunch
      float a = atan(ax - 0.095, r.z) * 0.07, k = 0.5 * kn;
      fold(vec2(a, r.y), vec2(-0.05, 0.885), vec2(0.05, 0.865), 0.0135, k, base);
      fold(vec2(a, r.y), vec2(-0.045, 0.845), vec2(0.045, 0.832), 0.012, k * 0.75, base);
    }
  }
}
// CLOTH PULLED TIGHT BY A POSE (gl/cloth-tension.js): across the back, over a raised shoulder, across a striding
// thigh, at the crotch and seat sat down, and at a front's buttons, in the same strokes as the folds above
${CLOTH_TENSION_GLSL}
// A LONG COAT'S OR SKIRT'S FOLDS (figure.js hangFoldsOf, clothFold): the cloth stands in ridges from the hips down
// (in the mesh, so the outline finds them), and here each valley between two is drawn as a colourist and an inker
// would: an ink line up from the hem, heaviest there and thinning to nothing, each its own length, with the fold's
// shadow side a tone darker and a lit edge on the other. uHang is [on, the folds' top, the hem, the axis's z], uHangS
// the slot, uHangF each fold's [place round, depth], uHangN how many. In bind space, so the folds hang with the cloth.
uniform vec4 uHang;
uniform vec2 uHangS;
uniform vec2 uHangF[12];
uniform int uHangN;
float hangFolds(int s, int piece, vec3 r, inout vec3 base) {
  if (uHang.x <= 0.0 || s != int(uHangS.x + 0.5) || piece != int(uHangS.y + 0.5) || r.y > uHang.y) return 0.0;
  float u = fract(atan(r.z - uHang.w, r.x) / 6.2831853 + 1.0), best = 1.0, sd = 0.0, dep = 1.0, seed = 0.0;
  for (int i = 0; i < 12; i++) {
    if (i >= uHangN) break;
    int j = i + 1 < uHangN ? i + 1 : 0;
    float a = uHangF[i].x, b = uHangF[j].x + (j == 0 ? 1.0 : 0.0), v = fract((a + b) * 0.5);
    float du = fract(u - v + 0.5) - 0.5;
    if (abs(du) < best) { best = abs(du); sd = sign(du); dep = 0.5 * (uHangF[i].y + uHangF[j].y); seed = float(i); }
  }
  // metres round the cloth from the valley, and how far down from the folds' top (1 at the hem)
  float m = best * 6.2831853 * 0.17, t = smoothstep(uHang.y, uHang.z, r.y);
  // each valley's line reaches its own way up: some to the hip, some only a hand's width over the hem
  float reach = 0.3 + 0.6 * fract(sin(seed * 12.9898 + 4.1) * 43758.5453), k = smoothstep(1.0 - reach, 1.0 - reach + 0.2, t) * dep;
  // the shadow side of the valley a tone darker, the other side's edge catching the light
  base *= 1.0 - 0.3 * k * (1.0 - smoothstep(0.0, 0.05, m)) * step(0.0, sd);
  base *= 1.0 + 0.16 * k * (1.0 - smoothstep(0.006, 0.026, m)) * step(sd, 0.0);
  return inkL(m, 0.0032 * k) * step(0.05, k);
}
// a flat painted shadow with a crisp edge, in the skin's own warm shadow colour
float darkSkin() { return smoothstep(0.17, 0.07, dot(uCol[0], vec3(0.333))); }
// a rounded box's distance: c its centre, h its half-size, a its turn (radians, anticlockwise), k its corners' radius
float boxD(vec2 p, vec2 c, vec2 h, float a, float k) {
  vec2 d = p - c; float cs = cos(a), sn = sin(a); d = vec2(cs * d.x + sn * d.y, -sn * d.x + cs * d.y);
  vec2 q = abs(d) - h + k; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - k;
}
// a superellipse's radius: 2 an ellipse, higher squarer
float sqE(vec2 v, float n) { return pow(pow(abs(v.x), n) + pow(abs(v.y), n), 1.0 / n); }
void shape(float d, float k, inout vec3 base) { float aa = max(fwidth(d), 1e-4); base *= mix(vec3(1.0), mix(vec3(0.74, 0.6, 0.58), vec3(0.74, 0.68, 0.76), darkSkin()), k * (1.0 - smoothstep(-aa, aa, d))); }
// What a body's weight shows on bare skin. The relief alone doesn't: the form normals smooth most of it
// away, so the muscles, ribs and folds are drawn in the house manner, as the face is. A form is one inked
// contour that swells and tapers to nothing, with a flat shadow shape on its right (looking from a to b),
// and hatching in the outer part of that shadow. 'bow' curves it to the left, 'w' is the ink's half-width
// and 'sh' how deep the shadow runs. A woman's chest isn't drawn.
// FAINT LINES. A comic face has three weights of line: the contour, the features, and hairlines that only suggest
// where a plane turns (under a cheekbone, the front of the jaw muscle, the rim of the socket, the temple). The
// hairlines aren't one strength: toward the light they nearly go, and in shadow they firm up. So the paint only
// gathers them here (0 to 1), and main() draws them after the light is known.
float gFaint = 0.0;
// (No derivative inside these. Each one that had its own fwidth, written out once per line, was another copy of it
// in a shader D3D has to compile whole: at fifty lines the GPU process gave up and took the context with it. The
// width of a pixel on the surface is worked out once, gPx, and the lines of a body are one table read in one loop.)
float gPx = 0.0005;
float faintL(float d, float w) { return 1.0 - smoothstep(w, w + gPx * 1.2, d); }
// The body's lines of middle weight (a biceps, a triceps): gathered the same way, but they hold most of their strength
// in the light, where a hairline all but goes.
float gMid = 0.0;
// a bowed stroke that tapers to its ends, as form() draws one, as a mask
float faintArc(vec2 p, vec2 a, vec2 b, float bow, float w) {
  vec2 ab = b - a; float L = length(ab); vec2 u = ab / L, n = vec2(-u.y, u.x);
  float t = dot(p - a, u) / L, tc = clamp(t, 0.0, 1.0), off = dot(p - a, n) - bow * 4.0 * tc * (1.0 - tc), wt = w * sqrt(sqrt(4.0 * tc * (1.0 - tc)));
  return step(0.0, t) * step(t, 1.0) * (1.0 - smoothstep(wt, wt + gPx * 1.2, abs(off)));
}
// THE BODY'S ANATOMY IN HAIRLINES, as a table: each line from a to b (half-width from the middle, height), its bow,
// and how strong it is on a hard body and on a soft one. In order: the torso's front and back, the leg's, the arm's.
// (The face's own hairlines aren't rows of it: read here from a second place the loop was written into the shader
// twice, and the GPU process went down compiling it. One table, one loop, ONE place it's called from.)
const int ANAT_N = 43;
const vec4 ANAT_AB[ANAT_N] = vec4[ANAT_N](vec4(0.02, 1.432, 0.14, 1.452), vec4(0.112, 1.428, 0.165, 1.362), vec4(0.014, 1.262, 0.108, 1.198), vec4(0.13, 1.246, 0.153, 1.228), vec4(0.13, 1.216, 0.153, 1.198), vec4(0.13, 1.186, 0.153, 1.168), vec4(0.104, 1.002, 0.119, 0.974), vec4(0.118, 1.075, 0.148, 0.945), vec4(0.03, 1.468, 0.15, 1.432), vec4(0.004, 1.2, 0.075, 1.33), vec4(0.072, 1.392, 0.15, 1.406), vec4(0.156, 1.3, 0.106, 1.12), vec4(0.022, 1.16, 0.027, 1.03), vec4(0.03, 1.014, 0.046, 0.996), vec4(0.114, 1.085, 0.15, 0.945), vec4(0.132, 0.94, 0.136, 0.87), vec4(0.119, 0.82, 0.107, 0.565), vec4(0.071, 0.625, 0.08, 0.538), vec4(0.126, 0.9, 0.072, 0.61), vec4(0.07, 0.518, 0.074, 0.474), vec4(0.114, 0.518, 0.11, 0.474), vec4(0.082, 0.462, 0.102, 0.462), vec4(0.09, 0.445, 0.094, 0.19), vec4(0.122, 0.42, 0.112, 0.3), vec4(0.092, 0.84, 0.092, 0.59), vec4(0.072, 0.53, 0.076, 0.466), vec4(0.112, 0.53, 0.108, 0.466), vec4(0.092, 0.44, 0.094, 0.31), vec4(0.068, 0.325, 0.092, 0.25), vec4(0.118, 0.335, 0.094, 0.25), vec4(0.085, 0.22, 0.089, 0.125), vec4(0.101, 0.22, 0.097, 0.125), vec4(0.148, 1.348, 0.222, 1.264), vec4(0.151, 1.294, 0.159, 1.145), vec4(0.219, 1.258, 0.215, 1.152), vec4(0.164, 1.113, 0.206, 1.109), vec4(0.223, 1.116, 0.196, 0.985), vec4(0.158, 1.086, 0.176, 0.93), vec4(0.148, 1.342, 0.222, 1.264), vec4(0.224, 1.262, 0.196, 1.166), vec4(0.156, 1.29, 0.189, 1.166), vec4(0.176, 1.116, 0.206, 1.116), vec4(0.216, 1.09, 0.2, 0.94));
const vec3 ANAT_K[ANAT_N] = vec3[ANAT_N](vec3(0.004, 1.0, 1.0), vec3(0.004, 1.0, 0.0), vec3(-0.012, 1.0, 1.0), vec3(0.002, 1.0, 0.0), vec3(0.002, 1.0, 0.0), vec3(0.002, 1.0, 0.0), vec3(0.003, 1.0, 1.0), vec3(0.012, 0.0, 1.0), vec3(-0.004, 1.0, 1.0), vec3(0.004, 1.0, 0.0), vec3(0.003, 1.0, 1.0), vec3(-0.006, 1.0, 1.0), vec3(0.002, 1.0, 0.6), vec3(0.003, 1.0, 1.0), vec3(0.012, 0.0, 1.0), vec3(-0.006, 1.0, 1.0), vec3(0.006, 1.0, 0.0), vec3(-0.008, 1.0, 0.0), vec3(-0.012, 0.8, 0.0), vec3(-0.006, 1.0, 1.0), vec3(0.006, 1.0, 1.0), vec3(-0.004, 1.0, 1.0), vec3(0.004, 1.0, 1.0), vec3(0.006, 1.0, 0.0), vec3(0.003, 1.0, 0.0), vec3(0.0, 1.0, 1.0), vec3(0.0, 1.0, 1.0), vec3(0.0, 1.0, 1.0), vec3(-0.004, 1.0, 1.0), vec3(0.004, 1.0, 1.0), vec3(0.0, 1.0, 1.0), vec3(0.0, 1.0, 1.0), vec3(0.008, 1.0, 1.0), vec3(-0.007, 1.0, 1.0), vec3(0.004, 0.8, 0.8), vec3(0.003, 0.8, 0.8), vec3(0.006, 0.8, 0.8), vec3(-0.004, 0.8, 0.8), vec3(0.008, 1.0, 1.0), vec3(0.007, 1.0, 1.0), vec3(-0.007, 1.0, 1.0), vec3(-0.006, 0.8, 0.8), vec3(0.004, 0.8, 0.8));
float anatLines(vec2 q, int i0, int i1, float soft, float w) {
  float f = 0.0;
  for (int i = i0; i < i1; i++) { vec4 ab = ANAT_AB[i]; vec3 k = ANAT_K[i]; f = max(f, mix(k.y, k.z, soft) * faintArc(q, ab.xy, ab.zw, k.x, w)); }
  return f;
}
void form(vec2 p, vec2 a, vec2 b, float bow, float w, float sh, float k, inout vec3 base) {
  if (k <= 0.0) return;
  vec2 ab = b - a; float L = length(ab); vec2 u = ab / L, n = vec2(-u.y, u.x);
  float t = dot(p - a, u) / L, tc = clamp(t, 0.0, 1.0), on = step(0.0, t) * step(t, 1.0);
  float off = dot(p - a, n) - bow * 4.0 * tc * (1.0 - tc), tp = pow(sin(3.14159 * tc), 0.75), aa = max(fwidth(off), 1e-4);
  // one continuous distance, with the stroke's ends in it: a jump here would draw itself as a line of antialiasing
  if (sh > 0.0) shape(max(max(off, -off - sh * tp), max(-t, t - 1.0) * L), 0.85 * k, base);
  float hc = (p.x + p.y) / 0.0042, fw = fwidth(hc), st = (1.0 - smoothstep(0.26, 0.34, abs(fract(hc) - 0.5))) * (1.0 - smoothstep(0.25, 0.5, fw));
  base *= 1.0 - 0.42 * k * on * st * step(-sh * tp, off) * step(off, -0.4 * sh * tp);
  // (near opaque: in linear light a line at 0.8 lets enough skin through to show as a pale brown)
  base = mix(base, min(uLine, uCol[0] * 0.12), min(1.0, 1.5 * k) * on * (1.0 - smoothstep(w * tp, w * tp + aa, abs(off))));
}
// THE BODY'S ANATOMY IN HAIRLINES. What paintBody draws in ink are the few forms a body is read by at a glance (a
// chest, a stomach, a shoulder blade). The rest of what's under the skin goes on the faint layer, where the light
// decides how much of it shows: the collarbone and the groove from it to the armpit, the arch of the ribs and the
// muscles over them, the hip bone, the trapezius and the edge of the back's big muscle, the columns beside the
// spine and the dimples over the seat; down the leg the thigh's muscles, the kneecap, the shin, the calf's two
// heads and the tendon to the heel. A woman's are fewer and softer, and hers include the curve from waist to
// hip, front and back (ANAT_K's third number). The arm's are read in paintBody, on the middle weight.
void faintAnatomy(vec3 r, int piece) {
  float ax = abs(r.x), soft = uFaceV.w, M = clamp(0.35 + 2.0 * uSoma.x, 0.0, 1.0) * (1.0 - 0.7 * uSoma.z), k = 0.0, w = 0.0008;
  vec2 q = vec2(ax, r.y);
  gPx = max(max(fwidth(q.x), fwidth(q.y)), 1e-5);
  // which stretch of the table this bit of skin reads, and how strongly (one loop, one place it's called from)
  int i0 = 0, i1 = 0;
  if (piece == ${FIG_PIECE.sleeve}) { bool fr = r.z + 0.008 > 0.0; i0 = fr ? 32 : 38; i1 = fr ? 38 : 43; k = uDef * M * (1.0 - 0.75 * soft) * smoothstep(0.0, 0.016, abs(r.z + 0.008)); w = 0.001; }
  else if (r.y > 0.93 && ax < 0.17) { bool fr = r.z > -0.02; i0 = fr ? 0 : 8; i1 = fr ? 8 : 16; k = uDef * mix(M, 0.75, soft); }
  else if (r.y > 0.11 && r.y <= 0.93 && ax < 0.16) { bool fr = r.z > 0.0; i0 = fr ? 16 : 24; i1 = fr ? 24 : 32; k = mix(M, 0.65, soft); }
  if (i1 == i0) return;
  float f = k * anatLines(q, i0, i1, piece == ${FIG_PIECE.sleeve} ? 0.0 : soft, w);
  if (piece == ${FIG_PIECE.sleeve}) gMid = max(gMid, f); else gFaint = max(gFaint, f);
}
const int FORM_MAX = 24;
#define FQ(a, b, bow, w, sh, k) { if (fn < FORM_MAX) { fAB[fn] = vec4(a, b); fK[fn] = vec4(bow, w, sh, k); fn++; } }
void paintBody(int piece, vec3 r, inout vec3 base) {
  float M = uSoma.x * uDef, Rb = uSoma.y, Z = uSoma.z, ax = abs(r.x);
  vec2 q = vec2(ax, r.y), p = vec2(r.z, r.y);
  // ⚠ ONE form() CALL. Direct3D inlines a function at every call site, and the two dozen strokes here written as
  // calls were a large part of the lit body's minute-long link. Each stroke is queued (a, b, bow, width, shadow,
  // strength) in the order it was written, and drawn by the one loop below, which comes out the same.
  vec4 fAB[FORM_MAX], fK[FORM_MAX]; int fn = 0;
  vec2 at = piece == ${FIG_PIECE.sleeve} ? p : q;
  if (piece == ${FIG_PIECE.sleeve}) {
    // the deltoid's lower edge, a V down the outside of the arm to where it's tied in, its shadow on the arm under
    // it (a ring round the arm, as this was, read as the seam of a doll's arm); then the split between biceps and
    // triceps, the forearm's long muscle
    float outer = smoothstep(-0.02, 0.014, ax - 0.195);
    FQ(vec2(0.002, 1.248), vec2(0.052, 1.356), 0.006, 0.0016, 0.016, M * outer);
    FQ(vec2(-0.05, 1.348), vec2(-0.002, 1.248), 0.006, 0.0015, 0.014, M * outer);
    FQ(vec2(-0.012, 1.125), vec2(-0.008, 1.262), -0.005, 0.0013, 0.016, M);
    FQ(vec2(-0.008, 0.95), vec2(0.024, 1.085), 0.006, 0.0011, 0.007, 0.85 * M);
    // a thin arm's elbow, a soft arm's sag
    FQ(vec2(-0.032, 1.1), vec2(-0.006, 1.082), 0.003, 0.0009, 0.004, Rb);
    FQ(vec2(-0.07, 1.2), vec2(-0.012, 1.15), 0.008, 0.0012, 0.012, 0.7 * Z);
    // The arm from the front and from behind (the lines above are its outer side). In front: the deltoid's edge
    // running down and out to where it ties in, the biceps' inner contour and the groove along its outer side, the
    // crease of the elbow, and the forearm's two long muscles. Behind: the deltoid's edge again, the two heads of
    // the triceps closing to its tendon, the point of the elbow, and the forearm's extensors. They're rows of the
    // anatomy table, which faintAnatomy reads for this piece.
  } else if (r.z >= 0.0) {
    if (uFaceV.w < 0.5) {
      // the pectorals' lower edge, rounding up into the armpit, and the breastbone between them
      float pd = -0.02 * uAnat;
      FQ(vec2(0.006, 1.3 + pd), vec2(0.16, 1.325 + pd), -0.04, 0.0021, 0.028, M);
      FQ(vec2(0.0, 1.29), vec2(0.0, 1.408), 0.0, 0.0012, 0.0, 0.8 * M);
    }
    // the abdominals: down the middle, the lines across, the outer edge with its shadow, the V into the hips
    // the abdominals held back: a soft line, softer on a soft body, and gone on anybody who isn't well toned (most
    // people have a stomach, not a six-pack: a faint one on every clerk read as the same body drawn lighter)
    float Ma = M * 0.55 * (1.0 - 0.6 * uFaceV.w) * smoothstep(0.35, 0.75, uDef);
    FQ(vec2(0.0, 1.262), vec2(0.0, 1.03), 0.0, 0.0013, 0.0, 0.9 * Ma);
    for (int i = 0; i < 3; i++) { float y = 1.214 - float(i) * 0.054 - float(i * i) * 0.002; FQ(vec2(0.004, y), vec2(0.056, y + 0.012), -0.005, 0.0013, 0.0075, 0.9 * Ma); }
    FQ(vec2(0.05, 1.03), vec2(0.052, 1.262), 0.014, 0.0016, 0.02, Ma);
    FQ(vec2(0.05, 0.96), vec2(0.128, 1.075), 0.012, 0.0016, 0.018, M);
    // the ribs' ends down the flank
    for (int i = 0; i < 3; i++) { float y = 1.25 - float(i) * 0.04; FQ(vec2(0.122, y), vec2(0.165, y + 0.022), 0.003, 0.0011, 0.008, 0.4 * (1.0 - 0.6 * uFaceV.w) * M); }
    // a thin chest: the ribs running down and out, the collarbones, the breastbone and the hip bones
    for (int i = 0; i < 4; i++) { float y = 1.312 - float(i) * 0.04; FQ(vec2(0.048, y), vec2(0.138, y - 0.034), 0.006, 0.001, 0.0115, 0.4 * (1.0 - 0.6 * uFaceV.w) * Rb); }
    // (the collarbones are a thin soft line and no more: inked at full weight with a hatched shadow under them they
    // read as two creases cut into the chest in a V, not as bone under skin)
    FQ(vec2(0.014, 1.418), vec2(0.136, 1.442), 0.005, 0.0009, 0.0, 0.28 * Rb);
    FQ(vec2(0.0, 1.405), vec2(0.0, 1.27), 0.0, 0.001, 0.0, 0.7 * Rb);
    FQ(vec2(0.094, 1.0), vec2(0.126, 1.05), 0.005, 0.0011, 0.007, 0.85 * Rb);
    // a soft body: the crease under the chest, the navel sunk in the belly, the roll at the side
    // (on a bust it follows the bust's fold down, uNeck.w, and softens as the fold's own shadow takes over)
    { float fy = uNeck.w > 0.0 ? uNip.y - 0.035 - 0.045 * uNeck.w : 1.232 - 0.02 * uAnat; if (uFaceV.w < 0.5 || uNeck.w > 0.0) FQ(vec2(0.014, fy), vec2(0.178, fy + 0.013), -0.03, 0.0016, 0.024, 0.9 * Z * (1.0 - 0.5 * uNeck.w)); }
    FQ(vec2(0.145, 1.13), vec2(0.225, 1.105), -0.01, 0.0015, 0.02, 0.9 * Z);
  } else {
    // the back: the spine's channel, the shoulder blades, and a soft back's rolls
    FQ(vec2(0.0, 1.41), vec2(0.0, 1.03), 0.0, 0.0015, 0.0, 0.9 * M + 0.7 * Rb);
    FQ(vec2(0.15, 1.232), vec2(0.058, 1.385), 0.03, 0.0017, 0.024, M + 0.8 * Rb);
    FQ(vec2(0.145, 1.13), vec2(0.225, 1.105), -0.01, 0.0015, 0.02, 0.9 * Z);
    FQ(vec2(0.01, 1.112), vec2(0.15, 1.08), -0.012, 0.0015, 0.018, 0.8 * Z);
  }
  for (int i = 0; i < fn; i++) form(at, fAB[i].xy, fAB[i].zw, fK[i].x, fK[i].y, fK[i].z, fK[i].w, base);
  // the navel sunk in a soft belly, over the strokes
  if (piece != ${FIG_PIECE.sleeve} && r.z >= 0.0) {
    float nv = length((q - vec2(0.0, 1.05)) / vec2(0.0065, 0.011)), an = max(fwidth(nv), 1e-3);
    base = mix(base, min(uLine, uCol[0] * 0.2), 0.85 * Z * (1.0 - smoothstep(1.0 - an, 1.0 + an, nv)));
  }
}
// Skin as paint: broad uneven brushwork, then grit and pores, which give out before they'd turn to grey
// noise at a distance. A soft face takes a little of it.
void skinPaint(vec3 r, float rough, inout vec3 base) {
  float bw = vn3(r * vec3(36.0, 64.0, 36.0)) * 0.6 + vn3(r * 110.0) * 0.4;
  base *= 1.0 + mix(0.08, 0.2, rough) * (bw - 0.5);
  float fade = 1.0 - smoothstep(0.3, 0.7, fwidth(r.x * 1150.0) + fwidth(r.y * 1150.0));
  base *= 1.0 - mix(0.04, 0.13, rough) * smoothstep(0.62, 0.7, vn3(r * 1150.0)) * fade;
  base *= 1.0 + mix(0.02, 0.1, rough) * smoothstep(0.66, 0.74, vn3(r * 430.0 + 7.0)) * fade;
}
// The body's skin close up, under everything else the soma paints: the shoulder blades and the groove of the spine
// in shadow, the seat's fold and cleft, the creases inside the elbow and behind the knee, the dimples above the
// seat, and a scatter of moles and freckles off the body's own position. All soft tone, a little ink, no hatching.
void bodyDetail(vec3 r, inout vec3 base) {
  float ax = abs(r.x), back = smoothstep(0.0, -0.03, r.z), soft = uFaceV.w;
  vec3 sh = base * vec3(0.8, 0.72, 0.72);
  // spine groove, the neck to the seat
  base = mix(base, sh, back * 0.5 * (1.0 - smoothstep(0.0, 0.012, ax)) * within(r.y, 0.95, 1.42));
  // the shoulder blades: a curved shadow along each inner and lower edge
  float sb = length(vec2((ax - 0.085) / 0.055, (r.y - 1.33) / 0.075)) - 1.0;
  base = mix(base, sh, back * 0.45 * (1.0 - smoothstep(0.0, 0.25, abs(sb))) * step(r.y, 1.36));
  // two dimples above the seat
  float dm = length(vec2(ax - 0.035, r.y - 1.0)) / 0.009;
  base = mix(base, sh, back * 0.5 * (1.0 - smoothstep(0.6, 1.0, dm)));
  // the seat's cleft and the fold under each cheek, tone and a fine line
  base = mix(base, sh * 0.9, back * (1.0 - smoothstep(0.0, 0.007, ax)) * within(r.y, 0.84, 0.97));
  float fold = abs(r.y - (0.842 + 0.25 * (ax - 0.07) * (ax - 0.07) / 0.01 * 0.02));
  base = mix(base, sh, back * 0.6 * (1.0 - smoothstep(0.0, 0.01, fold)) * within(ax, 0.02, 0.15));
  // the nipples, only for a player in the mature layer: an areola in a flat darker tone with a soft rim, the nipple
  // darker in its middle with a point of light above it, at the bust's apex as bustDome (figure.js) puts it, so
  // it follows the size and the sag. A man's sits on the pectoral, smaller.
  if (uMature > 0.5 && r.z > 0.0) {
    float bk = uNeck.w * (0.4 + 0.6 * uNeck.w), x0 = uNip.x, y0 = uNip.y;
    float ra = ((soft > 0.5 ? 0.016 : 0.0085) + 0.013 * bk) * uNip.w, rn = (0.007 + 0.0035 * bk) * uNip.z;
    float dd = length(vec2(ax - x0, r.y - y0)), aa = max(fwidth(dd), 1e-4);
    // the areola: a stronger flat tone, a little domed (darker toward its lower edge, as the light's from above),
    // its rim a soft band, with the small raised bumps round it as dots
    vec3 tone = base * vec3(0.7, 0.5, 0.47);
    float lo = smoothstep(ra * 0.2, -ra, r.y - y0);
    base = mix(base, tone, 0.3 * (1.0 - smoothstep(ra, ra * 1.35, dd)));
    base = mix(base, tone * (1.0 - 0.18 * lo), 0.9 * (1.0 - smoothstep(ra - aa, ra + aa, dd)));
    float ang = atan(r.y - y0, ax - x0), bump = length(vec2(fract(ang * 1.9 + 0.3) - 0.5, (dd - ra * 0.78) / (ra * 0.12)));
    base = mix(base, tone * 0.82, 0.55 * step(0.0, ra - dd) * (1.0 - smoothstep(0.22, 0.32, bump)) * step(0.4, vn3(vec3(floor(ang * 1.9 + 0.3), 3.0, 7.0))));
    // fine grain across it
    base *= 1.0 - 0.12 * step(0.0, ra - dd) * smoothstep(0.55, 0.7, vn3(vec3(r.xy * 1600.0, 1.0)));
    // the nipple as a form: its body darker, its underside darker again, its top lit, and a small shadow cast below it
    float dn = length(vec2(ax - x0, r.y - y0)), ins = 1.0 - smoothstep(rn - aa, rn + aa, dn);
    float side = clamp((r.y - y0) / rn, -1.0, 1.0);
    base = mix(base, tone * mix(0.62, 0.95, 0.5 + 0.5 * side), ins);
    float csh = length(vec2((ax - x0) / 1.1, (r.y - y0 + rn * 1.25) / 0.7)) - rn;
    base = mix(base, tone * 0.6, 0.5 * (1.0 - ins) * (1.0 - smoothstep(0.0, rn * 0.6, csh)) * step(r.y, y0));
    float hl = length(vec2(ax - x0 + 0.0008, r.y - y0 - rn * 0.45));
    base = mix(base, base * 1.5 + 0.03, 0.75 * (1.0 - smoothstep(0.0008, 0.0008 + aa, hl)));
    // the ink, slight: a fine line round the nipple's lower half and a fainter broken one round the areola
    float ln = 1.0 - smoothstep(0.0, 0.0006 + aa, abs(dn - rn));
    base = mix(base, uLine, 0.75 * ln * smoothstep(0.3, -0.6, side));
    float la = 1.0 - smoothstep(0.0, 0.0005 + aa, abs(dd - ra));
    base = mix(base, uLine, 0.35 * la * step(0.35, fract(ang * 2.5)));
    // faint comic hatching (David 2026-12-02): a few short diagonal strokes across the areola's lower half, thinning out
    // toward its middle, and a short arc under the nipple where it turns away
    float hz = fract(((ax - x0) + (r.y - y0) * 0.6) / max(ra * 0.28, 1e-4));
    float hatch = (1.0 - smoothstep(0.0, 0.18, abs(hz - 0.5) - 0.32)) * step(0.0, ra - dd) * smoothstep(0.2, -0.7, (r.y - y0) / ra) * smoothstep(rn * 1.3, ra * 0.7, dd);
    base = mix(base, uLine, 0.22 * hatch);
    float arc = 1.0 - smoothstep(0.0, 0.0005 + aa, abs(dn - rn * 1.7));
    base = mix(base, uLine, 0.3 * arc * smoothstep(-0.2, -0.75, (r.y - y0) / (rn * 1.7)));
  }
  // below the waist, for the mature layer only: the pubic hair as a patch in the hair's colour with a broken edge
  // and a fine strand grain; a woman's cleft as a short soft line under it; a man's forms (figure.js groinForm)
  // shaded apart where they meet, darker underneath. At rest and static.
  if (uMature > 0.5 && r.z > 0.0 && r.y < 0.9) {
    float top = 0.885, hwp = 0.052 * clamp((r.y - 0.808) / (top - 0.808), 0.0, 1.0);
    float edge = ax - hwp * (0.85 + 0.3 * vn3(vec3(r.xy * 260.0, 2.0))), ae = max(fwidth(ax), 1e-4);
    float hp = (1.0 - smoothstep(-ae, ae, edge)) * step(0.808, r.y) * (1.0 - smoothstep(top - 0.006, top, r.y + 0.004 * vn3(vec3(r.x * 300.0, 5.0, 1.0))));
    if (soft < 0.5) hp *= 1.0 - smoothstep(0.0, 0.01, 0.845 - r.y) * step(ax, 0.022);
    vec3 hc = uCol[4] * (0.75 + 0.35 * vn3(vec3(r.x * 900.0, r.y * 300.0, 3.0)));
    base = mix(base, hc, 0.88 * hp);
    if (soft > 0.5) {
      float cl = (1.0 - smoothstep(0.0, 0.0012, ax)) * within(r.y, 0.79, 0.826);
      base = mix(base, sh * 0.8, (1.0 - smoothstep(0.0, 0.006, ax)) * within(r.y, 0.79, 0.826) * 0.6);
      base = mix(base, uLine, 0.6 * cl);
    } else {
      // (on the skin behind them only: the forms are meshes now, shaded by the light, and this paint on them flattened them)
      // (no painted line where they meet the body: that read as a seam cutting them off it. The forms themselves take a
      // deeper, rosier tone than the thighs beside them, so they don't read as part of a leg, David 2026-12-03)
      float gm = exp(-pow(r.x / 0.034, 2.0)) * smoothstep(0.87, 0.85, r.y) * smoothstep(0.74, 0.77, r.y) * smoothstep(0.035, 0.055, r.z);
      base = mix(base, base * vec3(0.84, 0.68, 0.66), 0.8 * gm);
    }
  }
  // the anus, for the mature layer only: low in the seat's cleft, a small darker puckered ring with fine creases
  // running out of it in ink and a darker point in its middle. Painted like the areola, at rest and static.
  if (uMature > 0.5 && r.z < 0.0) {
    float ya = 0.84, ra = 0.0065, da = length(vec2(r.x, (r.y - ya) * 1.15)), aa = max(fwidth(da), 1e-4);
    vec3 tone = base * vec3(0.68, 0.5, 0.48);
    base = mix(base, tone, 0.85 * (1.0 - smoothstep(ra - aa, ra * 1.4 + aa, da)));
    float ang = atan(r.y - ya, r.x), crease = 1.0 - smoothstep(0.0, 0.18, abs(fract(ang * 1.6) - 0.5) - 0.3);
    base = mix(base, uLine, 0.4 * crease * smoothstep(ra * 0.25, ra * 0.5, da) * (1.0 - smoothstep(ra * 0.8, ra * 1.3, da)));
    base = mix(base, tone * 0.45, 1.0 - smoothstep(ra * 0.18 - aa, ra * 0.3 + aa, da));
  }
  // the cleavage between a full pair: a narrow shadow up the middle, down to where the two meet
  if (r.z > 0.0 && uNeck.w > 0.3) {
    float cl = (1.0 - smoothstep(0.0, 0.006 + 0.006 * uNeck.w, ax)) * smoothstep(uNip.y - 0.05, uNip.y - 0.02, r.y) * smoothstep(uNip.y + 0.09, uNip.y + 0.03, r.y);
    base = mix(base, sh * 0.85, cl * smoothstep(0.3, 0.8, uNeck.w));
    base = mix(base, uLine, 0.5 * cl * (1.0 - smoothstep(0.0, 0.0012, ax)) * smoothstep(0.5, 0.9, uNeck.w));
  }
  // moles and freckles, sparse and fixed to the body
  float m = vn3(r * 260.0 + uFace.w), f = vn3(r * 900.0 + uFace.w * 3.0);
  base = mix(base, base * vec3(0.55, 0.42, 0.38), step(0.93, m) * 0.7);
  base = mix(base, base * vec3(0.86, 0.76, 0.7), step(0.8, f) * 0.35 * smoothstep(1.2, 1.45, r.y));
}
// Outside the mature layer, a bare body's private parts go behind a mosaic: square cells fixed to the body (so it
// doesn't swim as the camera moves), each one flat in the skin's tone a little lighter or darker. uBare.x is a bare
// chest (censored on a woman or any body with a bust), uBare.y bare below the waist (front and seat).
void censor(vec3 r, inout vec3 base) {
  const float CELL = 0.022;
  vec2 c = (floor(r.xy / CELL) + 0.5) * CELL;
  float ax = abs(c.x), hit = 0.0;
  if (uBare.x > 0.5 && (uFaceV.w > 0.5 || uNeck.w > 0.3) && r.z > -0.02)
    hit = step(abs(ax - uNip.x), 0.06) * step(abs(c.y - uNip.y), 0.055);
  if (uBare.y > 0.5) hit = max(hit, step(ax, r.z > 0.0 ? 0.075 : 0.11) * within(c.y, 0.76, r.z > 0.0 ? 0.92 : 0.98));
  if (hit < 0.5) return;
  float n = fract(sin(dot(floor(r.xy / CELL) + floor(r.z * 8.0), vec2(12.9898, 78.233))) * 43758.5453);
  base = base * (0.6 + 0.75 * n);
}
void deep(float d, float k, inout vec3 base) { float aa = max(fwidth(d), 1e-4); base *= mix(vec3(1.0), vec3(0.6, 0.53, 0.55), k * (1.0 - smoothstep(-aa, aa, d))); }
// What the cloth is (figure.js FIG_FABRIC), painted the comic's way: flat tones with hard edges and
// ink lines, every fine pattern fading out before it would turn to grey. r is the rest position in
// metres; u runs round the body without a seam, so a pattern wraps rather than streaks at the sides.
float fineK(float t) { return 1.0 - smoothstep(0.25, 0.5, fwidth(t)); }
// Paint over the fabric (after fabricPaint): a low-cut neckline's skin and the underwear's seams and straps
float paintOver(int s, int piece, vec3 r, vec3 sk, inout vec3 base) {
  float ink = 0.0, W = 0.0019, hem = uCutY.x, front = step(0.0, r.z);
  int fk = int(uCutF.x + 0.5);
  // a low-cut neckline: skin down the front to its depth, a V or a scoop, its edge inked
  if (s == ${FIG_SLOT.top} && piece == ${FIG_PIECE.torso} && uNeck.x > 0.0 && r.z > 0.0) {
    float top = 1.452, t = clamp((top - r.y) / uNeck.x, 0.0, 1.0);
    float hw = uNeck.z > 0.5 ? uNeck.y * sqrt(max(0.0, 1.0 - t * t)) : uNeck.y * (1.0 - t);
    float e = abs(r.x) - hw, ae = max(fwidth(r.x), 1e-4);
    float inside = (1.0 - smoothstep(-ae, ae, e)) * step(top - uNeck.x, r.y) * step(r.y, top + 0.02);
    base = mix(base, sk, inside);
    ink = max(ink, inkL(abs(r.x) - hw, W) * within(r.y, top - uNeck.x, top));
    // the cleavage: where the two lobes meet, a line up the middle and a curve under each lobe's inner edge, longer
    // and darker with a bigger bust, shadowed either side; only where the neckline shows skin
    float b = uNeck.w, yc = 1.285 - 0.03 * b, len = 0.02 + 0.05 * b;
    float cl = within(r.y, yc - 0.01, yc + len) * inside;
    base = mix(base, base * 0.72, cl * (1.0 - smoothstep(0.0, 0.012 + 0.01 * b, abs(r.x))) * (0.4 + 0.5 * b));
    ink = max(ink, cl * inkL(abs(r.x), W * 0.8));
    float lobe = length(vec2((abs(r.x) - 0.055) / (1.0 + b), (r.y - yc) * 1.4)) - (0.05 + 0.02 * b);
    ink = max(ink, inside * (0.3 + 0.6 * b) * inkL(lobe, W * 0.6) * step(r.y, yc + 0.01) * step(abs(r.x), 0.06));
  }
  // a slit up one leg: skin from the hem to its top, widest at the hem, its edges inked
  if (s == ${FIG_SLOT.top} && piece == ${FIG_PIECE.torso} && uSlit.w > 0.5 && r.z > -0.01 && r.y < uSlit.x) {
    float t = clamp((uSlit.x - r.y) / max(0.05, uSlit.x - hem), 0.0, 1.0), hw = uSlit.y * sqrt(t);
    float e = abs(r.x - uSlit.z) - hw, ae = max(fwidth(r.x), 1e-4);
    base = mix(base, sk, 1.0 - smoothstep(-ae, ae, e));
    ink = max(ink, inkL(e, W) * step(r.y, uSlit.x));
  }
  if (s == ${FIG_SLOT.top} && piece == ${FIG_PIECE.torso}) {
      if (fk == 10) {
        // underwear of the future: a lit seam in the shirt's colour down each side of the front, round the hem
        // and under the bust, each inked either side so it reads as a flat comic glow
        vec3 neon = min(vec3(1.0), uCol[${FIG_SLOT.shirt}] * 1.7 + 0.12);
        float sd = front * abs(abs(r.x) - 0.062 - 0.18 * max(0.0, 1.24 - r.y)) + (1.0 - front) * 9.0;
        float hd = abs(r.y - (hem + 0.012));
        float bd = hem < 1.22 ? abs(r.y - 1.255) + 9.0 * step(0.0, -front) : 9.0;
        float d = min(min(sd, hd), bd), ad = max(fwidth(d), 1e-4);
        base = mix(base, neon, 1.0 - smoothstep(0.0011, 0.0011 + ad, d));
        ink = max(ink, inkL(d - 0.0024, W * 0.55));
      } else if (fk == 12) {
        // holographic film: flat bands of hue running up the body, the shirt's colour among them, inked between
        float hb = floor(r.y * 40.0 + r.x * 18.0), hq = fract(r.y * 40.0 + r.x * 18.0);
        vec3 hue = 0.55 + 0.45 * cos(6.2832 * (hb * 0.11 + vec3(0.0, 0.33, 0.67)));
        base = mix(base, mix(hue, uCol[${FIG_SLOT.shirt}], 0.3), 0.75);
        ink = max(ink, 0.25 * inkL(min(hq, 1.0 - hq) * 0.025, W * 0.4));
      } else if (fk == 13 || fk == 15) {
        // a hex mesh: sheer cells showing the skin, their walls lit in the shirt's colour
        vec2 q = vec2(atan(r.x, r.z) * 0.13, r.y) / 0.012;
        vec2 a = mod(q, vec2(1.732, 3.0)) - vec2(0.866, 1.5), b = mod(q - vec2(0.866, 1.5), vec2(1.732, 3.0)) - vec2(0.866, 1.5);
        vec2 g = dot(a, a) < dot(b, b) ? a : b; g = abs(g);
        float wall = 0.866 - max(g.x, dot(g, vec2(0.5, 0.866)));
        vec3 neon = min(vec3(1.0), uCol[${FIG_SLOT.shirt}] * 1.6 + 0.1);
        if (fk == 13) {
          base = mix(mix(base, sk, 0.45), neon, 1.0 - smoothstep(0.06, 0.12, wall));
          ink = max(ink, 0.35 * (1.0 - smoothstep(0.0, 0.05, wall)));
        } else {
          // the cutout: windows at each side of the waist, edged in lit piping
          float wy = (r.y - 1.13) / 0.075, wx = (abs(r.x) - 0.1) / 0.05;
          float win = length(vec2(wx, wy)) - 1.0, aw = max(fwidth(win), 1e-4);
          base = mix(base, sk, 1.0 - smoothstep(-aw, aw, win));
          base = mix(base, neon, 1.0 - smoothstep(0.06, 0.06 + aw, abs(win)));
          ink = max(ink, inkL(abs(win) - 0.1, W * 0.6 / 0.05));
        }
      } else if (fk == 14) {
        // lace: a scalloped band at the hem and round the neckline, the skin through its holes, inked
        float band = 1.0 - smoothstep(0.035, 0.04, r.y - hem);
        float sc = abs(r.y - hem - 0.006 * abs(sin(atan(r.x, r.z) * 18.0)));
        float holes = step(0.55, vn3(r * 520.0)) * band;
        base = mix(base, sk, holes * 0.8);
        ink = max(ink, band * inkL(sc, W * 0.6));
        ink = max(ink, inkL(r.y - hem - 0.04, W * 0.5) * step(-0.5, 0.0));
      } else if (fk == 11) {
        // the strap wrap: pale bands round the body with skin between, over the chest and below the waist only,
        // each band inked; two braces over the shoulders in the shirt's colour
        float y = r.y, band = fract(y / 0.034), gap = (y < 1.36 && y > 1.06) ? step(0.78, band) : 0.0;
        gap = max(gap, step(1.08, y) * step(y, 1.2));
        base = mix(base, sk, gap);
        ink = max(ink, step(1.06, y) * step(y, 1.36) * inkL(min(band, abs(band - 0.78)) * 0.034, W * 0.7));
        float bx = abs(abs(r.x) - 0.075), ab = max(fwidth(bx), 1e-4), brace = (1.0 - smoothstep(0.011, 0.011 + ab, bx)) * step(0.98, y);
        base = mix(base, min(vec3(1.0), uCol[${FIG_SLOT.shirt}] * 1.5 + 0.1), brace);
        ink = max(ink, inkL(bx - 0.011, W * 0.7) * step(0.98, y));
      }
  }
  return ink;
}
// ink strokes along a coordinate, one a unit: their half-width from a to b, gone where they'd be finer than a pixel
float strokes(float h, float a, float b, float f0, float f1) { return (1.0 - smoothstep(a, b, abs(fract(h) - 0.5))) * (1.0 - smoothstep(f0, f1, fwidth(h))); }
float fabricPaint(int s, vec3 r, inout vec3 base, inout float mat) {
  int fb = int(uFab[s] + 0.5);
  if (fb == 0 || (s == ${FIG_SLOT.top} && openBand(r))) return 0.0;
  float ink = 0.0, u = r.x + r.z;
  vec3 alt = uCol[${FIG_SLOT.shirt}];
  if (fb == 1) {
    // denim: the twill on the diagonal and the indigo fading in vertical streaks
    float t = (r.y + u) / 0.006;
    ink = 0.15 * fineK(t) * inkL((fract(t) - 0.5) * 0.006, 0.0006);
    base *= 0.88 + 0.26 * vn3(r * vec3(40.0, 5.0, 40.0));
  } else if (fb == 2) {
    // canvas / duck: a coarse plain weave and the slubs in it
    float a = u / 0.0045, b = r.y / 0.0045, k = fineK(a) * fineK(b);
    ink = 0.18 * k * max(inkL((fract(a) - 0.5) * 0.0045, 0.0005), inkL((fract(b) - 0.5) * 0.0045, 0.0005));
    base *= 0.9 + 0.18 * vn3(r * 140.0);
  } else if (fb == 3) {
    // leather: crackle where it creases, the edges of the cracks scuffed pale
    float c = vn3(r * 48.0), c2 = vn3(r * 110.0 + 7.0);
    // (faint: at full strength the cracks drew a map's contour lines over every boot)
    ink = max(0.16 * inkL(c - 0.5, 0.0), 0.08 * fineK(r.y * 110.0) * inkL(c2 - 0.5, 0.0));
    base = mix(base, base * 1.45 + 0.015, 0.35 * smoothstep(0.66, 0.74, vn3(r * 30.0 + 3.0)));
    base *= 0.9 + 0.15 * c;
  } else if (fb == 4) {
    // knit: columns of V stitches, ribbed
    float col = u / 0.006, row = r.y / 0.007, k = fineK(col) * fineK(row);
    float v = fract(row + abs(fract(col) - 0.5));
    ink = k * max(0.2 * inkL((v - 0.5) * 0.007, 0.0007), 0.14 * inkL((fract(col) - 0.5) * 0.006, 0.0005));
    base *= 0.92 + 0.1 * (1.0 - abs(fract(col) - 0.5) * 2.0);
  } else if (fb == 5) {
    // corduroy: wales down the garment, each lit along its crown
    float w = u / 0.005, k = fineK(w);
    base *= mix(1.0, 0.8 + 0.34 * (1.0 - abs(fract(w) - 0.5) * 2.0), k);
    ink = 0.5 * k * inkL(fract(w) * 0.005 - 0.0, 0.0005);
  } else if (fb == 6) {
    // quilted nylon: channels stitched across, each puffed, a hard band of sheen along its top
    float p = fract(r.y / 0.06);
    base *= 0.78 + 0.32 * sin(p * 3.14159);
    base += base * 0.5 * within(p, 0.58, 0.68);
    ink = 0.8 * inkL((fract(r.y / 0.06 + 0.5) - 0.5) * 0.06, 0.0011);
  } else if (fb == 7) {
    // plaid: two bands each way in the shirt's colour, darker where they cross, a pin stripe through
    float a = fract(u / 0.07), b = fract(r.y / 0.07);
    float sa = step(a, 0.26), sb = step(b, 0.26);
    base = mix(base, alt * 0.85, 0.55 * max(sa, sb));
    base = mix(base, base * 0.55, sa * sb);
    ink = 0.55 * max(inkL((a - 0.62) * 0.07, 0.0006), inkL((b - 0.62) * 0.07, 0.0006));
  } else if (fb == 8) {
    // camo: three flat tones in blots, inked round
    float a = vn3(r * 13.0), b = vn3(r * 13.0 + 17.3);
    vec3 dark = base * vec3(0.5, 0.56, 0.48), light = base * 1.35 + vec3(0.02, 0.025, 0.0);
    base = a > 0.6 ? dark : (b > 0.62 ? light : base);
    ink = 0.6 * max(inkL(a - 0.6, 0.0), inkL(b - 0.62, 0.0) * step(a, 0.6));
  } else if (fb == 9) {
    // rubber / PVC: no grain at all, a shade deeper; the light makes it (MAT.GLOSS)
    base *= 0.82;
  } else if (fb == 10) {
    // rag: square patches of other cloth, stitched on in dashes, and the grime over everything
    vec2 g = vec2(u, r.y) / 0.085, id = floor(g), f = fract(g);
    float h = hh(id.x * 13.1 + id.y * 71.7);
    if (h < 0.22) {
      vec2 e = abs(f - 0.5);
      float inside = step(max(e.x, e.y), 0.36);
      // a patch is half its own cloth, so a pale shirt doesn't put white squares on dark trousers
      base = mix(base, h < 0.11 ? mix(base, alt, 0.22) : base * 1.4 + 0.02, inside);
      float edge = inkL((max(e.x, e.y) - 0.36) * 0.085, 0.0007);
      ink = 0.8 * edge * step(0.5, fract((f.x + f.y) * 9.0));
    }
    base *= 0.82 + 0.24 * vn3(r * 22.0);
  }
  return ink;
}
// ── Mutations (figure.js MUTATION_LOOK) ──
// The growths' own paint by piece, then what a mutation does to bare skin (uMut's bits, MUT_PAINT), then
// the coat torn where something grew out through its back. 'glow' is light the skin gives off itself.
float hex(vec2 p) { p = abs(p); return max(dot(p, vec2(0.866, 0.5)), p.y); }
// What a hand holds (figure.js propMesh), by piece; uv is [round, along]. A cigarette: a cyan filter
// with its band, white paper, and a lit end that glows. A tumbler: the whisky seen through the glass up to the
// fill line, clear glass above with a rim of ink, a hard sheen down one side; the whisky's surface; the ice.
float propPaint(int s, int piece, vec2 uv, inout vec3 base, inout float mat, inout vec3 glow) {
  if (s != ${FIG_SLOT.horn} || piece < ${FIG_PIECE.cig}) return 0.0;
  float ink = 0.0, v = uv.y;
  if (piece == ${FIG_PIECE.cig}) {
    base = v < 0.3 ? vec3(0.08, 0.74, 0.8) * (0.9 + 0.2 * step(0.5, fract(uv.x * 10.0 + v * 6.0))) : vec3(0.95, 0.94, 0.9);
    ink = max(inkL(v - 0.3, 0.012), inkL(v - 0.27, 0.006) * 0.5);
    float lit = smoothstep(0.955, 0.985, v);
    base = mix(base, vec3(0.25, 0.22, 0.2), smoothstep(0.93, 0.96, v) * (1.0 - lit));
    base = mix(base, vec3(1.0, 0.42, 0.08), lit);
    glow += vec3(1.0, 0.38, 0.06) * 0.8 * lit;
    mat = 1.0;   // MAT.CLOTH
  } else if (piece == ${FIG_PIECE.glass}) {
    float fill = ${(0.052 / 0.085).toFixed(4)}, below = 1.0 - smoothstep(fill - 0.01, fill + 0.01, v);
    vec3 whisky = mix(vec3(0.2, 0.065, 0.008), vec3(0.42, 0.16, 0.025), smoothstep(0.1, 0.9, abs(fract(uv.x + 0.15) - 0.5) * 2.0));
    vec3 glass = vec3(0.72, 0.8, 0.82) * (0.85 + 0.15 * abs(fract(uv.x) - 0.5) * 2.0);
    base = mix(glass, whisky, below);
    // the heavy base reads darker, and a sheen of light runs up one side
    base *= mix(1.0, 0.7, 1.0 - smoothstep(0.04, 0.09, v));
    base = mix(base, vec3(1.0), 0.7 * (1.0 - smoothstep(0.015, 0.035, abs(fract(uv.x + 0.1) - 0.5) - 0.18)) * step(0.12, v));
    ink = max(inkL(v - 0.995, 0.02), 0.5 * inkL(v - fill, 0.012));
    mat = 4.0;   // MAT.GLOSS
  } else if (piece == ${FIG_PIECE.liquid}) {
    base = vec3(0.3, 0.11, 0.015) * (0.9 + 0.2 * step(0.6, fract(uv.x * 3.0)));
    mat = 4.0;   // MAT.GLOSS
  } else if (piece == ${FIG_PIECE.ice}) {
    base = vec3(0.86, 0.94, 0.98);
    mat = 4.0;   // MAT.GLOSS
  } else if (piece == ${FIG_PIECE.slungMetal}) {
    // a strapped-on weapon's bare metal (figure.js slungMesh): brushed aluminium, a hard streak of light down it
    base = vec3(0.7, 0.72, 0.74) * (0.88 + 0.12 * hh(floor(v * 90.0)));
    base = mix(base, vec3(0.97), 0.75 * (1.0 - smoothstep(0.02, 0.05, abs(fract(uv.x + 0.12) - 0.5) - 0.2)));
    mat = 4.0;   // MAT.GLOSS
  } else if (piece == ${FIG_PIECE.slungGrip}) {
    // the grip's wrap of dark tape, its turns inked
    base = vec3(0.07, 0.065, 0.06);
    ink = 0.6 * inkL(fract(v * 40.0 + uv.x) - 0.5, 0.04);
    mat = 1.0;   // MAT.CLOTH
  } else if (piece == ${FIG_PIECE.slungDark}) {
    // blued steel, or a scabbard's dark leather
    base = vec3(0.16, 0.17, 0.19);
    base = mix(base, vec3(0.55, 0.58, 0.62), 0.5 * (1.0 - smoothstep(0.02, 0.05, abs(fract(uv.x + 0.12) - 0.5) - 0.2)));
    mat = 4.0;   // MAT.GLOSS
  }
  return ink;
}

// ── Tattoos (client/shared/morphex-catalog.js) ──
// Flat ink on bare skin, laid out in the rest pose (vRest, metres): cheek, forehead, neck, the arms, the
// knuckles, the chest. One design a place, one ink for all of them; a neon ink gives off a little light.
float tatOf(int place) { return float((uTat >> (place * 3)) & 7); }
float tatBars(float x, float y0, float y1, float y, float k) {
  float on = step(0.45, hh(floor(x * k)));
  return on * step(y0, y) * step(y, y1) * step(0.25, fract(x * k));
}
// a flash design's ink at uv (0..1 across its cell, v down), 0 off the cell. The piece under the needle (uTatWork) is
// inked only as far down as she's got, and the skin round all of it is red (tatRed, read by tatPaint)
float tatRed = 0.0;
float tatArtAt(int place, vec2 uv) {
  int c = (uTatArt >> (place * 5)) & 31;
  if (c == 0 || uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return 0.0;
  c -= 1;
  vec2 cell = vec2(float(c - (c / ${TAT_COLS}) * ${TAT_COLS}), float(c / ${TAT_COLS}));
  vec2 tc = (cell + clamp(uv, 0.004, 0.996)) / vec2(${TAT_COLS}.0, ${TAT_ROWS}.0);
  float a = texture(uTatTex, tc).a;
  if (float(place) == uTatWork.x) {
    if (uTatWork.y >= 0.0) a *= 1.0 - smoothstep(uTatWork.y - 0.015, uTatWork.y + 0.01, uv.y);
    tatRed = max(tatRed, smoothstep(0.02, 0.2, textureLod(uTatTex, tc, 4.0).a) * step(uv.y, max(uTatWork.y, 0.0) + 0.04));
  }
  return a;
}
float tatPaint(int s, vec3 r, inout vec3 base, inout vec3 glow) {
  if (uTat == 0 && uTatArt == 0) return 0.0;
  bool face = s == ${FIG_SLOT.face}, neck = s == ${FIG_SLOT.neck}, skin = s == ${FIG_SLOT.skin};
  if (!face && !neck && !skin) return 0.0;
  float m = 0.0;
  if (face && r.z > 0.03) {
    float c = tatOf(0);
    if (c == 1.0) { vec2 q = (r.xy - vec2(-0.036, 1.609)) / 0.0085; q.x *= 1.0 + 2.2 * max(q.y, 0.0); m = max(m, 1.0 - smoothstep(0.85, 1.0, length(q))); }
    else if (c == 2.0) { float d = abs(length(r.xy - vec2(0.072, 1.6)) - 0.032); m = max(m, (1.0 - smoothstep(0.0012, 0.0022, d)) * step(0.02, r.x) * step(1.58, r.y) * step(r.y, 1.625)); }
    else if (c == 3.0) m = max(m, tatBars(r.x, 1.596, 1.61, r.y, 700.0) * step(0.022, r.x) * step(r.x, 0.05));
    float b = tatOf(1);
    if (b == 1.0) m = max(m, max(step(abs(r.x), 0.0024) * step(abs(r.y - 1.694), 0.011), step(abs(r.x), 0.009) * step(abs(r.y - 1.698), 0.0024)));
    else if (b == 2.0) { vec2 q = (r.xy - vec2(0.0, 1.694)) / vec2(0.016, 0.0075); float d = abs(length(q) - 1.0); m = max(m, max(1.0 - smoothstep(0.1, 0.22, d), 1.0 - smoothstep(0.3, 0.42, length(q)))); }
    else if (b == 3.0) m = max(m, tatBars(r.x + 0.03, 1.696, 1.71, r.y, 650.0) * step(abs(r.x), 0.022));
  }
  if (neck || (skin && r.y > 1.44 && abs(r.x) < 0.08)) {
    float n = tatOf(2), ang = atan(r.x, r.z + 0.01);
    if (n == 1.0) m = max(m, tatBars(ang * 0.05, 1.47, 1.515, r.y, 900.0) * step(0.7, ang) * step(ang, 1.5));
    else if (n == 2.0) { float zig = 0.004 * abs(fract(ang * 3.0) - 0.5); m = max(m, step(abs(r.y - 1.49 - zig), 0.003)); }
    else if (n == 3.0 && r.z > 0.0) { vec2 q = vec2(r.x, r.y - 1.46); float rr = length(q), a = atan(q.x, q.y); m = max(m, (max(step(abs(fract(rr * 55.0) - 0.5), 0.07), step(abs(fract(a * 1.6) - 0.5), 0.04)) * step(rr, 0.05))); }
  }
  if (skin && abs(r.x) > 0.15 && r.y > 0.94 && r.y < 1.36) {
    float a = tatOf(r.x > 0.0 ? 3 : 4), aa = atan(r.z + 0.01, abs(r.x) - 0.2);
    if (a == 1.0) m = max(m, smoothstep(0.55, 0.62, sin(aa * 2.0 + r.y * 38.0 + 2.0 * sin(r.y * 22.0))) * step(1.05, r.y) * step(r.y, 1.32));
    else if (a == 2.0) m = max(m, max(step(abs(r.y - 1.0), 0.008), step(abs(r.y - 1.035), 0.004)));
    else if (a == 3.0) { vec2 c = fract(vec2(aa * 3.0, r.y * 60.0)); float on = step(0.4, hh(floor(aa * 3.0) * 13.0 + floor(r.y * 60.0))); m = max(m, on * max(step(c.x, 0.06), step(c.y, 0.06)) * step(0.96, r.y) * step(r.y, 1.3)); }
  }
  if (skin && abs(r.x) > 0.15 && handY(r) > 0.79 && handY(r) < 0.84 && tatOf(5) > 0.0) {
    float h = tatOf(5), hy = handY(r);
    if (h == 1.0) { vec2 q = fract(vec2(r.z * 70.0, hy * 70.0)) - 0.5; m = max(m, step(length(q), 0.22)); }
    else m = max(m, step(abs(hy - 0.815), 0.004));
  }
  if (skin && abs(r.x) < 0.15 && r.y > 1.2 && r.y < 1.42 && r.z > 0.0) {
    float c = tatOf(6);
    if (c == 1.0) { float wing = step(abs(r.y - (1.335 + 0.28 * abs(r.x) - 0.6 * r.x * r.x)), 0.006 + 0.01 * (0.11 - abs(r.x))) * step(abs(r.x), 0.11); m = max(m, max(wing, step(length(r.xy - vec2(0.0, 1.305)), 0.014))); }
    else if (c == 2.0) { vec2 g = fract(r.xy * 60.0); float on = step(0.45, hh(floor(r.x * 60.0) * 7.0 + floor(r.y * 60.0))); m = max(m, on * max(step(g.x, 0.07), step(g.y, 0.07)) * step(abs(r.x), 0.1) * step(1.25, r.y) * step(r.y, 1.38)); }
    else if (c == 3.0) m = max(m, step(abs(r.y - 1.37), 0.006) * step(abs(r.x), 0.085) * step(0.35, hh(floor(r.x * 400.0))));
  }
  if (uTatArt != 0) {
    // the upper arms: wrapped round the arm, centred toward the front of its outside, read from outside the arm
    if (skin && abs(r.x) > 0.15 && r.y > 0.94 && r.y < 1.38) {
      vec2 q = vec2(abs(r.x) - 0.2, r.z);
      if (length(q) < 0.075) {
      float aa = atan(q.y, q.x), arc = (aa - 0.6) * max(length(q), 0.03);
      m = max(m, tatArtAt(r.x > 0.0 ? 1 : 0, vec2(0.5 + (r.x > 0.0 ? -arc : arc) / 0.26, (1.33 - r.y) / 0.28))); }
    }
    if (skin && abs(r.x) < 0.16) {
      if (r.z > 0.0) m = max(m, tatArtAt(2, vec2(0.5 + r.x / 0.26, (1.44 - r.y) / 0.26)));
      else m = max(m, tatArtAt(3, vec2(0.5 - r.x / 0.32, (1.46 - r.y) / 0.32)));
    }
    // the side of the neck, on the right
    if (neck || (skin && r.y > 1.44 && abs(r.x) < 0.08)) {
      float a = atan(r.x, r.z + 0.01), arc = (a - 1.0) * max(length(r.xz), 0.03);
      m = max(m, tatArtAt(4, vec2(0.5 - arc / 0.1, (1.56 - r.y) / 0.1)));
    }
  }
  // fresh work: the skin round a piece just inked is raw, and a piece just finished stays pink a moment
  if (uTatWork.z > 0.0 && tatRed > 0.0) base = mix(base, base * vec3(1.22, 0.78, 0.74), tatRed * uTatWork.z * 0.6);
  if (m <= 0.0) return 0.0;
  base = mix(base, uTatC * (0.85 + 0.15 * vn3(r * 400.0)), m * 0.92);
  if (max(uTatC.r, max(uTatC.g, uTatC.b)) > 0.4) glow += uTatC * m * 0.55;
  return 0.0;
}
float mutPaint(int s, int piece, vec3 r, vec2 uv, inout vec3 base, inout float mat, inout vec3 glow) {
  // Drawn as a comic draws a costume, not a wound: clean shapes, flat tones, one accent colour per
  // person (uMutC) tying every change on them together, and nothing wet or raw.
  float ink = 0.0;
  bool flesh = s == ${FIG_SLOT.skin} || s == ${FIG_SLOT.face} || s == ${FIG_SLOT.ear} || s == ${FIG_SLOT.neck};
  vec3 acc = uMutC, accD = uMutC * 0.35, accL = mix(uMutC, vec3(1.0), 0.45);
  float ang = atan(r.x, r.z);
  if (piece == ${FIG_PIECE.eye3}) {
    // a third eye: the accent for an iris, a clean round pupil and a glint
    vec2 q = (r.xy - vec2(0.0, 1.682)) / vec2(0.015, 0.012);
    float d = length(q);
    base = mix(vec3(0.9, 0.88, 0.82), acc, 1.0 - smoothstep(0.52, 0.56, d));
    base = mix(base, vec3(0.01), 1.0 - smoothstep(0.2, 0.24, d));
    base = mix(base, vec3(1.0), 1.0 - smoothstep(0.08, 0.11, length(q - vec2(-0.18, 0.2))));
    ink = max(inkL(d - 0.54, 0.0) * 0.5, inkL(d - 0.95, 0.0));
    mat = 4.0;
  } else if (piece == ${FIG_PIECE.compound}) {
    // compound eyes: a lens of the accent, its facets drawn faintly, one big glint
    vec2 c = vec2(sign(r.x) * 0.031, 1.6418), q = (r.xy - c) / 0.0048;
    vec2 g = vec2(q.x / 1.732, q.y), a = mod(g, 2.0) - 1.0, b = mod(g + 1.0, 2.0) - 1.0;
    vec2 f = dot(a, a) < dot(b, b) ? a : b;
    float hx = hex(vec2(f.x * 1.732, f.y)), e = length((r.xy - c) / vec2(0.026, 0.021));
    base = mix(accD, acc, smoothstep(1.0, 0.2, e));
    base = mix(base, vec3(1.0), 1.0 - smoothstep(0.12, 0.17, length((r.xy - c) / vec2(0.026, 0.021) - vec2(-0.35 * sign(r.x), 0.4))));
    ink = 0.3 * fineK(q.x) * inkL(hx - 0.95, 0.0);
    mat = 4.0;
  } else if (piece == ${FIG_PIECE.wing}) {
    // a wing's membrane in the accent, shading toward its edge, with fanned ribs
    base = mix(acc, accD, smoothstep(0.2, 1.0, uv.y));
    float rib = abs(fract(uv.x * 4.0) - 0.5);
    ink = max(0.5 * inkL(rib * 0.04, 0.0007), inkL(uv.y - 1.0, 0.0));
    base = mix(base, accL, 0.35 * (1.0 - smoothstep(0.0, 0.12, rib)));
  } else if (piece == ${FIG_PIECE.spider}) {
    // lacquered legs: the accent gone dark, a lighter band at each joint, a hard glint
    float seg = fract(uv.x * 2.0);
    base = mix(accD * 0.8, acc * 0.8, 1.0 - smoothstep(0.0, 0.12, min(seg, 1.0 - seg)));
    mat = 4.0;
  } else if (piece == ${FIG_PIECE.tentacle}) {
    // tentacles: the skin's own colour on top, the accent underneath, round suckers in a neat row
    float under = 1.0 - smoothstep(0.14, 0.2, abs(uv.y - 0.5));
    base = mix(base * 0.95, accL, under);
    float cell = fract(uv.x * 14.0) - 0.5, d = length(vec2(cell * 0.07, (uv.y - 0.5) * 0.12));
    float sk = under * (1.0 - smoothstep(0.85, 1.0, uv.x));
    base = mix(base, acc, sk * (1.0 - smoothstep(0.007, 0.009, d)));
    ink = 0.6 * sk * inkL(d - 0.009, 0.0);
    mat = 5.0;
  } else if (piece == ${FIG_PIECE.tail}) {
    // a tail in bands of the accent, like a cat's
    float band = step(0.62, fract(uv.x * 7.0));
    base = mix(base, mix(base, acc, 0.75), band);
    ink = 0.4 * inkL((fract(uv.x * 7.0) - 0.62) * 0.02, 0.0004);
  } else if (piece == ${FIG_PIECE.plate}) {
    // carapace: a beetle's shell in the accent, darkened, lit with one hard glint
    base = mix(accD, acc * 0.7, 0.3 + 0.4 * smoothstep(-0.02, 0.02, r.z + 0.12));
    mat = 4.0;
  } else if (piece == ${FIG_PIECE.earbig}) {
    // a bat's ear: the inside a deeper, warmer tone with ridges across it, the rim inked
    float inner = (1.0 - smoothstep(0.28, 0.42, abs(uv.x - 0.5))) * (1.0 - smoothstep(0.6, 0.95, uv.y));
    base = mix(base, base * vec3(0.78, 0.6, 0.6), inner);
    ink = max(0.45 * inner * inkL((fract(uv.y * 6.0) - 0.5) * 0.02, 0.0005) * step(0.15, uv.y), inkL(abs(uv.x - 0.5) - 0.5, 0.0));
    mat = 5.0;
  } else if (piece == ${FIG_PIECE.blade}) {
    base = mix(base * 1.1, accL, 0.2);
    mat = 3.0;
  } else if (piece >= ${FIG_PIECE.vine} && piece <= ${FIG_PIECE.pistil}) {
    // living thorn (figure-vine.js): near-black stems with a green in them, dark leaves, dark red flowers
    float n = vn3(r * 150.0);
    if (piece == ${FIG_PIECE.vine}) { base = mix(vec3(0.040, 0.032, 0.022), vec3(0.092, 0.086, 0.044), n); mat = 1.0; }
    else if (piece == ${FIG_PIECE.leaf}) { base = mix(vec3(0.045, 0.095, 0.040), vec3(0.085, 0.150, 0.055), n); mat = 1.0; }
    else if (piece == ${FIG_PIECE.petal}) { base = mix(vec3(0.20, 0.006, 0.014), vec3(0.40, 0.016, 0.026), n); mat = 1.0; }
    else { base = vec3(0.62, 0.36, 0.08); mat = 1.0; }
  }
  if (flesh && (uMut & 16384) != 0) {
    // one colour over all the skin, keeping its light and dark: blue, red, violet, as the comics colour them
    float lum = dot(base, vec3(0.3, 0.55, 0.15));
    base = mix(base, acc * (0.45 + 2.2 * lum), 0.88);
  }
  if (flesh && (uMut & (4096 | 8192)) != 0) {
    // thick hide: pebbled, creased round the limbs and the neck, a little greyed; in patches unless it's all of it
    float mask = (uMut & 8192) != 0 ? 1.0 : smoothstep(0.42, 0.5, vn3(r * 6.0 + 4.0));
    vec3 pp = r * 110.0, ip = floor(pp); float f1 = 9.0, f2 = 9.0;
    for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec3 cc = ip + vec3(x, y, z); vec3 o = cc + vec3(h3(cc), h3(cc + 7.1), h3(cc + 13.3)); float d = length(pp - o);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
    }
    float k = mask * fineK(pp.y * 0.3);
    base = mix(base, base * vec3(0.86, 0.85, 0.84) * (0.9 + 0.2 * smoothstep(0.0, 0.5, f2 - f1)), mask);
    ink = max(ink, 0.35 * k * (1.0 - smoothstep(0.0, 0.08, f2 - f1)));
    float fold = (fract(r.y / 0.032 + 0.25 * sin(ang * 2.0)) - 0.5) * 0.032;
    ink = max(ink, 0.55 * mask * inkL(fold, 0.0006) * step(0.55, vn3(vec3(r.x * 3.0, floor(r.y / 0.032), r.z * 3.0))));
  }
  if (s == ${FIG_SLOT.eye} && (uMut & 32768) != 0) {
    // solid eyes, no iris: a flat yellow with a hard glint
    base = vec3(1.0, 0.68, 0.06);
    mat = 4.0;
  }
  if (flesh && uMut != 0) {
    if ((uMut & 3) != 0) {
      // scales: neat rounded rows, the accent laid into them, all over or in a band down the limbs
      float mask = (uMut & 2) != 0 ? 1.0 : smoothstep(0.55, 0.6, 0.5 + 0.5 * sin(ang * 2.0 + r.y * 6.0));
      float u = (r.x + r.z) / 0.017, row = r.y / 0.012;
      vec2 f = vec2(fract(u + mod(floor(row), 2.0) * 0.5), fract(row));
      float d = length((f - vec2(0.5, 1.0)) * vec2(1.0, 1.35)), k = fineK(u) * fineK(row) * mask;
      base = mix(base, mix(base, acc, 0.45) * (0.85 + 0.25 * step(0.55, f.y)), k);
      ink = max(ink, 0.55 * k * inkL((d - 0.6) * 0.012, 0.0006));
    }
    if ((uMut & 4) != 0) {
      // mottling as markings: clean round rosettes, the accent in the middle of each
      vec3 cl = floor(r / 0.045), fp = (fract(r / 0.045) - 0.5) * 0.045;
      float h = hh(dot(cl, vec3(7.0, 31.0, 113.0)));
      vec2 o = vec2(hh(h * 9.1), hh(h * 3.7)) * 0.012 - 0.006;
      float d = length(fp.xy - o + fp.z * 0.3);
      float on = step(h, 0.55);
      base = mix(base, mix(base, acc, 0.5), on * (1.0 - smoothstep(0.007, 0.0085, d)));
      ink = max(ink, on * 0.7 * inkL(d - 0.011, 0.0011));
    }
    if ((uMut & 128) != 0) {
      // chameleon: the skin shifting through bands of the accent, as a comic would colour it
      float t = 0.5 + 0.5 * sin(r.y * 22.0 + ang * 1.5);
      base = mix(base, mix(acc, accL, t), 0.38 * (s == ${FIG_SLOT.face} ? 0.6 : 1.0));
      ink = max(ink, 0.3 * inkL((fract(r.y * 22.0 / 6.2832 + ang * 1.5 / 6.2832) - 0.25) * 0.05, 0.0004));
    }
    if ((uMut & 8) != 0) {
      // freckles: a dusting across the nose and shoulders, small and even
      vec3 cl = floor(r / 0.007), fp = fract(r / 0.007) - 0.5;
      float h = hh(dot(cl, vec3(1.0, 57.0, 113.0))), zone = s == ${FIG_SLOT.face} ? 1.0 - smoothstep(0.035, 0.06, length(vec2(r.x, r.y - 1.6))) : smoothstep(1.3, 1.4, r.y);
      base = mix(base, base * vec3(0.7, 0.55, 0.45), zone * step(h, 0.3) * (1.0 - smoothstep(0.2, 0.28, length(fp))) * fineK(r.y / 0.007));
    }
    if ((uMut & 16) != 0) {
      // weeping sores, drawn as a pattern of small glowing pores in the accent
      vec3 cl = floor(r / 0.035), fp = (fract(r / 0.035) - 0.5) * 0.035;
      if (hh(dot(cl, vec3(3.1, 71.0, 17.0))) < 0.3) {
        float d = length(fp);
        float core = 1.0 - smoothstep(0.003, 0.004, d);
        base = mix(base, accL, core);
        glow += acc * 0.35 * core;
        ink = max(ink, 0.5 * inkL(d - 0.0055, 0.0004));
      }
    }
    if ((uMut & (32 | 2048)) != 0) {
      // veins as flowing lines down the body, like a tattoo; charged, they glow
      float w = r.y * 26.0 + sin(ang * 3.0 + r.y * 9.0) * 1.4, v = abs(fract(w / 6.2832 * 2.0) - 0.5);
      float l = (1.0 - smoothstep(0.03, 0.05, v)) * fineK(w);
      if ((uMut & 32) != 0) base = mix(base, mix(base, acc, 0.7), l);
      if ((uMut & 2048) != 0) { base = mix(base, accL, 0.85 * l); glow += acc * 0.7 * l; }
    }
    if ((uMut & 64) != 0) {
      // scars: a few clean stitched seams across the arms and face, a comic's cross-stitches
      float sy = fract(r.y / 0.16), on = within(sy, 0.48, 0.52) * step(0.6, hh(floor(r.y / 0.16) + 3.0));
      float cross = step(0.5, fract((r.x + r.z) / 0.008));
      ink = max(ink, on * max(0.8, cross));
      base = mix(base, base * 1.15, within(sy, 0.45, 0.55) * step(0.6, hh(floor(r.y / 0.16) + 3.0)));
    }
    if ((uMut & 256) != 0 && r.z > -0.03 && r.y > 1.44 && r.y < 1.52) {
      // gills: three neat curved lines up each side of the neck, the accent between them
      float ax = abs(r.x);
      for (int i = 0; i < 3; i++) {
        float y0 = 1.458 + float(i) * 0.017 + (ax - 0.04) * 0.25, on = within(ax, 0.026, 0.058);
        base = mix(base, mix(base, acc, 0.6), on * within(r.y, y0 - 0.004, y0));
        ink = max(ink, on * inkL(r.y - y0, 0.0006));
      }
    }
    if ((uMut & 512) != 0 && s == ${FIG_SLOT.face} && r.z > 0.03) {
      // a wide grin: the mouth's line carried up into the cheeks, a row of neat white teeth along it
      vec2 q = vec2(abs(r.x), r.y), a = vec2(0.024, 1.566), b = vec2(0.066, 1.594);
      float d = segD(q, a, b), along = clamp(dot(q - a, b - a) / dot(b - a, b - a), 0.0, 1.0);
      float lip = 1.0 - smoothstep(0.0016, 0.0022, d);
      base = mix(base, vec3(0.95, 0.93, 0.86), lip * (1.0 - smoothstep(0.85, 1.0, along)));
      ink = max(ink, max(inkL(d - 0.0022, 0.0005), lip * inkL((fract(along * 7.0) - 0.5) * 0.004, 0.0003)));
    }
  }
  if ((uMut & 1024) != 0 && (s == ${FIG_SLOT.top} || s == ${FIG_SLOT.collar} || s == ${FIG_SLOT.cloak} || s == ${FIG_SLOT.shirt}) && r.z < -0.03) {
    // the coat cut open across the back, its edge hemmed in a neat line
    float e = min(length(vec2(r.x / 0.12, (r.y - 1.27) / 0.15)), length(vec2(r.x / 0.11, (r.y - 0.99) / 0.07)));
    base = mix(base, base * 0.25, step(e, 1.0));
    ink = max(ink, inkL((e - 1.0) * 0.1, 0.0012));
  }
  return ink;
}
// ── a ballplayer's kit ──────────────────────────────────────────────────────────────────────────────
// A cell's uv from its own 0..1, kept a texel or two inside it, as ballplayer-mesh.js inCell does.
vec2 kitIn(vec4 c, vec2 q) { return c.xy + (vec2(0.004, 0.008) + clamp(q, 0.0, 1.0) * vec2(0.992, 0.984)) * c.zw; }
// The jersey cell's rows by the figure's height: Deadball's torso rows (ballplayer-mesh.js TORSO, the collar at the
// cell's top and the tuck at its foot, most of it over the chest), with the figure's joints laid on Deadball's.
float kitJerseyV(float y) {
  // eased 4 cm down over the chest, the collar and the tuck held: the figure's chest is lower under the cloth
  // than the old body's, and the wordmark rode up onto the collarbones
  y += 0.04 * smoothstep(1.06, 1.25, y) * (1.0 - smoothstep(1.38, 1.452, y));
  float v = 1.0;
  v = mix(v, 0.865, clamp((y - 1.06) / 0.06, 0.0, 1.0));
  v = mix(v, 0.741, clamp((y - 1.12) / 0.08, 0.0, 1.0));
  v = mix(v, 0.559, clamp((y - 1.2) / 0.1, 0.0, 1.0));
  v = mix(v, 0.448, clamp((y - 1.3) / 0.05, 0.0, 1.0));
  v = mix(v, 0.332, clamp((y - 1.35) / 0.04, 0.0, 1.0));
  v = mix(v, 0.195, clamp((y - 1.39) / 0.03, 0.0, 1.0));
  return mix(v, 0.0, clamp((y - 1.42) / 0.032, 0.0, 1.0));
}
// The kit's cloth as the base colour, before the folds and ink go on: the jersey round the body (the chest a
// quarter of the way round the cell, the back three quarters), each sleeve round its arm in its half of the
// sleeves' cell (the outside of the arm in the middle), the trousers round each leg (the front at 0, the outside
// seam a quarter on, the knee three quarters down), the socks on the boot's shaft. False for anything else.
bool kitCloth(int s, int piece, vec3 r, inout vec3 base, inout vec3 n) {
  if (uKitOn < 0.5) return false;
  const float TAU = 6.2831853;
  float side = r.x >= 0.0 ? 1.0 : -1.0;
  if ((s == ${FIG_SLOT.top} || s == ${FIG_SLOT.collar}) && piece != ${FIG_PIECE.sleeve}) {
    float u = fract(0.25 + atan(r.x, r.z + 0.012) / TAU);
    vec2 uvT = kitIn(uKitCell, vec2(u, uKitForm > 0.5 ? clamp((1.462 - r.y) / 0.65, 0.0, 1.0) : kitJerseyV(r.y)));
    base = texture(uKit, uvT).rgb;
    // the lettering stands off the cloth as tackle twill, as the park's own players' does (gl/ballpark.js uTwill):
    // the atlas's brightness taken as height, its slope tilting the normal, only while a texel is bigger than a
    // pixel, so it never shimmers at broadcast distance (and not across the cell's seam at the back, where u wraps)
    vec3 dp1 = dFdx(vPos), dp2 = dFdy(vPos); vec2 du1 = dFdx(uvT), du2 = dFdy(uvT);
    float tp = length(fwidth(uvT)) * 2048.0, tk = 1.0 - smoothstep(0.7, 1.8, tp);
    if (tk > 0.0) {
      const vec3 LUM = vec3(0.299, 0.587, 0.114);
      vec2 e = vec2(1.5 / 2048.0, 0.0);
      float h0 = dot(base, LUM), hx = dot(texture(uKit, uvT + e.xy).rgb, LUM), hy = dot(texture(uKit, uvT + e.yx).rgb, LUM);
      vec3 q2 = cross(dp2, n), q1 = cross(n, dp1), T = q2 * du1.x + q1 * du2.x, Bt = q2 * du1.y + q1 * du2.y;
      float im = inversesqrt(max(max(dot(T, T), dot(Bt, Bt)), 1e-20));
      n = normalize(n - 2.2 * tk * im * ((hx - h0) * T + (hy - h0) * Bt));
    }
    // the buttons down the placket
    vec2 b = vec2(r.x - 0.004, mod(r.y - 1.07, 0.058) - 0.029);
    if (uKitForm < 0.5) base = mix(base, base * 0.55 + 0.32, step(0.0, r.z) * step(1.07, r.y) * step(r.y, 1.42) * (1.0 - smoothstep(0.0036, 0.0046, length(b))));
    return true;
  }
  if (s == ${FIG_SLOT.top}) {
    float a = atan(side * (r.x - side * ${(0.195).toFixed(3)}), r.z + 0.01) / TAU;
    float u = (side > 0.0 ? 0.5 : 0.0) + 0.5 * fract(a + 0.25);
    base = texture(uKit, kitIn(uKitSleeve, vec2(u, uKitForm > 0.5 ? (1.45 - r.y) / 0.5 : 0.4 + 0.6 * (1.39 - r.y) / 0.18))).rgb;
    // the club's patch, on the outside of the left arm just under the shoulder, about three inches square, its
    // left edge toward his front (ballplayer-mesh.js sleevePatch: 1.08 radians round the arm)
    if (side > 0.0 && uKitPatch > -0.5) {
      vec2 pq = vec2((a * TAU - (1.5708 - 0.54)) / 1.08, (1.36 - r.y) / 0.077);
      if (pq.x > 0.0 && pq.x < 1.0 && pq.y > 0.0 && pq.y < 1.0) {
        vec4 lg = texture(uLogo, vec2((uKitPatch + pq.x) / 4.0, pq.y));
        base = mix(base, lg.rgb, lg.a);
      }
    }
    return true;
  }
  float lu = fract(atan(side * (r.x - side * ${(0.095).toFixed(3)}), r.z) / TAU);
  if (uKitForm > 0.5) {
    if (piece == ${FIG_PIECE.sock}) { base = texture(uKit, kitIn(uKitSock, vec2(lu, (0.68 - r.y) / 0.51))).rgb; return true; }
    if (s == ${FIG_SLOT.legs}) { base = texture(uKit, kitIn(uKitPants, vec2(lu, (1.09 - r.y) / 0.515))).rgb; return true; }
    return false;
  }
  if (s == ${FIG_SLOT.legs}) {
    float v = r.y > 0.49 ? 0.74 * (1.005 - r.y) / 0.515 : 0.74 + 0.26 * (0.49 - r.y) / 0.42;
    base = texture(uKit, kitIn(uKitPants, vec2(lu, v))).rgb;
    return true;
  }
  if (s == ${FIG_SLOT.shoes} && piece == ${FIG_PIECE.boot}) {
    base = texture(uKit, kitIn(uKitSock, vec2(lu, (0.235 - r.y) / 0.175))).rgb;
    return true;
  }
  return false;
}
float paintSculpt(int s, int piece, vec3 r, inout vec3 base) {
#if FIG_BARE
  if (s == ${FIG_SLOT.skin}) { skinPaint(r, 0.6 * (1.0 - uFaceV.w), base); if (piece == ${FIG_PIECE.torso}) bodyDetail(r, base); }
  if (s == ${FIG_SLOT.skin} && r.y > 0.9 && uSoma.x + uSoma.y + uSoma.z > 0.0) paintBody(piece, r, base);
  if (s == ${FIG_SLOT.skin} && (piece == ${FIG_PIECE.torso} || piece == ${FIG_PIECE.sleeve})) faintAnatomy(r, piece);
  if (s == ${FIG_SLOT.skin} && uMature < 0.5 && uBare.x + uBare.y > 0.0) censor(r, base);
#endif
  float ink = 0.0;
#if FIG_CLOTH
  float W = 0.0011, hem = uCutY.x, cuff = uCutY.y, front = step(0.0, r.z), ax = abs(r.x);
  vec2 q = vec2(ax, r.y);
  int fkS = int(uCutF.x + 0.5);
  bool built = fkS == 2 || uCut <= 1, sport = fkS == 16, suit = fkS == 6 || sport;
  if (s == ${FIG_SLOT.top} && piece == ${FIG_PIECE.torso}) {
    // the yoke, and the panels below it a shade apart: a jacket's or coat's construction, not a tee's
    float yoke = built ? 1.372 - 0.12 * ax * front : 9.0;
    base *= r.y > yoke ? 1.09 : (ax > 0.1 && built ? 0.95 : 1.0);
    ink = max(ink, inkL(r.y - yoke, W));
    // stitching beside the seam, a lighter thread
    base = mix(base, base * 1.9 + 0.012, 0.6 * inkL(r.y - yoke + 0.005, 0.0006) * step(0.5, fract((r.x + r.z) * 110.0)));
    // the front left open from the collar to the breastbone, over a dark shirt with its placket
    if (front > 0.5 && built) {
      float vx = max(0.0, (r.y - 1.3) * 0.34) * step(1.3, r.y);
      if (ax < vx) { base = mix(uCol[${FIG_SLOT.top}] * 0.45, vec3(0.018, 0.02, 0.03), 0.5); ink = max(ink, 0.8 * inkL(r.x - 0.009, W * 0.8)); }
      ink = max(ink, inkL(ax - vx, W * 1.2) * step(1.3, r.y));
      // the panel seams, curving in to the hem, and a chest pocket each side with its flap and stud
      float px = 0.1 - 0.03 * smoothstep(1.34, hem, r.y) + 0.02 * smoothstep(1.2, 1.36, r.y);
      ink = max(ink, inkL(ax - px, W) * within(r.y, hem + uCutF.y, yoke));
      ink = max(ink, inkBox(q, vec2(0.135, 1.262), vec2(0.03, 0.036), W));
      ink = max(ink, inkL(r.y - 1.285, W * 1.2) * within(ax, 0.103, 0.167));
      float st = length(q - vec2(0.135, 1.276)), aa = max(fwidth(st), 1e-4);
      base = mix(base, base * 0.3, 1.0 - smoothstep(0.0032, 0.0032 + aa, st));
      // slash pockets at the waist
      ink = max(ink, step(segD(q, vec2(0.095, 1.05), vec2(0.13, 1.14)), W * 1.1));
    }
    // a suit: open from the collar to its one button over the shirt and tie, the lapels notched and piped
    if (front > 0.5 && suit) {
      float vx = max(0.0, (r.y - 1.14) * 0.25), aw = max(fwidth(ax), 1e-4);
      // a sport coat: a V-neck sweater in the opening, ribbed at its edge, the shirt and tie in its own V
      float sv = max(0.0, (r.y - 1.29) * 0.4);
      if (sport && ax < vx && ax >= sv) {
        base = uTrim * (0.94 + 0.06 * step(0.5, fract(r.x * 260.0)));
        float rib = abs(ax - sv);
        if (rib < 0.006) base = uTrim * (0.85 + 0.15 * step(0.5, fract(r.y * 420.0)));
        ink = max(ink, inkL(rib, W * 0.9));
        ink = max(ink, 0.5 * inkL(rib - 0.006, W * 0.6));
      } else if (ax < vx) {
        base = uCol[${FIG_SLOT.shirt}] * 1.0;
        float knot = 1.402, tw = r.y > knot ? 0.0135 - 0.2 * (r.y - knot) : 0.0085 + 0.1 * (knot - r.y);
        if (ax < tw) { base = (uTie.x >= 0.0 ? uTie * (1.0 - 0.12 * step(0.5, fract((r.x + r.y) * 160.0))) : uCol[${FIG_SLOT.shirt}] * 0.55) + 0.012 * step(0.0, r.x); }
        ink = max(ink, inkL(ax - tw, W));
        ink = max(ink, inkL(r.y - knot, W * 0.8) * step(ax, 0.0135));
      } else {
        // the lapel: out from the button to its point, in to the notch, out again and up to the collar
        vec2 l0 = vec2(0.0, 1.14), l1 = vec2(0.128, 1.368), l2 = vec2(0.096, 1.388), l3 = vec2(0.122, 1.418), l4 = vec2(0.074, 1.452);
        float xo = r.y < l1.y ? l1.x * (r.y - l0.y) / (l1.y - l0.y) : r.y < l2.y ? mix(l1.x, l2.x, (r.y - l1.y) / (l2.y - l1.y)) : r.y < l3.y ? mix(l2.x, l3.x, (r.y - l2.y) / (l3.y - l2.y)) : mix(l3.x, l4.x, (r.y - l3.y) / (l4.y - l3.y));
        if (ax < xo && r.y > l0.y) base = sport ? base * 1.12 : base * 1.5 + 0.006;
        float e = min(min(segD(q, l0, l1), segD(q, l1, l2)), min(segD(q, l2, l3), segD(q, l3, l4))), ae = max(fwidth(e), 1e-4);
        if (sport) ink = max(ink, inkL(e, W)); else base = mix(base, uTrim, 1.0 - smoothstep(0.0016, 0.0016 + ae, e));
      }
      if (sport) ink = max(ink, inkL(ax - vx, W * 1.1) * step(1.14, r.y)); else base = mix(base, uTrim, 0.8 * (1.0 - smoothstep(0.0009, 0.0009 + aw, abs(ax - vx))) * step(1.14, r.y));
      // the front's edge under the button, the button, and a welt pocket each side
      ink = max(ink, inkL(r.x + 0.004 * smoothstep(1.14, hem, r.y) * 6.0, W) * step(r.y, 1.14));
      float st = length(vec2(r.x, r.y - 1.13)), ab = max(fwidth(st), 1e-4);
      base = mix(base, base * 0.3 + 0.01, 1.0 - smoothstep(0.0065, 0.0065 + ab, st));
      ink = max(ink, inkL(r.y - 1.03, W) * within(ax, 0.09, 0.16));
    }
    // cloth pulling from the armpits, gathering above the waistband and hanging at the small of the back
    fold(q, vec2(0.17, 1.27), vec2(0.1, 1.215), 0.011, 0.26, base);
    fold(q, vec2(0.175, 1.235), vec2(0.115, 1.17), 0.01, 0.22, base);
    fold(q, vec2(0.15, hem + 0.1), vec2(0.07, hem + 0.065), 0.01, 0.24, base);
    fold(q, vec2(0.04, hem + 0.09), vec2(0.015, hem + 0.058), 0.008, 0.2, base);
    fold(q, vec2(0.16, hem + 0.17), vec2(0.1, hem + 0.12), 0.009, 0.18, base);
  } else if (s == ${FIG_SLOT.top} && piece == ${FIG_PIECE.sleeve}) {
    // the shoulder's seam, a tab over it, and the elbow's breaks
    // (the seam runs on from a jacket's yoke, so only what has a yoke has it: round a tee's or a shirt's sleeve it
    // drew the top of the shoulder as a cap, a puffed pad)
    float lz = r.z, top = 1.36 + 0.02 * lz / 0.05;
    if (built) { ink = max(ink, inkL(r.y - top, W)); base *= r.y > top ? 1.09 : 1.0; }
    float tb = max(abs(r.z - 0.005) - 0.014, 0.0);
    if (built) ink = max(ink, 0.9 * inkL(tb, W) * within(r.y, 1.372, 1.405));
    vec2 p = vec2(r.z, r.y);
    fold(p, vec2(-0.045, 1.135), vec2(0.04, 1.105), 0.01, 0.3, base);
    fold(p, vec2(-0.04, 1.095), vec2(0.04, 1.07), 0.009, 0.26, base);
    fold(p, vec2(-0.03, 1.19), vec2(0.04, 1.155), 0.009, 0.2, base);
    fold(p, vec2(-0.035, cuff + 0.085), vec2(0.03, cuff + 0.06), 0.008, 0.22, base);
    fold(p, vec2(-0.04, 1.3), vec2(0.03, 1.26), 0.009, 0.14, base);
  } else if (s == ${FIG_SLOT.legs}) {
    float lx = ax - 0.095;
    vec2 p = vec2(lx, r.y);
    // denim worn pale down the front of the thigh and at the knee, darker in the seams
    float wearK = front * exp(-pow((lx + 0.002) / 0.04, 2.0)) * (0.5 * smoothstep(0.92, 0.72, r.y) * smoothstep(0.5, 0.62, r.y) + exp(-pow((r.y - 0.52) / 0.05, 2.0)));
    // (a ballplayer's trousers are flannel off the kit atlas, not denim: they keep only the folds)
    if (uKitOn < 0.25) { base *= 1.0 + 0.3 * wearK; base *= 1.0 - 0.2 * smoothstep(0.03, 0.075, abs(lx)); }
    // the front pockets, the fly, the knee's breaks and the stack over the boot
    if (front > 0.5) {
      ink = max(ink, step(segD(q, vec2(0.16, 0.985), vec2(0.105, 0.925)), W));
      ink = max(ink, inkL(r.x - 0.012, W) * within(r.y, 0.86, 1.0));
    }
    fold(p, vec2(-0.05, 0.56), vec2(0.045, 0.535), 0.009, 0.24, base);
    fold(p, vec2(-0.045, 0.495), vec2(0.05, 0.47), 0.009, 0.26, base);
    fold(p, vec2(-0.05, 0.84), vec2(0.03, 0.8), 0.011, 0.2, base);
    fold(p, vec2(-0.03, 0.31), vec2(0.04, 0.285), 0.008, 0.2, base);
    fold(p, vec2(-0.04, 0.37), vec2(0.03, 0.345), 0.008, 0.14, base);
  }
  // wear on the jacket: broad faded patches, the shoulders and chest sun-worn, scuffs along the raised edges
  if ((s == ${FIG_SLOT.top} || s == ${FIG_SLOT.collar}) && uKitOn < 0.25) {
    base *= 0.9 + 0.22 * vn3(r * 16.0 + 3.0);
    base *= 1.0 + 0.2 * smoothstep(1.28, 1.4, r.y);
    float scuff = smoothstep(0.62, 0.72, vn3(r * 75.0)) * (0.5 + 0.5 * vn3(r * 240.0));
    base = mix(base, base * 1.5 + 0.012, 0.28 * scuff * max(smoothstep(1.34, 1.4, r.y), piece == ${FIG_PIECE.sleeve} ? exp(-pow((r.y - 1.1) / 0.05, 2.0)) : 0.0));
  }
  if (uGrit > 0.02 && (s == ${FIG_SLOT.top} || s == ${FIG_SLOT.collar} || s == ${FIG_SLOT.legs} || s == ${FIG_SLOT.shoes} || s == ${FIG_SLOT.shirt})) {
    float g = min(1.0, uGrit * 1.25), gn = vn3(r * 26.0 + uFace.w) * 0.75 + vn3(r * 90.0) * 0.25;
    float low = s == ${FIG_SLOT.shoes} ? 1.0 : s == ${FIG_SLOT.legs} ? max(smoothstep(0.42, 0.12, r.y), exp(-pow((r.y - 0.5) / 0.06, 2.0))) : max(smoothstep(hem + 0.22, hem, r.y), piece == ${FIG_PIECE.sleeve} ? smoothstep(cuff + 0.15, cuff, r.y) : 0.0);
    float th = 0.74 - 0.2 * g * (0.15 + 0.85 * low);
    // on a dark cloth the dirt is dust, paler than it; on a light one it's grime, darker
    vec3 dust = vec3(0.16, 0.135, 0.105);
    float dk = smoothstep(0.09, 0.025, dot(base, vec3(0.333)));
    vec3 gc = mix(base * vec3(0.62, 0.56, 0.5), mix(base, dust, 0.38), dk);
    base = mix(base, gc, smoothstep(th, th + 0.14, gn) * 0.34 * g);
    float fl = step(0.955 - 0.04 * g, vn3(r * 260.0 + 7.0)) * (0.4 + 0.6 * low);
    base = mix(base, mix(vec3(0.09, 0.075, 0.06), dust * 1.3, dk), fl * 0.15 * g);
    float edge = max(exp(-pow((r.y - hem) / 0.018, 2.0)), piece == ${FIG_PIECE.sleeve} ? exp(-pow((r.y - cuff) / 0.018, 2.0)) : 0.0) + (s == ${FIG_SLOT.collar} ? 0.6 : 0.0);
    base = mix(base, mix(base * 1.75 + 0.03, dust * 1.5, dk), min(1.0, edge) * smoothstep(0.5, 0.62, vn3(r * 120.0)) * 0.32 * g);
    float sc = fract((r.x * 0.7 + r.y * 1.3 + r.z * 0.9) * 150.0 + vn3(r * 30.0) * 3.0);
    base = mix(base, mix(base * 1.55 + 0.02, dust * 1.4, dk), 0.4 * g * step(0.986, sc) * step(0.62, vn3(r * 55.0)));
    // the trim: a vivid colour chipped back to the dark under it
    float sat = max(max(base.r, base.g), base.b) - min(min(base.r, base.g), base.b);
    // (at the edges that take the knocks only: all over, it speckled every bright cloth)
    if (sat > 0.3) base = mix(base, base * 0.3, step(0.7 - 0.14 * g, vn3(r * 330.0 + 3.0)) * g * min(1.0, edge));
  }
#endif
  return ink;
}
// THE BIRD ON A CAP (uBadge 1): Ironside's own badge, a stout blue bird in a navy ring, perched on a branch and
// furious about it. A round body with a white belly, a dark wing with its feathers drawn in, a fanned tail, two
// crest feathers stood up, a heavy brow slanting down to a short gold beak, gold feet gripping the branch. Inked
// round as an embroidered patch is. 'u' is in the badge's units, the ring one across its radius; 'px' is how much
// of a unit one pixel covers. Returns the line work's ink and paints 'base'.
float sdSegB(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
float sdEllB(vec2 p, vec2 c, vec2 r, float a) { vec2 q = p - c; q = vec2(cos(a) * q.x + sin(a) * q.y, -sin(a) * q.x + cos(a) * q.y); return (length(q / r) - 1.0) * min(r.x, r.y); }
float birdBadge(vec2 u, float px, inout vec3 base) {
  vec3 navy = vec3(0.012, 0.03, 0.16), blue = vec3(0.04, 0.2, 0.78), deep = vec3(0.02, 0.09, 0.42), white = vec3(0.86, 0.88, 0.9), gold = vec3(0.95, 0.55, 0.04), bark = vec3(0.16, 0.08, 0.03);
  float aa = px * 1.2, ink = 0.0;
  // the ring: navy, with a fine white line inside it
  float ring = abs(length(u) - 0.94) - 0.06;
  base = mix(base, navy, 1.0 - smoothstep(-aa, aa, ring));
  // the branch across the bottom, with a twig off it
  float branch = min(sdSegB(u, vec2(-0.7, -0.66), vec2(0.72, -0.6)) - 0.055, sdSegB(u, vec2(0.38, -0.62), vec2(0.58, -0.46)) - 0.025);
  base = mix(base, bark, 1.0 - smoothstep(-aa, aa, branch));
  // the tail, fanned down and back, and the body over it
  float tail = triP(u, vec2(-0.38, -0.02), vec2(-0.86, -0.26), vec2(-0.74, -0.5));
  float body = sdEllB(u, vec2(-0.04, -0.14), vec2(0.5, 0.41), 0.18);
  float head = length(u - vec2(0.27, 0.27)) - 0.29;
  float c1 = sdSegB(u, vec2(0.14, 0.46), vec2(-0.06, 0.8)) - mix(0.09, 0.02, clamp((0.46 - u.y) / -0.34, 0.0, 1.0));
  float c2 = sdSegB(u, vec2(0.3, 0.5), vec2(0.24, 0.84)) - mix(0.08, 0.02, clamp((u.y - 0.5) / 0.34, 0.0, 1.0));
  float crest = min(c1, c2);
  float bird = min(min(min(body, head), crest), tail);
  base = mix(base, blue, 1.0 - smoothstep(-aa, aa, bird));
  base = mix(base, deep, 1.0 - smoothstep(-aa, aa, tail));
  // the belly, white, under the wing
  float belly = max(sdEllB(u, vec2(0.12, -0.24), vec2(0.3, 0.24), 0.3), body);
  base = mix(base, white, 1.0 - smoothstep(-aa, aa, belly));
  // the wing: dark, folded along the body, its three flight feathers lined in
  float wing = sdEllB(u, vec2(-0.16, -0.08), vec2(0.34, 0.17), 0.42);
  base = mix(base, deep, 1.0 - smoothstep(-aa, aa, wing));
  float quills = min(min(sdSegB(u, vec2(-0.02, -0.02), vec2(-0.38, -0.22)), sdSegB(u, vec2(0.02, -0.1), vec2(-0.34, -0.3))), sdSegB(u, vec2(-0.08, 0.06), vec2(-0.42, -0.12)));
  ink = max(ink, (1.0 - smoothstep(px * 0.7, px * 0.7 + aa, quills)) * (1.0 - smoothstep(-aa, aa, wing)));
  // the feet, gold, gripping the branch
  float feet = min(sdSegB(u, vec2(-0.02, -0.5), vec2(-0.06, -0.62)), sdSegB(u, vec2(0.16, -0.48), vec2(0.16, -0.6))) - 0.03;
  base = mix(base, gold, 1.0 - smoothstep(-aa, aa, feet));
  // the beak: short, gold, open in a squawk
  float beak = min(triP(u, vec2(0.5, 0.33), vec2(0.5, 0.22), vec2(0.78, 0.25)), triP(u, vec2(0.5, 0.2), vec2(0.5, 0.13), vec2(0.7, 0.17)));
  base = mix(base, gold, 1.0 - smoothstep(-aa, aa, beak));
  // the eye, white with its pupil jammed up under the brow, and the brow a thick navy bar slanting down to the beak
  float eye = length(u - vec2(0.34, 0.3)) - 0.085;
  base = mix(base, white, 1.0 - smoothstep(-aa, aa, eye));
  base = mix(base, navy, 1.0 - smoothstep(-aa, aa, length(u - vec2(0.37, 0.32)) - 0.042));
  float brow = sdSegB(u, vec2(0.18, 0.47), vec2(0.47, 0.37)) - 0.05;
  base = mix(base, navy, 1.0 - smoothstep(-aa, aa, brow));
  // the outline round every shape, heavier round the bird
  ink = max(ink, 1.0 - smoothstep(px * 1.4, px * 1.4 + aa, abs(min(bird, min(beak, feet)))));
  ink = max(ink, 0.7 * max(max(1.0 - smoothstep(px * 0.8, px * 0.8 + aa, abs(belly)), 1.0 - smoothstep(px * 0.8, px * 0.8 + aa, abs(wing))), max(1.0 - smoothstep(px * 0.8, px * 0.8 + aa, abs(eye)), 1.0 - smoothstep(px * 0.8, px * 0.8 + aa, abs(branch)))));
  return ink;
}
void main() {
  int s = int(vSlot + 0.5);
#if FIG_FAST
  gInkPx = max(max(max(fwidth(vRest.x), fwidth(vRest.y)), fwidth(vRest.z)), 1e-5);
#endif
  vec3 n = normalize(vNor), v = normalize(uEye - vPos);
  // the form normal (figure.js formNormals), turned with the surface when it's cloth seen from inside
  vec3 nf = normalize(vNorF) * (s != ${FIG_SLOT.card} && dot(n, v) < 0.0 ? -1.0 : 1.0);
  mat3 toB = bindMat();
  vec3 vB = normalize(toB * v);
  vec3 skin = uCol[0], hair = uCol[4];
  vec3 base = uCol[s];
  float mat = uSurf[s];
  // a scarf in its own colour, over whatever the shirt slot holds (a black jacket's lining turned it black, David, 2026-12-09)
  if (uScarf.x >= 0.0 && int(vAux + 0.5) == ${FIG_PIECE.scarf}) base = uScarf;
  // a ballplayer's kit, where he wears one (the only call: see kitCloth)
#if FIG_CLOTH
  kitCloth(s, int(vAux + 0.5), vRest, base, n);
#endif
  if (s == ${FIG_SLOT.card}) {
    // a card cut into strands, each ending at its own length and thinning to its tip
    // a card is a few chunky clumps, each tapering to a point, inked round its edge with a stroke of
    // light down it, as a comic draws hair
    float seed = vAux * 97.0, strands = 2.0 + floor(hh(seed) * 2.0);
    float u = vUv.x * strands, id = floor(u), f = fract(u);
    float len = 0.75 + 0.25 * hh(seed + id * 3.1);
    float w = 0.48 * (1.0 - smoothstep(len * 0.3, len, vUv.y)) + 0.04;
    if (vUv.y > len || abs(f - 0.5) > w) discard;
    float prof = abs(f - 0.5) / w;
    base = hair * (0.62 + 0.45 * vUv.y) * (0.9 + 0.2 * hh(seed + id));
    base += hair * 0.55 * (1.0 - smoothstep(0.0, 0.18, abs(f - 0.5 - 0.1 * w))) * smoothstep(0.25, 0.45, vUv.y) * (1.0 - smoothstep(0.55, 0.8, vUv.y));
    base = mix(base, uLine, 0.75 * smoothstep(0.72, 0.95, prof));
    mat = uSurf[${FIG_SLOT.hair}];
  } else {
    bool inside = dot(n, v) < 0.0;
    if (inside) n = -n;
    // cloth seen from inside is its lining
    if (inside && (s == ${FIG_SLOT.top} || s == ${FIG_SLOT.legs} || s == ${FIG_SLOT.shoes} || s == ${FIG_SLOT.collar})) base *= 0.42;
  }
  // a coat's or a jacket's front: the overlapping panel's edge down the front, its shadow on the
  // panel under it, and the buttons beside the edge. Drawn, not built: a line in bind space.
  bool longCoat = uCut == 0 || uCut == 5;
  if (s == ${FIG_SLOT.top} && int(uCutF.x + 0.5) == 1 && vRest.z > 0.02 && int(vAux + 0.5) == ${FIG_PIECE.torso}) {
    float ex = vRest.x + 0.02, aa = max(fwidth(vRest.x), 1e-4);
    base *= mix(0.32, 1.0, smoothstep(0.0009, 0.0009 + aa * 1.5, abs(ex)));
    if (ex < 0.0) base *= mix(0.78, 1.0, smoothstep(0.0, 0.009, -ex));
    float by0 = longCoat ? 1.3 : 1.14, step_ = longCoat ? 0.12 : 0.105;
    int nb = longCoat ? 4 : 2;
    for (int i = 0; i < 4; i++) {
      if (i >= nb) break;
      float d = length(vec2(vRest.x + 0.006, vRest.y - (by0 - float(i) * step_))), ab = max(fwidth(d), 1e-4);
      base = mix(base, base * 0.28 + vec3(0.015), 1.0 - smoothstep(0.0062, 0.0062 + ab, d));
    }
  }
  bool eyeHole = false;
#if FIG_BODY == 0
  if (false) {
#if FIG_FEAT
  } else if (s == ${FIG_SLOT.eye}) {
    // the ball: whites greying to the corners, a flat iris with a dark rim and a light low in it, the lid's shadow across the top
    float soft = uFaceV.w, sgn = sign(vRest.x);
    vec2 u = vUv - uGaze;
    float d = length(u), aa = max(fwidth(d), 1e-3), R = mix(0.66, 0.68, soft);
    vec3 e = mix(vec3(0.93, 0.9, 0.86), vec3(0.92, 0.89, 0.85), soft) * (1.0 - mix(0.14, 0.32, soft) * smoothstep(0.5, 1.3, abs(vUv.x)));
    e = mix(e, skin * vec3(1.0, 0.68, 0.66), smoothstep(-0.92, -1.2, sgn * vUv.x));
    // the iris: fibres running out from the pupil, a paler ring round it, a dark one at its rim. The pupil opens
    // with wide eyes (fear, surprise) and closes with narrowed ones
    // (the fibres are two sines of the direction out from the pupil: a noise lookup here was one inlined copy too many,
    // and the lit program stopped linking)
    vec2 un = u / max(d, 1e-3); float fib = 0.5 * sin(un.x * 19.0 + uFace.w) * sin(un.y * 23.0 + 1.7), pupilR = 0.24 * (1.0 + 0.24 * uExpr.z);
    vec3 ir = uIris * mix(1.6, 0.75, smoothstep(0.25, 1.0, d / R)) * (1.0 + 0.4 * fib);
    ir *= 1.0 + 0.22 * (1.0 - smoothstep(0.0, 0.12, abs(d - pupilR - 0.1)));
    ir = mix(ir, uIris * 0.3, smoothstep(0.8, 0.98, d / R));
    e = mix(e, ir, 1.0 - smoothstep(R - aa, R + aa, d));
    e = mix(e, uIris * 0.18, inkL(d - R, 0.045));
    e = mix(e, vec3(0.012), 1.0 - smoothstep(pupilR - aa, pupilR + aa, d));
    e = mix(e, vec3(0.9), 1.0 - smoothstep(0.1 - aa, 0.1 + aa, distance(u, vec2(-0.17, 0.2))));
    e = mix(e, vec3(0.6), 0.7 * (1.0 - smoothstep(0.045 - aa, 0.045 + aa, distance(u, vec2(0.2, -0.22)))));
    // the lid's shadow: where the line of sight to this point crosses the skin's depth over the eye (the ball's aux,
    // figure.js eyeParts), within a few millimetres under the upper lid's edge as the face draws it. Head on that's the
    // top of the opening, as it always was; painted on the ball's own top instead, from below the top was all that
    // showed through the opening and the eye went black
    float eW = mix(0.019, 0.018, soft) * uEyeA.y, eT = mix(0.005, 0.006, soft) * uEyeA.z * (1.0 + 0.6 * max(uExpr.z, 0.0)), eX = mix(0.0328, 0.0312, soft) + uEyeA.x;
    vec2 Q = vRest.xy + vB.xy * (vAux - vRest.z) / max(vB.z, 0.2);
    float qx = abs(Q.x) - eX, lidY = 1.6398 + (mix(0.035, 0.12, soft) + uEyeA.w) * qx + eT * max(0.0, 1.0 - pow(qx / eW, 2.0));
    float lidSh = smoothstep(lidY - mix(0.0072, 0.0081, soft), lidY - mix(0.0027, 0.0034, soft), Q.y);
    // the socket's lining (figure.js eyeParts, uv 10 up): the ball's greyed white where it meets the ball, going to the
    // wet pink of the inside of the lids at its rim
    if (vUv.y > 5.0) e = mix(mix(vec3(0.62, 0.58, 0.54), vec3(0.8, 0.76, 0.72), soft) * 0.55, skin * vec3(0.8, 0.58, 0.56) * 0.85, smoothstep(1.2, 1.8, length(vUv - vec2(0.0, 10.0))));
    e *= mix(1.0, mix(0.5, 0.46, soft), lidSh);
    base = e * mix(1.0, 0.7, darkSkin());
    mat = uSurf[${FIG_SLOT.eye}];
  } else if (s == ${FIG_SLOT.lid}) {
    // the top of a lid is skin, its underside the lash line above and the wet rim below
    base = skin * 0.97;
    // the lash line is the upper lid's lower front, where lashes grow (vAux is 0 at the lid's bottom, 1 on top; the lid's
    // normal in the head's own space says front from back). Its underside behind that, toward the ball, is skin in
    // shadow: it shows only from below, and inked it was a black band across the eye
    // From below, the lower front turns to face you as well, so the line keeps to the lid's bottom edge the lower you are
    vec3 nB = normalize(toB * n);
    float lt = mix(mix(0.78, 0.6, uFaceV.w), 0.3, smoothstep(0.05, 0.5, -vB.y));
    float lash = (1.0 - smoothstep(lt, lt + 0.14, vAux)) * smoothstep(-0.15, 0.25, nB.z);
    if (vUv.x > 0.5) base = mix(mix(base, skin * vec3(0.66, 0.5, 0.5), 1.0 - smoothstep(0.3, 0.6, vAux)), min(uLine, skin * 0.12), lash);
    else base = mix(skin * vec3(0.92, 0.6, 0.58), base, smoothstep(0.5, 0.72, vAux));
    mat = uSurf[${FIG_SLOT.lid}];
#endif
#if FIG_FACE
  } else if (s == ${FIG_SLOT.face}) {
    vec3 r = vRest;
    float lay = uFace.x;
    vec4 cell = vec4(mod(lay, ${FACE_ATLAS.cols}.0) / ${FACE_ATLAS.cols}.0, (${FACE_ATLAS.rows - 1}.0 - floor(lay / ${FACE_ATLAS.cols}.0 + 0.001)) / ${FACE_ATLAS.rows}.0,
      1.0 / ${FACE_ATLAS.cols}.0, 1.0 / ${FACE_ATLAS.rows}.0);
    vec2 uv = clamp((r.xy - vec2(${f4(FACE.x0)}, ${f4(FACE.y0)})) / vec2(${f4(FACE.x1 - FACE.x0)}, ${f4(FACE.y1 - FACE.y0)}), 0.0, 1.0);
    vec4 m = texture(uAtlas, cell.xy + uv * cell.zw);
    float wet;
    // sculpted, the brows and beard are painted, so the atlas's own hair stays in the skin's colour:
    // in the hair's it blotches a cheek when the hair is pale or dyed
    base = faceColour(m, r, skin, uSculpt > 0.5 ? skin * 0.92 : hair, uLip, uLipstick, uFace.y, uIris, wet);
    if (wet > 0.25 && uSculpt < 0.5) mat = 4.0;
    if (uSculpt > 0.5) {
      // every line on a sculpted face is drawn below, so nothing of the atlas stays: its lines were painted
      // to read at street distance, and close up they look like scratches
      base = skin;
      skinPaint(r, 1.0 - uFaceV.w, base);
      float sx = sign(r.x), ax = abs(r.x);
      vec2 q = vec2(ax, r.y + (r.x > 0.0 ? -0.0012 : 0.0)), q0 = vec2(ax, r.y);
      // the eye, painted over the atlas's: greyed whites under the lid's shadow, a flat iris with a dark rim, one catchlight
      float soft = uFaceV.w, hard = 1.0 - soft;
      // a man's narrow and level under a heavy lid, a soft face's wider and tilted up at the outer corner
      // (a wink is a blink of one eye; raised cheeks bring the lower lid up and the upper a little down)
      float blinkS = max(uBlink, r.x > 0.0 ? uWink.x : uWink.y);
      float eW = mix(0.0195, 0.0182, soft) * uEyeA.y, eT = mix(0.0056, 0.0066, soft) * uEyeA.z * (1.0 + 0.6 * max(uExpr.z, 0.0)) * (1.0 - 0.14 * uExpr2.z), eB = mix(0.0034, 0.0042, soft) * uEyeA.z * (1.0 - 0.55 * uExpr2.z);
      float eX = mix(0.0328, 0.0312, soft) + uEyeA.x, ex = ax - eX, eyeK = max(0.0, 1.0 - pow(ex / eW, 2.0)), eyeT = 1.6398 + (mix(0.035, 0.12, soft) + uEyeA.w) * ex;
      float eyeS = 1.0 - smoothstep(-0.0002, 0.0002, max(r.y - eyeT - eT * eyeK, eyeT - eB * eyeK - r.y));
      float eyeM = eyeS * step(abs(ex), eW);
      // the real eye sits behind a hole in the skin, which a blink closes from the top
      if (uRealEye > 0.5) { eyeHole = r.z > 0.0 && abs(ex) < eW && r.y > eyeT - eB * eyeK && r.y < eyeT + mix(eT, -eB, blinkS) * eyeK; eyeM = 0.0; }
      // a blink: the lid comes down over all of it
      base = mix(base, skin * 0.93, blinkS * eyeM);
      eyeM *= 1.0 - blinkS;
      if (eyeM > 0.002) {
        vec2 ec = vec2(sx * eX, 1.6398);
        float d = distance(r.xy, ec), aa = max(fwidth(d), 0.0002), R = mix(0.0066, 0.0082, soft);
        vec3 e = mix(vec3(0.74, 0.7, 0.65), vec3(0.84, 0.8, 0.76), soft) * mix(1.0, mix(0.5, 0.6, soft), smoothstep(mix(1.6372, 1.6385, soft), mix(1.6442, 1.6455, soft), r.y)) * (1.0 - 0.3 * smoothstep(0.006, 0.016, d));
        e = mix(e, uIris * mix(1.25, 0.72, smoothstep(0.3, 1.0, d / R)), 1.0 - smoothstep(R - aa, R + aa, d));
        e = mix(e, uLine, inkL(d - R, 0.0005));
        e = mix(e, vec3(0.012), 1.0 - smoothstep(0.0029 - aa, 0.0029 + aa, d));
        e = mix(e, vec3(0.85), 1.0 - smoothstep(0.001 - aa, 0.001 + aa, distance(r.xy, ec + vec2(-0.0021, 0.0023))));
        base = mix(base, e * mix(1.0, 0.62, darkSkin()), eyeM);
      }
      // the fine head (figure.js faceHd, aux 0.25) holds these planes in its geometry, so the painted ones are held back
      float fineF = step(0.1, vAux), pk = 1.0 - 0.45 * fineF;
      // the back edge of the jaw: a line from the jaw's corner up to where the ear starts, and everything behind it
      // (the side of the head under and behind the ear, down into the neck) a flat shade, so the jaw stands in front
      { float jl = r.z - (-0.016 + 0.6 * max(0.0, 1.582 - r.y)), aj = max(fwidth(jl), 1e-4);
        base = mix(base, skin * vec3(0.4, 0.27, 0.25), 0.9 * (1.0 - soft * 0.5) * fineF * (1.0 - smoothstep(-aj, aj, jl)) * smoothstep(1.628, 1.606, r.y) * step(1.48, r.y) * smoothstep(-0.075, -0.045, r.z)); }
      if (r.z > 0.0) {
        // the planes as flat shapes: the socket under the brow, the wedge under the cheekbone, the temple,
        // under the lip, and the sliver under the nose
        // the socket in two depths: all of it, and darker still under the brow and in beside the nose
        float sock = (eyeM > 0.5 ? 0.0 : 1.0) * pk;
        deep(sqE((q0 - vec2(eX + 0.0033, 1.6476)) / vec2(0.0258, 0.0094), 3.4) - 1.0, sock * mix(0.42, 0.14, soft), base);
        deep(sqE((q0 - vec2(eX + 0.0056, 1.651)) / vec2(0.0235, 0.0042), 3.4) - 1.0, sock * 0.25 * hard, base);
        // the wedge from the brow's inner end down beside the nose
        deep(triP(q0, vec2(eX - 0.0205, 1.6515), vec2(eX - 0.0065, 1.651), vec2(eX - 0.0165, 1.6368)) - 0.0012, sock * 0.35 * hard, base);
        // the wedge under the cheekbone, pointing at the mouth, its corners rounded; the temple, and the light on the bone
        float fz = smoothstep(0.0, 0.04, r.z);
        shape(boxD(q0, vec2(0.0675, 1.5835), vec2(0.0118, 0.0205), -0.2, 0.0022), 0.2 * hard * fz * (1.0 - 0.9 * uSoma.z) * pk, base);
        shape(boxD(q0, vec2(0.0735, 1.662), vec2(0.0058, 0.0235), -0.12, 0.0018), mix(0.62, 0.12, soft) * pk, base);
        { float cb = boxD(q0, vec2(0.0525, 1.6215), vec2(0.0175, 0.0042), -0.2, 0.0018), ac = max(fwidth(cb), 1e-4); base *= 1.0 + 0.12 * hard * (1.0 - smoothstep(-ac, ac, cb)); }
        // the chin squared: its underside a block of shadow, its sides two short bars, its front plane lit; and the jaw's
        // underside a band along the line from its corner to the chin
        // (the chin's front plane runs down to 1.533 now, actor-head.js: its underside's shadow is under that, its
        // side bars and its lit front the plane's whole height)
        shape(boxD(q0, vec2(0.0, 1.5292), vec2(0.0195, 0.002), 0.0, 0.0012), 0.8 * hard * fz * pk, base);
        shape(boxD(q0, vec2(0.0212, 1.541), vec2(0.0021, 0.0105), -0.08, 0.0009), 0.6 * hard * fz * pk, base);
        { float cf = boxD(q0, vec2(0.0, 1.5415), vec2(0.0155, 0.0098), 0.0, 0.002), ac = max(fwidth(cf), 1e-4); base *= 1.0 + 0.07 * hard * (1.0 - smoothstep(-ac, ac, cf)); }
        shape(boxD(q0, vec2(0.0445, 1.5525), vec2(0.0235, 0.0026), 0.72, 0.0012), 0.55 * hard * fz * pk, base);
        shape(length((q0 - vec2(0.0, 1.5505)) / vec2(0.0115, 0.0024)) - 1.0, 0.3 * soft, base);
        shape(length((q0 - vec2(0.0, 1.5855)) / vec2(mix(0.0135, 0.0095, soft), 0.0026)) - 1.0, mix(0.9, 0.35 * (1.0 + 0.5 * fineF), soft), base);
        // under a hard nose's tip, on the fine head, the shadow is a flat dark shape, as a comic blacks it in, falling
        // a little toward the side away from the light
        { float us = length((r.xy - vec2(0.0018, 1.5846)) / vec2(0.0098, 0.0034)) - 1.0, au = max(fwidth(us), 1e-4);
          base = mix(base, skin * vec3(0.2, 0.12, 0.11), 0.85 * hard * fineF * (1.0 - smoothstep(-au, au, us))); }
        // the side of the nose away from the light as a flat plane of shadow, from beside the bridge down to the wing:
        // it's what gives a nose a front and a side when it's seen head on
        if (r.x > 0.0) shape(triP(r.xy, vec2(0.006, 1.6395), vec2(0.0074, 1.5975), vec2(0.0182, 1.5945)) - 0.0008, mix(0.95, 0.55, soft) * fineF, base);
        // nostrils, and the side of the nose away from the light
        float nd = length((q0 - vec2(mix(0.0078, 0.0064, soft), 1.5866)) / (vec2(0.0034, 0.0012) * mix(1.0 + 0.3 * fineF, 0.75 * (1.0 - 0.28 * fineF), soft))) - 1.0;
        base = mix(base, skin * (mix(0.1, 0.5, soft) + 0.14 * fineF * soft), 1.0 - smoothstep(-0.15 - 0.2 * fineF, 0.15 + 0.2 * fineF, nd));
        vec3 key0 = normalize((uKeyP.w > 0.5 ? uKeyP.xyz : dot(uLampC, vec3(0.333)) > 0.01 ? uLampP[0] : uWinP[0]) - vPos);
        float away = smoothstep(0.015, 0.05, dot(normalize(vNorF), key0) - dot(n, key0));
        shape(ax - mix(0.0026, 0.004, soft) - mix(0.0115, 0.0105, soft) * pow(smoothstep(1.648, 1.598, r.y), 1.6), mix(0.8, 0.2, soft) * away * within(r.y, 1.592, 1.648), base);
      }
      // the hair's shadow on the forehead, and cooler skin at the jaw
      shape(hairlineSculpt(r) - 0.012 + 0.004 * (vn3(r * 90.0) - 0.5) - r.y, uFace.z > 4.5 ? 0.0 : 0.75 * (1.0 - 0.15 * step(0.1, vAux)), base);
      base *= mix(vec3(1.0), vec3(0.93, 0.96, 1.02), (1.0 - soft) * smoothstep(1.575, 1.53, r.y));
      // warmth over the nose, cheeks and chin, and the forehead's plane a little paler
      base *= mix(vec3(1.0), vec3(1.05, 0.93, 0.87), mix(0.8, 0.3, soft) * exp(-pow(ax / 0.022, 2.0) - pow((r.y - 1.602) / 0.02, 2.0)) + mix(0.55, 0.95, soft) * exp(-pow((ax - 0.05) / 0.02, 2.0) - pow((r.y - 1.602) / 0.02, 2.0)));
      base *= 1.0 + 0.05 * smoothstep(1.665, 1.685, r.y);
      // the beard's shadow, a flat tone with a broken edge, clear of the lips
      float back = smoothstep(0.03, -0.03, r.z);
      float edge = 1.586 + 0.01 * (vn3(r * 260.0) - 0.5) - 0.022 * smoothstep(0.035, 0.068, ax) - 0.03 * back;
      float mouth = 1.0 - smoothstep(0.75, 1.1, length(vec2(r.x / 0.03, (r.y - 1.565) / 0.0125)));
      float beard = smoothstep(edge, edge - 0.008, r.y) * (1.0 - mouth);
      float fadeZ = smoothstep(-0.05, 0.05, r.z + 0.03 * (vn3(r * 180.0) - 0.5));
      // the beard stays dark, whatever the hair's colour
      vec3 beardC = min(hair, vec3(0.09));
      base = mix(base, mix(skin * vec3(0.72, 0.66, 0.66), beardC, 0.3), (0.55 + 0.2 * smoothstep(1.0, 1.4, uFaceV.z)) * beard * fadeZ * min(1.0, (uFaceV.z + 0.45 * uGrit * hard) * 1.4));
      // stubble: short strokes running down the face, thickest at the beard's edge
      // (on the fine head it's uneven, as a day's growth is: thick on the chin, the jaw and over the lip, thinning
      // up the cheek, and patchy all over, each hair a short stroke)
      float thin = fineF * (0.1 * smoothstep(1.556, 1.6, r.y) + 0.09 * (vn3(r * 75.0) - 0.5));
      float fleck = smoothstep(0.68 - 0.09 * fineF + thin, 0.72 - 0.09 * fineF + thin, vn3(vec3(r.x * 2200.0, r.y * mix(620.0, 1500.0, fineF), r.z * 2200.0)));
      base = mix(base, beardC * mix(1.6, 1.15, fineF), mix(0.4, 0.45, fineF) * step(0.01, uFaceV.z + 0.45 * uGrit * hard) * fleck * fadeZ * max(max(smoothstep(edge + 0.006, edge, r.y) * smoothstep(edge - 0.016, edge - 0.004, r.y), smoothstep(0.95, 1.3, uFaceV.z) * beard), 0.85 * fineF * beard * smoothstep(1.6, 1.545, r.y)) * (1.0 - mouth));
      // on the fine head the shadow is hatched down the sides of the jaw, as an inker lays in a day's growth
      { float hb = (r.y + ax * 0.9) / 0.0021, hbl = (1.0 - smoothstep(0.16, 0.26, abs(fract(hb) - 0.5))) * (1.0 - smoothstep(0.25, 0.5, fwidth(hb))) * step(-0.25, sin(r.y * 910.0 + ax * 300.0) * sin(ax * 770.0 - r.y * 120.0));
        base = mix(base, beardC * 1.2, 0.2 * fineF * hard * step(0.01, uFaceV.z + 0.45 * uGrit) * hbl * beard * fadeZ * smoothstep(0.03, 0.048, ax)); }
      // heavy brows drawn as one tapering mass, the lid's line, the crease under the eye, a furrow
      if (r.z > 0.0) {
        // a soft face's fine lines stay darker than its skin, whatever the skin
        // (these are in linear light: 0.15 of the skin shows as a mid brown, which read as a soft pencil, not as ink)
        vec3 lineS = mix(skin * vec3(0.06, 0.042, 0.042), min(uLine, skin * 0.1), soft);
        // a soft face's stand higher off the eye, in a curved arch
        // a man's sit right on the eye, low at the nose and angled in, and stop short of the temple
        // the mood moves them (uExpr): knitting pulls the inner ends down and in, lifting raises the inner ends and a little of the rest
        float bIn = 1.0 - smoothstep(0.012, 0.052, q.x);
        float bSide = r.x > 0.0 ? uExpr2.x : uExpr2.y;
        vec2 qb = vec2(q.x + 0.0022 * uExpr.x * bIn, q.y + uExpr.x * (0.0078 * bIn - 0.0016) - uExpr.y * (0.0072 * bIn + 0.0022) - bSide * (0.0062 - 0.0026 * bIn));
        base *= 1.0 - 0.07 * hard * fineF * exp(-pow((ax - 0.03) / 0.02, 2.0) - pow((r.y - 1.6495) / 0.0055, 2.0));
        float bx = qb.x - 0.044, bd = min(segD(qb, vec2(0.0108, 1.6506), vec2(0.0395, 1.6566)), segD(qb, vec2(0.0395, 1.6566), vec2(0.0572, 1.6512)));
        bd = mix(bd, length(vec2(max(max(0.0145 - qb.x, qb.x - 0.0655), 0.0), qb.y - 1.6695 + (bx < 0.0 ? 9.0 : 20.0) * bx * bx)), soft);
        float bw = mix(mix(0.0044, 0.0041, soft), mix(0.0014, 0.0025, soft), smoothstep(0.012, 0.064, ax)) * mix(uFaceV.x, max(uFaceV.x, 0.55), soft * fineF), ab = max(fwidth(bd), 1e-4);
        // hairs run out along the brow, with a ragged edge, so it isn't one flat slab
        float browS = vn3(vec3(r.x * 240.0, r.y * 1500.0, 3.0));
        // (never paler than a dark line on their skin: grey or dyed hair left the brows a faint smear)
        vec3 browC = min(hair * mix(0.55, 1.15, browS * hard + 0.5 * soft), max(skin * mix(0.34, 0.15, soft * fineF), vec3(0.012)));
        base = mix(base, browC, (1.0 - smoothstep(bw, bw + ab, bd + mix(0.0014, 0.0003, soft) * (browS - 0.5))));
        // on the fine head, single hairs stand off a hard brow's edge
        { float bt = (qb.x * 0.8 + qb.y) / 0.0013; base = mix(base, browC, 0.8 * hard * fineF * step(0.55, fract(bt)) * (1.0 - smoothstep(0.25, 0.5, fwidth(bt))) * smoothstep(bw + 0.0017, bw + 0.0004, bd) * step(bw, bd) * step(0.45, fract(sin(floor(bt) * 12.9898 + uFace.w) * 43758.5))); }
        // a raised brow creases the forehead over it, in two short arcs
        if (bSide > 0.05) for (int i = 0; i < 2; i++) { float fy = 1.6715 + float(i) * 0.0068 + 0.004 * bSide - 3.0 * (ax - 0.034) * (ax - 0.034); base = mix(base, skin * 0.55, 0.55 * bSide * inkL(r.y - fy, 0.00042) * (1.0 - smoothstep(0.014, 0.024, abs(ax - 0.034)))); }
        // THE MOUTH, one drawing for every shape it can be in, in the jaw's moved coordinates: the upper lip's
        // edge, the opening under it, the lower lip under that. Lips in two tones with a stroke of light,
        // inked where they meet. Everything is measured from the corners in, so it closes up at any width.
        float mx = abs(vMouthP.x), my_ = vMouthP.y, op = uMouthA.x, wd = uMouthA.y, rd = uMouthA.z, pr = uMouthB.x;
        // a grin gives way to the sounds being made and comes back between them
        float grin = uSmile * (1.0 - 0.85 * clamp(2.0 * op + pr + 0.6 * uMouthB.y + rd, 0.0, 1.0)), W = mix(0.0238, 0.021, soft) * uFaceV.y * (1.0 + 0.3 * wd + 0.42 * grin - 0.44 * rd);
        float t2 = min(1.0, pow(mx / W, 2.0)), kk = 1.0 - t2, inW = step(mx, W), aL = max(fwidth(my_), 1e-4);
        // a man's line isn't straight: it dips at the middle, rises each side of that, falls to the corners, and one
        // corner sits a touch higher than the other
        float closedK = hard * (1.0 - grin) * (1.0 - op);
        // the mood: corners pulled down (uExpr.w), and the upper lip lifted off the eye-tooth (uSneer)
        float smk = uExpr2.w * sign(vMouthP.x);
        float yu = 1.5652 + 0.0016 * grin + (mix(-0.0007, 0.00045, soft) + 0.0044 * grin + 0.0012 * wd - 0.0085 * uExpr.w + 0.0064 * max(smk, 0.0) - 0.0014 * max(-smk, 0.0)) * t2 + 0.0026 * uSneer * exp(-pow((mx - 0.0085) / 0.006, 2.0))
          + closedK * (0.00085 * exp(-pow((mx - 0.0105) / 0.0075, 2.0)) - 0.0005 * exp(-pow(mx / 0.0042, 2.0)) + 0.0004 * t2 * sign(vMouthP.x));
        float gap = op * 0.0165 + grin * 0.0122, yl = yu - gap * pow(kk, mix(1.0, 0.6, rd));
        float hU = mix(0.0037, 0.0072, soft) * (1.0 - 0.4 * pr) * (1.0 - 0.3 * wd) * (1.0 - 0.25 * uAge) * (1.0 + 0.35 * rd);
        float hL = mix(0.0056, 0.0092, soft) * (1.0 - 0.45 * pr) * (1.0 - 0.25 * wd) * (1.0 - 0.2 * uAge) * (1.0 + 0.3 * rd);
        // the bow in the upper lip: a dip at the middle between two peaks
        float top = yu + hU * pow(kk, 0.7) - 0.0012 * exp(-pow(mx / 0.0042, 2.0)) + 0.0006 * exp(-pow((mx - 0.0075) / 0.005, 2.0));
        float bot = yl - hL * pow(kk, 0.6);
        // a man's are hardly a colour at all: the upper in shadow, the lower the skin warmed a little
        vec3 lipUp = mix(skin * mix(vec3(0.46, 0.3, 0.28), vec3(0.74, 0.36, 0.36), soft), uLipstick * 0.75, 0.75 * uFace.y);
        vec3 lipLo = mix(skin * mix(vec3(0.8, 0.55, 0.51), vec3(0.9, 0.5, 0.48), soft), uLipstick, 0.75 * uFace.y);
        // the shadow the upper lip's bow lays on itself, and the lower lip's light and the two creases at its middle
        lipUp *= 1.0 - 0.2 * smoothstep(yu + hU * 0.75, yu, my_);
        float lipLight = (1.0 - smoothstep(0.75, 1.0, length(vec2((vMouthP.x + 0.0035 * hard) / (W * mix(0.26, 0.5, soft)), (my_ - (yl - hL * 0.42)) / (hL * mix(0.13, 0.2, soft))))));
        lipLo = mix(lipLo, min(lipLo * 1.6 + 0.03, vec3(1.0)), mix(0.6, 0.85, soft) * lipLight);
        lipLo *= 1.0 - 0.14 * (1.0 - smoothstep(0.0003, 0.0007, abs(mx - 0.0052))) * smoothstep(yl, yl - hL * 0.3, my_) * smoothstep(yl - hL, yl - hL * 0.6, my_);
        lipLo *= 1.0 - 0.3 * smoothstep(yl - hL * 0.55, yl - hL, my_);
        // on the fine head the lips edge softly, the lower one most, with less ink round them and greyer teeth (fineF)
        base = mix(base, lipUp, inW * smoothstep(top + aL + 0.0004 * fineF, top - aL, my_) * step(yu, my_));
        base = mix(base, lipLo, inW * smoothstep(bot - aL - 0.0009 * fineF, bot + aL, my_) * step(my_, yl));
        // inside: dark, the top teeth hanging from the upper lip, the lower teeth if the jaw's right down, the tongue
        float inside = inW * step(yl, my_) * step(my_, yu);
        if (inside > 0.0) {
          vec3 inner = vec3(0.045, 0.016, 0.018) * mix(1.0, 1.7, smoothstep(0.0, 0.8, kk));
          float tH = mix(mix(0.0, 0.0044, uMouthB.y), gap * 0.86, grin), tE = yu - tH * pow(kk, 0.3);
          float tongueY = yl + gap * mix(0.2, 0.72, uMouthB.z) * pow(max(0.0, 1.0 - pow(mx / (W * 0.62), 2.0)), 0.5) * step(0.01, uMouthB.z + 0.3 * op);
          inner = mix(inner, skin * vec3(0.5, 0.22, 0.24), smoothstep(tongueY + aL, tongueY - aL, my_) * step(mx, W * 0.62));
          vec3 tooth = vec3(0.92, 0.9, 0.84) * mix(1.0, 0.62, smoothstep(0.45, 1.0, mx / W)) * (1.0 - 0.18 * fineF);
          // a line between each tooth, gone before it would turn to grey
          float tl = mx / 0.0064; tooth *= 1.0 - 0.3 * (1.0 - smoothstep(0.05, 0.1, abs(fract(tl + 0.5) - 0.5))) * (1.0 - smoothstep(0.2, 0.45, fwidth(tl)));
          inner = mix(inner, tooth, smoothstep(tE - aL, tE + aL, my_));
          float lE = yl + 0.002 * smoothstep(0.55, 0.9, op);
          inner = mix(inner, tooth * 0.8, smoothstep(lE + aL, lE - aL, my_) * step(mx, W * 0.5));
          base = mix(base, inner, inside);
        }
        // the ink: where the lips meet, swelling at the middle and gone at the corners, and round the opening
        vec3 lineM = mix(skin * vec3(0.07, 0.045, 0.042), min(lineS, skin * 0.13), soft);
        // the shadow under the lower lip is what shapes a man's mouth: a crescent, tight to the lip and deepest at the middle
        { float cw = W * 0.78, ck = max(0.0, 1.0 - pow(mx / cw, 2.0)), cTop = bot + 0.0002; deep(max(my_ - cTop, cTop - 0.0048 * ck - 0.0002 - my_), 0.9 * hard * step(mx, cw), base); }
        // swelling at the middle and thinning to nothing at the corners
        base = mix(base, lineM, 0.95 * inkL(my_ - yu, mix(mix(0.00098, 0.00095, soft) * (1.0 - t2 * t2 * hard) + 0.00005, mix(0.00095, 0.00035, sqrt(t2)), soft) * (1.0 + 0.5 * pr)) * step(mx, W + 0.0012 * soft));
        base = mix(base, lineM, 0.7 * step(0.0002, gap) * inkL(my_ - yl, 0.0004) * inW);
        base = mix(base, lineM, mix(0.5, 0.32 * (1.0 - 0.5 * fineF), soft) * inkL(my_ - top, 0.00028) * step(mx, W * 0.86));
        base = mix(base, lineM, mix(0.65, 0.35 * (1.0 - 0.6 * fineF), soft) * inkL(my_ - bot, 0.0003) * step(mx, W * 0.5));
        // the corner, tucked in, with a short tick when the face is set
        shape(length(vec2((mx - W - 0.0006) / mix(0.0012, 0.0022, soft), (my_ - yu) / mix(0.0022, 0.0028, soft))) - 1.0, mix(0.4, 0.55, soft), base);
        base = mix(base, skin * 0.5, (1.0 - soft) * (1.0 - grin) * (1.0 - op) * 0.7 * (1.0 - smoothstep(0.0003, 0.0006, segD(vec2(mx, my_), vec2(W + 0.0018, yu + 0.0016), vec2(W + 0.0034, yu - 0.0024)))));
        // the two ridges from the nose down to the bow
        shape(abs(ax - 0.0042 - 0.18 * (1.5845 - r.y)) - 0.0008, 0.3 * within(r.y, 1.5725, 1.5845), base);
        // SOLID FACIAL HAIR: each area a distance, the nearest of them drawn over a contact shadow, with a ragged
        // edge and streaks running down. It stops at the lips, which have to stay clear to move.
        if (dot(uBeardA, vec4(1.0)) + dot(uBeardB, vec3(1.0)) > 0.0) {
          float streak = vn3(vec3(r.x * 1100.0, r.y * 260.0, r.z * 1100.0)), nzB = vn3(r * 420.0), dB = 1.0;
          if (uBeardA.z > 0.5) { float yT = 1.5838 - 14.0 * ax * ax - 0.0022 * exp(-pow(ax / 0.0022, 2.0)), yB = 1.5716 - 12.0 * ax * ax; dB = min(dB, max(max(yB - r.y, r.y - yT), ax - 0.0318)); }
          if (uBeardA.y > 0.5) dB = min(dB, (length((q0 - vec2(0.0, 1.5395)) / vec2(0.0245, 0.0125)) - 1.0) * 0.0125);
          if (uBeardB.z > 0.5) dB = min(dB, segD(q0, vec2(0.0295, 1.5625), vec2(0.0225, 1.541)) - 0.0032);
          if (uBeardB.x > 0.5) dB = min(dB, (length((q0 - vec2(0.0, 1.5472)) / vec2(0.0058, 0.0052)) - 1.0) * 0.0052);
          if (uBeardB.y > 0.5) dB = min(dB, max((0.86 - length((q0 - vec2(0.0, 1.592)) / vec2(0.0775, 0.068))) * 0.06, r.y - 1.592));
          // a sideburn runs down from the hair in front of the ear, narrowing to a rounded end
          // (into a beard on the cheeks it keeps its width and runs down into it; alone it narrows to a rounded end)
          if (uBeardA.w > 0.5) { float jn = step(0.5, uBeardA.x), sw = mix(mix(0.0035, 0.0115, jn), 0.0115, smoothstep(1.578, 1.635, r.y)); dB = min(dB, max(abs(r.z - 0.0115 - 0.1 * (1.64 - r.y)) - sw, 1.576 - 0.02 * jn - r.y)); }
          if (uBeardA.x > 0.5) { float clearM = (length(vec2(mx / (W + 0.0045), (my_ - 0.5 * (yu + yl)) / (0.5 * gap + 0.0105))) - 1.0) * 0.01; dB = min(dB, max(max(r.y - 1.5685 - 0.95 * max(0.0, ax - 0.033), -clearM), 0.004 + 0.55 * (1.6 - r.y) - r.z)); }
          float lipIn = inW * step(bot, my_) * step(my_, top), inside2 = 1.0 - lipIn;
          shape(dB - 0.0014, 0.6 * inside2, base);
          float aB = max(fwidth(dB), 1e-4), dE = dB + 0.0014 * (nzB - 0.5) + 0.0011 * (streak - 0.5);
          base = mix(base, hair * mix(0.8, 1.5, streak), inside2 * (1.0 - smoothstep(-aB, aB, dE)));
        }
        // a big smile pushes lines into the cheeks and round the eyes
        if (uSmile > 0.0) {
          float fold1 = min(segD(q0, vec2(0.0185, 1.5945), vec2(0.0345, 1.5775)), segD(q0, vec2(0.0345, 1.5775), vec2(0.0372, 1.5655)));
          base = mix(base, skin * 0.5, uSmile * 0.85 * (1.0 - smoothstep(0.0004, 0.0009, fold1)));
          base = mix(base, skin * 0.55, uSmile * 0.7 * (1.0 - smoothstep(0.0003, 0.0006, segD(q0, vec2(0.0512, 1.6365), vec2(0.0555, 1.6345)))));
          base = mix(base, skin * 0.55, uSmile * 0.7 * (1.0 - smoothstep(0.0003, 0.0006, segD(q0, vec2(0.0505, 1.6325), vec2(0.054, 1.629)))));
          base = mix(base, skin * 0.6, uSmile * 0.6 * inkL(r.y - (1.6305 + 30.0 * (ax - 0.0312) * (ax - 0.0312)), 0.0005) * step(abs(ax - 0.0312), 0.013));
        }
        // a man's face in ink: nose to mouth, the two lines between the brows, the forehead, the cheek and the chin.
        // A mood deepens them: the lines between the brows when they knit, nose to mouth in a sneer
        form(q0, vec2(0.0205, 1.592), vec2(0.0305, 1.5745), 0.0016, 0.0007, 0.003, min(1.0, hard * (1.0 - uSmile) * 0.48 + 0.6 * uSneer), base);
        form(q0, vec2(0.0082, 1.669), vec2(0.0064, 1.657), -0.0008, 0.00062, 0.0018, min(1.0, hard * 0.25 + 0.7 * uExpr.x), base);
        // lifted inner brows wrinkle the middle of the forehead, in short curved lines
        if (uExpr.y > 0.05) for (int i = 0; i < 3; i++) { float fy = 1.6745 + float(i) * 0.0072 - 1.2 * ax * ax; base = mix(base, skin * 0.55, 0.6 * uExpr.y * inkL(r.y - fy, 0.00045) * (1.0 - smoothstep(0.012, 0.03 - float(i) * 0.004, ax))); }
        // a sneer wrinkles the bridge of the nose across
        if (uSneer > 0.05) for (int i = 0; i < 2; i++) { float ny = 1.6365 + float(i) * 0.0045; base = mix(base, skin * 0.5, 0.65 * uSneer * inkL(r.y - ny - 2.0 * ax * ax, 0.0004) * (1.0 - smoothstep(0.004, 0.0075, ax))); }
        // the mouth's corners pulled down leave a short line off each
        if (uExpr.w > 0.05) base = mix(base, skin * 0.5, 0.6 * uExpr.w * (1.0 - smoothstep(0.0003, 0.0006, segD(vec2(mx, my_), vec2(W + 0.0008, yu - 0.0012), vec2(W + 0.0022, yu - 0.0062)))));
        // (the chin's dimple is on the faint layer below, where it goes with the light, not an inked stroke)
        // a hard face's weather on the fine head: three short strokes on one cheek
        if (fineF > 0.5) {
          for (int i = 0; i < 3; i++) { float o = float(i) * 0.0042; base = mix(base, lineS, 0.8 * hard * uGrit * step(r.x, 0.0) * (1.0 - smoothstep(0.00035, 0.0007, segD(q0, vec2(0.0405 + o, 1.6135 - 0.3 * o), vec2(0.0452 + o, 1.6055 - 0.3 * o))))); }
          // the hairlines (gFaint): under the cheekbone, the front of the jaw muscle, the socket's lower rim, the brow
          // ridge, the lit side of the nose's bridge, and crow's feet, written out (never read off the body's table
          // from here: a second place calling that loop took the GPU process down)
          shape(length((q0 - vec2(0.051, 1.5865)) / vec2(0.013, 0.021)) - 1.0, 0.1 * hard * (1.0 - 0.7 * uSoma.z), base);
          base *= 1.0 + 0.09 * hard * (1.0 - smoothstep(0.8, 1.0, length((q0 - vec2(0.056, 1.613)) / vec2(0.015, 0.0065))));
          float fk = mix(1.0, 0.45, soft) * (1.0 - 0.6 * uSoma.z), fw = 0.00042;
          gPx = max(max(fwidth(q0.x), fwidth(q0.y)), 1e-5);
          float fa = faintL(min(segD(q0, vec2(0.0605, 1.6155), vec2(0.049, 1.6005)), segD(q0, vec2(0.049, 1.6005), vec2(0.0385, 1.5895))), fw);
          fa = max(fa, 0.6 * hard * faintL(segD(q0, vec2(0.0565, 1.574), vec2(0.0485, 1.553)), fw));
          fa = max(fa, faintL(min(segD(q0, vec2(0.0165, 1.6315), vec2(0.026, 1.6245)), segD(q0, vec2(0.026, 1.6245), vec2(0.0375, 1.6225))), fw * 0.9));
          fa = max(fa, hard * faintL(abs(r.y - (1.6685 - 7.0 * (ax - 0.03) * (ax - 0.03))), fw) * within(ax, 0.013, 0.05));
          fa = max(fa, faintL(min(segD(vec2(-r.x, r.y), vec2(0.0052, 1.6405), vec2(0.0074, 1.612)), segD(vec2(-r.x, r.y), vec2(0.0074, 1.612), vec2(0.0058, 1.6002))), fw));
          fa = max(fa, hard * faintL(min(segD(q0, vec2(0.0478, 1.6418), vec2(0.0535, 1.6442)), segD(q0, vec2(0.0478, 1.6378), vec2(0.0528, 1.6352))), fw * 0.8));
          // (the cheekbone's underside, back and low on the side of the face, as a line that goes with the light)
          fa = max(fa, hard * faintL(segD(q0, vec2(0.046, 1.6005), vec2(0.0665, 1.6085)), fw));
          // (and, since the head has a program of its own: the temple, round the chin, under the lower lip, one
          // across the forehead, the fold off the mouth's corner)
          fa = max(fa, hard * faintL(segD(q0, vec2(0.0615, 1.673), vec2(0.0655, 1.65)), fw));
          fa = max(fa, hard * faintL(abs(length((q0 - vec2(0.0, 1.5415)) / vec2(0.0175, 0.0115)) - 1.0) * 0.0115, fw) * step(r.y, 1.5405) * step(0.006, ax));
          fa = max(fa, faintL(segD(q0, vec2(0.0125, 1.5535), vec2(0.0215, 1.5565)), fw * 0.9));
          fa = max(fa, hard * faintL(abs(r.y - (1.6835 - 2.5 * ax * ax)), fw) * step(ax, 0.032) * step(0.004, abs(ax - 0.012)));
          fa = max(fa, hard * faintL(segD(q0, vec2(0.0338, 1.5725), vec2(0.0362, 1.5605)), fw));
          // the chin's dimple: short, and faint enough to go in the light
          fa = max(fa, 0.8 * hard * (1.0 - uSoma.z) * faintL(segD(q0, vec2(0.0, 1.5475), vec2(0.0, 1.5405)), fw));
          gFaint = max(gFaint, 0.65 * fk * fa);
        }
        // a full face: the fold under the chin, the jowl off the mouth's corner, puffed under the eye
        form(q0, vec2(0.0, 1.5335), vec2(0.056, 1.5475), -0.008, 0.0007, 0.0055, uSoma.z * 0.6, base);
        form(q0, vec2(0.02, 1.63), vec2(0.05, 1.629), -0.003, 0.0004, 0.0018, uSoma.z * 0.55, base);
        // the nose: light down the bridge and on the tip, each wing drawn as a short arc, a crease off it
        base *= 1.0 + mix(0.09, 0.02, soft) * step(ax, 0.0016 + 0.05 * (1.646 - r.y)) * within(r.y, 1.612, 1.646);
        base *= 1.0 + mix(0.2, 0.09, soft) * (1.0 - smoothstep(0.9, 1.0, length(vec2(r.x / mix(0.0062, 0.0052, soft), (r.y - 1.6005) / 0.0058))));
        vec2 wv = q0 - vec2(mix(0.0135, 0.0105, soft), 1.5925);
        float wing = inkL(length(wv) - mix(0.0072, 0.0054, soft), 0.00045 * (1.0 + 0.35 * fineF) * (1.0 + 0.7 * hard * step(0.0, r.x))) * step(0.0, wv.x) * step(-0.0058, wv.y) * step(wv.y, 0.0046);
        base = mix(base, lineS, mix(0.9, 0.5, soft) * wing);
        // the nose drawn, as a comic draws one: a line down the side of the bridge away from the light (their left),
        // turning under the tip, and a short stroke under the tip itself. (Near opaque: in linear light a line at 0.7
        // lets enough skin through to show as a pale brown)
        float nb = min(segD(r.xy, vec2(0.0052, 1.6405), vec2(0.0074, 1.612)), segD(r.xy, vec2(0.0074, 1.612), vec2(0.0058, 1.6002)));
        base = mix(base, lineS, mix(1.0, 0.5, soft) * (1.0 - smoothstep(0.00085, 0.00085 + max(fwidth(nb), 1e-4), nb)));
        float nt = segD(q0, vec2(0.0, 1.5928), vec2(0.0046, 1.5936));
        base = mix(base, lineS, mix(0.95, 0.6, soft) * (1.0 - smoothstep(0.0007, 0.0007 + max(fwidth(nt), 1e-4), nt)));
                // age: lines across the forehead, deep folds from the nose, bags under the eyes, jowls
        if (uAge > 0.0) {
          vec3 lineC = skin * 0.5; float ak = 0.75 * uAge;
          for (int i = 0; i < 3; i++) { float fy = 1.672 + float(i) * 0.0085 + 0.012 * ax * ax / 0.003 * 0.1; base = mix(base, lineC, ak * inkL(r.y - fy, 0.0005) * step(ax, 0.052 - float(i) * 0.008)); }
          base = mix(base, lineC, ak * (1.0 - smoothstep(0.0004, 0.0008, segD(q0, vec2(0.0235, 1.5885), vec2(0.0345, 1.5575)))));
          base = mix(base, lineC, ak * (1.0 - smoothstep(0.0003, 0.0007, segD(q0, vec2(0.0295, 1.5535), vec2(0.0385, 1.5425)))));
          base = mix(base, lineC, ak * inkL(r.y - (1.6235 + 22.0 * (ax - 0.0312) * (ax - 0.0312)), 0.0005) * step(abs(ax - 0.0312), 0.015));
          base = mix(base, lineC, ak * (1.0 - smoothstep(0.0003, 0.0006, segD(q0, vec2(0.052, 1.64), vec2(0.06, 1.645)))));
          base = mix(base, lineC, ak * (1.0 - smoothstep(0.0003, 0.0006, segD(q0, vec2(0.052, 1.636), vec2(0.06, 1.634)))));
        }
        // grit: grime with a broken edge, a scar for each step of it (through a brow, across a cheek, on the chin), and
        // on a hard face the crease off the eye's outer corner
        if (uGrit > 0.02) {
          float sd = uFace.w;
          // grime kept to the face's edges (the jaw, the temples, the hairline), the middle of it wiped clean
          float dn = vn3(vec3(r.x * 210.0 + sd, r.y * 180.0, sd * 0.37)) * 0.7 + vn3(vec3(r.x * 520.0, r.y * 480.0 + sd, 1.0)) * 0.3;
          float rim = max(max(smoothstep(0.04, 0.065, ax), smoothstep(1.565, 1.545, r.y)), smoothstep(1.675, 1.695, r.y));
          float dirt = smoothstep(0.74 - 0.12 * uGrit, 0.765 - 0.12 * uGrit, dn) * rim;
          base = mix(base, base * vec3(0.76, 0.68, 0.6), dirt * min(1.0, uGrit * 1.3) * 0.45);
          for (int i = 0; i < 3; i++) {
            if (float(i) > uGrit * 3.0 - 0.4) break;
            float h1 = fract(sin(sd * 12.9 + float(i) * 78.2) * 43758.5), h2 = fract(sin(sd * 4.1 + float(i) * 31.7) * 2371.3);
            if (sx != (h1 < 0.5 ? 1.0 : -1.0)) continue;
            vec2 a = i == 0 ? vec2(0.031 + 0.012 * h2, 1.675) : i == 1 ? vec2(0.048 + 0.016 * h2, 1.613) : vec2(0.005 + 0.008 * h2, 1.552);
            vec2 b = i == 0 ? vec2(0.026 + 0.012 * h1, 1.646) : i == 1 ? vec2(0.062 + 0.012 * h1, 1.58) : vec2(0.017 + 0.006 * h1, 1.534);
            float d = segD(q0, a, b), aa = max(fwidth(d), 1e-5), w = 0.00105;
            base = mix(base, skin * vec3(1.14, 0.97, 0.94) + 0.025, 1.0 - smoothstep(w * 0.55, w * 0.55 + aa, d));
            base = mix(base, skin * 0.42, inkL(d - w, 0.00022));
          }
          float crow = smoothstep(0.55, 0.85, uGrit) * hard;
          for (int i = 0; i < 2; i++) base = mix(base, skin * 0.5, crow * 0.8 * (1.0 - smoothstep(0.00025, 0.0005, segD(q0, vec2(0.0478, 1.6425 - 0.0042 * float(i)), vec2(0.0555, 1.6448 - 0.0085 * float(i))))));
          base = mix(base, skin * 0.55, crow * 0.6 * inkL(r.y - (1.6268 + 18.0 * (ax - 0.0305) * (ax - 0.0305)), 0.00035) * step(abs(ax - 0.0305), 0.012));
        }
        // the upper lid: one heavy tapering shape cutting the top of the iris, with a flick at the outer corner
        float lid = mix(eyeT + eT * eyeK, 1.6352 + 9.0 * ex * ex, blinkS), lw = (1.0 + 0.45 * hard) * mix(mix(0.0023, 0.0009, smoothstep(0.0, 0.0152, abs(ex + 0.002))), mix(0.001, 0.0021, smoothstep(-0.012, 0.014, ex)), soft) * smoothstep(0.0, 0.3, eyeK);
        // a man's lid is a shape of its own over the eye, a heavy fold
        deep(max(r.y - (lid + 0.0034 * eyeK + 0.0006), lid - r.y), 0.22 * hard * step(abs(ex), eW), base);
        base = mix(base, lineS, (1.0 - uRealEye) * inkL(r.y - lid + lw * 0.7, lw) * step(abs(ex), eW - 0.0002));
        // over a real eye the line sits on the skin along the top of the opening, thick at the middle and tapering
        // to both corners, and the lower lid is a thin line that stops short of the inner corner
        base = mix(base, lineS, uRealEye * inkL(r.y - lid - lw * mix(0.42, 0.5, soft), lw * mix(0.5, 0.75, soft)) * step(abs(ex), eW + 0.0006));
        base = mix(base, mix(skin * 0.2, lineS, 0.5), uRealEye * mix(0.8, 0.9, soft) * inkL(r.y - (eyeT - eB * eyeK) + 0.0003, 0.00034) * step(abs(ex - 0.003), eW - 0.004));
        // raised cheeks crease the skin under the eye
        base = mix(base, skin * 0.5, 0.6 * uExpr2.z * inkL(r.y - (eyeT - eB * eyeK - 0.0034 + 14.0 * ex * ex), 0.00042) * step(abs(ex), 0.013));
        // the flick: down off the outer corner, or on a soft eye a short wing up, thick at its root
        vec2 f0 = vec2(mix(0.0494, 0.0478, soft), mix(1.6417, 1.6423, soft)), f1 = vec2(mix(0.0531, 0.0556, soft), mix(1.6398, 1.6466, soft));
        float fl = segD(q0, f0, f1), af = max(fwidth(fl), 1e-4), flw = mix(0.0006, mix(0.0012, 0.0002, clamp(dot(q0 - f0, f1 - f0) / dot(f1 - f0, f1 - f0), 0.0, 1.0)), soft);
        base = mix(base, lineS, soft * (1.0 - smoothstep(flw, flw + af, fl)));
        // a soft eye's lower lid
        base = mix(base, skin * 0.5, (1.0 - uRealEye) * mix(0.5, 0.7, soft) * inkL(r.y - (eyeT - eB * eyeK), 0.00035) * step(abs(ex), eW));
        base = mix(base, mix(lineS, skin * 0.62, soft), mix(0.9, 0.7, soft) * inkL(r.y - (lid + mix(0.0052, 0.0034, soft) - 12.0 * ex * ex), 0.0005) * step(abs(ex), 0.016));
        base = mix(base, skin * 0.55, (1.0 - soft) * 0.25 * inkL(r.y - (1.6285 + 26.0 * ex * ex), 0.0006) * step(abs(ex + 0.002), 0.013));
        base = mix(base, skin * 0.7, (1.0 - soft) * 0.55 * inkL(ax - 0.0055 - 0.3 * (r.y - 1.652), 0.0006) * within(r.y, 1.646, 1.664));
      }
    }
    // the scalp under the hair's edge, the hair's colour
    float hl = uSculpt > 0.5 ? hairlineSculpt(r) : hairlineAt(r);
    // sculpted, the shell's own colour, so its stepped edge doesn't show on pale hair
    // sculpted, the line breaks into short points running down onto the skin
    if (uSculpt > 0.5 && uFace.z > 0.5) { float ha = atan(r.x, r.z - 0.0), tri = abs(fract(ha * 4.1 + 0.9 * vn3(vec3(ha * 3.0, 2.0, uFace.w))) - 0.5) * 2.0; hl -= 0.0062 * pow(tri, 3.0) * (0.45 + vn3(vec3(ha * 11.0, 1.0, uFace.w))) * smoothstep(1.25, 0.75, abs(ha)); }
    base = mix(base, uSculpt > 0.5 ? (uFace.z < 0.5 ? mix(skin * 0.72, hair * 0.75, 0.5) : hair * 0.75) : hair * 0.9, smoothstep(hl - 0.0012, hl + 0.0012, r.y) * (uFace.z > 4.5 ? skulletPaint(r, uFace.w) : 1.0));
    if (uSculpt > 0.5) { if (uFace.z > 0.5) base = mix(base, napeShort(r, skin, hair, base), step(hl, r.y)); napeFade(r, skin, hair, uFace.w, base); }
    base *= 1.0 - 0.18 * smoothstep(1.534, 1.522, r.y);
#endif
#if FIG_FEAT
  } else if (s == ${FIG_SLOT.ear}) {
    // a modelled ear (actor-head.js addEarFine) carries 2 plus its bowl's depth: only the bowl's shade is painted on it
    float fineE = step(1.5, vAux), hol = vAux - 2.0 * fineE;
    base = skin * vec3(1.03, 0.94, 0.92) * (1.0 - (uSculpt > 0.5 ? mix(0.62, 0.4, fineE) : 0.3) * hol);
    // the rim of the ear's bowl, drawn
    if (uSculpt > 0.5 && fineE > 0.5) {
      skinPaint(vRest, 0.5 * (1.0 - uFaceV.w), base);
      // the modelled ear's two folds, drawn
      float ca = cos(0.2), sa = sin(0.2); vec2 e0 = vec2(vRest.z + 0.014, vRest.y - 1.62), ep = vec2(ca * e0.x + sa * e0.y, -sa * e0.x + ca * e0.y);
      form(ep, vec2(0.0085, 0.0125), vec2(-0.0105, -0.008), 0.0095, 0.0006, 0.0028, 0.8, base);
      form(ep, vec2(0.0005, 0.0125), vec2(-0.0035, -0.0085), 0.003, 0.0005, 0.0016, 0.6, base);
    }
    else if (uSculpt > 0.5) {
      base = mix(base, skin * 0.6, 0.4 * inkL(vAux - 0.4, 0.035));
      // its folds, in metres from its middle, turned to stand up straight: the rim, the fold inside it, the bowl, the flap at the front
      float ca = cos(0.2), sa = sin(0.2); vec2 e0 = vec2(vRest.z + 0.014, vRest.y - 1.62), ep = vec2(ca * e0.x + sa * e0.y, -sa * e0.x + ca * e0.y);
      skinPaint(vRest, 0.7 * (1.0 - uFaceV.w), base);
      deep(length((ep - vec2(0.0015, -0.0025)) / vec2(0.0072, 0.0105)) - 1.0, 0.8, base);
      deep(length((ep - vec2(0.0035, -0.004)) / vec2(0.0042, 0.0062)) - 1.0, 0.7, base);
      form(ep, vec2(0.0085, 0.0125), vec2(-0.0105, -0.008), 0.0095, 0.0006, 0.0028, 0.9, base);
      form(ep, vec2(0.0005, 0.0125), vec2(-0.0035, -0.0085), 0.003, 0.0005, 0.0016, 0.6, base);
      base *= 1.0 + 0.14 * (1.0 - smoothstep(0.8, 1.0, length((ep - vec2(0.0088, -0.0055)) / vec2(0.0028, 0.0042))));
    }
  } else if (s == ${FIG_SLOT.neck}) {
    // the jaw's shadow on the throat
    base = skin * (1.0 - 0.3 * smoothstep(1.49, 1.535, vRest.y) * smoothstep(-0.02, 0.025, vRest.z));
    // the jaw's shadow as a shape, its edge following the jaw round the throat
    if (uSculpt > 0.5 && uBeardA.x > 0.5) base = mix(base, hair * 0.5, smoothstep(1.498, 1.508, vRest.y + 0.3 * vRest.z) * smoothstep(-0.02, 0.02, vRest.z));
    if (uSculpt > 0.5) {
      skinPaint(vRest, 0.7 * (1.0 - uFaceV.w), base);
      // stubble runs down under the jaw onto the throat, thinning out above the Adam's apple
      { float on = step(0.01, uFaceV.z + 0.45 * uGrit * (1.0 - uFaceV.w)) * (1.0 - uFaceV.w) * step(0.1, vAux);
        float area = smoothstep(1.492 + 0.012 * (vn3(vRest * 140.0) - 0.5), 1.528, vRest.y) * smoothstep(-0.02, 0.02, vRest.z);
        vec3 bc = min(uCol[4], vec3(0.09));
        base = mix(base, mix(skin * vec3(0.72, 0.66, 0.66), bc, 0.3), 0.4 * on * area);
        float nf = smoothstep(0.62, 0.66, vn3(vec3(vRest.x * 2200.0, vRest.y * 1500.0, vRest.z * 2200.0)) - 0.09 * (vn3(vRest * 75.0) - 0.5));
        base = mix(base, bc, 0.7 * on * area * nf); }
      // the neck sits under the jaw, a shade down from the face
      base *= 0.92;
      // the fine head's neck (aux 0.25) has its ridges and notch in the geometry, so their shapes are held back
      float nk = 1.0 - step(0.1, vAux);
      shape(1.503 + 0.32 * max(0.0, -vRest.z - 0.01) + 0.9 * vRest.x * vRest.x - vRest.y, 0.9 * (0.5 + 0.5 * nk), base);
      // under the fine head, a hard face's jaw throws a flat dark shape on the throat, its lower edge broken
      // (a shade of the skin: at near black, under a head that now stands higher on its neck, it was a dark collar)
      // (its edge follows the jaw: level under the chin, then climbing behind the jaw's corner up to the foot of the ear,
      // so the jaw reads as standing in front of the neck all the way up, as a profile is drawn)
      { float je = 1.516 + 0.42 * max(0.0, 0.012 - vRest.z) + 1.5 * max(0.0, -0.012 - vRest.z) + 1.2 * vRest.x * vRest.x * step(-0.012, vRest.z) + 0.004 * (vn3(vRest * 150.0) - 0.5);
        base = mix(base, skin * vec3(0.4, 0.27, 0.25), 0.9 * (1.0 - uFaceV.w) * (1.0 - nk) * smoothstep(je - 0.0012, je + 0.0012, vRest.y) * smoothstep(-0.075, -0.05, vRest.z)); }
      // the sternomastoids (actor-head.js addNeck): a flat shadow along the throat side of each, from behind
      // the ear to the notch, and the notch itself; a man's Adam's apple, lit on top and shadowed under
      float ph = atan(vRest.z + 0.015, vRest.x), t = clamp((1.575 - vRest.y) / 0.137, 0.0, 1.0);
      float env = smoothstep(1.43, 1.46, vRest.y) * (1.0 - smoothstep(1.55, 1.585, vRest.y)), hard = 1.0 - uFaceV.w, nkPx = max(fwidth(vRest.y), 1e-5);
      for (int k = 0; k < 2; k++) {
        float at = k == 0 ? -0.32 + 1.6908 * t : 3.4616 - 1.6908 * t, d = atan(sin(ph - at), cos(ph - at)) * (k == 0 ? 1.0 : -1.0);
        shape(abs(d - 0.32) - 0.15, 0.85 * env * mix(0.55, 1.0, hard) * (0.2 + 0.8 * nk), base);
        gFaint = max(gFaint, env * (1.0 - nk) * mix(0.5, 1.0, hard) * (1.0 - smoothstep(0.0005, 0.0005 + nkPx * 1.2, abs(d - 0.17) * 0.05)));
      }
      deep(length(vec2(vRest.x / 0.016, (vRest.y - 1.445) / 0.012)) - 1.0, 0.5 * step(0.0, vRest.z) * (0.5 + 0.5 * nk), base);
      // slack skin: two cords from under the chin that spread to the collarbones, and creases round the throat
      if (uSlack > 0.0 && vRest.z > 0.0) {
        float ty = clamp((1.522 - vRest.y) / 0.07, 0.0, 1.0), cx = mix(0.0085, 0.021, ty), wb = 0.0012 * (vn3(vRest * 260.0) - 0.5), in1 = smoothstep(0.0, 0.12, ty) * (1.0 - smoothstep(0.75, 1.0, ty)), ax1 = abs(vRest.x + wb);
        base = mix(base, skin * vec3(0.5, 0.38, 0.35), 0.9 * uSlack * in1 * smoothstep(cx, cx + 0.0008, ax1) * (1.0 - smoothstep(cx + 0.004, cx + 0.0048, ax1)));
        base = mix(base, skin * 0.25, uSlack * in1 * inkL(ax1 - cx, 0.0006));
        for (int k = 0; k < 2; k++) base = mix(base, skin * 0.35, 0.9 * uSlack * inkL(vRest.y - (1.494 - 0.019 * float(k) - 5.0 * vRest.x * vRest.x + wb), 0.00045) * step(ax1, 0.026 + 0.006 * float(k)) * step(cx, ax1));
      }
      vec2 ap = vec2(vRest.x / 0.011, (vRest.y - 1.505) / 0.014);
      base *= 1.0 + 0.1 * hard * step(0.0, vRest.z) * (1.0 - smoothstep(0.6, 1.0, length(ap - vec2(0.0, 0.35))));
      shape(length(ap - vec2(0.0, -0.55)) - 0.75, 0.35 * hard * step(0.0, vRest.z), base);
    }
  } else if (s == ${FIG_SLOT.hair} && vAux > 0.5) {
    // a lock: dark at its root and along its edges, a stroke of light down its middle
    float lseed = vAux * 31.0, u = vUv.x, t = vUv.y;
    // (on the sculpted figure the locks are nearly one tone: a lock lighter or darker than its neighbour made each a slab)
    base = hair * (uSculpt > 0.5 ? 0.95 + 0.1 * hh(lseed) : 0.86 + 0.28 * hh(lseed)) * mix(0.72, 1.1, smoothstep(0.0, 0.4, t));
    base += hair * 1.5 * (1.0 - smoothstep(0.1, 0.42, abs(u - 0.4))) * smoothstep(0.15, 0.42, t) * (1.0 - smoothstep(0.5, 0.85, t));
    base = mix(base, hair * 0.08, uSculpt > 0.5 ? 0.9 * smoothstep(0.84, 0.93, u) : smoothstep(0.68, 0.9, u));
    // soft streaks down the lock: hard lines across a lock's few columns draw a maze on pale hair
    if (uSculpt > 0.5) {
      base *= 0.84 + 0.32 * vn3(vec3(u * 6.0, t * 1.1, lseed));
      // and, as a comic inks hair: a hard-edged stroke of light down the lock's lit side, tapering to both ends, and
      // two strands drawn along it, each lock's a little differently placed
      float lk = hh(lseed + 3.0), band = (1.0 - smoothstep(0.1, 0.13, abs(u - 0.36 - 0.1 * lk))) * smoothstep(0.14, 0.24, t) * (1.0 - smoothstep(0.52, 0.72, t));
      base = mix(base, hair * 2.6 + vec3(0.05, 0.035, 0.02), 0.75 * band);
      float st = min(abs(u - 0.2 - 0.08 * lk), abs(u - 0.6 + 0.07 * lk));
      base = mix(base, hair * 0.1, 0.7 * (1.0 - smoothstep(0.012, 0.03, st)) * smoothstep(0.08, 0.3, t) * (1.0 - smoothstep(0.75, 0.95, t)));
      // (and combed through: fine lines all the way across it, each lock's set a little off its neighbour's)
      { float cb = (fract(u * 7.0 + 3.0 * lk) - 0.5) / 7.0, ac = max(fwidth(u), 1e-4);
        base = mix(base, hair * 0.2, 0.38 * (1.0 - smoothstep(0.004, 0.004 + ac, abs(cb))) * (1.0 - smoothstep(0.03, 0.09, ac * 7.0)) * smoothstep(0.05, 0.2, t) * (1.0 - smoothstep(0.8, 0.97, t))); }
      // (and two lighter ones between, starting and stopping short, so a broad lock reads as hair and not a plank)
      float st2 = min(abs(u - 0.42 - 0.07 * hh(lseed + 5.0)), abs(u - 0.76 + 0.05 * lk)), t0 = 0.2 + 0.25 * hh(lseed + 7.0);
      base = mix(base, hair * 0.14, 0.5 * (1.0 - smoothstep(0.008, 0.024, st2)) * smoothstep(t0, t0 + 0.12, t) * (1.0 - smoothstep(0.7, 0.92, t)));
    }
    mat = uSurf[${FIG_SLOT.skin}];
  } else if (s == ${FIG_SLOT.hair}) {
    // a crop is stubble over the scalp, thinning to skin at its edge, not a cap
    float cropK = uFace.z < 0.5 ? 0.55 + 0.45 * smoothstep(0.0, 0.03, vRest.y - hairlineSculpt(vRest)) : 1.0;
    base = uSculpt > 0.5 ? mix(skin * 0.72, hair * 0.75, cropK * (uFace.z < 0.5 ? 0.45 + 0.75 * vn3(vRest * 620.0) : 1.0)) : hair * (0.82 + 0.2 * hh(floor(atan(vRest.x, vRest.z) * 40.0) + uFace.w));
    if (uSculpt > 0.5 && uFace.z > 0.5 && vAux < 0.5) base = napeShort(vRest, skin, hair, base);
    // a skullet's dome: bare skin, a little ruddy, with a comic's hard shine on top
    if (uFace.z > 4.5) {
      float hk = skulletPaint(vRest, uFace.w);
      vec3 dome = skin * vec3(1.04, 0.95, 0.92);
      float sh = length((vRest.xz - vec2(0.018, 0.012)) / vec2(0.026, 0.038)) + 4.0 * max(0.0, 1.735 - vRest.y);
      dome = mix(dome, min(vec3(1.0), skin * 1.45 + 0.08), 1.0 - smoothstep(0.85, 1.0, sh));
      // the hair that's left on the sides is cropped short: the scalp shows through it
      vec3 crop = mix(skin * 0.72, hair * 0.8, 0.55 + 0.45 * vn3(vRest * 620.0));
      base = mix(dome, uSculpt > 0.5 ? crop : base, hk);
    }
#endif
  }
  // a portrait (face-portrait.js) where the head faces the front, and under the jaw
  if (uPortOn > 0.5 && s != ${FIG_SLOT.eye} && s != ${FIG_SLOT.lid}) {
    vec4 pc = texture(uPortrait, (vRest.xy - vec2(${f4(PORTRAIT.x0)}, ${f4(PORTRAIT.y0)})) * vec2(${f4(1 / (PORTRAIT.x1 - PORTRAIT.x0))}, ${f4(1 / (PORTRAIT.y1 - PORTRAIT.y0))}));
    vec3 pn = normalize(toB * n);
    float pw = smoothstep(0.28, 0.58, pn.z - 0.9 * min(pn.y, 0.0) * smoothstep(1.56, 1.535, vRest.y)) * step(0.0, vRest.z) * pc.a;
    base = mix(base, pc.rgb, pw);
    gFaint *= 1.0 - pw;
  }
#endif
  float ink = 0.0;
  // (a claw carries its finger's tag, so it folds with the finger: figure.js clawMesh)
  int piece = s == ${FIG_SLOT.horn} && vAux < -0.5 ? ${FIG_PIECE.claw} : int(vAux + 0.5);
#if FIG_HEAD == 0
#if FIG_CLOTH
  if (s == ${FIG_SLOT.top} || s == ${FIG_SLOT.legs} || s == ${FIG_SLOT.shoes} || s == ${FIG_SLOT.collar} || s == ${FIG_SLOT.gear} || s == ${FIG_SLOT.pad} || s == ${FIG_SLOT.cloak} || s == ${FIG_SLOT.shirt})
    ink = paintCloth(s == ${FIG_SLOT.shirt} ? ${FIG_SLOT.top} : s, piece, vRest, base, mat);
  if (s == ${FIG_SLOT.top} || s == ${FIG_SLOT.collar} || s == ${FIG_SLOT.legs} || s == ${FIG_SLOT.shoes} || s == ${FIG_SLOT.cloak} || s == ${FIG_SLOT.hat})
    ink = max(ink, fabricPaint(s, vRest, base, mat));
  if (s == ${FIG_SLOT.top} || s == ${FIG_SLOT.shirt} || s == ${FIG_SLOT.legs}) { clothFolds(s, piece, vRest, base); clothTension(s, piece, vRest, base); }
  if (s == ${FIG_SLOT.top} || s == ${FIG_SLOT.legs}) ink = max(ink, hangFolds(s, piece, vRest, base));
  // a cap: its two front panels in their own colour with a seam down the middle and round their edge, the underside
  // of the brim in its own, a button on top, and the badge on the front
  if (s == ${FIG_SLOT.hat}) {
    float ang = atan(vRest.x, vRest.z + 0.01), brimY = 1.684;
    bool crown = piece == ${FIG_PIECE.hat} && vRest.y > brimY - 0.006;
    if (uHatU.x >= 0.0 && piece == ${FIG_PIECE.billUnder}) base = uHatU;
    if (uHatF.x >= 0.0 && crown) {
      float panel = 1.0 - smoothstep(0.72, 0.735, abs(ang));
      base = mix(base, uHatF, panel);
      ink = max(ink, 0.8 * max(inkL(abs(ang) - 0.728, 0.012), inkL(vRest.x, 0.00035) * step(0.0, vRest.z) * step(1.742, vRest.y)));
    }
    if (uHatU.x >= 0.0 && piece == ${FIG_PIECE.hat} && !crown && vRest.y < 1.676) base = uHatU;
    // the peak's stitching: rows of it following the curve of its front edge
    if (piece == ${FIG_PIECE.bill}) ink = max(ink, 0.35 * inkL(fract(length(vec2(vRest.x, (vRest.z + 0.01) * 0.95)) * 160.0) - 0.5, 0.06) * step(0.1, vRest.z));
    if (crown) ink = max(ink, inkL(vRest.y - (brimY + 0.0045), 0.0003) * 0.6);
    if (length(vec2(vRest.x, vRest.z + 0.01)) < 0.012 && vRest.y > 1.765) base *= 0.75;
    // a club's crest, its own drawing off the league's content, centred on the front panels
    if (uBadge > 8.5 && crown && vRest.z > 0.04) {
      vec2 cu = vec2(vRest.x, vRest.y - 1.714) / 0.03;
      if (max(abs(cu.x), abs(cu.y)) < 1.0) {
        vec4 cr = texture(uBadgeTex, vec2(cu.x * 0.5 + 0.5, 0.5 - cu.y * 0.5));
        base = mix(base, pow(cr.rgb, vec3(2.2)), cr.a);
      }
    }
    if (uBadge > 0.5 && uBadge < 1.5 && crown && vRest.z > 0.05) {
      vec2 u = vec2(vRest.x, vRest.y - 1.7185) / 0.0155;
      ink = max(ink, birdBadge(u, fwidth(u.x) + fwidth(u.y), base));
    }
  }
  // a work vest's reflective tape: two silver bands round the body with a stitched edge, under the pockets
  if (s == ${FIG_SLOT.top} && uCut == ${FIGURE_CUT_NAMES.indexOf('workvest')} && piece == ${FIG_PIECE.torso}) {
    float band = min(abs(vRest.y - 1.19), abs(vRest.y - 1.04));
    base = mix(base, vec3(0.58, 0.6, 0.62), 1.0 - smoothstep(0.0105, 0.0112, band));
    ink = max(ink, 0.6 * inkL(band - 0.0108, 0.00028));
    ink = max(ink, 0.3 * inkL(band - 0.0085, 0.0002) * step(0.5, fract(atan(vRest.x, vRest.z) * 60.0)));
  }
  // a hockey sweater's stripes: two bands in the trim colour round the hem and round each forearm, the
  // sweater's own colour between them, each edge inked
  if (s == ${FIG_SLOT.top} && uCut == ${FIGURE_CUT_NAMES.indexOf('hockey')} && (piece == ${FIG_PIECE.torso} || piece == ${FIG_PIECE.sleeve})) {
    float y0 = piece == ${FIG_PIECE.torso} ? 0.935 : 0.985, d = abs(abs(vRest.y - y0) - 0.026) - 0.011, ad = max(fwidth(d), 1e-4);
    base = mix(base, uTrim, 1.0 - smoothstep(-ad, ad, d));
    ink = max(ink, 0.45 * inkL(d, 0.0005));
  }
  // a pair of glasses: the frames are a line drawn in the ink, half its weight, over their own colour
  // a chain in the same slot is gold links instead: a bright edge on each, inked between them
  if (s == ${FIG_SLOT.specs} && piece == ${FIG_PIECE.chain}) {
    float lk = fract((atan(vRest.x, vRest.z - 0.0) * 0.3 + vRest.y * 2.0) * 60.0);
    base *= 0.8 + 0.5 * smoothstep(0.2, 0.5, lk) * (1.0 - smoothstep(0.6, 0.9, lk));
    ink = max(ink, 0.6 * (1.0 - smoothstep(0.0, 0.12, lk)));
  } else if (s == ${FIG_SLOT.specs}) ink = max(ink, 0.5);
  if (s == ${FIG_SLOT.top}) ink = max(ink, paintOver(s, piece, vRest, skin, base));
  // a cassock: the white tab in the front of its collar, and the row of small buttons down to the hem
  if (int(uCutF.x + 0.5) == 8 && vRest.z > 0.0) {
    if (s == ${FIG_SLOT.collar}) {
      float tab = abs(vRest.x) - 0.0135, at = max(fwidth(tab), 1e-4);
      base = mix(base, vec3(0.94, 0.94, 0.91), 1.0 - smoothstep(-at, at, tab));
      ink = max(ink, inkL(tab, 0.0011));
    } else if (s == ${FIG_SLOT.top} && piece == ${FIG_PIECE.torso}) {
      ink = max(ink, 0.7 * inkL(vRest.x - 0.006, 0.0009) * step(uCutY.x, vRest.y));
      float by = fract((vRest.y - 0.2) / 0.034) * 0.034 - 0.017, bd = length(vec2(vRest.x - 0.012, by)), ab = max(fwidth(bd), 1e-4);
      float on = step(0.2, vRest.y) * step(vRest.y, 1.43);
      base = mix(base, base * 2.2 + 0.03, on * (1.0 - smoothstep(0.0034, 0.0034 + ab, bd)));
      ink = max(ink, on * inkL(bd - 0.0034, 0.0007));
    }
  }
#endif
  if (uSculpt > 0.5) {
    ink = max(ink, paintSculpt(s, piece, vRest, base));
    // the hand: warm at the knuckles and fingertips
    if (s == ${FIG_SLOT.skin} && abs(vRest.x) > 0.15 && vRest.y < 0.885) base *= mix(vec3(1.0), vec3(1.02, 0.84, 0.78), smoothstep(0.8, 0.77, handY(vRest)) * 0.4);   // (0.75: in shadow the fingers went dark red, a glove on a bare hand)
    // creases the light doesn't reach: the sides of the body behind the arms, under the jacket's hem
    if (s == ${FIG_SLOT.legs} && vRest.y > uCutY.x - 0.05 && vRest.y < uCutY.x) base *= mix(0.55, 1.0, smoothstep(uCutY.x, uCutY.x - 0.05, vRest.y));
    if (s == ${FIG_SLOT.top} && int(vAux + 0.5) == ${FIG_PIECE.torso}) base *= 1.0 - 0.32 * smoothstep(0.13, 0.19, abs(vRest.x)) * smoothstep(1.32, 1.24, vRest.y);
  }
#if FIG_BARE
  // salvage: the goggles' strap dark, their rims the city's blue, the lenses glass
  if (s == ${FIG_SLOT.salvage}) {
    if (piece == ${FIG_PIECE.goggles}) base *= 0.32;
    else if (vRest.z > 0.104 && length(vec2(abs(vRest.x) - 0.032, vRest.y - 1.703)) < 0.0135) { base = vec3(0.04, 0.1, 0.13); mat = 4.0; }
    ink = max(ink, piece == ${FIG_PIECE.lens} ? inkL(length(vec2(abs(vRest.x) - 0.032, vRest.y - 1.703)) - 0.0135, 0.0009) : 0.0);
  }
  // horn and bone: ridges round a horn, a claw darkening to its point, teeth and thorns as they grew
  if (s == ${FIG_SLOT.horn} && piece < ${FIG_PIECE.cig}) {
    if (piece == ${FIG_PIECE.claw}) base *= 0.45;
    else if (piece == ${FIG_PIECE.horn}) base *= 0.82 + 0.18 * step(0.5, fract((vRest.y + abs(vRest.x) * 0.3) * 160.0));
    base *= 0.9 + 0.2 * vn3(vRest * 200.0);
    mat = 5.0;
  }
#endif
  // a Wildblood's own: marks in their pigment on the face and the backs of the hands, linen wraps
  // on a forearm and both shins, and a thornhide arm's bark
#endif
  if (uWild.x > 0.5) {
    vec3 r = vRest;
    float st = uWild.y, mk = 0.0;
    if (s == ${FIG_SLOT.face}) {
      if (st < 0.5) mk = within(r.y, 1.627, 1.653) * (1.0 - smoothstep(0.062, 0.075, abs(r.x)));
      else if (st < 1.5) { for (int i = 0; i < 3; i++) { float x0 = 0.032 + float(i) * 0.012; mk = max(mk, (1.0 - smoothstep(0.002, 0.0035, abs(r.x - x0 - (1.625 - r.y) * 0.16))) * within(r.y, 1.565, 1.625)); } }
      else if (st < 2.5) mk = max((1.0 - smoothstep(0.008, 0.011, abs(r.x))) * within(r.y, 1.523, 1.562), 1.0 - smoothstep(0.007, 0.009, length(vec2(r.x, r.y - 1.69))));
      else mk = within(r.y, 1.668, 1.69) * (1.0 - smoothstep(0.055, 0.07, abs(r.x)));
      base = mix(base, uMark, 0.92 * mk * (0.8 + 0.25 * vn3(r * 260.0)));
    }
    if (s == ${FIG_SLOT.skin} && abs(r.x) > 0.15) {
      bool thorn = uWild.z > 0.5 && r.x < 0.0;
      if (thorn && r.y < 1.13) {
        // bark: plates parted by cracks, a cell pattern over the arm
        vec3 p = r * 70.0, ip = floor(p); float f1 = 9.0, f2 = 9.0;
        for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec3 c = ip + vec3(x, y, z); vec3 o = c + vec3(h3(c), h3(c + 7.1), h3(c + 13.3)); float d = length(p - o);
          if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
        }
        base = mix(base, base * vec3(0.55, 0.5, 0.4), 0.85 * smoothstep(1.13, 1.08, r.y));
        ink = max(ink, 0.8 * (1.0 - smoothstep(0.0, 0.09, f2 - f1)) * smoothstep(1.13, 1.09, r.y));
      } else if (r.y > 0.89 && r.y < 1.04) {
        base = uWrap * (0.88 + 0.2 * vn3(r * 90.0)); mat = 1.0;
        ink = max(ink, 0.6 * inkL((fract(r.y / 0.019 + atan(r.z, abs(r.x) - 0.195) * 0.16) - 0.5) * 0.019, 0.0008));
      }
      if (!thorn && handY(r) > 0.8 && handY(r) < 0.845) base = mix(base, uMark, 0.7 * within(handY(r), 0.81, 0.835));
    }
    if (s == ${FIG_SLOT.legs} && r.y > 0.09 && r.y < 0.42) {
      base = uWrap * (0.88 + 0.2 * vn3(r * 90.0));
      ink = max(ink, 0.6 * inkL((fract(r.y / 0.021 + atan(r.z, abs(r.x) - 0.095) * 0.16) - 0.5) * 0.021, 0.0009));
    }
  }
#if FIG_BARE
  // Gloves: fingerless (uCutY.w 1), the palm and the fingers' roots with a cuff at the wrist; or full (2), the same
  // over the whole hand, a seam across the back of each finger joint. Drawn on the hand as it was before its palm was
  // lengthened (handY), so at every size the strap is round the wrist and the pad over the knuckles.
  bool handSkin = s == ${FIG_SLOT.skin} && abs(vRest.x) > 0.15 && vRest.y < 0.885;
  bool fingerV = handSkin && vAux < -0.5 && vUv.y > 1.5 && vUv.y < 2.5;
  float hy = handSkin ? handY(vRest) : 0.0, hk = vRest.x > 0.0 ? uHandK.x : uHandK.y, hx = 0.195 + (abs(vRest.x) - 0.195) / max(hk, 0.3), hz = (vRest.z + 0.004) / max(hk, 0.3) - 0.004;
  bool fullGlove = uCutY.w > 1.5;
  if (handSkin && uCutY.w > 0.5 && (hy > 0.756 || (fullGlove && (fingerV || hy > 0.7)))) {
    base = (uGlove * 1.5 + 0.006) * (0.93 + 0.14 * vn3(vRest * 60.0)); mat = 3.0;
    ink = max(inkL(hy - 0.87, 0.001), fullGlove ? 0.0 : inkL(hy - 0.758, 0.0008) * 0.7);
    // (it was one flat near-black from the cuff to the fingers. Now a strap round the wrist a shade paler with a
    // line each side, a pad over the knuckles on the back of the hand, and a seam from the strap down to the pad)
    float strap = within(hy, 0.848, 0.866), back = step(0.203, hx);
    base = mix(base, uGlove * 2.6 + 0.02, 0.8 * strap);
    ink = max(ink, 0.8 * max(inkL(hy - 0.848, 0.0007), inkL(hy - 0.866, 0.0007)));
    float pd = boxD(vec2(hz, hy), vec2(-0.003, 0.8035), vec2(0.036, 0.0125), 0.0, 0.005), ap = max(fwidth(pd), 1e-4);
    base = mix(base, uGlove * 3.2 + 0.03, 0.85 * back * (1.0 - smoothstep(-ap, ap, pd)));
    ink = max(ink, back * max(0.85 * inkL(pd, 0.0008), 0.5 * inkL(hz + 0.003, 0.0006) * within(hy, 0.818, 0.848)));
    // a full glove's fingers: a stitched seam across the back of each finger joint, the leather creased there
    if (fullGlove && fingerV) {
      float q = -vAux - 1.0, fq = floor(q + 0.0001), t = clamp((q - fq) / 0.9, 0.0, 1.0);
      vec2 jt = handJT(int(fq + 0.5));
      ink = max(ink, 0.55 * max(inkL(t - jt.x, 0.006), inkL(t - jt.y, 0.006)) * smoothstep(0.35, 0.7, vUv.x));
      base *= 1.0 - 0.12 * smoothstep(-0.3, -0.8, vUv.x);
    }
  } else if (handSkin && !fingerV && hx > 0.2 && vAux > -0.5) {
    // The back of a bare hand: each knuckle a head of bone, lit on top with a line under its rim, and a faint tendon
    // from the wrist to each. In the comic's flat tones the knuckles' own bumps don't show, and the back of a fist
    // read as one roll.
    float bump = 0.0, rim = 0.0, ten = 0.0;
    for (int n = 0; n < 4; n++) {
      float fz = n == 0 ? ${HAND_FINGER_Z[0].toFixed(4)} : n == 1 ? ${HAND_FINGER_Z[1].toFixed(4)} : n == 2 ? ${HAND_FINGER_Z[2].toFixed(4)} : ${HAND_FINGER_Z[3].toFixed(4)};
      float ky = 0.786 + 0.1 * max(0.0, -fz) - 0.05 * max(0.0, fz);
      vec2 dq = (vec2(hz, hy) - vec2(fz, ky + 0.0035)) / vec2(0.0058, 0.0072);
      float d = length(dq);
      bump = max(bump, smoothstep(1.0, 0.3, d));
      rim = max(rim, inkL(d - 1.0, 0.08) * step(dq.y, 0.15));
      float tz = mix(fz * 0.45, fz, smoothstep(0.86, ky + 0.012, hy));
      ten = max(ten, inkL(hz - tz, 0.00045) * within(hy, ky + 0.013, 0.845));
    }
    base = mix(base, base * 1.16 + vec3(0.012, 0.008, 0.006), 0.85 * bump);
    ink = max(ink, max(0.55 * rim, 0.16 * ten));
  } else if (fingerV) {
    // A bare finger or thumb (handSculpt marks them: vAux how far along, vUv.x how far round to the back): its nail
    // on the back of the last bone, a pale plate with a line round it and a paler crescent at the free edge; and the
    // creases, short strokes across the back of each joint and a line across the pad's side of each.
    float q = -vAux - 1.0, fq = floor(q + 0.0001), t = clamp((q - fq) / 0.9, 0.0, 1.0), bk = vUv.x;
    int fi = int(fq + 0.5);
    vec2 jt = handJT(fi);
    // (a clawed hand's nails are its claws, figure.js clawMesh: none painted under them)
    float n0 = jt.y + (fi > 3 ? 0.08 : 0.1) * (1.0 - jt.y) / 0.25, nail = (uMut & ${CLAWED}) != 0 ? 0.0 : smoothstep(n0, n0 + 0.015, t) * smoothstep(0.32, 0.42, bk) * (1.0 - smoothstep(0.975, 0.995, t));
    base = mix(base, base * vec3(1.08, 0.98, 0.98) + vec3(0.07, 0.05, 0.05), nail * 0.9);
    base = mix(base, base + vec3(0.06), nail * smoothstep(0.95, 0.975, t));
    if ((uMut & ${CLAWED}) == 0) ink = max(ink, 0.6 * max(inkL(bk - 0.37, 0.03) * step(n0, t) * (1.0 - smoothstep(0.985, 0.995, t)), inkL(t - n0, 0.004) * step(0.37, bk)));
    float kc = max(inkL(t - jt.x, 0.0045), inkL(t - jt.y, 0.004)) * smoothstep(0.5, 0.85, bk);
    // the back of the knuckle where the finger leaves the hand: two short strokes either side of its top
    float kr = fi < 4 ? inkL(t - 0.02, 0.004) * smoothstep(0.75, 0.95, bk) : 0.0;
    float pc = max(inkL(t - jt.x, 0.0035), inkL(t - jt.y, 0.0035)) * smoothstep(-0.45, -0.75, bk);
    ink = max(ink, max(0.4 * kc, max(0.3 * kr, 0.35 * pc)));
  }
  // Every finger and the thumb outlined where it turns away from you, gloved or bare: the ink shell draws only the
  // figure's outer edge, so a finger lying over the palm or the next finger had no line and a fist read as one lump.
  if (fingerV) {
    float ndv = abs(dot(normalize(vNor), normalize(uEye - vPos)));
    // (not where it goes into the palm: a ring round every finger's root drew the join it's meant to hide)
    float q0 = -vAux - 1.0, along = clamp((q0 - floor(q0 + 0.0001)) / 0.9, 0.0, 1.0);
    ink = max(ink, 0.85 * (1.0 - smoothstep(0.17, 0.32, ndv)) * smoothstep(0.05, 0.16, along));
  }
#endif
  vec3 glow = vec3(0.0);
  ink = max(ink, mutPaint(s, piece, vRest, vUv, base, mat, glow));
#if FIG_BARE || FIG_HEAD == 1
  tatPaint(s, vRest, base, glow);
#endif
#if FIG_HEAD == 0 && FIG_BARE
  ink = max(ink, propPaint(s, piece, vUv, base, mat, glow));
#endif
  // blood soaking through from a hit (a film's, client/shared/stage-action.js): a dark patch with a broken edge that
  // has run down, wetter in its middle
  if (uWounds > 0.5) {
    float bn = vn3(vRest * 31.0) * 0.62 + vn3(vRest * 88.0) * 0.38, bl = 0.0, wet = 0.0;
    for (int i = 0; i < 4; i++) {
      if (float(i) > uWounds - 0.5) break;
      vec3 dw = vRest - uWound[i].xyz; dw.y *= dw.y < 0.0 ? 0.52 : 1.2; dw.z *= 0.8;
      float rad = 0.02 + 0.115 * uWound[i].w, dd = length(dw) + (bn - 0.5) * 0.085 * (0.35 + uWound[i].w);
      bl = max(bl, 1.0 - smoothstep(rad - 0.006, rad + 0.004, dd)); wet = max(wet, 1.0 - smoothstep(rad * 0.45, rad * 0.55, dd));
    }
    base = mix(base, mix(vec3(0.21, 0.008, 0.014), vec3(0.1, 0.004, 0.008), wet), 0.94 * bl);
  }
  // shut-in places darker: the baked occlusion (figure-occlusion.js), softly over the whole body, and the
  // light kept a little lower down, where the room's light doesn't reach
  // (bare skin above the armpit takes no crease shade beside the arm: baked where the arm lies against the body, it
  // ran up between them to the top of the shoulder as a dark band, a line by another name)
  // (a top and its sleeve the same: the band stood in for a gap between them)
  float ao = (s == ${FIG_SLOT.skin} || ((s == ${FIG_SLOT.top} || s == ${FIG_SLOT.shirt}) && (piece == ${FIG_PIECE.torso} || piece == ${FIG_PIECE.sleeve}))) && abs(vRest.x) > 0.1 && vRest.y < 1.5 ? mix(vAo, 1.0, smoothstep(1.32, 1.37, vRest.y)) : vAo;
  base *= (0.8 + 0.2 * clamp(vRest.y / 0.9, 0.0, 1.0)) * (0.62 + 0.38 * ao);
  // The comic light (gl/comic-light.js, in ROOM_LIGHT_GLSL): lit or in shadow by the FORM, so a head or a limb takes
  // one clean shadow shape and the small forms only shade within it. The key is the lamp while it's
  // on, else the window; its light on a surface square to it is the room's own, so the tones still
  // follow the lamp and the hour. Only hard materials keep a highlight, and it's hard too.
  bool lampOn = dot(uLampC, vec3(0.333)) > 0.01;
  vec3 key = normalize((uKeyP.w > 0.5 ? uKeyP.xyz : lampOn ? uLampP[0] : uWinP[0]) - vPos);
  vec3 dFull, sFull, diff, spec;
  roomLight(vPos, key, v, mat, dFull, sFull);
  roomLight(vPos, n, v, mat, diff, spec);
  float sunK = uSunTo.w > 0.5 ? sunPast(vPos + uSunTo.xyz * 0.012, vSun) : 0.0;
  if (sunK > 0.0) { key = normalize(mix(key, uSunTo.xyz, sunK) + vec3(0.0, 1e-3, 0.0)); dFull += uSunC * sunK; }
  float lit;
  // the scalp under the hair's edge is painted on the face but lights as hair, or it shows through on dark skin
  bool bald = uFace.z > 4.5 && skulletHair(vRest) < 0.5;
  bool scalp = uSculpt > 0.5 && s == ${FIG_SLOT.face} && vRest.y > hairlineSculpt(vRest) && !bald;
  bool flesh = (s == 0 || s == ${FIG_SLOT.face} || s == ${FIG_SLOT.ear} || s == ${FIG_SLOT.neck} || s == ${FIG_SLOT.lid} || (bald && s == ${FIG_SLOT.hair} && vAux < 0.5)) && !scalp;
  float dkS = uSculpt > 0.5 ? darkSkin() : 0.0;
  vec3 shadeC = uSculpt > 0.5 && flesh ? mix(vec3(0.76, 0.58, 0.53), vec3(0.72, 0.62, 0.74), dkS) : uShade;
  // designed shadow shapes on the body: the form normal alone is a limb's cylinder, so its shadow edge was a soft even
  // curve. On bare body skin the edge takes a share of the sculpt's own normal, so it breaks along the big masses (under
  // the pecs, down the ribs, round the deltoid) as an inker places it. Not the face: its own carving is below.
  vec3 nfC = s == 0 && uSculpt > 0.5 ? normalize(mix(nf, n, 0.4)) : nf;
  vec3 c = comicTone(base, nfC, n, v, key, dFull, uAmb, shadeC, lit);
  // a deep crease (an armpit, under the chin, between the fingers) falls into the flat shadow tone, edge and
  // all, as an inker blacks in a contact shadow, rather than greying off
  // not on the fine face (aux 0.25): the hollow under its nose, over a full upper lip, would fill in as a moustache
  float shutIn = (1.0 - smoothstep(0.42, 0.56, ao)) * (s == ${FIG_SLOT.face} && vAux > 0.1 ? 0.0 : 1.0);
  if (s != ${FIG_SLOT.eye}) { c = mix(c, c * mix(vec3(1.0), shadeC, 0.6) * 0.62, shutIn * lit); lit *= 1.0 - shutIn; }
  if (uSculpt > 0.5) {
    // a third tone between the light and the terminator, and a thin light along the lit edges
    // on a man's skin that third tone stands higher and darker, and the shadow goes deeper, so a face is carved
    // rather than lit from the front. Dark skin reads by its lights instead, and a soft face stays gentle.
    // the fine head (figure.js faceHd: its face and neck carry aux 0.25, its ears 2 and over) is carved more gently
    float fineSk = ((s == ${FIG_SLOT.face} || s == ${FIG_SLOT.neck}) && vAux > 0.1) || (s == ${FIG_SLOT.ear} && vAux > 1.5) ? 1.0 : 0.0;
    float kf = dot(nf, key), wb = max(fwidth(kf) * 0.75, 0.012), hardF = flesh ? (1.0 - uFaceV.w) * (1.0 - 0.85 * dkS) * (1.0 - 0.1 * fineSk) : 0.0, tk = mix(0.24, 0.44, hardF);
    c *= 1.0 - mix(0.13, 0.3, hardF) * lit * (1.0 - smoothstep(tk - wb, tk + wb, kf));
    // a hard face's (and body's) mid tone is hatched, as an inker shades the turn before the black; the strokes go
    // before they'd turn to grey
    if (flesh && hardF > 0.0) {
      float hm = (vRest.y * 0.75 - vRest.x * 1.0 + vRest.z * 0.6) / 0.0062, hbr = smoothstep(0.05, 0.3, sin(vRest.x * 61.0 + vRest.y * 37.0) * sin(vRest.y * 53.0 - vRest.z * 47.0));
      c = mix(c, c * 0.6, 0.45 * hardF * lit * hbr * (1.0 - smoothstep(tk * 0.5, tk * 0.8, kf)) * strokes(hm, 0.12, 0.2, 0.25, 0.5));
    }
    if (flesh) c *= mix(vec3(1.0), mix(vec3(0.8, 0.72, 0.74), vec3(0.54, 0.45, 0.44), hardF), 1.0 - lit);
    // ink hatching across the deep shadow on skin, gone before the strokes would turn to grey
    if (flesh) {
      float hatch = strokes((vRest.y + vRest.x * 0.8) / 0.0046, 0.28, 0.36, 0.25, 0.5);
      c = mix(c, c * 0.66, (1.0 - max(uFaceV.w, 0.6 * uSmile)) * 0.5 * (1.0 - 0.25 * fineSk) * hatch * mix(1.0, smoothstep(0.0, 0.25, sin(vRest.x * 55.0 - vRest.y * 41.0 + 1.3) * sin(vRest.y * 47.0 + vRest.z * 51.0)), fineSk) * (1.0 - lit) * smoothstep(-0.03, -0.16, kf));
    }
    // the hairlines the paint gathered: a trace of them facing the light, firm in the shade
    float shK = smoothstep(0.5, -0.05, kf);
    vec3 lineC = min(uLine, base * 0.08);
    c = mix(mix(c, lineC, gFaint * mix(0.2, 0.8, shK)), lineC, gMid * mix(0.7, 0.95, shK));
    // dark skin reads by its lights, not its shadows: a hard plane of light where the form faces the key
    if (flesh) c += base * dFull * mix(0.55, 0.3, uFaceV.w) * dkS * lit * smoothstep(0.5, mix(0.56, 0.72, uFaceV.w), dot(normalize(n + nf), key));
    if (s != ${FIG_SLOT.hair} && !scalp) c += base * dFull * (0.24 + 0.5 * (flesh ? dkS : 0.0)) * lit * smoothstep(0.58, 0.82, 1.0 - max(dot(n, v), 0.0));
  }
  // ink hatching across the deep shadow on cloth and gear, strokes 3 cm apart so they hold
  // at room distance: thin strokes, gone before they'd turn to grey. Not hair, eyes, lids or chrome.
  if (!flesh && s != ${FIG_SLOT.hair} && s != ${FIG_SLOT.eye} && s != ${FIG_SLOT.lid} && uChrome < 0.5) {
    float kc = dot(nfC, key), hatch = strokes((vRest.y + vRest.x * 0.8) / 0.032, 0.34, 0.42, 0.3, 0.55);
    c = mix(c, c * 0.62, 0.5 * hatch * (1.0 - lit) * smoothstep(-0.05, -0.3, kc));
  }
  // growths are drawn harder than the body: cross-hatching through their shadow side
  if ((s == ${FIG_SLOT.skin} && piece >= ${FIG_PIECE.eye3}) || (s == ${FIG_SLOT.horn} && piece < ${FIG_PIECE.cig})) {
    float kf2 = dot(nf, key), l1 = strokes((vRest.y + vRest.x * 0.8) / 0.004, 0.25, 0.35, 0.25, 0.5), l2 = strokes((vRest.y - vRest.z * 0.8) / 0.004, 0.25, 0.35, 0.25, 0.5);
    c = mix(c, c * 0.6, 0.4 * max(l1 * smoothstep(0.1, -0.15, kf2), l2 * smoothstep(-0.2, -0.45, kf2)));
  }
  // A SHINE ON WHAT'S WORN: leather, rubber and metal cloth take a lighter tone of their own colour where the light
  // glances off the form, brushed at its edge as an inker lays it, by the light there is; and rubber a small bright
  // core inside it. The flat white below is for small hard things (a glass, a buckle, a goggle's lens): over a coat it
  // was blots of white paint on a dark cloth, as bright in a dark room as a lit one.
  float shB = (vRest.y + vRest.x - vRest.z) / 0.013, shD = dot(normalize(nf + n), normalize(key + v)) - 0.03 * abs(fract(shB) - 0.5) * smoothstep(0.5, 0.25, fwidth(shB)), shW = fwidth(shD) + 0.002;
  if (mat == 3.0 || mat == 4.0 || mat == 6.0) c += lit * (mat == 3.0 || (${SHINE_WORN} >> s & 1) > 0
    ? dFull * (mat == 3.0 ? 0.36 : 1.0) * (smoothstep(-shW, shW, shD - (mat == 3.0 ? 0.955 : 0.94)) * (base * 1.2 + base / (dot(base, vec3(0.5)) + 0.02) * 0.07 + 0.012) + (mat == 3.0 ? 0.0 : 0.17) * smoothstep(-shW, shW, shD - 0.985))
    : step(0.35, dot(spec, vec3(0.333))) * (mat == 6.0 ? base * 1.6 + 0.2 : vec3(0.75)));
  // the line always darker than the cloth it is drawn on: the house ink, or a third of a dark cloth
  // mirror chrome: what the body reflects, in place of its paint and its comic light
  if (uChrome > 0.5) {
    // liquid: the surface's normal stirred a little, slow ripples up the body, so the reflections creep even while
    // it stands still (small: much more and the room swims on it)
    vec3 nw = n + 0.035 * vec3(sin(vPos.y * 9.0 + vPos.x * 4.0 + uChromeT * 0.7), 0.0, sin(vPos.y * 7.3 + vPos.z * 5.0 - uChromeT * 0.55))
                + 0.02 * vec3(0.0, sin(vPos.x * 6.0 + vPos.z * 6.0 + uChromeT * 0.4), 0.0);
    vec3 rd = reflect(-v, normalize(normalize(nw) + nf * 0.15));
    // the void lit like a studio, since mercury is only what it reflects: a bright softbox overhead, three tall light
    // strips round the horizon, a dimmer sky between them and the floor dark under the horizon. An all-white room
    // reflected gives one flat grey; these give the hard light and dark bands that read as liquid metal.
    float dr = 0.5 + 0.5 * sin(rd.x * 3.1 + uChromeT * 0.05) * sin(rd.z * 2.7 - uChromeT * 0.04 + rd.y * 2.0);
    float yaw = atan(rd.z, rd.x);
    float strip = 0.0;
    for (int k = 0; k < 3; k++) {
      float a = abs(mod(yaw - float(k) * 2.094 - 0.4 + 3.14159, 6.28318) - 3.14159);
      strip = max(strip, (1.0 - smoothstep(0.07, 0.13, a)) * smoothstep(-0.12, 0.0, rd.y) * (1.0 - smoothstep(0.55, 0.7, rd.y)));
    }
    float soft = smoothstep(0.72, 0.86, rd.y);
    float sky = mix(0.42, 0.62, smoothstep(0.0, 0.7, rd.y));
    float ground = mix(0.3, 0.1, smoothstep(-0.02, -0.5, rd.y));
    float studio = rd.y < -0.02 ? ground : max(max(sky, strip * 1.3), soft * 1.35);
    // the bright line where the floor meets the sky
    studio += 0.35 * exp(-rd.y * rd.y * 900.0);
    vec3 env = mix(vec3(0.93, 0.955, 1.0), vec3(1.0, 0.985, 0.955), dr) * studio;
    if (rd.y < -0.02) {
      float tf = -(vPos.y - uChromeYou.y) / rd.y;
      vec2 hit = vPos.xz + rd.xz * tf;
      float near = 1.0 - smoothstep(0.5, 1.4, length(hit - vPos.xz));
      env = mix(env, vec3(0.8, 0.82, 0.85) * ground * 2.0, near * 0.8);
    }
    // the room round it, when it's a wire box: where the reflected ray leaves the box, and the line there. The floor's
    // grid a metre square, posts every two metres and a line every metre up the walls, the ceiling's struts at 1.5 m,
    // all as gl/room-void.js wireLines lays them; the floor a pale grey-blue, the walls and ceiling the void's white.
    if (uChromeBoxS.z > 0.5) {
      vec2 U = uChromeBoxA.xy, V = uChromeBoxA.zw, o = vPos.xz - uChromeBox0.xy;
      vec3 lp = vec3(dot(o, U), vPos.y - uChromeBox0.z, dot(o, V)), ld = vec3(dot(rd.xz, U), rd.y, dot(rd.xz, V));
      vec3 hiB = vec3(uChromeBoxS.x, uChromeBox0.w, uChromeBoxS.y);
      vec3 inv = 1.0 / max(abs(ld), vec3(1e-5)) * sign(ld + 1e-7);
      vec3 tx = max((vec3(0.0) - lp) * inv, (hiB - lp) * inv);
      float te = min(min(tx.x, tx.y), tx.z);
      vec3 hp = lp + ld * te;
      float face = tx.y <= min(tx.x, tx.z) ? (ld.y < 0.0 ? 0.0 : 2.0) : 1.0;
      vec2 g; vec2 stepG;
      if (face < 0.5) { g = hp.xz; stepG = vec2(uChromeBoxS.x / max(1.0, floor(uChromeBoxS.x + 0.5)), uChromeBoxS.y / max(1.0, floor(uChromeBoxS.y + 0.5))); }
      else if (face > 1.5) { g = hp.xz; stepG = vec2(uChromeBoxS.x / max(1.0, floor(uChromeBoxS.x / 1.5 + 0.5)), uChromeBoxS.y / max(1.0, floor(uChromeBoxS.y / 1.5 + 0.5))); }
      else { bool side = tx.x < tx.z; float along = side ? hp.z : hp.x, len = side ? uChromeBoxS.y : uChromeBoxS.x; g = vec2(along, hp.y); stepG = vec2(len / max(1.0, floor(len / 2.0 + 0.5)), 1.0); }
      // a line 3 cm wide, as the room draws them; where a curve packs the lines tighter than a pixel apart, the grid's
      // average instead (a few percent of cyan), or the whole body goes blue
      vec2 gq = g / stepG, gd = abs(fract(gq + 0.5) - 0.5) * stepG;
      vec2 px2 = max(fwidth(g), vec2(1e-4));
      const float wide = 0.015;
      vec2 l2 = 1.0 - smoothstep(vec2(wide) - px2 * 0.5, vec2(wide) + px2 * 0.5, gd);
      vec2 dense = smoothstep(vec2(0.12), vec2(0.45), px2 / stepG);
      l2 = mix(l2, 2.0 * wide / stepG, dense);
      float ln = max(l2.x, l2.y);
      // (the wall's top edge, which the line every metre misses when the room's height isn't whole)
      if (face > 0.5 && face < 1.5) ln = max(ln, (1.0 - smoothstep(wide - px2.y * 0.5, wide + px2.y * 0.5, abs(hp.y - uChromeBox0.w))) * (1.0 - dense.y));
      vec3 surf = face < 0.5 ? vec3(0.84, 0.87, 0.91) : vec3(0.95, 0.965, 1.0);
      surf *= (0.9 + 0.1 * dr) * (face < 0.5 ? ground * 2.2 : studio * 1.1);
      env = mix(surf, vec3(0.1, 0.6, 1.0), 0.9 * ln * (1.0 - smoothstep(9.0, 22.0, te)));
    }
    // what stands in it: the nearer hit of two upright capsules
    float best = 1e9; vec3 hitC = env;
    for (int k = 0; k < 2; k++) {
      vec4 C = k == 0 ? uChromeYou : uChromeObj;
      float H = k == 0 ? uChromeH.x : uChromeH.y;
      if (C.w <= 0.0) continue;
      vec2 o2 = vPos.xz - C.xz, d2 = rd.xz;
      float a = dot(d2, d2), b = dot(o2, d2), cc = dot(o2, o2) - C.w * C.w, disc = b * b - a * cc;
      if (a < 1e-5 || disc < 0.0) continue;
      float t = (-b - sqrt(disc)) / a;
      float y = vPos.y + rd.y * t;
      if (t > 0.02 && t < best && y > C.y && y < C.y + H) {
        best = t;
        // the viewer as a dark figure lit cool at its edge; the piece a deep carbon
        float rim = pow(1.0 - abs(dot(normalize(vec2(vPos.xz + d2 * t - C.xz)), normalize(-d2))), 2.0);
        hitC = k == 0 ? mix(uChromeYouC, vec3(0.7, 0.9, 1.0), rim * 0.6) : mix(vec3(0.05, 0.055, 0.065), vec3(0.4, 0.85, 1.0), rim * 0.35);
      }
    }
    if (best < 1e8) env = mix(env, hitC, 0.92);
    // you, as your body's capsules: nearer than the piece, it's you the mirror shows there, in your own colours, laid
    // on after the mercury tone (which would crush a coat's colour to grey), lit from above with a cool rim
    float bodyK = 0.0; vec3 bodyC = vec3(0.0);
    if (uChromeSegN > 0.5) {
      float bt = 1e9; int bi = -1;
      for (int k = 0; k < 8; k++) {
        if (float(k) >= uChromeSegN) break;
        float tt = chromeCap(vPos, rd, uChromeSegA[k].xyz, uChromeSegB[k].xyz, uChromeSegA[k].w);
        if (tt > 0.02 && tt < bt) { bt = tt; bi = k; }
      }
      if (bi >= 0 && bt < best) {
        vec3 pa = uChromeSegA[bi].xyz, ba = uChromeSegB[bi].xyz - pa, hp = vPos + rd * bt - pa;
        vec3 nn = (hp - ba * clamp(dot(hp, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0)) / max(uChromeSegA[bi].w, 1e-4);
        float lam = 0.4 + 0.6 * clamp(nn.y * 0.5 + 0.5, 0.0, 1.0), rimB = pow(1.0 - abs(dot(nn, -rd)), 2.0);
        // a mirror's picture is a little dimmer and cooler than the thing, and further off fainter still
        bodyC = uChromeSegC[bi] * lam * vec3(0.9, 0.93, 1.0) * 1.5 + vec3(0.55, 0.75, 1.0) * rimB * 0.22;
        bodyK = 0.9 * (1.0 - smoothstep(6.0, 14.0, bt));
      }
    }
    // the cube pass: the ray carried out to a 2.5 m sphere round where the cube was drawn from, so what's beside him
    // lands where it stands rather than where it would at infinity
    if (uChromeCubeP.w > 0.5) {
      vec3 oc = vPos - uChromeCubeP.xyz;
      float bq = dot(oc, rd), cq = dot(oc, oc) - 6.25, tq = -bq + sqrt(max(bq * bq - cq, 0.0));
      vec4 cc = texture(uChromeCube, normalize(oc + rd * tq));
      if (cc.a > 0.01 && (best > 1e8 || cc.a > 0.5)) { bodyC = pow(cc.rgb / cc.a, vec3(2.2)) * vec3(1.15, 1.2, 1.3); bodyK = 0.92 * cc.a; }
    }
    // metal's Fresnel: mercury reflects about three quarters of the light head-on, a touch cool, and all of it at the
    // grazing edge, so the rim brightens toward what it reflects. Only the last sliver of the silhouette is inked.
    float ndv = max(dot(n, v), 0.0), graze = 1.0 - ndv;
    env *= mix(vec3(0.72, 0.74, 0.78), vec3(1.0), pow(graze, 5.0));
    // mercury tone: a smooth S from a dark blue-grey to silver, so the mids keep their gradient and the strips and the
    // softbox burn bright (the old curve, a pow of 11, crushed the white room to one grey)
    vec3 x = clamp((env - 0.12) / 0.95, 0.0, 1.0);
    vec3 merc = mix(vec3(0.05, 0.06, 0.075), vec3(0.95, 0.965, 1.0), x * x * (3.0 - 2.0 * x));
    merc += max(env - 1.07, 0.0) * 0.8;
    merc = mix(merc, bodyC, bodyK);
    merc = mix(merc, vec3(0.03, 0.035, 0.045), smoothstep(0.9, 0.985, graze) * 0.85);
    // the lamp: a tight hot core with a soft halo round it (two GGX lobes), as wet metal catches a light
    vec3 hv = normalize(key + v);
    float ndh = max(dot(normalize(nw), hv), 0.0), ndh2 = ndh * ndh;
    float a1 = 0.0036, d1 = ndh2 * (a1 - 1.0) + 1.0;
    float a2 = 0.09, d2s = ndh2 * (a2 - 1.0) + 1.0;
    float sl = max(dot(n, key), 0.0);
    merc += vec3(1.0, 0.98, 0.95) * sl * (min(a1 / (3.14159 * d1 * d1), 60.0) * 0.03 + a2 / (3.14159 * d2s * d2s) * 0.05);
    env = merc;
    c = mix(env, env * 0.05, uChromeDark * (1.0 - bodyK * 0.7));
    glow = vec3(0.0);
    // an eye stalk's knurled focus ring, its dark bands and its coiled cable: gunmetal, ridged round, the room
    // only a glint on each ridge
    if (piece == ${FIG_PIECE.camring}) {
      float kn = step(0.5, fract(vUv.x * 96.0)), dia = step(0.5, fract(vUv.x * 48.0 + vUv.y * 160.0));
      c = env * vec3(0.62, 0.63, 0.66) * (0.55 + 0.45 * kn * (0.6 + 0.4 * dia)) + step(0.5, dot(spec, vec3(0.333))) * vec3(0.5) * kn;
    }
    // a built body (figure.js robotMesh), all of it chrome: its dark parts a darker mirror, its cables ribbed mirror
    // conduit; its plates the mirror with their seams cut in, a groove every 11 cm
    // up and a few across, dark at the bottom; its visor dark glass with a thin slit of the eyes' warm light
    if (piece == ${FIG_PIECE.robodark}) c = env * vec3(0.42, 0.43, 0.47) + step(0.5, dot(spec, vec3(0.333))) * vec3(0.4);
    // carbon fibre: a 2x2 twill of 8 mm tows round the waist, each tow a little rounded and catching the light along
    // its own run (the warp and the weft lit differently as the surface turns), under a clear coat that gives back a
    // faint mirror of the room and a hard highlight. Far off, where a tow is under a pixel, the weave's average.
    if (piece == ${FIG_PIECE.carbon}) {
      vec2 wv = vec2(atan(vRest.x, vRest.z + 0.005) * 0.07, vRest.y) / 0.008;
      vec2 cell = floor(wv), f = fract(wv);
      bool warp = mod(cell.x + cell.y, 4.0) < 2.0;
      float across = warp ? f.x : f.y, bulge = sqrt(max(0.0, 1.0 - pow(across * 2.0 - 1.0, 2.0)));
      float sheenW = 0.5 + 0.5 * n.y, sheenF = 0.5 + 0.5 * abs(dot(n, normalize(vec3(-v.z, 0.0, v.x) + 1e-4)));
      float tow = (warp ? sheenW : sheenF) * (0.35 + 0.65 * bulge);
      float fine = 1.0 - smoothstep(0.6, 1.2, max(fwidth(wv.x), fwidth(wv.y)));
      tow = mix(0.45, tow, fine);
      float fr = pow(1.0 - max(dot(n, v), 0.0), 3.0);
      c = vec3(0.012, 0.013, 0.016) + vec3(0.16, 0.165, 0.18) * tow * tow + env * (0.03 + 0.45 * fr) * (1.0 - uChromeDark);
      c += step(0.55, dot(spec, vec3(0.333))) * vec3(0.75);
    }
    if (piece == ${FIG_PIECE.cable}) c = env * vec3(0.5, 0.51, 0.55) * (0.6 + 0.4 * step(0.5, fract(vUv.y * 140.0))) + step(0.5, dot(spec, vec3(0.333))) * vec3(0.3);
    if (piece == ${FIG_PIECE.roboplate}) {
      vec2 gq = vec2(vRest.y / 0.11 + 0.37, abs(vRest.x) / 0.15 + 0.12);
      vec2 gd = abs(fract(gq + 0.5) - 0.5) / max(fwidth(gq), vec2(1e-4));
      float seam = 1.0 - smoothstep(0.35, 1.2, min(gd.x, gd.y));
      c = mix(c, c * 0.16, seam * 0.85);
    }
    if (piece == ${FIG_PIECE.visor}) {
      float gAll = (uLensG[0] + uLensG[1] + uLensG[2] + uLensG[3] + uLensG[4] + uLensG[5]) / 6.0, fr = pow(1.0 - max(dot(n, v), 0.0), 3.0);
      c = vec3(0.018, 0.02, 0.028) + env * (0.04 + 0.3 * fr);
      float slit = exp(-pow((vRest.y - 1.611) / 0.0045, 2.0)) * (1.0 - smoothstep(0.026, 0.036, abs(vRest.x)));
      glow += vec3(1.0, 0.52, 0.16) * gAll * slit * 1.6;
      c += vec3(1.0, 0.62, 0.3) * gAll * slit * 0.8;
    }
    // coming into being (gl/room-people.js stalkBones): a wireframe of it builds from its toes to the top of its head,
    // cyan lines on the white, and the chrome fills in behind it from the feet; nothing above the wire's front. Then,
    // until its eyes are on, its mirror is duller
    if (uWake < 1.0) {
      // (the print's clock: 0 to 1 over the first 0.15 of the wake; the wire front eases in and out, the fill trails it)
      float pk = clamp(uWake / 0.15, 0.0, 1.0);
      float pw = clamp(pk / 0.7, 0.0, 1.0), ps = clamp((pk - 0.3) / 0.7, 0.0, 1.0);
      float hw = -0.05 + pw * pw * (3.0 - 2.0 * pw) * 2.75, hs = -0.05 + ps * ps * (3.0 - 2.0 * ps) * 2.75;
      // sparks spat off the front as it climbs: a few cells near it lit for a moment, above it as well as below
      vec3 sc = floor(vRest * vec3(38.0, 46.0, 38.0));
      float sh = fract(sin(dot(sc, vec3(12.9898, 78.233, 37.719)) + floor(uWake * 900.0) * 0.618) * 43758.5453);
      float nearF = exp(-pow((vRest.y - hw) / 0.09, 2.0)) * step(hw, 2.6);
      bool spark = sh > 0.93 - 0.05 * nearF && nearF > 0.25;
      if (vRest.y > hw && !(spark && vRest.y < hw + 0.07)) discard;
      if (vRest.y > hs) {
        // the wire: a finer cage than the shell's, a band of it ahead of the fill, the rim always drawn
        vec3 wq = vRest / vec3(0.032, 0.04, 0.032);
        vec3 wd = abs(fract(wq - 0.5) - 0.5) / max(fwidth(wq), vec3(1e-4));
        float wl = 1.0 - smoothstep(0.8, 1.8, min(min(wd.x, wd.y), wd.z)), rimW = smoothstep(0.7, 0.9, 1.0 - max(dot(n, v), 0.0));
        // scan slices flickering on behind the front, as if it's being read line by line
        float slice = step(0.6, fract(sin(floor(vRest.y * 70.0) * 91.7 + floor(uWake * 600.0)) * 4375.85)) * exp(-(hw - vRest.y) / 0.25);
        if (max(max(wl, rimW), slice) < 0.3 && !spark) discard;
        c = mix(vec3(0.05, 0.62, 1.0), vec3(0.55, 0.95, 1.0), max(rimW, slice));
        glow += vec3(0.1, 0.7, 1.0) * (0.5 + 0.9 * slice);
      }
      if (spark) { c = vec3(0.85, 1.0, 1.0); glow += vec3(0.7, 1.0, 1.0) * 2.5; }
      // the front white-hot, rings of afterglow falling back from it, and the fill's own seam
      float rings = 0.0;
      for (int k = 1; k <= 3; k++) { float ry = hw - float(k) * 0.16 * (1.0 + 0.4 * float(k)); rings += exp(-pow((vRest.y - ry) / 0.012, 2.0)) * (0.9 - 0.25 * float(k)); }
      glow += vec3(0.4, 0.92, 1.0) * (exp(-pow((vRest.y - hw) / 0.03, 2.0)) * 3.2 + rings * step(vRest.y, hw)) * step(hw, 2.6) * (0.85 + 0.15 * sin(uWake * 2400.0));
      glow += vec3(0.4, 0.92, 1.0) * exp(-pow((vRest.y - hs) / 0.05, 2.0)) * step(hs, 2.6) * 2.0;
      c = mix(c * vec3(0.66, 0.68, 0.72), c, smoothstep(0.15, 0.28, uWake) * step(vRest.y, hs) + step(hs, vRest.y));
    }
  }
  // an eye stalk's glass (figure.js stalkMesh: which eye in its aux, the point on the glass in its uv)
  if (piece == ${FIG_PIECE.camlens}) {
    int eye = int(clamp(floor((vAux - ${FIG_PIECE.camlens}.0) / 0.035 + 0.5), 0.0, 11.0));
    vec3 rd = reflect(-v, n);
    vec3 envL = mix(vec3(0.93, 0.955, 1.0), vec3(1.0, 0.985, 0.955), 0.5 + 0.5 * rd.x) * (1.0 - uChromeDark * 0.95);
    vec3 gl2;
    c = lensGlass(vUv, eye, n, v, envL, gl2);
    glow = gl2;
    ink = 0.0;
  }
  // where the made body ends: the laser's line, or on an arm still being made, its own line from the shoulder down
  float lineY = uLaserY, side = uPrintUp > 0.5 ? -1.0 : 1.0;
  // (the arm is the wireframe's own arm and hand, wArm/wHand below: past 0.205 beside the chest, 0.15 below it. At 0.205
  // all the way down, the forearm's inner half and the hand printed with the body, and the outer half later)
  bool onArm = uPrintUp > 0.5 && abs(vRest.x) > (vRest.y > 1.19 ? 0.205 : 0.15) && vRest.y > 0.55 && vRest.y < 1.5;
  if (onArm) { float k = vRest.x > 0.0 ? uArmK.x : uArmK.y; if (k < 1.0) { lineY = 1.52 - k * 0.9; side = 1.0; } }
  bool made = side > 0.0 ? vRest.y >= lineY : vRest.y < lineY;
  if (uOutline > 0.5 && made) {
    // printed: the body as it is, the line hot where the laser is, a cyan afterglow fading back from it
    float dp = (vRest.y - lineY) * side;
    c += vec3(0.6, 1.0, 1.0) * exp(-dp * dp / 0.0005) * 2.6 + vec3(0.15, 0.75, 1.0) * exp(-dp / 0.09) * 0.7;
  }
  if (uOutline > 0.5 && !made) {
    float rim = pow(1.0 - max(dot(n, v), 0.0), 1.6);
    float scan = 1.0 - smoothstep(0.0, 0.16, abs(fract(vRest.y * 11.0 - uOutlineT * 0.35) - 0.5) * 2.0);
    vec3 cell = floor(vRest * 70.0);
    float tw = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float glit = step(0.975, fract(tw + uOutlineT * 0.4 * (0.5 + tw)));
    // A WIREFRAME (the In Between's new arrival): only the lines of a grid on the rest frame are drawn, rings round
    // every limb and lines along it, about a pixel wide off the derivatives, and the silhouette. Between them, nothing.
    // The hands are what you look at longest, a forearm's length from your eyes, and at the body's 4.5 cm a palm got
    // two lines: there the cage is four times as fine (as handSkin finds the hand: out past the hips, below the wrist's
    // strap), and each finger and the thumb gets rings along it off its own length (vAux) and lines along its sides.
    bool wHand = abs(vRest.x) > 0.15 && vRest.y < 0.885 && vRest.y > 0.55;
    // (the arms between them as fine as the hands, so the forearm you see past your wrist carries the same cage. The
    // forearm hangs at x 0.195, so its inner face is at about 0.155: below the elbow, where the waist is narrower than
    // that, the cut is the hand's 0.15, or the inner half kept the body's coarse grid; beside the chest it's 0.205)
    bool wArm = !wHand && abs(vRest.x) > (vRest.y > 1.19 ? 0.205 : 0.15) && vRest.y < 1.5 && vRest.y > 0.55;
    vec3 gq = vRest / (wHand ? vec3(0.011, 0.013, 0.011) : wArm ? vec3(0.012, 0.014, 0.012) : vec3(0.045, 0.06, 0.045));
    vec3 gd = abs(fract(gq - 0.5) - 0.5) / max(fwidth(gq), vec3(1e-4));
    float wire = 1.0 - smoothstep(1.0, 2.1, min(min(gd.x, gd.y), gd.z));
    if (wHand && vAux < -0.5 && vUv.y > 1.5 && vUv.y < 2.5) {
      vec2 fq = vec2((-vAux - 1.0) * 6.0, vUv.x * 4.0);
      vec2 fd = abs(fract(fq - 0.5) - 0.5) / max(fwidth(fq), vec2(1e-4));
      wire = max(wire, 1.0 - smoothstep(1.0, 2.1, min(fd.x, fd.y)));
    }
    float edge = smoothstep(0.74, 0.92, rim);
    if (max(wire, edge) < 0.3) discard;
    // (a deep cyan-blue, so it reads on the In Between's white; the silhouette brighter)
    vec3 core = vec3(0.06, 0.5, 0.92);
    c = mix(core * 0.8, vec3(0.35, 0.85, 1.0), edge) + core * scan * 0.3 + vec3(0.6, 0.95, 1.0) * glit * 0.6;
    if (uOutlineForm < 1.0) {
      // each grain's turn: its own hash, and later the further it is from the hands (rest x out along the arms) and
      // from the feet, so it builds in from both and meets at the chest
      float fromHands = 1.0 - smoothstep(0.1, 0.75, abs(vRest.x)), fromFeet = clamp(vRest.y / 1.75, 0.0, 1.0);
      float turn = tw * 0.3 + min(fromHands, fromFeet) * 0.7;
      float lead = uOutlineForm * 1.15 - turn;
      if (lead < 0.0) discard;
      c += vec3(1.0) * (1.0 - smoothstep(0.0, 0.08, lead)) * 2.2;
    }
    glow = vec3(0.0);
    ink = 0.0;
  }
  c += glow;
  c = mix(c, min(uLine, c * 0.32), 0.85 * ink);
  if (eyeHole && uChrome < 0.5) discard;
  outColor = vec4(finish(c), 1.0);
}`;

// The ink: ink.js's INK_VS with the skinning in front (as gl/ballpark.js SKIN_INK_VS), and set
// behind the body by uBack metres along the eye's ray rather than by a constant in clip space. A
// clip-space bias is a world depth that shrinks with the square of the distance: the room's
// 0.0004 is centimetres on a wall across the room and 3 mm on a face at arm's length, less than
// a grazing cheek falls away across the line's few pixels, and the ink came through the cheek.
const INK_VS = `#version 300 es
layout(location = 0) in vec3 aPos0;
layout(location = 1) in vec3 aNor0;
${SKIN_VS_GLSL}
uniform mat4 uVP;
uniform vec2 uRes;
uniform vec4 uInk;
uniform vec3 uKey; uniform float uWeigh;
layout(location = 2) in vec2 aUv;
layout(location = 5) in float aSlot;
uniform vec3 uEyeI; uniform float uBack; uniform float uInkK;
layout(location = 6) in float aAux;
// the eye arms' welded normals (figure.js out.NI), so the shell stays closed over their hard edges; zero elsewhere
layout(location = 9) in vec3 aNorI;
// how high up its rest frame the line is drawn, for a figure being printed (INK_FS uInkCut)
out float vInkY;
// a growth (figure.js MUTATION_LOOK) is inked heavier than the body, as a comic draws the thing it wants you to see
float growInk(float slot, float aux) { return is(slot, ${FIG_SLOT.horn}.0) || (abs(slot) < 0.5 && aux > 16.5) || aBones.x > ${FIGURE_BONES.length}.0 - 0.5 ? 1.35 : 1.0; }
// A bare arm has no line where it joins the shoulder. The shoulder is one form with the chest and the trapezius,
// and a line all the way round the top of the arm hung it on the body like a doll's. So round the deltoid (the
// sculpted arm's skin, aux the sleeve's piece) the line is set much further back along the eye's ray: wherever the
// chest, the trapezius or the back is behind it, they cover it, and only where there's nothing behind, the
// shoulder's own outline against the room, does it show. 0 is the ordinary line, 1 the deltoid's.
// (a sleeve the same, from the armpit up: a heavy line round its whole top made it a pad stuck on beside the chest)
float joinInk(float slot, float aux, vec3 r) {
  if (!is(aux, ${FIG_PIECE.sleeve}.0)) return 0.0;
  if (is(slot, ${FIG_SLOT.skin}.0)) return smoothstep(1.2, 1.3, r.y);
  return is(slot, ${FIG_SLOT.top}.0) || is(slot, ${FIG_SLOT.shirt}.0) ? smoothstep(1.29, 1.36, r.y) : 0.0;
}
// the trunk itself, bare or dressed
bool trunk(float slot, float aux) { return is(aux, ${FIG_PIECE.torso}.0) && (is(slot, ${FIG_SLOT.skin}.0) || is(slot, ${FIG_SLOT.top}.0) || is(slot, ${FIG_SLOT.shirt}.0)); }
// The top of the shoulders, from beside the neck out to the arm, is seen almost edge on, so it falls away behind its
// own front edge by far more than uBack within the line's few pixels, and the line of the front edge stood in front
// of it: a black wedge from the neck to the shoulder on everybody, bare or dressed. Its line is set back past the
// whole of it, like the deltoid's, so only the outline against the room is left. (Not beside the neck, where a
// collar's or a neckline's edge keeps its line over the skin.)
float ridgeInk(float slot, float aux, vec3 r) {
  if (!trunk(slot, aux)) return 0.0;
  return smoothstep(1.36, 1.4, r.y) * smoothstep(0.055, 0.08, abs(r.x));
}
// Set back alone, the line still showed at the front, where the deltoid sinks into the pec and the chest is
// barely behind it. So round the join the arm's line also thins to nothing on the faces that turn in toward
// the body or forward onto the chest (the rest pose's normal, arms down), and keeps its width only on the
// shoulder's outer round, its outline against the room. 1 is the full line.
// (An arm held out has air under it, not the body, so there its underside keeps its line: main.)
float joinWidth(float j, vec3 r, vec3 nr) {
  float outward = sign(r.x) * nr.x / max(length(nr), 1e-4);
  // (above the armpit the line holds only on what faces squarely out: turned a little to the front or the back it
  // was still half a line, running up between the arm and the body to the top of the shoulder)
  return 1.0 - j * mix(smoothstep(0.55, 0.15, outward), smoothstep(0.85, 0.55, outward), smoothstep(1.3, 1.36, r.y));
}
// The other half of that join: the bare torso's own line down its side at the shoulder, which showed between the
// chest and a hanging arm as a line all the way up to the top of the shoulder. It goes where the torso faces out
// to the side, and stays on the shoulder's top.
float trunkWidth(float slot, float aux, vec3 r, vec3 nr) {
  if (!trunk(slot, aux)) return 1.0;
  // (and above the armpit there's none at all beside the arm, front or back: only what faces up, the line of the
  // shoulder's top in toward the neck, is kept. The arm joins at the armpit and nowhere over it.)
  float ln = max(length(nr), 1e-4), side = smoothstep(0.3, 0.65, sign(r.x) * nr.x / ln), notTop = 1.0 - smoothstep(0.35, 0.75, nr.y / ln);
  return 1.0 - smoothstep(1.27, 1.33, r.y) * max(smoothstep(0.11, 0.14, abs(r.x)) * max(side, notTop), smoothstep(0.15, 0.17, abs(r.x)));
}
${FACELESS_GLSL}void main() {
  vec3 aPos = aPos0, aNor = dot(aNorI, aNorI) > 0.25 ? aNorI : aNor0, aNorF = aNor;
  faceless(aPos, aNor, aNorF, aSlot);
  // a cut vertex is gathered to the middle of the neck, so a triangle across the cut closes the neck over (a
  // vertex thrown off screen stretched those triangles across the frame)
  vec3 aPosC = headCut(aPos, aSlot) ? vec3(0.0, uNoHead, 0.0) : aPos;
  vInkY = aPosC.y;
  mat3 hR; vec3 hO;
  handXf(aPosC, aAux, hR, hO);
  vec3 sN = aNor, sNF = aNor;
  vec3 p = polePress(hairSway(drape(skinPos(faceLift(mouthMorph(psdBend(flexPush(capRound(holdPush(hR * aPosC + hO, aPosC, aAux), aPosC, sN, sNF), aPosC, aNor), aPosC), aSlot, aUv), aSlot), aPosC), aPosC, aSlot, aAux), aPosC, aSlot, aAux, aUv)), sn = skinAll(vec4(hR * sN, 0.0));
  float grow = growInk(aSlot, aAux) * trunkWidth(aSlot, aAux, aPosC, aNor);
  // an eye and its lids take no outline: the lids' dark undersides are its line
  if (aSlot > ${FIG_SLOT.eye}.0 - 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float join = joinInk(aSlot, aAux, aPosC);
  // a man's genitals (figure.js groin forms, the same region the jiggle moves) stand only a couple of centimetres off
  // the body, so a line set back by uBack fell behind the torso and they had none: theirs isn't set back, and it's
  // drawn heavy, a thick comic line round each form (David 2026-12-03)
  float gk = is(aSlot, ${FIG_SLOT.skin}.0) && is(aAux, ${FIG_PIECE.torso}.0) ? exp(-pow(aPosC.x / 0.034, 2.0)) * smoothstep(0.87, 0.85, aPosC.y) * smoothstep(0.74, 0.77, aPosC.y) * smoothstep(0.045, 0.06, aPosC.z) : 0.0;
  grow *= 1.0 + 1.2 * gk;
  p += normalize(p - uEyeI) * uBack * (1.0 + 5.0 * max(join, ridgeInk(aSlot, aAux, aPosC))) * (1.0 - gk);
  if (gLap > 0.0) sn = mix(sn, vec4(sN, 0.0) * gLapM, gLap);
  float nl = dot(sn, sn);
  vec4 c = uVP * vec4(p, 1.0);
  if (nl < 0.01 || c.w <= 0.0) { c.z += uInk.w * max(c.w, 0.0); gl_Position = c; return; }
  vec3 n = sn * inversesqrt(nl);
  // a skirt held off the thighs lies on their surface, so its outline goes out along that surface's normal. Along
  // the cloth's own, from before it was moved, the outline's shell came through the dress in black wedges
  if (gPush > 0.0) n = normalize(mix(n, gPushN, smoothstep(0.0, 0.006, gPush)));
  vec4 cn = uVP * vec4(p + n * uInk.x, 1.0);
  vec2 d = (cn.xy / max(cn.w, 1e-3) - c.xy / c.w) * uRes * 0.5;
  float L = length(d);
  vec2 dir = L > 1e-4 ? d / L : vec2(0.0);
  float wk = mix(max(uWeigh, 1.0), 1.0, smoothstep(-0.5, 0.7, dot(n, uKey)));
  // (their line is never thinned on the lit side, and sits only a little behind them, so a thigh just behind still
  // shows it: deeper, and it sank under the leg and they read as part of it)
  wk = mix(wk, max(wk, max(uWeigh, 1.0)), gk);
  c.xy += dir * clamp(L, uInk.y * (1.0 + gk), uInk.z) * wk * uInkK * grow * joinWidth(join * smoothstep(1.3, 0.7, aPosC.x < 0.0 ? uPsdA.y : uPsdA.x), aPosC, aNor) / (uRes * 0.5) * c.w;
  c.z += uInk.w * c.w * (1.0 - 0.75 * gk);
  gl_Position = c;
}`;
// THE CENSOR BOX. Outside the mature layer a bare body's private parts used to be painted over on the skin itself
// (censor() in the lit shader, still what a caller without boxes gets, and what stands in until this has linked).
// A caller that asks for `panels` gets this instead, as The Sims does it: the body is drawn whole, and over each
// place sits a small shallow box fixed to the body, a flat square lid a few centimetres off the skin with short
// sides running back into it. It doesn't turn to the camera; it lies on the body and goes where the body goes, and
// its sides are what's in the way from side on. Every face of it is a mosaic of the picture behind it: the picture
// is copied as it stands, and each square tile of a face (the tiles are fixed to the box) is the average of what
// was behind that tile. It's drawn last, by the caller (layer.censor), after the whole scene, and writes depth.
const CENSOR_VS = `#version 300 es
layout(location = 0) in vec3 aPos;      // a corner of a face, in the scene's metres
layout(location = 1) in vec2 aUv;       // where that is on its face, in metres from the face's middle
layout(location = 2) in vec3 aU;        // the face's two directions in the scene, a metre of each
layout(location = 3) in vec3 aV;
uniform mat4 uVP;
out vec3 vPos; out vec2 vUv; out vec3 vU; out vec3 vV;
void main() { vPos = aPos; vUv = aUv; vU = aU; vV = aV; gl_Position = uVP * vec4(aPos, 1.0); }`;
const CENSOR_FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec2 vUv; in vec3 vU; in vec3 vV;
uniform mat4 uVP;
uniform sampler2D uShot;      // the picture, copied just before the box is drawn
uniform vec4 uBox;            // the part of the picture that was copied: its corner and its size, in pixels
uniform vec4 uRes;            // the picture's size in pixels, and 1 / the copy's texture size
uniform float uCell;          // one tile's side, in metres
out vec4 o;
void main() {
  vec2 c = (floor(vUv / uCell) + 0.5) * uCell;
  // a tile is the average of nine places on it, each found on the picture through the camera, so a tile doesn't
  // flicker as one pixel under its middle changes
  vec3 sum = vec3(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 q = c + vec2(float(i), float(j)) * uCell * 0.3 - vUv;
    vec4 k = uVP * vec4(vPos + vU * q.x + vV * q.y, 1.0);
    vec2 px = clamp((k.xy / max(k.w, 1e-4) * 0.5 + 0.5) * uRes.xy, uBox.xy + 0.5, uBox.xy + uBox.zw - 0.5);
    sum += texture(uShot, px * uRes.zw).rgb;
  }
  o = vec4(sum / 9.0, 1.0);
}`;
// THE LIT PROGRAM IS TWO. As one, everything a figure can be painted with was inlined into a single main(), and
// D3D's compile time climbs far faster than the size: 166,000 characters took two and a half to four minutes to
// link, failed outright some of the time, and took the GPU process with it when a little more was added. The same
// source built twice, each with half of main() left out, links in a fraction of that, the two side by side:
//   FS_FACE   the face; none of the cloth's paint, and none of the other features'
//   FS_FEAT   the eyes, lids, ears, neck, hair and hair cards (the rest of FIG_HEAD_SLOTS)
//   FS_CLOTH  everything worn (FIG_CLOTH_SLOTS); none of the head's, and none of the bare body's skin, horn or salvage
//   FS_BARE   the bare skin below the neck, horn and salvage; none of the head's or the clothes'
// The body was one program, FS_BODY, until 2026-12-09: on Direct3D 11 (an RTX 2070 Super) it took 62 s to link,
// and the sculpted skin's painters and the clothes' painters together were most of that, each far more than its share.
// What's common (the light, the tone, tattoos, mutations) is in both. meshOf puts a mesh's head triangles first,
// so each program draws its own run of the index buffer. A slot added has to be in FIG_HEAD_SLOTS, FIG_CLOTH_SLOTS or neither (the bare body's).
const FIG_PART = (src, defs) => Object.entries(defs).reduce((t, [k, v]) => t.replace('#define ' + k + ' ' + (k === 'FIG_HEAD' || k === 'FIG_BODY' ? 0 : 1), '#define ' + k + ' ' + v), src);
const FS_FACE = FIG_PART(FS, { FIG_HEAD: 1, FIG_CLOTH: 0, FIG_BARE: 0, FIG_FEAT: 0 }), FS_FEAT = FIG_PART(FS, { FIG_HEAD: 1, FIG_CLOTH: 0, FIG_BARE: 0, FIG_FACE: 0 });
const FS_CLOTH = FIG_PART(FS, { FIG_BODY: 1, FIG_BARE: 0 }), FS_BARE = FIG_PART(FS, { FIG_BODY: 1, FIG_CLOTH: 0 });
// RENDER_TUNE.glNoiseTex 0 (windshield.js sets globalThis.__glNoiseTex): the old lit programs, built cold when a figure layer is made
const FIG_MATH = (src) => src.replace('#define FIG_FAST 1', '#define FIG_FAST 0');
const FIG_HEAD_SLOTS = new Set([FIG_SLOT.eye, FIG_SLOT.lid, FIG_SLOT.face, FIG_SLOT.ear, FIG_SLOT.neck, FIG_SLOT.hair]);
// (the shader's FIG_CLOTH blocks paint these slots and no others; skin, horn and salvage are FS_BARE's)
const FIG_CLOTH_SLOTS = new Set([FIG_SLOT.top, FIG_SLOT.legs, FIG_SLOT.shoes, FIG_SLOT.hat, FIG_SLOT.specs, FIG_SLOT.collar, FIG_SLOT.gear, FIG_SLOT.pad, FIG_SLOT.cloak, FIG_SLOT.shirt]);
// 0 the face (FS_FACE), 1 the clothes, 2 the bare body, 3 the head's other features (FS_FEAT), which also draws the hair cards
const partOf = (slot) => (slot === FIG_SLOT.face ? 0 : FIG_HEAD_SLOTS.has(slot) ? 3 : FIG_CLOTH_SLOTS.has(slot) ? 1 : 2);
const INK_FS = `#version 300 es
precision highp float;
uniform vec3 uCol;
uniform float uInkCut;
in float vInkY;
out vec4 outColor;
// (uInkCut is the cut plus 100, so its default 0 cuts nothing for anybody else drawn with this program)
void main() { if (uInkCut > 0.5 && vInkY > uInkCut - 100.0) discard; outColor = vec4(uCol, 1.0); }`;
// THE STAND-IN: the same body on the same bones, each slot its flat colour in the room's comic light, with no
// paint, face or hair cards. The lit shader takes over a minute to compile the first time after it changes
// (an empty driver cache) and a couple of seconds after that, and until it has, this is who's in the room:
// a show on the TV ran several scenes on an empty set before. It's the room program's size, so it's ready
// as soon as the room is.
// Depth only, for a shadow map with no colour target (gl/spotshadow.js): the figure skinned by its own vertex shader
// and nothing written but its depth. The ballpark's towers and sun cast its men with it (gl/ballpark-figures.js).
const DEPTH_FS = `#version 300 es
precision highp float;
void main() {}`;
const QUICK_FS = `#version 300 es
precision highp float;
in vec3 vPos; in vec3 vNor; in vec3 vNorF; in vec3 vRest; flat in float vSlot;
uniform vec3 uCol[20];
uniform float uSurf[20];
uniform vec3 uShade;
uniform vec4 uKeyP;
out vec4 outColor;
${ROOM_LIGHT_GLSL}
void main() {
  int s = int(vSlot + 0.5);
  if (s == ${FIG_SLOT.card}) discard;
  vec3 n = normalize(vNor), v = normalize(uEye - vPos), nf = normalize(vNorF) * (dot(n, v) < 0.0 ? -1.0 : 1.0);
  vec3 base = uCol[s] * (0.72 + 0.28 * clamp(vRest.y / 0.9, 0.0, 1.0));
  vec3 key = normalize((uKeyP.w > 0.5 ? uKeyP.xyz : dot(uLampC, vec3(0.333)) > 0.01 ? uLampP[0] : uWinP[0]) - vPos), dFull, sFull;
  float lit;
  roomLight(vPos, key, v, uSurf[s], dFull, sFull);
  outColor = vec4(finish(comicTone(base, nf, n, v, key, dFull, uAmb, uShade, lit)), 1.0);
}`;
// the stand-in first, so a new context's prewarm (programs.js) starts it ahead of the lit one, and the lit
// one late, after the rest of the room's or the rink's programs, which are waited on where it never is
const FIGURE_SCENES = ['room', 'rink'];
declareProgram(VS, QUICK_FS, null, { scenes: FIGURE_SCENES });
// ⚠ THE HALVES, NEVER THE WHOLE: nothing draws with the unsplit FS any more, and prewarming it handed the GPU a
// 176 KB shader that took over a minute on Direct3D and then failed to link; the GPU watchdog killed the process
// on the way, every WebGL context with it, and ROOM came back as "no WebGL2" (the Embassy, 2026-11-22).
declareProgram(VS, FS_CLOTH, null, { scenes: FIGURE_SCENES, late: true });
declareProgram(VS, FS_BARE, null, { scenes: FIGURE_SCENES, late: true });
declareProgram(VS, FS_FACE, null, { scenes: FIGURE_SCENES, late: true });
declareProgram(VS, FS_FEAT, null, { scenes: FIGURE_SCENES, late: true });
declareProgram(INK_VS, INK_FS, null, { scenes: FIGURE_SCENES });

// THE WARM-UP: the figure's programs compiled once in a throwaway context, soon after the game loads, so the
// first room or TV finds them in the browser's shader cache. Measured on Direct3D 11 (Chrome's ANGLE runs the
// lit shader through FXC): over a minute cold, about 2 s from the cache in any later context. Nothing waits on
// it, and it's done once per page. Without KHR_parallel_shader_compile the link would block the page, so it's
// skipped, and the room compiles them as it always did. Resolves true once they've linked.
const WARM_POLL_MS = 250, WARM_GIVE_UP_MS = 10 * 60 * 1000;
let warming = null;
// the chrome mirror's cube (uChromeCube): a unit no other GLASS layer binds (gl/interiors.js, solids.js, actors.js list theirs)
export const CHROME_CUBE_UNIT = 17;
const NO_CAP = new Float32Array([0, 0, 0, 0]);   // no capsule in a chrome figure's reflection
export function warmFigure() {
  return (warming ??= new Promise((done) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const gl = canvas.getContext('webgl2');
    if (!gl || !gl.getExtension('KHR_parallel_shader_compile')) { done(false); return; }
    const progs = [[VS, QUICK_FS], [VS, FS_CLOTH], [VS, FS_BARE], [VS, FS_FACE], [VS, FS_FEAT], [INK_VS, INK_FS]].map(([vs, fs]) => layerProgramAsync(gl, vs, fs, 'figure warm-up'));
    // ⚠ NOBODY ELSE COMPILES THE BIG FOUR MEANWHILE (core/program.js holdCompile): GLASS's own layer, a TV's and the
    // rink's each started them again from nothing, three compiles at a time, and everybody's came in later for it.
    // Each is let go as it lands.
    const free = [FS_CLOTH, FS_BARE, FS_FACE, FS_FEAT].map((fs) => holdCompile(VS, fs));
    const t0 = performance.now();
    const finish = (ok) => { for (const f of free) f(); gl.getExtension('WEBGL_lose_context')?.loseContext(); done(ok); };
    const poll = () => {
      if (gl.isContextLost()) { for (const f of free) f(); done(false); return; }
      const in_ = progs.map((p) => p.ready());
      for (let i = 0; i < 4; i++) if (in_[i + 1]) free[i]();
      if (in_.every(Boolean)) { finish(true); return; }
      // a failed link stays not ready (and has said so in the console), so this gives up rather than poll for ever
      if (performance.now() - t0 > WARM_GIVE_UP_MS) { finish(false); return; }
      setTimeout(poll, WARM_POLL_MS);
    };
    setTimeout(poll, WARM_POLL_MS);
  }));
}

// The layer for one GL context. `light(prog)` sets the room's light uniforms on a program (room-renderer.js
// does it for its own); `draw(vp, recs, light)` draws them lit; `ink(vp, recs, set)` draws their
// outline with uniforms `set` puts on the ink program.
const NO_HOLD = new Float32Array(8);   // nothing held: the fingers bend free
const NO_FLEX = new Float32Array(4);   // every joint straight: no muscle moves
// THE CORRECTIVE SHAPES (docs/proposals/hd-figure.md "Corrective shapes"), the vertex shader's skinPos. `on` 0 is the
// skinning alone, to compare; the rest are their strengths and where they start and end, in radians of the joint.
export const FIGURE_PSD = { on: 1, seat: 1, knee: 1, elbow: 1, cap: 1, pitLin: 0.7, pitE0: 0.5, pitE1: 1.9, side: 0.8, sideZ: 0.14, sideE0: 1.6, sideE1: 2.6, sideFwd: 0.8 };
// Each arm's line in the chest's frame, off a record's rows (three of a bone's [rotation | move] rows, FIG_BONE_ROWS):
// how far it's raised from hanging, and how much of that is forward. Into `out` at i (elevation) and i + 2 (forward).
function armLift(rows, arm, out, i) {
  const c = FIGURE_BONE.chest * 12, a = arm * 12;
  // the bone's Y axis is its matrix's second column: rows[.. + 1], [.. + 5], [.. + 9]
  let cx = rows[c], cy = rows[c + 4], cz = rows[c + 8];
  let ux = rows[c + 1], uy = rows[c + 5], uz = rows[c + 9];
  let fx = rows[c + 2], fy = rows[c + 6], fz = rows[c + 10];
  const dx = -rows[a + 1], dy = -rows[a + 5], dz = -rows[a + 9];
  const n = Math.hypot(dx, dy, dz) || 1, nu = Math.hypot(ux, uy, uz) || 1, nf = Math.hypot(fx, fy, fz) || 1, nc = Math.hypot(cx, cy, cz) || 1;
  const down = -(dx * ux + dy * uy + dz * uz) / (n * nu), fwd = (dx * fx + dy * fy + dz * fz) / (n * nf), side = (dx * cx + dy * cy + dz * cz) / (n * nc);
  const e = Math.acos(Math.max(-1, Math.min(1, down)));
  out[i] = e;
  out[i + 2] = e > 0.05 ? fwd / Math.max(1e-3, Math.hypot(fwd, side)) : 0;
}
// How far an upper arm is turned about its own length, in radians: past the shortest swing that would take it from
// hanging to where it points. Straight up there's no one shortest swing, so it's let go before that.
function armTwist(rows, arm, e) {
  const c = FIGURE_BONE.chest * 12, a = arm * 12, n = (o, k) => Math.hypot(rows[o + k], rows[o + 4 + k], rows[o + 8 + k]) || 1;
  // the arm's column j along the chest's column i
  const d = (i, j) => (rows[c + i] * rows[a + j] + rows[c + 4 + i] * rows[a + 4 + j] + rows[c + 8 + i] * rows[a + 8 + j]) / (n(c, i) * n(a, j));
  // (the arm points down its -Y: the swing's own X and Z columns, worked out from where that points)
  const x = -d(0, 1), y = -d(1, 1), z = -d(2, 1), k = 1 / Math.max(1e-3, 1 - y);
  const X = [d(0, 0), d(1, 0), d(2, 0)], sx = [1 - x * x * k, x, -x * z * k], sz = [-x * z * k, z, 1 - z * z * k];
  return Math.atan2(-(X[0] * sz[0] + X[1] * sz[1] + X[2] * sz[2]), X[0] * sx[0] + X[1] * sx[1] + X[2] * sx[2]) * ease(2.7, 2, e);
}
// how far an arm raised by `e` is up to level, gone again on its way overhead (capRound)
const ease = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const armLevel = (e) => ease(0.7, 1.6, e) * ease(2.5, 1.9, e);
// the angle between two bones' long axes (their Y), 0 when they're in line
function bendOf(rows, a, b) {
  const A = a * 12, Bo = b * 12, ax = rows[A + 1], ay = rows[A + 5], az = rows[A + 9], bx = rows[Bo + 1], by = rows[Bo + 5], bz = rows[Bo + 9];
  const c = (ax * bx + ay * by + az * bz) / ((Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz)) || 1);
  return Math.acos(Math.max(-1, Math.min(1, c)));
}
// how much a biceps rises as its elbow bends (flexPush): by the muscle a body's weight and mass give it, a woman's less
function armSwell(key) {
  if (!key?.sculpt || key.body?.robot) return 0;
  const S = key.weight != null ? somaOf(key.weight) : null, m = S ? Math.max(0, Math.min(1, (S.muscle - 0.15) / 1.55)) : 0.5;
  return (0.35 + 0.65 * m) * (1 + 0.6 * ((key.mass ?? 0.5) - 0.5)) * (key.bust > 0 ? 0.6 : 1);
}
const PSD_A = new Float32Array(4), PSD_B = new Float32Array(4), PSD_C = new Float32Array(4), CAP_K = new Float32Array(4);
const NO_HAIR = [0, 0, 0];             // the hair at rest
// each mesh key's hand scales (uHandK): what its hands were built at, so the fingers fold at their own joints
const HAND_K = new WeakMap();
function handKFor(key) {
  if (!key || typeof key !== 'object') return handKOf(1);
  let v = HAND_K.get(key);
  if (!v) { v = handKOf(handScaleOf(key, 1), handScaleOf(key, -1), !!key.body?.spindly); HAND_K.set(key, v); }
  return v;
}
const SHARED_PROGS = new WeakMap();   // gl → Map(sources → program), createFigureLayer's prog
// `standIn: false` (a TV show's stage): nobody is drawn until the lit figure has linked, so the plain stand-in never airs
export function createFigureLayer(gl,{ half = false, panels = false, quick = false, standIn = true } = {}) {
  const fast = globalThis.__glNoiseTex !== 0;
  // ⚠ NEVER WAITED ON. The lit shader is ~114k characters; until it has linked in the background the
  // people are drawn by the stand-in, and until that has, not at all (programs.js layerProgramAsync)
  // ⚠ ONE LINK PER CONTEXT. Every layer on a context shares its programs: a wall TV's stage is a second room renderer
  // on GLASS's context, and with a link of its own it drew the anchor with the stand-in for the minute the lit shader
  // takes cold, beside a room whose people already had it. (Never deleted, so sharing is safe; a lost context drops them.)
  const made = (vs, fs, label) => { const P = layerProgramAsync(gl, vs, fs, label), u = {}; return { get p() { return P.p; }, ready: () => P.ready(), u: (n) => (n in u ? u[n] : P.ready() ? (u[n] = gl.getUniformLocation(P.p, n)) : null) }; };
  const prog = (vs, fs, label) => {
    let m = SHARED_PROGS.get(gl);
    if (!m) SHARED_PROGS.set(gl, (m = new Map()));
    const k = vs + '\u0000' + fs;
    let P = m.get(k);
    if (!P || gl.isContextLost() || (P.p && !gl.isProgram(P.p))) m.set(k, (P = made(vs, fs, label)));
    return P;
  };
  // `quick`: never link the lit programs at all, for a short-lived context (pipe-body.js) where linking them in the
  // background stalls the GPU process, and every other canvas with it, for most of a minute
  const NEVER = { p: null, ready: () => false, u: () => null };
  // ── A UNIFORM GOES TO THE GPU ONLY WHEN IT CHANGED ───────────────────────────────────────────────
  // pose() set about 40 uniforms per figure per pass, most of them the same default every time, and in Chrome each
  // is a validated call into the command buffer: the figures' uniform calls were the largest single cost of a frame
  // at the Clone Facility after the vehicles (2026-12-10). Each program keeps the last value it was sent per name
  // (`P.c`), and a call with the same numbers is skipped. ⚠ EVERY WRITE OF A NAME CACHED HERE GOES THROUGH THESE,
  // or the cache says a value the program doesn't hold: uChrome is set from three places, all of them here.
  const T4 = [0, 0, 0, 0];
  const sameAs = (P, n, v, k) => {
    const c = P.c || (P.c = new Map());
    let o = c.get(n);
    if (o && o.length === k) { let i = 0; while (i < k && o[i] === v[i]) i++; if (i === k) return true; }
    else c.set(n, o = new Array(k));
    for (let i = 0; i < k; i++) o[i] = v[i];
    return false;
  };
  const s1 = (P, n, x) => { const L = P.u(n); if (L) { T4[0] = x; if (!sameAs(P, n, T4, 1)) gl.uniform1f(L, x); } };
  const s2 = (P, n, a, b) => { const L = P.u(n); if (L) { T4[0] = a; T4[1] = b; if (!sameAs(P, n, T4, 2)) gl.uniform2f(L, a, b); } };
  const s3 = (P, n, a, b, c) => { const L = P.u(n); if (L) { T4[0] = a; T4[1] = b; T4[2] = c; if (!sameAs(P, n, T4, 3)) gl.uniform3f(L, a, b, c); } };
  const s4 = (P, n, a, b, c, d) => { const L = P.u(n); if (L) { T4[0] = a; T4[1] = b; T4[2] = c; T4[3] = d; if (!sameAs(P, n, T4, 4)) gl.uniform4f(L, a, b, c, d); } };
  const sv = (P, n, v, w) => { const L = P.u(n); if (L && !sameAs(P, n, v, v.length)) (w === 2 ? gl.uniform2fv : w === 3 ? gl.uniform3fv : gl.uniform4fv).call(gl, L, v); };
  const QUICK = prog(VS, QUICK_FS, 'figure stand-in'), LITC = quick ? { ...NEVER } : prog(VS, fast ? FS_CLOTH : FIG_MATH(FS_CLOTH), 'figure lit clothes'), LITB = quick ? { ...NEVER } : prog(VS, fast ? FS_BARE : FIG_MATH(FS_BARE), 'figure lit body'), LITF = quick ? { ...NEVER } : prog(VS, fast ? FS_FACE : FIG_MATH(FS_FACE), 'figure lit face'), LITH = quick ? { ...NEVER } : prog(VS, fast ? FS_FEAT : FIG_MATH(FS_FEAT), 'figure lit features'), INK = prog(INK_VS, INK_FS, 'figure ink');
  // the bare body first, then the clothes, then the head's with the hair cards last, which blend over what's behind them
  LITF.part = 0; LITC.part = 1; LITB.part = 2; LITH.part = 3;
  const LITS = [LITB, LITC, LITF, LITH], LIT = { ready: () => {
    // (every one is asked, not only up to the first that isn't in: asking is what starts one that was held)
    let ok = true;
    for (const P of LITS) if (!P.ready()) ok = false;
    return ok;
  } };
  // the censor's panel, for a caller that draws it (`panels`): until it has linked, the skin's own mosaic stands in
  const CENSOR = panels ? prog(CENSOR_VS, CENSOR_FS, 'figure censor') : null;
  const panelsOn = () => !!CENSOR && CENSOR.ready();
  let censorKit = null;
  // ⚠ AS FLOAT AS THE PICTURE IT COPIES (`fl`): drawn in GLASS (one-world's vat sleepers) the picture is an RGBA16F target,
  // and a blit from it into an 8-bit copy is refused (core/texture.js drawsFloat)
  const censorTarget = (w, h, fl = false) => {
    if (!censorKit) {
      const vao = gl.createVertexArray(), vb = gl.createBuffer(), tex = null, fb = gl.createFramebuffer();
      // five faces, six corners each, eleven numbers a corner: place, where on the face, the face's two directions
      const v = new Float32Array(5 * 6 * 11);
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, v.byteLength, gl.DYNAMIC_DRAW);
      [[0, 3, 0], [1, 2, 12], [2, 3, 20], [3, 3, 32]].forEach(([loc, n, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 44, off); });
      gl.bindVertexArray(null);
      censorKit = { vao, vb, tex, fb, tw: 0, th: 0, v };
    }
    const K = censorKit;
    // (as big as the biggest picture asked for, and never smaller again: a mirror's picture and the room's take turns)
    if (K.tw < w || K.th < h || !!K.fl !== fl) {
      K.tw = Math.max(K.tw, w); K.th = Math.max(K.th, h); K.fl = fl;
      gl.deleteTexture(K.tex);
      K.tex = texture2D(gl, { w: K.tw, h: K.th, format: fl ? gl.RGBA16F : gl.RGBA8, type: fl ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE });
      const was = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, K.fb);
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, K.tex, 0);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, was);
    }
    return K;
  };
  // compiled only for a caller that casts shadows with it (depth), so ROOM and the street never build it
  let DEPTH = null;
  const ready = () => LIT.ready() && INK.ready();
  // what draws the bodies now: the lit program, the stand-in while that's compiling, or nothing yet
  // (`__figureStandIn = true` in the console shows the stand-in, to look at)
  const body = () => (LIT.ready() && !globalThis.__figureStandIn ? LIT : standIn && QUICK.ready() ? QUICK : null);
  // the vertex shader's uniforms, which the body, its stand-in and its ink share: the bones, the cloth, the face's moves
  function pose(P, r, m) {
    const D = FIGURE_CUTS[r.key.cut] || FIGURE_CUTS.coat, sw = r.sway || [0, 0, 0], jg = r.jiggle || [0, 0, 0], sj = r.seatJ || [0, 0, 0], H = r.hands || handsOfGrip(r.grip);
    sv(P, 'uBone', r.rows, 4);
    s1(P, 'uNoHead', r.noHead || 0);
    // her pole, in the room ([x, z, r, foot, top]), or none
    { const q = r.pole; s4(P, 'uPole', q ? q[0] : 0, q ? q[1] : 0, q ? q[2] : 0, q ? 1 : 0); s2(P, 'uPoleY', q ? q[3] : 0, q ? q[4] : 0); }
    // a chrome figure's head is the faceless egg in every program that shares this vertex shader (stand-in, depth/shadow, lit, ink), so its shadow and depth match
    s1(P, 'uChrome', r.chrome ? 1 : 0);
    s4(P, 'uDrape', D.top.hem < 0.81 ? (D.front !== 'open' && cutIsDress(r.key.cut) ? 2 : 1) : 0, D.front === 'open' ? 1 : 0, D.top.hem, r.floor ?? -10);
    s3(P, 'uSway', sw[0], sw[1], sw[2]);
    { const C = r.coat; s4(P, 'uCoatK', C ? 1 : 0, (performance.now() / 1000) % 1000, C ? C.hem : 0, 0); if (C) { sv(P, 'uCoat', C.s, 3); sv(P, 'uCoatH', C.h, 3); } }
    s4(P, 'uBust', jg[0], jg[1], jg[2], r.jiggle ? r.key.bust || 0 : 0);
    s4(P, 'uSeat', sj[0], sj[1], sj[2], r.seatJ ? r.key.butt || 0 : 0);
    s1(P, 'uSqueeze', r.squeeze || 0);
    const gj = r.groinJ || [0, 0, 0];
    s4(P, 'uGroin', gj[0], gj[1], gj[2], r.groinJ ? 1 : 0);
    const hj = r.hairJ || NO_HAIR; s4(P, 'uHair', hj[0], hj[1], hj[2], r.hairJ ? hairLoose(r.key.style, r.key.beard) : 0);
    { const h2 = r.hairJ2 || hj, h3 = r.hairJ3 || h2, h4 = r.hairJ4 || h3; s3(P, 'uHair2', h2[0], h2[1], h2[2]); s3(P, 'uHair3', h3[0], h3[1], h3[2]); s3(P, 'uHair4', h4[0], h4[1], h4[2]); }
    sv(P, 'uHandL', H.L, 4); sv(P, 'uHandR', H.R, 4); sv(P, 'uHandX', H.handX, 4);
    sv(P, 'uHandK', handKFor(r.key), 4);
    sv(P, 'uHoldL', H.holdL || NO_HOLD, 4); sv(P, 'uHoldR', H.holdR || NO_HOLD, 4);
    s1(P, 'uOpenW', D.openW || 1);
    sv(P, 'uFlex', r.flex || NO_FLEX, 4);
    { const T = FIGURE_PSD, R = r.rows;
      if (T.on && R && R.length >= FIG_BONE_ROWS) {
        const B = FIGURE_BONE;
        armLift(R, B.uarmL, PSD_A, 0); armLift(R, B.uarmR, PSD_A, 1);
        PSD_B[0] = bendOf(R, B.pelvis, B.thighL); PSD_B[1] = bendOf(R, B.pelvis, B.thighR); PSD_B[2] = bendOf(R, B.thighL, B.shinL); PSD_B[3] = bendOf(R, B.thighR, B.shinR);
        PSD_C[0] = bendOf(R, B.uarmL, B.farmL); PSD_C[1] = bendOf(R, B.uarmR, B.farmR); PSD_C[2] = armSwell(r.key);
        // (a robot's plates are rigid, and turn whole)
        const cap = r.key?.body?.robot ? 0 : T.cap;
        CAP_K[0] = armTwist(R, B.uarmL, PSD_A[0]) * cap; CAP_K[1] = armTwist(R, B.uarmR, PSD_A[1]) * cap;
        CAP_K[2] = armLevel(PSD_A[0]) * cap * m.cap[0]; CAP_K[3] = armLevel(PSD_A[1]) * cap * m.cap[0];
      } else { PSD_A.fill(0); PSD_B.fill(0); PSD_C.fill(0); CAP_K.fill(0); }
      sv(P, 'uCap', CAP_K, 4); s1(P, 'uCapIn', m.cap[1]); sv(P, 'uPsdA', PSD_A, 4); sv(P, 'uPsdB', PSD_B, 4); sv(P, 'uPsdC', PSD_C, 4); s4(P, 'uPsdU', T.seat, T.knee, T.elbow, T.on ? 1 : 0); s4(P, 'uPsdK', T.on ? T.pitLin : 0, T.pitE0, T.pitE1, T.side); s4(P, 'uPsdS', T.sideZ, T.sideE0, T.sideE1, T.sideFwd); }
    sv(P, 'uMouthA', r.mouthA || [0, 0, 0], 3);
    s1(P, 'uBlink', r.blink || 0);
    sv(P, 'uWink', r.wink || NO_WINK, 2);
    s1(P, 'uBlink2', r.blink2 || 0);
    s1(P, 'uFaceUp', r.faceUp || 0);
    s1(P, 'uChinLong', r.chinLong || 0);
    sv(P, 'uRigA', r.rigA || NO_EXPR, 4); sv(P, 'uRigB', r.rigB || NO_EXPR, 4); sv(P, 'uRigC', r.rigC || NO_EXPR, 4);
  }
  const meshes = new Map();
  // how shut in each vertex is (figure-occlusion.js), baked once a figure and kept on it: here, where the mesh
  // goes to the GPU, and not in buildFigure, which the gates call thousands of times and never draw. The
  // Figure Lab turns it off with globalThis.__figAo = false, to compare
  const occlusion = (F) => (globalThis.__figAo === false ? new Float32Array(F.nv).fill(1) : (F.AO ||= occlusionOf(F)));
  function meshOf(key) {
    const k = figureKey(key);
    let m = meshes.get(k);
    const now = performance.now();
    if (m) { m.at = now; return m; }
    // the ones nobody's worn for a while leave the GPU as a new one comes in, as figure.js lets its own copies go
    if (meshes.size >= FIGURE_KEEP.keep) for (const [k2, o] of meshes) {
      if (now - o.at < FIGURE_KEEP.idleMs) continue;
      gl.deleteVertexArray(o.vao); for (const b of o.bufs) gl.deleteBuffer(b); gl.deleteBuffer(o.ib);
      meshes.delete(k2);
    }
    const F = buildFigure(key);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = (data, loc, size, type = gl.FLOAT, normalized = false) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      if (loc === 3) gl.vertexAttribIPointer(loc, size, type, 0, 0); else gl.vertexAttribPointer(loc, size, type, normalized, 0, 0);
      return b;
    };
    const bufs = [buf(F.P, 0, 3), buf(F.N, 1, 3), buf(F.UV, 2, 2), buf(F.B, 3, 4, gl.UNSIGNED_BYTE), buf(F.W, 4, 4), buf(new Float32Array(F.S), 5, 1), buf(F.A, 6, 1), buf(F.NF || F.N, 7, 3), buf(occlusion(F), 8, 1), buf(F.NI || new Float32Array(F.P.length), 9, 3)];
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    const cards = F.cards || { start: F.I.length, count: 0 }, opaque = cards.count ? cards.start : F.I.length;
    // the face's triangles first (FS_FACE), then the clothes' (FS_CLOTH), the bare body's (FS_BARE) and the head's other
    // features' (FS_FEAT), the cards where they were. runs[part] is [first index, count].
    const I = new F.I.constructor(F.I.length), runs = [];
    let at = 0;
    for (let part = 0; part < 4; part++) {
      const from = at;
      for (let t = 0; t < opaque; t += 3) if (partOf(F.S[F.I[t]]) === part) { I[at++] = F.I[t]; I[at++] = F.I[t + 1]; I[at++] = F.I[t + 2]; }
      runs.push([from, at - from]);
    }
    for (let t = opaque; t < F.I.length; t++) I[at++] = F.I[t];
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, I, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    // (16-bit indices, or 32 for a figure past 65,535 vertices)
    const wide = I instanceof Uint32Array;
    m = { at: now, cap: F.cap || [0, 0], vao, bufs, ib, n: F.I.length, cards, opaque, runs, nt: F.nt, it: wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, isz: wide ? 4 : 2 };
    meshes.set(k, m);
    return m;
  }
  const keyOf = (r) => r.key;

  // an empty cube for uChromeCube when no mirror pass has one (gl/interiors.js chromePass)
  let empty = null;
  const noCube = () => {
    // ⚠ NO gl.isTexture() HERE (as core/bluenoise.js): it's a round trip to the GPU process that waits on everything
    // queued, and this runs on every lit draw. With two close-up people on Marrow it was 7 to 9 ms of CPU a frame at
    // 1600x900 (2026-12-09). The texture lives on the context, so only a lost context loses it.
    if (empty && !gl.isContextLost()) return empty;
    empty = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, empty);
    for (let i = 0; i < 6; i++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return empty;
  };
  // the face atlas, with a one-texel stand-in (plain skin) until it has loaded
  const atlas = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, atlas);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([170, 0, 0, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.bindTexture(gl.TEXTURE_2D, null);
  const feed = createFaceAtlasFeed({ half, ink: true, Img: offPageImage() });
  let early = null;
  try { early = feed.poll(); } catch { early = null; }   // on its way before anybody's drawn
  // whether the faces are in yet: until then every face is the stand-in (a one-frame shot waits on it, card-photo.js)
  let atlasIn = false;
  function pollAtlas() {
    let img = null;
    try { img = early || feed.poll(); } catch { img = null; }
    early = null;
    if (!img) return;
    // ⚠ FLIPPED, NOT PREMULTIPLIED AND NOT COLOUR-CONVERTED: the four channels are masks
    // (actor-faces.js), as gl/actors.js uploads them
    gl.bindTexture(gl.TEXTURE_2D, atlas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, FACE_ATLAS.maxLevel - (half ? 1 : 0));
      gl.generateMipmap(gl.TEXTURE_2D);
      filterBound(gl, { mip: true });
      atlasIn = true;
    } catch { /* the stand-in stays */ }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  let tris = 0;
  return {
    get tris() { return tris; },
    // the lit programs linked and the faces uploaded: a frame drawn now is the finished figure, not its stand-in
    get finished() { return ready() && atlasIn; },
    // build a mesh ahead of its first draw (it takes some tens of milliseconds)
    prepare(key) { meshOf(key); },
    // the lit body and its ink have linked (the street's close-up level waits on this, gl/street-hd.js)
    get ready() { return ready(); },
    // the body is drawn at all, by the lit program or its quick stand-in (the real mesh, plainly shaded): pipe-body.js
    // shows it from here rather than wait the minute the lit program can take to link in a fresh context
    get drawable() { return !!body(); },
    // The censor's boxes (CENSOR_FS), over every bare body in `recs` outside the mature layer: one on each of a
    // woman's nipples, one on the front of the hips, one on the seat. Call it last, with the scene drawn: it copies
    // the picture and draws over it. w and h are the picture in pixels (its viewport at 0, 0). (`eye` isn't read: the
    // boxes are fixed to the body and no longer turn to the camera. It's kept so the callers' calls stand.)
    // Each is a square lid a little bigger than what it hides, `gap` off the skin and square to the bone it rides
    // (chest or pelvis), with four sides running `deep` back into the body. The lid covers from in front and a
    // side covers from side on; the two hips' boxes run back far enough to meet under the crotch. Four tiles across.
    censor(vp, recs, eye, w, h) {
      if (!panelsOn() || globalThis.__figureMature) return 0;
      const px = (p) => { const cw = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15]; return cw > 0.02 ? [((vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12]) / cw * 0.5 + 0.5) * w, ((vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13]) / cw * 0.5 + 0.5) * h] : null; };
      let n = 0, saved = null;
      for (const r of recs) {
        // (a figure of light has nothing on it to hide)
        if (r.outline) continue;
        const bust = r.key.bust ?? (r.key.build === 'woman' ? 0.35 : 0);
        const top = r.key.wear?.top === false && ((r.faceV ? r.faceV[3] : 0) > 0.5 || bust > 0.3), legs = r.key.wear?.legs === false;
        if (!top && !legs) continue;
        const R = r.rows, at = (o, p) => [R[o] * p[0] + R[o + 1] * p[1] + R[o + 2] * p[2] + R[o + 3], R[o + 4] * p[0] + R[o + 5] * p[1] + R[o + 6] * p[2] + R[o + 7], R[o + 8] * p[0] + R[o + 9] * p[1] + R[o + 10] * p[2] + R[o + 11]];
        const nx = r.nip ? r.nip[0] : 0.09, ny = r.nip ? r.nip[1] : 1.28, bz = 0.105 + 0.13 * bust * (0.4 + 0.6 * bust), br = 0.044 + 0.022 * bust, list = [];
        // [bone, its middle on the skin in the body's rest metres, half the lid's side, which way it faces, gap, deep]
        if (top) list.push([FIGURE_BONE.chest, [-nx, ny, bz], br, 1, 0.03, 0.09], [FIGURE_BONE.chest, [nx, ny, bz], br, 1, 0.03, 0.09]);
        if (legs) list.push([FIGURE_BONE.pelvis, [0, 0.838, 0.1], 0.066, 1, 0.05, 0.18], [FIGURE_BONE.pelvis, [0, 0.878, -0.125], 0.094, -1, 0.045, 0.14]);
        for (const [bone, c0, rad, face, gap, deep] of list) {
          const o = bone * 12, X = [R[o], R[o + 4], R[o + 8]], Y = [R[o + 1], R[o + 5], R[o + 9]], Z = [R[o + 2] * face, R[o + 6] * face, R[o + 10] * face];
          const L = at(o, [c0[0], c0[1], c0[2] + face * gap]);
          const P = (i, j, k) => [L[0] + X[0] * i + Y[0] * j - Z[0] * k, L[1] + X[1] * i + Y[1] * j - Z[1] * k, L[2] + X[2] * i + Y[2] * j - Z[2] * k];
          // the picture's box round all eight corners; the whole picture if one of them is behind the camera
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, all = true;
          for (const i of [-rad, rad]) for (const j of [-rad, rad]) for (const k of [0, deep]) { const q = px(P(i, j, k)); if (!q) { all = false; continue; } x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
          if (!all) { x0 = 0; y0 = 0; x1 = w; y1 = h; }
          x0 = Math.max(0, Math.floor(x0) - 1); y0 = Math.max(0, Math.floor(y0) - 1); x1 = Math.min(w, Math.ceil(x1) + 1); y1 = Math.min(h, Math.ceil(y1) + 1);
          const bw = x1 - x0, bh = y1 - y0;
          if (bw < 2 || bh < 2) continue;
          if (!saved) {
            saved = { draw: gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), read: gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), unit: gl.getParameter(gl.ACTIVE_TEXTURE), cull: gl.isEnabled(gl.CULL_FACE), blend: gl.isEnabled(gl.BLEND) };
            gl.activeTexture(gl.TEXTURE0);
            saved.tex = gl.getParameter(gl.TEXTURE_BINDING_2D);
            gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
            // a float picture (GLASS's) is copied into a float texture: a blit doesn't change the format
            // ⚠ ASKED ONCE PER FRAMEBUFFER (core/texture.js drawsFloat), not every frame: getFramebufferAttachmentParameter
            // is a round trip to the GPU process, and this ran in every frame and every mirror pass with a bare body in it.
            saved.fl = drawsFloat(gl, saved.draw);
          }
          const K = censorTarget(w, h, saved.fl), v = K.v;
          // the lid, then the four sides: each a face with its middle, its two directions and its half sizes
          let e = 0;
          const quad = (M, U, V, hu, v0, v1) => {
            for (const [a, b] of [[-hu, v0], [hu, v0], [-hu, v1], [hu, v0], [hu, v1], [-hu, v1]]) {
              v[e++] = M[0] + U[0] * a + V[0] * b; v[e++] = M[1] + U[1] * a + V[1] * b; v[e++] = M[2] + U[2] * a + V[2] * b;
              v[e++] = a; v[e++] = b; v[e++] = U[0]; v[e++] = U[1]; v[e++] = U[2]; v[e++] = V[0]; v[e++] = V[1]; v[e++] = V[2];
            }
          };
          const back = [-Z[0], -Z[1], -Z[2]];
          quad(L, X, Y, rad, -rad, rad);
          quad(P(rad, 0, 0), Y, back, rad, 0, deep); quad(P(-rad, 0, 0), Y, back, rad, 0, deep);
          quad(P(0, rad, 0), X, back, rad, 0, deep); quad(P(0, -rad, 0), X, back, rad, 0, deep);
          // the picture under the box, as it stands: off the canvas it's a copy, off a target (which may be
          // multisampled, and then only a blit into the very same rectangle resolves it) a blit
          gl.bindTexture(gl.TEXTURE_2D, K.tex);
          if (saved.draw === null) { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x0, y0, bw, bh); }
          else {
            gl.bindFramebuffer(gl.READ_FRAMEBUFFER, saved.draw); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, K.fb);
            gl.blitFramebuffer(x0, y0, x0 + bw, y0 + bh, x0, y0, x0 + bw, y0 + bh, gl.COLOR_BUFFER_BIT, gl.NEAREST);
            gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, saved.draw);
          }
          gl.useProgram(CENSOR.p);
          gl.uniformMatrix4fv(CENSOR.u('uVP'), false, vp);
          gl.uniform1i(CENSOR.u('uShot'), 0);
          gl.uniform4f(CENSOR.u('uBox'), x0, y0, bw, bh);
          gl.uniform4f(CENSOR.u('uRes'), w, h, 1 / K.tw, 1 / K.th);
          gl.uniform1f(CENSOR.u('uCell'), rad / 2);
          gl.bindVertexArray(K.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, K.vb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, v);
          gl.drawArrays(gl.TRIANGLES, 0, 30);
          n++;
        }
      }
      if (saved) {
        gl.bindVertexArray(null);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, saved.read);
        gl.bindTexture(gl.TEXTURE_2D, saved.tex); gl.activeTexture(saved.unit);
        if (saved.cull) gl.enable(gl.CULL_FACE);
        if (saved.blend) gl.enable(gl.BLEND);
        gl.depthFunc(gl.LESS);
      }
      return n;
    },
    depth(vp, recs) {
      DEPTH ??= prog(VS, DEPTH_FS, 'figure depth');
      if (!recs.length || !DEPTH.ready()) return false;
      gl.useProgram(DEPTH.p);
      gl.uniformMatrix4fv(DEPTH.u('uVP'), false, vp);
      for (const r of recs) {
        if ((r.wake ?? 1) < 0.15) continue;   // (a figure still printing in casts nothing yet)
        const m = meshOf(keyOf(r));
        pose(DEPTH, r, m);
        gl.bindVertexArray(m.vao);
        gl.drawElements(gl.TRIANGLES, m.opaque, m.it, 0);
      }
      gl.bindVertexArray(null);
      return true;
    },
    // `turn` (optional): { base, of(r) } for a fight's turn ink (house-style.js turnInkOf): `of` gives a record's line
    // as { col, k } in the output's colour, or null for `base`, the ink `set` put on. One uniform a person, no new draw.
    ink(vp, recs, set, turn = null) {
      if (!recs.length || !INK.ready() || !body()) return;
      gl.useProgram(INK.p);
      gl.uniformMatrix4fv(INK.u('uVP'), false, vp);
      set(INK);
      let inkWas = null;
      for (const r of recs) {
        const T = turn ? turn.of(r) : null, ic = T ? T.col : turn ? turn.base : null;
        if (ic && ic !== inkWas) { gl.uniform3fv(INK.u('uCol'), ic); inkWas = ic; }
        const m = meshOf(keyOf(r));
        pose(INK, r, m);
        // a chrome figure's line follows its faceless head (FACELESS_GLSL); an outline of light has none
        s1(INK, 'uChrome', r.chrome ? 1 : 0);
        if (r.outline) continue;
        // a figure still printing in is inked as far as it's filled in, the line climbing with the chrome (the lit
        // shader's own fill front, uWake: hs)
        const wk = r.wake ?? 1, ps = Math.max(0, Math.min(1, (Math.min(1, wk / 0.15) - 0.3) / 0.7));
        gl.uniform1f(INK.u('uInkCut'), wk < 0.15 ? 100 - 0.05 + ps * ps * (3 - 2 * ps) * 2.75 : 0);
        // the sculpted figure's forms and paint carry the drawing, so its outline is lighter
        gl.uniform1f(INK.u('uInkK'), (r.key.sculpt ? 0.72 : 1) * (T ? T.k : 1));
        gl.bindVertexArray(m.vao);
        gl.drawElements(gl.TRIANGLES, m.opaque, m.it, 0);
      }
      gl.bindVertexArray(null);
    },
    draw(vp, recs, light) {
      tris = 0;
      const P = body();
      if (!recs.length || !P) return;
      if (P === QUICK) {
        gl.useProgram(QUICK.p);
        gl.uniformMatrix4fv(QUICK.u('uVP'), false, vp);
        light(QUICK);
        gl.uniform3fv(QUICK.u('uShade'), HOUSE.shade);
        for (const r of recs) {
          // the stand-in has no print front (uWake), so a figure still printing in isn't drawn by it at all: drawn
          // whole, he blinked into view before the print began (the In Between's attendant, David 2026-12-01)
          if ((r.wake ?? 1) < 0.15) continue;
          // nor has it the skin's own mosaic, so nobody bare is drawn by it before the censor's panels can cover them
          if (CENSOR && !panelsOn() && !globalThis.__figureMature && (r.key.wear?.top === false || r.key.wear?.legs === false)) continue;
          const m = meshOf(keyOf(r));
          pose(QUICK, r, m);
          gl.uniform3fv(QUICK.u('uCol'), colOf(r));
          gl.uniform4fv(QUICK.u('uKeyP'), r.keyP || NO_KEY);
          gl.uniform1fv(QUICK.u('uSurf'), r.surf);
          gl.bindVertexArray(m.vao);
          // the hair cards come last, and the stand-in has none
          gl.drawElements(gl.TRIANGLES, m.opaque, m.it, 0);
          tris += m.nt;
        }
        gl.bindVertexArray(null);
        return;
      }
      pollAtlas();
      // no close-up person without a face: wait for the atlas (gl/face-atlas.js gives up after FACE_WAIT_MS)
      if (!feed.settled) return;
      for (const LIT of LITS) {
      gl.useProgram(LIT.p);
      gl.uniformMatrix4fv(LIT.u('uVP'), false, vp);
      // no sun on them but in a room whose light sets it (gl/room-light-uniforms.js env.sun). In it the sun is their key,
      // so the form's shadow, its hatching and its shine all turn to the window with it
      gl.uniform1i(LIT.u('uSunMap'), SUN_LIVE_UNITS[0]); gl.uniform1i(LIT.u('uSunCity'), SUN_LIVE_UNITS[1]); gl.uniform4f(LIT.u('uSunTo'), 0, 0, 0, 0);
      light(LIT);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, atlas);
      gl.uniform1i(LIT.u('uAtlas'), 1);
      bindValueNoise3(gl, fast ? LIT.u('uVN3') : null);
      gl.uniform3fv(LIT.u('uShade'), HOUSE.shade);
      gl.uniform3fv(LIT.u('uLine'), HOUSE.ink);
      // a ballplayer's kit atlas, on unit 2 when the caller has bound one (gl/ballpark-figures.js)
      gl.uniform1i(LIT.u('uKit'), 2);
      gl.uniform1i(LIT.u('uLogo'), 3);
      for (const r of recs) {
        const m = meshOf(keyOf(r));
        pose(LIT, r, m);
        const K = r.kit;
        gl.uniform1f(LIT.u('uKitOn'), K ? 1 : r.clean ? 0.3 : 0);
        gl.uniform1f(LIT.u('uKitPatch'), K && K.patch != null ? K.patch : -1);
        gl.uniform1f(LIT.u('uKitForm'), K && K.form ? 1 : 0);
        if (K) { gl.uniform4fv(LIT.u('uKitCell'), K.cell); gl.uniform4fv(LIT.u('uKitPants'), K.pants); gl.uniform4fv(LIT.u('uKitSock'), K.socks); gl.uniform4fv(LIT.u('uKitSleeve'), K.sleeves); }
        gl.uniform1f(LIT.u('uPrint'), { wolves: 0, plain: 1, solid: 1, redstar: 2, reaper: 3 }[r.print || 'wolves'] ?? 0);
        // a club's crest goes on unit 4, while the club's drawing is held; until then the cap is plain
        const crest = r.badge === 9 ? crestTexture(gl, r.badgeClub) : null;
        if (crest) { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, crest); gl.uniform1i(LIT.u('uBadgeTex'), 4); }
        gl.uniform1f(LIT.u('uBadge'), r.badge === 9 && !crest ? 0 : r.badge || 0);
        gl.uniform3fv(LIT.u('uScarf'), r.scarfC || NO_HAT);
        gl.uniform3fv(LIT.u('uHatF'), r.hatF || NO_HAT);
        gl.uniform3fv(LIT.u('uHatU'), r.hatU || NO_HAT);
        gl.uniform3fv(LIT.u('uCol'), colOf(r));
        // their own key light, where a room worked one out (gl/room-figlight.js lightPeople); else the room's first lamp
        gl.uniform4fv(LIT.u('uKeyP'), r.keyP || NO_KEY);
        gl.uniform1fv(LIT.u('uSurf'), r.surf);
        gl.uniform1fv(LIT.u('uFab'), r.fab || NO_FAB);
        // a long coat's or skirt's folds for the paint (hangFolds), off its key
        { const hf = hangFoldsOf(r.key); gl.uniform4f(LIT.u('uHang'), hf ? 1 : 0, hf ? hf.top : 0, hf ? hf.hem : 0, hf ? hf.cz : 0);
          if (hf) { gl.uniform2f(LIT.u('uHangS'), hf.slot, hf.piece); gl.uniform1i(LIT.u('uHangN'), hf.ph.length); gl.uniform2fv(LIT.u('uHangF'), hf.ph.flatMap((p, i) => [p, hf.dep[i]])); } }
        // (and CLAWED: claws grown from the nails, so the nails aren't painted under them)
        gl.uniform1i(LIT.u('uMut'), (r.mut || 0) | (r.key?.body?.claws ? CLAWED : 0));
        gl.uniform3fv(LIT.u('uMutC'), r.mutCol || MUT_C);
        gl.uniform1i(LIT.u('uTat'), r.tat || 0);
        // the painted flash on unit 5, painted once the first time anybody wears it
        gl.uniform3fv(LIT.u('uTatWork'), r.tatWork || NO_TAT_WORK);
        { const ta = r.tatArt && tattooTexture(gl); gl.uniform1i(LIT.u('uTatArt'), ta ? r.tatArt : 0); if (ta) { gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, ta); gl.uniform1i(LIT.u('uTatTex'), 5); } }
        gl.uniform3fv(LIT.u('uTatC'), r.tatCol || TAT_C);
        gl.uniform4fv(LIT.u('uFace'), r.face);
        // a portrait face on its own unit, once it's loaded (face-portrait.js)
        // (and the picture has the brows and the beard's shapes, so the paint's own are left off: where the picture fades
        // out round the sides they showed as a brow's end on the temple and a band along the jaw. The stubble stays.)
        // (face marks, freckles and makeup, go through the same lines on the same unit: the brows and beard stay, so
        // `portOn` is the portrait alone)
        const pt0 = r.portrait ? portraitTexture(gl, r.portrait) : null, portOn = !!pt0, pt = pt0 || (!r.portrait && r.marks ? marksTexture(gl, r.marks) : null);
        { s1(LIT, 'uPortOn', pt ? 1 : 0);
          if (pt) { gl.activeTexture(gl.TEXTURE0 + PORTRAIT_UNIT); gl.bindTexture(gl.TEXTURE_2D, pt); gl.uniform1i(LIT.u('uPortrait'), PORTRAIT_UNIT); gl.activeTexture(gl.TEXTURE0); } }
        gl.uniform3fv(LIT.u('uLip'), r.lip);
        gl.uniform3fv(LIT.u('uLipstick'), r.lipstick);
        gl.uniform3fv(LIT.u('uIris'), r.iris);
        gl.uniform1i(LIT.u('uCut'), Math.max(0, FIGURE_CUT_NAMES.indexOf(r.key.cut)));
        const C = FIGURE_CUTS[r.key.cut] || FIGURE_CUTS.coat;
        gl.uniform4f(LIT.u('uCutY'), C.top.hem, C.sleeve ? C.sleeve.cuff : 1.5, r.key.gear?.pads ? 1 : 0, r.gloves === 'full' ? 2 : r.gloves ? 1 : 0);
        // (whole for the mature layer, and whole under the censor's boxes, which are then all that hides it)
        gl.uniform1f(LIT.u('uMature'), globalThis.__figureMature || panelsOn() ? 1 : 0);
        { const own = !panelsOn(); gl.uniform2f(LIT.u('uBare'), own && r.key.wear?.top === false ? 1 : 0, own && r.key.wear?.legs === false ? 1 : 0); }
        gl.uniform4f(LIT.u('uNip'), r.nip ? r.nip[0] : 0.09, r.nip ? r.nip[1] : 1.28, r.nip?.[2] ?? 1, r.nip?.[3] ?? 1);
        { const N = r.neck || C.neckline; gl.uniform4f(LIT.u('uNeck'), N ? N[0] : 0, N ? N[1] : 0, N ? N[2] : 0, r.key.bust ?? (r.key.build === 'woman' ? 0.35 : 0)); }
        { const S = r.slit; gl.uniform4f(LIT.u('uSlit'), S ? S[0] : 0, S ? S[1] : 0, S ? S[2] : 0, S ? 1 : 0); }
        // (`print: 'solid'`: a set in plain cloth, its cut's own film or mesh left off)
        gl.uniform4f(LIT.u('uCutF'), r.print === 'solid' ? 0 : FRONT_KIND[C.front] || 0, C.rib || 0, C.quilt ? 1 : 0, C.vent ? 1 : 0);
        gl.uniform4fv(LIT.u('uTens'), clothTensionOf(r));
        gl.uniform1f(LIT.u('uMantleHem'), C.mantle ? C.mantle.hem : 0);
        gl.uniform4f(LIT.u('uWild'), r.wild ? 1 : 0, r.mark ?? 0, r.key.body?.thorn ? 1 : 0, r.face[3] || 0);
        gl.uniform3fv(LIT.u('uMark'), r.markCol || [0.3, 0.3, 0.3]);
        gl.uniform3fv(LIT.u('uWrap'), r.wrapCol || [0.4, 0.35, 0.25]);
        gl.uniform3fv(LIT.u('uGlove'), r.glove || [0.03, 0.025, 0.02]);
        gl.uniform1f(LIT.u('uSculpt'), r.key.sculpt ? 1 : 0);
        // mirror chrome (docs/proposals/the-inbetween.md): { you: [x, y, z, r], youH, youC, obj, objH, dark, t }, or none
        gl.uniform1f(LIT.u('uOutline'), r.outline ? 1 : 0);
        if (r.outline) gl.uniform1f(LIT.u('uOutlineT'), (performance.now() / 1000) % 1000);
        gl.uniform1f(LIT.u('uOutlineForm'), r.outline ? r.outlineForm ?? 1 : 1);
        gl.uniform1f(LIT.u('uLaserY'), r.outline ? r.printAt ?? 99 : 99);
        gl.uniform1f(LIT.u('uPrintUp'), r.outline && r.printUp ? 1 : 0);
        gl.uniform2f(LIT.u('uArmK'), r.outline && r.armK ? r.armK[0] : 1, r.outline && r.armK ? r.armK[1] : 1);
        { const M = r.chrome; s1(LIT, 'uChrome', M ? 1 : 0);
          if (M) { gl.uniform4fv(LIT.u('uChromeYou'), M.you || NO_CAP); gl.uniform4fv(LIT.u('uChromeObj'), M.obj || NO_CAP); gl.uniform2f(LIT.u('uChromeH'), M.youH || 1.75, M.objH || 2); gl.uniform3fv(LIT.u('uChromeYouC'), M.youC || [0.12, 0.14, 0.18]); gl.uniform1f(LIT.u('uChromeDark'), M.dark || 0); gl.uniform1f(LIT.u('uChromeT'), M.t || 0);
            const Bd = M.cube ? null : M.body; gl.uniform1f(LIT.u('uChromeSegN'), Bd ? Bd.n : 0);
            if (Bd?.n) { gl.uniform4fv(LIT.u('uChromeSegA'), Bd.A); gl.uniform4fv(LIT.u('uChromeSegB'), Bd.B); gl.uniform3fv(LIT.u('uChromeSegC'), Bd.C); }
            const X = M.box; gl.uniform3f(LIT.u('uChromeBoxS'), X ? X.w : 0, X ? X.d : 0, X ? 1 : 0);
            if (X) { gl.uniform4f(LIT.u('uChromeBox0'), X.o[0], X.o[1], X.floor, X.h); gl.uniform4f(LIT.u('uChromeBoxA'), X.u[0], X.u[1], X.v[0], X.v[1]); } }
          // the cube on its own unit, or an empty one: never the cube being drawn into (a feedback loop)
          const Q = M && M.cube;
          gl.activeTexture(gl.TEXTURE0 + CHROME_CUBE_UNIT); gl.bindTexture(gl.TEXTURE_CUBE_MAP, Q ? Q.tex : noCube()); gl.uniform1i(LIT.u('uChromeCube'), CHROME_CUBE_UNIT);
          gl.uniform4f(LIT.u('uChromeCubeP'), Q ? Q.p[0] : 0, Q ? Q.p[1] : 0, Q ? Q.p[2] : 0, Q ? 1 : 0); gl.activeTexture(gl.TEXTURE0); }
        // an eye stalk's lenses and how far the figure has come to life (gl/room-people.js stalkBones)
        gl.uniform1f(LIT.u('uWake'), r.wake ?? 1);
        if (r.lens?.g) { gl.uniform1fv(LIT.u('uLensG'), r.lens.g); gl.uniform1fv(LIT.u('uLensP'), r.lens.p); }
        { const fv = r.faceV || DEF_FACEV; gl.uniform4f(LIT.u('uFaceV'), portOn ? 0 : fv[0], fv[1], fv[2], fv[3]); }
        gl.uniform1f(LIT.u('uAge'), r.age || 0); gl.uniform1f(LIT.u('uSlack'), framedPose(r.key?.frame)?.slack || 0);
        gl.uniform1f(LIT.u('uGrit'), r.grit || 0);
        { const W = r.wounds; s1(LIT, 'uWounds', W ? Math.min(4, W.length) : 0); if (W?.length) { WOUNDS.fill(0); W.slice(0, 4).forEach((w, i) => WOUNDS.set(w, i * 4)); gl.uniform4fv(LIT.u('uWound'), WOUNDS); } }
        gl.uniform1f(LIT.u('uSmile'), r.smile || 0);
        gl.uniform4fv(LIT.u('uExpr'), r.expr || NO_EXPR);
        gl.uniform1f(LIT.u('uSneer'), r.sneer || 0);
        gl.uniform4fv(LIT.u('uExpr2'), r.expr2 || NO_EXPR);
        gl.uniform3fv(LIT.u('uMouthB'), r.mouthB || [0, 0, 0]);
        gl.uniform1f(LIT.u('uRealEye'), r.realEye ? 1 : 0);
        gl.uniform2fv(LIT.u('uGaze'), r.gaze || [0, 0]);
        gl.uniform4fv(LIT.u('uEyeA'), (r.key.sculpt && eyeAdjust(r.key.tune)) || NO_EYE);
        gl.uniform4fv(LIT.u('uBeardA'), (!portOn && r.beardA) || NO_BEARD_A);
        gl.uniform3fv(LIT.u('uBeardB'), (!portOn && r.beardB) || NO_BEARD_B);
        const So = r.key.sculpt && r.key.weight !== null && r.key.weight !== undefined ? somaOf(r.key.weight) : null;
        gl.uniform1f(LIT.u('uDef'), r.key.sculpt && r.key.def != null ? r.key.def : 1);
        gl.uniform1f(LIT.u('uAnat'), fittedBody(r.key) ? 1 : 0);
        gl.uniform3f(LIT.u('uSoma'), So ? Math.max(0, Math.min(1, (So.muscle - 0.55) / 1.15)) : 0, So ? So.ribs : 0, So ? So.fat : 0);
        gl.uniform3fv(LIT.u('uTrim'), r.trim || [0.02, 0.02, 0.02]);
        gl.uniform3fv(LIT.u('uTie'), r.tie || [-1, -1, -1]);
        gl.uniform1f(LIT.u('uShoe'), r.key.boots === 'dress' ? 2 : r.key.boots === 'trainer' || r.key.boots === 'slide' ? 3 : 0);
        gl.uniform1f(LIT.u('uTrack'), r.key.bottoms === 'trackpants' ? 1 : r.key.boots === 'dress' || SKIRTS.has(r.key.bottoms) ? 0.3 : 0);
        gl.bindVertexArray(m.vao);
        const [r0, rn] = m.runs[LIT.part];
        if (LIT.part === 3) {
          if (rn) gl.drawElements(gl.TRIANGLES, rn, m.it, r0 * m.isz);
          if (m.n > m.opaque) gl.drawElements(gl.TRIANGLES, m.n - m.opaque, m.it, m.opaque * m.isz);
          tris += m.nt;
        } else if (rn) gl.drawElements(gl.TRIANGLES, rn, m.it, r0 * m.isz);
      }
      }
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE0);
    },
    dispose() {
      for (const m of meshes.values()) { gl.deleteVertexArray(m.vao); for (const b of m.bufs) gl.deleteBuffer(b); gl.deleteBuffer(m.ib); }
      meshes.clear();
      if (censorKit) { gl.deleteVertexArray(censorKit.vao); gl.deleteBuffer(censorKit.vb); gl.deleteTexture(censorKit.tex); gl.deleteFramebuffer(censorKit.fb); censorKit = null; }
      gl.deleteTexture(atlas);
    },
  };
}
