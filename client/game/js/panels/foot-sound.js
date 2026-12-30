// WHAT YOU HEAR ON FOOT: how much of the street gets to you, the room round you, and the birds, the shore and the frogs
// out on it (freelook-view.js, once a frame, on the page).
//
// HOW FAR IN YOU ARE. One number, `open`: 1 in the street, on a balcony or on a roof deck, near 0 in the middle of a
// shut room, a little at a window, a lot in the doorway of an open street door. AudioEngine.setOutside(open) puts it on
// every sound tagged `outside` at once (the weather, the city, traffic, horns, birds, the sea, a siren, thunder), and
// outside-beds.js brings the zone's own weather and city up to its open-air level on a balcony, which is the same zone
// as the room behind it.
//
// ⚠ HEARD ON THE PAGE, NEVER BY THE PAINT. The street on foot is painted in a worker by default (glass/foot-worker.js),
// where there's no audio, so the birds, the surf and the frogs, which the paint sounds in every other seat, were silent
// on foot. They're worked out here from the same map and the same clock; what only the paint knows (a murmuration in
// the sky, the sea's state at the shore) it sends (`hears`, windshield.js footHears).
import { seatAudioFrame, seatSpot } from './seat-audio.js';
import { shoreAudioFrame, marshAudioFrame, birdCue } from './field-audio.js';
import { mountainAudioFrame, mountainAudioStop } from './mountain-audio.js';
import { hearEruption } from '../eruption-sound.js';
import { landforms } from '../../../shared/wildlands.js';
import { createRoomOutdoors } from './room-outdoors.js';
import { createStreetEmitters } from './street-emitters.js';
import { setMurmurAudio } from './murmur-audio.js';
import { mapRound } from './oneworld-sound.js';
import { standOut } from '../outside-beds.js';
import { onBalcony, inAnnex } from '../../../shared/room-layout.js';

const AE = () => globalThis.AudioEngine;
const clamp01 = (x) => Math.max(0, Math.min(1, x));

// ── how much of the street gets in ───────────────────────────────────────────
// `glass` with your face to a shut window, gone `glassM` metres back into the room; `door` in the way of an open street
// door, gone `doorM` metres in. An en-suite has a wall and a shut door of its own in the way.
export const IN = { glass: 0.3, glassM: 3, door: 0.8, doorM: 5, annex: 0.2 };
export function openIn({ out = false, near = 99, annex = false, doors = [] } = {}) {
  if (out) return 1;
  let o = IN.glass * Math.exp(-Math.max(0, near) / IN.glassM);
  for (const d of doors) o = Math.max(o, IN.door * clamp01(d.open) * Math.exp(-Math.max(0, d.m) / IN.doorM));
  return clamp01(annex ? o * IN.annex : o);
}
// Metres from [u, v] in a room to the nearest of its windows (99 with none).
export function nearGlass(spec, at) {
  let near = 99;
  for (const q of spec?.windows || []) {
    const lo = Math.min(q.a, q.b), hi = Math.max(q.a, q.b), side = q.wall === 'left' ? -1 : 1;
    const along = q.wall === 'front' ? at[0] : at[1], off = q.wall === 'front' ? at[1] : at[0] - side * spec.w / 2;
    near = Math.min(near, Math.hypot(off, along - Math.max(lo, Math.min(hi, along))));
  }
  return near;
}
// Where you're stood: `room` a room-interiors.js entry or null in the street, `at` your [u, v] in it, `doors` its open
// street doors as [{ m, open }]. `shut`: you're in a room GLASS hasn't got the plan of, so it's walls all round.
export function whereYouAre(room, at, doors = [], shut = false) {
  const spec = room?.L?.spec;
  if (!room || !spec || !at) return shut ? { open: 0, out: false, inside: true } : { open: 1, out: true, inside: false };
  const out = !!spec.open || onBalcony(spec, at) || at[1] < 0;
  return { inside: true, out, open: openIn({ out, near: nearGlass(spec, at), annex: inAnnex(room.L, at[1], at[0]), doors }) };
}

// ── the room round you ───────────────────────────────────────────────────────
// How much of what hits them a room's surfaces keep (0 to 1), off its floor, with a share for what's in it: a bare tiled
// hall rings, a carpeted flat full of furniture hardly does. AudioEngine.setRoom takes the size and this.
const SOAK = { tile: 0.06, stone: 0.07, metal: 0.08, concrete: 0.09, linoleum: 0.12, boards: 0.15, dirt: 0.28, carpet: 0.32 };
export function roomSoak(ground, pieces = 0, area = 20) {
  return Math.min(0.6, (SOAK[ground] ?? SOAK.boards) + Math.min(0.2, 0.5 * pieces / Math.max(8, area)));
}
export function roomShapeOf(room, ground) {
  const s = room?.L?.spec;
  if (!s || !(s.w > 0) || !(s.d > 0)) return null;
  return { w: s.w, d: s.d, h: s.h || 2.8, absorb: roomSoak(ground, room.L.placed?.length || 0, s.w * s.d) };
}

// ── what's in the way ────────────────────────────────────────────────────────
// How much of a building stands between two points of the window's frame (tiles, z up), 0 to 1: the line walked half a
// tile at a time over the map's cells, each building it goes through that isn't yours or the thing's own. Something high
// is over the roofs, so by `CLEAR_Z` nothing's in its way.
const CLEAR_Z = 0.9, STEP = 0.4;
export function blockedOn(cell, from, to) {
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = (to[2] || 0) - (from[2] || 0), d = Math.hypot(dx, dy);
  if (d < 1) return 0;
  const n = Math.ceil(d / STEP), key = (x, y) => Math.round(x) + ',' + Math.round(y), own = new Set([key(from[0], from[1]), key(to[0], to[1])]);
  let hit = 0, last = '';
  for (let i = 1; i < n && hit < 3; i++) {
    const k = i / n, x = from[0] + dx * k, y = from[1] + dy * k, id = key(x, y);
    if (id === last || own.has(id)) continue;
    last = id;
    const c = cell(Math.round(x), Math.round(y));
    if (c?.bt && !c.mark) hit += clamp01(1 - ((from[2] || 0) + dz * k) / CLEAR_Z);
  }
  return hit ? clamp01(0.45 + 0.2 * (hit - 1)) * Math.min(1, hit) : 0;
}

// ── the birds round you ──────────────────────────────────────────────────────
const CALL_GAIN = 0.16, CALL_FAR = 13;   // windshield.js BIRD_CALL_GAIN and BIRD_CALL_RANGE
const BIRDS_MS = 33, STALE_MS = 700;

export function createFootSound() {
  const birds = createRoomOutdoors(), near = createStreetEmitters();
  let tile = '', birdsAt = 0, room = null, last = 0, dog = null, murmur = false;

  function callBirds(s, now) {
    const S = globalThis.ProceduralSFX, A = AE();
    if (!S?.birdCall || !A?.playSfx || !s.map) return;
    const bx = Math.round(s.x), by = Math.round(s.y), k = bx + ',' + by + ':' + s.gx + ',' + s.gy;
    if (k !== tile) {
      tile = k;
      const m = mapRound(s.map, s.gx, s.gy, bx, by);
      if (m) birds.setPlace({ map: m, gx: bx, gy: by, bearing: 0 }); else birds.clear();
    }
    if (now - birdsAt < BIRDS_MS) return;
    birdsAt = now;
    for (const c of birds.due(Date.now(), s.hour, s.weather, 0).calls) {
      const near = c.level / (c.index === 0 ? 1 : 0.82), d = 0.5 + (1 - near) * CALL_FAR;
      const cue = birdCue(S.birdCall({ voice: c.sp, intensity: 0.55 + 0.35 * near, size: (Math.abs(c.seed) % 100) / 100, seed: c.seed }), c.sp, c.seed);
      // from where the flock is; the level has its fall-off already, so the distance only dulls it (rolloff 0)
      const at = seatSpot(s.x + c.dir[0] * d, s.y + c.dir[1] * d, 0.3);
      if (cue && at) A.playSfx(cue, CALL_GAIN * c.level, { position: at, rolloff: 0, outside: true, air: 1 });
    }
  }

  function stop() {
    if (dog) { clearInterval(dog); dog = null; }
    try { AE()?.setRoom?.(null); standOut(0); if (murmur) setMurmurAudio(null); } catch { /* no audio */ }
    room = null; murmur = false; tile = ''; birds.clear(); near.stop(); mountainAudioStop();
  }

  return {
    stop,
    // `s`: { gx, gy, map } the window; x, y, z your head (absolute tiles, z in tiles up); yaw; hour, weather, windKph;
    // `contacts` the traffic; `room`, `at`, `ground`, `doors`, `shut` where you're stood (whereYouAre); `hears` what the paint knows.
    frame(s, now = performance.now()) {
      last = now;
      if (!dog) dog = setInterval(() => { if (performance.now() - last > STALE_MS) stop(); }, 250);
      const w = whereYouAre(s.room, s.at, s.doors, s.shut), A = AE();
      const cell = (x, y) => { const m = s.map, r = m ? (m.length - 1) / 2 : 0; return m?.[y + r]?.[x + r] || null; };   // (the window's own frame)
      const ear = [s.x - s.gx, s.y - s.gy, s.z];
      seatAudioFrame('foot', { acX: s.gx, acY: s.gy, heading: s.yaw || 0, ear, open: w.open, weather: s.weather, contacts: s.contacts,
        // (from a room the wall has already had its share)
        blocked: s.map && w.out ? (from, to) => blockedOn(cell, from, to) : null }, now);
      if (!A) return w;
      try {
        // a volcano, at rest and going off (the walls you're behind take their share: both are `outside`)
        mountainAudioFrame(s.x, s.y, now);
        const l = landforms().find((q) => q.eruption);
        if (l) hearEruption(l.eruption, Date.now(), Math.hypot(l.x - s.x, l.y - s.y), 1, seatSpot(l.x, l.y));
      } catch { /* audio is never load-bearing */ }
      standOut(w.inside && w.out ? 1 : 0);
      const shape = w.inside && !w.out ? roomShapeOf(s.room, s.ground) : w.inside ? 'outdoor' : null, key = JSON.stringify(shape);
      if (key !== room) { room = key; A.setRoom?.(shape); }
      if (!s.map) { near.stop(); return w; }
      // the buildings round you, each from its own wall (not the one you're in)
      near.frame({ cell: (x, y) => cell(x - s.gx, y - s.gy), x: s.x, y: s.y, own: w.inside ? [Math.round(s.x), Math.round(s.y)] : null, hour: s.hour, weather: s.weather, windKph: +s.windKph || 0, open: w.open,
        blocked: w.out ? (at) => blockedOn(cell, ear, [at[0] - s.gx, at[1] - s.gy, at[2]]) : null }, now);
      const R = (s.map.length - 1) / 2, H = s.hears;
      // (in a building the birds and the surf are its windows', oneworld-sound.js)
      if (!w.inside) {
        callBirds(s, now);
        const sea = H?.sea ? { ...H.sea, shelterAt: () => H.sea.shel ?? 1 } : +s.windKph || 0;
        shoreAudioFrame(s.map, R, s.gx, s.gy, s.x, s.y, sea, now);
      }
      marshAudioFrame(s.map, R, s.gx, s.gy, s.x, s.y, s.hour ?? 12, now);
      const bed = H?.murmur && H.murmur.near * w.open > 0.03 ? { ...H.murmur, near: H.murmur.near * w.open } : null;
      if (bed || murmur) { setMurmurAudio(bed); murmur = !!bed; }
      return w;
    },
  };
}
