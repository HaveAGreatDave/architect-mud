// How long each shader program takes to compile cold, alone, in a Chrome of its own with an empty shader cache. A tool
// to run by hand on a quiet machine, not a gate: the numbers are this machine's (docs/proposals/glass-120.md).
//
//   npm run modelshop                                          (it serves the client's modules)
//   node scripts/gl/compile-time.mjs solids.js,interiors.js    every program those files declare
//   node scripts/gl/compile-time.mjs figure-hd.js '#2'         only the names that match
//
// CHROME is the browser's path, if it isn't the usual one; MODELSHOP is the server, if it isn't on :5181.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [, , files, filter = '.'] = process.argv;
if (!files) { console.log('node scripts/gl/compile-time.mjs <gl files, comma separated> [name pattern]'); process.exit(1); }
const PORT = 9378, AT = process.env.MODELSHOP || 'http://localhost:5181', CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'compile-time-'));   // an empty profile, so nothing is cached
const ch = spawn(CHROME, ['--remote-debugging-port=' + PORT, '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', '--window-size=700,400', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let page = null;
for (let i = 0; i < 80 && !page; i++) { try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'); } catch { /* not up yet */ } if (!page) await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map();
await new Promise((r) => { ws.onopen = r; });
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); } };
let id = 0;
const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });

async function timeThem(list, pattern) {
  globalThis.__glNameDeclares = true;
  const at = '/client/game/js/panels/gl/', C = await import(at + 'core/program.js');
  for (const f of list) await import(at + f);
  const gl = document.createElement('canvas').getContext('webgl2'), ext = gl.getExtension('KHR_parallel_shader_compile'), out = [];
  for (const p of C.declaredPrograms().filter((q) => new RegExp(pattern).test(q.name))) {
    const t = performance.now(), prog = C.startProgram(gl, p.vs, p.fs);
    while (!gl.getProgramParameter(prog, ext.COMPLETION_STATUS_KHR) && performance.now() - t < 200000) await new Promise((r) => setTimeout(r, 20));
    out.push([p.name, Math.round(performance.now() - t), gl.getProgramParameter(prog, gl.LINK_STATUS) ? 'ok' : 'FAILED ' + gl.getProgramInfoLog(prog)]);
  }
  return out;
}
try {
  await send('Page.navigate', { url: AT + '/client/game/js/panels/gl/programs.js' });
  await sleep(1500);
  const r = await send('Runtime.evaluate', { expression: `(${timeThem})(${JSON.stringify(files.split(','))}, ${JSON.stringify(filter)})`, awaitPromise: true, returnByValue: true });
  const rows = r.result?.result?.value;
  if (!rows) throw new Error(r.result?.exceptionDetails?.exception?.description || 'no answer; is the Modelshop running at ' + AT + '?');
  for (const [name, ms, how] of rows) console.log(String(ms).padStart(7) + ' ms  ' + name + '  ' + how);
} finally {
  await Promise.race([send('Browser.close'), sleep(2000)]);
  await sleep(1200);
  ch.kill();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Chrome may hold it a moment longer */ }
}
process.exit(0);
