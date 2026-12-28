// Falling and the parachute (client/shared/skydive.js), held to the real numbers.
//
//   node scripts/flight/skydive-smoke.mjs            the checks
//   node scripts/flight/skydive-smoke.mjs --table    and what each thing works out at
//
// Nothing here sets a terminal velocity, a glide or a flare: they come out of the drag and lift figures at the top of
// skydive.js, and this is where a change to one of those shows up. The ranges are the published ones: about 54 m/s belly
// down and 76 to 90 head down (USPA), 7 to 13 m/s forward and 3 to 5 down under a big ram-air canopy with your hands up,
// and an opening from terminal in 60 to 130 m for an emergency canopy (Knacke's filling distance).
import { DIVE, LAND, AAD, newDive, pull, advance, stepDive, landing, openingRoom, aadDue, speedCeil } from '../../client/shared/skydive.js';
import { skyZ, skyPace, skyM } from '../../client/shared/skydive-world.js';
import { heightToZ, m2t, MPH_MS } from '../../client/shared/world-scale.js';

const table = process.argv.includes('--table');
let fails = 0, n = 0;
const check = (name, ok, got) => { n++; if (!ok) { fails++; console.log(`  FAIL ${name}: ${got}`); } else if (table) console.log(`  ok   ${name}: ${got}`); };
const f = (v, d = 1) => Number(v).toFixed(d);
const along = (s) => Math.hypot(s.vx, s.vy);
const hold = (s, inp, secs, wind = null) => { for (let i = 0; i < secs * 20 && s.phase !== 'down'; i++) advance(s, inp, 0.05, wind); return s; };

// ── the body ──
const fall = (inp) => { const s = newDive({ z: 900, chute: false }); hold(s, inp, 14); return s; };
const belly = fall(null), wide = fall({ fwd: -1 }), track = fall({ fwd: 1 }), head = fall({ dive: 1 });
check('belly down, 50 to 58 m/s', -belly.vz > 50 && -belly.vz < 58, f(-belly.vz));
check('spread wide is slower than that', -wide.vz < -belly.vz - 2, f(-wide.vz));
check('head down, 74 to 92 m/s', -head.vz > 74 && -head.vz < 92, f(-head.vz));
check('tracking covers ground, 20 to 36 m/s along', along(track) > 20 && along(track) < 36, f(along(track)));
check('falling straight down goes nowhere', along(belly) < 0.5, f(along(belly), 2));
{ const s = newDive({ z: 900, vx: 80, yaw: Math.PI / 2 }); hold(s, null, 1); check('you leave with the aircraft\'s speed', s.vx > 45, f(s.vx)); hold(s, null, 9); /* sideways speed goes at about g over terminal, 0.18 a second: e^-1.8 of it left at 10 s */ check('...and the air takes it off you, under a quarter left in 10 s', Math.abs(s.vx) < 20, f(s.vx)); }
{ const s = newDive({ z: 900 }); hold(s, null, 12, [8, 0]); check('the wind carries you', s.vx > 7 && s.x > 40, `${f(s.vx)} m/s`); }

// ── the opening ──
const open = (o) => { const s = newDive({ z: 2000, ...o }); pull(s); let t = 0; while (s.phase !== 'canopy' && t < 20) { stepDive(s, null, 1 / 120); t += 1 / 120; } return { s, t }; };
const term = open({ vz: -54 }), slow = open({}), fast = open({ vx: 200 });
const room = openingRoom(newDive({ vz: -54 })), roomSlow = openingRoom(newDive({}));
check('from terminal it opens in 60 to 130 m', room > 60 && room < 130, f(room));
check('off a hovering craft it takes longer', slow.t > term.t + 0.8, `${f(slow.t)} s against ${f(term.t)} s`);
check('...but less height', roomSlow < room, f(roomSlow));
check('the shock at terminal is hard and survivable, 4 to 12 g', term.s.peakG > 4 && term.s.peakG < 12, f(term.s.peakG));
check('out of something fast the pack waits for you to slow down', fast.s.peakG < 16, `${f(fast.s.peakG)} g`);
check('with no pack nothing opens', pull(newDive({ chute: false })) === false, 'no');

// ── the wing ──
const wing = () => { const s = newDive({ z: 900, vz: -54 }); pull(s); hold(s, null, 12); return s; };
const trim = wing(), risers = hold(wing(), { fwd: 1 }, 10), turn = hold(wing(), { turn: 1 }, 6);
check('hands up, 7 to 13 m/s along', along(trim) > 7 && along(trim) < 13, f(along(trim)));
check('...and 3 to 5 m/s down', -trim.vz > 3 && -trim.vz < 5, f(-trim.vz));
check('front risers are faster and steeper', along(risers) > along(trim) && -risers.vz > -trim.vz, `${f(along(risers))} along, ${f(-risers.vz)} down`);
check('a full toggle turn costs height', -turn.vz > -trim.vz * 1.4, f(-turn.vz));
{ const a = wing(), b = wing(); a.yaw = b.yaw = 0; a.vx = b.vx = 0; a.vy = b.vy = -along(trim); hold(a, { turn: 1 }, 0.8); hold(b, { turn: -1 }, 0.8); check('right is right and left is left', a.yaw > 0.1 && b.yaw < -0.1, `${f(a.yaw, 2)}, ${f(b.yaw, 2)}`); }
{ const s = wing(); hold(s, { flare: 1 }, 5); check('brakes held too long stall it', s.stalled && -s.vz > 6, f(-s.vz)); hold(s, null, 5); check('...and letting go flies it again', !s.stalled && -s.vz < 5, f(-s.vz)); }

// ── the ground ──
const land = (at, o = {}) => { const s = wing(); s.z = 60; let k = 0; while (s.phase !== 'down' && k++ < 9000) advance(s, { flare: s.z < at ? 1 : 0, ...o }, 1 / 60); return { ...landing(s.vz, along(s)), down: -s.vz }; };
const none = land(0), good = land(1.8), high = land(12);
check('no flare: you roll it, unhurt', none.grade === 'roll' && none.frac === 0, `${f(none.down)} down, ${none.grade}`);
check('a good flare: on your feet', good.down < 2.2 && good.frac === 0 && /stand|run/.test(good.grade), `${f(good.down)} down, ${good.grade}`);
check('flared too high, it drops you', high.down > good.down * 2 && high.frac > 0, `${f(high.down)} down, ${high.grade}`);
check('into the ground at terminal is death', landing(-54, 0).grade === 'dead', landing(-54, 0).grade);
check('and so is water at terminal', landing(-54, 0, true).grade === 'dead', landing(-54, 0, true).grade);
check('water takes a fall the street would not', landing(-18, 0).grade === 'dead' && landing(-18, 0, true).grade !== 'dead', landing(-18, 0, true).grade);
check('nothing hurts under the soft speed', landing(-(LAND.soft - 0.1), 0).frac === 0, LAND.soft);

// ── out of something moving, off its door sill (plugins/flight/skydive.js jumpOut) ──
const sill = (mph, water = false) => { const s = newDive({ z: 1, vy: -mph * MPH_MS, vz: 0.3, chute: false }); let k = 0; while (s.phase !== 'down' && k++ < 2000) advance(s, null, 1 / 60); return landing(s.vz, along(s), water); };
const say = (l) => `${l.grade}, ${f(l.frac * 100, 0)}% of you`;
check('out at walking pace costs nothing', sill(5).frac === 0, say(sill(5)));
check('at 30 mph you roll and get up', sill(30).grade === 'roll' && sill(30).frac < 0.06, say(sill(30)));
check('at 60 it breaks your leg', sill(60).grade === 'broken' && sill(60).frac < 0.5, say(sill(60)));
check('at 120 it kills you', sill(120).grade === 'dead', say(sill(120)));
check('and faster is never softer', [5, 10, 20, 30, 40, 50, 60, 80, 100, 120, 160].every((m, i, a) => !i || sill(m).frac >= sill(a[i - 1]).frac), 'yes');
check('water at 60 hurts less than the road', sill(60, true).frac < sill(60).frac / 2, say(sill(60, true)));

// ── the pack firing itself ──
{ const s = newDive({ z: 900 }); let k = 0; while (s.phase !== 'down' && k++ < 60000) { if (aadDue(s)) pull(s); advance(s, null, 1 / 60); }
  const L = landing(s.vz, along(s)); check('left alone, the pack opens itself and you live', L.frac < 0.1, `${f(-s.vz)} down, ${L.grade}`); check('...low enough to be a last resort', AAD.z < 160, AAD.z); }

// ── what the server and the page both lean on ──
{ const a = newDive({ z: 700, vx: 30, yaw: 1 }), b = newDive({ z: 700, vx: 30, yaw: 1 }); for (let i = 0; i < 400; i++) { if (i === 120) { pull(a); pull(b); } const inp = { turn: Math.sin(i / 9), fwd: Math.cos(i / 14) }; advance(a, inp, 0.05); advance(b, inp, 0.05); }
  check('the same hands fall the same way', a.x === b.x && a.y === b.y && a.z === b.z, 'same'); }
{ const c = speedCeil('canopy'), g = speedCeil('fall'); check('the server\'s ceilings are over anything real', -head.vz < g[0] && -turn.vz < c[0] && along(risers) < c[1], `${f(g[0])}, ${f(c[0])}, ${f(c[1])}`); }
{ let bad = 0; for (let i = 0; i < 300; i++) { const s = newDive({ z: 200 + i * 4, vx: (i * 37) % 300 - 150, vy: (i * 53) % 300 - 150, vz: (i % 60) - 40, yaw: i }); for (let k = 0; k < 500 && s.phase !== 'down'; k++) { if (k === i % 90) pull(s); advance(s, { turn: ((k * i) % 3) - 1, fwd: ((k + i) % 3) - 1, flare: (k + i) % 5 === 0 ? 1 : 0, dive: (k + i) % 7 === 0 ? 1 : 0 }, 0.05, [(i % 30) - 15, 10]); } if (![s.x, s.y, s.z, s.vx, s.vy, s.vz, s.yaw, s.swing, s.side].every(Number.isFinite)) bad++; }
  check('nothing you can do with the controls breaks it', bad === 0, `${bad} of 300`); }

// ── on the map ──
{ let up = true, was = -1; for (let m = 0; m < 5000; m += 0.7) { const z = skyZ(m); if (!(z > was)) up = false; was = z; } check('higher is always drawn higher', up, 'yes'); }
check('the last few metres are true size', Math.abs(skyZ(5) / m2t(5) - 1) < 0.01, f(skyZ(5) / m2t(5), 3));
check('up high you are where the aircraft is', Math.abs(skyZ(300) - heightToZ(300, 0)) < 0.02, f(Math.abs(skyZ(300) - heightToZ(300, 0)), 3));
check('a height read back is the height', [2, 14, 40, 300, 2500].every((m) => Math.abs(skyM(skyZ(m)) - m) < 0.01 * m), 'yes');
{ let worst = 1; for (const m of [3, 10, 60, 200, 800]) { const seen = skyPace(m) * 2.9 / (skyZ(m + 0.5) - skyZ(m - 0.5)), k = Math.abs(seen / 2.9 - 1); worst = Math.max(worst, 1 + k); } check('the glide you see is the glide you fly', worst < 1.06, f(worst, 3)); }

if (table) console.log(`\n  DIVE: ${DIVE.area} m^2 canopy, ${DIVE.mass} kg under it`);
if (fails) { console.log(`skydive-smoke: ${fails} of ${n} failed`); process.exit(1); }
console.log(`skydive-smoke: ${n} checks passed`);
