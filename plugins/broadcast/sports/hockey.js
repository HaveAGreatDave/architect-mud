/**
 * CPhL — the hockey sport module. Cluster Puck Hockey League.
 *
 * Same contract as sports/baseball.js: PURE and SEEDED. `simGame(matchup, players,
 * rand)` with the same three arguments returns the same game forever, on every
 * client, with nothing written to the database. Every roll in this file goes
 * through `rand` — there is no Math.random() anywhere, and there must never be,
 * because the whole league is a function of the slot index.
 *
 * WHAT MAKES IT HOCKEY RATHER THAN RESKINNED BASEBALL:
 *
 *  · The atomic unit is a SCORING CHANCE, not an at-bat. Baseball has ~76 discrete
 *    outcomes a game and has to thin them; hockey has ~5 goals, so the beat is the
 *    chance (~34/game, ~18% convert) and the density comes out about the same.
 *  · {strength} is live state. A penalty puts a man in the box and every beat after
 *    it knows about it, which is why almost every line can be situationally aware
 *    for free.
 *  · Violence has consequences. This is Blood Bowl on ice: a bad hit ends a
 *    player's night and his side finishes SHORT — no mid-game replacement. A fight
 *    loser serves five and the winner's team gets the power play (the Blades of
 *    Steel rule, not the real one, because a fight should move the scoreboard).
 *  · Sudden death is literal. Level after three periods → overtime that ends on the
 *    first goal OR the first fatality, whichever lands first.
 *
 * EVERY BEAT IS NARRATABLE. If the sim emits it, data/scripts/hockey.bsm has a pool
 * for it. Nothing may exist only as an animation — text-only viewers get the whole
 * game. See docs/bsm-format.md#sports-broadcasts-type-sports.
 */
import { sportsShuffle, sportsRng, sportsHash } from '../rng.js';
import { narrate } from './hockey-narrator.js';
import { clubsRevOf } from './clubs.js';
import { paceCalls, paceClock } from './hockey-pacing.js';

// ── chance outcomes ──────────────────────────────────────────────────────────
// Tuned so a game lands around 5–6 goals on 55–65 shots: roughly a 10–11% shooting
// percentage once the non-shot outcomes (blocked, wide) are taken out.
export const CHANCE_TABLE = [
  { kind: 'save',      w: 300, shot: true },
  { kind: 'glove',     w: 74,  shot: true },
  { kind: 'pad',       w: 78,  shot: true },
  { kind: 'blocked',   w: 120, shot: false },
  { kind: 'wide',      w: 128, shot: false },
  { kind: 'post',      w: 26,  shot: true },
  { kind: 'breakaway', w: 22,  shot: true },
  // ~5.5% of chances. A period runs ~33 chances, so three periods is ~100 — at the
  // 16% this started on that produced EIGHTEEN goals a game. Shots were already
  // right (~56/game); it was purely the conversion rate that was wrong.
  { kind: 'goal',      w: 42,  shot: true },
];
// The chances that are shots on goal: the goalie had to stop them (a goal is one too).
export const ON_GOAL = new Set(['save', 'glove', 'pad', 'breakaway']);
// v12: a chance at an empty net. There's nobody to stop it, so it's blocked by a skater, misses,
// hits the iron or goes in.
const EMPTY_NET_TABLE = CHANCE_TABLE.filter((o) => !ON_GOAL.has(o.kind));

// Situational tunables — the knobs, all in one place.
const PERIODS = 3, PERIOD_SECS = 20 * 60;
const GAP_MIN = 18, GAP_MAX = 54;          // seconds of clock between chances
const PP_GOAL_MULT = 2.6;                  // a power play is worth ~2.6x on the chance
const SH_GOAL_MULT = 0.22;                 // shorthanded goals are a rare tail
const EN_GOAL_MULT = 3.4;                  // shooting at an unguarded cage; from v12 about one chance in three goes in
// v11: who gets the next chance. `quality` per point of shooting rating between the clubs,
// `run` per point of momentum without the score (goals and hits lately), `trailing` per goal
// behind (the side ahead sits back a little, as it does in the NHL). Tuned on 600 games with
// the real rosters to ~5.6 goals a game, ~28% of games won by three or more (the NHL's
// 25-30%), the side behind outshooting the side ahead a little, as it does in the NHL.
const V11_SHARE = { quality: 0.8, run: 0.06, trailing: 0.06 };
const V11_GOAL_MULT = 0.62;                // v11's goal weight; 7.9 goals a game was too many
const DELAYED_GOAL_MULT = 1.35;            // six on five while the arm is up (v9)
const PENALTY_CHANCE = 0.055;              // per chance-gap
const FIGHT_CHANCE = 0.030;                // per chance-gap; suppressed during a PP
const BOARDS_CHANCE = 0.075;               // a hit finished into the boards
const SCRUM_CHANCE = 0.060;                // bodies converging on a dead puck
const BRAWL_CHANCE = 0.006;                // v3, rivals in a game that matters: everybody goes
const GOALIE_FIGHT_SHARE = 0.35;           // of those brawls, the ones where the goalies come out too
const SLASH_CHANCE = 0.03;                 // v5, per chance-gap: a two-hander on the man with it
const SLASH_CALLED = 0.4;                  // ...and the referee saw it
const CROSSCHECK_CALLED = 0.35;            // v5: an open-ice cross-check the referee calls
const INJURY_ON_BOARDS = 0.085;            // that hit ended his night — see the injury band below
const PULL_WINDOW = 90;                    // seconds left when a trailing side pulls
const OT_SECS = 5 * 60;
const OT_FATAL = 0.09;                     // per OT chance-gap: somebody doesn't get up

const INFRACTIONS = [
  ['tripping', 2], ['hooking', 2], ['slashing', 2], ['high-sticking', 2],
  ['cross-checking', 2], ['interference', 2], ['roughing', 2], ['holding', 2],
  ['boarding', 5], ['charging', 5], ['spearing', 5], ['butt-ending', 5],
];
// The fallback pool, used only when a script ships no `::players`. Sized past
// 16 clubs × 6 so the fallback deals disjoint rosters too rather than quietly
// putting the same man on three teams — the failure mode this list exists to avoid.
export const DEFAULT_NAMES = [
  'Vasko', 'Halstrom', 'Deschamps', 'Prieto', 'Kolar', 'Bergqvist', 'Rennie', 'Ozawa',
  'Tvardovsky', 'Mullane', 'Ferro', 'Nyquist', 'Sandoval', 'Ilves', 'Broz', 'Okonkwo',
  'Rask', 'Petrosyan', 'Lindqvist', 'Achterberg', 'Moreau', 'Kovach', 'Wicks', 'Delacroix',
  'Bhandari', 'Osei', 'Tremblay', 'Nowak', 'Quist', 'Sepulveda', 'Yablonsky', 'Crane',
  'Voss', 'Aitkenhead', 'Marchetti', 'Ruiz', 'Solheim', 'Danilenko', 'Oyelaran', 'Brandt',
  'Kuznetsov', 'Frye', 'Malinowski', 'Arceneaux', 'Toivonen', 'Hargreaves', 'Baptiste', 'Szabo',
  'Mulvaney', 'Cordero', 'Ganguly', 'Vetrov', 'Lindgren', 'Abernathy', 'Kozak', 'Nakamura',
  'Fitzhugh', 'Draganov', 'Espinoza', 'Whitlock', 'Tarasenko', 'Halloran', 'Weiss', 'Adebayo',
  'Pankratov', 'Cifuentes', 'Duguay', 'Novikov', 'Strand', 'Bellwether', 'Ferreira', 'Zielinski',
  'Marsh', 'Okafor', 'Rautio', 'Villanueva', 'Grimaldi', 'Hovland', 'Trent', 'Amankwah',
  'Pribyl', 'Castellanos', 'Larkin', 'Ibarra', 'Mbeki', 'Radzinsky', 'Coburn', 'Alferov',
  'Nystrom', 'Guzman', 'Threlfall', 'Sorokin', 'Barrientos', 'Haugen', 'Onyekwere', 'Pilkington',
  'Vidal', 'Emsworth', 'Kalinowski', 'Torvald', 'Bergeron', 'Nagata',
];
const POSITIONS = ['LW', 'C', 'RW', 'D', 'D'];
const ROSTER_SIZE = POSITIONS.length + 1;    // five skaters and the man in the net

// ── persistent injuries ──────────────────────────────────────────────────────
// An injury that heals by the next airing costs a club nothing, and "his season is
// over" is the most interesting sentence this sport can produce. So a man carried off
// is out for a RANGE OF SLOTS, and the clubs that lose people lose games.
//
// THE HARD PART IS NOT THE INJURY, IT IS DETERMINISM. Every game in this league is a
// pure function of its slot — that is what lets standings be a zero-write fold and
// every TV render the same game. An injury that persists makes game N depend on games
// before it, which would break that outright if it were stored anywhere.
//
// It isn't. The schedule is deterministic, so THE INJURY LEDGER IS ALSO A PURE FUNCTION
// OF THE SLOT: fold the season's games forward in order, carrying who is hurt and until
// when, and every server arrives at the same ledger with nothing written down. The
// broadcast plugin owns that chain (`ledgerAt`) and hands the result in as
// `opts.unavailable`; the standings fold walks the SAME chain in the same order, so the
// table and the broadcast cannot disagree about who was playing.
// TUNED AGAINST THE WHOLE LEAGUE, not against one hit. At the first pass (16% of
// boards hits, 2-26 slots) FORTY PER CENT of the league was hurt at any moment, which
// makes ''their best man is out'' meaningless — an absence only lands when it is rare.
// These numbers hold the league at roughly one man in eight.
const INJURY_SLOTS_MIN = 2;    // ~a quarter of an in-game day off — a knock
const INJURY_SLOTS_MAX = 16;   // two game-days — a genuinely season-shaping loss
// Beyond this a club must be able to ice a team from somewhere, so nobody is ever
// unavailable for longer than the ledger window the chain carries.
export const INJURY_MAX_SLOTS = INJURY_SLOTS_MAX;

// A dead man is reprinted. From sim v2 (`@sim 2` in hockey.bsm) the vat has him back in
// three to five game-days, longer than the worst injury, so a death still costs a club
// games. Under v1 a death was for the rest of the season, and the games that aired under
// v1 replay that way. The length is hashed from the man and the beat, not drawn from the
// game's rand, so v2 plays every other beat exactly as v1 did.
const REPRINT_SLOTS_MIN = 24;
const REPRINT_SLOTS_MAX = 40;
export const REPRINT_MAX_SLOTS = REPRINT_SLOTS_MAX;
export function reprintSlots(name, n) {
  const rand = sportsRng(strSeed('reprint', name, n));
  return REPRINT_SLOTS_MIN + Math.floor(rand() * (REPRINT_SLOTS_MAX - REPRINT_SLOTS_MIN + 1));
}
// The first slot a casualty from the game at `slot` can play again. The injury chain, the
// standings fold and regress all book a casualty with this, so they can't disagree.
export function healSlot(c, slot) {
  if (c.dead && !Number.isFinite(c.slotsOut)) return Number.MAX_SAFE_INTEGER;
  return slot + Math.max(1, c.slotsOut || 1);
}

// ── club identity ────────────────────────────────────────────────────────────
// Clubs that behave identically are just names. A club's character is derived from its
// NAME, so it costs no authoring, needs no storage, is identical on every server
// forever, and a club added to the .bsm arrives with a personality already formed. The
// traits are deliberately narrow multipliers: wide enough that the District 9 Goons
// visibly fight more and the St Garneau Guillotines visibly keep out of the box, narrow
// enough that no club is unwatchable.
//
// Its LOOK is authored. The league's content row carries `clubs` (district, colours,
// kits, crest; see scripts/content/build-cphl-clubs.mjs), and a club with an identity
// wears its own colours. The hashed palette below is only for a club nobody has
// dressed yet.
//
// This is the ONE place the league stops being uniform, so it's worth being precise
// about what each knob does:
//   shooting     — how often this club's chances become goals
//   goaltending  — how much this club's netminder suppresses the other side's
//   discipline   — how often it takes a penalty (LOW discipline = more penalties)
//   violence     — how often it fights and finishes checks into the boards
const CLUB_COLOURS = [
  ['#c8382f', '#f2e4d0'], ['#2f6fd0', '#e8f1fb'], ['#1f8a5a', '#eaf6ef'], ['#d08a1f', '#241a08'],
  ['#7a2fd0', '#efe6fb'], ['#0f9aa8', '#e6f7f8'], ['#b8143c', '#f6e2e8'], ['#3d4a5c', '#dfe6ee'],
  ['#8a6a2f', '#f4ecd8'], ['#2f8ad0', '#e4f0fa'], ['#a83a12', '#f7e6dd'], ['#5c8a1f', '#eef6e0'],
  ['#c02f7a', '#fbe5f1'], ['#1f4f8a', '#e2ebf6'], ['#8a1f1f', '#f6e3e3'], ['#4a4a4a', '#e8e8e8'],
];
// Hash the name once and spend the bits on separate traits, so two clubs whose names
// happen to hash close together don't come out as the same club.
export function clubProfile(name, identity = null) {
  const h = sportsHash(0, 0);   // seeds the mixer; the name is folded in below
  let x = h >>> 0;
  for (let i = 0; i < String(name).length; i++) x = (Math.imul(x ^ String(name).charCodeAt(i), 16777619) >>> 0);
  const bits = (shift, span) => ((x >>> shift) & 0xff) / 255 * span;
  const p = {
    name,
    shooting: 0.86 + bits(0, 0.30),        // 0.86 … 1.16
    goaltending: 0.86 + bits(6, 0.30),     // 0.86 … 1.16 (higher = harder to beat)
    discipline: 0.62 + bits(12, 0.86),     // 0.62 … 1.48 (lower = more penalties)
    violence: 0.55 + bits(18, 1.25),       // 0.55 … 1.80
    colours: (Array.isArray(identity?.colours) && identity.colours.length >= 2) ? identity.colours.slice(0, 2) : CLUB_COLOURS[x % CLUB_COLOURS.length],
  };
  // A pure hash can't read, and these club names were AUTHORED to mean something —
  // it is absurd for the District 9 Goons to come out as the league's gentlest side
  // because their name happened to hash low. So the name nudges its own trait after
  // the roll: the hash still decides where in the band a club sits, the word decides
  // which band. Additive and clamped, so a nudge tilts a club without flattening the
  // spread into "every club called Goons is identical".
  const n = String(name).toLowerCase();
  const nudge = (words, key, by) => { if (words.some(w => n.includes(w))) p[key] = Math.max(0.5, Math.min(1.9, p[key] + by)); };
  nudge(['goon', 'warlord', 'bulldog', 'highlander', 'bird'], 'violence', 0.32);
  nudge(['goon', 'highlander'], 'discipline', -0.26);              // they get caught, too
  nudge(['marauder', 'wharf'], 'shooting', 0.09);
  nudge(['bulldog'], 'goaltending', 0.08);
  nudge(['guillotine'], 'discipline', 0.22);                       // a priest's club takes fewer penalties
  return p;
}

// The stamp a client checks its club identities against (shared with baseball).
export { clubsRevOf };

// ── rivalries ────────────────────────────────────────────────────────────────
// Every club has exactly ONE rival, and the pairing is derived from the league the
// same way rosters are: sort, shuffle with a fixed seed, pair adjacent. Nothing is
// authored, so a club added to the .bsm gets a rival on arrival and the whole league
// re-pairs (which is what an expansion does to a schedule anyway).
//
// A rivalry is not a label — it changes the game. Two clubs that hate each other take
// more penalties and drop the gloves more often, so a rivalry night is visibly a
// different night, and the announcer can say so because the sim agrees with him.
const RIVALRY_VIOLENCE = 1.7;    // multiplier on fights and boards in a grudge match
const RIVALRY_PENALTY = 1.45;    // and on the arm going up
export function rivalOf(team, teams) {
  const league = (Array.isArray(teams) && teams.length > 1) ? [...teams].sort() : null;
  if (!league) return null;
  const order = sportsShuffle(league, sportsRng(sportsHash(league.length, 0x21a5)));
  const i = order.indexOf(team);
  if (i < 0) return null;
  // Pair adjacent: 0↔1, 2↔3, … An odd league leaves the last club without one, which
  // is honest — somebody has to be nobody's rival.
  const j = i % 2 === 0 ? i + 1 : i - 1;
  return order[j] || null;
}
const areRivals = (a, b, teams) => !!a && !!b && rivalOf(a, teams) === b;

// ── rosters ──────────────────────────────────────────────────────────────────
// A MAN BELONGS TO ONE CLUB. Before this existed the sim reshuffled the whole name
// pool for every game, so a skater played for whoever that game's seed dealt him to
// — which is invisible for a single broadcast and nonsense the moment anything spans
// more than one. The scoring race was the thing that exposed it: it added a man's
// goals together across four different sweaters and called him a leader.
//
// The deal is a pure function of the LEAGUE, not of the game: sort the clubs, shuffle
// the pool once with a fixed seed, and hand each club the next disjoint six. Nothing
// is stored, every server computes the identical rosters forever, and a club's centre
// is the same man taking every draw all season — which is what makes the scoring race,
// the casualty list and "{shooter} came up through the Ashway" mean anything.
//
// The sort is what keeps it stable: clubs arrive in schedule order, which varies by
// slot, so dealing in arrival order would reshuffle the league every game.
export function rosterFor(teamName, teams, pool) {
  const names = (Array.isArray(pool) && pool.length) ? pool : DEFAULT_NAMES;
  const league = (Array.isArray(teams) && teams.length) ? [...teams].sort() : [teamName];
  const idx = Math.max(0, league.indexOf(teamName));
  // Seeded off the league's SIZE only, so adding a club re-deals the whole league (as
  // an expansion draft would) but a normal night never does.
  const dealt = sportsShuffle(names, sportsRng(sportsHash(league.length, 0x1ce)));
  const out = [];
  // The modulo is a graceful degradation, not a design: a pool too small for the
  // league (fewer than clubs × 6 names) starts sharing men between clubs rather than
  // crashing. content:lint can't catch that, so `npm run test:regress` asserts it.
  for (let k = 0; k < ROSTER_SIZE; k++) out.push(names.length ? dealt[(idx * ROSTER_SIZE + k) % dealt.length] : `Skater ${k + 1}`);
  return out;
}

// The reserve: every name in the pool that no club's first six claimed. This is why the
// player list should run comfortably past `clubs × 6` — the slack IS the reserve, and a
// league with none of it cannot replace anybody.
export function reservePool(teams, pool) {
  const names = (Array.isArray(pool) && pool.length) ? pool : DEFAULT_NAMES;
  const league = (Array.isArray(teams) && teams.length) ? [...teams].sort() : [];
  const claimed = new Set();
  for (const t of league) for (const n of rosterFor(t, league, names)) claimed.add(n);
  return names.filter(n => !claimed.has(n));
}

// The six a club can actually ice tonight. Anyone in `unavailable` is replaced by a
// call-up, chosen deterministically from the reserve so every server dresses the same
// player. Call-ups are marked, because a kid up from the reserve is not the man he
// replaced and the announcer should be able to say so.
//
// A club can NEVER ice fewer than six. If the reserve is exhausted the injured man
// plays hurt — which is bleak, in keeping, and infinitely better than a crash.
export function icedRoster(team, teams, pool, unavailable) {
  const base = rosterFor(team, teams, pool);
  if (!unavailable || !unavailable.size) return base.map(name => ({ name, callup: false, replacing: '' }));
  const reserve = reservePool(teams, pool);
  const league = (Array.isArray(teams) && teams.length) ? [...teams].sort() : [team];
  // Offset the club's draw into the reserve so two clubs calling up on the same night
  // don't both reach for the same man.
  let cursor = Math.max(0, league.indexOf(team)) * 3;
  const taken = new Set();
  return base.map((name) => {
    if (!unavailable.has(name)) return { name, callup: false, replacing: '' };
    for (let i = 0; i < reserve.length; i++) {
      const cand = reserve[(cursor + i) % reserve.length];
      if (taken.has(cand) || unavailable.has(cand)) continue;
      taken.add(cand); cursor += i + 1;
      return { name: cand, callup: true, replacing: name };
    }
    return { name, callup: false, replacing: '', playingHurt: true };
  });
}

// ── the nine dots ────────────────────────────────────────────────────────────
// A real sheet has exactly nine faceoff dots and the puck is never dropped anywhere
// else. Which one gets used is not decoration — it's the rule, and it's the single
// clearest signal of what just happened:
//
//   C          centre ice. Period starts and AFTER EVERY GOAL, only.
//   {a|h}Z{L|R}  the four end-zone dots, inside a defending team's circles. The puck
//              died in that end: the goalie froze it, or that side took a penalty.
//   {a|h}N{L|R}  the four neutral-zone dots, outside the blue lines. Everything else
//              that stops play without either end being at fault.
//
// `aZL` means the AWAY team's defensive zone — the end away is defending — because
// that's the frame the announcer uses ("back into the away end"). The renderer maps
// these ids to coordinates; nothing else needs to know the geometry.
export const FACEOFF_DOTS = ['C', 'aZL', 'aZR', 'aNL', 'aNR', 'hNL', 'hNR', 'hZL', 'hZR'];
// Odds the goalie simply holds a save rather than leaving a rebound. A frozen puck is
// the most common whistle in hockey, and it's what puts a faceoff in the defending end.
const FREEZE_ON_SAVE = 0.42;
// v6: a save, a pad save or a shot off the post that stays live can sit in front for the
// same side to shoot again, about thirteen a game. The goal weight is held low so the
// putbacks add about one goal a game (7.0 to 8.2 over 300 games), and the goalie holds the
// second one more often than the first.
const REBOUND_AFTER = new Set(['save', 'pad', 'post']);
const REBOUND_CHANCE = 0.38;
const REBOUND_TABLE = [
  { kind: 'goal', w: 7, shot: 'putback' },
  { kind: 'save', w: 54, shot: 'putback' },
  { kind: 'pad', w: 21, shot: 'putback' },
  { kind: 'wide', w: 12, shot: 'putback' },
  { kind: 'post', w: 6, shot: 'putback' },
];
const FREEZE_ON_REBOUND = 0.6;
const EMPTY_NET_REBOUND_TABLE = REBOUND_TABLE.filter((o) => !ON_GOAL.has(o.kind));   // v12: off the post, nobody in the net

// A putback's keyframes: the puck loose in front, the shot from on top of the crease, and
// where it ended. Three nodes, so the rink stages it from the scramble, not a breakout.
export function synthRebound(seed, kind, side) {
  const rand = sportsRng(seed);
  const dir = side === 0 ? 1 : -1, netX = side === 0 ? 0.955 : 0.045;
  const y0 = 0.36 + rand() * 0.28;
  const endY = kind === 'wide' ? (rand() < 0.5 ? 0.3 : 0.7) : 0.44 + rand() * 0.12;
  return [
    { t: 0, p: [netX - dir * (0.06 + rand() * 0.04), y0], ev: 'battle', carrier: -1 },
    { t: 0.6, p: [netX - dir * (0.04 + rand() * 0.03), 0.4 + rand() * 0.2], ev: 'shot', carrier: -1 },
    { t: 1, p: [netX, endY], ev: kind, carrier: -1 },
  ];
}

const pick = (arr, rand) => arr[Math.min(arr.length - 1, Math.floor(rand() * arr.length))];
const clockStr = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const ordinal = (n) => ['', '1st', '2nd', '3rd', 'OT', '2OT'][n] || `${n}th`;

// Neutral factual label for the Gameday play card, distinct from the announcer's
// flavour line — exactly the split baseball's playDesc makes.
const DESC = {
  save: 'Save', glove: 'Glove Save', pad: 'Pad Save', blocked: 'Shot Blocked',
  wide: 'Shot Wide', post: 'Off the Post', breakaway: 'Breakaway Stopped', goal: 'GOAL',
};
export function playDesc(b) {
  if (b.type === 'goal') {
    const s = b.strength === 'pp' ? ' (PP)' : b.strength === 'sh' ? ' (SH)' : b.strength === 'en' ? ' (EN)' : '';
    return `Goal${s}: ${b.shooter}`;
  }
  if (b.type === 'penalty' && b.waived) return `${b.infraction} on ${b.player} wiped out by the goal`;
  if (b.type === 'penalty') return `${b.penaltyMin}:00 ${b.infraction}: ${b.player}`;
  if (b.type === 'delayed') return `Delayed penalty: ${b.infraction}, ${b.player}`;
  if (b.type === 'fight') return b.draw ? `Fight: ${b.winner} and ${b.loser}, a draw` : `Fight: ${b.winner} over ${b.loser}`;
  if (b.type === 'brawl') return `Line brawl: ${(b.teams || []).join(' and ')}`;
  if (b.type === 'injury') return `${b.player}, out for the game`;
  if (b.type === 'death') return `${b.player}: DEAD`;
  if (b.type === 'boards') return b.hitStyle === 'crosscheck' ? `Cross-check: ${b.hitter} on ${b.victim}` : `Big hit: ${b.hitter} on ${b.victim}`;
  if (b.type === 'slash') return `Slash: ${b.hitter} on ${b.victim}${b.caught ? '' : ', not called'}`;
  return DESC[b.kind] || 'Chance';
}

// ── possession colour ────────────────────────────────────────────────────────
// The Gameday analogue of baseball's synthPitches: a sparse keyframe chain the
// client splines and improvises around. Cosmetic only — the outcome is already
// decided by the sim and is passed in, so this can never change the result.
// v7 passes more: a rush is mostly passes, as in the real game, where the more passes go
// before a shot the likelier it goes in. Before v7 nearly a third of the touches were passes.
const TOUCH_V1 = [0.30, 0.50, 0.68, 0.84], TOUCH_V7 = [0.44, 0.60, 0.73, 0.87];
export function synthPossession(seed, kind, side, version = 1) {
  const TW = Number(version) >= 7 ? TOUCH_V7 : TOUCH_V1;
  // v11: the rush only goes forward, toward their net. No pass back out to the point and no
  // touch further from the net than the last: a side in their zone shoots.
  const forward = Number(version) >= 11;
  const rand = sportsRng(seed);
  const dir = side === 0 ? 1 : -1;
  const startX = side === 0 ? 0.22 : 0.78, netX = side === 0 ? 0.955 : 0.045;
  // WHO STARTS IT IS ROLLED, not fixed at zero. With a hardcoded carrier the same man
  // broke his club out on every single rush of every game — invisible while the chain
  // was only ever animated, and glaring the moment the booth started naming him.
  const nodes = [{ t: 0, p: [startX, 0.28 + rand() * 0.44], ev: 'breakout', carrier: Math.floor(rand() * 5) }];
  const n = 2 + Math.floor(rand() * 3);
  for (let i = 1; i <= n; i++) {
    const f = i / (n + 1);
    // MORE KINDS OF TOUCH, because both halves of the broadcast read this list. The
    // chain used to alternate between exactly two middle events — a pass or a cycle —
    // so every rush in the league was built the same way and the booth had two verbs to
    // describe it with. A `battle` is a puck nobody owns yet (carrier −1), which the
    // rink turns into a genuine race between the two nearest men; a `deke` and a `dump`
    // are things one man does. All of it is COLOUR: the outcome arrived decided.
    const r = rand();
    const ev = i === 1 ? 'entry'
      : r < TW[0] ? 'pass'
      : r < TW[1] ? 'cycle'
      : r < TW[2] ? 'battle'
      : r < TW[3] ? 'deke'
      : 'dump';
    const k = rand(), w = rand();
    let x = startX + (netX - startX) * f * (0.72 + k * 0.5), y = 0.16 + w * 0.68;
    // BACK TO THE POINT. Every touch used to be further up the ice than the last, so nobody
    // ever passed the puck back, and the commonest play in a zone, working it down low and
    // back out to a defenceman at the blue line, never happened. Now nearly half the passes
    // two touches or more past the entry do that, after a touch that was a man's own (a pass,
    // a carry, a deke; not a loose puck or a dump, which somebody chases from wherever he
    // is): that touch goes deep, along the wall or into a corner, and the pass goes back out
    // to a point, about one rush in eleven. It's decided and placed off the rolls already made,
    // in the order they were made, so the chain's carriers (which the game's own dice read,
    // in `describeRush`) are what they were and no result changes.
    const prev = nodes[i - 1], depth = (q) => (side === 0 ? q.p[0] : 1 - q.p[0]), toX = (u) => (side === 0 ? u : 1 - u);
    if (forward) { if (depth({ p: [x] }) < depth(prev) + 0.02) x = toX(Math.min(0.85, depth(prev) + 0.02 + k * 0.05)); }
    else if (ev === 'pass' && i >= 3 && r < 0.14 && ['pass', 'cycle', 'deke'].includes(prev.ev)) {
      if (depth(prev) < 0.76) prev.p[0] = toX(0.76 + (1 - k) * 0.12);
      x = toX(0.635 + k * 0.04);
      y = w < 0.5 ? 0.2 + w * 0.2 : 0.7 + (w - 0.5) * 0.2;
    }
    nodes.push({
      t: Math.round(f * 0.8 * 100) / 100,
      p: [x, y],
      ev,
      // A loose puck belongs to nobody until somebody wins it — which is exactly what
      // `carrier: -1` already means everywhere else in this chain.
      carrier: ev === 'battle' ? -1 : Math.floor(rand() * 5),
    });
  }
  nodes.push({ t: 0.88, p: [netX - dir * (0.07 + rand() * 0.05), 0.36 + rand() * 0.28], ev: 'shot', carrier: -1 });
  const endY = kind === 'wide' ? (rand() < 0.5 ? 0.2 : 0.8) : 0.42 + rand() * 0.16;
  nodes.push({ t: 1, p: [kind === 'blocked' ? netX - dir * 0.14 : netX, endY], ev: kind, carrier: -1 });
  return nodes;
}

// A BREAKAWAY'S RUSH. The keyframes the sim deals a breakaway are an ordinary rush into the
// zone (an entry, a cycle, a dump in), and nobody is in alone off a cycle. The narrator gives
// the booth and the rink this shape instead, off the same keyframes and names: the puck
// gathered in his own end by the man the breakout was dealt to (or the next man, if that was
// the shooter), a long pass up to the shooter at about the red line, and the sim's own shot.
// Positions and who has it only; the game's dice aren't touched, so no result changes.
// Null when it can't be shaped (no names, or the shooter isn't among them).
export function breakawayRush(nodes, names, shooter, attacksPlus) {
  if (!Array.isArray(nodes) || nodes.length < 3 || !Array.isArray(names) || !names.length) return null;
  const si = names.indexOf(shooter);
  if (si < 0) return null;
  const L = nodes.length, b0 = nodes[0], last = nodes[L - 3];
  const gi = b0.carrier >= 0 && b0.carrier % names.length !== si ? b0.carrier : (si + 1) % names.length;
  const toX = (u) => (attacksPlus ? u : 1 - u);
  const y0 = b0.p[1], ys = last && last !== b0 ? last.p[1] : 1 - y0;
  return [
    { t: 0, p: [toX(0.13 + 0.06 * y0), 0.25 + 0.5 * y0], ev: 'breakout', carrier: gi },
    { t: 0.55, p: [toX(0.46 + 0.05 * ys), 0.22 + 0.56 * ys], ev: 'pass', carrier: si },
    nodes[L - 2], nodes[L - 1],
  ];
}

// ── where on the ice ─────────────────────────────────────────────────────────
// A keyframe's position, said the way a booth says it: his own end, centre, the point,
// the circles, the wall, the slot, behind the net, the corners. A real call is who, where,
// what ("Cordero, left point, shot"), and the where is what a listener builds the picture
// from. It's worked out in the attacking side's frame, with left and right as he skates:
// the away club attacks +x, and facing +x his left is the far boards (y = 1). It reads the
// same keyframes the rink plays, so the booth can't put a man somewhere the picture
// doesn't. In feet: blue lines at 75 and 125 of 200, goal lines at 11 and 189.
// `at` goes after a name ("Cordero at the left point"), `from` after a shot.
export function rinkSpot(p, attacksPlus) {
  const x = Array.isArray(p) ? +p[0] : NaN, y = Array.isArray(p) ? +p[1] : NaN;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { at: '', from: '' };
  const u = attacksPlus ? x : 1 - x, v = attacksPlus ? y : 1 - y;
  const side = v > 0.5 ? 'left' : 'right', mid = Math.abs(v - 0.5);
  const spot = (at, from) => ({ at, from });
  if (u < 0.055) return mid < 0.2 ? spot('behind his own net', 'from behind his own net') : spot('in his own corner', 'out of his own corner');
  if (u < 0.375) return spot('in his own end', 'from his own end');
  if (u < 0.625) return mid < 0.18 ? spot('through centre', 'from centre') : spot(`up the ${side} side`, `from the ${side} side`);
  if (u >= 0.945) return mid < 0.18 ? spot('behind the net', 'from behind the net') : spot(`in the ${side} corner`, `from the ${side} corner`);
  if (u < 0.705) return mid < 0.2 ? spot('at the top of the zone', 'from the top of the zone') : spot(`at the ${side} point`, `from the ${side} point`);
  if (mid >= 0.33) return spot(`on the ${side} wall`, `off the ${side} wall`);
  if (mid < 0.14) return u >= 0.83 ? spot('in the slot', 'from the slot') : spot('in the high slot', 'from the high slot');
  return spot(`at the ${side} circle`, `from the ${side} circle`);
}

// ── the build-up ─────────────────────────────────────────────────────────────
// THE WORDS AND THE PICTURE TELL THE SAME RUSH. The possession keyframes were animated
// by the rink and thrown away by the booth, so the announcer's entire account of a
// scoring chance was its LAST event — "saved" — laid over ten seconds of a play he never
// mentioned. The viewer watched a breakout, a zone entry and two passes, and heard about
// none of it. This walks the SAME chain the view splines and says what happened on the
// way up the ice, naming the men the carrier indices already point at.
//
// It decides nothing and invents nothing. It is a reading of keyframes that exist, which
// is precisely why the call can never disagree with what is on the screen — the one
// failure mode a generated play-by-play has that a human one doesn't.
const RUSH = {
  breakout: ['carries it out of his own end', 'starts it from behind his own net', 'digs it out of the corner', 'takes it up the boards'],
  entry: ['gains the line', 'carries it in over the blue', 'steps into the zone', 'walks it in'],
  cycle: ['works it down low', 'takes it behind the net', 'cycles it along the wall', 'holds it in the corner'],
  carry: ['drives the middle', 'cuts across the slot', 'pushes it wide'],
  // A man beating a man. The one event in the chain that is about somebody losing.
  deke: ['puts a man on his hip', 'dangles through the first check', 'cuts back and leaves him', 'toe-drags around a stick'],
  dump: ['chips it in behind them', 'dumps it deep', 'flips it in and goes after it'],
};
// A loose puck belongs to nobody, so it needs a sentence with no owner in it — the
// carrier index on a `battle` node is −1 and there is deliberately no man to name until
// somebody wins it.
const RUSH_BATTLE = ['it comes loose along the wall', 'the puck is free in the corner', 'a scramble for it below the dot', 'they both go in after it'];
const RUSH_WON = ['comes out with it', 'wins it', 'digs it free', 'comes up with the puck'];
const RUSH_PASS = ['finds', 'feeds', 'slides it across to', 'puts it on the tape of', 'drops it back for'];

// `names` is the attacking side's skaters in the order the carrier indices count.
export function describeRush(nodes, names, rand) {
  if (!Array.isArray(nodes) || !Array.isArray(names) || !names.length) return '';
  const who = (i) => names[((i | 0) % names.length + names.length) % names.length] || '';
  const parts = [];
  let holder = null;
  for (const n of nodes) {
    // Four clauses, not three. A battle costs a clause to say the puck came loose and
    // another to say who won it, so a three-clause cap swallowed the entry or the shot
    // set-up every time one appeared.
    if (!n || n.ev === 'shot' || parts.length >= 4) continue;
    // The outcome events (goal, save, wide…) are the END of the chain and are the
    // announcer's own line — the build-up stops at the shot, deliberately.
    if (!RUSH[n.ev] && n.ev !== 'pass' && n.ev !== 'battle') continue;
    if (n.ev === 'battle') {
      // Nobody owns it, so nobody is named — and whoever holds it next won it, which is
      // the next clause writing itself. This is why `battle` sets `holder` to null.
      parts.push(pick(RUSH_BATTLE, rand));
      holder = null;
      continue;
    }
    if (n.ev === 'pass') {
      const to = who(n.carrier);
      // A pass with nobody holding it yet has no sentence — skip rather than invent a
      // passer, because a named man who wasn't there is worse than a shorter call.
      if (!holder || !to || to === holder) { holder = to || holder; continue; }
      parts.push(`${parts.length ? '' : `${holder} `}${pick(RUSH_PASS, rand)} ${to}`);
      holder = to;
      continue;
    }
    const man = who(n.carrier);
    if (!man) continue;
    // Straight out of a loose puck, the first thing said about the man who has it is
    // that he WON it — "the puck is free in the corner, Voss comes out with it" — which
    // is what turns two adjacent clauses into one passage of play.
    if (holder === null && parts.length) { parts.push(`${man} ${pick(RUSH_WON, rand)}`); holder = man; continue; }
    // NAME HIM WHENEVER THE PUCK CHANGES HANDS, not only in the first clause. Naming
    // only once read as a single man doing everything — and then produced sentences
    // like "Renna digs it out … feeds Renna", because the carrier had silently changed
    // twice in between and the pass appeared to be to himself.
    parts.push(`${man === holder ? '' : `${man} `}${pick(RUSH[n.ev], rand)}`);
    holder = man;
  }
  if (!parts.length) return '';
  const s = parts.join(', ');
  return s.charAt(0).toUpperCase() + s.slice(1) + '.';
}

// The fight exchange: the punches, in order, for the rink to throw and the booth to count.
// `a` is the WINNER and `b` the loser, which is the order fight() passes them. It used to
// be a coin flip per punch, so the man the sim had already declared the winner could take
// the beating on screen and walk away the victor. Now the winner throws more, lands more,
// and always lands the last one.
export function synthFightExchange(seed, a, b) {
  const rand = sportsRng(seed);
  const n = 6 + Math.floor(rand() * 7);
  const out = [];
  let stagA = 0, stagB = 0;
  for (let i = 0; i < n; i++) {
    const last = i === n - 1;
    const byA = last || rand() < 0.6;
    const landed = last || rand() < (byA ? 0.68 : 0.4);
    if (landed) { if (byA) stagB += 1; else stagA += 1; }
    const r = rand();
    const type = last ? (r < 0.55 ? 'uppercut' : 'right') : r < 0.22 ? 'jab' : r < 0.42 ? 'uppercut' : r < 0.55 ? 'left' : 'right';
    out.push({ n: i + 1, thrower: byA ? a : b, type, landed, stagger: byA ? stagB : stagA });
  }
  return out;
}

// How a fight finishes, from the same seed as its punches and from nothing else: the
// loser goes down, or has his sweater hauled over his head first, or the linesmen finally
// pull them apart. `pullAt` is the punch the sweater comes up on (−1 when it doesn't).
export function fightEnding(seed, n) {
  const rand = sportsRng((seed ^ 0x5f3759df) >>> 0);
  const r = rand();
  const ending = r < 0.5 ? 'knockdown' : r < 0.78 ? 'jersey' : 'linesmen';
  return { ending, pullAt: ending === 'jersey' ? Math.max(1, Math.floor(n * (0.45 + rand() * 0.25))) : -1 };
}

// ── the v3 fight ────────────────────────────────────────────────────────────
// What a man is like with his gloves off, from his name alone, as a club's profile is
// from its name: no authoring, no storage, the same on every server. Each is 0 … 1.
//   power  — what a landed punch does      chin   — what one does to him
//   reach  — how often his land            cardio — how long before his arms go
//   grip   — how well he works the sweater
export function fighterOf(name) {
  const rand = sportsRng(strSeed('fighter', name));
  const r = () => 0.15 + rand() * 0.85;
  return { power: r(), chin: r(), reach: r(), cardio: r(), grip: r() };
}

// The beating a fight leaves on a face. Said by the booth and drawn by the rink (blood,
// teeth); most are worn back to the bench, and one bad enough ends his night.
export const FIGHT_WOUNDS = {
  face: ['a broken nose', 'a cut over the eye', 'a split lip', 'two teeth', 'a torn ear', 'a gashed scalp', 'a cheek opened to the bone', 'a nose pointing at the left boards'],
  bad: ['a fractured eye socket', 'a broken jaw', 'a shattered cheekbone', 'a concussion', 'a broken hand'],
};

// The whole fight, punch by punch, from its seed and the two men. Who is on top shifts
// with every punch that lands, a tired man throws less and lands less, and a man getting
// the worse of it holds on. It ends when one goes down, when one has the other's sweater
// over his head and is teeing off, or when neither has got anywhere and the linesmen step
// in, which is a draw: both serve five and nobody gets the power play.
// `edge` is A's starting advantage from the game (momentum, club violence), -1 … 1.
// `hard` is v4's fight (FIGHT_V4): the punches do more, a man goes down sooner and is more
// often hurt, and now and then badly enough that the rink runs it back in X-ray.
export const FIGHT_V4 = { hit: 1.45, down: 0.78, hurt: 0.35, grave: 0.18 };
export function simFightV3(seed, a, b, edge = 0, hard = false) {
  const rand = sportsRng(seed);
  const F = { [a]: fighterOf(a), [b]: fighterOf(b) };
  const dmg = { [a]: 0, [b]: 0 }, tire = { [a]: 0, [b]: 0 }, stag = { [a]: 0, [b]: 0 }, landedBy = { [a]: 0, [b]: 0 };
  const other = (x) => (x === a ? b : a);
  // who's on top right now, A positive
  let mo = edge * 0.6 + (F[a].power + F[a].reach - F[b].power - F[b].reach) * 0.25;
  const out = [];
  let ending = 'linesmen', pullAt = -1, jerseyOn = null, n = 0;
  const max = 12 + Math.floor(rand() * 11);   // 12 … 22 things happen before the linesmen
  while (n < max) {
    n++;
    const lean = Math.max(-0.8, Math.min(0.8, mo));
    const th = rand() < 0.5 + lean * 0.4 ? a : b, vi = other(th);
    const ft = F[th], fv = F[vi];
    const sign = th === a ? 1 : -1;
    // the man on the back foot ties up and drags at the sweater rather than swinging
    const losing = -sign * mo > 0.25;
    if (jerseyOn !== th && rand() < (losing ? 0.28 : 0.1) + ft.grip * 0.08) {
      out.push({ n, thrower: th, type: 'tug', landed: true, stagger: stag[vi] });
      mo += sign * 0.06 * ft.grip;
      tire[th] += 0.03;
      continue;
    }
    const r = rand();
    const blind = jerseyOn === th;
    const type = blind ? (r < 0.6 ? 'right' : 'uppercut')
      : r < 0.24 ? 'jab' : r < 0.4 ? 'uppercut' : r < 0.55 ? 'left' : r < 0.68 ? 'hook' : 'right';
    const pLand = blind ? 0.85 : 0.3 + ft.reach * 0.3 - tire[th] * 0.3 + stag[vi] * 0.06 + sign * mo * 0.15;
    const landed = rand() < Math.max(0.12, Math.min(0.92, pLand));
    tire[th] += (type === 'jab' ? 0.03 : 0.06) * (1.3 - ft.cardio);
    if (landed) {
      const hit = (type === 'uppercut' || type === 'hook' ? 1.35 : type === 'jab' ? 0.55 : 1) * (0.5 + ft.power) * (1.25 - fv.chin * 0.6) * (hard ? FIGHT_V4.hit : 1);
      dmg[vi] += hit; stag[vi] += 1; landedBy[th]++;
      mo += sign * 0.1 * hit;
    } else mo -= sign * 0.04;
    out.push({ n, thrower: th, type, landed, stagger: stag[vi] });
    // a big enough beating puts him down
    if (landed && dmg[vi] > (4.2 + fv.chin * 2.2) * (hard ? FIGHT_V4.down : 1)) { ending = 'knockdown'; break; }
    // well on top and a fist full of sweater: over his head it goes
    if (jerseyOn == null && sign * mo > 0.55 && ft.grip > 0.45 && rand() < 0.35) { jerseyOn = th; pullAt = n; ending = 'jersey'; }
    if (jerseyOn && n - pullAt >= 3 + Math.floor(rand() * 3)) break;
  }
  const gap = dmg[a] - dmg[b];
  // nobody on top when the linesmen step in: a draw
  const draw = ending === 'linesmen' && Math.abs(gap) < 1.3;
  const winner = ending === 'jersey' ? jerseyOn : ending === 'knockdown' ? out[out.length - 1].thrower : (gap <= 0 ? a : b);
  const loser = other(winner);
  // a knockdown or a jersey ending finishes on the winner's own punch, landed
  if (ending !== 'linesmen') {
    const last = out[out.length - 1];
    if (last.thrower !== winner || !last.landed || last.type === 'tug') {
      n++; dmg[loser] += 1.2; stag[loser]++;
      out.push({ n, thrower: winner, type: rand() < 0.55 ? 'uppercut' : 'right', landed: true, stagger: stag[loser] });
    }
  }
  // what it did to their faces
  const wound = (x) => {
    // (v4's fights are shorter, so what counts as a beating comes down with the knockdown)
    const k = hard ? FIGHT_V4.down : 1;
    if (dmg[x] < 1.6 * k) return '';
    const pool = dmg[x] > 5.4 * k && rand() < 0.6 ? FIGHT_WOUNDS.bad : FIGHT_WOUNDS.face;
    return pool[Math.floor(rand() * pool.length)];
  };
  const loserWound = wound(loser), winnerWound = wound(winner);
  // a knockdown on a bad wound ends his night
  const hurt = ending === 'knockdown' && FIGHT_WOUNDS.bad.includes(loserWound) && rand() < (hard ? FIGHT_V4.hurt : 0.4);
  // (v4: one hurt in a few is a long one, eight slots or more, which the rink X-rays)
  const grave = hurt && hard && rand() < FIGHT_V4.grave;
  // (and only that one: v4's others stop short of it, where v3's could reach nine)
  const slotsOut = !hurt ? 0 : grave ? 8 + Math.floor(rand() * 6) : INJURY_SLOTS_MIN + Math.floor(rand() * (hard ? 6 : 8));
  return { exchange: out, winner, loser, ending, pullAt, draw, loserWound, winnerWound, slotsOut,
    punches: out.filter(e => e.type !== 'tug').length };
}

// ── colour derived from facts ───────────────────────────────────────────────
// What a hit looked like and what an injury was. Both are seeded from the beat's own
// facts (the names involved and where the beat sits in the game) and never from the
// game's `rand`: a single extra rand() call here would shift every roll after it and
// replay the whole season with different results.
const strSeed = (...parts) => {
  const s = parts.join('|');
  let x = 0x811c9dc5 >>> 0;
  for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619) >>> 0;
  return x;
};
// shoulder: finished into the dasher · glass: high into the panes · behind: from behind,
// face first · hip: hip check, upended · elbow: an elbow up high
export const HIT_STYLES = [['shoulder', 34], ['glass', 26], ['behind', 16], ['hip', 12], ['elbow', 12]];
// v5 adds the cross-check: in open ice, both hands on the shaft, into his numbers or his
// chest. It isn't on the boards at all; the beat keeps its type so everything that counts
// hits counts it.
export const HIT_STYLES_V5 = [...HIT_STYLES, ['crosscheck', 22]];
export function hitStyleFor(hitter, victim, n, v5 = false) {
  const table = v5 ? HIT_STYLES_V5 : HIT_STYLES;
  const sum = table.reduce((a, [, w]) => a + w, 0);
  const r = sportsRng(strSeed('hit', hitter, victim, n))() * sum;
  let acc = 0;
  for (const [id, w] of table) { acc += w; if (r < acc) return id; }
  return 'shoulder';
}
// A wound is a phrase for the booth plus what the picture should do about it. `part` is
// the limb the rink takes off when `sever` is set; the head is only ever taken on a death.
export const WOUNDS = {
  minor: [{ label: 'a broken nose' }, { label: 'a separated shoulder' }, { label: 'a gashed forehead' }, { label: 'two cracked ribs' }, { label: 'a wrecked knee' }],
  bad: [{ label: 'a broken jaw' }, { label: 'a broken collarbone' }, { label: 'a dislocated knee' }, { label: 'a shattered cheekbone' }, { label: 'a compound fracture of the forearm' }],
  severed: [{ label: 'his left arm', part: 'armL', sever: true }, { label: 'his right arm', part: 'armR', sever: true }, { label: 'his left leg', part: 'legL', sever: true }, { label: 'his right leg', part: 'legR', sever: true }],
  // a fatal wound is said as its own sentence
  fatal: [{ label: 'The head came off', part: 'head', sever: true }, { label: 'A skate blade across the throat', part: '' }, { label: 'His neck went the wrong way', part: '' }, { label: 'Skull against the post, and the post won', part: '' }],
};
export function woundFor(name, slotsOut, dead, n) {
  const rand = sportsRng(strSeed('wound', name, slotsOut, dead ? 1 : 0, n));
  const from = (k) => WOUNDS[k][Math.floor(rand() * WOUNDS[k].length)];
  let w;
  if (dead) w = from('fatal');
  else if (slotsOut <= 5) w = from(rand() < 0.6 ? 'minor' : 'bad');
  else if (slotsOut <= 11) w = from(rand() < 0.4 ? 'severed' : 'bad');
  else w = from('severed');
  return { wound: w.label, woundPart: w.part || '', sever: !!w.sever };
}

// ── the sim ──────────────────────────────────────────────────────────────────
export function simGame(matchup, players, rand = Math.random, opts = {}) {
  // Who cannot play tonight, from the injury chain the caller owns (see ledgerAt in
  // plugins/broadcast/index.js). An empty set is an ordinary healthy night, which is
  // why every existing three-argument caller keeps working unchanged.
  const unavailable = opts.unavailable instanceof Set ? opts.unavailable : new Set(opts.unavailable || []);
  // v2 reprints the dead (REPRINT_SLOTS_MIN above); v1 keeps them dead for the season.
  const reprint = Number(opts.version) >= 2;
  // v3 plays a fight by the men in it (simFightV3).
  const v3 = Number(opts.version) >= 3;
  // v4 fights harder (FIGHT_V4).
  const v4 = Number(opts.version) >= 4;
  // v5 has open-ice cross-checks and slashes, called or not (bigHit, slash).
  const v5 = Number(opts.version) >= 5;
  // v6 leaves rebounds for a second shot (REBOUND_CHANCE).
  const v6 = Number(opts.version) >= 6;
  // v7 passes more in the rushes (synthPossession) and assists nine goals in ten, which is the
  // NHL's rate; before it, 72%.
  const v7 = Number(opts.version) >= 7;
  // v8 times the penalty box right. The period clock counts down, and before v8 a man counted
  // as serving only once his time was up, so a power play started when the penalty ended.
  const v8 = Number(opts.version) >= 8;
  // v9 holds the whistle on a DELAYED PENALTY. A foul by the side without the puck isn't blown
  // dead at once: the arm goes up (a `delayed` beat), the side with the puck pulls its goalie for
  // the extra attacker and plays the chance out six on five, and the whistle goes when the
  // offending side touches the puck (its goalie's save, a block, a clear). A goal in that time
  // wipes out a minor; a major is served anyway. A foul by the side WITH the puck is whistled at
  // once, as before: it touched the puck the moment the arm went up.
  const v9 = Number(opts.version) >= 9;
  // v10 keeps a man who's serving out of every pick (onIce).
  const v10 = Number(opts.version) >= 10;
  // v11 gives the puck to the side that's carrying the game. Before it every chance went to
  // either club on a coin flip, so a side losing 0-3 had as many shots as the side beating
  // it and just missed them. Now the better shooting club, and the one with the run of play
  // (recent goals and hits), has more of the chances, up to 70%, and v11 scores fewer goals
  // (V11_GOAL_MULT).
  // The same one roll is spent, so the stream after it lines up.
  const v11 = Number(opts.version) >= 11;
  // v12 leaves an empty net empty. Before it a chance at a pulled goalie's net rolled the same
  // table as any other, so the man on the bench made saves, froze pucks and left rebounds. Now
  // it's a goal, a post, a miss or a block (EMPTY_NET_TABLE), at a goal weight without v11's cut
  // or his rating in it, and the beat names no goalie, so a goal into an empty net isn't on his
  // record. He's back in his net when a period starts: before it a club that tied the game with
  // him off played overtime without him.
  const v12 = Number(opts.version) >= 12;
  // A final is the game that matters most; the caller says so (sportsGameForSlot).
  const important = !!opts.important;
  let brawled = false;
  const awayName = matchup?.away || 'Away', homeName = matchup?.home || 'Home';
  // The club list, when the caller knows it (sportsGameForSlot passes it), is what
  // makes rosters a property of the LEAGUE rather than of this game. Without it each
  // club still gets a stable six — they just may share men, which is the honest
  // degradation for a caller that only handed us two names.
  const league = Array.isArray(matchup?.teams) && matchup.teams.length ? matchup.teams : [awayName, homeName];
  const mk = (name) => {
    const dressed = icedRoster(name, league, players, unavailable);
    const roster = dressed.map(d => d.name);
    return {
      name,
      dressed,
      score: 0,
      // Five skaters + a goalie, the same six every night. `out` players are gone for
      // the rest of the game and are NOT replaced — that is what makes an injury cost
      // more than a penalty.
      profile: clubProfile(name, matchup?.clubs?.[name] || null),
      skaters: POSITIONS.map((pos, k) => ({ name: roster[k], pos, goals: 0, assists: 0, out: false, dead: false, callup: !!dressed[k].callup, replacing: dressed[k].replacing || '' })),
      goalie: roster[POSITIONS.length],
      box: [],            // [{ name, until }]: penalties being served; until is elapsed game seconds
      pulled: false,
    };
  };
  const away = mk(awayName);
  const home = mk(homeName);
  // A grudge match is a different game, not a different caption.
  const rivalry = areRivals(awayName, homeName, matchup?.teams);
  const rivalryVio = rivalry ? RIVALRY_VIOLENCE : 1;
  const rivalryPen = rivalry ? RIVALRY_PENALTY : 1;

  const beats = [];
  let period = 0, clock = 0, gameOver = false, deadPlayer = null;
  // game seconds before this period began: the period clock counts down and resets, so a
  // penalty ends at a point in the whole game, not on one period's clock
  let played = 0, periodLen = 0;
  const elapsed = (at) => played + periodLen - at;

  const live = (t) => t.skaters.filter(s => !s.out);
  // v10 never picks a man who's in the box (or waiting on a delayed call): before it, one man
  // could be called for holding twice before he'd served the first. Same one roll either way.
  const onIce = (t) => {
    const l = live(t);
    if (!v10) return l;
    const sat = new Set([...t.box.filter((p) => p.until > elapsed(clock)).map((p) => p.name), ...waiting.filter((w) => w.team === t).map((w) => w.s.name)]);
    const free = l.filter((s) => !sat.has(s.name));
    return free.length ? free : l;
  };
  const sitting = (t, s) => t.box.some((p) => p.name === s.name && p.until > elapsed(clock)) || waiting.some((w) => w.team === t && w.s.name === s.name);
  const anyone = (t) => { const l = onIce(t); return l.length ? l[Math.floor(rand() * l.length)] : null; };
  const serving = (t, at) => t.box.filter(p => (v8 ? p.until > elapsed(at) : p.until > at)).length;
  const boxUntil = (at, mins) => (v8 ? elapsed(at) + mins * 60 : at - mins * 60);

  // Strength from the two boxes, plus an empty net if anyone has pulled.
  function strengthOf(att, def, at) {
    const a = 5 - serving(att, at) - (att.skaters.filter(s => s.out).length ? 0 : 0);
    const d = 5 - serving(def, at);
    if (def.pulled) return 'en';
    if (a > d) return 'pp';
    if (a < d) return 'sh';
    return 'even';
  }

  // WHO IS IN THE BOX, on every beat while anyone is: each man serving and the game seconds
  // he has left at this beat's clock, so the rink and the bug can say whose power play it is
  // and for how long. Read from the same box `serving` counts, so it can't disagree with the
  // strength the chance was rolled at. v8 only: before it the box timed itself backwards.
  const boxNow = (at) => {
    if (!v8) return null;
    const side = (t) => t.box.filter(p => p.until > elapsed(at)).map(p => ({ name: p.name, left: Math.round(p.until - elapsed(at)) }));
    const a = side(away), h = side(home);
    return a.length || h.length ? { away: a, home: h } : null;
  };
  const push = (o) => {
    const box = boxNow(clock);
    beats.push({ period, clock: Math.max(0, Math.round(clock)), clockStr: clockStr(Math.max(0, clock)),
      awayScore: away.score, homeScore: home.score, ...(box ? { box } : {}), ...o });
  };

  // `att`/`def` carry the two clubs' profiles: a good shooting side against a weak
  // goaltender is the swing, and it compounds with the strength multiplier exactly as
  // it should — a power play against a bad netminder is where games get away.
  // `extra` is the extra attacker's edge on a delayed penalty (v9); 1 everywhere else, which
  // multiplies exactly, so older versions roll the same numbers.
  function rollChance(strength, att, def, extra = 1) {
    const base = strength === 'pp' ? PP_GOAL_MULT : strength === 'sh' ? SH_GOAL_MULT : strength === 'en' ? EN_GOAL_MULT : 1;
    const open = v12 && strength === 'en', table = open ? EMPTY_NET_TABLE : CHANCE_TABLE;
    const mult = open ? base * extra * (att?.profile?.shooting ?? 1)
      : base * extra * (v11 ? V11_GOAL_MULT : 1) * ((att?.profile?.shooting ?? 1) / (def?.profile?.goaltending ?? 1));
    let total = 0;
    const weights = table.map(o => { const w = o.kind === 'goal' ? o.w * mult : o.w; total += w; return w; });
    let roll = rand() * total;
    for (let i = 0; i < table.length; i++) { roll -= weights[i]; if (roll <= 0) return table[i]; }
    return table[0];
  }

  // ── HOW IT WAS SHOT ─────────────────────────────────────────────────────────
  // The sim decided WHETHER a chance went in and never what it was struck with, so every
  // goal in the league was hit the same way: the booth said "he scores" and the rink
  // played one generic wind-up. The type is rolled here, on the same beat as the outcome,
  // so the words and the animation are reading the identical fact — a slapshot is called a
  // slapshot AND drawn as one, and neither can drift from the other.
  //
  // WEIGHTED BY WHAT ACTUALLY HAPPENED. A one-timer and a tip-in are things you do to a
  // pass, so they are only reachable when the chain ends in one; a wraparound comes from
  // behind the net, so it needs the puck to have been down low. Rolling these blind would
  // put wraparounds on point shots.
  function rollShot(nodes, alone) {
    // (the touch before the shot's own keyframe: reading the one second from the end read the
    // shot itself, so no one-timer or tip was ever rolled and a wraparound hardly ever. A man
    // in alone has nobody to feed him.)
    const si = Array.isArray(nodes) ? nodes.findIndex((n) => n.ev === 'shot') : -1;
    const last = si > 0 ? nodes[si - 1] : null;
    const offPass = !alone && !!last && last.ev === 'pass';
    const downLow = !!last && Array.isArray(last.p) && (last.p[0] > 0.88 || last.p[0] < 0.12);
    const table = [
      { id: 'wrist', w: 300, label: 'wrist shot' },
      { id: 'snap', w: 170, label: 'snap shot' },
      { id: 'slap', w: 150, label: 'slapshot' },
      { id: 'backhand', w: 105, label: 'backhand' },
      { id: 'onetimer', w: offPass ? 210 : 0, label: 'one-timer' },
      { id: 'tip', w: offPass ? 120 : 0, label: 'tip-in' },
      { id: 'wrap', w: downLow ? 90 : 0, label: 'wraparound' },
    ];
    let total = 0; for (const t of table) total += t.w;
    let roll = rand() * total;
    for (const t of table) { roll -= t.w; if (roll <= 0) return t; }
    return table[0];
  }

  function penalise(team, at, forced, who) {
    const s = who || anyone(team); if (!s || (v10 && sitting(team, s))) return null;
    const [infraction, mins] = forced || pick(INFRACTIONS, rand);
    team.box.push({ name: s.name, until: boxUntil(at, mins) });
    push({ type: 'penalty', teamName: team.name, player: s.name, infraction, penaltyMin: mins,
      strength: '', section: ordinal(period) });
    return s;
  }

  // ── the delayed penalty (v9) ──────────────────────────────────────────────
  // Calls waiting on the offending side's touch: [{ team, s, infraction, mins }].
  const waiting = [];
  function delay(team, at, forced, who) {
    const s = who || anyone(team); if (!s || (v10 && sitting(team, s))) return null;
    const [infraction, mins] = forced || pick(INFRACTIONS, rand);
    waiting.push({ team, s, infraction, mins });
    push({ type: 'delayed', teamName: team.name, player: s.name, infraction, penaltyMin: mins,
      benefit: (team === away ? home : away).name, section: ordinal(period) });
    return s;
  }
  // The play's over. `scored`: the side with the puck scored on it, which wipes out a minor.
  // `touch` is how the offending side got the puck ('goalie', 'block' or 'clear'), for the booth.
  function settleDelayed(at, scored, touch) {
    for (const w of waiting.splice(0)) {
      if (scored && w.mins < 5) {
        push({ type: 'penalty', waived: true, delayed: true, teamName: w.team.name, player: w.s.name, infraction: w.infraction,
          penaltyMin: w.mins, strength: '', section: ordinal(period) });
        continue;
      }
      w.team.box.push({ name: w.s.name, until: boxUntil(at, w.mins) });
      push({ type: 'penalty', delayed: true, touch: scored ? '' : touch, teamName: w.team.name, player: w.s.name,
        infraction: w.infraction, penaltyMin: w.mins, strength: '', section: ordinal(period) });
    }
  }
  const touchOf = (kind) => (kind === 'blocked' ? 'block' : kind === 'wide' || kind === 'post' ? 'clear' : 'goalie');

  // A fight: both men throw, one wins, the LOSER serves five and the winner's side
  // goes on the power play. Not the real rule — a much better one.
  function fight(att, def, at) {
    const a = anyone(att), b = anyone(def);
    if (!a || !b) return;
    if (v3) return fightV3(att, def, at, a, b);
    const aWins = rand() < 0.5;
    const winner = aWins ? a : b, loser = aWins ? b : a;
    const loserTeam = aWins ? def : att;
    const fseed = Math.floor(rand() * 1e9);
    const exchange = synthFightExchange(fseed, winner.name, loser.name);
    loserTeam.box.push({ name: loser.name, until: boxUntil(at, 5) });
    push({ type: 'fight', fighters: [a.name, b.name], winner: winner.name, loser: loser.name,
      loserTeam: loserTeam.name, winnerTeam: (aWins ? att : def).name, exchange,
      ...fightEnding(fseed, exchange.length),
      section: ordinal(period) });
  }

  // v3 spends the same two calls on the game's rand as v1's fight, so the stream after it
  // lines up; everything inside the fight is from its own seed. Who wins is the two men
  // and the game's momentum: the last few minutes' goals and hits, and the score.
  function momentumOf(t) {
    let m = 0;
    for (let i = beats.length - 1, k = 0; i >= 0 && k < 10; i--, k++) {
      const x = beats[i];
      if (x.type === 'period_start') break;
      if (x.type === 'goal') m += x.teamName === t.name ? 1 : -1;
      else if (x.type === 'boards') m += x.hitterTeam === t.name ? 0.35 : -0.35;
    }
    return m + (t.score - (t === away ? home : away).score) * 0.2;
  }
  // v11: the share of the next chance that's the away side's.
  function attackShare() {
    const run = (t) => momentumOf(t) - (t.score - (t === away ? home : away).score) * 0.2;
    const q = ((away.profile?.shooting ?? 1) - (home.profile?.shooting ?? 1)) * V11_SHARE.quality;
    const m = (run(away) - run(home)) * V11_SHARE.run;
    const sc = (home.score - away.score) * V11_SHARE.trailing;
    return Math.max(0.3, Math.min(0.7, 0.5 + q + m + sc));
  }
  function fightV3(att, def, at, a, b) {
    rand();                                   // v1's coin, spent so the stream lines up
    const fseed = Math.floor(rand() * 1e9);
    const edge = Math.max(-1, Math.min(1, (momentumOf(att) - momentumOf(def)) * 0.3
      + ((att.profile?.violence || 1) - (def.profile?.violence || 1)) * 0.4));
    const f = simFightV3(fseed, a.name, b.name, edge, v4);
    const winner = f.winner === a.name ? a : b, loser = winner === a ? b : a;
    const winnerTeam = winner === a ? att : def, loserTeam = winner === a ? def : att;
    // a man the fight hurt goes to the room, not the box; a draw boxes both
    if (f.slotsOut) { loser.out = true; loser.slotsOut = f.slotsOut; }
    else loserTeam.box.push({ name: loser.name, until: boxUntil(at, 5) });
    if (f.draw) winnerTeam.box.push({ name: winner.name, until: boxUntil(at, 5) });
    push({ type: 'fight', fighters: [a.name, b.name], winner: winner.name, loser: loser.name,
      loserTeam: loserTeam.name, winnerTeam: winnerTeam.name, exchange: f.exchange,
      ending: f.ending, pullAt: f.pullAt, draw: f.draw, loserWound: f.loserWound, winnerWound: f.winnerWound,
      punches: f.punches, hurt: !!f.slotsOut, section: ordinal(period) });
    if (f.slotsOut) {
      push({ type: 'injury', player: loser.name, teamName: loserTeam.name, slotsOut: f.slotsOut,
        remaining: live(loserTeam).length, section: ordinal(period), fromFight: true,
        wound: f.loserWound, woundPart: '', sever: false });
    }
  }

  // Everybody pairs off with the man nearest his number, and then the goalies come the
  // length of the ice to each other. Every fighter sits five, so nobody gets the power
  // play; a man the fight hurt goes to the room instead.
  function brawl(att, def, at) {
    const bseed = Math.floor(rand() * 1e9);
    const la = live(att), ld = live(def);
    const pairs = [];
    for (let k = 0; k < Math.min(la.length, ld.length); k++) {
      const f = simFightV3((bseed + k * 7919) >>> 0, la[k].name, ld[k].name, 0, v4);
      pairs.push({ a: la[k], b: ld[k], f });
    }
    // The goalies coming out is the rare part of a rare thing: about one brawl in three, rolled
    // off the brawl's own seed so the game's stream isn't touched.
    const goaliesGo = sportsRng((bseed ^ 0x9a11e) >>> 0)() < GOALIE_FIGHT_SHARE;
    const goalies = goaliesGo ? simFightV3((bseed ^ 0x60a1) >>> 0, att.goalie, def.goalie, 0, v4) : null;
    const hurt = [];
    for (const { a, b, f } of pairs) {
      for (const m of [a, b]) {
        const team = la.includes(m) ? att : def;
        if (f.slotsOut && m.name === f.loser) { m.out = true; m.slotsOut = f.slotsOut; hurt.push({ m, team, f }); }
        else team.box.push({ name: m.name, until: boxUntil(at, 5) });
      }
    }
    // (the skaters' fights are cut short, all going at once; the goalies' is the main event
    // and keeps its whole exchange)
    const fx = (f, n = 8) => ({ fighters: [f.winner, f.loser], winner: f.winner, loser: f.loser, ending: f.ending, draw: f.draw,
      exchange: f.exchange.slice(0, n), loserWound: f.loserWound, hurt: !!f.slotsOut });
    push({ type: 'brawl', teams: [att.name, def.name], section: ordinal(period),
      pairs: pairs.map(({ a, b, f }) => ({ ...fx(f), sides: { [a.name]: att.name, [b.name]: def.name } })),
      goalies: goalies ? { ...fx(goalies, 16), sides: { [att.goalie]: att.name, [def.goalie]: def.name } } : null });
    for (const { m, team, f } of hurt) {
      push({ type: 'injury', player: m.name, teamName: team.name, slotsOut: f.slotsOut,
        remaining: live(team).length, section: ordinal(period), fromFight: true,
        wound: f.loserWound, woundPart: '', sever: false });
    }
  }

  function bigHit(att, def, at) {
    const hitter = anyone(att), victim = anyone(def);
    if (!hitter || !victim) return;
    const n = beats.length;
    const hitStyle = hitStyleFor(hitter.name, victim.name, n, v5);
    // Whether the arm goes up is from the hit's own facts, so a v5 night spends no more of
    // the game's rand than v4 unless a penalty actually comes of it.
    const called = hitStyle === 'crosscheck' && sportsRng(strSeed('xcall', hitter.name, victim.name, n))() < CROSSCHECK_CALLED;
    push({ type: 'boards', hitter: hitter.name, victim: victim.name,
      hitterTeam: att.name, victimTeam: def.name, section: ordinal(period),
      hitStyle, ...(hitStyle === 'crosscheck' ? { openIce: true, called } : {}) });
    const callIt = () => { if (called && penalise(att, at, ['cross-checking', 2], hitter)) faceoff(endDot(att), 'penalty'); };
    if (rand() < INJURY_ON_BOARDS) {
      victim.out = true;
      // How long he is gone for is decided HERE, by the game's own rand, so the
      // duration is as deterministic as the injury and the ledger can be rebuilt from
      // the schedule alone.
      const slotsOut = INJURY_SLOTS_MIN + Math.floor(rand() * (INJURY_SLOTS_MAX - INJURY_SLOTS_MIN + 1));
      victim.slotsOut = slotsOut;
      push({ type: 'injury', player: victim.name, teamName: def.name, slotsOut,
        remaining: live(def).length, section: ordinal(period),
        ...woundFor(victim.name, slotsOut, false, beats.length) });
      // play stops while they get him off the ice; a called hit goes to the box first, and
      // the draw is in the hitter's end
      if (called) callIt(); else faceoff(endDot(def), 'injury');
    } else callIt();
  }

  // v5: a slash. A man on the side without it chops at the hands or the legs of the man
  // with it. The referee sees some of them; the rest the booth sees and he doesn't. All of
  // it is from the beat's facts, never the game's rand, so a gap with no slash in it plays
  // exactly as v4's did.
  const SLASH_AT = ['hands', 'hands', 'wrists', 'legs', 'stick'];
  function slash(att, def, at, meanness) {
    const r = sportsRng(strSeed('slash', att.name, def.name, period, Math.round(at), beats.length));
    if (r() >= SLASH_CHANCE * meanness) return;
    const ls = onIce(def), lv = onIce(att);
    if (!ls.length || !lv.length) return;
    const slasher = ls[Math.floor(r() * ls.length)], victim = lv[Math.floor(r() * lv.length)];
    const caught = r() < SLASH_CALLED;
    const slashAt = SLASH_AT[Math.floor(r() * SLASH_AT.length)];
    push({ type: 'slash', hitter: slasher.name, victim: victim.name, hitterTeam: def.name, victimTeam: att.name,
      caught, slashAt, section: ordinal(period) });
    // the slasher's side hasn't got the puck, so from v9 the arm goes up and play goes on
    if (caught && v9) delay(def, at, ['slashing', 2], slasher);
    else if (caught && penalise(def, at, ['slashing', 2], slasher)) faceoff(endDot(def), 'penalty');
  }

  function scrum(att, def) {
    push({ type: 'scrum', teams: [att.name, def.name], section: ordinal(period) });
  }

  // ── faceoffs ───────────────────────────────────────────────────────────────
  // Play does not resume until the puck is dropped, so a faceoff is emitted for every
  // stoppage and NEVER anywhere else. The dot is chosen by the rule, not by taste:
  // centre after a goal or to start a period, the offending/defending end after a
  // penalty or a frozen puck, the neutral zone for everything else. That means the
  // dot alone tells a reader what just happened, which is why it's worth simulating
  // rather than sprinkling "puck's down at the dot" at random.
  //
  // The draw is taken by the centres. A club that has lost its C to a stretcher takes
  // it with whoever is left — being short costs you the dot as well as the man.
  const centreman = (t) => live(t).find(s => s.pos === 'C') || live(t)[0] || null;
  let foAway = 0, foHome = 0;
  const endDot = (t) => `${t === away ? 'a' : 'h'}Z${rand() < 0.5 ? 'L' : 'R'}`;
  const neutralDot = (t) => `${t === away ? 'a' : 'h'}N${rand() < 0.5 ? 'L' : 'R'}`;
  function faceoff(dot, reason) {
    const a = centreman(away), h = centreman(home);
    if (!a || !h) return;
    // The short-handed side is worse on the draw — a real and rarely-modelled cost of
    // the box, and the reason a power play so often starts with possession.
    const aEdge = 0.5 + (live(away).length - live(home).length) * 0.06
      + (serving(home, clock) - serving(away, clock)) * 0.05;
    const awayWins = rand() < Math.max(0.15, Math.min(0.85, aEdge));
    if (awayWins) foAway++; else foHome++;
    push({
      type: 'faceoff', dot, reason: reason || '',
      winner: (awayWins ? a : h).name, loser: (awayWins ? h : a).name,
      winTeam: (awayWins ? away : home).name, loseTeam: (awayWins ? home : away).name,
      foAway, foHome, section: ordinal(period),
    });
  }

  // ── a period ───────────────────────────────────────────────────────────────
  function playPeriod(secs, sudden) {
    played += periodLen; periodLen = secs;
    clock = secs;
    if (v12) away.pulled = home.pulled = false;
    push({ type: 'period_start', section: ordinal(period), sudden: !!sudden,
      strength: strengthOf(away, home, clock) });
    faceoff('C', 'period');   // every period opens at centre ice. No exceptions.

    while (clock > 0 && !gameOver) {
      const gap = GAP_MIN + rand() * (GAP_MAX - GAP_MIN);
      clock -= gap;
      if (clock < 0) clock = 0;

      // trailing side pulls the goalie late in regulation
      if (!sudden && period === PERIODS && clock < PULL_WINDOW && clock > 0) {
        for (const [t, o] of [[away, home], [home, away]]) {
          const down = o.score - t.score;
          if (!t.pulled && down > 0 && down <= 2) {
            t.pulled = true;
            push({ type: 'pull', teamName: t.name, down, section: ordinal(period) });
          }
        }
      }

      const attackAway = rand() < (v11 ? attackShare() : 0.5);
      const att = attackAway ? away : home, def = attackAway ? home : away;
      if (!live(att).length || !live(def).length) break;

      // off-puck events first: they change strength before the chance resolves
      // Each of these is a WHISTLE, and a whistle is followed by a drop — at the dot
      // the rule sends it to. A penalty goes back to the offending team's end; a fight
      // and a scrum are dead-puck stoppages that restart from the neutral zone.
      {
        // Which club is on the hook is rolled first, then ITS discipline decides
        // whether the arm goes up — so an undisciplined club takes more penalties
        // rather than the league simply calling more of them.
        const pt = rand() < 0.5 ? att : def;
        if (rand() < PENALTY_CHANCE * rivalryPen / (pt.profile?.discipline || 1)) {
          // (from v9 the side without the puck gets the delayed call: see `delay`)
          if (v9 && pt === def) delay(def, clock);
          else if (penalise(pt, clock)) faceoff(endDot(pt), 'penalty');
        }
      }
      const ppLive = serving(away, clock) || serving(home, clock);
      const meanness = ((att.profile?.violence || 1) + (def.profile?.violence || 1)) / 2 * rivalryVio;
      // With the arm up (v9) play can't stop for anything else until the offenders touch the puck,
      // so the stoppages (a fight, a big hit, a scrum, a brawl, a body in overtime) wait their turn.
      const armUp = () => v9 && waiting.length > 0;
      if (!ppLive && !armUp() && rand() < FIGHT_CHANCE * meanness) { fight(att, def, clock); faceoff(neutralDot(def), 'fight'); }
      if (!armUp() && rand() < BOARDS_CHANCE * (att.profile?.violence || 1) * rivalryVio) bigHit(att, def, clock);
      if (!armUp() && rand() < SCRUM_CHANCE) { scrum(att, def); faceoff(neutralDot(def), 'scrum'); }
      if (v5) slash(att, def, clock, meanness);
      // v3: the line brawl, once a game at most, only between rivals and only when it
      // matters (a final, or one goal in it in the third). The roll is v3's own, so the
      // older versions never spend it.
      if (v3 && rivalry && !brawled && !ppLive && !armUp() && ((important && period >= 2) || (period >= PERIODS && Math.abs(away.score - home.score) <= 1))
        && rand() < BRAWL_CHANCE) { brawled = true; brawl(att, def, clock); faceoff('C', 'brawl'); }

      // sudden death can end on a body rather than a goal
      if (sudden && !armUp() && rand() < OT_FATAL) {
        const victim = anyone(def);
        if (victim) {
          victim.out = true; victim.dead = true; deadPlayer = victim.name;
          if (reprint) victim.slotsOut = reprintSlots(victim.name, beats.length);
          att.score += 1;
          push({ type: 'death', player: victim.name, teamName: def.name,
            winnerTeam: att.name, section: ordinal(period),
            ...(reprint ? { reprintSlots: victim.slotsOut } : {}),
            ...woundFor(victim.name, 0, true, beats.length) });
          gameOver = true;
          break;
        }
      }

      const strength = strengthOf(att, def, clock);
      // a delayed penalty: the side with the puck has its goalie off and an extra man on
      const delayed = armUp();
      const out = rollChance(strength, att, def, delayed ? DELAYED_GOAL_MULT : 1);
      const open = v12 && strength === 'en';   // nobody in the net, so the beat names no goalie
      const shooter = anyone(att), goalie = open ? '' : def.goalie;
      if (!shooter) { if (delayed) settleDelayed(clock, false, 'clear'); break; }
      const dly = delayed ? { delayed: true } : {};

      if (out.kind === 'goal') {
        att.score += 1; shooter.goals += 1;
        const mates = live(att).filter(s => s !== shooter);
        const assist = mates.length && rand() < (v7 ? 0.9 : 0.72) ? mates[Math.floor(rand() * mates.length)] : null;
        if (assist) assist.assists += 1;
        const hat = shooter.goals === 3;
        const goalNodes = synthPossession(Math.floor(rand() * 1e9), 'goal', attackAway ? 0 : 1, opts.version);
        const goalShot = rollShot(goalNodes);
        // The names the carrier indices count through, kept on the beat so the booth can call
        // the rush touch by touch and the rink can put the same names on the same sweaters.
        const goalNames = live(att).map(s => s.name);
        push({ type: 'goal', shooter: shooter.name, assist: assist ? assist.name : '', goalie,
          teamName: att.name, oppName: def.name, strength, hattrick: hat,
          shooterGoals: shooter.goals, section: ordinal(period),
          // How it was built. Read off the same keyframes the rink is about to animate.
          rush: describeRush(goalNodes, goalNames, rand), rushNames: goalNames,
          // WHAT HE HIT IT WITH, on the same beat as the outcome, so the call and the
          // animation are reading one fact rather than two that can disagree.
          shotType: goalShot.id, shotLabel: goalShot.label,
          possession: goalNodes, ...dly });
        if (hat) push({ type: 'hattrick', player: shooter.name, teamName: att.name, section: ordinal(period) });
        if (sudden) { waiting.length = 0; gameOver = true; break; }
        // the call the goal came on: a minor is wiped out, a major is served
        if (delayed) settleDelayed(clock, true, '');
        faceoff('C', 'goal');   // a goal is the ONLY thing that sends it back to centre
      } else {
        // The goalie either covers it (whistle → a draw in his own end) or it stays
        // live. This is what makes end-zone dots the commonest in the game.
        let frozen = (out.kind === 'save' || out.kind === 'glove') && rand() < FREEZE_ON_SAVE;
        // with the arm up, any save is the offending side's touch, and the whistle goes on it
        if (delayed && touchOf(out.kind) === 'goalie') frozen = true;
        const chanceNodes = synthPossession(Math.floor(rand() * 1e9), out.kind, attackAway ? 0 : 1, opts.version);
        const chanceShot = rollShot(chanceNodes, out.kind === 'breakaway');
        const chanceNames = live(att).map(s => s.name);
        push({ type: 'chance', kind: out.kind, shot: out.shot, shooter: shooter.name, goalie,
          teamName: att.name, oppName: def.name, strength, frozen, section: ordinal(period),
          rush: describeRush(chanceNodes, chanceNames, rand), rushNames: chanceNames,
          shotType: chanceShot.id, shotLabel: chanceShot.label,
          possession: chanceNodes, ...dly });
        // The offending side has the puck: whistle, the man (or men) to the box, and the draw
        // in their end. No rebound: the touch killed the play.
        if (delayed) { settleDelayed(clock, false, touchOf(out.kind)); faceoff(endDot(def), 'penalty'); }
        else if (frozen) faceoff(endDot(def), 'freeze');
        else if (v6 && REBOUND_AFTER.has(out.kind) && rand() < REBOUND_CHANCE) {
          // The second whack: somebody else on the same side, if there's anybody, and the
          // first shooter gets the assist when it goes in.
          const others = live(att).filter(s => s !== shooter);
          const second = others.length ? others[Math.floor(rand() * others.length)] : shooter;
          const table = open ? EMPTY_NET_REBOUND_TABLE : REBOUND_TABLE;
          const mult = (open ? (att.profile?.shooting ?? 1) : (att.profile?.shooting ?? 1) / (def.profile?.goaltending ?? 1))
            * (strength === 'pp' ? PP_GOAL_MULT : strength === 'sh' ? SH_GOAL_MULT : strength === 'en' ? EN_GOAL_MULT : 1);
          let total = 0;
          const ws = table.map(o => { const w = o.kind === 'goal' ? o.w * mult : o.w; total += w; return w; });
          let roll = rand() * total, rb = table[0];
          for (let i = 0; i < table.length; i++) { roll -= ws[i]; if (roll <= 0) { rb = table[i]; break; } }
          const rbNodes = synthRebound(Math.floor(rand() * 1e9), rb.kind, attackAway ? 0 : 1);
          const rbShot = rand() < 0.6 ? { id: 'backhand', label: 'backhand' } : { id: 'wrist', label: 'wrist shot' };
          const rbNames = live(att).map(s => s.name);
          if (rb.kind === 'goal') {
            att.score += 1; second.goals += 1;
            const assist = second !== shooter ? shooter : null;
            if (assist) assist.assists += 1;
            const hat = second.goals === 3;
            push({ type: 'goal', rebound: true, shooter: second.name, assist: assist ? assist.name : '', goalie,
              teamName: att.name, oppName: def.name, strength, hattrick: hat,
              shooterGoals: second.goals, section: ordinal(period),
              rush: '', rushNames: rbNames, shotType: rbShot.id, shotLabel: rbShot.label, possession: rbNodes });
            if (hat) push({ type: 'hattrick', player: second.name, teamName: att.name, section: ordinal(period) });
            if (sudden) { gameOver = true; break; }
            faceoff('C', 'goal');
          } else {
            const rbFrozen = (rb.kind === 'save' || rb.kind === 'pad') && rand() < FREEZE_ON_REBOUND;
            push({ type: 'chance', rebound: true, kind: rb.kind, shot: rb.shot, shooter: second.name, goalie,
              teamName: att.name, oppName: def.name, strength, frozen: rbFrozen, section: ordinal(period),
              rush: '', rushNames: rbNames, shotType: rbShot.id, shotLabel: rbShot.label, possession: rbNodes });
            if (rbFrozen) faceoff(endDot(def), 'freeze');
          }
        }
      }
    }

    if (!gameOver) push({ type: 'period_end', section: ordinal(period), sudden: !!sudden });
  }

  for (period = 1; period <= PERIODS && !gameOver; period++) playPeriod(PERIOD_SECS, false);
  period = PERIODS;

  // ── overtime: sudden death, then a shootout. NEVER a tie. ──────────────────
  if (away.score === home.score) {
    period = 4;
    playPeriod(OT_SECS, true);
  }
  if (away.score === home.score) {
    period = 4;
    push({ type: 'shootout_start', section: 'SO' });
    let a = 0, h = 0, round = 0;
    while (round < 3 || a === h) {
      round++;
      for (const [t, other] of [[away, home], [home, away]]) {
        const s = anyone(t); if (!s) continue;
        const scored = rand() < 0.33;
        if (scored) { if (t === away) a++; else h++; }
        push({ type: 'shootout', round, shooter: s.name, teamName: t.name,
          goalie: other.goalie, scored, soAway: a, soHome: h, section: 'SO' });
      }
      if (round >= 40) break;                     // paranoia, never reached
    }
    if (a > h) away.score += 1; else home.score += 1;
    push({ type: 'shootout_end', winner: a > h ? away.name : home.name, soAway: a, soHome: h, section: 'SO' });
  }

  const scorers = [...away.skaters, ...home.skaters]
    .filter(s => s.goals || s.assists)
    .map(s => ({ name: s.name, goals: s.goals, assists: s.assists }));
  push({ type: 'final', winner: away.score > home.score ? away.name : home.name, section: 'F' });

  return {
    away, home, awayScore: away.score, homeScore: home.score, beats,
    sections: period,
    // Did it go past sixty, and how was it settled? The league table pays a point for
    // an overtime loss, so this is a RESULT, not a detail — and only the sim can know
    // it (the score alone can't tell you a 3-2 was won in the shootout).
    rivalry,
    overtime: period > PERIODS,
    shootout: beats.some(b => b.type === 'shootout_end'),
    // Draws won, away/home. The one team stat this sim tracks that isn't on the
    // scoreboard, and the rink view's only honest "possession" number.
    faceoffs: { away: foAway, home: foHome },
    // what the season fold harvests
    scorers,
    // What the injury chain consumes: who went off, for how long, and for whom. Under v1
    // a death carries no duration and is for the season; under v2 it's the vat's time.
    casualties: [...away.skaters, ...home.skaters].filter(s => s.out)
      .map(s => ({ name: s.name, dead: !!s.dead, slotsOut: s.dead ? (s.slotsOut || Infinity) : (s.slotsOut || INJURY_SLOTS_MIN),
        team: away.skaters.includes(s) ? away.name : home.name })),
    // Who was dressed out of the reserve tonight, so the booth can name them.
    callups: [...away.dressed, ...home.dressed].filter(d => d.callup)
      .map(d => ({ name: d.name, replacing: d.replacing })),
    dead: deadPlayer,
  };
}

// ── the season ───────────────────────────────────────────────────────────────
// Hockey does not count wins and losses; it counts POINTS, and the whole shape of a
// hockey table comes from the one rule baseball has no equivalent for: losing in
// overtime still pays. Two for a win, one for going the distance and losing anyway.
// That single rule is why a hockey table reads differently from a baseball one, and
// it's why this is worth folding properly rather than reusing W-L.
//
// It also harvests the two things the sim produces that no other sport does: the
// scoring race, and the list of men the season has cost. Both are pure functions of
// the schedule like everything else here — nothing is stored per game.
export const SEASON = {
  finalName: 'Coldwater Cup',
  finalShort: 'CUP',
  // When the final starts on Cup day, in in-game minutes after midnight: 20:00.
  finalAt: 20 * 60,
  columns: ['W', 'L', 'OTL', 'PTS'],
  fold(table, game) {
    const { awayScore, homeScore } = game;
    if (awayScore === homeScore) return;                 // never happens: no ties in this league
    const ot = !!game.overtime;                          // decided past regulation
    const bump = (team, w, l, otl, gf, ga) => {
      const t = table.get(team) || { team, wins: 0, losses: 0, otl: 0, goals_for: 0, goals_against: 0, points: 0 };
      t.wins += w; t.losses += l; t.otl += otl; t.goals_for += gf; t.goals_against += ga;
      t.points += w * 2 + otl;                           // 2 for a win, 1 for losing past sixty
      table.set(team, t);
    };
    const awayWon = awayScore > homeScore;
    // The LOSER's result is the one overtime changes. A win is a win at any hour.
    bump(game.away.name, awayWon ? 1 : 0, (!awayWon && !ot) ? 1 : 0, (!awayWon && ot) ? 1 : 0, awayScore, homeScore);
    bump(game.home.name, awayWon ? 0 : 1, (awayWon && !ot) ? 1 : 0, (awayWon && ot) ? 1 : 0, homeScore, awayScore);
  },
  sort(rows) {
    const gd = (r) => (r.goals_for || 0) - (r.goals_against || 0);
    return rows.sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (b.wins !== a.wins) return b.wins - a.wins;      // regulation wins break a tie on points
      if (gd(b) !== gd(a)) return gd(b) - gd(a);
      return a.team.localeCompare(b.team);
    });
  },
  // The scoring race and the butcher's bill, accumulated across the season's games.
  // `acc` is opaque to the caller — only summariseExtras reads it back out.
  foldExtras(acc, game) {
    acc.scorers = acc.scorers || new Map();
    acc.casualties = acc.casualties || [];
    for (const s of game.scorers || []) {
      const r = acc.scorers.get(s.name) || { name: s.name, goals: 0, assists: 0, points: 0 };
      r.goals += s.goals || 0; r.assists += s.assists || 0; r.points = r.goals + r.assists;
      acc.scorers.set(s.name, r);
    }
    for (const c of game.casualties || []) acc.casualties.push({ ...c, teams: [game.away.name, game.home.name] });
    // EVERY MAN'S SEASON, for the rink's stat lines on a goal's replay and after a big save: a
    // skater's games, goals, assists and shots on goal; a goalie's games, shots and goals
    // against, and wins. A shot on goal is a goal or a shot the goalie stopped (not one blocked,
    // wide or off the post).
    acc.players = acc.players || new Map(); acc.goalies = acc.goalies || new Map();
    const winner = game.awayScore > game.homeScore ? game.away : game.home;
    for (const t of [game.away, game.home]) {
      for (const s of t.skaters || []) {
        if (s.out) continue;
        const r = acc.players.get(s.name) || { gp: 0, g: 0, a: 0, sog: 0 };
        r.gp += 1; r.g += s.goals || 0; r.a += s.assists || 0;
        acc.players.set(s.name, r);
      }
      if (t.goalie) {
        const r = acc.goalies.get(t.goalie) || { gp: 0, sa: 0, ga: 0, w: 0 };
        r.gp += 1; if (t === winner) r.w += 1;
        acc.goalies.set(t.goalie, r);
      }
    }
    for (const b of game.beats || []) {
      if (!(b.type === 'goal' || (b.type === 'chance' && ON_GOAL.has(b.kind)))) continue;
      const p = acc.players.get(b.shooter); if (p) p.sog += 1;
      const g = b.goalie ? acc.goalies.get(b.goalie) : null;
      if (g) { g.sa += 1; if (b.type === 'goal') g.ga += 1; }
    }
  },
  // A league man killed in the street (broadcast's street-death record) is a death in his
  // season's toll, booked at the slot the league loses him from.
  foldStreetDeath(acc, d) {
    acc.casualties = acc.casualties || [];
    acc.casualties.push({ name: d.name, dead: true, street: true });
  },
  summariseExtras(acc) {
    const scorers = [...(acc.scorers || new Map()).values()]
      .sort((a, b) => b.points - a.points || b.goals - a.goals || a.name.localeCompare(b.name))
      .slice(0, 10);
    const cas = acc.casualties || [];
    // Every man's season toll: how many times he was carried off and how many times he
    // died. sportsleague writes it to the season's row when the season closes, and adds
    // the closed seasons up for his career.
    const toll = {};
    for (const c of cas) {
      const t = toll[c.name] || (toll[c.name] = { hurt: 0, died: 0 });
      if (c.dead) t.died += 1; else t.hurt += 1;
    }
    return { scorers, injuries: cas.length, deaths: cas.filter(c => c.dead).length, toll,
      players: Object.fromEntries(acc.players || []), goalies: Object.fromEntries(acc.goalies || []) };
  },
};

export const HOCKEY = {
  id: 'hockey',
  brand: 'CLUSTER PUCK',
  finalIcon: '🏒',
  season: SEASON,
  // v2 reprints a dead man (reprintSlots); broadcast records the slot it plays from.
  // v3 plays fights by the fighters and the game's momentum (simFightV3); v4 fights harder;
  // v5 has open-ice cross-checks and slashes; v12 makes no saves in an empty net.
  simVersions: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  section: 'period',
  sectionPlural: 'periods',
  simGame,
  synthDetail: synthPossession,
  playDesc,
  // Where a keyframe is, as the booth says it (the narrator's {where} and {from}).
  rinkSpot,
  // A breakaway's rush, and the build-up said off any keyframes (the narrator's own).
  breakawayRush, describeRush,
  defaultNames: DEFAULT_NAMES,
  ordinal,
  // The presence of `narrate` is what tells assembleSportsGraph to hand this sport
  // the middle of the broadcast instead of running the baseball body. Baseball has
  // no `narrate` and takes the original path untouched.
  narrate,
  // Holds by line length, and the cue times the rink syncs to.
  paceCalls, paceClock,
  // which chances were shots on goal (the narrator's stat lines count them)
  onGoal: ON_GOAL,
  // The stamp a client checks its club identities against.
  clubsRevOf,
};

export default HOCKEY;
