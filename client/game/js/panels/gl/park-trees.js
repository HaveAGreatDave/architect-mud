// GLASS · THE PARK TREES NEAR YOU, INSTANCED, BENT BY THE WIND ON THE GPU.
//
// docs/proposals/park-trees.md is the plan; gl/tree-kit.js grows the trees. windshield.js
// parkSolidsGL sends a record per tree on a park tile near the eye ({ tree: 1, x, y, z, s, h, ph,
// leaf, dim, a, lod, v }) into the bay sink in place of the old tree's faces, and context.js splits
// them out to here. grownTreesGL sends the same for the trees on grass, in a forest and on open city ground,
// a woodland conifer among them (r.con). Each record also carries `p`, a disc at the crown, for whatever
// reads a solid's points; this layer ignores it, and the shadow map (gl/propshadow.js) casts gl/tree-shade.js instead.
//
//   · ONE MESH PER VARIANT AND LEVEL, a static buffer, and one instanced draw each. Nothing about a
//     tree is uploaded per frame but its instance: where it stands, its turn and size, its leaf
//     colour, its night and its fade.
//   · THE BEND is tree-kit.js bendPoint, term for term: the leaf twists on its stalk, then every
//     branch from the vertex's own out to the trunk turns about its pivot, the pivots read from a
//     float texture a column a branch. The wind is the frame's (BAY_SINK.treeWind: its direction,
//     strength and clock), and a gust runs through a stand of trees along the wind, not all at once.
//   · THE SHADING is the park furniture's (parkGeom's face): the same light from the upper left, the
//     same floor for faces turned down, the same night dimming, so a tree and the bench under it are
//     lit alike. A leaf is lit from whichever side faces you, and glows a little with the light
//     behind it. Flat per facet, from the derivatives, so no normal is stored.
//   · BARK AND SUNLIT LEAVES (RENDER_TUNE.treeTex, on the frame's wind as wind.tex and wind.sun; docs/proposals/park-trees.md
//     "Bark and leaves up close"). Wood takes a painted bark by kind (gl/core/detail/bark-families.js), lit off its own round
//     normal in flat tones by the real sun, through the shadow the street furniture's map lays on it. A leaf is in the sun or
//     it isn't: how much crown stands between it and the sun is worked out once a leaf in the vertex shader, against a crown
//     taken as an egg. In the sun and facing you it's lit, in the sun with the sun behind it it glows, and out of it it's in
//     shade. With no sun (night, rain, cloud) all of that is the old light above, and at 0 so is everything.
//   · THE COMIC LOOK (opts.comic) draws an ink copy first, set back and pushed out from the middle of each bunch
//     of leaves (tree-kit.js aBunch), so a bunch is outlined against the sky and the bunch behind it and the
//     gaps inside it aren't filled; then the tree lit, with a faint line round each leaf and down its midrib
//     that fades once a leaf is a few pixels across. The mirror (noInk) and the plain look draw the lit pass alone.
//   · THE DESERT'S PLANTS (gl/cactus-kit.js, r.mesh) are more meshes on the same layer. What a face is made of is aCol.a
//     (cactus-kit.js MAT): a skin is lit as wood is, off its own normal, with pleats, spine cushions and their spines drawn on it
//     where wood has bark; a petal takes the plant's second colour (r.acc), and a spine draws in to its root with distance.
//   · GROWN A LEVEL A FRAME: the far meshes on first use (about 5 ms each), then the near ones one
//     per frame (about 25 ms each). A near tree whose mesh isn't grown yet draws its far one.
//
// ⚠ NO BACKTICKS IN COMMENTS: the shaders here are template literals.
import { viewProjMatrix, eyePos } from './camera.js';
import { layerProgram } from './programs.js';
import { handCaptureId, handCapture } from './stream-tape.js';
import { texture2D } from './core/texture.js';
import { barkTextures } from './core/detail/detail.js';
import { PROP_SHADOW_GLSL, PROP_SHADOW_UNIFORMS, bindPropShadow } from './propshadow.js';
import { HOUSE } from './house-style.js';
import { TILE_M } from '../../../../shared/world-scale.js';
import { linearOut, applyLinOut } from './colour.js';
import { growDesert, desertBark, DESERT_BASE, ALL_MESHES } from './cactus-kit.js';
import { growTree, BARK_OF, FIR_VARIANT, WILLOW_VARIANT, CONIFER_VARIANT, JUNIPER_VARIANT, BUSH_VARIANT, TREE_MESHES, TREE_STRIDE, TREE_VARIANTS, TREE_DEPTH, WIND_LEAN, WIND_SWING, WIND_FREQ, LEAF_TWIST, LEAF_FREQ, WIND_FLOOR, WHIP_ROOT, WHIP_LAG, WHIP_GIVE } from './tree-kit.js';

// Per instance: x, y, z, tiles a metre | cos turn, sin turn, phase, alpha | leaf rgb, night dim | its flowers' rgb, whether it has any
const ISTRIDE = 16;
// At most this many full trees a frame, the nearest; the rest near the eye draw the coarse one. A big park
// in groves could otherwise put a hundred full trees in a frame, at about 37,000 vertices each.
export const NEAR_MAX = 24;
// And this many full willows, the nearest: one is 135,000 vertices, three of any other tree.
export const WILLOW_NEAR_MAX = 5;
// And this many full desert plants, the nearest, on their own count: a third of a tree each, and they stand closer together.
export const DESERT_NEAR_MAX = 36;
// A texture unit no other layer binds (0-5 the world pass, 7 fauna, 8-17 the murmuration, 20-21 actors).
const UNIT = 23;
// The bark, the street furniture's shadow map and the city's sun map. Every layer that uses these three binds its own
// before it draws, and so does this one.
const BARK_UNIT = 12, PROP_UNIT = 11, SUN_UNIT = 19;
// ⚠ THE TREES ARE GROWN IN A WORKER AS THE PAGE LOADS (gl/tree-worker.js, 2026-12-07), not on the first frame a park is
// in view: that frame grew four far trees and a near one (118 to 187 ms) and the next three a near one each (50 to 80
// ms). growTree is pure, so the worker's tree is the one the page would grow. Until one arrives the layer grows it
// here as before, and where there's no module worker (a gate under Node) it always does. Keyed lod * 16 + variant.
// ⚠ THEY AREN'T KEPT. All eighteen are 46 MB, and every thread with the renderer in it held them for good (the page, the
// street's worker and its build worker: about 100 MB). A tree goes once its mesh is on the GPU; the build worker, which
// sends a packing GL nothing, keeps only their counts (self.__packThread); and the page, whose scene is let go while the
// street's worker draws, drops what it hasn't built after GROWN_MS. A layer made with none to hand asks for them again.
const GROWN = new Map(), GROWN_MS = 60000;
let growing = false;
const PACK_THREAD = typeof self !== 'undefined' && self.__packThread === true;
const ON_PAGE = typeof WorkerGlobalScope === 'undefined';
function growAhead() {
  if (growing || GROWN.size || typeof Worker !== 'function' || typeof window === 'undefined') return;
  growing = true;
  try {
    const w = new Worker(new URL('./tree-worker.js', import.meta.url), { type: 'module' });
    let n = 0;
    const done = () => { growing = false; w.terminate(); if (ON_PAGE) setTimeout(() => GROWN.clear(), GROWN_MS); };
    w.onmessage = ({ data }) => { if (data && data.t) GROWN.set(data.lod * 16 + data.v, PACK_THREAD ? { ...data.t, data: null, piv: null } : data.t); if (++n >= 2 * TREE_MESHES) done(); };
    w.onerror = (e) => { e.preventDefault?.(); done(); };
    w.postMessage(0);
  } catch { growing = false; /* no module workers here: grown on the page */ }
}
growAhead();
// The desert's are grown the same way, but only once one is in view: most pages never see one.
let desertGrowing = false, desertAsked = false;
function growDesertAhead() {
  if (desertAsked || typeof Worker !== 'function' || typeof window === 'undefined') return;
  desertAsked = desertGrowing = true;
  try {
    const w = new Worker(new URL('./tree-worker.js', import.meta.url), { type: 'module' });
    let n = 0;
    const done = () => { desertGrowing = false; w.terminate(); if (ON_PAGE) setTimeout(() => { for (const k of [...GROWN.keys()]) if (k >= DESERT_KEY) GROWN.delete(k); }, GROWN_MS); };
    w.onmessage = ({ data }) => { if (data && data.t) GROWN.set(grownKey(data.v, data.lod), PACK_THREAD ? { ...data.t, data: null, piv: null } : data.t); if (++n >= ALL_MESHES - DESERT_BASE) done(); };
    w.onerror = (e) => { e.preventDefault?.(); done(); };
    w.postMessage({ desert: 1 });
  } catch { desertGrowing = false; }
}
// A tree's key is lod * 16 + variant; the desert's have a range of their own, as there are more than sixteen.
const DESERT_KEY = 64;
const grownKey = (v, lod) => (v >= DESERT_BASE ? DESERT_KEY + lod * 64 + v : lod * 16 + v);
const growAny = (v, lod) => (v >= DESERT_BASE ? growDesert(v, lod) : growTree(v, lod));
// THE COMIC LINE: a bunch's outline between these many px of a 900-wide picture (a little under HOUSE.px, as a
// crown is all edge), set this far behind the tree in tiles (35 cm), and the faint line on each leaf as a share of ink.
const INK_PX = [1.6, 4.2], INK_BACK = 0.35 / TILE_M, LEAF_LINE = 0.4;
// The park's light (windshield.js PARK_LIGHT), so the trees and the furniture agree.
const PARK_LIGHT = (() => { const v = [-0.46, -0.54, 0.70], l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; })();
const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
const arr = (a) => `float[${a.length}](${a.map(f).join(', ')})`;

const VERT = `#version 300 es
precision highp float;
precision highp int;
in vec3 aPos;
in vec4 aCol;
in vec4 aStem;
in vec4 aRib;
in vec3 aBunch;
in vec4 iPos;
in vec4 iRot;
in vec4 iLeaf;
in vec4 iAcc;
uniform highp sampler2D uPiv;
uniform vec2 uOrig;      // the window's centre in the world, so a gust doesn't jump when the window recentres
uniform mat4 uViewProj;
uniform vec4 uWind;      // the way it blows (map frame), strength 0..1, seconds
uniform float uFogNear;
uniform float uFogFar;
uniform float uFogAmt;
// THE INK PASS (the comic look): x 1 to draw it, y and z the least and most px of its line, w how far behind
// the tree it sits, tiles. uRes is the target in px and uEyeV the eye, for the set-back.
uniform vec4 uInk;
uniform vec2 uRes;
uniform vec3 uEyeV;
// BARK AND SUNLIT LEAVES. uSun the way to the sun and how much of it there is; uCrown the tree's crown as an egg
// (tree-kit.js crownEgg); uTree 1 when any of it is on; and the city's sun map, for a tree in a building's shadow
uniform vec4 uSun;
uniform vec4 uCrown;
uniform float uTree;
uniform highp sampler2D uSunT;
uniform mat4 uSunVP;
uniform vec2 uSunK;      // the map is on, its bias
out vec4 vBk;            // wood: round and up its bark, its own shade, its height. A leaf: x how much sun reaches it
out vec3 vN;             // wood: its surface's normal
out vec3 vT;             // wood: the way it runs
out float vCast;         // 0 in a building's shadow
out vec3 vW;
out vec3 vBary;
out vec3 vCol;
out float vLeaf;
out float vFog;
out float vAlpha;
out float vDim;
const float LEAN[4] = ${arr(WIND_LEAN)};
const float SWING[4] = ${arr(WIND_SWING)};
const float FREQ[4] = ${arr(WIND_FREQ)};
vec3 rotAxis(vec3 v, vec3 k, float a) {
  float c = cos(a), s = sin(a);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}
void main() {
  float s = clamp(uWind.z, ${f(WIND_FLOOR)}, 1.0);
  float T = uWind.w + iRot.z * 17.0;
  // the wind in the tree's own frame
  vec3 wl = vec3(uWind.x * iRot.x + uWind.y * iRot.y, -uWind.x * iRot.y + uWind.y * iRot.x, 0.0);
  float along = dot(iPos.xy + uOrig, uWind.xy);
  float g = 1.0 + 0.32 * sin(uWind.w * 0.71 - along * 1.9) + 0.16 * sin(uWind.w * 1.93 - along * 4.3 + 1.7);
  vec3 p = aPos;
  // A SPINE DRAWS IN TO ITS ROOT with distance (aRib.x is how many metres off it's gone), or it would be thinner than a pixel
  bool spine = aCol.a == 4.0 || aCol.a == 6.0;
  if (spine && aRib.x > 0.0) p = mix(aStem.xyz, p, 1.0 - smoothstep(0.55, 1.0, length(uEyeV - iPos.xyz) / iPos.w / aRib.x));
  if (aCol.a == 3.0 && iAcc.w < 0.5) p = aStem.xyz;   // no second colour, no flowers
  if (aStem.w >= 0.0) {
    float ph = aStem.w;
    float a = ${f(LEAF_TWIST)} * (0.25 + 0.75 * s) * g * sin(T * ${f(LEAF_FREQ)} * (0.8 + 0.5 * ph) + ph * 31.0);
    p = rotAxis(p - aStem.xyz, aRib.xyz, a) + aStem.xyz;
  }
  int b = int(aRib.w + 0.5);
  for (int i = 0; i < ${TREE_DEPTH}; i++) {
    if (b < 0) break;
    vec4 t0 = texelFetch(uPiv, ivec2(b, 0), 0);
    vec4 t1 = texelFetch(uPiv, ivec2(b, 1), 0);
    vec4 t2 = texelFetch(uPiv, ivec2(b, 2), 0);
    int lv = int(t2.x + 0.5);
    float ph = t2.y;
    float u = t2.z > 0.0 ? min(1.0, length(p - t0.xyz) / t1.w) : 0.0;   // how far down a hanging whip
    float amt = (LEAN[lv] * s * s + SWING[lv] * s * sin(T * FREQ[lv] * (t2.z > 0.0 ? t2.z : 1.0) * (0.85 + 0.3 * ph) + ph * 6.2831853 - ${f(WHIP_LAG)} * u)) * g * (t2.z > 0.0 ? ${f(WHIP_GIVE)} * mix(${f(WHIP_ROOT)}, 1.0, u) : 1.0);
    if (lv == 0) {
      float h = max(0.0, p.z) / t1.w;
      p.xy += wl.xy * amt * t1.w * h * h;
    } else {
      vec3 k = cross(t1.xyz, wl);
      if (length(k) < 0.15) k = cross(vec3(0.0, 0.0, 1.0), wl);
      p = rotAxis(p - t0.xyz, normalize(k), amt) + t0.xyz;
    }
    b = int(floor(t0.w + 0.5));
  }
  // metres in the tree's frame to tiles in the world's
  vec3 w = iPos.xyz + vec3(p.x * iRot.x - p.y * iRot.y, p.x * iRot.y + p.y * iRot.x, p.z) * iPos.w;
  vec4 clip = uViewProj * vec4(w, 1.0);
  if (uInk.x > 0.5) {
    // set back from the eye, then a rim leaf pushed out from its bunch's middle (a piece of wood out along its
    // radius) by a line about 8 cm wide, held between the least and most px and scaled by how near the rim it is
    vec4 c = uViewProj * vec4(w - normalize(uEyeV - w) * uInk.w, 1.0);
    float k = length(aBunch);
    if (k > 1e-3 && c.w > 0.0) {
      vec3 dw = vec3(aBunch.x * iRot.x - aBunch.y * iRot.y, aBunch.x * iRot.y + aBunch.y * iRot.x, aBunch.z) / k;
      vec4 cn = uViewProj * vec4(w - normalize(uEyeV - w) * uInk.w + dw * iPos.w * 0.3, 1.0);
      vec2 d = (cn.xy / max(cn.w, 1e-3) - c.xy / c.w) * uRes * 0.5;
      float L = length(d);
      if (L > 1e-4) c.xy += d / L * clamp(L * 0.27, uInk.y, uInk.z) * min(k, 1.0) / (uRes * 0.5) * c.w;
    }
    clip = c;
  }
  gl_Position = clip;
  int vi = gl_VertexID % 3;
  vBary = vec3(vi == 0 ? 1.0 : 0.0, vi == 1 ? 1.0 : 0.0, vi == 2 ? 1.0 : 0.0);
  vW = w;
  vLeaf = aCol.a;
  // what it takes its colour from: the plant's (leaf, skin, a cholla's spines), its flowers' (petals, fruit), or its own (wood, spines)
  vCol = aCol.a == 1.0 || aCol.a == 2.0 || aCol.a == 6.0 ? iLeaf.rgb * aCol.rgb : aCol.a == 3.0 || aCol.a == 5.0 ? iAcc.rgb * aCol.rgb : aCol.rgb;
  vAlpha = iRot.w;
  vDim = iLeaf.w;
  vBk = vec4(0.0); vN = vT = vec3(0.0, 0.0, 1.0); vCast = 1.0;
  if (uTree > 0.0) {
    if (uSun.w > 0.0 && uSunK.x > 0.5) {
      vec3 q = (uSunVP * vec4(w, 1.0)).xyz * 0.5 + 0.5;
      if (q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0 && q.z < 1.0) vCast = step(q.z - uSunK.y * 2.0, textureLod(uSunT, q.xy, 0.0).r);
    }
    if (aCol.a == 2.0 || aCol.a == 5.0) {
      // a skin: its pattern's own corner, its shade and its surface. vT is the pattern: pleats, cushions, spines
      vBk = vec4(aStem.xyz, aPos.z);
      vN = vec3(aBunch.x * iRot.x - aBunch.y * iRot.y, aBunch.x * iRot.y + aBunch.y * iRot.x, aBunch.z);
      vT = aRib.xyz;
    } else if (aCol.a > 2.5) {
      vBk.x = vCast;   // a petal or a spine stands clear of the plant
    } else if (aCol.a < 0.5) {
      vBk = vec4(aStem.xyz, aPos.z);
      vN = vec3(aBunch.x * iRot.x - aBunch.y * iRot.y, aBunch.x * iRot.y + aBunch.y * iRot.x, aBunch.z);
      vT = vec3(aRib.x * iRot.x - aRib.y * iRot.y, aRib.x * iRot.y + aRib.y * iRot.x, aRib.z);
    } else if (uSun.w > 0.0) {
      // HOW MUCH CROWN IS BETWEEN THIS LEAF AND THE SUN: from its stalk along the sun's ray to the egg's skin
      vec3 S = vec3(uSun.x * iRot.x + uSun.y * iRot.y, -uSun.x * iRot.y + uSun.y * iRot.x, uSun.z);
      vec3 at = aStem.w >= 0.0 ? aStem.xyz : aPos;
      float up = (at.z - uCrown.x) / uCrown.z;
      vec3 e = vec3(1.0, 1.0, 0.0) / (uCrown.y * max(0.12, 1.0 - uCrown.w * clamp(up * 0.5 + 0.5, 0.0, 1.0))) + vec3(0.0, 0.0, 1.0 / uCrown.z);
      vec3 q = vec3(at.xy, at.z - uCrown.x) * e, d = S * e;
      float A = dot(d, d), B = dot(q, d), C = min(0.0, dot(q, q) - 1.0);
      float deep = max(0.0, (sqrt(B * B - A * C) - B) / A) / min(uCrown.y, uCrown.z);
      // A LEAF IS IN THE SUN OR IT ISN'T, by its own luck against how deep it stands, and the side of its bunch the sun
      // is on has the better of it, so a crown shows lit clumps and dark ones and not a smooth ball
      float luck = 0.16 + 0.50 * (aStem.w >= 0.0 ? fract(aStem.w * 7.31) : 0.5) - 0.34 * dot(aBunch, S);
      vBk.x = smoothstep(luck - 0.07, luck + 0.07, exp(-1.15 * deep)) * vCast;
    }
  }
  float ff = clamp((clip.w - uFogNear) / max(1e-3, uFogFar - uFogNear), 0.0, 1.0);
  vFog = ff * ff * uFogAmt;
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
in vec3 vW;
in vec3 vCol;
in float vLeaf;
in float vFog;
in float vAlpha;
in float vDim;
in vec3 vBary;
uniform vec3 uFog;
// the ink: its colour, and w 1 for the ink pass; uLeafLine the faint line on each leaf's edge and midrib
uniform vec4 uInkCol;
uniform float uLeafLine;
uniform vec3 uEye;
uniform vec3 uLight;
// snow lying on the tree: how deep (0 none) and its colour, the night already in it
uniform float uSnow;
uniform vec3 uSnowCol;
in vec4 vBk;
in vec3 vN;
in vec3 vT;
in float vCast;
uniform vec4 uSunF;      // the vertex shader's uSun
uniform vec3 uSunCol;    // the sun's colour, about 1
uniform vec4 uTreeF;     // how strong all of it is, the bark's layer (under 0 none yet), how soft a tone's edge is, how mossy a foot is
uniform vec4 uBarkCol;   // w how much light its leaves let through
uniform highp sampler2DArray uBark;
uniform highp sampler2D uPropMap; uniform mat4 uPropVP; uniform float uPropOn; uniform float uPropTexel; uniform float uPropBias;
${PROP_SHADOW_GLSL}
out vec4 outColor;
float tone(float edge, float x) { return smoothstep(edge - uTreeF.z, edge + uTreeF.z, x); }
void main() {
  if (vAlpha <= 0.002) discard;
  // the bark's own derivatives, taken before any branch
  vec2 bx = dFdx(vBk.xy), by = dFdy(vBk.xy);
  if (uInkCol.w > 0.5) { outColor = vec4(mix(uInkCol.rgb, uFog, vFog) * vAlpha, vAlpha); return; }
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  if (dot(n, uEye - vW) < 0.0) n = -n;
  float d = dot(n, uLight);
  // parkGeom's face: a floor for what faces down, else the light's share
  float k = n.z < -0.3 ? 0.42 : 0.50 + 0.62 * max(0.0, d);
  // a leaf lit from behind lets some through
  if (vLeaf > 0.5 && d < 0.0) k += 0.22 * -d;
  vec3 c = vCol * k;
  float up = n.z;          // how far up this faces, for the snow
  int mat = int(vLeaf + 0.5);
  bool skin = mat == 2 || mat == 5;
  if (uTreeF.x > 0.0) {
    if (vLeaf > 0.5 && !skin) {
      // IN THE SUN AND FACING YOU, lit. In the sun with the sun behind it, the light comes through: warmer, brighter, and
      // most of all in line with the sun itself. Out of the sun, the sky's light alone, a little blue.
      vec3 shade = vCol * vec3(0.50, 0.57, 0.62) * (0.92 + 0.22 * tone(0.35, n.z));
      vec3 front = vCol * uSunCol * (0.96 + 0.26 * tone(0.45, dot(n, uSunF.xyz)));
      float toward = max(0.0, dot(normalize(vW - uEye), uSunF.xyz));
      vec3 through = vCol * uSunCol * mix(vec3(0.62, 0.68, 0.60), vec3(1.26, 1.32, 0.56) * (0.76 + 0.56 * toward * toward * toward), uBarkCol.w) + vec3(0.030, 0.030, 0.0) * uBarkCol.w;
      vec3 sunny = mix(through, front, smoothstep(-0.06, 0.06, dot(n, uSunF.xyz)));
      c = mix(c, mix(shade, sunny, vBk.x), uSunF.w * uTreeF.x);
    } else {
      vec3 N = normalize(vN), m = N, b = vCol;
      float line = 0.0, wide = max(length(bx), length(by));
      if (skin) {
        // A CACTUS'S SKIN. u counts the ribs round it and v the spine cushions up it, so a crest is a whole u and a cushion a
        // whole u and v. Each part fades to its own average as it gets down to a pixel or two, so nothing sparkles.
        if (dot(N, n) < 0.0) N = -N;
        m = N;
        float fu = length(vec2(bx.x, by.x)), fv = length(vec2(bx.y, by.y)), aa = max(fu, fv);
        float crest = abs(fract(vBk.x) - 0.5) * 2.0, near = 1.0 - smoothstep(0.30, 0.80, fu);
        b *= mix(1.0, mix(0.93, mix(0.66, 1.10, smoothstep(0.08, 0.80, crest)), near), vT.x);
        vec2 q = fract(vBk.xy + 0.5) - 0.5;
        float r = length(q), clear = 1.0 - smoothstep(0.16, 0.42, aa), turn = floor(vBk.x + 0.5) * 1.7 + floor(vBk.y + 0.5) * 2.3;
        float spoke = abs(sin(atan(q.y, q.x) * 3.5 + turn)) * r;
        float star = (1.0 - smoothstep(0.022, 0.022 + 1.2 * aa + 0.02, spoke)) * (1.0 - smoothstep(vT.z * 0.7, vT.z + 1e-4, r)) * step(1e-3, vT.z);
        float pip = (1.0 - smoothstep(vT.y - aa, vT.y + aa, r)) * step(1e-3, vT.y);
        b = mix(b, vec3(0.80, 0.72, 0.54), clear * max(star * 0.55, 0.0) + (1.0 - clear) * vT.z * 0.12);
        b = mix(b, vec3(0.62, 0.52, 0.38), clear * pip * 0.9);
        // the comic line: down the bottom of each pleat, and round the plant's own turning edge where it's over itself
        line = vT.x * (1.0 - smoothstep(0.03, 0.03 + 1.6 * fu, crest)) * (1.0 - smoothstep(0.05, 0.16, fu)) * 0.62;
        float face = dot(N, normalize(uEye - vW));
        line = max(line, (1.0 - smoothstep(0.8, 1.9, face / max(1e-4, fwidth(face)))) * 0.75 * (1.0 - smoothstep(0.10, 0.45, fwidth(face))));
      } else {
        vec4 t = uTreeF.y < 0.0 ? vec4(0.5) : textureGrad(uBark, vec3(vBk.xy, uTreeF.y), bx, by);   // (plain wood until it's painted)
        vec3 T = normalize(vT), U = cross(T, N);
        vec2 lean = t.gb * 2.0 - 1.0;
        m = normalize(N + (U * lean.x + T * lean.y) * 1.25);
        b = uBarkCol.rgb * t.r * 2.0;
      // moss up from the ground, thick on the side away from the light and in the hollows first
      float moss = uTreeF.w * (1.0 - smoothstep(0.02, 0.62, vBk.w + 0.42 * (t.a - 0.5) - 0.22 * dot(N.xy, vec2(0.0, -1.0))));
      b = mix(b, vec3(0.27, 0.36, 0.15) * (0.55 + 0.9 * t.a), 0.75 * smoothstep(0.25, 0.55, moss));
        line = 0.85 * (1.0 - smoothstep(0.14, 0.24, t.a)) * (1.0 - smoothstep(0.008, 0.022, wide));
      }
      // three flat tones in the sun, two in its shade: the sky's light still finds the plates' upper sides
      float d1 = dot(m, uSunF.xyz), sun = (0.60 * tone(0.10, d1) + 0.40 * tone(0.58, d1)) * vCast;
      if (uPropOn > 0.0 && sun * uSunF.w > 0.0) sun *= 1.0 - 0.92 * propShadow(vW + N * 0.004);
      float sky = 0.44 + 0.10 * uSunF.z + 0.24 * tone(0.30, dot(m, uLight)) + 0.08 * m.z;
      vec3 lit = b * mix(vec3(0.52 + 0.58 * max(0.0, dot(m, uLight))), vec3(sky) + uSunCol * (0.66 * sun), uSunF.w) * vBk.z;
      // the comic look inks the furrows, while they're wide enough on the screen to carry a line
      lit = mix(lit, uInkCol.rgb, step(0.001, uLeafLine) * line);
      c = mix(c, lit, uTreeF.x);
      up = m.z;            // off the round wood and its plates: off the flat sides, a root was a white triangle
    }
  }
  c = clamp(c * vDim, 0.0, 1.0);
  // THE LEAF'S OWN LINE: faint, about a pixel, round its edge and down its midrib, and gone once a leaf is a
  // few pixels across (1 / fwidth of a corner's weight is about the triangle's size on the screen), so a far
  // crown doesn't go dark with lines
  if ((mat == 1 || mat == 3) && uLeafLine > 0.0) {
    vec3 fw = max(fwidth(vBary), vec3(1e-5));
    vec3 e = vBary / fw;
    float line = 1.0 - smoothstep(0.4, 1.3, min(min(e.x, e.y), e.z));
    float big = clamp(1.0 / max(max(fw.x, fw.y), fw.z) / 16.0 - 0.35, 0.0, 1.0);
    c = mix(c, uInkCol.rgb, line * uLeafLine * big);
  }
  // SNOW GATHERS where a face looks up: the top of a leaf, a bough's upper side. n is turned to the eye, so a
  // leaf seen from below shows its bare underside. Patchy by world position so a crown isn't evenly iced, and a
  // deeper fall reaches the steeper faces.
  if (uSnow > 0.001) {
    float sw = smoothstep(mix(0.85, 0.25, uSnow), mix(0.98, 0.55, uSnow), up);
    float g = 0.5 + 0.5 * sin(vW.x * 23.0 + 1.3) * sin(vW.y * 19.0 - 0.7) * sin(vW.z * 17.0);
    sw *= clamp(uSnow * 1.6 - 0.25 + 0.5 * g, 0.0, 1.0);
    c = mix(c, uSnowCol * (0.72 + 0.28 * clamp(k, 0.0, 1.0)), sw);
  }
  c = mix(c, uFog, vFog);
  outColor = vec4(c * vAlpha, vAlpha);
}`, 'outColor');

export const PARK_TREES_GLSL = { VERT, FRAG };

/** The layer. `gl` is a WebGL2 context. */
export function createParkTreeLayer(gl) {
  const CAP = handCaptureId('trees', gl), PACKER = gl.__packer === true;
  // the hand-over's record of this upload: the meshes built, in order, and each live mesh's instance floats
  let builtLog = [], sentLog = [], unbound = false;
  const prog = layerProgram(gl, VERT, FRAG, 'park trees');
  const A = (n) => gl.getAttribLocation(prog, n);
  const loc = {
    pos: A('aPos'), col: A('aCol'), stem: A('aStem'), rib: A('aRib'), bunch: A('aBunch'), iPos: A('iPos'), iRot: A('iRot'), iLeaf: A('iLeaf'), iAcc: A('iAcc'),
    piv: gl.getUniformLocation(prog, 'uPiv'), vp: gl.getUniformLocation(prog, 'uViewProj'), wind: gl.getUniformLocation(prog, 'uWind'), orig: gl.getUniformLocation(prog, 'uOrig'),
    fog: gl.getUniformLocation(prog, 'uFog'), fogNear: gl.getUniformLocation(prog, 'uFogNear'), fogFar: gl.getUniformLocation(prog, 'uFogFar'),
    fogAmt: gl.getUniformLocation(prog, 'uFogAmt'), eye: gl.getUniformLocation(prog, 'uEye'), light: gl.getUniformLocation(prog, 'uLight'),
    ink: gl.getUniformLocation(prog, 'uInk'), res: gl.getUniformLocation(prog, 'uRes'), eyeV: gl.getUniformLocation(prog, 'uEyeV'),
    inkCol: gl.getUniformLocation(prog, 'uInkCol'), leafLine: gl.getUniformLocation(prog, 'uLeafLine'),
    snow: gl.getUniformLocation(prog, 'uSnow'), snowCol: gl.getUniformLocation(prog, 'uSnowCol'),
  };
  for (const u of ['uSun', 'uCrown', 'uTree', 'uSunT', 'uSunVP', 'uSunK', 'uSunF', 'uSunCol', 'uTreeF', 'uBarkCol', 'uBark', ...PROP_SHADOW_UNIFORMS]) loc[u] = gl.getUniformLocation(prog, u);
  if (!GROWN.size) growAhead();
  // meshes[lod][variant]: null until grown
  const meshes = [new Array(ALL_MESHES).fill(null), new Array(ALL_MESHES).fill(null)];   // after the broadleaves, the holiday fir (r.fir), the pond's willow (r.wil), the woodland conifer (r.con), the wild juniper (r.jun) and the bush (r.bush), then the desert's (r.mesh)
  let data = new Float32Array(ISTRIDE * 64);
  let live = [], instances = 0, wind = null;

  function build(variant, lod) {
    if (PACKER) builtLog.push([variant, lod]);
    const t = GROWN.get(grownKey(variant, lod)) || growAny(variant, lod);
    if (!PACK_THREAD) GROWN.delete(grownKey(variant, lod));
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, t.data, gl.STATIC_DRAW);
    const S = TREE_STRIDE * 4;
    for (const [l, n, off] of [[loc.pos, 3, 0], [loc.col, 4, 3], [loc.stem, 4, 7], [loc.rib, 4, 11], [loc.bunch, 3, 15]]) {
      if (l < 0) continue;
      gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, S, off * 4);
    }
    const ib = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ib);
    const IS = ISTRIDE * 4;
    for (const [l, off] of [[loc.iPos, 0], [loc.iRot, 4], [loc.iLeaf, 8], [loc.iAcc, 12]]) {
      if (l < 0) continue;
      gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 4, gl.FLOAT, false, IS, off * 4); gl.vertexAttribDivisor(l, 1);
    }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    const tex = texture2D(gl, { w: t.branches, h: 3, format: gl.RGBA32F, base: gl.RGBA, type: gl.FLOAT, filter: gl.NEAREST, data: t.piv });
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    return { vao, vb, ib, cap: 0, tex, verts: t.verts, w: t.branches, n: 0, list: [], leaves: t.leaves, v: variant, lod, egg: t.egg, bark: variant >= DESERT_BASE ? desertBark(variant) : BARK_OF[variant] };
  }
  // the far meshes all at once (they're cheap), then the near ones: every one the worker has grown, and at most one
  // grown here a frame if it never will
  // the holiday fir, only once one is asked for: both levels together, so a bulb never hangs off a missing bough
  function ensureFir() {
    if (!meshes[1][FIR_VARIANT]) meshes[1][FIR_VARIANT] = build(FIR_VARIANT, 1);
    if (!meshes[0][FIR_VARIANT]) meshes[0][FIR_VARIANT] = build(FIR_VARIANT, 0);
  }
  // the willow, the woodland conifer, the juniper and the bush, only once one is in view: the far one at once, the near one when the worker has
  // it (or where there's no worker), the far standing in till then
  function ensureKind(v) {
    if (!meshes[1][v]) meshes[1][v] = build(v, 1);
    if (!meshes[0][v] && (GROWN.has(v) || !growing)) meshes[0][v] = build(v, 0);
  }
  // A desert plant: the far one at once, the near one when it's wanted and the worker has it. ⚠ ONE NEAR ONE A FRAME where it's
  // grown here, or a walk into the scrub with no worker grew eight in a frame.
  let grewNear = false;
  function ensureDesert(v, near) {
    growDesertAhead();
    if (!meshes[1][v]) meshes[1][v] = build(v, 1);
    if (!near || meshes[0][v]) return;
    const ready = GROWN.has(grownKey(v, 0));
    if (!ready && (desertGrowing || grewNear)) return;
    if (!ready) grewNear = true;
    meshes[0][v] = build(v, 0);
  }
  function ensure() {
    for (let v = 0; v < TREE_VARIANTS; v++) if (!meshes[1][v]) meshes[1][v] = build(v, 1);
    let grew = false;
    for (let v = 0; v < TREE_VARIANTS; v++) {
      if (meshes[0][v]) continue;
      const ready = GROWN.has(v);
      if (!ready && (grew || growing)) continue;   // (the worker's growing them: the far one stands in till it lands)
      if (!ready) grew = true;
      meshes[0][v] = build(v, 0);
    }
  }

  /** This frame's tree records, and the frame's wind ({ dx, dy, s, t } or null for still air). */
  // a live mesh's instances to the GPU, the same way from an upload and from a hand
  function sendInst(m, d, floats) {
    gl.bindBuffer(gl.ARRAY_BUFFER, m.ib);
    if (floats > m.cap) { m.cap = Math.max(floats, m.cap * 2, ISTRIDE * 16); gl.bufferData(gl.ARRAY_BUFFER, m.cap * 4, gl.DYNAMIC_DRAW); }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, floats);
  }
  function upload(recs, w) {
    if (CAP) handCapture(CAP, 'upload', arguments);
    unbound = false;
    for (const m of live) { m.n = 0; m.list.length = 0; }
    live = []; instances = 0;
    wind = w || null;
    if (!recs || !recs.length) return 0;
    // (the park's own only once something of theirs is in view: a page in the desert has no use for them)
    if (recs.some((r) => !r.mesh && !r.proxy)) ensure();
    grewNear = false;
    let nearN = 0, wilN = 0, desN = 0;
    for (const r of recs) if (r.mesh) { if (!r.proxy && !r.lod) desN++; } else if (!r.proxy && !r.lod && !r.bush) { nearN++; if (r.wil) wilN++; }   // (a near bush is a sixth of a tree, and few are that near)
    if (wilN > WILLOW_NEAR_MAX) {
      const near = recs.filter((r) => r.wil && !r.proxy && !r.lod).sort((p, q) => (p.d || 0) - (q.d || 0));
      for (let i = WILLOW_NEAR_MAX; i < near.length; i++) { near[i].lod = 1; nearN--; }
    }
    if (nearN > NEAR_MAX) {
      const near = recs.filter((r) => !r.proxy && !r.lod && !r.bush && !r.mesh).sort((p, q) => (p.d || 0) - (q.d || 0));
      for (let i = NEAR_MAX; i < near.length; i++) near[i].lod = 1;
    }
    if (desN > DESERT_NEAR_MAX) {
      const near = recs.filter((r) => r.mesh && !r.proxy && !r.lod).sort((p, q) => (p.d || 0) - (q.d || 0));
      for (let i = DESERT_NEAR_MAX; i < near.length; i++) near[i].lod = 1;
    }
    for (const r of recs) {
      if (r.proxy) continue;
      if (r.mesh) ensureDesert(r.mesh, !r.lod);
      else if (r.fir) ensureFir();
      else if (r.wil) ensureKind(WILLOW_VARIANT);
      else if (r.con) ensureKind(CONIFER_VARIANT);
      else if (r.jun) ensureKind(JUNIPER_VARIANT);
      else if (r.bush) ensureKind(BUSH_VARIANT);
      const v = r.mesh ? r.mesh : r.fir ? FIR_VARIANT : r.wil ? WILLOW_VARIANT : r.con ? CONIFER_VARIANT : r.jun ? JUNIPER_VARIANT : r.bush ? BUSH_VARIANT : ((r.v | 0) % TREE_VARIANTS + TREE_VARIANTS) % TREE_VARIANTS;
      const m = (r.lod ? null : meshes[0][v]) || meshes[1][v];
      if (!m.n) live.push(m);
      m.n++; m.list.push(r);
    }
    for (const m of live) {
      const floats = m.n * ISTRIDE;
      if (data.length < floats) data = new Float32Array(Math.max(floats, data.length * 2));
      let o = 0;
      for (const r of m.list) {
        const L = r.leaf || [0.3, 0.45, 0.22], F = r.acc || L;
        data[o] = r.x; data[o + 1] = r.y; data[o + 2] = r.z || 0; data[o + 3] = r.s;
        data[o + 4] = Math.cos(r.h || 0); data[o + 5] = Math.sin(r.h || 0); data[o + 6] = r.ph || 0; data[o + 7] = r.a == null ? 1 : r.a;
        data[o + 8] = L[0]; data[o + 9] = L[1]; data[o + 10] = L[2]; data[o + 11] = r.dim == null ? 1 : r.dim;
        data[o + 12] = F[0]; data[o + 13] = F[1]; data[o + 14] = F[2]; data[o + 15] = r.acc ? 1 : 0;
        o += ISTRIDE;
      }
      if (PACKER) sentLog.push([m.lod, m.v, m.n, data.slice(0, floats)]);
      sendInst(m, data, floats);
      instances += m.n;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null); unbound = true;
    return instances;
  }

  function draw(cam, cssH, opts = {}) {
    if (CAP) handCapture(CAP, 'draw', arguments);
    if (!instances) return 0;
    gl.useProgram(prog); applyLinOut(gl, prog);
    gl.uniformMatrix4fv(loc.vp, false, opts.vp || viewProjMatrix(cam, cssH, opts.near, opts.far));
    const fg = opts.fog;
    gl.uniform3f(loc.fog, fg ? fg.col[0] : 0, fg ? fg.col[1] : 0, fg ? fg.col[2] : 0);
    gl.uniform1f(loc.fogNear, fg ? fg.near : 1e9);
    gl.uniform1f(loc.fogFar, fg ? fg.far : 1e9 + 1);
    gl.uniform1f(loc.fogAmt, fg ? fg.amt : 0);
    const e = opts.eye || eyePos(cam);
    gl.uniform3f(loc.eye, e[0], e[1], e[2]);
    gl.uniform3f(loc.light, PARK_LIGHT[0], PARK_LIGHT[1], PARK_LIGHT[2]);
    // ⚠ Every draw, snow or not.
    const sn = opts.treeSnow, snc = sn && sn.col;
    gl.uniform1f(loc.snow, sn ? Math.min(1, sn.depth || 0) : 0);
    gl.uniform3f(loc.snowCol, snc ? snc[0] : 0.82, snc ? snc[1] : 0.85, snc ? snc[2] : 0.9);
    // ⚠ WRITTEN EVERY DRAW: with no wind handed over the strength is 0, and only the floor moves them.
    const w = wind || {};
    gl.uniform4f(loc.wind, w.dx || 0, w.dy || 0, w.s || 0, (w.t || 0) % 3600);
    gl.uniform2f(loc.orig, w.ox || 0, w.oy || 0);
    gl.uniform1i(loc.piv, UNIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform3f(loc.eyeV, e[0], e[1], e[2]);
    const W = opts.res ? opts.res[0] : gl.drawingBufferWidth, H = opts.res ? opts.res[1] : gl.drawingBufferHeight;
    gl.uniform2f(loc.res, W, H);
    // THE COMIC LOOK: the ink first, a copy of every tree set back and pushed out round its bunches, then the
    // tree lit over it with a faint line on each leaf. Off, the one lit pass with no lines.
    const comic = !!opts.comic && !opts.noInk;
    const ic = opts.inkCol || HOUSE.ink, sc = W / 900;
    // BARK AND SUNLIT LEAVES (wind.tex, RENDER_TUNE.treeTex). ⚠ Every uniform and every unit, on or off: the array and the
    // maps are different kinds of sampler, and two kinds left on one unit fail the draw.
    const T = w.tex > 0 ? w.tex : 0, S = T && w.sun ? w.sun : [0, 0, 1, 0], city = T && opts.kitSun && opts.kitSun.tex ? opts.kitSun : null;
    const D = T ? barkTextures(gl) : null, painted = !!D && D.ready();
    if (painted) D.bind(BARK_UNIT);
    else { gl.activeTexture(gl.TEXTURE0 + BARK_UNIT); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null); }
    gl.uniform1i(loc.uBark, BARK_UNIT);
    bindPropShadow(gl, loc, PROP_UNIT, T ? opts.prop || null : null);
    gl.activeTexture(gl.TEXTURE0 + SUN_UNIT); gl.bindTexture(gl.TEXTURE_2D, city ? city.tex : null);
    gl.uniform1i(loc.uSunT, SUN_UNIT);
    gl.uniform2f(loc.uSunK, city ? 1 : 0, city ? city.bias || 0 : 0);
    if (city) gl.uniformMatrix4fv(loc.uSunVP, false, city.vp);
    gl.uniform4f(loc.uSun, S[0], S[1], S[2], S[3]); gl.uniform4f(loc.uSunF, S[0], S[1], S[2], S[3]);
    // low, the sun is orange
    const low = Math.max(0, 1 - S[2] / 0.55);
    gl.uniform3f(loc.uSunCol, 1.05 + 0.08 * low, 1 - 0.12 * low, 0.88 - 0.30 * low);
    gl.uniform1f(loc.uTree, T);
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    let tris = 0;
    const pass = (ink) => {
      gl.uniform4f(loc.ink, ink ? 1 : 0, INK_PX[0] * sc, INK_PX[1] * sc, INK_BACK);
      gl.uniform4f(loc.inkCol, ic[0], ic[1], ic[2], ink ? 1 : 0);
      gl.uniform1f(loc.leafLine, comic && !ink ? LEAF_LINE : 0);
      for (const m of live) {
        gl.bindTexture(gl.TEXTURE_2D, m.tex);
        gl.uniform4f(loc.uCrown, m.egg[0], m.egg[1], m.egg[2], m.egg[3]);
        gl.uniform4f(loc.uTreeF, T, painted ? m.bark.layer : -1, opts.toon > 0 ? 0.02 : 0.10, m.bark.moss);
        gl.uniform4f(loc.uBarkCol, m.bark.col[0], m.bark.col[1], m.bark.col[2], m.bark.glow);
        gl.bindVertexArray(m.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, m.verts, m.n);
        tris += m.verts / 3 * m.n;
      }
    };
    if (comic) pass(true);
    pass(false);
    gl.bindVertexArray(null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    return tris;
  }

  // The hand-over (glass-120.md phase 5 step 5): a mesh is grown from its variant and level alone, so the drawing half
  // builds the ones the build did, in its order, and sends each live mesh's instances as the upload did.
  const hand = () => { const h = { built: builtLog, sent: sentLog, wind, instances, unbound }; builtLog = []; sentLog = []; return h; };
  function take(h) {
    for (const m of live) { m.n = 0; m.list.length = 0; }
    live = []; instances = 0; wind = h.wind;
    for (const [v, lod] of h.built) meshes[lod][v] = build(v, lod);
    for (const [lod, v, cnt, d] of h.sent) { const m = meshes[lod][v]; m.n = cnt; live.push(m); sendInst(m, d, d.length); }
    if (h.unbound) gl.bindBuffer(gl.ARRAY_BUFFER, null);
    instances = h.instances;
  }
  return { upload, draw, hand, take, count: () => instances, grown: () => meshes.map((l) => l.filter(Boolean).length) };
}
