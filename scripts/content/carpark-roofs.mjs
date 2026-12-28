// The roofs of the two car parks (Airport Parking Plaza, Marrow Street Parking) as decks you walk, each with a
// display that sells nothing and does all the service (docs/reference/depot-shell.md). Until 2026-12-27 both were text,
// so `hangar` up there opened the old maintenance pane.
//
//   node scripts/content/carpark-roofs.mjs [--write]
//
// The deck is fitted to the model, never the model to the deck: it's as wide as the roof plate, and 18 cm over it so
// that the half of the model's own landing circle it covers is under it (that's painted 14 cm over the plate, in the
// middle, where the lift stands). The car stands on the plate's middle (carpark-carousel.mjs), so the walked deck is the
// half of the roof between the car and the street, over the carousel. The display is the garage's terminal too: PARK
// BELOW and BRING HER UP are on it (plugins/flight/hangars.js garageRow). Run this again after the model or either
// tile moves.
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
  { P: 'apark', name: 'Airport Parking Plaza', x: 924, y: 904 },
  { P: 'sdeck', name: 'Marrow Street Parking', x: 913, y: 908 },
];

for (const { P, name, x, y } of PARKS) {
  // the roof plate: the flat box under the parapet, which is the tallest box wider than half the building
  const { fh, h } = buildingScale(5, tileSeed(x, y)), m = (p) => shapeVal(p, fh, h) * TILE_M;
  const boxes = shapeFor(name, 'vtol_park').map((b) => ({ half: m(b.hx), z0: m(b.z0), z1: m(b.z1) }));
  const wide = Math.max(...boxes.map((b) => b.half)), parapet = boxes.filter((b) => b.half > wide * 0.7).sort((a, b) => b.z1 - a.z1)[0];
  const lobby = read('zones', `zone_${P}_lobby`).flags.room, car = read('zones', `zone_${P}_l2`).flags.room;
  const w = r2(Math.floor((parapet.half * 2 - 0.2) * 10) / 10), d = lobby.d, r = r2(Math.min(2.4, d / 2 - 0.4)), at = [r2(w / 2 - r - 0.9), r2(d / 2)];

  const pad = read('zones', `zone_${P}_pad`);
  pad.flags.room = {
    balcony: false, d, decor: { downlights: false, pad: { at, hex: '#f0f4f8', lamp: LAMP, line: BLUE, r }, rug: false },
    doors: { in: 0 }, face: car.face, finish: 'fine', floor_m: r2(parapet.z0 + 0.18), ground: 'rubber', h: 3,
    kiosk: { at: [-2.6, r2(d / 2)], face: 'back', fly: true, kept: 'On the pad', label: 'PARKING' },
    open: true, parapet: 1, slab: 0.3, studio: false,
    tone: { accent: BLUE, trim: '#c8ccd0', wall: '#8e959c' }, w, windowless: true,
  };

  console.log(`${name}: the roof is ${r2(parapet.z0)} m up, the deck ${w} x ${d} m, the circle ${r2(r * 2)} m across at ${at}`);
  if (WRITE) fs.writeFileSync(file('zones', pad.id), JSON.stringify(pad, null, 2) + '\n');
}
if (!WRITE) console.log('(nothing written: --write)');
