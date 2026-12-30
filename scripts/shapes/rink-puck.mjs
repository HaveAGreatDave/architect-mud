// Cluster Puck's puck is a puck, and the director only advises it (docs/systems-broadcast.md, "The shot").
//
// 1. THE PHYSICS ALONE (rink/puck.js). It falls at g, it never gains speed off anything standing still, nothing at
//    slapshot speed goes through the iron, the twine or the glass, the only way into a net is its mouth, and one
//    set tumbling lies down flat.
// 2. THE PLAN IS THE PLAY (rink/shot.js). For every outcome the server can call, a shot is picked from the ones that
//    really end that way and struck in the live rink, with the goalie and everybody else moving. It has to end as
//    called, and the last resorts (a body it's let through, one turned back at the line, no shot found) are held to
//    almost never.
// 3. THE STICK STRIKES IT. The drawn blade is at the puck as it leaves, for every kind of shot, and his top hand
//    stays in front of him the whole way through.
//
// `--n 20` plays more of each; `--report` prints what each outcome came off.
import { __install } from './rink-dom-stub.mjs';

__install();
const R = '../../client/game/js/panels/rink/';
const { flyPuck, NETS, cage, SKATER_PARTS, setOf } = await import(R + 'puck.js');
const { createWorld } = await import(R + 'sim.js');
const { SHOTS, releaseAt, skaterRig } = await import(R + 'rig.js');
const { GOAL_X, MID_Y, NET_HALF, NET_H, RL, RW } = await import(R + 'geo.js');
const { rng } = await import(R + 'util.js');

const arg = (k, d) => { const i = process.argv.indexOf(k); return i < 0 ? d : Number(process.argv[i + 1]); };
const N = arg('--n', 16), REPORT = process.argv.includes('--report'), DT = 1 / 120;
let passes = 0; const fails = [];
const check = (name, ok, detail = '') => { if (ok) passes++; else fails.push(`${name}${detail ? ` (${detail})` : ''}`); };
const speed = (p) => Math.hypot(p.vx, p.vy, p.vz);
const puck = (x, y, z, vx, vy, vz) => ({ x, y, z, vx, vy, vz, spin: 0, tilt: 0, tum: 0, ax: 0, inNet: null, drag: 0 });

// ── 1. the physics alone ──────────────────────────────────────────────────────
{
  const p = puck(100, 42, 12, 0, 0, 0);
  let t = 0; while (p.z > 0.01 && t < 3) { flyPuck(p, DT, {}); t += DT; }
  check('a dropped puck falls at g', Math.abs(t - Math.sqrt(24 / 32)) < 0.03, `${t.toFixed(3)} s from 12 ft`);
  const q = puck(60, 42, 3, 140, 0, 0);
  for (let i = 0; i < 20; i++) flyPuck(q, DT, {});
  check('a hard shot loses a little to the air', speed(q) < 139 && speed(q) > 120, `${speed(q).toFixed(0)} ft/s after a sixth of a second`);
  const s = puck(40, 42, 0, 60, 0, 0);
  for (let i = 0; i < 60; i++) flyPuck(s, DT, {});
  check('a puck sent down the ice keeps going', s.vx > 45 && s.vx < 60 && s.z === 0, `${s.vx.toFixed(0)} ft/s half a second on`);
  const c = puck(100, 42, 0, 5, 0, 0); c.tum = 40;
  for (let i = 0; i < 240; i++) flyPuck(c, DT, {});
  check('one that lands on its edge lies down flat', Math.abs(Math.sin(c.tilt)) < 0.01, `tilt ${c.tilt.toFixed(2)}`);

  // from all over, at everything: the iron, the twine from behind and the side, the glass and the boards
  const r = rng(4242), gained = [], through = [], out = [], cls = {};
  for (let i = 0; i < 1400; i++) {
    const n = NETS[i & 1], a = r() * Math.PI * 2, d = 5 + r() * 30, v = 40 + r() * 110;
    const x = Math.max(4, Math.min(RL - 4, n.gx + Math.cos(a) * d)), y = Math.max(4, Math.min(RW - 4, MID_Y + Math.sin(a) * d));
    if (Math.abs(x - n.gx) < 5 && Math.abs(y - MID_Y) < 5) continue;
    const ax = n.gx + (r() - 0.3) * 2 * n.dir - x, ay = MID_Y + (r() - 0.5) * 9 - y, l = Math.hypot(ax, ay), z = r() * 3, T = l / v;
    const p2 = puck(x, y, z, ax / l * v, ay / l * v, (r() * 5 - z) / T + 16 * T), dice = rng(i + 1);
    let hit = 0, was = speed(p2), mouth = null, inWas = null, lx = p2.x;
    const E = { open: true, dice, hit: (h) => { hit++; cls[h.cls] = (cls[h.cls] || 0) + 1; } };
    for (let j = 0; j < 150; j++) {
      const z0 = p2.z; hit = 0; lx = p2.x; const ly = p2.y; flyPuck(p2, DT, E);
      // (falling, it's allowed what gravity gave it)
      const now = speed(p2), most = Math.sqrt(was * was + 64 * Math.max(0, z0 - p2.z) + 0.01) + 0.35;
      if (now > most) gained.push(`${was.toFixed(0)} to ${now.toFixed(0)} ft/s${hit ? ' off something' : ''}`);
      was = now;
      if (p2.inNet && !inWas) {
        const m = NETS.find((k) => k.side === p2.inNet);
        mouth = (lx - m.gx) * m.dir;
        if (mouth > 0.35 || Math.abs(ly - MID_Y) > NET_HALF + 0.8 || p2.z > NET_H + 0.2) through.push(`into ${p2.inNet} from ${mouth.toFixed(1)} ft past the line, ${(ly - MID_Y).toFixed(1)} across, ${p2.z.toFixed(1)} up`);
      }
      inWas = p2.inNet;
      if (p2.x < -0.5 || p2.x > RL + 0.5 || p2.y < -0.5 || p2.y > RW + 0.5 || !Number.isFinite(p2.x + p2.y + p2.z)) { out.push(`${p2.x.toFixed(1)},${p2.y.toFixed(1)}`); break; }
    }
  }
  // set down softly all over the outside of a net: it ends up on the ice, never hung on the twine
  const hung = [];
  for (let i = 0; i < 260; i++) {
    const n = NETS[i & 1], p2 = puck(n.gx + n.dir * (0.1 + r() * 4), MID_Y + (r() - 0.5) * 8, 3.2 + r() * 2.4, (r() - 0.5) * 6, (r() - 0.5) * 6, 0);
    const at = `${((p2.x - n.gx) * n.dir).toFixed(1)}, ${(p2.y - MID_Y).toFixed(1)}`; let up = 0;
    if (cage((p2.x - n.gx) * n.dir, Math.abs(p2.y - MID_Y), p2.z) < 0.2) continue;
    for (let j = 0; j < 600; j++) { flyPuck(p2, DT, { open: false }); if (p2.z > 0.02) up = j; }
    if (up > 420) hung.push(`${at}: still ${p2.z.toFixed(1)} ft up`);
  }
  check('one set down on a net comes down off it', hung.length === 0, `${hung.length}: ${hung.slice(0, 4).join('; ')}`);
  check('it never gains speed off anything standing still', gained.length === 0, `${gained.length}: ${gained.slice(0, 3).join('; ')}`);
  check('the only way into a net is the mouth of it', through.length === 0, `${through.length}: ${through.slice(0, 3).join('; ')}`);
  check('nothing leaves the rink', out.length === 0, `${out.length}: ${out.slice(0, 3).join('; ')}`);
  check('the iron, the twine, the boards and the glass were all hit', ['post', 'bar', 'mesh', 'net', 'boards', 'glass'].every((k) => cls[k] > 0), JSON.stringify(cls));
}

// A contact the plan didn't have is looked at from inside itself (shot.js `shotMeets` flies the ways
// it could go through this same step), and looking mustn't change it. (It did: a puck that should
// have come back off a shin carried on through it, and over the net.)
{
  const PN = 12, leg = (dx) => { const at = (x) => { const o = new Float64Array(SKATER_PARTS.length * PN); for (let i = 0; i < SKATER_PARTS.length; i++) o.set([x, 40, 0.5, x, 40, 2], i * PN); return o; }; return setOf({ kind: 'skater' }, SKATER_PARTS, at(100), at(100 + dx), 100, 40, 4); };
  let seen = null;
  const off = (look) => {
    const p = puck(97, 40.1, 1, 70, 0, 0);
    const meet = (s, D, q, come) => { if (look) { seen = { ...q }; come(seen, null); const c = puck(97, 40.1, 1, 70, 0, 0), o = { sets: [leg(0.2)] }; for (let i = 0; i < 20; i++) flyPuck(c, DT, o); } return true; };
    let hit = null;
    for (let i = 0; i < 12; i++) flyPuck(p, DT, { sets: [leg(-0.1)], meet, hit: () => { hit = hit || { ...p }; } });
    p.hit = hit;
    return p;
  };
  const a = off(false), b = off(true);
  check('looking ahead from a contact leaves it as it was', a.vx < 0 && Math.abs(a.vx - b.vx) < 1e-9 && Math.abs(a.vy - b.vy) < 1e-9, `${a.vx.toFixed(1)} ft/s, and ${b.vx.toFixed(1)} with a look`);
  check('what a look sees is the hit itself', ['x', 'y', 'z', 'vx', 'vy', 'vz'].every((k) => Math.abs(seen[k] - b.hit[k]) < 1e-9), `seen ${seen.vx.toFixed(1)}, ${seen.vy.toFixed(1)}; hit ${b.hit.vx.toFixed(1)}, ${b.hit.vy.toFixed(1)}`);
}

// ── 2. the plan is the play ───────────────────────────────────────────────────
const noop = () => {}, ice = new Proxy({}, { get: () => noop });
const W = createWorld(ice, 'rink-puck'); W.sfx = noop; W.emit = noop;
const g = W.goalie.h, sh = W.team.a[1], gx = GOAL_X[1], pk = W.puck;
function stage(sx, sy, v) {
  for (const s of ['a', 'h']) { for (const m of W.team[s]) m.active = true; W.goalie[s].active = true; }
  W.team.a.forEach((m, j) => { m.x = gx - 20 - j * 9; m.y = 10 + j * 12; });
  W.team.h.forEach((m, j) => { m.x = gx - 14 - j * 7; m.y = 16 + j * 13; });
  for (const m of [...W.team.a, ...W.team.h]) { m.vx = m.vy = 0; m.scripted = true; m.tx = m.x; m.ty = m.y; m.rag = null; m.act = null; m.shotVar = null; }
  sh.x = sx; sh.y = sy; sh.h = Math.atan2(MID_Y - sy, gx - sx); sh.vx = Math.cos(sh.h) * v; sh.vy = Math.sin(sh.h) * v;
  sh.tx = sx + Math.cos(sh.h) * 14; sh.ty = sy + Math.sin(sh.h) * 14; sh.maxV = v;
  for (const s of ['a', 'h']) Object.assign(W.goalie[s], { scripted: false, face: null, act: null, cues: null, reach: null, block: null, gloveW: 0, blockW: 0, gloveHold: false, actHold: false, soft: null });
  g.x = gx - 3; g.y = MID_Y; g.h = Math.PI;
  Object.assign(pk, { carrier: null, held: null, inNet: null, home: null, flight: null, target: null, x: sx + Math.cos(sh.h) * 3, y: sy + Math.sin(sh.h) * 3, z: 0, vx: 0, vy: 0, vz: 0, tilt: 0, tum: 0 });
  W.allowGoal = false; W.puckScripted = true; W.give(sh, true);
}
const KINDS = ['goal', 'save', 'glove', 'pad', 'post', 'wide', 'blocked', 'breakaway'], TYPES = ['slap', 'wrist', 'snap', 'backhand', 'onetimer'];
const r = rng(77), blades = {}, behind = [];
let shots = 0;
for (const kind of KINDS) {
  const bad = [], says = {};
  for (let i = 0; i < N; i++) {
    const type = kind === 'breakaway' ? (i & 1 ? 'wrist' : 'backhand') : TYPES[i % TYPES.length], heavy = type === 'slap' || type === 'onetimer';
    const dist = kind === 'breakaway' ? 11 + r() * 6 : heavy ? 32 + r() * 22 : 14 + r() * 24, ang = (r() - 0.5) * 1.4;
    stage(gx - Math.cos(ang) * dist, MID_Y + Math.sin(ang) * dist, 10);
    let bl = null;
    if (kind === 'blocked') { bl = W.team.h[2]; bl.x = sh.x + (gx - sh.x) * 0.4; bl.y = sh.y + (MID_Y - sh.y) * 0.4; bl.tx = bl.x; bl.ty = bl.y; bl.h = sh.h + Math.PI; }
    for (let j = 0; j < 24; j++) W.step(DT);
    if (pk.carrier !== sh) W.give(sh, true);
    W.act(sh, type, SHOTS[type].dur); W.shotStyle(sh, type, r);
    const plan = W.shotPlan({ kind, type, by: sh, def: 'h', seed: (5000 + i * 7717 + kind.length * 977777) >>> 0, blocker: bl, rebound: i % 3 === 0 });
    const L = Math.round(releaseAt(type) / DT);
    for (let j = 0; j < L; j++) {
      const left = (L - j) * DT; plan.think(1, { x: pk.x + sh.vx * left, y: pk.y + sh.vy * left, z: 0, t: W.t + left }); W.step(DT);
      // the top hand, against the way he's facing: never round behind his hips
      if (j % 4 === 0) { const J = skaterRig(sh, W.t), top = sh.hand === 'L' ? J[9] : J[6], f = (top[0] - J[0][0]) * Math.cos(sh.h) + (top[1] - J[0][1]) * Math.sin(sh.h); if (heavy && f < -0.5) behind.push(`${type} ${(j / L).toFixed(2)}: ${f.toFixed(1)} ft`); }
    }
    if (pk.carrier !== sh) W.give(sh, true);
    if (kind === 'goal') W.allowGoal = 'h';
    const evs = []; W.emit = (n, d) => { if (n === 'puckHit') evs.push({ cls: d.cls, who: d.who, caught: d.caught, t: W.t }); };
    let q = null, t0 = 0, from = null;
    W.schedule(0, () => { q = plan.pick(); from = [pk.x, pk.y]; t0 = W.t; if (q) W.shoot(sh, null, 0, type, q); });
    W.step(DT);
    { const J = skaterRig(sh, W.t), d = Math.min(...[19, 20].map((k) => Math.hypot(J[k][0] - from[0], J[k][1] - from[1]))); (blades[type] = blades[type] || []).push(d); }
    shots++;
    if (!q) { bad.push(`${type} from ${dist.toFixed(0)} ft: no shot found`); continue; }
    says[q.says || 'in'] = (says[q.says || 'in'] || 0) + 1;
    for (let j = 0; j < 200; j++) W.step(DT);
    W.emit = noop;
    const inn = evs.some((h) => h.cls === 'goal'), first = evs.find((h) => h.who || ['post', 'bar', 'goal'].includes(h.cls));
    const by = first && first.who, ok = kind === 'goal' ? inn : !inn && (kind === 'wide' ? !first || first.t - t0 > q.tt + 0.3
      : kind === 'post' ? !!first && /post|bar/.test(first.cls) : kind === 'blocked' ? !!by && by.kind === 'skater'
        
        // (off a shin on the way and into the goalie is still a save)
        : evs.some((h) => h.who === g) && (kind !== 'glove' || evs.some((h) => h.caught)));
    if (!ok) bad.push(`${type} from ${dist.toFixed(0)} ft, meant ${q.says}: ${first ? first.cls : 'nothing'}${inn ? ', in' : ''}`);
  }
  check(`a ${kind} ends as one`, bad.length === 0, `${bad.length} of ${N}: ${bad.slice(0, 4).join('; ')}`);
  if (REPORT) console.log(`  ${kind.padEnd(10)} ${JSON.stringify(says)}`);
}
// A goalie who's lost his stick is still a goalie, and he's handed one back with the rest of his gear.
{
  stage(gx - 24, MID_Y + 5, 10); g.stick = false;
  const plan = W.shotPlan({ kind: 'save', type: 'wrist', by: sh, def: 'h', seed: 9091, rebound: true }), q = plan.pick();
  let met = false; W.emit = (n, d) => { if (n === 'puckHit' && d.who === g) met = true; };
  if (q) W.shoot(sh, null, 0, 'wrist', q);
  for (let j = 0; j < 150; j++) W.step(DT);
  W.emit = noop; shots++;
  check('a goalie without his stick still makes the save', !!q && q.kind === 'save' && met, q ? `${q.kind}, ${met ? 'met' : 'never touched him'}` : 'no shot found');
  W.reequip(g);
  check('a goalie put back together has a stick', g.stick === true);
}
// A shot that meets somebody the plan didn't have comes off him the way that was picked for it.
{
  const meets = W.shotMeets, off = []; let want = null, met = 0;
  W.shotMeets = (F, who, D, come) => {
    const was = F.hop, ok = meets(F, who, D, come);
    want = null;
    if (ok && F.hop !== was && !(D.cls === 'glove' && F.plan.catches)) { want = { ...pk }; come(want, rng(F.hop)); }
    return ok;
  };
  for (let i = 0; i < 24; i++) {
    stage(gx - 34, MID_Y + (i % 5) - 2, 6);
    const q = W.shotPlan({ kind: i & 1 ? 'save' : 'wide', type: 'wrist', by: sh, def: 'h', seed: 7001 + i * 131 }).pick();
    if (!q) continue;
    W.emit = (n, d) => { if (n === 'puckHit' && want && d.who) { met++; if (['vx', 'vy', 'vz'].some((k) => Math.abs(want[k] - pk[k]) > 1e-9)) off.push(`${d.cls} ${want.vx.toFixed(0)},${want.vy.toFixed(0)} came off ${pk.vx.toFixed(0)},${pk.vy.toFixed(0)}`); want = null; } };
    // (a man steps into it as it leaves)
    const m = W.team.h[3], a = Math.atan2(q.v[1], q.v[0]);
    W.shoot(sh, null, 0, 'wrist', q);
    m.x = m.tx = pk.x + Math.cos(a) * 9; m.y = m.ty = pk.y + Math.sin(a) * 9; m.x0 = m.x; m.y0 = m.y; m.h = a + Math.PI; shots++;
    for (let j = 0; j < 90; j++) W.step(DT);
  }
  W.emit = noop; W.shotMeets = meets;
  check('a surprise on the way comes off him as it was picked to', met >= 4 && off.length === 0, `${off.length} of ${met}: ${off.slice(0, 3).join('; ')}`);
}
// (what the shots so far needed: the set piece below puts men out of place on purpose, further than
// a game does, and half of those can only go through him)
const ordinary = shots, A = { ...W.advice };
// A goal planned in off somebody, who isn't quite where he was going to be when it gets to him, still
// goes in: it's looked at from the hit it's really having, not the one it was picked for.
{
  const out = []; let met = 0;
  for (let i = 0; i < 120; i++) {
    stage(gx - 26, MID_Y + (i % 7) * 2 - 6, 8);
    const q = W.shotPlan({ kind: 'goal', type: 'snap', by: sh, def: 'h', seed: 3301 + i * 197 }).pick();
    if (!q || !q.contacts.some((c) => c.who)) continue;
    W.allowGoal = 'h'; met++; shots++;
    let inn = false; W.emit = (n) => { if (n === 'goalIn') inn = true; };
    W.shoot(sh, null, 0, 'snap', q);
    const who = q.contacts.find((c) => c.who).who, dy = i & 1 ? 0.3 : -0.3;
    who.y += dy; who.y0 = who.y; who.ty = who.y; who.x += 0.2; who.x0 = who.x; who.tx = who.x;
    for (let j = 0; j < 260 && !inn; j++) W.step(DT);
    if (!inn) out.push(`${i}`);
  }
  W.emit = noop;
  if (REPORT) console.log(`  off a man who's moved: ${met - out.length} of ${met} in`);
  check('a goal off a man who has shifted still goes in', met >= 8 && out.length === 0, `${out.length} of ${met}`);
}
// Dropped softly on a goalie's shoulders, or down behind him on the line, it doesn't stay up there.
{
  const up = [];
  for (let i = 0; i < 40; i++) {
    stage(gx - 40, MID_Y + 20, 0); sh.x = gx - 60; W.loose(0, 0, 0);
    g.x = gx - 1 - (i % 4) * 0.4; g.y = MID_Y; g.tx = g.x; g.ty = g.y; g.scripted = true;
    Object.assign(pk, { carrier: null, x: g.x + (i % 5) * 0.35 - 0.4, y: g.y + ((i % 7) - 3) * 0.3, z: 4 + (i % 3), vx: 0, vy: 0, vz: 0, from: null });
    for (let j = 0; j < 300; j++) { W.step(DT); }
    if (pk.z > 0.3 && !pk.held) up.push(`${i}: ${pk.z.toFixed(1)} ft up`);
  }
  check('a puck landed on the goalie comes down off him', up.length === 0, `${up.length} of 40: ${up.slice(0, 4).join('; ')}`);
}
check('a shot can nearly always be found', A.missed === 0, `${A.missed} of ${ordinary}`);
check('hardly anybody is passed through', A.ghosts <= ordinary * 0.06, `${A.ghosts} of ${ordinary}`);
check('nothing is turned back at the line', A.guards <= Math.max(1, ordinary * 0.012), `${A.guards} of ${ordinary}`);

// ── 3. the stick strikes it ───────────────────────────────────────────────────
for (const [type, d] of Object.entries(blades)) { const m = Math.max(...d); check(`the blade is at the puck as a ${type} leaves`, m < 1.7, `${m.toFixed(2)} ft off at the worst of ${d.length}`); }
check('his top hand stays in front of him through the wind-up', behind.length === 0, `${behind.length}: ${behind.slice(0, 4).join('; ')}`);

if (REPORT) console.log(' ', JSON.stringify(A), Object.entries(blades).map(([k, d]) => `${k} ${Math.max(...d).toFixed(2)}`).join(' '));
for (const f of fails) console.log('  FAIL', f);
console.log(`rink puck: ${passes}/${passes + fails.length} passed (${shots} shots)`);
process.exitCode = fails.length ? 1 : 0;
