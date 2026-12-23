// serve.mjs: the neural voice's test page.
//
//   node tools/voice-fit/neural/web/serve.mjs <pack dir> [--port 5656] [--lan]
//
// The page is at /voice/. Everything else is passed to a Modelshop this starts on the next port,
// so the city and its bench are on the same origin and the page can time the voice beside them.
// --lan listens to the local network, to try it on a phone, and leaves the Modelshop out.
import { createServer, request } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '..', '..', '..', '..');
const args = process.argv.slice(2), PACK = args[0], LAN = args.includes('--lan');
if (!PACK || PACK.startsWith('--')) { console.error('usage: serve.mjs <pack dir> [--port N] [--lan]'); process.exit(2); }
const PORT = args.includes('--port') ? +args[args.indexOf('--port') + 1] : 5656, SHOP = PORT + 1;

const SHIM = `export const readFileSync = (p) => { const x = new XMLHttpRequest(); x.open('GET', '/voice/repo/' + p.replace(/^[/.]+/, ''), false); x.send();
  if (x.status !== 200) throw new Error(p + ': ' + x.status); return x.responseText; };
export const writeFileSync = () => {}, dirname = () => '', join = (...a) => a.filter(s => s && s !== '..').join('/'), fileURLToPath = (u) => u;`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.bin': 'application/octet-stream' };
const REPO = new Set(['formant-cmudict.js', 'oracle-lts.js', 'audio-engine.js', 'oracle-worklet.js'].map(f => `client/shared/${f}`));
// what /voice/ serves, by name: nothing here is a path off the request
const FILES = {
  '': join(HERE, 'index.html'), 'voice.js': join(ROOT, 'client/shared/sibyl/voice.js'), 'kernel.js': join(ROOT, 'client/shared/sibyl/kernel.js'), 'worker.js': join(HERE, 'worker.js'),
  'pack/voice-int8.bin': join(PACK, 'voice-int8.bin'), 'pack/voice-f16.bin': join(PACK, 'voice-f16.bin'),
  'natural-male.json': join(ROOT, 'data/voice/natural-male.json'), 'natural-female.json': join(ROOT, 'data/voice/natural-female.json'),
  'oracle-source.json': join(ROOT, 'client/shared/oracle-source.json'), 'oracle-consonant.json': join(ROOT, 'client/shared/oracle-consonant.json'),
};

createServer(async (req, res) => {
  const path = decodeURIComponent(req.url.split('?')[0]);
  const send = (code, body, type = 'text/plain') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
  try {
    if (path === '/') { res.writeHead(302, { location: '/voice/' }); return res.end(); }
    if (path.startsWith('/voice/')) {
      const name = path.slice(7);
      if (name === 'node-shim.js') return send(200, SHIM, TYPES['.js']);
      if (name === 'synth.mjs') return send(200, (await readFile(join(ROOT, 'tools/voice-fit/synth.mjs'), 'utf8')).replace(/from 'node:\w+'/g, "from '/voice/node-shim.js'"), TYPES['.js']);
      const file = name.startsWith('repo/') && REPO.has(name.slice(5)) ? join(ROOT, name.slice(5)) : FILES[name];
      return file ? send(200, await readFile(file), TYPES[extname(file)]) : send(404, 'not found');
    }
    if (LAN) return send(404, 'not found');
    const up = request({ host: '127.0.0.1', port: SHOP, path: path === '/city' ? '/' : req.url, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${SHOP}` } },
      (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    up.on('error', (e) => send(502, `Modelshop: ${e.message}`));
    req.pipe(up);
  } catch (e) { send(500, String(e.message)); }
}).listen(PORT, LAN ? '0.0.0.0' : '127.0.0.1', () => console.log(`neural voice on http://localhost:${PORT}/voice/`));

if (!LAN) {
  const shop = spawn(process.execPath, [join(ROOT, 'tools/modelshop/serve.mjs'), String(SHOP)], { stdio: 'inherit' });
  process.on('exit', () => shop.kill());
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(0));
}
