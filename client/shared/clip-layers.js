// THOMAS · CLIP LAYERS. An edit to an animation clip, laid over it: keyed offsets, moved timing marks and smears
// (docs/proposals/clip-lab.md). The Modelshop's Clip Lab writes them, scripts/shapes/bake-actor-clips.mjs bakes
// them, and actor3d.js lays them on its clips as they're registered. Pure data and sums: the rig is handed in.
//
//   { id, rig: 'person', base, loop?, dur?, toon?,
//     layers: [{ name, weight, keys: [{ t, tension?, ease?, bones: { chest: [x, y, z] }, root: [x, y, z], feet: { L: [x, y, z] } }] }],
//     marks:  { load: 0.24, contact: 0.46 },
//     smears: [{ at: 'contact', kind: 'stretch', chain: 'armR', amount: 0.35 }],
//     baseHash }
//
// - `bones` are degrees added to the clip's own turns, `root` metres added to the hips, `feet` metres a planted foot is
//   moved from where the clip has it. A bone nobody keys is the clip's.
// - A key's `t` is the phase of the clip UNDERNEATH, before any mark is moved, so dragging a mark carries the keys with
//   the motion they were made on.
// - `marks` say where the clip's named moments (its base marks: fight-strike.js for an attack) are now, 0 to 1.
// - A smear is on the drawing BEFORE its mark. The contact drawing is where the server's blow lands, and a longer arm
//   there would put the fist past what it hit.
import { POSE_BONES, POSE_LIMITS } from './pose-keys.js';

const DEG = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const vec = (v) => Array.isArray(v) && v.length === 3 && v.every(num);

// ── Curves ─────────────────────────────────────────────────────────────────────────────────────────
// A value through its keys: a cardinal spline, each key's slope scaled by its tension (0 the plain Catmull-Rom, 1 stops
// at the key, below 0 goes through it faster). `ease` 'hold' keeps a key's value until the next, 'linear' goes straight.
// A loop's keys run on round its ends; otherwise it starts and ends at rest.
export function sampleKeys(keys, get, p, loop = false) {
  const n = keys.length;
  if (!n) return 0;
  if (n === 1) return get(keys[0]);
  if (!loop) {
    if (p <= keys[0].t) return get(keys[0]);
    if (p >= keys[n - 1].t) return get(keys[n - 1]);
  }
  // key i, any i: round the loop, its time carried on
  const at = (i) => { const j = ((i % n) + n) % n; return { t: keys[j].t + Math.floor(i / n), v: get(keys[j]), k: keys[j] }; };
  let i = 0;
  if (loop && p < keys[0].t) i = -1;
  else while (i < n - 1 && p >= keys[i + 1].t) i++;
  const a = at(i), b = at(i + 1), h = b.t - a.t;
  if (h < 1e-6) return b.v;
  const u = clamp((p - a.t) / h, 0, 1);
  if (a.k.ease === 'hold') return a.v;
  if (a.k.ease === 'linear') return a.v + (b.v - a.v) * u;
  const slope = (j) => {
    if (!loop && (j <= 0 || j >= n - 1)) return 0;
    const q = at(j - 1), r = at(j), s = at(j + 1), dt = s.t - q.t;
    return dt < 1e-6 ? 0 : (1 - (r.k.tension || 0)) * (s.v - q.v) / dt;
  };
  const m0 = slope(i) * h, m1 = slope(i + 1) * h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a.v + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * b.v + (u3 - u2) * m1;
}

// ── Time ───────────────────────────────────────────────────────────────────────────────────────────
// The phase of the clip underneath for a phase of the edited one: a monotone cubic (Fritsch and Carlson) through each
// moved mark, so the time never runs backwards and its speed doesn't jump at a mark. `inv` is the way back.
export function warpOf(base, marks) {
  const names = Object.keys(marks || {}).filter((k) => num(base?.[k]) && num(marks[k]));
  if (!names.length || names.every((k) => Math.abs(base[k] - marks[k]) < 1e-9)) return null;
  // every mark holds its place, the ones nobody moved included, or moving one would drag the rest
  const pts = [[0, 0], ...Object.keys(base).map((k) => [num(marks[k]) ? marks[k] : base[k], base[k]]).sort((a, b) => a[1] - b[1]), [1, 1]];
  const P = pts.filter((q, i) => i === 0 || q[1] - pts[i - 1][1] > 1e-6);
  const n = P.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / Math.max(1e-6, P[i + 1][0] - P[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  for (let i = 0; i < n; i++) m[i] = Math.min(m[i], 3 * d[Math.max(0, i - 1)], 3 * d[Math.min(n - 2, i)]);
  const to = (p) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    let i = 0;
    while (i < n - 2 && p >= P[i + 1][0]) i++;
    const h = P[i + 1][0] - P[i][0], u = (p - P[i][0]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * P[i][1] + (u3 - 2 * u2 + u) * h * m[i] + (3 * u2 - 2 * u3) * P[i + 1][1] + (u3 - u2) * h * m[i + 1];
  };
  const inv = (q) => {
    if (q <= 0) return 0;
    if (q >= 1) return 1;
    // (a mark comes back exactly, so a contact is still exactly one of the drawings)
    const hit = P.find((r) => Math.abs(r[1] - q) < 1e-12);
    if (hit) return hit[0];
    let a = 0, b = 1;
    for (let i = 0; i < 48; i++) { const c = (a + b) / 2; if (to(c) < q) a = c; else b = c; }
    return (a + b) / 2;
  };
  return { to, inv };
}

// An attack's marks off its row in fight-strike.js: the load, each blow, and where the last one lets go. The main blow
// is `contact`, any others `hit1`, `hit2` in order.
export function marksOfStrike(S) {
  if (!S) return null;
  const main = S.main ?? S.blows.length - 1, out = { load: S.load };
  S.blows.forEach((b, i) => { out[i === main ? 'contact' : 'hit' + (i + 1)] = b.p; });
  out.recover = S.blows[S.blows.length - 1].b;
  return out;
}
// That row with the edit's marks: every time in it moved as the motion under it was.
export function retimeStrike(S, doc) {
  const W = S && warpOf(marksOfStrike(S), doc?.marks);
  return W ? { ...S, load: W.inv(S.load), blows: S.blows.map((b) => ({ ...b, a: W.inv(b.a), p: W.inv(b.p), b: W.inv(b.b) })) } : S;
}

// ── Laying it on ───────────────────────────────────────────────────────────────────────────────────
const liveLayers = (doc) => (doc?.layers || []).filter((l) => (l.weight ?? 1) !== 0 && l.keys?.length);
const FEET = ['L', 'R'];
// The offsets at a phase of the clip underneath: { bones: { name: [x, y, z] degrees }, root, feet: { L, R } }.
export function offsetsAt(doc, p) {
  const out = { bones: {}, root: [0, 0, 0], feet: { L: [0, 0, 0], R: [0, 0, 0] } };
  for (const l of liveLayers(doc)) {
    const w = l.weight ?? 1, ch = (get) => [0, 1, 2].map((j) => w * sampleKeys(l.keys, (k) => +(get(k) || [])[j] || 0, p, !!doc.loop));
    for (const n of new Set(l.keys.flatMap((k) => Object.keys(k.bones || {})))) {
      const v = ch((k) => k.bones?.[n]), o = (out.bones[n] ||= [0, 0, 0]);
      for (let j = 0; j < 3; j++) o[j] += v[j];
    }
    if (l.keys.some((k) => k.root)) ch((k) => k.root).forEach((x, j) => { out.root[j] += x; });
    for (const s of FEET) if (l.keys.some((k) => k.feet?.[s])) ch((k) => k.feet?.[s]).forEach((x, j) => { out.feet[s][j] += x; });
  }
  return out;
}
const LEG = (s) => ['thigh' + s, 'shin' + s, 'foot' + s, 'toe' + s];
// What an edit does to the legs: `hips` whether it moves what they hang from, and the feet it keeps down. A leg keyed
// by its own joints is let go of, since the two would be fighting.
export function legsOf(doc) {
  const keys = liveLayers(doc).flatMap((l) => l.keys), has = (n) => keys.some((k) => k.bones?.[n]);
  return {
    hips: has('pelvis') || keys.some((k) => k.root || k.feet),
    hold: FEET.filter((s) => !LEG(s).some(has)),
    legs: FEET.some((s) => LEG(s).some(has)),
  };
}
// The clip `fn` with the edit on it. `K`: { B (bone name to index), replant(P, base, sides, moves) } from actor3d.js.
// An edit that changes nothing gives `fn` back, so the clip is the clip to the last bit.
export function layClip(fn, doc, baseMarks, K) {
  const W = warpOf(baseMarks, doc?.marks), on = liveLayers(doc).length > 0;
  if (!W && !on) return fn;
  if (!on) return (p) => fn(W.to(p));
  const legs = legsOf(doc);
  return (p) => {
    const q = W ? W.to(p) : p, P = fn(q), O = offsetsAt(doc, q);
    const was = legs.hips && legs.hold.length ? { ...P, r: P.r.slice(), root: P.root.slice() } : null;
    // (`gain`: how much of a bone's keys this person takes, for the ordinary walk's arms: actor-gait-style.js)
    for (const [n, v] of Object.entries(O.bones)) { const i = K.B[n] * 3, k = K.gain ? K.gain(n) : 1; for (let j = 0; j < 3; j++) P.r[i + j] += v[j] * DEG * k; }
    for (let j = 0; j < 3; j++) P.root[j] += O.root[j];
    if (was) K.replant(P, was, legs.hold, O.feet);
    return P;
  };
}

// ── Smears ─────────────────────────────────────────────────────────────────────────────────────────
export const SMEAR_CHAINS = Object.freeze({ armL: ['uarmL', 'farmL'], armR: ['uarmR', 'farmR'], legL: ['thighL', 'shinL'], legR: ['thighR', 'shinR'] });
export const SMEAR_KINDS = Object.freeze(['stretch']);
export const SMEAR_MOST = 0.8;
// The smears on the drawing at phase `p`, or null: the one drawing in the `step` (a drawing's length as a share of the
// clip) before the mark. However the drawings fall, exactly one of them is in a window that long.
export function smearsAt(doc, baseMarks, p, step) {
  if (!doc?.smears?.length || !(step > 0)) return null;
  const out = doc.smears.filter((s) => {
    const m = doc.marks?.[s.at] ?? baseMarks?.[s.at];
    return num(m) && p >= m - step - 1e-6 && p < m - 1e-6;
  });
  return out.length ? out : null;
}

// ── Checks ─────────────────────────────────────────────────────────────────────────────────────────
// What's wrong with an edit, in words: an empty list saves. `about`: { exists, walk, marks } of the clip it's on.
const KEYS = new Set(['id', 'rig', 'base', 'loop', 'dur', 'toon', 'layers', 'marks', 'smears', 'baseHash', 'note']);
export function checkClipEdit(doc, about) {
  const out = [], bad = (s) => out.push(s);
  if (!doc || typeof doc !== 'object') return ['not an edit'];
  if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(doc.id || '')) bad('id: letters, digits and _ only');
  for (const k of Object.keys(doc)) if (!KEYS.has(k)) bad(`${k}: nothing reads it`);
  if (doc.rig !== 'person') bad(`rig: ${doc.rig} has no adapter yet`);
  if (doc.base !== doc.id) bad('base: an edit is filed under the clip it changes');
  if (!about?.exists) bad(`base: no clip called ${doc.base}`);
  if (doc.dur !== undefined && !(num(doc.dur) && doc.dur >= 0.2 && doc.dur <= 20)) bad('dur: 0.2 to 20 seconds');
  if (doc.dur !== undefined && about?.walk) bad('dur: a walk\'s time comes from how fast they go');
  if (doc.toon !== undefined && !(num(doc.toon) && doc.toon >= 0 && doc.toon <= 1)) bad('toon: 0 to 1');
  for (const [i, l] of (doc.layers || []).entries()) {
    const L = l.name || `layer ${i + 1}`;
    if (!(num(l.weight ?? 1) && (l.weight ?? 1) >= 0 && (l.weight ?? 1) <= 2)) bad(`${L}: weight is 0 to 2`);
    if (!Array.isArray(l.keys)) { bad(`${L}: no keys`); continue; }
    if (l.keys.length > 64) bad(`${L}: more than 64 keys`);
    let was = -1;
    for (const k of l.keys) {
      if (!(num(k.t) && k.t >= 0 && k.t <= 1)) { bad(`${L}: a key's time is 0 to 1`); continue; }
      if (k.t <= was) bad(`${L}: keys out of order at ${k.t}`);
      if (doc.loop && k.t >= 1) bad(`${L}: a loop's end is its start, so no key at 1`);
      was = k.t;
      if (k.tension !== undefined && !(num(k.tension) && Math.abs(k.tension) <= 1)) bad(`${L}: tension is -1 to 1`);
      if (k.ease !== undefined && !['linear', 'hold'].includes(k.ease)) bad(`${L}: ease ${k.ease}`);
      for (const [n, v] of Object.entries(k.bones || {})) {
        if (!POSE_BONES[n]) bad(`${L}: no bone called ${n}`);
        else if (!vec(v) || v.some((x) => Math.abs(x) > 180)) bad(`${L}: ${n} takes three turns of up to 180`);
        else if (POSE_BONES[n].hinge && (v[1] || v[2])) bad(`${L}: ${POSE_BONES[n].label} only bends`);
      }
      if (k.root !== undefined && !(vec(k.root) && k.root.every((x) => Math.abs(x) <= 1.5))) bad(`${L}: root is three metres values within 1.5`);
      for (const [s, v] of Object.entries(k.feet || {})) if (!FEET.includes(s) || !vec(v) || v.some((x) => Math.abs(x) > 1)) bad(`${L}: feet are L and R, within a metre`);
    }
  }
  // a walk's travel is worked out from its planted foot, so its hips and legs are the gait's
  if (about?.walk) { const g = legsOf(doc); if (g.hips || g.legs) bad('a walk takes an edit from the waist up: its hips and legs carry it along the ground'); }
  if (doc.marks) {
    const B = about?.marks || {}, all = Object.keys(B).sort((a, b) => B[a] - B[b]);
    let was = 0;
    for (const k of Object.keys(doc.marks)) if (!num(B[k])) bad(`marks: this clip has no ${k}`);
    for (const k of all) { const v = doc.marks[k] ?? B[k]; if (!num(v) || v < was + 0.01 || v > 0.99) bad(`marks: ${k} has to come after the one before it`); was = v; }
  }
  for (const s of doc.smears || []) {
    if (!SMEAR_KINDS.includes(s.kind)) bad(`smears: ${s.kind} isn't built`);
    if (!SMEAR_CHAINS[s.chain]) bad(`smears: no chain called ${s.chain}`);
    if (!(num(s.amount) && s.amount > 0 && s.amount <= SMEAR_MOST)) bad(`smears: amount is up to ${SMEAR_MOST}`);
    if (!num(about?.marks?.[s.at])) bad(`smears: this clip has no ${s.at} to be on`);
  }
  return out;
}
// The joints an edit puts past what a body does, that the clip didn't already: [{ bone, axis, deg, p }], a sample a
// 48th. `poseOf(p)` the edited pose, `baseOf(p)` the clip's at the same moment.
export function editBreaks(poseOf, baseOf, B) {
  const worst = new Map();
  for (let i = 0; i < 48; i++) {
    const p = i / 48, P = poseOf(p), Q = baseOf(p);
    for (const [n, lim] of Object.entries(POSE_LIMITS)) lim.forEach(([lo, hi], j) => {
      const a = P.r[B[n] * 3 + j] / DEG, b = Q.r[B[n] * 3 + j] / DEG;
      const over = Math.max(lo - a, a - hi), had = Math.max(0, lo - b, b - hi);
      if (over > had + 1 && over > (worst.get(n + j)?.over || 0)) worst.set(n + j, { bone: n, axis: j, deg: Math.round(a), p, over });
    });
  }
  return [...worst.values()];
}

// A clip's fingerprint, so an edit can say the code under it has changed since.
export function clipHash(fn) {
  let h = 2166136261;
  for (let i = 0; i < 16; i++) {
    const P = fn(i / 16);
    for (const x of [...P.r, ...P.root]) { h ^= Math.round(x * 500) & 0xffff; h = Math.imul(h, 16777619); }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// The file, as every one is written: a key a line, so a save is a diff of what changed.
const r3 = (v) => Math.round(v * 1000) / 1000 || 0;
const line = (v) => JSON.stringify(v, (k, x) => (typeof x === 'number' ? r3(x) : x)).replace(/([,:])(?=\S)/g, '$1 ').replace(/([{])(?=\S)/g, '$1 ').replace(/(\S)(})/g, '$1 $2');
export function formatClipEdit(doc) {
  const head = [];
  for (const k of ['id', 'rig', 'base', 'note', 'loop', 'dur', 'toon', 'baseHash']) if (doc[k] !== undefined && doc[k] !== '' && doc[k] !== false) head.push(`  ${JSON.stringify(k)}: ${JSON.stringify(typeof doc[k] === 'number' ? r3(doc[k]) : doc[k])}`);
  const layers = (doc.layers || []).filter((l) => l.keys?.length).map((l) => `    { "name": ${JSON.stringify(l.name || 'layer')}, "weight": ${r3(l.weight ?? 1)}, "keys": [\n${l.keys.map((k) => '      ' + JSON.stringify(tidyKey(k))).join(',\n')}\n    ] }`);
  if (layers.length) head.push(`  "layers": [\n${layers.join(',\n')}\n  ]`);
  if (doc.marks && Object.keys(doc.marks).length) head.push(`  "marks": ${JSON.stringify(Object.fromEntries(Object.entries(doc.marks).map(([k, v]) => [k, r3(v)])))}`);
  if (doc.smears?.length) head.push(`  "smears": [\n${doc.smears.map((s) => '    ' + JSON.stringify({ at: s.at, kind: s.kind, chain: s.chain, amount: r3(s.amount) })).join(',\n')}\n  ]`);
  return `{\n${head.join(',\n')}\n}\n`;
}
// a key with nothing in it that says nothing: rounded, and offsets of zero left out unless the key is what brings a
// bone back to the clip (a bone some other key turns reads a missing one as zero anyway)
function tidyKey(k) {
  const out = { t: r3(k.t) }, set = (o, n, v) => { const q = v.map(r3); if (q.some((x) => x)) o[n] = q; };
  if (k.tension) out.tension = r3(k.tension);
  if (k.ease) out.ease = k.ease;
  const bones = {}, feet = {};
  for (const [n, v] of Object.entries(k.bones || {})) set(bones, n, v);
  for (const [n, v] of Object.entries(k.feet || {})) set(feet, n, v);
  if (Object.keys(bones).length) out.bones = bones;
  if (k.root) set(out, 'root', k.root);
  if (Object.keys(feet).length) out.feet = feet;
  return out;
}
