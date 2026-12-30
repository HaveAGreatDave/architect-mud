// DEADBALL · A PLAY RUN BACK FOR A HIGHLIGHT SHOW (replay-deck.js has the clock and what a pass is). Staging a
// play is a pure function of its payload, so each pass is the play staged again in a world of its own and
// stepped to where the pass starts: at real speed on the cuts the broadcast made, then slowed down from the
// camera the game's own replay would use (diamond/replay.js replayOf), then the swing.
//
// Times are seconds from contact (anchorOf: the bat on the ball, or the pitch in the mitt).
//
// Pure: no DOM and no GL.

import { createWorld, DT } from './world.js';
import { createDirector } from './director.js';
import { castOf } from './cast.js';
import { replayOf, anchorOf, runnerShot } from './replay.js';

const LONGEST = 5.2;   // s of play: the most the real-speed pass runs on after contact

function stageIt(p, cast, emit) {
  const W = createWorld(), D = createDirector(W, emit ? { emit } : {});
  D.stage(p, cast, { motion: true });
  const tBat = anchorOf(D.log?.[D.log.length - 1]);
  return Number.isFinite(tBat) ? { W, D, tBat } : null;
}

// The passes a play gets. `S` it staged, for its plan.
function passesOf(p, S) {
  const { D, tBat } = S, L = D.play?.log || {}, spec = replayOf(p, D.play, D.log);
  const swing = p.bats === 'L' ? 'sideL' : 'side';
  const landed = Math.min(LONGEST, Math.max(1.8, (Number.isFinite(D.landAt) ? D.landAt : D.until || tBat + 3) - tBat + 0.5));
  const real = (from, to) => ({ from, to, rate: 1, shot: null, label: 'REAL SPEED' });
  const again = (label, ring, more = {}) => ({ from: Math.max(spec.from, spec.key - 1.3), to: Math.min(spec.to, spec.key + 0.7), at: spec.key, rate: 0.45, dip: 0.28, hold: ring ? 1 : 0, shot: spec.shot, focus: spec.focus, label, ring, ...more });
  const atPlate = (label = 'THE SWING', more = {}) => ({ from: -0.4, to: 0.5, rate: 0.28, shot: swing, label, ...more });
  if (p.phase === 'run') return spec ? [real(spec.from - 0.7, spec.to + 0.4), again('THE RUNNER', 'runner'), { from: spec.key - 0.9, to: spec.key + 0.5, at: spec.key, rate: 0.32, shot: (p.base | 0) === 3 ? 'third' : 'bag', label: 'AT THE BAG' }] : [];
  if (p.kind === 'strikeout') return [real(-1.9, 1.4), { from: -0.95, to: 0.7, rate: 0.4, dip: 0.22, hold: 1, shot: 'cf', label: 'CENTRE FIELD', ring: 'pitcher' }, atPlate('THE HITTER')];
  if (p.kind === 'homerun') {
    const wall = spec && typeof spec.shot === 'object';
    return [real(-1.3, landed), wall ? again('AT THE WALL') : { from: -0.7, to: 1.1, rate: 0.45, dip: 0.28, hold: 1, shot: 'cf', label: 'CENTRE FIELD', ring: 'batter' }, atPlate()];
  }
  const great = p.out && (L.fielders || []).find((f) => spec && spec.kind && Array.isArray(f.at) && !f.miss);
  if (spec && (spec.kind === 'catch' || spec.kind === 'robbed')) return [real(-0.9, Math.min(LONGEST + 1.5, spec.key + 0.9)), again('THE GLOVE', great ? 'fielder' : '', { slot: great?.slot }), atPlate('OFF THE BAT')];
  if (p.kind === 'doubleplay' || p.kind === 'tripleplay') {
    const last = (L.throws || []).filter((x) => x.catch && !x.error).pop(), end = last ? last.catch.t - tBat : null;
    return [real(-1.0, Math.max(landed, end != null ? end + 0.6 : 0)), ...(spec ? [again('AT THE BAG')] : []), ...(end != null ? [{ from: end - 0.8, to: end + 0.4, at: end, rate: 0.4, shot: 'first', label: 'AT FIRST' }] : []), atPlate('OFF THE BAT')];
  }
  // a hit: the swing again, and the run coming home on it
  const home = (L.runners || []).filter((r) => Number.isFinite(r.bags?.[4]) && r.slot != null).pop(), tHome = home ? home.bags[4] - tBat : null;
  const out = [real(-1.2, landed), { from: -0.6, to: 0.7, rate: 0.45, dip: 0.28, hold: 1, shot: 'cf', label: 'CENTRE FIELD', ring: 'batter' }];
  if (home && home.bags[3] != null) out.push({ from: tHome - 1.5, to: tHome + 0.4, at: tHome, rate: 0.5, shot: runnerShot(3, 4, 18), focus: home.slot, label: 'THE RUN' });
  out.push(atPlate());
  return out;
}

// Returns { passes, open(pass, emit) }, or null for a payload that can't be staged. `open` gives a pass's own world:
// { W, D, tBat, shot (its camera now), to(x) (step it there), mark(who) (that man's feet now, or null) }.
export function createRoll(p, cast = castOf(p)) {
  const S = p && p.sport !== 'hockey' ? stageIt(p, cast) : null;
  if (!S) return null;
  const passes = passesOf(p, S);
  S.D.stop?.();
  if (!passes.length) return null;
  return {
    cast, passes,
    open(pass, emit = null) {
      let live = 'bat', loud = false;
      const P = stageIt(p, cast, (name, d) => { if (name === 'shot') live = d; if (loud) emit?.(name, d); });
      if (!P) return null;
      const man = pass.focus != null ? (P.D.play?.bodies || []).find((b) => b.slot === pass.focus) : null;
      let shot = pass.shot;
      if (shot && typeof shot === 'object' && shot.shot === 'field') {
        shot = man ? { ...shot, track: (t) => { const a = man.spotAt(t); return Array.isArray(a) && a.every(Number.isFinite) ? [a[0], 2.2, a[2]] : null; } } : 'bag';
      }
      const slotOf = (who) => (who === 'runner' ? pass.focus : who === 'fielder' ? pass.slot : cast.find((c) => c.look?.role === who)?.look.slot);
      return {
        ...P, get shot() { return shot || live; },
        to(x) { const T = P.tBat + x; while (P.W.t + DT <= T + 1e-9) P.W.step(DT); loud = true; },
        mark(who) { const at = P.W.frame?.(slotOf(who))?.at; return Array.isArray(at) && at.every(Number.isFinite) ? at : null; },
        stop() { P.D.stop?.(); },
      };
    },
  };
}
