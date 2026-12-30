// A FILM AS A REEL. A `.bsm` film with action lines (docs/bsm-format.md, "Action") read into a sequence that carries the
// whole picture: its sets, everybody's moves, every shot. The sequence `airs` the broadcast and is a `reel`, which is
// two promises: the text the server airs and the beats are the same script, in the same order, and each beat says how
// long it's on (reelGraph lays that over the script as it goes to air). So the TV and the Studio show the same film,
// and somebody who tunes in half way sees the room as an hour of fighting has left it.
//
// Pure: no DOM, no GL. The Studio, the build script and the gate read it, and the server uses reelGraph.

import { shotFault, needsFace } from './film-sight.js';
import { SEQ_FORMAT, parseCamLabel, lineSeconds, actNamed, ANGLES, CUTS, GFX, FRAMES, MOVES } from './sequence.js';
import { parseAction, castCue, statesOf, bodiesOn, bodyAt, cuesOf, cueSecs, warp, gunOf, hereOf, GAITS } from './stage-action.js';
import { moodOfSpeech } from './npc-acts.js';
import { MOODS } from './expressions.js';

const SAYS = /^(.+?) says, "([\s\S]*)"$/;
export const roleId = (label) => String(label || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

// A CAM line's shot. After the framing and whoever it's on it can say, in any order: `ROUND 35 2.2 1.5` (the camera
// stands 35° round from the way they're facing, 2.2 m off, 1.5 m up), `LOW`, `HIGH`, `TOP`, `FLOOR` or `EYE`,
// `DUTCH 12`, `FOCUS Ferrers` and `BY DISSOLVE`. CAM 2 CLOSE PUSH on Mags ROUND 30 2 LOW
export function filmShot(label, find) {
  let l = String(label || ''), m;
  const extra = {}, take = (re) => { m = re.exec(l); if (m) l = l.replace(re, ' '); return m; };
  if (take(/\sROUND\s+(-?\d+)(?:\s+(\d*\.?\d+))?(?:\s+(\d*\.?\d+))?(?=\s|$)/)) extra.round = [+m[1], ...(m[2] ? [+m[2]] : []), ...(m[3] ? [+m[3]] : [])];
  if (take(/\sDUTCH\s+(-?\d+)(?=\s|$)/)) extra.roll = +m[1];
  if (take(/\sFOCUS\s+(\S+)(?=\s|$)/)) extra.focus = find(m[1]) || m[1];
  if (take(/\sBY\s+([A-Z]+)(?=\s|$)/)) extra.cut = m[1].toLowerCase();
  if (take(/\s(LOW|HIGH|TOP|FLOOR|EYE)(?=\s|$)/)) extra.angle = m[1].toLowerCase();
  const c = parseCamLabel(l.replace(/\s+/g, ' ').trim());
  if (!c) return null;
  // `on Mags Kosta` is the two of them, when neither word is part of one name
  const both = !c.ons && !find(c.on) ? String(c.on).split(/\s+/).map(find) : [], names = c.ons || (both.length > 1 && both.every(Boolean) ? both : [c.on]);
  const on = names.map((w) => find(w) || w).filter(Boolean);
  return { cam: c.cam, frame: c.frame, move: c.move, on: on.length > 1 ? on : on[0] || '', ...(c.speed ? { speed: c.speed } : {}), ...extra };
}

// The film as { seq, problems }. CAM lines, cues, moods and graphics gather until something airs (a line of dialogue, a
// line of narration, or a WAIT), and that's a beat. A WAIT straight after narration is how long that beat is on.
export function filmFromBsm(compiled, { id = 'seq_new', name = '', airs = '', set = '' } = {}) {
  const nodes = compiled?.broadcastGraph?.nodes || {}, roles = {}, byName = new Map(), beats = [], problems = [];
  const addRole = (label, full, look = {}) => { const r = roleId(label); if (!roles[r]) { roles[r] = { mark: r, label: full, ...look }; for (const k of [label, full]) byName.set(String(k).toLowerCase(), r); } return r; };
  for (const c of compiled?.filmScript?.cast || []) addRole(c.label, c.name, { ...(c.sex ? { sex: c.sex } : {}), ...(c.look ? { look: c.look } : {}) });
  // a name, its label, or its first or last word when only one person has it
  const find = (w) => {
    const l = String(w || '').trim().toLowerCase();
    if (!l) return '';
    if (byName.has(l)) return byName.get(l);
    const hit = Object.entries(roles).filter(([, v]) => v.label.toLowerCase().split(/\s+/).includes(l));
    return hit.length === 1 ? hit[0][0] : '';
  };
  const names = () => [...byName.keys()];
  let shot = { cam: 'cam1', frame: 'wide', move: 'none' }, called = false, n = 0, inSet = set;
  const moods = {}, fresh = () => ({ cues: [], gfx: [], dress: [], act: {}, shot: {}, cut: '', set: '', wall: undefined, screens: null, id: '' });
  let p = fresh();
  const SETTLE = { snap: 'none', whip: 'none', jolt: 'none', drop: 'floor', rise: 'none', tilt: 'none', dolly: 'none', topple: 'none' };
  const push = (b, node) => {
    const s = { ...shot, ...p.shot, cut: p.cut || shot.cut || 'cut' };
    beats.push({
      id: p.id || `b${++n}`, node, ...(p.set ? { set: p.set } : {}), shot: s, ...(called ? {} : { auto: true }), gfx: p.gfx,
      ...(Object.keys(moods).length || b.face ? { face: { ...moods, ...b.face } } : {}), ...(Object.keys(p.act).length ? { act: p.act } : {}),
      ...(p.dress.length ? { dress: p.dress } : {}), ...(p.wall !== undefined ? { wallText: p.wall } : {}), ...(p.screens ? { screens: p.screens } : {}),
      ...(p.gate ? { gate: true } : {}), ...(p.cues.length ? { cues: p.cues } : {}), ...(b.say ? { say: b.say } : {}), ...(b.note ? { note: b.note } : {}), ...(b.hold ? { hold: b.hold } : {}), ...(b.pose ? { pose: b.pose } : {}),
    });
    const { cut, ...rest } = shot;
    shot = SETTLE[rest.move] ? { ...rest, move: SETTLE[rest.move] } : rest;
    called = false; p = fresh();
    return beats[beats.length - 1];
  };
  const seen = new Set();
  let last = null;   // the narration a WAIT can lengthen
  for (let nid = compiled?.broadcastGraph?._start; nid && !seen.has(nid); nid = nodes[nid]?.next) {
    seen.add(nid);
    const nd = nodes[nid];
    if (!nd) break;
    const was = last; last = null;
    if (nd.type === 'camera_cut') {
      const c = filmShot(nd.label, find);
      if (c) { shot = c; called = true; } else problems.push(`can't read "${nd.label}"`);
    } else if (nd.type === 'staging' && nd.action) {
      const c = parseAction(nd.action, names());
      if (!c || c.error) { problems.push(`"${nd.action}": ${c?.error || 'not an action line'}`); continue; }
      if (c.k === 'cut') p.cut = c.cut;
      else if (c.k === 'focus') p.shot.focus = find(c.to) || c.to;
      else if (c.k === 'dutch') p.shot.roll = c.deg;
      else if (c.k === 'angle') p.shot.angle = c.angle;
      else if (c.k === 'wall') p.wall = c.text;
      else if (c.k === 'beat') p.id = c.id;
      else if (c.k === 'set') { p.set = c.set; inSet = c.set; }
      else if (c.k === 'gfx') { if (!GFX[c.g.kind]) problems.push(`"${nd.action}": no graphic called ${c.g.kind}`); else p.gfx.push({ at: 0.3, for: 0, ...c.g }); } else p.cues.push(castCue(c, find));
    } else if (nd.type === 'staging' && nd.screens) p.screens = { ...(p.screens || {}), ...nd.screens };
    else if (nd.type === 'staging' && (nd.scene || nd.prop || nd.strike)) p.dress.push({ ...(nd.scene ? { scene: nd.scene, time: nd.time || '', weather: nd.weather || '' } : {}), ...(nd.prop ? { prop: nd.prop } : {}), ...(nd.strike ? { strike: nd.strike } : {}) });
    else if (nd.type === 'staging' && nd.name && (nd.mood || nd.mark || nd.anim)) {
      const r = find(nd.name) || addRole(nd.name, nd.name);
      if (nd.mood) { if (nd.mood === 'neutral') delete moods[r]; else if (MOODS.includes(nd.mood)) moods[r] = nd.i != null ? { m: nd.mood, i: nd.i } : nd.mood; else problems.push(`no mood called ${nd.mood}`); }
      if (nd.mark) p.cues.push({ k: 'place', who: r, to: nd.mark });
      if (nd.anim) { const a = actNamed(nd.anim); if (a) p.act[r] = a; else problems.push(`no act called ${nd.anim}`); }
    } else if (nd.type === 'overlay' && nd.overlayType === 'lower_third') p.gfx.push({ kind: 'lower', text: nd.text || '', sub: nd.subtext || '', at: 0.4, for: 5 });
    // a card or the credits hold the screen, so the picture can't run on into this beat by itself
    else if (nd.type === 'title_card' || nd.type === 'credits' || nd.type === 'tech_difficulties' || nd.type === 'overlay' && ['act_card', 'intermission', 'text_card'].includes(nd.overlayType)) p.gate = true;
    else if (nd.type === 'wait') { const d = +(nd.seconds ?? nd.duration) || 3; if (was) { was.hold = d; was.node2 = nid; } else push({ hold: d }, nid); } else if (nd.type === 'say' && nd.text && nd.style !== 'ambient') {
      const m = nd.style === 'verbatim' ? SAYS.exec(nd.text) : null;
      if (m) {
        const r = find(m[1]) || addRole(m[1], m[1]), f = !moods[r] && moodOfSpeech(m[2]);
        push({ say: { role: r, lines: [m[2]] }, ...(f ? { face: { [r]: f } } : {}) }, nid);
      } else if (nd.vo) push({ say: { role: '', lines: [nd.text] } }, nid);
      else last = push({ note: nd.text }, nid);
    }
  }
  if (p.cues.length || p.gfx.length) problems.push('the last lines of the script never air: nothing is said and nobody waits after them');
  const seq = { kind: 'sequence', format: SEQ_FORMAT, id, name: name || compiled?.meta?.name || id, set: beats[0]?.set || set, ...(airs ? { airs } : {}), reel: true, staged: true, roles, beats };
  // nobody's asked for these again
  for (const b of beats) if (b.shot.cut && !CUTS[b.shot.cut]) problems.push(`${b.id}: no cut called ${b.shot.cut}`);
  return { seq, problems };
}

// How long a beat's action runs, in the beat's own seconds (slow motion makes it longer).
export function actionSecs(beat, st, set) {
  let end = 0;
  const here = {};
  for (const c of cuesOf(beat)) {
    const b = c.who && c.who !== 'all' ? (here[c.who] ??= bodyAt(c.who, st, cuesOf(beat), 0, set)) : null, to = set?.marks?.[c.to];
    const dist = c.k === 'move' && b && to ? Math.hypot(b.at[0] - to.at[0], b.at[1] - to.at[1]) : null;
    if (['bed', 'burn', 'light', 'drive', 'place', 'slow'].includes(c.k) || (c.k === 'move' && c.loose)) continue;
    end = Math.max(end, (+c.at || 0) + cueSecs(c, { gun: gunOf(st.held[c.who]), dist }) + (c.k === 'fx' ? 1 : 0) + (c.down ? 1.2 : 0));
  }
  if (!end || !(beat.cues || []).some((c) => c.k === 'slow')) return end;
  let s = 0;
  while (s < 60 && warp(beat, s) < end) s += 0.1;
  return s;
}

// THE SHOTS NOBODY CALLED (`auto`). A line that follows on from the last with no CAM line keeps the shot while the same
// person's talking, and cuts to whoever answers: singles over the shoulder line, closer as the talk goes on, always
// from the same side of the two of them, so they go on looking at each other across the cut.
const LADDER = [['ots', 'drift'], ['medium', 'none'], ['close', 'drift'], ['medium', 'push'], ['close', 'none'], ['ots', 'none'], ['tight', 'push']];
// `sight` (film-sight.js createSight) keeps every shot to where the camera can see who it's on: a single nobody called
// takes the nearest angle with a clear view, and one the script did call is moved round only if a wall, a car or the back
// of somebody's head is in the way. `moved` is told about each of those: (beat, why, the shot it was). `keep` is beats to leave as the script called
// them, by id: a shot somebody has looked at and wants, smoke or no smoke.
const near180 = (a) => ((a % 360) + 540) % 360 - 180;
export function clearShot(sight, seq, b, st, set, shot, called) {
  const judge = (s) => { const seen = sight.sees(seq, b, st, set, s), v = Object.values(seen), me = b.say ? seen[b.say.role] : null; return { why: shotFault(b, seen, s), k: (v.length ? Math.min(...v.map((x) => x.seen)) : 1) + (me && needsFace(s) ? Math.min(0.35, me.face * 0.5) : 0) }; };
  const was = judge(shot);
  if (!was.why) return { shot, why: '' };
  const ons = [].concat(shot.on || []), many = ons.length > 1 && shot.frame !== 'ots', far = { wide: 4.2, two: 3, medium: 2.4, knees: 2.6 }[shot.frame] || 1.9, base = shot.round?.[0] ?? (many ? 80 : 30), tries = [];
  if (shot.frame === 'ots') { tries.push({ ...shot, round: [-(shot.round?.[0] || 1)] }); for (const d of [30, -30]) tries.push({ ...shot, frame: 'medium', on: ons[1], round: [d, 2.2] }); }
  // the set's other cameras first for the big shots, then round them by degrees, and closer in
  if (called && (shot.frame === 'wide' || many)) for (const cam of Object.keys(set.cameras || {})) if (cam !== shot.cam) { const { round, ...rest } = shot; void round; tries.push({ ...rest, cam }); }
  for (const d of [far, far * 0.75, far * 0.6]) for (const off of [0, -20, 20, -45, 45, -70, 70, -100, 100, -140, 140, 180]) tries.push({ ...shot, frame: shot.frame === 'ots' ? 'medium' : shot.frame, on: shot.frame === 'ots' ? ons[1] : shot.on, round: [Math.round(near180(base + off)), Math.round(d * 100) / 100, ...(shot.round?.[2] ? [shot.round[2]] : [])] });
  let best = null;
  for (const s of tries) { const j = judge(s); if (!j.why && j.k > 0.8) return { shot: s, why: was.why }; if (!best || j.k > best.k) best = { shot: s, k: j.k }; }
  return best && best.k > was.k + 0.1 ? { shot: best.shot, why: was.why } : { shot, why: was.why };
}
export function coverFilm(seq, sets, { sight = null, moved = null, keep = null } = {}) {
  const states = statesOf(seq.beats, sets, seq.set);
  let on = '', other = '', n = 0, side = 1, inSet = '';
  seq.beats.forEach((b, i) => {
    const st = states[i], set = sets[st.set];
    if (st.set !== inSet) { inSet = st.set; on = other = ''; n = 0; }
    const who = b.say?.role || '';
    if (!b.auto) {
      on = who;
      if (sight && set && !keep?.has(b.id)) { const c = clearShot(sight, seq, b, st, set, b.shot, true); if (c.why) { moved?.(b, c.why, b.shot, c.shot); b.shot = c.shot; } }
      return;
    }
    delete b.auto;
    if (!who || !set) return;
    const P = bodiesOn(st, b, 0, set), me = P[who];
    if (!me || me.gone) { if (sight) b.shot = clearShot(sight, seq, b, st, set, b.shot, false).shot; return; }   // a voice on the radio: stay with whoever's hearing it
    if (who === on && n++ % 3) { if (sight) b.shot = clearShot(sight, seq, b, st, set, b.shot, false).shot; return; }
    const near = Object.entries(P).filter(([r, q]) => r !== who && !q.gone).map(([r, q]) => [r, Math.hypot(q.at[0] - me.at[0], q.at[1] - me.at[1])]).sort((a, c) => a[1] - c[1]);
    if (on && on !== who && P[on]) other = on; else if (!P[other] || other === who) other = near[0]?.[0] || '';
    const o = P[other], far = o ? Math.hypot(o.at[0] - me.at[0], o.at[1] - me.at[1]) : 9;
    if (on !== who) n++;
    let [frame, move] = LADDER[n % LADDER.length];
    if (frame === 'ots' && (far > 3.2 || far < 0.6 || o?.low || me.low)) frame = 'medium';
    // the side of the line between them the camera keeps to: the one nearer the front of the set
    let deg = 32;
    if (o) {
      const line = Math.atan2(o.at[0] - me.at[0], o.at[1] - me.at[1]), a = line + side * 0.6, z = (q) => me.at[1] + Math.cos(q) * 2;
      if (on !== who && n <= 1) side = z(line + 0.6) <= z(line - 0.6) ? 1 : -1;
      deg = Math.round(((line + side * 0.6 - me.yaw) * 180 / Math.PI + 540) % 360 - 180);
      void a;
    }
    b.shot = { cam: b.shot.cam, frame, move, speed: 'slow', on: frame === 'ots' ? [other, who] : who, round: [frame === 'ots' ? -side : deg, frame === 'medium' ? 2.4 : 1.9], cut: b.shot.cut || 'cut' };
    if (sight) b.shot = clearShot(sight, seq, b, st, set, b.shot, false).shot;
    on = who;
  });
  for (const b of seq.beats) delete b.auto;
  return seq;
}

// Every beat's time on air, in seconds: its line read out, its action played through, and what the script asked for.
export function reelSeconds(seq, sets) {
  const states = sets ? statesOf(seq.beats, sets, seq.set) : null;
  return seq.beats.map((b, i) => {
    const act = states ? actionSecs(b, states[i], sets[states[i].set]) : 0, said = b.say ? lineSeconds(b.say.lines[0]) + (b.pad || 0) : 0;
    return Math.max(0.5, said, b.hold || (b.say ? 0 : 3), b.say || !b.hold ? act : 0);
  });
}

// ...and written on them, as `secs`.
export function timeReel(seq, sets) { reelSeconds(seq, sets).forEach((s, i) => { seq.beats[i].secs = Math.round(s * 100) / 100; }); return seq; }

// THE SCRIPT'S GRAPH AS THE REEL PLAYS IT: each beat's own node held for the beat, with a node ahead of it that tells
// the 3-D picture which beat this is (`cue`). `graph` is the server's form, nodes with `data` and a list of edges.
// Anything that doesn't match (the script edited and the reel not made again) is left as the script has it.
export function reelGraph(graph, reel) {
  if (!graph?.nodes || !reel?.beats?.length) return graph;
  const nodes = { ...graph.nodes }, edges = (graph.edges || []).slice(), into = new Map();
  edges.forEach((e, i) => { if (!into.has(e.toNode)) into.set(e.toNode, []); into.get(e.toNode).push(i); });
  for (const b of reel.beats) {
    const nd = nodes[b.node], text = String(nd?.data?.text || '');
    if (!nd || (b.say && !text.includes(b.say.lines[0])) || (b.note && text !== b.note)) continue;
    const ms = Math.round((b.secs || b.hold || 3) * 1000);
    nodes[b.node] = nd.type === 'wait' ? { ...nd, data: { ...nd.data, seconds: ms / 1000, holdMs: ms } } : { ...nd, data: { ...nd.data, holdMs: ms } };
    if (b.node2 && nodes[b.node2]) nodes[b.node2] = { ...nodes[b.node2], data: { ...nodes[b.node2].data, seconds: 0, holdMs: 0 } };
    const cid = `reel_${b.id}`;
    nodes[cid] = { type: 'staging', data: { cue: b.id, ...(b.gate ? { gate: true } : {}) } };
    for (const i of into.get(b.node) || []) edges[i] = { ...edges[i], toNode: cid };
    edges.push({ fromNode: cid, fromPort: 'next', toNode: b.node });
  }
  // What the reel already holds comes out of the walk (a CAM line, an action, a mark, a screen), and a caption or a
  // song takes no time of its own: the picture goes on under it. A MOOD stays, since the voices take it from the walk.
  const on = new Map(edges.filter((e) => e.fromPort === 'next').map((e) => [e.fromNode, e.toNode])), gone = new Set();
  for (const [id, nd] of Object.entries(nodes)) {
    const d = nd.data || {};
    if ((nd.type === 'staging' && !d.cue && !d.mood && !d.look) || (nd.type === 'camera_cut' && !d.zone_id)) gone.add(id);
    else if (nd.type === 'music' || (nd.type === 'overlay' && d.overlayType === 'lower_third')) nodes[id] = { ...nd, data: { ...d, holdMs: 0 } };
  }
  const past = (id) => { while (gone.has(id)) id = on.get(id); return id; };
  for (const id of gone) delete nodes[id];
  return { ...graph, nodes, edges: edges.filter((e) => !gone.has(e.fromNode)).map((e) => (gone.has(e.toNode) ? { ...e, toNode: past(e.toNode) } : e)).filter((e) => e.toNode), _start: past(graph._start), _reel: reel.id || true };
}

export { FRAMES, MOVES, ANGLES, GAITS, hereOf };
