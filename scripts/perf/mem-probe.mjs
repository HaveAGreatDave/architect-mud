// WHERE THE GAME'S MEMORY GOES, measured in a Chrome of its own over CDP (docs/proposals/glass-120.md, "Memory").
// A tool to run by hand, not a gate: it needs a dev server up, and the GPU.
//
//   node scripts/perf/mem-probe.mjs serve            opens the Chrome and keeps it (its profile is under the temp folder)
//   curl -s localhost:9391/report                    one report: every thread's JS heap, GL and canvases, and the processes
//   curl -s localhost:9391/report?top=40             with more of the allocation sites
//   curl -s --data-binary 'js' localhost:9391/eval   runs JS in the page (?t=<n> for the n-th thread in the report)
//   curl -s "localhost:9391/holders?t=0&out=x.snap"  who holds a thread's memory: a heap snapshot, read by mem-holders.mjs
//   curl -s localhost:9391/shot > x.png              what's on the screen
//   curl -s localhost:9391/quit
//
// ⚠ HEADLESS, ON THE REAL GPU. A window gets no frames while the monitor's asleep, and the game then loads for ever
// behind its loading screen with every thread idle. SHOW=1 opens a window instead.
// AT is the game's address (http://localhost:3000). GL sizes are worked out from the calls, so they are what was asked
// for, not what the driver keeps; a texture's mips are counted. HOOK=0 counts the page alone, for timing a load;
// HOOK=pause stops every thread at its start so nothing it makes is missed, which can stall a load for minutes.
import { spawn, execFileSync } from 'node:child_process';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import { holders } from './mem-holders.mjs';
import path from 'node:path';

const PAUSE = process.env.HOOK === 'pause';
const PORT = 9390, API = 9391, AT = process.env.AT || 'http://localhost:3000';
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PROFILE = process.env.PROFILE || path.join(os.tmpdir(), 'mem-probe-profile');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs in every thread before any of its code: counts what WebGL2 and the canvases hold, by who asked.
function hook() {
  if (globalThis.__mem) return;
  const live = new Map(), regs = { canvas: new Map() }; let nid = 0;
  const M = globalThis.__mem = { live, ctx: 0 };
  const site = () => {
    const L = (new Error().stack || '').split('\n').slice(1).map((s) => s.trim()).filter((s) => /\.js/.test(s));
    return L.slice(0, 5).map((s) => s.replace(/^at (async )?/, '').replace(/https?:\/\/[^/]+\//, '').replace(/\?[^:)]*/, '').replace(/js\/panels\//, '').replace(/:\d+\)?$/, '')).join(' < ');
  };
  const PX = { 0x8058: 4, 0x8C43: 4, 0x8229: 1, 0x822B: 2, 0x8051: 3, 0x881A: 8, 0x8814: 16, 0x822D: 2, 0x822F: 4, 0x822E: 4, 0x8230: 8, 0x8C3A: 4, 0x81A5: 2, 0x81A6: 4, 0x8CAC: 4, 0x88F0: 4, 0x8CAD: 8, 0x8D7C: 4, 0x8D70: 16, 0x8232: 1, 0x8234: 2, 0x8236: 4, 0x8059: 4, 0x1908: 4, 0x1907: 3, 0x1909: 1, 0x8D62: 2, 0x8056: 2 };
  const put = (o, kind, bytes, what) => { let r = live.get(o.__m); if (!r) { o.__m = ++nid; live.set(o.__m, r = { kind, bytes: 0 }); } r.bytes = bytes; r.what = what; r.site = site(); };
  const proto = globalThis.WebGL2RenderingContext?.prototype;
  if (proto) {
    const BT = { 0x0DE1: 0x8069, 0x8C1A: 0x8C1D, 0x806F: 0x806A, 0x8513: 0x8514 };
    const q = proto.getParameter;
    const bound = (gl, t) => q.call(gl, BT[t >= 0x8515 && t <= 0x851A ? 0x8513 : t]);
    const w = (n, after) => { const f = proto[n]; proto[n] = function (...a) { const r = f.apply(this, a); try { after(this, a, r); } catch { /* a count only */ } return r; }; };
    const tex = (gl, t, bytes, what) => { const o = bound(gl, t); if (o) put(o, 'tex', bytes, what); };
    w('texStorage2D', (gl, [t, lv, f, W, H]) => { let b = 0; for (let i = 0; i < lv; i++) b += Math.max(1, W >> i) * Math.max(1, H >> i); tex(gl, t, b * (PX[f] || 4) * (t === 0x8513 ? 6 : 1), W + 'x' + H + ' L' + lv + ' ' + f.toString(16)); });
    w('texStorage3D', (gl, [t, lv, f, W, H, D]) => { let b = 0; for (let i = 0; i < lv; i++) b += Math.max(1, W >> i) * Math.max(1, H >> i) * (t === 0x806F ? Math.max(1, D >> i) : D); tex(gl, t, b * (PX[f] || 4), W + 'x' + H + 'x' + D + ' L' + lv + ' ' + f.toString(16)); });
    w('texImage2D', (gl, a) => { if (a[1] !== 0) return; const s = a[a.length - 1], W = a.length >= 8 ? a[3] : s.width, H = a.length >= 8 ? a[4] : s.height; tex(gl, a[0], W * H * (PX[a[2]] || 4), W + 'x' + H + ' ' + a[2].toString(16)); });
    w('texImage3D', (gl, a) => { if (a[1] === 0) tex(gl, a[0], a[3] * a[4] * a[5] * (PX[a[2]] || 4), a[3] + 'x' + a[4] + 'x' + a[5]); });
    w('generateMipmap', (gl, [t]) => { const o = bound(gl, t), r = o && live.get(o.__m); if (r && !/ L\d| mip/.test(r.what)) { r.bytes *= 4 / 3; r.what += ' mip'; } });
    const BB = { 0x8892: 0x8894, 0x8893: 0x8895, 0x8A11: 0x8A28, 0x88EB: 0x88ED, 0x88EC: 0x88EF, 0x8F36: 0x8F36, 0x8F37: 0x8F37, 0x8C8E: 0x8C8F };
    w('bufferData', (gl, [t, s, , off, len]) => { const o = q.call(gl, BB[t]); if (o) put(o, 'buf', typeof s === 'number' ? s : len ? len * (s.BYTES_PER_ELEMENT || 1) : s ? s.byteLength : 0, ''); });
    w('renderbufferStorage', (gl, [, f, W, H]) => { const o = q.call(gl, 0x8CA7); if (o) put(o, 'rb', W * H * (PX[f] || 4), W + 'x' + H); });
    w('renderbufferStorageMultisample', (gl, [, s, f, W, H]) => { const o = q.call(gl, 0x8CA7); if (o) put(o, 'rb', W * H * (PX[f] || 4) * Math.max(1, s), W + 'x' + H + ' ms' + s); });
    for (const n of ['deleteTexture', 'deleteBuffer', 'deleteRenderbuffer']) w(n, (gl, [o]) => { if (o && o.__m) live.delete(o.__m); });
  }
  // canvases, weakly
  const CAN = M.canvases = new Set();
  const note = (c) => { CAN.add({ ref: new WeakRef(c), site: site() }); return c; };
  if (globalThis.OffscreenCanvas) { const O = OffscreenCanvas; globalThis.OffscreenCanvas = new Proxy(O, { construct: (T, a) => note(Reflect.construct(T, a, T)) }); }
  if (globalThis.Document) { const f = Document.prototype.createElement; Document.prototype.createElement = function (t, o) { const e = f.call(this, t, o); return String(t).toLowerCase() === 'canvas' ? note(e) : e; }; }
  for (const P of [globalThis.HTMLCanvasElement, globalThis.OffscreenCanvas]) if (P) { const f = P.prototype.getContext; P.prototype.getContext = function (t, o) { const g = f.call(this, t, o); if (g) { this.__ctx = t; if (t === 'webgl2') { g.__seen ||= ++M.ctx; } } return g; }; }
  const nb = globalThis.createImageBitmap; const BM = M.bitmaps = new Set();
  if (nb) globalThis.createImageBitmap = function (...a) { const s = site(); return nb.apply(this, a).then((b) => { BM.add({ ref: new WeakRef(b), site: s }); return b; }); };
  M.report = (top) => {
    const sum = {}, by = new Map();
    const add = (k, s, b, what) => { sum[k] ||= [0, 0]; sum[k][0]++; sum[k][1] += b; const e = by.get(k + ' ' + s) || { k, s, n: 0, b: 0, what }; e.n++; e.b += b; by.set(k + ' ' + s, e); };
    for (const r of live.values()) add(r.kind, r.site, r.bytes, r.what);
    for (const [S, k] of [[CAN, 'cv'], [BM, 'bmp']]) for (const e of S) { const c = e.ref.deref(); if (!c) { S.delete(e); continue; } add(k + (c.__ctx ? ':' + c.__ctx : ''), e.site, c.width * c.height * 4, c.width + 'x' + c.height); }
    return { ctx: M.ctx, sum, top: [...by.values()].sort((a, b) => b.b - a.b).slice(0, top) };
  };
}

const ch = spawn(CHROME, ['--remote-debugging-port=' + PORT, '--user-data-dir=' + PROFILE, '--no-first-run', '--no-default-browser-check', ...(process.env.SHOW ? [] : ['--headless=new', '--use-angle=d3d11', '--enable-gpu']), '--window-size=1920,1080', '--mute-audio',
  '--disable-features=CalculateNativeWinOcclusion', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', 'about:blank'], { stdio: 'ignore' });
let page = null;
for (let i = 0; i < 80 && !page; i++) { try { page = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find((t) => t.type === 'page'); } catch { /* not up yet */ } if (!page) await sleep(250); }
const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(); let id = 0;
await new Promise((r) => { ws.onopen = r; });
const threads = new Map();   // session id ('' for the page) → its script
const crashed = []; let snap = null;
const send = (method, params = {}, sessionId) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id) { waiting.get(d.id)?.(d); waiting.delete(d.id); return; }
  if (d.method === 'HeapProfiler.addHeapSnapshotChunk') { if (snap) fs.writeSync(snap, d.params.chunk); return; }
  if (d.method === 'Inspector.targetCrashed') { crashed.push(new Date().toISOString()); console.log('CRASHED', crashed.at(-1)); }
  if (d.method === 'Target.attachedToTarget') {
    const s = d.params.sessionId; threads.set(s, d.params.targetInfo.url.split('/').pop());
    (async () => { send('Runtime.evaluate', { expression: `(${hook})()` }, s); send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: PAUSE, flatten: true }, s); send('Runtime.runIfWaitingForDebugger', {}, s); })();
    // (said again: a thread started inside another has been seen to miss the first, and then it never starts)
    for (const ms of [100, 400, 1500]) setTimeout(() => { if (threads.has(s)) send('Runtime.runIfWaitingForDebugger', {}, s); }, ms);
  }
  if (d.method === 'Target.detachedFromTarget') threads.delete(d.params.sessionId);
};
threads.set('', 'PAGE');
await send('Page.enable'); await send('Inspector.enable');
await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${hook})()` });
// HOOK=0 times a load with nothing attached to the workers: pausing each one to count for it slows them
if (process.env.HOOK !== '0') await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: PAUSE, flatten: true });
await send('Page.navigate', { url: AT });

const val = async (expression, s) => { const r = await Promise.race([send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, s || undefined), sleep(40000)]); return r ? r.result?.exceptionDetails?.exception?.description || r.result?.result?.value : 'timeout'; };
const mb = (b) => (b / 1048576).toFixed(1).padStart(8);
async function report(top, gc) {
  const out = [];
  // the processes, from Windows
  try {
    const ps = execFileSync('powershell', ['-NoProfile', '-Command', `Get-CimInstance Win32_Process -Filter "name='chrome.exe'" | ? { $_.CommandLine -like '*mem-probe-profile*' } | % { $k='browser'; if ($_.CommandLine -match '--type=(\\S+)') { $k=$matches[1] }; "$k $($_.PrivatePageCount) $($_.WorkingSetSize)" }`], { encoding: 'utf8' });
    for (const l of ps.trim().split(/\r?\n/)) { const [k, p, w] = l.split(' '); if (+p > 1e8) out.push(`process ${k.padEnd(12)} private ${mb(+p)} MB   working ${mb(+w)} MB`); }
  } catch (e) { out.push('no process list: ' + e.message.slice(0, 200)); }
  let i = 0;
  for (const [s, name] of threads) {
    if (gc) await Promise.race([send('HeapProfiler.collectGarbage', {}, s || undefined), sleep(20000)]);
    const h = (await Promise.race([send('Runtime.getHeapUsage', {}, s || undefined), sleep(20000)]))?.result || {};
    const r = await val(`globalThis.__mem ? __mem.report(${top}) : null`, s);
    out.push(`\n[${i++}] ${name}  heap ${mb(h.usedSize || 0)} / ${mb(h.totalSize || 0)} MB  backing ${mb(h.backingStorageSize || 0)} MB  gl contexts ${r?.ctx}`);
    if (r?.sum) { out.push('   ' + Object.entries(r.sum).map(([k, [n, b]]) => `${k} ${n}=${(b / 1048576).toFixed(0)}MB`).join('  ')); for (const t of r.top) if (t.b > 1e6) out.push(`   ${mb(t.b)} MB ${t.k} x${t.n} ${t.what || ''}  ${t.s}`.slice(0, 330)); } else out.push('   ' + r);
  }
  if (crashed.length) out.push('CRASHES ' + crashed.join(' '));
  return out.join('\n') + '\n';
}
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); let body = ''; for await (const c of req) body += c;
  const sess = [...threads.keys()][+(u.searchParams.get('t') || 0)];
  try {
    if (u.pathname === '/report') res.end(await report(+(u.searchParams.get('top') || 14), u.searchParams.has('gc')));
    else if (u.pathname === '/eval') res.end(JSON.stringify(await val(body, sess)) + '\n');
    else if (u.pathname === '/cdp') { const { method, params } = JSON.parse(body); res.end(JSON.stringify((await send(method, params, sess || undefined)).result) + '\n'); }
    else if (u.pathname === '/holders') {
      const file = u.searchParams.get('out') || path.join(os.tmpdir(), 'mem-probe.heapsnapshot');
      snap = fs.openSync(file, 'w');
      await send('HeapProfiler.takeHeapSnapshot', { reportProgress: false }, sess || undefined);
      fs.closeSync(snap); snap = null;
      res.end(holders(file, +(u.searchParams.get('top') || 30)));
    }
    else if (u.pathname === '/shot') res.end(Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 60 })).result.data, 'base64'));
    else if (u.pathname === '/quit') { res.end('bye\n'); await Promise.race([send('Browser.close'), sleep(3000)]); ch.kill(); process.exit(0); }
    else res.end('report, eval, cdp, shot, quit\n');
  } catch (e) { res.end('error ' + e.stack + '\n'); }
}).listen(API, '127.0.0.1', () => console.log('mem-probe on ' + API));
