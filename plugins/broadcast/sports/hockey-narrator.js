/**
 * CPhL play-by-play — turns the hockey sim's beats into spoken broadcast lines.
 *
 * WHY THIS IS A SEPARATE FILE FROM THE BASEBALL NARRATOR. Deadball's narrator is
 * built around a half-inning: three outs, a bases state, a batter, a line score.
 * None of that exists here. Hockey's unit is a running clock with live strength
 * state, and the interesting beats (a man in the box, a man on a stretcher, a man
 * dead in overtime) are OFF-PUCK — they happen between chances and change how every
 * chance after them reads. Reskinning innings into periods would have produced
 * baseball on ice. So `assembleSportsGraph` keeps the sport-agnostic scaffolding —
 * the node chain, the pacing, the graph — and hands the middle to whichever sport
 * module exports `narrate`. Baseball has no `narrate` and its body is untouched.
 *
 * EVERY PLAY IS CALLED, IN SHORT LINES. The sim emits ~300 beats a game. Every shot,
 * draw, hit, fight and casualty reaches the air, mostly as lines under eight words that
 * follow the play as the rink shows it (`call()` below), so a screen reader keeps up and a
 * text-only viewer gets the whole game. The longer pool lines ride along as colour. Lines
 * hold for as long as they take to read (sports/hockey-pacing.js), and a line tagged `opt`
 * is the first to go when a short slot can't fit them all.
 *
 * Nothing is invented here that the sim didn't emit — the narrator never decides
 * anything, it only chooses which of the sim's facts get said out loud.
 *
 * TEXT PARITY. Every pool in data/scripts/hockey.bsm is reachable from this file,
 * and every beat type the sim can emit has a branch. A text-only viewer gets the
 * penalties, the casualties and the pulled goalie, not just the goals.
 */
import { cap } from '../../../server/engine/util.js';

// Every club's goal horn is its own: the Gardens sounds the scoring side's. The soundset
// already varies a preset from a seed, so a stable hash of the club name is the whole
// feature — no per-club audio, no authoring, and a club's horn sounds the same forever.
function hornSeedFor(name) {
  let x = 0x9e3779b9 >>> 0;
  for (let i = 0; i < String(name).length; i++) x = (Math.imul(x ^ String(name).charCodeAt(i), 16777619) >>> 0);
  return x >>> 0;
}
// A club's chatter key — the first word of its name, lowercased. `chatter.ashway`
// falls back to the general `chatter` pool, so authoring a club's colour is optional and
// a club with nothing written for it behaves exactly as before.
// How many times, in words, for the vat's lines ({times}, {careerTimes}).
const timesWord = (n) => ['no times', 'once', 'twice', 'three times', 'four times', 'five times', 'six times'][n] || `${n} times`;
const clubKey = (name) =>`chatter.${String(name || '').trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '')}`;

// A stable hash of a string, for the colour man's own stream.
const sportsHashStr = (str) => { let h = 2166136261; for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

// Chances that are always worth a line: they're the near-misses a period is
// remembered for.
const LOUD_CHANCE = new Set(['post', 'breakaway']);
// Chances that end with the puck loose on the ice rather than held or in the net.
const LOOSE_AFTER = new Set(['save', 'pad', 'blocked', 'wide', 'post', 'breakaway']);

// ── how hard a line is sold ───────────────────────────────────────────────────
// Every line carries `excite`, from -1 (grave: a death, the injury list) through 0 (the
// narrator's own voice) to 1 (a goal), and the voice (AudioEngine.speak) turns it into
// register, range, effort and pace. It comes off the pool the line was picked from, which
// says what kind of moment it is far better than the words do: most calls are deadpan in
// print ("Red light."), and it's the delivery that sells them. A real call builds with
// the play: calm through the neutral zone, quicker on the entry, up on the shot, all the
// way up on the goal, and down, slow and low, for a man who doesn't get up. A key not
// listed falls back to its parent ('pbp.shot.slap' → 'pbp.shot'); an unknown one is 0.
const EXCITE = {
  // the goal, and what it sets off (the credit, `goal`, comes after the replay, so it's said
  // well down from the call)
  'pbp.goal': 1, 'goal': 0.6, 'hattrick': 0.9, 'pbp.goal.lamp': 0.75, 'pbp.goal.celebrate': 0.6, 'pbp.goal.mob': 0.6, 'pbp.goal.slump': 0.15,
  'shootout.winner': 1, 'shootout.score': 0.95, 'shootout.miss': 0.5, 'shootout.intro': 0.45,
  'pbp.breakaway': 0.8, 'pbp.out.breakaway': 0.65, 'pbp.after.breakaway': 0.45, 'shot.breakaway': 0.55,
  // the build: a rush quickens as it gets to the net
  'pbp.breakout': 0.3, 'pbp.retrieve': 0.25, 'pbp.pass': 0.35, 'pbp.won': 0.35, 'pbp.battle': 0.35, 'pbp.cycle': 0.3,
  'pbp.forecheck': 0.35, 'pbp.takeaway': 0.5,
  'pbp.dump': 0.3, 'pbp.chase': 0.3, 'pbp.entry': 0.4, 'pbp.deke': 0.55, 'pbp.shot': 0.6, 'pbp.rebound': 0.55,
  'pbp.pass.stretch': 0.45, 'pbp.pass.saucer': 0.4, 'pbp.pass.give': 0.4, 'pbp.pass.slot': 0.5, 'pbp.pass.drop': 0.35, 'pbp.shot.onetimer': 0.7, 'pbp.shot.tip': 0.65,
  'pbp.pressure': 0.7, 'pbp.pressure.relief': 0.35,
  'pbp.out': 0.5, 'pbp.out.post': 0.75, 'pbp.out.wide': 0.35, 'pbp.after': 0.35, 'pbp.after.post': 0.5, 'pbp.freeze': 0.2,
  'shot': 0.25, 'shot.post': 0.4, 'pbp.replay': 0.35,
  // the draw
  'pbp.faceoff': 0.2, 'pbp.faceoff.drop': 0.25, 'faceoff': 0.15,
  // contact
  'pbp.hit': 0.55, 'pbp.hit.shatter': 0.85, 'pbp.hit.down': 0.3, 'pbp.hit.up': 0.1, 'boards': 0.5,
  'pbp.slash': 0.45, 'slash.hands': 0.4, 'slash.wrists': 0.4, 'slash.legs': 0.4, 'slash.stick': 0.4, 'pbp.slash.missed': 0.3,
  'pbp.fight': 0.6, 'pbp.fight.drop': 0.7, 'pbp.fight.box': 0.2, 'pbp.punch.land': 0.7, 'pbp.punch.big': 0.9, 'pbp.punch.miss': 0.45,
  'fight.knockdown': 0.75, 'fight.jersey': 0.6, 'fight.linesmen': 0.4, 'fight.result': 0.3, 'penalty.fight': 0.35,
  'fight.draw': 0.4, 'fight.wound': 0.55, 'pbp.fight.tug': 0.45,
  'brawl': 0.95, 'pbp.brawl.drop': 0.9, 'pbp.brawl.pair': 0.75, 'pbp.brawl.goalies': 1, 'brawl.goalies': 0.9, 'brawl.result': 0.4,
  'pbp.scrum': 0.45, 'pbp.scrum.whistle': 0.2, 'scrum': 0.4, 'pbp.pull': 0.5, 'pull': 0.45,
  'penalty': 0.2, 'powerplay': 0.3,
  // the frame of the night
  'intro': 0.25, 'rivalry.intro': 0.35, 'cup.intro': 0.4, 'matchup': 0.15, 'rivalry.matchup': 0.2, 'cup.matchup': 0.2,
  'section.first': 0.3, 'section.start': 0.3, 'ot.intro': 0.55, 'section.end': 0.1, 'score.update': 0.1,
  'pbp.period.first': 0.15, 'pbp.period.out': 0.15, 'pbp.period.go': 0.3,
  'final': 0.2, 'cup.final': 0.5, 'outro': 0.05, 'cup.outro': 0.15,
  'chatter': 0, 'intermission': 0, 'pbp.zamboni': -0.1,
  // the cost
  'injury': -0.25, 'injury.report': -0.3, 'injury.wound': -0.3, 'injury.sever': -0.2, 'pbp.injury': -0.35, 'intermission.casualties': -0.3,
  'death': -0.7, 'death.wound': -0.6, 'pbp.death': -0.8,
  'death.vat': -0.4, 'vat': -0.1,
};
// How the run of play moves `heat` (see `surge` in narrate). `lift` is what a full
// push adds to a sold line; `tau` is game-clock seconds to cool by 1/e.
export const MOMENTUM = { lift: 0.3, tau: 35, shot: 0.18, chance: 0.1, loud: 0.15, hit: 0.2, turn: 0.45, whistle: 0.55 };
// `heat` is the night's and the play's: overtime, a Cup final and a run of pressure
// lift the play, never the grief.
export function exciteOf(key, heat = 0) {
  let k = String(key || '');
  while (k && !(k in EXCITE)) k = k.includes('.') ? k.slice(0, k.lastIndexOf('.')) : '';
  const x = k ? EXCITE[k] : 0;
  return Math.round(Math.max(-1, Math.min(1, x > 0 ? x + heat : x)) * 100) / 100;
}

// The saves the rink puts a goalie's stat line up for: the ones a viewer would want to know
// who made.
const BIG_SAVES = new Set(['glove', 'pad', 'breakaway']);

export function narrate(ctx) {
  const {
    script, game, gs, ws, announcer,
    nrng, abbr, recordOf,
  } = ctx;
  // Every pick names the pool it came from, and every line said after it is sold the way
  // that pool's moment is (EXCITE above). A line is always said straight after its pick.
  let lastKey = '', heat = 0;
  // ...and never the same line from a pool twice running: a booth that says "saucers one
  // over" on two passes in a row sounds like a tape. One re-pick, so it's rare, not banned.
  const lastLine = new Map();
  const pick = (...keys) => {
    lastKey = String(keys[0] || '');
    let line = ctx.pick(...keys);
    if (line && lastLine.get(lastKey) === line) line = ctx.pick(...keys);
    lastLine.set(lastKey, line);
    return line;
  };
  // Every picture of the rink gets `sync`, from the game's seed and the beat's number: each
  // viewer's rink reseeds its dice with it, so two people watching see the same hockey
  // after each beat (rink/sim.js W.reseed). Hashed off its own key, so no line moves.
  let beatN = 0;
  // Muted while the booth's segment stands in for the intermission read-back: its lines are still
  // picked, so the seeded streams draw as they would have and no later line of the call moves.
  let mute = false;
  const say = (line, tok, sb, fx, gd, meta) => {
    if (mute) return;
    // (stamped on the payload itself, not a copy: a beat's case sets more on it after it's said)
    if (gd && gd.sport === 'hockey') gd.sync = sportsHashStr(`${gs?.seed ?? ''}|rink|${++beatN}`) >>> 0;
    const excite = exciteOf(lastKey, heat);
    return ctx.say(line, tok, sb, fx, gd, excite ? { ...(meta || {}), excite } : meta);
  };
  const pools = ctx.pools || {};
  const { away, home, awayScore, homeScore, beats } = game;

  // ── the colour man ────────────────────────────────────────────────────────
  // The play-by-play man calls the game; the colour man (`@analyst`) says what it meant,
  // after the moments worth a word: a goal, a fight, a man carried off or killed, a big
  // save, a penalty, the intermission, the matchup and the final. His lines go out as
  // "Name says, ..." so a TV tags him and the voice seeds off his name. A line split by "||"
  // is an exchange, his turn first and the play-by-play man's after, alternating. Every one
  // is `opt: 'colour'`, so a short slot loses him before it loses the call. He draws from
  // his own stream, so adding or editing his lines moves no line of the call.
  const analyst = String(ctx.analyst || '').trim();
  const firstOf = (n) => String(n || '').trim().split(/\s+/)[0];
  const boothTok = { pbpFirst: firstOf(announcer), colourFirst: firstOf(analyst) };
  let cr = (sportsHashStr(`${gs?.seed ?? ''}|colour`) || 1) >>> 0;
  const crand = () => { cr = (cr + 0x6D2B79F5) | 0; let x = Math.imul(cr ^ (cr >>> 15), 1 | cr); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const colourSaid = new Set();
  let colourLines = 0;
  const colour = (keys, t, extra, sb, chance = 1) => {
    if (!analyst || crand() >= chance) return false;
    const key = (Array.isArray(keys) ? keys : [keys]).find((k) => (pools[k] || []).some((l) => !colourSaid.has(l)));
    if (!key) return false;
    const fresh = pools[key].filter((l) => !colourSaid.has(l)), line = fresh[Math.floor(crand() * fresh.length)];
    colourSaid.add(line);
    ctx.heard?.(key);   // which pool he spoke from, for a caller counting them (regress)
    lastKey = 'colour';
    const turns = String(line).split('||').map((s) => { const k = { ...t, ...boothTok, ...(extra || {}) }; return cap(s.trim().replace(/\{(\w+)\}/g, (m, w) => (w in k ? String(k[w] ?? '') : m))); }).filter(Boolean);
    turns.forEach((s, i) => { say(i % 2 === 0 ? `${analyst} says, "${s.replace(/"/g, "'")}"` : s, {}, sb, null, null, { opt: 'colour' }); colourLines++; });
    return true;
  };
  const awayAbbr = abbr(away.name), homeAbbr = abbr(home.name);
  const leader = () => (homeScore === awayScore ? '' : (homeScore > awayScore ? home.name : away.name));

  // ── the score bug ─────────────────────────────────────────────────────────
  // Same overlay as baseball's, minus the diamond: teams, scores, a free-text
  // status line ("2nd 07:12"), plus the one thing hockey has that baseball
  // doesn't — live strength, so the bug can show PP/SH/EN while it's true.
  // See docs/bsm-format.md#score-bug-overlay.
  // Running shots on goal, for the bug. Hockey's second number: a 1-0 game is a
  // different game at 9 shots than at 40, and the bug is where a viewer checks.
  let sogAway = 0, sogHome = 0;
  // A rivalry night is flagged on EVERY bug and payload, not just the pre-game — a
  // viewer who tunes in during the second period should be able to tell why these two
  // have taken nine penalties, and the sim really did make it a nastier game.
  const rivalry = !!game.rivalry;
  // HOW FULL THE BARN IS: `gate`, the share of the seats sold, on every payload as `rivalry`
  // is, for the rink's crowd. A Cup final sells out. Otherwise it's how good the two clubs are
  // (their places in the table, the middle when there's no table yet), a grudge match on top,
  // and the night's own luck off the game's seed, so every viewer sees the same house.
  const gate = (() => {
    if (ws) return 1;
    const table = Array.isArray(ctx.standings) ? ctx.standings : [], n = table.length;
    const place = (t) => { const i = table.findIndex((r) => (r.team ?? r.name) === t); return i < 0 ? null : i; };
    const pa = place(game.away.name), ph = place(game.home.name);
    const good = n > 1 && pa != null && ph != null ? 1 - (pa + ph) / 2 / (n - 1) : 0.5;
    const luck = ((Number(gs?.seed) >>> 0) % 1000) / 1000 - 0.5;
    return Math.round(Math.min(0.97, Math.max(0.3, 0.42 + 0.38 * good + (rivalry ? 0.15 : 0) + 0.1 * luck)) * 100) / 100;
  })();
  // The club identities' revision rides on every bug and payload; a client that hasn't
  // got this one asks for the set once (tv_clubs) and draws crests and kits from it.
  const clubsRev = ctx.sport?.clubsRevOf?.(script?.clubs) || '';
  // THE MANPOWER, from the box the beat carries (sim v8 on): who has the extra man, how many a
  // side, and the game seconds until that changes (the first man out of either box). A beat's
  // `strength` is the ATTACKING side's, so it flips PP to SH with the puck; this names a club.
  // `team` is 'away' or 'home', or '' when both boxes are level (four on four).
  const ppOf = (b) => {
    const box = b?.box;
    if (!box || b.type === 'intermission') return null;
    const a = 5 - (box.away?.length || 0), h = 5 - (box.home?.length || 0);
    const left = Math.min(...[...(box.away || []), ...(box.home || [])].map((p) => p.left));
    if (!Number.isFinite(left) || left <= 0) return null;
    const team = a > h ? 'away' : h > a ? 'home' : '';
    // and who is in each box, with the seconds each has left, for the broadcast's penalty box graphic
    const men = (side) => (box[side] || []).map((p) => ({ name: p.name, left: p.left }));
    return { team, abbr: team === 'away' ? awayAbbr : team === 'home' ? homeAbbr : '', away: a, home: h, left, box: { away: men('away'), home: men('home') } };
  };
  const bug = (status, aScore, hScore, strength, pp, delayed) => ({
    sport: 'hockey',
    ...(clubsRev ? { clubsRev } : {}),
    away: away.name, home: home.name, awayAbbr, homeAbbr,
    awayScore: aScore ?? 0, homeScore: hScore ?? 0, status,
    shotsAway: sogAway, shotsHome: sogHome,
    ...(rivalry ? { rivalry: true } : {}),
    ...(strength && strength !== 'even' ? { strength } : {}),
    ...(pp ? { pp } : {}),
    ...(delayed ? { delayed } : {}),
  });
  const beatBug = (b) => bug(
    `${b.section || ''}${b.clockStr ? ` ${b.clockStr}` : ''}`.trim() || 'LIVE',
    b.awayScore, b.homeScore, b.strength, ppOf(b),
    // (sim v9) the side the delayed call is on: the `delayed` beat's own team, or on a play made
    // with the arm up, the side without the puck
    b.type === 'delayed' ? abbr(b.teamName || '') : b.delayed && b.type === 'chance' ? abbr(b.oppName || '') : '',
  );
  // A goal's beat carries the score after the goal. Everything shown before the puck goes
  // in (the rush, the shot, the rink's header) wears the score before it, or the bug calls
  // the goal early.
  const scoreBefore = (b) => ({
    away: (b.awayScore ?? 0) - (b.type === 'goal' && b.teamName === away.name ? 1 : 0),
    home: (b.homeScore ?? 0) - (b.type === 'goal' && b.teamName === home.name ? 1 : 0),
  });

  // ── tokens ────────────────────────────────────────────────────────────────
  // One flat bag per beat. Everything any pool in hockey.bsm references is here
  // whether or not this particular beat has it, because a pool line is chosen at
  // random and an unfilled {token} on air reads as a bug. Missing values fill
  // empty, never as the literal brace.
  const tok = (b) => ({
    announcer, away: away.name, home: home.name,
    awayScore: b.awayScore ?? 0, homeScore: b.homeScore ?? 0,
    leader: (b.homeScore === b.awayScore) ? '' : (b.homeScore > b.awayScore ? home.name : away.name),
    lead: Math.abs((b.homeScore ?? 0) - (b.awayScore ?? 0)),
    section: b.section || '', sectionOrd: b.section || '',
    clock: b.clockStr || '',
    team: b.teamName || b.hitterTeam || b.winnerTeam || b.winTeam || '',
    // Faceoff. `zone` is the dot said out loud the way a booth says it — the END it's
    // in, named by the team defending it, because "the away end" is what a listener
    // can picture and "aZL" is not.
    winTeam: b.winTeam || '', loseTeam: b.loseTeam || '',
    zone: b.dot === 'C' ? 'centre ice'
      : b.dot ? `${(b.dot[0] === 'a' ? away.name : home.name)}${/Z/.test(b.dot) ? ' end' : ' side of the red line'}`
      : '',
    foAway: b.foAway ?? 0, foHome: b.foHome ?? 0,
    rivalry: rivalry ? 'rivalry' : '',
    teamName: b.teamName || '',
    opp: b.oppName || '',
    shooter: b.shooter || b.player || '',
    goalie: b.goalie || '',
    assist: b.assist || '',
    // How the chance was built, read off the same keyframes the rink animates — so a
    // pool line can put the rush in front of the outcome and the booth stops describing
    // only the last half-second of a ten-second play. Empty on beats with no possession.
    rush: b.rush || '',
    // What he hit it with — so a pool line can say "slapshot" on the beat the rink is
    // drawing a slapshot on.
    shotType: b.shotType || '', shotLabel: b.shotLabel || '',
    player: b.player || b.shooter || '',
    strength: b.strength || '',
    infraction: b.infraction || '', penaltyMin: b.penaltyMin ?? '',
    // a delayed penalty (sim v9): the club playing on with the extra man
    benefit: b.benefit || '',
    fighters: Array.isArray(b.fighters) ? b.fighters.join(' and ') : '',
    winner: b.winner || '', loser: b.loser || '',
    winnerTeam: b.winnerTeam || '', loserTeam: b.loserTeam || '',
    hitter: b.hitter || '', victim: b.victim || '',
    remaining: b.remaining ?? '', down: b.down ?? '',
    soAway: b.soAway ?? 0, soHome: b.soHome ?? 0,
    // What the injury was. A noun phrase on an injury ("a broken jaw", "his left arm"),
    // a whole sentence on a death.
    wound: b.wound || '',
    // The call's own: who the puck went to, who threw the punch and what it was. Filled
    // per line by `call()`; empty here so a pool line never airs a bare brace.
    to: '', thrower: '', punch: '',
  });

  // ── the Gameday payload ───────────────────────────────────────────────────
  // The hockey analogue of baseball's per-at-bat card: the same structured facts
  // the announcer is narrating, plus the sim's own possession keyframes so the
  // rink view and the words can never disagree. Cosmetic — the outcome is already
  // fixed by the time this is built.
  const mod = ctx.sport;
  // A hit that puts a man out of the game is followed by its injury beat. The picture of
  // the hit has to know that, or he gets up off the boards and goes back down ten seconds
  // later, so the boards payload carries the injury's facts forward. The sim decided both
  // before the broadcast began; this only lets the rink show them in one piece.
  const injuryAfter = (b, idx) => {
    const n = beats[idx];
    return b.type === 'boards' && n && n.type === 'injury' && n.player === b.victim ? n : null;
  };
  // and a fight that sends a man to the room, so the rink knows how long for (a long one is
  // run back in X-ray when he goes down)
  const fightInjury = (b, idx) => {
    const n = beats[idx];
    return b.type === 'fight' && n && n.type === 'injury' && n.fromFight && n.player === b.loser ? n : null;
  };
  // The draw that follows a beat, when one does: a goal, a frozen puck, a fight, a scrum, a
  // man carried off and a penalty each stop play, and the sim's next beat is the faceoff on
  // the dot the rule sends it to. The rink sends everybody there while the booth is still
  // talking about the whistle, so the draw goes down when its line airs. '' when play goes on.
  const nextDot = (idx) => {
    for (let k = idx; k < beats.length; k++) {
      const n = beats[k];
      if (n.type === 'faceoff') return n.dot || '';
      if (n.type !== 'hattrick') return '';
    }
    return '';
  };
  // THE STAT LINES the rink puts up on a goal's replay and after a big save: the man's season
  // before tonight (ctx.season, the standings fold's summariseExtras) and what he's done so far
  // tonight, counted off the beats up to this one. A man the fold hasn't seen yet (the first
  // night, a call-up) has a season of nothing.
  const season = ctx.season || {}, onGoal = ctx.sport.onGoal;
  const tonight = { g: new Map(), a: new Map(), sog: new Map(), sa: new Map(), sv: new Map() };
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  const linesAt = [];
  // THE SPOTLIGHT: at a draw, now and then, the rink cuts to one man close at ice level and the
  // booth says a word about him, his stat line up. Who's worth it at that beat: tonight's scorer,
  // the man behind a big hit, a goalie having a night. Worked out here with the counts as they
  // stood, so the card says what the man had done by then.
  const spotAt = [], hits = new Map(), spotGoalie = new Map(), goalieTens = new Map();
  let lastGoal = null, lastHit = null, lastSpot = -99;
  const spotFor = (i) => {
    if (i - lastSpot < 14) return null;
    const c = [];
    if (lastGoal && i - lastGoal.i <= 3) c.push({ kind: 'scorer', line: skaterLine(lastGoal.name, lastGoal.team) });
    if (lastHit && i - lastHit.i <= 3) c.push({ kind: 'hitter', line: { ...skaterLine(lastHit.name, lastHit.team), tonightHits: hits.get(lastHit.name) || 1 } });
    // (a goalie once at each ten saves he passes)
    for (const [team, name] of spotGoalie) {
      const tens = Math.floor((tonight.sv.get(name) || 0) / 10);
      if (tens > (goalieTens.get(name) || 0)) c.push({ kind: 'goalie', line: goalieLine(name, team), tens });
    }
    if (!c.length) return null;
    lastSpot = i;
    const s = c[sportsHashStr(`${gs?.seed ?? ''}|spot|${i}`) % c.length];
    if (s.kind === 'goalie') goalieTens.set(s.line.name, s.tens);
    return s;
  };
  for (const b of beats) {
    if (b.type === 'goal') { bump(tonight.g, b.shooter); if (b.assist) bump(tonight.a, b.assist); bump(tonight.sog, b.shooter); if (b.goalie) bump(tonight.sa, b.goalie); }
    else if (b.type === 'chance' && onGoal.has(b.kind)) { bump(tonight.sog, b.shooter); if (b.goalie) { bump(tonight.sa, b.goalie); bump(tonight.sv, b.goalie); } }
    linesAt.push(b.type === 'goal' ? { scorerLine: skaterLine(b.shooter, b.teamName) }
      : b.type === 'chance' && BIG_SAVES.has(b.kind) && b.goalie ? { goalieLine: goalieLine(b.goalie, b.oppName) } : null);
    const i = linesAt.length - 1;
    if ((b.type === 'goal' || b.type === 'chance') && b.goalie && b.oppName) spotGoalie.set(b.oppName, b.goalie);
    if (b.type === 'goal' && b.shooter) lastGoal = { i, name: b.shooter, team: b.teamName };
    if (b.type === 'boards' && b.hitter) { bump(hits, b.hitter); lastHit = { i, name: b.hitter, team: b.hitterTeam }; }
    spotAt.push(b.type === 'faceoff' && b.reason !== 'period' ? spotFor(i) : null);
  }
  // What the booth says over the close-up. Short, and about the man.
  const SPOT_LINES = {
    scorer: [
      "There's {name}. {g} on the season now.",
      '{name}, with {pts} this year.',
    ],
    // (a man with two or more tonight)
    hot: [
      '{name} has the hot hand tonight.',
      'That makes {tg} tonight for {name}.',
    ],
    hitter: [
      "That's {name}, who put him into the boards.",
      '{name}. Nobody wants to be on the wall with him.',
      "{name} is out here looking for the next one.",
    ],
    goalie: [
      "{name} has stopped {sv} of {sa} tonight.",
      "{name} is keeping them in this one.",
      "They can't get one by {name}.",
    ],
  };
  const spotLine = (s, i) => {
    const L = s.line, pool = SPOT_LINES[s.kind === 'scorer' && L.tonightG >= 2 ? 'hot' : s.kind] || [];
    const raw = pool[sportsHashStr(`${gs?.seed ?? ''}|spotline|${i}`) % Math.max(1, pool.length)] || '';
    return raw.replace(/\{(\w+)\}/g, (m, k) => String({ name: surnameOf(L.name), tg: L.tonightG, g: L.g, pts: `${L.pts} point${L.pts === 1 ? '' : 's'}`, sv: L.tonightSv, sa: L.tonightSa }[k] ?? m));
  };
  function skaterLine(name, team) {
    const s = (season.players || {})[name] || { gp: 0, g: 0, a: 0, sog: 0 };
    const g = s.g + (tonight.g.get(name) || 0), a = s.a + (tonight.a.get(name) || 0), sog = s.sog + (tonight.sog.get(name) || 0);
    return { name, team, gp: s.gp + 1, g, a, pts: g + a, sog, tonightG: tonight.g.get(name) || 0 };
  }
  function goalieLine(name, team) {
    const s = (season.goalies || {})[name] || { gp: 0, sa: 0, ga: 0, w: 0 };
    return { name, team, gp: s.gp, sa: s.sa, ga: s.ga, w: s.w, tonightSv: tonight.sv.get(name) || 0, tonightSa: tonight.sa.get(name) || 0 };
  }
  const payloadOf = (b, idx) => ({
    ...(linesAt[idx - 1] || {}),
    sport: 'hockey',
    shooter: b.shooter || b.player || '', goalie: b.goalie || '',
    assist: b.assist || '',
    // The rush, in words, on the same payload as the keyframes it was read from — so
    // the rink can print the build-up while it is animating that exact build-up.
    rush: b.rush || '',
    // And WHAT HE HIT IT WITH, on the same payload again: the rink plays the wind-up the
    // sim named, so a call of "slapshot" is a slapshot on screen. One fact, two outputs.
    shotType: b.shotType || '', shotLabel: b.shotLabel || '',
    attackingTeam: b.teamName || '', defendingTeam: b.oppName || '',
    attackingAbbr: abbr(b.teamName || ''), defendingAbbr: abbr(b.oppName || ''),
    // The scoreboard is away/home and never attacking/defending — those flip beat to
    // beat, and a header that flipped with them would look like the score had swapped.
    awayTeam: away.name, homeTeam: home.name,
    awayAbbr, homeAbbr,
    // Club colours, so the rink dresses the two sides even before the club identities
    // (kits, crests) have arrived; `clubsRev` says which identities to dress them in.
    clubsRev,
    awayColours: away.profile?.colours || null,
    homeColours: home.profile?.colours || null,
    rivalry, gate,
    // the Cup final: the Zamboni comes out in its driver's livery (rink/livery.js), and centre
    // ice is the Cup's, lettered with which inaugural Cup this is (rink/centre-ice.js)
    ...(ws ? { cup: true, ...(ctx.finalNo ? { cupNo: ctx.finalNo } : {}) } : {}),
    // A seed for the club's own goal horn — every barn's horn should sound like that
    // barn's horn, and the soundset already varies a preset from a seed.
    hornSeed: hornSeedFor(b.teamName || away.name),
    attackingColours: (b.teamName === home.name ? home : away).profile?.colours || null,
    defendingColours: (b.teamName === home.name ? away : home).profile?.colours || null,
    section: b.section || '', clock: b.clockStr || '', clockSecs: b.clock ?? 0, period: b.period ?? 0,
    kind: b.kind || b.type, type: b.type, strength: b.strength || 'even',
    // the power play by club, and how long it has to run at this beat's clock (ppOf)
    ...(ppOf(b) ? { pp: ppOf(b) } : {}),
    awayScore: b.awayScore ?? 0, homeScore: b.homeScore ?? 0,
    ...(b.type === 'goal' ? { scoreBefore: scoreBefore(b) } : {}),
    desc: mod.playDesc(b),
    // Only a shot has a rush behind it. A faceoff or a fight carrying fabricated
    // possession keyframes would have the rink view animate a zone entry that never
    // happened — the view reads `possession` as the truth, so it has to be absent
    // when there wasn't one.
    possession: b.possession || null,
    // The names the carrier indices count through, so the rink puts on each sweater the
    // name the booth just said.
    rushNames: Array.isArray(b.rushNames) ? b.rushNames.slice() : null,
    frozen: !!b.frozen,
    nextDot: nextDot(idx),
    // The sim's next play is the putback off this save: the rink keeps the puck loose in front
    // until it comes, rather than letting the between-plays game clear it up the ice and the
    // putback start from the neutral zone, its shot seconds after its save was called.
    reboundNext: b.type === 'chance' && !b.frozen && !!beats[idx]?.rebound,
    // Faceoff facts, so the view can put the right two men on the right dot. `winnerSide`
    // is which of the two on-ice sides won it, in the view's own att/def frame.
    dot: b.dot || '', reason: b.reason || '',
    winner: b.winner || '', loser: b.loser || '',
    winTeam: b.winTeam || '', loseTeam: b.loseTeam || '',
    winnerTeam: b.winnerTeam || '', loserTeam: b.loserTeam || '',
    // Which of the two on-ice sides won it, in the view's own att/def frame. A fight's
    // exchange names its thrower by NAME, so the view needs to know which end of the
    // rink that name is standing at, and only the server knows whose team he's on.
    winnerSide: b.type === 'faceoff' ? (b.winTeam === away.name ? 'att' : 'def')
      : b.type === 'fight' ? (b.winnerTeam === away.name ? 'att' : 'def') : '',
    fighters: Array.isArray(b.fighters) ? b.fighters.slice() : null,
    exchange: b.exchange || null,
    // ── the violence ────────────────────────────────────────────────────────
    // A hit, an injury, a death and a scrum are beats the announcer has always
    // called and the ice has never shown, which made the rink a highlight reel of
    // the polite half of the sport. They ride the same payload as everything else;
    // what they need beyond it is WHO and, for a hit, WHICH SIDE ate it — a body
    // going into the boards is only legible if it's the right body.
    hitter: b.hitter || '', victim: b.victim || b.player || '',
    hitterTeam: b.hitterTeam || '', victimTeam: b.victimTeam || b.teamName || '',
    // In the view's own att/def frame, so the client never has to know club names.
    victimSide: (b.victimTeam || b.teamName) ? ((b.victimTeam || b.teamName) === away.name ? 'att' : 'def') : '',
    hitterSide: b.hitterTeam ? (b.hitterTeam === away.name ? 'att' : 'def') : '',
    slotsOut: b.slotsOut || injuryAfter(b, idx)?.slotsOut || fightInjury(b, idx)?.slotsOut || 0,
    // How the hit landed, and on an injury or a death what it did. `injured` on a hit
    // means he stays down; the wound fields then belong to the injury that follows.
    hitStyle: b.hitStyle || '',
    // a slash: where it landed, and whether the referee saw it (the rink raises his arm)
    slashAt: b.slashAt || '', caught: !!b.caught,
    // a penalty and a delayed call: who, what for and for how long, the club he plays for, and
    // (sim v9) whether the whistle waited for his side to touch the puck, or a goal wiped it out
    ...(b.type === 'penalty' || b.type === 'delayed' ? {
      player: b.player || '', infraction: b.infraction || '', penaltyMin: b.penaltyMin ?? 2, penaltyTeam: b.teamName || '',
      penaltySide: b.teamName === away.name ? 'away' : 'home', delayed: !!b.delayed || b.type === 'delayed', waived: !!b.waived,
      touch: b.touch || '', benefit: b.benefit || '',
    } : {}),
    // a play made with the arm up: the side with the puck has its goalie off for the extra man
    ...(b.delayed && (b.type === 'chance' || b.type === 'goal') ? { delayed: true } : {}),
    injured: b.type === 'injury' || b.type === 'death' || !!injuryAfter(b, idx),
    // an injury: how many skaters his side has left, with no replacement coming
    ...(b.type === 'injury' ? { remaining: b.remaining ?? null } : {}),
    wound: b.wound || injuryAfter(b, idx)?.wound || '',
    woundPart: b.woundPart || injuryAfter(b, idx)?.woundPart || '',
    sever: !!(b.sever || injuryAfter(b, idx)?.sever),
    // How the fight finishes, so the rink can stage it: 'knockdown' | 'jersey' | 'linesmen'.
    ending: b.ending || '', pullAt: b.pullAt ?? -1,
    // v3: a draw (the linesmen, nobody on top), a man the fight sent to the room, and what
    // it did to the two faces.
    draw: !!b.draw, hurt: !!b.hurt, loserWound: b.loserWound || '', winnerWound: b.winnerWound || '',
    // A brawl's pairs and its goalies, each name put at its end of the rink.
    ...(b.type === 'brawl' ? (() => {
      const sideOf = (p) => Object.fromEntries(Object.entries(p.sides || {}).map(([n, team]) => [n, team === away.name ? 'att' : 'def']));
      return {
        pairs: (b.pairs || []).map((p) => ({ ...p, sides: sideOf(p) })),
        goalies: b.goalies ? { ...b.goalies, sides: sideOf(b.goalies) } : null,
      };
    })() : {}),
    // The pulled goalie, so the rink can empty the right net.
    pulledSide: b.type === 'pull' ? (b.teamName === away.name ? 'att' : 'def') : '',
    // A compact league snapshot, so the rink can carry a standings dock the way the
    // baseball Gameday does. Warmed before the graph assembles; empty before the
    // CPhL has played a game, which the dock renders as simply absent.
    standings: ctx.standings || [],
  });
  // Every payload that goes out is handed to `onPlay` with its beat's place in the game, for the tape
  // the highlight show runs back (sports/highlight-reel.js): the same object, so what's put on it
  // after this (its dice, its cues, the glass going) is on the tape too.
  const gameday = (b, idx) => { const gd = payloadOf(b, idx); ctx.onPlay?.(idx - 1, gd); return gd; };

  const goalFx = (b) => ({
    overlayType: 'sportsfx', kind: 'hockeygoal',
    shooter: b.shooter || '', assist: b.assist || '', team: b.teamName || '',
    strength: b.strength || 'even', hattrick: !!b.hattrick,
    away: away.name, home: home.name, awayScore: b.awayScore, homeScore: b.homeScore,
    duration: 3.6,
  });
  const fightFx = (b) => ({
    overlayType: 'sportsfx', kind: 'hockeyfight',
    winner: b.winner || '', loser: b.loser || '', team: b.winnerTeam || '', duration: 3.4,
  });
  // The play a line calls, for the room watching it (index.js `say`; plugins/sports-banter).
  // `for` is the side it was good for and `against` the side it hurt.
  const otherSide = (team) => (team === away.name ? home.name : away.name);
  const playMeta = (b, kind, forTeam, over = {}) => ({ play: {
    sport: 'hockey', kind, for: forTeam, against: otherSide(forTeam),
    away: away.name, home: home.name, awayScore: b.awayScore, homeScore: b.homeScore, ...over,
  } });
  // A penalty's card: the call going up (sim v9's delayed arm), the call made, or a goal wiping
  // it out. `benefit` is the club that gets the power play.
  const penaltyFx = (b) => ({
    overlayType: 'sportsfx', kind: 'hockeypenalty',
    phase: b.type === 'delayed' ? 'delayed' : b.waived ? 'waived' : 'called',
    player: b.player || '', team: b.teamName || '', infraction: b.infraction || '', minutes: b.penaltyMin ?? 2,
    // (`show`, not `duration`: the pacer holds a line for its card's duration, and these mustn't move the game's timing)
    benefit: otherSide(b.teamName), show: b.type === 'delayed' ? 3 : 4.2,
  });
  const injuryFx = (b) => ({
    overlayType: 'sportsfx', kind: 'hockeyinjury',
    player: b.player || '', team: b.teamName || '', wound: b.wound || '', remaining: b.remaining ?? null, show: 4.4,
  });
  const deathFx = (b) => ({
    overlayType: 'sportsfx', kind: 'hockeydeath',
    player: b.player || '', team: b.teamName || '', winner: b.winnerTeam || '', duration: 4.6,
  });

  // ── pre-game ──────────────────────────────────────────────────────────────
  const awayRecord = recordOf(away.name), homeRecord = recordOf(home.name);
  // A club that's in the table but hasn't played reads '0-0-0', which is not a record
  // worth saying out loud — "the 0-0-0 Yard Birds" on opening night is the
  // announcer sounding like a database. Any all-zero record counts as no record.
  const hasRecord = (r) => /[1-9]/.test(String(r || ''));
  const hasRecords = hasRecord(awayRecord) || hasRecord(homeRecord);
  const gameTok = { announcer, away: away.name, home: home.name, awayRecord, homeRecord };
  // Who is missing tonight, and who came up to replace them. A club walking wounded is
  // the whole point of injuries persisting, so it is said out loud before the drop —
  // otherwise the absence is invisible and the feature may as well not exist.
  const callups = [...(away.dressed || []), ...(home.dressed || [])].filter(d => d.callup);
  const preBug = bug('PRE-GAME', 0, 0);
  // The pregame open (index.js pregameFx): the table and tonight's two clubs, up from the
  // first line to the drop. The Cup and a rivalry still get their own card on the matchup.
  const pregame = ctx.pregame ? ctx.pregame({ away: away.name, home: home.name, awayRecord, homeRecord, brand: 'cphl', show: 'CLUSTER PUCK' }) : null;
  // Live from the Gardens: the first line after the title card, and Rinkside flies in over the
  // city and down through the roof onto the ice (`phase: 'arrive'`; a TV without the view puts up
  // the LIVE card). Its stream is the venue's own (ctx.xpick), so no other line moves.
  const venue = ctx.venue?.said;
  if (venue && ctx.xpick) {
    const fin = ctx.sport?.season?.finalName || 'Coldwater Cup';
    say(ctx.xpick(...(ws ? ['cup.live', 'live'] : ['live'])), { ...gameTok, venue, final: fin }, preBug,
      { overlayType: 'sportsfx', kind: 'live', sport: 'hockey', brand: 'cphl', venue: ctx.venue.name || venue, show: 'CLUSTER PUCK', ...(ws ? { final: fin } : {}), duration: 15 },
      { sport: 'hockey', type: 'arrive', phase: 'arrive', venue: ctx.venue.name || venue, awayTeam: away.name, homeTeam: home.name, awayAbbr, homeAbbr,
        ...(ws ? { final: fin } : {}), ...(ctx.venue.rev ? { venueRev: ctx.venue.rev } : {}) },
      // the Cup's open, cut to the fly-in, starts as the line airs
      ws && ctx.venue.finalOpen?.song ? { song: ctx.venue.finalOpen.song } : null);
  }
  // Cup night opens on its package instead of the table: the tape has each club's record and place.
  say(pick(...(ws ? ['cup.intro', 'intro'] : rivalry ? ['rivalry.intro', 'intro'] : ['intro'])), gameTok, preBug, ws && ctx.finalPackage ? null : pregame);
  // Cup night: the tale of the tape, the road here and the men to watch, read out under the cards.
  if (ws && ctx.finalPackage) ctx.finalPackage('cup.', preBug, { brand: 'cphl', show: 'CLUSTER PUCK' });
  // The Cup outranks a rivalry (it IS the bigger night); otherwise a grudge match gets
  // its own matchup line and its own card.
  say(
    pick(...(ws ? ['cup.matchup', 'matchup.records', 'matchup']
      : rivalry ? ['rivalry.matchup', 'matchup.records', 'matchup']
      : (hasRecords ? ['matchup.records', 'matchup'] : ['matchup']))),
    gameTok, preBug,
    (pregame && !ws && !rivalry) ? null : {
      overlayType: 'sportsfx', kind: ws ? 'hockeycup' : rivalry ? 'hockeyrivalry' : 'matchup',
      rivalry,
      // `brand` is what tells a shared card (the matchup graphic is Deadball's too) to
      // wear this show's identity instead of the channel's default one.
      brand: 'cphl', show: 'CLUSTER PUCK',
      away: away.name, home: home.name, awayRecord, homeRecord, duration: ws ? 4.6 : 4.0,
    },
  );
  colour(ws ? ['colour.cup', 'colour.matchup'] : rivalry ? ['colour.rivalry', 'colour.matchup'] : 'colour.matchup', gameTok, null, preBug);
  // Cup night: the house lights go down and the public address reads both line-ups, a man at a
  // time under a spotlight, to the Cup's anthem. The rink stages it from the payload's line-ups
  // (rink/director.js stageAnthem) for as long as the line holds.
  if (ws) {
    const side = (t) => ({ team: t.name, goalie: t.goalie || '', skaters: (t.skaters || []).map((s) => ({ name: s.name, pos: s.pos })) });
    // (its Cup card holds the line long enough to read twelve men, and is what a set without the
    // rink shows; the rink keeps it off its own picture)
    say(pick('cup.anthem'), gameTok, preBug,
      { overlayType: 'sportsfx', kind: 'hockeycup', brand: 'cphl', show: 'CLUSTER PUCK', away: away.name, home: home.name, awayRecord, homeRecord, duration: 15 },
      { sport: 'hockey', type: 'anthem', cup: true, final: ctx.sport?.season?.finalName || 'Coldwater Cup',
        awayTeam: away.name, homeTeam: home.name, awayAbbr, homeAbbr, clubsRev,
        awayColours: away.profile?.colours || null, homeColours: home.profile?.colours || null,
        lineups: { away: side(away), home: side(home) } },
      { song: 'ksab7_cup_anthem' });
  }
  ctx.desk?.('open', null, preBug);
  // and the desk throws to the booth: the two men calling it, on camera up on the gantry
  ctx.desk?.('booth_open', null, preBug);

  // The injury report, read between the matchup and the opening face-off. Counted
  // separately because it is spoken BEFORE the beat loop declares its line tally.
  let preGameLines = 0;
  if (callups.length) {
    say(pick('injury.report'), {
      ...gameTok,
      missing: callups.map(c => c.replacing).join(', '),
      callups: callups.map(c => c.name).join(', '),
      player: callups[0].replacing, callup: callups[0].name,
      count: callups.length,
    }, preBug); preGameLines++;
  }
  // Back from the vat: a man dressing tonight for the first time since he was reprinted
  // (ctx.vatBack, from the injury chain). Two at most, named in roster order. The count
  // is his deaths this season and, past that, in his career (sportsleague's closed seasons).
  const vpick = (...keys) => { lastKey = String(keys[0] || ''); return ctx.vpick ? ctx.vpick(...keys) : null; };
  const backTonight = [away, home].flatMap(t => (t.skaters || [])
    .filter(s => ctx.vatBack?.has(s.name)).map(s => ({ name: s.name, team: t.name }))).slice(0, 2);
  for (const m of backTonight) {
    const died = Math.max(1, ctx.season?.toll?.[m.name]?.died || 0);
    const career = died + (ctx.season?.career?.[m.name]?.died || 0);
    const keys = career > died ? ['vat.back.career', 'vat.back'] : died > 1 ? ['vat.back.again', 'vat.back'] : ['vat.back'];
    const line = vpick(...keys);
    if (line) { say(line, { ...gameTok, player: m.name, team: m.team, times: timesWord(died), careerTimes: timesWord(career) }, preBug); preGameLines++; }
  }

  // The clubs' history (ctx.lore, sports/club-lore.js): who's won the Cup lately, who keeps
  // losing finals, who's turned it round. Before the drop, the two clubs' finals against each
  // other if they've met in one, then whichever club has the bigger story; each intermission
  // takes the next untold story, the away club's in the first and the home club's in the second.
  // Its lines come off their own stream (ctx.lpick), so no other line moves, and a script with
  // no `lore.*` pools says nothing here.
  const loreTold = new Set();
  const tellLore = (topic, sb) => {
    if (!topic || !ctx.lpick || loreTold.has(`${topic.key}|${topic.tok.club}`)) return false;
    const line = ctx.lpick(topic.key);
    if (!line) return false;
    loreTold.add(`${topic.key}|${topic.tok.club}`);
    say(line, { ...gameTok, ...topic.tok }, sb);
    return true;
  };
  const nextLore = (team) => (team === home.name ? ctx.lore?.home : ctx.lore?.away)?.find((t) => !loreTold.has(`${t.key}|${t.tok.club}`)) || null;
  if (ctx.lore) {
    if (tellLore(ctx.lore.rivalry, preBug)) preGameLines++;
    const lead = [ctx.lore.home?.[0], ctx.lore.away?.[0]].filter(Boolean).sort((a, b) => b.p - a.p)[0];
    if (tellLore(lead, preBug)) preGameLines++;
  }
  // the season's storyline about either club (sports/highlight-show.js), the same one the show tells
  // what the show knows (sports/highlight-show.js boothSegments): tonight's story and a leader on the ice
  const boothSay = (lines, sb) => { for (const l of lines || []) { say(l.text, {}, sb, l.graphic || null); } return (lines || []).length; };
  preGameLines += boothSay(ctx.booth?.pre, preBug);

  // ── the game ──────────────────────────────────────────────────────────────
  // A penalty puts a clock on the ice that nothing else tracks: the sim tells us a
  // man went in the box and for how long, but never that the kill succeeded. So the
  // narrator carries the box itself and calls `powerplay.kill` on the first beat
  // past the expiry — that beat's own strength being back to even is the proof.
  const boxes = [];   // { team, until } — `until` is a countdown clock, so LOWER is later
  let routine = 0, idx = 0, said = preGameLines;

  // ── the intermission ──────────────────────────────────────────────────────
  // A period ending is not the end of anything on air: there are fifteen minutes of
  // dead ice before the next one, and a broadcast that skips them jumps from a horn
  // straight into a faceoff. So the narrator keeps a running tally of the period it's
  // in and, when the horn goes, reads it back — the scoring summary first, because
  // that's the only part a viewer who left the room needs.
  //
  // Everything here is counted from beats already seen. The sim isn't asked for a
  // single extra field, which is why an intermission can't disagree with the game.
  let per = null;
  const freshPeriod = (section) => ({ section, goals: [], shotsAway: 0, shotsHome: 0, pens: 0, fights: 0, hits: 0, casualties: [] });
  const intermission = (b, sb) => {
    if (!per) return;
    const t = tok(b);
    const stat = {
      ...t,
      shotsAway: per.shotsAway, shotsHome: per.shotsHome,
      shots: per.shotsAway + per.shotsHome,
      // The period they're coming BACK for — an outro that says "back for the 1st"
      // after the first period is the one line in this segment that can be flatly wrong.
      nextOrd: { '1st': '2nd', '2nd': '3rd' }[per.section] || 'overtime',
      penalties: per.pens, fights: per.fights, hits: per.hits,
    };
    // The rink gets an intermission payload of its own, so the sub-screen shows the
    // period summary the announcer is reading instead of holding the last shot on
    // screen for a minute and a half. Same data, so the two can't disagree.
    say(pick('intermission.intro', 'section.end'), stat, sb, null, {
      sport: 'hockey', type: 'intermission',
      section: per.section, nextOrd: stat.nextOrd,
      awayTeam: away.name, homeTeam: home.name, awayAbbr, homeAbbr,
      awayScore: b.awayScore ?? 0, homeScore: b.homeScore ?? 0,
      goals: per.goals.slice(), casualties: per.casualties.slice(),
      shotsAway: per.shotsAway, shotsHome: per.shotsHome,
      penalties: per.pens, fights: per.fights, hits: per.hits,
      standings: ctx.standings || [], gate, ...(ws ? { cup: true } : {}),
    }); said++;
    // The rink is showing the Zamboni come on while the booth reads the summary.
    call('pbp.zamboni.on', t, null, sb, { opt: true });
    // (after the 3rd the game's over unless it's tied, and the desk has the close to do). The booth
    // has the period first, on camera, and sends it to the desk.
    // The booth's segment is the whole recap on camera: the score, every goal with its replay, the
    // shots, the penalties, the fights and who got hurt, over the rink in a box. When it airs, the
    // read-back below would say it all twice, so only the lines a segment can't stand in for stay.
    let onCam = false;
    if (per.section !== '3rd' || b.awayScore === b.homeScore) { onCam = !!ctx.desk?.('booth_break', b, sb); ctx.desk?.('break', b, sb); }
    mute = onCam;
    if (per.goals.length) {
      say(pick('intermission.summary'), stat, sb); said++;
      // One line per goal, in the order they went in — the scoring summary is a list,
      // and a pool line pretending to be a list would get the order wrong.
      for (const g of per.goals) {
        const gt = { ...t, ...g, shooter: g.shooter, assist: g.assist || 'unassisted', team: g.teamName, clock: g.clockStr };
        // a goal nobody set up has its own lines; the assist ones would read "set up by unassisted"
        say(pick(...(g.assist ? ['intermission.goal'] : ['intermission.goal.solo', 'intermission.goal'])), gt, sb); said++;
      }
    } else {
      say(pick('intermission.scoreless'), stat, sb); said++;
    }
    say(pick('intermission.stats'), stat, sb); said++;
    colour(per.goals.length ? 'colour.intermission' : ['colour.intermission.scoreless', 'colour.intermission'], stat, null, sb);
    mute = false;
    call('pbp.zamboni.lap', t, null, sb, { opt: true });
    // a club's story while the ice is cleaned: the away club's in the first break, the home's in the second
    if (per.section !== '3rd') {
      const first = per.section === '1st' ? away.name : home.name, other = first === home.name ? away.name : home.name;
      if (tellLore(nextLore(first) || nextLore(other), sb)) said++;
      // around the league in the first break, somebody else's story and the next game in the second
      said += boothSay(ctx.booth?.breaks?.[per.section === '1st' ? 0 : 1], sb);
    }
    // The break is six and a half minutes (hockey-pacing.js), so the booth has more to get through
    // than the period. After the 3rd there may be no break, only the sign-off.
    // (no play to name, so a line that needs a shooter or a team isn't for here)
    if (per.section !== '3rd') for (let i = 0; i < 4; i++) {
      const l = pick(i < 2 ? clubKey(i ? home.name : away.name) : 'chatter', 'chatter');
      if (l && !/{(team|goalie|shooter)}/.test(l)) { say(l, tok(b), sb); said++; }
    }
    if (per.casualties.length) {
      mute = onCam;
      say(pick('intermission.casualties'), { ...stat, player: per.casualties[0], casualties: per.casualties.join(', '), count: per.casualties.length }, sb); said++;
      mute = false;
    }
    say(pick('intermission.outro', 'chatter'), stat, sb); said++;
  };
  // Every game is played at Golden Goose Gardens, the building the general pool describes. Half
  // the colour is about one of tonight's two clubs (its own pool, the league-wide one behind it),
  // half about the building and the league. Every club has a pool, so always reaching for one
  // first would leave the general pool unheard.
  // (sim v12: a shot at an empty net names no goalie, so a line about him isn't for it)
  const noGoalie = (b, l) => b.type === 'chance' && !b.goalie && /{goalie}/.test(l || '');
  const chatter = (b) => {
    const r = nrng();
    const l = r < 0.5 ? pick(clubKey(r < 0.25 ? home.name : away.name), 'chatter') : pick('chatter');
    if (l && !noGoalie(b, l)) { say(l, tok(b), beatBug(b)); said++; }
  };

  // ── the call ──────────────────────────────────────────────────────────────
  // SHORT LINES THAT FOLLOW THE PLAY. The booth used to say one or two long sentences a
  // beat and sample the rest, so a screen reader got a paragraph every eighteen seconds and
  // most shots never reached the air. Now every shot, draw, hit and punch is called as it
  // happens, mostly in under eight words, and each line is tagged with the moment of play it
  // describes (`cue`). The pacer turns those tags into times on the payload, so the rink
  // does each thing as its line airs. `opt` marks a line the pacer may cut when a short slot
  // can't fit the whole game; the line carrying the payload is never optional. `opt:
  // 'colour'` marks a line that only colours the play, which goes before any that call it.
  const call = (key, t, extra, sb, meta, gd, fx) => {
    const line = Array.isArray(key) ? pick(...key) : pick(key);
    if (!line) return false;
    say(cap(sportsFillSafe(line, { ...t, ...(extra || {}) })), {}, sb, fx || null, gd || null, meta || null);
    said++;
    return true;
  };
  // say() fills tokens itself; filling here first lets `cap` see the finished first word.
  // Unknown tokens are left for say() to report, exactly as before.
  const sportsFillSafe = (line, tok) => String(line).replace(/\{(\w+)\}/g, (m, k) => (k in tok ? String(tok[k] ?? '') : m));
  const PUNCH = { jab: 'a jab', uppercut: 'an uppercut', left: 'a left', right: 'a right hand', hook: 'a hook' };
  const surnameOf = (n) => String(n || '').trim();

  // A BREAKAWAY IS SHAPED LIKE ONE (breakawayRush in hockey.js): gathered in his own end, a
  // long pass up to the shooter behind their defence, and the shot, with the build-up said
  // off those keyframes. The pass and the call that he's in alone are one line
  // (`pbp.breakaway.spring`, on both cues), so the rink has him clear of every man of theirs
  // as it's said, and still has him skating, not drifting, by the shot.
  const breakawayBeat = (b) => {
    const nodes = mod && mod.breakawayRush ? mod.breakawayRush(b.possession, b.rushNames, b.shooter, b.teamName === away.name) : null;
    if (!nodes || !pools['pbp.breakaway.spring']) return null;
    return { ...b, possession: nodes, rush: mod.describeRush ? mod.describeRush(nodes, b.rushNames, nrng) : b.rush, springAlone: true };
  };

  // The rush, touch by touch, off the same keyframes the rink plays. A routine chance gets
  // the first touch and the last before the shot; a goal or a near-miss gets up to four.
  // (`rushPass` is the kind of the last touch before the shot when it was a pass, which a
  // goal's replay walks through)
  let rushHolder = null, rushPass = null, rushAlone = false;
  // A BIG HIT IS TALKED ABOUT AT THE NEXT STOPPAGE: the injury it caused, or the next draw.
  // The rink keeps the camera on the puck, and a hit that was out of the picture is run back
  // as the play this line rides starts (its `recall` cue), so the line is never cut: it's
  // the replay's time. It describes the hit without saying the picture is a replay of it,
  // since a hit the picture caught isn't run back. Only the latest hit; a goal or the end of
  // the period first, and it's forgotten.
  let pendingHit = null;
  const recallHit = (key, t, sb) => { if (pendingHit) call(pendingHit.slash ? 'pbp.slash.recall' : key, t, { hitter: surnameOf(pendingHit.hitter), victim: surnameOf(pendingHit.victim) }, sb, { cue: { ev: 'recall' } }); pendingHit = null; };
  function callRush(b, t, sb, gd, loud) {
    const nodes = Array.isArray(b.possession) ? b.possession : [];
    const names = Array.isArray(b.rushNames) && b.rushNames.length ? b.rushNames : null;
    const L = nodes.length;
    rushHolder = null; rushPass = null; rushAlone = false;
    if (!names || L < 3) return false;
    const who = (i) => names[((i | 0) % names.length + names.length) % names.length] || '';
    const mids = [];
    for (let i = 1; i <= L - 3; i++) mids.push(i);
    // The play builds the way it does on the ice: a near-miss or a goal gets up to five of
    // its touches called, a routine chance three; past the first, a routine chance's are
    // optional, so a short slot trims the build-up before it trims the shot.
    const keep = new Set(loud ? mids.slice(-5) : mids.slice(-3));
    let holder = who(nodes[0].carrier), first = true, wonNext = false;
    // (where the man with it last had it, and who gave it to him: what kind of pass his next
    // one is comes off the two)
    let holderAt = nodes[0], passer = null;
    // Where each touch is, off the keyframe the rink plays it at: `{where}` in a line.
    const plus = b.teamName === away.name;
    const where = (n) => (mod && mod.rinkSpot ? mod.rinkSpot(n.p, plus).at : '') || 'up the ice';
    // WHAT KIND OF PASS. Off the two keyframes, in feet, the way his side attacks: a drop
    // (a few strides back, left for the man trailing him), back out to the point (farther
    // back), long up the ice (a stretch), into the slot from outside it, across the ice, or
    // straight back to the man who'd just given it to him once he's gone on up the ice (a
    // give-and-go; the men are dealt at random, so a return as such is common and is mostly
    // just called a pass). A long one or one across is sometimes lifted over a stick, and one
    // across is sometimes played off the backhand. The kind rides on the line's cue, so the
    // rink plays the pass the booth called (see passPlay in client/game/js/panels/rink/sim.js;
    // a saucer is lifted there only when it was called one).
    const inSlot = (n) => / slot$/.test(where(n));
    const passKind = (from, to, back) => {
      const dx = (to.p[0] - from.p[0]) * 200 * (plus ? 1 : -1), dy = Math.abs(to.p[1] - from.p[1]) * 85;
      if (back && dx > 10 && nrng() < 0.5) return 'give';
      if (dx < -6) return dx > -25 && dy < 15 ? 'drop' : 'back';
      if (dx > 55) return nrng() < 0.2 ? 'saucer' : 'stretch';
      if (inSlot(to) && !inSlot(from)) return 'slot';
      if (dy > 32) { const u = nrng(); return u < 0.15 ? 'saucer' : u < 0.4 ? 'backhand' : 'cross'; }
      return 'short';
    };
    const hasPool = (key) => (Array.isArray(key) ? key.some((k) => pools[k]) : !!pools[key]);
    // Off a loose puck (a rebound, a kick-out, a block) he has to go and get it first, and
    // the rink shows him doing it, so the booth says so and the breakout follows when he has it.
    const prev = beats[idx - 2];
    const out0 = { player: holder, where: where(nodes[0]) };
    // TAKEN OFF THEM. The last play left the other side with the puck (they won the draw, or
    // their goalie caught this side's shot and played it on), so the rink shows him going
    // after it and taking it off them before anything else. The booth says both: who's after
    // it, then that he's won it, as the rink pokes it loose (the `takeaway` cue).
    const theirs = prev && ((prev.type === 'faceoff' && prev.winTeam && prev.winTeam !== b.teamName)
      || (prev.type === 'chance' && prev.teamName === b.teamName && prev.kind === 'glove' && !prev.frozen));
    // A loose puck the last play left (a rebound, a kick-out, a block, or one knocked off a
    // man on the boards) he has to go and get first, from whoever has got to it: the booth
    // says he goes in after it, and the breakout follows when he has it (`fetched`).
    const loose = prev && ((prev.type === 'chance' && !prev.frozen && LOOSE_AFTER.has(prev.kind)) || prev.type === 'boards');
    // (off their shot it's loose in his own end, and he drops back for it; off his own side's,
    // it's in theirs and he goes in after it)
    const ownEnd = prev && prev.type === 'chance' && prev.teamName !== b.teamName;
    // (a breakaway opens plainly: however the puck came to his end, the rink brings it there)
    if (gd && theirs && !b.springAlone && call('pbp.forecheck', t, out0, sb, null, gd)) {
      call('pbp.takeaway', t, out0, sb, { cue: { ev: 'takeaway' } });
    } else if (gd && loose && !b.springAlone && call(ownEnd ? ['pbp.retrieve.back', 'pbp.retrieve'] : 'pbp.retrieve', t, out0, sb, null, gd)) {
      // (the line before named him, so this one needn't)
      call(['pbp.breakout.on', 'pbp.breakout'], t, out0, sb, { cue: { ev: 'fetched' } });
    } else call('pbp.breakout', t, out0, sb, null, gd);
    // (a breakaway's build-up is a beat longer: the rink needs it to have their men caught up
    // the ice and him in behind them before the pass, wherever the last play left the puck)
    if (b.springAlone) call('pbp.breakaway.build', t, out0, sb);
    // Planned before it's said, so the last touch before the shot is known. A booth always
    // calls the touch that puts the puck where it's shot from ("...over to Lindqvist,
    // shot"), and the rink needs that cue to have it there in time. The pacer trims
    // optional lines longest first, so if that one were optional it could go, and the
    // picture would release the shot after the save had been called.
    const plan = [];
    for (const i of mids) {
      const n = nodes[i], man = n.carrier >= 0 ? who(n.carrier) : null;
      let key = null, extra = null, pass = null;
      if (n.ev === 'battle') { key = 'pbp.battle'; extra = { where: where(n) }; wonNext = true; holder = null; }
      else if (wonNext && man) { key = 'pbp.won'; extra = { player: man, where: where(n) }; wonNext = false; holder = man; holderAt = n; passer = null; }
      else if (man && holder && man !== holder) {
        pass = passKind(holderAt, n, man === passer);
        key = pass === 'short' ? 'pbp.pass' : [`pbp.pass.${pass}`, 'pbp.pass'];
        extra = { player: holder, to: man, where: where(n) };
        passer = holder; holder = man; holderAt = n;
      }
      else if (man && n.ev !== 'pass') { key = `pbp.${n.ev}`; extra = { player: man, where: where(n) }; holder = man; holderAt = n; }
      else if (man) holderAt = n;
      rushPass = pass;
      // (a breakaway's spring: the pass and the call that he's in alone, one line on both cues,
      // or about half the time the long pass and then the call)
      let then = false;
      if (b.springAlone && i === L - 3 && pass) {
        pass = 'stretch';
        if (nrng() < 0.5) { key = 'pbp.breakaway.spring'; extra = { ...extra, shooter: b.shooter }; } else { key = ['pbp.pass.stretch', 'pbp.pass']; then = true; }
      }
      if (!key || !hasPool(key)) continue;
      if (!keep.has(i)) continue;
      plan.push({ i, key, extra, ev: n.ev, pass, alone: key === 'pbp.breakaway.spring', then });
    }
    // (who has it as the shot comes: the man who feeds a one-timer or a tip, when it is one)
    rushHolder = holder;
    plan.forEach((c, k) => {
      const cue = { ev: 'node', i: c.i, ...(c.pass ? { pass: c.pass } : {}) };
      call(c.key, t, c.extra, sb, { cue: c.alone ? [cue, { ev: 'alone' }] : cue, opt: !loud && !first && k < plan.length - 1 });
      if (c.alone) rushAlone = true;
      if (c.then && call('pbp.breakaway', t, null, sb, { cue: { ev: 'alone' } })) rushAlone = true;
      // a puck put in or knocked loose has to be run down, and the picture takes the time
      if (c.ev === 'dump' || c.ev === 'battle') call('pbp.chase', t, null, sb, { opt: true });
      first = false;
    });
    return true;
  }
  // The shot, then what became of it. The shot line is when he releases it; the outcome
  // line follows it. Returns the man it named as feeding a one-timer or a tip, if any.
  function callShot(b, t, sb, gd) {
    const typeKey = `pbp.shot.${b.shotType || ''}`;
    // A ONE-TIMER OR A TIP IS THE PASS AS MUCH AS THE SHOT, so it's always called as one, and
    // it names the man who fed it when the booth knows him: the goal's assist, or the man the
    // rush left with the puck. The shot's cue carries his name, and the rink puts it on the
    // man it has make that pass.
    const fedKind = b.shotType === 'onetimer' || b.shotType === 'tip';
    const generic = !fedKind && (nrng() < 0.3 || !pools[typeKey]);
    const feeder = fedKind ? (b.assist || rushHolder || '') : '';
    const fed = !!feeder && feeder !== b.shooter && !!pools[`${typeKey}.fed`];
    // where he let it go from, off the shot's own keyframe
    const shotNode = Array.isArray(b.possession) ? b.possession.find((n) => n.ev === 'shot') : null;
    const from = (shotNode && mod && mod.rinkSpot ? mod.rinkSpot(shotNode.p, b.teamName === away.name).from : '') || 'from in close';
    const keys = b.rebound ? ['pbp.putback', 'pbp.shot'] : generic ? 'pbp.shot' : fed ?[`${typeKey}.fed`, typeKey, 'pbp.shot'] : [typeKey, 'pbp.shot'];
    call(keys, t, { shooter: b.shooter, shotLabel: b.shotLabel || 'shot', from, feeder }, sb, { cue: { ev: 'shot', ...(fed ? { feeder } : {}) } }, gd);
    return fed ? feeder : '';
  }

  // THE REPLAY. The rink runs a goal back slowly from the `replay` cue on the first of these
  // lines to the `live` cue on the line after the last, so these are the only lines said over
  // it, and each is a replay's: it walks through what the picture shows, in order, and never
  // calls the goal again. How the chance was made (in alone, the feed for a one-timer or a
  // tip, round the net, the last pass by its kind), then the shot by what he hit it with,
  // then the goalie or the strength that left the room. None is optional, so the pacer
  // never leaves a replay half said.
  function callReplay(b, t, sb, how) {
    if (!call('pbp.replay.start', t, null, sb, { cue: { ev: 'replay' } })) return false;
    const x = { shooter: b.shooter, assist: b.assist, feeder: how.feeder || '', goalie: b.goalie };
    const type = b.shotType || '';
    const made = how.breakaway ? ['pbp.replay.alone']
      : how.feeder ? [`pbp.replay.feed.${type}`]
      : type === 'wrap' ? ['pbp.replay.wrap']
      : how.pass && how.pass !== 'short' ? [`pbp.replay.pass.${how.pass}`, 'pbp.replay.pass']
      : how.pass && !b.assist ? ['pbp.replay.pass']
      : [];
    call([...made, b.assist ? 'pbp.replay.assist' : 'pbp.replay.solo'], t, x, sb);
    // (by what he hit it with; about one plain shot in three gets a line on the finish instead)
    const plain = !['onetimer', 'tip', 'wrap'].includes(type) && nrng() < 0.3;
    call(plain ? 'pbp.replay.shot' : [`pbp.replay.shot.${type}`, 'pbp.replay.shot'], t, x, sb);
    const last = b.strength === 'en' ? 'pbp.replay.en' : b.strength === 'sh' ? 'pbp.replay.sh'
      : b.strength === 'pp' && (!b.goalie || nrng() < 0.5) ? 'pbp.replay.pp' : b.goalie ? 'pbp.replay.goalie' : null;
    if (last) call(last, t, x, sb);
    return true;
  }

  // MOMENTUM: the booth climbs with the play, not just the line. `push` (0-1) stacks
  // while one club keeps shooting in the other's end, jumps on a goal or a big hit,
  // halves when the play turns the other way, and cools with the clock and at every
  // whistle. It goes into `heat`, so it lifts the sold lines and never the grave ones.
  // It also says when a run is worth a line: 'pressure' on the third and sixth straight shot
  // by one club, 'relief' when the other side finally gets a look after a run of three.
  let push = 0, pressBy = '', pressRun = 0, lastClock = null, lastSection = '', pressEv = '', reliefFrom = '';
  const surge = (b) => {
    pressEv = '';
    if (b.section !== lastSection) { push = 0; pressBy = ''; pressRun = 0; lastClock = null; lastSection = b.section; }
    if (Number.isFinite(b.clock) && Number.isFinite(lastClock)) push *= Math.exp(-Math.max(0, lastClock - b.clock) / MOMENTUM.tau);
    if (Number.isFinite(b.clock)) lastClock = b.clock;
    const M = MOMENTUM;
    if (b.type === 'goal') { push = 1; pressBy = ''; pressRun = 0; }
    else if (b.type === 'chance') {
      if (b.teamName && b.teamName === pressBy) {
        push += b.shot ? M.shot : M.chance;
        pressRun++;
        if (pressRun === 3 || pressRun === 6) pressEv = 'pressure';
      } else {
        if (pressRun >= 3 && pressBy) { pressEv = 'relief'; reliefFrom = pressBy; }
        push = push * M.turn + (b.shot ? M.shot : M.chance) * 0.5; pressBy = b.teamName || ''; pressRun = 1;
      }
      if (LOUD_CHANCE.has(b.kind)) push += M.loud;
    }
    else if (b.type === 'boards' || b.type === 'slash' || b.type === 'fight' || b.type === 'brawl') push += M.hit;
    // a draw in their end keeps the siege going; a penalty or the buzzer ends it
    else if (b.type === 'faceoff') push *= M.whistle;
    else if ((b.type === 'penalty' && !b.waived) || b.type === 'period_end' || b.type === 'final') { push *= M.whistle; pressBy = ''; pressRun = 0; }
    push = Math.max(0, Math.min(1, push));
  };

  // Who is in each net, from the shots against it, so the pulled goalie can be named.
  const goalieOf = {};
  for (const b of beats) {
    idx++;
    if (b.goalie && b.teamName) goalieOf[b.teamName === away.name ? home.name : away.name] = b.goalie;
    // Shots first, so the bug attached to THIS beat already counts this shot — a
    // goal that doesn't move the shot clock on the same line looks broken.
    if ((b.type === 'chance' && b.shot) || b.type === 'goal') {
      if (b.teamName === away.name) sogAway++; else sogHome++;
    }
    const t = tok(b), sb = beatBug(b);
    surge(b);
    heat = (/OT$/.test(b.section || '') ? 0.12 : 0) + (ws ? 0.08 : 0) + MOMENTUM.lift * push;

    // Tally the period as it happens — every counter the intermission reads back.
    if (per) {
      if (b.type === 'goal') per.goals.push({ shooter: b.shooter, assist: b.assist, teamName: b.teamName, clockStr: b.clockStr, strength: b.strength });
      else if (b.type === 'chance' && b.shot) { if (b.teamName === away.name) per.shotsAway++; else per.shotsHome++; }
      else if (b.type === 'penalty' && !b.waived) per.pens++;
      else if (b.type === 'fight') per.fights++;
      else if (b.type === 'brawl') per.fights += (b.pairs?.length || 0) + 1;
      else if (b.type === 'boards') per.hits++;
      else if (b.type === 'injury' || b.type === 'death') per.casualties.push(b.player);
    }
    // A goal is a shot too, and the shot clock is the one stat viewers check.
    if (per && b.type === 'goal') { if (b.teamName === away.name) per.shotsAway++; else per.shotsHome++; }

    // Retire expired penalties before narrating this beat, so the kill is called
    // in the right place in the chain rather than after the next goal.
    if (boxes.length && Number.isFinite(b.clock)) {
      for (let i = boxes.length - 1; i >= 0; i--) {
        if (b.clock <= boxes[i].until) {
          const killed = boxes.splice(i, 1)[0];
          if (!boxes.length) { say(pick('powerplay.kill'), { ...t, team: killed.against }, sb); said++; }
        }
      }
    }

    switch (b.type) {
      case 'period_start':
        routine = 0;
        per = freshPeriod(b.section);
        // (cued: on an intermission's payload this is when the period comes back, so the
        // rink sends the Zamboni off and brings the teams out in time for the opening draw)
        // (the 1st has lines of its own: there has been no intermission to come back from)
        if (b.sudden) say(pick('ot.intro'), t, sb, null, null, { cue: { ev: 'resume', sudden: true } });
        else if (b.section === '1st') say(pick('section.first', 'section.start', 'section'), t, sb, null, null, { cue: { ev: 'resume' } });
        else say(pick('section.start', 'section'), t, sb, null, null, { cue: { ev: 'resume' } });
        said++;
        break;

      case 'period_end':
        pendingHit = null;
        // A quiet period gets padded before the horn rather than after it.
        for (let g = 0; g < 3 && routine < 3; g++) { chatter(b); routine++; }
        say(pick('section.end'), t, sb); said++;
        // Then the break. Overtime has no intermission — they resurface and go again,
        // and a recap segment in sudden death would be the broadcast looking away at
        // the exact moment it must not.
        if (!b.sudden) intermission(b, sb);
        per = null;
        break;

      case 'goal': {
        pendingHit = null;
        const key = b.strength === 'pp' ? 'goal.pp' : b.strength === 'sh' ? 'goal.sh' : b.strength === 'en' ? 'goal.en' : b.delayed ? 'goal.delayed' : 'goal';
        // some goals are a man in alone: the rink stages them that way and the booth says so
        const alone = !b.rebound && (!b.strength || b.strength === 'even') ? ['wrist', 'backhand', 'snap'].includes(b.shotType) && nrng() < 0.22 : false;
        const bb = (alone && breakawayBeat(b)) || b;
        const gd = gameday(bb, idx);
        gd.breakaway = alone;
        const before = scoreBefore(b), pre = beatBug({ ...b, awayScore: before.away, homeScore: before.home });
        // (a putback has no rush: the last shot's call left it loose in front)
        const rushed = !b.rebound && callRush(bb, t, pre, gd, true);
        if (gd.breakaway && !rushAlone) call('pbp.breakaway', t, null, pre, { cue: { ev: 'alone' } });
        const feeder = callShot(bb, t, pre, rushed ? null : gd);
        const goalPlay = playMeta(b, 'goal', b.teamName, { player: b.shooter || '', strength: b.strength || 'even', sudden: /OT$/.test(b.section || '') });
        const goalCalled = call('pbp.goal', t, { team: b.teamName }, sb, { cue: { ev: 'out' }, ...goalPlay }, null, goalFx(b));
        // What the rink shows next: the lamp, the scorer peeling away, the pile-on, the
        // goalie on his knees.
        call('pbp.goal.lamp', t, null, sb, { opt: true });
        call('pbp.goal.celebrate', t, { shooter: b.shooter }, sb, { opt: true });
        call('pbp.goal.mob', t, { shooter: b.shooter }, sb, { opt: true });
        if (b.goalie && nrng() < 0.6) call('pbp.goal.slump', t, { goalie: b.goalie }, sb, { opt: true });
        // then the replay, while the men line up at centre
        const replayed = callReplay(b, t, sb, { breakaway: gd.breakaway, feeder, pass: rushPass });
        // Back live: the credit, then the score. (The plain goal pool names the helper on some
        // lines, so a solo goal takes its own.)
        say(pick(...(b.assist || key !== 'goal' ? [key, 'goal'] : ['goal.solo', 'goal'])), t, sb, null, null, { ...(replayed ? { cue: { ev: 'live' } } : {}), ...(goalCalled ? {} : goalPlay) }); said++;
        say(pick('score.update'), t, sb); said++;
        colour('colour.goal', t, { shooter: b.shooter || '', team: b.teamName || '' }, sb, 0.55);
        break;
      }

      // The drop. The sim already decided which of the nine dots and who won it, so
      // the announcer only has to say it — but he can't say all of them: a game has
      // ~40 stoppages and most are a frozen puck nobody remembers. The ones that
      // MEAN something (centre ice after a goal, the drop that starts a period, a
      // draw taken in your own end while a man sits in the box) are always called;
      // the routine ones are colour, aired only when the period is quiet.
      case 'faceoff': {
        const sub = b.dot === 'C' ? 'center' : /Z/.test(b.dot) ? 'zone' : 'neutral';
        const loud = b.reason === 'goal' || b.reason === 'period' || b.reason === 'penalty';
        // Every draw is called now, in two short lines: where, then who won it. The old
        // one-sentence pools still air on the draws that mean something.
        // (a hit brought up keeps the drop line, so the puck isn't down before the rink has run
        // the hit back: a routine draw without one goes down at once)
        const recalled = !!pendingHit && !pendingHit.hurt && b.reason !== 'period';
        // the spotlight (`spotAt`): the rink cuts to him on the `spot` cue, so the drop waits for it
        const spot = !recalled ? spotAt[idx - 1] : null;
        const fgd = gameday(b, idx);
        if (spot) fgd.spot = { kind: spot.kind, line: spot.line };
        call(`pbp.faceoff.${sub}`, t, null, sb, null, fgd);
        if (recalled) recallHit('pbp.hit.recall', t, sb);
        if (spot) { const sl = spotLine(spot, idx); if (sl) { say(sl, t, sb, null, null, { cue: { ev: 'spot' }, opt: 'colour' }); said++; } }
        // The first draw of a period (the teams back out after an intermission, or the
        // building on its feet for the 1st); then the drop itself, which the linesman
        // makes as the line airs.
        if (b.reason === 'period') call(b.section === '1st' ? ['pbp.period.first', 'pbp.period.out'] : 'pbp.period.out', t, null, sb, { opt: true });
        call('pbp.faceoff.drop', t, null, sb, { cue: { ev: 'drop' }, opt: !loud && !recalled });
        if (nrng() < (loud ? 0.6 : 0.25)) { say(pick(`faceoff.${sub}`, 'faceoff'), t, sb, null, null, { cue: { ev: 'won' }, opt: !loud && 'colour' }); said++; }
        else call('pbp.faceoff.win', t, null, sb, { cue: { ev: 'won' }, opt: !loud });
        // and only now is the period under way: never before its first draw is won
        if (b.reason === 'period') call('pbp.period.go', t, null, sb, { opt: true });
        break;
      }

      case 'hattrick':
        say(pick('hattrick'), t, sb, null, null, playMeta(b, 'hattrick', b.teamName, { player: b.player || '' })); said++;
        break;

      case 'chance': {
        const loud = LOUD_CHANCE.has(b.kind);
        // Every shot is called: the rush, the release, the result.
        const bb = (b.kind === 'breakaway' && breakawayBeat(b)) || b;
        const gd = gameday(bb, idx);
        // the other end at last, after a run of theirs
        if (pressEv === 'relief') call('pbp.pressure.relief', t, { opp: reliefFrom }, sb, { opt: true });
        const rushed = !b.rebound && callRush(bb, t, sb, gd, loud);
        if (b.kind === 'breakaway' && !rushAlone) call('pbp.breakaway', t, null, sb, { cue: { ev: 'alone' } });
        callShot(bb, t, sb, rushed ? null : gd);
        call(`pbp.out.${b.kind}`, t, null, sb, { cue: { ev: 'out' } });
        // Then where the puck went, which the rink plays out: held, kicked to the corner,
        // loose in the slot, rattled away off the iron.
        if (b.frozen) call('pbp.freeze', t, null, sb, { cue: { ev: 'whistle' }, opt: true });
        // (when the next play is the putback, the rebound is always called, and called live)
        else if (beats[idx]?.rebound) call(['pbp.rebound.live', 'pbp.rebound'], t, null, sb);
        else if (b.kind === 'save') { if (nrng() < 0.5) call('pbp.rebound', t, null, sb, { opt: true }); }
        else if (pools[`pbp.after.${b.kind}`] && nrng() < (loud ? 0.9 : 0.6)) call(`pbp.after.${b.kind}`, t, null, sb, { opt: true });
        // The old sentence-length call, as colour: always on a near-miss, sometimes otherwise.
        if (loud || nrng() < 0.25) { const l = pick(`shot.${b.kind}`, 'shot.save'); if (!noGoalie(b, l)) { say(l, t, sb, null, null, loud ? null : { opt: 'colour' }); said++; } }
        // (nobody made a save on a post at an empty net)
        if (loud && b.goalie) colour('colour.save', t, null, sb, 0.4);
        // a run of shots by one club gets said as a run
        if (pressEv === 'pressure') call('pbp.pressure', t, { opp: b.oppName || '' }, sb);
        if (!loud) routine++;
        // Booth colour rides on the quiet beats, never on top of a goal.
        if (!loud && nrng() < 0.08) { chatter(b); routine++; }
        break;
      }

      case 'delayed':
        // sim v9: the arm's up and play goes on; the other club pulls its goalie for the extra man
        say(pick('penalty.delayed', 'penalty'), t, sb, penaltyFx(b), gameday(b, idx)); said++;
        break;

      case 'penalty':
        // a goal on the delayed call wiped out the minor: nobody goes to the box
        if (b.waived) { say(pick('penalty.waived', 'powerplay.kill'), t, sb, penaltyFx(b), gameday(b, idx)); said++; break; }
        // the whistle that waited for the offending side to touch the puck says how they did
        if (b.delayed && b.touch) { say(pick(`penalty.touch.${b.touch}`, 'penalty.touch', 'penalty'), t, sb); said++; }
        // the rink shows the whistle and the man going to the box (its `penalty` beat)
        say(pick(b.penaltyMin >= 5 ? 'penalty.major' : 'penalty', 'penalty'), t, sb, penaltyFx(b), gameday(b, idx)); said++;
        // The team that DIDN'T take it goes on the power play.
        boxes.push({ against: b.teamName, until: b.clock - b.penaltyMin * 60 });
        say(pick('powerplay.start'), { ...t, team: b.teamName === away.name ? home.name : away.name }, sb); said++;
        colour('colour.penalty', t, { player: b.player || '' }, sb, 0.3);
        break;

      case 'fight': {
        const gd = gameday(b, idx);
        gd.helmets = nrng() < 0.4;
        // The gloves come off once, here, and no line after this one says so again.
        call('pbp.fight.drop', t, null, sb, null, gd);
        if (gd.helmets) call('pbp.fight.helmets', t, null, sb, { opt: true });
        say(pick('penalty.fight'), t, sb); said++;
        call('pbp.fight.grab', t, null, sb, { cue: { ev: 'grab' } });
        // Punch by punch, off the sim's own exchange. A long fight keeps every landed punch
        // and lets the pacer cut misses if it must. A linesmen's ending has no big last one.
        const ex = Array.isArray(b.exchange) ? b.exchange : [];
        const finisher = b.ending !== 'linesmen' || !b.draw;
        ex.forEach((e, n) => {
          const last = finisher && n === ex.length - 1 && e.type !== 'tug', victim = e.thrower === b.winner ? b.loser : b.winner;
          if (e.type === 'tug') { call('pbp.fight.tug', t, { thrower: surnameOf(e.thrower), victim }, sb, { cue: { ev: 'punch', n }, opt: true }); return; }
          const key = last ? 'pbp.punch.big' : e.landed ? 'pbp.punch.land' : 'pbp.punch.miss';
          call(key, t, { thrower: surnameOf(e.thrower), punch: PUNCH[e.type] || 'a right hand', victim }, sb, { cue: { ev: 'punch', n }, opt: !e.landed });
        });
        // How it finished, before who it counts for. The rink is staging the same ending.
        const endKey = b.draw ? 'fight.draw' : b.ending ? `fight.${b.ending}` : '';
        if (endKey) { const l = pick(endKey); if (l) { say(l, t, sb, null, null, { cue: { ev: 'end' } }); said++; } }
        // what it did to him, by name
        if (b.loserWound) call('fight.wound', t, { wound: b.loserWound, victim: b.loser }, sb, { opt: 'colour' });
        if (b.winnerWound && nrng() < 0.5) call('fight.wound.winner', t, { wound: b.winnerWound }, sb, { opt: 'colour' });
        const resKey = b.draw ? 'fight.result.draw' : b.hurt ? 'fight.result.hurt' : 'fight.result';
        say(pick(resKey, 'fight.result'), t, sb, fightFx(b), null, playMeta(b, 'fight', b.winnerTeam, { player: b.winner || '', loser: b.loser || '' })); said++;
        call('pbp.fight.box', t, null, sb, { cue: { ev: 'box' } });
        colour(b.draw ? ['colour.fight.draw', 'colour.fight'] : 'colour.fight', t, { winner: b.winner || '', loser: b.loser || '' }, sb, 0.7);
        if (!b.hurt) boxes.push({ against: b.loserTeam, until: b.clock - 5 * 60 });
        if (b.draw) boxes.push({ against: b.winnerTeam, until: b.clock - 5 * 60 });
        break;
      }

      // Everybody goes. The booth calls the pile, two or three of the pairs, then the
      // goalies, who are the reason anybody will remember it.
      case 'brawl': {
        const gd = gameday(b, idx);
        const pairs = Array.isArray(b.pairs) ? b.pairs : [];
        const fighters = pairs.map((p) => p.fighters.join(' and ')).join(', ');
        const bt = { ...t, fighters, team: b.teams?.[0] || '', opp: b.teams?.[1] || '' };
        say(pick('brawl'), bt, sb, null, gd, playMeta(b, 'brawl', b.teams?.[0] || '')); said++;
        call('pbp.brawl.drop', bt, null, sb, { cue: { ev: 'drop' } });
        pairs.slice(0, 3).forEach((p, n) => {
          call(p.draw ? 'pbp.brawl.pair.even' : 'pbp.brawl.pair', bt, { winner: p.winner, loser: p.loser, wound: p.loserWound || 'a bad cut' }, sb, { cue: { ev: 'pair', n }, opt: n > 0 });
        });
        const g = b.goalies;
        if (g) {
          call('pbp.brawl.goalies', bt, { winner: g.winner, loser: g.loser }, sb, { cue: { ev: 'goalies' } });
          call(g.draw ? 'brawl.goalies.even' : 'brawl.goalies', bt, { winner: g.winner, loser: g.loser, wound: g.loserWound || 'a bloody nose' }, sb, { cue: { ev: 'goaliesEnd' } });
        }
        call('pbp.brawl.end', bt, null, sb, { cue: { ev: 'end' } });
        say(pick('brawl.result'), bt, sb); said++;
        for (const p of pairs) for (const name of p.fighters) if (!(p.hurt && name === p.loser)) boxes.push({ against: p.sides?.[name] || '', until: b.clock - 5 * 60 });
        break;
      }

      // The violent beats carry a Gameday payload for the same reason a goal does:
      // the rink is supposed to be showing what the announcer is describing, and a
      // league where men are carried off and occasionally killed cannot have those
      // be the only calls the ice sits still through.
      case 'boards': {
        // He carries it, the hitter sees him, then the hit itself as it lands.
        // What the hit does is decided here and rides the payload, so the line that says the
        // glass went is the hit the rink breaks it on.
        const gd = gameday(b, idx);
        const hurt = beats[idx] && beats[idx].type === 'injury' && beats[idx].player === b.victim;
        const style = b.hitStyle || 'shoulder';
        gd.shatter = style === 'glass' && nrng() < 0.5;
        gd.helmetOff = (style === 'elbow' || style === 'behind' || hurt) && nrng() < (hurt ? 0.8 : 0.5);
        // (an open-ice cross-check isn't along the wall)
        call(style === 'crosscheck' ? 'pbp.hit.carry.open' : 'pbp.hit.carry', t, null, sb, null, gd);
        call('pbp.hit.line', t, null, sb, { cue: { ev: 'line' } });
        say(pick(`boards.${style}`, 'boards'), t, sb, null, null, { cue: { ev: 'impact' } }); said++;
        if (gd.shatter) call('pbp.hit.shatter', t, null, sb);
        else if (style === 'glass') call('pbp.hit.glass', t, null, sb, { opt: true });
        if (gd.helmetOff) call('pbp.hit.helmet', t, null, sb, { opt: true });
        else if (nrng() < 0.4) call('pbp.hit.stick', t, null, sb, { opt: true });
        if (hurt) call('pbp.hit.down', t, null, sb);
        else if (nrng() < 0.5) call('pbp.hit.up', t, null, sb, { cue: { ev: 'up' }, opt: true });
        pendingHit = { hitter: b.hitter, victim: b.victim, hurt };
        break;
      }

      // A slash. Play goes on unless the arm went up; the penalty beat after it says the rest.
      case 'slash': {
        const gd = gameday(b, idx);
        call('pbp.slash', t, null, sb, null, gd);
        say(pick(`slash.${b.slashAt || 'hands'}`, 'slash.hands'), t, sb, null, null, { cue: { ev: 'impact' } }); said++;
        // (one the referee missed is brought up at the next stoppage, and run back if the
        // picture missed it too)
        if (!b.caught) { call('pbp.slash.missed', t, null, sb, { cue: { ev: 'missed' } }); pendingHit = { hitter: b.hitter, victim: b.victim, hurt: false, slash: true }; }
        break;
      }

      // Then the wound, by name, so a viewer reading text knows as much as one watching the
      // arm come off.
      case 'injury':
        say(pick('injury'), t, sb, injuryFx(b), gameday(b, idx), playMeta(b, 'injury', otherSide(b.teamName), { player: b.player || '', sever: !!b.sever })); said++;
        if (pendingHit && pendingHit.hurt && pendingHit.victim === b.player) recallHit('pbp.hit.recall.hurt', t, sb);
        call('pbp.injury.mates', t, null, sb, { opt: true });
        call('pbp.injury.medics', t, null, sb, { cue: { ev: 'medics' } });
        if (b.wound) { say(pick(b.sever ? 'injury.sever' : 'injury.wound'), t, sb); said++; }
        call('pbp.injury.load', t, null, sb, { opt: true });
        call('pbp.injury.off', t, null, sb, { cue: { ev: 'off' } });
        colour('colour.injury', t, { player: b.player || '' }, sb, 0.5);
        break;

      case 'death':
        pendingHit = null;
        say(pick('death'), t, sb, deathFx(b), gameday(b, idx), playMeta(b, 'death', otherSide(b.teamName), { player: b.player || '' })); said++;
        call('pbp.death.still', t, null, sb, { cue: { ev: 'still' } });
        colour('colour.death', t, { player: b.player || '' }, sb, 0.8);
        if (b.wound) { say(pick('death.wound'), t, sb); said++; }
        // Sim v2 reprints him. The booth says how long the vat will be.
        if (b.reprintSlots) {
          const days = Math.max(1, Math.round(b.reprintSlots / (ctx.slotsPerDay || 8)));
          const line = vpick('death.vat');
          if (line) { say(line, { ...t, player: b.player || '', team: b.teamName || '', days: String(days) }, sb); said++; }
        }
        call('pbp.death.helmets', t, null, sb, { cue: { ev: 'helmets' } });
        call('pbp.death.officials', t, null, sb, { opt: true });
        call('pbp.death.stretcher', t, null, sb, { opt: true });
        break;

      case 'scrum':
        say(pick('scrum'), t, sb, null, gameday(b, idx)); said++;
        call('pbp.scrum.cover', t, null, sb, { opt: true });
        call('pbp.scrum.whistle', t, null, sb, { cue: { ev: 'whistle' } });
        call('pbp.scrum.shove', t, null, sb, { opt: true });
        call('pbp.scrum.apart', t, null, sb, { opt: true });
        break;

      case 'pull':
        say(pick('pull'), t, sb, null, gameday(b, idx)); said++;
        call('pbp.pull.bench', t, { goalie: goalieOf[b.teamName] || 'the goalie' }, sb);
        call('pbp.pull.extra', t, null, sb, { cue: { ev: 'extra' } });
        break;

      case 'shootout_start':
        say(pick('shootout.intro'), t, bug('SO', b.awayScore, b.homeScore)); said++;
        break;

      case 'shootout':
        say(pick(b.scored ? 'shootout.score' : 'shootout.miss'), t,
          bug(`SO ${b.soAway}-${b.soHome}`, b.awayScore, b.homeScore)); said++;
        break;

      case 'shootout_end':
        say(pick('shootout.winner'), t, bug('SO FINAL', b.awayScore, b.homeScore)); said++;
        break;

      case 'final':
        break;   // called below off the settled score, not the beat

      default:
        break;
    }
    // Now and then the picture goes up to the booth after a big moment (facts.js boothCuts): the
    // two of them on camera, and back to the ice.
    if (ctx.boothCut?.beat === b) ctx.desk?.('booth_cut', b, sb, ctx.boothCut);
  }

  // ── final ─────────────────────────────────────────────────────────────────
  const winName = leader();
  const finalTok = {
    announcer, away: away.name, home: home.name, awayScore, homeScore,
    leader: winName, lead: Math.abs(homeScore - awayScore),
    section: 'FINAL', sectionOrd: 'FINAL', clock: '0:00',
  };
  const finalBug = bug('FINAL', awayScore, homeScore);
  say(pick(...(ws ? ['cup.final', 'final'] : ['final'])), finalTok, finalBug, {
    overlayType: 'sportsfx', kind: ws ? 'champion' : 'gamewin',
    winner: winName, loser: winName === away.name ? home.name : away.name,
    winScore: winName === away.name ? awayScore : homeScore,
    loseScore: winName === away.name ? homeScore : awayScore,
    away: away.name, home: home.name, awayScore, homeScore,
    label: ws ? 'Coldwater Cup Champions' : '',
    duration: ws ? 5.4 : 4.4,
  }, null, winName ? { ...playMeta({ awayScore, homeScore }, 'final', winName, { champion: !!ws }), ...(ws ? { song: 'ksab7_cup_champions' } : {}) } : null);
  // Cup night: the Cup comes out to the champions, the captain lifts it and they skate it round
  // (rink/director.js stageCrown). Its payload names the captain (the centre) and the night's
  // best man on the winning side, by goals and then assists.
  if (ws && winName) {
    const W0 = winName === away.name ? away : home;
    const sk = W0.skaters || [];
    const best = [...sk].sort((x, y) => (y.goals * 2 + y.assists) - (x.goals * 2 + x.assists))[0];
    const captain = (sk.find((s) => s.pos === 'C') || sk[0] || {}).name || '';
    const mvp = best && (best.goals || best.assists) ? { name: best.name, goals: best.goals, assists: best.assists } : null;
    // who lifts it, in turn: the captain, the player of the final, the goalie (cupStars)
    const stars = cupStars(captain, mvp, W0.goalie, sk);
    say(pick('cup.crown'), finalTok, finalBug, null,
      { sport: 'hockey', type: 'crown', cup: true, final: ctx.sport?.season?.finalName || 'Coldwater Cup',
        awayTeam: away.name, homeTeam: home.name, awayAbbr, homeAbbr, clubsRev, awayScore, homeScore,
        awayColours: away.profile?.colours || null, homeColours: home.profile?.colours || null,
        winner: winName, captain, mvp, stars,
        skaters: sk.map((s) => s.name), goalie: W0.goalie || '' });
    // THE CHAMPIONS ON THE ICE. While the rink celebrates (the gloves off, the pile, the handshake
    // line, then the Cup passed down the stars), the booth says how they won it, the game and the
    // season, gives the losers a word, and calls each man as he lifts it. These draw from the
    // venue's stream (ctx.xpick), so the outro and every line before stay as they were.
    const xp = ctx.xpick;
    if (xp) {
      const L0 = W0 === away ? home : away;
      let decider = null, was = 0;
      const tally = {};
      for (const b of beats) {
        if (b.type !== 'goal') continue;
        tally[b.teamName] = (tally[b.teamName] || 0) + 1;
        const lead = (tally[winName] || 0) - (tally[L0.name] || 0);
        if (lead > 0 && was <= 0 && b.teamName === winName) decider = b;
        // a lead given back undoes the decider: a final the winner led, lost the lead in and
        // took in the shootout had no deciding goal, and the nodecider lines are for it
        if (lead <= 0) decider = null;
        was = lead;
      }
      const seed = ctx.seasonState?.finalistA === winName ? 1 : ctx.seasonState?.finalistB === winName ? 2 : null;
      const tok = {
        ...finalTok, ...boothTok, loser: L0.name, score: `${Math.max(awayScore, homeScore)} to ${Math.min(awayScore, homeScore)}`,
        decider: decider?.shooter || '', deciderOrd: decider?.section === 'OT' ? 'overtime' : decider?.section || '',
        mvp: mvp?.name || captain || winName, mvpLine: nightSaid(mvp), record: recordOf(winName),
        seedSaid: seed === 1 ? 'the top seed' : seed === 2 ? 'the second seed' : 'the underdog',
        captain: stars[0] || captain, star2: stars[1] || stars[0] || '', star3: stars[2] || stars[1] || stars[0] || '',
        nick: 'Golden Goose Cup',
      };
      const exchange = (line) => {
        if (!line) return;
        String(line).split(/\s*\|\|\s*/).forEach((t, i) => {
          const s = cap(t.trim().replace(/\{(\w+)\}/g, (m, w) => (w in tok ? String(tok[w] ?? '') : m)));
          if (s) say(i % 2 === 1 && analyst ? `${analyst} says, "${s.replace(/"/g, "'")}"` : s, {}, finalBug);
        });
      };
      exchange(xp(decider ? 'cup.celebrate.game' : 'cup.celebrate.game.nodecider', 'cup.celebrate.game.nodecider'));
      exchange(xp('cup.celebrate.season'));
      exchange(xp('cup.celebrate.loser'));
      exchange(xp('cup.lift'));
      if (stars.length > 1) exchange(xp('cup.pass'));
    }
  }
  // (on Cup night the colour man's had his say over the celebration, and a night's sign-off about
  // tomorrow would be wrong after the last game of the season)
  // How it ended, from the booth on camera: what decided it, the overtime or the shootout, who won
  // it. It stands in for the colour man's last word; a final has the Cup celebration instead.
  const boothEnd = !ws && !!ctx.desk?.('booth_end', 'end', finalBug);
  if (!boothEnd && !(ws && winName && ctx.xpick)) colour('colour.final', finalTok, null, finalBug);
  // what tonight did to the season's story, and the show that has the rest
  if (!ws) boothSay(ctx.booth?.end?.(winName), finalBug);
  ctx.desk?.('close', 'end', finalBug);
  const outroId = ctx.lastId();
  say(pick(...(ws ? ['cup.outro', 'outro'] : ['outro'])), finalTok, finalBug, null, null, ws ? { song: 'ksab7_cup_close' } : null);
  return { outroId, lines: said + colourLines };
}

// Who lifts the Cup on Cup night, in turn: the captain, the player of the final, the goalie, and the
// next man down the line-up if two of those are one man. Three at most, each once.
export function cupStars(captain, mvp, goalie, skaters = []) {
  const out = [];
  const put = (n) => { if (n && !out.includes(n) && out.length < 3) out.push(n); };
  put(captain); put(mvp?.name); put(goalie);
  for (const sk of skaters) put(sk?.name);
  return out;
}
// The player of the final's night in words: "two goals and an assist", "three assists".
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
export function nightSaid(m) {
  if (!m) return 'a big night';
  const n = (k, one, many) => (k === 1 ? `a${one === 'assist' ? 'n' : ''} ${one}` : `${WORDS[k] || k} ${many}`);
  const parts = [m.goals ? n(m.goals, 'goal', 'goals') : '', m.assists ? n(m.assists, 'assist', 'assists') : ''].filter(Boolean);
  return parts.join(' and ') || 'a big night';
}

export default narrate;
