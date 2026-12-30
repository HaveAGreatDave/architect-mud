// THE REPLAY DECK: how a highlight show runs a play back (docs/systems-broadcast.md, "The highlight
// shows"). Real speed first, from the camera that had it live, then slowed down from another one, then
// slower and closer. This file is the clock both sports share; what's staged and drawn is each view's own
// (rink/deck.js and diamond/deck.js).
//
// A PASS is one run of the play: { from, to } in seconds either side of its moment (the puck over the
// line, the bat on the ball), `rate` how fast it runs, `dip` a slower rate it eases down to round the
// moment (or round `at`), `hold` how long it stands on its first frame while the man it's about is ringed, and `label`
// what the picture says it is. `createDeck` fits a list of them to the time the hosts talk for, and
// `at(t)` says what's on screen `t` seconds in, so a set turned on in the middle shows the right frame.
//
// Pure: no DOM.

const HZ = 60;                  // samples a second in a pass's table
export const WIPE = 0.56;       // s: the stinger between two passes, the cut under the middle of it
const EASE = 0.35, DIP = 0.22;  // s of play: how long the ease into a dip takes, and half how long it lasts

const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
// how fast pass `p` runs at `x`
export function rateAt(p, x) {
  if (!p.dip) return p.rate;
  const d = Math.abs(x - (p.at || 0)) - DIP;
  return p.rate + (p.dip - p.rate) * (1 - smooth(d / EASE));
}
// a pass's times: where the play is every 1/60 s of it
function runOf(p, k = 1) {
  const xs = [];
  for (let i = 0, n = Math.round((p.hold || 0) * HZ); i < n; i++) xs.push(p.from);
  for (let x = p.from; x < p.to; x += (rateAt(p, x) * (p.rate < 1 ? k : 1)) / HZ) xs.push(x);
  xs.push(p.to);
  return xs;
}

// `passes` in the order they'd run, the first always kept; `span` the seconds there are (none: all of
// them). A pass that wouldn't fit is left out, and what's kept slow is slowed or quickened a little to fill the
// time, then the last frame holds.
export function createDeck(passes, span = 0) {
  let list = [], secs = 0;
  for (const p of passes) {
    const d = runOf(p).length / HZ;
    if (list.length && span && secs + d > span + 0.8) continue;
    list.push(p); secs += d;
  }
  let runs = list.map((p) => runOf(p));
  if (span) {
    const lenOf = () => runs.reduce((s, r) => s + r.length, 0) / HZ;
    const real = list.reduce((s, p, i) => s + (p.rate < 1 ? 0 : runs[i].length / HZ), 0), slow = lenOf() - real, want = span - 0.7 - real;
    if (slow > 0 && want > 0) { const k = Math.min(1.35, Math.max(0.7, slow / want)); runs = list.map((p) => runOf(p, k)); }
  }
  const starts = [];
  let total = 0;
  for (const r of runs) { starts.push(total); total += r.length / HZ; }
  return {
    passes: list, starts, total,
    // { i, pass, x (where the play is), cut (s to the next cut, or since the last: the nearer, signed), held, over }
    at(t) {
      const T = Math.max(0, t), over = T >= total;
      let i = starts.length - 1;
      while (i > 0 && T < starts[i]) i--;
      const r = runs[i], f = Math.min(r.length - 1, (T - starts[i]) * HZ), a = Math.floor(f), b = Math.min(r.length - 1, a + 1);
      const since = i > 0 ? T - starts[i] : Infinity, to = i < starts.length - 1 ? starts[i + 1] - T : Infinity;
      return { i, pass: list[i], x: r[a] + (r[b] - r[a]) * (f - a), rate: over ? 0 : rateAt(list[i], r[a]) * (T - starts[i] < (list[i].hold || 0) ? 0 : 1),
        cut: to < since ? -to : since, held: T - starts[i] < (list[i].hold || 0), over };
    },
  };
}

// For somebody who's asked for less motion: the same angles, each held on its moment.
export const stills = (passes, span) => passes.map((p) => ({ ...p, from: p.at || 0, to: p.at || 0, dip: 0, hold: Math.max(3, (span || passes.length * 4) / passes.length) }));

// Whether two payloads are the same play: one's sent ahead to cue it, the other when it airs.
export const playKey = (p) => (p ? [p.sport, p.sync, p.type, p.kind, p.shooter || p.batter || p.runner || p.hitter || p.winner, p.pitcher || p.goalie, p.inning ?? p.section, p.half ?? p.clock, p.desc].join('|') : '');

// Run `work(ms)` a slice a frame until it says it's done, as little as `idle()` ms each while nobody's waiting for it.
// Returns a stop.
export function inSlices(win, work, idle) {
  let dead = false, id = 0;
  // (a hidden page has no frames: a timer carries on)
  const later = (fn) => { if (win?.document?.hidden || !win?.requestAnimationFrame) id = setTimeout(fn, 30); else id = win.requestAnimationFrame(fn); };
  const go = () => { if (dead) return; if (!work(idle())) later(go); };
  later(go);
  return () => { dead = true; if (win?.cancelAnimationFrame) win.cancelAnimationFrame(id); clearTimeout(id); };
}
