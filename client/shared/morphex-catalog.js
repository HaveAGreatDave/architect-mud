import { TAT_ART, TAT_ART_NAMES, tatArtCell } from './tattoo-art.js';
import { FRAMES } from './frame.js';
// What the MORPHEX sells: one list for the server (plugins/cosmetic-machine checks every value against it), the
// pod's menu (panels/room-morphex.js) and the figure (client/shared/player-figure.js). Pure data.

// Hair styles, as the `hair_style` column stores them. `cut` is the sculpted figure's style index (figure.js:
// 0 to 5 are the street's six, 6 and up are HAIR_CUTS there); `crop` is a style that ignores hair length.
export const HAIR_STYLES = {
  'buzz cut': { cut: 0, crop: true }, shaved: { cut: 0, crop: true }, fade: { cut: 0, crop: true },
  'slicked-back': { cut: 22, crop: true }, 'side part': { cut: 23, crop: true }, messy: { cut: 2 }, curly: { cut: 2 }, wavy: { cut: 2 }, spiky: { cut: 2, spikes: 1 },
  quiff: { cut: 4 }, skullet: { cut: 5, crop: true },
  bob: { cut: 6, crop: true }, ponytail: { cut: 7, crop: true }, bun: { cut: 8, crop: true }, mohawk: { cut: 9, crop: true },
  afro: { cut: 10, crop: true }, dreadlocks: { cut: 11, crop: true }, cornrows: { cut: 12, crop: true }, undercut: { cut: 13, crop: true },
  pompadour: { cut: 14, crop: true }, pixie: { cut: 15, crop: true }, braided: { cut: 16, crop: true }, 'top knot': { cut: 17, crop: true },
  mullet: { cut: 18, crop: true }, 'long and straight': { cut: 3, crop: true }, 'wolf cut': { cut: 19, crop: true }, 'buns': { cut: 20, crop: true },
  curtains: { cut: 21, crop: true }, 'comb-over': { cut: 24, crop: true }, 'liberty spikes': { cut: 25, crop: true }, shag: { cut: 26, crop: true },
  pigtails: { cut: 27, crop: true }, beehive: { cut: 28, crop: true }, 'man bun': { cut: 29, crop: true }, 'half up': { cut: 30, crop: true },
  'long waves': { cut: 31, crop: true }, 'flat top': { cut: 32, crop: true }, 'hockey hair': { cut: 33, crop: true },
};
export const HAIR_STYLE_NAMES = Object.keys(HAIR_STYLES);

// The face, kept in appearance_data.face. Each is a short list so it stays a menu, not a slider wall.
export const FACE = {
  // the sculpted heads (actor-head.js SCULPT_HEADS, by FACE_SHAPE_HEAD below): men's, then women's
  shape: { label: 'Face shape', values: ['standard', 'broad', 'lean', 'strong jaw', 'gaunt', 'boxer', 'boyish', 'craggy', 'soft', 'heart', 'oval', 'round', 'angular', 'elfin', 'square'] },
  // the eyes' shape, under the face shape: 'natural' is the one that face comes with (FACE_SHAPE_EYES)
  eyeshape: { label: 'Eye shape', values: ['natural', 'almond', 'round', 'hooded', 'narrow', 'upturned', 'downturned', 'wide'] },
  skin: { label: 'Skin tone', values: ['porcelain', 'fair', 'light', 'olive', 'tan', 'brown', 'deep brown', 'ebony', 'chrome grey', 'synth blue'] },
  brows: { label: 'Brows', values: ['thin', 'natural', 'heavy', 'severe'] },
  facial: { label: 'Facial hair', values: ['clean', 'stubble', 'shadow', 'moustache', 'goatee', 'vandyke', 'soulpatch', 'chinstrap', 'sideburns', 'trimmed', 'full', 'long', 'handlebar', 'mutton', 'friendly_mutton', 'horseshoe', 'anchor', 'chin_curtain', 'walrus', 'fumanchu', 'bushy', 'forked', 'braided'] },
  age: { label: 'Age lines', values: ['none', 'some', 'lived-in', 'old'] },
  wear: { label: 'Skin', values: ['clean', 'weathered', 'rough'] },
  // freckles, moles and makeup: a small picture laid over the face (client/game/js/panels/face-marks.js). A makeup
  // sets the lips too; left unchosen, the lips are as your face came.
  freckles: { label: 'Freckles', values: ['none', 'light', 'some', 'heavy'] },
  moles: { label: 'Moles', values: ['none', 'one', 'two', 'three'] },
  makeup: { label: 'Makeup', values: ['none', 'natural', 'smoky', 'bold', 'glam', 'goth'] },
};
// what the freckles' and the moles' names are as the figure's numbers (face-marks.js FRECKLES holds the first)
export const FRECKLE_AMOUNT = { none: 0, light: 0.35, some: 0.65, heavy: 1 }, MOLE_COUNT = { none: 0, one: 1, two: 2, three: 3 };
export const FACE_SHAPE_HEAD = { standard: 0, broad: 1, lean: 2, soft: 3, 'strong jaw': 4, heart: 5, oval: 6, round: 7, angular: 8, elfin: 9, square: 10, gaunt: 11, boxer: 12, boyish: 13, craggy: 14 };
// The face's fine sliders, kept in appearance_data.face as whole numbers from -5 to 5 (0, or missing, is the shape's
// own). Each pushes a head's numbers one way (actor-head.js tunedFace); `lo` and `hi` say which way.
export const FACE_TUNE = {
  jaw: { label: 'Jaw width', lo: 'narrow', hi: 'wide' },
  chin: { label: 'Chin', lo: 'small', hi: 'strong' },
  cheeks: { label: 'Cheekbones', lo: 'flat', hi: 'high' },
  hollows: { label: 'Cheek hollows', lo: 'full', hi: 'sunken' },
  nose: { label: 'Nose size', lo: 'small', hi: 'large' },
  bridge: { label: 'Nose bridge', lo: 'flat', hi: 'high' },
  nosewidth: { label: 'Nose width', lo: 'narrow', hi: 'broad' },
  lips: { label: 'Lips', lo: 'thin', hi: 'full' },
  browridge: { label: 'Brow ridge', lo: 'smooth', hi: 'heavy' },
  eyes: { label: 'Eye depth', lo: 'shallow', hi: 'deep-set' },
  eyesize: { label: 'Eye size', lo: 'small', hi: 'large' },
  eyeopen: { label: 'Eye opening', lo: 'narrow', hi: 'open' },
  eyetilt: { label: 'Eye tilt', lo: 'down', hi: 'up' },
  eyeset: { label: 'Eye spacing', lo: 'close', hi: 'wide' },
  // a face that isn't the same both sides: the jaw and chin set off to one side, the nose's line bent
  // (actor-head.js skullPoint). Left and right are the person's own.
  skew: { label: 'Jaw set', lo: 'to their right', hi: 'to their left' },
  bend: { label: 'Nose line', lo: 'to their right', hi: 'to their left' },
};
// An eye shape is a set of the eye sliders' settings, added under the player's own (actor-head.js tunedFace reads them).
export const EYE_SHAPES = {
  natural: {},
  almond: { eyeopen: -1, eyetilt: 2, eyesize: 1 },
  round: { eyeopen: 4, eyesize: 1 },
  hooded: { eyeopen: -3, eyetilt: -1, eyes: 1 },
  narrow: { eyeopen: -4, eyesize: 1 },
  upturned: { eyetilt: 4, eyeopen: -1 },
  downturned: { eyetilt: -4 },
  wide: { eyesize: 3, eyeopen: 2 },
};
// the eyes each face shape comes with while the eye shape is left 'natural'
export const FACE_SHAPE_EYES = {
  standard: 'natural', broad: 'natural', lean: 'narrow', 'strong jaw': 'natural', gaunt: 'hooded', boxer: 'narrow', boyish: 'wide', craggy: 'hooded',
  soft: 'almond', heart: 'almond', oval: 'almond', round: 'round', angular: 'upturned', elfin: 'wide', square: 'natural',
};
// A face slider that's paint, not the head's shape: kept beside the others in appearance_data.face, but it never goes
// in the `tune` string (that's the mesh's key). `mouth` is the figure's own `mouth` key, the width an NPC rolls.
export const FACE_PAINT = {
  mouth: { label: 'Mouth width', lo: 'narrow', hi: 'wide' },
};
// the middle of an NPC's mouth roll (gl/room-people.js lookOf: 0.88 to 1.10) and what a step of the slider adds
export const MOUTH_MID = 0.99, MOUTH_STEP = 0.022;
export const TUNE_MIN = -5, TUNE_MAX = 5;
// the figure's compact form of a face's slider settings: 'jaw:2,nose:-3', or '' when they're all at 0
// (the eye shape's settings added in, kept within the sliders' range)
export function faceTune(face = {}) {
  const pick = EYE_SHAPES[face.eyeshape] && face.eyeshape !== 'natural' ? face.eyeshape : FACE_SHAPE_EYES[face.shape];
  const E = EYE_SHAPES[pick] || {};
  return Object.keys(FACE_TUNE).map((k) => {
    const own = Math.round(Number(face[k]) || 0), ok = own >= TUNE_MIN && own <= TUNE_MAX ? own : 0;
    return [k, Math.max(TUNE_MIN, Math.min(TUNE_MAX, ok + (E[k] || 0)))];
  }).filter(([, v]) => v).map(([k, v]) => k + ':' + v).join(',');
}
export const SKIN_RGB = {
  porcelain: [242, 214, 200], fair: [232, 192, 168], light: [214, 168, 136], olive: [188, 146, 104], tan: [176, 124, 88],
  brown: [140, 92, 62], 'deep brown': [98, 62, 42], ebony: [62, 40, 30], 'chrome grey': [168, 172, 178], 'synth blue': [96, 140, 196],
};

// Tattoos, kept in appearance_data.tattoos as { place: design }, and one ink for all of them. A place's
// designs are the shader's own small marks (gl/figure-hd.js tatPaint), then the painted flash that fits there
// (client/shared/tattoo-art.js TAT_ART). `proc` is how many of the first are the shader's.
const PROC = {
  cheek: ['teardrop', 'tribal', 'barcode'], brow: ['cross', 'third eye', 'barcode'], neck: ['barcode', 'band', 'web'],
  leftarm: ['tribal', 'bands', 'circuit'], rightarm: ['tribal', 'bands', 'circuit'], hands: ['dots', 'bars'], chest: ['eagle', 'circuit', 'script'], back: [],
};
const LABEL = { cheek: 'Cheek', brow: 'Forehead', neck: 'Neck', leftarm: 'Left arm', rightarm: 'Right arm', hands: 'Knuckles', chest: 'Chest', back: 'Back' };
const ART_SPOT = { leftarm: 'arm', rightarm: 'arm', chest: 'chest', back: 'back', neck: 'neck' };
// a flash design shares a name with an old mark at chest ('eagle') and the arms ('tribal'): the flash is "<name> piece"
const artName = (place, n) => (PROC[place].includes(n) ? n + ' piece' : n);
export const TATTOO_PLACES = Object.fromEntries(Object.keys(PROC).map((p) => {
  const art = ART_SPOT[p] ? TAT_ART_NAMES.filter((n) => TAT_ART[n].includes(ART_SPOT[p])).map((n) => artName(p, n)) : [];
  return [p, { label: LABEL[p], designs: [...PROC[p], ...art], proc: PROC[p].length }];
}));
export const TATTOO_INKS = { black: [12, 12, 16], 'faded blue': [36, 52, 84], red: [150, 24, 30], 'neon uv': [180, 60, 255], 'neon green': [60, 255, 140] };
// The shader's design numbers: a place's design index plus one, three bits a place
export const TATTOO_ORDER = ['cheek', 'brow', 'neck', 'leftarm', 'rightarm', 'hands', 'chest', 'back'];
export function tattooCode(tats = {}) {
  let code = 0;
  TATTOO_ORDER.forEach((place, i) => {
    const d = PROC[place].indexOf(tats[place]);
    if (d >= 0) code |= (d + 1) << (i * 3);
  });
  return code;
}
// The flash: five bits a place, each the design's atlas cell from 1 (tattoo-art.js tatArtCell), in this order
export const TATTOO_ART_ORDER = ['leftarm', 'rightarm', 'chest', 'back', 'neck'];
export function tattooArt(tats = {}) {
  let code = 0;
  TATTOO_ART_ORDER.forEach((place, i) => {
    const v = tats[place];
    if (!v || PROC[place].includes(v)) return;
    const cell = tatArtCell(v.endsWith(' piece') && PROC[place].includes(v.slice(0, -6)) ? v.slice(0, -6) : v);
    if (cell > 0 && TATTOO_PLACES[place].designs.includes(v)) code |= cell << (i * 5);
  });
  return code;
}

// The mature layer's body sliders (docs/systems-mis.md), whole numbers from TUNE_MIN to TUNE_MAX kept in
// appearance_data under `key`, 0 or missing the figure's own. Only a player with MIS on sees or sets them;
// `sex` limits one to a body. The figure reads them through misTune.
export const MIS_TUNE = {
  nipple: { key: 'nipple_size', label: 'Nipples', lo: 'small', hi: 'large' },
  areola: { key: 'areola_size', label: 'Areolae', lo: 'small', hi: 'large' },
  labia: { key: 'labia_size', label: 'Labia', lo: 'small', hi: 'full', sex: 'female' },
};
// testicle_size as a scale on the figure's
export const TESTICLE_K = { small: 0.82, average: 1, large: 1.2, 'very large': 1.42 };
// the figure's compact form of the mature layer's body: 'n:2,a:-1,l:0,p:13,t:1.2', or '' with MIS off
export function misTune(app = {}, sex = 'male') {
  const out = [];
  for (const [k, T] of Object.entries(MIS_TUNE)) {
    if (T.sex && T.sex !== sex) continue;
    const v = Math.round(Number(app[T.key]) || 0);
    if (v >= TUNE_MIN && v <= TUNE_MAX && v) out.push(k[0] + ':' + v);
  }
  if (sex !== 'female') {
    const p = Number(app.penis_length_cm) || 13;
    if (p !== 13) out.push('p:' + Math.round(p * 10) / 10);
    const t = TESTICLE_K[app.testicle_size] || 1;
    if (t !== 1) out.push('t:' + t);
  }
  return out.join(',');
}
// misTune's string back into numbers: nipple and areola as size scales, labia too, penis length in cm, testicles a scale
export function misScales(s = '') {
  const o = { n: 0, a: 0, l: 0, p: 13, t: 1 };
  for (const kv of String(s || '').split(',')) { const [k, v] = kv.split(':'); if (k in o && Number.isFinite(+v)) o[k] = +v; }
  const k = (v) => 1 + 0.09 * v;
  // how far the nipple stands out, in metres, apart from its width: about 1 cm at the middle of the slider, 3 in
  // (7.5 cm) at its top and 3 mm at its bottom, on a log scale so each step looks like the same change (David 2026-12-02)
  const nippleLen = o.n >= 0 ? 0.01 * Math.pow(7.5, o.n / 5) : 0.01 * Math.pow(0.3, -o.n / 5);
  return { nipple: k(o.n), nippleLen, areola: k(o.a), labia: k(o.l), penis: Math.max(0.6, Math.min(38.1, o.p)) / 13, testicle: o.t };
}

// The body's sliders, for everybody (not the mature layer): whole numbers from TUNE_MIN to TUNE_MAX kept in
// appearance_data.shape, 0 or missing the build's own. `bust` is the ribcage, how big round the chest is; `boobs`
// is the breasts on it. The figure reads them through bodyShape: `boobs`, `butt` and `muscle` move its own
// bust, butt and def keys, and the rest go to it as the compact `shape` string (figure.js shapedBuild).
export const BODY_TUNE = {
  shoulders: { label: 'Shoulders', lo: 'narrow', hi: 'broad' },
  // one Bust slider, the breasts (the `boobs` key). The ribcage `bust` key isn't offered any more (David
  // 2026-12-02: two chest sliders read as a repeat); a stored value still reaches the figure through bodyShape.
  boobs: { label: 'Bust', lo: 'flat', hi: 'full' },
  waist: { label: 'Waist', lo: 'pinched', hi: 'thick' },
  belly: { label: 'Belly', lo: 'flat', hi: 'gut' },
  hips: { label: 'Hips', lo: 'narrow', hi: 'wide' },
  butt: { label: 'Butt', lo: 'flat', hi: 'big' },
  arms: { label: 'Arms', lo: 'thin', hi: 'thick' },
  thighs: { label: 'Thighs', lo: 'thin', hi: 'thick' },
  muscle: { label: 'Muscle tone', lo: 'soft', hi: 'cut' },
  // how much muscle, apart from how sharply it's drawn: left at 0 it follows the tone, as it did when there was one slider
  mass: { label: 'Muscle size', lo: 'slight', hi: 'big' },
  // the legs' and the torso's length (figure-proportion.js): the height stays what the height says
  legs: { label: 'Legs', lo: 'short', hi: 'long' },
  torso: { label: 'Torso', lo: 'short', hi: 'long' },
};
// The middle of everybody's leg and torso length and what a step of a slider adds: figure-proportion.js PROPORTION's
// `legs` and `torso` (scripts/shapes/variety.mjs holds the two together). The sliders reach a little past an NPC's roll.
export const LEG_MID = 1.1, LEG_STEP = 0.012, TORSO_MID = 0.97, TORSO_STEP = 0.008;
// The frame (client/shared/frame.js): a sort by name, kept in appearance_data.shape.frame, or none for the build as it
// is. The sorts are a woman's or a man's.
export const BODY_FRAMES = FRAMES;
export const framesFor = (sex) => BODY_FRAMES[sex === 'female' ? 'female' : 'male'];
// the shape string's letter for each slider that goes in it
export const BODY_SHAPE_CODE = { shoulders: 's', bust: 'c', waist: 'w', belly: 'b', hips: 'h', arms: 'a', thighs: 'l' };
const tuneOf = (v) => { const n = Math.round(Number(v) || 0); return n >= TUNE_MIN && n <= TUNE_MAX ? n : 0; };
// appearance_data.shape as the figure's keys: { shape: 's:2,w:-1' } plus bust, butt and muscle (0 to 1) when set
export function bodyShape(shape = {}, sex = 'male') {
  const out = {}, code = [];
  for (const [k, c] of Object.entries(BODY_SHAPE_CODE)) { const v = tuneOf(shape[k]); if (v) code.push(c + ':' + v); }
  if (code.length) out.shape = code.join(',');
  const r = (x) => Math.round(Math.max(0, Math.min(1, x)) * 10) / 10;
  const boobs = tuneOf(shape.boobs), butt = tuneOf(shape.butt), muscle = tuneOf(shape.muscle);
  // a woman's 0 is a middling bust; a man's is none, and only his + side gives him any
  if (boobs) out.bust = sex === 'female' ? r(0.5 + 0.1 * boobs) : boobs > 0 ? r(0.08 * boobs) : null;
  if (butt) out.butt = r((sex === 'female' ? 0.5 : 0.35) + 0.1 * butt);
  // muscle is tone and amount together: `muscle` is the figure's definition (its key's def), `mass` how much there is.
  // Untouched is the middle of both, said outright: left out, it was full tone on a man, so one step up made him softer.
  out.muscle = out.mass = r(0.5 + 0.1 * muscle);
  const mass = tuneOf(shape.mass);
  if (mass) out.mass = r(0.5 + 0.1 * mass);
  if (out.bust === null) delete out.bust;
  // the legs and the torso: untouched is the middle, said outright, so a step up is always longer than it was
  out.leg_length = Math.round((LEG_MID + LEG_STEP * tuneOf(shape.legs)) * 1000) / 1000;
  out.torso_length = Math.round((TORSO_MID + TORSO_STEP * tuneOf(shape.torso)) * 1000) / 1000;
  if (framesFor(sex).includes(shape.frame)) out.frame = shape.frame;
  return out;
}
// the shape string back into numbers, -5 to 5 a key
export function shapeScales(s = '') {
  const o = { s: 0, c: 0, w: 0, b: 0, h: 0, a: 0, l: 0 };
  for (const kv of String(s || '').split(',')) { const [k, v] = kv.split(':'); if (k in o && Number.isFinite(+v)) o[k] = +v; }
  return o;
}
