// GLASS · THE LIGHT A PERSON STANDS IN, AND THE SHADOW THEY THROW, in a room walked in GLASS.
//
// Until 2026-12-24 the people in a room were lit from a plain copy of its lamps (where each hangs and how strong),
// their key light was always the room's first lamp, and nothing put them on the floor. So somebody under a red sign
// was lit as somebody in a kitchen, walking across a room never moved their shadow side, and everybody floated.
// gl/interiors.js now hands them the room's own light (its lamps with their colours, its dimmer, its day through the
// panes), and this file works out the two things that are each person's own:
//
//   · THEIR KEY LIGHT (keyLight): where the light on them comes from, as one point. It's the lamps' and panes'
//     places averaged by how much each lights the person, the strongest counting for most, so it moves smoothly as
//     they cross the room and never jumps from one lamp to the next. gl/figure-hd.js takes it as `uKeyP`.
//   · THEIR SHADOW ON THE FLOOR (createFigShadows): the person's own skinned body flattened onto the floor along
//     the key's direction, as a hard comic shadow, darker the more of their light the key is.
//
// ⚠ THE SHADOW IS PARALLEL, NOT FROM THE LAMP'S POINT. A ceiling lamp 60 cm over a head, taken as a point, throws
// that head three times its size. The direction is the key's, and never lower than `elev` over the floor, so a
// shadow is about the person's own size and stays near their feet.
// ⚠ NOTHING HERE IS ADDED TO THE ROOM'S OR THE FIGURE'S FRAGMENT SHADERS. Both are near what Direct3D will compile
// (docs/proposals/hd-figure.md). The shadow is the figure's depth-only program drawn into a small map of the floor,
// then one quad multiplied over the floor before the people are drawn.
import { layerProgramAsync } from './programs.js';
import { texture2D } from './core/texture.js';
import { HOUSE } from './house-style.js';
import { LIN } from './colour.js';

// `on` people take the room's own light (0: the plain list freelook-view.js sends, as before 2026-12-24);
// `key` each person's key worked out where they stand (0: the room's first lamp); `sharp` how far the strongest
// light wins it (1 an even average, higher nearer the strongest alone); `day` how much of the day through the room's
// panes reaches the people where the room's own panes are off (gl/interiors.js peopleDay, INTERIOR_LIGHT.wins; with
// them on, the people take the room's strength): at noon a metre from a window it's about half a ceiling lamp's
// worth, so by day the window can be their key and at night the lamp is;
// `shadow` their shadow on the floor, 0 to 1 its strength; `dark` how much of the floor's light a whole shadow takes,
// in linear light (the frame is tone-mapped after, so 0.8 comes out about half as bright, and 0.6 hardly showed);
// `tint` how far it leans to the house's painted shade; `elev` the lowest the light may stand over the floor,
// degrees; `size` the map's texels a side; `pad` metres round a person in it; `lift` metres the shadow lies over
// the floor (over a rug's pile; the people are drawn after it, so it never covers a shoe); `max` people that cast,
// nearest the eye first.
export const FIG_LIGHT = { on: 1, key: 1, sharp: 3, day: 0.25, shadow: 1, dark: 0.8, tint: 0.5, elev: 52, size: 1024, pad: 0.9, lift: 0.02, max: 12 };
globalThis.__figLight = FIG_LIGHT;
// what the last frame did, for a console: who cast, how many shadows went down, and why none did
// ('quad' its program is still linking, 'depth' the figure's depth program is, 'none' nobody cast)
export const FIG_LIGHT_STATS = { cast: 0, drawn: 0, floors: 0, why: '' };
globalThis.__figLightStats = FIG_LIGHT_STATS;

// gl/room-light-uniforms.js gives a lamp this much over its `k`, and an untinted lamp this colour
const LAMP_GAIN = 1 + 1.1 * 2.5 * 2.5, WARM = [1, 0.92, 0.8];
// The pelvis's place among the bones (figure.js FIGURE_BONE.pelvis). Not imported: gl/interiors.js loads this file
// with GLASS, and the figure's generator is loaded only when somebody's drawn. scripts/shapes/room-figlight.mjs
// holds the two equal.
export const PELVIS = 0;
const lum = (c) => 0.3 * c[0] + 0.55 * c[1] + 0.15 * c[2];
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// About where a posed body's chest is, in the frame its bones are posed in: the pelvis's own transform carried up
// the spine (as gl/street-hd.js inView finds a body's middle). `rows` is the record's 3×4 bones, row-major.
export function chestOf(rows, y = 1.25) {
  if (!rows) return null;
  const o = PELVIS * 12;
  return [rows[o + 1] * y + rows[o + 3], rows[o + 5] * y + rows[o + 7], rows[o + 9] * y + rows[o + 11]];
}

// THE KEY LIGHT ON A POINT. `lamps` [{ p, k, c }] as setRoomLight takes them; `wins` the day's panes
// { n, P, N, K, c } (flat arrays, three floats a pane; `c` the panes' light), or null; `p` the point.
// Each light's weight is what gl/room-light.js roomLight gives a surface square to it there, so the key is the
// light the shader then shades by. Returns { p, sum, top }: the point, all the light there, and the key's own
// share of it (the weighted mean of the weights); or null in the dark.
export function keyLight(lamps, wins, p, sharp = FIG_LIGHT.sharp) {
  let sw = 0, sx = 0, sy = 0, sz = 0, sum = 0, top = 0;
  const add = (q, w) => {
    if (!(w > 1e-5)) return;
    const k = Math.pow(w, sharp);
    sw += k; sx += q[0] * k; sy += q[1] * k; sz += q[2] * k; sum += w; top += w * k;
  };
  for (const q of lamps || []) {
    const k = (q.k ?? 1) * LAMP_GAIN;
    if (!(k > 0) || !q.p) continue;
    const dx = q.p[0] - p[0], dy = q.p[1] - p[1], dz = q.p[2] - p[2], d2 = Math.max(dx * dx + dy * dy + dz * dz, 0.01);
    const shade = 0.35 + 0.65 * sstep(-0.15, 0.35, dy / Math.sqrt(d2));
    add(q.p, lum(q.c || WARM) * shade / (1 + d2 * 1.1) * k);
  }
  if (wins && wins.n > 0 && wins.c) {
    const L = lum(wins.c);
    for (let i = 0; i < wins.n; i++) {
      const o = i * 3, k = wins.K[i];
      if (!(k > 0)) continue;
      const q = [wins.P[o], wins.P[o + 1], wins.P[o + 2]];
      const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], d2 = Math.max(dx * dx + dy * dy + dz * dz, 0.02), d = Math.sqrt(d2);
      // (only into the room: the pane's normal is the way its light goes)
      const out = Math.max(0, -(dx * wins.N[o] + dy * wins.N[o + 1] + dz * wins.N[o + 2]) / d);
      add(q, L * out / (1 + d2 * 0.55) * k);
    }
  }
  if (!(sw > 0)) return null;
  return { p: [sx / sw, sy / sw, sz / sw], sum, top: top / sw };
}

// The way a person's shadow falls: from the key through their chest, unit, y down, never lower over the floor than
// `elev` degrees. Straight under a lamp it's straight down.
export function shadowDir(key, chest, elev = FIG_LIGHT.elev) {
  let hx = chest[0] - key[0], hz = chest[2] - key[2];
  const h = Math.hypot(hx, hz), drop = Math.max(0, key[1] - chest[1]);
  const a = Math.max(elev * Math.PI / 180, Math.atan2(drop, Math.max(h, 1e-6)));
  if (h < 1e-4) return [0, -1, 0];
  hx /= h; hz /= h;
  return [hx * Math.cos(a), -Math.sin(a), hz * Math.cos(a)];
}

// A point flattened onto the floor `y = f` along `d`, then into the map of the floor's box [x0, z0, x1, z1]: x across,
// z up, and every point at the one depth, `1 - 0.98 * s`, so the map holds each shadow's strength `s` and the
// strongest wins where two cross. Column-major, for `uVP`.
export function shadowMatrix(d, f, box, s, out = new Float32Array(16)) {
  const kx = -d[0] / d[1], kz = -d[2] / d[1], a = 2 / (box[2] - box[0]), b = 2 / (box[3] - box[1]);
  out.fill(0);
  out[0] = a; out[4] = a * kx; out[12] = -a * kx * f - a * box[0] - 1;
  out[5] = b * kz; out[9] = b; out[13] = -b * kz * f - b * box[1] - 1;
  out[14] = 2 * (1 - 0.98 * Math.max(0, Math.min(1, s))) - 1;
  out[15] = 1;
  return out;
}

// EVERY PERSON'S KEY, AND WHO CASTS WHAT. Writes each record's `keyP` ([x, y, z, 1], or null in the dark, when
// gl/figure-hd.js falls back to the room's first lamp) and returns the casters: [{ r, d, f, s }], a record, its
// shadow's direction, its floor and its strength. A record casts if it says where its floor is (`floorY`,
// gl/room-people.js roomFigRecs: not a vat's sleeper, who floats), isn't an outline of light and has a key.
export function lightPeople(recs, lamps, wins, amb) {
  const cast = [], A = amb ? lum(amb) : 0.1;
  for (const r of recs) {
    if (!r) continue;
    const c = chestOf(r.rows), K = c && FIG_LIGHT.key ? keyLight(lamps, wins, c) : null;
    r.keyP = K ? [K.p[0], K.p[1], K.p[2], 1] : null;
    if (!K || !FIG_LIGHT.shadow || !Number.isFinite(r.floorY) || r.outline || (r.wake ?? 1) < 0.15) continue;
    // (a weight is what the light adds to a surface square to it, in the all-round light's own units, so the
    // key's share of everything there is how much of the floor's light its shadow takes)
    const s = FIG_LIGHT.shadow * K.top / (K.sum + A);
    if (s > 0.03) cast.push({ r, c, d: shadowDir(K.p, c), f: r.floorY, s });
  }
  return cast;
}

const QUAD_VS = `#version 300 es
layout(location = 0) in vec2 aP;
uniform mat4 uVP;
uniform vec4 uBox;
uniform float uY;
out vec2 vUv;
void main() {
  vUv = aP;
  gl_Position = uVP * vec4(mix(uBox.x, uBox.z, aP.x), uY, mix(uBox.y, uBox.w, aP.y), 1.0);
}`;
// the map's strength read between its texels by hand (a depth texture is NEAREST: gl/shadow.js says why), four
// reads over a texel and a half, so a shadow's edge is a clean line and not a stair
const QUAD_FS = `#version 300 es
precision highp float;
uniform highp sampler2D uMask;
uniform float uTexel;
uniform vec3 uTone;
in vec2 vUv;
out vec4 outColor;
float at(vec2 uv) { return 1.0 - textureLod(uMask, uv, 0.0).r; }
float soft(vec2 uv) {
  vec2 st = uv / uTexel - 0.5, f = fract(st), b = (floor(st) + 0.5) * uTexel;
  return mix(mix(at(b), at(b + vec2(uTexel, 0.0)), f.x), mix(at(b + vec2(0.0, uTexel)), at(b + vec2(uTexel)), f.x), f.y);
}
void main() {
  float t = uTexel * 0.75;
  float s = (soft(vUv + vec2(-t, -t)) + soft(vUv + vec2(t, -t)) + soft(vUv + vec2(-t, t)) + soft(vUv + vec2(t, t))) * 0.25 / 0.98;
  if (s < 0.004) discard;
  outColor = vec4(mix(vec3(1.0), uTone, clamp(s, 0.0, 1.0)), 1.0);
}`;

// The pass. draw(vp, cast, depth, eye, T): `vp` the room's frame to clip, `cast` lightPeople's casters,
// `depth(m, recs)` draws records' depth through a matrix (gl/figure-hd.js depth, by way of gl/street-hd.js
// depthRoom), `eye` in the room's frame, `T` the frame's own target ({ fb, w, h }, gl/context.js frameTarget), so
// the GL isn't asked for it; without one it is. `pull` is the polygon offset the room's floor was drawn with
// ([factor, units]): the shadow takes the same, or it loses to the floor it lies on. Call it with the room drawn and
// its people not yet. It binds its own target for the map and puts the frame's back, with its viewport. Returns how
// many shadows it drew.
export function createFigShadows(gl) {
  const dim = Math.min(FIG_LIGHT.size, gl.getParameter(gl.MAX_TEXTURE_SIZE) || FIG_LIGHT.size);
  const tex = texture2D(gl, { w: dim, h: dim, depth: true });
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.NONE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  const was = gl.getParameter(gl.FRAMEBUFFER_BINDING);
  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, was);
  if (!ok) { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); return null; }
  const P = layerProgramAsync(gl, QUAD_VS, QUAD_FS, 'room figure shadows');
  let loc = null;
  const vao = gl.createVertexArray(), buf = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  const M = new Float32Array(16), tone = new Float32Array(3);
  return {
    draw(vp, cast, depth, eye, T = null, pull = null) {
      const S = FIG_LIGHT_STATS;
      S.cast = cast ? cast.length : 0; S.drawn = 0; S.floors = 0;
      S.why = !cast || !cast.length ? 'none' : !depth ? 'no depth draw' : !P.ready() ? 'quad' : '';
      if (S.why) return 0;
      loc ??= { vp: gl.getUniformLocation(P.p, 'uVP'), box: gl.getUniformLocation(P.p, 'uBox'), y: gl.getUniformLocation(P.p, 'uY'),
        mask: gl.getUniformLocation(P.p, 'uMask'), texel: gl.getUniformLocation(P.p, 'uTexel'), tone: gl.getUniformLocation(P.p, 'uTone') };
      // the nearest few, then by the floor they stand on: a floor is one map and one quad
      const near = eye ? cast.slice().sort((a, b) => Math.hypot(a.c[0] - eye[0], a.c[2] - eye[2]) - Math.hypot(b.c[0] - eye[0], b.c[2] - eye[2])) : cast;
      const floors = new Map();
      for (const q of near.slice(0, FIG_LIGHT.max)) { const k = Math.round(q.f * 50); if (!floors.has(k)) floors.set(k, []); floors.get(k).push(q); }
      const view = T ? [0, 0, T.w, T.h] : gl.getParameter(gl.VIEWPORT), target = T ? T.fb : gl.getParameter(gl.FRAMEBUFFER_BINDING), scissor = gl.isEnabled(gl.SCISSOR_TEST);
      const reach = FIG_LIGHT.pad + 1.9 / Math.tan(FIG_LIGHT.elev * Math.PI / 180);
      // the shade's colour, the darkest it goes; display values where the frame isn't linear light
      const sh = HOUSE.shade, top = Math.max(sh[0], sh[1], sh[2]);
      for (let i = 0; i < 3; i++) { const v = (1 - FIG_LIGHT.dark) * (1 - FIG_LIGHT.tint + FIG_LIGHT.tint * sh[i] / top); tone[i] = LIN.out ? v : Math.pow(v, 1 / 2.2); }
      let n = 0;
      for (const list of floors.values()) {
        let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
        for (const q of list) { x0 = Math.min(x0, q.c[0]); x1 = Math.max(x1, q.c[0]); z0 = Math.min(z0, q.c[2]); z1 = Math.max(z1, q.c[2]); }
        const box = [x0 - reach, z0 - reach, x1 + reach, z1 + reach], f = list[0].f;
        // the map: every caster flattened onto this floor, its strength its depth
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.viewport(0, 0, dim, dim);
        gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
        gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
        let drew = false;
        try { for (const q of list) if (depth(shadowMatrix(q.d, f, box, q.s, M), [q.r])) drew = true; }
        finally { gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(view[0], view[1], view[2], view[3]); if (scissor) gl.enable(gl.SCISSOR_TEST); }
        if (!drew) { S.why = 'depth'; continue; }
        S.floors++;
        // and the floor's quad, multiplied over what's drawn, behind whatever stands on the floor
        gl.useProgram(P.p);
        gl.uniformMatrix4fv(loc.vp, false, vp);
        gl.uniform4f(loc.box, box[0], box[1], box[2], box[3]);
        gl.uniform1f(loc.y, f + FIG_LIGHT.lift);
        gl.uniform1f(loc.texel, 1 / dim);
        gl.uniform3fv(loc.tone, tone);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc.mask, 0);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(false);
        gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE);
        if (pull) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(pull[0], pull[1]); }
        gl.bindVertexArray(vao);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
        gl.bindVertexArray(null);
        if (pull) { gl.polygonOffset(0, 0); gl.disable(gl.POLYGON_OFFSET_FILL); }
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.disable(gl.BLEND); gl.depthMask(true);
        n += list.length;
      }
      S.drawn = n;
      return n;
    },
    dispose() { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); gl.deleteVertexArray(vao); gl.deleteBuffer(buf); if (P.p) gl.deleteProgram(P.p); },
  };
}
