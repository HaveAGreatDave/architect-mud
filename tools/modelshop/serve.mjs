// THE MODELSHOP — the editor for GLASS building models.
//
//   npm run modelshop            → http://localhost:5181
//   npm run modelshop -- 5200    → pick another port
//   npm run bestiary             → the same, opened in the browser on /bestiary.html (`--open=<page>`); if the
//                                  Modelshop is already running, it just opens the page
//
// Local-only. Do not expose it.
//
// GLASS — Geometry, Lights, Aircraft, Streets & Structures — is the renderer in
// client/game/js/panels/windshield.js: CPU only, a plain 2D canvas, no WebGL, faces
// queued and flushed back-to-front because there is no depth buffer. Every building
// in the flight sim and the truck cab is one of its ~145 model arms, and until this
// tool the only way to look at one was to fly to it.
//
// WHY IT IS ITS OWN SERVER, BESIDE THE STUDIO RATHER THAN INSIDE IT
// ─────────────────────────────────────────────────────────────────
// Same argument scripts/dev.mjs makes about the Studio: no database in this process,
// validation on the request path, and nothing that could stall the game server's tick
// loop. Separate from the Studio because the Studio's client is a top-down 2-D tile
// editor with zero imports, and this one must `import` windshield.js as a module —
// a different serving story and a different module graph. Two small tools beat one
// tool with two personalities.
//
// THE PREVIEW IS THE SHIP. The browser imports the REAL renderer and calls
// renderModelPreview(), which is a named entry into the real drawTypeModel. This
// server owns no geometry, no palette and no camera, so it cannot draw a building
// the sim would not. That is the same contract the Studio states about derive.mjs,
// and it is why the one interesting route here is a static file server.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, writeFile, unlink, mkdir, rm } from 'node:fs/promises';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tmpdir, homedir } from 'node:os';
import { dirname, join, normalize, sep } from 'node:path';
// The validator and the compile the BUILD uses, not a second opinion — see the write path below.
import { validateModel } from '../../client/shared/building-model-schema.js';
import { bakeModels, readModelFiles, renderModule, OUT as BAKE_OUT } from '../../scripts/shapes/bake-models.mjs';
import { bakeVehicles, readVehicleFiles, renderModule as renderVehicleModule, renderMeshModule, MESH_OUT } from '../../scripts/shapes/bake-vehicles.mjs';
// A mesh file is written in the one format the CLI and the converters also write, so a save from
// here is never a whole-file diff (see formatMesh).
import { formatMesh } from '../../client/shared/vehicle-mesh.js';
import { validateVehicleRow, vehicleFileName } from '../../client/shared/vehicle-model-schema.js';
import { bakeFauna, readFaunaFiles, renderModule as renderFaunaModule } from '../../scripts/shapes/bake-fauna.mjs';
import { validateFaunaRow, faunaFileName } from '../../client/shared/fauna-model-schema.js';
import { readClipFiles, planSave, CLIP_DIR, CLIP_MODULE } from '../../scripts/shapes/bake-clips.mjs';
import { readClipEdits, planClipEdit, ACTOR_CLIP_DIR, ACTOR_CLIP_MODULE } from '../../scripts/shapes/bake-actor-clips.mjs';
// The canonical serialiser every content file in this repo is written with. Object keys sort,
// ARRAY ORDER IS PRESERVED — which matters here, because a segment list is a paint order.
import { canonicalJson } from '../../scripts/content/lib.mjs';
import { floorsFor } from '../../client/shared/skyline-scale.js';
// The Room Lab's building: the same plans and payload the roomstage plugin sends (docs/proposals/building-stage.md).
import { walkPlans, buildingView, zoneSpecOf, placeFrom, streetDoorAt } from '../../client/shared/building-graph.js';
import { roomSpecOf } from '../../client/shared/room-layout.js';
import { doorStyleFor } from '../../client/shared/door-styles.js';
import { npcFigure } from '../../client/shared/figure-text.js';
import { labCatalog, labArrange, stampsOf } from './room-files.mjs';
// The Item Forge: a local model reads a description and drafts an item recipe and its item file (item-forge.mjs).
import { forgeRoute } from './item-forge.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
// Where tools/mesh-gen writes its references: one folder each, a mesh, its source image and meta.json.
const MESH_REF_DIR = join(ROOT, 'tools', 'mesh-gen', 'out');
// The one generate.py run the Reference page may have going (see /api/mesh-gen).
let meshJob = null;
const MODEL_DIR = join(ROOT, 'content', 'building_models');
const VEHICLE_DIR = join(ROOT, 'content', 'vehicle_models');
const VEHICLE_BAKE_OUT = join(ROOT, 'client', 'shared', 'vehicle-models.js');
const FAUNA_DIR = join(ROOT, 'content', 'fauna_models');
const FAUNA_BAKE_OUT = join(ROOT, 'client', 'shared', 'fauna-models.js');
const PORT = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a))) || 5181;
// `--open=/page.html` opens that page in the browser once the server is listening
const OPEN = (process.argv.slice(2).find((a) => a.startsWith('--open=')) || '').slice('--open='.length);
function openInBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  try { spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref(); } catch { console.log(`Open ${url} in your browser.`); }
}

const send = (res, code, body, type = 'application/json') => {
  // js-profiling lets a page sample itself (`new Profiler(...)`), which is how a bench finds its JS hot spots
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'document-policy': 'js-profiling' });
  res.end(body);
};
const json = (res, code, obj) => send(res, code, JSON.stringify(obj));

// Capped, because a local tool is still a server and an unbounded read is an unbounded read.
const MAX_BODY = 2 * 1024 * 1024;
// A frame is a different size of thing from a model file — see the /api/shot route.
const MAX_SHOT = 32 * 1024 * 1024;
const SHOT_DIR = join(tmpdir(), 'architect-shots');

function readBody(req, cap) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', (c) => {
      n += c.length;
      if (n > cap) { reject(new Error('request body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', (c) => {
      n += c.length;
      if (n > MAX_BODY) { reject(new Error('request body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (e) { reject(new Error('body is not valid JSON: ' + e.message)); }
    });
    req.on('error', reject);
  });
}

// ── THE ONE ROUTE THE STUDIO DOES NOT HAVE ──────────────────────────────────
// The browser resolves windshield.js's own relative imports itself, so it is not
// enough to serve that one file — the whole subtree it reaches has to be there,
// under its real paths, or every import specifier in it is a 404.
//
// So: an ALLOWLIST OF DIRECTORIES, not a root. `content/`, `server/`, `plugins/`,
// `.env*` and the git tree are unreachable by construction rather than by a filter
// somebody has to remember to update. On top of that the resolved path is checked to
// still be inside its allowed directory after normalisation, which is what actually
// stops `..` — a character-class test on the request path is not enough here, because
// unlike the Studio's zone-icon route these paths legitimately contain slashes and
// dots. Local-only tool or not, a traversal reads any file on the machine.
const SERVE_DIRS = [
  join(ROOT, 'client', 'game', 'js'),
  join(ROOT, 'client', 'game', 'assets'),
  join(ROOT, 'client', 'shared'),
];
const MIME = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.obj': 'text/plain; charset=utf-8',
  '.jpeg': 'image/jpeg',
};
const mimeOf = (p) => MIME[/\.[a-z0-9]+$/i.exec(p)?.[0]?.toLowerCase()] || 'application/octet-stream';

function resolveServed(path) {
  const abs = normalize(join(ROOT, decodeURIComponent(path).replace(/^\/+/, '')));
  for (const dir of SERVE_DIRS) if (abs === dir || abs.startsWith(dir + sep)) return abs;
  return null;
}

// Scanned once and cached: ~15k zone files, and the answer only changes when the world does.
// Restart the tool after a world edit — it is a local tool, and a stat-per-file watcher would
// cost more than it is worth.
let _bindables = null;
function bindables() {
  if (_bindables) return _bindables;
  const dir = join(ROOT, 'content', 'zones');
  const types = new Map(), names = new Map();
  // Every (type, name-slug) pair an outside tile stands as, on the live map and on the holding map.
  // The browser resolves each pair the way modelFor does (named model first, then the type) to
  // tell a model the city draws from one only a set-aside building draws, or nothing does.
  const drawn = { world: new Set(), aside: new Set() };
  let building = 0, named = 0;
  try {
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      let z;
      try { z = JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch { continue; }
      const bt = z.flags?.building_type;
      if (!bt) continue;
      building++;
      const bn = z.flags.building_name || null;
      if (bn) named++;
      // ⚠ THE STOREY COUNT THE GAME WILL DRAW THIS TILE AT — the same `floorsFor` the renderer
      // resolves, so the Modelshop previews a model at the height it actually stands in the world
      // rather than at a fixed six floors. Counted per target and the commonest value kept.
      const fl = floorsFor(bt, Number(z.flags.floors) || 0);
      // ⚠ ONLY THE TILE THE CITY DRAWS VOTES. Interior rooms carry the building's name and type
      // too and have no `floors` of their own, so left in they outvote the one exterior tile — the
      // marina came out at 2 storeys against the 9 its facade authors.
      const outside = !z.parent_zone && !z.flags.is_interior;
      const vote = (row, k = 'fl') => { if (!outside) return; row[k] = row[k] || {}; row[k][fl] = (row[k][fl] || 0) + 1; };
      const map = z.map_id === 'map_world' ? 'world' : z.map_id === 'map_set_aside' ? 'aside' : null;
      if (outside && map) drawn[map].add(bt + '|' + (bn ? bn.toLowerCase().replace(/[^a-z0-9]+/g, '') : ''));
      const t = types.get(bt) || { key: bt, tiles: 0, unnamed: 0 };
      t.tiles++; if (!bn) { t.unnamed++; vote(t); }
      // A type is also drawn on named tiles whose name has no model of its own; that tally is used
      // only when the type has no unnamed tile at all.
      vote(t, 'flAll');
      types.set(bt, t);
      if (bn) {
        const n = names.get(bn) || { key: bn, tiles: 0, type: bt, slug: bn.toLowerCase().replace(/[^a-z0-9]+/g, '') };
        n.tiles++; vote(n);
        names.set(bn, n);
      }
    }
  } catch { /* no content tree — the editor degrades to a free-text bind */ }
  const bySize = (a, b) => b.tiles - a.tiles || a.key.localeCompare(b.key);
  for (const row of [...types.values(), ...names.values()]) {
    const best = Object.entries(row.fl || row.flAll || {}).sort((a, b) => b[1] - a[1])[0];
    row.floors = best ? Number(best[0]) : null;
    delete row.fl; delete row.flAll;
  }
  _bindables = {
    types: [...types.values()].sort(bySize),
    names: [...names.values()].sort(bySize),
    buildingTiles: building,
    namedTiles: named,
    drawn: { world: [...drawn.world], aside: [...drawn.aside] },
  };
  return _bindables;
}

// What the Room Lab opens. Zones and furniture are read once per request off content/: it's a tool,
// and a room you've just edited should open as it now is.
// ROOMS NOT IN content/ YET: tools/modelshop/drafts/<name>.json, { zones, maps, furniture } as content/ would hold them (and
// `cells`, its tiles as the flight world has them), for a
// building being shown for approval. Only the Room Lab reads them, so nothing in one can reach the game or a deploy.
function drafts() {
  const out = { zones: [], maps: [], furniture: [], cells: {} }, dir = join(HERE, 'drafts');
  let files = []; try { files = readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return out; }
  for (const f of files) try { const d = JSON.parse(readFileSync(join(dir, f), 'utf8')); for (const k of ['zones', 'maps', 'furniture']) out[k].push(...(d[k] || [])); Object.assign(out.cells, d.cells || {}); } catch (e) { console.warn('draft', f, e.message); }
  return out;
}
function roomLab(zoneId, parked = null) {
  const zdir = join(ROOT, 'content', 'zones'), fdir = join(ROOT, 'content', 'furniture');
  const DR = drafts(), drafted = new Map(DR.zones.map((z) => [z.id + '.json', z]));
  const read = (dir, f) => { try { return JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch { return (dir === zdir && drafted.get(f)) || null; } };
  if (!zoneId) {
    const out = DR.zones.filter((z) => z.flags?.room).map((z) => ({ id: z.id, name: z.name }));
    for (const f of readdirSync(zdir)) {
      const z = f.endsWith('.json') ? read(zdir, f) : null;
      if (z?.flags?.is_apartment || z?.flags?.room) out.push({ id: z.id, name: z.name });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
  const zone = read(zdir, zoneId + '.json');
  if (!zone) return { error: 'no such zone' };
  const inner = zone.exits?.in ? read(zdir, zone.exits.in + '.json') : null;
  const annex = inner && inner.exits?.out === zone.id && inner.parent_zone === zone.id ? inner : null;
  // a room on a building's walk: its doorways and the rooms past them, as the plugin sends them, with
  // each one's furniture rows (`nextRows`) for the page to lay out as the plugin does
  const plans = labPlans(), bld = plans.zones && plans.map.get(zone.id);
  const building = bld ? buildingView(bld, zone.id, labStyled(zoneSpecOf(plans.zones, zone), zone), { specOf: labSpecOf, nameOf: (id) => plans.zones.get(id)?.name || '', parked }) : null;
  // a lift car: its panel, the floors it stops at with the lobby as 1, lit where it's parked
  const fl = zone.flags?.elevator && Array.isArray(zone.flags.elevator_floors) ? zone.flags.elevator_floors : null;
  const lift = fl ? { floors: [{ n: 1, label: 'Lobby' }, ...fl.map((f) => ({ n: Number(f.n), label: f.label }))].sort((a, b) => a.n - b.n), at: Number(fl.find((f) => f.zone === parked)?.n) || 1 } : null;
  const next = new Set((building?.building.neighbours || []).map((n) => n.zone)), nextRows = {};
  // a room next door's en-suite is furnished too, as the plugin's roomPieces does it (`nextAnnexRows`, by the room)
  const nextAnnex = new Map((building?.building.neighbours || []).filter((n) => n.spec.annex?.zone).map((n) => [n.spec.annex.zone, n.zone])), nextAnnexRows = {};
  // and is laid out from its own spec, the plugin's stageSpec, not from how it stands as seen from here: the same
  // pieces it has once you're in it, which is what lets the Stage keep a room it built ahead (room-stage.js bakedMesh)
  const nextSpecs = Object.fromEntries((building?.building.neighbours || []).map((n) => [n.zone, buildingView(bld, n.zone, labSpecOf(n.zone), { specOf: labSpecOf }).spec]));
  const rows = [], annexRows = [];
  for (const f of [...readdirSync(fdir), ...DR.furniture]) {
    const r = typeof f !== 'string' ? f : f.endsWith('.json') ? read(fdir, f) : null;
    if (r?.zone_id === zone.id) rows.push(r);
    else if (annex && r?.zone_id === annex.id) annexRows.push(r);
    else if (r && next.has(r.zone_id)) (nextRows[r.zone_id] ||= []).push(r);
    else if (r && nextAnnex.has(r.zone_id)) (nextAnnexRows[nextAnnex.get(r.zone_id)] ||= []).push(r);
  }
  let t = zone;
  for (let hop = 0; hop < 4 && t && t.map_id !== 'map_world'; hop++) t = t.parent_zone ? read(zdir, t.parent_zone + '.json') : null;
  // `stamps`: each of this room's rows as its file stood when read, which the arrange mode's Save sends back
  // (room-files.mjs labArrange), so a file changed since is never overwritten
  return { zone, annex, rows, annexRows, tile: t ? { x: t.grid_x, y: t.grid_y } : null, building, nextRows, nextAnnexRows, nextSpecs, lift, stamps: stampsOf(rows) };
}
// Every room of the building a zone is on, for GLASS's one-world interiors (docs/proposals/one-world-interiors.md):
// each room's spec as the plugin builds it, its furniture rows, and its frame (where it stands, as plugins/roomstage
// frameOf works it out), with the building's tile. Null rooms when the zone isn't on a building's walk.
const LAB_BEARING = { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 };
function buildingRooms(zoneId) {
  const plans = labPlans(), bld = plans.zones && plans.map.get(zoneId);
  if (!bld) return { rooms: null };
  const ids = Object.keys(bld.plan.rooms), want = new Set(ids), rows = {};
  const fdir = join(ROOT, 'content', 'furniture');
  for (const f of [...readdirSync(fdir), ...drafts().furniture]) {
    if (typeof f === 'string' && !f.endsWith('.json')) continue;
    let r = null; try { r = typeof f === 'string' ? JSON.parse(readFileSync(join(fdir, f), 'utf8')) : f; } catch { continue; }
    if (r && want.has(r.zone_id)) (rows[r.zone_id] ||= []).push(r);
  }
  let t = plans.zones.get(bld.b.entry);
  for (let hop = 0; hop < 4 && t && t.map_id !== 'map_world'; hop++) t = t.parent_zone ? plans.zones.get(t.parent_zone) : null;
  if (!t) return { rooms: null };
  const side = LAB_BEARING[String(t.flags?.entrance || '').toLowerCase()] ?? bld.plan.rooms[bld.b.entry]?.face ?? 0;
  const rooms = [], along = Number(plans.zones.get(bld.b.entry)?.flags?.room?.street_door?.along) || 0;
  for (const id of ids) {
    const R = bld.plan.rooms[id], entry = placeFrom(bld.plan, id, bld.b.entry);
    if (!entry) continue;
    // a vessel's rooms (the Echelon's) stand in her own frame, not on a street: plugins/roomstage buildingRoomsNear
    const vp = t.flags?.vessel ? t.flags.vessel_plan || {} : null;
    const frameAt = (floor) => (vp ? { vessel: { sx: R.at[0], fz: +(R.at[1] + (Number(vp.fz) || 0)).toFixed(3), face: R.face, floor, deck: Number(vp.deck_m) || 0 } } : { entry: entry.at, front: bld.plan.rooms[bld.b.entry].face, side, floor, face: R.face, door: streetDoorAt(bld.plan, bld.b.entry), ...(along ? { along } : {}) });
    // A lift car comes once for each landing it stops at, parked there, keyed `car@landing`, the ground floor's first:
    // plugins/roomstage buildingRoomsNear does the same for the street view, and frameOf puts the car on that stop's floor.
    const car = bld.plan.lifts?.[id];
    if (car) {
      for (const stop of [...(car.ground ? [{ zone: car.ground, ground: true }] : []), ...(car.stops || [])]) {
        const spec = buildingView(bld, id, labSpecOf(id), { specOf: labSpecOf, parked: stop.ground ? null : stop.zone }).spec;
        if (!spec) continue;
        rooms.push({ zone: id, key: id + '@' + stop.zone, stop: stop.zone, name: plans.zones.get(id)?.name || id, spec, rows: rows[id] || [], frame: frameAt(stop.ground ? R.floor : stop.y) });
      }
      continue;
    }
    const spec = buildingView(bld, id, labSpecOf(id), { specOf: labSpecOf }).spec;
    if (!spec) continue;
    rooms.push({ zone: id, name: plans.zones.get(id)?.name || id, spec, rows: rows[id] || [], frame: frameAt(R.floor) });
  }
  // the entry room's street door, as plugins/roomstage reads it for the street (client/shared/street-door.js)
  // and the door as plugins/roomstage streetDoorsNear lists it for the street view on foot, which places the rooms behind it
  const sd = plans.zones.get(bld.b.entry)?.flags?.room?.street_door || null, edge = String(t.flags?.entrance || '').toLowerCase();
  const front = (rooms.find((r) => r.zone === bld.b.entry)?.spec.openings || []).find((o) => o.kind === 'front');
  const door = front && LAB_BEARING[edge] !== undefined ? { gx: t.grid_x, gy: t.grid_y, edge, w: +Math.abs(front.b - front.a).toFixed(2), kind: front.slide ? (front.swing ? 'swing' : 'sliding') : 'hololock', slide: !!front.slide, ...(front.swing ? { swing: true } : {}) } : null;
  return { tile: { x: t.grid_x, y: t.grid_y }, rooms, street_door: sd, door, facade: t.id, ...(t.flags?.vessel ? { vessel: true, ship: t.id } : {}) };
}
// Every zone and map in content/, read once (17,000 files, a few seconds) the first time a room on a
// building is asked for. Restart the Modelshop to see an edited building.
let labCache = null;
// with its en-suite, as the roomstage plugin builds it, so the lab draws the plan the game does
const labSpecOf = (id) => { const z = labCache?.zones.get(id); return z ? labStyled(zoneSpecOf(labCache.zones, z), z) : null; };
// ...and the look of its doors, by the place it stands in (client/shared/door-styles.js)
const labStyled = (spec, z) => {
  const s = spec && doorStyleFor(z, (id) => labCache.zones.get(id), (id) => labCache.regions.get(id));
  return s && s !== 'steel' ? { ...spec, door_style: s } : spec;
};
function labPlans() {
  if (labCache) return labCache;
  const read = (dir) => readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => { try { return JSON.parse(readFileSync(join(dir, f), 'utf8')); } catch { return null; } }).filter(Boolean);
  const DR = drafts(), zones = new Map([...read(join(ROOT, 'content', 'zones')), ...DR.zones].map((z) => [z.id, z]));
  labCache = { zones, regions: new Map(read(join(ROOT, 'content', 'regions')).map((r) => [r.id, r])), map: walkPlans({ zones, maps: [...read(join(ROOT, 'content', 'maps')), ...DR.maps], specOf: (z) => zoneSpecOf(zones, z) }) };
  return labCache;
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    // Refuse writes from another site's page (see the Studio's foreignOrigin).
    if (req.method !== 'GET' && req.method !== 'HEAD'
        && (req.headers['sec-fetch-site'] === 'cross-site'
            || (req.headers.origin && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(req.headers.origin)))) {
      res.writeHead(403); return res.end('cross-origin write refused');
    }

    if (req.method === 'GET' && (path === '/' || path === '/index.html')) {
      return send(res, 200, await readFile(join(HERE, 'index.html')), 'text/html; charset=utf-8');
    }
    // A look at the inside of a truck cab with a driver's own things in it. It lives here because
    // this server already reaches client/game/js and client/shared and nothing else does; it is a
    // page to LOOK at, and scripts/shapes/cabtrinkets.mjs is what actually gates the shelf.
    if (req.method === 'GET' && path === '/cabtrinkets.html') {
      return send(res, 200, await readFile(join(HERE, 'cabtrinkets.html')), 'text/html; charset=utf-8');
    }
    // Deadball's clips keyed on the real rig and played on a real player (pose-lab.js says how).
    if (req.method === 'GET' && path === '/pose-lab.html') {
      return send(res, 200, await readFile(join(HERE, 'pose-lab.html')), 'text/html; charset=utf-8');
    }
    // Any person's animation, edited by hand over the clip the game has (clip-lab.js says how).
    if (req.method === 'GET' && path === '/clip-lab.html') {
      return send(res, 200, await readFile(join(HERE, 'clip-lab.html')), 'text/html; charset=utf-8');
    }
    // Cluster Puck's players as the close-up figure on the rink's own rig (rink-lab.js says how).
    if (req.method === 'GET' && path === '/rink-lab.html') {
      return send(res, 200, await readFile(join(HERE, 'rink-lab.html')), 'text/html; charset=utf-8');
    }
    // The First Generation: Deadball's 32 expansion players in the close-up figure, in their club kit.
    if (req.method === 'GET' && path === '/first-gen-lab.html') {
      return send(res, 200, await readFile(join(HERE, 'first-gen-lab.html')), 'text/html; charset=utf-8');
    }
    // The Actor Lab is the Figure Lab's Street renderer now (crowd-lab.js); old links land there.
    if (req.method === 'GET' && path === '/actor-lab.html') {
      res.writeHead(302, { Location: '/figure-lab.html?renderer=street' });
      return res.end();
    }
    // Everybody drawn as a person, in either renderer: the close-up figure (figure.js) in the Room
    // Stage's own, and the street's crowd body and heads (crowd-lab.js, the shipping shader beside
    // a proposed one). scripts/shapes/figure.mjs and actors.mjs gate the meshes; this is a picture.
    // The park trees (gl/tree-kit.js) in the layer GLASS draws them with, in a wind you set (docs/proposals/park-trees.md).
    // The Item Forge: a carried thing from a dev's description, drawn by the card studio (item-forge.mjs says how).
    if (req.method === 'GET' && path === '/item-forge.html') {
      return send(res, 200, await readFile(join(HERE, 'item-forge.html')), 'text/html; charset=utf-8');
    }
    if (path.startsWith('/api/forge/') && await forgeRoute(req, res, path, { root: ROOT, readBody, json })) return;
    // The close-up birds (panels/bird-rig.js) in the layer GLASS draws them with, clip by clip or as a flock.
    if (req.method === 'GET' && path === '/bird-lab.html') {
      return send(res, 200, await readFile(join(HERE, 'bird-lab.html')), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && path === '/tree-lab.html') {
      return send(res, 200, await readFile(join(HERE, 'tree-lab.html')), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && path === '/figure-lab.html') {
      return send(res, 200, await readFile(join(HERE, 'figure-lab.html')), 'text/html; charset=utf-8');
    }
    // The Room Stage opened on any room in content/, with no server (scripts/shapes/room-stage.mjs
    // gates the meshes; this is a picture). Bare, the rooms it can open; with `zone`, that room's
    // rows and its en-suite's, read off the files.
    // Every enemy in content/enemies drawn to ROOM's standard (client/game/js/panels/gl/bestiary.js): the people as the close-up
    // figure, the rest from the beast kit (gl/beast-kit.js). A concept; this is a picture.
    if (req.method === 'GET' && path === '/bestiary.html') {
      return send(res, 200, await readFile(join(HERE, 'bestiary.html')), 'text/html; charset=utf-8');
    }
    // The cat kit's cats (cattery-recipes.js, gl/cat-kit.js), carved and posed, with the sliders that customise one
    // A login screen mock-up: the terminal over GLASS Lite's city at an hour and in weather. A concept; this is a picture.
    if (req.method === 'GET' && path === '/login-mock.html') {
      return send(res, 200, await readFile(join(HERE, 'login-mock.html')), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && path === '/cattery.html') {
      return send(res, 200, await readFile(join(HERE, 'cattery.html')), 'text/html; charset=utf-8');
    }
    // Image-to-mesh references (tools/mesh-gen): a generated or found mesh beside its source image,
    // with a game model ghosted over it. A reference is never a game asset; see
    // docs/proposals/mesh-reference-pipeline.md.
    if (req.method === 'GET' && path === '/mesh-ref.html') {
      return send(res, 200, await readFile(join(HERE, 'mesh-ref.html')), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && path === '/api/mesh-refs') {
      const out = [];
      let names = [];
      try { names = readdirSync(MESH_REF_DIR); } catch { /* no references yet */ }
      for (const name of names) {
        const dir = join(MESH_REF_DIR, name);
        try { if (!statSync(dir).isDirectory()) continue; } catch { continue; }
        const files = readdirSync(dir);
        let meta = {};
        try { meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')); } catch { /* meta is optional */ }
        const mesh = files.find((f) => /\.(glb|obj)$/i.test(f));
        if (!mesh) continue;
        // The picture it came from, not cond.png (the matted copy the model saw).
        const pics = files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f));
        const image = pics.find((f) => /^source\./i.test(f)) || pics.find((f) => f !== 'cond.png') || pics[0] || null;
        out.push({ name, mesh, image, meta });
      }
      return json(res, 200, out.sort((a, b) => a.name.localeCompare(b.name)));
    }
    if (req.method === 'GET' && path.startsWith('/mesh-refs/')) {
      const abs = normalize(join(MESH_REF_DIR, decodeURIComponent(path.slice('/mesh-refs/'.length))));
      if (!abs.startsWith(MESH_REF_DIR + sep)) return send(res, 403, 'outside the references', 'text/plain; charset=utf-8');
      try { return send(res, 200, await readFile(abs), mimeOf(abs)); } catch { return send(res, 404, 'no such file', 'text/plain; charset=utf-8'); }
    }
    // Keeping a reference that was opened, dropped or pasted rather than generated: its mesh or its
    // picture written into tools/mesh-gen/out/<name>/, so it's in the list next time. `file` is the
    // name it's kept under (the mesh's own name, or source.<ext> for the picture).
    if (req.method === 'POST' && path === '/api/mesh-refs/save') {
      const q = url.searchParams;
      const name = String(q.get('name') || ''), file = String(q.get('file') || '');
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) return json(res, 400, { error: 'name takes 1-64 letters, digits, - and _' });
      if (!/^[A-Za-z0-9_.-]{1,80}\.(glb|obj|png|jpe?g|webp)$/i.test(file)) return json(res, 400, { error: 'the file must be a .glb, .obj or picture' });
      const dir = join(MESH_REF_DIR, name);
      const isMesh = /\.(glb|obj)$/i.test(file);
      let had = [];
      try { had = readdirSync(dir); } catch { /* a new one */ }
      if (isMesh && had.some((f) => /\.(glb|obj)$/i.test(f)) && q.get('force') !== '1') {
        return json(res, 409, { error: `${name} already has a mesh; tick replace to overwrite it` });
      }
      let buf;
      try { buf = await readBody(req, MAX_SHOT); } catch (e) { return json(res, 413, { error: String(e?.message || e) }); }
      if (!buf.length) return json(res, 400, { error: 'nothing in the body' });
      await mkdir(dir, { recursive: true });
      if (isMesh) for (const f of had) if (/\.(glb|obj)$/i.test(f)) await unlink(join(dir, f)).catch(() => {});
      await writeFile(join(dir, file), buf);
      if (!had.includes('meta.json')) {
        await writeFile(join(dir, 'meta.json'), JSON.stringify({ model: 'opened by hand', made: new Date().toISOString() }, null, 1) + '\n');
      }
      return json(res, 200, { ok: true, name, file });
    }
    // A reference's own working files, beside it in its folder: fit.json (where it sits over the
    // model) and draft.json (a block-out mesh made from it). Neither is content; the real model is
    // a concept script under scripts/shapes/concepts/.
    if (path === '/api/mesh-refs/file' && (req.method === 'GET' || req.method === 'PUT')) {
      const q = url.searchParams;
      const name = String(q.get('name') || ''), which = String(q.get('which') || '');
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(name) || !['fit', 'draft'].includes(which)) return json(res, 400, { error: 'bad name or file' });
      const dir = join(MESH_REF_DIR, name), abs = join(dir, which + '.json');
      if (req.method === 'GET') {
        try { return json(res, 200, JSON.parse(await readFile(abs, 'utf8'))); } catch { return json(res, 200, null); } // none yet
      }
      if (!existsSync(dir)) return json(res, 404, { error: 'no such reference' });
      const body = await readJson(req);
      await writeFile(abs, JSON.stringify(body, null, 1) + '\n', 'utf8');
      return json(res, 200, { ok: true });
    }
    // The Reference page's Generate button: the picture's bytes in, generate.py run on them in the
    // background. One job at a time, since both engines want the whole GPU. GET reports the job.
    if (req.method === 'GET' && path === '/api/mesh-gen') {
      return json(res, 200, meshJob ? { ...meshJob, log: meshJob.log.slice(-4000) } : { state: 'idle' });
    }
    if (req.method === 'POST' && path === '/api/mesh-gen') {
      if (meshJob?.state === 'running') return json(res, 409, { error: `still making ${meshJob.name}` });
      const q = url.searchParams;
      const name = String(q.get('name') || '');
      const engine = q.get('engine') === 'lato' ? 'lato' : 'hunyuan';
      const ext = String(q.get('ext') || 'png').toLowerCase();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) return json(res, 400, { error: 'name takes 1-64 letters, digits, - and _' });
      if (!/^(png|jpe?g|webp)$/.test(ext)) return json(res, 400, { error: 'the picture must be png, jpg or webp' });
      if (engine === 'lato' && process.platform === 'win32') {
        return json(res, 400, { error: 'LATO.2 runs only on Linux (WSL2); run generate.py there, or use Hunyuan' });
      }
      let buf;
      try { buf = await readBody(req, MAX_SHOT); }
      catch (e) { return json(res, 413, { error: String(e?.message || e) }); }
      if (!buf.length) return json(res, 400, { error: 'no picture in the body' });
      const dir = join(tmpdir(), 'architect-mesh-gen');
      await mkdir(dir, { recursive: true });
      const pic = join(dir, `${name}.${ext}`);
      await writeFile(pic, buf);
      const args = [join(ROOT, 'tools', 'mesh-gen', 'generate.py'), pic, '--name', name, '--engine', engine];
      if (q.get('force') === '1') args.push('--force');
      for (const k of ['steps', 'octree', 'seed', 'verts']) {
        const v = q.get(k);
        if (v && /^\d{1,6}$/.test(v)) args.push('--' + k, v);
      }
      // generate.py is standard library only, so any Python runs it. Windows' bare `python` is
      // often the Microsoft Store stub, so Hunyuan's own venv comes first when it's there.
      const venv = join(homedir(), 'Hunyuan3D-2', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
      const py = process.env.PYTHON || (existsSync(venv) ? venv : process.platform === 'win32' ? 'py' : 'python3');
      const job = meshJob = { state: 'running', name, engine, started: Date.now(), log: '' };
      const child = spawn(py, args, { cwd: ROOT, env: { ...process.env, PYTHONUTF8: '1', PYTHONUNBUFFERED: '1' } });
      const take = (c) => { job.log = (job.log + c.toString('utf8')).slice(-20000); };
      child.stdout.on('data', take);
      child.stderr.on('data', take);
      child.on('error', (e) => { job.state = 'failed'; job.log += `\ncould not start ${py}: ${e.message}`; unlink(pic).catch(() => {}); });
      child.on('close', (code) => {
        if (job.state === 'running') job.state = code === 0 ? 'done' : 'failed';
        job.code = code; job.ended = Date.now();
        unlink(pic).catch(() => {});
      });
      return json(res, 202, { ok: true, name });
    }
    if (req.method === 'GET' && path === '/api/enemies') {
      const dir = join(ROOT, 'content', 'enemies'), out = [];
      for (const f of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
        try { const e = JSON.parse(await readFile(join(dir, f), 'utf8')); out.push({ id: e.id, name: e.name, description: e.description || '', level: e.level ?? null, fauna: e.flags?.fauna || null }); } catch {}
      }
      return json(res, 200, out);
    }
    if (req.method === 'GET' && path === '/room-lab.html') {
      return send(res, 200, await readFile(join(HERE, 'room-lab.html')), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && path === '/api/building-rooms') {
      return json(res, 200, buildingRooms(url.searchParams.get('zone')));
    }
    if (req.method === 'GET' && path === '/api/room-lab') {
      return json(res, 200, roomLab(url.searchParams.get('zone'), url.searchParams.get('parked')));
    }
    // what plugins/posters would hang on a room's wall (`room.sheets`) with every hero poster in content/ there, or
    // the slots in `?slots=0,1,2`: the Room Lab's __labSheets
    if (req.method === 'GET' && path === '/api/room-lab/sheets') {
      const dir = join(ROOT, 'content', 'furniture'), rows = [];
      for (const f of readdirSync(dir)) if (f.startsWith('furn_hero_poster_')) { try { rows.push(JSON.parse(readFileSync(join(dir, f), 'utf8'))); } catch { /* skip a torn file */ } }
      const { roomSheets } = await import('../../plugins/posters/sheets.js');
      const want = url.searchParams.get('slots');
      const keep = want ? new Set(want.split(',').map(Number)) : null;
      return json(res, 200, roomSheets(rows).filter((s) => !keep || keep.has(s.slot)));
    }
    // the Room Lab's arrange mode, staff side, straight to content/ (room-files.mjs): its Furniture menu and its Save
    if (req.method === 'GET' && path === '/api/room-lab/catalog') {
      return json(res, 200, { items: labCatalog() });
    }
    if (req.method === 'POST' && path === '/api/room-lab/arrange') {
      return json(res, 200, await labArrange(await readJson(req)));
    }
    // The tool's own modules. Name-restricted and joined onto this directory, so it cannot climb
    // out of it — the same shape as the client allowlist below, and the reason it is a pattern
    // rather than a list of filenames is that `app.js` importing `./editor.js` 404s otherwise.
    const own = /^\/([a-z0-9-]+)\.js$/.exec(path);
    if (req.method === 'GET' && own) {
      try {
        return send(res, 200, await readFile(join(HERE, own[1] + '.js')), 'text/javascript; charset=utf-8');
      } catch { return send(res, 404, 'no such module', 'text/plain; charset=utf-8'); }
    }
    // The route bench's recordings off the game (fixtures/<name>.json, route.js loadFixture), on the same terms.
    const fixture = /^\/fixtures\/([a-z0-9-]+)\.json$/.exec(path);
    if (req.method === 'GET' && fixture) {
      try {
        return send(res, 200, await readFile(join(HERE, 'fixtures', fixture[1] + '.json')), 'application/json; charset=utf-8');
      } catch { return send(res, 404, 'no such fixture', 'text/plain; charset=utf-8'); }
    }
    // Its own stylesheets (nav.css, the navigation bar every page wears), on the same terms.
    const ownCss = /^\/([a-z0-9-]+)\.css$/.exec(path);
    if (req.method === 'GET' && ownCss) {
      try {
        return send(res, 200, await readFile(join(HERE, ownCss[1] + '.css')), 'text/css; charset=utf-8');
      } catch { return send(res, 404, 'no such stylesheet', 'text/plain; charset=utf-8'); }
    }
    // The dev panel's own palettes, so the Modelshop wears the same themes the rest
    // of the tooling does rather than a second set of colours.
    // THE REAL CITY, for tools/modelshop/street.js. The baked flight world is derived by the same
    // `deriveSurfaceCell` a live cockpit streams, so serving it is how the Modelshop can show a
    // real street without this process growing a second opinion about what a tile is.
    if (req.method === 'GET' && path === '/api/world') {
      try {
        const world = await readFile(join(ROOT, 'client', 'game', 'flightsim-world.json')), { cells } = drafts();
        if (!Object.keys(cells).length) return send(res, 200, world, 'application/json; charset=utf-8');
        const W = JSON.parse(world); Object.assign(W.cells, cells);
        return json(res, 200, W);
      } catch { return json(res, 404, { error: 'no baked flight world — run npm run snapshot:flight' }); }
    }

    if (req.method === 'GET' && path === '/shared/themes.css') {
      return send(res, 200, await readFile(join(ROOT, 'client', 'shared', 'themes.css')), 'text/css; charset=utf-8');
    }

    // ── THE WRITE PATH ──────────────────────────────────────────────────────
    // WRITES ARE VALIDATED BEFORE THEY LAND, against the same validator `models:bake` and
    // `shapes:smoke` run — imported, never restated. The tool must not be able to author
    // something the push gate will reject; finding that out at push time is exactly the loop
    // this replaces. It is the Studio's rule, in the Studio's words, for the same reason.
    //
    // ⚠ AND A SAVE RE-BAKES. client/shared/building-models.js is what the renderer actually
    // imports, so a file written without re-baking is a change you cannot see and a red
    // `shapes:smoke` later. Doing it here means the two can never be out of step by hand.
    if (req.method === 'GET' && path === '/api/models') {
      return json(res, 200, { models: readModelFiles(MODEL_DIR) });
    }

    // ── WHAT A MODEL CAN BIND TO ────────────────────────────────────────────
    // The `bind` field decides whether a model is ever seen, and it is the single easiest
    // thing to get wrong: `modelFor` prefers a building's NAME over its TYPE, and 408 of the
    // 416 building tiles in Coldwater carry a name — so a type bind draws on almost nothing.
    // The worked example shipped bound to a type whose three tiles are all named, invisible
    // in the game and healthy in every gate.
    //
    // So the editor offers the real targets with their real tile counts, instead of a text
    // box. Counted from content/zones, which is the same tree the deploy reads.
    if (req.method === 'GET' && path === '/api/bindables') {
      return json(res, 200, bindables());
    }

    if ((req.method === 'PUT' || req.method === 'DELETE') && path === '/api/models') {
      const body = req.method === 'PUT' ? await readJson(req) : { file: url.searchParams.get('file') };
      const file = String(body.file || '');
      // A filename reaches the filesystem, so it is matched rather than sanitised: one segment,
      // lower-case, and a .json suffix. Sanitising is a list of things you remembered.
      if (!/^[a-z0-9][a-z0-9_-]*\.json$/.test(file)) {
        return json(res, 400, { errors: [`bad filename '${file}' — lower-case letters, digits, _ and - only, ending .json`] });
      }
      const target = join(MODEL_DIR, file);

      // What was there before, so a refused write can be put back. Validation alone cannot answer
      // the question below — a bind collision is a property of the COLLECTION, invisible to a
      // single document — so the only way to check it is to make the change and re-bake.
      let prior = null;
      try { prior = await readFile(target, 'utf8'); } catch { /* new file */ }

      if (req.method === 'DELETE') {
        try { await unlink(target); } catch (e) { return json(res, 404, { errors: [e.message] }); }
      } else {
        const { errors, warnings } = validateModel(body.doc, file);
        if (errors.length) return json(res, 400, { errors, warnings });
        await mkdir(MODEL_DIR, { recursive: true });
        await writeFile(target, canonicalJson(body.doc), 'utf8');
      }

      // Re-bake from the DIRECTORY, not from the document just posted.
      //
      // ⚠ AND ROLL BACK IF IT FAILS. Leaving the file and refusing the bake reads as the honest
      // state — the file is what you asked for, the build says no — but it is not: it leaves the
      // repo broken by a tool whose entire promise is that it cannot author something the push
      // gate rejects. So a rejected write is undone, and the answer says so.
      const { models, errors: bakeErrors, warnings: bakeWarnings } = bakeModels(readModelFiles(MODEL_DIR));
      if (bakeErrors.length) {
        if (prior != null) await writeFile(target, prior, 'utf8');
        else await unlink(target).catch(() => {});
        return json(res, 409, { errors: bakeErrors, warnings: bakeWarnings, saved: false, rolledBack: true });
      }
      await writeFile(BAKE_OUT, renderModule(models), 'utf8');
      return json(res, 200, { ok: true, file, warnings: bakeWarnings, bindings: Object.keys(models).length });
    }

    // ── THE VEHICLE ROWS ────────────────────────────────────────────────────
    // The same write path as a building model and deliberately the same shape — validate before
    // landing, re-bake from the DIRECTORY, roll back a refused write — because the two failures
    // are the same failure: a tool that can author what the push gate rejects.
    //
    // What is different is how little there is. A vehicle row carries no geometry, so there is
    // nothing to compile and no collision across files to check; the bake's own duplicate and
    // missing-row checks are the whole of it.
    if (req.method === 'GET' && path === '/api/vehicles') {
      return json(res, 200, { rows: readVehicleFiles(VEHICLE_DIR) });
    }

    // When each vehicle file last changed, so the mesh editor can pick up an edit made on disk — by
    // hand or by Claude — without a reload. A stat per file, only when asked, which is once a second
    // while a mesh is open.
    if (req.method === 'GET' && path === '/api/vehicles/stamp') {
      const out = {};
      for (const f of readdirSync(VEHICLE_DIR)) if (f.endsWith('.json')) { try { out[f] = statSync(join(VEHICLE_DIR, f)).mtimeMs; } catch { /* raced a delete */ } }
      return json(res, 200, { stamps: out });
    }

    if (req.method === 'PUT' && path === '/api/vehicles') {
      const body = await readJson(req);
      const doc = body.doc;
      const pre = validateVehicleRow(doc, '<posted>');
      if (pre.errors.length) return json(res, 400, { errors: pre.errors, warnings: pre.warnings });
      // The filename is DERIVED from the row rather than posted with it. A vehicle row is
      // addressed by what it is, so letting a client name the file is letting it author a row
      // under a name the bake would then refuse.
      const file = vehicleFileName(doc.kind, doc.id);
      const target = join(VEHICLE_DIR, file);
      let prior = null;
      try { prior = await readFile(target, 'utf8'); } catch { /* new row */ }

      await mkdir(VEHICLE_DIR, { recursive: true });
      await writeFile(target, doc.kind === 'mesh' ? formatMesh(doc) : canonicalJson(doc) + '\n', 'utf8');
      const { rows, errors, warnings } = bakeVehicles(readVehicleFiles(VEHICLE_DIR));
      if (errors.length) {
        if (prior != null) await writeFile(target, prior, 'utf8');
        else await unlink(target).catch(() => {});
        return json(res, 409, { errors, warnings, saved: false, rolledBack: true });
      }
      await writeFile(VEHICLE_BAKE_OUT, renderVehicleModule({ rows }), 'utf8');
      await writeFile(MESH_OUT, renderMeshModule({ rows }), 'utf8');
      return json(res, 200, { ok: true, file, warnings });
    }

    // The animals, on exactly the same four steps as the vehicles above: validate, write, re-bake
    // from the DIRECTORY, and undo the write if the bake refuses it. Same reason too — a file left
    // on disk that the build rejects reads as honest and just breaks the repo with a tool whose
    // whole promise is that it cannot.
    if (req.method === 'GET' && path === '/api/fauna') {
      return json(res, 200, { rows: readFaunaFiles(FAUNA_DIR) });
    }

    if (req.method === 'PUT' && path === '/api/fauna') {
      const body = await readJson(req);
      const doc = body.doc;
      const pre = validateFaunaRow(doc, '<posted>');
      if (pre.errors.length) return json(res, 400, { errors: pre.errors, warnings: pre.warnings });
      const file = faunaFileName(doc.kind, doc.id);
      const target = join(FAUNA_DIR, file);
      let prior = null;
      try { prior = await readFile(target, 'utf8'); } catch { /* new row */ }

      await mkdir(FAUNA_DIR, { recursive: true });
      await writeFile(target, canonicalJson(doc) + '\n', 'utf8');
      const { rows, errors, warnings } = bakeFauna(readFaunaFiles(FAUNA_DIR));
      if (errors.length) {
        if (prior != null) await writeFile(target, prior, 'utf8');
        else await unlink(target).catch(() => {});
        return json(res, 409, { errors, warnings, saved: false, rolledBack: true });
      }
      await writeFile(FAUNA_BAKE_OUT, renderFaunaModule({ rows }), 'utf8');
      return json(res, 200, { ok: true, file, warnings });
    }

    // Deadball's clips, for the Pose Lab. A save is worked out whole before anything's written
    // (bake-clips.mjs planSave): the clip checked by the schema the bake uses, the library baked
    // with it in place, and only then the clip's file and clips.js written. So there's nothing to
    // roll back, and no clip on disk the build would refuse.
    // people's clip edits (the Clip Lab, docs/proposals/clip-lab.md), saved the same way: checked and baked first
    if (req.method === 'GET' && path === '/api/actor-clips') return json(res, 200, { clips: readClipEdits() });
    if (req.method === 'PUT' && path === '/api/actor-clips') {
      const body = await readJson(req), plan = planClipEdit(readClipEdits(), body.doc);
      if (plan.errors.length) return json(res, 409, { errors: plan.errors, saved: false });
      await mkdir(ACTOR_CLIP_DIR, { recursive: true });
      if (plan.text) await writeFile(join(ACTOR_CLIP_DIR, plan.file), plan.text, 'utf8');
      else await rm(join(ACTOR_CLIP_DIR, plan.file), { force: true });
      await writeFile(ACTOR_CLIP_MODULE, plan.module, 'utf8');
      return json(res, 200, { ok: true, file: plan.file, removed: !plan.text });
    }

    if (req.method === 'GET' && path === '/api/clips') {
      return json(res, 200, { clips: readClipFiles(CLIP_DIR) });
    }

    if (req.method === 'PUT' && path === '/api/clips') {
      const body = await readJson(req);
      const plan = planSave(readClipFiles(CLIP_DIR), body.doc);
      if (plan.errors.length) return json(res, 409, { errors: plan.errors, warnings: plan.warnings, saved: false });
      await mkdir(CLIP_DIR, { recursive: true });
      await writeFile(join(CLIP_DIR, plan.file), plan.text, 'utf8');
      await writeFile(CLIP_MODULE, plan.module, 'utf8');
      return json(res, 200, { ok: true, file: plan.file, warnings: plan.warnings });
    }

    // ── A FRAME, ON DISK ──────────────────────────────────────────────────────────────────────
    //
    // Every bench in glbench.js answers in NUMBERS, because a number is what a gate can read. Not
    // every question this tool exists for is that shape: "is a quarter of the filmic curve better
    // than none of it" is settled by looking, and the looking has to be done by somebody who is not
    // sitting in this browser. So a canvas can post itself here and land as a PNG.
    //
    // ⚠ IT WRITES OUTSIDE THE REPO, ON PURPOSE. Shots are the working residue of a tuning session —
    // dozens per sweep, every one superseded by the next — and a tool whose output lands in the
    // working tree is a tool whose output eventually gets committed by somebody staging with -A.
    // os.tmpdir() cannot be committed by accident, and needs no .gitignore line to say so.
    //
    // ⚠ THE BODY IS THE IMAGE BYTES, NOT BASE64 IN JSON. A 1000x620 night street is about 700 KB
    // raw and 950 KB encoded, which is the wrong side of MAX_BODY for a route whose entire job is
    // to move a picture.
    if (req.method === 'POST' && path === '/api/shot') {
      const name = String(url.searchParams.get('name') || 'shot');
      if (!/^[A-Za-z0-9._-]{1,64}$/.test(name)) {
        return json(res, 400, { error: 'name must be 1-64 chars of [A-Za-z0-9._-]' });
      }
      let buf;
      try { buf = await readBody(req, MAX_SHOT); }
      catch (e) { return json(res, 413, { error: String(e?.message || e) }); }
      await mkdir(SHOT_DIR, { recursive: true });
      const file = join(SHOT_DIR, name.endsWith('.png') ? name : name + '.png');
      await writeFile(file, buf);
      return json(res, 200, { ok: true, file, bytes: buf.length });
    }

    // An NPC's sex and settled figure, for the Figure Lab's `id` box.
    if (req.method === 'GET' && path === '/api/npc-figure') {
      const id = new URL(req.url, 'http://x').searchParams.get('id') || '';
      if (!/^[\w-]+$/.test(id)) return json(res, 400, { error: 'bad id' });
      try {
        const npc = JSON.parse(await readFile(join(ROOT, 'content', 'npcs', id + '.json'), 'utf8'));
        // what the game draws: the settled look, or the one read off their words (figure-text.js)
        return json(res, 200, { sex: npc.sex, figure: npcFigure(npc) || undefined });
      } catch { return json(res, 404, { error: 'no such npc' }); }
    }
    // A league's clubs (crests, kits) off the broadcast content, for the Figure Lab, which has no server to send
    // them: a cap's `hat_badge` names a club, and without its crest the cap goes plain.
    if (req.method === 'GET' && path === '/api/league-clubs') {
      const sport = new URL(req.url, 'http://x').searchParams.get('sport') || 'baseball', dir = join(ROOT, 'content', 'media_broadcasts');
      for (const f of readdirSync(dir)) {
        if (!f.endsWith('.json')) continue;
        try { const sp = JSON.parse(readFileSync(join(dir, f), 'utf8')).sports_pools; if (sp?.sport === sport && sp.clubs) return json(res, 200, { sport, clubs: sp.clubs }); } catch { /* not a league */ }
      }
      return json(res, 404, { error: 'no such league' });
    }
    // Every NPC with a settled figure, for the Figure Lab's `who` list. Read off the files each
    // time, so a look settled a minute ago is on it.
    if (req.method === 'GET' && path === '/api/npc-figures') {
      const dir = join(ROOT, 'content', 'npcs'), out = [];
      for (const f of readdirSync(dir)) {
        if (!f.endsWith('.json')) continue;
        try { const npc = JSON.parse(readFileSync(join(dir, f), 'utf8')); if (npc.flags?.figure) out.push({ id: npc.id, name: npc.name }); } catch { /* not ours to judge */ }
      }
      return json(res, 200, out.sort((a, b) => String(a.name).localeCompare(String(b.name))));
    }

    if (req.method === 'GET' && path.startsWith('/client/')) {
      const abs = resolveServed(path);
      if (!abs) return send(res, 403, 'outside the served tree', 'text/plain; charset=utf-8');
      try {
        return send(res, 200, await readFile(abs), mimeOf(abs));
      } catch { return send(res, 404, 'no such file', 'text/plain; charset=utf-8'); }
    }

    return json(res, 404, { error: 'not found' });
  } catch (err) {
    return json(res, 500, { error: String(err?.message || err) });
  }
});

// Loopback only: the Modelshop writes and deletes building models with no login.
// MODELSHOP_HOST=0.0.0.0 opens it to the LAN on purpose (a phone on the Wi-Fi).
// With --open and the Modelshop already up on this port, open the page on that one and leave it be.
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && OPEN) {
    const url = `http://localhost:${PORT}${OPEN.startsWith('/') ? OPEN : '/' + OPEN}`;
    console.log(`The Modelshop is already running → ${url}`);
    openInBrowser(url);
    setTimeout(() => process.exit(0), 300);
    return;
  }
  throw e;
});
server.listen(PORT, process.env.MODELSHOP_HOST || '127.0.0.1', () => {
  console.log(`Modelshop → http://localhost:${PORT}`);
  console.log(`Bestiary  → http://localhost:${PORT}/bestiary.html`);
  console.log('GLASS building models, drawn by the real renderer — no database in this process.');
  if (OPEN) openInBrowser(`http://localhost:${PORT}${OPEN.startsWith('/') ? OPEN : '/' + OPEN}`);
});
