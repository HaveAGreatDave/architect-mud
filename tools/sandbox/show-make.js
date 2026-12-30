// The highlight shows for the sandbox pages (show-live-test.html, show-cards-test.html): the real builder over
// simulated games, each game with the tape the broadcast would have kept of it (plugins/broadcast/index.js _keepTape):
// the payload of every beat, as it aired.
import { sampleGame } from '../../plugins/broadcast/sports/sample-game.js';
import { factsAt } from '../../plugins/broadcast/sports/facts.js';
import { buildHighlightShow } from '../../plugins/broadcast/sports/highlight-show.js';
import { gamedayPayloads } from '../../plugins/broadcast/sports/baseball-gameday.js';
import { sportsRng, sportsPick, sportsFill } from '../../plugins/broadcast/rng.js';
import { paceCalls } from '../../plugins/broadcast/sports/hockey-pacing.js';
import HOCKEY from '../../plugins/broadcast/sports/hockey.js';

const get = (p) => fetch(`../../${p}`).then((r) => r.json());
export const docOf = async (id) => { const c = (await get(`content/media_graphics/${id}.json`)).content; return typeof c === 'string' ? JSON.parse(c) : c; };
const ORD = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'}`;

// the calls written and paced as a broadcast's are, for the payloads they air with
function hockeyTape(P, game, seed) {
  const tape = new Map(), lines = [], nrng = sportsRng(seed ^ 0x9e3779b9);
  HOCKEY.narrate({
    script: {}, game, gs: { seed, game }, slot: seed, ws: false, announcer: P.announcer, pools: P.pools, nrng, sport: HOCKEY, add: () => {}, onPlay: (i, gd) => tape.set(i, gd),
    say: (line, tok, sb, fx, gd, meta) => { if (line) lines.push({ text: sportsFill(line, tok).trim(), graphic: fx || null, gameday: gd || null, _cue: meta?.cue, _opt: meta?.opt || false }); },
    pick: (...k) => sportsPick(P.pools, nrng, ...k), abbr: (n) => String(n).slice(0, 3), recordOf: () => '1-1', lastId: () => null,
  });
  paceCalls(lines, 3600 * 1000 * 0.85, 1000, { spareMs: 480000 });
  return { seed, play: (b, i) => tape.get(i) || null };
}

// { def, P, clubs2 (the other sport's), shows: one an edition }
export async function makeShows(sport, seed, editions = 4) {
  const ids = { hockey: 'bc_cluster_puck', baseball: 'bc_1783289744953' }, other = sport === 'hockey' ? 'baseball' : 'hockey';
  const [row, row2, def] = await Promise.all([get(`content/media_broadcasts/${ids[sport]}.json`), get(`content/media_broadcasts/${ids[other]}.json`), docOf(sport === 'hockey' ? 'mag_sin_bin' : 'mag_dead_reckoning')]);
  const P = row.sports_pools;
  // the league so far: a month of scores for the table and the storylines
  const r = sportsRng(seed * 77), teams = P.teams.map((t) => t.name || t), results = [], edge = teams.map(() => r());
  for (let i = 0; i < 40; i++) {
    const a = Math.floor(r() * teams.length); let h = Math.floor(r() * teams.length); if (h === a) h = (h + 1) % teams.length;
    let as = Math.floor(r() * 4 + edge[a] * 4); const hs = Math.floor(r() * 4 + edge[h] * 4); if (as === hs) as++;
    results.push({ a: teams[a], h: teams[h], as, hs });
  }
  const rows = teams.map((team) => { const f = results.filter((x) => x.a === team || x.h === team), wins = f.filter((x) => (x.a === team ? x.as > x.hs : x.hs > x.as)).length; return { team, wins, losses: f.length - wins, points: wins * 2 }; }).sort((a, b) => b.wins - a.wins || a.losses - b.losses);
  const games = [0, 1].map((i) => ({ ...sampleGame(P, seed * 10 + i), seed: seed * 10 + i }));
  const facts = new Map(), tapes = new Map();
  for (const g of games) {
    if (sport === 'hockey') tapes.set(g.game, hockeyTape(P, g.game, g.seed));
    else { const at = gamedayPayloads(g.game, g.seed, { abbr: (n) => String(n).slice(0, 3).toUpperCase(), ordinal: ORD, venue: P.venue || null }).atbat; tapes.set(g.game, { seed: g.seed, play: (b) => at.get(b) || null }); }
    facts.set(g.game, factsAt(sport, g.game, 'end', g.ctx));
  }
  const memory = {};
  const shows = Array.from({ length: editions }, (_, edition) => buildHighlightShow({
    def, sport, cast: { host: P.announcer, cohost: P.analyst }, day: { results: games.map((g) => ({ game: g.game, tape: tapes.get(g.game), venue: P.venue?.said || P.venue?.name || '' })), label: 'today' }, rows, results,
    extras: games[0].ctx.season, upcoming: [{ away: teams[1], home: teams[4], when: 'tonight at 21:00' }], factsOf: (g) => facts.get(g), clubs: P.clubs || {}, key: String(seed), edition, memory,
  }));
  return { def, P, clubs2: row2.sports_pools.clubs, other, shows };
}
