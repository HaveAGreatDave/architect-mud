// THE BUILD CACHE: the client's static files kept on the device per deploy, so a second visit loads from disk.
//
// Why: every static file is served `no-cache` with an ETag (server/index.js), so a repeat visit downloads nothing
// but still asks the server about each of some three hundred modules, chunks and atlases before it may use one: a
// round trip each, and on Render from a long way off that was most of a warm load. Within one deploy no static file
// changes (the server writes nothing under client/), so they're kept here under the deploy's commit and served
// without asking.
//
// The rule that keeps it safe: A CACHE BELONGS TO ONE BUILD. Each page load (a navigation) asks /health for the
// build it's being served, and every file that page asks for comes from that build's cache or the network, never
// another build's. A deploy is a new commit, so the next load opens a new, empty cache and the old ones are
// deleted. No build (a local server, which has no RENDER_GIT_COMMIT) and nothing is cached: every request goes
// straight to the network, so editing files locally never shows a stale one.
//
// Left to the network: anything not a GET, a Range request, /api, /dev, /admin, /health, this file, and other
// origins. The page HTML itself (a navigation) always comes from the network.

const PREFIX = 'thomas-build-';
const SKIP = /^\/(?:api\/|dev(?:\/|$)|admin(?:\/|$)|health$|sw\.js$)/;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// The build of the latest page load, as a promise of the commit or null. Re-asked if the worker was stopped and
// started again between loads (it keeps no state across that).
let build = null;
function askBuild() {
  build = fetch('/health', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (j && typeof j.build === 'string' && j.build ? j.build : null))
    .catch(() => null);
  build.then((b) => {
    if (!b) return;
    // the old builds' caches go once a page of a new one has loaded
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== PREFIX + b).map((k) => caches.delete(k)))).catch(() => {});
  });
  return build;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.mode === 'navigate') { askBuild(); return; }
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || SKIP.test(url.pathname)) return;
  e.respondWith(fromBuild(req));
});

async function fromBuild(req) {
  const b = await (build || askBuild());
  if (!b) return fetch(req);
  const cache = await caches.open(PREFIX + b);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  // only a whole, plain answer is kept: no 304s, errors or redirects
  if (res.status === 200 && res.type === 'basic') cache.put(req, res.clone()).catch(() => {});
  return res;
}
