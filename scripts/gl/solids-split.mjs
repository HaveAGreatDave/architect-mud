// gl:solids-split: does every solid face go to the program that can draw it (client/game/js/panels/gl/solids.js, the
// three programs over FRAG)?
//
//   node scripts/gl/solids-split.mjs
//
// The world's program has no surface textures, no hull and no paint finishes, and the vehicles' has no marks and no
// copper, or each would be the 15 s of compiling it was as one. A face sent to the wrong one draws as plain paint with
// nothing to say so. So this paints streets with other people's vehicles in every finish, one with the statue and the
// batteries in it, and each vehicle kind as your own, and reads the codes on what the frame hands over:
//   a record marked `veh`    0, or a surface (20 up) or a hull (11, 51); any finish
//   any other                0, a mark (below 0) or copper (12); no finish
// and that a kept group is all one or all the other, since it's sent whole.
import { openScene } from '../perf/scene.mjs';

const S = await openScene({ record: false });
const base = { base: '#a01828', trim: '#e0e0e0', accent: '#2060c0' };
const FIN = ['metallic', 'flake', 'pearl', 'candy', 'chameleon', 'gloss'];
const KINDS = ['merlin', 'wraith', 'wolverine', 'hornet', 'hedgehog', 'swift', 'truck', 'skiff', 'heli', 'prop', 'drake'];
let bad = 0, vehN = 0, worldN = 0;
const seen = new Set(), said = new Set(), fins = new Set();
const fail = (m) => { if (said.has(m)) return; said.add(m); bad++; console.error('  ✗ ' + m); };
const read = (list, at) => {
  for (const q of list || []) {
    if (q.interior || q.inst || q.cloth) continue;
    const t = q.tex || 0;
    if (q.veh === 1) { vehN++; seen.add(t); if (q.fin) fins.add(q.fin); if (!(t === 0 || t === 11 || t === 51 || t > 20)) fail(`${at}: a vehicle's face carries code ${t}, which the vehicles' program doesn't draw`); }
    else { worldN++; seen.add(t); if (t > 0 && t !== 12) fail(`${at}: a face with no \`veh\` carries surface ${t}, which the world's program doesn't draw`); if (q.fin) fail(`${at}: a face with no \`veh\` carries finish ${q.fin}`); }
  }
  for (const g of list?.groups || []) { const n = g.recs.filter((r) => r.veh === 1).length; if (n && n !== g.recs.length) fail(`${at}: a kept group is ${n} vehicle faces and ${g.recs.length - n} others`); }
};
const contacts = (keep) => KINDS.map((cls, i) => ({ id: 'k' + keep + i, cls, dx: -0.5 + i * 0.1, dy: -0.7 - (i % 3) * 0.2, groundZ: 0.01, altDiff: 0, rng: 1, hdg: i * 33, pitch: 0, bank: 0, livery: { ...base, finish: FIN[i % FIN.length] } }));
try {
  for (const keep of [1, 0]) {
    S.ws.RENDER_TUNE.contactKeep = keep;
    const v = S.view('marrow', 'cab', { contacts: contacts(keep), hour: keep ? 13 : 23 });
    for (let i = 0; i < 2; i++) { const o = S.paint(v); read(o.bay, 'other vehicles, contactKeep ' + keep); read(o.ship, 'other vehicles, contactKeep ' + keep); }
  }
  S.ws.RENDER_TUNE.contactKeep = 1;
  for (const [at, place] of [['the statue', [909, 912]], ['the battery', [919, 902]]]) { const o = S.paint(S.view(place, 'cab')); read(o.bay, at); read(o.ship, at); }
  for (const [i, cls] of KINDS.entries()) { const o = S.paint({ ...S.view([919, 902], 'cab'), cls, external: true, livery: { ...base, finish: FIN[i % FIN.length] } }); read(o.ship, cls + ' as your own'); }
} finally { S.close(); }
// and that it looked at something: a surface, a mark, copper, and all the show coats
if (vehN < 5000 || worldN < 5000) fail(`too few faces to judge by: ${vehN} vehicle, ${worldN} world`);
if (![...seen].some((t) => t > 20)) fail('no vehicle surface was drawn, so the vehicles were not looked at');
if (![...seen].some((t) => t < 0)) fail('no mark was drawn, so the marks were not looked at');
for (const f of [1, 2, 3, 4, 5]) if (!fins.has(f)) fail(`finish ${f} was never drawn`);
if (bad) process.exit(1);
console.log(`gl:solids-split: ${vehN} vehicle and ${worldN} world faces each go to a program that draws them (codes ${[...seen].sort((a, b) => a - b).join(' ')})`);
process.exit(0);
