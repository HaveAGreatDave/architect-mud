// THE BUILD CACHE: the client's static files kept on the device, so a second visit loads from disk, and a deploy only
// downloads what it changed.
//
// Why: every static file is served with a minute's freshness and an ETag (server/index.js), so a repeat visit
// downloads nothing but still asks the server about each of some seven hundred modules, chunks and atlases before it
// may use one. On the live site that was 9.7 s before the page painted, against 0.4 to 2.5 s from here (one run each
// way, 2026-12-27). It used to be a cache per deploy, so every deploy threw all of it away for the few files it had changed.
//
// The rule that keeps it safe: A FILE IS ONLY SERVED FROM HERE IF ITS HASH IS THE ONE THIS BUILD LISTS. Each page load
// (a navigation) asks /health for the build it's being served, then /build-files for that build's list of every file
// and its hash (kept here too, so it's fetched once a deploy). A kept file carries its own hash in its ETag. The same,
// and it's this build's file whichever deploy it came down in; different, and it's fetched again and replaced. No build
// (a local server, which has no RENDER_GIT_COMMIT) and nothing is served from here: every request goes straight to the
// network, so editing files locally never shows a stale one.
//
// Left to the network: anything the list doesn't have, anything not a GET, a Range request, /api, /dev, /admin,
// /health, /build-files, this file, and other origins. The page HTML itself (a navigation) always comes from the network.

const CACHE = 'thomas-files';
const OLD = 'thomas-build-';          // the per-deploy caches this replaced, deleted when seen
const LIST = '/build-files';
const SKIP = /^\/(?:api\/|dev(?:\/|$)|admin(?:\/|$)|health$|build-files$|sw\.js$)/;
// Every file of a page waits on these two answers, so a server that takes the request and never replies can't hold the
// page: past this it loads from the network as if there were no cache.
const ASK_MS = 6000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const ask = (url) => fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(ASK_MS) });

// The build of the latest page load, as a promise of { build, files } or null. Re-asked if the worker was stopped and
// started again between loads (it keeps no state across that).
let build = null;
function askBuild() {
  build = ask('/health')
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (j && typeof j.build === 'string' && j.build ? listOf(j.build) : null))
    .catch(() => null);
  return build;
}

async function listOf(id) {
  const cache = await caches.open(CACHE), url = LIST + '?b=' + encodeURIComponent(id);
  const kept = await cache.match(url);
  if (kept) return kept.json();
  const res = await ask(url);
  if (!res.ok) return null;
  const copy = res.clone(), list = await res.json();
  // in the middle of a deploy the two answers can come from two servers; this load goes without, and the next asks again
  if (list.build !== id || !list.files) return null;
  await cache.put(url, copy);
  tidy(url, list.files).catch(() => {});
  return list;
}

// Once a deploy: the last one's list goes, and any file this build no longer has. (A changed file is replaced when it's
// next asked for.)
async function tidy(url, files) {
  for (const k of await caches.keys()) if (k.startsWith(OLD)) await caches.delete(k);
  const cache = await caches.open(CACHE);
  for (const req of await cache.keys()) {
    const u = new URL(req.url);
    if (u.pathname === LIST ? u.pathname + u.search !== url : !hashFor(files, u)) await cache.delete(req);
  }
}

function hashFor(files, url) {
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch { return null; }
  return Object.hasOwn(files, path) ? files[path] : null;
}
// Whether an answer is the file with this hash; null when it doesn't say.
function isFile(res, hash) {
  const tag = res.headers.get('etag');
  return tag ? tag.replace(/^W\//, '').startsWith('"' + hash) : null;
}
// only a whole, plain answer is kept: no 304s, errors or redirects
const whole = (res) => res.status === 200 && res.type === 'basic';

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.mode === 'navigate') { askBuild(); return; }
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || SKIP.test(url.pathname)) return;
  e.respondWith(fromBuild(req, url));
});

async function fromBuild(req, url) {
  const b = await (build || askBuild());
  const hash = b && hashFor(b.files, url);
  if (!hash) return fetch(req);
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit && isFile(hit, hash)) return hit;
  let res = await fetch(req);
  // the browser's own cache may hand over the last deploy's copy without asking (stale-while-revalidate): ask
  if (whole(res) && isFile(res, hash) === false) res = await fetch(req, { cache: 'no-cache' });
  if (whole(res) && isFile(res, hash)) cache.put(req, res.clone()).catch(() => {});
  return res;
}

// A FIRST VISIT'S FILES. The page loads before this worker is running, so most of what it fetched never came through
// here, and the second visit used to ask about all of it. The page sends the addresses once it's settled (main.js) and
// they're taken out of the browser's own cache: 'only-if-cached' never goes to the network, and a copy that's gone or
// isn't this build's is left for the next time it's asked for.
self.addEventListener('message', (e) => {
  if (e.data?.type === 'keep' && Array.isArray(e.data.urls)) e.waitUntil(keep(e.data.urls).catch(() => {}));
});
async function keep(urls) {
  const b = await (build || askBuild());
  if (!b) return;
  const cache = await caches.open(CACHE);
  for (const u of new Set(urls)) {
    const url = new URL(u, self.location.origin);
    if (url.origin !== self.location.origin || SKIP.test(url.pathname)) continue;
    const hash = hashFor(b.files, url);
    if (!hash) continue;
    const had = await cache.match(url.href);
    if (had && isFile(had, hash)) continue;
    const res = await fetch(url.href, { cache: 'only-if-cached', mode: 'same-origin' }).catch(() => null);
    if (res && whole(res) && isFile(res, hash)) await cache.put(url.href, res).catch(() => {});
  }
}
