// Rinkside · the shot, advised. The server has decided it's a goal, or a pad save, or off the
// post. Nothing in the building is told that. What happens instead is what a man would do who
// could see a second ahead: he tries shots in his head, each one a way it could leave his blade
// and an honest answer from the goalie to it, in the same physics as the ice (puck.js, goalie.js),
// and takes one that ends the way it has to. Then he lets it go, and it's a puck.
//
// So a goal is a goal because the glove was a tenth of a second late, and a save is the pad
// getting there. Of the ones that end right it leans to the ones worth seeing: off the bar and
// in, inside the post, through his legs, off the mask.
//
// HE THINKS WHILE HE WINDS UP. A look ahead costs a millisecond or so and it can take dozens, so
// `think` tries a few a step from where he'll let it go, and `pick`, as he does, only has to try
// the ones that worked again from where it really is. A shot tried is one number, its dice: the
// same number is the same shot. (All on its own dice, so nothing else in the rink moves with it.)
//
// THE WORLD ISN'T QUITE WHAT IT FORESAW. A defender it thought would be clear puts a skate in
// the way. When the puck meets something the plan didn't have (`W.shotMeets`), the ways it could
// come off that are tried the same way and the first that still ends right is how it comes off.
// If none does it gets by him, and `W.advice` counts it: the gate holds those to nearly none.

import { clamp, rng, hyp } from './util.js';
import { GOAL_X, MID_Y, NET_HALF, NET_H, GLASS_H } from './geo.js';
import { DT, G, skaterRig, goalieRig } from './rig.js';
import { moveGoalie, goalieCopy } from './goalie.js';
import { flyPuck, goalieParts, skaterParts, setOf, GOALIE_PARTS, SKATER_PARTS } from './puck.js';

// A shot's dice, that can be picked up again from where they've got to (`seed`, `n` thrown): a look
// ahead throws a copy, never the live ones.
export function diceAt(seed, n = 0) {
  const r = rng(seed); for (let i = 0; i < n; i++) r();
  const f = () => { f.n++; return r(); };
  f.seed = seed; f.n = n;
  return f;
}

// How hard each leaves the stick, feet a second (a mile an hour is 1.47): a slapshot at 82 mph,
// a wrist shot at 61. Give or take a tenth, by the man and the shot.
export const SPEED = { slap: 120, onetimer: 114, snap: 98, wrist: 89, backhand: 70, tip: 74, wrap: 48 };

// (a man as a shot allows for him: a few inches more of him than there is, since he won't be
// quite where he was going to be)
const ROOM = SKATER_PARTS.map((q) => ({ ...q, r: q.r + 0.24 }));

const TRUNK = new Set(['chest', 'arm', 'mask', 'thigh', 'blocker']), LOW = new Set(['pad', 'skate', 'paddle']);
// what a first touch counts as, for the outcome the server named
const FITS = {
  glove: (h) => h.cls === 'glove' && h.caught,
  save: (h) => TRUNK.has(h.cls), pad: (h) => LOW.has(h.cls),
  smother: (h) => h.cls === 'chest' || h.cls === 'thigh' || h.cls === 'arm',
  breakaway: () => true,
};

// how far from the front of the net a puck that's to be put back in can finish up, in feet
const NEAR = 22;

export function shotPlanner(W) {
  // Where a puck that's come off something ends up, dug into the snow round a net (director.js
  // `reboundRest` slows it), as how far that is from the ice in front of the net it's at.
  const restFrom = (q, gx, dir) => {
    const v = hyp(q.vx, q.vy) || 1e-6, air = ((q.vz || 0) + Math.sqrt((q.vz || 0) ** 2 + 2 * G * Math.max(0, q.z))) / G;
    const t = air + clamp(Math.max(2, 11 - v * air), v / 4, v / 0.35) / v, x = q.x + q.vx * t, y = q.y + q.vy * t;
    return { d: hyp(x - (gx - dir * 7), y - MID_Y), behind: (gx - x) * dir < 0.3 };
  };
  const copyPuck = (p) => ({ x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, tilt: p.tilt || 0, tum: p.tum || 0, ax: p.ax || 0, inNet: null, drag: 0 });

  // ── looking ahead ─────────────────────────────────────────────────────────
  // The goalie as he'll be, step by step, from a copy of him stepped with these cues: worked out
  // only as far as it's asked for.
  function ahead(g, cues, T0, follow) {
    if (!g) return null;
    const c = goalieCopy(g, cues), out = [], xs = [];
    c.scripted = true; c.tx = g.x; c.ty = g.y;
    let T = T0;
    const seen = { x: 0, y: 0, z: 0.2, carrier: null, held: null };
    return { g, xs, at(i) {
      while (out.length <= i) {
        const f = follow(out.length); seen.x = f[0]; seen.y = f[1]; seen.z = f[2];
        moveGoalie(c, DT, T, seen, null);
        out.push(goalieParts(goalieRig(c, T))); xs.push(c.x, c.y);
        T += DT;
      }
      return out[i];
    } };
  }
  // The men between here and there, carried on at the speed they're going from where they'll be
  // `lead` seconds from now.
  function inTheWay(p, tx, ty, by, T0, lead = 0, parts = SKATER_PARTS) {
    const out = [], dx = tx - p.x, dy = ty - p.y, d2 = dx * dx + dy * dy || 1;
    for (const side of ['a', 'h']) for (const m of W.team[side]) {
      if (!m.active || m === by || m.boxed) continue;
      const lx = (m.vx || 0) * lead, ly = (m.vy || 0) * lead, mx = m.x + lx, my = m.y + ly;
      const k = clamp(((mx - p.x) * dx + (my - p.y) * dy) / d2, 0, 1.3);
      if (hyp(p.x + dx * k - mx, p.y + dy * k - my) > 7) continue;
      const P = skaterParts(skaterRig(m, T0)), s = setOf(m, parts, P, P, mx, my, 4.3);
      s.mvx = m.vx || 0; s.mvy = m.vy || 0; s.lx = lx; s.ly = ly; out.push(s);
    }
    return out;
  }
  // One imagined flight. Every contact is kept in order; `stop(hits, i)` ends it early.
  function fly(p, o) {
    const hits = [], sets = [], E = { sets, nets: W.nets, open: true, dice: o.dice || rng(o.seed), meet: null, catches: () => o.catches, hit: (h) => { h.i = o.i; hits.push(h); } };
    const g = o.poses, gs = g ? setOf(g.g, GOALIE_PARTS, null, null, 0, 0, 5) : null;
    if (gs) { gs.soft = o.soft; sets.push(gs); }
    if (o.men) for (const m of o.men) { if (o.ghosts && o.ghosts.has(m.who)) continue; sets.push(m); }
    if (o.ghosts && o.ghosts.size) E.meet = (s, D) => !o.ghosts.has(D.n) || s.who.kind !== 'goalie';
    let i = 0, top = p.z, over = false;
    for (; i < o.n; i++) {
      o.i = i;
      if (gs) { gs.B = g.at(i); gs.A = i ? g.at(i - 1) : gs.B; gs.x = g.xs[i * 2]; gs.y = g.xs[i * 2 + 1]; }
      if (o.men) for (const m of o.men) { const x = m.mvx * DT, y = m.mvy * DT; m.ox0 = m.lx + x * i; m.oy0 = m.ly + y * i; m.ox1 = m.ox0 + x; m.oy1 = m.oy0 + y; m.x = m.who.x + m.ox1; m.y = m.who.y + m.oy1; }
      const k = hits.length;
      flyPuck(p, DT, E);
      if (p.z > top) top = p.z;
      if (hits.length > k) { const h = hits[hits.length - 1]; if (h.cls === 'netting') over = true; if (h.caught || (o.stop && o.stop(hits, i))) break; }
      if (o.past && o.past(p, i, hits)) break;
    }
    return { p, hits, i, top, over };
  }
  // A contact that counts: with somebody, the iron, or the back of the net.
  const real = (h) => !!h.who || h.cls === 'post' || h.cls === 'bar' || h.cls === 'goal';

  // ── the goalie's answer ───────────────────────────────────────────────────
  // What he does about a shot coming at `v` to his left and `z` up as it gets to him, `late`
  // seconds after it's struck. He may read it wrong. The glove and the blocker go to where the
  // shot will be; everything else is one of the ways down.
  function answer(gl, T0, late, v, z, at, r, wrong) {
    if (wrong) { if (r() < 0.5) v = -v; else z = z > 1.4 ? 0.3 : 2.8; at = null; }
    const t = T0 + late, side = v >= 0 ? 1 : -1, cues = [], fast = 0.13 + r() * 0.07, low = z < 1.15;
    if (low) {
      const far = Math.abs(v) > 1.5, how = far ? (r() < 0.45 ? 'kick' : 'bslide') : 'butterfly';
      cues.push({ t, act: how, dur: how === 'kick' ? 0.8 : 1.3, side });
      if (how === 'bslide') { const h = gl.h, k = 0.5 + r() * 0.7; cues.push({ t, tx: gl.x - Math.sin(h) * side * k, ty: gl.y + Math.cos(h) * side * k }); }
    } else {
      if (z < 2.7 && r() < 0.65) cues.push({ t, act: 'butterfly', dur: 1.2, side });
      if (v > 0.55 && at) cues.push({ t: t + 0.01, reach: at, dur: fast, hold: 0.4 });
      else if (v < -0.55 && at) cues.push({ t: t + 0.01, block: at, dur: fast, hold: 0.35 });
      else if (!cues.length || r() < 0.5) cues.push({ t: t + 0.01, act: 'chest', dur: 0.55 });
      if (!at && v > 0.55) cues.push({ t: t + 0.01, reach: [gl.x + Math.cos(gl.h) - Math.sin(gl.h) * v, gl.y + Math.sin(gl.h) + Math.cos(gl.h) * v, z], dur: fast, hold: 0.4 });
    }
    return cues;
  }
  // Through `tgt` at `spd`, allowing for the drop on the way.
  function toward(p, tgt, spd) {
    const dx = tgt[0] - p.x, dy = tgt[1] - p.y, d = hyp(dx, dy) || 1, t = d / spd;
    const vz = clamp((tgt[2] - p.z) / t + (G / 2) * t, 0, spd * 0.62);
    return [dx / d * spd, dy / d * spd, tgt[2] < 0.2 ? Math.min(vz, 1.2) : vz];
  }

  // ── choosing one ──────────────────────────────────────────────────────────
  // o: { kind, type, by, def, seed, blocker, frozen, rebound, from (the velocity of a shot being
  // tipped), speed }. `think(n, est)` tries n from est { x, y, z, t }; `pick()` returns
  // { v, tum, seed, cues, soft, catches, contacts, tt, says } from where the puck is, or null.
  W.shotPlan = (o) => {
    const pk = W.puck, def = o.def, gx = GOAL_X[def === 'a' ? 0 : 1], dir = def === 'a' ? -1 : 1;
    const ENOUGH = o.kind === 'goal' ? 6 : 4;
    let r = null, kind = o.kind, T0 = 0, gl = null, p0 = null, dist = 0, base = 0, men = null, ch = 1, sh = 0, fits = null, tried = 0;
    const good = [];
    // (`shut`: who's in the way, and how often)
    const P = { good, shut: new Map(), get tried() { return tried; } };
    // where it is, who's about, as things stand (or will, `est`)
    function look(est) {
      gl = W.minding(W.goalie[def]) ? W.goalie[def] : null;
      T0 = est ? est.t : W.t;
      p0 = copyPuck(pk); if (est) { p0.x = est.x; p0.y = est.y; p0.z = est.z || 0; }
      p0.z = Math.max(p0.z, 0.05); p0.tilt = p0.tum = 0;
      kind = o.kind;
      // (nobody in the net: there's nobody to save it, so it goes by, or off the iron; off the iron
      // when there's a putback to come, or it's gone round the boards and out of there)
      if (!gl && (kind === 'save' || kind === 'pad' || kind === 'glove' || kind === 'breakaway')) kind = o.rebound || (o.seed & 7) < 2 ? 'post' : 'wide';
      dist = Math.max(3, hyp(gx - p0.x, MID_Y - p0.y)); base = o.speed || SPEED[o.type] || 85;
      men = inTheWay(p0, gx + dir * 2, MID_Y, o.by, W.t, est ? Math.max(0, est.t - W.t) : 0, kind === 'blocked' ? SKATER_PARTS : ROOM);
      ch = gl ? Math.cos(gl.h) : 1; sh = gl ? Math.sin(gl.h) : 0;
      fits = FITS[kind === 'save' && o.frozen ? 'smother' : kind];
    }

    // where to aim one, as a point on the way: at the net for a goal, the iron or a miss; at the
    // man in front of it otherwise
    const aimAt = () => {
      const q = r(), s = r() < 0.5 ? 1 : -1;
      if (kind === 'goal') {
        if (q < 0.2) return [gx, MID_Y + (r() - 0.5) * 5, NET_H - 0.36 + r() * 0.24];
        if (q < 0.36) return [gx, MID_Y + s * (NET_HALF - 0.36 + r() * 0.2), 0.1 + r() * 3.4];
        if (q < 0.5 && gl) { const k = (r() - 0.5) * 0.8; return [gl.x + ch * 0.6 - sh * k, gl.y + sh * 0.6 + ch * k, 0.06 + r() * 0.5]; }
        if (q < 0.75) return [gx, MID_Y + s * (1.5 + r() * 1.2), 2.4 + r() * 1.3];
        return [gx, MID_Y + (r() - 0.5) * 5.3, 0.08 + r() * 3.5];
      }
      if (kind === 'post') {
        if (q < 0.3) return [gx, MID_Y + (r() - 0.5) * 5, NET_H + (r() - 0.42) * 0.36];
        return [gx, MID_Y + s * (NET_HALF + (r() - 0.35) * 0.42), 0.15 + r() * 3.3];
      }
      if (kind === 'wide') {
        if (q < 0.28 && dist > 14) return [gx, MID_Y + (r() - 0.5) * 6, NET_H + 0.55 + r() * 1.5];
        return [gx, MID_Y + s * (NET_HALF + 0.55 + r() * r() * 4), 0.1 + r() * 2.8];
      }
      if (kind === 'blocked') {
        const b = o.blocker || (men[0] && men[0].who);
        if (!b) return [gx, MID_Y + (r() - 0.5) * 4, 0.3];
        const t = hyp(b.x - p0.x, b.y - p0.y) / base;
        return [b.x + (b.vx || 0) * t, b.y + (b.vy || 0) * t + (r() - 0.5) * 1.5, 0.1 + r() * 2.6];
      }
      // A breakaway's shot is one that's going in: he's gone one way and there's the other side of the
      // net, and the only thing between is the goalie, coming back across for it
      if (kind === 'breakaway') { const far = (gl.y > MID_Y ? -1 : 1) * (r() < 0.85 ? 1 : -1); return [gx, MID_Y + far * (0.9 + r() * 1.7), 0.08 + r() * 2.6]; }
      // (off to his left, or his right, and up: `u` in front of him, where he'd meet it)
      const u = 0.8, v = kind === 'glove' ? 0.7 + r() * 1.9 : kind === 'pad' ? (r() - 0.5) * 4.8 : (r() - 0.62) * 3.4;
      const z = kind === 'glove' ? 1.3 + r() * 2.9 : kind === 'pad' ? 0.06 + r() * r() * 1.0 : 1.3 + r() * 2.7;
      return [gl.x + ch * u - sh * v, gl.y + sh * u + ch * v, z];
    };

    const attempt = (n, ghosts) => {
      r = rng((o.seed + Math.imul(n + 1, 0x9e3779b1)) >>> 0); r();
      // (one off the iron that's to be put back in is one he didn't get all of: hit flush, it comes
      // off the post at sixty and is out at the blue line)
      const tgt = aimAt(), spd = base * (0.92 + r() * 0.16) * (kind === 'post' && o.rebound ? 0.5 + r() * 0.3 : 1);
      let v;
      if (o.from) {
        // A TIP TURNS IT, IT DOESN'T SHOOT IT: what it came with, less a little, bent by no more
        // than a blade held in the way bends it
        const w = toward(p0, tgt, hyp(o.from[0], o.from[1]) * (0.72 + r() * 0.2)), a = Math.atan2(o.from[1], o.from[0]), b = Math.atan2(w[1], w[0]);
        const off = Math.atan2(Math.sin(b - a), Math.cos(b - a)); if (Math.abs(off) > 1.0) return null;
        v = w;
      } else v = toward(p0, tgt, spd);
      let onNet = false;
      const soft = kind === 'save' && o.frozen ? 0.9 : o.rebound ? 0.55 + r() * 0.4 : r() * 0.4;
      const seed = (r() * 4294967296) >>> 0, catches = kind === 'glove', tum = o.type === 'slap' || o.type === 'onetimer' ? (r() - 0.5) * 9 : o.type === 'backhand' || o.type === 'tip' ? (r() - 0.5) * 26 : 0;
      const spd2 = hyp(v[0], v[1]) || 1, horizon = Math.ceil((dist / spd2 + 1.0) / DT);
      // (first with nobody in the net, which costs next to nothing: one that would miss, or is
      // going to hit a man on the way, isn't worth working out a goalie for)
      {
        const q = fly({ ...p0, vx: v[0], vy: v[1], vz: v[2], tum }, { seed, poses: null, soft: null, catches: false, men, ghosts, n: Math.min(200, horizon), stop: (h) => real(h[h.length - 1]), past: (c) => (c.x - gx) * dir > 3.6 && !c.inNet });
        const h = q.hits.find(real);
        if (h && h.who && h.who.kind === 'skater') P.shut.set(h.who, (P.shut.get(h.who) || 0) + 1);
        onNet = !!h && h.cls === 'goal';
        if (q.over) return null;
        if (kind === 'goal') { if (!h || h.who || (h.cls !== 'goal' && !o.wild && r() < 0.3)) return null; } else if (kind === 'post') { if (!h || h.who || h.cls === 'goal') return null; }
        else if (kind === 'breakaway') { if (!h || h.cls !== 'goal') return null; } else if (kind === 'wide') { if (h) return null; } else if (kind === 'blocked') { if (!h || !h.who || h.who.side !== def) return null; } else if (h && h.who) return null;
      }
      // where it'll be as it gets to him
      let cues = [], late = 0, tg = 0, at = null, lv = 0, lz = 0, follow = (i) => [p0.x + v[0] * i * DT, p0.y + v[1] * i * DT, 0.5];
      if (gl) {
        const vu = v[0] * ch + v[1] * sh, du = (gl.x - p0.x) * ch + (gl.y - p0.y) * sh + 0.95;
        tg = vu < -5 ? clamp(du / vu, 0, 2) : dist / spd;
        const px = p0.x + v[0] * tg, py = p0.y + v[1] * tg; lz = Math.max(0.06, p0.z + v[2] * tg - (G / 2) * tg * tg);
        lv = -(px - gl.x) * sh + (py - gl.y) * ch; at = [px, py, lz];
        if (kind === 'breakaway') {
          // HE THROWS HIMSELF AT IT: the pads stacked along the ice, or laid out headfirst, across to
          // wherever it's going, as it leaves the stick or a moment before
          const low = lz < 1.1, side = lv >= 0 ? 1 : -1, k = clamp(Math.abs(lv) * (0.35 + r() * 0.6), 0, 3);
          late = -0.1 + r() * 0.16;
          cues = [{ t: T0 + Math.max(0, late), act: low === r() < 0.85 ? 'stack' : 'dive', dur: 2.3, side }, { t: T0, tx: gl.x - sh * side * k, ty: gl.y + ch * side * k }];
        } else {
          // how soon he's on to it: a slapshot he's read off the wind-up. For a goal he's beaten,
          // by a step or by guessing; for a save he's there
          const read = o.type === 'slap' ? -0.05 : 0;
          late = Math.max(0, (kind === 'goal' ? 0.07 + r() * 0.2 : 0.02 + r() * 0.12) + read);
          cues = answer(gl, T0, late, lv, lz, at, r, r() < (kind === 'goal' ? 0.4 : kind === 'post' || kind === 'wide' ? 0.2 : 0.04));
        }
      }
      const poses = gl ? ahead(gl, cues, T0, follow) : null, p = { ...p0, vx: v[0], vy: v[1], vz: v[2], tum };
      let first = null;
      const F = fly(p, { seed, poses, soft, catches, men, ghosts, n: Math.min(240, horizon + 40),
        stop: (hits, i) => {
          for (let k = first ? first.k + 1 : 0; k < hits.length; k++) {
            const h = hits[k]; if (!real(h)) continue;
            if (h.cls === 'goal') return true;
            if (!first) {
              first = h; h.k = k;
              if (kind === 'goal') { if (h.who && h.who.kind === 'skater') return true; } else if (kind === 'post') { if (h.who || !(h.cls === 'post' || h.cls === 'bar')) return true; }
              else if (kind === 'wide') return true;
              else if (kind === 'blocked') { if (!h.who || h.who.kind !== 'skater' || h.who.side !== def) return true; }
              else if (!h.who || h.who !== gl || !fits(h)) return true;
            }
          }
          return false;
        },
        // (long enough: a rebound watched for two thirds of a second, a miss until it's off the boards)
        past: (q, i) => (first && kind !== 'goal' ? i > first.i + 66 : (q.x - gx) * dir > 4 && !q.inNet && kind !== 'wide' && !first) });
      const hits = F.hits.filter(real), goal = hits.find((h) => h.cls === 'goal');
      if (!first) first = hits[0] || null;                  // (gloved: that's the end of it)
      if (F.over || F.top > GLASS_H - 0.6) return null;
      let w = 1, says = '';
      if (kind === 'goal') {
        if (!goal || hits.some((h) => h.who && h.who.kind === 'skater') || goal.i * DT > Math.max(1.3, dist / spd + 0.6)) return null;
        const bar = hits.some((h) => h.cls === 'bar'), post = hits.some((h) => h.cls === 'post'), off = hits.find((h) => h.who);
        if (bar) { w = 3.2; says = 'off the bar'; } else if (post) { w = 1.2; says = 'off the post'; } else if (off) { w = off.cls === 'mask' ? 0.6 : 0.9; says = 'off him'; }
        else if (gl && lz < 1.1 && Math.abs(lv) < 0.65) { w = 1.8; says = 'five-hole'; } else if (goal.z > 2.7) { w = 1.7; says = 'top shelf'; }
        // (squeaked over the line at a walk is a goal, but not the one to pick)
        if (goal.speed < 14) w *= 0.3;
      } else {
        if (goal) return null;
        if (kind === 'wide') { if (hits.length || (F.p.x - gx) * dir < 0.5 && !F.hits.length) return null; w = tgt[2] > NET_H ? 2 : 1 / (0.6 + Math.max(0, Math.min(Math.abs(tgt[1] - MID_Y) - NET_HALF, 4))); says = tgt[2] > NET_H ? 'over the bar' : 'wide'; } else {
          if (!first) return null;
          if (kind === 'post') { if (first.who || (first.cls !== 'post' && first.cls !== 'bar')) return null; w = clamp(first.speed / 50, 0.15, 1.6); says = first.cls; }
          else if (kind === 'blocked') { if (!first.who || first.who.kind !== 'skater' || first.who.side !== def) return null; w = first.who === o.blocker ? 2 : 0.6; says = first.cls; }
          else { if (first.who !== gl || !fits(first)) return null; w = (first.cls === 'mask' ? 1.3 : first.cls === 'thigh' || first.cls === 'paddle' ? 0.35 : 1) * (onNet ? 1 : 0.35); says = first.part; }
          // (and it isn't left trickling over the line behind him; one in his glove isn't going anywhere)
          if (!first.caught) { const q = F.p, k = q.z > 0.5 ? 0.5 : 1 / 0.35, rx = q.x + q.vx * k, ry = q.y + q.vy * k; if ((rx - gx) * dir > -0.4 && (gx - q.x) * dir > 0 && Math.abs(ry - MID_Y) < NET_HALF + 0.3) return null; }
          // (one he's to fall on drops at his feet)
          if (kind === 'save' && o.frozen) { const d2 = (F.p.x - gl.x) ** 2 + (F.p.y - gl.y) ** 2; w /= 1 + d2 / 16; }
          if (o.rebound && !first.caught) {
            // it's there for the putback: near the net, and in front of it
            const q = restFrom(F.p, gx, dir);
            if (q.d > NEAR) return null;
            if (q.behind) w *= 0.05;
            w *= 1 / (1 + q.d * q.d / 60);
          }
        }
      }
      const tt = ((kind === 'goal' ? goal.i : first ? first.i : dist / spd / DT) + 1) * DT;
      return { v, tum, seed, cues, soft, catches, contacts: hits.map((h) => ({ who: h.who, part: h.part, cls: h.cls })), tgt, spd: spd2, tt, w, says, def, kind, late, n, rebound: !!o.rebound, ghosts: ghosts || null };
    };

    
    P.think = (n, est) => {
      if (good.length >= ENOUGH || tried > 160) return;
      look(est);
      // (nothing after a good look: the men at their true size, a lane that just gets by them)
      const tight = tried > 40 && !good.length && kind !== 'blocked';
      if (tight) men = inTheWay(p0, gx + dir * 2, MID_Y, o.by, W.t, Math.max(0, est.t - W.t));
      for (let i = 0; i < n && good.length < ENOUGH; i++) { const f = attempt(tried++, null); if (f) good.push({ n: f.n, w: f.w, tight }); }
    };
    P.pick = () => {
      look(null); W.advice.shots++;
      // the ones that worked, in the order they're drawn, until one still does
      const d = rng((o.seed ^ 0x2545f491) >>> 0); d();
      const left = good.slice(), room = men, close = () => (kind === 'blocked' ? men : inTheWay(p0, gx + dir * 2, MID_Y, o.by, W.t));
      while (left.length) {
        let sum = 0; for (const f of left) sum += f.w;
        let q = d() * sum, k = 0; for (; k < left.length - 1; k++) { q -= left[k].w; if (q <= 0) break; }
        const c = left.splice(k, 1)[0]; men = c.tight ? close() : room;
        const f = attempt(c.n, null); if (f) return f;
      }
      men = room;
      for (let i = 0; i < 20; i++) { const f = attempt(tried++, null); if (f) return f; }
      if (o.easy) return null;
      // (no lane with room to spare: one that just gets by them)
      men = close();
      for (let i = 0; i < 45; i++) { const f = attempt(tried++, null); if (f) return f; }
      // Nobody can find a way through them: the men in front of it move out of its way (and, for one
      // that has to go in, or by, or off the iron, the goalie does too).
      const by = new Set(kind === 'blocked' ? [] : men.map((m) => m.who));
      if (by.size) for (let i = 0; i < 40; i++) { const f = attempt(tried++, by); if (f) { W.advice.cleared++; return f; } }
      if (gl && (kind === 'goal' || kind === 'post' || kind === 'wide')) {
        for (const D of GOALIE_PARTS) by.add(D.n);
        for (let i = 0; i < 60; i++) { const f = attempt(tried++, by); if (f) { W.advice.cleared++; return f; } }
      }
      // (in so tight beside the post there's no save to find: he jams it into whatever of him is there)
      if (gl && fits) {
        fits = (h) => !h.caught;
        for (let i = 0; i < 40; i++) { const f = attempt(tried++, by.size ? by : null); if (f) { W.advice.cleared++; return f; } }
      }
      W.advice.missed++;
      return null;
    };
    return P;
  };

  // ── when it meets something ───────────────────────────────────────────────
  // The puck, on a planned shot, is about to come off `who`. True lets it (having settled how it
  // will), false has it go by.
  const same = (a, who, D) => a && a.who === who && (who.kind === 'skater' || a.cls === D.cls || a.part === D.n);
  W.shotMeets = (F, who, D, come) => {
    const next = F.contacts[F.n], key = who.kind === 'goalie' ? D.n : who;
    if (F.ghosts && F.ghosts.has(key)) return false;
    // (what it's touched already is behind it: the iron isn't asked about, so it's stepped over)
    let n = F.n; while (n < F.contacts.length && !F.contacts[n].who) n++;
    const planned = same(F.contacts[n], who, D) || same(next, who, D);
    const go = () => { F.n = n + 1; if (who === W.goalie[F.def] || F.kind === 'blocked' || F.kind === 'goal') F.decided = true; return true; };
    const kind = F.kind, gl = W.goalie[F.def], fits = FITS[kind], gx = GOAL_X[F.def === 'a' ? 0 : 1], dir = F.def === 'a' ? -1 : 1;
    const first = !F.decided, saved = !!fits && kind !== 'glove';
    // Does it still end the way it has to, coming off him like that? Off a shin and into the
    // goalie is a save; off a shin and by the post is wide. (`any`: a save is a save whatever
    // part of him it hits.)
    const ends = (hits, q, any) => {
      const goal = hits.some((h) => h.cls === 'goal');
      if (kind === 'goal') return goal;
      if (goal) return false;
      if (kind === 'blocked') return true;
      if (!first) return true;
      if (kind === 'post') return hits.some((h) => h.cls === 'post' || h.cls === 'bar');
      if (kind === 'wide') return !hits.some((h) => h.who === gl) && ((q.p.x - gx) * dir > 0 || q.hits.some((h) => h.cls === 'boards' || h.cls === 'glass'));
      const h = hits.find((x) => x.who === gl);
      return !!h && (any || fits(h));
    };
    // (what it does off him with these dice, and on from there: what the live puck does if it's let)
    const p1 = W.puck, poses = W.minding(gl) ? ahead(gl, gl.cues || [], W.t, () => [p1.x, p1.y, p1.z]) : null;
    const men = inTheWay(p1, gx, MID_Y, F.by, W.t);
    if (who.kind === 'skater' && !men.some((m) => m.who === who)) { const P = skaterParts(skaterRig(who, W.t)), s = setOf(who, SKATER_PARTS, P, P, who.x, who.y, 4); s.mvx = who.vx || 0; s.mvy = who.vy || 0; s.lx = s.ly = 0; men.push(s); }
    const look = (dice) => {
      const c = copyPuck(p1), it = { who, part: D.n, cls: D.cls, i: 0, caught: D.cls === 'glove' && F.plan.catches && who === gl };
      if (!it.caught) come(c, dice);
      const q = it.caught ? { p: c, hits: [], over: false } : fly(c, { dice, poses, soft: gl ? gl.soft : null, catches: F.plan.catches, men, ghosts: F.ghosts, n: 95, stop: (h) => h.some((x) => x.cls === 'goal') });
      return { q, hits: [it, ...q.hits.filter(real)] };
    };
    // The man it was picked to come off, but not always where he was hit in the plan: he's a stride
    // further on by now. If it still ends right it's let come; if not it's picked again, as below.
    // (Let come whatever, a goal planned off a skate went into the glass behind the net.)
    if (planned) {
      if (!first && kind !== 'goal') return go();
      const { q, hits } = look(diceAt(F.dice.seed, F.dice.n));
      if (!q.over && ends(hits, q, false) && !(F.plan.rebound && restFrom(q.p, gx, dir).d >= NEAR)) return go();
    }
    if (F.tries < 8) {
      F.tries++; W.advice.again++;
      // (one that's to be put back in stays about the net, or as near it as any of them does)
      let best = null;
      for (let k = 0; k < 26; k++) {
        const seed = (F.seed + 0x9e3779b9 * (F.tries * 31 + k + 1)) >>> 0;
        const { q, hits } = look(rng(seed));
        if (q.over || !ends(hits, q, k > 14 && (saved || !first))) continue;
        const d = F.plan.rebound ? restFrom(q.p, gx, dir).d : 0;
        // (a goal that needs somebody else's leg after this one is a goal that needs him not to move:
        // by the time it got there he had, and it went wide)
        const more = kind === 'goal' ? hits.reduce((c, h) => c + (h.who ? 1 : 0), -1) : 0;
        if (!best || more < best.more || (more === best.more && d < best.d)) best = { d, seed, hits, more };
        if (d < NEAR && !more) break;
      }
      // (and rather than count on that, one that was going in past him is let go in past him)
      if (kind === 'goal' && !(best && !best.more)) {
        const by = new Set(F.ghosts || []); by.add(key);
        const q = fly(copyPuck(p1), { dice: diceAt(F.dice.seed, F.dice.n), poses, soft: gl ? gl.soft : null, catches: F.plan.catches, men, ghosts: by, n: 95, stop: (h) => h.some((x) => x.cls === 'goal') });
        if (!q.over && q.hits.some((h) => h.cls === 'goal')) best = null;
      }
      if (best) {
        F.dice = diceAt(best.seed); F.hop = best.seed; F.contacts = best.hits.map((h) => ({ who: h.who, part: h.part, cls: h.cls })); F.n = 1;
        if (who === gl || kind === 'blocked') F.decided = true;
        return true;
      }
      if (planned && kind !== 'goal') return go();
      if (!first && kind !== 'goal') return true;           // (it's been stopped already: however it comes off now, the line's guarded)
    } else if (kind !== 'goal' && (planned || !first)) return true;
    (F.ghosts || (F.ghosts = new Set())).add(key); W.advice.ghosts++;
    return false;
  };
}
