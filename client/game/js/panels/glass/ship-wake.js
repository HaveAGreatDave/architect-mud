// The foam a ship leaves off her transom, painted once and laid on the water as one decal (windshield.js drawYachtWake).
// ⚠ THE V IS IN THE PICTURE, NOT IN THE QUAD. The quad is a rectangle, because a decal's picture is laid over two
// triangles and a quad that widened would crease it down the diagonal. The top of the picture is the transom.
// How wide the foam is at the transom, as a share of what it's spread to by the far end
const ROOT = 0.3;

export function paintWakeFoam(g, W, H, night) {
  let a = 0x5eab0a7; const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const [r, gr, b] = night ? [205, 218, 232] : [240, 247, 251], css = `rgb(${r},${gr},${b})`;
  g.clearRect(0, 0, W, H); g.fillStyle = css; g.strokeStyle = css; g.lineCap = 'round';
  const half = (t) => W * 0.46 * (ROOT + (1 - ROOT) * Math.pow(t, 0.8)), fade = (t) => Math.pow(1 - t, 1.35) * Math.min(1, t * 14 + 0.35);
  const blob = (x, y, rx, ry, al) => { g.globalAlpha = al; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); };
  // the churned water: soft and wide, thickest behind the screws
  for (let i = 0; i < 260; i++) {
    const t = Math.pow(rnd(), 1.3), s = (rnd() + rnd() + rnd()) / 1.5 - 1, R = W * (0.05 + 0.09 * t) * (0.6 + rnd());
    blob(W / 2 + s * half(t) * 0.8, t * H, R, R * 1.5, 0.05 * fade(t));
  }
  // the lace on it, drawn out along the way she's going, and thickest down each edge
  for (let i = 0; i < 900; i++) {
    const t = rnd(), edge = rnd() < 0.5, side = rnd() < 0.5 ? -1 : 1, off = edge ? side * (0.8 + 0.2 * rnd()) : (rnd() * 2 - 1) * 0.82, x = W / 2 + off * half(t), y = t * H;
    const len = H * (0.006 + 0.03 * rnd() * (0.4 + t)), lean = off * half(t) * 0.05;
    g.globalAlpha = (edge ? 0.5 : 0.36) * fade(t) * (0.35 + 0.65 * rnd()); g.lineWidth = 0.6 + rnd() * (edge ? 2 : 1.5);
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + lean + (rnd() - 0.5) * 5, y + len * 0.5, x + lean * 1.6 + (rnd() - 0.5) * 3, y + len); g.stroke();
  }
  // and the boil right off the transom
  for (let i = 0; i < 120; i++) { const t = rnd() * 0.12, s = (rnd() + rnd()) - 1; blob(W / 2 + s * half(t), t * H + 2, 1 + rnd() * 4, 1 + rnd() * 5, 0.32 * (1 - t / 0.13)); }
  g.globalAlpha = 1;
}
