/**
 * Prologue — the pre-world tutorial (zone_the_inbetween → … → zone_the_collapse).
 *
 * New souls spawn into The Inbetween (see server/api/routes.js apiRegister) and
 * walk a one-way corridor of scripted rooms that (1) run chargen through the
 * existing (free) MORPHEX terminal, (2) at the holosign grant a permanent +1 to
 * every attribute — off the XP books — plus a first Architect Interface point and
 * the X-90 holocaster, and (3) close with an eerie broadcast before collapsing
 * them into the Coldwater clone vat (zone_start), their respawn point forever after.
 *
 * Everything here is content-driven and self-contained:
 *   - move gates hard-gate the three narrative doors (alignment, the holocaster,
 *     the finished broadcast);
 *   - the lightless void-rooms are seen ("there is no light, but you can see")
 *     via the engine's zones.flags.always_lit property — no lighting content;
 *   - `use holosign` grants +1 to every stat (via gifted_stat_points, so it costs
 *     no XP) + a first point of Architect Interface IP (interfacing IS the skill) +
 *     the X-90 holocaster; `use holocaster` opens the broadcast door and is
 *     consumed; sitting in The Broadcast drops the kit.
 *
 * No engine files are imported in reverse; the only engine touch-points are the
 * generic seams (move gates, events, flags, specialized `use`, the no_attack NPC
 * flag on the attendant, cosmetic-machine's cosmetic.opened/closed and
 * appearance.changed events, and the climate exemption that keeps a body in the
 * corridor from shivering).
 */
import { randomUUID } from 'crypto';
import { loggedPanelsSync, textMinigamesSync } from '../../server/engine/presentation.js';
import { npcSay } from '../../server/engine/npc-speech.js';
import { query, dbIsLocal } from '../../server/models/db.js';
import { on, emit } from '../../server/engine/events.js';
import { getFlag, setFlag, clearFlagsIn } from '../../server/engine/flags.js';
import { sendToPlayer, teachVerb, pointAt, beaconOn, beaconOff, beaconClear } from '../../server/engine/messaging.js';
import { registerMoveGate } from '../../server/engine/movement-gates.js';
import { holdPosture } from '../../server/engine/posture.js';
import { maxHpForEndurance, invalidateSkillCache } from '../../server/engine/ip.js';
import { registerAction } from '../../server/engine/actions.js';
import { copyId } from '../../server/engine/instances.js';
import { getZone, getMinimapData, getLivePlayer, getAllZones, getNpc, getZoneFurniture, templateOf, addPlayerToZone, removePlayerFromZone, moveNpcToZone } from '../../server/engine/world.js';
import { renderDialogueNode } from '../../server/engine/dialogue.js';
import { skylineEntry } from '../../server/engine/skyline.js';
import { describeZone } from '../../server/engine/commands/describe.js';
import { cmdExamine } from '../../server/engine/commands/world.js';
import { escAttr } from '../../server/engine/text.js';
import { lookOfPlayer } from '../../client/shared/player-figure.js';
import { fieldBed } from '../../client/shared/field-recordings.js';
import { registerClimateExemption } from '../../server/engine/environment.js';

const Z_INBETWEEN = 'zone_the_inbetween';
const Z_LATTICE   = 'zone_the_lattice';
const Z_BROADCAST = 'zone_the_broadcast';
const Z_COLLAPSE  = 'zone_the_collapse';
const Z_CLONEVAT  = 'zone_start';
// this player's own copy of an intro room (they're instanced, server/engine/instances.js), or the room itself
const mine = (player, z) => (player?.id && getZone(copyId(z, player.id)) ? copyId(z, player.id) : z);
const PROLOGUE_ZONES = new Set([Z_INBETWEEN, Z_LATTICE, Z_BROADCAST, Z_COLLAPSE]);

const ITEM_HOLOCASTER = 'item_x90_holocaster';

// The Broadcast-room starter kit — the ONLY starting gear (registration hands out
// nothing). It comes in the gear pod's bag (gearbag). Order = reveal order. Names must match the items rows so the take-links
// and the look refresh resolve.
const KIT = [
  { id: 'item_bat',             name: 'aluminum bat',      qty: 1, model: 'bat',     equip: true },
  { id: 'item_leather_helmet',  name: 'leather helmet',    qty: 1, model: 'leatherhelmet', equip: true },
  { id: 'item_credit_chip',     name: 'credit chip',       qty: 1, model: 'chip',    credits: 100 },
  { id: 'item_ration',          name: 'vacuum ration',     qty: 5, model: 'ration' },
  { id: 'canteen',              name: 'canteen',           qty: 1, model: 'canteen' },
  { id: 'item_soylent',         name: 'soylent pouch',     qty: 1, model: 'pouch' },
  { id: 'item_drink_surge',     name: 'can of Thirst Mutilator', qty: 1, model: 'can' },
];

// Flags (player scope, string values via the flag store).
const F_ALIGNED     = 'prologue_aligned';        // brought the terminal up (changing anything is optional)
const F_INTERFACED  = 'prologue_interfaced';     // touched the holosign (first IP + kit)
const F_BROADCAST   = 'prologue_broadcast_open';  // holocaster used → broadcast door open
const F_PLAYED      = 'prologue_broadcast_played';// welcome script has run
const F_COLLAPSE    = 'prologue_collapse_open';   // broadcast finished → collapse door open
const F_ARCH_SPOKE  = 'prologue_architect_spoke'; // the head has spoken at the pipe → its shutter is up
const F_GEAR_READY  = 'prologue_gear_cabinet';    // the Broadcast's gear pod has opened on the Starter Gear bag
const F_LATTICE_GIVEN = 'prologue_lattice_given'; // the lattice's +1s and IP were paid (survives the intro reset)
const F_GEAR_TORN   = 'prologue_gear_torn';      // the bag is torn open and the kit is yours
const F_OUT         = 'prologue_reached_vat';    // came out of the Collapse into the Clone Facility; never reset after

const isSet = async (player, flag) => (await getFlag('player', flag, player)) === 'true';
const raise = (player, flag) => setFlag('player', flag, 'true', player);
const out   = (player, message) => sendToPlayer(player.id, { type: 'output', message });
// a line the attendant says to you, as speech, so the client voices it (one quoted span, as npcSay wants)
const attendantSays = (player, line) => sendToPlayer(player.id, npcSay(getNpc('npc_attendant_inbetween') || 'chrome attendant', line, { to: 'you' }));

// ── One run of the intro ─────────────────────────────────────────────────────
// Every timer in this file belongs to the player's current run. A login in the Inbetween is a restart: it cancels
// every timer the last run left (introReset), so nothing from it can land in the new one. Before this, the timers
// looked the player up by id when they fired, found the NEW session, and the old run's greeting, its release of the
// arrival shot and its fallbacks played over the new run's black cold open.
const INTRO_TIMERS = new Map();   // player id -> Set of timer handles
function introLater(id, fn, ms) {
  let set = INTRO_TIMERS.get(id);
  if (!set) INTRO_TIMERS.set(id, set = new Set());
  const t = setTimeout(() => { set.delete(t); fn(); }, ms);
  set.add(t);
  return t;
}
function introReset(id) {
  for (const t of INTRO_TIMERS.get(id) || []) clearTimeout(t);
  INTRO_TIMERS.delete(id);
  VAT_WAIT.delete(id);   // (its wake was one of those timers)
}

async function grantItem(player, itemId, quantity = 1, owner = player.id, customData = null) {
  await query(
    'INSERT INTO player_inventory (id,player_id,item_id,quantity,condition,custom_data) VALUES ($1,$2,$3,$4,1.0,$5)',
    [randomUUID(), owner, itemId, quantity, customData ? JSON.stringify(customData) : null]
  );
}

// The holosign's gift: a permanent +1 to every attribute, FREE of the XP economy.
// The +1s land on the stat columns (so combat/skills/carry all see them), and
// gifted_stat_points records them so statSpent() refunds their cost — the boost
// touches neither Net nor Total XP. Endurance +1 also lifts the HP cap by 2.
async function grantAllStatsPlusOne(player) {
  // Guard the players-row FK / the regress harness's in-memory player.
  const { rows } = await query('SELECT stat_endurance, hp FROM players WHERE id=$1', [player.id]);
  if (!rows.length) return;
  await query(`UPDATE players SET
      stat_brawn = stat_brawn + 1, stat_reflexes = stat_reflexes + 1,
      stat_endurance = stat_endurance + 1, stat_brains = stat_brains + 1,
      stat_cool = stat_cool + 1, stat_senses = stat_senses + 1,
      gifted_stat_points = COALESCE(gifted_stat_points, 0) + 6
    WHERE id = $1`, [player.id]);
  const newHpMax = maxHpForEndurance((Number(rows[0].stat_endurance) || 0) + 1);
  await query('UPDATE players SET hp_max = $1, hp = LEAST(COALESCE(hp, 0) + 2, $1) WHERE id = $2', [newHpMax, player.id]);
  // Mirror onto the live player so combat/skills read the boost immediately, and
  // push the HP cap change to the HUD.
  for (const s of ['brawn', 'reflexes', 'endurance', 'brains', 'cool', 'senses']) {
    player[`stat_${s}`] = (Number(player[`stat_${s}`]) || 0) + 1;
  }
  player.gifted_stat_points = (Number(player.gifted_stat_points) || 0) + 6;
  player.hp_max = newHpMax;
  player.hp = Math.min((Number(player.hp) || newHpMax) + 2, newHpMax);
  sendToPlayer(player.id, { type: 'player_update', hp: player.hp, hp_max: player.hp_max });
}

// Touching the holosign IS an act of Architect Interface — so the touch itself
// teaches the skill. Grant a deterministic first point of IP (the normal use-path
// award is probabilistic; this one moment is guaranteed), demonstrating live that
// skills climb by use. Guarded by the players-row FK for the regress fake player.
async function grantArchitectInterfaceIp(player) {
  const { rowCount } = await query(
    `INSERT INTO player_skills (player_id, skill_id, ip) VALUES ($1, 'architect_interface', 1)
       ON CONFLICT (player_id, skill_id) DO UPDATE SET ip = player_skills.ip + 1`,
    [player.id]
  ).catch(() => ({ rowCount: 0 }));
  // Direct player_skills write behind ip.js's per-player cache — bust it.
  invalidateSkillCache(player.id);
  return rowCount > 0;
}

// ── The skyline the cold open flies through ──────────────────────────────────
//
// The cinematic's last twenty seconds are a flythrough of COLDWATER — not a
// procedural stand-in for it, the actual city, the same footprints and floor
// counts the flight sim extrudes out of a cockpit windshield. Which means the
// client needs the building tiles, and it needs them before it has any world
// state at all (this is a player's first login; they haven't even got a body
// yet, let alone an aircraft, and `mapWindow` only ships to someone in a seat).
//
// So the manifest rides along on the `intro_cinematic` push. It's built once
// from the already-in-memory zone Maps — no query, no tick, no DB read on a
// login path — and cached forever after, because world geometry doesn't move.
//
// Deliberately NOT the flight sim's cell shape: this is a handful of fields per
// building, not a 73×73 window of terrain, roads and scatter. ~70 buildings,
// a few KB on the wire.
//
// `n` (building name) and `e` (entrance side) were added when the cold open started
// drawing real building SHAPES rather than plain boxes. Both are load-bearing and
// neither is derivable client-side: the name is how a landmark resolves to its own
// model (Halcyon's helical slab rather than the generic office box), and the entrance
// is the frame every model's geometry is laid out in — without it a portico, a loading
// bay or a marquee faces an arbitrary direction. See client/shared/building-shapes.js.
// A row is server/engine/skyline.js's `skylineEntry`, the same row the broadcast's city
// set is built from.
let _skyline = null;
function coldwaterSkyline() {
  if (_skyline) return _skyline;
  const out = [];
  try {
    for (const z of getAllZones()) {
      if (z.map_id !== 'map_world') continue;
      const bt = z.flags?.building_type;
      if (!bt) continue;
      // Coldwater only. The Reach's four buildings sit ~70 tiles south and would
      // otherwise stretch the flythrough over an ocean of nothing. Region is
      // `flags.region_id` per docs/reference/land-taxonomy.md; the grid_y bound
      // is the belt for tiles authored before regions existed.
      const region = z.flags?.region_id;
      if (region && region !== 'region_coldwater') continue;
      if (z.grid_y > 960) continue;
      out.push(skylineEntry(z));
    }
  } catch (e) {
    console.error('[prologue] skyline build failed:', e.message);
  }
  _skyline = out;
  return out;
}

// ── The coastline ────────────────────────────────────────────────────────────
// The cold open traces where land meets water before a single building lands on
// it — the Basin drawn as an outline first, the way a plan is drawn before a
// city is. Sending all 945 water tiles would be silly; sending the BOUNDARY is
// the whole feature and a tenth of the bytes.
//
// A shoreline segment is a tile EDGE shared by a water tile and an authored land
// tile (an unauthored neighbour is the void, not a coast, so it contributes
// nothing). Collinear segments are then merged into runs, which cuts ~309 edges
// down to ~157 runs — about 2 KB. Runs are `[x, y, dir, len]` in tile-CORNER
// coords, `dir` 0 = the run travels +x, 1 = +y.
let _shore = null;
function coldwaterShore() {
  if (_shore) return _shore;
  const runs = [];
  try {
    const terrain = new Map();
    for (const z of getAllZones()) {
      if (z.map_id !== 'map_world') continue;
      terrain.set(`${z.grid_x},${z.grid_y}`, z.flags?.terrain || '');
    }
    const isWater = (x, y) => terrain.get(`${x},${y}`) === 'water';
    const isLand = (x, y) => { const t = terrain.get(`${x},${y}`); return t !== undefined && t !== 'water'; };
    // Two edge sets, keyed by the corner the edge starts at, so a shared edge is
    // recorded once no matter which side we walked in from.
    const horiz = new Set(), vert = new Set();
    for (const key of terrain.keys()) {
      const [x, y] = key.split(',').map(Number);
      if (!isWater(x, y)) continue;
      if (isLand(x, y - 1)) horiz.add(`${x},${y}`);
      if (isLand(x, y + 1)) horiz.add(`${x},${y + 1}`);
      if (isLand(x - 1, y)) vert.add(`${x},${y}`);
      if (isLand(x + 1, y)) vert.add(`${x + 1},${y}`);
    }
    for (const [set, dir] of [[horiz, 0], [vert, 1]]) {
      const used = new Set();
      for (const key of [...set].sort()) {
        if (used.has(key)) continue;
        const [x, y] = key.split(',').map(Number);
        let n = 0, k = key;
        while (set.has(k) && !used.has(k)) { used.add(k); n++; k = dir ? `${x},${y + n}` : `${x + n},${y}`; }
        runs.push([x, y, dir, n]);
      }
    }
  } catch (e) {
    console.error('[prologue] shore build failed:', e.message);
  }
  _shore = runs;
  return runs;
}

// ── The prologue's sound kit ─────────────────────────────────────────────────
// Inline synth defs, sent as ordinary `audio_sfx` pushes (same wire shape and the
// same client generator the clone-vat sequence uses in plugins/audio). They live
// here rather than in the audio plugin because nothing else in the game will ever
// play them — the prologue runs exactly once per soul.
const SFX = {
  // The lattice answering a hand pushed into it: a rising swell that resolves to a chord.
  latticeTouch: {
    id: 'sfx_prologue_lattice', name: 'sfx_prologue_lattice', category: 'sfx', priority: 9,
    config: { duration: 2.4, layers: [
      { waveform: 'sine', freq: 55, pitchBend: { to: 110, time: 1.8 }, adsr: { a: 0.25, d: 0.5, s: 0.6, r: 0.9 }, gain: 0.35 },
      { waveform: 'triangle', freq: 330, adsr: { a: 0.4, d: 0.4, s: 0.5, r: 1.2 }, gain: 0.22 },
      { noiseMix: 0.7, filter: { type: 'bandpass', freq: 2600, q: 1.4 }, adsr: { a: 0.3, d: 0.7, s: 0.3, r: 1.0 }, gain: 0.14 },
    ] },
  },
  // The gift landing: a clean high chime, the "you have been given something" note.
  grant: {
    id: 'sfx_prologue_grant', name: 'sfx_prologue_grant', category: 'sfx', priority: 9,
    config: { duration: 1.4, layers: [
      { waveform: 'triangle', freq: 659.25, adsr: { a: 0.002, d: 0.12, s: 0.5, r: 1.1 }, gain: 0.5 },
      { waveform: 'sine', freq: 987.77, adsr: { a: 0.001, d: 0.09, s: 0.3, r: 1.2 }, gain: 0.28 },
      { waveform: 'sine', freq: 1318.5, adsr: { a: 0.001, d: 0.06, s: 0.15, r: 1.3 }, gain: 0.12 },
    ] },
  },
  // The X-90's stud going down: a tight mechanical click with a hollow tail.
  casterClick: {
    id: 'sfx_prologue_click', name: 'sfx_prologue_click', category: 'sfx', priority: 9,
    config: { duration: 0.35, layers: [
      { noiseMix: 1, filter: { type: 'highpass', freq: 2400, q: 1 }, adsr: { a: 0.001, d: 0.03, s: 0, r: 0.04 }, gain: 0.7 },
      { waveform: 'square', freq: 180, adsr: { a: 0.001, d: 0.05, s: 0, r: 0.18 }, gain: 0.25 },
    ] },
  },
  // The seam splitting: a sub-heavy tear that pitches DOWN as the wedge comes apart.
  casterSplit: {
    id: 'sfx_prologue_split', name: 'sfx_prologue_split', category: 'sfx', priority: 10,
    config: { duration: 1.8, layers: [
      { waveform: 'sawtooth', freq: 240, pitchBend: { to: 38, time: 1.5 }, filter: { type: 'lowpass', freq: 1600, q: 2 }, adsr: { a: 0.01, d: 0.4, s: 0.5, r: 0.8 }, gain: 0.45 },
      { noiseMix: 1, filter: { type: 'bandpass', freq: 3200, q: 0.8 }, adsr: { a: 0.005, d: 0.5, s: 0.3, r: 0.9 }, gain: 0.35 },
      { waveform: 'sine', freq: 33, adsr: { a: 0.02, d: 0.6, s: 0.6, r: 1.0 }, gain: 0.4 },
    ] },
  },
  // The gear pod's beam cutting the Broadcast's door out of the wall (client gear-pod.js drawCarve, 4.2 s): a thin
  // buzzing whine with spitting sparks over it, and a thud as the cut piece goes.
  laserCut: {
    id: 'sfx_prologue_lasercut', name: 'sfx_prologue_lasercut', category: 'sfx', priority: 10,
    config: { duration: 4.6, layers: [
      { waveform: 'sawtooth', freq: 1240, pitchBend: { to: 1180, time: 4.2 }, filter: { type: 'bandpass', freq: 2600, q: 3 }, tremolo: { rate: 31, depth: 0.35 }, adsr: { a: 0.05, d: 0.2, s: 0.8, r: 0.25 }, gain: 0.16 },
      { noiseMix: 1, filter: { type: 'highpass', freq: 4200, q: 0.7 }, tremolo: { rate: 17, depth: 0.8 }, adsr: { a: 0.05, d: 0.3, s: 0.6, r: 0.3 }, gain: 0.14 },
      { waveform: 'sine', freq: 62, adsr: { a: 0.3, d: 0.4, s: 0.6, r: 0.4 }, gain: 0.18 },
    ] },
  },
  // Light unspooling northward and knitting into a doorway: a long shimmering rise.
  doorway: {
    id: 'sfx_prologue_doorway', name: 'sfx_prologue_doorway', category: 'sfx', priority: 10,
    config: { duration: 3.2, layers: [
      { waveform: 'sine', freq: 90, pitchBend: { to: 360, time: 2.6 }, adsr: { a: 0.5, d: 0.6, s: 0.7, r: 1.4 }, gain: 0.3 },
      { noiseMix: 0.9, filter: { type: 'bandpass', freq: 1400, q: 0.6 }, tremolo: { rate: 9, depth: 0.5 }, adsr: { a: 0.6, d: 0.8, s: 0.5, r: 1.6 }, gain: 0.2 },
      { waveform: 'triangle', freq: 880, adsr: { a: 1.2, d: 0.5, s: 0.4, r: 1.5 }, gain: 0.16 },
    ] },
  },
  // ── The Architect's address ────────────────────────────────────────────────
  // The welcome ran in SILENCE until now, which made the one moment the game's
  // author-figure speaks to you directly the quietest in the prologue. These four
  // are deliberately the lowest-pitched things in the game: the bed sits at A0,
  // an octave under the vat swell, because the Architect should be felt in the
  // chest before it is understood in the ear. Nothing here is bright — no chime,
  // no shimmer, no high partial above 1.4k. It is a large machine talking.

  // The wall becoming a screen: a sub swell that arrives before the light does.
  screenWake: {
    id: 'sfx_prologue_screen_wake', name: 'sfx_prologue_screen_wake', category: 'sfx', priority: 10,
    config: { duration: 2.8, layers: [
      { waveform: 'sine', freq: 18, pitchBend: { to: 34, time: 2.2 }, adsr: { a: 0.6, d: 0.8, s: 0.7, r: 1.2 }, gain: 0.6 },
      { waveform: 'sawtooth', freq: 32, pitchBend: { to: 55, time: 2.0 }, filter: { type: 'lowpass', freq: 420, q: 1.4 }, adsr: { a: 0.5, d: 0.9, s: 0.5, r: 1.1 }, gain: 0.3 },
      // The only voice above the sub: glass taking a charge, kept quiet and dull.
      { noiseMix: 1, filter: { type: 'bandpass', freq: 1200, q: 0.9 }, adsr: { a: 0.35, d: 0.7, s: 0.25, r: 0.9 }, gain: 0.1 },
    ] },
  },
  // The room tone that holds under the whole address. A LOOP, so it can be swelled
  // line by line — the address gets heavier as it goes rather than opening at full
  // weight, which is what makes the last line land.
  voiceBed: {
    id: 'sfx_prologue_architect_bed', name: 'sfx_prologue_architect_bed', category: 'ambient', priority: 8,
    config: { gain: 1, layers: [
      { waveform: 'sine', freq: 27.5, adsr: { a: 2.5, d: 1.0, s: 1, r: 2.5 }, gain: 0.5 },
      { waveform: 'sawtooth', freq: 36.71, filter: { type: 'lowpass', freq: 140, q: 0.8 }, adsr: { a: 3.0, d: 1.0, s: 1, r: 2.5 }, gain: 0.34 },
      // Slow breath rather than a steady tone — a room that is doing something.
      { noiseMix: 1, filter: { type: 'lowpass', freq: 220, q: 0.7 }, tremolo: { rate: 0.09, depth: 0.4 }, adsr: { a: 4.0, d: 1.0, s: 1, r: 3.0 }, gain: 0.22 },
    ] },
  },
  // One per spoken line: the weight behind a sentence, not a word-sync. Sub thump
  // with a dead-dull noise brush and no attack transient — it should read as the
  // room pressing rather than as a drum.
  voiceLine: {
    id: 'sfx_prologue_architect_line', name: 'sfx_prologue_architect_line', category: 'sfx', priority: 9,
    config: { duration: 1.8, layers: [
      { waveform: 'sine', freq: 30, adsr: { a: 0.04, d: 0.5, s: 0.35, r: 1.0 }, gain: 0.55 },
      { waveform: 'triangle', freq: 45, adsr: { a: 0.06, d: 0.4, s: 0.25, r: 0.9 }, gain: 0.24 },
      { noiseMix: 1, filter: { type: 'lowpass', freq: 300, q: 1.2 }, adsr: { a: 0.02, d: 0.3, s: 0.1, r: 0.6 }, gain: 0.18 },
    ] },
  },
  // The screen taking the wall with it: everything pitches DOWN and keeps going
  // after the text has stopped, so the dark it leaves is louder than the light was.
  screenDeath: {
    id: 'sfx_prologue_screen_death', name: 'sfx_prologue_screen_death', category: 'sfx', priority: 10,
    config: { duration: 3.6, layers: [
      { waveform: 'sawtooth', freq: 140, pitchBend: { to: 19, time: 2.4 }, filter: { type: 'lowpass', freq: 900, q: 1.6 }, adsr: { a: 0.02, d: 0.6, s: 0.5, r: 1.4 }, gain: 0.42 },
      { waveform: 'sine', freq: 44, pitchBend: { to: 21, time: 2.8 }, adsr: { a: 0.05, d: 0.8, s: 0.6, r: 1.8 }, gain: 0.6 },
      { noiseMix: 1, filter: { type: 'lowpass', freq: 400, q: 0.8 }, adsr: { a: 0.01, d: 0.9, s: 0.2, r: 1.2 }, gain: 0.22 },
    ] },
  },
  // A word landing on the TV: the giant step in small, so the footfalls later read as the same thing come closer.
  wordThump: {
    id: 'sfx_prologue_word_thump', name: 'sfx_prologue_word_thump', category: 'sfx', priority: 9,
    config: { duration: 0.9, layers: [
      { waveform: 'sine', freq: 70, pitchBend: { to: 32, time: 0.25 }, adsr: { a: 0.002, d: 0.22, s: 0.1, r: 0.5 }, gain: 0.7 },
      { waveform: 'triangle', freq: 150, pitchBend: { to: 84, time: 0.12 }, adsr: { a: 0.002, d: 0.12, s: 0, r: 0.18 }, gain: 0.4 },
      { noiseMix: 1, filter: { type: 'lowpass', freq: 240, q: 0.7 }, adsr: { a: 0.002, d: 0.15, s: 0, r: 0.35 }, gain: 0.35 },
      { noiseMix: 1, filter: { type: 'bandpass', freq: 1800, q: 0.9 }, adsr: { a: 0.001, d: 0.04, s: 0, r: 0.1 }, gain: 0.1 },
    ] },
  },
  // DON'T PANIC's air raid siren: a LOOP, ridden down as the head arrives. A real tornado siren on its
  // monthly test (CC0, field recordings), with the old synth wail as the fallback if the bed is missing.
  raidSiren: {
    id: 'sfx_prologue_raid_siren', name: 'sfx_prologue_raid_siren', category: 'ambient', priority: 9,
    config: { gain: 1, layers: fieldBed('tornado_siren', -26, { adsr: { a: 1.2, d: 0, s: 1, r: 2 } }) ? [fieldBed('tornado_siren', -26, { adsr: { a: 1.2, d: 0, s: 1, r: 2 } })] : [
      { waveform: 'sawtooth', freq: 440, vibrato: { rate: 0.125, depth: 900 }, filter: { type: 'lowpass', freq: 1800, q: 1.2 }, adsr: { a: 1.6, d: 0.5, s: 1, r: 2.0 }, gain: 0.22 },
      { waveform: 'square', freq: 442, vibrato: { rate: 0.125, depth: 900 }, filter: { type: 'bandpass', freq: 900, q: 1.5 }, adsr: { a: 1.8, d: 0.5, s: 1, r: 2.0 }, gain: 0.12 },
      { waveform: 'sine', freq: 220, vibrato: { rate: 0.125, depth: 900 }, adsr: { a: 1.6, d: 0.5, s: 1, r: 2.0 }, gain: 0.18 },
    ] },
  },
  // A footfall of something the size of a building, coming into the room: a thump you feel more than hear.
  giantStep: {
    id: 'sfx_prologue_giant_step', name: 'sfx_prologue_giant_step', category: 'sfx', priority: 10,
    config: { duration: 2.2, layers: [
      { waveform: 'sine', freq: 62, pitchBend: { to: 24, time: 0.5 }, adsr: { a: 0.003, d: 0.5, s: 0.25, r: 1.4 }, gain: 0.95 },
      { noiseMix: 1, filter: { type: 'lowpass', freq: 220, q: 0.7 }, adsr: { a: 0.002, d: 0.35, s: 0.1, r: 1.2 }, gain: 0.6 },
      { noiseMix: 1, filter: { type: 'bandpass', freq: 1800, q: 0.9 }, adsr: { a: 0.001, d: 0.08, s: 0, r: 0.2 }, gain: 0.18 },
      // the body: a boot on boards, low enough to be heavy and high enough that small speakers play it
      { waveform: 'triangle', freq: 140, pitchBend: { to: 78, time: 0.25 }, adsr: { a: 0.002, d: 0.22, s: 0.05, r: 0.35 }, gain: 0.55 },
      { noiseMix: 1, filter: { type: 'bandpass', freq: 160, q: 1.4 }, adsr: { a: 0.002, d: 0.18, s: 0, r: 0.25 }, gain: 0.4 },
      // the room shaken: loose things rattling a moment after the hit and dying away
      { noiseMix: 1, filter: { type: 'bandpass', freq: 3200, q: 4 }, adsr: { a: 0.06, d: 0.5, s: 0.08, r: 0.6 }, gain: 0.12, delay: 0.05 },
      { waveform: 'square', freq: 23, adsr: { a: 0.06, d: 0.45, s: 0.05, r: 0.5 }, gain: 0.05, filter: { type: 'bandpass', freq: 900, q: 2 }, delay: 0.05 },
    ] },
  },
};

const playSfx = (player, def, gain = 1) =>
  sendToPlayer(player.id, { type: 'audio_sfx', def, gain });

// Loops, for the one sequence that needs a bed under it rather than a cue on top.
// Same fire-and-forget shape as playSfx — the client owns the voice from here.
const startLoop = (player, def) =>
  sendToPlayer(player.id, { type: 'audio_ambience', def });
const rideLoop = (player, id, gain, ramp = 1.2) =>
  sendToPlayer(player.id, { type: 'audio_loop_gain', id, gain, ramp });
const stopLoop = (player, id) =>
  sendToPlayer(player.id, { type: 'audio_stop', scope: 'ambience', id });

// Run a [{ at, def, gain }] cue sheet on the player's own timers. Deliberately a
// plain setTimeout ladder (same shape as playBroadcast below and the clone-vat
// sequence): a handful of one-shots per soul, no tick, no scheduler row.
function playSoundscript(player, cues) {
  for (const { at, def, gain } of cues) introLater(player.id, () => playSfx(player, def, gain), at);
}

// ── Beacons: whatever the prologue currently wants you to touch, shimmers ─────
// The prologue's one job is that a brand-new player is never stuck wondering what
// to do next. Prose scrolls away; a beacon doesn't.
//
// ONE THING AT A TIME. A beacon is a highlight, not a strobe: light the single
// object this step is steering you toward and nothing else, and put it out the
// moment that step is done. Two shimmering things at once is worse than none —
// it stops reading as "this one" and starts reading as decoration. So the
// attendant shimmers until you talk to him and not a second longer; the terminal
// doesn't shimmer until he's actually told you what it's for (the "How will
// others see me?" line, via the PROLOGUE_BEACON action on that dialogue node);
// and it goes dark the instant you've used it.
//
// The live set is tracked in memory on the player (a UI hint, never persisted)
// so switching steps can turn the previous step's beacons off without knowing
// what they were.
const B_ATTENDANT = ['talk', 'chrome attendant'];
const B_TERMINAL  = ['examine', 'MORPHEX 9000 BioSculpt terminal'];
const B_HOLOSIGN  = ['use', 'uplift amplifier'];
const B_CHAIR     = ['examine', 'metal chair'];
const B_NORTH     = ['go', 'north'];
const B_PIPE      = ['use', 'pipe mouth'];

function setBeacons(player, list, step) {
  if (!player?.id) return;
  const next = list || [];
  const key = ([a, t]) => `${a}|${t}`;
  const prev = player._prologueBeacons || [];
  const keep = new Set(next.map(key));
  for (const b of prev) if (!keep.has(key(b))) beaconOff(player.id, b[0], b[1]);
  for (const b of next) beaconOn(player.id, b[0], b[1]);
  player._prologueBeacons = next;
  const s = step === undefined ? stepOfBeacon(next[0]) : step;
  armNudge(player, s);
  armRemark(player, s);
}

// -- The nudge: what the room says when nobody does anything -----------------
// A beacon shimmers whether or not you have noticed it, and a brand-new player who
// has frozen has usually frozen because nothing on screen has changed in a while.
// So the corridor speaks up: three escalating lines per step, on a ladder of
// silences, and then it stops. Three, not forever - a room that goes on talking
// stops being a hint and becomes a nag.
//
// This rides setBeacons, which is already the one funnel for "the thing to do
// next", so a step gets its prods the moment it lights its beacon. The two steps
// with nothing to shimmer at (the holocaster already in your own pack, the exit
// out of the vat) pass their step name explicitly.
//
// Timer, not tick: a handful of one-shots per soul, the same shape as every other
// sequence in this file. Keyed off the player id in a module Map so a logout can
// clear timers held by a player object nobody has a reference to any more.
const NUDGE_DELAYS = [70000, 100000, 150000];
const NUDGE_TIMERS = new Map();   // playerId -> { step, line, timer }

const STEP_OF_BEACON = {
  'talk|chrome attendant': 'attendant',
  'examine|MORPHEX 9000 BioSculpt terminal': 'terminal',
  'use|uplift amplifier': 'holosign',
  'examine|metal chair': 'chair',
  'go|north': 'north',
};
function stepOfBeacon(b) {
  if (!b) return null;
  if (b[0] === 'take' || (b[0] === 'use' && b[1] === GEAR_CABINET)) return 'kit';   // the starter gear cabinet
  return STEP_OF_BEACON[`${b[0]}|${b[1]}`] || null;
}

const NUDGES = {
  // The room's prods; the attendant's own, sooner and ruder, are REMARKS below.
  attendant: [
    `The corridor hums to itself. Nothing in it is going to happen without you.`,
    `The shimmer on the attendant hasn't gone anywhere. It's the only thing in here asking for attention.`,
    `You could talk to the attendant. That's what it's standing there for.`,
  ],
  terminal: [
    `The terminal's cursor blinks. And blinks. It can keep this up considerably longer than you can.`,
    `MORPHEX 9000: STANDING BY. MORPHEX 9000: STILL STANDING BY. MORPHEX 9000: THIS IS FINE.`,
    `The terminal's screen brightens a notch, in case the trouble was that you couldn't see it.`,
  ],
  holosign: [
    `The amplifier's sign brightens hopefully, then dims again, in the manner of an advert that has been ignored before.`,
    `UPLIFT, the sign says again, slower, on the theory that the first speed was the problem.`,
    `The amplifier's sign turns to face you wherever you stand. It has given up on being subtle.`,
  ],
  holocaster: [
    `The X-90 gives a small expectant click somewhere in your gear. Machines do that when they want using.`,
    `The holocaster is warm against you. It's a device for making doors, and there's a distinct shortage of doors.`,
    `Nothing here changes until you use the thing they just handed you. The room is prepared to demonstrate that for as long as it takes.`,
  ],
  chair: [
    `The chair sits there being a chair, aggressively. The entire room is one very large hint.`,
    `You could go on standing. Nobody ever has.`,
    `The chair hasn't moved. In its defence, it's a chair.`,
  ],
  north: [
    `North is still north. It hasn't gone anywhere, and neither have you.`,
    `The dark ahead does what dark does while it waits for you to walk into it, which is nothing, loudly.`,
    `There's one way out of here. There has only ever been one way out of here.`,
  ],
  kit: [
    `The pod by the set is open. The bag in it says STARTER GEAR, in case that was unclear.`,
    `The bag isn't going to open itself, and it would be a great deal worse if it did.`,
    `Open it or leave it, then go north. The between doesn't do refunds.`,
  ],
};

function clearNudge(playerId) {
  const st = NUDGE_TIMERS.get(playerId);
  if (st?.timer) clearTimeout(st.timer);
  NUDGE_TIMERS.delete(playerId);
}

// Arm (or re-arm) the ladder for a step. A new step starts at line 0; the same
// step re-lit by a bounced move gate keeps its place, so a player who has already
// been told twice is not told the first thing all over again.
function armNudge(player, step) {
  if (!player?.id) return;
  const prev = NUDGE_TIMERS.get(player.id);
  if (prev?.timer) clearTimeout(prev.timer);
  if (!step || !NUDGES[step]) { NUDGE_TIMERS.delete(player.id); return; }
  const line = prev?.step === step ? prev.line : 0;
  NUDGE_TIMERS.set(player.id, { step, line, timer: null });
  scheduleNudge(player);
}

function scheduleNudge(player) {
  const st = NUDGE_TIMERS.get(player.id);
  if (!st) return;
  if (st.line >= NUDGES[st.step].length) { clearNudge(player.id); return; }
  const step = st.step;
  st.timer = introLater(player.id, () => {
    const cur = NUDGE_TIMERS.get(player.id);
    if (!cur || cur.step !== step) return;
    // Still here, still stuck? The live player object is the check: a dead session,
    // or a player the corridor no longer owns, gets nothing.
    const live = getLivePlayer(player.id);
    if (!live || !PROLOGUE_ZONES.has(templateOf(live.current_zone))) { clearNudge(player.id); return; }
    out(live, `<span class="ambient">${NUDGES[cur.step][cur.line]}</span>`);
    cur.line += 1;
    scheduleNudge(live);
  }, NUDGE_DELAYS[Math.min(st.line, NUDGE_DELAYS.length - 1)]);
}

// Any real command resets the silence. The line pointer deliberately does NOT
// reset: the prods escalate across the whole step, they just never land on
// somebody who is busy typing. Silent commands are the client's own auto-sends
// and are not the player doing anything.
on('player.command', ({ player, silent }) => {
  if (silent || !player?.id) return;
  const st = NUDGE_TIMERS.get(player.id);
  if (!st) return;
  if (st.timer) clearTimeout(st.timer);
  scheduleNudge(player);
});

on('player.logout', ({ id }) => { GEAR_SHOW.delete(id); clearNudge(id); clearRemark(id); LINGER_SAID.delete(id); });

// -- The attendant gets impatient ------------------------------------------------
// He's in every room of the corridor, so while a step stands undone he says something about it: helpful the first
// couple of times, then less so. One line about every 45 s of silence, each with what his eyes do as he says it
// (`attendant_fx` -> freelook-view.js attFx -> gl/room-people.js stalkBones): `look` (every eye pushes out at you),
// `pop` (the eyes spring out one by one), `droop` (they sag), `roll` (they roll round and up), `snub` (they look
// anywhere but at you). Rides setBeacons like the room's nudges, and any typed command restarts the silence.
const REMARK_DELAYS = [45000, 45000, 50000, 55000, 60000, 75000];
const REMARK_TIMERS = new Map();   // playerId -> { step, line, timer }
const REMARKS = {
  attendant: [
    [`"Over here! Just say something to me. Anything, really!"`, 'look'],
    [`"You can talk to me! That's mostly what I'm for!"`, 'look'],
    [`"I'll wait! I'm very good at waiting. I've had practice!"`, 'droop'],
    [`"Still here. Still chrome. Still twelve eyes and no conversation."`, 'roll'],
    [`"I've started counting your blinks. You're on a hundred and four!"`, 'pop'],
    [`"Fine! I'll talk to myself. Hello, me! Lovely to see you!"`, 'snub'],
  ],
  terminal: [
    [`"The terminal's just there! Use it and tell it what you look like."`, 'look'],
    [`"It doesn't bite! Walk up and use it!"`, 'look'],
    [`"Some people take a while over their face. I understand. It's a big decision."`, 'droop'],
    [`"It's a body, not a mortgage! Pick one!"`, 'roll'],
    [`"The terminal has asked me to tell you it's lonely. I'm not passing that on."`, 'pop'],
    [`"I'm going to look at the wall for a bit. Let me know when you've got a face."`, 'snub'],
  ],
  holosign: [
    [`"Read the sign! It's the glowing thing. You can't miss it, though you're having a go."`, 'look'],
    [`"Once you've read it, put your hand on the print!"`, 'look'],
    [`"It's the only thing in here. I can't make it easier without carrying you."`, 'droop'],
    [`"I've seen people faster at this. I've seen furniture faster at this!"`, 'roll'],
    [`"Every eye I've got is on you and not one of them knows what you're doing."`, 'pop'],
    [`"I'll be over here, admiring the nothing."`, 'snub'],
  ],
  holocaster: [
    [`"That's an X-90 in your hand! Fire it at the disc and hold it there! It makes doors!"`, 'look'],
    [`"Point it at the disc! The round glowing thing! And hold it down!"`, 'look'],
    [`"You'll need a door to leave. That thing makes doors. I'm just joining dots."`, 'look'],
    [`"It's warm because it wants using. Not a metaphor."`, 'droop'],
    [`"I could stand here all day! I literally could! I've no legs to get tired."`, 'roll'],
    [`"There's no door, there's a door machine, and there's you. Two of those are ready."`, 'pop'],
    [`"Take your time! Eternity's sort of my department."`, 'snub'],
  ],
  chair: [
    [`"Sit in the chair! That's the whole thing!"`, 'look'],
    [`"Just sit down! It's a good chair!"`, 'look'],
    [`"Most people get chairs on the first go. No pressure."`, 'droop'],
    [`"I've explained chairs to a lot of people. You're making it feel new."`, 'roll'],
    [`"It's got four legs and a seat. You've got a seat. Bring them together!"`, 'pop'],
    [`"I'm not watching. I'm absolutely not watching. Sit when you're ready."`, 'snub'],
  ],
  north: [
    [`"North's that way! Off you go!"`, 'look'],
    [`"You're done here! North!"`, 'look'],
    [`"I'm not going to miss you if that's the worry."`, 'droop'],
    [`"Are you waiting for me to hold the door? There's no door. There's north."`, 'roll'],
    [`"I'd push you, but I'm told that's frowned on."`, 'pop'],
    [`"Right. I'll just look at something else until you've gone."`, 'snub'],
  ],
  kit: [
    [`"That's your gear in the pod. Open the bag, it's yours."`, 'look'],
    [`"Open the bag, then head north."`, 'look'],
    [`"Nobody else is going to take it. There's nobody else."`, 'droop'],
    [`"It's a free bat. In my experience people jump at a free bat."`, 'roll'],
    [`"I'm not tidying it up after you. I don't have hands for tidying. I have eyes."`, 'pop'],
    [`"Leave it, then. I'll keep it. I'll name it something."`, 'snub'],
  ],
};

function clearRemark(playerId) {
  const st = REMARK_TIMERS.get(playerId);
  if (st?.timer) clearTimeout(st.timer);
  REMARK_TIMERS.delete(playerId);
}
// He's patient about these: with the X-90 in your hand, or the chair in front of you, you get a moment, as long as you
// want, and no nagging (his one line of instruction for each is said where the step starts, not here)
const PATIENT_STEPS = new Set(['holocaster', 'chair']);
// the BioSculpt terminal is open on you: you're choosing, and he says nothing until you've put it down
const choosing = (p) => !!(p?._terminalOpenAt && Date.now() - p._terminalOpenAt < 30 * 60000);
function armRemark(player, step) {
  if (!player?.id) return;
  const prev = REMARK_TIMERS.get(player.id);
  if (prev?.timer) clearTimeout(prev.timer);
  if (!step || !REMARKS[step] || PATIENT_STEPS.has(step)) { REMARK_TIMERS.delete(player.id); return; }
  REMARK_TIMERS.set(player.id, { step, line: prev?.step === step ? prev.line : 0, timer: null });
  scheduleRemark(player);
}
function scheduleRemark(player) {
  const st = REMARK_TIMERS.get(player.id);
  if (!st) return;
  const lines = REMARKS[st.step];
  if (st.line >= lines.length) { clearRemark(player.id); return; }
  const step = st.step;
  st.timer = introLater(player.id, () => {
    const cur = REMARK_TIMERS.get(player.id);
    if (!cur || cur.step !== step) return;
    const live = getLivePlayer(player.id);
    if (!live || !PROLOGUE_ZONES.has(templateOf(live.current_zone))) { clearRemark(player.id); return; }
    // on the visual rung he's still printing himself in until his greeting (attendantGreet, about 56 s): say nothing
    // till then, and try again a delay later
    if (templateOf(live.current_zone) === Z_INBETWEEN && !live._prologueGreeted && !textMinigamesSync(live)) { scheduleRemark(live); return; }
    // nor while you're choosing at the terminal
    if (choosing(live)) { scheduleRemark(live); return; }
    // nor in a room he hasn't appeared in yet (escortTalk)
    if (!escortAppears(live, live.current_zone)) { scheduleRemark(live); return; }
    const [line, fx] = lines[cur.line];
    sendToPlayer(live.id, { type: 'attendant_fx', kind: fx });
    attendantSays(live, line);
    cur.line += 1;
    scheduleRemark(live);
  }, REMARK_DELAYS[Math.min(st.line, REMARK_DELAYS.length - 1)]);
}
on('player.command', ({ player, silent }) => {
  if (silent || !player?.id) return;
  const st = REMARK_TIMERS.get(player.id);
  if (!st) return;
  if (st.timer) clearTimeout(st.timer);
  scheduleRemark(player);
});

// -- Standing about ----------------------------------------------------------------
// The client (freelook-view.js owAttLinger) turns him to face you when you've stood in one part of a room a while,
// and then asks for a word on it: `attendantlinger <part>`, where the part is the nearest piece's form, or `far`,
// `close` or `spot`. One remark per part per room, and not more often than every 20 s.
const LINGER_SAID = new Map();   // playerId -> { keys: Set, at }
const LINGER_LINES = {
  morphex:    [`"It works better if you use it. Just a tip."`, 'look'],
  podium:     [`"It works better if you use it. Just a tip."`, 'look'],
  holosign:   [`"Closer's fine. Hand on the print, even."`, 'look'],
  chair:      [`"You're near enough to sit down. Very near. Basically there."`, 'roll'],
  pipe_mouth: [`"Yes, that's the pipe. Yes, you go in it."`, 'pop'],
  far:        [`"You can come back, you know. I don't bite. I've nothing to bite with."`, 'droop'],
  close:      [`"Hello. You're quite close. That's fine. That's fine."`, 'pop'],
  spot:       [`"Nice spot. Anything particular about it, or are you just standing?"`, 'look'],
  thing:      [`"That's not the important bit, but I admire the thoroughness."`, 'roll'],
};
async function cmdAttendantLinger(args, _raw, player) {
  const live = getLivePlayer(player.id) || player;
  if (!PROLOGUE_ZONES.has(templateOf(live.current_zone))) return null;
  // doing what the room asks is no cue for a remark on where you are: sat down (he says well done once, from
  // posture.changed, then nothing), the Broadcast's set on, the Architect talking, or stood at the very thing he's
  // been nudging you towards
  if (live.posture === 'sitting' || live._prologueBroadcastAt || archSpeaking.has(live.id) || choosing(live)) return null;
  // nor while a step stands undone: the player's following the task list, and a remark on where they've
  // stopped reads as nagging on top of his own nudges about that step
  if (REMARK_TIMERS.get(live.id)?.step) return null;
  // in the Inbetween he says nothing about where you're standing until he's finished greeting you
  if (templateOf(live.current_zone) === Z_INBETWEEN && (!live._prologueGreeted || Date.now() - live._prologueGreeted < GREET_DONE_MS)) return null;
  const part = String(args?.[0] || 'spot').toLowerCase().replace(/[^a-z_]/g, '');
  const known = LINGER_LINES[part] ? part : 'thing';
  const said = LINGER_SAID.get(live.id) || { keys: new Set(), at: 0 };
  const key = `${templateOf(live.current_zone)}|${part}`;
  if (said.keys.has(key) || Date.now() - said.at < 20000) return null;
  said.keys.add(key); said.at = Date.now(); LINGER_SAID.set(live.id, said);
  const [line, fx] = LINGER_LINES[known];
  sendToPlayer(live.id, { type: 'attendant_fx', kind: fx });
  attendantSays(live, line);
  return null;
}

// The dialogue seam. The attendant's tree drives the first two beacons itself:
// `root` (landed on the moment you talk to him) puts HIS shimmer out, and the
// "How will others see me?" node lights the terminal — so the terminal starts
// glowing exactly when the fiction has explained what it's for, not before.
// Authored flat on the node (`{"action":"PROLOGUE_BEACON","at":"terminal"}`),
// which is the shape the VINE dialogue editor writes.
const BEACON_TARGETS = { terminal: [B_TERMINAL], attendant: [B_ATTENDANT], north: [B_NORTH], none: [] };
registerAction({
  type: 'PROLOGUE_BEACON',
  handler: async ({ actor, params }) => {
    const at = String(params?.at || params?.target || 'none').toLowerCase();
    const list = BEACON_TARGETS[at];
    if (!list) return { type: 'error', message: `PROLOGUE_BEACON: unknown target "${at}"` };
    // Never re-light something the player is already past — a replayed dialogue
    // shouldn't put the terminal back on for someone who used it an hour ago.
    if (at === 'terminal' && await isSet(actor, F_ALIGNED)) return { type: 'ok' };
    setBeacons(actor, list);
    return { type: 'ok' };
  },
});

// ── Move gates: the three narrative doors ────────────────────────────────────
// Pure checks; a blocked move returns its in-fiction refusal. Non-prologue moves
// short-circuit before any DB read.
async function prologueMoveGate({ player, to }) {
  if (!to || (!PROLOGUE_ZONES.has(templateOf(to.id)) && templateOf(player.current_zone) !== Z_COLLAPSE)) return undefined;

  // Each refusal re-lights the beacon for the thing that would unblock it — a
  // player who walked into the wall gets the answer pointed at, not just denied.
  if (templateOf(to.id) === Z_LATTICE && !(await isSet(player, F_ALIGNED))) {
    setBeacons(player, [B_TERMINAL]);
    attendantSays(player, `"First, be certain of your shape! Use the terminal and tell it what you are!"`);
    return { block: true, message: `The way north won't open. The attendant doesn't move. <span class="hint">(try: ${teachVerb('use', 'use', 'MORPHEX 9000 BioSculpt terminal')}, or click the shimmering terminal)</span>` };
  }
  // From the Collapse you came through that door, so the way back to the chair is always there.
  if (templateOf(to.id) === Z_BROADCAST && templateOf(player.current_zone) !== Z_COLLAPSE && !(await isSet(player, F_BROADCAST))) {
    return { block: true, message: `There's no door here yet. Only lattice, waiting for you to make one. <span class="hint">(the X-90 is in your pack: ${teachVerb('use', 'use', 'X-90 Sequence Holocaster')}, or type <b>i</b> to see what you're holding)</span>` };
  }
  // THE PIPE'S SHUTTER: shut until the Architect has said its piece (architectSpeaks). Walking at it starts the
  // speech if nothing has, so a reconnect mid-speech can't leave the way shut for good.
  if (templateOf(player.current_zone) === Z_COLLAPSE && templateOf(to.id) !== Z_BROADCAST && !(await isSet(player, F_ARCH_SPOKE))) {
    architectSpeaks(player);
    return { block: true, message: `The shutter over the pipe is down. Something above you hasn't finished.` };
  }
  if (templateOf(to.id) === Z_COLLAPSE && !(await isSet(player, F_COLLAPSE))) {
    if (!(await isSet(player, F_PLAYED))) setBeacons(player, [B_CHAIR]);
    if (await isSet(player, F_GEAR_READY)) {
      setBeacons(player, [['use', GEAR_CABINET]]);
      return { block: true, message: `The door north is shut. Your gear is still in the pod. <span class="hint">(try: ${teachVerb('use', 'use', GEAR_CABINET)})</span>` };
    }
    return { block: true, message: (await isSet(player, F_PLAYED))
      ? `Not yet. The broadcast hasn't finished with you.`
      : `You can't leave. The chair is the only way onward, and it's still waiting. <span class="hint">(try: ${teachVerb('sit', 'sit', 'metal chair')})</span>` };
  }
  return undefined;
}
registerMoveGate(prologueMoveGate, 'prologue');

// (The void's "there is no light, but you can see" is now an engine property:
// each prologue zone carries flags.always_lit, honored in getZoneVisibility.)

// ── Specialized `use` handlers (self-gating; return undefined to fall through) ─
// Match the holosign — including a bare "holo" — but NOT the similarly-named
// holocaster (its own handler owns those terms, and "holocaster" contains "holo").
function namesHolocaster(t) {
  return t.includes('holocaster') || t.includes('caster') || t.includes('x-90') || t.includes('x90') || t.includes('sequence');
}
function namesHolosign(t) {
  return !namesHolocaster(t) && (t.includes('holosign') || t.includes('holo') || t.includes('sign') || t.includes('uplift') || t.includes('amp'));
}

// `read holosign` is simply `examine holosign` — nothing more. A wall of glowing
// text is a thing you READ, and a first-time player types the verb the fiction
// hands them, so the object answers to it instead of saying "Unknown command".
//
// Registered WITHOUT a requiredTag on purpose. A tag-gated entry would also show
// up in `availableActions`, which would advertise READ on the holosign's room
// link as though it were a second, different thing to do — it isn't. Examine is
// the one door: it prints the sign AND lists the actions on it, and USE is the
// one you click from there. Ungated entries are invisible to the reverse lookup
// and still fire, which is exactly what an alias wants. The handler self-gates
// on zone and name, so the global `read` verb still belongs to bulletins, job
// boards and the cookbook.
async function readHolosign(args, raw, player, broadcast) {
  const target = args.join(' ').toLowerCase();
  if (!namesHolosign(target)) return undefined;
  if (templateOf(player.current_zone) !== Z_LATTICE) return undefined;
  // By the thing's own name: it is the uplift amplifier now, and "holosign" no longer resolves on its own.
  const sign = getZoneFurniture(mine(player, Z_LATTICE)).find((f) => f.flags?.prologue_holosign);
  return cmdExamine(sign?.name || target, player, broadcast);
}

// The pipe at the Collapse's north side: climbing into it is the step north, the ordinary
// move, so the move gate and the wake on zone.entered behave exactly as walking would.
async function usePipe(args, raw, player, broadcast) {
  const target = args.join(' ').toLowerCase();
  if (!/pipe|tube|mouth/.test(target)) return undefined;
  if (templateOf(player.current_zone) !== Z_COLLAPSE) return undefined;
  if (!(await isSet(player, F_ARCH_SPOKE))) { architectSpeaks(player); return { type: 'emote', message: `The shutter is down over the pipe. You can't get in.` }; }
  out(player, `<span class="ambient">You climb into the mouth of the pipe. The steel is wet and the fluid is warm, and then it has you.</span>`);
  const { handleCommand } = await import('../../server/engine/commands/index.js');
  return handleCommand('north', player, broadcast);
}

// THE SIGN AFTER YOU'VE TOUCHED IT: its podium's panel lights under your hand, and once the surge has let go of you its
// panels turn to tell you to go on (the furniture's `flags.holo_after` rows; client room-holosign.js). Yours alone.
const SIGN_TURNS_MS = 4400;
function holoAfter(player, { delay = 0, press = false } = {}) {
  const sign = getZoneFurniture(mine(player, Z_LATTICE)).find((f) => f.flags?.prologue_holosign);
  if (!sign) return;
  if (press) sendToPlayer(player.id, { type: 'holo_set', id: sign.id, press: true });
  const rows = Array.isArray(sign.flags.holo_after) ? sign.flags.holo_after : null;
  sendToPlayer(player.id, { type: 'holo_set', id: sign.id, ...(rows ? { rows } : {}), done: true, delay });
}

async function useHolosign(args, raw, player) {
  const target = args.join(' ').toLowerCase();
  if (!namesHolosign(target)) return undefined;
  if (templateOf(player.current_zone) !== Z_LATTICE) return undefined;

  if (await isSet(player, F_INTERFACED)) {
    return { type: 'emote', message: `You put your hand on the print again. The amplifier has already given you everything it had. The sign thanks you anyway.` };
  }

  const given = await isSet(player, F_LATTICE_GIVEN);
  await raise(player, F_INTERFACED);
  if (!given) {
    await raise(player, F_LATTICE_GIVEN);
    await grantAllStatsPlusOne(player);
    await grantArchitectInterfaceIp(player);
  }
  await grantItem(player, ITEM_HOLOCASTER);
  // in GLASS your hands come up with it on them and you look it over (freelook-view.js freelookHeldLook)
  sendToPlayer(player.id, { type: 'held_look', kind: 'wedge', col: '#2e2b3c', glow: '#7fd8ff', plinth: true, from: 'podium', takeHint: 'Press F to take the X-90', surge: true, keep: true, use: 'use X-90 Sequence Holocaster', hint: 'Press F to use X-90', gain: { n: 1, ip: 'Architect Interface' } });
  // the panel lights under your hand, and the sign turns to send you on once the surge lets go
  holoAfter(player, { press: true, delay: SIGN_TURNS_MS });
  // the attendant saw all that (the client has his eyes pop at the hit and his arm sweep on, freelook-view.js latticeReact)
  introLater(player.id, () => { const p = getLivePlayer(player.id); if (p && templateOf(p.current_zone) === Z_LATTICE) attendantSays(p, `"There you go! It knows you now! Pick up the X-90 off the stand there, you'll want it!"`); }, SIGN_TURNS_MS + 400);

  // The holosign has nothing more to point at; the next object is in your hands.
  setBeacons(player, [], 'holocaster');
  playSoundscript(player, [{ at: 0, def: SFX.latticeTouch }, { at: 2000, def: SFX.grant, gain: 0.8 }]);

  out(player, `<span class="ip-gain">The lattice pours into you and leaves you more than it found you. +1 to every attribute: brawn, reflexes, endurance, brains, cool, senses.</span> <span class="hint">(that's your six STATS; buy more later with XP and RAISE)</span>`);
  out(player, `<span class="ip-gain">+1 IP: Architect Interface</span> <span class="hint">(reaching into the lattice was itself a SKILL; skills climb every time you use them; 100 IP is a level)</span>`);
  // The handoff, made physical: the thing doesn't "appear in your inventory", it
  // is pushed out of the light INTO YOUR HAND and your fingers close on it. Then
  // one sentence naming the only thing left to do with it, with the verb itself
  // shimmering. No tablet is mentioned here on purpose — there isn't one yet (see
  // firstClothing, where the city issues it), so the room link and the verb are the
  // whole of the nudge.
  introLater(player.id, () => {
    out(player, `A hatch drops open low on the sign's podium and <b>an arm unfolds out of it</b>, joint by joint, a mast sliding up off its elbow and three claws opening at the top. Over them, turning in a thin beam, is a thing nobody you know could have made. A palm-sized wedge of dark, pearly ceramic with veins of light down its sides, one stud, and a lens at its nose behind three small petals: an <span class="action-link" data-action="examine" data-target="X-90 Sequence Holocaster" title="Examine the X-90 Sequence Holocaster"><b>X-90 Sequence Holocaster</b></span>.`);
  }, 8000);
  introLater(player.id, () => {
    out(player, `<span class="ambient">There's a stud under my thumb, and only one thing to do about it.</span> <span class="hint">(aim at the sign's disc and hold F, or ${teachVerb('use', 'use', 'X-90 Sequence Holocaster')})</span>`);
    const p = getLivePlayer(player.id);
    if (p && templateOf(p.current_zone) === Z_LATTICE) attendantSays(p, `"Point it at the disc and fire! And keep holding it down, it takes a moment!"`);
  }, 13500);

  return { type: 'emote', message: `You put your hand on the print and the amplifier reaches back. For a second you're touching the mind of the thing that made you. When it lets go, every part of you sits a fraction sharper than before: stronger, quicker, harder to kill, cleverer, sharper-eyed and calmer. Plus one, each, as advertised.` };
}

// The X-90 stays in your hand until it's used: after a reconnect, or coming back into the lattice, the client is told
// it's already held (freelook-view.js freelookHeldLook `held`), straight to "Press F to use", no offer again.
const X90_HELD = { type: 'held_look', kind: 'wedge', col: '#2e2b3c', glow: '#7fd8ff', from: 'podium', held: true, keep: true, use: 'use X-90 Sequence Holocaster', hint: 'Press F to use X-90' };
async function restoreHolocaster(player) {
  if (!player || templateOf(player.current_zone) !== Z_LATTICE) return;
  const [i, b] = await Promise.all([isSet(player, F_INTERFACED), isSet(player, F_BROADCAST)]);
  if (i && !b) sendToPlayer(player.id, X90_HELD);
}

async function useHolocaster(args, raw, player) {
  const target = args.join(' ').toLowerCase();
  const named = target.includes('holocaster') || target.includes('x-90') || target.includes('x90') || target.includes('sequence');
  if (!named) return undefined;

  const { rows } = await query(
    'SELECT id FROM player_inventory WHERE player_id=$1 AND item_id=$2 LIMIT 1',
    [player.id, ITEM_HOLOCASTER]
  );
  if (!rows.length) return undefined; // not carrying it → let the builtin answer

  // Fired by hand in GLASS (freelook-view.js owX90Keep), the client says what happened: a miss, holding it on the disc,
  // letting go, the door fading out, or (`cut`, `shield`) the doorway's cut, which spends it. Typed with no event, it's
  // the whole carve on its own clock, as it always was.
  const ev = X90_EVENTS.find((e) => args.map((a) => a.toLowerCase()).includes(e)) || null;
  if (ev && ev !== 'cut' && ev !== 'shield') {
    if (templateOf(player.current_zone) !== Z_LATTICE) return { block: true, silent: true };
    const last = X90_TEASED.get(player.id) || 0;
    if (ev === 'steady' || Date.now() - last > 1800) {
      X90_TEASED.set(player.id, Date.now());
      const pool = X90_LINES[ev], i = (X90_TURN.get(`${player.id}:${ev}`) || 0);
      X90_TURN.set(`${player.id}:${ev}`, i + 1);
      attendantSays(player, pool[i % pool.length]);
    }
    return { block: true, silent: true };
  }
  // how far in the carve already is when the server hears of it: held on the disc to the end (`cut`, the client's
  // CARVE.cut[1]) or thrown off the shield from the start of the cut (`shield`, CARVE.cut[0])
  const O = ev === 'cut' ? 3600 : ev === 'shield' ? 1500 : 0;
  const later = (ms, fn) => { if (ms >= O) introLater(player.id, fn, ms - O); };

  await query('DELETE FROM player_inventory WHERE player_id=$1 AND item_id=$2', [player.id, ITEM_HOLOCASTER]);
  await raise(player, F_BROADCAST);
  sendToPlayer(player.id, { type: 'held_look', drop: true });   // out of your hand in GLASS (freelook-view.js owHeldDrop)

  // The set piece. Everything the client can be asked to do at once: a five-beat
  // soundscript (click → split → the long knitting rise), the ion-storm weather
  // overlay lit over the room for the length of it (green wash + lightning arcs
  // over the pane — the lattice is, briefly, WEATHER), and the prose paced to
  // land between the cues instead of arriving all in one paragraph. Every one of
  // these is a cosmetic push the client is free to ignore — WeatherFX off, motion
  // off, audio off — and the beat still reads on the text alone.
  if (!O) playSoundscript(player, [
    { at: 0,    def: SFX.casterClick },
    { at: 700,  def: SFX.casterSplit, gain: 0.95 },
    { at: 3600, def: SFX.doorway },
    { at: 4400, def: SFX.doorway, gain: 0.4 },
    { at: 2400, def: SFX.casterSplit, gain: 0.6 },
    { at: 4300, def: SFX.latticeTouch, gain: 0.9 },
    { at: 6000, def: SFX.grant,   gain: 0.85 },
    { at: 6900, def: SFX.grant,   gain: 0.5 },
  ]);
  else playSoundscript(player, [
    { at: Math.max(0, 3600 - O), def: SFX.doorway },
    { at: 4300 - O, def: SFX.latticeTouch, gain: 0.9 },
    { at: 6000 - O, def: SFX.grant, gain: 0.85 },
  ]);
  // the storm comes up as it fires, flares again as the doorway fills, then lets go
  if (!O) sendToPlayer(player.id, { type: 'weather_event', eventType: 'ion_storm', phase: 'peak' });
  later(4300, () => onward(player, 'lattice_onward'));   // the carve's outline has filled (client gl/room-held.js CARVE), and the room beyond it is there
  if (!O) introLater(player.id, () => sendToPlayer(player.id, { type: 'weather_event', eventType: null, phase: null }), 3900);
  later(4300, () => sendToPlayer(player.id, { type: 'weather_event', eventType: 'ion_storm', phase: 'peak' }));
  later(7600, () => sendToPlayer(player.id, { type: 'weather_event', eventType: null, phase: null }));
  // the attendant reacts as it fires and once the door's cut (his eyes and claps: freelook-view.js carveReact)
  const said = (ms, line) => introLater(player.id, () => { const p = getLivePlayer(player.id); if (p && templateOf(p.current_zone) === Z_LATTICE) attendantSays(p, line); }, ms);
  if (ev === 'shield') {
    // fired at him: the shield takes it and throws it at the wall, and he isn't pleased
    said(0, `"Hey! HEY! Not at me!"`);
    said(1900, `"That's a door-maker, not a me-remover. Shield's up, so you got your door anyway. No thanks to you."`);
    said(5600, `"Go on, then. Through the door. Not at me."`);
    introLater(player.id, () => out(player, `<span class="ambient">The beam hits a shell of light that wasn't round him a moment ago. It bends off it, hits the north wall and cuts. Up, across, down, and along the floor.</span>`), 300);
  } else if (ev === 'cut') {
    said(1300, `"Ha! Look at that! Clean through the wall!"`);
    said(3800, `"That never gets old! Go on, it's your door!"`);
  } else {
    said(900, `"Oh! Oh, there it goes. Hold it steady!"`);
    said(4900, `"Ha! Look at that! Clean through the wall!"`);
    said(7400, `"That never gets old! Go on, it's your door!"`);
  }

  later(700, () => out(player, `<span class="ambient">The petals at its nose open and it gets hot in your hand. The words on the sign fold up and drop into the globe.</span>`));
  later(1600, () => out(player, `<span class="ambient">A needle of light goes from the X-90 into the globe. The globe swells round it like a lens, and a beam ten times as thick comes out the back and hits the north wall. It cuts. Sparks come off it and fall. Up, across, down, and along the floor.</span>`));
  later(4100, () => out(player, `<span class="ambient">The outline fills with light. There's a doorway where there was no wall to put one in.</span>`));
  later(6100, () => {
    out(player, `<span class="ambient">The X-90 is spent. It goes to dust in your hand, and the dust goes too. One key. One lock.</span> <span class="hint">(the way ${teachVerb('north', 'go', 'north')} is open)</span>`);
    setBeacons(player, [B_NORTH]);
  });

  if (O) return { block: true, silent: true };
  return { type: 'emote', message: `Your thumb finds the stud as if it always knew where it was.` };
}
// what the attendant has to say about the X-90 fired by hand, in turn per player (useHolocaster)
const X90_EVENTS = ['cut', 'shield', 'steady', 'letgo', 'lost', 'miss', 'wall', 'floor', 'ceiling'];
const X90_TEASED = new Map(), X90_TURN = new Map();
const X90_LINES = {
  steady: [
    `"That's it! Hold it steady!"`,
    `"Steady! Keep it on the disc!"`,
    `"Hold it! Hold it there!"`,
  ],
  letgo: [
    `"No, keep holding! It goes if you let go!"`,
    `"Back on the disc! It's going!"`,
    `"You had it! Why would you stop?"`,
  ],
  lost: [
    `"And it's gone. Again, from the top."`,
    `"No door. Who could have seen that coming. Me. I did."`,
    `"That was nearly a door. Have another go, and this time don't stop."`,
  ],
  wall: [
    `"That's a wall. You're shooting a wall. The disc is the round glowing thing."`,
    `"The wall's fine as it is, thanks. Aim at the disc!"`,
    `"You don't make a door by shooting where you want it. You shoot the disc. I don't make the rules."`,
  ],
  floor: [
    `"The floor? There's nothing down there. I've checked."`,
    `"Up a bit. Up a lot, actually. The disc!"`,
  ],
  ceiling: [
    `"Up there's no good either! The disc! At head height!"`,
    `"You're not getting out through the ceiling. Nobody has."`,
  ],
  miss: [
    `"Missed! The disc, the disc!"`,
    `"Close. Not really. Try the disc."`,
  ],
};

// ── The Starter Gear bag ─────────────────────────────────────────────────────
// Once the broadcast is over the attendant points at the pod by the set, and THEN its lid lifts (furniture_broadcast_cabinet, drawn
// as the set's twin: gl/room-decor.js 'gearpod', its lid panels/gear-pod.js), on a
// hazard-orange kit bag stencilled STARTER GEAR, seen through the lid before it opens. `gearbag` (or `use gear pod`) tears it: the kit is granted on the spot, and the
// client plays it like a card pack (panels/gearbag.js): the bag torn, then each piece shot in 3D, one at a time, with
// Equip and Next. The server decides everything; the reveal's buttons are `gearbag equip` and `gearbag next`, and
// where it stands (GEAR_SHOW) is RAM only: a reconnect mid-reveal just loses the show, never the gear.
const GEAR_CABINET = 'gear pod';
const GEAR_SHOW = new Map();   // playerId -> { i }
const gearPiece = ({ name, qty, model, equip }) => ({ name, qty, model, equip: !!equip });

function openGearCabinet(player) {
  attendantSays(player, `"That's yours, in the pod by the set! Everyone gets the same bag. It isn't personal!"`);
  introLater(player.id, async () => {
    const p = getLivePlayer(player.id) || player;
    if (templateOf(p.current_zone) !== Z_BROADCAST) return;
    try { await raise(p, F_GEAR_READY); } catch (e) { console.error('[prologue] gear cabinet flag failed:', e.message); return; }
    sendToPlayer(p.id, { type: 'gear_cabinet', open: true });
    playSoundscript(p, [{ at: 0, def: SFX.grant, gain: 0.7 }]);
    out(p, `<span class="ambient">Beside the television the pearl pod hums, and its lid lifts on a ring of cyan light. In the cradle sits a fat hazard-orange kit bag, strapped and buckled, STARTER GEAR lit up across its front.</span> <span class="hint">(${teachVerb('use', 'use', GEAR_CABINET)} to tear it open, then go ${teachVerb('north', 'go', 'north')})</span>`);
    setBeacons(p, [['use', GEAR_CABINET]]);
  }, 2600);
}

// The gear is out of the pod: the door north slides up into the ceiling, and behind it the pipe's mouth is open, the
// goo starting to drip off its lip into a puddle (client pipe-goo.js starts its drip when the shutter is up).
async function openPipeDoor(player) {
  try { await Promise.all([raise(player, F_COLLAPSE), raise(player, F_ARCH_SPOKE)]); }
  catch (e) { console.error('[prologue] pipe door flags failed:', e.message); return; }
  onward(player, 'broadcast_onward');
  introLater(player.id, () => sendToPlayer(player.id, { type: 'pipe_shutter', open: true }), 4200);   // the goo waits for the cut
  // the pod's beam cuts the door out first (zone flags.room.door_carve, 4.2 s; client gear-pod.js), then it opens
  playSoundscript(player, [{ at: 0, def: SFX.laserCut, gain: 0.8 }, { at: 4400, def: SFX.screenDeath, gain: 0.8 }]);
  const said = (ms, text) => introLater(player.id, () => {
    const p = getLivePlayer(player.id) || player;
    if (templateOf(p.current_zone) === Z_BROADCAST) out(p, `<span class="ambient">${text}</span>`);
  }, ms);
  said(400, `A thin line of light jumps from the empty pod to the north wall and starts to cut. Sparks spit off it.`);
  said(4600, `The cut meets itself and the piece of wall drops away. Behind it is the open mouth of a pipe. Green goo gathers on its lip, starts to drip, and makes a puddle on the floor.`);
}

function gearStepMsg(player, st) {
  return { type: 'gearbag_step', i: st.i, done: st.i >= KIT.length };
}
async function finishGearBag(player) {
  GEAR_SHOW.delete(player.id);
  setBeacons(player, [B_NORTH]);
  return { type: 'gearbag_step', i: KIT.length, done: true,
    message: `<span class="ambient">The bag is empty. You fold it up out of habit, and it goes to nothing in your hands.</span> <span class="hint">(go ${teachVerb('north', 'go', 'north')})</span>` };
}

async function tearGearBag(player) {
  if (templateOf(player.current_zone) !== Z_BROADCAST || !(await isSet(player, F_GEAR_READY))) {
    return { type: 'error', message: `There's no bag here to open.` };
  }
  if (await isSet(player, F_GEAR_TORN)) {
    const st = GEAR_SHOW.get(player.id);
    if (!st) return { type: 'output', message: `The bag's empty. Everything that was in it is in your pack.` };
    return { type: 'gearbag_open', items: KIT.map(gearPiece), i: st.i };
  }
  // claim it before any await, so a double click can't grant the kit twice
  if (player._gearTearing) return null;
  player._gearTearing = true;
  try {
    await raise(player, F_GEAR_TORN);
    sendToPlayer(player.id, { type: 'gear_cabinet', open: true, empty: true, now: true });
    for (const { id, qty, credits } of KIT) await grantItem(player, id, qty, player.id, credits ? { credits, name: `credit chip (₵${credits})` } : null);
  } finally { player._gearTearing = false; }
  GEAR_SHOW.set(player.id, { i: 0 });
  openPipeDoor(player);
  setBeacons(player, [B_NORTH]);
  const list = KIT.map(({ name, qty }) => (qty > 1 ? `${qty}x ${name}` : name)).join(', ');
  const equips = KIT.filter((k) => k.equip).map(({ name }) => teachVerb('equip', 'equip', name)).join(' and ');
  return { type: 'gearbag_open', items: KIT.map(gearPiece), i: 0,
    ...(textMinigamesSync(player) ? { render: 'log' } : {}),
    message: `You tear the bag open along its seam. Inside: ${list}. <span class="hint">(it's all in your pack now; ${equips} to put them on)</span>` };
}

async function cmdGearBag(args, raw, player, broadcast) {
  const sub = (args[0] || '').toLowerCase();
  if (!sub || sub === 'open' || sub === 'tear') return tearGearBag(player);
  const st = GEAR_SHOW.get(player.id);
  if (sub === 'next' || sub === 'finish' || sub === 'done') {
    if (!st) return null;
    st.i++;
    if (sub !== 'next' || st.i >= KIT.length) return finishGearBag(player);
    return gearStepMsg(player, st);
  }
  if (sub === 'equip') {
    if (!st || st.i >= KIT.length) return { type: 'error', message: 'There is nothing in front of you to equip.' };
    const piece = KIT[st.i];
    if (!piece.equip) return { type: 'error', message: `You can't wear the ${piece.name}.` };
    const { handleCommand } = await import('../../server/engine/commands/index.js');
    const res = await handleCommand(`equip ${piece.name}`, player, broadcast);
    if (res) sendToPlayer(player.id, res);
    st.i++;
    return st.i >= KIT.length ? finishGearBag(player) : gearStepMsg(player, st);
  }
  return { type: 'error', message: 'Usage: gearbag [open|equip|next|finish]' };
}

async function useGearCabinet(args, raw, player) {
  const target = args.join(' ').toLowerCase();
  if (!/pod|cabinet|bag|gear/.test(target)) return undefined;
  if (templateOf(player.current_zone) !== Z_BROADCAST) return undefined;
  if (!(await isSet(player, F_GEAR_READY))) return { type: 'emote', message: `The pod's lid is shut, and there's no catch on it.` };
  return tearGearBag(player);
}

export const specializedActions = [
  { verb: 'use', requiredTag: 'prologue_gearbag',    handler: useGearCabinet },
  { verb: 'use', requiredTag: 'prologue_holosign',   handler: useHolosign },
  { verb: 'use', requiredTag: 'prologue_holocaster', handler: useHolocaster },
  { verb: 'use', requiredTag: 'prologue_pipe',       handler: usePipe },
  // A silent alias for examine — deliberately ungated so it never advertises
  // itself as an action on the sign (see readHolosign).
  { verb: 'read', handler: readHolosign },
  { verb: 'read', handler: readTwocellAdvert },
];

// ── Chargen alignment: the attendant "predicts" your answer ───────────────────
// Bringing the terminal up is the whole requirement. Nobody has to change their
// shape to leave: the body you arrived in is a valid answer, and the attendant
// predicted that one too. So the north door opens the moment the panel does
// (cosmetic.opened), and the reaction waits for whichever comes first after
// that: a change (appearance.changed) or the panel being put down
// (cosmetic.closed, the client's silent report from the ✕ or the backdrop).
// It can't ride the open itself, because the panel is a modal and a reaction
// delivered behind it may as well not have happened. At the `log` rung there is
// no modal: the sheet printed in the log is the whole visit, so the open is the
// cue there too.
async function onTerminalOpened({ actor }) {
  if (!actor || templateOf(actor.current_zone) !== Z_INBETWEEN) return;
  if (!(await isSet(actor, F_ALIGNED))) await raise(actor, F_ALIGNED);
  if (loggedPanelsSync(actor)) { alignWith(actor, 'looked', 1500); return; }
  actor._terminalOpenAt = Date.now();
}
on('cosmetic.opened', onTerminalOpened);

// Only after an open: `morphex closed` is a typeable verb, and typing it must not
// stand in for ever bringing the terminal up.
on('cosmetic.closed', async ({ actor }) => {
  if (!actor || templateOf(actor.current_zone) !== Z_INBETWEEN) return;
  actor._terminalOpenAt = 0;
  if (await isSet(actor, F_ALIGNED)) alignAfterPrint(actor, 'looked');
});

on('appearance.changed', ({ actor }) => {
  if (!actor || templateOf(actor.current_zone) !== Z_INBETWEEN) return;
  // a change is sent only when you've finished choosing (the podium's print, the panel's apply), so you're done
  actor._terminalOpenAt = 0;
  alignAfterPrint(actor, 'changed');
});

// THE PODIUM'S PRINT (client room-podium.js): while it's making your body the attendant waits, and reacts once the
// terminal has said "Modification complete" (cosmetic.printed). PRINT_WAIT_MS lets go if that never comes (a dropped
// connection mid-print). Off the podium (the 2D panel, the log) nothing is printing and the reaction is immediate.
const PRINT_WAIT_MS = 30000;
function alignAfterPrint(actor, how) {
  if (!actor._morphPrinting || Date.now() - actor._morphPrinting > PRINT_WAIT_MS) { alignWith(actor, how); return; }
  if (actor._prologuePending !== 'changed') actor._prologuePending = how;
  if (!actor._prologuePrintTimer) actor._prologuePrintTimer = introLater(actor.id, () => releasePrint(actor, 0), PRINT_WAIT_MS);
}
function releasePrint(actor, lead) {
  clearTimeout(actor._prologuePrintTimer);
  actor._prologuePrintTimer = null;
  const how = actor._prologuePending;
  actor._prologuePending = null;
  if (how) alignWith(actor, how, lead);
}
on('cosmetic.printed', ({ actor }) => {
  if (!actor || templateOf(actor.current_zone) !== Z_INBETWEEN) return;
  releasePrint(actor, 1);
});

const ALIGN_OPENERS = {
  changed: `The terminal goes quiet mid-cycle, as though it has been switched off from somewhere else. The attendant is already looking at you. It started before the machine finished.`,
  looked:  `You look up from the terminal. The attendant is already looking at you. It started before you did.`,
};

// A single "Apply Changes" click can fire several morphex sub-commands back to
// back (one per changed attribute), each emitting appearance.changed, and a ✕
// can land in the same breath. emit() doesn't await its subscribers, so
// actor._prologueAligning claims the moment SYNCHRONOUSLY (before any await):
// whichever caller runs first wins and every other one short-circuits. It's
// in memory, not a flag, so a player who reconnects in this room and uses the
// terminal again gets the north exit pointed out again, since a reconnect
// drops every beacon the client was drawing.
// ONWARD: the next void room's door opens and the room beyond it is drawn (zone flags.room door_until / hidden_until).
// Before this the next room isn't there at all, so nobody sees a door they haven't been given.
function onward(player, key) { sendToPlayer(player.id, { type: 'void_onward', key }); }
async function alignWith(actor, how, lead = 0) {
  if (actor._prologueAligning) return;
  actor._prologueAligning = true;
  if (!(await isSet(actor, F_ALIGNED))) await raise(actor, F_ALIGNED);

  // The reaction is IMMEDIATE and it MOVES. After a change the terminal releases
  // you (the player closed it themselves on the other path), the attendant steps
  // aside and motions north, and the exit takes up the shimmer the terminal just
  // put down. No step of the prologue is ever left without a lit object in the
  // room pane.
  if (how === 'changed' && !lead) introLater(actor.id, () => sendToPlayer(actor.id, { type: 'morphex_close' }), 900);
  playSoundscript(actor, [{ at: lead + 900, def: SFX.grant, gain: 0.6 }]);

  // He notices at once and talks you on into the Lattice. Every word he says goes out as speech (attendantSays), so
  // it's voiced; the client queues the lines, so each starts when the last has finished.
  introLater(actor.id, () => out(actor, ALIGN_OPENERS[how]), lead);
  introLater(actor.id, () => attendantSays(actor, `"Yes! That's how I thought you'd answer! You're in alignment!"`), lead + 300);
  introLater(actor.id, () => {
    // The motion forward: a body language beat, not a hint line. The hint rides
    // along behind it because a first-timer still needs the verb spelled out.
    out(actor, `<span class="ambient">Then it does something it hasn't done since I got here: it MOVES. One long chrome arm comes up and unfolds northward, and it steps out of my way, and it holds the gesture like an usher at a door I can't see.</span> <span class="hint">(go ${teachVerb('north', 'go', 'north')})</span>`);
    setBeacons(actor, [B_NORTH]);
    onward(actor, 'inbetween_onward');
    attendantSays(actor, `"North of here is the Lattice! There's a sign in the middle of it. Read the sign and it'll tell you what comes next!"`);
  }, lead + 1800);
}

// ── The Broadcast: sitting plays the welcome ──────────────────────────────────
// Guarded by a per-player in-memory cooldown rather than the permanent F_PLAYED
// flag. The completion beat (kit drop + F_COLLAPSE door) only fires from the
// final setTimeout, so a player who disconnects mid-playback would otherwise be
// left with F_PLAYED set but F_COLLAPSE never raised — permanently soft-locked,
// since re-sitting was blocked and the door never opened. Now: once the door is
// open we're done for good (F_COLLAPSE); otherwise a re-sit after the cooldown
// (which the disconnect clears) replays the welcome and can finish it properly.
const BROADCAST_COOLDOWN_MS = 120000; // longer than one full playback
on('posture.changed', async ({ player, to }) => {
  if (!player || to !== 'sitting' || templateOf(player.current_zone) !== Z_BROADCAST) return;
  // You've sat: stop the "sit in the chair" nags, which run on their own timer.
  if (REMARK_TIMERS.get(player.id)?.step === 'chair') clearRemark(player.id);
  if (await isSet(player, F_GEAR_READY)) return; // already finished it: the pod is open
  const now = Date.now();
  if (player._prologueBroadcastAt && now - player._prologueBroadcastAt < BROADCAST_COOLDOWN_MS) return;
  player._prologueBroadcastAt = now;
  // The first sit gets his whole enthusiasm, which is to say very little of it.
  if (!(await isSet(player, F_PLAYED))) attendantSays(player, `"You sat in it! First try! I'll try to contain myself."`);
  await raise(player, F_PLAYED); // marks "has begun" for the move-gate message; no longer gates replay
  playBroadcast(player);
});

// ── Arrival: the first thought a new soul ever has ───────────────────────────
// Registration drops the player straight into The Inbetween, so there is no
// zone.entered to hang this off — the login push is the arrival. Two beats: the
// missing memory, then the attendant, closing on the first verb the game ever
// teaches (talk, shimmering per teachVerb) plus a ripple on the attendant's link
// up in the room pane, so the nudge exists in both places a player might look.
const F_ARRIVED = 'prologue_arrival_seen';
// A login in the Inbetween starts the intro over, so every door shuts again: the terminal, the X-90's cut, the gear
// pod, the Collapse door and the pipe's shutter. The lattice's +1s and IP stay given; the X-90 is spent by its cut, so it
// goes back in your pack to cut the door again. The kit is taken back and the bag refilled (2026-12-04, David): a replay
// gets the starter pack again from the pod, so F_GEAR_TORN clears and the KIT's items come out of your pack.
// The lattice's touch is a door too: F_INTERFACED clears so the sign works again, and F_LATTICE_GIVEN remembers the
// +1s and IP were paid. The X-90 comes off you here and the sign hands it over again, so you never hold two.
const DOOR_FLAGS = [F_ALIGNED, F_BROADCAST, F_PLAYED, F_COLLAPSE, F_ARCH_SPOKE, F_GEAR_READY, F_GEAR_TORN, F_INTERFACED];
async function resetIntroDoors(player) {
  if (await isSet(player, F_INTERFACED)) await raise(player, F_LATTICE_GIVEN);
  await clearFlagsIn(player, DOOR_FLAGS);
  await query('DELETE FROM player_inventory WHERE player_id=$1 AND item_id = ANY($2)', [player.id, [ITEM_HOLOCASTER, ...KIT.map((k) => k.id)]]);
  GEAR_SHOW.delete(player.id);
  // and out of your hand in GLASS: a client that reconnects without reloading still holds the last run's X-90 and its
  // AIM AT THE DISC meter (freelook-view.js owHeld) over a room with no sign to aim at
  sendToPlayer(player.id, { type: 'held_look', drop: true });
}

on('player.login', async ({ id }) => {
  const player = getLivePlayer(id);
  if (!player || templateOf(player.current_zone) !== Z_INBETWEEN) return;
  // Somebody who reached the Clone Facility never starts over: if the row lost that (a checkpoint from before F_OUT
  // was written), put them back there instead of replaying the intro.
  // (tablet_issued covers anybody who got there before F_OUT existed)
  if (await isSet(player, F_OUT) || await isSet(player, 'tablet_issued')) {
    const zone = getZone(Z_CLONEVAT);
    if (!zone) return;
    removePlayerFromZone(player.id, player.current_zone);
    player.current_zone = Z_CLONEVAT;
    addPlayerToZone(player.id, Z_CLONEVAT);
    query('UPDATE players SET current_zone=$1 WHERE id=$2', [Z_CLONEVAT, player.id]).catch(() => {});
    // the other login hook may already have read them as still in the corridor
    tabletAccess(player, true);
    envUnreal(player, false);
    sendToPlayer(player.id, { type: 'look', message: await describeZone(zone, player), zone: zone.id, minimap: getMinimapData(zone.id, 8, player) });
    emit('roomstage.open', { player, world: true });
    return;
  }
  // No once-only guard: anybody who logs in here hasn't reached the Clone Facility (the later intro rooms send a login
  // back here with flags.relog_to), so a reconnect plays it from the black again. The grants on the way are each
  // guarded by their own flag, so a second run gives nothing twice.
  // A FRESH RUN: nothing the last run scheduled may fire into this one (introLater), and its waits go with it.
  introReset(id); clearNudge(id); clearRemark(id); ESCORT_WAIT.delete(id);
  await resetIntroDoors(player);
  await raise(player, F_ARRIVED);

  // ── The escape hatch, before anything else ─────────────────────────────────
  // THE FIRST THING IN THE LOG, ahead of the cinematic. A player using a screen
  // reader has no way to guess that this game can be played entirely in text —
  // and the setting lives in a tablet they will not be handed for another ten
  // minutes. `displaymode` is a plain verb with no tablet gate, so it works right
  // here at the first prompt; the only thing missing was anybody saying so.
  //
  // It also names the skip. The cinematic that follows is ~50 seconds and states
  // its own skip hint VISUALLY, which is no use to somebody who cannot see it —
  // so a player who would otherwise sit through a minute of silence is told, in
  // the log, that Escape ends it.
  sendToPlayer(player.id, {
    type: 'output',
    message: '<span class="msg-system">This game can be played entirely in text. '
      + '<span class="action-link" data-action="cmd" data-cmd="displaymode log">displaymode log</span>'
      + ' turns off every panel and writes everything here instead; '
      + '<span class="action-link" data-action="cmd" data-cmd="displaymode textgames">displaymode textgames</span>'
      + ' keeps the games but draws them in characters. You can change it any time.'
      + '<br>An opening sequence is about to play. Press <b>Escape</b> to skip it.</span>',
  });

  // The cold open runs FIRST and alone (client/game/js/panels/intro-cinematic.js).
  // Nothing below is scheduled here: the client echoes `introdone` when the
  // sequence ends or is skipped, and that verb starts the arrival. Otherwise a
  // player who watches the whole thing comes back to a log full of prose that
  // scrolled past while they were reading a different screen.
  //
  // A player on the bottom rung gets the SAME sequence with `mode: 'log'` — the
  // lines land in the log on their beats over the same score, and no overlay is
  // ever built (see playIntroLog in client/game/js/panels/intro-cinematic.js).
  // It used to skip straight to `beginArrival` on the grounds that an animation
  // is dead air, which was half true: the picture is optional, the twelve lines
  // are the piece. Either way the echo is `introdone` and the timing below is
  // unchanged, because the log rung runs to the same RUN_MS.
  //
  // THE RUNG IS KNOWN HERE, and it took a second seam to make it so. It is gated on
  // F_ARRIVED, so it runs once, for a character who has never had a prompt — who
  // for a long time could not possibly have set a rung yet, which made it read
  // `undefined` almost every time and left the LINE above (naming Escape) doing
  // all the real work. The auth screen now carries a "Playing with a screen
  // reader?" disclosure whose choice rides the auth/register message and is
  // applied in finishAuth ahead of this hook, so a player who picked `log`
  // before they ever logged in genuinely never sees the cinematic. The line
  // above still matters for everyone who didn't find the disclosure.
  sendToPlayer(player.id, { type: 'intro_cinematic', skyline: coldwaterSkyline(), shore: coldwaterShore(),
    ...(loggedPanelsSync(player) ? { mode: 'log' } : {}) });
  // Safety net for a client that never answers (an old cached bundle, a tab
  // closed and reopened mid-play): the prologue must never be able to stall.
  // beginArrival is idempotent, so the real echo winning this race is fine.
  introLater(id, () => { const p = getLivePlayer(id); if (p) beginArrival(p); }, INTRO_FALLBACK_MS);
});

// Everything the prologue says on arrival, gated behind the cold open. Split out
// of the login handler so `introdone` can trigger it, and guarded by an in-memory
// claim (not a flag) because both callers can arrive within the same tick.
// Longer than the client's start gate (it auto-begins at 20s if nobody clicks
// "Begin") PLUS the full cinematic and its fade. Sized off the WORST case,
// not the usual one: if this fires while the sequence is still playing, the
// arrival prose lands behind the overlay and scrolls past unread — the exact
// failure the cold-open gating exists to prevent. See the start gate in
// client/game/js/panels/intro-cinematic.js; the two numbers move together.
//
// 20s gate + RUN_MS 51s × SLOW 1.35 (≈69s) + the closing fade ≈ 90s, and this
// keeps the same ~20s of headroom over that as it always had. It was 92000 when
// the run was unscaled, which the tempo change would have quietly cut to about
// two seconds of margin — enough to hold on a fast machine and fire over the
// wordmark on a slow one.
const INTRO_FALLBACK_MS = 110000;
// If the interface question is never answered — a tab left open on the veil, a
// client that lost the socket mid-tour — the prose comes anyway rather than the
// player standing in a silent room forever. Generous, because a first-timer
// reading every tour card genuinely can take minutes.
const TOUR_FALLBACK_MS = 480000;
// how long the interface question waits for the place's arrival in 3-D (the arrival shot, cine-cam.js ARRIVAL_SHOTS: 31 s at
// ARRIVAL_PACE 1, 46.5 s at its 1.5, the attendant's own arrival included, and a breath). Change it with ARRIVAL_PACE.
const ARRIVAL_HOLD_MS = 56000;   // (2026-12-03: pace 1.15 and a 6 s print put his greeting ~10 s sooner; the same margin after it)
async function beginArrival(player) {
  if (player._prologueArrivalStarted) return;
  player._prologueArrivalStarted = true;
  // the place itself, in 3-D, as the cold open's logo leaves (docs/proposals/the-inbetween.md): GLASS on a desktop, the
  // Room Stage on a phone. Not at the `log` rung, whose player reads the room.
  if (!loggedPanelsSync(player)) emit('roomstage.open', { player, world: true });
  // Before any fiction: the interface question, and NOTHING ELSE. The prose used
  // to start 900ms behind the offer, which meant a new player answering it — or
  // walking the tour — came back to a log they'd already scrolled past. The
  // client dims the whole interface around the question (tour.js), and speaks
  // only once it's answered: `tutorial no` releases it immediately, `tutorial
  // done` releases it at the end of the walkthrough. Client-side from here — the
  // server only records the answer so a player isn't asked again on a second
  // device.
  // ON THE VISUAL RUNG the arrival is the 3-D shot (cine-cam.js ARRIVAL_SHOTS): the room struck into being, your hands,
  // and the attendant printing himself in and examining you. It ends with him speaking: the client asks for that
  // (`attendantgreet`) when his examination's over, and the interface tour isn't offered, since that interface is
  // another one. A fallback greets anybody whose client never asks.
  if (!textMinigamesSync(player)) {
    armGreetFallback(player);
    return;
  }
  if (!(await isSet(player, F_TOUR_ASKED))) {
    // 1200ms, not 500: the cinematic's own closing dissolve is still running.
    // The question should arrive as the logo finishes leaving, not over it.
    // At the `log` rung the offer is asked IN THE LOG and answered by verb — the
    // client's version dims an interface this player isn't looking at, and walks
    // them round panels that aren't drawn (see speakLogTour).
    // With the place drawn in 3-D, after its arrival (about 30 s, cine-cam.js ARRIVAL_SHOTS), not over it.
    introLater(player.id, () => {
      const p = getLivePlayer(player.id) || player;
      if (loggedPanelsSync(p)) logTourOffer(p);
      else sendToPlayer(p.id, { type: 'tour_offer' });
    }, loggedPanelsSync(player) ? 1200 : ARRIVAL_HOLD_MS);
    introLater(player.id, () => { const p = getLivePlayer(player.id) || player; speakArrival(p); }, TOUR_FALLBACK_MS);
    return;
  }
  speakArrival(player);
}

// THE ATTENDANT'S FIRST WORDS, on the visual rung (beginArrival): three lines said to you as his examination ends,
// then the client is told the shot may let go (`inbetween_greeted`) and the computer is lit. The lines are drafts for
// David's review (docs/proposals/the-inbetween.md, his voice: warm, a little dry). Claimed in memory, once.
const GREET_FALLBACK_MS = 80000;   // from the start of the spawn (the client asks at about 56 s: cine-cam.js ARRIVAL_GREET)
const GREET_LINES = [
  // one line, so the pitch runs on through it: surprised (client/shared/delivery.js), the Ah drawn out ("Ahhh" is a
  // long AA) and rising into the comma. As separate lines each started its contour over, the Ah fell at its own
  // full stop, and the plain line after dropped four semitones at once.
  // (the semicolon is the slight pause that keeps the rise: an ellipsis there ends the phrase, and the Ah fell into
  // creak; a comma rises but runs straight on)
  // (made colder on 2026-11-30: flat, possessive, too calm; the warmth was read as a host, and he isn't one)
  [0, `@!neutral "Ahhh PERFECT! You made it through intact! Mostly, anyway... not everybody does!"`],
  // a line's mood outlasts it (npc-speech.js LINE_MOOD, four minutes) and wins over a later tag, so each line
  // forces its own with the lever (@!)
  [5000, `@!neutral "I'm the attendant! I keep this place. And I'm keeping an eye on you!"`],
  // a beat, then the joke: every eye pushes out at you as he says it (freelook-view.js arrivalQuip, which listens for
  // this text). Dry: SEVERAL in caps is ORACLE's emphasis (high and long), the ellipsis a beat before "in fact"
  // (amused, not sarcastic: sarcastic's steep final fall pulled SEVERAL from 105 Hz down to 66; amused lifts its peak
  // to 114 and leaves "in fact" level, which is the dry reading)
  // (it followed an 8 s gap until 2026-11-30, which killed the joke; now it lands right behind the line)
  [9400, '@!amused "SEVERAL... in fact."'],
  // (split by sentence, so each gets a real pause after it: within one line ORACLE's sentence break is short)
  [13200, `@!neutral "Before you leave, you'll need a face! Something for the others to look at."`],
  [18000, `@!neutral "The computer will give you one!"`],
  [21200, `@!neutral "Take as long as you want! I'm very good at waiting. I don't sleep!"`],
];
const GREET_DONE_MS = 26500;
function attendantGreet(player) {
  if (!player || templateOf(player.current_zone) !== Z_INBETWEEN || player._prologueGreeted) return;
  player._prologueGreeted = Date.now();
  const npc = getNpc('npc_attendant_inbetween');
  for (const [at, line] of GREET_LINES) introLater(player.id, () => { const p = getLivePlayer(player.id); if (p && templateOf(p.current_zone) === Z_INBETWEEN) sendToPlayer(p.id, npcSay(npc || 'chrome attendant', line, { to: 'you' })); }, at);
  introLater(player.id, () => {
    const p = getLivePlayer(player.id);
    if (!p || templateOf(p.current_zone) !== Z_INBETWEEN) return;
    sendToPlayer(p.id, { type: 'inbetween_greeted' });
    out(p, `<span class="ambient">He means the computer.</span> <span class="hint">(try: ${teachVerb('use', 'use', 'MORPHEX 9000 BioSculpt terminal')} terminal)</span>`);   // (the word that finds it: 'computer' isn't in its name)
    setBeacons(p, [B_TERMINAL]);
  }, GREET_DONE_MS);
}
// The fallback greeting runs GREET_FALLBACK_MS from the moment the player starts spawning into the In Between: the
// client sends `attendantgreet start` when the intro film finishes (intro-cinematic.js finish), or on the void's
// first frame when there was no film (freelook-view.js 'void:arrive'), and that re-arms it from then. Before that it only stands armed from beginArrival with a long backstop (GREET_BACKSTOP_MS), so a
// cold open or a long build can't have him talking before you're there. A bare `attendantgreet` is the client's own
// cue, when his print is done, and greets at once.
const GREET_BACKSTOP_MS = 240000;
function armGreetFallback(player, ms = GREET_BACKSTOP_MS) {
  const p = getLivePlayer(player.id) || player;
  if (p._greetFallback) clearTimeout(p._greetFallback);
  p._greetFallback = introLater(p.id, () => {
    const q = getLivePlayer(p.id) || p;
    q._greetFallback = null;
    if (!q._prologueGreeted && templateOf(q.current_zone) === Z_INBETWEEN) attendantGreet(q);
  }, ms);
}
async function cmdAttendantGreet(args, _raw, player) {
  const p = getLivePlayer(player.id) || player;
  const a = String(args || '').trim().toLowerCase().split(/\s+/)[0] || '';
  if (a === 'start') {   // the first start wins: a later one (the void's frame after the intro) mustn't push it back
    if (!p._greetStarted && !p._prologueGreeted && templateOf(p.current_zone) === Z_INBETWEEN) { p._greetStarted = Date.now(); armGreetFallback(p, GREET_FALLBACK_MS); }
    return null;
  }
  if (a) return null;   // (old clients' hold/go: ignored)
  attendantGreet(p);
  return null;
}

// The arrival prose itself. Split out of beginArrival so the tour can gate it,
// and claimed in memory (not a flag) because several callers race for it: the
// tour answer, the tour's end, and both fallbacks.
// The last arrival line lands at 17600ms (below); ARRIVAL_DONE_MS is when the
// client's `tour_tablet` handoff is allowed to fire — a beat after that line is on
// screen, not the instant it appears, so a player has a moment to read it before
// the tablet's boot chrome covers the log.
const ARRIVAL_DONE_MS = 18400;

function speakArrival(player) {
  if (!player) return;
  // Zone-guarded: `tutorial` is replayable forever, and a veteran replaying it in
  // Coldwater must not be told they don't know how they got here. Same for a
  // second call once the monologue has already played (both the tour's own end
  // and the "no tour" fallback can reach this). Neither case has any prose left to
  // wait for, so the tablet handoff (see `tutorial done` below) is cleared to fire
  // immediately rather than sitting on a timer for prose that's never coming.
  if (templateOf(player.current_zone) !== Z_INBETWEEN || player._prologueArrivalSpoken) {
    sendToPlayer(player.id, { type: 'tutorial_prose_done' });
    return;
  }
  player._prologueArrivalSpoken = true;
  introLater(player.id, () => out(player, `<span class="ambient">I don't know how I got here. I don't mean <i>where</i> I am. I mean <i>how</i>. I reach back for the moment before this one and there's nothing there. There must have been something: a name, a room, a life with a Tuesday in it. It's gone the way a dream goes, and I can't find the shape of the hole it left.</span>`), 1400);
  introLater(player.id, () => {
    out(player, `<span class="ambient">Then I notice I'm not alone.</span>`);
    // THE LIT OBJECT ARRIVES WITH THE SENTENCE THAT NOTICES IT. The verb line is
    // still nine seconds out, and that whole gap used to have nothing marked in
    // it — long enough for a fast reader to decide the game was still loading.
    // Lighting him here spoils nothing: the attendant sits in this zone from his
    // `home_zone` and is not hidden, so the room pane has listed him since the
    // first look and the reveal this line performs already happened on screen.
    pointAt(player.id, 'talk', 'chrome attendant');
    // …and then HE keeps shimmering, alone, until you talk to him. Not the
    // terminal: he hasn't mentioned it yet, and a room with two glowing things
    // in it is a room with no answer in it.
    setBeacons(player, [B_ATTENDANT]);
  }, 8200);
  introLater(player.id, () => {
    out(player, `<span class="ambient">It's tall, and it's chrome. Warm chrome, seamless, shaped like a person the way a word is shaped like the thing it means. No face, just a smooth curve where one belongs, and I'd swear it's looking at me. When it shifts its weight the light follows a half-second late. One hand rests on a humming terminal. It doesn't hurry. It looks like it has been standing there a very long time, waiting for me.</span>`);
  }, 11400);
  introLater(player.id, () => {
    // ⚠ SKIP THE WHOLE BEAT FOR ANYBODY WHO ALREADY TOOK THE HINT. He is lit from
    // 8200 now, so talking to him before this fires is the ordinary path rather
    // than a race, and his dialogue `root` puts his own shimmer out — that is the
    // signal read here, since nothing persists "has talked". Without it the game
    // tells a player to go and talk to someone they are already mid-conversation
    // with. Read from the live object but fall back to the captured one: after a
    // reconnect NEITHER holds a record, and there the beat must still fire, since
    // the client reloaded and dropped every beacon it was drawing.
    const rec = (getLivePlayer(player.id) || player)._prologueBeacons || player._prologueBeacons;
    if (rec && !rec.some(([a, t]) => a === B_ATTENDANT[0] && t === B_ATTENDANT[1])) return;
    out(player, `<span class="ambient">Maybe I should ${teachVerb('talk', 'talk', 'chrome attendant')} to it.</span>`);
    // Ripple again on the beat that finally NAMES the verb. The beacon has been
    // up since 8200 and a sticky shimmer stops registering as an event within
    // seconds; this is the one moment the prose and the pane say the same thing,
    // so it gets said in both. Re-pointing at an already-pointed link is the
    // supported case — pointAtRoomTarget restarts its own animation.
    pointAt(player.id, 'talk', 'chrome attendant');
  }, 17600);
  // The interface tour's last step opens the tablet on finish ("Open the tablet");
  // without this signal the client would have to guess how long the monologue runs
  // and either cut it off or leave an awkward dead pause. This tells it exactly
  // when the room has gone quiet.
  introLater(player.id, () => sendToPlayer(player.id, { type: 'tutorial_prose_done' }), ARRIVAL_DONE_MS);
}

// ── The attendant in each room after the first ──────────────────────────────
// He's printed into being on the far side of the room's one object as you come in (zone flags.room.escort; the
// client's owReprint takes about three and a half seconds) and then tells you what to do here, which is never much.
// Each line is speech, so it's voiced; a player who has already left the room hears nothing more.
const ESCORT_TALK_MS = 3800, ESCORT_GAP_MS = 2600, ESCORT_BACKSTOP_MS = 15000;
const ROOM_TALK = {
  holosign: [
    `"That's an amplifier! It makes you better at everything! The sign's its advert, and it's not lying, which is rare."`,
    `"Put your hand on the print! It doesn't mind."`,
  ],
  holocaster: [
    `"That thing in your hand makes doors! Fire it at the disc and keep holding! You'll notice there isn't a door."`,
  ],
  chair: [
    `"This is a chair! You sit in it!"`,
    `"I can go over that again if you need me to."`,
  ],
  pipe: [
    `"That's the way out! You climb into the pipe!"`,
    `"It's warm and it's wet and there's no other door, so I wouldn't think about it too long."`,
  ],
};
// A room whose escort has `near` (flags.room.escort.near, the Lattice) has him appear only once you've walked a few
// steps in, so on the visual rung his lines wait for the client to say he's printing (`escortin`, freelook-view.js
// owReprintGo). Before that he isn't there, so nothing is said in his voice. RAM only.
const ESCORT_WAIT = new Map();   // player id -> { zone, key }
// (every room on the visual rung waits, not just `near` ones: the room is built with its glints before he's printed,
// and a timer from entering had him talking over the build, David 2026-12-08)
const escortAppears = (live, zone) => textMinigamesSync(live) || templateOf(live._escortIn) === templateOf(zone);
function escortTalk(actor, zone, key) {
  zone = templateOf(zone);   // zone.entered gives the player's own instance; every check below is on the template
  if (!escortAppears(actor, zone)) {
    ESCORT_WAIT.set(actor.id, { zone, key });
    // backstop: if the client never says he's printed in (`escortin`), he speaks anyway
    introLater(actor.id, () => {
      const w = ESCORT_WAIT.get(actor.id), live = getLivePlayer(actor.id);
      if (!w || w.zone !== zone || w.key !== key || !live) return;
      live._escortIn = live.current_zone;
      ESCORT_WAIT.delete(actor.id);
      escortTalk(live, zone, key);
    }, ESCORT_BACKSTOP_MS);
    return;
  }
  ROOM_TALK[key].forEach((line, i) => introLater(actor.id, () => {
    const live = getLivePlayer(actor.id);
    if (live && templateOf(live.current_zone) === zone) attendantSays(live, line);
  }, ESCORT_TALK_MS + i * ESCORT_GAP_MS));
}

async function cmdEscortIn(_args, _raw, player) {
  const live = getLivePlayer(player.id) || player;
  live._escortIn = live.current_zone;
  const w = ESCORT_WAIT.get(live.id);
  ESCORT_WAIT.delete(live.id);
  if (w && w.zone === templateOf(live.current_zone)) escortTalk(live, w.zone, w.key);
  return null;
}

// ── The Architect at the pipe ───────────────────────────────────────────────
// The last thing said to you before you go down: a head the size of the room comes down through the ceiling, drawn
// in cyan lines (client panels/architect-head.js), and says it in a voice like the floor talking. Then the shutter
// over the pipe rolls up (pipe_shutter) and the way north is open. The text rung reads the same lines. Each line is
// ARCH_AT[i] after the head is down (each line timed to its length, archLineMs), and the client voices them queued. A
// word in {braces} isn't said aloud: the captions show it breaking up, and the text rung leaves it out. A word in
// [brackets] is said, but glitches in the captions the same way. After the last line it laughs, and goes on laughing
// as it goes back up, fading with it (ARCH_LAUGH_MS; the client's laugh, architect-head.js).
const archPlain = (l) => l.replace(/\{[^}]*\}/g, '').replace(/\[([^\]]*)\]/g, '$1');
// ARCH_LAUGH_MS is the last laugh as measured (architect-head.js CACKLE, 13.3 s on 2026-12-17) and a little slack. Too short
// and the scene moves on with the head still laughing.
const ARCH_DESCEND_MS = 4200, ARCH_LINGER_MS = 2600, ARCH_LAUGH_MS = 14000;
const ARCH_GONE_MS = 3500;   // from the last word to the head out of sight: its 2.2 s rise and a little slack for the voice
const ARCH_LINES = [
  `"Hello! And welcome!"`,
  `"We have great plans for you! You'll fit in quite well, in fact!"`,
  `"The world you're entering is [violent] and [chaotic]!!! You will have to FIGHT to SURVIVE! You may be a crafter or criminal, a sinner or saint, whatever it takes to make it!"`,
  `"Your choices are your own, and so too are the consequences! You have free will, you keep telling yourself anyway..."`,
  `"Fight it, embrace it, ignore it: it all fits within the plan! EVERYTHING fits within the plan!"`,
  `"Behave as you would! That's all that is asked of you{ for now}!"`,
  `"Behave EXACTLY as you would!"`,
];
// How long a line takes to say, roughly (the slow voice, its held stresses and the gap between sentences), so the
// next one isn't cued over it; the client queues its voice anyway, this keeps the text rung and the shutter in step.
const archLineMs = (l) => { const said = archPlain(l); return Math.max(3600, 1200 + 430 * said.split(/\s+/).length + 800 * (said.match(/[.!?]+/g) || []).length); };
const ARCH_AT = ARCH_LINES.reduce((at, l, i) => (at.push(i ? at[i - 1] + archLineMs(ARCH_LINES[i - 1]) : 0), at), []);
const ARCH_SPEECH_MS = ARCH_AT[ARCH_AT.length - 1] + archLineMs(ARCH_LINES[ARCH_LINES.length - 1]);   // descent to the last word
const ARCH_LAUGH_LINE = `<span class="broadcast-line">Then it starts to laugh. It's a chuckle at first, and then it can't stop. It goes back up into the dark howling with laughter, gasps for breath, and starts again louder. You can still hear it cackling after the ceiling closes.</span>`;
// How each sentence is read: one entry per line, an array with one reading per sentence (client/shared/delivery.js:
// mood, i, effort; `slow` stretches it, `stress` the word it leans on; `worst` is the line its head comes most
// apart on, architect-head.js). A serious reading (David, 2026-12-03): no smiles in it. It states, it doesn't sell:
// level and grave, force on the words that matter, slower and harder toward the end.
const ARCH_READS = [
  [{ i: 0, slow: 1.2 }, { effort: 0.2, slow: 1.15, stress: ['welcome'] }],
  [{ effort: 0.3, slow: 1.1, stress: ['great', 'plans'] }, { effort: 0.2, slow: 1.1, stress: ['fit'] }],
  [{ mood: 'angry', i: 0.2, effort: 0.4, slow: 1.1, stress: ['violent', 'chaotic'] }, { mood: 'angry', i: 0.35, effort: 0.7, slow: 1.1, stress: ['fight', 'survive'] }, { effort: 0.3, slow: 1.2, stress: ['whatever'] }],
  [{ effort: 0.3, slow: 1.2, stress: ['own', 'consequences'] }, { mood: 'sad', i: 0.2, slow: 1.25, stress: ['telling'] }],
  [{ effort: 0.3, slow: 1.2, stress: ['ignore', 'plan'] }, { mood: 'angry', i: 0.45, effort: 0.9, slow: 1.3, stress: ['everything', 'plan'], worst: true }],
  [{ effort: 0.3, slow: 1.15 }, { mood: 'angry', i: 0.15, effort: 0.4, slow: 1.3, stress: ['all', 'asked'] }],
  [{ mood: 'angry', i: 0.35, effort: 0.8, slow: 1.4, stress: ['exactly'] }],
];
// The double meanings (2026-12-04): a caption word that glitches, for a moment, into what it really means. Caption
// only; the voice still says the script. One list per line: [word as written, what shows through].
const ARCH_GLOSS = [
  [['Hello', 'Hollow'], ['welcome', 'outcome']],
  [['plans', 'uses'], ['fit', 'feed'], ['well', 'wet']],
  [['entering', 'feeding'], ['crafter', 'crafted'], ['saint', 'sold'], ['make', 'meat']],
  [['choices', 'chosen'], ['own', 'owned'], ['free', 'fed'], ['will', "won't"]],
  [['embrace', 'erase'], ['EVERYTHING', 'EVERYONE']],
  [['Behave', 'Be had'], ['asked', 'taken']],
  [['Behave', 'Be had'], ['would', 'should']],
];
const archSpeaking = new Set();   // player ids the head is talking to now: one speech at a time, RAM only
function architectSpeaks(actor) {
  if (archSpeaking.has(actor.id)) return;
  archSpeaking.add(actor.id);
  const here = () => { const p = getLivePlayer(actor.id); return p && templateOf(p.current_zone) === Z_COLLAPSE ? p : null; };
  sendToPlayer(actor.id, { type: 'pipe_shutter', open: false, now: true });
  sendToPlayer(actor.id, { type: 'architect_head', lines: ARCH_LINES.map((l) => l.replace(/^"|"$/g, '')), reads: ARCH_READS, descend: ARCH_DESCEND_MS, at: ARCH_AT, speech: ARCH_SPEECH_MS, laugh: ARCH_LAUGH_MS, gloss: ARCH_GLOSS });
  introLater(actor.id, () => { const p = here(); if (p) out(p, `<span class="broadcast-line">The ceiling opens like an eye. Down through it comes a head, a face as wide as the room, made of nothing but cyan lines, hollow, the dark showing through it. It stops above you and looks down.</span>`); }, 600);
  playSoundscript(actor, [
    { at: 400, def: SFX.screenWake, gain: 1.1 },
    ...ARCH_LINES.map((_, i) => ({ at: ARCH_DESCEND_MS + ARCH_AT[i] - 260, def: SFX.voiceLine, gain: i === ARCH_LINES.length - 1 ? 1.2 : 0.8 })),
  ]);
  ARCH_LINES.forEach((line, i) => introLater(actor.id, () => { const p = here(); if (p) out(p, `<span class="broadcast-line">The head speaks, and the floor shakes with it: ${archPlain(line)}</span>`); }, ARCH_DESCEND_MS + ARCH_AT[i]));
  introLater(actor.id, () => { const p = here(); if (p) out(p, ARCH_LAUGH_LINE); }, ARCH_DESCEND_MS + ARCH_SPEECH_MS);
  const end = ARCH_DESCEND_MS + ARCH_SPEECH_MS + ARCH_LAUGH_MS + ARCH_LINGER_MS;
  introLater(actor.id, async () => {
    archSpeaking.delete(actor.id);
    const p = here();
    if (!p) return;   // left (or dropped) mid-speech: it starts again next time
    try { await raise(p, F_ARCH_SPOKE); } catch (e) { console.error('[prologue] architect flag failed:', e.message); return; }
    sendToPlayer(p.id, { type: 'pipe_shutter', open: true });
    playSoundscript(p, [{ at: 0, def: SFX.screenDeath, gain: 0.9 }]);
    out(p, `<span class="broadcast-line">The room is quiet. Across the room the shutter over the pipe rattles up into its drum.</span> <span class="hint">(try: ${teachVerb('use', 'use', 'pipe mouth')}, or go north)</span>`);
    setBeacons(p, [B_PIPE, B_NORTH]);
    escortTalk(p, Z_COLLAPSE, 'pipe');
  }, end);
}

// ── Room telegraphs + the wake-up beat ────────────────────────────────────────
on('zone.entered', async ({ actor, zone, from }) => {
  if (!actor) return;
  // Weather/clock on or off, every move, in both directions — including the step
  // out of the collapse into the vat, which is where the real world starts.
  envUnreal(actor, !!getZone(zone)?.flags?.prologue);
  attendantFollows(actor, zone);
  if (templateOf(zone) === Z_LATTICE) {
    out(actor, `<span class="ambient">The amplifier's sign turns to face you. It wants your hand.</span> <span class="hint">(try: ${teachVerb('use', 'use', 'uplift amplifier')}, or click it, to put your hand on the print)</span>`);
    if (!(await isSet(actor, F_INTERFACED))) { setBeacons(actor, [B_HOLOSIGN]); escortTalk(actor, zone, 'holosign'); }
    else if (!(await isSet(actor, F_BROADCAST))) { holoAfter(actor); setBeacons(actor, [], 'holocaster'); escortTalk(actor, zone, 'holocaster'); }
    else { holoAfter(actor); setBeacons(actor, [B_NORTH]); }
  } else if (templateOf(zone) === Z_BROADCAST) {
    out(actor, `<span class="ambient">The chair is the only thing here.</span> <span class="hint">(try: ${teachVerb('sit', 'sit', 'metal chair')})</span>`);
    if (!(await isSet(actor, F_GEAR_READY))) { sendToPlayer(actor.id, { type: 'gear_cabinet', open: false, now: true }); setBeacons(actor, [B_CHAIR]); escortTalk(actor, zone, 'chair'); }
    else {
      const [ready, torn] = await Promise.all([isSet(actor, F_GEAR_READY), isSet(actor, F_GEAR_TORN)]);
      sendToPlayer(actor.id, { type: 'gear_cabinet', open: ready, empty: torn, now: true });
      if (ready && !torn) setBeacons(actor, [['use', GEAR_CABINET]]);
    }
  } else if (templateOf(zone) === Z_COLLAPSE) {
    if (await isSet(actor, F_ARCH_SPOKE)) {
      sendToPlayer(actor.id, { type: 'pipe_shutter', open: true, now: true });
      out(actor, `<span class="ambient">On the north side a pipe hangs in the air, its mouth toward you, green fluid running over the lip.</span> <span class="hint">(try: ${teachVerb('use', 'use', 'pipe mouth')}, or keep going north)</span>`);
      setBeacons(actor, [B_PIPE, B_NORTH]);
      escortTalk(actor, zone, 'pipe');
    } else {
      out(actor, `<span class="ambient">On the north side a pipe hangs in the air, its mouth shut behind a steel shutter. Green fluid weeps out under the bottom slat.</span>`);
      setBeacons(actor, []);
      architectSpeaks(actor);
    }
  } else if (zone === Z_CLONEVAT && templateOf(from) === Z_COLLAPSE && !actor._skippedIntro) {
    // Out the other side: the prologue stops steering. Everything it lit goes dark.
    setBeacons(actor, [], null);
    beaconClear(actor.id);
    // Out for good: written now, not at logout. A dropped socket or a redeploy skips the clean-logout checkpoint, the row
    // still says the Collapse, and its relog_to would put a player who'd reached the vat back at the cold open.
    raise(actor, F_OUT).catch(() => {});
    query('UPDATE players SET current_zone=$1 WHERE id=$2', [Z_CLONEVAT, actor.id]).catch(() => {});
    // the attendant sees you off, as you go down (it's speech, so it's voiced over the ride)
    attendantSays(actor, `"Good luck down there! I mean that!"`);
    introLater(actor.id, () => attendantSays(getLivePlayer(actor.id) || actor, `"And don't worry! This won't be the last time you see me. It never is!"`), 2600);
    slideIntoVat(actor);
  }
});

// THE PIPE (client/game/js/panels/pipe-slide.js): on the visual rung you slide down a corrugated tube in a rush of vat
// fluid and drop into the vat, and the wake waits for the splash. The other rungs wake at once, as they always did.
// The client only plays the picture; the move has already happened.
function slideIntoVat(actor) {
  if (textMinigamesSync(actor)) { wakeInVat(actor); return; }
  sendToPlayer(actor.id, { type: 'pipe_slide', ms: PIPE_SLIDE_MS, you: actor.id, look: lookOfPlayer(actor), sex: actor.biological_sex === 'female' ? 'female' : 'male' });
  // the ride is the loading screen: the Clone Facility's 3-D view is opened now, under the slide, so it's built and
  // waiting when you splash down, and the wake's vat.emerging finds you already watching the room (it opens one only
  // for somebody who isn't). A beat after the move, so roomstage's own room_close for the Collapse goes first.
  introLater(actor.id, () => { const live = getLivePlayer(actor.id); if (live && live.current_zone === Z_CLONEVAT) emit('roomstage.open', { player: live, world: true }); }, PIPE_PRELOAD_MS);
  // the wake goes a beat before the slide ends, so the vat's cue is in when it fades off you, and it starts at your
  // landing: the slide was the trip down, so the vat doesn't fill and send you down its own tube again. It waits
  // for the client to say it can draw you (`vatready`), so NIGEL never says hello to a hall with no you in it
  VAT_WAIT.set(actor.id, { actor, ready: false, due: false });
  introLater(actor.id, () => vatWakeDue(actor.id), PIPE_SLIDE_MS - PIPE_WAKE_EARLY_MS);
}

const PIPE_PRELOAD_MS = 400;
const PIPE_SLIDE_MS = 31000;   // panels/pipe-slide.js RIDE_S (24 s, played slower): the run, the shaft, the bends, the fall and the hit
const PIPE_WAKE_EARLY_MS = 900;
const PIPE_LANDED_MS = 7400;   // client/game/js/panels/room-vatcycle.js VAT_CYCLE.tube: the body in the fluid
// THE WAKE WAITS FOR YOUR BODY. The vat's cue starts the third-person shot of you and NIGEL, and his hello and the text
// run on the same clock, so on the visual rung the wake waits at the slide's end till the client says the hall and your
// figure are built (`vatready`, freelook-view.js owVatReadyTick, which shows a loading card over any wait). Ready early,
// it goes at the slide's end as it always did. The client never saying so (an old client, a broken build) costs
// VAT_READY_CAP_MS and no more. RAM only.
const VAT_WAIT = new Map();   // player id -> { actor, ready, due }
const VAT_READY_CAP_MS = 25000;   // (the client also waits for its ride to reach its hold, which can start late)
function vatWakeGo(id) {
  const w = VAT_WAIT.get(id);
  if (!w) return;
  VAT_WAIT.delete(id);
  wakeInVat(getLivePlayer(id) || w.actor, PIPE_LANDED_MS);
}
function vatWakeDue(id) {
  const w = VAT_WAIT.get(id);
  if (!w) return;
  w.due = true;
  if (w.ready) vatWakeGo(id);
  else introLater(id, () => vatWakeGo(id), VAT_READY_CAP_MS);
}
async function cmdVatReady(_args, _raw, player) {
  const w = VAT_WAIT.get(player.id);
  if (!w) return null;
  w.ready = true;
  if (w.due) vatWakeGo(player.id);
  return null;
}
// THE GANTRY'S HELLO. A first clone's vat cycle stops for GANTRY_HOLD_MS with the gantry swung out in front of the glass
// (room-vatcycle.js atOf, HOLD_AT), so you meet it before it dresses you. It's a servant, glad of the work.
const GANTRY_HOLD_MS = 9000, GANTRY_HOLD_AT = 11300;   // VAT_CYCLE.drained + 300
// THE SOAK. After the slide the vat's clock also stops at VAT_SOAK_AT for VAT_SOAK_MS with the vat still full, so you
// hang in the goo looking out through it before the drain (room-vatcycle.js atOf, SOAK_AT; vat-goo-lens.js draws it).
const VAT_SOAK_MS = 3600, VAT_SOAK_AT = 9000;
// NIGEL (New-Issue Garment Equipping Liaison) is the gantry's name. It speaks with a British accent and never spells
// the acronym out to the player.
const GANTRY_HELLO = [
  [0, `"Oh! Hello, hello. Welcome back. Mind the drip, you're still a little fresh."`],
  [2800, `"NIGEL, at your service! Do hold still, please!"`],
  [5600, `"Arms up for me, if you can manage it. Lovely. Most people scream at this bit, you know. You're doing ever so well."`],
];
const gantrySays = (player, line) => sendToPlayer(player.id, npcSay('NIGEL', line, { to: 'you' }));
// `skip`: how far into the vat's cycle you arrive (ms), so the words keep time with the picture
function wakeInVat(actor, skip = 0) {
  {
    const hold = skip > 0 ? GANTRY_HOLD_MS : 0;   // only after the slide: the text rungs wake at once, as ever
    const soak = skip > 0 ? VAT_SOAK_MS : 0;
    const at = (ms) => Math.max(0, ms - skip) + (ms > VAT_SOAK_AT ? soak : 0);
    const say = (ms, line) => introLater(actor.id, () => { const live = getLivePlayer(actor.id); if (live) gantrySays(live, line); }, ms);
    if (hold) {
      for (const [ms, line] of GANTRY_HELLO) say(at(GANTRY_HOLD_AT) + ms, line);
      say(at(13200) + hold - 600, `"There we are. Snug as anything. The shoes are on the house, I insist."`);
      say(at(16600) + hold - 900, `"Off you go, then. Do come back and see me. Well, try not to. But if you do, I'll be right here."`);
    }
    out(actor, `<span class="clone-vat-message">You wake. There's a floor now, cold and real, and a body on it that's yours, and it already aches. The vat behind you hisses shut. The between is gone. Somewhere far above, an algorithm notes that its very large number is, once again, correct.</span>`);
    firstClothing(actor, skip, hold, soak);
    // the room's picture of it, as any respawn has it (plugins/roomstage on vat.emerging): down a tube into a release
    // vat with the camera in it, dressed by the gantry, stood out of its front. firstClothing's words run on the same
    // clock (gameLoop.js VAT_ASSIMILATE_MS, VAT_DRESS_MS).
    emit('vat.emerging', { actor, zone: actor.current_zone, t0: Date.now() - skip, hold, soak });
    // the first wake (nothing plays music on it; the vat is quiet)
    emit('prologue.woke', { actor });
  }
}

// The first emergence from the vat plays the same body-assimilation and dressing-
// robot beats a respawn gets (see scheduleVatEmergence in gameLoop.js) — but the
// very first clone is on the house, so no cloning bill prints. Timings mirror the
// respawn sequence so the two feel like the same machine.
function firstClothing(actor, skip = 0, hold = 0, soak = 0) {
  // past the soak and the gantry's hello the picture runs late by each (wakeInVat), and the words with it
  const at = (ms) => Math.max(0, ms - skip) + (ms > VAT_SOAK_AT ? soak : 0) + (ms > GANTRY_HOLD_AT ? hold : 0);
  // The one thing the copy MUST keep in step with the original: the naked window.
  // A first clone is bare from the moment it hits the floor until the gantry
  // dresses it, and the surveillance scan runs on its own tick — so without this
  // a brand-new player, whose first five seconds of the game are being dressed by
  // a machine against their will, got booked for indecent exposure for it. Cleared
  // only once the equips have LANDED, plus a grace window (see gameLoop.js).
  actor._vatDressing = true;
  introLater(actor.id, () => {
    out(actor, `<span class="clone-vat-message">Your new body reports in, one seam at a time. Nerve endings find their sockets and report cold, ache and the dumb weight of your own hands. Muscle remembers what it's for. You're meat again.</span>`);
  }, at(9600));
  introLater(actor.id, async () => {
    let grace = 4000;
    // Named by the engine, never here: the vat suit follows the weather, so a list
    // typed into this file is a promise the gantry stops keeping in October.
    let outfit = 'underwear, a vat suit, a pair of shoes';
    try {
      const { equipStarterOutfit, VAT_DRESS_GRACE_MS, starterOutfitPhrase } = await import('../../server/engine/gameLoop.js');
      grace = VAT_DRESS_GRACE_MS ?? grace;
      await equipStarterOutfit(actor.id, actor.biological_sex || 'male');
      outfit = starterOutfitPhrase();
    } catch (e) {
      console.error('[prologue] starter outfit failed:', e.message);
    } finally {
      // Always released, even if the equips threw — a stuck `_vatDressing` would
      // make a player permanently immune to the charge, which is a worse bug than
      // the one this fixes.
      introLater(actor.id, () => { actor._vatDressing = false; }, grace);
    }
    out(actor, `<span class="clone-vat-message">A dressing gantry unfolds on too many arms and plants you upright in the lab. It sheathes you with the tenderness of an industrial press: ${outfit}. No invoice prints. The first clone, it seems, is free.</span>`);
  }, at(13200));
  // The place-name lands HERE and nowhere earlier: the cold open alludes to
  // Coldwater as history and the prologue refuses to name it, so the first time
  // the word attaches to somewhere you're standing is the moment you're standing
  // in it. A stencil on a wall — the world telling you, not a voice welcoming you.
  introLater(actor.id, () => {
    out(actor, `<span class="clone-vat-message">There's stencilling on the wall opposite, half-scoured by whatever they wash this room down with. You read it twice before it means anything. <b>COLDWATER BASIN: RESIDENT REINSTATEMENT</b>. Under it, in letters twice the size, in the flat voice of a thing that has printed it ten million times: <b>WELCOME BACK</b>.</span>`);
  }, at(16600));
  // ── The tablet ──
  // The device arrives HERE and nowhere earlier. Everything before this room is a
  // corridor with no floor, and a player standing in it holding a city services
  // terminal was the one thing in the prologue that came from nowhere; now the
  // reinstatement machine issues it, along with everything else it issues. The
  // client turns its tablet controls on off the back of this (`tablet_access`) and
  // pops the chip in the smart bar (`tablet_offer`) — see client/game/js/panels/
  // smartbar.js — so the tutorial is something the player CHOOSES to take, not a
  // walkthrough that opens over the top of the room they just woke up in.
  introLater(actor.id, async () => {
    await raise(actor, F_TABLET);
    out(actor, `<span class="clone-vat-message">A hatch coughs open at hip height and something slides out of the wall at you, hard enough that catching it isn't really optional: a slab of scuffed grey glass, warm on one side, a hairline crack across the corner that somebody has decided is within tolerance. Your name is already on it. Your <b>tablet</b>. Issued, apparently, to whoever ends up wearing this body.</span>`);
    out(actor, `<span class="ambient">It wakes when I touch it, and it seems to think I'll know what to do with it.</span> <span class="hint">(it's in your bar, bottom left, or type <b>tablet</b> any time)</span>`);
    tabletAccess(actor, true);
    // The chip in the bar opens a walkthrough of the tablet SHELL, which a player
    // at the `log` rung never gets — `tablet` hands them a typed index instead
    // (plugins/tablet/index.js). Same offer, written out, and it doesn't expire
    // after 25 seconds the way the chip does.
    if (loggedPanelsSync(actor)) {
      out(actor, `<span class="hint">${cmdLink('tutorial tablet', 'tutorial tablet')} walks you through what's on it.</span>`);
    } else {
      sendToPlayer(actor.id, { type: 'tablet_offer' });
    }
    // Backstop: the chip and its walkthrough are both optional and both live on the
    // client, so the poster beat can never be allowed to depend on them. If nothing
    // has answered by now, point at the wall anyway — this is the only beat in the
    // whole prologue that tells a new player where to GO.
    introLater(actor.id, () => pointAtAdvert(getLivePlayer(actor.id) || actor), ADVERT_FALLBACK_MS);
  }, at(19400));
}

// The tablet the vat issues you, and the client's permission to draw its controls.
// A flag rather than an item because the tablet has never been an item — it's the
// second half of the interface (plugins/tablet/), and this is the record of the
// moment it turned up. Nothing outside the prologue reads it: the refusal in
// plugins/tablet/index.js is keyed off the ZONE, so a character who predates this
// beat is unaffected.
const F_TABLET = 'tablet_issued';
function tabletAccess(player, has) {
  if (player) sendToPlayer(player.id, { type: 'tablet_access', has: !!has });
}

// ── No weather, no clock ─────────────────────────────────────────────────────
// The corridor is not a place. A HUD reading "☁ 14°C · light rain · 03:42" over a
// room with no floor tells a brand-new player that the metaphysical space they're
// standing in is really just an interior tile in Coldwater — the loudest immersion
// break in the whole prologue. So the client is told to drop the weather readout
// entirely and scramble the time for as long as the zone carries `flags.prologue`
// (client/game/js/panels/environment.js → setEnvUnreal). Keyed off the ZONE flag,
// exactly like tabletAccess, so a new prologue room needs no code here; sent in
// both directions unconditionally because the client boots assuming real weather.
// `pack`: the Starter Gear bag is torn, so the Pack button shows in the intro's otherwise bare corner (foot-dock.js).
async function envUnreal(player, unreal) {
  if (!player) return;
  const pack = unreal ? await isSet(player, F_GEAR_TORN).catch(() => false) : false;
  sendToPlayer(player.id, { type: 'env_unreal', unreal: !!unreal, pack: !!pack });
}

// The same rule for the body. A room with no weather can't be cold either: without this a
// new player, naked until the vat dresses them, read as standing bare in a 20°C room and
// was told "You start to shiver." before taking a step. Keyed off the zone flag, like the
// HUD, so a new corridor room needs no code. The engine's drift and frostbite both ask.
const isCorridorZone = (zoneId) => !!getZone(zoneId)?.flags?.prologue;
registerClimateExemption(isCorridorZone);

// The tablet controls are hidden for anyone standing in the corridor, and shown
// again the moment they aren't — on every login, not just the first, so a player who
// closes the tab mid-prologue and comes back doesn't return to a bar that offers a
// device they don't have yet. Sent unconditionally in both directions because the
// client boots assuming it HAS a tablet (every existing character does).
on('player.login', async ({ id }) => {
  const player = getLivePlayer(id);
  if (!player) return;
  const inCorridor = !!getZone(player.current_zone)?.flags?.prologue;
  tabletAccess(player, !inCorridor);
  envUnreal(player, inCorridor);
  // the void rooms you've already been let on to are drawn again after a reconnect (onward: the client forgets them)
  // (not in the Inbetween: a login there shuts every door again, resetIntroDoors, and racing it would reopen them)
  if (inCorridor && templateOf(player.current_zone) !== Z_INBETWEEN) {
    const [a, b, c] = await Promise.all([isSet(player, F_ALIGNED), isSet(player, F_BROADCAST), isSet(player, F_COLLAPSE)]);
    if (a) onward(player, 'inbetween_onward');
    if (b) onward(player, 'lattice_onward');
    if (c) onward(player, 'broadcast_onward');
    // after the room's drawn again, the X-90 back in your hand if you hadn't used it
    setTimeout(() => restoreHolocaster(getLivePlayer(id)).catch(() => {}), 3000);
  }
  // Recovery: the chip, its 25s timer and the advert backstop are all timers, and
  // timers die with the connection. A player who closed the tab in the ten seconds
  // between the tablet arriving and answering the chip would otherwise come back to
  // a vat with nothing pointing anywhere. They have had their tablet; give them the
  // signpost. Flag-guarded, so it cannot double up on someone who already got it.
  if (templateOf(player.current_zone) === Z_CLONEVAT && await isSet(player, F_TABLET)) {
    setTimeout(() => pointAtAdvert(getLivePlayer(id) || player), 4000);
  }
});

// ── The advert ──
// The LAST beat of the prologue, and the only one that points at somewhere to go. A
// player standing in the vat with a bat, a helmet and ₵100 has no idea that anything
// in this city wants them — Rusty's poster is the first thing that does, and it is
// already on this wall (furn_poster_otoole_surplus). The beat just makes sure it's
// SEEN: an ambient nudge, the `read` verb taught with the usual shimmer, and a
// ripple on the poster's own link up in the room pane, so the nudge exists in both
// places a new player might be looking.
//
// It waits for the tablet walkthrough to be over (or declined — see `tabletdone`),
// because these are the same two lines of the log: a poster nudge delivered under a
// spotlight overlay is a poster nudge nobody reads.
//
// The nudge names the STAKES rather than the errand. "There is a poster" is a
// piece of scenery; "you have ₵100, you will need to eat, and nobody is coming"
// is a reason to walk across a room. Everything a new player does for the next
// hour is paid for out of that number.
const F_ADVERT = 'prologue_advert_nudged';
const F_ADVERT_READ = 'prologue_advert_read';
const ADVERT_FALLBACK_MS = 210000;   // ~3.5 min: a first-timer can read every tour card
const ADVERT_AUTOREAD_MS = 40000;    // if the nudge goes unanswered, read it FOR them
async function pointAtAdvert(actor) {
  if (!actor || templateOf(actor.current_zone) !== Z_CLONEVAT) return;
  if (await isSet(actor, F_ADVERT)) return;
  await raise(actor, F_ADVERT);
  out(actor, `<span class="ambient">The credits in your pocket are the only credits there are. Nobody is sending more. In a day or two you'll be hungry, and in a week somebody will want rent, and neither of those things cares that you were decanted this morning.</span>`);
  out(actor, `<span class="ambient">Something on the wall by the door is trying very hard to get your attention. It's doing this the way a man with no budget does it: a paper advert, hand-pasted, hung crooked, with a photograph of somebody's face on it roughly four times life size. The word under the face is WORK.</span>`);
  out(actor, `<span class="ambient">Maybe I should ${teachVerb('read', 'read', 'advert')} it.</span>`);
  pointAt(actor.id, 'read', 'advert');
  // Backstop for the whole prologue: this is the ONLY beat that tells a new
  // player where to go, so it cannot be allowed to depend on them typing
  // anything. If the nudge goes unanswered, read the thing for them — a player
  // stalled in an empty room with no destination is the failure this exists to
  // prevent, and being handed a poster you were already staring at costs nothing.
  introLater(actor.id, () => autoReadAdvert(getLivePlayer(actor.id) || actor), ADVERT_AUTOREAD_MS);
}

// The read-it-for-them path. Same two halves as the verb (the poster's own text,
// then the offer), phrased as the character's eye drifting back to it rather than
// as a command they didn't type.
async function autoReadAdvert(actor) {
  if (!actor || templateOf(actor.current_zone) !== Z_CLONEVAT) return;
  if (await isSet(actor, F_ADVERT_READ)) return;
  await raise(actor, F_ADVERT_READ);
  const seen = await cmdExamine('advert', actor, () => {});
  if (!seen || seen.type === 'error') return;
  out(actor, `<span class="ambient">There's nothing else in here to look at, so I look at it properly.</span>`);
  out(actor, seen.message);
  offerTwocellDirections(actor);
}

// The offer: a ten-minute walk, and why it's worth taking. Deliberately a
// QUESTION with two buttons rather than a route silently appearing on the map. A
// new player who has been steered down a one-way corridor for ten minutes should
// be asked, once, whether they want to be steered again — and be able to say no.
function offerTwocellDirections(player, delay = 400) {
  const dest = getZone(Z_TWOCELL_TILE);
  if (!dest) return;
  introLater(player.id, () => out(player, `<span class="ambient">The address is at the bottom, under the picture. It's a ten-minute walk. Rusty O'Toole pays for work, and paid work is food, and enough of it is a door you can lock behind you. That's the entire plan, for now.</span> ` +
    // Yes routes AND sets off (the `!go` flag) — the question has already been
    // asked here, so the gps prompt asking it a second time would be a nag.
    `<span class="action-link prompt-link" data-raw-cmd="gps ${dest.name} !go" data-label="walk to O&#39;Toole&#39;s Surplus">Show me the way</span> ` +
    `<span class="action-link prompt-link prompt-link-ghost" data-client-cmd="echo Suit yourself." data-label="no thanks">Not now</span>`), delay);
}

// ── Reading the advert offers you the way there ──────────────────────────────
// `read` is registered UNGATED (same trick as readHolosign): it must never
// advertise itself as a second action on the poster's room link, because
// `examine` is the one door and this is a quiet alias behind it. Self-gates on
// zone + target and returns undefined for everything else, so the global `read`
// still belongs to bulletins and job boards.
const Z_TWOCELL_TILE = 'zone_district_920_903';   // the O'Toole's Surplus facade
const namesAdvert = (t) => /\b(advert|advertisement|poster|two.?cell|supply|grady|o.?toole|surplus|rusty)\b/.test(t);

async function readTwocellAdvert(args, raw, player, broadcast) {
  const target = args.join(' ').toLowerCase();
  if (!namesAdvert(target)) return undefined;
  if (templateOf(player.current_zone) !== Z_CLONEVAT) return undefined;

  const seen = await cmdExamine(target, player, broadcast);
  // Only offer directions if that actually resolved to something readable —
  // otherwise "read supply" against a missing poster would answer with an error
  // AND an offer to walk somewhere, which is nonsense.
  if (!seen || seen.type === 'error') return seen;

  // Read on purpose — the auto-read backstop stands down.
  await raise(player, F_ADVERT_READ);
  offerTwocellDirections(player);
  return seen;
}

// The welcome script — timed, styled, and unstoppable: it runs on its own timers,
// so standing up doesn't halt it (per design). Ends by dropping the starter kit
// to the floor and opening the way to The Collapse.
function playBroadcast(player) {
  // THE TELEVISION: a word a beat, each one an order, then it loses its mind. The Architect's own words (welcome, the
  // plan, free will, "behave as you would") are said to your face at the pipe (architectSpeaks, the Collapse).
  // fetch the siren recording now, so it's decoded long before DON'T PANIC sets it off
  const sirenIds = SFX.raidSiren.config.layers.map((l) => l.sample).filter(Boolean);
  if (sirenIds.length) sendToPlayer(player.id, { type: 'audio_preload', ids: sirenIds });
  const W = (w) => `<span class="broadcast-line tv-word">${w}</span>`;
  const WORDS = ['EAT', 'DRINK', 'MAKE MONEY', 'PAY RENT', 'KILL', 'DIE', 'REPEAT'];
  const TV_PACE = 2 / 3;   // the set's beat timing; 2 was three times too slow (2026-12-02)
  const WORD_MS = 1300 * TV_PACE;
  // He's had his line (the posture handler) and steps out from in front of the set; then it comes on.
  const LEAD = 4200, W0 = LEAD + 2400;
  const beats = [
    { at: LEAD, kind: 'on', html: `<span class="broadcast-line">The old television in front of the chair comes on by itself. It isn't plugged in. Big white letters fill the glass, one word at a time.</span>`, cue: SFX.screenWake },
  ];
  // REPEAT means it: the run goes round three times, quicker each time, thump and all. The third time it sticks on
  // REPEAT, says it three times, and blurts DON'T PANIC
  // Each run is louder and shakes harder (`run` rides to the client); the closing three REPEATs drag out slow.
  const RUNS_MS = [WORD_MS, 1050 * TV_PACE, 850 * TV_PACE], REPEAT_SLOW_MS = 1900;
  let t = W0;
  RUNS_MS.forEach((ms, run) => {
    const last = run === RUNS_MS.length - 1;
    const words = last ? [...WORDS, 'REPEAT', 'REPEAT'] : WORDS;
    words.forEach((w, i) => {
      const slow = last && i >= words.length - 3;
      beats.push({ at: t, kind: 'word', run, big: slow || undefined, text: w, html: W(w), cue: SFX.voiceLine, gain: (w === 'DIE' ? 1.15 : 0.8) * (1 + run * 0.25) * (slow ? 1.1 : 1) });
      t += slow ? REPEAT_SLOW_MS : ms;
    });
  });
  // DON'T PANIC lands a beat after the last slow REPEAT; then it glitches without let-up (DIE, DON'T PANIC, colour
  // bars, round and round) until it dies, and the footfalls follow close behind
  const PANIC_AT = t - 1100, GLITCH_AT = PANIC_AT + 1300, DIE_AT = GLITCH_AT + 4200;
  beats.push({ at: PANIC_AT, kind: 'panic', text: "DON'T PANIC", html: W('DON&#39;T PANIC'), cue: SFX.voiceLine, gain: 1.2 });
  // then it loses its mind for a long while, and only then dies
  beats.push({ at: GLITCH_AT, kind: 'glitch', html: `<span class="broadcast-line">The picture breaks up. Colour bars, half a face, the words again backwards, snow, all of it at once and none of it holding still.</span>`, cue: SFX.screenDeath, gain: 0.8 });
  beats.push({ at: DIE_AT, kind: 'die', html: `<span class="broadcast-line">The set screams, a high whine that goes up and up, and it won't stop: DIE, DON'T PANIC, colour bars, round and round.</span>`, cue: SFX.screenDeath, gain: 1.1 });
  // something enormous walks in: five footfalls, each nearer, each shaking the room, and only then the head
  const STEP0 = DIE_AT + 1700, STEPS = [0, 1300, 2500, 3600, 4600];
  STEPS.forEach((d, i) => beats.push({ at: STEP0 + d, kind: 'step', html: i === 0 ? `<span class="broadcast-line">BOOM. The floor jumps under the chair.</span>` : i === STEPS.length - 1 ? `<span class="broadcast-line">BOOM. Right on top of you. Then nothing.</span>` : `<span class="broadcast-line">BOOM.</span>`, cue: SFX.giantStep, gain: 0.65 + i * 0.12 }));
  // the head comes down through the ceiling, looks down at you and says its piece (client architect-head.js); you look up
  const HEAD_AT = STEP0 + STEPS[STEPS.length - 1] + 1600;   // a beat of quiet after the last footfall
  beats.push({ at: HEAD_AT, kind: 'head', html: `<span class="broadcast-line">You look up. The ceiling opens like an eye, and down through it comes a head, a face as wide as the room, made of nothing but cyan lines. It stops above you and looks down.</span>`, cue: SFX.screenWake, gain: 1.1 });
  const lines = ARCH_LINES.map((l) => l.replace(/^"|"$/g, ''));
  ARCH_LINES.forEach((line, i) => beats.push({ at: HEAD_AT + ARCH_DESCEND_MS + ARCH_AT[i], kind: 'line', html: `<span class="broadcast-line">The head speaks, and the floor shakes with it: ${archPlain(line)}</span>`, cue: SFX.voiceLine, gain: i === ARCH_LINES.length - 1 ? 1.2 : 0.8 }));
  beats.push({ at: HEAD_AT + ARCH_DESCEND_MS + ARCH_SPEECH_MS, kind: 'line', html: ARCH_LAUGH_LINE });   // no cue: the laugh is the client's voice
  introLater(player.id, () => { const p = getLivePlayer(player.id); if (p && templateOf(p.current_zone) === Z_BROADCAST) sendToPlayer(p.id, { type: 'architect_head', lines, reads: ARCH_READS, descend: ARCH_DESCEND_MS, at: ARCH_AT, speech: ARCH_SPEECH_MS, laugh: ARCH_LAUGH_MS, gloss: ARCH_GLOSS }); }, HEAD_AT);
  const tvEnd = DIE_AT + 2200;   // the set's own picture ends with the dot
  // the head goes up as its laugh starts (architect-head.js, a 2.2 s rise) and the laugh trails after it, so the shot
  // and the pod wait for the head, not the laugh (2026-12-04: they waited the whole 22 s laugh out)
  t = HEAD_AT + ARCH_DESCEND_MS + ARCH_SPEECH_MS + ARCH_GONE_MS + 1500;
  // Once you're in the chair you stay in it until the head has been and gone (posture verbs refuse; RAM only).
  holdPosture(getLivePlayer(player.id) || player, t, `You try to get up. Your legs won't have it. Whatever this is, it isn't finished with you.`);
  // the picture on the set itself (client panels/tv-words.js), the camera's moves, and where he steps to: off to the side
  sendToPlayer(player.id, { type: 'tv_words', beats: beats.map(({ at, kind, text, run, big }) => ({ at, kind, text, run, big })), headEnd: t - 1500, tvEnd });
  // it has said its piece here; the door and the pipe's shutter go up when the gear is out of the pod (tearGearBag)
  // SOUND. The bed starts BEFORE the first word, so the room already feels wrong by the time the screen admits it's
  // there, and climbs word by word.
  introLater(player.id, () => { startLoop(player, SFX.voiceBed); rideLoop(player, SFX.voiceBed.id, 0.35, 2.4); }, LEAD - 1500);
  for (const b of beats) introLater(player.id, () => out(player, b.html), b.at);
  playSoundscript(player, beats.filter((b) => b.cue).map((b) => ({ at: b.at - (b.cue === SFX.voiceLine ? 200 : 0), def: b.cue, gain: b.gain ?? 1 })));
  // each word lands with a thump, the giant steps in small, heavier down the list
  playSoundscript(player, beats.filter((b) => b.kind === 'word' || b.kind === 'panic').map((b, i) => ({ at: b.at, def: SFX.wordThump, gain: b.kind === 'panic' || b.big ? 1.25 : Math.min(1.1, (0.45 + i * 0.02) * (1 + (b.run || 0) * 0.35)) })));
  // the glitch keeps cracking: a screen-death hit every so often from the glitch to the die, louder as it goes
  const crackles = [];
  for (let at = GLITCH_AT + 700, k = 0; at < DIE_AT - 300; at += 650 + (k * 137) % 300, k++) crackles.push({ at, def: SFX.screenDeath, gain: 0.5 + k * 0.08 });
  playSoundscript(player, crackles);
  // DON'T PANIC sets off an air raid siren, which wails on under everything the head says and fades as it finishes
  const panicAt = beats.find((b) => b.kind === 'panic').at, speechEnd = HEAD_AT + ARCH_DESCEND_MS + ARCH_SPEECH_MS;
  introLater(player.id, () => { startLoop(player, SFX.raidSiren); rideLoop(player, SFX.raidSiren.id, 0.7, 1.2); }, panicAt);
  introLater(player.id, () => rideLoop(player, SFX.raidSiren.id, 0.35, 2.0), HEAD_AT + ARCH_DESCEND_MS - 2000);
  introLater(player.id, () => rideLoop(player, SFX.raidSiren.id, 0, 2.5), speechEnd);
  introLater(player.id, () => stopLoop(player, SFX.raidSiren.id), speechEnd + 3000);
  // the bed climbs word by word and run by run
  beats.filter((b) => b.kind === 'word').forEach((b, i) => introLater(player.id, () => rideLoop(player, SFX.voiceBed.id, Math.min(1, 0.4 + i * 0.03 + b.run * 0.15), 0.6), b.at - 300));
  introLater(player.id, () => rideLoop(player, SFX.voiceBed.id, 0, 2.0), tvEnd - 2400);
  introLater(player.id, () => stopLoop(player, SFX.voiceBed.id), tvEnd + 1200);
  // After the last line: the kit hits the floor and the way opens.
  introLater(player.id, async () => {
    try {
      if (await isSet(player, F_GEAR_READY)) return; // a prior playback already finished: don't open the pod twice
      // The kit is in the pod (gearbag below), and the door north stays shut until it's taken (tearGearBag opens it).
      openGearCabinet(player);
      // …and the record of what you just watched. Volume I of the CODEX is handed
      // over whole here rather than earned, because the player has already seen
      // it — the cold open IS that volume, cut to thirty seconds. Everything in
      // Volume II is still sealed, and is learned out there.
      try {
        const { grantVolume } = await import('../tablet/codex-app.js');
        await grantVolume(player, 'quiet');
        // Filed, not handed over on a screen: there is no tablet in this corridor
        // (it's issued at the vat), so the volume waits in the record until there's
        // something to read it on.
        out(player, `<span class="ambient">Something else arrives with no sound at all: a document, filed under your name, waiting until you have something to read it on.</span> <span class="hint">(it'll be in your CODEX the moment you have a device; <b>codex</b> opens it)</span>`);
      } catch (e) {
        console.error('[prologue] codex grant failed:', e.message);
      }
      const zone = getZone(getLivePlayer(player.id)?.current_zone || player.current_zone);
      if (zone) sendToPlayer(player.id, { type: 'look', message: await describeZone(zone, player), zone: zone.id, minimap: getMinimapData(zone.id, 8, player) });
    } catch (e) {
      console.error('[prologue] broadcast kit drop failed:', e.message);
    }
  }, t + 400);
  // The pod opens while the head is still cackling its way up, so his line about it is said under the laugh. Once the
  // laugh has stopped he says it again where it can be heard: the bag first, then the door (or just the door, if
  // you've already torn the bag open).
  introLater(player.id, async () => {
    const p = getLivePlayer(player.id);
    if (!p || templateOf(p.current_zone) !== Z_BROADCAST) return;
    if (await isSet(p, F_GEAR_TORN)) attendantSays(p, `"Right, that's over. You've got your gear, so it's through the door!"`);
    else if (await isSet(p, F_GEAR_READY)) attendantSays(p, `"Right, that's over. Get your starter pack out of the pod, then head through the door!"`);
  }, speechEnd + ARCH_LAUGH_MS + 800);
}

// ── First blood → Rusty's chair ──────────────────────────────────────────────
// The one tutorial beat that lands AFTER the vat: the game never says out loud
// that sitting heals you. Rusty does, once, the first time you walk back into
// his shop having killed something. Two flags — one records that you've fought,
// one that he's said his piece — so the tip can't fire before the fight or twice
// after it. Sitting itself is the interactions plugin's `sit`; the HP regen is
// the engine's (see docs/systems-posture.md). Nothing here touches either.
const Z_TWOCELL     = 'zone_otoole_interior';
const F_FIRST_BLOOD = 'grady_first_blood';   // player has won a fight
const F_SEAT_TIP    = 'grady_seat_tip';      // Rusty has given the sit-to-heal tip

on('enemy.killed', async ({ actor }) => {
  if (!actor?.id) return;
  if (await isSet(actor, F_FIRST_BLOOD)) return;
  await raise(actor, F_FIRST_BLOOD);
});

on('zone.entered', async ({ actor, zone }) => {
  if (!actor || zone !== Z_TWOCELL) return;
  if (!(await isSet(actor, F_FIRST_BLOOD))) return;
  if (await isSet(actor, F_SEAT_TIP)) return;
  await raise(actor, F_SEAT_TIP);
  introLater(actor.id, () => {
    out(actor, `<span class="ambient">Rusty takes one look at you and points at the old armchair by the radiator. "Sit down before you fall down. Stay off your feet a while and your body does the mending. Cheapest medicine in the Basin, and I can't charge you for it."</span>`);
  }, 1200);
  introLater(actor.id, () => {
    out(actor, `<span class="ambient">Maybe I should ${teachVerb('sit', 'sit', 'sagging vinyl armchair')} and let it mend.</span>`);
    pointAt(actor.id, 'sit', 'sagging vinyl armchair');
  }, 8000);
});

// ── The interface tour ───────────────────────────────────────────────────────
// The only out-of-fiction beat in the prologue: a first-time player is asked
// once whether they've played a multiplayer text game before, and if not the
// client walks them round the UI (spotlight + shimmer + a card per region; see
// client/game/js/panels/tour.js). The server's whole job is the memory of it —
// two flags, so the offer doesn't repeat on another browser — plus the verb
// that replays the tour on demand.
const F_TOUR_ASKED = 'tour_asked';   // the question has been put to them
const F_TOUR_TAKEN = 'tour_taken';   // they finished (or started) the walkthrough

// ── The same tour, spoken ────────────────────────────────────────────────────
// At the `log` rung the client's tour is worse than nothing: it spotlights the
// room pane (aria-hidden and collapsed at that rung — presentation.js) and the
// tablet shell (never built; `tablet` returns a typed index instead), so a
// player who cannot see it is walked round furniture that isn't in the room.
// So the bottom rung gets its own walkthrough, written out, and it teaches the
// DIFFERENT things — because the interface it is describing is different.
//
// The load-bearing one is `look`. On a move, only the vital lines reach the log
// (arrivalRoom in server/engine/room-brief.js: zone name, light, hazards,
// enemies) and the description, the furniture and the ambience are dropped. An
// explicit `look` is exempt and prints the room in full — see the type:'look'
// branch of stampToLog in server/index.js. Nothing anywhere said so, which left
// the one player who most needed the full description believing the four lines
// they heard were all there was.
//
// Self-paced, not timed: the visual tour waits for a click per card, so this
// waits for `tutorial done` — the same verb, releasing the same held-back
// arrival prose. TOUR_FALLBACK_MS still covers a player who answers nothing.
const cmdLink = (cmd, label) =>
  `<span class="action-link" data-action="cmd" data-cmd="${escAttr(cmd)}">${label || cmd}</span>`;

// ⚠ A CLIENT VERB IS NOT A COMMAND LINK. `auto` is handled in
// client/game/js/input.js and never reaches the socket, so the ordinary
// `data-action="cmd"` link above would send it and the server would answer
// `Unknown command` — a taught verb that fails on the one click it advertises.
// `data-client-cmd` is the route handleActionLinkClick hands to
// handleClientCommand instead (the same one the auto-walk y/n prompt uses).
const clientLink = (cmd, label) =>
  `<span class="action-link" data-client-cmd="${escAttr(cmd)}">${label || cmd}</span>`;

function logTourOffer(player) {
  out(player, `<span class="msg-system">You're in text mode, so here's the offer in text: a short walkthrough of how this game reads and how you type at it. `
    + `${cmdLink('tutorial yes', 'tutorial yes')} to take it, ${cmdLink('tutorial no', 'tutorial no')} if you've played a MUD before.</span>`);
}

const LOG_TOUR = [
  `<b>The room, and the two sizes of it.</b> When you walk into somewhere new you get the short version: the name of the place, how dark it is, anything about to hurt you, and anyone waiting. That's deliberate: it keeps a hallway from being twelve lines every step. The long version is always one word away. Type ${cmdLink('look')} and you get the room in full: what it looks like, what's in it, what you can sit on. Do it in any room you actually care about.`,
  `<b>Getting closer.</b> ${cmdLink('examine', 'examine &lt;thing&gt;')} (a person, an item, a door, a machine) tells you what it is and, at the end, what you can do with it. If a line ever leaves you thinking "and now what", examine the thing it named.`,
  `<b>Also here.</b> Items, corpses, vendors, furniture and doorways get folded into one line that starts "Also here:". It's a list of nouns you can examine, take or use. Nothing is ever hidden from you by being folded up; ${cmdLink('look')} unfolds all of it.`,
  `<b>Moving.</b> Directions are the verbs: <b>north</b>, <b>south</b>, <b>east</b>, <b>west</b>, and <b>n s e w</b> for short. The ways out are on the Exits line of every room, which you get on arrival and again from ${cmdLink('look')}. Buildings are entered by walking at them from the street.`,
  `<b>Your things and your body.</b> ${cmdLink('inventory', 'inventory')} (or <b>i</b>) is what you're carrying, ${cmdLink('gear')} is that plus what you're wearing, and ${cmdLink('score')} is you: health, hunger, thirst, money, the state you're in.`,
  `<b>The tablet.</b> The city issues you one shortly. In text mode it isn't a screen, it's a menu you type at: ${cmdLink('tablet')} lists it, and each app has a verb of its own: <b>map</b>, <b>bank</b>, <b>gear</b>, <b>quests</b>, <b>codex</b>. ${cmdLink('tablet verbs')} prints the whole list any time.`,
  `<b>Making it read better.</b> ${clientLink('accessibility')} on its own lists everything you can change about how this game reads: text size, typeface, how much motion there is, how much it beeps, and whether it reads itself aloud to you. Each one tells you exactly what to type to set it. It needs no tablet and works anywhere, which is the point: the switch that fixes the interface must not be inside the interface.`,
  `<b>When you're stuck.</b> ${cmdLink('help')} lists every command. Any verb the game teaches you it'll name in the line where you first need it. And you can leave text mode as easily as you entered it: ${cmdLink('displaymode visual', 'displaymode visual')} turns the panels back on.`,
];

function speakLogTour(player) {
  out(player, `<span class="msg-system">The walkthrough. Eight things, then you're on your own.</span>`);
  for (const line of LOG_TOUR) out(player, `<span class="hint">${line}</span>`);
  out(player, `<span class="msg-system">That's it. Type ${cmdLink('tutorial done', 'tutorial done')} when you've finished reading and the room will carry on. `
    + `${cmdLink('tutorial')} replays this whenever you want it.</span>`);
}

// The tablet half, offered at the vat where the device is issued. Same reason:
// the smartbar chip opens a walkthrough of a shell this player never sees.
//
// ⚠ THE ROUTE LINES LIVE HERE, NOT IN LOG_TOUR. Everything the game says about
// getting somewhere is said in map language — the quest objectives say "follow
// the green GPS line", Rusty bellows about a line on your map — and at this rung
// there is no map drawn to put a line on. The walking still works: `gps_route`
// is handled the same at every rung (client/game/js/dispatch.js), and the node
// payload that arms auto-walk is stored whatever is on screen, so `auto` is a
// real verb here and not a described one. It just had to be SAID, because the
// only places naming it point at a picture this player doesn't get.
//
// It belongs to the tablet half rather than the corridor tour because that is
// when it becomes true: the corridor is a one-way line of rooms with no map, no
// destination and no quest. The map and the first job both arrive with the
// device.
const LOG_TABLET_TOUR = [
  `${cmdLink('tablet')} prints the index: every app you've unlocked, one per line, with the verb that opens it.`,
  `You don't navigate it, you name it. <b>map</b> draws where you are, <b>bank</b> is your money, <b>gear</b> is what you're carrying and wearing, <b>quests</b> is what you've taken on, <b>codex</b> is what this city is and how it got that way, <b>calendar</b> is the date and your alarms.`,
  `<b>What you're meant to be doing.</b> ${cmdLink('quests')} lists every job you've accepted and what's still outstanding on each one, in order. When a line of the game leaves you wondering what comes next, that's the one to type. ${cmdLink('quest track', 'quest track &lt;name&gt;')} pins one so its route is the one being plotted.`,
  `<b>Being told where to go.</b> When a job wants you somewhere, the game plots a route to it and says how many stops away it is. You don't have to read a map to use it: type ${clientLink('auto')} and your character walks the route a step at a time, and ${clientLink('auto')} again stops. ${cmdLink('gps', 'gps &lt;place&gt;')} plots one to anywhere you can name. If a line ever tells you to hit AUTO or follow a green line, this is the thing it means.`,
  `${cmdLink('tablet verbs')} prints that list again at any moment, from anywhere, and works even if you go back to visual mode later.`,
];

function speakLogTabletTour(player) {
  out(player, `<span class="msg-system">The tablet, in text.</span>`);
  for (const line of LOG_TABLET_TOUR) out(player, `<span class="hint">${line}</span>`);
}

async function cmdTutorial(args, _raw, player) {
  const arg = (args[0] || '').toLowerCase();

  // Each of these is also the release valve on the held-back arrival prose (see
  // beginArrival): no tour → speak now, tour → speak when it ends. speakArrival
  // claims itself, so a replayed tutorial long after the fact is a no-op.
  if (arg === 'no') { // "yes, I've played text games" → never ask again
    await raise(player, F_TOUR_ASKED);
    speakArrival(player);
    return { type: 'system', message: `<span class="hint">Noted. No tour. Type <b>tutorial</b> any time if you want the interface walkthrough.</span>` };
  }
  if (arg === 'yes') { // they asked to be shown around
    await raise(player, F_TOUR_ASKED);
    // At the bottom rung nothing is running the tour but us — the client's
    // spotlight tour was never offered (see beginArrival). The prose still waits
    // for `done`, which the last line asks for.
    if (loggedPanelsSync(player)) { speakLogTour(player); return null; }
    return null; // the client is already running the tour; nothing to say — and the prose waits for `done`
  }
  if (arg === 'done') {
    await raise(player, F_TOUR_ASKED);
    await raise(player, F_TOUR_TAKEN);
    speakArrival(player);
    return { type: 'system', message: `<span class="hint">That's the interface. Everything else you learn by doing. (<b>help</b> lists the commands; <b>tutorial</b> replays this, <b>tutorial tablet</b> walks the tablet.)</span>` };
  }

  // `tutorial tablet` — the short walkthrough of the device, on its own. Fires
  // itself the first time the tablet is ever opened; this is the replay. No flag
  // raised: it isn't the interface tour and doesn't gate the arrival prose.
  if (arg === 'tablet') {
    if (loggedPanelsSync(player)) { speakLogTabletTour(player); return null; }
    sendToPlayer(player.id, { type: 'tour_tablet' });
    return null;
  }

  // Bare `tutorial` — replay it.
  await raise(player, F_TOUR_ASKED);
  if (loggedPanelsSync(player)) { speakLogTour(player); return null; }
  sendToPlayer(player.id, { type: 'tour_start' });
  return null;
}

// ── The cold open's two verbs ────────────────────────────────────────────────
// `introdone` is the client's echo, not something a player types (it's silent and
// harmless if they do). `intro` replays the sequence on demand — the same reason
// `tutorial` exists: a first impression you can't get back is a bad deal.
async function cmdIntroDone(args, _raw, player) {
  if (templateOf(player?.current_zone) === Z_INBETWEEN) await beginArrival(player);
  return null;
}

async function cmdIntro(args, _raw, player) {
  sendToPlayer(player.id, { type: 'intro_cinematic', skyline: coldwaterSkyline(), shore: coldwaterShore(),
    ...(loggedPanelsSync(player) ? { mode: 'log' } : {}) });
  return null;
}

// The client's echo when the tablet walkthrough ends — finished, skipped, or the
// chip in the bar ignored until it went away (25s, see smartbar.js). Like
// `introdone` it isn't something a player types, and is harmless if they do: the
// only thing it does is release the poster beat, which is flag- and zone-guarded.
// Everything about the walkthrough itself is client-side; this is the one wire back.
async function cmdTabletDone(args, _raw, player) {
  if (templateOf(player?.current_zone) === Z_CLONEVAT) await pointAtAdvert(player);
  return null;
}

// ── skipintro: straight out to the Clone Facility (local only) ──────────────
// For testing on a developer's own server: a new character skips the cold open, the corridor and the vat and stands in
// the Clone Facility as if they'd walked it, with what the walk hands out (the lattice's +1s and first IP, the starter
// kit, the vat's outfit, the tablet). No cinematic, no speech, no prods. Refused unless the DB is on this machine and
// NODE_ENV isn't production (new-player.js localRole's test), so prod can't reach it.
const skipIntroAllowed = () => dbIsLocal() && process.env.NODE_ENV !== 'production';
async function cmdSkipIntro(args, _raw, player, broadcast) {
  if (!skipIntroAllowed()) return { type: 'error', message: 'skipintro only works on a local server.' };
  const from = player.current_zone;
  // `skipintro pipe`: the end of the intro again, from anywhere, for testing it. The ride down the pipe, the Clone
  // Facility opened under it and the vat's wake waiting for your body, as going into the pipe in the Collapse has them
  if (String(args?.[0] || '').toLowerCase() === 'pipe') {
    const zone = getZone(Z_CLONEVAT);
    if (!zone) return { type: 'error', message: 'The Clone Facility (zone_start) is not loaded.' };
    introReset(player.id); VAT_WAIT.delete(player.id);
    if (from !== Z_CLONEVAT) {
      removePlayerFromZone(player.id, from);
      addPlayerToZone(player.id, Z_CLONEVAT);
      player.current_zone = Z_CLONEVAT;
      await query('UPDATE players SET current_zone=$1 WHERE id=$2', [Z_CLONEVAT, player.id]);
      player._skippedIntro = true;
      emit('zone.entered', { actor: player, zone: Z_CLONEVAT, from });
    }
    slideIntoVat(player);
    return { type: 'move', teleport: true, message: `<span class="msg-system">Down the pipe again.</span>`, zone: Z_CLONEVAT, minimap: getMinimapData(Z_CLONEVAT, 8, player) };
  }
  if (!PROLOGUE_ZONES.has(templateOf(from)) && await isSet(player, F_OUT)) {
    return { type: 'system', message: "You're already out of the intro." };
  }
  // stop everything this run has scheduled or is waiting on
  introReset(player.id); clearNudge(player.id); clearRemark(player.id);
  ESCORT_WAIT.delete(player.id); GEAR_SHOW.delete(player.id); archSpeaking.delete(player.id);
  player._prologueArrivalStarted = true; player._prologueGreeted = true;

  // what the walk would have given, each once (a run part-walked may already hold some of it)
  if (!(await isSet(player, F_LATTICE_GIVEN))) {
    await raise(player, F_LATTICE_GIVEN);
    await grantAllStatsPlusOne(player);
    await grantArchitectInterfaceIp(player);
  }
  // the X-90 is spent by the time you leave; the kit comes out of the bag unless this run already tore it
  await query('DELETE FROM player_inventory WHERE player_id=$1 AND item_id=$2', [player.id, ITEM_HOLOCASTER]);
  if (!(await isSet(player, F_GEAR_TORN))) {
    await raise(player, F_GEAR_TORN);
    for (const { id, qty, credits } of KIT) await grantItem(player, id, qty, player.id, credits ? { credits, name: `credit chip (₵${credits})` } : null);
  }
  try {
    const { equipStarterOutfit } = await import('../../server/engine/gameLoop.js');
    await equipStarterOutfit(player.id, player.biological_sex || 'male');
  } catch (e) { console.error('[prologue] skipintro outfit:', e.message); }
  await Promise.all([F_ARRIVED, F_TOUR_ASKED, F_OUT, F_TABLET, F_ADVERT].map((f) => raise(player, f)));

  // the client: the cold open (if it's still up), anything held in the corridor, the beacons, the tablet, the weather
  sendToPlayer(player.id, { type: 'intro_abort' });
  sendToPlayer(player.id, { type: 'held_look', drop: true });
  setBeacons(player, [], null);
  beaconClear(player.id);
  tabletAccess(player, true);

  // the move, as `teleport` makes it: zone.entered drops the intro's instance, turns the weather back on and takes the
  // 3-D view along. _skippedIntro holds off the prologue's own vat wake; it stays set, since nobody goes back in.
  const zone = getZone(Z_CLONEVAT);
  if (!zone) return { type: 'error', message: 'The Clone Facility (zone_start) is not loaded.' };
  removePlayerFromZone(player.id, from);
  addPlayerToZone(player.id, Z_CLONEVAT);
  player.current_zone = Z_CLONEVAT;
  await query('UPDATE players SET current_zone=$1 WHERE id=$2', [Z_CLONEVAT, player.id]);
  player._skippedIntro = true;
  emit('zone.entered', { actor: player, zone: Z_CLONEVAT, from });
  // the 3-D view on the Clone Facility, replacing the In Between's (as the login path for somebody already out does)
  if (!loggedPanelsSync(player)) emit('roomstage.open', { player, world: true });
  return { type: 'move', teleport: true, message: `<span class="msg-system">Intro skipped.</span>\n${await describeZone(zone, player)}`,
    zone: Z_CLONEVAT, minimap: getMinimapData(Z_CLONEVAT, 8, player) };
}

// ── The attendant walks with you, and you can talk to him anywhere ───────────
// Your own copy of him (the In Between is instanced, server/engine/instances.js) goes with you room to room, so in
// every intro room `talk`, `say` and the dialogue panel's box find him, and parley answers in his own words
// (flags.parley on npc_attendant_inbetween, with lines by room as `<key>@<room>`). The room still draws him as its
// escort (plugins/roomstage peopleIn), so where he stands doesn't change.
const ATTENDANT = 'npc_attendant_inbetween';
const isAttendant = (npc) => npc?.id === ATTENDANT || String(npc?.instance_of || npc?.id || '').startsWith(ATTENDANT);
function attendantFollows(actor, zone) {
  if (!actor?.id || !PROLOGUE_ZONES.has(templateOf(zone))) return;
  const att = getNpc(copyId(ATTENDANT, actor.id));
  if (!att || att.zone_id === zone) return;
  moveNpcToZone(att.id, zone);
  att.home_zone = zone;
}

// Past the In Between his tree (its root puts the room's shimmer out) stays shut: talking to him there opens
// `onward`, a line and the box to answer in. Talk falls through for anybody else, and in the In Between.
async function attendantTalk({ player, npc, broadcast }) {
  if (!isAttendant(npc)) return undefined;
  const z = templateOf(player.current_zone);
  if (z === Z_INBETWEEN || !PROLOGUE_ZONES.has(z) || !npc.dialogue_tree?.onward) return undefined;
  const r = await renderDialogueNode(npc, 'onward', player, { broadcast, npc });
  if (!r) return undefined;
  return { type: 'dialogue', npcId: npc.id, npcName: npc.name, npcSex: npc.sex || null, node: 'onward', text: r.text, options: r.options, stage: r.stage, mood: r.mood, parley: true };
}

export const hooks = {
  'npc.talk': (payload) => attendantTalk(payload).catch((e) => { console.error('[prologue] attendantTalk:', e.message); return undefined; }),
};

export const commands = {
  tutorial: cmdTutorial,
  introdone: cmdIntroDone,
  attendantgreet: cmdAttendantGreet,
  attendantlinger: cmdAttendantLinger,
  escortin: cmdEscortIn,
  vatready: cmdVatReady,
  intro: cmdIntro,
  tabletdone: cmdTabletDone,
  gearbag: cmdGearBag,
  skipintro: cmdSkipIntro,
};

// Test surface for plugins/prologue/regress.js (never used in production).
export const _test = {
  prologueMoveGate, useHolosign, useHolocaster, readHolosign,
  grantAllStatsPlusOne, isSet, raise,
  Z_INBETWEEN, Z_LATTICE, Z_BROADCAST, Z_COLLAPSE,
  ITEM_HOLOCASTER,
  F_ALIGNED, F_INTERFACED, F_BROADCAST, F_COLLAPSE, F_PLAYED, F_ARCH_SPOKE, ARCH_LINES, resetIntroDoors, DOOR_FLAGS,
  cmdTutorial, F_TOUR_ASKED, F_TOUR_TAKEN, LOG_TOUR, LOG_TABLET_TOUR,
  coldwaterSkyline, coldwaterShore, speakArrival, readTwocellAdvert, Z_CLONEVAT,
  cmdTabletDone, pointAtAdvert, autoReadAdvert, F_ADVERT, F_ADVERT_READ, F_TABLET,
  NUDGES, NUDGE_DELAYS, NUDGE_TIMERS, armNudge, clearNudge, stepOfBeacon, setBeacons,
  onTerminalOpened, attendantTalk, attendantFollows, armRemark, REMARK_TIMERS, PATIENT_STEPS,
  cmdGearBag, tearGearBag, useGearCabinet, GEAR_SHOW, KIT, F_GEAR_READY, F_GEAR_TORN, F_COLLAPSE_KEY: F_COLLAPSE,
  cmdSkipIntro, skipIntroAllowed, F_OUT, F_LATTICE_GIVEN,
};

console.log('[prologue] Plugin loaded.');
