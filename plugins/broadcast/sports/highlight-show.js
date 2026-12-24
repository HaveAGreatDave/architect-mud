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

import { gamedayPayloads } from './baseball-gameday.js';
import { passes, fillable, fill as fillFrom, tokensIn } from '../../../client/shared/sequence.js';
import { talkHold } from '../sequences.js';
import { nickOf } from './facts.js';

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

// ── the game, read ────────────────────────────────────────────────────────────
// The plays a show replays: the booth cuts (`cuts`, sports/facts.js boothCuts) and the play
// that decided it. Each { kind, player, team, when, play, home, away, score }.
export function replaysOf(sport, game, cuts = []) {
  const out = [], beats = game.beats || [];
  const when = (b) => (sport === 'hockey' ? (b.section === 'OT' ? 'overtime' : `${b.section || ''} period`.trim()) : `${b.half === 'top' ? 'top' : 'bottom'} of the ${ordinal(b.inning)}`);
  for (const c of cuts) out.push({ kind: c.cut, player: c.player, team: c.team, loser: c.loser || '', tied: !!c.tied, when: when(c.beat), play: c.play || c.beat?.kind || '', beat: c.beat || null });
  // the decider: the last play after which the winner was ahead for good
  const winA = game.awayScore > game.homeScore;
  let decider = null;
  for (const b of beats) {
    const isScore = sport === 'hockey' ? b.type === 'goal' : (b.type === 'atbat' || b.type === 'run') && b.awayScore != null;
    if (!isScore) continue;
    const lead = (b.awayScore ?? 0) - (b.homeScore ?? 0);
    const ahead = winA ? lead > 0 : lead < 0;
    if (!ahead) decider = null;
    else if (!decider) decider = b;
  }
  if (decider) {
    const player = sport === 'hockey' ? decider.shooter : (decider.type === 'run' && decider.runner ? decider.runner : decider.batter);
    const team = sport === 'hockey' ? decider.teamName : decider.battingName;
    if (player && !out.some((r) => r.player === player && r.when === when(decider))) {
      out.push({ kind: 'decider', player, team: team || '', when: when(decider), play: decider.kind || '', walkoff: !!decider.walkoff, ot: decider.section === 'OT', beat: decider });
    }
  }
  return out.slice(0, 4);
}

// ── the play, as the game view stages it ─────────────────────────────────────────
// A replay card carries the play's own gameday payload, so the TV stages it in the real rink or
// park (gameday-rink.js, gameday-grandstand.js) with the clubs in their kits, rather than
// drawing a diagram. Hockey's is the fields the rink reads off the narrator's (hockey-narrator.js
// `gameday`); Deadball's is the payload the broadcast sent (baseball-gameday.js). Null for a
// play the views can't stage.
const RINK_PLAYS = new Set(['goal', 'fight', 'death', 'boards', 'slash', 'injury']);
export function hockeyPlayPayload(b, game) {
  if (!b || !RINK_PLAYS.has(b.type)) return null;
  const away = game.away || {}, home = game.home || {};
  const att = b.teamName === home.name ? home : away, def = att === home ? away : home;
  const sideOf = (team) => (team ? (team === away.name ? 'att' : 'def') : '');
  return {
    sport: 'hockey', replay: true, type: b.type, kind: b.kind || b.type, strength: b.strength || 'even',
    shooter: b.shooter || b.player || '', goalie: b.goalie || '', assist: b.assist || '',
    rush: b.rush || '', rushNames: Array.isArray(b.rushNames) ? b.rushNames.slice() : null, shotType: b.shotType || '', shotLabel: b.shotLabel || '',
    possession: b.type === 'goal' ? b.possession || null : null,
    attackingTeam: b.teamName || '', defendingTeam: b.oppName || '', attackingAbbr: abbr(b.teamName), defendingAbbr: abbr(b.oppName),
    awayTeam: away.name || '', homeTeam: home.name || '', awayAbbr: abbr(away.name), homeAbbr: abbr(home.name),
    awayColours: away.profile?.colours || null, homeColours: home.profile?.colours || null,
    attackingColours: att.profile?.colours || null, defendingColours: def.profile?.colours || null,
    section: b.section || '', clock: b.clockStr || '', clockSecs: b.clock ?? 0, period: b.period ?? 0,
    awayScore: b.awayScore ?? 0, homeScore: b.homeScore ?? 0,
    winner: b.winner || '', loser: b.loser || '', winnerTeam: b.winnerTeam || '', loserTeam: b.loserTeam || '',
    winnerSide: b.type === 'fight' ? (b.winnerTeam === away.name ? 'att' : 'def') : '',
    fighters: Array.isArray(b.fighters) ? b.fighters.slice() : null, exchange: b.exchange || null,
    ending: b.ending || '', pullAt: b.pullAt ?? -1, draw: !!b.draw, hurt: !!b.hurt, loserWound: b.loserWound || '', winnerWound: b.winnerWound || '',
    hitter: b.hitter || '', victim: b.victim || b.player || '', hitterTeam: b.hitterTeam || '', victimTeam: b.victimTeam || b.teamName || '',
    victimSide: sideOf(b.victimTeam || b.teamName), hitterSide: sideOf(b.hitterTeam),
    hitStyle: b.hitStyle || '', slashAt: b.slashAt || '', caught: !!b.caught,
    injured: b.type === 'injury' || b.type === 'death', wound: b.wound || '', woundPart: b.woundPart || '', sever: !!b.sever,
  };
}
// Deadball's payloads for a game, worked out once per game and looked up by beat.
const _parkPlays = new WeakMap();
export function baseballPlayPayload(b, game) {
  if (!b || !game) return null;
  let m = _parkPlays.get(game);
  if (!m) {
    try { m = gamedayPayloads(game, game.seed ?? 0, { abbr, ordinal: (n) => ordinal(n) || String(n) }).atbat; } catch { m = new Map(); }
    _parkPlays.set(game, m);
  }
  const p = m.get(b);
  return p ? { ...p, replay: true } : null;
}
const playPayload = (sport, b, game) => (sport === 'hockey' ? hockeyPlayPayload(b, game) : baseballPlayPayload(b, game));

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
// '{analyst}' filled from the script); `day` { results: [{ game, venue }], label } the games to
// recap; `rows` the table; `results` the season; `extras` the sport's fold (leaders);
// `upcoming` [{ away, home, when, final }]; `cutsOf(game)` the booth cuts; `factsOf(game)` everything the booth
// knows at the end of one (sports/facts.js factsAt), which a conversation can ask about and say; `key` seeds it.
// Returns { lines: [{ speaker, text, excite, mood, graphic, scorebug, hold }], hosts, guests }.
export function buildHighlightShow({ def, sport, cast, day, rows = [], results = [], extras = {}, upcoming = [], cutsOf = () => [], factsOf = () => null, clubs = {}, key = '' }) {
  const pools = def.pools || {}, rand = showRand(`${def.id}|${key}`);
  const lines = [], brand = { show: def.name, colour: def.colour || '#e8c040', accent: def.accent || '#ffffff', sport };
  const host = cast.host, cohost = cast.cohost;
  const unitPl = sport === 'hockey' ? 'goals' : 'runs';
  const used = new Set();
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
  let lastGraphic = null;
  const say = (speaker, text, graphic = null, scorebug = null, { excite = 0, mood = '' } = {}) => {
    if (!speaker || !text) return;
    if (graphic) lastGraphic = graphic;
    lines.push({ speaker, text, graphic, scorebug, ...(excite ? { excite } : {}), ...(mood ? { mood } : {}), hold: talkHold(text) });
  };
  // A thread from a pool: one conversation that fits what's known, and not one already had. Its graphic is up for
  // as long as they talk about it.
  const thread = (poolKey, tok, graphic = null, scorebug = null, { lead = 'h', guest = null } = {}) => {
    const data = spoken({ host, cohost, hostFirst: first(host), cohostFirst: first(cohost), guest: guest?.name || '', guestFirst: first(guest?.name), guestRole: guest?.role || '', ...tok });
    const all = (pools[poolKey] || []).map((t, i) => ({ id: `${poolKey}#${i}`, t: asTalk(t, lead) }))
      .filter(({ t }) => passes(t.if, data) && t.turns.every((u) => fillable(u.text, data)) && (!t.card || cardStands(def.cards?.[t.card]?.gfx, data)));
    const rest = all.filter((x) => !used.has(x.id)), src = rest.length ? rest : all;
    if (!src.length) return false;
    // one written for what happened is twice as likely as one that would do for any game
    const { id, t } = pickOf(rand, src.flatMap((x) => (x.t.if?.length ? [x, x] : [x])));
    used.add(id);
    const said = t.turns.map((u) => ({ ...u, text: tidy(fillFrom(u.text, data)) }));
    const span = Math.min(45, said.reduce((s, u) => s + talkHold(u.text), 0) / 1000);
    const own = t.card && def.cards?.[t.card] ? card('panel', { label: def.cards[t.card].label || '', gfx: def.cards[t.card].gfx, data: cardData(def.cards[t.card].gfx, data), text: [def.cards[t.card].label || ''] }, 12) : graphic;
    said.forEach((u, i) => say(who(u.role, guest), u.text, i === 0 && own ? { ...own, span } : null, scorebug, u));
    return true;
  };
  const whenIn = (w) => (w === 'overtime' ? 'in overtime' : `in the ${String(w).replace(/^(1st|2nd|3rd)\b/, (m) => ({ '1st': 'first', '2nd': 'second', '3rd': 'third' }[m]))}`);
  const rowOf = (team) => rows.find((r) => r.team === team) || null;
  const rankOf = (team) => rows.findIndex((r) => r.team === team) + 1;
  const tale = (team) => ({ name: team, record: recOf(sport, rowOf(team)), rank: rankOf(team) || null, form: formOf(results, team).slice(-5) });

  const first = (n) => String(n || '').split(' ')[0];
  // ── the open
  thread('open', { show: def.name, day: day.label || 'today', games: word(day.results.length) }, card('open', { tagline: def.tagline || '', hosts: [host, cohost] }, 9));

  // ── the results, each with its replays
  if (!day.results.length) thread('results.none', {});
  else thread(day.yesterday ? 'results.yesterday' : 'results.intro', { games: word(day.results.length) });
  const allCuts = [];
  for (const { game, venue } of day.results) {
    const { away, home, awayScore: as, homeScore: hs } = game;
    const winner = as > hs ? away.name : home.name, loser = winner === away.name ? home.name : away.name;
    const margin = Math.abs(as - hs), w = Math.max(as, hs), l = Math.min(as, hs);
    const bug = { sport, away: away.name, home: home.name, awayAbbr: abbr(away.name), homeAbbr: abbr(home.name), awayScore: as, homeScore: hs, status: 'FINAL' };
    const facts = factsOf(game) || {};
    const tok = { ...facts, winner, loser, w, l, score: `${w} to ${l}`, venue: venue || '', margin, marginSaid: word(margin), unit: unitPl, away: away.name, home: home.name, awayScore: as, homeScore: hs };
    const kind = margin >= (sport === 'hockey' ? 4 : 6) ? 'final.blowout' : margin === 1 ? 'final.close' : 'final';
    const fin = card('final', { away: tale(away.name), home: tale(home.name), awayScore: as, homeScore: hs, winner, venue: venue || '',
      ...(facts.byPeriod?.length ? { cols: facts.byPeriod, nicks: [facts.awayNick, facts.homeNick], paint: [facts.awayPaint, facts.homePaint], sting: def.name, totals: sport === 'hockey' ? [`T: ${as} | ${hs}`, `S: ${facts.shotsAway} | ${facts.shotsHome}`] : [`R: ${as} | ${hs}`, `H: ${facts.hitsAway} | ${facts.hitsHome}`] } : {}) }, 12);
    if (!thread(kind, tok, fin, bug)) thread('final', tok, fin, bug);
    const reps = replaysOf(sport, game, cutsOf(game));
    reps.forEach((r, i) => {
      allCuts.push({ ...r, beat: undefined, game });
      const rtok = { ...tok, player: r.player, team: r.team, other: r.team === away.name ? home.name : away.name, when: r.when, whenIn: whenIn(r.when), tied: !!r.tied, loserName: r.loser || '' };
      const g = card('replay', { replay: { kind: r.kind, player: r.player, team: r.team, when: r.when, play: r.play, seed: `${r.player}|${r.when}`, n: i + 1, of: reps.length, ot: !!r.ot, walkoff: !!r.walkoff, gd: playPayload(sport, r.beat, game) }, away: tale(away.name), home: tale(home.name), awayScore: as, homeScore: hs }, 14);
      const k = r.kind === 'decider' ? (r.walkoff ? 'replay.walkoff' : r.ot ? 'replay.ot' : 'replay.decider') : `replay.${r.kind}`;
      if (!thread(k, rtok, g, bug)) thread('replay', rtok, g, bug);
    });
    // how it was won: a chart of the game, and the two of them over it
    thread('why', tok, null, bug);
  }

  // the middle, in an order of the day's own
  const segments = [];
  // ── the table
  if (rows.length) segments.push(() => {
    const [a, b] = rows, z = rows[rows.length - 1];
    const tok = { leader: a.team, leaderRecord: recSaid(sport, a), second: b?.team || '', secondRecord: recSaid(sport, b), last: z.team, lastRecord: recSaid(sport, z), gap: word(Math.abs(ptsOf(sport, a) - ptsOf(sport, b || a))), unit: sport === 'hockey' ? 'points' : 'games' };
    thread(Math.abs(ptsOf(sport, a) - ptsOf(sport, b || a)) <= (sport === 'hockey' ? 3 : 2) && (pools['table.close'] || []).length ? 'table.close' : 'table', tok, card('table', { rows: rows.map((r, i) => ({ rank: i + 1, team: r.team, record: recOf(sport, r), pts: sport === 'hockey' ? (r.points || 0) : ((r.runs_for || 0) - (r.runs_against || 0)), form: formOf(results, r.team).slice(-5) })) }, 16));
  });
  // ── the leaders
  const leaders = leadersOf(sport, extras);
  if (leaders.length) segments.push(() => {
    const top = leaders[0];
    thread('leaders', { player: top.name, stat: top.said, second: leaders[1]?.name || '', secondStat: leaders[1]?.said || '' }, card('leaders', { title: sport === 'hockey' ? 'SCORING LEADERS' : 'BATTING LEADERS', leaders: leaders.slice(0, 5) }, 14));
  });
  // ── the storylines, two or three
  const stories = seasonStorylines(sport, rows, results);
  if (stories.length) segments.push(() => {
    thread('story.intro', {});
    const told = new Set();
    for (const s of stories) {
      if (told.size >= 3) break;
      if (told.has(s.key) || !(pools[`story.${s.key}`] || []).length) continue;
      told.add(s.key);
      thread(`story.${s.key}`, s.tok, card('story', s.card, 14));
    }
  });
  // ── the guest
  const came = [];   // whoever's on, for the set to have ready ({ name, role, look, phone })
  const guests = def.guests || [];
  const formers = def.formers || [];
  const star = allCuts.find((c) => c.kind !== 'fight' && c.kind !== 'death');
  const guestKinds = shuffle(rand, ['reporter', 'former', 'player']).filter((k) => (k === 'reporter' ? guests.length : k === 'former' ? formers.length : !!star));
  if (guestKinds.length) segments.push(() => {
    const kind = guestKinds[0];
    const s0 = stories[0] || null;
    if (kind === 'player') {
      const g = { name: star.player, role: `${star.team}`, phone: true };
      came.push(g);
      thread('guest.player', { player: star.player, team: star.team, when: star.when, whenIn: whenIn(star.when) }, card('guest', { guest: g.name, role: g.role, label: 'ON THE LINE', phone: true }, 10), null, { guest: g });
    } else if (kind === 'former') {
      const g = pickOf(rand, formers);
      came.push(g);
      const tok = s0 ? { ...s0.tok, story: s0.key } : {};
      thread(s0 && (pools[`guest.former.${s0.key}`] || []).length ? `guest.former.${s0.key}` : 'guest.former', { ...tok, club: tok.club || rows[0]?.team || '', formerClub: g.club || '' }, card('guest', { guest: g.name, role: g.role || `Former ${g.club || 'player'}`, label: 'IN STUDIO' }, 10), null, { guest: g });
    } else {
      const g = pickOf(rand, guests);
      came.push(g);
      const s = stories[1] || s0;
      const tok = s ? s.tok : {};
      thread(s && (pools[`guest.reporter.${s.key}`] || []).length ? `guest.reporter.${s.key}` : 'guest.reporter', { ...tok, club: tok.club || rows[0]?.team || '' }, card('guest', { guest: g.name, role: g.role || 'Reporter', label: 'THE NOTEBOOK' }, 10), null, { guest: g });
    }
  });
  for (const seg of shuffle(rand, segments)) seg();

  // ── coming up
  if (upcoming.length) {
    thread('ahead.intro', { games: word(upcoming.length) });
    const said = new Set();   // a story's told about one of the games, not all of them
    for (const u of upcoming.slice(0, 3)) {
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
  thread('close', { show: def.name }, card('close', { tagline: def.tagline || '', hosts: [host, cohost] }, 9));
  void lastGraphic;
  return { lines, guests: came, hosts: [...new Set(lines.map((l) => l.speaker).filter(Boolean))] };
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
