// A ROOM MATERIAL'S RELIEF (docs/proposals/material-detail.md phase 4): the height of a painted material's own layout,
// its joints, grout, seams and rivets, laid down by the painter that draws them (gl/room-mesh.js paintRoomTexture) at the
// same places, and baked into which way the surface leans at each texel. gl/interiors.js tilts the room's normal by it.
//
// Plain typed arrays and no canvas, so the room worker, the page and the gate (scripts/gl/detail-smoke.mjs) get the same.
// Heights are in millimetres about the material's face (0): a joint is below it, a rivet above. Real depths: the slope is
// worked out against the texel's own size, so a 3 mm joint leans the same whatever the picture covers.
//
// ⚠ IT NEVER TAKES A RANDOM NUMBER. A painter's `r()` is a sequence, so a draw from it here would change every picture
// after it. A painter that needs a joint's place for both keeps it in a variable.
// ⚠ NOTHING WRAPS BY ITSELF. A picture's rectangle off the edge is cut off, so its height is too; where the painter draws
// a second copy across the edge it lays the height twice. Only the bevel and the slope read across the edge.

// what a painter draws into when nobody asked for the relief
export const NO_RELIEF = Object.freeze({ fill() {}, rect() {}, disc() {}, pillow() {}, soft() {} });

const LEAN_MAX = 1;   // the steepest lean kept (45 degrees), the range of the baked byte

// `n` texels a side over `metres`. The field is made at the first mark, so a material with no layout costs nothing.
export function createRelief(n, metres) {
  const mm = (metres * 1000) / n;
  let h = null, soft = 1;
  const field = () => (h ||= new Float32Array(n * n));
  // how much of texel i the span a..b covers, for a joint a texel and a half wide
  const over = (i, a, b) => Math.max(0, Math.min(i + 1, b) - Math.max(i, a));
  return {
    // the whole sheet, for a material drawn as things laid on a bed (tiles on grout, planks on caulk)
    fill(z) { field().fill(z); },
    // how many times the edges are softened: 1 a sawn edge, 2 or 3 a pressed tile's or a worn brick's
    soft(k) { soft = k; },
    rect(x, y, w, d, z) {
      const f = field(), x1 = Math.min(n, x + w), y1 = Math.min(n, y + d);
      for (let j = Math.max(0, Math.floor(y)); j < y1; j++) {
        const cy = over(j, y, y1);
        for (let i = Math.max(0, Math.floor(x)); i < x1; i++) { const k = j * n + i; f[k] += (z - f[k]) * cy * over(i, x, x1); }
      }
    },
    // a disc at z; `dome` rounds it off to the face at its rim (a rivet, a button), else it's flat (a chip)
    disc(cx, cy, rad, z, dome = false) {
      const f = field(), a = Math.ceil(rad) + 1;
      for (let j = Math.max(0, Math.floor(cy - a)); j < Math.min(n, cy + a); j++) for (let i = Math.max(0, Math.floor(cx - a)); i < Math.min(n, cx + a); i++) {
        const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy), c = Math.min(1, Math.max(0, rad + 0.5 - d));
        if (!c) continue;
        const k = j * n + i;
        if (dome) f[k] += z * Math.sqrt(Math.max(0, 1 - (d / rad) ** 2)); else f[k] += (z - f[k]) * c;
      }
    },
    // a diamond `half` texels from its middle to each point, z0 at its edges, swelling to z1 at the crown (tufting)
    pillow(cx, cy, half, z0, z1) {
      const f = field();
      for (let j = Math.max(0, Math.floor(cy - half)); j < Math.min(n, cy + half); j++) for (let i = Math.max(0, Math.floor(cx - half)); i < Math.min(n, cx + half); i++) {
        // across the diamond's two pairs of sides, so it's round at the crown and falls to a crease all the way round
        const u = (i + 0.5 - cx + j + 0.5 - cy) / half, v = (i + 0.5 - cx - j - 0.5 + cy) / half, t = (1 - u * u) * (1 - v * v);
        if (Math.abs(u) < 1 && Math.abs(v) < 1) f[j * n + i] = z0 + (z1 - z0) * Math.sqrt(t);
      }
    },
    // the heights as they stand (the gate reads them), or null
    get height() { return h; },
    // Baked: two bytes a texel, how far the normal leans along u and along v, 128 for not at all. The edges are
    // softened, then each texel takes the slope across its neighbours, both across the sheet's edge. Null for no relief.
    bake() {
      if (!h) return null;
      let a = h, b = new Float32Array(n * n);
      for (let p = 0; p < soft * 2; p++) {
        const dx = p % 2 ? 0 : 1, dy = p % 2 ? 1 : 0;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
          const m = ((j - dy + n) % n) * n + ((i - dx + n) % n), q = ((j + dy) % n) * n + ((i + dx) % n);
          b[j * n + i] = (a[m] + 2 * a[j * n + i] + a[q]) / 4;
        }
        if (a === h) { a = b; b = new Float32Array(n * n); } else [a, b] = [b, a];   // the heights themselves are left alone
      }
      const out = new Uint8Array(n * n * 2), k = 1 / (2 * mm);
      const byte = (s) => Math.round(128 + 127 * Math.max(-1, Math.min(1, s / LEAN_MAX)));
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const o = (j * n + i) * 2;
        out[o] = byte((a[j * n + (i - 1 + n) % n] - a[j * n + (i + 1) % n]) * k);
        out[o + 1] = byte((a[((j - 1 + n) % n) * n + i] - a[((j + 1) % n) * n + i]) * k);
      }
      return out;
    },
  };
}
