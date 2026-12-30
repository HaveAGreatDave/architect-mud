// GLASS 2 · PEOPLE IN A ROOM. Everyone else in a Room Stage room (docs/proposals/room-stage.md,
// "People see each other"), as the close-up figure (figure.js `hd`, drawn by gl/figure-hd.js):
// their own cut of clothes, hair cards and the street's faces, playing the street figures' clips.
//
// Standing plays the `idle` clip and sitting the `sit` clip, at the spot the server relayed
// (plugins/roomstage) or on the piece they're on; lying is the idle pose laid down along the piece,
// head to the pillow. Clothes, face and hair come off the person's id through actorOutfit, the way a
// street figure's come off its token, so the same person is dressed the same on every screen.
//
// `figurePeople` is the room's: a record a person, its bones posed and placed here on the CPU (a
// room has a handful of people) and skinned on the GPU. `peopleBatch` is the crowd's body, posed on
// the CPU into a batch of ballpark-mesh.js vertices, which the Figure Lab draws beside the close-up
// one to compare.

import { capMap } from '../../../../shared/cap-map.js';
import { npcDay, momentAt, momentSpeed } from '../../../../shared/npc-day.js';
import { momentClip, MOMENT_STAND_ONLY, MOMENT_HEAD, MOMENT_HANDS, MOMENT_GAZE } from '../actor-moments.js';
import { actorBake, actorOutfit, actorSmears, actorSkinAt, actorSkinMix, actorSkinBlend, actorClipFace, actorStrideM, actorStrideFor, actorStrikes, actorClimb, actorFootLock, actorTurnFeet, actorSeatMove, actorSitAttitude, actorStool, actorStand, ACTOR_CLIPS, ACTOR_IDLES, ACTOR_IDLE_SLOT, ACTOR_ON_BEAT, DANCE_BEAT, ACTOR_ACTS, ACTOR_MAT, ACTOR_ROOM_CLIPS, ACTOR_PAIR_ACTS, ACTOR_STAND_ACTS } from '../actor3d.js';
import { softHead, SOFT_HEADS, HARD_HEADS } from '../actor-head.js';
import { physiqueRoll } from '../../../../shared/physique.js';
import { faceRoll, ageRoll, greyAt, marksRoll } from '../../../../shared/face-roll.js';
import { marksOf, MAKEUP } from '../face-marks.js';
import { SKIN_RGB } from '../../../../shared/morphex-catalog.js';
import { frameRoll, frameNamed, framedPose } from '../../../../shared/frame.js';
import { outfitOf, SMART } from '../../../../shared/outfit-rules.js';
import { portraitOk } from '../face-portrait.js';
import { occlusionOf } from '../figure-occlusion.js';
import { gaitFor, RUN_GAIT, GAIT_ALIAS } from '../actor-gait.js';
import { GAIT_STYLE, styleOf, strideWander } from '../actor-gait-style.js';
import { dancerOf } from '../actor-club.js';
import { cloudOf as poleCloudOf, POLE } from '../actor-pole.js';
import { buildFigure, figureBuilt, figureKey, cutIsDress, figureGear, figureFabric, mutationLook, wildMutations, somaOf, FIGURE_FACIAL, FIG_SLOT, FIG_FABRIC, FIGURE_CUTS, bustApex, FIGURE_XBONES, EYE_STALKS, FIGURE_BONE_COUNT, FIGURE_BONES, FIGURE_BONE, SCULPT_BUILDS, FIGURE_CROWN, fittedBody, propKey, propsOf, propBind, propUpright, handScaleOf, cutPaint, FIGURE_BOTTOMS, hairLoose, CUTS_OF_BASE, cutBase } from '../figure.js';
// a sculpted body's height as a scale on the standing figure: flags.figure.height (or the Lab's pick) in metres to the crown,
// else the build's own (a woman's is 1.64 m, the figure is built at the man's 1.75 m)
// Crates set down in a scene, by body id: [{ c, X, Y, Z }] in the room, kept while the scene lasts.
const PLACED_CRATES = new Map();
function crateInRoom(body, cr, toWorld, AX, AY, AZ) {
  if (!body.scene) { if (PLACED_CRATES.size) PLACED_CRATES.delete(body.id); }
  const kept = body.scene ? PLACED_CRATES.get(body.id) || [] : [];
  if (!cr) return kept.length ? kept : null;
  // tipped back about the body's left-right line while it's carried
  const ct = Math.cos(cr.tilt), sn = Math.sin(cr.tilt);
  const Y = [0, 1, 2].map((r) => AY[r] * ct - AZ[r] * sn), Z = [0, 1, 2].map((r) => AZ[r] * ct + AY[r] * sn);
  const now = { c: toWorld(cr.c), X: AX.slice(), Y, Z };
  if (cr.placed && body.scene) { PLACED_CRATES.set(body.id, [now]); return [now]; }
  return [...kept, now];
}
// A height that's told (a player's own, an NPC's flags.figure.height) is met exactly: it's measured against the crown
// this person stands at straight, in their own leg and torso length, frame and head (restCrown), so longer legs don't
// add to it. Until 2026-12-24 it was measured against FIGURE_CROWN, and somebody told 2.05 m stood anywhere from 2.01 to
// 2.09. A build's own stature still goes by FIGURE_CROWN, so people with no height told differ by their legs.
const statureK = (key, body) => {
  if (!key.sculpt) return 1;
  const told = +(body.height || body.figure?.height || 0);
  if (told > 1) return told / restCrown(key);
  const hm = SCULPT_BUILDS[key.build]?.stature || 0;
  return hm > 1 ? hm / FIGURE_CROWN : 1;
};
import { misScales } from '../../../../shared/morphex-catalog.js';
// the nipple's and the areola's size scales for the shader's paint (uNip.zw), off the figure's `mis` sizes
const nipK = (mis) => { if (!mis) return [1, 1]; const M = misScales(mis); return [M.nipple, M.areola]; };
import { createBatch, vtx, lin, MAT } from './ballpark-mesh.js';
import { multiply } from './core/mat4.js';
import { FT_M } from '../../../../shared/world-scale.js';
import { servoWhirr, shutterClick } from '../../../../shared/stalk-sfx.js';
import { finishArms, phoneDraw, keepArms, impactBones } from './figure-reach.js';
import { MOTION_STYLE, motionOn, stepOf, deadPhase } from '../motion-style.js';
import { INERTIA, Inertializer } from '../../../../shared/inertia.js';
import { FOOT_LOCK, lockState } from '../actor-footlock.js';
import { LAYERS, layerState, stepLayers, applyLayers } from '../actor-layers.js';
import { TURN, turnState, turnNow } from '../actor-turn.js';
import { STAND, STAND_CLIPS, STAND_KINDS, STEADY, standAttitude } from '../actor-stand.js';
import { STAIRS, stairPlan, climbFeet, climbHands } from '../actor-stairs.js';
import { SEAT, ATTITUDES, seatCurves, seatLift, sitAttitude, attitudeArms, NO_ATTITUDE } from '../actor-seat.js';
import { hitch } from '../room-chairs.js';
import { STOOL, stoolSit, spinAt } from '../actor-stool.js';
import { stoolOf } from '../room-stools.js';
import { touchOf, touchWeight, TOUCH_LEAN } from './room-touch.js';
import { REST, restAt, restTrunk, restHands, ARMREST, armRestAt, armTrunk, armHands } from './figure-rest.js';
import { SecondOrder } from '../../../../shared/second-order.js';
import { expressionOf, easeExpression } from '../../../../shared/expressions.js';
import { faceEffort } from '../../../../shared/delivery.js';
import { mouthUnder, beatFace } from '../../../../shared/lip-sync.js';
import { feelBand, wearFor } from '../../../../shared/comfort.js';
import { undressKey } from '../../../../shared/undress.js';
import { doorwaysOf, pieceBoxes, pieceHangs, HUNG_AT, facing } from '../../../../shared/room-layout.js';
import { proportionOf, proportionBones, feetBy } from '../figure-proportion.js';
import { smearBones } from '../figure-smear.js';
import { strikeOf, FIGHT_STEP } from '../fight-strike.js';

let bake = null;
// The body, baked once and kept; null until asked for (it takes a few hundred milliseconds).
export function preparePeople() { if (!bake) bake = actorBake({ head: true }); return bake; }

// A person's rolls off their id: FNV-1a over it, then a mix per slot. An id written '#' + base 36 is that
// hash already, which is what the street feed sends as a figure's token (server/engine/street-actors.js), so a
// street figure rolls exactly what the same person rolls in a room or on the TV.
function rand(id) {
  const s = String(id);
  let h = 2166136261;
  if (s[0] === '#') h = parseInt(s.slice(1), 36) | 0;
  else for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (k) => { let x = Math.imul(h ^ (k * 0x9E3779B1), 0x85EBCA6B) >>> 0; x ^= x >>> 13; x = Math.imul(x, 0xC2B2AE35) >>> 0; x ^= x >>> 16; return (x >>> 0) / 4294967296; };
}
const outfits = capMap(new Map(), 256);
function dress(id) {
  let o = outfits.get(id);
  if (o) return o;
  const f = actorOutfit(rand(id)), c = (rgb) => lin('#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''));
  const col = { [ACTOR_MAT.skin]: c(f.skin), [ACTOR_MAT.coat]: c(f.coat), [ACTOR_MAT.legs]: c(f.legs), [ACTOR_MAT.shoes]: c(f.shoes), [ACTOR_MAT.hair]: c(f.hair),
    [ACTOR_MAT.eyes]: [0.02, 0.02, 0.025], [ACTOR_MAT.lips]: c(f.face?.lip || f.skin).map((x) => x * 0.8) };
  const surf = { [ACTOR_MAT.skin]: MAT.SATIN, [ACTOR_MAT.coat]: [MAT.CLOTH, MAT.SATIN, MAT.LEATHER, MAT.GLOSS, MAT.METAL][f.mat[0]] ?? MAT.CLOTH,
    [ACTOR_MAT.legs]: [MAT.CLOTH, MAT.SATIN, MAT.LEATHER, MAT.GLOSS, MAT.METAL][f.mat[1]] ?? MAT.CLOTH, [ACTOR_MAT.shoes]: MAT.LEATHER,
    [ACTOR_MAT.hair]: MAT.SATIN, [ACTOR_MAT.eyes]: MAT.GLOSS, [ACTOR_MAT.lips]: MAT.SATIN };
  o = { col, surf };
  outfits.set(id, o);
  return o;
}

// ── The close-up figure ─────────────────────────────────────────────────────────────────────────────
const SURF = [MAT.CLOTH, MAT.SATIN, MAT.LEATHER, MAT.GLOSS, MAT.METAL];
const hexOf = (rgb) => '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const looks = capMap(new Map(), 256);
// 0..255 sRGB, as actorOutfit's palettes are
const GEAR_LEATHER = [[52, 36, 26], [30, 26, 24], [86, 58, 36], [42, 42, 46], [70, 46, 30]];
const GEAR_PADS = [[38, 40, 44], [62, 64, 68], [30, 30, 32], [70, 58, 44]];
const SHIRTS = [[200, 196, 184], [150, 160, 170], [120, 60, 50], [90, 110, 90], [60, 70, 96]];
// The Thornwarren's: reds and earth for the cloth (the Actor Lab's order dress), skin tints and amber
// eyes from the changes, pigment for the marks (ash, ochre, the order's green, old blood) and linen
// for the wraps
// the accent a person's mutations share (gl/figure-hd.js uMutC): teal, violet, amber, jade, coral, cobalt
const MUT_ACCENT = [[40, 170, 170], [140, 90, 210], [235, 160, 40], [60, 180, 110], [240, 110, 90], [60, 110, 220]];
const WILD = {
  cloak: [[150, 34, 30], [120, 26, 30], [170, 50, 34], [100, 22, 34]],
  tunic: [[120, 96, 64], [96, 80, 60], [140, 110, 70], [80, 64, 50], [110, 70, 50]],
  legs: [[60, 36, 30], [44, 30, 28], [70, 52, 36]],
  shoes: [[50, 34, 24], [40, 30, 26]],
  hair: [[120, 20, 60], [90, 16, 30], [30, 18, 20], [160, 60, 40], [22, 18, 16]],
  tint: [[196, 120, 120], [160, 128, 170], [150, 150, 120], [200, 140, 110]],
  iris: [[220, 150, 40], [200, 190, 60], [230, 110, 40]],
  mark: [[150, 146, 140], [170, 80, 40], [106, 176, 76], [120, 24, 24]],
  wrap: [[170, 150, 110], [140, 120, 90], [120, 110, 96]],
  horn: [[214, 200, 170], [170, 150, 120], [120, 100, 80]],
};
// What a person looks like close up, off their id: the mesh's key and the shader's colours, linear,
// by figure.js slot.
// `dress` is how their order dresses them in a room ('wildblood', or nothing for the city's own).
// `sex` picks the face and build a sculpted person rolls from; without one it's the roll's. `figure` is
// what's been settled for them (an NPC's flags.figure, docs/flags-keys.md), and beats any roll.
// `wear` is what they're dressed for where no look was authored for it (plugins/roomstage dressedAs): an
// occasion and a temperature band, which client/shared/comfort.js wearFor turns into a change of clothes.
// A settled look arrives as a new object with every `room_people`, so its text is kept by the object.
const figSigs = new WeakMap();
const figSig = (fg) => { let s = figSigs.get(fg); if (s === undefined) { s = JSON.stringify(fg); figSigs.set(fg, s); } return s; };
// How hard a life shows on somebody (gl/figure-hd.js uGrit): 0 clean, about 0.5 worn, 1 hardened. A settled look
// names it (flags.figure.grit); otherwise it rolls off slot 141: four in ten clean, four worn, two hardened, a soft
// face a little cleaner.
// A woman in a dress wears dress sandals (figure.js sandalMesh) about half the time, more often the dressier the
// cut, and never to bed, round the house or in the bath. A settled look names its own (flags.figure.boots:
// 'sandal', 'steeltoe', or false for the ordinary boot).
const SANDAL_ODDS = { knitdress: 0.3, shift: 0.45, wrap: 0.45 };
function sandalFor(may, cut, wr, r) {
  // a trip to the beach: everybody in flat sandals, men and women alike (plugins/roomstage dressedAs, wear.beach)
  if (wr?.beach) return { boots: 'sandal_flat' };
  if (!may || !cutIsDress(cut) || (wr && (wr.occasion === 'sleep' || wr.occasion === 'home' || wr.occasion === 'bath'))) return {};
  return r < (SANDAL_ODDS[cut] ?? 0.6) ? { boots: 'sandal' } : {};
}
function gritOf(R, fg, soft) {
  if (fg && fg.grit !== undefined) return Math.max(0, Math.min(1, +fg.grit || 0));
  const r = R(141), g = r < 0.4 ? 0.12 * (r / 0.4) : r < 0.8 ? 0.35 + 0.3 * ((r - 0.4) / 0.4) : 0.75 + 0.25 * ((r - 0.8) / 0.2);
  return Math.round(g * (soft ? 0.7 : 1) * 20) / 20;
}
// What a cap can carry on its crown's front (flags.figure.hat_badge), painted by gl/figure-hd.js (uBadge, 1 on)
export const HAT_BADGES = ['bird'];
const FABRIC_NAMES = Object.keys(FIG_FABRIC);
// uBadge for a club's crest, which gl/figure-hd.js samples from a texture of it
export const HAT_CLUB = 9;
function lookOf(id, level, dress = '', sculpt = false, sex = '', figure = null, wear = null) {
  // (a settled skin may be one of the MORPHEX's tones by name, 'olive', as well as a colour: morphex-catalog.js SKIN_RGB)
  const fg0 = sculpt ? figure : null, fg = fg0 && typeof fg0.skin === 'string' ? { ...fg0, skin: SKIN_RGB[fg0.skin] } : fg0, wr = wear && dress !== 'wildblood' && (wear.occasion || wear.feel || wear.change || wear.beach) ? wear : null;
  // the look itself is in the key: somebody changing for work or for bed is a different look, not a stale one
  const k = id + '|' + level + '|' + dress + (sculpt ? '|s' + sex + (globalThis.__figureMature ? '|M' : '') : '') + (fg0 ? '|f' + figSig(fg0) : '') + (wr ? '|w' + (wr.occasion || '') + (wr.feel || 0) + (wr.change ? 'c' + wr.change : '') + (wr.beach ? 'B' : '') : '');
  let o = looks.get(k);
  if (o) return o;
  const R = rand(id), pickOf = (list, j) => list[Math.min(list.length - 1, Math.floor(R(j) * list.length))];
  const fr = actorOutfit(R), c = (rgb) => lin(hexOf(rgb)), wild = dress === 'wildblood';
  const f0 = fg ? { ...fr, cut: fg.cut ?? fr.cut, coat: fg.top ?? fr.coat, legs: fg.legs ?? fr.legs, shoes: fg.shoes ?? fr.shoes, skin: fg.skin ?? fr.skin, hair: fg.hair ?? fr.hair, mat: fg.top ? [0, 0, 2] : fr.mat,
    face: { ...fr.face, iris: fg.iris ?? fr.face?.iris, layout: fg.layout ?? fr.face?.layout } } : fr;
  // a Wildblood's from the town's own palettes, the skin tinted, the eyes gone amber
  const f = wild ? { ...f0, cut: 'tunic', coat: pickOf(WILD.tunic, 26), legs: pickOf(WILD.legs, 27), shoes: pickOf(WILD.shoes, 28), hair: pickOf(WILD.hair, 29),
    skin: f0.skin.map((v, j) => v * 0.55 + pickOf(WILD.tint, 30)[j] * 0.45), mat: [0, 0, 2], face: { ...f0.face, iris: pickOf(WILD.iris, 31), hairStyle: pickOf([3, 2, 3, 0, 4], 32) } } : { ...f0 };
  // a sculpted person: head shape, build and age off the same rand, slots 46 and 52 to 53. The soft
  // head is a woman's, and takes a woman's build and hair.
  // their own face on that head (client/shared/face-roll.js): the fine sliders rolled off the id for a look that's
  // rolled or read from words; a settled look's and a player's are their own, and `tune` on any look wins
  const faceTune = !sculpt ? '' : fg?.tune ? String(fg.tune) : !fg || fg.text ? faceRoll(R) : '';
  const sculptHead = !sculpt ? 0 : fg?.head ?? (sex === 'female' ? SOFT_HEADS[Math.floor(R(46) * SOFT_HEADS.length) % SOFT_HEADS.length] : sex === 'male' ? HARD_HEADS[Math.floor(R(46) * HARD_HEADS.length) % HARD_HEADS.length] : Math.min(3, Math.floor(R(46) * 4))), soft = softHead(sculptHead), br = R(52);
  // dressed for the occasion and the temperature: another cut in their own colour, in plain cloth, and the
  // bottoms, hat and scarf to go with it. Slots 120 and 121.
  const wardrobe = wardrobeOf(R, fg, soft, f.cut);
  let ch = {};
  if (wr) {
    ch = wearFor({ cut: f.cut, ...wardrobe }, { occasion: wr.occasion, feel: wr.feel, change: wr.change || 0, female: soft || sex === 'female' }, R(120), R(121));
    if (ch.cut) { f.cut = ch.cut; f.mat = [0, f.mat[1], f.mat[2]]; }
    for (const key of ['bottoms', 'hat', 'scarf']) if (key in ch) wardrobe[key] = ch[key];
  }
  const build = !sculpt ? 'average' : fg?.build ? fg.build : soft ? 'woman' : br < 0.84 ? 'average' : br < 0.95 ? 'older' : 'hunched';
  // their weight, ectomorph to endomorph, in tenths so people share meshes: most near the middle, the old a
  // little heavier. Slots 56 and 57. A settled look without one keeps the base body.
  // a look read off an NPC's own words (client/shared/figure-text.js, `text`) only says what the words say: the rest rolls
  const weight = !sculpt ? null : fg && !fg.text ? fg.weight ?? null : fg?.weight ?? Math.round(Math.min(1, (R(56) + R(57)) / 2 + (build === 'older' ? 0.15 : 0)) * 10) / 10;
  // how old the face is (client/shared/face-roll.js ageRoll): whoever rolls old is 0.6 to 1, as ever; everybody else is
  // 0 to 0.45, most of them near 0, where they were all 0. `bodyAge` is what the body goes by, which is as it was:
  // only the old lose muscle to it.
  const oldRoll = sculpt && (build === 'older' || R(53) < 0.1);
  const age = fg?.age ?? (sculpt ? ageRoll(oldRoll, R(54)) : 0), bodyAge = fg?.age ?? (oldRoll ? age : 0);
  // how muscled they are (client/shared/physique.js): the roll, leaning the way their words or their work say
  // (`physique`). A settled look may name either; one that names only its tone keeps the amount its weight has.
  const unit = (v) => Math.round(Math.max(0, Math.min(1, +v || 0)) * 10) / 10;
  const roll = sculpt && (fg?.muscle == null || fg?.mass != null) ? physiqueRoll(R, { lean: fg?.physique, female: soft, age: bodyAge, weight }) : null;
  const tone = !sculpt ? null : fg?.muscle != null ? unit(fg.muscle) : roll.muscle, mass = !sculpt ? null : fg?.mass != null ? unit(fg.mass) : fg?.muscle != null ? null : roll.mass;
  // the frame under it (client/shared/frame.js): rolled for a look read from words, as named on a settled one
  const fr0 = !sculpt || wild ? null : !fg || fg.text ? frameRoll(R, { lean: fg?.frame, female: soft, weight, mass, age, stoop: fg?.stoop ?? null, hunch: SCULPT_BUILDS[build]?.hunch || 0 }) : null, frame = fr0 ? fr0.frame : sculpt && fg?.frame ? frameNamed(fg.frame, soft) : '';
  // what each is made of (figure.js figureFabric), slots 60 to 62; a settled look may name them
  const fb = figureFabric([R(60), R(61), R(62)], f.cut, wild), g0 = figureGear(R), named = (k0) => k0 in ch || (!!fg && k0 in fg && fg[k0] != null);
  let fit = { fabric_top: fg?.fabric_top ?? fb.top, fabric_legs: fg?.fabric_legs ?? fb.legs, fabric_shoes: fg?.fabric_shoes ?? fb.shoes, shirt: fg?.shirt ?? pickOf(SHIRTS, 33), boots: fg?.boots,
    gear: wild ? { belt: true, strap: g0.strap, pouch: true, pads: false, gloves: false } : fg?.gear === false ? { belt: false } : fg?.gear && typeof fg.gear === 'object' ? { ...g0, ...fg.gear } : g0 };
  // what rolled goes with the rest of it and with their work (client/shared/outfit-rules.js); a settled look is as it was written
  if (sculpt && !wild && (!fg || fg.text)) {
    const cloth = (v) => FABRIC_NAMES[v] ?? v;
    fit = outfitOf(R, { ...fit, ...wardrobe, fabric_top: cloth(fit.fabric_top), fabric_legs: cloth(fit.fabric_legs), fabric_shoes: cloth(fit.fabric_shoes), cut: f.cut, top: f.coat, legs: f.legs, shoes: f.shoes },
      { named, carries: fg?.gear && typeof fg.gear === 'object' ? fg.gear : null, wears: fg?.wears || null, female: soft, age, occasion: wr?.occasion || '' });
    f.mat = [SMART.has(f.cut) || f.coat !== fit.top ? 0 : f.mat[0], SMART.has(f.cut) || f.legs !== fit.legs ? 0 : f.mat[1], f.mat[2]];
    f.coat = fit.top; f.legs = fit.legs; f.shoes = fit.shoes;
    for (const k0 of ['bottoms', 'hat', 'scarf']) if (k0 in wardrobe) wardrobe[k0] = fit[k0];
  }
  // sculpted, nothing below the waist is paler than worn denim: the eye belongs on the face and jacket
  if (f.cut === 'strapwrap' && !fg?.top) f.coat = [226, 222, 212];
  // an underwear set's bottoms are its top's colour (figure.js FIGURE_CUTS legs)
  // (a one-piece, the vat suit, is one cloth top to toe: its legs keep the top's colour and aren't darkened)
  const whole = /^vatsuit/.test(f.cut || '');
  const legs0 = (FIGURE_CUTS[f.cut]?.legs && !fg?.legs) || whole ? c(f.coat) : c(f.legs), legK = sculpt && !FIGURE_CUTS[f.cut]?.legs && !whole ? Math.min(1, 0.05 / Math.max(1e-3, (legs0[0] + legs0[1] + legs0[2]) / 3)) : 1;
  // sculpted skin is warmed and deepened; dark skin is lifted instead, or its planes go to mud
  const skin0 = c(f.skin), dk = Math.max(0, Math.min(1, (0.14 - (skin0[0] + skin0[1] + skin0[2]) / 3) / 0.1));
  const skin = skin0.map((v, j) => v * (sculpt && !fg?.skin ? [0.82, 0.68, 0.58][j] + ([1.12, 1.0, 0.94][j] - [0.82, 0.68, 0.58][j]) * dk : 1)), top = c(f.coat), legs = legs0.map((v, j) => v * legK * (sculpt && !whole ? [0.96, 1, 1.08][j] : 1)), shoes = c(f.shoes), grey = greyAt(age), hair = c(f.hair).map((v) => (sculpt && !fg?.hair ? v * 0.3 * (1 - grey) + (v * 0.1 + 0.22 * age) * grey : v));   // (grey by degrees from 0.35: any age at all used to turn it)
  const col = new Float32Array(60), surf = new Float32Array(20).fill(MAT.SKIN);
  const put = (slot, rgb, m) => { col.set(rgb, slot * 3); surf[slot] = m; };
  // skin is matte: the comic manner has no sheen on a face (gl/figure-hd.js)
  put(FIG_SLOT.skin, skin, MAT.MATTE); put(FIG_SLOT.face, skin, MAT.MATTE); put(FIG_SLOT.ear, skin, MAT.MATTE); put(FIG_SLOT.neck, skin, MAT.MATTE);
  put(FIG_SLOT.top, top, SURF[f.mat[0]] ?? MAT.CLOTH); put(FIG_SLOT.collar, top, SURF[f.mat[0]] ?? MAT.CLOTH);
  put(FIG_SLOT.legs, legs, SURF[f.mat[1]] ?? MAT.CLOTH); put(FIG_SLOT.shoes, shoes, SURF[f.mat[2]] ?? MAT.LEATHER);
  const fab = new Float32Array(20);
  const FAB_SURF = { [FIG_FABRIC.leather]: MAT.LEATHER, [FIG_FABRIC.rubber]: MAT.GLOSS, [FIG_FABRIC.quilt]: MAT.SATIN };
  const fabOf = (slot, kind) => { const k = FIG_FABRIC[kind] ?? kind; fab[slot] = k; if (FAB_SURF[k] != null) surf[slot] = FAB_SURF[k]; };
  fabOf(FIG_SLOT.top, fit.fabric_top); fabOf(FIG_SLOT.collar, fit.fabric_top);
  fabOf(FIG_SLOT.legs, fit.fabric_legs); fabOf(FIG_SLOT.shoes, fit.fabric_shoes);
  if (fb.cloak != null) fabOf(FIG_SLOT.cloak, fb.cloak);
  put(FIG_SLOT.hair, hair, MAT.SATIN); put(FIG_SLOT.card, hair, MAT.SATIN);
  put(FIG_SLOT.eye, skin, MAT.MATTE); put(FIG_SLOT.lid, skin, MAT.MATTE);
  // the gear's leather and the pads, from a short list each, and the gloves'
  const leather = c(pickOf(GEAR_LEATHER, 23)), pad = c(pickOf(GEAR_PADS, 24)), glove = c(pickOf(GEAR_LEATHER, 25));
  put(FIG_SLOT.gear, leather, MAT.LEATHER); put(FIG_SLOT.pad, pad, MAT.SATIN);
  // a shirt under a vest, a cloak, horn and bone, and the one blue a Wildblood wears: salvage
  put(FIG_SLOT.shirt, c(fit.shirt), MAT.CLOTH); put(FIG_SLOT.cloak, c(pickOf(WILD.cloak, 34)), surf[FIG_SLOT.cloak] === MAT.LEATHER ? MAT.LEATHER : MAT.CLOTH);
  put(FIG_SLOT.horn, c(pickOf(WILD.horn, 35)), MAT.SATIN); put(FIG_SLOT.salvage, c([58, 110, 190]), MAT.GLOSS);
  // a hat in the shoes' colour, unless the look names its own (`hat_col`, plain cloth); a woolly or a felt one in cloth
  // of its own, not the shoes' leather, which put a hard glint on a beanie;
  // a pair of glasses' frames in theirs (`glasses`)
  if (fg?.hat_col) put(FIG_SLOT.hat, c(fg.hat_col), MAT.CLOTH);
  else if (sculpt && HAT_CLOTH[wardrobe.hat] != null) { put(FIG_SLOT.hat, shoes, MAT.CLOTH); fab[FIG_SLOT.hat] = HAT_CLOTH[wardrobe.hat]; }
  else { put(FIG_SLOT.hat, shoes, surf[FIG_SLOT.shoes]); fab[FIG_SLOT.hat] = fab[FIG_SLOT.shoes]; }
  // a chain round the neck (`chain`, its colour) shares the frames' slot: a pair of glasses keeps theirs
  put(FIG_SLOT.specs, c(Array.isArray(fg?.glasses) ? fg.glasses : Array.isArray(fg?.chain) ? fg.chain : [30, 32, 38]), MAT.GLOSS);
  // a football helmet's face mask is in the frames' slot too: the card's white metal (gl/item-models.js helmet)
  // and its red crown is in the salvage slot (figure.js footballHelmet), the card's red
  if (fg?.hat === 'football') { put(FIG_SLOT.specs, c([232, 232, 234]), MAT.METAL ?? MAT.GLOSS); put(FIG_SLOT.salvage, c([196, 52, 36]), MAT.SATIN); }
  // a bike helmet's lip, ear cups and strap are black rubber, and the light on its crown a lit red (figure.js motoHelmet)
  // a leather helmet is leather, its odd panels a darker cream in the salvage slot and its stitching dark thread in
  // the frames' slot (figure.js leatherHelmet)
  if (fg?.hat === 'leather') { put(FIG_SLOT.hat, c(fg.hat_col || [226, 221, 205]), MAT.LEATHER); put(FIG_SLOT.salvage, c([206, 197, 176]), MAT.LEATHER); put(FIG_SLOT.specs, c([58, 50, 44]), MAT.CLOTH); }
  if (fg?.hat === 'moto') { put(FIG_SLOT.specs, c([22, 22, 24]), MAT.SATIN); put(FIG_SLOT.salvage, c([236, 40, 34]), MAT.GLOSS); }
  // a rolled style, and on a close-up half the time one of the cuts that stands in for it (figure.js CUTS_OF_BASE), so
  // the street, which draws the cut as its base, still dresses them alike
  const base0 = soft ? pickOf([3, 3, 1, 4], 55) : f.face?.hairStyle ?? 0, alt = CUTS_OF_BASE[base0] || [base0];
  const style = fg?.hair_style ?? (sculpt && R(75) < 0.5 ? alt[1 + Math.floor(R(76) * (alt.length - 1)) % Math.max(1, alt.length - 1)] ?? base0 : base0);
  const gear = fit.gear;
  // their changes, a Gift asked for or a Lesson not (docs/lore-wildblood.md): one or two each
  // (a settled look can name what's grown on them instead, flags.figure.grown: { thorn: true, vine: true, horns: true })
  const body = fg?.grown ? { ...fg.grown, ...(fg.grown.vine ? { vine: 1 } : {}) } : wild ? { mighty: R(36) < 0.35 ? (R(37) < 0.5 ? 'L' : 'R') : '', thorn: R(38) < 0.3, horns: R(39) < 0.3, claws: R(40) < 0.35, teeth: R(41) < 0.6, goggles: R(42) < 0.25 } : null;
  if (body && !fg?.grown && !body.mighty && !body.thorn && !body.horns && !body.claws) body.claws = true;
  // their mutations (figure.js MUTATION_LOOK): a Wildblood rolls one or two, slots 63 to 65; a settled
  // look names its own (flags.figure.mutations), which replace the roll
  const muts = fg?.mutations || figure?.mutations || (wild && !fg?.grown ? wildMutations([R(63), R(64), R(65)]) : []), ml = mutationLook(muts);
  const bodyM0 = Object.keys(ml.body).length ? { ...(body || {}), ...ml.body } : body;
  // built, not grown: a robot's body, eye booms and spidery fingers (flags.figure.robot, .stalks, .spindly)
  const bodyM = fg?.stalks || fg?.spindly || fg?.robot ? { ...(bodyM0 || {}), ...(fg.stalks ? { stalks: true } : {}), ...(fg.spindly ? { spindly: true } : {}), ...(fg.robot ? { robot: true } : {}) } : bodyM0;
  // a sculpted face's brows, mouth and facial hair: slots 47 to 51
  let fw = R(47) * FACIAL_ROLL.reduce((n, c) => n + c[1], 0), rolled = 'clean';
  for (const c of FACIAL_ROLL) { fw -= c[1]; if (fw <= 0) { rolled = c[0]; break; } }
  const fl = facialLook(!sculpt || soft ? 'clean' : fg && !fg.text ? fg.facial ?? (fg.beard ? 'stubble' : 'clean') : fg?.facial ?? rolled);
  // freckles, moles and makeup (face-marks.js): what the look names, and for a look that's rolled or read from words,
  // the id's roll (client/shared/face-roll.js marksRoll). A makeup that's named sets the lips too; a rolled one
  // leaves them as the face's layout had them.
  const rollsFace = sculpt && (!fg || fg.text), mr = rollsFace ? marksRoll(R, { female: soft, skin: f.skin, made: (f.face?.makeup ?? 0) > 0.5 }) : null;
  const made = sculpt && fg?.makeup != null && MAKEUP[fg.makeup] ? MAKEUP[fg.makeup] : null;
  const mk = !sculpt ? null : { freckles: fg?.freckles ?? mr?.freckles ?? 0, moles: fg?.moles ?? mr?.moles ?? 0, makeup: fg?.makeup != null ? (MAKEUP[fg.makeup] ? fg.makeup : '') : mr?.makeup || '' };
  o = {
    // a cap's badge: a drawing of its own (HAT_BADGES), or any other name is a club whose crest it wears, from the
    // league's own drawing (club-crest.js), `hat_badge_sport` its league (Deadball's, 'baseball', by default)
    print: fg?.print || '', badge: !sculpt || !fg?.hat_badge ? 0 : HAT_BADGES.includes(fg.hat_badge) ? HAT_BADGES.indexOf(fg.hat_badge) + 1 : HAT_CLUB,
    badgeClub: sculpt && fg?.hat_badge && !HAT_BADGES.includes(fg.hat_badge) ? { name: String(fg.hat_badge), sport: fg.hat_badge_sport || 'baseball' } : null,
    // a cap's front panels and the underside of its brim in their own colours (hat_front, hat_under), or -1 for none
    scarfC: new Float32Array(fg?.scarf_col ? c(fg.scarf_col) : [-1, -1, -1]), hatF: new Float32Array(sculpt && fg?.hat_front ? c(fg.hat_front) : [-1, -1, -1]), hatU: new Float32Array(sculpt && fg?.hat_under ? c(fg.hat_under) : [-1, -1, -1]), tat: fg?.tat || 0, tatArt: fg?.tat_art || 0, tatCol: new Float32Array(c(fg?.tat_ink || [12, 12, 16])), mut: ml.paint, mutCol: new Float32Array(c(fg?.mut_accent ?? pickOf(MUT_ACCENT, 69))), key: { cut: f.cut, style, level, gear, body: bodyM, sculpt, head: sculptHead, ...(sculpt && level === 'hd' ? { faceHd: true } : {}), ...(faceTune ? { tune: faceTune } : {}), ...(sculpt && fg?.mis ? { mis: String(fg.mis) } : {}), ...(sculpt && fg?.shape ? { shape: String(fg.shape) } : {}), ...(frame ? { frame } : {}), ...(sculpt && fg?.under ? { under: String(fg.under) } : {}), spikes: sculpt ? Math.round(Math.max(0, Math.min(1, +fg?.spikes || 0)) * 10) / 10 : 0, build, weight, ...(sculpt ? proportionOf(R, fg, SCULPT_BUILDS[build]) : {}), beard: fl.beardMesh, prop: sculpt ? propKey(fg?.props) : '', bust: !sculpt ? null : fg?.bust ?? fr0?.bust ?? (soft ? Math.round((0.15 + 0.7 * R(70)) * 10) / 10 : null), groin: sculpt && (globalThis.__figureMature || (!soft && fg?.wear?.legs === false)) ? (soft ? 'f' : 'm') : '', ...wardrobe, ...(sculpt && fg?.glasses ? { specs: 1 } : {}), ...(sculpt && fg?.chain ? { chain: 1 } : {}), ...(sculpt && typeof fg?.slung === 'string' && fg.slung ? { slung: fg.slung } : {}), ...(sculpt && FIGURE_CUTS[f.cut]?.top.hem < 0.81 && (fg?.tear || fab[FIG_SLOT.top] === FIG_FABRIC.rag) ? { tear: 1 + Math.floor(R(81) * 4) } : {}), ...(sculpt && +fg?.fan > 0 ? { fan: Math.round(Math.min(1, +fg.fan) * 10) / 10 } : {}), ...(sculpt && ['steeltoe', 'sandal', 'sandal_flat', 'slide', 'dress', 'trainer', 'bare'].includes(fit.boots) ? { boots: fit.boots } : sandalFor(sculpt && soft && fg?.boots !== false, f.cut, wr, R(77))), ...(sculpt && (fg?.apron === 'bib' || fg?.apron === 'waist') ? { apron: fg.apron } : {}), ...(sculpt && fg?.wear ? { wear: fg.wear } : {}), def: tone, mass, butt: !sculpt ? null : fg?.butt ?? fr0?.butt ?? (soft ? Math.round((0.15 + 0.75 * R(71)) * 10) / 10 : null) }, neck: fg?.neckline || null, slit: fg?.slit || null, age, col, portrait: sculpt && portraitOk(fg?.portrait) ? fg.portrait : '', beardA: fl.beardA, beardB: fl.beardB, faceV: new Float32Array([fg?.brow ?? (soft ? 0.5 : 0.75 + 0.55 * R(48)), fg?.mouth ?? 0.88 + 0.22 * R(49), fg?.beard ?? fl.stubble * (0.8 + 0.4 * R(51)), soft ? 1 : 0]), smile: fg?.smile || 0, trim: new Float32Array(fg?.trim ? c(fg.trim) : [0.02, 0.02, 0.02]), tie: new Float32Array(fg?.tie ? c(fg.tie) : [-1, -1, -1]), surf, fab, gloves: gear.gloves, glove: new Float32Array(glove),
    wild, grit: sculpt ? gritOf(R, fg, soft) : 0, mark: Math.floor(R(43) * 4), markCol: new Float32Array(c(pickOf(WILD.mark, 44))), wrapCol: new Float32Array(c(pickOf(WILD.wrap, 45))),
    face: new Float32Array([f.face?.layout ?? 0, made ? made.lips : sculpt && !soft ? 0 : f.face?.makeup ?? 0, cutPaint(style), rand(id)(5) * 50]),
    marks: sculpt && mk ? marksOf({ ...mk, skin: skin.map(toSrgb), seed: Math.floor(R(244) * 16) }) : null,
    lip: new Float32Array(sculpt ? skin.map((v, j) => v * [0.8, 0.6, 0.55][j]) : c(f.face?.lip || f.skin)), lipstick: new Float32Array(c(made?.lip || f.face?.lipstick || f.skin)), iris: new Float32Array(c(f.face?.iris || [60, 40, 30])),
  };
  looks.set(k, o);
  return o;
}
// ── The street's crowd, dressed as the room dresses them ──────────────────────────────────────────
// The street draws people with the crowd body (actor3d.js, gl/actors.js), whose outfit is actorOutfit's shape in
// sRGB 0..255. `streetLook` is that outfit for a street token (`t`, `s`, `g` off server/engine/street-actors.js)
// with the colours, cut, hair and face taken from the close-up look the Room Stage and the TV draw the same person
// in, so a coat seen on the news is the coat on the pavement. Kept per token and look.
const toSrgb = (v) => Math.max(0, Math.min(255, Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055))));
const slotRgb = (col, slot) => [toSrgb(col[slot * 3]), toSrgb(col[slot * 3 + 1]), toSrgb(col[slot * 3 + 2])];
const SURF_CODE = new Map(SURF.map((m, i) => [m, i]));
const streetLooks = new Map();
// The close-up figure's own face for the crowd's (face-masks.js paintFaceMasks `own`, painted in face-worker.js):
// brow weight, mouth width, stubble, soft, the facial hair's shapes and a smile, rounded to a twentieth so people
// with near enough the same face share a painted cell. `ownKey` names the cell. Only a sculpted look has one.
const q20 = (v) => Math.round((+v || 0) * 20) / 20;
function ownFace(o) {
  if (!o.key.sculpt || !o.faceV) return {};
  const own = { brow: q20(o.faceV[0]), mouth: q20(o.faceV[1]), stubble: q20(o.faceV[2]), soft: o.faceV[3] > 0.5 ? 1 : 0,
    beardA: [...(o.beardA || [0, 0, 0, 0])].map((v) => (v > 0.5 ? 1 : 0)), beardB: [...(o.beardB || [0, 0, 0])].map((v) => (v > 0.5 ? 1 : 0)),
    smile: q20(o.smile), seed: Math.floor((o.face[3] || 0) * 20) };
  const ownKey = [o.face[0] | 0, own.brow, own.mouth, own.stubble, own.soft, own.beardA.join(''), own.beardB.join(''), own.smile, own.seed].join('|');
  return { own, ownKey };
}
export function streetLook(t, female = false, figure = null, wear = null) {
  const id = '#' + t, k = id + (female ? '|f' : '|m') + (figure ? '|' + figSig(figure) : '') + (wear ? '|w' + wear.occasion : '');
  let out = streetLooks.get(k);
  if (out) return out;
  if (streetLooks.size > 2048) streetLooks.clear();
  const o = lookOf(id, 'crowd', '', true, female ? 'female' : 'male', figure, wear), base = actorOutfit(rand(id)), col = o.col;
  const coat = slotRgb(col, FIG_SLOT.top), [r, g, b] = coat, luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  // The crowd's body is always in trousers. Shorts or a skirt leave leg bare close up, so its trousers lean toward the
  // skin by how much: the share of the leg between the hem and the boot's top (0.235 m) up to the hip (0.92 m).
  // A cut that sets its own legs (underwear, swimwear) cuts them short the same way, and a top that stops above
  // the waist (a bikini's) leaves the crowd's coat mostly skin.
  const CUT = FIGURE_CUTS[o.key.cut], B = FIGURE_BOTTOMS[o.key.bottoms];
  const hem = CUT && CUT.legs && CUT.legs.hem ? CUT.legs.hem : B ? (B.skirt ? B.skirt.hem : B.legs.hem) : 0;
  const topBare = CUT && CUT.top && CUT.top.hem > 1.1 ? 0.6 : 0;
  const bare = Math.max(0, Math.min(1, (hem - 0.235) / (0.92 - 0.235))) * 0.75;
  const legs0 = slotRgb(col, FIG_SLOT.legs), skin0 = slotRgb(col, FIG_SLOT.skin);
  out = { ...base, coat: topBare ? coat.map((v, j) => Math.round(v + (skin0[j] - v) * topBare)) : coat, legs: bare ? legs0.map((v, j) => Math.round(v + (skin0[j] - v) * bare)) : legs0, bare, shoes: slotRgb(col, FIG_SLOT.shoes), skin: slotRgb(col, FIG_SLOT.skin), hair: slotRgb(col, FIG_SLOT.hair),
    mat: [SURF_CODE.get(o.surf[FIG_SLOT.top]) ?? 0, SURF_CODE.get(o.surf[FIG_SLOT.legs]) ?? 0, SURF_CODE.get(o.surf[FIG_SLOT.shoes]) ?? 2],
    cut: o.key.cut,
    // the outfit's shape, for the crowd's own body of it (actor3d.js actorOutfitBody): colours stay above
    shape: { cut: o.key.cut, bottoms: o.key.bottoms || '', hat: o.key.hat || '' },
    // and the colours with no lean toward the skin: that body has the bare leg and arm itself
    coatOwn: coat, legsOwn: legs0,
    // the close-up figure's own head and the weight it's at, for the crowd's head (head-morph.js); -1 is the plain head
    head: o.key.sculpt ? o.key.head | 0 : -1, weight: o.key.weight ?? null,
    tone: Math.max(0, Math.min(5, Math.floor(luma * 1.9 * 6))),
    face: { ...base.face, layout: o.face[0] | 0, makeup: o.face[1], hairStyle: Math.min(5, cutBase(o.key.style | 0)), lip: [...o.lip].map(toSrgb), lipstick: [...o.lipstick].map(toSrgb), iris: [...o.iris].map(toSrgb), ...ownFace(o) },
    // what the close-up figure draws them with, for the street's own close-up level (glass/street-hd.js)
    hd: { id, sex: female ? 'female' : 'male', figure, wear } };
  streetLooks.set(k, out);
  return out;
}

// The lowest points of a figure's mesh in bind space (its soles), with their bones, to find how far
// a pose has to drop to stand on the floor.
const soles = new Map();
function solesOf(key) {
  const s = figureKey(key);
  if (soles.has(s)) return soles.get(s);
  const F = buildFigure(key), out = [];
  for (let v = 0; v < F.nv; v++) if (F.P[v * 3 + 1] < 0.012) out.push({ p: [F.P[v * 3], F.P[v * 3 + 1], F.P[v * 3 + 2]], b: [...F.B.subarray(v * 4, v * 4 + 4)], w: [...F.W.subarray(v * 4, v * 4 + 4)] });
  soles.set(s, out);
  return out;
}
// Every so many of a figure's mesh points, with their bones: enough to find the lowest of a body laid on a bed
// (figurePeople), a few centimetres apart over the whole skin.
const hulls = capMap(new Map(), 256);
function hullOf(key) {
  const s = figureKey(key);
  if (hulls.has(s)) return hulls.get(s);
  const F = buildFigure(key), out = [], step = Math.max(1, Math.floor(F.nv / 900));
  for (let v = 0; v < F.nv; v += step) out.push({ p: [F.P[v * 3], F.P[v * 3 + 1], F.P[v * 3 + 2]], b: [...F.B.subarray(v * 4, v * 4 + 4)], w: [...F.W.subarray(v * 4, v * 4 + 4)] });
  hulls.set(s, out);
  return out;
}
// How low the skin of a body laid on the floor by its clip comes, once posed (actor3d.js laidDown).
function lowestDown(key, S) {
  let lo = Infinity;
  for (const v of hullOf(key)) {
    let y = 0;
    for (let k = 0; k < 4; k++) { if (!v.w[k]) continue; const m = S[v.b[k]]; if (!m) continue; y += v.w[k] * (m[1] * v.p[0] + m[5] * v.p[1] + m[9] * v.p[2] + m[13]); }
    if (y < lo) lo = y;
  }
  return lo;
}
// How far a laid body's lowest skin is below its front-to-back zero once posed (placeOf: the bed's top is
// LIE_BACK under it), scaled about `piv` by `hk`.
const LIE_BACK = 0.12;
function lowestBack(key, S, piv, hk) {
  let lo = Infinity;
  for (const v of hullOf(key)) {
    let z = 0;
    for (let k = 0; k < 4; k++) { if (!v.w[k]) continue; const m = S[v.b[k]]; if (!m) continue; z += v.w[k] * (m[2] * v.p[0] + m[6] * v.p[1] + m[10] * v.p[2] + m[14]); }
    if (z < lo) lo = z;
  }
  return Number.isFinite(lo) ? piv[2] + hk * (lo - piv[2]) : -LIE_BACK;
}
const widen = (c) => (c && CLIP_DUR[c + 'Wide'] ? c + 'Wide' : c);
const CLIP_DUR = Object.fromEntries([...ACTOR_CLIPS, ...ACTOR_ROOM_CLIPS].map((c) => [c.name, c.dur]));
// How long a clip that plays once takes, in seconds; 0 for one that loops.
export const clipOnce = (name) => (ACTOR_ROOM_CLIPS.find((c) => c.name === name && c.once)?.dur || 0);
// The clip an act (client/shared/npc-acts.js) is for somebody standing, sitting or lying, or null.
const POSE_KEY = { stand: 'stand', sit: 'sit', lie: 'lie' };
export const actClip = (act, pose) => ACTOR_ACTS[act]?.[POSE_KEY[pose]] || null;
// How long an act plays before they go back to idling, in seconds: a clip that plays once, once; anything else a
// couple of its cycles, between eight seconds and fourteen.
export const clipHold = (name) => clipOnce(name) || Math.min(14, Math.max(8, 2 * (CLIP_DUR[name] || 6)));
// Seconds a clip's cycle takes.
export const clipDur = (name) => CLIP_DUR[name] || 6;
const NBONE = FIGURE_BONE_COUNT;
// figurePeople's bone scaled to somebody's height, one at a time
const HK_32 = new Float32Array(16), HK_64 = new Float64Array(16);
// The grown bones (figure.js FIGURE_XBONES), posed off their parents after the clip and the stance:
// each is its parent's skin matrix, then to its joint, turned, scaled, and back from where it was modelled.
const XPARENT = FIGURE_XBONES.map((x) => FIGURE_BONE[x.parent]);
const mul4 = (a, b) => multiply(a, b);
// Ry · Rx · Rz, column-major, scaled by k
function turn4(yaw, pitch, roll, k) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(pitch), sx = Math.sin(pitch), cz = Math.cos(roll), sz = Math.sin(roll);
  const m = [cy * cz + sy * sx * sz, cx * sz, -sy * cz + cy * sx * sz, 0, -cy * sz + sy * sx * cz, cx * cz, sy * sz + cy * sx * cz, 0, sy * cx, -sx, cy * cx, 0, 0, 0, 0, 1];
  for (let i = 0; i < 11; i++) if (i % 4 !== 3) m[i] *= k;
  return m;
}
// an affine 4×4's inverse (column-major)
function inv4(m) {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], k = m[10];
  const A = e * k - f * h, Bq = -(d * k - f * g), C = d * h - e * g, det = a * A + b * Bq + c * C || 1e-9;
  const i00 = A / det, i01 = -(b * k - c * h) / det, i02 = (b * f - c * e) / det;
  const i10 = Bq / det, i11 = (a * k - c * g) / det, i12 = -(a * f - c * d) / det;
  const i20 = C / det, i21 = -(a * h - b * g) / det, i22 = (a * e - b * d) / det;
  const tx = m[12], ty = m[13], tz = m[14];
  return [i00, i10, i20, 0, i01, i11, i21, 0, i02, i12, i22, 0, -(i00 * tx + i01 * ty + i02 * tz), -(i10 * tx + i11 * ty + i12 * tz), -(i20 * tx + i21 * ty + i22 * tz), 1];
}
const T4 = (p) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p[0], p[1], p[2], 1];
// a second head blinks on its own clock
const blinkOf = (t, R0) => { const every = 4.1 + 2.3 * R0(67), b = (t + R0(68) * 9) % every; return b < 0.16 ? Math.sin((b / 0.16) * Math.PI) : 0; };
const hash1 = (n) => { const x = Math.sin(n) * 43758.5453; return x - Math.floor(x); };
function growBones(S, t, seed) {
  const out = S.slice();
  FIGURE_XBONES.forEach((x, i) => {
    if (x.move === 'girdle' || x.move === 'stalk') return; // shoulderGirdle and stalkBones set these
    let yaw = x.yaw || 0, pitch = x.pitch || 0, roll = x.roll || 0;
    if (x.move === 'look') {
      // a second head looks about on its own clock: a glance every couple of seconds, eased
      const u = t + seed * 5, g = Math.floor(u / 2.4), e = Math.min(1, (u % 2.4) / 0.35), k = e * e * (3 - 2 * e);
      const was = hash1(g * 12.9898 + seed * 78.2) - 0.5, now = hash1((g + 1) * 12.9898 + seed * 78.2) - 0.5;
      yaw += (was + (now - was) * k) * 1.1; pitch = 0.06 * Math.sin(t * 0.7 + seed) - 0.05;
    } else if (x.move === 'sway') {
      roll += x.amp * Math.sin(t * 0.9 + x.ph + seed * 6); pitch += x.amp * 0.7 * Math.sin(t * 0.63 + x.ph * 1.3 + seed * 4);
    } else if (x.move === 'flap') {
      yaw += 0.07 * Math.sin(t * 0.8 + seed) * Math.sign(x.at[0]);
    }
    if (x.move === 'copy') {
      // the source bone's motion relative to its own parent, laid on this one: a root is also moved
      // from where it was modelled to where it sits, and turned there
      const si = FIGURE_BONE[x.src], sp = FIGURE_BONES[si][1], rel = mul4(inv4(out[sp]), out[si]);
      const off = x.from ? mul4(mul4(T4(x.at), turn4(yaw, pitch, roll, 1)), T4(x.from.map((v) => -v))) : null;
      out[FIGURE_BONES.length + i] = mul4(out[XPARENT[i]], off ? mul4(off, rel) : rel);
      return;
    }
    const m = mul4(mul4(T4(x.at), turn4(yaw, pitch, roll, x.k || 1)), T4((x.from || x.at).map((v) => -v)));
    out[FIGURE_BONES.length + i] = mul4(out[XPARENT[i]], m);
  });
  return out;
}
// THE EYE ARMS (figure.js EYE_STALKS, flags.figure.stalks: the In Between's attendant). Twelve scoped eyes that mostly
// look at one thing together: whoever's watching (`body.watch`). On their own clocks a few at a time break off and scan
// the room, sweeping slowly, and come back. An arm's first segment swings part of the way toward what it's looking at
// (more on the hub's short ones than the back's long ones), its elbow points the scope straight at it, and its second
// segment telescopes out toward it, the big ones furthest. Each joint moves on a spring, critically damped, quick to
// get there and settled when it has. When an eye has settled on something new it hunts for focus: a shiver at the
// elbow, the telescope in and out a little, the iris narrowing and opening. Every few seconds an iris blinks.
//
// `body.wake` (0 to 1, freelook-view.js: the arrival's, cine-cam.js ARRIVAL_WAKE) is it coming into being:
//   0-0.15    it builds as a wireframe from its toes to its head and fills in chrome (gl/figure-hd.js uWake), every arm
//             folded and every lens dark
//   0.15-0.22 its neck lifts and the eyes come on one at a time, each flickering
//   0.2-0.34  as they come on the arms unfold and push straight out at you, every telescope run right out, and the neck
//             leans in to peer at you
//   0.34-0.6  the eyes look you over from different angles, the arms swinging round you while every scope stays on
//             you, travelling from your face down to your feet and back
//   0.6-0.72  they zoom in: every telescope runs right out and the irises close down
//   0.72-1    a closer examination, each scope hunting and shifting, before he speaks. Out of the arrival it's 1.
//
// It gives back the bones with the thirty-six arm bones posed, and on `look` each lens's light and iris for the shader
// (gl/figure-hd.js uLensG and uLensP). Nothing here is drawn or decided: it's how the head looks this frame.
const stalkMinds = new Map();
const STALK_ORDER = [5, 9, 1, 7, 0, 2, 10, 4, 8, 3, 11, 6];   // the order the eyes come on in
const HEAD_JOINT = [0, 1.53, 0.005];
const sm01 = (x) => { const k = Math.max(0, Math.min(1, x)); return k * k * (3 - 2 * k); };
const v3 = { norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] };
// the turn that takes unit `a` onto unit `b`, as a column-major 4×4
function turnOnto(a, b) {
  const c = v3.dot(a, b), x = v3.cross(a, b), s = Math.hypot(x[0], x[1], x[2]);
  if (s < 1e-6) return c > 0 ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] : turn4(Math.PI, 0, 0, 1);
  const k = [x[0] / s, x[1] / s, x[2] / s], C = 1 - c;
  return [c + k[0] * k[0] * C, k[1] * k[0] * C + k[2] * s, k[2] * k[0] * C - k[1] * s, 0,
    k[0] * k[1] * C - k[2] * s, c + k[1] * k[1] * C, k[2] * k[1] * C + k[0] * s, 0,
    k[0] * k[2] * C + k[1] * s, k[1] * k[2] * C - k[0] * s, c + k[2] * k[2] * C, 0, 0, 0, 0, 1];
}
// `a` turned toward `b` by at most `max` radians (both unit)
function within(a, b, max) {
  const c = Math.max(-1, Math.min(1, v3.dot(a, b))), ang = Math.acos(c);
  if (ang <= max) return b;
  const k = max / ang;
  return v3.norm([0, 1, 2].map((i) => a[i] * (1 - k) + b[i] * k));
}
const mixN = (a, b, k) => v3.norm([0, 1, 2].map((i) => a[i] * (1 - k) + b[i] * k));
const rotT = (R, v) => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[4] * v[0] + R[5] * v[1] + R[6] * v[2], R[8] * v[0] + R[9] * v[1] + R[10] * v[2]];
// a unit vector on a spring toward `want`, and a number on one
function springDir(E, key, want, dt, wn, z) {
  const d = E[key], vel = E[key + 'V'];
  for (let k = 0; k < 3; k++) { vel[k] += (wn * wn * (want[k] - d[k]) - 2 * z * wn * vel[k]) * dt; d[k] += vel[k] * dt; }
  E[key] = v3.norm(d);
}
function springNum(E, key, want, dt, wn, z) { E[key + 'V'] += (wn * wn * (want - E[key]) - 2 * z * wn * E[key + 'V']) * dt; E[key] += E[key + 'V'] * dt; }
const SCANNERS = 3;   // how many eyes at a time are off scanning the room
function stalkBones(S, body, t, seed, O, AX, AY, AZ, hk, look) {
  const out = S.slice(), w = Math.max(0, Math.min(1, body.wake ?? 1));
  // the head bowed until it's printed and its eyes come on, lifting as they do
  if (w < 1) {
    const bow = 0.42 * (1 - sm01((w - 0.15) / 0.2));
    out[FIGURE_BONE.head] = mul4(out[FIGURE_BONE.head], mul4(mul4(T4(HEAD_JOINT), turn4(0, bow, 0, 1)), T4(HEAD_JOINT.map((v) => -v))));
  }
  // where they're watching, in the skeleton's own space (placed by O + AX x + AY y + AZ z, scaled by hk)
  let you = null;
  if (Array.isArray(body.watch)) {
    const d = [0, 1, 2].map((r) => body.watch[r] - O[r]);
    you = [v3.dot(d, AX) / hk, v3.dot(d, AY) / hk, v3.dot(d, AZ) / hk];
    // waking, they scan you: from your face down to your feet and back up
    if (w > 0.34 && w < 0.6) you[1] -= (1.45 / hk) * (0.5 - 0.5 * Math.cos(((w - 0.34) / 0.26) * Math.PI * 2));
  }
  // a second thing to watch (body.watchAlt: you, while he points at the podium): every other eye stays on it
  let alt = null;
  if (Array.isArray(body.watchAlt)) { const d = [0, 1, 2].map((r) => body.watchAlt[r] - O[r]); alt = [v3.dot(d, AX) / hk, v3.dot(d, AY) / hk, v3.dot(d, AZ) / hk]; }
  // the neck leans: on top of the head's own turn to whoever's watching (lookAround), the neck swings a further share
  // of the way so the junction it carries points at them, once its eyes are on
  if (you && w > 0.2) {
    const Hm = out[FIGURE_BONE.head], hj = at(Hm, HEAD_JOINT), F = [0, 0.09, 1];
    const fwd = v3.norm([0, 1, 2].map((r) => Hm[r] * F[0] + Hm[4 + r] * F[1] + Hm[8 + r] * F[2])), to = v3.norm(you.map((v, k) => v - hj[k]));
    // (and while it peers at you, closer still)
    const R = turnOnto(fwd, within(fwd, mixN(fwd, to, (0.6 + 0.3 * sm01((w - 0.24) / 0.06)) * sm01((w - 0.2) / 0.06)), 0.75));
    out[FIGURE_BONE.head] = mul4(T4(hj), mul4(R, mul4(T4(hj.map((v) => -v)), Hm)));
  }
  let M = stalkMinds.get(body.id);
  if (!M || t < M.t - 1 || t - M.t > 2) {
    M = { t, tips: EYE_STALKS.map((e) => e.tip.slice()), eyes: EYE_STALKS.map((e) => ({ dirA: e.a.slice(), dirAV: [0, 0, 0], dirB: e.b.slice(), dirBV: [0, 0, 0], ext: 0, extV: 0, g: -1, since: t, mode: 'you' })) };
    stalkMinds.set(body.id, M);
  }
  const dt = Math.max(0, Math.min(0.05, t - M.t)); M.t = t;
  // which eyes are off scanning, this slot of the arms' shared clock: SCANNERS of them, never the big ones' leader
  const slot = Math.floor((t + seed * 11) / 3.7), scan = new Set();
  for (let k = 0, j = 0; k < 24 && scan.size < SCANNERS; k++, j++) { const i = 1 + Math.floor(hash1(slot * 7.77 + j * 3.31 + seed) * (EYE_STALKS.length - 1)); scan.add(i); }
  const N = EYE_STALKS.length, G = new Float32Array(N), P = new Float32Array(N), caps = new Array(N);
  for (const e of EYE_STALKS) {
    const E = M.eyes[e.i], i = e.i, big = e.parent === 'chest', boot = sm01((w - (0.15 + 0.005 * STALK_ORDER[i])) / 0.02), out2 = sm01((w - (0.16 + 0.005 * STALK_ORDER[i])) / 0.05);
    // the stages of the examination: looking you over from all round, zooming in, the closer look
    const push = w < 1 ? out2 * (1 - sm01((w - 0.32) / 0.04)) : 0, peer = sm01((w - 0.34) / 0.04) * (1 - sm01((w - 0.57) / 0.04)), zoom = sm01((w - 0.6) / 0.05) * (1 - 0.4 * sm01((w - 0.72) / 0.06)), exam = w < 1 ? sm01((w - 0.72) / 0.04) * (1 - sm01((w - 0.95) / 0.05)) : 0;
    const Pm = out[FIGURE_BONE[e.parent]], Pi = inv4(Pm);
    // the quip ("SEVERAL... in fact.", freelook-view.js arrivalQuip): every eye on you, the scanners called back too
    const quip = Math.max(0, Math.min(1, +body.quip || 0));
    // the delight ("Ahhh PERFECT!", freelook-view.js arrivalJoy, seconds since): each eye in turn, 45 ms apart,
    // springs out at you and bounces (an underdamped spring, so it overshoots and wobbles), held, then eased back
    const jt = body.joy == null || +body.joy < 0 ? -1 : +body.joy - 0.045 * STALK_ORDER[i];
    const joy = jt < 0 ? 0 : (1 - Math.exp(-5 * jt) * Math.cos(13 * jt)) * (1 - sm01((jt - 1.3) / 0.6));
    // a remark's eyes (freelook-view.js attFxNow): droop (they sag), roll (round and up), snub (anywhere but you), 0..1
    const droop = Math.max(0, Math.min(1, +body.droop || 0)), roll = Math.max(0, Math.min(1, +body.roll || 0)), snub = Math.max(0, Math.min(1, +body.snub || 0));
    const mode = !you ? 'scan' : w < 1 || quip > 0.05 || joy > 0.05 ? 'you' : snub > 0.5 ? 'scan' : scan.has(i) ? 'scan' : 'you';
    // the point it's looking at glides from one thing to the next (a spring on the point itself), so a change of
    // target is a turn of the head, never a snap; while waking it's the target itself, as the choreography wants
    let goal = you; // every eye stays on you while he gestures; only the head turns to what he points at
    // (an eye-roll: the point they look at swept round in a loop up over your head, each eye a little behind the last)
    if (goal && roll > 0) { const ph = (+body.rollT || 0) * 5.2 - 0.12 * STALK_ORDER[i], rr = 0.9 / hk; goal = [goal[0] + Math.sin(ph) * rr * roll, goal[1] + (0.6 / hk + Math.cos(ph) * rr) * roll, goal[2]]; }
    if (goal) {
      if (!E.aim || w < 1) { E.aim = goal.slice(); E.aimV = [0, 0, 0]; }
      else for (let k = 0; k < 3; k++) { E.aimV[k] += (6.25 * (goal[k] - E.aim[k]) - 5 * E.aimV[k]) * dt; E.aim[k] += E.aimV[k] * dt; }
    }
    if (mode !== E.mode) { E.mode = mode; E.since = t; }
    const age = t - E.since;
    // the target as a point in the parent's own frame; a scan is a slow sweep, a way to look in it
    let tB = null, wantA, wantB, reach;
    if (mode === 'you') {
      tB = at(Pi, E.aim || you);
      const toT = v3.norm(tB.map((v, k) => v - e.base[k]));
      wantA = within(e.a, mixN(e.a, toT, (big ? 0.32 : 0.5) + (big ? 0.5 : 0.45) * quip), (big ? 0.8 : 1.0) + 0.35 * quip);
      // looking you over: each arm swings out round you on its own path, its scope still on you
      if (peer > 0) { const ph = t * 0.9 + i * 0.52; wantA = within(e.a, mixN(wantA, v3.norm(e.a.map((v, k) => v + [Math.sin(ph) * 0.9, Math.cos(ph * 0.8) * 0.55, 0.25][k])), peer), 1.1); }
      reach = e.reach + (1 - e.reach) * Math.max(zoom, push, quip, 0.75 * joy);
      // sagging: each arm dropped toward its folded hang and the telescope run in, still looking up at you
      if (droop > 0) { wantA = mixN(wantA, v3.norm([e.a[0] * 0.7, big ? -0.6 : -0.75, e.a[2] * 0.5]), 0.6 * droop); reach *= 1 - 0.55 * droop; }
    } else {
      const ph = t * (0.35 + 0.07 * i) + i * 2.3;
      wantA = within(e.a, v3.norm(e.a.map((v, k) => v + [Math.sin(ph) * 0.6, Math.sin(ph * 0.7 + 1) * 0.35, 0.2][k])), 0.7);
      reach = 0.3 + 0.25 * Math.sin(ph * 0.5);
    }
    // folded: the first segment down and back, the second hanging, the telescope right in, until it unfolds
    const foldA = v3.norm([e.a[0] * 0.6, big ? -0.55 : -0.7, big ? -0.75 : e.a[2] * 0.4 - 0.3]);
    // sprung in the skeleton's own frame, not the parent's: a gesture swings the chest and shoulders, and the eyes keep
    // their own course through it instead of being dragged round with the bone they grow from (David, 2026-11-30)
    const toS = (v) => v3.norm([0, 1, 2].map((r) => Pm[r] * v[0] + Pm[4 + r] * v[1] + Pm[8 + r] * v[2]));
    const toP = (v) => v3.norm([0, 1, 2].map((r) => Pi[r] * v[0] + Pi[4 + r] * v[1] + Pi[8 + r] * v[2]));
    if (!E.dirS) E.dirS = toS(E.dirA), E.dirSV = [0, 0, 0];
    springDir(E, 'dirS', toS(mixN(foldA, wantA, out2)), dt, w < 1 ? (big ? 5 : 7) : (big ? 3.2 : 4.2), out2 < 1 ? 0.7 : 1);
    E.dirA = toP(E.dirS);
    // heard: an arm starting a quick move whirs (on above 0.9 rad/s, off under 0.4, so a move is one whirr), once its
    // eye is on and only on a frame that moved the clock (a second draw of the same frame doesn't play it again)
    const sp = Math.hypot(E.dirSV[0], E.dirSV[1], E.dirSV[2]);
    if (!E.moving && sp > 0.9 && w >= 0.17 && boot > 0.5 && dt > 0) { E.moving = true; stalkSound(M, t, servoWhirr({ speed: Math.min(1, sp / 3), dur: 0.22 + 0.25 * hash1(t * 3.1 + i), big, pan: stalkPan(e), seed: (i * 97 + Math.floor(t * 7)) >>> 0 })); }
    else if (E.moving && sp < 0.4) E.moving = false;
    const R1 = turnOnto(e.a, E.dirA), elbowB = e.base.map((v, k) => v + E.dirA[k] * e.LA);
    if (tB) wantB = v3.norm(tB.map((v, k) => v - elbowB[k]));
    else { const ph = t * (0.5 + 0.05 * i) + i; wantB = v3.norm([0, 1, 2].map((k) => e.b[k] + [Math.sin(ph) * 0.7, Math.cos(ph * 0.8) * 0.4, 0][k])); }
    // into the frame before the first segment's turn, kept within the elbow's reach, hunting once it's settled
    let wantB0 = within(e.b, v3.norm(rotT(R1, wantB)), 1.4);
    // (a slow drift only: a fast hunt read as jitter)
    const hunt = 0.025 * exam * boot;
    wantB0 = v3.norm(wantB0.map((v, k) => v + hunt * Math.sin(t * 0.7 + i * 2 + k * 2.1)));
    springDir(E, 'dirB', mixN(v3.norm([0, -1, 0.25]), wantB0, out2), dt, w < 1 ? 8 : 4.8, out2 < 1 ? 0.7 : 1);
    // the telescope: out toward what it's looking at, in and out a little as it focuses, right in while folded
    const [e0, e1] = e.ext, extWant = (e0 + (e1 - e0) * reach) * out2;
    springNum(E, 'ext', extWant, dt, w < 1 ? 5 : 3, out2 < 1 ? 0.7 : 1);
    E.ext = Math.max(0, Math.min(e1 * 1.12, E.ext));
    // the bones: the arm about its base, the elbow about the elbow, the tip the elbow carried out along the segment
    const A = mul4(Pm, mul4(mul4(T4(e.base), R1), T4(e.base.map((v) => -v))));
    const Bm = mul4(A, mul4(mul4(T4(e.elbow), turnOnto(e.b, E.dirB)), T4(e.elbow.map((v) => -v))));
    const Cm = mul4(Bm, T4(e.b.map((v) => v * E.ext)));
    out[FIGURE_BONE['eyeA' + i]] = A; out[FIGURE_BONE['eyeB' + i]] = Bm; out[FIGURE_BONE['eyeC' + i]] = Cm;
    M.tips[i] = at(Cm, e.tip);
    // its two capsules in the skeleton's space, for the arms bumping each other (below)
    const bS = at(Pm, e.base), eS = at(A, e.elbow), tS = M.tips[i], dS = v3.norm(tS.map((v, k) => v - eS[k]));
    caps[i] = { Pm, R1, bS, eS, sS: tS.map((v, k) => v + dS[k] * e.len), r: e.lens * 1.15, LB: e.LB + E.ext + e.len, LA: e.LA, live: out2 > 0.5 };
    // the lens: dark until it boots, flickering on, then a slow breath of light; the iris narrows as it hunts and
    // shuts for a blink every few seconds
    const flick = boot > 0 && boot < 1 ? (hash1(Math.floor(t * 26) * 7.31 + i * 3.3) < boot * 1.1 ? 1 : 0.12) : 1;
    G[i] = boot * flick * (0.82 + 0.18 * Math.sin(t * 1.15 + i * 1.9)) * (mode === 'you' ? 1 : 0.8) * (1 + 0.3 * zoom);
    G[i] *= 1 + 0.35 * Math.max(0, joy);
    const every = 4.2 + 2.6 * hash1(i * 5.3 + seed), bt = (t + i * 2.17) % every;
    // (and the delight's double blink, quick, as the Ah ends)
    const jb = (a) => (jt >= a && jt < a + 0.14 ? Math.sin(((jt - a) / 0.14) * Math.PI) : 0);
    const blink = Math.max(bt < 0.22 ? Math.sin((bt / 0.22) * Math.PI) : 0, jb(0.85), jb(1.08));
    // and each blink a shutter, shut and open again (its clock wrapping is the blink starting), heard very lightly
    if (E.bt != null && bt < E.bt && boot > 0.5 && dt > 0) stalkSound(M, t, shutterClick({ hold: 0.12, pan: stalkPan(e), seed: (i * 53 + Math.floor(t * 5)) >>> 0 }));
    E.bt = bt;
    P[i] = boot * Math.max(0.05, ((mode === 'you' ? 0.74 : 0.58) - 0.28 * Math.exp(-age * 3) - 0.9 * blink + 0.05 * Math.sin(t * 0.9 + i)) * (1 - 0.5 * zoom) + 0.12 * exam * Math.sin(t * 3 + i)) * (1 - 0.4 * quip) * (1 + 0.5 * Math.max(0, joy));
  }
  stalkBump(M, caps, dt, armCapsules(M, out, dt));
  if (look) { look.g = G; look.p = P; }
  return out;
}
// where an arm is to the ear: left or right of the body by where it grows, a little (the body's turn to the viewer
// isn't known here, and twelve small sounds don't need it)
const stalkPan = (e) => Math.max(-0.5, Math.min(0.5, (e.base[0] + e.a[0] * 0.3) * 2));
// one sound at a time per body, a fifteenth of a second apart at the most, so a whole head turning is a few whirrs
// and not twelve at once
function stalkSound(M, t, def) {
  if (t - (M.sfxAt ?? -1) < 0.066) return;
  M.sfxAt = t;
  globalThis.AudioEngine?.playSfx?.(def, 1);
}
// closest points between segments p0-p1 and q0-q1: [s, u] along each
function segClosest(p0, p1, q0, q1) {
  const d1 = p1.map((v, k) => v - p0[k]), d2 = q1.map((v, k) => v - q0[k]), r = p0.map((v, k) => v - q0[k]);
  const a = v3.dot(d1, d1), e = v3.dot(d2, d2), f = v3.dot(d2, r), c = v3.dot(d1, r), b = v3.dot(d1, d2), den = a * e - b * b;
  const cl = (x) => Math.max(0, Math.min(1, x));
  let s = den > 1e-9 ? cl((b * f - c * e) / den) : 0, u = e > 1e-9 ? (b * s + f) / e : 0;
  if (u < 0) { u = 0; s = a > 1e-9 ? cl(-c / a) : 0; } else if (u > 1) { u = 1; s = a > 1e-9 ? cl((b - c) / a) : 0; }
  return [s, u];
}
// THE ARMS KEEP CLEAR: each arm is two capsules (base to elbow, elbow to the scope's end). Two that come within a
// margin of each other are steered apart before they touch, a soft push on their springs that grows as the gap
// closes, mostly bending the outer segment at the elbow and drawing the telescope in a little. No impulses and no
// snapping: the springs are critically damped, so the arms ease round each other and never shake.
const STALK_CLEAR = 2.3;   // the margin, as a multiple of the two lenses' radii summed
// HIS OWN ARMS: upper arm, forearm and the long spindly hand, each a capsule in the skeleton's space from the posed
// bones (joints as figure.js FIGURE_BONES lays them at rest). The eyes yield to them and the arms never yield, and
// each is taken where it'll be a beat from now (its velocity over the last frames), so an eye starts moving off as a
// hand swings toward it, not once it's through it.
const ARM_SEGS = [['uarm', 1.39, 'farm', 1.10, 0.075], ['farm', 1.10, 'hand', 0.85, 0.065], ['hand', 0.85, 'hand', 0.55, 0.06]];
const ARM_AHEAD = 0.18;   // seconds of look-ahead
function armCapsules(M, S, dt) {
  const segs = [];
  for (const [side, x] of [['L', 0.195], ['R', -0.195]]) for (const [b0, y0, b1, y1, r] of ARM_SEGS) {
    segs.push({ p0: at(S[FIGURE_BONE[b0 + side]], [x, y0, -0.01]), p1: at(S[FIGURE_BONE[b1 + side]], [x, y1, -0.01]), r });
  }
  // the chest itself, so the lower big eyes don't swing their scopes through his front when they look down at you:
  // a capsule up the middle of the ribcage, kept clear with a tight margin and a firmer push than an arm's
  const C = S[FIGURE_BONE.chest];
  segs.push({ p0: at(C, [0, 1.12, 0.01]), p1: at(C, [0, 1.4, 0.0]), r: 0.15, body: true });
  const prev = M.arms;
  M.arms = segs.map((s) => ({ p0: s.p0, p1: s.p1 }));
  if (prev && dt > 0) segs.forEach((s, k) => {
    if (s.body) return;   // (the chest doesn't fling; no swept lead)
    const q = prev[k], ka = ARM_AHEAD / dt;
    // the swept capsule: from where it is now to where it's going, with a cap on the lead so a teleport doesn't fling
    const lead = (a, b) => { const d = a.map((v, i) => (v - b[i]) * ka), l = Math.hypot(d[0], d[1], d[2]), c = l > 0.35 ? 0.35 / l : 1; return a.map((v, i) => v + d[i] * c); };
    s.f0 = lead(s.p0, q.p0); s.f1 = lead(s.p1, q.p1);
  });
  return segs;
}
function stalkBump(M, caps, dt, arms = []) {
  if (!(dt > 0)) return;
  const N = caps.length;
  // the eyes out of his arms' way: both of an eye's segments against each arm capsule, now and a beat ahead, and the
  // push all on the eye. The first segment's direction is sprung in the skeleton's frame (dirS), so it's pushed there.
  for (let i = 0; i < N; i++) {
    const A = caps[i], E = M.eyes[i];
    if (!A || !A.live) continue;
    for (const s of arms) for (const [q0, q1, lag] of s.f0 ? [[s.p0, s.p1, 1], [s.f0, s.f1, 0.6]] : [[s.p0, s.p1, 1]]) for (const segA of [1, 0]) {
      const a0 = segA ? A.eS : A.bS, a1 = segA ? A.sS : A.eS;
      const [sa, u] = segClosest(a0, a1, q0, q1);
      if (!segA && (sa < 0.2 || s.body)) continue;   // its root is in the shoulders; only the part out from it (and against the chest, only the scope's segment)
      const pa = a0.map((v, k) => v + (a1[k] - v) * sa), pb = q0.map((v, k) => v + (q1[k] - v) * u);
      const d = pa.map((v, k) => v - pb[k]), dist = Math.hypot(d[0], d[1], d[2]), margin = s.body ? A.r + s.r + 0.05 : (A.r + s.r) * 1.9;
      if (dist >= margin) continue;
      const n = dist > 1e-6 ? d.map((v) => v / dist) : [0, 0, 1], x = 1 - dist / margin, push = x * x * (3 - 2 * x) * lag * (s.body ? 2.5 : 1);
      const nP = rotT(A.Pm, n);
      if (segA) {
        const f = push * (0.4 + 0.6 * sa) * 220 * dt, nB = rotT(A.R1, nP);
        for (let k = 0; k < 3; k++) { E.dirBV[k] += nB[k] * f; E.dirSV[k] += n[k] * f * 0.35; }
        E.extV -= push * 1.6 * dt * 60 * 0.02;
      } else {
        const f = push * sa * 160 * dt;
        for (let k = 0; k < 3; k++) E.dirSV[k] += n[k] * f;
      }
    }
  }
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) {
    const A = caps[i], B = caps[j];
    if (!A || !B || !A.live || !B.live) continue;
    for (const [segA, segB] of [[1, 1], [1, 0], [0, 1]]) {
      const a0 = segA ? A.eS : A.bS, a1 = segA ? A.sS : A.eS, b0 = segB ? B.eS : B.bS, b1 = segB ? B.sS : B.eS;
      const [s, u] = segClosest(a0, a1, b0, b1);
      // arms sharing a base meet there; only keep apart the parts that are out from it
      if ((segA === 0 && s < 0.25) || (segB === 0 && u < 0.25)) continue;
      const pa = a0.map((v, k) => v + (a1[k] - v) * s), pb = b0.map((v, k) => v + (b1[k] - v) * u);
      const d = pa.map((v, k) => v - pb[k]), dist = Math.hypot(d[0], d[1], d[2]), margin = (A.r + B.r) * STALK_CLEAR;
      if (dist >= margin) continue;
      const n = dist > 1e-6 ? d.map((v) => v / dist) : [i % 2 ? 1 : -1, 0, 0], x = 1 - dist / margin, push = x * x * (3 - 2 * x);
      for (const [C, E, sgn, at01, seg] of [[A, M.eyes[i], 1, s, segA], [B, M.eyes[j], -1, u, segB]]) {
        const nP = rotT(C.Pm, n.map((v) => v * sgn));                 // into the arm's parent frame
        if (seg) {
          const f = push * (0.4 + 0.6 * at01) * 90 * dt, nB = rotT(C.R1, nP);
          // (the first segment is sprung in the skeleton's frame, dirS, so its share of the push goes there: pushing
          // dirAV did nothing, since dirA is worked out from dirS every frame)
          const nS = n.map((v) => v * sgn);
          for (let k = 0; k < 3; k++) { E.dirBV[k] += nB[k] * f; E.dirSV[k] += nS[k] * f * 0.25; }
          E.extV -= push * 0.6 * dt * 60 * 0.02;
        } else {
          const f = push * at01 * 60 * dt, nS = n.map((v) => v * sgn);
          for (let k = 0; k < 3; k++) E.dirSV[k] += nS[k] * f;
        }
      }
    }
  }
}
// the upper body turned forward by `ang` about the posed spine joint, then each arm turned back by as much about its own
// shoulder, so the arms hang as they did; the legs and pelvis stay where the clip has them
const HUNCH_UP = ['spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'].map((n) => FIGURE_BONE[n]);
function hunchOf(S, ang) {
  const pv = at(S[FIGURE_BONE.spine], [0, 1.05, 0]);
  turn(S, HUNCH_UP, 1, 2, ang, pv);
  for (const L of ['L', 'R']) turn(S, ['uarm', 'farm', 'hand'].map((n) => FIGURE_BONE[n + L]), 1, 2, -ang * 0.85, at(S[FIGURE_BONE['uarm' + L]], [L === 'L' ? 0.195 : -0.195, 1.39, -0.01]));
}
// A caress, eased in and out per person: `k` how far they've given in to it, `spot` where the hand is (room-stage.js
// caressAt) and `side` which side of them you are, +1 their left. It comes on over about a second and lets go slower.
const caresses = new Map();
function caressOf(body, t, O, AX) {
  const on = !!body.caress;
  let c = caresses.get(body.id);
  if (!c && !on) return null;
  if (!c) { c = { k: 0, t, side: 0, spot: null }; caresses.set(body.id, c); }
  const dt = Math.min(0.25, Math.max(0, t - c.t));
  c.t = t;
  c.k += ((on ? 1 : 0) - c.k) * (1 - Math.exp(-(on ? 2.5 : 1.2) * dt));
  if (on) {
    if (body.caress.spot) c.spot = body.caress.spot;
    const f = body.caress.from;
    if (f) { const d = (f[0] - O[0]) * AX[0] + (f[2] - O[2]) * AX[2]; c.side += ((d >= 0 ? 1 : -1) - c.side) * Math.min(1, dt * 4); }
  }
  if (!on && c.k < 0.01) { caresses.delete(body.id); return null; }
  return c;
}
// Where a caress shows on the body, in radians at full strength: [head roll toward the hand, head pitch forward, chest
// roll, chest pitch]. A hand at the face or neck tips the head into it; at the shoulder, the cheek comes down to it; on
// the back, they arch and lift the chin; at the waist, the body sways toward you; at a knee or a hand, they look down
// at it. Somebody else's caress, with no spot, is a small tip of the head.
const CARESS_LEAN = {
  hair: [0.16, 0.08, 0, 0], cheek: [0.24, 0.04, 0.02, 0], neck: [0.26, -0.06, 0.03, 0], shoulder: [0.3, 0.06, 0.05, 0],
  back: [0.04, -0.16, 0.02, -0.09], waist: [0.06, 0.02, 0.08, 0], thigh: [0.08, 0.16, 0.02, 0.04], hand: [0.1, 0.12, 0, 0.02],
};
const CARESS_HEAD = ['neck', 'head'].map((n) => FIGURE_BONE[n]);
function leanIntoTouch(S, c, t) {
  const e = c.k * c.k * (3 - 2 * c.k), side = c.spot ? c.side : 1;
  const [hr, hp, cr, cp] = CARESS_LEAN[c.spot] || [0.08, 0.06, 0, 0];
  // a slow, deep breath under it: the chest rises and opens about once every four seconds
  const br = (0.5 + 0.5 * Math.sin(t * 1.55)) * e;
  // the chest and all above it, about the small of the back (the spine joint, 1.05 m in the bind)
  const pv = at(S[FIGURE_BONE.spine], [0, 1.05, 0]);
  if (cr) turn(S, HUNCH_UP, 0, 1, -side * cr * e, pv);
  turn(S, HUNCH_UP, 1, 2, cp * e - 0.025 * br, pv);
  // the head and neck, about the base of the neck (1.43 m)
  const nv = at(S[FIGURE_BONE.neck], [0, 1.43, 0]);
  turn(S, CARESS_HEAD, 0, 1, -side * hr * e, nv);
  turn(S, CARESS_HEAD, 1, 2, hp * e, nv);
  for (const i of HUNCH_UP) S[i][13] += 0.006 * br;
}
// The shoulder girdle. The clips turn an arm at the shoulder joint alone; a real arm past about 30° takes the
// collarbone and shoulder blade with it, a third of the lift by the time it's overhead, and reaching forward or
// across brings the shoulder forward. So each collarbone (figure.js clavL/clavR) is turned about the breastbone's
// end by where its arm points in the chest's frame, the top of the shoulder rides it, and the arm's joint is
// carried to where the collarbone has put it, keeping the direction the clip gave the arm. Hanging, nothing moves.
const SC_JOINT = { L: [0.022, 1.43, 0.035], R: [-0.022, 1.43, 0.035] }, SH_JOINT = { L: [0.195, 1.39, -0.01], R: [-0.195, 1.39, -0.01] };
const smoothG = (a, b, x) => { const u = Math.max(0, Math.min(1, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
export function shoulderGirdle(S) {
  const out = S.slice(), C = S[BN.chest], Ci = inv4(C);
  for (const [L, sd] of [['L', 1], ['R', -1]]) {
    // the arm's line (bind -Y) in the chest's frame
    const rel = mul4(Ci, S[BN['uarm' + L]]), dx = -rel[4], dy = -rel[5], dz = -rel[6], n = Math.hypot(dx, dy, dz) || 1;
    const e = Math.acos(Math.max(-1, Math.min(1, -dy / n))), se = Math.sin(e);
    const lift = 0.42 * smoothG(0.5, 2.9, e);
    const fwd = Math.max(-0.2, se * (0.26 * (dz / n) + 0.18 * Math.max(0, (-sd * dx) / n)));
    const G = mul4(mul4(T4(SC_JOINT[L]), turn4(-sd * fwd, 0, sd * lift, 1)), T4(SC_JOINT[L].map((v) => -v)));
    const K = mul4(C, G);
    out[BN['clav' + L]] = K;
    const was = at(S[BN['uarm' + L]], SH_JOINT[L]), now = at(K, SH_JOINT[L]);
    for (const b of ['uarm', 'farm', 'hand']) {
      // a copy in doubles (a Float32Array would round the shift), by hand: Array.from on a typed array was 6% of the posing
      const src = S[BN[b + L]], m = new Array(16);
      for (let i = 0; i < 16; i++) m[i] = src[i];
      for (let r = 0; r < 3; r++) m[12 + r] += now[r] - was[r];
      out[BN[b + L]] = m;
    }
  }
  return out;
}
// How far each elbow and knee is bent, 0 straight to 1 folded, for the muscles that answer them (gl/figure-hd.js
// flexPush): the angle between the two bones' long axes, from about 15° to about 125°.
const FLEX_PAIRS = [['uarmL', 'farmL'], ['uarmR', 'farmR'], ['thighL', 'shinL'], ['thighR', 'shinR']].map(([a, b]) => [FIGURE_BONE[a], FIGURE_BONE[b]]);
function flexOf(S) {
  const out = new Float32Array(4);
  FLEX_PAIRS.forEach(([a, b], i) => {
    const A = S[a], Bm = S[b], la = Math.hypot(A[4], A[5], A[6]) || 1, lb = Math.hypot(Bm[4], Bm[5], Bm[6]) || 1;
    const c = (A[4] * Bm[4] + A[5] * Bm[5] + A[6] * Bm[6]) / (la * lb);
    out[i] = smoothG(0.26, 2.2, Math.acos(Math.max(-1, Math.min(1, c))));
  });
  return out;
}
// A build's stance, laid on the posed bones so it holds through every clip. Each turn is about a joint
// where the pose has put it: the arms held off the body, the back bowed from the chest, and the head
// brought most of the way back up to look ahead.
const BN = FIGURE_BONE, JOINT = { uarmL: [0.195, 1.39, -0.01], uarmR: [-0.195, 1.39, -0.01], chest: [0, 1.22, 0], head: [0, 1.53, 0.005] };
const UPPER = ['chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'].map((n) => BN[n]);
// Points on the back of a body in bind space, each on the bone that carries it: the seat, the small of the
// back, between the shoulder blades, the back of the skull (figurePeople's seat-back check)
const BACK_PROBES = [[FIGURE_BONE.pelvis, [0, 0.95, -0.13]], [FIGURE_BONE.spine, [0, 1.1, -0.12]], [FIGURE_BONE.chest, [0, 1.32, -0.13]], [FIGURE_BONE.head, [0, 1.6, -0.1]]];
const at = (m, p) =>[0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
// LIMBS A TOUCH LONG (a body's `limb`, or flags.figure.limb: 1.08 is the In Between's attendant, "tall and wrong"):
// each arm scaled about its shoulder and each leg about its hip, where the clip has put them, so the hands hang lower and
// the hips stand higher. Done before the soles are found, so the feet still land on the floor. Each limb's bones are its
// root and everything below it (the grown bones off a hand or a foot too).
const LIMB_ROOTS = [['uarmL', JOINT.uarmL], ['uarmR', JOINT.uarmR], ['thighL', [0.095, 0.92, 0]], ['thighR', [-0.095, 0.92, 0]]];
const parentOf = (b) => (b < FIGURE_BONES.length ? FIGURE_BONES[b][1] : XPARENT[b - FIGURE_BONES.length]);
const LIMB_BONES = LIMB_ROOTS.map(([name]) => {
  const root = BN[name], out = [];
  for (let b = 0; b < NBONE; b++) { let p = b; while (p >= 0 && p !== root) p = parentOf(p); if (p === root) out.push(b); }
  return out;
});
function longLimbs(S, k) {
  LIMB_ROOTS.forEach(([name, joint], i) => {
    const J = at(S[BN[name]], joint);
    for (const b of LIMB_BONES[i]) {
      const m0 = S[b];
      if (!m0) continue;
      const m = m0 instanceof Float32Array ? new Float32Array(m0) : Float64Array.from(m0);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] *= c === 3 ? 1 : k;
      for (let r = 0; r < 3; r++) m[12 + r] = J[r] + k * (m0[12 + r] - J[r]);
      S[b] = m;
    }
  });
}
// turn bone matrices about an axis (a, b are the two axes the turn mixes) through pivot p
function turn(M, bones, a, b, ang, p) {
  const c = Math.cos(ang), s = Math.sin(ang);
  for (const i of bones) {
    const m = (M[i] = Float32Array.from(M[i]));
    for (let k = 0; k < 4; k++) {
      const A = m[k * 4 + a] - (k === 3 ? p[a] : 0), Bv = m[k * 4 + b] - (k === 3 ? p[b] : 0);
      m[k * 4 + a] = c * A - s * Bv + (k === 3 ? p[a] : 0);
      m[k * 4 + b] = s * A + c * Bv + (k === 3 ? p[b] : 0);
    }
  }
}
// SOMEBODY SAT DOWN LEANS IN AS FAR AS THEIR ARM NEEDS TO GET THERE (a `reach`, a man picked up on a chessboard): the
// upper body bent forward from the small of the back and the chest, and turned to bring that shoulder round, until it's
// REACH_ARM[0] off the goal, the elbow easy. Past REACH_EASY of bend the arm straightens (REACH_ARM[1]) before the back
// goes any further, so nobody lies down on the board. `k` of it, the head brought back up to look at what they're doing. Worked out from
// the pose and the goal alone, so it eases in and out with the hand. Turns `S` (a copy the caller made), gives the bend.
const REACH_ARM = [0.56, 0.62], REACH_EASY = 0.55, REACH_LEAN = 0.85, REACH_TWIST = 0.5;
const LEAN_FROM = [['chest', [0, 1.22, 0], 0.45], ['spine', [0, 1.05, 0], 0.55]].map(([b, p, share]) => ({ b: FIGURE_BONE[b], p, share, up: HUNCH_UP.slice(b === 'chest' ? 1 : 0) }));
export function leanToReach(S, reach) {
  const L = reach.side === 'L' ? 'L' : 'R', sd = L === 'L' ? 1 : -1, sh = at(S[BN['uarm' + L]], JOINT['uarm' + L]), J = LEAN_FROM.map((f) => at(S[f.b], f.p));
  const tw = (ang) => -sd * REACH_TWIST * ang / REACH_LEAN;
  const far = (ang) => {
    let [x, y, z] = sh;
    { const c = Math.cos(tw(ang)), s = Math.sin(tw(ang)), dx = x - J[0][0], dz = z - J[0][2]; z = J[0][2] + c * dz - s * dx; x = J[0][0] + s * dz + c * dx; }
    LEAN_FROM.forEach((f, i) => { const c = Math.cos(ang * f.share), s = Math.sin(ang * f.share), dy = y - J[i][1], dz = z - J[i][2]; y = J[i][1] + c * dy - s * dz; z = J[i][2] + s * dy + c * dz; });
    return Math.hypot(reach.goal[0] - x, reach.goal[1] - y, reach.goal[2] - z);
  };
  const bend = (arm) => {
    if (far(0) <= arm) return 0;
    let a = 0, b = REACH_LEAN;
    for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (far(m) > arm) a = m; else b = m; }
    return b;
  };
  const easy = bend(REACH_ARM[0]), ang = (easy > REACH_EASY ? Math.max(REACH_EASY, bend(REACH_ARM[1])) : easy) * Math.min(1, reach.k);
  if (!ang) return 0;
  turn(S, LEAN_FROM[0].up, 2, 0, tw(ang), J[0]);
  LEAN_FROM.forEach((f, i) => turn(S, f.up, 1, 2, ang * f.share, J[i]));
  const hd = at(S[BN.head], JOINT.head);
  turn(S, [BN.head], 2, 0, -0.7 * tw(ang), hd); turn(S, [BN.head], 1, 2, -0.45 * ang, hd);
  return ang;
}
// Surfaces an arm mustn't pass through: a mark's `table` in front of them (its top `h` above the floor, and `near`
// to `far`, how far in front of them it runs) and its `surfaces`, boxes in the set's own frame ({ u0, u1, v0, v1, h,
// thick }), such as a bar at somebody's elbow. After the pose, a hand or an elbow it puts inside one is swung up at
// the shoulder, by flexion or abduction, whichever lifts it more, until it rests on the top. A point deeper than
// the top's thickness near an edge is under it (a hand in a lap), not in it; well inside, it can only be in it.
// `test(p)` takes a body-space point and gives how far it is below the top plus its clearance (body metres) and
// how far inside the nearest edge it is, or null. A hand holding something keeps that much more clear, and the
// thing itself is tested at its own base (`anchors`, bind-space points on each hand). `land` names a hand that's
// bringing something down on a surface (a slam's hit): a point just above the top is drawn down onto it.
function onSurfaces(S, tests, clear, anchors = {}, land = {}) {
  const M = Array.from(S);
  for (const [L, sd] of [['L', 1], ['R', -1]]) {
    const arm = [BN['uarm' + L], BN['farm' + L], BN['hand' + L]];
    let turned = 0;
    for (let k = 0; k < 5; k++) {
      const sh = at(M[BN['uarm' + L]], JOINT['uarm' + L]);
      const pts = [[at(M[BN['hand' + L]], [sd * 0.195, 0.8, 0.01]), clear[L]], [at(M[BN['farm' + L]], [sd * 0.195, 1.1, -0.01]), 0.04]];
      if (anchors[L]) pts.push([at(M[BN['hand' + L]], anchors[L]), 0.004, true]);
      let worst = null;
      for (const [q, cl, base] of pts) for (const test of tests) {
        const r = test(q, cl);
        if (!r) continue;
        // a hand coming down hard lands: its lowest point, hovering just over the top, goes down onto it
        if (land[L] && r.dy < -0.002 && r.dy > -0.1 && (base || !anchors[L])) { if (!worst || (worst.dy < 0 && r.dy > worst.dy)) worst = { q, dy: r.dy, deep: true }; continue; }
        if (r.dy <= 0.002) continue;
        const deep = r.edge > 0.25;
        if (!deep && r.dy > cl + r.thick) continue;
        if (!worst || worst.dy < 0 || r.dy > worst.dy) worst = { q, dy: r.dy, deep };
      }
      if (!worst) break;
      const oz = worst.q[2] - sh[2], ox = worst.q[0] - sh[0], useZ = Math.abs(oz) >= Math.abs(ox), off = useZ ? oz : ox;
      const ang = Math.sign(off || 1) * Math.sign(worst.dy) * Math.min(0.35, Math.abs(worst.dy) / Math.max(0.12, Math.abs(off)));
      turned += Math.abs(ang);
      if (turned > (worst.deep ? 0.9 : 0.6)) break;
      turn(M, arm, useZ ? 2 : 0, 1, ang, sh);
    }
  }
  return M;
}
// Turn bone matrices by `ang` about the unit axis `k` through `p` (Rodrigues, right-handed).
function turnAbout(M, bones, k, ang, p) {
  const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c, [x, y, z] = k;
  const R = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  for (const i of bones) {
    const m = (M[i] = Float32Array.from(M[i]));
    for (let col = 0; col < 4; col++) {
      const o = col * 4, e = col === 3, q = [m[o] - (e ? p[0] : 0), m[o + 1] - (e ? p[1] : 0), m[o + 2] - (e ? p[2] : 0)];
      for (let r = 0; r < 3; r++) m[o + r] = R[r * 3] * q[0] + R[r * 3 + 1] * q[1] + R[r * 3 + 2] * q[2] + (e ? p[r] : 0);
    }
  }
}
// ⚠ AN ARM DOESN'T GO THROUGH THE WALL. A person stands as little as 0.27 m off a wall (roomLayout's bounds), and a
// stretch, a point or a wave put the hands into it. After the pose and the table tops, a fingertip, a palm or an elbow
// past one of the room's walls (or into a partition or a tall piece) swings the arm at the shoulder, about the axis
// that carries that point straight back out, until it's clear by its margin. Bind-space points on [bone, point, clear]:
// the farm's elbow, the hand's palm and the fingertips (the wrist is at 0.87, the fingertips about 0.68).
const ARM_PROBES = (sd) => [[1, [sd * 0.195, 1.1, -0.03], 0.05], [2, [sd * 0.195, 0.8, 0.01], 0.03], [2, [sd * 0.2, 0.69, 0.015], 0.02]];
function offWalls(M, test) {
  for (const [L, sd] of [['L', 1], ['R', -1]]) {
    const arm = [BN['uarm' + L], BN['farm' + L], BN['hand' + L]];
    let turned = 0;
    for (let k = 0; k < 6; k++) {
      const sh = at(M[arm[0]], JOINT['uarm' + L]);
      let worst = null;
      for (const [b, p, cl] of ARM_PROBES(sd)) {
        const q = at(M[arm[b]], p), r = test(q, cl);
        if (r && (!worst || r.pen > worst.pen)) worst = { ...r, q };
      }
      if (!worst) break;
      const v = [worst.q[0] - sh[0], worst.q[1] - sh[1], worst.q[2] - sh[2]], n = worst.n;
      const ax = [v[1] * n[2] - v[2] * n[1], v[2] * n[0] - v[0] * n[2], v[0] * n[1] - v[1] * n[0]], s = Math.hypot(...ax);
      // a point straight out from the shoulder along the wall's normal: no turn at the shoulder moves it back
      if (s < 0.04) break;
      const ang = Math.min(0.3, (worst.pen + 0.004) / s);
      if ((turned += ang) > 1.5) break;
      turnAbout(M, arm, ax.map((x) => x / s), ang, sh);
    }
  }
  return M;
}
// What an arm keeps out of in a room, kept per layout: its four walls with their doorways open (an arm through a
// doorway is in the next room, not the wall), and boxes in the layout's frame [u0, u1, v0, v1, y0, y1], the
// partitions standing in it and every piece whose top is over UPRIGHT_H (a wardrobe, a fridge, a shelf). A bar
// or a table is lower, and the table tops above (onSurfaces) look after it.
const UPRIGHT_H = 1.2, uprights = new WeakMap();
function uprightsOf(L) {
  let U = uprights.get(L);
  if (U) return U;
  const S = L.spec || {}, kM = (L.ft || FT_M) / FT_M, gaps = { front: [], back: [], left: [], right: [] };
  for (const o of doorwaysOf(S)) gaps[o.wall]?.push([o.a, o.b]);
  if (S.annex?.door) gaps.back.push(S.annex.door);
  if (S.balcony?.door) gaps.front.push(S.balcony.door);
  const boxes = [];
  for (const q of S.walls || []) boxes.push([q[0], q[1], q[2], q[3], -Infinity, Infinity]);
  for (const p of L.placed || []) {
    const lo = (pieceHangs(p) ? (p.mount ? p.mount - p.h / 2 : HUNG_AT * kM) : (p.rise || 0)) + (p.y0 || 0), hi = lo + (p.h || 0);
    if (hi < UPRIGHT_H * kM) continue;
    for (const b of pieceBoxes(p, kM)) boxes.push([b[0], b[1], b[2], b[3], lo, hi]);
  }
  U = { hu: L.w / 2, d: L.d, gaps, boxes };
  uprights.set(L, U);
  return U;
}
// Clips whose hands are meant to be in a tall piece: into the fridge, along the back bar's shelves, round the pole.
// The walls still hold for them.
const INTO_PIECES = /^(sit)?(fridge|reach|Reach|rummage|checkBottle|tapPull|pour|Pour|polish|wipe|wash|counter|pickUp|shower|pole)/;
// The test offWalls takes for one body: `toWorld` carries a body-space point into the host frame. Gives the
// deepest wall or box the point is in, as how far it must come back out (body metres, its clearance in) along `n`, a
// body-space unit normal, or null.
function wallTest(L, body, toWorld, hk, AX, AY, AZ, clip) {
  if (body.next || !L.spec || !L.local || !body.at) return null;
  const U = uprightsOf(L), [bu, bv] = body.at, inRoom = bu > -U.hu && bu < U.hu && bv > 0 && bv < U.d;
  // the boxes the body itself is outside of, with the side it's on: a piece somebody sits or lies on is under them
  const boxes = [];
  if (!INTO_PIECES.test(clip || '')) for (const b of U.boxes) {
    const out = [b[0] - bu, bu - b[1], b[2] - bv, bv - b[3]];
    let side = 0;
    for (let i = 1; i < 4; i++) if (out[i] > out[side]) side = i;
    if (out[side] > 0) boxes.push([b, side]);
  }
  if (!inRoom && !boxes.length) return null;
  // the layout's +u and +v in the body's frame (world = at + r u - f v)
  const toBody = (w) => [w[0] * AX[0] + w[1] * AX[1] + w[2] * AX[2], w[0] * AY[0] + w[1] * AY[1] + w[2] * AY[2], w[0] * AZ[0] + w[1] * AZ[1] + w[2] * AZ[2]];
  const U_ = toBody(L.r), V_ = toBody([-L.f[0], -L.f[1], -L.f[2]]), NEG = (n) => [-n[0], -n[1], -n[2]];
  const gap = (list, x) => list.some(([a, b]) => x > a && x < b);
  return (q, cl) => {
    const [u, v, y] = L.local(toWorld(q));
    let best = null;
    const take = (pen, n) => { if (pen > 0 && (!best || pen > best.pen)) best = { pen, n }; };
    if (inRoom) {
      if (!gap(U.gaps.right, v)) take((u - U.hu) / hk + cl, NEG(U_));
      if (!gap(U.gaps.left, v)) take((-U.hu - u) / hk + cl, U_);
      if (!gap(U.gaps.front, u)) take(-v / hk + cl, V_);
      if (!gap(U.gaps.back, u)) take((v - U.d) / hk + cl, NEG(V_));
    }
    for (const [b, side] of boxes) {
      const c = cl * hk;
      if (y < b[4] || y > b[5] || u < b[0] - c || u > b[1] + c || v < b[2] - c || v > b[3] + c) continue;
      if (side === 0) take((u - b[0]) / hk + cl, NEG(U_));
      else if (side === 1) take((b[1] - u) / hk + cl, U_);
      else if (side === 2) take((v - b[2]) / hk + cl, NEG(V_));
      else take((b[3] - v) / hk + cl, V_);
    }
    return best;
  };
}
const HEAD_SINK = 0.016, HEAD_K = 0.92;
// the sculpted face's lower half, lifted to put it in thirds; the head sinks by the same again, so the chin
// stays where it was on the neck. A soft face is shorter already.
const FACE_UP = 0.016, FACE_UP_SOFT = 0.01, faceUpOf = (key) => (!key.sculpt ? 0 : softHead(key.head) ? FACE_UP_SOFT : FACE_UP);
// and the face under the mouth drawn longer (gl/figure-hd.js uChinLong), a man's by three quarters and a woman's by a
// third; the head rides up by what that adds at the chin's turn, so the chin stays where it was on the neck
const CHIN_LONG = 0.75, CHIN_LONG_SOFT = 0.36, chinLongOf = (key) => (!key.sculpt ? 0 : softHead(key.head) ? CHIN_LONG_SOFT : CHIN_LONG), chinDropOf = (key) => ((softHead(key.head) ? 0.021 : 0.027) + 0.0035) * chinLongOf(key);
// `how` is 'stand', 'sit' or 'lie', for the legs' length (figure-proportion.js): the array it gives back carries `raise`,
// how far that put the hips up the body
const ARM_BONES = ['uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'].map((b) => BN[b]);
// (`straight`: with no stoop or hunch, for measuring how tall they stand, restCrown)
function stance(S, key, armsOff = 1, how = 'stand', straight = false) {
  const B0 = key.sculpt ? SCULPT_BUILDS[key.build] : null, Bd = B0 && key.weight !== null && key.weight !== undefined ? { ...B0, abduct: (B0.abduct || 0) + somaOf(key.weight).abduct } : B0;
  if (!Bd) return S;
  // their own leg and torso length first, so everything after works on the bones where they've put them
  const M = proportionBones(S, key.legLen ?? 1, key.torsoLen ?? 1, how);
  if (Bd.abduct) {
    turn(M, [BN.uarmL, BN.farmL, BN.handL], 0, 1, Bd.abduct * armsOff, at(M[BN.uarmL], JOINT.uarmL));
    turn(M, [BN.uarmR, BN.farmR, BN.handR], 0, 1, -Bd.abduct * armsOff, at(M[BN.uarmR], JOINT.uarmR));
  }
  // their own frame's part of the pose (client/shared/frame.js): the arms hung lower off sloping shoulders
  const Fr = framedPose(key.frame);
  if (Fr?.drop || Fr?.wide) ARM_BONES.forEach((i, j) => { const m = (M[i] = Float32Array.from(M[i])), C = M[BN.chest], x = j < 3 ? Fr.wide : -Fr.wide; for (let r = 0; r < 3; r++) m[12 + r] += x * C[r] - Fr.drop * C[4 + r]; });
  // somebody with a frame stoops by it, forward: less sat down and not at all lying. A build's own `hunch` tips the
  // chest back, not forward, and the settled looks drawn with it are kept as they are.
  const hunch = straight ? 0 : Fr ? -Fr.stoop * (how === 'lie' ? 0 : how === 'sit' ? 0.6 : 1) : Bd.hunch || 0;
  if (hunch) {
    turn(M, UPPER, 2, 1, hunch, at(M[BN.chest], JOINT.chest));
    turn(M, [BN.head], 2, 1, -hunch * 0.75, at(M[BN.head], JOINT.head));
  }
  // the head sits lower on the neck: the sculpted figure's is too long otherwise
  const hd = (M[BN.head] = Float32Array.from(M[BN.head]));
  // and lower again on a heavy body, whose neck is short
  const sink = HEAD_SINK + faceUpOf(key) - chinDropOf(key) + (key.weight === null || key.weight === undefined ? 0 : 0.012 * somaOf(key.weight).fat) - (Fr?.neck || 0);
  for (let r = 0; r < 3; r++) hd[12 + r] -= sink * hd[4 + r];
  // and smaller, about the top of the neck: next to the target sheet the head was too big for the body. A scale on
  // the head bone takes the face, hair, eyes, a hat and specs with it, and the neck's blend to the head eases into it.
  const k = (Bd.head ?? HEAD_K) * (Fr?.head ?? 1);
  if (k !== 1) {
    const J = at(hd, JOINT.head);
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) hd[c * 4 + r] *= k;
    const J2 = at(hd, JOINT.head);
    for (let r = 0; r < 3; r++) hd[12 + r] += J[r] - J2[r];
  }
  return M;
}
// How high somebody's crown is stood straight at rest, in metres before their height scales them: the rest pose put
// through their stance (their legs' and torso's length, their frame's neck and head). Kept by what moves it.
const REST_POSE = FIGURE_BONES.map(() => Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
const restHeads = new Map(), BIND_EYE_Y = 1.61;
function restHead(key) {
  const k = [key.build, key.weight, key.legLen, key.torsoLen, key.frame || '', key.head].join('|');
  let c = restHeads.get(k);
  if (c === undefined) {
    if (restHeads.size > 512) restHeads.clear();
    // (the eyes ride with the head: its joint where the stance put it, and the head's own size from there)
    const hd = stance(REST_POSE, key, 0, 'stand', true)[BN.head], crown = at(hd, [0, FIGURE_CROWN, 0])[1];
    c = crown > 1 ? { crown, eye: at(hd, [0, BIND_EYE_Y, 0.08])[1] } : { crown: FIGURE_CROWN, eye: BIND_EYE_Y };
    restHeads.set(k, c);
  }
  return c;
}
const restCrown = (key) => restHead(key).crown;
// How tall somebody stands and how high their eyes are, in metres, as the room draws them: for a camera that has to
// find a face (freelook-view.js, the talk camera). `sex` and `figure` as figurePeople takes them.
export function statureOf(id, sex = '', figure = null) {
  const key = lookOf(id, 'hd', '', true, sex || '', figure || null, null).key, hk = statureK(key, { figure }), R = restHead(key);
  return { crown: R.crown * hk, eye: R.eye * hk, k: hk };
}
// Where a seated body rests on its seat, as posed: under the pelvis's joint by the depth of the hips. A height scales
// the body about it, so the hips stay on the chair whoever sits there.
const PELVIS_JOINT = FIGURE_BONES[FIGURE_BONE.pelvis][2], SEAT_UNDER = 0.165;
const seatPivot = (S) => { const p = at(S[FIGURE_BONE.pelvis], PELVIS_JOINT); return [p[0], p[1] - SEAT_UNDER, p[2]]; };
// and where a lying one's head is: a height scales it about that, so the head stays on the pillow
const HEAD_MID = [0, 1.65, 0.01];
const headPivot = (S) => at(S[FIGURE_BONE.head], HEAD_MID);
// What somebody with nothing to do is doing at time `t`: a clip for each slot, off their id, and the
// last one for the second it takes to go from it to the next. A pure function of the id and the clock,
// so it costs no state, and everybody in a room is on their own slots.
// `kind` is an ACTOR_IDLES list: how they are (stand, sit, lie, asleep, out cold) or the work they're at.
const IDLE_SLOT = 10, IDLE_BLEND = 1.2;
// `feel` is how the room feels (client/shared/comfort.js, -1 cold to 1 hot): past room temperature, some of
// their slots go to the cold or the heat, a third of them just past the edge and most of them at its worst.
// A dancer at her pole keeps dancing, and nobody asleep notices.
const TEMP_IDLES = { '-2': 'cold', '-1': 'cool', 1: 'warm', 2: 'hot' }, TEMP_SIT = { '-2': 'sitCold', '-1': 'sitCool', 1: 'sitWarm', 2: 'sitHot' };
const NO_TEMP = new Set(['lie', 'lieHome', 'sleep', 'out', 'sitSleep', 'sitOut', 'away', 'sitAway', 'pole', 'floorwork', 'poleHot', 'floorHot', 'punter', 'sitPunter', 'machine', 'wall']);
const TEMP_SHARE = [0.3, 0.85];
// `pair` (pairsOf) puts somebody on a shared clock with whoever's sat beside them: both slots start together, and
// a slot the pair spends together is theirs (pairClip), the rest each their own.
// `day` (client/shared/npc-day.js npcDay) makes some slots a moment (actor-moments.js): a yawn, the watch, a stretch,
// as often and as big as where they are in their day says. Without it the slots are as they always were.
const MOMENT_KINDS = { stand: false, sit: true, sitTable: true, sitBoard: true, sitHome: true, bar: false, shop: false, guard: false, rough: false, punter: false, sitPunter: true, atBar: false };
// `gown`: somebody in a skirt, a dress or a long coat, who doesn't crouch to a shoe but works the ankle instead.
function idlePlan(id, kind, t, feel = 0, pair = null, day = null, gown = false) {
  const p0 = idlePlanOwn(id, kind, t, feel, pair);
  if (!day || !(kind in MOMENT_KINDS)) return p0;
  const sit = MOMENT_KINDS[kind], slot = ACTOR_IDLE_SLOT[kind] || IDLE_SLOT, u = (t + rand(pair ? pair.key : id)(6) * slot) / slot, n = Math.floor(u);
  const of = (j) => { const m = momentAt(String(id), day, j, sit, kind === 'sitBoard' ? MOMENT_HANDS : MOMENT_STAND_ONLY); return m?.move ? (gown && m.move === 'lace' ? { ...m, move: 'ankle' } : m) : null; }, ma = of(n - 1), mb = of(n);
  if (!ma && !mb) return p0;
  // a moment plays once over its slot (it holds still at the ends), so its phase is the slot's own, at their speed
  const f = u - n, cb = mb && momentClip(mb.move, mb.side, mb.size, sit), pb = mb ? Math.min(1, (f * slot * momentSpeed(day)) / CLIP_DUR[cb]) : p0.pb;
  // where the eyes go while it's on (actor-moments.js MOMENT_GAZE), easing in and out with the move
  const g = mb && MOMENT_GAZE[mb.move], gk = g ? Math.sin(Math.PI * Math.min(1, pb * 1.15)) : 0;
  return { ...p0, a: ma ? momentClip(ma.move, ma.side, ma.size, sit) : p0.a, pa: ma ? 1 : p0.pa, b: cb || p0.b, pb, gaze: g && gk > 0.05 ? [g[0] * (mb.side === 'R' ? -1 : 1) * gk, g[1] * gk] : null };
}
// ── DANCING TO THE MUSIC ──────────────────────────────────────────────────────────────────────────────────────────
// A dance clip lasts a whole number of the club's beats (DANCE_BEAT), so it's played off a dance clock that counts the
// music's beats instead of the wall clock: with a track in the music slot and its beat found (AudioEngine.musicBeat),
// a beat of the clip is a beat of the track, at the track's tempo. The clock never jumps: it eases its speed to the
// track's and pulls its phase onto the nearest beat at no more than DANCE_PULL faster or slower, so somebody already
// dancing catches the beat over a second or two, and with no music it runs on at the clock's own speed.
const DANCE_PULL = 0.25;
const danceClk = { D: null, last: 0, rate: 1 };
function danceClock(t) {
  const C = danceClk;
  if (C.D == null || t < C.last - 1) { C.D = t; C.last = t; }   // (a clock put back, as a test page does, starts it over)
  const dt = Math.min(0.1, Math.max(0, t - C.last));
  if (!dt) return C.D;
  C.last = t;
  const B = typeof globalThis !== 'undefined' ? globalThis.AudioEngine?.musicBeat?.() : null;
  C.rate += ((B ? B.bpm / (60 / DANCE_BEAT) : 1) - C.rate) * Math.min(1, dt * 2);
  C.D += dt * C.rate;
  if (B) {
    let err = B.beat * DANCE_BEAT - C.D;
    err -= Math.round(err / DANCE_BEAT) * DANCE_BEAT;
    C.D += Math.max(-DANCE_PULL * dt, Math.min(DANCE_PULL * dt, err * 2 * dt));
  }
  return C.D;
}
// Somebody's own place on the beat, from their id: most are on it (up to 40 ms behind), some loose (60 to 120 ms), and
// one in ten sloppy, a fifth of a beat late and drifting either side of that.
function danceTime(t, id) {
  const R = rand(id), kind = R(201), lag = kind < 0.7 ? 0.04 * R(202) : kind < 0.9 ? 0.06 + 0.06 * R(202) : (0.15 + 0.1 * R(202)) * DANCE_BEAT + 0.05 * Math.sin(t * (0.2 + 0.2 * R(203)) + 6 * R(204));
  return danceClock(t) - lag;
}
// the clips that last a whole number of the club's beats: a dancer's, a punter's clap, a party's groove
const onBeatClip = (c) => { const d = CLIP_DUR[c]; if (!d) return false; const n = d / DANCE_BEAT; return n >= 2 && Math.abs(n - Math.round(n)) < 1e-6; };

function idlePlanOwn(id, kind, t, feel = 0, pair = null) {
  const own = ACTOR_IDLES[kind] || ACTOR_IDLES.stand, slot = ACTOR_IDLE_SLOT[kind] || IDLE_SLOT, R = rand(id), RP = pair ? rand(pair.key) : R;
  const band = feel && !NO_TEMP.has(kind) ? feelBand(feel) : 0, temp = band ? ACTOR_IDLES[(kind === 'sit' || kind === 'sitHome' || kind === 'sitTable' ? TEMP_SIT : TEMP_IDLES)[band]] : null;
  const share = TEMP_SHARE[0] + (TEMP_SHARE[1] - TEMP_SHARE[0]) * Math.abs(feel);
  if (ACTOR_ON_BEAT.has(kind)) t = danceTime(t, id);
  const u = (t + (ACTOR_ON_BEAT.has(kind) ? Math.floor(R(6) * 8) * 4 * DANCE_BEAT : RP(6) * slot)) / slot, n = Math.floor(u), f = u - n;
  // somebody dancing has the moves they like and the ones they never do
  const likes = ACTOR_ON_BEAT.has(kind) ? new Map(own.map((c, k) => [c[0], 0.15 + 1.7 * R(520 + k) ** 1.5])) : null, wt = (c) => c[1] * (likes?.get(c[0]) ?? 1);
  const raw = (i, not = null) => {
    const j = ((i % 40) + 40) % 40, all = temp && R(130 + j) < share ? temp : own, list = not ? all.filter((c) => c[0] !== not) : all;
    if (!list.length) return all[0][0];
    let w = R(not ? 90 + j : 60 + j) * list.reduce((s, c) => s + wt(c), 0);
    for (const c of list) { w -= wt(c); if (w <= 0) return c[0]; }
    return list[0][0];
  };
  // ⚠ NOT THE SAME CLIP TWICE RUNNING. A heavy weight (a stand's plain breathing) drew the same slot back to back,
  // and somebody did the one thing over and over. A slot that rolls what the one before it rolled draws again from
  // the rest; still a pure function of the id and the clock. Sleep, out cold and a dancer's set are meant to repeat.
  const pick = (i) => {
    const together = pair && pairClip(pair, i);
    if (together) return together;
    const r = raw(i);
    return (NO_TEMP.has(kind) && kind !== 'floorwork' && kind !== 'punter') || r !== raw(i - 1) ? r : raw(i, r);
  };
  // (a moment a pair share plays once and holds at its end, as one on somebody's own does)
  const a = pick(n - 1), b = pick(n), once = (c) => c.startsWith('mo.'), cycles = (c) => Math.max(1, Math.round(slot / (CLIP_DUR[c] || slot)));
  const x = Math.min(1, (f * slot) / IDLE_BLEND);
  return { a, pa: once(a) ? 1 : (1 + f) * cycles(a), b, pb: once(b) ? Math.min(1, (f * slot) / CLIP_DUR[b]) : f * cycles(b), k: x * x * (3 - 2 * x), f, ...(pair?.stand ? { see: standAct(pair, n)?.see ?? 0 } : null) };
}
// Two people sat side by side: about half their slots are spent together, each an act off ACTOR_PAIR_ACTS, who
// leads changing from one to the next. A pure function of the pair and the slot, so both work it out alike.
const PAIR_SHARE = 0.5;
// ...and two people stood facing each other, whose slots together are ACTOR_STAND_ACTS: { clip (this one's), see } or null
const STAND_SHARE = 0.6;
function standAct(pair, i) {
  const j = ((i % 64) + 64) % 64, R = rand(pair.key);
  if (R(200 + j) >= STAND_SHARE) return null;
  let w = R(270 + j) * ACTOR_STAND_ACTS.reduce((s, a) => s + a.w, 0), act = ACTOR_STAND_ACTS[0];
  for (const a of ACTOR_STAND_ACTS) { if ((w -= a.w) <= 0) { act = a; break; } }
  return { clip: (R(340 + j) < 0.5) === pair.first ? act.a : act.b, see: act.see };
}
function pairClip(pair, i) {
  if (pair.stand) return standAct(pair, i)?.clip || null;
  const j = ((i % 64) + 64) % 64, R = rand(pair.key);
  if (R(200 + j) >= PAIR_SHARE) return null;
  const acts = ACTOR_PAIR_ACTS.filter((a) => !a[3] || (a[3] === 'home' && pair.home));
  let w = R(270 + j) * acts.reduce((s, a) => s + a[2], 0), act = acts[0];
  for (const a of acts) { if ((w -= a[2]) <= 0) { act = a; break; } }
  const lead = (R(340 + j) < 0.5) === pair.first;
  return (lead ? act[0] : act[1]) + pair.side;
}
// A seat at home: a sofa, an armchair, a bed sat on. People there get the home acts (ACTOR_IDLES.sitHome).
// (room-layout.js names a sofa's or an armchair's places 'sofa' and a bed's or a couch's lying place 'lie')
const HOME_SEAT = /^(sofa|lie)$/;
// Whether somebody's knees are under a table: sat within KNEES_M of the edge of one tall enough to sit at. They keep both
// legs down (ACTOR_IDLES.sitTable): a leg crossed or an ankle on a knee came up through the top.
// `ahead`: only one they're facing, which is what an armchair wants (one beside a side table is still a seat at home).
const KNEES_M = 0.55, TABLE_MIN_M = 0.5;
function atTable(L, body, ahead = false) {
  if (body.tabled) return true;
  if (!body.at || !L?.placed) return false;
  const k = L.spec?.unit === 'ft' ? 1 / FT_M : 1;
  return L.placed.some((p) => {
    if (p.arche !== 'table' || p.form === 'coffee' || !(p.h >= TABLE_MIN_M * k)) return false;
    const [fu, fv] = facing(p.turn || 0), du = body.at[0] - p.u, dv = body.at[1] - p.v;
    const x = Math.abs(-fv * du + fu * dv) - p.w / 2, z = Math.abs(fu * du + fv * dv) - p.d / 2;
    if (Math.hypot(Math.max(0, x), Math.max(0, z)) >= KNEES_M * k) return false;
    if (!ahead) return true;
    // the seat's own way of facing, or the body's (its yaw is in the room's frame)
    const dir = body.seat?.dir || [Math.sin(body.yaw || 0) * L.r[0] + Math.cos(body.yaw || 0) * L.r[2], -(Math.sin(body.yaw || 0) * L.f[0] + Math.cos(body.yaw || 0) * L.f[2])], n = Math.hypot(du, dv) * Math.hypot(dir[0], dir[1]);
    return n > 0 && -(dir[0] * du + dir[1] * dv) / n > 0.8;
  });
}
// ⚠ AN ARMCHAIR PULLED UP TO A TABLE ISN'T A SEAT AT HOME: at a chessboard they sprawled, a leg up through the top and an
// arm laid out along the chair's back
const homeSeat = (body, L = null) => HOME_SEAT.test(String(body.seat?.kind || '')) && !(L && body.pose === 'sit' && atTable(L, body, true));
// What somebody's in contact with (gl/room-touch.js touchOf), their facing and their left taken into the layout's frame
function touchOfBody(L, body, kind) {
  if (!L?.r || !L?.f || !body.at) return null;
  const { AX, AZ } = placeOf(L, body), inL = (a) => [a[0] * L.r[0] + a[2] * L.r[2], -(a[0] * L.f[0] + a[2] * L.f[2])];
  return touchOf(L, body, kind, inL(AZ), inL(AX));
}
// The hands of a contact into the body's bind space for finishArms (each { p, f, w }), `w` how much of the idle plan
// leaves its hands free (room-touch.js touchWeight). The world is placed as figurePeople places it (O + AX x + AY (y - drop) + AZ z,
// scaled `hk` about `piv`), the drop and the pivot found as it finds them, from the soles and the pelvis; a hand out of
// the shoulder's reach is brought in toward the edge, or left to the clip if even that's too far. (The shoulder's
// joint to the middle of the palm is about 0.62 m with the arm straight: a little under it, the elbow keeps a bend.)
const TOUCH_REACH = [0.2, 0.57];
// how far a posed body's let down onto its lowest sole as it's drawn (figurePeople's own `drop`), sat or stood
// a clip's frame with the only foot they have on the floor lifted for its step round (actor-stool.js spinAt): it's that far
// off the floor, or the whole body would sink by as much instead
const spunAir = (cf, spin) => (spin ? { ...(cf || {}), air: (cf?.air || 0) + STOOL.step * spinAt(spin.p, spin.d).up } : cf);
function dropOf(S, key, cf) {
  let drop = Infinity;
  for (const v of solesOf(key)) {
    let y = 0;
    for (let k = 0; k < 4; k++) { if (!v.w[k]) continue; const m = S[v.b[k]]; y += v.w[k] * (m[1] * v.p[0] + m[5] * v.p[1] + m[9] * v.p[2] + m[13]); }
    if (y < drop) drop = y;
  }
  if (!Number.isFinite(drop)) drop = 0;
  if (cf?.air) drop -= cf.air;
  if (cf?.hang) drop *= 1 - cf.hang;
  return drop;
}
function handsInBind(touch, w, S, key, seated, cf, hk, O, AX, AY, AZ, leaning = false) {
  const drop = dropOf(S, key, cf), piv = seated ? seatPivot(S) : [0, drop, 0], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const out = {};
  for (const [L, sd] of [['L', 1], ['R', -1]]) {
    const c = touch.hands[L];
    if (!c) continue;
    const bind = (q) => { const d = [q[0] - O[0], q[1] - O[1], q[2] - O[2]], l = [dot(d, AX), dot(d, AY) + drop, dot(d, AZ)]; return l.map((x, j) => piv[j] + (x - piv[j]) / hk); };
    const sh = at(S[BN['uarm' + L]], JOINT['uarm' + L]), far = (q) => Math.hypot(q[0] - sh[0], q[1] - sh[1], q[2] - sh[2]);
    let p = bind(c.p);
    // out of reach: brought in toward the edge (`e`) as far as it takes, never past it
    if (far(p) > TOUCH_REACH[1] && c.e) {
      const e = bind(c.e);
      if (far(e) > TOUCH_REACH[1]) continue;
      let a = 0, b = 1;
      for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (far(p.map((x, j) => x + (e[j] - x) * m)) > TOUCH_REACH[1]) a = m; else b = m; }
      p = p.map((x, j) => x + (e[j] - x) * b);
    }
    // (leant in over it to reach something with the other hand: this one slides out to its own side, to keep its room)
    if (leaning && far(p) < TOUCH_REACH[0]) p = [sh[0] + sd * Math.sqrt(Math.max(0, (TOUCH_REACH[0] + 1e-4) ** 2 - (p[1] - sh[1]) ** 2 - (p[2] - sh[2]) ** 2)), p[1], p[2]];
    const r = far(p);
    if (r < TOUCH_REACH[0] || r > TOUCH_REACH[1] + 1e-6) continue;
    out[L] = { p, f: [dot(c.f, AX), 0, dot(c.f, AZ)], w };
  }
  return out.L || out.R ? out : null;
}
// A chessboard's rail (room-touch.js `rest`) in a seated body's bind space, for gl/figure-rest.js
function railInBind(r, S, drop, hk, O, AX, AY, AZ) {
  const piv = seatPivot(S), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], d = r.o.map((v, j) => v - O[j]);
  return { o: [dot(d, AX), dot(d, AY) + drop, dot(d, AZ)].map((v, j) => piv[j] + (v - piv[j]) / hk), X: [dot(r.x, AX), 0, dot(r.x, AZ)], Z: [dot(r.z, AX), 0, dot(r.z, AZ)], depth: r.depth / hk };
}
// and a chair's arms (room-touch.js `arms`), the same
function armsInBind(q, S, drop, hk, O, AX, AY, AZ) {
  const out = {};
  for (const L of ['L', 'R']) if (q.arms[L]) { const { depth: _, ...r } = railInBind({ o: q.arms[L].o, x: q.x, z: q.z, depth: 0 }, S, drop, hk, O, AX, AY, AZ); out[L] = { ...r, half: q.arms[L].half / hk, front: q.arms[L].front / hk }; }
  return out;
}
// A weight that comes and goes over CONTACT_S rather than in a frame, a figure each, on the clock it's drawn by
const CONTACT_S = 0.9, contactW = new Map();
function easedW(fid, to, t) {
  let c = contactW.get(fid);
  if (!c || !(t >= c.t && t - c.t < 1)) { if (contactW.size > 400) contactW.clear(); contactW.set(fid, c = { w: to, t }); }
  c.w += Math.max(-(t - c.t) / CONTACT_S, Math.min((t - c.t) / CONTACT_S, to - c.w)); c.t = t;
  return c.w * c.w * (3 - 2 * c.w);
}
// Who is sat beside whom: seated, awake, idle people within PAIR_REACH metres of each other facing the same way,
// each the other's nearest, so three on a sofa make one pair and one on their own. `side` is where the other one
// is, on their left ('L', the body's +x) or right ('R').
const PAIR_REACH = 1.05;
// And who's stood talking to whom: two people on their feet with nothing else to do, STAND_REACH metres apart, each
// within STAND_FACE of facing the other and each the other's nearest. Not a player (`player`), who does their own talking.
const STAND_REACH = [0.5, 1.9], STAND_FACE = 0.95;
function standPairs(L, bodies, out) {
  const can = bodies.filter((b) => b.pose === 'stand' && b.attitude && !b.player && b.turn !== false && !b.clip && b.phase === undefined && !b.rest && (!b.manner || b.manner === 'stand') && !b.onAir && !b.mix && !b.blend && b.at && b.id != null);
  if (can.length < 2 || !L.world) return;
  const k = (L.ft || FT_M) / FT_M, W = can.map((b) => L.world(b.at[0], b.at[1], b.lift || 0));
  const nearest = (i) => {
    let best = -1, bd = STAND_REACH[1];
    for (let j = 0; j < can.length; j++) {
      const dx = W[j][0] - W[i][0], dz = W[j][2] - W[i][2], d = Math.hypot(dx, dz) / k;
      if (i === j || d < STAND_REACH[0] || d > bd || Math.abs(W[j][1] - W[i][1]) > 0.4 * k) continue;
      let dy = Math.atan2(dx, dz) - (can[i].yaw || 0); dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
      if (Math.abs(dy) < STAND_FACE) { bd = d; best = j; }
    }
    return best;
  };
  for (let i = 0; i < can.length; i++) {
    const j = nearest(i);
    if (j < 0 || nearest(j) !== i) continue;
    const a = String(can[i].id), b = String(can[j].id);
    out.set(can[i].id, { key: a < b ? a + '|' + b : b + '|' + a, first: a < b, stand: true, eyes: [W[j][0], W[j][1] + 1.58 * k, W[j][2]] });
  }
}
function pairsOf(L, bodies) {
  const out = new Map();
  standPairs(L, bodies, out);
  const can = bodies.filter((b) => b.pose === 'sit' && !b.clip && b.phase === undefined && !b.rest && !b.manner && !b.mix && !b.blend && b.at && b.id != null);
  if (can.length < 2 || !L.world) return out;
  const k = (L.ft || FT_M) / FT_M, W = can.map((b) => L.world(b.at[0], b.at[1], 0));
  const nearest = (i) => {
    let best = -1, bd = PAIR_REACH;
    for (let j = 0; j < can.length; j++) {
      if (i === j) continue;
      let dy = (can[j].yaw || 0) - (can[i].yaw || 0); dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI;
      const d = Math.hypot(W[j][0] - W[i][0], W[j][2] - W[i][2]) / k;
      if (Math.abs(dy) < 0.7 && d < bd) { bd = d; best = j; }
    }
    return best;
  };
  for (let i = 0; i < can.length; i++) {
    const j = nearest(i);
    if (j < 0 || nearest(j) !== i) continue;
    const yaw = can[i].yaw || 0, side = (W[j][0] - W[i][0]) * Math.cos(yaw) - (W[j][2] - W[i][2]) * Math.sin(yaw) > 0 ? 'L' : 'R';
    const a = String(can[i].id), b = String(can[j].id);
    out.set(can[i].id, { key: a < b ? a + '|' + b : b + '|' + a, first: a < b, side, home: homeSeat(can[i], L) && homeSeat(can[j], L) });
  }
  return out;
}
// Bottoms, a hat and a scarf off the id (slots 72 to 74), or as flags.figure names them ('' or false for none): most
// people wear trousers bareheaded; women roll skirts more often than men, and the Wildblood none of it.
const BOTTOMS_M = [['', 70], ['shorts', 8], ['cutoffs', 4], ['bermudas', 5], ['capris', 1]];
const BOTTOMS_F = [['', 44], ['shorts', 6], ['cutoffs', 5], ['bermudas', 2], ['capris', 6], ['mini', 7], ['pencil', 8], ['aline', 9], ['midi', 8], ['longskirt', 5]];
const HAT_CLOTH = { beanie: FIG_FABRIC.knit, fedora: FIG_FABRIC.plain, bucket: FIG_FABRIC.canvas, flatcap: FIG_FABRIC.plain, cap: FIG_FABRIC.plain };
const HATS = [['', 78], ['beanie', 6], ['cap', 6], ['fedora', 3], ['bucket', 2], ['hardhat', 2], ['flatcap', 3]];
const SCARVES = [['', 88], ['scarf', 5], ['chunky', 3], ['snood', 2], ['bandana', 2]];
const weighed = (list, x) => { let t = 0; for (const [, w] of list) t += w; x *= t; for (const [v, w] of list) if ((x -= w) < 0) return v; return list[0][0]; };
function wardrobeOf(R, fg, soft, cut) {
  if (cut === 'tunic') return {};
  const pick = (k, list, j) => (fg && k in fg ? fg[k] || '' : weighed(list, R(j)));
  return { bottoms: pick('bottoms', soft ? BOTTOMS_F : BOTTOMS_M, 72), hat: pick('hat', HATS, 73), scarf: pick('scarf', SCARVES, 74) };
}
// A man's facial hair, as [name, how often]. A roll, unless his look is settled (flags.figure.facial).
const FACIAL_ROLL = [['clean', 3.2], ['stubble', 2], ['shadow', 1.4], ['moustache', 0.8], ['goatee', 1], ['vandyke', 0.5], ['soulpatch', 0.3], ['chinstrap', 0.4], ['sideburns', 0.4], ['trimmed', 0.8], ['full', 0.8], ['long', 0.25],
  ['mutton', 0.25], ['friendly_mutton', 0.2], ['horseshoe', 0.3], ['anchor', 0.25], ['chin_curtain', 0.15], ['walrus', 0.25], ['fumanchu', 0.06], ['bushy', 0.3], ['forked', 0.08], ['braided', 0.06]];
const facialLook = (name) => { const F = FIGURE_FACIAL[name] || FIGURE_FACIAL.clean; return { beardA: new Float32Array(F.shape || [0, 0, 0, 0]), beardB: new Float32Array(F.more || [0, 0, 0]), beardMesh: F.mesh || '', stubble: F.stubble || 0 }; };
// How an order dresses its people in a room, by the order's id (plugins/roomstage sends an NPC's).
// The others wear the city's clothes.
const ORDER_DRESS = { ideology_wildblood: 'wildblood' };
export const dressOf = (order) => ORDER_DRESS[order] || '';
// Level of detail in a room. Across the room nobody sees an eyelid, so a person drops from the close-up figure to
// the lite one, and the gap between the two distances stops somebody at the line flickering between them.
export const FIGURE_LOD = { on: 0, near: 3.1, far: 3.7 };
const lodOf = new Map();
function levelAt(L, body, asked, eye) {
  // Indoors everybody is the full figure, whatever the distance (David, 2026-11-23): a room is never so big that the
  // lite one goes unnoticed. FIGURE_LOD.on brings the old drop back for a bench.
  if (asked !== 'hd' || !FIGURE_LOD.on) return asked;
  // in metres: a room laid out in feet measures in feet, and there anybody past a metre went lite
  const k = (L.ft || FT_M) / FT_M, p = L.world(body.at[0], body.at[1], 1.5 * k), d = Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]) / k;
  const lv = lodOf.get(body.id) === 'lite' ? (d < FIGURE_LOD.near ? 'hd' : 'lite') : d > FIGURE_LOD.far ? 'lite' : 'hd';
  lodOf.set(body.id, lv);
  return lv;
}
// The figure keys (figure.js buildFigure) a body is drawn with by figurePeople, close up and past FIGURE_LOD.near, so a
// caller can have them built before it draws them (figure-ahead.js, for the street's close-up level). Only a body
// that sets none of the Lab's own picks (build, bottoms, weight…): those change the key after the look.
export const figureLooks = (body) => ['hd', 'lite'].map((lv) => lookOf(body.id, lv, body.dress || '', !!body.sculpt, body.sex || '', body.figure || null, body.wear || null).key);
// `bodies` as peopleBatch takes them, each with a `dress` (dressOf); `level` is figure.js's (`lite`
// on a phone). Returns
// [{ key, rows, col, surf, face, lip, lipstick, iris }] for gl/figure-hd.js.
// `eye` is the camera, and lets a close-up figure drop to the lite one with distance.
// `hour` (the game's) and `now` (ms) give each person their day (npc-day.js), and with it their moments; a caller that
// leaves them out gets the slots as they always were.
// WHO'S DRAWN CLOSE UP, of the bodies whose figure is built (`crowd` on one the street's crowd body can stand in for):
// everybody once the layer's programs are in (`lit`), and till then only those with no stand-in. The crowd leaves out
// everybody in it, so the page's owFigTick and the street's worker both ask this for the two lists and nobody is in both.
export const drawnClose = (bodies, lit) => bodies.filter((b) => lit || !b.crowd);
// A ROOM'S CLOSE-UP PEOPLE AS THE INTERIORS LAYER DRAWS THEM (gl/interiors.js `figLive.recs`): the bodies posed, and
// what a body says of its own drawing put on its record (your head cut away seen from inside it; the podium's wireframe
// printed up to a height). The page's owFigTick and the street's worker (glass/foot-worker.js roomFigs) both make them
// here, so a room's people are drawn alike whichever thread paints it (glass-120.md "Rooms on the worker").
// `by` ({ hour, now, eye }): the game's hour and the clock everybody shares, which is what gives people their day (a yawn,
// a look at the watch, client/shared/npc-day.js), and your eye in the room, which they notice.
// ⚠ WITHOUT IT NOBODY TAKES A MOMENT OR LOOKS AT YOU. From 2026-12-08, when the rooms came off the Room Stage, to 2026-12-30
// neither caller passed it and every room stood through its plain idles. scripts/shapes/actor-moments.mjs reads both calls.
export function roomFigRecs(L, shown, t, by = null) {
  const recs = shown.length ? figurePeople(L, shown, t, { level: 'hd', ...(by || {}) }) : [];
  recs.forEach((q, i) => {
    if (q && shown[i].noHead) q.noHead = shown[i].noHead;
    // whose turn it is in a fight (house-style.js turnInkOf, freelook-view.js owTurns): the line's colour and the wash
    if (q && shown[i].turn) { q.turn = shown[i].turn; q.dim = !!shown[i].dim; }
    // where their floor is, in the room's frame, for their shadow on it (gl/room-figlight.js): the ground under where
    // they stand or sit, a stage's top or a stair's tread included. Not a vat's sleeper, who floats in its fluid.
    if (q && shown[i].tread != null) q.floorY = (L.floor || 0) + shown[i].tread;
    else if (q && shown[i].vat == null && Array.isArray(shown[i].at) && L.groundAt) { const g = L.groundAt(shown[i].at[0], shown[i].at[1], (shown[i].lift || 0) + 0.3); if (Number.isFinite(g)) q.floorY = (L.floor || 0) + g; }
    if (q && shown[i].outline) { q.outline = true; q.outlineForm = 1; q.printAt = shown[i].printAt ?? 99; q.printUp = !!shown[i].printUp; q.armK = shown[i].armK || null; }
  });
  return recs;
}
// `ready(key)` says whether a figure's built (figure-ahead.js figureAhead, which asks for it if not): somebody who isn't
// comes back as { key, waiting: true }, unposed, since posing them would build them here and now. Dropped to the lite
// figure by distance and that one's still to come, they're drawn close up till it is.
export function figurePeople(L, bodies, t = 0, { level: asked = 'hd', eye = null, hour = null, now = null, ready = null } = {}) {
  const out = [], pairs = pairsOf(L, bodies), sitsAs = SEAT.attitudes ? attitudesOf(L, bodies, now != null ? now / 1000 : t) : null;
  for (const body0 of bodies) {
    let body = body0;
    // a body's own `level` wins: the street picks by size on screen, as a long lens makes a far person big
    const level = body.level || (eye ? levelAt(L, body, asked, eye) : asked);
    let o = lookOf(body.id, level, body.dress || '', !!body.sculpt, body.sex || '', body.figure || null, body.wear || null);
    // (the fine close-up head, figure.js faceHd, is every sculpted person's at the close-up level: lookOf's key
    // carries it. It's the head the Figure Lab's man and woman were made on, so it's the one every screen draws.)
    // the Lab's own picks
    if (body.build) o = { ...o, key: { ...o.key, build: body.build } };
    if (body.grit !== undefined && body.grit !== '') o = { ...o, grit: +body.grit };
    for (const k of ['bottoms', 'hat', 'scarf']) if (body[k] !== undefined) o = { ...o, key: { ...o.key, [k]: body[k] } };
    if (body.facial) { const fl = facialLook(body.facial), fv = o.faceV.slice(); fv[2] = fl.stubble; o = { ...o, faceV: fv, beardA: fl.beardA, beardB: fl.beardB, key: { ...o.key, beard: fl.beardMesh } }; }
    if (body.weight !== undefined && body.weight !== '') o = { ...o, key: { ...o.key, weight: Math.round(body.weight * 10) / 10 } };
    if (o.key.sculpt && body.bust != null) o = { ...o, key: { ...o.key, bust: Math.round(body.bust * 10) / 10 } };
    if (o.key.sculpt && body.muscle != null) o = { ...o, key: { ...o.key, def: Math.round(body.muscle * 10) / 10 } };
    if (o.key.sculpt && body.mass != null) o = { ...o, key: { ...o.key, mass: Math.round(body.mass * 10) / 10 } };
    // their legs' and torso's length (figure-proportion.js), as a host or the Lab picks them
    for (const k of ['legLen', 'torsoLen']) if (o.key.sculpt && body[k] != null && body[k] !== '' && Number.isFinite(+body[k])) o = { ...o, key: { ...o.key, [k]: Math.round(+body[k] * 100) / 100 } };
    if (o.key.sculpt && body.butt != null) o = { ...o, key: { ...o.key, butt: Math.round(body.butt * 10) / 10 } };
    // garments off (client/shared/undress.js): the Room Stage says how many, as each comes off in the hands
    if (o.key.sculpt && body.undress?.off > 0) o = { ...o, key: undressKey(o.key, body.undress.layers, body.undress.off, { soft: o.key.bust != null || body.sex === 'female', mature: !!globalThis.__figureMature }) };
    // living thorn's flowers open and shut with their mood (figure-vine.js)
    if (o.key.body?.vine) { const st = bloomStage(body, t); if (st !== o.key.body.vine) o = { ...o, key: { ...o.key, body: { ...o.key.body, vine: st } } }; }
    if (ready && !ready(o.key)) {
      out.push(level !== asked && !body0.level ? figurePeople(L, [{ ...body0, level: asked }], t, { level: asked, eye, hour, now, ready })[0] : { key: o.key, waiting: true });
      continue;
    }
    // `clip` is the stage's when they're walking or talking; a walk's phase is how far they've come
    // a walk is walked in their own gait (actor-gait.js gaitFor): told, or from their mood, age, weight and habit
    const lying = body.pose === 'lie', told = body.clip || (body.pose === 'sit' ? 'sit' : lying ? 'lieBack' : 'idle');
    // (a crowd's `run`, the street's baked run, is the run gait it was baked from: the same steps, close up)
    const clip = told === 'walk' ? gaitFor({ ...body, age: o.age, weight: o.key.weight }, rand(body.id)(88)) : told === 'run' ? GAIT_ALIAS[RUN_GAIT] || RUN_GAIT : GAIT_ALIAS[told] || told, dur = CLIP_DUR[clip] || 4;
    // TURNING (actor-turn.js): stood still and asked to face another way, the chest goes first and the feet step round
    // under them; walking, the heading follows the path on a short spring. From here on `body.yaw` is the way their hips
    // face now, so everything placed off the body (hands on a bar, a reach, a blow) is placed off the body as drawn.
    const tn = turnFor(body0, clip, told, t);
    if (tn) body = { ...body0, yaw: tn.h };
    // SITTING DOWN OR STANDING UP (actor-seat.js): a seated body with `settle` ({ p, up }) is that far through the move,
    // laid on its seated pose in the post hook below. A raised seat's height comes in with its last part (seatLift).
    const sm = SEAT.on && body0.settle && body0.pose === 'sit' && !body0.onAir && !Array.isArray(body0.skin) && !Array.isArray(body0.posed) ? body0.settle : null;
    // ON A BAR STOOL (actor-stool.js): the hips up at the seat, one foot on the floor and the other on the ring, so the
    // frame stays on the floor. `spin` ({ p, d }) is the turn on it, getting on or off (oneworld-people.js stoolNow)
    // (`stool`: given by a host with no layout to read it off, your own body in the street's frame, gl/street-hd.js)
    const stool = SEAT.on && !body0.onAir && !Array.isArray(body0.skin) && !Array.isArray(body0.posed) ? body0.stool || (body0.pose === 'sit' && body0.lift ? stoolOf(L, body0.seat) : null) : null;
    if (stool) body = { ...body, lift: (body.lift || 0) - stool.lift };
    else if (sm && body.lift) body = { ...body, lift: body.lift * seatLift(sm.p, sm.up) };
    // with nothing to do, what they're doing comes off their id and the clock: from what suits how they are, asleep
    // or out cold, or at the work they're at (`manner`, plugins/roomstage)
    const home = homeSeat(body, L);
    const kind0 = lying ? body.rest || (home ? 'lieHome' : 'lie') : body.pose === 'sit' ? (body.rest === 'sleep' ? 'sitSleep' : body.rest === 'out' ? 'sitOut' : body.rest === 'away' ? 'sitAway' : body.manner === 'punter' ? 'sitPunter' : home ? 'sitHome' : atTable(L, body) ? 'sitTable' : 'sit') : body.manner || body.figure?.manner || 'stand';
    const idle = !body.clip && body.phase === undefined && (body.pose === 'sit' || body.pose === 'stand' || lying);
    // CONTACT WITH THE FURNITURE (gl/room-touch.js): idling at a bar, a table, an armrest or with their back to a wall,
    // the hands go on it (finishArms `touch`, below) and a wall is leant on (its own idle list, and stood off it as far
    // as the lean wants)
    // (`tabled`: drawing a chair out from a table or hitching it in, oneworld-people.js: their hands are on that, and
    // they do nothing else meanwhile)
    const scoot = SEAT.on && body.scoot && body.pose === 'sit' && !sm ? { h: hitch(body.scoot.p, body.scoot.up), ...body.scoot } : null;
    const touch = idle && !sm && !body.tabled && !lying && !body.onAir && !body.impact && !body.strike && !body.asleep && !body.out ? touchOfBody(L, body, kind0) : null;
    const kind = touch?.kind === 'wall' ? 'wall' : touch?.kind === 'bar' ? 'atBar' : touch?.kind === 'board' ? 'sitBoard' : kind0;
    // on air (a TV set's people, sequence-player.js) nobody takes a moment: no phone, no watch, no look away
    const day = idle && !body.onAir && hour != null && now != null && body.id != null && !body.rest ? npcDay(String(body.id), now, hour, body.manner || '') : null;
    // on air they hold the plain upright sit: the idle plan's slouches and lean-backs dipped them in the chair
    // (sitting down or standing up, they do nothing else: the plain seat, as they sit it)
    const plan00 = idle && body.tabled && body.pose === 'stand' ? { a: 'idle', pa: t / CLIP_DUR.idle, b: 'idle', pb: t / CLIP_DUR.idle, k: 1 } : idle && (sm || body.tabled) ? { a: 'sitRest', pa: t / CLIP_DUR.sitRest, b: 'sitRest', pb: t / CLIP_DUR.sitRest, k: 1 }
      : idle && !body.onAir ? idlePlan(body.id, kind, t, body.feel || 0, pairs.get(body.id) || null, day, cutIsDress(o.key.cut) || !!FIGURE_BOTTOMS[o.key.bottoms || '']?.skirt) : null;
    // a moment on cue (plugins/roomstage npc-life.js `moment`: { m: 'look.R2', t0 }) over whatever the slot has, from
    // t0 to its end, eased in off the idle; the slot's own takes over again once it's done
    const mc = plan00 && !body.onAir && !body.tabled && body.moment && now != null && !lying && !(kind === 'sitBoard' && !MOMENT_HEAD.has(String(body.moment.m).split('.')[0])) ? (body.pose === 'sit' ? 'sitMo.' : 'mo.') + body.moment.m : null;
    const me = mc && CLIP_DUR[mc] ? (now - body.moment.t0) / 1000 : -1;
    const plan0 = me >= 0 && me < CLIP_DUR[mc] ? (() => {
      const x = Math.min(1, me / 0.6), mv = body.moment.m.split('.')[0], g = MOMENT_GAZE[mv], pb = me / CLIP_DUR[mc], gk = g ? Math.sin(Math.PI * Math.min(1, pb * 1.15)) : 0;
      return { ...plan00, a: plan00.b, pa: plan00.pb, b: mc, pb, k: x * x * (3 - 2 * x), gaze: g ? [g[0] * (/\.R/.test(body.moment.m) ? -1 : 1) * gk, g[1] * gk] : plan00.gaze };
    })() : plan00;
    // a man sits with his knees wide: each clip's 'Wide' twin where it has one (actor3d.js wideKnees)
    // (`stands`: stood about in their own way, actor-stand.js; a clip that only moved the weight about is played as a quiet one)
    const stands = STAND.on && !!body.attitude && body.pose === 'stand' && STAND_KINDS.has(kind0) && !touch && !body.onAir && !body.rest && !body.impact && !body.strike && !body.blend && !body.mix && !body.arms && !body.aim && !body.holds && !(body.reach?.k > 0) && body.id != null && !Array.isArray(body.skin) && !Array.isArray(body.posed);
    const plan = plan0 && body.sex === 'male' ? { ...plan0, a: widen(plan0.a), b: widen(plan0.b) } : plan0 && stands ? { ...plan0 } : plan0;
    if (plan && stands) for (const [c, q] of [['a', 'pa'], ['b', 'pb']]) { const s = STEADY[plan[c]]; if (s) { plan[q] *= CLIP_DUR[plan[c]] / CLIP_DUR[s]; plan[c] = s; } }
    // (`seated` says so for a clip whose name doesn't: the stands' fans, gl/crowd-hd.js)
    const seated = lying || (body.seated ?? (plan ? plan.b : clip).startsWith('sit'));
    // the face: what they're saying, or what the clip does to it, and a blink every few seconds
    const R0 = rand(body.id), M = o.key.sculpt ? withEffort(body.mouth) : null, cf = spunAir(!o.key.sculpt ? null : plan ? actorClipFace(plan.b, plan.pb) : body.clip ? actorClipFace(clip, body.phase ?? (onBeatClip(clip) ? danceTime(t, body.id) / dur : t / dur + rand(body.id)(3))) : null, body.spin);
    // (the face's phase is the pose's, below: a dancer's clips run on the club's beat, so her `air` off the floor read off
    // plain time had her in the air at one point of a clip and her body at another)
    // the eyes settle on something for a couple of seconds, then flick to something else
    const look = Math.floor((t + R0(9) * 7) / (1.8 + 1.6 * R0(10))), gaze = body.gaze || plan?.gaze || [(R0(70 + (look % 24)) - 0.5) * 0.5, (R0(95 + (look % 24)) - 0.5) * 0.22];
    // their mood: how the brows, lids and mouth sit, and how often they blink (frightened, a lot; tired, hardly)
    const X0 = o.key.sculpt ? effortFace(faceLife(moodFace(body, t), body, t, R0), body.mouth) : null;
    // the brows, a nod and a blink on the words they stress (lip-sync.js beatTrack), as much as their mood and how
    // hard the line's said make of it; `beatK` is a host's own share
    const said = body.mouth?.beat ? beatFace(X0, body.mouth.beat, (X0?.beat ?? 1) * (body.mouth.beatK ?? 1) * beatEffort(body.mouth.effort)) : null, X = said ? said.X : X0, nod = said?.nod || 0;
    const every = (3.2 + 3.4 * R0(7)) / Math.max(0.3, X?.blink ?? 1), blinkAt = (t + R0(8) * 9) % every, blink = Math.max(blinkAt < 0.16 ? Math.sin((blinkAt / 0.16) * Math.PI) : 0, said?.blink || 0, cf?.shut || 0, X ? Math.max(0, -X.lid) * 0.42 : 0);
    // `mix` is a host's own blend of two clips ({ a, pa, b, pb, k }), as the Zamboni's driver eases into a wave
    const mx = body.mix && body.sex === 'male' ? { ...body.mix, a: widen(body.mix.a), b: widen(body.mix.b) } : body.mix;
    // HOW THEY'RE SAT (actor-seat.js ATTITUDES): their own legs, hips and lean under whatever seated clip is playing,
    // off their id, the seat and the clock everybody shares, for a host that asks (`attitude`: true, or one given). Not on
    // a clip whose legs are the point of it.
    const stoolAs = stool ? stoolSit(body.id, now != null ? now / 1000 : t, stool.near, stool.row) : null;
    let sitAs = !stool && SEAT.attitudes && body.attitude && body.pose === 'sit' && seated && !lying && !body.onAir && !body.blend && !body.rest && body.id != null && !Array.isArray(body.skin) && !Array.isArray(body.posed)
      && (plan ? [plan.a, plan.b] : mx ? [mx.a, mx.b] : [clip]).every((c) => c.startsWith('sit') && !NO_ATTITUDE.test(c))
      ? (typeof body.attitude === 'object' ? body.attitude : sitsAs?.get(body.id) || sitAttitude(body.id, now != null ? now / 1000 : t, { table: kind0 === 'sitTable', home, male: body.sex === 'male' })) : null;
    if (sitAs && touch?.rest && sitAs.name === 'forward') sitAs = { ...sitAs, name: 'settled' };   // (the lean's the rest's own)
    // HOW THEY'RE STOOD (actor-stand.js STANCES): the same, on their feet
    const standAs = stands && !seated && (plan ? [plan.a, plan.b] : [clip]).every((c) => STAND_CLIPS.test(c))
      ? standAttitude(body.id, now != null ? now / 1000 : t, { male: body.sex === 'male' }) : null;
    if (standAs && typeof body.attitude === 'object') Object.assign(standAs, { was: null, u: 1, ...body.attitude });
    // (a walk with no distance, as the Figure Lab plays a gait, walks on the spot at its own pace)
    // `dir` (radians, positive to their left) is the way a walk goes off the way they face: backwards, sideways, on a
    // diagonal (actor-gait.js gaitDir). `twist` (the same way round) turns the upper body off the legs, on any clip.
    const turn0 = Number.isFinite(body.dir) || Number.isFinite(body.twist) ? { dir: body.dir || 0, twist: body.twist || 0 } : null;
    // AT HER POLE (a dancer whose manner is the pole's, or `pole: true`, actor-pole.js): the pole a quarter of a metre
    // in front of her, in her own frame, which her height scales (hk, below); her surface is the figure she's drawn
    // with, once it's built. Her pose is kept off it but where she presses it, and the shader flattens her against it.
    const poleHk = statureK(o.key, body);
    const atPoleNow = !lying && (body.pole === true || /^pole/.test(body.manner || ''));
    const poleCloud = atPoleNow && figureBuilt(o.key) ? poleCloudOf(buildFigure(o.key)) : null;
    const poleOpt = poleCloud ? { pole: { cloud: poleCloud, id: body.fade ?? body.id, t, at: { x: 0, z: POLE.z / poleHk, r: POLE.r / poleHk, top: POLE.top / poleHk } } } : null;
    // `arms` ({ L, R }: each arm its own clip, phase and weight, actor3d.js armsOver) rides with the turn
    const turn1 = poleOpt ? { ...(turn0 || {}), ...poleOpt } : turn0;
    const turn = body.arms ? { ...(turn1 || {}), arms: body.arms } : turn1;
    // (her hands close round it whether or not her figure's built yet: gl/figure-reach.js polePlan)
    const poleAt = atPoleNow ? { x: 0, z: POLE.z / poleHk, r: POLE.r / poleHk } : null;
    // on air with nothing scripted they hold the sit or stand still: what moves them on TV is the script
    // STRIDE WARPING (animation-blending.md step 4): a ROOM gait's step scaled for how fast they're actually going, the
    // phase carried on a bit of distance at a time, so a change of step never jumps it
    // (`fade`: a body posed off another's id keeps its own ease, or the two swap clips every frame and both stick)
    const fid = body.fade ?? body.id;
    // ON A FLIGHT (actor-stairs.js): `climb` says where on it, and the gait's phase is the step they're on
    const stair = STAIRS.on && body.climb && clip.startsWith('walk') && body.pose === 'stand' ? climbStride(fid, clip, body, t) : null;
    const strided = stair || (body.phase == null && !(body.onAir && !body.clip) && clip.startsWith('walk') && body.walked !== undefined ? strideOf(fid, clip, body.walked, turn ? turn.dir : 0, t, body.toClimb) : null);
    const ph = body.phase ?? (body.onAir && !body.clip ? 0 : strided ? strided.ph : clip.startsWith('walk') && body.walked !== undefined ? body.walked / actorStrideM(clip, turn ? turn.dir : 0) : onBeatClip(clip) ? danceTime(t, body.id) / dur : t / dur + rand(body.id)(3));
    // HOW THEY WALK IT (actor-gait-style.js): their own hips, arms and feet, and no stride quite the last one
    const gaitStyle = GAIT_STYLE.on && strided && !stair && body.id != null ? styleKept(fid, body, o) : null;
    // a change of clip (a new act at the head of a beat, or back to idling) eases over from the last pose
    // `blend` is a host's own mix of several ([[clip, phase, weight], …], actor3d.js actorSkinBlend): a fan in the stands
    const cur = mx || body.blend ? null : plan ? (plan.k > 0.5 ? { c: plan.b, p: plan.pb } : { c: plan.a, p: plan.pa }) : { c: clip, p: ph };
    let xf = cur ? fades.get(fid) : null;
    if (cur) {
      if (!xf) xf = { c: cur.c, p: cur.p, from: null, t0: t };
      // `snap`: no ease (you, sat down: the eye is at the seat at once, and a body still stood there has it inside your chest)
      // (dead blending, motion-style.js: the clip being left goes on at the speed it was going, `v` phase a second)
      else if (xf.c !== cur.c) xf = { c: cur.c, p: cur.p, v: 0, tl: t, from: body.snap ? null : { c: xf.c, p: xf.p, v: xf.v || 0 }, t0: t, sw: true };
      else {
        const dt = t - (xf.tl ?? t), v = dt > 1e-4 && dt < 0.5 ? (cur.p - xf.p) / dt : NaN;
        if (Number.isFinite(v) && Math.abs(v) < 5) xf.v = v;
        xf.tl = t; xf.p = cur.p;
      }
      fades.set(fid, xf);
    }
    // COMIC TIMING (motion-style.js): the filter's wind-up and overshoot, dead blending, the pose drawn on twos
    const styled = motionOn(), toon = styled && MOTION_STYLE.toon > 0 ? { k: MOTION_STYLE.toon, sigma: MOTION_STYLE.toonSigma } : null;
    const dead = styled && MOTION_STYLE.dead;
    // INERTIALIZED (client/shared/inertia.js, docs/proposals/animation-blending.md step 1): a change of clip poses the
    // new clip alone and lays the gap from the old one on it, sprung away with a half-life of a third of the old fade
    // (so its fastest is about the crossfade's fastest), so the body carries its speed into the change instead of two poses averaged. A change of source (a
    // host's mix or blend, or none) counts as a change too. `snap` starts over where it is.
    const inert = INERTIA.on && !body.snap ? inertOf(fid, t) : null;
    if (inert) {
      const attKey = sitAs || stoolAs ? (sitAs || stoolAs).name + (sitAs || stoolAs).side : '', src = (Array.isArray(body.posed) ? 'posed' : mx ? 'mix' : body.blend ? 'blend' : cur?.c || clip) + (sitAs || stoolAs ? '|' + attKey : standAs ? '|stood' : '') + (stair ? '|stair' : '');
      // (a shift of how they're sat is a slow one: a couple of seconds to settle into it)
      if (inert.att && attKey && inert.att !== attKey) inert.slow = t + 2.6;
      inert.att = attKey;
      // (kept until the pose is next worked out: drawn on twos, that may be a frame or two later)
      inert.sw = inert.sw || (inert.src !== undefined && inert.src !== src) || !!xf?.sw;
      inert.half = Math.max(t < (inert.slow || 0) ? 0.32 : 0, 0.35 * (xf?.from ? fadeOf(xf.from.c, xf.c) : CLIP_FADE));
      inert.src = src;
      if (xf) xf.sw = false;
    } else if (body.snap) inertia.get(fid)?.I.reset();
    // (how far a seat's back brings them forward, held through the move: settleFwd; and the pose as last drawn said
    // again in the seat's frame when the move starts, or in the floor's when it ends: reframe)
    const setFwd = sm && body.back != null ? settleFwd(inert, clip, ph, o.key, body.back) : 0;
    if (inert) { if (!sm) inert.setFwd = null; reframe(inert, placeOf(L, body), sm ? 'settle' : lying ? 'lie' : seated ? 'sit' : AT_MACHINE.test(clip) ? 'ride' : 'stand', setFwd, t, body.travel); }
    const seatPost = scoot ? (P) => actorSeatMove.scoot(P, scoot.h, { d: scoot.d, up: scoot.up, hand: body.reach?.side || 'R', hold: body.reach?.k ?? 0 }) : stool && body.spin ? (P) => actorStool.spin(P, body.spin.p, body.spin.d, stoolAs.side) : sm ? (P) => actorSeatMove(P, sm.p, { up: sm.up, lift: stool ? 0 : body0.lift || 0, fwd: setFwd, feet: inert?.seatFeet || null, z: sm.z, hook: stoolAs?.side }) : null;
    const fk = inert ? 1 : xf?.from ? Math.max(0, Math.min(1, (t - xf.t0) / (fadeOf(xf.from.c, xf.c) * (dead ? MOTION_STYLE.deadShare : 1)))) : 1, fe = fk * fk * (3 - 2 * fk);
    const fromP = xf?.from ? (dead ? deadPhase(xf.from.p, xf.from.v, t - xf.t0) : xf.from.p) : 0;
    // whoever's dancing dances it their own way (actor-club.js)
    const dancer = !seated && !lying && body.id != null && (ACTOR_ON_BEAT.has(body.manner) || /^club/.test(clip)) ? dancerKept(fid, body.id) : null;
    const withToon0 = (o) => (toon || dancer ? { ...(o || {}), ...(toon ? { toon } : {}), ...(dancer ? { dancer } : {}) } : o);
    // THE LAYER STACK (actor-layers.js, animation-blending.md step 2): lean, breath and drift on the upper body, from
    // how they've been moving (their walked distance, and their turn as last placed). Not on air, lying or knocked flying.
    const lay = LAYERS.on && !lying && !Array.isArray(body.skin) && !body.onAir ? layerOf(fid, body, t) : null;
    const still = body.rest === 'sleep' || body.rest === 'out' || body.rest === 'away';
    // (whoever's walking a gait, or stood at an idle they've come to a stop in)
    const standing = (!!plan || /^idle/.test(clip)) && !seated && !lying && !atPoleNow, holds = FOOT_LOCK.on && inert && !mx && !body.blend && !body.posed && (standing || !!strided);
    const post0 = inert ? (P) => {
      const n = P.r.length, x = new Float64Array(n + 3);
      x.set(P.r); x[n] = P.root[0]; x[n + 1] = P.root[1]; x[n + 2] = P.root[2];
      inert.nr = n;
      const y = inert.I.feed(x, t, inert.sw, inert.half);
      inert.sw = false;
      const own = holds && { r: P.r.slice(), root: P.root.slice(), feet: P.feet };
      for (let i = 0; i < n; i++) P.r[i] = y[i];
      P.root = [y[n], y[n + 1], y[n + 2]];
      // the feet held to the ground while the change settles (actor-footlock.js)
      // (on to a stair or off one, a planted foot stays where it is and the next one steps to its tread)
      if (inert.stair !== !!stair) { inert.stair = !!stair; if (inert.feet) inert.feet.L.down = inert.feet.R.down = false; }
      if (holds) { actorFootLock(P, own, inert.feet ||= lockState(), t - (inert.ft ?? t), standing); inert.ft = t; } else inert.feet = null;
    } : null;
    // a blow just taken (`impact`, fight-strike.js), in their own frame: the layer stack's reaction (actor-layers.js
    // reactAt) when it's on, else the old knock of the bones after the look (impactBones, below). (`lay` is never a
    // body that brings its own bones or lies down.)
    const hitL = body.impact && lay && LAYERS.react ? (() => { const pl = placeOf(L, body); return impactOf(body.impact, pl.AX, pl.AY, pl.AZ); })() : null;
    // hands on a table or a bar (gl/room-touch.js): leant onto it, as much as the idle's hands are on it
    // (sat along the seat or forward on their knees, their arms are the attitude's own and off the chair's)
    const touchW = touchWeight(touch, plan) * easedW(fid, touch?.arms && sitAs && ATTITUDES[sitAs.name]?.[sitAs.name === 'along' ? 'arm' : 'arms'] ? 0 : 1, t);
    // (at a chessboard the lean is the rest's own: gl/figure-rest.js, below)
    const touchLean = touch?.rest ? 0 : touchW * (TOUCH_LEAN[touch?.kind] || 0);
    // a turn's feet, after the lock (both solve the legs; the turn's is over whatever the lock left), and the chest's
    // share of it on the spine, chest and neck
    const turnPost = tn && (tn.spin || Math.abs(tn.tw) > 1e-4) ? (P) => { if (tn.spin) actorTurnFeet(P, tn); for (const [b, k] of TURN_TWIST) P.r[BN[b] * 3 + 1] += tn.tw * k; } : null;
    const attPost = stool ? (P) => actorStool(P, stool, stoolAs.name, stoolAs.side, statureK(o.key, body) * (o.key.legLen ?? 1)) : standAs ? (P) => actorStand(P, standAs, plan ? (plan.k > 0.5 ? plan.b : plan.a) : clip) : sitAs ? (P) => actorSitAttitude(P, sitAs.name, sitAs.side, { male: body.sex === 'male', arms: !sm && !scoot && !(touch?.hands && !touch.arms) && attitudeArms(plan ? (plan.k > 0.5 ? plan.b : plan.a) : clip) }) : null;
    let stood = null;
    const climbPost = stair ? (P) => { actorClimb(P, climbHere(L, body, stair, statureK(o.key, body)), clip); stood = P.stood; } : null;
    const post = post0 || lay || turnPost || seatPost || attPost || climbPost ? (P) => { climbPost?.(P); attPost?.(P); seatPost?.(P); post0?.(P); turnPost?.(P); if (lay) applyLayers(P, lay.st, t, { seated, still, follow: !atPoleNow && !body.arms && !(body.reach?.k > 0), hit: hitL, lean: touchLean }); } : null;
    const withToon = (o) => { const w = withToon0(o); return post ? { ...(w || {}), post } : w; };
    // `skin`: a body that brings its own bones (street-ragdoll.js, somebody knocked flying), in the frame placeOf
    // puts them in. Nothing plants their feet, turns their head or stands them in their build.
    const ragged = Array.isArray(body.skin);
    // `posed`: a pose keyed by hand (client/shared/pose-keys.js, a beat's `pose`) as the actor rig's skin, stood in
    // their build like any clip's frame
    const poseRaw = () => (Array.isArray(body.posed) ? body.posed : mx ? actorSkinMix(mx.a, mx.pa, mx.b, mx.pb, mx.k, withToon(null)) : body.blend ? actorSkinBlend(body.blend, post ? { post } : null) : fk < 1 ? actorSkinMix(xf.from.c, fromP, cur.c, cur.p, fe, withToon(body.arms ? { ...(poleOpt || {}), arms: body.arms } : poleOpt)) : plan ? actorSkinMix(plan.a, plan.pa, plan.b, plan.pb, plan.k, withToon(body.arms ? { ...(poleOpt || {}), arms: body.arms } : poleOpt)) : actorSkinAt(clip, ph, withToon(strided ? { ...(turn || {}), stride: strided.sk, ...(gaitStyle ? { style: gaitStyle } : {}) } : turn)));
    // (part-way through sitting down or standing up, part-way between a standing body's build and a seated one's: a
    // seated body's longer legs fold where a standing one's lift the hips, and its arms hang closer)
    const poseNow = () => {
      const raw = poseRaw(), sat = stance(raw, o.key, seated ? 0.3 : 1, lying ? 'lie' : seated ? 'sit' : 'stand'), e = sm ? seatCurves(sm.p, sm.up).e : 1;
      if (!(e < 1)) return sat;
      const stood = stance(raw, o.key, 1, 'stand');
      return sat.map((m, b) => { const n = stood[b]; if (!m || !n || m === n) return m; const x = new Float32Array(16); for (let k = 0; k < 16; k++) x[k] = n[k] + (m[k] - n[k]) * e; return x; });
    };
    // on twos: the pose kept until their next step, unless it's a walk (the feet would slide), a hand-keyed pose, or the
    // clip, the seat or the figure changed under it
    const stepping = styled && MOTION_STYLE.step > 0 && !ragged && !Array.isArray(body.posed) && !clip.startsWith('walk') && body.walked === undefined
      // (a blow comes on its own drawings, fight-strike.js fightClipMs: held again on this clock, the drawing it lands on
      // could show the body from the one before)
      && !(cur && FIGHT_STEP.hz && strikeOf(cur.c))
      // (nor through a turn's steps: the frame turns every frame, and a held pose's feet would be dragged round with it)
      && !tn?.busy && !body.spin;
    let S0;
    if (ragged) S0 = body.skin;
    else if (stepping) {
      const q = stepOf(t, R0(11)), held = steps.get(fid), sig = clip + '|' + (cur?.c || '') + '|' + (seated ? 1 : 0);
      if (held && held.q === q && held.sig === sig && held.key === o.key) S0 = held.S;
      else { S0 = poseNow(); steps.set(fid, { q, sig, key: o.key, S: S0 }); }
    } else S0 = poseNow();
    // a figure that stands hunched (flags.figure.hunch, radians: the In Between's attendant): leant from the small of the
    // back, its arms put back to hang as they did; `body.lean` more on top while it leans in over you (freelook-view.js
    // arrivalLean)
    const hunch = +(body.figure?.hunch || 0) + (+body.lean || 0);
    if (hunch && !seated && !ragged) { S0 = S0.slice(); hunchOf(S0, hunch); }   // (a copy: a clip's frame may be shared)
    const { O, AX, AY, AZ } = placeOf(L, body);
    // lying, longer legs put the hips further up the bed (figure-proportion.js): the body goes back down it as far, so
    // the head stays on the pillow and the feet reach further
    if (lying && S0.raise) for (let r = 0; r < 3; r++) O[r] -= AY[r] * S0.raise;
    if (touch?.back) for (let r = 0; r < 3; r++) O[r] += AZ[r] * touch.back;
    if (lay) turnOf(lay, AZ, t);
    // caressed (room-stage.js `caressed`): they lean into the hand where it is, on top of whatever they're doing
    const cz = caressOf(body, t, O, AX);
    if (cz && !ragged && !lying) { S0 = S0.slice(); leanIntoTouch(S0, cz, t); }
    // a seat with a back (a sofa's cushions, `back` metres behind the seat spot): however far the clip leans
    // them back, the back of the hips, ribs and skull stay on its face, the whole body brought forward to it
    let backZ = null;
    if (seated && !lying && body.back != null) {
      let worst = 0;
      for (const [b, p] of BACK_PROBES) { const z = at(S0[b], p)[2]; if (-body.back - z > worst) worst = -body.back - z; }
      // (through a sit-down or a stand-up it's what it is sat, so the frame doesn't creep under their planted feet)
      const fwd = sm ? setFwd : Math.min(0.35, worst);
      if (inert && !sm) inert.lastFwd = fwd;
      backZ = -body.back - fwd;
      for (let r = 0; r < 3; r++) O[r] += AZ[r] * fwd;
    }
    // sat at a chessboard with nothing to move: resting on it, one way and then another (gl/figure-rest.js). The trunk
    // goes over first, and the hands after the head's turned, with the rest of the arms
    const boardRest = touch?.rest && REST.on && touchW > 0.001 && seated && !ragged ? { plan: restAt(body.id, now != null ? now / 1000 : t, body.reach), rail: railInBind(touch.rest, S0, dropOf(S0, o.key, cf), statureK(o.key, body), O, AX, AY, AZ) } : null;
    if (boardRest) S0 = restTrunk(S0, boardRest.plan, boardRest.rail, touchW);
    // sat in a chair with arms: leant on one of them, or a hand on each, or neither
    const armRest = touch?.arms && ARMREST.on && touchW > 0.001 && seated && !ragged ? { arms: armsInBind(touch, S0, dropOf(S0, o.key, cf), statureK(o.key, body), O, AX, AY, AZ) } : null;
    if (armRest) { const q = armTrunk(S0, armRestAt(body.id, now != null ? now / 1000 : t), armRest.arms, touchW); S0 = q.S; armRest.w = q.w; }
    // what they're reaching for, and sat down, the lean that takes
    const reach = reachOf(body, O, AX, AY, AZ, seated && !lying && !ragged && body.reach?.w ? { piv: seatPivot(S0), hk: statureK(o.key, body), drop: dropOf(S0, o.key, cf) } : null);
    if (reach && seated && !lying && !ragged) { S0 = S0.slice(); leanToReach(S0, reach); }
    const rails = stair && stood ? railsOf(L, body, stair, statureK(o.key, body), stoodOn(solesOf(o.key), S0, stood)) : null;
    // the head goes where the eyes go, and turns to whoever's watching when they come close
    // a mood carries the head its own way and sends the eyes somewhere (expressions.js headP to gazeY)
    const gazeM = X ? [gaze[0] + 0.5 * (X.gazeX || 0), gaze[1] + 0.3 * (X.gazeY || 0)] : gaze, att = X ? [0.3 * (X.headP || 0), 0.3 * (X.headY || 0), 0.3 * (X.headR || 0)] : null;
    // stood with somebody (standPairs): their eyes on them for as much of what they're doing as it wants, in looks of 4 s or so
    const by = plan?.see && !body.watch && !body.gaze && !plan.gaze ? pairs.get(body.id) : null, sees = by?.eyes && R0(400 + (Math.floor(t / (3.4 + R0(17))) % 40)) < plan.see ? { ...body, watch: by.eyes, watchHold: true } : body;
    const { S: S1l, eyes } = lying || ragged ? { S: S0, eyes: gazeM } : lookAround(S0, sees, kind, O, AX, AY, AZ, body.turn === false || body.id === 'you' ? null : eye, gazeM, t, att, nod);
    // a blow just taken (`impact`, fight-strike.js): the part hit knocked along the blow's line, over the clip and the look
    const S1a = body.impact && !hitL && !lying && !ragged ? impactBones(S1l, impactOf(body.impact, AX, AY, AZ)) : S1l;
    // the collarbones, from where the arms point (every close-up body is weighted to them)
    const S1 = shoulderGirdle(S1a);
    // the grown bones, off the posed ones (only a mutated body has anything on them)
    const S2g = o.key.body ? growBones(S1, t, R0(66)) : S1;
    // the eye stalks, if it has them, and how each lens is lit
    const lens = o.key.body?.stalks ? {} : null;
    const S2 = lens ? stalkBones(S2g, body, t, R0(67), O, AX, AY, AZ, statureK(o.key, body), lens) : S2g;
    // the hands, and the arms finished so what's in a hand arrives at the mouth, the nose or the arm (gl/figure-reach.js)
    const playing = mx ? (mx.k > 0.5 ? mx.b : mx.a) : cur ? cur.c : clip;
    // a phone comes out of a pocket and goes back in one (phoneDraw), unless the hands are wanted for something now
    const draw = phoneDraw(fid, playing, cur ? cur.p : 0, t, { busy: ragged || atPoleNow || !!(rails || body.strike || body.aim || body.reach?.k > 0 || body.holds?.L || body.holds?.R), props: propsOf(o.key.prop || '') }) || false;
    const arms = finishArms(S2, { draw, clip: playing, key: o.key, grip: holding(body.fingers ? flexGrip(body.fingers, t, R0(68)) : GRIP_LIVE[playing] ? GRIP_LIVE[playing](t, +body.phase || 0) : gripOf(playing), o.key.prop), props: propsOf(o.key.prop || ''), holds: body.holds || {}, meal: body.meal || false, t, id: body.id, lift: body.lift || 0, table: Array.isArray(body.meal?.at) && L.world ? L.world(0, 0, body.meal.at[2])[1] - L.world(0, 0, 0)[1] : null, reach: rails || reach, strike: strikeOfBody(body, O, AX, AY, AZ, statureK(o.key, body)), aim: body.aim?.local ? { side: body.aim.side, goal: body.aim.local, k: body.aim.k, out: body.aim.out } : null, mood: body.rest === 'sleep' || body.rest === 'out' || body.asleep || body.out ? null : body.mood || null, pole: poleAt, phase: cur ? Math.min(0.999, Math.max(0, cur.p)) : 0, stature: poleHk, touch: boardRest ? restHands(S2, boardRest.plan, boardRest.rail, touchW) : armRest ? armHands(S2, armRest.arms, armRest.w, touchW) : touch?.hands && touchW > 0.001 ? handsInBind(touch, touchW, S2, o.key, seated, cf, statureK(o.key, body), O, AX, AY, AZ, !!reach) : null });
    let S = arms.S;
    keepArms(fid, S);
    { const lk = +(body.limb || body.figure?.limb || 1); if (lk > 1.001 && lk < 1.3) longLimbs(S, lk); }
    // a smear on the drawing before a blow lands (docs/proposals/clip-lab.md): after the arm's been solved onto what it's
    // thrown at, with the rest of the comic timing and only then
    if (styled && cur && !ragged) { const sm = actorSmears(cur.c, cur.p, strikeOf(cur.c) ? FIGHT_STEP.hz : MOTION_STYLE.step); if (sm) smearBones(S, sm, strikeOfBody(body, O, AX, AY, AZ, statureK(o.key, body))?.goal); }
    // stood on the floor: the lowest sole point at zero, as the bake drops its frames. Lying, the feet are where
    // placeOf puts them, and a knee drawn up mustn't slide the whole body up the bed
    let drop = lying || ragged ? 0 : Infinity;
    if (stood) drop = stoodOn(solesOf(o.key), S, stood);
    else if (!lying && !ragged) for (const v of solesOf(o.key)) {
      let y = 0;
      for (let k = 0; k < 4; k++) { if (!v.w[k]) continue; const m = S[v.b[k]]; y += v.w[k] * (m[1] * v.p[0] + m[5] * v.p[1] + m[9] * v.p[2] + m[13]); }
      if (y < drop) drop = y;
    }
    // (a body on the floor, laid there by its clip: the lowest of its skin, not its soles. actor3d.js laidDown)
    if (cf?.laid && !lying && !ragged) drop = lowestDown(o.key, S);
    if (!Number.isFinite(drop)) drop = 0;
    // a clip that leaves the floor (actor3d.js jump) says how high, so she isn't stood back down on it
    if (cf?.air) drop -= cf.air;
    // and one that hangs in the air (actor-jump.js) keeps its hips where they'd be standing, the legs coming up under them
    if (cf?.hang) drop *= 1 - cf.hang;
    // their height (a player's own, flags.figure.height, or the Lab's pick), metres to the crown: the posed body scaled
    // about the floor under it; sat down, about where the hips rest on the seat, so a tall man still sits on the chair;
    // lying, about the head, so it stays on the pillow and the feet reach as far as they reach.
    // (Until 2026-12-24 a sat or lying body was scaled about the pelvis matrix's translation, a point 0.95 m under the
    // hips: at 2.05 m the body sat 12 cm over the chair with its feet off the floor.)
    const hk = statureK(o.key, body);
    const piv = lying ? headPivot(S) : seated ? seatPivot(S) : [0, drop, 0];
    // (part-way through sitting down or standing up, part-way between the seat and the floor they stand on in front of
    // it: actor-seat.js)
    if (sm) { const e = seatCurves(sm.p, sm.up).e, fl = [0, drop, (sm.z ?? actorSeatMove.stand[1]) - setFwd]; for (let j = 0; j < 3; j++) piv[j] = fl[j] + (piv[j] - fl[j]) * e; }
    // sat down and scaled about the seat, a tall body's feet would be under the floor and a short one's hang over it:
    // each foot is put where the scale brings it back to where the clip had it, the knee solved again (feetBy)
    if (seated && !lying && !ragged && Math.abs(hk - 1) > 1e-3) {
      const lo = [Infinity, Infinity];
      for (const v of solesOf(o.key)) {
        let y = 0;
        for (let k = 0; k < 4; k++) { if (!v.w[k]) continue; const m = S[v.b[k]]; y += v.w[k] * (m[1] * v.p[0] + m[5] * v.p[1] + m[9] * v.p[2] + m[13]); }
        const side = v.p[0] > 0 ? 0 : 1;
        if (y < lo[side]) lo[side] = y;
      }
      const dy = lo.map((y) => (Number.isFinite(y) ? (y - piv[1]) * (1 / hk - 1) : 0));
      S = feetBy(S, dy[0], dy[1]);
    }
    // laid down, the lowest of the skin rests on the bed's top, whatever the pose has done (on the side the hips
    // and shoulder are wider than the back is deep, and a knee drawn up mustn't go through the mattress)
    if (lying) { const lift = 0.01 - LIE_BACK - lowestBack(o.key, S, piv, hk); for (let r = 0; r < 3; r++) O[r] += AZ[r] * lift; }
    // the table in front of them and anything else beside them (onSurfaces)
    const tests = [];
    if (body.table?.h) { const tb = body.table, fl = drop - (body.lift || 0); tests.push((q, cl) => (q[2] < (tb.near ?? 0.15) || q[2] > (tb.far ?? 1) ? null : { dy: fl + tb.h + cl - q[1], edge: q[2] - (tb.near ?? 0.15), thick: tb.thick ?? 0.09 })); }
    for (const sf of body.surfaces || []) tests.push((q, cl) => {
      const sc = piv.map((v, j) => v + hk * (q[j] - v)), w = [0, 1, 2].map((r) => O[r] + AX[r] * sc[0] + AY[r] * (sc[1] - drop) + AZ[r] * sc[2]);
      if (w[0] < sf.u0 || w[0] > sf.u1 || w[2] < sf.v0 || w[2] > sf.v1) return null;
      return { dy: (sf.h + cl - w[1]) / hk, edge: Math.min(w[0] - sf.u0, sf.u1 - w[0], w[2] - sf.v0, sf.v1 - w[2]), thick: sf.thick ?? 0.09 };
    });
    const held = propsOf(o.key.prop || ''), anchors = {}, land = {};
    for (const [L, sd] of [['L', 1], ['R', -1]]) if (held[L] && propUpright(held[L])) anchors[L] = propBind(held[L], sd, handScaleOf(o.key, sd));
    // a slam's hit, from the hand down to the table to the hold
    if (cur && /^(sit)?[sS]lam$/.test(cur.c)) { const q = ((cur.p % 1) + 1) % 1; if (q > 0.42 && q < 0.7) land.R = true; }
    const SP = tests.length ? onSurfaces(S, tests, { L: held.L ? 0.06 : 0.05, R: held.R ? 0.06 : 0.05 }, anchors, land) : Array.from(S);
    // and out of the walls and the tall pieces beside them (offWalls)
    const toWorld = (q) => { const sc = piv.map((v, j) => v + hk * (q[j] - v)); return [0, 1, 2].map((r) => O[r] + AX[r] * sc[0] + AY[r] * (sc[1] - drop) + AZ[r] * sc[2]); };
    const wt = wallTest(L, body, toWorld, hk, AX, AY, AZ, playing);
    // a crate they're lifting (figure-reach.js crateAt), into the room; once it's set down it stays where it was put
    // for as long as they're in a scene (room-scene.js marks their body `scene`), so it doesn't vanish off the stack
    const crateRec = crateInRoom(body, arms.crate, toWorld, AX, AY, AZ);
    // and out of the seat's back: an elbow or a hand below the shoulders can't be behind its face (the cushion is
    // there); above them an arm may lie along its top, as a sprawl puts it
    let bt = null;
    if (backZ !== null) {
      const top = Math.min(at(SP[BN.uarmL], JOINT.uarmL)[1], at(SP[BN.uarmR], JOINT.uarmR)[1]) - 0.06;
      bt = (q, cl) => (q[1] < top && q[2] < backZ + cl ? { pen: backZ + cl - q[2], n: [0, 0, 1] } : null);
    }
    const tw = wt && bt ? (q, cl) => { const a = wt(q, cl), b = bt(q, cl); return !a ? b : !b ? a : a.pen > b.pen ? a : b; } : wt || bt;
    if (tw) offWalls(SP, tw);
    // an upright prop's bone: carried from its place on the hand in bind space to where the hand has put it, unturned
    for (const [L, sd] of [['L', 1], ['R', -1]]) {
      if (!held[L] || !propUpright(held[L])) continue;
      const A = propBind(held[L], sd, handScaleOf(o.key, sd)), Hp = at(SP[BN['hand' + L]], A), bi = BN['prop' + L];
      for (let i = SP.length; i <= bi; i++) SP[i] = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
      SP[bi] = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, Hp[0] - A[0], Hp[1] - A[1], Hp[2] - A[2], 1);
    }
    // each bone's 3×4, bind space into the room: placed (O + AX x + AY (y - drop) + AZ z) after its skin matrix
    const rows = new Float32Array(NBONE * 12);
    for (let b = 0; b < Math.min(NBONE, SP.length); b++) {
      // scaled about the pivot into a scratch matrix, not a fresh one a bone (every street body has a height)
      const m0 = SP[b] || S[b];
      let m = m0;
      // (of the same kind as the bone's own: `.map` on a Float32Array rounded to float32, and a turned bone is one)
      if (hk !== 1) { m = m0 instanceof Float32Array ? HK_32 : HK_64; for (let i = 0; i < 16; i++) m[i] = i === 12 || i === 13 || i === 14 ? hk * m0[i] + (1 - hk) * piv[i - 12] : i % 4 === 3 ? m0[i] : hk * m0[i]; }
      for (let r = 0; r < 3; r++) {
        const o4 = b * 12 + r * 4;
        for (let c = 0; c < 4; c++) rows[o4 + c] = AX[r] * m[c * 4] + AY[r] * m[c * 4 + 1] + AZ[r] * m[c * 4 + 2];
        rows[o4 + 3] += O[r] - AY[r] * drop;
      }
    }
    // the cloth's lag: where the hips were a moment ago, eased toward where they are, less where they are
    const hip = [rows[3], rows[7], rows[11]], sp = springs.get(body.id) || { p: hip.slice(), t };
    const ek = 1 - Math.exp(-Math.max(0, Math.min(0.1, t - sp.t)) * 7);
    for (let i = 0; i < 3; i++) sp.p[i] += (hip[i] - sp.p[i]) * ek;
    sp.t = t; springs.set(body.id, sp);
    let sway = [sp.p[0] - hip[0], (sp.p[1] - hip[1]) * 0.3, sp.p[2] - hip[2]];
    const sl = Math.hypot(...sway); if (sl > 0.15) sway = sway.map((v) => (v * 0.15) / sl);
    // the bust's bounce: a damped spring on a point of the bust, so a step sets it moving and it settles a beat
    // later (gl/figure-hd.js jiggle). Only a sculpted body with a bust carries one. It's driven by the clip's own
    // pose (S0, before the head and chest turn to look at the camera) and by the body's travel through the room,
    // never by which way the body faces, so turning the camera (a mirror turns you with it) moves nothing.
    // The seat's the same off the pelvis, a little stiffer. What they wear holds both still (bounceHold).
    // where the body stands in the layout's own frame (body.at), carried into the room with this frame's L.world:
    // the room's placing moves as the viewer walks (it's kept about them), and only the body's own travel may move the flesh
    const hu = body.at?.[0] ?? 0, hv = body.at?.[1] ?? 0;
    // (a host whose layout is placed about the camera, the street's, sends `travel`: the body's place with the camera
    // left out, so only its own movement reaches the springs. L.world is affine, so a difference carries the same.)
    const tr = body.travel;
    const here = tr ? { u: tr[0], v: tr[1], h: tr[2], world: (a, b, c) => L.world(a, b, c) }
      : { u: hu, v: hv, h: body.ground ?? (L.baseAt?.(hu, hv) || 0) + (body.lift || 0), world: (a, b, c) => L.world(a, b, c) };
    const jiggle0 = o.key.sculpt && (o.key.bust ?? 0) > 0 ? bounceOf(body.id + '|c', at(S0[FIGURE_BONE.chest], BUST_AT), drop, O, AX, AY, AZ, t, JIGGLE, bustHold(o.key), here) : null;
    // a bust with nothing holding it up hangs a little lower at rest, more the bigger it is (David 2026-12-02: natural
    // breasts hang and sway unless in a bra); a bra or a fitted top lifts it back to the figure's own shape
    const hang = jiggle0 && o.key.wear?.top === false ? 0.014 * Math.min(1, o.key.bust) : 0;
    const jiggle = jiggle0 && hang ? [0, 1, 2].map((r) => jiggle0[r] - AY[r] * hang) : jiggle0;
    const groinJ = o.key.sculpt && o.key.groin === 'm' && o.key.wear?.legs === false && (o.key.level === 'hd' || o.key.level === 'lite') ? bounceOf(body.id + '|g', at(S0[FIGURE_BONE.pelvis], GROIN_AT), drop, O, AX, AY, AZ, t, GROIN_JIGGLE, 1, here) : null;
    const seatJ = o.key.sculpt && (o.key.butt ?? 0) > 0 ? bounceOf(body.id + '|p', at(S0[FIGURE_BONE.pelvis], SEAT_AT), drop, O, AX, AY, AZ, t, SEAT_JIGGLE, seatHold(o.key), here) : null;
    // the hair's swing: the same spring on the back of the crown, slow and loose, so a step or a turn of the head
    // throws long hair and it settles over a second (gl/figure-hd.js hairSway). Nothing for a crop. Only a run stirs it (HAIR_SWING.run).
    // (yours is thrown by a run and nothing else, since your body turns with the camera; anybody else's by all they do: HAIR_FREE)
    const mine = body.turn === false || body.id === 'you' || Array.isArray(body.look), spin = mine ? 0 : spinOf(body.id, body.yaw || 0, t), hairHold = mine ? 0.35 : 0.6;
    const hairJ = o.key.sculpt && hairLoose(o.key.style, o.key.beard) > 0 ? bounceOf(body.id + '|h', at(S0[FIGURE_BONE.head], mine ? HAIR_AT : HAIR_BACK), drop, O, AX, AY, AZ, t, mine ? HAIR_SWING : HAIR_FREE, hairHold, here, spin) : null;
    // (the rest of the lock, three links chained off the root's spring, each following the one before: figure-hd.js hairSway)
    const hairL = hairJ ? (mine ? HAIR_LINKS : HAIR_LINKS_FREE).map((K, i) => linkOf(body.id + '|h' + (i + 2), body.id + (i ? '|h' + (i + 1) : '|h'), AX, AY, AZ, t, K, hairHold, spin)) : null;
    const [hairJ2, hairJ3, hairJ4] = hairL || [null, null, null];
    // a long coat's or skirt's panels: four springs round it, each hung off its thigh, and a link below each for the
    // hem, so a stride kicks the front, the back trails, and a stop swings it all on past the legs (figure-hd.js coatSway)
    const coat = coatOf(o.key, body.id, S0, drop, O, AX, AY, AZ, t, here, spin);
    const nip = o.key.sculpt ? [...bustApex(o.key.bust ?? (softHead(o.key.head) ? 0.35 : 0), o.key.weight ?? null, fittedBody(o.key)), ...nipK(o.key.mis)] : null;
    // (a chrome figure, flags.figure.chrome, is mirror on any screen: a plain scene here, which GLASS fills in with what it reflects)
    // her pole in the room for the shader's press ([x, z, r, foot, top], gl/figure-hd.js uPole)
    const poleRec = atPoleNow ? [O[0] + AZ[0] * POLE.z, O[2] + AZ[2] * POLE.z, POLE.r, O[1] - 0.02, O[1] + POLE.top] : null;
    out.push({ ...(poleRec ? { pole: poleRec } : {}), ...(body.wounds?.length ? { wounds: body.wounds } : {}), ...(lens ? { lens } : {}), ...(body.wake != null ? { wake: Math.max(0, Math.min(1, body.wake)) } : {}), ...(body.figure?.chrome ? { chrome: { t } } : {}), key: o.key, rows, sway, coat, jiggle, seatJ, groinJ, squeeze: cf?.squeeze || 0, hairJ, hairJ2, hairJ3, hairJ4, nip, flex: flexOf(SP), floor: O[1], print: o.print, badge: o.badge || 0, badgeClub: o.badgeClub, hatF: o.hatF, hatU: o.hatU, scarfC: o.scarfC, hands: blendHands(body.id, playing, arms.hands, t), hold: arms.hold, on: arms.on, ...(crateRec ? { crates: crateRec } : {}), plate: arms.plate ? toWorld(arms.plate.o) : null, knifeDown: arms.knifeDown, clip: playing, col: o.col, surf: o.surf, fab: o.fab, mut: o.mut || 0, mutCol: o.mutCol, tat: o.tat || 0, tatArt: o.tatArt || 0, tatCol: o.tatCol, ...(Array.isArray(body.tatWork) ? { tatWork: new Float32Array(body.tatWork) } : {}), blink2: o.key.body?.head2 ? blinkOf(t + 1.7, R0) : 0, grit: o.grit || 0, face: o.face, lip: o.lip, lipstick: o.lipstick, iris: o.iris, faceV: o.faceV, age: o.age, smile: X ? Math.min(1, Math.max(o.smile, X.smile)) : o.smile, trim: o.trim, tie: o.tie,
      expr: X ? [X.browIn, X.browUp, X.lid, X.frown] : null, sneer: X?.sneer || 0, expr2: X ? [X.browL || 0, X.browR || 0, X.squint || 0, X.smirk || 0] : null, wink: X ? [X.winkL || 0, X.winkR || 0] : null, beardA: o.beardA, beardB: o.beardB,
      // the words' mouth over the mood's, the mood easing back in as a line ends (lip-sync.js mouthUnder)
      ...((u) => ({ mouthA: [u.open, u.wide, u.round], mouthB: [u.press, u.teeth, u.tongue] }))(mouthUnder(M, X, cf)), ...(X ? faceRigOf(X) : {}), blink: o.key.sculpt ? Math.max(blink, Math.min(0.32, Math.max(0, -eyes[1]) * 1.3)) : 0, faceUp: faceUpOf(o.key), chinLong: chinLongOf(o.key), realEye: o.key.sculpt && o.key.level === 'hd', portrait: o.portrait, marks: o.marks || null, gaze: eyes, gloves: o.gloves, glove: o.glove, neck: o.neck, slit: o.slit, wild: o.wild, mark: o.mark, markCol: o.markCol, wrapCol: o.wrapCol });
  }
  return out;
}
// Somebody's look as figurePeople draws it, without posing them: the key, colours, face and the rest of a record,
// for a caller that poses the figure itself (gl/ballpark-figures.js hangs it on Deadball's rig). It builds nothing:
// figurePeople finds the soles off the built mesh, which is a whole figure built on the page.
export function figureLook(body, level = 'hd') {
  let o = lookOf(body.id, level, body.dress || '', !!body.sculpt, body.sex || '', body.figure || null, body.wear || null);
  if (body.facial) { const fl = facialLook(body.facial), fv = o.faceV.slice(); fv[2] = fl.stubble; o = { ...o, faceV: fv, beardA: fl.beardA, beardB: fl.beardB, key: { ...o.key, beard: fl.beardMesh } }; }
  const nip = o.key.sculpt ? [...bustApex(o.key.bust ?? 0, o.key.weight ?? null, fittedBody(o.key)), ...nipK(o.key.mis)] : null;
  return { key: o.key, nip, print: o.print, badge: o.badge || 0, badgeClub: o.badgeClub, hatF: o.hatF, hatU: o.hatU, scarfC: o.scarfC, col: o.col, surf: o.surf, fab: o.fab, mut: o.mut || 0, mutCol: o.mutCol, tat: o.tat || 0, tatArt: o.tatArt || 0, tatCol: o.tatCol, grit: o.grit || 0, face: o.face, lip: o.lip, lipstick: o.lipstick, iris: o.iris, faceV: o.faceV, age: o.age, smile: o.smile, trim: o.trim, tie: o.tie,
    expr: null, sneer: 0, beardA: o.beardA, beardB: o.beardB, mouthA: [0, 0, 0], mouthB: [0, 0, 0], blink: 0, faceUp: faceUpOf(o.key), chinLong: chinLongOf(o.key), realEye: o.key.sculpt && o.key.level === 'hd', portrait: o.portrait, marks: o.marks || null, gaze: [0, 0],
    gloves: o.gloves, glove: o.glove, neck: o.neck, slit: o.slit, wild: o.wild, mark: o.mark, markCol: o.markCol, wrapCol: o.wrapCol };
}
// Somebody's face as their mood (client/shared/expressions.js) has it, eased per person so a mood comes on rather than
// snaps. `mood` is the server's { m, i, s }: `s` is how many seconds it has left, counted from when it arrived.
const faces = new Map(), moodEnds = new WeakMap();
// A face at rest isn't still. Every few seconds, on the person's own clock, something small crosses it and goes:
// both brows up, one brow, the lips pressed, the nostrils, half a smirk, the eyes narrowing. Not asleep or out
// cold, and not over a mood strong enough to be the whole face already.
const clamp1 = (v) => Math.max(-1, Math.min(1, v));
function faceLife(X, body, t, R0) {
  if (!X || body.rest === 'sleep' || body.rest === 'out' || body.rest === 'away' || body.asleep || body.out) return X;
  const span = 3.4 + 3.2 * R0(151), u = (t + R0(150) * 9) / span, beat = Math.floor(u), ph = u - beat, on = 0.22 * (1.4 - 0.6 * R0(152));
  if (ph > on) return X;
  const a = (0.24 + 0.2 * R0(153 + (beat % 5))) * Math.sin(Math.PI * ph / on) ** 2, kind = Math.floor(R0(158 + (beat % 9)) * 6), Y = { ...X };
  if (kind === 0) { Y.browL = (Y.browL || 0) + a; Y.browR = (Y.browR || 0) + a; }
  else if (kind === 1) Y[R0(167) < 0.5 ? 'browL' : 'browR'] = (Y[R0(167) < 0.5 ? 'browL' : 'browR'] || 0) + 1.3 * a;
  else if (kind === 2) Y.press = (Y.press || 0) + 1.2 * a;
  else if (kind === 3) Y.flare = (Y.flare || 0) + 1.5 * a;
  else if (kind === 4) Y.smirk = (Y.smirk || 0) + (R0(168) < 0.5 ? 1 : -1) * a;
  else Y.squint = (Y.squint || 0) + a;
  return Y;
}
// What the face's surface does for a mood (gl/figure-hd.js faceRig, uRigA to uRigC): each brow, the knit, the
// cheeks; each corner of the mouth, the pout, the nostrils; the jaw to one side and forward, the upper lip, the puff.
function faceRigOf(X) {
  const sm = X.smile || 0, fr = X.frown || 0, sk = X.smirk || 0;
  return {
    rigA: [clamp1((X.browL || 0) + 0.7 * (X.browUp || 0) - 0.25 * (X.browIn || 0)), clamp1((X.browR || 0) + 0.7 * (X.browUp || 0) - 0.25 * (X.browIn || 0)), X.browIn || 0, Math.min(1, (X.cheek || 0) + 0.7 * (X.squint || 0) + 0.5 * sm)],
    rigB: [clamp1(0.8 * sm + Math.max(sk, 0) - 0.8 * fr), clamp1(0.8 * sm + Math.max(-sk, 0) - 0.8 * fr), X.pout || 0, X.flare || 0],
    rigC: [X.jawSide || 0, X.jawOut || 0, X.sneer || 0, X.puff || 0],
  };
}
// How hard a line is said (client/shared/delivery.js faceEffort), while it's being said: the speech jaw
// opens wider for a yell and hardly at all for a whisper, and the eyes, brows and nostrils go with it. Copies,
// never the eased face itself.
function withEffort(m) {
  if (!m) return null;
  if (!m.effort) return m;
  const k = faceEffort(m.effort).jawK;
  return { ...m, open: Math.min(1, (m.open || 0) * k) };
}
// how much more a yell marks its words, and how much less a whisper does
const beatEffort = (e) => (e > 0 ? 1 + 0.25 * Math.min(2, e) : 1 + 0.5 * Math.max(-1, +e || 0));
function effortFace(X, m) {
  const ch = m?.effort ? faceEffort(m.effort).ch : null;
  if (!X || !ch) return X;
  const out = { ...X };
  for (const k in ch) out[k] = k === 'blink' ? (X.blink ?? 1) * ch[k] : (X[k] || 0) + ch[k];
  return out;
}
// How far a living thorn's flowers are open (figure-vine.js: 1 buds, 2 half, 3 open), from the mood they're in. Each
// step takes BLOOM.step seconds, so they open and shut over a second or so and are never seen to jump from bud to flower.
const BLOOM = { step: 0.7, warm: new Set(['happy', 'amused', 'laughing', 'flirty', 'tender', 'kissing']) }, blooms = capMap(new Map(), 256);
function bloomStage(body, t) {
  const m = body.mood, over = m?.s && moodEnds.has(m) && performance.now() > moodEnds.get(m);
  const to = body.bloom || (m && !over && BLOOM.warm.has(m.m) ? ((m.i ?? 0.8) >= 0.6 ? 3 : 2) : 1);
  let b = blooms.get(body.id);
  if (!b) { b = { at: to, t }; blooms.set(body.id, b); }
  else if (b.at === to || t < b.t) b.t = t;
  else if (t - b.t >= BLOOM.step) { b.at += Math.sign(to - b.at); b.t = t; }
  return b.at;
}
function moodFace(body, t) {
  let m = body.mood || null;
  if (m && m.s) {
    if (!moodEnds.has(m)) moodEnds.set(m, performance.now() + m.s * 1000);
    if (performance.now() > moodEnds.get(m)) m = null;
  }
  // asleep or out cold, the face lets go whatever the mood
  if (body.rest === 'sleep' || body.rest === 'out' || body.rest === 'away' || body.asleep || body.out) m = null;
  const to = expressionOf(m?.m || 'neutral', m ? m.i ?? 0.8 : 0);
  let f = faces.get(body.id);
  if (!f) { f = { ...to, t }; faces.set(body.id, f); return f; }
  easeExpression(f, to, Math.min(0.25, Math.max(0, t - f.t)));
  f.t = t;
  return f;
}
// How each clip holds its hands (gl/figure-hands.js shapeOfGrip): [left, right, left index, right index], 0 the hand
// as modelled, 1 a fist, below 0 opened out. A clip not listed leaves each hand as its person's own at rest
// (gl/figure-hands.js idleHand), moved by their mood.
const GRIP = { spread: [-0.55, -0.55, 0, 0], holdup: [-0.5, -0.5, 0, 0], clap: [-0.35, -0.35, 0, 0], wave: [0.2, -0.5, 0, 0],
  point: [0.45, 1.05, 0, -1.45], slam: [1.0, 1.05, 0, 0], flex: [1.0, 1.0, 0, 0], cower: [0.8, 0.8, 0, 0], guard: [1.0, 1.0, 0, 0],
  sitCut: [0.3, 0.75, 0, 0], sitLine: [0.45, 0.8, 0, 0], sitSort: [0.2, 0.4, 0, 0.6], sitPill: [0.25, 0.7, 0, 0], sitPack: [0.6, 0.6, 0, 0], sitPipe: [0.7, 0.75, 0, 0],
  sitCook: [0.8, 0.75, 0, 0], sitShake: [0.25, 0.9, 0, 0], sitPour: [0.2, 0.85, 0, 0],
  sitClasp: [0.55, 0.55, 0, 0], sitBarSmoke: [0.15, 0.35, 0, 0], sitRest: [0.25, 0.35, 0, 0], sitBar: [0.15, 0.1, 0, 0], phone: [0.2, 0.75, 0, 0], drink: [0.2, 0.8, 0, 0], smoke: [0.25, 0.45, 0, -0.3],
  // a plate or a bowl on the left palm and a fork in the right; a spoon going round a pan
  eat: [-0.2, 0.8, 0, 0], stir: [0.55, 0.9, 0, 0], squatStir: [0.3, 0.9, 0, 0],
  // asleep in a clone vat: weightless, the fingers barely curled and a little apart
  vatFloat: [0.08, 0.14, 0, 0] };
// a hand with something in it keeps hold of it, whatever the clip says
// (a glass in a full grip; a cigarette between the fingers, so they stay nearly straight)
const holding = (g, prop) => { if (!prop) return g; g ||= [0.22, 0.22, 0, 0]; const h = propsOf(prop), min = (n) => (n === 'cigarette' ? 0.15 : 0.55); return g.map((v, i) => (i < 2 && h[i ? 'R' : 'L'] ? Math.max(v, min(h[i ? 'R' : 'L'])) : i >= 2 && h[i === 3 ? 'R' : 'L'] ? Math.max(v, 0) : v)); };
// clips whose hands move through them (the In Between's attendant): the fingers open as a point is made and close
// back, each hand on its own breath
const GRIP_LIVE = {
  talkPlanted: (t) => { const q = (t / 4.4) % 1, beat = (c, w) => { let d = q - c; d -= Math.round(d); return Math.exp(-0.5 * (d / w) ** 2); };
    const openR = beat(0.2, 0.07) + 0.8 * beat(0.51, 0.06) + beat(0.82, 0.08), openL = beat(0.64, 0.1);
    return [0.35 - 0.6 * openL + 0.05 * Math.sin(t * 1.3), 0.4 - 0.85 * openR + 0.06 * Math.sin(t * 1.7 + 1), 0, -0.15 * openR]; },
  // the right hand opening flat and palm-up as it's offered, curling a little on each beckon, closing as it goes home
  presentWide: (t, ph) => { const c = (x) => Math.max(0, Math.min(1, x)), k = c((ph - 0.3) / 0.16) * (1 - c((ph - 0.76) / 0.15));
    const beck = Math.exp(-0.5 * ((ph - 0.58) / 0.035) ** 2) + 0.8 * Math.exp(-0.5 * ((ph - 0.66) / 0.035) ** 2), sym = c((ph - 0.3) / 0.2) * (1 - c((ph - 0.74) / 0.2));
    return [0.3 - 0.35 * sym, 0.4 - 0.75 * k + 0.5 * beck * k, 0, -0.15 * k]; },
};
const gripOf = (c) => gripOf0(String(c || '').replace(/Wide$/, ''));
// HANDS ACROSS A CHANGE OF CLIP. The body eases from one clip to the next over its fade, but the hands took the new
// clip's shape at the fade's middle, so a fist opened in one frame. Each person's hands as last drawn are kept, and
// when the clip changes they ease from there to the new clip's over HAND_FADE seconds, joint by joint.
const handFades = new Map(), HAND_FADE = 0.3;
function blendHands(id, clip, H, t) {
  if (!id || !H?.L) return H;
  let f = handFades.get(id);
  if (!f) {
    // (kept to the people about: past 512, those not drawn for ten seconds go)
    if (handFades.size > 512) for (const [k, v] of handFades) if (t - v.seen > 10 || t < v.seen) handFades.delete(k);
    f = { clip, t0: -1, from: null, L: Float32Array.from(H.L), R: Float32Array.from(H.R), seen: t };
    handFades.set(id, f);
    return H;
  }
  // somebody not drawn for a while comes back as they are now, not easing from where they were
  if (t - f.seen > 1 || t < f.seen) { f.clip = clip; f.t0 = -1; }
  f.seen = t;
  if (clip !== f.clip) { f.clip = clip; f.t0 = t; f.from = { L: Float32Array.from(f.L), R: Float32Array.from(f.R) }; }
  const k = f.t0 < 0 ? 1 : Math.min(1, (t - f.t0) / HAND_FADE), e = k * k * (3 - 2 * k);
  if (e >= 1) { f.L.set(H.L); f.R.set(H.R); return H; }
  const L = new Float32Array(H.L.length), R = new Float32Array(H.R.length);
  for (let i = 0; i < L.length; i++) { L[i] = f.from.L[i] + (H.L[i] - f.from.L[i]) * e; R[i] = f.from.R[i] + (H.R[i] - f.from.R[i]) * e; }
  f.L.set(L); f.R.set(R);
  return { ...H, L, R };
}
// FINGERS FLEXING (a record's `fingers`, 0 to 1: the In Between's look at your own new hands, cine-cam.js): each hand
// opening wide and closing slowly on its own beat, the index a little ahead of the rest, as somebody tries out hands
// they've just been given
function flexGrip(k, t, r) {
  const f = (ph) => -0.55 + 1.3 * (0.5 + 0.5 * Math.sin(t * 2.1 + ph));
  return [f(r * 6) * k, f(r * 6 + 1.9) * k, -0.25 * k * Math.sin(t * 2.1 + r * 6 + 0.7), -0.25 * k * Math.sin(t * 2.1 + r * 6 + 2.6)];
}
const gripOf0 = (clip) => GRIP[clip] || GRIP[String(clip || '').replace(/^sit([A-Z])/, (m, c) => c.toLowerCase())] || null;
// Each person's clip and phase as last drawn, and the one it's easing over from (figurePeople), over CLIP_FADE s.
const fades = new Map(), steps = new Map(), CLIP_FADE = 0.4;
// Each walker's stride (figurePeople): the distance walked and the phase as last drawn, and the step's scale on a
// spring: what suits their speed (actor3d.js actorStrideFor). Every gait's phase starts at the right foot's strike, so a
// change of gait (a walk breaking into a run) keeps the phase and the feet go on from where they are. Somebody setting
// off from standing (STEP_OFF) starts with the right leg under them and the left coming through, not on whatever step the
// distance says, which had them set off in the splits. Somebody who jumps (a placing more than 2 m off) starts over from
// distance over stride.
const styles = new Map(), dancers = new Map();
function dancerKept(key, id) {
  let e = dancers.get(key);
  if (!e) { if (dancers.size > 256) dancers.clear(); const R = rand(id); dancers.set(key, e = { style: dancerOf(R), seed: Math.floor(R(400) * 1e6) }); }
  return e;
}
function styleKept(id, body, o) {
  const weight = o.key.weight ?? 0.4, age = o.age ?? 0.3, sex = body.sex || body.figure?.sex || '', sig = weight + '|' + age + '|' + sex;
  let e = styles.get(id);
  if (!e || e.sig !== sig) {
    if (styles.size > 512) styles.clear();
    const R = rand(id);
    styles.set(id, e = { sig, style: styleOf(R, { female: sex === 'female', weight, age }), seed: Math.floor(R(299) * 1e6) });
  }
  return e;
}
// (exported for your own footsteps, foot-gait.js, which keeps a stride of its own under another id: the same distance and
// time in gives the same phase out, so a step sounds as the drawn foot lands)
const strides = new Map(), STEP_OFF = 0.28;
// The walk clip a body goes in, as figurePeople picks it: `told` 'walk', or a gait by name ('walkRun', 'walkSneak').
export function walkClipOf(body, told = 'walk') {
  if (told !== 'walk') return GAIT_ALIAS[told] || told;
  const o = lookOf(body.id, 'hd', body.dress || '', true, body.sex || '', body.figure || null, body.wear || null);
  return gaitFor({ ...body, age: o.age, weight: o.key.weight }, rand(body.id)(88));
}
// `toClimb` (metres) is how far off a stair they are: the last few steps to it are shortened so a foot lands just as the
// climb starts, whose steps are counted from one (actor-stairs.js).
export function strideOf(id, clip, walked, dir, t, toClimb = null) {
  let e = strides.get(id);
  const dt = e ? t - e.t : NaN, dw = e ? walked - e.walked : NaN;
  if (e && e.clip !== clip && dt >= 0 && dt < 0.25 && Math.abs(dw) < 2) { e.clip = clip; e.spring.reset(actorStrideFor(clip, dt > 0 ? Math.max(0, dw) / dt : e.v || 0)); }
  if (!e || !(dt >= 0) || dt > 0.25 || !(Math.abs(dw) < 2)) {
    const off = e && Math.abs(dw) < 2;
    if (!e && strides.size > 512) for (const [k, v] of strides) if (t - v.t > 10 || t < v.t) strides.delete(k);
    e = { clip, t, walked, v: 0, spring: new SecondOrder(1.2, 1, 0, 1), sk: 1 };
    e.ph = off ? STEP_OFF : walked / actorStrideM(clip, dir, 1);
    strides.set(id, e);
    return e;
  }
  if (dt === 0) return e;
  const v = Math.max(0, dw) / dt;
  e.v = v; e.sk = e.spring.update(dt, actorStrideFor(clip, v) * strideWander(e.ph));
  if (toClimb == null) e.aim = null;
  else {
    // (a step's length changes a little a frame, and it's kept for the last few centimetres: a foot in the air jumped
    // as the length did)
    const was = e.aim ?? e.sk, left = toClimb / actorStrideM(clip, dir, was);
    if (left < STAIR_AIM) {
      let want = was;
      if (toClimb > 0.12) {
        const st = actorStrikes(clip, dir, was), end = e.ph + left, off = (s) => { const d = st[s] - end + 0.04; return d - Math.floor(d) - 0.04; }, more = Math.min(off('L'), off('R'));
        want = Math.max(0.7, Math.min(1, was * left / Math.max(1e-3, left + more)));
      }
      e.sk = e.aim = was + Math.max(-0.9 * dt, Math.min(0.9 * dt, want - was));
    }
  }
  e.ph += dw / actorStrideM(clip, dir, e.sk);
  e.t = t; e.walked = walked;
  return e;
}
const STAIR_AIM = 2.2;   // cycles of the walk before a stair over which its steps are made to come out right
// Somebody's stride on a flight: the foot that lands at the climb's 0 is the one coming down as they get to it, kept to
// the top, and the gait's phase goes with it, so they walk off the end on the foot they came to it on.
function climbStride(id, clip, body, t) {
  const c = body.climb, key = c.up + '|' + c.o.n + '|' + c.o.rise;
  let e = strides.get(id);
  const st = actorStrikes(clip), fresh = !e || !(t - e.t >= 0) || t - e.t > 0.25;
  if (!e) { e = { clip, t, walked: body.walked || 0, v: 0, spring: new SecondOrder(1.2, 1, 0, 1), sk: 1, ph: 0 }; strides.set(id, e); }
  if (fresh || e.climb !== key) {
    const off = (s) => { const d = st[s] + c.tau / 2 - e.ph; return Math.abs(d - Math.round(d)); };
    e.lead = fresh ? (rand(body.id)(171) < 0.5 ? 'L' : 'R') : off('L') < off('R') ? 'L' : 'R';
    e.climb = key;
  }
  const dt = t - e.t;
  if (dt > 0) { e.v = Math.max(0, (body.walked || 0) - e.walked) / dt; e.spring.reset(Math.max(0.7, Math.min(1, actorStrideFor(clip, e.v)))); }
  e.clip = clip; e.t = t; e.walked = body.walked || 0; e.sk = 1; e.ph = st[e.lead] + c.tau / 2;
  return e;
}
// What the climb's pose needs of a flight, in the body's own frame: the holds climbFeet gives in the room's put through
// where the body's drawn, and into the metres of the figure (`hk`, its height).
function climbHere(L, body, e, hk) {
  const c = body.climb, p = stairPlan(c.o, c.up), { O, AX, AZ } = placeOf(L, body), feet = climbFeet(c, e.lead), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const here = (f) => {
    if (!f) return null;
    const W = L.world(f.at[0], f.at[1], 0), d = [W[0] - O[0], 0, W[2] - O[2]], g = L.world(f.at[0] + f.dir[0], f.at[1] + f.dir[1], 0), w = [g[0] - W[0], 0, g[2] - W[2]];
    return { came: f.came, goes: f.goes, x: dot(d, AX) / hk, z: dot(d, AZ) / hk, y: (f.y - body.ground) / hk, h: Math.atan2(dot(w, AX), dot(w, AZ)) };
  };
  for (const s of ['L', 'R']) { feet[s].from = here(feet[s].from); feet[s].to = here(feet[s].to); }
  return { feet, tau: c.tau, E: p.E, up: c.up, ladder: p.ladder };
}
// Up a ship's ladder, both hands' holds on its rails (actor-stairs.js climbHands) as reaches in the figure's bind space.
// `drop` is where its soles are stood: the body's scaled by `hk` about the point `drop` up it.
function railsOf(L, body, e, hk, drop) {
  const H = climbHands(body.climb, e.lead);
  if (!H) return null;
  const { O, AX, AZ } = placeOf(L, body);
  return ['L', 'R'].map((side) => {
    const h = H[side], W = L.world(h.at[0], h.at[1], h.y), d = [W[0] - O[0], W[1] - O[1], W[2] - O[2]];
    return { side, k: h.k, shape: 'fist', elbow: [side === 'L' ? 0.55 : -0.55, -1, -0.3], goal: [(d[0] * AX[0] + d[2] * AX[2]) / hk, d[1] / hk + drop, (d[0] * AZ[0] + d[2] * AZ[2]) / hk] };
  });
}
// How far a climber's soles are off the treads they're on: each foot's lowest point over its own tread, by how much of
// the weight is on it.
const LEFT_FOOT = new Set([BN.footL, BN.toeL]);
function stoodOn(soles, S, stood) {
  const low = { L: Infinity, R: Infinity };
  for (const v of soles) {
    let y = 0, b = 0, most = 0;
    for (let k = 0; k < 4; k++) { if (!v.w[k]) continue; const m = S[v.b[k]]; y += v.w[k] * (m[1] * v.p[0] + m[5] * v.p[1] + m[9] * v.p[2] + m[13]); if (v.w[k] > most) { most = v.w[k]; b = v.b[k]; } }
    const s = LEFT_FOOT.has(b) ? 'L' : 'R';
    if (y < low[s]) low[s] = y;
  }
  let d = 0;
  for (const s of ['L', 'R']) if (stood[s].w > 0 && Number.isFinite(low[s])) d += stood[s].w * (low[s] - stood[s].y);
  return d;
}
// Each person's turn (figurePeople, actor-turn.js): the facing they were last asked for, where their feet are and the
// steps still to take. Only somebody stood or walking on their own feet: not sat, lying, on air (a script turns them),
// at a pole, knocked flying, posed by hand, or a host's own body with its own legs (`twist`, `dir`, `snap`, or `turn`
// false: you, freelook-view.js selfLegs).
const turnings = new Map(), TURN_TWIST = [['spine', 0.3], ['chest', 0.4], ['neck', 0.3]];
function turnFor(body, clip, told, t) {
  const id = body.fade ?? body.id;
  if (!TURN.on || id == null || body.turn === false || body.pose === 'sit' || body.pose === 'lie' || body.seated || body.onAir || body.snap
    || Array.isArray(body.skin) || Array.isArray(body.posed) || Number.isFinite(body.twist) || Number.isFinite(body.dir)
    || body.pole === true || /^pole/.test(body.manner || '') || clip.startsWith('sit')) { if (id != null) turnings.delete(id); return null; }
  let st = turnings.get(id);
  if (!st) {
    if (turnings.size > 512) for (const [k, v] of turnings) if (t - v.t > 10 || t < v.t) turnings.delete(k);
    turnings.set(id, (st = turnState()));
  }
  const walking = told === 'walk' || told === 'run' || clip.startsWith('walk') || body.walked !== undefined;
  return turnNow(st, body.yaw || 0, t, { walking, seed: rand(body.id)(143), square: !!body.square });
}
// Each person's layer state (figurePeople, actor-layers.js): the springs, the distance walked and the way they faced
// as last drawn, for their speed and turn.
const layered = new Map();
function layerOf(id, body, t) {
  let e = layered.get(id);
  if (!e) {
    if (layered.size > 512) for (const [k, v] of layered) if (t - v.seen > 10 || t < v.seen) layered.delete(k);
    e = { st: layerState(rand(body.id)(41)), seen: t, walked: body.walked, wt: t, v: 0, yawRate: 0 };
    layered.set(id, e);
  }
  e.seen = t;
  // their speed: walked distance over time (a host that moves them without `walked` is standing, as far as this goes)
  const dt = t - e.wt;
  if (dt > 0) {
    e.v = body.walked !== undefined && e.walked !== undefined && dt < 0.5 ? Math.max(0, Math.min(8, (body.walked - e.walked) / dt)) : 0;
    e.walked = body.walked; e.wt = t;
  }
  stepLayers(e.st, t, e.v, e.yawRate);
  return e;
}
// their turn: the way they face (AZ) from frame to frame, radians a second, positive to their left
function turnOf(e, AZ, t) {
  const yaw = Math.atan2(AZ[0], AZ[2]), dt = t - (e.yt ?? t);
  if (dt > 0 && dt < 0.5 && e.yaw != null) { let d = yaw - e.yaw; d -= 2 * Math.PI * Math.round(d / (2 * Math.PI)); e.yawRate = Math.max(-6, Math.min(6, d / dt)); }
  else if (!(dt >= 0) || dt >= 0.5) e.yawRate = 0;
  if (dt !== 0 || e.yaw == null) { e.yaw = yaw; e.yt = t; }
}
// HOW EACH OF A ROOM'S PEOPLE IS SAT (actor-seat.js sitAttitude), with no two of them sat alike where their own three
// ways of sitting allow it: taken in the order of their ids, somebody whose own attitude is already somebody else's takes
// their next, then any other the seat allows, and failing all of those the same one the other way round. A function of who's sat and the clock, nothing kept. id -> { name, side }
function attitudesOf(L, bodies, T) {
  const out = new Map(), mine = bodies.filter((b) => b.attitude === true && b.pose === 'sit' && b.id != null);
  if (mine.length < 2) return out;
  mine.sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1));
  const names = new Set(), keys = new Set();
  for (const b of mine) {
    const home = homeSeat(b, L), o = { table: !home && atTable(L, b), home, male: b.sex === 'male' }, own = [0, 1, 2, 3, 4, 5, 6, 7].map((bump) => sitAttitude(b.id, T, { ...o, bump }));
    let pick = own.find((a) => !names.has(a.name)) || own.find((a) => !keys.has(a.name + a.side));
    if (!pick) { const a = own[0], side = a.side === 'L' ? 'R' : 'L'; pick = keys.has(a.name + side) ? a : { ...a, side }; }
    names.add(pick.name); keys.add(pick.name + pick.side); out.set(b.id, pick);
  }
  return out;
}
// A CHANGE OF FRAME. Sitting down, a body goes from a frame stood on the floor in front of the seat to the seat's own,
// and standing up, back. The pose is the same body in the same place, but its numbers aren't: the root is somewhere else
// in the new frame. So when a body goes between standing and a sit-down or stand-up (`kind`), the inertializer's last
// pose is said again in the new frame, and the change is eased from there like any other. `e` is the person's inertOf
// entry, `pl` their placeOf now and `fwd` how far a seat's back has brought the frame forward.
// Getting on to a bike or into a car is the same change (`ride`: actor-rides.js lays those out at the saddle, not at your
// feet). `travel` is where they stand off the world rather than off the eye, whose own move would be counted as theirs.
const AT_MACHINE = /^(bikeOn|carIn)/;
function reframe(e, pl, kind, fwd = 0, t = 0, travel = null) {
  const O = fwd ? pl.O.map((v, r) => v + pl.AZ[r] * fwd) : pl.O.slice(), was = e.pl, I = e.I;
  e.pl = { O, AX: pl.AX, AZ: pl.AZ, kind, T: travel };
  const ride = kind === 'ride' || was?.kind === 'ride';
  if (!was || !I.prev || !((was.kind === 'stand' && (kind === 'settle' || kind === 'ride')) || ((was.kind === 'settle' || was.kind === 'ride') && kind === 'stand'))) return;
  const d = ride && travel && was.T ? [was.T[0] - travel[0], was.T[2] - travel[2], was.T[1] - travel[1]] : [was.O[0] - O[0], was.O[1] - O[1], was.O[2] - O[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  if (Math.hypot(d[0], d[2]) > 1.5) return;   // (somewhere else altogether: nothing to carry)
  // (about to sit, where their feet are as they stand: the move starts from them, actor-seat.js `o.feet`)
  if (kind === 'settle') { const m = I.prev.length - 3; e.seatFeet = actorSeatMove.feetOf({ r: I.prev.subarray(0, m), root: [I.prev[m], I.prev[m + 1], I.prev[m + 2]] }); }
  const dx = dot(d, pl.AX), dz = dot(d, pl.AZ), sn = dot(was.AZ, pl.AX), cs = dot(was.AZ, pl.AZ), n = I.prev.length - 3, py = BN.pelvis * 3 + 1;
  for (const A of [I.prev, I.raw]) { const x = A[n], z = A[n + 2]; A[n] = x * cs + z * sn + dx; A[n + 2] = -x * sn + z * cs + dz; A[py] += Math.atan2(sn, cs); }
  e.sw = true;
  // (on their feet again, their feet are stepped to where the clip they stand in has them, one and then the other, as
  // somebody coming to a stop's are: actor-footlock.js)
  if (kind === 'stand') { e.feet = lockState(); e.feet.mode = 'gait'; e.ft = t; }
}
// How far a seat's back brings somebody forward, for the whole of a sit-down or a stand-up: what it was while they sat,
// or sitting down, what it'll be once they're sat (the seated clip's own pose against the back). Kept on `e` until the
// move's over.
function settleFwd(e, clip, ph, key, back) {
  if (!e) return 0;
  if (e.setFwd == null) {
    if (e.pl?.kind === 'sit' && e.lastFwd != null) e.setFwd = e.lastFwd;
    else {
      const S = stance(actorSkinAt(clip, ph), key, 0.3, 'sit');
      let worst = 0;
      for (const [b, p] of BACK_PROBES) { const z = at(S[b], p)[2]; if (-back - z > worst) worst = -back - z; }
      e.setFwd = Math.min(0.35, worst);
    }
  }
  return e.setFwd;
}
// Each person's inertializer (figurePeople): the pose as last drawn, its speed, and the gap from a change still
// springing away. Angles (all of the pose but the root's last three) take the short way round.
const inertia = new Map();
function inertOf(id, t) {
  let e = inertia.get(id);
  if (!e) {
    if (inertia.size > 512) for (const [k, v] of inertia) if (t - v.seen > 10 || t < v.seen) inertia.delete(k);
    e = { seen: t, nr: 0 };
    e.I = new Inertializer((i) => i < e.nr);
    inertia.set(id, e);
  }
  e.seen = t;
  return e;
}
// a dancer's moves flow into each other over most of a beat or two, not snap
const SLOW_FADE = /^(pole|floor|bodyRoll|dropLow|backArch|hairWhip|stepTouch|crowdWave|clapAlong|strip|undress|redress|dance|un[A-Z])/, QUICK_FADE = /^leap/, fadeOf = (a, b) => SLOW_FADE.test(a) || SLOW_FADE.test(b) ? 0.95 : QUICK_FADE.test(a) || QUICK_FADE.test(b) ? 0.2 : CLIP_FADE;   // (a whole jump is 0.6 s)
// Each person's cloth lag (figurePeople): the hips' eased position and the clock it was eased at.
// The bust's is about 2.5 Hz and settles in two or three swings; it moves up and down far more than side to
// side or in and out (`axis`, in the body's own frame), and `max` keeps a jolt to a couple of centimetres of
// lag, as measured on a walk.
const bounces = new Map(), JIGGLE = { k: 150, c: 5.5, axis: [0.5, 1, 0.4], max: 0.05, sq: true }, SEAT_JIGGLE = { k: 190, c: 7, max: 0.03, moving: 0.6, run: [0.45, 0.9] };
// (the seat's `run`: only a walk's change of speed stirs it, so the middle-button orbit's nudges to the room's placing,
// which read as small erratic travel, throw nothing; see bounceOf)
// the points the springs follow, in bind space: the front of the bust, and the back of the seat
const BUST_AT = [0, 1.25, 0.1], SEAT_AT = [0, 0.9, -0.1];
// a man's genitals, bare and in the mature layer (figure.js's groin forms): a point in front of the crotch off the
// pelvis, on a softer, looser spring than the seat's, so they swing a beat behind a step and settle over a second
const GROIN_AT = [0, 0.83, 0.07], GROIN_JIGGLE = { k: 120, c: 4.5, axis: [0.8, 1, 0.6], max: 0.035 };
// the hair's: a point on the crown, on the head's turning axis, on a soft, lightly damped spring. It sits on the axis
// because your own body's twist is where the camera looks (freelook-view.js): a point behind the crown swung round the
// neck as the camera turned, and the hair chased the camera. On the axis, a turn of the head moves it nowhere.
// (passed a hold of 0.35, which stiffens it a little and lets a third of the lag through, so a run from standing
// throws the hair about 5 cm instead of pinning it at the limit; the limit works out at 6 cm)
const HAIR_AT = [0, 1.64, 0], HAIR_SWING = { k: 60, c: 7, axis: [1, 0.6, 1], max: 0.08, run: [1.8, 3.2] };
// the lock past its root, as a chain of three links each following the one before (linkOf): looser toward the tip,
// so a throw runs down the hair and the ends whip and settle last
// Everybody but you has the spring at the back of the head instead, off that axis, so a turn of the head, a nod on the beat and
// the roll of a walk throw it, and none of them has a camera to chase. A little stiffer, with no speed it starts at.
const HAIR_BACK = [0, 1.52, -0.09], HAIR_FREE = { k: 75, c: 7.5, axis: [1, 0.5, 1], max: 0.085, soft: true };
const HAIR_LINKS = [{ k: 70, c: 4.5, axis: [1, 0.6, 1], max: 0.2 }, { k: 45, c: 3.2, axis: [1, 0.6, 1], max: 0.24 }, { k: 30, c: 2.4, axis: [1, 0.6, 1], max: 0.28 }];
// (and for HAIR_FREE's: damped nearer to how hair is, about half critical. The run's chain is loose enough to ring at a
// walk's own pace, which swung the tips 27 cm)
const HAIR_LINKS_FREE = [{ k: 190, c: 13, axis: [1, 0.6, 1], max: 0.16 }, { k: 150, c: 11, axis: [1, 0.6, 1], max: 0.2 }, { k: 120, c: 9.5, axis: [1, 0.6, 1], max: 0.24 }];
// How much of the bounce gets through what they wear, 1 bare. Support is in the cut: a sports bra or a corset holds
// the bust nearly still, a bra-cut set a lot, a fitted top some; past that, thick loose cloth (ease) hides most of it.
const BUST_HOLD = { briefs: 0.3, corset: 0.3, longline: 0.42, bodysuit: 0.48, baselayer: 0.48, hexsuit: 0.52, strapwrap: 0.52, cutout: 0.52,
  boyshorts: 0.55, bikini: 0.58, stagelace: 0.6, stagehex: 0.6, slip: 0.65, plunge: 0.65 };
const bustHold = (key) => key.wear?.top === false ? 1 : BUST_HOLD[key.cut] ?? Math.max(0.35, Math.min(0.75, 0.8 - 14 * (FIGURE_CUTS[key.cut] || FIGURE_CUTS.coat).top.ease));
// The seat's: by the bottoms, or the cut's own legs (a set's briefs, a base layer's leggings, a suit's trousers).
const SEAT_HOLD = { '': 0.55, shorts: 0.6, cutoffs: 0.6, bermudas: 0.62, capris: 0.55, pencil: 0.55, mini: 0.7, aline: 0.75, midi: 0.75, longskirt: 0.78 };
function seatHold(key) {
  const D = FIGURE_CUTS[key.cut], lg = D?.legs;
  if (lg) return lg.hem == null ? 0.5 : lg.hug >= 0.5 ? 0.7 : 0.85;
  if (key.cut === 'suit' || key.cut === 'coverall') return 0.55;
  return SEAT_HOLD[key.bottoms || ''] ?? 0.6;
}
// A damped spring on one point of the body (`q`, the clip's pose of it, `drop` off its y as the body is stood on the
// floor): where the flesh thinks it is, less where it is. It's kept in the body's own frame, so turning on the spot
// does nothing; the body's travel through the room (O) is carried in against it, so a start, a stop or a step up
// sets it going. Underdamped, so a step sets it moving and it settles a beat later. `hold` is what the clothes let
// through: a stiffer spring and less of its lag. Returns the lag in room metres.
// `spin` (radians) is how far the body has turned on the spot since the last frame: hair and cloth stay where they were in the
// room as it goes round under them, so a turn wraps a coat about the legs and it swings on past when they stop. 0 for your own body,
// which turns with the camera.
const round = (p, a) => { const c = Math.cos(a), s = Math.sin(a), x = p[0]; p[0] = x * c - p[2] * s; p[2] = x * s + p[2] * c; };
// a limit come up to and not hit
const easeTo = (x, lim) => (lim > 0 ? lim * Math.tanh(x / lim) : 0);
const yaws = new Map();
function spinOf(id, yaw, t) {
  const e = yaws.get(id);
  if (!e) { if (yaws.size > 512) yaws.clear(); yaws.set(id, { yaw, t, d: 0 }); return 0; }
  if (t === e.t) return e.d;
  const d = yaw - e.yaw, a = Math.atan2(Math.sin(d), Math.cos(d));
  // (somebody put facing another way hasn't turned: nobody goes round faster than twice a second)
  e.d = t > e.t && t - e.t < 0.3 && Math.abs(a) < 12.6 * (t - e.t) + 0.02 ? a : 0; e.yaw = yaw; e.t = t;
  return e.d;
}
function bounceOf(key, q0, drop, O, AX, AY, AZ, t, K, hold = 1, here = null, spin = 0) {
  const q = [q0[0], q0[1] - drop, q0[2]];
  let js = bounces.get(key);
  // new, or back after a gap (out of view, or dropped to the lite figure and back): start at rest, not with a jolt
  if (!js || t - js.t > 0.3 || t < js.t) js = { p: q.slice(), v: [0, 0, 0], t, O: O.slice(), w: [0, 0, 0], at: here ? [here.u, here.v, here.h] : null };
  // the body's speed through the room, in its own frame and eased (a walk's steps arrive unevenly): only a change in
  // it moves the flesh, which keeps going as it was while the body starts, stops or steps up, and walking steadily
  // on drags nothing behind
  // (a body that hasn't moved in the layout hasn't moved at all: L.world is re-placed about the viewer, and an orbit
  // with the middle button nudges that placing and its rounding, which read as travel and shook a body standing still)
  // The travel and the eased speed are kept in the layout's own frame (u, v, h), which nothing but the body's own
  // movement changes. The room's frame is placed about the viewer and moves with the camera, so a speed kept there
  // went stale every frame the camera moved and read as the body speeding up: the camera shook the flesh.
  // Only at the moment of use is a layout vector carried into the room, by this frame's L.world.
  const ft = t - js.t;
  let d, toRoom;
  if (here) {
    const base = here.world(here.u, here.v, here.h);
    toRoom = (x) => { const p = here.world(here.u + x[0], here.v + x[1], here.h + x[2]); return [p[0] - base[0], p[1] - base[1], p[2] - base[2]]; };
    d = js.at ? [here.u - js.at[0], here.v - js.at[1], here.h - js.at[2]] : [0, 0, 0];
  } else { toRoom = (x) => x; d = [O[0] - js.O[0], O[1] - js.O[1], O[2] - js.O[2]]; }
  const dr = toRoom(d);
  if (Math.hypot(dr[0], dr[1], dr[2]) > 0.5) { js.p = q.slice(); js.v = [0, 0, 0]; js.w = [0, 0, 0]; }
  else if (ft > 1e-4) {
    const e = 1 - Math.exp(-ft * 12), dw = [0, 1, 2].map((i) => (d[i] / ft - js.w[i]) * e);
    for (let i = 0; i < 3; i++) js.w[i] += dw[i];
    // `run` [from, full] m/s: a spring that only big movement should stir (the hair) takes the change in speed only
    // while the body is going that fast, so a step or an idle shuffle throws nothing
    const wr = toRoom(js.w), dwr = toRoom(dw);
    const g = K.run ? Math.max(0, Math.min(1, (Math.hypot(wr[0], wr[1], wr[2]) - K.run[0]) / (K.run[1] - K.run[0]))) : 1;
    if (g > 0) for (const [i, A] of [[0, AX], [1, AY], [2, AZ]]) js.v[i] -= g * (dwr[0] * A[0] + dwr[1] * A[1] + dwr[2] * A[2]);
  }
  js.O = O.slice(); if (here) js.at = [here.u, here.v, here.h];
  if (spin) { round(js.p, spin); round(js.v, spin); }
  const k = K.k * (1 + 0.6 * (1 - hold));
  let dt = Math.max(0, Math.min(0.05, t - js.t));
  while (dt > 0) { const h = Math.min(dt, 1 / 120); for (let i = 0; i < 3; i++) { js.v[i] += (k * (q[i] - js.p[i]) - K.c * js.v[i]) * h; js.p[i] += js.v[i] * h; } dt -= h; }
  js.t = t; js.q = q; bounces.set(key, js);
  // `moving`: only a body going somewhere shakes it; standing (an idle's sway and breath) the lag eases out, full by `moving` m/s
  const wr = K.moving ? toRoom(js.w) : null, go = K.moving ? Math.min(1, Math.hypot(wr[0], wr[1], wr[2]) / K.moving) : 1;
  const lim = (K.max ?? 0.04) * (K.sq ? hold * hold : hold) * go;
  const l = [0, 1, 2].map((i) => { const x = (js.p[i] - q[i]) * hold * (K.axis ? K.axis[i] : 1); return K.soft ? easeTo(x, lim) : Math.max(-lim, Math.min(lim, x)); });
  return [0, 1, 2].map((r) => AX[r] * l[0] + AY[r] * l[1] + AZ[r] * l[2]);
}
// A link of a chain: a spring that follows the link before it (bounceOf's key, or another link's), not the body, so a
// throw runs down the lock a link at a time and the tip arrives last. Same frame and limits as bounceOf.
function linkOf(key, prevKey, AX, AY, AZ, t, K, hold = 1, spin = 0) {
  const pv = bounces.get(prevKey);
  if (!pv?.q) return null;
  let js = bounces.get(key);
  if (!js || t - js.t > 0.3 || t < js.t || pv.t !== t) js = { p: pv.p.slice(), v: [0, 0, 0], t };
  if (spin) { round(js.p, spin); round(js.v, spin); }
  const k = K.k * (1 + 0.6 * (1 - hold));
  let dt = Math.max(0, Math.min(0.05, t - js.t));
  while (dt > 0) { const h = Math.min(dt, 1 / 120); for (let i = 0; i < 3; i++) { js.v[i] += (k * (pv.p[i] - js.p[i]) - K.c * js.v[i]) * h; js.p[i] += js.v[i] * h; } dt -= h; }
  js.t = t; js.q = pv.q; bounces.set(key, js);
  const lim = (K.max ?? 0.04) * hold;
  const l = [0, 1, 2].map((i) => easeTo((js.p[i] - pv.q[i]) * hold * (K.axis ? K.axis[i] : 1), lim));
  return [0, 1, 2].map((r) => AX[r] * l[0] + AY[r] * l[1] + AZ[r] * l[2]);
}
const springs = new Map();
// THE PANELS OF A LONG COAT (or a long skirt or dress). Its skirt hangs in four panels, front and back on each side,
// each a spring hung off a point on its thigh halfway down the cloth, with a link below it (linkOf) for the hem. The
// point goes with the leg, so a stride swings the panel over it and the one behind trails; the hem link follows its
// panel's spring and not the body, so it arrives late and overshoots, and a stop sends it on past the legs. Soft
// sideways and front to back, stiff up and down (`axis`): cloth hangs. Returns { s: [12 numbers, the four panels' lag
// in room metres], h: [12, their hems'], hem (the hem's height in bind space) }, or null for anything that doesn't
// hang below the thigh.
const COAT_PANEL = { k: 40, c: 5.4, axis: [1, 0.3, 1], max: 0.11 }, COAT_HEM = { k: 28, c: 3.4, axis: [1, 0.3, 1], max: 0.19 };
// front left, front right, back left, back right (x on the left is +)
const COAT_PANELS = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
export function coatHem(key) {
  const D = FIGURE_CUTS[key.cut] || FIGURE_CUTS.coat;
  if (D.top.hem < 0.81) return D.top.hem;
  const sk = !D.legs && FIGURE_BOTTOMS[key.bottoms || '']?.skirt;
  return sk && sk.hem < 0.6 ? sk.hem : null;
}
function coatOf(key, id, S0, drop, O, AX, AY, AZ, t, here, spin = 0) {
  if (!key.sculpt) return null;
  const hem = coatHem(key);
  if (hem == null) return null;
  const yU = 0.93 - 0.5 * (0.93 - hem), s = [], h = [];
  COAT_PANELS.forEach(([sx, sz], i) => {
    const bone = yU > 0.5 ? (sx > 0 ? FIGURE_BONE.thighL : FIGURE_BONE.thighR) : (sx > 0 ? FIGURE_BONE.shinL : FIGURE_BONE.shinR);
    const k = id + '|k' + i, a = bounceOf(k, at(S0[bone], [sx * 0.1, yU, sz * 0.11]), drop, O, AX, AY, AZ, t, COAT_PANEL, 1, here, spin);
    const b = linkOf(k + 'h', k, AX, AY, AZ, t, COAT_HEM, 1, spin) || a;
    s.push(...a); h.push(...b);
  });
  return { s, h, hem };
}
// Where somebody's head is pointed, eased per person so it turns rather than snaps: { y, p, t, on }.
const heads = new Map();
// Who notices the viewer: inside this many metres, and within this far round from straight ahead (radians).
const DANCER_KINDS = new Set(['pole', 'floorwork', 'poleHot', 'floorHot']);
export const NOTICE = { near: 3.2, arc: 1.7, yaw: 0.85, pitch: 0.35, rate: 3.5 };
// The posed bones with the head (and a little of the chest) turned to look. The head follows the eyes'
// wander a third of the way; a person awake and close by turns to the viewer most of the time, a few
// seconds in each nine or so, and their eyes come to rest on the viewer's. Asleep or out cold, nobody looks.
// `nod` is the head's own beat on a stressed word, on top of all of it: the look's spring is too slow for one.
function lookAround(S, body, kind, O, AX, AY, AZ, eye, gaze, t, att = null, nod = 0) {
  const R = rand(body.id), awake = !/sleep|Out|out/.test(kind) && body.rest !== 'sleep' && body.rest !== 'out' && body.rest !== 'away';
  let ty = gaze[0] * 0.6, tp = gaze[1] * 0.5, on = false;
  // `look` [yaw, pitch] is where the head is pointed and no wander: yours in a mirror, where the camera points
  if (Array.isArray(body.look)) { ty = Math.max(-NOTICE.yaw, Math.min(NOTICE.yaw, body.look[0])); tp = Math.max(-0.6, Math.min(0.6, body.look[1])); }
  // `watch` is somewhere they keep their eyes on, a dancer as plugins/roomstage has it ([world x, y, z]): most of the
  // time, with a few seconds now and then for the room (`watchHold`: all the time, as a broadcast's cast does)
  else if (Array.isArray(body.watch) && awake && !body.gaze && (body.watchHold || R(14 + (Math.floor((t + R(15) * 6) / 6) % 20)) < 0.85)) {
    const hy = body.pose === 'sit' ? 1.15 : 1.55, d = [0, 1, 2].map((r) => body.watch[r] - (O[r] + AY[r] * hy));
    const x = d[0] * AX[0] + d[1] * AX[1] + d[2] * AX[2], y = d[0] * AY[0] + d[1] * AY[1] + d[2] * AY[2], z = d[0] * AZ[0] + d[1] * AZ[1] + d[2] * AZ[2];
    const flat = Math.hypot(x, z);
    on = true;
    ty = Math.max(-NOTICE.yaw, Math.min(NOTICE.yaw, Math.atan2(x, z)));
    tp = Math.max(-0.6, Math.min(0.6, Math.atan2(y, flat)));
  }
  else if (eye && awake && !body.gaze) {
    const hy = body.pose === 'sit' ? 1.15 : 1.55, d = [0, 1, 2].map((r) => eye[r] - (O[r] + AY[r] * hy));
    const x = d[0] * AX[0] + d[1] * AX[1] + d[2] * AX[2], y = d[0] * AY[0] + d[1] * AY[1] + d[2] * AY[2], z = d[0] * AZ[0] + d[1] * AZ[1] + d[2] * AZ[2];
    // a dancer works the room: she finds your eye from further off and holds it most of the time
    const dancer = DANCER_KINDS.has(kind);
    const flat = Math.hypot(x, z), yaw = Math.atan2(x, z), slot = 9 + 4 * R(11), keen = dancer ? 0.85 : 0.45 + 0.4 * R(12);
    // whether they've the mind to look, this slot of their own clock
    const minded = R(110 + (Math.floor((t + R(13) * slot) / slot) % 30)) < keen;
    if (flat < (dancer ? 7 : NOTICE.near) && Math.abs(yaw) < NOTICE.arc && minded) {
      on = true;
      ty = Math.max(-NOTICE.yaw, Math.min(NOTICE.yaw, yaw));
      tp = Math.max(-NOTICE.pitch, Math.min(NOTICE.pitch, Math.atan2(y, flat)));
    }
  }
  // the mood's own carriage of the head, on top of wherever it's looking (half of it while it's looking at somebody)
  let tr = 0;
  if (att && awake) { const k = on ? 0.5 : 1; tp -= att[0] * k; ty += att[1] * k; tr = att[2] * k; }
  // `tilt` is a roll of the head a line asked for (a close-up figure's cue, freelook-view.js owFigCues), held on top
  if (body.tilt) tr += body.tilt;
  let h = heads.get(body.id);
  const dt = h ? t - h.t : 0;
  // THE LOOK CHAIN (animation-blending.md step 2): the eyes get there first, the head follows, and the chest comes
  // round last and slowest (`c`, a third of the head's rate), so a look reads as eyes, then head, then body
  if (!h || dt < 0 || dt > 1) h = { y: ty, p: tp, r: tr, c: ty };
  else {
    const k = 1 - Math.exp(-dt * NOTICE.rate), kc = 1 - Math.exp(-dt * NOTICE.rate * 0.35);
    h = { y: h.y + (ty - h.y) * k, p: h.p + (tp - h.p) * k, r: (h.r || 0) + (tr - (h.r || 0)) * k, c: (h.c ?? h.y) + (ty - (h.c ?? h.y)) * kc };
  }
  h.t = t; h.on = on;
  heads.set(body.id, h);
  if (Math.abs(h.y) < 1e-3 && Math.abs(h.c) < 1e-3 && Math.abs(h.p) < 1e-3 && Math.abs(h.r) < 1e-3 && !body.flick && !body.shift && !nod) return { S, eyes: gaze };
  const M = Array.from(S);
  // `shift` is a small settle of the chest and shoulders a line asked for (a cue): a lean to one side and a lift
  if (body.shift) { const cp = at(M[BN.chest], JOINT.chest); turn(M, UPPER, 0, 1, body.shift * 0.06, cp); turn(M, UPPER, 1, 2, -body.shift * 0.04, cp); }
  // a quarter of the turn from the chest (on its slower spring), the rest from the top of the neck, so the two still
  // add up to where the head's going
  const cy = h.c * 0.25;
  turn(M, UPPER, 2, 0, cy, at(M[BN.chest], JOINT.chest));
  const pv = at(M[BN.head], JOINT.head);
  turn(M, [BN.head], 2, 0, h.y - cy, pv);
  // `flick` is a quick lift of the chin on top of wherever they're looking (a nod to somebody they know)
  turn(M, [BN.head], 2, 1, h.p + (body.flick || 0) + nod, pv);
  if (h.r) turn(M, [BN.head], 0, 1, h.r, pv);
  // looking at the viewer, the eyes are on them: what's left of the wander, mostly gone. And the eyes lead: whatever
  // the head hasn't turned yet, they make up (part of; eyes don't swing to their corners)
  const lead = [Math.max(-0.35, Math.min(0.35, (ty - h.y) * 0.7)), Math.max(-0.2, Math.min(0.2, (tp - h.p) * 0.5))];
  return { S: M, eyes: on ? [gaze[0] * 0.15 + lead[0], gaze[1] * 0.15 + lead[1]] : [gaze[0] + lead[0], gaze[1] + lead[1]] };
}
// Where a body stands in the host frame: its origin and its three axes (+X its left, +Y up, +Z
// ahead, actor3d.js's), laid on its back along the piece when it's lying.
// A hand sent to a point in the room ('reach': { side, w (a world point, as L.world gives), k }), a chessman picked up
// (gl/room-chess-play.js): the point in the figure's bind space, through the frame placeOf stood them in.
// A blow thrown (`strike`: { w, clip, ph, miss }, `w` the point it lands on in the room's frame): the point in the body's
// own bind space for gl/figure-reach.js strikeArms. The body's stood scaled by its stature about the floor under it.
function strikeOfBody(body, O, AX, AY, AZ, hk = 1) {
  const r = body.strike;
  if (!r || !Array.isArray(r.w)) return null;
  const d = [r.w[0] - O[0], r.w[1] - O[1], r.w[2] - O[2]], dot = (a) => (a[0] * d[0] + a[1] * d[1] + a[2] * d[2]) / (hk || 1);
  return { goal: [dot(AX), dot(AY), dot(AZ)], clip: r.clip, ph: +r.ph || 0, miss: !!r.miss };
}
// A blow taken (`impact`: { dir (room frame), part, k, tau }): its way in the body's own frame
function impactOf(imp, AX, AY, AZ) {
  const d = imp.dir || [0, 0, 0], dot = (a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  return { dir: [dot(AX), dot(AY), dot(AZ)], part: imp.part, k: imp.k ?? 1, tau: imp.tau };
}
// (`sat`: { piv, hk }, somebody sat down, who's drawn at their own height about the seat: the goal put where that brings it back)
function reachOf(body, O, AX, AY, AZ, sat = null) {
  const r = body.reach;
  if (!r || !(r.k > 0)) return null;
  // (or given in the body's own frame already, `local`, as `aim` is: you, whose drawn body stands in another frame)
  if (Array.isArray(r.local)) return { side: r.side, goal: r.local, k: r.k, shape: r.shape };
  if (!Array.isArray(r.w)) return null;
  const d = [r.w[0] - O[0], r.w[1] - O[1], r.w[2] - O[2]], dot = (a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  const goal = [dot(AX), dot(AY) + (sat?.drop || 0), dot(AZ)];
  return { side: r.side, goal: sat ? goal.map((v, j) => sat.piv[j] + (v - sat.piv[j]) / sat.hk) : goal, k: r.k, shape: r.shape };
}
function placeOf(L, body) {
  const yaw = body.yaw || 0;
  if (body.pose === 'lie') {
    // laid on its back: the body's up runs to the head, its front faces the ceiling
    const hd = body.head || [0, -1], AY = [L.r[0] * hd[0] - L.f[0] * hd[1], 0, L.r[2] * hd[0] - L.f[2] * hd[1]];
    const feet = [body.at[0] - hd[0] * 1.55, body.at[1] - hd[1] * 1.55];
    const AZ = [0, 1, 0];
    return { O: L.world(feet[0], feet[1], (body.top || 0.4) + LIE_BACK), AY, AZ, AX: [AY[1] * AZ[2] - AY[2] * AZ[1], AY[2] * AZ[0] - AY[0] * AZ[2], AY[0] * AZ[1] - AY[1] * AZ[0]] };
  }
  return { O: L.world(body.at[0], body.at[1], body.ground ?? (L.baseAt?.(body.at[0], body.at[1]) || 0) + (body.lift || 0)), AX: [Math.cos(yaw), 0, -Math.sin(yaw)], AY: [0, 1, 0], AZ: [Math.sin(yaw), 0, Math.cos(yaw)] };
}

// the crowd body's occlusion (figure-occlusion.js), worked out once from its rest frame and kept on the bake
function crowdOcclusion(B) {
  if (B.ao) return B.ao;
  const { nv, idx, preview } = B, P = preview.subarray(0, nv * 3), N = new Float32Array(nv * 3);
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const j of [a, b, c]) { N[j] += nx; N[j + 1] += ny; N[j + 2] += nz; }
  }
  B.ao = occlusionOf({ P, N, I: idx });
  return B.ao;
}

// ── The crowd's body ────────────────────────────────────────────────────────────────────────────────
// `bodies` is [{ id, at: [u, v], yaw (host), pose: 'stand'|'sit'|'lie', head: [du, dv], top }] in the
// layout's frame; `t` seconds moves the clips. Returns a batch, empty until preparePeople has run.
export function peopleBatch(L, bodies, t = 0) {
  const b = createBatch(16384);
  if (!bake || !bodies.length) return b;
  const { nv, idx, preview, mat, clips } = bake;
  const AO = crowdOcclusion(bake);
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3);
  for (const body of bodies) {
    const clip = clips[body.pose === 'sit' ? 'sit' : 'idle'] || clips.idle;
    // each person a little out of step with the next
    const ph = ((t / clip.dur) + (rand(body.id)(3))) % 1, F = clip.row0 + Math.min(clip.len - 1, Math.floor(ph * clip.len));
    const src = preview.subarray(F * nv * 3, (F + 1) * nv * 3);
    // the figure's frame: +X its left, +Y up, +Z ahead (actor3d.js), placed in the host's
    const yaw = body.yaw || 0, fwd = [Math.sin(yaw), 0, Math.cos(yaw)], left = [Math.cos(yaw), 0, -Math.sin(yaw)];
    let O, AX, AY, AZ;
    if (body.pose === 'lie') {
      // laid on its back: the body's up runs to the head, its front faces the ceiling
      const hd = body.head || [0, -1], hw = [L.r[0] * hd[0] - L.f[0] * hd[1], 0, L.r[2] * hd[0] - L.f[2] * hd[1]];
      const feet = [body.at[0] - hd[0] * 1.55, body.at[1] - hd[1] * 1.55];
      O = L.world(feet[0], feet[1], (body.top || 0.4) + 0.12);
      AY = hw; AZ = [0, 1, 0]; AX = [AY[1] * AZ[2] - AY[2] * AZ[1], AY[2] * AZ[0] - AY[0] * AZ[2], AY[0] * AZ[1] - AY[1] * AZ[0]];
    } else {
      O = L.world(body.at[0], body.at[1], (L.baseAt?.(body.at[0], body.at[1]) || 0) + (body.lift || 0));
      AX = left; AY = [0, 1, 0]; AZ = fwd;
    }
    for (let i = 0; i < nv; i++) {
      const x = src[i * 3], y = src[i * 3 + 1], z = src[i * 3 + 2];
      P[i * 3] = O[0] + AX[0] * x + AY[0] * y + AZ[0] * z;
      P[i * 3 + 1] = O[1] + AX[1] * x + AY[1] * y + AZ[1] * z;
      P[i * 3 + 2] = O[2] + AX[2] * x + AY[2] * y + AZ[2] * z;
    }
    Nn.fill(0);
    for (let k = 0; k < idx.length; k += 3) {
      const i0 = idx[k] * 3, i1 = idx[k + 1] * 3, i2 = idx[k + 2] * 3;
      const ux = P[i1] - P[i0], uy = P[i1 + 1] - P[i0 + 1], uz = P[i1 + 2] - P[i0 + 2], vx = P[i2] - P[i0], vy = P[i2 + 1] - P[i0 + 1], vz = P[i2 + 2] - P[i0 + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const j of [i0, i1, i2]) { Nn[j] += nx; Nn[j + 1] += ny; Nn[j + 2] += nz; }
    }
    const o = dress(body.id), uv = [0, 0];
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k], m = mat[i], j = i * 3, l = Math.hypot(Nn[j], Nn[j + 1], Nn[j + 2]) || 1;
      // shut-in places darker (the body's own occlusion, baked once), and a little darker low down, where the
      // room's light doesn't reach
      const ao = (0.78 + 0.22 * Math.min(1, Math.max(0, (P[j + 1] - O[1]) / 0.9))) * (0.6 + 0.4 * AO[i]);
      const c = o.col[m] || [0.5, 0.5, 0.5];
      vtx(b, [P[j], P[j + 1], P[j + 2]], [Nn[j] / l, Nn[j + 1] / l, Nn[j + 2] / l], uv, [c[0] * ao, c[1] * ao, c[2] * ao], o.surf[m] ?? MAT.CLOTH);
    }
  }
  return b;
}
