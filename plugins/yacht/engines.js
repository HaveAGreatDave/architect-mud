// plugins/yacht/engines.js: her engine room, and the watch who keep it.
//
// client/shared/ship-plant.js is what the four machines are and do; this runs them on the server's clock and decides when
// the watch below steps in. Anybody who may run them can start, stop, trip and reset them by hand (index.js, `engine`).
//
// ⚠ A HELMSMAN IS NEVER STUCK FOR A MECHANIC. An order from the bridge that wants engines rings down here (`ring`). With
// nobody below, the watch has them up in WARM_MS. With somebody below it's left to them for GRACE_MS, and then the watch
// does it anyway. It clears trips and shuts the mains down when they've stood idle, the same way.
//
// RAM only. The mains are cold at a restart; the generators come back as the power rows say (index.js).
import { MAINS, GENS, ALL, WARM_MS, newPlant, settlePlant, startMachine, stopMachine, tripMachine, resetMachine, outOf, sameOut, gensUp, mainsUp, isUp, plantNow, kindName } from '../../client/shared/ship-plant.js';

const QUICK_MS = 2000;            // the watch answers a ring after this
const SLOWEST_MS = 12000;         // or as long as it takes the engineer to get to the board, but never longer than this
const GRACE_MS = 30000;           // and after this when there's somebody below who could
const DARK_MS = 45000;            // no generator at all and nobody below: this long before the watch has one going
const MEND_MS = 60000;            // one thing down and nobody below
const LEFT_MS = 5 * 60000;        // somebody's below and has left it like that
const IDLE_MS = 6 * 60000;        // the mains turning over for nothing
const DO = { start: startMachine, stop: stopMachine, trip: tripMachine, reset: resetMachine };

// `below()` somebody who may run them is down there; `underway()` she's on her engines. `on` hears: heard(what, ids, by)
// for 'start', 'stop', 'trip', 'reset' and 'up' (`by` null is the watch), limits(out), power(ids up), ready(), changed(), and
// sick() when something's down that the watch will have to see to.
// `quick()` is how long the watch takes to answer a ring: the engineer's walk to the board, when there's one to walk it.
export function createEngines({ below = () => false, underway = () => false, quick = () => QUICK_MS, on = {}, now = () => Date.now() }) {
  const P = newPlant();
  let out = outOf(P), lit = gensUp(P).join(), rung = 0, answer = QUICK_MS, idle = 0, sick = 0;

  function after() {
    const next = outOf(P), g = gensUp(P);
    if (g.join() !== lit) { lit = g.join(); on.power?.(g); }
    if (!sameOut(next, out)) { out = next; on.limits?.(out); }
    on.changed?.();
  }
  // One thing done to some of them. { did: [ids], why: { id: reason } }
  function act(what, ids, by = null) {
    const did = [], why = {};
    for (const id of ids) { const no = DO[what](P, id, now()); if (no) why[id] = no; else did.push(id); }
    if (did.length) { on.heard?.(what, did, by); after(); }
    return { did, why };
  }
  const some = (ids, st) => ids.filter((id) => P[id].st === st);
  function mend(mains) {
    const hit = some(ALL, 'tripped'); if (hit.length) act('reset', hit);
    const dead = some(GENS, 'cold'); if (dead.length) act('start', dead);
    const cold = mains && gensUp(P).length ? some(MAINS, 'cold') : []; if (cold.length) act('start', cold);
  }

  return {
    act,
    get out() { return out; }, get plant() { return P; }, get rung() { return !!rung; },
    ready: () => mainsUp(P).length === MAINS.length,
    dark: () => !gensUp(P).length,
    now: () => plantNow(P, now(), underway()),
    // The bridge wants both engines. Null when they're up, else { left, below }: about how long, and who's seeing to it
    ring() {
      if (this.ready()) return null;
      const t = now(), theirs = below();
      if (!rung) { rung = t; answer = Math.max(QUICK_MS, Math.min(SLOWEST_MS, quick() || 0)); }
      const wait = theirs ? 0 : Math.max(0, rung + answer - t);
      const need = (id) => (isUp(P, id) ? 0 : P[id].st === 'warming' ? P[id].at - t : wait + WARM_MS[kindName(id)]);
      const power = gensUp(P).length ? 0 : Math.min(...GENS.map(need));
      return { left: power + Math.max(...MAINS.map(need)), below: theirs, warming: MAINS.every((m) => P[m].st !== 'cold' && P[m].st !== 'tripped') };
    },
    belay() { rung = 0; },
    // how the power rows had the generators when the server came up
    wake(up) { for (const g of GENS) P[g] = { st: up.includes(g) ? 'ready' : 'cold', at: now() }; lit = up.join(); out = outOf(P); on.limits?.(out); on.changed?.(); },
    tick() {
      const t = now(), up = settlePlant(P, t), theirs = below();
      if (up.length) { on.heard?.('up', up, null); after(); }
      if (rung && this.ready()) { rung = 0; on.ready?.(); }
      if (rung && t - rung >= (theirs ? GRACE_MS : answer)) mend(true);
      const bad = some(ALL, 'tripped').length || some(GENS, 'cold').length || (underway() && some(MAINS, 'cold').length);
      if (bad && !sick && !theirs) on.sick?.();
      sick = bad ? sick || t : 0;
      if (sick && t - sick >= (theirs ? LEFT_MS : this.dark() ? DARK_MS : MEND_MS)) mend(underway());
      idle = mainsUp(P).length && !underway() && !rung && !theirs ? idle || t : 0;
      if (idle && t - idle >= IDLE_MS) { idle = 0; act('stop', mainsUp(P)); }
    },
  };
}
