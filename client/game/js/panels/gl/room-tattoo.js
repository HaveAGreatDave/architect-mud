// A TATTOO PARLOUR'S FITTINGS for the Room Stage. No Regerts (zone_regerts_room) is the first drawn with them.
//
// Each form is drawn in the piece's own frame, as every fitting is (gl/room-fittings.js): x along its width,
// y up from the floor, z from its back (-d/2) to its front (+d/2).
//
//   tattoochair  a black vinyl recliner on a chrome pedestal, laid along its depth: headrest at the back, foot
//                rest at the front, padded arm boards out either side and a roll of couch paper down it
//   artiststool  a round saddle stool on five castors with a gas lift, where the artist sits
//   inkstation   a steel trolley: a tray of ink caps in every colour, a coil machine and a rotary laid on film,
//                the power supply with its red readout, the clip cord, a rinse cup, gloves, and a foot pedal
//                on the floor on its cable
import { MAT } from './ballpark-mesh.js';

const { GLOSS, METAL, SATIN, MATTE } = MAT;
const VINYL = '#141215', CHROME = '#c4c8cc', STEEL = '#8e9398';
const INKS = ['#0c0c0e', '#0c0c0e', '#b81e2a', '#e8c02a', '#2a8a3a', '#2a4ec8', '#7a2a9a', '#e86a1a', '#f2efe4', '#3a2418'];

export const TATTOO_FORMS = {
  tattoochair(c) {
    const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h;
    const seatY = h * 0.66, pad = 0.09;
    // the pedestal: a chrome column on a round black foot, the base plate scuffed
    pbox(-0.26, 0.26, 0, 0.03, -0.3, 0.3, '#1c1c1e', 0.9, null, METAL);
    c.rod(F.P(0, 0.03, 0), F.P(0, seatY - 0.05, 0), 0.055, CHROME, 1, METAL, 10);
    pbox(-0.2, 0.2, seatY - 0.06, seatY - 0.02, -0.5, 0.5, STEEL, 0.9, null, METAL);
    // the couch in three sections: back raised at the head, seat flat, leg rest dropping a little
    const back = -hd + 0.1, seat0 = -hd * 0.25, seat1 = hd * 0.35;
    pbox(-hw + 0.06, hw - 0.06, seatY - 0.02, seatY + pad, seat0, seat1, VINYL, 1, null, SATIN);
    // the back rest, tilted up from the seat: padded rolls side by side, as a buttoned vinyl back is
    const rolls = 5, rr = (p.w - 0.12) / rolls / 2, topY = seatY + 0.4;
    for (let i = 0; i < rolls; i++) {
      const x = -hw + 0.06 + rr * (2 * i + 1);
      c.rod(F.P(x, seatY + pad * 0.5, seat0 + 0.02), F.P(x, topY, back), rr * 1.05, VINYL, 1, SATIN, 8);
    }
    // the steel frame under it, and the head cushion at its top
    c.rod(F.P(0, seatY - 0.04, seat0), F.P(0, topY - 0.08, back + 0.06), 0.03, STEEL, 0.9, METAL, 6);
    c.rod(F.P(-0.15, topY + 0.04, back - 0.02), F.P(0.15, topY + 0.04, back - 0.02), 0.06, '#1e1a1e', 1, SATIN, 10);
    pbox(-hw + 0.06, hw - 0.06, seatY - 0.09, seatY + pad - 0.06, seat1, hd - 0.02, VINYL, 1, null, SATIN);
    // the piping: a red welt round the seat, the one bit of colour
    for (const x of [-hw + 0.058, hw - 0.062]) pbox(x, x + 0.004, seatY + pad - 0.012, seatY + pad, seat0, seat1, '#8a1a22', 1, null, GLOSS);
    // the paper roll down the middle, white with a torn end over the leg rest
    pbox(-0.22, 0.22, seatY + pad, seatY + pad + 0.003, seat0, hd - 0.15 - r() * 0.15, '#eeece4', 1, null, MATTE);
    c.rod(F.P(-0.25, topY + 0.14, -hd + 0.03), F.P(0.25, topY + 0.14, -hd + 0.03), 0.05, '#eeece4', 1, MATTE, 10);
    // the arm boards out either side on chrome arms, padded, at a forearm's height
    for (const s of [-1, 1]) {
      const x = s * (hw + 0.1);
      c.rod(F.P(s * (hw - 0.08), seatY, -0.05), F.P(x, seatY + 0.12, -0.05), 0.016, CHROME, 1, METAL, 6);
      pbox(x - 0.075, x + 0.075, seatY + 0.12, seatY + 0.18, -0.4, 0.22, VINYL, 1, null, SATIN);
    }
    // a split in the vinyl taped with gaffer, because it's that kind of shop
    pbox(-0.1, 0.06, seatY + pad + 0.001, seatY + pad + 0.004, seat1 + 0.05, seat1 + 0.12, '#2a2a2c', 1, null, MATTE);
  },

  artiststool(c) {
    const { F, p, r } = c, { pbox } = F, h = p.h;
    // five castors and their legs
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 2 / 5 + r() * 0.2, x = Math.sin(a) * 0.24, z = Math.cos(a) * 0.24;
      c.rod(F.P(0, 0.08, 0), F.P(x, 0.05, z), 0.015, '#1c1c1e', 1, METAL, 5);
      pbox(x - 0.025, x + 0.025, 0, 0.05, z - 0.025, z + 0.025, '#2a2a2c', 1, null, MATTE);
    }
    // the gas lift and its shroud
    c.rod(F.P(0, 0.08, 0), F.P(0, h - 0.08, 0), 0.025, CHROME, 1, METAL, 8);
    c.rod(F.P(0, 0.08, 0), F.P(0, h * 0.45, 0), 0.035, '#1c1c1e', 0.9, SATIN, 8);
    // the saddle: a round black pad, split and taped at the edge
    c.rod(F.P(0, h - 0.08, 0), F.P(0, h, 0), 0.19, VINYL, 1, SATIN, 14);
    pbox(0.1, 0.17, h - 0.002, h + 0.002, -0.03, 0.04, '#3a3a3c', 1, null, MATTE);
    // the ring foot rest
    for (let i = 0; i < 8; i++) {
      const a0 = i * Math.PI / 4, a1 = (i + 1) * Math.PI / 4;
      c.rod(F.P(Math.sin(a0) * 0.17, 0.26, Math.cos(a0) * 0.17), F.P(Math.sin(a1) * 0.17, 0.26, Math.cos(a1) * 0.17), 0.008, CHROME, 1, METAL, 4);
    }
  },

  inkstation(c) {
    const { F, p, r } = c, { pbox } = F, hw = p.w / 2, hd = p.d / 2, h = p.h;
    // the trolley: four posts on castors, a lower shelf and the working tray, all steel
    for (const x of [-hw + 0.02, hw - 0.04]) for (const z of [-hd + 0.02, hd - 0.04]) {
      pbox(x, x + 0.02, 0.05, h, z, z + 0.02, STEEL, 1, null, METAL);
      pbox(x - 0.01, x + 0.03, 0, 0.05, z - 0.01, z + 0.03, '#1c1c1e', 1, null, MATTE);
    }
    pbox(-hw, hw, 0.3, 0.32, -hd, hd, STEEL, 0.9, null, METAL);
    pbox(-hw, hw, h - 0.02, h, -hd, hd, '#b8bcc0', 1, null, METAL);
    // cling film over the tray, faintly blue
    pbox(-hw + 0.02, hw - 0.02, h, h + 0.002, -hd + 0.02, hd - 0.02, '#9ab8c8', 0.9, null, GLOSS);
    // the ink caps in a block of clear stand, a cap of each colour; some bottles behind them
    const n = 7;
    for (let i = 0; i < n; i++) {
      const x = -hw + 0.06 + i * 0.035, col = INKS[(i + Math.floor(r() * 3)) % INKS.length];
      c.rod(F.P(x, h, hd - 0.08), F.P(x, h + 0.025, hd - 0.08), 0.011, col, 1.05, GLOSS, 6);
    }
    for (let i = 0; i < 5; i++) {
      const x = -hw + 0.07 + i * 0.05, col = INKS[(i * 3 + 1) % INKS.length];
      c.rod(F.P(x, h, -hd + 0.06), F.P(x, h + 0.11, -hd + 0.06), 0.018, '#1c1c1e', 1, GLOSS, 6);
      c.rod(F.P(x, h + 0.11, -hd + 0.06), F.P(x, h + 0.13, -hd + 0.06), 0.012, col, 1, GLOSS, 6);
    }
    // the coil machine laid on the film: frame, two coils, the tube and grip
    const mx = hw * 0.25, mz = 0.02;
    pbox(mx - 0.03, mx + 0.03, h + 0.002, h + 0.05, mz - 0.02, mz + 0.03, '#2a2a2e', 1, null, METAL);
    for (const dz of [-0.008, 0.016]) c.rod(F.P(mx - 0.012, h + 0.05, mz + dz), F.P(mx - 0.012, h + 0.085, mz + dz), 0.011, '#b8862a', 1.05, GLOSS, 8);
    c.rod(F.P(mx + 0.02, h + 0.01, mz), F.P(mx + 0.02, h + 0.012, mz + 0.14), 0.012, CHROME, 1, METAL, 6);
    c.rod(F.P(mx + 0.02, h + 0.012, mz + 0.06), F.P(mx + 0.02, h + 0.012, mz + 0.11), 0.016, '#2a2a2e', 1, SATIN, 8);
    // a rotary pen beside it
    c.rod(F.P(mx + 0.08, h + 0.012, mz - 0.04), F.P(mx + 0.1, h + 0.012, mz + 0.1), 0.013, '#5a2a8a', 1, GLOSS, 8);
    // the power supply: a black box with its red readout, and the clip cord to the machine
    const px = hw - 0.12;
    pbox(px - 0.07, px + 0.07, h, h + 0.05, -hd + 0.03, -hd + 0.12, '#141416', 1, null, SATIN);
    pbox(px - 0.045, px + 0.01, h + 0.018, h + 0.038, -hd + 0.12, -hd + 0.122, '#ff2a1a', 1.8, null, GLOSS);
    c.rod(F.P(px, h + 0.02, -hd + 0.12), F.P(mx + 0.04, h + 0.03, mz - 0.02), 0.004, '#c83a2a', 1, SATIN, 4);
    // a rinse cup, a box of black gloves, a roll of paper towel
    c.rod(F.P(-hw + 0.08, h, -0.02), F.P(-hw + 0.08, h + 0.07, -0.02), 0.03, '#d8dce0', 0.9, GLOSS, 8);
    pbox(-hw + 0.03, -hw + 0.2, 0.32, 0.4, -hd + 0.04, -hd + 0.16, '#1c1c1e', 1, null, MATTE);
    c.rod(F.P(0, 0.32, hd - 0.1), F.P(0, 0.42, hd - 0.1), 0.06, '#eeece4', 1, MATTE, 10);
    // the foot pedal on the floor, out front, on its cable
    pbox(-0.06, 0.06, 0, 0.04, hd + 0.12, hd + 0.3, '#2a2a2e', 1, null, METAL);
    c.rod(F.P(0, 0.02, hd + 0.12), F.P(hw - 0.03, 0.3, hd - 0.03), 0.004, '#1c1c1e', 1, SATIN, 4);
  },
};
