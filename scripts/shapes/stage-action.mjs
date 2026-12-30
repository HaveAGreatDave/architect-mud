// An action film's cues (client/shared/stage-action.js) and the film made with every one of them, with no browser,
// database or network:
//   the words      both copies of the script compiler know the same action words the parser does, and nothing else that
//                  airs has a line one of them would take
//   the tables     every clip, pose and sound a row names is a real one
//   the lines      every cue the film has goes to a script line and back unchanged
//   the kits       each ready-made set piece drops onto each of three sets with nothing wrong with it
//   the state      what a beat leaves behind is there for the next one, over a change of set
//   the sight      a face behind a wall, or with something across the mouth, is caught; one in the open isn't
//   the film       Hard Landing builds with no problems, is what's in content/, keeps to its time, and uses every
//                  feature there is, so a feature added without a use of it fails here
//
// node scripts/shapes/stage-action.mjs

import { readFileSync, readdirSync } from 'node:fs';
import * as A from '../../client/shared/stage-action.js';
import { reelGraph } from '../../client/shared/film-reel.js';
import { shotFault } from '../../client/shared/film-sight.js';
import { parseDoc, resolveSet, checkSequence, shotCamera } from '../../client/shared/sequence.js';
import { BUILTINS, ACTION_LOOPS } from '../../client/shared/action-sfx.js';
import { actorPoseAt } from '../../client/game/js/panels/actor3d.js';
import { clipDur, statureOf } from '../../client/game/js/panels/gl/room-people.js';
import { SET_PIECES } from '../../client/game/js/panels/gl/set-mesh.js';
import { STRIKES } from '../../client/game/js/panels/fight-strike.js';
import { buildFilm, usedBy, filmSight } from '../content/build-film.mjs';
import { canonicalJson } from '../content/lib.mjs';

const ROOT = new URL('../../', import.meta.url), rd = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const bad = [], say = (m) => bad.push(m);
A.useStrikes(STRIKES);

// ── The words ──
for (const p of ['client/devpanel/js/bsm-compiler.js', 'client/game/bsm-studio.html']) {
  const m = /const FILM_ACTION = \/\^\(\?:([A-Z|]+)\)/.exec(rd(p)), has = new Set((m?.[1] || '').split('|').filter(Boolean));
  const off = [...A.ACTION_WORDS.filter((w) => !has.has(w)).map((w) => `no ${w}`), ...[...has].filter((w) => !A.ACTION_WORDS.includes(w)).map((w) => `${w}, which parseAction doesn't read`)];
  if (off.length) say(`${p}: ${off.join(', ')}`);
}
const compileBsm = new Function(`${rd('client/devpanel/js/bsm-compiler.js')}\n;return compileBsm;`)();
const actionsIn = (src) => Object.values(compileBsm(src).broadcastGraph?.nodes || {}).filter((n) => n.type === 'staging' && n.action);
for (const f of readdirSync(new URL('data/scripts/', ROOT)).filter((x) => x.endsWith('.bsm') && x !== 'hard_landing.bsm')) {
  const took = actionsIn(rd(`data/scripts/${f}`));
  if (took.length) say(`${f}: "${took[0].action}" is read as an action line, and this isn't an action film`);
}
for (const [line, want] of [['RUN Mags stairs over 2s', 1], ['Look at the state of it.', 0], ['OPEN the door!', 0], ['SLOWMO 0.3 for 2s', 1]]) {
  const n = actionsIn(`@type film\n::cast\nMAGS | Mags\n::endcast\n${line}\nEND`).length;
  if (n !== want) say(`"${line}" makes ${n} action lines, not ${want}`);
}

// ── The tables ──
const real = (clip) => { try { return clipDur(clip) > 0 && !!actorPoseAt(clip, 0); } catch { return false; } };
for (const [t, rows] of Object.entries({ GAITS: A.GAITS, STUNTS: A.STUNTS, BLOWS: A.BLOWS, HELD: A.HELD })) for (const [k, r] of Object.entries(rows)) {
  for (const c of [r.clip, r.aim, r.guard]) if (c && !real(c)) say(`${t}.${k}: no clip called ${c}`);
}
for (const [k, r] of Object.entries(A.STUNTS)) if (r.keys && !A.STUNT_KEYS[r.keys]) say(`STUNTS.${k}: no pose keys called ${r.keys}`);
for (const [k, r] of Object.entries(A.BLOWS)) if (!STRIKES[r.clip]) say(`BLOWS.${k}: ${r.clip} has no contact in STRIKES, so it would land when it liked`);
for (const [k, c] of Object.entries(A.GUN_CLIPS)) for (const x of [].concat(c?.clip || c)) if (typeof x === 'string' && !real(x)) say(`GUN_CLIPS.${k}: no clip called ${x}`);
const sounds = new Set(BUILTINS.map((d) => d.id)), heard = (id, where) => { if (id && !sounds.has(id)) say(`${where}: no sound called ${id}`); };
for (const [t, rows] of Object.entries({ HELD: A.HELD, STUNTS: A.STUNTS, BLOWS: A.BLOWS, EFFECTS: A.EFFECTS, VEHICLES: A.VEHICLES })) for (const [k, r] of Object.entries(rows)) heard(r.sound, `${t}.${k}`);
for (const k of Object.keys(ACTION_LOOPS)) heard(k, 'ACTION_LOOPS');
// a stage-action.js row the Studio offers has words of its own to offer it with
for (const [t, rows] of Object.entries(A.TABLES)) for (const [k, r] of Object.entries(rows)) if (typeof r === 'object' && !r.label) say(`${t}.${k} has no label`);
for (const [k, c] of Object.entries(A.CUES)) {
  if (!c.label || !c.icon || !c.group) say(`CUES.${k}: the Studio needs a label, an icon and a group`);
  for (const f of c.fields) if (f.type === 'table' && !A.TABLES[f.table]) say(`CUES.${k}.${f.k}: no table called ${f.table}`);
}

// ── The film ──
const { F, c, seq, sets, states, errs, secs } = await buildFilm('hard-landing');
for (const e of errs) say(`hard_landing: ${e}`);
const rowOf = (p) => rd(p).replace(/\r\n/g, '\n'), reel = JSON.parse(rowOf(`content/media_graphics/${F.reelId}.json`));
if (canonicalJson(JSON.parse(reel.content)) !== canonicalJson(JSON.parse(JSON.stringify(seq)))) say('content/ has another picture than the script makes: node scripts/content/build-film.mjs hard-landing');
if (secs < 24 * 60 || secs > 28 * 60) say(`the film runs ${(secs / 60).toFixed(1)} minutes`);
for (const [k, v] of Object.entries(usedBy(seq, c))) if (v.not.length) say(`the film doesn't use every one of its ${k}: ${v.not.join(', ')}`);
for (const b of seq.beats) if (!(b.secs > 0.3)) say(`${b.id}: lasts ${b.secs} s`);
for (const b of seq.beats) for (const q of b.cues || []) if (q.k === 'sfx' || q.k === 'bed') heard(q.do, b.id);
seq.beats.forEach((b, i) => { for (const s of A.burstsOf(states[i], b, sets[states[i].set]).sounds) heard(s.id, b.id); });
// every beat has a cue of its own on the air, in the order they play
const graph = c.broadcastGraph, nodes = {}, edges = [];
for (const [id, n] of Object.entries(graph.nodes)) { const { type, next, _vine, ...data } = n; void _vine; nodes[id] = { type, data }; if (next) edges.push({ fromNode: id, fromPort: 'next', toNode: next }); }
const air = reelGraph({ ...graph, nodes, edges }, seq), cued = new Set(Object.keys(air.nodes).filter((k) => k.startsWith('reel_')).map((k) => k.slice(5)));
const silent = seq.beats.filter((b) => !cued.has(b.id));
if (silent.length) say(`${silent.length} beats have no cue on the air, the first ${silent[0].id}`);

// ── The lines ──
const names = Object.entries(seq.roles).flatMap(([k, r]) => [k, r.label]), find = (w) => Object.entries(seq.roles).find(([k, r]) => k === String(w).toLowerCase() || r.label.toLowerCase() === String(w).toLowerCase())?.[0] || '';
const plain = (q) => JSON.stringify(Object.fromEntries(Object.entries(q).filter(([k, v]) => k !== 'i' && v !== '' && v !== 0 && v !== false && v != null).sort(([a], [b]) => (a < b ? -1 : 1))));
const lost = new Set();
for (const b of seq.beats) for (const q of b.cues || []) {
  const line = A.cueLine(q, (r) => seq.roles[r]?.label || r), back = A.parseAction(line, names);
  if (!back || back.error || plain(A.castCue(back, find)) !== plain(q)) { if (!lost.has(q.k)) say(`a ${q.k} cue doesn't survive the trip to "${line}" and back: ${plain(q)} came back ${back ? plain(A.castCue(back, find)) : 'as nothing'}`); lost.add(q.k); }
  else if (!actionsIn(`@type film\n::cast\n${Object.values(seq.roles).map((r) => `${r.label.split(' ')[0].toUpperCase()} | ${r.label}`).join('\n')}\n::endcast\n${line}\nEND`).length && !lost.has(q.k)) { say(`the script takes "${line}" for narration`); lost.add(q.k); }
  if (lost.size > 6) break;
}

// ── The kits ──
const docs = {};
for (const f of readdirSync(new URL('content/media_graphics/', ROOT))) if (/^(set|tpl)_/.test(f)) { const d = parseDoc(JSON.parse(rd(`content/media_graphics/${f}`)).content); if (d?.kind === 'set') docs[d.id] = d; }
for (const id of ['set_hl_party', 'set_hl_roof', 'set_hl_office']) for (const [key, K] of Object.entries(A.SET_PIECE_KITS)) {
  const set = resolveSet(docs[id], (k) => docs[k]), marks = Object.keys(set.marks), roles = ['ann', 'bob'], picks = {};
  let n = 0;
  for (const f of K.needs) picks[f.k] = f.type === 'role' ? roles[n++] : f.type === 'mark' ? marks[1] : set.pieces.find((p) => p.pid && (!f.types || f.types.includes(p.type)))?.pid;
  if (K.needs.some((f) => !picks[f.k])) continue;
  const q = { id: 'seq_kit', set: id, staged: true, roles: { ann: { mark: 'ann', label: 'Ann' }, bob: { mark: 'bob', label: 'Bob' } }, beats: A.kitBeats(key, picks, set, {}).map((b, i) => ({ ...b, id: `b${i + 1}` })) };
  for (const e of checkSequence(q, set, { [id]: set })) say(`kit ${key} on ${id}: ${e}`);
  for (const [i, st] of A.statesOf(q.beats, { [id]: set }, id).entries()) for (const [r, b] of Object.entries(A.bodiesOn(st, q.beats[i], 1, set))) if (![...b.at, b.yaw, b.lift || 0].every(Number.isFinite)) say(`kit ${key} on ${id}: ${r} is nowhere in beat ${i + 1}`);
}

// ── What a beat leaves behind ──
{
  const P = resolveSet(docs.set_hl_party, (k) => docs[k]), O = resolveSet(docs.set_hl_office, (k) => docs[k]), mk = Object.keys(P.marks), S = { p: P, o: O };
  const beats = [
    { id: 'b1', set: 'p', cues: [{ k: 'place', who: 'ann', to: mk[0] }, { k: 'give', who: 'ann', what: 'pistol' }, { k: 'wear', who: 'ann', what: 'bare', at: 1 }, { k: 'blood', who: 'ann', part: 'arm', amt: 0.5 }, { k: 'fx', do: 'glass', to: 'glass' }, { k: 'light', do: 'blackout' }] },
    { id: 'b2', set: 'o', cues: [{ k: 'place', who: 'ann', to: Object.keys(O.marks)[0] }] },
    { id: 'b3', set: 'p', cues: [] },
  ], st = A.statesOf(beats, S, 'p');
  if (st[1].held.ann?.R !== 'pistol' || !st[1].wounds.ann?.length || st[1].wears.ann !== 'bare') say('what somebody holds, wears and has bled into doesn\'t go with them to another set');
  if (A.wearsAt(st[0], beats[0], 'ann', 0.5) || A.wearsAt(st[0], beats[0], 'ann', 1.5) !== 'bare') say('shoes change before they\'re changed, or not at all');
  if (A.hereOf(st[2]).light !== 'blackout' || !A.hereOf(st[2]).broken.glass) say('a set doesn\'t keep its light and its broken glass while the film is somewhere else');
  if (A.hereOf(st[2]).place.ann) say('somebody put on one set is still standing on the last one');
  if (A.warp({ cues: [{ k: 'slow', rate: 0.25, at: 1, for: 2 }] }, 3).toFixed(2) !== '1.50') say(`slow motion: 3 s with 2 of them at a quarter speed comes to ${A.warp({ cues: [{ k: 'slow', rate: 0.25, at: 1, for: 2 }] }, 3)} s of action, not 1.5`);
}

// ── What the camera can see ──
{
  const W = { id: 'gate', room: { w: 10, d: 10, h: 4 }, pieces: [{ type: 'square_column', pid: 'col', at: [0, 3] }], marks: { a: { at: [0, 6], yaw: 180, pose: 'stand' }, b: { at: [3, 6], yaw: 180, pose: 'stand' } }, cameras: { cam1: { at: [0, 0.4], h: 1.6 }, cam2: { at: [3, 0.4], h: 1.6 } } };
  if (!SET_PIECES.square_column) say('no square_column to stand somebody behind');
  const sight = filmSight(), q = { roles: { ann: { mark: 'ann', label: 'Ann' } } };
  for (const [to, cam, want] of [['a', 'cam1', true], ['b', 'cam2', false]]) {
    const b = { id: 'x', secs: 2, shot: { cam, frame: 'medium', on: 'ann', move: 'none' }, cues: [{ k: 'place', who: 'ann', to }] }, why = shotFault(b, sight.sees(q, b, A.emptyState('gate'), W));
    if (!!why !== want) say(`somebody ${want ? 'behind a column' : 'in the open'}: ${why || 'the camera sees them'}`);
  }
}

// ── Heads in the picture ──
// The camera aims at eyes worked out here, not measured off the drawn body, so the two have to agree on how tall
// somebody is; then every shot on one person has their eyes in it halfway through.
for (const [r, v] of Object.entries(seq.roles)) {
  const want = statureOf(`cast:${v.label || r}`, v.sex || '', v.figure || null).eye, got = A.eyePoint({ at: [0, 0], yaw: 0, pose: 'stand' }, A.eyeScale(v))[1];
  // (with no height given, their legs are rolled off their id and nobody's told the camera)
  if (Math.abs(want - got) > (v.figure?.height ? 0.02 : 0.08)) say(`${r}'s eyes are ${want.toFixed(2)} m up and the camera thinks ${got.toFixed(2)}`);
}
seq.beats.forEach((b, i) => {
  const st = states[i], set = sets[st.set], on = [].concat(b.shot?.on || []).filter((r) => seq.roles[r]);
  if (on.length !== 1 || b.shot.frame === 'ots') return;
  const secs = b.secs || b.hold || 3, live = { ...A.liveOf(A.bodiesOn(st, b, A.warp(b, secs / 2), set), seq.roles), start: A.liveOf(A.bodiesOn(st, b, 0, set), seq.roles).now }, e = live.now[on[0]];
  if (!e) return;
  const c = shotCamera(set, seq, b.shot, 0.5, secs / 2, 1.78, null, live), far = Math.hypot(e[0] - c.eye[0], e[2] - c.eye[2]);
  const y = 0.5 - Math.tan(Math.atan2(e[1] - c.eye[1], far) - c.pitch) / Math.tan(c.fov * Math.PI / 360) / 2;
  if (!['top', 'floor'].includes(b.shot.angle) && b.shot.move !== 'tilt' && (y < 0.06 || y > 0.92)) say(`${b.id}: ${on[0]}'s eyes are ${y < 0.06 ? 'off the top' : 'off the bottom'} of the picture`);
});

if (bad.length) { for (const b of bad.slice(0, 40)) console.error(`stage-action: ${b}`); console.error(`${bad.length} problem(s)`); process.exit(1); }
console.log(`stage-action ok: ${A.ACTION_WORDS.length} words, ${Object.keys(A.CUES).length} cues, ${Object.keys(A.SET_PIECE_KITS).length} set pieces, ${seq.beats.length} beats of film in ${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, '0')}`);
