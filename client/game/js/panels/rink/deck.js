// Rinkside · a play run back for a highlight show. The payload is the one the broadcast sent, dice
// (`sync`) and cues and all, so staging it again in a world of its own gives the play that aired, to the
// step. That world is run off screen, as fast as the machine will go, a slice a frame; the replay
// recorder that's in every rink world (rink/replay.js) keeps it, and the clip is what the view plays
// back, in passes (replay-deck.js), through its own renderer.
//
// The live rink isn't touched: the view's own world stands still under the clip.

import { createWorld } from './sim.js';
import { createDirector } from './director.js';
import { DT } from './rig.js';

// the ice this world skates on: nobody sees it, so it keeps no marks, only what was painted at centre
// ice (Cup night's), for the view to paint on its own
const plainIce = (out) => new Proxy({}, { get: (_, k) => (k === 'wetness' ? () => 0 : k === 'dress' ? (x) => { out.dress = x; } : () => {}), set: () => true });

const LOOK = { goal: 'goal', chance: 'save', boards: 'hit', slash: 'hit', fight: 'fight', brawl: 'fight', death: 'death' };
// s of play kept either side of the moment, and the passes over it. `on` who the camera's on: the
// puck, or the man the play's about (`main`), or whoever he did it to (`other`).
const KEPT = { goal: [4.4, 1.7], save: [3.8, 1.5], hit: [3.4, 1.7], fight: [5.0, 1.7], death: [3.0, 2.4] };
const PASSES = {
  goal: [
    { from: -3.9, to: 1.2, rate: 1, cam: 'push', label: 'REAL SPEED' },
    { from: -1.4, to: 0.5, rate: 0.45, dip: 0.28, hold: 1.0, cam: 'replay', label: 'ICE LEVEL', ring: 'main' },
    { from: -1.0, to: 0.25, rate: 0.36, cam: 'closeup', on: 'main', label: 'THE SHOOTER' },
  ],
  save: [
    { from: -3.0, to: 0.9, rate: 1, cam: 'push', label: 'REAL SPEED' },
    { from: -1.1, to: 0.5, rate: 0.42, dip: 0.24, hold: 1.0, cam: 'replay', label: 'ICE LEVEL', ring: 'main' },
    { from: -0.6, to: 0.5, rate: 0.32, cam: 'closeup', on: 'main', label: 'IN THE CREASE' },
  ],
  hit: [
    { from: -2.6, to: 1.2, rate: 1, cam: 'push', on: 'other', label: 'REAL SPEED' },
    { from: -1.1, to: 0.6, rate: 0.42, dip: 0.24, hold: 1.0, cam: 'replay', on: 'other', label: 'ALONG THE GLASS', ring: 'main' },
    { from: -0.5, to: 0.8, rate: 0.36, cam: 'closeup', on: 'other', label: 'CLOSE UP' },
  ],
  fight: [
    { from: -4.4, to: 1.1, rate: 1, cam: 'fight', on: 'main', label: 'REAL SPEED' },
    { from: -1.4, to: 0.5, rate: 0.45, dip: 0.28, hold: 0.9, cam: 'closeup', on: 'other', label: 'ICE LEVEL', ring: 'main' },
    { from: -0.6, to: 1.1, rate: 0.42, cam: 'winner', on: 'main', label: 'THE WINNER' },
  ],
  death: [
    { from: -2.6, to: 1.8, rate: 1, cam: 'push', on: 'main', label: 'REAL SPEED' },
    { from: -1.2, to: 1.2, rate: 0.4, cam: 'replay', on: 'main', label: 'SLOW MOTION' },
  ],
};
// a play that never gets where it's going is given up on after this long (s of play)
const LATEST = 45;

const nowMs = () => globalThis.performance?.now?.() ?? Date.now();

// `p` a payload. Returns { look, step(ms) → done, clip, key, passes, sounds, kits, follow(who) }, or null
// for a payload that isn't a play.
export function createRoll(p) {
  const look = LOOK[p?.type];
  if (!look) return null;
  const painted = { dress: null }, W = createWorld(plainIce(painted), 'rinkside'), sounds = [];
  const D = createDirector(W, { emit: (name, d) => { if (name === 'sfx') sounds.push({ t: W.t, d: { ...d } }); } });
  // (its own replays are off: this is one)
  W.comicReplays = () => false;
  W.replay.start = W.replay.play = () => false;
  W.xrayGore = 'off';
  if (Number.isFinite(p.sync)) W.reseed(p.sync);
  D.stage({ ...p, cues: Array.isArray(p.cues) ? p.cues.filter((c) => c.ev !== 'replay' && c.ev !== 'live') : p.cues });
  const [before, after] = KEPT[look], S = D.state, hitsAt = S.lastHit?.t;
  const R = { look, clip: null, key: null, done: false, sounds, passes: PASSES[look], kits: W.kits, painted, cup: () => !!W.final };
  const moment = () => {
    const B = S.beat;
    if (look === 'goal') return B?.scored ? W.t : null;
    if (look === 'hit' && S.lastHit && S.lastHit.t !== hitsAt) return S.lastHit.t;
    return B?.landed ? W.t : null;
  };
  function one() {
    // (the director keeps the frames of a play it means to replay: this keeps them all)
    S.recording = true; S.recordFrom = 0; S.recordUntil = Infinity;
    W.step(DT);
    if (R.key == null) R.key = moment();
    if (R.key != null && W.t >= R.key + after) { R.clip = W.replay.save(R.key - before, R.key + after); R.done = true; }
    else if (W.t > LATEST) R.done = true;
  }
  R.step = (ms) => { const t0 = nowMs(); while (!R.done && nowMs() - t0 < ms) for (let i = 0; i < 6 && !R.done; i++) one(); return R.done; };
  // The men it's about, as the clip knows them ({ seed, side, name }): the scorer, or the goalie who stopped it, or the
  // hitter, or whoever won the fight, and the man on the other end of it.
  const side = (team) => (team === p.awayTeam ? 'a' : 'h'), who = (b, name = '') => (b ? { seed: b.seed, side: b.side, name } : null);
  const man = (name) => who(S.names.a.get(name) || S.names.h.get(name), name);
  R.follow = (which) => {
    const goalie = who(W.goalie[side(p.defendingTeam)], p.goalie || ''), at = which === 'other' ? 1 : 0;
    if (look === 'goal') return [man(p.shooter), goalie][at];
    if (look === 'save') return p.kind === 'post' ? man(p.shooter) : [goalie, man(p.shooter)][at];
    if (look === 'hit') return [man(p.hitter), man(p.victim)][at];
    if (look === 'fight') return [man(p.winner), man(p.loser)][at];
    return man(p.shooter || p.player);
  };
  return R;
}
