// THOMAS · KEYED POSES. A person posed by hand on a beat: the Broadcast Studio's pose editor writes it and the
// sequence player plays it, on the TV as in the Studio. Pure data and sums, no renderer: the rig is handed in
// (`rig`: the actor rig's ACTOR_BONES, actorPoseJoints), so this holds for whatever draws the figure.
//
//   beat.pose = { <role>: { base: 'live' | 'still', keys: [{ t, ease, bones: { uarmL: [x, y, z] }, root: [x, y, z] }] } }
//
// `t` is how far through the beat (0..1). `bones` are turns in degrees about the bone's own x, y and z, laid on top
// of what the act's clip has the body doing (actor3d.js: rotations add), so a bone you leave alone keeps moving with
// the clip and one you key is yours. `root` moves the whole body, in metres, in its own frame (x its left, y up, z its
// front). `base: 'still'` holds the clip at its first frame, so the keys are all the motion there is. `ease` is how
// a key goes on to the next: 'smooth' (the default), 'linear' or 'hold'.

export const POSE_FORMAT = 1;
export const EASES = Object.freeze({ smooth: 'Smooth', linear: 'Even', hold: 'Hold, then jump' });

// What each bone is called on the page, and which turns it has. An elbow and a knee are hinges: one turn, about x.
export const POSE_BONES = Object.freeze({
  pelvis: { label: 'Hips' }, spine: { label: 'Small of the back' }, chest: { label: 'Chest' }, neck: { label: 'Neck' }, head: { label: 'Head' },
  uarmL: { label: 'Left shoulder' }, farmL: { label: 'Left elbow', hinge: true }, handL: { label: 'Left wrist' },
  uarmR: { label: 'Right shoulder' }, farmR: { label: 'Right elbow', hinge: true }, handR: { label: 'Right wrist' },
  thighL: { label: 'Left hip' }, shinL: { label: 'Left knee', hinge: true }, footL: { label: 'Left ankle' }, toeL: { label: 'Left toes' },
  thighR: { label: 'Right hip' }, shinR: { label: 'Right knee', hinge: true }, footR: { label: 'Right ankle' }, toeR: { label: 'Right toes' },
});
// How far a joint goes, in degrees of the whole pose (the clip's and the keys' together), per axis: past these the
// editor shows it red. An elbow closes the negative way and a knee the positive (actor3d.js).
export const POSE_LIMITS = Object.freeze({
  farmL: [[-165, 6]], farmR: [[-165, 6]], shinL: [[-6, 160]], shinR: [[-6, 160]],
  neck: [[-60, 60], [-75, 75], [-45, 45]], head: [[-50, 50], [-60, 60], [-40, 40]],
  spine: [[-50, 45], [-45, 45], [-35, 35]], chest: [[-45, 40], [-45, 45], [-30, 30]],
  footL: [[-50, 45], [-30, 30], [-30, 30]], footR: [[-50, 45], [-30, 30], [-30, 30]],
  handL: [[-80, 80], [-60, 60], [-70, 70]], handR: [[-80, 80], [-60, 60], [-70, 70]],
});
// What a dragged joint moves to get where it's dragged: the bones up its chain, and for a hinge only its bend.
export const IK_CHAINS = Object.freeze({
  handL: ['uarmL', 'farmL'], handR: ['uarmR', 'farmR'], farmL: ['uarmL'], farmR: ['uarmR'],
  footL: ['thighL', 'shinL'], footR: ['thighR', 'shinR'], shinL: ['thighL'], shinR: ['thighR'],
  toeL: ['thighL', 'shinL', 'footL'], toeR: ['thighR', 'shinR', 'footR'],
  head: ['neck', 'chest'], neck: ['chest', 'spine'], chest: ['spine'], spine: ['pelvis'],
  uarmL: ['chest', 'spine'], uarmR: ['chest', 'spine'], thighL: ['pelvis'], thighR: ['pelvis'],
});
const DEG = Math.PI / 180;
const ease = (k, how) => (how === 'hold' ? 0 : how === 'linear' ? k : k * k * (3 - 2 * k));
const clean = (n) => Math.round(n * 100) / 100 || 0;

// The keys sorted, and a copy of each one's numbers, so nothing a caller does to the result reaches the beat.
const sorted = (track) => [...(track?.keys || [])].filter((k) => Number.isFinite(+k.t)).sort((a, b) => a.t - b.t);

// The turns and the move at `k` (0..1 through the beat), eased between the keys either side.
export function sampleTrack(track, k) {
  const keys = sorted(track);
  if (!keys.length) return { bones: {}, root: [0, 0, 0] };
  if (keys.length === 1 || k <= keys[0].t) return copyKey(keys[0]);
  const last = keys[keys.length - 1];
  if (k >= last.t) return copyKey(last);
  let i = 0;
  while (i < keys.length - 2 && k >= keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1], u = ease((k - a.t) / Math.max(1e-6, b.t - a.t), a.ease);
  const bones = {};
  for (const name of new Set([...Object.keys(a.bones || {}), ...Object.keys(b.bones || {})])) {
    const A = a.bones?.[name] || [0, 0, 0], Bv = b.bones?.[name] || [0, 0, 0];
    bones[name] = [0, 1, 2].map((j) => (+A[j] || 0) + ((+Bv[j] || 0) - (+A[j] || 0)) * u);
  }
  const ra = a.root || [0, 0, 0], rb = b.root || [0, 0, 0];
  return { bones, root: [0, 1, 2].map((j) => (+ra[j] || 0) + ((+rb[j] || 0) - (+ra[j] || 0)) * u) };
}
const copyKey = (k) => ({ bones: Object.fromEntries(Object.entries(k.bones || {}).map(([n, v]) => [n, [+v[0] || 0, +v[1] || 0, +v[2] || 0]])), root: [0, 1, 2].map((j) => +(k.root || [])[j] || 0) });

// A key at `t` holding `sample` ({ bones, root }): a key already within half a percent of it takes the pose instead.
// Turns of nothing are left out, so a key holds only what was changed.
export function setKey(track, t, sample, how = null) {
  const keys = (track.keys ||= []);
  t = Math.max(0, Math.min(1, Math.round(t * 1000) / 1000));
  let key = keys.find((k) => Math.abs(k.t - t) < 0.005);
  if (!key) { key = { t }; keys.push(key); keys.sort((a, b) => a.t - b.t); }
  const bones = {};
  for (const [n, v] of Object.entries(sample.bones || {})) { const c = v.map(clean); if (c.some((x) => x !== 0)) bones[n] = c; }
  key.bones = bones;
  const root = (sample.root || [0, 0, 0]).map((x) => Math.round(x * 1000) / 1000 || 0);
  if (root.some((x) => x !== 0)) key.root = root; else delete key.root;
  if (how && how !== 'smooth') key.ease = how; else if (how === 'smooth') delete key.ease;
  return key;
}

// Left for right: each L bone's turns go to its R twin and the other way, with the turns about y and z reversed,
// and the body moved the other way across.
export function mirrorSample(s) {
  const twin = (n) => (/L$/.test(n) ? n.slice(0, -1) + 'R' : /R$/.test(n) ? n.slice(0, -1) + 'L' : n);
  const bones = {};
  for (const [n, v] of Object.entries(s.bones || {})) bones[twin(n)] = [v[0], -v[1], -v[2]];
  const r = s.root || [0, 0, 0];
  return { bones, root: [-r[0], r[1], r[2]] };
}

// The clip's pose (`base`: { r, root }, radians, in `rig.bones` order) with the keyed turns and move laid on it.
export function layPose(base, sample, rig) {
  const r = Float64Array.from(base.r), root = base.root.slice();
  for (const [n, v] of Object.entries(sample.bones || {})) {
    const i = rig.bones.indexOf(n);
    if (i < 0) continue;
    for (let j = 0; j < 3; j++) r[i * 3 + j] += (+v[j] || 0) * DEG;
  }
  for (let j = 0; j < 3; j++) root[j] += +(sample.root || [])[j] || 0;
  return { r, root };
}

// The joints of the whole pose past POSE_LIMITS: [{ bone, axis, deg }].
export function limitBreaks(pose, rig) {
  const out = [];
  for (const [n, lim] of Object.entries(POSE_LIMITS)) {
    const i = rig.bones.indexOf(n);
    if (i < 0) continue;
    lim.forEach(([lo, hi], j) => { const d = pose.r[i * 3 + j] / DEG; if (d < lo - 0.5 || d > hi + 0.5) out.push({ bone: n, axis: j, deg: Math.round(d) }); });
  }
  return out;
}

// Drag joint `bone` to `target` (the body's own frame): the turns of the bones up its chain that get it there with
// the least change, by damped least squares on the rig's own joints, so it's right for whatever the rig's turn order
// is. Returns the new sample; the hinges bend only about x.
export function reach(base, sample, bone, target, rig, { iters = 14, step = 12 } = {}) {
  const chain = IK_CHAINS[bone];
  const end = rig.bones.indexOf(bone);
  if (!chain || end < 0) return sample;
  const params = chain.flatMap((n) => (POSE_BONES[n]?.hinge ? [[n, 0]] : [[n, 0], [n, 1], [n, 2]]));
  const s = { bones: Object.fromEntries(Object.entries(sample.bones || {}).map(([n, v]) => [n, v.slice()])), root: (sample.root || [0, 0, 0]).slice() };
  const at = () => rig.joints(layPose(base, s, rig))[end];
  const h = 0.5, lambda = 0.05;
  for (let it = 0; it < iters; it++) {
    const p = at(), e = [target[0] - p[0], target[1] - p[1], target[2] - p[2]];
    if (Math.hypot(...e) < 0.004) break;
    // the Jacobian, a column a turn, by nudging each turn half a degree. It's per radian, so the damping is the
    // same size as J Jᵀ: per degree J Jᵀ is about 1e-4, and the damping swamped every step
    const J = params.map(([n, j]) => {
      const v = (s.bones[n] ||= [0, 0, 0]), was = v[j];
      v[j] = was + h;
      const q = at();
      v[j] = was;
      return [(q[0] - p[0]) / (h * DEG), (q[1] - p[1]) / (h * DEG), (q[2] - p[2]) / (h * DEG)];
    });
    // Δ = Jᵀ (J Jᵀ + λ²I)⁻¹ e, J Jᵀ being 3 by 3
    const M = [0, 1, 2].map((a) => [0, 1, 2].map((b) => J.reduce((sum, c) => sum + c[a] * c[b], 0) + (a === b ? lambda * lambda : 0)));
    const y = solve3(M, e);
    if (!y) break;
    for (let c = 0; c < params.length; c++) {
      const [n, j] = params[c], d = Math.max(-step, Math.min(step, (J[c][0] * y[0] + J[c][1] * y[1] + J[c][2] * y[2]) / DEG));
      s.bones[n][j] += d;
    }
  }
  return s;
}
function solve3(M, b) {
  const [[a, bb, c], [d, e, f], [g, hh, i]] = M;
  const det = a * (e * i - f * hh) - bb * (d * i - f * g) + c * (d * hh - e * g);
  if (Math.abs(det) < 1e-12) return null;
  const inv = [[e * i - f * hh, c * hh - bb * i, bb * f - c * e], [f * g - d * i, a * i - c * g, c * d - a * f], [d * hh - e * g, bb * g - a * hh, a * e - bb * d]];
  return [0, 1, 2].map((r) => (inv[r][0] * b[0] + inv[r][1] * b[1] + inv[r][2] * b[2]) / det);
}

// What's wrong with a beat's poses, as sentences, for checkSequence: a role the sequence hasn't got, a bone the rig
// hasn't got, a key off the beat or a number that isn't one.
export function checkPose(pose, roles = {}, bones = Object.keys(POSE_BONES)) {
  const out = [];
  for (const [role, track] of Object.entries(pose || {})) {
    if (!roles[role]) out.push(`a pose for ${role}, who isn't in it`);
    if (track?.base && !['live', 'still'].includes(track.base)) out.push(`${role}'s pose has base ${track.base}`);
    for (const k of track?.keys || []) {
      if (!(k.t >= 0 && k.t <= 1)) out.push(`${role} has a key at ${k.t}, off the beat`);
      if (k.ease && !EASES[k.ease]) out.push(`${role} has a key easing ${k.ease}`);
      for (const [n, v] of Object.entries(k.bones || {})) {
        if (!bones.includes(n)) out.push(`${role} has a key turning ${n}, which no figure has`);
        else if (!Array.isArray(v) || v.length !== 3 || !v.every((x) => Number.isFinite(+x))) out.push(`${role}'s ${n} isn't three numbers`);
      }
      if (k.root && !(Array.isArray(k.root) && k.root.length === 3 && k.root.every((x) => Number.isFinite(+x) && Math.abs(x) < 5))) out.push(`${role}'s move isn't three numbers under 5 m`);
    }
  }
  return out;
}
