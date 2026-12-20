// WHO HOLDS A HEAP'S MEMORY: reads a .heapsnapshot and sums sizes by the shortest path from the roots
// (mem-probe.mjs /holders, or `node scripts/perf/mem-holders.mjs <file> [top]` on a snapshot saved from DevTools).
// A snapshot of the game is past the longest string V8 makes, so it's scanned as bytes and never parsed whole.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export function holders(file, top = 30) {
  const b = fs.readFileSync(file);
  const meta = JSON.parse(b.subarray(b.indexOf('"meta":') + 7, b.indexOf('"node_count"')).toString().replace(/,\s*$/, ''));
  const nums = (key) => {
    let i = b.indexOf('"' + key + '":[') + key.length + 4; const out = []; let n = 0, on = false;
    let a = new Float64Array(1 << 22), k = 0;
    for (; ; i++) { const c = b[i]; if (c >= 48 && c <= 57) { n = n * 10 + c - 48; on = true; } else { if (on) { if (k === a.length) { const z = new Float64Array(k * 2); z.set(a); a = z; } a[k++] = n; n = 0; on = false; } if (c === 93) break; } }
    return a.subarray(0, k);
  };
  const N = nums('nodes'), E = nums('edges');
  const strings = []; { let i = b.lastIndexOf('"strings":[') + 11; while (b[i] !== 93) { while (b[i] !== 34 && b[i] !== 93) i++; if (b[i] === 93) break; const s = i++; while (b[i] !== 34) i += b[i] === 92 ? 2 : 1; i++; strings.push([s, i]); } }
  const str = (k) => { const s = strings[k]; if (!s) return '?'; try { return JSON.parse(b.subarray(s[0], Math.min(s[1], s[0] + 400)).toString() + (s[1] > s[0] + 400 ? '"' : '')); } catch { return '…'; } };
  const nf = meta.node_fields, ef = meta.edge_fields, NF = nf.length, EF = ef.length, T = meta.node_types[0], ET = meta.edge_types[0];
  const nName = nf.indexOf('name'), nSize = nf.indexOf('self_size'), nEdges = nf.indexOf('edge_count');
  const count = N.length / NF, first = new Uint32Array(count + 1);
  for (let i = 0; i < count; i++) first[i + 1] = first[i] + N[i * NF + nEdges];
  const from = new Int32Array(count).fill(-1), via = new Uint32Array(count), q = new Uint32Array(count); let h = 0, t = 1; from[0] = 0;
  const weak = ET.indexOf('weak');
  while (h < t) { const i = q[h++]; for (let e = first[i]; e < first[i + 1]; e++) { if (E[e * EF] === weak) continue; const to = E[e * EF + 2] / NF; if (from[to] === -1) { from[to] = i; via[to] = e; q[t++] = to; } } }
  const names = new Map(), nm = (k) => { if (!names.has(k)) names.set(k, str(k)); return names.get(k); };
  const pathOf = (i) => {
    const p = [];
    for (let g = 0; i > 0 && g < 60; i = from[i], g++) {
      const e = via[i], et = ET[E[e * EF]], raw = E[e * EF + 1], lab = et === 'element' || et === 'hidden' ? '[]' : nm(raw);
      if (/^(elements|table|buffer|backing_store|properties|extension|previous|context|map)$/.test(lab) || /^\d+$/.test(lab)) continue;
      const l = /part of key|value for/i.test(lab) ? '{}' : lab; if (p.at(-1) !== l) p.push(l);
    }
    return p.reverse().filter((x) => x !== '[]' || 1).slice(-9).join(' · ').slice(0, 260);
  };
  const by = new Map(), kinds = new Map(); let all = 0;
  for (let i = 0; i < count; i++) {
    const z = N[i * NF + nSize]; all += z; const ty = T[N[i * NF]], k = ty + ' ' + (ty === 'string' ? '' : nm(N[i * NF + nName]).slice(0, 50)), K = kinds.get(k) || [0, 0]; K[0]++; K[1] += z; kinds.set(k, K);
    if (z < 1024) continue;
    const p = (from[i] === -1 ? '(weak) ' : '') + pathOf(i), r = by.get(p) || [0, 0]; r[0]++; r[1] += z; by.set(p, r);
  }
  // every node's own size and all under it, walked down from the roots with like-named children put together
  const tree = () => {
    const sum = new Float64Array(count), head = new Int32Array(count).fill(-1), next = new Int32Array(count).fill(-1), out = [];
    for (let k = t - 1; k >= 0; k--) { const i = q[k]; sum[i] += N[i * NF + nSize]; if (k) { const p = from[i]; sum[p] += sum[i]; next[i] = head[p]; head[p] = i; } }
    const walk = (ids, d) => {
      const g = new Map();
      for (const p of ids) for (let c = head[p]; c !== -1; c = next[c]) {
        const et = ET[E[via[c] * EF]], l = et === 'element' || et === 'hidden' ? '[]' : nm(E[via[c] * EF + 1]).replace(/^.*(part of key|value for).*$/i, '{}').replace(/\d{3,}/g, '#').slice(0, 60);
        const r = g.get(l) || g.set(l, { z: 0, ids: [] }).get(l); r.z += sum[c]; r.ids.push(c);
      }
      for (const [l, r] of [...g].sort((a, b) => b[1].z - a[1].z)) if (r.z > 4 * 1048576 && d < 40) { out.push(' '.repeat(d) + (r.z / 1048576).toFixed(0) + ' ' + l + (r.ids.length > 1 ? ' x' + r.ids.length : '')); walk(r.ids, d + 1); }
    };
    walk([0], 0);
    return out.join('\n');
  };
  const row = ([k, [n, z]]) => (z / 1048576).toFixed(1).padStart(8) + ' MB x' + String(n).padEnd(8) + k;
  const best = (m, n) => [...m].sort((x, y) => y[1][1] - x[1][1]).slice(0, n).map(row).join('\n');
  return `${(all / 1048576).toFixed(0)} MB in ${count} nodes\n— by kind —\n${best(kinds, 14)}\n— by path (nodes of 1 KB and more) —\n${best(by, top)}\n— the whole tree, 4 MB and more (a million small arrays show only here) —\n${tree()}\n`;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(holders(process.argv[2], +(process.argv[3] || 40)));
