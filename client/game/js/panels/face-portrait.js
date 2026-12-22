// PORTRAIT FACES: A PERSON'S OWN FACE FROM A PICTURE, LAID OVER THE CLOSE-UP HEAD.
//
// Most close-up faces are painted by gl/figure-hd.js from a handful of numbers (brow weight, mouth width, the facial
// hair's shapes). A portrait is for somebody who has to look like one real face: a traced picture of them (an SVG
// from an image tracer, its layers named Head, Neck, Beard, Mouth, Eyes, Eyebrows) is fitted to the head's own
// landmarks by scripts/shapes/portrait.mjs and baked into a colour texture of the head seen from the front.
// gl/figure-hd.js lays it over the face, the front of the scalp, the ears, the neck and any beard locks where they
// face forward, and its own paint carries on round the sides and back.
//
// The texture is a front projection of PORTRAIT's box in the head's bind space (metres, Y up, +X the figure's left,
// which is the picture's right), row 0 at the top as a PNG reads: upload it flipped. Straight alpha: 0 off the head,
// and 0 inside each eye's opening, where the real eye and lids show through.
//
// A settled look names one with flags.figure.portrait (its file name under PORTRAIT.dir, without .png). Nothing
// else changes: the person's skin, hair and eye colours, facial hair and head shape are still the look's, so set
// them to match the picture, and the procedural paint and the portrait meet without a seam.
import { FACE } from './actor-head.js';

export const PORTRAIT = {
  // the box, in metres in bind space: a little wider than the head, crown to the base of the neck
  x0: -0.11, x1: 0.11, y0: 1.445, y1: 1.775,
  // the texture's size: 0.21 mm a texel, about what a 0.9 px hair stroke in a traced picture is on the head
  w: 1024, h: 1536,
  dir: 'assets/portraits/',
  // where the sources are, for the bake (never read by the client)
  src: 'tools/modelshop/face-art/portraits/',
};

// What the bake lines a picture up with, in bind space: the crown, the brows, the eyes' centres (iris X either
// side), the nostrils, the mouth's line and the chin. The shader draws the iris at FACE.irisX, so the picture's
// pupils are put exactly there, and its eye openings are cut out over the head's own.
export const PORTRAIT_MARKS = { crown: FACE.top, brow: FACE.browY, eye: FACE.eyeY, nose: 1.59, mouth: FACE.mouthY, chin: FACE.chin, irisX: FACE.irisX };

export const portraitOk = (name) => typeof name === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(name);
export const portraitPath = (name) => PORTRAIT.dir + name + '.png';
