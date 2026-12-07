// THE MASS SHADER WITH ITS PAGES AS TEXTURE ARRAYS (RENDER_TUNE.glAtlasArray; glass-modern.md item 5).
//
// context.js's mass program as shipped samples four 2-D pages (the atlas, its night twin, the material
// page and the surface page) at level 0, because a mip of a packed page bleeds between rects. With
// the switch on, each page is a TEXTURE_2D_ARRAY, one layer per surface (gl/atlas-array.js), and this
// rewrites the program's source to read them:
//
//   - the four samplers become sampler2DArray on the same units, so the count stays at 16;
//   - the layer rides the material float (aMat = family + 32 * layer, exact in a float), split in the
//     vertex shader into vMat and a flat vLayer, so the vertex layout doesn't change;
//   - the colour pages and the surface page are read with textureGrad, the gradients of vUV taken once
//     at the top of main, where control flow is uniform, so the relief taps inside branches get the
//     right mip; the material page stays at level 0, since its blue channel is an index and a mip
//     would average two families into a third.
//
// The uv is the bake's own 0..1 and never repeats past it (the atlas couldn't have repeated it), so
// there's no fract here; a tiled surface would need one, with these same gradients taken before it.
//
// ⚠ IT'S TEXT SUBSTITUTION, AND EVERY PATTERN MUST MATCH ONCE OR MORE: a line edited in context.js that
// one of these no longer finds throws here, at view creation, instead of quietly sampling a 2-D page.

function sub(src, from, to, what) {
  const out = typeof from === 'function' ? from(src) : typeof from === 'string' ? src.split(from).join(to) : src.replace(from, to);
  if (out === src) throw new Error('atlas-array: the mass shader no longer has ' + what);
  return out;
}

// Every 'textureLod(<name>, <uv>, 0.0)' rewritten by 'make(uv)'. The uv can hold parentheses and
// commas of its own (vUV + vec2(uAtlasTexel.x, 0.0)), so the call is read to its matching bracket.
function lodCalls(src, name, make) {
  const head = 'textureLod(' + name + ', ';
  let out = '', at = 0;
  for (let i = src.indexOf(head); i !== -1; i = src.indexOf(head, at)) {
    let d = 1, j = i + head.length;
    for (; j < src.length && d > 0; j++) { if (src[j] === '(') d++; else if (src[j] === ')') d--; }
    const args = src.slice(i + head.length, j - 1);
    if (!args.endsWith(', 0.0')) throw new Error('atlas-array: a ' + name + ' read not at level 0.0');
    out += src.slice(at, i) + make(args.slice(0, -5));
    at = j;
  }
  return out + src.slice(at);
}

// ⚠ THE COLOUR PAGES ARE READ AT TEXEL CENTRES, OR A NEAR FACADE GOES SOFT. The 2-D page was read with
// textureLod at 0, which always magnifies, so it was always NEAREST. With gradients, a wall seen at a
// grazing angle counts as minified along the wall (anisotropy works on the long axis), takes the
// LINEAR min filter at level 0, and its bricks smear sideways. Snapping the uv to the texel's centre
// makes a level-0 bilinear read return that texel exactly, so up close it's NEAREST again; far off,
// the gradients still come from the unsnapped uv and pick the mip, and half a texel of shift is
// nothing. uAtlasTexel is one layer texel here (setAtlasLayers sets the size).
const ARR_SNAP = 'vec2 arrSnap(vec2 uv) { return (floor(uv / max(uAtlasTexel, vec2(1e-6))) + 0.5) * uAtlasTexel; }\n';

export const LAYER_STEP = 32;   // the material float's stride per layer; above MAX_MATERIALS (24)

export function atlasArrayVert(src) {
  src = sub(src, 'flat out float vMat;', 'flat out float vMat;\nflat out float vLayer;', 'vMat');
  src = sub(src, 'vMat = aMat;', 'vMat = mod(aMat, 32.0); vLayer = floor(aMat / 32.0);', 'vMat = aMat');
  return src;
}

export function atlasArrayFrag(src) {
  src = sub(src, 'uniform sampler2D uAtlas;', 'uniform highp sampler2DArray uAtlas;', 'uAtlas');
  src = sub(src, 'uniform sampler2D uAtlasN;', 'uniform highp sampler2DArray uAtlasN;', 'uAtlasN');
  src = sub(src, 'uniform highp sampler2D uMatPage;', 'uniform highp sampler2DArray uMatPage;', 'uMatPage');
  src = sub(src, 'uniform highp sampler2D uSurfPage;', 'uniform highp sampler2DArray uSurfPage;', 'uSurfPage');
  src = sub(src, 'flat in float vMat;', 'flat in float vMat;\nflat in float vLayer;\nvec2 gArrX;\nvec2 gArrY;', 'vMat in');
  src = sub(src, 'vec4 atlasAt(vec2 uv) {', ARR_SNAP + 'vec4 atlasAt(vec2 uv) {', 'atlasAt');
  src = sub(src, 'textureLod(uAtlas, uv, 0.0)', 'textureGrad(uAtlas, vec3(arrSnap(uv), vLayer), gArrX, gArrY)', 'the atlas read');
  src = sub(src, 'textureLod(uAtlasN, uv, 0.0)', 'textureGrad(uAtlasN, vec3(arrSnap(uv), vLayer), gArrX, gArrY)', 'the night read');
  src = sub(src, (s) => lodCalls(s, 'uMatPage', (uv) => 'textureLod(uMatPage, vec3(' + uv + ', vLayer), 0.0)'), null, 'the material page reads');
  src = sub(src, (s) => lodCalls(s, 'uSurfPage', (uv) => 'textureGrad(uSurfPage, vec3(' + uv + ', vLayer), gArrX, gArrY)'), null, 'the surface page reads');
  src = sub(src, /void main\(\) \{/, 'void main() {\n  gArrX = dFdx(vUV); gArrY = dFdy(vUV);', 'main');
  return src;
}
