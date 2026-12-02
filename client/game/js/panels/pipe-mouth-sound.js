// THE PIPE'S MOUTH, HEARD (the Collapse, docs/proposals/the-inbetween.md "the pipe into the vat"). Walking up to the
// mouth of the tube you hear what's at the other end of it: a city, and people talking, muffled down the pipe. Two
// CC0 field recordings (client/shared/field-recordings.js `city_day`, `street_people`) on the ambient bus, low-passed
// hard far off and opening up as you come close, at the mouth itself. Picture-side only: nothing reaches the server.
//
// freelook-view.js calls `pipeMouthTick(pos, eye)` every frame a room is walked in GLASS, `pos` the mouth's [x, y, z]
// in world metres or null when the room has none. If the frames stop (the view closed), the loops stop with them.
import { fieldBed } from '../../../shared/field-recordings.js';

const CITY = 'pipe-mouth:city', TALK = 'pipe-mouth:talk';
const HEAR_M = 9;    // nothing past this
let on = false, lastTick = 0, watch = 0;

function start(at) {
  const A = window.AudioEngine;
  if (!A?.loopSound) return false;
  const city = fieldBed('city_day', -24, { filter: { type: 'lowpass', freq: 700, q: 0.9 } });
  const talk = fieldBed('street_people', -22, { filter: { type: 'bandpass', freq: 520, q: 0.8 } });
  if (!city || !talk) return false;
  const pose = {};   // unplaced: the room's ear and GLASS's world aren't one frame here, so it's level, not panned
  try {
    A.loopSound({ id: CITY, category: 'ambient', priority: 2, config: { gain: 1, layers: [city] } }, { whole: true, gain: 0, ...pose });
    A.loopSound({ id: TALK, category: 'ambient', priority: 2, config: { gain: 1, layers: [talk] } }, { whole: true, gain: 0, ...pose });
  } catch { return false; }
  return true;
}

function stop() {
  if (!on) return;
  on = false;
  const A = window.AudioEngine;
  try { A?.stopLoop(CITY); A?.stopLoop(TALK); } catch { /* gone */ }
  clearInterval(watch); watch = 0;
}

export function pipeMouthTick(pos, eye) {
  lastTick = performance.now();
  if (!pos || !eye) { stop(); return; }
  const d = Math.hypot(pos[0] - eye[0], pos[2] - eye[2]);
  if (d > HEAR_M) { stop(); return; }
  if (!on) {
    on = start(pos);
    if (!on) return;
    watch = setInterval(() => { if (performance.now() - lastTick > 1000) stop(); }, 500);
  }
  // Closer is louder, and the voices come through only near the mouth.
  const k = 1 - d / HEAR_M, near = Math.max(0, 1 - d / 3.5);
  const A = window.AudioEngine;
  try {
    A.setLoopGain(CITY, Math.min(1, k * k * 1.3), 0.25);
    A.setLoopGain(TALK, Math.min(1, near * near * 1.4 + k * 0.12), 0.25);
  } catch { /* no audio */ }
}
