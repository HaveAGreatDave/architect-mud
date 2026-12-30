// tune-plan.mjs: ORACLE's plan of a line as tune.py reads it, and a line given a new timing and tune.
//
//   node tools/voice-fit/neural/tune-plan.mjs <jobs.json> <out file> [part of]     a set of recordings' plans, for tune.py prep
//
// jobs.json is [{ voice: <voice.json's voice>, lines: [{ name, text }] }]. Writes <out>.json, the names and how many
// sounds each has, and <out>.f32, COLS numbers a sound. `part of` does only that share of the lines (0 3 is the first third).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { NUC, COLS, features } from '../../../client/shared/sibyl/tune.js';
export { NUC, COLS, features, retime } from '../../../client/shared/sibyl/tune.js';      // the game's own, so what trains is what plays

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const [, , JOBS, OUT, PART = 0, OF = 1] = process.argv, t0 = Date.now();
  const { setup } = await import('../synth.mjs'), { render } = await setup(), { phones, jobs } = JSON.parse(readFileSync(JOBS, 'utf8'));
  const table = new Map(phones.map((p, i) => [p, i])), ix = (p) => table.get(p) ?? 0, idx = [], rows = [], odd = {};
  let k = 0;
  for (const { voice, lines } of jobs) for (const { name, text } of lines) {
    if (k++ % OF !== +PART) continue;
    if (idx.length % 5000 === 4999) console.log(`part ${PART}: ${idx.length + 1} lines, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    const trace = []; render(text, voice, trace, { tracksOnly: true });
    const l = render.last, F = features({ ...l, trace }, l.names.length, l.names.indexOf('av'), ix);
    for (const t of trace) if (t.nuc && !NUC.includes(t.nuc)) odd[t.nuc] = (odd[t.nuc] || 0) + 1;
    idx.push([name, F.length, trace.filter(t => t.p !== 'END').map(t => t.p).join(' ')]); rows.push(Float32Array.from(F.flat()));
  }
  const n = rows.reduce((s, r) => s + r.length, 0), all = new Float32Array(n); let at = 0; for (const r of rows) { all.set(r, at); at += r.length; }
  writeFileSync(OUT + '.f32', Buffer.from(all.buffer)); writeFileSync(OUT + '.json', JSON.stringify(idx));
  console.log(`${idx.length} lines, ${n / COLS} sounds${Object.keys(odd).length ? `; marks it doesn't know: ${JSON.stringify(odd)}` : ''}`);
  process.exit(0);
}
