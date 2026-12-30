// A VEHICLE'S MESH THINNED FOR A SMALL PICTURE OF IT: every point inside one cell of a grid becomes one point, and a face
// left with fewer than three is dropped. It takes a few milliseconds, once a model.
//
// Why not the coarse mesh a file carries (`detail: 0`)? That one is for traffic a long way off, about 200 faces: up close
// a Courser comes apart into blocks and the cars lose their glass. Why not mesh-simplify.js? It holds the edge of every
// part, and a vehicle is hundreds of small parts, so it takes 50 to 140 ms and still leaves 2,000 to 3,600 triangles.
//
// - A cell is shared by every part in it, so two that touched still touch, and no crack opens between them.
// - A face keeps its own role, paint and shade, so a livery paints it as it does the full one.
// - A face with art laid on it (`uv`) is left alone: its corners and its picture go together.
//
// No DOM, no GL: a pure function of its input.
export function liteFaces(faces, cell) {
  const ids = new Map(), sum = [], seen = new Set(), out = [];
  const at = (v) => {
    const k = ((Math.round(v[0] / cell) + 2048) * 4096 + Math.round(v[1] / cell) + 2048) * 4096 + Math.round(v[2] / cell) + 2048;
    let i = ids.get(k);
    if (i === undefined) { ids.set(k, (i = sum.length)); sum.push([0, 0, 0, 0]); }
    const s = sum[i]; s[0] += v[0]; s[1] += v[1]; s[2] += v[2]; s[3]++;
    return i;
  };
  const cut = [];
  for (const f of faces) {
    if (f.uv) { cut.push([f, null]); continue; }
    const c = [], from = [];
    for (let k = 0; k < f.p.length; k++) { const i = at(f.p[k]); if (!c.includes(i)) { c.push(i); from.push(k); } }
    if (c.length < 3) continue;
    // a thin tube flattens to the same face twice over
    const k = [...c].sort((a, b) => a - b).join(',');
    if (seen.has(k)) continue;
    seen.add(k); cut.push([f, c, from]);
  }
  const mid = sum.map((s) => [s[0] / s[3], s[1] / s[3], s[2] / s[3]]);   // the middle of what's in the cell, not of the cell
  // (a smooth part's normal and shade at each corner go with the corners that are left)
  for (const [f, c, from] of cut) out.push(c ? { ...f, p: c.map((i) => mid[i]), ...(f.vn ? { vn: from.map((k) => f.vn[k]), vsh: from.map((k) => f.vsh[k]) } : null) } : f);
  return out;
}
