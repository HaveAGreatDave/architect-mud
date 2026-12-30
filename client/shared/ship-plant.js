// A SHIP'S ENGINES AND GENERATORS (docs/proposals/echelon-superyacht.md "The engine room"): four machines, what each is
// doing, and what that leaves the ship able to do. Pure: no DOM, no clock, no randomness. plugins/yacht/engines.js runs
// them on the server and the engine room draws them.
//
// All four are turbines on the one power plant. The two mains turn a shaft each and the two generators light the ship.
//   cold      stopped
//   warming   run up slowly till it's hot enough to take a load; it does nothing for her yet
//   ready     turning over, and it answers the telegraph (`running`, once she's under way on it)
//   tripped   shut itself off, or somebody hit the trip. It has to be reset before it'll start
//
// ⚠ WHAT'S OUT TRAVELS IN HER ORDERS (`out`, client/shared/ship-motion.js), because every page works out where she is from
// those. With nothing wrong there's no `out` at all.
export const MACHINES = Object.freeze({
  port: Object.freeze({ kind: 'main', name: 'port engine', short: 'PORT ENGINE' }),
  stbd: Object.freeze({ kind: 'main', name: 'starboard engine', short: 'STBD ENGINE' }),
  one: Object.freeze({ kind: 'gen', name: 'number one generator', short: 'GENERATOR 1' }),
  two: Object.freeze({ kind: 'gen', name: 'number two generator', short: 'GENERATOR 2' }),
});
export const MAINS = Object.freeze(['port', 'stbd']), GENS = Object.freeze(['one', 'two']), ALL = Object.freeze([...MAINS, ...GENS]);
export const GEN_KW = 400;                 // what one generator can carry; the whole ship with every lamp on is about 360
export const WARM_MS = Object.freeze({ main: 20000, gen: 6000 });
export const THRUST_ON_ONE = 0.5;          // one generator carries the lights and half the bow thruster

const kindOf = (id) => MACHINES[id]?.kind;
export const newPlant = (gens = 'ready') => ({ port: { st: 'cold', at: 0 }, stbd: { st: 'cold', at: 0 }, one: { st: gens, at: 0 }, two: { st: gens, at: 0 } });
export const isUp = (P, id) => P[id].st === 'ready';
export const gensUp = (P) => GENS.filter((g) => isUp(P, g));
export const mainsUp = (P) => MAINS.filter((m) => isUp(P, m));

// Whatever has finished warming by `now` is ready. The ones that just came up, by name.
export function settlePlant(P, now) {
  const up = [];
  for (const id of ALL) if (P[id].st === 'warming' && now >= P[id].at) { P[id] = { st: 'ready', at: now }; up.push(id); }
  return up;
}
// Each answers null when it's done, or why it can't be: 'tripped', 'warming', 'up', 'cold', 'no power', 'fine'
export function startMachine(P, id, now) {
  const m = P[id];
  if (m.st === 'tripped') return 'tripped';
  if (m.st === 'warming') return 'warming';
  if (m.st === 'ready') return 'up';
  // a main's pumps want power before it'll turn; a generator starts off its own batteries
  if (kindOf(id) === 'main' && !gensUp(P).length) return 'no power';
  P[id] = { st: 'warming', at: now + WARM_MS[kindOf(id)] };
  return null;
}
export function stopMachine(P, id, now) { if (P[id].st === 'tripped') return 'tripped'; if (P[id].st === 'cold') return 'cold'; P[id] = { st: 'cold', at: now }; return null; }
export function tripMachine(P, id, now) { if (P[id].st === 'tripped') return 'tripped'; if (P[id].st === 'cold') return 'cold'; P[id] = { st: 'tripped', at: now }; return null; }
export function resetMachine(P, id, now) { if (P[id].st !== 'tripped') return 'fine'; P[id] = { st: 'cold', at: now }; return null; }

// What she has to do without, for her orders: { port: 1 } an engine that won't turn, `thr` how much of the bow thruster is
// left. Null with everything up.
export function outOf(P) {
  const out = {}, g = gensUp(P).length;
  for (const m of MAINS) if (!isUp(P, m)) out[m] = 1;
  if (g < GENS.length) out.thr = g ? THRUST_ON_ONE : 0;
  return Object.keys(out).length ? out : null;
}
export const sameOut = (a, b) => a === b || (!!a && !!b && a.port === b.port && a.stbd === b.stbd && a.thr === b.thr);

// ── what a page is told, and what's said of it ──
// { port: { s, left }, ... }: `left` is the milliseconds till it's warm. `running` is a generator that's up, or a main
// that's up while she's under way.
export function plantNow(P, now, underway = false) {
  const out = {};
  for (const id of ALL) {
    const m = P[id], on = m.st === 'ready' && (underway || kindOf(id) === 'gen');
    out[id] = { s: on ? 'running' : m.st, ...(m.st === 'warming' ? { left: Math.max(0, m.at - now) } : {}) };
  }
  return out;
}
export const warmthOf = (id, m) => (m.s === 'warming' ? 1 - Math.min(1, (m.left || 0) / WARM_MS[kindOf(id)]) : m.s === 'ready' || m.s === 'running' ? 1 : 0);
export const kindName = kindOf;
