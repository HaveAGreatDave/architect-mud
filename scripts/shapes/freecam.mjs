// Does the free camera leave every existing view EXACTLY where it was?
//
// `makeCam` grew a world-space offset (fx/fy) and an absolute eye height (ez) so a detached camera
// can sit somewhere the craft's own heading has no word for. Nine callers project through that
// function and not one of them has a pixel test, so the only thing making the change safe is that
// the new terms are arithmetic identities when unused — `x - 0`, not `x - epsilon`.
//
// That is a property worth asserting rather than believing. The general way to write the same
// feature is to resolve the camera to a world point and derive `back` back out of it, which drags
// in `sin²+cos²` — a value that is not exactly 1 in floating point — and moves every frame in the
// game by a hair that nobody would ever trace back to here.
//
// So: same inputs, with and without the new fields present, compared with Object.is.
import { farLine, groundBehind, makeCam, viewFocal } from '../../client/game/js/panels/windshield.js';

const HEADINGS = [0, 17, 45, 90, 128.5, 180, 233.75, 270, 359.9];
const BACKS = [0, 0.4, 1.6, 3.2];
const UPS = [-0.3, 0, 0.22, 1.1];
const PTS = [[0, 0, 0], [1, 0, 0.2], [-2.5, 3.75, -0.4], [0.03, -0.07, 1.9], [12, 12, 0]];
const FLS = [[0.5, 0, 0], [4, -1.25, 0.3], [0.06, 2, -0.1]];

let checks = 0, bad = 0;
const same = (a, b, what) => {
  checks++;
  if (!Object.is(a, b)) { bad++; if (bad <= 8) console.log(`  ✗ ${what}: ${a} !== ${b}`); }
};
// Same, but tolerating +0 vs -0 — see the ⚠ at its callsite.
const sameNum = (a, b, what) => {
  checks++;
  if (a !== b) { bad++; if (bad <= 8) console.log(`  ✗ ${what}: ${a} !== ${b}`); }
};

for (const heading of HEADINGS) {
  const v = { heading, height: 0.3, map: null };
  for (const back of BACKS) for (const up of UPS) {
    const base = makeCam(900, 240, 520, v, { back, up });
    // The same chase, written the way a free camera writes it — the fields present and zero.
    const withZero = makeCam(900, 240, 520, v, { back, up, fx: 0, fy: 0, ez: null });
    for (const [dx, dy, wz] of PTS) {
      const a = base.proj(dx, dy, wz), b = withZero.proj(dx, dy, wz);
      same(a.sx, b.sx, `proj.sx h=${heading} back=${back} up=${up}`);
      same(a.sy, b.sy, `proj.sy h=${heading} back=${back} up=${up}`);
      same(a.f, b.f, `proj.f h=${heading} back=${back} up=${up}`);
    }
    for (const [aa, s, wz] of FLS) {
      const a = base.projFL(aa, s, wz), b = withZero.projFL(aa, s, wz);
      same(a.sx, b.sx, `projFL.sx h=${heading} back=${back}`);
      same(a.sy, b.sy, `projFL.sy h=${heading} back=${back}`);
      same(a.f, b.f, `projFL.f h=${heading} back=${back}`);
    }
    same(base.EH, withZero.EH, `EH h=${heading} up=${up}`);
    // The eye position the depth sorts and backface culls now read instead of rebuilding it.
    same(base.ex, withZero.ex, `ex h=${heading} back=${back}`);
    same(base.ey, withZero.ey, `ey h=${heading} back=${back}`);
    // …and it must equal what those fourteen sites used to compute for themselves.
    // ⚠ Compared with === rather than Object.is, and that is the whole subtlety: adding the free
    // offset NORMALISES A SIGNED ZERO. At heading 0 sinh is 0, so the old expression produced -0
    // and `-0 + 0` is +0. Object.is separates those two and nothing else in JavaScript does —
    // `x - -0` and `x - +0` are both x. Asserting identity here would fail on a difference that
    // cannot reach a pixel, and the projections above (which DO use Object.is) already prove the
    // part that can.
    sameNum(base.ex, -back * Math.sin(heading * Math.PI / 180), `ex matches -back*sinh h=${heading}`);
    sameNum(base.ey, back * Math.cos(heading * Math.PI / 180), `ey matches back*cosh h=${heading}`);
  }
}

// …and it has to actually DO something, or an identity test passes on a feature that was never
// wired. A free offset down the heading is the one case the old vocabulary could also express, so
// the two must agree — near-equality here, deliberately, because they are different arithmetic.
let drift = 0, moved = 0;
for (const heading of HEADINGS) {
  const v = { heading, height: 0.3, map: null };
  const sinh = Math.sin(heading * Math.PI / 180), cosh = Math.cos(heading * Math.PI / 180);
  const B = 1.6;
  const viaBack = makeCam(900, 240, 520, v, { back: B, up: 0 });
  const viaFree = makeCam(900, 240, 520, v, { back: 0, up: 0, fx: -B * sinh, fy: B * cosh });
  for (const [dx, dy, wz] of PTS) {
    const a = viaBack.proj(dx, dy, wz), b = viaFree.proj(dx, dy, wz);
    drift = Math.max(drift, Math.abs(a.sx - b.sx), Math.abs(a.sy - b.sy));
  }
  // A LATERAL offset is the thing that was previously unsayable: it must move the picture.
  const side = makeCam(900, 240, 520, v, { back: B, up: 0, fx: cosh * 2, fy: sinh * 2 });
  const p0 = viaBack.proj(0, 0, 0), p1 = side.proj(0, 0, 0);
  if (Math.abs(p0.sx - p1.sx) > 1) moved++;
}

console.log(`  ${bad ? '✗' : '✓'} freecam — ${checks} projections bit-identical with the offset unused`);
console.log(`  ${drift < 1e-9 ? '✓' : '✗'} a free offset down the heading matches the old scalar (max drift ${drift.toExponential(2)})`);
console.log(`  ${moved === HEADINGS.length ? '✓' : '✗'} a lateral offset moves the camera (${moved}/${HEADINGS.length} headings)`);
if (bad || drift >= 1e-9 || moved !== HEADINGS.length) process.exit(1);

// ── The controller itself ───────────────────────────────────────────────────
// Pure logic, no DOM, so it is worth asserting rather than eyeballing in a cab.
import { createFreeCam, ORBIT_PIVOT_Z } from '../../client/game/js/panels/freecam.js';

let cbad = 0;
const ck = (ok, what) => { if (!ok) { cbad++; console.log(`  ✗ ${what}`); } };

const fc = createFreeCam();
// ⚠ THE ONE THAT MATTERS. Every key it owns is a driving control somewhere — W/S is the cab's
// throttle, A/D the wheel — so an INACTIVE camera must consume nothing at all. If this ever
// returns true while closed, pressing W in a truck moves a camera instead of opening the rack.
ck(fc.onKey('w', true) === false, 'a closed camera consumes no keys');
ck(fc.view() === null, 'a closed camera contributes no view');

fc.open({ yaw: 90, z: 1 });
ck(fc.active, 'it opens');
ck(fc.onKey('w', true) === true, 'an open camera takes its own keys');
ck(fc.onKey('n', true) === false, '…and leaves everything else alone');
// ⚠ AND THE POINTER KEY IS CLAIMED ONLY WHILE THE CAMERA IS OUT. Every seat binds most of the
// alphabet, so a key this file takes for good would silently shadow one of theirs — U is free
// today and the next letter picked might not be. This is what keeps that a non-event.
ck(createFreeCam().onKey('u', true) === false, 'a stowed camera does not claim the pointer key');
ck(fc.onKey('u', true) === true, '…and an open one takes it');
fc.onKey('u', false);

// Forward is (sin, −cos) in the frame makeCam reads — the same two expressions the projection is
// built from. At yaw 90 that is +x and no y, which is the cheapest possible statement of it.
// ⚠ Stepped in real frames rather than one big dt: `step` clamps dt to 0.1s so a hitched frame
// cannot teleport the camera across the map, which means a single step(1) moves a tenth of what
// the arithmetic suggests. Ten frames of it is the honest way to ask this question.
const before = { ...fc.view() };
for (let i = 0; i < 10; i++) fc.step(0.1);
const after = fc.view();
ck(after.x > before.x + 0.5 && Math.abs(after.y - before.y) < 1e-6, 'W at yaw 90 drives +x and only +x');

fc.onKey('w', false);
fc.onKey('arrowright', true);
const yaw0 = fc.view().yaw; fc.step(0.5);
ck(fc.view().yaw > yaw0, 'the look keys turn it');

// A stuck key is the failure that has no way out from inside the cab: the camera drifts and nothing
// the player presses stops it. Closing must drop the whole set.
fc.close(); fc.open({});
const p0 = { ...fc.view() }; fc.step(1);
ck(Math.abs(fc.view().x - p0.x) < 1e-9 && Math.abs(fc.view().yaw - p0.yaw) < 1e-9, 'reopening does not inherit held keys');

fc.onKey('r', true); fc.step(1);
ck(fc.view().z > p0.z, 'E/R lifts it');
fc.close();
ck(!fc.active && fc.view() === null, 'it closes');

console.log(`  ${cbad ? '✗' : '✓'} freecam controller — ${cbad} problem(s)`);
if (cbad) process.exit(1);

// ── THE SPEED LADDER ────────────────────────────────────────────────────────
// [ and ] multiply everything `step` MOVES, and the two things worth asserting are that they are on
// the same footing as every other key here — a stowed camera eats neither — and that the ladder is
// exactly its own inverse, which is the one property a geometric step can lose to floating point
// without anybody noticing until a camera will not come back to the speed it started at.
{
  const sp = createFreeCam();
  ck(sp.onKey(']', true) === false && sp.onKey('[', true) === false, 'a stowed camera does not eat the speed keys');
  sp.open({ yaw: 90, z: 0.5 });
  ck(sp.speed === 1, 'it opens on the middle rung');
  // ⚠ MEASURED AS DISTANCE, NOT AS THE FIELD. The field is the knob; what the player asked for is a
  // camera that moves further per second, and the two are only the same thing if `step` spends it.
  const run = (cam) => { const a = { ...cam.view() }; cam.onKey('w', true); for (let i = 0; i < 10; i++) cam.step(0.1); cam.onKey('w', false); return Math.hypot(cam.view().x - a.x, cam.view().y - a.y); };
  const d1 = run(sp);
  sp.onKey(']', true);
  ck(sp.speed > 1, ']' + ' moves up a rung');
  const d2 = run(sp);
  ck(d2 > d1 * 1.4, '…and the camera actually travels further for it');
  sp.onKey('[', true);
  ck(sp.speed === 1, '…and [ is exactly its inverse');
  // ⚠ REPEATS ARE A RAMP, not a press to be swallowed. POINTER_KEY guards against them because a
  // held M would hand the mouse back and take it again; a held ] is somebody asking to go faster.
  sp.onKey(']', true); sp.onKey(']', true); sp.onKey(']', true);
  ck(sp.speed > 3, 'holding ] ramps rather than latching');
  // ⚠ ASKED AS "DOES IT STOP", NOT AS "IS IT 5.0625". The harness knowing the ceiling would be a
  // second copy of the ladder, and the question the player has is whether it runs away — which this
  // asks without either file having to agree with the other about a number.
  for (let i = 0; i < 20; i++) sp.onKey(']', true);
  const top = sp.speed;
  sp.onKey(']', true);
  ck(sp.speed === top && top > 1, 'the ladder has a stop at the top');
  // ⚠ AND THE STOP IS ON A RUNG. A ceiling that is not a power of the step leaves the ladder off its
  // own rungs for ever after, which is the ⚠ the lens ladder carries for the same reason.
  sp.onKey('[', true);
  ck(Math.abs(sp.speed * 1.5 - top) < 1e-12, '…and stepping down from it lands back on a rung');
  for (let i = 0; i < 30; i++) sp.onKey('[', true);
  const bot = sp.speed;
  sp.onKey('[', true);
  ck(sp.speed === bot && bot < 1, '…and there is a stop at the bottom too');
  // ⚠ AND THE TWO STOPS ARE THE SAME DISTANCE OUT, which is what makes the middle rung a middle
  // rather than a place the ladder happens to start: an asymmetric pair reads as the crawl being
  // unreachable, and nothing else in the file would say so.
  ck(Math.abs(bot * top - 1) < 1e-12, '…and the two stops are symmetric about it');
  // Re-opening puts it back, which is what lets the ladder go without a readout — see the ⚠ on
  // SPEED_STEP. A camera inheriting last session's 5x would read as arriving with a stuck throttle.
  sp.close(); sp.open({ yaw: 90, z: 0.5 });
  ck(sp.speed === 1, 'and re-opening comes back to the middle rung');
}

// ── THE RIM, AT THE CAMERA'S OWN END ────────────────────────────────────────
// ⚠ ASKED WITHOUT A BINDER, AND THAT IS THE WHOLE POINT OF THE BLOCK. `bindFreeCamPointer` also
// clears the push on every edge, so with a surface attached the belt hides whether this end has
// braces: deleting the camera's own clear changes nothing any surface test can see. Found by
// mutation — the assertion that was meant to cover it sat in the surface block and could not fail.
{
  const rp = createFreeCam();
  ck(rp.setLookPush(1, 0) === false, 'a stowed camera refuses a rim push');
  rp.open({ yaw: 0, z: 0.5 });
  rp.setLookPush(1, 0);
  rp.step(0.1);
  ck(rp.view().yaw > 0, 'a rim push turns the camera through step');
  // ⚠ SATURATED HERE TOO, not only at the binder's end. The binder hands over a fraction it has
  // already bounded, and a second caller — a panel, a future gesture — would not know to.
  rp.setLookPush(50, -50);
  ck(rp.lookPush.x === 1 && rp.lookPush.y === -1, '…and a push harder than the rim is still one rim');
  // ⚠ EVERY WAY THE GESTURE CAN END HAS TO STOP IT. Each of these is a camera turning on its own
  // with nothing on screen doing it — the mouse's version of the stuck key above, and the reason
  // the push is a state rather than an event in the first place.
  rp.setLookPush(1, 0); rp.setMouseHeld(false);
  ck(rp.lookPush.x === 0, 'handing the mouse back stops it');
  rp.setMouseHeld(true); rp.setLookPush(1, 0); rp.releaseAll();
  ck(rp.lookPush.x === 0, 'a blur stops it');
  rp.setLookPush(1, 0); rp.close();
  ck(rp.lookPush.x === 0, 'stowing the camera stops it');
  rp.open({ yaw: 0, z: 0.5 });
  ck(rp.lookPush.x === 0, '…and re-opening does not inherit one');
}

// ── Mouse, roll and dolly ───────────────────────────────────────────────────
const fm = createFreeCam();
// Same rule as the keys, and for the same reason: a closed camera must not eat a mouse gesture, or
// the cockpit's yoke and the cab's own drags stop working the moment this file is imported.
ck(fm.look(10, 10) === false, 'a closed camera refuses the mouse');
ck(fm.orbit(10, 10) === false, '…and will not orbit');
ck(fm.setButton('up', true) === false, '…and takes no buttons');
ck(fm.dolly(-1) === false, '…and ignores the wheel');

fm.open({ yaw: 0, z: 1 });
const y0 = fm.view().yaw, mp0 = fm.view().pitch;
fm.look(60, 0);
ck(fm.view().yaw > y0, 'moving the mouse right turns it right');
fm.look(0, -60);
ck(fm.view().pitch > mp0, 'moving the mouse up looks up');
// ⚠ Yaw is normalised on the way in, which a `+=` alone would not do — a player who spins the same
// way for long enough under a pointer lock has no screen edge to stop them, so the number grows
// without bound and every `% 360` downstream is doing the work this should have done.
fm.open({ yaw: 350, z: 1 });
fm.look(200, 0);
ck(fm.view().yaw >= 0 && fm.view().yaw < 360, 'freelook keeps yaw inside one turn');

// ── THE BUTTONS ─────────────────────────────────────────────────────────────
// Left lifts, right drops — and they are spent through `step`, so they must move the camera by
// exactly what R and F move it by. Two controls, one integrator.
fm.open({ yaw: 0, z: 1 });
const bz0 = fm.view().z;
fm.setButton('up', true); for (let i = 0; i < 5; i++) fm.step(0.1);
const bz1 = fm.view().z;
ck(bz1 > bz0, 'the left button lifts it');
fm.setButton('up', false); fm.setButton('down', true); for (let i = 0; i < 5; i++) fm.step(0.1);
ck(Math.abs(fm.view().z - bz0) < 1e-9, 'the right button drops it back by exactly as much');
// Both at once is a standoff, not a race: the two adds cancel in `go` and nothing needs to rule on it.
fm.setButton('up', true); for (let i = 0; i < 5; i++) fm.step(0.1);
ck(Math.abs(fm.view().z - bz0) < 1e-9, 'both buttons together move it nowhere');
// ⚠ THE STUCK BUTTON. A pointer lock can go (Esc, a tab switch) with a button still down, and no
// pointerup ever arrives — so the camera climbs for ever with nothing the player can press to stop
// it. `releaseButtons` is the valve, and it must NOT also drop the keys: a lock change is not a
// blur, and W is very likely still genuinely held.
fm.setButton('down', false); fm.onKey('w', true);
fm.releaseButtons();
const sz0 = { ...fm.view() };
fm.step(0.1);
ck(Math.abs(fm.view().z - sz0.z) < 1e-9, 'releasing the buttons stops the climb');
ck(fm.view().y < sz0.y, '…and leaves a held key alone');
fm.onKey('w', false);
// Closing drops them too, or reopening inherits a button nobody is pressing.
fm.setButton('up', true); fm.close(); fm.open({ yaw: 0, z: 1 });
const cz0 = fm.view().z; fm.step(0.1);
ck(Math.abs(fm.view().z - cz0) < 1e-9, 'reopening does not inherit a held button');

// SHIFT+wheel dollies along the view axis — at yaw 0 that is −y, and it must be the SAME axis W
// drives along or the two controls disagree about "forward".
fm.open({ yaw: 0, z: 1 });
const d0 = { ...fm.view() };
fm.dolly(-1);
ck(fm.view().y < d0.y && Math.abs(fm.view().x - d0.x) < 1e-9, 'the wheel dollies down the view axis');

// ── THE LENS ────────────────────────────────────────────────────────────────
// The bare wheel is a zoom, and the whole of what makes it a different control from the dolly above
// is that it MOVES NOTHING. If it ever quietly walks the camera as well, the two are one control
// with a longer name and the shot you set up drifts every time you reframe it.
fm.open({ yaw: 0, z: 1 });
ck(fm.view().fov === 1, 'it opens at the seat\'s own lens');
const zp0 = { ...fm.view() };
fm.zoom(-1);
ck(fm.view().fov > 1, 'the wheel zooms in');
ck(fm.view().x === zp0.x && fm.view().y === zp0.y && fm.view().z === zp0.z
  && fm.view().yaw === zp0.yaw && fm.view().pitch === zp0.pitch, '…and does not move the camera doing it');
// ⚠ REVERSIBLE, which the chase camera's own 1.1/0.9 is not (that is 0.99 a round trip, so a player
// who reframes a dozen times has silently zoomed out). A notch each way is the lens you had.
fm.zoom(1);
ck(Math.abs(fm.view().fov - 1) < 1e-12, 'a notch out undoes a notch in');
// Bounded both ways. A camera spun to a 40x lens is looking at four texels, and one spun the other
// way has pulled the whole city into a vanishing point — neither is a shot, and neither should need
// a player to count clicks to escape from.
for (let i = 0; i < 80; i++) fm.zoom(-1);
const hi = fm.view().fov;
ck(hi > 1 && hi <= 4, `the zoom is bounded at the long end (${hi})`);
for (let i = 0; i < 160; i++) fm.zoom(1);
const lo = fm.view().fov;
ck(lo < 1 && lo >= 0.25, `…and at the wide end (${lo})`);
// And it comes back to the seat's own lens on reopening, exactly as roll does.
fm.close(); fm.open({ yaw: 0, z: 1 });
ck(fm.view().fov === 1, 'reopening does not inherit the zoom');
ck(createFreeCam().zoom(-1) === false, 'a closed camera ignores the wheel');
// AN EYEPIECE (setLens with a short end past 1): it never winds back to the naked eye, the wheel sends the lens
// somewhere and it slides there, and the same drag moves the picture as far at 40x as at 4x.
{
  const tb = createFreeCam();
  tb.open({ stand: true, x: 0, y: 0, z: 1, eye: 1, leash: 1e-4 });
  tb.setLens(43, 6, 4);
  ck(tb.tube && tb.view().fov === 6, 'an eyepiece opens at its own magnification');
  tb.zoom(-1);
  ck(tb.view().fov === 6, 'a notch asks the lens to move and does not jump it');
  tb.step(0.05);
  const part = tb.view().fov;
  for (let i = 0; i < 60; i++) tb.step(0.05);
  ck(part > 6 && part < tb.view().fov && tb.view().fov < 7.5, `it slides there (${part.toFixed(2)} on the way to ${tb.view().fov.toFixed(2)})`);
  const settle = (dir) => { for (let i = 0; i < 60; i++) tb.zoom(dir); for (let i = 0; i < 200; i++) tb.step(0.05); return tb.view().fov; };
  const swept = () => { const y = tb.view().yaw; tb.look(40, 0); return (((tb.view().yaw - y) % 360) + 540) % 360 - 180; };
  const out = settle(1), a = swept() * out, far = settle(-1), b = swept() * far;
  ck(out === 4 && far === 43, `and stops at its two ends (${out}, ${far})`);
  ck(Math.abs(a - b) < 1e-6 && a !== 0, 'a drag moves the picture the same at both ends');
  tb.setLens();
  ck(!tb.tube && tb.view().fov === 1, 'and a bare setLens gives the eye its own lens back');
}

// Roll is the rotation a chase camera cannot have: it pins the horizon level by definition.
fm.open({});
ck(fm.view().roll === 0, 'it opens level');
fm.onKey('x', true); for (let i = 0; i < 5; i++) fm.step(0.1);
ck(fm.view().roll > 0, 'X rolls it');
const r1 = fm.view().roll;
fm.onKey('x', false); fm.onKey('z', true); for (let i = 0; i < 10; i++) fm.step(0.1);
ck(fm.view().roll < r1, 'Z rolls it back the other way');
// ⚠ Reopening must level it. A camera that remembered a dutch angle from a previous session would
// have the player wondering why the horizon is bent with nothing on screen to explain it.
fm.close(); fm.open({});
ck(fm.view().roll === 0, 'reopening levels the horizon');

console.log(`  ${cbad ? '✗' : '✓'} freecam mouse + roll — ${cbad} problem(s) total`);
if (cbad) process.exit(1);

// ── THE ORBIT ───────────────────────────────────────────────────────────────
// A middle-drag swings the camera round the vehicle. What makes that an orbit rather than a strafe
// is that the subject STAYS CENTRED, so the invariant under test is the aim: after any swing, the
// yaw and pitch the camera reports must point at the thing it is going round.
const fo = createFreeCam();
// The camera's own forward axis, in the frame makeCam reads — the same two expressions the
// projection is built from, so "where it is looking" here cannot drift from where it looks there.
const aimError = (v) => {
  const yr = v.yaw * Math.PI / 180, cp = Math.cos(v.pitch);
  const fx = Math.sin(yr) * cp, fy = -Math.cos(yr) * cp, fz = Math.sin(v.pitch);
  const tx = -v.x, ty = -v.y, tz = ORBIT_PIVOT_Z - v.z;
  const L = Math.hypot(tx, ty, tz) || 1;
  return Math.abs(1 - (fx * tx + fy * ty + fz * tz) / L);   // 0 when it is dead on the subject
};
const radius = (v) => Math.hypot(v.x, v.y, v.z - ORBIT_PIVOT_Z);

// ⚠ THE ONE THAT MATTERS. All three panels seed the camera at x=0, y=0 — the vehicle's own tile —
// so the FIRST orbit of every session is a swing round a subject the camera is standing inside.
// Done naively that is a rotation with no radius: the arithmetic is degenerate, the picture does
// not move, and the control reads as broken on the only press anybody makes first.
fo.open({ yaw: 0, z: 0.5 });
fo.orbit(1, 0);
ck(radius(fo.view()) > 1, 'orbiting from the vehicle backs the camera off to a radius it can use');
ck(aimError(fo.view()) < 1e-9, '…and it comes out looking at the vehicle');

// The turntable proper: swing it a long way round and the subject is still in the middle of frame.
fo.open({ yaw: 0, z: 0.6, x: 0, y: 2 });
const r0 = radius(fo.view());
for (const [dx, dy] of [[120, 0], [0, -90], [-40, 30], [300, -200], [-500, 400]]) {
  fo.orbit(dx, dy);
  ck(aimError(fo.view()) < 1e-9, `the subject stays centred through a ${dx},${dy} swing`);
  ck(Math.abs(radius(fo.view()) - r0) < 1e-9, `…at the radius it started on (${dx},${dy})`);
  // ⚠ And the aim it hands back stays inside PITCH_LIM, which every other control in that file
  // promises and the renderer's own horizon solve clamps to. An orbit is derived rather than
  // accumulated, so it is the one control that could quietly hand out a steeper one.
  ck(Math.abs(fo.view().pitch) <= 1.35 + 1e-9, `…and inside PITCH_LIM (${dx},${dy})`);
}

// ⚠ AND THE SIGNS ARE THE CHASE CAMERA'S, not this file's own taste. A player reaching for the
// middle button has already learnt the gesture on the view they detached FROM, and a turntable that
// went the other way round would be a second instrument wearing the first one's clothes.
fo.open({ yaw: 0, z: 0.6, x: 0, y: 2 });
const o0 = { ...fo.view() };
fo.orbit(0, -80);
ck(fo.view().z > o0.z, 'dragging up cranes the camera up and over');
ck(fo.view().pitch < o0.pitch, '…which is to say it ends up looking further down');
fo.orbit(0, 80);
ck(Math.abs(fo.view().z - o0.z) < 1e-6 && Math.abs(fo.view().x - o0.x) < 1e-6,
  'and the swing is reversible — back the same distance is back to the same shot');

// ⚠ AND THE UPPER LIMIT HOLDS THE ORBIT WITHOUT YANKING A CAMERA THAT IS ALREADY PAST IT. R flies
// the eye straight up over the subject, which is further over than the swing may ever go — so a
// flat clamp would drop the shot to 66° on the first press, before the gesture moved it at all.
fo.open({ yaw: 0, z: 2.5 });
const hz0 = fo.view().z;
// Where a flat clamp at ORBIT_LIM would have put it: the drop the player would have seen.
const snapped = ORBIT_PIVOT_Z + (hz0 - ORBIT_PIVOT_Z) * Math.sin(1.15);
fo.orbit(40, 0);
ck(fo.view().z > snapped + 0.1, 'orbiting from overhead does not snap the camera down to the arc limit');
ck(hz0 - fo.view().z < 0.1, '…it gives up only the hair PITCH_LIM asks for');
// ⚠ AND IT DOES GIVE THAT HAIR UP. This is the one entry state from which the derived aim could
// exceed PITCH_LIM — the soft bound above deliberately lets the arc stay where it was found, so
// only the hard wall stops a straight-down pitch that `horizonY` would then clamp behind its back,
// leaving the horizon disagreeing with where the camera says it is.
ck(Math.abs(fo.view().pitch) <= 1.35 + 1e-9, '…and the aim stays inside PITCH_LIM even from there');
fo.orbit(0, 300);
ck(fo.view().z < hz0 - 0.5, '…and it still comes down when you ask it to');

// The ground is the lower bound, and it is solved at the radius rather than set as an angle: push
// the orbit all the way under and the eye stops at the floor the dolly and the keys stop at.
fo.open({ yaw: 0, z: 0.6, x: 0, y: 2 });
for (let i = 0; i < 20; i++) fo.orbit(0, 400);
ck(fo.view().z >= -0.6 - 1e-9, 'swinging under the subject never sinks the eye through the floor');
ck(aimError(fo.view()) < 1e-9, '…and it is still looking at it down there');

console.log(`  ${cbad ? '✗' : '✓'} freecam orbit — ${cbad} problem(s) total`);
if (cbad) process.exit(1);

// ── Turning in place ────────────────────────────────────────────────────────
// The control that was missing: A/D strafe, so the camera could be MOVED sideways and, without
// reaching for the arrows, never TURNED. Q/E now yaw — and must do it WITHOUT moving the camera,
// which is the whole difference between turning and strafing.
const ft = createFreeCam();
ft.open({ yaw: 0, z: 1 });
const t0 = { ...ft.view() };
ft.onKey('e', true); for (let i = 0; i < 5; i++) ft.step(0.1);
const t1 = ft.view();
ck(t1.yaw > t0.yaw, 'E turns right');
ck(Math.abs(t1.x - t0.x) < 1e-9 && Math.abs(t1.y - t0.y) < 1e-9 && Math.abs(t1.z - t0.z) < 1e-9,
  '…in place, without moving the camera an inch');
ft.onKey('e', false);
ft.onKey('q', true); for (let i = 0; i < 10; i++) ft.step(0.1);
// ⚠ Compared as a WRAPPED difference, not with `<`. Yaw is normalised into [0,360), so turning
// left past zero lands at 329 and reads as "greater than" the 31 it started from. A test that got
// this wrong would demand the code stop normalising, which is the wrong end to fix it at.
const dq = ((ft.view().yaw - t1.yaw + 540) % 360) - 180;
ck(dq < 0, 'Q turns left');
// R/F keep up-down on their own now that Q/E have been reassigned off it.
ft.onKey('q', false);
const u0 = ft.view().z;
ft.onKey('r', true); for (let i = 0; i < 5; i++) ft.step(0.1);
ck(ft.view().z > u0, 'R still lifts');
ft.onKey('r', false); ft.onKey('f', true); for (let i = 0; i < 10; i++) ft.step(0.1);
ck(ft.view().z < u0, 'F still drops');

console.log(`  ${cbad ? '✗' : '✓'} freecam turn-in-place — ${cbad} problem(s) total`);
if (cbad) process.exit(1);

// ── FOLLOWING A SUBJECT ─────────────────────────────────────────────────────
// freelook's H: the camera flies in on a bird and stays with it. What matters is that the subject
// stays dead centre whatever turns the camera or moves the bird, that the distance is the one asked
// for, and that the keys which move the eye let go of it rather than being swallowed.
{
  const { TRACK_NEAR } = await import('../../client/game/js/panels/freecam.js');
  const DEGR = Math.PI / 180;
  // How far off the optical axis the subject is, in radians, and how far away.
  const offAxis = (cam, [x, y, z]) => {
    const v = cam.view(), dx = x - v.x, dy = y - v.y, dz = z - v.z, D = Math.hypot(dx, dy, dz);
    const cp = Math.cos(v.pitch), f = [Math.sin(v.yaw * DEGR) * cp, -Math.cos(v.yaw * DEGR) * cp, Math.sin(v.pitch)];
    return { ang: Math.acos(Math.min(1, (dx * f[0] + dy * f[1] + dz * f[2]) / D)), D };
  };
  const settle = (cam, s = 4, at = null) => { for (let i = 0; i < s * 10; i++) { if (at) cam.track(...at()); cam.step(0.1); } };

  ck(createFreeCam().track(1, 1, 1) === false, 'a closed camera follows nothing');
  const fk = createFreeCam();
  fk.open({ yaw: 0, z: 1 });
  ck(!fk.tracking, 'it opens following nothing');
  const bird = [3, 4, 1.5];
  ck(fk.track(...bird) === true && fk.tracking, 'track starts a follow');
  ck(offAxis(fk, bird).ang < 1e-9, '…and turns the lens onto the subject before it has moved');
  const f0 = fk.view().fov;
  settle(fk);
  let o = offAxis(fk, bird);
  ck(Math.abs(o.D - TRACK_NEAR) < 0.01 * TRACK_NEAR, `it flies in to ${TRACK_NEAR} tiles (got ${o.D.toFixed(3)})`);
  ck(o.ang < 1e-6, 'with the subject centred');
  ck(fk.view().fov > f0 * 1.5, `and zooms the lens on the way (${f0} → ${fk.view().fov.toFixed(2)})`);

  // A subject on the move: the eye keeps its distance and its aim every frame, not just once settled.
  let worst = 0, worstD = 0;
  for (let i = 0; i < 60; i++) {
    const a = i * 0.05, p = [3 + Math.cos(a) * 2, 4 + Math.sin(a) * 2, 1.5 + Math.sin(a * 3) * 0.4];
    fk.track(...p); fk.step(1 / 60);
    const q = offAxis(fk, p);
    worst = Math.max(worst, q.ang); worstD = Math.max(worstD, Math.abs(q.D - TRACK_NEAR));
  }
  ck(worst < 1e-6 && worstD < 0.01, `a moving subject stays centred and at distance (worst ${worst.toExponential(1)} rad, ${worstD.toFixed(4)} tiles)`);
  const last = [3 + Math.cos(59 * 0.05) * 2, 4 + Math.sin(59 * 0.05) * 2, 1.5 + Math.sin(59 * 0.15) * 0.4];

  // The mouse swings the eye ROUND the subject: it moves, and the subject stays put in the frame.
  const e0 = { ...fk.view() };
  fk.look(120, 0); fk.step(0.016);
  o = offAxis(fk, last);
  ck(Math.hypot(fk.view().x - e0.x, fk.view().y - e0.y) > 0.3 * TRACK_NEAR, 'the mouse moves the eye round the subject');
  ck(o.ang < 1e-6 && Math.abs(o.D - TRACK_NEAR) < 0.01, '…keeping it centred and at distance');
  fk.look(0, 40); fk.step(0.016);
  ck(fk.view().z > e0.z, 'looking down lifts the eye above it');
  const z1 = fk.view().z;
  fk.orbit(0, -40); fk.step(0.016);
  ck(fk.view().z > z1 && offAxis(fk, last).ang < 1e-6, 'a middle drag upward lifts it too, still centred');

  // Wheel and arrows: one notch is TRACK_STEP closer, eased.
  fk.dolly(-1); settle(fk, 4, () => last);
  const near = offAxis(fk, last).D;
  ck(near < TRACK_NEAR * 0.85 && near > TRACK_NEAR * 0.75, `a notch in brings it closer (${near.toFixed(3)})`);
  fk.dolly(1); settle(fk, 4, () => last);
  ck(Math.abs(offAxis(fk, last).D - TRACK_NEAR) < 0.01, 'and a notch out puts it back');

  // A second subject: the first frame is the shot you had, then it swings over rather than cutting.
  const before = { ...fk.view() };
  const other = [last[0] + 6, last[1] - 3, 2];
  fk.track(...other, true);
  ck(Math.hypot(fk.view().x - before.x, fk.view().y - before.y) < 1e-9, 'a new subject does not cut on the frame it is named');
  fk.step(0.1);
  const moved = Math.hypot(fk.view().x - before.x, fk.view().y - before.y);
  ck(moved > 0.05 && moved < 6, `it swings over (${moved.toFixed(2)} tiles in the first tenth of a second)`);
  settle(fk, 8, () => other);   // the swing is exponential: 4 s leaves ~1e-4 rad of it, 8 s nothing
  o = offAxis(fk, other);
  ck(o.ang < 1e-6 && Math.abs(o.D - TRACK_NEAR) < 0.01, `and settles on the new subject (${o.ang.toExponential(1)} rad, ${o.D.toFixed(4)})`);

  // The world window re-centring under the camera moves the subject's numbers with it.
  fk.rebase(-5, 2); const moved2 = [other[0] - 5, other[1] + 2, other[2]];
  fk.step(0.016);
  ck(offAxis(fk, moved2).ang < 1e-6, 'a rebase carries the subject with the eye');

  // The ground pushing the eye up tips the lens back onto the subject.
  fk.clampFloor(fk.view().z + 0.2);
  ck(offAxis(fk, moved2).ang < 1e-6, 'the floor clamp re-aims at the subject');

  // The wheel takes the lens off the fly-in's hands.
  const fresh = createFreeCam(); fresh.open({ yaw: 0, z: 1 }); fresh.track(0, 5, 1); fresh.step(0.1);
  fresh.zoom(1); const zf = fresh.view().fov; fresh.step(0.5);
  ck(fresh.view().fov === zf, 'a wheel notch stops the fly-in zoom');

  // W lets go where the camera is, and then flies it.
  const g0 = { ...fk.view() };
  ck(fk.onKey('w', true) === true && !fk.tracking, 'W lets go of the subject');
  ck(fk.view().x === g0.x && fk.view().y === g0.y, '…without moving the camera');
  for (let i = 0; i < 5; i++) fk.step(0.1);
  ck(Math.hypot(fk.view().x - g0.x, fk.view().y - g0.y) > 0.1, '…and then flies it');
  fk.onKey('w', false);
  // The arrows only turn: they are not a let-go key, so freelook can spend them on cycling.
  fk.track(0, 0, 1); fk.onKey('arrowleft', true);
  ck(fk.tracking, 'an arrow does not let go'); fk.onKey('arrowleft', false);
  // Standing up ends it, and a standing camera cannot start one.
  fk.setStand(true, { leash: 0 });
  ck(!fk.tracking && fk.track(1, 1, 1) === false, 'standing ends the follow and refuses a new one');
  fk.setStand(false);
  fk.track(1, 1, 1); fk.close(); fk.open({});
  ck(!fk.tracking, 'closing ends it');

  // ── AND IT KEEPS OUT OF THE BUILDINGS ──
  // A reach marched against a predicate, the way freelook marches the map. The subject sits on the
  // face of a wall (everything south of y = 3 is solid), and the camera starts on the wall's side,
  // so the straight line in from where it was is through the wall.
  const reachOf = (solid) => (x, y, z, ux, uy, uz, max) => {
    for (let d = 0.02; d <= max; d += 0.01) if (solid(x + ux * d, y + uy * d, z + uz * d)) return d - 0.01;
    return Infinity;
  };
  const wall = (x, y) => y < 2.98;
  const fw = createFreeCam();
  fw.setTrackReach(reachOf(wall));
  fw.open({ yaw: 0, z: 1 });          // at (0, 0): south of the wall, inside it as far as the subject is concerned
  const ledge = [0, 3, 1];
  fw.track(...ledge);
  let inside = 0;
  for (let i = 0; i < 80; i++) { fw.track(...ledge); fw.step(0.05); if (wall(fw.view().x, fw.view().y)) inside++; }
  o = offAxis(fw, ledge);
  // ⚠ "Out of the wall", not "past it": a bearing along the wall's face is clear, and the 30° search
  // can land on one, so y = 3 is a right answer here.
  ck(!wall(fw.view().x, fw.view().y), `the fly-in swings round out of the wall (eye at y ${fw.view().y.toFixed(2)})`);
  ck(o.ang < 1e-6 && Math.abs(o.D - TRACK_NEAR) < 0.01, `and settles there at the follow distance (${o.D.toFixed(3)})`);
  ck(inside < 40, `without spending the fly-in inside the wall (${inside} of 80 frames)`);

  // Something between the eye and the subject pulls the eye in at once, and when it goes the eye
  // eases back out rather than jumping.
  fw.setTrackReach(() => 0.1);
  fw.track(...ledge); fw.step(0.016);
  ck(Math.abs(offAxis(fw, ledge).D - 0.1) < 1e-6, 'an obstruction pulls the eye in to it on the same frame');
  fw.setTrackReach(null);
  fw.track(...ledge); fw.step(0.05);
  const out1 = offAxis(fw, ledge).D;
  ck(out1 > 0.1 && out1 < TRACK_NEAR - 0.01, `and it eases back out when the way is clear (${out1.toFixed(3)} after one frame)`);
  settle(fw, 4, () => ledge);
  ck(Math.abs(offAxis(fw, ledge).D - TRACK_NEAR) < 0.01, '…all the way out');

  // A bird that lands puts something across a line that was clear: the camera swings to a clear one
  // on its own, as long as nobody has turned it by hand.
  const fr = createFreeCam();
  fr.open({ yaw: 0, z: 1 });
  const roost = [0, 3, 1];
  fr.track(...roost); settle(fr, 4, () => roost);                       // nothing solid yet
  const sideBefore = fr.view().y;
  const landed = (x, y) => sideBefore < 3 ? y < 2.98 : y > 3.02;   // a wall on the side the eye is on
  ck(landed(fr.view().x, fr.view().y), '(the eye starts inside the new wall)');
  fr.setTrackReach(reachOf(landed));
  settle(fr, 6, () => roost);
  o = offAxis(fr, roost);
  ck(!landed(fr.view().x, fr.view().y), `a line that becomes blocked swings the camera out of the wall (eye at y ${fr.view().y.toFixed(2)})`);
  ck(o.ang < 1e-6 && Math.abs(o.D - TRACK_NEAR) < 0.01, `and it ends at the follow distance, centred (${o.D.toFixed(3)})`);
}
console.log(`  ${cbad ? '✗' : '✓'} freecam follow — ${cbad} problem(s) total`);
if (cbad) process.exit(1);

// ── STANDING UP ─────────────────────────────────────────────────────────────
// The same camera under three constraints — feet on something, an eye height that is handed in,
// and a leash. Every one of them is silent when it is wrong: a standing camera that quietly flies
// looks exactly like one that does not until somebody presses W with their head tipped back, and
// by then they are over the water with no way of getting back onto the deck.
//
// ⚠ AND THE FIRST CHECK IS THAT `stand: false` IS THE CAMERA THAT ALWAYS SHIPPED. Three seats fly
// this thing and none of them passes the flag, so the whole safety of the change is that the
// ordinary path is the expression it was — which is the same argument `makeCam`'s own fx/fy/ez
// identity above is written on.
{
  const fly = createFreeCam();
  fly.open({ yaw: 0, z: 1, pitch: 0.8 });
  fly.onKey('w', true); for (let i = 0; i < 10; i++) fly.step(0.1);
  ck(fly.view().z > 1.05, 'flying, W with the nose up still climbs');
  ck(fly.standing === false, '…and a camera nobody stood up is not standing');
  fly.close();

  const st1 = createFreeCam();
  st1.open({ stand: true, yaw: 0, x: 2, y: -3, z: 0.19, eye: 0.19, leash: 0.09, pitch: 0.8 });
  const s0 = { ...st1.view() };
  ck(s0.x === 2 && s0.y === -3 && s0.z === 0.19, 'it is put down exactly where it was told to stand');
  // ⚠ THE WHOLE OF "FPS CONTROLS". Flying, W carries the pitch and the camera takes off; standing,
  // you look up at the sky and walk forward.
  st1.onKey('w', true); for (let i = 0; i < 20; i++) st1.step(0.1);
  const s1 = st1.view();
  ck(s1.z === 0.19, 'standing, W with the head tipped back does not climb');
  ck(Math.hypot(s1.x - 2, s1.y + 3) > 0.02, '…it walks');
  // The leash. Twenty seconds of holding W is far past it from any starting point.
  ck(Math.hypot(s1.x - 2, s1.y + 3) <= 0.09 + 1e-9, '…and it cannot walk off the leash');
  st1.onKey('w', false);
  // Up and down are inert rather than guarded — `place` overwrites z, so R/F cost a clamp.
  st1.onKey('r', true); for (let i = 0; i < 10; i++) st1.step(0.1);
  ck(st1.view().z === 0.19, 'R does not lift a standing camera');
  st1.onKey('r', false);
  // Roll is a camera's move and not a head's; the orbit MOVES the eye, so it would walk the leash.
  st1.onKey('z', true); for (let i = 0; i < 10; i++) st1.step(0.1);
  ck(st1.view().roll === 0, 'standing, Z does not dutch the horizon');
  st1.onKey('z', false);
  ck(st1.orbit(40, 0) === false, 'standing, the turntable is refused');
  // ⚠ AND THE BUTTON IS REFUSED TOO, WHICH IS A DIFFERENT CLAIM. The pointer binder reads
  // `cam.orbiting` to decide whether a drag aims or swings, so a middle button that reached the set
  // would send every delta to an orbit that says no — and the mouse would stop LOOKING while it
  // was held, which is a dead camera rather than a refused gesture.
  ck(st1.setButton('orbit', true) === false && st1.orbiting === false, '…and never claims the button');
  // The mouse still looks, which is the half that must keep working.
  const y0 = st1.view().yaw;
  ck(st1.look(50, 0) === true && st1.view().yaw !== y0, 'the mouse still aims a standing camera');
  // The deck under it can move. That is what makes a ship's own swell reach the shot.
  ck(st1.setEye(0.24) === true && st1.view().z === 0.24, 'the ground under it can be raised');
  ck(fly.setEye(0.5) === false, '…and a flying camera owns its own height');
  // ⚠ AND THE LEASH ANCHOR FOLLOWS A RE-CENTRE. `rebase` moves the origin out from under the
  // camera; leave the anchor behind and the whole re-centre is spent dragging the shot to the edge
  // of a tether that is now somewhere else.
  const b0 = st1.view();
  st1.rebase(10, -10);
  const b1 = st1.view();
  ck(Math.abs(b1.x - (b0.x + 10)) < 1e-9 && Math.abs(b1.y - (b0.y - 10)) < 1e-9, 'a rebase carries a standing camera with the world');
  st1.onKey('a', true); for (let i = 0; i < 20; i++) st1.step(0.1);
  ck(Math.hypot(st1.view().x - 12, st1.view().y + 13) <= 0.09 + 1e-9, '…and the leash goes with it');
  st1.close();
}

console.log(`  ${cbad ? '✗' : '✓'} freecam standing — ${cbad} problem(s) total`);
if (cbad) process.exit(1);

// ── THE PITCH TERM ──────────────────────────────────────────────────────────
// GLASS grew an optical axis that can tilt. Two things have to be true about it, and the first is
// the one this file exists for.
//
// 1. AN UNPITCHED CAMERA IS BIT-IDENTICAL. cos 0 is exactly 1 and sin 0 exactly 0, so a single
//    pitched closure would reduce algebraically — but `f·1 + u·0` is not the same floating-point
//    expression as `f`, and every view in the game goes through this function. So the default is a
//    separate closure, and that is asserted with Object.is rather than believed.
//
// 2. PITCH ACTUALLY TILTS THE VIEW, in the direction the sign says, about the eye. A point level
//    with the eye and dead ahead sits on the horizon at pitch 0; tipping the view DOWN must move
//    it UP the screen, and a point directly below the camera must come into frame at all, which it
//    never could before.
let pbad = 0;
const pck = (ok, what) => { if (!ok) { pbad++; console.log(`  ✗ ${what}`); } };

for (const heading of HEADINGS) {
  // ⚠ AND AN AIRCRAFT'S OWN PITCH MUST NOT REACH THE CAMERA. `v.pitch` in this renderer is the
  // CRAFT'S ATTITUDE IN DEGREES — four readers divide it by 26 or multiply it by π/180 — and the
  // camera tilt is radians. For one afternoon `makeCam` read that field, so every degree of climb
  // tipped the view fifty-seven degrees: the city hung upside down and the runway swung round like
  // a billboard. The camera answers to `camPitch` and nothing else, and this is what says so.
  const flying = makeCam(900, 240, 520, { heading, height: 0.3, map: null, pitch: 12, bank: 4 });
  const level = makeCam(900, 240, 520, { heading, height: 0.3, map: null });
  for (const [x, y, z] of [[0, -6, 0], [2, -9, 1.2], [-3, -4, 0.4]]) {
    const a = flying.proj(x, y, z), b = level.proj(x, y, z);
    same(a.sx, b.sx, `an aircraft pitch of 12° must not move sx @${heading}`);
    same(a.sy, b.sy, `an aircraft pitch of 12° must not move sy @${heading}`);
  }

  const base = makeCam(900, 240, 520, { heading, height: 0.3, map: null });
  const zero = makeCam(900, 240, 520, { heading, height: 0.3, map: null, camPitch: 0 });
  for (const [dx, dy, wz] of PTS) {
    const a = base.proj(dx, dy, wz), b = zero.proj(dx, dy, wz);
    same(a.sx, b.sx, `pitch 0 proj.sx @${heading}`);
    same(a.sy, b.sy, `pitch 0 proj.sy @${heading}`);
    same(a.f, b.f, `pitch 0 proj.f @${heading}`);
  }
  for (const [aa, sd, wz] of FLS) {
    const a = base.projFL(aa, sd, wz), b = zero.projFL(aa, sd, wz);
    same(a.sx, b.sx, `pitch 0 projFL.sx @${heading}`);
    same(a.sy, b.sy, `pitch 0 projFL.sy @${heading}`);
  }
}

{
  const flat = makeCam(900, 240, 520, { heading: 0, height: 0, eyeH: 2, map: null });
  const down = makeCam(900, 240, 520, { heading: 0, height: 0, eyeH: 2, map: null, camPitch: 0.4 });
  const up = makeCam(900, 240, 520, { heading: 0, height: 0, eyeH: 2, map: null, camPitch: -0.4 });
  // Dead ahead, level with the eye: on the horizon when the view is level.
  const ahead = [0, -6, 2];
  pck(Math.abs(flat.proj(...ahead).sy - 240) < 1e-9, "level: a point at eye height sits on the horizon");
  pck(down.proj(...ahead).sy < 240, "pitch down moves the view forward UP the screen");
  pck(up.proj(...ahead).sy > 240, "pitch up moves it down");
  // Lateral is untouched by pitch for a point on the view axis — a tilt is not a yaw.
  pck(Math.abs(down.proj(...ahead).sx - flat.proj(...ahead).sx) < 1e-9, "…and does not slide it sideways");
  // THE THING THE OLD PROJECTION COULD NOT DO AT ALL: see the ground below the camera. At pitch 0
  // a point under the eye has f→0 and is clamped to the near plane; tipped down it has real depth.
  const below = [0, -0.4, 0];
  pck(down.proj(...below).f > flat.proj(...below).f, "looking down gives the ground under the camera real depth");
  // A plan view: straight down, and a square on the ground stays square about the centre.
  const plan = makeCam(900, 240, 520, { heading: 0, height: 0, eyeH: 6, map: null, camPitch: Math.PI / 2 });
  const n = plan.proj(0, -4, 0), fpt = plan.proj(0, -8, 0);
  pck(n.sy > fpt.sy, "straight down: nearer ground is lower on the screen");
  const l = plan.proj(-2, -6, 0), r = plan.proj(2, -6, 0);
  pck(Math.abs((l.sx + r.sx) / 2 - 450) < 1e-6, "…and the view is still centred on the axis");
}

console.log(`  ${pbad || bad ? "✗" : "✓"} pitch — unpitched cameras are bit-identical, and a pitched one tilts`);
if (pbad) process.exit(1);

// ── THE PANE'S SHAPE MUST NOT BE THE WORLD'S SHAPE ──────────────────────────
//
// `makeCam` takes the LATERAL focal length off the width — `FL = (W/2)/1.15` — and paintWindshield
// supplies the VERTICAL one separately. While that second number came off the height alone, the
// two scales were independent and the picture was stretched to whatever aspect the canvas happened
// to be. Nothing catches that: no throw, no gap, no missing surface — the city is simply the wrong
// shape, which is how a phone in the external view shipped at 4.6x the tuned stretch.
//
// The tuned pane is 1200x560. These hold `viewFocal` to it.
{
  let bad = 0;
  const ck = (c, m) => { if (!c) { console.error(`  ✗ aspect: ${m}`); bad++; } };
  // The lateral scale, as makeCam derives it — asked of the real camera rather than restated here,
  // so this cannot pass while the two halves disagree.
  const fl = (W) => makeCam(W, 100, 100, { heading: 0, map: null }).FL;
  const ratio = (W, H) => viewFocal(W, H) / fl(W);
  const REF = ratio(1200, 560);

  // 1. At the pane it was tuned in, the answer is the one that shipped — exactly, not nearly.
  ck(Object.is(viewFocal(1200, 560), 560 * 0.55), 'the reference pane is not bit-identical to H*0.55');
  // 2. EVERY pane shape holds the tuned ratio, wide ones included.
  //
  // ⚠ THIS USED TO SAY THE OPPOSITE FOR WIDE PANES — `viewFocal` kept `H * 0.55` above the reference
  // aspect, on the reasoning that the correction may only ever REMOVE stretch and never add it.
  // That was the safe way to land it and it left the bug standing on exactly the pane shape the
  // flight sim uses: a windscreen is wider than 1200x560 and gets wider on full screen, so the
  // vertical scale followed the height while the lateral one followed the width and the world was
  // stretched by however much wider the pane happened to be. Reported from the game as the aspect
  // changing between windowed and full screen.
  for (let W = 240; W <= 2400; W += 37) for (let H = 200; H <= 1600; H += 53) {
    ck(Math.abs(ratio(W, H) - REF) < 1e-12, `${W}x${H} does not hold the tuned ratio`);
  }
  // 3. And a SEAT cannot change the proportions either, whatever field of view it asks for.
  //
  // ⚠ `fovMul` MULTIPLIED THE LATERAL FOCAL LENGTH AND NOTHING ELSE, so the cab's interior-only
  // 1.22 made the world 22% wider through the windscreen than it is over the bonnet — a stretch
  // rather than a field of view. makeCam scales the vertical focal length by the same number now,
  // which is what makes the two axes a focal length instead of two independent scales.
  {
    const shape = (fovMul) => {
      const c = makeCam(1200, 235, viewFocal(1200, 560), { heading: 0, map: null, fovMul });
      return (1200 * (2 * c.FL / 1200)) / (560 * (2 * c.depth / 560));   // lateral px per unit ÷ vertical px per unit
    };
    const ext = shape(undefined);
    for (const mul of [1.22, 0.7, 1, 2.5]) {
      ck(Math.abs(shape(mul) - ext) < 1e-12, `fovMul ${mul} changes the world's proportions — a seat may change its field of view, not its shape`);
    }
  }
  console.log(`  ${bad ? '✗' : '✓'} aspect — the world keeps its tuned proportions on every pane shape and at every seat`);
  if (bad) process.exit(1);
}

// ── DOES THE GROUND AGREE WITH THE CAMERA ABOUT WHERE THE EYE IS? ───────────────────────────────
//
// The chase lift is spent as `up` rather than as an absolute height for one stated reason: four
// readers sum it independently, and expressing the answer as a lift lands all four on the same
// height by construction. windshield.js says so at the chase object, and names the one that would
// break if anybody handed over an absolute height instead — "the GROUND, which is how you get a
// floor rastered for a camera that is somewhere else."
//
// The detached camera is exactly that case. It has no lift to spend, so it passes `ez` with `up` at
// 0 — and `drawMode7Floor` read `up` and never `ez`, so the floor stayed at the vehicle's own seat
// however high the camera flew: 0.120 against a camera at 16.0, a factor of 133. On screen the
// ground compressed into a band under the horizon while the buildings standing on it projected far
// below the canvas — reported as "going up erases everything below you, increasingly".
//
// ⚠ THIS IS READ FROM `lastFloorState()`, NOT RECOMPUTED. The bug was a second copy of an
// expression drifting from the first, so a gate that writes the expression a THIRD time would pass
// against either of them. It asks the floor what it used.
{
  const ws = await import('../../client/game/js/panels/windshield.js');
  const { stubCanvas } = await import('./dom-stub.mjs');
  stubCanvas('__fcfloor', 640, 360);
  ws.installGLWorld(() => null);          // a hook that draws nothing still records the floor state
  const gl0 = ws.RENDER_TUNE.gl, gf0 = ws.RENDER_TUNE.glFloor;
  ws.RENDER_TUNE.gl = 1; ws.RENDER_TUNE.glFloor = 1;
  const R = 14, N = R * 2 + 1;
  const map = Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => (
    { kind: 'land', biome: (x + y) % 5 === 0 ? 'redrock' : 'parkland', flr: 0 })));
  const shot = (freeCam, extra = {}) => {
    ws.paintWindshield('__fcfloor', { cls: 'truck', phase: 'cruise', external: true, worldBlend: 1,
      height: 0, eyeH: 0.12, hour: 13, weather: 'clear', speed: 0, map, heading: 0,
      mapCenter: { x: 100, y: 100 }, mapOffset: { x: 0, y: 0 }, resFloor: 1,
      tune: { gl: 1, perfDS: 0 }, freeCam, ...extra });
    return ws.lastFloorState();
  };
  for (const z of [0.45, 1, 2, 4, 8, 16]) {
    const f = shot({ x: 0, y: 0, z, yaw: 0, pitch: 0, roll: 0 });
    ck(f && Math.abs(f.EH - z) < 1e-9,
      `a detached camera at z ${z} rasters its floor at EH ${f ? f.EH.toFixed(3) : '(no floor)'} — the ground is drawn for a camera that is somewhere else`);
  }
  for (const [x, y] of [[0, 0], [3, 0], [0, -5], [-4, 6], [11.5, -2.25]]) {
    const f = shot({ x, y, z: 2, yaw: 0, pitch: 0, roll: 0 });
    ck(f && Math.abs(f.ax - x) < 1e-9 && Math.abs(f.ay - y) < 1e-9,
      `a detached camera at (${x}, ${y}) samples its floor at (${f ? f.ax.toFixed(2) : '?'}, ${f ? f.ay.toFixed(2) : '?'}) — the ground is sampled where the vehicle is, not where the camera is`);
  }
  // ── AND DOES THE LENS REACH THE PICTURE? ──────────────────────────────────
  //
  // The wheel is a focal length, spent as `fovMul`. That number has FOUR readers — `makeCam`'s two
  // axes, the floor's own vertical scale, the horizon solve and the scatter scalar — and the floor
  // is the one that can be asked from outside, because it records the terms it rastered with.
  //
  // ⚠ IT IS THE READER THAT HAS ALREADY BEEN MISSED ONCE. `drawMode7Floor` takes the vertical scale
  // as a PARAMETER from a call site that runs before `makeCam`, so when the cab's own `fovMul`
  // arrived the floor went on rasterising from the unscaled focal while every building standing on
  // it was projected from the scaled one — see the ⚠ at the top of that function. A zoom is the
  // same number arriving by a different route, and would fail the same way: the city grows, the
  // ground does not, and on the GPU floor the road loses the depth test and disappears.
  {
    const f1 = shot({ x: 0, y: 0, z: 2, yaw: 0, pitch: 0, roll: 0, fov: 1 });
    for (const fov of [0.4, 0.75, 1.6, 3.2]) {
      const f = shot({ x: 0, y: 0, z: 2, yaw: 0, pitch: 0, roll: 0, fov });
      ck(f && Math.abs(f.depth - f1.depth * fov) < 1e-9,
        `a ${fov}x lens rasters its floor at depth ${f ? f.depth.toFixed(2) : '?'} rather than ${(f1.depth * fov).toFixed(2)} — the ground is drawn through a different lens from the buildings on it`);
    }
    // ⚠ AND NO LENS AT ALL IS THE SAME NUMBER AS A 1x ONE. Every seat in the game passes no `fov`,
    // so this is the identity the whole change rests on: `undefined` must land on `* 1`, not on
    // `* 0` (a floor that returns before rastering) or on NaN (a floor that rasters nothing and
    // says nothing about it).
    const f0 = shot({ x: 0, y: 0, z: 2, yaw: 0, pitch: 0, roll: 0 });
    ck(f0 && Object.is(f0.depth, f1.depth), 'a camera with no lens at all is not the same as a 1x one');
    // The horizon is the third reader, and it is the one with no second opinion to check it against:
    // through a longer lens the same tilt has to carry the sky/ground split further off the middle
    // of the frame, by exactly the factor the world it is projecting grew by.
    const hz = (fov) => shot({ x: 0, y: 0, z: 2, yaw: 0, pitch: 0.4, roll: 0, fov }).horizonY;
    const [h1, h2] = [hz(1), hz(2)];
    const mid = shot({ x: 0, y: 0, z: 2, yaw: 0, pitch: 0, roll: 0, fov: 1 }).horizonY;
    ck(Math.abs((h2 - mid) - 2 * (h1 - mid)) < 1e-6,
      `a 2x lens tilts its horizon to ${h2.toFixed(1)} rather than ${(mid + 2 * (h1 - mid)).toFixed(1)} — the horizon is drawn where a different lens would put it`);
  }
  // ⚠ AND THE IDENTITY, which is what makes the change safe under every seat that passes no
  // detached camera at all: with no `freeCam` the floor must read exactly the seat's own eye height.
  // An INTERIOR seat, deliberately: with `external` set and no detached camera the CHASE rig is
  // live, so a lift and a dolly are correctly in play and there is no bare identity to assert. Inside
  // a cab there is no chase at all, so the floor must read the seat's own eye height and nothing else.
  { const f = shot(null, { external: false });
    ck(f && Math.abs(f.EH - 0.12) < 1e-12, `an ordinary seat's floor moved: EH ${f ? f.EH : '(none)'} rather than its own eyeH 0.12`);
    ck(f && f.ax === 0 && f.ay === 0, 'an ordinary seat\'s floor sample centre moved off the map offset'); }
  ws.installGLWorld(null); ws.RENDER_TUNE.gl = gl0; ws.RENDER_TUNE.glFloor = gf0;
  console.log(`  ${cbad ? '✗' : '✓'} floor — the ground is rastered for the camera that is actually looking at it, at every height and offset`);
}
if (cbad) process.exit(1);


// ── THE SURFACE: WHICH BUTTON REACHES WHICH CONTROL ─────────────────────────
// Everything above tests the camera. This tests the WIRING, which is where a control scheme
// actually goes wrong — a button routed to the wrong verb, a menu popping up on the button that
// is supposed to drop the camera, a lock lost with a button still held. None of it needs a
// renderer or a GPU: it is event routing, and a fake surface can ask every question a real one can.
//
// ⚠ It runs LAST and puts the globals back, because `dom-stub` has already installed its own
// `document`/`window` for the sections above and this one needs a surface that can hold a lock.
{
  const realDoc = globalThis.document, realWin = globalThis.window;
  const target = () => {
    const l = {};
    return {
      _l: l,
      style: { cursor: 'grab' },
      addEventListener(t, fn) { (l[t] ||= []).push(fn); },
      removeEventListener(t, fn) { l[t] = (l[t] || []).filter((f) => f !== fn); },
      fire(t, ev) { for (const fn of (l[t] || []).slice()) fn(ev); return ev; },
      count() { return Object.values(l).reduce((n, a) => n + a.length, 0); },
    };
  };
  const ev = (o = {}) => ({
    button: 0, movementX: 0, movementY: 0, deltaY: 0, prevented: false, stopped: false,
    preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...o,
  });

  const doc = target(), win = target(), el = target();
  doc.pointerLockElement = null;
  // A real browser fires pointerlockchange on both edges, and the binder's release valve hangs off
  // it — so a fake that only flips the field would pass a test the browser would fail.
  el.requestPointerLock = () => { doc.pointerLockElement = el; doc.fire('pointerlockchange', ev()); };
  doc.exitPointerLock = () => { doc.pointerLockElement = null; doc.fire('pointerlockchange', ev()); };
  globalThis.document = doc; globalThis.window = win;

  let sbad = 0;
  // ⚠ Prints EVERY failure, not just the first. A first cut reported one line and a count, which is
  // exactly the wrong half to hide: the count says something is wrong and the lines say what, and
  // a control-scheme bug usually breaks three bindings at once because they share a code path.
  const sk = (ok, what) => { if (!ok) { sbad++; console.log(`  ✗ ${what}`); } };
  const { bindFreeCamPointer } = await import('../../client/game/js/panels/freecam.js');
  const fs = createFreeCam();
  const unbind = bindFreeCamPointer(el, fs);

  // ⚠ THE ONE THAT MATTERS, and it is the mouse's version of the closed-camera key rule above. The
  // cockpit's yoke is a left drag and the cab's steering is a left drag; if a stowed camera eats
  // either, the aircraft cannot be flown and the truck cannot be driven.
  sk(fs.active === false, 'it binds without opening anything');
  sk(el.fire('pointerdown', ev({ button: 0 })).prevented === false, 'a stowed camera does not eat a left click');
  sk(doc.pointerLockElement === null, '…and does not grab the pointer behind the panel’s back');
  sk(el.fire('contextmenu', ev()).prevented === false, '…and leaves the context menu alone');

  // Coming off the mount takes the pointer, because `O` is a keypress and carries the activation
  // the lock needs — a camera that made you click first would waste the gesture you just made.
  fs.open({ yaw: 0, z: 0.6, x: 0, y: 2 });
  sk(doc.pointerLockElement === el, 'opening the camera takes the pointer');
  // ⚠ AND HIDES THE CURSOR ITSELF. Under a granted lock the browser does this too, so this line
  // looks redundant — it is not: where the lock is REFUSED it is the only half of "the cursor is out
  // of the shot" still available, and that is the environment the game is most often looked at
  // through. It has to beat the cab's `.ws-wrap{cursor:grab}` rule, hence an inline style.
  sk(el.style.cursor === 'none', '…and hides the cursor');

  // Freelook: the mouse moves, the camera looks, and no button was involved in saying so.
  const ly0 = fs.view().yaw;
  const lm = win.fire('pointermove', ev({ movementX: 40 }));
  sk(fs.view().yaw > ly0, 'a bare mouse move looks around');
  sk(lm.prevented && lm.stopped, '…and is taken off the panel underneath');

  // MIDDLE ORBITS. The same movement event, read as a swing rather than an aim — which is the whole
  // of what the button changes, and the reason `orbiting` is asked here rather than guessed.
  const or0 = Math.hypot(fs.view().x, fs.view().y, fs.view().z - ORBIT_PIVOT_Z);
  el.fire('pointerdown', ev({ button: 1 }));
  sk(fs.orbiting === true, 'the middle button arms the orbit');
  win.fire('pointermove', ev({ movementX: 40 }));
  sk(Math.abs(Math.hypot(fs.view().x, fs.view().y, fs.view().z - ORBIT_PIVOT_Z) - or0) < 1e-9,
    '…and the move swings the camera instead of turning it on the spot');
  win.fire('pointerup', ev({ button: 1 }));
  sk(fs.orbiting === false, 'releasing it disarms the orbit');

  // LEFT LIFTS, RIGHT DROPS, and the right one must not also open a menu over the shot.
  const bz = fs.view().z;
  el.fire('pointerdown', ev({ button: 0 }));
  for (let i = 0; i < 5; i++) fs.step(0.1);
  sk(fs.view().z > bz, 'holding the left button lifts the camera');
  win.fire('pointerup', ev({ button: 0 }));
  el.fire('pointerdown', ev({ button: 2 }));
  for (let i = 0; i < 5; i++) fs.step(0.1);
  sk(fs.view().z < bz + 1e-9, 'holding the right button drops it');
  sk(el.fire('contextmenu', ev()).prevented === true, '…without the context menu opening on top of it');

  // ⚠ ESC HANDS THE MOUSE BACK WITHOUT STOWING THE CAMERA, and whatever was held at that moment
  // never gets a pointerup. Without the valve the camera falls for ever with nothing to press.
  doc.exitPointerLock();
  const ez0 = fs.view().z;
  for (let i = 0; i < 5; i++) fs.step(0.1);
  sk(Math.abs(fs.view().z - ez0) < 1e-9, 'losing the lock releases a held button');

  // ── A FINGER IS NOT A MOUSE ───────────────────────────────────────────────
  // A touch arrives as button 0, and before the touch layer that meant a finger held on the glass
  // lifted the camera. One finger looks, a thumb low on the left is a stick, two fingers pinch.
  {
    el.getBoundingClientRect = () => ({ left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300 });
    const t = (o) => ev({ pointerType: 'touch', button: 0, ...o });
    const tz = fs.view().z, ty = fs.view().yaw, tl = doc.pointerLockElement;
    el.fire('pointerdown', t({ pointerId: 11, clientX: 300, clientY: 100 }));
    for (let i = 0; i < 5; i++) fs.step(0.1);
    sk(Math.abs(fs.view().z - tz) < 1e-9, 'a finger held on the glass does not lift the camera');
    sk(doc.pointerLockElement === tl, '…and does not ask for the pointer lock');
    const tm = win.fire('pointermove', t({ pointerId: 11, clientX: 340, clientY: 100 }));
    sk(fs.view().yaw > ty, 'one finger dragged right looks right');
    sk(tm.prevented, '…and the page does not scroll under it');
    sk(fs.lookPush.x === 0 && fs.lookPush.y === 0, '…with no rim turn, wherever the finger is');
    // A second finger: the spread is the lens.
    const f0 = fs.view().fov;
    el.fire('pointerdown', t({ pointerId: 12, clientX: 300, clientY: 200 }));
    win.fire('pointermove', t({ pointerId: 12, clientX: 300, clientY: 260 }));
    sk(fs.view().fov > f0, 'two fingers spreading zoom the lens in');
    win.fire('pointerup', t({ pointerId: 12 }));
    win.fire('pointerup', t({ pointerId: 11 }));
    // The stick: lower left, pushed up is forward.
    const s0 = fs.view();
    el.fire('pointerdown', t({ pointerId: 13, clientX: 80, clientY: 220 }));
    win.fire('pointermove', t({ pointerId: 13, clientX: 80, clientY: 180 }));
    for (let i = 0; i < 5; i++) fs.step(0.1);
    const s1 = fs.view(), fwd = (s1.x - s0.x) * Math.sin(s0.yaw * Math.PI / 180) - (s1.y - s0.y) * Math.cos(s0.yaw * Math.PI / 180);
    sk(fwd > 0.1, 'a thumb pushed up on the lower left walks the camera forward');
    win.fire('pointerup', t({ pointerId: 13 }));
    const s2 = fs.view();
    fs.step(0.1);
    sk(fs.view().x === s2.x && fs.view().y === s2.y, '…and lifting the thumb stops it');
    // A finger left down across a stow must not walk the camera off when it next opens.
    el.fire('pointerdown', t({ pointerId: 14, clientX: 80, clientY: 220 }));
    win.fire('pointermove', t({ pointerId: 14, clientX: 80, clientY: 180 }));
    fs.close(); fs.open({ yaw: 0, z: 0.6, x: 0, y: 2 });
    const s3 = fs.view(); fs.step(0.1);
    sk(fs.view().x === s3.x && fs.view().y === s3.y, 'a stick held across a stow is dropped');
    delete el.getBoundingClientRect;
  }

  // ── THE WHEEL IS THE LENS, SHIFT ON IT IS THE DOLLY ───────────────────────
  // Two verbs on one control, which is exactly the wiring that goes wrong quietly: both of them
  // change the picture, so a modifier routed to the wrong one looks like the camera working.
  const wf0 = fs.view().fov, wp0 = { ...fs.view() };
  const wv = el.fire('wheel', ev({ deltaY: -120 }));
  sk(fs.view().fov > wf0, 'the bare wheel zooms in');
  sk(fs.view().x === wp0.x && fs.view().y === wp0.y && fs.view().z === wp0.z, '…and moves the camera nowhere');
  sk(wv.prevented && wv.stopped, '…and is taken off the panel underneath');
  el.fire('wheel', ev({ deltaY: 120 }));
  sk(Math.abs(fs.view().fov - wf0) < 1e-12, 'a notch back out is the lens it started at');
  const wy0 = fs.view().y;
  el.fire('wheel', ev({ deltaY: -120, shiftKey: true }));
  sk(fs.view().y < wy0, 'SHIFT+wheel dollies instead');
  sk(Math.abs(fs.view().fov - wf0) < 1e-12, '…and leaves the lens alone');
  // ⚠ AND ON THE AXIS CHROME ACTUALLY DELIVERS IT ON. A shifted vertical wheel arrives as
  // HORIZONTAL scroll in Chrome and Edge: `deltaY` is 0 and the notch is in `deltaX`. Read off
  // deltaY alone, the modifier is a no-op on the commonest desktop browser and the wheel just
  // zooms — which is indistinguishable, from the outside, from nobody having wired shift up at all.
  const wy1 = fs.view().y;
  el.fire('wheel', ev({ deltaY: 0, deltaX: -120, shiftKey: true }));
  sk(fs.view().y < wy1, 'a shifted wheel delivered as horizontal scroll still dollies');
  sk(Math.abs(fs.view().fov - wf0) < 1e-12, '…and still leaves the lens alone');
  // A stowed camera must not eat the wheel: the panels underneath have their own (the cab's chase
  // zoom is one), and they go on working the moment the camera is put away.
  fs.close();
  sk(el.fire('wheel', ev({ deltaY: -120 })).prevented === false, 'a stowed camera does not eat the wheel');
  fs.open({ yaw: 0, z: 0.6, x: 0, y: 2 });
  doc.exitPointerLock();

  // ── ESC HANDS THE MOUSE BACK, AND IT STAYS BACK ──────────────────────────
  // `exitPointerLock` above is what Esc does, and the camera is still out afterwards — stowing it is
  // O's job, not Esc's. So what the player is holding is a cursor, and the contract is that it
  // behaves like one: it aims nothing until they ask for it back. A look still running off the
  // cursor's own travel is the whole of what this was built against — the shot swinging while you
  // cross the glass to reach a button, and the pointer walking out of the window on the way.
  const uy0 = fs.view().yaw;
  sk(fs.mouseHeld === false, 'losing the pointer hands the mouse back');
  win.fire('pointermove', ev({ clientX: 400, clientY: 300 }));
  const um = win.fire('pointermove', ev({ clientX: 460, clientY: 300 }));
  sk(fs.view().yaw === uy0, '…and a free mouse aims nothing');
  // ⚠ AND IS LEFT ALONE. Every other move here is swallowed off the panel underneath; these must not
  // be, or the cursor that was just handed back cannot reach anything with the camera still out.
  sk(um.prevented === false && um.stopped === false, '…and its events are left for the page');
  // ⚠ TWO KEYDOWNS IN A ROW ARE A KEY BEING HELD, NOT TWO PRESSES. Two of the three panels forward
  // the key without `e.repeat`, so a held M would hand the mouse back and take it again at the
  // keyboard's own repeat rate — which reads as the key doing nothing at all.
  fs.onKey('u', true); fs.onKey('u', true);
  sk(fs.mouseHeld === true && doc.pointerLockElement === el, 'U takes the mouse back');
  const mk = win.fire('pointermove', ev({ movementX: 40 }));
  sk(fs.view().yaw > uy0, '…and the look is live again');
  sk(mk.prevented && mk.stopped, '…and its events are taken off the panel once more');
  fs.onKey('u', false); fs.onKey('u', true);
  sk(fs.mouseHeld === false && doc.pointerLockElement === null, 'U again gives it back');
  // ⚠ RESTORED, NOT BLANKED. The panels style this surface themselves (the cab parks `grab` on it),
  // so putting the cursor back by clearing the inline value would quietly delete theirs.
  sk(el.style.cursor === 'grab', '…and gives the panel its own cursor back, rather than blanking it');
  fs.onKey('u', false);
  // ⚠ A stow and a re-open must drop the remembered cursor, or a camera put away with the pointer at
  // one edge of the screen and brought out at the other swings by the whole width on the first twitch.
  fs.close(); fs.open({ yaw: 0, z: 0.6, x: 0, y: 2 });
  const ry0 = fs.view().yaw;
  win.fire('pointermove', ev({ clientX: 900, clientY: 300 }));
  sk(fs.view().yaw === ry0, 'reopening forgets where the cursor was');

  // The click that takes the pointer back moves nothing either — see the ⚠ on `down`. ⚠ Reopening
  // above re-grabbed the lock, so it has to go again first: locked, that same click IS the lift, and
  // a test that skipped this step would be asserting the opposite of what it says.
  doc.exitPointerLock();
  const cz0 = fs.view().z;
  el.fire('pointerdown', ev({ button: 0 }));
  sk(doc.pointerLockElement === el, 'clicking the glass takes the pointer back');
  sk(fs.mouseHeld === true, '…and the held/free state goes back with it, so M still disagrees with nothing');
  for (let i = 0; i < 5; i++) fs.step(0.1);
  sk(Math.abs(fs.view().z - cz0) < 1e-9, '…and that click does not also lift the camera');
  win.fire('pointerup', ev({ button: 0 }));

  fs.close();
  sk(doc.pointerLockElement === null, 'stowing the camera gives the pointer back');
  sk(el.style.cursor === 'grab', '…and the cursor with it');
  unbind();
  sk(el.count() === 0 && win.count() === 0 && doc.count() === 0, 'unbinding leaves no listener behind');
  // ⚠ And the cab rebinds on every panel open, so a teardown must not unhook the LIVE surface.
  const live = bindFreeCamPointer(el, fs);
  unbind();
  fs.open({ yaw: 0, z: 0.6 });
  sk(doc.pointerLockElement === el, 'a stale unbind does not unhook the surface that replaced it');
  fs.close(); live();

  // ── ⚠ AND A SURFACE THAT REFUSES THE LOCK, WHICH IS A REAL ONE ─────────────
  // Everything above runs on a fake element that grants the lock on request, and that fake is what
  // let a genuinely broken build pass: with the lock refused, `down` took its "take the pointer"
  // early return on EVERY click, so not one of the three buttons ever armed. Freelook still worked,
  // which is what made it look fine. The Claude desktop app's pane refuses the lock by
  // Permissions-Policy, so this is the environment the game is most often looked at through — and
  // it took a real browser to find it, because no fake here could refuse.
  {
    const d2 = target(), w2 = target(), e2 = target();
    d2.pointerLockElement = null;
    // Refused the way a browser refuses: an error event, asynchronously in real life and inline
    // here, and `pointerLockElement` never set.
    e2.requestPointerLock = () => { d2.fire('pointerlockerror', ev()); };
    d2.exitPointerLock = () => {};
    // The other source: a document that says no before anything is even asked.
    d2.featurePolicy = { allowsFeature: (f) => f !== 'pointer-lock' };
    // The rim is measured off an element's own rect. ⚠ The GRANTING surface above deliberately keeps
    // none: under a lock there is no rim to be near, and a fake with no rect is also how this proves
    // `edgePush` cannot throw on a surface that is not a live element.
    const RECT = { left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 };
    e2.getBoundingClientRect = () => e2._rect;
    e2._rect = RECT;
    globalThis.document = d2; globalThis.window = w2;

    const f2 = createFreeCam();
    const un2 = bindFreeCamPointer(e2, f2);
    f2.open({ yaw: 0, z: 0.6, x: 0, y: 2 });
    sk(d2.pointerLockElement === null, 'a refusing surface stays unlocked');
    // THE BUG. The buttons must arm anyway, because there is no lock coming to wait for.
    const rz0 = f2.view().z;
    e2.fire('pointerdown', ev({ button: 0 }));
    for (let i = 0; i < 5; i++) f2.step(0.1);
    sk(f2.view().z > rz0, 'the left button still lifts where the lock is refused');
    w2.fire('pointerup', ev({ button: 0 }));
    e2.fire('pointerdown', ev({ button: 1 }));
    sk(f2.orbiting === true, '…and the middle button still orbits');
    w2.fire('pointerup', ev({ button: 1 }));
    // …and the mouse still aims, off the cursor's own travel.
    const ry = f2.view().yaw;
    w2.fire('pointermove', ev({ clientX: 100, clientY: 100 }));
    w2.fire('pointermove', ev({ clientX: 180, clientY: 100 }));
    sk(f2.view().yaw > ry, '…and the mouse still looks');
    // ⚠ AND M IS THE ONLY WAY OUT HERE. There is no lock to lose, so no `pointerlockchange` for Esc
    // to arrive on — which is why the binder listens for the key itself. Without that, a surface
    // that refuses the lock is one where the cursor is hidden and nothing gives it back.
    const ry2 = f2.view().yaw;
    f2.onKey('u', true); f2.onKey('u', false);
    sk(f2.mouseHeld === false, 'U frees the mouse even where the lock was refused');
    w2.fire('pointermove', ev({ clientX: 260, clientY: 100 }));
    w2.fire('pointermove', ev({ clientX: 340, clientY: 100 }));
    sk(f2.view().yaw === ry2, '…and it aims nothing once it is free');
    f2.onKey('u', true); f2.onKey('u', false);
    sk(f2.mouseHeld === true, 'U takes it again');
    // Esc, with no lock behind it. The binder hears the key directly or the cursor never comes back.
    w2.fire('keydown', ev({ key: 'Escape' }));
    sk(f2.mouseHeld === false, 'Esc frees it too, with no lock to lose');
    // ⚠ AND THE REMEMBERED CURSOR IS DROPPED ON EVERY EDGE — stow, re-open, and each time the mouse
    // changes hands. Otherwise a camera put away with the pointer at one side of the screen and
    // brought out at the other swings by the whole width on the first twitch.
    //
    // ⚠ IT HAS TO BE TESTED HERE, ON THE REFUSING SURFACE. The identical assertion higher up runs
    // against a fake that GRANTS the lock, where the move is read off `movementX` and the remembered
    // cursor is never consulted at all — so it passes whatever this does. Held AND unlocked is the
    // only state that reads the cursor's own travel, and this block is the only place it exists.
    // Held again, and still unlocked — the only state that reads the remembered cursor at all.
    f2.onKey('u', true); f2.onKey('u', false);
    w2.fire('pointermove', ev({ clientX: 100, clientY: 300 }));
    w2.fire('pointermove', ev({ clientX: 140, clientY: 300 }));   // …so `last` is now a real position
    f2.close(); f2.open({ yaw: 0, z: 0.6, x: 0, y: 2 });
    const ro = f2.view().yaw;
    w2.fire('pointermove', ev({ clientX: 900, clientY: 300 }));
    sk(f2.view().yaw === ro, 'reopening forgets where the cursor was');

    // ── ⚠ AND THE RIM, WHICH IS THE ONLY THING THAT MAKES THIS BRANCH USABLE ──
    // Everything above asks whether a delta aims the camera. This asks how FAR it can aim it, and
    // the answer before the rim existed was one screen width — 176° on this 800px surface — after
    // which the cursor was against the edge of the desk and the camera never turned right again.
    // A second sweep cannot help: it has to bring the cursor back first, which un-turns exactly what
    // it turned. The rim is what makes the reachable turn unbounded, so that is what is asserted.
    const spin = (cam, n) => {
      let prev = cam.view().yaw, total = 0;
      for (let i = 0; i < n; i++) {
        cam.step(0.1);
        let d = cam.view().yaw - prev;
        if (d > 180) d -= 360; else if (d < -180) d += 360;
        total += d; prev = cam.view().yaw;
      }
      return total;
    };
    const park = (x, y) => { w2.fire('pointermove', ev({ clientX: x, clientY: y })); };
    f2.close(); f2.open({ yaw: 0, z: 0.6, x: 0, y: 2 });
    sk(f2.mouseHeld === true, 'the rim cases start with the mouse held');
    // The middle of the glass is not a rim, or the camera drifts whenever the cursor sits still.
    park(400, 300);
    sk(f2.lookPush.x === 0 && f2.lookPush.y === 0, 'the middle of the glass pushes nothing');
    sk(spin(f2, 20) === 0, '…and a still cursor there turns the camera not at all');
    // ⚠ THE ONE THAT MATTERS. Four seconds against the right-hand edge has to beat anything the
    // cursor's own travel could ever have delivered — this pane is 800px, so 176° was the ceiling.
    park(799, 300);
    sk(f2.lookPush.x > 0.9, 'a cursor in the right-hand rim pushes right');
    const turned = spin(f2, 40);
    sk(turned > 400, '…and the turn runs past what a whole screen width could give (' + turned.toFixed(0) + '°)');
    // ⚠ AND OFF THE GLASS IS NOT OUT OF DESK, WHICH IS WHAT THIS USED TO SAY. The rule was that a
    // cursor past the edge saturates — "the window has stopped following it, so it is still being
    // pushed" — and that is true of a view filling the screen and false of every view that does not
    // fill it. Free look is a panel in a page: the command box the player just typed `freelook`
    // into is a few hundred pixels below this rect, the log is beside it, and so is everything else
    // on the desk. Under the old rule the first twitch of the mouse anywhere out there read as a
    // hand pressed into the rim, and the camera turned at 136°/s until somebody happened to put the
    // cursor back in the middle of the view. Reported as the camera turning on its own.
    park(5000, 300);
    sk(f2.lookPush.x === 0 && spin(f2, 20) === 0, 'a cursor away from the glass pushes nothing');
    park(400, -900);
    sk(f2.lookPush.y === 0, '…and that is both axes, not just the one that was reported');
    // …and the last strip of the glass is still the whole gesture at full strength, which is what
    // makes the reachable turn unbounded: pressed into the edge, the turn goes on for as long as
    // the cursor is held there.
    park(RECT.right - 1, 300);
    sk(f2.lookPush.x > 0.98 && spin(f2, 20) > 200, 'the last pixel of the glass pushes hardest');
    park(1, 300);
    sk(f2.lookPush.x < -0.9 && spin(f2, 20) < -200, 'the left-hand rim turns the other way');
    // The vertical half, and that it stops where the arrows stop rather than running to the pole.
    park(400, 1);
    sk(f2.lookPush.y < -0.9, 'the top of the glass pushes the aim up');
    spin(f2, 60);
    const p1 = f2.view().pitch;
    spin(f2, 60);
    sk(p1 > 1.3 && f2.view().pitch === p1, '…and the rim stops at the pitch limit the arrows stop at');
    // Handing the mouse back stops it. ⚠ THE FAILURE THIS GUARDS IS A CAMERA TURNING ON ITS OWN with
    // a cursor plainly back on the screen and nothing the player presses making any difference.
    park(799, 300);
    f2.onKey('u', true); f2.onKey('u', false);
    sk(f2.lookPush.x === 0 && spin(f2, 20) === 0, 'freeing the mouse stops the rim turning');
    f2.onKey('u', true); f2.onKey('u', false);
    // …and so does the turntable, whose whole contract is that its subject stays centred.
    park(799, 300);
    e2.fire('pointerdown', ev({ button: 1 }));
    park(798, 300);
    sk(f2.orbiting === true && f2.lookPush.x === 0, 'the orbit takes the rim off, so its subject stays centred');
    w2.fire('pointerup', ev({ button: 1 }));
    // ⚠ AND THE MARGIN CANNOT BE A FLAT 96px. On a small view the two rims meet in the middle and
    // there is nowhere left to aim by hand — the camera turns wherever the cursor is put.
    e2._rect = { left: 0, top: 0, right: 120, bottom: 90, width: 120, height: 90 };
    park(60, 45);
    sk(f2.lookPush.x === 0 && f2.lookPush.y === 0, 'a small view still has a middle to aim in');
    e2._rect = RECT;
    f2.close(); un2();
  }

  // ── ⚠ AND A REFUSAL WITH NO GESTURE BEHIND IT IS NOT A POLICY ──────────────
  // The other half of the 180°, and the reason the complaint was about freelook and nothing else.
  // The cab and the cockpit come off their mount on the O keypress, which carries the user
  // activation a pointer lock needs. Freelook opens on a SOCKET MESSAGE — `freelook_open` arrives
  // and the view is built — so the request made at open time has no gesture behind it and an
  // ordinary browser refuses it. Taking that refusal as "this document cannot lock the pointer"
  // leaves every later click on the buttons branch instead of re-asking, and the camera on the
  // bounded-drag branch for the whole session.
  {
    const d3 = target(), w3 = target(), e3 = target();
    d3.pointerLockElement = null;
    // No Permissions-Policy answer at all: the optimistic path, which is every ordinary browser.
    let grant = false;
    e3.requestPointerLock = () => {
      if (!grant) { d3.fire('pointerlockerror', ev()); return; }
      d3.pointerLockElement = e3; d3.fire('pointerlockchange', ev());
    };
    d3.exitPointerLock = () => { d3.pointerLockElement = null; d3.fire('pointerlockchange', ev()); };
    globalThis.document = d3; globalThis.window = w3;

    const f3 = createFreeCam();
    const un3 = bindFreeCamPointer(e3, f3);
    f3.open({ yaw: 0, z: 0.6, x: 0, y: 2 });
    sk(d3.pointerLockElement === null, 'a browser refuses the lock asked for without a gesture');
    // THE BUG. The click that follows DOES carry one, and it has to be allowed to ask.
    grant = true;
    e3.fire('pointerdown', ev({ button: 0 }));
    sk(d3.pointerLockElement === e3, 'and the first click is still allowed to ask, and gets it');
    w3.fire('pointerup', ev({ button: 0 }));
    // ⚠ AND THE OTHER DIRECTION IS A BUILD THAT SHIPPED ONCE: where the lock is genuinely not
    // coming, a click that only ever re-asks is three dead buttons. A gesture's own refusal is a
    // real no, so the click after it must be a lift.
    grant = false;
    f3.close(); f3.open({ yaw: 0, z: 0.6, x: 0, y: 2 });
    e3.fire('pointerdown', ev({ button: 0 }));       // asks with a gesture, and is refused
    sk(d3.pointerLockElement === null, 'a gesture of its own being refused is taken as a no');
    const z3 = f3.view().z;
    e3.fire('pointerdown', ev({ button: 0 }));       // …so this one is the lift
    for (let i = 0; i < 5; i++) f3.step(0.1);
    sk(f3.view().z > z3, 'and the buttons arm from then on');
    w3.fire('pointerup', ev({ button: 0 }));
    f3.close(); un3();
  }

  globalThis.document = realDoc; globalThis.window = realWin;
  console.log(`  ${sbad ? '✗' : '✓'} freecam surface — which button reaches which control (${sbad} problem(s))`);
  if (sbad) process.exit(1);
}

// ── THE PITCHED INVERSE ─────────────────────────────────────────────────────
// `cam.unproj` answered null under `camPitch`, so every sign, stroke and deco quad fell back to the
// canvas the moment the free camera turned rather than shifted. It is the rotation undone now, and
// the claim is a round trip: project a world point through a pitched camera, unproject it, land
// where it started. A wrong sign on either rotation term moves the answer by whole tiles.
{
  let worst = 0, n = 0;
  for (const th of [-1.4, -0.7, -0.2, 0.3, 1.1]) {
    const cam = makeCam(800, 300, 330, { heading: 37, height: 0.2, eyeH: 0.4, camPitch: th }, null);
    for (let i = 0; i < 300; i++) {
      const x = Math.sin(i * 12.9898) * 10, y = Math.cos(i * 78.233) * 10, z = (i % 17) / 4;
      const p = cam.proj(x, y, z); if (!(p.f > 0.2)) continue;
      const w = cam.unproj(p, 0); if (!w) { worst = Infinity; break; }
      worst = Math.max(worst, Math.hypot(w[0] - x, w[1] - y, w[2] - z)); n++;
    }
  }
  const ok = worst < 1e-9 && n > 500;
  console.log(`  ${ok ? '✓' : '✗'} pitched unproj — ${n} round trips through a rotated camera, worst ${worst.toExponential(1)} tiles`);
  if (!ok) process.exit(1);
}

// ── LOOKING DOWN, THE GROUND BEHIND THE EYE IS ON SCREEN (windshield.js groundBehind) ──
// The street, the pavement, the lamps and the buildings' tiles are dropped by their level distance ahead of the eye, less
// this. Every ground point on the canvas has to pass, and a level camera has to allow nothing, or every frame costs more.
{
  let n = 0, missed = 0, far = 0, loose = 0, level = 0;
  for (const H of [560, 982]) for (const fovMul of [0.68, 1, 1.69]) for (const ez of [0.1, 0.5, 1.4, 3, 8]) for (const th of [0, 0.6, 1, 1.2, 1.35, 1.45]) for (const heading of [0, 37, 214]) {
    const W = H * 1.77, cam = makeCam(W, H / 2, viewFocal(W, H), { heading, height: 0, camPitch: th, fovMul, map: null }, { back: 0.3, up: 0, ez });
    const back = groundBehind(cam, H, 0);
    if (!th) { if (back !== 0) level++; continue; }
    let worst = 0;
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 24; j++) {
      const w = cam.unproj({ sx: W * i / 8, sy: H * j / 24, f: 1 }, 0);   // a point down the ray through this pixel
      const drop = cam.EH - w[2]; if (!(drop > 1e-6)) continue;
      const k = cam.EH / drop, x = cam.ex + (w[0] - cam.ex) * k, y = cam.ey + (w[1] - cam.ey) * k;
      const f = x * cam.sinh - y * cam.cosh + cam.fwdOff;
      n++; worst = Math.max(worst, -f);
      if (f < -back - 1e-6) { missed++; far = Math.max(far, -f - back); }
    }
    if (back - worst > 1e-6) loose++;
  }
  const ok = !missed && !loose && !level && n > 20000;
  console.log(`  ${ok ? '✓' : '✗'} looking down — ${n} ground points on screen, ${missed} behind the ground tests' reach (worst ${far.toFixed(2)} tiles), ${loose} cameras allowed more than they see, ${level} level ones allowed any`);
  if (!ok) process.exit(1);
}

// ── THE DRAW LIMIT GOES BY THE EYE (windshield.js farLine) ──
// A walker is up to 18 tiles from the middle of the map window, and every pass measures a tile from that middle. The limit
// has to come out as the eye's: a tile inside it by more than the fade is drawn whole wherever the window's middle is, one
// past it isn't, and nothing is drawn past the window's own edge. A chase camera's limit doesn't move.
// And every pass over the window has to be handed the moved limit, which the source is read for.
{
  let n = 0, lost = 0, extra = 0, edge = 0, moved = 0;
  const winR = 36, FADE = 6, OUT = 18 - 0.1;   // OUT: as far as the eye gets before the window follows it (freelook-view.js RECENTER_R)
  for (const far of [14, 34]) for (const heading of [0, 45, 90, 180, 233, 270]) for (const [fx, fy] of [[0, 0], [9, 0], [-OUT, 0], [0, OUT], [OUT, -OUT], [-12, 6]]) {
    const v = { heading, height: 0, map: null, freeCam: {} };
    const cam = makeCam(900, 240, 520, v, { back: 0, up: 0, ez: 0.09, fx, fy }), lim = farLine(v, cam, far, winR);
    if (farLine({ ...v, freeCam: null }, cam, far, winR) !== far) moved++;
    if (!fx && !fy && lim !== far) moved++;
    for (let y = -winR; y <= winR; y++) for (let x = -winR; x <= winR; x++) {
      const f = x * cam.sinh - y * cam.cosh, eye = (x - fx) * cam.sinh - (y - fy) * cam.cosh;
      n++;
      if (eye < far - FADE && f < winR - 1 - FADE && lim - f < FADE - 1e-9) lost++;
      if (eye > far + 1e-9 && f <= lim) extra++;
      if (f > Math.max(far, winR - 1) + 1e-9 && f <= lim) edge++;
    }
  }
  const src = (await import('node:fs')).readFileSync(new URL('../../client/game/js/panels/windshield.js', import.meta.url), 'utf8');
  const raw = ['drawStreetLamps', 'drawFestoons', 'drawTrafficSignals', 'drawStreetActors', 'drawStreetFoes', 'drawRoadside', 'drawSelfFigure', 'drawRoomPeople', 'drawStreetKitPass']
    .filter((p) => { const calls = src.split('\n').filter((l) => l.includes(p + '(') && !l.includes('function ' + p)); return !calls.length || calls.some((l) => !/FAR_F\)|farLine\(v, cam, GROUND_FAR, winR\)/.test(l)); });
  const ok = !lost && !extra && !edge && !moved && !raw.length && n > 300000;
  console.log(`  ${ok ? '✓' : '✗'} the draw limit goes by the eye — ${n} tiles, ${lost} near the eye and lost, ${extra} past the limit and drawn, ${edge} past the window, ${moved} cameras moved that shouldn't be${raw.length ? ', on the raw limit: ' + raw.join(', ') : ''}`);
  if (!ok) process.exit(1);
}
