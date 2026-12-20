// GL CORE · WHAT EACH PASS ASKS OF THE DRIVER (docs/proposals/glass-120.md, phase 0).
//
// The pass timers (timer.js) say how long a pass took; this says what it did: draw calls, the
// primitives' vertices, programs bound, framebuffers bound, and the bytes it sent with bufferData,
// bufferSubData and the texture uploads. A bench reads it to see what a frame hands the driver,
// and what a change to how GLASS draws takes away.
//
//   glCallCount(true);    // wraps WebGL2's methods on this thread and starts a fresh tally
//   ... paint some frames ...
//   const t = glCallCount(false);   // stops; { pass: { draws, verts, programs, fbos, upB, upN, texB }, ... }
//
// Each row also has drawMs, upMs and otherMs: the main thread's time inside those calls.
// The tally is keyed by the innermost pass timer.js names (`timed` or `cpuMark`), or '-' outside
// any. Wrapping is done once a thread, on the prototypes, and a wrapped call checks one variable
// while no tally is open, so a page that counted once and stopped pays almost nothing after.
// ⚠ BENCH ONLY. The wrap is on every WebGL2 context on the thread, the game's included.

import { passName, passNames } from './timer.js';

let TALLY = null;
let FBW = null, LASTGL = null;   // the feedback watch's finds while it's on (glFeedbackWatch), else null
let FNS = {};   // name → [calls, ms], over the open tally
let wrapped = false;
// Bumped when the prototypes are wrapped: the context proxies (track.js, redirect.js) cache bound methods, and
// one made before the wrap would keep calling the unwrapped one. They drop their cache when this changes.
export let WRAP_EPOCH = 0;

function rowFor() {
  const k = passName() || '-';
  return TALLY[k] || (TALLY[k] = { draws: 0, verts: 0, programs: 0, fbos: 0, upB: 0, upN: 0, texB: 0, drawMs: 0, upMs: 0, otherMs: 0 });
}

// The bytes a bufferData/bufferSubData call sends: (target, offset|size, src, srcOffset, length).
function bufBytes(src, srcOffset, length) {
  if (src == null || typeof src === 'number') return 0;
  if (src instanceof ArrayBuffer) return src.byteLength;
  const per = src.BYTES_PER_ELEMENT || 1;
  if (length > 0) return length * per;
  return (src.length - (srcOffset || 0)) * per || src.byteLength || 0;
}

function texBytes(args) {
  for (let i = args.length - 1; i >= 0; i--) {
    const a = args[i];
    if (a && typeof a === 'object') {
      if (ArrayBuffer.isView(a)) return a.byteLength;
      if (a.width > 0 && a.height > 0) return a.width * a.height * 4;   // an image, a canvas, a bitmap: RGBA8 assumed
      return 0;
    }
  }
  return 0;
}

// `kind` is the timer the call's own time goes to: 'drawMs', 'upMs' or 'otherMs' (the main thread's time inside
// the call, which is the command buffer and any wait for the GPU process, not the GPU's time).
function wrap(proto, name, count, kind = 'otherMs') {
  const f = proto[name];
  if (typeof f !== 'function') return;
  const isDraw = DRAWS.has(name);
  proto[name] = function (...args) {
    if (FBW) { LASTGL = this; if (isDraw) fbCheck(this); }
    if (!TALLY) return f.apply(this, args);
    const r = rowFor();
    count(r, args);
    const t0 = performance.now();
    try { return f.apply(this, args); } finally {
      const dt = performance.now() - t0;
      r[kind] += dt;
      // each call by its name, for the time `otherMs` doesn't split (glCallFns)
      const e = FNS[name] || (FNS[name] = [0, 0]); e[0]++; e[1] += dt;
    }
  };
}

const DRAWS = new Set(['drawArrays', 'drawElements', 'drawRangeElements', 'drawArraysInstanced', 'drawElementsInstanced']);

// ── THE FEEDBACK WATCH (glass-120.md phase 5 step 1) ──
// A draw that samples a texture attached to the framebuffer it draws into is a feedback loop: WebGL refuses the draw
// with GL_INVALID_OPERATION, and in a worker the console that says so is easy to miss. With the watch on, every draw
// asks the driver which textures its program samples and which the draw framebuffer has attached, and records each
// clash by the pass timer.js names. The asks are round trips, so it's slow: a few frames, then off.
//   glFeedbackWatch(true); ... paint ...; glFeedbackWatch(false) → [{ pass, unit, uniform, attach, n }, ...]
// The calls go to the unwrapped methods, so the watch never counts itself.
const O = {};
{
  const P = globalThis.WebGL2RenderingContext?.prototype;
  if (P) for (const k of ['getParameter', 'getFramebufferAttachmentParameter', 'activeTexture', 'getProgramParameter', 'getActiveUniform', 'getUniformLocation', 'getUniform']) O[k] = P[k];
}
const SAMPLERS = new WeakMap();   // program → [{ name, loc, bind }]
function samplersOf(gl, prog) {
  let s = SAMPLERS.get(prog);
  if (s) return s;
  s = [];
  const BIND = {
    [gl.SAMPLER_2D]: gl.TEXTURE_BINDING_2D, [gl.SAMPLER_2D_SHADOW]: gl.TEXTURE_BINDING_2D, [gl.INT_SAMPLER_2D]: gl.TEXTURE_BINDING_2D, [gl.UNSIGNED_INT_SAMPLER_2D]: gl.TEXTURE_BINDING_2D,
    [gl.SAMPLER_3D]: gl.TEXTURE_BINDING_3D, [gl.INT_SAMPLER_3D]: gl.TEXTURE_BINDING_3D, [gl.UNSIGNED_INT_SAMPLER_3D]: gl.TEXTURE_BINDING_3D,
    [gl.SAMPLER_2D_ARRAY]: gl.TEXTURE_BINDING_2D_ARRAY, [gl.SAMPLER_2D_ARRAY_SHADOW]: gl.TEXTURE_BINDING_2D_ARRAY, [gl.INT_SAMPLER_2D_ARRAY]: gl.TEXTURE_BINDING_2D_ARRAY, [gl.UNSIGNED_INT_SAMPLER_2D_ARRAY]: gl.TEXTURE_BINDING_2D_ARRAY,
    [gl.SAMPLER_CUBE]: gl.TEXTURE_BINDING_CUBE_MAP, [gl.SAMPLER_CUBE_SHADOW]: gl.TEXTURE_BINDING_CUBE_MAP,
  };
  const n = O.getProgramParameter.call(gl, prog, gl.ACTIVE_UNIFORMS) || 0;
  for (let i = 0; i < n; i++) {
    const u = O.getActiveUniform.call(gl, prog, i);
    if (!u || BIND[u.type] == null) continue;
    // a sampler array is one uniform; each element has its own unit
    const base = u.name.replace(/\[0\]$/, '');
    for (let k = 0; k < (u.size || 1); k++) {
      const nm = u.size > 1 ? base + '[' + k + ']' : u.name;
      const loc = O.getUniformLocation.call(gl, prog, nm);
      if (loc) s.push({ name: nm, loc, bind: BIND[u.type] });
    }
  }
  SAMPLERS.set(prog, s);
  return s;
}
const ATTACH_NAMES = ['COLOR_ATTACHMENT0', 'COLOR_ATTACHMENT1', 'COLOR_ATTACHMENT2', 'COLOR_ATTACHMENT3', 'DEPTH_ATTACHMENT', 'STENCIL_ATTACHMENT', 'DEPTH_STENCIL_ATTACHMENT'];
function fbCheck(gl) {
  try {
    if (!O.getParameter.call(gl, gl.DRAW_FRAMEBUFFER_BINDING)) return;   // the canvas: nothing a shader can sample
    const att = new Map();
    for (const a of ATTACH_NAMES) {
      if (O.getFramebufferAttachmentParameter.call(gl, gl.DRAW_FRAMEBUFFER, gl[a], gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE) !== gl.TEXTURE) continue;
      const t = O.getFramebufferAttachmentParameter.call(gl, gl.DRAW_FRAMEBUFFER, gl[a], gl.FRAMEBUFFER_ATTACHMENT_OBJECT_NAME);
      if (t) att.set(t, a);
    }
    if (!att.size) return;
    const prog = O.getParameter.call(gl, gl.CURRENT_PROGRAM);
    if (!prog) return;
    const was = O.getParameter.call(gl, gl.ACTIVE_TEXTURE);
    for (const sm of samplersOf(gl, prog)) {
      const unit = O.getUniform.call(gl, prog, sm.loc);
      O.activeTexture.call(gl, gl.TEXTURE0 + unit);
      const t = O.getParameter.call(gl, sm.bind);
      if (t && att.has(t)) {
        const key = (passName() || '-') + '|' + sm.name + '|' + att.get(t);
        const e = FBW.get(key) || { pass: passName() || '-', uniform: sm.name, unit, attach: att.get(t), n: 0 };
        e.n++; FBW.set(key, e);
      }
    }
    O.activeTexture.call(gl, was);
  } catch { /* a lost context: nothing to ask */ }
}

// Starts (true) or stops (false) the feedback watch; stopping hands back what it found, most often first.
export function glFeedbackWatch(on) {
  const prev = FBW;
  if (on) { wrapAll(); FBW = new Map(); } else FBW = null;
  passNames(!!(on || TALLY));
  return prev ? [...prev.values()].sort((a, b) => b.n - a.n) : null;
}
if (typeof globalThis !== 'undefined') globalThis.__glFeedback = glFeedbackWatch;

function wrapAll() {
  if (wrapped) return;
  const P = globalThis.WebGL2RenderingContext?.prototype;
  if (!P) return;
  wrapped = true;
  WRAP_EPOCH++;
  const draw = (r, a, vertsAt, instAt) => { r.draws++; r.verts += (a[vertsAt] || 0) * (instAt != null ? Math.max(1, a[instAt] || 0) : 1); };
  wrap(P, 'drawArrays', (r, a) => draw(r, a, 2), 'drawMs');
  wrap(P, 'drawElements', (r, a) => draw(r, a, 1), 'drawMs');
  wrap(P, 'drawRangeElements', (r, a) => draw(r, a, 3), 'drawMs');
  wrap(P, 'drawArraysInstanced', (r, a) => draw(r, a, 2, 3), 'drawMs');
  wrap(P, 'drawElementsInstanced', (r, a) => draw(r, a, 1, 4), 'drawMs');
  wrap(P, 'useProgram', (r) => { r.programs++; });
  wrap(P, 'bindFramebuffer', (r) => { r.fbos++; });
  wrap(P, 'bufferData', (r, a) => { r.upN++; r.upB += bufBytes(a[1], a[3], a[4]); }, 'upMs');
  wrap(P, 'bufferSubData', (r, a) => { r.upN++; r.upB += bufBytes(a[2], a[3], a[4]); }, 'upMs');
  for (const t of ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D']) wrap(P, t, (r, a) => { r.upN++; r.texB += texBytes(a); }, 'upMs');
  // The rest of what a pass asks, timed but not counted: state, uniforms, binds. Each is a command-buffer write, and
  // the ones that answer (getParameter and the like) a round trip.
  const COUNTED = new Set(['drawArrays', 'drawElements', 'drawRangeElements', 'drawArraysInstanced', 'drawElementsInstanced', 'useProgram', 'bindFramebuffer',
    'bufferData', 'bufferSubData', 'texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D', 'getExtension', 'constructor']);
  for (const k of Object.getOwnPropertyNames(P)) {
    if (COUNTED.has(k)) continue;
    const d = Object.getOwnPropertyDescriptor(P, k);
    if (d && typeof d.value === 'function') wrap(P, k, () => {});
  }
  // WEBGL_multi_draw: one call for many draws. The renderers ask for the extension once and keep it, so
  // wrapping getExtension would miss them; every instance shares one prototype, so it's found through
  // a throwaway context and wrapped there, which reaches the objects already handed out.
  try {
    const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(1, 1) : document.createElement('canvas');
    const g = c.getContext('webgl2');
    const ext = g?.getExtension('WEBGL_multi_draw');
    const EP = ext && Object.getPrototypeOf(ext);
    const md = EP?.multiDrawArraysWEBGL;
    if (typeof md === 'function') {
      EP.multiDrawArraysWEBGL = function (mode, firsts, fOff, counts, cOff, n) {
        if (FBW && LASTGL) fbCheck(LASTGL);   // the extension doesn't know its context: the one that made the last call
        if (!TALLY) return md.call(this, mode, firsts, fOff, counts, cOff, n);
        const r = rowFor(); r.draws += n; for (let i = 0; i < n; i++) r.verts += counts[cOff + i] || 0;
        const t0 = performance.now();
        try { return md.call(this, mode, firsts, fOff, counts, cOff, n); } finally { r.drawMs += performance.now() - t0; }
      };
    }
    const mde = EP?.multiDrawElementsWEBGL;
    if (typeof mde === 'function') {
      EP.multiDrawElementsWEBGL = function (mode, counts, cOff, type, offs, oOff, n) {
        if (FBW && LASTGL) fbCheck(LASTGL);
        if (!TALLY) return mde.call(this, mode, counts, cOff, type, offs, oOff, n);
        const r = rowFor(); r.draws += n; for (let i = 0; i < n; i++) r.verts += counts[cOff + i] || 0;
        const t0 = performance.now();
        try { return mde.call(this, mode, counts, cOff, type, offs, oOff, n); } finally { r.drawMs += performance.now() - t0; }
      };
    }
    g?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* no multi-draw counted */ }
}

// Starts (true) or stops (false) a tally; stopping hands back the one that was open.
export function glCallCount(on) {
  const prev = TALLY;
  if (on) { wrapAll(); TALLY = {}; FNS = {}; } else TALLY = null;
  passNames(!!(on || FBW));
  return prev;
}

// The tally summed over every pass, for a one-line total.
export function callTotals(t) {
  const s = { draws: 0, verts: 0, programs: 0, fbos: 0, upB: 0, upN: 0, texB: 0, drawMs: 0, upMs: 0, otherMs: 0 };
  for (const k in t || {}) for (const f in s) s[f] += t[k][f];
  return s;
}

if (typeof globalThis !== 'undefined') globalThis.__glCallCount = glCallCount;
// Every wrapped call of the last tally by name, [calls, ms], most time first.
export function glCallFns() { return Object.entries(FNS).sort((a, b) => b[1][1] - a[1][1]); }
