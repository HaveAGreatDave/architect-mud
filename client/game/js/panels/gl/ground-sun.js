// A BUILDING'S SHADOW ON THE GROUND (RENDER_TUNE.glGroundSun; docs/reference/glass-notes.md "Building shadows on
// the ground").
//
// It used to be a hull a building (windshield.js drawBuildingShadow): its footprint and its roof slid along the sun, wrapped
// in one flat outline and cut off at 3.5 tiles. A baked building laid none at all, and since GLASS Lite bakes the whole city,
// most players' towers stood on sunny grass casting nothing. The walls and the street kit already read the sun's own depth
// maps of the city (gl/shadow.js), so the ground reads them here: the true outline, arches and gaps and cranes, for a
// building however it was drawn.
//
// ONE SHEET OVER THE GROUND, NOT TWO MORE SAMPLERS IN THE FLOOR AND THE ROAD. Those two programs are the biggest there are
// and near WebGL2's 16 samplers. This draws where the hulls did, after the road and its paint, a hair above them.
//
// ⚠ IT'S THE HULLS OR THIS, NEVER BOTH. context.js drawGround leaves the hulls out of the ground layer when this will draw
// (`opts.noHulls`), and they stand as they did wherever there's no sun map: glShadow 0, a phone, a driver that refused it.
//
// ⚠ A LAMP POST'S SHADOW IN A TOWER'S SHADE ISN'T DARKER. The floor and the road have already laid the street's and the
// people's shadows (propshadow.js, figshadow.js), so this reads both maps again and only makes up the difference.
//
// SOFT WITH DISTANCE, as the sun's is: half a degree wide, so an edge is sharp at the foot of a wall and a metre across at
// the end of a tower's shadow. Four by four taps find whether the sun's edge is near, and only where it is are the rest taken.
import { viewProjMatrix, mat4f } from './camera.js';
import { declareProgram, layerProgram } from './programs.js';
import { linearOut, applyLinOut, LIN } from './colour.js';
import { COAST_GLSL } from './coast-glsl.js';
import { HEIGHT_FOG_GLSL } from './fog.js';
import { GROUND_HEIGHT_GLSL, bindGroundHeight, uploadGroundHeight } from './ground-height.js';
import { PROP_SHADOW_GLSL, PROP_SHADOW_UNIFORMS, bindPropShadow } from './propshadow.js';
import { FIG_SHADOW_GLSL, FIG_SHADOW_UNIFORMS, bindFigShadow } from './figshadow.js';
import { CLOUD_SHADOW_GLSL, CLOUD_SHADOW_UNIFORMS, bindCloudShadow } from './cloudshadow.js';
import { lampGlsl, LAMP_GROUND_UNIFORMS, bindLampGround } from './lamp-ground.js';   // the night on the ground: a lamp fills a moon shadow in

// `lift` is how far over the ground it lies, in tiles: windshield.js SHADOW_EPS, the top of that ladder. `soft` widens the
// sun's half degree a little, for a haze it always shines through. `cell` is the sheet's own grid on ground with a relief, in
// tiles, and `hills` how far round the eye it's laid there.
export const GROUND_SUN = { lift: 0.004, hill: 0.010, soft: 1.5, cell: 0.25, hills: 22 };
const SUN_RAD = 0.00465;    // the sun's half width, in radians

const VERT = `#version 300 es
precision highp float;
precision highp int;
uniform mat4 uViewProj;
uniform vec4 uBox;       // x0, y0, x1, y1 in the window's tiles
uniform ivec2 uCells;    // the sheet's grid: 1 by 1 on the flat
uniform vec2 uWcV;
uniform float uGZOn;
uniform vec2 uLift;      // over the flat, and over ground with a relief
${GROUND_HEIGHT_GLSL}
out vec3 vP;
void main() {
  int q = gl_VertexID / 6, c = gl_VertexID % 6;
  vec2 k = vec2(float(q % uCells.x), float(q / uCells.x));
  k += c == 0 ? vec2(0.0) : (c == 1 || c == 3) ? vec2(1.0, 0.0) : (c == 2 || c == 5) ? vec2(0.0, 1.0) : vec2(1.0);
  vec2 xy = mix(uBox.xy, uBox.zw, k / vec2(uCells));
  float z = uLift.x;
  if (uGZOn > 0.5) z = groundHeight(xy + uWcV) + uLift.y;
  vP = vec3(xy, z);
  gl_Position = uViewProj * vec4(vP, 1.0);
}`;

const FRAG = linearOut(`#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec3 vP;
out vec4 outColor;
uniform highp sampler2D uSunT; uniform mat4 uSunVP; uniform vec4 uSunK;       // the city's sun map: on, its texel, its bias, and how fast an edge softens
uniform highp sampler2D uSunNT; uniform mat4 uSunNVP; uniform vec4 uSunNK;    // and the finer one round the eye
uniform highp sampler2D uPropMap; uniform mat4 uPropVP; uniform float uPropOn; uniform float uPropTexel; uniform float uPropBias;
uniform highp sampler2D uFigMap; uniform mat4 uFigVP; uniform float uFigOn; uniform float uFigTexel; uniform float uFigBias;
uniform sampler2D uCloudMap; uniform vec4 uCloudBox; uniform vec2 uCloudSlope; uniform float uCloudBase; uniform float uCloudOn; uniform float uShaftOn;
uniform vec4 uDark;      // how dark: this, a post's, a person's, and 1 for the cel look's hard edge
uniform sampler2D uLut0, uLut1;   // the floor's tables: a is how much of a tile is water; b its paving
uniform int uMh;
uniform float uR, uCwarp;
uniform vec2 uWc;
uniform vec3 uEyeP;
uniform vec2 uReach;     // the city fades out from here to there (install.js hazeNear, hazeFar), and its shadows with it
uniform vec4 uAir;       // the floor's haze (hz, hazeMax), the night's dim, and 1 where the target is linear light
uniform vec3 uHor, uFogCol, uFog;
uniform vec2 uFogH;
uniform vec3 uFwd;       // the ground way the camera looks, and its place along it
uniform sampler2D uLampG; uniform vec4 uLampK; uniform vec4 uLampD;   // the night on the ground and the street lamps in it (gl/lamp-ground.js)
${lampGlsl('ground', 'moon')}
${PROP_SHADOW_GLSL}
${FIG_SHADOW_GLSL}
${CLOUD_SHADOW_GLSL}
${HEIGHT_FOG_GLSL}
float pavedAt(float fx, float fy) { return texelFetch(uLut1, clamp(ivec2(floor(vec2(fx, fy))), ivec2(0), ivec2(uMh - 1)), 0).b; }
${COAST_GLSL}
float waterAt(ivec2 t) { return texelFetch(uLut0, clamp(t, ivec2(0), ivec2(uMh - 1)), 0).a; }
// One bilinear percentage-closer tap, as the street kit's (gl/solids.js kitPcf): 1 lit, 0 in shadow.
float pcf(highp sampler2D m, vec2 uv, float r, float t) {
  vec2 st = uv / t - 0.5, f = fract(st), b = (floor(st) + 0.5) * t;
  float a = step(r, textureLod(m, b, 0.0).r), c = step(r, textureLod(m, b + vec2(t, 0.0), 0.0).r);
  float d = step(r, textureLod(m, b + vec2(0.0, t), 0.0).r), e = step(r, textureLod(m, b + vec2(t, t), 0.0).r);
  return mix(mix(a, c, f.x), mix(d, e, f.x), f.y);
}
// How much of the sun the city hides at 'wp', 0 to 1. 'cover' fades to 0 at the map's own edge, where it knows nothing.
// 'whole' is 1 for the map that holds all of the city: ground deeper than that map goes is past the last building and still
// in its shadow. Deeper than the near map goes, the whole one answers.
float cityDark(highp sampler2D m, mat4 vp, vec4 k, vec3 wp, float whole, out float cover) {
  vec3 p = (vp * vec4(wp, 1.0)).xyz * 0.5 + 0.5;
  vec2 e = min(p.xy, 1.0 - p.xy);
  cover = p.z > 1.0 && whole < 0.5 ? 0.0 : clamp(min(e.x, e.y) * 16.0, 0.0, 1.0);
  if (cover <= 0.0) return 0.0;
  float r = clamp(p.z - k.z, 0.0, 1.0), t = k.y, hit = 0.0, far = 0.0;
  // where the sun's edge is near: sixteen texels two apart, and how far off what hides it stands
  for (int i = 0; i < 16; i++) {
    float z = textureLod(m, p.xy + (vec2(float(i & 3), float(i >> 2)) - 1.5) * 2.0 * t, 0.0).r;
    if (z < r) { hit += 1.0; far += r - z; }
  }
  if (hit < 0.5) return 0.0;
  if (hit > 15.5) return 1.0;
  float w = clamp(far / hit * k.w, 1.0, 3.2) * t, s = 0.0;
  for (int i = 0; i < 16; i++) s += pcf(m, p.xy + (vec2(float(i & 3), float(i >> 2)) - 1.5) * (w / 1.5), r, t);
  return 1.0 - s / 16.0;
}
void main() {
  outColor = vec4(0.0);
  float d = max(1e-3, dot(vP.xy, uFwd.xy) - uFwd.z);
  float a = min(uDark.x, 0.95) * (1.0 - smoothstep(uReach.x, uReach.y, d));   // never 1: the pow below would be a NaN, and the bloom spreads one
  if (a < 0.004) discard;
  float cn = 0.0, cf = 0.0, s = 0.0;
  if (uSunNK.x > 0.5) s = cityDark(uSunNT, uSunNVP, uSunNK, vP, 0.0, cn) * cn;
  if (cn < 1.0) { float q = cityDark(uSunT, uSunVP, uSunK, vP, 1.0, cf); s += q * cf * (1.0 - cn); }
  if (s < 0.01) discard;
  if (uDark.w > 0.5) { float w = max(fwidth(s), 0.02); s = smoothstep(0.5 - w, 0.5 + w, s); }
  a *= s;
  if (uLampK.w > 0.5) a *= lampMoon(vP.xy, lampGround(vP.xy, 0.0, 1.0));   // a street lamp fills in the moon's shadow
  // no hard shadow under a cloud (as the hulls: the cloud's own darkness tops out at 0.4)
  if (uCloudOn > 0.0) a *= 1.0 - min(1.0, cloudShadow(vP) * 2.5);
  // nor on open water, which shows the sky and not the sun; it ends where the floor ends the land
  vec2 c = coastPoint(vP.xy) + uR;
  ivec2 t = ivec2(floor(c)); vec2 f = fract(c);
  float wet = mix(mix(waterAt(t), waterAt(t + ivec2(1, 0)), f.x), mix(waterAt(t + ivec2(0, 1)), waterAt(t + ivec2(1, 1)), f.x), f.y);
  a *= 1.0 - smoothstep(0.35, 0.6, wet);
  // what the street's own shadows have taken already
  float had = uPropOn > 0.0 ? propShadow(vP) * uDark.y : 0.0;
  if (uFigOn > 0.0) had = max(had, figShadow(vP) * uDark.z);
  a = 1.0 - (1.0 - max(a, had)) / max(1.0 - had, 0.05);
  if (a < 0.004) discard;
  // the air in front of it, as the floor has it
  float haze = uAir.y * (1.0 - smoothstep(0.0, (2.0 - uAir.y) / max(uAir.x, 0.05), uEyeP.z / d));
  float ff = clamp((d - uFog.x) / max(1e-3, uFog.y - uFog.x), 0.0, 1.0);
  float fog = 1.0 - (1.0 - ff * ff * uFog.z) * (1.0 - heightFog(uEyeP.z, vP.z, d, uFogH.x, uFogH.y));
  vec3 col = mix((vec3(0.031, 0.039, 0.055) * (1.0 - haze) + uHor * haze) * uAir.z, uFogCol, fog);
  // ⚠ THE BLEND IS IN LINEAR LIGHT ON THE FLOAT TARGET, AND 'a' IS A DISPLAY VALUE: a third darker to the eye is over half
  // the light. The hulls sent it as it was, and came out half as dark as the lamp posts' shadows beside them.
  if (uAir.w > 0.5) a = 1.0 - pow(1.0 - a, 2.2);
  outColor = vec4(col * a, a);
}`, 'outColor');

// ── THE SHEET ─────────────────────────────────────────────────────────────────
// Where a building's shadow can fall, in the window's tiles, and the grid it's laid on. `b` is the city's own box, `sun` has
// castDir and len: what stands `z1` high throws `len` times that, away from the sun. Null when there's none of it near.
export function groundSunSheet(b, sun, eye, reach, slopes, T = GROUND_SUN) {
  if (!b || !sun || !(sun.len > 0)) return null;
  const cd = sun.castDir || sun.dir, h = Math.max(0, b.z1) * sun.len, far = slopes ? Math.min(reach, T.hills) : reach;
  const sx = -cd[0] * h, sy = -cd[1] * h;
  const x0 = Math.max(b.x0 + Math.min(0, sx), eye[0] - far), x1 = Math.min(b.x1 + Math.max(0, sx), eye[0] + far);
  const y0 = Math.max(b.y0 + Math.min(0, sy), eye[1] - far), y1 = Math.min(b.y1 + Math.max(0, sy), eye[1] + far);
  if (!(x1 > x0 && y1 > y0)) return null;
  return { box: [x0, y0, x1, y1], cells: slopes ? [Math.ceil((x1 - x0) / T.cell), Math.ceil((y1 - y0) / T.cell)] : [1, 1] };
}
// A map's uniforms: how many of its texels an edge spreads for each unit of its depth between the ground and what hides the
// sun. `vp` is the light's matrix, whose rows give texels and depth a tile.
export function sunMapK(M, soft = GROUND_SUN.soft) {
  if (!M || !M.tex || !(M.texel > 0)) return [0, 0, 0, 0];
  const v = M.vp, tx = Math.hypot(v[0], v[4], v[8]) * 0.5 / M.texel, dz = Math.hypot(v[2], v[6], v[10]) * 0.5;
  return [1, M.texel, (M.bias || 0) * 1.5, SUN_RAD * soft * tx / Math.max(1e-6, dz)];
}

const UNITS = { uSunT: 0, uSunNT: 1, prop: 2, fig: 3, cloud: 4, uLut0: 5, uLut1: 6, gz: 7, lamp: 8 };
export function createGroundSunLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'groundsun'), vao = gl.createVertexArray();
  const loc = {};
  for (const k of ['uViewProj', 'uBox', 'uCells', 'uWcV', 'uGZOn', 'uLift', 'uSunT', 'uSunVP', 'uSunK', 'uSunNT', 'uSunNVP', 'uSunNK', 'uDark', 'uLut0', 'uLut1', 'uMh', 'uR', 'uCwarp', 'uWc', 'uEyeP', 'uReach', 'uAir', 'uHor', 'uFogCol',
    'uFog', 'uFogH', 'uFwd', ...LAMP_GROUND_UNIFORMS, ...PROP_SHADOW_UNIFORMS, ...FIG_SHADOW_UNIFORMS, ...CLOUD_SHADOW_UNIFORMS]) loc[k] = gl.getUniformLocation(prog, k);
  loc.gzTex = gl.getUniformLocation(prog, 'uGZTex'); loc.gzRect = gl.getUniformLocation(prog, 'uGZRect'); loc.gzK = gl.getUniformLocation(prog, 'uGZK');
  let gzTex = null, gzTag = null;

  // k: how dark (FLOOR_STATE.sunGround). s: the floor's state, whose tables `opts.lut` holds. opts.sun and opts.sunN are the
  // city's maps (context.js worldSun and nearFrame), opts.box its mesh's box, opts.light the sun they were drawn from.
  function draw(cam, k, s, cssH, opts) {
    const lut = opts.lut, eye = opts.eye, S = opts.sun;
    if (!(k > 0) || !s || !lut || !lut.tex || !lut.tex1 || !eye || !S || !S.tex) return 0;
    const reach = opts.far > 0 ? opts.far : 60, gz = opts.gz;
    const sheet0 = groundSunSheet(opts.box, opts.light, eye, reach, false);
    if (!sheet0) return 0;
    const slopes = !!(gz && gz.height && !(gz.gzFlat > reach)), sheet = slopes ? groundSunSheet(opts.box, opts.light, eye, reach, true) : sheet0;
    if (!sheet) return 0;
    gl.useProgram(prog); applyLinOut(gl, prog);
    const tex = (name, t) => { gl.activeTexture(gl.TEXTURE0 + UNITS[name]); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc[name], UNITS[name]); };
    const SN = opts.sunN && opts.sunN.tex ? opts.sunN : null;
    tex('uSunT', S.tex); tex('uSunNT', SN ? SN.tex : null); tex('uLut0', lut.tex); tex('uLut1', lut.tex1);
    gl.uniformMatrix4fv(loc.uSunVP, false, S.vp); gl.uniform4fv(loc.uSunK, sunMapK(S));
    if (SN) gl.uniformMatrix4fv(loc.uSunNVP, false, SN.vp);
    gl.uniform4fv(loc.uSunNK, sunMapK(SN));
    bindPropShadow(gl, loc, UNITS.prop, opts.prop || null);
    bindFigShadow(gl, loc, UNITS.fig, opts.fig || null);
    bindLampGround(gl, loc, UNITS.lamp, s.lampGround);
    bindCloudShadow(gl, loc, UNITS.cloud, opts.cloud || null, 'ground');
    gl.uniform4f(loc.uDark, k, opts.prop ? opts.prop.ground : 0, opts.fig ? opts.fig.ground : 0, s.toon > 0 ? 1 : 0);
    const T = slopes ? gz.height : null;
    gl.uniform1f(loc.uGZOn, T ? 1 : 0);
    if (T && T !== gzTag) { gzTag = T; gzTex = uploadGroundHeight(gl, gzTex, T, UNITS.gz); }
    bindGroundHeight(gl, loc, UNITS.gz, gzTex, T, gz && gz.gzK || { gentle: 1, cliff: 1, tier: 0.42 });
    gl.uniformMatrix4fv(loc.uViewProj, false, mat4f(viewProjMatrix(cam, cssH)));
    gl.uniform4f(loc.uBox, ...sheet.box); gl.uniform2i(loc.uCells, sheet.cells[0], sheet.cells[1]);
    gl.uniform2f(loc.uLift, GROUND_SUN.lift, GROUND_SUN.hill);
    gl.uniform2f(loc.uWcV, s.wcx || 0, s.wcy || 0); gl.uniform2f(loc.uWc, s.wcx || 0, s.wcy || 0);
    gl.uniform1i(loc.uMh, lut.mh); gl.uniform1f(loc.uR, (lut.mh - 1) / 2); gl.uniform1f(loc.uCwarp, s.cwarp || 0);
    gl.uniform3f(loc.uEyeP, eye[0], eye[1], eye[2]);
    gl.uniform2f(loc.uReach, Math.min(reach - 1, opts.near > 0 ? opts.near : reach), reach);
    const fl = Math.hypot(s.sinh || 0, s.cosh || 0) || 1, fx = (s.sinh || 0) / fl, fy = -(s.cosh || 0) / fl;
    gl.uniform3f(loc.uFwd, fx, fy, eye[0] * fx + eye[1] * fy);
    gl.uniform4f(loc.uAir, s.hz, s.hazeMax, s.nm, LIN.out > 0 ? 1 : 0);
    gl.uniform3f(loc.uHor, s.hor[0], s.hor[1], s.hor[2]);
    const fc = s.fogCol || [0, 0, 0];
    gl.uniform3f(loc.uFogCol, fc[0], fc[1], fc[2]);
    gl.uniform3f(loc.uFog, s.fogNear == null ? 6 : s.fogNear, s.fogFar == null ? 34 : s.fogFar, s.fogAmt || 0);
    gl.uniform2f(loc.uFogH, s.fogH || 0, opts.fogHScale > 0 ? opts.fogHScale : 0.5);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
    // the ground layer's own offset (gl/ground.js), or it fights the road it lies on far out
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(0, opts.groundBias != null ? opts.groundBias : -4);
    gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, sheet.cells[0] * sheet.cells[1] * 6);
    gl.bindVertexArray(null);
    gl.depthMask(true); gl.disable(gl.POLYGON_OFFSET_FILL);
    // A depth map left on a unit another pass draws into is a feedback loop.
    for (const n of ['uSunT', 'uSunNT', 'prop', 'fig']) { gl.activeTexture(gl.TEXTURE0 + UNITS[n]); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.activeTexture(gl.TEXTURE0);
    return 1;
  }
  return { draw };
}
declareProgram(VERT, FRAG);
