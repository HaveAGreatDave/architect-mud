// THE CHERRY PIT'S FLOOR, FITTED (docs/proposals/cherry-pit-interior.md "The cherry"). Writes the
// floor's stages and booths into content/furniture from the few numbers below: where the knot and the
// two cherries stand and how big they are, and where the leaf hangs off the left stem. Each stem runs
// from the knot to its cherry, each cherry turns its front to the street door and leaves its stools
// open where its stem comes in, and the leaf points away from its stem toward the south wall.
//
// Run it after changing any of these numbers, never by moving one piece's spot by hand: the stems and
// the leaf are worked out from the rest. It writes only the pieces it owns (flags.look and flags.spot,
// and the name and description when it makes a file); everything else on the floor is left alone.
//
//   node scripts/content/cherry-fit.mjs           write the files
//   node scripts/content/cherry-fit.mjs --check   say what would change, write nothing, exit 1 if anything would

import fs from 'node:fs';
import path from 'node:path';
import { canonicalJson } from './lib.mjs';

const ZONE = 'zone_mq_cherry_floor';
const DIR = path.resolve('content/furniture');
// Room frame (flags.room on the zone): u across, -6.5 the north wall to 6.5 the south; v from the stage end
// (0, the backstage wall at 1.4) to the street door (14). "Left" and "right" are as you look in from the door.
const H = 1.0;   // every stage's top, metres off the floor
const KNOT = { at: [0, 2.3], r: 0.8 };
const CHERRY = {
  left: { at: [2.55, 6.1], r: 1.35, stools: 10, glow: '#ff2448' },
  right: { at: [-2.5, 6.3], r: 1.4, stools: 10, glow: '#ff2448' },
};
const STEM = { w: 0.8, overlap: 0.15, bend: { left: 0.75, right: -0.65 }, glow: '#46ff7a' };
// the leaf: off the left stem `from` metres out of the knot, pointing `dir` (u, v), `long` by `wide`
const LEAF = { from: 1.35, dir: [0.951, -0.309], long: 3.0, wide: 1.4, glow: '#5cff7e' };
const DOOR = [0, 14];
// the steps: one flight at the leaf's point, its foot in the aisle along the south wall, `run` long and `w` wide,
// its top tread `into` metres in from the point, where the leaf is as wide as the flight. The stages are one
// platform, so from the leaf you're on them all. (Two flights beside the knot were boxed in by the backstage wall,
// the leaf and the right cherry, so nobody could reach them.)
const STEPS = { run: 1.0, w: 0.7, into: 0.3, glow: '#ffb040' };
// the pod booths: where each stands and what it looks at
const BOOTHS = [
  { id: 'furn_cherry_booth_1', at: [5.35, 12.3], look: [1.5, 7.0] },
  { id: 'furn_cherry_booth_2', at: [-4.0, 3.25], look: [-2.5, 6.3] },
  { id: 'furn_cherry_booth_3', at: [5.4, 9.6], look: [1.5, 7.0] },
  { id: 'furn_cherry_booth_4', at: [2.3, 12.9], look: [2.3, 6.0] },
];

const r2 = (x) => Math.round(x * 100) / 100;
const deg = (x) => (x * 180) / Math.PI;
// the turn (room-layout.js facing) that faces [du, dv]
const turnTo = ([du, dv]) => r2(deg(Math.atan2(du, -dv)));
const unit = ([a, b]) => { const l = Math.hypot(a, b) || 1; return [a / l, b / l]; };

const pieces = {};
// the knot, its front to the room
pieces.furn_cherry_knot = { look: { arche: 'surface', form: 'knot', dims: [KNOT.r * 2, KNOT.r * 2, H], glow: '#ffb040' }, spot: { at: KNOT.at, turn: 180 } };
for (const side of ['left', 'right']) {
  const c = CHERRY[side], d = [c.at[0] - KNOT.at[0], c.at[1] - KNOT.at[1]], L = Math.hypot(...d), f = unit(d);
  // the stem: from inside the knot's edge to inside the cherry's
  const len = L - KNOT.r - c.r + 2 * STEM.overlap, s0 = KNOT.r - STEM.overlap + len / 2;
  pieces[`furn_cherry_stem_${side}`] = { look: { arche: 'surface', form: 'catwalk', dims: [STEM.w, r2(len), H], bend: STEM.bend[side], glow: STEM.glow },
    spot: { at: [r2(KNOT.at[0] + f[0] * s0), r2(KNOT.at[1] + f[1] * s0)], turn: turnTo(f) } };
  // the cherry, its front to the door; its stools open where the stem comes in, which is the way to the knot
  const front = unit([DOOR[0] - c.at[0], DOOR[1] - c.at[1]]), turn = turnTo(front), x = [-front[1], front[0]];
  const back = [-f[0], -f[1]], gap = r2(deg(Math.atan2(back[0] * x[0] + back[1] * x[1], back[0] * front[0] + back[1] * front[1])));
  pieces[`furn_cherry_${side}`] = { look: { arche: 'surface', form: 'roundstage', dims: [c.r * 2, c.r * 2, H], stools: c.stools, gap, glow: c.glow }, spot: { at: c.at, turn } };
}
// the leaf: its stalk on the left stem's outer edge, its point toward the south wall (`tip: 'left'`, so its front faces
// the room as the point runs to its left)
{
  const c = CHERRY.left, f = unit([c.at[0] - KNOT.at[0], c.at[1] - KNOT.at[1]]), side = [f[1], -f[0]];   // the stem's south side
  const on = [KNOT.at[0] + f[0] * LEAF.from + side[0] * STEM.w / 2, KNOT.at[1] + f[1] * LEAF.from + side[1] * STEM.w / 2];
  const a = unit(LEAF.dir), mid = [on[0] + a[0] * (LEAF.long / 2 - 0.12), on[1] + a[1] * (LEAF.long / 2 - 0.12)];
  pieces.furn_cherry_leaf = { look: { arche: 'surface', form: 'leafstage', dims: [LEAF.long, LEAF.wide, H], tip: 'left', poles: 2, glow: LEAF.glow },
    spot: { at: [r2(mid[0]), r2(mid[1])], turn: turnTo([-a[1], a[0]]) } };
  const o = LEAF.long - 0.12 - STEPS.into + STEPS.run / 2;
  pieces.furn_cherry_steps_left = { look: { arche: 'surface', form: 'stagesteps', dims: [STEPS.w, STEPS.run, H], glow: STEPS.glow },
    spot: { at: [r2(on[0] + a[0] * o), r2(on[1] + a[1] * o)], turn: turnTo(a) } };
}
for (const b of BOOTHS) pieces[b.id] = { look: { arche: 'bench', form: 'podbooth', dims: [2.7, 2.1, 1.25], glow: '#ffa63a' }, spot: { at: b.at, turn: turnTo([b.look[0] - b.at[0], b.look[1] - b.at[1]]) } };

// what a new file says, when this makes one
const NEW = {
  furn_cherry_knot: { name: 'the knot', interactions: ['look'], description: "A round dais in dark bronze where the two catwalks start, bound with rings of amber light like the end of a stem. Behind it the dancers come out through a curtain of black beads in a doorway of light." },
  furn_cherry_left: { name: 'the left cherry', interactions: ['sit'], description: "A round stage of glossy red acrylic lit from inside, with a chrome lip to rest your drink on and a pole up the middle. Ten stools round the rail. Whoever's up here has the stage to herself." },
  furn_cherry_right: { name: 'the right cherry', interactions: ['sit'], description: "The other cherry, a little bigger and a little lower down the room. Red acrylic lit from inside, a chrome rail, a pole, and ten stools round it for the people who came to sit close." },
  furn_cherry_stem_left: { name: 'the left stem', interactions: ['look'], description: "A catwalk of smoked green glass bowing down from the knot to the left cherry, lit along its edges and down its middle. The dancers walk it out to their stage and back." },
  furn_cherry_stem_right: { name: 'the right stem', interactions: ['look'], description: "A catwalk of smoked green glass running from the knot down to the right cherry, its edges lit green and a line of lamps down its middle." },
  furn_cherry_leaf: { name: 'the leaf', interactions: ['look'], description: "A stage cut like a leaf off the left stem, green glass with its midrib and veins lit. Two poles on it, so two dancers share it, working the same crowd from either end." },
  furn_cherry_steps_left: { name: 'stage steps', interactions: ['look'], description: "Four bronze treads up to the point of the leaf, each nosing lit amber, with a chrome rail either side. The way up onto the stages, for the dancers and anyone the bouncers haven't noticed yet." },
  furn_cherry_booth_3: { name: 'booth', interactions: ['sit'], description: "A curved booth, a shell of black gloss round a small round table, buttoned oxblood leather inside and a line of pink light round its top. You can see both cherries from it and nobody can see much of you." },
  furn_cherry_booth_4: { name: 'booth', interactions: ['sit'], description: "A curved booth by the door, black gloss outside, buttoned oxblood inside, a little round table with a lit edge. It faces the stages, so you can watch without being watched." },
};

const check = process.argv.includes('--check');
let changed = 0;
for (const [id, want] of Object.entries(pieces)) {
  const file = path.join(DIR, `${id}.json`);
  const had = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const neu = NEW[id], before = had ? canonicalJson(had) : '';
  if (!had && !neu) throw new Error(`${id}: no file and nothing to make one from`);
  const row = had ? structuredClone(had) : { description: neu.description, flags: { interactions: neu.interactions }, hp: null, hp_max: null, id, light_type: null, lumen_output: null, name: neu.name, object_type: 'fixture', power_draw_kw: null, price: 0, zone_id: ZONE };
  row.flags = { ...row.flags, look: want.look, spot: want.spot };
  const out = canonicalJson(row);
  if (out === before) continue;
  changed++;
  console.log(`${had ? 'update' : 'create'} ${id}: ${JSON.stringify(want.spot)} ${JSON.stringify(want.look.dims)}`);
  if (!check) fs.writeFileSync(file, out);
}
console.log(changed ? `${changed} piece${changed === 1 ? '' : 's'} ${check ? 'would change' : 'written'}` : 'the floor is fitted');
if (check && changed) process.exitCode = 1;
