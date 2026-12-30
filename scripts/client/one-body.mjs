// ONE BODY EACH, in a room walked in GLASS. A person in a room can be drawn by three lists of close-up bodies
// (oneworld-people.js lyingBodies, closeupBodies and roomBodies) and by the street's crowd body, which stands in till a
// close-up figure is up (roomPeopleRecords, less `figTok`). John Akerson was drawn twice at the penthouse's chessboard,
// one sat and one on his way there, because a chess player moved from one list to another while the crowd's kept him
// (2026-12-28). Somebody walked to their bed was in two of them as well.
//
// Here people walk about, sit down at a board, start a game, get up, go to bed and lie there, frame by frame, and at every
// frame each of them is drawn exactly once: with the close-up layer up and before it is, with the close-up figures on and
// off, and with the crowd's records as old as the page lets them get. The page and the street's worker have to say who's up
// by the same rule (gl/room-people.js drawnClose), which is held off their source.
//
//   node scripts/client/one-body.mjs
//
// No DOM, no GL.
import fs from 'node:fs';
import { roomLayout, roomYaw } from '../../client/shared/room-layout.js';
import { token } from '../../client/shared/person-token.js';
import { roomBodies, lyingBodies, closeupBodies, roomPeopleRecords, closeupAlso, ROOM_FIGURES } from '../../client/game/js/panels/oneworld-people.js';
import { drawnClose } from '../../client/game/js/panels/gl/room-people.js';

const fail = new Set(), read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const pieces = () => [
  { id: 'board', name: 'a chess table', arche: 'table', form: 'games', dims: [0.9, 0.9, 0.64], spot: { at: [0, 3], turn: 0 } },
  { id: 'c1', name: 'a chair', arche: 'seat', form: 'chair', dims: [0.55, 0.55, 0.9], spot: { at: [0.72, 3], turn: -90 } },
  { id: 'c2', name: 'a chair', arche: 'seat', form: 'chair', dims: [0.55, 0.55, 0.9], spot: { at: [-0.72, 3], turn: 90 } },
  { id: 'bed', name: 'a bed', arche: 'bed', form: 'bed', dims: [1.5, 2, 0.55], spot: { at: [2.6, 5.2], turn: 0 } },
];
const M = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const FPS = 20, STALE = [0, 0.25, 0.6];   // how old the crowd's records are when they're drawn, seconds
let frames = 0;
for (const figures of [1, 0]) {
  ROOM_FIGURES.on = figures; closeupAlso.clear();
  const L = roomLayout({ w: 8, d: 7, h: 2.8, face: 0 }, pieces()), room = { L, M, gx: 0, gy: 0 };
  const seatOf = (id) => L.seats.findIndex((s) => s.piece === id), A = seatOf('c1'), C = seatOf('c2'), D = L.seats.findIndex((s) => s.piece === 'bed' && s.lie);
  if (A < 0 || C < 0 || D < 0) { fail.add(`the test room has no ${A < 0 || C < 0 ? 'chairs' : 'bed'}`); break; }
  const john = { id: 'npc_a', name: 'A', npc: true, sex: 'male' }, eve = { id: 'npc_b', name: 'B', npc: true, sex: 'female' }, host = { id: 'npc_c', name: 'C', npc: true, sex: 'male', figure: { closeup: true } };
  const routes = new Map(), go = (id, path, t, ms) => routes.set(id, { path, len: path.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - path[i][0], p[1] - path[i][1]), 0), ms, t0: t * 1000 });
  // told where they are, second by second: a walk to the table, sat, a game on, up again, a walk to bed, lying down
  const told = (t) => [
    t < 1 ? { ...john, at: [2, 1], yaw: 0 } : t < 14 ? { ...john, posture: 'sitting', on: 'c1', seat: A } : t < 16 ? { ...john, at: [2, 1], yaw: 0 } : { ...john, posture: 'lying', on: 'bed', seat: D },
    t < 3 ? { ...eve, at: [-2, 1], yaw: 0 } : t < 20 ? { ...eve, posture: 'sitting', on: 'c2', seat: C } : { ...eve, at: [-2, 1], yaw: 0 },
    { ...host, at: [-3, 5], yaw: 0 },
  ];
  const kept = [];   // the crowd's records, as they were
  let sent = 0;
  for (let f = 0; f <= 26 * FPS; f++) {
    const t = f / FPS, now = t * 1000, people = told(t);
    if (sent < 1 && t >= 1) { go('npc_a', [[2, 1], [1.4, 2]], 1, 1300); sent = 1; }
    if (sent < 2 && t >= 16) { go('npc_a', [[2, 1], [2.4, 3.8]], 16, 2400); sent = 2; }
    if (t >= 8 && t < 14) { closeupAlso.add('npc_a'); closeupAlso.add('npc_b'); } else closeupAlso.clear();
    const lying = lyingBodies(L, people, null, null, now, routes), close = closeupBodies(L, people, null, null, now, routes);
    const crowd = ROOM_FIGURES.on ? roomBodies(L, people, null, null, now, routes, null) : [], all = [...lying, ...close, ...crowd];
    kept.push(roomPeopleRecords(room, people, null, null, now, routes));
    for (const lit of [true, false]) {
      const up = drawnClose(all, lit), tok = new Set(up.map((b) => token(b.id)));
      for (const old of STALE) {
        const recs = kept[Math.max(0, f - Math.round(old * FPS))].filter((q) => !tok.has(q.t));
        for (const p of people) {
          const n = up.filter((b) => b.id === p.id).length, m = recs.filter((q) => q.t === token(p.id)).length;
          frames++;
          if (n > 1 || (n && m) || m > 1) fail.add(`${p.name} is drawn ${n + m} times (${n} close up, ${m} in the crowd), figures ${figures ? 'on' : 'off'}, the close-up layer ${lit ? 'up' : 'not up yet'}`);
          // (an old record is only ever extra: whoever's in none of them this frame has to be in this frame's)
          if (!old && !n && !m) fail.add(`${p.name} isn't drawn at all at ${t.toFixed(1)} s, figures ${figures ? 'on' : 'off'}, the close-up layer ${lit ? 'up' : 'not up yet'}`);
        }
      }
    }
  }
}
ROOM_FIGURES.on = 1; closeupAlso.clear();
if (!/I\.figTok = new Set\(rp\.drawnClose\(bodies, lit\)/.test(read('client/game/js/panels/freelook-view.js'))) fail.add('freelook-view.js: figTok isn\'t everybody drawnClose has up');
if (!/of \w+\.drawnClose\(ready, lit\)\) if \(b\.id != null\) FIGTOK\.add\(/.test(read('client/game/js/panels/glass/foot-worker.js'))) fail.add('glass/foot-worker.js: FIGTOK isn\'t everybody drawnClose has up');

if (fail.size) { console.error(`one-body: ${fail.size} FAILED\n  ${[...fail].slice(0, 20).join('\n  ')}`); process.exit(1); }
console.log(`one-body: everybody drawn once in every frame (${frames} looked at)`);
