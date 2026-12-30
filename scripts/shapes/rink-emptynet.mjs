// THE EMPTY NET (sim v12): nobody makes a save in a net with no goalie in it. A few hundred seeded
// v12 games are simulated, and the ones with an empty-net chance narrated as the broadcast does it.
// Checks:
//   · the sim: a chance at a pulled goalie's net is a goal, a post, a miss or a block, never a save,
//     a frozen puck or a save's rebound, and the beat names no goalie
//   · both goalies are back when a period starts, so overtime is never played at an empty net
//   · about a third of the chances go in, and each goalie's shots less goals are his saves
//   · the booth: no line on an empty-net miss talks about a save or is left with a blank name
// No GL, no database, no files written.
import fs from 'fs';
import { sportsRng, sportsHash, sportsPick, sportsFill } from '../../plugins/broadcast/rng.js';
import HOCKEY from '../../plugins/broadcast/sports/hockey.js';

const VERSION = 12, GAMES = 400;
let fails = 0;
const check = (ok, what, detail = '') => { if (!ok) { fails++; console.error('✗ ' + what + (detail ? ` (${detail})` : '')); } };

const src = fs.readFileSync(new URL('../../data/scripts/hockey.bsm', import.meta.url), 'utf8');
const block = (k) => (src.split(`::${k}`)[1]?.split(`::end${k}`)[0] || '').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#')).map((s) => s.replace(/"/g, ''));
const pools = {};
{ let key = null; for (const raw of src.split(/\r?\n/)) { const l = raw.trim(); if (l.startsWith('::lines ')) { key = l.slice(8).trim(); pools[key] = []; continue; } if (l.startsWith('::')) { key = null; continue; } if (key && l && !l.startsWith('#')) pools[key].push(l); } }
const teams = block('teams'), players = block('players');
const clubs = JSON.parse(fs.readFileSync(new URL('../../content/media_broadcasts/bc_cluster_puck.json', import.meta.url), 'utf8')).sports_pools?.clubs || null;

const ENDS = new Set(['goal', 'post', 'wide', 'blocked']);
const T = { games: 0, pulls: 0, chances: 0, goals: 0, overtime: 0, saves: 0, misses: 0, colour: 0 };
const bad = [], blamed = [], strength = [], books = [], said = [];
const saveLines = new Set(['pbp.freeze', 'shot.save', 'pbp.out.save', 'pbp.out.glove', 'pbp.out.pad', 'pbp.out.breakaway'].flatMap((k) => pools[k] || []));

for (let slot = 0; slot < GAMES; slot++) {
  const matchup = { away: teams[slot % teams.length], home: teams[(slot * 7 + 5) % teams.length], teams, clubs };
  if (matchup.away === matchup.home) continue;
  const seed = sportsHash(slot, 0), game = HOCKEY.simGame(matchup, players, sportsRng(seed), { version: VERSION });
  T.games++;
  let off = new Set(), stopped = 0, against = 0, missed = false;
  for (const b of game.beats) {
    if (b.type === 'period_start') { off = new Set(); if (b.sudden) T.overtime++; }
    if (b.type === 'pull') { off.add(b.teamName); T.pulls++; }
    if (b.type !== 'goal' && b.type !== 'chance') continue;
    const kind = b.type === 'goal' ? 'goal' : b.kind, open = off.has(b.oppName), at = `slot ${slot}, ${kind} at ${b.section} ${b.clockStr}`;
    if ((b.strength === 'en') !== open) strength.push(at);
    if (open) {
      T.chances++; if (kind === 'goal') T.goals++; else missed = true;
      if (!ENDS.has(kind) || b.frozen) bad.push(at);
      if (b.goalie) blamed.push(at);
    } else if (kind === 'goal') against++;
    else if (HOCKEY.onGoal.has(kind)) { stopped++; T.saves++; }
  }
  const acc = {};
  HOCKEY.season.foldExtras(acc, game);
  const sum = [...acc.goalies.values()].reduce((a, g) => ({ sa: a.sa + g.sa, ga: a.ga + g.ga }), { sa: 0, ga: 0 });
  if (sum.ga !== against || sum.sa - sum.ga !== stopped) books.push(`slot ${slot}: ${sum.sa} shots, ${sum.ga} in, ${stopped} saves`);

  // the booth, on the nights somebody missed an empty net
  if (!missed) continue;
  const nrng = sportsRng(seed ^ 0x9e3779b9);
  let on = null;
  HOCKEY.narrate({
    script: {}, game, gs: { seed, game }, slot, ws: false, announcer: 'Tug Brennan', analyst: 'Rennie Gault', pools, nrng, sport: HOCKEY, add: () => {},
    say: (line, tok, sb, fx, gd) => {
      // (a play's payload goes out on its first line. A line that comes filled in has no clock of its
      // own; one that has a different clock is the next beat's.)
      if (gd) { on = gd.type === 'chance' && gd.strength === 'en' ? gd : null; if (on) T.misses++; }
      if (!on || !line || (tok?.clock ?? on.clock) !== on.clock) return;
      if (tok?.clock) T.colour++;
      if (saveLines.has(line) || (/{goalie}/.test(line) && !tok.goalie)) said.push(`slot ${slot}: ${sportsFill(line, tok).trim()}`);
    },
    heard: (key) => { if (on && key === 'colour.save') said.push(`slot ${slot}: the colour man on a save`); },
    pick: (...keys) => sportsPick(pools, nrng, ...keys),
    abbr: (n) => String(n).slice(0, 3).toUpperCase(), recordOf: () => '8-4-1', lastId: () => null,
  });
}

const few = (l) => `${l.length}: ${l.slice(0, 4).join('; ')}`;
check(T.pulls > 100 && T.chances > 200 && T.overtime > 20 && T.misses > 100 && T.colour > 20, 'there are pulled goalies, empty-net chances and overtimes to check', JSON.stringify(T));
check(bad.length === 0, 'a chance at an empty net is a goal, a post, a miss or a block, and never frozen', few(bad));
check(blamed.length === 0, 'and the beat names no goalie', few(blamed));
check(strength.length === 0, "a chance is 'en' when its net is empty and only then, and the goalies are back each period", few(strength));
const rate = T.goals / T.chances;
check(rate > 0.25 && rate < 0.48, 'about a third of the chances at an empty net go in', rate.toFixed(3));
check(books.length === 0, "the goalies' shots less goals are their saves, and an empty-net goal is on nobody", few(books));
check(said.length === 0, 'the booth never calls a save, or leaves a blank for the goalie, on an empty-net miss', few(said));
console.log(`empty net: ${fails ? `${fails} failed` : 'all passed'} (${T.games} games, ${T.chances} chances, ${T.goals} in)`);
process.exit(fails ? 1 : 0);
