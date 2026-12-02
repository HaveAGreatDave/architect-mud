// GLASS 2 · THE VOLUME STAGE'S PIECES. A chroma cyclorama for a stage that can show any place
// (docs/proposals/ksab-volume-stage.md): a wall that curves into the floor so there's no corner to see.
// What it shows is client/shared/stage-dress.js laying an environment's pieces in front of it; with
// none loaded it's the bare green.
import { MAT } from './ballpark-mesh.js';

const num = (v, d) => (Number.isFinite(+v) && v !== '' && v != null ? +v : d);
const F = (k, label, type = 'number') => ({ k, label, type });

export function volumePieces() {
  return {
    cyc: {
      label: 'Green screen cyclorama (curved, no corners)',
      fields: [F('w', 'Width'), F('h', 'Height'), F('r', 'Curve radius'), F('yaw', 'Facing (°)'), F('colour', 'Colour', 'text')],
      make: { at: [0, 9.6], yaw: 180, w: 14, h: 6, r: 1.4 },
      draw(K, p) {
        const w = num(p.w, 14), h = num(p.h, 6), r = Math.min(num(p.r, 1.4), h - 0.2), a = (num(p.yaw, 180)) * Math.PI / 180;
        const fu = Math.sin(a), fv = Math.cos(a), fr = K.frame(p.at[0], p.at[1], fu, fv), col = K.C(p.colour || '#36b04c', 1.05);
        // the cove: a quarter circle from the floor, r out in front, up into the wall, in strips across
        const N = 10, pt = (i) => { const t = Math.PI * (1.5 - 0.5 * i / N); return [r + r * Math.cos(t), r + r * Math.sin(t)]; };
        for (let i = 0; i < N; i++) {
          const [z0, y0] = pt(i), [z1, y1] = pt(i + 1), tm = Math.PI * (1.5 - 0.5 * (i + 0.5) / N);
          K.quad(K.solid, [fr.P(-w / 2, y0 + 0.002, z0), fr.P(w / 2, y0 + 0.002, z0), fr.P(w / 2, y1 + 0.002, z1), fr.P(-w / 2, y1 + 0.002, z1)], fr.N(0, -Math.sin(tm), -Math.cos(tm)), col, MAT.SATIN, null, true);
        }
        // the flat wall above it
        fr.front(K.solid, -w / 2, w / 2, r, h, 0, col, MAT.SATIN);
        // the floor in front of the cove, the same green, out to where the cameras stand
        K.quad(K.solid, [fr.P(-w / 2, 0.003, r + 4.5), fr.P(w / 2, 0.003, r + 4.5), fr.P(w / 2, 0.003, r), fr.P(-w / 2, 0.003, r)], fr.N(0, 1, 0), col, MAT.SATIN, null, true);
      },
    },
  };
}
