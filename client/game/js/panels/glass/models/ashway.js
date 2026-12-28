// The Ashway: building-model arms for the haul road's side of the south wall.
//
// Every arm takes drawTypeModelArm's arguments and its prologue locals, in this order:
//   (ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis)
// How a tile becomes a building is in docs/reference/world-rendering.md.
import { faceAway,
  DETAIL_LIFT, MESH_SINK, bakeSignText, bakeWallArt, clamp, draw3DBoxAt, drawBarrelRoof, drawFacetDrum,
  drawSmoke, emitSurfaceTextAt, faceYaw, glowPool, markDoorway, rgb, windFlag,
} from '../../windshield.js';
import { flatOut } from './downtown.js';
import { dressKit, tone } from '../dress-kit.js';
import { registerWallArt, repaintWallArt } from '../wall-art.js';
import { paintCrest, settCanvas, onCrestPicture } from '../../club-crest.js';
import { CPHL_CRESTS } from '../../../../../shared/cphl-crests.js';
import { GOOSE_PARTS, GOOSE_CHEVRONS, GOOSE_EYE, GOOSE_FACE, GOOSE_T } from '../../../../../shared/goose-emblem.js';

// ── GOLDEN GOOSE GARDENS: SIX TILES, ONE BUILDING ────────────────────────────────────────────
// The CPhL's own barn (scripts/content/slush-fund.mjs, docs/proposals/slush-fund.md; it opened as
// The Slush Fund, which is why the ids say `slush`). A brick arena built like a basilica: a hall two
// tiles long down the middle, under one barrel vault the length of the rink, with a lower stand
// either side of it. The hall's front tile is the door (`ice_rink`), its back tile is
// `ice_rink_hall`, and the four stands share `ice_rink_wing`, told apart by their registry rows
// (which side the hall is on, which end, what their outer face is). A gilt goose stands on the front
// gable, and the east stand's front carries a shield for every club in the league.
//
// Every tile faces north, so local +y is north for all six and local +x is west. The hall runs
// from y = RINK.FRONT on the front tile to y = RINK.BACK on the back one; each half of the vault
// runs to its tile's edge and meets the other there, profile to profile.
//
// IT'S DRESSED TO MATCH ITS OWN CONCOURSE: red brick, cream stone, bronze doors, navy and gilt. The
// walls are glass/dress-kit.js: brick panels between stone piers, windows let into them, and trim that
// stands proud. The street sides get the stone and the gilt; the yard end is brick, concrete and steel.
//
// ⚠ TWO DRAWINGS OF ONE BUILDING. `span` and drawBarrelRoof are its mass, which collision, the distance
// LOD and the occluders read; the mesh leaves those boxes out and takes the dressed walls, which stand
// where the boxes' sides do. Move a wall in one and move it in the other.
// ⚠ THE WHOLE BUILDING IS IN CONSTANTS, NOT fh AND h. Both are rolled per tile, and six tiles sized
// off them would come out at six heights with steps at every joint (the terminal's ⚠ in
// downtown.js). The tiles carry `floors` 5 and 2 so collision and the skyline read the same mass.
// ⚠ A BOX IS NEVER WIDER THAN 0.44 A SIDE (draw3DBoxAt's cap), so everything that runs to a tile edge
// goes through `span`, which cuts it into pieces that fit.
// ⚠ NO KIT (the registry rows carry `noKit`). The kit hangs shopfronts and shutters on unyawed
// boxes; on a stand it would put a works ground floor across the box office.
const RINK = {
  WING: 0.40,       // the stands' flat roofs
  TOP: 0.62,        // the hall's eaves
  ARCH: 0.30,       // the vault's rise above the eaves
  FRONT: 0.36,      // the hall's front wall, on the front tile
  BACK: -0.36,      // its back wall, on the back tile
  EAVE: 0.012,      // how far the vault runs past each gable
  PLINTH: 0.035,    // the hall's floor over the pavement: where the doors stand
  PARA: 0.04,       // the stands' parapet, which the frieze runs round
};
// How a stand's wall is divided, foot to top: granite, two tiers of brick with a string course between
// them, a cornice, the frieze and the coping.
const TIER = { BASE: 0.05, STR0: 0.222, STR1: 0.232, COR0: 0.378, COR1: 0.392, COP: 0.425, TOP: RINK.WING + RINK.PARA };
// The great window in the front gable: a straight-sided opening with an arched head inside the
// vault's own arch. IN is how far its glass is let in, SUN the half disc of amber glass at the middle of
// the head that the bars fan out of.
const GW = { HW: 0.36, Z0: 0.37, RISE: 0.22, IN: 0.014, SUN: 0.36 };
// The clerestory, one window every eighth of the hall's length, mirrored on the back tile so the
// rhythm runs on across the joint.
const CLR = [0.2525, 0.0375, -0.1775, -0.3925];
const ROOF_RGB = [92, 108, 118];           // weathered standing-seam steel
const ICE_DAY = [64, 84, 98], ICE_NIGHT = [214, 232, 240];     // glass by day (it reflects the sky), and lit by the ice lights
const WARM_DAY = [62, 60, 56], WARM_NIGHT = [255, 214, 152];   // the concourse and the box office
const BRICK = 'ty_ggg_brick', BRICK_DK = 'ty_dw_slate', STEEL = 'ty_fab_steel', STONE = 'ty_corbett_stone', STONE_DK = 'ty_precast_dk';
const VAULT = 'ty_fwd_metal', SLAB = 'ty_hc_conc';

// ⚠ THIS GLASS IS 'tile' (a near mirror), NEVER 'glass'. That family on a flat face is a tower's curtain wall
// (RENDER_TUNE.glCurtain): an office behind every pane, one in five of them lit, and the great window came out
// black at night with two offices in it. Here the night fill is brighter than the day's, which is what says
// "a light behind it" to the shader (vLitN in gl/context.js), and by day it reflects the sky.
const PANE = 'tile';

// What the trim is made of. A colour here is the material's own, and the renderer lights it.
const LIME = { lit: 'stone', albedo: [198, 186, 160] };        // dressed limestone
const LIME_DK = { lit: 'stone', albedo: [164, 150, 124] };
const GRANITE = { lit: 'marble', albedo: [88, 76, 70] };       // polished, at the foot of the street walls
const CONC = { lit: 'concrete', albedo: [136, 134, 128] };     // the yard end's base and copings
// ⚠ PAINTED METAL ('pump'), NOT 'brass'. This front looks north, so it's in its own shade all day, and brass
// is nearly all reflection: gold times a blue sky is green, and the goose came out verdigris.
const BRONZE = { lit: 'pump', albedo: [124, 88, 50] };
const GILT = { lit: 'pump', albedo: [232, 182, 84] };
const NAVY = { lit: 'tile', albedo: [30, 50, 80] };            // glazed tile behind the gilt
const IRON = { lit: 'struct', albedo: [84, 90, 98] };
const STEELWORK = { lit: 'metal', albedo: [118, 124, 130] };
const DARK = { lit: 'struct', albedo: [36, 40, 44] };          // the inside of a louvre
const HAZARD = { lit: 'pump', albedo: [214, 172, 44] };

const mixRgb = (a, b, k) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * k);
// A box over local x0..x1, y0..y1, cut into pieces no wider than the 0.44 cap allows.
function span(ctx, cam, F, E, x0, x1, y0, y1, z0, z1, pal, seed, night, alpha, roof) {
  const nx = Math.max(1, Math.ceil((x1 - x0) / 0.88 - 1e-9)), ny = Math.max(1, Math.ceil((y1 - y0) / 0.88 - 1e-9));
  const yaw = faceYaw(E), sx = (x1 - x0) / nx, sy = (y1 - y0) / ny;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const [cx, cy] = F(x0 + sx * (i + 0.5), y0 + sy * (j + 0.5));
    draw3DBoxAt(ctx, cam, cx, cy, sx / 2, z0, z1, pal, seed + i * 7 + j * 13, night, alpha, roof, yaw, sy / 2);
  }
}
// Does the wall with local outward normal (nx, ny) through local point (px, py) face the eye?
// ⚠ EVERY STROKE AND EVERY WORD OFF THE FRONT ASKS THIS. A stroke has nothing to cull it, so on
// the 2-D painter it draws straight through the building (the gym's ⚠ in yards.js).
function facing(cam, F, nx, ny, px, py) {
  const [ax, ay] = F(px, py), [bx, by] = F(px + nx, py + ny);
  return !faceAway(cam, ax, ay, bx - ax, by - ay);   // through faceAway, so a kept building sees it turn (ARM_FACE)
}
// Letters on a wall: a quad given left to right as seen from outside, lifted a hair off the plane.
// `pull` decides which of two decals on one wall wins the depth test (a shield over its shadow).
// ⚠ FROM WORLD CORNERS, NEVER PROJECTED ONES. It used to want all four corners in front of the eye, so standing at the
// box office and looking along it, with one end of the word behind you, TICKETS went out whole.
function wallText(ctx, cam, F, tex, pts, alpha, pull = DETAIL_LIFT * 2.5) {
  if (!tex) return;
  emitSurfaceTextAt(ctx, cam, pts.map(([x, y, z]) => { const [wx, wy] = F(x, y); return [wx, wy, z]; }), tex, alpha, DETAIL_LIFT * 2, pull);
}

// ── THE CLUB SHIELDS ─────────────────────────────────────────────────────────────────────────
// A heater shield per club for the east stand's front: a gilt rim, then a bordure and a field in the
// club's colours, and the club's emblem on the field (client/shared/cphl-crests.js, written by
// scripts/content/build-cphl-clubs.mjs). The field takes whichever club colour stands furthest from
// the crest's own ground, so a gold badge goes on black and a navy one on white, and the bordure takes
// the next. A club with a tartan has its field woven in it instead, about one repeat across, so the
// sett reads from the street.
// The picture is wall art (glass/wall-art.js), which is what puts it on GLASS Lite's building and paints
// it again when a club's emblem finishes loading. It lies on a plate of gilt metal standing off the brick.
// ⚠ A DECAL IS ITS TEXTURE'S OWN COLOUR, on both renderers: nothing dims paint after dark. So the
// night bakes are darkened here, and only a little, because a lamp lights them.
const SHIELD_PX = [256, 300];
const SHIELD = { W: 0.12, X0: -0.36, STEP: 0.2, Z: [0.235, 0.077] };   // size, first column, column step, each row's foot
const hexRgb = (h) => {
  const v = parseInt(String(h || '').replace('#', '').slice(0, 6), 16);
  return Number.isFinite(v) ? [(v >> 16) & 255, (v >> 8) & 255, v & 255] : [128, 128, 128];
};
function shieldPath(g, m) {
  const [W, H] = SHIELD_PX;
  g.beginPath();
  g.moveTo(m, m); g.lineTo(W - m, m); g.lineTo(W - m, H * 0.44);
  g.quadraticCurveTo(W - m, H * 0.8 - m * 0.3, W / 2, H - m);
  g.quadraticCurveTo(m, H * 0.8 - m * 0.3, m, H * 0.44);
  g.closePath();
}
// The same outline as points, across 0..1 and down 0..1, for the plate the picture lies on.
const SHIELD_OUT = (() => {
  const pts = [[0, 0], [1, 0], [1, 0.44]], curve = (a, c, b) => { for (let k = 1; k <= 5; k++) { const t = k / 5, u = 1 - t; pts.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]); } };
  curve([1, 0.44], [1, 0.8], [0.5, 1]); curve([0.5, 1], [0, 0.8], [0, 0.44]);
  return pts;
})();
registerWallArt('cphl_shield', (g, W, H, arg) => {
  const [name, level] = arg.split('|'), lvl = +level || 1, club = CPHL_CRESTS.find((c) => c.name === name);
  if (!club) return;
  const ground = hexRgb(club.crest?.layers?.[0]?.fill);
  const far = (h) => { const r = hexRgb(h); return Math.hypot(r[0] - ground[0], r[1] - ground[1], r[2] - ground[2]); };
  const cols = [...(club.colours?.length ? club.colours : ['#2a2a2e', '#d8d2c4'])].sort((a, b) => far(b) - far(a));
  const gilt = g.createLinearGradient(0, 0, W, H);
  gilt.addColorStop(0, '#fbe7a4'); gilt.addColorStop(0.45, '#cfa147'); gilt.addColorStop(1, '#8a6224');
  const weave = club.sett ? settCanvas(club.sett, 0.8) : null, tartan = weave && g.createPattern(weave, 'repeat');
  shieldPath(g, 2); g.fillStyle = gilt; g.fill();
  shieldPath(g, 11); g.fillStyle = 'rgba(40,24,8,0.9)'; g.fill();          // the rim's inner shadow
  shieldPath(g, 14); g.fillStyle = tartan ? cols[0] : cols[1] || cols[0]; g.fill();
  shieldPath(g, 24); g.fillStyle = gilt; g.fill();                          // a gilt fillet between bordure and field
  shieldPath(g, 27); g.fillStyle = tartan || cols[0]; g.fill();
  // Enamel over the field: lighter from the top left, darker at the point.
  shieldPath(g, 27);
  const sheen = g.createLinearGradient(0, 0, W * 0.55, H);
  sheen.addColorStop(0, 'rgba(255,255,255,0.26)'); sheen.addColorStop(0.42, 'rgba(255,255,255,0)'); sheen.addColorStop(1, 'rgba(0,0,0,0.30)');
  g.fillStyle = sheen; g.fill();
  paintCrest(g, club, W / 2, H * 0.44, W * (tartan ? 0.72 : 0.76), { small: true });
  shieldPath(g, 2); g.lineWidth = 3; g.strokeStyle = 'rgba(30,20,8,0.9)'; g.stroke();
  if (lvl < 1) {
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = `rgba(10,8,14,${(1 - lvl).toFixed(2)})`; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
  }
}, { w: SHIELD_PX[0], h: SHIELD_PX[1] });
// The shadow a shield throws on the brick: its outline in a dark wash, one for all eight.
registerWallArt('cphl_shield_shade', (g) => { shieldPath(g, 2); g.fillStyle = 'rgba(16,10,6,0.5)'; g.fill(); }, { w: SHIELD_PX[0], h: SHIELD_PX[1] });
// An emblem finished loading: that club's shields, over again.
onCrestPicture((url) => {
  const names = new Set(CPHL_CRESTS.filter((c) => Object.values(c.crest?.img || {}).includes(url)).map((c) => c.name));
  if (names.size) repaintWallArt('cphl_shield', (arg) => names.has(arg.split('|')[0]));
});

// Gilt chevrons on navy tile between two gilt lines: the frieze round the street walls, off the concourse's own.
function frieze(w, t0, t1, z0, z1, d = 0.002) {
  w.rect(t0, t1, z0, z1, NAVY, d);
  w.rect(t0, t1, z0, z0 + 0.0035, GILT, d + 0.0015); w.rect(t0, t1, z1 - 0.0035, z1, GILT, d + 0.0015);
  const n = Math.max(1, Math.round((t1 - t0) / 0.05)), s = (t1 - t0) / n, a = z0 + 0.007, b = z1 - 0.007, k = 0.0065;
  for (let i = 0; i < n; i++) {
    const t = t0 + i * s, m = t + s / 2;
    w.poly([[t, a + k], [m, b], [m, b - k], [t, a]], GILT, d + 0.0015);
    w.poly([[m, b], [t + s, a + k], [t + s, a], [m, b - k]], GILT, d + 0.0015);
  }
}
// The dressed side of a street wall below its brick and above it: granite, cornice, frieze and coping. `c0`
// and `c1` say an end is an outer corner, where the trim runs on past it to meet the next wall's.
function streetWall(w, t0, t1, c0, c1) {
  const { BASE, COR0, COR1, COP, TOP } = TIER, run = (z0, z1, d0, d1, m, sides) => w.bar(t0 - (c0 ? d1 : 0), t1 + (c1 ? d1 : 0), z0, z1, d0, d1, m, sides);
  foot(w, t0, t1, c0, c1, 0.009, BRICK_DK, GRANITE);
  run(COR0, COR1, 0, 0.014, LIME, 'tb');
  frieze(w, t0 - (c0 ? 0.002 : 0), t1 + (c1 ? 0.002 : 0), COR1, COP);
  run(COP, TOP, -0.02, 0.01, LIME, 'b');
  w.cap(t0 - (c0 ? 0.01 : 0), t1 + (c1 ? 0.01 : 0), TOP, -0.02, 0.01, STONE);
  w.rect(t0, t1, RINK.WING, TOP, LIME_DK, -0.02);
}
// The course a wall stands on: slabs two metres long, `d` proud of the brick, with a ledge along the top.
function foot(w, t0, t1, c0, c1, d, pal, m) {
  const a = t0 - (c0 ? d : 0), b = t1 + (c1 ? d : 0), z = TIER.BASE;
  w.lay(a, b, 0, z, pal, d, 0.125);
  w.bar(a, b, z - 0.004, z, 0, d + 0.0012, m, 't');
}
// The yard's version: concrete at the foot and on top, brick all the way up between.
function yardWall(w, t0, t1, c0, c1) {
  const { BASE, COR0, COR1, COP, TOP } = TIER, run = (z0, z1, d0, d1, m, sides) => w.bar(t0 - (c0 ? d1 : 0), t1 + (c1 ? d1 : 0), z0, z1, d0, d1, m, sides);
  foot(w, t0, t1, c0, c1, 0.006, SLAB, CONC);
  run(COR0, COR1, 0, 0.008, CONC, 'tb');
  w.lay(t0, t1, COR1, COP, BRICK);
  run(COP, TOP, -0.02, 0.01, CONC, 'b');
  w.cap(t0 - (c0 ? 0.01 : 0), t1 + (c1 ? 0.01 : 0), TOP, -0.02, 0.01, STONE_DK);
  w.rect(t0, t1, RINK.WING, TOP, CONC, -0.02);
}
// A stone pier up a street wall, with two flutes cut in it and a gilt cap under the cornice.
function pier(w, t, wd, z0, z1, d = 0.009, fluted = true) {
  w.bar(t - wd / 2, t + wd / 2, z0, z1, 0, d, LIME, 'lr');
  if (fluted) for (const s of [-1, 1]) w.rect(t + s * wd * 0.2 - wd * 0.07, t + s * wd * 0.2 + wd * 0.07, z0 + 0.014, z1 - 0.024, LIME_DK, d + 0.0006);
  w.bar(t - wd / 2 - 0.002, t + wd / 2 + 0.002, z1 - 0.014, z1 - 0.006, d, d + 0.003, GILT, 'tb');
}

// Three steps up to a door that stands on the base course.
function steps(w, t0, t1, m) { for (let k = 0; k < 3; k++) w.bar(t0, t1, 0, TIER.BASE * (k + 1) / 3, 0, 0.056 - k * 0.018, m, 'lrt'); }

// A lamp on the building that lights what's in front of it. ⚠ THE TAG DOES THE LIGHTING: GLASS lets a street
// lamp and bright neon brighten a wall and nothing else (LIGHT_TUNE.srcGate in gl/world.js), so an untagged glow
// here was a pale ball in the air with a black wall behind it. So every one of these is at a fitting you can see.
function lamp(ctx, cam, F, [x, y, z], col, size, a) { const [gx, gy] = F(x, y); glowPool(ctx, cam, gx, gy, z, col, size, a, { tag: 'streetlamp' }); }

// The hall, either half: walls, the vault over them, the lantern along its crown and the
// clerestory down both sides. `y0..y1` is the half's length on its own tile.
function rinkHall(ctx, cam, F, W3, E, K, seed, night, alpha, y0, y1, gableY, clr) {
  const { WING, TOP, ARCH, PLINTH, EAVE } = RINK, dn = night ? clamp(night, 0, 1) : 0, dusk = 1 - 0.6 * dn;
  const crown = TOP + ARCH, l0 = Math.max(y0, -0.5), l1 = Math.min(y1, 0.5);
  const ly0 = gableY > 0 ? l0 : l0 + 0.03, ly1 = gableY > 0 ? l1 - 0.03 : l1;
  const c0 = WING + 0.05, c1 = TOP - 0.05;
  if (!MESH_SINK) {
    span(ctx, cam, F, E, -0.5, 0.5, y0, y1, 0, PLINTH, BRICK_DK, seed + 1, night, alpha, false);
    span(ctx, cam, F, E, -0.5, 0.5, y0, y1, PLINTH, TOP, BRICK, seed, night, alpha, false);
    // The vault, run a hair past the gable so its end reads as an eave. Its frame is shifted along the
    // hall rather than centred on the tile, because the half stops at the tile edge on one end and at
    // the gable on the other.
    const v0 = gableY < 0 ? gableY - EAVE : y0, v1 = gableY > 0 ? gableY + EAVE : y1;
    const yc = (v0 + v1) / 2, Fv = (lx, ly) => F(lx, ly + yc);
    drawBarrelRoof(ctx, cam, Fv, 0, 0.5, (v1 - v0) / 2, TOP, ARCH, 16, alpha, ROOF_RGB.map((c) => c * dusk));
    // The lantern along the crown: a glazed ridge vent, which from the air is what says the ice is lit.
    span(ctx, cam, F, E, -0.04, 0.04, ly0, ly1, crown - 0.008, crown + 0.035, STONE_DK, seed + 3, night, alpha, true);
  } else {
    // THE VAULT: ribbed steel sheet laid eave to crown, curved for real (a normal a corner), with a
    // heavier rib over every pier of the clerestory.
    const NF = 16, NL = 4, at = (t, y, o = 0) => [(0.5 + o) * Math.cos(t), y, TOP + (ARCH + o) * Math.sin(t)];
    const nrm = (t) => [Math.cos(t) / 0.5, 0, Math.sin(t) / ARCH];
    const strip = (ya, yb, o, fn) => {
      for (let k = 0; k < NF; k++) {
        const a = k / NF * Math.PI, b = (k + 1) / NF * Math.PI, hi = k < NF / 2 ? b : a, lo = k < NF / 2 ? a : b;
        fn([at(hi, ya, o), at(hi, yb, o), at(lo, yb, o), at(lo, ya, o)], nrm((a + b) / 2), [nrm(hi), nrm(hi), nrm(lo), nrm(lo)]);
      }
    };
    const sl = (y1 - y0) / NL;
    for (let j = 0; j < NL; j++) strip(y0 + j * sl, y0 + (j + 1) * sl, 0, (p, n, vn) => K.skin(p, n, VAULT, vn, true));
    for (const yc of clr) { const y = yc + Math.sign(gableY) * 0.1075; if (y > y0 + 0.02 && y < y1 - 0.02) strip(y - 0.011, y + 0.011, 0.004, (p, n, vn) => K.bent(p, n, IRON, vn)); }
    { const y = -Math.sign(gableY) * 0.5; strip(Math.min(y, y + Math.sign(gableY) * 0.011), Math.max(y, y + Math.sign(gableY) * 0.011), 0.004, (p, n, vn) => K.bent(p, n, IRON, vn)); }   // half of the one on the joint
    K.box(-0.044, 0.044, ly0 - 0.004, ly1 + 0.004, crown - 0.01, crown + 0.004, IRON, 'nswe');
    K.box(-0.048, 0.048, ly0 - 0.006, ly1 + 0.006, crown + 0.03, crown + 0.035, IRON, 'nsweb');
    K.top(-0.048, 0.048, ly0 - 0.006, ly1 + 0.006, crown + 0.035, STONE_DK);
    K.box(-0.04, 0.04, ly0, ly1, crown + 0.004, crown + 0.03, IRON, 'ns');
  }
  const ice = { lit: PANE, fill: rgb(mixRgb(ICE_DAY, ICE_NIGHT, dn)) };
  for (const s of [-1, 1]) {
    K.put([[s * 0.04, ly0, crown + 0.03], [s * 0.04, ly1, crown + 0.03], [s * 0.04, ly1, crown + 0.004], [s * 0.04, ly0, crown + 0.004]], [s, 0, 0], ice, true);
    for (let y = ly0 + 0.0525; y < ly1 - 0.02; y += 0.105) K.put([[s * 0.0415, y - 0.003, crown + 0.03], [s * 0.0415, y + 0.003, crown + 0.03], [s * 0.0415, y + 0.003, crown + 0.004], [s * 0.0415, y - 0.003, crown + 0.004]], [s, 0, 0], IRON, true);
    // The clerestory, over the stands' roofs: brick between stone piers, and the gutter along the eaves.
    const w = K.wall(s, 0, 0.5), T = (y) => -s * y, a = Math.min(T(y0), T(y1)), b = Math.max(T(y0), T(y1));
    const cs = clr.map(T).sort((p, q) => p - q);
    w.layRound(a, b, WING, TOP - 0.016, BRICK, cs.map((c) => ({ t0: c - 0.065, t1: c + 0.065, z: [[c0, c1]] })));
    for (const c of cs) w.glazed(c - 0.065, c + 0.065, c0, c1, { glass: ice, cols: 3, rows: 2, bar: BRONZE, stone: LIME });
    for (const yc of clr) { const t = T(yc + Math.sign(gableY) * 0.1075); if (t > a + 0.02 && t < b - 0.02) w.bar(t - 0.013, t + 0.013, WING, TOP - 0.016, 0, 0.007, LIME, 'lr'); }
    { const t = T(-Math.sign(gableY) * 0.5), e = t < (a + b) / 2 ? 0.013 : -0.013; w.bar(Math.min(t, t + e), Math.max(t, t + e), WING, TOP - 0.016, 0, 0.007, LIME, e > 0 ? 'r' : 'l'); }
    w.bar(a, b, TOP - 0.018, TOP + 0.004, 0, 0.018, BRONZE, 'tb');
  }
}
// An arched band on a gable, between the ellipse a0 by b0 and the one a1 by b1, in n pieces. `fn` gets each
// piece's corners from the top left, its number and the angles it runs between.
function archBand(a0, b0, a1, b1, n, fn) {
  const { TOP } = RINK, on = (a, b, t) => [a * Math.cos(t), TOP + b * Math.sin(t)];
  for (let k = 0; k < n; k++) { const t0 = k / n * Math.PI, t1 = (k + 1) / n * Math.PI; fn([on(a1, b1, t1), on(a1, b1, t0), on(a0, b0, t0), on(a0, b0, t1)], k, t0, t1); }
}
// The coping up a gable: a stone arch that caps the vault's end and hides the edge of its sheet.
function verge(K, w, m, out) {
  const { ARCH, TOP } = RINK, n = 18;
  archBand(0.468, 0.27, 0.506, ARCH + 0.006, n, (p, k) => w.poly(p, tone(m, k % 2 ? 1 : 0.94), out));
  for (let k = 0; k < n; k++) {
    const t0 = k / n * Math.PI, t1 = (k + 1) / n * Math.PI, tm = (t0 + t1) / 2, e = (a, b, t, d) => w.q(a * Math.cos(t), TOP + b * Math.sin(t), d);
    const r = [w.q(1, 0)[0] - w.q(0, 0)[0], w.q(1, 0)[1] - w.q(0, 0)[1]], cx = Math.cos(tm), sz = Math.sin(tm);
    K.put([e(0.468, 0.27, t0, 0), e(0.468, 0.27, t1, 0), e(0.468, 0.27, t1, out), e(0.468, 0.27, t0, out)], [-r[0] * cx, -r[1] * cx, -sz], m);
    K.put([e(0.506, ARCH + 0.006, t0, -0.012), e(0.506, ARCH + 0.006, t1, -0.012), e(0.506, ARCH + 0.006, t1, out), e(0.506, ARCH + 0.006, t0, out)], [r[0] * cx, r[1] * cx, sz], m);
  }
}

// ── THE GOOSE ────────────────────────────────────────────────────────────────────────────────
// The name in one figure: a gilt goose on a stepped stone plinth at the top of the front gable,
// displayed the way a deco eagle is. Body and wings face the street, the neck goes straight up, the
// head is turned in profile to the viewer's left (heraldry's dexter), and each wing rises in four
// stepped feathers, the longest on top. It's cut from plate, every part a slab GOOSE.T thick, so it
// keeps a shape from the side. Floodlit after dark.
// The outlines (convex parts, each at its own depth) are client/shared/goose-emblem.js, so the same
// bird stands on top of the Cup in its case and on the ice.
const GOOSE = { Y: 0.33, Z: 0.968, T: GOOSE_T, S: 1.3 };   // S scales the figure's outlines, not its plinth
function goose(ctx, cam, F, W3, E, K, seed, night, alpha) {
  const { Y, Z, T, S } = GOOSE, dn = night ? clamp(night, 0, 1) : 0;
  // The plinth: three stone steps, the bottom one sunk into the crown of the vault.
  for (const [hw, hd, z0, z1, pal, m] of [[0.06, 0.045, 0.9, 0.932, STONE_DK, GRANITE], [0.047, 0.035, 0.932, 0.952, STONE, LIME], [0.034, 0.026, 0.952, Z, STONE, LIME]]) {
    if (MESH_SINK) { K.box(-hw, hw, Y - hd, Y + hd, z0, z1, m, 'nswe'); K.top(-hw, hw, Y - hd, Y + hd, z1, pal); }
    else span(ctx, cam, F, E, -hw, hw, Y - hd, Y + hd, z0, z1, pal, seed + 70, night, alpha, true);
  }
  // Gilt, lit by the sky by day and from the plinth after dark: the face, the edges that look up,
  // the edges that look down or sideways, and the back.
  const gilt = mixRgb([216, 164, 66], [255, 204, 104], dn), top = rgb(mixRgb([236, 196, 104], [255, 232, 164], dn));
  const side = rgb(mixRgb([150, 110, 52], [204, 152, 76], dn)), back = rgb(mixRgb([122, 90, 42], [176, 128, 62], dn));
  const brass = { lit: 'pump' };   // lit as metal by day (see GILT); its night fill is brighter, so after dark it holds that
  for (const { y, k, pts } of GOOSE_PARTS) {
    const yf = Y + y, yb = yf - T, face = rgb(gilt.map((c) => Math.min(255, c * k)));
    const cu = pts.reduce((a, p) => a + p[0], 0) / pts.length, cv = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    flatOut(ctx, cam, W3, pts.map(([u, v]) => [u * S, yf, Z + v * S]), [0, 1, 0], face, alpha, brass);
    flatOut(ctx, cam, W3, pts.map(([u, v]) => [u * S, yb, Z + v * S]), [0, -1, 0], back, alpha, brass);
    for (let i = 0; i < pts.length; i++) {
      const [u0, v0] = pts[i], [u1, v1] = pts[(i + 1) % pts.length];
      let nu = v1 - v0, nv = u0 - u1;
      if (nu * ((u0 + u1) / 2 - cu) + nv * ((v0 + v1) / 2 - cv) < 0) { nu = -nu; nv = -nv; }
      const nl = Math.hypot(nu, nv) || 1;
      flatOut(ctx, cam, W3, [[u0 * S, yf, Z + v0 * S], [u1 * S, yf, Z + v1 * S], [u1 * S, yb, Z + v1 * S], [u0 * S, yb, Z + v0 * S]], [nu / nl, 0, nv / nl], nv / nl > 0.6 ? top : side, alpha, brass);
    }
  }
  const cut = rgb(gilt.map((c) => c * 0.8));
  for (const pts of GOOSE_CHEVRONS) flatOut(ctx, cam, W3, pts.map(([u, v]) => [u * S, Y + GOOSE_FACE, Z + v * S]), [0, 1, 0], cut, alpha, brass);
  // the eye, a dark chip on the head's face
  flatOut(ctx, cam, W3, GOOSE_EYE.map(([u, v]) => [u * S, Y + GOOSE_FACE, Z + v * S]), [0, 1, 0], 'rgb(64,44,18)', alpha);
  // Two floodlights on the coping in front of it, looking up.
  const lens = { fill: rgb(mixRgb([176, 172, 156], [255, 236, 190], dn)), trim: 0 };
  for (const s of [-1, 1]) {
    K.box(s * 0.1 - 0.011, s * 0.1 + 0.011, 0.366, 0.386, 0.885, 0.915, IRON, 'nswet');
    K.put([[s * 0.1 - 0.008, 0.369, 0.9155], [s * 0.1 + 0.008, 0.369, 0.9155], [s * 0.1 + 0.008, 0.383, 0.9155], [s * 0.1 - 0.008, 0.383, 0.9155]], [0, 0, 1], lens, true);
    if (night) lamp(ctx, cam, F, [s * 0.1, 0.38, 0.924], '255,226,170', 5, alpha * 0.4);
  }
}

export const ASHWAY_ARMS = {
  ice_rink(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {   // GOLDEN GOOSE GARDENS: the front of the hall, and the door
    // The arched end of the hall, set back between the two stands, under a canopy that runs across
    // the court between them. From the pavement up: six bronze doors, the canopy with tonight's board
    // on its fascia and a flag at each end, the name in gilt deco letters on a navy band, the great
    // window filling the gable, and the goose on its plinth at the top.
    // ⚠ THE PROSE IS THE SPEC. zone_district_915_916, Glacier Street (916,915) and the concourse's
    // window all describe this front, and scripts/content/slush-fund.mjs writes them.
    const { TOP, FRONT, PLINTH } = RINK, dn = night ? clamp(night, 0, 1) : 0, dusk = 1 - 0.55 * dn;
    const K = dressKit(ctx, cam, W3, seed, alpha, true), w = K.wall(0, 1, FRONT);
    rinkHall(ctx, cam, F, W3, E, K, seed, night, alpha, -0.5, FRONT, FRONT, CLR);
    goose(ctx, cam, F, W3, E, K, seed, night, alpha);

    // 1) THE GABLE AND THE GREAT WINDOW. Brick either side and fanned over the head, two fluted piers, and
    //    a stone architrave with a keystone round one opening let into the wall. Its glass is dark by day and
    //    white after dark, when the ice lights are on behind it, and its bronze bars fan out of a half disc of
    //    amber glass: a sun coming up, or an egg.
    const { HW, Z0, RISE, IN, SUN } = GW, ARC = 16, el = (k, t) => [HW * k * Math.cos(t), TOP + RISE * k * Math.sin(t)];
    const pane = (i, j, day, lit) => { const v = 0.9 + ((i * 7 + j * 5) % 9) * 0.025; return { lit: PANE, fill: rgb(mixRgb(day.map((c) => c * v), lit.map((c) => c * (0.94 + v * 0.06)), dn)) }; };
    for (const s of [-1, 1]) {
      w.lay(Math.min(s * 0.384, s * 0.5), Math.max(s * 0.384, s * 0.5), 0.355, TOP, BRICK);
      w.bar(Math.min(s * HW, s * 0.384), Math.max(s * HW, s * 0.384), Z0, TOP, 0, 0.01, LIME, 'lr');
      pier(w, s * 0.44, 0.058, 0.355, TOP - 0.012, 0.012);
      w.bar(s * 0.44 - 0.036, s * 0.44 + 0.036, TOP - 0.018, TOP + 0.004, 0, 0.02, LIME, 'lrtb');
    }
    archBand(0.384, 0.244, 0.47, 0.272, 14, (p) => K.skin(p.map(([t, z]) => w.q(t, z)), w.out, BRICK));
    archBand(HW, RISE, 0.384, 0.244, 17, (p, k) => w.poly(p, tone(LIME, k % 2 ? 1 : 0.9), 0.01));
    archBand(0.384, 0.244, 0.392, 0.251, 17, (p) => w.poly(p, LIME_DK, 0.004));
    w.poly([[-0.016, TOP + RISE - 0.006], [0.016, TOP + RISE - 0.006], [0.024, TOP + RISE + 0.036], [-0.024, TOP + RISE + 0.036]], LIME, 0.016);   // the keystone
    w.poly([[-0.007, TOP + RISE + 0.003], [0.007, TOP + RISE + 0.003], [0.0105, TOP + RISE + 0.027], [-0.0105, TOP + RISE + 0.027]], GILT, 0.0175);
    verge(K, w, LIME, 0.022);
    w.bar(-0.396, 0.396, Z0 - 0.015, Z0, 0, 0.018, LIME, 'lrtb');
    w.reveal(-HW, HW, Z0, TOP, IN, LIME_DK, 'lrb');
    for (let k = 0; k < ARC; k++) {   // the soffit of the arch
      const [t0, z0] = el(1, k / ARC * Math.PI), [t1, z1] = el(1, (k + 1) / ARC * Math.PI), a = (k + 0.5) / ARC * Math.PI;
      K.put([w.q(t0, z0, -IN), w.q(t1, z1, -IN), w.q(t1, z1, 0.01), w.q(t0, z0, 0.01)], [-Math.cos(a), 0, -Math.sin(a)], LIME_DK, true);
    }
    const ROWS = [Z0, 0.4325, 0.495, 0.5575, TOP], CW = HW / 4;
    for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) w.rect(-HW + i * CW, -HW + (i + 1) * CW, ROWS[j], ROWS[j + 1], pane(i, j, ICE_DAY, mixRgb([228, 230, 220], ICE_NIGHT, j / 3)), -IN, true);
    for (let k = 0; k < ARC; k++) {
      const t0 = k / ARC * Math.PI, t1 = (k + 1) / ARC * Math.PI;
      for (const [a, b, r] of [[SUN, 0.7, 0], [0.7, 1, 1]]) w.poly([el(b, t1), el(b, t0), el(a, t0), el(a, t1)], pane(k >> 1, r, ICE_DAY, r ? [190, 214, 230] : ICE_NIGHT), -IN, true);
      w.poly([[0, TOP], el(SUN, t1), el(SUN, t0)], { lit: PANE, fill: rgb(mixRgb([150, 104, 40], [255, 204, 116], dn)) }, -IN, true);
    }
    const D0 = -IN + 0.003, D1 = -IN + 0.006;
    for (let i = 1; i < 8; i++) { const t = -HW + i * CW, b = i % 2 ? 0.0024 : 0.0042; w.rect(t - b, t + b, Z0, TOP, BRONZE, i % 2 ? D0 : D1, true); }
    for (const z of ROWS.slice(1, 4)) w.rect(-HW, HW, z - 0.0022, z + 0.0022, BRONZE, D0 + 0.001, true);
    w.rect(-HW, HW, TOP - 0.007, TOP + 0.005, BRONZE, D1 + 0.002, true);
    w.rect(-HW, HW, TOP - 0.0025, TOP + 0.0005, GILT, D1 + 0.003, true);
    for (let k = 1; k < ARC / 2; k++) {   // the rays
      const t = k / (ARC / 2) * Math.PI, [a0, a1] = el(SUN, t), [b0, b1] = el(1, t), l = Math.hypot(b0 - a0, b1 - a1), b = k % 2 ? 0.0024 : 0.0042, u = -(b1 - a1) / l * b, v = (b0 - a0) / l * b;
      w.poly([[a0 + u, a1 + v], [b0 + u, b1 + v], [b0 - u, b1 - v], [a0 - u, a1 - v]], BRONZE, k % 2 ? D0 : D1, true);
    }
    for (const [r, th, mt, d] of [[SUN, 0.028, GILT, D1 + 0.001], [0.7, 0.014, BRONZE, D0 + 0.001]]) for (let k = 0; k < ARC; k++) {
      const t0 = k / ARC * Math.PI, t1 = (k + 1) / ARC * Math.PI;
      w.poly([el(r + th, t1), el(r + th, t0), el(r - th, t0), el(r - th, t1)], mt, d, true);
    }
    // A stone string course across the front at the eaves (the mass only: the dressed gable has its own)
    if (!MESH_SINK) span(ctx, cam, F, E, -0.5, 0.5, FRONT - 0.004, FRONT + 0.014, TOP - 0.016, TOP, STONE, seed + 10, night, alpha, true);

    // 2) THE NAME, in gilt channel letters in the deco face on a band of navy tile between the canopy and
    //    the window, framed in gilt. Gilt by day; after dark the letters light. The only place the building
    //    says what it is called.
    //    ⚠ BAKED AS PAINT AT ANY HOUR, brighter after dark (a decal isn't dimmed, so it reads as lit). The
    //    neon bake swells every stroke into a halo, and this face is all fat strokes and hairlines: at night the
    //    name was a row of blobs, and TICKETS had a dead E.
    w.bar(-0.5, 0.5, 0.236, 0.355, 0, 0.012, LIME, 'tb');
    w.rect(-0.462, 0.462, 0.246, 0.347, NAVY, 0.013);
    for (const [a, b] of [[0.2475, 0.2505], [0.3425, 0.3455]]) w.rect(-0.46, 0.46, a, b, GILT, 0.0142);
    for (const s of [-1, 1]) w.rect(s * 0.4585 - 0.0015, s * 0.4585 + 0.0015, 0.2475, 0.3455, GILT, 0.0142);
    if (frontVis) {
      const tex = bakeSignText((name || 'GOLDEN GOOSE GARDENS').toUpperCase(), dn < 0.4 ? '#efbd55' : '#ffd987', 0, false, true, true, { font: 'deco' });
      wallText(ctx, cam, F, tex, [[-0.44, FRONT + 0.0145, 0.342], [0.44, FRONT + 0.0145, 0.342], [0.44, FRONT + 0.0145, 0.251], [-0.44, FRONT + 0.0145, 0.251]], alpha);
    }

    // 3) THE CANOPY across the court, on bronze posts at the kerb, its fascia a lit board: what is on
    //    and when. Channel 7 carries the game Tuesday, Thursday and Sunday at six (the concession's
    //    hours say the same). Bulbs run round the board and the soffit is lit in panels.
    const CZ0 = 0.17, CZ1 = 0.205, BY = 0.494;
    if (!MESH_SINK) {
      span(ctx, cam, F, E, -0.5, 0.5, FRONT, 0.5, CZ0, CZ1, STONE_DK, seed + 20, night, alpha, true);
      span(ctx, cam, F, E, -0.5, 0.5, BY - 0.006, 0.5, 0.15, 0.24, STONE, seed + 21, night, alpha, true);
    } else {
      K.box(-0.5, 0.5, FRONT, BY, CZ0 + 0.004, CZ1, IRON, 't');
      K.box(-0.5, 0.5, FRONT, BY, CZ0, CZ0 + 0.004, BRONZE, 'b');
      K.box(-0.5, 0.5, BY - 0.012, 0.5, 0.15, 0.24, BRONZE, 'nstb');
    }
    const soffit = { fill: rgb(mixRgb([188, 178, 152], [255, 236, 194], dn)) };
    for (let i = 0; i < 7; i++) { const x = -0.5 + (i + 0.5) / 7; K.put([[x - 0.06, FRONT + 0.012, CZ0 - 0.0015], [x + 0.06, FRONT + 0.012, CZ0 - 0.0015], [x + 0.06, 0.474, CZ0 - 0.0015], [x - 0.06, 0.474, CZ0 - 0.0015]], [0, 0, -1], soffit, true); }
    const fw = K.wall(0, 1, 0.5), boardRgb = mixRgb([206, 202, 188], [252, 244, 222], dn);
    // ⚠ AN UNLIT FACE, like the glass: after dark the board is lit from inside, so it brightens.
    fw.rect(-0.47, 0.47, 0.161, 0.229, { fill: rgb(boardRgb) }, 0.002);
    for (const [a, b] of [[0.2292, 0.2312], [0.1588, 0.1608]]) fw.rect(-0.472, 0.472, a, b, GILT, 0.003);
    const bulb = { fill: rgb(mixRgb([222, 206, 160], [255, 234, 176], dn)), trim: 0 };
    for (let i = 0; i < 32; i++) for (const z of [0.2357, 0.1543]) { const x = -0.48 + (i + 0.5) * 0.03; fw.poly([[x - 0.0026, z], [x, z + 0.0026], [x + 0.0026, z], [x, z - 0.0026]], bulb, 0.0032); }
    if (frontVis) {
      const tex = bakeSignText('HOCKEY', '#a3201a', 0, false, true, true, { font: 'block', sub: 'TUE  THU  SUN  6PM' });
      wallText(ctx, cam, F, tex, [[-0.44, 0.504, 0.226], [0.44, 0.504, 0.226], [0.44, 0.504, 0.164], [-0.44, 0.504, 0.164]], alpha);
    }
    const post = (f) => { const s = (0.5 + f.nl * 0.45) * dusk; return `rgb(${(98 * s) | 0},${(74 * s) | 0},${(46 * s) | 0})`; };
    post.litAlbedo = BRONZE.albedo; post.litFamily = BRONZE.lit;
    for (const x of [-0.45, -0.15, 0.15, 0.45]) {
      const [px, py] = F(x, 0.484); drawFacetDrum(ctx, cam, px, py, 0, CZ0, 0.008, 0.008, 8, alpha, post, 'rgb(40,42,46)', STEEL);
      if (MESH_SINK) for (const [r, a, b, mt] of [[0.013, 0, 0.016, GRANITE], [0.012, CZ0 - 0.012, CZ0 - 0.002, GILT]]) K.box(x - r, x + r, 0.484 - r, 0.484 + r, a, b, mt, 'nswetb');
    }
    // A flag at each end, standing on the canopy.
    for (const s of [-1, 1]) { const [fx, fy] = F(s * 0.455, 0.47); windFlag(ctx, cam, fx, fy, CZ1, CZ1 + 0.2, 0.08, STEEL, alpha, night, now, seed + 30 + s); }
    // Three floodlights stand on the canopy and wash the front above it; the soffit lights the doors and the steps.
    for (const x of [-0.27, 0, 0.27]) {
      K.box(x - 0.015, x + 0.015, 0.448, 0.472, CZ1 + 0.004, CZ1 + 0.03, IRON, 'nswet');
      K.put([[x - 0.012, 0.4475, CZ1 + 0.027], [x + 0.012, 0.4475, CZ1 + 0.027], [x + 0.012, 0.4475, CZ1 + 0.008], [x - 0.012, 0.4475, CZ1 + 0.008]], [0, -1, 0], bulb, true);
      if (night) lamp(ctx, cam, F, [x, 0.445, CZ1 + 0.02], '255,236,200', 5, alpha * (x ? 0.5 : 0.35));
    }
    if (night) for (const x of [-0.214, 0.214]) lamp(ctx, cam, F, [x, 0.43, CZ0 - 0.006], '255,232,186', 6, alpha * 0.45);

    // 4) THE DOORS: six pairs of glass leaves in bronze under the canopy, between stone piers, the
    //    concourse lit behind them, with three granite steps up to them.
    w.bar(-0.5, 0.5, 0, PLINTH, 0, 0.003, GRANITE, 't');
    for (const [d, z] of [[0.042, 0.0117], [0.022, 0.0234]]) w.bar(-0.45, 0.45, 0, z, 0, d, GRANITE, 'lrt');
    w.lay(-0.5, 0.5, 0.16, 0.236, BRICK);
    const hall = { pane: 3, fill: rgb(mixRgb(WARM_DAY, WARM_NIGHT, dn * 0.8)) };
    let edge = -0.5;
    for (const x of [-0.35, -0.21, -0.07, 0.07, 0.21, 0.35, null]) {
      const t1 = x == null ? 0.5 : x - 0.055;
      w.bar(edge, t1, PLINTH, 0.16, 0, 0.0045, LIME, '');
      if (t1 - edge < 0.05) w.rect(edge + 0.009, t1 - 0.009, PLINTH + 0.012, 0.15, LIME_DK, 0.0052);
      if (x == null) break;
      edge = x + 0.055;
      // each one a doorway; the street door is the one nearest flags.room.street_door.cx (windshield.js doorBayAt)
      markDoorway(F, x, FRONT, 0.055, PLINTH, 0.15, FRONT + 0.006);
      w.rect(t1, edge, 0.15, 0.16, LIME, 0.0045);
      for (const s of [0, 1]) {
        const a = t1 + s * 0.055, b = a + 0.055;
        w.rect(a + 0.005, b - 0.005, PLINTH + 0.02, 0.145, hall, 0.003);
        for (const [p, q, r, t] of [[a, a + 0.005, PLINTH, 0.15], [b - 0.005, b, PLINTH, 0.15], [a, b, PLINTH, PLINTH + 0.02], [a, b, 0.145, 0.15]]) w.rect(p, q, r, t, BRONZE, 0.0036);
        w.rect(a + 0.008, b - 0.008, PLINTH + 0.004, PLINTH + 0.016, GILT, 0.0042);        // the kick plate
        w.rect(a + 0.004, b - 0.004, 0.0835, 0.087, GILT, 0.0048);                          // the push bar
      }
    }
  },

  ice_rink_hall(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {   // GOLDEN GOOSE GARDENS: the back of the hall
    // The vault comes down to a plain gable over the yard: louvres for the ice plant's air high up,
    // the resurfacer's roller door at the foot of it with a lamp over it, a fire door, and against
    // the wall beside the roller door the heap of scrapings the staff call the nest egg.
    // ⚠ THE PROSE IS THE SPEC: zone_district_915_917 and the yard (916,918) describe this end.
    const { TOP, ARCH, BACK, PLINTH } = RINK, dn = night ? clamp(night, 0, 1) : 0, dusk = 1 - 0.55 * dn;
    const K = dressKit(ctx, cam, W3, seed, alpha, true), w = K.wall(0, -1, -BACK);   // t runs the other way from x: this wall is read from the south
    rinkHall(ctx, cam, F, W3, E, K, seed, night, alpha, BACK, 0.5, BACK, CLR.map((v) => -v));
    w.bar(-0.5, 0.5, 0, PLINTH, 0, 0.006, CONC, 't');
    w.layRound(-0.5, 0.5, PLINTH, TOP, BRICK, [{ t0: -0.08, t1: 0.08, z: [[PLINTH, 0.165]] }, { t0: 0.26, t1: 0.32, z: [[PLINTH, 0.13]] }]);
    for (const [a, b] of [[0.222, 0.232], [TIER.COR0, TIER.COR1], [TOP - 0.012, TOP]]) w.bar(-0.5, 0.5, a, b, 0, 0.006, CONC, 'tb');
    for (const t of [-0.4, -0.2, 0.2, 0.4]) w.bar(t - 0.014, t + 0.014, 0.232, TOP - 0.012, 0, 0.006, CONC, 'lr');
    // The gable: brick in upright strips under the vault, and a concrete coping.
    for (let i = 0; i < 12; i++) {
      const a = -0.47 + i * 0.94 / 12, b = a + 0.94 / 12, z = (t) => TOP + ARCH * 0.93 * Math.sqrt(Math.max(0, 1 - (t / 0.485) ** 2));
      for (const [p, q] of [[0, 0.5], [0.5, 1]]) K.skin([w.q(a, TOP + (z(a) - TOP) * q), w.q(b, TOP + (z(b) - TOP) * q), w.q(b, TOP + (z(b) - TOP) * p), w.q(a, TOP + (z(a) - TOP) * p)], w.out, BRICK);
    }
    verge(K, w, CONC, 0.016);
    // 1) LOUVRES in the gable, dark, slatted, in steel frames.
    for (const [a, b] of [[-0.24, -0.1], [-0.07, 0.07], [0.1, 0.24]]) {
      w.rect(a, b, TOP + 0.02, TOP + 0.12, DARK, 0.002);
      w.slats(a, b, TOP + 0.022, TOP + 0.118, 7, STEELWORK, 0.003, 0.004);
      for (const [p, q, r, t] of [[a - 0.004, a, TOP + 0.016, TOP + 0.124], [b, b + 0.004, TOP + 0.016, TOP + 0.124], [a, b, TOP + 0.12, TOP + 0.124], [a, b, TOP + 0.016, TOP + 0.02]]) w.bar(p, q, r, t, 0, 0.009, IRON, 'lrtb');
    }
    // 2) THE ROLLER DOOR the resurfacer comes out of, let into the wall between concrete jambs, on a
    //    concrete apron, with a lamp over it.
    w.reveal(-0.08, 0.08, PLINTH, 0.165, 0.012, CONC, 'lrt');
    w.slats(-0.08, 0.08, PLINTH, 0.165, 12, STEELWORK, -0.012, 0.0014, true);
    w.rect(-0.08, 0.08, PLINTH, PLINTH + 0.006, HAZARD, -0.009, true);
    for (const s of [-1, 1]) w.bar(s * 0.087 - 0.007, s * 0.087 + 0.007, PLINTH, 0.176, 0, 0.007, CONC, 'lr');
    w.bar(-0.094, 0.094, 0.165, 0.18, 0, 0.009, CONC, 'lrtb');
    if (!MESH_SINK) span(ctx, cam, F, E, -0.12, 0.12, -0.5, BACK, 0, 0.008, STONE_DK, seed + 40, night, alpha, true);
    else K.box(-0.12, 0.12, -0.5, BACK, 0, 0.008, CONC, 'swet');
    for (const s of [-1, 1]) K.box(s * 0.112 - 0.006, s * 0.112 + 0.006, BACK - 0.036, BACK - 0.024, 0, 0.055, HAZARD, 'nswet');   // bollards
    // the fire door, green, west of the roller door
    w.reveal(0.26, 0.32, PLINTH, 0.13, 0.006, CONC, 'lrt');
    w.rect(0.26, 0.32, PLINTH, 0.13, { lit: 'pump', albedo: [58, 88, 66] }, -0.006, true);
    w.rect(0.267, 0.313, 0.076, 0.079, STEELWORK, -0.0045, true);
    w.bar(0.25, 0.33, 0.134, 0.14, 0, 0.022, CONC, 'lrtb');
    w.bar(-0.03, 0.03, 0.19, 0.197, 0, 0.026, IRON, 'lrtb');   // the lamp
    w.poly([[-0.026, 0.1885], [0.026, 0.1885], [0.026, 0.19], [-0.026, 0.19]], { fill: rgb(mixRgb([150, 146, 132], [255, 230, 180], dn)) }, 0.024);
    if (night) lamp(ctx, cam, F, [0, BACK - 0.03, 0.184], '255,226,176', 8, alpha * 0.5);
    // 3) THE NEST EGG: scraped ice tipped out of the roller door, grey and crusted, never quite gone.
    const snow = (f) => { const s = (0.55 + f.nl * 0.42) * dusk; return `rgb(${(188 * s) | 0},${(194 * s) | 0},${(198 * s) | 0})`; };
    snow.litAlbedo = [196, 202, 206]; snow.litFamily = 'plain';
    { const [hx, hy] = F(0.24, -0.43); drawFacetDrum(ctx, cam, hx, hy, 0, 0.05, 0.065, 0.012, 9, alpha, snow, 'rgb(150,154,158)', STONE_DK); }
    { const [hx, hy] = F(0.33, -0.455); drawFacetDrum(ctx, cam, hx, hy, 0, 0.032, 0.04, 0.01, 8, alpha, snow, 'rgb(150,154,158)', STONE_DK); }
  },

  ice_rink_wing(ctx, cam, dx, dy, fh, h, m, seed, night, alpha, now, E, name, board, pal, sign, F, W3, frontVis) {   // GOLDEN GOOSE GARDENS: a stand, either side of the hall
    // A two-storey brick range against the hall, the full depth of its tile. Its row in the
    // registry says where the hall is (`nave`, the local x side), which end of the building it is
    // (`end`: its outer face is the north front or the south back), and what that face carries:
    //   tickets  the box office on the forecourt          shields  the clubs' shields on Glacier Street
    //   plant    the ice plant, condensers on the roof    players  the players' door and loading bay
    // The two back ranges carry ICE along their outer walls in letters a storey high (the map code).
    const { WING, FRONT, PLINTH, PARA } = RINK, { BASE, STR0, STR1, COR0 } = TIER, dn = night ? clamp(night, 0, 1) : 0, dusk = 1 - 0.55 * dn;
    const nave = m.nave < 0 ? -1 : 1, ox = -nave, front = m.end !== 'back', oy = front ? 1 : -1, face = m.face || (front ? 'tickets' : 'plant');
    const K = dressKit(ctx, cam, W3, seed, alpha), dress = front ? streetWall : yardWall;
    if (!MESH_SINK) {
      span(ctx, cam, F, E, -0.5, 0.5, -0.5, 0.5, 0, PLINTH, BRICK_DK, seed + 1, night, alpha, false);
      span(ctx, cam, F, E, -0.5, 0.5, -0.5, 0.5, PLINTH, WING, BRICK, seed, night, alpha, true);
      // The parapet on the two outer edges; the inner two meet the hall and the other stand.
      span(ctx, cam, F, E, ox > 0 ? 0.48 : -0.5, ox > 0 ? 0.5 : -0.48, -0.5, 0.5, WING, WING + PARA, STONE, seed + 2, night, alpha, true);
      span(ctx, cam, F, E, -0.5, 0.5, oy > 0 ? 0.48 : -0.5, oy > 0 ? 0.5 : -0.48, WING, WING + PARA, STONE, seed + 3, night, alpha, true);
    } else {
      for (const x of [-0.5, -0.25, 0, 0.25]) for (const y of [-0.5, -0.25, 0, 0.25]) MESH_SINK.push({ kind: 'roof', pal: STONE_DK, seed: 0, p: [W3(x, y, WING), W3(x + 0.25, y, WING), W3(x + 0.25, y + 0.25, WING), W3(x, y + 0.25, WING)], n: [0, 0, 1] });
    }
    const outerX = ox * 0.5, outerY = oy * 0.5, seeSide = facing(cam, F, ox, 0, outerX, 0), seeEnd = facing(cam, F, 0, oy, 0, outerY);
    const warm = { pane: 3, fill: rgb(mixRgb(WARM_DAY, WARM_NIGHT, dn)) }, cold = { lit: PANE, fill: rgb(mixRgb(ICE_DAY, ICE_NIGHT, dn * 0.7)) };
    const stair = { depth: 0.01, cols: 2, rows: 6, bar: BRONZE, stone: LIME, w: 0.0035 };
    const bulb = { fill: rgb(mixRgb([196, 178, 128], [255, 230, 172], dn)), trim: 0 };
    // A lamp on a wall at (t, z): a gilt hood on a short arm over a bright bulb, looking down.
    const sconce = (wl, t, z, col, a, m = GILT) => {
      wl.bar(t - 0.003, t + 0.003, z + 0.003, z + 0.008, 0.006, 0.03, BRONZE);
      wl.bar(t - 0.014, t + 0.014, z, z + 0.012, 0.022, 0.042, m);
      K.put([wl.q(t - 0.012, z - 0.0005, 0.024), wl.q(t + 0.012, z - 0.0005, 0.024), wl.q(t + 0.012, z - 0.0005, 0.04), wl.q(t - 0.012, z - 0.0005, 0.04)], [0, 0, -1], bulb, true);
      if (night) lamp(ctx, cam, F, wl.q(t, z - 0.006, 0.034), col, 5, alpha * a);
    };
    // The outer side, the outer end, and the short return into the court where the hall stands back.
    // `t` on each runs left to right from outside, so x and y turn into it by the wall's own sign.
    const side = K.wall(ox, 0, 0.5), end = K.wall(0, oy, 0.5), court = K.wall(nave, 0, 0.5);
    const cornerS = -ox * outerY, cornerC = -nave * outerY, innerC = -nave * oy * FRONT;
    dress(side, -0.5, 0.5, cornerS < 0, cornerS > 0);
    dress(court, Math.min(cornerC, innerC), Math.max(cornerC, innerC), cornerC < innerC, cornerC > innerC);
    court.lay(Math.min(cornerC, innerC), Math.max(cornerC, innerC), BASE, COR0, BRICK);

    // 1) THE OUTER SIDE. The front ranges have four tall stair windows; the back ones have ICE.
    if (front) {
      for (const y of [-0.375, -0.125, 0.125, 0.375]) {
        const t = -ox * y, hole = [{ t0: t - 0.03, t1: t + 0.03, z: [[0.08, 0.34]] }];
        side.layRound(t - 0.125, t + 0.125, BASE, STR0, BRICK, [{ ...hole[0], z: [[0.08, STR0]] }]);
        side.layRound(t - 0.125, t + 0.125, STR0, COR0, BRICK, [{ ...hole[0], z: [[STR0, 0.34]] }]);
        side.glazed(t - 0.03, t + 0.03, 0.08, 0.34, { ...stair, glass: cold });
        for (const s of [-1, 1]) side.bar(Math.min(t + s * 0.039, t + s * 0.113), Math.max(t + s * 0.039, t + s * 0.113), STR0, STR1, 0, 0.005, LIME, 'tb');
      }
      for (const t of [-0.25, 0, 0.25]) pier(side, t, 0.024, BASE, COR0);
      for (const s of [-1, 1]) pier(side, s * 0.484, 0.032, BASE, COR0);
      for (const t of [-0.25, 0.25]) sconce(side, t, 0.31, '255,226,170', 0.4);
    } else {
      side.lay(-0.5, 0.5, BASE, COR0, BRICK);
      for (const s of [-1, 1]) side.bar(s * 0.482 - 0.018, s * 0.482 + 0.018, BASE, COR0, 0, 0.006, CONC, 'lr');
      for (const t of [-0.25, 0.25]) sconce(side, t, 0.362, '226,236,240', 0.4, IRON);
      // painted white straight onto the brick, read left to right from outside
      if (seeSide) wallText(ctx, cam, F, bakeSignText('ICE', '#e9eef0', 0, false, true, true, { font: 'block' }), [side.q(-0.42, 0.34, 0.002), side.q(0.42, 0.34, 0.002), side.q(0.42, 0.08, 0.002), side.q(-0.42, 0.08, 0.002)], alpha);
    }

    // 2) THE OUTER END. `ho` is the way to the hall along it.
    const ho = oy * nave;
    if (face === 'tickets') {
      // Four box office windows under steel shutters, half down, TICKETS on a navy band over them, and a
      // row of office windows above that.
      dress(end, -0.5, 0.5, true, true);
      for (const x of [-0.33, -0.11, 0.11, 0.33]) {
        const a = Math.max(x - 0.11, -0.5), b = Math.min(x + 0.11, 0.5);
        end.layRound(a, b, BASE, 0.19, BRICK, [{ t0: x - 0.05, t1: x + 0.05, z: [[0.07, 0.17]] }]);
        end.layRound(a, b, 0.28, COR0, BRICK, [{ t0: x - 0.05, t1: x + 0.05, z: [[0.3, 0.362]] }]);
        end.glazed(x - 0.05, x + 0.05, 0.07, 0.17, { depth: 0.012, glass: warm, cols: 4, rows: 1, bar: BRONZE, stone: LIME, w: 0.003, sill: false });
        end.slats(x - 0.05, x + 0.05, 0.126, 0.17, 7, STEELWORK, -0.008, 0.0012, true);
        end.rect(x - 0.05, x + 0.05, 0.1225, 0.126, BRONZE, -0.006, true);
        end.bar(x - 0.062, x + 0.062, 0.062, 0.07, 0, 0.024, GRANITE);                        // the counter
        end.glazed(x - 0.05, x + 0.05, 0.3, 0.362, { glass: warm, cols: 3, rows: 2, bar: BRONZE, stone: LIME, w: 0.0035, edge: 0.007 });
      }
      for (const s of [-1, 1]) end.lay(s < 0 ? -0.5 : 0.44, s < 0 ? -0.44 : 0.5, BASE, COR0, BRICK);
      for (const t of [-0.22, 0, 0.22]) { pier(end, t, 0.026, BASE, 0.19); pier(end, t, 0.026, 0.28, COR0); }
      pier(end, -ho * 0.47, 0.05, BASE, COR0);
      end.bar(-0.44, 0.44, 0.19, 0.28, 0, 0.012, LIME, 'lrtb');
      end.rect(-0.432, 0.432, 0.197, 0.273, NAVY, 0.013);
      for (const [p, q] of [[0.1985, 0.201], [0.269, 0.2715]]) end.rect(-0.43, 0.43, p, q, GILT, 0.0142);
      if (seeEnd) wallText(ctx, cam, F, bakeSignText('TICKETS', dn < 0.4 ? '#f3ead6' : '#fff3d8', 0, false, true, true, { font: 'deco' }), [end.q(-0.3, 0.267, 0.0145), end.q(0.3, 0.267, 0.0145), end.q(0.3, 0.203, 0.0145), end.q(-0.3, 0.203, 0.0145)], alpha);
      for (const t of [-0.22, 0.22]) sconce(end, t, 0.176, '255,226,170', 0.42);
    } else if (face === 'shields') {
      // A shield for every club in the league, in league order, two rows read left to right from the street,
      // each on its own plate in its own panel of brick, with its shadow down and to the right of it; and an
      // exit door at the hall end. A brass lamp over each pair lights them after dark.
      dress(end, -0.5, 0.5, true, true);
      const lvl = dn < 0.25 ? 1 : dn < 0.75 ? 0.92 : 0.86, per = Math.ceil(CPHL_CRESTS.length / 2), cols = Array.from({ length: per }, (_, i) => SHIELD.X0 + i * SHIELD.STEP);
      const W = SHIELD.W, H = W * SHIELD_PX[1] / SHIELD_PX[0], half = SHIELD.STEP / 2, a = cols[0] - half, b = cols[per - 1] + half, PROUD = 0.012;
      for (const c of cols) for (const [z0, z1] of [[BASE, STR0], [STR1, COR0]]) end.lay(c - half, c + half, z0, z1, BRICK);
      end.bar(a, b, STR0, STR1, 0, 0.005, LIME, 'tb');
      for (let i = 0; i <= per; i++) pier(end, a + i * SHIELD.STEP, 0.024, BASE, COR0);
      end.lay(-0.5, a, BASE, COR0, BRICK);
      end.layRound(b, 0.5, BASE, COR0, BRICK, [{ t0: 0.362, t1: 0.434, z: [[BASE, 0.145]] }]);
      CPHL_CRESTS.forEach((club, i) => {
        const t = cols[i % per] - W / 2, z = SHIELD.Z[Math.floor(i / per)] ?? SHIELD.Z[1], P = SHIELD_OUT.map(([u, v]) => [t + u * W, z + H * (1 - v)]);
        end.poly(P, GILT, PROUD - 0.0008);
        for (let k = 0; k < P.length; k++) {
          const [t0, z0] = P[k], [t1, z1] = P[(k + 1) % P.length], n = [z0 - z1, t1 - t0], r = end.q(1, 0), o = end.q(0, 0);   // the outline runs clockwise from outside, so out is to its left
          // (`bent`, though it's flat: its own normal keeps the chamfer off, which made saw teeth of the short edges)
          const e = [(r[0] - o[0]) * n[0], (r[1] - o[1]) * n[0], n[1]];
          K.bent([end.q(t0, z0, 0.002), end.q(t1, z1, 0.002), end.q(t1, z1, PROUD), end.q(t0, z0, PROUD)], e, GILT, [e, e, e, e]);
        }
        if (!seeEnd) return;
        const quad = (dt, dz, d) => [end.q(t + dt, z + H + dz, d), end.q(t + W + dt, z + H + dz, d), end.q(t + W + dt, z + dz, d), end.q(t + dt, z + dz, d)];
        wallText(ctx, cam, F, bakeWallArt('cphl_shield_shade'), quad(0.007, -0.008, 0.002), alpha, DETAIL_LIFT * 0.5);
        wallText(ctx, cam, F, bakeWallArt('cphl_shield', `${club.name}|${lvl}`), quad(0, 0, PROUD), alpha);
      });
      for (const c of cols) {
        end.bar(c - 0.003, c + 0.003, COR0 + 0.003, COR0 + 0.009, 0.014, 0.04, BRONZE);
        end.bar(c - 0.036, c + 0.036, COR0 - 0.004, COR0 + 0.008, 0.034, 0.046, GILT);
        K.put([end.q(c - 0.034, COR0 - 0.0045, 0.0355), end.q(c + 0.034, COR0 - 0.0045, 0.0355), end.q(c + 0.034, COR0 - 0.0045, 0.0445), end.q(c - 0.034, COR0 - 0.0045, 0.0445)], [0, 0, -1], bulb, true);
        if (night) lamp(ctx, cam, F, end.q(c, COR0 - 0.008, 0.042), '255,230,176', 6, alpha * 0.34);
      }
      // the exit door
      steps(end, 0.355, 0.441, GRANITE);
      end.reveal(0.362, 0.434, BASE, 0.145, 0.008, LIME_DK, 'lrt');
      for (const s of [0, 1]) { const p = 0.362 + s * 0.036; end.rect(p, p + 0.036, BASE, 0.145, BRONZE, -0.008, true); end.rect(p + 0.007, p + 0.029, BASE + 0.035, 0.137, warm, -0.0072, true); }
      end.rect(0.366, 0.43, BASE + 0.026, BASE + 0.029, GILT, -0.005, true);
      end.bar(0.353, 0.362, BASE, 0.145, 0, 0.004, LIME, 'l'); end.bar(0.434, 0.443, BASE, 0.145, 0, 0.004, LIME, 'r'); end.bar(0.348, 0.448, 0.145, 0.158, 0, 0.012, LIME);
    } else {
      dress(end, -0.5, 0.5, true, true);
      for (const s of [-1, 1]) end.bar(s * 0.482 - 0.018, s * 0.482 + 0.018, BASE, COR0, 0, 0.006, CONC, 'lr');
      end.bar(-0.464, 0.464, STR0 + 0.09, STR1 + 0.09, 0, 0.005, CONC, 'tb');
      if (face === 'plant') {
        // The ice plant's wall: three big louvres in steel frames and a steel door with a hazard diamond on it.
        end.layRound(-0.5, 0.5, BASE, COR0, BRICK, [{ t0: -0.42, t1: -0.35, z: [[BASE, 0.145]] }, ...[-0.2, 0.05, 0.3].map((t) => ({ t0: t - 0.1, t1: t + 0.1, z: [[0.12, 0.3]] }))]);
        for (const t of [-0.2, 0.05, 0.3]) {
          end.reveal(t - 0.1, t + 0.1, 0.12, 0.3, 0.01, IRON);
          end.rect(t - 0.1, t + 0.1, 0.12, 0.3, DARK, -0.01, true);
          end.slats(t - 0.1, t + 0.1, 0.122, 0.298, 11, STEELWORK, -0.008, 0.005, true);
          for (const p of [-0.0333, 0.0333]) end.rect(t + p - 0.002, t + p + 0.002, 0.12, 0.3, IRON, -0.002, true);
          for (const [p, q, r, u] of [[-0.106, -0.1, 0.114, 0.306], [0.1, 0.106, 0.114, 0.306], [-0.1, 0.1, 0.3, 0.306], [-0.1, 0.1, 0.114, 0.12]]) end.bar(t + p, t + q, r, u, 0, 0.005, IRON);
        }
        end.reveal(-0.42, -0.35, BASE, 0.145, 0.008, CONC, 'lrt');
        end.rect(-0.42, -0.35, BASE, 0.145, STEELWORK, -0.008, true);
        end.poly([[-0.4, 0.11], [-0.385, 0.125], [-0.37, 0.11], [-0.385, 0.095]], HAZARD, -0.0065, true);
        end.bar(-0.43, -0.34, 0.15, 0.156, 0, 0.024, CONC);
        steps(end, -0.428, -0.342, CONC);
        for (const t of [-0.385, 0.175]) sconce(end, t, 0.322, '226,236,240', 0.4, IRON);
      } else {
        // The players' door under a lamp, and a loading bay with its shutter down between concrete jambs.
        end.layRound(-0.5, 0.5, BASE, COR0, BRICK, [{ t0: -0.34, t1: -0.06, z: [[BASE, 0.17]] }, { t0: 0.18, t1: 0.28, z: [[BASE, 0.145]] }]);
        end.reveal(-0.34, -0.06, BASE, 0.17, 0.012, CONC, 'lrt');
        end.slats(-0.34, -0.06, BASE, 0.17, 12, STEELWORK, -0.012, 0.0014, true);
        for (const t of [-0.348, -0.052]) end.bar(t - 0.008, t + 0.008, 0, 0.182, 0, 0.012, CONC, 'lr');
        end.bar(-0.356, -0.044, 0.17, 0.184, 0, 0.03, CONC);
        for (const t of [-0.31, -0.09]) end.bar(t - 0.009, t + 0.009, 0.016, 0.044, 0.006, 0.02, DARK);   // the dock's rubber buffers
        for (const s of [0, 1]) { const p = 0.18 + s * 0.05; end.rect(p, p + 0.05, BASE, 0.145, { lit: 'pump', albedo: NAVY.albedo }, -0.008, true); end.rect(p + 0.012, p + 0.038, 0.1, 0.135, warm, -0.0072, true); end.rect(p + 0.006, p + 0.044, BASE + 0.03, BASE + 0.033, STEELWORK, -0.0055, true); }
        end.reveal(0.18, 0.28, BASE, 0.145, 0.008, CONC, 'lrt');
        end.bar(0.165, 0.295, 0.152, 0.16, 0, 0.034, CONC);
        steps(end, 0.17, 0.29, CONC);
        end.poly([[0.21, 0.1505], [0.25, 0.1505], [0.25, 0.152], [0.21, 0.152]], { fill: rgb(mixRgb([150, 146, 132], [255, 230, 180], dn)) }, 0.03);
        sconce(end, -0.2, 0.205, '255,226,176', 0.42, IRON);
        if (night) lamp(ctx, cam, F, end.q(0.23, 0.147, 0.03), '255,226,176', 5, alpha * 0.35);
      }
    }
    // The pylon at the court's corner on the front ranges: stone, stepped, taller than the parapet, with a
    // strip of frosted glass up it that lights after dark. The pair of them frame the way in.
    if (front) {
      const c = nave * 0.468, x0 = c - 0.03, x1 = c + 0.03, y0 = 0.45, y1 = 0.514;
      K.box(x0, x1 + (nave > 0 ? 0.006 : 0), y0, y1, 0, 0.052, GRANITE, 'nwe');
      K.box(x0 + 0.003, x1 + (nave > 0 ? 0.004 : -0.003), y0, y1 - 0.003, 0.052, 0.452, LIME, 'nswe');
      K.box(x0 + 0.009, x1 - 0.005, y0, y1 - 0.009, 0.452, 0.474, LIME, 'nswet');
      K.box(x0 + 0.017, x1 - 0.013, y0, y1 - 0.017, 0.474, 0.494, GILT, 'nswet');
      const fin = K.wall(0, 1, 0.511), glow = { fill: rgb(mixRgb([206, 200, 182], [255, 238, 200], dn)) };
      fin.bar(c - 0.0115, c + 0.0115, 0.1, 0.43, 0, 0.002, BRONZE, 'lrtb');
      fin.rect(c - 0.0085, c + 0.0085, 0.104, 0.426, glow, 0.0026);
      for (let k = 1; k < 9; k++) fin.rect(c - 0.0115, c + 0.0115, 0.1 + k * 0.0367 - 0.0015, 0.1 + k * 0.0367 + 0.0015, GILT, 0.0032);
      if (night) lamp(ctx, cam, F, [c, 0.518, 0.27], '255,236,196', 9, alpha * 0.22);
    }

    // 3) THE ROOF. The plant range carries the condensers, fans up, with their breath coming off them
    //    in cold weather and warm; the others a couple of vents.
    if (face === 'plant') {
      const fan = (f) => { const s = (0.45 + f.nl * 0.4) * dusk; return `rgb(${(52 * s) | 0},${(58 * s) | 0},${(64 * s) | 0})`; };
      fan.litAlbedo = [66, 72, 78]; fan.litFamily = 'struct';
      for (const y of [-0.26, 0, 0.26]) {
        span(ctx, cam, F, E, -0.14, 0.14, y - 0.09, y + 0.09, WING, WING + 0.06, 'ty_cold_unit', seed + 50, night, alpha, true);
        for (const x of [-0.07, 0.07]) { const [fx, fy] = F(x, y); drawFacetDrum(ctx, cam, fx, fy, WING + 0.06, WING + 0.07, 0.05, 0.05, 10, alpha, fan, 'rgb(30,34,38)', STEEL); }
      }
      const [sx2, sy2] = F(0, 0); drawSmoke(ctx, cam, sx2, sy2, WING + 0.09, '226,232,236', alpha * 0.4, now, seed + 9);
    } else {
      for (const [x, y] of [[0.18, 0.2], [-0.12, -0.22]]) span(ctx, cam, F, E, x - 0.05, x + 0.05, y - 0.05, y + 0.05, WING, WING + 0.035, STONE_DK, seed + 60, night, alpha, true);
    }
  },
};
