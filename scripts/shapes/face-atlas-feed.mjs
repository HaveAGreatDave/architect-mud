// GATE · THE FACE ATLAS FEED (client/game/js/panels/gl/face-atlas.js).
//
// The street, the park and the rink each poll a feed for their face atlas, and the comic look swaps
// the plain atlas for the inked one. What has to hold: each renderer gets the atlas for the look
// that's on, once; a look flipped while an image loads never leaves the wrong one up; a feed made
// after an atlas landed has it at once, from the shared image; and the paths are the four FACE_ATLAS names.
//
// A fake Image stands in, so nothing loads. No DOM, no GL, no files written.

import { createFaceAtlasFeed, faceAtlasPath, preloadFaceAtlases } from '../../client/game/js/panels/gl/face-atlas.js';
import { FACE_ATLAS } from '../../client/game/js/panels/actor-faces.js';

let fails = 0;
const check = (ok, what) => { if (!ok) { fails++; console.error('✗ ' + what); } };

// Decoded images are shared per Image constructor, so each block makes its own class to start empty.
const made = [];
const fakeImage = () => class FakeImage {
  constructor() { this.complete = false; this.naturalWidth = 0; made.push(this); }
  set src(v) { this._src = v; }
  get src() { return this._src; }
  load() { this.complete = true; this.naturalWidth = 2048; this.onload?.(); }
};
const isInk = (img) => /actor-faces-ink/.test(img.src);
const look = (on) => { if (on) globalThis.__houseComic = 1; else delete globalThis.__houseComic; };

check(faceAtlasPath(false, false) === FACE_ATLAS.src && faceAtlasPath(true, false) === FACE_ATLAS.half
  && faceAtlasPath(false, true) === FACE_ATLAS.ink && faceAtlasPath(true, true) === FACE_ATLAS.inkHalf, 'faceAtlasPath names the four atlases');

// off: the plain atlas, handed over once, and onReady told
{
  look(false); made.length = 0;
  let readies = 0;
  const f = createFaceAtlasFeed({ Img: fakeImage(), onReady: () => readies++ });
  check(f.poll() === null && made.length === 1 && !isInk(made[0]), 'off: starts loading the plain atlas');
  check(f.poll() === null && made.length === 1, 'off: one load, not one a poll');
  made[0].load();
  check(readies === 1, 'onReady is called when the wanted atlas loads');
  const img = f.poll();
  check(img === made[0] && f.ink === false, 'off: hands over the plain atlas');
  check(f.poll() === null, 'off: hands it over once');

  // on: the inked one replaces it
  look(true);
  check(f.poll() === null && made.length === 2 && isInk(made[1]), 'on: starts loading the inked atlas');
  made[1].load();
  check(f.poll() === made[1] && f.ink === true, 'on: hands over the inked atlas');

  // back off: the plain one again, from the shared image, with no second load
  look(false);
  check(f.poll() === made[0] && f.ink === false && made.length === 2, 'off again: the plain atlas comes back without a reload');
  look(true);
  check(f.poll() === made[1] && f.ink === true && made.length === 2, 'on again: the inked atlas comes back without a reload');
}

// a flip before the first atlas ever lands: the stale load is ignored
{
  look(false); made.length = 0;
  const f = createFaceAtlasFeed({ Img: fakeImage() });
  f.poll(); look(true); f.poll();
  check(made.length === 2 && isInk(made[1]), 'a flip mid-load starts the other atlas');
  made[0].load();
  check(f.poll() === null, 'the superseded plain load is ignored');
  made[1].load();
  check(f.poll() === made[1] && f.ink === true, 'the inked atlas arrives');
}

// a second feed made after the atlas landed has it on its first poll, with no second load
{
  look(false); made.length = 0;
  const Img = fakeImage();
  createFaceAtlasFeed({ Img }).poll(); made[0].load();
  const g = createFaceAtlasFeed({ Img });
  check(g.poll() === made[0] && made.length === 1, 'a later feed shares the loaded image');
}

// the half atlas, and no Image at all
{
  look(true); made.length = 0;
  createFaceAtlasFeed({ half: true, Img: fakeImage() }).poll();
  check(made[0].src.endsWith(FACE_ATLAS.inkHalf), 'half: the half-size inked atlas');
  check(createFaceAtlasFeed({ Img: undefined }).poll() === null, 'no Image: the stand-in stays');
}

// what a page fetches before anybody is on screen: only what this browser will draw, behind everything else
{
  const got = () => made.map((i) => i.src.split('/').pop() + (i.fetchPriority === 'low' ? '' : ' (not low)')).join(', ');
  const name = (p) => p.split('/').pop();
  look(true); made.length = 0; preloadFaceAtlases(fakeImage(), false);
  check(got() === name(FACE_ATLAS.ink), 'preload, comic look: the inked atlas alone, got ' + got());
  look(false); made.length = 0; preloadFaceAtlases(fakeImage(), false);
  check(got() === [FACE_ATLAS.ink, FACE_ATLAS.src].map(name).join(', '), 'preload, look off: the inked and the plain, got ' + got());
  look(true); made.length = 0; const Img = fakeImage(); preloadFaceAtlases(Img, true);
  check(got() === name(FACE_ATLAS.inkHalf), 'preload, a phone: the half-size inked atlas alone, got ' + got());
  createFaceAtlasFeed({ half: true, Img }).poll();
  check(made.length === 1, 'a feed uses the preloaded atlas');
}

look(false);
if (fails) { console.error(`face-atlas-feed: ${fails} failed`); process.exit(1); }
