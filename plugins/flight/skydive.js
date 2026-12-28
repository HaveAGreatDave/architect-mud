// JUMPING OUT: the fall, the parachute and the landing, on the server (docs/proposals/skydiving.md).
//
// `bail` (or `eject`) in the air puts you outside the craft with its height, its speed and its heading. From there one
// of two things flies you, and they run the same sums (client/shared/skydive.js):
//
//   the page    with a 3-D view, client/game/js/panels/skydive-view.js flies the fall at the frame rate and reports it a
//               few times a second as `skydive at …`. It decides nothing: the height it says is held to what a body can
//               do, and the landing it says is held to what the fall it reported could have ended in.
//   the server  with no 3-D view, or when a page goes quiet (a hidden tab, a dropped socket), the 1 s tick flies it and
//               says how high you are. `pull` opens the parachute, `north` and the rest steer it, and the flare is done
//               for you, a bit late.
//
// AND OUT OF ANYTHING ELSE. `bail` is one verb for every seat in the game (H, held in the air): stopped, it's the
// ordinary way out; moving, on wheels or on the water, it's the same fall off a door sill at the speed it was going
// (`jumpOut`), and the vehicle rolls on without you (server/engine/vehicle-runon.js). Each vehicle's plugin says how
// somebody gets out of its own seats (server/engine/vehicle-access.js registerVehicleExit).
//
// ⚠ A FALLER ISN'T IN THE ROOM UNDER THEM. `current_zone` follows them down, to the nearest street, so a crash or a
// restart leaves them somewhere they can stand, but they're out of that zone's `players` until they land. The old bail-out put the
// pilot on the tile first and then crashed the aircraft on it.
//
// THE CRAFT flies on with nobody in it (`live.ghost`), sinking, and comes down where it comes down. One left hovering a
// few feet up over a street just settles there and parks.
//
// RAM only, except the landing's one write. The tick is idle-gated by the scheduler and costs nothing with nobody falling.
import { query } from '../../server/models/db.js';
import { schedule } from '../../server/engine/scheduler.js';
import { on, emit } from '../../server/engine/events.js';
import { registerMoveGate } from '../../server/engine/movement-gates.js';
import { registerInputMatcher } from '../../server/engine/plugins.js';
import { resolveInventoryItem } from '../../server/engine/inventory.js';
import { awardSkillUse } from '../../server/engine/skills.js';
import { takeFall } from '../../server/engine/fall.js';
import { vehicleExitOf, noteGone } from '../../server/engine/vehicle-access.js';
import { planRunOn, landStops, runOn, stopRunOn, runOnLoss } from '../../server/engine/vehicle-runon.js';
import { textMinigamesSync } from '../../server/engine/presentation.js';
import { addPlayerToZone, removePlayerFromZone, zoneAtTile, propsOf, isStreetLanding, getMinimapData } from '../../server/engine/world.js';
import { describeZone } from '../../server/engine/commands/describe.js';
import { newDive, advance, pull, aadDue, landing, speedCeil, PHASES, LAND } from '../../client/shared/skydive.js';
import { skyPace, windVec } from '../../client/shared/skydive-world.js';
import { lavaTopZ } from '../../client/shared/lava.js';
import { FT_M, KT_MS, PACE, m2t } from '../../client/shared/world-scale.js';
import { isHoverCraft, isHoverBike } from '../../client/shared/hover-bikes.js';
import { isPrivateCraft, indexAircraft } from './access.js';
import { packOf } from '../roomstage/pack.js';
import {
  detach, crash, parkAt, airContact, persist, surfaceAt, bounds, lavaUnder, toDeg, bandFromAltitude, out, closeHud, getZone, getLivePlayer, setPosture, forceStand,
  sendToPlayer, sendToZone, mapWindow, skylineNear, farRoadsNear, nearbyRegions, skyState, worldContactsNear, FLIGHT_RADIUS, FAR_ROAD_R,
  parkedCraftNear,
} from './state.js';

export const SKYDIVE = {
  quietMs: 4000,       // a page that hasn't reported for this long has its fall flown for it
  holdMs: 1300,        // how long the landing's on screen before you're on foot
  recentre: 5,         // tiles from the middle of the map window before a new one goes out
  settleM: 6,          // a hover craft left this low (m) over a street comes down on it, coasts to a stop and parks
  coast: 4,            // and slows this quickly (m/s^2), as an aircraft rolling with nobody in it does
  hop: 1.8,            // how fast you go sideways out of a door (m/s)
  maxMs: 15 * 60_000,  // nobody falls for a quarter of an hour
};
const RAD = Math.PI / 180;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const divers = new Map();   // playerId -> the fall
const ghosts = new Set();   // craft flying with nobody aboard
// The map an aircraft covers near the ground for each metre on its dial, as the cockpit flies it (cockpit.js paceAt, its
// runway rush at nought feet), and how much of that is left by `z` metres: past 40 m a fall is at the sky's own pace.
const GROUND_PACE = PACE.air.ground * 8;
const lowPace = (z) => { const k = clamp((z - 6) / 34, 0, 1); return GROUND_PACE + (1 - GROUND_PACE) * k; };
const ft = (m) => { const f = m / FT_M; return f >= 300 ? Math.round(f / 50) * 50 : Math.round(f / 10) * 10; };

// ── where you'd come down ────────────────────────────────────────────────────
const wet = (z) => !!z && (propsOf(z.id).swimmable || z.flags?.terrain === 'water');
const open = (z) => !!z && isStreetLanding(z.id) && !z.flags?.is_building && !z.flags?.building_type;
/** The ground somebody at a tile ends up standing (or swimming) on: that tile if it's open, else the nearest that is. */
export function groundFor(gx, gy, reach = 60) {
  const here = zoneAtTile('map_world', gx, gy, 0);
  if (open(here) || wet(here)) return here;
  for (let r = 1; r <= reach; r++) {
    let best = null, bd = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx += (Math.abs(dy) === r ? 1 : 2 * r)) {
        const z = zoneAtTile('map_world', gx + dx, gy + dy, 0), d = dx * dx + dy * dy;
        if (d < bd && open(z)) { best = z; bd = d; }
      }
    }
    if (best) return best;
  }
  return null;
}
const windOf = (x, y) => { const s = skyState(Math.round(x), Math.round(y)); return windVec(s.wind, s.field?.wind?.dir); };

// ── going out of the door ────────────────────────────────────────────────────
/** H, or `bail`: out of whatever they're in, now. Undefined when they aren't in anything. */
export async function getOut(player, broadcast) {
  if (player.skydive) return { type: 'noop' };
  const e = vehicleExitOf(player);
  if (!e) return undefined;
  if (e.fly) return e.fly(broadcast);
  return e.moving ? jumpOut(player, broadcast) : e.step(broadcast);
}
/** Would getting out now be a fall out of the sky? */
export const inTheAir = (player) => !player.skydive && !!vehicleExitOf(player)?.fly;
// what they're wearing, for the page to dress them in as they fall
const lookOf = (player, text) => (text ? null : packOf(player).catch(() => null));
const lookWire = (look) => look && { you: look.you, sex: look.sex, look: look.look, items: look.items.filter((x) => x.worn).map((x) => ({ id: x.id, slot: x.slot, layer: x.layer, look: x.look, worn: true })) };
// They're out: off the tile, falling, and the page (or the log) told.
function begin(player, d) {
  removePlayerFromZone(player.id, player.current_zone);
  player.skydive = d;
  divers.set(player.id, d);
  setPosture(player, 'flying');
  follow(d, player);
}
/** Out of the door of something moving on the ground or the water. */
async function jumpOut(player, broadcast) {
  const text = textMinigamesSync(player), look = await lookOf(player, text);
  // the await: it may have stopped, or they may be out already
  const e = vehicleExitOf(player);
  if (!e || player.skydive) return { type: 'noop' };
  if (!e.moving) return e.step(broadcast);
  if (e.nowhere) return jumpNowhere(player, e, broadcast);
  const h = (e.hdg || 0) * RAD, sn = Math.sin(h), cs = Math.cos(h), v = Math.max(0, e.v), z = e.z || 1, side = m2t(e.side || 0), hop = SKYDIVE.hop * (e.side < 0 ? -1 : 1);
  // out to its left, or to the right for somebody in the other seat
  const x = e.x - cs * side, y = e.y - sn * side;
  const s = newDive({ z, vx: sn * v - cs * hop, vy: -cs * v - sn * hop, vz: 0.3, yaw: h, chute: false });
  const now = Date.now(), pace = e.pace || 1;
  const d = { pid: player.id, s, tx: x, ty: y, startZ: z, startVz: 0.3, startV: v + SKYDIVE.hop, chute: null, from: e.name, low: { name: e.name }, pace,
    by: text ? 'server' : 'page', text, t0: now, at: now, last: now, opened: null, want: null, told: 0, centre: [Math.round(x), Math.round(y)], ground: null, landed: false, female: player.biological_sex === 'female' };
  const from = player.current_zone;
  const gone = e.go(broadcast);
  begin(player, d);
  sendToZone(d.ground || from, { type: 'zone_event', message: `${player.handle} jumps out of a moving ${e.name}.` }, player.id);
  if (text) {
    if (e.close) sendToPlayer(player.id, { type: e.close });
    out(player.id, `You get out of the ${e.name} while it's still moving.`);
  } else sendToPlayer(player.id, { type: 'skydive_open', ...view(d), fall: wire(d), chute: null, craft: e.name, low: true, look: lookWire(look) });
  await gone;
  return { type: 'noop' };
}
// On the void highway there's no street under it to fall on to: the same landing, said rather than seen.
async function jumpNowhere(player, e, broadcast) {
  const l = landing(-4.6, e.v), name = e.name, said = await e.go(broadcast);
  const how = { stand: 'You keep your feet.', run: 'You run it off.', roll: 'You hit the ground and roll.',
    hard: '<span class="text-amber">You hit the ground hard, and your leg hurts.</span>', broken: '<span class="text-red">You hit the ground too fast, and your leg breaks.</span>',
    dead: '<span class="text-red">You hit the ground.</span>' }[l.grade];
  out(player.id, `You get out of the ${name} while it's still moving. ${how}`);
  takeFall(player, l);
  if (player.hp <= 0) {
    const { handlePlayerDeath } = await import('../../server/engine/gameLoop.js');
    await handlePlayerDeath(player, null, { type: 'fall', label: `Jumped out of a moving ${name}` });
    return { type: 'noop' };
  }
  return said || { type: 'noop' };
}
/** Put `player` outside `live` in the air (index.js registers when that is). */
export async function bailOut(player, live, broadcast) {
  const near = (f, g) => (Number.isFinite(f) && Math.abs(f - g) <= 1 ? f : g);
  const x = near(live.fx, live.row.grid_x), y = near(live.fy, live.row.grid_y);
  const c = live.cont || {}, z = Math.max(0.6, (c.altitude || 0) * FT_M), hdg = toDeg(live.row.heading) * RAD;
  const v = Math.max(0, (c.airspeed || 0) * KT_MS), vz = clamp((c.vs || 0) * FT_M / 60, -v, v), h = Math.sqrt(Math.max(0, v * v - vz * vz));
  // the parachute on your back, and what you're wearing, for the page to dress you in: one wait for both
  const text = textMinigamesSync(player);
  const [row, look] = await Promise.all([resolveInventoryItem(player, { tag: 'parachute' }), lookOf(player, text)]);
  // the await: they may have been shot down, or have gone already
  if (player.skydive || !live.occupants.has(player.id)) return { type: 'noop' };
  // An aircraft's seat has a parachute packed in it, as an aerobatic aeroplane's does. A bike or a hover car hasn't.
  const seat = !row && !isHoverCraft(live.type.class), chute = !!row || seat;
  const wasPilot = player.seat === 'pilot', name = live.type.name, bike = isHoverBike(live.type.class);
  // a hover craft along a street is off a saddle at speed, not out of the sky: no parachute in it, and no talk of one
  const skim = isHoverCraft(live.type.class) && z < SKYDIVE.settleM;
  const s = newDive({ x: 0, y: 0, z, vx: Math.sin(hdg) * h, vy: -Math.cos(hdg) * h, vz, yaw: hdg, chute });
  const now = Date.now();
  const d = { pid: player.id, s, tx: x, ty: y, startZ: z, startVz: vz, startV: v, chute: row ? 'own' : seat ? 'seat' : null, from: name, pace: lowPace(z), low: skim ? { name } : null,
    by: text ? 'server' : 'page', text, t0: now, at: now, last: now, opened: null, want: null, told: 0, centre: [Math.round(x), Math.round(y)], ground: null, landed: false, female: player.biological_sex === 'female' };

  if (wasPilot) live._rider = null;
  detach(player, { restore: false });
  begin(player, d);

  const lines = [skim ? `You jump ${bike ? 'off' : 'out of'} the ${name} while it's still moving.` : bike ? `You let go of the ${name} and fall.` : `You get the door open and drop out of the ${name}.`];
  if (skim) { /* nothing to pull */ } else if (chute) lines.push(row ? `You're wearing a parachute. <b>pull</b> opens it.` : `There was a parachute in the seat, and it's on your back. <b>pull</b> opens it.`);
  else lines.push('<span class="text-red">You haven\'t got a parachute.</span>');
  if (text) {
    closeHud(player.id);
    out(player.id, lines.join(' ') + (skim ? '' : ` You're ${ft(z)} feet up.`));
  } else {
    out(player.id, lines.join(' '));
    sendToPlayer(player.id, { type: 'skydive_open', ...view(d), fall: wire(d), chute: d.chute, craft: name, low: skim, look: lookWire(look) });
  }
  // The craft: anybody still in it keeps it, and with nobody it goes where it goes.
  if (wasPilot && live.occupants.size === 0) await abandon(live, { x, y, z, v: h, vz });
  else await persist(live);
  return { type: 'noop' };
}
// what the page is told of the fall, and what a report from it carries, in the same order
const wire = (d) => ({ x: d.tx, y: d.ty, z: d.s.z, vx: d.s.vx, vy: d.s.vy, vz: d.s.vz, yaw: d.s.yaw, phase: d.s.phase, chute: d.s.chute, pace: d.pace ?? 1 });
// the world round them: the window a cockpit and the free camera are sent
function view(d) {
  const [gx, gy] = d.centre;
  return { gx, gy, map: mapWindow({ grid_x: gx, grid_y: gy }, FLIGHT_RADIUS), skyline: skylineNear(gx, gy, FLIGHT_RADIUS), sky: skyState(gx, gy),
    roads: farRoadsNear(gx, gy, FAR_ROAD_R), regions: nearbyRegions(gx, gy), contacts: contactsFor(d) };
}
// what's moving round them, and off a door sill the ones standing still too: what they jumped out of stops in a moment
function contactsFor(d) {
  const [gx, gy] = d.centre, list = worldContactsNear(gx, gy, FLIGHT_RADIUS, 'diver_' + d.pid);
  return d.low ? [...list, ...parkedCraftNear(gx, gy, 8, d.pid)] : list;
}
// keep `current_zone` on ground they could stand on, under them
function follow(d, p) {
  const gx = Math.round(d.tx), gy = Math.round(d.ty), key = gx + ',' + gy;
  if (d.key === key) return;
  d.key = key;
  const g = groundFor(gx, gy);
  if (g) { d.ground = g.id; p.current_zone = g.id; }
}

// ── the fall ─────────────────────────────────────────────────────────────────
function fly(d, dt, inp, wind) {
  const x = d.s.x, y = d.s.y, k = skyPace(d.s.z) * (d.pace ?? 1), down = advance(d.s, inp, dt, wind);
  d.tx += (d.s.x - x) * k; d.ty += (d.s.y - y) * k;
  return down;
}
function noteOpen(d) { if (!d.opened && d.s.phase !== 'fall') d.opened = { z: d.s.z, vx: d.s.vx, vy: d.s.vy, vz: d.s.vz }; }
/** Open the parachute, by hand or by the pack's own reading of the height. */
function open_(d, own = false) {
  if (!pull(d.s)) return false;
  noteOpen(d);
  if (d.text) out(d.pid, own ? '<span class="text-amber">The pack goes off by itself, and the lines pull tight.</span>' : 'You pull. The pack opens behind you.');
  return true;
}
// One second (or a test's worth) of a fall the server is flying.
function serverStep(d, dt) {
  const wind = windOf(d.tx, d.ty);
  let left = dt;
  while (left > 1e-6) {
    const h = Math.min(0.1, left); left -= h;
    if (aadDue(d.s)) open_(d, true);
    const wing = d.s.phase === 'canopy';
    // turn toward the way they asked for, and flare for them a touch late
    let turn = 0;
    if (d.want != null) { let e = d.want - d.s.yaw; e -= Math.round(e / (2 * Math.PI)) * 2 * Math.PI; turn = clamp(e * 1.5, -0.6, 0.6); if (d.s.z < 25) turn = 0; }
    if (fly(d, h, { turn, flare: wing && d.s.z < 4.2 ? 1 : 0 }, wind)) return true;
    noteOpen(d);
  }
  return false;
}
// what somebody reading the fall is told, and when: once each thousand feet or so, and as things happen
function tell(d) {
  const f = d.s.z / FT_M, ph = d.s.phase;
  if (ph === 'canopy' && !d.saidOpen) { d.saidOpen = true; out(d.pid, `The canopy's open and you're hanging under it, ${ft(d.s.z)} feet up. ${under(d)}`); d.told = f; return; }
  if (ph === 'fall' && d.chute && f < 2500 && !d.saidPull) { d.saidPull = true; out(d.pid, `<span class="text-amber">${ft(d.s.z)} feet. Time to <b>pull</b>.</span>`); d.told = f; return; }
  const gap = ph === 'fall' ? 1500 : 500;
  if (!d.told) { d.told = d.startZ / FT_M; return; }
  if (d.told - f >= gap || (f < 250 && d.told >= 250)) { d.told = f; out(d.pid, `<span class="text-dim">${ft(d.s.z)} feet.${ph === 'canopy' && f < 250 ? ' ' + under(d) : ''}</span>`); }
}
const under = (d) => { const z = getZone(zoneAtTile('map_world', Math.round(d.tx), Math.round(d.ty), 0)?.id); return z?.name ? `${z.name} is under you.` : 'There\'s nothing much under you.'; };
/** What `look` says on the way down. */
export function lookDown(player) {
  const d = player.skydive;
  if (!d || d.landed) return null;
  const sink = Math.round(-d.s.vz * 3.6 / 1.609344);
  return { type: 'emote', message: `You're ${ft(d.s.z)} feet up, ${d.s.phase === 'canopy' ? 'under a parachute' : 'falling'}, going down at ${sink} miles an hour. ${under(d)}` };
}
/** `north` and the rest, while the server's flying you. */
export function steer(player, deg) {
  const d = player.skydive;
  if (!d || d.landed) return null;
  if (d.s.phase !== 'canopy') return { type: 'emote', message: 'You can\'t steer much till the parachute\'s open.' };
  d.want = deg * RAD;
  return { type: 'emote', message: 'You pull a toggle down and swing round.' };
}

// A report from the page, held to what a body can do in the time since the last one.
function take(d, n, now) {
  const [x, y, z, vx, vy, vz, yaw, ph] = n;
  if (n.length < 8 || ![x, y, z, vx, vy, vz, yaw, ph].every(Number.isFinite)) return false;
  const s = d.s, dt = clamp((now - d.at) / 1000, 0.05, 10), was = s.phase;
  let phase = PHASES[clamp(ph | 0, 0, 3)];
  if (phase !== 'fall' && !s.chute) phase = 'fall';
  if (was !== 'fall' && phase === 'fall') phase = was;                     // it doesn't go back in the bag
  const [dn, along] = speedCeil(phase === 'fall' || phase === 'pack' || phase === 'fill' ? 'fall' : phase), h = Math.max(along, d.startV + 10) * dt;
  const z1 = clamp(z, s.z - Math.max(dn, -d.startVz + 5) * dt - 10, s.z + 4 * dt + 2);
  // across the map at the pace of the height, with room for the height it had on the way
  const far = h * Math.max(skyPace(z1), skyPace(s.z)) + 0.4, mx = x - d.tx, my = y - d.ty, m = Math.hypot(mx, my), k = m > far ? far / m : 1;
  d.tx += mx * k; d.ty += my * k;
  Object.assign(s, { z: Math.max(0, z1), vx: clamp(vx, -300, 300), vy: clamp(vy, -300, 300), vz: clamp(vz, -120, 40), yaw, phase });
  if (was === 'fall' && phase !== 'fall') { s.since = 0; noteOpen(d); }
  d.at = now; d.last = now;
  return true;
}
// How fast they must have been going when they hit, from what the server saw: nobody lands softly out of a fall with no
// parachute, or one that opened with no room left.
function honest(d, vz, floor) {
  const probe = d.opened ? { ...newDive({ z: d.opened.z, vx: d.opened.vx, vy: d.opened.vy, vz: d.opened.vz }) } : newDive({ z: d.startZ, vz: d.startVz, chute: false });
  if (d.opened) pull(probe);
  for (let t = 0; t < 1200 && probe.phase !== 'down'; t++) advance(probe, { flare: probe.phase === 'canopy' && probe.z - floor < 4 ? 1 : 0 }, 0.25, null, floor);
  const least = -probe.vz * (d.opened ? 0.45 : 0.85);
  return Math.min(vz, -least);
}

// ── coming down ──────────────────────────────────────────────────────────────
const LINES = {
  stand: (n) => `You come down on your feet in ${n}.`,
  run: (n) => `You land running and stop in ${n}.`,
  roll: (n) => `You hit the ground, roll and get up in ${n}.`,
  hard: (n) => `<span class="text-amber">You come down hard in ${n}. It takes you a moment to get up, and your leg hurts.</span>`,
  broken: (n) => `<span class="text-red">You hit the ground too fast in ${n}, and your leg breaks.</span>`,
};
// off a door sill rather than out of the sky
const LOW_LINES = {
  stand: (n) => `You land on your feet in ${n}.`,
  run: (n) => `You hit the ground running and stop in ${n}.`,
  roll: (n) => `You hit the ground, roll and get up in ${n}.`,
  hard: (n) => `<span class="text-amber">You hit the ground hard and tumble a long way. You get up in ${n}, and your leg hurts.</span>`,
  broken: (n) => `<span class="text-red">You hit the ground much too fast in ${n}, and your leg breaks.</span>`,
};
async function touchDown(d, { vz, vh, floor = 0 } = {}) {
  if (d.landed) return;
  d.landed = true;
  const p = getLivePlayer(d.pid);
  divers.delete(d.pid);
  if (!p || p.skydive !== d) return;
  const gx = Math.round(d.tx), gy = Math.round(d.ty), hit = surfaceAt(gx, gy);
  const lava = lavaTopZ(d.tx, d.ty, Date.now()) != null, water = !lava && wet(hit);
  const roof = !d.low && !lava && !water && !!hit && !open(hit) && (hit.flags?.is_building || hit.flags?.building_type);
  const l = landing(vz, vh, water), chuted = d.s.phase === 'canopy' || d.s.phase === 'fill';
  // (the zone itself: surfaceAt's is a cut-down copy with no description, and describeZone needs one)
  const zone = (water ? getZone(hit.id) : null) || groundFor(gx, gy) || getZone(p.current_zone), from = p.current_zone;
  delete p.skydive;
  if (p.posture === 'flying') forceStand(p, 'skydive.land');
  p.current_zone = zone.id;
  addPlayerToZone(p.id, zone.id);

  if (lava || l.grade === 'dead') {
    sendToPlayer(p.id, { type: 'skydive_land', grade: 'dead' });
    if (lava) out(p.id, d.opened ? '<span class="text-red">You hang under the canopy over the lava. You try to steer for rock and don\'t make it.</span>' : '<span class="text-red">You fall straight into the lava.</span>');
    else {
      out(p.id, d.opened ? '<span class="text-red">The parachute hasn\'t time to open. You hit the ground.</span>' : '<span class="text-red">You hit the ground.</span>');
      sendToZone(zone.id, { type: 'zone_event', message: d.low ? `${p.handle} hits the ground at speed and doesn't get up.` : `${p.handle} falls out of the sky and hits the ground.`, refresh: true });
    }
    p.hp = 0;
    const { handlePlayerDeath } = await import('../../server/engine/gameLoop.js');
    await handlePlayerDeath(p, null, lava ? { type: 'lava', label: 'Bailed out over lava' } : { type: 'fall', label: d.low ? `Jumped out of a moving ${d.low.name}` : !d.chute ? 'Jumped without a parachute' : d.opened ? 'Opened the parachute too late' : 'Never opened the parachute' });
    return;
  }
  // what it does to you: a share of your whole health, and the leg that took it
  let line = water ? `You go into the water at ${zone.name}.` : (d.low ? LOW_LINES : LINES)[l.grade](zone.name);
  if (roof && !water) line = `You come down on the roof of ${hit.name}, and climb down to ${zone.name}.` + (l.grade === 'broken' ? ' <span class="text-red">Your leg\'s broken.</span>' : l.grade === 'hard' ? ' <span class="text-amber">Your leg hurts.</span>' : '');
  takeFall(p, l, { water, left: Math.sin(d.tx * 91.7) > 0 });
  out(p.id, line);
  if (!d.low) sendToZone(zone.id, { type: 'zone_event', message: chuted ? `${p.handle} comes down out of the sky under a parachute.` : `${p.handle} drops out of the sky and lands${l.grade === 'stand' ? '' : ' badly'}.`, refresh: true });
  sendToPlayer(p.id, { type: 'skydive_land', grade: l.grade, water, roof: !!roof });
  if (p.hp <= 0) {
    const { handlePlayerDeath } = await import('../../server/engine/gameLoop.js');
    await handlePlayerDeath(p, null, { type: 'fall', label: d.low ? `Jumped out of a moving ${d.low.name}` : 'Hit the ground too hard' });
    return;
  }
  query('UPDATE players SET current_zone=$1 WHERE id=$2', [zone.id, p.id]).catch((e) => console.error('[skydive] landing position write failed:', e.message));
  emit('zone.entered', { actor: p, zone: zone.id, from, opts: { bypassEncumbrance: true } });
  if (chuted && (l.grade === 'stand' || l.grade === 'run')) awardSkillUse(p.id, 'piloting', 5).catch(() => {});
  // on foot where you came down, once the landing's been seen
  const spot = !roof && (!water || d.low) && zone.id === hit?.id ? { x: d.tx, y: d.ty, yaw: ((d.s.yaw / RAD) % 360 + 360) % 360 } : null;
  const arrive = async () => {
    const q = getLivePlayer(d.pid);
    if (!q || q.current_zone !== zone.id || q.skydive) return;
    const message = await describeZone(zone, q);
    sendToPlayer(q.id, { type: 'move', message, zone: zone.id, minimap: getMinimapData(zone.id, 8, q) });
    if (!d.text) emit('roomstage.onfoot', { player: q, zone: zone.id, open: true, spot });
  };
  if (d.text || !SKYDIVE.holdMs) await arrive();
  else setTimeout(() => arrive().catch((e) => console.error('[skydive] arrive:', e.message)), SKYDIVE.holdMs);
}

// ── the craft with nobody in it ──────────────────────────────────────────────
async function abandon(live, { x, y, z, v, vz }) {
  live.pilotId = null;
  const under = surfaceAt(Math.round(x), Math.round(y));
  if (isHoverCraft(live.type.class) && z < SKYDIVE.settleM && open(under) && lavaUnder(live) == null) return coast(live, { x, y, v });
  live.ghost = { x, y, z, v, vz: Math.min(0, vz), pace: lowPace(z) };
  ghosts.add(live);
  await persist(live);
}
/** An aircraft on the ground, or a hover craft a few feet over it, with nobody in it any more: it rolls or slides on the
 *  way it was going, stops or hits something, and that's where it's parked. */
export async function coast(live, { x, y, v }) {
  live.pilotId = null;
  const hdg = toDeg(live.row.heading), plan = planRunOn({ x, y, hdg, v, pace: GROUND_PACE, decel: SKYDIVE.coast, blocked: landStops });
  const seen = airContact(live), zone = zoneAtTile('map_world', Math.round(plan.x), Math.round(plan.y), 0) || surfaceAt(Math.round(x), Math.round(y));
  if (plan.hit) live.row.damage = Math.min(1, (live.row.damage || 0) + runOnLoss(plan.hitV));
  live.row.grid_x = Math.round(plan.x); live.row.grid_y = Math.round(plan.y); live.fx = plan.x; live.fy = plan.y;
  live.cont = { ...(live.cont || {}), airspeed: 0, vs: 0, altitude: 0, onGround: true };
  if (live.row.damage >= 1 || !zone) return crash(live, 'abandoned');
  const t0 = Date.now();
  runOn('aircraft', live.row.id, { plan, seen });   // seen rolling at once; filing her takes a moment, and stops this one
  await parkAt(live, zone.id);
  // on a field she's filed at the hangar with the rest; anywhere else she stands where she stopped
  if (live.row.parked_zone_id !== zone.id) return stopRunOn('aircraft', live.row.id);
  const row = live.row, at = { x: plan.x, y: plan.y, hdg: row.heading, cls: live.type.class, cd: row.custom_data || null, left: true };
  noteGone('aircraft', row.id);
  runOn('aircraft', row.id, { plan, seen, t0, done: () => { if (isPrivateCraft(row)) indexAircraft(row, live.type.name, at); } });
}
async function ghostStep(live, dt) {
  const g = live.ghost, b = bounds(), hdg = toDeg(live.row.heading) * RAD, k = skyPace(g.z) * (g.pace ?? 1);
  // nobody's holding it up: it keeps most of its speed and sinks faster and faster
  g.vz = Math.max(-55, g.vz - 3.2 * dt); g.v *= Math.exp(-dt / 60);
  g.z += g.vz * dt; g.x = clamp(g.x + Math.sin(hdg) * g.v * k * dt, b.minx, b.maxx); g.y = clamp(g.y - Math.cos(hdg) * g.v * k * dt, b.miny, b.maxy);
  live.fx = g.x; live.fy = g.y; live.row.grid_x = Math.round(g.x); live.row.grid_y = Math.round(g.y);
  const alt = Math.max(0, g.z / FT_M);
  live.cont = { ...(live.cont || {}), altitude: alt, airspeed: g.v / KT_MS, vs: g.vz * 60 / FT_M, pitch: clamp(Math.atan2(g.vz, Math.max(8, g.v)) / RAD, -70, 0), bank: clamp((live.cont?.bank || 0) + 4 * dt, -60, 60), onGround: false };
  live.row.altitude_band = bandFromAltitude(alt, false);
  const at = surfaceAt(live.row.grid_x, live.row.grid_y), lava = lavaUnder(live) != null;
  if (g.z > (lava ? 0 : at?.flags?.is_building || at?.flags?.building_type ? 12 : 0)) return;
  ghosts.delete(live); delete live.ghost;
  await crash(live, lava ? 'lava' : 'abandoned');
}

// ── the tick ─────────────────────────────────────────────────────────────────
let last = 0;
export async function tick(dt = null, now = Date.now()) {
  if (!divers.size && !ghosts.size) { last = 0; return; }
  const step = dt ?? clamp(last ? (now - last) / 1000 : 1, 0.2, 5);
  last = now;
  for (const live of [...ghosts]) await ghostStep(live, step).catch((e) => { ghosts.delete(live); delete live.ghost; console.error('[skydive] craft:', e.message); });
  for (const d of [...divers.values()]) {
    const p = getLivePlayer(d.pid);
    if (!p || p.skydive !== d) { divers.delete(d.pid); continue; }
    if (d.landed) continue;
    if (d.by === 'page' && (now - d.last > SKYDIVE.quietMs || now - d.t0 > SKYDIVE.maxMs)) d.by = 'server';
    if (d.by === 'server') {
      const was = d.s.z;
      if (serverStep(d, step)) { await touchDown(d, { vz: d.s.vz, vh: Math.hypot(d.s.vx, d.s.vy) }); continue; }
      d.at = now;
      if (d.text && was !== d.s.z) tell(d);
    }
    follow(d, p);
    if (!d.text) {
      const [cx, cy] = d.centre, moved = Math.max(Math.abs(d.tx - cx), Math.abs(d.ty - cy)) > SKYDIVE.recentre;
      if (moved) d.centre = [Math.round(d.tx), Math.round(d.ty)];
      sendToPlayer(d.pid, moved ? { type: 'skydive_ctx', ...view(d) } : { type: 'skydive_ctx', contacts: contactsFor(d) });
    }
  }
}
schedule('1s', () => tick().catch((e) => console.error('[skydive] tick:', e.message)));

// ── what the page and the player say ─────────────────────────────────────────
// `skydive at …` and `skydive land …` are the page's; nobody types them. x y z vx vy vz yaw phase, then for a landing the
// height of whatever it came down on.
async function cmdSkydive(args, raw, player) {
  const d = player.skydive, op = String(args[0] || '').toLowerCase();
  if (!d || d.landed) return { type: 'noop' };
  if (op === 'pull') return cmdPull(player);
  if (op !== 'at' && op !== 'land') return { type: 'noop' };
  const n = args.slice(1).map(Number), now = Date.now();
  // it was flown for them while the page was away: here's where they've got to
  if (d.by === 'server') {
    if (d.text) return { type: 'noop' };
    d.by = 'page'; d.last = now;
    sendToPlayer(player.id, { type: 'skydive_set', fall: wire(d) });
    return { type: 'noop' };
  }
  if (!take(d, n, now)) return { type: 'noop' };
  follow(d, player);
  if (op === 'land') {
    // a roof is only a roof where there's a building, and nobody lands in mid-air: the rest of the way down is flown out
    const hit = surfaceAt(Math.round(d.tx), Math.round(d.ty)), built = !!(hit?.flags?.is_building || hit?.flags?.building_type);
    const floor = built && Number.isFinite(n[8]) ? clamp(n[8], 0, 900) : 0;
    if (!built && d.s.z > 6) { d.by = 'server'; d.last = 0; return { type: 'noop' }; }
    await touchDown(d, { vz: honest(d, Math.min(0, d.s.vz), floor), vh: Math.min(Math.hypot(d.s.vx, d.s.vy), Math.max(speedCeil(d.s.phase)[1], d.startV)), floor });
  }
  return { type: 'noop' };
}
function cmdPull(player) {
  const d = player.skydive;
  if (!d || d.landed) return undefined;
  if (!d.s.chute) return { type: 'emote', message: 'You haven\'t got a parachute.' };
  if (d.s.phase !== 'fall') return { type: 'emote', message: 'It\'s already open.' };
  if (d.by === 'page') { sendToPlayer(player.id, { type: 'skydive_pull' }); return { type: 'noop' }; }
  open_(d);
  return { type: 'noop' };
}
// `pull` belongs to containers (`pull <thing> from <box>`), so it's only taken while you're falling.
registerInputMatcher(/^pull(\s+(the\s+)?(cord|ripcord|chute|parachute))?$/i, (args, raw, player) => (player.skydive ? cmdPull(player) : undefined), 'flight');
registerMoveGate(({ player }) => (player.skydive ? { block: true, message: "You're falling. There's nothing to walk on." } : undefined), 'flight');

// Dying some other way on the way down, and being moved by something that isn't the landing: the fall's over.
function drop(p) {
  const d = p?.skydive;
  if (!d) return;
  d.landed = true; divers.delete(d.pid); delete p.skydive;
  if (p.posture === 'flying') forceStand(p, 'skydive.over');
  sendToPlayer(p.id, { type: 'skydive_close' });
}
on('player.death', ({ player }) => drop(player));
on('zone.entered', ({ actor }) => { if (actor?.skydive && !actor.skydive.landed) drop(actor); });
// ⚠ LOGGING OUT DOESN'T CATCH YOU. The rest of the fall is flown out at once, the pack firing itself if there is one, and
// what the ground does is written to the row, never quite to death: a corpse needs somebody to be there.
on('player.logout', ({ id }) => {
  const d = divers.get(id), p = getLivePlayer(id);
  if (!d || !p) return;
  divers.delete(id); d.landed = true;
  for (let t = 0; t < 900 && !serverStep(d, 1); t++);
  const g = groundFor(Math.round(d.tx), Math.round(d.ty)), l = landing(d.s.vz, Math.hypot(d.s.vx, d.s.vy));
  p.hp = Math.max(1, (p.hp ?? 100) - Math.round(l.frac * (p.hp_max || 100)));
  delete p.skydive;
  query('UPDATE players SET hp=$1, current_zone=$2 WHERE id=$3', [p.hp, g?.id || p.current_zone, id]).catch((e) => console.error('[skydive] logout:', e.message));
});

/** Somebody falling, as a contact other views can draw (`vehicle.contacts`). Sync, RAM. */
export function diversNear(x, y, range) {
  const list = [];
  for (const d of divers.values()) {
    if (Math.max(Math.abs(d.tx - x), Math.abs(d.ty - y)) > range) continue;
    list.push({ id: 'diver_' + d.pid, cls: 'diver', x: +d.tx.toFixed(3), y: +d.ty.toFixed(3), alt: Math.round(d.s.z / FT_M), hdg: Math.round(((d.s.yaw / RAD) % 360 + 360) % 360),
      ias: Math.round(Math.hypot(d.s.vx, d.s.vy) / KT_MS), vs: Math.round(d.s.vz * 60 / FT_M), diver: { phase: d.s.phase, f: d.female ? 1 : 0, ...(d.s.chute ? { pack: 1 } : null) } });
  }
  return list;
}
export const commands = { skydive: cmdSkydive };
export const _test = { divers, ghosts, take, honest, touchDown, LAND };
