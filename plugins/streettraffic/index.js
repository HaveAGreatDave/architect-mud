// streettraffic: the hover cars on the street kit's licensed lane stop for people standing in it, or hit
// them (docs/proposals/ambient-traffic.md, phase 3).
//
// The cars are arithmetic (client/shared/street-traffic.js): GLASS draws them and this asks the same
// function where each was over the last second. Nothing is sent or queried. Once a second, for the
// walkers in GLASS (`_footPos`, plugins/aerialmap), it sweeps the cars near them. A car that sees somebody
// in its lane in time stops short and honks (streetHold); one they stepped out in front of brakes as hard
// as it can, and if it still reaches them it hits them, harder the faster it's still going. What each car
// is doing about it (its follower) is the one thing kept, in RAM, from one second to the next.
import { world, getZone } from '../../server/engine/world.js';
import { schedule } from '../../server/engine/scheduler.js';
import { sendToPlayer, sendToZone } from '../../server/engine/messaging.js';
import { applyStrikeToPlayer } from '../../server/engine/combat.js';
import { handlePlayerDeath } from '../../server/engine/gameLoop.js';
import { getGameHour } from '../../server/engine/environment.js';
import { emit } from '../../server/engine/events.js';
import { gatherHookSync } from '../../server/engine/plugins.js';
import { STREET_LANES } from '../../client/shared/street-lanes.js';
import { streetSweep, STREET } from '../../client/shared/street-traffic.js';
import { hitPlan } from './plan.js';

const TICK_MS = 1000;
const COOLDOWN_MS = 6000;          // one hit, then the car's gone past and the next can't be the same one
const lastHit = new Map();          // pid -> ms
const follow = new Map();           // car id -> its follower (street-traffic.js streetHold)
const told = new Map();             // 'car|pid' -> ms, so a car that's pulled up for you says so once

const CAR_NAME = { merlin: 'a Merlin', regent: 'a Regent', wolverine: 'a Wolverine', hornet: 'a Hornet', hedgehog: 'a Hedgehog' };
const cap = (s) => s[0].toUpperCase() + s.slice(1);
function lines(car, v, parts) {
  const what = cap(CAR_NAME[car.cls] || 'a hover car');
  const where = parts.length ? ` It got your ${parts.join(' and your ')}.` : '';
  return v < STREET.SLOW + 1
    ? `${what} brakes too late and shoves you off the lane.${where}`
    : `${what} stands on its brakes too late and goes through you.${where}`;
}
const heldLine = (car) => `${cap(CAR_NAME[car.cls] || 'a hover car')} pulls up a few metres short of you and leans on the horn.`;

// Where a walker is, if they're in GLASS on a world street tile. The report only comes when they move,
// so a stale one still counts while it's on the tile the server has them on.
function walkerSpot(p) {
  const fp = p._footPos;
  if (!p._onFoot || !fp) return null;
  const z = getZone(p.current_zone);
  if (!z || z.map_id !== 'map_world' || z.grid_x == null) return null;
  if (Math.round(fp.x) !== z.grid_x || Math.round(fp.y) !== z.grid_y) return null;
  return { x: fp.x, y: fp.y, zone: z };
}

export async function strike(p, hit) {
  const plan = hitPlan(hit.v);
  const parts = [];
  let killed = false;
  for (let i = 0; i < plan.hits && !killed; i++) {
    const r = await applyStrikeToPlayer(p, { min: plan.min, max: plan.max, damageType: 'kinetic' });
    if (r.partLabel && !parts.includes(r.partLabel)) parts.push(r.partLabel);
    killed = !!r.killed;
  }
  const text = lines(hit.car, hit.v, parts);
  emit('street.hit', { playerId: p.id, car: hit.car.id, cls: hit.car.cls, v: hit.v, killed });
  if (killed) {
    await handlePlayerDeath(p, null, { type: 'accident', label: 'Run down by a hover car' });
    return { text, killed };
  }
  sendToPlayer(p.id, { type: 'system', message: `<span class="text-danger">${text}</span>` });
  sendToPlayer(p.id, { type: 'player_update', hp: p.hp });
  sendToZone(p.current_zone, { type: 'system', message: `<span class="text-dim">${p.name} is hit by a hover car going down the lane.</span>` }, p.id);
  return { text, killed };
}

// Every player's vehicle on the street, as GLASS sees them: a rig, or a car or aircraft on the
// ground. A street car waits behind one (streetHold), so it mustn't hit a walker with a car that's
// stopped back there. Boats and anything in the air don't count.
function vehicles() {
  const out = [];
  for (const p of world.players.values()) {
    for (const r of gatherHookSync('map.position', p)) {
      if (!r || !Number.isFinite(r.x) || !Number.isFinite(r.y) || r.kind === 'boat') continue;
      if (r.kind === 'air' && r.band !== 'ground') continue;
      out.push({ x: r.x, y: r.y });
      break;
    }
  }
  return out;
}

async function tick() {
  const now = Date.now(), hour = getGameHour();
  const walkers = [];
  for (const p of world.players.values()) {
    const at = walkerSpot(p);
    if (!at || (p.hp ?? 1) <= 0) continue;
    walkers.push({ x: at.x, y: at.y, id: p.id, p });
  }
  if (!walkers.length) { follow.clear(); return; }
  const { hits, held } = streetSweep(STREET_LANES, walkers, now - TICK_MS, now, hour, vehicles(), follow);
  for (const { walker, car } of held) {
    const k = car.id + '|' + walker.id;
    if (!walker || told.has(k)) continue;
    told.set(k, now);
    sendToPlayer(walker.id, { type: 'system', message: `<span class="text-amber">${heldLine(car)}</span>` });
  }
  for (const [k, at] of told) if (now - at > 120e3) told.delete(k);
  for (const hit of hits) {
    const p = hit.walker.p;
    if (now - (lastHit.get(p.id) || 0) < COOLDOWN_MS) continue;
    lastHit.set(p.id, now);
    await strike(p, hit);
  }
}

schedule('1s', () => tick().catch((e) => console.error('[streettraffic]', e)));

export const _test = { tick, walkerSpot, lastHit, vehicles, follow };
