// CLOTH PULLED TIGHT BY A POSE (docs/proposals/hd-figure.md, "Cloth tension"). The folds in gl/figure-hd.js
// clothFolds are cloth bunching where a joint bends; these are the other half, cloth pulled tight:
//   · across the upper back and shoulder blades when an arm reaches forward or the arms cross;
//   · the sleeve over the shoulder when an arm is raised;
//   · trousers or a skirt across the thigh on a long step or a kick;
//   · the crotch and the seat when sitting or crouching;
//   · a closed front pulled at its buttons when the arms go back or the back arches.
// Each is one number a figure, worked out here on the CPU from the posed bones (a record's `rows`), weighted by how
// close the cut fits (`hug` and `ease` in figure.js FIGURE_CUTS), and sent as four uniforms. Nothing per vertex: the
// numbers are the same at every point of a body, so a varying would only cost interpolators. The fragment shader
// picks the one region a point is in and draws the nearest of three strokes through fold(), the colourist's soft
// dark stroke with a lit edge the bending folds use, so it grows by one call and no loop. Tone, not ink, and drawn on
// the base colour before the light, so the shadow stays one flat tone over them.
//
// CLOTH_TENSION.on false (the console, or a test) sends zeros and the shader returns at once; `k` scales every pull.
import { FIG_SLOT, FIG_PIECE, FIGURE_BONE, FIGURE_CUTS, FIGURE_BOTTOMS, TROUSERS } from '../figure.js';

export const CLOTH_TENSION = { on: true, k: 1 };

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
// a bind-space point carried by bone b, in the room (rows: three rows of four a bone, as uBone)
function at(R, b, p) {
  const o = b * 12;
  return [0, 1, 2].map((r) => R[o + r * 4] * p[0] + R[o + r * 4 + 1] * p[1] + R[o + r * 4 + 2] * p[2] + R[o + r * 4 + 3]);
}
// bone b's three bind axes in the room, unit length (a bone may carry a person's height as a uniform scale)
const axes = (R, b) => [0, 1, 2].map((c) => norm([R[b * 12 + c], R[b * 12 + 4 + c], R[b * 12 + 8 + c]]));
// a room direction in a bone's frame: x the figure's left, y up, z forward
const inFrame = (F, v) => norm([dot(F[0], v), dot(F[1], v), dot(F[2], v)]);

// How close a garment sits, 0.45 (a loose coat, an oversized tee) to 1 (a tee or a pair of jeans): a fitted cloth
// shows every pull, a loose one takes up the slack first. `hug` is how much of the body's shape it keeps and `ease`
// how far it stands off; FIGURE_CUTS has both for every top, the bottoms for their legs and skirts.
export const clothFit = (c) => (c ? Math.min(1, Math.max(0.45, 0.35 + 0.9 * (c.hug || 0) + 25 * (0.014 - (c.ease ?? 0.014)))) : 0.45);
// what's worn over the legs: a skirt if the bottoms have one, else the trousers as the cut or the bottoms cut them
function legsFit(key, C) {
  const BT = FIGURE_BOTTOMS[key.bottoms || ''];
  if (!C.legs && BT?.skirt) return clothFit(BT.skirt);
  return clothFit({ ...TROUSERS, ...(C.legs || BT?.legs || {}) });
}
// Where a closed front pulls: [the top button's height, the step down to the next, how many, x], and how hard a
// closure of that kind pulls (a button more than a zip). The heights are the paint's (gl/figure-hd.js: the panel
// buttons, the shirt's placket, the suit's one button, the cassock's row); a coat or jacket with no front painted is
// taken as buttoned down the middle. A shirt pulls at its top four only, the ones over the chest. Kept per cut,
// as the cut never changes under a figure.
const PULLS = new Map();
function pullsOf(cut, C) {
  let v = PULLS.get(cut);
  if (v) return v;
  const f = C.front, long = cut === 'coat' || cut === 'duster';
  v = f === 'buttons' ? (long ? [1.3, 0.12, 4, -0.006, 1] : [1.14, 0.105, 2, -0.006, 1])
    : f === 'shirt' ? [1.415, 0.072, Math.max(0, Math.min(4, Math.floor((1.415 - C.top.hem - 0.02) / 0.072) + 1)), 0.004, 0.55]
    : f === 'suit' || f === 'sportcoat' ? [1.13, 0.1, 1, 0, 1]
    : f === 'cassock' ? [1.4, 0.102, 4, 0.012, 0.7]
    : f === 'zip' ? [1.3, 0.1, 4, 0, 0.5]
    : f === 'vest' ? [1.12, 0.06, 3, 0, 0.8]
    : !f && (cut === 'coat' || cut === 'jacket') ? [1.25, 0.11, 3, 0, 0.8]
    : [0, 0.1, 0, 0, 0];
  PULLS.set(cut, v);
  return v;
}

const BN = FIGURE_BONE;
const OFF = new Float32Array(16);
// The four uniforms (uTens[4]) for one record, as one array of 16:
//   [0] reach L, reach R, raise L, raise R   (the top's: weighted by its fit already)
//   [1] thigh L, thigh R, seat, button pull  (the thighs and seat raw, the pull weighted by its closure)
//   [2] the top button's height, the step, how many buttons, their x
//   [3] the top's fit, the legs' fit, on, 0
export function clothTensionOf(r) {
  const R = r?.rows;
  if (!CLOTH_TENSION.on || !R || R.length < (BN.footR + 1) * 12) return OFF;
  const C = FIGURE_CUTS[r.key?.cut] || FIGURE_CUTS.coat, K = CLOTH_TENSION.k;
  const chest = axes(R, BN.chest), pelvis = axes(R, BN.pelvis), out = new Float32Array(16);
  const fitTop = clothFit(C.top), fitLegs = legsFit(r.key || {}, C);
  const arm = [], fl = [];
  for (const [i, s] of [[0, 1], [1, -1]]) {
    const ua = s > 0 ? BN.uarmL : BN.uarmR, fa = s > 0 ? BN.farmL : BN.farmR, x = s * 0.195;
    // the upper arm and the forearm, shoulder to elbow and elbow to wrist, in the chest's frame
    const sh = at(R, ua, [x, 1.39, -0.01]), el = at(R, ua, [x, 1.1, -0.01]), wr = at(R, fa, [x, 0.85, -0.01]);
    const a = inFrame(chest, sub(el, sh)), f = inFrame(chest, sub(wr, at(R, fa, [x, 1.1, -0.01]))), hand = inFrame(chest, sub(wr, sh));
    const outward = a[0] * s, raise = smooth(1.25, 2.4, Math.acos(Math.max(-1, Math.min(1, -a[1]))));
    // reaching forward (more if it's across the body), or the forearm folded level across the chest with the hand in
    // front of the shoulder (hands clasped behind the back cross too, and pull the front, not the back; hands clasped
    // low in front cross sloping down, and pull nothing)
    const reach = Math.max(smooth(0.25, 0.85, a[2] + 0.5 * Math.max(0, -outward)), 0.7 * smooth(0.4, 0.9, -f[0] * s) * smooth(-0.15, 0.15, hand[2]) * smooth(-0.55, -0.3, f[1]));
    // the arm taken back behind the body (and not up)
    arm[i] = smooth(0.1, 0.45, -a[2]) * (1 - raise);
    out[i] = reach * fitTop * K;
    out[2 + i] = raise * fitTop * K;
    // the thigh swung forward of the pelvis (radians: 0 standing, about 1.5 sat)
    const th = s > 0 ? BN.thighL : BN.thighR, t = inFrame(pelvis, sub(at(R, th, [s * 0.078, 0.49, 0.012]), at(R, th, [s * 0.095, 0.92, 0.005])));
    fl[i] = Math.atan2(t[2], -t[1]);
  }
  // a long step (one thigh well forward of the other: the split peaks at about 0.65 radians in a walk, so a walk pulls
  // about half at each step's end, and as far in a captured run) or a kick (one thigh high with the knee near straight; a sitter's
  // knee is bent, so a seat is never a kick). Standing idles stay under 0.25.
  const knee = r.flex || OFF;
  for (const i of [0, 1]) out[4 + i] = Math.max(smooth(0.36, 0.98, fl[i] - fl[1 - i]), smooth(0.9, 1.5, fl[i]) * (1 - smooth(0.15, 0.45, knee[2 + i]))) * K;
  // both thighs up: sat, and more crouched
  const lo = Math.min(fl[0], fl[1]);
  out[6] = smooth(0.7, 1.35, lo) * (0.8 + 0.2 * smooth(1.6, 2.2, lo)) * K;
  // the front: both arms back (or one well back), or the chest arched back over the pelvis
  const arch = smooth(0.06, 0.3, -inFrame(pelvis, chest[1])[2]);
  const P = pullsOf(r.key?.cut, C);
  out[7] = Math.max(Math.min(arm[0], arm[1]), 0.5 * Math.max(arm[0], arm[1]), arch) * P[4] * (0.6 + 0.4 * fitTop) * K;
  out[8] = P[0]; out[9] = P[1]; out[10] = P[2]; out[11] = P[3];
  out[12] = fitTop; out[13] = fitLegs; out[14] = 1;
  return out;
}

// The fragment shader's half, interpolated into gl/figure-hd.js after clothFolds (which defines fold()). It's called
// once, for the top, the shirt and the trousers. Bind space: x the figure's left, y up, z forward, so a stroke stays
// on the cloth however the body moves. Each region sets where its first stroke runs (a to b, in its own 2-D
// coordinates p) and how the next two step from it (oa, ob); the three are each fainter and finer than the last.
export const CLOTH_TENSION_GLSL = `
uniform vec4 uTens[4];
void clothTension(int s, int piece, vec3 r, inout vec3 base) {
  if (uTens[3].z <= 0.0) return;
  float ax = abs(r.x), k = 0.0, w = 0.011;
  bool L = r.x >= 0.0, legs = s == ${FIG_SLOT.legs}, torso = piece == ${FIG_PIECE.torso};
  vec2 p = vec2(ax, r.y), a = vec2(0.0), b = a, oa = a, ob = a;
  if (!legs && piece == ${FIG_PIECE.sleeve} && r.y > 1.2 && r.y < 1.46) {
    // a raised arm: the sleeve dragged up the arm from the armpit, lines running diagonally over the front of the
    // cap and fanning across the deltoid. p.x is metres round the arm from its front (out positive, in toward the
    // body negative, as clothFolds' elbow), with |z| so the back of the cap takes the same lines
    p = vec2(atan(ax - 0.195, abs(r.z) + 0.01) * 0.045, r.y);
    k = L ? uTens[0].z : uTens[0].w; w = 0.009;
    a = vec2(-0.042, 1.27); b = vec2(0.0, 1.43); oa = vec2(0.005, 0.005); ob = vec2(0.024, -0.015);
  } else if (!legs && torso && r.z < 0.0 && r.y > 1.12 && r.y < 1.44) {
    // reaching or crossed: across the shoulder blade from behind the armpit up toward the spine, the three fanning
    // down the back
    // (broad and a touch heavier: the back is the widest plain of cloth on a body, and usually the darker side)
    k = 1.3 * (L ? uTens[0].x : uTens[0].y); w = 0.016;
    a = vec2(0.165, 1.3); b = vec2(0.03, 1.375); oa = vec2(-0.004, -0.045); ob = vec2(0.008, -0.05);
  } else if (s == ${FIG_SLOT.top} && torso && r.z > 0.0 && r.y > 0.95 && uTens[2].z > 0.5) {
    // the front at its nearest button: pulls out to each side from just beside it, the top one rising a little and
    // the others falling away (mirrored side to side, not up and down, or every button wore a bow tie)
    float i = clamp(floor((uTens[2].x - r.y) / uTens[2].y + 0.5), 0.0, uTens[2].z - 1.0);
    p = vec2(abs(r.x - uTens[2].w), r.y - uTens[2].x + i * uTens[2].y);
    // (the buttons over the chest pull most, the ones at the waist least)
    k = uTens[1].w * (0.35 + 0.5 * smoothstep(1.0, 1.25, uTens[2].x - i * uTens[2].y)); w = 0.006;
    a = vec2(0.011, 0.003); b = vec2(0.07, 0.012); oa = vec2(0.003, -0.004); ob = vec2(-0.008, -0.016);
  } else if (r.y < 0.98 && (legs || (s == ${FIG_SLOT.top} && torso))) {
    bool skirt = !legs || piece == ${FIG_PIECE.skirt};
    // (trousers half again: they're usually the darkest cloth on a person, and a darkened navy hardly shows)
    float kL = uTens[1].x, kR = uTens[1].y, st = uTens[1].z, fit = legs ? (skirt ? 1.0 : 1.5) * uTens[3].y : uTens[3].x;
    if (st > max(kL, kR)) {
      k = st * fit;
      if (r.z < 0.0) {
        // the seat: from the seam out and down across each cheek
        a = vec2(0.012, 0.9); b = vec2(0.145, 0.815); oa = vec2(0.0, -0.032); ob = vec2(0.0, -0.03);
      } else if (skirt) {
        // a skirt over a lap: drawn across from knee to knee
        a = vec2(0.01, 0.86); b = vec2(0.15, 0.83); oa = vec2(0.0, -0.05); ob = vec2(0.0, -0.06);
      } else {
        // the crotch: whiskers from the fork out and up along each groin
        a = vec2(0.016, 0.79); b = vec2(0.12, 0.875); oa = vec2(0.004, -0.02); ob = vec2(0.012, -0.035);
      }
    } else if (skirt) {
      // a skirt on a stride: pulled across the front from the forward knee up to the other hip
      float f = kL >= kR ? 1.0 : -1.0;
      k = max(kL, kR) * fit * step(-0.02, r.z); p = vec2(r.x * f, r.y);
      a = vec2(0.13, 0.58); b = vec2(-0.07, 0.86); oa = vec2(-0.01, 0.06); ob = vec2(0.0, 0.04);
    } else {
      // trousers on a stride or a kick: down the front of the forward thigh from the fork to the outside of the
      // knee, and down the back of the trailing one from under the seat
      k = (r.z > 0.0 ? (L ? kL : kR) : 0.7 * (L ? kR : kL)) * fit;
      a = vec2(0.035, 0.8); b = vec2(0.135, 0.6); oa = vec2(0.012, -0.05); ob = vec2(0.0, -0.06);
    }
  }
  // Three strokes, but one fold(): the stroke this point is nearest, found by where it falls along the first stroke
  // (u) and how many steps across it is from there. In one timing on D3D a loop of three linked in 40 s to HEAD's 32
  // (it unrolls into three copies of fold()), and a loop with a uniform count in 125 s; this one links as HEAD does.
  if (k > 0.02) {
    vec2 ab = b - a;
    float u = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
    vec2 o = mix(oa, ob, u);
    float fi = clamp(floor(dot(p - a - ab * u, o) / max(dot(o, o), 1e-8) + 0.5), 0.0, 2.0);
    fold(p, a + oa * fi, b + ob * fi, w * (1.0 - 0.15 * fi), min(0.6 * k, 0.8) * (1.0 - 0.3 * fi), base);
  }
}
`;
