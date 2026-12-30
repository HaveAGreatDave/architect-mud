// THE WORKS, RUNNING (docs/proposals/blackdamp.md, plugins/blackdamp): when each moving thing in Blackdamp's rooms is posed again,
// and how fast it's going. It decides nothing. The server says whether the plant has stopped (`works_state`) and what every pen
// reads (`works_pens`), and the engine, the reels and the rotor run up and down after that on their own.
//
// The pens draw what they were last told, eased, with a shake on it that's the same for the same pen and the same second, so a
// strip of paper that's already been drawn doesn't change as it runs down.
import { worksBatch, hasWorks, PEN_SECONDS } from './gl/works-live.js';
import { createWorksSound } from './works-sound.js';
import { eruptionAt } from '../../../shared/eruption.js';
import { CLOAKS } from '../../../shared/cloak.js';

const TAU = Math.PI * 2, REV_S = 1.08;            // seconds the crank takes to go round, which is a chuff
const EVERY = { steamengine: 33, cloakset: 50, receivers: 90, penboard: 125 };   // a form with nothing here is posed when it changes
const UP_S = 4, DOWN_S = 2.6;                     // seconds it takes to run up, and to run down
const EASE = 1.6;                                 // seconds a pen takes to get to a new reading
const KEEP = Math.ceil(PEN_SECONDS / 3) + 3;      // readings kept a pen, at one every three seconds
const noise = (i, t) => { const n = Math.floor(t), f = t - n, r = (k) => { let h = Math.imul((k | 0) + i * 7919, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 2147483648 - 1; }, s = f * f * (3 - 2 * f); return r(n) * (1 - s) + r(n + 1) * s; };

/** One board's readings as they came, and where each pen stood `s` seconds ago. */
export function createPens() {
  const log = [];   // [{ t (s), v: [..0..1], w: [..] }], newest first
  let clock = 0;
  return {
    /** `run` false while the plant's stopped: the paper stops as well as the pens */
    step(dt, run) { if (run) clock += dt; },
    said(pens) { const now = { t: clock, v: pens.map((p) => p[0] / 99), w: pens.map((p) => p[1] / 99) }; log.unshift(now); log.length = Math.min(log.length, KEEP); },
    get clock() { return clock; },
    trace(i, s) {
      const t = clock - s; if (!log.length) return Math.max(0, Math.min(1, 0.45 + 0.3 * noise(i + 40, t * 0.2) + 0.12 * noise(i, t * 2.6)));   // (nobody's said: the Room Lab)
      let k = log.findIndex((q) => q.t <= t); if (k < 0) k = log.length - 1;
      const a = log[k], b = log[k + 1] || a, f = Math.max(0, Math.min(1, (t - a.t) / EASE)), e = f * f * (3 - 2 * f), v = (b.v[i] ?? 0.1) * (1 - e) + (a.v[i] ?? 0.1) * e, w = (b.w[i] ?? 0) * (1 - e) + (a.w[i] ?? 0) * e;
      return Math.max(0, Math.min(1, v + w * (0.3 * noise(i, t * 2.6) + 0.14 * noise(i + 100, t * 6.1))));
    },
  };
}

export function createWorks() {
  const S = { g: 0, run: 1, tape: 0, rotor: 0, down: 0, pens: createPens() };
  let was = 0, ver = 0, heard = null, first = true;
  const sound = createWorksSound();
  return {
    state: S,
    tick(rooms, msg, now) {
      const dt = Math.min(0.25, Math.max(0, (now - was) / 1000)); was = now;
      const stopped = !!msg.state?.stopped, want = stopped ? 0 : 1;
      if (first) { S.run = want; S.down = 1 - want; first = false; }
      S.run = want ? Math.min(1, S.run + dt / UP_S) : Math.max(0, S.run - dt / DOWN_S);
      S.down += Math.max(-dt / 0.5, Math.min(dt / 0.35, (stopped ? 1 : 0) - S.down));
      // (it slows as anything heavy does: quick at first and then for ever)
      const k = S.run * S.run * (3 - 2 * S.run);
      S.g = (S.g - k * dt / REV_S * TAU) % (TAU * 5); S.tape += k * dt * 1.7; S.rotor = (S.rotor + k * dt * 41) % TAU;
      if (msg.pens && msg.pens !== heard) { heard = msg.pens; S.pens.said(msg.pens); }
      S.pens.step(dt, !stopped);
      for (const r of rooms) {
        const P = r.L?.placed; if (!P || !hasWorks(P)) continue;
        const M = r.works, moving = S.run > 0 || (S.down > 0.001 && S.down < 0.999);
        r.worksEvery ??= Math.min(...P.map((p) => EVERY[p.form] || Infinity), Infinity);
        const every = P.some((p) => p.form === 'valvewall') && S.down > 0 && S.down < 1 ? 33 : r.worksEvery;
        if (M && M.L === r.L && !(moving && now - M.at >= every)) { r.worksExtra = M.extra; continue; }
        r.works = { L: r.L, at: now, extra: { batch: worksBatch(r.L, P, S), ver: ++ver } }; r.worksExtra = r.works.extra;
      }
    },
    /** What it sounds like from `eye` ([x, y, z] in absolute tiles) in `room`, `s` the street view's state. */
    hear(s, room, eye, msg, now) { sound.frame({ rooms: s.interiors, room, gx: s.gx, gy: s.gy, eye, g: S.g, run: S.run, stopped: !!msg.state?.stopped, dead: !!msg.dead }, now); },
    /** What an eruption adds to a room with the lava in it: one coloured glow, or none. The wall's own light is baked. */
    surge(room, now = Date.now()) {
      const v = room.L?.spec?.cave?.vents?.find((q) => q.fall), spec = CLOAKS[0]?.eruption; if (!v || !spec) return null;
      const e = eruptionAt(spec, now), k = e ? Math.max(e.fire || 0, e.surge >= 0 && e.surge < 60 ? 0.6 * (1 - e.surge / 60) : 0) : 0;
      if (k < 0.03) return null;
      const side = v.side === 'left' ? -1 : 1, w = room.L.spec.w / 2, f = k * (0.86 + 0.14 * noise(3, now / 140));
      return [{ p: room.L.world(side * (w - 0.7), v.v, (v.y || 0) + (v.h || 2) * 0.5), c: [2.6 * f, 0.9 * f, 0.22 * f] }];
    },
  };
}
