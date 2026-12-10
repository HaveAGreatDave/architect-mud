// THOMAS · SEQUENCES. A 3-D scene for a broadcast, as data: a set, who's on it, and a list of beats
// (docs/proposals/broadcast-3d.md). Nothing here knows a sport. A show says which sequence plays
// when and hands it a data object; `{home}` in a line or a graphic is that object's `home`.
//
// Three documents, each a media_graphics row (`type` is the kind, `content` the JSON):
//   set       a room: its size, pieces, marks people stand on and the cameras that shoot it
//   sequence  a set, its roles, and its beats. A beat is one shot: a camera, a framing, who speaks,
//             what they say and what's on screen. A spoken beat lasts as long as its line, so a
//             sequence is a shot list, never a timeline in seconds
//   show      a broadcast's entry: its cast, and which sequence plays at which of its slots
//
// A beat, a graphic and a show's slot can each carry `if`: conditions on the data, so one show plays
// differently on a blowout, a tied game or a night somebody fought. A table can run over a list in the
// data, and a profile can point at a person in it, so what's on screen comes off the feed
// (plugins/broadcast/sports/facts.js) and nobody types a score.
//
// The tables below are what the Broadcast Studio builds its forms from, so a new framing, move or
// graphic is a row here and a drawing function in sequence-gfx.js, with nothing to add to the editor.
//
// Pure: no DOM, no GL. The client, the server (plugins/broadcast/sequences.js), the Studio and the
// gate (scripts/shapes/sequence.mjs) all run it.

import { actOfLine, NPC_ACTS, moodOfLine, moodOfSpeech } from './npc-acts.js';
import { propPoint, checkDress } from './stage-dress.js';
import { checkPose } from './pose-keys.js';
import { MOODS } from './expressions.js';

export const SEQ_FORMAT = 1;

// A framing is how much of a subject fits top to bottom, in metres. `null` covers the whole set.
export const FRAMES = Object.freeze({
  full: { label: 'Whole set', cover: null },
  wide: { label: 'Wide', cover: 3.0 },
  two: { label: 'Two-shot', cover: 1.5 },
  medium: { label: 'Medium', cover: 0.95 },
  close: { label: 'Close-up', cover: 0.54 },
  tight: { label: 'Tight', cover: 0.34 },
  extreme: { label: 'Extreme close-up', cover: 0.2 },
  // a prop filling the picture (a CAM line's INSERT), framed on its middle rather than a head
  insert: { label: 'Insert (a prop)', cover: 0.4, prop: true },
  // over the first person's shoulder onto the second (OVER_SHOULDER Donna on Frank)
  ots: { label: 'Over the shoulder', cover: 1.0 },
});
// How fast a move runs through its beat: a slow one doesn't finish, a fast one is over early and holds.
export const SPEEDS = Object.freeze({ slow: 0.55, normal: 1, fast: 2.6 });

// A move runs across the beat, eased. `amt` scales it.
export const MOVES = Object.freeze({
  none: { label: 'Locked off' },
  drift: { label: 'Slow drift' },
  push: { label: 'Push in' },
  pull: { label: 'Pull out' },
  pan: { label: 'Pan' },
  truck: { label: 'Truck' },
  crane: { label: 'Crane down' },
  orbit: { label: 'Orbit' },
  handheld: { label: 'Handheld' },
  // what a script's camera words ask for (parseCamLabel, directionOf): fast at the head of the beat, then held
  whip: { label: 'Whip pan' },
  snap: { label: 'Snap zoom' },
  side: { label: 'Side profile' },
  drop: { label: 'Camera drops' },
  floor: { label: 'On the floor' },
  jolt: { label: 'Jolt' },
});

export const CUTS = Object.freeze({
  cut: { label: 'Cut', ms: 0 },
  dissolve: { label: 'Dissolve', ms: 500 },
  dip: { label: 'Dip to black', ms: 700 },
  wipe: { label: 'Wipe', ms: 420 },
});

// What a person does in a beat. `auto` is talking when it's their line and listening when it isn't.
export const ACTS = Object.freeze({
  auto: 'Automatic', sitRest: 'Sit, hands resting', sitClasp: 'Sit, hands clasped', sitLean: 'Sit, leaning in',
  sitBack: 'Sit back', sitSprawl: 'Sit, sprawled', idle: 'Stand', talk: 'Stand and talk', listen: 'Stand and listen', wave: 'Wave', cheer: 'Cheer',
  // acts (client/shared/npc-acts.js): the player picks the clip for whether they're sitting or standing
  point: 'Point', spread: 'Arms wide', slam: 'Slam the table', holdup: 'Hold something up', shelve: 'Lift a crate onto a stack', clap: 'Clap', reach: 'Reach out',
  stare: 'Stare', wink: 'Wink', leanin: 'Lean in', toss: 'Toss', adjust: 'Straighten up', stumble: 'Stumble', flex: 'Flex',
  smoke: 'Smoke', drink: 'Drink', laugh: 'Laugh', shrug: 'Shrug', nod: 'Nod',
});
// An act a script names (a .bsm ANIM line), in any case: one of these, or any act in npc-acts.js. '' if neither.
export function actNamed(name) {
  const l = String(name || '').toLowerCase();
  if (!l || l === 'auto') return '';
  return NPC_ACTS.find((a) => a === l) || Object.keys(ACTS).find((a) => a.toLowerCase() === l) || '';
}

// The face a person wears through a beat (`beat.face[role]`): a mood off client/shared/expressions.js, at full
// strength. Nothing is their face as it is.
export const FACES = Object.freeze({ '': 'As they are', ...Object.fromEntries(MOODS.filter((m) => m !== 'neutral').map((m) => [m, m[0].toUpperCase() + m.slice(1)])) });

// Where a person looks: 'camera', a role, or nothing for their own idle glance.
export const LOOKS = Object.freeze({ auto: 'Automatic', camera: 'To camera', screen: 'At the screen' });

// A field is { k: key, label, type: text | lines | number | select | source | rows, opts }. `at` is
// seconds into the beat, `for` how long it stays up (0 is to the end of the beat).
const TIMED = [{ k: 'at', label: 'In at (s)', type: 'number' }, { k: 'for', label: 'Stays (s, 0 = the beat)', type: 'number' }];
const SIDE = { k: 'side', label: 'Side', type: 'select', opts: ['left', 'right'] };
const CORNER = { k: 'corner', label: 'Corner', type: 'select', opts: ['top-left', 'top-right', 'bottom-left', 'bottom-right'] };

export const GFX = Object.freeze({
  lower: { label: 'Lower third', icon: '▁', fields: [{ k: 'text', label: 'Name', type: 'text' }, { k: 'sub', label: 'Title', type: 'text' }, ...TIMED], make: { text: '{speaker.name}', sub: '', at: 0.4, for: 5 } },
  box: { label: 'Over-the-shoulder box', icon: '▣', fields: [{ k: 'source', label: 'Shows', type: 'source' }, { k: 'title', label: 'Caption', type: 'text' }, SIDE, ...TIMED], make: { source: 'feed', title: '', side: 'right', at: 0, for: 0 } },
  pip: { label: 'Picture in picture', icon: '◰', fields: [{ k: 'source', label: 'Shows', type: 'source' }, { k: 'title', label: 'Caption', type: 'text' }, CORNER, ...TIMED], make: { source: 'cam:cam1', title: '', corner: 'top-right', at: 0, for: 0 } },
  profile: { label: 'Player profile', icon: '☺', fields: [{ k: 'who', label: 'Who, from the data', type: 'person' }, { k: 'name', label: 'Or a name', type: 'text' }, { k: 'num', label: 'Number', type: 'text' }, { k: 'role', label: 'Position or role', type: 'text' }, { k: 'club', label: 'Club', type: 'text' }, { k: 'colour', label: 'Colour', type: 'text' }, { k: 'stats', label: 'Stats (label: value)', type: 'rows' }, SIDE, ...TIMED], make: { who: 'star', side: 'left', at: 0.3, for: 0 } },
  score: { label: 'Score panel', icon: '#', fields: [{ k: 'title', label: 'Above', type: 'text' }, { k: 'left', label: 'Left name', type: 'text' }, { k: 'leftScore', label: 'Left score', type: 'text' }, { k: 'right', label: 'Right name', type: 'text' }, { k: 'rightScore', label: 'Right score', type: 'text' }, { k: 'sub', label: 'Below', type: 'text' }, ...TIMED], make: { title: '{status}', left: '{away}', leftScore: '{awayScore}', right: '{home}', rightScore: '{homeScore}', sub: '{venue}', at: 0, for: 0 } },
  table: { label: 'Table', icon: '☰', fields: [{ k: 'title', label: 'Heading', type: 'text' }, { k: 'list', label: 'One row for each', type: 'list' }, { k: 'row', label: 'Each row (left: right)', type: 'text' }, { k: 'limit', label: 'At most', type: 'number' }, { k: 'rows', label: 'Or fixed rows (left: right)', type: 'rows' }, SIDE, ...TIMED], make: { title: 'Tonight', rows: ['{away}: {awayRecord}', '{home}: {homeRecord}'], side: 'right', at: 0.3, for: 0 } },
  full: { label: 'Full-screen card', icon: '■', fields: [{ k: 'title', label: 'Title', type: 'text' }, { k: 'sub', label: 'Under it', type: 'text' }, ...TIMED], make: { title: '{show}', sub: '', at: 0, for: 0 } },
  // a news desk's own: the story's headline across the bottom, the card over the anchor's shoulder, and
  // the network's mark in a corner. `colour` is the network's, so one show can be red and the next blue.
  strap: { label: 'Headline strap', icon: '▬', fields: [{ k: 'tag', label: 'Tag', type: 'text' }, { k: 'text', label: 'Headline', type: 'text' }, { k: 'sub', label: 'Under it', type: 'text' }, { k: 'colour', label: 'Colour', type: 'text' }, ...TIMED], make: { tag: 'Breaking', text: '{headline}', sub: '', colour: '', at: 0.3, for: 0 } },
  story: { label: 'Story card', icon: '▤', fields: [{ k: 'tag', label: 'Tag', type: 'text' }, { k: 'title', label: 'Big word', type: 'text' }, { k: 'text', label: 'Headline', type: 'text' }, { k: 'colour', label: 'Colour', type: 'text' }, SIDE, ...TIMED], make: { tag: 'Story {n}', title: '', text: '{headline}', colour: '', side: 'right', at: 0.2, for: 0 } },
  bug: { label: 'Network bug', icon: '◩', fields: [{ k: 'text', label: 'Name', type: 'text' }, { k: 'sub', label: 'Under it', type: 'text' }, { k: 'colour', label: 'Colour', type: 'text' }, CORNER, ...TIMED], make: { text: '{show}', sub: 'Live', colour: '', corner: 'top-left', at: 0, for: 0 } },
  ticker: { label: 'Ticker', icon: '»', fields: [{ k: 'text', label: 'Text', type: 'text' }, ...TIMED], make: { text: '', at: 0, for: 0 } },
});

// What a box or a picture-in-picture can show: `feed` is the live programme (the game), `cam:<id>`
// another of the set's cameras, `wall` what's on the set's screen, `photo:<name>` a person.
export const sourceKind = (s) => String(s || '').split(':')[0];

// ── Reading a document ─────────────────────────────────────────────────────────────────────────
export function parseDoc(text) {
  if (text && typeof text === 'object') return text;
  try { const d = JSON.parse(String(text)); return d && typeof d === 'object' ? d : null; } catch { return null; }
}

const hash = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

// `{a.b}` is the data's a.b; `{speaker.name}` needs `speaker` in the data, which timeline() sets per beat.
const TOKEN = /\{([\w.]+)\}/g;
export const dig = (data, path) => { let v = data; for (const k of String(path).split('.')) { if (v == null) return undefined; v = v[k]; } return v; };
export function fill(text, data = {}) {
  return String(text ?? '').replace(TOKEN, (m, p) => { const v = dig(data, p); return v == null || typeof v === 'object' ? '' : String(v); });
}
export const tokensIn = (text) => [...String(text ?? '').matchAll(TOKEN)].map((m) => m[1]);
// A line with a token the data can't fill would air with a hole in it, so it's never picked.
export const fillable = (text, data = {}) => tokensIn(text).every((p) => { const v = dig(data, p); return v != null && v !== '' && typeof v !== 'object'; });

// A condition is { fact, op, value }. A list of them has to all pass, and none always does. A fact
// the data hasn't got fails everything but `missing`, so a beat waits for its fact.
export const OPS = Object.freeze({ '=': 'is', '!=': 'is not', '>': 'over', '>=': 'at least', '<': 'under', '<=': 'at most', has: 'exists', missing: "doesn't exist" });
const asValue = (v) => (v === 'true' ? true : v === 'false' ? false : v !== '' && v != null && Number.isFinite(+v) ? +v : v);
const present = (v) => !(v == null || v === '' || v === false || v === 0 || (Array.isArray(v) && !v.length));
export function passes(conds, data = {}) {
  for (const c of conds || []) {
    if (!c?.fact) continue;
    const got = dig(data, c.fact), v = asValue(c.value), n = Array.isArray(got) ? got.length : got;
    const ok = c.op === 'has' ? present(got) : c.op === 'missing' ? !present(got)
      : got === undefined ? false
        : c.op === '!=' ? n !== v : c.op === '>' ? n > v : c.op === '>=' ? n >= v : c.op === '<' ? n < v : c.op === '<=' ? n <= v : n === v;
    if (!ok) return false;
  }
  return true;
}

// Every dotted path the data can answer, for the editor's token list. A list shows its length and
// its first row, since `{goals.0.player}` is a fine thing to say.
export function tokenPaths(data, prefix = '') {
  const out = [];
  for (const [k, v] of Object.entries(data || {})) {
    if (Array.isArray(v)) { out.push(`${prefix}${k}.length`); if (v[0] && typeof v[0] === 'object') out.push(...tokenPaths(v[0], `${prefix}${k}.0.`)); } else if (v && typeof v === 'object') out.push(...tokenPaths(v, prefix + k + '.'));
    else out.push(prefix + k);
  }
  return out;
}
// The data's lists, and the people in it (anything with a name), for the editor's pickers.
export const listPaths = (data) => Object.entries(data || {}).filter(([, v]) => Array.isArray(v)).map(([k]) => k);
export const peoplePaths = (data) => Object.entries(data || {}).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v) && v.name).map(([k]) => k);

// A table's rows: its list, one row each with the row's own fields as tokens, or its fixed rows.
export function tableRows(g, data = {}) {
  if (g.list) {
    const list = dig(data, g.list);
    if (!Array.isArray(list)) return [];
    return list.slice(0, g.limit || 8).map((r) => fill(g.row || '{name}', { ...data, ...r }));
  }
  return (g.rows || []).map((r) => fill(r, data));
}
// Who a profile shows: the person it points at, or what it spells out.
export function profileOf(g, data = {}) {
  const p = g.who ? dig(data, g.who) : null;
  if (p?.name) return { name: p.name, num: p.num ?? '', role: p.pos ?? '', club: p.team ?? '', colour: p.colour ?? '', stats: p.stats || [], tonight: p.tonight || '', person: p };
  return { name: fill(g.name, data), num: fill(g.num, data), role: fill(g.role, data), club: fill(g.club, data), colour: fill(g.colour, data), stats: (g.stats || []).map((s) => fill(s, data)), tonight: '', person: null };
}

// ── The beats, in order ────────────────────────────────────────────────────────────────────────
// How long a spoken line holds: the CPhL pacer's short floor, then 95 ms a character (hockey-pacing.js).
export const lineSeconds = (text) => Math.max(1.8, 0.5 + String(text).length * 0.095);

// One of a beat's lines, the same one for the same seed on every screen.
export function pickLine(beat, data, seed = '') {
  const lines = (beat.say?.lines || []).filter((l) => String(l).trim() && fillable(l, data));
  if (!lines.length) return null;
  return lines[hash(`${seed}|${beat.id}`) % lines.length];
}

// The people a sequence's roles name, with `speaker` set per beat. `cast` is role → { id, name, ... }.
const speakerData = (data, cast, role) => ({ ...data, ...Object.fromEntries(Object.entries(cast || {}).map(([k, v]) => [k, v])), speaker: cast?.[role] || {} });

// [{ i, bi, beat, role, text, spoken, t0, dur, data, roll }]: a beat with lines that can't be filled
// and no hold of its own is left out, so a missing fact loses the beat and never airs a hole.
//
// A beat with `each` (a list in the data) plays once for each row, at most `eachMax` (8), with the
// row's own fields as tokens over the data and the row as `{row.*}`: a recap reads every item of a
// list without a beat per item. A repeat's `i` is "beat.row" ('3.1'), so each is cued on its own; `bi`
// is always the beat's index. `roll` is a token line naming a clip for the feed to run as the beat
// airs (`'{reel}'`); what a clip is belongs to whoever draws the feed (the player's `onRoll`).
export function timeline(seq, data = {}, { cast = {}, seed = '' } = {}) {
  const out = [];
  let t = 0;
  const one = (beat, bi, d, i, s) => {
    if (!passes(beat.if, d)) return;
    const raw = beat.say?.lines?.length ? pickLine(beat, d, s) : null;
    if (beat.say?.lines?.length && !raw && !beat.hold) return;
    const text = raw ? fill(raw, d).trim() : '';
    const dur = text ? lineSeconds(text) + (beat.pad || 0) : Math.max(0.4, beat.hold || 3);
    const roll = beat.roll ? fill(beat.roll, d).trim() : '';
    out.push({ i, bi, beat, role: beat.say?.role || '', text, spoken: !!text, t0: t, dur, data: d, ...(roll ? { roll } : {}) });
    t += dur;
  };
  (seq?.beats || []).forEach((beat, i) => {
    const d = speakerData(data, cast, beat.say?.role || '');
    if (!beat.each) return one(beat, i, d, i, seed);
    const list = dig(data, beat.each);
    if (!Array.isArray(list)) return;
    list.slice(0, beat.eachMax || 8).forEach((row, n) => {
      const r = row && typeof row === 'object' ? row : { value: row };
      one(beat, i, { ...d, ...r, row: r, rowN: n + 1, rowCount: list.length, rowLast: n === Math.min(list.length, beat.eachMax || 8) - 1 }, `${i}.${n}`, `${seed}|${n}`);
    });
  });
  return out;
}
export const timelineLength = (tl) => (tl.length ? tl[tl.length - 1].t0 + tl[tl.length - 1].dur : 0);
export const beatAt = (tl, t) => { let n = 0; for (let i = 0; i < tl.length; i++) if (t >= tl[i].t0) n = i; return n; };

// What's up at `t`: each graphic of every beat, with a stable key, its text filled in that beat's data.
export function gfxAt(tl, t) {
  const out = [];
  for (const it of tl) {
    (it.beat.gfx || []).forEach((g, n) => {
      if (!passes(g.if, it.data)) return;
      const from = it.t0 + (g.at || 0), to = g.for ? from + g.for : it.t0 + it.dur;
      if (t >= from && t < to) out.push({ key: `${it.beat.id}${typeof it.i === 'string' ? `#${it.i}` : ''}:${n}`, g, data: it.data, left: to - t });
    });
  }
  return out;
}

// ── Templates and skins ────────────────────────────────────────────────────────────────────────
// A set can be built on another: `base` names it, and the set is a skin over it. A template is a
// set with `template: true`, a room for a kind of show (a talk show, a news desk, a game show) whose
// swappable pieces carry a `part` name. A skin changes only what it says:
//   palette, brand   merged over the base's, key by key. `brand` is { name, tagline, colour, glow },
//                    and a piece's text reads it as `{brand.name}`
//   parts            part name → fields laid over that piece (`type` swaps it for another piece),
//                    or null to take it out
//   pieces           added after the base's
//   marks, cameras   merged by name; null takes one out
// Everything else (room, lamps, focus, ambient) is the skin's if it has it, else the base's.
// `template`, `uses` and `broadcasts` are never inherited: a skin stands in for its own shows.
const OWN = new Set(['template', 'uses', 'broadcasts', 'base', 'parts', 'pieces', 'palette', 'brand', 'marks', 'cameras', 'id', 'name', 'description', 'zone']);
const mergeNamed = (a = {}, b = {}) => { const o = { ...a }; for (const [k, v] of Object.entries(b || {})) { if (v === null) delete o[k]; else o[k] = { ...(a[k] || {}), ...v }; } return o; };
export function resolveSet(set, byId, seen = new Set()) {
  if (!set?.base) return set || null;
  if (seen.has(set.id)) return set;
  seen.add(set.id);
  const base = resolveSet(byId(set.base), byId, seen);
  if (!base) return set;
  const out = { ...set };
  for (const [k, v] of Object.entries(base)) if (!OWN.has(k) && out[k] === undefined) out[k] = v;
  out.palette = { ...(base.palette || {}), ...(set.palette || {}) };
  out.brand = { ...(base.brand || {}), ...(set.brand || {}) };
  out.marks = mergeNamed(base.marks, set.marks);
  out.cameras = mergeNamed(base.cameras, set.cameras);
  const parts = set.parts || {};
  out.pieces = [...(base.pieces || []).flatMap((p) => (!p.part || !(p.part in parts) ? [p] : parts[p.part] === null ? [] : [{ ...p, ...parts[p.part] }])), ...(set.pieces || [])];
  delete out.parts;
  delete out.template;
  out.base = set.base;
  return out;
}
// The swappable parts of a set (a template's, or a skin's base's), for the Studio's skin editor.
export const partsOf = (set) => (set?.pieces || []).filter((p) => p.part).map((p) => p.part);

// What's wrong with a set as a skin, as sentences.
export function checkSkin(set, byId) {
  const out = [];
  if (!set?.base) return out;
  const base = byId(set.base);
  if (!base) return [`${set.id}: built on ${set.base}, which doesn't exist`];
  const named = new Set(partsOf(resolveSet(base, byId)));
  for (const k of Object.keys(set.parts || {})) if (!named.has(k)) out.push(`${set.id}: changes part ${k}, which ${set.base} hasn't got`);
  return out;
}

// ── The set's geometry ─────────────────────────────────────────────────────────────────────────
// A set is in metres: u across, v back from the camera side, y up, as room-layout.js's frame.
export const eyeHeight = (pose) => (pose === 'sit' ? 1.2 : 1.6);

export function roleMark(set, seq, role) {
  const name = seq?.roles?.[role]?.mark || role;
  return set?.marks?.[name] || null;
}
// A place a shot can aim at: a role, or a mark by name. A mark on a deck or a stool (`lift`) has its eyes that much higher.
// A prop on the stage (stage-dress.js, its `pid`) is one too, aimed at its middle.
function subjectPoint(set, seq, on) {
  const m = roleMark(set, seq, on) || set?.marks?.[on];
  return m ? [m.at[0], eyeHeight(m.pose) + (+m.lift || 0), m.at[1]] : propPoint(set, on);
}

const ease = (k) => k * k * (3 - 2 * k);
const lerp = (a, b, k) => a + (b - a) * k;
const FOV_MIN = 4, FOV_MAX = 62;

// The camera for a shot at `k` (0 to 1 through the beat): { eye, yaw, pitch, fov }, as gl/room-renderer.js
// takes it. `seconds` is the beat's own clock, which the handheld wobble runs on. `aspect` is the
// picture's width over its height: a two-shot fits both people across the picture it's drawn into,
// and the TV's screen is nearer square than 16:9, which cropped the callers off a booth's wide shot.
export function shotCamera(set, seq, shot = {}, k = 0, seconds = 0, aspect = 1.6) {
  let c = set?.cameras?.[shot.cam] || Object.values(set?.cameras || {})[0] || { at: [0, 1], h: 1.5 };
  // a shot on one person from a camera that sees them side-on or from behind (often past somebody else
  // and through the desk) takes the camera that faces them best instead
  const one = Array.isArray(shot.on) ? (shot.on.length === 1 ? shot.on[0] : '') : shot.on || '';
  const oneMark = one && shot.frame !== 'full' && shot.frame !== 'wide' ? roleMark(set, seq, one) || set?.marks?.[one] : null;
  if (oneMark && set?.cameras) {
    const ranked = camerasFacing(set, oneMark), mine = ranked.find((r) => set.cameras[r.id] === c);
    if (ranked[0] && (!mine || (mine.score < 0.6 && ranked[0].score > mine.score + 0.2))) c = set.cameras[ranked[0].id];
  }
  const ons = (Array.isArray(shot.on) ? shot.on : shot.on ? [shot.on] : []).map((o) => subjectPoint(set, seq, o)).filter(Boolean);
  const frame = FRAMES[shot.frame] || FRAMES.medium;
  const focus = set?.focus || [0, 1.1, (set?.room?.d || 8) / 2];
  const whole = frame.cover == null || !ons.length;
  let target = whole ? [focus[0], focus[1], focus[2]] : ons.reduce((s, p) => [s[0] + p[0] / ons.length, s[1] + p[1] / ons.length, s[2] + p[2] / ons.length], [0, 0, 0]);
  let eye = [c.at[0], c.h ?? 1.5, c.at[1]];
  const dist0 = Math.max(0.5, Math.hypot(target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]));
  // two people have to fit across the picture
  let spread = 0;
  for (const p of ons) spread = Math.max(spread, Math.hypot(p[0] - target[0], p[2] - target[2]) * 2);
  let cover = whole ? (set?.room?.h || 3.5) * 1.05 : Math.max(frame.cover, (spread + 0.9) / Math.max(0.5, +aspect || 1.6));
  // a head goes in the top third of the picture; an insert is a prop, framed on its middle
  if (!whole && !frame.prop) target = [target[0], target[1] - cover * 0.17, target[2]];
  // over the shoulder: from just behind the first person, a little to one side, onto the second
  if (shot.frame === 'ots' && ons.length >= 2) {
    const [sh, to] = ons, dx = sh[0] - to[0], dz = sh[2] - to[2], l = Math.hypot(dx, dz) || 1, side = Math.sign(c.at[0] - sh[0] || 1);
    eye = [sh[0] + (dx / l) * 0.75 + (dz / l) * 0.36 * side, sh[1] + 0.06, sh[2] + (dz / l) * 0.75 - (dx / l) * 0.36 * side];
    target = [to[0], to[1] - 0.12, to[2]];
    cover = frame.cover;
  }

  // `speed` (SPEEDS): a slow move is still going at the cut, a fast one is done early and holds
  const kk = Math.max(0, Math.min(1, k * (SPEEDS[shot.speed] || 1)));
  const e = ease(kk), amt = shot.amt ?? 1, move = shot.move || 'none';
  let dyaw = 0;
  if (move === 'push') cover *= lerp(1.14, 1 - 0.08 * amt, e);
  else if (move === 'pull') cover *= lerp(1 - 0.08 * amt, 1.14, e);
  else if (move === 'drift') cover *= lerp(1.03, 0.98, e);
  else if (move === 'pan') dyaw = lerp(-0.09, 0.09, e) * amt;
  else if (move === 'truck' || move === 'orbit') {
    const dx = target[0] - eye[0], dz = target[2] - eye[2], d = Math.hypot(dx, dz) || 1;
    if (move === 'truck') { const s = lerp(-0.5, 0.5, e) * amt; eye = [eye[0] + (dz / d) * s, eye[1], eye[2] - (dx / d) * s]; } else {
      const a = lerp(-0.22, 0.22, e) * amt, ca = Math.cos(a), sa = Math.sin(a);
      eye = [target[0] - (dx * ca - dz * sa), eye[1], target[2] - (dx * sa + dz * ca)];
    }
  } else if (move === 'crane') eye = [eye[0], eye[1] + lerp(0.9, 0, e) * amt, eye[2]];
  else if (move === 'snap') cover *= lerp(2.4, 1, ease(Math.min(1, k * 6)));
  else if (move === 'whip') dyaw = lerp(0.75, 0, ease(Math.min(1, k * 5))) * amt;
  else if (move === 'side') {
    // round the subject a quarter turn, on the side the camera's already on
    const dx = target[0] - eye[0], dz = target[2] - eye[2], a = 1.15 * amt * Math.sign(c.at[0] - target[0] || 1), ca = Math.cos(a), sa = Math.sin(a);
    eye = [target[0] - (dx * ca - dz * sa), eye[1], target[2] - (dx * sa + dz * ca)];
  } else if (move === 'drop' || move === 'floor') {
    // the camera falls to the floor and lies there looking up; `floor` is where it ends up
    const f = move === 'floor' ? 1 : ease(Math.min(1, k * 4));
    eye = [eye[0] + (target[0] - eye[0]) * 0.15 * f, lerp(eye[1], 0.12, f), eye[2] + (target[2] - eye[2]) * 0.15 * f];
    cover *= lerp(1, 1.6, f);
  }

  const dx = target[0] - eye[0], dy = target[1] - eye[1], dz = target[2] - eye[2], flat = Math.hypot(dx, dz) || 0.001;
  const dist = Math.hypot(flat, dy) || dist0;
  let yaw = Math.atan2(dx, dz) + dyaw, pitch = Math.atan2(dy, flat);
  if (move === 'jolt') { const j = Math.max(0, 1 - k * 4); yaw += Math.sin(seconds * 23) * 0.03 * j * amt; pitch += (0.06 * j + Math.sin(seconds * 19) * 0.02 * j) * amt; }
  if (move === 'handheld') { yaw += Math.sin(seconds * 1.7) * 0.004 * amt + Math.sin(seconds * 3.1) * 0.002; pitch += Math.sin(seconds * 2.3) * 0.003 * amt; }
  const fov = Math.max(FOV_MIN, Math.min(FOV_MAX, 2 * Math.atan(cover / 2 / dist) * 180 / Math.PI));
  return { eye, yaw, pitch, fov };
}

// ── Live coverage ────────────────────────────────────────────────────────────────────────────────
// A show nobody made a sequence for is still a run of lines with a speaker each. This is the vision
// mixer for it: the speaker from the camera that faces them best, a two-shot when two people are going
// back and forth, the whole set for the announcer, and never the same camera twice running when
// another one will do. `prev` is the last shot and `said` how many lines this speaker has had.
const facingOf = (yaw) => { const a = (yaw ?? 180) * Math.PI / 180; return [Math.sin(a), Math.cos(a)]; };
export function camerasFacing(set, mark) {
  const f = facingOf(mark.yaw);
  return Object.entries(set?.cameras || {}).map(([id, c]) => {
    const dx = c.at[0] - mark.at[0], dv = c.at[1] - mark.at[1], d = Math.hypot(dx, dv) || 1;
    return { id, score: (dx * f[0] + dv * f[1]) / d - Math.max(0, (c.h ?? 1.5) - 2) * 0.3 };
  }).sort((a, b) => b.score - a.score);
}
// THE LIVE DIRECTOR: a shot for a line as it airs on a show with no direction track. A studio show is cut
// the way a vision mixer cuts it: a hard cut on a change of speaker, never back onto the camera that's
// already on air (a reframe on the same camera reads as a jump), a camera that sees the speaker's face,
// and the coverage rotated so it isn't the same medium every time: singles, close-ups, over the last
// speaker's shoulder, a two-shot of an exchange, and now and then the wide to show where everyone is.
// The same speaker going on isn't a new shot at all (sequence-player.js holds it: `hold`).
// Seeded by `n`, the line's count, so every set airing the line cuts it alike.
const ROTATION = ['medium', 'close', 'ots', 'medium', 'close', 'two'];
const MOVE_FOR = { medium: ['drift', 'push', 'truck'], close: ['push', 'drift', 'none'], ots: ['drift', 'truck', 'none'], two: ['drift', 'truck', 'orbit'], wide: ['drift', 'pan', 'pull'] };
// the cameras that see a mark's face, ranked, as shotCamera will take them (it swaps a camera that sees
// somebody side-on for the best one, so a camera it would swap is no choice at all)
function facesOf(set, mark) {
  const ranked = camerasFacing(set, mark), top = ranked[0]?.score ?? 0;
  const ok = ranked.filter((r) => r.score >= 0.6 || r.score >= top - 0.2);
  return ok.length ? ok : ranked.slice(0, 1);
}
export function autoShot(set, seq, role, { prev = null, prevRole = '', said = 0, n = 0 } = {}) {
  const cams = Object.entries(set?.cameras || {});
  if (!cams.length) return { cam: '', frame: 'full', move: 'none', cut: 'cut' };
  const mark = role ? roleMark(set, seq, role) : null;
  if (!mark) {
    // the announcer, or somebody with no seat: the whole set from the highest camera
    const high = cams.slice().sort((a, b) => (b[1].h ?? 1.5) - (a[1].h ?? 1.5))[0][0];
    return { cam: high, frame: 'full', on: [], move: 'drift', speed: 'slow', cut: prev && prev.frame !== 'full' ? 'dissolve' : 'cut' };
  }
  const other = prevRole && prevRole !== role && roleMark(set, seq, prevRole) ? prevRole : '';
  const faces = facesOf(set, mark), onAir = prev?.cam || '';
  // a camera that isn't the one on air, where there's one that sees them
  const fresh = faces.filter((f) => f.id !== onAir);
  const pickCam = (list) => (list.length ? list[(n >> 1) % Math.min(2, list.length)].id : faces[0].id);
  let frame = said === 0 ? 'medium' : ROTATION[(said + n) % ROTATION.length];
  // somebody speaking for the first time after the opening lines: the wide first, so we see where they sit
  if (said === 0 && n > 2 && n % 2 === 0) frame = 'wide';
  // every so often, a wide to put the room back together
  if (n > 0 && n % 9 === 8) frame = 'wide';
  if ((frame === 'ots' || frame === 'two') && !other) frame = 'close';
  if (frame === 'ots') {
    // over the last speaker's shoulder onto this one: only where the shoulder is in front of them
    const sh = roleMark(set, seq, other), dx = sh.at[0] - mark.at[0], dz = sh.at[1] - mark.at[1], d = Math.hypot(dx, dz);
    const f = facingOf(mark.yaw);
    if (d < 0.8 || d > 5 || (dx * f[0] + dz * f[1]) / (d || 1) < 0.35) frame = 'close';
    else return { cam: pickCam(fresh), frame: 'ots', on: [other, role], move: MOVE_FOR.ots[n % 3], speed: 'slow', cut: 'cut' };
  }
  if (frame === 'two') {
    const o = roleMark(set, seq, other), mid = { at: [(mark.at[0] + o.at[0]) / 2, (mark.at[1] + o.at[1]) / 2], yaw: mark.yaw };
    const two = facesOf(set, mid).filter((f) => f.id !== onAir);
    if (two.length) return { cam: two[0].id, frame: 'two', on: [role, other], move: MOVE_FOR.two[n % 3], speed: 'slow', cut: 'cut' };
    frame = 'medium';
  }
  // the camera on air, if it's the only one that sees them: a cut in or out on it, never a near reframe
  if (!fresh.length && prev?.frame && Math.abs((FRAMES[prev.frame]?.cover ?? 3) - (FRAMES[frame]?.cover ?? 3)) < 0.6) frame = (FRAMES[prev.frame]?.cover ?? 3) > 1.2 ? 'close' : 'wide';
  return { cam: pickCam(fresh), frame, on: [role], move: MOVE_FOR[frame]?.[n % 3] || 'drift', speed: 'slow', cut: 'cut' };
}

// ── Reading a .bsm into beats ──────────────────────────────────────────────────────────────────
// A linear script is already a shot list: a CAM line, then who speaks. `CAM — 2 — SNAP_TIGHT on Neil`
// is what the compiler keeps on a camera_cut node.
// The words the scripts use (data/scripts/*.bsm), each a framing and a move. The first word that's one of
// these wins, so "CONTROLLED DETONATION TEST" falls through to a medium and "SNAPS_BACK to Neil" whips back.
const CAM_WORDS = {
  WIDE: ['wide', 'none'], ESTABLISHING: ['wide', 'drift'], MEDIUM: ['medium', 'none'], CLOSEUP: ['close', 'none'], CLOSE: ['close', 'none'], CU: ['close', 'none'],
  TIGHT: ['tight', 'none'], SNAP_TIGHT: ['tight', 'snap'], SNAP: ['close', 'snap'], SNAPS: ['close', 'snap'], SNAPS_BACK: ['close', 'whip'], BACK: ['medium', 'none'],
  ZOOM: ['close', 'snap'], PUSH: ['medium', 'push'], PUSH_IN: ['close', 'push'], PULL_BACK: ['wide', 'pull'], PULL_OUT: ['wide', 'pull'],
  PAN: ['medium', 'pan'], SWING: ['medium', 'whip'], WHIP: ['medium', 'whip'], WHIP_PAN: ['medium', 'whip'],
  FOLLOW: ['medium', 'truck'], TRACK: ['medium', 'truck'], TRACKING: ['medium', 'truck'], DOLLY: ['medium', 'truck'], ORBIT: ['medium', 'orbit'],
  HANDHELD: ['medium', 'handheld'], SIDE_PROFILE: ['medium', 'side'], PROFILE: ['medium', 'side'], OVERHEAD: ['wide', 'crane'], CRANE: ['wide', 'crane'],
  STATIC: ['medium', 'none'], LOCKED: ['medium', 'none'],
  // the KSAB volume's words (docs/proposals/ksab-volume-stage.md): a prop, two people, a shoulder
  INSERT: ['insert', 'push'], EXTREME_CLOSE: ['extreme', 'none'], ECU: ['extreme', 'none'], EXTREME: ['extreme', 'none'],
  TWO_SHOT: ['two', 'none'], OVER_SHOULDER: ['ots', 'none'], OTS: ['ots', 'none'], CRASH_ZOOM: ['tight', 'snap'],
  ZOOM_IN: ['close', 'push'], ZOOM_OUT: ['wide', 'pull'],
};
const SPEED_WORDS = { SLOW: 'slow', SLOWLY: 'slow', GENTLY: 'slow', FAST: 'fast', QUICK: 'fast', QUICKLY: 'fast' };
const NOT_A_NAME = new Set(['on', 'to', 'the', 'and', 'with', 'at', 'in', 'out', 'onto', 'into', 'of', 'a', '&']);
export function parseCamLabel(label) {
  const m = /^CAM\s*[—-]\s*(\d+)\s*(?:[—-]\s*(.*))?$/.exec(String(label || '').trim());
  if (!m) return null;
  const words = (m[2] || '').trim().split(/\s+/).filter(Boolean);
  const at = words.findIndex((w) => CAM_WORDS[w.toUpperCase()]);
  let [frame, move] = at >= 0 ? CAM_WORDS[words[at].toUpperCase()] : ['medium', 'none'];
  // ZOOM in / ZOOM out: the lens pushing in on them or pulling back
  const next = String(words[at + 1] || '').toUpperCase();
  if (at >= 0 && words[at].toUpperCase() === 'ZOOM' && (next === 'IN' || next === 'OUT')) [frame, move] = next === 'IN' ? ['close', 'push'] : ['wide', 'pull'];
  const speed = words.map((w) => SPEED_WORDS[w.toUpperCase()]).find(Boolean) || '';
  const text = words.filter((w) => !SPEED_WORDS[w.toUpperCase()]).join(' ');
  const on = /\b(?:on|to)\s+(?:the\s+)?(.+)$/i.exec(text);
  // the names after the camera word: TWO_SHOT Frank Donna, OVER_SHOULDER Donna on Frank, INSERT phone1
  const after = at < 0 ? [] : words.slice(at + 1).filter((w) => !SPEED_WORDS[w.toUpperCase()] && !NOT_A_NAME.has(w.toLowerCase()) && !CAM_WORDS[w.toUpperCase()]);
  const ons = frame === 'two' || frame === 'ots' ? after.slice(0, 2) : [];
  const one = on ? on[1].trim() : frame === 'insert' && after.length ? after[0] : '';
  return { cam: `cam${m[1]}`, frame, move, on: ons.length ? ons[ons.length - 1] : one, ...(ons.length > 1 ? { ons } : {}), ...(speed ? { speed } : {}) };
}

// A stage direction ("slams his fist on the table. The camera jerks up and snaps into Neil's face.") as what the
// body does (an act, client/shared/npc-acts.js) and, when the words say so, what the camera does about it.
// `toward` is a name the shot swings to. A null shot means the mixer carries on as it was.
export function directionOf(text) {
  const t = String(text || ''), l = t.toLowerCase(), act = actOfLine(t);
  const toward = /\b(?:toward|towards|at|to)\s+([A-Z][a-z]+)\b/.exec(t)?.[1] || '';
  let shot = null;
  if (/\bcamera\b[^.]*\b(drops?|falls?|hits the floor)\b|\blets go of (the |a )?camera/.test(l)) shot = { frame: 'wide', move: 'drop' };
  else if (/\b(grabs?|seiz\w*|wrench\w*|yanks?|hauls?|swings?)\b[^.]*\bcamera\b/.test(l)) shot = { frame: 'medium', move: 'whip', toward };
  else if (/\bcamera (jerks?|jolts?|shakes?)\b|\bsnaps? (directly )?into\b/.test(l)) shot = { frame: 'tight', move: 'jolt' };
  else if (act === 'slam' || act === 'stumble') shot = { frame: 'medium', move: 'jolt' };
  else if (act === 'lens' || act === 'leanin' || act === 'wink' || act === 'stare') shot = { frame: 'close', move: 'push' };
  else if (act === 'holdup' || act === 'flex' || act === 'spread') shot = { frame: 'medium', move: 'push' };
  else if (act === 'enter') shot = { frame: 'medium', move: 'drift' };
  return { act, shot };
}

// A narrator line that is only the camera ("The camera slowly pulls back from Apartment 14B."): it's direction
// for the picture, not something the audience reads or hears. True when the line is about the camera from its
// first words, so "Dez looks into the camera" stays an act.
const CAMERA_LINE = /^[\s([]*(?:\*\s*)?(?:the\s+)?(?:camera|cam\b|we (?:cut|fade|pan|push|pull|zoom))|^[\s([]*(?:cut to|fade (?:in|out|to)|slow (?:fade|zoom)|zoom (?:in|out))\b/i;
export function isCameraLine(text) { return CAMERA_LINE.test(String(text || '')); }

// That line as a shot: { frame, move, cut, on } where `on` is a capitalised name the words point at, `cut` 'dip'
// a fade through black. Camera language, roughly as an editor would read the sentence.
export function cameraOf(text) {
  const t = String(text || '').replace(/^[\s([*]+|[\s)\]*.]+$/g, ''), l = t.toLowerCase();
  const on = /\b(?:on|to|toward|towards|into|follows|at|past)\s+(?:the\s+)?([A-Z][\w'-]+)/.exec(t.replace(/^the camera\s+/i, ''))?.[1] || '';
  const shot = (frame, move, cut = 'cut') => ({ frame, move, cut, on });
  if (/\bfades? (?:out|to black|away)\b/.test(l)) return { ...shot('wide', 'pull', 'dip'), out: true };
  if (/\bfades? (?:in|back|up)\b|\bfade in\b/.test(l)) return shot('wide', 'drift', 'dip');
  if (/\b(?:hits the floor|drops?|falls?)\b/.test(l)) return shot('wide', 'drop');
  if (/\b(?:picked up|levell?ed|righted)\b/.test(l)) return shot('medium', 'crane');
  if (/\b(?:dramatically zooms?|snaps?|crash zoom)\b/.test(l)) return shot('tight', 'snap');
  if (/\bswings? wildly\b|\bshak\w*|\bjerks?\b|\bjolts?\b/.test(l)) return shot('medium', 'handheld');
  if (/\b(?:whips?|swings?)\b/.test(l)) return shot('medium', 'whip');
  if (/\b(?:zooms?|push\w* in|moves? in|clos\w* in|creeps? in)\b/.test(l)) return shot('close', 'push');
  if (/\b(?:pulls? (?:back|away|out)|reveal|widens?|drifts? wide)\b/.test(l)) return shot('wide', 'pull');
  if (/\b(?:circles?|orbits?|wheels? round)\b/.test(l)) return shot('medium', 'orbit');
  if (/\b(?:sweeps?|pans?)\b/.test(l)) return shot('wide', 'pan');
  if (/\b(?:follows?|tracks?|trundles?|glides?|dollies|moves? through|travels?)\b/.test(l)) return shot('medium', 'truck');
  if (/\b(?:cranes?|rises?|tilts? up|from above|overhead)\b/.test(l)) return shot('wide', 'crane');
  if (/\bcut to\b/.test(l)) return shot('medium', 'none');
  if (/\bholds?\b|\blingers?\b|\bstays?\b/.test(l)) return shot(/\bfeet away\b|\bfrom\b/.test(l) ? 'wide' : 'medium', 'none');
  return shot('medium', 'drift');
}

// A compiled .bsm (compileBsm) as a sequence: each spoken line a beat, on the last CAM line's shot.
// Speakers become roles in the order they appear, so a script drops onto any set with marks. A MARK line
// before somebody's first beat is the mark their role stands on; MOOD is the face they keep on every beat
// after it ('neutral' clears it); ANIM is a beat of that act.
export function sequenceFromBsm(compiled, { id = 'seq_new', set = '' } = {}) {
  const nodes = compiled?.broadcastGraph?.nodes || {}, roles = {}, names = {}, beats = [];
  // a role is labelled with the name it airs under (`@billing`), so the live stage can find it by name too
  const roleOf = (npc, billed = '') => {
    if (!npc) return '';
    if (!names[npc]) { const r = 'abcdefgh'[Object.keys(names).length] || `p${Object.keys(names).length}`; names[npc] = r; roles[r] = { mark: r, label: billed || npc.replace(/^npc_/, '').replace(/_/g, ' '), npc }; }
    else if (billed && roles[names[npc]].label !== billed) roles[names[npc]].label = billed;
    return names[npc];
  };
  let shot = { cam: 'cam1', frame: 'wide', move: 'none' }, speaker = '', pending = [], n = 0, cut = 'cut';
  const moods = {}, after = {}, acted = new Set(), props = new Set();
  // a beat's faces: the MOODs on, with this beat's own laid over them
  const faceWith = (role, m) => (m && role ? { face: { ...moods, [role]: m } } : {});
  let dress = [], screens = null;
  // a snap or a whip happens once, on the beat after its CAM line; the lines after it hold the shot still
  const SETTLE = { snap: 'none', whip: 'none', jolt: 'none', drop: 'floor' };
  const push = (b) => { for (const r of Object.keys(b.act || {})) acted.add(r); if (b.say?.role) acted.add(b.say.role); beats.push({ id: `b${++n}`, shot: { ...shot, cut }, gfx: pending, ...(Object.keys(moods).length ? { face: { ...moods } } : {}), ...(dress.length ? { dress } : {}), ...(screens ? { screens: { ...screens } } : {}), ...b }); pending = []; dress = []; cut = 'cut'; if (SETTLE[shot.move]) shot = { ...shot, move: SETTLE[shot.move] }; };
  for (let id = compiled?.broadcastGraph?._start, seen = new Set(); id && !seen.has(id); id = nodes[id]?.next) {
    seen.add(id);
    const nd = nodes[id];
    if (!nd) break;
    if (nd.type === 'camera_cut') {
      const c = parseCamLabel(nd.label);
      if (c) {
        // a name is a role; anything else named is a prop the script put on the stage
        const target = (w) => { const k = String(w || '').toLowerCase(), r = k && Object.entries(names).find(([npc]) => npc.includes(k.split(' ')[0])); return r ? r[1] : props.has(w) ? w : ''; };
        const on = (c.ons || [c.on]).map(target).filter(Boolean);
        shot = { cam: c.cam, frame: c.frame, move: c.move, on: on.length > 1 ? on : on[0] || '', ...(c.speed ? { speed: c.speed } : {}) };
      }
    } else if (nd.type === 'npc_anchor') speaker = roleOf(nd.npc_id, nd.display || '');
    // SCENE / PROP / STRIKE: the change rides on the next beat (`dress`), and the player dresses the set as it plays
    else if (nd.type === 'staging' && (nd.scene || nd.prop || nd.strike)) {
      dress.push({ ...(nd.scene ? { scene: nd.scene, time: nd.time || '', weather: nd.weather || '' } : {}), ...(nd.prop ? { prop: nd.prop } : {}), ...(nd.strike ? { strike: nd.strike } : {}) });
      if (nd.prop?.id) props.add(nd.prop.id);
    }
    // SCREEN: what a booth's screens show, on every beat from here (a beat's `screens` is its own)
    else if (nd.type === 'staging' && nd.screens) screens = { ...(screens || {}), ...nd.screens };
    else if (nd.type === 'staging' && nd.npc_id) {
      const role = roleOf(nd.npc_id);
      if (nd.mood) { delete after[role]; if (nd.mood === 'neutral') delete moods[role]; else if (FACES[nd.mood]) moods[role] = nd.mood; }
      // a mark only places a role before its first beat; the show's own 'standup'/'seat' are the live stage's
      if (nd.mark && !acted.has(role) && !/^(standup|seat)$/i.test(nd.mark)) roles[role].mark = nd.mark;
      const act = actNamed(nd.anim);
      if (act) push({ hold: 3, act: { [role]: act }, shot: { ...shot, on: shot.on || role, cut } });
    }
    else if (nd.type === 'npc_action' && nd.message) {
      // a stage direction: the body does it for a few seconds, and the camera does what the words say
      const { act, shot: dir } = directionOf(nd.message), mood = moodOfLine(nd.message);
      if (mood && speaker) after[speaker] = mood;
      if (act || dir || mood) {
        const r = dir?.toward ? Object.entries(names).find(([npc]) => npc.includes(dir.toward.toLowerCase()))?.[1] : '';
        push({ hold: 3, ...(act && speaker ? { act: { [speaker]: act } } : {}), ...faceWith(speaker, mood), shot: dir ? { cam: shot.cam, frame: dir.frame, move: dir.move, on: r || speaker, cut } : { ...shot, on: shot.on || speaker, cut } });
        // a camera that's been dropped stays on the floor until the next CAM line picks it up
        if (dir?.move === 'drop') shot = { cam: shot.cam, frame: 'wide', move: 'floor', on: r || speaker };
      }
    }
    else if (nd.type === 'overlay' && nd.overlayType === 'lower_third') pending.push({ kind: 'lower', text: nd.text || '', sub: nd.subtext || '', at: 0.4, for: 5 });
    else if (nd.type === 'title_card') pending.push({ kind: 'full', title: nd.graphic_id || '', sub: '', at: 0, for: 0 });
    else if (nd.type === 'wait') push({ hold: nd.duration || 3 });
    else if (nd.type === 'say' && nd.text && nd.style !== 'ambient') {
      const role = nd.style === 'narration' ? '' : speaker;
      // the same faces the live stage gives a line (sequence-player.js liveLine)
      const face = role && (moodOfSpeech(nd.text) || (!moods[role] && after[role]));
      if (role) delete after[role];
      push({ say: { role, lines: [nd.text] }, ...faceWith(role, face), shot: { ...shot, on: shot.on || role, cut } });
    }
  }
  if (pending.length || dress.length) push({ hold: 3 });
  return { kind: 'sequence', format: SEQ_FORMAT, id, name: compiled?.meta?.name || id, set, roles, beats };
}

// ── Checking a document ────────────────────────────────────────────────────────────────────────
// What's wrong with a sequence on its set, as sentences. The Studio shows them and the gate fails on them.
export function checkSequence(seq, set) {
  const out = [];
  if (!seq?.id) out.push('the sequence has no id');
  if (!Array.isArray(seq?.beats) || !seq.beats.length) { out.push(`${seq?.id}: no beats`); return out; }
  if (!set) { out.push(`${seq.id}: no set`); return out; }
  const ids = new Set();
  // a prop a beat puts on the stage (`dress`) is something a shot can be on
  const propIds = new Set(seq.beats.flatMap((b) => (b.dress || []).map((c) => c.prop?.id).filter(Boolean)));
  seq.beats.forEach((b, i) => {
    const at = `${seq.id} beat ${i + 1}`;
    if (!b.id || ids.has(b.id)) out.push(`${at}: its id is missing or repeated`);
    ids.add(b.id);
    for (const c of b.dress || []) for (const e of checkDress(set, c)) out.push(`${at}: ${e}`);
    for (const e of checkPose(b.pose, seq.roles || {})) out.push(`${at}: ${e}`);
    if (b.shot?.cam && !set.cameras?.[b.shot.cam]) out.push(`${at}: there's no camera ${b.shot.cam} on ${set.id}`);
    if (b.shot?.frame && !FRAMES[b.shot.frame]) out.push(`${at}: no framing called ${b.shot.frame}`);
    if (b.shot?.move && !MOVES[b.shot.move]) out.push(`${at}: no move called ${b.shot.move}`);
    if (b.shot?.cut && !CUTS[b.shot.cut]) out.push(`${at}: no cut called ${b.shot.cut}`);
    for (const on of [].concat(b.shot?.on || [])) if (!roleMark(set, seq, on) && !set.marks?.[on] && !propIds.has(on)) out.push(`${at}: the shot is on ${on}, who has no mark`);
    if (b.say?.role && !seq.roles?.[b.say.role]) out.push(`${at}: ${b.say.role} speaks and isn't a role`);
    if (b.say && !(b.say.lines || []).length && !b.hold) out.push(`${at}: a spoken beat with no lines`);
    for (const g of b.gfx || []) if (!GFX[g.kind]) out.push(`${at}: no graphic called ${g.kind}`);
    for (const c of [...(b.if || []), ...(b.gfx || []).flatMap((g) => g.if || [])]) if (!OPS[c.op]) out.push(`${at}: no condition called ${c.op}`);
  });
  for (const [r, v] of Object.entries(seq.roles || {})) if (!set.marks?.[v.mark || r]) out.push(`${seq.id}: role ${r} stands on ${v.mark || r}, which ${set.id} doesn't have`);
  return out;
}

// ── Kinds of show ──────────────────────────────────────────────────────────────────────────────
// What a show's `type` means to the Studio: the moments its broadcast calls `deskSegment` at, the
// roles a sequence for it usually has, the tokens its broadcast fills (as sample data), and the
// `Stage for` word a set takes to stand in for it. A moment here is a promise that the broadcast
// calls it: add one only with the call (plugins/broadcast/index.js). A kind with no moments can
// still be staged behind the TV's 3D button; it just can't play a sequence on air yet.
// `n` tells two calls at the same moment apart (the first and second break of a game).
export const SHOW_KINDS = Object.freeze({
  sports: {
    label: 'Sports',
    // The desk's moments, and the booth's: the two men calling the game, on camera in the ground's
    // press box. A booth segment airs before the desk's at the same moment, and `booth_cut` is the
    // rare cut to them after a big moment (sports/facts.js boothCuts).
    moments: [
      { when: 'open', label: 'Pregame' }, { when: 'break', label: 'First break' }, { when: 'break', label: 'Second break', n: 1 }, { when: 'close', label: 'Final' },
      { when: 'booth_open', label: 'The booth, before the first play' }, { when: 'booth_break', label: 'The booth, into the first break' },
      { when: 'booth_break', label: 'The booth, into the second break', n: 1 }, { when: 'booth_cut', label: 'A cut to the booth, after a big moment' },
      { when: 'booth_end', label: 'The booth, how it ended' },
    ],
    roles: { a: 'Play-by-play', b: 'Analyst' }, simulated: true, stage: 'default', sample: {}, castTokens: ['announcer', 'analyst'],
  },
  talkshow: {
    label: 'Talk show',
    moments: [{ when: 'open', label: 'At the desk, before the monologue' }, { when: 'close', label: 'The goodnight' }],
    roles: { a: 'Host', b: 'Sidekick' }, stage: 'talkshow',
    sample: { guest: 'Dovie Deeb', guest_first: 'Dovie', title: 'our special guest', host: 'John Akerson', host_first: 'John', sidekick: 'Graham Mercer', sidekick_first: 'Graham' },
  },
  news: {
    label: 'News',
    moments: [{ when: 'open', label: 'The intro, onto the lead story' }, { when: 'story', label: 'Into each story' }, { when: 'close', label: 'The outro' }],
    roles: { a: 'Anchor', b: 'Co-anchor' }, stage: 'news', castTokens: ['anchor', 'anchor2', 'announcer'],
    sample: { anchor: 'Brick Hardline', anchor2: 'Chastity Vale', announcer: 'The Voice of Raptor', headline: 'Power cut on the east shore', body: 'Half the east shore went dark at six and stayed that way.', byline: 'our newsroom', reporter: 'Ronnie Vasquez', scene: 'the east shore', n: 1, lead: true, turn: 'a', stories: [{ headline: 'Power cut on the east shore' }, { headline: 'Ferry fares up again' }, { headline: 'Crows drop a third straight' }] },
  },
  morning: {
    label: 'Morning show',
    moments: [{ when: 'open', label: 'The cold open' }, { when: 'close', label: 'The sign-off' }],
    roles: { a: 'Host', b: 'Co-host' }, stage: 'default',
    sample: { host: 'the host', cohost: 'the co-host', time: '7:10', day: 'Tuesday', temp: 3, feels: -2, weather: 'light rain', hi: 6, lo: 1, tomorrow: 'overcast', tomorrowTemp: 5, wind: 18, precip: 70 },
  },
  weather: { label: 'Weather', moments: [], roles: { a: 'Forecaster' }, stage: 'default', sample: { tempC: 4, sky: 'rain' } },
  gameshow: { label: 'Game show', moments: [], roles: { a: 'Host', b: 'Contestant' }, stage: 'default', sample: {} },
  regular: { label: 'Other', moments: [], roles: { a: 'Left', b: 'Right' }, stage: 'default', sample: {} },
});
// A show's cast value that's a token, `{anchor}`: the broadcast names that person and no NPC plays them.
export const castToken = (v) => /^\{[\w.]+\}$/.test(String(v || ''));
export const kindOf = (show) => SHOW_KINDS[show?.type] || SHOW_KINDS.regular;
// A new show of a kind: a slot for each moment its broadcast calls, and its sample data.
export function showSkeleton(type, { id, name } = {}) {
  const k = SHOW_KINDS[type] || SHOW_KINDS.regular;
  const seen = new Set();
  const slots = k.moments.filter((m) => !seen.has(m.when) && seen.add(m.when)).map((m) => ({ id: m.when, label: m.label, when: m.when, sequence: '' }));
  return { kind: 'show', format: SEQ_FORMAT, id, name, type: SHOW_KINDS[type] ? type : 'regular', broadcast: '', live: false, cast: {}, slots, samples: { Example: structuredClone(k.sample) } };
}

// Which of a show's slots plays at a moment: the first with a sequence whose conditions pass, so a
// show lists its special cases above its usual one.
export const slotFor = (show, when, data = {}) => (show?.slots || []).find((s) => s.when === when && s.sequence && passes(s.if, data)) || null;

export function checkShow(show, docs) {
  const out = [];
  if (!show?.id) return ['the show has no id'];
  const k = kindOf(show), moments = new Set(k.moments.map((m) => m.when));
  for (const s of show.slots || []) {
    if (!s.sequence) continue;
    if (!moments.has(s.when)) out.push(moments.size ? `${show.id}: slot ${s.id} plays at "${s.when}", which a ${k.label.toLowerCase()} never calls (it calls ${[...moments].join(', ')})` : `${show.id}: slot ${s.id} plays at "${s.when}", but a ${k.label.toLowerCase()} doesn't call any moments yet`);
    const seq = docs[s.sequence];
    if (!seq) { out.push(`${show.id}: slot ${s.id} plays ${s.sequence}, which doesn't exist`); continue; }
    for (const r of Object.keys(seq.roles || {})) if (!show.cast?.[r]) out.push(`${show.id}: nobody's cast as ${r} for ${seq.id}`);
  }
  return out;
}
