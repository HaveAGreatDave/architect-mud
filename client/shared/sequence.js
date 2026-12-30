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
// A beat can hold whole conversations instead of one line (`talk`, "Conversations" below), and a sequence
// with `clear: true` frames its people so its graphics never cover them (`clear`, seq-clear.js).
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
import { parseAction, castCue, checkCues, isStaged, BURNS } from './stage-action.js';

export const SEQ_FORMAT = 1;

// A framing is how much of a subject fits top to bottom, in metres. `null` covers the whole set.
export const FRAMES = Object.freeze({
  full: { label: 'Whole set', cover: null },
  wide: { label: 'Wide', cover: 3.0 },
  two: { label: 'Two-shot', cover: 1.5 },
  // from the knees up: a fight, or somebody with something in their hands
  knees: { label: 'Knees up', cover: 1.45 },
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
  // an action film's (client/shared/stage-action.js): round somebody, along with them, up from their feet, the
  // background rushing in behind a face that stays the same size, and up and away off the floor
  arc: { label: 'Arc round' },
  follow: { label: 'Follow alongside' },
  tilt: { label: 'Tilt up' },
  dolly: { label: 'Dolly zoom' },
  rise: { label: 'Crane up' },
  topple: { label: 'Tips over' },
});
// Where the camera is for a shot, whatever the set's camera's own height: `angle` on a shot.
export const ANGLES = Object.freeze({
  '': { label: "The camera's own" }, low: { label: 'Low, looking up', h: 0.35 }, eye: { label: 'Eye level' }, high: { label: 'High, looking down', up: 1.9, back: 1 },
  top: { label: 'Straight down', up: 4, over: 0.9 }, floor: { label: 'On the floor', h: 0.08 },
});

export const CUTS = Object.freeze({
  cut: { label: 'Cut', ms: 0 },
  dissolve: { label: 'Dissolve', ms: 500 },
  dip: { label: 'Dip to black', ms: 700 },
  wipe: { label: 'Wipe', ms: 420 },
  // the show's own slabs across the picture, over in half a second: for the head of a segment, never mid-talk
  sting: { label: 'Sting', ms: 760 },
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

// The face a person wears through a beat (`beat.face[role]`): a mood off client/shared/expressions.js, by name
// at the usual strength (moodSpec) or as { m: 'angry', i: 0.4 } at one of its own. Nothing is their face as it is.
export const FACES = Object.freeze({ '': 'As they are', ...Object.fromEntries(MOODS.filter((m) => m !== 'neutral').map((m) => [m, m[0].toUpperCase() + m.slice(1)])) });

// Where a person looks: 'camera', a role, or nothing for their own idle glance.
export const LOOKS = Object.freeze({ auto: 'Automatic', camera: 'To camera', screen: 'At the screen' });

// A field is { k: key, label, type: text | lines | number | select | source | rows, opts }. `at` is
// seconds into the beat, `for` how long it stays up (0 is to the end of the beat).
const TIMED = [{ k: 'at', label: 'In at (s)', type: 'number' }, { k: 'for', label: 'Stays (s, 0 = the beat)', type: 'number' }];
const SIDE = { k: 'side', label: 'Side', type: 'select', opts: ['left', 'right'] };
// `room` on a kind is where it goes in a `clear` sequence (seq-clear.js): `side` is a column beside whoever's
// in shot, `low` a band under them, `top` one over them, `name` the strip under one person. A kind with no
// `room` has nowhere to go that's clear of people, and a `clear` sequence can't use it (checkSequence).
// `turn` and `turns`: on a conversation, the turn a graphic comes in at and how many it stays for (0, to the end).
const TURNS = [{ k: 'turn', label: 'From turn (0 = the first)', type: 'number' }, { k: 'turns', label: 'For turns (0 = the rest)', type: 'number' }];
const CORNER = { k: 'corner', label: 'Corner', type: 'select', opts: ['top-left', 'top-right', 'bottom-left', 'bottom-right'] };

export const GFX = Object.freeze({
  lower: { room: 'name', label: 'Lower third', icon: '▁', fields: [{ k: 'text', label: 'Name', type: 'text' }, { k: 'sub', label: 'Title', type: 'text' }, ...TIMED], make: { text: '{speaker.name}', sub: '', at: 0.4, for: 5 } },
  box: { room: 'side', label: 'Over-the-shoulder box', icon: '▣', fields: [{ k: 'source', label: 'Shows', type: 'source' }, { k: 'title', label: 'Caption', type: 'text' }, SIDE, ...TIMED], make: { source: 'feed', title: '', side: 'right', at: 0, for: 0 } },
  pip: { room: 'side', label: 'Picture in picture', icon: '◰', fields: [{ k: 'source', label: 'Shows', type: 'source' }, { k: 'title', label: 'Caption', type: 'text' }, CORNER, ...TIMED], make: { source: 'cam:cam1', title: '', corner: 'top-right', at: 0, for: 0 } },
  profile: { room: 'side', label: 'Player profile', icon: '☺', fields: [{ k: 'who', label: 'Who, from the data', type: 'person' }, { k: 'name', label: 'Or a name', type: 'text' }, { k: 'num', label: 'Number', type: 'text' }, { k: 'role', label: 'Position or role', type: 'text' }, { k: 'club', label: 'Club', type: 'text' }, { k: 'colour', label: 'Colour', type: 'text' }, { k: 'stats', label: 'Stats (label: value)', type: 'rows' }, SIDE, ...TIMED], make: { who: 'star', side: 'left', at: 0.3, for: 0 } },
  score: { room: 'top', label: 'Score panel', icon: '#', fields: [{ k: 'title', label: 'Above', type: 'text' }, { k: 'left', label: 'Left name', type: 'text' }, { k: 'leftScore', label: 'Left score', type: 'text' }, { k: 'right', label: 'Right name', type: 'text' }, { k: 'rightScore', label: 'Right score', type: 'text' }, { k: 'sub', label: 'Below', type: 'text' }, ...TIMED], make: { title: '{status}', left: '{away}', leftScore: '{awayScore}', right: '{home}', rightScore: '{homeScore}', sub: '{venue}', at: 0, for: 0 } },
  table: { room: 'side', label: 'Table', icon: '☰', fields: [{ k: 'title', label: 'Heading', type: 'text' }, { k: 'list', label: 'One row for each', type: 'list' }, { k: 'row', label: 'Each row (left: right)', type: 'text' }, { k: 'limit', label: 'At most', type: 'number' }, { k: 'rows', label: 'Or fixed rows (left: right)', type: 'rows' }, SIDE, ...TIMED], make: { title: 'Tonight', rows: ['{away}: {awayRecord}', '{home}: {homeRecord}'], side: 'right', at: 0.3, for: 0 } },
  full: { label: 'Full-screen card', icon: '■', fields: [{ k: 'title', label: 'Title', type: 'text' }, { k: 'sub', label: 'Under it', type: 'text' }, ...TIMED], make: { title: '{show}', sub: '', at: 0, for: 0 } },
  // a news desk's own: the story's headline across the bottom, the card over the anchor's shoulder, and
  // the network's mark in a corner. `colour` is the network's, so one show can be red and the next blue.
  strap: { label: 'Headline strap', icon: '▬', fields: [{ k: 'tag', label: 'Tag', type: 'text' }, { k: 'text', label: 'Headline', type: 'text' }, { k: 'sub', label: 'Under it', type: 'text' }, { k: 'colour', label: 'Colour', type: 'text' }, ...TIMED], make: { tag: 'Breaking', text: '{headline}', sub: '', colour: '', at: 0.3, for: 0 } },
  story: { room: 'side', label: 'Story card', icon: '▤', fields: [{ k: 'tag', label: 'Tag', type: 'text' }, { k: 'title', label: 'Big word', type: 'text' }, { k: 'text', label: 'Headline', type: 'text' }, { k: 'colour', label: 'Colour', type: 'text' }, SIDE, ...TIMED], make: { tag: 'Story {n}', title: '', text: '{headline}', colour: '', side: 'right', at: 0.2, for: 0 } },
  bug: { label: 'Network bug', icon: '◩', fields: [{ k: 'text', label: 'Name', type: 'text' }, { k: 'sub', label: 'Under it', type: 'text' }, { k: 'colour', label: 'Colour', type: 'text' }, CORNER, ...TIMED], make: { text: '{show}', sub: 'Live', colour: '', corner: 'top-left', at: 0, for: 0 } },
  ticker: { label: 'Ticker', icon: '»', fields: [{ k: 'text', label: 'Text', type: 'text' }, ...TIMED], make: { text: '', at: 0, for: 0 } },
  // The data package. A row is "Label: left | right", and a colour is a token, so one kind draws any two sides.
  versus: { room: 'side', label: 'Head to head', icon: '⇔', fields: [{ k: 'title', label: 'Heading', type: 'text' }, { k: 'left', label: 'Left name', type: 'text' }, { k: 'leftScore', label: 'Left score', type: 'text' }, { k: 'leftColour', label: 'Left colour', type: 'text' }, { k: 'right', label: 'Right name', type: 'text' }, { k: 'rightScore', label: 'Right score', type: 'text' }, { k: 'rightColour', label: 'Right colour', type: 'text' }, { k: 'rows', label: 'Rows (label: left | right)', type: 'rows' }, SIDE, ...TURNS, ...TIMED], make: { title: 'Head to head', left: '{away}', leftScore: '{awayScore}', leftColour: '{awayColour}', right: '{home}', rightScore: '{homeScore}', rightColour: '{homeColour}', rows: ['Record: {awayRecord} | {homeRecord}'], side: 'right', at: 0.2, for: 0 } },
  stat: { room: 'side', label: 'Big number', icon: '1', fields: [{ k: 'title', label: 'Heading', type: 'text' }, { k: 'value', label: 'The number', type: 'text' }, { k: 'label', label: 'What it counts', type: 'text' }, { k: 'sub', label: 'Under it', type: 'text' }, { k: 'pips', label: 'A mark for each (a number)', type: 'text' }, { k: 'colour', label: 'Colour', type: 'text' }, SIDE, ...TURNS, ...TIMED], make: { title: 'Tonight', value: '{margin}', label: 'the margin', sub: '', pips: '', colour: '', side: 'right', at: 0.2, for: 0 } },
  stars: { room: 'side', label: 'Ranked people', icon: '★', fields: [{ k: 'title', label: 'Heading', type: 'text' }, { k: 'list', label: 'One for each', type: 'list' }, { k: 'row', label: 'Under each name', type: 'text' }, { k: 'limit', label: 'At most', type: 'number' }, SIDE, ...TURNS, ...TIMED], make: { title: 'Three stars', list: 'stars', row: '{tonight}', limit: 3, side: 'right', at: 0.2, for: 0 } },
  // how a club or a player has been going: `list` of results, W for a win, and a bar up or down for each
  form: { room: 'side', label: 'Recent form', icon: '▥', fields: [{ k: 'title', label: 'Heading', type: 'text' }, { k: 'name', label: 'Whose', type: 'text' }, { k: 'value', label: 'The number', type: 'text' }, { k: 'sub', label: 'Under it', type: 'text' }, { k: 'list', label: 'The results', type: 'list' }, { k: 'colour', label: 'Colour', type: 'text' }, SIDE, ...TIMED], make: { title: 'Form', name: '{leader}', value: '', sub: '', list: 'form', colour: '', side: 'right', at: 0, for: 0 } },
  // a line over time: `list` rows with `x` (0 to 1) and `y`, up for the left side and down for the right
  flow: { room: 'side', label: 'Who led, and when', icon: '∿', fields: [{ k: 'title', label: 'Heading', type: 'text' }, { k: 'list', label: 'The points', type: 'list' }, { k: 'left', label: 'Up is', type: 'text' }, { k: 'leftColour', label: 'Up colour', type: 'text' }, { k: 'right', label: 'Down is', type: 'text' }, { k: 'rightColour', label: 'Down colour', type: 'text' }, { k: 'ticks', label: 'Along the bottom', type: 'list' }, { k: 'sub', label: 'Under it', type: 'text' }, SIDE, ...TURNS, ...TIMED], make: { title: 'Who led', list: 'flow', left: '{away}', leftColour: '{awayColour}', right: '{home}', rightColour: '{homeColour}', ticks: 'flowTicks', sub: '', side: 'right', at: 0.2, for: 0 } },
  // marks on a plan: the plan (`field`: { w, h, lines: [svg path] }) and the marks (`list`: x, y, colour,
  // `big`, `path`) both come off the data, so this draws a rink or a ballpark and knows neither
  plot: { room: 'side', label: 'Marks on a plan', icon: '⌖', fields: [{ k: 'title', label: 'Heading', type: 'text' }, { k: 'field', label: 'The plan, from the data', type: 'text' }, { k: 'list', label: 'The marks', type: 'list' }, { k: 'left', label: 'Left key', type: 'text' }, { k: 'leftColour', label: 'Left colour', type: 'text' }, { k: 'right', label: 'Right key', type: 'text' }, { k: 'rightColour', label: 'Right colour', type: 'text' }, { k: 'sub', label: 'Under it', type: 'text' }, SIDE, ...TURNS, ...TIMED], make: { title: 'The map', field: 'field', list: 'marks', left: '', leftColour: '', right: '', rightColour: '', sub: '', side: 'right', at: 0.2, for: 0 } },
  // a score by period or inning: `cols` rows with `label`, `left` and `right`
  grid: { room: 'low', label: 'Line score', icon: '▦', fields: [{ k: 'title', label: 'Heading', type: 'text' }, { k: 'cols', label: 'A column for each', type: 'list' }, { k: 'left', label: 'Top name', type: 'text' }, { k: 'leftColour', label: 'Top colour', type: 'text' }, { k: 'right', label: 'Bottom name', type: 'text' }, { k: 'rightColour', label: 'Bottom colour', type: 'text' }, { k: 'totals', label: 'Totals (label: top | bottom)', type: 'rows' }, ...TURNS, ...TIMED], make: { title: '{status}', cols: 'byPeriod', left: '{away}', leftColour: '{awayColour}', right: '{home}', rightColour: '{homeColour}', totals: ['T: {awayScore} | {homeScore}'], at: 0.2, for: 0 } },
  // the feed, or another camera, on a big framed monitor beside the speaker
  monitor: { room: 'side', label: 'Monitor', icon: '▶', fields: [{ k: 'source', label: 'Shows', type: 'source' }, { k: 'tag', label: 'Tag', type: 'text' }, { k: 'title', label: 'Caption', type: 'text' }, { k: 'sub', label: 'Under it', type: 'text' }, { k: 'colour', label: 'Colour', type: 'text' }, SIDE, ...TURNS, ...TIMED], make: { source: 'feed', tag: 'Live', title: '', sub: '', colour: '', side: 'right', at: 0.1, for: 0 } },
});
export const sideOf = (g) => g?.side || (/left/.test(g?.corner || '') ? 'left' : 'right');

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

// ── Conversations ──────────────────────────────────────────────────────────────────────────────
// `beat.talk` is a list of whole conversations, and the beat plays ONE of them, so an answer always fits
// what was asked. One is { if, turns: [{ role, text, excite, mood, act, face, look, shot }] }: `excite`
// (0 to 1) and `mood` are how the line's said, voice and face both; `act` and `face` are keyed by role, so
// the one listening can laugh; `shot` overrides the coverage. A conversation plays only if its conditions
// pass and every turn of it can be filled, so a missing fact never leaves half of one. One with conditions
// is about this game, so it counts double in the draw.
//
// The shots come off `seq.coverage`, role → the shots that cover them, taken in turn. The beat's own
// `shot` opens the conversation. Its graphics run the length of it (`turn`, `turns` on a graphic).
const fmix = (h) => { h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };
export const talkFits = (c, d) => passes(c.if, d) && !!c.turns?.length && c.turns.every((u) => fillable(u.text, d));
// A line as it's captioned: a token at the head of a sentence takes a capital ("the Red Sox").
const headed = (s) => s.replace(/(^|(?<!\.\.)[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase());

export function pickTalk(beat, data, seed = '', used = null) {
  const fit = (beat.talk || []).filter((c) => talkFits(c, data)), fresh = used ? fit.filter((c) => !used.has(c)) : fit;
  const ok = (fresh.length ? fresh : fit).flatMap((c) => (c.if?.length ? [c, c] : [c]));
  return ok.length ? ok[fmix(hash(`${seed}|${beat.id}`)) % ok.length] : null;
}
// Conversations as text, for the Studio and the build scripts. A blank line starts another one, an `if`
// line is a condition, `card name` a graphic the show keeps by that name (sports/highlight-show.js), and a turn is `role (tags): words`. The tags, in any order: a number is `excite`; a
// mood is the voice and the face; an act is done by the speaker; `col=laugh` is somebody else's act or
// face; `@close`, `@two` and `@cam2` are the framing or camera, and `@col` puts the shot on them. The first
// line of a conversation goes to the lens and an answer to whoever's being answered; `@lens` is an answer
// that goes to the viewer.
const TURN = /^([\w-]+)\s*(?:\(([^)]*)\))?\s*:\s*(.+)$/;
export function talkFromText(text) {
  const out = [];
  let cur = null;
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) { cur = null; continue; }
    if (!cur) out.push(cur = { turns: [] });
    const cd = /^card\s+([\w-]+)$/.exec(line);
    if (cd) { cur.card = cd[1]; continue; }
    const c = /^if\s+([\w.]+)\s+(>=|<=|!=|=|>|<|has|missing)\s*(.*)$/.exec(line);
    if (c) { (cur.if ||= []).push({ fact: c[1], op: c[2], ...(c[3] ? { value: c[3].trim() } : {}) }); continue; }
    const m = TURN.exec(line);
    if (!m) { cur.turns.push({ role: '', text: line }); continue; }
    const u = { role: m[1], text: m[3].trim() };
    for (const tag of (m[2] || '').split(/[\s,]+/).filter(Boolean)) {
      const other = /^([\w-]+)=(\w+)$/.exec(tag);
      if (tag[0] === '@') {
        const w = tag.slice(1);
        if (w === 'lens') { u.look = { [u.role]: 'camera' }; continue; }
        u.shot = { ...(u.shot || {}), ...(FRAMES[w] ? { frame: w } : /^(cam\d|wide\d|wide)$/.test(w) ? { cam: w } : { on: [w] }) };
      } else if (other) {
        if (actNamed(other[2])) (u.act ||= {})[other[1]] = actNamed(other[2]);
        else if (MOODS.includes(other[2])) (u.face ||= {})[other[1]] = other[2];
        else (u.unknown ||= []).push(tag);
      } else if (/^-?[\d.]+$/.test(tag)) u.excite = +tag;
      else if (MOODS.includes(tag)) u.mood = tag;
      else if (actNamed(tag)) (u.act ||= {})[u.role] = actNamed(tag);
      else (u.unknown ||= []).push(tag);
    }
    cur.turns.push(u);
  }
  return out.filter((c) => c.turns.length);
}
export function talkToText(talk) {
  return (talk || []).map((c) => [
    ...(c.card ? [`card ${c.card}`] : []),
    ...(c.if || []).map((x) => `if ${x.fact} ${x.op}${x.value != null && x.value !== '' ? ` ${x.value}` : ''}`),
    ...c.turns.map((u) => {
      const tags = [u.excite ? String(u.excite) : '', u.mood || '', ...Object.entries(u.act || {}).map(([r, a]) => (r === u.role ? a : `${r}=${a}`)), ...Object.entries(u.face || {}).map(([r, f]) => `${r}=${f}`),
        ...(u.look?.[u.role] === 'camera' ? ['@lens'] : []), ...(u.shot ? [u.shot.frame, u.shot.cam, ...[].concat(u.shot.on || [])].filter(Boolean).map((x) => `@${x}`) : [])].filter(Boolean);
      return `${u.role}${tags.length ? ` (${tags.join(' ')})` : ''}: ${u.text}`;
    })].join('\n')).join('\n\n');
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
  const out = [], cover = { n: {}, last: '' }, used = new Set();   // `used`: a repeated beat doesn't say the same thing twice
  let t = 0;
  // the shot for a turn nobody gave one: the role's coverage in turn, never the one that's already up
  const covered = (role) => {
    const list = seq.coverage?.[role];
    if (!list?.length) return { frame: 'medium', on: [role], move: 'drift', cut: 'cut' };
    let sh = null;
    for (let k = 0; k < list.length; k++) { cover.n[role] = (cover.n[role] || 0) + 1; sh = list[(cover.n[role] - 1) % list.length]; if (`${sh.cam}|${[].concat(sh.on || role)}` !== cover.last) break; }
    return { move: 'drift', cut: 'cut', on: [role], ...sh };
  };
  const talk = (beat, bi, d, i, s) => {
    const c = pickTalk(beat, d, s, used);
    if (!c) return;
    used.add(c);
    const run = [], sided = (beat.gfx || []).some((g) => GFX[g.kind]?.room === 'side' && passes(g.if, d));
    c.turns.forEach((u, n) => {
      const text = headed(fill(u.text, speakerData(d, cast, u.role)).trim());
      let shot = n === 0 && beat.shot?.frame ? beat.shot : covered(u.role);
      // the beat's shot opens on somebody else: the one who starts gets their own, cut to the same way
      if (n === 0 && beat.shot?.frame && !u.shot && ![].concat(beat.shot.on || u.role).includes(u.role)) shot = { ...covered(u.role), cut: beat.shot.cut || 'cut' };
      if (u.shot) shot = { ...shot, on: [u.role], ...u.shot };
      // a panel up beside one person: a shot of two has no side to spare
      if (seq.clear && sided && [].concat(shot.on || []).length > 1) shot = { ...covered(u.role), cut: shot.cut || 'cut' };
      cover.last = `${shot.cam}|${[].concat(shot.on || [])}`;
      const { say, talk: _t, gfx, ...rest } = beat;
      const face = { ...(beat.face || {}), ...(u.mood ? { [u.role]: u.mood } : {}), ...(u.face || {}) };
      const b = { ...rest, id: `${beat.id}.${n}`, shot, say: { role: u.role, lines: [u.text] }, ...(u.act ? { act: u.act } : {}), look: { ...(beat.look || {}), ...(n && c.turns[n - 1].role !== u.role ? { [u.role]: c.turns[n - 1].role } : {}), ...(u.look || {}) }, ...(Object.keys(face).length ? { face } : {}), gfx: u.gfx || [] };
      const it = { i: `${i}.${n}`, bi, beat: b, role: u.role, text, spoken: true, t0: t, dur: lineSeconds(text) + (n === c.turns.length - 1 ? beat.pad || 0 : 0), data: speakerData(d, cast, u.role), run, ...(u.excite ? { excite: u.excite } : {}), ...(u.mood ? { mood: u.mood } : {}) };
      if (n === 0) { it.runGfx = beat.gfx || []; it.runKey = `${beat.id}${/\./.test(String(i)) ? `#${i}` : ''}`; if (beat.roll) { const r = fill(beat.roll, d).trim(); if (r) it.roll = r; } }
      if (n === 0) it.talk = c;
      run.push(it); out.push(it);
      t += it.dur;
    });
  };
  const one = (beat, bi, d, i, s) => {
    if (!passes(beat.if, d)) return;
    if (beat.talk?.length) return talk(beat, bi, d, i, s);
    const raw = beat.say?.lines?.length ? pickLine(beat, d, s) : null;
    if (beat.say?.lines?.length && !raw && !beat.hold) return;
    const text = raw ? fill(raw, d).trim() : '';
    // (a beat with action in it can be held longer than its line, so a fall isn't cut off by a short one)
    // (`secs` is a film's own time for the beat, worked out with it: film-reel.js timeReel)
    const dur = text ? Math.max(lineSeconds(text) + (beat.pad || 0), beat.cues?.length ? beat.secs || beat.hold || 0 : 0) : Math.max(0.4, beat.secs || beat.hold || 3);
    const roll = beat.roll ? fill(beat.roll, d).trim() : '';
    cover.last = `${beat.shot?.cam}|${[].concat(beat.shot?.on || [])}`;
    out.push({ i, bi, beat, role: beat.say?.role || '', text, spoken: !!text, t0: t, dur, data: d, ...(roll ? { roll } : {}), ...(text && beat.excite ? { excite: beat.excite } : {}), ...(text && beat.mood ? { mood: beat.mood } : {}) });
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
  if (seq?.clear) clearing(out);
  return out;
}
// The sequence as it airs: only the conversations a timeline of it picked, so a TV isn't sent the ones it
// didn't. A repeated beat (`each`) picks once a row, so it keeps them all.
export function asAired(seq, tl) {
  const said = new Map(tl.filter((it) => it.talk && !it.beat.each).map((it) => [it.bi, it.talk]));
  return said.size ? { ...seq, beats: seq.beats.map((b, i) => (said.has(i) ? { ...b, talk: [said.get(i)] } : b.talk && !b.each ? { ...b, talk: [] , if: [{ fact: '_unaired', op: 'has' }] } : b)) } : seq;
}
export const timelineLength = (tl) => (tl.length ? tl[tl.length - 1].t0 + tl[tl.length - 1].dur : 0);
export const beatAt = (tl, t) => { let n = 0; for (let i = 0; i < tl.length; i++) if (t >= tl[i].t0) n = i; return n; };

// Each graphic a timeline puts up: { key, g, data, first, last }, the beats it runs from and to. A
// conversation's graphics belong to the whole of it. `id` on a graphic names it, so two beats running that
// both carry it keep the one that's up rather than bringing it in again.
export function graphicsOf(tl) {
  const out = [], held = new Map(), at = new Map(tl.map((it, n) => [it, n]));
  const put = (g, n, key, first, last, data) => {
    if (!passes(g.if, data)) return;
    const was = g.id && held.get(g.id);
    if (was && at.get(was.last) === at.get(first) - 1) { was.last = last; return; }
    const e = { key: g.id ? `~${g.id}#${at.get(first)}` : `${key}:${n}`, g, data, first, last };
    if (g.id) held.set(g.id, e);
    out.push(e);
  };
  for (const it of tl) {
    const end = it.run ? it.run.length - 1 : 0;
    (it.runGfx || []).forEach((g, n) => {
      const a = Math.max(0, Math.min(end, g.turn || 0)), z = g.turns ? Math.min(end, a + g.turns - 1) : end;
      put(g, n, it.runKey, it.run[a], it.run[z], it.data);
    });
    (it.beat.gfx || []).forEach((g, n) => put(g, n, `${it.beat.id}${typeof it.i === 'string' ? `#${it.i}` : ''}`, it, it, it.data));
  }
  return out;
}
// What a beat's picture has to leave room for (seq-clear.js), worked out once from what's up during it:
// { side: 'left' | 'right' | '', low, top, name }.
function clearing(tl) {
  const at = new Map(tl.map((it, n) => [it, n]));
  for (const it of tl) it.clear = { side: '', low: false, top: false, name: false };
  for (const e of graphicsOf(tl)) {
    const room = GFX[e.g.kind]?.room;
    if (!room) continue;
    const secs = e.g.for ? (e.g.at || 0) + e.g.for : Infinity;
    for (let n = at.get(e.first); n <= at.get(e.last); n++) {
      if (tl[n].t0 - e.first.t0 >= secs) break;
      if (room === 'side') tl[n].clear.side = sideOf(e.g); else tl[n].clear[room] = true;
    }
  }
}

// What's up at `t`, with a stable key, its text filled in that beat's data.
export function gfxAt(tl, t) {
  const out = [];
  for (const { key, g, data, first, last } of graphicsOf(tl)) {
    const from = first.t0 + (g.at || 0), to = g.for ? from + g.for : last.t0 + last.dur;
    if (t >= from && t < to) out.push({ key, g, data, left: to - t, first, last });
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
// `live` (sequence-player.js, a staged sequence) is where everybody's head is this frame: role → [u, y, v].
function subjectPoint(set, seq, on, live = null) {
  if (live?.[on]) return live[on];
  if (live && seq?.roles?.[on]) return null;   // not on the stage at all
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
//
// `clear` (a beat's, from timeline) says which parts of the picture its graphics take, and `foot` in it how much of
// the bottom the caption does: the people in shot are framed whole in what's left (peopleRegion), and a move is
// halved, so nobody drifts under a panel.
export const NAME_H = 0.13, LOW_H = 0.33, TOP_H = 0.17;
export function peopleRegion(clear = {}) {
  const r = { x0: 0.02, x1: 0.98, y0: 0.03, y1: 1 - (clear.foot || 0) };
  if (clear.side === 'right') r.x1 = 0.47; else if (clear.side === 'left') r.x0 = 0.53;
  if (clear.top) r.y0 += TOP_H;
  if (clear.low) r.y1 -= LOW_H;
  if (clear.name) r.y1 -= NAME_H;
  return r;
}
// Somebody as the picture has to hold them, in metres about their eyes: to the top of their hair, to the
// desk (or the waist, standing), and shoulder to shoulder.
export const BODY = { half: 0.3, up: 0.25, sit: 0.42, stand: 0.7 };
//
// `live` is a staged sequence's people as they are now, { now, start }, each role → [u, y, v] of their eyes: a shot on
// somebody who's moving turns with them, and a `follow` goes along beside them.
export function shotCamera(set, seq, shot = {}, k = 0, seconds = 0, aspect = 1.6, clear = null, live = null) {
  let c = set?.cameras?.[shot.cam] || Object.values(set?.cameras || {})[0] || { at: [0, 1], h: 1.5 };
  // a shot on one person from a camera that sees them side-on or from behind (often past somebody else
  // and through the desk) takes the camera that faces them best instead
  const one = Array.isArray(shot.on) ? (shot.on.length === 1 ? shot.on[0] : '') : shot.on || '';
  const oneMark = one && shot.frame !== 'full' && shot.frame !== 'wide' ? roleMark(set, seq, one) || set?.marks?.[one] : null;
  if (oneMark && set?.cameras && !live) {
    const ranked = camerasFacing(set, oneMark), mine = ranked.find((r) => set.cameras[r.id] === c);
    if (ranked[0] && (!mine || (mine.score < 0.6 && ranked[0].score > mine.score + 0.2))) c = set.cameras[ranked[0].id];
  }
  const ons = (Array.isArray(shot.on) ? shot.on : shot.on ? [shot.on] : []).map((o) => subjectPoint(set, seq, o, live?.now)).filter(Boolean);
  const frame = FRAMES[shot.frame] || FRAMES.medium;
  const focus = set?.focus || [0, 1.1, (set?.room?.d || 8) / 2];
  const whole = frame.cover == null || !ons.length;
  let target = whole ? [focus[0], focus[1], focus[2]] : ons.reduce((s, p) => [s[0] + p[0] / ons.length, s[1] + p[1] / ons.length, s[2] + p[2] / ons.length], [0, 0, 0]);
  let eye = [c.at[0], c.h ?? 1.5, c.at[1]];
  // `round` [degrees, metres, height]: a camera put where the shot needs it, that far round from the way they're facing
  // (0 is face on, 180 behind them) and that far off, in place of one of the set's own
  if (shot.round && shot.frame !== 'ots') {
    const on0 = [].concat(shot.on || [])[0], m = on0 ? roleMark(set, seq, on0) || set?.marks?.[on0] : null;
    const a = (live?.face?.[on0] ?? (m?.yaw ?? 180) * Math.PI / 180) + (+shot.round[0] || 0) * Math.PI / 180, d = +shot.round[1] || 2.2, hw = (set?.room?.w || 10) / 2 - 0.25, dep = (set?.room?.d || 8) - 0.25;
    eye = [Math.max(-hw, Math.min(hw, target[0] + Math.sin(a) * d)), +shot.round[2] || (whole ? 1.6 : Math.max(0.5, target[1])), Math.max(-1.75, Math.min(dep, target[2] + Math.cos(a) * d))];
  }
  const dist0 = Math.max(0.5, Math.hypot(target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]));
  // two people have to fit across the picture
  let spread = 0;
  for (const p of ons) spread = Math.max(spread, Math.hypot(p[0] - target[0], p[2] - target[2]) * 2);
  let cover = whole ? (set?.room?.h || 3.5) * 1.05 : Math.max(frame.cover, (spread + 0.9) / Math.max(0.5, +aspect || 1.6));
  // and up it: one of them on their feet and the other on the floor (only in a film, where people get up and fall down)
  if (live && !whole && ons.length > 1) cover = Math.max(cover, (ons.reduce((m, p) => Math.max(m, p[1] - target[1]), 0) + 0.2) / 0.33);
  // graphics up: the people whole, in the part of the picture the graphics leave
  const room = clear && !whole && !frame.prop && shot.frame !== 'ots' && (clear.side || clear.low || clear.top || clear.name) ? peopleRegion(clear) : null;
  if (room) {
    const a = Math.max(0.5, +aspect || 1.6), w = spread + BODY.half * 2.2, sat = (roleMark(set, seq, [].concat(shot.on)[0])?.pose || 'sit') === 'sit', down = sat ? BODY.sit + 0.1 : BODY.stand;   // (their hands on the desk come lower in the picture than they do)
    const h = BODY.up + down, rw = room.x1 - room.x0, rh = room.y1 - room.y0;
    cover = Math.max(ons.length > 1 ? 0 : Math.min(frame.cover, 1.1), h / rh, w / ((clear.side ? rw * 0.94 : rw) * a));
    const sx = (room.x0 + room.x1) / 2, sy = room.y0 + (rh - h / cover) * 0.4 + BODY.up / cover;
    const fx = target[0] - eye[0], fz = target[2] - eye[2], fl = Math.hypot(fx, fz) || 1, off = (0.5 - sx) * cover * a;
    // the picture's right is (-fz, fx): +u is on the left (room-renderer.js)
    target = [target[0] - (fz / fl) * off, target[1] + (sy - 0.5) * cover, target[2] + (fx / fl) * off];
  } else if (!whole && !frame.prop) target = [target[0], target[1] - cover * 0.17, target[2]];
  // over the shoulder: from just behind the first person, a little to one side, onto the second
  if (shot.frame === 'ots' && ons.length >= 2) {
    const [sh, to] = ons, dx = sh[0] - to[0], dz = sh[2] - to[2], l = Math.hypot(dx, dz) || 1, side = shot.round ? Math.sign(+shot.round[0] || 1) : Math.sign(c.at[0] - sh[0] || 1);
    eye = [sh[0] + (dx / l) * 0.75 + (dz / l) * 0.36 * side, sh[1] + 0.06, sh[2] + (dz / l) * 0.75 - (dx / l) * 0.36 * side];
    target = [to[0], to[1] - 0.12, to[2]];
    cover = frame.cover;
  }

  const angle = ANGLES[shot.angle];
  if (angle?.label && (angle.h != null || angle.up != null) && shot.frame !== 'ots') {
    // under them or over them, on the same side as the set's camera
    const fx = target[0] - eye[0], fz = target[2] - eye[2], fl = Math.hypot(fx, fz) || 1;
    if (angle.over) eye = [target[0] - (fx / fl) * angle.over, Math.min((set?.room?.h || 4) - 0.25, target[1] + angle.up), target[2] - (fz / fl) * angle.over];
    else if (angle.up != null) eye = [eye[0], Math.min((set?.room?.h || 4) - 0.3, target[1] + angle.up), eye[2]];
    else { const near = Math.min(0.5, 2.4 / fl); eye = [eye[0] + fx * (0.35 * near), (whole ? 0 : Math.max(0, target[1] - 1.75)) + angle.h, eye[2] + fz * (0.35 * near)]; }
  }
  // along with them: the camera goes as far as they've gone since the beat began
  // (a `round` camera is already placed off where they are now)
  if (shot.move === 'follow' && live?.start && !whole && (!shot.round || shot.frame === 'ots')) {
    const from = [].concat(shot.on || []).map((o) => live.start[o]).filter(Boolean);
    if (from.length === ons.length && ons.length) {
      const gone = [0, 1, 2].map((j) => ons.reduce((a, p, i) => a + (p[j] - from[i][j]) / ons.length, 0)), hw = (set?.room?.w || 10) / 2 - 0.25, dep = (set?.room?.d || 8) - 0.25;
      eye = [Math.max(-hw, Math.min(hw, eye[0] + gone[0])), eye[1] + gone[1], Math.max(-1.75, Math.min(dep, eye[2] + gone[2]))];
    }
  }

  // `speed` (SPEEDS): a slow move is still going at the cut, a fast one is done early and holds
  const kk = Math.max(0, Math.min(1, k * (SPEEDS[shot.speed] || 1)));
  const e = ease(kk), amt = (shot.amt ?? 1) * (room ? 0.5 : 1), move = shot.move || 'none';
  let dyaw = 0;
  if (move === 'push') cover *= lerp(room ? 1.05 : 1.14, room ? 1 : 1 - 0.08 * amt, e);
  else if (move === 'pull') cover *= lerp(room ? 1 : 1 - 0.08 * amt, room ? 1.05 : 1.14, e);
  else if (move === 'drift') cover *= lerp(1.03, 0.98, e);
  else if (move === 'pan') dyaw = lerp(-0.09, 0.09, e) * amt;
  else if (move === 'truck' || move === 'orbit') {
    const dx = target[0] - eye[0], dz = target[2] - eye[2], d = Math.hypot(dx, dz) || 1;
    if (move === 'truck') { const s = lerp(-0.5, 0.5, e) * amt; eye = [eye[0] + (dz / d) * s, eye[1], eye[2] - (dx / d) * s]; } else {
      const a = lerp(-0.22, 0.22, e) * amt, ca = Math.cos(a), sa = Math.sin(a);
      eye = [target[0] - (dx * ca - dz * sa), eye[1], target[2] - (dx * sa + dz * ca)];
    }
  } else if (move === 'crane') eye = [eye[0], eye[1] + lerp(0.9, 0, e) * amt, eye[2]];
  else if (move === 'rise') { eye = [eye[0], Math.min((set?.room?.h || 4) - 0.25, eye[1] + lerp(0, 1.8, e) * amt), eye[2]]; cover *= lerp(1, 1.35, e); }
  else if (move === 'tilt') target = [target[0], target[1] - lerp(1.15, 0, e) * amt, target[2]];
  else if (move === 'arc') {
    const dx = target[0] - eye[0], dz = target[2] - eye[2], a = lerp(-0.62, 0.62, e) * amt, ca = Math.cos(a), sa = Math.sin(a), hw = (set?.room?.w || 10) / 2 - 0.25, dep = (set?.room?.d || 8) - 0.25;
    // (never through a wall)
    eye = [Math.max(-hw, Math.min(hw, target[0] - (dx * ca - dz * sa))), eye[1], Math.max(-1.75, Math.min(dep, target[2] - (dx * sa + dz * ca)))];
  } else if (move === 'dolly') {
    // in towards them as the lens widens: they stay the same size and what's behind them falls away
    const q = lerp(0, 0.58, e) * amt;
    eye = [lerp(eye[0], target[0], q), lerp(eye[1], target[1], q), lerp(eye[2], target[2], q)];
  }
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
  let yaw = Math.atan2(dx, dz) + dyaw, pitch = Math.atan2(dy, flat), roll = (+shot.roll || 0) * Math.PI / 180;
  if (move === 'jolt') { const j = Math.max(0, 1 - k * 4); yaw += Math.sin(seconds * 23) * 0.03 * j * amt; pitch += (0.06 * j + Math.sin(seconds * 19) * 0.02 * j) * amt; }
  if (move === 'topple') roll += lerp(0, 24, ease(Math.min(1, k * 2.2))) * amt * Math.PI / 180;
  if (move === 'handheld' || move === 'follow') { yaw += Math.sin(seconds * 1.7) * 0.004 * amt + Math.sin(seconds * 3.1) * 0.002; pitch += Math.sin(seconds * 2.3) * 0.003 * amt; }
  const fov = Math.max(FOV_MIN, Math.min(FOV_MAX, 2 * Math.atan(cover / 2 / dist) * 180 / Math.PI));
  return { eye, yaw, pitch, fov, ...(roll ? { roll } : {}), ...focusOf(set, seq, shot, k, eye, ons, live) };
}
// What the lens is sharp at, metres from it, for a shot with a `focus`: on that person, mark or prop, or racked from
// whoever the shot's on to them over the middle of the beat.
function focusOf(set, seq, shot, k, eye, ons, live) {
  if (!shot.focus) return null;
  const to = subjectPoint(set, seq, shot.focus, live?.now), far = (p) => Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]);
  if (!to) return null;
  const a = ons[0] ? far(ons[0]) : far(to), e = ease(Math.max(0, Math.min(1, (k - 0.3) / 0.3)));
  return { focus: Math.max(0.3, lerp(a, far(to), e)) };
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
  // an action film's
  KNEES: ['knees', 'none'], COWBOY: ['knees', 'none'], FULL: ['full', 'none'], ARC: ['knees', 'arc'], TILT: ['knees', 'tilt'], VERTIGO: ['medium', 'dolly'],
  CRASH: ['tight', 'snap'], CRANE_UP: ['wide', 'rise'], RISE: ['wide', 'rise'], TOPPLE: ['medium', 'topple'], TRUCK: ['medium', 'truck'], DRIFT: ['medium', 'drift'], JOLT: ['medium', 'jolt'],
};
// A second word can change the framing or the move of the first: `FOLLOW WIDE Mags`, `CLOSE HANDHELD on Roth`.
const FRAME_WORDS = { WIDE: 'wide', KNEES: 'knees', MEDIUM: 'medium', CLOSE: 'close', TIGHT: 'tight', EXTREME: 'extreme', TWO: 'two', FULL: 'full', INSERT: 'insert' };
const MOVE_WORDS = { HANDHELD: 'handheld', PUSH: 'push', PULL: 'pull', DRIFT: 'drift', PAN: 'pan', TRUCK: 'truck', ORBIT: 'orbit', ARC: 'arc', TILT: 'tilt', FOLLOW: 'follow', SNAP: 'snap', WHIP: 'whip', JOLT: 'jolt', CRANE: 'crane', RISE: 'rise', DOLLY: 'dolly', TOPPLE: 'topple', DROP: 'drop', SIDE: 'side', LOCKED: 'none' };
const SPEED_WORDS = { SLOW: 'slow', SLOWLY: 'slow', GENTLY: 'slow', FAST: 'fast', QUICK: 'fast', QUICKLY: 'fast' };
const NOT_A_NAME = new Set(['on', 'to', 'the', 'and', 'with', 'at', 'in', 'out', 'onto', 'into', 'of', 'a', '&']);
export function parseCamLabel(label) {
  const m = /^CAM\s*[—-]\s*(\d+)\s*(?:[—-]\s*(.*))?$/.exec(String(label || '').trim());
  if (!m) return null;
  const words = (m[2] || '').trim().split(/\s+/).filter(Boolean);
  const at = words.findIndex((w) => CAM_WORDS[w.toUpperCase()]);
  let [frame, move] = at >= 0 ? CAM_WORDS[words[at].toUpperCase()] : ['medium', 'none'];
  if (at >= 0 && at + 1 < words.length) { const w2 = words[at + 1]; if (w2 === w2.toUpperCase()) { if (FRAME_WORDS[w2] && !MOVE_WORDS[w2]) frame = FRAME_WORDS[w2]; else if (MOVE_WORDS[w2] && !/^(ZOOM|OVER_SHOULDER|OTS)$/.test(words[at].toUpperCase())) move = MOVE_WORDS[w2]; } }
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
      if (nd.mood) { delete after[role]; if (nd.mood === 'neutral') delete moods[role]; else if (FACES[nd.mood]) moods[role] = nd.i != null ? { m: nd.mood, i: nd.i } : nd.mood; }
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
// `sets` (id → set, resolved) is every set the sequence uses, for one that changes set as it goes (`beat.set`).
export const setIdAt = (seq, i) => { let id = seq?.set || ''; for (let k = 0; k <= i && k < (seq?.beats || []).length; k++) if (seq.beats[k].set) id = seq.beats[k].set; return id; };
export const setsUsed = (seq) => [...new Set([seq?.set, ...(seq?.beats || []).map((b) => b.set)].filter(Boolean))];
export function checkSequence(seq, set, sets = null) {
  const out = [];
  if (!seq?.id) out.push('the sequence has no id');
  if (!Array.isArray(seq?.beats) || !seq.beats.length) { out.push(`${seq?.id}: no beats`); return out; }
  if (!set) { out.push(`${seq.id}: no set`); return out; }
  const ids = new Set();
  // a prop a beat puts on the stage (`dress`) is something a shot can be on
  const propIds = new Set(seq.beats.flatMap((b) => (b.dress || []).map((c) => c.prop?.id).filter(Boolean))), staged = isStaged(seq), first = set;
  seq.beats.forEach((b, i) => {
    const at = `${seq.id} beat ${i + 1}${staged ? ` (${b.id})` : ''}`;
    if (sets && b.set) { set = sets[b.set] || null; if (!set) { out.push(`${at}: no set called ${b.set}`); set = first; } }
    for (const e of checkCues(b, seq, set)) out.push(`${at}: ${e}`);
    if (b.shot?.angle && !ANGLES[b.shot.angle]) out.push(`${at}: no angle called ${b.shot.angle}`);
    if (!b.id || ids.has(b.id)) out.push(`${at}: its id is missing or repeated`);
    ids.add(b.id);
    for (const c of b.dress || []) for (const e of checkDress(set, c)) out.push(`${at}: ${e}`);
    for (const e of checkPose(b.pose, seq.roles || {})) out.push(`${at}: ${e}`);
    for (const [r, f] of Object.entries(b.face || {})) { const m = typeof f === 'string' ? f : f?.m; if (m && !MOODS.includes(m)) out.push(`${at}: no mood called ${m} for ${r}`); }
    if (b.shot?.cam && !set.cameras?.[b.shot.cam]) out.push(`${at}: there's no camera ${b.shot.cam} on ${set.id}`);
    if (b.shot?.frame && !FRAMES[b.shot.frame]) out.push(`${at}: no framing called ${b.shot.frame}`);
    if (b.shot?.move && !MOVES[b.shot.move]) out.push(`${at}: no move called ${b.shot.move}`);
    if (b.shot?.cut && !CUTS[b.shot.cut]) out.push(`${at}: no cut called ${b.shot.cut}`);
    for (const on of [].concat(b.shot?.on || [])) if (!(staged && seq.roles?.[on]) && !roleMark(set, seq, on) && !set.marks?.[on] && !propIds.has(on) && !propPoint(set, on)) out.push(`${at}: the shot is on ${on}, who has no mark`);
    if (b.say?.role && !seq.roles?.[b.say.role]) out.push(`${at}: ${b.say.role} speaks and isn't a role`);
    if (b.say && !(b.say.lines || []).length && !b.hold) out.push(`${at}: a spoken beat with no lines`);
    for (const g of [...(b.gfx || []), ...(b.talk || []).flatMap((c) => c.turns.flatMap((u) => u.gfx || []))]) {
      if (!GFX[g.kind]) out.push(`${at}: no graphic called ${g.kind}`);
      else if (seq.clear && !GFX[g.kind].room) out.push(`${at}: a ${GFX[g.kind].label.toLowerCase()} has no place clear of the people, and this sequence keeps its graphics clear`);
    }
    (b.talk || []).forEach((c, n) => {
      const cat = `${at} conversation ${n + 1}`;
      if (!c.turns?.length) out.push(`${cat}: nobody says anything`);
      for (const x of c.if || []) if (!OPS[x.op]) out.push(`${cat}: no condition called ${x.op}`);
      for (const u of c.turns || []) {
        const who = `${cat}, "${String(u.text).slice(0, 30)}"`;
        if (!seq.roles?.[u.role]) out.push(`${who}: ${u.role || 'nobody'} speaks and isn't a role`);
        if (u.unknown?.length) out.push(`${who}: no mood, act or framing called ${u.unknown.join(', ')}`);
        if (u.mood && !MOODS.includes(u.mood)) out.push(`${who}: no mood called ${u.mood}`);
        for (const r of [...Object.keys(u.act || {}), ...Object.keys(u.face || {})]) if (!seq.roles?.[r]) out.push(`${who}: ${r} isn't a role`);
        if (u.shot?.cam && !set.cameras?.[u.shot.cam]) out.push(`${who}: there's no camera ${u.shot.cam} on ${set.id}`);
        for (const on of [].concat(u.shot?.on || [])) if (!roleMark(set, seq, on)) out.push(`${who}: the shot is on ${on}, who has no mark`);
      }
    });
    for (const c of [...(b.if || []), ...(b.gfx || []).flatMap((g) => g.if || [])]) if (!OPS[c.op]) out.push(`${at}: no condition called ${c.op}`);
  });
  for (const [r, list] of Object.entries(seq.coverage || {})) {
    if (!seq.roles?.[r]) out.push(`${seq.id}: coverage for ${r}, who isn't a role`);
    for (const c of list || []) if (!set.cameras?.[c.cam]) out.push(`${seq.id}: coverage of ${r} on ${c.cam}, which ${set.id} doesn't have`); else if (!FRAMES[c.frame]) out.push(`${seq.id}: coverage of ${r} in a framing called ${c.frame}`);
  }
  // (a staged sequence puts its own people on their marks, checkCues)
  if (!staged) for (const [r, v] of Object.entries(seq.roles || {})) if (!set.marks?.[v.mark || r]) out.push(`${seq.id}: role ${r} stands on ${v.mark || r}, which ${set.id} doesn't have`);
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
