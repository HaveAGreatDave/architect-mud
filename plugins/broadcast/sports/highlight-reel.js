// THE REEL. Which plays a highlight show runs back, in what order, and what the card on each says.
// Docs: docs/systems-broadcast.md, "The highlight shows".
//
// Every play worth a second look is a candidate, with a LOOK: what the picture is of (a goal, a
// glove save, a man going into the boards, two men throwing punches). A cut is the best few of
// them with no look twice running, which is what a tape room does without thinking and what the
// show got badly wrong while it took the first four things that happened: one hockey game in
// three ran two fights back to back. `cutReel` tries every cut there is, so it's the best one
// under the rules and not the first that would do.
//
// The plays are the ones that went out. `tape(beat, i)` hands over the payload the broadcast sent
// for a beat, its cues and its dice with it, so the view stages the same play again to the step
// (hockey's is kept as the narrator makes it, index.js `_tapeOf`; Deadball's is worked out from the
// game and the seed it aired on). A play with no tape isn't shown.
//
// Pure: regress cuts reels from made-up games.

import { bigStrikeout } from '../../../client/game/js/panels/diamond/timing.js';

const ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const NUM = ['nothing', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const num = (n) => NUM[n] ?? String(n);
const ordinal = (n) => ORD[n] || `${n}th`;

// How long a replay of each look runs (s): real speed once, then slowed down from somewhere else.
export const REEL_SECS = Object.freeze({
  goal: 18, save: 15, post: 15, hit: 15, fight: 17, death: 12,
  homer: 18, bat: 18, strikeout: 15, doubleplay: 18, catch: 18, steal: 15,
});
// How many of one look a game's cut may have, and a whole show. A look with no limit still never
// runs twice in a row.
const PER_GAME = Object.freeze({ fight: 1, death: 1, steal: 1, post: 1, doubleplay: 1 });
const PER_SHOW = Object.freeze({ fight: 2, death: 1, post: 2 });
// what a second one in a game is marked down by: goals and home runs are what people came for
const OFTEN = Object.freeze({ goal: 0.4, homer: 0.6 });

// ── the candidates ───────────────────────────────────────────────────────────────
const GOOD_CHANCE = { breakaway: 3.5, post: 3.1, glove: 2.9, pad: 2.3 };
const HIT_WEIGHT = { glass: 3.1, crosscheck: 3.0, behind: 2.8, hip: 2.8, elbow: 2.6, shoulder: 2.5 };
const CHANCE_SAID = { breakaway: 'BREAKAWAY STOPPED', post: 'OFF THE POST', glove: 'GLOVE SAVE', pad: 'PAD SAVE' };
const HIT_SAID = { glass: 'INTO THE GLASS', crosscheck: 'CROSS-CHECK', behind: 'HIT FROM BEHIND', hip: 'HIP CHECK', elbow: 'ELBOW', shoulder: 'BIG HIT' };
const POSITION = ['', 'pitcher', 'catcher', 'first baseman', 'second baseman', 'third baseman', 'shortstop', 'left fielder', 'centre fielder', 'right fielder'];
const GREAT = new Set(['diving', 'leaping', 'sliding', 'rail']);

// { i, look, kind, weight, player, team, other, when, clock, label, score, chips, tok, ... }, in the
// order they happened. `kind` picks the hosts' lines (`replay.<kind>`, then `replay.<look>`).
// `decider` is the play after which the winner was ahead for good.
export function candidatesOf(sport, game) {
  const out = (sport === 'hockey' ? hockey : baseball)(game);
  const d = deciderOf(sport, game);
  if (d >= 0) {
    let c = out.find((x) => x.i === d);
    // (the winner of a one-run game may be a walk or a ground ball, which nobody would show otherwise)
    if (sport !== 'hockey' && !['homer', 'bat', 'steal'].includes(c?.look)) {
      const at = out.indexOf(c);
      if (at >= 0) out.splice(at, 1);
      c = batPlay(game, game.beats[d], d, 'bat');
      if (c) { out.push(c); out.sort((x, y) => x.i - y.i); }
    }
    if (c) {
      const b = game.beats[d], ot = b.section === 'OT' || /^\dOT$/.test(b.section || '');
      c.must = true; c.weight += 3;
      if (!c.special) c.kind = b.walkoff ? 'walkoff' : ot ? 'ot' : 'decider';
      c.tag = b.walkoff ? 'WALK-OFF' : ot ? 'OVERTIME WINNER' : 'THE WINNER';
    }
  }
  return out;
}

function deciderOf(sport, game) {
  const winA = game.awayScore > game.homeScore;
  if (game.awayScore === game.homeScore) return -1;
  let at = -1;
  (game.beats || []).forEach((b, i) => {
    const scores = sport === 'hockey' ? b.type === 'goal' : (b.type === 'atbat' || b.type === 'run') && b.awayScore != null;
    if (!scores) return;
    const lead = (b.awayScore ?? 0) - (b.homeScore ?? 0);
    if (!(winA ? lead > 0 : lead < 0)) at = -1;
    else if (at < 0) at = i;
  });
  return at;
}

const scoreSaid = (a, h) => `${num(Math.max(a, h))} to ${num(Math.min(a, h))}`;

function hockey(game) {
  const out = [], beats = game.beats || [], goals = new Map();
  const away = game.away?.name, home = game.home?.name, otherOf = (t) => (t === away ? home : away);
  beats.forEach((b, i) => {
    const sec = b.section || '', ot = /OT$/.test(sec), a = b.awayScore ?? 0, h = b.homeScore ?? 0;
    const when = ot ? 'overtime' : `${sec} period`.trim(), close = Math.abs(a - h) <= 1, late = ot || sec === '3rd';
    const base = { i, when, clock: b.clockStr || '', section: ot ? 'OVERTIME' : sec.toUpperCase(), score: [a, h] };
    const tok = { clock: b.clockStr || '', goalie: b.goalie || '', assist: b.assist || '', shot: b.shotLabel || '', scoreThen: scoreSaid(a, h) };
    if (b.type === 'goal' && b.shooter) {
      const n = (goals.get(b.shooter) || 0) + 1;
      goals.set(b.shooter, n);
      const mine = b.teamName === away ? a - h : h - a, tied = mine === 0, ahead = mine === 1;
      const hat = n === 3, lateOne = sec === '3rd' && (tied || ahead);
      out.push({ ...base, look: 'goal', kind: hat ? 'hattrick' : lateOne ? 'late' : 'goal', special: hat, weight: b.strength === 'en' ? 1 : 4 + (hat ? 3.6 : 0) + (lateOne ? 2.2 : 0) + (b.strength === 'sh' ? 1.2 : 0) + (ot ? 2 : 0),
        player: b.shooter, team: b.teamName, other: otherOf(b.teamName), tied, label: hat ? 'HAT TRICK' : b.strength === 'pp' ? 'POWER PLAY GOAL' : b.strength === 'sh' ? 'SHORT-HANDED GOAL' : 'GOAL',
        chips: [b.shotLabel && ['SHOT', b.shotLabel], b.assist && ['FROM', b.assist], ['BEATS', b.goalie || 'an empty net']],
        tok: { ...tok, nth: ordinal(n), many: n > 1 ? num(n) : '', power: b.strength === 'pp' ? 'yes' : '', short: b.strength === 'sh' ? 'yes' : '' } });
    } else if (b.type === 'chance' && GOOD_CHANCE[b.kind] && b.shooter) {
      const post = b.kind === 'post';
      if (!post && !b.goalie) return;
      out.push({ ...base, look: post ? 'post' : 'save', kind: post ? 'post' : b.kind === 'breakaway' ? 'breakaway' : 'save', weight: GOOD_CHANCE[b.kind] + (late && close ? 1.3 : 0) + (b.strength === 'pp' ? 0.3 : 0),
        player: post ? b.shooter : b.goalie, team: post ? b.teamName : otherOf(b.teamName), other: post ? otherOf(b.teamName) : b.teamName, label: CHANCE_SAID[b.kind],
        chips: [b.shotLabel && ['SHOT', b.shotLabel], [post ? 'AGAINST' : 'ROBS', post ? b.goalie || 'an empty net' : b.shooter]], tok: { ...tok, shooter: b.shooter, hand: b.kind === 'glove' ? 'glove' : 'pad' } });
    } else if (b.type === 'boards' && b.hitter && b.victim) {
      const nx = beats[i + 1], hurt = !!nx && nx.type === 'injury' && nx.player === b.victim;
      // (a man who's hurt is a hit to look at again, and nobody jokes over it)
      out.push({ ...base, look: 'hit', kind: hurt ? 'hit.hurt' : 'hit', weight: (HIT_WEIGHT[b.hitStyle] ?? 2.5) + (hurt ? 1.4 : 0) + (late && close ? 0.3 : 0), grave: hurt,
        player: b.hitter, team: b.hitterTeam || '', other: b.victimTeam || '', loser: b.victim, label: HIT_SAID[b.hitStyle] || 'BIG HIT',
        chips: [['ON', b.victim], hurt && nx.wound ? ['HURT', nx.wound] : null], tok: { ...tok, victim: b.victim, wound: hurt ? nx.wound || '' : '' } });
    } else if (b.type === 'fight' && b.winner && !b.draw) {
      out.push({ ...base, look: 'fight', kind: 'fight', weight: 3 + (b.hurt ? 0.6 : 0) + (b.ending === 'knockdown' ? 0.4 : 0), player: b.winner, team: b.winnerTeam || '', other: b.loserTeam || '', loser: b.loser || '', label: 'THE FIGHT',
        chips: [['BEAT', b.loser || ''], ['LANDED', String((b.exchange || []).filter((e) => e.landed && e.thrower === b.winner).length)]], tok: { ...tok, victim: b.loser || '', punches: num((b.exchange || []).filter((e) => e.landed && e.thrower === b.winner).length) } });
    } else if (b.type === 'death' && b.player) {
      out.push({ ...base, look: 'death', kind: 'death', weight: 6, grave: true, player: b.player, team: b.teamName || '', other: otherOf(b.teamName), label: 'KILLED ON THE ICE', chips: [], tok });
    }
  });
  return out;
}

const whenBall = (b) => `${b.half === 'top' ? 'top' : 'bottom'} of the ${ordinal(b.inning)}`;
const HIT_NAME = { single: 'SINGLE', double: 'DOUBLE', triple: 'TRIPLE', walk: 'WALK', sacfly: 'SAC FLY', productout: 'RUN SCORES', groundout: 'RUN SCORES', flyout: 'RUN SCORES', error: 'ERROR', hitbypitch: 'HIT BY PITCH' };
const onBase = (bases) => (Array.isArray(bases) ? bases.filter(Boolean).length : 0);

function baseOf(game, b, i) {
  const a = b.awayScore ?? 0, h = b.homeScore ?? 0;
  return { i, when: whenBall(b), clock: '', section: `${b.half === 'top' ? 'TOP' : 'BOTTOM'} ${b.inning}`, score: [a, h], team: b.battingName, other: b.fieldingName };
}
const ballTok = (b, was) => {
  const a = b.awayScore ?? 0, h = b.homeScore ?? 0, on = onBase(was);
  return { pitcher: b.pitcher || '', batter: b.batter || '', scoreThen: scoreSaid(a, h), rbi: b.rbi ? num(b.rbi) : '', men: on === 3 ? 'the bases loaded' : on === 2 ? 'two on' : on === 1 ? 'a man on' : '', outs: num(b.outs ?? 0) };
};
function batPlay(game, b, i, look) {
  if (!b || b.type !== 'atbat' || !b.batter) return null;
  return { ...baseOf(game, b, i), look, kind: look, weight: 2, player: b.batter, label: HIT_NAME[b.kind] || 'RUN SCORES', chips: [['OFF', b.pitcher || ''], b.rbi ? ['RBI', String(b.rbi)] : null], tok: { ...ballTok(b, null), hit: ['single', 'double', 'triple'].includes(b.kind) ? b.kind : '' } };
}

function baseball(game) {
  const out = [];
  let was = [false, false, false], wa = 0, wh = 0;
  (game.beats || []).forEach((beat, i) => {
    // (two men of one name, one on each side: nobody's called hitting it off himself)
    const b = beat.pitcher && beat.pitcher === beat.batter ? { ...beat, pitcher: '' } : beat;
    if (b.type === 'half_start') { was = [false, false, false]; return; }
    if (b.type !== 'atbat' && b.type !== 'run') return;
    const top = b.half === 'top', a = b.awayScore ?? wa, h = b.homeScore ?? wh;
    const before = top ? wa - wh : wh - wa, now = top ? a - h : h - a, close = Math.abs(a - h) <= 2, late = b.inning >= 7;
    const base = baseOf(game, b, i), tok = ballTok(b, was), tied = now === 0 && before < 0, lead = now > 0 && before <= 0, swing = late && (tied || lead);
    const bases = was;
    was = b.bases || [false, false, false]; wa = a; wh = h;
    if (b.type === 'run') {
      const steal = b.kind === 'steal' || (b.kind === 'doublesteal' && !b.out), caught = b.kind === 'caughtstealing' || b.kind === 'pickoff';
      if (!b.runner || !(steal || caught)) return;
      out.push({ ...base, look: 'steal', kind: steal ? 'steal' : 'caught', weight: 2.7 + (late && close ? 1 : 0), player: b.runner, ...(caught ? { team: b.battingName } : {}), label: steal ? 'STOLEN BASE' : b.kind === 'pickoff' ? 'PICKED OFF' : 'CAUGHT STEALING',
        chips: [['BASE', ordinal(b.base || 2).toUpperCase()]], tok: { ...tok, base: ordinal(b.base || 2) } });
      return;
    }
    if (!b.batter) return;
    if (b.kind === 'homerun') {
      const slam = (b.rbi || 0) >= 4;
      out.push({ ...base, look: 'homer', kind: slam ? 'grandslam' : swing ? 'late' : 'homer', special: slam, tied, weight: 3.8 + (b.rbi || 1) * 0.5 + (slam ? 3 : 0) + (swing ? 2 : 0), player: b.batter, label: slam ? 'GRAND SLAM' : 'HOME RUN', ball: true,
        chips: [['OFF', b.pitcher || '']], tok: { ...tok, runs: num(b.rbi || 1) } });
    } else if (['double', 'triple', 'single'].includes(b.kind) && (b.rbi || b.kind === 'triple')) {
      out.push({ ...base, look: 'bat', kind: swing ? 'late' : 'bat', tied, weight: ({ triple: 3.4, double: 2.4, single: 1.6 })[b.kind] + (b.rbi || 0) * 0.6 + (swing ? 2 : 0), player: b.batter, label: `${b.rbi > 1 ? `${b.rbi}-RUN ` : b.rbi ? 'RBI ' : ''}${HIT_NAME[b.kind]}`, ball: true,
        chips: [['OFF', b.pitcher || '']], tok: { ...tok, hit: b.kind } });
    } else if (b.kind === 'strikeout' && b.pitcher && bigStrikeout({ kind: 'strikeout', outs: b.outs, basesBefore: bases, inning: b.inning, awayScore: a, homeScore: h })) {
      out.push({ ...base, look: 'strikeout', kind: 'strikeout', weight: 2 + onBase(bases) * 0.5 + (late && close ? 1.4 : 0), player: b.pitcher, team: b.fieldingName, other: b.battingName, label: 'STRIKEOUT', ball: true,
        chips: [['GETS', b.batter], onBase(bases) ? ['LEFT ON', String(onBase(bases))] : null], tok: { ...tok, victim: b.batter } });
    } else if (b.kind === 'doubleplay' || b.kind === 'tripleplay') {
      out.push({ ...base, look: 'doubleplay', kind: 'doubleplay', weight: (b.kind === 'tripleplay' ? 7 : 2.8) + (late && close ? 1 : 0), player: b.batter, team: b.fieldingName, other: b.battingName, label: b.kind === 'tripleplay' ? 'TRIPLE PLAY' : 'DOUBLE PLAY', ball: true,
        chips: [['OFF THE BAT OF', b.batter]], tok });
    } else if (b.out) {
      // a great catch is in the ball's own numbers, which only the tape has: `finish` keeps it if it was one
      out.push({ ...base, look: 'catch', kind: 'catch', maybe: true, weight: 3.6 + (late && close ? 1.2 : 0), player: b.batter, team: b.fieldingName, other: b.battingName, label: 'THE CATCH', ball: true, chips: [['ROBS', b.batter]], tok: { ...tok, victim: b.batter } });
    }
  });
  return out;
}

// What the tape adds to a candidate, or null for one that has none: the play itself, how far and how
// hard the ball was hit, the pitch it came off, and who made a catch.
export function finish(c, payload) {
  if (!payload) return null;
  const gd = { ...payload, replay: true };
  // the league's furniture stays behind, and the game's own replay with it: this is one
  for (const k of ['standings', 'leaders', 'scorerLine', 'goalieLine', 'season', 'hold', 'end', 'mound', 'warm', 'clubsRev']) delete gd[k];
  if (Array.isArray(gd.cues)) gd.cues = gd.cues.filter((x) => x.ev !== 'replay' && x.ev !== 'live');
  const out = { ...c, gd, chips: (c.chips || []).filter(Boolean), tok: { ...c.tok } };
  const play = payload.play, last = payload.pitches?.[payload.pitches.length - 1];
  if (c.maybe) {
    if (!play || !GREAT.has(play.g)) return null;
    const at = POSITION[play.f?.[0]] || 'fielder', how = play.g === 'rail' ? 'reaching' : play.g;
    out.label = play.g === 'leaping' ? 'HIT TAKEN AWAY' : play.g === 'rail' ? 'AT THE RAIL' : play.g === 'sliding' ? 'SLIDING CATCH' : 'DIVING CATCH';
    if (play.t === 'gb') out.label = 'DIVING STOP';
    out.player = c.team; out.fielder = at;
    Object.assign(out.tok, { fielder: at, how, ground: play.t === 'gb' ? 'yes' : '', wall: play.g === 'leaping' ? 'yes' : '' });
    out.chips = [[play.t === 'gb' ? 'STOP BY' : 'CATCH BY', `the ${at}`], ['ROBS', c.tok.victim]];
    if (play.g === 'leaping') out.weight += 1;
    delete out.maybe;
  }
  if (play && c.look === 'homer') { out.weight += Math.max(0, ((play.d || 0) - 420) / 40); out.chips.unshift(['DISTANCE', `${play.d} FT`]); out.tok.feet = String(play.d || ''); }
  if (play && (c.look === 'homer' || c.look === 'bat')) { out.chips.push(['OFF THE BAT', `${play.ev} MPH`]); out.tok.mph = String(play.ev || ''); }
  if (last && c.look === 'strikeout') { out.chips.push([String(last.type || '').toUpperCase(), `${last.velo} MPH`]); Object.assign(out.tok, { pitch: String(last.type || '').toLowerCase(), velo: String(last.velo || ''), looking: last.result === 'called' ? 'yes' : '' }); }
  if (last && c.look === 'homer') out.tok.pitch = String(last.type || '').toLowerCase();
  out.chips = out.chips.filter((x) => x && x[1]);
  return out;
}

// ── the cut ───────────────────────────────────────────────────────────────────────
// The best `max` of `list` in the order given, with no look twice running, `last` (the look the
// show ran before this) included. `counts` is how many of each look the show's already run, `rand`
// a stream that settles near ties so two editions don't cut a game the same way.
// `must` plays are in it whenever a cut with them can be made.
export function cutReel(list, { max = 4, last = '', counts = {}, rand = null, field = 14 } = {}) {
  const w = new Map(list.map((c) => [c, c.weight + (rand ? rand() * 1.6 : 0) - 0.5 * (counts[c.look] || 0)]));
  const open = list.filter((c) => (counts[c.look] || 0) < (PER_SHOW[c.look] ?? Infinity));
  // the likeliest few of each look: every cut of them is tried
  const by = {};
  for (const c of open.slice().sort((x, y) => (y.must ? 9 : 0) - (x.must ? 9 : 0) || w.get(y) - w.get(x))) (by[c.look] ??= []).push(c);
  const kept = new Set();
  for (let d = 0; kept.size < field && d < field; d++) for (const k of Object.keys(by)) if (by[k][d] && kept.size < field) kept.add(by[k][d]);
  const pool = list.filter((c) => kept.has(c));
  const best = (need) => {
    let top = null, value = -Infinity;
    const cut = [], n = {};
    const walk = (at, prev, sum) => {
      if (cut.length && sum > value && (!need || need.every((m) => cut.includes(m)))) { value = sum; top = cut.slice(); }
      if (cut.length >= max) return;
      for (let i = at; i < pool.length; i++) {
        const c = pool[i], had = n[c.look] || 0;
        if (c.look === prev || had >= (PER_GAME[c.look] ?? Infinity) || had + (counts[c.look] || 0) >= (PER_SHOW[c.look] ?? Infinity)) continue;
        cut.push(c); n[c.look] = had + 1;
        // a second look at the same thing is worth less than something else, and a third less again;
        // and a play has to be worth the time it takes
        walk(i + 1, c.look, sum + w.get(c) - had * (OFTEN[c.look] ?? 1.4) - 1.2);
        cut.pop(); n[c.look] = had;
      }
    };
    walk(0, last, 0);
    return top;
  };
  const must = pool.filter((c) => c.must);
  return (must.length && best(must)) || best(null) || [];
}
