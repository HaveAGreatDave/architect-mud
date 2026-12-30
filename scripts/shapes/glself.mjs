// IS A BUILDING'S OWN ADORNMENT DRAWING THROUGH ITS OWN MASS?
//
// There was no harness for this, and that is how the Solenne bug survived a fix aimed at exactly
// it. `__glLeak` puts a WALL between the camera and a subject and measures what comes through, so
// it answers "does this model draw through the building in front of it". It cannot see a band
// wrapped round a tower whose far arc is dragged out in front of the tower ITSELF — there is no
// second building in the scene, and the thing doing the occluding is the subject.
//
// ⚠ AND THAT CLASS IS THE ONE THE DEPTH BUFFER WAS SUPPOSED TO HAVE ENDED. Every adornment that
// reaches GL is depth-tested, so the geometry is right by construction — except that each one is
// first slid toward the eye along its own view ray, to stop it z-fighting the surface it lies on.
// That slide is a per-call-site number, and if it is larger than the building has to give, it drags
// the adornment out through the mass. A building's own near wall is about 0.44 tiles from its tile
// centre; `DECO_LIFT` is 0.6. `emitDecoQuad` and `emitDecoFill` were capped at `DECO_PULL` when
// that was found and `emitWire` was missed, which is every stroke in the city.
//
// ⚠ THE MEASUREMENT IS A DIFFERENCE, NOT AN ESTIMATE. The sink stores the pulled point and nothing
// records where it came from, so the pull is unreadable from a finished frame. Each arm is run
// TWICE — once normally, once with `PULL_OFF` — and the two sinks are compared item by item. The
// first run is where the renderer will draw it; the second is where it physically is. A leak is an
// item that is behind its own mass in the second and in front of it in the first.
//
// ⚠ AND THE OCCLUDER IS THE MODEL'S OWN SOLID, the same `modelSolid` CFIT collides against and the
// occlusion bake samples. So a corner that reads as hidden here is hidden by geometry that is
// really there, rather than by a silhouette this file drew for itself.
//
//   node scripts/shapes/glself.mjs            # gate
//   node scripts/shapes/glself.mjs --report   # every leaking model, with the worst offenders
import { loadWindshield } from './dom-stub.mjs';
import { eyePos } from '../../client/game/js/panels/gl/camera.js';

const ws = await loadWindshield();
const REPORT = process.argv.includes('--report');

const FH = 0.4, H = 1, SEED = 3;
// Two tiles, which is where a cab actually sits beside a frontage — and inside `DETAIL_PX`, so the
// derived kit is emitted at all. `glresidue` records what the default 8 tiles costs: nothing is
// collected, and the census reports a clean city while saying nothing about any of it.
const DX = 0, DY = -2;
const cam = ws.makeCam(640, 160, 360, { heading: 0, height: 0, eyeH: 0.24, map: null });
// The eye in the frame the sinks are in. `eyePos` solves the view matrix's own translation for the
// point that lands at the origin of camera space — the same call world.js makes for the specular.
const EYE = eyePos(cam);

// ⚠ SAMPLED ALONG THE SEGMENT, AND THE COUNT IS A FLOOR NOT A PREFERENCE. A wall here is about
// 0.05 tiles thick at its thinnest and the eye is a few tiles away, so a coarse march steps clean
// over a facade and reports every sign on it as unoccluded — which is a gate that passes everything.
const STEPS = 160;

// Does the open segment from `p` to the eye pass through the model's own solid? Local coordinates:
// the solid is built about the tile's own origin and the sinks are in camera-relative tiles.
function hidden(solid, p) {
  const ex = EYE[0] - DX, ey = EYE[1] - DY, ez = EYE[2];
  const lx = p[0] - DX, ly = p[1] - DY, lz = p[2];
  for (let i = 1; i < STEPS; i++) {
    const t = i / STEPS;
    if (solid(lx + (ex - lx) * t, ly + (ey - ly) * t, lz + (ez - lz) * t)) return true;
  }
  return false;
}

// Every adornment in a sink pair, as (drawn, true) point couples with a tag for the report.
function* couples(a, b) {
  const n = Math.min(a.strokes.length, b.strokes.length);
  for (let i = 0; i < n; i++) {
    // A wire is two endpoints and either can be the one that got dragged out.
    yield ['stroke', a.strokes[i].a, b.strokes[i].a];
    yield ['stroke', a.strokes[i].b, b.strokes[i].b];
  }
  const m = Math.min(a.decals.length, b.decals.length);
  for (let i = 0; i < m; i++) {
    const key = String(a.decals[i].key || 'decal').split('|')[0];
    for (let c = 0; c < a.decals[i].p.length && c < b.decals[i].p.length; c++) {
      yield ['decal:' + key, a.decals[i].p[c], b.decals[i].p[c]];
    }
  }
  // ⚠ SPRITES ARE NOT IN THIS LIST, AND THAT IS A STATEMENT RATHER THAN AN OMISSION. A light takes
  // no unproj pull at all — it gets a fixed nudge in CLIP z inside the vertex shader, which cannot
  // move it through a wall because it is a tie-breaker in the depth test and not a change of
  // position. There is nothing here for a difference to find, and `PULL_OFF` does not touch them.
}

const leaks = new Map();      // model → { n, tags: Map }
const byTag = new Map();
let models = 0, threw = 0, checked = 0, movedPts = 0;

for (const { key, m } of ws.shapeModelRegistry()) {
  models++;
  let solid = null;
  try { solid = ws.modelSolid(m, SEED, FH, H); } catch { solid = null; }
  // A model whose shape will not capture has no claim about its own volume, so it cannot be
  // measured — the same rule the occlusion bake follows rather than assuming an empty one.
  if (!solid) continue;

  const opts = { cam, night: 1, bn: 'THE EXAMPLE', dx: DX, dy: DY, fh: FH, h: H, seed: SEED, collect: true, who: false };
  const drawn = ws.canvasResidue(m, opts);
  const truth = ws.canvasResidue(m, { ...opts, noPull: true });
  if (drawn.threw || truth.threw) { threw++; continue; }
  if (!drawn.sink || !truth.sink) continue;

  for (const [tag, A, B] of couples(drawn.sink, truth.sink)) {
    if (!A || !B) continue;
    checked++;
    // Untouched by the pull — nothing to test. Cheap, and it skips most of the city.
    const d = Math.abs(A[0] - B[0]) + Math.abs(A[1] - B[1]) + Math.abs(A[2] - B[2]);
    if (d < 1e-9) continue;
    movedPts++;
    if (!hidden(solid, B)) continue;      // it was never behind its own mass — the pull rescued nothing
    if (hidden(solid, A)) continue;       // still behind it after the pull — the depth buffer has it
    const e = leaks.get(key) || { n: 0, tags: new Map() };
    e.n++; e.tags.set(tag, (e.tags.get(tag) || 0) + 1);
    leaks.set(key, e);
    byTag.set(tag, (byTag.get(tag) || 0) + 1);
  }
}

// ── THE ALLOW-LIST ──────────────────────────────────────────────────────────
//
// ⚠ REASONS, NEVER COUNTS, for the argument `glresidue` makes at length: a budget passes a new leak
// the moment somebody deletes an old one. An entry says why that part is authored INSIDE its host
// and therefore has to be pulled clear of it — which is a real category, not an excuse. A mast
// stands at its tile's centre with the front wall 0.44 tiles nearer; a fire stair is bolted to a
// wall it is physically within. Those must come out, or they are simply not drawn.
//
// ⚠ AND A BUDGET BESIDE EACH REASON, because a reason on its own is too coarse HERE in a way it is
// not in `glresidue`. The tag is the painter, and `emitWire` draws the mast that is supposed to be
// pulled clear AND the band that is not — so a regression inside an allowed category would be
// silently allowed. The numbers are committed: the total fell from 1,576 to 516 when `drawRing`
// stopped spending the full lift, and putting that one argument back takes it straight back up,
// which is the mutation test this gate was checked with.
// ⚠ AND THE TWO NUMBERS BELOW WENT UP WITH THE COLDWATER INFILL, WHICH IS A BIGGER CITY RATHER
// THAN A WORSE ONE. On the commit before it this gate read 444 stroke and 39 blade over 182 models;
// the infill and the authored-model batch take the registry to 227, and the same per-model rate
// over 45 more buildings is what the new numbers are. Four of them carry most of it —
// theboomeconomy 41, loadofoldrope 36, cranedamage 25, dosedconfused 24 — and all four are the
// category the reason below already covers: a crane jib, a rope hoist and a gantry are authored
// inside the mass they hang off, because that is where they are bolted.
//
// ⚠ RE-BLESSING UPWARD IS NOT THE SAME ACT AS RE-BLESSING DOWN. A budget that falls is tightening
// and the gate asks for it in so many words; a budget that rises is loosening a net, so it is only
// honest with the cause named. The cause here is the model count, and the check that says so is
// that the rate per model is flat: 2.44 stroke points a model before, 2.66 after.
//
// ⚠ AND 603 → 608 IS THE BEACON'S RIB BECOMING ONE LINE. `type:lighthouse` had three ribs of two
// wires each stopping at the collar, and a crown of four unrelated spines starting above the
// lantern; it now has three ribs of eleven wires running unbroken from the apron, round the rim of
// the collar and over the lantern to the needle, plus a claw post at each rim that the run rides.
// Five more points for five times the wire is the per-part rate going DOWN — 12 points over 6 wires
// before, 17 over 39 after — and the wires that still have to be rescued are the ones bolted to the
// vertebrae, which is exactly the reason below. The gratuitous half was fixed rather than blessed:
// the run used to track down the AXIS of its own posts and now follows their outer face (`RIB_FACE`
// in windshield.js), which took it from 33 back to 17 on its own.
// ⚠ AND 608 → 624 IS THE WINDSOCK, WHICH IS A PART ARRIVING RATHER THAN A PART GROWING. The
// airfield pass gave every threshold and every helipad a sock, and a sock is a mast and a stay:
// two `emitWire` runs apiece, standing on the apron of the hangar whose tile they share. The worst
// three are `named:coldwaterregionalhangar`, `named:thresholdhelipadhangar` and `type:hangar`, all
// for the same reason — a mast planted beside a shed is inside that shed's own mass, which is the
// reason below, word for word. It was blessed rather than fixed because the fix is already in:
// both runs ask for `pull: DECO_PULL`, the tie-breaker this gate's own error text recommends, so
// there is no smaller pull left to give. Sixteen points over eight socks is two a sock, which is
// one per wire — the floor, not a rate that can be brought down.
//
// ⚠ AND 624 → 629 IS ONE MODEL COMING BACK, WHICH IS THE MODEL-COUNT CASE ABOVE. Citadel
// Financial's authored record had been deleted from `content/building_models/` by an export run
// against a stale database — the fingerprint the content-deletion guard names — and restoring it
// took the registry from 256 models to 257. Five points for a whole landmark leaves the rate flat:
// 2.4375 a model before, 2.4475 after. A rise with no new model behind it is still the regression
// this budget is here to catch.
// ⚠ AND 629 → 642 IS A LIGHT RUNNER ON A ROUND TOWER, WHICH IS A SHAPE THE CITY DID NOT HAVE.
// Voltage was rebuilt as a drum, and two runners go up it. A cylinder is the one surface where a
// runner cannot be given a smaller pull: it LIES ON the drum by construction, so it has to be moved
// to win the depth tie, and every point that is moved lands in this census. The reducible half was
// reduced rather than blessed — the runners are authored 0.02 of a tile PROUD of the drum, which is
// a neon tube on its own standoffs and is what one actually is, and that took the model's own row
// from 29 to 13. Thirteen points over two 18-segment runs is the floor a tapering cylinder leaves,
// and it is the `drawRing` case in the reason below, word for word: a band hugging a tower is not
// inside anything.
const KNOWN = new Map([
  // ⚠ 642 → 661 WHEN HALCYON FIELDS GOT EIGHT NEW TYPES AND THIRTEEN RESTYLES (see
  // docs/proposals/halcyon-fields-infill.md). Almost all of the quarter is drums now, and a light
  // runner on a drum is a band hugging a tower — the case the reason below already names. The one
  // that needed real work is the arch: its runner follows the leg's own parabola, so it is a
  // stroke lying on a CYLINDER about a tenth of a tile across, and putting it on the leg's axis
  // (the obvious reading) buried it inside its own mass and cost 54 points on that arm alone. It
  // sits on the inner-front quadrant, which is the surface a driver on Kerbstone Row can see, and
  // contributes four. ⚠ The other fifteen are a handful each across twenty-one models and none of
  // them reaches the census list, which is what says this is the ordinary cost of the shape change
  // rather than one part authored in the wrong place.
  // ⚠ AND 661 → 672 IS TWO MORE AUTHORED MODELS REBUILT AFTER THE LINE ABOVE WAS WRITTEN. The note
  // above covers the eight new Halcyon types and the one before it covers `named:voltage`'s drum —
  // +19 and +13, and both reconcile to the point against a per-model census taken at the commit.
  // What neither covers is `named:thespire` 4 → 10 and `named:theweave` 0 → 5, which is the whole
  // of the eleven. Both are the reason below rather than a new category: each carries a helix
  // runner up a tapering tower and a mast standing on the tile's own axis, and a mast at x=0, y=0
  // is the sentence that reason opens with. Nine of The Spire's 192 strokes leak, four of The
  // Weave's 84 — the runners clear their own mass nearly everywhere and are caught in one place.
  //
  // ⚠ AND THE SPIRE'S HALF IS REDUCIBLE, RECORDED HERE BECAUSE IT WAS MEASURED AND NOT DONE. Its
  // runner follows the SHAFT radius while the tower carries periodic pod bulges, so every leaked
  // point is a bulge swallowing it — 0.011 of a tile inside the pod at z 1.19, 0.035 at z 2.01 and
  // 0.033 at z 2.60, against a run that is 0.001 PROUD where the shaft is plain. That is the drum's
  // own fix one step harder: `named:voltage` went 29 → 13 by authoring its runners 0.02 proud of a
  // radius that only tapers, and this one has to be proud of a radius that bulges. It is blessed
  // rather than fixed because the pods are a live edit in another session, so the standoff would be
  // authored against geometry that is still moving. Fix it and this number owes eight points back.
  // 610 → 654 is `named:coldwaterregionalterminal`: the airport model's tower mast and whips,
  // counted a second time for the terminal beside Coldwater Regional's hangar. Same strokes, same reason.
  // 654 → 604: 612 at HEAD on 2026-10-02 and the kit's lit pier ranks took 8 more. The ironside
  // branch separately took the Halcyon Fields tower cranes' `latticeTower` masts and the Salvage
  // Rites and Second Amendment wire coils off, which lowers it again.
  // 604 → 648 is the three towers over the Coliseum's left-field wall (2026-10-29, see
  // docs/proposals/halcyon-fields-infill.md): `hf_beacon`'s halo stem, `hf_skylink`'s link rails and
  // `hf_highsite`'s climbing crane are masts and lattice standing inside their own drums, the case
  // the reason below already names. Three models, 373 → 376; nothing else moved.
  // 648 → 658 is `named:1riverroad`, one of the Hughson towers (docs/proposals/hughson-towers.md):
  // `hf_skylink` a second time on the River Road, so its link rails count twice (since 2026-11-09
  // on `named:halcyonheights`, the same model moved up the ridge). Same strokes, same
  // reason, and the rest of the rise had already been paid down since 648 was set.
  // 658 → 664 on 2026-11-23, measured per model against HEAD: named:thecoyotesrest went 20 → 4 when
  // its barrel, keg and tank hoops stopped taking drawRing's DECO_PULL (wider than the drums), and
  // new geometry took 22: named:rationnine 9 (new model), named:solenneresidences 2 → 8 (the 2x2
  // Solenne), and the airport's type:control_tower, type:arrivals and type:departures +11 between them.
  // 664 → 662 on 2026-11-25: the pier's tide line stopped taking drawRing's DECO_PULL (FACE_EPS now,
  // it hugs its column), and the lowered landing stage's deck seams took 2 at the new grazing angle.
  // 662 → 665 on 2026-12-30, per model against HEAD: type:vehicle_pound 0 → 21 (the car carousel's ladder, its
  // hoops and the rails round the top, all standing in the carousel's own solid), named:thelayover 8 → 15 and the
  // bathhouse +6 a copy (string lights, rails and tank legs), named:buzzardfield 4. The Reach's rebuild gave
  // back 34 elsewhere: The Dynamo 26 → 18, the dry goods 16 → 8 a copy, and four Thornwarren models at none.
  ['stroke', { budget: 665, why:
   'masts, fire stairs, catwalk rails and guy wires are authored INSIDE the host they hang off — a '
   + 'mast at its tile centre is 0.44 tiles behind its own front wall — so `emitWire` still spends '
   + 'the full DECO_LIFT and they are pulled clear on purpose. The Dynamo lost its entire external '
   + 'stair when they were not. ⚠ THE COST OF THAT IS EVERY OTHER STROKE, and it is why `drawRing` '
   + 'now asks for DECO_PULL explicitly: a band hugging a tower is not inside anything, and pulled '
   + '0.6 of a tile its far arc came out in front of the building as a closed ellipse.' }],
  // ⚠ THE NUMBER WENT 33 → 98 WHEN THE BLADE BECAME A BOX, AND THAT IS THE SHAPE CHANGING RATHER
  // THAN A REGRESSION. It was ONE quad and is now four — a lettered front, a dark back and two edge
  // returns — so it offers four times the points to this test. Per quad it got BETTER: 33 for the
  // single face before, 24.5 each for the four now, because a face built in world units sits where
  // the building actually is instead of at a screen-space half-width. If this climbs again without
  // the part gaining geometry, that is the regression this budget is here to catch.
  // 43 → 41 and gantry 7 → 5 on 2026-11-23: re-blessed down to what the tree measures.
  ['decal:blade', { budget: 41, why:
   '`neonBlade` mounts its anchor INSIDE the facade — on type:bar, 0.16 of a tile forward against a '
   + 'front wall at 0.328 — because the painter\'s queue always sorted it clear and nobody ever had '
   + 'to place it properly. At a tie-breaker pull the wall wins and the only part of the sign that '
   + 'draws is whatever crests the roofline, which is the sign not working. `BLADE_PROUD` is the '
   + 'named exception and 0.25 is measured: it clears the deepest facade and stays under the near '
   + 'face of a building one tile in front. The SIDES answer to the same reason and are keyed '
   + `'blade|…'` + ' so they land here: they share the anchor and the pull, and counted as plain '
   + 'solids they would spend the recessed-doorway budget, which is a different part entirely.' }],
  // ⚠ 38 → 7 WHEN THE ROOF STOPPED REPEATING THE DOOR'S NAME, AND NOTHING MOVED TO MAKE IT FALL.
  // Only the quads carrying a PER-TILE name take the canvas path at all, and `roofTakesName` now
  // hands the name to the roof OR to the board over the door and never to both — so most hoardings
  // carry the trade's MARK instead, which is the same on every tile of a model and therefore lives
  // in the shared mesh. The hoardings are still up; six sevenths of them are no longer on this path
  // to be counted. If this climbs back toward 38 without `roofTakesName` changing, something has
  // started putting per-tile lettering on a roof again.
  // 7 → 9 when board and lettering started writing depth (glBoardDepth/glSignDepth): the slab's back
  // board and soffit are the two points, on type:bank, named:thechorusden and type:archive.
  // 9 → 7 on 2026-10-02, re-blessed to what HEAD already measured. The Ironside and Kiln Lane
  // authored models take those tiles out of the derived kit, and the kit's hoardings with them.
  ['decal:gantry', { budget: 5, why:
   'a rooftop hoarding stands at its own tile CENTRE on legs, so its back board, its soffit and the '
   + 'far edge return are inside the roof mass they are standing on — the same shape of reason as the '
   + 'mast in `stroke`, and the same fix: they have to come out or they are simply not drawn. It is '
   + 'here rather than in `decal:solid` because only the quads carrying a PER-TILE name take '
   + 'the canvas path at all (a shared mesh cannot hold the name of one building), and counting '
   + 'against the recessed-doorway budget would make that number stop meaning anything.' }],
  // ⚠ THIS FELL 20 → 2 WHEN THE GANTRY GOT ITS OWN TAG, AND NOTHING WAS FIXED TO MAKE IT FALL.
  // Almost the whole of the old budget was rooftop hoardings arriving here unnamed, under a reason
  // that talks about doorways. The number was real and the label was wrong, which is the failure a
  // shared catch-all category has: it passes because it is big, and it is big because of something
  // nobody meant to put in it. 2 is what the doorways actually cost.
  // `decal:atc-leg` (budget 4) went on 2026-10-03: the control tower's legs are lit mesh faces now
  // (`emitFlat` with `lit`), so they take the dark at night, and a mesh face is not on this path.
  ['decal:solid', { budget: 2, why:
   'the recessed doorway panels. `emitDecoFill` is already capped at DECO_PULL, and these are the '
   + 'few that are authored far enough INTO their own facade that even a 0.05 tie-breaker brings '
   + 'them out — which is what the cap exists to do. Its own note names the case: the three arms '
   + 'taking the default would otherwise send a doorway panel out through its own facade. '
   + '⚠ 12 → 20 WHEN `standOnMass` LANDED, and the 8 are a consequence of parts being placed '
   + 'CORRECTLY rather than of anything moving into its host. Roof plant that used to hang inside '
   + 'a crown box now stands on the deck beside it — asc_spire 3, halcyontowers 5, type:bank — so '
   + 'a condenser side is flush against the plant room it is pushed up against, which is what a '
   + 'real roof looks like and is exactly the coplanar case a tie-breaker pull is for. Standing '
   + 'them a hair proud instead was tried and measured: this went 20 → 22 (the leak is the SIDES, '
   + 'not the base) and `anchored` went 14 → 18 buried, because lifting a body raises its midpoint '
   + 'into the box above it.' }],
]);

const rows = [...leaks.entries()].sort((a, b) => b[1].n - a[1].n);
if (REPORT) {
  console.log(`\n  self-occlusion census — ${models} models, ${checked} adornment points, ${movedPts} moved by a pull\n`);
  for (const [tag, n] of [...byTag.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(n).padStart(6)}  ${tag}${KNOWN.has(tag) ? '   (allowed)' : ''}`);
  }
  console.log('');
  for (const [key, e] of rows.slice(0, 20)) {
    console.log(`  ${String(e.n).padStart(5)}  ${key}   ${[...e.tags.entries()].map(([t, n]) => t + ' ' + n).join(', ')}`);
  }
  console.log('');
}

const problems = [];
for (const [tag, n] of byTag) {
  const k = KNOWN.get(tag);
  if (!k) {
    const worst = rows.filter((r) => r[1].tags.has(tag)).slice(0, 3).map((r) => r[0]).join(', ');
    problems.push(`${tag} is not declared — ${n} points drawing through their own building, worst: ${worst}`);
  } else if (n > k.budget) {
    const worst = rows.filter((r) => r[1].tags.has(tag)).slice(0, 3).map((r) => r[0]).join(', ');
    problems.push(`${tag} leaks ${n} points against a committed ${k.budget} — worst: ${worst}`);
  }
}
// ⚠ A BUDGET THAT HAS FALLEN IS A FINDING TOO, and the only one this file reports as good news. It
// is not a failure — somebody fixed something — but leaving the old number in place means the next
// regression has that much room to hide in before anything goes red.
for (const [tag, k] of KNOWN) {
  const n = byTag.get(tag) || 0;
  if (n < k.budget) console.log(`  · ${tag} is down to ${n} from a committed ${k.budget} — re-bless it in glself.mjs`);
}

console.log(`  · ${checked} adornment points over ${models} models; ${movedPts} are moved by a pull`);
console.log(`  · ${[...byTag.values()].reduce((a, b) => a + b, 0)} of those come out in front of their own mass, over ${leaks.size} models`);
if (threw) console.log(`  · ${threw} model(s) threw and were skipped`);

if (problems.length) {
  console.error(`\n✗ glself — ${problems.length} problem(s):`);
  for (const p of problems) console.error('  ' + p);
  console.error('\n  Either give the part a smaller pull (DECO_PULL is the tie-breaker for anything');
  console.error('  that merely lies ON a surface), or add a REASON to KNOWN in this file saying why');
  console.error('  it is authored inside its own host. A number on its own is not a reason.');
  process.exit(1);
}
console.log(`✓ glself: every adornment pulled out of its own mass is one of ${KNOWN.size} declared reasons, each inside its committed budget.`);
