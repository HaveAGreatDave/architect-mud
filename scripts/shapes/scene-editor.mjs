// The Broadcast Studio's scene editor (tools/broadcast-studio/scene.js), driven with no browser: every
// piece in SET_PIECES has a finite box to pick by, a ray through the middle of the picture lands where
// the camera's looking, and the edits (place, move, turn, mirror, take out, dress a beat, strike) write
// what the documents' readers expect, on a set of its own and on a skin. It writes no files: scene.js's
// '/client/...' imports are pointed at the checkout and it's loaded from a data: URL.
//
//   node scripts/shapes/scene-editor.mjs [--verbose]

import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SET_PIECES } from '../../client/game/js/panels/gl/set-mesh.js';
import { resolveSet, checkSequence } from '../../client/shared/sequence.js';
import { dressAt, applyDress } from '../../client/shared/stage-dress.js';
import { sampleTrack, setKey, mirrorSample, layPose, reach, limitBreaks, checkPose } from '../../client/shared/pose-keys.js';
import { ACTOR_BONES, actorPoseAt, actorPoseJoints } from '../../client/game/js/panels/actor3d.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const clientUrl = (f) => readFileSync(join(ROOT, 'tools', 'broadcast-studio', f), 'utf8').replace(/from '\/client\//g, `from '${pathToFileURL(join(ROOT, 'client')).href}/`);
const dataUrl = (text) => `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`;
const src = clientUrl('scene.js').replace(/from '\/scene-pose\.js'/, `from '${dataUrl(clientUrl('scene-pose.js'))}'`);
const { createSceneEditor } = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);

const bad = [];
let checked = 0;
const check = (ok, what) => { checked++; if (!ok) bad.push(what); };

const docs = new Map();
const dir = join(ROOT, 'content', 'media_graphics');
for (const f of readdirSync(dir)) {
  if (!f.endsWith('.json')) continue;
  try { const row = JSON.parse(readFileSync(join(dir, f), 'utf8')); if (['set', 'sequence', 'show'].includes(row.type)) { const d = JSON.parse(row.content); docs.set(d.id, d); } } catch { /* not one of ours */ }
}

// the Studio's side of it, as studio.js gives it
function studio(setId, player = null) {
  const S = { docs: new Map([...docs].map(([k, v]) => [k, structuredClone(v)])), tab: 'set', set: setId, pick: null, dirty: new Set() };
  const rawSet = () => S.docs.get(S.set);
  const setNow = () => resolveSet(rawSet(), (id) => S.docs.get(id));
  const overlay = (shown, ov) => new Proxy({}, { get: (t, k) => { const o = ov(); return k in o ? o[k] : shown[k]; }, set: (t, k, v) => { ov()[k] = v; return true; }, deleteProperty: (t, k) => { delete ov()[k]; return true; }, has: (t, k) => k in shown || k in ov() });
  function editable(kind, id) {
    const raw = rawSet(), view = setNow();
    if (!raw.base) return kind === 'piece' ? raw.pieces?.[id] : kind === 'mark' ? raw.marks?.[id] : raw.cameras?.[id];
    if (kind === 'piece') { const own = raw.pieces || [], nBase = view.pieces.length - own.length; if (id >= nBase) return own[id - nBase]; const vp = view.pieces[id]; return vp?.part ? overlay(vp, () => ((raw.parts ||= {})[vp.part] ||= {})) : null; }
    const coll = kind === 'mark' ? 'marks' : 'cameras', vo = view[coll]?.[id];
    return vo ? overlay(vo, () => ((raw[coll] ||= {})[id] ||= {})) : null;
  }
  let ed = null;
  const nop = () => {};
  ed = createSceneEditor({
    S, h: () => ({}), $: () => null, field: nop, docsOf: (k) => [...S.docs.values()].filter((d) => d.kind === k), editable, rawSet, setNow,
    castFor: () => ({}), dataNow: () => ({}), status: nop, touch: (d) => { S.dirty.add(d.id); ed?.invalidate(); }, player: () => player, refresh: nop, drawPlan: nop, renderInspector: nop,
    checkpoint: nop, commit: nop, commitSoon: nop, dressChanged: nop,
  });
  ed._t.overlay(1600, 900);
  return { S, ed, t: ed._t, rawSet, setNow };
}

// 1. every piece has a box to pick it by, and it's somewhere sane
{
  const { t } = studio('set_tonight');
  const m = t.model();
  check(m && m.entries.length > 5, 'set_tonight: no entries');
  for (const [k, row] of Object.entries(SET_PIECES)) {
    const set = { ...m.dressed, pieces: [{ type: k, ...structuredClone(row.make), at: [1, 3] }] };
    const { t: t2 } = studio('set_tonight');
    void t2;
    const e = createSceneEditorBox(set, k);
    if (!e) { bad.push(`${k}: no box`); continue; }
    if (!e.every(Number.isFinite)) bad.push(`${k}: box isn't finite ${e}`);
    else if (e[3] < e[0] || e[4] < e[1] || e[5] < e[2]) bad.push(`${k}: box inside out ${e}`);
    else if (e[3] - e[0] > 60 || e[4] - e[1] > 30) bad.push(`${k}: box is ${(e[3] - e[0]).toFixed(1)} m across`);
  }
}
// boxes through the editor itself: a set with that one piece on it
function createSceneEditorBox(set, k) {
  const id = `__box_${k}`;
  docs.set(id, { kind: 'set', id, name: id, room: set.room, pieces: set.pieces, marks: {}, cameras: { cam1: { at: [0, 0.6], h: 1.5 } } });
  const { t } = studio(id);
  docs.delete(id);
  return t.model()?.entries[0]?.box || null;
}

// 2. the ray through the middle of the work camera's picture lands on what it's looking at
{
  const { t, ed } = studio('set_tonight');
  ed.E.cam = { target: [0.5, 0, 4], dist: 6, yaw: 0.4, pitch: -0.5, fov: 50 };
  const cam = t.viewCam(), hit = t.onPlane(t.ray(cam, 800, 450), 0);
  check(hit && Math.hypot(hit[0] - 0.5, hit[2] - 4) < 0.01, `the middle ray lands at ${hit} not 0.5, 4`);
  const s = t.project(cam, [0.5, 0, 4]);
  check(s && Math.abs(s[0] - 800) < 0.5 && Math.abs(s[1] - 450) < 0.5, `the target projects to ${s}`);
  // and a point off to the right of the picture is on the screen's right
  const b = t.project(cam, [0.5 - 1, 0, 4]);
  check(b && b[0] > 800, 'room -u is not screen right through a camera looking +v');
  // a piece picked through the middle of its box
  const m = t.model(), e = m.entries.find((x) => x.ref.kind === 'piece' && x.box[3] - x.box[0] < 3);
  const mid = [(e.box[0] + e.box[3]) / 2, (e.box[1] + e.box[4]) / 2, (e.box[2] + e.box[5]) / 2], sp = t.project(cam, mid);
  if (sp) check(t.hits(sp[0], sp[1]).length > 0, 'nothing picked through the middle of a piece');
}

// 3. edits on a set of its own: place, move, turn, mirror, take out
{
  const { t, ed, rawSet } = studio('set_tonight');
  const n0 = rawSet().pieces.length;
  const p = t.addPiece('armchair', [1.234567, 2]);
  check(rawSet().pieces.length === n0 + 1 && rawSet().pieces[n0].at[0] === 1.235, 'addPiece: not added, or not rounded');
  t.setPos(p, [2, 3]);
  check(rawSet().pieces[p.id].at.join() === '2,3', 'setPos on a piece');
  t.setYaw(p, -30);
  check(rawSet().pieces[p.id].yaw === 330, `setYaw wraps to ${rawSet().pieces[p.id].yaw}`);
  const made = t.putBack([t.grab(p)], { mirror: true });
  const mp = rawSet().pieces[made[0].id];
  check(mp.at[0] === -2 && mp.at[1] === 3 && mp.yaw === 30, `mirror: ${JSON.stringify(mp)}`);
  ed.E.sel = [made[0], p];
  t.removeSel();
  check(rawSet().pieces.length === n0, `removeSel left ${rawSet().pieces.length - n0} extra`);
  // a mark and a lamp
  const mk = Object.keys(rawSet().marks)[0];
  t.setPos({ kind: 'mark', id: mk }, [0.5, 4.5]);
  check(rawSet().marks[mk].at.join() === '0.5,4.5', 'setPos on a mark');
  const L = t.putBack([{ kind: 'lamp', data: { p: [1, 3, 2], k: 1 } }], { shift: [0, 0] });
  check(rawSet().lamps[L[0].id].p.join() === '1,3,2', 'a lamp put back');
}

// 4. a skin: a template's part moves in the skin's `parts`, and a fixed piece can't move
{
  const skinId = [...docs.values()].find((d) => d.kind === 'set' && d.base && docs.get(d.base)?.pieces?.some((p) => p.part))?.id;
  if (skinId) {
    const { t, rawSet, setNow } = studio(skinId);
    const view = setNow(), i = view.pieces.findIndex((p) => p.part && (rawSet().parts?.[p.part] !== null));
    if (i >= 0) {
      const part = view.pieces[i].part;
      t.setPos({ kind: 'piece', id: i }, [0.25, 1.5]);
      check(rawSet().parts?.[part]?.at?.join() === '0.25,1.5', `${skinId}: moving part ${part} didn't land in parts`);
      check(docs.get(rawSet().base).pieces.every((p) => p.part !== part || String(p.at) !== '0.25,1.5'), `${skinId}: the template moved`);
    }
    const fixed = view.pieces.findIndex((p) => !p.part);
    if (fixed >= 0 && fixed < view.pieces.length - (rawSet().pieces || []).length) check(!t.movable({ kind: 'piece', id: fixed }), `${skinId}: a fixed template piece is movable`);
  }
}

// 5. dressing: the trial on the set alone, then a sequence's beat
{
  const { t, ed } = studio('set_ksab_volume');
  t.setScene('beach', 'dusk', '');
  check(t.dressNow().scene === 'beach' && t.model().entries.some((e) => e.ref.kind === 'env'), 'trial: the beach didn\'t load');
  const p = t.addProp('table', [1, 4]);
  check(t.dressNow().props[p.id]?.kind === 'table', 'trial: the prop isn\'t on the stage');
  check(t.model().entries.some((e) => e.ref.kind === 'prop' && e.ref.id === p.id), 'trial: the prop has no box');
  t.setPos(p, [2, 5]);
  check(t.dressNow().props[p.id].at.join() === '2,5', 'trial: the prop didn\'t move');
  t.setYaw(p, 90);
  check(t.dressNow().props[p.id].yaw === 90, 'trial: the prop didn\'t turn');
  ed.E.spots = true;
  const mc = Object.entries((await import('../../client/shared/stage-dress.js')).spotsOf(t.model().view)).find(([k]) => k === 'mc')[1];
  t.setPos(p, [mc[0] + 0.1, mc[1]]);
  check(t.dressNow().props[p.id].at === 'mc', `trial: near a spot it should take the spot's name, got ${t.dressNow().props[p.id].at}`);
  t.strike(p.id);
  check(!t.dressNow().props[p.id], 'trial: strike left it');

  // a sequence on the volume: dress beat 2 and see beats 1 and 3
  const seq = { kind: 'sequence', id: 'seq__scene', name: 'scene', set: 'set_ksab_volume', roles: {}, beats: [{ id: 'b1', shot: { cam: 'cam1', frame: 'full' }, hold: 2 }, { id: 'b2', shot: { cam: 'cam1', frame: 'full' }, hold: 2 }, { id: 'b3', shot: { cam: 'cam1', frame: 'full' }, hold: 2 }] };
  ed.E.stage = { seq: seq.id, beat: 1 };
  const { S } = { S: null };
  void S;
  t.model();
  // put it in the studio's docs
  docs.set(seq.id, seq);
  const s2 = studio('set_ksab_volume');
  docs.delete(seq.id);
  s2.ed.E.stage = { seq: seq.id, beat: 1 };
  s2.t.setScene('office');
  const q = s2.S.docs.get(seq.id), pr = s2.t.addProp('armchair', [0, 3]);
  s2.t.propChange(pr.id, { keep: true });
  check(!q.beats[0].dress && q.beats[1].dress?.length === 2, `beat 2's dress: ${JSON.stringify(q.beats.map((b) => b.dress))}`);
  check(q.beats[1].dress[0].scene === 'office', 'the scene change isn\'t first in the beat');
  check(s2.S.dirty.has(seq.id), 'dressing a beat didn\'t mark the sequence changed');
  s2.ed.E.stage.beat = 2;
  s2.ed.invalidate();
  check(s2.t.dressNow().props[pr.id]?.keep && dressAt(q.beats, 0).scene === undefined, 'beat 3 doesn\'t carry the prop, or beat 1 has a scene');
  // moved at beat 3: a new change on beat 3, beat 2 untouched
  s2.t.setPos(pr, [1, 1]);
  check(q.beats[1].dress.find((c) => c.prop)?.prop.at.join() === '0,3' && q.beats[2].dress?.[0]?.prop?.keep, `moved at beat 3: ${JSON.stringify(q.beats.map((b) => b.dress))}`);
  // struck at beat 3: a STRIKE, since it came on before
  s2.t.strike(pr.id);
  check(q.beats[2].dress.some((c) => c.strike === pr.id) && !dressAt(q.beats, 2).props[pr.id], 'strike at beat 3');
  const problems = checkSequence(q, resolveSet(s2.S.docs.get('set_ksab_volume'), (id) => s2.S.docs.get(id)));
  check(!problems.length, `the dressed sequence: ${problems.join(' | ')}`);
  check(applyDress({}, q.beats[1].dress[0]).scene === 'office', 'applyDress reads the scene change');
}

// 5. Pose mode's keys: easing between keys, a key set where one is, mirror, laid on the act's clip, and the
// reach that drags a hand to a point on the real rig, inside the joints' limits
{
  const tr = { keys: [] };
  setKey(tr, 0.2, { bones: { uarmL: [10, 0, 0] }, root: [0, 0, 0] });
  setKey(tr, 0.8, { bones: { uarmL: [30, 0, 0] }, root: [0, 0.1, 0] }, 'linear');
  setKey(tr, 0.801, { bones: { uarmL: [40, 0, 0], head: [0, 0, 0] } });
  check(tr.keys.length === 2 && tr.keys[1].bones.uarmL[0] === 40 && !tr.keys[1].bones.head && !tr.keys[1].root, `setKey: ${JSON.stringify(tr.keys)}`);
  const mid = sampleTrack(tr, 0.5).bones.uarmL[0];
  check(Math.abs(mid - 25) < 1e-9, `smooth halfway: ${mid}`);
  check(sampleTrack(tr, 0).bones.uarmL[0] === 10 && sampleTrack(tr, 1).bones.uarmL[0] === 40, 'before the first key or after the last holds it');
  tr.keys[0].ease = 'hold';
  check(sampleTrack(tr, 0.79).bones.uarmL[0] === 10, 'hold keeps the key to the next');
  tr.keys[0].ease = 'linear';
  check(Math.abs(sampleTrack(tr, 0.35).bones.uarmL[0] - 17.5) < 1e-9, 'linear a quarter in');
  const m = mirrorSample({ bones: { uarmL: [10, 20, 30], head: [0, 5, 0] }, root: [0.2, 0, 0.1] });
  check(m.bones.uarmR?.join() === '10,-20,-30' && !m.bones.uarmL && m.bones.head[1] === -5 && m.root.join() === '-0.2,0,0.1', `mirror: ${JSON.stringify(m)}`);
  const rig = { bones: ACTOR_BONES, joints: actorPoseJoints };
  const base = actorPoseAt('idle', 0);
  const laid = layPose(base, { bones: { head: [0, 90, 0] }, root: [0, 0.5, 0] }, rig), hi = ACTOR_BONES.indexOf('head');
  check(Math.abs(laid.r[hi * 3 + 1] - base.r[hi * 3 + 1] - Math.PI / 2) < 1e-9 && Math.abs(laid.root[1] - base.root[1] - 0.5) < 1e-9, 'layPose adds degrees and metres');
  // each target is where a known pose puts the joint, so it can be reached; reach starts from the act's own pose
  const known = { handL: { uarmL: [20, 10, -15], farmL: [-30, 0, 0] }, handR: { uarmR: [35, -10, 10], farmR: [-50, 0, 0] }, footL: { thighL: [-25, 5, 0], shinL: [30, 0, 0] }, head: { neck: [15, 10, 0], head: [10, -5, 5] } };
  for (const [bone, bones] of Object.entries(known)) {
    const goal = actorPoseJoints(layPose(base, { bones, root: [0, 0, 0] }, rig))[ACTOR_BONES.indexOf(bone)];
    const s = reach(base, { bones: {}, root: [0, 0, 0] }, bone, goal, rig);
    const got = actorPoseJoints(layPose(base, s, rig))[ACTOR_BONES.indexOf(bone)];
    const miss = Math.hypot(got[0] - goal[0], got[1] - goal[1], got[2] - goal[2]);
    check(miss < 0.02, `reach ${bone}: ${(miss * 100).toFixed(1)} cm off`);
  }
  check(!limitBreaks(base, rig).length, `the idle clip breaks a limit: ${JSON.stringify(limitBreaks(base, rig))}`);
  const errs = checkPose({ host: { base: 'still', keys: [{ t: 0.5, bones: { tail: [1, 2, 3] } }, { t: 2, ease: 'bounce', bones: {} }] }, nobody: { keys: [] } }, { host: {} });
  check(errs.length === 4, `checkPose: ${errs.join(' | ')}`);
  check(!checkPose({ host: { keys: [{ t: 0, bones: { handL: [1, 2, 3] }, root: [0, 0.1, 0] }] } }, { host: {} }).length, 'a good pose is flagged');
}

// 6. Pose mode in the editor: on with a sequence staged, a hand dragged in the picture writes a key at the
// playhead on that beat, the hand lands under the cursor, and the sequence still checks
{
  const body = { at: [0.4, 2.0], yaw: 0.5, lift: 0, pose: 'stand', base: 'idle', basePhase: 0 };
  const fake = { time: 11, state: { tl: [{ i: 1, t0: 10, dur: 4 }] }, bodies: new Map([['a', body]]), pause() {}, seek(t) { this.time = t; } };
  const st = studio('set_ksab_morning', fake);
  st.ed.E.stage = { seq: 'seq_am_open', beat: 1 };
  st.t.posing(true);
  check(st.ed.E.posing && st.ed.E.side === 'pose', "Pose mode doesn't come on with a sequence staged");
  const p = st.t.pose, J = p.jointsOf('a');
  check(J && Math.hypot(J.world.pelvis[0] - 0.4, J.world.pelvis[2] - 2.0) < 0.3, `the skeleton isn't on its mark: ${J?.world.pelvis}`);
  st.ed.E.cam = { target: J.world.chest.slice(), yaw: 0.5 + Math.PI, pitch: -0.05, dist: 2.5, fov: 45 }; // facing the figure
  const cam = st.t.viewCam(), at = st.t.project(cam, J.world.handL);
  check(!!at, "the hand isn't in the picture");
  if (at) {
    check(p.down({}, at[0], at[1]), "the hand can't be picked where it is drawn");
    p.move({}, at[0] + 40, at[1] - 50);
    p.up();
    const q = st.S.docs.get('seq_am_open'), key = q.beats[1].pose?.a?.keys?.[0];
    check(key && Math.abs(key.t - 0.25) < 0.005 && key.bones.uarmL, `the drag's key: ${JSON.stringify(q.beats[1].pose)}`);
    const now = p.jointsOf('a').world.handL, s2 = st.t.project(cam, now);
    check(s2 && Math.hypot(s2[0] - at[0] - 40, s2[1] - at[1] + 50) < 4, `the hand isn't under the cursor: ${s2} vs ${[at[0] + 40, at[1] - 50]}`);
    check(st.S.dirty.has('seq_am_open'), "posing didn't mark the sequence changed");
    const problems = checkSequence(q, resolveSet(st.S.docs.get('set_ksab_morning'), (id) => st.S.docs.get(id)));
    check(!problems.length, `the posed sequence: ${problems.join(' | ')}`);
  }
  st.t.posing(false);
  check(!st.ed.E.posing, "Pose mode doesn't go off");
}

if (process.argv.includes('--verbose')) console.log(`scene-editor: ${checked} checks, ${Object.keys(SET_PIECES).length} pieces boxed, ${bad.length} wrong`);
if (bad.length) { console.error(`scene-editor: ${bad.length} wrong\n  ${bad.join('\n  ')}`); process.exit(1); }
