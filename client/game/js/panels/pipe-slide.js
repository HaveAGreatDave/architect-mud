// THE PIPE: the slide out of the Collapse and into the Clone Facility's vat (plugins/prologue sends
// `pipe_slide` on that step and holds the wake for msg.ms). First person down a corrugated steel
// tube in a rush of green vat fluid: a shove off the lip, a long fall straight down a shaft, ten seconds of banked
// twists and a corkscrew with goo slopping up over you in the bends, then over into the last drop and a splash into the
// vat. You go feet first and see yourself: legs out ahead, swung to the outer wall in a bend with the hands thrown out to
// brace, arms up over your head in the falls. Click or Esc skips it.
// Nothing here decides anything: the server has already moved you.
//
// A full-screen fragment shader draws it (pipe-shaders.js): the tube is a cylinder solved per pixel from a camera that
// rides low in it; the turns are the view swinging and banking off the axis, so the far end of the tube runs away round
// the bend. The pipe is dark, and the light comes in through its windows: a small porthole every few metres, each with a
// shaft across the tube that lights the dust, the steel or the goo where it lands, and you as you go through it. The goo
// is a surface marched per pixel over waves that pipe-fluid.js moves, with slugs that come down the pipe and over you
// (uRushZ, uRushH). Its drops and bubbles are particles drawn over the top. The vat is a marched surface too: your feet
// go in, the crown of the splash rises round you, the pocket of air you drove down closes over your head, and under it
// the light comes down in shafts with the bubbles you dragged in rising past. The ride's clock is smoothed (a hitch is
// caught up a little at a time), and while it covers the screen it sets data-cover on its overlay so GLASS underneath
// draws rarely or not at all (freelook-view.js). The picture's size follows what the card can draw (resolution, below).
import { loadCss } from '../../../shared/dom.js';
import { createPipeBody } from './pipe-body.js';
import { createPipeFluid } from './pipe-fluid.js';
import { PIPE_VS, PIPE_FS, FB_FS, BIT_VS, BIT_FS, WIN, JUNC } from './pipe-shaders.js';
import { valueNoiseData, VNOISE_N } from './gl/core/valuenoise.js';
import { declareProgram, warmScenes, startProgram as coreStart, programsSettled } from './gl/programs.js';
import { texture2D } from './gl/core/texture.js';
import { watchLoss } from './gl/core/lost.js';
import { fieldBed, fieldCall, fieldIds } from '../../../shared/field-recordings.js';

const PS_CSS = await loadCss(new URL('./pipe-slide.css', import.meta.url));

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// The ride's clock, in seconds of a 24 s ride (msg.ms stretches or squeezes it all alike):
//   0     run      on forward along the level bore out of the mouth, picking up speed
//   2.0   tip      the tube kinks over under you
//   2.4   SHAFT    a long straight fall, the fluid all round you, nothing below but dark
//   4.8   catch    the tube curves out of the fall and you hit the first bend hard (a big splash)
//   5.5   TURNS    ten seconds of banked twists and corkscrews while the Clone Facility loads under the ride; slugs of
//                  goo come down the pipe behind you and surge past (RUSH), as the hall sees them fill the vat ahead of you
//   15.6  pitch    over into the last drop: the FINAL FALL, straight down through the facility's pipework. The steel turns
//                  to lit glass, collars and junctions (the other vats' feeds) whip past, it gets faster and faster: the
//                  lens widens, the view shakes and slowly spins, the roar climbs to a whistle, the vat's light swells below
//   18.3  FOOT     the pipe's foot: a hollow pop and you're out into the vat's air, its surface rushing up at you
//   19.6  HIT      the surface sweeps up the lens, a crown of spray round you, a white hit; then driven deep in the churn
//   21    under    easing back up toward the surface's light, floating, muffled, till the vat takes the camera (and the
//                  goo lens, vat-goo-lens.js, carries the same fluid on over the room)
const RIDE_S = 24;
const S_GO = 2.0, S_SHAFT = 2.4, S_CATCH = 4.8, S_TURNS = 5.5, S_DROP = 15.6, S_FOOT = 18.3, S_SPLASH = 19.6, S_OUT = 23.2;
// your feet going in: the eye's 1.7 m over the surface (uZs's fall, 9 (1 - k)^1.5 + 0.05, solved for it)
const S_FEET = S_FOOT + (1 - Math.pow(1.65 / 9, 2 / 3)) * (S_SPLASH - S_FOOT);
// the slugs of goo that overtake you in the bends: when each one passes, in ride seconds
const RUSH = [6.3, 7.6, 10.1, 11.5, 13.4, 14.9];
// the lens: one focal length for the tube's shader and the figure's camera (pipe-body.js), so the two line up. 62° is
// close enough that your body fills the bottom of the view, legs running away down the pipe
const FOV = 62, FOC = 1 / Math.tan(FOV * Math.PI / 360);
// how far your head's tipped down from along the pipe: a little, so you look on down the bore past your feet
const TILT = 0.2;
// THE HOLD (msg.until): ride seconds where it waits, under the goo with the light coming down, for the vat hall to be on
// screen under it; how long it'll wait past that (s) before it gives up to the hall's loading card; and the dissolve (ms)
const R_HOLD = 23.0, HOLD_MAX_S = 28, DISSOLVE_MS = 1400;
// as fractions
const T_IN = 0.03, T_DROP = S_DROP / RIDE_S, T_SPLASH = S_SPLASH / RIDE_S, T_OUT = S_OUT / RIDE_S;

// attribute 0 is a quad's corner (or the full-screen triangle's), bound before the link, so it's part of the program's key
const BIND = [[0, 'p']], BIT_BIND = [[0, 'p'], [1, 'a0'], [2, 'a1']];
const S_VAT_PROG = S_FOOT - 0.25;   // ride seconds: the vat's program from here (outK is 0 till S_FOOT - 0.15)
// The ride's programs belong to their own scene, 'pipe', compiled long before you climb in (warmPipeShaders), so when
// the ride builds them the browser has them in its cache.
for (const fs of [...PIPE_FS, FB_FS]) declareProgram(PIPE_VS, fs, BIND, { scenes: ['pipe'] });
declareProgram(BIT_VS, BIT_FS, BIT_BIND, { scenes: ['pipe'] });

let _live = null;

function injectCss() {
  if (document.getElementById('pipe-slide-css')) return;
  const s = document.createElement('style');
  s.id = 'pipe-slide-css';
  s.textContent = PS_CSS;
  document.head.appendChild(s);
}

// linked but not asked whether it worked: asking blocks till the driver's done, so a warm-up (warmPipeSlide) leaves it
// to compile in the background (KHR_parallel_shader_compile) and the ride asks when it starts
function startProgram(gl, fs) {
  gl.getExtension('KHR_parallel_shader_compile');
  return coreStart(gl, PIPE_VS, fs, BIND);
}
let _noise = null;
const noiseData = () => (_noise ||= valueNoiseData());
// the ride's programs, started: [the pipe's, the vat's, the loose bits']
const startAll = (gl) => [...PIPE_FS.map((fs) => startProgram(gl, fs)), coreStart(gl, BIT_VS, BIT_FS, BIT_BIND)];
// ⚠ NEVER WAIT ON THE DRIVER. A status query waits for the compile, and through Direct3D with a cold cache the ride's
// program is 7 to 12 s on a fast card: the ride once asked as it set off, and froze the page through the start of the
// ride. This only asks once the driver says it's done (KHR_parallel_shader_compile): the program, null while it's still
// compiling, false if it failed.
function programNow(gl, p) {
  if (!p || gl.isContextLost()) return false;
  if (!programsSettled(gl, [p])) return null;
  if (gl.getProgramParameter(p, gl.LINK_STATUS)) return p;
  console.error('[pipe-slide] link:', gl.getProgramInfoLog(p));
  return false;
}
// THE SHADERS, MINUTES AHEAD: a room with the pipe's mouth in it (freelook-view.js, on the way in) compiles the ride's
// programs and the vat hall's (gl/room-vat.js) off to the side, so neither is compiled cold as the ride starts or as you
// land. Once a page.
let _shaders = null;
export function warmPipeShaders() {
  preloadPipeSound();
  _shaders ||= import('./gl/room-vat.js').catch(() => null).then(() => warmScenes(['pipe', 'vat']));
  return _shaders;
}

// THE WARM-UP. The ride used to build its shader and your figure's whole renderer on its first frame, and hitched as it
// set off. The climb into the mouth (freelook-view.js owPipeEnter) calls this nearly five seconds ahead, so both are
// ready when the ride starts; a warm-up nobody takes is thrown away after a minute.
let _warm = null;
const isLite = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
export function warmPipeSlide(o = {}) {
  if (_warm) return;
  preloadPipeSound();
  const cv = document.createElement('canvas');
  const gl = cv.getContext('webgl2', { antialias: false, alpha: false });
  let prog = null;
  try { if (gl) { prog = startAll(gl); noiseData(); } } catch { prog = null; }
  const sc = isLite() ? 0.4 : 0.5, sex = o.sex === 'female' ? 'female' : 'male';
  const W = { cv, gl, prog, sex, body: null, timer: 0 };
  W.body = createPipeBody({ look: o.look, sex, you: o.you, width: Math.round(innerWidth * sc), height: Math.round(innerHeight * sc), gl })
    .then((b) => {
      // drawn a few times off screen so its programs compile now, not on the ride's first frames
      if (b) { const t1 = performance.now() + 4000; let drew = false; const kick = () => { if (_warm !== W || drew || performance.now() > t1) return; drew = b.drawable; try { b.frame({ sway: 0, brace: 0, knee: 0.1, up: 0, tilt: TILT, lift: 0, fov: FOV, window: 0, green: 0.5 }); } catch { return; } requestAnimationFrame(kick); }; kick(); }
      return b;
    }).catch(() => null);
  W.timer = setTimeout(() => { if (_warm !== W) return; _warm = null; W.body.then((b) => b?.dispose()); gl?.getExtension('WEBGL_lose_context')?.loseContext(); }, 60000);
  _warm = W;
}
function takeWarm(sex) {
  const W = _warm;
  _warm = null;
  if (!W) return null;
  clearTimeout(W.timer);
  if (!W.gl || W.gl.isContextLost() || !W.prog || W.sex !== (sex === 'female' ? 'female' : 'male')) { W.body.then((b) => b?.dispose()); W.gl?.getExtension('WEBGL_lose_context')?.loseContext(); return null; }
  return W;
}

// ── Sound ──
// The water round you, the wind in the falls, the steel you're thrown against, the goo, the splash and the vat under
// it are CC0 field recordings (client/shared/field-recordings.js, credited in docs/reference/bibliography.md), fetched
// while you're still in the room with the pipe's mouth (preloadPipeSound). A recording that isn't decoded when it's
// wanted plays its SIREN stand-in (`alt`) instead, and a bed that started on its stand-in changes over when it arrives.
// The SIREN layers that aren't `alt` (the subs, the swells, the whistle, the thumps) play either way, for the weight.
const PIPE_REC = ['pipe_water', 'pipe_flow', 'wind_tunnel', 'underwater', 'pipe_thud', 'pipe_bang', 'slime_slap', 'splash_big', 'dive_under', 'bubbles'];
function preloadPipeSound() {
  try { window.AudioEngine?.preloadSamples?.(fieldIds(PIPE_REC)); } catch { /* no audio */ }
}
const NZ = (type, hz, q, a, d, s, r, gain, delay = 0) => ({ waveform: 'noise', noiseMix: 1, filter: { type, freq: hz, q }, adsr: { a, d, s, r }, gain, ...(delay ? { delay } : {}) });
const ALT = (l) => ({ ...l, alt: true });
const vary = (a) => 1 - a + Math.random() * 2 * a;
// one call from a recording as a layer list (empty if the table hasn't got it), cut to `max` seconds
function rec(key, target, extra = {}, max = 0) {
  const l = fieldCall(key, Math.floor(Math.random() * 64), target, extra);
  if (!l) return [];
  if (max) l.length = Math.min(l.length, max);
  return [l];
}
function sfx(id, duration, layers, gain = 1) {
  const A = window.AudioEngine;
  if (!A?.playSfx) return;
  try { A.playSfx({ id, category: 'sfx', priority: 6, config: { duration, layers } }, gain); } catch { /* no audio */ }
}

// THE BEDS: four loops, all started silent with the ride and ridden every frame from what the picture's doing
// (rideBeds below): the water round you, the hollow of the pipe, the wind in the two falls, and under the vat.
const BEDS = {
  water: () => [fieldBed('pipe_water', -18, { adsr: { a: 0.3, d: 0, s: 1, r: 0.5 } }),
    ALT(NZ('lowpass', 900, 0.7, 0.5, 0, 1, 0.5, 0.09)), ALT(NZ('bandpass', 2400, 0.6, 0.8, 0, 1, 0.5, 0.025))],
  flow: () => [fieldBed('pipe_flow', -21, { adsr: { a: 0.3, d: 0, s: 1, r: 0.5 }, filter: { type: 'lowpass', freq: 1600, q: 0.7 } }),
    ALT(NZ('lowpass', 500, 0.9, 0.5, 0, 1, 0.5, 0.06))],
  wind: () => [fieldBed('wind_tunnel', -17, { adsr: { a: 0.3, d: 0, s: 1, r: 0.4 } }),
    ALT(NZ('highpass', 900, 0.5, 0.4, 0, 1, 0.3, 0.09)), ALT(NZ('lowpass', 600, 0.7, 0.3, 0, 1, 0.3, 0.09))],
  under: () => [fieldBed('underwater', -20, { adsr: { a: 0.3, d: 0, s: 1, r: 1.5 } }),
    ALT(NZ('lowpass', 240, 1.2, 0.5, 0, 1, 1.5, 0.12))],
};
function startBeds() {
  const A = window.AudioEngine;
  if (!A?.loopSound) return null;
  const last = {};
  for (const [k, make] of Object.entries(BEDS)) {
    const layers = make().filter(Boolean);
    try { A.loopSound({ id: 'pipe:' + k, category: 'sfx', priority: 5, config: { gain: 1, layers } }, { whole: true, gain: 0 }); } catch { /* no audio */ }
    last[k] = 0;
  }
  return {
    set(k, g) {
      g = clamp01(g);
      if (Math.abs(g - last[k]) < 0.01) return;
      last[k] = g;
      try { A.setLoopGain('pipe:' + k, g, 0.12); } catch { /* no audio */ }
    },
    // all of them down to nothing over `ms`, and no more riding (the ride dissolving into the vat hall)
    fade(ms) {
      for (const k of Object.keys(BEDS)) { last[k] = -1; try { A.setLoopGain('pipe:' + k, 0, ms / 1000); } catch { /* no audio */ } }
      this.set = () => {};
    },
    stop() { for (const k of Object.keys(BEDS)) try { A.stopLoop('pipe:' + k); } catch { /* gone */ } },
  };
}

// The ride's scheduled SIREN: the swells that climb as you pick up speed in the falls and the tube's low roar (the
// noise that was round them is the beds now)
function rideSound(sec) {
  const k = sec / RIDE_S, slide = sec * T_DROP, drop = sec * (T_SPLASH - T_DROP);
  const fall = (S_CATCH - S_GO) * k;
  sfx('pipe-shaft', fall, [{ waveform: 'sawtooth', freq: 55, pitchBend: { to: 150, time: fall }, filter: { type: 'lowpass', freq: 380, q: 1 }, adsr: { a: 0.4, d: 0, s: 1, r: 0.15 }, gain: 0.025, delay: S_GO * k }]);
  sfx('pipe-rush', slide, [{ waveform: 'sine', freq: 46, adsr: { a: 0.6, d: 0, s: 1, r: 0.6 }, gain: 0.04 }]);
  sfx('pipe-drop', drop, [{ waveform: 'sawtooth', freq: 70, pitchBend: { to: 160, time: drop }, filter: { type: 'lowpass', freq: 400, q: 1 }, adsr: { a: 0.3, d: 0, s: 1, r: 0.2 }, gain: 0.02, delay: slide - 0.3 }]);
}
// The final fall's own sounds, on top of the wind: a whistle climbing as you go faster, and the vat's low hum once the
// goo's shut over your head
function fallSound(sec) {
  const k = sec / RIDE_S, d = (S_FOOT - S_DROP) * k;
  sfx('pipe-whistle', d + 0.2, [{ waveform: 'sine', freq: 420, pitchBend: { to: 1500, time: d }, filter: { type: 'bandpass', freq: 1200, q: 2 }, adsr: { a: d * 0.6, d: 0, s: 1, r: 0.12 }, gain: 0.03, delay: S_DROP * k },
    NZ('bandpass', 2600, 3, d * 0.8, 0, 1, 0.1, 0.05, S_DROP * k)]);
  const u = (RIDE_S - S_SPLASH) * k + 1;
  sfx('pipe-under', u, [{ waveform: 'sine', freq: 38, adsr: { a: 0.6, d: 0, s: 1, r: 0.8 }, gain: 0.07, delay: S_SPLASH * k + 0.25 }]);
}
// a junction whipping past: a steel bang and the gush of the feed coming in
function junction() {
  sfx('pipe-junction', 0.9, [...rec('pipe_bang', -17, { rate: vary(0.12) }, 0.8),
    { waveform: 'sine', freq: 140 + Math.random() * 40, pitchBend: { to: 90, time: 0.2 }, adsr: { a: 0.002, d: 0.22, s: 0, r: 0.08 }, gain: 0.06 },
    ALT(NZ('bandpass', 900, 1.5, 0.003, 0.18, 0, 0.1, 0.08)), NZ('highpass', 3000, 0.7, 0.01, 0.25, 0, 0.1, 0.04, 0.05)]);
}
// out of the pipe's foot: the tube's roar cut off into the open air of the vat, the rim ringing low behind you
function footPop() {
  sfx('pipe-foot', 0.8, [...rec('pipe_bang', -24, { rate: 0.6, filter: { type: 'lowpass', freq: 900, q: 0.7 } }, 0.7),
    { waveform: 'sine', freq: 110, pitchBend: { to: 55, time: 0.3 }, adsr: { a: 0.002, d: 0.35, s: 0, r: 0.1 }, gain: 0.12 },
    NZ('lowpass', 1400, 0.8, 0.002, 0.25, 0, 0.15, 0.1), NZ('highpass', 1800, 0.6, 0.05, 0.5, 0, 0.3, 0.05, 0.05)]);
}
// a bubble past your ear under the goo, dull and low
function gulp() {
  const f = 110 + Math.random() * 140;
  sfx('pipe-gulp', 0.5, [...rec('bubbles', -30, { rate: vary(0.2) * 0.75, filter: { type: 'lowpass', freq: 800, q: 0.8 } }, 0.45),
    ALT({ waveform: 'sine', freq: f, pitchBend: { to: f * 2.2, time: 0.09 }, filter: { type: 'lowpass', freq: 600, q: 2 }, adsr: { a: 0.004, d: 0.1, s: 0, r: 0.05 }, gain: 0.08 })]);
}
// your heels and hands on the ribs of the steel. They come every few ribs, a rattle at the bottom of the final fall, so
// the recording sounds at most every 0.14 s and the synth's tick fills in between
let _thudAt = 0;
function clack(g) {
  const now = performance.now(), real = now - _thudAt > 140;
  if (real) _thudAt = now;
  const tick = [NZ('bandpass', 1500 + Math.random() * 900, 3, 0.001, 0.05, 0, 0.03, 0.05 * g),
    { waveform: 'sine', freq: 260 + Math.random() * 80, adsr: { a: 0.001, d: 0.08, s: 0, r: 0.04 }, gain: 0.03 * g }];
  if (!real) { sfx('pipe-clack', 0.05, tick); return; }
  sfx('pipe-clack', 0.3, [...rec('pipe_thud', -31 + 20 * Math.log10(Math.max(0.1, g)), { rate: vary(0.15), filter: { type: 'lowpass', freq: 3200, q: 0.7 } }, 0.28), ...tick.map(ALT)]);
}
// the goo slopping round you: a slap from a long way down the bore, slowed and dulled
function slosh() {
  sfx('pipe-slosh', 0.5, [...rec('slime_slap', -32, { rate: vary(0.2) * 0.75, filter: { type: 'lowpass', freq: 1600, q: 0.7 } }),
    ALT(NZ('bandpass', 700 + Math.random() * 500, 1.2, 0.04, 0.35, 0, 0.2, 0.06))]);
}
// into the vat: the crown of spray, and the plunge going under; the low thumps of the goo taking you under them
function splash() {
  sfx('pipe-splash', 8.5, [...rec('splash_big', -13), ...rec('dive_under', -19, { delay: 0.1, filter: { type: 'lowpass', freq: 2400, q: 0.7 } }),
    ALT(NZ('lowpass', 2600, 0.6, 0.004, 0.9, 0, 0.6, 0.16)), ALT(NZ('bandpass', 5200, 0.8, 0.002, 0.3, 0, 0.2, 0.06)),
    { waveform: 'sine', freq: 70, pitchBend: { to: 38, time: 0.4 }, adsr: { a: 0.003, d: 0.5, s: 0, r: 0.2 }, gain: 0.12 },
    ALT(NZ('lowpass', 420, 0.8, 0.3, 1.0, 0, 0.6, 0.05, 0.35)),
    // thick: a deep gulp as it takes you, and the goo shutting over your head a beat later
    { waveform: 'sine', freq: 150, pitchBend: { to: 45, time: 0.35 }, filter: { type: 'lowpass', freq: 500, q: 4 }, adsr: { a: 0.01, d: 0.4, s: 0, r: 0.15 }, gain: 0.1, delay: 0.05 },
    NZ('lowpass', 300, 3, 0.02, 0.5, 0, 0.3, 0.08, 0.3),
    { waveform: 'sine', freq: 90, pitchBend: { to: 180, time: 0.12 }, adsr: { a: 0.005, d: 0.12, s: 0, r: 0.05 }, gain: 0.05, delay: 0.45 }]);
}

// The turns: the tube's heading off the straight, radians, at fraction f of the ten seconds of bends. Long sweeps one
// way and another, tightening, with an S near the middle; then it straightens to pitch over.
function heading(f) {
  return 0.36 * Math.sin(f * 15.5) + 0.24 * Math.sin(f * 26.3 + 1.1) + 0.13 * Math.sin(f * 41.7 + 0.4);
}
// a big splash: a wall of goo over you and its slap
function slap() {
  sfx('pipe-slap', 0.6, [...rec('slime_slap', -21, { rate: vary(0.12) * 0.9 }),
    ALT(NZ('lowpass', 1800, 0.7, 0.004, 0.45, 0, 0.3, 0.13)), ALT(NZ('bandpass', 3800, 1, 0.002, 0.18, 0, 0.12, 0.05)),
    { waveform: 'sine', freq: 95, pitchBend: { to: 55, time: 0.25 }, adsr: { a: 0.003, d: 0.25, s: 0, r: 0.1 }, gain: 0.06 }]);
}

// how far a bend banks the pipe, at fraction sf of the bends
const bankAt = (sf) => Math.max(-0.9, Math.min(0.9, (heading(Math.min(1, sf + 0.006)) - heading(Math.max(0, sf - 0.006))) * 27)) * 0.75;

// the view as a matrix (column by column), from your eye's frame to the pipe's
function camera(M, tilt, roll, pitch, yaw) {
  const turn = (v, i, j, a) => { const c = Math.cos(a), s = Math.sin(a), x = v[i], y = v[j]; v[i] = c * x + s * y; v[j] = c * y - s * x; };
  for (let k = 0; k < 3; k++) {
    const v = [0, 0, 0]; v[k] = 1;
    turn(v, 1, 2, -tilt); turn(v, 0, 1, roll); turn(v, 1, 2, pitch); turn(v, 0, 2, yaw);
    M.set(v, k * 3);
  }
}

// What a frame costs the card, ms: every fourth frame timed, read back when it's ready (never waited for), and handed out
// once eight are in, so one odd frame doesn't move the resolution. 0 till then; 'on' false where there's no timer.
function gpuTimer(gl) {
  let ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'), n = 0, open = null, wait = [], got = [];
  return {
    get on() { return !!ext; },
    lost() { ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); open = null; wait = []; got = []; },
    begin() { if (!ext || n++ & 3 || wait.length > 6) return; open = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, open); },
    end() { if (!open) return; gl.endQuery(ext.TIME_ELAPSED_EXT); wait.push(open); open = null; },
    read() {
      if (!ext) return 0;
      const bad = wait.length && gl.getParameter(ext.GPU_DISJOINT_EXT);
      while (wait.length && gl.getQueryParameter(wait[0], gl.QUERY_RESULT_AVAILABLE)) { const q = wait.shift(); if (!bad) got.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); }
      if (got.length < 8) return 0;
      const ms = got.sort((a, b) => a - b)[got.length >> 1]; got = [];
      return ms;
    },
  };
}

export function playPipeSlide(msg) {
  if (_live) _live.close();
  const ms = Math.max(2000, Number(msg?.ms) || RIDE_S * 1000), sec = ms / 1000;
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lite = isLite();
  injectCss();
  const root = document.createElement('div');
  root.className = 'ps-overlay ps-in';   // faded up over the climb, no black between (freelook-view.js owPipeTick)
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('ps-in')));
  const warm = takeWarm(msg?.sex);
  const cv = warm ? warm.cv : document.createElement('canvas');
  const skip = document.createElement('div');
  skip.className = 'ps-skip'; skip.textContent = 'A / D to lean into the bends · Esc to skip';
  root.append(cv, skip);
  document.body.appendChild(root);
  const gl = warm ? warm.gl : cv.getContext('webgl2', { antialias: false, alpha: false });
  let progP = null;   // [the pipe's, the vat's, the loose bits'], compiling
  try { if (gl) progP = warm ? warm.prog : startAll(gl); } catch (e) { console.error('[pipe-slide]', e?.message); }
  let raf = 0, done = false, leaving = false, lastRib = 0, nextSlosh = 0.4, splashed = false, beds = null;
  // `dissolve`: the vat hall's own first shot is under the ride (your eyes in the vat, through the goo), so the ride
  // goes on drawing while it fades off over it, and the one turns into the other. Otherwise it's a quick fade.
  const close = (dissolve = false) => {
    if (done || leaving) return;
    removeEventListener('keydown', onKey, true);
    removeEventListener('keyup', onUp, true);
    root.classList.add('ps-out'); root.dataset.cover = '';
    if (_live === live) _live = null;
    const end = () => {
      if (done) return; done = true;
      beds?.stop(); beds = null;
      cancelAnimationFrame(raf);
      root.remove(); gl?.getExtension('WEBGL_lose_context')?.loseContext(); fig?.dispose(); fig = null;
    };
    if (dissolve) { leaving = true; root.classList.add('ps-dissolve'); beds?.fade?.(DISSOLVE_MS); setTimeout(end, DISSOLVE_MS + 50); return; }
    beds?.stop(); beds = null;
    cancelAnimationFrame(raf); done = true;
    setTimeout(() => { root.remove(); gl?.getExtension('WEBGL_lose_context')?.loseContext(); fig?.dispose(); fig = null; }, 550);
  };
  // LEANING: A/D or the arrows shift you across the tube. Up the outer wall of a bend is the fast line; the inside of
  // one drags; on a straight, rocking side to side pumps you along a little. Picture and sound only: the clock is fixed.
  const keys = { l: false, r: false };
  const side = (e) => (e.code === 'KeyA' || e.key === 'ArrowLeft' ? 'l' : e.code === 'KeyD' || e.key === 'ArrowRight' ? 'r' : null);
  const onKey = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
    const k = side(e); if (k) { keys[k] = true; e.preventDefault(); e.stopPropagation(); }
  };
  const onUp = (e) => { const k = side(e); if (k) { keys[k] = false; e.stopPropagation(); } };
  addEventListener('keydown', onKey, true);
  addEventListener('keyup', onUp, true);
  let mouseLean = 0;
  root.addEventListener('pointermove', (e) => { mouseLean = Math.max(-1, Math.min(1, (e.clientX / innerWidth - 0.5) * 2.4)); });
  const live = { close };
  _live = live;
  if (!progP) { setTimeout(close, 300); return; }
  // the full-screen triangle, and the loose bits' quad and instances, each in its own vertex array; the goo's waves and
  // particles; all made again if the context is given back after a loss
  const MAX_BITS = reduced ? 120 : lite ? 180 : 460;
  let triVao = null, bitVao = null, bitBuf = null, fluid = null, noiseTex = null;
  const build = () => {
    const corners = (xy) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(xy), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); };
    gl.bindVertexArray(triVao = gl.createVertexArray()); corners([-1, -1, 3, -1, -1, 3]);
    gl.bindVertexArray(bitVao = gl.createVertexArray()); corners([-1, -1, 1, -1, -1, 1, 1, 1]);
    gl.bindBuffer(gl.ARRAY_BUFFER, bitBuf = gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, MAX_BITS * 32, gl.DYNAMIC_DRAW);
    for (const a of [1, 2]) { gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 4, gl.FLOAT, false, 32, (a - 1) * 16); gl.vertexAttribDivisor(a, 1); }
    gl.bindVertexArray(null);
    noiseTex = texture2D(gl, { w: VNOISE_N, h: VNOISE_N, format: gl.R16F, base: gl.RED, type: gl.FLOAT, wrap: gl.REPEAT, data: noiseData() });
    fluid = createPipeFluid(gl, { max: MAX_BITS, calm: reduced ? 0.4 : 1 });
  };
  build();
  const NAMES = ['uRes', 'uTiltCS', 'uM', 'uRo', 'uT', 'uS', 'uFade', 'uSpeed', 'uFoc', 'uFigOn', 'uFig', 'uWave', 'uVNoise', 'uWrap', 'uVat', 'uSplat', 'uOut', 'uFlash', 'uSurf', 'uSlosh', 'uHeap', 'uRoll', 'uAmp',
    'uImp', 'uZs', 'uFlow', 'uRush', 'uJunc', 'uRushZ', 'uRushH', 'uFeetT', 'uWinOn', 'uGlow'];
  const locs = (p) => { const u = {}; for (const n of NAMES) u[n] = gl.getUniformLocation(p, n); return u; };
  // which program draws: this stage's once the driver has it, else the other stage's, else the stand-in tube (FB_FS);
  // null while none is in (nothing drawn: the overlay's own dark), false once every one has failed
  const ready = [null, null, null], ULOC = new Map();
  let fbProg = null, fbLive = null, U = {}, cur = null;
  const pick = (p) => { if (p !== cur) { cur = p; if (!ULOC.has(p)) ULOC.set(p, locs(p)); U = ULOC.get(p); gl.useProgram(p); } return p; };
  const useNow = (stage) => {
    for (const i of [0, 1, 2]) if (ready[i] === null) ready[i] = programNow(gl, progP[i]);
    if (ready[stage]) return pick(ready[stage]);
    if (ready[1 - stage]) return pick(ready[1 - stage]);
    if (fbProg === null) { try { fbProg = startProgram(gl, FB_FS); } catch { fbProg = false; } }
    if (!fbLive && fbProg) { const f = programNow(gl, fbProg); if (f) fbLive = f; else if (f === false) fbProg = false; }
    if (fbLive) return pick(fbLive);
    return ready[0] === false && ready[1] === false && fbProg === false ? false : null;
  };
  // your own figure, drawn by ROOM's renderer off screen and handed over as a texture each frame (pipe-body.js)
  let fig = null, figN = 0, figUp = false;
  let figTex = texture2D(gl, { w: 1, h: 1 });   // linear, clamped; the figure is uploaded over it each frame
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  const figScale = lite ? 0.4 : 0.5;
  const newBody = () => createPipeBody({ look: msg?.look, sex: msg?.sex, you: msg?.you, width: Math.round(innerWidth * figScale), height: Math.round(innerHeight * figScale), gl });
  let bodyGen = 0;
  const takeBody = (p, g) => p.then((b) => { if (done || g !== bodyGen) b?.dispose(); else fig = b; }).catch((e) => { console.error('[pipe-slide] body', e?.message); });
  takeBody(warm ? warm.body : newBody(), bodyGen);
  // ⚠ A LOST CONTEXT IS NOT THE END OF THE RIDE. The Clone Facility builds GLASS's rooms, the vats and their figures
  // under the ride, and the browser can drop the oldest contexts to make room: the ride used to read that as every
  // program failed and close at once, cutting straight to the hall. Now it asks for the context back, holds on the dark
  // overlay meanwhile (its clock keeps running), and builds its programs, triangle, texture and your body again.
  watchLoss(cv, { name: 'pipe-slide', gl, onLost: () => console.warn('[pipe-slide] context lost; holding'), onRestored: () => {
    if (done) return;
    try { progP = startAll(gl); } catch (e) { console.error('[pipe-slide]', e?.message); }
    ready.fill(null); ULOC.clear(); fbProg = null; fbLive = null; cur = null;
    build(); timer.lost(); figTex = texture2D(gl, { w: 1, h: 1 }); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    fig = null; figN = 0; figUp = false; takeBody(newBody(), ++bodyGen);
  } });
  // THE RESOLUTION: what the card can draw in GPU_MS a frame. The shader costs by the pixel, and the goo and the light are
  // soft, so it starts at 1.5 million pixels at most and goes up or down by the card's own timer, with a gap between so it
  // settles. Without the timer it only goes down, when the frames come slow.
  const GPU_MS = 6, SC_MAX = lite ? 0.6 : Math.min(1.25, window.devicePixelRatio || 1), SC_MIN = lite ? 0.3 : 0.45;
  const pxCap = (px) => Math.sqrt(px / Math.max(1, innerWidth * innerHeight));
  let scale = lite ? 0.5 : Math.min(SC_MAX, pxCap(1.5e6)), slow = 0, frames = 0;
  const timer = gpuTimer(gl);
  const resolution = (step, pinned) => {
    if (pinned) return;
    const ms = timer.read(); let k = 1;
    if (ms > 0) k = ms > GPU_MS * 1.15 ? Math.max(0.7, Math.sqrt(GPU_MS / ms)) : ms < GPU_MS * 0.55 ? 1.15 : 1;
    else if (!timer.on) { frames++; slow += step > 0.024 ? 1 : 0; if (frames >= 40) { if (slow > 24) k = 0.8; frames = slow = 0; } }
    scale = Math.max(SC_MIN, Math.min(SC_MAX, Math.max(SC_MIN, pxCap(2.1e6)), scale * k));
  };
  // No holding card: the ride starts the moment it arrives, on the server's clock (plugins/prologue wakes you in the vat
  // PIPE_SLIDE_MS after it sent this), and your figure fades in over the stand-in when its renderer is ready. A wait here
  // once ate the ride: up to 10 s of black, then the vat's wake came in under it.
  const t0 = performance.now();
  const pin = msg?.pin == null ? -1 : Number(msg.pin);
  if (!reduced && pin < 0) { rideSound(sec); fallSound(sec); beds = startBeds(); }
  // THE RIDE'S OWN CLOCK. The vat hall builds under the ride, and a long frame there used to jump the ride ahead by the
  // whole of it. Each frame now moves the ride on by at most 1/24 s, and it catches up by running up to 30% fast; a ride
  // more than 2 s behind the server's clock jumps the rest. The vat's soak waits long enough to cover the lag.
  let clock = 0, splatAt = -1;
  let s = 0, last = t0, nextSplat = 0, splat = 0, twist = 0, caught = false, rushHit = false, flowPh = 0, lastJunc = -1, popped = false, nextGulp = 0, spin = 0;
  // where you are across the tube (-1 left wall, 1 right), how fast you're really going (it lags the line you take:
  // the goo holds you back), and the drag you feel from it
  let lat = 0, latV = 0, vel = 0.6, drag = 0, nextGloop = 0.6, usedMouse = false;
  // your body's answer to the ride, lagged behind it so it's thrown and then catches up
  const B = { sway: 0, brace: 0, knee: 0.2 };
  // how the goo's thrown along the pipe: heap (piling up ahead as you slow, running back as you're thrown on). Its lean,
  // its waves and its crown are pipe-fluid.js's
  const G = { hp: 0, hpV: 0, v0: 0.6, crown: false, plunge: false };
  const M = new Float32Array(9);
  // THE RIDE WAITS FOR THE VAT HALL. msg.until (freelook-view.js freelookVatPending) settles once your arrival in the
  // hall is on screen under the ride. The ride runs to R_HOLD, you hanging in the goo under the surface's light, and
  // holds there, the bubbles still rising, till it does; then it dissolves into the hall's first shot, which is the same
  // thing seen from your eyes in the vat. There was a LOADING card here for any wait, and a cut to it.
  let arrived = !msg?.until;
  msg?.until?.then?.(() => { arrived = true; }, () => { arrived = true; });
  const T_HOLD = (msg?.until ? R_HOLD : RIDE_S) * sec / RIDE_S;
  const frame = (now) => {
    if (done) return;
    // msg.pin (ride seconds, for a still to look at while tuning): the ride held at that moment
    const real = (now - t0) / 1000, step = Math.min(1 / 24, Math.max(0, (now - last) / 1000)); last = now;
    clock += step + Math.min(Math.max(0, real - clock - step), step * 0.3);
    if (real - clock > 2) clock = real - 2;
    // T runs on for what moves on its own (the waves, the bubbles, the gulps); the ride's phases stop at the hold
    const T = pin >= 0 ? pin * sec / RIDE_S : clock, f = Math.min(T, T_HOLD) / sec, dt = pin >= 0 ? 1 / 60 : Math.max(1e-4, step);   // never 0: see below
    // ⚠ A FRAME'S TIME CAN BE BEFORE THE RIDE'S START. On a busy page requestAnimationFrame hands over a time from before
    // t0, so the first step is 0; the lean's speed divided by that was NaN, and your speed and place in the tube were NaN
    // from then on: a black screen for the whole ride, with nothing in the console
    // GLASS under the ride (freelook-view.js frame): frozen on its last frame while the ride fades up over the climb, then
    // drawn only a few times a second while the ride covers it, and given back for its last 3.5 s so the vat is ready
    if (!leaving) root.dataset.cover = T < 0.7 ? 'freeze' : T < sec - 3.5 ? 'thin' : '';
    // a second from the hold: the hall may start your arrival now (freelook-view.js owVatReadyTick sends `vatready`), so a
    // ride that started late on a busy page never has NIGEL's film running under it
    if (msg?.until && T >= T_HOLD - 1) root.dataset.near = '1';
    if (pin < 0 && !leaving) {
      if (!msg?.until) { if (f >= 1) { close(); return; } }
      else if (T >= T_HOLD && arrived) close(true);
      else if (T >= T_HOLD + HOLD_MAX_S) { close(); return; }   // never came: the hall's loading card takes it (freelook-view.js)
    }
    const R = f * RIDE_S;   // ride seconds, whatever msg.ms stretched it to
    resolution(step, pin >= 0);
    const W = Math.max(1, Math.round(innerWidth * scale)), H = Math.max(1, Math.round(innerHeight * scale));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    gl.viewport(0, 0, W, H);
    // The phases, each 0..1
    const go = smooth(0, S_GO, R);                                        // the shove off
    const shaft = smooth(S_GO, S_SHAFT, R) * (1 - smooth(S_CATCH, S_TURNS, R));   // in the fall
    const turns = smooth(S_CATCH, S_TURNS + 0.4, R) * (1 - smooth(S_DROP - 0.2, S_DROP + 0.2, R));
    const drop = smooth(S_DROP, S_DROP + 0.5, R);                          // the last fall, into the vat
    // Speed, m/s: a crawl as you push off, the shaft's fall winding up to its top, the bends' steady run, then the drop
    // the final fall: faster and faster all the way down to the foot (rush), then the vat's air
    const footK = smooth(S_FOOT - 0.15, S_FOOT + 0.15, R), rushDown = smooth(S_DROP + 0.2, S_FOOT, R) * (1 - footK);
    const line = 0.5 + 1.6 * go + 9 * shaft * smooth(S_GO, S_CATCH, R) + 3.6 * turns + drop * (6 + 12 * rushDown);
    s += vel * dt;
    // Turns: look along the bend ahead and bank into it; a reduced-motion player gets the gentlest version of the ride
    const sf = clamp01((R - S_CATCH) / (S_DROP - S_CATCH)), amp = (reduced ? 0.35 : 1) * turns;
    const look = (heading(Math.min(1, sf + 0.04)) - heading(sf)) * 8 * amp;
    const bank = bankAt(sf) * amp;
    // your lean: keys first, else the mouse once it's moved; you slide across slowly, through the goo
    const want = keys.l !== keys.r ? (keys.r ? 1 : -1) : (usedMouse || mouseLean !== 0 ? (usedMouse = true, mouseLean) : 0);
    const lat0 = lat;
    latV += ((want * 0.85 - lat) * 40 - latV * 12) * dt * turns + (-lat * 6 - latV * 3) * dt * (1 - turns);
    lat = Math.max(-1, Math.min(1, lat + latV * dt));
    // the line: the outer wall of a bend is fast, the inside slow; a rock across on a straight pumps you a little
    const outer = -Math.sign(bank) || 0, high = lat * outer;
    const gain = turns * (Math.abs(bank) > 0.1 ? 0.45 * high * Math.min(1, Math.abs(bank) / 0.4) : 0.18 * Math.min(1, Math.abs(lat - lat0) / dt / 2));
    const speed = line * (1 + gain);
    // the goo: thick, so you never quite get the speed you're after, and it pulls at you as you shift across
    drag = Math.min(1, 0.35 + Math.abs(latV) * 0.35 + Math.max(0, line - vel) * 0.08) * (1 - drop * 0.6);
    vel += (speed - vel) * Math.min(1, dt * (speed > vel ? 0.9 : 2.2));
    if (!reduced && turns > 0.3 && T > nextGloop) { slosh(); nextGloop = T + 0.25 + (1 - drag) * 0.9 + Math.random() * 0.4; }
    // a corkscrew through the middle: the whole tube rolls round you once, slowly, and back
    twist = (reduced ? 0.3 : 1) * turns * 0.9 * Math.sin(Math.PI * smooth(0.35, 0.65, sf)) * Math.sin(sf * 11);
    // The kinks: over into the shaft (the view goes down with the tube, then it's straight along it again: down); out
    // of it into the first bend with a jolt; over into the last drop.
    const k1 = smooth(S_GO - 0.25, S_SHAFT, R) * (1 - smooth(S_SHAFT, S_SHAFT + 0.5, R));
    const k2 = smooth(S_CATCH - 0.15, S_CATCH + 0.15, R) * (1 - smooth(S_CATCH + 0.15, S_TURNS, R));
    const k3 = smooth(S_DROP - 0.3, S_DROP + 0.1, R) * (1 - smooth(S_DROP + 0.1, S_DROP + 0.6, R));
    const jolt = k2 * Math.sin(R * 40) * 0.05;
    const splashA = smooth(S_SPLASH + 0.2, S_SPLASH + 0.6, R);   // the waterline gone past the top of the lens
    if (!splashed && R >= S_SPLASH) { splashed = true; if (!reduced) { splash(); slap(); setTimeout(slap, 260); } }
    // junctions whipping past in the final fall, and the pop out of its foot
    if (drop > 0.5 && !footK) { const j = Math.floor(s / JUNC); if (j !== lastJunc) { if (lastJunc >= 0 && !reduced) junction(); lastJunc = j; } }
    if (!popped && R >= S_FOOT) { popped = true; if (!reduced) footPop(); }
    // under the goo: the odd gulp of a bubble past your ear
    if (!reduced && R > S_SPLASH + 0.6 && T > nextGulp) { gulp(); nextGulp = T + 0.3 + Math.random() * 0.9 + (R - S_SPLASH) * 0.1; }
    spin += dt * rushDown * (reduced ? 0.25 : 1.1) * (1 + rushDown);   // the slow spin as it runs away with you
    if (footK > 0) spin -= spin * Math.min(1, dt * 1.6 * footK);   // and righted as you drop out of the foot
    // Splashes through the bends: goo thrown up over you, more in the tight ones; the first, as the bend catches you
    // out of the shaft, is the biggest
    if (!caught && R >= S_CATCH) { caught = true; splat = 1; splatAt = R; fluid.splash(Math.sign(bank) || 1, 1); if (!reduced) slap(); }
    if (turns > 0.5 && R > nextSplat && R < S_DROP - 0.4) {
      splat = Math.max(splat, 0.45 + Math.min(0.5, Math.abs(bank)));
      if (!reduced) slap();
      if (R - splatAt > 0.5) { splatAt = R; fluid.splash(Math.sign(fluid.slosh) || 1, splat); }
      nextSplat = R + 0.7 + Math.random() * 1.1 - Math.abs(bank) * 0.4;
    }
    splat = Math.max(0, splat - dt * 1.4);
    {
      const acc = dt > 0 ? (vel - G.v0) / dt : 0; G.v0 = vel;
      const hT = Math.max(-0.45, Math.min(0.45, -acc * 0.05)) * turns;
      G.hpV += ((hT - G.hp) * 12 - G.hpV * 1.6) * dt; G.hp += G.hpV * dt;
    }
    // Rib clacks, one every few ribs, thinning out to a rattle at speed; and the slosh in the bends.
    if (!reduced && f < T_SPLASH) {
      const ribs = Math.floor(s / (0.32 * 4));
      if (ribs !== lastRib) { lastRib = ribs; clack(0.6 + Math.abs(bank) * 0.5); }
      if (T > nextSlosh && turns > 0.3) { slosh(); nextSlosh = T + 0.4 + Math.random() * 0.6 - Math.abs(bank) * 0.2; }
    }
    // The body: hands back on the walls shoving you off; arms up over your head and legs straight in the falls; legs
    // swung to the outer wall and the hands out to brace in a bend, knees up over the bumps. Eased, so it lags.
    const lag = (k, want, rate) => { B[k] += (want - B[k]) * Math.min(1, dt * rate); };
    const fallUp = Math.max(shaft, drop);
    const push = (1 - go) * (0.6 + 0.4 * Math.sin(R * 9));
    lag('sway', Math.max(-1, Math.min(1, (-bank / 0.9) * 0.5 + lat * 0.9)) * turns, 9);
    lag('brace', Math.max(push, Math.min(1, Math.abs(bank) / 0.5) * turns, splat * 0.6), 6);
    lag('knee', (0.06 + 0.3 * Math.abs(bank) + 0.05 * Math.sin(T * 5.3)) * turns + 0.35 * (1 - go) + 0.05 * fallUp, 5);
    const armsUp = fallUp;
    // a slug overtaking you: it heaps up behind, goes over and past in a second and a half, and shoves you on
    let rush = 0;
    for (const r0 of RUSH) { const d = R - r0; if (d > -0.5 && d < 1.6) rush = Math.max(rush, smooth(-0.5, 0, d) * (1 - smooth(0.4, 1.6, d))); }
    rush *= reduced ? 0.4 : 1;
    if (rush > 0.6 && !rushHit) { rushHit = true; fluid.kick(0.4, 0.6, 0.8); vel += 1.2; if (!reduced) { slap(); slosh(); } }
    if (rush < 0.05) rushHit = false;
    // The beds, ridden from the picture: the water louder as you go faster, a slug goes over or goo's thrown up; the
    // pipe's hollow in the run and the bends; the wind in the shaft, climbing all down the final fall and on through
    // the vat's air; then under the goo. Out of the pipe's foot the water's cut off behind you.
    if (beds) {
      const under = smooth(S_SPLASH + 0.1, S_SPLASH + 0.7, R), inPipe = 1 - footK, pace = clamp01(vel / 8);
      beds.set('water', (0.35 + 0.4 * go + 0.25 * pace + 0.4 * rush + 0.25 * splat) * (1 - 0.45 * drop) * inPipe);
      beds.set('flow', (0.7 * (1 - go) + 0.3 * shaft + 0.5 * turns * (0.6 + 0.4 * drag)) * inPipe);
      beds.set('wind', (0.85 * shaft * smooth(S_GO, S_CATCH, R) + drop * (0.3 + 0.7 * rushDown) * inPipe + 0.12 * turns * pace + 0.7 * footK) * (1 - under));
      beds.set('under', under);
    }
    flowPh += dt * (2.6 + vel * 0.25 + rush * 7);
    // the slug itself (the shader's hump): from 2.5 m behind you, up over you and away down the bore, high at its
    // crest enough to fill most of the tube, and lower as it runs off ahead
    let rushZ = -9, rushH = 0;
    for (const r0 of RUSH) { const p = (R - r0 + 0.5) / 2.1; if (p > 0 && p < 1) { rushZ = -2.5 + 11 * p; rushH = (reduced ? 0.5 : 0.95) * smooth(0, 0.15, p) * (1 - smooth(0.55, 1, p)); } }
    if (gl.isContextLost()) { raf = requestAnimationFrame(frame); return; }   // waiting for it back (webglcontextrestored)
    const live = useNow(R >= S_VAT_PROG ? 1 : 0);
    if (live === false) { close(); return; }
    if (!live) { raf = requestAnimationFrame(frame); return; }
    // the lens: wider and wider as the fall runs away with you, back as you're out into the air
    const foc = FOC * (1 - (reduced ? 0.08 : 0.24) * rushDown);
    const tilt = TILT + 0.1 * fallUp;   // the same tip as the figure's camera (pipe-body.js)
    // out of the pipe's foot into the vat's air, then the hit; you're in the goo till the drop pours you out of it
    const inT = R - S_SPLASH, fallK = clamp01((R - S_FOOT) / (S_SPLASH - S_FOOT));
    // your eye's height over the vat's surface: rushing up at you, then under it, driven down and easing back up
    const uZs = inT < 0 ? 9 * Math.pow(1 - fallK, 1.5) + 0.05 : -(1.5 * smooth(0, 1.6, inT) - 0.28 * Math.max(0, inT - 1.6));
    const shake = (reduced ? 0.2 : 1) * rushDown * rushDown * 0.028;
    const tumble = inT >= 0 ? Math.sin(inT * 4.5) * 0.45 * Math.exp(-inT * 1.3) : 0;   // knocked round by the hit
    const roll = spin + shake * Math.sin(T * 53 + 2) + tumble - bank * 0.9 - lat * 0.55 + twist * 2.2 + Math.sin(T * 7.3) * 0.02 + shaft * Math.sin(T * 2.1) * 0.25;
    // ── The goo, moved on: each slice leaning for the bend it's in, which you get to in z / vel seconds
    const surf = smooth(0, 0.6, R) * (1 - smooth(S_DROP - 0.1, S_DROP + 0.25, R)) * (1 - shaft);
    const vat = R >= S_FOOT, bendAt = (z) => bankAt(clamp01((R + Math.max(-1, Math.min(3, z / Math.max(vel, 2))) - S_CATCH) / (S_DROP - S_CATCH))) * 1.15 * amp;
    if (vat && !G.vat) { G.vat = true; fluid.clear(); }
    if (R >= S_FEET && !G.crown) { G.crown = true; fluid.crown(); }
    if (R >= S_SPLASH && !G.plunge) { G.plunge = true; fluid.plunge(); }
    const FO = { s, T, vel, roll, heap: G.hp, rushZ, rushH, lat, push: Math.abs(latV) * turns, foam: surf, leanAt: bendAt, vat, under: vat && inT > 0, inT, uZs, eyeIn: !vat && fluid.eyeIn };
    fluid.step(dt, FO);
    // ── The camera, as one matrix: your head's tip, then the roll, the pitch and the swing round the bend. Held to a
    // glance round the bend: any further and you're staring into the near wall
    const pitch = -k1 * 0.6 + k2 * 0.45 - k3 * 0.5 + jolt + Math.sin(T * 13) * 0.008 * turns + shake * (Math.sin(T * 41) + 0.6 * Math.sin(T * 67 + 1)) + fluid.pitch * surf * (reduced ? 0.3 : 1);
    camera(M, tilt, roll, pitch, Math.max(-0.3, Math.min(0.3, look * 0.6)));
    const ro = vat ? [0, 0, 0] : [-Math.sin(roll) * 0.45, -Math.cos(roll) * 0.45, 0];
    // the figure: drawn every other frame once its lit programs are ready (the copy across contexts is the ride's dearest
    // step, and the texture holds between); the stand-in only if it never got built
    let figOn = 0;
    figN++;
    if (fig && (fig.drawable ? (figN & 1) === 0 || !figUp : true)) {
      const winL = Math.pow(0.5 + 0.5 * Math.cos((s + 0.9 - WIN / 2) / WIN * 2 * Math.PI), 5);   // a window's beam going over your middle
      fig.frame({ sway: B.sway, brace: B.brace, knee: B.knee, up: armsUp, tilt, lift: 0, fov: 2 * Math.atan(1 / foc) * 180 / Math.PI, window: winL * (1 - shaft) * (1 - drop), green: 0.25 + drop + splat * 0.25 });
      if (fig.handed) {
        // drawn on this context (pipe-body.js): what the room left bound goes back to the slide's, and its target is the texture
        gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
        gl.useProgram(live);
        gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST);
        gl.depthMask(true); gl.colorMask(true, true, true, true);
        figUp = fig.drawable && !!fig.tex;
      } else if (fig.drawable) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, figTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fig.canvas);
        figUp = true;
      }
    }
    if (fig?.drawable && figUp) figOn = smooth(0.35, 0.9, R);
    const fade = (1 - smooth(T_OUT, 1, f) * 0.3) * (1 - 0.35 * shaft * (1 - smooth(S_GO, S_CATCH, R)));
    // what both passes read
    const bind = (p) => {
      pick(p);
      gl.uniform1i(U.uFig, 0); gl.uniform1i(U.uWave, 1); gl.uniform1i(U.uVNoise, 2);
      gl.uniform2f(U.uRes, W, H); gl.uniformMatrix3fv(U.uM, false, M); gl.uniform3f(U.uRo, ro[0], ro[1], ro[2]);
      gl.uniform2f(U.uTiltCS, Math.cos(tilt), Math.sin(tilt));
      gl.uniform1f(U.uFoc, foc); gl.uniform1f(U.uT, T); gl.uniform1f(U.uS, s); gl.uniform1f(U.uRoll, roll);
      gl.uniform1f(U.uFigOn, figOn); gl.uniform1f(U.uFade, fade);
    };
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, fluid.tex);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, (fig?.handed && fig.tex) || figTex);
    bind(live);
    gl.uniform1f(U.uRushZ, rushZ); gl.uniform1f(U.uRushH, rushH);
    gl.uniform1f(U.uRush, rush);
    gl.uniform1f(U.uFlow, flowPh);
    gl.uniform1f(U.uJunc, smooth(S_DROP + 0.3, S_DROP + 0.8, R) * (1 - footK));
    gl.uniform1f(U.uWrap, Math.max(shaft, drop, splat * 0.3, 0.08 * drag * turns, rush * 0.6));   // the film of goo up the walls; in a fall it's all round you
    gl.uniform1f(U.uVat, drop * (0.55 + 0.45 * smooth(S_DROP + 0.4, S_FOOT, R)));   // only the last one has the vat's light at its foot, swelling as it nears
    gl.uniform1f(U.uSplat, (reduced ? 0.4 : 1) * Math.max(splat, 0.15 * drag * turns));
    gl.uniform1f(U.uOut, footK);
    gl.uniform1f(U.uZs, uZs);
    gl.uniform1f(U.uFeetT, R >= S_FEET ? R - S_FEET : -1);   // the crown and the pocket (vatH) from when your feet go in
    gl.uniform1f(U.uImp, inT >= 0 ? inT : -1);
    const shut = R - S_FEET - 1.05;   // the white of it, small, as the pocket shuts over your head
    gl.uniform1f(U.uFlash, shut > 0 ? Math.exp(-shut * 7) * 0.22 : 0);
    gl.uniform1f(U.uSurf, surf);
    gl.uniform1f(U.uSlosh, fluid.slosh); gl.uniform1f(U.uHeap, G.hp); gl.uniform1f(U.uAmp, fluid.amp);
    gl.uniform1f(U.uSpeed, vel);
    timer.begin();
    gl.disable(gl.BLEND); gl.bindVertexArray(triVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // the drops and bubbles over it
    const n = ready[2] && live !== fbLive ? fluid.pack(FO) : 0;
    if (n) {
      bind(ready[2]);
      gl.uniform1f(U.uWinOn, vat ? 0 : 1 - drop); gl.uniform1f(U.uGlow, vat ? 0.7 : 0.1 + drop * 0.5);
      gl.bindVertexArray(bitVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, bitBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, fluid.inst, 0, n * 8);
      gl.enable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
    timer.end();
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}
