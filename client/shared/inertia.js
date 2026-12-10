// INERTIALIZATION: a change of clip without a crossfade. After Bollo, "Inertialization: High-Performance Animation
// Transitions in Gears of War" (GDC 2018), and Holden's spring forms ("Spring-It-On", "Dead Blending"; see
// docs/reference/bibliography.md). Only the new clip is posed. At the change, the gap between where the body was going
// (the last pose drawn, carried on at its own speed for a frame) and where the new clip starts is kept as an offset,
// with its velocity, and the offset is laid on the new clip and decayed to nothing by a critically damped spring. So
// the body carries its momentum into the change and settles into the new clip, rather than two poses averaged.
//
// A change in the middle of a change needs nothing special: the offset already holds all of it.
//
// Generic THOMAS code: nothing here knows a person or a cat. A pose is a flat array of numbers; `wrap(i)` says which
// entries are angles, whose gap is taken the short way round. docs/proposals/animation-blending.md, step 1.

export const INERTIA = { on: true };
if (typeof globalThis !== 'undefined') globalThis.__inertia = INERTIA;

const TAU = Math.PI * 2;
const short = (d) => d - TAU * Math.round(d / TAU);

// A critically damped spring decaying x (with velocity v) toward zero, exactly, over dt; `half` is the half-life in
// seconds. Holden's decay_spring_damper_exact. Returns nothing; writes x[i] and v[i].
export function decaySpring(x, v, i, half, dt) {
  const y = (2 * Math.LN2) / Math.max(1e-4, half), e = Math.exp(-y * dt), j = v[i] + x[i] * y;
  x[i] = e * (x[i] + j * dt);
  v[i] = e * (v[i] - j * y * dt);
}

// One body's inertializer. `feed(x, t, change, half, sig)` takes the new clip's pose `x` at time `t` (seconds), whether the
// clip changed since the last call, and the half-life, and returns the pose to draw (a new array; `x` is untouched).
export class Inertializer {
  constructor(wrap = null) { this.wrap = wrap; this.prev = null; }
  reset() { this.prev = null; }
  // whether it could carry a change into a pose of this shape now (false: the caller must blend some other way)
  can(n, t, sig = '') { return !!this.prev && this.prev.length === n && this.sig === sig && t - this.t >= 0 && t - this.t <= 0.5; }
  // `sig` (optional) names the pose's shape: a different one starts over rather than line up unlike numbers.
  feed(x, t, change, half, sig = '') {
    const n = x.length, dt = this.prev ? t - this.t : 0;
    // first sight, a different shape, or a long gap (not drawn a while, or the clock went back): as it is now
    if (!this.prev || this.prev.length !== n || this.sig !== sig || !(dt >= 0) || dt > 0.5) {
      this.sig = sig;
      this.prev = Float64Array.from(x); this.v = new Float64Array(n); this.off = new Float64Array(n); this.offV = new Float64Array(n);
      this.raw = Float64Array.from(x); this.fresh = false; this.t = t;
      return Float64Array.from(x);
    }
    const { prev, v, off, offV, raw, wrap } = this;
    if (change && INERTIA.on) {
      // the gap from where the body would be now on its old course to the new clip's start
      for (let i = 0; i < n; i++) {
        const d = prev[i] + v[i] * dt - x[i];
        off[i] = wrap && wrap(i) ? short(d) : d;
        offV[i] = v[i];
      }
      this.fresh = true;
    } else {
      // the frame after a change: now the new clip's own speed is known, take it off, so the body isn't moving twice
      if (this.fresh && dt > 1e-4) for (let i = 0; i < n; i++) { const d = x[i] - raw[i]; offV[i] -= (wrap && wrap(i) ? short(d) : d) / dt; }
      this.fresh = false;
      if (dt > 0) for (let i = 0; i < n; i++) if (off[i] !== 0 || offV[i] !== 0) decaySpring(off, offV, i, half, dt);
    }
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      out[i] = x[i] + off[i];
      if (dt > 1e-4) { const d = out[i] - prev[i]; v[i] = (wrap && wrap(i) ? short(d) : d) / dt; }
      prev[i] = out[i]; raw[i] = x[i];
    }
    this.t = t;
    return out;
  }
}

// Numbers in a nested object or array, flattened in a fixed order and written back into a copy of the same shape:
// for poses kept as structures (a cat's frame). Keys starting with '_' are left alone. `out.sig` is the shape (every
// key and length in order), so two frames are only lined up number for number when their shapes match.
export function flatNums(o, out = Object.assign([], { sig: '' })) {
  if (typeof o === 'number') out.push(o);
  else if (Array.isArray(o) || ArrayBuffer.isView(o)) { out.sig += '[' + o.length; for (const v of o) flatNums(v, out); }
  else if (o && typeof o === 'object') for (const k in o) if (k[0] !== '_') { out.sig += ',' + k; flatNums(o[k], out); }
  return out;
}
export function unflatNums(o, a, at = { i: 0 }) {
  if (typeof o === 'number') return a[at.i++];
  if (ArrayBuffer.isView(o)) { const c = o.slice(); for (let j = 0; j < c.length; j++) c[j] = a[at.i++]; return c; }
  if (Array.isArray(o)) return o.map((v) => unflatNums(v, a, at));
  if (o && typeof o === 'object') { const c = {}; for (const k in o) c[k] = k[0] === '_' ? o[k] : unflatNums(o[k], a, at); return c; }
  return o;
}
