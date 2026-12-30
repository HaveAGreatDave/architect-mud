// WHERE THEY LIVE (docs/proposals/blackdamp.md): an iron bed with somebody's whole life round it, the one table, the range,
// the row of hooks, the truck on the rail. Furniture forms of a hand-built works, drawn by room-works.js drawWorksForm.
// Pure: batches, no GL.
//
// A bed's `look.dress` says whose it is by what's round it, never by a name on it: `watch`, `signals`, `stills`, `pots`,
// `tools`, `boots`, `letters`, `ledger`, or nothing for a spare. The things are the person; the row's words say the rest.
import { MAT } from './ballpark-mesh.js';
import { STEEL, BRASS, COPPER, CHINA, RUBBER, RED, IRON, OAK, PINE, PAPER, WARM, FLAME, hash, wood, plateTex, spool, disc, sag, mug, papers, tin, bolts, valve, dial, plateOf } from './works-kit.js';

const { METAL, SATIN, MATTE, GLOSS, CLOTH } = MAT, TAU = Math.PI * 2, W0 = '#ffffff';
const BLANKET = { watch: '#4a5a6c', signals: '#7a6538', stills: '#6e3c34', pots: '#8a5238', tools: '#4c5546', boots: '#3e4a58', letters: '#66506a', ledger: '#465a46' };

function ironbed(c) {
  const { p, pbox, rod, lat, tube, K, hw, hd, R, on, fit, alongX, alongZ } = c, d = p.dress || '', I = '#4a4d50', wool = { t: 'roomWeave', c: BLANKET[d] || '#77736a' }, tick = (h) => ({ t: 'roomTicking', c: h }), y = 0.34;
  // tube ends bent by hand, a flat iron frame, and springs somebody has mended with cable
  for (const [z, H] of [[-hd + 0.03, 1.0], [hd - 0.03, 0.7]]) { tube([[-hw + 0.03, 0, z], [-hw + 0.03, H - 0.09, z], [-hw + 0.06, H - 0.03, z], [-hw + 0.12, H, z], [hw - 0.12, H, z], [hw - 0.06, H - 0.03, z], [hw - 0.03, H - 0.09, z], [hw - 0.03, 0, z]], 0.019, I, 1, SATIN, 8); for (let i = 1; i < 6; i++) rod([-hw + i * p.w / 6, y - 0.05, z], [-hw + i * p.w / 6, H, z], 0.009, I, 1.1, SATIN, 6); rod([-hw + 0.03, y - 0.05, z], [hw - 0.03, y - 0.05, z], 0.015, I); }
  for (const x of [-hw + 0.05, hw - 0.05]) pbox(x - 0.02, x + 0.02, y - 0.1, y - 0.02, -hd + 0.04, hd - 0.04, I, 1.05, null, METAL); for (let i = 0; i < 8; i++) rod([-hw + 0.05, y - 0.05, -hd + 0.2 + i * (p.d - 0.4) / 7], [hw - 0.05, y - 0.05, -hd + 0.2 + i * (p.d - 0.4) / 7], 0.006, STEEL);
  R(...alongZ(), -hd + 0.06, hd - 0.06, -hw + 0.05, hw - 0.05, y - 0.02, y + 0.13, 0.05, tick(d ? '#d6d0c0' : '#c9c4b6'), 0.95, CLOTH); const top = y + 0.13;
  if (!d) {   // a spare: the mattress rolled down, two blankets squared off on the springs' end of it
    R(...alongX(), -hw + 0.1, hw - 0.1, hd - 0.52, hd - 0.14, top - 0.01, top + 0.07, 0.03, wool, 0.95, CLOTH); R(...alongX(), -hw + 0.12, hw - 0.12, hd - 0.5, hd - 0.16, top + 0.07, top + 0.14, 0.03, wool, 1.05, CLOTH); R(...alongX(), -hw + 0.14, hw - 0.14, hd - 0.47, hd - 0.2, top + 0.14, top + 0.22, 0.04, tick('#ddd8cc'), 1, CLOTH);
    return;
  }
  // made, the way whoever it is makes one
  const messy = d === 'signals' || d === 'pots', turn = -hd + (messy ? 0.86 : 0.6);
  R(...alongX(), -hw + 0.1 + (messy ? 0.05 : 0), hw - 0.1 + (messy ? 0.06 : 0), -hd + 0.1, -hd + 0.42, top - 0.01, top + 0.11, 0.05, tick('#eae5d8'), 1, CLOTH);
  R(...alongZ(), turn, hd - 0.05, -hw + 0.015, hw - 0.015, top - 0.1, top + 0.035, 0.035, wool, 1, CLOTH); R(...alongX(), -hw + 0.02, hw - 0.02, turn - 0.09, turn + 0.05, top - 0.02, top + 0.055, 0.03, tick('#e4dfd2'), 1, CLOTH);
  if (messy) { R(...alongX(0.3, top), -hw + 0.12, hw - 0.3, turn + 0.15, turn + 0.4, top + 0.02, top + 0.11, 0.05, wool, 1.08, CLOTH); R(...alongX(-0.3, top), -hw + 0.25, hw - 0.08, turn + 0.42, turn + 0.62, top + 0.02, top + 0.085, 0.04, wool, 0.95, CLOTH); } else R(...alongX(), -hw + 0.03, hw - 0.03, hd - 0.5, hd - 0.2, top + 0.03, top + 0.075, 0.03, { t: 'roomWeave', c: '#8d8878' }, 1, CLOTH);
  // the box beside it, with whatever it is they'd go back for
  const bx = hw + 0.27, bz = -hd + 0.28, bt = 0.5; pbox(bx - 0.2, bx + 0.2, 0, bt - 0.02, bz - 0.18, bz + 0.18, W0, 0.85, wood(PINE), MATTE); pbox(bx - 0.215, bx + 0.215, bt - 0.02, bt, bz - 0.195, bz + 0.195, W0, 1, wood(PINE), MATTE); for (const yy of [0.14, 0.3]) pbox(bx - 0.17, bx + 0.17, yy, yy + 0.012, bz + 0.18, bz + 0.182, '#3a2c1c', 1, null, MATTE);
  const lamp = (x, z) => { lat(x, z, [[0, bt], [0.05, bt], [0.055, bt + 0.05], [0.03, bt + 0.065], [0, bt + 0.065]], BRASS, 1, 14); c.glass(x, z, [[0.026, bt + 0.065], [0.043, bt + 0.11], [0.03, bt + 0.17], [0.026, bt + 0.24]], 12); if (on) { lat(x, z, [[0, bt + 0.07], [0.012, bt + 0.085], [0.007, bt + 0.12], [0, bt + 0.14]], '#ffb347', 2.4, 8, 40); fit(x, bt + 0.13, z, { k: 0.5, r: 0.5, shape: 'globe', tint: FLAME }); } };
  const shelf = (yy) => { pbox(-hw + 0.02, hw - 0.02, yy - 0.02, yy, -hd - 0.12, -hd + 0.03, W0, 0.95, wood(PINE), MATTE); for (const x of [-hw + 0.1, hw - 0.1]) rod([x, yy - 0.02, -hd + 0.02], [x, 0.98, -hd + 0.03], 0.007, IRON); };
  const books = (x0, n, yy, z = -hd - 0.05) => { let x = x0; for (let i = 0; i < n; i++) { const w = 0.018 + 0.022 * hash(i, n), hh = 0.14 + 0.07 * hash(n, i); pbox(x, x + w, yy, yy + hh, z - 0.06, z + 0.06, ['#6a3a30', '#3a4a44', '#7a6a40', '#3a3c50', '#8a8270'][i % 5], 1, null, CLOTH); x += w + 0.002; } return x; };
  if (d === 'watch') {          // boots together, a coat hung square, a rifle nobody's allowed to ask about, a clock
    lamp(bx - 0.08, bz); lat(bx + 0.1, bz + 0.05, [[0, bt], [0.04, bt], [0.04, bt + 0.01], [0, bt + 0.01]], BRASS, 1, 16); spool(c, 'z', bx + 0.1, bt + 0.07, [[bz + 0.02, 0.055], [bz + 0.06, 0.055], [bz + 0.061, 0]], BRASS, { n: 18 }); disc(c, [bx + 0.1, bt + 0.07, bz + 0.0625], [0, 0, 1], 0.045, '#eee6cc', 1.05, 16, MATTE);
    for (const x of [-0.1, 0.04]) { R(...alongZ(), hd - 0.5, hd - 0.2, hw + 0.12 + x, hw + 0.22 + x, 0, 0.09, 0.03, '#2a2320', 1, SATIN); R(...alongZ(), hd - 0.5, hd - 0.38, hw + 0.12 + x, hw + 0.22 + x, 0.06, 0.3, 0.03, '#2a2320', 1.05, SATIN); }
  } else if (d === 'signals') { // a set of his own, wired to the bed springs, and headphones on the pillow
    pbox(bx - 0.16, bx + 0.12, bt, bt + 0.2, bz - 0.12, bz + 0.1, '#33373a', 1, null, SATIN); valve(c, bx - 0.08, bt + 0.2, bz, 1.2, on); valve(c, bx + 0.02, bt + 0.2, bz, 1.2, on); dial(K, null, c, bx - 0.03, bt + 0.1, bz + 0.105, 0.05, 0.3); sag(c, [bx - 0.15, bt + 0.1, bz], [hw - 0.05, y - 0.05, -hd + 0.4], 0.1, 0.004, COPPER, 6);
    tube(Array.from({ length: 9 }, (_, i) => { const g = i / 8 * Math.PI; return [-0.05 + Math.cos(g) * 0.09, top + 0.115 + Math.sin(g) * 0.012, -hd + 0.24 + Math.sin(g) * 0.1]; }), 0.006, STEEL, 1.1, METAL, 5); for (const e of [-0.14, 0.04]) lat(e, -hd + 0.24, [[0, top + 0.1], [0.036, top + 0.1], [0.036, top + 0.13], [0, top + 0.13]], '#1b1b1c', 1.2, 14, SATIN);
    for (let i = 0; i < 6; i++) papers(c, hw + 0.2 + 0.1 * hash(i, 1), 0, -hd + 0.75 + i * 0.13, 0.2, 0.14, 3, i + 2);
  } else if (d === 'stills') {  // glass, all of it clean, and something growing in a jar
    lamp(bx - 0.1, bz - 0.02); for (const [x, z, s] of [[0.05, 0.06, 1], [0.13, -0.06, 1.4]]) { c.glass(bx + x, bz + z, [[0.04 * s, bt], [0.045 * s, bt + 0.05], [0.014 * s, bt + 0.1 * s], [0.014 * s, bt + 0.14 * s]], 12); lat(bx + x, bz + z, [[0, bt + 0.004], [0.036 * s, bt + 0.004], [0.036 * s, bt + 0.034], [0, bt + 0.034]], s > 1 ? '#b8842a' : '#4f7a55', 1.1, 10, GLOSS); }
    shelf(1.18); for (let i = 0; i < 6; i++) { const x = -hw + 0.1 + i * 0.14; c.glass(x, -hd - 0.05, [[0.035, 1.18], [0.035, 1.27], [0.018, 1.3], [0.018, 1.33]], 10); lat(x, -hd - 0.05, [[0, 1.185], [0.03, 1.185], [0.03, 1.21 + 0.05 * hash(i, 7)], [0, 1.21 + 0.05 * hash(i, 7)]], ['#7a3a2a', '#c9a13a', '#4f7a55', '#8a8a92'][i % 4], 1.1, 10, GLOSS); }
  } else if (d === 'pots') {    // a pan she won't lend, a string of something drying, a cat's dish and no cat
    lamp(bx + 0.06, bz); mug(c, bx - 0.1, bt, bz + 0.06, '#c9623a', true); lat(bx, bz + 0.5, [[0, 0], [0.13, 0], [0.16, 0.06], [0.155, 0.062], [0.12, 0.01], [0, 0.01]], COPPER, 1.1, 20); rod([bx + 0.14, 0.05, bz + 0.5], [bx + 0.42, 0.09, bz + 0.52], 0.012, IRON); sag(c, [-hw + 0.05, 1.12, -hd], [hw - 0.05, 1.12, -hd], 0.08, 0.003, '#8a7a58', 8); for (let i = 1; i < 9; i++) { const x = -hw + 0.05 + i * (p.w - 0.1) / 9, q = 1.12 - 0.32 * (i / 9) * (1 - i / 9); lat(x, -hd, [[0, q - 0.1], [0.014, q - 0.07], [0.018, q - 0.03], [0.004, q], [0, q]], i % 3 ? '#a8321f' : '#8a7a3a', 1.1, 7, SATIN); }
  } else if (d === 'tools') {   // the box is a toolbox, and there's a hand on it with two fingers off
    lamp(bx + 0.11, bz - 0.05); pbox(bx - 0.17, bx + 0.05, bt, bt + 0.12, bz - 0.06, bz + 0.12, '#8a2f22', 1, null, SATIN); rod([bx - 0.14, bt + 0.16, bz + 0.03], [bx + 0.02, bt + 0.16, bz + 0.03], 0.008, STEEL); for (const x of [-0.14, 0.02]) rod([bx + x, bt + 0.12, bz + 0.03], [bx + x, bt + 0.16, bz + 0.03], 0.006, STEEL);
    pbox(-0.12, 0.1, top + 0.075, top + 0.085, hd - 0.46, hd - 0.24, '#2a2c2e', 1, null, SATIN); for (let i = 0; i < 4; i++) rod([-0.09 + i * 0.05, top + 0.1, hd - 0.42], [-0.09 + i * 0.05, top + 0.1, hd - (i > 1 ? 0.36 : 0.26)], 0.012, STEEL, 1.1); rod([-0.01, top + 0.1, hd - 0.44], [-0.01, top + 0.1, hd - 0.56], 0.028, STEEL);
  } else if (d === 'boots') {   // four pairs in a row, for four sorts of ground, and a roll of map
    lamp(bx - 0.06, bz); spool(c, 'x', bz + 0.1, bt + 0.03, [[bx - 0.02, 0.028], [bx + 0.24, 0.028], [bx + 0.241, 0]], PAPER, { surf: MATTE, n: 12 });
    for (let k = 0; k < 4; k++) for (const e of [0, 0.115]) { const z = -hd + 0.68 + k * 0.33, col = ['#2a2320', '#5a4632', '#3a3d40', '#6a5a44'][k], hh = [0.3, 0.2, 0.36, 0.16][k]; R(...alongX(), hw + 0.08, hw + 0.36, z + e, z + e + 0.095, 0, 0.085, 0.03, col, 1, SATIN); R(...alongX(), hw + 0.08, hw + 0.2, z + e, z + e + 0.095, 0.05, hh, 0.03, col, 1.05, SATIN); }
  } else if (d === 'letters') { // everything anybody's written him, tied up, none of it answered
    lamp(bx - 0.1, bz); for (let i = 0; i < 5; i++) { pbox(bx - 0.02, bx + 0.16, bt + i * 0.034, bt + i * 0.034 + 0.03, bz - 0.06, bz + 0.07, PAPER, 0.85 + 0.12 * hash(i, 3), null, MATTE); pbox(bx + 0.06, bx + 0.07, bt + i * 0.034, bt + i * 0.034 + 0.0312, bz - 0.0612, bz + 0.0712, RED, 0.9, null, CLOTH); } papers(c, 0.05, top + 0.036, 0.25, 0.2, 0.28, 3, 9); shelf(1.16); books(-hw + 0.06, 13, 1.16);
  } else {                      // `ledger`: a book to a year, and the pencil on its string
    lamp(bx - 0.1, bz); shelf(1.16); const e = books(-hw + 0.06, 9, 1.16); for (let i = 0; i < 6; i++) pbox(e + 0.03 + i * 0.045, e + 0.07 + i * 0.045, 1.16, 1.4, -hd - 0.11, -hd + 0.02, '#4a2c26', 1, null, CLOTH); pbox(bx - 0.01, bx + 0.17, bt, bt + 0.03, bz - 0.1, bz + 0.14, '#4a2c26', 1.1, null, CLOTH); rod([bx + 0.02, bt + 0.036, bz - 0.05], [bx + 0.12, bt + 0.036, bz + 0.09], 0.005, '#c9a13a', 1, SATIN, 5);
  }
}

// ── the mess ──
function messtable(c) {
  const { p, pbox, lat, flat, hw, hd, h, rod, K, on } = c, O = wood('#8a6c48'), t = h - 0.055;
  for (let i = 0; i < 5; i++) pbox(-hw + 0.02 * hash(i, 3), hw - 0.02 * hash(3, i), t, h, -hd + i * p.d / 5 + 0.003, -hd + (i + 1) * p.d / 5 - 0.003, W0, 0.84 + 0.2 * hash(i, 1), O, SATIN);
  for (const x of [-hw + 0.45, hw - 0.45]) { for (const e of [-1, 1]) c.tube([[x, 0.03, e * (hd - 0.08)], [x, t - 0.03, e * 0.12]], 0.028, '#4a4d50', 1, METAL, 8); pbox(x - 0.03, x + 0.03, t - 0.06, t, -hd + 0.08, hd - 0.08, '#4a4d50', 1.1, null, METAL); } rod([-hw + 0.45, 0.36, 0], [hw - 0.45, 0.36, 0], 0.022, '#4a4d50');
  // laid for as many as are off watch: tin plates, a loaf, the pot in the middle and the good spoon
  const n = Math.max(2, Math.floor((p.w - 0.5) / 0.68));
  for (let i = 0; i < n; i++) for (const e of [-1, 1]) { const x = -hw + 0.45 + i * (p.w - 0.9) / Math.max(1, n - 1), z = e * (hd - 0.2), s = hash(i, e + 4); if (s < 0.22) continue; lat(x, z, [[0, h], [0.08, h], [0.118, h + 0.016], [0.114, h + 0.018], [0.078, h + 0.005], [0, h + 0.005]], s > 0.6 ? '#aeb2b4' : '#e2dccc', 1, 20, s > 0.6 ? METAL : GLOSS); if (s > 0.5) lat(x, z, [[0, h + 0.012], [0.06, h + 0.01], [0.062, h + 0.006]], '#8a5a2a', 1, 12, GLOSS); rod([x + 0.14, h + 0.006, z - 0.07], [x + 0.14, h + 0.006, z + 0.08], 0.0045, STEEL, 1.2, METAL, 5); if (s > 0.4) mug(c, x - 0.16, h, z - e * 0.1, ['#d8d2c0', '#5f7f92', '#b9623a'][i % 3], s > 0.7); }
  lat(0.1, 0, [[0, h], [0.15, h], [0.17, h + 0.05], [0.17, h + 0.19], [0.178, h + 0.2], [0.178, h + 0.21], [0.06, h + 0.25], [0.02, h + 0.255], [0.02, h + 0.285], [0, h + 0.285]], '#2d2f31', 1.15, 24, SATIN); for (const e of [-1, 1]) rod([0.1 + e * 0.17, h + 0.16, 0], [0.1 + e * 0.225, h + 0.16, 0], 0.012, '#2d2f31', 1.2);
  pbox(-0.52, -0.2, h, h + 0.02, -0.11, 0.11, W0, 0.9, wood(PINE), MATTE); c.R(...c.alongX(), -0.49, -0.29, -0.065, 0.065, h + 0.02, h + 0.12, 0.05, '#a8733a', 1.05, MATTE); for (let i = 0; i < 3; i++) c.R(...c.alongX(0.5 + i * 0.3, h), -0.275 + i * 0.022, -0.26 + i * 0.022, -0.06, 0.06, h + 0.02, h + 0.1, 0.007, '#d9b47c', 1, MATTE);
  for (const x of [-hw * 0.62, hw * 0.6]) { lat(x, 0, [[0, h], [0.05, h], [0.05, h + 0.02], [0.022, h + 0.035], [0.022, h + 0.05], [0, h + 0.05]], BRASS, 1, 14); lat(x, 0, [[0.013, h + 0.05], [0.013, h + 0.13], [0, h + 0.13]], '#e8e0c8', 1.1, 10, SATIN); if (on) { lat(x, 0, [[0, h + 0.135], [0.008, h + 0.15], [0.004, h + 0.17], [0, h + 0.18]], '#ffb347', 2.6, 8, 40); c.fit(x, h + 0.17, 0, { k: 0.5, r: 0.5, shape: 'globe', tint: FLAME }); } }
  tin(c, 0.42, h, 0.05, 0.03, 0.07, '#d8d2c0', null); tin(c, 0.5, h, -0.02, 0.028, 0.1, '#7a3a24', PAPER); void flat; void K; void bolts;
}
function ironrange(c) {
  const { p, pbox, lat, rod, tube, hw, hd, h, on, fit, K } = c, t = 0.88, I = '#2c2e30';
  // a cast-iron front off the scrap line, on brick, with steam in it where the coal used to go
  pbox(-hw, hw, 0, 0.12, -hd, hd - 0.03, W0, 0.75, { t: 'roomBasalt', c: '#8d8a86' }, MATTE); pbox(-hw, hw, 0.12, t - 0.04, -hd, hd - 0.03, I, 1, null, SATIN); pbox(-hw - 0.02, hw + 0.02, t - 0.04, t, -hd, hd, '#3a3c3e', 1.1, null, METAL);
  for (const [x0, x1, y0, y1] of [[-hw + 0.06, -0.12, 0.2, 0.74], [-0.05, hw - 0.06, 0.2, 0.5], [-0.05, hw * 0.42, 0.55, 0.76], [hw * 0.47, hw - 0.06, 0.55, 0.76]]) { pbox(x0, x1, y0, y1, hd - 0.03, hd - 0.012, I, 1.25, null, SATIN); pbox(x0 + 0.03, x1 - 0.03, y0 + 0.03, y1 - 0.03, hd - 0.012, hd - 0.006, I, 1.5, null, SATIN); rod([x0 + 0.06, y1 - 0.05, hd + 0.02], [x1 - 0.06, y1 - 0.05, hd + 0.02], 0.009, BRASS, 1.15); for (const x of [x0 + 0.06, x1 - 0.06]) rod([x, y1 - 0.05, hd - 0.01], [x, y1 - 0.05, hd + 0.02], 0.007, BRASS); }
  rod([-hw + 0.03, t - 0.02, hd + 0.05], [hw - 0.03, t - 0.02, hd + 0.05], 0.013, BRASS, 1.15); for (const x of [-hw + 0.05, 0, hw - 0.05]) rod([x, t - 0.02, hd - 0.01], [x, t - 0.02, hd + 0.05], 0.009, BRASS);
  for (const [x, z, r] of [[-hw * 0.6, 0.06, 0.13], [-hw * 0.12, 0.06, 0.11], [hw * 0.36, 0.06, 0.13], [hw * 0.76, 0.02, 0.09]]) for (const q of [r, r * 0.6]) lat(x, z, [[q, t + 0.0005], [q, t + 0.004], [q - 0.012, t + 0.004]], '#1b1c1d', 1.2, 18, METAL);
  // the hood, of odd plate, and the flue that goes up a crack in the roof
  { const y0 = Math.min(h - 0.5, 1.72), y1 = y0 + 0.42; const q = (x, y, z) => [x, y, z]; for (const [a, b] of [[[q(-hw, y0, hd), q(hw, y0, hd), q(0.2, y1, -hd + 0.36), q(-0.2, y1, -hd + 0.36)], 1], [[q(-hw, y0, -hd), q(-hw, y0, hd), q(-0.2, y1, -hd + 0.36), q(-0.2, y1, -hd)], 0.85], [[q(hw, y0, hd), q(hw, y0, -hd), q(0.2, y1, -hd), q(0.2, y1, -hd + 0.36)], 0.85]]) c.face(a, [0, y0 - 0.4, -hd], '#6a7074', b, METAL); pbox(-hw - 0.01, hw + 0.01, y0 - 0.05, y0, hd - 0.02, hd + 0.01, BRASS, 0.85, null, METAL); lat(0, -hd + 0.19, [[0.13, y1 - 0.02], [0.13, h + 0.5]], '#5b6063', 1, 16, METAL); for (let i = 0; i < 5; i++) { const x = -hw + 0.2 + i * (p.w - 0.4) / 4; rod([x, y0 - 0.02, hd - 0.03], [x, y0 - 0.1, hd - 0.03], 0.005, STEEL); if (i % 2) lat(x, hd - 0.03, [[0, y0 - 0.24], [0.05, y0 - 0.22], [0.06, y0 - 0.19], [0.055, y0 - 0.19]], COPPER, 1.1, 14); else rod([x, y0 - 0.1, hd - 0.03], [x, y0 - 0.38, hd - 0.03], 0.008, STEEL, 1.2); }
    if (on) { spool(c, 'x', -hd + 0.36, y0 - 0.03, [[-0.2, 0.018], [0.2, 0.018]], '#ffc07a', { k: 2, surf: 40, n: 8 }); fit(0, y0 - 0.08, 0, { k: 0.8, r: 0.9, shape: 'globe', tint: WARM }); } }
  // a kettle that's never off, and two pots
  lat(-hw * 0.6, 0.06, [[0, t + 0.004], [0.115, t + 0.004], [0.125, t + 0.05], [0.1, t + 0.13], [0.05, t + 0.16], [0.014, t + 0.165], [0.014, t + 0.185], [0, t + 0.185]], COPPER, 1.1, 22); tube([[-hw * 0.6 + 0.1, t + 0.06, 0.06], [-hw * 0.6 + 0.17, t + 0.12, 0.06], [-hw * 0.6 + 0.2, t + 0.15, 0.06]], 0.014, COPPER, 1.1, METAL, 8); tube([[-hw * 0.6 - 0.07, t + 0.14, 0.06], [-hw * 0.6 - 0.05, t + 0.24, 0.06], [-hw * 0.6 + 0.05, t + 0.24, 0.06], [-hw * 0.6 + 0.07, t + 0.14, 0.06]], 0.008, IRON, 1.2, METAL, 6);
  for (const [x, r, hh, hex] of [[hw * 0.36, 0.14, 0.2, '#3a3c3e'], [-hw * 0.12, 0.11, 0.13, '#8a9094']]) { lat(x, 0.06, [[0, t + 0.004], [r, t + 0.004], [r, t + hh], [r + 0.008, t + hh + 0.004], [r * 0.4, t + hh + 0.03], [0, t + hh + 0.035]], hex, 1.1, 22, hex === '#3a3c3e' ? SATIN : METAL); K.ball(...c.P(x, 0, 0.06).slice(0, 2), t + hh + 0.047, 0.016, '#1b1c1d', 1.1, 10, GLOSS); }
  pbox(hw * 0.62, hw * 0.98, t, t + 0.004, -hd + 0.1, 0.2, CHINA, 0.9, null, GLOSS); if (on) pbox(-hw + 0.09, -0.15, 0.155, 0.185, hd - 0.028, hd - 0.02, '#ff7a2a', 1.7, null, 40);
}
function coathooks(c) {
  const { p, pbox, rod, hw, hd, R, alongX, h } = c, y = Math.min(1.78, h - 0.08), n = Math.max(3, Math.round(p.w / 0.32));
  pbox(-hw, hw, y - 0.06, y + 0.06, -hd, -hd + 0.03, W0, 0.95, wood(OAK), MATTE); pbox(-hw, hw, y + 0.2, y + 0.222, -hd, -hd + 0.26, W0, 0.95, wood(OAK), MATTE); for (const x of [-hw + 0.1, hw - 0.1]) rod([x, y + 0.2, -hd + 0.22], [x, y + 0.03, -hd + 0.02], 0.008, IRON);
  for (let i = 0; i < n; i++) {
    const x = -hw + p.w * (i + 0.5) / n, s = hash(i, p.seed || 3); c.tube([[x, y - 0.02, -hd + 0.03], [x, y - 0.05, -hd + 0.09], [x, y - 0.01, -hd + 0.12]], 0.007, BRASS, 1.1, METAL, 6);
    if (s < 0.2) continue;
    // a long coat, black oilcloth or canvas, hanging the way a wet one does; or a hat; or a respirator by its strap
    if (s < 0.75) { const L = 0.95 + 0.25 * hash(i, 5), hex = ['#1f2022', '#4a4436', '#2c3436'][i % 3]; R(...alongX(0, 0), x - 0.11, x + 0.11, -hd + 0.05, -hd + 0.15, y - 0.24, y - 0.05, 0.045, { t: 'roomWeave', c: hex }, 1.05, CLOTH); R(...alongX(), x - 0.15, x + 0.15, -hd + 0.04, -hd + 0.19, y - L * 0.6, y - 0.16, 0.06, { t: 'roomWeave', c: hex }, 1, CLOTH); R(...alongX(), x - 0.17, x + 0.16, -hd + 0.04, -hd + 0.21, y - L, y - L * 0.55, 0.05, { t: 'roomWeave', c: hex }, 0.92, CLOTH); for (const e of [-1, 1]) R(...alongX(), x + e * 0.17 - 0.045, x + e * 0.17 + 0.045, -hd + 0.06, -hd + 0.15, y - 0.72, y - 0.14, 0.035, { t: 'roomWeave', c: hex }, 0.97, CLOTH); }
    else { c.lat(x, -hd + 0.13, [[0, y - 0.28], [0.06, y - 0.28], [0.085, y - 0.22], [0.08, y - 0.12], [0.04, y - 0.06], [0, y - 0.05]], '#22261f', 1.2, 14, SATIN); for (const e of [-0.04, 0.04]) { spool(c, 'z', x + e, y - 0.15, [[-hd + 0.19, 0.03], [-hd + 0.225, 0.03], [-hd + 0.226, 0]], '#5f86a0', { n: 12, surf: GLOSS }); } spool(c, 'z', x, y - 0.24, [[-hd + 0.18, 0.045], [-hd + 0.26, 0.045], [-hd + 0.261, 0]], '#6a7076', { n: 14 }); }
  }
  for (let i = 0; i < 3; i++) c.lat(-hw + 0.25 + i * (p.w - 0.5) / 2, -hd + 0.13, [[0, y + 0.222], [0.12, y + 0.225], [0.115, y + 0.29], [0.07, y + 0.36], [0, y + 0.375]], ['#c9a13a', '#3a3d40', '#8a2f22'][i], 1, 16, SATIN);
}
// a flat truck on the gallery's rail, with what it's carrying this week
function railtruck(c) {
  const { p, pbox, rod, hw, hd, h, lat, K } = c, y = 0.34; void K;
  for (const x of [-1, 1]) { rod([x * (hw * 0.6), 0.17, -hd * 0.7], [x * (hw * 0.6), 0.17, hd * 0.7], 0.025, STEEL); for (const z of [-1, 1]) spool(c, 'z', x * hw * 0.6, 0.17, [[z * hd * 0.62 - 0.03, 0.05], [z * hd * 0.62 - 0.03, 0.17], [z * hd * 0.62 + 0.02, 0.165], [z * hd * 0.62 + 0.03, 0.05]], IRON, { n: 20 }); }
  for (const z of [-hd + 0.05, hd - 0.05]) pbox(-hw, hw, y - 0.1, y - 0.02, z - 0.03, z + 0.03, IRON, 1.1, null, METAL); for (let i = 0; i < 7; i++) pbox(-hw + i * p.w / 7 + 0.004, -hw + (i + 1) * p.w / 7 - 0.004, y - 0.02, y + 0.03, -hd, hd, W0, 0.8 + 0.25 * hash(i, 8), wood(OAK), MATTE);
  pbox(-hw - 0.08, -hw, y - 0.12, y - 0.03, -0.1, 0.1, IRON, 1.2, null, METAL); pbox(hw, hw + 0.08, y - 0.12, y - 0.03, -0.1, 0.1, IRON, 1.2, null, METAL);
  pbox(-hw + 0.08, -0.1, y + 0.03, y + 0.46, -hd + 0.08, hd - 0.12, W0, 0.9, wood(PINE), MATTE); for (const x of [-hw + 0.06, -0.16]) pbox(x, x + 0.08, y + 0.03, y + 0.475, -hd + 0.065, hd - 0.105, W0, 0.72, wood(PINE), MATTE);
  for (let i = 0; i < 3; i++) { const x = 0.12 + (i % 2) * 0.34, z = i < 2 ? -0.06 : 0.22; lat(x + (i > 1 ? 0.17 : 0), z, [[0.13, y + 0.03], [0.14, y + 0.1], [0.14, y + 0.42], [0.13, y + 0.44], [0.05, y + 0.46], [0.05, y + 0.52], [0, y + 0.52]], ['#5b6063', '#7a3a2a', '#5b6063'][i], 1, 18, METAL); }
  rod([-hw + 0.1, y + 0.5, 0], [0.7, y + 0.5, 0.02], 0.008, '#8a7a58', 1, CLOTH, 5); void h; void disc; void plateTex; void COPPER; void RUBBER;
}

// ── an oil lamp stood on the floor, and the matches ──
function floorlamp(c) {
  const { lat, tube, pbox, on, fit } = c;
  lat(0, 0, [[0, 0], [0.085, 0], [0.092, 0.018], [0.08, 0.034], [0.074, 0.075], [0.05, 0.1], [0.028, 0.108], [0.03, 0.128], [0.022, 0.134], [0, 0.134]], BRASS, 1, 20);
  c.glass(0, 0, [[0.026, 0.134], [0.042, 0.165], [0.046, 0.19], [0.034, 0.225], [0.026, 0.27], [0.028, 0.29]], 16, '#c8b48a');
  if (on) lat(0, 0, [[0.003, 0.142], [0.011, 0.162], [0.009, 0.186], [0, 0.216]], '#ffb454', 2.4, 10, 40);
  tube([[-0.088, 0.03, 0], [-0.1, 0.17, 0], [-0.06, 0.31, 0], [0, 0.34, 0], [0.06, 0.31, 0], [0.1, 0.17, 0], [0.088, 0.03, 0]], 0.0035, BRASS, 0.9, METAL, 5);
  pbox(0.16, 0.215, 0, 0.018, 0.02, 0.058, '#a33f2c', 1, null, MATTE); pbox(0.163, 0.212, 0.018, 0.0185, 0.023, 0.055, PAPER, 1, null, MATTE); tube([[0.13, 0.003, 0.11], [0.18, 0.004, 0.125]], 0.0016, PINE, 1, MATTE, 4);
  fit(0, 0.2, 0, { k: 0.75, r: 0.9, shape: 'globe', tint: WARM });
}

// ── a chair with no metal in it: pegged, wedged, and a plank seat ──
function pegchair(c) {
  const { p, pbox, K, hw, hd, tube } = c, O = wood('#a98a5e'), D = wood('#8f724a'), s = 0.44, l = 0.021;
  for (const x of [-1, 1]) {
    pbox(x * (hw - 0.03) - l, x * (hw - 0.03) + l, 0, s + 0.2, hd - 0.07, hd - 0.07 + 2 * l, W0, 0.95, D, MATTE);
    // (the back legs run on up and lean, and the arm's let into them)
    K.quad(K.TB(D.t), [[x * (hw - 0.03) - l, 0, -hd + 0.09], [x * (hw - 0.03) + l, 0, -hd + 0.09], [x * (hw - 0.03) + l, p.h, -hd + 0.0], [x * (hw - 0.03) - l, p.h, -hd + 0.0]].map((q) => c.P(...q)), c.N(0, 0, -1), K.C(D.c, 0.8), MATTE, [[0, 0], [0.04, 0], [0.04, 0.9], [0, 0.9]], false, true);
    K.quad(K.TB(D.t), [[x * (hw - 0.03) - l, 0, -hd + 0.135], [x * (hw - 0.03) + l, 0, -hd + 0.135], [x * (hw - 0.03) + l, p.h, -hd + 0.04], [x * (hw - 0.03) - l, p.h, -hd + 0.04]].map((q) => c.P(...q)), c.N(0, 0, 1), K.C(D.c, 1), MATTE, [[0, 0], [0.04, 0], [0.04, 0.9], [0, 0.9]], false, true);
    for (const e of [-1, 1]) K.quad(K.TB(D.t), [[x * (hw - 0.03) + e * l, 0, -hd + 0.09], [x * (hw - 0.03) + e * l, 0, -hd + 0.135], [x * (hw - 0.03) + e * l, p.h, -hd + 0.04], [x * (hw - 0.03) + e * l, p.h, -hd]].map((q) => c.P(...q)), c.N(e, 0, 0), K.C(D.c, 0.88), MATTE, [[0, 0], [0.04, 0], [0.04, 0.9], [0, 0.9]], false, true);
    pbox(x * (hw - 0.03) - 0.036, x * (hw - 0.03) + 0.036, s + 0.2, s + 0.226, -hd + 0.05, hd, W0, 1.18, O, SATIN);
    pbox(x * (hw - 0.03) - 0.013, x * (hw - 0.03) + 0.013, 0.15, 0.185, -hd + 0.1, hd - 0.05, W0, 0.8, D, MATTE);
  }
  for (let i = 0; i < 4; i++) { const w = (p.w - 0.02) / 4, x = -hw + 0.01 + i * w; pbox(x + 0.003, x + w - 0.003, s - 0.028, s, -hd + 0.07, hd - 0.01, W0, 0.95 + 0.14 * hash(i, 5), O, SATIN); }
  pbox(-hw + 0.03, hw - 0.03, s - 0.085, s - 0.028, hd - 0.062, hd - 0.036, W0, 0.82, D, MATTE); pbox(-hw + 0.03, hw - 0.03, 0.2, 0.235, -0.012, 0.012, W0, 0.8, D, MATTE);
  // three slats across the back, each a little further back than the one under it, and the pegs that hold them
  for (const y of [0.6, 0.73, 0.86]) { const z = -hd + 0.128 - 0.095 * y / p.h; pbox(-hw + 0.02, hw - 0.02, y - 0.036, y + 0.036, z, z + 0.018, W0, 1, O, SATIN); for (const x of [-1, 1]) tube([[x * (hw - 0.03), y, z + 0.018], [x * (hw - 0.03), y, z + 0.032]], 0.008, '#5a4328', 1, MATTE, 6); }
}

// ── where finished things are kept, and got at: a plate counter with a cage over it ──
function cagecounter(c) {
  const { p, pbox, rod, tube, hw, hd, h, on, fit, K, lat } = c, t = 1.02, F = '#5b6063', z = hd - 0.1;
  pbox(-hw, hw, 0, t - 0.05, -hd + 0.06, hd - 0.03, W0, 0.9, plateTex('#6f767a'), METAL); pbox(-hw - 0.04, hw + 0.04, t - 0.05, t, -hd, hd + 0.05, W0, 1, wood('#7a5a38'), SATIN);
  for (let i = 0; i <= 5; i++) { const x = -hw + 0.03 + i * (p.w - 0.06) / 5; pbox(x - 0.03, x + 0.03, 0.02, t - 0.06, hd - 0.03, hd - 0.012, F, 1, null, METAL); bolts(c, [x, 0.12, hd - 0.012], [x, t - 0.14, hd - 0.012], 6, [0, 0, 1], 0.011); }
  // the cage: posts, a rail along the top, the mesh, and a gap at the bottom to pass things through
  const gap = [-0.42, 0.42], g1 = 0.34; for (let i = 0; i <= 5; i++) { const x = -hw + 0.03 + i * (p.w - 0.06) / 5; pbox(x - 0.022, x + 0.022, t, h, z - 0.022, z + 0.022, F, 1, null, METAL); }
  for (const y of [t + 0.02, h - 0.03]) pbox(-hw, y < 2 ? gap[0] : hw, y - 0.02, y + 0.02, z - 0.022, z + 0.022, F, 1.05, null, METAL); pbox(gap[1], hw, t, t + 0.04, z - 0.022, z + 0.022, F, 1.05, null, METAL);
  pbox(gap[0] - 0.03, gap[1] + 0.03, t + g1, t + g1 + 0.03, z - 0.022, z + 0.022, BRASS, 1, null, METAL); for (const x of gap) pbox(x - 0.015, x + 0.015, t, t + g1, z - 0.02, z + 0.02, BRASS, 1, null, METAL);
  const step = 0.115, clip = (x) => (x > gap[0] && x < gap[1] ? t + g1 + 0.03 : t + 0.04);
  for (let x = -hw + 0.03 + step; x < hw - 0.04; x += step) rod([x, clip(x), z], [x, h - 0.05, z], 0.0045, STEEL, 0.95, METAL, 4);
  for (let y = t + 0.04 + step; y < h - 0.05; y += step) { if (y > t + g1 + 0.03) rod([-hw, y, z + 0.006], [hw, y, z + 0.006], 0.0045, STEEL, 0.95, METAL, 4); else for (const [a, b] of [[-hw, gap[0]], [gap[1], hw]]) rod([a, y, z + 0.006], [b, y, z + 0.006], 0.0045, STEEL, 0.95, METAL, 4); }
  // what's on it: the price list wired to the mesh, a bell, a tray worn through the paint, scales
  c.face([[-1.5, t + 0.5, z + 0.012], [-1.02, t + 0.5, z + 0.012], [-1.02, t + 1.12, z + 0.012], [-1.5, t + 1.12, z + 0.012]], [0, 0, 1], PAPER, 1, MATTE);
  for (let i = 0; i < 9; i++) c.face([[-1.45, t + 1.03 - i * 0.056, z + 0.0135], [-1.2 + 0.08 * hash(i, 3), t + 1.03 - i * 0.056, z + 0.0135], [-1.2 + 0.08 * hash(i, 3), t + 1.045 - i * 0.056, z + 0.0135], [-1.45, t + 1.045 - i * 0.056, z + 0.0135]], [0, 0, 1], '#4a4a4c', 1, MATTE);
  for (let i = 0; i < 9; i++) if (i !== 4) c.face([[-1.11, t + 1.03 - i * 0.056, z + 0.0135], [-1.05, t + 1.03 - i * 0.056, z + 0.0135], [-1.05, t + 1.045 - i * 0.056, z + 0.0135], [-1.11, t + 1.045 - i * 0.056, z + 0.0135]], [0, 0, 1], '#4a4a4c', 1, MATTE);
  lat(0.72, hd - 0.02, [[0.05, t], [0.052, t + 0.012], [0.04, t + 0.03], [0.02, t + 0.046], [0.006, t + 0.05], [0.006, t + 0.062], [0, t + 0.064]], BRASS, 1.15, 18);
  pbox(-0.3, 0.3, t, t + 0.012, -0.06, hd - 0.0, '#8f9598', 1, null, METAL); mug(c, 1.3, t, hd - 0.03, '#b7513f', true); papers(c, -0.8, t, hd - 0.02, 0.14, 0.2, 4, 0.1); void K; void tube;
  if (on) { for (const x of [-hw * 0.5, hw * 0.5]) { spool(c, 'x', -hd + 0.3, h - 0.12, [[x - 0.16, 0.05], [x + 0.16, 0.05]], '#2f5a48', { g0: -10, g1: 190, n: 10, surf: SATIN }); spool(c, 'x', -hd + 0.3, h - 0.13, [[x - 0.14, 0.018], [x + 0.14, 0.018]], '#ffc98a', { k: 2, surf: 40, n: 8 }); fit(x, h - 0.22, -hd + 0.2, { k: 0.9, r: 0.9, shape: 'globe', tint: WARM }); } }
}
// ── planks on angle iron, and what's been finished: jammers, cells, black boxes, coils, each with its tag ──
function boxshelves(c) {
  const { p, pbox, rod, lat, tube, K, hw, hd, h } = c, Y = [0.16, 0.78, 1.38, 1.94], O = wood('#8a6a45');
  for (const x of [-hw + 0.02, 0, hw - 0.02]) for (const z of [-hd + 0.02, hd - 0.02]) pbox(x - 0.02, x + 0.02, 0, h, z - 0.02, z + 0.02, STEEL, 0.8, null, METAL);
  for (const y of Y) for (let i = 0; i < 2; i++) pbox(-hw, hw, y - 0.03, y, -hd + i * hd + 0.003, -hd + (i + 1) * hd - 0.003, W0, 0.88 + 0.12 * hash(i, y), O, MATTE);
  const label = (x, y, z) => { tube([[x, y + 0.05, z], [x + 0.01, y, z + 0.012]], 0.0012, '#cfc4a0', 1, MATTE, 3); c.face([[x - 0.022, y - 0.07, z + 0.013], [x + 0.03, y - 0.07, z + 0.013], [x + 0.03, y, z + 0.013], [x - 0.022, y, z + 0.013]], [0, 0, 1], PAPER, 1, MATTE); };
  Y.forEach((y, r) => { const n = [4, 7, 9, 6][r], w = (p.w - 0.16) / n; for (let i = 0; i < n; i++) {
    const x = -hw + 0.08 + (i + 0.5) * w, k = hash(i * 7 + 1, r * 3 + 2), z = 0.02 + 0.05 * hash(i, r + 9); if (k > 0.93) continue;
    if (r === 0) { const a = w * 0.36; pbox(x - a, x + a, y, y + 0.36, -hd + 0.06, hd - 0.05, W0, 0.9, wood(i % 2 ? '#7d6646' : '#8d7450'), MATTE); for (const e of [-1, 1]) pbox(x + e * a * 0.8 - 0.02, x + e * a * 0.8 + 0.02, y, y + 0.365, hd - 0.052, hd - 0.04, IRON, 1, null, METAL); label(x, y + 0.24, hd - 0.04); }
    else if (r === 1) { // a jammer: a box, three coils on china, and its aerial folded down
      pbox(x - w * 0.36, x + w * 0.36, y, y + 0.2, -hd + 0.08, hd - 0.08, W0, 0.95, plateTex(['#4f5a52', '#5b5148', '#4c5258'][i % 3]), METAL); for (const e of [-1, 0, 1]) lat(x + e * w * 0.2, 0, [[0.03, y + 0.2], [0.022, y + 0.23], [0.026, y + 0.232], [0.026, y + 0.32], [0.02, y + 0.33], [0, y + 0.335]], e ? COPPER : CHINA, 1.05, 12); rod([x - w * 0.3, y + 0.21, hd - 0.1], [x + w * 0.3, y + 0.24, hd - 0.1], 0.004, BRASS, 1.1); dial(K, null, c, x + w * 0.16, y + 0.11, hd - 0.078, 0.036, k); pbox(x - w * 0.26, x - w * 0.12, y + 0.08, y + 0.13, hd - 0.08, hd - 0.062, RED, 1, null, SATIN); label(x - w * 0.05, y + 0.1, hd - 0.078); }
    else if (r === 2) { if (i % 3 === 0) { lat(x, z, [[0.06, y], [0.062, y + 0.02], [0.062, y + 0.26], [0.05, y + 0.28], [0.02, y + 0.285], [0.02, y + 0.31], [0, y + 0.31]], ['#7a3428', '#3e4c5a', '#6a6a3a'][i % 9 / 3 | 0], 1, 16); label(x, y + 0.16, z + 0.06); } else { pbox(x - w * 0.34, x + w * 0.34, y, y + 0.15 + 0.06 * k, z - 0.1, z + 0.1, '#17181a', 1, null, GLOSS); pbox(x - 0.012, x + 0.012, y + 0.05, y + 0.062, z + 0.1, z + 0.104, k > 0.5 ? '#d8582f' : '#50564f', k > 0.5 ? 1.8 : 1, null, SATIN); label(x + w * 0.2, y + 0.1, z + 0.102); } }
    else spool(c, 'x', z, y + 0.105, [[x - w * 0.36, 0.04], [x - w * 0.36, 0.1], [x - w * 0.3, 0.1], [x - w * 0.3, 0.082], [x + w * 0.3, 0.082], [x + w * 0.3, 0.1], [x + w * 0.36, 0.1], [x + w * 0.36, 0.04]], i % 2 ? '#8f4a28' : '#3a3c3e', { n: 14, k: 1.05, surf: i % 2 ? METAL : SATIN });
  } });
}

// ── the table everything gets put down on ── (`look.dress`: 'log' the watch's, 'search' the one you turn your pockets out on)
function worktable(c) {
  const { p, pbox, rod, tube, lat, K, hw, hd, h, flat, on } = c, O = wood('#8b6b47'), I = '#565b5e', t = h;
  for (let i = 0; i < 5; i++) pbox(-hw, hw, t - 0.06, t, -hd + i * p.d / 5 + 0.002, -hd + (i + 1) * p.d / 5 - 0.002, W0, 0.84 + 0.18 * hash(i, 4), O, MATTE);
  for (const x of [-hw + 0.12, hw - 0.12]) { for (const z of [-hd + 0.1, hd - 0.1]) { pbox(x - 0.04, x + 0.04, 0, t - 0.06, z - 0.006, z + 0.006, I, 1, null, METAL); pbox(x - 0.006, x + 0.006, 0, t - 0.06, z - 0.04, z + 0.04, I, 0.9, null, METAL); } rod([x, 0.2, -hd + 0.1], [x, t - 0.14, hd - 0.1], 0.012, I, 0.9); }
  if (p.dress === 'log') {
    // the log, open, its pencil on a string, and what a six-hour watch gets through
    for (const [a, b, e] of [[-0.2, 0.0, -1], [0.0, 0.2, 1]]) { c.face([[a, t + 0.012 + (e < 0 ? 0 : 0.012), -0.13], [b, t + 0.012 + (e < 0 ? 0.012 : 0), -0.13], [b, t + 0.012 + (e < 0 ? 0.012 : 0), 0.15], [a, t + 0.012 + (e < 0 ? 0 : 0.012), 0.15]], [0, 1, 0], PAPER, 1.05, MATTE); for (let i = 0; i < 11; i++) flat([[a + 0.02, -0.1 + i * 0.021], [a + (e < 0 ? 0.05 : 0.05 + 0.09 * hash(i, 3)), -0.1 + i * 0.021], [a + (e < 0 ? 0.05 : 0.05 + 0.09 * hash(i, 3)), -0.094 + i * 0.021], [a + 0.02, -0.094 + i * 0.021]], t + 0.0255, '#3a3a40', 1, MATTE); }
    pbox(-0.215, 0.215, t, t + 0.011, -0.145, 0.165, '#5a2f28', 1, null, SATIN); rod([0.24, t + 0.008, 0.02], [0.3, t + 0.008, 0.17], 0.0045, '#d9a441', 1, SATIN, 6); tube([[0.24, t + 0.008, 0.02], [0.33, t + 0.004, -0.08], [0.42, t + 0.004, -hd + 0.04]], 0.0018, '#cfc4a0', 1, MATTE, 3);
    mug(c, -0.42, t, 0.06, '#b7513f', true); mug(c, 0.62, t, -0.1, '#d8d2c0', false); tin(c, 0.78, t, 0.06, 0.05, 0.1, '#8a8f92'); for (let i = 0; i < 5; i++) rod([0.78 + 0.02 * Math.cos(i), t + 0.05, 0.06 + 0.02 * Math.sin(i)], [0.78 + 0.05 * Math.cos(i * 1.3), t + 0.19, 0.06 + 0.05 * Math.sin(i * 1.3)], 0.004, ['#d9a441', '#c0392b'][i % 2], 1, SATIN, 5);
    for (const e of [-1, 1]) { spool(c, 'z', -0.78 + e * 0.045, t + 0.05, [[-0.07, 0.028], [0.0, 0.034], [0.02, 0.044], [0.075, 0.046], [0.075, 0.036], [0.05, 0.036]], '#17181a', { n: 14, surf: SATIN }); disc(c, [-0.78 + e * 0.045, t + 0.05, 0.06], [0, 0, 1], 0.037, '#28344a', 1.4, 14, GLOSS); } pbox(-0.8, -0.76, t + 0.035, t + 0.065, -0.05, 0.03, '#17181a', 1, null, SATIN);
    return;
  }
  if (p.dress === 'search') {
    // a lip round it so nothing rolls off, and three trays
    for (const z of [-hd + 0.01, hd - 0.01]) pbox(-hw, hw, t, t + 0.03, z - 0.01, z + 0.01, STEEL, 1, null, METAL); for (const x of [-hw + 0.01, hw - 0.01]) pbox(x - 0.01, x + 0.01, t, t + 0.03, -hd, hd, STEEL, 1, null, METAL);
    [[-0.52, 'COIN'], [0.0, 'BLADES'], [0.52, '?']].forEach(([x, text], n) => { pbox(x - 0.2, x + 0.2, t, t + 0.008, -0.24, 0.12, '#7c8387', 1, null, METAL); for (const z of [-0.24, 0.12]) pbox(x - 0.2, x + 0.2, t, t + 0.045, z - 0.006, z + 0.006, '#7c8387', 1.1, null, METAL); for (const e of [-1, 1]) pbox(x + e * 0.2 - 0.006, x + e * 0.2 + 0.006, t, t + 0.045, -0.24, 0.12, '#7c8387', 0.95, null, METAL); plateOf(c, text, x, t + 0.024, 0.131, 0.018);
      if (n === 0) for (let i = 0; i < 14; i++) lat(x - 0.13 + 0.27 * hash(i, 1), -0.18 + 0.24 * hash(i, 2), [[0.012, t + 0.008], [0.012, t + 0.0105 + 0.004 * (i % 3)], [0, t + 0.0105 + 0.004 * (i % 3)]], i % 3 ? COPPER : '#b9bdc0', 1.1, 10);
      if (n === 1) for (let i = 0; i < 4; i++) { const a = x - 0.13 + i * 0.08; rod([a, t + 0.018, -0.16], [a + 0.01, t + 0.018, -0.05], 0.011, ['#5a3a28', '#1d1d1f', '#7a3428', '#c9b48a'][i], 1, SATIN, 6); c.face([[a + 0.002, t + 0.016, -0.05], [a + 0.022, t + 0.016, -0.05], [a + 0.016, t + 0.016, 0.06 + 0.03 * hash(i, 5)], [a + 0.008, t + 0.016, 0.05]], [0, 1, 0], '#c3c8cc', 1.2, METAL); }
      if (n === 2) { pbox(x - 0.1, x - 0.02, t + 0.008, t + 0.05, -0.14, -0.03, '#3a5a4a', 1, null, SATIN); K.ball(...c.P(x + 0.07, 0, -0.08).slice(0, 2), t + 0.035, 0.026, '#d8d2c0', 1.1, 12, GLOSS); K.ball(...c.P(x + 0.07, 0, -0.058).slice(0, 2), t + 0.04, 0.011, '#3f6a8a', 1.1, 10, GLOSS); } });
    lat(hw - 0.16, -0.28, [[0.06, t], [0.062, t + 0.02], [0.02, t + 0.03], [0.012, t + 0.2], [0, t + 0.2]], BRASS, 1, 16); mug(c, -hw + 0.13, t, 0.3, '#6f8f9a', true);
    return;
  }
  pbox(-hw + 0.1, hw - 0.1, 0.24, 0.27, -hd + 0.12, hd - 0.12, W0, 0.72, O, MATTE);
  for (let i = 0; i < 4; i++) { const x = -hw + 0.4 + i * 0.66; if (i === 2) { lat(x, 0.05, [[0.12, 0.27], [0.13, 0.42], [0.125, 0.55], [0, 0.55]], '#4d5a4e', 1, 16); continue; } pbox(x - 0.24, x + 0.24, 0.27, 0.5 + 0.1 * hash(i, 8), -0.24, 0.22, W0, 0.8, wood(i ? '#7d6646' : '#94784f'), MATTE); }
  // the front half of a camera drone: its nose, its one good eye, and what was behind them hanging out of it
  const X = -0.72, Z = -0.08, y = t + 0.17; spool(c, 'x', Z, y, [[X - 0.36, 0.0], [X - 0.34, 0.07], [X - 0.26, 0.125], [X - 0.1, 0.15], [X + 0.16, 0.15]], '#c9cdd0', { n: 22, surf: SATIN }); spool(c, 'x', Z, y, [[X + 0.16, 0.15], [X + 0.15, 0.13], [X + 0.02, 0.12]], '#2b2d30', { n: 22 });
  disc(c, [X - 0.355, y, Z], [-1, 0, 0], 0.05, '#0c0f14', 1, 16, GLOSS); spool(c, 'x', Z, y, [[X - 0.37, 0.052], [X - 0.33, 0.06]], '#33373b', { n: 18 }); disc(c, [X - 0.36, y + 0.012, Z + 0.012], [-1, 0, 0], 0.014, '#7f2a22', 1.4, 10, GLOSS);
  for (const e of [-1, 1]) { rod([X, y, Z + e * 0.14], [X + 0.03, y + 0.05, Z + e * 0.4], 0.02, '#c9cdd0', 0.95, SATIN, 8); if (e > 0) tube(Array.from({ length: 19 }, (_, i) => [X + 0.03 + Math.cos(i / 18 * TAU) * 0.14, y + 0.06, Z + 0.46 + Math.sin(i / 18 * TAU) * 0.14]), 0.012, '#2b2d30', 1, SATIN, 6); }
  for (let i = 0; i < 9; i++) { const g = i * 2.1, a = [X + 0.12, y + Math.cos(g) * 0.09, Z + Math.sin(g) * 0.09]; tube([a, [X + 0.26 + 0.05 * hash(i, 1), a[1] + 0.02, a[2] * 1.4 + Z * -0.4], [X + 0.34 + 0.16 * hash(i, 2), t + 0.012, Z + (hash(i, 3) - 0.5) * 0.5]], 0.0045, ['#b5402e', '#d0a63a', '#3f6a8a', '#5a8a4a', '#d8d4c8'][i % 5], 1, SATIN, 5); }
  for (const x of [X - 0.18, X + 0.08]) pbox(x - 0.03, x + 0.03, t, t + 0.05, Z - 0.12, Z + 0.12, W0, 0.9, wood('#a98a5e'), MATTE);
  // six screwdrivers, no two alike, on a rag
  flat([[0.16, 0.16], [0.86, 0.12], [0.9, 0.5], [0.2, 0.52]], t + 0.003, '#8a4a3c', 1, MATTE); for (let i = 0; i < 6; i++) { const x = 0.25 + i * 0.115, l = 0.13 + 0.09 * hash(i, 6), z = 0.2 + 0.02 * hash(i, 7); rod([x, t + 0.018, z], [x + 0.004, t + 0.018, z + 0.1], 0.014, ['#c0392b', '#d9a441', '#3d5a40', '#2c3e50', '#a0703c', '#1d1d1f'][i], 1.05, SATIN, 8); rod([x + 0.004, t + 0.016, z + 0.1], [x + 0.008, t + 0.012, z + 0.1 + l], 0.0035, STEEL, 1.2, METAL, 5); }
  // the coil somebody's halfway through winding, and the sandwich
  rod([0.3, t + 0.09, -0.34], [0.86, t + 0.09, -0.34], 0.008, STEEL, 1.1); for (const x of [0.3, 0.86]) pbox(x - 0.012, x + 0.012, t, t + 0.11, -0.4, -0.28, W0, 1, wood('#a98a5e'), MATTE); spool(c, 'x', -0.34, t + 0.09, [[0.36, 0.055], [0.36, 0.0], [0.36, 0.055], [0.8, 0.055], [0.8, 0]], '#e2d9c0', { n: 16, surf: MATTE }); spool(c, 'x', -0.34, t + 0.09, [[0.37, 0.06], [0.6, 0.06]], COPPER, { n: 16, k: 1.15 }); sag(c, [0.6, t + 0.15, -0.34], [0.98, t + 0.01, -0.1], 0.02, 0.002, COPPER, 8);
  lat(1.12, 0.16, [[0, t + 0.004], [0.09, t + 0.006], [0.115, t + 0.018], [0.117, t + 0.02], [0.09, t + 0.012], [0, t + 0.01]], '#e4e0d2', 1.05, 20); pbox(1.06, 1.18, t + 0.012, t + 0.034, 0.1, 0.21, '#c89a5a', 1, null, MATTE); pbox(1.063, 1.177, t + 0.034, t + 0.044, 0.103, 0.207, '#6f8a3e', 1, null, MATTE); pbox(1.06, 1.18, t + 0.044, t + 0.066, 0.102, 0.212, '#c08e4e', 1.05, null, MATTE);
  mug(c, 1.1, t, -0.42, '#6f8f9a', true); papers(c, -0.1, t, 0.42, 0.21, 0.297, 5, 0.12); tin(c, 0.05, t, -0.42, 0.045, 0.1, '#8a8f92'); void K; void on;
}

export const QUARTERS_FORMS = Object.freeze({ worktable, floorlamp, pegchair, cagecounter, boxshelves, ironbed, messtable, ironrange, coathooks, railtruck });
