// A layer the build's hand leaves out records nothing on the build's thread (gl/stream-tape.js __packQuiet).
//
// The build worker draws on a packing GL, where every vertex stream records its writes for the drawing half to play
// from the hand. A layer `viewHand` doesn't carry is never drained, so its tape grows by a copy of its upload every
// build: the cloud deck alone was over 1 MB a second with the player stood still, until the tab ran out of memory
// (2026-12-17). So such a layer is made inside `unhanded()` in gl/context.js, which makes its streams record nothing.
//
// Two checks: a quiet stream records nothing and a loud one still records, and every layer gl/context.js makes that
// has a stream of its own is either one `viewHand` hands or is made inside `unhanded()`.
import fs from 'node:fs';
import { makePackGL } from '../../client/game/js/panels/gl/stream-tape.js';
import { makeVertexStream } from '../../client/game/js/panels/gl/stream.js';

let bad = 0;
const fail = (m) => { bad++; console.error('pack-quiet: ' + m); };

const gl = makePackGL();
const loud = makeVertexStream(gl, null, 4, [], 64);
gl.__packQuiet(true);
const quiet = makeVertexStream(gl, null, 4, [], 64);
gl.__packQuiet(false);
const data = new Float32Array(400);
for (let i = 0; i < 5; i++) { loud.write(data, 400); quiet.write(data, 400); quiet.writeRange(data, 0, 40); }
if (loud.drain().length !== 5) fail('a stream made outside __packQuiet stopped recording its writes');
if (quiet.ops.length) fail('a stream made inside __packQuiet recorded ' + quiet.ops.length + ' writes');
if (quiet.capacity < 400) fail("a quiet stream lost track of its capacity (" + quiet.capacity + '), which the layer still reads');

// Which layer modules make a stream of their own
const dir = new URL('../../client/game/js/panels/gl/', import.meta.url);
const src = fs.readFileSync(new URL('context.js', dir), 'utf8');
const streamy = new Set();
for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'\.\/([\w-]+\.js)'/g)) {
  let f; try { f = fs.readFileSync(new URL(m[2], dir), 'utf8'); } catch { continue; }
  if (!/makeVertexStream\(|makePagedStream\(|createArena\(|keptArena\(/.test(f)) continue;
  for (const n of m[1].split(',')) { const k = n.trim().split(/\s+as\s+/).pop(); if (/^create\w+$/.test(k)) streamy.add(k); }
}
const handBody = src.slice(src.indexOf('function viewHand()'), src.indexOf('function viewHand()') + 1500);
const handed = new Set([...handBody.matchAll(/(\w+) \? \1\.hand\(\)/g)].map((m) => m[1]));
for (const m of src.matchAll(/(\w+)\s*=\s*(unhanded\(\(\) => )?(create\w+)\(gl\b/g)) {
  const [, v, wrapped, fn] = m;
  if (!streamy.has(fn) || wrapped || handed.has(v)) continue;
  fail(`gl/context.js makes \`${v} = ${fn}(gl…)\`, a layer with a stream of its own, and viewHand doesn't hand it: make it inside unhanded(() => …)`);
}
if (!handed.size || !streamy.size) fail('found no handed layers or no layers with streams: the checks above read nothing');
if (bad) process.exit(1);
