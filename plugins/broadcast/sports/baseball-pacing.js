// DEADBALL pacing: how long each line of the booth holds on air.
//
// It used to be one hold for every line, the slot split evenly: at the live clock about 22
// seconds a line, and at 1:1 about 67. The park played an at-bat in the first 13 to 26 of them
// and then stood still, and a line of chatter held the park still for a whole hold of its own.
// That was the freeze between at-bats.
//
// Now a line holds for about as long as it takes to hear (64 ms a character and 0.7 s, fitted to
// Chip and Dusty's reads on air: it covers 97% of lines with a short turn between speakers), and
// each play is timed by the park's own clock
// (client/game/js/panels/diamond/timing.js, the numbers the 3-D park stages by): the call ends no
// sooner than the play lands (`landBy`) and the call's been said, and the next payload waits for
// what the park does after the landing (`afterLand`: a home run's trot and replay, the field
// walking back). What's left of each plate appearance belongs to the booth (baseball-booth.js),
// whose lines are optional: a slot too short for all of them loses the least needed first,
// spread through the game rather than off its end. A two-man exchange is dropped whole or kept
// whole.
//
// A slot with room to spare gives it to the plays, never to the gaps between speakers. It used to
// scale every hold, up to three times: at the live clock 35 of a game's 59 minutes were silence
// after a line, the call held 23 s with Dusty's answer after it, and two lines of talk had 1.6 s
// between them (2026-12-18). Now each play's share goes on the last line of its group: the park
// spends the first 60% of the span on the pitches (timing.js budgetOf) and the call comes on the
// landing, the answer straight after it, and the quiet falls while the park resets for the next man.
//
// A payload's `hold` (written by index.js for a sport with `holdSpansGap`) is the time to the
// next payload, booth lines and all, so the park keeps playing through the talk.
//
// Pure: same lines in, same holds out, on every server.
import { landBy, afterLand } from '../../../client/game/js/panels/diamond/timing.js';

const MS_PER_CHAR = 64, HOLD_BASE_MS = 700;
export const HOLD_MIN_MS = 1500, HOLD_MAX_MS = 24000;

// What's said, without a speaker's "Name says" wrapper.
const spoken = (text) => { const s = String(text || '').trim(); const m = /^(.+?) says, "([\s\S]*)"$/.exec(s); return m ? m[2] : s; };
export function holdFor(text, graphic) {
  let ms = HOLD_BASE_MS + spoken(text).length * MS_PER_CHAR;
  if (graphic && graphic.duration) ms = Math.max(ms, graphic.duration * 1000 + 400);
  return Math.min(HOLD_MAX_MS, Math.max(HOLD_MIN_MS, ms));
}
// A half-inning's changeover, the fly-in to the park before the first pitch ('arrive') and a final's
// Cup ceremony after the last ('crown') aren't plays.
const isPlay = (n) => !!(n.gameday && n.gameday.phase !== 'half' && n.gameday.phase !== 'arrive' && n.gameday.phase !== 'crown');
// A play's lines: the one carrying its payload, the talk after it, and the call (`call`, its
// own line when the payload led on the booth's talk; the payload's line itself otherwise).
// From the payload to the end of the call has to cover the pitches, the play and the call, or
// the line after the call airs before the ball lands. The talk before the call is the booth's
// to size (it ends by the landing); here the call's hold makes up the rest.
function playGroups(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!isPlay(lines[i])) continue;
    let c = i;
    if (lines[i].gameday.lead) for (let k = i + 1; k < lines.length && !lines[k].gameday; k++) if (lines[k].call) { c = k; break; }
    let end = i + 1;
    while (end < lines.length && !lines[end].gameday) end++;
    out.push({ i, c, end });
  }
  return out;
}
// The time from the payload to the end of its call, given the time to the next payload.
const landMs = (n, spanMs) => Math.round(landBy({ ...n.gameday, hold: spanMs }) * 1000);
const playNeed = (n, call, spanMs) => landMs(n, spanMs) + holdFor(call.text, call.graphic);
// The least time to the next payload that lands the play and leaves the park its after, given
// what the lines already add up to. The budget grows with the span, so it's found by stepping.
const spanNeed = (n, have) => { let s = have; for (let k = 0; k < 6; k++) s = Math.max(have, landMs(n, s) + Math.round(afterLand(n.gameday) * 1000)); return s; };
// One play, settled: the call ends no sooner than the play lands and the call's been said, and
// the next payload waits for the park's after. The talk after the call gives up time to the call
// first, down to its floor, and only then does the play take more of the slot. The budget is a
// share of the span, so each second added moves the landing too; the steps converge.
function settle(n, pre, call, post, get, set, floorOf, tick) {
  const up = (ms) => Math.ceil(ms / tick) * tick;
  const sum = (list) => list.reduce((a, m) => a + get(m), 0);
  for (let step = 0; step < 12; step++) {
    const span = sum(pre) + get(call) + sum(post);
    let short = playNeed(n, call, span) - (sum(pre) + get(call));
    for (let k = 0; k < post.length && short > 0; k++) {
      const m = post[k], take = Math.min(Math.max(0, get(m) - floorOf(m)), up(short));
      set(m, get(m) - take); set(call, get(call) + take); short -= take;
    }
    if (short > 0) set(call, get(call) + up(short));
    const span2 = sum(pre) + get(call) + sum(post);
    const after = spanNeed(n, span2) - span2;
    const last = post.length ? post[post.length - 1] : call;
    if (after > 0) set(last, get(last) + up(after));
    if (short <= 0 && after <= 0) break;
  }
}

// `lines` are the game's say nodes in air order. A booth line's `_opt` is { p, g }: its
// priority (lower goes first) and its group (a two-man exchange shares one). Returns
// { holds: Map(node -> ms), dropped: Set(node) }.
export function paceCalls(lines, fillMs, tickMs) {
  const nat = new Map(lines.map((n) => [n, holdFor(n.text, n.graphic)]));
  // the call's natural hold makes up what the talk before it leaves of the play's time; again
  // once the cut has thinned the talk
  // and the group's last line makes up the span the park wants after the landing
  const boost = (list) => {
    for (const { i, c, end } of playGroups(list)) {
      for (let k = c; k < end; k++) nat.set(list[k], holdFor(list[k].text, list[k].graphic));
      settle(list[i], list.slice(i, c), list[c], list.slice(c + 1, end), (m) => nat.get(m), (m, v) => nat.set(m, v), (m) => holdFor(m.text, m.graphic), 1);
    }
  };
  boost(lines);
  const sum = (list) => list.reduce((a, n) => a + nat.get(n), 0);
  const sum2 = (m) => [...m.values()].reduce((a, b) => a + b, 0);
  const dropped = new Set();
  let live = lines;
  let over = sum(live) - fillMs;
  if (over > 0) {
    // the booth's groups, least needed first, and within a priority spread through the game:
    // each group's place along the game, stepped by the golden ratio, orders the cut
    const groups = new Map();
    lines.forEach((n, i) => {
      if (!n._opt || n.gameday || n.call) return;
      const key = n._opt.g ?? `l${i}`;
      if (!groups.has(key)) groups.set(key, { p: n._opt.p ?? 1, at: i, nodes: [] });
      groups.get(key).nodes.push(n);
    });
    const order = [...groups.values()].sort((a, b) => a.p - b.p || ((a.at * 0.618034) % 1) - ((b.at * 0.618034) % 1));
    for (const g of order) {
      if (over <= 0) break;
      for (const n of g.nodes) { dropped.add(n); over -= nat.get(n); }
    }
    live = lines.filter((n) => !dropped.has(n));
    boost(live);
  }
  const total = Math.max(1, sum(live));
  // a hold is a whole tick, rounded up so a line isn't cut short of its read; over the slot after
  // the cut, every hold is squeezed, to no less than 0.9 of it (the TV queues a line that runs over)
  const up = (ms) => Math.max(tickMs, Math.ceil(ms / tickMs) * tickMs);
  const squeeze = Math.min(1, Math.max(0.9, fillMs / total));
  const floor = (m) => up(holdFor(m.text, m.graphic) * squeeze);
  const holds = new Map(live.map((n) => [n, up(nat.get(n) * squeeze)]));
  const groups = playGroups(live);
  const settleAll = () => { for (const { i, c, end } of groups) {
    const pre = live.slice(i, c), post = live.slice(c + 1, end);
    // talk that would run past the landing is cut back to its floor, last lines first
    const preMs = () => pre.reduce((a, m) => a + holds.get(m), 0);
    const spanMs = () => preMs() + holds.get(live[c]) + post.reduce((a, m) => a + holds.get(m), 0);
    for (let k = pre.length - 1; k >= 1 && preMs() > landMs(live[i], spanMs()); k--) {
      const m = pre[k], spare = Math.min(Math.max(0, holds.get(m) - floor(m)), Math.ceil((preMs() - landMs(live[i], spanMs())) / tickMs) * tickMs);
      holds.set(m, holds.get(m) - spare); holds.set(live[c], holds.get(live[c]) + spare);
    }
    settle(live[i], pre, live[c], post, (m) => holds.get(m), (m, v) => holds.set(m, v), floor, tickMs);
  } };
  settleAll();
  // What's left of the slot goes to the plays, a like share each on the last line of its group
  // (after the call and the answer to it). The span grows, so the park lands later and settling
  // again moves what the call now needs from that last line to the call: the pitches take it.
  const left = fillMs - sum2(holds);
  if (left >= tickMs && groups.length) {
    const ticks = Math.floor(left / tickMs), each = Math.floor(ticks / groups.length), extra = ticks - each * groups.length;
    groups.forEach(({ end }, k) => { const last = live[end - 1]; holds.set(last, holds.get(last) + (each + (k < extra ? 1 : 0)) * tickMs); });
    settleAll();
  }
  return { holds, dropped };
}
