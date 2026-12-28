// GL CORE · ORDINARY WINDOWS, AS GLSL (RENDER_TUNE.glPane).
//
// The glass of every `windowBay` (a flat's window, a shopfront, a street door), drawn per pixel. It was
// one flat colour by day and another by night; curtain.js did this for the towers and left the rest of
// the city with painted sheets. A pane here reflects the street, and behind it is a room found by a ray
// through the glass (interior mapping): walls, floor, ceiling, and by its kind
//   1 window     a home's walls and furniture, with curtains, a blind or nothing hung at the glass
//   2 shopfront  shelves of goods, a counter, and a window display at the sill
//   3 door       a hall behind the leaves
//   4 eatery     a bar with bottles behind it, tables and stools, lamps hung over them
//   5 empty      a unit to let: the shell of the room
// The frame, the sill, the glazing bars and a door's leaves are still geometry, drawn over it.
//
// ⚠ ONE CALL SITE, AND NO DERIVATIVES INSIDE, for the reasons at the top of curtain.js. It uses that
// file's cwHash, so it's spliced in after it.
//
// ⚠ THE SEED COMES IN ON THE VERTEX (vUV.x, which a pane has no texture to spend it on; gl/context.js
// packs it). Rounding a world position per pixel splits a pane whose corner lands on a rounding edge.
//
// What comes back:
//   alb    what daylight lands on: the dark of the glass, or the curtain hung behind it (display values)
//   tilt   a small lean for the normal
//   emit   the room behind the glass, in display values
//   refl   a multiplier on the glass's reflectance, lower down in the reveal's shade
//   lod    0 up close, 1 where the room has gone to its average

// Metres. SILL and HEAD are how far a home's floor and ceiling lie past the pane's foot and top;
// CLOTH is how far behind the glass a curtain hangs.
export const PANE_UNITS = { HOME_D: 4.2, SHOP_D: 5.5, HALL_D: 3.6, SILL: 0.85, HEAD: 0.35, CLOTH: 0.10, BAY: 3.6 };
// Reflectance face on. Clear double glazing is about 0.08 to 0.15; a tower's coated glass is 0.40 (gl/context.js).
export const PANE_F0 = 0.16;

const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

export function paneGlsl(tileM) {
  const U = PANE_UNITS;
  // (the comments go before the compiler and scripts/gl/shader-size.mjs see it)
  return `
// ── ORDINARY WINDOWS (gl/core/glsl/pane.js) ──
float pnBox(vec2 p, vec2 a, vec2 b, float w) {
  vec2 q = smoothstep(a - w, a + w, p) * (1.0 - smoothstep(b - w, b + w, p));
  return q.x * q.y;
}
void paneAt(float kind, float seed, vec3 n0, vec3 T, vec3 B, vec3 V, vec4 edge, vec3 dX, vec3 dY,
            vec3 glow, float nb, float power,
            out vec3 alb, out vec3 tilt, out vec3 emit, out float refl, out float lod) {
  const float M = ${f(tileM)};
  bool hasEdge = edge.x < 1e5;
  vec2 sz = hasEdge ? (edge.xz + edge.yw) * M : vec2(1.0, 1.4);
  vec2 p = hasEdge ? edge.xz * M : sz * 0.5;
  bool eat = kind > 3.5 && kind < 4.5, bare = kind > 4.5, hall = kind > 2.5 && kind < 3.5, home = kind < 1.5;
  bool shop = !hall && !home;
  // a pixel's size on the glass, in metres
  float px = max(length(vec2(dot(dX, T), dot(dY, T))), length(vec2(dot(dX, B), dot(dY, B)))) * M;
  lod = smoothstep(0.12, 0.45, px);
  // a wide band is several rooms side by side; a shop is one
  float n = home ? max(1.0, floor(sz.x / ${f(U.BAY)} + 0.5)) : 1.0;
  float cw = sz.x / n, ci = clamp(floor(p.x / cw), 0.0, n - 1.0);
  float sd = floor(seed * 4096.0 + 0.5) + ci * 131.0;
  float h1 = cwHash(vec3(sd, 1.0, 5.0)), h2 = cwHash(vec3(sd, 2.0, 5.0)), h3 = cwHash(vec3(sd, 3.0, 5.0));
  float h4 = cwHash(vec3(sd, 4.0, 5.0)), h5 = cwHash(vec3(sd, 5.0, 5.0));
  // ── THE GLASS ── a sheet about a metre across sits a little off true and bows, so a reflection breaks at each.
  vec2 pc = p / max(vec2(0.7), sz / max(vec2(1.0), floor(sz / 1.0 + 0.5)));
  float g1 = cwHash(vec3(floor(pc) + 7.0, sd)), g2 = cwHash(vec3(floor(pc) + 19.0, sd));
  vec2 bow = (fract(pc) - 0.5) * 0.030;
  tilt = (T * ((g1 - 0.5) * 0.030 + bow.x) + B * ((g2 - 0.5) * 0.024 + bow.y)) * (1.0 - lod);
  // The reveal shades the glass near its edges, most under the head.
  float eg = min(min(p.x, sz.x - p.x), p.y), et = sz.y - p.y;
  float rev = mix(0.45, 1.0, smoothstep(0.0, 0.07, eg)) * mix(0.30, 1.0, smoothstep(0.0, 0.16, et));
  rev = mix(rev, 0.9, lod);
  refl = (0.85 + 0.35 * g2) * rev;
  // ── THE LIGHT ── the bay's own night colour says whether the room is lit and how warm.
  float gm = max(glow.r, max(glow.g, glow.b));
  float on = smoothstep(0.34, 0.44, gm) * power;
  vec3 lc = glow / max(gm, 0.05);
  // By day a shop keeps its lights on and most homes don't.
  float dayOn = home ? step(h5, 0.14) * 0.30 : bare ? 0.10 : 0.42;
  float dark = smoothstep(0.12, 0.55, nb);
  float lamp = on * mix(dayOn, 0.80 + 0.35 * h4, dark);
  float skyIn = (1.0 - nb) * 0.20;
  // ── THE ROOM ── x across, y up from its floor, z in.
  float RW = home ? max(cw, 3.2 + h1) : hall ? max(sz.x, 1.9) : sz.x + 0.6;
  float D = home ? ${f(U.HOME_D)} : hall ? ${f(U.HALL_D)} : ${f(U.SHOP_D)};
  float sill = home ? (sz.y > 2.1 ? 0.1 : ${f(U.SILL)}) : hall ? 0.0 : 0.25;
  float RH = sz.y + sill + ${f(U.HEAD)};
  float x0 = (RW - cw) * (home ? h2 : 0.5);
  vec3 o = vec3(p.x - ci * cw + x0, p.y + sill, 0.0);
  vec3 d = vec3(dot(-V, T), dot(-V, B), max(dot(V, n0), 0.05));
  vec3 wallC = h3 < 0.30 ? vec3(0.78, 0.72, 0.60) : h3 < 0.52 ? vec3(0.56, 0.64, 0.58) : h3 < 0.72 ? vec3(0.55, 0.60, 0.70)
    : h3 < 0.88 ? vec3(0.74, 0.54, 0.44) : vec3(0.66, 0.62, 0.66);
  if (eat) wallC = mix(vec3(0.50, 0.30, 0.20), vec3(0.32, 0.38, 0.33), step(0.5, h3)); else if (shop) wallC = vec3(0.72, 0.70, 0.66);
  vec3 room = wallC * 0.55, cloth = vec3(0.0);
  float clothK = 0.0, sheer = 0.0;
  // ⚠ NOT TRACED PAST A PIXEL OR SO, curtain.js's rule: from the air that's nearly every window in the frame.
  if (lod < 0.999) {
    float tx = d.x > 0.0 ? (RW - o.x) / max(d.x, 1e-4) : o.x / max(-d.x, 1e-4);
    float ty = d.y > 0.0 ? (RH - o.y) / max(d.y, 1e-4) : o.y / max(-d.y, 1e-4);
    float tz = D / d.z, t = min(tx, min(ty, tz));
    vec3 h = o + d * t;
    float isC = step(ty, t + 1e-4) * step(0.0, d.y), isF = step(ty, t + 1e-4) * step(d.y, 0.0);
    float isS = step(tx, t + 1e-4) * (1.0 - isC - isF), isB = 1.0 - isC - isF - isS;
    float w = max(px * (1.0 + t / max(d.z, 0.2) * 0.15), 0.004);   // an edge's softness at the wall behind
    float fine = 1.0 - smoothstep(0.05, 0.20, px);
    vec2 q = isS > 0.5 ? vec2(h.z, h.y) : vec2(h.x, h.y);          // where on an upright wall
    vec3 c = wallC * mix(1.0, 0.80, isS);
    c = mix(c, vec3(0.90, 0.88, 0.84), isC);
    c = mix(c, shop ? vec3(0.42, 0.41, 0.40) : vec3(0.40, 0.28, 0.19), isF);
    if (home) {
      // a door or a picture on the back wall, a tall cupboard or a sofa in front of it
      float dx = mix(0.5, RW - 1.4, h4);
      c = mix(c, h5 < 0.5 ? vec3(0.34, 0.25, 0.18) : vec3(0.86, 0.84, 0.78),
        isB * (h5 < 0.5 ? pnBox(q, vec2(dx, -0.1), vec2(dx + 0.85, 2.0), w) : pnBox(q, vec2(dx, 1.25), vec2(dx + 0.9, 1.9), w)));
      float fz = D * (0.45 + 0.3 * h1), ft = fz / d.z;
      vec3 fp = o + d * ft;
      float fx = mix(0.2, max(0.3, RW - 1.8), h1), tall = step(0.62, h2);
      float fk = step(ft, t) * pnBox(fp.xy, vec2(fx, -0.1), vec2(fx + mix(1.7, 0.95, tall), mix(0.85, 1.85, tall)), w);
      c = mix(c, mix(vec3(0.30, 0.20, 0.14), vec3(0.28, 0.33, 0.36), step(0.5, h3)), fk);
    } else if (eat) {
      // the bar across the back with bottles on two shelves behind it, then tables and stools near the window
      vec2 bc = vec2(q.x / 0.13, (q.y - 1.25) / 0.42), bi = floor(bc), bf = fract(bc);
      float b1 = cwHash(vec3(bi, sd + 11.0));
      float bot = isB * step(0.0, bc.y) * step(bc.y, 2.0) * step(abs(bf.x - 0.5), bf.y > 0.5 ? 0.12 : 0.32) * step(bf.y, 0.55 + 0.25 * b1) * step(0.12, b1);
      c = mix(c, mix(vec3(0.30, 0.46, 0.28), mix(vec3(0.62, 0.36, 0.14), vec3(0.70, 0.68, 0.60), step(0.7, b1)), step(0.4, b1)), bot * fine);
      c = mix(c, vec3(0.20, 0.13, 0.09), isB * step(0.92, bf.y) * step(-1.0, bc.y) * step(bc.y, 2.0));
      float kt = D * 0.66 / d.z; vec3 kp = o + d * kt;
      c = mix(c, vec3(0.34, 0.20, 0.12) * (kp.y > 1.02 ? 1.7 : 0.8 + 0.2 * step(0.08, abs(fract(kp.x / 0.6) - 0.5))), step(kt, t) * step(kp.y, 1.10));
      float vt = 1.0 / d.z; vec3 vp = o + d * vt;
      if (vt < t) {
        float u = fract(vp.x / 1.7 + h1) * 1.7;
        float tb = pnBox(vec2(u, vp.y), vec2(0.35, 0.70), vec2(1.05, 0.76), w) + pnBox(vec2(u, vp.y), vec2(0.67, -0.1), vec2(0.73, 0.70), w);
        float st = pnBox(vec2(u, vp.y), vec2(1.18, 0.44), vec2(1.52, 0.50), w) + pnBox(vec2(u, vp.y), vec2(1.32, -0.1), vec2(1.38, 0.44), w);
        c = mix(c, vec3(0.30, 0.20, 0.13), min(1.0, tb + st) * fine);
        // a lamp hung over each table
        vec2 lq = vec2(u - 0.70, vp.y - (RH - 0.95));
        c = mix(c, vec3(0.10), step(abs(lq.x), 0.008 + w * 0.5) * step(0.0, lq.y) * fine);
        c = mix(c, vec3(1.6), 1.0 - smoothstep(0.11 - w, 0.11 + w, length(lq)));
      }
    } else if (bare) {
      // stripped walls, and dust sheets on what was left behind
      c *= 0.72 + 0.10 * step(0.5, fract(q.y / 1.2));
      float kt = D * 0.6 / d.z; vec3 kp = o + d * kt;
      c = mix(c, vec3(0.62, 0.61, 0.57), step(kt, t) * pnBox(kp.xy, vec2(RW * 0.2 + h3, -0.1), vec2(RW * 0.2 + h3 + 1.5, 0.7 + 0.12 * sin(kp.x * 4.0)), w));
    } else if (shop) {
      // Shelves on the back and side walls: boards, and goods between them in the shop's few colours.
      vec2 cell = vec2(q.x / 0.42, q.y / 0.46), id = floor(cell), fc = fract(cell);
      float r1 = cwHash(vec3(id, sd + 11.0)), r2 = cwHash(vec3(id, sd + 23.0));
      vec3 ga = 0.5 + 0.42 * cos(6.2832 * (h1 + vec3(0.0, 0.33, 0.67))), gb = 0.5 + 0.42 * cos(6.2832 * (h2 + vec3(0.0, 0.33, 0.67)));
      vec3 good = r1 < 0.4 ? ga : r1 < 0.72 ? gb : vec3(0.82, 0.78, 0.68);
      float stock = step(0.14, r2) * step(0.10, fc.x) * step(fc.x, 0.90) * step(fc.y, 0.42 + 0.42 * r2) * step(0.10, fc.y);
      vec3 sh = mix(vec3(0.20, 0.17, 0.14), good * 0.85, stock);
      sh = mix(sh, vec3(0.48, 0.42, 0.34), step(fc.y, 0.10));
      sh = mix((ga + gb) * 0.18 + 0.20, sh, fine);
      c = mix(c, sh, (isB + isS * step(0.7, h.z)) * step(q.y, 2.35));
      // the counter, then the display in the window: a low plinth with things stood on it
      float kt = D * 0.55 / d.z; vec3 kp = o + d * kt;
      c = mix(c, vec3(0.36, 0.25, 0.17) * (0.8 + 0.5 * step(0.98, kp.y)), step(kt, t) * pnBox(kp.xy, vec2(RW * 0.15 + h3 * RW * 0.2, -0.1), vec2(RW * 0.6 + h3 * RW * 0.2, 1.05), w));
      float vt = 0.45 / d.z; vec3 vp = o + d * vt;
      if (vt < t && vp.y < 1.15) {
        float vi = floor(vp.x / 0.46), vf = abs(fract(vp.x / 0.46) - 0.5) * 2.0;
        float v1 = cwHash(vec3(vi, sd, 31.0)), v2 = cwHash(vec3(vi, sd, 43.0));
        float top = 0.42 + 0.55 * v1 * (v2 > 0.5 ? 1.0 - 0.75 * vf * vf : 1.0);
        float it = step(0.22, v2) * (1.0 - smoothstep(top - w, top + w, vp.y)) * (1.0 - smoothstep(0.72 - w * 3.0, 0.72 + w * 3.0, vf));
        c = mix(c, (v1 < 0.45 ? ga : v1 < 0.75 ? gb : vec3(0.85, 0.82, 0.74)) * 0.95, it * fine);
        c = mix(c, vec3(0.50, 0.47, 0.42), 1.0 - smoothstep(0.42 - w, 0.42 + w, vp.y));
      }
    } else {
      // a hall: a dado along the walls, and an inner door at the end
      c = mix(c, c * 0.62, (isS + isB) * step(q.y, 1.0));
      c = mix(c, vec3(0.30, 0.22, 0.16), isB * pnBox(q, vec2(RW * 0.5 - 0.42, -0.1), vec2(RW * 0.5 + 0.42, 2.0), w));
    }
    // Lamplight falls off from the middle of the ceiling; a shop is lit by rows of fittings.
    vec3 lp = vec3(RW * 0.5, RH - 0.35, D * 0.45);
    float dl = length(h - lp);
    float fit = shop ? isC * smoothstep(0.34, 0.26, abs(fract(h.z / 1.6) - 0.5)) * step(abs(h.x / RW - 0.5), 0.36) : isC * smoothstep(0.34, 0.22, length(h.xz - lp.xz));
    if (eat) fit = 0.0;
    float fall = eat ? 0.62 : shop ? 0.80 : 1.25 / (1.0 + 0.16 * dl * dl);
    room = c * lc * (lamp * fall) + lc * (fit * lamp * 0.9);
    // daylight reaches in from the window itself, brightest near the glass
    room += c * vec3(0.92, 0.97, 1.05) * (skyIn / (1.0 + 0.35 * h.z * h.z));
    // ── WHAT'S HUNG AT THE GLASS ── a little behind it, so it slides against the frame as you pass.
    if (home) {
      vec2 cp = vec2(p.x - ci * cw, p.y) + d.xy / d.z * ${f(U.CLOTH)};
      float u = cp.x / cw, side = min(u, 1.0 - u);
      vec3 dye = h2 < 0.35 ? vec3(0.72, 0.66, 0.55) : h2 < 0.55 ? vec3(0.50, 0.24, 0.20) : h2 < 0.75 ? vec3(0.28, 0.36, 0.42) : vec3(0.62, 0.60, 0.58);
      if (h1 < 0.62) {
        float open = h1 < 0.10 ? 0.52 : 0.10 + 0.24 * h4;
        clothK = 1.0 - smoothstep(open - w, open + w, side);
        float fold = 0.5 + 0.5 * sin(cp.x * (42.0 + 20.0 * h5) + 2.0 * sin(cp.y * 1.3 + h3 * 9.0));
        cloth = dye * mix(0.82, 0.62 + 0.42 * fold, fine);
        sheer = 0.45;
      } else if (h1 < 0.84) {
        float drop = sz.y * (1.0 - 0.75 * h4 * h4 - 0.08);
        clothK = smoothstep(drop - w, drop + w, cp.y);
        cloth = vec3(0.72, 0.70, 0.64) * mix(0.86, 0.70 + 0.30 * smoothstep(0.1, 0.6, fract(cp.y / 0.07)), fine);
        sheer = 0.60;
      }
    }
  }
  // Past a pixel or so: the room's average, still lit or dark, so a street's lit windows read from far off.
  vec3 far = wallC * (lc * lamp * 0.62 + skyIn * 0.35);
  room = mix(room, far, lod);
  clothK *= 1.0 - lod;
  // Behind cloth the lamp shows as a glow in the cloth's own colour.
  emit = mix(room, cloth * lc * (lamp * sheer), clothK) * mix(0.55, 1.0, rev) * smoothstep(0.05, 0.28, d.z);
  alb = mix(vec3(0.030, 0.034, 0.040), cloth * 0.80, clothK) * rev;
}
`.replace(/^[ \t]*\/\/.*\n/gm, '').replace(/[ \t]*\/\/.*$/gm, '');
}
