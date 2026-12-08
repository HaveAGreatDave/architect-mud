// A club's light show: one phrase-long cue sheet the rig's lamps play off the clock, so the room
// goes dark and builds and hits instead of strobing all the time. Every lamp in a club rig carries
// `fx.show` (its role: 'spot', 'strobe', 'wash', 'stage') and both renderers (gl/room-renderer.js and
// gl/interiors.js) multiply its strength by showGain. Pure function of the time, so every viewer
// sees the same show.
//
// Nothing goes all the way down (FLOOR): a dancer lit against black is a white shape to the room, and the room is
// black to her. The washes and the stage glow keep enough on the floor that she and the punters see each other.
//
// One phrase is 64 beats (about 31 s at 124 bpm):
//   0..24  low       the stage in a dim red breath, the spot soft on the runway, washes barely there
//   24..32 build     the washes and the stage pulse climb, the spot tightens
//   32..34 hit       a short strobe burst (skipped on some phrases), then
//   34..52 peak      washes full, the stage on the beat, a single strobe flash every 8 beats
//   52..60 breakdown the room drops out to the spot alone
//   60..64 blackout  near black, the spot fading, before the next phrase
const PHRASE = 64;
const FLOOR = { wash: 0.3, stage: 0.22 };

const hash = (n) => { let x = (n | 0) * 0x9e3779b1; x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; return (x >>> 0) / 4294967296; };
const ramp = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));

// THE INTERVAL (client/shared/club-rota.js). Between dancers the server says the house lights are up
// (`club.house` on room_view and room_people), and every lamp eases over a few seconds from the cue sheet
// to a steady level: the strobe head, which is the brightest thing in the rig, becomes the plain house light,
// the washes sit half up and the stages glow without pulsing. It eases back the same way when the set starts.
const HOUSE = { spot: 0.85, strobe: 0.5, wash: 0.75, stage: 0.7 };
const EASE_MS = 3500;
let house = { on: false, at: -1e9 };
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
function houseMix(now = clock()) {
  const x = Math.min(1, Math.max(0, (now - house.at) / EASE_MS)), m = house.on ? x : 1 - x;
  return m * m * (3 - 2 * m);
}
export function setClubHouse(on) {
  on = !!on;
  if (on === house.on) return;
  // from wherever the ease is now, so a quick off-and-on doesn't jump
  const now = clock(), x = Math.min(1, Math.max(0, (now - house.at) / EASE_MS)), m = house.on ? x : 1 - x;
  house = { on, at: now - (on ? m : 1 - m) * EASE_MS };
}
// how far up the house lights are, 0 to 1: the renderers lift a club room's ambient by it, so the corners come up too
export const clubHouseLevel = () => houseMix();

// THE MUSIC DROPS between sets: the track playing is dipped DIP_DB while the house lights are up, and comes back as
// the set starts. Kept in step from here, since the renderers ask every frame: the house can come up before the
// track has started (walking in mid-interval), and the engine's dip belongs to the one track it was put on.
const DIP_DB = -14, DIP_SEC = 3;
function syncDip() {
  const A = typeof globalThis !== 'undefined' ? globalThis.AudioEngine : null;
  if (!A?.dipMusic || !A.musicLevels?.()) return;
  const dipped = A.musicDipped();
  if (house.on && !dipped) A.dipMusic(DIP_DB, DIP_SEC);
  else if (!house.on && dipped) A.dipMusic(0, DIP_SEC);
}

export function showGain(role, t, bpm = 124) {
  syncDip();
  const m = houseMix();
  if (m >= 1) return HOUSE[role] ?? 1;
  const live = liveGain(role, t, bpm), cue = live ?? cueGain(role, t, bpm);
  if (m <= 0) return cue;
  return cue * (1 - m) + (HOUSE[role] ?? 1) * m;
}

// TO THE MUSIC. With a track in the music slot (the Cherry Pit's flags.music, or any song a club plays) the lights
// follow what the engine hears (AudioEngine.musicLevels: bass, mids, top and the kick, each 0..1 against the track's
// own loudest): the stage glow pumps on the kick, the washes swell with the mids, and the strobe fires on a hard hit
// in a loud stretch, never more than once in STROBE_GAP and for STROBE_MS, so it hits rather than blinds. The spot on
// the dancer holds steady and the cue sheet still shapes the phrase, so a breakdown is still dark around her. What you
// hear is your own client's, so two people's strobes may be a frame apart; with no music the cue sheet plays alone.
const STROBE_GAP = 0.5, STROBE_MS = 70;
let strobeAt = -1e9;
function liveGain(role, t, bpm) {
  const L = typeof globalThis !== 'undefined' ? globalThis.AudioEngine?.musicLevels?.() : null;
  if (!L) return null;
  const cue = cueGain(role, t, bpm), loud = (L.bass + L.mid + L.high) / 3;
  switch (role) {
    case 'spot': return Math.max(0.55, cue);
    case 'stage': return Math.max(FLOOR.stage, 0.25 + 0.75 * Math.max(L.kick, L.bass * 0.6)) * (0.5 + 0.5 * Math.min(1, cue / 0.35));
    case 'wash': return FLOOR.wash + (1 - FLOOR.wash) * (0.25 + 0.75 * L.mid) * Math.min(1, 0.4 + cue);
    case 'strobe': {
      const now = clock();
      if (L.kick > 0.75 && loud > 0.6 && now - strobeAt > STROBE_GAP * 1000) strobeAt = now;
      return now - strobeAt < STROBE_MS ? 0.8 : 0;
    }
  }
  return null;
}

function cueGain(role, t, bpm = 124) {
  const beats = (t * bpm) / 60, phrase = Math.floor(beats / PHRASE), b = beats - phrase * PHRASE, f = b % 1;
  const pulse = Math.exp(-f * 5), burst = hash(phrase) < 0.7;
  const low = b < 24, build = b >= 24 && b < 32, hit = b >= 32 && b < 34, peak = b >= 34 && b < 52, down = b >= 52 && b < 60;
  switch (role) {
    case 'spot':
      if (low) return 0.55;
      if (build) return 0.55 + 0.45 * ramp(24, 32, b);
      if (hit || peak) return 0.35;
      if (down) return 0.8;
      return 0.8 - ramp(60, 63.5, b) * 0.5;
    case 'strobe': {
      const flash = (rate) => ((beats * rate) % 1) < 0.22 ? 1 : 0;
      if (hit) return burst ? flash(4) : 0;
      if (peak) return Math.floor(b) % 8 === 0 && f < 0.12 ? 1 : 0;
      return 0;
    }
    case 'wash':
      if (low) return FLOOR.wash;
      if (build) return FLOOR.wash + 0.35 * ramp(24, 32, b);
      if (hit) return FLOOR.wash;
      if (peak) return 0.6 + 0.3 * pulse;
      return FLOOR.wash;
    case 'stage':
      if (low) return 0.3 + 0.12 * Math.exp(-((beats / 2) % 1) * 3);
      if (build) return 0.3 + ramp(24, 32, b) * 0.7 * pulse;
      if (hit) return 1;
      if (peak) return 0.35 + 0.65 * pulse;
      if (down) return FLOOR.stage;
      return FLOOR.stage;
  }
  return 1;
}
