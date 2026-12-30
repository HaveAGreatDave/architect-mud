// HARD LANDING: what the script (data/scripts/hard_landing.bsm) can't say about its own film. Who everybody is to look
// at, the poses keyed by hand, and the numbers the news shows. scripts/content/build-film.mjs reads it with the script.
import { pdRgb } from '../../../client/shared/pd-colours.js';

const NAVY = [30, 34, 48], BLACK = [22, 22, 26], CHAR = [48, 50, 58], WHITE = [232, 230, 222];

export const id = 'bc_hard_landing', reelId = 'seq_hard_landing', name = 'HARD LANDING';
export const description = 'An off-duty sergeant goes to the Solenne to sign her divorce papers and finds five thieves with a manifesto they have not read. A KSAB picture in 3-D, with a siege, a banner and thirty hams.';
export const tags = ['action', 'film', 'ksab'];
// shots to leave as the script calls them, whatever's in the way
export const keep = ['mags_jumps', 'len_shoots'];

// keys as docs/flags-keys.md gives them for `figure`
const plain = { bottoms: false, hat: false, scarf: false, fabric_top: 'plain', fabric_legs: 'plain' };
const cast = {
  mags: { skin: [214, 164, 132], hair: [92, 44, 26], hair_style: 7, facial: 0, iris: [84, 120, 96], top: [226, 222, 210], legs: [58, 60, 70], cut: 'rolled', fabric_top: 'plain', bottoms: false, boots: 'bare', gear: false, hat: false, scarf: false, muscle: 0.55, height: 1.7, age: 0.5, freckles: 0.5, makeup: 'none' },
  daniel: { skin: [112, 74, 52], hair: [26, 22, 22], hair_style: 2, top: [70, 84, 112], legs: [44, 50, 66], shoes: [44, 30, 24], cut: 'suit', tie: [150, 52, 48], shirt: WHITE, gear: false, hat: false, scarf: false, height: 1.8, age: 0.5, glasses: [40, 34, 30], boots: 'dress' },
  ferrers: { skin: [226, 186, 158], hair: [150, 148, 146], hair_style: 22, facial: 0, top: [58, 56, 62], legs: [48, 46, 52], shoes: [20, 18, 18], cut: 'suit', tie: [110, 26, 40], shirt: [214, 210, 204], gear: false, hat: false, scarf: false, height: 1.86, age: 0.6, weight: 0.2, boots: 'dress', iris: [110, 140, 160] },
  kosta: { skin: [222, 178, 146], hair: [208, 176, 104], hair_style: 31, facial: 2, beard: 0.5, top: BLACK, legs: [34, 34, 40], shoes: [18, 18, 18], cut: 'jacket', fabric_top: 'leather', gear: { belt: true, strap: true, gloves: true }, hat: false, scarf: false, height: 1.93, muscle: 0.9, mass: 0.8, age: 0.35 },
  gant: { skin: [222, 180, 150], hair: [196, 158, 88], hair_style: 9, facial: 3, beard: 0.7, top: [44, 48, 40], legs: [38, 40, 36], shoes: [26, 22, 18], cut: 'vest', fabric_top: 'canvas', gear: { belt: true, pouch: true }, hat: false, scarf: false, height: 1.95, muscle: 0.8, mass: 0.9, age: 0.4, boots: 'steeltoe' },
  roth: { skin: [186, 132, 100], hair: [24, 20, 24], hair_style: 6, top: [86, 90, 98], legs: BLACK, shoes: [18, 16, 18], cut: 'longsleeve', bottoms: false, gear: { gloves: true }, hat: false, scarf: false, height: 1.74, muscle: 0.6, age: 0.35, makeup: 'smoky' },
  tully: { skin: [232, 190, 166], hair: [168, 82, 40], hair_style: 24, facial: 4, beard: 0.6, top: [92, 84, 60], legs: [70, 66, 54], shoes: [40, 32, 26], cut: 'coverall', gear: { belt: true, pouch: true, gloves: true }, hat: false, scarf: false, height: 1.68, weight: 0.75, age: 0.7, glasses: [30, 30, 32] },
  len: { skin: [228, 186, 160], hair: [120, 108, 98], hair_style: 34, facial: 1, beard: 0.3, top: pdRgb('black'), legs: pdRgb('black'), shoes: BLACK, cut: 'uniform', tie: pdRgb('trim'), gear: { belt: true }, hat: false, scarf: false, height: 1.72, weight: 0.7, age: 0.75, boots: 'dress' },
  stokes: { skin: [206, 150, 124], hair: [190, 186, 180], hair_style: 32, facial: 1, beard: 0.2, top: pdRgb('black'), legs: pdRgb('black'), shoes: BLACK, cut: 'coat', shirt: WHITE, trim: pdRgb('trim'), gear: false, hat: false, scarf: false, height: 1.84, weight: 0.65, age: 0.8, boots: 'dress' },
  officer: { skin: [92, 60, 44], hair: [20, 18, 18], hair_style: 12, top: pdRgb('black'), legs: pdRgb('black'), shoes: BLACK, cut: 'stabvest', gear: { belt: true, strap: true, pouch: true, pads: true }, hat: false, scarf: false, height: 1.76, muscle: 0.6, age: 0.25 },
  piers: { skin: [236, 198, 172], hair: [110, 72, 40], hair_style: 23, facial: 0, top: [120, 96, 130], legs: [68, 56, 78], shoes: [70, 40, 26], cut: 'sportcoat', trim: [210, 188, 120], tie: [200, 150, 60], shirt: WHITE, gear: false, hat: false, scarf: false, height: 1.79, age: 0.3, boots: 'dress' },
  naismith: { skin: [236, 192, 170], hair: [226, 224, 220], hair_style: 34, facial: 2, beard: 0.4, top: [36, 40, 52], legs: [36, 40, 52], shoes: BLACK, cut: 'suit', tie: [170, 140, 60], shirt: WHITE, gear: false, hat: false, scarf: false, height: 1.7, weight: 0.95, age: 0.95, boots: 'dress' },
  prudence: { skin: [240, 204, 184], hair: [188, 184, 178], hair_style: 8, top: [96, 128, 112], legs: [70, 74, 84], shoes: [60, 44, 40], cut: 'sweater', bottoms: 'pencil', gear: false, hat: false, scarf: false, height: 1.6, weight: 0.6, age: 0.85, glasses: [120, 40, 50] },
  martin: { skin: [144, 100, 72], hair: [32, 26, 24], hair_style: 10, facial: 0, top: [176, 146, 92], legs: [70, 60, 52], shoes: [60, 42, 30], cut: 'sweater', gear: false, hat: false, scarf: false, height: 1.75, weight: 0.45, age: 0.3 },
  wes: { skin: [196, 142, 108], hair: [40, 30, 26], hair_style: 14, facial: 0, top: [122, 34, 44], legs: BLACK, shoes: BLACK, cut: 'suit', tie: BLACK, shirt: WHITE, gear: false, hat: false, scarf: false, height: 1.77, age: 0.15, boots: 'dress' },
  candace: { skin: [150, 98, 70], hair: [38, 24, 22], hair_style: 31, top: [196, 58, 48], legs: NAVY, shoes: BLACK, cut: 'coat', bottoms: false, gear: false, hat: false, scarf: false, height: 1.72, age: 0.35, makeup: 'bold' },
  avery: { skin: [224, 178, 146], hair: [64, 44, 32], hair_style: 23, facial: 0, top: [38, 48, 84], legs: [38, 48, 84], shoes: BLACK, cut: 'suit', tie: [196, 58, 48], shirt: WHITE, gear: false, hat: false, scarf: false, height: 1.8, age: 0.45, boots: 'dress' },
  brick: { skin: [220, 160, 124], hair: [54, 38, 30], hair_style: 14, facial: 0, top: CHAR, legs: CHAR, shoes: BLACK, cut: 'suit', tie: [190, 36, 36], shirt: WHITE, gear: false, hat: false, scarf: false, height: 1.86, muscle: 0.7, age: 0.55, boots: 'dress' },
};

// Nobody's clothes are left to the dice: a rolled pair of shorts under a suit is a different film.
export const looks = Object.fromEntries(Object.entries(cast).map(([r, l]) => [r, { ...plain, ...l }]));

// What the news shows (a graphic's `list`, `cols` or `field` names one of these).
export const data = {
  show: 'KSAB Five at Nine',
  claims: ['W', 'W', 'L', 'W', 'L', 'L', 'L', 'L', 'L', 'L'],
  plan: { w: 100, h: 60, lines: ['M4 4H96V56H4Z', 'M4 30H40', 'M60 30H96', 'M40 4V22', 'M60 4V22', 'M44 38H56V56H44Z', 'M44 38L56 56', 'M56 38L44 56'] },
  where: [{ x: 50, y: 47, colour: 'left', big: 1 }, { x: 22, y: 16, colour: 'right' }, { x: 78, y: 16, colour: 'right' }, { x: 70, y: 44, colour: 'right' }],
  shares: [{ x: 0, y: 6 }, { x: 0.2, y: 5 }, { x: 0.32, y: -4 }, { x: 0.45, y: -9 }, { x: 0.6, y: -6 }, { x: 0.75, y: 3 }, { x: 0.9, y: 8 }, { x: 1, y: 9 }],
  hours: ['9 PM', '10 PM', '11 PM'],
  heroes: [{ name: 'Mags Renwick', note: 'Off duty' }, { name: 'Len Purdy', note: 'Off the desk' }, { name: 'The ham', note: 'Unharmed' }],
  floors: [{ label: 'Lobby', left: 1, right: 0 }, { label: '30', left: 0, right: 1 }, { label: '31', left: 0, right: 1 }, { label: 'Vault', left: 0, right: 1 }, { label: 'Roof', left: 0, right: 1 }, { label: 'Street', left: 0, right: 1 }],
};

// Poses keyed by hand (`beat.pose`, as the Studio's pose editor writes them): beat id, role, keys over the beat.
const hold = (bones) => ({ keys: [{ t: 0, bones: {} }, { t: 0.14, bones }, { t: 0.9, bones }, { t: 1, bones }] });
export const poses = {
  // both hands over her mouth
  under_desk: { mags: hold({ uarmL: [-98, -69, -31], farmL: [-46, -6, 0], uarmR: [-100, 72, 34], farmR: [-50, 6, 0] }) },
  // sitting on the stairs, bent over her feet
  feet: { mags: hold({ spine: [16, 0, 0], chest: [12, 0, 0], head: [14, 0, 0] }) },
  // the number he's written down
  len_quiet: { len: hold({ head: [24, 0, 0], neck: [10, 0, 0] }) },
  // reaching down for him with one arm
  hanging: { mags: hold({ uarmR: [-86, 0, -6], farmR: [-10, 0, 0], spine: [18, 0, 0], chest: [10, 0, 0] }) },
  happy_new_year: {},
};
