// live-movers: birds, hounds, K9s, drones and starling flocks move on every frame the street's worker draws, not only as
// a build lands (client/game/js/panels/gl/live-movers.js; docs/proposals/glass-120.md "Moving between hands").
//
// Each mover here has a path that's known at every moment. Builds sample it 8 times a second, each arriving late, as the
// street's builds do with the eye still, and it's drawn at 60: what's drawn has to follow the path, with no frame that
// stands still or goes backwards and none that jumps.
import { createLiveMovers, cloudAt, aheadFor } from '../../client/game/js/panels/gl/live-movers.js';
import { courseTable } from '../../client/game/js/panels/murmur.js';
import { CLIPS, flapHzFor } from '../../client/shared/bird-moves.js';

const fails = [];
let n = 0;
const check = (name, ok, why = '') => { n++; if (!ok) fails.push(name + (why ? ' (' + why + ')' : '')); };
const wrap = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

// Builds every GAP ms, each landing LATE after it began, drawn every 16 ms; `rec(t)` is the record a build at t makes.
function run(rec, { list = 'insts', gap = 125, late = 100, from = 2000, to = 6000, wc = () => [900, 900], ahead = 300 } = {}) {
  const M = createLiveMovers(), hands = [], out = [];
  for (let t = 0; t < to; t += gap) hands.push({ at: t, lands: t + late, r: structuredClone(rec(t)), wc: wc(t) });
  for (const h of hands) { h.r.x -= h.wc[0]; h.r.y -= h.wc[1]; }
  let cur = null, i = 0;
  for (let now = late; now < to; now += 16) {
    let fresh = false;
    while (i < hands.length && hands[i].lands <= now) { cur = hands[i++]; fresh = true; }
    M.step({ insts: list === 'insts' ? [cur.r] : [], beasts: list === 'beasts' ? [cur.r] : [], fresh, at: cur.at, now, wc: cur.wc, ahead });
    if (now >= from) out.push({ now, fresh, x: cur.r.x + cur.wc[0], y: cur.r.y + cur.wc[1], z: cur.r.z, h: cur.r.heading ?? cur.r.hd, r: structuredClone(cur.r) });
  }
  return out;
}
const steps = (o) => o.slice(1).map((p, i) => Math.hypot(p.x - o[i].x, p.y - o[i].y));

// ── a gull on its circuit, 12 m/s round a 20 m circle ──
const TILE = 18, V = 12 / TILE / 1000, RAD = 20 / TILE, W = V / RAD, HZ = flapHzFor('gull');
const gull = (t) => ({ inst: 1, kind: 'bird', sp: 'gull', id: 'gull:1,2:0', hz: HZ, state: 'air', beat: Math.floor(((t * HZ / 1000) % 1) * 16),
  x: 905 + Math.cos(W * t) * RAD, y: 905 + Math.sin(W * t) * RAD, z: 0.5 + 0.0001 * t, heading: wrap(W * t + Math.PI / 2),
  hd: { a: { clip: 'fly', u: t * HZ / 1000 }, b: { clip: 'glide', u: t / (CLIPS.glide.s * 1000) }, w: 0.2, pitch: 0, roll: 0.3 } });
{
  const o = run(gull), s = steps(o), want = V * 16;
  const off = Math.max(...o.map((p) => Math.hypot(p.x - gull(p.now).x, p.y - gull(p.now).y))) * TILE;
  check('a flying bird moves on every frame', Math.min(...s) > want * 0.5, (Math.min(...s) / want).toFixed(2));
  check('and never jumps', Math.max(...s) < want * 1.5, (Math.max(...s) / want).toFixed(2));
  check('and stays on its path', off < 0.5, off.toFixed(2) + ' m off');
  check('and faces the way it flies', o.every((p) => Math.abs(wrap(p.h - gull(p.now).heading)) < 0.1));
  const beat = o.slice(1).map((p, i) => p.r.hd.a.u - o[i].r.hd.a.u);
  check('its wings beat at their own rate', beat.every((d) => Math.abs(d - HZ * 0.016) < 1e-6), Math.min(...beat).toFixed(4) + '..' + Math.max(...beat).toFixed(4));
  const row = o.map((p) => { const d = ((p.r.beat - Math.floor(((p.now * HZ / 1000) % 1) * 16)) % 16 + 16) % 16; return Math.min(d, 16 - d); });
  check('and so do the plain bird\'s', Math.max(...row) <= 1, String(Math.max(...row)));
}
// placed late in its build, by a different amount each time: its own time says when
{
  let k = 0; const at = [];
  const o = run((t) => { const d = (k++ * 37) % 90; at.push(d); return { ...gull(t + d), at: t + d }; }, { gap: 160, late: 150 }), s = steps(o);
  check('a bird placed late in a build keeps its pace', Math.min(...s) > V * 16 * 0.5 && Math.max(...s) < V * 16 * 1.5, (Math.min(...s) / V / 16).toFixed(2) + '..' + (Math.max(...s) / V / 16).toFixed(2));
}
// slow builds and a moving map window
{
  const s = steps(run(gull, { gap: 260, late: 230 }));
  check('a bird keeps flying through slow builds', Math.min(...s) > V * 16 * 0.4 && Math.max(...s) < V * 16 * 1.8, (Math.min(...s) / V / 16).toFixed(2) + '..' + (Math.max(...s) / V / 16).toFixed(2));
  const r = steps(run(gull, { wc: (t) => (t < 4000 ? [900, 900] : [910, 895]) }));
  check('a recentre doesn\'t move it', Math.max(...r) < V * 16 * 1.5, (Math.max(...r) / V / 16).toFixed(2));
}
// one that's put somewhere else is there at once, and a hand that never comes doesn't fly it off
{
  const o = run((t) => ({ ...gull(t), x: t < 4000 ? 905 : 912, y: 905 })), i = o.findIndex((p) => p.x > 905.01);
  check('a bird put somewhere else isn\'t smeared', o[i].x > 911.99, String(o[i].x));
  const M = createLiveMovers(), a = gull(0), b = gull(100), S = { beasts: [], wc: [0, 0], ahead: 300 };
  M.step({ ...S, insts: [a], fresh: true, at: 0, now: 50 }); M.step({ ...S, insts: [b], fresh: true, at: 100, now: 150 });
  M.step({ ...S, insts: [b], fresh: false, at: 100, now: 400 }); const x = b.x; M.step({ ...S, insts: [b], fresh: false, at: 100, now: 9000 });
  check('a hand that never comes holds it', Math.abs(b.x - x) < 0.01, String(b.x - x));
}
// ── a K9 and a drone on a beat ──
{
  const dog = (t) => ({ beast: 1, tp: 'k9', who: 'foe7', x: 905 + 0.0001 * t, y: 905, z: 0, hd: 0, p: { roll: Math.sin(t / 300) }, bones: Float32Array.from({ length: 32 }, (_, i) => Math.sin(t / 200 + i)) });
  const o = run(dog, { list: 'beasts' }), s = steps(o);
  check('a K9 moves on every frame', Math.min(...s) > 0.0016 * 0.9 && Math.max(...s) < 0.0016 * 1.1, Math.min(...s).toFixed(5) + '..' + Math.max(...s).toFixed(5));
  const b = o.slice(1).map((p, i) => Math.abs(p.r.bones[0] - o[i].r.bones[0]));
  check('and its legs move between builds without a jump', Math.max(...b) < 0.13 && b.filter((d) => d > 1e-4).length > b.length * 0.85, Math.max(...b).toFixed(3) + ', ' + b.filter((d) => d > 1e-4).length + ' of ' + b.length);
}
// ── a starling flock's record ──
{
  const at = (t) => [905 + 0.0004 * t, 905, 0.6], rec = { key: 's', now: 1000, cx: at(1000)[0], cy: 905, cz: 0.6, course: courseTable(at, 1000), flapHz: 13, beatBase: 0, beatAdv: 0.2, glideHz: 1.4, glide: [0, 0.28], wave: { mode: 1, t: 2 },
    hold: { landLeft: 0.05, millA: [6.2, 1], millV: 0.00022, bob: [0, 1], feed: { t: 3 }, fright: { since: 1 }, perch: { wob: 0, wobV: 0.0004 } } };
  const c = cloudAt(rec, 100, 16);
  check('a flock\'s clock goes on', c.now === 1100 && Math.abs(c.cx - at(1100)[0]) < 1e-6 && Math.abs(c.wave.t - 2.1) < 1e-9, [c.now, c.cx].join());
  check('and its wingbeat, by the frame', Math.abs(c.beatBase - 0.3) < 1e-9 && Math.abs(c.beatAdv - 13 * 0.016) < 1e-9, c.beatBase + ' ' + c.beatAdv);
  check('and where it feeds or perches', c.hold.landLeft === 0 && Math.abs(c.hold.feed.t - 3.1) < 1e-9 && Math.abs(c.hold.fright.since - 1.1) < 1e-9 && c.hold.perch.wob > 0 && c.hold.millA[0] > 6.2);
  check('the build\'s own record is left alone', rec.now === 1000 && rec.hold.feed.t === 3 && rec.wave.t === 2);
}
check('slower builds are carried further, to a limit', aheadFor(300, 100) === 300 && aheadFor(300, 250) === 500 && aheadFor(300, 5000) === 800);

if (fails.length) { console.error('live-movers: ' + fails.length + ' of ' + n + ' failed\n  ' + fails.join('\n  ')); process.exit(1); }
console.log('live-movers: ' + n + ' checks passed');
