// The roofs of the two car parks (Airport Parking Plaza, Marrow Street Parking) as decks you walk, each with a
// display that sells nothing and does all the service (docs/reference/depot-shell.md). Until 2026-12-27 both were text,
// so `hangar` up there opened the old maintenance pane.
//
//   node scripts/content/carpark-roofs.mjs [--write]
//
// The deck is fitted to the model, never the model to the deck: it's as wide as the roof plate, and 18 cm over it so
// that the model's own landing circle is under it (that's painted 14 cm over the plate, in the middle). The display is
// the garage's terminal too: PARK BELOW and BRING HER UP are on it (plugins/flight/hangars.js garageRow).
//
// ⚠ THE AIRCRAFT STANDS WHERE THE MODEL PAINTED THE CIRCLE. Both are open pads: you land on the circle in the middle of
// the roof and you're on foot beside her (docs/proposals/solenne-roof.md). Until 2026-12-29 the passenger lift came up
// there (carpark-carousel.mjs stood it on the plate's middle), so there was nowhere to stand her. The model has a glass
// lift tower in its back corner, so the lift is in that now. Every room off a lift is placed by its car, so this fits
// the lobby and the carousel too: the lobby runs back to the tower, and each room's lift door is along its back wall.
// She goes down through the roof (`from: 'below'`, docs/proposals/pad-lifts.md), since the garage is under it. Run this
// again after the model or either tile moves.
import fs from 'node:fs';
import path from 'node:path';
import { buildingScale, tileSeed } from '../../client/shared/skyline-scale.js';
import { shapeFor, shapeVal } from '../../client/shared/building-shapes.js';
import { TILE_M } from '../../client/shared/world-scale.js';

const C = path.resolve(process.cwd(), 'content'), WRITE = process.argv.includes('--write');
const file = (dir, id) => path.join(C, dir, `${id}.json`);
const read = (dir, id) => JSON.parse(fs.readFileSync(file(dir, id), 'utf8'));
const r2 = (n) => Math.round(n * 100) / 100;
const BLUE = '#28c4e4', LAMP = '#78e6ff';

const PARKS = [
  { P: 'apark', name: 'Airport Parking Plaza', x: 924, y: 904, street: 'east' },
  { P: 'sdeck', name: 'Marrow Street Parking', x: 913, y: 908, street: 'south' },
];
// The lift's car as a room, its wall and the gap a doorway leaves between two rooms (client/shared/building-graph.js),
// how far the lobby's street wall stands off the building's (the doorway's depth), and how far inside the model's faces
// the car is kept, metres
const CAR = 2.2, WALL = 0.14, GAP = 0.28, PROUD = 0.07, INSIDE = 0.16;
// the glass round a pad's opening while it moves, and the least floor left between that and the back wall
const GUARD = 0.3, CLEAR = 0.1;

for (const { P, name, x, y, street } of PARKS) {
  // the roof plate: the highest slab as wide as the building (its parapet is thin walls, too small for the baked shape)
  const { fh, h } = buildingScale(5, tileSeed(x, y)), m = (p) => shapeVal(p, fh, h) * TILE_M;
  const boxes = shapeFor(name, 'vtol_park').map((b) => ({ half: m(b.hx), z0: m(b.z0), z1: m(b.z1) }));
  const wide = Math.max(...boxes.map((b) => b.half)), plate = boxes.filter((b) => b.half > wide * 0.7).sort((a, b) => b.z1 - a.z1)[0];
  const w = r2(Math.floor((plate.half * 2 - 0.4) * 10) / 10);
  // the building's faces, and the car's middle from the middle of the roof, back and to the left as you face the lift
  const face = Math.max(...boxes.filter((b) => b.z0 < 0.01).map((b) => b.half)), off = r2(-(face - INSIDE - CAR / 2));
  const tower = shapeFor(name, 'vtol_park').map((b) => ({ u: -Math.abs(m(b.cx)), half: m(b.hx) })).find((b) => b.u < -face / 2);
  if (!tower || Math.abs(off - tower.u) > tower.half) throw new Error(`${name}: the lift isn't in the model's own tower`);
  // the front wall to the car's doors, and to the middle of the roof, which is where she stands
  const front = face + PROUD, d = r2(front - off - CAR / 2 - GAP), at = [0, r2(front)];
  // the opening: as big as the floor behind it leaves room for, and no bigger than the Solenne's
  const R = Math.min(3.1, d - at[1] - GUARD - CLEAR), len = r2(Math.floor((R - 0.2) * 20) / 10), wid = Math.min(5.2, len), r = r2(len / 2 + 0.2);

  const lobby = read('zones', `zone_${P}_lobby`), car = read('zones', `zone_${P}_l2`);
  Object.assign(lobby.flags.room, { w: r2(Math.floor((face * 2 - 0.1) * 10) / 10), d, doors: { [street]: 0, in: -off } });
  car.flags.room.doors = { in: -off };

  const pad = read('zones', `zone_${P}_pad`);
  pad.flags.room = {
    balcony: false, d, decor: { downlights: false, pad: { at, hex: '#f0f4f8', lamp: LAMP, line: BLUE, r }, rug: false },
    doors: { in: -off }, face: car.flags.room.face, finish: 'fine', floor_m: r2(plate.z1 + 0.18), ground: 'rubber', h: 3,
    // the display in the front corner, straight ahead as you step off the lift, with its glass toward the lift and the pad
    kiosk: { at: [r2(off + 0.3), r2(at[1] - r)], face: 'back', fly: true, kept: 'On the pad', label: 'PARKING' },
    open: true, parapet: 1,
    // the lift house, which the model's own tower is cut away for while you're up here
    rises: [{ a: r2(Math.max(-w / 2, off - CAR / 2 - WALL)), b: r2(off + CAR / 2 + WALL), porch: 1.1, wall: 'back' }],
    slab: 0.3, stand: { at, face: 'front', from: 'below', kind: 'aircraft', len, wid }, studio: false,
    tone: { accent: BLUE, trim: '#c8ccd0', wall: '#8e959c' }, w, windowless: true,
  };

  console.log(`${name}: the roof is ${r2(plate.z1)} m up, the deck ${w} x ${d} m, the circle ${r2(r * 2)} m across at ${at}, the lift ${off} m along the back wall`);
  if (WRITE) for (const z of [lobby, car, pad]) fs.writeFileSync(file('zones', z.id), JSON.stringify(z, null, 2) + '\n');
}
if (!WRITE) console.log('(nothing written: --write)');
