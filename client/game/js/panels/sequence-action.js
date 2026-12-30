// THE SEQUENCE PLAYER'S ACTION. What a staged sequence needs that a talk show doesn't: people who run, fight, shoot and
// fall, particles, doors and vehicles, a light that changes, sounds that land on what's seen, and more than one set.
//
// What happens is worked out in client/shared/stage-action.js, from the beats and the time alone. This turns that into
// what the renderer takes, a frame at a time, and holds nothing a scrub could spoil: `frame(it, into)` at any moment
// is that moment. sequence-player.js makes one when it loads a staged sequence and asks it for everything below.
//
// ⚠ TWO CLOCKS. `into` is the beat's own seconds and `s` its action's, which slow motion stretches (warp). Whatever moves
// on the set is on `s`; the camera, the voices and the cut are on `into`.

import { statesOf, bodiesOn, liveOf, eyePoint, eyeScale, burstsOf, burnsAt, carsAt, openAt, brokenAt, lightAt, bedsAt, shakeAt, glowsAt, woundsAt, wearsAt, WEARS, watchAt, hereOf, cuesOf, warp, pointOf,
  useStrikes, HELD, GAITS, STUNT_KEYS, TALK_KEYS, AIM_KEYS, BURNS, SIZES, LIGHTS, PARTS, FX_KINDS, VEHICLES } from '../../../shared/stage-action.js';
import { STRIKES } from './fight-strike.js';
import { ACTOR_BONES, actorPoseAt, actorPoseSkin, actorPoseJoints, actorStrideM } from './actor3d.js';
import { sampleTrack, layPose } from '../../../shared/pose-keys.js';
import { actClip, clipDur, clipOnce } from './gl/room-people.js';
import { heldProps, muzzleOf } from './gl/room-held.js';
import { GRIP_OF } from './gl/stage-held.js';
import { createBatch } from './gl/ballpark-mesh.js';
import { createStageFx, LIES_FOR } from './gl/stage-fx.js';
import { createMovers } from './gl/set-action.js';
import { figureFromText } from '../../../shared/figure-text.js';
import { moodSpec } from '../../../shared/expressions.js';
import { BUILTINS as ACTION_SFX } from '../../../shared/action-sfx.js';

useStrikes(STRIKES);
const RIG = { bones: ACTOR_BONES, joints: actorPoseJoints };
const GUNS = new Set(['atkShootAimed', 'atkShoot', 'atkShootRapid', 'atkRifleShot', 'atkRifleBurst']);
const UP = [0, 0, 1], TAU = Math.PI * 2;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), clamp01 = (x) => Math.max(0, Math.min(1, x)), mix = (a, b, k) => a + (b - a) * k;
const hashOf = (s) => { let h = 0x811c9dc5; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return (h ^ (h >>> 16)) >>> 0; };
// How somebody stands when a film has nothing for them to do: their weight on one leg, never to attention. With their hands
// free, and with something in them.
const STANDS = ['idleShift', 'idleHip', 'idleClasp', 'idlePockets', 'idleLook', 'idleHipR', 'idleBehind'], STANDS_ARMED = ['idleShift', 'idleLook', 'idleShift'];
// how far back a beat's litter and its smoke are still in the picture, in beats on the same set
const CARRY = 5;
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// The people a staged sequence brings with it: a role with a `look` in words (or a `figure`, docs/flags-keys.md, over
// them) and no body the caller cast. Their id is
// their name, so an extra is the same extra in every scene.
export function castFromRoles(roles = {}, cast = {}) {
  const out = { ...cast };
  for (const [r, v] of Object.entries(roles)) {
    if (out[r]?.figure || out[r]?.id) continue;
    const sex = v.sex || out[r]?.sex || '';
    out[r] = { ...(out[r] || {}), id: `cast:${v.label || r}`, name: v.label || r, sex, figure: { ...(figureFromText(v.look || '', null, sex) || {}), ...(v.figure || {}) } };
  }
  return out;
}

export function createAction({ R, phone = false, sound = null }) {
  const props = createBatch(2048), glass = createBatch(256);
  let A = null, played = { i: -1, s: -1 }, beds = new Set(), muzzles = {};
  const movers = new Map(), softYaw = new Map(), shoes = new Map();
  // somebody's figure in the shoes they have on now, the same object each time so it isn't built again
  const shod = (who, w) => {
    if (!WEARS[w]) return who.figure;
    const k = `${who.id}|${w}`, was = shoes.get(k);
    if (was?.of === who.figure) return was.figure;
    const figure = { ...(who.figure || {}), ...WEARS[w].figure };
    shoes.set(k, { of: who.figure, figure });
    return figure;
  };

  // `sets`: id → a set as it'd be handed to load (dressed or not)
  function load(seq, sets, tl, cast = seq.roles) {
    stopBeds();
    A = { seq, sets, tl, cast, states: statesOf(seq.beats, sets, seq.set), bursts: new Map(), secs: new Map() };
    movers.clear(); softYaw.clear(); played = { i: -1, s: -1 }; muzzles = {};
    return A;
  }
  const stateOf = (i) => A.states[i] || A.states[0];
  const setIdOf = (i) => stateOf(i).set;
  const burstsFor = (i) => { let b = A.bursts.get(i); if (!b) A.bursts.set(i, b = burstsOf(stateOf(i), A.seq.beats[i], A.sets[setIdOf(i)])); return b; };
  // how many action seconds beat i has run by the time the picture leaves it
  const lengthOf = (i) => { let v = A.secs.get(i); if (v == null) { const it = A.tl.find((x) => x.i === i); v = warp(A.seq.beats[i], it?.dur || 2); A.secs.set(i, v); } return v; };

  // Everything about this moment. `it` is the timeline's item, `into` seconds since its cut.
  function frame(it, into) {
    const i = it.i, beat = A.seq.beats[i], st = stateOf(i), set = A.sets[st.set], s = warp(beat, into);
    const people = bodiesOn(st, beat, s, set), first = s > 0 ? bodiesOn(st, beat, 0, set) : people;
    return { i, it, beat, st, set, s, into, people, live: { ...liveOf(people, A.cast), start: liveOf(first, A.cast).now } };
  }

  // Who somebody's talking to: whoever spoke before them on this set, or whoever's nearest.
  function partnerOf(F, role) {
    if (!F.people[role]) return '';
    for (let n = F.i - 1; n >= 0 && n > F.i - 8 && setIdOf(n) === F.st.set; n--) { const r = A.seq.beats[n].say?.role; if (r && r !== role && F.people[r] && !F.people[r].gone && !F.people[r].held1) return r; }
    const me = F.people[role];
    return Object.entries(F.people).filter(([r, b]) => r !== role && !b.gone && !b.held1).sort((a, b) => Math.hypot(a[1].at[0] - me.at[0], a[1].at[1] - me.at[1]) - Math.hypot(b[1].at[0] - me.at[0], b[1].at[1] - me.at[1]))[0]?.[0] || '';
  }

  // The bodies figurePeople takes, one a role that's on the set. `cast` role → who, `mouthOf(role)` their lips, `t` the
  // player's clock in seconds, for what never stops (somebody standing).
  function bodies(F, cast, mouthOf, t, eye = null) {
    const out = [], { set, s, beat, it } = F, speaker = beat.say?.role || it.role || '';
    for (const [r, b] of Object.entries(F.people)) {
      const who = cast[r];
      if (!who || (b.gone && b.lift < -20)) continue;
      const a = b.act, held = b.held || {}, holds = {}, gadget = {};
      for (const L of ['R', 'L']) { const H = HELD[held[L]]; if (!H) continue; if (H.hold && !H.prop) holds[L] = H.hold; else { holds[L] = GRIP_OF[held[L]]; gadget[L] = held[L]; } }
      let clip = null, phase, posed = null, strike = null, walked, yaw = b.yaw;
      const gun = HELD[held.R]?.gun ? HELD[held.R] : null, mouth = mouthOf(r), down = b.held1 || b.rest === 'goneFloor';
      const keyed = (keys, base, ph, k) => actorPoseSkin(layPose(actorPoseAt(base, ph), sampleTrack(keys, k), RIG));
      if (a) {
        const dt = s - a.t0;
        clip = a.clip;
        if (a.walked !== undefined) {
          if (a.crawl) posed = keyed(STUNT_KEYS.crawl, 'idle', 0, (a.walked / (GAITS.crawl.v * STUNT_KEYS.crawl.loop)) % 1);
          else if (clip.startsWith('walk')) walked = a.walked;
          else if (clip === 'run') phase = a.walked / actorStrideM('run');
          else phase = dt / clipDur(clip);
        } else phase = a.loop ? dt / Math.max(0.05, a.strike ? a.dur : clipDur(clip)) : Math.min(0.999, dt / Math.max(0.05, a.dur));
        if (gun && a.strike && GUNS.has(a.clip)) posed = keyed({ keys: [{ t: 0, bones: AIM_KEYS[gun.two ? 'two' : 'one'] }] }, a.clip, a.loop ? phase % 1 : phase, 0);
        if (a.keys) posed = keyed(STUNT_KEYS[a.keys], a.keys === 'kick' ? 'guard' : 'idle', 0, clamp01(dt / Math.max(0.05, a.dur)));
        if (a.strike) {
          const foe = F.people[a.strike.to], y = foe ? (foe.lift || 0) + 1.78 * (PARTS[a.strike.part]?.y ?? 0.7) * (foe.low ? 0.55 : 1) : null, p = pointOf(set, a.strike.to, F.people, foe ? y : null);
          if (p) { if (foe) { const d = Math.hypot(b.at[0] - p[0], b.at[1] - p[1]) || 1; p[0] += ((b.at[0] - p[0]) / d) * 0.1; p[1] += ((b.at[1] - p[1]) / d) * 0.1; } strike = { w: [p[0], p[2], p[1]], clip, ph: phase % 1, miss: a.strike.miss }; }
        }
        phase = phase === undefined ? undefined : a.loop ? phase % 1 : phase;
        b.phaseOf = phase;
      } else if (b.pose === 'hang') posed = keyed(STUNT_KEYS.hang, 'idle', 0, 0);
      else if (b.pose === 'crawl') posed = keyed(STUNT_KEYS.crawl, 'idle', 0, 0);
      else if (b.held1) { clip = b.rest; phase = 0.999; } else if (b.rest) { clip = b.rest; phase = (t / clipDur(b.rest) + (hashOf(r) % 100) / 100) % 1; } else if (b.aim && gun) {
        // the gun held on them, the barrel along the line to where they are now
        const p = pointOf(set, b.aim, F.people, F.people[b.aim] ? (F.people[b.aim].lift || 0) + 1.3 * (F.people[b.aim].low ? 0.55 : 1) : null), hold = gun.two ? 0.13 : 0.46;
        clip = gun.aim; phase = hold;
        posed = keyed({ keys: [{ t: 0, bones: AIM_KEYS[gun.two ? 'two' : 'one'] }] }, clip, hold, 0);
        if (p) strike = { w: [p[0], p[2], p[1]], clip, ph: hold, miss: false };
      } else {
        const act = beat.act?.[r], own = act && act !== 'auto' ? actClip(act, b.pose === 'sit' ? 'sit' : 'stand') || act : null;
        if (own) { clip = own; phase = clipOnce(own) ? Math.min(0.999, F.into / clipOnce(own)) : (F.into / clipDur(own)) % 1; } else if (b.pose !== 'sit') {
          const armed = held.R || held.L, L = armed ? STANDS_ARMED : STANDS, h = hashOf(`${r}|${F.st.set}|${b.mark}`);
          // somebody talking talks with their hands, more often than not
          if (r === speaker && mouth && !armed && hashOf(`${beat.id}|talk`) % 10 < 6) { clip = 'talkPlanted'; phase = (F.into / clipDur(clip)) % 1; } else { clip = L[h % L.length]; phase = (t / clipDur(clip) + (h % 997) / 997) % 1; }
        } else if (r === speaker && mouth && !held.R && !held.L) { clip = actClip('talk', 'sit'); phase = clip ? (F.into / clipDur(clip)) % 1 : undefined; }
      }
      // somebody standing and talking turns part of the way to whoever they're with, unless the script turned them
      const idle = !a && !b.held1 && !b.rest && !b.aim && b.pose === 'stand', watch = down ? '' : watchAt(F.st, beat, r) || (r === speaker ? partnerOf(F, r) : speaker && F.people[speaker] ? speaker : '');
      if (idle && watch && F.people[watch] && !cuesOf(beat).some((c) => c.k === 'turn' && c.who === r)) {
        const w = F.people[watch], to = wrap(Math.atan2(w.at[0] - b.at[0], w.at[1] - b.at[1]) - yaw), want = Math.max(-0.7, Math.min(0.7, to * 0.6)), was = softYaw.get(r);
        const v = was?.i === F.i || (was && was.mark === b.mark) ? was.v + (want - was.v) * 0.08 : want;
        softYaw.set(r, { v, i: F.i, mark: b.mark }); yaw += v;
      } else if (!idle) softYaw.delete(r);
      // a radio, a phone or a microphone up at the mouth: the phone always, the others while they're being talked into
      const talk = HELD[held.L]?.talk && !a && !down && b.pose !== 'crawl' && b.pose !== 'hang';
      if (talk && !b.rest && !strike && (held.L === 'phone' || held.L === 'mic' || r === speaker)) {
        // up over a third of a second, unless it was up already
        const before = F.i && setIdOf(F.i - 1) === F.st.set && (held.L !== 'radio' || A.seq.beats[F.i - 1].say?.role === r), k = before ? 1 : clamp01(F.into / 0.35), sat = b.pose === 'sit', K = TALK_KEYS[sat ? 'sit' : 'stand'][held.L], up = {};
        for (const [n, v] of Object.entries(K)) up[n] = v.map((x) => x * k * k * (3 - 2 * k));
        posed = keyed({ keys: [{ t: 0, bones: up }] }, sat ? 'sit' : 'idleShift', (t / clipDur(sat ? 'sit' : 'idleShift') + (hashOf(r) % 997) / 997) % 1, 0);
      }
      const track = beat.pose?.[r];
      if (track?.keys?.length) posed = keyed(track, clip || (b.pose === 'sit' ? 'sit' : 'idle'), track.base === 'still' ? 0 : phase || 0, clamp01(F.into / Math.max(0.01, it.dur)));
      const thing = watch && watch !== 'camera' && !F.people[watch] ? pointOf(set, watch, F.people) : null, wp = F.people[watch] ? eyePoint(F.people[watch], eyeScale(A.cast[watch])) : thing ? [thing[0], thing[2], thing[1]] : null;
      const wounds = woundsAt(F.st, beat, r, s).map((w) => [...(PARTS[w.part] || PARTS.torso).at, w.k * (PARTS[w.part]?.spread ?? 1)]);
      const mark = set.marks?.[b.mark];
      out.push({
        role: r, id: who.id, at: b.at, yaw, pose: b.pose === 'sit' ? 'sit' : 'stand', lift: b.lift || 0, sculpt: true, sex: who.sex, figure: shod(who, wearsAt(F.st, beat, r, s)), dress: who.dress || '', mouth: down ? null : mouth,
        ...(b.pose === 'sit' ? { table: mark?.table || null, surfaces: mark?.surfaces || null } : {}),
        ...(posed ? { posed } : {}), ...(clip && !posed ? { clip } : {}), ...(phase !== undefined && !posed ? { phase } : {}), ...(walked !== undefined ? { walked } : {}), ...(idle && !clip ? { onAir: true } : {}),
        ...(strike ? { strike } : {}), ...(holds.R || holds.L ? { holds } : {}), ...(gadget.R || gadget.L ? { gadget } : {}), ...(wounds.length ? { wounds } : {}),
        ...(down ? {} : watch === 'camera' ? { watch: eye, watchHold: true } : wp ? { watch: wp, watchHold: true } : { gaze: [0, 0.04] }),
        ...((m) => (m ? { mood: m } : {}))(moodSpec(beat.face?.[r])),
      });
    }
    return out;
  }

  // ── What's thrown, lit and shaken now, this beat's and what's left of the ones before it on the same set ──
  function carried(F) {
    const out = [{ i: F.i, s: F.s }];
    let gone = F.s;
    for (let n = F.i - 1; n >= 0 && out.length <= CARRY && setIdOf(n) === F.st.set; n--) { gone += lengthOf(n); out.push({ i: n, s: gone }); }
    return out;
  }
  function effects(F, glowsOut) {
    const list = [], set = F.set;
    for (const c of carried(F)) {
      const b = burstsFor(c.i);
      b.fx.forEach((r) => {
        const age = c.s - r.at, K = FX_KINDS[r.k];
        if (age < 0 || (!K.loop && age > (K.lies ? Math.max(LIES_FOR, 0) + 60 : K.life))) return;
        // a shot leaves the barrel as it's drawn, not as it was reckoned
        const m = r.who && c.i === F.i && age < 0.2 ? muzzles[r.who] : null;
        if (m && !r.set) { r.p = m; r.set = true; }
        list.push({ ...r, age: K.lies ? Math.min(age, LIES_FOR - 1) : age });
      });
      for (const g of glowsAt(b.glows, c.s)) glowsOut.push({ p: [g.p[0], g.p[2], g.p[1]], c: g.c, r: g.r });
    }
    for (const [id, f] of Object.entries(burnsAt(F.st, F.beat, F.s))) {
      const B = BURNS[f.do], p = pointOf(set, f.to, F.people, f.y ?? null), k = SIZES[f.size] || 0.75, seed = hashOf(id) & 0xffff;
      if (!B || !p) continue;
      const foot = f.y != null ? f.y : f.do === 'fire' ? (set.marks?.[f.to]?.lift || 0) + 0.02 : 0.5, age = f.age + 8 * (f.age > 90 ? 1 : 0) + (f.age > 90 ? F.s : 0), up = clamp01(f.age / 0.8);
      for (const [kind, n, sz] of B.parts) list.push({ k: kind, p: [p[0], p[1], foot], d: UP, n: n * (0.6 + 0.6 * k) * (f.age > 90 ? 1 : 1), s: sz * (0.5 + 0.9 * k) * (0.4 + 0.6 * up), seed, g: 0, age });
      if (B.glow) { const fl = reducedMotion() ? 1 : 0.9 + 0.1 * Math.sin(F.into * 5.3 + seed) * Math.sin(F.into * 3.1); glowsOut.push({ p: [p[0], foot + 0.7 * k + 0.2, p[1]], c: B.glow.c.map((x) => x * fl * up * (0.4 + 0.8 * k)), r: B.glow.r * (0.6 + 0.6 * k) }); }
    }
    // the blood under somebody who's been shot and is down
    for (const [r, b] of Object.entries(F.people)) {
      if (b.gone || !(b.held1 || ['drop', 'blown', 'collapse'].includes(b.act?.stunt))) continue;
      const w = woundsAt(F.st, F.beat, r, F.s), age = b.held1 && !b.act ? 5 + F.s : F.s - (b.act?.t0 || 0) - 1.1;
      if (w.length && age > 0) list.push({ k: 'pool', p: [b.at[0] - Math.sin(b.yaw) * 0.55, b.at[1] - Math.cos(b.yaw) * 0.55, 0], d: UP, n: 1, s: 0.55 + 0.5 * Math.max(...w.map((x) => x.k)), seed: hashOf(r) & 0xffff, g: b.lift || 0, age });
    }
    return list;
  }
  function shake(F) {
    if (reducedMotion()) return null;
    let x = 0, y = 0, roll = 0, any = false;
    for (const c of carried(F).slice(0, 2)) { const k = shakeAt(burstsFor(c.i).shakes, c.s); if (k) { any = true; x += k.x; y += k.y; roll += k.roll; } }
    return any ? { x, y, roll } : null;
  }

  // The set's own light under a preset or between two (LIGHTS): `base` is light() as the player has it.
  function light(F, base, lamps) {
    const L = lightAt(F.st, F.beat, F.s), a = LIGHTS[L.from], b = LIGHTS[L.to], k = L.k, still = reducedMotion(), t = F.into, one = [1, 1, 1];
    const lvl = (P, i) => { if (P.one && i) return 0; let v = P.lamps; if (P.pulse && !still) v *= 0.62 + 0.38 * Math.sin((t / P.pulse) * TAU + (P.two && i % 2 ? Math.PI : 0)); if (P.flicker && !still) v *= 0.9 + 0.1 * Math.sin(t * 6.1 + i) * Math.sin(t * 3.7 + i * 2); return v; };
    const tint = (P, i) => (P.two && i % 2 ? P.two : P.tint) || one;
    const out = { ...base, lamps: lamps.map((l, i) => ({ ...l, k: l.k * Math.max(0.0001, mix(lvl(a, i), lvl(b, i), k)), tint: tint(a, i).map((x, j) => x * (1 - k) + tint(b, i)[j] * k) })), day: base.day * mix(a.day, b.day, k) };
    const sky = (P) => P.sky || base.sky;
    out.sky = sky(a).map((x, j) => mix(x, sky(b)[j], k));
    const lampK = mix(a.lamps, b.lamps, k), dayK = mix(a.day, b.day, k);
    out.amb = [0, 1, 2].map((j) => Math.min(1.2, 0.1 + 0.5 * lampK * mix((a.tint || one)[j], (b.tint || one)[j], k) + 0.5 * dayK * base.day * out.sky[j]));
    return out;
  }

  // One frame's moving things into the renderer. `recs` are figurePeople's, one for one with `list`.
  function draw(F, list, recs, lit) {
    props.n = 0; glass.n = 0;
    const glows = [];
    let M = movers.get(F.st.set);
    if (!M || M.of !== F.set) { M = { of: F.set, m: createMovers(F.set) }; movers.set(F.st.set, M); }
    M.m.draw(props, glass, { open: (id) => openAt(F.st, F.beat, id, F.s), broken: (id) => brokenAt(F.st, F.beat, id, F.s), cars: carsAt(F.st, F.beat, F.s, F.set), t: F.into + F.i * 7, still: reducedMotion() }, glows);
    // a torch lights where it points
    const lit2 = list.map((b) => (b.gadget ? { ...b, onLamp: (p, d) => glows.push({ p: [p[0] + d[0] * 1.6, p[1] + d[1] * 1.6, p[2] + d[2] * 1.6], c: [1.5, 1.45, 1.25], r: 4.2 }) } : b));
    heldProps(props, lit2, recs);
    muzzles = {};
    list.forEach((b, n) => { const m = b.holds?.R ? muzzleOf(recs[n]) : null; if (m) muzzles[b.role] = [m.o[0], m.o[2], m.o[1]]; });
    const recsFx = effects(F, glows);
    R.setProps(props); R.setPropsGlass(glass);
    R.setStageFx(createStageFx, recsFx, { amb: lit?.amb || [1, 1, 1], gain: phone ? 0.6 : 1 });
    R.setGlows(glows.sort((a, b) => Math.max(...b.c) * b.r - Math.max(...a.c) * a.r).slice(0, 8));
  }
  function clear() { R.setProps({ data: new Float32Array(0), n: 0 }); R.setPropsGlass(null); R.setStageFx(createStageFx, null); R.setGlows([]); }

  // ── Sound: what the clock has just passed ──
  // (the Studio's page has the engine and no catalog, so the bank's own cue is the fallback)
  const cueOf = (id) => globalThis.SFXCatalog?.get?.(id) || ACTION_SFX.find((d) => d.id === id) || null;
  const say = (id, gain) => { const E = globalThis.AudioEngine, def = cueOf(id); if (E && def) E.playSfx(def, gain, { tv: true }); };
  function hear(F) {
    const b = burstsFor(F.i);
    // joined part way, what's gone is gone; run on into from the beat before, a slow frame mustn't cost it its first sounds
    if (played.i !== F.i) played = { i: F.i, s: F.s > (F.i === played.i + 1 ? 1.2 : 0.4) ? F.s : -0.001 };
    if (F.s > played.s) for (const x of b.sounds) if (x.at > played.s && x.at <= F.s) (sound || say)(x.id, x.gain);
    played.s = F.s;
    const want = new Set(bedsAt(F.st, F.beat, F.s));
    for (const c of Object.values(carsAt(F.st, F.beat, F.s, F.set))) if (VEHICLES[c.kind]?.bed) want.add(VEHICLES[c.kind].bed);
    for (const id of want) if (!beds.has(id)) { const E = globalThis.AudioEngine, def = cueOf(id); if (E && def) { E.loopSound(def, { tv: true, whole: true, gain: 1 }); beds.add(id); } }
    for (const id of beds) if (!want.has(id)) { globalThis.AudioEngine?.stopLoop(id); beds.delete(id); }
  }
  function stopBeds() { for (const id of beds) globalThis.AudioEngine?.stopLoop(id); beds.clear(); played = { i: -1, s: -1 }; }

  return {
    load, frame, bodies, draw, clear, light, shake, hear, stopBeds, setIdOf, stateOf,
    // the next set the picture goes to after beat i, and how many seconds off it is
    // every figure somebody has in it, one for each pair of shoes, so they can all be built before it starts
    figuresOf: (r, who) => [...new Set(['', ...A.seq.beats.flatMap((b) => cuesOf(b)).filter((c) => c.k === 'wear' && c.who === r).map((c) => c.what)])].map((w) => shod(who, w)),
    nextSet(i, at) { const now = setIdOf(i); for (const x of A.tl) if (x.i > i && setIdOf(x.i) !== now) return { id: setIdOf(x.i), i: x.i, in: x.t0 - at }; return null; },
    refresh(sets) { if (A) { A.sets = sets; A.bursts.clear(); movers.clear(); } },
    dispose() { stopBeds(); },
  };
}
