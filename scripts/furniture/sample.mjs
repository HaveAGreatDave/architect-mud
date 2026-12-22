// The sample piece for the Blender furniture import: a lounge chair written as Blender's exporter would write it
// (glb-write.mjs), to tools/furniture/sources/lounge_chair.glb. It stands in for a real Blender file until one is
// made; `npm run furniture:import -- tools/furniture/sources/lounge_chair.glb` then converts it like any other.
//
//   node scripts/furniture/sample.mjs
//
// Its materials show the three kinds: 'Fabric' and 'Wood' are slots (the piece's seed colours them), 'Leather' is a
// slot too, and 'Brass' is a fixed colour, metal. The leather pocket hangs on Blender's +X side only, which is the
// chair's own left: seen from the front it's on your right. That's the check that x came through the right way round.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeGLB, block, leg } from './glb-write.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function loungeChairParts() {
  const FAB = 0, WOOD = 1, BRASS = 2, LEATHER = 3;
  const parts = [
    block('Seat', FAB, [0.3, 0.07, 0.29], [0, 0.42, 0.04]),
    block('Back', FAB, [0.29, 0.21, 0.065], [0, 0.7, -0.27], { pitch: -0.26 }),
    block('Arm.L', WOOD, [0.035, 0.022, 0.34], [0.345, 0.6, -0.02], { e: 0.3 }),
    block('Arm.R', WOOD, [0.035, 0.022, 0.34], [-0.345, 0.6, -0.02], { e: 0.3 }),
    block('Rail.Front', WOOD, [0.33, 0.03, 0.025], [0, 0.33, 0.31], { e: 0.3 }),
    block('Rail.Back', WOOD, [0.33, 0.03, 0.025], [0, 0.33, -0.3], { e: 0.3 }),
    block('Rail.L', WOOD, [0.025, 0.03, 0.3], [0.33, 0.33, 0], { e: 0.3 }),
    block('Rail.R', WOOD, [0.025, 0.03, 0.3], [-0.33, 0.33, 0], { e: 0.3 }),
    block('Pocket', LEATHER, [0.012, 0.11, 0.13], [0.392, 0.47, 0.02], { e: 0.35 }),
  ];
  for (const s of [1, -1]) {
    const side = s > 0 ? 'L' : 'R';
    // legs splayed out and to their own corner, a brass shoe on each foot
    for (const [z, lz] of [[0.25, 0.12], [-0.25, -0.14]]) {
      const foot = [s * 0.27, 0.035, z + lz * 0.0];
      parts.push(leg('Leg.' + side + (z > 0 ? '.Front' : '.Back'), WOOD, foot, 0.31, 0.017, 0.024, [s * 0.18, lz]));
      parts.push(leg('Shoe.' + side + (z > 0 ? '.Front' : '.Back'), BRASS, [foot[0], 0, foot[2]], 0.035, 0.016, 0.017, [0, 0]));
    }
    parts.push(leg('ArmPost.' + side, WOOD, [s * 0.345, 0.34, 0.26], 0.24, 0.016, 0.014));
    parts.push(leg('BackPost.' + side, WOOD, [s * 0.33, 0.34, -0.3], 0.5, 0.018, 0.015, [0, -0.32]));
  }
  const materials = [
    { name: 'Fabric', rgb: [0.3, 0.2, 0.12], metallic: 0, roughness: 0.9 },
    { name: 'Wood', rgb: [0.2, 0.1, 0.05], metallic: 0, roughness: 0.6 },
    { name: 'Brass', rgb: [0.56, 0.37, 0.12], metallic: 1, roughness: 0.3 },
    { name: 'Leather', rgb: [0.15, 0.06, 0.03], metallic: 0, roughness: 0.5 },
  ];
  return { parts, materials };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { parts, materials } = loungeChairParts();
  const out = join(ROOT, 'tools', 'furniture', 'sources', 'lounge_chair.glb');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(writeGLB(parts, materials)));
  console.log('wrote', out);
}
