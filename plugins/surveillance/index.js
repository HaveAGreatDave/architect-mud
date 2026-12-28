// SPECTER surveillance — Phase 1 (Foundation).
// Player-deployable spy devices: plant / retrieve / sweep + a remote `feed` view
// and a battery/power tick. See docs/systems-surveillance.md.
//
// A planted device is a furniture row (object_type 'security_device', flags.concealed)
// whose id matches its security_devices row — mirroring the atm_units <-> furniture
// convention. Concealed furniture is filtered out of the room `look` (describe.js);
// `sweep` is how anyone locates hidden gear.

import { randomUUID } from 'crypto';
import { gatherHook } from '../../server/engine/plugins.js';
import { escAttr } from '../../server/engine/text.js';
import { loggedPanelsSync } from '../../server/engine/presentation.js';
import { textRender } from '../../server/engine/minigame.js';
import { query } from '../../server/models/db.js';
import { adjustCredits } from '../../server/engine/economy.js';
import { getZone, getZonePlayers, getZoneNpcs, getZoneEnemies, getLivePlayer, getAllLivePlayers, spawnEnemySync, removeEnemyInstance, hasActivePlayers, world, isStreetLanding, insertFurniture, updateFurniture, deleteFurniture, getFurnitureById, getZoneFurniture } from '../../server/engine/world.js';
import { resolveInventoryItem, giveItemById } from '../../server/engine/inventory.js';
// Pathing, stepping and neighbour lookups all left with `huntStep` — the search is
// the engine's CHASE node now, so this plugin no longer moves anything itself.
import { exitTargets, neighborZoneIds } from '../../server/engine/exits.js';
import { TILE_M } from '../../client/shared/world-scale.js';
import { skillCheck, awardSkillUse, effectiveSkill } from '../../server/engine/skills.js';
import { hackDifficulty, breachMargin, hasHackDeck, damageHackDeck } from '../../server/engine/hack-gear.js';
import { visibleIntoxication, drugForItem } from '../../server/engine/drugs.js';
import { getZoneVisibility, isZonePowered, LIGHT_LADDER } from '../../server/engine/environment.js';
import { sendToPlayer, sendToZone, getBroadcast } from '../../server/engine/messaging.js';
import { on, emit } from '../../server/engine/events.js';
import { getFlag, setFlag, updateFlagById } from '../../server/engine/flags.js';
import { schedule } from '../../server/engine/scheduler.js';
import { getTunable } from '../../server/engine/tunables.js';
import { reloadItem, deleteItemCache } from '../../server/engine/items-cache.js';
import { registerAction, dispatchAction } from '../../server/engine/actions.js';
// Nullcraft's view of this plugin's hardware. `nullSuppressed` is read by
// deviceStatus (see there); `cameraTargets` is the tech.targets contribution.
import { cameraTargets, nullSuppressed, carriedJamAt, veilFactor } from './nulltarget.js';
import { getCrimeStars, getCrimeWitness, getCrimeLabel, isCrimeEnabled } from '../../server/engine/crimes.js';
import { gameMsToReal, realMsToGame } from '../../server/engine/gametime.js';
// A camera somebody has sprayed over (graffiti's `tag camera`). See lens.js.
import { isLensPainted, lensDueForCrew, paintOf, PAINTED_FRAME } from './lens.js';

const COMPASS = new Set(['north', 'south', 'east', 'west', 'up', 'down', 'n', 's', 'e', 'w', 'u', 'd']);

// Cops don't chase a suspect who's currently airborne — you can't be apprehended
// or searched mid-flight (no-fly airspace still raises stars via the flight plugin;
// the pursuit simply waits until you're back on the ground). A player in a cockpit
// carries an `aircraftId`; that's the authoritative "in a plane" signal.
const isAirborne = (player) => !!player?.aircraftId;

// Battery drain per 5-minute tick, by device kind. sticky_cam @864 max ≈ 3 days;
// drone @864 ≈ 6 hours. Wired devices ignore this and follow zone power instead.
const DRAIN = { sticky_cam: 1, relay: 1, motion_sensor: 1, audio_sensor: 1, jammer: 2, spoofer: 2, drone: 12 };

// Adhesive sticky cams cook their own guts after a day on the wall — a planted cam
// is a burner, not an installation. Wired taps run off zone mains and are exempt.
// A sticky cam's cell cooks it off the wall after 24 hours — 24 GAME hours, matching
// the fiction and every in-world clock the player reads (was 24 real hours until
// 2026-07-21, which at the live time_scale of 3 was really three in-world days).
// Converted at the point of use, not at plant time, so a live time-scale change is
// honoured on the next sweep — the tick-driven pattern in gametime.js.
const STICKY_CAM_TTL_GAME_MS = 24 * 60 * 60 * 1000;
const stickyCamTtlRealMs = () => gameMsToReal(STICKY_CAM_TTL_GAME_MS);
export const __stickyCamTtl = () => ({ gameMs: STICKY_CAM_TTL_GAME_MS, realMs: stickyCamTtlRealMs() });

// ── Helpers ────────────────────────────────────────────────────────────────

// A device is drawing power (and thus producing a signal) when it isn't damaged and
// either has battery left or is wired into a powered zone.
function devicePowered(dev) {
  if (dev.is_damaged) return false;
  if (dev.wired) return isZonePowered(dev.zone_id);
  return (dev.battery || 0) > 0;
}

// Live text snapshot of what a device sees in its zone — the raw feed frame.
function feedSnapshot(zoneId) {
  const zone = getZone(zoneId);
  if (!zone) return 'NO SIGNAL: zone unreachable.';
  const players = getZonePlayers(zoneId) || [];
  const npcs = getZoneNpcs(zoneId) || [];
  const enemies = getZoneEnemies(zoneId) || [];
  const first = zone.description ? zone.description.split('.')[0] + '.' : zone.name;
  const visible = [
    ...players.map(p => p.handle),
    ...npcs.map(n => n.name),
    ...enemies.map(e => e.name),
  ].filter(Boolean);
  return visible.length ? `${first} Visible: ${visible.join(', ')}.` : `${first} No movement.`;
}

function clock() {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

function batteryPct(dev) {
  if (dev.wired) return isZonePowered(dev.zone_id) ? 'WIRED' : 'WIRED (dark)';
  const max = dev.battery_max || 1;
  return `${Math.round(((dev.battery || 0) / max) * 100)}%`;
}

// ── plant ────────────────────────────────────────────────────────────────
// plant <gear name> [direction] — conceal a carried device in the current zone.
async function cmdPlant(args, raw, player) {
  const words = [...args];
  let direction = 'north';
  if (words.length && COMPASS.has(words[words.length - 1].toLowerCase())) {
    direction = words.pop().toLowerCase();
  }
  const nameHint = words.join(' ').trim();

  const gear = await resolveInventoryItem(player, { tag: 'security_gear', name: nameHint || undefined, orderBy: 'i.name' });
  if (!gear) {
    return { type: 'error', message: nameHint
      ? `You aren't carrying a "${nameHint}" you can plant.`
      : "You aren't carrying any surveillance gear to plant." };
  }

  const t = gear.tags || {};
  const kind = t.device_kind || 'sticky_cam';
  const tier = parseInt(t.device_tier, 10) || 1;
  const batteryMax = parseInt(t.battery_max, 10) || 864;
  const wired = t.wired ? 1 : 0;
  const hackDiff = parseInt(t.hack_difficulty, 10) || 5;
  const concealBase = parseInt(t.concealment_base, 10) || 4;

  // Concealment quality is a Security check — a clean plant hides better.
  const chk = await skillCheck(player, 'security', 5);
  const concealment = Math.max(1, concealBase + chk.margin);

  const id = `secdev_${Date.now()}_${randomUUID().slice(0, 4)}`;
  const nowSec = Math.floor(Date.now() / 1000);

  await query(
    `INSERT INTO security_devices
       (id, owner_id, device_kind, zone_id, direction, tier, concealment,
        battery, battery_max, wired, hack_difficulty, placed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,$10,$11)`,
    [id, player.id, kind, player.current_zone, direction, tier, concealment,
     batteryMax, wired, hackDiff, nowSec]
  );
  invalidateDeviceCache();

  await insertFurniture({
    id, zone_id: player.current_zone, name: gear.name,
    description: gear.description || 'A discreet surveillance device.',
    object_type: 'security_device',
    flags: JSON.stringify({ security_device: true, device_id: id, concealed: true,
                            security_item_id: gear.item_id, device_kind: kind }),
    origin: 'player', owner_id: player.id,
  });

  if (gear.quantity > 1) await query('UPDATE player_inventory SET quantity=quantity-1 WHERE id=$1', [gear.inv_id]);
  else await query('DELETE FROM player_inventory WHERE id=$1', [gear.inv_id]);

  // Planting trains Security whether or not the concealment lands well — a
  // near-miss teaches as much (abs margin, see awardIp).
  await awardSkillUse(player.id, 'security', chk.margin);

  const quality = concealment >= 8 ? 'It all but vanishes.' : concealment >= 5 ? 'Nicely tucked away.' : 'It could be spotted by a careful eye.';
  const burnout = (kind === 'sticky_cam' && !wired) ? ' Its cell cooks the unit off the wall in 24 hours.' : '';
  return { type: 'output', message: `You conceal the ${gear.name} facing ${direction}. ${quality}${burnout}` };
}

// ── retrieve ────────────────────────────────────────────────────────────────
// retrieve <name> — pull a planted device and pocket it as gear again.
async function cmdRetrieve(args, raw, player) {
  const nameHint = args.join(' ').trim();
  if (!nameHint) return { type: 'error', message: 'Retrieve what? Try "retrieve <device name>".' };

  const want = nameHint.toLowerCase();
  const furn = getZoneFurniture(player.current_zone).find(f =>
    Object.hasOwn(f.flags || {}, 'security_device') && (f.name || '').toLowerCase().includes(want));
  if (!furn) return { type: 'error', message: `There's no "${nameHint}" here to retrieve. Try "sweep" first.` };

  const itemId = furn.flags?.security_item_id;
  await query('DELETE FROM security_devices WHERE id=$1', [furn.id]);
  invalidateDeviceCache();
  await deleteFurniture(furn.id);
  cameraBuffers.delete(furn.id);   // drop any in-memory rolling buffer for the pulled device

  if (itemId) {
    await giveItemById(player.id, itemId);
  }

  return { type: 'output', message: `You pry the ${furn.name} loose and pocket it.` };
}

// ── sweep ────────────────────────────────────────────────────────────────
// sweep — Security check to locate hidden surveillance gear in the current zone.
async function cmdSweep(args, raw, player) {
  const { rows } = await query(
    `SELECT d.id, d.device_kind, d.concealment, d.battery, d.battery_max, d.wired,
            d.is_damaged, d.zone_id, f.name
       FROM security_devices d JOIN furniture f ON f.id = d.id
      WHERE d.zone_id = $1`,
    [player.current_zone]
  );

  if (!rows.length) {
    return { type: 'output', message: 'You sweep the area for surveillance gear. Nothing here.' };
  }

  const found = [];
  let bestMargin = -99;
  for (const d of rows) {
    const chk = await skillCheck(player, 'security', d.concealment);
    if (chk.success) { found.push(d); bestMargin = Math.max(bestMargin, chk.margin); }
  }

  if (!found.length) {
    return { type: 'output', message: "You sweep the area. You don't find anything, but that doesn't mean it's clean." };
  }

  await awardSkillUse(player.id, 'security', bestMargin);
  const lines = found.map(d => {
    const state = devicePowered(d) ? `🔋 ${batteryPct(d)}` : 'OFFLINE';
    return `  • <span class="furniture-link">${d.name}</span> [${d.device_kind}]: ${state}`;
  });
  return { type: 'output', message: `You spot concealed gear:\n${lines.join('\n')}\n<span class="text-dim">(examine or retrieve by name)</span>` };
}

// ── feed ────────────────────────────────────────────────────────────────
// feed [name] — remote-view a device you own, from anywhere. Precursor to the
// Surveillance Hub panel (Phase 2).
async function cmdFeed(args, raw, player) {
  const nameHint = args.join(' ').trim();
  const { rows } = await query(
    `SELECT d.id, d.device_kind, d.zone_id, d.battery, d.battery_max, d.wired,
            d.is_damaged, d.is_recording, f.name, z.name AS zone_name
       FROM security_devices d
       JOIN furniture f ON f.id = d.id
       LEFT JOIN zones z ON z.id = d.zone_id
      WHERE d.owner_id = $1
      ORDER BY f.name`,
    [player.id]
  );
  if (!rows.length) return { type: 'error', message: "You don't have any surveillance devices deployed." };

  let target = rows[0];
  if (nameHint) {
    target = rows.find(d => d.name.toLowerCase().includes(nameHint.toLowerCase()));
    if (!target) return { type: 'error', message: `You have no deployed device matching "${nameHint}".` };
  } else if (rows.length > 1) {
    const list = rows.map(d => `  • ${d.name}: ${d.zone_name || d.zone_id} (${devicePowered(d) ? batteryPct(d) : 'OFFLINE'})`).join('\n');
    return { type: 'output', message: `SPECTER // deployed devices:\n${list}\n<span class="text-dim">Use "feed <name>" to view one.</span>` };
  }

  const fx = await getInterferenceZones();
  const status = deviceStatus(target, fx);
  const frame = deviceFrame(target, status);
  if (!frame) {
    const label = status === 'jammed' ? 'JAMMED' : status === 'damaged' ? 'DAMAGED' : 'NO SIGNAL';
    return { type: 'output', message: `[FEED ▸ ${target.name}]: <span class="text-red">${label}</span> (${status})` };
  }
  const rec = target.is_recording ? ' 🔴REC' : '';
  const header = `[FEED ▸ ${target.name}] ${target.zone_name || target.zone_id} · ${clock()} · 🔋${batteryPct(target)}${rec}`;
  return { type: 'output', message: `${header}\n<span class="broadcast-ambient">${frame}</span>` };
}

// ── Surveillance Hub (Phase 2) ───────────────────────────────────────────────
// A carried spy-deck (or a fixed security_console furniture) opens a multi-feed
// panel. While open, the player id sits in hubViewers and the tick pushes fresh
// frames every 5s. Client re-renders on each push.

const hubViewers = new Set(); // playerId
const panelWatchers = new Map(); // playerId -> Set(deviceId) — sticky-cam sidebar panels

// 'warden': the plate cameras on poles at main-street junctions (scripts/content/warden-sites.mjs, plugins/patrol)
const CAM_KINDS = new Set(['sticky_cam', 'drone', 'warden']);

// Jammers/spoofers create per-zone interference. Cheap 4s cache so we don't
// re-query for every tile/feed lookup within a tick.
let _fxCache = { ts: 0, jammed: new Set(), spoofed: new Set() };
// ── The device snapshot ───────────────────────────────────────────────────────
//
// security_devices is small (tens of rows) and read constantly: the 5s tick used
// to fire one SELECT for recording cams, one for motion sensors, one for
// interference zones, and then one MORE per occupied zone to ask "is a camera
// watching here?" — measured at ~97 round trips per 75 s on an idle server with
// a single player standing still, 45% of all its database traffic.
//
// So read the whole table once and answer all four questions from that.
//
// The snapshot is re-read only when something says the table changed. It used
// to be a 12 s TTL, which meant one SELECT every 12 s for as long as anyone was
// online, and that alone kept Neon awake for the whole session even when no
// device had changed in hours.
//
// Who calls invalidateDeviceCache():
//   - every writer in this file (plant, retrieve, record, smash, hijack, pilot,
//     destroyDevice, batteryTick);
//   - the two Nullcraft writers in nulltarget.js (hijack and sabotage), through
//     the wrapper on the 'tech.targets' hook at the bottom of this file;
//   - the 'zone.delete' hook, because deleting a zone sets zone_id to NULL here
//     through the foreign key.
// Nothing else in the running server writes security_devices.
//
// The backstop is for writers outside the process: the CODEX content deploy
// upserts the police devices into prod while the server is up, and regress.js writes rows
// directly. Half an hour is one SELECT per 30 min while someone is online.
//
// A write that lands while a read is in flight bumps _devGen, so that read's
// result isn't stamped fresh and the next call reads again. Without that, a
// read that started just before a plant could hide the new camera for the
// whole backstop window.
const DEV_SNAPSHOT_BACKSTOP_MS = 30 * 60 * 1000;
let _devCache = { ts: 0, rows: [] };
let _devGen = 0;        // bumped by every invalidation
let _devRead = null;    // { gen, promise } for the read in flight, if any
async function allDevices(force = false) {
  if (force) invalidateDeviceCache();
  if (_devCache.ts && Date.now() - _devCache.ts < DEV_SNAPSHOT_BACKSTOP_MS) return _devCache.rows;
  // Share a read already in flight, but only one that started after the last
  // invalidation. An older one may have read the table before the write.
  if (_devRead && _devRead.gen === _devGen) return _devRead.promise;
  const gen = _devGen;
  const promise = query('SELECT * FROM security_devices')
    .catch(() => ({ rows: null }))
    .then(({ rows }) => {
      // A failed read must not be cached as "no devices": that would silently
      // switch surveillance off. Keep the last good snapshot, still marked
      // stale, so the next call tries again.
      if (!rows) return _devCache.rows;
      // Raced by a write: hand these rows to the callers who asked before it,
      // but leave the cache alone so the next call reads again.
      if (gen !== _devGen) return rows;
      _devCache = { ts: Date.now(), rows };
      return rows;
    })
    .finally(() => { if (_devRead?.promise === promise) _devRead = null; });
  _devRead = { gen, promise };
  return promise;
}
// Called after every write to security_devices, so the next allDevices() reads
// the table again (placing a camera, then immediately looking at it).
function invalidateDeviceCache() { _devGen++; _devCache = { ts: 0, rows: _devCache.rows }; }

// Zones a player-planted camera is watching, off the snapshot above.
//
// This exists for ONE outside caller: the broadcast plugin's talkshow guest must
// never materialise on camera, so it kept its own 15s
// `SELECT DISTINCT zone_id FROM security_devices …` — the same table this file
// was then re-reading every 4 s, measured as the two largest items in the idle round-trip
// floor. Exporting the answer instead of the table keeps the ownership right:
// broadcast learns nothing about device kinds, damage or powering, and if the
// predicate for "watched" ever changes it changes here, once.
export async function watchedZones() {
  const out = new Set();
  for (const d of await allDevices()) {
    if (CAM_KINDS.has(d.device_kind) && !d.is_damaged && d.zone_id && !isLensPainted(d)) out.add(d.zone_id);
  }
  return out;
}

async function getInterferenceZones() {
  const now = Date.now();
  if (now - _fxCache.ts < 4000) return _fxCache;
  const rows = (await allDevices()).filter(d =>
    ['jammer', 'spoofer', 'relay'].includes(d.device_kind) && d.is_powered === 1 && d.is_damaged === 0);
  const jammed = new Set(), spoofed = new Set(), relayed = new Set();
  for (const r of rows) {
    if (r.device_kind === 'jammer') jammed.add(r.zone_id);
    else if (r.device_kind === 'spoofer') spoofed.add(r.zone_id);
    else relayed.add(r.zone_id);
  }
  // A powered relay punches signal through a jammer in the same zone.
  for (const z of relayed) jammed.delete(z);

  // ── The carried half ───────────────────────────────────────────────────────
  // A Null walking around with a running jammer floods the same band a planted
  // one does, so it lands in the same Set and every reader downstream cannot
  // tell them apart — which is the point. The merge happens HERE, in the owner
  // of the planted half, so the dependency runs one way: nullcraft.js publishes
  // `carriedJamAt` and knows nothing about devices, relays or precedence.
  //
  // Deliberately merged AFTER the relay pass. A planted relay is wired into the
  // building and hardened; a bag jammer somebody just switched on is not the
  // thing it was installed to defeat.
  for (const p of getAllLivePlayers()) {
    if (p.current_zone && carriedJamAt(p.current_zone) > 0) jammed.add(p.current_zone);
  }

  _fxCache = { ts: now, jammed, spoofed };
  return _fxCache;
}

// ── Sensor alerts (Phase 5) ──────────────────────────────────────────────────
// Motion/audio sensors don't stream video — they push alerts to their owner's
// hub alert strip (and ping the owner if online).
const alertsByOwner = new Map();   // ownerId -> [{ ts, t, text, zone }]
const sensorMemory = new Map();     // deviceId -> Set(names seen last tick)

function pushAlert(ownerId, text, zone) {
  if (!ownerId) return;
  const ring = alertsByOwner.get(ownerId) || [];
  ring.unshift({ ts: Date.now(), t: clock(), text, zone: zone || '' });
  while (ring.length > 30) ring.pop();
  alertsByOwner.set(ownerId, ring);
  sendToPlayer(ownerId, { type: 'system', message: `<span class="text-red">⚠ SPECTER</span> ${text}` });
}

function getAlerts(ownerId) {
  return (alertsByOwner.get(ownerId) || []).slice(0, 12).map(a => ({ t: a.t, text: a.text, zone: a.zone }));
}

// Poll motion sensors each tick: alert when a player or enemy newly enters a
// watched zone. (No engine movement event exists, so occupancy diffing it is.)
async function pollSensors() {
  const rows = (await allDevices()).filter(d => d.device_kind === 'motion_sensor');
  const zoneName = id => getZone(id)?.name || id;
  for (const d of rows) {
    if (!devicePowered(d)) { sensorMemory.delete(d.id); continue; }
    const present = new Set([
      ...(getZonePlayers(d.zone_id) || []).map(p => p.handle),
      ...(getZoneEnemies(d.zone_id) || []).map(e => e.name),
    ].filter(Boolean));
    const known = sensorMemory.has(d.id);       // skip baseline tick — only alert on real arrivals
    const last = sensorMemory.get(d.id) || new Set();
    if (known) {
      const entered = [...present].filter(n => !last.has(n));
      if (entered.length) pushAlert(d.owner_id, `MOTION: ${entered.join(', ')} in ${zoneName(d.zone_id)}.`, zoneName(d.zone_id));
    }
    sensorMemory.set(d.id, present);
  }
}

function deviceStatus(d, fx) {
  if (d.is_damaged) return 'damaged';
  if (!devicePowered(d)) return 'offline';
  if (CAM_KINDS.has(d.device_kind)) {
    // Paint beats jam and spoof: whatever the signal carries, the lens sees paint.
    // Every reader downstream (hub, TV patch, door panel, recording) takes it from here.
    if (isLensPainted(d)) return 'painted';
    if (fx.jammed.has(d.zone_id)) return 'jammed';   // jam beats spoof
    if (fx.spoofed.has(d.zone_id)) return 'spoofed';
  }
  // ── The ONE place Nullcraft touches surveillance ───────────────────────────
  // A Null operation against this specific device is resolved here rather than
  // anywhere downstream, so `cameraLiveInZone`, `isWitnessed`, `feedSnapshot`
  // and the hub all inherit it without knowing Nullcraft exists. That is the
  // whole point: a Null-jammed camera and a jammer-furniture-jammed camera must
  // be indistinguishable to every reader, and they are, because they arrive at
  // the same two strings from the same function.
  //
  // Sync by contract — nullSuppressed reads RAM timestamps, never the database.
  const nulled = nullSuppressed(d.id);
  if (nulled) return nulled;
  return 'ok';
}

// A spoofed cam shows a plausible empty-room frame instead of the truth.
function spoofFrame(zoneId) {
  const zone = getZone(zoneId);
  if (!zone) return 'No movement.';
  const first = zone.description ? zone.description.split('.')[0] + '.' : zone.name;
  return `${first} No movement.`;
}

function deviceFrame(d, status) {
  if (status === 'spoofed') return spoofFrame(d.zone_id);
  if (status === 'painted') return PAINTED_FRAME;
  if (status !== 'ok') return null;
  if (CAM_KINDS.has(d.device_kind)) return feedSnapshot(d.zone_id);
  switch (d.device_kind) {
    case 'jammer':  return '▓ SIGNAL JAMMER: feeds in this sector are down.';
    case 'spoofer': return '▓ FEED SPOOFER: cams here play clean footage.';
    case 'relay':   return '▨ RELAY ONLINE: extending network reach.';
    case 'motion_sensor':
    case 'audio_sensor': return '◉ SENSOR ARMED: watching for movement.';
    default: return 'ONLINE.';
  }
}

// Runs every 5 s per open hub and per pinned panel, so it reads no database:
// the devices come off the snapshot, the name off the furniture cache and the
// zone name off the zone map. It was a JOIN over security_devices, furniture
// and zones on every pass, which kept Neon awake for as long as a hub was open.
async function buildTiles(ownerId) {
  const fx = await getInterferenceZones();
  const rows = [];
  for (const d of await allDevices()) {
    if (d.owner_id !== ownerId) continue;
    // The JOIN this replaced dropped a device with no furniture twin; so does this.
    const f = getFurnitureById(d.id);
    if (!f) continue;
    rows.push({ ...d, name: f.name, zone_name: getZone(d.zone_id)?.name ?? null });
  }
  rows.sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')));
  return rows.map(d => {
    const status = deviceStatus(d, fx);
    const buf = cameraBuffers.get(d.id);
    return {
      id: d.id,
      name: d.name,
      kind: d.device_kind,
      tier: d.tier || 1,
      zone: d.zone_name || d.zone_id,
      status,                                  // ok | offline | damaged | painted | jammed | spoofed
      battery: batteryPct(d),
      recording: !!d.is_recording,
      full: !!buf?.full,                       // buffer hit its cap → stopped until clip/clear
      bufferLines: buf?.frames.length || 0,    // lines on tape waiting to be clipped
      frame: deviceFrame(d, status),
      ts: clock(),
      // GAME minutes left before the 24-game-hour sticky-cam burnout (null = doesn't
      // expire). Game, not real: the Tablet renders this as "⏻ 23h" and the plant copy
      // promises 24 hours, so a real-time figure would contradict both.
      expiresIn: (d.device_kind === 'sticky_cam' && !d.wired && d.placed_at)
        ? Math.max(0, Math.round(realMsToGame(Number(d.placed_at) * 1000 + stickyCamTtlRealMs() - Date.now()) / 60000))
        : null,
    };
  });
}

async function buildHubPayload(player, open) {
  return {
    type: open ? 'surveillance_hub' : 'surveillance_hub_update',
    net: { name: `SPECTER // ${player.handle || 'OPERATOR'}`, color: '#39ff9e' },
    tiles: await buildTiles(player.id),
    alerts: getAlerts(player.id),
  };
}

async function playerHasSpyDeck(playerId) {
  return !!(await resolveInventoryItem(playerId, { tag: 'spy_deck', topLevel: false }));
}

// ── SPECTER install (the hack-deck program) ──────────────────────────────────
// Access to SPECTER on the tablet is bought as a one-shot install program (an
// item tagged `specter_program`): `use` it and it flashes SPECTER onto the tablet
// (a player flag) and burns itself out. Distinct from the carried spy_deck the
// standalone hub still uses — the tablet app gates on this flag instead.
const SPECTER_FLAG = 'specter_installed';
export async function isSpecterInstalled(player) {
  const v = await getFlag('player', SPECTER_FLAG, player);
  return v === '1' || v === 1 || v === true;
}

// use <specter program> — install SPECTER onto the tablet, consuming the item.
async function doInstallSpecter(args, raw, player) {
  const nameHint = args.join(' ').trim().toLowerCase();
  const it = await resolveInventoryItem(player, { tag: 'specter_program', name: nameHint || undefined });
  if (!it) return undefined; // named something else / not carrying one — let other handlers try
  if (await isSpecterInstalled(player)) {
    return { type: 'error', message: 'SPECTER is already installed on your tablet: this program has nothing left to do.' };
  }
  if (it.quantity > 1) await query('UPDATE player_inventory SET quantity=quantity-1 WHERE id=$1', [it.inv_id]);
  else await query('DELETE FROM player_inventory WHERE id=$1', [it.inv_id]);
  await setFlag('player', SPECTER_FLAG, '1', player);
  // The install already landed (flag set, drive consumed). The client plays the
  // firmware-flasher animation (USB-insert → hackery boot/flash → SPECTER online);
  // `message` is the transcript fallback if the overlay can't render.
  return { type: 'specter_install', item: it.name,
    message: `You slot the ${it.name} into the tablet. A firmware flasher boots, tears through the tablet's signature check, and writes SPECTER to ROM. <span class="item-grant">SPECTER is now installed. Open your <b>tablet</b> → Surveillance.</span>` };
}

// ── The hub, written out ─────────────────────────────────────────────────────
// A SNAPSHOT, not a stream, and that is the whole design decision here.
//
// The panel is fed by a 5-second tick. Pushing that to a log would be a wall of
// near-identical readouts — twelve a minute, forever — which is precisely what the
// pacing rule forbids (docs/systems-display-mode.md: "never faster than a person
// reads"). A live panel and a scrolling log want opposite things from the same
// data: the panel wants to always be current, the log wants to be worth reading.
//
// So at the bottom rung `hub` prints the network once and does NOT register a
// viewer — no tick, no stream. Type it again for a fresh look. That is also how
// somebody would actually use a deck: you check it, you don't stare at it.
function renderHubText(payload) {
  const out = [`<span class="text-cyan">${escAttr(payload.net?.name || 'SPECTER')}</span>`];

  for (const a of payload.alerts || []) {
    out.push(`<span class="text-red">⚠ ${escAttr(typeof a === 'string' ? a : (a.text || a.message || ''))}</span>`);
  }

  if (!payload.tiles?.length) {
    out.push('<span class="text-dim">No devices on the network. <b>plant</b> one to start.</span>');
    return out.join('\n');
  }

  const STATUS = { ok: 'text-green', offline: 'text-dim', damaged: 'text-red', jammed: 'text-amber', spoofed: 'text-amber' };
  for (const t of payload.tiles) {
    const cls = STATUS[t.status] || 'text-dim';
    const bits = [`<span class="${cls}">${escAttr(String(t.status).toUpperCase())}</span>`];
    if (t.battery != null) bits.push(`${t.battery}%`);
    if (t.recording) bits.push(t.full ? '<span class="text-amber">TAPE FULL</span>' : '<span class="text-red">● REC</span>');
    if (t.bufferLines) bits.push(`${t.bufferLines} on tape`);
    if (t.expiresIn != null) bits.push(`⏻ ${Math.round(t.expiresIn / 60)}h`);

    out.push(`  <b>${escAttr(t.name)}</b> <span class="text-dim">· ${escAttr(t.zone || '')} · ${bits.join(' · ')}</span>`);
    // The frame IS the feed — what the camera can see right now. Without it this is
    // an inventory list, not surveillance.
    if (t.frame) out.push(`      <span class="ambient">${escAttr(t.frame)}</span>`);
  }
  out.push('<span class="text-dim">hub to refresh · record &lt;name&gt; · clip &lt;name&gt; · devices · destruct &lt;name&gt;</span>');
  return out.join('\n');
}

// Register the player as a hub viewer and return the open payload. The command
// pipeline delivers the return value to the client, so we don't also sendToPlayer
// here (that would double-open); the tick uses sendToPlayer for live updates.
async function openHubFor(player) {
  if (loggedPanelsSync(player)) {
    // Deliberately NOT added to hubViewers — see renderHubText. A snapshot, and
    // the tick never touches them, so there is nothing to leak either.
    return { type: 'output', message: renderHubText(await buildHubPayload(player, true)) };
  }
  hubViewers.add(player.id);
  return buildHubPayload(player, true);
}

// hub — open the Surveillance Hub (requires a carried spy-deck).
async function cmdHub(args, raw, player) {
  if (!await playerHasSpyDeck(player.id)) {
    return { type: 'error', message: 'You need a surveillance deck to pull a feed. (No deck in hand.)' };
  }
  return openHubFor(player);
}

// hubclose — silent; client fires this when the panel closes.
async function cmdHubClose(args, raw, player) {
  hubViewers.delete(player.id);
  return { type: 'noop' };
}

// use <deck> — carried spy-deck path.
async function doUseSpyDeck(args, raw, player) {
  if (!await playerHasSpyDeck(player.id)) return undefined; // fall through
  const nameHint = args.join(' ').trim().toLowerCase();
  if (nameHint) {
    const hit = await resolveInventoryItem(player, { tag: 'spy_deck', name: nameHint, topLevel: false });
    if (!hit) return undefined; // named something else — let other handlers try
  }
  return openHubFor(player);
}

// use <security console> — fixed furniture path.
async function doUseConsole(args, raw, player) {
  const want = args.join(' ').trim().toLowerCase();
  const station = getZoneFurniture(player.current_zone).find(f =>
    Object.hasOwn(f.flags || {}, 'security_console') && (!want || (f.name || '').toLowerCase().includes(want)));
  if (!station) return undefined;
  return openHubFor(player);
}

// Capture a frame into every recording device's buffer, then push live updates
// to open hubs. Scheduled every 5s; the scheduler idle-gates it, so it doesn't
// fire on an empty world (recording resumes on the next login) — the world is
// frozen with no players anyway, so there's nothing to capture. Running it
// unconditionally is what used to keep Neon's compute awake 24/7.
async function surveillanceTick() {
  await refreshRecordingCams();
  await pollSensors();
  await scanActiveCrimes();
  // buildHubPayload only ever reads `id` and `handle`, both of which are already
  // on the live player object — so this used to be one round trip PER OPEN HUB,
  // every 5 s, to re-fetch two columns we were holding in memory. The live lookup
  // is also the stricter existence check: the old query asked whether a row
  // existed in `players`, which stays true after logout, so a viewer whose
  // logout hook didn't fire was pushed to forever.
  for (const playerId of [...hubViewers]) {
    const viewer = getLivePlayer(playerId);
    if (!viewer) { hubViewers.delete(playerId); continue; }
    sendToPlayer(playerId, await buildHubPayload(viewer, false));
  }
  for (const playerId of panelWatchers.keys()) await pushPanelFeeds(playerId);
}

schedule('5s', () => surveillanceTick().catch(e => console.error('[surveillance] hub tick error:', e.message)));

on('player.logout', ({ id }) => { hubViewers.delete(id); panelWatchers.delete(id); });

// ── Sticky-cam sidebar panels ────────────────────────────────────────────────
// The game client's custom "Sticky cams" panel pins device ids; we push a
// per-cam frame on the same 5s cadence. Reuses buildTiles so status/frame logic
// (power, jam, spoof, damage) stays in one place.
async function camCatalog(playerId) {
  const tiles = await buildTiles(playerId);
  return tiles.filter(t => CAM_KINDS.has(t.kind)).map(t => ({ id: t.id, label: t.name }));
}

async function pushPanelFeeds(playerId) {
  const want = panelWatchers.get(playerId);
  if (!want || !want.size) { panelWatchers.delete(playerId); return; }
  const tiles = await buildTiles(playerId);
  for (const t of tiles) {
    if (want.has(t.id)) sendToPlayer(playerId, { type: 'panel_feed', feed: t.id, status: t.status, frame: t.frame, label: t.name });
  }
}

on('panel.catalog', async ({ playerId }) => {
  sendToPlayer(playerId, { type: 'panel_catalog', cameras: await camCatalog(playerId) });
});

on('panel.watch', async ({ playerId, feeds }) => {
  if (!feeds || !feeds.length) { panelWatchers.delete(playerId); return; }
  panelWatchers.set(playerId, new Set(feeds));
  await pushPanelFeeds(playerId); // immediate first frame, don't wait for the tick
});

// ── Recording & datachips (Phase 3) ──────────────────────────────────────────
// A recording device banks a frame each tick into its ring buffer. `clip` exports
// the buffer to a security_clips row + a physical datachip item you can replay,
// trade, or hand to the police as evidence. Crimes witnessed in-frame get tagged.

// In-memory ring of recent crimes per zone, so a clip that overlaps a killing
// carries the evidence tag. Rebuilt on restart (fine — clips stamp at export time).
const crimeLog = new Map(); // zoneId -> [{ ts, tag }]
function logCrime(zoneId, tag) {
  if (!zoneId) return;
  const ring = crimeLog.get(zoneId) || [];
  ring.push({ ts: Date.now(), tag });
  while (ring.length > 50) ring.shift();
  crimeLog.set(zoneId, ring);
  // Fire-and-forget: bank evidence on any camera recording this zone. Kept off
  // the caller's path so crime handling never blocks on clip I/O.
  autoClipZone(zoneId).catch(() => {});
}
on('player.death', async ({ player }) => {
  // Getting downed clears the victim's own wanted level (death / arrest).
  if (player?.id && wantedRuntime.has(player.id)) await clearWanted(player.id, 'you were taken down');
  // …and cools the invisible heat with it — a takedown resets the slow burn too.
  if (player?.id && heatRuntime.has(player.id)) {
    heatRuntime.delete(player.id);
    await setFlag('player', 'heat', 0, player).catch(() => {});
    sendHeatHud(player.id, 0);
  }
  // Drop any live arrest prompt — being downed supersedes it.
  if (player?.id) { const ap = apprehending.get(player.id); if (ap?.timer) clearTimeout(ap.timer); apprehending.delete(player.id); }

  const zoneId = player?.current_zone;
  if (!zoneId) return;
  logCrime(zoneId, 'murder');

  // Audio sensors in the zone catch the gunfire / scream.
  const { rows } = await query(
    `SELECT owner_id, battery, battery_max, wired, is_damaged, zone_id, device_kind
       FROM security_devices WHERE zone_id=$1 AND device_kind='audio_sensor'`, [zoneId]
  ).catch(() => ({ rows: [] }));
  const zoneName = getZone(zoneId)?.name || zoneId;
  for (const d of rows) {
    if (devicePowered(d)) pushAlert(d.owner_id, `AUDIO: gunfire and a scream in ${zoneName}.`, zoneName);
  }
  // Charging the killer is owned entirely by the crime-registry listener below
  // (raiseCrime(killer, 'murder', …) — stars + PD evidence + dispatch in one path).
});

function parseBuffer(raw) {
  if (Array.isArray(raw)) return raw;
  try { return JSON.parse(raw || '[]'); } catch { return []; }
}

// Camera rolling buffer lives in memory, not Postgres (Phase 4). The old design
// rewrote the entire security_devices.recording_buffer JSON array every 5s per
// recording camera — time passing treated as a database mutation. Frames are
// lightweight text (see feedSnapshot), so the whole rolling window fits in RAM;
// the only durable artifact is a clip, which is already event-driven (cmdClip /
// auto-clip → security_clips + a datachip item). Nothing else reads the column.
const MAX_CAMERA_BUFFER = 500;       // hard ceiling regardless of storage_limit's configured value
const AUTO_CLIP_DEBOUNCE_MS = 60_000; // one auto-clip per camera per minute, so a shootout isn't a clip flood

class CameraBuffer {
  constructor(limit) {
    this.limit = Math.max(1, Math.min(limit, MAX_CAMERA_BUFFER));
    this.frames = [];
    this.zoneId = null;       // refreshed each capture — used to route auto-clips
    this.ownerId = null;      // "
    this.lastAutoClip = 0;
    this.full = false;        // true once the buffer hit its cap — stops recording until reset
  }
  push(frame) {               // frame.ts is stamped by the caller at capture time — never later,
    // Cap = stop, not roll-over: once the buffer is full it banks nothing more
    // until the operator clips or clears it through SPECTER. This preserves the
    // whole window as a fixed reel rather than silently dropping the oldest line.
    if (this.frames.length >= this.limit) { this.full = true; return; }
    // Content-diff (Phase 7a): if the room looks identical to the last banked
    // frame, don't churn the ring. An NPC entering/leaving/acting changes the
    // visible-actor text → a new frame lands whether or not a player is online,
    // so NPC-only history stays accurate; a genuinely static room banks nothing.
    // Also stops duplicate frames from eating the fixed buffer ceiling, so the
    // capped history covers more real events.
    const last = this.frames[this.frames.length - 1];
    if (last && last.text === frame.text) return;
    this.frames.push(frame);  // or a delayed clip would shift the window under the timestamps
    if (this.frames.length >= this.limit) this.full = true;
  }
  reset() { this.frames = []; this.full = false; }
}
const cameraBuffers = new Map(); // deviceId → CameraBuffer, created lazily on first line

// Zone → [{ id, ownerId }] of the 'ok' recording cameras there, refreshed each
// tick so the (frequent) zone.broadcast line-capture never touches the DB.
let recordingCamsByZone = new Map();
// The zone-message types a camera logs as a line: speech (`say`) and everything
// the room narrates (`zone_event` — arrivals, exits, emotes, actions). Ambience,
// weather, TV, system lines are deliberately excluded.
const CAM_LINE_TYPES = new Set(['say', 'zone_event']);

// The rolling per-clip line budget — a global tunable editable in the devpanel
// Crime tab (camera_buffer_lines), default 25, hard-capped at MAX_CAMERA_BUFFER.
function currentBufferLimit() {
  const v = Number(getTunable('camera_buffer_lines', 25));
  if (!Number.isFinite(v) || v < 1) return 25;
  return Math.min(Math.round(v), MAX_CAMERA_BUFFER);
}
function stripTags(s) { return String(s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(); }

// Refresh the zone→recording-cams index (drives the event-line capture below) and
// keep every live buffer's rolling limit in step with the devpanel tunable.
// Cameras no longer snapshot the room on a timer — they log real zone activity
// (speech, arrivals, exits, emotes, actions) as it happens, via zone.broadcast.
async function refreshRecordingCams(force = false) {
  const rows = (await allDevices(force)).filter(d => d.is_recording === 1);
  const fx = await getInterferenceZones();
  const map = new Map();
  const limit = currentBufferLimit();
  for (const d of rows) {
    if (!CAM_KINDS.has(d.device_kind)) continue;
    if (deviceStatus(d, fx) !== 'ok') continue;   // offline/jammed/spoofed → records nothing
    let arr = map.get(d.zone_id);
    if (!arr) { arr = []; map.set(d.zone_id, arr); }
    arr.push({ id: d.id, ownerId: d.owner_id });
    const buf = cameraBuffers.get(d.id);
    if (buf) {
      buf.limit = limit; buf.zoneId = d.zone_id; buf.ownerId = d.owner_id;
      // Only trim if the tunable cap was *lowered* under a live buffer (a config
      // change); normal capture never overflows because push() stops at the cap.
      while (buf.frames.length > limit) buf.frames.shift();
      if (buf.frames.length >= limit) buf.full = true;
    }
  }
  recordingCamsByZone = map;
}

// Every zone-wide message (server/index.js emits zone.broadcast for each) is a
// candidate CCTV line. Cheap: reads the in-memory cam index, never the DB, and
// only for whitelisted activity types.
function captureZoneLine(zoneId, msg) {
  if (!zoneId || !msg || !CAM_LINE_TYPES.has(msg.type)) return;
  const cams = recordingCamsByZone.get(zoneId);
  if (!cams || !cams.length) return;
  const text = stripTags(msg.message);
  if (!text) return;
  // Tag the line by kind so the microreel viewer can colour speech apart from
  // narration/emotes. `say` = spoken dialogue; everything else the room narrates
  // (arrivals, exits, emotes, actions) is an `event`.
  const kind = msg.type === 'say' ? 'say' : 'event';
  const line = { t: clock(), ts: Date.now(), text, kind };
  const limit = currentBufferLimit();
  for (const cam of cams) {
    let buf = cameraBuffers.get(cam.id);
    if (!buf) { buf = new CameraBuffer(limit); cameraBuffers.set(cam.id, buf); }
    buf.limit = limit; buf.zoneId = zoneId; buf.ownerId = cam.ownerId;
    buf.push(line);
  }
}
on('zone.broadcast', ({ zoneId, msg }) => captureZoneLine(zoneId, msg));

// Regress-only seams (nothing else calls these in production): drive a cam-index
// refresh + a synthetic zone line, and read a device's rolling buffer.
export async function __refreshRecordingCams() { return refreshRecordingCams(true); }
export function __captureZoneLine(zoneId, msg) { return captureZoneLine(zoneId, msg); }
export function __cameraFrames(deviceId) { return (cameraBuffers.get(deviceId)?.frames || []).slice(); }
export function __cameraFull(deviceId) { return !!cameraBuffers.get(deviceId)?.full; }

// A crime raised in a zone auto-banks a durable evidence record for every
// actively-recording camera watching it (Phase 4b) — a security_clips row only,
// no automatic item, so it works even if the owner is offline or has no room in
// their kit. They pull the physical datachip later with `collect`. Debounced per
// camera so a burst of crimes doesn't spawn a burst of clips.
async function autoClipZone(zoneId) {
  const now = Date.now();
  for (const [id, buf] of cameraBuffers) {
    if (buf.zoneId !== zoneId || !buf.ownerId || !buf.frames.length) continue;
    if (now - buf.lastAutoClip < AUTO_CLIP_DEBOUNCE_MS) continue;
    buf.lastAutoClip = now;
    const clip = await createSecurityClip(id, buf.frames.slice(), zoneId, buf.ownerId).catch(() => null);
    if (clip) sendToPlayer(buf.ownerId, { type: 'system', message:
      `<span class="text-red">⚠ EVIDENCE</span>: your camera banked a clip. Use "collect" to pull the datachip.` });
  }
}

// record [name] — toggle recording on a device you own (in the current zone, or by name).
async function cmdRecord(args, raw, player) {
  const nameHint = args.join(' ').trim();
  const params = [player.id];
  let sql = `SELECT d.id, d.is_recording, f.name, n.is_police FROM security_devices d JOIN furniture f ON f.id=d.id
             LEFT JOIN security_networks n ON n.id=d.network_id
             WHERE d.owner_id=$1`;
  if (nameHint) { sql += ` AND (d.id=$2 OR f.name ILIKE $3)`; params.push(nameHint, `%${nameHint}%`); }
  sql += ` ORDER BY f.name LIMIT 1`;
  const { rows } = await query(sql, params);
  const dev = rows[0];
  if (!dev) return { type: 'error', message: nameHint ? `You have no deployed device matching "${nameHint}".` : "You have no deployed devices to record." };
  const next = dev.is_recording ? 0 : 1;
  // Police-network invariant (Phase 4c): observation is allowed, recording is
  // not. Enforced on network authority, not device kind — holds even if some
  // future system tries to arm recording on a PD unit. Ownership gating already
  // keeps players off org devices today; this is defence in depth.
  if (next && dev.is_police) return { type: 'error', message: 'Recording capability unavailable on this network.' };
  await query('UPDATE security_devices SET is_recording=$1 WHERE id=$2', [next, dev.id]);
  invalidateDeviceCache();
  return { type: 'output', message: next
    ? `<span class="text-red">●REC</span> ${dev.name} is now recording.`
    : `Recording stopped on ${dev.name}.` };
}

// Durable evidence, step 1: persist the frames to a security_clips row and stamp
// any overlapping crimes. No item is created — that's physicalizeClip's job.
// The datachip item id is derived from the clip id, so physicalization is
// idempotent (a clip maps to exactly one datachip).
async function createSecurityClip(deviceId, frames, zoneId, ownerId) {
  const clipId = `clip_${Date.now()}_${randomUUID().slice(0, 4)}`;
  const firstTs = frames[0]?.ts || 0;
  const crimeTags = [...new Set((crimeLog.get(zoneId) || []).filter(c => c.ts >= firstTs).map(c => c.tag))];
  const capturedAt = Math.floor(Date.now() / 1000);
  await query(
    `INSERT INTO security_clips (id, device_id, zone_id, owner_id, frames, captured_at, crime_tags)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [clipId, deviceId, zoneId, ownerId, JSON.stringify(frames), capturedAt, JSON.stringify(crimeTags)]
  );
  return { id: clipId, device_id: deviceId, zone_id: zoneId, owner_id: ownerId, frames, captured_at: capturedAt, crime_tags: crimeTags };
}

// Durable evidence, step 2: mint the physical datachip item + inventory row for
// an existing clip. ON CONFLICT makes a second call a no-op, so collecting an
// already-collected clip can't spawn a duplicate item.
async function physicalizeClip(clipRow, player) {
  const itemId = `item_datachip_${clipRow.id}`;
  const zoneName = clipRow.zone_name || clipRow.zone_id || 'UNKNOWN';
  const crimeTags = Array.isArray(clipRow.crime_tags) ? clipRow.crime_tags : parseBuffer(clipRow.crime_tags);
  const frames = Array.isArray(clipRow.frames) ? clipRow.frames : parseBuffer(clipRow.frames);
  const evidenceTag = crimeTags.length ? ` [EVIDENCE: ${crimeTags.join(', ').toUpperCase()}]` : '';
  // A chip is a mini-cassette: it also carries a hidden scripted broadcast of its
  // footage (media_cassette + broadcast_id), so it can be `load`ed into any media
  // deck and aired on the zone's TVs — as well as replayed privately with `use`.
  const broadcastId = `bc_clip_${clipRow.id}`;
  await query(
    `INSERT INTO items (id, name, description, type, weight, value, tags)
     VALUES ($1,$2,$3,'evidence',60,$4,$5) ON CONFLICT (id) DO NOTHING`,
    [itemId, `Datachip: ${zoneName}`,
     `A slab of black storage glass, edge-lit amber. Holds ${frames.length} frames of surveillance footage from ${zoneName}.${evidenceTag} <span class="text-dim">(use it to replay, or load it into a media deck to broadcast it.)</span>`,
     crimeTags.length ? 250 : 40,
     JSON.stringify({ datachip: true, clip_id: clipRow.id, media_cassette: true, broadcast_id: broadcastId })]
  );
  await reloadItem(itemId);
  await query(
    `INSERT INTO player_inventory (id,player_id,item_id,quantity,condition) VALUES ($1,$2,$3,1,1.0)`,
    [randomUUID(), player.id, itemId]
  );
  // The chip carries a broadcast_id, but the playable broadcast is minted lazily —
  // only if/when the chip is actually loaded into a media deck (see cmdLoadCassette).
  // Most chips are only ever replayed privately or submitted as evidence and never
  // aired, so eager minting just piled up hidden broadcasts nobody watched.
  return { itemId, zoneName, frameCount: frames.length, evidenceTag };
}

// clip [name] — burn the current live buffer to a saved MICROREEL and CLEAR the
// buffer so the cam records again. The reel is minted as a physical datachip in your
// kit (folding in what `collect` does): a microreel IS the chip you hold, so it's a
// tradeable object — hand someone the chip and the reel goes with it. SPECTER →
// Microreels lists the chips you carry. (`collect` remains for auto-banked evidence
// clips a camera captured on its own, which have no chip until pulled.)
async function cmdClip(args, raw, player) {
  const nameHint = args.join(' ').trim();
  const params = [player.id];
  let sql = `SELECT d.id, d.zone_id, f.name, z.name AS zone_name
             FROM security_devices d JOIN furniture f ON f.id=d.id
             LEFT JOIN zones z ON z.id=d.zone_id WHERE d.owner_id=$1`;
  if (nameHint) { sql += ` AND (d.id=$2 OR f.name ILIKE $3)`; params.push(nameHint, `%${nameHint}%`); }
  sql += ` ORDER BY f.name LIMIT 1`;
  const { rows } = await query(sql, params);
  const dev = rows[0];
  if (!dev) return { type: 'error', message: nameHint ? `You have no deployed device matching "${nameHint}".` : "You have no deployed devices." };

  // Frames live only in memory now (Phase 4) — never undefined, so an empty
  // buffer falls through to the "nothing recorded" message, not a crash.
  const buf = cameraBuffers.get(dev.id);
  const frames = buf?.frames ?? [];
  if (!frames.length) return { type: 'error', message: `${dev.name} has nothing recorded. Try "record" first.` };

  const clip = await createSecurityClip(dev.id, frames.slice(), dev.zone_id, player.id);
  const frameCount = frames.length;
  const crimeTags = Array.isArray(clip.crime_tags) ? clip.crime_tags : [];
  const evidenceTag = crimeTags.length ? `[EVIDENCE: ${crimeTags.join(', ').toUpperCase()}]` : '';
  buf.reset();   // clear the tape so the camera resumes recording

  // Mint the reel's physical datachip straight into the operator's kit — the reel is
  // the chip (possession is what SPECTER → Microreels lists and what makes it tradeable).
  await physicalizeClip({ ...clip, zone_name: dev.zone_name || dev.zone_id, frames }, player);

  return { type: 'output', message: `You burn the feed to a microreel: ${frameCount} frame${frameCount === 1 ? '' : 's'} from ${dev.zone_name || dev.zone_id}.${evidenceTag ? ` <span class="text-red">${evidenceTag}</span>` : ''}\n<span class="text-dim">(a datachip drops into your kit, open SPECTER → Microreels to view it, or trade the chip to hand the reel off. The buffer is cleared, the camera is recording again.)</span>` };
}

// wipe [name] — clear a camera's live buffer WITHOUT saving a microreel, so it can
// record again. The counterpart to clip when you don't want to keep the tape.
async function cmdWipe(args, raw, player) {
  const nameHint = args.join(' ').trim();
  const params = [player.id];
  let sql = `SELECT d.id, f.name FROM security_devices d JOIN furniture f ON f.id=d.id
             WHERE d.owner_id=$1`;
  if (nameHint) { sql += ` AND (d.id=$2 OR f.name ILIKE $3)`; params.push(nameHint, `%${nameHint}%`); }
  sql += ` ORDER BY f.name LIMIT 1`;
  const { rows } = await query(sql, params);
  const dev = rows[0];
  if (!dev) return { type: 'error', message: nameHint ? `You have no deployed device matching "${nameHint}".` : "You have no deployed devices." };
  const buf = cameraBuffers.get(dev.id);
  const had = buf?.frames.length || 0;
  if (buf) buf.reset();
  return { type: 'output', message: had
    ? `You wipe ${dev.name}'s buffer: ${had} line${had === 1 ? '' : 's'} discarded. It's recording again.`
    : `${dev.name}'s buffer is already empty.` };
}

// collect [zone] — pull a physical datachip for an evidence clip a camera banked
// automatically (Phase 4b). Surfaces only clips that don't already have a chip.
async function cmdCollect(args, raw, player) {
  const nameHint = args.join(' ').trim();
  const params = [player.id];
  let sql = `SELECT c.*, z.name AS zone_name FROM security_clips c
             LEFT JOIN zones z ON z.id=c.zone_id
             LEFT JOIN items i ON i.id = 'item_datachip_' || c.id
             WHERE c.owner_id=$1 AND i.id IS NULL`;
  if (nameHint) { sql += ` AND z.name ILIKE $2`; params.push(`%${nameHint}%`); }
  sql += ` ORDER BY c.captured_at DESC LIMIT 1`;
  const { rows } = await query(sql, params);
  const clip = rows[0];
  if (!clip) return { type: 'error', message: nameHint ? `No un-collected evidence clips from "${nameHint}".` : 'No un-collected evidence clips on record.' };
  const { frameCount, zoneName, evidenceTag } = await physicalizeClip(clip, player);
  return { type: 'output', message: `You pull the banked clip to a datachip: ${frameCount} frames from ${zoneName}.${evidenceTag ? ` <span class="text-red">${evidenceTag.trim()}</span>` : ''}\n<span class="text-dim">(use the datachip to replay it.)</span>` };
}

async function buildReplayPayload(clipRow) {
  return {
    type: 'datachip_replay',
    clip: {
      id: clipRow.id,
      zone: clipRow.zone_name || clipRow.zone_id || 'UNKNOWN',
      capturedAt: clipRow.captured_at,
      crimeTags: parseBuffer(clipRow.crime_tags),
      frames: parseBuffer(clipRow.frames),
    },
  };
}

// use <datachip> — open the replay deck.
async function doUseDatachip(args, raw, player) {
  const nameHint = args.join(' ').trim();
  const chip = await resolveInventoryItem(player, { tag: 'datachip', name: nameHint || undefined, topLevel: false });
  if (!chip) return undefined; // no matching chip — fall through
  const clipId = chip.tags?.clip_id;
  const { rows: clip } = await query(
    `SELECT c.*, z.name AS zone_name FROM security_clips c LEFT JOIN zones z ON z.id=c.zone_id WHERE c.id=$1`,
    [clipId]
  );
  if (!clip.length) return { type: 'error', message: 'This datachip is corrupted: no footage found.' };
  return buildReplayPayload(clip[0]);
}

// replay [name] — same as use <datachip>, kept as a memorable verb.
async function cmdReplay(args, raw, player) {
  const result = await doUseDatachip(args, raw, player);
  if (result === undefined) return { type: 'error', message: "You aren't carrying a datachip to replay." };
  return result;
}

// clips — list the datachips you're carrying.
async function cmdClips(args, raw, player) {
  const rows = await resolveInventoryItem(player, { tag: 'datachip', topLevel: false, orderBy: 'i.name', all: true });
  if (!rows.length) return { type: 'output', message: 'You have no datachips.' };
  const lines = rows.map(r => `  • <span class="furniture-link">${r.name}</span>`).join('\n');
  return { type: 'output', message: `Datachips in your kit:\n${lines}\n<span class="text-dim">(use one to replay it.)</span>` };
}

// ── Your own network, by typing ──────────────────────────────────────────────
// `deleteMicroreel`, `selfDestructDevice` and broadcast's `patchCamToDeck` were
// each called from exactly ONE place: a button in the SPECTER tablet app. So a
// player who didn't use the tablet could plant a camera and then never scuttle
// it, could mint a reel and never destroy it, and could never put a feed on a
// deck. These are the same operations, addressable the way `smash` and `clip`
// already are — by device name.

// One resolver for both device verbs, matching cmdClip's hint style so `destruct
// hallway cam` and `clip hallway cam` pick the same unit.
async function myDevice(player, nameHint) {
  const params = [player.id];
  let sql = `SELECT d.id, d.zone_id, d.device_kind, f.name, z.name AS zone_name
             FROM security_devices d JOIN furniture f ON f.id=d.id
             LEFT JOIN zones z ON z.id=d.zone_id WHERE d.owner_id=$1`;
  if (nameHint) { sql += ` AND (d.id=$2 OR f.name ILIKE $3)`; params.push(nameHint, `%${nameHint}%`); }
  sql += ` ORDER BY f.name`;
  const { rows } = await query(sql, params);
  return rows;
}

// `devices` — what you have out there. Without this the two verbs below have no
// discoverable targets: a device id is a uuid and the app was the only thing that
// ever showed you the list.
async function cmdDevices(args, raw, player) {
  const rows = await myDevice(player, '');
  if (!rows.length) return { type: 'output', message: 'You have nothing deployed.' };
  const lines = rows.map(d =>
    `  • <span class="furniture-link">${d.name}</span> <span class="text-dim">· ${d.zone_name || d.zone_id || 'unknown'}`
    + `${d.device_kind ? ` · ${d.device_kind}` : ''}</span>`);
  return {
    type: 'output',
    message: `Your network:\n${lines.join('\n')}\n`
      + `<span class="text-dim">feed &lt;name&gt; · record · clip · cast &lt;name&gt; · destruct &lt;name&gt;</span>`,
  };
}

// `destruct <device>` — scuttle one of your own units remotely. TWO-STEP, and
// deliberately so: the unit is destroyed rather than recovered, and unlike the
// app's button there is no screen here showing you which one is focused, so the
// confirmation is also the disambiguation.
async function cmdDestruct(args, raw, player) {
  const confirmed = /\s+(confirm|yes)$/i.test(raw || '');
  const hint = args.join(' ').replace(/\s+(confirm|yes)$/i, '').trim();
  if (!hint) return { type: 'error', message: 'Scuttle which device? Try "devices" for the list.' };

  const rows = await myDevice(player, hint);
  if (!rows.length) return { type: 'error', message: `You have no deployed device matching "${hint}".` };
  if (rows.length > 1) {
    return { type: 'error', message: `Which one? ${rows.map(d => `<b>${d.name}</b> (${d.zone_name || d.zone_id})`).join(', ')}` };
  }
  const dev = rows[0];
  if (!confirmed) {
    return {
      type: 'output',
      message: `Scuttle <b>${dev.name}</b> at ${dev.zone_name || dev.zone_id}? It burns out where it sits: you get nothing back.\n`
        + `<span class="action-link" data-action="cmd" data-cmd="destruct ${dev.name} confirm">destruct ${dev.name} confirm</span>`,
    };
  }
  const res = await selfDestructDevice(player, dev.id);
  return res?.ok
    ? { type: 'output', message: `<span class="msg-system">${dev.name} is gone. A little smoke, and nothing anybody could pin on you.</span>` }
    : { type: 'error', message: 'That device is already off the network.' };
}

// `cast <device>` — put one of your cameras on the consumer deck in this room, or
// pull it back off. broadcast owns the rule about whether that's allowed; this
// just names the camera and reports what it said.
async function cmdCast(args, raw, player) {
  const hint = args.join(' ').trim();
  if (!hint) return { type: 'error', message: 'Cast which camera? Try "devices" for the list.' };
  const rows = await myDevice(player, hint);
  if (!rows.length) return { type: 'error', message: `You have no deployed device matching "${hint}".` };
  if (rows.length > 1) {
    return { type: 'error', message: `Which one? ${rows.map(d => `<b>${d.name}</b>`).join(', ')}` };
  }
  const bc = await import('../broadcast/index.js').catch(() => null);
  if (!bc?.patchCamToDeck) return { type: 'error', message: "There's no deck here to take the feed." };
  const said = await bc.patchCamToDeck(player, rows[0].id);
  return { type: 'output', message: typeof said === 'string' ? said : `${rows[0].name} is on the deck.` };
}

// `crush <reel>` — destroy a saved microreel. The reel IS the datachip you carry
// (see cmdClip), so this destroys a physical, tradeable object: two-step, same as
// `destruct`, and named for what it does to the chip rather than to the file.
async function cmdCrush(args, raw, player) {
  const confirmed = /\s+(confirm|yes)$/i.test(raw || '');
  const hint = args.join(' ').replace(/\s+(confirm|yes)$/i, '').trim();
  const chip = await resolveInventoryItem(player, { tag: 'datachip', name: hint || undefined, topLevel: false });
  if (!chip) {
    return { type: 'error', message: hint ? `You aren't carrying a datachip called "${hint}".` : 'Crush which datachip? Try "clips".' };
  }
  if (!confirmed) {
    return {
      type: 'output',
      message: `Crush <b>${chip.name}</b>? The footage goes with it, and there's no other copy.\n`
        + `<span class="action-link" data-action="cmd" data-cmd="crush ${chip.name} confirm">crush ${chip.name} confirm</span>`,
    };
  }
  const res = await deleteMicroreel(player, chip.tags?.clip_id);
  return res?.ok
    ? { type: 'output', message: `<span class="msg-system">You snap ${chip.name} between finger and thumb. Whatever was on it isn't anywhere now.</span>` }
    : { type: 'error', message: 'That chip is already blank.' };
}

// ── Counterplay (Phase 4) ────────────────────────────────────────────────────
// Find & destroy (smash), hack & hijack (Circuit Breach), and the jam/spoof
// gear (planted like any device; their effect is applied in deviceStatus/Frame).

// Dead-man ping: a destroyed/hijacked/breached device warns its owner.
function tamperPing(ownerId, actorId, name, zoneName, reason) {
  if (!ownerId || ownerId === actorId) return;
  sendToPlayer(ownerId, { type: 'system', message: `<span class="text-red">⚠ TAMPER</span>: ${name} at ${zoneName || 'unknown'} ${reason}` });
}

// smash <name> — rip a discovered device off its mount and destroy it.
async function cmdSmash(args, raw, player) {
  const nameHint = args.join(' ').trim();
  if (!nameHint) return { type: 'error', message: 'Smash what? Try "smash <device name>" (after a sweep).' };
  const { rows } = await query(
    `SELECT d.owner_id, d.zone_id, f.id, f.name, z.name AS zone_name, n.is_police
       FROM security_devices d JOIN furniture f ON f.id = d.id
       LEFT JOIN zones z ON z.id = d.zone_id
       LEFT JOIN security_networks n ON n.id = d.network_id
      WHERE d.zone_id = $1 AND f.name ILIKE $2 AND jsonb_exists(f.flags,'security_device') LIMIT 1`,
    [player.current_zone, `%${nameHint}%`]
  );
  const dev = rows[0];
  if (!dev) return { type: 'error', message: `There's no "${nameHint}" here to smash. Try "sweep" first.` };
  tamperPing(dev.owner_id, player.id, dev.name, dev.zone_name || dev.zone_id, 'was destroyed.');
  await query('DELETE FROM security_devices WHERE id=$1', [dev.id]);
  invalidateDeviceCache();
  await deleteFurniture(dev.id);
  cameraBuffers.delete(dev.id);    // drop any in-memory rolling buffer for the smashed device
  if (dev.is_police) {
    await raiseWanted(player, 1, 'destroying a PD unit');
    dispatchPolice(dev.zone_id, 'vandalism of PD property', player.handle);
  }
  return { type: 'output', message: `You rip the ${dev.name} off its mount and grind it under your heel. Dead.` };
}

// hijack <name> — arm a breach on a live device and launch the Circuit Breach
// minigame client-side. The result comes back via `hijackresolve`.
const pendingHijack = new Map(); // playerId -> { deviceId, ts }
const hijackLockout = new Map(); // playerId -> untilTs

async function cmdHijack(args, raw, player) {
  const nameHint = args.join(' ').trim();
  if (!nameHint) return { type: 'error', message: 'Hijack what? Try "hijack <device name>".' };
  const until = hijackLockout.get(player.id) || 0;
  if (Date.now() < until) return { type: 'error', message: `Your rig is locked out. ${Math.ceil((until - Date.now()) / 1000)}s remaining.` };

  const { rows } = await query(
    `SELECT d.*, f.name, z.name AS zone_name FROM security_devices d JOIN furniture f ON f.id = d.id
       LEFT JOIN zones z ON z.id = d.zone_id
      WHERE d.zone_id = $1 AND f.name ILIKE $2 AND jsonb_exists(f.flags,'security_device') LIMIT 1`,
    [player.current_zone, `%${nameHint}%`]
  );
  const dev = rows[0];
  // ── NOT A DEVICE? ASK WHO ELSE OWNS A WAY IN ──────────────────────────────
  // `hijack` means "break into the thing you named", and a camera is not the only thing in this
  // world worth breaking into. Rather than a second verb for every system that grows one (and a
  // player having to remember which word goes with which target), the miss is offered to anyone
  // who registered `hijack.target` — trucking claims a stopped truck with a driver in it. A
  // contributor that does not recognise the name returns null and we fall through to the error
  // below, which is still the useful one for a mistyped camera.
  //
  // ⚠ Deliberately AFTER the device lookup, never before: this verb's first meaning is the one it
  // shipped with, and a contributor must never be able to shadow a real device standing here.
  if (!dev) {
    for (const claim of await gatherHook('hijack.target', player, nameHint)) {
      if (claim) return claim;
    }
  }
  if (!dev) return { type: 'error', message: `There's no "${nameHint}" here. Try "sweep" first.` };
  if (dev.owner_id === player.id) return { type: 'error', message: `You already control the ${dev.name}.` };
  // Same rule as every other breach in the game: no deck, no hack. A camera is a
  // smaller prize than a vault but it is the same act — and `hack_difficulty` is read
  // off the deck you're carrying two lines below, so without one there was nothing for
  // it to read. After the device-exists check so the failure message is the useful one
  // ("there's no X here" beats "you need a device" when you mistyped the name).
  if (!(await hasHackDeck(player.id))) {
    return { type: 'error', message: `The ${dev.name} has a port under its housing and nothing you're carrying speaks to it. You need a hacking device.` };
  }
  const fx = await getInterferenceZones();
  const status = deviceStatus(dev, fx);
  if (status !== 'ok' && status !== 'spoofed') {
    return { type: 'error', message: `The ${dev.name} has no live handshake to breach (it's ${status}).` };
  }
  const skill = await effectiveSkill(player, 'hacking');
  pendingHijack.set(player.id, { deviceId: dev.id, ts: Date.now() });
  return textRender(player, { type: 'circuit_hack', deviceId: dev.id, deviceName: dev.name, skill,
    difficulty: await hackDifficulty(player.id, dev.hack_difficulty) });
}

// hijackresolve <deviceId> <1|0> — silent; the Circuit Breach overlay fires this.
async function cmdHijackResolve(args, raw, player) {
  const deviceId = args[0];
  const win = args[1] === '1';
  const pending = pendingHijack.get(player.id);
  pendingHijack.delete(player.id);
  if (!pending || pending.deviceId !== deviceId || Date.now() - pending.ts > 180000) return { type: 'noop' };

  const { rows } = await query(
    `SELECT d.owner_id, d.zone_id, d.hack_difficulty, f.name, z.name AS zone_name, n.is_police FROM security_devices d
       JOIN furniture f ON f.id = d.id LEFT JOIN zones z ON z.id = d.zone_id
       LEFT JOIN security_networks n ON n.id = d.network_id WHERE d.id = $1`,
    [deviceId]
  );
  const dev = rows[0];
  if (!dev) return { type: 'error', message: 'The device is gone.' };

  if (win) {
    await query(
      `UPDATE security_devices
          SET owner_id = $1, network_id = NULL,
              status_flags = jsonb_set(COALESCE(status_flags, '{}'::jsonb), '{hijacked_by}', to_jsonb($1::text))
        WHERE id = $2`,
      [player.id, deviceId]
    );
    invalidateDeviceCache();
    await awardSkillUse(player.id, 'hacking', await breachMargin(player, dev.hack_difficulty));
    tamperPing(dev.owner_id, player.id, dev.name, dev.zone_name || dev.zone_id, 'was HIJACKED: you no longer control it.');
    // Breaching any live device is hacking (charged via the crimes registry if
    // witnessed); a PD unit also puts patrols on you regardless.
    emit('hack.success', { player, zoneId: dev.zone_id });
    if (dev.is_police) dispatchPolice(dev.zone_id, 'a systems breach', player.handle);
    return { type: 'output', message: `<span class="ip-gain">BREACH SUCCESSFUL.</span> The ${dev.name} answers to you now. Pull up your hub.` };
  }
  hijackLockout.set(player.id, Date.now() + 5 * 60 * 1000);
  // Countermeasures cost the deck condition, as they do on the ATM and the hololock.
  // The message already said they "traced your rig"; now the rig actually feels it,
  // which is what makes a cheap deck's higher `hack_fail_damage` a real trade.
  await damageHackDeck(player.id);
  tamperPing(dev.owner_id, player.id, dev.name, dev.zone_name || dev.zone_id, 'repelled an intrusion attempt.');
  return { type: 'error', message: 'Handshake collapsed. Countermeasures traced your rig. Lockout: 5 minutes.' };
}

// ── Drone piloting (Phase 5) ─────────────────────────────────────────────────
const DIR_ALIASES = { n: 'north', s: 'south', e: 'east', w: 'west', u: 'up', d: 'down' };

// pilot [drone] <dir> — fly a deployed drone through a zone exit. Loud: both zones hear it.
async function cmdPilot(args, raw, player) {
  if (!args.length) return { type: 'error', message: 'Pilot where? Try "pilot <drone> <dir>".' };
  let dir = args[args.length - 1].toLowerCase();
  dir = DIR_ALIASES[dir] || dir;
  const nameHint = args.slice(0, -1).join(' ').trim();

  const params = [player.id];
  let sql = `SELECT d.id, d.zone_id, d.battery, d.battery_max, d.wired, d.is_damaged, f.name
             FROM security_devices d JOIN furniture f ON f.id=d.id
             WHERE d.owner_id=$1 AND d.device_kind='drone'`;
  if (nameHint) { sql += ` AND (d.id=$2 OR f.name ILIKE $3)`; params.push(nameHint, `%${nameHint}%`); }
  sql += ` ORDER BY f.name LIMIT 1`;
  const { rows } = await query(sql, params);
  const drone = rows[0];
  if (!drone) return { type: 'error', message: nameHint ? `You have no drone matching "${nameHint}".` : "You have no drone deployed." };
  if (!devicePowered(drone)) return { type: 'error', message: `${drone.name} is offline: dead battery.` };

  const zone = getZone(drone.zone_id);
  const target = exitTargets(zone, dir)[0];
  if (!target) return { type: 'error', message: `${drone.name} can't go ${dir}: no exit that way.` };

  const chk = await skillCheck(player, 'drone_ops', 3);
  await query('UPDATE security_devices SET zone_id=$1 WHERE id=$2', [target, drone.id]);
  invalidateDeviceCache();
  await updateFurniture(drone.id, { zone_id: target });

  const originName = zone?.name || drone.zone_id;
  const destName = getZone(target)?.name || target;
  sendToZone(drone.zone_id, { type: 'ambient', message: `A small drone whirrs and lifts away to the ${dir}.` });
  sendToZone(target, { type: 'ambient', message: `A small drone buzzes in from ${originName}.` });
  // Piloting trains Drone Ops whether the link holds clean or stutters (abs margin).
  await awardSkillUse(player.id, 'drone_ops', chk.margin);

  return { type: 'output', message: `You pilot the ${drone.name} ${dir} into ${destName}.${chk.success ? '' : ' <span class="text-dim">(rough handling: the link stuttered.)</span>'}` };
}

// ── NPC Police (Phase 6) ─────────────────────────────────────────────────────
// Police run their own is_police security_network of city cams. A cam that
// witnesses a crime auto-logs evidence, raises the suspect's heat, and puts out
// an APB (a `police.dispatch` event other systems can route patrols from).

let _policeCache = { ts: 0, zones: new Set() };
async function getPoliceCamZones() {
  const now = Date.now();
  if (now - _policeCache.ts < 5000) return _policeCache.zones;
  const { rows } = await query(
    `SELECT DISTINCT d.zone_id FROM security_devices d JOIN security_networks n ON n.id = d.network_id
      WHERE n.is_police = 1 AND d.device_kind IN ('sticky_cam','drone','warden') AND d.is_powered=1 AND d.is_damaged=0`
  );
  _policeCache = { ts: now, zones: new Set(rows.map(r => r.zone_id)) };
  return _policeCache.zones;
}

// The PD network id is fixed content — one row that never changes at runtime —
// but it was re-read on every evidence clip, which is once per witnessed crime
// per tick. Resolve it once and hold it.
let _policeNetId;
async function policeNetworkId() {
  if (_policeNetId !== undefined) return _policeNetId;
  const { rows } = await query(`SELECT id FROM security_networks WHERE is_police=1 LIMIT 1`)
    .catch(() => ({ rows: [] }));
  // Only latch a real answer. If the row isn't there yet (fresh DB mid-seed),
  // stay unresolved and look again next time rather than caching "no PD" forever.
  if (rows[0]?.id) _policeNetId = rows[0].id;
  return rows[0]?.id || null;
}

async function logPoliceEvidence(zoneId, tags, suspect) {
  const zoneName = getZone(zoneId)?.name || zoneId;
  const net = await policeNetworkId();
  const frame = { t: clock(), ts: Date.now(), text: `${suspect || 'Unknown'}: ${tags.join('/')} witnessed in ${zoneName}.` };
  await query(
    `INSERT INTO security_clips (id, device_id, zone_id, owner_id, frames, captured_at, crime_tags)
     VALUES ($1, NULL, $2, $3, $4, $5, $6)`,
    [`clip_pd_${Date.now()}_${randomUUID().slice(0, 4)}`, zoneId, net,
     JSON.stringify([frame]), Math.floor(Date.now() / 1000), JSON.stringify(tags)]
  );
}

function dispatchPolice(zoneId, reason, suspect) {
  const zoneName = getZone(zoneId)?.name || zoneId;
  sendToZone(zoneId, { type: 'ambient', message: `Somewhere close, sirens climb. SPECTER-PD is responding to a ${reason} at ${zoneName}.` });
  emit('police.dispatch', { zoneId, reason, suspect: suspect || null });   // seam for AI patrol routing
}

// ── Wanted system (0–5 stars) ────────────────────────────────────────────────
// A witnessed crime raises the suspect's wanted level; each tier deploys tougher
// police units that hunt the suspect (pursuit = redeployment to the suspect's
// zone). Stars decay while unseen, and clear on death / bribe / scrubbing.
const MAX_STARS = 5;
const DECAY_MS = 60000;          // time unseen before a star drops
const wantedRuntime = new Map(); // playerId -> { stars, lastCrimeTs, lastSeenTs, hunters:Set, deployedTier }

// Escalation ladder — the FULL desired roster at each star level. ★5 reuses the
// existing Arbiter enemy template (see plugins/emergency/index.js). People, mostly:
// a K9 comes with them on K9_P of pursuits at ★1–3 (rosterFor), never alone.
const TIERS = {
  1: [['enemy_wanted_patrol_officer', 1]],
  2: [['enemy_wanted_patrol_officer', 2]],
  3: [['enemy_wanted_enforcement_trooper', 2]],
  4: [['enemy_wanted_heavy_enforcer', 1], ['enemy_wanted_enforcement_trooper', 1]],
  5: [['enemy_arbiterclass_enforcement_unit', 2]],
};

// Arrival time scales with heat: petty stars get a lazy response, a full manhunt
// is on you fast. Time from the start of a pursuit to the first units deploying.
function responseDelayMs(stars) {
  if (stars >= 5) return 10000;
  if (stars >= 4) return 15000;
  if (stars >= 3) return 20000;
  if (stars >= 2) return 45000;
  if (stars >= 1) return 90000;
  return 180000;   // half-star heat — they'll get to it eventually
}

// HOW A RESPONSE ARRIVES (docs/proposals/specter-patrols.md, "The response"). Units
// don't appear at the scene: a patrol officer on foot within PULL_HOPS street tiles
// is sent first, and the rest start STAGE_HOPS tiles out and walk in, so a walker
// sees them come round the corner. They start STAGE_LEAD_MS early to make up the walk.
const K9_P = 0.25;               // the share of ★1–3 pursuits that bring a dog
const STAGE_HOPS = [6, 8];       // where the walk-in starts, in street tiles from the scene
const PULL_HOPS = 6;             // a patrol officer this close is sent before anybody new
const STAGE_LEAD_MS = 24000;     // six tiles at an officer's 4 s a tile
const APPREHEND_REACH_M = 4;     // on foot, an officer has to be this close to put a hand on you
const ON_FOOT_CHASE_S = 4;       // an officer's tile while the suspect is on foot: a run (streetfoes RESPOND_MS, 4.5 m/s)

// The roster this pursuit wants: the tier's, plus a K9 if this pursuit drew one
// (rolled once, so the roster doesn't change its mind every tick). At ★2 the dog
// takes the second officer's place.
function rosterFor(s) {
  const tier = Math.floor(s.stars), base = TIERS[tier] || [];
  if (s.k9 == null) s.k9 = Math.random() < K9_P;
  if (!s.k9 || tier < 1 || tier > 3) return base;
  const out = base.map(([t, n]) => [t, tier === 2 && t === 'enemy_wanted_patrol_officer' ? 1 : n]);
  return [...out, [K9_TEMPLATE, 1]];
}

// Street tiles out from a zone, breadth first over exits: Map(zoneId -> hops), up to
// `max` hops. Only open street on the surface map: no buildings, no rooms.
const onStreet = (z) => !!z && z.map_id === 'map_world' && (z.grid_z ?? 0) === 0 && z.grid_x != null
  && !z.flags?.is_building && !z.flags?.building_type && isStreetLanding(z.id);
function streetHops(fromId, max) {
  const dist = new Map([[fromId, 0]]);
  let ring = [fromId];
  for (let h = 1; h <= max && ring.length; h++) {
    const next = [];
    for (const id of ring) {
      const z = getZone(id);
      if (!z) continue;
      for (const nid of neighborZoneIds(z)) {
        if (dist.has(nid) || !onStreet(getZone(nid))) continue;
        dist.set(nid, h); next.push(nid);
      }
    }
    ring = next;
  }
  return dist;
}
// Where a new unit starts its walk in: a street tile STAGE_HOPS out from the scene,
// the furthest it can find if the street runs out sooner, the scene itself if it's
// not on the street (a room, the Under).
function stagingZone(dist, sceneId) {
  let best = [], far = 0;
  for (const [id, h] of dist) {
    if (h > STAGE_HOPS[1]) continue;
    if (h >= STAGE_HOPS[0]) { if (far < STAGE_HOPS[0]) best = []; far = STAGE_HOPS[0]; best.push(id); }
    else if (far < STAGE_HOPS[0] && h >= far) { if (h > far) best = []; far = h; best.push(id); }
  }
  return far > 0 && best.length ? best[Math.floor(Math.random() * best.length)] : sceneId;
}
// A patrol unit (plugins/patrol) close enough to send, of a kind the roster wants:
// on its beat, not in a fight or a shakedown, not already somebody's.
function patrolToPull(dist, tpl) {
  let best = null, bh = Infinity;
  for (const e of world.enemies.values()) {
    if (e.templateId !== tpl || !e.flags?.patrol || !e.flags?.police || e.flags.hunter) continue;
    if (e._dead || (e.hp ?? 1) <= 0 || e.targetId || e._shake) continue;
    const h = dist.get(e.zoneId);
    if (h != null && h <= PULL_HOPS && h < bh) { best = e; bh = h; }
  }
  return best;
}
// On foot, whether a unit that has reached the suspect's tile is near enough to
// touch them yet: it walks across the tile first (plugins/streetfoes `respond`).
function closeOnFoot(e, p) {
  const f = p?._footPos, st = e?._street;
  if (!p?._onFoot || !f || !st) return true;
  return Math.hypot(st.x - f.x, st.y - f.y) * TILE_M <= APPREHEND_REACH_M;
}

// Chance, per pursuit step, that a searching hunter wanders to a random adjacent
// zone instead of stepping toward the suspect — the "little random" in the hunt.
const HUNT_RANDOM = 0.35;

// Hunter behaviour. The SEARCH is the engine's shared CHASE node in `flag` mode:
// it follows the suspect id stamped on the instance rather than a combat target,
// which is what lets a unit hunt somebody it is deliberately not targeting (under
// ~4 stars they arrive to detain, and a targetId would make the graph swing).
//
// This used to be a hand-rolled pursuit loop in this file — `huntStep` — written
// before the engine had a CHASE node at all. Both walked a BFS path one zone per
// beat with a dash of randomness; keeping two of them meant every fix to pathing,
// door refusals, sanctuary law or route caching had to be made twice. The wander
// and the pacing that made this hunt feel like a search are preserved as node
// params (`wander_pct`) and instance flags (`chase_speed_s`), not lost.
const WANTED_HUNTER_GRAPH = {
  _start: 'search',
  nodes: {
    // No-ops the moment the unit is standing on the suspect, so the engage half
    // below still runs on the same tick.
    search: { type: 'action', action_type: 'CHASE',
      params: { quarry: 'flag', flag: 'suspect_id', wander_pct: HUNT_RANDOM }, next: 'check_target' },
    check_target: { type: 'condition', condition_type: 'HAS_TARGET', params: {}, ifTrue: 'check_cried', ifFalse: 'loop' },
    check_cried:  { type: 'condition', condition_type: 'FLAG_SET', params: { flag: 'cried', scope: 'self' }, ifTrue: 'attack', ifFalse: 'cry' },
    cry:          { type: 'action', action_type: 'SAY', params: { message: 'SPECTER-PD: STOP RESISTING. COMPLY.' }, next: 'set_cried' },
    set_cried:    { type: 'action', action_type: 'SET_FLAG', params: { flag: 'cried', scope: 'self', value: 'true' }, next: 'attack' },
    attack:       { type: 'action', action_type: 'ATTACK', params: {}, next: 'loop' },
    loop:         { type: 'loop', next: 'search' },
  },
};

const _tplCache = new Map();
async function getEnemyTemplate(id) {
  if (_tplCache.has(id)) return _tplCache.get(id);
  const { rows } = await query('SELECT * FROM enemies WHERE id=$1 LIMIT 1', [id]);
  const t = rows[0] || null;
  _tplCache.set(id, t);
  return t;
}

function wantedState(id) {
  let s = wantedRuntime.get(id);
  if (!s) { s = { stars: 0, maxStars: 0, lastCrimeTs: 0, lastSeenTs: 0, pursuitStartTs: 0, crimeZone: null, hunters: new Set(), deployedTier: 0, charges: [] }; wantedRuntime.set(id, s); }
  return s;
}

// Half-star aware: 2.5 → ★★½☆☆. Fractional heat (e.g. a single on-camera drug
// hit at 0.5) shows a lone half star.
function starBar(n) {
  const full = Math.floor(n);
  const half = (n - full) >= 0.5;
  const empty = Math.max(0, MAX_STARS - full - (half ? 1 : 0));
  return '★'.repeat(full) + (half ? '½' : '') + '☆'.repeat(empty);
}
function sendWantedHud(playerId, stars) { sendToPlayer(playerId, { type: 'wanted_level', stars }); }

function despawnHunters(s) {
  for (const iid of s.hunters) removeEnemyInstance(iid);
  s.hunters.clear();
  s.engaged = false;   // a new response comes to detain again
}

// A crime counts if a LENS or a BADGE is watching: a live (un-jammed) camera, or an
// on-scene `flags.police` NPC. Bystanders were dropped — another player in the room
// is not a witness the law hears from.
export async function isWitnessed(zoneId) {
  if (!zoneId) return false;
  if (getZone(zoneId)?.flags?.unsurveilled) return false;   // off the Architect's grid (Long Watch bunker &c.) — no eyes reach here
  if (copInZone(zoneId) || patrolEyeInZone(zoneId)) return true;
  const fx = await getInterferenceZones();
  if (fx.jammed.has(zoneId)) return false;
  return await cameraLiveInZone(zoneId);
}

async function raiseWanted(player, amount, reason, zoneId) {
  if (!player?.id || !player.handle) return;    // players only
  const s = wantedState(player.id);
  const prev = s.stars;
  s.stars = Math.min(MAX_STARS, s.stars + amount);
  s.maxStars = Math.max(s.maxStars || 0, s.stars);   // peak heat this spree — the charge you'll book on
  s.lastCrimeTs = Date.now();
  s.lastSeenTs = Date.now();
  s.crimeZone = zoneId || player.current_zone || s.crimeZone;   // muster point = latest crime scene
  if (prev <= 0) s.pursuitStartTs = Date.now();                 // fresh manhunt — start the arrival clock
  // Rap sheet — the distinct reasons behind this heat, for the arrest booking
  // record (read via the WANTED_CHARGES action). Newest last, capped at 6.
  if (reason && !s.charges.includes(reason)) {
    s.charges.push(reason);
    if (s.charges.length > 6) s.charges.shift();
  }
  await setFlag('player', 'wanted', s.stars, player);
  if (s.stars !== prev) {
    sendToPlayer(player.id, { type: 'system', message: `<span class="text-red">⚠ WANTED ${starBar(s.stars)}</span>: ${reason}.` });
    sendWantedHud(player.id, s.stars);
  }
}

// Cross-plugin seam: let another system (e.g. jail, on a jailbreak) put heat on a
// player without importing surveillance internals. See docs/scripting.md actions.
registerAction({
  type: 'WANTED_RAISE',
  handler: async ({ actor, params }) => {
    await raiseWanted(actor, params?.amount ?? 1, params?.reason || 'a crime');
    // `head_start`: nobody knows where you are yet, so the units set off that much later. Not if they're after you already.
    const s = wantedState(actor.id);
    if (params?.head_start > 0 && !s.hunters.size) s.pursuitStartTs = Date.now() + params.head_start;
    return { type: 'wanted', stars: wantedState(actor.id).stars };
  },
});

// Cross-plugin seam: read the suspect's current rap sheet (the reasons behind
// their heat) without importing surveillance internals. Jail reads this on
// booking to print the charge on the arrest record. Returns a copy of the
// accumulated reason list (empty if no active heat).
registerAction({
  type: 'WANTED_CHARGES',
  handler: ({ actor }) => {
    const s = wantedRuntime.get(actor?.id);
    return { type: 'charges', charges: s ? [...s.charges] : [] };
  },
});

// Cross-plugin seam: charge a specific crime key on a suspect with a forced
// witness (the caller already knows they were caught — e.g. a fumbled palm during
// a search). Runs the full raiseCrime path: stars + heat + evidence + siren.
registerAction({
  type: 'CHARGE_CRIME',
  handler: async ({ actor, params }) => {
    if (actor?.id && params?.key) await raiseCrime(actor, params.key, params.zoneId || actor.current_zone, actor.handle, true);
    return { type: 'charged', key: params?.key || null };
  },
});

// Cross-plugin seam: read the PEAK wanted level reached this spree (not the
// possibly-decayed current one). Jail books the arrest on this — decay 5★ → ½★
// and you're still charged for the 5★ you earned. Falls back to current stars.
registerAction({
  type: 'WANTED_PEAK',
  handler: ({ actor }) => {
    const s = wantedRuntime.get(actor?.id);
    return { type: 'peak', peak: s ? Math.max(s.maxStars || 0, s.stars) : 0 };
  },
});

// Cross-plugin seam: read the CURRENT (decayed) wanted level — used by the flight plugin so
// ground AA only opens up on wanted pilots (criminals), not law-abiding overflights.
// Everyone currently carrying stars, for the Sentinel's police blotter.
//
// Reads the in-memory wanted runtime — there is no warrants TABLE, because a
// warrant is live state that decays, and persisting it would mean writing on
// every crime tick. That also makes this free: no query, just a walk of a Map
// that is already in RAM, which is why a newspaper section can afford to call it.
//
// Handles only, and only for players actually online — a blotter is what the
// street knows, not a database dump.
registerAction({
  type: 'WANTED_LIST',
  handler: () => {
    const out = [];
    for (const [id, s] of wantedRuntime) {
      if (!s?.stars) continue;
      const p = getLivePlayer(id);
      if (!p) continue;
      out.push({
        handle: p.handle,
        stars: s.stars,
        charges: [...new Set(s.charges || [])].slice(0, 3),
      });
    }
    out.sort((a, b) => b.stars - a.stars || a.handle.localeCompare(b.handle));
    return { type: 'wanted_list', wanted: out };
  },
});

registerAction({
  type: 'WANTED_STARS',
  handler: ({ actor }) => ({ type: 'wanted', stars: wantedRuntime.get(actor?.id)?.stars || 0 }),
});

// ── A citizen's call: somebody panicked and phoned it in ──────────────────────
// (plugins/ambient-life panic.js: a stranger who won't leave a flat, somebody seen working a keypad; and the
// burglary plugin's resident once the call lands.) One star, or `stars`, and a patrol sent to the address much
// quicker than a camera's lazy 1★ response: it musters at `muster` (the hall outside, so it walks in rather than
// appearing in the kitchen) CALL_PATROL_MS after the call and comes for you. Every CALL_STAY_MS you're still
// standing in the room the call was made from adds CALL_STAY_STARS, and the caller watching you keeps the heat
// from bleeding off. Leave the room and the call is over: a call made against a clean suspect then sends no hunt
// of its own (`standDown`), so the star just bleeds off unseen; anything new you do raises a pursuit as normal.
const CALL_PATROL_MS = 25_000, CALL_STAY_MS = 30_000, CALL_STAY_STARS = 0.5, CALL_TTL_MS = 5 * 60_000;
async function policeCall(player, zoneId, { stars = 1, reason = 'a call from a frightened resident', caller = null, muster = null } = {}) {
  if (!player?.id || !player.handle || !zoneId) return false;
  const z = getZone(zoneId);
  // nobody's phone reaches the law outside city limits, or off the Architect's grid
  if (z?.flags?.lawless || z?.flags?.unsurveilled) return false;
  if (['admin', 'dev'].includes(player.role)) return false;
  const s = wantedState(player.id), now = Date.now();
  if (s.call && s.call.zoneId === zoneId && now - s.call.at < CALL_TTL_MS) return false;   // already on the line about you
  const fresh = s.stars <= 0;
  if (stars > 0) await raiseWanted(player, stars, reason, zoneId);
  if (!(s.stars > 0)) { if (!s.stars) wantedRuntime.delete(player.id); return false; }
  s.call = { zoneId, at: now, nextAt: now + CALL_STAY_MS, patrolAt: now + CALL_PATROL_MS, fresh, caller };
  s.crimeZone = muster && getZone(muster) ? muster : zoneId;
  s.standDown = 0;
  dispatchPolice(zoneId, reason, player.handle);
  sendToPlayer(player.id, { type: 'system', message: `<span class="text-red">${caller ? `${caller} has` : 'Somebody has'} called the police on you. A patrol's on its way. Get out before it gets here.</span>` });
  return true;
}
// Each wanted tick: still in the room they called from, or gone.
async function callTick(suspect, s) {
  const call = s.call;
  if (!call) return;
  const now = Date.now();
  if (suspect.current_zone === call.zoneId) {
    s.lastSeenTs = now;   // the caller's still on the line, watching you
    if (now >= call.nextAt) {
      call.nextAt += CALL_STAY_MS;
      await raiseWanted(suspect, CALL_STAY_STARS, 'still there after the police were called', call.zoneId);
    }
    return;
  }
  s.call = null;
  if (!call.fresh) return;
  // gone before anybody came for them: the patrol finds the room empty, takes a statement and leaves
  s.standDown = s.stars;
  despawnHunters(s);
  if (now < call.patrolAt + 60_000) sendToPlayer(suspect.id, { type: 'system', message: '<span class="text-dim">You\'re out of there before the patrol turns up. Keep your head down and it\'ll blow over.</span>' });
}
registerAction({
  type: 'POLICE_CALL',
  handler: async ({ actor, params }) => ({ type: 'called', ok: await policeCall(actor, params?.zoneId || actor?.current_zone, params || {}) }),
});

// ── Invisible heat (0–100) — the slow burn of being *noticed* ─────────────────
// A second, quieter layer beside the acute stars. Every witnessed crime nudges
// heat up; it bleeds off slowly while you lay low. Below the HUD threshold it's
// invisible (the flame stays dark) — heat builds before you're ever "wanted".
// Crossing 100 flares the burn into a real manhunt (min 3★) and spends back to 0.
// Persisted per-player in the `heat` flag; pushed to the HUD as `heat_level`.
// Lives in its OWN map, not wantedRuntime, which is deleted the moment stars hit 0.
const HEAT_MAX = 100;
const HEAT_IGNITE_STARS = 3;        // heat 100 → at least this many acute stars
const HEAT_PER_STAR = 8;            // heat added per wanted-star of a witnessed crime
const HEAT_DECAY_PER_TICK = 0.35;   // bleed per 6s tick (~30 min from 100 → cold)
const heatRuntime = new Map();      // playerId -> { heat }

function heatState(id) {
  let s = heatRuntime.get(id);
  if (!s) { s = { heat: 0 }; heatRuntime.set(id, s); }
  return s;
}
function sendHeatHud(playerId, heat) { sendToPlayer(playerId, { type: 'heat_level', heat }); }

// Crossing 100 dumps the invisible burn into a visible manhunt: raise to at least
// 3★ (SPECTER-PD acts on the pattern — which auto-deploys hunters) and spend the
// heat back to zero.
async function igniteHeat(player) {
  const s = heatState(player.id);
  s.heat = 0;
  await setFlag('player', 'heat', 0, player);
  sendHeatHud(player.id, 0);
  sendToPlayer(player.id, { type: 'system', message: `<span class="text-red">⚠ THEY'RE ONTO YOU</span>: SPECTER-PD flags a pattern. You're a person of interest now.` });
  const cur = wantedState(player.id).stars;
  if (cur < HEAT_IGNITE_STARS) await raiseWanted(player, HEAT_IGNITE_STARS - cur, 'a pattern of activity flagged by SPECTER-PD');
}

async function addHeat(player, amount, reason) {
  if (!player?.id || !player.handle || !(amount > 0)) return;
  const s = heatState(player.id);
  const prev = Math.round(s.heat);
  s.heat = Math.min(HEAT_MAX, s.heat + amount);
  const now = Math.round(s.heat);
  if (now !== prev) {
    await setFlag('player', 'heat', now, player);
    sendHeatHud(player.id, now);
  }
  if (s.heat >= HEAT_MAX) await igniteHeat(player);
}

// Cross-plugin seam: reagent buys, checkpoints, and other "suspicious but not yet
// chargeable" acts nudge heat without importing surveillance internals.
registerAction({
  type: 'HEAT_RAISE',
  handler: async ({ actor, params }) => {
    await addHeat(actor, Number(params?.amount) || 0, params?.reason || 'suspicious activity');
    return { type: 'heat', heat: Math.round(heatState(actor?.id)?.heat || 0) };
  },
});

// ── "Being watched" cues ──────────────────────────────────────────────────────
// The heat number is invisible by design — so it has to be *felt*. Above a floor,
// each heat tick may whisper a private, atmospheric tell whose menace and cadence
// climb with the burn: a prickle on the neck when you're warm, a drone at head
// height when you're about to boil over. Only you feel it; it charges nothing.
const CUE_MIN_HEAT = 25;   // below this you're cold enough that nothing stirs
const WATCHED_CUES = {
  faint: [   // 25–49: could be nerves, could be nothing
    'The hair on the back of your neck lifts. Nothing there when you turn.',
    'A camera lens somewhere whirs, tracking something. Maybe not you.',
    'You catch your own reflection twice in one block of glass.',
    'A patrol drone tone dopplers past, high overhead, and fades.',
    'For a second it feels like the street got quieter around you.',
  ],
  watched: [ // 50–79: you're sure of it now
    'Across the way, a figure looks away a half-second too late.',
    'A comms speaker crackles in your direction, then goes dead.',
    'Two cams pan to follow you down the block. You clock it this time.',
    "Someone's been leaning on that wall the whole time you've been here.",
    'A parked drone swivels its eye to you and just... watches.',
  ],
  closing: [ // 80–99: the net is drawing tight
    'A drone drops to head height, red eye steady on you, and holds.',
    'Boots scuff to a stop just out of sight. Waiting.',
    "A dispatch voice, tinny and close: '…got eyes on the subject…'",
    'Every lens on the block has found you. The air pulls tight.',
    'Somewhere near, a lock disengages. Then another. They know where you are.',
  ],
};
function cueBand(heat) { return heat >= 80 ? 'closing' : heat >= 50 ? 'watched' : 'faint'; }
// Mean gap between cues shrinks as heat climbs: ~90s when barely warm, ~16s at a boil.
function cueIntervalMs(heat) {
  const t = Math.min(1, Math.max(0, (heat - CUE_MIN_HEAT) / (HEAT_MAX - CUE_MIN_HEAT)));
  return (90 - 74 * t) * 1000;
}
function maybeWatchedCue(pid, s) {
  if (s.heat < CUE_MIN_HEAT) return;
  const now = Date.now();
  const due = cueIntervalMs(s.heat) * (0.6 + Math.random() * 0.8);   // jitter so it never feels metronomic
  if (now - (s.lastCueTs || 0) < due) return;
  s.lastCueTs = now;
  const pool = WATCHED_CUES[cueBand(s.heat)];
  const msg = pool[Math.floor(Math.random() * pool.length)];
  sendToPlayer(pid, { type: 'ambient', message: `<span class="text-dim">${msg}</span>` });
}

// Slow bleed while laying low. Independent of stars — you can carry heat with a
// clean acute record (that's the point: it builds before you're ever "wanted").
async function heatTick() {
  for (const [pid, s] of [...heatRuntime]) {
    if (s.heat <= 0) { heatRuntime.delete(pid); continue; }
    const p = getLivePlayer(pid);
    if (!p) continue;   // offline: freeze heat (the flag holds it) until they return
    maybeWatchedCue(pid, s);
    const before = Math.round(s.heat);
    s.heat = Math.max(0, s.heat - HEAT_DECAY_PER_TICK);
    const now = Math.round(s.heat);
    // Decay is RAM-only; the flag is written on raise, on zero, and at logout.
    // A crash restores the last raised value — slightly high, never laundered.
    if (now !== before) sendHeatHud(pid, now);
    if (s.heat <= 0) { heatRuntime.delete(pid); await setFlag('player', 'heat', 0, p); }
  }
}
schedule('6s', () => heatTick().catch(e => console.error('[surveillance] heat tick error:', e.message)));

// ── Apprehend engine (≤3.5★: non-lethal arrest, not a brawl) ──────────────────
// When a hunting unit catches up to a suspect whose heat is petty-to-serious but
// not a full manhunt, it doesn't open fire — it moves in to detain. The suspect
// gets a reflex-scaled window (5s at max Reflexes → 1s at min) to submit or bolt:
//   • submit / timeout → the jail plugin books them straight into Precinct 9.
//   • run             → +2★ (which, if it tips them to 4★, flips the same units to
//                        attack-on-sight next tick) and the pursuit rolls on.
// At ≥4★ the units still attack outright (handled in searchAndPursue, unchanged).
const APPREHEND_MAX = 3.5;            // at or under this, they detain rather than kill
const APPREHEND_COOLDOWN_MS = 8000;  // grace after a break-away before they can re-grab
const apprehending = new Map();       // suspectId -> { untilTs, officer, timer }

// Reflexes 0 → 8 s to choose, 10 → 12 s, about 10 s for most people. Long enough to read the three choices and think;
// quick hands still buy a little more.
function reflexWindowMs(reflex) {
  const r = Math.max(0, Math.min(10, Number(reflex) || 0));
  return Math.round(8000 + 400 * r);
}

async function startApprehension(suspect, s, officer) {
  const now = Date.now();
  const ap = apprehending.get(suspect.id);
  if (ap && now < ap.untilTs) return;                                       // a prompt is already live
  if (s.apprehendCooldownUntil && now < s.apprehendCooldownUntil) return;   // just broke free — let them move
  const windowMs = reflexWindowMs(suspect.stat_reflexes);
  const graceMs = windowMs + 900;   // server safety net, fires just after the client auto-submits
  const timer = setTimeout(() => resolveApprehension(suspect.id, 'submit').catch(() => {}), graceMs);
  apprehending.set(suspect.id, { untilTs: now + graceMs, officer: officer.name, officerId: officer.instanceId || officer.id, timer });
  sendToPlayer(suspect.id, { type: 'apprehend_prompt', officer: officer.name, seconds: Math.round(windowMs / 100) / 10, stars: s.stars });
  sendToZone(suspect.current_zone, { type: 'ambient', message: `${officer.name} moves in on ${suspect.handle}, cuffs out. "Hands where I can see them."` });
}

async function resolveApprehension(suspectId, choice) {
  const ap = apprehending.get(suspectId);
  if (!ap) return;                    // already resolved (idempotent — client + server timer race safely)
  apprehending.delete(suspectId);
  if (ap.timer) clearTimeout(ap.timer);
  const suspect = getLivePlayer(suspectId);
  if (!suspect) return;
  const s = wantedState(suspectId);
  if (choice === 'run') {
    s.apprehendCooldownUntil = Date.now() + APPREHEND_COOLDOWN_MS;
    sendToPlayer(suspectId, { type: 'system', message: `<span class="text-red">You wrench free and bolt: boots pounding after you.</span>` });
    await raiseWanted(suspect, 2, 'fleeing a lawful detainment', suspect.current_zone);
  } else if (choice === 'engage') {
    // You fight it out here. Every unit on the tile comes at you, and they take you
    // alive if they put you down (the manhunt branch of searchAndPursue), as at ★4.
    s.engaged = true;
    s.apprehendCooldownUntil = Date.now() + APPREHEND_COOLDOWN_MS;
    sendToPlayer(suspectId, { type: 'system', message: `<span class="text-red">You shove ${ap.officer}'s hand off and square up.</span>` });
    sendToZone(suspect.current_zone, { type: 'ambient', message: `${suspect.handle} shoves ${ap.officer} off and squares up. "Resisting! Take them down!"` }, suspectId);
    await raiseWanted(suspect, 1, 'resisting arrest', suspect.current_zone);
    const first = world.enemies.get(ap.officerId) || (getZoneNpcs(suspect.current_zone) || []).find((n) => n.id === ap.officerId);
    if (first) turnOn(first, suspect);
    for (const iid of s.hunters) {
      const e = world.enemies.get(iid);
      if (e && e.zoneId === suspect.current_zone) turnOn(e, suspect);
    }
  } else {
    // Suppress any re-prompt while booking runs (the palm minigame can take a few
    // seconds; a teleport to the cell ends co-location right after).
    s.apprehendCooldownUntil = Date.now() + 30000;
    sendToPlayer(suspectId, { type: 'system', message: `<span class="text-dim">You raise your hands. The cuffs go on.</span>` });
    await dispatchAction({ type: 'ARREST', actor: suspect });
  }
}

// apprehendresolve <run|engage|submit> — silent; the client apprehend modal fires this.
// The panel says Flee, Engage and Surrender; `flee` and `fight` are taken as their words.
const APPREHEND_CHOICE = { run: 'run', flee: 'run', engage: 'engage', fight: 'engage' };
async function cmdApprehendResolve(args, raw, player) {
  const choice = APPREHEND_CHOICE[(args[0] || '').toLowerCase()] || 'submit';
  await resolveApprehension(player.id, choice);
  return { type: 'noop' };
}

// Cross-plugin seam: the jail plugin clears a suspect's heat when it books them via
// a live (non-death) arrest — no player.death fires to do it. Zeroes stars AND heat.
registerAction({
  type: 'WANTED_CLEAR',
  handler: async ({ actor }) => {
    if (actor?.id) {
      // Booking confiscates their kit with raw SQL and no inventory.changed, and
      // no command of theirs started it. Without this the carried cache would
      // still have them holding raw drugs in the cell.
      distrustCarried(actor.id);
      await setStars(actor, 0);
      if (heatRuntime.has(actor.id)) {
        heatRuntime.delete(actor.id);
        await setFlag('player', 'heat', 0, actor).catch(() => {});
        sendHeatHud(actor.id, 0);
      }
      const ap = apprehending.get(actor.id);
      if (ap?.timer) clearTimeout(ap.timer);
      apprehending.delete(actor.id);
    }
    return { type: 'cleared' };
  },
});

// Cross-plugin seam: a checkpoint (smuggle funnel / govgate) that catches you
// routes the bust through the SAME arrest as a street cop — a submit/run prompt,
// then a booking. Fires regardless of the run-cooldown (the guard has you now).
registerAction({
  type: 'APPREHEND',
  handler: async ({ actor, params }) => {
    if (!actor?.id) return { type: 'apprehend', started: false };
    if (isAirborne(actor)) return { type: 'apprehend', started: false };   // can't be detained mid-flight
    const s = wantedState(actor.id);
    s.apprehendCooldownUntil = 0;
    await startApprehension(actor, s, { name: params?.officer || 'A checkpoint officer' });
    return { type: 'apprehend', started: true };
  },
});

// ── Crime → wanted routing ────────────────────────────────────────────────────
// The data-driven path: a crime key (from crimes.js / the dev-panel `crimes`
// table) is charged here — witness-gated, debounced, and (if a camera is live)
// flashed to the whole room. Called from the combat/drug event listeners below.

// Per-(player, crime) debounce so repeated swings of one ongoing act don't
// ratchet stars every tick; a fresh act after the window re-charges.
const recentCrime = new Map();
const CRIME_DEBOUNCE_MS = 12000;

// Is a live (powered, un-jammed) camera watching this zone right now? (Police or
// player-owned — any lens counts for the red-flash callout.)
async function cameraLiveInZone(zoneId) {
  if (!zoneId) return false;
  // Was one SELECT per occupied zone per tick; now a filter over the snapshot.
  const rows = (await allDevices()).filter(d =>
    d.zone_id === zoneId && CAM_KINDS.has(d.device_kind) && d.is_damaged === 0 && !isLensPainted(d));
  if (!rows.length) return false;
  const fx = await getInterferenceZones();
  if (fx.jammed.has(zoneId)) return false;
  return rows.some(d => devicePowered(d));
}

// A camera catching a crime lights up red and calls the suspect out to everyone
// in the room.
function flashCamera(zoneId, suspectName, crimeLabel) {
  sendToZone(zoneId, {
    type: 'zone_event',
    message: `<span class="camera-alert">⚠ A surveillance camera swivels, its lens flaring red: locking focus on ${suspectName}.</span>`,
  });
  sendToZone(zoneId, { type: 'camera_flash', suspect: suspectName, crime: crimeLabel });
}

// A COP catching a crime is a different beast entirely — no lens, no red flare, just
// an officer who was standing there and saw it. Same red callout line for the room,
// named to the officer; the full-screen camera flash is deliberately NOT sent (the
// client treats that overlay as "a camera made you", and this wasn't one).
const COP_SPOT_LINES = [
  (o, s) => `${o} stops mid-step, eyes fixed on ${s}. "Hey. HEY." A hand goes to the shoulder mic.`,
  (o, s) => `${o} saw the whole thing. No camera needed, just a cop and a bad sense of timing on ${s}'s part.`,
  (o, s) => `${o} watches ${s} do it, unhurried, and starts reciting into the mic like they are reading a shopping list.`,
  (o, s) => `${o}'s head comes round. ${s} is looking straight down the barrel of an eyewitness with a badge.`,
];
function flashCop(zoneId, officerName, suspectName) {
  const line = COP_SPOT_LINES[Math.floor(Math.random() * COP_SPOT_LINES.length)](officerName, suspectName);
  sendToZone(zoneId, { type: 'zone_event', message: `<span class="camera-alert">⚠ ${line}</span>` });
}

// A soft, low-level "something's wrong nearby" cue — a faint red pulse plus a
// short siren chirp, distinct from the full-screen camera flash (which only
// fires when a camera catches the suspect) and the ESP lockdown siren (which
// loops continuously). Pitch cycles ~6x faster than the tornado/ESP siren
// (0.6Hz vibrato vs its 0.1Hz) so the two are never mistaken for each other.
// General case (no PD camera involved, e.g. an ATM breach caught by nobody's lens).
const SFX_CRIME_ALERT = {
  id: 'sfx_crime_alert', name: 'sfx_crime_alert', category: 'sfx', priority: 6,
  config: {
    duration: 1.6,
    layers: [
      { waveform: 'sine', freq: 700, vibrato: { rate: 0.6, depth: 380 },
        filter: { type: 'lowpass', freq: 2600, q: 0.7 },
        adsr: { a: 0.12, d: 0.1, s: 0.75, r: 0.5 }, gain: 0.34 },
    ],
  },
};

// PD-network camera specifically caught it — same soft red pulse, but a
// crisper square-wave "dispatch ping" instead of the sine wail above, so
// players can tell an eye-in-the-sky spotted them apart from any other route
// into the crime system (ATM breach, drug use, etc).
const SFX_PD_ALERT = {
  id: 'sfx_pd_alert', name: 'sfx_pd_alert', category: 'sfx', priority: 6,
  config: {
    duration: 1.2,
    layers: [
      { waveform: 'square', freq: 900, vibrato: { rate: 0.9, depth: 260 },
        filter: { type: 'lowpass', freq: 3200, q: 0.9 },
        adsr: { a: 0.08, d: 0.08, s: 0.7, r: 0.4 }, gain: 0.26 },
    ],
  },
};

function crimeAlert(zoneId, def = SFX_CRIME_ALERT, { silent = false } = {}) {
  sendToZone(zoneId, { type: 'crime_alert' });
  if (!silent) sendToZone(zoneId, { type: 'audio_sfx', def, gain: 0.55 });
}

// `forced` short-circuits the witness gate: the caller already knows a specific
// witness saw it (e.g. a vendor catching you cracking their own safe) that the
// generic isWitnessed() sweep — cameras / cops / other players — wouldn't count.
// ── Crime log (dev Emergency panel feed) ──────────────────────────────────────
// Active rows are one-per-witnessed-crime; the panel polls them live. When a
// suspect's wanted level clears (arrest / death / bribe / scrub / decay), all of
// their active rows flush to history with the outcome noted.
let _crimeSeq = 0;
const crimeBoard = [];       // active: [{ id, playerId, perpetrator, zoneId, zone, crimeKey, crime, wanted, ts }]
const crimeHistory = [];   // newest-first; same shape + { clearedTs, outcome }
const CRIME_HISTORY_MAX = 100;

function logActiveCrime(player, key, zoneId, label) {
  crimeBoard.push({
    id: ++_crimeSeq,
    playerId: player.id,
    perpetrator: player.handle,
    zoneId,
    zone: getZone(zoneId)?.name || zoneId || 'unknown',
    crimeKey: key,
    crime: label,
    wanted: wantedState(player.id).stars,   // heat right after this crime charged
    ts: Date.now(),
  });
}

// ── The permanent record ─────────────────────────────────────────────────────
// crimeBoard/crimeHistory above are the LIVE police board: in memory, global,
// capped, and gone on restart — right for a dispatcher's screen, useless as a rap
// sheet. So a charge also files a lifetime tally against the player, in flags:
//
//   crime_priors    JSON { crimeKey: count }   — one flag, not one per offence
//   crime_first_at  epoch seconds of the first charge ever
//   crime_last_at   epoch seconds of the most recent
//
// One coalesced write per charge, and charges are rare and player-caused, so this
// never lands on a hot path. Read back through crimeRecordOf() below — off the
// hydrated flag cache, no query — which is what lets the tablet's Crime app show
// it on a screen the player opens constantly. Arrests/fines/time-served are the
// jail plugin's half of the same record (it owns those numbers).
export function parsePriors(raw) {
  try { const o = JSON.parse(raw || '{}'); return (o && typeof o === 'object' && !Array.isArray(o)) ? o : {}; }
  catch { return {}; }
}
async function recordPrior(player, key) {
  try {
    const priors = parsePriors(await getFlag('player', 'crime_priors', player));
    priors[key] = (Number(priors[key]) || 0) + 1;
    const now = Math.floor(Date.now() / 1000);
    const first = await getFlag('player', 'crime_first_at', player);
    await setFlag('player', 'crime_priors', JSON.stringify(priors), player);
    await setFlag('player', 'crime_last_at', now, player);
    if (!first) await setFlag('player', 'crime_first_at', now, player);
  } catch { /* a record that won't file must never block the charge itself */ }
}

// The player's own slice of the live board + history, plus their lifetime tally.
// In-memory and flag-cache only. Used by the tablet Crime app.
export async function crimeRecordOf(player) {
  const id = player?.id;
  if (!id) return null;
  const priors = parsePriors(await getFlag('player', 'crime_priors', player).catch(() => '{}'));
  return {
    wanted: wantedSnapshot(id),
    active: crimeBoard.filter(c => c.playerId === id)
      .map(({ crimeKey, crime, zone, wanted, ts }) => ({ crimeKey, crime, zone, wanted, ts }))
      .reverse(),
    history: crimeHistory.filter(c => c.playerId === id)
      .slice(0, 20)
      .map(({ crimeKey, crime, zone, ts, clearedTs, outcome }) => ({ crimeKey, crime, zone, ts, clearedTs, outcome })),
    priors,
    priorsTotal: Object.values(priors).reduce((s, n) => s + (Number(n) || 0), 0),
    firstAt: Number(await getFlag('player', 'crime_first_at', player).catch(() => 0)) || null,
    lastAt: Number(await getFlag('player', 'crime_last_at', player).catch(() => 0)) || null,
  };
}

// Move all of a suspect's active crimes to history. Called from every wanted-clear
// path so a cleared perpetrator's rap sheet leaves the live board.
function flushCrimesToHistory(playerId, outcome) {
  const now = Date.now();
  for (let i = crimeBoard.length - 1; i >= 0; i--) {
    if (crimeBoard[i].playerId !== playerId) continue;
    crimeHistory.unshift({ ...crimeBoard[i], clearedTs: now, outcome: outcome || 'cleared' });
    crimeBoard.splice(i, 1);
  }
  if (crimeHistory.length > CRIME_HISTORY_MAX) crimeHistory.length = CRIME_HISTORY_MAX;
}

async function raiseCrime(player, key, zoneId, suspectName, forced = false) {
  if (!player?.id || !player.handle) return;
  // No law in the wastes: a zone outside city limits (flags.lawless) has no police
  // apparatus, so a witness report there does nothing — no crime is ever charged,
  // even a forced one. Only the policed city core raises stars.
  if (getZone(zoneId)?.flags?.lawless) return;
  if (!isCrimeEnabled(key)) return; // admin switched this crime off in the Crime panel
  const stars = getCrimeStars(key);
  if (!stars) return;

  const onCamera = await cameraLiveInZone(zoneId);
  const pdCamera = (await getPoliceCamZones()).has(zoneId);
  const cop = copInZone(zoneId);
  const witness = getCrimeWitness(key);
  // Nobody catches a crime with certainty anymore: a camera rolls a (flat, for a
  // one-shot act) catch chance and an on-scene cop is very likely to make you.
  // `forced` still short-circuits. Truthy result is the witness SOURCE ('camera' /
  // 'cop' / 'always'), which picks the callout below.
  // Flat base for a one-shot act, scaled by how hard this particular crime is
  // watched for (sevFactor) — a lens shrugs at a tag on a wall and snaps to a mugging.
  const seen = forced ? true : await witnessRoll(zoneId, witness, onCamera, CAM_CATCH_BASE * sevFactor(key), player?.id);
  if (!seen) return;

  const dkey = `${player.id}:${key}`;
  const now = Date.now();
  if (now - (recentCrime.get(dkey) || 0) < CRIME_DEBOUNCE_MS) return;
  recentCrime.set(dkey, now);

  const label = getCrimeLabel(key);
  // Single-sourced witness gate: gossip listens here rather than re-deriving it.
  emit('crime.witnessed', { player: { id: player.id, handle: player.handle }, key, zoneId, label });
  // Who made you decides what the room sees. A cop's eyeball gets the officer named
  // (no lens flare, no full-screen flash); otherwise the camera callout stands. A
  // `forced` charge with no live camera and a cop on scene is the cop's collar too —
  // that's the ongoing-crime scan and the guaranteed-witness paths (a witnessed
  // attack, a vendor catching you at their safe).
  const byCop = seen === 'cop' || (!onCamera && !!cop);
  if (byCop) flashCop(zoneId, cop?.name || 'An officer', suspectName || player.handle);
  else if (onCamera) flashCamera(zoneId, suspectName || player.handle, label);
  logCrime(zoneId, key);
  await raiseWanted(player, stars, label.toLowerCase(), zoneId);
  await addHeat(player, stars * HEAT_PER_STAR, `${label.toLowerCase()} on the wire`);
  logActiveCrime(player, key, zoneId, label);
  await recordPrior(player, key);   // the permanent tally, not just the live board
  await logPoliceEvidence(zoneId, [key], player.handle);
  if (stars >= 1) {  // no sirens over a half-star puff
    // ATM robbery is witness:'always', so this fires on every single drain —
    // right on top of the ATM's own drain sfx. That reads as a broken echo
    // (quiet drain clatter, then ~1s later a loud siren) rather than a layered
    // effect, so skip just the tone; the visual alert + wanted stars still fire.
    // A cop's collar gets the same crisp dispatch ping a PD camera does — it went
    // straight onto the police net either way.
    crimeAlert(zoneId, (pdCamera || byCop) ? SFX_PD_ALERT : SFX_CRIME_ALERT, { silent: key === 'atm_robbery' });
    dispatchPolice(zoneId, label, player.handle);
  }
}

// Combat (weapon plugin) and drug (engine) fire these; we charge the matching
// crime. Witness-gating + debounce live in raiseCrime.
// Attacks are special: raising a hand where ANY witness can see it (a live PD cam,
// an on-scene cop, or a bystander player) is an immediate, guaranteed 4-star crime —
// not the probabilistic camera roll the other crimes run. `isWitnessed` is the
// deterministic gate, and we force the charge past raiseCrime's own roll. Off-camera,
// unseen violence still slips; and the lawless-zone gate inside raiseCrime means none
// ── Self-defence ─────────────────────────────────────────────────────────────
// Only the INSTIGATOR wears an assault charge. A camera that sees a fight sees who
// swung first, and hitting back at the person (or NPC) who opened on you is not a
// crime. `defenderOf` remembers, per victim, who aggressed them and until when;
// swinging at that specific foe inside the window is free. It does NOT launder
// violence against anyone else in the room — the pass is per-foe, not per-player.
const SELF_DEFENCE_MS = 5 * 60 * 1000;
const defenderOf = new Map();   // victimPlayerId → Map(foeKey → expiryTs)

function markAggression(victimId, foeKey) {
  if (!victimId || !foeKey) return;
  let m = defenderOf.get(victimId);
  if (!m) { m = new Map(); defenderOf.set(victimId, m); }
  m.set(foeKey, Date.now() + SELF_DEFENCE_MS);
}

// Is `playerId` currently defending themselves against `foeKey`? Lazily expires;
// no tick, no query — this sits on the combat path and must stay sync and cheap.
function isSelfDefence(playerId, foeKey) {
  const m = defenderOf.get(playerId);
  if (!m) return false;
  const until = m.get(foeKey);
  if (!until) return false;
  if (until <= Date.now()) { m.delete(foeKey); if (!m.size) defenderOf.delete(playerId); return false; }
  return true;
}

export const __isSelfDefence = (playerId, foeKey) => isSelfDefence(playerId, foeKey);   // regress only

// An NPC opening on a player (gameLoop, once per fight) makes that player a defender.
on('npc.aggressed', ({ npc, target }) => {
  if (target?.id && npc?.id) markAggression(target.id, `npc:${npc.id}`);
});

// Combat (weapon plugin) and drug (engine) fire these; we charge the matching
// crime. Witness-gating + debounce live in raiseCrime.
// Attacks are special: raising a hand where ANY witness can see it (a live PD cam,
// an on-scene cop, or a bystander player) is an immediate, guaranteed 4-star crime —
// not the probabilistic camera roll the other crimes run. `isWitnessed` is the
// deterministic gate, and we force the charge past raiseCrime's own roll. Off-camera,
// unseen violence still slips; and the lawless-zone gate inside raiseCrime means none
// of this fires outside city limits.
on('player.attacked', async ({ attacker, target }) => {
  if (!attacker?.id) return;
  // The victim becomes a defender against this attacker, so their swings back are
  // free for the window — including a fresh `attack` after the engagement lapsed.
  if (target?.id) markAggression(target.id, `player:${attacker.id}`);
  if (target?.id && isSelfDefence(attacker.id, `player:${target.id}`)) return;
  if (await isWitnessed(attacker.current_zone))
    raiseCrime(attacker, 'attack_player', attacker.current_zone, attacker.handle, true);
});
on('npc.attacked', async ({ actor, npc }) => {
  if (!actor?.id) return;
  if (npc?.id && isSelfDefence(actor.id, `npc:${npc.id}`)) return;
  if (await isWitnessed(actor.current_zone))
    raiseCrime(actor, 'attack_npc', actor.current_zone, actor.handle, true);
});
on('npc.killed', ({ actor, npc }) => {
  if (actor?.id && npc?.flags?.police) raiseCrime(actor, 'kill_police', actor.current_zone, actor.handle);
});
// Handing a controlled substance to another person is dealing. A live camera
// might catch it (small chance) and a bystander might phone it in (lower, but
// never zero) — raiseCrime's witness roll for the `any`-witnessed drug_dealing
// crime models exactly that. Legal drugs (coffee/beer, drugs.flags.legal) and
// non-drug items pass unremarked. The giver (the dealer) wears the charge.
on('item.given', ({ actor, item }) => {
  if (!actor?.id || !item?.item_id) return;
  const d = drugForItem(item.item_id);
  if (!d || d.flags?.legal) return;   // not a drug, or a legal one — no heat
  raiseCrime(actor, 'drug_dealing', actor.current_zone, actor.handle);
});
on('player.drugUsed', ({ player, illegal, zoneId }) => {
  if (player?.id && illegal) raiseCrime(player, 'drug_use', zoneId || player.current_zone, player.handle);
});
// Coshing somebody. Charged on the ATTEMPT, not the result — a camera does not
// care whether you connected, and a missed swing at the back of a head is the
// same footage. Camera-witnessed like drug_use: creeping up on somebody in an
// unlit alley genuinely should not raise stars, and that makes lens coverage
// something worth casing a place for.
on('knockout.attempted', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'assault_knockout', zoneId || player.current_zone, player.handle);
});
// SOMEBODY CALLED IT IN. The last rung of the mutation social ladder
// (plugins/mutations/reactions.js): a room full of people has watched something
// they were taught to be frightened of walk in, and one of them has gone to find
// a telephone.
//
// `forced`, because the report IS the witness. Every other charge here rolls
// against cameras and line of sight; this one has already happened offscreen,
// and re-rolling it would mean a person who demonstrably phoned the police
// sometimes counts for nothing.
//
// One star, deliberately. It brings a patrol and a permanent entry on your
// record, not a response — and it stays under the 4-star line where police start
// taking people alive, so being seen can accumulate into serious trouble over
// time without ever being the thing that gets you arrested on its own. The
// escalation is the point; the offence is not.
//
// Three gates already stand between a mutation and this line, and none of them
// live here: `raiseCrime` refuses in `flags.lawless` zones, `reactions.js` never
// fires the event in the Scarletwastes, and the report rung itself only rolls at
// EXTREME visibility with witnesses present.
on('mutation.reported', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'mutant_sighting', zoneId || player.current_zone, player.handle, true);
});
// EXECUTION. Killing somebody who was already out cold is not a fight — there was
// nothing they could do about it. Charged far heavier than a killing in combat,
// which is what makes leaving a body breathing the cheap option and finishing it
// a decision with a price. Fires off the ordinary death path, so it costs the
// knockout system nothing to enforce.
on('player.death', ({ player, killer, cause }) => {
  if (!killer?.id || !player) return;
  if (!player._koUntil || player._koUntil <= Date.now()) return;
  raiseCrime(killer, 'execution', player.current_zone, killer.handle, true);
});
// Public intoxication: not the ACT of using (that's drug_use, camera-only above)
// but the STATE — walking the street obviously off your head. Anyone can phone it
// in, so it's witness 'any'. Throttled per player: staying out there wrecked is one
// offence, not one per step, or a long high would paper the city in stars.
const PUBLIC_INTOX_COOLDOWN = 5 * 60 * 1000;
const lastIntoxSeen = new Map();
on('zone.entered', ({ actor: player, zone }) => {
  if (!player?.id) return;
  const seen = visibleIntoxication(player);
  if (!seen?.illegal) return;
  const now = Date.now();
  if (now - (lastIntoxSeen.get(player.id) || 0) < PUBLIC_INTOX_COOLDOWN) return;
  lastIntoxSeen.set(player.id, now);
  raiseCrime(player, 'public_intoxication', zone || player.current_zone, player.handle);
});
on('player.logout', ({ id }) => lastIntoxSeen.delete(id));
on('hack.success', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'hacking', zoneId || player.current_zone, player.handle);
});
on('atm.drained', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'atm_robbery', zoneId || player.current_zone, player.handle);
});
on('theft.caught', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'theft', zoneId || player.current_zone, player.handle);
});
// Somebody else's vehicle, left unlocked on an open tile, driven off (server/engine/vehicle-access.js).
// The ordinary 'any' roll: a camera or a cop on the tile has to see it.
on('vehicle.taken', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'vehicle_theft', zoneId || player.current_zone, player.handle);
});
// Commerce fires this when you carry unpaid shop stock out the door. Charged at
// the SHOP's zone, not the street you stepped onto — the clerk and the shop's
// camera are the witnesses, and the normal 'any' roll decides if they made you.
on('shoplifting.caught', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'shoplifting', zoneId || player.current_zone, player.handle);
});
on('hololock.breached', ({ player, zoneId }) => {
  // Breaching a lock is only a burglary charge here if a camera/cop/bystander
  // witnesses it (the generic 'any' gate). A resident NPC who hears you no
  // longer auto-charges on breach — the burglary plugin gates that on the NPC
  // surviving their panic cop-call or fleeing, and reports it separately below.
  if (player?.id) raiseCrime(player, 'burglary', zoneId || player.current_zone, player.handle);
});
// The burglary alarm plugin fires this once a resident NPC has actually raised
// the alarm (survived their cop-call, or fled the unit) — a guaranteed witness.
on('burglary.reported', async ({ player, zoneId }) => {
  if (!player?.id) return;
  await raiseCrime(player, 'burglary', zoneId || player.current_zone, player.handle, true);
  // the resident's call is a call like any other: a patrol to the address, and more heat for staying
  await policeCall(player, zoneId || player.current_zone, { stars: 0, reason: 'a burglary in progress' }).catch((e) => console.error('[surveillance] burglary call:', e.message));
});
// Somebody's working a keypad (engine doors.js hackDoor). A camera on the spot turns to it, and from then until
// the lock gives or they walk off, every sweep rolls a rising chance it makes them (the ATM jack's ramp); a cop
// standing there makes them at once. People standing there react on their own (plugins/ambient-life panic.js).
const HACK_WATCH_MS = 3 * 60_000;
on('lock.hackAttempt', async ({ player, zoneId }) => {
  if (!player?.id || !zoneId || getZone(zoneId)?.flags?.unsurveilled) return;
  beginActiveCrime(player.id, 'hacking', zoneId, HACK_WATCH_MS);
  if (await cameraLiveInZone(zoneId).catch(() => false)) {
    sendToZone(zoneId, { type: 'ambient', message: 'A security camera whirs round on its bracket and holds on the door.' });
  }
});
on('lock.hackEnded', ({ player }) => { if (player?.id) endActiveCrime(player.id, 'hacking'); });
// A vendor catching you cracking their safe is a guaranteed witness — charge
// hacking even when no camera/cop/bystander is present (forced witness).
on('vendor.safeHackWitnessed', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'hacking', zoneId || player.current_zone, player.handle, true);
});
// Hired shop staff (plugins/storefront) who see you lift stock or work the vault
// are the same guaranteed witness a present vendor is — that deterrent IS what the
// wage buys. `crime` names which charge; anything unrecognised falls back to theft
// rather than silently charging nothing.
on('storefront.staffWitnessed', ({ player, zoneId, crime }) => {
  if (!player?.id) return;
  const key = ['shoplifting', 'hacking', 'burglary'].includes(crime) ? crime : 'theft';
  raiseCrime(player, key, zoneId || player.current_zone, player.handle, true);
});
// The shopkeeper you just leaned on is the witness by definition — you threatened
// them to their face. Forced witness, same as a vendor catching a safe crack.
on('extortion.witnessed', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'extortion', zoneId || player.current_zone, player.handle, true);
});
on('player.death', ({ killer }) => {
  if (killer?.id && killer?.handle) raiseCrime(killer, 'murder', killer.current_zone, killer.handle);
});
// Relieving yourself anywhere but a toilet (bodily plugin) — indecent exposure.
on('bodily.publicRelief', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'indecent_exposure', zoneId || player.current_zone, player.handle);
});
// Throwing filth at somebody (bodily plugin). Its own 1★ charge rather than
// attack_npc's 4★: nothing was damaged and nobody was hurt, so a full assault
// response would be absurd — but it's a step past graffiti.
on('bodily.filthThrown', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'filth_assault', zoneId || player.current_zone, player.handle);
});
// Spraying a tag on a building front (graffiti plugin). The pettiest charge on the
// board at 0.3★, and after sevFactor that's a floor-value single camera roll — you
// will nearly always walk. That's correct: the rare bust should be a funny slap,
// not a tax on the one expressive thing in the game.
on('graffiti.tagged', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'graffiti', zoneId || player.current_zone, player.handle);
});
// A MIS act outside a private room (mis plugin) — the same charge. The mis plugin
// decides what counts as private; everything after that is the ordinary witness
// roll, so a lawless zone and an empty street still cost you nothing.
on('mis.publicAct', ({ player, zoneId }) => {
  if (player?.id) raiseCrime(player, 'indecent_exposure', zoneId || player.current_zone, player.handle);
});
// Bulk drug-making chemical buys are a quiet tell — SPECTER-PD data-mines the
// vendor ledgers. NOT a witnessed crime (the reagents are dual-use, sold openly),
// just invisible heat that stacks as you stockpile and bleeds off if you don't.
// One-off industrial buys stay well under the HUD threshold; a hoarding run climbs.
const REAGENT_HEAT_PER_UNIT = 3;
on('vendor.purchase', ({ player, tags, quantity }) => {
  if (!player?.id || !tags?.reagent) return;
  const p = getLivePlayer(player.id);
  if (p) addHeat(p, REAGENT_HEAT_PER_UNIT * (quantity || 1), 'a bulk chemical purchase');
});

// ── Time-variable camera detection (ongoing crimes) ──────────────────────────
// A camera doesn't make you the instant a crime starts. While an offence is
// actively being committed — jacked into an ATM, or standing naked under a PD
// lens — each 5s scan rolls a catch chance that ramps from CAM_CATCH_BASE toward
// CAM_CATCH_MAX the longer it drags on. Quick jobs can slip past a lens; lingering
// ones almost always get made. This is what makes cameras < 100% catch rate.
const CAM_CATCH_BASE = 0.2;       // catch chance on the first scan of an offence
const CAM_CATCH_MAX = 0.9;        // ceiling, no matter how long it runs
const CAM_CATCH_RAMP_MS = 30000;  // reaches the ceiling after ~30s of offending
const ATM_JACK_MAX_MS = 180000;   // safety cap: drop an abandoned ATM session
const COP_CATCH = 0.9;            // an on-scene cop is very likely to make you

// A lens is watched by people, and people don't watch all crimes equally hard. The
// catch chance scales with the crime's OWN severity (its star weight, overrides
// included) around a 2-star pivot: a stabbing pulls an operator out of their chair
// the moment it crosses the frame, while a half-star of public nudity has to sit
// under the camera for a good while before anyone bothers to file it. Floored so
// nothing is a literal free pass, ceilinged so a felony still isn't a certainty —
// the ramp and CAM_CATCH_MAX stay the real limits.
// Deliberately camera-only: an on-scene cop still makes you at COP_CATCH whatever
// you're doing, because a badge standing right there isn't triaging a watchlist.
const SEV_PIVOT_STARS = 2;   // the "ordinary street crime" that rolls at face value
const SEV_MIN = 0.25;        // pettiest crimes: a quarter of the base odds
const SEV_MAX = 1.6;         // violent crimes: over half again, before the max clamp
export function sevFactor(key) {
  const stars = getCrimeStars(key);
  if (!stars) return 1;
  return Math.max(SEV_MIN, Math.min(SEV_MAX, stars / SEV_PIVOT_STARS));
}

function camCatchChance(elapsedMs, key) {
  const t = Math.min(1, Math.max(0, elapsedMs) / CAM_CATCH_RAMP_MS);
  const raw = CAM_CATCH_BASE + (CAM_CATCH_MAX - CAM_CATCH_BASE) * t;
  // Global lens-effectiveness scalar, dev-tunable in the Crime panel (0 = cameras
  // never make you, 1 = full base/max ramp). Default 0.5 — cameras at half strength.
  const eff = Math.max(0, Math.min(1, Number(getTunable('camera_effectiveness', 0.5))));
  return Math.min(CAM_CATCH_MAX, raw * sevFactor(key)) * eff;
}

// A camera's catch rate is calibrated for CLEAR conditions; low visibility (night
// blackout, storm, fog, ash) blinds the lens the same way it blinds a fighter's
// aim (combat.js darknessHitPenalty). Every visibility band dimmer than `clear`
// shaves the catch chance by CAM_VIS_STEP, floored at CAM_VIS_FLOOR so a
// pitch-black street still isn't a literal free pass. `clear` and brighter → 1.0
// (default detection). A lower per-roll chance also stretches time-to-detection
// for ongoing offences, since scanActiveCrimes re-rolls this each tick.
const CAM_VIS_BASELINE = 'clear';
const CAM_VIS_STEP = 0.18;   // catch-rate lost per ladder step below `clear`
const CAM_VIS_FLOOR = 0.1;   // cameras never drop below 10% of their clear-air rate
export function visFactorForCategory(category) {
  const base = LIGHT_LADDER.indexOf(CAM_VIS_BASELINE);
  const idx = LIGHT_LADDER.indexOf(category);
  if (idx < 0 || base < 0 || idx >= base) return 1;   // clear+ or unknown → full rate
  return Math.max(CAM_VIS_FLOOR, 1 + (idx - base) * CAM_VIS_STEP);
}
const cameraVisibilityFactor = (zoneId) => visFactorForCategory(getZoneVisibility(zoneId)?.category);

// The single probabilistic witness gate for every crime. Two things catch you: a
// live camera, which rolls `camChance` (flat for a one-shot act, time-ramped for an
// ongoing one), and **a cop standing right there**, who makes you at `COP_CATCH` —
// eyes on the scene are the one thing as good as a lens. `camera`-only crimes ignore
// the cop; `always` crimes are self-reporting. Bystanders no longer report — a
// passer-by seeing it isn't the law seeing it.
//
// Returns the WITNESS SOURCE, not a plain bool: `'camera'` | `'cop'` | `'always'` |
// false. Every caller still reads it as truthy/falsy; raiseCrime uses the source to
// pick the callout — an officer clocking you reads nothing like a lens flaring red.
// `suspectId` is optional and only ever REDUCES the camera branch — see below.
export async function witnessRoll(zoneId, witness, onCamera, camChance, suspectId = null) {
  if (!zoneId) return false;
  if (getZone(zoneId)?.flags?.unsurveilled) return false;   // un-surveilled sanctuary: nothing witnessed, not even a forced 'always'
  if (witness === 'always') return 'always';

  // ── The Nullcraft veil ─────────────────────────────────────────────────────
  // A scrambler blurs what a LENS records. It is applied to the camera branch
  // and DELIBERATELY NOT to the officer standing in the room: the thing is an
  // emitter, not a glamour, and a human being looking straight at you is not a
  // sensor you can talk to.
  //
  // veilFactor is capped well below 1 (VEIL_CAP), so even at its best this is a
  // heavy discount and never immunity — a player no camera can ever see has left
  // the consequence loop rather than outplayed it, and the jail system's whole
  // downed-while-wanted path assumes the law can eventually win.
  const veiled = suspectId ? 1 - veilFactor(suspectId) : 1;

  if (onCamera && Math.random() < camChance * cameraVisibilityFactor(zoneId) * veiled) return 'camera';
  if (witness === 'camera') return false;
  if (copInZone(zoneId) && Math.random() < COP_CATCH) return 'cop';
  return false;
}

// The on-scene officer, if any — the witness with a badge, and the one named in the
// callout when they're the one who makes you.
function copInZone(zoneId) {
  return (getZoneNpcs(zoneId) || []).find(n => n.flags?.police && !n._dead)
    // a unit on patrol (plugins/patrol) is a badge too: an officer or a K9, flagged `police` when it's spawned
    || (getZoneEnemies(zoneId) || []).find(e => e?.flags?.police && !e._dead && (e.hp ?? 1) > 0) || null;
}
// A patrol's scout drone sees and reports but can't arrest anyone (plugins/patrol `patrol_eye`).
function patrolEyeInZone(zoneId) {
  return (getZoneEnemies(zoneId) || []).some(e => e?.flags?.patrol_eye && !e._dead && (e.hp ?? 1) > 0);
}

// playerId -> Map(crimeKey -> { zoneId, startTs, cap })
const activeCrimes = new Map();
function beginActiveCrime(playerId, key, zoneId, cap = 0) {
  if (!playerId || !zoneId) return;
  let m = activeCrimes.get(playerId);
  if (!m) { m = new Map(); activeCrimes.set(playerId, m); }
  if (!m.has(key)) m.set(key, { zoneId, startTs: Date.now(), cap });
}
function endActiveCrime(playerId, key) {
  const m = activeCrimes.get(playerId);
  if (!m) return;
  m.delete(key);
  if (!m.size) activeCrimes.delete(playerId);
}

// ATM breach: crime chance runs for the whole jacked-in session (jack → resolve).
on('atm.jacked', ({ player, zoneId }) => {
  if (player?.id) beginActiveCrime(player.id, 'hacking', zoneId || player.current_zone, ATM_JACK_MAX_MS);
});
on('atm.jackResolved', ({ player }) => { if (player?.id) endActiveCrime(player.id, 'hacking'); });
on('atm.drained', ({ player }) => { if (player?.id) endActiveCrime(player.id, 'hacking'); });

// Which of these player ids are naked — nothing equipped on torso AND legs?
// Both crime scans want a different fact about the same inventory rows of the
// same players in the same tick, so ask once. Two DISTINCT scans over
// player_inventory every 5 s was ~30 round trips per 75 s on an idle server —
// the same table walked twice for no reason.
// Per-player, because the answer only changes when that player's inventory does
// — and a player standing under a camera doing nothing was being re-scanned
// every 5 s forever. `inventory.changed` drops their entry so a real change is
// picked up on the very next sweep.
//
// Most player_inventory writers don't emit that event, and some of them flip
// the answer: `put` into a bag hides raw drugs and can strip a worn garment,
// selling or synthesising can use the raw material up, and a jail booking
// confiscates everything. A stale `raw` there charges a crime the player is no
// longer committing. Nearly all of those writes start with a typed command, so
// a command marks the player's entry untrusted (distrustCarried) and the next
// sweep reads them again. Movement and talk can't touch the kit and are skipped,
// so a player walking under cameras doesn't re-query every sweep.
//
// The settle window covers the race: 'player.command' fires BEFORE the command
// runs, so a sweep landing mid-command could read the old rows. Any read made
// within CARRIED_SETTLE_MS after the last command isn't trusted either, and the
// sweep after it reads again.
//
// What's left (a write with no command behind it, like a timed process
// finishing) is bounded by the 30 minute TTL. It was 60 s, which cost one query
// a minute per player standing under a camera, and kept Neon awake for it.
const carriedCache = new Map();   // playerId -> { covered, raw, ts }
const carriedDirtyAt = new Map(); // playerId -> when their kit last may have changed
const CARRIED_TTL_MS = 30 * 60 * 1000;
const CARRIED_SETTLE_MS = 3000;
function distrustCarried(playerId) { if (playerId) carriedDirtyAt.set(playerId, Date.now()); }
// Verbs that can't change what a player carries or wears. Anything not listed
// costs at most a re-read for a player under a witness, so the list only needs
// the common ones.
const KIT_SAFE_VERBS = new Set([
  'n', 's', 'e', 'w', 'u', 'd', 'ne', 'nw', 'se', 'sw',
  'north', 'south', 'east', 'west', 'up', 'down',
  'northeast', 'northwest', 'southeast', 'southwest', 'go',
  'look', 'l', 'examine', 'x', 'glance', 'score', 'who', 'help', 'time', 'weather',
  'say', 'emote', 'me', 'tell', 'whisper', 'shout', 'yell', 'ooc', 'chat',
  'wanted', 'hub', 'hubclose', 'feed', 'sweep', 'devices',
  'inventory', 'inv', 'i', 'equipment', 'eq',
]);
on('player.command', ({ player, cmd }) => {
  if (player?.id && !KIT_SAFE_VERBS.has(cmd)) distrustCarried(player.id);
});
on('inventory.changed', ({ actor }) => { if (actor?.id) carriedCache.delete(actor.id); });
// A death empties the pack into a corpse, or into the evidence locker when the
// jail takes custody, and neither emits inventory.changed. 'player.respawn'
// fires after both are done.
on('player.respawn', ({ player }) => { if (player?.id) carriedCache.delete(player.id); });
// Bounded like the plugin's other per-player maps — a logout drops the entry so
// this can't grow for the lifetime of the process.
on('player.logout', ({ id }) => { carriedCache.delete(id); carriedDirtyAt.delete(id); });

async function scanCarried(playerIds) {
  const empty = { naked: new Set(), raw: new Set() };
  if (!playerIds.length) return empty;

  const now = Date.now();
  const stale = playerIds.filter(id => {
    const e = carriedCache.get(id);
    return !e || now - e.ts > CARRIED_TTL_MS || e.ts < (carriedDirtyAt.get(id) || 0) + CARRIED_SETTLE_MS;
  });

  if (stale.length) {
    const { rows } = await query(
      `SELECT pi.player_id,
              BOOL_OR(pi.is_equipped = 1 AND (i.tags->>'slot') IN ('torso','legs')) AS covered,
              BOOL_OR(pi.container_id IS NULL AND jsonb_exists(i.tags, 'raw_drug')) AS raw
         FROM player_inventory pi JOIN items i ON i.id = pi.item_id
        WHERE pi.player_id = ANY($1)
        GROUP BY pi.player_id`,
      [stale]
    ).catch(() => ({ rows: null }));
    if (!rows) return empty;   // failed read → judge nobody this tick
    const byId = new Map(rows.map(r => [r.player_id, r]));
    // A player with NO inventory rows at all has no group in the result — that
    // is the naked-and-carrying-nothing case, and it must still be cached or
    // they'd be re-queried every sweep.
    for (const id of stale) {
      const r = byId.get(id);
      carriedCache.set(id, { covered: !!r?.covered, raw: !!r?.raw, ts: now });
    }
  }

  const naked = new Set(), raw = new Set();
  for (const id of playerIds) {
    const e = carriedCache.get(id);
    if (!e) continue;
    if (!e.covered) naked.add(id);
    if (e.raw) raw.add(id);
  }
  return { naked, raw };
}

// Players carrying any raw drug material (precursors / feedstock / seeds — tags.raw_drug)
// out in the open. Raw stashed inside a container (container_id set) is hidden from a
// street camera or a cop's eyeball — a bag beats a glance. The Scald→city checkpoint
// scanner (smuggle plugin) is not so easily fooled: it sees bagged raw too.

// Each tick: refresh the naked-in-view offences, then roll a witness catch on
// every active offence, the camera odds ramping with how long it's been running.
async function scanActiveCrimes() {
  // 1. Derive indecent-exposure offences: players naked where a witness (a live
  //    camera or an on-scene cop) could see them. Dedup camera lookups by zone.
  const byZone = new Map();   // zoneId -> [player]
  for (const p of getAllLivePlayers()) {
    if (!p.current_zone) continue;
    if (p._vatDressing) continue;   // clone mid-emergence, being dressed — not indecent exposure
    if (!byZone.has(p.current_zone)) byZone.set(p.current_zone, []);
    byZone.get(p.current_zone).push(p);
  }
  const candidates = [];   // { id, zone }
  for (const [zoneId, ps] of byZone) {
    const cop = copInZone(zoneId);
    if (!cop && !await cameraLiveInZone(zoneId)) continue;
    for (const p of ps) candidates.push({ id: p.id, zone: zoneId });
  }
  const carried = await scanCarried(candidates.map(c => c.id));
  const naked = carried.naked;
  const nakedNow = new Set();
  for (const c of candidates) {
    if (!naked.has(c.id)) continue;
    nakedNow.add(c.id);
    beginActiveCrime(c.id, 'indecent_exposure', c.zone);
    activeCrimes.get(c.id).get('indecent_exposure').zoneId = c.zone;   // follow them between zones
  }
  for (const [pid, m] of activeCrimes) {
    if (m.has('indecent_exposure') && !nakedNow.has(pid)) endActiveCrime(pid, 'indecent_exposure');
  }

  // 1b. Manufacturing: players carrying raw drug material where a witness could see them.
  const rawSet = carried.raw;
  const rawNow = new Set();
  for (const c of candidates) {
    if (!rawSet.has(c.id)) continue;
    rawNow.add(c.id);
    beginActiveCrime(c.id, 'manufacturing', c.zone);
    activeCrimes.get(c.id).get('manufacturing').zoneId = c.zone;   // follow them between zones
  }
  for (const [pid, m] of activeCrimes) {
    if (m.has('manufacturing') && !rawNow.has(pid)) endActiveCrime(pid, 'manufacturing');
  }

  // 2. Roll a witness catch on every active offence.
  const now = Date.now();
  for (const [pid, m] of [...activeCrimes]) {
    const player = getLivePlayer(pid);
    if (!player) { activeCrimes.delete(pid); continue; }
    for (const [key, info] of [...m]) {
      if (info.cap && now - info.startTs > info.cap) { m.delete(key); continue; }
      if (player.current_zone !== info.zoneId) { m.delete(key); continue; }   // left the scene
      const onCam = await cameraLiveInZone(info.zoneId);
      if (await witnessRoll(info.zoneId, getCrimeWitness(key), onCam, camCatchChance(now - info.startTs, key), pid)) {
        await raiseCrime(player, key, info.zoneId, player.handle, true);
        m.delete(key);   // caught; the 12s debounce covers a resumed streak
      }
    }
    if (!m.size) activeCrimes.delete(pid);
  }
}

on('player.logout', ({ id }) => { activeCrimes.delete(id); });

// Set an online player's stars to an exact value (bribe/scrub). Rebuilds the
// hunter roster to the new tier; clears entirely at 0.
async function setStars(player, stars, reason) {
  const s = wantedState(player.id);
  s.stars = Math.max(0, Math.min(MAX_STARS, stars));
  despawnHunters(s);
  await setFlag('player', 'wanted', s.stars, player);
  sendWantedHud(player.id, s.stars);
  if (reason) sendToPlayer(player.id, { type: 'system', message: `<span class="text-dim">${reason}</span>` });
  if (s.stars <= 0) { wantedRuntime.delete(player.id); flushCrimesToHistory(player.id, reason || 'cleared'); }
}

// Clear by id — safe for offline players (death / decay-to-zero).
async function clearWanted(playerId, reason) {
  const s = wantedRuntime.get(playerId);
  if (s) despawnHunters(s);
  wantedRuntime.delete(playerId);
  flushCrimesToHistory(playerId, reason || 'cleared');
  const p = getLivePlayer(playerId);
  if (p) {
    await setFlag('player', 'wanted', 0, p);
    sendWantedHud(playerId, 0);
    if (reason) sendToPlayer(playerId, { type: 'system', message: `<span class="text-dim">Wanted level cleared: ${reason}.</span>` });
  } else {
    await updateFlagById(playerId, 'wanted', 0).catch(() => {});
  }
}

// The K9 (the four-legged patrol drone) runs you down at twice an officer's pace: outrunning a dog takes a vehicle,
// water or a door (docs/proposals/specter-patrols.md).
const K9_TEMPLATE = 'enemy_wanted_patrol_drone';
function spawnHunter(template, zoneId, suspectId, inst = spawnEnemySync(template, zoneId)) {
  inst.behaviour_graph = WANTED_HUNTER_GRAPH;
  inst.behavior = template.behavior || inst.behavior;
  inst.home_zone = zoneId;
  inst.flags = {
    ...(inst.flags || {}),
    hunter: true,
    // Read by the CHASE node in `flag` mode — who this unit is looking for.
    suspect_id: suspectId,
    // A manhunt does not have a home patch to be dragged back to: it goes where
    // the suspect goes, across the whole map. -1 is the explicit "unleashed".
    leash_radius: -1,
    // One search step every 4s, matching the cadence the wanted tick used to move
    // these units on by hand. Without this they would step at the 2s default and
    // the whole manhunt would silently double in speed.
    chase_speed_s: template.id === K9_TEMPLATE ? 2 : 4,
  };
  inst.targetId = null;         // acquired by searchAndPursue only once co-located
  inst.aggroedAt = null;
  if (inst._ai) { inst._ai.flags.cried = false; inst._ai.currentNode = null; inst._ai.waitUntil = null; }
  return inst.instanceId;
}

// (The old `huntStep` lived here — a hand-rolled one-zone-per-beat pursuit written
// before the engine had a CHASE node. It is now the shared node in `flag` mode; see
// WANTED_HUNTER_GRAPH. The randomness it existed for survives as `wander_pct`.)

// Every badge is a badge: any NPC flagged `police` — a street cop, a desk
// sergeant, a Precinct 9 detention officer — makes a wanted suspect standing in
// front of them on sight. Cameras originate charges; police act on the heat
// that's already on your file. No dispatch delay applies: they're already here.
// At ≤3.5★ the officer detains (the same submit/run prompt a hunting unit runs);
// above that a lone officer radios it in rather than tackling a manhunt target.
const COP_RADIO_MS = 30000;      // one call-in per suspect per 30s, not per tick
async function policeSpot(suspect, s) {
  if (!suspect?.current_zone || isAirborne(suspect)) return false;
  const cop = copInZone(suspect.current_zone);
  if (!cop) return false;
  s.lastSeenTs = Date.now();   // eyes on you — heat doesn't bleed off in front of a cop
  if (s.engaged) { turnOn(cop, suspect); return true; }   // you chose to fight: no more offers to come quietly
  if (s.stars <= APPREHEND_MAX) {
    // a dog on its beat stands you off for an officer; an officer has to reach you first on foot
    if (cop.templateId === K9_TEMPLATE) k9Holds(cop, suspect, s);
    else if (closeOnFoot(cop, suspect)) await startApprehension(suspect, s, cop).catch(e => console.error('[surveillance] cop apprehend error:', e.message));
  } else if (Date.now() - (s.copCalledTs || 0) > COP_RADIO_MS) {
    s.copCalledTs = Date.now();
    sendToZone(suspect.current_zone, { type: 'ambient', message: `${cop.name} clocks ${suspect.handle}, steps back, and talks fast into a shoulder mic.` });
    dispatchPolice(suspect.current_zone, 'a wanted suspect sighted', suspect.handle);
  }
  return true;
}

// Deploy from the crime scene, then hunt: each tick a unit either engages (same
// zone as the suspect) or takes one search step toward them. Units are NOT
// teleported onto the suspect — you can lose them by moving and staying unseen.
async function searchAndPursue(suspectId, s) {
  const suspect = getLivePlayer(suspectId);
  if (!suspect?.current_zone) return;
  // Cops can't touch you in the air — hold the manhunt (no muster, no detain, no
  // attack) until you're back on the ground. Your stars persist; the units are
  // waiting when you land. (A flying player keeps current_zone set but is off the
  // zone roster, so without this a hunter reaching that zone would "arrest" a plane.)
  if (isAirborne(suspect)) return;
  const zone = suspect.current_zone;

  // Prune dead.
  for (const iid of [...s.hunters]) {
    if (!world.enemies.get(iid)) s.hunters.delete(iid);
  }

  // Maintain the roster for the current tier. Nobody appears at the scene: a patrol
  // unit nearby is sent first, and the rest walk in from a few streets off.
  const scene = s.crimeZone || zone;
  const haveByTpl = new Map();
  for (const iid of s.hunters) {
    const e = world.enemies.get(iid);
    if (e) haveByTpl.set(e.templateId, (haveByTpl.get(e.templateId) || 0) + 1);
  }
  let dist = null, deployed = 0;
  const sceneName = getZone(scene)?.name || 'the scene';
  for (const [tpl, n] of rosterFor(s)) {
    const have = haveByTpl.get(tpl) || 0;
    for (let i = have; i < n; i++) {
      const template = await getEnemyTemplate(tpl);
      if (!template) continue;   // template not seeded — skip tier gracefully
      dist ||= streetHops(scene, Math.max(STAGE_HOPS[1], PULL_HOPS));
      const pull = patrolToPull(dist, tpl);
      if (pull) {
        s.hunters.add(spawnHunter(template, pull.zoneId, suspectId, pull));
        sendToZone(pull.zoneId, { type: 'ambient', message: tpl === K9_TEMPLATE
          ? `${pull.name} stops dead, ears up, and takes off toward ${sceneName}.`
          : `${pull.name}'s radio crackles. They answer it and set off at a run toward ${sceneName}.` });
      } else {
        const from = stagingZone(dist, scene);
        s.hunters.add(spawnHunter(template, from, suspectId));
        sendToZone(from, { type: 'ambient', message: tpl === K9_TEMPLATE
          ? 'A SPECTER K9 comes round the corner at a lope, nose down, heading your way.'
          : 'A SPECTER-PD officer comes round the corner at a jog, one hand on the radio.' });
      }
      deployed++;
    }
  }
  if (deployed) sendToZone(scene, { type: 'ambient', message: 'Somewhere close, a siren whoops twice and cuts out. They know where to come.' });

  // Engage if co-located. The SEARCH itself is no longer driven from here — each
  // unit's own CHASE node walks it toward the suspect on the AI tick, so this loop
  // only has to decide what happens once a unit arrives.
  for (const iid of s.hunters) {
    const e = world.enemies.get(iid);
    if (!e) { s.hunters.delete(iid); continue; }
    // Keep the suspect id fresh — a unit mustered for one pursuit can outlive the
    // star level that made it, and CHASE reads this flag every beat.
    if (e.flags?.suspect_id !== suspectId) e.flags = { ...(e.flags || {}), suspect_id: suspectId };
    // its pace: an officer after somebody on foot runs the street in GLASS (plugins/streetfoes respondStep), so a
    // tile takes as long as the run does; a dog gallops either way
    const pace = e.templateId === K9_TEMPLATE ? 2 : suspect._onFoot ? ON_FOOT_CHASE_S : 4;
    if (e.flags.chase_speed_s !== pace) e.flags.chase_speed_s = pace;
    if (e.zoneId !== zone) {
      // Not here yet: stay non-hostile so the graph does not swing at anyone on
      // the way, and let CHASE keep walking it in.
      e.targetId = null;
      e.aggroedAt = null;
    }
    if (e.zoneId === zone) {
      if (s.stars <= APPREHEND_MAX && !s.engaged) {
        // Petty-to-serious heat: detain, don't kill. Keep the unit non-hostile
        // (no targetId → the hunter graph won't ATTACK) and run the arrest prompt.
        e.targetId = null;
        e.aggroedAt = null;
        // On foot it walks over first; a dog holds you there for its officer and
        // never does the arresting itself.
        if (!closeOnFoot(e, suspect)) continue;
        if (e.templateId === K9_TEMPLATE) { k9Holds(e, suspect, s); continue; }
        startApprehension(suspect, s, e).catch(err => console.error('[surveillance] apprehend error:', err.message));
      } else {
        // FULL MANHUNT (≥4★). They still come at you hard — but a manhunt unit
        // that gets you down takes you ALIVE rather than leaving a corpse.
        //
        // This used to be the one route that skipped jail entirely: run maximum
        // heat and the police simply killed you, so Precinct 9, the evidence
        // locker and the hackable cell door were only ever reachable at LOW heat.
        // Getting battered unconscious and waking up booked is both the better
        // story and the harsher outcome — you keep the sentence and the fine.
        e.targetId = suspectId;
        if (!e.aggroedAt) e.aggroedAt = Date.now();
        e._takesAlive = true;
      }
    }
  }
}

// A unit or a police NPC starts on a suspect who chose to fight: an enemy takes them
// as its target and takes them alive; an NPC officer fights them (combat.js NPC path).
function turnOn(unit, suspect) {
  if (!unit || unit._dead) return;
  if (world.enemies.get(unit.instanceId) === unit) {
    if (unit.targetId === suspect.id) return;
    unit.targetId = suspect.id; unit.aggroedAt = Date.now(); unit._takesAlive = true;
  } else if (!unit._combatTargetId) unit._combatTargetId = suspect.id;
}

// A K9 that reaches you first stands you off until an officer gets there.
const K9_HOLD_MS = 15000;
function k9Holds(e, suspect, s) {
  if (Date.now() - (s.k9HeldTs || 0) < K9_HOLD_MS) return;
  s.k9HeldTs = Date.now();
  s.lastSeenTs = Date.now();
  sendToZone(suspect.current_zone, { type: 'ambient', message: `${e.name} plants itself in front of ${suspect.handle}, hackles up, growling low. Its eye flicks violet: it has called it in.` });
}

async function wantedTick() {
  for (const [pid, s] of wantedRuntime) {
    if (s.stars <= 0) { despawnHunters(s); wantedRuntime.delete(pid); continue; }
    const suspect = getLivePlayer(pid);
    if (!suspect) { despawnHunters(s); s.offline = true; continue; }   // offline: hold stars (flag), drop units
    // Just came back: don't count the offline stretch as "unseen" time. Reset the
    // decay/pursuit clocks now — this tick can fire before the player.login handler
    // does (the player is live from setLivePlayer well before login emits), so we
    // can't rely on that handler alone to freeze the stars across offline time.
    if (s.offline) { s.offline = false; s.lastSeenTs = Date.now(); s.pursuitStartTs = Date.now(); }

    if (await isWitnessed(suspect.current_zone)) s.lastSeenTs = Date.now();

    // Any cop in the room makes you on sight — before the dispatch clock, before
    // any unit deploys. This is what gives every police NPC (detention officers
    // included) real arrest powers rather than decoration.
    await policeSpot(suspect, s);
    // somebody phoned it in: half a star a while for staying, and the call's over once they've gone
    await callTick(suspect, s);

    // A safehouse (the Long Watch bunker) actively launders heat: unseen time
    // bleeds a star three times as fast as just lying low on the street.
    const decayWindow = getZone(suspect.current_zone)?.flags?.safehouse ? DECAY_MS / 3 : DECAY_MS;
    if (Date.now() - s.lastSeenTs > decayWindow) {
      s.stars -= 1;
      s.lastSeenTs = Date.now();
      despawnHunters(s);
      if (s.stars <= 0) { await clearWanted(pid, 'you lay low long enough'); continue; }
      await setFlag('player', 'wanted', s.stars, suspect);
      sendWantedHud(pid, s.stars);
      sendToPlayer(pid, { type: 'system', message: `<span class="text-dim">The heat's dropping. ${starBar(s.stars)}</span>` });
    }
    // Units are still en route until the star-scaled response delay elapses —
    // but once anything's deployed, keep pursuing without re-gating.
    // A call they walked away from before the patrol came sends no hunt of its own (callTick); new heat on top does.
    if (s.standDown && s.stars <= s.standDown) continue;
    s.standDown = 0;
    // a citizen's call gets its patrol out quicker than a camera's 1★ does
    const callDue = !!s.call && Date.now() >= s.call.patrolAt;
    // (units start STAGE_LEAD_MS early, since they walk the last few streets in)
    if (s.hunters.size === 0 && !callDue && Date.now() - (s.pursuitStartTs || s.lastCrimeTs) < Math.max(0, responseDelayMs(s.stars) - STAGE_LEAD_MS)) continue;
    await searchAndPursue(pid, s);
  }
}
schedule('4s', () => wantedTick().catch(e => console.error('[surveillance] wanted tick error:', e.message)));

on('player.login', async ({ id }) => {
  const p = getLivePlayer(id);
  if (!p) return;
  const stars = parseFloat(await getFlag('player', 'wanted', p) || '0') || 0;
  if (stars > 0) {
    const s = wantedState(id);
    s.stars = stars; s.maxStars = Math.max(s.maxStars || 0, stars);
    s.lastSeenTs = Date.now(); s.lastCrimeTs = Date.now(); s.pursuitStartTs = Date.now();
    s.crimeZone = p.current_zone || null;
    sendWantedHud(id, stars);
  }
  const heat = parseFloat(await getFlag('player', 'heat', p) || '0') || 0;
  if (heat > 0) { heatState(id).heat = heat; sendHeatHud(id, Math.round(heat)); }
});
on('player.logout', ({ id }) => {
  const s = wantedRuntime.get(id); if (s) despawnHunters(s);
  // Checkpoint the decayed heat so login hydration resumes from here.
  const h = heatRuntime.get(id);
  if (h) setFlag('player', 'heat', Math.round(h.heat), { id }).catch(() => {});
  heatRuntime.delete(id);
  const ap = apprehending.get(id); if (ap?.timer) clearTimeout(ap.timer); apprehending.delete(id);
});

// wanted — check your own heat.
async function cmdWanted(args, raw, player) {
  const stars = wantedRuntime.get(player.id)?.stars ?? (parseFloat(await getFlag('player', 'wanted', player) || '0') || 0);
  return { type: 'output', message: stars > 0 ? `WANTED: <span class="text-red">${starBar(stars)}</span>` : "You're clean. For now." };
}

// bribe — pay off an on-scene officer to knock a star off (petty heat only).
async function cmdBribe(args, raw, player) {
  const cop = (getZoneNpcs(player.current_zone) || []).find(n => n.flags?.police);
  if (!cop) return { type: 'error', message: "There's no officer here to bribe." };
  const s = wantedState(player.id);
  if (s.stars <= 0) return { type: 'error', message: "You're not wanted. Save your credits." };
  if (s.stars > 2) return { type: 'error', message: `${cop.name} won't touch a manhunt this hot. Bribes are for petty heat.` };
  const cost = s.stars * 250;
  if ((player.credits || 0) < cost) return { type: 'error', message: `${cop.name} wants ${cost}₵ to look the other way. You're short.` };
  if (!(await adjustCredits(player, -cost, undefined, 'wanted:bribe'))) return { type: 'error', message: `${cop.name} wants ${cost}₵ to look the other way. You're short.` };
  await setStars(player, s.stars - 1, `${cop.name} pockets ${cost}₵ and loses your file. ${starBar(Math.max(0, s.stars))}`);
  return { type: 'output', message: `You slip ${cop.name} ${cost}₵. They suddenly have somewhere else to be.`, player_update: { credits: player.credits } };
}

// scrub — hack a PD terminal to wipe a star off your record.
async function cmdScrub(args, raw, player) {
  if (!getZoneFurniture(player.current_zone).some(f => Object.hasOwn(f.flags || {}, 'police_terminal'))) {
    return { type: 'error', message: "There's no police terminal here to scrub." };
  }
  const s = wantedState(player.id);
  if (s.stars <= 0) return { type: 'error', message: "Your record's already clean." };
  const chk = await skillCheck(player, 'hacking', 4 + s.stars);
  if (!chk.success) {
    return { type: 'error', message: 'The record locks you out, and the query pings a sysop. Your heat holds.' };
  }
  await awardSkillUse(player.id, 'hacking', chk.margin);
  await setStars(player, s.stars - 1, `You scrub a charge from the PD database. ${starBar(Math.max(0, s.stars))}`);
  return { type: 'output', message: 'You slip into the records node and quietly delete an incident report.' };
}

// submit [datachip] — hand crime-tagged evidence to an on-scene officer for a bounty.
async function cmdSubmit(args, raw, player) {
  const cop = (getZoneNpcs(player.current_zone) || []).find(n => n.flags?.police);
  if (!cop) return { type: 'error', message: "There's no officer here to take evidence." };

  const nameHint = args.join(' ').trim();
  const chip = await resolveInventoryItem(player, { tag: 'datachip', name: nameHint || undefined, topLevel: false });
  if (!chip) return { type: 'error', message: nameHint ? `You have no datachip matching "${nameHint}".` : "You have no datachip to submit." };

  const clipId = chip.tags?.clip_id;
  const { rows: clip } = await query('SELECT crime_tags FROM security_clips WHERE id=$1', [clipId]);
  const tags = clip.length ? parseBuffer(clip[0].crime_tags) : [];
  if (!tags.length) return { type: 'error', message: `${cop.name} skims the footage and shrugs. "Nothing chargeable here. No bounty."` };

  const reward = 100 + 150 * tags.length;
  await adjustCredits(player, reward, undefined, 'wanted:reward');
  await query('DELETE FROM player_inventory WHERE id=$1', [chip.inv_id]);
  // The evidence is now in police hands — the clip is spent. Reap its row, its
  // hidden clip broadcast, and the (now unheld) chip definition so submissions
  // don't leave orphans piling up in the media library.
  if (clipId) {
    await query('DELETE FROM security_clips WHERE id=$1', [clipId]);
    const bcId = chip.tags?.broadcast_id || `bc_clip_${clipId}`;
    await query('DELETE FROM media_broadcasts WHERE id=$1', [bcId]);
  }
  const { rows: reaped } = await query(
    `DELETE FROM items WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM player_inventory pi WHERE pi.item_id=items.id) RETURNING id`,
    [chip.item_id]
  );
  for (const r of reaped) deleteItemCache(r.id);
  return {
    type: 'output',
    message: `${cop.name} slots the chip, scans the ${tags.join('/')} footage, and pays out <span class="ip-gain">${reward}₵</span> in evidence bounty.`,
    player_update: { credits: player.credits },
  };
}

// ── Battery / power tick ─────────────────────────────────────────────────────
async function batteryTick() {
  // Off the snapshot, not a SELECT of its own: every writer invalidates it, so
  // it holds what the table holds. A world with no draining battery and no
  // wired device changing state now costs this tick nothing.
  const rows = await allDevices();
  // The diff-gates below decide WHETHER a device is written exactly as before;
  // the writes are collected and flushed as at most two statements instead of one
  // awaited round trip per device. A draining battery trips its gate every tick by
  // definition, so this is one guaranteed write per battery device per 5 minutes —
  // it scales with how many players have deployed cameras, not with anything bounded.
  const wPowered = [];  // [id, is_powered]        — wired devices
  const wBattery = [];  // [id, battery, is_powered] — battery devices
  for (const d of rows) {
    if (d.wired) {
      // Wired devices track their zone's power, which rarely flips — only write
      // is_powered when it actually changed, not every 5-minute tick.
      const powered = isZonePowered(d.zone_id) && !d.is_damaged ? 1 : 0;
      if (powered !== d.is_powered) wPowered.push([d.id, powered]);
    } else {
      const drain = DRAIN[d.device_kind] ?? 1;
      const battery = Math.max(0, (d.battery || 0) - drain);
      const powered = battery > 0 && !d.is_damaged ? 1 : 0;
      // A fully-drained device holds at battery=0/is_powered=0 — skip the write
      // once nothing moves; only persist while battery is actually draining.
      if (battery !== d.battery || powered !== d.is_powered)
        wBattery.push([d.id, battery, powered]);
    }
  }
  // The two shapes stay separate on purpose: the wired branch must NOT touch
  // battery. Columns are cast explicitly — a bare VALUES list gives Postgres
  // nothing to infer parameter types from.
  if (wPowered.length) {
    const vals = wPowered.map((_, i) => `($${i*2+1}::text, $${i*2+2}::int)`).join(',');
    await query(
      `UPDATE security_devices d SET is_powered = v.powered
         FROM (VALUES ${vals}) AS v(id, powered)
        WHERE d.id = v.id`,
      wPowered.flat()
    );
  }
  if (wBattery.length) {
    const vals = wBattery.map((_, i) => `($${i*3+1}::text, $${i*3+2}::int, $${i*3+3}::int)`).join(',');
    await query(
      `UPDATE security_devices d SET battery = v.battery, is_powered = v.powered
         FROM (VALUES ${vals}) AS v(id, battery, powered)
        WHERE d.id = v.id`,
      wBattery.flat()
    );
  }
  if (wPowered.length || wBattery.length) invalidateDeviceCache();
}

schedule('5m', () => batteryTick().catch(e => console.error('[surveillance] battery tick error:', e.message)));

// ── Device teardown ──────────────────────────────────────────────────────────
// The one path that unmakes a planted device: both rows (security_devices +
// its twin furniture) plus the in-memory buffer. No gear refund — this is a
// destruction, not a `retrieve`.
async function destroyDevice(id) {
  await query('DELETE FROM security_devices WHERE id=$1', [id]);
  invalidateDeviceCache();
  await deleteFurniture(id);
  cameraBuffers.delete(id);
}

// Sticky cams burn out 24 GAME hours after they were planted. Runs on the same idle-tolerant
// cadence as the clip purge; the owner gets a ping so a dead tile isn't a mystery.
// The regress seam forces a fresh read: regress inserts its fixture cams with
// raw SQL, which the snapshot never hears about.
export async function __expireStickyCams() { return expireStickyCams(true); }
// Filters the device snapshot in RAM; the database is only touched to destroy a
// cam that has actually expired. It was a JOIN every 10 minutes whether or not
// anything had burnt out.
async function expireStickyCams(force = false) {
  const cutoff = Math.floor((Date.now() - stickyCamTtlRealMs()) / 1000);   // placed_at is epoch seconds
  // Same predicate as the SQL it replaced: a NULL wired or placed_at never
  // matched there, and BIGINT placed_at arrives from pg as a string.
  const due = (await allDevices(force)).filter(d =>
    d.device_kind === 'sticky_cam' && d.wired != null && Number(d.wired) === 0 &&
    d.placed_at != null && Number(d.placed_at) < cutoff);
  let expired = 0;
  for (const d of due) {
    // The old JOIN skipped a device with no furniture twin; so does this.
    const f = getFurnitureById(d.id);
    if (!f) continue;
    await destroyDevice(d.id);
    expired++;
    const zoneName = getZone(d.zone_id)?.name;
    if (d.owner_id) sendToPlayer(d.owner_id, { type: 'system', message:
      `<span class="text-dim">⏻ BURNOUT: ${f.name} at ${zoneName || d.zone_id || 'unknown'} hit its 24-hour limit and cooked itself off the wall.</span>` });
  }
  if (expired) console.log(`[surveillance] expired ${expired} sticky cam(s).`);
}
schedule('10m', () => expireStickyCams().catch(e => console.error('[surveillance] cam expiry error:', e.message)));

// ── Evidence retention purge ─────────────────────────────────────────────────
// security_clips accumulate forever otherwise: auto-banked evidence nobody
// collects, and police clip_pd_ rows minted on every witnessed crime. Drop clips
// older than the retention window that have NO physical chip held anywhere — a
// held microreel is owned property and keeps its clip indefinitely. Cascades to
// each dropped clip's lazily-built broadcast and its (now unheld) chip item.
const CLIP_RETENTION_MS = 3 * 24 * 60 * 60 * 1000;   // 3 days, mirrors the jail evidence locker

// Cascade a set of deleted clip ids to their lazily-built broadcasts and the
// (now unheld) chip item definitions. Held chips are left alone — the caller is
// responsible for only passing clips that have no held chip.
async function reapClipArtifacts(clipIds) {
  if (!clipIds.length) return;
  const bcIds = clipIds.map(id => `bc_clip_${id}`);
  await query(`DELETE FROM media_broadcasts WHERE id = ANY($1::text[])`, [bcIds]);
  const { rows: reaped } = await query(
    `DELETE FROM items WHERE tags->>'broadcast_id' = ANY($1::text[])
       AND NOT EXISTS (SELECT 1 FROM player_inventory pi WHERE pi.item_id = items.id) RETURNING id`,
    [bcIds]);
  for (const r of reaped) deleteItemCache(r.id);
}

async function purgeOldClips() {
  const cutoff = Math.floor((Date.now() - CLIP_RETENTION_MS) / 1000);   // captured_at is epoch seconds
  const { rows: gone } = await query(
    `DELETE FROM security_clips c
      WHERE c.captured_at < $1
        AND NOT EXISTS (
          SELECT 1 FROM items i JOIN player_inventory pi ON pi.item_id = i.id
           WHERE i.tags->>'clip_id' = c.id::text)
      RETURNING c.id`, [cutoff]);
  if (!gone.length) return;
  await reapClipArtifacts(gone.map(r => r.id));
  console.log(`[surveillance] purged ${gone.length} expired evidence clip(s).`);
}
schedule('30m', () => purgeOldClips().catch(e => console.error('[surveillance] clip purge error:', e.message)));

// ── Plugin exports ────────────────────────────────────────────────────────────

// Admin toy: wipe the caller's own heat (acute stars + the invisible meter) and
// make every cop in the room — pursuit hunters AND beat-cop NPCs — spontaneously
// combust. The heat-clear mirrors the /surveillance/clear-slate route; the burn is
// a runtime-only despawn (no DB delete), so torched NPCs return on a world reload.
async function cmdPurge(args, raw, player, broadcast) {
  if (player.role !== 'admin') {
    return { type: 'error', message: `Unknown command: "purge". Type HELP for commands.` };
  }
  const zoneId = player.current_zone;

  // 1. Burn the law in the room — dramatic, per-unit, seen by everyone present.
  const hunters = getZoneEnemies(zoneId).filter(e => e.flags?.hunter);
  const copNpcs = getZoneNpcs(zoneId).filter(n => n.flags?.police);
  let burned = 0;
  for (const e of hunters) {
    if (broadcast) broadcast(zoneId, { type: 'zone_event', message: `<span class="text-red">🔥 ${e.name} shudders, servos screaming, then erupts in a pillar of flame and slumps into molten slag.</span>` });
    removeEnemyInstance(e.instanceId);
    burned++;
  }
  for (const n of copNpcs) {
    if (broadcast) broadcast(zoneId, { type: 'zone_event', message: `<span class="text-red">🔥 ${n.name} spontaneously combusts: a whump of blue fire, a shriek, and a greasy scorch where they stood.</span>` });
    world.zones.get(n.zone_id)?.npcs.delete(n.id);
    world.npcs.delete(n.id);
    burned++;
  }

  // 2. Scrub the heat — stars + invisible meter (see /surveillance/clear-slate).
  await clearWanted(player.id, 'admin purge');
  heatRuntime.delete(player.id);
  await setFlag('player', 'heat', 0, player).catch(() => {});
  sendHeatHud(player.id, 0);

  const tally = burned ? `${burned} officer${burned === 1 ? '' : 's'} reduced to ash.` : 'No police here to burn.';
  return { type: 'system', message: `<span class="text-dim">Slate wiped. ${tally}</span>` };
}

// ── Tablet OS bridge ─────────────────────────────────────────────────────────
// The Surveillance app (plugins/tablet/surveillance-app.js) reshapes this data
// into the tablet shell, the way corp-app.js wraps buildConsolePayload. Nothing
// authoritative lives here beyond a read + a replay push — the live hub, record/
// clip, and chip replay all stay in their own commands, which the app delegates
// straight into, so the tablet can't drift from the standalone deck's behaviour.
export async function hubDataFor(player) {
  const p = await buildHubPayload(player, true);
  return { net: p.net, tiles: p.tiles, alerts: p.alerts };
}

// Your current heat, straight off the in-memory wanted runtime — no query, so the
// tablet's home screen can read it on every render. Returns nulls-free zeros when
// you're clean, which is the common case and the one that has to be free.
export function wantedSnapshot(playerId) {
  const s = wantedRuntime.get(playerId);
  if (!s || !s.stars) return { stars: 0, bar: starBar(0), charges: [], hunted: false };
  return {
    stars: s.stars,
    bar: starBar(s.stars),
    charges: [...new Set(s.charges || [])].slice(-3),
    hunted: s.hunters.size > 0,
  };
}

// The rolling event-line buffer for one of the player's own cameras — what the
// tablet shows in the focused-cam pane so you can read what's recorded before you
// clip it. Owner-checked; newest last, capped to a readable tail.
export async function cameraBufferLines(player, deviceId) {
  if (!deviceId) return [];
  const { rows } = await query('SELECT 1 FROM security_devices WHERE id=$1 AND owner_id=$2', [deviceId, player.id]);
  if (!rows.length) return [];
  return (cameraBuffers.get(deviceId)?.frames || []).slice(-40).map(f => ({ t: f.t, text: f.text, kind: f.kind || 'event' }));
}

// Every microreel the player owns (a security_clips row — a saved recording), with
// metadata for the tablet's Microreels list. Possession-gated: a microreel is the
// datachip you carry, so the list is the reels whose chip is in your kit (regardless
// of who first recorded it) — that's what makes reels tradeable.
export async function microreelList(player) {
  const { rows } = await query(
    `SELECT c.id, c.zone_id, z.name AS zone_name, c.captured_at, c.crime_tags,
            COALESCE(jsonb_array_length(c.frames), 0) AS frame_count
       FROM player_inventory pi
       JOIN items i ON i.id = pi.item_id
       JOIN security_clips c ON c.id::text = i.tags->>'clip_id'
       LEFT JOIN zones z ON z.id = c.zone_id
      WHERE pi.player_id=$1 AND jsonb_exists(i.tags,'datachip')
      ORDER BY c.captured_at DESC NULLS LAST`,
    [player.id]
  );
  return rows.map(r => ({
    clipId: r.id,
    name: `Reel: ${r.zone_name || r.zone_id || 'UNKNOWN'}`,
    zone: r.zone_name || r.zone_id || 'UNKNOWN',
    capturedAt: r.captured_at ? Number(r.captured_at) : null,
    crimeTags: parseBuffer(r.crime_tags),
    frames: Number(r.frame_count) || 0,
  }));
}

// One microreel's full contents for the in-app inline viewer — possession-checked
// (the player must carry the reel's datachip). Frames carry { t, text, kind } so the
// tablet can colour speech apart from narration.
export async function getMicroreel(player, clipId) {
  if (!clipId) return null;
  const { rows } = await query(
    `SELECT c.*, z.name AS zone_name FROM security_clips c
       LEFT JOIN zones z ON z.id=c.zone_id
      WHERE c.id=$1 AND EXISTS (
        SELECT 1 FROM player_inventory pi JOIN items i ON i.id=pi.item_id
         WHERE pi.player_id=$2 AND jsonb_exists(i.tags,'datachip') AND i.tags->>'clip_id'=$1
      )`,
    [clipId, player.id]
  );
  if (!rows.length) return null;
  const c = rows[0];
  return {
    id: c.id,
    zone: c.zone_name || c.zone_id || 'UNKNOWN',
    capturedAt: c.captured_at ? Number(c.captured_at) : null,
    crimeTags: parseBuffer(c.crime_tags),
    frames: parseBuffer(c.frames),
  };
}

// Permanently destroy one of the player's microreels — possession-checked. The reel
// is the datachip, so this crushes the chip in the operator's kit (any copy another
// player holds is untouched). Flavoured as ejecting the reel sliver from the tablet
// and crushing it — broadcast to the room.
export async function deleteMicroreel(player, clipId) {
  if (!clipId) return { ok: false };
  const { rows } = await query(
    `DELETE FROM player_inventory pi USING items i
       WHERE pi.item_id=i.id AND pi.player_id=$1
         AND jsonb_exists(i.tags,'datachip') AND i.tags->>'clip_id'=$2
     RETURNING pi.id`,
    [player.id, clipId]
  );
  if (!rows.length) return { ok: false };
  sendToPlayer(player.id, { type: 'output', message:
    'You thumb the microreel out of your tablet, a sliver of black storage glass, and crush it between finger and thumb. It cracks with a dry snap; you flick the dead shard aside.' });
  sendToZone(player.current_zone, { type: 'zone_event', message:
    `<span class="text-dim">${player.handle || 'Someone'} ejects a sliver of storage glass from their tablet, snaps it between two fingers, and flicks the dead shard away.</span>` },
    player.id);
  return { ok: true };
}

// How many of the player's cameras have unclipped footage on tape right now — drives
// the SPECTER home-screen notification badge (a reel waiting to be clipped).
export async function pendingClipCount(player) {
  const { rows } = await query('SELECT id FROM security_devices WHERE owner_id=$1', [player.id]);
  const mine = new Set(rows.map(r => r.id));
  let n = 0;
  for (const [id, buf] of cameraBuffers) {
    if (mine.has(id) && buf.frames.length > 0) n++;
  }
  return n;
}

// Blow one of your own devices from the tablet — the remote kill the SPECTER app's
// Self-Destruct button calls. Owner-checked; the unit is gone for good (no gear
// refund, unlike `retrieve`) and anyone in the room hears it die.
export async function selfDestructDevice(player, deviceId) {
  if (!deviceId) return { ok: false };
  const { rows } = await query(
    `SELECT d.zone_id, f.name FROM security_devices d JOIN furniture f ON f.id=d.id
      WHERE d.id=$1 AND d.owner_id=$2`, [deviceId, player.id]);
  if (!rows.length) return { ok: false };
  const dev = rows[0];
  await destroyDevice(deviceId);
  sendToPlayer(player.id, { type: 'output', message:
    `You send the kill code. Somewhere across the city the ${dev.name} pops, spits a curl of smoke, and stops being evidence.` });
  sendToZone(dev.zone_id, { type: 'zone_event', message:
    '<span class="text-dim">Something hidden nearby pops with a dry electrical snap. A thread of smoke unwinds from a seam in the wall.</span>' });
  return { ok: true };
}

// ── Patching a feed into a domestic screen ───────────────────────────────────
// A consumer tape deck can take a SPECTER camera as its input instead of a
// cassette (see docs/systems-broadcast.md). Both helpers below serve that path,
// which means they run off the device snapshot and the interference cache and
// add NO query of their own — the deck's frame builder is on the 5s channel tick
// and cannot afford one. They are the only sanctioned way for another plugin to
// turn a device id into a frame: jam/spoof/battery/damage all stay decided here.

// The player's own cameras, as pickable inputs. Cams only — a motion sensor has
// nothing to put on a screen.
export async function camSourcesFor(ownerId) {
  const devs = (await allDevices()).filter(d =>
    d.owner_id === ownerId && CAM_KINDS.has(d.device_kind) && !d.is_damaged);
  return devs.map(d => ({
    deviceId: d.id,
    zoneId: d.zone_id,
    kind: d.device_kind,
    label: getZone(d.zone_id)?.name || d.zone_id,
  }));
}

// One frame from one of the owner's cameras, with its status. Returns null when the
// device is gone (burnt out, smashed, retrieved) so the caller can drop the patch;
// `frame: null` with a status means the device exists but is showing nothing.
export async function camPatchFrame(deviceId, ownerId) {
  const dev = (await allDevices()).find(d => d.id === deviceId);
  if (!dev || (ownerId && dev.owner_id !== ownerId)) return null;
  if (!CAM_KINDS.has(dev.device_kind)) return null;
  const status = deviceStatus(dev, await getInterferenceZones());
  return {
    deviceId,
    zoneId: dev.zone_id,
    label: getZone(dev.zone_id)?.name || dev.zone_id,
    status,
    frame: deviceFrame(dev, status),
  };
}

// ── Painted lenses ───────────────────────────────────────────────────────────
// The graffiti plugin's `tag camera` paints one; the cleaning plugin's `clean`
// takes it off. Both come through here because this file is the only writer of
// security_devices. The paint is `status_flags.painted` on the row (lens.js), so
// the device snapshot carries it to every reader and nothing hot gains a query.
// deviceStatus turns it into 'painted', which the hub, the TV patch, the flat's
// door panel and the recorder all already read; cameraLiveInZone drops a painted
// lens, so the witness gate does too.

// The camera you're painting is pointed at you while you raise the can. This is
// its catch chance for that moment, before weather and a Null veil, on top of the
// ordinary vandalism roll every other lens and cop in the room gets.
const LENS_CATCH = 0.5;

const furnFlags = (f) => {
  if (!f?.flags) return {};
  if (typeof f.flags === 'string') { try { return JSON.parse(f.flags); } catch { return {}; } }
  return f.flags;
};

// The cameras in a room, for the verbs to pick from. Off the snapshot and the
// furniture cache, so it costs no round trip once the snapshot is warm.
export async function camerasHere(zoneId) {
  const out = [];
  if (!zoneId) return out;
  for (const d of await allDevices()) {
    if (d.zone_id !== zoneId || !CAM_KINDS.has(d.device_kind)) continue;
    const f = getFurnitureById(d.id);
    if (!f) continue;
    out.push({
      id: d.id, name: f.name, ownerId: d.owner_id,
      concealed: !!furnFlags(f).concealed, damaged: !!d.is_damaged,
      painted: isLensPainted(d), paintedBy: paintOf(d)?.handle || null,
    });
  }
  return out;
}

/**
 * Paint over a camera's lens. The caller (graffiti) has already checked the can
 * and spends the paint; this charges the crime and blinds the lens.
 *
 * The crime is charged BEFORE the paint goes on, so the lens being painted is
 * still live for the roll: it gets its own LENS_CATCH at you, and every other
 * camera and cop in the room gets the ordinary vandalism roll. Painting your own
 * camera is no crime.
 */
export async function paintLens(player, deviceId) {
  const d = (await allDevices(true)).find(x => x.id === deviceId);
  if (!d || d.zone_id !== player.current_zone || !CAM_KINDS.has(d.device_kind)) return { error: 'gone' };
  if (isLensPainted(d)) return { already: true, by: paintOf(d)?.handle || null };
  const zoneId = d.zone_id;
  const name = getFurnitureById(d.id)?.name || 'the camera';

  let caught = false;
  if (d.owner_id !== player.id) {
    const looking = deviceStatus(d, await getInterferenceZones()) === 'ok' && !getZone(zoneId)?.flags?.unsurveilled;
    caught = looking && Math.random() < LENS_CATCH * cameraVisibilityFactor(zoneId) * (1 - veilFactor(player.id));
    await raiseCrime(player, 'vandalism', zoneId, player.handle, caught);
  }

  const netId = await policeNetworkId();
  const paint = { by: player.id, handle: player.handle, at: Date.now(), maint: !!netId && d.network_id === netId };
  await query(
    `UPDATE security_devices SET status_flags = COALESCE(status_flags, '{}'::jsonb) || jsonb_build_object('painted', $2::jsonb) WHERE id=$1`,
    [d.id, JSON.stringify(paint)]);
  invalidateDeviceCache();
  await refreshRecordingCams(true);   // it stops recording now, not on the next tick
  tamperPing(d.owner_id, player.id, name, getZone(zoneId)?.name || zoneId, 'went dark. There is paint on the lens.');
  emit('camera.painted', { player, zoneId, deviceId: d.id });
  return { ok: true, name, caught, police: paint.maint };
}

/** Take the paint off a lens. Returns false when there was none to take. */
export async function cleanLens(deviceId) {
  const d = (await allDevices(true)).find(x => x.id === deviceId);
  if (!d || !paintOf(d)) return false;
  await query(`UPDATE security_devices SET status_flags = COALESCE(status_flags, '{}'::jsonb) - 'painted' WHERE id=$1`, [deviceId]);
  invalidateDeviceCache();
  await refreshRecordingCams(true);
  emit('camera.cleaned', { zoneId: d.zone_id, deviceId });
  return true;
}

// The city's crew. A police lens counts as clean once LENS_MAINT_GAME_MS has gone
// by (lens.js, read lazily), so this only tidies the row and tells the room. Off
// the snapshot: no query unless there's a lens to wipe.
async function crewWipesLenses() {
  for (const d of (await allDevices()).filter(x => lensDueForCrew(x))) {
    await cleanLens(d.id);
    const name = getFurnitureById(d.id)?.name || 'camera';
    sendToZone(d.zone_id, { type: 'ambient', message:
      `A city van pulls up. Somebody in a hi-vis vest goes up a ladder, wipes the paint off the ${name} with a rag and drives off.` });
  }
}
schedule('10m', () => crewWipesLenses().catch(e => console.error('[surveillance] lens crew error:', e.message)));
export async function __crewWipesLenses() { return crewWipesLenses(); }   // regress only

export const commands = {
  plant: cmdPlant,
  retrieve: cmdRetrieve,
  sweep: cmdSweep,
  feed: cmdFeed,
  hub: cmdHub,
  hubclose: cmdHubClose,
  record: cmdRecord,
  clip: cmdClip,
  wipe: cmdWipe,
  collect: cmdCollect,
  clips: cmdClips,
  replay: cmdReplay,
  smash: cmdSmash,
  hijack: cmdHijack,
  hijackresolve: cmdHijackResolve,
  pilot: cmdPilot,
  submit: cmdSubmit,
  wanted: cmdWanted,
  bribe: cmdBribe,
  scrub: cmdScrub,
  apprehendresolve: cmdApprehendResolve,
  purge: cmdPurge,
  // Your own network, by typing — these three were SPECTER-app buttons only.
  devices: cmdDevices,
  destruct: cmdDestruct,
  cast: cmdCast,
  crush: cmdCrush,
};

// When a zone is deleted (dev panel), reap the evidence tied to it so it can't
// leave orphaned clips/broadcasts/chips behind — exactly the "Cold Channel" pile.
// Held microreels (owned property) are spared; only unheld clips are dropped.
export const hooks = {
  // Nullcraft's target seam. Planted hardware is a thing the Null can attack;
  // this plugin owns those rows, so this plugin describes them. The nullcraft
  // engine imports nothing from here.
  //
  // Wrapped because two of those ops (hijack, sabotage) write security_devices
  // from nulltarget.js, and the device snapshot only re-reads when told to.
  // Every op invalidates rather than just those two: a Null op is a rare typed
  // action, and the list of ops that write lives in nulltarget.js, not here.
  'tech.targets': async (...args) => {
    const targets = await cameraTargets(...args);
    return (targets || []).map(t => ({
      ...t,
      async apply(...a) {
        try { return await t.apply(...a); } finally { invalidateDeviceCache(); }
      },
    }));
  },
  // "Is anything looking at this room?" — the same cameras-and-cops sweep the
  // wanted system runs, offered as a hook so a caller can ask without importing
  // this plugin. The dead-drop courier uses it to decide whether the coast is
  // clear before it stashes; anything else that wants to be unobserved can too.
  'zone.witnessed': ({ zoneId }) => isWitnessed(zoneId),
  'zone.delete': async (id, allDeletedIds) => {
    // The zone's foreign key sets security_devices.zone_id to NULL, a write
    // this plugin never sees, so drop the device snapshot.
    invalidateDeviceCache();
    const zoneIds = Array.isArray(allDeletedIds) && allDeletedIds.length ? allDeletedIds : [id];
    const { rows: gone } = await query(
      `DELETE FROM security_clips c
        WHERE c.zone_id = ANY($1::text[])
          AND NOT EXISTS (
            SELECT 1 FROM items i JOIN player_inventory pi ON pi.item_id = i.id
             WHERE i.tags->>'clip_id' = c.id::text)
        RETURNING c.id`, [zoneIds]);
    if (!gone.length) return;
    await reapClipArtifacts(gone.map(r => r.id));
    console.log(`[surveillance] zone delete reaped ${gone.length} clip(s) from ${zoneIds.length} zone(s).`);
  },
};

export const specializedActions = [
  { verb: 'use', requiredTag: 'specter_program', handler: doInstallSpecter },
  { verb: 'use', requiredTag: 'spy_deck', handler: doUseSpyDeck },
  { verb: 'use', requiredTag: 'security_console', handler: doUseConsole },
  { verb: 'use', requiredTag: 'datachip', handler: doUseDatachip },
  // Declaration-only: `scrub` stays a plain command (cmdScrub self-resolves the
  // terminal), this entry just makes the terminal advertise it on examine.
  { verb: 'scrub', requiredFlag: 'police_terminal', handler: null },
];

// ── Dev route: live crime log for the Emergency panel ─────────────────────────
function _devOk(auth) {
  return auth && ['dev', 'admin', 'builder', 'designer'].includes(auth.role);
}

export const routeHandler = async (path, method, body, auth) => {
  if (!path.startsWith('/surveillance')) return null;
  if (!_devOk(auth)) return { status: 403, body: { error: 'Dev access required' } };

  // RAM-side equivalent of a pg_stat audit (Phase 4): surfaces in-memory camera
  // buffer count + total buffered frames so stale-buffer accumulation over long
  // uptime is visible rather than silent.
  if (path === '/surveillance/buffers' && method === 'GET') {
    let totalBufferedFrames = 0;
    for (const b of cameraBuffers.values()) totalBufferedFrames += b.frames.length;
    return { status: 200, body: { activeCameraBuffers: cameraBuffers.size, totalBufferedFrames } };
  }

  if (path === '/surveillance/crime-log' && method === 'GET') {
    // The in-memory crimeBoard only holds crimes caught by a witness roll (raiseCrime),
    // and it's wiped on restart — but wanted stars persist in player_flags and can also
    // be raised directly (witnessed homicide, PD-unit kills, the WANTED_RAISE action
    // from jail/flight, heat ignition, fleeing detainment) without ever logging a board
    // row. So the board alone silently drops wanted suspects. Anchor the active list on
    // the persisted `wanted` flag (source of truth for who's wanted right now), keep each
    // suspect's logged crime rows where we have them, and synthesize a single row for any
    // wanted player the board never captured. Live star count comes from wantedRuntime so
    // the panel reflects rises/decay between polls; history keeps the clear-time level.
    const { rows: wantedRows } = await query(
      `SELECT pf.player_id, p.handle, p.current_zone, pf.flag_value AS stars
         FROM player_flags pf JOIN players p ON p.id = pf.player_id
        WHERE pf.flag_key = 'wanted' AND pf.flag_value <> '0'`
    ).catch(() => ({ rows: [] }));

    const boardByPlayer = new Map();
    for (const c of crimeBoard) {
      if (!boardByPlayer.has(c.playerId)) boardByPlayer.set(c.playerId, []);
      boardByPlayer.get(c.playerId).push(c);
    }

    const active = [];
    for (const w of wantedRows) {
      const stars = wantedRuntime.get(w.player_id)?.stars ?? (parseFloat(w.stars) || 0);
      if (!(stars > 0)) continue;
      const rows = boardByPlayer.get(w.player_id);
      if (rows?.length) {
        for (const c of rows) active.push({ ...c, wanted: stars });
      } else {
        const s = wantedRuntime.get(w.player_id);
        const zoneId = s?.crimeZone || w.current_zone;
        active.push({
          id: `w:${w.player_id}`,
          playerId: w.player_id,
          perpetrator: w.handle || w.player_id,
          zoneId,
          zone: getZone(zoneId)?.name || zoneId || 'unknown',
          crimeKey: null,
          crime: s?.charges?.[s.charges.length - 1] || 'outstanding warrant',
          wanted: stars,
          ts: s?.lastCrimeTs || Date.now(),
        });
      }
    }
    active.sort((a, b) => b.ts - a.ts);
    return { status: 200, body: { active, history: crimeHistory } };
  }

  // Admin scrub: wipe both wanted stars AND the invisible heat meter for one
  // suspect. Works online (live flags + HUD) or offline (direct flag rows).
  if (path === '/surveillance/clear-slate' && method === 'POST') {
    const playerId = body?.playerId;
    if (!playerId) return { status: 400, body: { error: 'playerId required' } };
    await clearWanted(playerId, 'admin cleared');
    heatRuntime.delete(playerId);
    const p = getLivePlayer(playerId);
    if (p) {
      await setFlag('player', 'heat', 0, p);
      sendHeatHud(playerId, 0);
    } else {
      await updateFlagById(playerId, 'heat', 0).catch(() => {});
    }
    return { status: 200, body: { ok: true } };
  }

  return null;
};

console.log('[surveillance] Plugin loaded.');

// The log-rung hub renderer is pure over a payload, so regress can assert it
// without planting a camera.
export const _test = { renderHubText, rosterFor, streetHops, stagingZone, patrolToPull, closeOnFoot, resolveApprehension, apprehending, wantedState, wantedRuntime, despawnHunters, K9_TEMPLATE, STAGE_HOPS, PULL_HOPS, TIERS };
