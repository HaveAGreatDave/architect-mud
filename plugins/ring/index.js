// RING: range in a fight for somebody fighting in text. A walker in GLASS has a real place in the street, and
// plugins/streetfoes bends each swing by it; somebody in a room has none, so every blow used to land from anywhere.
// This gives each text fighter a range band to each enemy on them (client/shared/weapon-reach.js BANDS), changed by
// `advance` and `retreat`, and bends the swing by it through the same seam (combat.js registerSwingContributor):
//   · your swing finds air when the enemy is past your weapon's reach;
//   · its swing finds air when you're past its own, until it closes in again (the 1 s tick, one band a step).
// A pair with no entry is `close`, which is how every fight played before this, so nothing changes until somebody
// steps. A step takes STEP_MS to finish and the next can't start for STEP_CD_MS. RAM only; nothing here queries.
import { world, getLivePlayer, getZoneEnemies, hasActivePlayers } from '../../server/engine/world.js';
import { registerSwingContributor, isOnCooldown, setCooldown, getCooldownRemaining } from '../../server/engine/combat.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { schedule } from '../../server/engine/scheduler.js';
import { on } from '../../server/engine/events.js';
import { reachOf, BANDS, BAND_M, BAND_WORDS } from '../../client/shared/weapon-reach.js';

export const RING_TUNE = {
  STEP_MS: 800,         // a step from one band to the next
  STEP_CD_MS: 3000,     // and how soon you can take another
  FOE_REACH_M: 3.2,     // an enemy's swing, unless it states `flags.reach_m` (streetfoes REACH_M)
  LINE_MS: 5000,        // "out of reach" is said at most this often
};
const T = RING_TUNE;

const ring = new Map();   // pid -> Map(enemy key -> { band, step: { to, at, by } | null })
const keyOf = (e) => e?.instanceId || e?.id;
const foeReach = (e) => (Number(e?.flags?.reach_m) > 0 ? Number(e.flags.reach_m) : T.FOE_REACH_M);
const nameOf = (e) => e?.name || 'it';

function entry(pid, ek, make = false) {
  let m = ring.get(pid);
  if (!m) { if (!make) return null; m = new Map(); ring.set(pid, m); }
  let r = m.get(ek);
  if (!r && make) { r = { band: 'close', step: null }; m.set(ek, r); }
  return r || null;
}

// The band a pair stands in now: a step that has finished is taken on read, so nothing needs a timer.
export function bandOf(pid, ek, now = Date.now()) {
  const r = entry(pid, ek);
  if (!r) return 'close';
  if (r.step && r.step.at <= now) { r.band = r.step.to; r.step = null; }
  return r.band;
}
const shift = (band, by) => BANDS[Math.max(0, Math.min(BANDS.length - 1, BANDS.indexOf(band) + by))];

// The enemies a text fighter is in it with: on them, or the one they're on.
function foesOf(p) {
  const out = [];
  for (const e of getZoneEnemies(p.current_zone)) {
    if (e._dead) continue;
    if (e.targetId === p.id || p.combatTargetId === e.instanceId) out.push(e);
  }
  return out;
}
function pick(p, words) {
  const foes = foesOf(p);
  const w = (words || []).join(' ').trim().toLowerCase();
  if (!w) return foes;
  return foes.filter((e) => nameOf(e).toLowerCase().includes(w));
}

function stepCmd(dir) {
  return async (args, raw, p) => {
    if (p._onFoot) return { type: 'error', message: 'You\'re on your feet in the street. Just walk.' };
    const foes = pick(p, args);
    if (!foes.length) return { type: 'error', message: (args || []).length ? 'Nothing like that is fighting you.' : 'You aren\'t fighting anything.' };
    if (isOnCooldown(p.id, 'ring_step')) return { type: 'error', message: `You're still finding your feet. (${(getCooldownRemaining(p.id, 'ring_step') / 1000).toFixed(1)}s)` };
    const now = Date.now();
    // advance goes at one enemy (your target, or the nearest); retreat backs away from all of them
    const near = (a, b) => BANDS.indexOf(bandOf(p.id, keyOf(a), now)) - BANDS.indexOf(bandOf(p.id, keyOf(b), now));
    const at = dir < 0 ? [foes.find((e) => e.instanceId === p.combatTargetId) || foes.slice().sort(near)[0]] : foes;
    const moved = [];
    for (const e of at) {
      const from = bandOf(p.id, keyOf(e), now), to = shift(from, dir);
      if (to === from) continue;
      entry(p.id, keyOf(e), true).step = { to, at: now + T.STEP_MS, by: 'you' };
      moved.push(e);
    }
    if (!moved.length) return { type: 'error', message: dir > 0 ? 'You can\'t get any further back.' : 'You\'re already as close as it gets.' };
    setCooldown(p.id, 'ring_step', T.STEP_CD_MS);
    const who = moved.length === 1 ? nameOf(moved[0]) : 'them';
    return { type: 'combat', message: dir > 0 ? `You give ground, backing away from ${who}.` : `You step in at ${who}.` };
  };
}

function rangeCmd(args, raw, p) {
  if (p._onFoot) return { type: 'info', message: 'You can see where they are.' };
  const foes = foesOf(p);
  if (!foes.length) return { type: 'info', message: 'You aren\'t fighting anything.' };
  const now = Date.now();
  return { type: 'info', message: foes.map((e) => {
    const b = bandOf(p.id, keyOf(e), now);
    return `${nameOf(e)} is ${BAND_WORDS[b]}${BAND_M[b] > foeReach(e) ? ', out of its reach' : ''}.`;
  }).join(' ') };
}

// ── THE SWING ───────────────────────────────────────────────────────────────────────────────────────────────────────
const said = new Map();   // pid -> when "out of reach" was last said
function swingCheck(phase, ctx) {
  if (phase !== 'pre') return;
  const p = ctx.player, e = ctx.enemy;
  if (!p || p._onFoot || !e || !ring.has(p.id)) return;
  const b = bandOf(p.id, keyOf(e));
  if (b === 'close') return;
  const m = BAND_M[b];
  if (ctx.kind === 'incoming') {
    if (m > foeReach(e)) { ctx.negate = true; ctx.negateLine = `${nameOf(e)} lunges, but you're ${BAND_WORDS[b]} and it falls short.`; }
  } else if (ctx.kind === 'outgoing') {
    if (m > reachOf(ctx.weaponStats)) {
      ctx.hitMod -= 999;
      const now = Date.now();
      if (now - (said.get(p.id) || 0) > T.LINE_MS) { said.set(p.id, now); ctx.lines.push(` ${nameOf(e)} is ${BAND_WORDS[b]}; you'll need to advance.`); }
    }
  }
}
registerSwingContributor(swingCheck, 'ring');

// ── ENEMIES CLOSE IN, AND THE RING FORGETS WHAT'S OVER ─────────────────────────────────────────────────────────────
export function tick(now = Date.now()) {
  if (!ring.size || !hasActivePlayers()) return;
  for (const [pid, m] of ring) {
    const p = getLivePlayer(pid);
    if (!p || p._onFoot) { ring.delete(pid); continue; }
    for (const [ek, r] of m) {
      const e = world.enemies.get(ek);
      if (!e || e._dead || e.zoneId !== p.current_zone || (e.targetId !== pid && p.combatTargetId !== ek)) { m.delete(ek); continue; }
      const b = bandOf(pid, ek, now);
      if (r.step) continue;
      if (b === 'close') { m.delete(ek); continue; }   // back where every fight starts
      // only one on you comes after you; one you're on and that isn't on you stays where it is
      if (e.targetId === pid && BAND_M[b] > foeReach(e)) {
        r.step = { to: shift(b, -1), at: now + T.STEP_MS, by: 'foe' };
        sendToPlayer(pid, { type: 'combat', message: `${nameOf(e)} comes after you.` });
      }
    }
    if (!m.size) ring.delete(pid);
  }
}
schedule('1s', tick);

on('player.logout', ({ id } = {}) => { ring.delete(id); said.delete(id); });

export const hooks = {};
export const commands = { advance: stepCmd(-1), retreat: stepCmd(1), range: rangeCmd };
export const _test = { ring, bandOf, swingCheck, tick, foesOf };
