// THE LUCKY BASTARD'S NEON: the signs on the casino's 1930s front, registered with the neon kit.
//
// Two signs. The pylon carries the name stacked down its face, a horseshoe at the top, LUCKY in
// magenta and BASTARD in gold. Each letter is its own tube (`L0`..`L4`, `B0`..`B6`), so the arm can
// kill one for a flicker; the B of BASTARD has been dead for years. The marquee carries a flat
// lightbox band with what's inside.
//
// docs/proposals/lucky-bastard.md is the plan this was built for.
import { registerNeonArt } from './neon-kit.js';

export const LB_PINK = '#ff3e8a';
export const LB_GOLD = '#ffc24a';
const DECO = 'Limelight,"Poiret One",Georgia,serif';

// The pylon sign: 1 wide by 3 tall.
registerNeonArt('casino.luckybastard', (pen) => {
  pen.board((g, X, Y, S, shade) => {
    g.fillStyle = shade('#221a20'); g.fillRect(0, 0, X(1), Y(1));
    // a stepped deco border, chipped at the foot
    g.strokeStyle = shade('#6a6248'); g.lineWidth = S * 0.035;
    g.strokeRect(X(0.06), Y(0.02), X(0.88), Y(0.96));
    g.lineWidth = S * 0.015; g.strokeRect(X(0.13), Y(0.045), X(0.74), Y(0.91));
    g.fillStyle = shade('#3a3026');
    g.fillRect(X(0.06), Y(0.90), X(0.22), Y(0.08));   // the rust where the border came away
  });
  // the horseshoe, points down, with its nail holes
  const hs = [];
  // y runs down and the sign is three times as tall as it's wide, so the arc's y radius is a third
  for (let i = 0; i <= 20; i++) { const a = Math.PI * (0.8 + 1.4 * i / 20); hs.push([0.5 + Math.cos(a) * 0.3, 0.16 + Math.sin(a) * 0.1]); }
  pen.tube(hs, { color: LB_GOLD, w: 0.05, smooth: true, id: 'shoe' });
  for (const k of [3, 7, 13, 17]) pen.pad(hs[k][0], hs[k][1] + 0.005, 0.02, { color: LB_GOLD, w: 0.02 });
  // LUCKY, then BASTARD, one letter to a line
  [...'LUCKY'].forEach((ch, i) => pen.text(ch, 0.5, 0.265 + i * 0.062, { size: 0.058, face: DECO, color: LB_PINK, w: 0.03, maxW: 0.7, id: 'L' + i }));
  pen.tube([[0.25, 0.58], [0.75, 0.58]], { color: LB_GOLD, w: 0.025, id: 'rule' });
  [...'BASTARD'].forEach((ch, i) => pen.text(ch, 0.5, 0.625 + i * 0.047, { size: 0.044, face: DECO, color: LB_GOLD, color2: LB_PINK, w: 0.028, maxW: 0.66, id: 'B' + i }));
}, { w: 256, h: 768 });

// The blade: a tall board with a round top, standing out from the front. One face says CASINO
// down it; the other says 幸運混蛋, "lucky bastard", for the half of Marrow Street that reads it.
// The canvas is the blade's face, round top included (BLADE_ASPECT wide to tall), so the arm's
// stepped head and the painted arc meet.
export const BLADE_ASPECT = 256 / 832;
const HANZI = '"Microsoft YaHei","PingFang SC","Noto Sans CJK SC","Source Han Sans SC",SimHei,sans-serif';
function bladeBoard(pen) {
  pen.board((g, X, Y, S, shade) => {
    const r = X(0.5), shape = (inset) => {
      g.beginPath();
      g.moveTo(X(0) + inset, Y(1) - inset);
      g.lineTo(X(0) + inset, r);
      g.arc(X(0.5), r, r - inset, Math.PI, 0);
      g.lineTo(X(1) - inset, Y(1) - inset);
      g.closePath();
    };
    shape(0); g.fillStyle = shade('#6a6248'); g.fill();
    shape(S * 0.05); g.fillStyle = shade('#241820'); g.fill();
    shape(S * 0.09); g.lineWidth = S * 0.012; g.strokeStyle = shade('#8a7a4a'); g.stroke();
    g.fillStyle = shade('#3a3026'); g.fillRect(X(0.05), Y(0.93), X(0.3), Y(0.06));   // rust at the foot
  });
  // the round top traced in tube, inside the border
  const arc = [];
  for (let i = 0; i <= 16; i++) { const a = Math.PI + Math.PI * i / 16; arc.push([0.5 + Math.cos(a) * 0.36, 0.154 + Math.sin(a) * 0.36 * BLADE_ASPECT]); }
  pen.tube(arc, { color: LB_GOLD, w: 0.035, smooth: true, id: 'arc' });
}
registerNeonArt('casino.blade.en', (pen) => {
  bladeBoard(pen);
  [...'CASINO'].forEach((ch, i) => pen.text(ch, 0.5, 0.25 + i * 0.122, { size: 0.105, face: DECO, color: LB_PINK, w: 0.04, maxW: 0.62, id: 'C' + i }));
}, { w: 256, h: 832 });
registerNeonArt('casino.blade.zh', (pen) => {
  bladeBoard(pen);
  [...'幸運混蛋'].forEach((ch, i) => pen.text(ch, 0.5, 0.29 + i * 0.172, { size: 0.15, face: HANZI, color: LB_PINK, color2: LB_GOLD, w: 0.04, maxW: 0.7, id: 'Z' + i }));
}, { w: 256, h: 832 });

// The marquee band: a long lightbox. The letters are painted on the glass, not bent.
registerNeonArt('casino.marquee', (pen) => {
  pen.board((g, X, Y, S, shade) => {
    g.fillStyle = shade('#2a2018'); g.fillRect(0, 0, X(1), Y(1));
    g.fillStyle = pen.lit ? 'rgba(250,232,196,1)' : shade('#bfb092'); g.fillRect(X(0.02), Y(0.12), X(0.96), Y(0.76));
    g.fillStyle = 'rgba(90,70,40,0.25)'; g.fillRect(X(0.62), Y(0.12), X(0.1), Y(0.76));   // a water stain behind the glass
    g.fillStyle = pen.lit ? '#2a1418' : shade('#3a2a24');
    g.font = Math.round(Y(0.5)) + 'px ' + DECO; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('POKER  •  SLOTS  •  THE BOOK', X(0.5), Y(0.52), X(0.9));
  });
  pen.tube([[0.01, 0.06], [0.99, 0.06]], { color: LB_PINK, w: 0.02, id: 'top' });
  pen.tube([[0.01, 0.94], [0.99, 0.94]], { color: LB_PINK, w: 0.02, id: 'foot' });
}, { w: 1024, h: 128 });
