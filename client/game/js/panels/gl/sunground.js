// THE BUILDINGS' SHADOWS ON THE GROUND (RENDER_TUNE.glShadowGround).
//
// The ground's building shadow was a hull a building: windshield.js drawBuildingShadow, its footprint
// joined to where its roof lands. It was laid for the sweep's items alone, and a building GLASS Lite
// draws from the bake isn't one, so on Lite, which Automatic gives everybody, no building cast on the
// grass, the dirt, a plaza or a pavement. Nor did one behind the camera, whose shade falls ahead of
// you with the sun at your back. The sun's own map (gl/shadow.js) holds every building either way, and
// the walls and the street kit read it. This reads it for the ground.
//
// One flat sheet over the ground the map covers, drawn straight after the floor and the road. Each
// point asks both cascades whether a building stands between it and the sun, and darkens by a hull's own
// share (sun.alpha, 0.4 at most), so a shadow has the building's own outline, a gap between two is
// lit, and two that overlap are one shade and not two.
//
//   · AS DARK AS A POST'S. The floor and the road take that share off in light, by its 2.2 power, as this
//     does; a hull was a plain blend into the linear target, about half as dark as a lamp post's beside it.
//   · THE DARKER OF THE TWO, NEVER BOTH. The floor and the road have already taken the street
//     furniture's and the people's shadows (gl/propshadow.js, gl/figshadow.js), so this reads the same
//     two maps and takes off only what the building's shade is over theirs.
//   · UNDER THE STREET KIT'S LANE. The kit shades itself from the same map, and its lane is at 0.0039
//     tiles (LANE_Z, glass/street-kit.js); a hull at 0.004 skimmed over it and shaded it twice.
//   · FLAT TO THE LIGHT. The point is looked up at z 0 even on raised country, because the map is drawn
//     with the city flat (gl/shadow.js) and the height is added after.
//   · THE HULLS GO WHEN THIS DRAWS (drawGround's 'noHulls'), and come back whenever the map isn't there:
//     sun shadows off in Settings, a phone, a driver that refuses the map.
//
// ⚠ NO BACKTICKS INSIDE THE SHADERS: they are template literals.

import { declareProgram, layerProgram } from './programs.js';
import { viewProjMatrix, mat4f, eyePos } from './camera.js';
import { LINEAR_GLSL, applyLinOut } from './colour.js';
import { GROUND_HEIGHT_GLSL, bindGroundHeight, uploadGroundHeight } from './ground-height.js';
import { PROP_SHADOW_GLSL, PROP_SHADOW_UNIFORMS, bindPropShadow } from './propshadow.js';
import { FIG_SHADOW_GLSL, FIG_SHADOW_UNIFORMS, bindFigShadow } from './figshadow.js';
import { CLOUD_SHADOW_GLSL, CLOUD_SHADOW_UNIFORMS, bindCloudShadow } from './cloudshadow.js';

const LIFT = 0.003;       // tiles: over the road and its paint (ROAD_EPS 0.002, windshield.js), under the kit's lane
const REACH = 40;         // tiles from the eye at most; the haze ends it sooner from most seats
const FADE = 4;           // and the tiles it thins out over
const CAST = 3.5;         // how far past the city's own box a shadow can fall
// The walls' bias (SHADOW_BIAS_TILES) keeps a wall from shading itself. The ground isn't in the map, so it
// needs far less, and the walls' own left a lit strip along the foot of every building.
const BIAS_K = 0.25;

const VERT = `#version 300 es
uniform mat4 uViewProj;
uniform vec4 uRect;     // x0, y0, width, height, in the map window's tiles
uniform vec2 uCells;    // how many cells across and down: one when the ground is flat
uniform vec2 uGzWc;     // the window centre in world tiles
uniform float uGzOn;
uniform float uFogNear;
uniform float uFogFar;
uniform float uFogAmt;
${GROUND_HEIGHT_GLSL}
out vec3 vWorld;
out float vFog;
void main() {
  int cell = gl_VertexID / 6, k = gl_VertexID - cell * 6, nx = int(uCells.x);
  vec2 c = vec2(float(cell - (cell / nx) * nx), float(cell / nx));
  vec2 q = k == 0 ? vec2(0.0, 0.0) : (k == 1 || k == 3) ? vec2(1.0, 0.0) : (k == 2 || k == 5) ? vec2(0.0, 1.0) : vec2(1.0, 1.0);
  vec3 p = vec3(uRect.xy + (c + q) / uCells * uRect.zw, ${LIFT.toFixed(4)});
  if (uGzOn > 0.5) p.z += groundHeight(p.xy + uGzWc);
  vec4 clip = uViewProj * vec4(p, 1.0);
  gl_Position = clip;
  vWorld = p;
  float ff = clamp((clip.w - uFogNear) / max(1e-3, uFogFar - uFogNear), 0.0, 1.0);
  vFog = ff * ff * uFogAmt;
}`;

const FRAG = `#version 300 es
precision highp float;
in vec3 vWorld;
in float vFog;
uniform highp sampler2D uSunT; uniform mat4 uSunVP; uniform vec2 uSunK;      // the whole window's map: its texel, its bias
uniform highp sampler2D uSunNT; uniform mat4 uSunNVP; uniform vec3 uSunNK;   // the tiles round the eye: on, texel, bias
uniform float uDark;    // how dark a building's shadow is on the ground
uniform vec3 uFog;
uniform vec2 uEye;
uniform vec2 uFade;     // from, over
uniform highp sampler2D uPropMap; uniform mat4 uPropVP; uniform float uPropOn; uniform float uPropTexel; uniform float uPropBias;
uniform float uPropGround;
${PROP_SHADOW_GLSL}
uniform highp sampler2D uFigMap; uniform mat4 uFigVP; uniform float uFigOn; uniform float uFigTexel; uniform float uFigBias;
uniform float uFigGround;
${FIG_SHADOW_GLSL}
uniform sampler2D uCloudMap; uniform vec4 uCloudBox; uniform vec2 uCloudSlope; uniform float uCloudBase; uniform float uCloudOn; uniform float uShaftOn;
${CLOUD_SHADOW_GLSL}
out vec4 outColor;
${LINEAR_GLSL}
// Bilinear percentage-closer taps, four over a texel and a half, as solids.js kitSunMap: the edge is a ramp, not a stair.
float sunPcf(highp sampler2D m, vec2 uv, float r, float t) {
  vec2 st = uv / t - 0.5, f = fract(st), b = (floor(st) + 0.5) * t;
  float a = step(r, textureLod(m, b, 0.0).r), c = step(r, textureLod(m, b + vec2(t, 0.0), 0.0).r);
  float d = step(r, textureLod(m, b + vec2(0.0, t), 0.0).r), e = step(r, textureLod(m, b + vec2(t, t), 0.0).r);
  return mix(mix(a, c, f.x), mix(d, e, f.x), f.y);
}
float sunShade(highp sampler2D m, vec3 p, float t, float bias) {
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 0.0;
  float r = clamp(p.z - bias, 0.0, 1.0);
  return 1.0 - 0.25 * (sunPcf(m, p.xy + vec2(-0.75, -0.75) * t, r, t) + sunPcf(m, p.xy + vec2(0.75, -0.75) * t, r, t)
                     + sunPcf(m, p.xy + vec2(-0.75, 0.75) * t, r, t) + sunPcf(m, p.xy + vec2(0.75, 0.75) * t, r, t));
}
void main() {
  float far = 1.0 - smoothstep(uFade.x, uFade.x + uFade.y, length(vWorld.xy - uEye));
  if (far <= 0.0) discard;
  vec3 g = vec3(vWorld.xy, 0.0);
  // The near map where it covers, eased into the whole window's over its last tenth (kitSunVis's own hand-over).
  vec3 pn = (uSunNVP * vec4(g, 1.0)).xyz * 0.5 + 0.5;
  vec2 e = min(pn.xy, 1.0 - pn.xy);
  float cover = uSunNK.x > 0.5 && pn.z <= 1.0 ? clamp(min(e.x, e.y) * 10.0, 0.0, 1.0) : 0.0;
  float s = 0.0;
  if (cover < 1.0) s = sunShade(uSunT, (uSunVP * vec4(g, 1.0)).xyz * 0.5 + 0.5, uSunK.x, uSunK.y) * (1.0 - cover);
  if (cover > 0.0) s += sunShade(uSunNT, pn, uSunNK.y, uSunNK.z) * cover;
  // A building's shadow under a cloud: the cloud has the light already (ground.js, the hulls' own rule).
  float b = s * uDark * far * (uCloudOn > 0.0 ? 1.0 - min(1.0, cloudShadow(g) * 2.5) : 1.0);
  if (b <= 0.002) discard;
  // What the floor and the road took off for the posts and the people, as they took it.
  float p = uPropOn > 0.0 ? propShadow(vWorld) * uPropGround : 0.0;
  if (uFigOn > 0.0) p = max(p, figShadow(vWorld) * uFigGround);
  float k = (1.0 - max(b, p)) / max(1.0 - p, 0.01);
  // The factor is a display one, as the floor's is (its lf), so into a linear target it goes through the same curve.
  float a = 1.0 - (uGlassLinOut > 0.5 ? pow(k, 2.2) : k);
  if (a <= 0.002) discard;
  // Premultiplied, with the haze in front of a shadow left as bright as it was.
  vec3 fog = uFog * vFog;
  if (uGlassLinOut > 0.5) fog = glassLin(fog);
  outColor = vec4(fog * a, a);
}`;

declareProgram(VERT, FRAG);

export function createSunGroundLayer(gl) {
  const prog = layerProgram(gl, VERT, FRAG, 'sun on the ground');
  const U = (n) => gl.getUniformLocation(prog, n);
  const L = {
    viewProj: U('uViewProj'), rect: U('uRect'), cells: U('uCells'), gzWc: U('uGzWc'), gzOn: U('uGzOn'),
    gzTex: U('uGZTex'), gzRect: U('uGZRect'), gzK: U('uGZK'), fogNear: U('uFogNear'), fogFar: U('uFogFar'), fogAmt: U('uFogAmt'),
    sunT: U('uSunT'), sunVP: U('uSunVP'), sunK: U('uSunK'), sunNT: U('uSunNT'), sunNVP: U('uSunNVP'), sunNK: U('uSunNK'),
    dark: U('uDark'), fog: U('uFog'), eye: U('uEye'), fade: U('uFade'), propGround: U('uPropGround'), figGround: U('uFigGround'),
  };
  for (const n of [...PROP_SHADOW_UNIFORMS, ...FIG_SHADOW_UNIFORMS, ...CLOUD_SHADOW_UNIFORMS]) L[n] = U(n);
  // No attributes: the sheet's corners come from gl_VertexID.
  const vao = gl.createVertexArray();
  let gzTag = null, gzTexObj = null;
  const tex = (unit, loc, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc, unit); };

  /** `o`: sun and sunN (the maps: tex, vp, texel, bias; sunN may be null), bounds (the city's box), dark, reach,
   *  fog, gz, bias, and the ground's own prop, fig and cloudShadow. Returns the cells drawn. */
  function draw(cam, H, o) {
    const S = o.sun, N = o.sunN, b = o.bounds;
    if (!S || !S.tex || !b || !(o.dark > 0)) return 0;
    const eye = eyePos(cam), R = Math.min(REACH, o.reach > 0 ? o.reach : REACH);
    const x0 = Math.max(b.x0 - CAST, eye[0] - R), x1 = Math.min(b.x1 + CAST, eye[0] + R);
    const y0 = Math.max(b.y0 - CAST, eye[1] - R), y1 = Math.min(b.y1 + CAST, eye[1] + R);
    if (!(x1 > x0 && y1 > y0)) return 0;
    const gz = o.gz, rd = gz && gz.height;
    // Raised country bends the sheet a tile at a time, on the window's own tile lines so it holds still as the eye moves.
    const gx0 = rd ? Math.floor(x0) : x0, gy0 = rd ? Math.floor(y0) : y0, gx1 = rd ? Math.ceil(x1) : x1, gy1 = rd ? Math.ceil(y1) : y1;
    const nx = rd ? gx1 - gx0 : 1, ny = rd ? gy1 - gy0 : 1;
    gl.useProgram(prog); applyLinOut(gl, prog);
    gl.uniformMatrix4fv(L.viewProj, false, mat4f(viewProjMatrix(cam, H)));
    gl.uniform4f(L.rect, gx0, gy0, gx1 - gx0, gy1 - gy0);
    gl.uniform2f(L.cells, nx, ny);
    gl.uniform1f(L.gzOn, rd ? 1 : 0);
    if (rd && rd !== gzTag) { gzTag = rd; gzTexObj = uploadGroundHeight(gl, gzTexObj, rd, 6); }
    bindGroundHeight(gl, L, 6, gzTexObj, rd, gz && gz.gzK || { gentle: 1, cliff: 1, tier: 0.42 });
    gl.uniform2f(L.gzWc, gz ? gz.wcx || 0 : 0, gz ? gz.wcy || 0 : 0);
    const f = o.fog || {}, c = f.col || [0.5, 0.5, 0.55];
    gl.uniform3f(L.fog, c[0], c[1], c[2]);
    gl.uniform1f(L.fogNear, f.near == null ? 6 : f.near);
    gl.uniform1f(L.fogFar, f.far == null ? 34 : f.far);
    gl.uniform1f(L.fogAmt, f.amt || 0);
    gl.uniform1f(L.dark, o.dark);
    gl.uniform2f(L.eye, eye[0], eye[1]);
    gl.uniform2f(L.fade, Math.max(0, R - FADE), FADE);
    tex(1, L.sunT, S.tex);
    gl.uniformMatrix4fv(L.sunVP, false, S.vp);
    gl.uniform2f(L.sunK, S.texel || 0, (S.bias || 0) * BIAS_K);
    tex(2, L.sunNT, N && N.tex ? N.tex : null);
    if (N) gl.uniformMatrix4fv(L.sunNVP, false, N.vp);
    gl.uniform3f(L.sunNK, N && N.tex ? 1 : 0, N ? N.texel || 0 : 0, N ? (N.bias || 0) * BIAS_K : 0);
    // Every map is bound every draw, to itself or to nothing, so no unit is left on a texture a later pass draws into.
    bindPropShadow(gl, L, 3, o.prop || null);
    gl.uniform1f(L.propGround, o.prop ? o.prop.ground : 0);
    bindFigShadow(gl, L, 4, o.fig || null);
    gl.uniform1f(L.figGround, o.fig ? o.fig.ground : 0);
    bindCloudShadow(gl, L, 5, o.cloudShadow || null, 'ground');
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    // The ground layer's own offset, for its reason (gl/ground.js draw): the lift is under a depth step far out.
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(0, o.bias != null ? o.bias : -4);
    // ⚠ SEPARATE, so the target's coverage is left alone where there was ground under it.
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, nx * ny * 6);
    gl.bindVertexArray(null);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.polygonOffset(0, 0); gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.depthMask(true);
    for (let u = 1; u <= 2; u++) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.activeTexture(gl.TEXTURE0);
    return nx * ny;
  }
  return { draw };
}
