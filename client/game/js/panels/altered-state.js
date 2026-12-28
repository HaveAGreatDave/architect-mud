// WHAT A SUBSTANCE DOES TO THE 3-D VIEW, AS NUMBERS (docs/proposals/altered-states.md).
//
// The drug system names what it does to your sight in one vocabulary (client/shared/drug-fx.js): 14 field effects, 10
// screen symptoms and 6 window profiles. This turns whatever is live into one list of channels, each 0 to 1, and
// gl/altered.js is the one shader that draws all of them. Several can run at once, because two drugs in one body is the
// normal case: a channel takes the strongest ask for it.
//
//   alteredNow()   this frame's { k: [...channels], t, hue, beat, lid, s: [roll, dx, dy, zoom], focus }, or null sober
//
// It's plain data, so it goes to the street's worker with the view (foot-host.js puts it on as `view.altered`). The
// channels ease toward what's asked for here, on the page, so a phase change comes on instead of switching.
//
// ⚠ NO STROBE, EVER. Everything here moves on slow sines. The one beat (`pulse`) is under 1.2 a second and a few percent
// of the brightness. ⚠ REDUCED MOTION stops the clock and zeroes every channel in MOVING; what's left is colour, blur
// and dark, so a player who turned motion off can still tell.
import { FIELD_FX, SCREEN_FX, WINDOW_PROFILES, PALETTES } from '../../../shared/drug-fx.js';
import { DRUG_LIVE } from './drug-live.js';

// The channels, in the order the shader's uniform packs them, four to a vec4. gl/altered.js writes a #define for each
// from this list, so a name here is a name there.
export const CHANNELS = [
  'sway', 'drift', 'jitter', 'breathe',       // your head, then the walls
  'swim', 'melt', 'haze', 'far',              // the ground heaving, surfaces running, hot air, distance going wrong
  'focus', 'double', 'chroma', 'sharp',       // the eye
  'trails', 'smear', 'bloom', 'pulse',        // light
  'desat', 'oversat', 'contrast', 'dim',      // colour
  'warm', 'cold', 'hue', 'lattice',
  'fractal', 'tunnel', 'lids', 'murk',        // geometry, then the dark
  'corner', 'spiders', 'veins', 'grain',      // what isn't there
  'glitter', 'embers',
];
const AT = Object.fromEntries(CHANNELS.map((n, i) => [n, i]));

// The channels that move the picture or are movement. Off with reduced motion.
export const MOVING = ['sway', 'drift', 'jitter', 'breathe', 'swim', 'melt', 'haze', 'trails', 'pulse', 'spiders', 'embers', 'glitter'];

// How much of each channel one name asks for at full strength.
export const FIELD_CH = {
  static:  { grain: 1 },
  tunnel:  { tunnel: 0.8 },
  tracers: { trails: 1, chroma: 0.25 },
  bloom:   { bloom: 1 },
  crawl:   { lattice: 1, breathe: 0.3, hue: 0.8 },
  swim:    { swim: 1 },
  fractal: { fractal: 1, lattice: 0.4, breathe: 0.4, hue: 1 },
  shimmer: { haze: 1 },
  spiders: { spiders: 1 },
  glitter: { glitter: 1 },
  smear:   { smear: 1, trails: 0.45 },
  veins:   { veins: 1 },
  embers:  { embers: 1 },
  pulse:   { pulse: 1 },
};
export const SCREEN_CH = {
  breathe: { breathe: 1 },
  sway:    { sway: 0.9 },
  blur:    { focus: 0.85 },
  double:  { double: 1 },
  melt:    { melt: 1 },
  narrow:  { tunnel: 1 },
  jitter:  { jitter: 1 },
  halo:    { bloom: 0.7, chroma: 0.2 },
  desat:   { desat: 0.85 },
  oversat: { oversat: 1 },
};
export const PROFILE_CH = {
  psychedelic:  { hue: 0.5, breathe: 0.7, swim: 0.35, oversat: 0.7, trails: 0.5, chroma: 0.4 },
  drunk:        { sway: 1, double: 0.7, focus: 0.65, tunnel: 0.4, warm: 0.4, desat: 0.3, dim: 0.35 },
  dissociative: { far: 1, drift: 1, desat: 0.75, cold: 0.6, focus: 0.3, trails: 0.35 },
  opiate:       { lids: 1, warm: 0.8, focus: 0.45, dim: 0.5, desat: 0.35, bloom: 0.45 },
  stimulant:    { sharp: 1, jitter: 0.5, oversat: 0.5, contrast: 0.8, chroma: 0.3 },
  deliriant:    { murk: 1, corner: 1, desat: 0.4, dim: 0.4 },
};

const clamp01 = (v) => (v > 0 ? (v < 1 ? v : 1) : 0);
const ask = (out, want, i) => { if (want && i > 0) for (const n in want) out[AT[n]] = Math.max(out[AT[n]], want[n] * clamp01(i)); };

// Whatever's live, as channels. Pure: the smoke test walks every name through it. `c` is composeDrugFx()'s answer and
// `windows` the window sources, all of them, since a drunk on a psychedelic sways as well as melts.
export function channelsOf(c, windows = [], reduced = false) {
  const out = new Array(CHANNELS.length).fill(0);
  if (c) {
    if (FIELD_FX.includes(c.field)) ask(out, FIELD_CH[c.field], c.fieldIntensity);
    for (const n of c.screen || []) if (SCREEN_FX.includes(n)) ask(out, SCREEN_CH[n], c.intensity);
  }
  for (const w of windows) if (w && WINDOW_PROFILES.includes(w.profile)) ask(out, PROFILE_CH[w.profile], w.intensity);
  // colour can be asked for in both directions; the downer wins, as it does on the page (drug-screen-fx.js applyScreen)
  if (out[AT.desat] > 0) out[AT.oversat] *= 1 - clamp01(out[AT.desat] * 1.5);
  if (out[AT.cold] > 0 && out[AT.warm] > 0) { const d = out[AT.warm] - out[AT.cold]; out[AT.warm] = Math.max(0, d); out[AT.cold] = Math.max(0, -d); }
  if (reduced) for (const n of MOVING) out[AT[n]] = 0;
  return out;
}

// The parts that belong to your head and your eyelids, off the clock: how the view rolls and slides, the beat, how far
// your lids have come down, and how far off you're focused, in metres. `k` is the eased channels.
export function headOf(k, t) {
  const sin = Math.sin, K = (n) => k[AT[n]];
  const sway = K('sway'), drift = K('drift'), jit = K('jitter'), pulse = K('pulse');
  // a drunk lean goes over and comes back; a dissociative slide goes somewhere and stays there a while
  const lean = sin(t * 0.9) * 0.6 + sin(t * 0.37 + 1) * 0.4;
  const roll = lean * 0.062 * sway + sin(t * 0.11 + 2) * 0.03 * drift;
  // ⚠ the shake is two continuous sines, never a step
  const dx = sin(t * 0.7) * 0.016 * sway + (sin(t * 0.21) * 0.03 + sin(t * 0.07 + 2) * 0.018) * drift + (sin(t * 13) * 0.0016 + sin(t * 7.3) * 0.0009) * jit;
  const dy = sin(t * 1.1 + 0.5) * 0.010 * sway + sin(t * 0.17 + 1.2) * 0.02 * drift + sin(t * 11.4 + 1) * 0.0013 * jit;
  // lub-dub, 66 a minute, each a smooth hump
  const b = (t * 1.1) % 1, hump = (x, w) => Math.exp(-(x * x) / (w * w));
  const beat = hump(b - 0.12, 0.07) + 0.6 * hump(b - 0.38, 0.09);
  // room at the edges for the slide and the roll, so the picture never shows its own border
  const zoom = 1 - (0.055 * sway + 0.075 * drift + 0.006 * jit) - 0.010 * pulse * beat;
  // the lids: always a little down, and every so often a long slow nod
  const nod = Math.pow(Math.max(0, sin(t * 0.23)), 5), slow = 0.5 + 0.5 * sin(t * 0.61 + 1);
  const lid = K('lids') * (0.20 + 0.10 * slow + 0.42 * nod);
  // what you're focused on slides in and out: 1.2 m to 20 m
  const focus = 1.2 * Math.pow(17, 0.5 + 0.5 * sin(t * 0.47) * (0.7 + 0.3 * sin(t * 0.19 + 3)));
  return { s: [roll, dx, dy, zoom], beat, lid, focus };
}

// ── the live state ──
let k = null, last = 0, t = 0, hue = PALETTES.magenta / 360, out = null;
const UP = 1.1, DOWN = 1.8;     // seconds to come on, and to let go
const FLOOR = 0.004;

export function alteredNow(now = performance.now()) {
  const wins = DRUG_LIVE.windows, c = DRUG_LIVE.screen;
  const any = wins.size > 0 || !!(c && (c.field || c.screen?.length));
  if (!any && !k) return null;
  if (now === last && out) return out;   // asked twice in one frame
  if (!k) last = now;                     // it starts from nothing now, however long you were sober
  const dt = Math.min(0.25, Math.max(0, (now - last) / 1000)); last = now;
  const reduced = !!DRUG_LIVE.reduced?.();
  const want = channelsOf(any ? c : null, any ? [...wins.values()] : [], reduced);
  if (!k) k = new Array(CHANNELS.length).fill(0);
  let live = false;
  for (let i = 0; i < k.length; i++) {
    k[i] += (want[i] - k[i]) * (1 - Math.exp(-dt / (want[i] > k[i] ? UP : DOWN)));
    if (want[i] === 0 && k[i] < FLOOR) k[i] = 0;
    if (k[i] > 0 || want[i] > 0) live = true;
  }
  if (!live) { k = null; out = null; return null; }
  if (!reduced) t += dt;
  if (c?.palette in PALETTES) {
    // round the wheel the short way
    let d = PALETTES[c.palette] / 360 - hue; d -= Math.round(d);
    hue = (hue + d * (1 - Math.exp(-dt / 2)) + 1) % 1;
  }
  const h = headOf(k, reduced ? 0 : t);
  // the clock wraps a long way out, where every sine in the shader is still exact in a float
  out = { k: k.map((x) => Math.round(x * 1e4) / 1e4), t: t % 3600, hue, beat: h.beat, lid: h.lid, s: h.s, focus: h.focus, still: reduced };
  return out;
}

// A view of anything not in your blood: the labs and the harness pages set the state by hand. Null hands it back.
export function forceAltered(c, windows = []) {
  DRUG_LIVE.screen = c; DRUG_LIVE.windows.clear();
  windows.forEach((w, i) => DRUG_LIVE.windows.set('lab' + i, w));
}
