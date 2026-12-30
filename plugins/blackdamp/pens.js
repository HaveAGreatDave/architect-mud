// THE PENS (README.md): a board of recorders, each following one thing the server already holds in memory. What each one
// follows is content, `flags.pens` on the board: [[label, kind, key], ...]. Pure reads: no query, and nothing is walked
// unless somebody is there to see it.
//
// A reading is { v, w }: `v` 0..1 is where the pen stands on its paper and `w` 0..1 how much it shakes. A district with no
// power is { v: 0, w: 0 }, which draws a dead straight line down the left-hand edge. That's the one to watch for.
import { world, getZonePlayers } from '../../server/engine/world.js';
import { districtFor } from '../../server/engine/districts.js';
import { zonePowerStatuses, getZoneOnGrid, getZonePowerLoad, isZonePowered, getWindKphAtGrid, getAshAtGrid, getEnvironmentState } from '../../server/engine/environment.js';
import { channelsOnAir } from '../broadcast/index.js';
import { eruptionAt, moodAt } from '../../client/shared/eruption.js';
import { CLOAKS, tearAt } from '../../client/shared/cloak.js';

export const KINDS = ['power', 'storm', 'mountain', 'wind', 'air', 'ash', 'heat', 'clock', 'room', 'own', 'cloak', 'none'];   // (`none`: a spare pen, at rest)
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));

// ── the city's load, by district ── which zones are in which, worked out once: a zone's district is content.
// ⚠ ONLY WHAT'S WIRED. A tile with no generator reads as unpowered, so the Under (one plant room in 123 rooms) and Deadband (an
// airfield's three sheds in 4,800 tiles) drew a blackout that never ended. A place with less than a twentieth of it wired has no
// grid to lose, and is left out (boardWords says so).
const WIRED = 0.05;
let byDistrict = null, sized = 0;
function districts() {
  if (byDistrict && sized === world.zones.size) return byDistrict;
  byDistrict = new Map(); sized = world.zones.size;
  const all = new Map();
  for (const [id, status] of zonePowerStatuses()) {
    if (status == null) continue;
    const z = world.zones.get(id); if (!z) continue;
    const d = districtFor(z)?.id; if (!d) continue;
    all.set(d, (all.get(d) || 0) + 1);
    if (!getZoneOnGrid(id)) continue;
    if (!byDistrict.has(d)) byDistrict.set(d, []);
    byDistrict.get(d).push(id);
  }
  for (const [d, n] of all) if ((byDistrict.get(d)?.length || 0) < n * WIRED) byDistrict.delete(d);
  return byDistrict;
}
const peak = new Map();   // the most a district has drawn since the server started, which is the top of its paper
export function districtReading(ids, load = getZonePowerLoad, lit = isZonePowered, key = null) {
  if (!ids?.length) return { v: 0, w: 0 };
  let kw = 0, on = 0;
  for (const id of ids) if (lit(id)) { on++; kw += load(id); }
  const share = on / ids.length, top = Math.max(peak.get(key) || 0, kw, 1e-6);
  if (key) peak.set(key, top);
  return share < 0.5 ? { v: 0, w: 0 } : { v: clamp(0.14 + 0.72 * (kw / top) * share), w: clamp(0.18 + 0.5 * (1 - share)) };
}

// ── the sky ── four pens, one to a quarter of the city, kicked by each strike and settling again
const CITY = [910, 910], QUARTERS = ['north', 'east', 'south', 'west'], kicks = new Map();
const SETTLE = 9000;
export function strike({ gx, gy, intensity = 1 } = {}, now = Date.now()) {
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) return;
  const x = gx - CITY[0], y = gy - CITY[1], q = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'east' : 'west') : (y > 0 ? 'south' : 'north');
  kicks.set(q, { at: now, k: clamp(0.35 + 0.65 * intensity) });
}
const kick = (q, now) => { const s = kicks.get(q); return s ? s.k * Math.exp(-(now - s.at) / SETTLE) : 0; };

/** What one pen reads now. `at` is the board's own zone. */
export function readPen([, kind, key], { now = Date.now(), at = null } = {}) {
  const C = CLOAKS[0], spec = C?.eruption;
  switch (kind) {
    case 'power': return districtReading(districts().get(key), undefined, undefined, key);
    case 'storm': { const k = QUARTERS.includes(key) ? kick(key, now) : 0; return { v: 0.1 + 0.8 * k, w: 0.06 + 0.94 * k }; }
    case 'mountain': {
      if (!spec) return { v: 0.1, w: 0.05 };
      const e = eruptionAt(spec, now), m = moodAt(spec, now);
      if (key === 'lake') return { v: clamp(0.15 + 0.27 * (e?.lake || 0)), w: 0.08 };
      if (key === 'flows') return { v: clamp(0.1 + 0.8 * m.heat), w: 0.06 };
      return { v: clamp(0.12 + 0.3 * m.unrest + 0.6 * (e?.power || 0)), w: clamp(0.1 + 0.4 * m.unrest + (e?.power || 0)) };
    }
    case 'wind': { const [x, y] = Array.isArray(key) ? key : [C.x, C.y], k = getWindKphAtGrid(x, y) || 0; return { v: clamp(0.08 + k / 110), w: clamp(0.08 + k / 90) }; }
    case 'ash': return { v: clamp(0.08 + 0.85 * getAshAtGrid(C.x, C.y)), w: 0.1 };
    case 'air': { const { on, of } = channelsOnAir(); return { v: of ? clamp(0.08 + 0.84 * on / of) : 0.08, w: 0.02 }; }
    case 'heat': { const t = Number(getEnvironmentState()?.tempC); return { v: clamp(((Number.isFinite(t) ? t : 10) + 20) / 65, 0.05, 0.95), w: 0.03 }; }
    case 'clock': { const m = Number(getEnvironmentState()?.minutes) || 0; return { v: 0.08 + 0.84 * (m % 60) / 60, w: 0 }; }
    case 'room': { const n = at ? getZonePlayers(at).length : 0; return { v: clamp(0.1 + 0.18 * n), w: clamp(0.05 + 0.2 * n) }; }
    case 'own': return { v: 0.62, w: 0.09 };
    case 'cloak': { const k = C ? tearAt(C, now).k : 0; return { v: clamp(0.8 - 0.7 * k), w: clamp(0.04 + k) }; }
    default: return { v: 0.1, w: 0.05 };
  }
}
/** A whole board as it goes on the wire: two whole numbers a pen, 0 to 99. */
export const readBoard = (pens, o) => pens.map((p) => { const r = readPen(p, o); return [Math.round(clamp(r.v) * 99), Math.round(clamp(r.w) * 99)]; });

/** The board in words: which pens are flat, and which is the busiest. */
export function boardWords(pens, o) {
  const all = pens.map((p) => ({ p, ...readPen(p, o) })), never = (q) => !districts().get(q.p[2])?.length, still = all.filter((q) => q.p[1] === 'power' && q.v === 0), flat = still.filter((q) => !never(q)), bare = still.filter(never), busy = all.filter((q) => q.p[1] !== 'own').sort((a, b) => b.w - a.w)[0];
  const list = (n) => (n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}` : n[0]);
  const out = [];
  if (flat.length > 4) out.push(`${flat.length} of the city's pens are drawing dead straight lines. Those districts have no power.`);
  else if (flat.length) out.push(`${flat.length > 1 ? 'The pens' : 'The pen'} marked ${list(flat.map((q) => q.p[0]))} ${flat.length > 1 ? 'are drawing dead straight lines' : 'is drawing a dead straight line'}. The power's out there.`);
  // the places with no grid at all: Deadband, which is home, and the Under
  if (bare.length === 1) out.push(`${bare[0].p[0]} has only ever drawn a straight line. Nobody's taken it down.`);
  else if (bare.length && bare.length < 4) out.push(`${list(bare.map((q) => q.p[0]))} have only ever drawn straight lines. Nobody's taken them down.`);
  if (busy && busy.w > 0.45) out.push(`The one marked ${busy.p[0]} is going from side to side so hard that it's tearing the paper.`);
  return out.length ? out.join(' ') : 'Nothing much is happening to any of them. That\'s what a quiet night looks like.';
}
export const _test = { peak, kicks, districts };
