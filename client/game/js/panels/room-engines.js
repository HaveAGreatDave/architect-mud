// A SHIP'S ENGINES IN THE ROOMS THEY'RE IN (docs/systems-helm.md "The engine room"): the control board you stand at
// (form `engineboard`, client/shared/helm-console.js), and the lamps and turning shafts on the machinery
// (gl/room-engine.js plantBatch), all off the one message the server sends (`yacht_plant`, plugins/yacht/index.js).
//
// The board has a battery of its own, so in a ship with no power it's the one thing still lit, and says which key to press.
//
// It decides nothing. Every key is a typed `engine` verb, and a lamp shows what the server last said of that machine. The
// shafts turn at what the ship herself is doing (glass/ships.js), so they coast down with her when an engine trips.
import { shipPose, shipKnot } from './glass/ships.js';
import { helmBatch, helmScreens } from './gl/room-helm.js';
import { plantBatch, hasMachines, STATE_HEX } from './gl/room-engine.js';
import { createHelmScreens, SHAFT_RPM } from './helm-screens.js';
import { consoleStrip, controlAt } from './room-console.js';
import { consoleOf, helmControls } from '../../../shared/helm-console.js';
import { ALL, MACHINES } from '../../../shared/ship-plant.js';

const TURN_MS = 40;          // a turning shaft is posed this often
const WORD = { port: 'port', stbd: 'starboard', one: 'one', two: 'two' };
const SAID = { cold: 'stopped', ready: 'ready', running: 'running', tripped: 'tripped' };
/** How one machine is, in words: `m` is { s, left } and `ago` how long since it was said, ms. */
export const stateSaid = (m, ago = 0) => (!m ? 'no reading' : m.s === 'warming' ? `warming through, ${Math.max(0, Math.ceil(((m.left || 0) - ago) / 1000))} s` : SAID[m.s]);
export const statesOf = (plant) => Object.fromEntries(ALL.map((id) => [id, STATE_HEX[plant?.plant?.[id]?.s] || null]));

// What her keys show: the one that would do something lit, so the board says what to press next
const KEY_LAMP = { start: '#7ee0a2', stop: '#e6edf2', trip: '#ff5a48', reset: '#ffb04a' };
export function boardLamps(plant) {
  const out = {};
  for (const id of ALL) {
    const s = plant?.plant?.[id]?.s, up = s === 'ready' || s === 'running' || s === 'warming';
    out['start:' + id] = s === 'cold' ? KEY_LAMP.start : null; out['stop:' + id] = up ? KEY_LAMP.stop : null; out['trip:' + id] = up ? KEY_LAMP.trip : null; out['reset:' + id] = s === 'tripped' ? KEY_LAMP.reset : null;
  }
  return out;
}

/** The lamps and shafts of every room of hers you can see: `tick(rooms, plant, now)` hangs a `helmExtra` on each that has any. */
export function createMachinery() {
  const at = { port: 0, stbd: 0 }; let was = 0, posed = 0, ver = 0;
  return {
    tick(rooms, plant, now) {
      const dt = Math.min(0.25, Math.max(0, (now - was) / 1000)); was = now;
      const of = rooms.filter((r) => r.ship && r.L?.placed && hasMachines(r.L.placed)); if (!of.length) return;
      const pose = shipPose(of[0].ship), rps = { port: (pose?.port || 0) * SHAFT_RPM / 60, stbd: (pose?.stbd || 0) * SHAFT_RPM / 60 };
      // (the pair turn opposite ways, as twin screws do)
      at.port = (at.port + rps.port * dt * Math.PI * 2) % (Math.PI * 2); at.stbd = (at.stbd - rps.stbd * dt * Math.PI * 2) % (Math.PI * 2);
      const turning = Math.abs(rps.port) + Math.abs(rps.stbd) > 0.02, show = { ...statesOf(plant), turn: at }, sig = JSON.stringify(show.port + show.stbd + show.one + show.two);
      const due = turning && now - posed >= TURN_MS; if (due) posed = now;
      for (const r of of) {
        const M = r.machinery;
        if (M && M.L === r.L && M.sig === sig && !(due && r.L.placed.some((p) => p.form === 'shaftline'))) { r.helmExtra = M.extra; continue; }
        r.machinery = { L: r.L, sig, extra: { batch: plantBatch(r.L, r.L.placed, show), ver: ++ver } }; r.helmExtra = r.machinery.extra;
      }
    },
  };
}

/** The board: the same shape as createRoomHelm (panels/room-helm.js), so the walk holds you at either the same way. */
export function createEngineBoard({ ship, host, send, leave = () => {}, project = () => null }) {
  const C = consoleOf('engineboard'), CONTROLS = helmControls(C), screens = createHelmScreens(C.screens), order = C.groups.map((g) => g.m);
  let L = null, p = null, batch = null, ver = 0, sig = '', decals = null, held = false, pick = order[0], over = null;
  const DO = {
    pick: (by) => { pick = order[Math.max(0, Math.min(order.length - 1, order.indexOf(pick) + by))]; },
    does: (what) => send(`engine ${what} ${WORD[pick]}`),
    engine: (_, c) => { pick = c.m; send(`engine ${c.does} ${WORD[c.m]}`); },
    leave: () => leave(),
  };
  const act = (what, by, c) => DO[what]?.(by, c), down = new Map(), strip = consoleStrip({ host, act, down });
  const api = {
    get batch() { return batch; }, get ver() { return ver; }, get decals() { return decals; }, get held() { return held; }, get pick() { return pick; },
    place(L1, p1) {
      if (L === L1 && p === p1) return;
      L = L1; p = p1; sig = '';
      decals = helmScreens(L, p).map((S) => ({ key: 'board:' + S.id, id: S.id, src: screens.canvases[S.id], oneSided: true, holo: 1, opaque: true, quad: S.quad, n: S.n, fresh: true }));
    },
    take() { held = true; sig = ''; strip.show(C); },
    letGo() { held = false; over = null; sig = ''; strip.hide(); },
    release() {},
    key(e, k, isDown) { const h = C.hands[k]; if (!h || e.ctrlKey || e.metaKey || e.altKey) return false; if (isDown && !e.repeat) act(h.act, h.by); return true; },
    press(x, y, w, h) { const c = controlAt(CONTROLS, project, x, y, w, h); if (!c) return false; act(c.act, c.by, c); return true; },
    hover(x, y, w, h) { return (over = controlAt(CONTROLS, project, x, y, w, h)); },
    tick(now, s) {
      const pose = shipPose(ship), plant = s.plant; if (!pose || !L) return;
      const state = statesOf(plant), lamps = boardLamps(plant), show = { state, lamps, pick: held ? pick : null };
      const g = [show.pick, ...Object.values(state), ...Object.values(lamps)].join('|');
      if (g !== sig) { sig = g; batch = helmBatch(L, p, show); ver++; }
      const painted = screens.tick(now, { pose, orders: shipKnot(ship)?.o || null, way: null, dead: false, wheel: null, contacts: [], map: null, plant });
      for (const id of painted) { const d = decals.find((q) => q.id === id); if (d) d.fresh = true; }
      const m = plant?.plant?.[pick], ago = plant ? now - plant.at : 0;
      strip.say(over?.tip || `${MACHINES[pick].name[0].toUpperCase()}${MACHINES[pick].name.slice(1)}: ${stateSaid(m, ago)}`);
    },
    close() { api.letGo(); batch = null; decals = null; },
  };
  return api;
}
