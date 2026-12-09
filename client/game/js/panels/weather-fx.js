// Weather FX overlay — a decorative particle/haze layer pinned over the top pane
// (#area-pane) that animates the current *outdoor* weather for immersion. Purely
// cosmetic: pointer-events:none, driven entirely by the weather state that already
// reaches the client (environment.js feeds it a descriptor). Toggleable in Settings
// and auto-off when Motion is off or the player is indoors.
//
// The canvas is position:fixed and each frame re-synced to #area-pane's on-screen
// rectangle, so it tracks pane resizes/scroll/layout without ever scrolling away
// with the room text or blocking clicks.

let canvas = null;
let ctx = null;
let running = false;
let enabled = false;             // Settings gate (weatherFx on + motion on); default off until settings apply
let suppressed = false;          // hard override — on while a panel that draws its OWN weather owns the pane; derived from `suppressors` below, never written directly
// ⚠ SUPPRESSION IS HELD BY NAME, NOT BY A BOOLEAN, and the bug that forced it is worth keeping.
// This was one flag, so the LAST caller won — and the panels that use it hand over to each other:
// the truck depot opens the cab and then closes itself, so its `suppressWeatherFx(false)` landed
// after the cab's `true` and switched the outdoor overlay back on underneath a driver who now had
// a windscreen of his own. What that looks like is rain falling INSIDE the cab, over the dash, the
// gauges and the mirrors, immune to the wipers — because it is not on the glass, it is on a canvas
// over the whole window. A release now only releases the owner's own claim, so a handover in
// either order ends with the overlay off, which is the only answer that is right both ways round.
const suppressors = new Set();

// ── TWO SLOTS, BECAUSE A SYMPTOM IS NOT WEATHER AND DOES NOT REPLACE IT ──────
//
// This was one effect. `cur`, `active`, `presence`, `dispIntensity` and the three
// particle pools were all module singletons, so the canvas could draw exactly one
// thing — and environment.js resolved that one thing with a priority ladder in
// which a drug returned early. Take a psychedelic in the rain and THE RAIN STOPPED.
// It is still raining; the drug does not reach the sky.
//
// So the state is a SLOT, and there are two of them: the weather falling outside,
// and the symptom behind your eye. Each eases on its own clock and owns its own
// pools, so a shower can ramp down while a come-up ramps in and neither reseeds the
// other. Drawn weather-first: the world is underneath and the symptom sits on it.
//
// ⚠ THE FILE ALREADY KNEW HOW TO LAYER AND THIS IS THE THIRD TIME. `eventFx` (ion
// storm, acid rain) is composited over the base effect, and `fireworksGlow` has its
// own channel expressly so it cannot clobber a hero event. What was missing was a
// second slot of the SAME class, which is the only pair that shared a particle pool.
//
// ⚠ AND THE GLOBALS ARE GONE RATHER THAN DEFAULTED. Every read is now `S.active`,
// `S.presence`, `S.cur` and so on, passed down through drawBase/reseed/targetCount/
// spawnParticle. A missed one would otherwise be a silent read of whichever slot
// happened to run last — the exact bug class this change exists to remove — so
// there is nothing left at module scope to read, and a miss is a ReferenceError the
// first time that branch draws. weatherfx-smoke runs every branch.
//
// Per slot:
//   cur           the TARGET descriptor: { effect, intensity, windKph }.
//   active        the effect actually being drawn; while it differs from cur.effect
//                 we are retiring the old one (presence → 0) before switching.
//   presence      0..1 fade factor — 1 = fully present, 0 = gone. Drives the
//                 appear/retire fade all the way down to zero particles.
//   dispIntensity eased copy of cur.intensity, so a rain level change (light↔heavy)
//                 ramps smoothly rather than jumping the particle count.
//   particles / fogBlobs / strands — this slot's own pools. `bloom` reuses the fog
//                 blob pool and `veins` the strand pool, which is why all three are
//                 per-slot and not just `particles`.
function makeSlot(name) {
  return {
    name,
    cur: { effect: 'none', intensity: 0, windKph: 0 },
    active: 'none',
    presence: 0,
    dispIntensity: 0,
    particles: [],
    fogBlobs: [],
    // `veins` grows pre-computed branching polylines rather than particles: a
    // filament has to stay the same filament between frames or it reads as noise,
    // and it creeps by revealing more of its own length, not by moving.
    strands: [],
  };
}

// ⚠ ORDER IS DRAW ORDER. Weather is the world and goes down first; a symptom is
// already behind the eye and lies on top of it.
const weatherSlot = makeSlot('weather');
const drugSlot = makeSlot('drug');
const SLOTS = [weatherSlot, drugSlot];
const PRES_RATE = 0.5;   // presence units/sec → ~2s to fully fade in or out
const INT_RATE = 0.6;    // intensity units/sec → smooth ramp between levels

// Seconds since the loop started. The drug symptoms below are drawn from this
// rather than from per-particle state, because closure, banding and swell are
// properties of the whole field and not of anything in it.
let fxClock = 0;

// ── The effect vocabulary ────────────────────────────────────────────────────
// WEATHER falls from somewhere and leaves at an edge. A DRUG SYMPTOM is already
// behind the eye: it is seeded across the pane and recycles in place. Both run
// through the same presence/intensity easing, so a symptom comes up and goes off
// exactly the way a rain shower does.
//
// ⚠ Anything that WARPS the world cannot live here — this canvas is an overlay
// and cannot touch what is underneath it. The drunk sway and the psychedelic
// breathing belong to flight-drugfx.js (which owns the flight canvas) and to the
// CSS `#trip-overlay`. What lives here is strictly additive.
//
// ⚠ The vocabulary itself now lives in client/shared/drug-fx.js, because THREE
// processes read it — this renderer, the server (which decides what you are on)
// and the lint/smoke gates — and a list restated in each was a list that drifted:
// `VALID_FX` in plugins/bodily/regress.js was a hand-copied fourth. An unknown
// name renders nothing at all, so a typo is invisible in play and the gate is the
// only thing that will ever tell you.
// ⚠ RELATIVE, not the `/shared/…` form most panels use: this module is imported
// by scripts/shapes/weatherfx-smoke.mjs in node, where a root-absolute specifier
// resolves against the filesystem root and fails. The browser resolves both.
import { WEATHER_FX, FIELD_FX, DRUG_FX, ALL_FX } from '../../../shared/drug-fx.js';
import { RAIN_DAY, RAIN_ON_LIGHT_BG, rainRGB as rainRGBOf, rainLit, glintAmount, dropSize, dropSprite, glintSprite, GLINT_SHARE } from '../../../shared/precip-look.js';
export { WEATHER_FX, FIELD_FX, DRUG_FX, ALL_FX };

function approach(v, target, step) {
  if (v < target) return Math.min(target, v + step);
  if (v > target) return Math.max(target, v - step);
  return v;
}

// Ease presence/intensity and, once a retiring effect has fully faded, swap to
// the new target effect and begin fading it in. Called each frame from draw().
function updateTransition(S, dt) {
  const retiring = S.active !== S.cur.effect;
  S.presence = approach(S.presence, (retiring || S.active === 'none') ? 0 : 1, dt * PRES_RATE);
  if (!retiring) S.dispIntensity = approach(S.dispIntensity, S.cur.intensity, dt * INT_RATE);
  if (retiring && S.presence <= 0.001) {
    S.active = S.cur.effect;
    S.dispIntensity = 0;      // ramp the incoming effect up from nothing
    reseed(S);
  }
}

// Named "hero" weather event overlay, composited ON TOP of the base effect:
// ion_storm (dense lightning, no tint) / acid_rain (caustic yellow-green
// wash). Driven by the `weather_event` WS message. `phase` scales intensity.
let eventFx = { type: null, phase: null };
let flashA = 0;   // current ion-storm flash alpha, decays each frame
let ccA = 0;      // cloud-to-cloud flicker across the top of the pane
let ccX = 0.5;    // where in the deck it is, as a fraction of the width
let arcs = [];    // live ion-storm discharges — { pts, a }
let etches = [];  // live acid-rain etch marks — { x, y, r, a }
let etchTimer = 0;

// Admin fireworks: a soft, slowly hue-drifting colour wash over the top of the pane for the
// show's duration — the glow of the display lighting up the sky. On its own channel (not
// eventFx) so it never clobbers a genuinely active weather hero event. The discrete per-burst
// flashes are the separate `fireworks_flash` overlay in dispatch.js; this is the ambient glow.
let fireworksGlow = false;
let glowT = 0;

// Real particle explosions for bursts going off within a couple tiles — a shell's worth of
// sparks flung out from a point high in the pane, arcing down under gravity and fading. A shell
// first *climbs* (see `shells`) and detonates at its apex. Driven by the `fireworks_launch` WS
// message (via launchFirework) only when the launch is close enough that a flat sky-flash would
// undersell it. Each `bursts` entry is one detonation; `shells` are the rising trails. Both additive.
let bursts = [];
let shells = [];

let lastT = 0;
let paneRect = { left: 0, top: 0, width: 0, height: 0 };

// Rain stroke colour, swapped by theme so drops stay legible on both dark and
// light backgrounds (pale blue on dark, deep blue on light). Refreshed whenever
// the loop (re)starts or reseeds, which covers storm-start and effect changes.
let rainRGB = '178,203,235';
let spiderRGB = '206,198,214';
let veinRGB = '168,126,178';
function bgIsLight() {
  const c = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  const m = /^#?([0-9a-f]{6})$/i.exec(c);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) > 140;
}
// How lit the rain is: 1 at noon, 0 at night (environment.js feeds the server's
// `daylight`). The colour, size and glint all come from shared/precip-look.js, so
// this overlay and every other view that draws rain agree.
let rainLight = 1;
let rainLightStep = -1;     // quantised, so the sprite is re-picked a handful of times a day
let bgIsLightCached = false;
let rainRGBArr = RAIN_DAY;
function rainColour() {
  rainRGBArr = bgIsLightCached ? RAIN_ON_LIGHT_BG : rainRGBOf(rainLightStep / 8);
  return rainRGBArr.join(",");
}
export function setWeatherFxLight(daylight) {
  rainLight = Math.max(0, Math.min(1, Number(daylight) || 0));
  const step = Math.round(rainLight * 8);
  if (step !== rainLightStep) { rainLightStep = step; rainRGB = rainColour(); }
}
function refreshThemeColors() {
  if (rainLightStep < 0) rainLightStep = 8;
  bgIsLightCached = bgIsLight();
  rainRGB = rainColour();
  // ⚠ A SHAPE AT THE EDGE OF SIGHT HAS TO BE VISIBLE. `spiders` shipped for one
  // afternoon as `rgba(14,12,16)` — a dark form, which is what the symptom is —
  // and every theme this game actually uses is darker than that, so the thing
  // scuttling in your peripheral vision was black on black and drew nothing at
  // all. It is the background's OPPOSITE now, not a fixed colour: a pale form on
  // a dark room, a dark one on a light room. What reads as wrong is the movement
  // either way, and a symptom nobody can see is the same bug as a symptom that
  // renders nothing.
  spiderRGB = bgIsLight() ? '18,16,20' : '206,198,214';
  veinRGB   = bgIsLight() ? '58,30,62' : '168,126,178';
}

// A raindrop is the shared tapered sprite (precip-look.js), stretched and turned
// per drop: a gradient per drop per frame costs far more than a drawImage.
let curDpr = 1;
let splashes = [];  // { x, y, t, r, a, z } — where a drop met the ground
// ── THE RAIN HAS A GROUND, SO IT IS IN A PLACE ──────────────────────────────
// A sheet of streaks that all run off the bottom edge reads as a filter on the
// glass. What puts it out in the world is the floor: every drop lands at the
// height its depth puts it on a ground seen in perspective, the far ones up near
// RAIN_HORIZON and the near ones at the foot of the pane, and its splash is small
// and flattened out there and wide and round down here. Over that, a few broad
// curtains of heavier rain drift across with the wind, and the ground breathes a
// low mist, so there is air between you and the far drops.
const RAIN_HORIZON = 0.42;   // fraction of the pane height where the ground meets the distance
let curtains = [];           // { x, w, a, v } — drifting sheets of denser rain
function getDropSprite() { return dropSprite(rainRGBArr); }
function getGlintSprite() { return glintSprite(); }

function ensureCanvas() {
  if (canvas) return canvas;
  canvas = document.createElement('canvas');
  canvas.id = 'weather-fx-canvas';
  document.body.appendChild(canvas);
  ctx = canvas.getContext('2d');
  return canvas;
}

// Sync the canvas to the area-pane's current on-screen box. Returns false when
// the pane is missing or has no size (collapsed on mobile) so the loop idles.
function syncRect() {
  const pane = document.getElementById('area-pane');
  if (!pane) return false;
  const r = pane.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  curDpr = dpr;
  const changed = r.left !== paneRect.left || r.top !== paneRect.top ||
    r.width !== paneRect.width || r.height !== paneRect.height;
  paneRect = { left: r.left, top: r.top, width: r.width, height: r.height };
  if (changed) {
    canvas.style.left = r.left + 'px';
    canvas.style.top = r.top + 'px';
    canvas.style.width = r.width + 'px';
    canvas.style.height = r.height + 'px';
    canvas.width = Math.round(r.width * dpr);
    canvas.height = Math.round(r.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  return true;
}

// Target particle count for the active effect, scaled by pane area so a big
// desktop pane isn't sparse and a small mobile one isn't a blizzard.
function targetCount(S) {
  const area = paneRect.width * paneRect.height;
  const density = area / 9000; // ~1 particle per 9k px² at full intensity
  // Uses the eased dispIntensity so a level change ramps the count, and the
  // whole thing is scaled by `presence` so an appearing/retiring effect grows
  // from and shrinks to zero particles instead of popping in/out.
  // Rain keeps a healthy floor (0.9·density) so even a light drizzle reads as
  // rain, then scales up with intensity — always visible while fully present.
  let base = 0;
  // Most drops are far and faint (see spawnParticle's depth), so it takes more
  // of them than the old flat lines to read as the same downpour.
  if (S.active === 'rain') base = density * (1.4 + 2.6 * S.dispIntensity);
  else if (S.active === 'snow') base = density * (0.45 + 1.0 * S.dispIntensity);   // most flakes are far and faint (spawnParticle's depth)
  else if (S.active === 'ash')  base = density * (0.15 + 0.35 * S.dispIntensity);
  else if (S.active === 'wind') base = density * (0.03 + 0.05 * S.dispIntensity);
  // ── drug symptoms ──
  else if (S.active === 'static')  base = density * (2.0 + 6.0 * S.dispIntensity);  // dense grain, the whole field
  else if (S.active === 'tracers') base = density * (0.05 + 0.16 * S.dispIntensity); // few, and each leaves a tail
  else if (S.active === 'crawl')   base = density * (0.5 + 1.1 * S.dispIntensity);   // a lattice that will not sit still
  else if (S.active === 'spiders') base = density * (0.10 + 0.25 * S.dispIntensity); // a handful, and a handful is plenty
  else if (S.active === 'glitter') base = density * (0.3 + 1.2 * S.dispIntensity);   // pinpricks, popping
  else if (S.active === 'smear')   base = density * (0.10 + 0.25 * S.dispIntensity); // long streaks; more would be a blur
  else if (S.active === 'embers')  base = density * (0.25 + 0.55 * S.dispIntensity); // motes rising, unhurried
  const n = Math.round(base * S.presence);

  // ⚠ A SPARSE EFFECT ROUNDS TO ZERO ON A SMALL PANE, and zero is not subtle, it
  // is absent. `tracers` is deliberately thin — a handful of points, each with a
  // tail — which at a phone-sized pane and low intensity computes 0.4 particles
  // and renders nothing at all while the game believes the player is high.
  // Rain already guards this with its 0.9·density floor; the drug symptoms get
  // the same guarantee, expressed as a count rather than a density because that
  // is the thing that was rounding away.
  //
  // Weather is left alone on purpose: `wind` has the same behaviour (0 particles
  // below roughly 700×400) and changing it is a visible change to ordinary
  // weather on every small screen, which is a separate decision from this one.
  if (n === 0 && S.presence > 0.05 && PARTICLE_SYMPTOMS.includes(S.active)) return 1;
  return n;
}

// Which symptoms are made of PARTICLES, as opposed to being drawn from the clock
// (`tunnel`, `swim`, `fractal`, `shimmer`, `pulse`) or from a seeded structure
// (`bloom`, `veins`). Named once: `targetCount`'s round-to-zero floor and the
// smoke suite's "the pool is not empty" assertion are the same question, and when
// they were two hand-written lists the second one went stale first.
export const PARTICLE_SYMPTOMS = ['static', 'tracers', 'crawl', 'spiders', 'glitter', 'smear', 'embers'];

function rand(a, b) { return a + Math.random() * (b - a); }

function spawnParticle(S, fromTop) {
  const w = paneRect.width, h = paneRect.height;
  const wind = S.cur.windKph / 60; // 0..~1.5
  if (S.active === 'rain') {
    // z is depth: 0 is far (short, thin, faint, slow), 1 is close to the glass.
    // Squared so most of the rain is in the distance and the near drops count.
    const z = Math.random() ** 2;
    const I = S.dispIntensity;
    const vy = (420 + 720 * z) * (0.6 + I) * rand(0.9, 1.1);
    return {
      x: rand(-0.15 * w, w), y: fromTop ? rand(-h, 0) : rand(0, h),
      z,
      len: dropSize(z, I).len * rand(0.8, 1.2),
      wid: dropSize(z, I).wid,
      // A few of the nearer drops pass through lamplight; only shows after dark.
      glint: z > 0.3 && Math.random() < GLINT_SHARE,
      vy,
      vx: (120 + 300 * wind) * (0.5 + 0.5 * z) + rand(-25, 25),
      a: (0.32 + 0.55 * z) * rand(0.8, 1.1),
      // Every drop lands on the ground at the depth it falls at: far ones near
      // the horizon, near ones at the foot of the pane.
      land: h * (RAIN_HORIZON + (1 - RAIN_HORIZON) * Math.min(1, 0.04 + z * rand(0.9, 1.05))),
    };
  }
  if (S.active === 'snow') {
    // depth: most flakes far (small, slow, faint), a few close (big, quick, soft), so the snow has layers
    const z = Math.pow(Math.random(), 2.2);
    const r = 0.7 + 4.2 * z * z + rand(0, 0.6);
    return {
      x: rand(0, w), y: fromTop ? rand(-h, 0) : rand(0, h), z,
      r, vy: (14 + 70 * z) * rand(0.8, 1.2) * (0.7 + S.dispIntensity), vx: (12 + 40 * z) * wind,
      sway: rand(0.4, 1.3), swayAmp: 4 + 22 * z, phase: rand(0, Math.PI * 2), flut: rand(0, Math.PI * 2),
      a: (0.28 + 0.6 * Math.min(1, z * 1.6)) * rand(0.8, 1.05),
    };
  }
  if (S.active === 'wind') {
    // Long, near-horizontal gust streaks blowing across the pane.
    return {
      x: rand(-0.3 * w, w * 0.2), y: rand(0, h),
      len: rand(30, 80) * (0.6 + S.dispIntensity), vx: rand(500, 850) * (0.6 + S.dispIntensity),
      vy: rand(-20, 20), a: rand(0.06, 0.16),
    };
  }
  // ── drug symptoms ──────────────────────────────────────────────────────────
  // These do not fall. Weather comes from above and leaves at the bottom; a
  // symptom is already inside the eye, so every one of these is seeded across
  // the whole pane and recycles in place rather than off the edge.
  if (S.active === 'static') {
    // TV grain. No motion at all: it re-rolls its own alpha every frame, which
    // is what makes it read as noise rather than as dust.
    return {
      x: rand(0, w), y: rand(0, h), r: rand(0.6, 1.5),
      a: rand(0.10, 0.45), flick: rand(0, Math.PI * 2), life: rand(0.05, 0.4),
    };
  }
  if (S.active === 'tracers') {
    // A bright point that drags its own recent past behind it.
    const ang = rand(0, Math.PI * 2), sp = rand(18, 70) * (0.5 + S.dispIntensity);
    return {
      x: rand(0, w), y: rand(0, h),
      vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
      len: rand(14, 46) * (0.5 + S.dispIntensity), r: rand(1.0, 2.2),
      a: rand(0.25, 0.6), hue: rand(0, 360),
    };
  }
  if (S.active === 'crawl') {
    // Lattice points that creep on a slow shared field. The surface is moving
    // and it is not going anywhere.
    return {
      x: rand(0, w), y: rand(0, h), r: rand(0.9, 2.0),
      phase: rand(0, Math.PI * 2), sway: rand(0.25, 0.8),
      amp: rand(3, 11) * (0.5 + S.dispIntensity), a: rand(0.18, 0.45),
      ox: 0, oy: 0,
    };
  }
  if (S.active === 'spiders') {
    // Something small and dark at the edge of sight. It SCUTTLES — a burst of
    // motion, then dead still — because a thing that moves continuously is an
    // animation and a thing that stops is a thing you think you saw. Seeded
    // toward the pane's edges, since the whole complaint is peripheral.
    const edge = Math.random() < 0.5;
    return {
      x: edge ? (Math.random() < 0.5 ? rand(0, w * 0.22) : rand(w * 0.78, w)) : rand(0, w),
      y: edge ? rand(0, h) : (Math.random() < 0.5 ? rand(0, h * 0.25) : rand(h * 0.75, h)),
      r: rand(1.6, 3.4), a: rand(0.3, 0.62),
      ang: rand(0, Math.PI * 2), sp: rand(90, 260),
      // Start still, counting down to the first dash — so a fresh field settles
      // into motion rather than every spider bolting on the same frame.
      moving: false, run: rand(0.2, 1.8), legs: rand(0, Math.PI * 2),
    };
  }
  if (S.active === 'glitter') {
    // A pinprick that is bright, brief and gone. Each carries its own age so
    // the field twinkles out of step with itself instead of blinking together —
    // a synchronised sparkle is a strobe, and this file does not do strobes.
    return {
      x: rand(0, w), y: rand(0, h), r: rand(0.8, 2.4),
      age: rand(0, 1), life: rand(0.35, 1.3), a: rand(0.4, 0.95),
      hue: rand(35, 70),
    };
  }
  if (S.active === 'smear') {
    // Light pulled sideways and left behind. Long, low-alpha, and drifting far
    // too slowly to be the thing that made it.
    return {
      x: rand(-0.2 * w, w), y: rand(0, h),
      len: rand(60, 190) * (0.5 + S.dispIntensity), th: rand(2, 7),
      vx: rand(-26, 26), a: rand(0.07, 0.20), hue: rand(180, 260),
    };
  }
  if (S.active === 'embers') {
    // Motes going UP, which nothing in the real weather does — that is the whole
    // tell that the room is not obeying the rules.
    return {
      x: rand(0, w), y: fromTop ? rand(h, h * 1.6) : rand(0, h),
      r: rand(0.9, 2.3), vy: -rand(12, 34) * (0.6 + S.dispIntensity), vx: rand(-6, 6),
      sway: rand(0.3, 1.1), phase: rand(0, Math.PI * 2),
      a: rand(0.25, 0.6), hue: rand(18, 44),
    };
  }

  // ash
  const r = rand(0.8, 2.4);
  return {
    x: rand(0, w), y: fromTop ? rand(-h, 0) : rand(0, h),
    r, vy: rand(18, 45) * (0.7 + S.dispIntensity), vx: 20 * wind,
    sway: rand(0.3, 1.2), phase: rand(0, Math.PI * 2), a: rand(0.35, 0.7),
    flick: rand(0, Math.PI * 2),
  };
}

// One filament: a run of points wandering inward from a corner, splitting as it
// goes. Returns a flat list of {x, y, at} where `at` is how far along the strand
// the point sits, 0..1 — that is what `grown` is compared against, so a branch
// appears when its parent has got that far rather than all at once.
function growStrand(x, y, dx, dy) {
  const pts = [{ x, y, at: 0, br: 0 }];
  const steps = 14;
  let ang = Math.atan2(dy, dx) + rand(-0.4, 0.4);
  for (let i = 1; i <= steps; i++) {
    ang += rand(-0.45, 0.45);
    const step = rand(10, 26);
    x += Math.cos(ang) * step;
    y += Math.sin(ang) * step;
    pts.push({ x, y, at: i / steps, br: 0 });
    // A side branch is its own short run hung off this point, drawn only once
    // the trunk has reached it.
    if (i > 3 && Math.random() < 0.35) {
      let bx = x, by = y, ba = ang + (Math.random() < 0.5 ? 1 : -1) * rand(0.5, 1.1);
      for (let j = 1; j <= 4; j++) {
        ba += rand(-0.3, 0.3);
        bx += Math.cos(ba) * rand(6, 15);
        by += Math.sin(ba) * rand(6, 15);
        pts.push({ x: bx, y: by, at: i / steps, br: i });
      }
    }
  }
  return pts;
}

function reseed(S) {
  refreshThemeColors();
  S.particles = [];
  splashes = [];
  curtains = [];
  S.fogBlobs = [];
  S.strands = [];
  if (S.active === 'fog') {
    const n = Math.round(3 + 3 * S.cur.intensity);
    for (let i = 0; i < n; i++) {
      S.fogBlobs.push({
        x: rand(0, paneRect.width), y: rand(0, paneRect.height),
        r: rand(paneRect.width * 0.25, paneRect.width * 0.6),
        vx: rand(-8, 8) + S.cur.windKph * 0.4, a: rand(0.04, 0.10),
      });
    }
    return;
  }
  // `bloom` reuses the fog blob pool: soft radial masses, but breathing in place
  // rather than drifting across. Light sources swelling is the symptom.
  if (S.active === 'bloom') {
    const n = Math.round(4 + 5 * S.cur.intensity);
    for (let i = 0; i < n; i++) {
      S.fogBlobs.push({
        x: rand(0, paneRect.width), y: rand(0, paneRect.height),
        r: rand(paneRect.width * 0.06, paneRect.width * 0.20),
        vx: rand(-3, 3), a: rand(0.05, 0.13),
        phase: rand(0, Math.PI * 2), rate: rand(0.5, 1.4), hue: rand(0, 360),
      });
    }
    return;
  }
  // `veins` grows filaments in from the corners. The BRANCHING is decided once,
  // here, and never again: a filament re-rolled per frame is grain with extra
  // steps. What moves is how much of each one has been revealed.
  if (S.active === 'veins') {
    const n = Math.round(3 + 4 * S.cur.intensity);
    for (let i = 0; i < n; i++) {
      const fromLeft = i % 2 === 0;
      const fromTop = (i >> 1) % 2 === 0;
      const ox = fromLeft ? rand(-10, paneRect.width * 0.12) : rand(paneRect.width * 0.88, paneRect.width + 10);
      const oy = fromTop ? rand(-10, paneRect.height * 0.18) : rand(paneRect.height * 0.82, paneRect.height + 10);
      S.strands.push({
        pts: growStrand(ox, oy, fromLeft ? 1 : -1, fromTop ? 1 : -1),
        grown: 0, rate: rand(0.10, 0.30), a: rand(0.18, 0.42),
      });
    }
    return;
  }
  // `tunnel`, `swim`, `fractal`, `shimmer` and `pulse` are whole-field and hold
  // no state of their own — they are drawn from the clock. Nothing to seed.
  if (['tunnel', 'swim', 'fractal', 'shimmer', 'pulse'].includes(S.active)) return;

  const n = targetCount(S);
  for (let i = 0; i < n; i++) S.particles.push(spawnParticle(S, false));
}

// The air the rain falls through: a low mist off the wet ground, brightest just
// under the horizon where the most rain is seen edge-on, and a few broad curtains
// of heavier rain drifting across with the wind at different distances.
function drawRainAir(S, dt, w, h, gust) {
  const I = S.dispIntensity, P = S.presence;
  if (!ctx.createLinearGradient) return;
  const hy = h * RAIN_HORIZON;
  const mist = ctx.createLinearGradient(0, hy - h * 0.08, 0, h);
  const ma = (0.05 + 0.1 * I) * P;
  mist.addColorStop(0, `rgba(${rainRGB},0)`);
  mist.addColorStop(0.12, `rgba(${rainRGB},${ma.toFixed(3)})`);
  mist.addColorStop(0.5, `rgba(${rainRGB},${(ma * 0.4).toFixed(3)})`);
  mist.addColorStop(1, `rgba(${rainRGB},${(ma * 0.15).toFixed(3)})`);
  ctx.globalAlpha = 1;
  ctx.fillStyle = mist;
  ctx.fillRect(0, hy - h * 0.08, w, h - hy + h * 0.08);

  const want = Math.round(2 + 3 * I);
  const wind = S.cur.windKph / 60;
  while (curtains.length < want) {
    const z = Math.random();
    curtains.push({ x: rand(-0.4 * w, w), w: w * rand(0.15, 0.4), a: rand(0.025, 0.06), z,
      v: (10 + 50 * wind) * (0.4 + z) });
  }
  if (curtains.length > want) curtains.length = want;
  for (const c of curtains) {
    c.x += c.v * gust * dt;
    if (c.x > w + 20) { c.x = -c.w - rand(0, w * 0.3); c.w = w * rand(0.15, 0.4); }
    // a curtain stands on the ground at its own depth, so a near one reaches lower
    const foot = h * (RAIN_HORIZON + (1 - RAIN_HORIZON) * c.z);
    const g = ctx.createLinearGradient(c.x, 0, c.x + c.w, 0);
    const a = c.a * (0.5 + I) * P;
    g.addColorStop(0, `rgba(${rainRGB},0)`);
    g.addColorStop(0.5, `rgba(${rainRGB},${a.toFixed(3)})`);
    g.addColorStop(1, `rgba(${rainRGB},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(c.x, 0, c.w, foot);
  }
}

function drawBase(S, dt, w, h) {
  if (S.active === 'fog') {
    if (!S.fogBlobs.length) reseed(S);  // pane may have been collapsed at reseed time
    for (const b of S.fogBlobs) {
      b.x += b.vx * dt;
      if (b.x - b.r > w) b.x = -b.r;
      if (b.x + b.r < 0) b.x = w + b.r;
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
      g.addColorStop(0, `rgba(200,205,210,${b.a * S.presence})`);
      g.addColorStop(1, 'rgba(200,205,210,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  // ── DRUG SYMPTOMS ──────────────────────────────────────────────────────────
  // Weather falls. A symptom is already behind the eye, so none of these enter
  // from an edge and none of them leave by one. Each replicates one thing its
  // drugs actually do to sight, which is the same discipline the withdrawal
  // prose is written under: the specific event, never the mood.
  //
  // ⚠ This canvas is an OVERLAY and cannot distort what is underneath it. Any
  // symptom that warps the world itself (the drunk sway, psychedelic breathing)
  // belongs to flight-drugfx.js, which owns the flight canvas, or to the CSS
  // `#trip-overlay`. What lives here is anything additive: grain, trails,
  // closure, swell.

  if (S.active === 'tunnel') {
    // Peripheral closure. Opiates and the k-hole both narrow the field; the
    // breathing is what stops it reading as a static vignette.
    const br = 1 + 0.06 * Math.sin(fxClock * 0.9);
    const inner = Math.max(w, h) * (0.62 - 0.34 * S.dispIntensity) * br;
    const outer = Math.max(w, h) * 0.82;
    const g = ctx.createRadialGradient(w / 2, h / 2, inner, w / 2, h / 2, outer);
    g.addColorStop(0, 'rgba(6,7,9,0)');
    g.addColorStop(1, `rgba(6,7,9,${(0.30 + 0.5 * S.dispIntensity) * S.presence})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    return;
  }

  if (S.active === 'swim') {
    // The room will not hold still. Broad soft bands sliding at a rate that has
    // nothing to do with anything, which is the whole complaint.
    const bands = 5;
    for (let i = 0; i < bands; i++) {
      const ph = fxClock * (0.18 + i * 0.045) + i * 1.7;
      const y = ((Math.sin(ph) * 0.5 + 0.5) * (h + 200)) - 100;
      const th = h * (0.22 + 0.10 * Math.sin(ph * 0.6));
      const g = ctx.createLinearGradient(0, y - th / 2, 0, y + th / 2);
      const a = (0.030 + 0.055 * S.dispIntensity) * S.presence;
      g.addColorStop(0, 'rgba(150,160,175,0)');
      g.addColorStop(0.5, `rgba(150,160,175,${a})`);
      g.addColorStop(1, 'rgba(150,160,175,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y - th / 2, w, th);
    }
    return;
  }

  if (S.active === 'fractal') {
    // Geometry coming out of the middle of the room. Rings of rotating polygons
    // that grow outward, fade, and are replaced from behind — so it reads as
    // something unfolding rather than as a spinning logo. The sides climb with
    // intensity, which is what makes a strong dose look BUSIER and not brighter.
    const rings = 5;
    const sides = 3 + Math.round(4 * S.dispIntensity);
    const maxR = Math.max(w, h) * 0.62;
    ctx.lineWidth = 1;
    for (let i = 0; i < rings; i++) {
      // Each ring's own position in a shared 0..1 growth cycle, offset so they
      // are always at five different stages of the same unfolding.
      const t = ((fxClock * 0.16 + i / rings) % 1);
      const r = 12 + t * maxR;
      const spin = fxClock * 0.25 * (i % 2 ? -1 : 1) + i;
      const a = Math.sin(t * Math.PI) * (0.10 + 0.30 * S.dispIntensity) * S.presence;
      if (a <= 0.002) continue;
      ctx.strokeStyle = `hsla(${(fxClock * 14 + i * 47) % 360},80%,68%,${a})`;
      ctx.beginPath();
      for (let s = 0; s <= sides; s++) {
        const th = spin + (s / sides) * Math.PI * 2;
        const px = w / 2 + Math.cos(th) * r, py = h / 2 + Math.sin(th) * r * 0.82;
        if (s === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    return;
  }

  if (S.active === 'shimmer') {
    // Air over hot tarmac, indoors. Narrow vertical bands whose brightness runs
    // on a travelling wave, so the whole field wavers without anything in it
    // moving — the reason this is not `swim`, which slides.
    const cols = Math.max(8, Math.round(w / 26));
    const bw = w / cols;
    for (let i = 0; i < cols; i++) {
      const ph = fxClock * 1.6 + i * 0.55;
      const a = (0.018 + 0.055 * S.dispIntensity) * S.presence * (0.5 + 0.5 * Math.sin(ph));
      if (a <= 0.002) continue;
      const off = Math.sin(ph * 0.7) * 3 * (0.4 + S.dispIntensity);
      ctx.fillStyle = `rgba(214,226,236,${a})`;
      ctx.fillRect(i * bw + off, 0, bw * 0.72, h);
    }
    return;
  }

  if (S.active === 'pulse') {
    // Something with a heartbeat that is not the room's. A soft radial swell on
    // a two-beat rhythm — a lub-dup, not a metronome — kept well under the rate
    // anything could read as a flicker.
    // ⚠ A BASELINE UNDER THE BEAT, and the smoke is why. A pure `sin³` spends most
    // of its cycle at nothing, so between beats the effect drew literally zero
    // paint — invisible for three quarters of every second while the game believed
    // the player was on something, and for a whole sampled window in the harness.
    // A wash that is always there and swells twice per beat is the symptom anyway:
    // what you notice is not the light arriving, it is that it will not hold still.
    const beat = fxClock * 1.15;
    const b = 0.35 + 0.65 * (Math.max(0, Math.sin(beat)) ** 3 * 0.75 + Math.max(0, Math.sin(beat - 0.42)) ** 3 * 0.25);
    const a = b * (0.06 + 0.16 * S.dispIntensity) * S.presence;
    if (a > 0.002) {
      const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.72);
      g.addColorStop(0, `rgba(255,176,120,${a})`);
      g.addColorStop(0.55, `rgba(255,120,90,${a * 0.45})`);
      g.addColorStop(1, 'rgba(255,90,70,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    return;
  }

  if (S.active === 'veins') {
    // Filaments creeping in from the corners. Nothing moves — more of each one
    // simply exists than did a second ago, which is a great deal more unpleasant
    // than something crawling toward you.
    if (!S.strands.length) reseed(S);
    ctx.lineCap = 'round';
    for (const s of S.strands) {
      s.grown = Math.min(1, s.grown + s.rate * dt);
      ctx.strokeStyle = `rgba(${veinRGB},${s.a * S.presence * (0.4 + 0.6 * S.dispIntensity)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      let pen = false;
      for (const p of s.pts) {
        if (p.at > s.grown) { pen = false; continue; }
        // A branch starts a new sub-path; without this every branch is joined
        // back to the trunk by a straight line across the pane.
        if (!pen || p.br) {
          if (p.br && pen) { ctx.stroke(); ctx.beginPath(); }
          ctx.moveTo(p.x, p.y); pen = true;
        } else ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    return;
  }

  if (S.active === 'bloom') {
    // Light sources swelling and subsiding. Blobs breathe in place; the hue
    // drift is slow enough to be noticed rather than seen.
    if (!S.fogBlobs.length) reseed(S);
    for (const b of S.fogBlobs) {
      b.phase += b.rate * dt;
      b.x += b.vx * dt;
      if (b.x < -b.r) b.x = w + b.r; else if (b.x - b.r > w) b.x = -b.r;
      const swell = 1 + 0.35 * Math.sin(b.phase) * (0.4 + S.dispIntensity);
      const r = Math.max(2, b.r * swell);
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, r);
      const a = b.a * (0.6 + 0.4 * Math.sin(b.phase * 0.7)) * S.presence * (0.5 + S.dispIntensity);
      g.addColorStop(0, `hsla(${(b.hue + fxClock * 6) % 360},70%,68%,${Math.max(0, a)})`);
      g.addColorStop(1, 'hsla(0,0%,60%,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  // Keep the pool sized to the current target (intensity can change live).
  const want = targetCount(S);
  while (S.particles.length < want) S.particles.push(spawnParticle(S, true));
  if (S.particles.length > want) S.particles.length = want;

  if (S.active === 'rain') {
    const spr = getDropSprite();
    const night = bgIsLightCached ? 0 : glintAmount(rainLight);
    const gspr = night > 0.05 ? getGlintSprite() : null;
    const lit = bgIsLightCached ? 1 : rainLit(rainLight);
    const d = curDpr;
    // Gusts lean the whole sheet a little, slowly.
    const gust = 1 + 0.25 * Math.sin(fxClock * 0.7) * Math.sin(fxClock * 0.23 + 1.3);
    drawRainAir(S, dt, w, h, gust);
    for (const p of S.particles) {
      const vx = p.vx * gust;
      p.x += vx * dt; p.y += p.vy * dt;
      if (p.y >= p.land) {
        if (splashes.length < 220 && (p.z > 0.12 || Math.random() < 0.35)) {
          splashes.push({ x: p.x, y: p.land, t: 0, r: 0.6 + 3.5 * p.z, a: p.a * lit, z: p.z });
        }
        Object.assign(p, spawnParticle(S, true)); continue;
      }
      if (p.y > h || p.x > w + 40) { Object.assign(p, spawnParticle(S, true)); continue; }
      // Turn the sprite onto the drop's velocity; its head sits at (p.x, p.y).
      const sp = Math.hypot(vx, p.vy);
      const cs = p.vy / sp, sn = -vx / sp;
      ctx.setTransform(d * cs, d * sn, -d * sn, d * cs, d * p.x, d * p.y);
      ctx.globalAlpha = p.a * S.presence * lit;
      if (spr) {
        ctx.drawImage(spr, -p.wid / 2, -p.len, p.wid, p.len);
        if (gspr && p.glint) {
          ctx.globalAlpha = p.a * S.presence * night;
          ctx.drawImage(gspr, -p.wid / 2, -p.len, p.wid, p.len);
        }
      } else {
        ctx.strokeStyle = `rgb(${rainRGB})`; ctx.lineWidth = p.wid;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -p.len); ctx.stroke();
      }
    }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    // Splashes: a crown of flecks thrown up, then a ripple spreading on the
    // ground. Both are flattened by how far off the drop landed, so a ring at
    // the horizon is a dash and one at your feet is nearly round.
    ctx.strokeStyle = `rgb(${rainRGB})`;
    ctx.fillStyle = `rgb(${rainRGB})`;
    for (let i = splashes.length - 1; i >= 0; i--) {
      const s = splashes[i];
      s.t += dt;
      const life = 0.25 + 0.45 * s.z;
      const k = s.t / life;
      if (k >= 1) { splashes[i] = splashes[splashes.length - 1]; splashes.pop(); continue; }
      const fade = (1 - k) * s.a * S.presence;
      const flat = 0.1 + 0.28 * s.z;
      const rr = s.r * (0.3 + 1.4 * Math.sqrt(k));
      ctx.lineWidth = 0.5 + 0.7 * s.z;
      ctx.globalAlpha = fade * 0.7;
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, rr, rr * flat, 0, 0, Math.PI * 2);
      ctx.stroke();
      if (s.z > 0.45 && k > 0.3) {   // a second, inner ring on the near ones
        ctx.globalAlpha = fade * 0.35;
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, rr * 0.55, rr * 0.55 * flat, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (k < 0.45) {
        const kk = k / 0.45;
        const up = s.r * 2.4 * kk * (1 - kk) * (0.3 + s.z);
        const fl = Math.max(1, 1.6 * s.z);
        ctx.globalAlpha = fade;
        ctx.fillRect(s.x - s.r * kk * 1.1, s.y - up, fl, fl);
        ctx.fillRect(s.x + s.r * kk * 0.9, s.y - up * 0.8, fl, fl);
        if (s.z > 0.5) ctx.fillRect(s.x + s.r * kk * 0.1, s.y - up * 1.3, fl, fl);
      }
    }
    ctx.globalAlpha = 1;
    return;
  }

  if (S.active === 'wind') {
    ctx.strokeStyle = 'rgba(210,215,220,0.7)';
    ctx.lineWidth = 1;
    for (const p of S.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.x - p.len > w) { Object.assign(p, spawnParticle(S, false)); continue; }
      ctx.globalAlpha = p.a * S.presence;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.len, p.y - (p.vy / p.vx) * p.len);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    return;
  }

  if (S.active === 'static') {
    // Re-rolls alpha per particle per frame. The grain does not move, it
    // reconsiders, which is the difference between snow and noise.
    for (const p of S.particles) {
      p.flick += dt * 40;
      const a = p.a * (0.35 + 0.65 * Math.abs(Math.sin(p.flick))) * S.presence;
      ctx.fillStyle = `rgba(228,232,238,${a})`;
      ctx.fillRect(p.x, p.y, p.r * 2, p.r * 2);
    }
    return;
  }

  if (S.active === 'tracers') {
    // The trail is drawn from the point back along its own velocity, so it
    // always lags the direction of travel rather than pointing anywhere fixed.
    ctx.lineCap = 'round';
    for (const p of S.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.x < -40) p.x = w + 40; else if (p.x > w + 40) p.x = -40;
      if (p.y < -40) p.y = h + 40; else if (p.y > h + 40) p.y = -40;
      const sp = Math.hypot(p.vx, p.vy) || 1;
      const tx = p.x - (p.vx / sp) * p.len, ty = p.y - (p.vy / sp) * p.len;
      const g = ctx.createLinearGradient(p.x, p.y, tx, ty);
      const a = p.a * S.presence;
      g.addColorStop(0, `hsla(${(p.hue + fxClock * 20) % 360},80%,70%,${a})`);
      g.addColorStop(1, 'hsla(0,0%,70%,0)');
      ctx.strokeStyle = g;
      ctx.lineWidth = p.r;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    return;
  }

  if (S.active === 'crawl') {
    // Every point creeps around its own origin on a shared slow field. Nothing
    // travels; the surface is just never where it was.
    for (const p of S.particles) {
      p.phase += p.sway * dt;
      p.ox = Math.sin(p.phase) * p.amp;
      p.oy = Math.cos(p.phase * 0.83) * p.amp * 0.7;
      const a = p.a * (0.6 + 0.4 * Math.sin(p.phase * 1.3)) * S.presence;
      ctx.fillStyle = `rgba(196,186,208,${Math.max(0, a)})`;
      ctx.beginPath();
      ctx.arc(p.x + p.ox, p.y + p.oy, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (S.active === 'spiders') {
    // Dash, stop, dash. `run` is a countdown and `moving` says which of the two
    // it is counting down — one timer, two states, so a spider that has just
    // stopped can never also be drawn mid-stride.
    for (const p of S.particles) {
      p.run -= dt;
      if (p.run <= 0) {
        p.moving = !p.moving;
        p.run = p.moving ? rand(0.12, 0.4) : rand(0.3, 2.2);
        if (p.moving) p.ang = rand(0, Math.PI * 2);
      }
      if (p.moving) {
        p.x += Math.cos(p.ang) * p.sp * dt;
        p.y += Math.sin(p.ang) * p.sp * dt;
        p.legs += dt * 22;
      }
      if (p.x < -20 || p.x > w + 20 || p.y < -20 || p.y > h + 20) { Object.assign(p, spawnParticle(S, false)); continue; }
      const a = p.a * S.presence;
      ctx.fillStyle = `rgba(${spiderRGB},${a})`;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.r, p.r * 0.72, p.ang, 0, Math.PI * 2);
      ctx.fill();
      // Legs: four strokes that only tick over while it is actually running, so
      // a stopped one is a smudge and a moving one is unmistakably an animal.
      ctx.strokeStyle = `rgba(${spiderRGB},${a * 0.8})`;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let k = 0; k < 4; k++) {
        const th = p.ang + (k < 2 ? 1 : -1) * (0.6 + (k % 2) * 0.7) + Math.sin(p.legs + k) * 0.22;
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x + Math.cos(th) * p.r * 2.1, p.y + Math.sin(th) * p.r * 2.1);
      }
      ctx.stroke();
    }
    return;
  }

  if (S.active === 'glitter') {
    // Each pinprick lives its own short life and is replaced where it lies. The
    // brightness curve is a sine over that life, so nothing pops on — which is
    // the difference between a sparkle and a flicker.
    for (const p of S.particles) {
      p.age += dt;
      if (p.age >= p.life) { Object.assign(p, spawnParticle(S, false), { age: 0 }); continue; }
      const t = p.age / p.life;
      const a = p.a * Math.sin(t * Math.PI) * S.presence;
      if (a <= 0.004) continue;
      ctx.fillStyle = `hsla(${p.hue},90%,82%,${a})`;
      const r = p.r * (0.6 + 0.8 * Math.sin(t * Math.PI));
      // A cross rather than a dot: a point of light in the eye has rays.
      ctx.fillRect(p.x - r * 3, p.y - r * 0.35, r * 6, r * 0.7);
      ctx.fillRect(p.x - r * 0.35, p.y - r * 3, r * 0.7, r * 6);
    }
    return;
  }

  if (S.active === 'smear') {
    // Horizontal pulls of light, fading along their own length toward where the
    // thing that made them used to be.
    for (const p of S.particles) {
      p.x += p.vx * dt;
      if (p.x - p.len > w + 40) p.x = -40; else if (p.x + p.len < -40) p.x = w + 40;
      const g = ctx.createLinearGradient(p.x, p.y, p.x - p.len, p.y);
      const a = p.a * S.presence * (0.5 + S.dispIntensity);
      g.addColorStop(0, `hsla(${p.hue},60%,78%,${a})`);
      g.addColorStop(1, `hsla(${p.hue},60%,78%,0)`);
      ctx.fillStyle = g;
      ctx.fillRect(p.x - p.len, p.y - p.th / 2, p.len, p.th);
    }
    return;
  }

  if (S.active === 'embers') {
    for (const p of S.particles) {
      p.phase += p.sway * dt;
      p.x += (p.vx + Math.sin(p.phase) * 9) * dt;
      p.y += p.vy * dt;
      if (p.y < -6) { Object.assign(p, spawnParticle(S, false), { y: h + 6, x: rand(0, w) }); continue; }
      const a = p.a * (0.6 + 0.4 * Math.sin(p.phase * 1.6)) * S.presence;
      ctx.fillStyle = `hsla(${p.hue},85%,62%,${Math.max(0, a)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }

  if (S.active === 'snow') { drawSnowFlakes(S, dt, w, h); return; }
  // ash: a drifting-flake path with a flicker.
  for (const p of S.particles) {
    p.phase += p.sway * dt;
    p.x += (p.vx + Math.sin(p.phase) * (12 + 8 * (p.sway))) * dt;
    p.y += p.vy * dt;
    if (p.y > h + 4) { Object.assign(p, spawnParticle(S, false), { y: -4, x: rand(0, w) }); continue; }
    if (p.x > w + 4) p.x = -4; else if (p.x < -4) p.x = w + 4;
    let alpha = p.a;
    if (S.active === 'ash') { p.flick += dt * 4; alpha = p.a * (0.7 + 0.3 * Math.sin(p.flick)); }
    alpha *= S.presence;
    ctx.fillStyle = S.active === 'snow'
      ? `rgba(235,240,248,${alpha})`
      : `rgba(120,116,110,${alpha})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Snow: each flake by its depth (spawnParticle), on a soft sprite so the near ones are out-of-focus blobs and the far
// ones crisp points, swaying on two waves of its own, all of it pushed by a slow gust that comes and goes.
let snowSprite = null, snowGustT = 0;
function snowSpriteCanvas() {
  if (snowSprite) return snowSprite;
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d'); if (!g) return (snowSprite = c);
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(244,247,252,1)'); gr.addColorStop(0.45, 'rgba(236,241,250,0.85)'); gr.addColorStop(1, 'rgba(230,236,248,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 32, 32);
  return (snowSprite = c);
}
function drawSnowFlakes(S, dt, w, h) {
  const spr = snowSpriteCanvas();
  snowGustT += dt;
  const gust = 0.5 + 0.5 * Math.sin(snowGustT * 0.23) * Math.sin(snowGustT * 0.071 + 1.3);
  for (const p of S.particles) {
    p.phase += p.sway * dt; p.flut += dt * (2.1 + p.sway);
    const z = p.z ?? 0.5;
    p.x += (p.vx * (0.6 + 1.2 * gust) + Math.cos(p.phase) * (p.swayAmp ?? 12) + Math.sin(p.flut) * 3 * z) * dt;
    p.y += p.vy * (1 + 0.15 * Math.sin(p.flut * 0.5)) * dt;
    if (p.y > h + 8) { Object.assign(p, spawnParticle(S, false), { y: -8, x: rand(0, w) }); continue; }
    if (p.x > w + 8) p.x = -8; else if (p.x < -8) p.x = w + 8;
    const alpha = p.a * S.presence;
    if (alpha <= 0.01) continue;
    // a near flake is drawn wider and softer than its body, as a lens out of focus sees it
    const d = p.r * (2.2 + 1.6 * Math.max(0, z - 0.7) / 0.3);
    ctx.globalAlpha = Math.min(1, alpha * (z > 0.75 ? 0.7 : 1));
    ctx.drawImage(spr, p.x - d / 2, p.y - d / 2, d, d);
  }
  ctx.globalAlpha = 1;
}

// A named-event colour overlay drawn over the base precip effect. Phase scales it:
// full at peak, softer in approach/passing. Ion storm adds intermittent flashes.
function drawEventOverlay(dt, w, h) {
  const m = eventFx.phase === 'peak' ? 1 : 0.55;
  if (eventFx.type === 'acid_rain') {
    ctx.fillStyle = `rgba(150,200,40,${0.05 + 0.06 * m})`;   // caustic yellow-green wash
    ctx.fillRect(0, 0, w, h);
    // Etch marks: short-lived bright pits where a drop has just landed and started
    // eating something. The wash alone reads as a colour grade; these read as the
    // rain doing damage, which is the whole point of the event.
    etchTimer -= dt;
    if (etchTimer <= 0) {
      etchTimer = 0.05 / m;
      etches.push({ x: rand(0, w), y: rand(0, h), r: rand(1, 2.6), a: 0.55 * m });
      if (etches.length > 70) etches.shift();
    }
    for (let i = etches.length - 1; i >= 0; i--) {
      const e = etches[i];
      e.a -= dt * 1.4;
      if (e.a <= 0) { etches.splice(i, 1); continue; }
      ctx.fillStyle = `rgba(220,255,120,${e.a})`;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
      ctx.fill();
    }
    return;
  }
  if (eventFx.type === 'rainbow' || eventFx.type === 'double_rainbow' || eventFx.type === 'triple_rainbow') {
    drawRainbow(w, h, m, eventFx.type === 'triple_rainbow' ? 3 : eventFx.type === 'double_rainbow' ? 2 : 1);
    return;
  }
  if (eventFx.type === 'ion_storm') {
    // No tint: the air is clear and the storm is the lightning. Strikes come
    // several a second at the peak, and in between the deck flickers with
    // cloud-to-cloud discharge that never reaches the ground. dt-scaled so the
    // frequency is frame-rate independent.
    flashA = Math.max(0, flashA - dt * 5);
    ccA = Math.max(0, ccA - dt * 3);
    const flashesPerSec = eventFx.phase === 'peak' ? 1.6 : 0.5;
    const ccPerSec = eventFx.phase === 'peak' ? 2.4 : 0.9;
    if (Math.random() < flashesPerSec * dt) { flashA = 0.3 + 0.4 * m; spawnArc(w, h, m); }
    if (Math.random() < ccPerSec * dt) { ccA = 0.18 + 0.22 * m * Math.random(); ccX = Math.random(); }
    if (ccA > 0.01) {
      const g = ctx.createRadialGradient(ccX * w, 0, 0, ccX * w, 0, w * 0.6);
      g.addColorStop(0, `rgba(225,232,255,${ccA})`);
      g.addColorStop(1, 'rgba(225,232,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h * 0.6);
    }
    if (flashA > 0.01) { ctx.fillStyle = `rgba(230,238,255,${flashA})`; ctx.fillRect(0, 0, w, h); }
    drawArcs(dt);
  }
}

// ── Rainbows ────────────────────────────────────────────────────────────────
// Arcs struck through the pane from a centre well below it, so what shows is the
// top of something much larger than the window — which is what a rainbow looks
// like from a street. Bands are drawn outer-first at low alpha and composited
// with `lighter`, so they read as light rather than as paint.
//
// `count` is 1 or 3. The second arc is the reflection and so its bands run in
// REVERSE (red inside, violet outside) — the detail that makes a double read as
// a real one rather than as the same picture drawn twice; the third is fainter
// again. Everything else about it is the same code.
const BOW_BANDS = [
  [255, 70, 84], [255, 150, 60], [255, 226, 96],
  [110, 230, 130], [90, 200, 255], [120, 130, 255], [205, 110, 255],
];

function drawRainbow(w, h, m, count) {
  const cx = w * 0.5;
  const cy = h * 1.35;                 // centre below the pane: we see the crown only
  const base = h * 1.05;               // primary arc radius
  const bandW = Math.max(2, h * 0.022);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'butt';
  for (let arc = 0; arc < count; arc++) {
    // Each successive arc sits further out, is dimmer, and (from the second on)
    // has its colours reversed.
    const r0 = base * (1 + arc * 0.17);
    const alpha = (0.16 * m) / (1 + arc * 1.3);
    if (alpha < 0.004) continue;
    for (let i = 0; i < BOW_BANDS.length; i++) {
      const idx = arc % 2 === 1 ? BOW_BANDS.length - 1 - i : i;
      const [r, g, b] = BOW_BANDS[idx];
      ctx.strokeStyle = `rgba(${r},${g},${b},${alpha})`;
      ctx.lineWidth = bandW;
      ctx.beginPath();
      ctx.arc(cx, cy, r0 + i * bandW, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
    }
  }
  // A triple is meant to be the splendid one, so it also warms the whole pane a
  // little. A single arc does not — it should feel like weather, not a filter.
  if (count >= 3) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(255,246,230,${0.035 * m})`;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();
}

// Ion arcs: a jagged discharge crawling down the pane, drawn on top of the flash.
// A full-pane white fill says "something bright happened somewhere"; a visible
// bolt says the air itself is conducting, which is what an ion storm IS.
function spawnArc(w, h, m) {
  const pts = [];
  let x = rand(w * 0.15, w * 0.85);
  let y = -4;
  const step = h / 9;
  while (y < h) {
    pts.push({ x, y });
    y += step;
    x += rand(-28, 28);
  }
  arcs.push({ pts, a: 0.5 + 0.4 * m });
}

function drawArcs(dt) {
  for (let i = arcs.length - 1; i >= 0; i--) {
    const arc = arcs[i];
    arc.a -= dt * 3.2;
    if (arc.a <= 0) { arcs.splice(i, 1); continue; }
    ctx.strokeStyle = `rgba(225,235,255,${arc.a})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(arc.pts[0].x, arc.pts[0].y);
    for (const p of arc.pts) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
}

function draw(dt) {
  const w = paneRect.width, h = paneRect.height;
  fxClock += dt;
  ctx.clearRect(0, 0, w, h);
  // Weather first, then the symptom over it. Every slot eases and draws on its own
  // state, so a shower retiring and a come-up arriving are not the same transition.
  for (const S of SLOTS) {
    updateTransition(S, dt);
    drawBase(S, dt, w, h);
  }
  if (eventFx.type) drawEventOverlay(dt, w, h);
  if (fireworksGlow) drawFireworksGlow(dt, w, h);
  if (shells.length) drawShells(dt, w, h);
  if (bursts.length) drawBursts(dt, w, h);
}

// Seed a climbing shell: a hot ember streaking up from the bottom of the pane to a burst point
// high in the sky over `leadMs`, laying a fading trail behind it. When it reaches the apex it
// detonates (spawnBurst) right there. The whistle SFX is tuned to the same lead, so its pitch
// peaks as the trail tops out. Trail/head are white-gold (the colour is revealed by the burst).
function spawnShell(rgb, leadMs) {
  const w = paneRect.width, h = paneRect.height;
  const tx = rand(w * 0.2, w * 0.8);
  const ty = rand(h * 0.1, h * 0.4);
  const sx = tx + rand(-w * 0.05, w * 0.05);   // launched with a slight lean off vertical
  shells.push({ sx, sy: h + 6, tx, ty, x: sx, y: h + 6, rgb, dur: Math.max(0.25, (leadMs || 900) / 1000), t: 0, trail: [] });
}

// Advance + draw every climbing shell. Additive blend for the glowing trail; the shell decelerates
// as it rises (easeOut) so it visibly slows near the apex before bursting. A shell that reaches its
// apex spawns its burst and is culled.
function drawShells(dt, w, h) {
  const prev = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  for (const s of shells) {
    s.t += dt;
    const p = Math.min(1, s.t / s.dur);
    const e = 1 - (1 - p) * (1 - p);   // easeOut — fast off the pad, slowing toward the apex
    s.x = s.sx + (s.tx - s.sx) * e;
    s.y = s.sy + (s.ty - s.sy) * e;
    s.trail.push({ x: s.x, y: s.y, a: 1 });
    if (s.trail.length > 16) s.trail.shift();
    for (const q of s.trail) q.a -= dt * 2.4;   // trail fades quickly behind the ember
    for (let i = 1; i < s.trail.length; i++) {
      const q0 = s.trail[i - 1], q1 = s.trail[i];
      const a = Math.max(0, q1.a);
      if (a <= 0) continue;
      ctx.strokeStyle = `rgba(255,238,190,${a * 0.6})`;
      ctx.lineWidth = 1.4 * a + 0.3;
      ctx.beginPath(); ctx.moveTo(q0.x, q0.y); ctx.lineTo(q1.x, q1.y); ctx.stroke();
    }
    const flick = 0.7 + 0.3 * Math.sin(s.t * 45);   // the ember sputters as it climbs
    ctx.fillStyle = `rgba(255,250,232,${flick})`;
    ctx.beginPath(); ctx.arc(s.x, s.y, 2.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalCompositeOperation = prev;
  for (const s of shells) if (s.t >= s.dur) spawnBurst(s.rgb, s.tx, s.ty);
  shells = shells.filter(s => s.t < s.dur);
}

// Seed one detonation: a spray of sparks radiating from a point high in the pane (the sky),
// each with an outward velocity, gravity, drag, and a lifetime. rgb tints them, with a little
// per-spark variance so the shell shimmers rather than reading as one flat colour. cx/cy default
// to a random sky point but are supplied by a climbing shell so the burst lands at its apex.
function spawnBurst(rgb, cx, cy) {
  const w = paneRect.width, h = paneRect.height;
  const [br, bg, bb] = Array.isArray(rgb) ? rgb : [255, 220, 120];
  if (cx == null) cx = rand(w * 0.2, w * 0.8);
  if (cy == null) cy = rand(h * 0.1, h * 0.4);
  const speed = rand(120, 205) * (0.75 + Math.min(1.1, (w * h) / 800000));  // scale reach with pane size
  const n = 62 + Math.floor(Math.random() * 42);
  const sparks = [];
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 + rand(-0.08, 0.08);
    const sp = speed * rand(0.4, 1);
    const v = rand(0.3, 0.9);   // per-spark colour variance toward white
    sparks.push({
      x: cx, y: cy,
      vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
      life: rand(1.2, 2), max: 2,
      r: [Math.min(255, br + (255 - br) * (1 - v)), Math.min(255, bg + (255 - bg) * (1 - v)), Math.min(255, bb + (255 - bb) * (1 - v))],
    });
  }
  bursts.push({ sparks });
}

// Advance + draw every live detonation. Additive ('lighter') blend so overlapping sparks glow;
// each spark trails a short line back along its velocity. Dead sparks (life ≤ 0) are culled and
// an emptied burst is dropped so the loop can idle once the last one fades.
function drawBursts(dt, w, h) {
  const GRAV = 90, DRAG = 0.86;
  const prev = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineWidth = 2;
  for (const b of bursts) {
    for (const s of b.sparks) {
      s.life -= dt;
      if (s.life <= 0) continue;
      const drag = Math.pow(DRAG, dt);   // frame-rate-independent drag
      s.vx *= drag;
      s.vy = s.vy * drag + GRAV * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      const a = Math.max(0, s.life / s.max);
      const [r, g, bl] = s.r;
      ctx.strokeStyle = `rgba(${r|0},${g|0},${bl|0},${a * 0.7})`;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x - s.vx * dt * 3, s.y - s.vy * dt * 3);
      ctx.stroke();
      ctx.fillStyle = `rgba(${r|0},${g|0},${bl|0},${a})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 1.9, 0, Math.PI * 2);
      ctx.fill();
    }
    b.sparks = b.sparks.filter(s => s.life > 0);
  }
  bursts = bursts.filter(b => b.sparks.length);
  ctx.globalCompositeOperation = prev;
}

// A gentle colour wash across the upper half of the pane, its hue slowly drifting and its
// alpha breathing — the reflected glow of fireworks lighting the sky. Additive-soft, kept
// faint so it reads as sky-glow rather than a tint over the whole room.
function drawFireworksGlow(dt, w, h) {
  glowT += dt;
  const hue = (glowT * 45) % 360;
  const a = 0.05 + 0.035 * (0.5 + 0.5 * Math.sin(glowT * 1.7));
  const grad = ctx.createLinearGradient(0, 0, 0, h * 0.55);
  grad.addColorStop(0, `hsla(${hue},90%,62%,${a})`);
  grad.addColorStop(1, `hsla(${hue},90%,62%,0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h * 0.55);
}

function frame(t) {
  if (!running) return;
  const dt = lastT ? Math.min((t - lastT) / 1000, 0.05) : 0;
  lastT = t;
  if (syncRect()) draw(dt);
  if (!shouldRun()) { stopLoop(); return; }   // effect fully faded out → idle
  requestAnimationFrame(frame);
}

// Keep running while anything is still on screen — including an effect mid-fade
// (active/presence) after the target has already gone to 'none'.
function shouldRun() {
  const slotBusy = SLOTS.some((S) => S.cur.effect !== 'none' || S.active !== 'none' || S.presence > 0.001);
  const busy = slotBusy || !!eventFx.type || fireworksGlow || bursts.length > 0 || shells.length > 0;
  return enabled && !suppressed && busy && !document.hidden;
}

function startLoop() {
  if (running || !shouldRun()) return;
  ensureCanvas();
  canvas.style.display = '';
  running = true;
  lastT = 0;
  // Fresh start: begin from nothing and let updateTransition fade the effect in.
  for (const S of SLOTS) { S.active = S.cur.effect; S.presence = 0; S.dispIntensity = 0; }
  if (syncRect()) for (const S of SLOTS) reseed(S);
  requestAnimationFrame(frame);
}

function stopLoop() {
  running = false;
  if (canvas) { ctx?.clearRect(0, 0, paneRect.width, paneRect.height); canvas.style.display = 'none'; }
}

// Aim one slot at a new target and make sure the loop is turning.
// Don't touch `active`/particles here — updateTransition eases toward the new target
// every frame (ramping the level, or fading out and swapping effects). While disabled
// we still stop; otherwise ensure the loop is turning so the fade actually animates
// even when the new target is 'none'.
function aimSlot(S, { effect, intensity, windKph }) {
  S.cur = { effect: effect || 'none', intensity: Math.max(0, Math.min(1, intensity || 0)), windKph: windKph || 0 };
  if (!enabled) { stopLoop(); return; }
  startLoop();
}

// Public: update the active WEATHER effect. Called by environment.js whenever the
// local weather or indoor/outdoor state changes.
export function setWeatherFx(fx) { aimSlot(weatherSlot, fx || {}); }

// Public: update the active DRUG/DREAM field symptom, on its own slot over the top of
// whatever the weather is doing. Also from environment.js, which holds the dream-beats-
// drug ordering — this end takes whichever one won and never arbitrates.
//
// ⚠ IT CARRIES NO WIND. A symptom is behind the eye and the wind does not reach it:
// `spawnParticle` reads `S.cur.windKph` for drift, and a gust blowing somebody's
// tracers sideways would be the weather leaking into the slot that exists to be
// separate from it.
export function setDrugFieldFx(fx) { aimSlot(drugSlot, { ...(fx || {}), windKph: 0 }); }

// Public: set/clear the active named-event overlay (ion_storm | acid_rain | null).
// Driven by the `weather_event` WS message; independent of the base precip effect,
// so an ion storm (no precip) still renders its overlay.
export function setWeatherEventFx(type, phase) {
  eventFx = { type: type || null, phase: phase || null };
  if (type) flashA = 0;
  // Never carry one event's live geometry into the next (or into no event at all).
  arcs = []; etches = []; etchTimer = 0;
  if (!shouldRun()) { stopLoop(); return; }
  startLoop();
}

// Public: turn the admin-fireworks sky glow on/off. Driven by the `fireworks_sky` WS message
// at show start/end. Suppressed automatically while the cockpit owns the pane (via the
// existing `suppressed` gate) — airborne pilots get the real 3D bursts instead.
export function setFireworksGlow(on) {
  fireworksGlow = !!on;
  if (on) glowT = 0;
  if (!shouldRun()) { stopLoop(); return; }
  startLoop();
}

// Public: launch a climbing shell (trail rising to a sky apex, then a particle burst) for a
// nearby firework. Driven by the `fireworks_launch` WS message when the launch is within a couple
// tiles; `leadMs` matches the whistle so the trail tops out as the pitch peaks. Gated by the same
// enabled/suppressed rules as the rest of the overlay (airborne pilots get the 3D burst instead).
export function launchFirework(rgb, leadMs) {
  if (!enabled || suppressed) return;
  ensureCanvas();
  if (!syncRect()) return;     // pane collapsed (mobile) — nothing to draw on
  spawnShell(rgb, leadMs);
  startLoop();
}

// Public: Settings gate — weatherFx toggle AND motion setting combine here.
export function setWeatherFxEnabled(on) {
  enabled = !!on;
  if (!enabled) stopLoop();
  else { refreshThemeColors(); startLoop(); }  // refresh even if already running (theme switch)
}

// Public: other panels (e.g. the cockpit windshield) that draw their own weather
// flourishes gate on this so every visual effect — lightning included — lives
// under the one WeatherFX toggle instead of having its own always-on switch.
export function isWeatherFxEnabled() {
  return enabled;
}

// Public: hard-suppress the outdoor overlay while the flight cockpit owns the pane
// (it renders its own windshield weather). Stops it immediately on embark so rain never
// flashes over the cockpit, and lets it resume for the room view on exit.
// `owner` names the panel making the claim — see `suppressors`. It defaults so an unaware caller
// behaves exactly as the old single flag did among its own calls.
export function suppressWeatherFx(on, owner = 'default') {
  if (on) suppressors.add(owner); else suppressors.delete(owner);
  suppressed = suppressors.size > 0;
  if (suppressed) stopLoop();
  else startLoop();
}

// Public: a 3D view owns the pane, so anything laid flat over the page would cover it.
export function isWeatherFxSuppressed() {
  return suppressed;
}

export function initWeatherFx() {
  document.addEventListener('visibilitychange', () => {
    if (shouldRun()) startLoop(); else stopLoop();
  });
  // The rAF loop already re-syncs the rect each frame; nothing else to wire.
}

// ── Test hook ────────────────────────────────────────────────────────────────
// The renderer's state is module-private and the effects are only reachable
// through a live rAF loop over a real pane, which is exactly why the drug
// symptoms had no coverage of any kind when they were added. This drives one
// effect through seed + N frames against a caller-supplied 2D context, so
// scripts/shapes/weatherfx-smoke.mjs can prove every name in ALL_FX actually
// draws something instead of silently doing nothing.
//
// ⚠ An unknown effect name is NOT an error at runtime: drawBase falls through
// to the snow/ash path and quietly draws nothing recognisable. That is the whole
// reason this hook returns a draw count rather than just "did it throw".
export const _test = {
  ALL_FX, WEATHER_FX, DRUG_FX, FIELD_FX, PARTICLE_SYMPTOMS,
  // ⚠ `clearEachFrame` is what the REAL loop does — `frame()` clears the canvas
  // before every `drawBase`. Left off by default because the headless smoke
  // counts draw calls and needs the total, but any harness LOOKING at the result
  // must turn it on: ninety frames stacked on one canvas turns a 0.07-alpha heat
  // haze into solid white columns and a soft radial beat into a flat orange
  // field, which is a picture the game never draws.
  // ⚠ A SCRATCH SLOT, NOT THE LIVE ONES. This used to save and restore nine module
  // globals around the run; there are no globals left to clobber, so it builds a slot
  // of its own and the live weather and drug slots are untouched by a harness run.
  runEffect(name, testCtx, { width = 320, height = 200, intensity = 0.8, frames = 12, dt = 1 / 60, clearEachFrame = false } = {}) {
    const savedCtx = ctx, savedRect = paneRect;
    const S = makeSlot('test');
    try {
      ctx = testCtx;
      paneRect = { width, height, left: 0, top: 0 };
      S.active = name;
      S.cur = { effect: name, intensity, windKph: 20 };
      S.presence = 1;
      S.dispIntensity = intensity;
      reseed(S);
      for (let i = 0; i < frames; i++) {
        fxClock += dt;
        if (clearEachFrame) testCtx.clearRect(0, 0, width, height);
        drawBase(S, dt, width, height);
      }
      return { particles: S.particles.length, blobs: S.fogBlobs.length, strands: S.strands.length };
    } finally {
      ctx = savedCtx; paneRect = savedRect;
    }
  },

  // Both slots at once, which is the whole point of there being two. Returns the pool
  // sizes per slot so a caller can assert that neither starved the other.
  runLayered(weatherName, drugName, testCtx, { width = 320, height = 200, intensity = 0.8, frames = 12, dt = 1 / 60, clearEachFrame = false } = {}) {
    const savedCtx = ctx, savedRect = paneRect;
    const W = makeSlot('weather'), D = makeSlot('drug');
    try {
      ctx = testCtx;
      paneRect = { width, height, left: 0, top: 0 };
      for (const [S, nm, wind] of [[W, weatherName, 20], [D, drugName, 0]]) {
        S.active = nm;
        S.cur = { effect: nm, intensity, windKph: wind };
        S.presence = 1;
        S.dispIntensity = intensity;
        reseed(S);
      }
      for (let i = 0; i < frames; i++) {
        fxClock += dt;
        if (clearEachFrame) testCtx.clearRect(0, 0, width, height);
        drawBase(W, dt, width, height);
        drawBase(D, dt, width, height);
      }
      return {
        weather: { particles: W.particles.length, blobs: W.fogBlobs.length, strands: W.strands.length },
        drug: { particles: D.particles.length, blobs: D.fogBlobs.length, strands: D.strands.length },
      };
    } finally {
      ctx = savedCtx; paneRect = savedRect;
    }
  },

  // The live slots, for asserting what the public setters actually did.
  slots: () => SLOTS.map((S) => ({ name: S.name, effect: S.cur.effect, intensity: S.cur.intensity, windKph: S.cur.windKph })),
};
