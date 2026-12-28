// THE EDGE OF A PUDDLE (`decor.puddles`: [{ at: [u, v], r: [ru, rv], seed }]). Water on a floor is drawn twice over the
// same outline: the wet dark of it is a see-through picture, so the tiles and their joints show under it (panels/
// room-mess.js puddleDecals), and the shine is a sheet of the room's glass, which only adds what it reflects
// (gl/room-decor.js). One outline for both, so they can't come apart.
function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
// How far out each lobe runs: water lies in whatever's low, so it's two or three bays and a tongue, never an oval
const LOBES = [[2, 0.2], [3, 0.16], [5, 0.08], [7, 0.045]];

/** Points round the edge in metres from the middle, `k` times its size. */
export function puddleEdge(c, k = 1, n = 48) {
  const [ru, rv] = Array.isArray(c.r) ? c.r : [c.r || 0.4, c.r || 0.4], R = rng((c.seed || 7) * 7919);
  for (let i = 0; i < 3; i++) R();
  const lobes = LOBES.map(([f, a]) => [f, a * (0.6 + R() * 0.6), R() * Math.PI * 2]);
  return Array.from({ length: n }, (_, i) => {
    const a = i / n * Math.PI * 2, w = lobes.reduce((s, [f, m, p]) => s + m * Math.cos(f * a + p), 1) * k;
    return [Math.cos(a) * ru * w, Math.sin(a) * rv * w];
  });
}
