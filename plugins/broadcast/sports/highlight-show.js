// THE HIGHLIGHT SHOWS. Each league's own studio show on the slate channel between games: the
// day's results with the big plays replayed, the table, the leaders, the season's storylines,
// a guest, and the games coming up. Docs: docs/systems-broadcast.md, "The highlight shows".
//
// A show is content: a `media_graphics` row of `kind: 'magazine'` names it, its sport, its
// hosts, its guests and every line it says, in pools keyed by segment. This file knows no club,
// no host and no league; it reads the season's results and table, picks what's worth saying, and
// fills the pools' tokens. Nothing is simulated: the games are the ones every TV already saw.
//
// Storylines are worked out from the season's results each time (streaks, a title race, a
// runaway leader, the basement, a slide, a surge, a rivalry, an upset), so they move with the
// results and the booth and the show tell the same ones all month without anything stored.
//
// Pure: regress builds a show from made-up seasons.

import { passes, fillable, fill as fillFrom, tokensIn } from '../../../client/shared/sequence.js';
import { talkHold } from '../sequences.js';
import { nickOf } from './facts.js';
import { candidatesOf, cutReel, finish, REEL_SECS } from './highlight-reel.js';

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const word = (n) => (n >= 0 && n < NUM.length ? NUM[n] : String(n));
const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const ordinal = (n) => ORD[n] || `${n}th`;
const score = (n) => (n === 0 ? 'nothing' : word(n));
// After the tokens are in: one of anything is singular, a name ending in s takes a bare
// apostrophe, and every sentence starts with a capital.
const SING = { games: 'game', goals: 'goal', runs: 'run', wins: 'win', points: 'point', losses: 'loss', meetings: 'meeting', 'home runs': 'home run', assists: 'assist', straight: 'straight' };
export function tidy(t) {
  return String(t)
    .replace(/\b(one|One) (games|goals|runs|wins|points|losses|meetings|home runs)\b/g, (m, o, n) => `${o} ${SING[n]}`)
    .replace(/s's\b/g, "s'")
    .replace(/(^|[.!?]\s+)([a-z])/g, (m, a, c) => a + c.toUpperCase());
}

// A seeded stream (murmur3's finaliser over FNV-1a, so keys a digit apart don't cluster).
export function showRand(key) {
  let h = 0x811c9dc5;
  for (const ch of String(key)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  let s = h >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pickOf = (rand, arr) => (arr && arr.length ? arr[Math.floor(rand() * arr.length)] : null);
const shuffle = (rand, arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// ── the season, read ──────────────────────────────────────────────────────────
// `results` every game this season, oldest first: { a, h, as, hs, ot }.
export function formOf(results, team) {
  const out = [];
  for (const r of results || []) {
    if (r.a !== team && r.h !== team) continue;
    const us = r.a === team ? r.as : r.hs, them = r.a === team ? r.hs : r.as;
    out.push(us > them ? 'W' : r.ot ? 'O' : 'L');
  }
  return out;
}
function streak(form) {
  if (!form.length) return null;
  const w = form[form.length - 1] === 'W';
  let n = 0;
  for (let i = form.length - 1; i >= 0 && (form[i] === 'W') === w; i--) n++;
  return { kind: w ? 'W' : 'L', n };
}
const recOf = (sport, r) => (!r ? '' : sport === 'hockey' ? `${r.wins}-${r.losses}-${r.otl || 0}` : `${r.wins}-${r.losses}`);
const recSaid = (sport, r) => (!r ? 'no record yet' : sport === 'hockey' ? `${word(r.wins)} and ${word(r.losses)}${r.otl ? ` and ${word(r.otl)}` : ''}` : `${word(r.wins)} and ${word(r.losses)}`);
const ptsOf = (sport, r) => (sport === 'hockey' ? (r.points || 0) : r.wins - r.losses);
const gpOf = (r) => (r ? r.wins + r.losses + (r.otl || 0) : 0);

export function seriesOf(results, a, b) {
  let aw = 0, bw = 0, close = 0;
  const games = [];
  for (const r of results || []) {
    if (!((r.a === a && r.h === b) || (r.a === b && r.h === a))) continue;
    const winner = r.as > r.hs ? r.a : r.h;
    if (winner === a) aw++; else bw++;
    if (Math.abs(r.as - r.hs) <= 1) close++;
    games.push({ away: r.a, home: r.h, awayScore: r.as, homeScore: r.hs, winner, ...(r.ot ? { ot: 1 } : {}) });
  }
  return { games, aw, bw, close };
}

// Every storyline worth telling about the league right now, best first:
// { key, p, clubs: [names], tok: {...}, card: {...} }. `key` is a pool under `story.`.
export function seasonStorylines(sport, rows = [], results = []) {
  const out = [];
  const byTeam = new Map(rows.map((r, i) => [r.team, { ...r, rank: i + 1 }]));
  const played = rows.reduce((t, r) => t + gpOf(r), 0) / Math.max(1, rows.length);
  if (played < 2) return out;
  const unit = sport === 'hockey' ? 'points' : 'games';
  for (const r of rows) {
    const form = formOf(results, r.team), s = streak(form), last5 = form.slice(-5), w5 = last5.filter((c) => c === 'W').length;
    const card = { club: r.team, record: recOf(sport, r), form: form.slice(-10), rank: byTeam.get(r.team).rank };
    const tok = { club: r.team, n: word(s?.n || 0), record: recSaid(sport, r), place: ordinal(byTeam.get(r.team).rank) };
    if (s && s.kind === 'W' && s.n >= 3) out.push({ key: 'hot', p: 3 + s.n, clubs: [r.team], tok, card: { ...card, head: `${s.n} STRAIGHT`, tone: 'hot' } });
    if (s && s.kind === 'L' && s.n >= 3) out.push({ key: 'cold', p: 2 + s.n, clubs: [r.team], tok, card: { ...card, head: `${s.n} STRAIGHT LOSSES`, tone: 'cold' } });
    const pct = gpOf(r) ? r.wins / gpOf(r) : 0;
    if (form.length >= 7 && last5.length === 5) {
      if (w5 >= 4 && pct < 0.55) out.push({ key: 'surge', p: 5, clubs: [r.team], tok: { ...tok, w5: word(w5) }, card: { ...card, head: `${w5} OF LAST 5`, tone: 'hot' } });
      if (w5 <= 1 && pct > 0.5) out.push({ key: 'slide', p: 5, clubs: [r.team], tok: { ...tok, w5: word(w5) }, card: { ...card, head: `${w5} OF LAST 5`, tone: 'cold' } });
    }
  }
  if (rows.length >= 2) {
    const [a, b] = rows, gap = ptsOf(sport, a) - ptsOf(sport, b);
    const tok = { club: a.team, other: b.team, gap: word(Math.abs(gap)), unit, record: recSaid(sport, a), otherRecord: recSaid(sport, b) };
    const card = { clubs: [a.team, b.team], records: [recOf(sport, a), recOf(sport, b)], gap };
    if (gap <= (sport === 'hockey' ? 2 : 1) && played >= 3) out.push({ key: 'race', p: 7, clubs: [a.team, b.team], tok, card: { ...card, head: 'THE RACE', tone: 'race' } });
    else if (gap >= (sport === 'hockey' ? 6 : 4)) out.push({ key: 'runaway', p: 4 + Math.min(4, gap >> 1), clubs: [a.team], tok, card: { ...card, head: 'RUNAWAY', tone: 'hot' } });
    const z = rows[rows.length - 1];
    if (gpOf(z) >= 3 && z.wins <= Math.floor(gpOf(z) / 3)) out.push({ key: 'basement', p: 3, clubs: [z.team], tok: { club: z.team, record: recSaid(sport, z), wins: word(z.wins) }, card: { club: z.team, record: recOf(sport, z), form: formOf(results, z.team).slice(-10), rank: rows.length, head: 'THE BASEMENT', tone: 'cold' } });
  }
  // rivalries: a pair that's met at least twice and keeps it close, or split it
  const pairs = new Map();
  for (const r of results) { const k = [r.a, r.h].sort().join('|'); pairs.set(k, (pairs.get(k) || 0) + 1); }
  for (const [k, n] of pairs) {
    if (n < 2) continue;
    const [a, b] = k.split('|'), s = seriesOf(results, a, b);
    if (Math.abs(s.aw - s.bw) > 1 && s.close < 2) continue;
    out.push({ key: 'rivalry', p: 2 + n + s.close, clubs: [a, b], tok: { club: a, other: b, aw: score(s.aw), bw: score(s.bw), met: word(n), close: word(s.close) },
      card: { clubs: [a, b], series: [s.aw, s.bw], games: s.games.slice(-4), head: 'RIVALRY', tone: 'race' } });
  }
  // an upset in the last few results: a bottom-half club over a top-two
  const top = new Set(rows.slice(0, 2).map((r) => r.team)), bottom = new Set(rows.slice(Math.ceil(rows.length / 2)).map((r) => r.team));
  for (const r of results.slice(-6).reverse()) {
    const win = r.as > r.hs ? r.a : r.h, lose = win === r.a ? r.h : r.a;
    if (bottom.has(win) && top.has(lose)) {
      out.push({ key: 'upset', p: 4, clubs: [win, lose], tok: { club: win, other: lose, score: `${Math.max(r.as, r.hs)} to ${Math.min(r.as, r.hs)}` },
        card: { clubs: [win, lose], records: [recOf(sport, byTeam.get(win)), recOf(sport, byTeam.get(lose))], head: 'GIANT KILLERS', tone: 'hot' } });
      break;
    }
  }
  return out.sort((x, y) => y.p - x.p);
}

// The storyline the booth tells before a game between two clubs: the best one about either.
export function storylineFor(sport, rows, results, a, b) {
  return seasonStorylines(sport, rows, results).find((t) => t.clubs.includes(a) || t.clubs.includes(b)) || null;
}

// how long before a replay's called its tape goes to the picture (ms)
const CUE_MS = 6000;

// ── the plays ────────────────────────────────────────────────────────────────
const whenIn = (w) => (w === 'overtime' ? 'in overtime' : `in the ${String(w).replace(/^(1st|2nd|3rd)\b/, (m) => ({ '1st': 'first', '2nd': 'second', '3rd': 'third' }[m]))}`);
// A game's plays worth running back, with the tape of each (sports/highlight-reel.js).
export function reelOf(sport, game, tape) {
  if (!tape || !game?.beats?.length) return [];
  return candidatesOf(sport, game).map((c) => finish(c, tape.play(game.beats[c.i], c.i))).filter(Boolean);
}

// A pool's entry as turns: { if, card, turns: [{ role, text, excite, mood }] }. A row may write one as a plain
// string (the lead says it), a list of [role, text], or in full, which is what talkFromText (client/shared/
// sequence.js) gives. `if` is asked of what's known where the pool's used, and `card` names one of the row's `cards`.
export const asTalk = (t, lead = 'h') => (typeof t === 'string' ? { turns: [{ role: lead, text: t }] } : Array.isArray(t) ? { turns: t.map(([role, text]) => ({ role, text })) } : t);

const CLUB_KEYS = new Set(['winner', 'loser', 'away', 'home', 'club', 'other', 'leader', 'last', 'pick', 'team']);

// A card with something to say: its number's known, and at least one of its rows (two starters with no figures
// yet, on the season's first night, would go up as two names and an empty panel).
const cardStands = (gfx, data) => (gfx || []).every((g) => (typeof g.value !== 'string' || fillable(g.value, data)) && (!Array.isArray(g.rows) || !g.rows.length || g.rows.some((r) => fillable(r, data))));

// The part of the facts a card's graphics read: whatever their tokens and lists name.
export function cardData(gfx, facts) {
  const out = {};
  const take = (path) => { const k = String(path).split('.')[0]; if (k in facts) out[k] = facts[k]; };
  const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (typeof v === 'string') { const ts = tokensIn(v); if (ts.length) ts.forEach(take); else take(v); } };
  for (const g of gfx) for (const [k, v] of Object.entries(g)) if (k !== 'kind') walk(v);
  for (const k of ['away', 'home', 'awayNick', 'homeNick']) take(k);
  return out;
}

// ── the show ──────────────────────────────────────────────────────────────────
// `def` the magazine row's content; `cast` { host, cohost } names (the row's '{announcer}' and
// '{analyst}' filled from the script); `day` { results: [{ game, venue, tape }], label } the games to
// recap; `rows` the table; `results` the season; `extras` the sport's fold (leaders);
// `upcoming` [{ away, home, when, final }]; `factsOf(game, tape)` everything the booth
// knows at the end of one (sports/facts.js factsAt), which a conversation can ask about and say; `key` seeds it.
//
// The loop airs several EDITIONS of a show, and `memory` (one object, handed to each in turn) is what
// the ones before this ran: the plays, the conversations, the guests, the stories, and the look of the
// last replay. An even edition goes game by game, each game's score, its reel, and how it was won. An
// odd one counts down the best plays left. The table, the leaders, the stories and the guest take
// turns: half of them in one edition, the other half in the next.
//
// A replay goes: the tape's cued on the line before it (`cue`, so the picture's ready when it's called),
// the hosts talk over it, and after some of them they're back on the set with it running on the monitor
// beside them (`react`). No two replays running are of the same thing, from one game to the next too.
//
// Returns { name, lines: [{ speaker, text, excite, mood, graphic, scorebug, hold }], hosts, guests }.
export function buildHighlightShow({ def, sport, cast, day, rows = [], results = [], extras = {}, upcoming = [], factsOf = () => null, clubs = {}, key = '', edition = 0, memory = {} }) {
  const pools = def.pools || {}, rand = showRand(`${def.id}|${key}|${edition}`);
  const lines = [], brand = { show: def.name, colour: def.colour || '#e8c040', accent: def.accent || '#ffffff', sport };
  const host = cast.host, cohost = cast.cohost;
  const unitPl = sport === 'hockey' ? 'goals' : 'runs';
  const M = memory;
  M.used ??= new Map(); M.turn ??= 0; M.seen ??= new Set(); M.last ??= ''; M.guests ??= new Set(); M.told ??= new Set(); M.reels ??= new Map();
  const counts = {};   // how many of each look this edition's run
  // a club in the tokens can be said three ways: {club} the full name, {clubThe} "the Goons", {clubNick} "Goons"
  const teams = new Set([...rows.map((r) => r.team), ...Object.keys(clubs)]);
  const spoken = (tok) => {
    const out = { ...tok };
    for (const [k, v] of Object.entries(tok)) if (typeof v === 'string' && (teams.has(v) || CLUB_KEYS.has(k))) { const n = nickOf({ clubs }, v); out[`${k}Nick`] ??= n; out[`${k}The`] ??= n ? `the ${n}` : ''; }
    return out;
  };
  // whose turn it is: h/c/g (the guest) or a name
  const who = (role, guest) => (role === 'h' ? host : role === 'c' ? cohost : role === 'g' ? guest?.name : role);
  const card = (page, data, dur) => ({ overlayType: 'sportsfx', kind: 'show', page, ...brand, ...data, duration: dur });
  const first = (n) => String(n || '').split(' ')[0];
  const lastName = (n) => { const w = String(n || '').split(' '); return w[w.length - 1]; };
  let seg = '';
  const say = (speaker, text, graphic = null, scorebug = null, { excite = 0, mood = '' } = {}, hold = talkHold(text)) => {
    if (!speaker || !text) return;
    lines.push({ speaker, text, graphic, scorebug, ...(excite ? { excite } : {}), ...(mood ? { mood } : {}), hold, seg });
  };
  // One conversation from the first of `keys` with something fresh in it that fits what's known; once they've all been
  // had, one from the third that was had longest ago.
  const choose = (keys, data, lead) => {
    const all = [].concat(keys).map((k) => (pools[k] || []).map((t, i) => ({ id: `${k}#${i}`, t: asTalk(t, lead) }))
      .filter(({ t }) => passes(t.if, data) && t.turns.every((u) => fillable(u.text, data)) && (!t.card || cardStands(def.cards?.[t.card]?.gfx, data))));
    let src = all.map((list) => list.filter((x) => !M.used.has(x.id))).find((list) => list.length);
    if (!src) { const had = all.flat().sort((x, y) => M.used.get(x.id) - M.used.get(y.id)); src = had.slice(0, Math.ceil(had.length / 3)); }
    if (!src.length) return null;
    // one written for what happened is twice as likely as one that would do for any game
    const got = pickOf(rand, src.flatMap((x) => (x.t.if?.length ? [x, x] : [x])));
    M.used.delete(got.id); M.used.set(got.id, ++M.turn);
    return got.t;
  };
  // A thread: a conversation, with its graphic up for as long as they talk about it. `least` is how long the picture
  // needs (s), which the gaps between the lines make up; `call` a pool whose line goes ahead of it.
  const thread = (keys, tok, graphic = null, scorebug = null, { lead = 'h', guest = null, least = 0, call = null } = {}) => {
    const data = spoken({ host, cohost, hostFirst: first(host), cohostFirst: first(cohost), guest: guest?.name || '', guestFirst: first(guest?.name), guestRole: guest?.role || '', ...tok });
    const t = choose(keys, data, lead);
    if (!t) return false;
    const ahead = call ? choose(call, data, lead) : null;
    const said = [...(ahead?.turns || []), ...t.turns].map((u) => ({ ...u, text: tidy(fillFrom(u.text, data)) }));
    const talk = said.map((u) => talkHold(u.text)), short = least * 1000 - talk.reduce((s, n) => s + n, 0);
    const holds = short > 0 ? talk.map((n) => n + Math.min(4000, Math.ceil(short / talk.length / 1000) * 1000)) : talk;
    const span = Math.min(45, holds.reduce((s, n) => s + n, 0) / 1000);
    const own = t.card && def.cards?.[t.card] ? card('panel', { label: def.cards[t.card].label || '', gfx: def.cards[t.card].gfx, data: cardData(def.cards[t.card].gfx, data), text: [def.cards[t.card].label || ''] }, 12) : graphic;
    said.forEach((u, i) => say(who(u.role, guest), u.text, i === 0 && own ? { ...own, span } : null, scorebug, u, holds[i]));
    return true;
  };
  const rowOf = (team) => rows.find((r) => r.team === team) || null;
  const rankOf = (team) => rows.findIndex((r) => r.team === team) + 1;
  const tale = (team) => ({ name: team, record: recOf(sport, rowOf(team)), rank: rankOf(team) || null, form: formOf(results, team).slice(-5) });

  // ── the games, read once and kept for the later editions
  const games = day.results.map(({ game, venue, tape }) => {
    if (M.reels.has(game)) return M.reels.get(game);
    const { away, home, awayScore: as, homeScore: hs } = game;
    const winner = as > hs ? away.name : home.name, loser = winner === away.name ? home.name : away.name;
    const margin = Math.abs(as - hs), w = Math.max(as, hs), l = Math.min(as, hs);
    const facts = factsOf(game, tape) || {};
    const G = {
      game, facts, away: away.name, home: home.name, as, hs, winner, margin, venue: venue || '', reel: reelOf(sport, game, tape),
      bug: { sport, away: away.name, home: home.name, awayAbbr: abbr(away.name), homeAbbr: abbr(home.name), awayScore: as, homeScore: hs, status: 'FINAL' },
      tok: { ...facts, winner, loser, w, l, score: `${w} to ${l}`, venue: venue || '', margin, marginSaid: word(margin), unit: unitPl, away: away.name, home: home.name, awayScore: as, homeScore: hs },
    };
    for (const p of G.reel) p.id = `${M.reels.size}|${p.i}`;
    M.reels.set(game, G);
    return G;
  });
  const shown = [];   // what this edition's run back, for whoever rings in about it

  // ── a replay
  // Cue the tape CUE_MS or so before it's called, under whatever's up there, so it's been rolled off screen by then.
  // Never on the replay before: that one has the machine to itself.
  const cue = (gd) => {
    let at = lines.length - 1, ms = lines[at]?.hold || 0;
    while (ms < CUE_MS && at > 0 && lines[at].graphic?.page !== 'replay' && !lines[at].graphic?.cue && lines[at - 1].graphic?.page !== 'replay' && !lines[at - 1].graphic?.cue) ms += lines[--at].hold;
    const l = lines[at];
    if (!l) return;
    if (l.graphic) l.graphic = { ...l.graphic, cue: gd }; else l.graphic = card('cue', { cue: gd }, 1);
  };
  const ownLines = new Set(['caught', 'hit.hurt', 'death']);   // a kind no other line will do for
  const keysOf = (base, p) => (p.grave ? [pools[`${base}.${p.kind}`]?.length ? `${base}.${p.kind}` : `${base}.grave`] : ownLines.has(p.kind) ? [`${base}.${p.kind}`] : [...new Set([`${base}.${p.kind}`, `${base}.${p.look}`, base])]);
  const playTok = (p, G) => ({ ...G.tok, ...p.tok, player: p.player, playerLast: lastName(p.player), team: p.team || '', other: p.other || '', when: p.when, whenIn: whenIn(p.when), tied: !!p.tied, loserName: p.loser || '' });
  const info = (p, more = {}) => ({ kind: p.kind, look: p.look, label: p.label, tag: p.tag || '', player: p.fielder ? `The ${p.fielder}` : p.player, team: p.team || '', loser: p.loser || '', when: p.when, section: p.section, clock: p.clock, score: p.score, chips: p.chips, grave: !!p.grave, ...more });
  const roll = (p, G, { n = 0, of = 0, rank = 0, call = null } = {}) => {
    const tok = { ...playTok(p, G), n: word(n), rank: rank ? word(rank) : '' };
    const at = lines.length;
    const g = card('replay', { replay: info(p, { n, of, rank, gd: p.gd }), hosts: [host, cohost], away: { name: G.away }, home: { name: G.home }, text: [`${p.label}: ${p.fielder ? `the ${p.team} ${p.fielder}` : p.player}, ${p.when}${p.clock ? `, ${p.clock} left` : ''}`] }, 12);
    if (!thread(keysOf('replay', p), tok, g, rank ? null : G.bug, { least: REEL_SECS[p.look] || 14, call })) return false;
    // (the line before the ones that call it)
    const mine = lines.splice(at); cue(p.gd); lines.push(...mine);
    M.seen.add(p.id); M.last = p.look; counts[p.look] = (counts[p.look] || 0) + 1;
    shown.push({ ...p, gd: null });
    return true;
  };
  // Back on the set, the two of them with it running on the monitor beside them.
  const react = (p, G) => thread(keysOf('react', p), playTok(p, G), card('react', { replay: info(p), away: { name: G.away }, home: { name: G.home }, label: p.label,
    gfx: [{ kind: 'monitor', source: 'feed', tag: 'REPLAY', title: '{title}', sub: '{sub}' }], data: { title: p.fielder ? `The ${p.fielder}` : p.player, sub: `${p.label} · ${p.section}${p.clock ? ` ${p.clock}` : ''}` }, text: [] }, 12), G.bug);

  // ── the open
  seg = 'TOP OF THE SHOW';
  thread('open', { show: def.name, day: day.label || 'today', games: word(day.results.length) }, card('open', { tagline: def.tagline || '', hosts: [host, cohost] }, 9));

  // ── the results
  const left = games.flatMap((G) => G.reel.filter((p) => !M.seen.has(p.id)).map((p) => ({ ...p, must: false, G })));
  const best = edition % 2 && (pools['top.intro'] || []).length ? cutReel(left.sort((x, y) => x.weight - y.weight), { max: 5, last: M.last, counts, rand, field: 12 }) : [];
  seg = 'THE SCORES';
  if (!games.length) thread('results.none', {});
  else if (best.length >= 3) {
    // the countdown: the best that's left from anywhere, the best of it last
    seg = 'PLAYS OF THE DAY';
    thread('top.intro', { count: word(best.length), day: day.label || 'today' }, card('top', { count: best.length, clubs: [...new Set(games.flatMap((G) => [G.away, G.home]))].slice(0, 6), text: [`Top ${best.length} plays`] }, 9));
    best.forEach((p, i) => {
      const rank = best.length - i;
      roll(p, p.G, { n: i + 1, of: best.length, rank, call: 'top.call' });
      if (rank === 1 || (rank === 3 && rand() < 0.6)) react(p, p.G);
    });
  } else {
    thread(day.yesterday ? 'results.yesterday' : 'results.intro', { games: word(games.length) });
    const max = games.length > 2 ? 3 : games.length > 1 ? 4 : 5;
    for (const G of games) {
      seg = `${G.bug.awayAbbr} ${G.as}, ${G.bug.homeAbbr} ${G.hs}`;
      const { facts } = G;
      const kind = G.margin >= (sport === 'hockey' ? 4 : 6) ? 'final.blowout' : G.margin === 1 ? 'final.close' : 'final';
      thread([kind, 'final'], G.tok, card('final', { away: tale(G.away), home: tale(G.home), awayScore: G.as, homeScore: G.hs, winner: G.winner, venue: G.venue,
        ...(facts.byPeriod?.length ? { cols: facts.byPeriod, nicks: [facts.awayNick, facts.homeNick], paint: [facts.awayPaint, facts.homePaint], sting: def.name, totals: sport === 'hockey' ? [`T: ${G.as} | ${G.hs}`, `S: ${facts.shotsAway} | ${facts.shotsHome}`] : [`R: ${G.as} | ${G.hs}`, `H: ${facts.hitsAway} | ${facts.hitsHome}`] } : {}) }, 14), G.bug);
      const fresh = G.reel.filter((p) => !M.seen.has(p.id));
      const cut = cutReel(fresh, { max, last: M.last, counts, rand });
      if (cut.length && rand() < 0.6) thread('toss', playTok(cut[0], G), null, G.bug);
      cut.forEach((p, i) => {
        if (!roll(p, G, { n: i + 1, of: cut.length })) return;
        if (i === cut.length - 1 || (i % 2 === 1 && rand() < 0.5)) react(p, G);
      });
      // how it was won: a chart of the game, and the two of them over it
      thread('why', G.tok, null, G.bug);
    }
  }

  // the middle: half of what there is to talk about, the other half next time, in an order of the day's own
  const segments = [];
  // ── the table
  if (rows.length) segments.push(() => {
    seg = 'THE TABLE';
    const [a, b] = rows, z = rows[rows.length - 1];
    const tok = { leader: a.team, leaderRecord: recSaid(sport, a), second: b?.team || '', secondRecord: recSaid(sport, b), last: z.team, lastRecord: recSaid(sport, z), gap: word(Math.abs(ptsOf(sport, a) - ptsOf(sport, b || a))), unit: sport === 'hockey' ? 'points' : 'games' };
    const tight = Math.abs(ptsOf(sport, a) - ptsOf(sport, b || a)) <= (sport === 'hockey' ? 3 : 2);
    thread(tight ? ['table.close', 'table'] : 'table', tok, card('table', { rows: rows.map((r, i) => ({ rank: i + 1, team: r.team, record: recOf(sport, r), pts: sport === 'hockey' ? (r.points || 0) : ((r.runs_for || 0) - (r.runs_against || 0)), form: formOf(results, r.team).slice(-5) })) }, 16));
  });
  // ── the leaders
  const leaders = leadersOf(sport, extras);
  if (leaders.length) segments.push(() => {
    seg = 'THE LEADERS';
    const top = leaders[0];
    thread('leaders', { player: top.name, stat: top.said, second: leaders[1]?.name || '', secondStat: leaders[1]?.said || '' }, card('leaders', { title: sport === 'hockey' ? 'SCORING LEADERS' : 'BATTING LEADERS', leaders: leaders.slice(0, 5) }, 14));
  });
  // ── the storylines, two of them, the ones nobody's told yet first
  const stories = seasonStorylines(sport, rows, results);
  if (stories.length) segments.push(() => {
    seg = 'THE STORIES';
    const idOf = (s) => `${s.key}|${s.clubs.join('|')}`, told = new Set();
    if (stories.every((s) => M.told.has(idOf(s)))) M.told.clear();
    thread('story.intro', {});
    for (const s of stories) {
      if (told.size >= 2) break;
      if (told.has(s.key) || M.told.has(idOf(s)) || !(pools[`story.${s.key}`] || []).length) continue;
      told.add(s.key); M.told.add(idOf(s));
      thread(`story.${s.key}`, s.tok, card('story', s.card, 14));
    }
  });
  // ── the guest, nobody who's been on already
  const came = [];   // whoever's on, for the set to have ready ({ name, role, look, phone })
  const fresh = (list) => list.filter((g) => !M.guests.has(g.name));
  const star = [...shown, ...games.flatMap((G) => G.reel)].find((p) => ['goal', 'homer', 'bat'].includes(p.look) && !M.guests.has(p.player));
  const guests = fresh(def.guests || []), formers = fresh(def.formers || []);
  const guestKinds = shuffle(rand, ['reporter', 'former', 'player']).filter((k) => (k === 'reporter' ? guests.length : k === 'former' ? formers.length : !!star));
  if (guestKinds.length) segments.push(() => {
    seg = 'THE GUEST';
    const kind = guestKinds[0];
    const s0 = stories[0] || null;
    const on = (g) => { came.push(g); M.guests.add(g.name); return g; };
    if (kind === 'player') {
      const g = on({ name: star.player, role: `${star.team}`, phone: true });
      thread('guest.player', { player: star.player, team: star.team, when: star.when, whenIn: whenIn(star.when) }, card('guest', { guest: g.name, role: g.role, label: 'ON THE LINE', phone: true }, 10), null, { guest: g });
    } else if (kind === 'former') {
      const g = on(pickOf(rand, formers));
      const tok = s0 ? { ...s0.tok, story: s0.key } : {};
      thread(s0 && (pools[`guest.former.${s0.key}`] || []).length ? `guest.former.${s0.key}` : 'guest.former', { ...tok, club: tok.club || rows[0]?.team || '', formerClub: g.club || '' }, card('guest', { guest: g.name, role: g.role || `Former ${g.club || 'player'}`, label: 'IN STUDIO' }, 10), null, { guest: g });
    } else {
      const g = on(pickOf(rand, guests));
      const s = stories[1] || s0;
      const tok = s ? s.tok : {};
      thread(s && (pools[`guest.reporter.${s.key}`] || []).length ? `guest.reporter.${s.key}` : 'guest.reporter', { ...tok, club: tok.club || rows[0]?.team || '' }, card('guest', { guest: g.name, role: g.role || 'Reporter', label: 'THE NOTEBOOK' }, 10), null, { guest: g });
    }
  });
  const order = shuffle(showRand(`${def.id}|${key}|bill`), segments), half = Math.ceil(order.length / 2);
  const bill = order.length < 3 ? order : edition % 2 ? order.slice(half) : order.slice(0, half);
  bill.forEach((run, i) => {
    run();
    // and now and then they just talk
    if (i === 0) { seg = def.name.toUpperCase(); thread('banter', { day: day.label || 'today' }); }
  });

  // ── coming up: all of it in a full show, the next one in a countdown
  if (upcoming.length) {
    seg = 'COMING UP';
    const list = upcoming.slice(0, edition % 2 ? 1 : 3);
    thread('ahead.intro', { games: word(list.length) });
    const said = new Set();   // a story's told about one of the games, not all of them
    for (const u of list) {
      const s = seriesOf(results, u.away, u.home);
      const plays = (t) => t === u.away || t === u.home;
      const st = stories.find((t) => !said.has(t.key) && (pools[`ahead.story.${t.key}`] || []).length && (t.key === 'rivalry' ? t.clubs.every(plays) : plays(t.clubs[0])));
      const tok = { away: u.away, home: u.home, when: u.when, awayRecord: recSaid(sport, rowOf(u.away)), homeRecord: recSaid(sport, rowOf(u.home)), aw: score(s.aw), hw: score(s.bw), met: word(s.games.length) };
      const g = card('matchup', { away: tale(u.away), home: tale(u.home), when: u.when, final: !!u.final, series: [s.aw, s.bw], games: s.games.slice(-3) }, 14);
      const k = u.final ? 'ahead.final' : s.games.length ? 'ahead.rematch' : 'ahead.first';
      if (!thread(k, tok, g)) thread('ahead', tok, g);
      if (st) said.add(st.key);
      if (st) thread(`ahead.story.${st.key}`, { ...tok, ...st.tok }, null, null, { lead: 'c' });
      else thread('ahead.pick', { ...tok, pick: rand() < 0.5 ? u.away : u.home }, null, null, { lead: 'c' });
    }
  }
  // ── the close
  seg = 'GOOD NIGHT';
  thread('close', { show: def.name }, card('close', { tagline: def.tagline || '', hosts: [host, cohost] }, 9));

  // THE RAIL along the foot of the picture: what's on, what's next and the scores. It rides every
  // graphic, so a set turned on in the middle has it at the next one.
  const scores = games.map((G) => [G.bug.awayAbbr, G.as, G.bug.homeAbbr, G.hs]);
  lines.forEach((l, i) => {
    if (!l.graphic) return;
    const next = lines.slice(i).find((x) => x.seg !== l.seg)?.seg || '';
    l.graphic = { ...l.graphic, rail: { now: l.seg, next, scores } };
  });
  return { name: def.name, lines, guests: came, hosts: [host, cohost] };
}

// The league's leaders from the sport's fold: hockey by points, Deadball by home runs then
// average among the regulars. Each { name, stat, said }.
export function leadersOf(sport, ex = {}) {
  if (sport === 'hockey') {
    return Object.entries(ex.players || {}).filter(([, p]) => p.gp)
      .map(([name, p]) => ({ name, pts: p.g + p.a, g: p.g, a: p.a }))
      .sort((x, y) => y.pts - x.pts || y.g - x.g || x.name.localeCompare(y.name)).slice(0, 5)
      .map((m) => ({ name: m.name, stat: `${m.g} G · ${m.a} A · ${m.pts} PTS`, big: `${m.pts} pts`, said: `${word(m.g)} goals and ${word(m.pts)} points` }));
  }
  const bats = ex.ledger?.bats instanceof Map ? [...ex.ledger.bats.values()] : [];
  const most = bats.reduce((m, r) => Math.max(m, r.ab || 0), 0);
  return bats.filter((r) => r.ab >= Math.max(4, most * 0.4))
    .sort((x, y) => y.hr - x.hr || y.rbi - x.rbi || (y.hits / y.ab) - (x.hits / x.ab)).slice(0, 5)
    .map((r) => { const avg = (r.hits / r.ab).toFixed(3).replace(/^0/, ''); return { name: r.name, stat: `${avg} · ${r.hr} HR · ${r.rbi} RBI`, big: `${r.hr} HR`, said: `${word(r.hr)} home runs, hitting ${avg}` }; });
}

function abbr(name) {
  const w = String(name || '').split(/\s+/).filter(Boolean);
  return (w.length > 1 ? w.map((x) => x[0]).join('') : String(name || '').slice(0, 3)).toUpperCase().slice(0, 3);
}

// ── the booth's segments during a game ─────────────────────────────────────────
// What the show knows, told from the booth while the game is on: before it, the storyline about
// tonight's clubs and the league leader on either side; in a break, the rest of the league (the
// day's other finals, a storyline about somebody else, the next game) over the show's cards; and
// at the end, what tonight did to the story (a streak extended or snapped, the race, the series)
// and a plug for the show. Lines come from the show's `booth.*` pools; a turn of the co-host's is
// written "<analyst> says, ..." as the narrators write colour. Returns
// { pre: [lines], breaks: [[lines], ...], end(winner) => [lines] }, each line { text, graphic }.
export function boothSegments({ def, sport, analyst = '', away, home, names = [], rows = [], results = [], extras = {}, today = [], upcoming = [], key = '' }) {
  const pools = def?.pools || {}, rand = showRand(`${def?.id}|booth|${key}`);
  const brand = { overlayType: 'sportsfx', kind: 'show', show: def?.name || '', colour: def?.colour || '#e8c040', accent: def?.accent || '#fff', sport };
  const card = (page, data, dur = 12) => ({ ...brand, page, ...data, duration: dur });
  const fill = (t, tok) => tidy(String(t).replace(/\{(\w+)\}/g, (m, k) => (tok[k] != null ? String(tok[k]) : m)));
  const thread = (out, poolKey, tok, graphic = null) => {
    const src = pools[poolKey];
    if (!src?.length) return false;
    const t = pickOf(rand, src), turns = Array.isArray(t) ? t : [['h', t]];
    turns.forEach(([role, text], i) => {
      const s = fill(text, { show: def.name, ...tok });
      if (/\{\w+\}/.test(s)) return;
      out.push({ text: role === 'c' && analyst ? `${analyst} says, "${s.replace(/"/g, "'")}"` : s, graphic: i === 0 ? graphic : null });
    });
    return true;
  };
  const rowOf = (t) => rows.find((r) => r.team === t) || null, rankOf = (t) => rows.findIndex((r) => r.team === t) + 1;
  const tale = (t) => ({ name: t, record: recOf(sport, rowOf(t)), rank: rankOf(t) || null, form: formOf(results, t).slice(-5) });
  const stories = seasonStorylines(sport, rows, results);
  const ours = (s) => s.clubs.includes(away) || s.clubs.includes(home);
  const unitPl = sport === 'hockey' ? 'goals' : 'runs';

  // before the game: tonight's storyline and a leader who's playing
  const pre = [];
  const mine = stories.find(ours);
  if (mine) thread(pre, `booth.${mine.key}`, mine.tok, card('story', mine.card, 10));
  const lead = leadersOf(sport, extras).find((l) => names.includes(l.name));
  if (lead) thread(pre, 'booth.leader', { player: lead.name, stat: lead.said, rank: ordinal(leadersOf(sport, extras).indexOf(lead) + 1) });

  // the breaks: around the league, then somebody else's story and what's next
  const b1 = [], b2 = [];
  if (today.length && thread(b1, 'booth.around', { games: word(today.length) })) {
    for (const { game } of today.slice(0, 3)) {
      const { away: a, home: h, awayScore: as, homeScore: hs } = game, w = as > hs ? a.name : h.name, l = w === a.name ? h.name : a.name;
      thread(b1, 'booth.score', { winner: w, loser: l, score: `${Math.max(as, hs)} to ${Math.min(as, hs)}`, unit: unitPl },
        card('final', { label: 'AROUND THE LEAGUE', away: tale(a.name), home: tale(h.name), awayScore: as, homeScore: hs, winner: w }, 9));
    }
  }
  const other = stories.find((s) => !ours(s) && s !== mine);
  if (other && (pools[`booth.${other.key}`] || []).length) {
    thread(b2, 'booth.elsewhere', {});
    thread(b2, `booth.${other.key}`, other.tok, card('story', { ...other.card, label: 'AROUND THE LEAGUE' }, 10));
  }
  const nx = upcoming.find((u) => u.away !== away || u.home !== home);
  if (nx) {
    const s = seriesOf(results, nx.away, nx.home);
    thread(b2, s.games.length ? 'booth.next' : 'booth.next.first', { away: nx.away, home: nx.home, when: nx.when, aw: score(s.aw), hw: score(s.bw), met: word(s.games.length) },
      card('matchup', { away: tale(nx.away), home: tale(nx.home), when: nx.when, final: !!nx.final, series: [s.aw, s.bw], games: s.games.slice(-3) }, 10));
  }
  // a short game has one break (the stretch): it takes both halves
  const breaks = [b1, b2].filter((b) => b.length);

  // the end: what tonight did to the story, worked out with tonight's result added
  const end = (winner, ws = 0, ls = 0) => {
    const out = [];
    if (!winner) return out;
    const loser = winner === away ? home : away;
    const before = (t) => streakOf(formOf(results, t));
    const wB = before(winner), lB = before(loser);
    if (wB?.kind === 'W' && wB.n >= 2) thread(out, 'booth.end.extend', { club: winner, n: word(wB.n + 1) });
    else if (wB?.kind === 'L' && wB.n >= 3) thread(out, 'booth.end.snapWin', { club: winner, n: word(wB.n) });
    if (lB?.kind === 'W' && lB.n >= 3) thread(out, 'booth.end.snapLoss', { club: loser, n: word(lB.n), other: winner });
    const s = seriesOf(results, winner, loser);
    if (s.games.length >= 1 && s.aw + 1 >= s.bw) thread(out, s.aw + 1 === s.bw ? 'booth.end.series.level' : 'booth.end.series', { club: winner, other: loser, aw: score(s.aw + 1), bw: score(s.bw), n: word(s.bw) });
    if (rows.length >= 2 && [rows[0].team, rows[1].team].includes(winner) && [rows[0].team, rows[1].team].includes(loser)) thread(out, 'booth.end.race', { club: winner, other: loser });
    thread(out, 'booth.end.plug', { show: def.name });
    return out;
  };
  return { pre, breaks, end };
}
function streakOf(form) {
  if (!form.length) return null;
  const w = form[form.length - 1] === 'W';
  let n = 0;
  for (let i = form.length - 1; i >= 0 && (form[i] === 'W') === w; i--) n++;
  return { kind: w ? 'W' : 'L', n };
}
