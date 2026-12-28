// GATE · THE COCKPIT'S ROOM, KEPT SLOT BY SLOT (windshield.js cabRoomPush, gl/solids.js roomOnly, gl/vehicle-ink.js).
//
// A room is 4,000 to 11,000 faces and a frame changes a few hundred, so only those are looked at, sent and inked. Wrong,
// it fails quietly: a needle that doesn't move, a wheel whose ink lines stay behind it. Until 2026-12-28 both the second
// of those and a full pass over the room every frame were there, and nothing said so. So this flies every seat with its
// instruments moving, sends the room to a GL that keeps its buffers, and checks:
//   1. The kept room is the room cabRoom 0 pushes, face for face, blanks aside: points, colour, material, texture.
//   2. What the GPU holds after sending only the changes is what it holds after sending everything.
//   3. The ink lines held are the ones a layer that had never seen the room would file.
//   4. It saves what it's for: most frames send a small share of the room, and a readout's digits changing doesn't send
//      it all again (a hover car's did, 16 ms, one frame in eight).
//
//   node scripts/shapes/cabin-room.mjs [seat,...]
import { loadWindshield, stubCanvas } from './dom-stub.mjs';
import { createSolidsLayer } from '../../client/game/js/panels/gl/solids.js';
import { createVehicleInkLayer } from '../../client/game/js/panels/gl/vehicle-ink.js';
import { SHELL_CLASS } from '../../client/shared/interior-shell.js';

let fails = 0;
const check = (ok, what) => { if (!ok) { fails++; console.error('✗ ' + what); } };

// A GL that keeps what is written to each buffer, and counts the floats.
function keepingGL() {
  const bufs = new Map(); let bound = null;
  const G = { drawingBufferWidth: 1600, drawingBufferHeight: 900, sent: 0, bufs,
    createBuffer: () => { const b = {}; bufs.set(b, new Float32Array(0)); return b; },
    bindBuffer: (t, b) => { if (t === G.ARRAY_BUFFER) bound = b; },
    bufferData: (t, d) => {
      if (t !== G.ARRAY_BUFFER || !bound) return;
      if (typeof d === 'number') bufs.set(bound, new Float32Array(d / 4)); else { bufs.set(bound, Float32Array.from(d)); G.sent += d.length; }
    },
    bufferSubData: (t, o, d, s = 0, n = d.length - s) => { if (t !== G.ARRAY_BUFFER || !bound) return; bufs.get(bound).set(d.subarray(s, s + n), o / 4); G.sent += n; },
    getProgramParameter: () => true, getShaderParameter: () => true, getAttribLocation: () => 0, getExtension: () => null, getParameter: () => 16 };
  return new Proxy(G, { get(t, k) {
    if (k in t || typeof k !== 'string') return t[k];
    if (/^[A-Z0-9_]+$/.test(k)) { let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) | 0; return (t[k] = h); }
    return (t[k] = /^create|^getUniformLocation$/.test(k) ? () => ({}) : () => null);
  } });
}
const biggest = (gl) => { let b = new Float32Array(0); for (const v of gl.bufs.values()) if (v.length > b.length) b = v; return b; };

// (the stub's world pass answers nothing, and the painter says so every frame)
const say = console.error; console.error = (...a) => { if (!/drew nothing/.test(String(a[0]))) say(...a); };
globalThis.__houseComic = 1;
const ws = await loadWindshield();
stubCanvas('__cr', 640, 360);
const clock = globalThis.performance;
globalThis.performance = { ...clock, now: () => 1e6 };
Object.assign(ws.RENDER_TUNE, { gl: 1, interior: 1, cockpit3d: 1, pixel: 16 });
const N = 21, map = Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => ({ kind: 'land', biome: 'parkland', flr: 0, surf: x === 10 || y === 10 ? 'road' : null })));

// A flight's frame: every dial, tape and readout moving, the controls worked, a lamp switched.
const viewOf = (cls, extra, i) => {
  const t = i / 12;
  return { cls, phase: 'cruise', worldBlend: 1, height: cls === 'truck' ? 0 : 0.5, eyeH: 0.12, hour: 21, weather: 'clear', speed: 0.3, map, mapCenter: { x: 100, y: 100 }, mapOffset: { x: 0.2, y: -0.3 },
    heading: 30 + t * 4, ownHdg: 30 + t * 4, powered: true, engineOn: true, altOn: true, panelLight: i % 8 < 4, dome: i > 9, gearAnim: 1, hull: 1, vne: 200,
    ias: 96 + t * 9, alt: 480 + t * 31, vsi: 300 * Math.sin(t), pitch: 3 * Math.sin(t), bank: 9 * Math.sin(t * 0.7), rpmFrac: 0.7 + 0.1 * Math.sin(t), throttle: 0.6 + 0.2 * Math.sin(t), fuel: 0.8 - t / 90, oilTemp: 0.5,
    stick: { x: 0.4 * Math.sin(t * 2), y: 0.3 * Math.cos(t) }, rudder: 0.3 * Math.sin(t), mph: 8 + t * 6, steer: 0.5 * Math.sin(t), gearLabel: String(1 + (i >> 3)), propPhase: t * 7, ...extra };
};
let ship = null;
const paint = (v, on) => {
  ws.RENDER_TUNE.cabRoom = on; ship = null;
  ws.installGLWorld((_c, _cam, o) => { ship = o.ship; return null; });
  try { ws.paintWindshield('__cr', v); } finally { ws.installGLWorld(null); }
  return ship;
};
const blank = (q) => q.mp.length === 4 && q.mp.every((p) => p[0] === 0 && p[1] === 0 && p[2] === 0);
// A face as one number, of everything the layers read off its record. (The glint hash, cab[13], is off the
// centre a face had when its record was made, so a posed one's depends on which frame that was: left out.)
const F64 = new Float64Array(1), I32 = new Int32Array(F64.buffer);
let H1 = 0, H2 = 0;
const eat = (x) => { F64[0] = x + 0; H1 = Math.imul(H1 ^ I32[0], 0x01000193) + I32[1] | 0; H2 = Math.imul(H2 ^ I32[1], 0x85ebca6b) + (I32[0] >>> 7) | 0; };
const digest = (q) => {
  H1 = 0x811c9dc5 | 0; H2 = q.mp.length;
  for (const p of q.mp) { eat(p[0]); eat(p[1]); eat(p[2]); }
  eat(q.rgb[0]); eat(q.rgb[1]); eat(q.rgb[2]); eat(q.a); eat(q.tex || 0); eat(q.film ? 1 : 0); eat(q.box ? 1 : 0);
  if (q.cab) for (let i = 0; i < q.cab.length; i++) if (i !== 13) eat(q.cab[i]);
  return H1 * 2097152 + (H2 >>> 11);
};
const linesOf = (L) => { const { n, data } = L.peek(), out = new Map(); for (let k = 0; k < n; k++) { let s = ''; for (let j = 0; j < 13; j++) s += Math.round(data[k * 64 + j] * 1e5) + ','; out.set(s, (out.get(s) || 0) + 1); } return { n, out }; };

const SEATS = Object.keys(SHELL_CLASS).filter((c) => c !== 'bridge').map((c) => [c, c, c === 'truck' ? { variant: 'hauler' } : {}]);
SEATS.push(['viper', 'heli', { armed: true }], ['truck 2076', 'truck', { variant: 'hauler~e2076' }], ['drake 2076', 'drake', { variant: '2076' }], ['mule 2076', 'prop', { variant: '2076' }]);
const only = process.argv[2] ? process.argv[2].split(',') : null;
const HOVER = new Set(['merlin', 'hornet', 'wolverine', 'regent']);
const FRAMES = 11, SETTLE = 4;
let rooms = 0;
for (const [name, cls, extra] of SEATS) {
  if (only && !only.includes(name)) continue;
  // the room as it was pushed before, one paint a frame, its faces copied out
  const old = [];
  for (let i = 0; i < FRAMES; i++) { const s = paint(viewOf(cls, extra, i), 0); old.push((s || []).filter((q) => q.interior).map(digest)); }
  if (!old[0].length) continue;   // a seat with no room of its own
  rooms++;
  const glA = keepingGL(), glB = keepingGL(), glI = keepingGL();
  const A = createSolidsLayer(glA, { cabin: true }), B = createSolidsLayer(glB, { cabin: true }), I = createVehicleInkLayer(glI, { cabin: true });
  let part = 0, all = 0, badRoom = '', badGPU = '', badInk = '', wholes = 0;
  for (let i = 0; i < FRAMES; i++) {
    const s = paint(viewOf(cls, extra, i), 1), R = s && s.room;
    if (!R) { badRoom = badRoom || `frame ${i}: no kept room`; break; }
    const list = R.recs, mine = list.filter((q) => !blank(q)).map(digest);
    if (!badRoom) {
      if (mine.length !== old[i].length) badRoom = `frame ${i}: ${mine.length} faces, ${old[i].length} before`;
      else { const k = mine.findIndex((q, j) => q !== old[i][j]); if (k >= 0) badRoom = `frame ${i}: face ${k} of ${mine.length} isn't the one cabRoom 0 pushes`; }
    }
    if (R.n !== list.length || s.slice(R.at, R.at + R.n).some((q, j) => q !== list[j])) badRoom = badRoom || `frame ${i}: the ship's list and the room disagree`;
    // only the changes, against everything (the same records with no word of what changed)
    glA.sent = 0; glB.sent = 0;
    A.upload(list, s.interiorModel, s.interiorLight, s.interiorAtt);
    B.upload(Array.from(list), s.interiorModel, s.interiorLight, s.interiorAtt);
    const a = biggest(glA), b = biggest(glB), floats = Math.min(a.length, b.length);
    if (!badGPU) for (let k = 0; k < floats; k++) if (!Object.is(a[k], b[k]) && a[k] !== b[k]) { badGPU = `frame ${i}: float ${k} of the room on the GPU is ${a[k]}, and ${b[k]} sent whole`; break; }
    I.upload(list, s.interiorModel, null, s.interiorAtt);
    if (i >= SETTLE) { part += glA.sent; all += floats; if (glA.sent > floats * 0.9) wholes++; }
    if (!badInk && (i === SETTLE || i === FRAMES - 1)) {
      const F = createVehicleInkLayer(keepingGL(), { cabin: true });
      F.upload(Array.from(list), s.interiorModel, null, s.interiorAtt);
      const H = linesOf(I), W = linesOf(F);
      let wrong = 0;
      for (const [k, c] of H.out) wrong += Math.max(0, c - (W.out.get(k) || 0));
      // (a corner a turning part carries over a rounding step of 0.1 mm can part two lines a fresh filing joins)
      if (wrong > Math.max(4, H.n * 0.002)) badInk = `frame ${i}: ${wrong} of the ${H.n} ink lines held aren't where a fresh filing puts them`;
      const G = biggest(glI), D = I.peek().data;
      for (let k = 0; k < H.n * 64; k++) if (G[k] !== D[k]) { badInk = badInk || `frame ${i}: ink float ${k} was never sent`; break; }
    }
  }
  check(!badRoom, `${name}: ${badRoom}`);
  check(!badGPU, `${name}: ${badGPU}`);
  check(!badInk, `${name}: ${badInk}`);
  check(part < all * 0.6, `${name}: a frame of flying sends ${(100 * part / all).toFixed(0)}% of the room`);
  if (HOVER.has(cls)) check(wholes === 0, `${name}: ${wholes} of ${FRAMES - SETTLE} frames sent the whole room (a readout's digits moved it along)`);
  if (process.env.V) console.log(name.padEnd(12), 'faces', old[0].length, 'sent', (100 * part / all).toFixed(1) + '%', 'whole sends', wholes);
}
globalThis.performance = clock;
delete globalThis.__houseComic;
check(rooms >= (only ? 1 : 18), `only ${rooms} seats had a room`);
if (fails) { console.error(`cabin-room: ${fails} failed`); process.exit(1); }
process.exit(0);
