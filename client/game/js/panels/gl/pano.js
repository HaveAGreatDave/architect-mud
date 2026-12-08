// THE CITY FROM THE WORKER'S FACES, AS GLASS'S BACKGROUND (docs/proposals/sixty-fps.md, "The cached outlook", step 1).
//
// Inside a building the Stage draws the city past its glass from six GLASS paints made in a worker
// (glass/outlook.js), not from GLASS run on the page. This is the same picture drawn in GLASS's own scene: a quad
// over the whole frame at the far plane, each pixel's ray looked up in the six faces, so the rooms drawn over it on
// the depth buffer (gl/interiors.js) show it through their panes and doors. It's gl/room-renderer.js uMode 5, moved:
//
//   - the faces are six squares side by side in one atlas, the room's front, right, back and left, then down and up
//     pitched TILT; a face is read by direction, with the ray first corrected for the step between where that face
//     was painted from (its `eye`) and where you are now, out to a sphere PROXY metres round it or the street below;
//   - the two faces at a seam are mixed, and a face repainted from a new spot fades in from the picture it replaced.
//
// It works in the ROOM'S frame (metres, y up, the room's front and right), the frame glass/outlook.js paints and
// faceAt speaks: the pixel's ray comes off the frame's own view-projection (the one the rooms are drawn with) and is
// carried into the room's frame by the inverse of that room's placement, so nothing here knows GLASS's tiles.
//
// ⚠ ONE CALL SITE FOR THE LOOKUP, AS IN room-renderer.js: four reads in one loop through one small panoUV. Four inlined copies
// of a bigger function froze a Windows machine for 45 s while D3D compiled the shader (glsl inlining, reference memory).
// ⚠ THE FACES ARE DISPLAY VALUES. Drawn into the linear float target they're decoded (linearOut); they were painted
// through GLASS's own tonemap, so a frame that tonemaps again shows them a touch flatter. Step 2 settles that.
// ⚠ NOT YET: the look picture (room-renderer.js uLook) and the weather over the view (fallOver).
import { layerProgram, declareProgram } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';
import { invert } from './core/mat4.js';
import { texture2D } from './core/texture.js';

// glass/outlook.js TILT and POLE, and room-renderer.js's PANO_PROXY, PANO_SEAM and PANO_FADE_MS, which this matches
export const PANO = { faces: 6, tilt: 1.45, pole: 1.4, proxy: 15, seam: 0.1, fadeMs: 180 };

const VS = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 vNdc;
void main() {
  vNdc = P[gl_VertexID];
  // at the far plane, so anything the frame drew stands in front of it
  gl_Position = vec4(vNdc, 1.0, 1.0);
}`;

const FS = `#version 300 es
precision highp float;
in vec2 vNdc;
uniform mat4 uInvVP;        // the frame's view-projection, inverted: clip space to the window's frame
uniform mat4 uToRoom;       // the window's frame to the room's own (metres, y up)
uniform vec3 uFront;        // the room's front and right, in its own frame
uniform vec3 uRight;
uniform vec2 uPanoLens;     // the faces' projection scales, x and y
uniform float uPanoGround;  // metres from the eye down to the street; 0 unknown
uniform vec4 uPanoEye[6];   // where each face was painted from, in the room's frame, w 1; w 0 an unknown spot
uniform vec4 uPanoEyePrev[6];
uniform float uPanoMix[6];  // per face: 0 the old picture, 1 the new
uniform sampler2D uPano;
uniform sampler2D uPanoPrev;
uniform float uDebug;       // 1: each face tinted its own colour, where it's read (globalThis.__panoDebug)
out vec4 outColor;
vec3 gEye;
float panoFacing(int i, vec3 d) {
  float a = i < 4 ? float(i) * 1.5707963 : 0.0, p = i == 4 ? -${PANO.tilt.toFixed(2)} : (i == 5 ? ${PANO.tilt.toFixed(2)} : 0.0);
  return cos(p) * (dot(d, uFront) * cos(a) + dot(d, uRight) * sin(a)) + sin(p) * d.y;
}
vec3 panoRay(vec4 pe, vec3 d0) {
  vec3 d = d0, o = gEye - pe.xyz;
  float oo = dot(o, o);
  if (pe.w > 0.5 && oo > 1e-6) {
    float G = uPanoGround;
    float R = max(max(${PANO.proxy.toFixed(1)}, G * 3.0), sqrt(oo) + 0.5), od = dot(o, d0);
    float t = -od + sqrt(max(od * od - oo + R * R, 0.0));
    if (G > 0.0 && d0.y < -0.01) t = min(t, (G + o.y) / -d0.y);
    d = normalize(o + t * d0);
  }
  return d;
}
vec3 panoNdc(int i, vec3 d) {
  float a = i < 4 ? float(i) * 1.5707963 : 0.0, p = i == 4 ? -${PANO.tilt.toFixed(2)} : (i == 5 ? ${PANO.tilt.toFixed(2)} : 0.0);
  float f = dot(d, uFront), r = dot(d, uRight);
  float ca = cos(a), sa = sin(a), cp = cos(p), sp = sin(p), dh = f * ca + r * sa;
  float fw = cp * dh + sp * d.y;
  return vec3(vec2(r * ca - f * sa, cp * d.y - sp * dh) / max(fw, 0.05) * uPanoLens / (i >= 4 ? ${PANO.pole.toFixed(2)} : 1.0), fw);
}
vec2 panoUV(int i, vec3 d) {
  vec2 ndc = panoNdc(i, d).xy;
  return vec2((float(i) + clamp(ndc.x * 0.5 + 0.5, 0.002, 0.998)) / 6.0, clamp(0.5 - ndc.y * 0.5, 0.0, 1.0));
}
float panoEdge(int i, vec3 d) {
  vec3 n = panoNdc(i, d);
  return n.z < 0.05 ? 99.0 : max(abs(n.x), abs(n.y));
}
void main() {
  // the pixel's ray: its near and far points in the window's frame, then in the room's
  vec4 a = uInvVP * vec4(vNdc, -1.0, 1.0), b = uInvVP * vec4(vNdc, 1.0, 1.0);
  vec4 ra = uToRoom * vec4(a.xyz / a.w, 1.0), rb = uToRoom * vec4(b.xyz / b.w, 1.0);
  gEye = ra.xyz;
  vec3 d0 = normalize(rb.xyz - ra.xyz);
  int b0 = 0; float fb = -2.0;
  for (int i = 0; i < 6; i++) { float fw = panoFacing(i, d0); if (fw > fb) { fb = fw; b0 = i; } }
  vec3 dc = panoRay(uPanoEye[b0], d0);
  int b1 = 0, b2 = 1; float e1 = 1e9, e2 = 1e9;
  for (int i = 0; i < 6; i++) {
    float e = panoEdge(i, dc);
    if (e < e1) { e2 = e1; b2 = b1; e1 = e; b1 = i; } else if (e < e2) { e2 = e; b2 = i; }
  }
  float w2 = 0.5 * (1.0 - smoothstep(0.0, ${PANO.seam.toFixed(2)}, e2 - e1)) * (1.0 - smoothstep(1.0, 1.02, e2));
  float mx = uPanoMix[b1];
  vec3 acc = vec3(0.0);
  for (int k = 0; k < 4; k++) {
    bool second = (k & 1) == 1, prev = k >= 2;
    float wk = (second ? w2 : 1.0 - w2) * (prev ? 1.0 - mx : mx);
    if (wk < 0.002) continue;
    int i = second ? b2 : b1;
    vec2 uv = panoUV(i, panoRay(prev ? uPanoEyePrev[i] : uPanoEye[i], d0));
    acc += wk * (prev ? textureLod(uPanoPrev, uv, 0.0).rgb : textureLod(uPano, uv, 0.0).rgb);
  }
  if (uDebug > 0.5) {
    vec3 T[6] = vec3[6](vec3(1.0, 0.3, 0.3), vec3(0.3, 1.0, 0.3), vec3(0.3, 0.3, 1.0), vec3(1.0, 1.0, 0.3), vec3(1.0, 0.3, 1.0), vec3(0.3, 1.0, 1.0));
    acc = mix(acc, T[b1] * (1.0 - w2) + T[b2] * w2, 0.45);
  }
  outColor = vec4(acc, 1.0);
}`;
const FS_LIN = linearOut(FS);
declareProgram(VS, FS_LIN, null, { late: true });

// The pass, made on GLASS's context. `setFace` is room-renderer.js setPano's twin (glass/outlook.js onPano calls it with
// i 0..5); `draw` fills what the frame left empty with the faces. Nothing is drawn until all six have come.
export function createPanoLayer(gl) {
  let prog = null, U = null, vao = null, pano = null;
  const invVP = new Float32Array(16), toRoom = new Float32Array(16), place = new Float32Array(16);
  // the six faces side by side, RGBA8 as room-renderer.js keeps them (an sRGB texture would decode them darker)
  const atlas = (fw, fh) => texture2D(gl, { w: fw * PANO.faces, h: fh });

  function ensure() {
    if (prog) return;
    prog = layerProgram(gl, VS, FS_LIN, 'pano');
    const n = (s) => gl.getUniformLocation(prog, s);
    U = { invVP: n('uInvVP'), toRoom: n('uToRoom'), front: n('uFront'), right: n('uRight'), lens: n('uPanoLens'), ground: n('uPanoGround'),
      eye: n('uPanoEye'), was: n('uPanoEyePrev'), mix: n('uPanoMix'), pano: n('uPano'), prev: n('uPanoPrev'), debug: n('uDebug') };
    vao = gl.createVertexArray();
  }
  return {
    // face i (0..5) painted: `src` an ImageBitmap or canvas, `lens` its projection scales, `eye` [x, y, z] in the room's
    // frame where it was painted from (null: unknown). As room-renderer.js setPano: only a face from a new spot fades.
    setFace(i, src, lens, eye = null) {
      const fw = src.width, fh = src.height;
      if (!pano || pano.fw !== fw || pano.fh !== fh) {
        if (pano) { gl.deleteTexture(pano.t); gl.deleteTexture(pano.prev); gl.deleteFramebuffer(pano.fb); }
        pano = { t: atlas(fw, fh), prev: atlas(fw, fh), fb: gl.createFramebuffer(), fw, fh, lens, have: 0,
          eyes: new Float32Array(4 * PANO.faces), was: new Float32Array(4 * PANO.faces), at: new Float64Array(PANO.faces), mix: new Float32Array(PANO.faces).fill(1) };
      } else if (eye && pano.eyes[4 * i + 3] > 0.5) {
        const e = pano.eyes, j = 4 * i;
        if (Math.hypot(eye[0] - e[j], eye[1] - e[j + 1], eye[2] - e[j + 2]) > 0.05) {
          const fb0 = gl.getParameter(gl.FRAMEBUFFER_BINDING);
          gl.bindFramebuffer(gl.FRAMEBUFFER, pano.fb);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pano.t, 0);
          gl.bindTexture(gl.TEXTURE_2D, pano.prev);
          gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, i * fw, 0, i * fw, 0, fw, fh);
          gl.bindFramebuffer(gl.FRAMEBUFFER, fb0);
          pano.was.set(e.subarray(j, j + 4), j);
          pano.at[i] = performance.now();
        } else pano.at[i] = 0;
      }
      pano.lens = lens;
      pano.have |= 1 << i;
      pano.eyes.set(eye ? [eye[0], eye[1], eye[2], 1] : [0, 0, 0, 0], 4 * i);
      gl.bindTexture(gl.TEXTURE_2D, pano.t);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, i * fw, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
    },
    ready: () => !!pano && pano.have === (1 << PANO.faces) - 1,
    // `vp` the frame's view-projection (Float32Array, the rooms' own: interiors.js lastVp), `ox`, `oy` the window's
    // origin it's about, `room` the room you're in: { M (room's frame to GLASS tiles), front, right }, `ground` metres
    // down to the street. Drawn at the far plane with LEQUAL, so it fills only what the frame left empty.
    draw(vp, ox, oy, room, ground = 0) {
      if (!this.ready() || !vp || !room || !room.M) return false;
      ensure();
      invert(vp, invVP);
      // the room's placement in the window's frame (interiors.js drawRoom: M less the window's origin), inverted
      place.set(room.M); place[12] -= ox; place[13] -= oy;
      invert(place, toRoom);
      const tNow = performance.now();
      for (let k = 0; k < PANO.faces; k++) pano.mix[k] = pano.at[k] ? Math.min(1, (tNow - pano.at[k]) / PANO.fadeMs) : 1;
      gl.useProgram(prog);
      applyLinOut(gl, prog);
      gl.uniformMatrix4fv(U.invVP, false, invVP);
      gl.uniformMatrix4fv(U.toRoom, false, toRoom);
      gl.uniform3fv(U.front, room.front || [0, 0, 1]);
      gl.uniform3fv(U.right, room.right || [-1, 0, 0]);
      gl.uniform2f(U.lens, pano.lens[0], pano.lens[1]);
      gl.uniform1f(U.ground, ground > 0 ? ground : 0);
      gl.uniform4fv(U.eye, pano.eyes);
      gl.uniform4fv(U.was, pano.was);
      gl.uniform1fv(U.mix, pano.mix);
      gl.uniform1f(U.debug, globalThis.__panoDebug ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, pano.t); gl.uniform1i(U.pano, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, pano.prev); gl.uniform1i(U.prev, 1);
      gl.activeTexture(gl.TEXTURE0);
      // ⚠ THE STATE IT PUTS BACK IS KNOWN, NOT READ (sixty-fps.md, the stalls). Reading the depth mask with getParameter
      // was a round trip to the GPU process every frame, 0.5 to 4 ms of a frame in the Embassy lobby as the GPU's backlog
      // landed on it. Where world.js draws this, after the mass, the depth test, blending and depth writes are all on:
      // `globalThis.__panoCheck = {}` read them back on every frame of a lobby run (474 of 474). It asks again only
      // with the check on, and counts what it found.
      const PC = globalThis.__panoCheck;
      const dt = PC ? gl.isEnabled(gl.DEPTH_TEST) : true, bl = PC ? gl.isEnabled(gl.BLEND) : true, dm = PC ? gl.getParameter(gl.DEPTH_WRITEMASK) : true;
      if (PC) { const k = 'dt' + +dt + ' bl' + +bl + ' dm' + +dm; PC[k] = (PC[k] || 0) + 1; }
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false); gl.disable(gl.BLEND);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      gl.depthMask(dm); if (!dt) gl.disable(gl.DEPTH_TEST); if (bl) gl.enable(gl.BLEND);
      return true;
    },
    dispose() {
      if (pano) { gl.deleteTexture(pano.t); gl.deleteTexture(pano.prev); gl.deleteFramebuffer(pano.fb); pano = null; }
      if (vao) gl.deleteVertexArray(vao);
      if (prog) gl.deleteProgram(prog);
      prog = null;
    },
  };
}
