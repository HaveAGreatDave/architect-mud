// Every set, sequence and show in content/media_graphics, checked and built:
// each sequence against its set (checkSequence), each show against its sequences (checkShow), every
// set's mesh and every piece in SET_PIECES built with no GL, every shot's camera finite and in the
// room, each beat's lines filled from its show's samples with nothing left as a raw token, and a
// .bsm script read into beats. Needs no browser, database or network.

import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildSet, SET_PIECES } from '../../client/game/js/panels/gl/set-mesh.js';
import { autoShot, roleMark as markOfRole, GFX, FRAMES, MOVES, checkSequence, checkShow, shotCamera, timeline, parseCamLabel, sequenceFromBsm, fill, passes, slotFor, tableRows, profileOf, castToken, resolveSet, checkSkin, actNamed, graphicsOf } from '../../client/shared/sequence.js';
import { placeOf, peopleIn } from '../../client/shared/seq-clear.js';
import { sampleGame } from '../../plugins/broadcast/sports/sample-game.js';
import { momentFacts, boothCuts } from '../../plugins/broadcast/sports/facts.js';
import { ENVIRONMENTS, applyDress, dressSet, dressAt, propPoint } from '../../client/shared/stage-dress.js';
import { moodOfLine, moodOfSpeech } from '../../client/shared/npc-acts.js';
import { MOODS } from '../../client/shared/expressions.js';
import { trackFor } from '../../plugins/broadcast/sequences.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

const dir = join(ROOT, 'content', 'media_graphics'), docs = {};
for (const f of readdirSync(dir)) {
  const row = JSON.parse(readFileSync(join(dir, f), 'utf8'));
  if (row.type === 'set' || row.type === 'sequence' || row.type === 'show') docs[row.id] = JSON.parse(row.content);
}
const bad = [];
// a skin is checked against its template, then everything below sees it resolved, as the game does
const rawSets = Object.fromEntries(Object.entries(docs).filter(([, d]) => d.kind === 'set'));
for (const s of Object.values(rawSets)) {
  bad.push(...checkSkin(s, (id) => rawSets[id]));
  docs[s.id] = resolveSet(s, (id) => rawSets[id]);
  if (s.base && !rawSets[s.base]?.template) bad.push(`${s.id}: built on ${s.base}, which isn't a template`);
  if (s.template && (s.uses?.length || s.broadcasts?.length)) bad.push(`${s.id}: a template stands in for no show; give a skin the uses and broadcasts`);
  for (const b of s.broadcasts || []) { try { readFileSync(join(ROOT, 'content', 'media_broadcasts', b + '.json')); } catch { bad.push(`${s.id}: made for ${b}, which isn't a broadcast`); } }
}
// two skins for one broadcast: only the first would ever be staged
const forBc = {};
for (const s of Object.values(rawSets)) for (const b of s.broadcasts || []) (forBc[b] ||= []).push(s.id);
for (const [b, ids] of Object.entries(forBc)) if (ids.length > 1) bad.push(`${b} has two sets: ${ids.join(', ')}`);
// a part a skin swaps for another piece still has to be a piece
for (const s of Object.values(docs)) if (s.kind === 'set') for (const p of s.pieces || []) if (p.type && !SET_PIECES[p.type]) bad.push(`${s.id}: part ${p.part || p.type} is a ${p.type}, which isn't a piece`);
const all = Object.values(docs), of = (k) => all.filter((d) => d.kind === k);

for (const [k, row] of Object.entries(SET_PIECES)) {
  try {
    const m = buildSet({ id: 'gate', room: { w: 10, d: 8, h: 4 }, pieces: [{ type: k, ...row.make, at: [0, 4] }], marks: {}, cameras: {} });
    if (!m.room.solid.n && !m.room.screen.n) bad.push(`piece ${k} drew nothing`);
  } catch (err) { bad.push(`piece ${k} threw: ${err.message}`); }
}

for (const set of of('set')) {
  try {
    const m = buildSet(set);
    if (!m.lamps.length) bad.push(`${set.id}: no lamps`);
  } catch (err) { bad.push(`${set.id} threw: ${err.message}`); }
  for (const p of set.pieces || []) if (!SET_PIECES[p.type]) bad.push(`${set.id}: no piece called ${p.type}`);
  const hu = set.room.w / 2;
  for (const [id, c] of Object.entries(set.cameras || {})) if (Math.abs(c.at[0]) > hu || c.at[1] < -2 || c.at[1] > set.room.d) bad.push(`${set.id}: camera ${id} is outside the room`);
  // (`off`: where a car or a helicopter waits, out of sight)
  for (const [id, m] of Object.entries(set.marks || {})) if (!m.off && (Math.abs(m.at[0]) > hu || m.at[1] < 0 || m.at[1] > set.room.d)) bad.push(`${set.id}: mark ${id} is outside the room`);
}

for (const seq of of('sequence')) {
  const set = docs[seq.set];
  bad.push(...checkSequence(seq, set, docs));
  if (!set) continue;
  let here = set;   // (a film's beats go from set to set)
  for (const b of seq.beats) for (const k of [0, 0.5, 1]) {
    here = docs[b.set] || here;
    const c = shotCamera(here, seq, b.shot, k, 1);
    if (![...c.eye, c.yaw, c.pitch, c.fov].every(Number.isFinite)) bad.push(`${seq.id} ${b.id}: a camera that isn't finite at ${k}`);
  }
}

// A sequence marked `clear` promises no graphic is ever over anybody (seq-clear.js): every panel's place,
// over every beat and move it's up through, against everybody the camera has, at the shapes a TV comes in.
const ROOM = { side: [0.2, 0.4], low: [0.6, 0.13], top: [0.5, 0.08], name: [0.3, 0.06] };
const tight = new Map();
function clearOfPeople(show, seq, tl, label) {
  if (!seq.clear) return;
  const set = docs[seq.set];
  for (const [aspect, foot] of [[1.2, 0.2], [1.5, 0.14], [1.78, 0.12], [2.1, 0.16]]) for (const e of graphicsOf(tl)) {
    const p = placeOf(set, seq, tl, e, { aspect, foot }), need = ROOM[GFX[e.g.kind].room], at = `${seq.id} ${e.first.beat.id} ${e.g.kind} at ${aspect}`;
    if (!p) { bad.push(`${at}: nowhere to go`); continue; }
    if (p.w < need[0] || p.h < need[1]) { if (!tight.has(at)) tight.set(at, `${at}: only ${p.w.toFixed(2)} by ${p.h.toFixed(2)} of the picture is clear (${label})`); continue; }
    for (let n = tl.indexOf(e.first), z = tl.indexOf(e.last); n <= z; n++) {
      if (e.g.for && tl[n].t0 - e.first.t0 >= (e.g.at || 0) + e.g.for) break;
      for (const [role, b] of Object.entries(peopleIn(set, seq, tl[n], { aspect, foot }))) if (p.x < b.x1 && p.x + p.w > b.x0 && p.y < b.y1 && p.y + p.h > b.y0) bad.push(`${at}: over ${role} (${label})`);
    }
  }
}

// A show against what it'll really get: a sports entry against simulated games at each of its
// moments, anything else against its own samples. No raw token reaches a line or a graphic, every
// moment has something to say, and every slot plays in some game.
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
for (const show of of('show')) {
  bad.push(...checkShow(show, docs));
  const cast = Object.fromEntries(Object.entries(show.cast || {}).map(([r, id]) => [r, { id, name: id }]));
  const row = show.broadcast ? JSON.parse(readFileSync(join(ROOT, 'content', 'media_broadcasts', show.broadcast + '.json'), 'utf8')).sports_pools : null;
  const played = new Set();
  const tryData = (when, data, label) => {
    const slot = slotFor(show, when, data), seq = docs[slot?.sequence];
    if (!seq) { bad.push(`${show.id} ${label}: nothing plays`); return; }
    played.add(slot.id);
    // a role cast as a token ({anchor}) takes its name from the data, as deskSegment does
    const named = Object.fromEntries(Object.entries(cast).map(([r, c]) => [r, castToken(c.id) ? { id: '', name: fill(c.id, data) } : c]));
    const tl = timeline(seq, data, { cast: named, seed: label });
    if (!tl.some((it) => it.spoken)) bad.push(`${show.id} ${label}: no line survives`);
    clearOfPeople(show, seq, tl, label);
    for (const it of tl) {
      if (/[{}]/.test(it.text)) bad.push(`${show.id} ${label} ${it.beat.id}: a raw token on air: ${it.text}`);
      for (const g of [...(it.beat.gfx || []), ...(it.runGfx || [])]) {
        if (g.kind === 'table' && passes(g.if, it.data)) { const rows = tableRows(g, it.data); if (!rows.length && g.list && !g.if) bad.push(`${show.id} ${label} ${it.beat.id}: an empty table of ${g.list}`); if (rows.some((r) => /[{}]/.test(r))) bad.push(`${show.id} ${label}: a raw token in a table`); }
        if (g.kind === 'profile' && g.who && !profileOf(g, it.data).name) bad.push(`${show.id} ${label} ${it.beat.id}: a profile of nobody, ${g.who}`);
      }
    }
  };
  if (row) {
    for (const seed of SEEDS) {
      const { sport, game, ctx } = sampleGame(row, seed);
      for (const when of [...new Set((show.slots || []).map((s) => s.when))]) {
        // a cut is tried at every moment the game offers one (none in a quiet game), a break at the first two
        const ns = when === 'booth_cut' ? boothCuts(sport, game).map((_, i) => i) : /break$/.test(when) ? [0, 1] : [0];
        for (const n of ns) tryData(when, { show: show.name, announcer: row.announcer, analyst: row.analyst, venue: 'the park', ...momentFacts(sport, game, when, n, ctx) }, `${when} ${n} ${seed}`);
      }
    }
    for (const s of show.slots || []) if (s.sequence && !played.has(s.id)) bad.push(`${show.id}: slot ${s.id} never plays in ${SEEDS.length} games`);
  } else for (const s of show.slots || []) tryData(s.when, { show: show.name, ...Object.values(show.samples || {})[0] }, s.id);
}

bad.push(...tight.values());

// live coverage: every shot it makes is on a camera the set has, the speaker is in it, nobody gets the
// same camera twice running when there's another, and the announcer gets the whole set
for (const set of of('set')) {
  const marks = Object.keys(set.marks || {}), seq = { roles: Object.fromEntries(marks.map((m) => [m, { mark: m }])) };
  let prev = null, prevRole = '', same = 0;
  for (let n = 0; n < 40; n++) {
    const role = marks[(n * 7 + (n >> 2)) % marks.length], shot = autoShot(set, seq, role, { prev, prevRole, said: n % 5, n });
    if (!set.cameras[shot.cam]) bad.push(`autoShot on ${set.id}: no camera ${shot.cam}`);
    if (!shot.on.includes(role)) bad.push(`autoShot on ${set.id}: ${role} speaks and isn't in the shot`);
    const c = shotCamera(set, seq, shot, 0.5, 0);
    if (![...c.eye, c.yaw, c.pitch, c.fov].every(Number.isFinite)) bad.push(`autoShot on ${set.id}: a camera that isn't finite`);
    if (prev && shot.cam === prev.cam && shot.frame === prev.frame && role === prevRole) same++;
    prev = shot; prevRole = role;
  }
  if (same > 8) bad.push(`autoShot on ${set.id}: the same shot ${same} times running`);
  const wide = autoShot(set, seq, '', {});
  if (wide.frame !== 'full') bad.push(`autoShot on ${set.id}: the announcer isn't the whole set`);
  void markOfRole;
}

// the tables and the .bsm reader
if (!FRAMES.wide || !MOVES.push || !GFX.lower) bad.push('the tables are missing a row');
if (fill('{a.b} {c}', { a: { b: 1 } }) !== '1 ') bad.push('fill: a dotted token, or a missing one');
const D = { n: 3, yes: true, no: false, list: [1], none: [], word: 'x' };
for (const [c, want] of [[{ fact: 'n', op: '>=', value: '3' }, true], [{ fact: 'n', op: '>', value: 3 }, false], [{ fact: 'yes', op: '=', value: 'true' }, true], [{ fact: 'no', op: '=', value: 'true' }, false], [{ fact: 'list', op: 'has' }, true], [{ fact: 'none', op: 'has' }, false], [{ fact: 'gone', op: 'missing' }, true], [{ fact: 'gone', op: '>', value: 0 }, false], [{ fact: 'list', op: '=', value: 1 }, true], [{ fact: 'word', op: '!=', value: 'y' }, true]]) if (passes([c], D) !== want) bad.push(`passes: ${JSON.stringify(c)} should be ${want}`);
if (!passes(undefined, D)) bad.push('passes: no conditions always pass');
const rowsOut = tableRows({ list: 'g', row: '{n}. {p}: {show}', limit: 1 }, { show: 'S', g: [{ n: 1, p: 'A' }, { n: 2, p: 'B' }] });
if (rowsOut.length !== 1 || rowsOut[0] !== '1. A: S') bad.push(`tableRows: ${rowsOut}`);
const cam = parseCamLabel('CAM — 2 — SNAP_TIGHT on Neil McManistan');
if (cam?.cam !== 'cam2' || cam.frame !== 'tight' || cam.on !== 'Neil McManistan') bad.push(`parseCamLabel: ${JSON.stringify(cam)}`);
const fromBsm = sequenceFromBsm({
  meta: { name: 'T' }, broadcastGraph: { _start: 'n0', nodes: {
    n0: { type: 'start', next: 'n1' }, n1: { type: 'camera_cut', label: 'CAM — 1 — WIDE on the counter', next: 'n2' },
    n2: { type: 'npc_anchor', npc_id: 'npc_neil', next: 'n3' }, n3: { type: 'say', text: 'Hello.', style: 'raw', next: 'n4' }, n4: { type: 'wait', duration: 2 },
  } },
}, { id: 'seq_t', set: 's' });
if (fromBsm.beats.length !== 2 || fromBsm.beats[0].say?.role !== 'a' || fromBsm.beats[0].shot.frame !== 'wide' || fromBsm.beats[1].hold !== 2) bad.push(`sequenceFromBsm: ${JSON.stringify(fromBsm.beats)}`);
// MARK / MOOD / ANIM (bsm-format.md): the compiler's staging nodes, and what the Studio import makes of them
const compileBsm = new Function(`${readFileSync(new URL('../../client/devpanel/js/bsm-compiler.js', import.meta.url), 'utf8')}\n;return compileBsm;`)();
const staged = compileBsm('::actors\n@actor npc_neil_m\n@alias npc_neil_m NEIL\n@actor npc_captain_nguyen\n::endactors\nMARK NEIL desk\nMOOD Captain Nguyen ANGRY\nNEIL:\nHello.\nANIM sitBack\nMOOD NEIL smug\nNGUYEN:\nNo.\nMOOD NGUYEN neutral\nNEIL:\nRight.\nEND');
const stg = Object.values(staged.broadcastGraph.nodes).filter((n) => n.type === 'staging').map(({ _vine, next, ...n }) => n);
const wantStg = [{ npc_id: 'npc_neil_m', mark: 'desk' }, { npc_id: 'npc_captain_nguyen', mood: 'angry' }, { npc_id: 'npc_neil_m', anim: 'sitBack' }, { npc_id: 'npc_neil_m', mood: 'smug' }, { npc_id: 'npc_captain_nguyen', mood: 'neutral' }];
if (staged._debug.unknownDirectives.length || JSON.stringify(stg) !== JSON.stringify(wantStg.map((n) => ({ type: 'staging', ...n })))) bad.push(`compileBsm staging: ${JSON.stringify(stg)} ${staged._debug.unknownDirectives}`);
const stSeq = sequenceFromBsm(staged, { id: 'seq_s', set: 's' });
const [s1, s2, s3, s4] = stSeq.beats;
if (stSeq.roles.a?.mark !== 'desk' || s1?.face?.b !== 'angry' || s2?.act?.a !== 'sitBack' || s3?.face?.a !== 'smug' || s4?.face?.b || s4?.face?.a !== 'smug') bad.push(`sequenceFromBsm staging: ${JSON.stringify({ roles: stSeq.roles, beats: stSeq.beats.map((b) => ({ say: b.say?.role, act: b.act, face: b.face })) })}`);
// a MOOD's strength, with and without a name in front of it, kept on the face it makes; and every script's MOOD is one there is
const strong = compileBsm('::actors\n@actor npc_neil_m\n@alias npc_neil_m NEIL\n::endactors\nNEIL:\nHello.\nMOOD NEIL angry 0.4\nNEIL:\nNo.\nMOOD sad .9\nNEIL:\nOh.\nEND');
const sg = Object.values(strong.broadcastGraph.nodes).filter((n) => n.type === 'staging').map((n) => `${n.npc_id} ${n.mood} ${n.i}`).join(', ');
const sf = sequenceFromBsm(strong, { id: 'seq_i', set: 's' }).beats.map((b) => JSON.stringify(b.face?.a || null)).join(' ');
if (strong._debug.unknownDirectives.length || sg !== 'npc_neil_m angry 0.4, npc_neil_m sad 0.9' || sf !== 'null {"m":"angry","i":0.4} {"m":"sad","i":0.9}') bad.push(`a MOOD's strength: ${sg} | ${sf} | ${strong._debug.unknownDirectives}`);
for (const f of readdirSync(new URL('../../data/scripts/', import.meta.url)).filter((x) => x.endsWith('.bsm'))) {
  const src = readFileSync(new URL(`../../data/scripts/${f}`, import.meta.url), 'utf8'), lines = src.split(/\r?\n/).filter((l) => /^\s*MOOD\s/.test(l));
  if (!lines.length) continue;
  const nodes = Object.values(compileBsm(src).broadcastGraph.nodes).filter((n) => n.type === 'staging' && n.mood);
  if (nodes.length !== lines.length) bad.push(`${f}: ${lines.length} MOOD lines, ${nodes.length} read`);
  for (const n of nodes) if (!MOODS.includes(n.mood)) bad.push(`${f}: no mood called ${n.mood}`);
}
// The volume stage (docs/proposals/ksab-volume-stage.md): every environment builds on the volume set with a
// prop on it, every piece it lays is a real one, and the dressing lines and camera words come through
const volRow = of('set').find((d) => d.volume);
if (!volRow) bad.push('no set with volume: true');
else {
  for (const id of Object.keys(ENVIRONMENTS)) {
    const dressed = dressSet(volRow, applyDress(applyDress({}, { scene: id }), { prop: { id: 'p1', kind: 'table', at: 'mc' } }), (k) => SET_PIECES[k]?.make);
    for (const p of dressed.pieces) if (!SET_PIECES[p.type]) bad.push(`environment ${id}: no piece ${p.type}`);
    try { buildSet(dressed); } catch (e) { bad.push(`environment ${id}: ${e.message}`); }
    if (!propPoint(dressed, 'p1')) bad.push(`environment ${id}: the prop isn't on the stage`);
  }
  const dc = compileBsm('::actors\n@actor npc_frank\n@alias npc_frank FRANK\n@actor npc_donna\n@alias npc_donna DONNA\n::endactors\nSCENE beach dusk\nPROP t1 table at mc\nPROP u1 beach_umbrella at bl KEEP\nFRANK:\nHi.\nCAM 4 INSERT t1\nDONNA:\nNo.\nCAM 3 OVER_SHOULDER Donna on Frank slow\nFRANK:\nRight.\nSCENE office\nSTRIKE u1\nEND');
  const dseq = sequenceFromBsm(dc, { id: 'seq_d', set: volRow.id });
  const d1 = dressAt(dseq.beats, 0), dEnd = dressAt(dseq.beats);
  if (d1.scene !== 'beach' || !d1.props.t1 || !d1.props.u1?.keep || dEnd.scene !== 'office' || dEnd.props.t1 || dEnd.props.u1) bad.push(`dressing: ${JSON.stringify({ d1, dEnd })}`);
  if (dseq.beats[1]?.shot?.frame !== 'insert' || dseq.beats[1]?.shot?.on !== 't1') bad.push(`INSERT on a prop: ${JSON.stringify(dseq.beats[1]?.shot)}`);
  const ots = dseq.beats[2]?.shot;
  if (ots?.frame !== 'ots' || JSON.stringify(ots.on) !== '["b","a"]' || ots.speed !== 'slow') bad.push(`OVER_SHOULDER: ${JSON.stringify(ots)}`);
  const vset = dressSet({ ...volRow, marks: { ...volRow.marks } }, d1, (k) => SET_PIECES[k]?.make), vseq = { roles: dseq.roles };
  for (const s of [dseq.beats[1].shot, ots]) { const cam = shotCamera(vset, vseq, s, 0.5, 1); if (![...cam.eye, cam.yaw, cam.pitch, cam.fov].every(Number.isFinite)) bad.push(`shotCamera ${s.frame}: ${JSON.stringify(cam)}`); }
  const sq = checkSequence(dseq, vset).filter((e) => !/stands on|camera cam/.test(e));
  if (sq.length) bad.push(`checkSequence on a dressed volume: ${sq.join(' | ')}`);
  if (!checkSequence({ ...dseq, beats: [{ id: 'x', dress: [{ scene: 'moon' }], hold: 1 }] }, vset).some((e) => /no environment called moon/.test(e))) bad.push('checkSequence lets an unknown environment through');
}
// a cast's looks (::cast's sex and looks columns, @look): staging nodes with a `look` at the head of the chain
const looked = compileBsm('@type film\n::cast\nJULES | Jules Vane | a scavenger | female | tall, red hair, green coveralls\nCARL | Carl\n::endcast\nJULES:\nHi.\nEND');
const lk = Object.values(looked.broadcastGraph.nodes).filter((n) => n.look);
if (lk.length !== 1 || lk[0].name !== 'Jules Vane' || lk[0].look.sex !== 'female' || !/coveralls/.test(lk[0].look.text) || looked.broadcastGraph.nodes[looked.broadcastGraph._start].next !== 'bsm_look_0') bad.push(`::cast looks: ${JSON.stringify(lk)}`);
const looked2 = compileBsm('::actors\n@actor npc_frank\n@alias npc_frank FRANK\n@look FRANK male bald, a black leather jacket\n::endactors\nFRANK:\nHi.\nEND');
if (!Object.values(looked2.broadcastGraph.nodes).some((n) => n.look && n.npc_id === 'npc_frank' && n.look.sex === 'male')) bad.push('@look in ::actors');
// faces read off the words (npc-acts.js moodOfLine / moodOfSpeech): a stage direction's feeling lands on its
// beat and on that person's next line; a shout is angry; a MOOD outranks the carried one
for (const [line, want] of [['sighs.', 'tired'], ['glares at Nan.', 'angry'], ['laughs.', 'laughing'], ['folds her arms.', 'stern'], ['sips her tea.', null], ['starts the car.', null]]) if (moodOfLine(line) !== want) bad.push(`moodOfLine "${line}": ${moodOfLine(line)}, want ${want}`);
for (const [line, want] of [['GET OUT OF MY HOUSE!', 'angry'], ['You what?!', 'surprised'], ['He is NOT coming.', null], ['Out!!', 'angry']]) if (moodOfSpeech(line) !== want) bad.push(`moodOfSpeech "${line}": ${moodOfSpeech(line)}, want ${want}`);
const felt = sequenceFromBsm(compileBsm('::actors\n@actor npc_gil\n@alias npc_gil GIL\n@actor npc_dot\n@alias npc_dot DOT\n::endactors\nACTION npc_gil sighs.\nGIL:\nHe is coming at four.\nDOT:\nWHAT DO YOU MEAN FOUR!\nMOOD DOT smug\nACTION npc_dot laughs.\nDOT:\nFine.\nSCREEN main weather\nGIL:\nRight.\nEND'), { id: 'seq_f', set: 's' });
const fb = felt.beats.map((b) => ({ say: b.say?.lines?.[0], face: b.face, screens: b.screens }));
if (fb[0]?.face?.a !== 'tired' || fb[1]?.face?.a !== 'tired' || fb[2]?.face?.b !== 'angry' || fb[3]?.face?.b !== 'laughing' || fb[4]?.face?.b !== 'smug' || fb[5]?.screens?.main !== 'weather' || fb[4]?.screens) bad.push(`faces and screens off a script: ${JSON.stringify(fb)}`);
const scr = compileBsm('SCREEN left off\nSCREEN middle weather\nEND');
if (JSON.stringify(Object.values(scr.broadcastGraph.nodes).filter((n) => n.screens).map((n) => n.screens)) !== '[{"left":""}]' || scr._debug.unknownDirectives[0] !== 'SCREEN middle weather') bad.push(`SCREEN: ${JSON.stringify(scr.broadcastGraph.nodes)}`);
// every direction track airs a real broadcast, and its every role is cast by name or npc id
const tracks = new Map();
for (const f of readdirSync(join(ROOT, 'content/media_graphics'))) { const r = JSON.parse(readFileSync(join(ROOT, 'content/media_graphics', f), 'utf8')); if (r.type === 'sequence') { const d = JSON.parse(r.content); if (d.airs) tracks.set(d.id, d); } }
for (const t of tracks.values()) {
  let bc = null;
  try { bc = JSON.parse(readFileSync(join(ROOT, `content/media_broadcasts/${t.airs}.json`), 'utf8')); } catch { bad.push(`${t.id} airs ${t.airs}, which isn't a broadcast`); continue; }
  for (const [r, v] of Object.entries(t.roles || {})) if (!v.label && !v.npc) bad.push(`${t.id}: role ${r} has no name or npc to find on the stage`);
  if (!t.beats.some((b) => b.say?.lines?.length)) bad.push(`${t.id}: no spoken beats to follow`);
  if (!bc.broadcast_graph) bad.push(`${t.id}: ${t.airs} has no script`);
}
if (!tracks.size) bad.push('no direction tracks (sequences with airs)');
const tf = trackFor(new Map([['x', { type: 'sequence', content: JSON.stringify({ id: 'x', airs: 'bc_y', roles: {}, beats: [{ id: 'b1' }] }) }]]), 'bc_y');
if (tf?.id !== 'x' || trackFor(new Map(), 'bc_y')) bad.push(`trackFor: ${JSON.stringify(tf)}`);
if (actNamed('LENS') !== 'lens' || actNamed('sitback') !== 'sitBack' || actNamed('auto') || actNamed('nonsense')) bad.push('actNamed');

if (bad.length) { for (const b of bad) console.error(`sequence: ${b}`); process.exit(1); }
console.log(`sequence ok: ${of('set').length} sets, ${of('sequence').length} sequences, ${of('show').length} shows, ${Object.keys(SET_PIECES).length} pieces`);
