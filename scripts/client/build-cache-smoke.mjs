// The build cache (client/game/sw.js), run whole against a browser cache and a server made up here.
//
// What it holds: a file is served off the device only when its hash is the one the running build lists. Get that wrong
// one way and a player runs last week's module beside this week's, which is a boot that dies on a renamed export; the
// other way and every deploy downloads the whole client again. Neither shows on a local server, where the cache is off.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { HASH_LEN, tableRow } from '../../server/static-assets.js';

const fails = [];
const check = (name, ok, detail = '') => { if (!ok) fails.push(`${name}${detail ? `: ${detail}` : ''}`); };
const AT = 'https://game.test', src = readFileSync('client/game/sw.js', 'utf8');
const etagOf = (v) => `W/"${Buffer.from(v.padEnd(20, '.')).toString('base64url')}"`;

// an answer a page would get from its own origin
const answer = (body, { status = 200, etag = null } = {}) => {
  const r = new Response(body, { status, headers: etag ? { etag } : {} });
  Object.defineProperty(r, 'type', { value: 'basic' });
  const clone = r.clone.bind(r);
  r.clone = () => Object.defineProperty(clone(), 'type', { value: 'basic' });
  return r;
};

// The device: what survives a page load. `http` is the browser's own cache, which hands a copy over without asking.
const device = () => ({ stores: new Map(), http: new Map() });
const server = (build, files) => ({ build, files, listBuild: build, noTags: false, hang: false });

function worker(dev, net) {
  const log = [], on = {};
  const abs = (r) => new URL(typeof r === 'string' ? r : r.url, AT).href;
  const open = (name) => {
    if (!dev.stores.has(name)) dev.stores.set(name, new Map());
    const m = dev.stores.get(name);
    return {
      match: async (r) => m.get(abs(r))?.clone(),
      put: async (r, res) => { m.set(abs(r), res); },
      delete: async (r) => m.delete(abs(r)),
      keys: async () => [...m.keys()].map((url) => ({ url })),
    };
  };
  const fetch = async (r, opts = {}) => {
    const url = new URL(abs(r)), path = url.pathname;
    if (opts.cache === 'only-if-cached') { const h = dev.http.get(path); if (!h) throw new TypeError('not cached'); return answer(h, { etag: etagOf(h) }); }
    if (path === '/health') { log.push(path); if (net.hang) return new Promise((_, no) => opts.signal?.addEventListener('abort', () => no(new Error('timed out')))); return answer(JSON.stringify({ build: net.build })); }
    if (path === '/build-files') { log.push(path); return answer(JSON.stringify({ build: net.listBuild, files: Object.fromEntries(Object.entries(net.files).map(([k, v]) => [k, etagOf(v).slice(3, 3 + HASH_LEN)])) })); }
    const stale = dev.http.get(path);
    if (stale && opts.cache !== 'no-cache') return answer(stale, { etag: etagOf(stale) });
    log.push(path);
    const v = net.files[path];
    if (v == null) return answer('', { status: 404 });
    dev.http.set(path, v);
    return answer(v, { etag: net.noTags ? null : etagOf(v) });
  };
  const self = { addEventListener: (k, f) => { on[k] = f; }, location: { origin: AT }, skipWaiting() {}, clients: { claim: async () => {} } };
  const ctx = vm.createContext({ self, fetch, caches: { open: async (n) => open(n), keys: async () => [...dev.stores.keys()], delete: async (n) => dev.stores.delete(n) },
    URL, Object, Promise, Array, Set, encodeURIComponent, decodeURIComponent, AbortSignal: { timeout: () => { const c = new AbortController(); setTimeout(() => c.abort(), 20); return c.signal; } } });   // (Node's own doesn't keep the process up)
  vm.runInContext(src, ctx);
  const settle = () => new Promise((r) => setTimeout(r, 5));
  return {
    log,
    async load(paths) {
      log.length = 0;
      on.fetch({ request: { mode: 'navigate', url: AT + '/', method: 'GET', headers: new Headers() } });
      const out = {};
      for (const p of paths) {
        let got = null;
        on.fetch({ request: { mode: 'cors', url: AT + p, method: 'GET', headers: new Headers() }, respondWith: (x) => { got = x; } });
        out[p] = got ? await (await got).text() : 'left to the browser';
      }
      await settle();
      return out;
    },
    async keep(urls) { let w = null; on.message({ data: { type: 'keep', urls }, waitUntil: (x) => { w = x; } }); await w; },
  };
}

const PAGE = ['/js/main.js', '/js/a.js', '/shared/b.js', '/assets/wall.png'];
const ONE = { '/js/main.js': 'main 1', '/js/a.js': 'a 1', '/shared/b.js': 'b 1', '/assets/wall.png': 'wall 1' };
const TWO = { ...ONE, '/js/a.js': 'a 2' };
const asked = (w) => w.log.filter((p) => p !== '/health').join(' ');

// a visit, then another, then one after a deploy that changed one file
{
  const dev = device(), net = server('one', ONE);
  dev.stores.set('thomas-build-old', new Map([[AT + '/js/a.js', answer('a 0', { etag: etagOf('a 0') })]]));
  const w = worker(dev, net);
  const first = await w.load(PAGE);
  check('a first visit gets the build it asked for', PAGE.every((p) => first[p] === ONE[p]), JSON.stringify(first));
  check('the old per-deploy caches go', ![...dev.stores.keys()].some((k) => k.startsWith('thomas-build-')));
  const again = await worker(dev, net).load(PAGE);
  check('a second visit is served from the device', PAGE.every((p) => again[p] === ONE[p]));
  const w2 = worker(dev, net); await w2.load(PAGE);
  check('and asks only which build it is', w2.log.join(' ') === '/health', w2.log.join(' '));

  Object.assign(net, server('two', TWO));
  const w3 = worker(dev, net), after = await w3.load(PAGE);
  check('after a deploy every file is the new build’s', PAGE.every((p) => after[p] === TWO[p]), JSON.stringify(after));
  check('and only what it changed is downloaded', asked(w3) === '/build-files /js/a.js', asked(w3));
  const lists = [...dev.stores.get('thomas-files').keys()].filter((k) => k.includes('/build-files'));
  check("the last deploy's list goes", lists.length === 1 && lists[0].endsWith('?b=two'), lists.join(' '));

  const gone = { ...TWO }; delete gone['/shared/b.js'];
  Object.assign(net, server('three', gone));
  await worker(dev, net).load(['/js/main.js']);
  check('a file the build no longer has is deleted', !dev.stores.get('thomas-files').has(AT + '/shared/b.js'));
}
// the two answers from two servers, mid-deploy: nothing is kept under the wrong build
{
  const dev = device(), net = { ...server('one', TWO), listBuild: 'two' }, w = worker(dev, net);
  const got = await w.load(PAGE);
  check('mid-deploy the page still loads', got['/js/a.js'] === 'a 2');
  check('and nothing is kept', !dev.stores.get('thomas-files')?.size);
}
// a list a file doesn't match: the page this list is for got a newer server's file. It's shown, and not kept.
{
  const dev = device(), net = server('one', ONE), w = worker(dev, net);
  await w.load(['/js/main.js']);
  net.files = TWO;   // the server moves on, under a page that keeps its list
  let got = null;
  got = await worker(dev, { ...net, build: 'one' }).load(['/js/a.js']);
  check("a newer server's file is passed on", got['/js/a.js'] === 'a 2');
  check('and not kept as the old build’s', !dev.stores.get('thomas-files').has(AT + '/js/a.js'));
}
// a local server, a server that never answers, and one whose files carry no ETag
{
  const local = worker(device(), server(null, ONE));
  check('with no build everything comes from the network', (await local.load(PAGE))['/js/a.js'] === 'a 1' && !local.log.includes('/build-files'));
  const hung = worker(device(), { ...server('one', ONE), hang: true });
  check("a server that never answers /health doesn't hold the page", (await hung.load(PAGE))['/js/a.js'] === 'a 1');
  const dev = device(), bare = worker(dev, { ...server('one', ONE), noTags: true });
  await bare.load(['/js/a.js']);
  check('a file with no ETag is fetched once and not kept', asked(bare) === '/build-files /js/a.js' && !dev.stores.get('thomas-files').has(AT + '/js/a.js'), asked(bare));
}
// what the page fetched before the worker ran, taken from the browser's own cache
{
  const dev = device(), net = server('one', ONE), w = worker(dev, net);
  dev.http.set('/js/main.js', 'main 1'); dev.http.set('/js/a.js', 'a 0');
  await w.load([]); w.log.length = 0;
  await w.keep([...PAGE.map((p) => AT + p), AT + '/api/login/sky', 'https://elsewhere.test/x.js']);
  const kept = dev.stores.get('thomas-files');
  check('what the browser holds is kept', kept.has(AT + '/js/main.js'));
  check("a copy from another build isn't, nor one it hasn't got", !kept.has(AT + '/js/a.js') && !kept.has(AT + '/shared/b.js'));
  check('and none of it goes to the network', !w.log.length, w.log.join(' '));
}
{
  const got = await worker(device(), server('one', ONE)).load(['/api/login/sky', '/dev/index.js', '/health', '/build-files', '/sw.js']);
  check('the server’s own answers are left alone', Object.values(got).every((v) => v === 'left to the browser'), JSON.stringify(got));
}
check('the list names files by address', tableRow('game/js/main.js', 'W/"abcdefghijklmnop"')?.join() === '/js/main.js,abcdefghijkl' && tableRow('shared/x.js', 'W/"abcdefghijklmnop"')?.[0] === '/shared/x.js');
check("and leaves out the page, the dev panel and the worker", !tableRow('game/index.html', 'W/"x"') && !tableRow('devpanel/js/a.js', 'W/"x"') && !tableRow('game/sw.js', 'W/"x"'));

if (fails.length) { for (const f of fails) console.error(`✗ build-cache: ${f}`); process.exit(1); }
console.log('✓ build cache');
process.exit(0);
