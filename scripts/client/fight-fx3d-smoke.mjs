// fight-fx3d:smoke. What a blow throws into the street (client/game/js/panels/fight-fx3d.js,
// docs/proposals/fight-fx-3d.md): each weapon throws what the doc's table says, every record names a kind the GL layer
// knows, every record can be posted to the street's worker, the records drop out when their kind's life is over, and
// the camera's frame takes the window's centre off and leaves the record alone.
import { planBlow, familyOf, KINDS, fx3dPush, fx3dFrame, fx3dClear, fx3dSink } from '../../client/game/js/panels/fight-fx3d.js';
import { m2t } from '../../client/shared/world-scale.js';

let fails = 0;
const check = (ok, what) => { if (!ok) { fails++; console.log('  ✗ ' + what); } };
const eye = { x: 910, y: 905, z: m2t(1.6), yaw: 90 };
const foe = [910 + m2t(3), 905];
const kinds = (r) => r.map((x) => x.k);
const blow = (guard, o) => planBlow({ t: 1000, foe, top: 1.85, ground: 0, eye, guard, seed: 5, ...o });

check(familyOf(null) === 'fist' && familyOf('guardClub') === 'blunt' && familyOf('guardKnife') === 'blade'
  && familyOf('guardSword') === 'blade' && familyOf('guardPistol') === 'gun' && familyOf('guardRifle') === 'gun', 'familyOf reads every guard');

for (const guard of [null, 'guardClub', 'guardKnife', 'guardSword', 'guardPistol', 'guardRifle']) {
  for (const o of [{ hit: true }, { hit: true, crit: true }, { hit: true, killed: true }, { hit: false }, { hit: true, crit: true, calm: true }]) {
    const r = blow(guard, o), tag = `${guard} ${JSON.stringify(o)}`;
    for (const x of r) {
      check(!!KINDS[x.k], `${tag}: kind ${x.k} is in KINDS`);
      check(x.p.length === 3 && x.p.every(Number.isFinite) && x.d.every(Number.isFinite), `${tag}: ${x.k} has a finite place and direction`);
      check(Math.abs(Math.hypot(...x.d) - 1) < 1e-6, `${tag}: ${x.k}'s direction is a unit vector`);
    }
    try { structuredClone(r); } catch { check(false, `${tag}: the records can be posted`); }
    if (o.calm) check(!kinds(r).includes('ring') && !kinds(r).includes('muzzle'), `${tag}: reduced motion has no ring and no flame`);
  }
}

// the table in the doc
check(blow('guardPistol', { hit: true }).some((x) => x.k === 'flash') && blow('guardPistol', { hit: true }).some((x) => x.k === 'tracer'), 'a gun flashes and throws a tracer');
check(blow('guardPistol', { hit: true }).some((x) => x.k === 'blood'), 'a shot that hits draws blood');
check(blow('guardPistol', { hit: false }).some((x) => x.k === 'spark') && !blow('guardPistol', { hit: false }).some((x) => x.k === 'blood'), 'a shot that misses sparks off the ground and draws no blood');
check(blow('guardKnife', { hit: false }).length === 0 && blow(null, { hit: false }).length === 0, 'a melee miss throws nothing');
check(blow('guardKnife', { hit: true }).some((x) => x.k === 'blood') && !blow('guardKnife', { hit: true }).some((x) => x.k === 'impact'), 'a blade bleeds and has no smack');
check(blow(null, { hit: true }).some((x) => x.k === 'impact') && !blow(null, { hit: true }).some((x) => x.k === 'blood'), 'a plain punch smacks and draws no blood');
check(blow('guardKnife', { hit: true, crit: true }).some((x) => x.k === 'ring'), 'a critical rings');
check(blow('guardKnife', { hit: true, killed: true }).some((x) => x.k === 'dust' && x.t > 1000), 'a kill puffs dust as the body lands, after the blow');
const miss = blow('guardRifle', { hit: false }).find((x) => x.k === 'spark');
check(miss && Math.abs(miss.p[2]) < m2t(0.1) && miss.p[0] > foe[0], 'a missed shot lands on the ground beyond the one it missed');
const head = blow('guardKnife', { hit: true, part: 'head' }).find((x) => x.k === 'blood'), feet = blow('guardKnife', { hit: true, part: 'feet' }).find((x) => x.k === 'blood');
check(head.p[2] > feet.p[2] && Math.abs(head.p[2] / m2t(1) - 1.62) < 0.01, 'a blow lands at the height of the part called');

// in flight: the same array until one changes, and gone once its kind's life is over
fx3dClear();
check(fx3dFrame(0) === null, 'nothing in flight is null');
fx3dPush(blow('guardPistol', { hit: true, crit: true }));
const a = fx3dFrame(1050), b = fx3dFrame(1060);
check(a && a === b, 'the list is the same array until a record is added or drops out (the worker isn\'t posted it again)');
const longest = Math.max(...Object.values(KINDS).map((k) => k.life)) * 1000;
check(fx3dFrame(1000 + longest + 200) === null, 'every record has dropped out once the longest kind\'s life is over');

const s = fx3dSink([{ k: 'tracer', t: 0, p: [912, 906, 0.1], d: [1, 0, 0], to: [913, 907, 0.1] }], 910, 905);
check(s[0].p[0] === 2 && s[0].p[1] === 1 && s[0].to[0] === 3 && s[0].to[1] === 2 && s[0].p[2] === 0.1, 'the sink takes the window\'s centre off the place and the far end');
check(fx3dSink(null, 0, 0) === null && fx3dSink([], 0, 0) === null, 'no records, no sink');

if (fails) { console.log(`fight-fx3d:smoke: ${fails} failed`); process.exit(1); }
console.log('✓ fight-fx3d:smoke: every weapon throws what the doc says, and every record can be posted and drawn');
