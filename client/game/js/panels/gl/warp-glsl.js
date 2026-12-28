// GLASS · FURNITURE THAT CHANGES (docs/proposals/altered-states.md "The furniture"): on something strong enough, the
// pieces in a room bend, grow, melt, stand on the ceiling, or grow a skin that isn't theirs. This is the GPU's half: which
// shapes and skins there are, the vertex and fragment chunks gl/interiors.js draws a room with, and the uniforms.
// Which piece does what and when is panels/room-warp.js.
//
// ⚠ THE ROOM'S MESH IS NEVER REBUILT FOR IT. A piece isn't a thing of its own in a built room (gl/room-mesh.js puts every
// piece in the same few batches), so every vertex carries its piece's number (gl/room-chunk.js pieceNo), and a row says
// which number to bend and the piece's box, in the room's own metres. So it costs nothing on the CPU, and it works on the
// street's worker, which is only sent the rows.
// ⚠ EVERY PASS THAT DRAWS THE ROOM BENDS IT THE SAME: the room, its ink, its mirror and its depth for the occlusion. One
// that didn't would leave the piece's old outline or its old shadow standing where it was.

export const WARP_MAX = 8;
// the shapes, by the number the shader knows them by. Add one at the END (a row carries the number), with its arm in
// WARP_VS, and scripts/shapes/altered-smoke.mjs holds the two lists together.
export const WARP_SHAPES = Object.freeze(['none', 'breathe', 'melt', 'twist', 'tower', 'flat', 'float', 'jelly', 'lean', 'shy', 'stilts',
  'walk', 'giant', 'toy', 'recede', 'curl', 'spire', 'topheavy', 'mouth', 'thorns', 'sink', 'fold', 'tremble', 'face', 'balloon',
  'blocks', 'crooked', 'slices', 'droop', 'upturned', 'ceiling', 'hop', 'apart', 'long', 'cutout', 'weed']);
export const WARP_SKINS = Object.freeze(['none', 'fur', 'moss', 'flesh', 'mercury', 'space', 'scales', 'eyes', 'bark', 'candy', 'circuit',
  'porcelain', 'embers', 'frost', 'mould', 'ants', 'sketch', 'water', 'gold', 'pixels', 'paisley', 'jelly']);
export const shapeNo = (name) => Math.max(0, WARP_SHAPES.indexOf(name));
export const skinNo = (name) => Math.max(0, WARP_SKINS.indexOf(name));
const S = (name) => { const i = WARP_SHAPES.indexOf(name); if (i < 0) throw new Error('warp-glsl: no shape ' + name); return `k == ${i}`; };
const Q = (name) => { const i = WARP_SKINS.indexOf(name); if (i < 0) throw new Error('warp-glsl: no skin ' + name); return `s == ${i}`; };

// The vertex half. `warpVertex` moves a point and its normal and says which row it was under (-1: none).
// A row: A the piece's spot on the floor (room metres) and which way it faces; B half its width, its height, half its
// depth, and how high a stand-in's box goes; C shape (+64: a stand-in's; +128 times the piece's number, gl/room-chunk.js
// pieceNo), how much of it, its clock and its seed; D skin, how much, its hue, and the ceiling's height.
export const WARP_VS = `
const int WARPS = ${WARP_MAX};
layout(location = 5) in float aOwn;   // whose this vertex is (gl/room-chunk.js pieceNo), 0 for the room itself
uniform int uWarpN;
uniform vec4 uWarpA[WARPS]; uniform vec4 uWarpB[WARPS]; uniform vec4 uWarpC[WARPS]; uniform vec4 uWarpD[WARPS];
uniform vec4 uWarpEye;   // the eye in the room's metres; w, whether this is the room's own mesh (0) or the stand-ins' (1)
vec3 warpIn(vec4 A, vec3 p) { float c = cos(A.w), s = sin(A.w); vec3 d = p - A.xyz; return vec3(d.x * c - d.z * s, d.y, d.x * s + d.z * c); }
vec3 warpOut(vec4 A, vec3 q) { float c = cos(A.w), s = sin(A.w); return A.xyz + vec3(q.x * c + q.z * s, q.y, q.z * c - q.x * s); }
vec2 turn2(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(v.x * c - v.y * s, v.x * s + v.y * c); }
vec3 warpHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
// one piece's point q (x across it, y up, z out of its front, metres), 'b' its half sizes and height, 'e' the way to the
// eye along the floor in the same frame, 'n' the point's own normal in the frame
vec3 warpBend(vec3 q, vec3 b, int k, float a, float T, float sd, vec2 e, vec3 n, float cap) {
  float v = q.y / max(b.y, 0.05), u = min(v, 1.0);
  if (${S('breathe')}) { q.xz *= 1.0 + a * 0.17 * sin(T * 1.1 + v * 1.4) * (0.35 + sin(u * 3.14159)); q.y *= 1.0 + a * 0.08 * sin(T * 1.1 + 1.6); }
  else if (${S('melt')}) {
    float c = 0.5 + 0.5 * sin(q.x * 9.0 + sd * 40.0) * sin(q.z * 8.0 + sd * 17.0);
    q.xz *= 1.0 + a * 0.75 * (1.0 - u) * (1.0 - u) + a * 0.10 * sin(q.y * 9.0 + sd * 9.0);
    q.y *= 1.0 - a * (0.42 + 0.36 * c + 0.05 * sin(T * 0.7));
  }
  else if (${S('twist')}) q.xz = turn2(q.xz, a * v * (1.2 + 0.9 * sin(T * 0.4)));
  else if (${S('tower')}) { q.y *= 1.0 + 1.2 * a; q.xz *= 1.0 - 0.45 * a * u; q.x += a * 0.07 * b.y * sin(T * 0.8) * v * v; }
  else if (${S('flat')}) { q.y *= 1.0 - 0.84 * a; q.xz *= 1.0 + 0.20 * a; }
  else if (${S('float')}) {
    q.y -= b.y * 0.5; q.xy = turn2(q.xy, a * 0.16 * sin(T * 0.6 + sd * 6.0)); q.zy = turn2(q.zy, a * 0.13 * sin(T * 0.47));
    q.y += b.y * 0.5 + a * (0.36 + 0.08 * sin(T * 0.9));
  }
  else if (${S('jelly')}) { q.x += a * 0.06 * u * sin(q.y * 7.0 + T * 2.2); q.z += a * 0.05 * u * cos(q.y * 6.0 + T * 1.9); q.y *= 1.0 + a * 0.07 * sin(T * 2.6); q.xz *= 1.0 - a * 0.05 * sin(T * 2.6); }
  else if (${S('lean')}) q.xz += e * a * v * v * min(0.6, 0.12 + 0.35 * b.y) * (1.0 + 0.12 * sin(T * 0.8));
  else if (${S('shy')}) { q *= 1.0 - 0.28 * a; q.xz -= e * a * (0.12 + 0.34 * v * v); }
  else if (${S('stilts')}) { q.y += a * (0.60 + 0.05 * sin(T * 0.7)) * smoothstep(0.0, 0.30, v); q.x += a * 0.05 * sin(T * 0.9) * u; q.xz *= 1.0 - a * 0.25 * (1.0 - smoothstep(0.05, 0.4, v)) ; }
  else if (${S('walk')}) {
    float c = (q.x > 0.0 ? 0.0 : 3.14159) + (q.z > 0.0 ? 0.0 : 1.9), low = 1.0 - smoothstep(0.12, 0.5, v), w = T * 2.3 + c;
    q.z += a * 0.11 * sin(w) * low; q.y += a * (0.08 * max(0.0, cos(w)) * low + 0.02 * sin(T * 4.6) * (1.0 - low));
    q.xz += a * 0.12 * vec2(sin(T * 0.31), sin(T * 0.23 + 1.0));
    q.xz = turn2(q.xz, a * 0.10 * sin(T * 0.37 + 2.0));
  }
  else if (${S('giant')}) q *= 1.0 + 0.6 * a;
  else if (${S('toy')}) q *= 1.0 - 0.74 * a;
  else if (${S('recede')}) { q *= 1.0 - 0.38 * a; q.xz -= e * a * 0.75; }
  else if (${S('curl')}) {
    float R = b.y / (max(a, 0.02) * (1.25 + 0.2 * sin(T * 0.5))), th = q.y / R;
    q = vec3(q.x, (R - q.z) * sin(th), R - (R - q.z) * cos(th));
  }
  else if (${S('spire')}) { q.xz *= 1.0 - a * 0.93 * pow(u, 1.2); q.y *= 1.0 + 0.9 * a; }
  else if (${S('topheavy')}) q.xz *= mix(1.0, 0.40 + 1.15 * smoothstep(0.30, 0.95, v), a);
  else if (${S('mouth')}) {
    float up = smoothstep(0.40, 0.52, v), o = a * (0.55 + 0.45 * sin(T * 0.9));
    vec2 h = vec2(-b.z, b.y * 0.46), m = turn2(q.zy - h, o * 0.8 * up);
    q.zy = h + m; q.y += up * o * 0.05;
  }
  else if (${S('thorns')}) { float h = warpHash(floor(q * 9.0) + sd * 60.0).x; q += n * a * 0.34 * h * h * h * h * h * (0.9 + 0.1 * sin(T * 0.7 + h * 9.0)); }
  else if (${S('sink')}) { q.xz *= 1.0 + 0.9 * a * (1.0 - a); q.y -= a * (b.y + 0.1); if (a > 0.995) q = vec3(0.0, -0.05, 0.0); }
  else if (${S('fold')}) { q.xz = turn2(q.xz, a * a * 4.5 * (1.0 + v)) * (1.0 - a); q.y *= 1.0 - a * a; }
  else if (${S('tremble')}) q += a * 0.013 * sin(T * vec3(17.0, 21.0, 15.0) + vec3(0.0, 1.0, 2.0) + sd * 9.0) * (0.4 + v);
  else if (${S('face')}) q.xz = turn2(q.xz, -a * clamp(atan(e.x, e.y), -2.2, 2.2));
  else if (${S('balloon')}) {
    vec3 c = vec3(0.0, b.y * 0.5, 0.0), d = q - c; float l = max(length(d / vec3(b.x, b.y * 0.5, b.z)), 0.3);
    q = c + d * mix(1.0, 1.08 / l, a * 0.8) * (1.0 + 0.03 * a * sin(T * 1.3)); q.y += a * 0.05;
  }
  else if (${S('blocks')}) q = mix(q, floor(q / 0.13 + 0.5) * 0.13, a);
  else if (${S('crooked')}) { q.x += a * 0.42 * q.y; q.z -= a * 0.18 * q.y; q.y *= 1.0 + a * 0.32 * q.x / max(b.x, 0.1); }
  else if (${S('slices')}) { float i = floor(q.y / 0.11 + 0.01); q.x += a * 0.11 * sin(i * 2.1 + T * 0.6 + sd * 6.0); q.z += a * 0.09 * cos(i * 1.7 + T * 0.5); }
  else if (${S('droop')}) { float g = smoothstep(-0.7, 1.0, (sd < 0.5 ? q.x : -q.x) / max(b.x, 0.1)); q.y *= 1.0 - a * 0.72 * g; q.x += (sd < 0.5 ? 1.0 : -1.0) * a * 0.26 * g * (1.0 - 0.5 * u); }
  else if (${S('upturned')}) { q.y -= b.y * 0.5; q.xy = turn2(q.xy, a * 3.14159); q.y += b.y * 0.5 + sin(a * 3.14159) * b.x * 0.9; }
  else if (${S('ceiling')}) { q.y -= b.y * 0.5; q.xy = turn2(q.xy, a * 3.14159); q.y += mix(b.y * 0.5, max(cap - b.y * 0.5 - 0.02, b.y * 0.5), a); }
  else if (${S('hop')}) { float j = abs(sin(T * 1.7)); q.y = q.y * (1.0 - a * 0.20 * (1.0 - j)) + a * 0.20 * j; q.xz *= 1.0 + a * 0.10 * (1.0 - j); }
  else if (${S('apart')}) { vec3 c = floor(q / 0.24), h = warpHash(c + 40.0 + sd * 50.0) - 0.5; q += a * h * 0.55 * (0.8 + 0.2 * sin(T * 0.8 + h.x * 20.0)); q.y += a * 0.12 * (0.5 + h.y); }
  else if (${S('long')}) { q.x *= 1.0 + 0.7 * a; q.y *= 1.0 - 0.18 * a; q.x += a * 0.05 * sin(q.x * 2.0 + T * 0.7); }
  else if (${S('cutout')}) q.xz -= e * dot(q.xz, e) * 0.95 * a;
  else if (${S('weed')}) q.xz += a * v * v * 0.24 * vec2(sin(T * 0.9 + v * 2.0), cos(T * 0.7 + v * 2.0));
  return q;
}
int warpVertex(inout vec3 P, inout vec3 N) {
  // its first two rows: the room's own by whose it is, a stand-in's by whose box it was built in (they're one mesh)
  int r0 = -1, r1 = -1;
  for (int i = 0; i < WARPS; i++) {
    if (i >= uWarpN) break;
    vec4 B = uWarpB[i];
    int c = int(uWarpC[i].x + 0.5);
    if (((c & 64) != 0) != (uWarpEye.w > 0.5)) continue;
    if ((c & 64) == 0) { if (c >> 7 != int(aOwn + 0.5)) continue; }
    else { vec3 q = warpIn(uWarpA[i], P); if (abs(q.x) > B.x + 0.03 || abs(q.z) > B.z + 0.03 || q.y < -0.01 || q.y > B.w) continue; }
    if (r0 < 0) r0 = i; else if (r1 < 0) r1 = i;
  }
  if (r0 < 0) return -1;
  vec3 o = P, w0 = P, w1 = P, w2 = P;
  bool lit = dot(N, N) > 0.01;
  vec3 t1 = normalize(cross(N, abs(N.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)) + vec3(1e-6)), t2 = cross(N, t1);
  // the point, and two a hair off it along the surface, for the way it faces once it's bent. ONE CALL SITE
  for (int j = 0; j < 6; j++) {
    int h = j / 2, i = j - h * 2 == 0 ? r0 : r1;
    if (h > 0 && !lit) break;
    vec3 p = j - h * 2 == 0 ? (h == 0 ? o : h == 1 ? o + t1 * 0.004 : o + t2 * 0.004) : (h == 0 ? w0 : h == 1 ? w1 : w2);
    if (i >= 0) {
      vec4 A = uWarpA[i], B = uWarpB[i], C = uWarpC[i];
      vec2 e = warpIn(A, uWarpEye.xyz).xz;
      vec3 q = warpBend(warpIn(A, p), B.xyz, int(C.x + 0.5) & 63, C.y, C.z, C.w, e / max(length(e), 0.3), warpIn(vec4(vec3(0.0), A.w), N), uWarpD[i].w - A.y);
      q.y = min(q.y, uWarpD[i].w - A.y - 0.01);   // never up through the ceiling
      p = warpOut(A, q);
    }
    if (h == 0) w0 = p; else if (h == 1) w1 = p; else w2 = p;
  }
  P = w0;
  if (lit) { vec3 m = cross(w1 - w0, w2 - w0); if (dot(m, m) > 1e-14) N = normalize(m) * length(N); }
  return r0;
}
`;

// The fragment half: what the piece is made of now. 'base' comes in as its own colour and goes out as the skin's, creeping
// over it in patches as 'vWk.y' comes up; 'glow' is light of its own. Wants grainNoise and grainHash (gl/interiors.js) and
// the derivatives' normal of vWq, taken outside any branch by the caller.
export const WARP_FS = `
flat in vec4 vWk;   // the skin, how much of it, its hue, its seed
in vec3 vWq;        // where on the piece this is, as it was built (metres)
uniform float uWarpT;
vec3 warpPal(float x) { return 0.5 + 0.5 * cos(6.28318 * (x - vec3(0.0, 0.33333, 0.66667))); }
vec3 warpSkin(vec3 base, vec3 nq, inout vec3 glow) {
  int s = int(vWk.x + 0.5);
  vec3 p = vWq + vWk.w * 13.0;
  float T = uWarpT, a = grainNoise(p * 5.0), b = grainNoise(p * vec3(21.0, 21.0, 21.0)), c = grainNoise(p * (s == 1 ? vec3(120.0, 14.0, 120.0) : s == 8 ? vec3(42.0, 5.0, 42.0) : vec3(9.0)));
  float k = smoothstep(a - 0.12, a + 0.12, vWk.y * 1.26 - 0.13);
  if (k <= 0.0) return base;
  nq = abs(nq);
  vec2 g = nq.y > nq.x && nq.y > nq.z ? p.xz : (nq.x > nq.z ? p.zy : p.xy);
  float l = dot(base, vec3(0.3, 0.55, 0.15)), hue = vWk.z, vein = 1.0 - abs(2.0 * c - 1.0);
  vec3 o = base, tint = warpPal(hue);
  if (${Q('fur')}) o = mix(vec3(0.05, 0.03, 0.02), mix(vec3(0.55, 0.36, 0.18), tint, 0.45), smoothstep(0.15, 0.95, c)) * (0.7 + 0.5 * a);
  else if (${Q('moss')}) {
    o = mix(vec3(0.03, 0.07, 0.015), vec3(0.16, 0.30, 0.05), b) * (0.65 + 0.7 * a);
    vec2 f = fract(g * 11.0) - 0.5, id = floor(g * 11.0); float h = grainHash(vec3(id, 3.0));
    f -= 0.5 * (vec2(h, fract(h * 7.0)) - 0.5);
    if (h > 0.72) o = mix(o, h > 0.86 ? vec3(0.9, 0.85, 0.8) : tint, 1.0 - smoothstep(0.09, 0.13, length(f) * (1.0 + 0.3 * sin(atan(f.y, f.x) * 5.0))));
  }
  else if (${Q('flesh')}) o = mix(mix(vec3(0.62, 0.22, 0.18), vec3(0.80, 0.42, 0.34), a), vec3(0.28, 0.05, 0.10), smoothstep(0.86, 0.98, vein) * 0.8) * (0.94 + 0.08 * sin(T * 1.6 + p.y * 3.0));
  else if (${Q('mercury')} || ${Q('gold')}) {
    float w = 0.5 + 0.5 * sin((nq.y * 1.4 + a * 1.5 + p.y * 1.1) * 3.0 + T * 0.35);
    vec3 m = s == ${WARP_SKINS.indexOf('gold')} ? vec3(1.0, 0.66, 0.20) : vec3(0.86, 0.92, 1.0);
    o = m * mix(0.13, 0.70, w * w); glow += k * m * 0.45 * smoothstep(0.90, 1.0, w);
  }
  else if (${Q('space')}) {
    // not a picture on it: a hole the shape of it, with the sky's own stars through it wherever you stand
    vec2 h = gl_FragCoord.xy / 3.0, id = floor(h); float st = grainHash(vec3(id, 9.0));
    o = vec3(0.0); glow += k * (vec3(0.010, 0.008, 0.026) + warpPal(hue + 0.25 * a) * 0.16 * smoothstep(0.45, 0.95, a * 0.6 + b * 0.4)
      + vec3(1.0, 0.95, 0.88) * step(0.988, st) * (0.6 + 0.4 * sin(T * (0.6 + st) + st * 900.0)) * (1.0 - smoothstep(0.2, 0.5, length(fract(h) - 0.5))));
  }
  else if (${Q('scales')}) {
    vec2 h = g * vec2(15.0, 19.0); h.x += 0.5 * mod(floor(h.y), 2.0); vec2 f = fract(h) - vec2(0.5, 1.0); float d = length(f * vec2(1.0, 0.9));
    o = mix(warpPal(hue + 0.18 * a + 0.12 * d), vec3(0.02), smoothstep(0.42, 0.62, d)) * (0.35 + 0.5 * (1.0 - d));
  }
  else if (${Q('eyes')}) {
    vec2 h = g * 6.2, id = floor(h), f = fract(h) - 0.5; float r = grainHash(vec3(id, 5.0));
    f -= 0.2 * (vec2(r, fract(r * 9.0)) - 0.5);
    o = base * 0.55;
    if (r > 0.35) {
      float open = 1.0 - pow(max(0.0, sin(T * (0.35 + 0.3 * r) + r * 40.0)), 60.0), lid = abs(f.y) / max(0.24 * open * sqrt(max(0.0, 1.0 - f.x * f.x * 7.5)), 1e-3);
      vec2 e = f - 0.055 * vec2(sin(T * 0.6 + r * 9.0), 0.5 * sin(T * 0.43 + r * 5.0)); float d = length(e);
      vec3 eye = mix(vec3(0.88, 0.85, 0.78), warpPal(hue + r * 0.3) * 0.55, 1.0 - smoothstep(0.125, 0.14, d));
      eye = mix(eye, vec3(0.01), 1.0 - smoothstep(0.055, 0.065, d)); eye += step(length(e - vec2(0.045, 0.05)), 0.022) * 0.9;
      o = mix(eye, base * 0.12, smoothstep(0.86, 1.0, lid)); o = mix(o, base * 0.55, smoothstep(1.1, 1.25, lid));
    }
  }
  else if (${Q('bark')}) o = mix(vec3(0.045, 0.028, 0.018), vec3(0.34, 0.22, 0.13), smoothstep(0.30, 0.75, c)) * (0.7 + 0.6 * b);
  else if (${Q('candy')}) { float w = fract((g.x + g.y) * 4.2 + T * 0.03); o = mix(vec3(0.93, 0.88, 0.84), tint * 0.85, smoothstep(0.47, 0.50, w) * (1.0 - smoothstep(0.97, 1.0, w))); }
  else if (${Q('circuit')}) {
    vec2 h = g * 9.0, id = floor(h), f = abs(fract(h) - 0.5); float r = grainHash(vec3(id, 2.0)), ln = r > 0.5 ? f.x : f.y, al = r > 0.5 ? h.y : h.x;
    float on = 1.0 - smoothstep(0.03, 0.07, ln); o = vec3(0.012, 0.03, 0.022);
    glow += k * mix(vec3(0.05, 0.9, 0.55), tint, 0.4) * (on * (0.10 + 0.9 * pow(0.5 + 0.5 * sin(al * 2.2 - T * 1.7 + r * 20.0), 12.0)) + (1.0 - smoothstep(0.10, 0.13, length(fract(h) - 0.5))) * step(0.8, r) * 0.6);
  }
  else if (${Q('porcelain')}) { float q = smoothstep(0.955, 0.985, vein); o = mix(vec3(0.88, 0.89, 0.90), vec3(0.95, 0.62, 0.18), q); glow += k * q * vec3(0.20, 0.11, 0.02); }
  else if (${Q('embers')}) { float q = smoothstep(0.80, 0.98, vein); o = vec3(0.022, 0.018, 0.016) * (0.6 + b); glow += k * vec3(1.0, 0.30, 0.05) * q * (0.75 + 0.35 * sin(T * 0.9 + a * 9.0)); }
  else if (${Q('frost')}) o = mix(vec3(0.50, 0.68, 0.80), vec3(0.93, 0.97, 1.0), smoothstep(0.35, 0.8, vein)) + step(0.93, b) * 0.4;
  else if (${Q('mould')}) o = mix(mix(base * vec3(0.55, 0.45, 0.28), vec3(0.36, 0.15, 0.05), a), mix(vec3(0.05, 0.07, 0.04), vec3(0.30, 0.36, 0.28), b), smoothstep(0.45, 0.62, c));
  else if (${Q('ants')}) {
    // in columns, each its own way and pace
    vec2 h = g * 15.0; float r = grainHash(vec3(floor(h.y), 1.0, 4.0)); h.x += T * (0.5 + 0.9 * r) * (r > 0.5 ? 1.0 : -1.0) + r * 30.0; h.y += 0.25 * sin(h.x * 0.9);
    vec2 f = fract(h) - 0.5; float q = grainHash(vec3(floor(h), 6.0)); f.y *= 2.1;
    base = max(base, vec3(0.17, 0.125, 0.09));   // (they showed on nothing dark)
    o = q > 0.38 ? mix(vec3(0.012, 0.008, 0.006), base, smoothstep(0.24, 0.34, min(length(f), length(f - vec2(0.24, 0.0)) * 1.5))) : base;
  }
  else if (${Q('sketch')}) {
    float h = abs(fract((g.x + g.y) * 26.0 + b * 0.5) - 0.5), h2 = abs(fract((g.x - g.y) * 26.0 + b * 0.5) - 0.5);
    o = vec3(0.88, 0.85, 0.77) * (1.0 - 0.75 * (1.0 - smoothstep(0.05, 0.12, h)) * smoothstep(0.6, 0.25, l) - 0.75 * (1.0 - smoothstep(0.05, 0.12, h2)) * smoothstep(0.35, 0.1, l + 0.2 * nq.y));
  }
  else if (${Q('water')}) {
    vec2 h = g * 7.0 + vec2(sin(g.y * 9.0 + T * 0.9), cos(g.x * 8.0 - T * 0.7)); float q = pow(1.0 - abs(sin(h.x) * sin(h.y)), 9.0);
    o = vec3(0.02, 0.20, 0.30) * (0.6 + a); glow += k * vec3(0.35, 0.80, 0.90) * q * 0.55;
  }
  else if (${Q('pixels')}) { vec3 h = floor(p * 13.0); float r = grainHash(h); o = warpPal(hue + 0.3 * r + 0.04 * floor(T * 0.7 + r * 9.0)) * (0.35 + 0.6 * floor(r * 4.0) / 3.0); }
  else if (${Q('paisley')}) {
    vec2 h = g * 5.0, id = floor(h), f = fract(h) - 0.5; float r = grainHash(vec3(id, 8.0)), d = length(f + 0.12 * sin(f.yx * 6.0 + r * 9.0 + T * 0.4));
    o = warpPal(hue + 0.55 * floor(d * 9.0 - T * 0.25) / 5.0 + r * 0.2) * (0.35 + 0.4 * smoothstep(0.1, 0.3, abs(fract(d * 9.0 - T * 0.25) - 0.5)));
  }
  else if (${Q('jelly')}) { o = tint * (0.45 + 0.35 * a); glow += k * tint * tint * 0.30 * (0.6 + 0.4 * b); }
  return mix(base, o, k);
}
`;

const IDENT = { A: new Float32Array(WARP_MAX * 4), B: new Float32Array(WARP_MAX * 4), C: new Float32Array(WARP_MAX * 4), D: new Float32Array(WARP_MAX * 4) };
// Put a room's rows (panels/room-warp.js: { n, A, B, C, D, eye, t }) on the program in use; `set` 1 for the stand-ins.
// `loc` finds a uniform by name. With no rows it only says there are none.
export function setWarp(gl, loc, live, set = 0) {
  const n = live ? Math.min(WARP_MAX, live.n | 0) : 0;
  gl.uniform1i(loc('uWarpN'), n);
  if (!n) return 0;
  const put = (k) => { const a = IDENT[k]; a.set(live[k].length > a.length ? live[k].subarray(0, a.length) : live[k]); return a; };
  gl.uniform4fv(loc('uWarpA'), put('A')); gl.uniform4fv(loc('uWarpB'), put('B')); gl.uniform4fv(loc('uWarpC'), put('C')); gl.uniform4fv(loc('uWarpD'), put('D'));
  const e = live.eye || [0, 1.6, 0];
  gl.uniform4f(loc('uWarpEye'), e[0], e[1], e[2], set);
  const t = loc('uWarpT'); if (t) gl.uniform1f(t, live.t || 0);
  return n;
}
