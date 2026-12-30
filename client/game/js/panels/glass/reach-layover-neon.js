// The Layover's neon: the artwork of every sign on the Reach's motel, drawn with the neon kit.
//
// The arm (models/reach-layover.js) hangs these with `bakeNeonArt(id, night, dead, aspect)`; this file only
// says what each looks like. The building says LAYOVER once, on the roadside pylon. Everything else on it is
// the trade: MOTEL on the roof, VACANCY under that with its C long dead, and OFFICE, ICE and a room key.
//
// Colours as the rest of the Reach: amber the warm western one, cyan the circuit, magenta the accent.
import { registerNeonArt } from './neon-kit.js';

const AMBER = '#ff9526', CYAN = '#38e4ff', MAGENTA = '#ff3fb4', GOLD = '#ffb347', PALE = '#bff6ff';
const WESTERN = 'Rye,Playbill,"Rockwell Extra Bold","Bookman Old Style",Rockwell,Georgia,serif';
const ROUND = '"Varela Round","Arial Rounded MT Bold","Segoe UI",sans-serif';

// The enamelled steel every board is painted on: a dark ground, a rust bloom at the seams, a paler edge.
function steel(pen, ground = '#1b1518', edge = '#6a4a34', bulbs = null) {
  pen.board((g, X, Y, S, shade) => {
    g.fillStyle = shade(ground); g.fillRect(0, 0, X(1), Y(1));
    for (let i = 0; i < 26; i++) {   // rust, running down from the top edge and the fixings
      const x = ((i * 0.381) % 1), h = 0.08 + ((i * 0.617) % 1) * 0.4;
      const gr = g.createLinearGradient(0, 0, 0, Y(h));
      gr.addColorStop(0, shade('#7a4526', 0.42)); gr.addColorStop(1, shade('#7a4526', 0));
      g.fillStyle = gr; g.fillRect(X(x), 0, Math.max(1, S * (0.006 + ((i * 0.23) % 1) * 0.02)), Y(h));
    }
    g.lineWidth = S * 0.05; g.strokeStyle = shade(edge); g.strokeRect(0, 0, X(1), Y(1));
    if (bulbs) {   // a run of bulbs round the edge, as a roadside sign has
      const n = bulbs, m = Math.max(3, Math.round(n * Y(1) / X(1))), e = S * 0.055, r = S * 0.021;
      const at = [];
      for (let i = 0; i <= n; i++) for (const y of [e, Y(1) - e]) at.push([e + (X(1) - 2 * e) * i / n, y]);
      for (let i = 1; i < m; i++) for (const x of [e, X(1) - e]) at.push([x, e + (Y(1) - 2 * e) * i / m]);
      for (const [i, [x, y]] of at.entries()) {
        const out = i % 11 === 7;   // a few have gone
        if (pen.lit && !out) { g.fillStyle = 'rgba(255,190,96,0.30)'; g.beginPath(); g.arc(x, y, r * 2.3, 0, 7); g.fill(); }
        g.fillStyle = pen.lit && !out ? '#fff0c8' : shade('#cfc3a2'); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      }
    }
  });
}

// ── THE PYLON ──
// The name, on the wide cabinet: western capitals running amber into cyan, a circuit trace underlining them.
registerNeonArt('reach.layover', (pen) => {
  steel(pen, '#20161a', '#7d5636', 26);
  pen.text('LAYOVER', 0.5, 0.455, { size: 0.60, face: WESTERN, color: AMBER, color2: CYAN, run: [0.36, 0.74], w: 0.024, maxW: 0.84, id: 'name' });
  pen.tube([[0.10, 0.83], [0.30, 0.83], [0.34, 0.77], [0.60, 0.77], [0.64, 0.83], [0.90, 0.83]], { color: CYAN, w: 0.016 });
  for (const [x, y] of [[0.10, 0.83], [0.90, 0.83]]) pen.pad(x, y, 0.011, { color: CYAN, w: 0.014 });
}, { w: 1024, h: 384 });

// The crown above it: a crescent moon, stars, and a saguaro asleep under them.
registerNeonArt('reach.layover.moon', (pen) => {
  steel(pen, '#141626', '#7d5636');
  const moon = [];
  for (let i = 0; i <= 20; i++) { const a = -2.0 + i / 20 * 4.3; moon.push([0.44 - Math.cos(a) * 0.30, 0.46 + Math.sin(a) * 0.33]); }
  for (let i = 0; i <= 16; i++) { const a = 2.16 - i / 16 * 4.0; moon.push([0.55 - Math.cos(a) * 0.235, 0.41 + Math.sin(a) * 0.27]); }
  pen.glow(moon, { color: GOLD, a: 0.34 });
  pen.tube(moon, { color: GOLD, w: 0.030, closed: true });
  for (const [x, y, r] of [[0.68, 0.24, 0.085], [0.83, 0.47, 0.055], [0.62, 0.50, 0.040]]) {
    const p = [];
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? 0.42 : 1; p.push([x + Math.cos(a) * r * k, y + Math.sin(a) * r * k]); }
    pen.tube(p, { color: CYAN, w: 0.018, closed: true });
  }
  pen.tube([[0.74, 0.92], [0.74, 0.66], [0.78, 0.62], [0.82, 0.66], [0.82, 0.92]], { color: '#5df08a', w: 0.022, smooth: true });   // the saguaro
  pen.tube([[0.74, 0.82], [0.66, 0.82], [0.65, 0.72]], { color: '#5df08a', w: 0.020, smooth: true });
  pen.tube([[0.82, 0.86], [0.90, 0.86], [0.91, 0.75]], { color: '#5df08a', w: 0.020, smooth: true });
  pen.tube([[0.08, 0.93], [0.94, 0.93]], { color: AMBER, w: 0.016 });
}, { w: 512, h: 384 });

// The small board under the name.
registerNeonArt('reach.layover.sleep', (pen) => {
  steel(pen, '#20161a', '#7d5636');
  pen.text('SLEEP IT OFF', 0.5, 0.53, { size: 0.58, face: ROUND, color: MAGENTA, w: 0.055, maxW: 0.86, track: 0.05 });
}, { w: 768, h: 160 });

// ── THE ROOF ──
// MOTEL, in amber box letters: each its own painted tray with a double run of tube, inside a circuit border.
registerNeonArt('reach.layover.motel', (pen) => {
  steel(pen, '#17131a', '#6a4a34');
  pen.board((g, X, Y, S, shade) => {
    for (let i = 0; i < 5; i++) { g.fillStyle = shade(pen.lit ? '#6a3208' : '#7c4a22'); g.fillRect(X(0.066 + i * 0.176), Y(0.17), X(0.158), Y(0.66)); g.lineWidth = S * 0.02; g.strokeStyle = shade('#a86a34'); g.strokeRect(X(0.066 + i * 0.176), Y(0.17), X(0.158), Y(0.66)); }
  });
  if (pen.lit) for (let i = 0; i < 5; i++) { const x = 0.066 + i * 0.176; pen.glow([[x, 0.17], [x + 0.158, 0.17], [x + 0.158, 0.83], [x, 0.83]], { color: AMBER, a: 0.30, edge: 0.02 }); }
  [...'MOTEL'].forEach((ch, i) => pen.text(ch, 0.145 + i * 0.176, 0.515, { size: 0.60, face: WESTERN, color: AMBER, w: 0.034, maxW: 0.125, id: 'm' + i }));
  pen.tube([[0.5, 0.075], [0.035, 0.075], [0.035, 0.925], [0.36, 0.925]], { color: CYAN, w: 0.016 });
  pen.tube([[0.60, 0.075], [0.965, 0.075], [0.965, 0.925], [0.46, 0.925]], { color: CYAN, w: 0.016 });
  for (const [x, y] of [[0.5, 0.075], [0.60, 0.075], [0.36, 0.925], [0.46, 0.925]]) pen.pad(x, y, 0.010, { color: CYAN, w: 0.012 });
}, { w: 1024, h: 340 });
// VACANCY, with its C dead: always sent `dead: 'v:2'`, so the letter is there in the glass and never lights.
registerNeonArt('reach.layover.vacancy', (pen) => {
  steel(pen, '#17131a', '#6a4a34');
  pen.text('VACANCY', 0.5, 0.53, { size: 0.62, face: ROUND, color: '#ff5a86', w: 0.055, maxW: 0.84, track: 0.10, id: 'v' });
}, { w: 640, h: 150 });

// ── THE OFFICE AND THE ICE ──
registerNeonArt('reach.layover.office', (pen) => {
  steel(pen, '#20161a', '#7d5636');
  pen.text('OFFICE', 0.44, 0.53, { size: 0.60, face: WESTERN, color: GOLD, w: 0.040, maxW: 0.66 });
  pen.tube([[0.81, 0.22], [0.92, 0.50], [0.81, 0.78]], { color: CYAN, w: 0.045 });
}, { w: 512, h: 170 });
// The room key, on a holo screen in the office window: a cyan panel, scan lines, a key on its tag.
registerNeonArt('reach.layover.key', (pen) => {
  pen.board((g, X, Y, S, shade) => {
    g.fillStyle = shade('#1c2024'); g.fillRect(0, 0, X(1), Y(1));
    if (pen.lit) {
      const gr = g.createLinearGradient(0, 0, 0, Y(1));
      gr.addColorStop(0, 'rgba(40,200,240,0.50)'); gr.addColorStop(1, 'rgba(120,40,140,0.42)');
      g.fillStyle = gr; g.fillRect(X(0.06), Y(0.05), X(0.88), Y(0.9));
      g.fillStyle = 'rgba(180,250,255,0.10)';
      for (let y = 0.06; y < 0.95; y += 0.035) g.fillRect(X(0.06), Y(y), X(0.88), Math.max(1, Y(0.008)));
    } else { g.fillStyle = shade('#283038'); g.fillRect(X(0.06), Y(0.05), X(0.88), Y(0.9)); }
  });
  pen.ring(0.5, 0.27, 0.17, { color: PALE, w: 0.028 }); pen.ring(0.5, 0.27, 0.07, { color: PALE, w: 0.02 });
  pen.tube([[0.5, 0.385], [0.5, 0.74], [0.66, 0.74], [0.66, 0.68], [0.5, 0.68]], { color: PALE, w: 0.028 });
  pen.tube([[0.5, 0.60], [0.62, 0.60]], { color: PALE, w: 0.026 });
  pen.text('ROOMS', 0.5, 0.875, { size: 0.105, face: ROUND, color: CYAN, w: 0.014, maxW: 0.72 });
}, { w: 256, h: 384 });
registerNeonArt('reach.layover.ice', (pen) => {
  steel(pen, '#10202a', '#7d8a90');
  pen.text('ICE', 0.60, 0.53, { size: 0.66, face: ROUND, color: CYAN, w: 0.060, maxW: 0.56, track: 0.06 });
  for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3 + Math.PI / 6, x = Math.cos(a) * 0.095, y = Math.sin(a) * 0.30; pen.tube([[0.19 - x, 0.5 - y], [0.19 + x, 0.5 + y]], { color: PALE, w: 0.036 }); }
}, { w: 384, h: 150 });
