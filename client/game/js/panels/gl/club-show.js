// A club's light show: one phrase-long cue sheet the rig's lamps play off the clock, so the room
// goes dark and builds and hits instead of strobing all the time. Every lamp in a club rig carries
// `fx.show` (its role: 'spot', 'strobe', 'wash', 'stage') and both renderers (gl/room.js and
// gl/interiors.js) multiply its strength by showGain. Pure function of the time, so every viewer
// sees the same show.
//
// One phrase is 64 beats (about 31 s at 124 bpm):
//   0..24  low       the stage in a dim red breath, the spot soft on the runway, washes barely there
//   24..32 build     the washes and the stage pulse climb, the spot tightens
//   32..34 hit       a short strobe burst (skipped on some phrases), then
//   34..52 peak      washes full, the stage on the beat, a single strobe flash every 8 beats
//   52..60 breakdown the room drops out to the spot alone
//   60..64 blackout  near black, the spot fading, before the next phrase
const PHRASE = 64;

const hash = (n) => { let x = (n | 0) * 0x9e3779b1; x ^= x >>> 15; x = Math.imul(x, 0x85ebca6b); x ^= x >>> 13; return (x >>> 0) / 4294967296; };
const ramp = (a, b, x) => Math.min(1, Math.max(0, (x - a) / (b - a)));

export function showGain(role, t, bpm = 124) {
  const beats = (t * bpm) / 60, phrase = Math.floor(beats / PHRASE), b = beats - phrase * PHRASE, f = b % 1;
  const pulse = Math.exp(-f * 5), burst = hash(phrase) < 0.7;
  const low = b < 24, build = b >= 24 && b < 32, hit = b >= 32 && b < 34, peak = b >= 34 && b < 52, down = b >= 52 && b < 60;
  switch (role) {
    case 'spot':
      if (low) return 0.55;
      if (build) return 0.55 + 0.45 * ramp(24, 32, b);
      if (hit || peak) return 0.35;
      if (down) return 1;
      return 1 - ramp(60, 63.5, b) * 0.9;
    case 'strobe': {
      const flash = (rate) => ((beats * rate) % 1) < 0.22 ? 1 : 0;
      if (hit) return burst ? flash(4) : 0;
      if (peak) return Math.floor(b) % 8 === 0 && f < 0.12 ? 1 : 0;
      return 0;
    }
    case 'wash':
      if (low) return 0.12;
      if (build) return 0.12 + 0.5 * ramp(24, 32, b);
      if (hit) return 0.2;
      if (peak) return 0.6 + 0.4 * pulse;
      return 0.03;
    case 'stage':
      if (low) return 0.3 + 0.15 * Math.exp(-((beats / 2) % 1) * 3);
      if (build) return 0.3 + ramp(24, 32, b) * 0.7 * pulse;
      if (hit) return 1;
      if (peak) return 0.35 + 0.65 * pulse;
      if (down) return 0.12;
      return 0.02;
  }
  return 1;
}
