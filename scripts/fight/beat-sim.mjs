#!/usr/bin/env node
// THE FIGHT'S BEAT, SIMULATED (docs/proposals/fight-timeline.md, phase 0). A fake clock runs a one-on-one fight two ways:
//
//   now        how the server orders blows today: your swing when your attack cooldown lifts, the enemy's when its own
//              interval has passed and you didn't swing in the last BEAT_GAP_MS, both checked on gameLoop.js's 1 s combat
//              tick (the enemy loop runs first in a tick, then your auto-attack), and a step-in on its own clock
//              (plugins/streetfoes comeIn: it swings TOKENS.leadMs after it starts in).
//   timeline   the proposed rule (client/shared/fight-beat.js foeSlotAt, foeTakesSlot): your beats set the cycle, the one on
//              you acts halfway, a step-in takes that slot and the one on you waits. Its times are realised three ways: on
//              the 1 s tick, on a 250 ms tick, and by a timer set for each blow.
//
// Every stance, fresh and winded at empty, a hurt and a maimed leg on the enemy, a dazing blow and step-ins.
//
//   node scripts/fight/beat-sim.mjs            the table, then the verdict on the rule; exits 1 if the rule breaks
//   node scripts/fight/beat-sim.mjs --json     the numbers as JSON
//
// It checks the RULE (the ideal times): never two blows inside BEAT_GAP_MS, never two of theirs in a row, a pass only
// when the enemy is slower than you. How the server realises the times is reported, not checked: phase 1 picks it.
// No database, no network, no files written.
import {
  swingMsFor, ENEMY_BEAT_MS, BEAT_GAP_MS, WINDED_SLOW, STANCE_SPEED_MS,
  foeSlotAt, foeTakesSlot, FOE_CREDIT_START, chooseMs,
} from '../../client/shared/fight-beat.js';

const DUR_MS = 300_000;                          // five minutes of fight a scenario
const LEG_MS = { none: 0, hurt: 800, maimed: 1600 };   // plugins/injury/enemy.js LEG_SWING_MS
const DAZE_MS = 3500;                            // plugins/injury/enemy.js DAZE_MS, a hurt head
const DAZE_EVERY_MS = 30_000;                    // the sim dazes it with your first blow past each 30 s
const ASSIST = { gap: [11_000, 17_000], lead: 2600 };  // plugins/streetfoes TOKENS.assistMs, leadMs
const TICK_JITTER_MS = 40;                       // how late a setInterval tick runs, at most
const TIMER_JITTER_MS = 6;                       // how late a setTimeout runs, at most
const SEED = 0x5eed;

function rng(seed) {   // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const assistGap = (r) => ASSIST.gap[0] + r() * (ASSIST.gap[1] - ASSIST.gap[0]);

// ── today ────────────────────────────────────────────────────────────────────────────────────────────────────────────
function today(sc) {
  const r = rng(SEED), P = sc.P, E = sc.E, ev = [];
  let pLast = -Infinity, fLast = -Infinity, aLast = -Infinity, aIn = false, dazedUntil = -Infinity, nextDaze = DAZE_EVERY_MS;
  let nextAssist = sc.assist ? assistGap(r) : Infinity;
  for (let k = 0; ; k++) {
    const t = k * 1000 + r() * TICK_JITTER_MS;
    if (t > DUR_MS) break;
    // the enemy loop: the one on you, then the one stepping in
    if (t - fLast >= E && t >= dazedUntil && t - pLast >= BEAT_GAP_MS) { fLast = t; ev.push({ t, who: 'foe' }); }
    if (!aIn && t >= nextAssist) { aIn = true; aLast = t - ENEMY_BEAT_MS + ASSIST.lead; nextAssist = t + assistGap(r); }
    if (aIn && t - aLast >= ENEMY_BEAT_MS && t - pLast >= BEAT_GAP_MS) { aIn = false; ev.push({ t, who: 'step' }); }
    // your auto-attack, later in the same tick
    if (t - pLast >= P) {
      pLast = t; ev.push({ t, who: 'you' });
      if (sc.daze && t >= nextDaze) { dazedUntil = t + DAZE_MS; nextDaze += DAZE_EVERY_MS; }
    }
  }
  return ev;
}

// ── the timeline: ideal times ────────────────────────────────────────────────────────────────────────────────────────
function timeline(sc) {
  const r = rng(SEED), P = sc.P, E = sc.E, ev = [];
  let credit = FOE_CREDIT_START, dazedUntil = -Infinity, nextDaze = DAZE_EVERY_MS;
  let nextAssist = sc.assist ? assistGap(r) : Infinity;
  for (let at = 0; at <= DUR_MS; at += P) {
    ev.push({ t: at, ideal: at, who: 'you' });
    if (sc.daze && at >= nextDaze) { dazedUntil = at + DAZE_MS; nextDaze += DAZE_EVERY_MS; }
    const slot = foeSlotAt(at, P);
    if (slot > DUR_MS) break;
    if (slot >= nextAssist) {
      // a step-in takes the slot; the one on you waits, its credit kept below one swing
      ev.push({ t: slot, ideal: slot, who: 'step' });
      nextAssist = slot + assistGap(r);
      credit = Math.min(credit + P / E, 1 - 1e-9);
    } else if (slot < dazedUntil) {
      ev.push({ t: slot, ideal: slot, who: 'dazed' });
      credit = Math.min(credit + P / E, 1 - 1e-9);
    } else {
      const o = foeTakesSlot(credit, P, E);
      credit = o.credit;
      ev.push({ t: slot, ideal: slot, who: o.swings ? 'foe' : 'wait' });
    }
  }
  return ev;
}
// the ideal times realised by the server: on a tick of `tickMs` (the first tick at or after the time), or by a timer (0)
function realise(ev, tickMs) {
  const r = rng(SEED + tickMs);
  const jit = new Map();
  const tickAt = (k) => { if (!jit.has(k)) jit.set(k, r() * TICK_JITTER_MS); return k * tickMs + jit.get(k); };
  return ev.map((e) => {
    if (!tickMs) return { ...e, t: e.ideal + r() * TIMER_JITTER_MS };
    let k = Math.floor(e.ideal / tickMs);
    while (tickAt(k) < e.ideal) k++;
    return { ...e, t: tickAt(k) };
  });
}

// ── what a run looks like ────────────────────────────────────────────────────────────────────────────────────────────
const BLOW = new Set(['you', 'foe', 'step']);
const THEIRS = new Set(['foe', 'step']);
function measure(all, sc) {
  const ev = all.filter((e) => BLOW.has(e.who)).sort((a, b) => a.t - b.t);
  const mins = DUR_MS / 60_000;
  let blur = 0, same = 0, theirsTwice = 0, minGap = Infinity;
  const youToThem = [];
  for (let i = 1; i < ev.length; i++) {
    const g = ev[i].t - ev[i - 1].t;
    minGap = Math.min(minGap, g);
    if (g < BEAT_GAP_MS) blur++;
    if (g < 100) same++;
    if (THEIRS.has(ev[i].who) && THEIRS.has(ev[i - 1].who)) theirsTwice++;
    if (ev[i - 1].who === 'you' && THEIRS.has(ev[i].who)) youToThem.push(g);
  }
  const mean = youToThem.reduce((s, g) => s + g, 0) / (youToThem.length || 1);
  const sd = Math.sqrt(youToThem.reduce((s, g) => s + (g - mean) ** 2, 0) / (youToThem.length || 1));
  const tapeErr = all.reduce((m, e) => (e.ideal != null ? Math.max(m, Math.abs(e.t - e.ideal)) : m), 0);
  return {
    youPerMin: ev.filter((e) => e.who === 'you').length / mins,
    foePerMin: ev.filter((e) => e.who === 'foe').length / mins,
    waits: all.filter((e) => e.who === 'wait').length,
    blur, same, theirsTwice, minGap: Number.isFinite(minGap) ? minGap : 0,
    gapMean: mean, gapSd: sd, gapMin: Math.min(...youToThem, Infinity), gapMax: Math.max(...youToThem, 0),
    tapeErr,
  };
}

// ── the scenarios ────────────────────────────────────────────────────────────────────────────────────────────────────
const STANCES = Object.keys(STANCE_SPEED_MS);
const CASES = [
  { tag: 'plain' }, { tag: 'winded', winded: true }, { tag: 'leg hurt', leg: 'hurt' }, { tag: 'leg maimed', leg: 'maimed' },
  { tag: 'dazed', daze: true }, { tag: 'step-ins', assist: true },
];
const scenarios = [];
for (const stance of STANCES) for (const c of CASES) {
  const P = swingMsFor(stance, c.winded ? 1 + WINDED_SLOW : 1), E = ENEMY_BEAT_MS + LEG_MS[c.leg || 'none'];
  scenarios.push({ stance, ...c, P, E });
}

const rows = scenarios.map((sc) => {
  const ideal = timeline(sc);
  return {
    sc,
    now: measure(today(sc), sc),
    ideal: measure(ideal, sc),
    tick1000: measure(realise(ideal, 1000), sc),
    tick250: measure(realise(ideal, 250), sc),
    timer: measure(realise(ideal, 0), sc),
    choose: chooseMs(sc.P),
  };
});

// ── the verdict on the rule ──────────────────────────────────────────────────────────────────────────────────────────
const fails = [];
for (const r of rows) {
  const name = `${r.sc.stance} ${r.sc.tag}`;
  if (r.ideal.blur) fails.push(`${name}: ${r.ideal.blur} blows inside ${BEAT_GAP_MS} ms of the one before`);
  if (r.ideal.theirsTwice) fails.push(`${name}: ${r.ideal.theirsTwice} times two of theirs in a row`);
  if (r.ideal.waits && r.sc.E <= r.sc.P) fails.push(`${name}: it passed ${r.ideal.waits} times though it's no slower than you`);
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ rows, fails }, null, 2));
} else {
  const f = (n, d = 0) => (Number.isFinite(n) ? n.toFixed(d) : '-');
  const col = (s, w) => String(s).padStart(w);
  console.log(`Five minutes a scenario. Blur: two blows inside ${BEAT_GAP_MS} ms. Same: inside 100 ms. 2x: two of theirs in a row.`);
  console.log('You>them: the gap from your blow to theirs, mean ± sd (min..max), in seconds. Err: the tape\'s worst error.\n');
  console.log(['scenario'.padEnd(22), col('P', 5), col('E', 5), ' |', ' NOW: you/m foe/m blur same 2x  you>them         ',
    '| TIMELINE: foe/m wait  choose', '| 1 s tick: blur err  ', '| 250 ms: err', '| timer: err'].join(''));
  for (const r of rows) {
    const n = r.now, i = r.ideal;
    const g = (m) => `${f(m.gapMean / 1000, 1)}±${f(m.gapSd / 1000, 1)} (${f(m.gapMin / 1000, 1)}..${f(m.gapMax / 1000, 1)})`;
    console.log([
      `${r.sc.stance} ${r.sc.tag}`.padEnd(22), col(r.sc.P, 5), col(r.sc.E, 5), ' |',
      col(f(n.youPerMin, 1), 10), col(f(n.foePerMin, 1), 6), col(n.blur, 5), col(n.same, 5), col(n.theirsTwice, 3), '  ', g(n).padEnd(17),
      '|', col(f(i.foePerMin, 1), 16), col(i.waits, 5), col(f(r.choose / 1000, 1) + ' s', 8),
      '|', col(r.tick1000.blur, 11), col(f(r.tick1000.tapeErr), 6), '  ',
      '|', col(f(r.tick250.tapeErr), 11),
      '|', col(f(r.timer.tapeErr), 10),
    ].join(''));
  }
  const sum = (k, m) => rows.reduce((s, r) => s + r[k][m], 0);
  console.log(`\nNow: ${sum('now', 'blur')} blurred pairs, ${sum('now', 'same')} in the same instant, ${sum('now', 'theirsTwice')} times two of theirs in a row.`);
  console.log(`Timeline on the 1 s tick: ${sum('tick1000', 'blur')} blurred pairs; worst tape error ${f(Math.max(...rows.map((r) => r.tick1000.tapeErr)))} ms.`);
  console.log(`Timeline on a 250 ms tick: worst tape error ${f(Math.max(...rows.map((r) => r.tick250.tapeErr)))} ms. By timer: ${f(Math.max(...rows.map((r) => r.timer.tapeErr)))} ms.`);
  console.log(fails.length ? `\nThe rule breaks:\n  ${fails.join('\n  ')}` : '\nThe rule holds: no blur, never two of theirs in a row, a pass only when it is slower than you.');
}
process.exit(fails.length ? 1 : 0);
