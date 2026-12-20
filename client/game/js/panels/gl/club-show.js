// A club's light show: one phrase-long cue sheet the rig's lamps play off the clock, so the room
// goes dark and builds and hits instead of strobing all the time. Every lamp in a club rig carries
// `fx.show` (its role: 'spot', 'strobe', 'wash', 'stage') and both renderers (gl/room-renderer.js and
// gl/interiors.js) multiply its strength by showGain. Pure function of the time, so every viewer
// sees the same show.
// ⚠ THE TIME IS showClock, THE WALL CLOCK, NEVER performance.now(). Until 2026-12-18 every caller passed the page's
// own clock, which starts at each load, so two people in the room saw different phrases and the strobe and the hazers
// fired at different moments for each of them. Date.now() is the same on every machine to within its clock's drift,
// as client/shared/sky-traffic.js has it for the hover cars. Only the time between two flashes (STROBE_GAP) and the
// house lights' ease are timed on the page's clock, since they're spans, not moments.
//
// Nothing goes all the way down (FLOOR): a dancer lit against black is a white shape to the room, and the room is
// black to her. The washes and the stage glow keep enough on the floor that she and the punters see each other.
//
// One phrase is 64 beats (about 31 s at 124 bpm):
//   0..24  low       the stage in a dim red breath, the spot soft on the runway, washes barely there
//   24..32 build     the washes and the stage pulse climb, the spot tightens
//   32..35 hit       on a strobe phrase only (strobePhrase, about one in three), a burst of strobe, then
//   35..52 peak      washes full, the stage on the beat, no strobe
//   52..60 breakdown the room drops out to the spot alone
//   60..64 blackout  near black, the spot fading, before the next phrase
// ⚠ THE STROBE IS AN EVENT, NOT A TEXTURE. Until 2026-12-18 it flashed every 8 beats through every peak and, with music
// playing, on any hard kick every half second, which read as a strobe that never stopped. Now it fires only in the hit
// of a strobe phrase, a burst a minute and a half apart on average, and the music only times the flashes inside it.
const PHRASE = 64;
// the show's time in seconds: the wall clock, so every viewer is on the same beat of the same phrase
export const showClock = () => Date.now() / 1000;
// (the floor the washes and the stage glow never go under: dark enough for a club, light enough that a dancer and the
// punters still see each other. 0.3 and 0.22 until the room was darkened, 2026-12-18)
const FLOOR = { wash: 0.18, stage: 0.15 };
const HIT0 = 32, HIT1 = 35;
// whether this phrase has a strobe burst in its hit: about one in three, the same for every viewer
export const strobePhrase = (phrase) => hash(phrase) < 0.33;

// THE HAZERS (gl/room-club.js stagesRig hangs them, gl/room-haze.js draws what they put out). They fire through the
// build of every strobe phrase, so the burst lands on fresh fog, and through the build of some others besides, so the
// room never quite clears. Each puff is PUFF seconds of jet; what it leaves hangs in the room and thins over about a
// minute. `hazeAt` says, for the clock `t`: how far into its puff a machine is (`jet` 0..1, 0 when it's quiet) and how
// thick the haze it's left is (`haze`, about 0..1). No puffs while the house lights are up.
// (PUFF 9 s from beat 18 runs the jet through the hit at beat 32, about 6.8 s in, so the burst lands on the plume itself)
const PUFF = 9, PUFF_AT = 18, HANG = 55;
const fogPhrase = (phrase) => strobePhrase(phrase) || hash(phrase * 7 + 3) < 0.3;
export function hazeAt(t, bpm = 124) {
  const spb = 60 / bpm, len = PHRASE * spb, now = Math.floor(t / len), house = 1 - houseMix();
  let haze = 0.12, jet = 0;
  for (let p = now - 6; p <= now; p++) {
    if (!fogPhrase(p)) continue;
    const age = t - (p * PHRASE + PUFF_AT) * spb;
    if (age < 0) continue;
    haze += age < PUFF ? 0.45 * (age / PUFF) : 0.45 * Math.exp(-(age - PUFF) / HANG);
    if (age < PUFF + 4) jet = Math.max(jet, age < PUFF ? Math.min(1, age / 0.6) : Math.exp(-(age - PUFF) / 1.5));
  }
  return { haze: Math.min(1, haze), jet: jet * house };
}

const hash = (n) => { let x = (n | 0) * 0x9e3779b1; x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; return (x >>> 0) / 4294967296; };
const ramp = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));

// THE INTERVAL (client/shared/club-rota.js). Between dancers the server says the house lights are up
// (`club.house` on room_view and room_people), and every lamp eases over a few seconds from the cue sheet
// to a steady level: the strobe head, which is the brightest thing in the rig, becomes the plain house light,
// the washes sit half up and the stages glow without pulsing. It eases back the same way when the set starts.
const HOUSE = { spot: 0.85, strobe: 0.5, wash: 0.75, stage: 0.7 };

// THE DARK, AND ITS COLOUR. A club room's ambient (gl/interiors.js roomDay, gl/room-renderer.js): what's left of the
// room where no lamp reaches, as a level at the lamps' full dimmer and a tint, so the dark reads as a deep wine red and
// not grey. The rig's six lamps are the renderer's limit (gl/room-mesh.js), so the mood is in the ambient, not in more
// lamps. The house lights lift it as before (clubHouseLevel).
export const CLUB_DARK = { amb: 0.042, tint: [1.3, 0.5, 0.9] };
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
// own loudest): the stage glow pumps on the kick and the washes swell with the mids. The strobe keeps to the cue
// sheet's bursts (strobePhrase): inside one it fires on the kicks, no closer than STROBE_GAP, for STROBE_MS; outside one
// it's dark whatever the music does. The spot on the dancer holds steady and the cue sheet still shapes the phrase, so
// a breakdown is still dark around her. What you hear is your own client's, so two people's flashes may be a frame
// apart; with no music the cue sheet plays alone.
const STROBE_GAP = 0.11, STROBE_MS = 60;
let strobeAt = -1e9;
function liveGain(role, t, bpm) {
  const L = typeof globalThis !== 'undefined' ? globalThis.AudioEngine?.musicLevels?.() : null;
  if (!L) return null;
  const cue = cueGain(role, t, bpm);
  switch (role) {
    case 'spot': return Math.max(0.55, cue);
    case 'stage': return Math.max(FLOOR.stage, 0.2 + 0.8 * Math.max(L.kick, L.bass * 0.6)) * (0.45 + 0.55 * Math.min(1, cue / 0.35));
    case 'wash': return FLOOR.wash + (1 - FLOOR.wash) * (0.2 + 0.8 * L.mid) * Math.min(1, 0.35 + cue);
    case 'strobe': {
      const beats = (t * bpm) / 60, phrase = Math.floor(beats / PHRASE), b = beats - phrase * PHRASE;
      if (!strobePhrase(phrase) || b < HIT0 || b >= HIT1) return 0;
      const now = clock();
      if (L.kick > 0.5 && now - strobeAt > STROBE_GAP * 1000) strobeAt = now;
      // a burst with a quiet kick under it still flashes, off the cue sheet
      return now - strobeAt < STROBE_MS ? 0.9 : cue * 0.6;
    }
  }
  return null;
}

function cueGain(role, t, bpm = 124) {
  const beats = (t * bpm) / 60, phrase = Math.floor(beats / PHRASE), b = beats - phrase * PHRASE, f = b % 1;
  const pulse = Math.exp(-f * 5), burst = strobePhrase(phrase);
  const low = b < 24, build = b >= 24 && b < HIT0, hit = b >= HIT0 && b < HIT1, peak = b >= HIT1 && b < 52, down = b >= 52 && b < 60;
  switch (role) {
    case 'spot':
      if (low) return 0.55;
      if (build) return 0.55 + 0.45 * ramp(24, 32, b);
      if (hit || peak) return 0.35;
      if (down) return 0.8;
      return 0.8 - ramp(60, 63.5, b) * 0.5;
    case 'strobe': {
      // four flashes a beat through the hit of a strobe phrase, and nothing anywhere else
      if (!hit || !burst) return 0;
      return ((beats * 4) % 1) < 0.22 ? 1 : 0;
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
