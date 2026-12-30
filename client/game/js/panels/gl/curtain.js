// THE CURTAIN, WITH THE CITY IN FRONT OF IT.
//
// The Curtain is the one piece of world geometry that is neither mass nor a light: a translucent
// energy wall, taller than anything in Coldwater, running for tiles at a time. In the 2-D renderer
// it was queued as an ordinary face and the painter's order buried whatever stood in front of it.
//
// ⚠ THAT ORDER IS GONE. With the city's mass on the GPU it is composited BEFORE the 2-D adornments
// and can never paint over one, so the Curtain drew straight across the skyline. The probe that
// hides every other adornment (`decoHidden`) cannot help here and it is worth being precise about
// why: it answers a PER-SURFACE question — is this whole thing behind something — and the Curtain
// needs a PER-PIXEL one, because a building in front hides its lower half while its crown still
// shows above the rooftops. No amount of probing gets there. A depth buffer answers it exactly.
//
// So the wall goes on the GPU beside the mass, depth-TESTED against it and writing no depth of its
// own — the same contract the lights ride in sprites.js, for the same reason: it is something you
// see THROUGH, so it must never hide what is behind it.
//
// Everything the 2-D pass painted is a function of position along the wall (u) and down it (v),
// which is what makes this a faithful port rather than an impression: the four-stop body gradient,
// the ten scan bands sliding down, the five rain streaks and the hot crown line are all rebuilt
// from the same constants, and the pulse is the same `sin(now / 420)`.
import { handCaptureId, handCapture } from './stream-tape.js';
import { viewProjMatrix, mat4f } from './camera.js';
import { makeVertexStream } from './stream.js';
import { declareProgram, layerProgram } from './programs.js';
import { linearOut, applyLinOut } from './colour.js';

// pos3, uv2, alpha1, red1, opt3 (bands, rain, strike rim's end or -1), col3 (a flat quad's colour 0-1, or -1: the field)
const STRIDE = 13;

const VERT = `#version 300 es
in vec3 aPos;
in vec2 aUV;
in float aAlpha;
in float aRed;
in vec3 aOpt;
in vec3 aCol;
uniform mat4 uViewProj;
out vec2 vUV;
out float vAlpha;
out float vRed;
out vec3 vOpt;
out vec3 vCol;
void main() {
  gl_Position = uViewProj * vec4(aPos, 1.0);
  vUV = aUV;
  vAlpha = aAlpha;
  vRed = aRed;
  vOpt = aOpt;
  vCol = aCol;
}`;

// ⚠ THE LINE WIDTHS ARE IN PIXELS AND THE SHADER WORKS IN UV, so every one of them is derived
// through fwidth() rather than as a constant in v. A scan band is one pixel tall on a wall a
// thousand pixels high and on one thirty pixels high, exactly as `ctx.lineWidth = 1` was.
const FRAG = linearOut(`#version 300 es
precision highp float;
in vec2 vUV;
in float vAlpha;
in float vRed;
in vec3 vOpt;   // the bands, the rain streaks and the strike rim's end (0 the A end, 1 the B end, -1 none): 10, 5, -1 on the wall
in vec3 vCol;   // a flat quad's colour (windshield.js litQuad), or -1 for the field
uniform float uTime;
out vec4 outColor;

void main() {
  // A flat quad, added as 'lighter' added it: the colour at the quad's alpha, which it carries as well.
  if (vCol.r >= 0.0) { outColor = vec4(vCol * vAlpha, clamp(vAlpha, 0.0, 1.0)); return; }
  float u = vUV.x, v = vUV.y;                 // 0..1 along the wall, 0 at the crown to 1 at the ground
  float pulse = 0.5 + 0.5 * sin(uTime / 420.0);
  float dv = max(fwidth(v), 1e-5);
  float du = max(fwidth(u), 1e-5);

  // ── the body, as the four gradient stops it was ───────────────────────────
  vec3 c0 = vec3(215.0, 250.0, 255.0) / 255.0; float a0 = 0.50;
  vec3 c1 = vec3(120.0, 225.0, 255.0) / 255.0; float a1 = 0.24 + 0.10 * pulse;
  vec3 c2 = vec3( 70.0, 150.0, 255.0) / 255.0; float a2 = 0.15 + 0.07 * pulse;
  vec3 c3 = vec3(120.0, 110.0, 255.0) / 255.0; float a3 = 0.09 + 0.05 * pulse;
  vec3 rgb; float a;
  if (v < 0.12) {
    float t = v / 0.12;              rgb = mix(c0, c1, t); a = mix(a0, a1, t);
  } else if (v < 0.55) {
    float t = (v - 0.12) / 0.43;     rgb = mix(c1, c2, t); a = mix(a1, a2, t);
  } else {
    float t = (v - 0.55) / 0.45;     rgb = mix(c2, c3, t); a = mix(a2, a3, t);
  }

  // ── ten scan bands sliding down the field ─────────────────────────────────
  // Brighter low, faint high, exactly as the stroke alpha was.
  // (vOpt.x of them: ten on the wall, six at a free end's anchor)
  float band = 0.0, nb = max(vOpt.x, 1.0);
  for (int k = 0; k < 12; k++) {
    if (float(k) >= vOpt.x) break;
    float t = 1.0 - fract(uTime / 1400.0 + float(k) / nb);
    band += (1.0 - smoothstep(0.0, dv, abs(v - t))) * (0.05 + 0.10 * (1.0 - t));
  }

  // ── five vertical rain streaks ────────────────────────────────────────────
  // The 2-D pass placed these across the quad's SCREEN box; in the wall's own frame they sit at
  // the same hash positions along u and slide down v on the same clock.
  float rain = 0.0;
  for (int k = 0; k < 6; k++) {
    if (float(k) >= vOpt.y) break;
    float su = fract(sin(float(k) * 12.9898) * 0.5 + 0.5);
    float y0 = fract(uTime / 900.0 + float(k) * 0.37);
    float d = (v - y0) / 0.16;                                  // 0..1 down the streak
    float along = (d > 0.0 && d < 1.0) ? sin(d * 3.14159) : 0.0;   // the gradient's 0 → .22 → 0
    rain += (1.0 - smoothstep(0.0, du * 1.5, abs(u - su))) * along * 0.22;
  }

  // ── the hot crown line along the very top edge ────────────────────────────
  float crown = (1.0 - smoothstep(0.0, dv * 2.0, v)) * (0.5 + 0.3 * pulse);
  // ── the strike: the rim on the end the field is thrown from (curtainPanel's 'hot') ──
  float strike = vOpt.z < 0.0 ? 0.0 : (1.0 - smoothstep(0.0, du * 1.2, abs(u - vOpt.z))) * (0.55 + 0.35 * pulse);

  vec3 lit = vec3(200.0, 245.0, 255.0) / 255.0;
  vec3 add = rgb * a + lit * band + vec3(190.0, 240.0, 255.0) / 255.0 * rain
           + vec3(225.0, 252.0, 255.0) / 255.0 * crown + vec3(235.0, 253.0, 255.0) / 255.0 * strike;
  float outA = (a + band + rain + crown + strike) * vAlpha;
  // LOCKDOWN (vRed): the same field in alarm red, swelling on the airlock's own clock (0.0063 per
  // ms), so the wall and the lock's lamps flash together. CURTAIN_RED in windshield.js is the 2-D copy.
  if (vRed > 0.5) {
    float swell = 0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 0.0063));
    float lum = dot(add, vec3(0.30, 0.45, 0.25));
    add = vec3(1.0, 0.16, 0.10) * lum * 1.7 * swell + vec3(1.0, 0.55, 0.45) * (crown + strike) * swell;
    outA *= 0.6 + 0.6 * swell;
  }
  // ⚠ ADDITIVE, and the alpha rides along. The 2-D pass drew this with 'lighter' straight onto the
  // finished frame; here it lands in a buffer that is BLITTED source-over, so a wall standing
  // against open sky has to carry its own alpha or it would composite onto nothing and vanish.
  // Same compromise the additive lights already make, and for the same reason.
  outColor = vec4(add * vAlpha, clamp(outA, 0.0, 1.0));
}`, 'outColor');

// The wall's look on its own, for a renderer with its own vertex stage (gl/ballpark.js draws the
// Curtain round the broadcast's city with it): it reads vUV, vAlpha and vRed, and uTime.
export const CURTAIN_FRAG = FRAG;


// A segment is `{ ax, ay, bx, by, h, alpha, red }` — the wall's two ground points in the same
// camera-relative tile frame the lights use, its world-z height, and the fade the world pass
// already computed for it. `z0` lifts its foot off the ground: the field in the South Gate's arch.
export function createCurtainLayer(gl) {
  const CAP = handCaptureId('curtain', gl);
  const prog = layerProgram(gl, VERT, FRAG, 'curtain');

  const loc = {
    pos: gl.getAttribLocation(prog, 'aPos'),
    uv: gl.getAttribLocation(prog, 'aUV'),
    alpha: gl.getAttribLocation(prog, 'aAlpha'),
    red: gl.getAttribLocation(prog, 'aRed'),
    opt: gl.getAttribLocation(prog, 'aOpt'),
    col: gl.getAttribLocation(prog, 'aCol'),
    viewProj: gl.getUniformLocation(prog, 'uViewProj'),
    time: gl.getUniformLocation(prog, 'uTime'),
  };

  const vao = gl.createVertexArray();
  // One stream, set up once: the attribute pointers are recorded into the VAO here and never
  // touched again, and the storage grows by doubling instead of being reallocated every frame.
  // See gl/stream.js.
  const stream = makeVertexStream(gl, vao, STRIDE, [[loc.pos, 3, 0], [loc.uv, 2, 12], [loc.alpha, 1, 20], [loc.red, 1, 24], [loc.opt, 3, 28], [loc.col, 3, 40]], 512);
  let data = new Float32Array(0);
  let count = 0;

  function upload(segs) {
    if (CAP) handCapture(CAP, 'upload', arguments);
    count = segs.length * 6;
    if (data.length < count * STRIDE) data = new Float32Array(Math.max(count * STRIDE, 512));
    let o = 0;
    let r = 0, nb = 10, nr = 5, hot = -1, cr = -1, cg = -1, cb = -1;
    const put = (x, y, z, u, v, a) => {
      data[o] = x; data[o + 1] = y; data[o + 2] = z;
      data[o + 3] = u; data[o + 4] = v; data[o + 5] = a; data[o + 6] = r;
      data[o + 7] = nb; data[o + 8] = nr; data[o + 9] = hot; data[o + 10] = cr; data[o + 11] = cg; data[o + 12] = cb;
      o += STRIDE;
    };
    for (const s of segs) {
      const a = s.alpha == null ? 1 : s.alpha, h = s.h, z0 = s.z0 || 0;
      r = s.red ? 1 : 0;
      // a flat quad (`q`, four [x, y, z] corners in order, `rgb` 0-255): windshield.js litQuad
      if (s.q) {
        const [p0, p1, p2, p3] = s.q;
        r = 0; nb = 0; nr = 0; hot = -1; cr = s.rgb[0] / 255; cg = s.rgb[1] / 255; cb = s.rgb[2] / 255;
        put(p0[0], p0[1], p0[2], 0, 0, a); put(p1[0], p1[1], p1[2], 1, 0, a); put(p2[0], p2[1], p2[2], 1, 1, a);
        put(p0[0], p0[1], p0[2], 0, 0, a); put(p2[0], p2[1], p2[2], 1, 1, a); put(p3[0], p3[1], p3[2], 0, 1, a);
        continue;
      }
      nb = s.bands == null ? 10 : s.bands; nr = s.rain == null ? 5 : s.rain; hot = s.hot == null ? -1 : s.hot ? 1 : 0;
      cr = cg = cb = -1;
      // top-left, top-right, bottom-right / top-left, bottom-right, bottom-left
      put(s.ax, s.ay, h, 0, 0, a); put(s.bx, s.by, h, 1, 0, a); put(s.bx, s.by, z0, 1, 1, a);
      put(s.ax, s.ay, h, 0, 0, a); put(s.bx, s.by, z0, 1, 1, a); put(s.ax, s.ay, z0, 0, 1, a);
    }
    stream.write(data, count * STRIDE);
    return segs.length;
  }

  function draw(cam, H, now) {
    if (CAP) handCapture(CAP, 'draw', arguments);
    if (!count) return 0;
    gl.useProgram(prog); applyLinOut(gl, prog);
    gl.uniformMatrix4fv(loc.viewProj, false, mat4f(viewProjMatrix(cam, H)));
    gl.uniform1f(loc.time, now || 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);          // you see THROUGH it — it must never hide what is behind it
    gl.disable(gl.CULL_FACE);     // the wall is a single plane and is looked at from both sides
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, count);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return count / 6;
  }

  // The hand-over (glass-120.md phase 5 step 5): see gl/sprites.js.
  const hand = () => ({ s: stream.drain(), count });
  function take(h) { stream.play(h.s); count = h.count; }
  return { upload, draw, hand, take, get segments() { return count / 6; } };
}

declareProgram(VERT, FRAG);
