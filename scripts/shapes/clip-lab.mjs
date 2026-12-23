// CLIP LAB: the edits laid over people's clips (docs/proposals/clip-lab.md, client/shared/clip-layers.js).
//
//   node scripts/shapes/clip-lab.mjs
//
// 1. the baked module is what content/actor_clips/ says, and every edit on file passes its own checks
// 2. no edit bends a joint past what a body does, or slides a foot the clip had planted
// 3. an edit that says nothing is the clip to the last bit, and one taken off leaves it as it was
// 4. a moved mark moves the blow with it: the pose at contact is the clip's own contact
// 5. a smear is on one drawing, the one before the blow, at any frame rate, and never reaches past what's hit
// 6. what an edit mustn't do is refused
// It says, without failing, when the clip under an edit has changed since the edit was made.
import { readFileSync } from 'node:fs';
import { readClipEdits, bakeClipEdits, planClipEdit, ACTOR_CLIP_MODULE } from './bake-actor-clips.mjs';
import { warpOf, offsetsAt, legsOf, editBreaks, clipHash, checkClipEdit, sampleKeys, SMEAR_CHAINS } from '../../client/shared/clip-layers.js';
import { ACTOR_BONES, ACTOR_BONE, actorClipEdit, actorClipInfo, actorPoseAt, actorPoseJoints, actorPoseSkin, actorSmears } from '../../client/game/js/panels/actor3d.js';
import { FIGHT_STEP, STRIKES, contactPh, fightClipMs } from '../../client/game/js/panels/fight-strike.js';
import { FIGURE_BONES } from '../../client/game/js/panels/figure.js';
import { smearBones } from '../../client/game/js/panels/figure-smear.js';

let bad = 0;
const check = (ok, what) => { if (!ok) { bad++; console.log('✗ ' + what); } };
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const farthest = (P, Q) => Math.max(...P.r.map((x, i) => Math.abs(x - Q.r[i])), ...P.root.map((x, i) => Math.abs(x - Q.root[i])));

// ── 1. The files ──
const files = readClipEdits(), bake = bakeClipEdits(files);
for (const e of bake.errors) check(false, e);
check(readFileSync(ACTOR_CLIP_MODULE, 'utf8').replace(/\r\n/g, '\n') === bake.module, 'actor-clip-edits.js is stale: run npm run actor-clips:bake');

// ── 2, 4 and 5, on every edit on file ──
const REST = [];
FIGURE_BONES.forEach(([, p, o], i) => { REST[i] = p < 0 ? o.slice() : [0, 1, 2].map((j) => REST[p][j] + o[j]); });
const put = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
for (const { doc } of files) {
  if (!doc) continue;
  const id = doc.base, I = actorClipInfo(id), W = warpOf(I.marks, doc.marks), under = (p) => I.raw(Math.min(0.9999, W ? W.to(p) : p));
  check(I.edit, `${id}: the edit on file isn't on the clip`);
  if (doc.baseHash && doc.baseHash !== clipHash(I.raw)) console.log(`  note: ${id} has changed under its edit since it was saved. Look it over in the Clip Lab and save it again`);
  for (const b of editBreaks((p) => actorPoseAt(id, p), under, ACTOR_BONE)) check(false, `${id}: ${b.bone} goes to ${b.deg}° at ${b.p.toFixed(2)}`);
  const hold = legsOf(doc).hold;
  let slid = 0;
  for (let i = 0; i < 96; i++) {
    const p = i / 96, A = actorPoseJoints(actorPoseAt(id, p)), B = actorPoseJoints(under(p)), O = offsetsAt(doc, W ? W.to(p) : p);
    for (const s of hold) for (const n of ['foot' + s, 'toe' + s]) slid = Math.max(slid, gap(A[ACTOR_BONE[n]], B[ACTOR_BONE[n]].map((x, j) => x + O.feet[s][j])));
  }
  check(slid < 0.002, `${id}: a planted foot is ${(slid * 1000).toFixed(1)} mm from where the clip has it`);
  if (!I.marks) continue;
  const at = doc.marks?.contact ?? I.marks.contact;
  check(contactPh(id) === at, `${id}: the blow is at ${contactPh(id)} and the contact mark at ${at}`);
  check(Math.abs((W ? W.to(at) : at) - I.marks.contact) < 1e-9, `${id}: the contact mark isn't on the clip's own contact`);
  if (!doc.smears) continue;
  const ms = I.dur * 1000, cms = at * ms;
  for (const fps of [30, 60, 144]) {
    const up = new Map();
    for (let t = 0; t < ms; t += 1000 / fps) { const d = fightClipMs(t, cms, id); if (actorSmears(id, d / ms, FIGHT_STEP.hz)) up.set(d, (up.get(d) || 0) + 1000 / fps); }
    const shown = [...up.values()][0] || 0;
    check(up.size === 1, `${id}: ${up.size} smeared drawings at ${fps} a second, not one`);
    check(shown > 1000 / FIGHT_STEP.hz - 1100 / fps, `${id}: the smear is up ${shown.toFixed(0)} ms at ${fps} a second`);
  }
  check(!actorSmears(id, at, FIGHT_STEP.hz), `${id}: the drawing the blow lands on is smeared`);
  // on that drawing: longer by what it says, and stopped short of what it's thrown at
  const p = at - 1000 / FIGHT_STEP.hz / ms, S = actorPoseSkin(actorPoseAt(id, p));
  for (const s of doc.smears) {
    const [a, b] = SMEAR_CHAINS[s.chain], i = ACTOR_BONE[a], end = FIGURE_BONES.findIndex((x) => x[1] === ACTOR_BONE[b]);
    const len = (M) => gap(put(M[i], REST[i]), put(M[end], REST[end])), plain = len(S), from = put(S[i], REST[i]), way = put(S[end], REST[end]).map((x, j) => (x - from[j]) / plain);
    check(Math.abs(len(smearBones(S.slice(), [s])) / plain - 1 - s.amount) < 0.01, `${id}: ${s.chain} is stretched by ${(len(smearBones(S.slice(), [s])) / plain - 1).toFixed(2)}, not ${s.amount}`);
    for (const d of [0.3, 0.5, 0.6]) check(len(smearBones(S.slice(), [s], from.map((x, j) => x + way[j] * d))) <= Math.max(plain, d) + 1e-6, `${id}: ${s.chain} reaches past a target ${d} m off`);
  }
}

// ── 3. Nothing said, nothing changed ──
for (const id of ['atkSwing', 'idle', 'walk', 'walkMocap']) {
  const I = actorClipInfo(id), filed = I.edit, raw = I.raw;
  actorClipEdit(id, { id, rig: 'person', base: id, layers: [{ name: 'off', weight: 0, keys: [{ t: 0.5, bones: { chest: [0, 40, 0] } }] }] });
  check(actorClipInfo(id).fn === raw, `${id}: a layer at no strength isn't the clip itself`);
  actorClipEdit(id, { id, rig: 'person', base: id, layers: [{ name: 'on', weight: 1, keys: [{ t: 0.5, bones: { chest: [0, 40, 0] } }] }] });
  check(farthest(actorPoseAt(id, 0.5), raw(0.5)) > 0.5, `${id}: an edit doesn't reach the clip`);
  actorClipEdit(id, null);
  check(actorClipInfo(id).fn === raw && actorClipInfo(id).dur === I.dur0, `${id}: taking the edit off doesn't give the clip back`);
  actorClipEdit(id, filed);
}

// ── A mark moved: the blow, its own times and the clip under it all go together; a loop's keys meet at its ends ──
{
  const id = 'atkCross' in STRIKES ? 'atkCross' : 'atkSwing', filed = actorClipInfo(id).edit, was = actorClipInfo(id).marks;
  actorClipEdit(id, { id, rig: 'person', base: id, marks: { contact: was.contact + 0.05 } });
  const b = STRIKES[id].blows, main = b[STRIKES[id].main ?? b.length - 1];
  check(Math.abs(main.p - was.contact - 0.05) < 1e-9 && main.a < main.p && main.p < main.b, `${id}: its blow didn't move with its contact mark`);
  check(farthest(actorPoseAt(id, main.p), actorClipInfo(id).raw(was.contact)) < 1e-6, `${id}: the pose at a moved contact isn't the contact pose`);
  actorClipEdit(id, filed);
  const W = warpOf({ load: 0.3, contact: 0.5, recover: 0.8 }, { load: 0.12, contact: 0.6 });
  let last = -1, back = 0;
  for (let i = 0; i <= 500; i++) { const q = W.to(i / 500); back = Math.max(back, Math.abs(W.inv(q) - i / 500)); check(q > last, `time runs backwards at ${i / 500}`); last = q; }
  check(back < 1e-6, `the way back from a moved mark is ${back} out`);
  const keys = [{ t: 0.1, v: 0 }, { t: 0.4, v: 5 }, { t: 0.8, v: -2 }], v = (p) => sampleKeys(keys, (k) => k.v, p, true);
  check(Math.abs(v(0) - v(1)) < 1e-9 && Math.abs((v(1e-4) - v(0)) - (v(1) - v(1 - 1e-4))) < 1e-5, 'a loop\'s keys jump where it comes round');
}

// ── 6. What's refused ──
{
  const no = (doc, why) => { const base = doc.base || 'atkSwing'; check(checkClipEdit({ id: base, rig: 'person', base, ...doc }, actorClipInfo(base)).length > 0, `${why} was let through`); };
  const keyed = (k) => ({ layers: [{ name: 'x', weight: 1, keys: [{ t: 0.5, ...k }] }] });
  no({ base: 'walk', ...keyed({ root: [0, -0.1, 0] }) }, 'a walk with its hips moved');
  no({ base: 'walk', ...keyed({ bones: { shinL: [10, 0, 0] } }) }, 'a walk with a knee keyed');
  no({ base: 'noSuchClip' }, 'a clip there isn\'t');
  no(keyed({ bones: { tail: [1, 0, 0] } }), 'a bone there isn\'t');
  no(keyed({ bones: { farmL: [0, 20, 0] } }), 'an elbow turned sideways');
  no({ marks: { load: 0.6 } }, 'a load after its contact');
  no({ smears: [{ at: 'contact', kind: 'stretch', chain: 'armR', amount: 2 }] }, 'an arm three times its length');
  no({ base: 'idle', smears: [{ at: 'contact', kind: 'stretch', chain: 'armR', amount: 0.3 }] }, 'a smear with no contact to be on');
  const swing = files.filter((f) => f.doc?.base === 'atkSwing');
  const off = planClipEdit(files, { id: 'atkSwing', rig: 'person', base: 'atkSwing' });
  check(!off.errors.length && off.text === null && !/\batkSwing:/.test(off.module), 'saving an empty edit doesn\'t take it off');
  if (swing.length) check(planClipEdit(files, swing[0].doc).module === bake.module, 'saving an edit as it is changes the library');
}

console.log(bad ? `✗ clip-lab: ${bad} wrong` : `✓ clip-lab: ${files.length} edits on file, their feet down, their blows where they say and each smear on one drawing`);
process.exit(bad ? 1 : 0);
