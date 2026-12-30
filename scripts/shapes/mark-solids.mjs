// THE SOUTH GATE, THE INSPECTION PLAZA AND A NO-FLY BLOCK STAND IN THE SCENE, NOT IN FRONT OF IT.
//
//   node scripts/shapes/mark-solids.mjs
//
// Close up all three were painted on the 2-D canvas, which goes on after the whole 3-D picture, so they stood in
// front of people and trucks, and the gate showed through the roof of the tube it's in. glass/south-gate.js and
// glass/weigh-station.js make them solid pieces. This checks the pieces, that the way through each is clear, and
// that a frame with them near you queues nothing for the canvas.
import { loadWindshield, stubCanvas } from './dom-stub.mjs';
import { southGate, GATE_H, GATE_PO } from '../../client/game/js/panels/glass/south-gate.js';
import { weighPiece, archField, plazaFrame, PLZ_BEAM_Z, PLZ_ARCH_Z } from '../../client/game/js/panels/glass/weigh-station.js';

let bad = 0, n = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.error('✗ ' + m); } };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mid = (p) => [0, 1, 2].map((i) => p.reduce((s, q) => s + q[i], 0) / p.length);
const FOOT = 0.38, LANE = 0.2, LORRY = 0.25, WALL = 0.9;   // half a carriageway, and a lorry's height, in tiles

// A piece's faces: real corners, a true normal square to the face, and all of it standing on the ground.
const sound = (at, faces) => {
  ok(faces.length > 0 && faces.every((f) => f.p.length >= 3 && f.p.flat().every(Number.isFinite) && Math.abs(Math.hypot(...f.n) - 1) < 1e-6), `${at}: a face has bad corners or no unit normal`);
  ok(faces.every((f) => { const c = cross(sub(f.p[1], f.p[0]), sub(f.p[f.p.length - 1], f.p[0])), l = Math.hypot(...c); return l < 1e-12 || Math.abs(dot(c, f.n)) / l > 0.9; }), `${at}: a face's normal isn't square to it`);
  ok(faces.every((f) => ['paint', 'metal', 'stone', 'lit'].includes(f.mat) && f.rgb.every((c) => c >= 0 && c <= 255)), `${at}: a face has no material or no colour`);
  ok(faces.every((f) => f.p.every((q) => q[2] >= -1e-9)) && faces.some((f) => f.p.some((q) => Math.abs(q[2]) < 1e-9)), `${at}: it doesn't stand on the ground`);
};
// Anything solid over the lane and lower than `z`: what a rig driving through would go through. A face's box is tested.
const inLane = (faces, U, z, from = 0.02) => faces.filter((f) => { const u = f.p.map((q) => dot(q, U)), h = f.p.map((q) => q[2]); return Math.min(...u) < LANE && Math.max(...u) > -LANE && Math.min(...h) < z && Math.max(...h) > from; });

for (const ew of [true, false]) for (const down of [false, true]) {
  const g = southGate(ew, FOOT, down, WALL), at = `gate ${ew ? 'east-west' : 'north-south'}${down ? ' in lockdown' : ''}`, U = ew ? [1, 0, 0] : [0, 1, 0];
  sound(at, g.faces);
  const shut = inLane(g.faces, U, GATE_H * 0.34).length;
  ok(down ? shut > 0 : shut === 0, down ? `${at}: the blast doors aren't across the road` : `${at}: ${shut} solid faces stand in the road`);
  const field = g.fields.find((f) => f.hot === null), roots = g.fields.filter((f) => f !== field);
  ok(field && (down ? field.z0 === 0 : field.z0 > LORRY) && field.z1 > field.z0, `${at}: the field across the road is ${down ? 'open at the bottom' : 'too low for a lorry'}`);
  ok(roots.length === 2 && roots.every((f) => Math.abs(Math.abs(dot(f.b, U)) - 0.5) < 1e-9 && f.z0 === 0 && f.z1 === WALL && Math.abs(dot(f.a, U)) > GATE_PO), `${at}: the wall doesn't reach the pylons`);
  ok(g.lit.every((l) => l.q.length === 4 && l.q.flat().every(Number.isFinite)) && g.glows.every((l) => l.at.every(Number.isFinite)) && g.lamps.length >= 4, `${at}: a light has no place`);
  // it comes out the same from both roads
  const V = ew ? [0, 1, 0] : [1, 0, 0], both = (l) => l.filter((q) => dot(mid(q.q), V) > 0).length === l.filter((q) => dot(mid(q.q), V) < 0).length;
  ok(both(g.lit), `${at}: it's lit on one side only`);
}
for (const deg of [0, 37, 90, 270]) for (const open of [0, 1]) {
  const F = plazaFrame(deg), U = [...F.U, 0], V = [...F.V, 0], th = deg * Math.PI / 180;
  ok(Math.abs(dot(V, [Math.sin(th), -Math.cos(th), 0]) - 1) < 1e-9, `plaza at ${deg}: it isn't laid along its road`);
  for (const k of ['signal', 'lead', 'deck', 'arch']) {
    const b = weighPiece({ k, open, deg, u: 0.4 }, FOOT), at = `${k} at ${deg}${open ? ', open' : ', shut'}`;
    if (k === 'lead' && !open) { ok(b.faces.length === 0, `${at}: a stud on a shut ramp`); continue; }
    sound(at, b.faces);
    ok(inLane(b.faces, U, LORRY).length === 0, `${at}: something solid stands in the road`);
    if (k === 'signal') {
      ok(b.faces.every((f) => f.p.every((q) => q[2] <= PLZ_BEAM_Z + 0.05)), `${at}: it's taller than its beam`);
      for (const [side, s] of [['front', 1], ['back', -1]]) {
        const q = b.art[side];
        // the front is what somebody going the plaza's way sees, so it faces back down the road at them
        ok(dot(mid(q), V) * s < 0, `${at}: the ${side} faces the wrong way`);
        ok(dot(cross(sub(q[1], q[0]), sub(q[3], q[0])), V) * s < 0, `${at}: the ${side}'s words are mirrored`);
        ok(b.chev.every((c) => (s > 0 ? c.slice(0, 2) : c.slice(2)).every((v) => dot(mid(v), V) * s < dot(mid(q), V) * s)), `${at}: the ${side}'s arrows are behind the board`);
      }
      ok(b.chev.every((c) => c.every((v) => dot(mid(v), U) > 0)), `${at}: the arrows aren't on the ramp's side`);
    }
    if (k === 'arch') ok(archField(b, 0.02, b.z).every((q) => Math.abs(dot(q, U)) <= FOOT * 1.62 && q[2] <= PLZ_ARCH_Z), `${at}: the scan is wider than the arch`);
  }
}

// ── A FRAME WITH EACH IN IT, NEAR YOU ────────────────────────────────────────
const ws = await loadWindshield(), T = ws.RENDER_TUNE, R = 8, N = R * 2 + 1;
const road = { kind: 'land', biome: 'scrub', road: 1, rd: 'ns', flr: 0 };
const CELLS = {
  gate: { mark: 'gate', cur: 'ew' }, lockdown: { mark: 'gate', cur: 'ew', cld: 1 }, nofly: { kind: 'nofly' },
  ...Object.fromEntries(['signal', 'lead', 'deck', 'arch'].map((k) => [k, { mark: 'plaza', plz: { k, open: 1, deg: 0, u: 0.4, name: 'TEST' } }])),
};
const paint = (name, gpu, hour) => {
  const id = `__ms${name}${gpu}${hour}`; stubCanvas(id, 640, 360);
  const map = Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => (x === R && y === R - 1 ? { ...road, ...CELLS[name] } : x === R ? road : { kind: 'land', biome: 'scrub', flr: 0 })));
  const view = { cls: 'truck', phase: 'ground', height: 0, worldBlend: 1, variant: 'rigid', map, heading: 0, hour, weather: 'clear', speed: 0, resFloor: 1, eyeH: 0.12, mapCenter: { x: 100, y: 100 } };
  let bay = 0, lights = 0, pictures = 0;
  ws.installGLWorld((cells, cam, opts) => { bay = (opts.bay || []).length; lights = (opts.curtain || []).length + (opts.sprites || []).length; pictures = (opts.decals || []).length; return { canvas: stubCanvas(id + 'gl', 640, 360) }; });
  const was = T.marksGPU, px = T.pixel; T.marksGPU = gpu; T.pixel = 16;
  try {
    ws.paintWindshield(id, view);
    globalThis.window.__emitWhoStart();
    ws.paintWindshield(id, view);
    // whoever queued work for the canvas from the marks' own part of the frame
    return { canvas: globalThis.window.__emitWho().filter((r) => /Marked|SouthGate|PlazaPart|draw3DBox|Searchlights/.test(r)), bay, lights, pictures };
  } finally { T.marksGPU = was; T.pixel = px; }
};
for (const hour of [12, 23]) for (const name of Object.keys(CELLS)) {
  const old = paint(name, 0, hour), now = paint(name, 1, hour), at = `${name} at ${hour}:00`;
  ok(old.canvas.length > 0, `${at}: the old way queued nothing for the canvas, so the check below proves nothing (fix the scene)`);
  ok(now.canvas.length === 0, `${at}: it's still painted over the finished picture (${now.canvas.join(', ')})`);
  ok(now.bay > old.bay, `${at}: nothing solid reached the GPU`);
  ok(name === 'nofly' && hour === 12 ? true : now.lights > 0, `${at}: none of its lights reached the GPU`);
  if (name === 'signal') ok(now.pictures > 0, `${at}: the board has no words on it`);
}

if (bad) { console.error(`\nmark-solids: ${bad} of ${n} checks failed`); process.exit(1); }
console.log(`mark-solids: ${n} checks passed`);
