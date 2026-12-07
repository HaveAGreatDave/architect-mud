// The tattoo flash: twenty classic designs painted with Canvas 2D into one atlas the figure shader samples
// (gl/figure-hd.js tatPaint, uTatTex). Each design is drawn in a 100 by 100 box as alpha only: 1 is solid
// ink, a fraction is shading (where colour flash would put red or green, one ink puts a grey wash), and
// clear is skin. The ink colour is the player's one ink (morphex-catalog.js TATTOO_INKS).
//
// The style is American traditional and its neighbours: bold outlines, solid black, skin left showing for
// highlights, whip shading. An arm design is portrait and centred, about half the box wide (the box wraps
// the whole arm); a band runs the full width and repeats at the seam. Pure drawing: no DOM, so a gate or a
// worker can paint it on any 2D context.

export const TAT_CELL = 512;
export const TAT_COLS = 5, TAT_ROWS = 4;

const P = (d) => new Path2D(d);
const TAU = Math.PI * 2;

// ── brushes ──
function fill(g, d, a = 1) { g.globalCompositeOperation = 'source-over'; g.fillStyle = `rgba(0,0,0,${a})`; g.fill(typeof d === 'string' ? P(d) : d); }
function line(g, d, w, a = 1) { g.globalCompositeOperation = 'source-over'; g.strokeStyle = `rgba(0,0,0,${a})`; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(typeof d === 'string' ? P(d) : d); }
// skin back through the ink: highlights, gaps, the white of an eye
function clear(g, d) { g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.fill(typeof d === 'string' ? P(d) : d); g.globalCompositeOperation = 'source-over'; }
function clearLine(g, d, w) { g.globalCompositeOperation = 'destination-out'; g.strokeStyle = '#000'; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(typeof d === 'string' ? P(d) : d); g.globalCompositeOperation = 'source-over'; }
// a region filled flat: clear what's under it, then lay the wash (a shade over a shade doesn't stack)
function wash(g, d, a) { clear(g, d); fill(g, d, a); }
function circ(x, y, r) { const p = new Path2D(); p.arc(x, y, r, 0, TAU); return p; }
function ell(x, y, rx, ry, rot = 0) { const p = new Path2D(); p.ellipse(x, y, rx, ry, rot, 0, TAU); return p; }
// whip shading: a fall of dots denser toward one side, kept inside a shape
function whip(g, d, x0, y0, x1, y1, n = 260, r = 0.55, seed = 1) {
  g.save(); g.clip(typeof d === 'string' ? P(d) : d);
  let s = seed * 9301 + 49297;
  const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < n; i++) {
    const t = Math.pow(rnd(), 1.8), w = rnd();
    const x = x0 + (x1 - x0) * t + (rnd() - 0.5) * 6, y = y0 + (y1 - y0) * t + (w - 0.5) * 60 * (x1 - x0 ? 0 : 1);
    const xx = x1 - x0 ? x : x0 + (w - 0.5) * 60, yy = x1 - x0 ? y0 + (w - 0.5) * 60 : y;
    fill(g, circ(xx, yy, r * (1.2 - t * 0.6)), 1);
  }
  g.restore();
}
// a linear shade fading out across a shape (a gradient of ink, the way a mag shader blends)
function fade(g, d, x0, y0, x1, y1, a0 = 0.75, a1 = 0) {
  // whip shading: a light smooth tone under a dither of dots, the dots thickening toward the dark end, the
  // way a tattooer whips a liner out of the black. Seen small the dots average back into the tone.
  const path = typeof d === 'string' ? P(d) : d, dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  gr.addColorStop(0, `rgba(0,0,0,${a0 * 0.45})`); gr.addColorStop(1, `rgba(0,0,0,${a1 * 0.45})`);
  g.globalCompositeOperation = 'source-over'; g.fillStyle = gr; g.fill(path);
  g.save(); g.clip(path); g.fillStyle = '#000';
  let h = 2166136261 ^ Math.round(x0 * 131 + y0 * 71 + x1 * 37 + y1 * 13);
  const rnd = () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  for (let y = 0.5; y < 100; y += 1.05) for (let x = 0.5; x < 100; x += 1.05) {
    const px = x + (rnd() - 0.5) * 0.9, py = y + (rnd() - 0.5) * 0.9;
    const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / L2)), v = a0 + (a1 - a0) * t;
    if (rnd() < v * 0.6 && g.isPointInPath(path, px, py)) { g.beginPath(); g.arc(px, py, 0.42, 0, 6.2832); g.fill(); }
  }
  g.restore();
}
function mirror(g, fn) { g.save(); g.translate(100, 0); g.scale(-1, 1); fn(); g.restore(); }
function at(g, x, y, s, rot, fn) { g.save(); g.translate(x, y); g.rotate(rot || 0); g.scale(s, s); fn(); g.restore(); }

// ── shared pieces ──
// a traditional rose seen from the side and a little above: a cup of outer petals, the bud curled in it
function rose(g, x, y, r) {
  at(g, x, y, r / 20, 0, () => {
    // the flash rose from above: cupped petals overlapping in two rings, each with a black edge, dark at its
    // base where it tucks under the next, and a curled bud in the middle
    const petal = (cx, cy, rx, ry, rot, a0) => {
      const p = ell(cx, cy, rx, ry, rot);
      clear(g, p);
      const gr = g.createLinearGradient(cx - Math.cos(rot) * rx * a0, cy - Math.sin(rot) * rx * a0, cx + Math.cos(rot) * rx, cy + Math.sin(rot) * rx);
      gr.addColorStop(0, 'rgba(0,0,0,0.9)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0.08)');
      g.fillStyle = gr; g.fill(p);
      line(g, p, 1.6);
      // the rolled lip, left skin
      const lip = new Path2D(); lip.ellipse(cx, cy, rx - 1.1, ry - 1.1, rot, -0.9, 0.9); clearLine(g, lip, 0.8);
    };
    for (let k = 0; k < 5; k++) { const a = k * TAU / 5 + 0.3; petal(Math.cos(a) * 10, Math.sin(a) * 10, 9.5, 7.5, a, 1); }
    for (let k = 0; k < 4; k++) { const a = k * TAU / 4 + 1.0; petal(Math.cos(a) * 5.5, Math.sin(a) * 5.5, 6.8, 5.2, a, 1); }
    // the bud: a tight curl
    const bud = circ(0, 0, 4.6);
    clear(g, bud); fill(g, bud, 0.75); line(g, bud, 1.5);
    let sp = ''; for (let k = 0; k <= 40; k++) { const t = k / 40 * 2.2 * Math.PI, rr = 0.5 + t * 0.55; sp += (k ? 'L' : 'M') + rr * Math.cos(t + 1) + ' ' + rr * Math.sin(t + 1); }
    clearLine(g, sp, 0.9);
  });
}
function leaf(g, x, y, s, rot) {
  at(g, x, y, s, rot, () => {
    const d = 'M0 0 C6 -6 16 -6 22 0 C16 6 6 6 0 0Z';
    fill(g, d, 0.5);
    fade(g, 'M0 0 C6 -6 16 -6 22 0Z', 0, -5, 0, 0, 0.9, 0.3);
    line(g, d, 1.6);
    clearLine(g, 'M2 0 L19 0', 0.9);
    for (const t of [6, 11, 16]) clearLine(g, `M${t} 0 L${t + 3} -2.6`, 0.6);
  });
}
// a heart, shaded on its right with dotwork
const HEART = 'M50 82 C34 70 18 56 18 40 C18 28 28 20 38 20 C44 20 48 23 50 28 C52 23 56 20 62 20 C72 20 82 28 82 40 C82 56 66 70 50 82Z';
function heart(g, d = HEART) {
  fill(g, d, 0.3);
  fade(g, d, 84, 40, 50, 50, 0.85, 0.2);
  clear(g, 'M29 33 C30 27 36 25 40 27 C35 28 32 31 31 36Z');
  line(g, d, 2.6);
}
function banner(g, y, text, w = 76, font = 'bold 15px Georgia, "Times New Roman", serif') {
  const x0 = 50 - w / 2, x1 = 50 + w / 2;
  // the tails behind, folded back
  const lt = `M${x0 + 4} ${y - 2} L${x0 - 8} ${y - 1} L${x0 - 2} ${y + 6} L${x0 - 8} ${y + 13} L${x0 + 6} ${y + 12}Z`;
  const rt = `M${x1 - 4} ${y - 2} L${x1 + 8} ${y - 1} L${x1 + 2} ${y + 6} L${x1 + 8} ${y + 13} L${x1 - 6} ${y + 12}Z`;
  for (const t of [lt, rt]) { clear(g, t); fill(g, t, 0.55); line(g, t, 1.8); }
  const b = `M${x0} ${y - 6} C${x0 + w * 0.3} ${y - 11} ${x1 - w * 0.3} ${y - 11} ${x1} ${y - 6} L${x1} ${y + 9} C${x1 - w * 0.3} ${y + 4} ${x0 + w * 0.3} ${y + 4} ${x0} ${y + 9}Z`;
  clear(g, b); line(g, b, 2.2);
  g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 50, y + 0.5);
}
// a five-pointed star, its points split down the middle: one half black, the other shaded
function nauticalStar(g, x, y, R, r = R * 0.42) {
  const pt = (i, rad) => [x + rad * Math.sin(i * TAU / 10), y - rad * Math.cos(i * TAU / 10)];
  for (let k = 0; k < 5; k++) {
    const [ax, ay] = pt(2 * k, R), [bx, by] = pt(2 * k - 1, r), [cx, cy] = pt(2 * k + 1, r);
    fill(g, `M${x} ${y} L${bx} ${by} L${ax} ${ay}Z`, 1);
    fill(g, `M${x} ${y} L${ax} ${ay} L${cx} ${cy}Z`, 0.32);
  }
  let d = ''; for (let i = 0; i < 10; i++) { const [px, py] = pt(i, i % 2 ? r : R); d += (i ? 'L' : 'M') + px + ' ' + py; }
  line(g, d + 'Z', 2.2);
}
// a tapered black spike: the stroke of a tribal, from a base to a point along one curve
function spike(g, x0, y0, c1x, c1y, c2x, c2y, x1, y1, w) {
  // the two sides of the curve, sampled, the width tapering to nothing at the tip
  const L = [], R = [], N = 24;
  for (let i = 0; i <= N; i++) {
    const t = i / N, u = 1 - t;
    const x = u * u * u * x0 + 3 * u * u * t * c1x + 3 * u * t * t * c2x + t * t * t * x1;
    const y = u * u * u * y0 + 3 * u * u * t * c1y + 3 * u * t * t * c2y + t * t * t * y1;
    const dx = 3 * u * u * (c1x - x0) + 6 * u * t * (c2x - c1x) + 3 * t * t * (x1 - c2x);
    const dy = 3 * u * u * (c1y - y0) + 6 * u * t * (c2y - c1y) + 3 * t * t * (y1 - c2y);
    const n = Math.hypot(dx, dy) || 1, hw = w * 0.5 * Math.pow(1 - t, 0.85) * (0.75 + 0.25 * Math.sin(Math.PI * Math.min(1, t * 2.2)));
    L.push([x - dy / n * hw, y + dx / n * hw]); R.push([x + dy / n * hw, y - dx / n * hw]);
  }
  const p = new Path2D(); p.moveTo(...L[0]); for (const q of L) p.lineTo(...q); for (const q of R.reverse()) p.lineTo(...q); p.closePath();
  fill(g, p, 1);
}

// ── the designs ──
const DESIGNS = {
  // a black panther crawling down the arm, claws out, roaring: the Sailor Jerry panther seen from above
  panther(g) {
    // the tail, thick at the root, an S up and over
    spike(g, 50, 16, 52, 4, 64, -2, 72, 6, 6.5);
    line(g, 'M71 5 C76 10 74 16 69 15', 3);
    const body = new Path2D();
    body.addPath(P('M50 12 C58 12 63 18 62 28 C61 38 57 46 58 54 C59 60 58 63 56 66 L44 66 C42 63 41 60 42 54 C43 46 39 38 38 28 C37 18 42 12 50 12Z'));
    body.addPath(ell(42, 22, 8, 10, -0.3)); body.addPath(ell(58, 22, 8, 10, 0.3));
    // the hind legs bent at the hock, feet splayed up and out
    body.addPath(P('M40 18 C31 12 23 13 21 20 C19 27 21 33 25 37 L33 37 C30 33 28 28 30 24 C33 23 36 26 40 30Z'));
    body.addPath(P('M60 18 C69 12 77 13 79 20 C81 27 79 33 75 37 L67 37 C70 33 72 28 70 24 C67 23 64 26 60 30Z'));
    // shoulders, and the front legs reaching down wide
    body.addPath(ell(41, 58, 8, 9, 0.35)); body.addPath(ell(59, 58, 8, 9, -0.35));
    body.addPath(P('M35 55 C28 62 24 71 22 80 L17 87 L33 88 C34 80 38 72 46 66Z'));
    body.addPath(P('M65 55 C72 62 76 71 78 80 L83 87 L67 88 C66 80 62 72 54 66Z'));
    // the head, broad in the cheek, round ears flat back
    body.addPath(P('M35 73 C35 64 42 60 50 60 C58 60 65 64 65 73 C65 82 59 90 50 91 C41 90 35 82 35 73Z'));
    body.addPath(circ(38.5, 63.5, 4.2)); body.addPath(circ(61.5, 63.5, 4.2));
    fill(g, body);
    for (const s of [-1, 1]) clear(g, ell(50 + 11.5 * s, 63.8, 1.8, 2.2, 0.4 * s));
    // claws: skin between the toes, black hooks
    for (const [px, s] of [[25, 1], [75, -1]]) {
      clearLine(g, `M${px - 5 * s} 88 L${px + 5 * s} 88`, 0.9);
      for (const k of [-3.6, -1.2, 1.2, 3.6]) line(g, `M${px + k} 88 C${px + k} 91 ${px + k + 1.2} 92.6 ${px + k + 2.4} 92`, 1.1);
    }
    for (const [px, s] of [[29, 1], [71, -1]]) { clearLine(g, `M${px - 4 * s} 37 L${px + 4 * s} 37`, 0.8); for (const k of [-3, 0, 3]) line(g, `M${px + k} 37 C${px + k} 39.5 ${px + k + s} 40.6 ${px + k + 2 * s} 40.2`, 1); }
    // the musculature, laid in as skin highlights
    for (const d of ['M44 18 C41 24 41 30 43 36', 'M56 18 C59 24 59 30 57 36', 'M47 42 C47 48 47 52 46 56', 'M53 42 C53 48 53 52 54 56',
      'M37 60 C33 66 30 74 27 82', 'M63 60 C67 66 70 74 73 82', 'M37 21 C30 16 25 17 24 23', 'M63 21 C70 16 75 17 76 23', 'M45 61 C48 63 52 63 55 61']) clearLine(g, d, 1.05);
    // the face: almond eyes, the brow, the nose bridge
    for (const s of [-1, 1]) {
      clear(g, ell(50 + 6 * s, 71, 3.4, 1.6, 0.4 * s)); fill(g, ell(50 + 6 * s, 71, 0.9, 1.5));
      clearLine(g, `M${50 + 2 * s} 67.5 C${50 + 5 * s} 66.5 ${50 + 8 * s} 67 ${50 + 10 * s} 68.5`, 0.8);
    }
    clearLine(g, 'M50 68 L50 74', 0.8); clear(g, 'M47 75 L53 75 L50 77.5Z');
    // the roar: mouth open, the inside shaded where flash puts red, a tongue, four fangs
    const mouth = 'M41 79 C45 77 55 77 59 79 C58 85 54 89 50 89 C46 89 42 85 41 79Z';
    clear(g, mouth); fill(g, mouth, 0.42); fill(g, ell(50, 86, 4, 2.2), 0.7); line(g, mouth, 1.3);
    for (const s of [-1, 1]) clear(g, `M${50 + 6 * s} 79 L${50 + 4.6 * s} 84.5 L${50 + 3.2 * s} 79Z M${50 + 5 * s} 88 L${50 + 4 * s} 84.5 L${50 + 3 * s} 88Z`);
    for (const s of [-1, 1]) for (const k of [0, 2]) clearLine(g, `M${50 + 8 * s} ${76.5 + k} L${50 + 15 * s} ${75.5 + k * 1.6}`, 0.6);
  },

  // a dagger driven through a rose, a drop of blood off the point
  'dagger rose'(g) {
    const blade = 'M45 30 L55 30 L54 82 L50 92 L46 82Z';
    clear(g, blade); fill(g, 'M50 30 L55 30 L54 82 L50 92Z', 0.35); line(g, 'M50 32 L50 88', 1.1); line(g, blade, 2.2);
    const guard = 'M30 25 C32 22 36 24 40 26 L60 26 C64 24 68 22 70 25 C70 28 66 31 60 31 L40 31 C34 31 30 28 30 25Z';
    fill(g, guard); clearLine(g, 'M36 27.5 L64 27.5', 0.9);
    fill(g, 'M46 10 L54 10 L55 26 L45 26Z');
    for (let y = 13; y < 26; y += 3) clearLine(g, `M46 ${y} L54 ${y + 1.6}`, 0.8);
    fill(g, circ(50, 7, 4)); clear(g, circ(48.6, 5.6, 1.1));
    leaf(g, 46, 58, 0.85, Math.PI * 0.82);
    leaf(g, 54, 64, 0.85, Math.PI * 0.12);
    rose(g, 50, 55, 15);
    const drop = 'M50 93 C52 96 53 98 50 99.5 C47 98 48 96 50 93Z';
    fill(g, drop, 0.6); line(g, drop, 1);
  },

  // a snake rising up the arm, hood back, fangs out
  snake(g) {
    const N = 120, pts = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      pts.push([50 + 20 * Math.sin(t * Math.PI * 3.2 + 0.4) * (0.4 + 0.6 * t), 96 - 74 * t, 1.6 + 5.2 * Math.pow(t, 0.55)]);
    }
    // the body as one shape, a diamond-backed pattern down its spine and scutes across its pale belly
    const L = [], Rr = [], nrm = [];
    for (let i = 0; i <= N; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(N, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1;
      const nx = -dy / n, ny = dx / n, w = pts[i][2];
      nrm.push([nx, ny]); L.push([pts[i][0] + nx * w, pts[i][1] + ny * w]); Rr.push([pts[i][0] - nx * w, pts[i][1] - ny * w]);
    }
    const poly = (A, B) => { const p = new Path2D(); p.moveTo(...A[0]); for (const q of A) p.lineTo(...q); for (const q of [...B].reverse()) p.lineTo(...q); p.closePath(); return p; };
    const body = poly(L, Rr);
    clear(g, body); fill(g, body, 0.14);
    // the back: the half toward one side shaded dark
    const mid = pts.map(([x, y]) => [x, y]);
    fill(g, poly(L, mid), 0.6);
    // diamonds down the spine, black with a skin centre
    for (let i = 6; i < N - 2; i += 5) {
      const [x, y, w] = pts[i], [nx, ny] = nrm[i], tx = ny, ty = -nx, a = w * 0.75, b = w * 1.1;
      const d = `M${x + tx * b} ${y + ty * b} L${x + nx * a} ${y + ny * a} L${x - tx * b} ${y - ty * b} L${x - nx * a * 0.3} ${y - ny * a * 0.3}Z`;
      fill(g, d); clear(g, circ(x + nx * a * 0.3, y + ny * a * 0.3, w * 0.18));
    }
    // belly scutes
    for (let i = 3; i < N; i += 3) { const [x, y, w] = pts[i], [nx, ny] = nrm[i]; line(g, `M${x - nx * w * 0.25} ${y - ny * w * 0.25} L${x - nx * w} ${y - ny * w}`, 0.6, 0.8); }
    line(g, body, 2.2);
    // the head, wedge-shaped, rearing, mouth wide, drawn half as big again about the neck
    g.save(); g.translate(50, 18); g.scale(1.25, 1.25); g.translate(-50, -18);
    const head = 'M54 22 C46 23 41 19 42 14 C43 9 50 7 56 9 C60 10 62 14 60 17 Z';
    fill(g, head); clear(g, ell(49, 13.5, 1.8, 1.1, -0.2)); fill(g, ell(49.2, 13.6, 0.5, 1));
    const jaw = 'M44 17 C40 22 42 26 47 25 C51 24 54 22 54 22 C50 22 46 20 44 17Z';
    clear(g, jaw); fill(g, jaw, 0.45); line(g, jaw, 1.4);
    clear(g, 'M45 17.5 L44.6 21 L46.4 18.4Z');
    line(g, 'M42 23 C38 25 35 24 33 22 M36 24 L33.5 26', 0.9);
    for (const k of [0, 1, 2]) clearLine(g, `M${52 + k * 2.5} 11 L${53 + k * 2.5} 13`, 0.5);
    g.restore();
  },

  // the sacred heart: flames off the top, a cross in them, the crown of thorns, rays behind
  'sacred heart'(g) {
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * TAU, l = i % 2 ? 40 : 46;
      line(g, `M${50 + Math.cos(a) * 34} ${52 + Math.sin(a) * 34} L${50 + Math.cos(a) * l} ${52 + Math.sin(a) * l}`, i % 2 ? 0.8 : 1.5);
    }
    const H = 'M50 86 C34 76 20 62 20 47 C20 36 29 29 38 29 C44 29 48 32 50 36 C52 32 56 29 62 29 C71 29 80 36 80 47 C80 62 66 76 50 86Z';
    clear(g, H); heart(g, H);
    // the flames
    const flame = 'M42 33 C38 26 42 20 45 16 C45 22 48 22 48 18 C48 13 51 10 53 6 C53 12 57 14 57 19 C57 22 60 21 60 17 C63 22 62 28 58 33Z';
    clear(g, flame); fill(g, flame, 0.35); fade(g, flame, 50, 33, 50, 18, 0.9, 0.2); line(g, flame, 1.8);
    fill(g, 'M48.8 2 L51.2 2 L51.2 9 L55 9 L55 11 L51.2 11 L51.2 20 L48.8 20 L48.8 11 L45 11 L45 9 L48.8 9Z');
    // the crown of thorns: a band round the heart's middle, with spikes off it
    const band = 'M22 55 C34 62 66 62 78 55 L77 61 C64 68 36 68 23 61Z';
    clear(g, band);
    for (const ph of [0, Math.PI]) { let d = ''; for (let x = 23; x <= 77; x += 1) { const y = 58 + 3 * Math.sin((x - 50) / 30) + 2 * Math.sin(x / 3.2 + ph); d += (x > 23 ? 'L' : 'M') + x + ' ' + y; } line(g, d, 1.7); }
    for (let i = 0; i < 10; i++) { const x = 25 + i * 5.6, y = 58 + 3 * Math.sin((x - 50) / 30); fill(g, `M${x - 1} ${y} L${x + (i % 2 ? 1.5 : -1.5)} ${y + (i % 2 ? 5 : -5)} L${x + 1} ${y}Z`); }
    // a wound with three drops
    for (const [x, y] of [[60, 72], [63, 77], [58, 79]]) fill(g, `M${x} ${y} C${x + 1.4} ${y + 2} ${x + 1.4} ${y + 3.4} ${x} ${y + 3.6} C${x - 1.4} ${y + 3.4} ${x - 1.4} ${y + 2} ${x} ${y}Z`, 0.9);
  },

  // a heart and banner, MOM on it
  'mom heart'(g) {
    heart(g, 'M50 84 C34 74 20 60 20 45 C20 33 29 26 38 26 C44 26 48 29 50 34 C52 29 56 26 62 26 C71 26 80 33 80 45 C80 60 66 74 50 84Z');
    leaf(g, 23, 40, 0.8, Math.PI * 1.15); leaf(g, 77, 40, 0.8, -Math.PI * 0.15);
    rose(g, 50, 24, 9);
    banner(g, 54, 'MOM', 66, 'bold 17px Georgia, "Times New Roman", serif');
  },

  // a ship's anchor with its rope wound round the shank
  anchor(g) {
    fill(g, circ(50, 12, 6)); clear(g, circ(50, 12, 3.2));
    const stock = 'M30 22 L70 22 C72 22 72 27 70 27 L30 27 C28 27 28 22 30 22Z';
    fill(g, stock); fill(g, circ(29, 24.5, 3)); fill(g, circ(71, 24.5, 3));
    const shank = 'M47 18 L53 18 L53 82 L47 82Z';
    fill(g, shank); clearLine(g, 'M49.5 30 L49.5 78', 1);
    // the arms and flukes
    const arms = 'M50 86 C36 86 24 78 20 66 L16 68 L20 56 L30 62 L26 64 C30 72 38 78 50 79 C62 78 70 72 74 64 L70 62 L80 56 L84 68 L80 66 C76 78 64 86 50 86Z';
    fill(g, arms); clearLine(g, 'M24 66 C30 76 40 82 50 82.5 C60 82 70 76 76 66', 0.9);
    fill(g, 'M50 78 L55 90 L50 96 L45 90Z'); clear(g, 'M50 82 L52.5 89.5 L50 92.5Z');
    // the rope: a loose line off the ring, wound round the shank in loops, the twist drawn as ticks
    const rope = 'M56 13 C70 16 68 30 54 34 C40 38 38 46 52 48 C64 50 62 58 48 60 C36 62 38 70 50 72 C58 73 60 76 58 80';
    line(g, rope, 4.6); clearLine(g, rope, 2.4);
    g.save(); g.setLineDash([1.2, 2.1]); line(g, rope, 2.4, 0.9); g.restore();
    // where the rope goes behind the shank, the shank wins
    for (const y of [34, 60]) fill(g, `M47 ${y - 3} L53 ${y - 3} L53 ${y + 3} L47 ${y + 3}Z`);
    banner(g, 46, 'HOLD FAST', 62, 'bold 9px Georgia, "Times New Roman", serif');
  },

  // a Celtic cross: the ring, the arms in knotwork
  'celtic cross'(g) {
    const cross = 'M44 4 L56 4 L56 30 L74 30 L74 42 L56 42 L56 96 L44 96 L44 42 L26 42 L26 30 L44 30Z';
    fill(g, cross);
    const ring = new Path2D(); ring.arc(50, 36, 21, 0, TAU); ring.arc(50, 36, 15, 0, TAU, true);
    fill(g, ring);
    // knotwork: two strands crossing over and under down each arm, the gaps cut where one passes under
    const plait = (x0, y0, x1, y1, n, amp = 3.2) => {
      const L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L, nx = -uy, ny = ux;
      const at2 = (t, sgn) => { const a = sgn * amp * Math.sin(t / L * n * Math.PI); return [x0 + ux * t + nx * a, y0 + uy * t + ny * a]; };
      for (const sgn of [1, -1]) { let d = ''; for (let t = 0; t <= L; t += 0.5) { const [x, y] = at2(t, sgn); d += (t ? 'L' : 'M') + x + ' ' + y; } clearLine(g, d, 1.7); }
      for (let k = 1; k < n; k++) {
        const t = k * L / n, over = k % 2 ? 1 : -1;
        const [cx, cy] = at2(t, 1);
        fill(g, circ(cx, cy, 1.9));
        const [ax, ay] = at2(t - 1.6, over), [bx, by] = at2(t + 1.6, over);
        clearLine(g, `M${ax} ${ay} L${cx} ${cy} L${bx} ${by}`, 1.7);
      }
    };
    plait(50, 6, 50, 27, 4); plait(50, 45, 50, 94, 9);
    plait(28, 36, 37, 36, 2, 2.4); plait(72, 36, 63, 36, 2, 2.4);
    // the ring's own groove
    const gr = new Path2D(); gr.arc(50, 36, 18, 0, TAU); clearLine(g, gr, 1.1);
    // the boss at the centre
    clear(g, circ(50, 36, 5.2)); line(g, circ(50, 36, 5.2), 1.6); fill(g, circ(50, 36, 2.2));
    // triquetra-ish loops in the centre, the outline round everything
    line(g, cross, 1.4);
  },

  // a rosary falling down the arm to its crucifix
  rosary(g) {
    const bead = (x, y, r) => { fill(g, circ(x, y, r)); clear(g, circ(x - r * 0.35, y - r * 0.35, r * 0.32)); };
    // a loop of beads round to the medal, then the short tail
    const N = 44, pt = (t) => { const a = Math.PI / 2 + 0.16 + t * (TAU - 0.32); return [50 + 23 * Math.cos(a), 28 + 21 * Math.sin(a)]; };
    for (let i = 0; i <= N; i++) { const [x, y] = pt(i / N); if (i < N) { const [x2, y2] = pt((i + 1) / N); line(g, `M${x} ${y} L${x2} ${y2}`, 0.5); } bead(x, y, i % 11 === 5 ? 2.6 : 1.6); }
    for (let i = 0; i < 5; i++) bead(50, 52 + i * 4.6, i === 0 ? 2.8 : 1.6);
    line(g, 'M50 50 L50 74', 0.5);
    // the medal where the loop meets the tail
    fill(g, ell(50, 50, 3.8, 4.6)); clear(g, ell(50, 50, 2.6, 3.4)); fill(g, ell(50, 50, 1.4, 2), 0.6);
    // the crucifix
    const c = 'M47.6 74 L52.4 74 L52.4 80 L60 80 L60 84.4 L52.4 84.4 L52.4 99 L47.6 99 L47.6 84.4 L40 84.4 L40 80 L47.6 80Z';
    fill(g, c); clearLine(g, 'M50 76 L50 97 M42 82.2 L58 82.2', 0.8);
    for (const [x, y] of [[50, 74], [60, 82.2], [40, 82.2], [50, 99]]) fill(g, circ(x, y, 1.6));
  },

  // two swallows, one on each side of the chest, flying in
  swallows(g) {
    const bird = () => {
      // back and wings black, the breast shaded
      const wing1 = 'M30 32 C24 22 14 12 3 7 C9 15 15 26 22 36Z';
      const wing2 = 'M27 39 C21 47 13 55 4 62 C13 59 22 53 31 43Z';
      const body = 'M14 40 C18 32 30 28 37 32 C40 34 39 39 35 42 C29 46 22 46 14 48 C13 46 13 42 14 40Z';
      const tail = 'M16 42 C10 40 4 38 0 36 C4 40 8 43 13 45 C8 47 4 51 1 55 C7 52 12 49 18 47Z';
      fill(g, wing1); fill(g, wing2); fill(g, tail);
      clear(g, body); fill(g, body, 1);
      const breast = 'M22 42 C27 39 34 38 37 37 C37 40 34 43 30 44 C26 45 23 45 22 42Z';
      clear(g, breast); fill(g, breast, 0.38); fade(g, breast, 34, 40, 20, 44, 0.85, 0.15);
      fill(g, 'M38 32 L43 33.4 L38 35Z');
      clear(g, circ(34, 32.6, 1.2)); fill(g, circ(34.3, 32.6, 0.5));
      for (const k of [0, 1, 2]) { clearLine(g, `M${26 - k * 3} ${30 - k * 3.4} L${12 - k * 3} ${16 - k * 2}`, 0.6); clearLine(g, `M${24 - k * 3} ${44 + k * 2.6} L${14 - k * 3} ${54 + k * 1.4}`, 0.6); }
    };
    at(g, 0, 10, 1, 0, bird);
    mirror(g, () => at(g, 0, 10, 1, 0, bird));
  },

  // an eagle, wings spread, head turned, talons out
  eagle(g) {
    const wing = () => {
      // the primaries: long round-ended feathers fanned off the wrist, black with skin between them
      const tips = [[3, 8], [2, 17], [3, 26], [6, 35], [11, 43], [18, 49], [26, 53]];
      tips.forEach(([tx, ty], i) => {
        const bx = 22 + i * 2.6, by = 20 + i * 3.4, ang = Math.atan2(ty - by, tx - bx), len = Math.hypot(tx - bx, ty - by);
        const f = ell((bx + tx) / 2, (by + ty) / 2, len / 2 + 1, 2.9, ang);
        fill(g, f); g.save(); g.globalCompositeOperation = 'destination-out'; g.lineWidth = 0.8; g.stroke(f); g.restore();
        clearLine(g, `M${bx + (tx - bx) * 0.2} ${by + (ty - by) * 0.2} L${bx + (tx - bx) * 0.85} ${by + (ty - by) * 0.85}`, 0.5);
      });
      // the coverts over the feathers' roots, shaded, with their scallop rows
      const cov = 'M46 35 C41 24 32 15 18 12 C15 20 18 30 24 38 C30 46 39 48 46 44Z';
      clear(g, cov); fill(g, cov, 0.45); line(g, cov, 1.6);
      g.save(); g.clip(P(cov));
      for (let r = 0; r < 6; r++) for (let c = 0; c < 6; c++) { const x = 20 + c * 4.6 + (r % 2) * 2.3, y = 16 + r * 5 + c * 1.2; line(g, `M${x - 2.3} ${y} C${x - 1.6} ${y + 2.8} ${x + 1.6} ${y + 2.8} ${x + 2.3} ${y}`, 0.8); }
      g.restore();
    };
    wing(); mirror(g, wing);
    // body: a shield of breast feathers
    const body = 'M42 30 C44 24 56 24 58 30 C62 40 60 54 54 64 L50 70 L46 64 C40 54 38 40 42 30Z';
    clear(g, body); fill(g, body, 0.3); line(g, body, 2);
    for (let r = 0; r < 5; r++) for (let c = -2; c <= 2; c++) { const x = 50 + c * 4 + (r % 2) * 2, y = 36 + r * 5.5; if (Math.abs(x - 50) < 9 - r * 0.6) line(g, `M${x - 2} ${y} C${x - 1.6} ${y + 2.6} ${x + 1.6} ${y + 2.6} ${x + 2} ${y}`, 0.8); }
    // the tail fanned under it
    const tail = 'M46 64 L40 80 L44 79 L46 84 L50 80 L54 84 L56 79 L60 80 L54 64Z';
    fill(g, tail); for (const x of [45, 50, 55]) clearLine(g, `M${50 + (x - 50) * 0.3} 67 L${x} 80`, 0.7);
    // talons
    for (const s of [-1, 1]) {
      fill(g, `M${50 + 5 * s} 60 L${50 + 9 * s} 68 L${50 + 6 * s} 69Z`);
      for (const k of [0, 1, 2]) line(g, `M${50 + (8 + k * 1.6) * s} 68 C${50 + (9 + k * 1.8) * s} 71 ${50 + (8 + k * 2) * s} 72.4 ${50 + (6.8 + k * 2) * s} 72.4`, 1);
    }
    // the head, white, turned left, hooked beak
    const head = 'M44 28 C42 20 46 14 52 14 C56 14 58 18 57 22 C56 26 56 28 58 30 L44 30Z';
    clear(g, head); line(g, head, 1.8);
    for (const y of [20, 24]) line(g, `M46 ${y} C49 ${y + 1.2} 53 ${y + 1.2} 56 ${y}`, 0.6, 0.6);
    const beak = 'M44 18 C40 18 36 20 36 23 C37 22 39 21.5 40 22 C41 24 43 23.6 45 22Z';
    fill(g, beak, 0.45); line(g, beak, 1.4);
    fill(g, ell(47.2, 18, 1.3, 1)); fill(g, 'M44.6 16.6 L50 16.2 L49 17Z');
  },

  // a 90s blade tribal: hooks and flames running up the arm
  tribal(g) {
    fill(g, ell(50, 50, 7, 10, 0.5));
    spike(g, 48, 52, 28, 44, 26, 18, 48, 6, 13);
    spike(g, 52, 48, 72, 56, 74, 82, 52, 94, 13);
    spike(g, 48, 46, 66, 38, 74, 24, 64, 12, 8);
    spike(g, 52, 54, 34, 62, 26, 76, 36, 88, 8);
    spike(g, 47, 50, 36, 54, 28, 52, 24, 40, 5.5);
    spike(g, 53, 50, 64, 46, 72, 48, 76, 60, 5.5);
    spike(g, 40, 30, 46, 26, 52, 24, 56, 28, 4);
    spike(g, 60, 70, 54, 74, 48, 76, 44, 72, 4);
    clearLine(g, 'M44 46 C38 40 36 30 40 22', 1.5);
    clearLine(g, 'M56 54 C62 60 64 70 60 78', 1.5);
    clear(g, ell(50, 50, 1.6, 4, 0.5));
  },

  // tribal wings across the upper back
  'tribal wings'(g) {
    const side = () => {
      // four swept blades, the top one longest, each tip hooked back up
      spike(g, 47, 36, 36, 16, 18, 6, 0, 14, 11);
      spike(g, 46, 42, 34, 30, 16, 24, 4, 30, 9);
      spike(g, 46, 48, 34, 42, 20, 40, 10, 46, 7.5);
      spike(g, 46, 54, 38, 54, 28, 56, 20, 62, 6);
      // the hooks: short blades curling back off each tip's root
      spike(g, 30, 22, 26, 14, 30, 8, 36, 8, 4);
      spike(g, 28, 33, 24, 26, 28, 22, 34, 22, 3.4);
      spike(g, 30, 44, 26, 38, 30, 35, 36, 36, 3);
      clearLine(g, 'M44 35 C34 20 20 12 6 14', 1);
      clearLine(g, 'M43 42 C34 33 22 28 10 30', 0.9);
    };
    side(); mirror(g, side);
    // the spine piece where the wings meet
    fill(g, 'M50 30 C54 38 54 46 50 66 C46 46 46 38 50 30Z');
    clear(g, ell(50, 46, 1.4, 5));
  },

  // barbed wire round the arm (a band: it repeats at the seam)
  'barbed wire'(g) {
    for (const ph of [0, Math.PI]) {
      let d = '';
      for (let x = 0; x <= 100; x += 1) { const y = 50 + 3.4 * Math.sin(x / 100 * TAU * 4 + ph); d += (x ? 'L' : 'M') + x + ' ' + y; }
      line(g, d, 2.6); clearLine(g, d, 0.7);
    }
    // the barbs: a wrap round both strands and two sharp points each way, four times round
    for (let k = 0; k < 4; k++) {
      const x = k * 25 + 12.5;
      for (const [dx, dy] of [[-4, -8], [4, -8], [-4, 8], [4, 8]]) { fill(g, `M${x - 0.8} 50 L${x + 0.8} 50 L${x + dx} ${50 + dy}Z`); }
      fill(g, ell(x, 50, 2.4, 4)); clearLine(g, `M${x - 2} 47.5 L${x + 2} 49 M${x - 2} 51 L${x + 2} 52.5`, 0.55);
    }
  },

  // a Polynesian armband: shark's teeth, spearheads and waves in rows (it repeats at the seam)
  polynesian(g) {
    fill(g, 'M0 30 L100 30 L100 33 L0 33Z'); fill(g, 'M0 67 L100 67 L100 70 L0 70Z');
    for (let x = 0; x < 100; x += 5) { fill(g, `M${x} 33 L${x + 5} 33 L${x + 2.5} 39Z`); fill(g, `M${x} 67 L${x + 5} 67 L${x + 2.5} 61Z`); }
    fill(g, 'M0 41 L100 41 L100 42.2 L0 42.2Z'); fill(g, 'M0 57.8 L100 57.8 L100 59 L0 59Z');
    // spearheads: a chain of diamonds, each half black
    for (let x = 0; x < 100; x += 10) { fill(g, `M${x} 50 L${x + 5} 44 L${x + 10} 50Z`); fill(g, `M${x} 50 L${x + 5} 56 L${x + 10} 50Z`, 0.3); line(g, `M${x} 50 L${x + 5} 56 L${x + 10} 50`, 0.8); }
    // the ocean between: small scallops
    for (let x = 0; x < 100; x += 4) { line(g, `M${x} 26 C${x + 1} 23 ${x + 3} 23 ${x + 4} 26`, 0.9); line(g, `M${x} 74 C${x + 1} 77 ${x + 3} 77 ${x + 4} 74`, 0.9); }
    fill(g, 'M0 20 L100 20 L100 21.4 L0 21.4Z'); fill(g, 'M0 78.6 L100 78.6 L100 80 L0 80Z');
  },

  // a skull and crossbones
  skull(g) {
    for (const s of [-1, 1]) {
      const bone = `M${50 - 30 * s} 82 L${50 + 30 * s} 52`;
      line(g, bone, 7.5); clearLine(g, bone, 4.4);
      for (const [x, y] of [[50 - 30 * s, 82], [50 + 30 * s, 52]]) for (const o of [-1, 1]) { const c = circ(x + o * 3 * s * (y > 60 ? 1 : -1) * 0.7, y + o * 3, 3.8); fill(g, c); clear(g, circ(x + o * 3 * s * (y > 60 ? 1 : -1) * 0.7, y + o * 3, 2.4)); }
      line(g, `M${50 - 30 * s} ${83.2} L${50 + 30 * s} ${53.2}`, 1.4, 0.45);
    }
    const sk = 'M30 44 C28 26 38 14 50 14 C62 14 72 26 70 44 C70 52 66 56 62 58 L62 66 L38 66 L38 58 C34 56 30 52 30 44Z';
    clear(g, sk);
    { const gr = g.createRadialGradient(46, 32, 8, 50, 40, 28); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.15)'); gr.addColorStop(1, 'rgba(0,0,0,0.75)'); g.fillStyle = gr; g.fill(P(sk)); }
    fade(g, 'M40 52 L60 52 L60 58 L40 58Z', 50, 52, 50, 58, 0, 0.5);
    line(g, sk, 2.6);
    fill(g, 'M34 42 C34 36 40 34 45 37 C47 40 46 46 42 47 C38 48 34 46 34 42Z');
    fill(g, 'M66 42 C66 36 60 34 55 37 C53 40 54 46 58 47 C62 48 66 46 66 42Z');
    fill(g, 'M50 48 L53 55 L47 55Z');
    clear(g, circ(41, 40, 1.1)); clear(g, circ(59, 40, 1.1));
    line(g, 'M38 59 L62 59', 1.2);
    for (let x = 41; x <= 59; x += 3.6) line(g, `M${x} 58 L${x} 66`, 1.1);
    line(g, 'M44 24 C46 28 44 31 46 34', 0.8);
  },

  // a nautical star
  'nautical star'(g) {
    nauticalStar(g, 50, 53, 38);
    let d = ''; for (let i = 0; i < 10; i++) { const rad = i % 2 ? 38 * 0.42 + 3.4 : 38 + 5.2, a = i * TAU / 10; d += (i ? 'L' : 'M') + (50 + rad * Math.sin(a)) + ' ' + (53 - rad * Math.cos(a)); }
    line(g, d + 'Z', 1.2);
    for (let i = 0; i < 5; i++) { const a = i * TAU / 5; fill(g, circ(50 + 47 * Math.sin(a), 53 - 47 * Math.cos(a), 1.3)); }
  },

  // a koi swimming up through waves: an S-curved body, the gill line, a big flowing tail
  koi(g) {
    // waves behind first, Japanese-style curls with spray
    for (const [x, y, sc] of [[22, 74, 1], [78, 58, 1], [24, 34, 0.8], [80, 22, 0.7]]) at(g, x, y, sc, 0, () => {
      const crest = 'M-16 8 C-12 -4 2 -10 10 -4 C15 0 12 8 5 7 C0 6 1 0 5 0 C1 -3 -6 -1 -9 6Z';
      fill(g, crest, 0.3); line(g, crest, 1.8);
      line(g, 'M-16 12 C-8 7 2 9 12 14', 1.2);
      for (const k of [0, 1, 2]) fill(g, circ(13 + k * 3, -5 + k * 2.2, 1 - k * 0.2));
    });
    const tail = 'M47 70 C37 76 26 84 24 97 C32 90 40 88 46 87 C50 93 58 97 72 97 C63 89 55 80 52 70Z';
    clear(g, tail); fill(g, tail, 0.3); line(g, tail, 1.8);
    for (const d of ['M48 74 C42 80 36 86 31 92', 'M49 76 C47 82 46 86 46 87', 'M51 76 C55 84 60 90 66 94']) line(g, d, 0.9);
    for (const s of [-1, 1]) {
      const fin = `M${50 + 8 * s} 26 C${50 + 16 * s} 25 ${50 + 22 * s} 31 ${50 + 23 * s} 39 C${50 + 17 * s} 37 ${50 + 12 * s} 34 ${50 + 8 * s} 32Z`;
      clear(g, fin); fill(g, fin, 0.3); line(g, fin, 1.4);
      for (const k of [0, 1]) line(g, `M${50 + 9 * s} ${28 + k * 2} L${50 + (19 - k * 2) * s} ${34 + k * 2}`, 0.6);
    }
    const body = 'M51 6 C59 8 63 18 61 30 C59 42 54 52 52 62 C51 66 50 70 49 74 C46 66 43 57 41 47 C38 34 40 16 51 6Z';
    clear(g, body);
    g.save(); g.clip(P(body));
    // the koi's patches, then the scales over everything
    fill(g, 'M42 24 C48 20 60 26 60 34 C56 40 48 34 42 38Z', 0.85);
    fill(g, 'M43 46 C47 44 54 48 55 54 C51 60 46 54 44 56Z', 0.85);
    fill(g, 'M49 62 C52 60 54 64 52 70 C50 68 49 66 49 62Z', 0.85);
    for (let r = 0; r < 14; r++) for (let c = -4; c <= 4; c++) { const x = 50 + c * 3.6 + (r % 2) * 1.8, y = 24 + r * 3.4; clearLine(g, `M${x - 1.8} ${y} C${x - 1.2} ${y + 2.2} ${x + 1.2} ${y + 2.2} ${x + 1.8} ${y}`, 0.55); line(g, `M${x - 1.8} ${y + 0.4} C${x - 1.2} ${y + 2.6} ${x + 1.2} ${y + 2.6} ${x + 1.8} ${y + 0.4}`, 0.45, 0.5); }
    g.restore();
    // dorsal fin as a ridge down the back
    line(g, 'M50 26 C50 40 49 54 49 66', 1, 0.7);
    // the head: the gill line, eyes, barbels
    line(g, 'M42 20 C46 24 57 24 61 19', 1.4);
    g.save(); g.clip(P(body)); fade(g, 'M40 4 L62 4 L62 22 L40 22Z', 51, 6, 51, 22, 0, 0.35); g.restore();
    fill(g, circ(45.5, 13.5, 1.3)); fill(g, circ(56, 13.5, 1.3)); clear(g, circ(45.2, 13.1, 0.4)); clear(g, circ(55.7, 13.1, 0.4));
    line(g, 'M47 8 C43 4 40 4 37 7', 0.9); line(g, 'M55 8 C59 4 62 4 65 7', 0.9);
    line(g, body, 2.2);
  },

  // a spider web strung across, its spider hanging off a thread
  'spider web'(g) {
    const cx = 50, cy = 26, n = 9;
    const sp = [];
    for (let i = 0; i < n; i++) { const a = -Math.PI * 0.05 + i / (n - 1) * Math.PI * 1.1; sp.push([Math.cos(a), Math.sin(a)]); }
    for (const [x, y] of sp) line(g, `M${cx} ${cy} L${cx + x * 50} ${cy + y * 50}`, 1.2);
    for (let k = 1; k <= 6; k++) {
      const r = k * 7.6;
      for (let i = 0; i < n - 1; i++) {
        const [ax, ay] = sp[i], [bx, by] = sp[i + 1];
        const mx = (ax + bx) / 2, my = (ay + by) / 2;
        line(g, `M${cx + ax * r} ${cy + ay * r} Q${cx + mx * r * 0.86} ${cy + my * r * 0.86} ${cx + bx * r} ${cy + by * r}`, 1);
      }
    }
    for (const [k, i] of [[2, 1], [3, 5], [4, 2], [5, 6], [3, 3]]) { const a = -Math.PI * 0.05 + (i + 0.5) / (n - 1) * Math.PI * 1.1, rr = k * 7.6 * 0.93; const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr + 0.6; fill(g, circ(x, y, 1.3)); clear(g, circ(x - 0.4, y - 0.4, 0.4)); }
    line(g, 'M62 58 L62 80', 0.6);
    const sb = () => { for (const [a, b] of [[-0.6, -1.2], [-0.2, -0.8], [0.2, 0.8], [0.6, 1.2]]) line(g, `M62 84 C${62 + 6 * Math.cos(a)} ${84 + 6 * Math.sin(a)} ${62 + 8 * Math.cos(b)} ${84 + 6 * Math.sin(b)} ${62 + 9 * Math.cos(b)} ${84 + 9 * Math.sin(b)}`, 1); };
    sb(); at(g, 124, 0, 1, 0, () => { g.scale(-1, 1); sb(); });
    fill(g, ell(62, 81.5, 2.2, 2.6)); fill(g, ell(62, 86.5, 3.2, 4));
    clear(g, 'M60.6 85 L63.4 85 L62 88Z');
  },

  // a pair of dice, tumbling, a little flame off one
  dice(g) {
    const die = (x, y, s, rot, faces) => at(g, x, y, s, rot, () => {
      const top = 'M0 -14 L13 -7 L0 0 L-13 -7Z', left = 'M-13 -7 L0 0 L0 15 L-13 8Z', right = 'M13 -7 L0 0 L0 15 L13 8Z';
      clear(g, 'M0 -14 L13 -7 L13 8 L0 15 L-13 8 L-13 -7Z');
      fill(g, right, 0.45); fade(g, left, -13, 0, 0, 0, 0.2, 0);
      for (const d of [top, left, right]) line(g, d, 1.8);
      const pip = (px, py, sx, sy) => fill(g, ell(px, py, sx, sy));
      const [t, l, r] = faces;
      if (t >= 1) pip(0, -7, 2.2, 1.2);
      if (l === 3) { pip(-10, -1, 1.2, 1.8); pip(-6.5, 3.5, 1.2, 1.8); pip(-3, 8, 1.2, 1.8); }
      if (l === 2) { pip(-9.5, 0, 1.2, 1.8); pip(-3.5, 7, 1.2, 1.8); }
      if (r === 6) for (const yy of [-1, 3.5, 8]) { clear(g, ell(4, yy, 1.2, 1.8)); clear(g, ell(9.5, yy - 2.8, 1.2, 1.8)); }
      if (r === 5) { for (const [px, py] of [[3.5, 0], [9.5, -3], [6.5, 3.5], [3.5, 8], [9.5, 5]]) clear(g, ell(px, py, 1.2, 1.8)); }
    });
    die(40, 40, 1.35, -0.25, [1, 3, 6]);
    die(62, 70, 1.2, 0.3, [1, 2, 5]);
    // speed lines
    for (const [x, y] of [[22, 60], [26, 66], [76, 34]]) line(g, `M${x} ${y} l-6 3`, 1.2);
  },

  // a long-stemmed rose with thorns and leaves
  rose(g) {
    line(g, 'M50 38 C46 54 54 70 50 96', 2.4);
    for (const [x, y, s] of [[48.6, 52, -1], [52.4, 66, 1], [50.6, 82, -1]]) fill(g, `M${x} ${y} L${x + 3.6 * s} ${y - 1.6} L${x} ${y + 1.8}Z`);
    leaf(g, 49, 60, 1, Math.PI * 0.85); leaf(g, 52, 74, 0.9, -0.2);
    rose(g, 50, 26, 22);
  },
};

// where each design may go. An arm piece is portrait; a band wraps; chest and back are wide.
export const TAT_ART = {
  panther: ['arm'], 'dagger rose': ['arm'], snake: ['arm'], 'sacred heart': ['arm', 'chest', 'back'], 'mom heart': ['arm'],
  anchor: ['arm'], 'celtic cross': ['arm', 'back'], rosary: ['arm', 'chest'], swallows: ['chest'], eagle: ['chest', 'back'],
  tribal: ['arm'], 'tribal wings': ['back'], 'barbed wire': ['arm'], polynesian: ['arm'], skull: ['arm', 'chest', 'back'],
  'nautical star': ['arm', 'chest', 'neck'], koi: ['arm', 'back'], 'spider web': ['arm', 'neck'], dice: ['arm', 'neck'], rose: ['arm', 'chest', 'neck'],
};
// a design's cell in the atlas, from 1 (0 is none)
export const TAT_ART_NAMES = Object.keys(TAT_ART);
export const tatArtCell = (name) => TAT_ART_NAMES.indexOf(name) + 1;

// paint every design into one atlas: TAT_COLS by TAT_ROWS cells of TAT_CELL, cell i at (i % cols, i / cols)
export function paintTattooAtlas(g, px = TAT_CELL) {
  TAT_ART_NAMES.forEach((name, i) => {
    g.save();
    g.translate((i % TAT_COLS) * px, Math.floor(i / TAT_COLS) * px);
    g.beginPath(); g.rect(0, 0, px, px); g.clip();
    g.scale(px / 100, px / 100);
    DESIGNS[name](g);
    g.restore();
  });
  g.globalCompositeOperation = 'source-over';
}
