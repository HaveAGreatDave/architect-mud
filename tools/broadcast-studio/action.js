// THE ACTION DESK. What the Studio has for a staged sequence, one whose people are put on marks and moved about: where
// everybody is in a beat and the plan to move them on, the cues (guns, blows, stunts, fire, glass, cars, slow motion), a
// line typed in the script's own words, ready-made set pieces, whether the camera can see who it's on, and a whole film
// read out of a .bsm. The forms come off stage-action.js's CUES and SET_PIECE_KITS, so a new cue or kit needs nothing
// here. studio.js owns the page; this only adds to its inspector. See README.md, "Action".

import { CUES, TABLES, VEHICLES, SET_PIECE_KITS, parseAction, castCue, cueLine, checkCues, statesOf, bodiesOn, cuesOf, isStaged, hereOf, markOf, kitBeats } from '/client/shared/stage-action.js';
import { filmFromBsm, coverFilm, clearShot, timeReel } from '/client/shared/film-reel.js';
import { createSight, shotFault } from '/client/shared/film-sight.js';
import { ANGLES, GFX, resolveSet, shotCamera } from '/client/shared/sequence.js';
import { buildSet, SET_PIECES } from '/client/game/js/panels/gl/set-mesh.js';
import { createMovers } from '/client/game/js/panels/gl/set-action.js';
import { createBatch } from '/client/game/js/panels/gl/ballpark-mesh.js';
import { BUILTINS, ACTION_LOOPS } from '/client/shared/action-sfx.js';

const GAIT_PICK = [['walk', 'walks there'], ['run', 'runs there'], ['sneak', 'creeps there'], ['hurry', 'hurries there'], ['limp', 'limps there'], ['back', 'backs away to it'], ['crawl', 'crawls there'], ['place', 'is there from the start']];

export function createActionDesk({ S, h, field, selectInput, numberInput, textInput, touch, history, status, uid, docsOf, redraw, refresh }) {
  // ── The sets a sequence goes to ──
  // Built once each and kept while their file reads the same, so a set's walls aren't worked out again for every edit.
  const kept = new Map();
  function setOf(id) {
    const raw = S.docs.get(id);
    if (!raw) return null;
    const key = JSON.stringify([raw, raw.base ? S.docs.get(raw.base) : 0]), was = kept.get(id);
    if (was?.key === key) return was.set;
    const set = resolveSet(raw, (k) => S.docs.get(k));
    kept.set(id, { key, set });
    return set;
  }
  const setsOf = (seq) => Object.fromEntries([...new Set([seq.set, ...(seq.beats || []).map((b) => b.set)])].filter(Boolean).map((id) => [id, setOf(id)]).filter(([, s]) => s));
  const statesNow = (seq) => statesOf(seq.beats, setsOf(seq), seq.set);
  const staged = (seq) => isStaged(seq);
  // who's on the set in a beat, at either end of it
  const hereNow = (seq, i) => { const st = statesNow(seq)[i], set = setOf(st?.set || seq.set), b = seq.beats[i]; return new Set(!set || !b ? [] : [0, b.secs || b.hold || 3].flatMap((s) => Object.entries(bodiesOn(st, b, s, set)).filter(([, q]) => !q.gone).map(([r]) => r))); };
  // the cast the player's given: only whoever's a person in the game, since the rest are drawn from the sequence itself
  const castOf = (seq) => Object.fromEntries(Object.entries(seq.roles || {}).filter(([, r]) => r.npc && !r.figure && !r.look).map(([k, r]) => [k, S.npcs.find((n) => n.id === r.npc) || null]).filter(([, n]) => n));
  const setAt = (seq, i) => { if (!seq || !staged(seq)) return null; const st = statesNow(seq)[i]; return setOf(st?.set || seq.set); };
  function retime(seq) { if (staged(seq)) timeReel(seq, setsOf(seq)); }

  // ── What the camera can see ──
  const movers = new Map();
  const sight = createSight({
    build: (set) => { const { room } = buildSet(set); return [room.solid, room.textured, room.screen].filter((b) => b?.data); },
    moving: (set, X) => { let m = movers.get(set); if (!m) movers.set(set, m = createMovers(set)); const b = createBatch(4096); m.draw(b, createBatch(256), X, []); return [b]; },
  });
  const nameOf = (seq) => (r) => seq.roles?.[r]?.label || r;
  function viewLine(seq, b, st, set) {
    if (!set || ![].concat(b.shot?.on || []).some((r) => seq.roles?.[r])) return null;
    let why = '';
    try { why = shotFault(b, sight.sees(seq, b, st, set)); } catch (e) { why = `couldn't check it: ${e.message}`; }
    for (const [r, v] of Object.entries(seq.roles || {})) why = why.replace(new RegExp(`\\b${r}\\b`), v.label || r);
    if (!why) return h('p', { class: 'hint good' }, '✓ The camera can see who it’s on');
    return h('div', { class: 'row-actions sight' }, h('span', { class: 'bad' }, why[0].toUpperCase() + why.slice(1)),
      h('button', { title: 'Move the camera round to the nearest angle with a clear view', onclick: () => {
        history.checkpoint();
        const c = clearShot(sight, seq, b, st, set, b.shot, true);
        if (c.shot === b.shot) { status('Nowhere on this set sees them better. Move somebody, or try another framing.', 'bad'); history.commit(); return; }
        b.shot = c.shot; touch(seq); history.commit(); redraw();
      } }, 'Find a clear shot'));
  }

  // ── The shot's extra controls ──
  function shotFields(seq, b, subjects, after) {
    const shot = b.shot, again = () => { after(); redraw({ inspector: true }); };
    const box = { round: shot.round?.[0] ?? '', dist: shot.round?.[1] ?? '', high: shot.round?.[2] ?? '' };
    const write = () => {
      if (box.round === '' || box.round == null) delete shot.round;
      else shot.round = [+box.round, +box.dist || 2.2, ...(box.high === '' || box.high == null ? [] : [+box.high])];
      again();
    };
    const num = (k, step, title) => h('input', { type: 'number', step, value: box[k], title, onchange: (e) => { box[k] = e.target.value; write(); } });
    const pick = { focus: shot.focus || '', angle: shot.angle || '' };
    const setOr = (k) => { if (pick[k]) shot[k] = pick[k]; else delete shot[k]; again(); };
    return [
      h('div', { class: 'two' },
        field('Angle', selectInput(pick, 'angle', [['', 'The camera’s own'], ...Object.entries(ANGLES).filter(([k]) => k).map(([k, v]) => [k, v.label || k])], () => setOr('angle'), seq)),
        field('Tilted (degrees)', h('input', { type: 'number', step: 1, min: -40, max: 40, value: shot.roll ?? '', onchange: (e) => { if (+e.target.value) shot.roll = +e.target.value; else delete shot.roll; touch(seq); again(); } })),
        field('Focus pulls to', selectInput(pick, 'focus', [['', 'Whoever it’s on'], ...subjects], () => setOr('focus'), seq)),
        field('Seconds on screen', h('input', { type: 'text', value: b.secs ? `${b.secs.toFixed(1)}` : 'its line', disabled: true, title: 'Its line, or its action if that’s longer' }))),
      field('Camera goes round them: degrees off their face, metres away, height', h('div', { class: 'three' }, num('round', 5, 'Degrees round from in front of them. Empty is where the camera stands.'), num('dist', 0.1, 'Metres away'), num('high', 0.1, 'Metres up. Empty is their eyes.'))),
    ];
  }

  // ── A cue's form ──
  function options(f, c, seq, set) {
    const roles = Object.keys(seq.roles || {}).map((r) => [r, seq.roles[r].label || r]);
    const marks = Object.entries(set?.marks || {}).map(([k, m]) => [k, m.label && m.label !== k ? `${k}: ${m.label}` : k]);
    const pieces = (set?.pieces || []).filter((p) => p.pid || p.part).map((p) => [p.pid || p.part, `${p.pid || p.part}: ${(SET_PIECES[p.type]?.label || p.type).toLowerCase()}`]);
    const own = (list) => { const v = c[f.k]; return v && !list.some(([k]) => k === v) ? [[v, `Spot ${v}`], ...list] : list; };
    const none = [['', '(none)']];
    if (f.type === 'role') return [...none, ...roles, ...(f.k === 'who' && !['fight', 'shoot', 'place'].includes(c.k) ? [['all', 'Everybody here']] : [])];
    if (f.type === 'mark') return own([...none, ...marks]);
    if (f.type === 'piece') return own([...none, ...pieces]);
    if (f.type === 'target') return own([...none, ...roles, ...(['turn', 'look', 'shoot', 'aim'].includes(c.k) ? [['camera', 'The camera']] : []), ...(c.k === 'look' ? [['nobody', 'Nobody']] : []), ...marks.map(([k, l]) => [k, `Mark ${l}`]), ...pieces.map(([k, l]) => [k, `Piece ${l}`])]);
    if (f.type === 'vehicle') return [...none, ...Object.entries(VEHICLES).map(([k, v]) => [k, v.label || k])];
    if (f.type === 'table') { const t = Object.entries(TABLES[f.table]).map(([k, v]) => [k, v?.label || k]); return t.some(([k]) => !k) ? t : [...none, ...t]; }
    const loops = new Set(Object.keys(Array.isArray(ACTION_LOOPS) ? Object.fromEntries(ACTION_LOOPS.map((k) => [k, 1])) : ACTION_LOOPS)), isLoop = (d) => loops.has(d.id) || /_bed$/.test(d.id);
    if (f.type === 'sound' || f.type === 'bed') return own([...none, ...BUILTINS.filter((d) => isLoop(d) === (f.type === 'bed')).map((d) => [d.id, d.name || d.id])]);
    return null;
  }
  let heard = '';
  function listen(id) {
    const E = globalThis.AudioEngine, d = BUILTINS.find((x) => x.id === id);
    if (!E || !d) return;
    if (heard) { E.stopLoop(heard); const was = heard; heard = ''; if (was === id) return; }
    if (/_bed$/.test(id)) { E.loopSound(d, { gain: 1 }); heard = id; setTimeout(() => { if (heard === id) { E.stopLoop(id); heard = ''; } }, 6000); } else E.playSfx(d, 1);
  }
  function cueField(f, c, seq, set, after, reshape) {
    if (f.type === 'check') return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!c[f.k], onchange: (e) => { if (e.target.checked) c[f.k] = true; else delete c[f.k]; touch(seq); after(); } }), ` ${f.label}`);
    if (f.type === 'number') return field(f.label, numberInput(c, f.k, after, seq));
    if (f.type === 'text') return field(f.label, textInput(c, f.k, after, seq));
    const sel = selectInput(c, f.k, options(f, c, seq, set), () => { if (c[f.k] === '') delete c[f.k]; reshape(); }, seq);
    return field(f.label, f.type === 'sound' || f.type === 'bed' ? h('div', { class: 'with' }, sel, h('button', { title: 'Hear it', onclick: () => listen(c[f.k]) }, '♪')) : sel);
  }

  // Turn an ordinary sequence into a staged one: everybody who had a mark is put on it in the first beat, since from here
  // on only people a cue has placed are there.
  function stage(seq) {
    if (staged(seq)) return;
    const set = setOf(seq.set), first = seq.beats[0];
    seq.staged = true;
    first.cues = [...Object.entries(seq.roles || {}).filter(([, r]) => markOf(set, r.mark)).map(([k, r]) => ({ k: 'place', who: k, to: r.mark })), ...(first.cues || [])];
  }
  function addCues(seq, b, cues) {
    history.checkpoint(); stage(seq); (b.cues = b.cues || []).push(...cues); retime(seq); touch(seq); history.commit(); redraw();
  }

  // ── A line in the script's own words ──
  const finder = (seq) => (w) => {
    const l = String(w || '').trim().toLowerCase(), all = Object.entries(seq.roles || {});
    const hit = all.find(([k, r]) => k.toLowerCase() === l || String(r.label || '').toLowerCase() === l);
    if (hit) return hit[0];
    const part = all.filter(([, r]) => String(r.label || '').toLowerCase().split(/\s+/).includes(l));
    return part.length === 1 ? part[0][0] : '';
  };
  function typed(seq, b, line) {
    const names = Object.entries(seq.roles || {}).flatMap(([k, r]) => [k, r.label]).filter(Boolean), c = parseAction(line, names), find = finder(seq);
    if (!c) return 'That isn’t an action line. They start with a word in capitals: RUN Mags cover, BLAST lift big, SLOWMO 0.3 for 2s.';
    if (c.error) return c.error;
    const own = { focus: () => { b.shot.focus = find(c.to) || c.to; }, dutch: () => { b.shot.roll = c.deg; }, angle: () => { b.shot.angle = c.angle; }, cut: () => { b.shot.cut = c.cut; }, wall: () => { b.wallText = c.text; }, set: () => { b.set = c.set; }, beat: () => { b.id = c.id; }, gfx: () => { (b.gfx = b.gfx || []).push({ at: 0.3, for: 0, ...c.g }); } }[c.k];
    if (c.k === 'angle' && !ANGLES[c.angle]) return `No angle called ${c.angle}`;
    if (c.k === 'set' && !S.docs.get(c.set)) return `No set called ${c.set}`;
    if (c.k === 'gfx' && !GFX[c.g.kind]) return `No graphic called ${c.g.kind}`;
    if (c.k === 'beat' && seq.beats.some((x) => x !== b && x.id === c.id)) return `There’s a beat called ${c.id} already`;
    if (own) { history.checkpoint(); own(); retime(seq); touch(seq); history.commit(); redraw(); return ''; }
    const cue = castCue(c, find), bad = checkCues({ cues: [cue] }, seq, setAt(seq, S.beat) || setOf(seq.set));
    if (bad.length) return bad[0];
    addCues(seq, b, [cue]);
    return '';
  }

  // ── The action group ──
  function actionGroup(seq, b, st, set, after) {
    const name = nameOf(seq), box = h('div', { class: 'group action' }, h('h4', {}, 'Action', (b.cues || []).length ? h('span', { class: 'row-actions' }, h('button', { title: 'Copy this beat’s action as script lines, for the .bsm', onclick: () => { navigator.clipboard?.writeText(cuesOf(b).map((c) => cueLine(c, name)).join('\n')).then(() => status('Copied as script lines'), () => status('The browser wouldn’t copy it', 'bad')); } }, 'Copy as script')) : null));
    if (!staged(seq)) box.append(h('p', { class: 'hint' }, 'Nobody moves in this sequence yet. The first action you add puts everybody on their marks at the start, and from then on they stay where the action leaves them.'));
    const bad = h('ul', { class: 'problems' });
    const check = () => { const list = checkCues(b, seq, set); bad.replaceChildren(...list.map((p) => h('li', {}, p))); bad.hidden = !list.length; };
    const order = (b.cues || []).map((c, i) => [c, i]).sort((x, y) => (x[0].at || 0) - (y[0].at || 0) || x[1] - y[1]);
    for (const [c, i] of order) {
      const row = CUES[c.k], line = h('code', {}, cueLine(c, name)), open = S.cue === c;
      const changed = () => { line.textContent = cueLine(c, name); retime(seq); check(); after(); };
      const card = h('div', { class: `gfx-card cue${open ? ' open' : ''}` },
        h('header', {}, h('button', { class: 'fold', title: open ? 'Close' : 'Change it', onclick: () => { S.cue = open ? null : c; redraw({ inspector: true }); } }, `${row?.icon || ''} ${row?.label || c.k}`),
          h('span', { class: 'when' }, c.at > 0 ? `${c.at}s` : ''),
          h('button', { title: 'Take it out', onclick: () => { history.checkpoint(); b.cues.splice(i, 1); if (!b.cues.length) delete b.cues; retime(seq); touch(seq); history.commit(); redraw(); } }, '✕')), line);
      if (open && row) card.append(h('div', { class: 'cue-form' }, row.fields.map((f) => cueField(f, c, seq, set, changed, () => { changed(); redraw({ inspector: true }); }))));
      box.append(card);
    }
    box.append(bad); check();
    const says = h('p', { class: 'hint bad' });
    const type = h('input', { type: 'text', placeholder: 'or type it: RUN Mags cover over 2s', title: 'An action line, as the script has them (docs/bsm-format.md, Action). Enter adds it.', onkeydown: (e) => { if (e.key !== 'Enter' || !e.target.value.trim()) return; e.preventDefault(); const why = typed(seq, b, e.target.value.trim()); says.textContent = why; if (!why) e.target.value = ''; } });
    const groups = new Map();
    for (const [k, row] of Object.entries(CUES)) { if (!groups.has(row.group)) groups.set(row.group, []); groups.get(row.group).push([k, row]); }
    const guess = (k, row) => {
      const c = { k, ...structuredClone(row.make || {}) }, on = [].concat(b.shot?.on || []).filter((r) => seq.roles?.[r]), roles = Object.keys(seq.roles || {}), marks = Object.keys(set?.marks || {});
      for (const f of row.fields) {
        if (c[f.k] != null) continue;
        if (f.k === 'who') c.who = on[0] || b.say?.role || roles[0] || '';
        else if (f.type === 'role') c[f.k] = on.find((r) => r !== c.who) || roles.find((r) => r !== c.who) || '';
        else if (f.type === 'target') c[f.k] = k === 'fx' || k === 'burn' ? marks[0] || '' : on.find((r) => r !== c.who) || roles.find((r) => r !== c.who) || 'camera';
        else if (f.type === 'mark' && k !== 'stunt') c[f.k] = marks[0] || '';
        else if (f.type === 'piece') c[f.k] = (set?.pieces || []).find((p) => ['lift_doors', 'slide_door', 'vault_door'].includes(p.type) && p.pid)?.pid || '';
        else if (f.type === 'vehicle') c[f.k] = Object.keys(VEHICLES)[0];
        else if (k === 'drive' && f.k === 'id') c.id = 'car1';
      }
      return c;
    };
    for (const [g, rows] of groups) box.append(h('div', { class: 'gfx-add' }, h('span', { class: 'hint' }, g), rows.map(([k, row]) => h('button', { title: row.label, onclick: () => { const c = guess(k, row); S.cue = c; addCues(seq, b, [c]); } }, `${row.icon} ${row.label}`))));
    box.append(type, says);
    return box;
  }

  // ── Who's where: a plan of the set to move people on ──
  const ink = ['#e8c070', '#7fd18a', '#39a0ff', '#ff8f7a', '#c39bff', '#6fd9d3', '#f2a6d0', '#c9d46a'];
  function blockingGroup(seq, b, st, set) {
    const W = 600, H = 400, c = h('canvas', { width: W, height: H, class: 'blocking', title: 'Drag somebody to where they go' });
    const w = set.room?.w || 10, d = set.room?.d || 8, k = Math.min(W / (w + 1), H / (d + 1.6)), g = c.getContext('2d');
    // +u is the screen's left through a camera, so the plan runs the same way
    const x = (u) => W / 2 - u * k, y = (v) => H - (v + 0.8) * k, U = (px) => (W / 2 - px) / k, V = (py) => (H - py) / k - 0.8;
    const secs = b.secs || b.hold || 3, first = bodiesOn(st, b, 0, set), last = bodiesOn(st, b, secs, set), ids = Object.keys(seq.roles || {}), col = (r) => ink[ids.indexOf(r) % ink.length];
    const here = ids.filter((r) => last[r] && !last[r].gone), pick = { how: S.gait || 'walk' };
    let drag = null;
    const draw = () => {
      g.clearRect(0, 0, W, H); g.fillStyle = '#0a0c12'; g.fillRect(0, 0, W, H);
      g.strokeStyle = '#3a4050'; g.lineWidth = 2; g.strokeRect(x(w / 2), y(d), w * k, d * k);
      for (const p of set.pieces || []) { const pw = p.w || 0.6, pd = p.depth || p.d || 0.3, yaw = ((p.yaw ?? 180) * Math.PI) / 180; g.save(); g.translate(x(p.at[0]), y(p.at[1])); g.rotate(-yaw); g.fillStyle = 'rgba(120,140,170,0.2)'; g.strokeStyle = p.pid ? '#5a6478' : '#333a48'; g.lineWidth = 1; g.fillRect(-pw * k / 2, -pd * k / 2, pw * k, pd * k); g.strokeRect(-pw * k / 2, -pd * k / 2, pw * k, pd * k); g.restore(); }
      g.font = '15px system-ui'; g.textAlign = 'center';
      for (const [id, m] of Object.entries(set.marks || {})) { g.fillStyle = '#4b5568'; g.beginPath(); g.arc(x(m.at[0]), y(m.at[1]), 4, 0, 7); g.fill(); if (drag) { g.fillStyle = '#7b879c'; g.fillText(id, x(m.at[0]), y(m.at[1]) - 8); } }
      const cam = shotCamera(set, seq, b.shot, 0.5, secs / 2, 1.6, null, null), r = 60;
      if (set.cameras?.[b.shot?.cam]) { const at = b.shot.round ? [cam.eye[0], cam.eye[2]] : set.cameras[b.shot.cam].at; g.fillStyle = 'rgba(57,160,255,0.16)'; g.beginPath(); g.moveTo(x(at[0]), y(at[1])); for (const q of [-0.4, 0.4]) g.lineTo(x(at[0]) - Math.sin(cam.yaw + q) * r, y(at[1]) - Math.cos(cam.yaw + q) * r); g.fill(); g.fillStyle = '#39a0ff'; g.fillRect(x(at[0]) - 6, y(at[1]) - 5, 12, 10); }
      for (const role of here) {
        const a = first[role] && !first[role].gone ? first[role] : last[role], z = drag?.role === role ? { ...last[role], at: drag.at } : last[role], far = Math.hypot(a.at[0] - z.at[0], a.at[1] - z.at[1]) > 0.15;
        g.strokeStyle = g.fillStyle = col(role); g.lineWidth = 2;
        if (far) { g.setLineDash([5, 5]); g.beginPath(); g.moveTo(x(a.at[0]), y(a.at[1])); g.lineTo(x(z.at[0]), y(z.at[1])); g.stroke(); g.setLineDash([]); g.beginPath(); g.arc(x(a.at[0]), y(a.at[1]), 7, 0, 7); g.stroke(); }
        g.beginPath(); g.arc(x(z.at[0]), y(z.at[1]), 10, 0, 7); g.fill();
        g.beginPath(); g.moveTo(x(z.at[0]), y(z.at[1])); g.lineTo(x(z.at[0]) - Math.sin(z.yaw) * 20, y(z.at[1]) - Math.cos(z.yaw) * 20); g.stroke();
        g.fillText((seq.roles[role].label || role).split(' ')[0], x(z.at[0]), y(z.at[1]) + 26);
      }
    };
    const spot = (e) => { const r = c.getBoundingClientRect(); return [U(((e.clientX - r.left) / r.width) * W), V(((e.clientY - r.top) / r.height) * H)]; };
    const markNear = (p) => { let best = '', q = 0.45; for (const [id, m] of Object.entries(set.marks || {})) { const n = Math.hypot(m.at[0] - p[0], m.at[1] - p[1]); if (n < q) { q = n; best = id; } } return best; };
    c.onpointerdown = (e) => {
      const p = spot(e); let role = '', q = 0.9;
      for (const r of here) { const n = Math.hypot(last[r].at[0] - p[0], last[r].at[1] - p[1]); if (n < q) { q = n; role = r; } }
      if (!role) return;
      c.setPointerCapture(e.pointerId); drag = { role, at: last[role].at.slice(), moved: false }; draw();
    };
    c.onpointermove = (e) => { if (!drag) return; const p = spot(e), m = markNear(p); drag.at = m ? set.marks[m].at.slice() : p; drag.mark = m; drag.moved = true; draw(); };
    c.onpointerup = () => {
      if (!drag) return;
      const { role, at, mark, moved } = drag; drag = null;
      if (!moved) { draw(); return; }
      send(role, mark || `${at[0].toFixed(1)},${at[1].toFixed(1)}`);
    };
    // a drag changes the move (or the mark) they have in this beat, and gives them one if they've none
    function send(role, to) {
      history.checkpoint();
      const how = pick.how, cues = b.cues = b.cues || [], has = cues.filter((q) => q.who === role && q.k === (how === 'place' ? 'place' : 'move')).pop();
      stage(seq);
      if (has) { has.to = to; if (how !== 'place') { has.how = how; delete has.via; } } else if (how === 'place') cues.unshift({ k: 'place', who: role, to }); else cues.push({ k: 'move', who: role, to, how });
      retime(seq); touch(seq); history.commit(); redraw();
    }
    const away = ids.filter((r) => !here.includes(r)), bring = h('select', { title: 'Put somebody else on the set in this beat', onchange: (e) => {
      const who = e.target.value; if (!who) return;
      const taken = here.map((r) => last[r].at), free = Object.entries(set.marks || {}).find(([, m]) => !(Math.abs(m.lift || 0) > 0.2) && !taken.some((q) => Math.hypot(q[0] - m.at[0], q[1] - m.at[1]) < 0.7));
      addCues(seq, b, [{ k: 'place', who, to: free?.[0] || '0,4' }]);
    } });
    bring.add(new Option(away.length ? 'Bring somebody on…' : 'Everybody’s on', ''));
    for (const r of away) bring.add(new Option(seq.roles[r].label || r, r));
    draw();
    const lit = hereOf(st).light;
    return h('div', { class: 'group' }, h('h4', {}, 'Who’s where'), c,
      h('div', { class: 'two' }, field('Drag somebody, and they', (() => { const s = h('select', { onchange: (e) => { S.gait = pick.how = e.target.value; } }); for (const [v, l] of GAIT_PICK) s.add(new Option(l, v, false, v === pick.how)); return s; })()), field('Others', bring)),
      h('p', { class: 'hint' }, `A ring is where they start and a dot where they finish. The blue wedge is the camera.${lit && lit !== 'normal' ? ` The light: ${(TABLES.LIGHTS[lit]?.label || lit).toLowerCase()}.` : ''}`));
  }

  // ── Ready-made set pieces ──
  function kitsGroup(seq, b, st, set) {
    const box = h('div', { class: 'group' }, h('h4', {}, 'Set pieces'), h('p', { class: 'hint' }, 'A ready-made stunt, dropped in after this beat as beats of its own. Change anything about it afterwards.'));
    const roles = Object.entries(seq.roles || {}).map(([k, r]) => [k, r.label || k]), marks = Object.entries(set?.marks || {}).map(([k, m]) => [k, m.label || k]), last = bodiesOn(st, b, b.secs || b.hold || 3, set), here = roles.filter(([r]) => last[r] && !last[r].gone).map(([r]) => r).sort((p, q) => (last[p].low ? 1 : 0) - (last[q].low ? 1 : 0));
    const add = h('div', { class: 'gfx-add' }), form = h('div', {});
    for (const [key, K] of Object.entries(SET_PIECE_KITS)) {
      const people = K.needs.filter((n) => n.type === 'role').length, piece = K.needs.find((n) => n.type === 'piece'), has = piece ? (set?.pieces || []).filter((p) => p.pid && (!piece.types || piece.types.includes(p.type))) : [];
      const why = roles.length < people ? `It needs ${people} people, and this sequence has ${roles.length}` : piece && !has.length ? `This set has nothing for “${piece.label.toLowerCase()}”` : '';
      add.append(h('button', { disabled: !!why, title: why || K.about, onclick: () => { S.kit = S.kit === key ? '' : key; show(); } }, `${K.icon} ${K.label}`));
    }
    function show() {
      form.replaceChildren();
      const K = SET_PIECE_KITS[S.kit];
      if (!K) return;
      const order = [...here, ...roles.map(([r]) => r).filter((r) => !here.includes(r))], picks = {}; let n = 0;
      for (const f of K.needs) {
        const words = new RegExp({ cover: 'cover|column|desk|pillar', edge: 'ledge|edge|over' }[f.k] || 'centre|center|front|stage', 'i');
        // somewhere to land goes with what they come through
        const from = f.type === 'mark' && (set?.pieces || []).find((p) => p.pid && p.pid === picks[K.needs.find((q) => q.type === 'piece')?.k]);
        if (from) { picks[f.k] = Object.entries(set.marks || {}).filter(([, m]) => Math.abs(m.lift || 0) < 0.2 && m.at[1] < from.at[1]).map(([k, m]) => [k, Math.abs(Math.hypot(m.at[0] - from.at[0], m.at[1] - from.at[1]) - 1.6)]).sort((p, q) => p[1] - q[1])[0]?.[0] || marks[0]?.[0] || ''; continue; }
        picks[f.k] = f.type === 'role' ? order[n++] || '' : f.type === 'mark' ? (marks.find(([k, l]) => words.test(k) || words.test(l)) || marks[0])?.[0] || '' : (set?.pieces || []).find((p) => p.pid && (!f.types || f.types.includes(p.type)))?.pid || '';
      }
      form.append(h('div', { class: 'gfx-card' }, h('header', {}, `${K.icon} ${K.label}`), h('p', { class: 'hint' }, K.about),
        K.needs.map((f) => field(f.label, (() => { const s = h('select', { onchange: (e) => { picks[f.k] = e.target.value; } }), list = f.type === 'role' ? roles : f.type === 'mark' ? marks : (set?.pieces || []).filter((p) => p.pid && (!f.types || f.types.includes(p.type))).map((p) => [p.pid, `${p.pid}: ${(SET_PIECES[p.type]?.label || p.type).toLowerCase()}`]); for (const [v, l] of list) s.add(new Option(l, v, false, v === picks[f.k])); return s; })())),
        h('button', { class: 'go', onclick: () => drop(S.kit, picks) }, 'Drop it in after this beat')));
    }
    function drop(key, picks) {
      if (picks.a && picks.a === picks.b) { status('Pick two different people', 'bad'); return; }
      history.checkpoint(); stage(seq);
      const beats = kitBeats(key, picks, set, bodiesOn(statesNow(seq)[S.beat], b, b.secs || b.hold || 3, set));
      beats.forEach((x, n) => { x.shot.on = [].concat(x.shot.on || []); seq.beats.splice(S.beat + 1 + n, 0, x); x.id = uid(seq); });
      // the same test the shots get: any whose view is blocked are moved round
      const states = statesNow(seq);
      let moved = 0;
      beats.forEach((x, n) => { const c = clearShot(sight, seq, x, states[S.beat + 1 + n], set, x.shot, true); if (c.shot !== x.shot) { x.shot = c.shot; moved++; } });
      retime(seq); touch(seq); history.commit();
      S.kit = ''; S.beat += 1; redraw();
      status(`${SET_PIECE_KITS[key].label}: ${beats.length} beats in${moved ? `, ${moved} shot${moved > 1 ? 's' : ''} moved to see them` : ''}. Ctrl+Z takes it out.`);
    }
    show();
    box.append(add, form);
    return box;
  }

  // ── The people in a staged sequence ──
  function castGroup(seq) {
    const row = (r) => h('div', { class: 'gfx-card' }, h('header', {}, seq.roles[r].label || r, h('button', { title: 'Take them out of the sequence', onclick: () => {
      const uses = seq.beats.filter((b) => b.say?.role === r || (b.cues || []).some((c) => c.who === r || c.to === r)).length;
      if (uses && !confirm(`${seq.roles[r].label || r} is in ${uses} beats. Take them out of all of them?`)) return;
      history.checkpoint(); delete seq.roles[r];
      for (const b of seq.beats) { if (b.cues) b.cues = b.cues.filter((c) => c.who !== r && c.to !== r); if (b.say?.role === r) b.say.role = ''; if (b.shot) b.shot.on = [].concat(b.shot.on || []).filter((q) => q !== r); for (const k of ['face', 'act', 'look']) if (b[k]) delete b[k][r]; }
      retime(seq); touch(seq); history.commit(); redraw();
    } }, '✕')),
    h('div', { class: 'two' }, field('Name', textInput(seq.roles[r], 'label', null, seq)), field('Voice and build', selectInput(seq.roles[r], 'sex', [['', 'Either'], ['female', 'Female'], ['male', 'Male']], refresh, seq))),
    field('What they look like, in words', h('input', { type: 'text', value: seq.roles[r].look || '', placeholder: 'tall, grey beard, long black coat', title: seq.roles[r].figure ? 'They have a figure of their own, which goes over these words' : '', onchange: (e) => { if (e.target.value.trim()) seq.roles[r].look = e.target.value.trim(); else delete seq.roles[r].look; touch(seq); refresh(); } })));
    return h('div', { class: 'group' }, h('h4', {}, 'Cast'), Object.keys(seq.roles || {}).map(row), h('button', { onclick: () => {
      const name = prompt('Who are they?'); if (!name?.trim()) return;
      const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'extra';
      if (seq.roles?.[id]) { status(`${name} is in it already`, 'bad'); return; }
      history.checkpoint(); (seq.roles = seq.roles || {})[id] = { mark: id, label: name.trim() }; touch(seq); history.commit(); redraw();
    } }, '+ Somebody'));
  }

  // ── A whole film out of a script ──
  function fromFilm(compiled, { id, name }) {
    const { seq, problems } = filmFromBsm(compiled, { id, name });
    const sets = setsOf(seq), lost = [...new Set(seq.beats.map((b) => b.set).filter((k) => k && !sets[k]))];
    if (seq.beats.length) { coverFilm(seq, sets, { sight }); timeReel(seq, sets); }
    return { seq, problems: [...lost.map((k) => `no set called ${k}`), ...problems] };
  }

  return {
    setOf, setsOf, setAt, hereNow, castOf, retime, staged, stage, sight, fromFilm, shotFields, castGroup,
    // the beat's own set, for a sequence that goes to more than one
    setField: (seq, b, after) => field('Set for this beat on', (() => { const pick = { set: b.set || '' }; return selectInput(pick, 'set', [['', 'As before'], ...docsOf('set').filter((s) => !s.template).map((s) => [s.id, s.name])], () => { if (pick.set) b.set = pick.set; else delete b.set; retime(seq); after(); }, seq); })()),
    view(seq, b, i) { const st = statesNow(seq)[i], set = setOf(st?.set || seq.set); return set && staged(seq) ? viewLine(seq, b, st, set) : null; },
    groups(seq, b, i, after) {
      const st = statesNow(seq)[i], set = setOf(st?.set || seq.set);
      if (!set) return [];
      return [...(staged(seq) ? [blockingGroup(seq, b, st, set)] : []), actionGroup(seq, b, st, set, after), kitsGroup(seq, b, st, set)];
    },
  };
}
